//! 运行中消息注入（steer）的单元测试（change add-harness-steer-message-dec06）。
//!
//! 判据口径：每条用例都要能在**没有收件箱 / 没有轮首消费 / 没有抢占分支**的实现上红。
//! 断言落点一律取线上形状（`llm_request` 的 `messages`、面板 `status`、`harness:event` 载荷、
//! 盘上文件字节），不读内部中间量。

use super::attachments::DeliveryPart;
use super::events::{EventSink, StreamSink};
use super::jsonl;
use super::run::SessionContext;
use super::session::{self, PendingSteer};
use super::turn::{self, TurnInput, TurnOrigin};
use super::{Runtime, VaultScope};
use crate::config;
use crate::fs_io::IgnorePolicy;
use crate::test_support::{xdg_test_lock, XdgLock};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

struct Fixture {
    root: PathBuf,
    scope: VaultScope,
    config: config::HarnessConfig,
    runtime: Runtime,
    /// `XDG_CONFIG_HOME` 是**进程全局**：持锁 + 复原都在这一个 guard 里（drop 时先复原 env、再放锁），
    /// 与字段位置无关；见 `crate::test_support`。
    _xdg: XdgLock,
}

impl Fixture {
    fn new(name: &str) -> Self {
        let lock = xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-steer-{name}-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::write(vault.join("a.md"), "正文\n").unwrap();
        lock.set_config_home(root.join("xdg"));
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-steer".to_string(),
            session: None,
        };
        Self {
            root,
            scope,
            config: config::test_mock(None),
            runtime: Runtime::default(),
            _xdg: lock,
        }
    }

    fn text_part(text: &str) -> Vec<DeliveryPart> {
        vec![DeliveryPart {
            kind: "text".to_string(),
            text: Some(text.to_string()),
            name: None,
            label: None,
        }]
    }

    /// 入队一条 steer（`harness_steer` 命令在 busy 时的落点，逐字同一实现）。
    fn enqueue(&self, request_id: &str, text: &str) -> (u64, bool) {
        self.runtime
            .with_session(&self.scope, |session| {
                session.enqueue_steer(
                    request_id,
                    Self::text_part(text),
                    None,
                    Vec::new(),
                    jsonl::unix_secs_now(),
                )
            })
            .unwrap()
    }

    fn pending(&self, request_id: &str, text: &str) -> PendingSteer {
        PendingSteer {
            steer_id: 0,
            request_id: request_id.to_string(),
            parts: Self::text_part(text),
            context_section: None,
            skill_names: Vec::new(),
            arrived_ts: jsonl::unix_secs_now(),
        }
    }

    fn input(&self) -> Vec<serde_json::Value> {
        self.runtime
            .with_session(&self.scope, |session| session.input().to_vec())
            .unwrap()
    }

    fn panel(&self) -> Vec<session::PanelMessage> {
        self.runtime
            .with_session(&self.scope, |session| session.panel().to_vec())
            .unwrap()
    }

    /// 整棵临时根的「路径 → 字节」快照（撤回不得产生任何文件变化的判据）。
    fn tree(&self) -> BTreeMap<String, Vec<u8>> {
        fn walk(base: &Path, dir: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
            let Ok(entries) = std::fs::read_dir(dir) else {
                return;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(base, &path, out);
                } else {
                    let key = path
                        .strip_prefix(base)
                        .unwrap_or(&path)
                        .display()
                        .to_string();
                    out.insert(key, std::fs::read(&path).unwrap_or_default());
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(&self.root, &self.root, &mut out);
        out
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

/// 收集事件的 sink。
#[derive(Default)]
struct Collect(std::sync::Arc<std::sync::Mutex<Vec<serde_json::Value>>>);

impl EventSink for Collect {
    fn emit(&self, payload: serde_json::Value) {
        self.0.lock().unwrap().push(payload);
    }
}

fn has_event(events: &[serde_json::Value], kind: &str) -> bool {
    events
        .iter()
        .any(|event| event["type"].as_str() == Some(kind))
}

fn item_text(item: &serde_json::Value) -> String {
    item["content"]
        .as_array()
        .map(|parts| {
            parts
                .iter()
                .filter_map(|part| part["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default()
}

fn is_user_item(item: &serde_json::Value) -> bool {
    item["role"].as_str() == Some("user")
}

fn is_call_item(item: &serde_json::Value) -> bool {
    matches!(
        item["type"].as_str(),
        Some("function_call") | Some("function_call_output")
    )
}

// ---------------------------------------------------------------------------
// 1. 轮首消费 + 项序合同
// ---------------------------------------------------------------------------

/// 在第 N 次 `complete` **返回之后**往收件箱放一条 steer 的 client——模拟「tool call 执行中 /
/// 两轮之间到达」：写入发生在第 1 轮响应之后，因此第 1 轮的请求里必然没有它。
struct SteerAfterRound {
    inner: super::llm::MockClient,
    runtime: Runtime,
    scope: VaultScope,
    after_round: usize,
    rounds: usize,
    request_id: String,
    text: String,
}

impl SteerAfterRound {
    fn received_inputs(&self) -> &[Vec<serde_json::Value>] {
        self.inner.received_inputs()
    }
}

impl super::llm::LlmClient for SteerAfterRound {
    fn complete(
        &mut self,
        request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.rounds += 1;
        let output = self.inner.complete(request, sink);
        if self.rounds == self.after_round {
            let parts = vec![DeliveryPart {
                kind: "text".to_string(),
                text: Some(self.text.clone()),
                name: None,
                label: None,
            }];
            self.runtime
                .with_session(&self.scope, |session| {
                    session.enqueue_steer(
                        &self.request_id,
                        parts,
                        None,
                        Vec::new(),
                        jsonl::unix_secs_now(),
                    )
                })
                .unwrap();
        }
        output
    }

    fn fixture_source(&self) -> Option<&str> {
        self.inner.fixture_source()
    }

    fn mock_script_len(&self) -> Option<usize> {
        self.inner.mock_script_len()
    }

    fn mock_consumed(&self) -> usize {
        self.inner.mock_consumed()
    }

    fn external_consumed(&self) -> usize {
        self.inner.external_consumed()
    }

    fn mock_region_span(&self) -> usize {
        self.inner.mock_region_span()
    }
}

/// 轮首消费后注入项出现在 `llm_request.messages`，且位置在全部 `function_call` /
/// `function_call_output` **之后**；负向断言：MUST NOT 出现在某个 `function_call` 与它配对的
/// `function_call_output` 之间（交错即 provider 400）。
#[test]
fn steer_consumed_at_round_head_lands_after_every_call_item() {
    let fx = Fixture::new("order");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let script = r#"{"responses": [
        {"text": "先读文件。",
         "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]},
        {"text": "读完了。"}
    ]}"#;
    let mut client = SteerAfterRound {
        inner: super::llm::MockClient::from_str(script, "steer-order").unwrap(),
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        after_round: 1,
        rounds: 0,
        request_id: "req-order".to_string(),
        text: "STEER-PROBE-ORDER".to_string(),
    };
    let sink = Collect::default();
    let seen = sink.0.clone();
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "这段讲了什么".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);
    let events = seen.lock().unwrap().clone();

    let inputs = client.received_inputs();
    assert_eq!(inputs.len(), 2, "一轮工具往返 + 一轮收尾往返：{inputs:?}");
    let first = &inputs[0];
    let second = &inputs[1];
    let probe = |item: &serde_json::Value| {
        is_user_item(item) && item_text(item).contains("STEER-PROBE-ORDER")
    };

    // 区分度自证（REVIEW.md「断言等价于子串」条）：steer 在第 1 轮响应**之后**才到达，
    // 第 1 轮请求里必然没有它——「注入点在轮首」因此真的被钉住，而不是恒真。
    assert!(
        !first.iter().any(probe),
        "第 1 轮请求不得含注入项：{first:?}"
    );
    // 轮首消费（不是抢占）必须发 `preempted: false`——前端据此不挂标注、不做终态全量对账。
    let consumed = events
        .iter()
        .find(|event| event["type"].as_str() == Some("steer_consumed"))
        .expect("轮首消费必须发出消费事件");
    assert_eq!(
        consumed["preempted"],
        serde_json::json!(false),
        "普通轮首消费必须带 preempted=false：{consumed}"
    );

    let probe_index = second
        .iter()
        .position(probe)
        .expect("第 2 轮请求必须含被轮首消费的注入项");
    let last_call_index = second
        .iter()
        .rposition(is_call_item)
        .expect("第 2 轮请求必须带上一轮的调用项与输出项（否则本用例没跑到工具往返）");
    // 正向：注入项在全部 function_call / function_call_output 之后。
    assert!(
        probe_index > last_call_index,
        "注入项必须排在全部调用项之后：probe={probe_index} last_call={last_call_index}"
    );
    // 负向：MUST NOT 落在某个 function_call 与它配对的 function_call_output 之间。
    for (index, item) in second.iter().enumerate() {
        if item["type"].as_str() != Some("function_call") {
            continue;
        }
        let call_id = item["call_id"].as_str().unwrap();
        let output_index = second
            .iter()
            .position(|candidate| {
                candidate["type"].as_str() == Some("function_call_output")
                    && candidate["call_id"].as_str() == Some(call_id)
            })
            .expect("每个 function_call 都要有配对的输出项");
        assert!(
            !(probe_index > index && probe_index < output_index),
            "注入项落进了项序禁区（call={index} output={output_index} probe={probe_index}）"
        );
    }

    // 机器字段（design §2.6）：会话 input 里带「运行中注入」标记 + 交互来源标记；
    // wire 前整体剥除——provider 永不看见，来源 MUST NOT 由正文文本推断。
    let session_input = fx.input();
    let injected = session_input
        .iter()
        .find(|item| probe(item))
        .expect("会话 input 必须含注入项");
    assert_eq!(
        injected[turn::STEER_INJECTED_FIELD],
        serde_json::json!(true)
    );
    assert_eq!(
        injected[turn::USER_ORIGIN_FIELD],
        serde_json::json!(turn::USER_ORIGIN_INTERACTIVE)
    );
    let wire_probe = &second[probe_index];
    assert!(
        wire_probe.get(turn::STEER_INJECTED_FIELD).is_none(),
        "wire 前必须剥除本地字段：{wire_probe}"
    );
    // 消费后收件箱为空（只入队一次、已被消费）。
    assert!(
        fx.runtime
            .with_session(&fx.scope, |session| session.pending_steer().len())
            .unwrap()
            == 0
    );
}

// ---------------------------------------------------------------------------
// 2. 幂等
// ---------------------------------------------------------------------------

/// 同一 `request_id` 重复到达只入队一次——**含已消费之后**（重试可能发生在消费之后）。
#[test]
fn duplicate_request_id_enqueues_once_and_survives_consumption() {
    let fx = Fixture::new("idempotent");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();

    let (first_id, first_duplicate) = fx.enqueue("req-dup", "STEER-PROBE-DUP");
    let (second_id, second_duplicate) = fx.enqueue("req-dup", "STEER-PROBE-DUP");
    assert!(!first_duplicate, "首次到达不是重复");
    assert!(second_duplicate, "第二次到达必须被认成重复");
    assert_eq!(first_id, second_id, "重复到达返回既有 steer_id");
    assert_eq!(
        fx.runtime
            .with_session(&fx.scope, |session| session.pending_steer().len())
            .unwrap(),
        1,
        "同一 request_id 只入队一次"
    );

    // 消费之后再来一次：仍不重复入队（幂等键覆盖「已消费」）。
    let taken = fx
        .runtime
        .with_session(&fx.scope, |session| session.take_pending_steer())
        .unwrap();
    assert_eq!(taken.len(), 1);
    let (third_id, third_duplicate) = fx.enqueue("req-dup", "STEER-PROBE-DUP");
    assert!(third_duplicate);
    assert_eq!(third_id, first_id);
    assert_eq!(
        fx.runtime
            .with_session(&fx.scope, |session| session.pending_steer().len())
            .unwrap(),
        0,
        "已消费的 request_id 不得复活成第二条"
    );
    fx.runtime.release_turn(&fx.scope);
}

// ---------------------------------------------------------------------------
// 3. 最后一轮抢占
// ---------------------------------------------------------------------------

/// 第 1 轮在流式期间到达 steer 的 client：写收件箱后在**既有轮询点**（`StreamSink::aborted`，
/// SSE 读循环 / mock 分片节拍唯一会问的那个口）被读到，翻真即收流、已产出保留。
struct PreemptMidStreamClient {
    runtime: Runtime,
    scope: VaultScope,
    rounds: usize,
    requests: Vec<Vec<serde_json::Value>>,
    /// 第 1 轮流式期间到达的 steer 文本；None = 不注入。
    steer_text: Option<String>,
    /// 第 1 轮流式期间是否同时请求停止（stopping 档）。
    request_abort: bool,
}

impl super::llm::LlmClient for PreemptMidStreamClient {
    fn complete(
        &mut self,
        request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.rounds += 1;
        self.requests.push(request.input.clone());
        let mut output = super::llm::TurnOutput::default();
        output.text.push_str("前半段回答");
        sink.text_delta("前半段回答");
        if self.rounds == 1 {
            if let Some(text) = self.steer_text.clone() {
                self.runtime
                    .with_session(&self.scope, |session| {
                        session.enqueue_steer(
                            "req-preempt",
                            vec![DeliveryPart {
                                kind: "text".to_string(),
                                text: Some(text),
                                name: None,
                                label: None,
                            }],
                            None,
                            Vec::new(),
                            jsonl::unix_secs_now(),
                        )
                    })
                    .unwrap();
            }
            if self.request_abort {
                self.runtime.request_abort(&self.scope).unwrap();
            }
            // 既有轮询点：翻真即收流（已产出的分片保留在返回值里）。
            if sink.aborted() {
                return output;
            }
        }
        output.text.push_str("后半段回答");
        sink.text_delta("后半段回答");
        output
    }
}

/// 最后一轮抢占：流式中止、已产出保留并标「已按你的消息转向」、**无 `aborted` 终态**、同轮继续。
#[test]
fn last_round_steer_preempts_stream_without_aborted_terminal() {
    let fx = Fixture::new("preempt");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = PreemptMidStreamClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        steer_text: Some("STEER-PROBE-PREEMPT".to_string()),
        request_abort: false,
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    // 同轮继续：抢占后 `continue` 进下一轮（rounds 照常 +1）。
    assert_eq!(client.rounds, 2, "抢占后必须在同一轮里继续下一次往返");
    let events = seen.lock().unwrap().clone();
    assert!(
        !has_event(&events, "aborted"),
        "steer 抢占 MUST NOT 发 aborted 终态：{events:?}"
    );
    assert!(has_event(&events, "done"), "本轮仍以 done 收口：{events:?}");
    let consumed = events
        .iter()
        .find(|event| event["type"].as_str() == Some("steer_consumed"))
        .expect("抢占后 drain 收件箱并发出消费事件");
    assert_eq!(
        consumed["preempted"],
        serde_json::json!(true),
        "抢占式消费必须带 preempted=true（前端据此即时挂标注）：{consumed}"
    );
    assert_eq!(
        consumed["has_text"],
        serde_json::json!(true),
        "该抢占轮产出了正文 ⇒ has_text=true（前端据此挂标注）：{consumed}"
    );

    // 已产出保留 + 标注「已按你的消息转向」（MUST NOT 是 stopped）。
    let panel = fx.panel();
    let partial = panel
        .iter()
        .find(|message| message.text.as_deref() == Some("前半段回答"))
        .expect("被抢占的半截回答必须留在面板上");
    assert_eq!(
        partial.status.as_deref(),
        Some(turn::PANEL_STATUS_STEER_INTERRUPTED),
        "半截回答必须标「已按你的消息转向」"
    );
    assert!(
        !panel
            .iter()
            .any(|message| message.status.as_deref() == Some("stopped")),
        "steer 抢占 MUST NOT 标「已停止」（那是用户主动停止的语义）：{panel:?}"
    );

    // 第 2 轮请求里：半截 assistant 项 + 注入的 user 项都在（消息真的送回了模型）。
    let second = &client.requests[1];
    assert!(
        second.iter().any(|item| {
            item["role"].as_str() == Some("assistant") && item_text(item).contains("前半段回答")
        }),
        "半截产出必须进下一轮请求：{second:?}"
    );
    assert!(
        second
            .iter()
            .any(|item| { is_user_item(item) && item_text(item).contains("STEER-PROBE-PREEMPT") }),
        "注入项必须在同轮送回模型：{second:?}"
    );
    // 第 1 轮请求里没有注入项（它是在流式期间才到达的）。
    assert!(
        !client.requests[0]
            .iter()
            .any(|item| { is_user_item(item) && item_text(item).contains("STEER-PROBE-PREEMPT") }),
        "注入项不得出现在它到达之前的那次请求里"
    );
}

// ---------------------------------------------------------------------------
// 4. stopping 期间 steer 不撤销停止
// ---------------------------------------------------------------------------

/// stopping 期间到达的 steer：MUST NOT 抢占、MUST NOT 撤销停止；本轮照常以 `aborted` 收口，
/// 消息留在收件箱里等收口转新一轮（§2.5 的输入）。
#[test]
fn steer_during_stopping_neither_preempts_nor_cancels_the_stop() {
    let fx = Fixture::new("stopping");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = PreemptMidStreamClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        steer_text: Some("STEER-PROBE-STOPPING".to_string()),
        request_abort: true,
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    assert_eq!(
        client.rounds, 1,
        "停止后 MUST NOT 再开一轮（steer 不得抢占）"
    );
    let events = seen.lock().unwrap().clone();
    assert!(has_event(&events, "aborted"), "停止照常收口：{events:?}");
    assert!(!has_event(&events, "done"), "停止轮不发 done：{events:?}");
    assert!(
        !has_event(&events, "steer_consumed"),
        "stopping 期间的 steer MUST NOT 被本轮消费：{events:?}"
    );
    let panel = fx.panel();
    assert!(
        panel
            .iter()
            .any(|message| message.status.as_deref() == Some("stopped")),
        "已产出内容仍标「已停止」：{panel:?}"
    );
    // 停止标志没有被 steer 撤销。
    assert!(
        fx.runtime
            .with_session(&fx.scope, |session| session.abort_requested())
            .unwrap(),
        "steer MUST NOT 撤销停止"
    );
    // 收口后收件箱仍非空 —— 这就是「收口转新一轮」（§2.5）的输入。
    let pending = fx
        .runtime
        .with_session(&fx.scope, |session| session.take_pending_steer())
        .unwrap();
    assert_eq!(pending.len(), 1, "消息必须留在收件箱里等收口转新一轮");
    assert_eq!(pending[0].request_id, "req-preempt");
}

// ---------------------------------------------------------------------------
// 5. 收口转新一轮：逐条入队为连续 user 项
// ---------------------------------------------------------------------------

/// 收口转新一轮的批次（`TurnInput::SteerBatch`，`start_turn_steer_batch` 喂给线程体的同一形态）：
/// 多条待注入消息按到达顺序入队为同一轮里**连续的 user 项**，MUST NOT 合并成一条。
#[test]
fn close_out_batch_enqueues_each_message_as_its_own_user_item() {
    let fx = Fixture::new("batch");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut ctx = SessionContext::new(&sink, &fx.runtime, &fx.scope, &fx.config);
    let items = vec![
        fx.pending("req-a", "STEER-BATCH-A"),
        fx.pending("req-b", "STEER-BATCH-B"),
    ];
    let script = r#"{"responses": [{"text": "好的。"}]}"#;
    let mut client = super::llm::MockClient::from_str(script, "steer-batch").unwrap();
    let _ = turn::run_turn_core_with_mode(
        &mut ctx,
        &fx.config,
        TurnInput::SteerBatch { items },
        TurnOrigin::Interactive,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let input = client.received_inputs()[0].clone();
    let users: Vec<String> = input
        .iter()
        .filter(|item| is_user_item(item))
        .map(item_text)
        .collect();
    assert_eq!(
        users,
        vec!["STEER-BATCH-A".to_string(), "STEER-BATCH-B".to_string()],
        "两条待注入消息必须是两条连续 user 项（按到达顺序），MUST NOT 合并：{input:?}"
    );
    // 面板同源：两条 user 行。
    let panel = fx.panel();
    let panel_users: Vec<&str> = panel
        .iter()
        .filter(|message| message.role == "user")
        .filter_map(|message| message.text.as_deref())
        .collect();
    assert_eq!(panel_users, vec!["STEER-BATCH-A", "STEER-BATCH-B"]);
    // 两条各发一次消费事件；收口转新一轮不是抢占 ⇒ `preempted: false`。
    let events = seen.lock().unwrap().clone();
    let consumed: Vec<&serde_json::Value> = events
        .iter()
        .filter(|event| event["type"].as_str() == Some("steer_consumed"))
        .collect();
    assert_eq!(consumed.len(), 2, "每条各发一次 steer_consumed：{events:?}");
    for event in consumed {
        assert_eq!(
            event["preempted"],
            serde_json::json!(false),
            "收口转新一轮的批次入队不得标抢占：{event}"
        );
    }
}

// ---------------------------------------------------------------------------
// 6. 收件箱撤回不产生任何文件变化
// ---------------------------------------------------------------------------

/// 未消费的 steer 可撤回：只从收件箱移除——`input`、面板与**盘上任何文件**都不变。
#[test]
fn steer_cancel_removes_from_inbox_without_touching_any_file() {
    let fx = Fixture::new("cancel");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    // 先跑一轮，让留存文件真实在场（否则「没有文件变化」在空目录上恒真，
    // REVIEW.md「断言等价于子串」条）。
    let script = r#"{"responses": [{"text": "读完了。"}]}"#;
    let mut client = super::llm::MockClient::from_str(script, "steer-cancel").unwrap();
    turn::run_turn_for(
        &Collect::default(),
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "这段讲了什么".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let before_tree = fx.tree();
    assert!(
        !before_tree.is_empty(),
        "跑过一轮之后盘上必须有留存文件，否则本用例的负向断言恒真"
    );
    let before_input = fx.input();
    let before_panel = fx.panel();

    let (steer_id, _) = fx.enqueue("req-cancel", "STEER-PROBE-CANCEL");
    // 入队本身也不落盘（消费之前只在内存里）。
    assert_eq!(fx.tree(), before_tree, "入队 MUST NOT 产生任何文件变化");
    assert_eq!(fx.input(), before_input, "入队 MUST NOT 写 input");
    assert_eq!(fx.panel().len(), before_panel.len(), "入队 MUST NOT 写面板");

    let removed = fx
        .runtime
        .with_session(&fx.scope, |session| session.remove_pending_steer(steer_id))
        .unwrap()
        .expect("收件箱里必须有这条消息");
    assert_eq!(removed.request_id, "req-cancel");
    assert_eq!(
        fx.runtime
            .with_session(&fx.scope, |session| session.pending_steer().len())
            .unwrap(),
        0,
        "撤回后收件箱为空"
    );
    assert_eq!(fx.tree(), before_tree, "撤回 MUST NOT 产生任何文件变化");
    assert_eq!(fx.input(), before_input, "撤回 MUST NOT 写 input");
    assert_eq!(fx.panel().len(), before_panel.len(), "撤回 MUST NOT 写面板");
    // 再撤一次：幂等地找不到（不是错误地重复删除）。
    assert!(fx
        .runtime
        .with_session(&fx.scope, |session| session.remove_pending_steer(steer_id))
        .unwrap()
        .is_none());
    assert_eq!(fx.tree(), before_tree);
}

// ---------------------------------------------------------------------------
// E 批（评审返修）：触顶守卫 / 起轮失败不丢消息 / 批次撤回目标 / 压缩后不注入
// ---------------------------------------------------------------------------

/// 抢占后触顶（评审 P1-1）：`loop_max = 1` 时抢占分支 MUST NOT 先 drain 再 `continue`——
/// 回到循环头就会 `break`，而收口转新一轮只从收件箱取，消息于是进了 `input` 与面板却
/// **永不发往模型**。修法是抢占分支镜像循环头的预算判据：触顶即 `break`，收件箱留给 §2.5。
#[test]
fn preempt_then_budget_exhausted_leaves_inbox_for_close_out_handover() {
    let mut fx = Fixture::new("preempt-budget");
    fx.config.loop_max = 1;
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = PreemptMidStreamClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        steer_text: Some("STEER-PROBE-BUDGET".to_string()),
        request_abort: false,
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    // ① 不发第二次请求（触顶后 MUST NOT 再开一轮）。
    assert_eq!(client.rounds, 1, "触顶后 MUST NOT 再发请求");
    // ② 注入项 MUST NOT 出现在任何已发出的请求里（它从未被消费）。
    assert!(
        !client.requests.iter().any(|request| request
            .iter()
            .any(|item| is_user_item(item) && item_text(item).contains("STEER-PROBE-BUDGET"))),
        "触顶时注入项 MUST NOT 进任何 llm_request：{:?}",
        client.requests
    );
    // ③ 消费事件 MUST NOT 发（未消费）。
    let events = seen.lock().unwrap().clone();
    assert!(
        !has_event(&events, "steer_consumed"),
        "触顶时 MUST NOT 发 steer_consumed（消息未被消费）：{events:?}"
    );
    // ④ 抢占事实仍如实留痕（半截回答 + turn_steer_interrupted）。
    assert!(
        fx.panel()
            .iter()
            .any(|message| message.status.as_deref() == Some(turn::PANEL_STATUS_STEER_INTERRUPTED)),
        "被抢占的半截回答仍须标「已按你的消息转向」"
    );
    // ⑤ 收件箱原样保留 —— 这就是 §2.5 收口转新一轮的输入。
    let pending = fx
        .runtime
        .with_session(&fx.scope, |session| session.take_pending_steer())
        .unwrap();
    assert_eq!(pending.len(), 1, "触顶时收件箱 MUST NOT 被 drain");
    assert_eq!(pending[0].request_id, "req-preempt");

    // ⑥ 收口后转新一轮：消息出现在下一条 llm_request（§2.5 的核心读数）。
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink2 = Collect::default();
    let mut ctx = SessionContext::new(&sink2, &fx.runtime, &fx.scope, &fx.config);
    let script = r#"{"responses": [{"text": "收到。"}]}"#;
    let mut client2 = super::llm::MockClient::from_str(script, "steer-budget-handover").unwrap();
    let _ = turn::run_turn_core_with_mode(
        &mut ctx,
        &fx.config,
        TurnInput::SteerBatch { items: pending },
        TurnOrigin::Interactive,
        &mut client2,
    );
    fx.runtime.release_turn(&fx.scope);
    assert!(
        client2.received_inputs()[0]
            .iter()
            .any(|item| is_user_item(item) && item_text(item).contains("STEER-PROBE-BUDGET")),
        "收口转新一轮后消息必须出现在下一条 llm_request"
    );
}

/// 起轮失败不丢消息（评审 P2-1）：`restore_pending_steer` 把已取走的项原样放回（保持到达顺序），
/// 且 MUST NOT 走 `enqueue_steer`——`request_id` 已在幂等键表里，走入队会被判成重复而整条丢弃。
#[test]
fn restore_pending_steer_keeps_order_and_does_not_touch_the_idempotency_table() {
    let fx = Fixture::new("restore");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let (first, _) = fx.enqueue("req-r1", "STEER-RESTORE-1");
    let (second, _) = fx.enqueue("req-r2", "STEER-RESTORE-2");
    let taken = fx
        .runtime
        .with_session(&fx.scope, |session| session.take_pending_steer())
        .unwrap();
    assert_eq!(taken.len(), 2);
    assert!(
        fx.runtime
            .with_session(&fx.scope, |session| session.pending_steer().len())
            .unwrap()
            == 0
    );

    // 取走之后又来了一条新的（失败窗口内到达）。
    let (third, _) = fx.enqueue("req-r3", "STEER-RESTORE-3");

    // 起轮失败：把已取走的项放回 —— 必须排在「失败窗口内新到达的那条」**之前**（到达顺序）。
    fx.runtime
        .with_session(&fx.scope, |session| session.restore_pending_steer(taken))
        .unwrap();
    let order: Vec<String> = fx
        .runtime
        .with_session(&fx.scope, |session| {
            session
                .pending_steer()
                .iter()
                .map(|pending| pending.request_id.clone())
                .collect()
        })
        .unwrap();
    assert_eq!(
        order,
        vec![
            "req-r1".to_string(),
            "req-r2".to_string(),
            "req-r3".to_string()
        ],
        "放回项必须保持到达顺序（插回队首）"
    );
    // 幂等键表未被污染：同一 request_id 再次到达仍判重复（不入队第二条）。
    let (again, duplicate) = fx.enqueue("req-r1", "STEER-RESTORE-1");
    assert!(
        duplicate,
        "放回 MUST NOT 动幂等键表——同一 request_id 仍是重复"
    );
    assert_eq!(again, first);
    let _ = (second, third);
    fx.runtime.release_turn(&fx.scope);
}

/// 收口转新一轮的批次**第一条** steer 项记撤回目标（评审 P2-2）：撤回删的是这一批而非上一轮。
#[test]
fn close_out_batch_records_withdraw_target_on_its_first_item() {
    let fx = Fixture::new("batch-target");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let mut ctx = SessionContext::new(&sink, &fx.runtime, &fx.scope, &fx.config);
    let items = vec![
        fx.pending("req-b1", "STEER-BATCH-T1"),
        fx.pending("req-b2", "STEER-BATCH-T2"),
    ];
    let script = r#"{"responses": [{"text": "好的。"}]}"#;
    let mut client = super::llm::MockClient::from_str(script, "steer-batch-target").unwrap();
    let _ = turn::run_turn_core_with_mode(
        &mut ctx,
        &fx.config,
        TurnInput::SteerBatch { items },
        TurnOrigin::Interactive,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let target = fx
        .runtime
        .with_session(&fx.scope, |session| session.withdraw_target())
        .unwrap()
        .expect("批次转新一轮必须设撤回目标");
    let input = fx.input();
    // 撤回目标指向**这一批的第一条**（不是上一轮、也不是最后一条）。
    assert_eq!(
        input[target.input]["role"].as_str(),
        Some("user"),
        "撤回目标必须落在 user 项上"
    );
    assert!(
        item_text(&input[target.input]).contains("STEER-BATCH-T1"),
        "撤回目标必须是批次的第一条 steer 项：{:?}",
        input[target.input]
    );
    // 第二条在目标之后（随这一批一并移除），且它不是目标。
    assert!(
        input[target.input + 1..]
            .iter()
            .any(|item| item_text(item).contains("STEER-BATCH-T2")),
        "第二条 steer 项在撤回目标之后"
    );
}
/// 自动压缩（overflow 重试路径）后**下一个轮首**不得消费收件箱（评审 P2-3）：
/// `compact_now` → `Rotated` → `continue` 回到循环头，若照常 drain，压缩期间到达的 steer 就会被
/// 注入同一轮——违反 delta「自动压缩进行中 MUST NOT 注入；消息留在收件箱，本轮收口后按竞态口径
/// 转新一轮」。阈值压缩那条走 `break`（本轮收口），本就合规。
///
/// 判据：压缩后同轮继续 ⇒ 收件箱项**未被消费**（无 `steer_consumed` 事件、收件箱非空）；
/// 本轮收口后转新一轮 ⇒ 该项出现在下一条 `llm_request`。
#[test]
fn steer_arriving_during_overflow_compaction_is_not_injected_into_the_same_turn() {
    let mut fx = Fixture::new("compact-steer");
    fx.config.auto_compact = true;
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = OverflowCompactClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        calls: 0,
        requests: Vec::new(),
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "一段会溢出的长历史".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    // ① 压缩确实发生了（轮换 + compact 事件）。
    let events = seen.lock().unwrap().clone();
    assert!(
        has_event(&events, "compact"),
        "overflow 重试路径应触发压缩：{events:?}"
    );
    // ② 压缩后同轮继续（overflow 重试既有行为，MUST NOT 被本改动牺牲）。
    assert_eq!(
        client.calls, 3,
        "1 次溢出往返 + 1 次压缩调用 + 1 次重试往返"
    );
    // ③ 压缩期间到达的 steer **未被消费**（无 steer_consumed 事件）。
    assert!(
        !has_event(&events, "steer_consumed"),
        "压缩后的下一个轮首 MUST NOT 消费收件箱：{events:?}"
    );
    // ④ 它也没有进任何已发出的请求。
    assert!(
        !client.requests.iter().any(|request| request
            .iter()
            .any(|item| is_user_item(item) && item_text(item).contains("STEER-PROBE-COMPACT"))),
        "压缩期间到达的 steer MUST NOT 进同一轮的 llm_request：{:?}",
        client.requests
    );
    // ⑤ 收件箱原样保留 —— §2.5 收口转新一轮的输入。
    let pending = fx
        .runtime
        .with_session(&fx.scope, |session| session.take_pending_steer())
        .unwrap();
    assert_eq!(pending.len(), 1, "压缩期间到达的 steer 必须留在收件箱");

    // ⑥ 收口后转新一轮：该消息出现在下一条 llm_request。
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink2 = Collect::default();
    let mut ctx = SessionContext::new(&sink2, &fx.runtime, &fx.scope, &fx.config);
    let script = r#"{"responses": [{"text": "收到。"}]}"#;
    let mut client2 = super::llm::MockClient::from_str(script, "steer-compact-handover").unwrap();
    let _ = turn::run_turn_core_with_mode(
        &mut ctx,
        &fx.config,
        TurnInput::SteerBatch { items: pending },
        TurnOrigin::Interactive,
        &mut client2,
    );
    fx.runtime.release_turn(&fx.scope);
    assert!(
        client2.received_inputs()[0]
            .iter()
            .any(|item| is_user_item(item) && item_text(item).contains("STEER-PROBE-COMPACT")),
        "收口转新一轮后消息必须出现在下一条 llm_request"
    );
}

/// overflow 重试 + 压缩的驱动 client：第 1 次往返回上下文超限错误并**在此时**入队一条 steer
///（模拟「压缩期间到达」）；第 2 次调用是压缩汇总（回摘要文本）；第 3 次是重试往返。
struct OverflowCompactClient {
    runtime: Runtime,
    scope: VaultScope,
    calls: usize,
    requests: Vec<Vec<serde_json::Value>>,
}

impl super::llm::LlmClient for OverflowCompactClient {
    fn complete(
        &mut self,
        request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.calls += 1;
        self.requests.push(request.input.clone());
        match self.calls {
            1 => {
                // 压缩期间到达的 steer（写在压缩调用**之前**，落在「压缩后的下一个轮首」窗口里）。
                self.runtime
                    .with_session(&self.scope, |session| {
                        session.enqueue_steer(
                            "req-compact",
                            vec![DeliveryPart {
                                kind: "text".to_string(),
                                text: Some("STEER-PROBE-COMPACT".to_string()),
                                name: None,
                                label: None,
                            }],
                            None,
                            Vec::new(),
                            jsonl::unix_secs_now(),
                        )
                    })
                    .unwrap();
                let _ = sink;
                super::llm::TurnOutput {
                    error: Some(
                        // `context_overflow` 是 `TurnError` 的字段（第三参），与 code 无关；
                        // code 取已有 ERROR_COPY 条目且模板不带占位的 `harness_network_failed`
                        //（文案完整性门禁：事件字面量 code 必须在 ERROR_COPY 里且模板无占位）。
                        super::llm::TurnError::new("harness_network_failed", "too long", true)
                            .with_kind(super::llm::FailureKind::HttpNon2xx(400)),
                    ),
                    ..Default::default()
                }
            }
            // 压缩汇总调用（`DiscardStreamSink`）：回一段非空摘要。
            2 => super::llm::TurnOutput {
                text: "压缩摘要：此前对话的要点。".to_string(),
                ..Default::default()
            },
            // 重试往返：无 tool call ⇒ 本轮收口。
            _ => super::llm::TurnOutput {
                text: "压缩后重试的回答。".to_string(),
                ..Default::default()
            },
        }
    }
}

// ---------------------------------------------------------------------------
// F 批（评审返修）：收口判空守卫 / steer_consumed 的 withdraw_target 判别键
// ---------------------------------------------------------------------------

/// 收口转新一轮的判空守卫（评审 F1，P1）：空收件箱时 `acquire_steer_handover` **MUST NOT** 碰
/// busy——`acquire_turn` 会 `begin_turn()`，它 `turn_seq += 1` 且 `failed = None`；无条件 acquire 会把
/// 失败轮登记的 `failed` 静默清空，「失败轮显式重试」因此被废掉（change add-harness-turn-retry-nov23
/// 的静默功能回归）。收口块此前零覆盖（全量测试都驱动 `run_turn_for*` 循环本体，没有一个驱动
/// `run_turn_inner` 线程体），这正是该 P1 全量测试没红的原因。
#[test]
fn close_out_with_empty_inbox_does_not_touch_failed_turn_registration() {
    let fx = Fixture::new("close-out-empty");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    // 一轮可重试的失败（mock 的 `harness_network_failed` → `FailureKind::NetworkSend`）。
    let script = r#"{"responses": [
        {"error": {"code": "harness_network_failed", "message": "断"}}
    ]}"#;
    let mut client = super::llm::MockClient::from_str(script, "steer-close-out").unwrap();
    turn::run_turn_for(
        &Collect::default(),
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "会失败的一轮".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    // 前置：失败轮确实登记了可重试状态（否则本用例的断言是空过）。
    let failed_before = fx
        .runtime
        .with_session(&fx.scope, |session| session.failed().cloned())
        .unwrap();
    assert!(
        failed_before.is_some(),
        "前置：失败轮必须登记可重试状态（否则本用例的守卫断言是空过）"
    );
    let turn_before = fx
        .runtime
        .with_session(&fx.scope, |session| session.turn_seq())
        .unwrap();

    // 收口：收件箱为空 ⇒ 不碰 busy、不碰 failed / turn_seq。
    let handover = super::acquire_steer_handover(&fx.runtime, &fx.scope, &fx.config);
    assert!(
        matches!(handover, Ok(None)),
        "空收件箱时 MUST NOT 起轮：{handover:?}"
    );
    let failed_after = fx
        .runtime
        .with_session(&fx.scope, |session| session.failed().cloned())
        .unwrap();
    assert_eq!(
        failed_after, failed_before,
        "空收件箱的收口 MUST NOT 清空失败轮登记（否则「重试」钮必然 harness_no_failed_turn）"
    );
    assert_eq!(
        fx.runtime
            .with_session(&fx.scope, |session| session.turn_seq())
            .unwrap(),
        turn_before,
        "空收件箱的收口 MUST NOT 推进轮次世代"
    );
    // 端到端读数：显式重试的取票不再返 `harness_no_failed_turn`。
    let retry = fx
        .runtime
        .begin_retry(&fx.scope, &fx.config, failed_before.as_ref().unwrap().turn);
    assert!(
        retry.is_ok(),
        "失败轮收口后显式重试 MUST NOT 被废掉：{retry:?}"
    );
    fx.runtime.rollback_retry(&fx.scope, retry.unwrap());
}

/// 反向：收件箱非空时 `acquire_steer_handover` 照常起轮（判空守卫不是「一律不起」）。
#[test]
fn close_out_with_non_empty_inbox_starts_the_handover_turn() {
    let fx = Fixture::new("close-out-nonempty");
    // 建会话 + 入队，然后**释放 busy**（收口发生在上一轮已 `release_turn` 之后）。
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let (steer_id, _) = fx.enqueue("req-handover", "STEER-HANDOVER");
    fx.runtime.release_turn(&fx.scope);
    let handover = super::acquire_steer_handover(&fx.runtime, &fx.scope, &fx.config);
    let items = match handover {
        Ok(Some(items)) => items,
        other => panic!("非空收件箱必须起轮：{other:?}"),
    };
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].steer_id, steer_id);
    assert_eq!(items[0].request_id, "req-handover");
    fx.runtime.release_turn(&fx.scope);
}

/// 策略文件非法 ⇒ 收口也不转新一轮（change add-vault-permission-policy-dec12 design §2.2：任何
/// 发起新回合的入口共用同一判据）：返回 `policy_invalid`、收件箱原样保留、不占 busy；
/// 文件修好后同一收件箱照常起轮。
#[test]
fn close_out_is_refused_while_the_policy_file_is_invalid() {
    let fx = Fixture::new("close-out-policy-invalid");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let (steer_id, _) = fx.enqueue("req-policy", "STEER-POLICY");
    fx.runtime.release_turn(&fx.scope);
    std::fs::create_dir_all(fx.scope.root.join(".lumir")).unwrap();
    std::fs::write(
        fx.scope.root.join(".lumir/permissions.json"),
        r#"{"deyn": []}"#,
    )
    .unwrap();
    let refused = super::acquire_steer_handover(&fx.runtime, &fx.scope, &fx.config);
    let error = refused.expect_err("非法策略文件必须挡住收口转新一轮");
    assert_eq!(error.code, "policy_invalid", "{error:?}");
    assert!(error.message.contains("未知字段 deyn"), "{}", error.message);
    // 收件箱原样保留、没有占 busy。
    let still_queued = fx
        .runtime
        .with_session(&fx.scope, |session| session.pending_steer().len())
        .unwrap();
    assert_eq!(still_queued, 1);
    // 修好之后同一条消息照常起轮。
    std::fs::write(
        fx.scope.root.join(".lumir/permissions.json"),
        r#"{"deny": []}"#,
    )
    .unwrap();
    let items = match super::acquire_steer_handover(&fx.runtime, &fx.scope, &fx.config) {
        Ok(Some(items)) => items,
        other => panic!("修好后必须起轮：{other:?}"),
    };
    assert_eq!(items[0].steer_id, steer_id);
    fx.runtime.release_turn(&fx.scope);
}

/// `steer_consumed` 的 `withdraw_target` 判别键（评审 F2）：仅「收口转新一轮的批次**第一条**」为真；
/// 轮首消费 / 抢占消费 / 批次其余条目恒为假（撤回目标仍是本轮那条交互用户消息）。
#[test]
fn steer_consumed_withdraw_target_is_true_only_for_the_first_batch_item() {
    // 三段各用一个**独立作用域**的 Fixture：`Fixture::new` 取的是进程级 XDG 锁（同一线程重复
    // 取锁会自死锁），因此每段跑完必须先 drop 再建下一个。
    // ① 轮首消费（900 形态）：false。
    {
        let fx = Fixture::new("wt-round-head");
        fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
        let script = r#"{"responses": [
        {"text": "先读文件。",
         "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]},
        {"text": "读完了。"}
    ]}"#;
        let sink = Collect::default();
        let seen = sink.0.clone();
        let mut client = SteerAfterRound {
            inner: super::llm::MockClient::from_str(script, "wt-round-head").unwrap(),
            runtime: fx.runtime.clone(),
            scope: fx.scope.clone(),
            after_round: 1,
            rounds: 0,
            request_id: "req-wt".to_string(),
            text: "STEER-WT-HEAD".to_string(),
        };
        turn::run_turn_for(
            &sink,
            &fx.runtime,
            &fx.scope,
            &fx.config,
            "这段讲了什么".to_string(),
            None,
            &mut client,
        );
        fx.runtime.release_turn(&fx.scope);
        let events = seen.lock().unwrap().clone();
        let consumed = events
            .iter()
            .find(|event| event["type"].as_str() == Some("steer_consumed"))
            .expect("轮首消费必须发出事件");
        assert_eq!(
            consumed["withdraw_target"],
            serde_json::json!(false),
            "轮首消费的 withdraw_target 必须为 false：{consumed}"
        );
    }

    // ② 抢占消费（904 形态）：false。
    {
        let fx2 = Fixture::new("wt-preempt");
        fx2.runtime.acquire_turn(&fx2.scope, &fx2.config).unwrap();
        let sink2 = Collect::default();
        let seen2 = sink2.0.clone();
        let mut client2 = PreemptMidStreamClient {
            runtime: fx2.runtime.clone(),
            scope: fx2.scope.clone(),
            rounds: 0,
            requests: Vec::new(),
            steer_text: Some("STEER-WT-PREEMPT".to_string()),
            request_abort: false,
        };
        turn::run_turn_for(
            &sink2,
            &fx2.runtime,
            &fx2.scope,
            &fx2.config,
            "写一段长回答".to_string(),
            None,
            &mut client2,
        );
        fx2.runtime.release_turn(&fx2.scope);
        let events2 = seen2.lock().unwrap().clone();
        let consumed2 = events2
            .iter()
            .find(|event| event["type"].as_str() == Some("steer_consumed"))
            .expect("抢占消费必须发出事件");
        assert_eq!(
            consumed2["preempted"],
            serde_json::json!(true),
            "抢占消费的 preempted 必须为 true：{consumed2}"
        );
        assert_eq!(
            consumed2["withdraw_target"],
            serde_json::json!(false),
            "抢占消费的 withdraw_target 必须为 false：{consumed2}"
        );
    }

    // ③ 收口转新一轮的批次：第一条 true，其余 false。
    {
        let fx3 = Fixture::new("wt-batch");
        fx3.runtime.acquire_turn(&fx3.scope, &fx3.config).unwrap();
        let sink3 = Collect::default();
        let seen3 = sink3.0.clone();
        let mut ctx = SessionContext::new(&sink3, &fx3.runtime, &fx3.scope, &fx3.config);
        let items = vec![
            fx3.pending("req-wt-1", "STEER-WT-B1"),
            fx3.pending("req-wt-2", "STEER-WT-B2"),
        ];
        let script3 = r#"{"responses": [{"text": "好的。"}]}"#;
        let mut client3 = super::llm::MockClient::from_str(script3, "wt-batch").unwrap();
        let _ = turn::run_turn_core_with_mode(
            &mut ctx,
            &fx3.config,
            TurnInput::SteerBatch { items },
            TurnOrigin::Interactive,
            &mut client3,
        );
        fx3.runtime.release_turn(&fx3.scope);
        let events3 = seen3.lock().unwrap().clone();
        let consumed3: Vec<&serde_json::Value> = events3
            .iter()
            .filter(|event| event["type"].as_str() == Some("steer_consumed"))
            .collect();
        assert_eq!(consumed3.len(), 2, "批次两条各发一次：{events3:?}");
        assert_eq!(
            consumed3[0]["withdraw_target"],
            serde_json::json!(true),
            "批次**第一条**必须是本轮撤回目标：{}",
            consumed3[0]
        );
        assert_eq!(
            consumed3[1]["withdraw_target"],
            serde_json::json!(false),
            "批次其余条目 MUST NOT 冒充撤回目标（否则前端钮会挂到批次最后一条）：{}",
            consumed3[1]
        );
    }
}
/// 快照的 `withdraw_target_panel`（评审 G1）：批次 ≥2 条时它必须指向批次**第一条**，而不是
/// `appendUserMessage` 默认落到的最后一条 user 消息——否则重载 / 中途接管 / 切 vault 之后
///（这批 `steer_consumed` 事件没被当前视图观察到）撤回钮挂错宿主，悬停预览少画批次前面的条目、
/// 点击后实际删除范围比预览大（违反 delta「预览只描述实际可执行的撤回」）。
#[test]
fn snapshot_withdraw_target_panel_points_at_the_first_batch_item() {
    let fx = Fixture::new("snapshot-target");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let mut ctx = SessionContext::new(&sink, &fx.runtime, &fx.scope, &fx.config);
    let items = vec![
        fx.pending("req-snap-1", "STEER-SNAP-1"),
        fx.pending("req-snap-2", "STEER-SNAP-2"),
        fx.pending("req-snap-3", "STEER-SNAP-3"),
    ];
    let script = r#"{"responses": [{"text": "好的。"}]}"#;
    let mut client = super::llm::MockClient::from_str(script, "snapshot-target").unwrap();
    let _ = turn::run_turn_core_with_mode(
        &mut ctx,
        &fx.config,
        TurnInput::SteerBatch { items },
        TurnOrigin::Interactive,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let snapshot = fx.runtime.snapshot(&fx.scope, &fx.config);
    let target = snapshot
        .withdraw_target_panel
        .expect("批次转新一轮必须给出撤回目标的面板下标");
    let panel = fx.panel();
    assert_eq!(panel[target].role, "user", "撤回目标下标必须落在 user 行上");
    assert_eq!(
        panel[target].text.as_deref(),
        Some("STEER-SNAP-1"),
        "撤回目标必须是批次**第一条**（不是最后一条）：{panel:?}"
    );
    // 区分度自证：最后一条 user 消息不是目标（否则「指向第一条」这条断言在单条批次上恒真）。
    let last_user = panel
        .iter()
        .rposition(|message| message.role == "user")
        .expect("面板里必须有 user 行");
    assert_ne!(
        target, last_user,
        "本用例必须真的有多条 user 行，否则断言无区分度"
    );
    assert_eq!(panel[last_user].text.as_deref(), Some("STEER-SNAP-3"));
    // 快照 JSON 同形（前端读的是这份）。
    let json = serde_json::to_value(&snapshot).unwrap();
    assert_eq!(json["withdraw_target_panel"], serde_json::json!(target));
}
// ---------------------------------------------------------------------------
// J 批（真机 2026-12-07 首跑）：收口转新一轮必须自己打开轮次闸门
// ---------------------------------------------------------------------------

/// 批次轮必须在**任何内容事件之前**发出 `auto_turn_started`（真机 2026-12-07 现场：901 / 903 /
/// 905 / 906 后端起了新一轮、留存里第二轮响应已落盘，界面却只有待注入气泡、没有回复）。
/// 根因：上一轮 `done` 已把闸门置假，本轮没有用户发送动作 ⇒ 前端 `turnOpen` 保持假 ⇒ 第二轮的
/// `text_chunk` 被 `GATED_EVENT_TYPES` 丢弃（`steer_consumed` 不在闸门集合，所以气泡在、回复不在）。
#[test]
fn steer_batch_turn_emits_auto_turn_started_before_any_content_event() {
    let fx = Fixture::new("batch-gate");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut ctx = SessionContext::new(&sink, &fx.runtime, &fx.scope, &fx.config);
    let items = vec![fx.pending("req-gate", "STEER-GATE")];
    let script = r#"{"responses": [{"text": "批次轮的正文。"}]}"#;
    let mut client = super::llm::MockClient::from_str(script, "batch-gate").unwrap();
    let _ = turn::run_turn_core_with_mode(
        &mut ctx,
        &fx.config,
        TurnInput::SteerBatch { items },
        TurnOrigin::Interactive,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let events = seen.lock().unwrap().clone();
    // 批次轮必须发出 `auto_turn_started`（前端据此开闸门；MUST NOT 新增事件类型）。
    let gate_idx = events
        .iter()
        .position(|event| event["type"].as_str() == Some("auto_turn_started"))
        .expect("批次轮必须发 auto_turn_started（否则前端闸门关闭、正文分片被丢）");
    // 它必须在**任何内容事件之前**：`steer_consumed`（批次条目）与 `text_chunk` 都排在它之后。
    let first_content = events
        .iter()
        .position(|event| {
            matches!(
                event["type"].as_str(),
                Some("text_chunk") | Some("reasoning_chunk") | Some("tool_call")
            ) || (event["type"].as_str() == Some("steer_consumed"))
        })
        .expect("批次轮必须有内容事件");
    assert!(
        gate_idx < first_content,
        "auto_turn_started 必须早于任何内容事件与 steer_consumed：gate={gate_idx} first_content={first_content} events={events:?}"
    );
    // 载荷形状与既有自动回合同形（`chain_index` 在场；本路径不是唤醒链的一环，记 0）。
    assert_eq!(events[gate_idx]["chain_index"], serde_json::json!(0));
}

// ---------------------------------------------------------------------------
// H 批（Alex 2026-12-06 裁决 (b)）：抢占时保留未执行的 tool call + 合成配对输出
// ---------------------------------------------------------------------------

/// 抢占 + 该响应带完整 tool call：调用项与输出项**成对成组**（全部调用项在前、全部输出项在后），
/// steer 项在其后，下一条 `llm_request` MUST NOT 出现悬空 `function_call`。
#[test]
fn preempted_calls_are_retained_with_paired_not_run_outputs() {
    let fx = Fixture::new("preempt-paired");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = PreemptWithCallsClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        calls: vec![
            super::llm::ToolCall {
                call_id: "cH1".to_string(),
                name: "vault_read".to_string(),
                arguments: "{\"path\":\"a.md\"}".to_string(),
            },
            super::llm::ToolCall {
                call_id: "cH2".to_string(),
                name: "vault_list".to_string(),
                arguments: "{\"path\":\".\"}".to_string(),
            },
        ],
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let input = fx.input();
    // ① 调用项与输出项成对成组：全部调用项在前、全部输出项在后。
    let call_idx: Vec<usize> = input
        .iter()
        .enumerate()
        .filter(|(_, item)| item["type"].as_str() == Some("function_call"))
        .map(|(index, _)| index)
        .collect();
    let out_idx: Vec<usize> = input
        .iter()
        .enumerate()
        .filter(|(_, item)| item["type"].as_str() == Some("function_call_output"))
        .map(|(index, _)| index)
        .collect();
    assert_eq!(call_idx.len(), 2, "两个调用项都要保留：{input:?}");
    assert_eq!(out_idx.len(), 2, "每个调用项都要有配对输出：{input:?}");
    assert!(
        call_idx.iter().max() < out_idx.iter().min(),
        "调用项必须成组在输出项之前（provider 项序合同）：call={call_idx:?} out={out_idx:?}"
    );
    // ② 无悬空对：每个 function_call 都有同 call_id 的 function_call_output。
    for item in input
        .iter()
        .filter(|item| item["type"].as_str() == Some("function_call"))
    {
        let call_id = item["call_id"].as_str().unwrap();
        assert!(
            input.iter().any(|candidate| {
                candidate["type"].as_str() == Some("function_call_output")
                    && candidate["call_id"].as_str() == Some(call_id)
            }),
            "悬空 function_call（无配对输出）：{call_id}"
        );
    }
    // ③ 输出内容是「未执行」口径。
    let first_output = input
        .iter()
        .find(|item| item["type"].as_str() == Some("function_call_output"))
        .unwrap();
    let output_text = first_output["output"].as_str().unwrap();
    assert!(
        output_text.contains("未执行：被你的消息打断"),
        "配对输出必须是「未执行」口径：{output_text}"
    );
    assert!(
        output_text.contains("steer_interrupted"),
        "带稳定 code：{output_text}"
    );
    // ④ steer 项在调用项与输出项**之后**。
    let steer_idx = input
        .iter()
        .position(|item| is_user_item(item) && item_text(item).contains("STEER-PROBE-PAIRED"))
        .expect("注入项必须进 input");
    assert!(
        steer_idx > *out_idx.iter().max().unwrap(),
        "steer 项必须在全部调用项与输出项之后：steer={steer_idx} out={out_idx:?}"
    );
    // ⑤ 下一条 llm_request 里同样成对成组、无悬空。
    let second = &client.requests[1];
    let req_calls = second
        .iter()
        .filter(|item| item["type"].as_str() == Some("function_call"))
        .count();
    let req_outs = second
        .iter()
        .filter(|item| item["type"].as_str() == Some("function_call_output"))
        .count();
    assert_eq!(req_calls, 2, "下一条请求里调用项都在：{second:?}");
    assert_eq!(req_outs, 2, "下一条请求里配对输出都在：{second:?}");
    // ⑥ 面板：每个未执行调用一行 `not_run`（live 与快照恢复同一口径）。
    let panel = fx.panel();
    let not_run: Vec<&str> = panel
        .iter()
        .filter(|message| message.status.as_deref() == Some("not_run"))
        .filter_map(|message| message.name.as_deref())
        .collect();
    assert_eq!(
        not_run,
        vec!["vault_read", "vault_list"],
        "面板各一行未执行标记：{panel:?}"
    );
    // ⑦ live 事件：每个未执行调用一条 `tool_call` status=not_run（只带元数据）。
    let events = seen.lock().unwrap().clone();
    let not_run_events: Vec<&serde_json::Value> = events
        .iter()
        .filter(|event| {
            event["type"].as_str() == Some("tool_call")
                && event["status"].as_str() == Some("not_run")
        })
        .collect();
    assert_eq!(not_run_events.len(), 2, "两条 not_run 事件：{events:?}");
    assert!(
        not_run_events
            .iter()
            .all(|event| event.get("text").is_none()),
        "事件只带元数据（正文不在事件里）：{not_run_events:?}"
    );
}

/// 抢占 + 参数不完整的调用：该调用**不进 `input`**（provider 会拒非法 JSON），且无悬空对。
#[test]
fn preempted_call_with_incomplete_arguments_is_not_recorded() {
    let fx = Fixture::new("preempt-partial-args");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let mut client = PreemptWithCallsClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        calls: vec![
            super::llm::ToolCall {
                call_id: "cOK".to_string(),
                name: "vault_read".to_string(),
                arguments: "{\"path\":\"a.md\"}".to_string(),
            },
            // 参数只流了一半（非法 JSON）：MUST NOT 进 input。
            super::llm::ToolCall {
                call_id: "cBAD".to_string(),
                name: "vault_patch".to_string(),
                arguments: "{\"path\":\"a.md\",\"edits\":[{\"old_".to_string(),
            },
        ],
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let input = fx.input();
    assert!(
        !input
            .iter()
            .any(|item| item["call_id"].as_str() == Some("cBAD")),
        "参数不完整的调用 MUST NOT 进 input：{input:?}"
    );
    assert!(
        input
            .iter()
            .any(|item| item["call_id"].as_str() == Some("cOK")),
        "参数完整的调用照常保留：{input:?}"
    );
    // 无悬空对：进 input 的每个调用项都有配对输出。
    for item in input
        .iter()
        .filter(|item| item["type"].as_str() == Some("function_call"))
    {
        let call_id = item["call_id"].as_str().unwrap();
        assert!(
            input.iter().any(|candidate| {
                candidate["type"].as_str() == Some("function_call_output")
                    && candidate["call_id"].as_str() == Some(call_id)
            }),
            "悬空 function_call：{call_id}"
        );
    }
    // 面板同样只有完整参数的那一条。
    let panel = fx.panel();
    let not_run: Vec<&str> = panel
        .iter()
        .filter(|message| message.status.as_deref() == Some("not_run"))
        .filter_map(|message| message.name.as_deref())
        .collect();
    assert_eq!(
        not_run,
        vec!["vault_read"],
        "参数不完整的调用不出面板行：{not_run:?}"
    );
}

/// 抢占 + **被抢占响应没有可见正文**的驱动 client（change fix-steer-mark-dec08）：
/// `prior_tool_round` 为真时第 1 轮正常收尾（正文 + 一个已执行的 `vault_read`），第 2 轮只产
/// 思考（`preempt_text` 可再让出若干**空白**正文）、随后被 steer 抢占——对应真机现场
/// 「已完成工具行下 live 多挂一个重载后消失的标注」；为假时第 1 轮就只有思考。
struct PreemptWithoutTextClient {
    runtime: Runtime,
    scope: VaultScope,
    rounds: usize,
    requests: Vec<Vec<serde_json::Value>>,
    prior_tool_round: bool,
    /// 被抢占轮额外流出的正文（评审 r1 P2-1 的空白字符形态用；正常形态传空串）。
    preempt_text: &'static str,
}

impl super::llm::LlmClient for PreemptWithoutTextClient {
    fn complete(
        &mut self,
        request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.rounds += 1;
        self.requests.push(request.input.clone());
        let mut output = super::llm::TurnOutput::default();
        if self.rounds == 1 && self.prior_tool_round {
            output.text.push_str("第一轮正文");
            sink.text_delta("第一轮正文");
            output.calls.push(super::llm::ToolCall {
                call_id: "cN1".to_string(),
                name: "vault_read".to_string(),
                arguments: "{\"path\":\"a.md\"}".to_string(),
            });
            return output;
        }
        let preempt_round = if self.prior_tool_round { 2 } else { 1 };
        if self.rounds == preempt_round {
            // 只有思考、没有可见正文；回放项与展示分片都如实留在返回值里（已产出内容不回滚）。
            output.reasoning = Some(serde_json::json!({"type": "reasoning", "id": "rs-no-text"}));
            output.reasoning_deltas.push("先想一想。".to_string());
            sink.reasoning_delta("先想一想。");
            if !self.preempt_text.is_empty() {
                output.text.push_str(self.preempt_text);
                sink.text_delta(self.preempt_text);
            }
            self.runtime
                .with_session(&self.scope, |session| {
                    session.enqueue_steer(
                        "req-no-text",
                        vec![DeliveryPart {
                            kind: "text".to_string(),
                            text: Some("STEER-PROBE-NO-TEXT".to_string()),
                            name: None,
                            label: None,
                        }],
                        None,
                        Vec::new(),
                        jsonl::unix_secs_now(),
                    )
                })
                .unwrap();
            // 既有轮询点：翻真即收流（此时 output.text 仍为空）。
            if sink.aborted() {
                return output;
            }
        }
        output.text.push_str("续跑回答");
        sink.text_delta("续跑回答");
        output
    }
}

/// 抢占轮**没有可见正文**（只有思考）：live 的 `steer_consumed.has_text` 必须为 false，
/// 面板不得落 `steer_interrupted` 行——否则 live 会挂标注而快照恢复（只为带正文的抢占轮
/// 落面板行）没有，重载后消失。
#[test]
fn preempted_thinking_only_response_leaves_no_steer_mark() {
    let fx = Fixture::new("preempt-no-text-thinking");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = PreemptWithoutTextClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        prior_tool_round: false,
        preempt_text: "",
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    // 区分度自证：抢占真的发生在流式期间（第 1 轮被收流 + 同轮续跑第 2 轮）。
    assert_eq!(client.rounds, 2, "抢占后必须在同一轮里继续下一次往返");
    let events = seen.lock().unwrap().clone();
    let consumed = events
        .iter()
        .find(|event| event["type"].as_str() == Some("steer_consumed"))
        .expect("抢占后 drain 收件箱并发出消费事件");
    assert_eq!(
        consumed["preempted"],
        serde_json::json!(true),
        "抢占式消费必须带 preempted=true：{consumed}"
    );
    assert_eq!(
        consumed["has_text"],
        serde_json::json!(false),
        "该抢占轮没有可见正文 ⇒ has_text=false（前端据此不挂标注）：{consumed}"
    );
    // 面板：不落 steer_interrupted 行（快照恢复的判据就是这条面板行）。
    let panel = fx.panel();
    assert!(
        !panel
            .iter()
            .any(|message| message.status.as_deref() == Some(turn::PANEL_STATUS_STEER_INTERRUPTED)),
        "只有思考的抢占轮 MUST NOT 落 steer_interrupted 面板行：{panel:?}"
    );
    // 已产出内容不回滚：思考回放项照常进 input。
    assert!(
        fx.input()
            .iter()
            .any(|item| item["type"].as_str() == Some("reasoning")),
        "被抢占轮产出的思考回放项必须留在 input：{:?}",
        fx.input()
    );
}

/// 抢占轮没有正文、但它之前的轮次**已完成工具调用**（同一成交流式消息里挂着已完成工具行）：
/// 标注同样 MUST NOT 出现——恢复路径没有带正文的抢占面板行可标，live 必须一致。
#[test]
fn preempted_response_after_completed_tools_leaves_no_steer_mark() {
    let fx = Fixture::new("preempt-no-text-after-tools");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = PreemptWithoutTextClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        prior_tool_round: true,
        preempt_text: "",
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    // 区分度自证：第 1 轮正文 + 已执行工具行都在面板上（否则「没有标注」是空过）。
    let panel = fx.panel();
    assert!(
        panel.iter().any(|message| {
            message.role == "assistant" && message.text.as_deref() == Some("第一轮正文")
        }),
        "第 1 轮正文必须在面板上：{panel:?}"
    );
    assert!(
        panel.iter().any(|message| {
            message.name.as_deref() == Some("vault_read")
                && message.status.as_deref() == Some("done")
        }),
        "已完成工具行必须在面板上：{panel:?}"
    );
    let events = seen.lock().unwrap().clone();
    let consumed = events
        .iter()
        .find(|event| event["type"].as_str() == Some("steer_consumed"))
        .expect("抢占后 drain 收件箱并发出消费事件");
    assert_eq!(consumed["preempted"], serde_json::json!(true), "{consumed}");
    assert_eq!(
        consumed["has_text"],
        serde_json::json!(false),
        "带已完成工具行、但被抢占响应没有正文 ⇒ has_text=false：{consumed}"
    );
    assert!(
        !panel
            .iter()
            .any(|message| message.status.as_deref() == Some(turn::PANEL_STATUS_STEER_INTERRUPTED)),
        "MUST NOT 在已完成工具行所在的轮次上落 steer_interrupted 标注：{panel:?}"
    );
}

/// 抢占轮只流出了**空白字符**正文（评审 r1 P2-1）：恢复渲染按 trim 丢弃这种正文行，live 的
/// `has_text` 因此也必须是 false——否则会出现「live 标在已完成工具行下、重载后消失」的同一缺陷。
#[test]
fn preempted_whitespace_only_text_is_not_visible_and_gets_no_steer_mark() {
    let fx = Fixture::new("preempt-whitespace-text");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = PreemptWithoutTextClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        requests: Vec::new(),
        prior_tool_round: true,
        preempt_text: "\n\n",
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "写一段长回答".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    // 区分度自证：被抢占轮**确实流出了**两行空白正文（不是走了「只有思考」的分支）。
    let input = fx.input();
    assert!(
        input.iter().any(|item| item_text(item) == "\n\n"),
        "被抢占轮的空白正文必须留在 input（wire 留痕）：{input:?}"
    );
    // 面板：第 1 轮正文 + 已完成工具行都在，但 MUST NOT 出现 steer_interrupted 行。
    let panel = fx.panel();
    assert!(
        panel.iter().any(|message| {
            message.role == "assistant" && message.text.as_deref() == Some("第一轮正文")
        }),
        "第 1 轮正文必须在面板上：{panel:?}"
    );
    assert!(
        !panel
            .iter()
            .any(|message| message.status.as_deref() == Some(turn::PANEL_STATUS_STEER_INTERRUPTED)),
        "只有空白正文的抢占轮 MUST NOT 落 steer_interrupted 面板行：{panel:?}"
    );
    let events = seen.lock().unwrap().clone();
    let consumed = events
        .iter()
        .find(|event| event["type"].as_str() == Some("steer_consumed"))
        .expect("抢占后 drain 收件箱并发出消费事件");
    assert_eq!(consumed["preempted"], serde_json::json!(true), "{consumed}");
    assert_eq!(
        consumed["has_text"],
        serde_json::json!(false),
        "只有空白字符不算可见正文 ⇒ has_text=false：{consumed}"
    );
}

/// 抢占 + 该响应带 tool call 的驱动 client：第 1 轮流式产出首片后入队 steer，在**既有轮询点**
/// 被读到即收流；`calls` 是该响应里已解析出的调用（正常收尾时才会被执行，抢占时不会）。
struct PreemptWithCallsClient {
    runtime: Runtime,
    scope: VaultScope,
    rounds: usize,
    requests: Vec<Vec<serde_json::Value>>,
    calls: Vec<super::llm::ToolCall>,
}

impl super::llm::LlmClient for PreemptWithCallsClient {
    fn complete(
        &mut self,
        request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.rounds += 1;
        self.requests.push(request.input.clone());
        let mut output = super::llm::TurnOutput::default();
        if self.rounds == 1 {
            output.text.push_str("前半段回答");
            sink.text_delta("前半段回答");
            self.runtime
                .with_session(&self.scope, |session| {
                    session.enqueue_steer(
                        "req-paired",
                        vec![DeliveryPart {
                            kind: "text".to_string(),
                            text: Some("STEER-PROBE-PAIRED".to_string()),
                            name: None,
                            label: None,
                        }],
                        None,
                        Vec::new(),
                        jsonl::unix_secs_now(),
                    )
                })
                .unwrap();
            output.calls = self.calls.clone();
            // 既有轮询点：翻真即收流（已产出的分片与已解析的调用都留在返回值里）。
            if sink.aborted() {
                return output;
            }
        }
        output.text.push_str("后半段回答");
        sink.text_delta("后半段回答");
        output
    }
}

// ---------------------------------------------------------------------------
// 7. 停止与 steer 标注争用（change fix-harness-restart-marks-dec08 评审 r1 P2-1）
//
// Alex 裁决乙：被 steer 转向的半截回答 MUST NOT 被后续停止覆写成「已停止」（steer
// requirement 明令）。停止段没有可见正文时，本轮最后一条 assistant 行仍是那条被抢占行——
// 停止没有切断任何可见正文，不落停止标注。恢复路径必须产出同一结果（Rust 测试在
// lazy_restore_tests.rs）。
// ---------------------------------------------------------------------------

fn enqueue_steer_text(runtime: &Runtime, scope: &VaultScope, text: &str) {
    runtime
        .with_session(scope, |session| {
            session.enqueue_steer(
                "req-stop-after-steer",
                vec![DeliveryPart {
                    kind: "text".to_string(),
                    text: Some(text.to_string()),
                    name: None,
                    label: None,
                }],
                None,
                Vec::new(),
                jsonl::unix_secs_now(),
            )
        })
        .unwrap();
}

/// 先 steer 抢占（半截回答标转向）、随后无可见正文的续跑段被停止的 client。
/// `whitespace_preempt = true` 的现场 2：先跑一轮有正文的工具轮，再让只有空白字符的抢占轮
/// 被 steer 收掉（live 不落该空白行）。
struct StopAfterSteerClient {
    runtime: Runtime,
    scope: VaultScope,
    rounds: usize,
    whitespace_preempt: bool,
}

impl super::llm::LlmClient for StopAfterSteerClient {
    fn complete(
        &mut self,
        _request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.rounds += 1;
        let mut output = super::llm::TurnOutput::default();
        if self.whitespace_preempt {
            match self.rounds {
                1 => {
                    output.text.push_str("LIVE-BEFORE-WS");
                    sink.text_delta("LIVE-BEFORE-WS");
                    output.calls.push(super::llm::ToolCall {
                        call_id: "c1".to_string(),
                        name: "vault_read".to_string(),
                        arguments: r#"{"path":"a.md"}"#.to_string(),
                    });
                    return output;
                }
                2 => {
                    output.text.push_str("  ");
                    sink.text_delta("  ");
                    enqueue_steer_text(&self.runtime, &self.scope, "LIVE-WS-STEER");
                    if sink.aborted() {
                        return output;
                    }
                }
                _ => {}
            }
        } else if self.rounds == 1 {
            output.text.push_str("LIVE-PARTIAL-VISIBLE");
            sink.text_delta("LIVE-PARTIAL-VISIBLE");
            enqueue_steer_text(&self.runtime, &self.scope, "LIVE-STEER");
            if sink.aborted() {
                return output;
            }
        }
        // 续跑段：请求停止并返回空 output（中断落在没有可见正文的段）。
        self.runtime.request_abort(&self.scope).unwrap();
        output
    }
}

/// 现场 1：被抢占行已标「已按你的消息转向」；随后的停止段无可见正文 ⇒ 停止 MUST NOT 覆写。
#[test]
fn stop_without_visible_text_does_not_overwrite_steer_mark() {
    let fx = Fixture::new("stop-after-steer");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let seen = sink.0.clone();
    let mut client = StopAfterSteerClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        whitespace_preempt: false,
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "先 steer 再停止".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    assert_eq!(client.rounds, 2, "抢占后同一轮继续到被停止的续跑段");
    let events = seen.lock().unwrap().clone();
    assert!(
        has_event(&events, "aborted"),
        "停止本身照常收口：{events:?}"
    );
    let panel = fx.panel();
    let partial = panel
        .iter()
        .find(|message| message.text.as_deref() == Some("LIVE-PARTIAL-VISIBLE"))
        .expect("被抢占的半截回答必须在面板上");
    assert_eq!(
        partial.status.as_deref(),
        Some(turn::PANEL_STATUS_STEER_INTERRUPTED),
        "已被转向的行 MUST NOT 被停止覆写成「已停止」：{panel:?}"
    );
    assert!(
        !panel
            .iter()
            .any(|message| message.status.as_deref() == Some("stopped")),
        "本次停止没有切断可见正文 ⇒ 不出现停止标注：{panel:?}"
    );
}

/// 现场 2（空白抢占）：live 不为只有空白字符的抢占落面板行，停止标注落在本轮最后一条
/// **可见** assistant 行上，MUST NOT 落在空白行（恢复面必须跳过不渲染的行）。
#[test]
fn stop_after_whitespace_steer_marks_last_visible_row() {
    let fx = Fixture::new("stop-after-whitespace-steer");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let mut client = StopAfterSteerClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        whitespace_preempt: true,
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "空白抢占后停止".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    assert_eq!(client.rounds, 3, "工具轮 → 空白抢占轮 → 被停止的续跑段");
    let panel = fx.panel();
    let assistant: Vec<(Option<String>, Option<String>)> = panel
        .iter()
        .filter(|message| message.role == "assistant")
        .map(|message| (message.text.clone(), message.status.clone()))
        .collect();
    assert_eq!(
        assistant,
        vec![(
            Some("LIVE-BEFORE-WS".to_string()),
            Some("stopped".to_string())
        )],
        "停止标注必须落在本轮最后一条可见 assistant 行、空白行不落面板：{panel:?}"
    );
    assert!(
        !panel
            .iter()
            .any(|message| message.text.as_deref() == Some("  ")),
        "只有空白字符的抢占不落面板行：{panel:?}"
    );
}

// ---------------------------------------------------------------------------
// 8. 空白工具轮与停止回落（change fix-harness-restart-marks-dec08 评审 r2 P2-3）
//
// 普通工具轮也会落只有空白字符的 assistant 行（正文非空即落行，不 trim）；这类行前端不渲染，
// MUST NOT 承接「已停止」。live 与恢复都只认 `has_visible_text` 为真的行；若本轮没有任何
// 可见正文被切断，则不落停止标注（恰好零条）。
// ---------------------------------------------------------------------------

/// 两轮工具轮 + 停止的 client：第 1/2 轮正文与调用由字段给定，第 3 轮请求停止。
struct WhitespaceToolStopClient {
    runtime: Runtime,
    scope: VaultScope,
    rounds: usize,
    first_text: &'static str,
    stop_text: &'static str,
}

impl super::llm::LlmClient for WhitespaceToolStopClient {
    fn complete(
        &mut self,
        _request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.rounds += 1;
        let mut output = super::llm::TurnOutput::default();
        match self.rounds {
            1 => {
                output.text.push_str(self.first_text);
                sink.text_delta(self.first_text);
                output.calls.push(super::llm::ToolCall {
                    call_id: "c1".to_string(),
                    name: "vault_read".to_string(),
                    arguments: r#"{"path":"a.md"}"#.to_string(),
                });
            }
            2 => {
                output.text.push_str("\n\n");
                sink.text_delta("\n\n");
                output.calls.push(super::llm::ToolCall {
                    call_id: "c2".to_string(),
                    name: "vault_read".to_string(),
                    arguments: r#"{"path":"a.md"}"#.to_string(),
                });
            }
            _ => {
                output.text.push_str(self.stop_text);
                if !self.stop_text.is_empty() {
                    sink.text_delta(self.stop_text);
                }
                self.runtime.request_abort(&self.scope).unwrap();
            }
        }
        output
    }
}

/// 评审 r2 P2-3 探针现场（live）：R1 可见正文 + tool、R2 只有空白字符 + tool、R3 无正文被停止。
/// 停止标注必须落在 R1（最后一条可见行），空白行 MUST NOT 承接标注，且整轮恰好一条「已停止」。
#[test]
fn live_stop_skips_whitespace_only_tool_round_rows() {
    let fx = Fixture::new("r2-live-whitespace-tool");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let mut client = WhitespaceToolStopClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        first_text: "R2-LIVE-A",
        stop_text: "",
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "R2 空白工具轮后停止".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    assert_eq!(client.rounds, 3, "两轮工具轮 + 停止段");
    let panel = fx.panel();
    let assistant: Vec<(String, Option<String>)> = panel
        .iter()
        .filter(|message| message.role == "assistant")
        .map(|message| {
            (
                message.text.clone().unwrap_or_default(),
                message.status.clone(),
            )
        })
        .collect();
    assert_eq!(
        assistant,
        vec![
            ("R2-LIVE-A".to_string(), Some("stopped".to_string())),
            ("\n\n".to_string(), None),
        ],
        "停止标注必须落在最后一条可见行，空白行不承接：{assistant:?}"
    );
    assert_eq!(
        panel
            .iter()
            .filter(|message| message.status.as_deref() == Some("stopped"))
            .count(),
        1,
        "一轮恰好一条「已停止」：{panel:?}"
    );
}

/// 本轮完全没有可见正文（两轮都是空白工具轮、停止段也只有空白字符）：不落任何停止标注。
#[test]
fn live_whitespace_only_stop_turn_has_no_stop_mark() {
    let fx = Fixture::new("r2-live-whitespace-stop");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let mut client = WhitespaceToolStopClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
        first_text: "\n\n",
        stop_text: "\n\n",
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "R2 全空白轮停止".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let panel = fx.panel();
    let assistant: Vec<(String, Option<String>)> = panel
        .iter()
        .filter(|message| message.role == "assistant")
        .map(|message| {
            (
                message.text.clone().unwrap_or_default(),
                message.status.clone(),
            )
        })
        .collect();
    assert!(
        assistant.iter().all(|(_, status)| status.is_none()),
        "没有可见正文被切断 ⇒ 全部 assistant 行都不带标注：{assistant:?}"
    );
    assert!(
        panel
            .iter()
            .all(|message| message.status.as_deref() != Some("stopped")),
        "MUST NOT 落「已停止」：{panel:?}"
    );
}

/// 评审 r3 P2-4 探针现场（live）：R1 有可见正文「R3-LIVE-A」并调用工具，R2 只有空白字符
/// 就被停止 ⇒ 按「该响应无正文」回落到最后一条可见行（R1），空白段不落行。
struct VisibleThenWhitespaceStopClient {
    runtime: Runtime,
    scope: VaultScope,
    rounds: usize,
}

impl super::llm::LlmClient for VisibleThenWhitespaceStopClient {
    fn complete(
        &mut self,
        _request: &super::llm::Request,
        sink: &dyn StreamSink,
    ) -> super::llm::TurnOutput {
        self.rounds += 1;
        let mut output = super::llm::TurnOutput::default();
        match self.rounds {
            1 => {
                output.text.push_str("R3-LIVE-A");
                sink.text_delta("R3-LIVE-A");
                output.calls.push(super::llm::ToolCall {
                    call_id: "c1".to_string(),
                    name: "vault_read".to_string(),
                    arguments: r#"{"path":"a.md"}"#.to_string(),
                });
            }
            _ => {
                output.text.push_str("  ");
                sink.text_delta("  ");
                self.runtime.request_abort(&self.scope).unwrap();
            }
        }
        output
    }
}

/// 评审 r3 P2-4（live）：被停止段本身只有空白字符、本轮前面有可见正文 ⇒ 按无正文回落，
/// 标在最后一条可见行上（不是零条）。
#[test]
fn live_whitespace_stop_segment_falls_back_to_visible_row() {
    let fx = Fixture::new("r3-live-whitespace-stop-segment");
    fx.runtime.acquire_turn(&fx.scope, &fx.config).unwrap();
    let sink = Collect::default();
    let mut client = VisibleThenWhitespaceStopClient {
        runtime: fx.runtime.clone(),
        scope: fx.scope.clone(),
        rounds: 0,
    };
    turn::run_turn_for(
        &sink,
        &fx.runtime,
        &fx.scope,
        &fx.config,
        "可见行后空白停止段".to_string(),
        None,
        &mut client,
    );
    fx.runtime.release_turn(&fx.scope);

    let panel = fx.panel();
    let assistant: Vec<(String, Option<String>)> = panel
        .iter()
        .filter(|message| message.role == "assistant")
        .map(|message| {
            (
                message.text.clone().unwrap_or_default(),
                message.status.clone(),
            )
        })
        .collect();
    assert_eq!(
        assistant,
        vec![("R3-LIVE-A".to_string(), Some("stopped".to_string()))],
        "空白停止段按无正文回落，标在最后一条可见行：{assistant:?}"
    );
    assert_eq!(
        panel
            .iter()
            .filter(|message| message.status.as_deref() == Some("stopped"))
            .count(),
        1,
        "恰好一条「已停止」：{panel:?}"
    );
}
