//! 审查模型的接线（change replace-permission-modes-with-review-tiers-dec12 tasks 4.4 / 4.5 / 5.2）：把
//! [`super::review`] 的独立模块接到会话、配置与运行上下文上。本文件只做「取输入 / 发调用 / 写留痕」，
//! 判定语义（什么时候审、审完怎么办）在 [`super::turn`] 的 `review_execute`。
//!
//! - **用户消息来源**（[`user_messages_of_session`]）：交互会话取 input 里带交互来源标记的用户项
//!   （[`super::review::user_messages_from_history`]）；会话被**压缩**后（input 里只剩摘要）与**无人值守**
//!   运行（cron 的 prompt 不带交互来源标记）改取会话面板的 `user` 行。助手文字、思考与工具输出没有进入口。
//! - **子运行**：用父会话的用户消息（子运行自己的 prompt 是父模型写的，不是用户授权）。
//! - **调用**（[`call_review`]）：独立 client（`llm::review_client`，无工具、低推理档、30 秒超时）；mock 走 fixture 的
//!   `reviews` 队列，游标在**会话**上（子运行用父会话的游标）。
//! - **留痕**（[`record_payload`]）：会话 JSONL 的 `review` 记录写决定、理由、耗时、provider 与模型，**不写审查输入全文**。

use std::time::Instant;

use serde_json::{json, Value};

use crate::config::HarnessConfig;
use crate::policy::{Policy, SandboxMode, Tier};

use super::review::{
    self, PendingAction, ReviewEnvironment, ReviewGuidance, ReviewInput, ReviewOutcome,
    ReviewSandbox, ReviewTier, UserMessage,
};
use super::session::{PanelReview, Session};
use super::{llm, Runtime, VaultScope};

/// 测试专用：记下每次发给审查模型的请求（系统提示 + 载荷全文），供「审查输入不含助手文字 / 工具输出」类断言读取。
/// 全局表（子运行在别的线程里发审查），用例用自己的唯一标记串过滤。
#[cfg(test)]
pub(crate) static CAPTURED_REQUESTS: std::sync::Mutex<Vec<String>> =
    std::sync::Mutex::new(Vec::new());

/// 测试专用：审查调用返回之前按 vault id 触发的钩子（让「审查放行之后、执行之前用户按了停止」这个窗口可确定地复现）。
#[cfg(test)]
pub(crate) static AFTER_REVIEW_HOOKS: std::sync::Mutex<Vec<ReviewHook>> =
    std::sync::Mutex::new(Vec::new());

/// （vault id，钩子）。
#[cfg(test)]
pub(crate) type ReviewHook = (String, Box<dyn Fn() + Send>);

/// 一次审查调用的结果与读数。
#[derive(Debug, Clone)]
pub struct ReviewRun {
    pub outcome: ReviewOutcome,
    pub provider: String,
    pub model: String,
    pub duration_ms: u64,
}

/// 工具卡上的审查结论（事件 `done.review` 与面板消息 `review` 同源）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewNote {
    pub allowed: bool,
    pub rationale: String,
}

impl ReviewNote {
    pub fn panel(&self) -> PanelReview {
        PanelReview {
            decision: if self.allowed { "allow" } else { "deny" }.to_string(),
            rationale: self.rationale.clone(),
        }
    }

    pub fn event_value(&self) -> Value {
        json!({
            "decision": if self.allowed { "allow" } else { "deny" },
            "rationale": self.rationale,
        })
    }
}

/// 会话里「用户亲手写的消息」（见模块头的来源规则）。
pub fn user_messages_of_session(session: &Session) -> Vec<UserMessage> {
    let compacted = session.panel().iter().any(|row| row.role == "compact");
    let from_input = review::user_messages_from_history(session.input());
    if !compacted && !from_input.is_empty() {
        return from_input;
    }
    session
        .panel()
        .iter()
        .filter_map(|row| {
            UserMessage::from_panel_row(
                &row.role,
                row.user_authored,
                row.text.as_deref().unwrap_or_default(),
            )
        })
        .collect()
}

/// 当前 vault 的环境说明（沙箱边界摘要 + 档位 + 审查指引）。策略读不出时 `None`（调用方按审查出错处理）。
pub fn environment_of(root: &std::path::Path) -> Option<ReviewEnvironment> {
    let policy = Policy::load(root).ok()?;
    let guidance = policy.review_guidance();
    Some(ReviewEnvironment::new(
        match policy.sandbox_mode() {
            SandboxMode::Strict => ReviewSandbox::Strict,
            SandboxMode::Permissive => ReviewSandbox::Permissive,
            SandboxMode::Off => ReviewSandbox::Off,
        },
        match policy.tier() {
            Tier::Review => ReviewTier::Review,
            Tier::Ask => ReviewTier::Ask,
            Tier::Full => ReviewTier::Full,
        },
        ReviewGuidance {
            allow: guidance.allow,
            block: guidance.block,
        },
    ))
}

/// vault 名称（审查输入里的「当前 vault」）：根目录的末段。
pub fn vault_name_of(root: &std::path::Path) -> String {
    root.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "vault".to_string())
}

/// 待审动作（完整参数原文）。
pub fn pending_action(
    tool: &str,
    arguments_json: &str,
    root: &std::path::Path,
    rule: Option<&str>,
) -> PendingAction {
    PendingAction::from_tool_call(
        tool,
        arguments_json,
        &root.display().to_string(),
        &vault_name_of(root),
        rule,
    )
}

