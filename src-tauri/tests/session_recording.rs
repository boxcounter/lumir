//! wire 形态会话留存的验收测试（change reshape-harness-session-recording）：
//! 记录形状（首行 session_open / 请求-响应成对 / 思考落盘 / 装配清单）、
//! **恢复充分性属性测试**（仅凭 JSONL 逐字节重建任意一轮发给模型的请求，含反向验证）、
//! 恢复命令 roundtrip（灌回 system + input、续写新文件）、文件边界（重置 / 压缩）、
//! sidecar 决策类收口（approval / llm_error / loop_max_reached 在列，11 类旧 kind 绝迹）、
//! 会话删除（M406：删除 + 幂等 / 活跃拒删 / 非法 id / 跨 vault 拒删）、
//! **按 vault 分目录**（change harness-sessions-per-vault：落 `sessions/<vault 稳定 id>/`、
//! 两 vault 互不可见、根下平铺残留不参与列举 / 恢复 / 删除）。
//!
//! 环境隔离与 harness_runtime.rs 同口径：XDG_CONFIG_HOME + HOME 指向临时目录，
//! 多测串行（静态锁，env 是进程全局；REVIEW.md 「测试污染真实环境」条）。

use lumir_lib::config::{self, HarnessConfig, ProviderPreset, WireApi};
use lumir_lib::fs_io::IgnorePolicy;
use lumir_lib::harness::events::EventSink;
use lumir_lib::harness::jsonl;
use lumir_lib::harness::llm::{self, LlmClient, MockClient};
use lumir_lib::harness::session;
use lumir_lib::harness::thinking::ThinkingEffort;
use lumir_lib::harness::turn;
use lumir_lib::harness::{list_sessions, Runtime, VaultScope};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

static ENV_LOCK: Mutex<()> = Mutex::new(());

/// 本测试的 vault 稳定 id（会话留存目录名 = vault 注册表 id）：`Fixture::scope()` 与
/// `sessions_dir()` 共用同一份字面量（REVIEW.md 「同一语义两处真源」条：两份真源会漂）。
const VAULT_ID: &str = "vault-test-1";

/// 隔离环境的测试夹具：临时 XDG_CONFIG_HOME + HOME + 合成 vault。
struct Fixture {
    root: PathBuf,
    previous_xdg: Option<std::ffi::OsString>,
    previous_home: Option<std::ffi::OsString>,
    _guard: std::sync::MutexGuard<'static, ()>,
}

impl Fixture {
    fn new(name: &str) -> Self {
        let guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let root =
            std::env::temp_dir().join(format!("lumir-rsr-it-{}-{}", name, std::process::id()));
        if root.exists() {
            std::fs::remove_dir_all(&root).unwrap();
        }
        std::fs::create_dir_all(&root).unwrap();
        let previous_xdg = std::env::var_os("XDG_CONFIG_HOME");
        let previous_home = std::env::var_os("HOME");
        std::env::set_var("XDG_CONFIG_HOME", root.join("xdg"));
        std::env::set_var("HOME", root.join("home"));
        std::fs::create_dir_all(root.join("xdg")).unwrap();
        std::fs::create_dir_all(root.join("home")).unwrap();
        std::fs::create_dir_all(root.join("vault")).unwrap();
        Self {
            root,
            previous_xdg,
            previous_home,
            _guard: guard,
        }
    }

    fn vault(&self) -> PathBuf {
        self.root.join("vault")
    }

    fn scope(&self) -> VaultScope {
        VaultScope {
            root: self.vault(),
            policy: IgnorePolicy::load(
                &self.vault(),
                &[".gitignore".to_string()],
                &lumir_lib::config::VaultConfig::default().ignore,
            ),
            vault_id: VAULT_ID.to_string(),
            session: None,
        }
    }

    /// 会话留存目录读口（新布局 `sessions/<vault 稳定 id>/`）：测试侧路径的单一来源。
    fn sessions_dir(&self) -> PathBuf {
        self.root.join("xdg/lumir/harness/sessions").join(VAULT_ID)
    }

    fn write(&self, rel: &str, content: &str) {
        let path = self.vault().join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, content).unwrap();
    }

    /// 列出留存的全部会话文件（按文件名排序 = 建立顺序，session id 时间序）。
    fn session_files(&self) -> Vec<PathBuf> {
        let dir = self.sessions_dir();
        let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
            .unwrap_or_else(|e| panic!("读留存目录 {} 失败：{e}", dir.display()))
            .map(|entry| entry.unwrap().path())
            .filter(|p| p.extension().map(|x| x == "jsonl").unwrap_or(false))
            .collect();
        files.sort();
        files
    }

    fn read(&self, path: &Path) -> jsonl::SessionFile {
        jsonl::read_session_file(path).expect("留存可解析")
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        match &self.previous_xdg {
            Some(v) => std::env::set_var("XDG_CONFIG_HOME", v),
            None => std::env::remove_var("XDG_CONFIG_HOME"),
        }
        match &self.previous_home {
            Some(v) => std::env::set_var("HOME", v),
            None => std::env::remove_var("HOME"),
        }
        std::fs::remove_dir_all(&self.root).ok();
    }
}

/// 收集事件的 sink。
#[derive(Clone, Default)]
struct CollectSink(Arc<Mutex<Vec<serde_json::Value>>>);

impl EventSink for CollectSink {
    fn emit(&self, payload: serde_json::Value) {
        self.0.lock().unwrap().push(payload);
    }
}

fn mock_config() -> HarnessConfig {
    config::test_mock(None)
}

/// chat 方言的 kimi 配置（change add-harness-chat-completions-dialect）：只用于恢复 /
/// 留存路径的方言读数——本测试的 client 仍是注入的 mock（不发真实 HTTP）。
fn kimi_chat_config() -> HarnessConfig {
    let mut config = config::test_harness(
        "kimi",
        config::test_provider(
            ProviderPreset::Kimi,
            "sk-test",
            &[("k3-256k", true, false, 262_144)],
        ),
    );
    config.providers.get_mut("kimi").unwrap().wire_api = WireApi::ChatCompletions;
    config
}

fn drive_turn(
    sink: &CollectSink,
    runtime: &Runtime,
    scope: &VaultScope,
    config: &HarnessConfig,
    message: String,
    client: &mut dyn LlmClient,
) {
    turn::run_turn_for(sink, runtime, scope, config, message, None, client);
}

/// 一轮含 `<quote>` 引用消息 + 两个思考块（kimi encrypted_content 形 + deepseek
/// reasoning_text parts 形，各一轮）+ 一次工具循环的工具调用。fixture 全部合成。
fn quote_and_thinking_script() -> &'static str {
    r#"{"responses": [
        {"text": "先读文件。",
         "reasoning": {"type":"reasoning","id":"rs_1","status":"completed",
                       "content":[{"type":"reasoning_text","text":"需要先读 a.md。"}],
                       "encrypted_content":"resp-0"},
         "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}],
         "usage": {"input_tokens": 100, "cached_tokens": 40, "output_tokens": 5}},
        {"text": "读完了。",
         "reasoning": {"type":"reasoning","id":"rs_2",
                       "content":[{"type":"reasoning_text","text":"读完确认无误。"}]},
         "usage": {"input_tokens": 200, "cached_tokens": 100, "output_tokens": 5}}
    ]}"#
}

/// 与 M342 单测同形的合成引用消息（serializeQuoteMessage 的产物）：属性值含 XML 保留字符。
const QUOTE_MESSAGE: &str = "<quote file=\"reading-workflow.md\" heading=\"筛选 &amp; 排序\" lines=\"9-10\">先读结论 &lt;再读论证&gt;</quote>\n这段是什么意思？";

/// `QUOTE_MESSAGE` 作为会话名素材的期望值（M662，change quote-pipeline-consistency-oct24）：
/// 卡片元素不作名——会话名取**首个问题段落**（与前端 `firstUserTextOf` 同口径）。修前这里
/// 断言的是 wire 原文（含 `<quote …>` 与 XML 实体），那正是浮层行显示 `<quote file="…` 的来源。
const QUOTE_MESSAGE_NAME: &str = "这段是什么意思？";

