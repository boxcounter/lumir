//! anthropic_messages 方言的 turn 级集成测试（change add-harness-anthropic-messages-dec08 tasks 4 / 6）：
//! 脚本化 client（无网络）驱动真实的 `turn::run_turn_for`，证明①思考块载荷（signature）经入队 /
//! 留存 / 下一轮请求原样往返；②`llm_response` 记 stop_reason；③前缀校验兜底诊断把「思考下限」写回
//! 会话并在后续每次请求前写给 client。环境隔离同 harness_async_lifecycle.rs。

use lumir_lib::config::{self, HarnessConfig};
use lumir_lib::fs_io::IgnorePolicy;
use lumir_lib::harness::events::{self, EventSink, StreamSink};
use lumir_lib::harness::llm::{LlmClient, Request, TurnOutput, Usage, WireDiagnostic};
use lumir_lib::harness::{turn, Runtime, VaultScope};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

static ENV_LOCK: Mutex<()> = Mutex::new(());

struct Fixture {
    root: PathBuf,
    previous: Vec<(&'static str, Option<std::ffi::OsString>)>,
    _guard: std::sync::MutexGuard<'static, ()>,
}

impl Fixture {
    fn new(name: &str) -> Self {
        let guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let root = std::env::temp_dir().join(format!(
            "lumir-anthropic-turn-{}-{}",
            name,
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("xdg")).unwrap();
        std::fs::create_dir_all(root.join("home")).unwrap();
        std::fs::create_dir_all(root.join("v")).unwrap();
        let keys = ["XDG_CONFIG_HOME", "HOME", "SHELL"];
        let previous = keys.iter().map(|k| (*k, std::env::var_os(k))).collect();
        std::env::set_var("XDG_CONFIG_HOME", root.join("xdg"));
        std::env::set_var("HOME", root.join("home"));
        std::env::set_var("SHELL", root.join("no-login-shell"));
        Self {
            root,
            previous,
            _guard: guard,
        }
    }

    fn scope(&self) -> VaultScope {
        VaultScope {
            root: self.root.join("v"),
            policy: IgnorePolicy::load(
                &self.root.join("v"),
                &[".gitignore".to_string()],
                &config::VaultConfig::default().ignore,
            ),
            vault_id: "vault-test-anthropic".to_string(),
            session: None,
        }
    }

    fn session_text(&self) -> String {
        let dir = self
            .root
            .join("xdg/lumir/harness/sessions/vault-test-anthropic");
        let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
            .map(|d| d.map(|e| e.unwrap().path()).collect())
            .unwrap_or_default();
        files.sort();
        files
            .iter()
            .map(|p| std::fs::read_to_string(p).unwrap())
            .collect::<Vec<_>>()
            .join("\n")
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        for (key, value) in &self.previous {
            match value {
                Some(v) => std::env::set_var(key, v),
                None => std::env::remove_var(key),
            }
        }
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

#[derive(Clone, Default)]
struct Collect(Arc<Mutex<Vec<Value>>>);

impl EventSink for Collect {
    fn emit(&self, payload: Value) {
        self.0.lock().unwrap().push(payload);
    }
}

/// 脚本化 client：每次往返吐一个固定输出，并记录收到的 input 与思考下限。
struct Scripted {
    outputs: std::collections::VecDeque<(TurnOutput, Vec<WireDiagnostic>)>,
    inputs: Vec<Vec<Value>>,
    floors: Vec<usize>,
    pending_diag: Vec<WireDiagnostic>,
}

impl LlmClient for Scripted {
    fn complete(&mut self, request: &Request, _sink: &dyn StreamSink) -> TurnOutput {
        self.inputs.push(request.input.clone());
        let (output, diagnostics) = self.outputs.pop_front().expect("脚本弹尽");
        self.pending_diag = diagnostics;
        output
    }

    fn take_wire_diagnostics(&mut self) -> Vec<WireDiagnostic> {
        std::mem::take(&mut self.pending_diag)
    }

    fn set_thinking_floor(&mut self, floor: usize) {
        self.floors.push(floor);
    }
}

fn reasoning_item() -> Value {
    json!({
        "type": "reasoning",
        "summary": [{"type": "summary_text", "text": "先想一想"}],
        "anthropic": {"blocks": [
            {"type": "thinking", "thinking": "先想一想", "signature": "SIG-TURN-0001==", "at": 0},
            {"type": "redacted_thinking", "data": "RED-TURN-0002==", "at": 1}
        ]}
    })
}

fn answer(text: &str) -> TurnOutput {
    TurnOutput {
        text: text.to_string(),
        reasoning: Some(reasoning_item()),
        stop_reason: Some("end_turn".to_string()),
        usage: Some(Usage {
            input_tokens: 1050,
            cached_tokens: 900,
            output_tokens: 40,
            cache_write_tokens: 50,
        }),
        ..Default::default()
    }
}

fn drive(fx: &Fixture, runtime: &Runtime, client: &mut Scripted, message: &str) -> Collect {
    let scope = fx.scope();
    let config: HarnessConfig = config::test_mock(None);
    runtime.acquire_turn(&scope, &config).unwrap();
    let sink = Collect::default();
    let scoped = events::ScopedSink::new(&sink, scope.key(), 0);
    turn::run_turn_for(
        &scoped,
        runtime,
        &scope,
        &config,
        message.to_string(),
        None,
        client,
    );
    runtime.release_turn(&scope);
    sink
}

#[test]
fn reasoning_payload_round_trips_through_session_and_records_stop_reason() {
    let fx = Fixture::new("roundtrip");
    let runtime = Runtime::isolated();
    let mut client = Scripted {
        outputs: vec![(answer("第一轮"), vec![]), (answer("第二轮"), vec![])].into(),
        inputs: vec![],
        floors: vec![],
        pending_diag: vec![],
    };
    drive(&fx, &runtime, &mut client, "问题一");
    drive(&fx, &runtime, &mut client, "问题二");
    // 第二轮请求的 input 里：第一轮的 reasoning 项带着逐字节相同的 anthropic 载荷（白名单放行）。
    let replayed = client.inputs[1]
        .iter()
        .find(|item| item["type"] == "reasoning")
        .expect("第二轮请求应带第一轮的 reasoning 项");
    assert_eq!(replayed["anthropic"], reasoning_item()["anthropic"]);
    assert!(replayed.get("id").is_none());
    let text = fx.session_text();
    assert!(
        text.contains("SIG-TURN-0001=="),
        "llm_response.reasoning 原样留存 signature"
    );
    assert!(
        text.contains("\"stop_reason\":\"end_turn\""),
        "llm_response 记 stop_reason"
    );
    // 每次请求前都把会话的思考下限写给 client（缺省 0）。
    assert_eq!(client.floors, vec![0, 0]);
}

#[test]
fn prefix_mismatch_diagnostic_raises_session_floor_for_following_requests() {
    let fx = Fixture::new("floor");
    let runtime = Runtime::isolated();
    let mismatch = WireDiagnostic {
        code: "thinking_prefix_mismatch_dropped",
        call_id: String::new(),
        message: "synthetic".to_string(),
    };
    let mut client = Scripted {
        outputs: vec![(answer("甲"), vec![mismatch]), (answer("乙"), vec![])].into(),
        inputs: vec![],
        floors: vec![],
        pending_diag: vec![],
    };
    drive(&fx, &runtime, &mut client, "问题一");
    let scope = fx.scope();
    let floor = runtime
        .with_session(&scope, |s| s.thinking_floor())
        .unwrap();
    assert_eq!(
        floor,
        client.inputs[0].len(),
        "下限 = 触发兜底那次请求的 input 长度"
    );
    assert!(floor > 0);
    drive(&fx, &runtime, &mut client, "问题二");
    assert_eq!(client.floors, vec![0, floor], "后续请求前把下限写给 client");
    assert!(
        fx.session_text()
            .contains("thinking_prefix_mismatch_dropped"),
        "诊断落 sidecar"
    );
}

/// 评审 r1 P2-1：前缀校验兜底把「思考下限」抬高之后，会话压缩（`replace_input` 整体替换历史）必须把它
/// 清零——压缩后新历史的下标与旧下限无关，不清零则压缩后工具回合里的思考块被静默丢弃。
#[test]
fn compaction_resets_thinking_floor_so_new_history_keeps_its_thinking_blocks() {
    use lumir_lib::harness::anthropic::anthropic_messages;
    let fx = Fixture::new("compaction-floor");
    let runtime = Runtime::isolated();
    let mismatch = WireDiagnostic {
        code: "thinking_prefix_mismatch_dropped",
        call_id: String::new(),
        message: "synthetic".to_string(),
    };
    let mut client = Scripted {
        outputs: vec![(answer("甲"), vec![]), (answer("乙"), vec![mismatch])].into(),
        inputs: vec![],
        floors: vec![],
        pending_diag: vec![],
    };
    drive(&fx, &runtime, &mut client, "问题一");
    drive(&fx, &runtime, &mut client, "问题二");
    let scope = fx.scope();
    let floor = runtime
        .with_session(&scope, |s| s.thinking_floor())
        .unwrap();
    assert!(
        floor >= 4,
        "前提：第二轮兜底把下限抬到该次请求的 input 长度（>= 4）：{floor}"
    );
    // 压缩：同一个 Session 实例原地换成摘要 + 一轮新的工具回合（reasoning 项的下标 < 旧下限）。
    let compacted = vec![
        json!({"role": "user", "content": [{"type": "input_text", "text": "摘要"}]}),
        reasoning_item(),
        json!({"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "继续"}]}),
        json!({"role": "user", "content": [{"type": "input_text", "text": "好"}]}),
    ];
    assert!(1 < floor, "前提：新 reasoning 项（下标 1）落在旧下限之内");
    runtime
        .with_session(&scope, |s| s.replace_input(compacted.clone()))
        .unwrap();
    assert_eq!(
        runtime
            .with_session(&scope, |s| s.thinking_floor())
            .unwrap(),
        0,
        "压缩清零下限"
    );
    // 清零后，压缩后新历史里的思考块照常进发送体。
    let floor_now = runtime
        .with_session(&scope, |s| s.thinking_floor())
        .unwrap();
    let (messages, _) = anthropic_messages(&compacted, floor_now).unwrap();
    let serialized = serde_json::to_string(&messages).unwrap();
    assert!(
        serialized.contains("SIG-TURN-0001=="),
        "压缩后思考块仍回放：{serialized}"
    );
    assert!(serialized.contains("RED-TURN-0002=="));
    // 对照：若沿用旧下限，同一段新历史会丢掉思考块（这正是缺陷的现象）。
    let (stale, _) = anthropic_messages(&compacted, floor).unwrap();
    assert!(!serde_json::to_string(&stale)
        .unwrap()
        .contains("SIG-TURN-0001=="));
}

/// 评审 r2 P2-2：缓存拒绝错误经真实 turn 路径上屏时，error 事件带 params {provider, detail}（前端 D1144
/// 的占位）；不带 params 的错误（如超限）事件形态不变。
#[test]
fn cache_rejection_error_event_carries_params_through_the_turn() {
    use lumir_lib::harness::llm::{FailureKind, TurnError};
    let fx = Fixture::new("event-params");
    let runtime = Runtime::isolated();
    let rejected = TurnError::new("harness_cache_control_rejected", "完整人话", false)
        .with_kind(FailureKind::HttpNon2xx(400))
        .with_params([
            ("provider", "stub".to_string()),
            (
                "detail",
                "cache_control: Extra inputs are not permitted".to_string(),
            ),
        ]);
    let mut client = Scripted {
        outputs: vec![(
            TurnOutput {
                error: Some(rejected),
                ..Default::default()
            },
            vec![],
        )]
        .into(),
        inputs: vec![],
        floors: vec![],
        pending_diag: vec![],
    };
    let sink = drive(&fx, &runtime, &mut client, "问题");
    let events = sink.0.lock().unwrap().clone();
    let error = events
        .iter()
        .find(|e| e["type"] == "error")
        .expect("应有 error 事件");
    assert_eq!(error["code"], "harness_cache_control_rejected");
    assert_eq!(error["params"]["provider"], "stub");
    assert_eq!(
        error["params"]["detail"],
        "cache_control: Extra inputs are not permitted"
    );
    // 对照：同一路径上不带 params 的错误，事件里没有 params 键。
    let plain =
        TurnError::new("harness_network_failed", "断", false).with_kind(FailureKind::NetworkSend);
    let mut client = Scripted {
        outputs: vec![(
            TurnOutput {
                error: Some(plain),
                ..Default::default()
            },
            vec![],
        )]
        .into(),
        inputs: vec![],
        floors: vec![],
        pending_diag: vec![],
    };
    let sink = drive(&fx, &runtime, &mut client, "再来一轮");
    let events = sink.0.lock().unwrap().clone();
    let error = events
        .iter()
        .rev()
        .find(|e| e["type"] == "error")
        .expect("应有 error 事件");
    assert!(error.get("params").is_none(), "{error}");
}
