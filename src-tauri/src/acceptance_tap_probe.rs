//! 验收专用「模拟 tap」探针（change add-acceptance-tap-probe-dec23）。
//!
//! **只在 `--features acceptance-tap-probe` 的验收构建里编译**（唯一打开点：
//! `scripts/acceptance/build-bundle.mjs`）。生产构建里没有本模块：没有触发文件监听、没有回执写入、
//! 也没有任何把「模拟响应」送进平台层的入口——`notify::report_response` 的调用点仍然只有 macOS
//! delegate 与非 macOS 的逐条等待线程两处。
//!
//! ## 它做什么
//!
//! 套件把一条触发 JSON 写进隔离配置目录（`<config_dir>/acceptance-tap-probe.json`），本模块的守护
//! 线程读到后，按**与真实 tap 完全相同的入队路径**把响应交给平台层：
//!
//! ```text
//! cron::normalize_action(系统动作标识) → notify::report_response(request_id, action)
//! ```
//!
//! 之后是同一条链路：平台层缓冲 → 唤醒 `lumir-cron` → `drain_platform_responses` →
//! `handle_click_request` → `accept_click` → `handle_click`。**MUST NOT** 直接调 `handle_click`：
//! 绕过链路就等于不验链路。注入的 request id 记在进程内表里，`lib.rs` 的点击处置据此在
//! `cron_click` 诊断里标 `simulated=true`（生产构建没有这张表，也没有那个字段）。
//!
//! ## 它不覆盖什么
//!
//! OS 级的「用户在通知中心点这条通知 → usernoted 把响应投给本进程 / 按 bundle id 拉起进程」这一小段
//! 仍然只有真实点击能覆盖：macOS 27.3 上套件无法自动点通知中心里的条目（README「已知边界」）。
//! 跨进程段落的做法是套件自己重新拉起应用，再向**新进程**注入模拟 tap——新进程的进程内上下文表是空的，
//! 因此来源由链路自己判成 `relaunch`（台账），探针不伪造来源。
//!
//! ## 触发与回执协议
//!
//! 触发文件（套件原子写入：先写 `.tmp` 再 rename，避免探针读到半截 JSON）：
//!
//! ```json
//! { "id": "<本次注入的唯一 id>", "request_id": "lumir-cron-<task>-<kind>-<millis>",
//!   "action": "com.apple.UNNotificationDefaultActionIdentifier", "expect_source": "relaunch" }
//! ```
//!
//! - `action` 可省，缺省 = 系统默认动作标识（点通知本体）。它按**原始系统标识**交给
//!   `cron::normalize_action`，归一化这一步因此也在链路里。
//! - `expect_source` 只是套件写给回执的期望值，**探针不据此改判来源**：来源由
//!   `accept_click` / `resolve_context` 按进程内表或台账决定。
//!
//! 回执文件 `acceptance-tap-probe.receipt.json`（原子写）：`{ id, ok, request_id, action,
//! expect_source, injected_at_ms, error }`。触发文件先删后注入——同一条触发只消费一次。
//! 套件等不到回执即判 INVALID（探针缺席 = 验收构建没带本 feature）。

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};

/// 触发文件名（相对配置目录）。套件侧同名常量见 `scripts/acceptance/lib/execute.mjs`。
pub const TRIGGER_FILE_NAME: &str = "acceptance-tap-probe.json";
/// 回执文件名（相对配置目录）。
pub const RECEIPT_FILE_NAME: &str = "acceptance-tap-probe.receipt.json";
/// 轮询间隔：套件写完触发文件后最多等这么久；200ms 对「一次注入」足够，且不构成忙等。
const POLL_INTERVAL: Duration = Duration::from_millis(200);
/// 记下的模拟 request id 上限（有界，超出丢最旧）：与平台层缓冲同族的「不无界增长」纪律。
const SIMULATED_LIMIT: usize = 64;

/// 触发文件形状（窄结构体，不走宽松反序列化）。
#[derive(Debug, Deserialize)]
struct Trigger {
    /// 本次注入的唯一 id（套件生成，回执原样带回）。
    id: String,
    /// 目标通知的 request id（套件从 `cron-state.json` 台账取）。
    request_id: String,
    /// 原始系统动作标识；缺省 = 系统默认动作（点通知本体）。
    #[serde(default)]
    action: Option<String>,
    /// 套件期望的 `cron_click.source`（只进回执，不参与判定）。
    #[serde(default)]
    expect_source: Option<String>,
}

/// 回执形状。
#[derive(Debug, Serialize)]
struct Receipt {
    id: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    request_id: Option<String>,
    /// 归一化后的动作标签（`tap` / `dismiss` / 自定义标识）。
    #[serde(skip_serializing_if = "Option::is_none")]
    action: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    expect_source: Option<String>,
    injected_at_ms: u128,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn simulated() -> &'static Mutex<VecDeque<String>> {
    static SIMULATED: OnceLock<Mutex<VecDeque<String>>> = OnceLock::new();
    SIMULATED.get_or_init(|| Mutex::new(VecDeque::new()))
}