/// 跑一轮「引用 + 思考 + 工具循环」的标准回合，返回（夹具, 留存文件路径）。
fn run_quote_turn(name: &str) -> (Fixture, PathBuf) {
    let f = Fixture::new(name);
    f.write("a.md", "demo body\n");
    let config = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(quote_and_thinking_script(), "quote-thinking").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        QUOTE_MESSAGE.to_string(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    assert_eq!(sink.0.lock().unwrap().last().unwrap()["type"], "done");
    let files = f.session_files();
    assert_eq!(files.len(), 1, "应恰有一份会话留存：{files:?}");
    (f, files[0].clone())
}

/// 从留存记录里取「会话轮次」的 llm_request / llm_response 对（design §3 不变量 2、
/// 不变量 4 的判定口径）：压缩调用是内部汇总调用（system 是压缩指令），按
/// `request.system == session_open.system` 排除。
fn conversation_pairs(file: &jsonl::SessionFile) -> Vec<(&serde_json::Value, &serde_json::Value)> {
    let system = file.session_open["system"].as_str().unwrap();
    let mut pairs = Vec::new();
    let mut pending_request: Option<&serde_json::Value> = None;
    for record in file.records.iter().skip(1) {
        match record["kind"].as_str().unwrap_or("") {
            "llm_request" => {
                assert!(
                    pending_request.is_none(),
                    "llm_request 未配对（前一条请求缺响应）：{record}"
                );
                if record["request"]["system"].as_str() == Some(system) {
                    pending_request = Some(record);
                }
            }
            "llm_response" => {
                if let Some(request) = pending_request.take() {
                    pairs.push((request, record));
                }
                // 压缩响应没有对应的会话轮次请求（pending 为 None），如实跳过。
            }
            // sidecar 决策类记录不参与配对。
            _ => {}
        }
    }
    assert!(
        pending_request.is_none(),
        "末条 llm_request 缺响应：{pending_request:?}"
    );
    pairs
}

/// 恢复充分性（design §5 核心判据，任务 2.1）：仅凭 JSONL 逐字节重建任意一轮发给
/// 模型的请求。返回 Err(原因) 而非 panic，供反向验证（手改重建结果必红）使用。
///
/// 重建链：request[i+1].messages 必须是 request[i].messages 的**逐字节前缀延伸**——
/// 延伸段 = 第 i 个响应经回放构造器产出的项（assistant 消息按 M372 空正文跳过 +
/// reasoning 回放项原样在前（M306））+ function_call 项（M360 成组）+
/// function_call_output 项（输出文本是模型**输入**数据，只在 wire 的下一条请求里
/// 在场——校验其 call_id 与调用同序配对，而不从响应重建）。用户消息同理只在
/// request[0].messages 在场。逐字节性：所有比较走 serde_json::Value 相等
/// （= JSON 线格式逐字节，键序由序列化器钉死）。
fn check_recovery_sufficient(path: &Path) -> Result<(), String> {
    let file = jsonl::read_session_file(path).map_err(|e| e.message)?;
    // 不变量 1：首行 session_open（read_session_file 已钉）+ session_id 一致。
    let open = &file.session_open;
    let system = open["system"]
        .as_str()
        .ok_or("session_open 缺 system")?
        .to_string();
    // 不变量 2：请求-响应严格交替成对（含压缩调用——它们同样必须成对）。
    let mut expect_response = false;
    for record in file.records.iter().skip(1) {
        let kind = record["kind"].as_str().unwrap_or("");
        match kind {
            "llm_request" => {
                if expect_response {
                    return Err("两条 llm_request 连续出现（请求-响应未成对）".into());
                }
                expect_response = true;
            }
            "llm_response" => {
                if !expect_response {
                    return Err("llm_response 没有对应的 llm_request".into());
                }
                expect_response = false;
            }
            _ => {}
        }
    }
    if expect_response {
        return Err("末条 llm_request 缺 llm_response".into());
    }
    let pairs = conversation_pairs(&file);
    if pairs.is_empty() {
        return Err("没有会话轮次请求可重建".into());
    }
    // 不变量 4：会话轮次请求体的 system 与首行 session_open.system 逐字节一致。
    for (request, _) in &pairs {
        if request["request"]["system"].as_str() != Some(system.as_str()) {
            return Err("llm_request.system 与会话 system 不一致".into());
        }
    }
    // 重建链：前缀延伸 + 响应回放项一致性（不变量 3 的机器可检形态）。
    for i in 0..pairs.len() {
        let (request, response) = pairs[i];
        let messages = request["request"]["messages"]
            .as_array()
            .ok_or("llm_request 缺 messages")?;
        // system 必须能从 session_open 重建（此处即逐字节一致断言）。
        if i + 1 < pairs.len() {
            let (next_request, _) = pairs[i + 1];
            let next = next_request["request"]["messages"]
                .as_array()
                .ok_or("下一条 llm_request 缺 messages")?;
            if next.len() <= messages.len() {
                return Err(format!(
                    "历史未增长：第 {} 轮 {} 条 → 第 {} 轮 {} 条",
                    i,
                    messages.len(),
                    i + 1,
                    next.len()
                ));
            }
            // 前缀逐字节一致。
            for (index, item) in messages.iter().enumerate() {
                if next[index] != *item {
                    return Err(format!(
                        "历史接续不一致：第 {i} 轮第 {index} 项在下一条请求里变了"
                    ));
                }
            }
            let delta = &next[messages.len()..];
            // 期望的响应回放头：reasoning 回放项（M306：原样、紧随其 assistant 之前，
            // 取 llm_response.reasoning——design §2 的回放项键）+ assistant 消息
            // （M372：空正文跳过）——与线上构造器逐字节同源。
            let mut expected_head: Vec<serde_json::Value> = session::assistant_item(
                response["text"].as_str().unwrap_or(""),
                response.get("reasoning"),
            );
            // 工具轮：reasoning 直接接成组调用项（M372：无空正文 assistant 项）。
            let calls = response["tool_calls"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            for call in &calls {
                expected_head.push(session::function_call_item(
                    call["id"].as_str().unwrap_or(""),
                    call["name"].as_str().unwrap_or(""),
                    call["arguments"].as_str().unwrap_or(""),
                ));
            }
            if delta.len() < expected_head.len() {
                return Err(format!(
                    "延伸段短于响应回放项：{delta:?} vs {expected_head:?}"
                ));
            }
            for (index, item) in expected_head.iter().enumerate() {
                if delta[index] != *item {
                    return Err(format!(
                        "响应回放项不一致（不变量 3）：延伸段第 {index} 项\n实际：{}\n期望：{}",
                        serde_json::to_string(&delta[index]).unwrap(),
                        serde_json::to_string(item).unwrap()
                    ));
                }
            }
            // 延伸段其余必须是 function_call_output 项，call_id 与调用同序配对
            // （M360：输出随调用成组在后）。
            let outputs = &delta[expected_head.len()..];
            if outputs.len() != calls.len() {
                return Err(format!(
                    "输出项数（{}）与调用数（{}）不等",
                    outputs.len(),
                    calls.len()
                ));
            }
            for (index, output) in outputs.iter().enumerate() {
                if output["type"].as_str() != Some("function_call_output") {
                    return Err(format!("延伸段尾项不是输出项：{output}"));
                }
                if output["call_id"] != calls[index]["id"] {
                    return Err(format!(
                        "输出项 call_id 与调用不配对：{} vs {}",
                        output["call_id"], calls[index]["id"]
                    ));
                }
            }
        }
    }
    Ok(())
}

/// 记录形状：首行 session_open（system 全文 + assembly 含 exists:false + provider /
/// model / thinking）、请求-响应成对、思考落盘（两种 provider 形状）、`<quote>` 消息
/// 逐字节在场、旧事件类绝迹。
#[test]
fn wire_shape_records_full_session() {
    let (f, path) = run_quote_turn("wire-shape");
    let file = f.read(&path);
    let open = &file.session_open;
    assert_eq!(open["kind"], "session_open");
    assert_eq!(open["provider"], "mock");
    // model 字段在场（mock 档无自己的模型，config-only 缺省下为空串——如实记录）。
    assert!(open.get("model").is_some());
    assert_eq!(open["thinking"], "high");
    assert!(
        open["system"]
            .as_str()
            .unwrap()
            .contains("Lumir 的内置助手"),
        "{open:?}"
    );
    // 装配清单：九个来源全在场（path_reference 由 change harness-path-link 追加在摘录段之后，
    // cron_reference 由 change add-cron-conversational-registration 追加在路径纪律之后，
    // workspace 由 change add-harness-vault-workspace-list 插在身份段之后），
    // vault 根 AGENTS.md / AGENTS.local.md 不存在如实记 exists:false。
    let assembly = open["assembly"].as_array().unwrap();
    assert_eq!(assembly.len(), 9, "{assembly:?}");
    assert!(
        assembly
            .iter()
            .any(|s| s["source"] == "path_reference" && s["exists"] == true),
        "{assembly:?}"
    );
    assert!(
        assembly
            .iter()
            .any(|s| s["source"] == "cron_reference" && s["exists"] == true),
        "{assembly:?}"
    );
    let vault_root = assembly
        .iter()
        .find(|s| s["source"] == "agents_vault_root")
        .unwrap();
    assert_eq!(vault_root["exists"], false, "{vault_root:?}");
    assert_eq!(vault_root["bytes"], 0);
    let vault_local = assembly
        .iter()
        .find(|s| s["source"] == "agents_vault_root_local")
        .unwrap();
    assert_eq!(vault_local["exists"], false, "{vault_local:?}");
    assert_eq!(vault_local["bytes"], 0, "{vault_local:?}");
    let skill_index = assembly
        .iter()
        .find(|s| s["source"] == "skill_index")
        .unwrap();
    // 空环境里索引仍有内置 lumir（change add-harness-self-knowledge）。
    assert_eq!(skill_index["skills"], 1);

    let pairs = conversation_pairs(&file);
    assert_eq!(pairs.len(), 2, "两轮工具循环 = 两对请求/响应");
    let (request0, response0) = pairs[0];
    // `<quote>` 消息逐字节在场。
    let first_user = &request0["request"]["messages"][0];
    assert_eq!(
        first_user["content"][0]["text"].as_str().unwrap(),
        QUOTE_MESSAGE
    );
    // 思考落盘（裁决点 1，design §2 双字段物理分离）：reasoning = 回放项原文
    // （provider 方言在场），thinking = 展示文本（字符串，密文永不入内）。
    assert_eq!(response0["reasoning"]["encrypted_content"], "resp-0");
    assert_eq!(
        response0["reasoning"]["content"][0]["text"],
        "需要先读 a.md。"
    );
    assert_eq!(response0["thinking"], "需要先读 a.md。");
    assert!(
        response0["thinking"].is_string(),
        "thinking 必须是展示文本字符串，不是回放项对象：{response0:?}"
    );
    let (_, response1) = pairs[1];
    assert_eq!(
        response1["reasoning"]["content"][0]["text"],
        "读完确认无误。"
    );
    assert_eq!(response1["thinking"], "读完确认无误。");
    // usage 并入响应；工具调用带原文参数；mock 因果链在场。
    assert_eq!(response0["usage"]["input_tokens"], 100);
    assert_eq!(
        response0["tool_calls"][0]["arguments"],
        "{\"path\":\"a.md\"}"
    );
    assert!(response0["mock_fixture"]
        .as_str()
        .unwrap()
        .contains("quote-thinking"));
    // 思考回放语义（M306 / M360）：reasoning 回放项原样、紧随其 assistant 之前入下一条请求。
    let messages1 = pairs[1].0["request"]["messages"].as_array().unwrap();
    assert_eq!(
        messages1[1], response0["reasoning"],
        "reasoning 回放项逐字节回放"
    );
    assert_eq!(messages1[1]["type"], "reasoning");
    assert_eq!(messages1[2]["role"], "assistant");
    assert_eq!(messages1[2]["content"][0]["text"], "先读文件。");
    // 工具结果（模型输入数据）逐字节在下一条请求的 messages 里。
    let wire = serde_json::to_string(&messages1).unwrap();
    assert!(wire.contains("demo body"), "{wire}");

    // 11 类被废弃的旧事件类一律不得出现（sidecar 只留决策类）。
    let raw = std::fs::read_to_string(&path).unwrap();
    for legacy in [
        "user_message",
        "assistant_text",
        "tool_call",
        "tool_result",
        "usage",
        "tool_denied",
        "compact",
        "session_reset",
        "approval_overwritten",
        "approval_withdrawn",
        "turn_abort_requested",
    ] {
        assert!(
            !raw.contains(&format!("\"kind\":\"{legacy}\"")),
            "废弃 kind {legacy} 绝迹：{raw}"
        );
    }
    check_recovery_sufficient(&path).expect("恢复充分性成立");
    let _ = f;
}

/// 恢复充分性属性测试的正向判据：一轮引用 + 思考 + 工具循环对话，
/// 仅凭 JSONL 逐字节重建每一轮发给模型的请求（check_recovery_sufficient 全绿）。
#[test]
fn recovery_sufficiency_holds_for_tool_loop_turn() {
    let (_f, path) = run_quote_turn("recovery-prop");
    check_recovery_sufficient(&path).expect("恢复充分性成立");
}

/// 反向验证（REVIEW.md 「断言等价于子串」条纪律：先造一个必让它 FAIL 的输入实测一次）：
/// 手改重建链上的一个字节——响应正文、reasoning 项、调用参数、输出结果、system
/// 各改一处，断言重建校验如实变红。
#[test]
fn recovery_sufficiency_fails_on_tampering() {
    // 篡改用例：（篡改函数, 篡改点名称）。
    type Tamper = fn(&str) -> String;
    let cases: Vec<(Tamper, &str)> = vec![
        // 响应正文被改（只改响应、不改下一条请求里的副本）：延伸段与响应回放项不一致。
        (|raw| raw.replacen("先读文件。", "先读文件!", 1), "响应正文"),
        // reasoning 密文被改（只改响应侧、不改回放进下一条请求的副本）：回放项不一致。
        (|raw| raw.replacen("resp-0", "resp-X", 1), "reasoning 项"),
        // 响应侧的调用参数被改（只改响应、不改下一条请求里的调用项）：
        // function_call 项与响应回放不一致——不变量 3 的判据正是这道分叉。
        (
            |raw| {
                raw.replacen(
                    r#""arguments":"{\"path\":\"a.md\"}""#,
                    r#""arguments":"{\"path\":\"b.md\"}""#,
                    1,
                )
            },
            "调用参数",
        ),
        // 首条请求里的用户消息被改（下一条请求里的副本未动）：前缀一致性如实变红。
        (|raw| raw.replacen("先读结论", "先读结沦", 1), "用户消息"),
        // session_open 的 system 被改：请求体 system 与首行不一致。
        (
            |raw| raw.replacen("Lumir 的内置助手", "Lumir 的冒牌助手", 1),
            "system",
        ),
    ];
    for (index, (tamper, what)) in cases.iter().enumerate() {
        let (_f, path) = run_quote_turn(&format!("tamper-{index}"));
        let raw = std::fs::read_to_string(&path).unwrap();
        let tampered = tamper(&raw);
        assert_ne!(tampered, raw, "{what}：篡改函数未生效");
        let tampered_path = path.with_file_name(format!("tampered-{index}.jsonl"));
        std::fs::write(&tampered_path, &tampered).unwrap();
        assert!(
            check_recovery_sufficient(&tampered_path).is_err(),
            "{what}：手改一处后重建校验必须变红，实际仍绿——判据没有区分度"
        );
    }
}

/// 恢复命令 roundtrip：从留存文件重建 Session——最后一条会话轮次 llm_request 的
/// 完整请求体（system + messages）原样灌回，锚点之后配对的末尾 llm_response 按
/// design §6.2 第 4 步折叠进灌回的 input（reasoning 回放项 + assistant 消息）；
/// 新会话续写新 JSONL（opened_from=restore、restored_from=源 id），新发出的请求
/// 以恢复的历史为前缀（恢复事实真正回流到发送路径）。
#[test]
fn resume_rebuilds_session_and_continues_in_new_file() {
    let f = Fixture::new("resume");
    f.write("a.md", "demo body\n");
    let config = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(quote_and_thinking_script(), "resume-src").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        QUOTE_MESSAGE.to_string(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let files = f.session_files();
    assert_eq!(files.len(), 1);
    let source_path = files[0].clone();
    let source_id = jsonl::JsonlWriter::session_id_from_path(&source_path).unwrap();
    let source_file = f.read(&source_path);
    let pairs = conversation_pairs(&source_file);
    let (anchor, trailing) = pairs.last().unwrap();
    let last_messages = anchor["request"]["messages"].as_array().unwrap().clone();
    // 合同期望的灌回结果 = 锚点 messages + 末尾响应折叠（reasoning 回放项 + assistant 消息）。
    let mut expected = last_messages.clone();
    for item in session::assistant_item(
        trailing["text"].as_str().unwrap_or(""),
        trailing.get("reasoning"),
    ) {
        expected.push(item);
    }

    // 恢复：先离开当前文件；新会话 id 立即给出，文件随首次真实请求发布。
    runtime.new_session(&f.scope()).unwrap();
    let info = runtime
        .resume_session(&f.scope(), &config, &source_id)
        .expect("恢复成功");
    assert!(jsonl::is_valid_session_id(&info.session_id));
    assert_ne!(info.session_id, source_id);
    assert_eq!(info.restored_items, expected.len());
    // 灌回的 input = 锚点请求逐字节 + 末尾响应折叠（design §6.2 第 4 步——
    // 末轮答复不丢，模型续聊时看得见自己的最后一答）。
    let restored_input = runtime
        .with_session(&f.scope(), |s| s.input().to_vec())
        .unwrap();
    assert_eq!(restored_input, expected, "灌回 = 锚点请求 + 末尾响应折叠");
    // 折叠内容逐项在位：reasoning 回放项原样、assistant 消息是末轮正文。
    let tail = &restored_input[last_messages.len()..];
    assert_eq!(tail[0], trailing["reasoning"], "reasoning 回放项原样折叠");
    assert_eq!(tail[1]["role"], "assistant");
    assert_eq!(tail[1]["content"][0]["text"], "读完了。");

    // 续聊：新发的请求以恢复的历史为逐字节前缀；新文件随首条记录创建。
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink2 = CollectSink::default();
    let mut client2 = MockClient::from_str(
        r#"{"responses": [{"text": "接着上面继续。"}]}"#,
        "resume-cont",
    )
    .unwrap();
    drive_turn(
        &sink2,
        &runtime,
        &f.scope(),
        &config,
        "继续".to_string(),
        &mut client2,
    );
    runtime.release_turn(&f.scope());
    // 新文件首行：opened_from=restore + restored_from=源会话 id（谱系链）；
    // system / assembly 沿用源文件的装配事实。
    let files_now = f.session_files();
    assert_eq!(files_now.len(), 2, "恢复续写新文件：{files_now:?}");
    let new_path = files_now
        .iter()
        .find(|p| {
            jsonl::JsonlWriter::session_id_from_path(p).as_deref() == Some(info.session_id.as_str())
        })
        .expect("新文件即恢复返回的 session id");
    let new_file = f.read(new_path);
    assert_eq!(new_file.session_open["opened_from"], "restore");
    assert_eq!(new_file.session_open["restored_from"], source_id);
    assert_eq!(
        new_file.session_open["system"],
        source_file.session_open["system"]
    );
    assert_eq!(
        new_file.session_open["assembly"],
        source_file.session_open["assembly"]
    );
    let pairs = conversation_pairs(&new_file);
    assert_eq!(pairs.len(), 1);
    let continued_messages = pairs[0].0["request"]["messages"].as_array().unwrap();
    assert!(
        continued_messages.len() > expected.len(),
        "新请求在恢复历史之后延伸"
    );
    for (index, item) in expected.iter().enumerate() {
        assert_eq!(
            continued_messages[index], *item,
            "恢复的历史是新请求的逐字节前缀"
        );
    }
    // 源文件封闭：行数不变。
    let before_lines = std::fs::read_to_string(&source_path)
        .unwrap()
        .lines()
        .count();
    let source_now = f.read(&source_path);
    assert_eq!(source_now.records.len(), source_file.records.len());
    assert_eq!(
        std::fs::read_to_string(&source_path)
            .unwrap()
            .lines()
            .count(),
        before_lines
    );

    // 防线：形态校验与 vault 归属校验。
    let err = runtime
        .resume_session(&f.scope(), &config, "../etc/passwd")
        .unwrap_err();
    assert_eq!(err.code, "harness_session_invalid");
    let vault_b = f.root.join("vault-b");
    std::fs::create_dir_all(&vault_b).unwrap();
    let scope_b = VaultScope {
        root: vault_b,
        policy: IgnorePolicy::load(
            &f.root.join("vault-b"),
            &[".gitignore".to_string()],
            &lumir_lib::config::VaultConfig::default().ignore,
        ),
        // 与 A 共用同一个 vault 目录名：本用例构造的是「文件被手工挪进别的 vault 目录」的现场
        // ——归属判据是首行 vault_root、不是目录（design §3），所以这里仍须撞 mismatch。
        vault_id: VAULT_ID.to_string(),
        session: None,
    };
    let err = runtime
        .resume_session(&scope_b, &config, &source_id)
        .unwrap_err();
    assert_eq!(err.code, "harness_session_vault_mismatch");
}

/// 恢复折叠的边界用例（design §6.2 第 4 步的「带悬空调用」形态）：会话结束在
/// loop_max 收口——最后一条 llm_response 带 tool_calls、调用已执行且输出已入历史，
/// 但那些输出从未进任何 llm_request（模型输入数据，wire 里无处可取）。折叠按 design
/// 边界口径原样灌回 function_call 项（无输出项）——灌回结果如实可答，不静默截断。
#[test]
fn resume_folds_trailing_response_with_dangling_tool_calls() {
    let f = Fixture::new("resume-dangling");
    f.write("a.md", "x\n");
    let mut config = mock_config();
    config.loop_max = 2;
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    // 两轮都继续调工具：第二轮的调用执行完（fc2/fco2 入历史）即触 loop_max 收口——
    // 末条响应带悬空调用（其输出不在任何请求体里）。
    let script = r#"{"responses": [
        {"tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]},
        {"tool_calls": [{"id": "c2", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]}
    ]}"#;
    let mut client = MockClient::from_str(script, "dangling").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let files = f.session_files();
    let source = f.read(&files[0]);
    let pairs = conversation_pairs(&source);
    assert_eq!(pairs.len(), 2);
    let (anchor, trailing) = pairs[1];
    assert_eq!(trailing["tool_calls"][0]["id"], "c2");
    let anchor_messages = anchor["request"]["messages"].as_array().unwrap().clone();
    // 线上会话此刻持有的 input（含 fc2/fco2）——wire 只能重建到锚点 + 折叠。
    let live_input = runtime
        .with_session(&f.scope(), |s| s.input().to_vec())
        .unwrap();
    assert!(
        live_input
            .iter()
            .any(|i| i["type"] == "function_call_output" && i["call_id"] == "c2"),
        "现场实证：c2 的输出已入历史但不在任何请求体里"
    );

    let source_id = jsonl::JsonlWriter::session_id_from_path(&files[0]).unwrap();
    runtime.new_session(&f.scope()).unwrap();
    let info = runtime
        .resume_session(&f.scope(), &config, &source_id)
        .expect("恢复成功");
    let restored = runtime
        .with_session(&f.scope(), |s| s.input().to_vec())
        .unwrap();
    // 折叠结果 = 锚点 messages + 悬空的 function_call 项（design 边界口径：原样灌回，
    // 无输出项可灌——响应未携带、wire 里也没有）。
    assert_eq!(
        info.restored_items,
        anchor_messages.len() + 1,
        "折叠恰好新增一条 function_call 项"
    );
    assert_eq!(restored[..anchor_messages.len()], anchor_messages[..]);
    let tail = &restored[anchor_messages.len()..];
    assert_eq!(tail.len(), 1, "{tail:?}");
    assert_eq!(tail[0]["type"], "function_call");
    assert_eq!(tail[0]["call_id"], "c2");
    assert_eq!(tail[0]["name"], "vault_read");
    // 区分度反向自证：悬空项不得凭空长出输出项（那需要 wire 里没有的第二事实源）。
    assert!(
        !restored
            .iter()
            .any(|i| i["type"] == "function_call_output" && i["call_id"] == "c2"),
        "悬空调用按原样灌回，不得伪造输出项"
    );
}

/// 压缩的文件边界：旧文件封闭（压缩调用自身的 llm_request / llm_response 落在旧文件
/// 末尾），新文件首行 opened_from=compact 且 compact_summary 在场，压缩后继续的轮次
/// 只追加进新文件。
#[test]
fn compact_closes_old_file_and_opens_summary_file() {
    let f = Fixture::new("compact-boundary");
    let mut config = mock_config();
    config.warn_ctx_pct = 50.0;
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let script = r#"{"responses": [
        {"text": "长回答。", "usage": {"input_tokens": 120000, "cached_tokens": 60000, "output_tokens": 500}},
        {"text": "会话摘要：前面在聊阈值压缩。"},
        {"text": "压缩后继续。"}
    ]}"#;
    let mut client = MockClient::from_str(script, "compact").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问个大的".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    // 压缩在轮末触发：新文件此刻还只有挂起句柄（惰性，首条记录时创建）——旧文件唯一。
    let files = f.session_files();
    assert_eq!(files.len(), 1, "压缩后新文件惰性未建：{files:?}");
    let old = f.read(&files[0]);
    // 旧文件：会话轮次对 + 压缩调用对（压缩请求体 system 是压缩指令，被会话轮次判据排除）。
    let old_pairs = conversation_pairs(&old);
    assert_eq!(old_pairs.len(), 1, "旧文件里一轮会话轮次：{old_pairs:?}");
    let kinds: Vec<&str> = old
        .records
        .iter()
        .skip(1)
        .map(|r| r["kind"].as_str().unwrap())
        .collect();
    assert_eq!(
        kinds,
        vec!["llm_request", "llm_response", "llm_request", "llm_response"],
        "{kinds:?}"
    );
    let compact_request = &old.records[old.records.len() - 2];
    assert_ne!(
        compact_request["request"]["system"], old.session_open["system"],
        "压缩调用的 system 是压缩指令，不是会话 system"
    );
    let compact_response = old.records.last().unwrap();
    assert_eq!(compact_response["text"], "会话摘要：前面在聊阈值压缩。");

    // 压缩后的轮次只进新文件；旧文件封闭。
    let old_lines = std::fs::read_to_string(&files[0]).unwrap().lines().count();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink2 = CollectSink::default();
    let mut client2 = MockClient::from_str(script, "compact2").unwrap();
    client2.complete(
        &llm::Request {
            system: "x".into(),
            input: vec![],
            tools: vec![],
            effort: Default::default(),
        },
        &llm::DiscardStreamSink,
    );
    client2.complete(
        &llm::Request {
            system: "x".into(),
            input: vec![],
            tools: vec![],
            effort: Default::default(),
        },
        &llm::DiscardStreamSink,
    );
    drive_turn(
        &sink2,
        &runtime,
        &f.scope(),
        &config,
        "接着问".into(),
        &mut client2,
    );
    runtime.release_turn(&f.scope());
    // 新文件随首条记录创建：首行 compact + 摘要；系统上下文重新装配（三处装配点之一）。
    // 注意不依赖目录排序——同毫秒建立的 id 按随机段排序，按身份（≠ 旧文件）取。
    let files_now = f.session_files();
    assert_eq!(files_now.len(), 2, "压缩开新文件：{files_now:?}");
    let new_path = files_now
        .iter()
        .find(|p| **p != files[0])
        .expect("新文件即非旧文件的那份");
    let new = f.read(new_path);
    assert_eq!(new.session_open["opened_from"], "compact");
    assert_eq!(
        new.session_open["compact_summary"],
        "会话摘要：前面在聊阈值压缩。"
    );
    assert!(new.session_open["system"]
        .as_str()
        .unwrap()
        .contains("Lumir 的内置助手"));
    // 新文件承接了压缩后的轮次：首行之外有记录。
    assert!(new.records.len() > 1, "新文件承接压缩后的轮次");
    check_recovery_sufficient(new_path).expect("新文件的恢复充分性成立");
    assert_eq!(
        std::fs::read_to_string(&files[0]).unwrap().lines().count(),
        old_lines,
        "旧文件封闭不再追加"
    );
}

/// sidecar 决策类收口：批准决定（llm_error / loop_max_reached 见下两条）——
/// approval 在列，且作为非 wire 记录不打断请求-响应配对。
#[test]
fn sidecar_records_approval_decision() {
    let f = Fixture::new("sidecar-approval");
    f.write("a.md", "old\n");
    f.write(
        ".lumir/permissions.json",
        "{\"deny\": [], \"tier\": \"ask\"}\n",
    );
    let config = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let script = r#"{"responses": [
        {"tool_calls": [{"id": "c1", "name": "vault_delete",
            "arguments": "{\"path\":\"a.md\"}"}]},
        {"text": "收到。"}
    ]}"#;
    let mut client = MockClient::from_str(script, "approval").unwrap();
    let worker = {
        let sink = sink.clone();
        let runtime = runtime.clone();
        let scope = f.scope();
        let config = config.clone();
        std::thread::spawn(move || {
            drive_turn(
                &sink,
                &runtime,
                &scope,
                &config,
                "删掉 a.md".into(),
                &mut client,
            );
        })
    };
    for _ in 0..500 {
        if sink
            .0
            .lock()
            .unwrap()
            .iter()
            .any(|e| e["type"] == "approval_request")
        {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let id = sink
        .0
        .lock()
        .unwrap()
        .iter()
        .find(|e| e["type"] == "approval_request")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    runtime
        .with_session(&f.scope(), |s| s.resolve_approval(&id, true, None))
        .expect("resolve ok")
        .expect("resolve ok");
    worker.join().unwrap();
    runtime.release_turn(&f.scope());

    let files = f.session_files();
    let file = f.read(&files[0]);
    let approval = file
        .records
        .iter()
        .find(|r| r["kind"] == "approval")
        .expect("approval sidecar 在列");
    assert_eq!(approval["tool"], "vault_delete");
    assert_eq!(approval["decision"], "approved");
    // 人的批准只对那一次调用有效：sidecar 里没有「本会话不再问 / 以后都允许」的终态字段。
    assert!(approval.get("remember").is_none() && approval.get("persist_rule").is_none());
    // sidecar 不打断配对：会话轮次对完整。
    assert_eq!(conversation_pairs(&file).len(), 2);
    check_recovery_sufficient(&files[0]).expect("恢复充分性成立");
}

/// sidecar 决策类：LLM 调用失败——llm_response 带 error 字段（wire 成对），
/// llm_error sidecar 在列（决策类）。
#[test]
fn sidecar_records_llm_error() {
    let f = Fixture::new("sidecar-error");
    let config = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let script = r#"{"responses": [
        {"error": {"code": "rate_limit", "message": "slow down"}}
    ]}"#;
    let mut client = MockClient::from_str(script, "error").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let files = f.session_files();
    let file = f.read(&files[0]);
    let kinds: Vec<&str> = file
        .records
        .iter()
        .skip(1)
        .map(|r| r["kind"].as_str().unwrap())
        .collect();
    assert_eq!(
        kinds,
        vec!["llm_request", "llm_response", "llm_error"],
        "{kinds:?}"
    );
    assert_eq!(file.records[2]["error"], "rate_limit: slow down");
    check_recovery_sufficient(&files[0]).expect("失败轮同样满足成对不变量");
}