/// 在独立线程里发起审查调用，调用方用 [`wait_review`] 等结果并同时盯着「本轮是否已停止」（评审 review-c-r1 P2-3：
/// 审查调用最长 30 秒，期间用户按「停止」必须能打断等待）。线程在 HTTP 超时内自行结束；接收端被丢弃后它的结果被丢掉。
pub fn spawn_review(
    runtime: Runtime,
    scope: VaultScope,
    config: HarnessConfig,
    input: ReviewInput,
) -> std::sync::mpsc::Receiver<ReviewRun> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("lumir-harness-review".into())
        .spawn(move || {
            let run = call_review(&runtime, &scope, &config, &input);
            #[cfg(test)]
            for (vault_id, hook) in AFTER_REVIEW_HOOKS
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .iter()
            {
                if *vault_id == scope.vault_id {
                    hook();
                }
            }
            let _ = tx.send(run);
        })
        .ok();
    rx
}

/// 等审查结果；`aborted()` 为真（用户停止 / 子运行被停止）⇒ 返回 `None`，调用方按「未执行」回送。
/// 线程没起来 / 意外断开也是 `None`（调用方按审查出错之外的「未执行」处理，不放行）。
pub fn wait_review(
    rx: &std::sync::mpsc::Receiver<ReviewRun>,
    aborted: &dyn Fn() -> bool,
) -> Option<ReviewRun> {
    loop {
        match rx.recv_timeout(std::time::Duration::from_millis(50)) {
            Ok(run) => return Some(run),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                if aborted() {
                    return None;
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => return None,
        }
    }
}

/// 发起一次审查调用（锁外 HTTP；会话锁只在取 / 推进 mock 游标时短暂持有）。client 装配失败按审查出错。
pub fn call_review(
    runtime: &Runtime,
    scope: &VaultScope,
    config: &HarnessConfig,
    input: &ReviewInput,
) -> ReviewRun {
    #[cfg(test)]
    CAPTURED_REQUESTS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .push(format!(
            "{}\n=====\n{}",
            input.system_prompt(),
            input.user_payload()
        ));
    let target = config.review_target(&config.provider);
    let started = Instant::now();
    let mock_start = runtime
        .with_session(scope, |session| session.review_cursor())
        .unwrap_or(0);
    let (outcome, consumed, script_len) =
        match llm::review_client(config, &target, &scope.vault_id, mock_start) {
            Ok(mut client) => {
                let outcome = review::review(client.as_mut(), input);
                (outcome, client.mock_consumed(), client.mock_script_len())
            }
            Err(error) => {
                eprintln!("lumir: 审查 client 装配失败：{}", error.message);
                (
                    ReviewOutcome::Error {
                        failure: review::ReviewFailure::CallFailed,
                    },
                    0,
                    None,
                )
            }
        };
    if let Some(len) = script_len {
        let next = mock_start.saturating_add(consumed);
        if next <= len {
            let _ = runtime.with_session(scope, |session| session.set_review_cursor(next));
        }
    }
    let elapsed = started.elapsed();
    // 调用失败按耗时细分出超时（change harden-review-output-dec21）。
    let outcome = match outcome {
        ReviewOutcome::Error { failure } => ReviewOutcome::Error {
            failure: failure.with_elapsed(elapsed, llm::REVIEW_TIMEOUT),
        },
        verdict => verdict,
    };
    ReviewRun {
        outcome,
        provider: target.provider.clone(),
        model: target.model.clone(),
        duration_ms: elapsed.as_millis().min(u128::from(u64::MAX)) as u64,
    }
}

/// 会话 JSONL 的审查留痕（design §5）：决定、理由、耗时、所用模型；不含审查输入。
pub fn record_payload(
    call_id: &str,
    tool: &str,
    run: &ReviewRun,
    extra_error: Option<&str>,
) -> Value {
    let mut payload = json!({
        "kind": "review",
        "call_id": call_id,
        "tool": tool,
        "duration_ms": run.duration_ms,
        "provider": run.provider,
        "model": run.model,
    });
    match (&run.outcome, extra_error) {
        (ReviewOutcome::Verdict(verdict), _) => {
            payload["decision"] = json!(match verdict.decision {
                review::Decision::Allow => "allow",
                review::Decision::Deny => "deny",
            });
            payload["rationale"] = json!(verdict.rationale);
        }
        (ReviewOutcome::Error { failure }, _) => {
            payload["decision"] = json!("error");
            payload["code"] = json!(failure.code());
            // 失败类别（change harden-review-output-dec21）：只记类别，不记审查模型原文。
            payload["failure"] = json!(failure.as_str());
        }
    }
    if let Some(code) = extra_error {
        payload["decision"] = json!("error");
        payload["code"] = json!(code);
    }
    payload
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::review::{ReviewFailure, VerdictParseError};

    /// change harden-review-output-dec21：出错记录写稳定的失败类别与原错误码，不含模型原文字段。
    #[test]
    fn error_record_carries_failure_class_without_model_text() {
        let run = ReviewRun {
            outcome: ReviewOutcome::Error {
                failure: ReviewFailure::Output(VerdictParseError::NotAJsonObject),
            },
            provider: "deepseek".into(),
            model: "deepseek-flash".into(),
            duration_ms: 2891,
        };
        let payload = record_payload("c1", "vault_delete", &run, None);
        assert_eq!(payload["decision"], "error");
        assert_eq!(payload["code"], review::CODE_INVALID);
        assert_eq!(payload["failure"], "not_json_object");
        let keys: Vec<&String> = payload.as_object().unwrap().keys().collect();
        assert_eq!(
            keys,
            [
                "call_id",
                "code",
                "decision",
                "duration_ms",
                "failure",
                "kind",
                "model",
                "provider",
                "tool"
            ]
        );
    }
}