/// 这条 request id 的响应是否由本探针注入（`lib.rs` 的点击处置据此标 `simulated=true`）。
pub fn is_simulated(request_id: &str) -> bool {
    simulated()
        .lock()
        .expect("simulated registry poisoned")
        .iter()
        .any(|id| id == request_id)
}

fn remember(request_id: &str) {
    let mut ids = simulated().lock().expect("simulated registry poisoned");
    while ids.len() >= SIMULATED_LIMIT {
        ids.pop_front();
    }
    ids.push_back(request_id.to_string());
}

/// 注入一条模拟响应：**与真实 tap 同一个入队函数**（`notify::report_response`）。
fn inject(request_id: &str, raw_action: &str) -> crate::cron::NoticeAction {
    let action = crate::cron::normalize_action(raw_action);
    remember(request_id);
    crate::notify::report_response(request_id.to_string(), action.clone());
    action
}

fn action_label(action: &crate::cron::NoticeAction) -> String {
    match action {
        crate::cron::NoticeAction::Tap => "tap".to_string(),
        crate::cron::NoticeAction::Dismiss => "dismiss".to_string(),
        crate::cron::NoticeAction::Custom(identifier) => identifier.clone(),
    }
}

fn now_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0)
}

fn write_receipt(dir: &Path, receipt: &Receipt) {
    let target = dir.join(RECEIPT_FILE_NAME);
    let temp = dir.join(format!("{RECEIPT_FILE_NAME}.tmp"));
    let text = match serde_json::to_string(receipt) {
        Ok(text) => text,
        Err(error) => format!("{{\"id\":\"\",\"ok\":false,\"error\":\"回执序列化失败：{error}\"}}"),
    };
    if std::fs::write(&temp, text).is_ok() {
        let _ = std::fs::rename(&temp, &target);
    }
}

/// 处理一份触发文件内容：解析 → 注入 → 写回执。解析失败也写回执（`ok=false`），
/// 套件因此不必等超时就能看到原因。
fn handle_trigger_text(dir: &Path, text: &str) {
    let trigger: Trigger = match serde_json::from_str(text) {
        Ok(trigger) => trigger,
        Err(error) => {
            write_receipt(
                dir,
                &Receipt {
                    id: String::new(),
                    ok: false,
                    request_id: None,
                    action: None,
                    expect_source: None,
                    injected_at_ms: now_millis(),
                    error: Some(format!("触发文件不是合法 JSON：{error}")),
                },
            );
            return;
        }
    };
    if trigger.request_id.trim().is_empty() {
        write_receipt(
            dir,
            &Receipt {
                id: trigger.id,
                ok: false,
                request_id: None,
                action: None,
                expect_source: trigger.expect_source,
                injected_at_ms: now_millis(),
                error: Some("request_id 为空".to_string()),
            },
        );
        return;
    }
    let raw_action = trigger
        .action
        .unwrap_or_else(|| crate::cron::UN_DEFAULT_ACTION_IDENTIFIER.to_string());
    let action = inject(&trigger.request_id, &raw_action);
    write_receipt(
        dir,
        &Receipt {
            id: trigger.id,
            ok: true,
            request_id: Some(trigger.request_id),
            action: Some(action_label(&action)),
            expect_source: trigger.expect_source,
            injected_at_ms: now_millis(),
            error: None,
        },
    );
}

fn watch(dir: PathBuf) {
    let trigger = dir.join(TRIGGER_FILE_NAME);
    loop {
        if let Ok(text) = std::fs::read_to_string(&trigger) {
            // 先删后注入：读到的这一份只消费一次（重复注入等于把一次点击变两次）。
            let _ = std::fs::remove_file(&trigger);
            handle_trigger_text(&dir, &text);
        }
        std::thread::sleep(POLL_INTERVAL);
    }
}