/// sidecar 决策类：工具循环上限——loop_max_reached 在列，且提示文本照常入历史。
#[test]
fn sidecar_records_loop_max() {
    let f = Fixture::new("sidecar-loopmax");
    f.write("a.md", "x\n");
    let mut config = mock_config();
    config.loop_max = 2;
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let script = r#"{"responses": [
        {"tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]},
        {"tool_calls": [{"id": "c2", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]}
    ]}"#;
    let mut client = MockClient::from_str(script, "loopmax").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let files = f.session_files();
    let file = f.read(&files[0]);
    let record = file
        .records
        .iter()
        .find(|r| r["kind"] == "loop_max_reached")
        .expect("loop_max_reached sidecar 在列");
    assert_eq!(record["loop_max"], 2);
}

/// deny 类工具的 wire 留痕（tool_denied 事件类已废弃的替代口径）：带 permission_denied
/// 错误码的工具结果随历史逐字节进下一条 llm_request.messages。
#[test]
fn sidecar_deny_result_lives_in_next_request() {
    let f2 = Fixture::new("sidecar-deny");
    f2.write("a.md", "old\n");
    // 确定性拒绝：vault 命令规则 forbid（旧的用户 deny 规则表已退役）。
    f2.write(
        ".lumir/permissions.json",
        "{\"deny\": [], \"commands\": [{\"pattern\": \"npm run deploy*\", \"decision\": \"forbid\"}]}\n",
    );
    let config2 = mock_config();
    let runtime2 = Runtime::default();
    runtime2.acquire_turn(&f2.scope(), &config2).unwrap();
    let sink2 = CollectSink::default();
    let script2 = r#"{"responses": [
        {"tool_calls": [{"id": "c1", "name": "cli_run",
            "arguments": "{\"command\":\"npm\",\"args\":[\"run\",\"deploy\"],\"purpose\":\"部署\"}"}]},
        {"text": "好的，那我不部署了。"}
    ]}"#;
    let mut client2 = MockClient::from_str(script2, "deny").unwrap();
    drive_turn(
        &sink2,
        &runtime2,
        &f2.scope(),
        &config2,
        "改一下".into(),
        &mut client2,
    );
    runtime2.release_turn(&f2.scope());
    let files2 = f2.session_files();
    let file2 = f2.read(&files2[0]);
    let pairs2 = conversation_pairs(&file2);
    let wire = serde_json::to_string(&pairs2[1].0["request"]["messages"]).unwrap();
    assert!(
        wire.contains("permission_denied"),
        "deny 结果随历史进下一条 llm_request.messages：{wire}"
    );
    check_recovery_sufficient(&files2[0]).expect("deny 轮恢复充分性成立");
}

/// 直接写一份合成的会话留存（首行 session_open；`user_text` 非空时接一条 llm_request）。
/// 用于列举 / 删除的定向用例：文件名 / vault_root / 信封 ts / 首条用户消息都在掌控内。
/// 返回落盘路径（调用方据此断言「产品没碰过它」这类判据）。`dir` 由调用方给：本 vault 的
/// 会话目录（`Fixture::sessions_dir()`）或 `sessions/` 根（旧布局残留的现场）。
fn write_raw_session(
    dir: &Path,
    id: &str,
    ts: u64,
    vault_root: &str,
    user_text: Option<&str>,
) -> PathBuf {
    let mut lines = vec![serde_json::json!({
        "ts": ts,
        "payload": {
            "kind": "session_open",
            "session_id": id,
            "vault_root": vault_root,
            "opened_from": "new",
            "provider": "mock",
            "model": "mock-model",
            "thinking": "high",
            "system": "S",
            "assembly": [],
        }
    })
    .to_string()];
    if let Some(text) = user_text {
        lines.push(
            serde_json::json!({
                "ts": ts + 1,
                "payload": {
                    "kind": "llm_request",
                    "request": {
                        "system": "S",
                        "messages": [
                            {"role": "user", "content": [{"type": "input_text", "text": text}]}
                        ],
                    },
                }
            })
            .to_string(),
        );
    }
    let path = dir.join(format!("{id}.jsonl"));
    std::fs::write(&path, format!("{}\n", lines.join("\n"))).unwrap();
    path
}

/// 会话列举（change reshape-harness-session-recording 任务 2.1）：按 vault 归属过滤
/// （与恢复命令同一口径）、按 session id 时间序前缀倒序、会话名取文件内第一条
/// llm_request 的首条 user 消息原文（截断归前端）；归属他人 / 损坏的文件不进列表。
#[test]
fn list_sessions_filters_by_vault_and_orders_descending() {
    let f = Fixture::new("list-sessions");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let vault_root = f.vault().display().to_string();
    let other_root = f.root.join("vault-b").display().to_string();
    // 三份本 vault（id 时间序可辨；其中一份还没有用户消息）+ 一份他 vault + 一份损坏。
    write_raw_session(
        &dir,
        "s1759912000-aaaaaa",
        1759912000,
        &vault_root,
        Some("最早的问题"),
    );
    write_raw_session(&dir, "s1759912010-cccccc", 1759912010, &vault_root, None);
    write_raw_session(
        &dir,
        "s1759912005-bbbbbb",
        1759912005,
        &vault_root,
        Some("中间的问题"),
    );
    write_raw_session(
        &dir,
        "s1759912002-dddddd",
        1759912002,
        &other_root,
        Some("别的 vault"),
    );
    std::fs::write(dir.join("broken.jsonl"), "{ 不是 JSON\n").unwrap();
    // 旧布局残留：`sessions/` **根**下的平铺文件——内容完全合法、`vault_root` 也是本 vault，
    // 但产品 MUST NOT 读它（单一布局、无双读过渡层；design §5）。它的归位归一次性脚本，
    // 可见证据是脚本输出与目录结构，不是运行时行为。id 的时间序排在 bbbbbb 与 aaaaaa 之间，
    // 一旦被读进列表，下面的 ids 断言必红（判据有区分度）。
    let flat = write_raw_session(
        &f.root.join("xdg/lumir/harness/sessions"),
        "s1759912001-ffffff",
        1759912001,
        &vault_root,
        Some("平铺残留的问题"),
    );

    let list = list_sessions(&f.scope()).unwrap();
    let ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "s1759912010-cccccc",
            "s1759912005-bbbbbb",
            "s1759912000-aaaaaa"
        ],
        "仅本 vault、按时间倒序（根下平铺残留不在列）：{list:?}"
    );
    assert!(flat.exists(), "产品 MUST NOT 删除 / 搬动根下平铺文件");
    // ts = 首行 session_open 信封的 UNIX 秒。
    assert_eq!(list[0].ts, Some(1759912010));
    // 会话名 = 首条 user 消息原文（未截断）；无用户消息的会话为 None。
    let by_id = |id: &str| list.iter().find(|s| s.session_id == id).unwrap();
    assert_eq!(by_id("s1759912010-cccccc").first_user_text, None);
    assert_eq!(
        by_id("s1759912005-bbbbbb").first_user_text.as_deref(),
        Some("中间的问题")
    );
    assert_eq!(
        by_id("s1759912000-aaaaaa").first_user_text.as_deref(),
        Some("最早的问题")
    );
}

/// 恢复出的会话同样可列举（任务 2.1 与恢复的联动）：恢复 + 续聊一轮后新留存文件落盘，
/// 其首条用户消息就在灌回的 input 里（源会话首条用户消息）——会话名列得出**问题段落**
///（M662：卡片元素不作名，回落口径与前端活态一致）。
#[test]
fn resumed_session_is_listable_with_first_user_text() {
    let f = Fixture::new("list-resume");
    f.write("a.md", "demo body\n");
    let config = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(quote_and_thinking_script(), "list-resume-src").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        QUOTE_MESSAGE.to_string(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let files = f.session_files();
    let source_id = jsonl::JsonlWriter::session_id_from_path(&files[0]).unwrap();
    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(list.len(), 1, "{list:?}");
    assert_eq!(list[0].session_id, source_id);
    // M662：会话名素材 = 首个问题段落（卡片元素与 XML 实体不作名，见 QUOTE_MESSAGE_NAME）。
    assert_eq!(list[0].first_user_text.as_deref(), Some(QUOTE_MESSAGE_NAME));
    assert!(list[0].ts.is_some());

    // 离开当前文件后恢复 + 续聊一轮：首次真实请求发布，恢复出的会话随即出现在列举里。
    runtime.new_session(&f.scope()).unwrap();
    let info = runtime
        .resume_session(&f.scope(), &config, &source_id)
        .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink2 = CollectSink::default();
    let mut client2 = MockClient::from_str(
        r#"{"responses": [{"text": "接着上面继续。"}]}"#,
        "list-resume-cont",
    )
    .unwrap();
    drive_turn(
        &sink2,
        &runtime,
        &f.scope(),
        &config,
        "继续".to_string(),
        &mut client2,
    );
    runtime.release_turn(&f.scope());

    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(list.len(), 2, "{list:?}");
    let restored = list
        .iter()
        .find(|s| s.session_id == info.session_id)
        .expect("恢复出的会话可列举");
    assert_eq!(
        restored.first_user_text.as_deref(),
        Some(QUOTE_MESSAGE_NAME),
        "恢复会话的首条用户消息 = 灌回 input 的第一条（源会话首条用户消息），M662 起取首个问题段落"
    );
    // 源会话仍在列（列举不隐藏源）。
    assert!(list.iter().any(|s| s.session_id == source_id));
}

/// 会话名剥离（M396，design §6.1「与标题栏会话名同口径」）：留存的 user 消息是装配后的
/// 全文（提问 + 自动注入的「当前编辑器上下文」节），列举返回的 `first_user_text` 只含
/// 用户原始提问段——修前带回节头与换行，选择器名字与标题栏不同口径。
#[test]
fn first_user_text_strips_injected_context_section() {
    let f = Fixture::new("strip-context");
    f.write("a.md", "demo body\n");
    let config = mock_config();
    let runtime = Runtime::default();
    // 生产路径同形（harness_send）：装配成全文后交给工具循环，留存记的就是这个全文。
    let block = turn::parse_context(r#"{"path":"a.md"}"#).unwrap();
    let question = "这段代码在做什么？";
    let assembled = turn::assemble_user_message(question, &block);
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [{"text": "先读文件。"}]}"#,
        "strip-context",
    )
    .unwrap();
    turn::run_turn_for(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        assembled.text.clone(),
        assembled.context_section.clone(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    // 现场自证：留存里确实是「提问 + 注入节」的全文（否则下面的剥离断言在没有节时恒真，
    // REVIEW.md 「断言等价于子串」条）。
    let files = f.session_files();
    let recorded = f.read(&files[0]);
    let recorded_text = recorded
        .records
        .iter()
        .find(|r| r["kind"] == "llm_request")
        .expect("留存里有 llm_request")["request"]["messages"][0]["content"][0]["text"]
        .as_str()
        .expect("首条 user 消息是文本")
        .to_string();
    assert!(
        recorded_text.starts_with(question) && recorded_text.contains(turn::CONTEXT_SECTION_HEADER),
        "留存全文 = 提问 + 注入节：{recorded_text}"
    );

    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(list.len(), 1, "{list:?}");
    assert_eq!(
        list[0].first_user_text.as_deref(),
        Some(question),
        "会话名素材 = 原始提问段"
    );
    assert!(
        !list[0]
            .first_user_text
            .as_deref()
            .unwrap()
            .contains(turn::CONTEXT_SECTION_HEADER),
        "会话名素材不含注入节：{:?}",
        list[0].first_user_text
    );
}

// ---------------------------------------------------------------------------
// 会话删除（M406，`harness_delete_session` 的实现体 `Runtime::delete_session`）
// ---------------------------------------------------------------------------

/// 删除 = 文件消失 + 列表不再列出；目标已不存在按幂等成功（重复删除不报错）。
#[test]
fn delete_session_removes_file_and_is_idempotent() {
    let f = Fixture::new("delete-basic");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let vault_root = f.vault().display().to_string();
    write_raw_session(
        &dir,
        "s1759912000-aaaaaa",
        1759912000,
        &vault_root,
        Some("甲"),
    );
    write_raw_session(
        &dir,
        "s1759912005-bbbbbb",
        1759912005,
        &vault_root,
        Some("乙"),
    );
    let runtime = Runtime::default();

    runtime
        .delete_session(&f.scope(), "s1759912000-aaaaaa")
        .unwrap();
    assert!(
        !dir.join("s1759912000-aaaaaa.jsonl").exists(),
        "删除后文件消失"
    );
    let list = list_sessions(&f.scope()).unwrap();
    let ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
    assert_eq!(ids, ["s1759912005-bbbbbb"], "列表不再列出已删会话");

    // 幂等：再删一次（文件已不在）仍是 Ok。
    runtime
        .delete_session(&f.scope(), "s1759912000-aaaaaa")
        .unwrap();
}

/// 防线：活跃会话拒删（writer 还指着这份文件；release_turn 后会话仍在 sessions 表里，
/// 仍算活跃）；非法 id（含路径穿越形态）拒绝；他 vault 留存拒删且文件不动。
#[test]
fn delete_session_guards_active_invalid_and_foreign() {
    let f = Fixture::new("delete-guards");
    f.write("a.md", "demo body\n");
    let config = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let mut client =
        MockClient::from_str(r#"{"responses": [{"text": "好。"}]}"#, "delete-guards").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "留个文件".to_string(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let files = f.session_files();
    assert_eq!(files.len(), 1);
    let active_id = jsonl::JsonlWriter::session_id_from_path(&files[0]).unwrap();
    let err = runtime.delete_session(&f.scope(), &active_id).unwrap_err();
    assert_eq!(err.code, "harness_session_active", "活跃会话拒删");
    assert!(files[0].exists(), "拒删后文件仍在");

    // 非法 id（路径穿越形态）拒绝——is_valid_session_id 的目录穿越防线。
    let err = runtime.delete_session(&f.scope(), "../escape").unwrap_err();
    assert_eq!(err.code, "harness_session_invalid");

    // 他 vault 的留存拒删（与列举 / 恢复同一归属口径），文件不动。
    let dir = f.sessions_dir();
    write_raw_session(
        &dir,
        "s1759912002-dddddd",
        1759912002,
        "/tmp/other-vault",
        Some("别的 vault"),
    );
    let err = runtime
        .delete_session(&f.scope(), "s1759912002-dddddd")
        .unwrap_err();
    assert_eq!(err.code, "harness_session_vault_mismatch");
    assert!(
        dir.join("s1759912002-dddddd.jsonl").exists(),
        "拒删后文件仍在"
    );
}

// ---------------------------------------------------------------------------
// 按 vault 分目录（change harness-sessions-per-vault：sessions/<vault 稳定 id>/）
// ---------------------------------------------------------------------------

/// 某目录下的 `*.jsonl`（按文件名排序 = session id 时间序；目录不存在回空）。
fn jsonl_files_in(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|p| p.extension().map(|x| x == "jsonl").unwrap_or(false))
                .collect()
        })
        .unwrap_or_default();
    files.sort();
    files
}