/// 起探针守护线程（`run()` 里调用一次；只在带本 feature 的构建里存在这个调用点）。
///
/// 配置目录读不到时**不起线程**、只往 stderr 写一行：探针缺席不该阻断启动，套件会因等不到回执
/// 判 INVALID 并带上这条原因。
pub fn spawn() {
    let dir = match crate::config::config_dir() {
        Ok(dir) => dir,
        Err(error) => {
            eprintln!("lumir-acceptance-tap-probe: 读不到配置目录（{error}）：探针不启动");
            return;
        }
    };
    let spawned = std::thread::Builder::new()
        .name("lumir-acceptance-tap-probe".to_string())
        .spawn(move || watch(dir));
    if let Err(error) = spawned {
        eprintln!("lumir-acceptance-tap-probe: 探针线程起不来（{error}）：模拟 tap 不可用");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 注入走的是**平台层同一个入队函数**：缓冲里拿到的就是一条普通响应。
    ///
    /// 断言按 request id 过滤而不是数条数：`notify` 模块的单测与本模块共享同一份进程内缓冲
    /// （cargo test 并行跑），数条数会被别的测试的响应干扰成假红。
    #[test]
    fn injection_lands_in_the_platform_buffer_and_is_marked_simulated() {
        // 与 notify::tests 共享同一份全局缓冲：先持锁，防并行测试 drain 掉刚注入的响应。
        let _guard = crate::notify::test_buffer_lock()
            .lock()
            .expect("test buffer lock poisoned");
        let _ = crate::notify::take_responses();
        let action = inject("req-probe-1", crate::cron::UN_DEFAULT_ACTION_IDENTIFIER);
        assert_eq!(action, crate::cron::NoticeAction::Tap);
        assert!(is_simulated("req-probe-1"));
        assert!(!is_simulated("req-real-1"));
        let (taken, dropped) = crate::notify::take_responses();
        assert!(dropped.is_empty());
        let mine = taken
            .iter()
            .find(|response| response.request_id == "req-probe-1")
            .expect("注入的响应在平台层缓冲里");
        assert_eq!(mine.action, crate::cron::NoticeAction::Tap);
    }

    /// 非默认动作标识照常归一化（`dismiss` 不是 tap，链路里会被丢弃——探针不绕过归一化）。
    #[test]
    fn non_default_actions_are_normalized_not_forced_to_tap() {
        let _guard = crate::notify::test_buffer_lock()
            .lock()
            .expect("test buffer lock poisoned");
        let _ = crate::notify::take_responses();
        let action = inject("req-probe-2", crate::cron::UN_DISMISS_ACTION_IDENTIFIER);
        assert_eq!(action, crate::cron::NoticeAction::Dismiss);
        let (taken, _) = crate::notify::take_responses();
        let mine = taken
            .iter()
            .find(|response| response.request_id == "req-probe-2")
            .expect("注入的响应在平台层缓冲里");
        assert_eq!(mine.action, crate::cron::NoticeAction::Dismiss);
    }

    /// 触发文件形状：缺 `action` / `expect_source` 可省；未知键不影响；坏 JSON 走回执 `ok=false`。
    #[test]
    fn trigger_parsing_and_receipt() {
        let _guard = crate::notify::test_buffer_lock()
            .lock()
            .expect("test buffer lock poisoned");
        let dir = std::env::temp_dir().join(format!("lumir-tap-probe-test-{}", now_millis()));
        std::fs::create_dir_all(&dir).expect("建临时目录");
        let _ = crate::notify::take_responses();
        handle_trigger_text(
            &dir,
            r#"{"id":"p1","request_id":"req-probe-3","expect_source":"relaunch"}"#,
        );
        let text = std::fs::read_to_string(dir.join(RECEIPT_FILE_NAME)).expect("回执在场");
        let receipt: serde_json::Value = serde_json::from_str(&text).expect("回执是 JSON");
        assert_eq!(receipt["id"], "p1");
        assert_eq!(receipt["ok"], true);
        assert_eq!(receipt["action"], "tap");
        assert_eq!(receipt["expect_source"], "relaunch");
        assert!(is_simulated("req-probe-3"));
        let _ = crate::notify::take_responses();

        handle_trigger_text(&dir, "{ not json");
        let text = std::fs::read_to_string(dir.join(RECEIPT_FILE_NAME)).expect("回执在场");
        let receipt: serde_json::Value = serde_json::from_str(&text).expect("回执是 JSON");
        assert_eq!(receipt["ok"], false);
        assert!(
            receipt["error"]
                .as_str()
                .unwrap_or_default()
                .contains("合法 JSON"),
            "坏触发要写明原因：{text}"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 空 request_id 不注入（否则是一条永远匹配不到台账的噪声响应）。
    #[test]
    fn empty_request_id_is_refused() {
        let _guard = crate::notify::test_buffer_lock()
            .lock()
            .expect("test buffer lock poisoned");
        let dir = std::env::temp_dir().join(format!("lumir-tap-probe-test-empty-{}", now_millis()));
        std::fs::create_dir_all(&dir).expect("建临时目录");
        let _ = crate::notify::take_responses();
        handle_trigger_text(&dir, r#"{"id":"p2","request_id":"  "}"#);
        let (taken, _) = crate::notify::take_responses();
        assert!(
            !taken
                .iter()
                .any(|response| response.request_id.trim().is_empty()),
            "空 request_id 不得入队"
        );
        let text = std::fs::read_to_string(dir.join(RECEIPT_FILE_NAME)).expect("回执在场");
        assert!(text.contains("\"ok\":false"), "{text}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