/// 新布局的核心判据（change harness-sessions-per-vault）：会话落 `sessions/<vault 稳定 id>/`，
/// 列举 / 恢复 / 删除**只读本 vault 的目录**——两个 vault 的会话互不可见；且产品运行时
/// **不含旧布局读取路径**（根下平铺残留不参与列举 / 恢复 / 删除；单一布局、无双读过渡层，
/// design §3/§5）。归属判据本身不变（首行 `session_open.vault_root`，见上面的跨 vault 用例）。
#[test]
fn sessions_are_partitioned_per_vault_and_flat_leftovers_are_invisible() {
    let f = Fixture::new("per-vault");
    f.write("a.md", "demo body\n");
    let config = mock_config();
    // 第二个 vault：**另一个目录名**（真实的两个 vault 现场），与 `Fixture::scope()` 的
    // vault-test-1 分置。
    let vault_b = f.root.join("vault-b");
    std::fs::create_dir_all(&vault_b).unwrap();
    let scope_b = VaultScope {
        root: vault_b.clone(),
        policy: IgnorePolicy::load(
            &vault_b,
            &[".gitignore".to_string()],
            &lumir_lib::config::VaultConfig::default().ignore,
        ),
        vault_id: "vault-test-2".to_string(),
        session: None,
    };
    let runtime = Runtime::default();
    let scope_a = f.scope();

    // 两个 vault 各跑一轮真回合（mock 脚本单条响应，每轮从脚本头重放）。
    for (scope, marker) in [
        (&scope_a, "本 vault 的问题"),
        (&scope_b, "另一个 vault 的问题"),
    ] {
        runtime.acquire_turn(scope, &config).unwrap();
        let sink = CollectSink::default();
        let mut client =
            MockClient::from_str(r#"{"responses": [{"text": "好。"}]}"#, "per-vault").unwrap();
        drive_turn(
            &sink,
            &runtime,
            scope,
            &config,
            marker.to_string(),
            &mut client,
        );
        runtime.release_turn(scope);
        assert_eq!(sink.0.lock().unwrap().last().unwrap()["type"], "done");
    }

    // 分置：各 vault 目录各恰一份，首行 vault_root 与该 vault 根逐字一致。
    let sessions_root = f.root.join("xdg/lumir/harness/sessions");
    let dir_a = f.sessions_dir();
    let dir_b = sessions_root.join("vault-test-2");
    let files_a = jsonl_files_in(&dir_a);
    let files_b = jsonl_files_in(&dir_b);
    assert_eq!(files_a.len(), 1, "A 的目录里恰一份：{files_a:?}");
    assert_eq!(files_b.len(), 1, "B 的目录里恰一份：{files_b:?}");
    assert_eq!(
        f.read(&files_a[0]).session_open["vault_root"],
        f.vault().display().to_string()
    );
    assert_eq!(
        f.read(&files_b[0]).session_open["vault_root"],
        vault_b.display().to_string()
    );
    // 新布局是唯一布局：根下不落平铺文件。
    assert!(
        jsonl_files_in(&sessions_root).is_empty(),
        "sessions/ 根下不得有平铺文件"
    );

    // 列举范围：各见各的。
    let a_id = jsonl::JsonlWriter::session_id_from_path(&files_a[0]).unwrap();
    let b_id = jsonl::JsonlWriter::session_id_from_path(&files_b[0]).unwrap();
    let list_a = list_sessions(&scope_a).unwrap();
    assert_eq!(
        list_a
            .iter()
            .map(|s| s.session_id.as_str())
            .collect::<Vec<_>>(),
        [a_id.as_str()],
        "A 看不到 B 的会话：{list_a:?}"
    );
    let list_b = list_sessions(&scope_b).unwrap();
    assert_eq!(
        list_b
            .iter()
            .map(|s| s.session_id.as_str())
            .collect::<Vec<_>>(),
        [b_id.as_str()],
        "B 看不到 A 的会话：{list_b:?}"
    );

    // 恢复 / 删除也只在本 vault 目录内命中：拿 A 的 id 去 B —— 分目录让跨 vault 入口先撞
    // 「读不到」（归属过滤仍在，见上面的 mismatch 用例）；删除幂等成功但绝不碰 A 的文件。
    let err = runtime
        .resume_session(&scope_b, &config, &a_id)
        .unwrap_err();
    assert_eq!(
        err.code, "harness_session_unreadable",
        "B 目录里没有 A 的会话"
    );
    runtime.delete_session(&scope_b, &a_id).unwrap();
    assert!(files_a[0].exists(), "跨 vault 删除 MUST NOT 碰 A 的文件");

    // 产品不读旧布局：根下平铺一份**完全合法**的文件（首行 vault_root 就是本 vault 根）——
    // 列举不列它、恢复读不到、删除不碰它。归位是仓内一次性脚本的事（不在这里）。
    let flat = write_raw_session(
        &sessions_root,
        "s1759912001-ffffff",
        1759912001,
        &f.vault().display().to_string(),
        Some("平铺残留的问题"),
    );
    let list_a = list_sessions(&scope_a).unwrap();
    assert_eq!(list_a.len(), 1, "根下平铺残留不参与列举：{list_a:?}");
    assert_eq!(list_a[0].session_id, a_id);
    let err = runtime
        .resume_session(&scope_a, &config, "s1759912001-ffffff")
        .unwrap_err();
    assert_eq!(err.code, "harness_session_unreadable");
    runtime
        .delete_session(&scope_a, "s1759912001-ffffff")
        .unwrap();
    assert!(flat.exists(), "跨布局删除 MUST NOT 碰根下平铺文件");
}

/// 跨方言恢复（change add-harness-chat-completions-dialect，任务 4.2/4.3）：Responses 时期
/// 留存的会话（`session_open.wire_api = "responses"`，历史项是 Responses canonical 形态）
/// 以 chat 方言恢复续聊——留存项不被改写，发送边界的翻译层把同一份历史逐字段译成 chat
/// messages；恢复充分性在两种方言下各自成立（仅凭 JSONL 的 request + `wire_api` 能重建
/// wire 体，重建两次逐字节一致 ⇒ 无隐藏状态）。
#[test]
fn restored_responses_session_translates_to_chat_messages() {
    let f = Fixture::new("chat-dialect-restore");
    f.write("a.md", "demo body\n");
    // ① 源会话：mock 方言（首行记 responses；历史项与任何 Responses 时期真实会话同形）。
    let mock = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &mock).unwrap();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(quote_and_thinking_script(), "chat-restore-src").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &mock,
        QUOTE_MESSAGE.to_string(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let files = f.session_files();
    assert_eq!(files.len(), 1);
    let source_id = jsonl::JsonlWriter::session_id_from_path(&files[0]).unwrap();
    assert_eq!(
        f.read(&files[0]).session_open["wire_api"],
        "responses",
        "mock 档也记录缺省方言（字段不缺席）"
    );

    // ② 离开当前文件后以 chat 方言恢复：新文件首行记录**当前**方言（恢复充分性的推导依据）。
    let chat = kimi_chat_config();
    runtime.new_session(&f.scope()).unwrap();
    let info = runtime
        .resume_session(&f.scope(), &chat, &source_id)
        .expect("恢复成功");
    runtime.acquire_turn(&f.scope(), &chat).unwrap();
    let sink2 = CollectSink::default();
    let mut client2 = MockClient::from_str(
        r#"{"responses":[{"text":"接着来。"}]}"#,
        "chat-restore-cont",
    )
    .unwrap();
    drive_turn(
        &sink2,
        &runtime,
        &f.scope(),
        &chat,
        "继续".to_string(),
        &mut client2,
    );
    runtime.release_turn(&f.scope());
    let files_now = f.session_files();
    assert_eq!(files_now.len(), 2, "恢复续写新文件：{files_now:?}");
    let new_path = files_now
        .iter()
        .find(|p| {
            jsonl::JsonlWriter::session_id_from_path(p).as_deref() == Some(info.session_id.as_str())
        })
        .expect("新文件即恢复返回的 session id");
    let new_file = f.read(new_path);
    assert_eq!(new_file.session_open["wire_api"], "chat_completions");
    assert_eq!(new_file.session_open["provider"], "kimi");

    // ③ 恢复事实回流：新请求的 messages 是源历史（Responses 形态）+ 本轮 user 项。
    let pairs = conversation_pairs(&new_file);
    assert_eq!(pairs.len(), 1);
    let request = &pairs[0].0["request"];
    let messages = request["messages"].as_array().unwrap();
    assert_eq!(
        messages[1]["type"], "reasoning",
        "留存项仍是 Responses 形态（翻译在发送边界，MUST NOT 重写留存项）"
    );

    // ④ 发送边界翻译：逐字段断言（design D4 全表在真实留存量上的落点）。
    let (chat_messages, diagnostics) =
        llm::chat_messages(request["system"].as_str().unwrap(), messages);
    assert!(diagnostics.is_empty(), "{diagnostics:?}");
    assert_eq!(chat_messages.len(), 6, "{chat_messages:?}");
    assert_eq!(chat_messages[0]["role"], "system");
    assert_eq!(chat_messages[1]["role"], "user");
    assert!(chat_messages[1]["content"]
        .as_str()
        .unwrap()
        .contains("这段是什么意思？"));
    // 工具轮：同轮正文与调用合成单条 assistant 消息（content = 正文、reasoning_content 携带、
    // tool_calls 在内），其后紧随 tool 消息。
    assert_eq!(chat_messages[2]["role"], "assistant");
    assert_eq!(chat_messages[2]["content"], "先读文件。");
    assert_eq!(chat_messages[2]["reasoning_content"], "需要先读 a.md。");
    assert_eq!(chat_messages[2]["tool_calls"][0]["id"], "c1");
    assert_eq!(
        chat_messages[2]["tool_calls"][0]["function"]["name"],
        "vault_read"
    );
    assert_eq!(chat_messages[3]["role"], "tool");
    assert_eq!(chat_messages[3]["tool_call_id"], "c1");
    assert!(chat_messages[3]["content"]
        .as_str()
        .unwrap()
        .contains("demo body"));
    // 答复轮：reasoning 折叠进 assistant 消息。
    assert_eq!(chat_messages[4]["role"], "assistant");
    assert_eq!(chat_messages[4]["content"], "读完了。");
    assert_eq!(chat_messages[4]["reasoning_content"], "读完确认无误。");
    assert_eq!(
        chat_messages[5],
        serde_json::json!({"role":"user","content":"继续"})
    );

    // ⑤ 恢复充分性：同一份 JSONL 重建两次逐字节一致。
    let rebuilt =
        serde_json::to_vec(&llm::chat_messages(request["system"].as_str().unwrap(), messages).0)
            .unwrap();
    assert_eq!(serde_json::to_vec(&chat_messages).unwrap(), rebuilt);
}

// ---------------------------------------------------------------------------
// change add-harness-turn-retry-nov23：R4 / R4b / R5 / R8 / R9 / R10 / R11 / R12 / R13
// ---------------------------------------------------------------------------

fn error_event(sink: &CollectSink) -> serde_json::Value {
    sink.0
        .lock()
        .unwrap()
        .iter()
        .rev()
        .find(|event| event["type"] == "error")
        .cloned()
        .expect("本轮必须有 error 终态事件")
}

fn event_types(sink: &CollectSink) -> Vec<String> {
    sink.0
        .lock()
        .unwrap()
        .iter()
        .filter_map(|event| event["type"].as_str().map(str::to_string))
        .collect()
}

fn requests_of(file: &jsonl::SessionFile) -> Vec<serde_json::Value> {
    file.records
        .iter()
        .filter(|record| record["kind"] == "llm_request")
        .cloned()
        .collect()
}

fn drive_retry(
    sink: &CollectSink,
    runtime: &Runtime,
    scope: &VaultScope,
    config: &HarnessConfig,
    user_text: String,
    client: &mut dyn LlmClient,
) {
    turn::run_turn_resume_for(sink, runtime, scope, config, user_text, client);
}

/// R4：失败请求与重试请求的 `messages` 逐字节相同；`input` 长度 / 用户消息条数不变；
/// 重试只追加一对记录、不新建 JSONL、不写第二条 `session_open`。
#[test]
fn retry_resends_identical_messages_in_same_session() {
    let f = Fixture::new("retry-identity");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"error": {"code": "harness_network_failed", "message": "连不上"}},
            {"text": "RETRY-OK"}
        ]}"#,
        "retry-identity",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "原问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let error = error_event(&sink);
    let turn_seq = error["retry"]["turn"]
        .as_u64()
        .expect("网络失败必须带 retry.turn");
    let snapshot = runtime.snapshot(&f.scope(), &config);
    assert_eq!(
        snapshot.retry.map(|retry| retry.turn),
        Some(turn_seq),
        "快照 retry 与事件同源"
    );
    let input_len_before = runtime.with_session(&f.scope(), |s| s.input_len()).unwrap();

    let failed = runtime
        .begin_retry(&f.scope(), &config, turn_seq)
        .expect("守卫必须放行");
    assert_eq!(
        runtime.snapshot(&f.scope(), &config).retry,
        None,
        "begin_retry 消费 failed"
    );
    drive_retry(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        failed.user_text,
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let files = f.session_files();
    assert_eq!(files.len(), 1, "重试不新建 JSONL 文件");
    let file = f.read(&files[0]);
    let opens = file
        .records
        .iter()
        .filter(|record| record["kind"] == "session_open")
        .count();
    assert_eq!(opens, 1, "重试不写第二条 session_open");
    let requests = requests_of(&file);
    assert_eq!(requests.len(), 2, "失败请求 + 重试请求");
    assert_eq!(
        requests[0]["request"]["messages"], requests[1]["request"]["messages"],
        "重试请求的 messages 必须与失败请求逐字节相同"
    );
    let user_messages = requests[1]["request"]["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["role"] == "user")
        .count();
    assert_eq!(user_messages, 1, "用户消息条数不变");
    let input_len_after = runtime.with_session(&f.scope(), |s| s.input_len()).unwrap();
    assert_eq!(
        input_len_after,
        input_len_before + 1,
        "失败到重试之间 input 不变；重试成功只追加一条回答"
    );
    // 重试成功后正常收尾：done + 回答入 input。
    assert!(event_types(&sink).contains(&"done".to_string()));
    let responses = file
        .records
        .iter()
        .filter(|record| record["kind"] == "llm_response")
        .count();
    assert_eq!(responses, 2, "llm_request / llm_response 成对");
}

/// R4b：失败后切换 provider / model（与 wire 方言）再重试：messages 仍逐字节相同，
/// 新 `llm_request` 记录新 provider / model / thinking，`session_open` 不因重试改写。
#[test]
fn retry_after_config_switch_keeps_messages_and_records_new_identity() {
    let f = Fixture::new("retry-config-switch");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"error": {"code": "harness_network_failed", "message": "断"}},
            {"text": "RETRY-OK"}
        ]}"#,
        "retry-config-switch",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "原问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let turn_seq = error_event(&sink)["retry"]["turn"].as_u64().unwrap();

    let switched = kimi_chat_config();
    // 真的切一次思考档位（默认 High → Low）：只切 provider / model 时 `params.thinking`
    // 两轮同值，断言「与自身相等」没有区分度（评审 r1 P2 的假绿现场）。
    runtime
        .set_thinking_effort(&f.scope(), &switched, ThinkingEffort::Low)
        .expect("会话在场，档位可写");
    let failed = runtime
        .begin_retry(&f.scope(), &switched, turn_seq)
        .expect("切换配置后仍可重试");
    drive_retry(
        &sink,
        &runtime,
        &f.scope(),
        &switched,
        failed.user_text,
        &mut client,
    );
    runtime.release_turn(&f.scope());

    let file = f.read(&f.session_files()[0]);
    let requests = requests_of(&file);
    assert_eq!(requests.len(), 2);
    assert_eq!(
        requests[0]["request"]["messages"], requests[1]["request"]["messages"],
        "切换配置不改变 messages"
    );
    assert_eq!(requests[1]["request"]["provider"], "kimi");
    assert_eq!(requests[1]["request"]["model"], "k3-256k");
    // 两条请求的档位必须**不同**：首条是建立会话时的默认 High，重试记录切换后的 Low。
    // 若重试仍按失败时的档位发（或档位写入没接线），这里逐值不等即红。
    assert_eq!(
        requests[0]["request"]["params"]["thinking"], "high",
        "失败请求用的是默认档位"
    );
    assert_eq!(
        requests[1]["request"]["params"]["thinking"], "low",
        "重试记录切换后的新档位"
    );
    // session_open 的方言键仍是建立时的值（mock → responses），不因重试改写。
    let open = file
        .records
        .iter()
        .find(|record| record["kind"] == "session_open")
        .unwrap();
    assert_eq!(open["provider"], "mock");
    assert_eq!(open["wire_api"], "responses");
}

/// R5：失败前已执行的工具不重放——目标文件仍只有一份、工具行只一条、记录只多一对。
#[test]
fn retry_does_not_replay_completed_tool_calls() {
    let f = Fixture::new("retry-tools");
    let f_config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"tool_calls": [{"id": "c1", "name": "vault_create",
              "arguments": "{\"path\":\"made-once.md\",\"content\":\"只写一次\"}"}]},
            {"error": {"code": "harness_network_failed", "message": "断"}},
            {"text": "RETRY-OK"}
        ]}"#,
        "retry-tools",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &f_config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &f_config,
        "建文件".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let created = f.vault().join("made-once.md");
    let first_bytes = std::fs::read(&created).expect("工具已执行");
    let turn_seq = error_event(&sink)["retry"]["turn"].as_u64().unwrap();
    let tool_rows_before = runtime
        .snapshot(&f.scope(), &f_config)
        .messages
        .iter()
        .filter(|message| message.role == "tool")
        .count();
    assert_eq!(tool_rows_before, 1, "失败前恰好一次工具行");

    let failed = runtime
        .begin_retry(&f.scope(), &f_config, turn_seq)
        .expect("失败发生在工具执行之后的往返");
    drive_retry(
        &sink,
        &runtime,
        &f.scope(),
        &f_config,
        failed.user_text,
        &mut client,
    );
    runtime.release_turn(&f.scope());

    assert_eq!(
        std::fs::read(&created).unwrap(),
        first_bytes,
        "工具没有被重放（文件内容不变）"
    );
    let snapshot = runtime.snapshot(&f.scope(), &f_config);
    let tool_rows_after = snapshot
        .messages
        .iter()
        .filter(|message| message.role == "tool")
        .count();
    assert_eq!(tool_rows_after, 1, "transcript 里工具行只出现一次");
    let file = f.read(&f.session_files()[0]);
    let requests = requests_of(&file);
    assert_eq!(requests.len(), 3, "首轮请求 + 失败请求 + 重试请求");
    // 重试请求包含失败前已完成的调用项与输出项，顺序不变。
    let messages = requests[2]["request"]["messages"].as_array().unwrap();
    let has_call = messages.iter().any(|item| item["type"] == "function_call");
    let has_output = messages
        .iter()
        .any(|item| item["type"] == "function_call_output");
    assert!(has_call && has_output, "已完成工具项原样保留在 input");
}

/// R8：上下文超限终态不给重试，也不二次压缩 / 二次轮换文件。
#[test]
fn overflow_terminal_is_not_retryable_and_does_not_rotate_twice() {
    let f = Fixture::new("retry-overflow");
    let mut config = mock_config();
    config.auto_compact = false;
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"error": {"code": "context_length_exceeded", "message": "prompt is too long"}}
        ]}"#,
        "retry-overflow",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "长问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let error = error_event(&sink);
    assert!(
        error.get("retry").is_none(),
        "超限终态必须不带 retry：{error}"
    );
    assert!(runtime.snapshot(&f.scope(), &config).retry.is_none());
    assert_eq!(f.session_files().len(), 1, "不二次轮换文件");
}

/// R9：失败轮的半截正文已逐片转发但未进入 input / panel；重试成功另起第二条回答，
/// input 只含后者。
#[test]
fn partial_text_stays_live_and_retry_appends_second_answer() {
    let f = Fixture::new("retry-partial");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"chunks": ["PART-1", "PART-2"],
             "error": {"code": "harness_stream_error", "message": "断", "kind": "stream_reported_transient"}},
            {"text": "SECOND-OK"}
        ]}"#,
        "retry-partial",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    // 分片已转发。
    let texts: Vec<String> = sink
        .0
        .lock()
        .unwrap()
        .iter()
        .filter(|event| event["type"] == "text_chunk")
        .map(|event| event["text"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(texts, vec!["PART-1".to_string(), "PART-2".to_string()]);
    // 半截正文未进入 input / panel。
    let snapshot = runtime.snapshot(&f.scope(), &config);
    assert_eq!(snapshot.messages.len(), 1, "失败轮只留用户消息");
    assert_eq!(snapshot.messages[0].role, "user");
    let input_after_failure = runtime
        .with_session(&f.scope(), |s| s.input().to_vec())
        .unwrap();
    assert!(
        input_after_failure
            .iter()
            .all(|item| item["role"] != "assistant"),
        "失败轮正文不进 input"
    );
    let turn_seq = error_event(&sink)["retry"]["turn"].as_u64().unwrap();
    let failed = runtime.begin_retry(&f.scope(), &config, turn_seq).unwrap();
    drive_retry(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        failed.user_text,
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let snapshot = runtime.snapshot(&f.scope(), &config);
    let answers: Vec<_> = snapshot
        .messages
        .iter()
        .filter(|message| message.role == "assistant")
        .collect();
    assert_eq!(
        answers.len(),
        1,
        "重试成功后的回答作为新的一条（旧半截正文是 live 面）"
    );
    assert_eq!(answers[0].text.as_deref(), Some("SECOND-OK"));
    let input = runtime
        .with_session(&f.scope(), |s| s.input().to_vec())
        .unwrap();
    let assistant_items: Vec<_> = input
        .iter()
        .filter(|item| item["role"] == "assistant")
        .collect();
    assert_eq!(assistant_items.len(), 1, "input 只含重试成功后的回答");
}

/// R11：空响应可重试；重试请求 messages 与失败请求相同（reasoning 回放项不进 input）；
/// usage 照常累计、思考兜底分片仍先于错误收口。
#[test]
fn empty_response_is_retryable_and_leaves_no_replay_item() {
    let f = Fixture::new("retry-empty");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"reasoning": {"type":"reasoning","summary":[{"type":"summary_text","text":"想了很久"}]},
             "usage": {"input_tokens": 100, "cached_tokens": 10, "output_tokens": 5}},
            {"text": "OK-AFTER-EMPTY"}
        ]}"#,
        "retry-empty",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let error = error_event(&sink);
    assert_eq!(error["code"], "harness_empty_response");
    let turn_seq = error["retry"]["turn"].as_u64().expect("空响应可重试");
    // usage 照常累计（R11）。
    assert!(
        runtime.snapshot(&f.scope(), &config).usage.input_tokens >= 100,
        "空响应的 usage 仍要记账"
    );
    // 思考兜底与错误收口的**先后**：兜底分片必须在 error 之前发出，且带回放项的明文。
    // 只断言「在场」不判顺序——把兜底挪到空响应判定之后时，这条断言仍然绿（评审 r1 P2）。
    let events = sink.0.lock().unwrap().clone();
    let reasoning_at = events
        .iter()
        .position(|event| event["type"] == "reasoning_chunk")
        .expect("思考兜底必须上屏");
    let error_at = events
        .iter()
        .position(|event| event["type"] == "error")
        .expect("空响应必须发错误终态");
    assert!(
        reasoning_at < error_at,
        "思考兜底必须先于错误收口：reasoning@{reasoning_at} error@{error_at}"
    );
    assert_eq!(
        events[reasoning_at]["text"], "想了很久",
        "兜底分片带的是回放项的明文"
    );
    // reasoning 回放项没有进 input。
    let input_len = runtime.with_session(&f.scope(), |s| s.input_len()).unwrap();
    assert_eq!(input_len, 1, "空响应的 reasoning 项不进 input");

    let failed = runtime.begin_retry(&f.scope(), &config, turn_seq).unwrap();
    drive_retry(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        failed.user_text,
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let file = f.read(&f.session_files()[0]);
    let requests = requests_of(&file);
    assert_eq!(requests.len(), 2);
    assert_eq!(
        requests[0]["request"]["messages"], requests[1]["request"]["messages"],
        "空响应重试的 messages 与失败请求相同"
    );
}

/// R11（abort 优先于空响应）：停止检查点在空响应判定之前——用户已表态「不再继续」时，
/// 不得再发 `harness_empty_response` 错误终态（更不得登记可重试失败）。
#[test]
fn abort_wins_over_empty_response_terminal() {
    let f = Fixture::new("retry-empty-abort");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"usage": {"input_tokens": 7, "cached_tokens": 0, "output_tokens": 0}}
        ]}"#,
        "retry-empty-abort",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    // acquire 会清中断标志：停止请求打在 acquire 之后（与真机「在途点停止」同序）。
    runtime
        .with_session(&f.scope(), |session| session.request_abort())
        .unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let types = event_types(&sink);
    assert!(
        types.contains(&"aborted".to_string()),
        "已停止的轮次应以 aborted 收口：{types:?}"
    );
    assert!(
        !types.contains(&"error".to_string()),
        "abort 优先于空响应判定，不得再发错误终态：{types:?}"
    );
    assert_eq!(
        runtime.snapshot(&f.scope(), &config).retry,
        None,
        "停止不是失败，不登记可重试动作"
    );
}

/// R10：重试成功后的会话恢复充分性——一条用户消息 + 一条最终回答，无重复、无半截正文。
#[test]
fn retry_session_recovers_to_one_user_and_one_answer() {
    let f = Fixture::new("retry-recovery");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"chunks": ["半截"], "error": {"code": "harness_stream_error", "message": "断"}},
            {"text": "完整回答"}
        ]}"#,
        "retry-recovery",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let turn_seq = error_event(&sink)["retry"]["turn"].as_u64().unwrap();
    let failed = runtime.begin_retry(&f.scope(), &config, turn_seq).unwrap();
    drive_retry(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        failed.user_text,
        &mut client,
    );
    runtime.release_turn(&f.scope());
    runtime.new_session(&f.scope()).unwrap();
    let info = runtime
        .resume_session(
            &f.scope(),
            &config,
            &f.session_files()[0].file_stem().unwrap().to_string_lossy(),
        )
        .expect("重试后的会话可恢复");
    let users = info.messages.iter().filter(|m| m.role == "user").count();
    let answers: Vec<_> = info
        .messages
        .iter()
        .filter(|m| m.role == "assistant")
        .collect();
    assert_eq!(users, 1);
    assert_eq!(answers.len(), 1, "无重复、无半截正文：{:?}", info.messages);
    assert_eq!(answers[0].text.as_deref(), Some("完整回答"));
}

/// R12：轮次来源矩阵——cron / 子运行 / 自动回合一律不许登记可重试失败。
/// （自动回合的端到端行为由 `turn.rs` 单测 `auto_turn_failure_does_not_create_retry_state`
/// 钉住；这里只钉来源枚举本身，防止「用 completion / tool_policy 间接推断」的第二真源。）
#[test]
fn non_interactive_origins_never_allow_retry() {
    for origin in [
        turn::TurnOrigin::Cron,
        turn::TurnOrigin::Subrun,
        turn::TurnOrigin::AutoWake,
    ] {
        assert!(!origin.allows_retry(), "{origin:?} 不许登记重试");
    }
    for origin in [turn::TurnOrigin::Interactive, turn::TurnOrigin::Retry] {
        assert!(origin.allows_retry());
    }
}

/// R13（D5）：恢复时带 `error` 的末尾响应不折叠——正文 / 思考 / 工具调用都不进 input 与
/// 面板；旧文件逐字节不变（只读）。
#[test]
fn resume_skips_trailing_error_response() {
    let f = Fixture::new("retry-d5");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
            {"chunks": ["半截正文"],
             "reasoning": {"type":"reasoning","summary":[{"type":"summary_text","text":"半截思考"}]},
             "tool_calls": [{"id": "c-ghost", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}],
             "error": {"code": "harness_stream_error", "message": "断"}}
        ]}"#,
        "retry-d5",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "问题".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let source = f.session_files()[0].clone();
    let before_bytes = std::fs::read(&source).unwrap();
    let before_mtime = std::fs::metadata(&source).unwrap().modified().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));

    let info = runtime
        .resume_session(
            &f.scope(),
            &config,
            &source.file_stem().unwrap().to_string_lossy(),
        )
        .expect("恢复成功");
    assert!(
        info.messages
            .iter()
            .all(|message| message.text.as_deref() != Some("半截正文")),
        "失败响应的半截正文不进恢复面板：{:?}",
        info.messages
    );
    let input = runtime
        .with_session(&f.scope(), |session| session.input().to_vec())
        .unwrap();
    let texts: Vec<&str> = input
        .iter()
        .filter_map(|item| item["content"][0]["text"].as_str())
        .collect();
    assert!(!texts.contains(&"半截正文"), "半截正文不进 input");
    assert!(
        input.iter().all(|item| item["type"] != "reasoning"),
        "失败响应的思考回放项不折叠"
    );
    assert!(
        input.iter().all(|item| item["type"] != "function_call"),
        "失败响应的工具调用不折叠"
    );
    // 旧文件只读：字节与 mtime 不变。
    assert_eq!(std::fs::read(&source).unwrap(), before_bytes);
    assert_eq!(
        std::fs::metadata(&source).unwrap().modified().unwrap(),
        before_mtime,
        "恢复不得回写旧文件"
    );
}

// ---------------------------------------------------------------------------
// 会话清单按最后活动排序（change rank-harness-sessions-by-last-activity-nov23）
// ---------------------------------------------------------------------------
//
// 判据口径（change 的 spec delta「会话边界」）：每份 JSONL 一行；行的最后活动时间 =
// 该文件与它 `session_open.restored_from` 祖先链上 `llm_request` / `llm_response` 信封 ts 的
// 最大值；链上无轮次时回落链上最早的首行信封 ts；都没有 = None（排最后、不显示时间格）。
// 下面每条用例都在**旧实现上必红**（旧实现按 session id 倒序、无 last_activity_ts）。

/// 合成一份会话留存：每项是 `(信封 ts, payload)`；`ts == None` 时该行**不带** `ts` 键
/// （「缺时间」现场）。与 [`write_raw_session`] 并列——后者只覆盖固定形状，本组用例要精确
/// 控制每条记录的时刻与 kind（sidecar / 失败轮 / 纯环等）。
fn write_session_lines(
    dir: &Path,
    id: &str,
    lines: &[(Option<u64>, serde_json::Value)],
) -> PathBuf {
    let content: Vec<String> = lines
        .iter()
        .map(|(ts, payload)| match ts {
            Some(ts) => serde_json::json!({"ts": ts, "payload": payload}).to_string(),
            None => serde_json::json!({"payload": payload}).to_string(),
        })
        .collect();
    let path = dir.join(format!("{id}.jsonl"));
    std::fs::write(&path, format!("{}\n", content.join("\n"))).unwrap();
    path
}

/// `session_open`（恢复 / 压缩现场可带 `restored_from`）。
fn open_payload(
    id: &str,
    vault_root: &str,
    opened_from: &str,
    restored_from: Option<&str>,
) -> serde_json::Value {
    let mut open = serde_json::json!({
        "kind": "session_open",
        "session_id": id,
        "vault_root": vault_root,
        "opened_from": opened_from,
        "provider": "mock",
        "model": "mock-model",
        "thinking": "high",
        "system": "S",
        "assembly": [],
    });
    if let Some(source) = restored_from {
        open["restored_from"] = serde_json::json!(source);
    }
    open
}

/// 一轮真实的 `llm_request`（首条 user 消息是会话名素材）。
fn request_payload(text: &str) -> serde_json::Value {
    serde_json::json!({
        "kind": "llm_request",
        "request": {
            "system": "S",
            "messages": [
                {"role": "user", "content": [{"type": "input_text", "text": text}]}
            ],
        },
    })
}

/// 一次真实的 `llm_response`。
fn response_payload(text: &str) -> serde_json::Value {
    serde_json::json!({"kind": "llm_response", "text": text})
}

/// 会话清单里的常见查询口：按 session id 找行。
fn row<'a>(list: &'a [session::SessionSummary], id: &str) -> &'a session::SessionSummary {
    list.iter()
        .find(|s| s.session_id == id)
        .unwrap_or_else(|| panic!("清单里应有 {id}：{list:?}"))
}

/// 判据 1（创建与活动相反）：排序按最后活动，不按文件创建时刻（= session id 前缀）。
#[test]
fn list_sessions_orders_by_last_activity_not_file_creation() {
    let f = Fixture::new("list-activity-order");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    // A：创建最早（100）、最后活动 400。
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(390), request_payload("甲会话")),
            (Some(400), response_payload("甲回答")),
        ],
    );
    // B：创建最晚（200）、最后活动 300。
    write_session_lines(
        &dir,
        "s200-bbbbbb",
        &[
            (Some(200), open_payload("s200-bbbbbb", &root, "new", None)),
            (Some(290), request_payload("乙会话")),
            (Some(300), response_payload("乙回答")),
        ],
    );
    // C：创建最早（50）、最后活动最晚 600。
    write_session_lines(
        &dir,
        "s50-cccccc",
        &[
            (Some(50), open_payload("s50-cccccc", &root, "new", None)),
            (Some(590), request_payload("丙会话")),
            (Some(600), response_payload("丙回答")),
        ],
    );

    let list = list_sessions(&f.scope()).unwrap();
    let ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
    assert_eq!(
        ids,
        ["s50-cccccc", "s100-aaaaaa", "s200-bbbbbb"],
        "按最后活动倒序（不按文件创建时刻）：{list:?}"
    );
    assert_eq!(row(&list, "s50-cccccc").last_activity_ts, Some(600));
    assert_eq!(row(&list, "s100-aaaaaa").last_activity_ts, Some(400));
    assert_eq!(row(&list, "s200-bbbbbb").last_activity_ts, Some(300));
    // 既有 `ts` 语义不变：仍是本文件创建时刻（不是最后活动）。
    assert_eq!(row(&list, "s100-aaaaaa").ts, Some(100));
    assert_eq!(row(&list, "s200-bbbbbb").ts, Some(200));
}

/// 判据 2（恢复不置顶）：恢复出的新文件没有自己的轮次时，活动时间沿 `restored_from` 链
/// 继承源文件的 400——不得越过活动更晚的 C（500）；源行与子行同值相邻（新 id 在上）。
#[test]
fn restored_file_inherits_chain_activity_and_does_not_pin_top() {
    let f = Fixture::new("list-restore-inherit");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(390), request_payload("源会话")),
            (Some(400), response_payload("源回答")),
        ],
    );
    write_session_lines(
        &dir,
        "s50-cccccc",
        &[
            (Some(50), open_payload("s50-cccccc", &root, "new", None)),
            (Some(490), request_payload("更晚的会话")),
            (Some(500), response_payload("更晚的回答")),
        ],
    );
    // 恢复 A 产生的新文件：创建时刻 700（远晚于 C 的 500），但没有自己的轮次。
    write_session_lines(
        &dir,
        "s700-child1",
        &[
            (
                Some(700),
                open_payload("s700-child1", &root, "restore", Some("s100-aaaaaa")),
            ),
            (
                Some(700),
                serde_json::json!({"kind": "session_title", "title": "源会话", "decision": "inherit", "reason": "inherit"}),
            ),
        ],
    );

    let list = list_sessions(&f.scope()).unwrap();
    let ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
    assert_eq!(
        ids,
        ["s50-cccccc", "s700-child1", "s100-aaaaaa"],
        "恢复行不越过活动更晚的 C；与源行同值相邻（新 id 在上）：{list:?}"
    );
    assert_eq!(
        row(&list, "s700-child1").last_activity_ts,
        Some(400),
        "没有自己的轮次 ⇒ 继承源文件的最后活动（不是新文件创建时刻 700）"
    );
    assert_eq!(row(&list, "s100-aaaaaa").last_activity_ts, Some(400));
    assert_eq!(row(&list, "s50-cccccc").last_activity_ts, Some(500));
}

/// 判据 3（每文件一行）：源 + 恢复子文件 → 恰好两行、精确 id 集；不折叠、不隐藏。
#[test]
fn every_session_file_yields_exactly_one_row() {
    let f = Fixture::new("list-one-row-per-file");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(400), request_payload("同一段逻辑会话")),
            (Some(410), response_payload("回答")),
        ],
    );
    write_session_lines(
        &dir,
        "s700-child1",
        &[(
            Some(700),
            open_payload("s700-child1", &root, "restore", Some("s100-aaaaaa")),
        )],
    );

    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(
        list.len(),
        2,
        "每份 JSONL 恰好一行（不折叠源文件）：{list:?}"
    );
    let mut ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
    ids.sort_unstable();
    assert_eq!(ids, ["s100-aaaaaa", "s700-child1"], "精确 session id 集");
}

/// 判据 4（独立操作）：两份文件各自可删；删除源后子文件仍在列、仍可恢复。
#[test]
fn source_and_restored_rows_delete_independently() {
    let f = Fixture::new("list-independent-ops");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(390), request_payload("源会话")),
            (Some(400), response_payload("源回答")),
        ],
    );
    // 子文件已续聊过一轮（自己的活动 700）：删除源后它照旧独立存在、可恢复。
    write_session_lines(
        &dir,
        "s700-child1",
        &[
            (
                Some(700),
                open_payload("s700-child1", &root, "restore", Some("s100-aaaaaa")),
            ),
            (Some(790), request_payload("恢复后继续")),
            (Some(800), response_payload("继续回答")),
        ],
    );
    let runtime = Runtime::default();
    let config = mock_config();

    runtime.delete_session(&f.scope(), "s100-aaaaaa").unwrap();
    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(
        list.iter()
            .map(|s| s.session_id.as_str())
            .collect::<Vec<_>>(),
        ["s700-child1"],
        "删除源只影响源文件，子文件仍列出"
    );

    // 子文件仍可恢复（删除源不联动改动子文件）。
    let info = runtime
        .resume_session(&f.scope(), &config, "s700-child1")
        .expect("删除源后子文件仍可恢复");
    assert!(!info.session_id.is_empty());
    // 恢复的新会话尚未落盘（惰性 writer），列举不受影响。
    assert_eq!(list_sessions(&f.scope()).unwrap().len(), 1);

    runtime.delete_session(&f.scope(), "s700-child1").unwrap();
    assert!(list_sessions(&f.scope()).unwrap().is_empty());
}

/// 判据 5（sidecar 不计入）：只追加 `session_title` / `notice_delivered` / `approval` 的文件
/// 不因这些记录的时刻而前移——顺序仍由最后一条轮次决定。
#[test]
fn sidecar_records_do_not_count_as_activity() {
    let f = Fixture::new("list-sidecar");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    // A：轮次只到 310，但 sidecar 的 ts 一路到 920——若把 sidecar 计入，A 会排最前。
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(300), request_payload("甲会话")),
            (Some(310), response_payload("甲回答")),
            (
                Some(900),
                serde_json::json!({"kind": "session_title", "title": "改名", "decision": "rename", "reason": "drift"}),
            ),
            (
                Some(910),
                serde_json::json!({"kind": "notice_delivered", "notice_id": "n1"}),
            ),
            (
                Some(920),
                serde_json::json!({"kind": "approval", "decision": "allow", "call_id": "c1"}),
            ),
        ],
    );
    // B：轮次到 410，本该排最前。
    write_session_lines(
        &dir,
        "s50-bbbbbb",
        &[
            (Some(50), open_payload("s50-bbbbbb", &root, "new", None)),
            (Some(400), request_payload("乙会话")),
            (Some(410), response_payload("乙回答")),
        ],
    );

    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(
        list.iter()
            .map(|s| s.session_id.as_str())
            .collect::<Vec<_>>(),
        ["s50-bbbbbb", "s100-aaaaaa"],
        "sidecar 的 ts 不参与活动时间：{list:?}"
    );
    assert_eq!(row(&list, "s100-aaaaaa").last_activity_ts, Some(310));
}

/// 判据 6（失败 / 停止轮计入）：`llm_request` 后跟 `error` / `turn_aborted` 时，活动时间取
/// 请求 ts（只看 response 的口径会把这一轮判成没有活动）。
#[test]
fn failed_and_aborted_turns_count_request_ts() {
    let f = Fixture::new("list-failed-turn");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(500), request_payload("失败轮")),
            (
                Some(510),
                serde_json::json!({"kind": "error", "code": "harness_stream_error", "message": "断"}),
            ),
        ],
    );
    write_session_lines(
        &dir,
        "s200-bbbbbb",
        &[
            (Some(200), open_payload("s200-bbbbbb", &root, "new", None)),
            (Some(450), request_payload("被停止轮")),
            (
                Some(520),
                serde_json::json!({"kind": "turn_aborted", "reason": "user"}),
            ),
        ],
    );
    write_session_lines(
        &dir,
        "s50-cccccc",
        &[
            (Some(50), open_payload("s50-cccccc", &root, "new", None)),
            (Some(400), request_payload("正常轮")),
            (Some(440), response_payload("正常回答")),
        ],
    );

    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(
        list.iter()
            .map(|s| s.session_id.as_str())
            .collect::<Vec<_>>(),
        ["s100-aaaaaa", "s200-bbbbbb", "s50-cccccc"],
        "失败轮 / 停止轮按请求 ts 计入活动时间：{list:?}"
    );
    assert_eq!(row(&list, "s100-aaaaaa").last_activity_ts, Some(500));
    assert_eq!(row(&list, "s200-bbbbbb").last_activity_ts, Some(450));
}

/// 判据 7（缺时间安静回落）：`session_open` / 轮次信封全部缺 ts → 无值，排最后；
/// `ts` 同样为 None（不伪造读数）。
#[test]
fn missing_timestamps_sort_last_without_fabricated_reading() {
    let f = Fixture::new("list-missing-ts");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    write_session_lines(
        &dir,
        "s900-aaaaaa",
        &[
            (None, open_payload("s900-aaaaaa", &root, "new", None)),
            (None, request_payload("旧文件")),
            (None, response_payload("旧回答")),
        ],
    );
    write_session_lines(
        &dir,
        "s50-bbbbbb",
        &[
            (Some(50), open_payload("s50-bbbbbb", &root, "new", None)),
            (Some(10), request_payload("有时间的会话")),
        ],
    );

    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(
        list.iter()
            .map(|s| s.session_id.as_str())
            .collect::<Vec<_>>(),
        ["s50-bbbbbb", "s900-aaaaaa"],
        "无值者排最后（即使 id 前缀更新）：{list:?}"
    );
    let legacy = row(&list, "s900-aaaaaa");
    assert_eq!(legacy.last_activity_ts, None, "缺时间 = 无值，不伪造");
    assert_eq!(legacy.ts, None);
}

/// 判据 8（compact 不沿链）：compact 文件没有 `restored_from`，按自身创建时刻落位、
/// 不继承源文件的活动时间；同名不合并（两行都在）。
#[test]
fn compact_file_does_not_inherit_source_activity() {
    let f = Fixture::new("list-compact");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(390), request_payload("压缩前会话")),
            (Some(400), response_payload("压缩前回答")),
            (
                Some(401),
                serde_json::json!({"kind": "session_title", "title": "同一个名字", "decision": "initial", "reason": "first-turn"}),
            ),
        ],
    );
    write_session_lines(
        &dir,
        "s350-compact",
        &[
            (
                Some(350),
                serde_json::json!({
                    "kind": "session_open",
                    "session_id": "s350-compact",
                    "vault_root": root,
                    "opened_from": "compact",
                    "provider": "mock",
                    "model": "mock-model",
                    "thinking": "high",
                    "system": "S",
                    "assembly": [],
                    "compact_summary": "压缩摘要",
                }),
            ),
            (
                Some(351),
                serde_json::json!({"kind": "session_title", "title": "同一个名字", "decision": "inherit", "reason": "inherit"}),
            ),
        ],
    );

    let list = list_sessions(&f.scope()).unwrap();
    assert_eq!(list.len(), 2, "compact 与源各占一行、同名不合并：{list:?}");
    assert_eq!(
        list.iter()
            .map(|s| s.session_id.as_str())
            .collect::<Vec<_>>(),
        ["s100-aaaaaa", "s350-compact"],
        "compact 按自身创建时刻（350）落位，活动时间不继承源的 400：{list:?}"
    );
    assert_eq!(
        row(&list, "s350-compact").last_activity_ts,
        Some(350),
        "compact 无 restored_from ⇒ 只有自己这一环"
    );
}

/// 判据 9（纯环）：A↔B 互指 `restored_from` → 仍两行、精确 id 集、遍历终止（不挂起）。
#[test]
fn pure_restored_from_cycle_terminates_and_keeps_both_rows() {
    let f = Fixture::new("list-cycle");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (
                Some(100),
                open_payload("s100-aaaaaa", &root, "restore", Some("s50-bbbbbb")),
            ),
            (Some(200), request_payload("环上甲")),
        ],
    );
    write_session_lines(
        &dir,
        "s50-bbbbbb",
        &[
            (
                Some(50),
                open_payload("s50-bbbbbb", &root, "restore", Some("s100-aaaaaa")),
            ),
            (Some(300), request_payload("环上乙")),
        ],
    );

    let list = list_sessions(&f.scope()).unwrap();
    let mut ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
    ids.sort_unstable();
    assert_eq!(ids, ["s100-aaaaaa", "s50-bbbbbb"], "纯环不丢行、不重复");
    // 互为祖先 ⇒ 两行的可计算活动时间都是环上最大值 300；不会因「没有链头」而丢行。
    assert_eq!(row(&list, "s100-aaaaaa").last_activity_ts, Some(300));
    assert_eq!(row(&list, "s50-bbbbbb").last_activity_ts, Some(300));
}

/// 判据 10（只读）：列举前后每份文件的字节、mtime 与目录条目数不变（不写盘、不迁移）。
#[test]
fn list_sessions_is_read_only() {
    let f = Fixture::new("list-readonly");
    let dir = f.sessions_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let root = f.vault().display().to_string();
    let a = write_session_lines(
        &dir,
        "s100-aaaaaa",
        &[
            (Some(100), open_payload("s100-aaaaaa", &root, "new", None)),
            (Some(390), request_payload("甲")),
            (Some(400), response_payload("甲答")),
        ],
    );
    let b = write_session_lines(
        &dir,
        "s700-child1",
        &[(
            Some(700),
            open_payload("s700-child1", &root, "restore", Some("s100-aaaaaa")),
        )],
    );
    let before: Vec<(Vec<u8>, std::time::SystemTime)> = [&a, &b]
        .iter()
        .map(|path| {
            (
                std::fs::read(path).unwrap(),
                std::fs::metadata(path).unwrap().modified().unwrap(),
            )
        })
        .collect();
    let dir_len = std::fs::read_dir(&dir).unwrap().count();

    let _ = list_sessions(&f.scope()).unwrap();

    for (path, (bytes, mtime)) in [&a, &b].iter().zip(before.iter()) {
        assert_eq!(&std::fs::read(path).unwrap(), bytes, "列举不得改写留存字节");
        assert_eq!(
            &std::fs::metadata(path).unwrap().modified().unwrap(),
            mtime,
            "列举不得推进 mtime"
        );
    }
    assert_eq!(
        std::fs::read_dir(&dir).unwrap().count(),
        dir_len,
        "列举不得新增 / 删除目录条目"
    );
}

#[test]
fn web_error_outputs_restore_query_url_order_and_source_file_without_sidecar() {
    let f = Fixture::new("web-jsonl-restore");
    let config = mock_config();
    let runtime = Runtime::default();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    let sink = CollectSink::default();
    let script = r#"{"responses": [
      {"tool_calls": [
        {"id":"web-search","name":"web_search","arguments":"{\"query\":\"full synthetic query\"}"},
        {"id":"web-fetch","name":"web_fetch","arguments":"{\"url\":\"https://other.example/b\"}"}
      ]},
      {"text":"done"}
    ]}"#;
    let mut client = MockClient::from_str(script, "web-jsonl").unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "question".to_string(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let files = f.session_files();
    assert_eq!(files.len(), 1);
    let path = &files[0];
    let before = std::fs::read(path).unwrap();
    let file = f.read(path);
    let requests: Vec<_> = file
        .records
        .iter()
        .filter(|record| record["kind"] == "llm_request")
        .collect();
    assert_eq!(requests.len(), 2, "DeepSeek tools 不得新增第二套 LLM 请求");
    let messages = requests[1]["request"]["messages"].as_array().unwrap();
    let types: Vec<&str> = messages
        .iter()
        .filter_map(|item| item["type"].as_str())
        .collect();
    assert_eq!(
        types,
        [
            "function_call",
            "function_call",
            "function_call_output",
            "function_call_output"
        ]
    );
    let outputs: Vec<_> = messages
        .iter()
        .filter(|item| item["type"] == "function_call_output")
        .collect();
    let search: serde_json::Value = serde_json::from_str(
        outputs[0]["output"]
            .as_str()
            .unwrap_or_else(|| panic!("{messages:?}")),
    )
    .unwrap();
    assert_eq!(search["query"], "full synthetic query");
    assert_eq!(search["code"], "web_provider_unconfigured");
    assert_eq!(search["attempts"], 0);
    let fetch: serde_json::Value =
        serde_json::from_str(outputs[1]["output"].as_str().unwrap()).unwrap();
    assert_eq!(fetch["source"]["url"], "https://other.example/b");
    assert_eq!(fetch["source"]["title"], "");
    assert_eq!(fetch["code"], "web_provider_unconfigured");
    assert_eq!(fetch["source"]["date"], serde_json::Value::Null);
    assert_eq!(fetch["source"]["authority"], serde_json::Value::Null);
    let session_id = jsonl::JsonlWriter::session_id_from_path(path).unwrap();
    let restore_runtime = Runtime::default();
    let resumed = restore_runtime
        .resume_session(&f.scope(), &config, &session_id)
        .unwrap();
    assert_eq!(std::fs::read(path).unwrap(), before, "恢复不得改写源 JSONL");
    let tools: Vec<_> = resumed
        .messages
        .iter()
        .filter(|message| message.role == "tool")
        .collect();
    assert_eq!(tools.len(), 2);
    let restored_search: serde_json::Value =
        serde_json::from_str(tools[0].text.as_deref().unwrap()).unwrap();
    assert_eq!(restored_search["query"], "full synthetic query");
    let restored_fetch: serde_json::Value =
        serde_json::from_str(tools[1].text.as_deref().unwrap()).unwrap();
    assert_eq!(restored_fetch["source"]["url"], "https://other.example/b");
    assert_eq!(f.session_files().len(), 1, "只读恢复不得发布新文件");
}

#[test]
fn retry_after_web_output_reuses_identical_input_without_replaying_tools() {
    let f = Fixture::new("web-retry-no-replay");
    let config = mock_config();
    let runtime = Runtime::default();
    let sink = CollectSink::default();
    let mut client = MockClient::from_str(
        r#"{"responses": [
          {"tool_calls": [
            {"id":"web-search","name":"web_search","arguments":"{\"query\":\"full synthetic query\"}"},
            {"id":"web-fetch","name":"web_fetch","arguments":"{\"url\":\"https://other.example/b\"}"}
          ]},
          {"error": {"code": "harness_network_failed", "message": "synthetic LLM failure"}},
          {"text": "RETRY-OK"}
        ]}"#,
        "web-retry",
    )
    .unwrap();
    runtime.acquire_turn(&f.scope(), &config).unwrap();
    drive_turn(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        "question".into(),
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let turn_seq = error_event(&sink)["retry"]["turn"].as_u64().unwrap();
    let failed = runtime.begin_retry(&f.scope(), &config, turn_seq).unwrap();
    drive_retry(
        &sink,
        &runtime,
        &f.scope(),
        &config,
        failed.user_text,
        &mut client,
    );
    runtime.release_turn(&f.scope());
    let snapshot = runtime.snapshot(&f.scope(), &config);
    assert_eq!(
        snapshot
            .messages
            .iter()
            .filter(|message| message.role == "tool")
            .count(),
        2,
        "重试不得重复 Web 工具行"
    );
    let file = f.read(&f.session_files()[0]);
    let requests = requests_of(&file);
    assert_eq!(requests.len(), 3);
    assert_eq!(
        requests[1]["request"]["messages"], requests[2]["request"]["messages"],
        "重试必须逐字节复用 LLM 失败时的 input，包含原 Web 输出"
    );
    let outputs: Vec<_> = requests[2]["request"]["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["type"] == "function_call_output")
        .collect();
    assert_eq!(outputs.len(), 2, "Web 结果不得因重试重复");
}
