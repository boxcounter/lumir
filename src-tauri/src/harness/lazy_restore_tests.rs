use super::events::EventSink;
use super::jsonl;
use super::turn;
use super::{Runtime, VaultScope};
use crate::config;
use crate::fs_io::IgnorePolicy;
use crate::test_support::{xdg_test_lock, XdgLock};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

struct NullSink;
impl EventSink for NullSink {
    fn emit(&self, _payload: serde_json::Value) {}
}

struct Fixture {
    root: PathBuf,
    scope: VaultScope,
    config: config::HarnessConfig,
    runtime: Runtime,
    /// 持锁 + 复原 XDG（drop 时先复原再放锁，见 `crate::test_support`）；夹具自己取锁，用例体不要再取。
    _xdg: XdgLock,
}

impl Fixture {
    fn new(name: &str) -> Self {
        let xdg = xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-lazy-restore-{name}-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        xdg.set_config_home(root.join("xdg"));
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-lazy-restore".to_string(),
            session: None,
        };
        Self {
            root,
            scope,
            config: config::test_mock(None),
            runtime: Runtime::default(),
            _xdg: xdg,
        }
    }

    fn seed(&self, text: &str) -> (String, PathBuf) {
        self.runtime
            .acquire_turn(&self.scope, &self.config)
            .unwrap();
        let script =
            serde_json::json!({"responses": [{"text": format!("答：{text}")}]}).to_string();
        let mut client = super::llm::MockClient::from_str(&script, "lazy-restore-seed").unwrap();
        turn::run_turn_for(
            &NullSink,
            &self.runtime,
            &self.scope,
            &self.config,
            text.to_string(),
            None,
            &mut client,
        );
        self.runtime.release_turn(&self.scope);
        let id = self.runtime.current_session_id(&self.scope).unwrap();
        let path = self
            .runtime
            .with_session(&self.scope, |session| session.jsonl().path().to_path_buf())
            .unwrap();
        (id, path)
    }

    fn finish_seed(&self) {
        self.runtime.new_session(&self.scope).unwrap();
    }

    fn send(&self, text: &str, response: &str) {
        let script = serde_json::json!({"responses": [{"text": response}]}).to_string();
        self.send_script(text, &script);
    }

    fn send_script(&self, text: &str, script: &str) {
        self.runtime
            .acquire_turn(&self.scope, &self.config)
            .unwrap();
        let mut client = super::llm::MockClient::from_str(script, "lazy-restore-send").unwrap();
        turn::run_turn_for(
            &NullSink,
            &self.runtime,
            &self.scope,
            &self.config,
            text.to_string(),
            None,
            &mut client,
        );
        self.runtime.release_turn(&self.scope);
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn entries(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn append_records(path: &Path, records: &[serde_json::Value]) {
    let mut file = std::fs::OpenOptions::new().append(true).open(path).unwrap();
    for payload in records {
        writeln!(
            file,
            "{}",
            serde_json::json!({"ts": jsonl::unix_secs_now(), "payload": payload})
        )
        .unwrap();
    }
}

fn append_title_and_notice(path: &Path, suffix: &str) {
    append_records(
        path,
        &[
            super::title::inherit_payload(&format!("标题 {suffix}")),
            serde_json::json!({
                "kind": "subrun",
                "run_id": format!("run-{suffix}"),
                "agent": "research",
                "description": format!("后台任务 {suffix}"),
                "status": "completed",
                "model": "mock",
                "usage": {"input_tokens": 1, "cached_tokens": 0, "output_tokens": 1}
            }),
            serde_json::json!({
                "kind": "notice_delivered",
                "run_ids": [format!("run-{suffix}")],
                "wake_batch": format!("batch-{suffix}"),
                "shown_at": 1
            }),
        ],
    );
}

#[test]
fn viewing_restore_is_read_only_and_reuses_pending_identity() {
    let fixture = Fixture::new("view");
    let (a, a_path) = fixture.seed("A");
    append_title_and_notice(&a_path, "a");
    fixture.finish_seed();
    let (b, b_path) = fixture.seed("B");
    append_title_and_notice(&b_path, "b");
    fixture.finish_seed();
    let dir = a_path.parent().unwrap();
    let before_entries = entries(dir);
    let before_a = std::fs::read(&a_path).unwrap();
    let before_b = std::fs::read(&b_path).unwrap();
    let mtime_a = std::fs::metadata(&a_path).unwrap().modified().unwrap();
    let mtime_b = std::fs::metadata(&b_path).unwrap().modified().unwrap();

    let first = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &a)
        .unwrap();
    assert!(first.switched);
    assert_eq!(
        entries(dir),
        before_entries,
        "查看不得新增 JSONL 或临时文件"
    );
    assert_eq!(
        first.messages.iter().filter(|m| m.role == "notice").count(),
        1
    );
    let second = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &a)
        .unwrap();
    assert!(!second.switched);
    assert!(second.messages.is_empty());
    assert_eq!(
        second.session_id, first.session_id,
        "同源 pending 必须复用 id"
    );
    assert_eq!(
        second.session_token, first.session_token,
        "同源 pending 必须复用 token"
    );
    assert_eq!(entries(dir), before_entries);

    fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &b)
        .unwrap();
    fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &a)
        .unwrap();
    assert_eq!(entries(dir), before_entries, "A→B→A 纯查看必须零新增");
    assert_eq!(std::fs::read(&a_path).unwrap(), before_a);
    assert_eq!(std::fs::read(&b_path).unwrap(), before_b);
    assert_eq!(
        std::fs::metadata(&a_path).unwrap().modified().unwrap(),
        mtime_a
    );
    assert_eq!(
        std::fs::metadata(&b_path).unwrap().modified().unwrap(),
        mtime_b
    );
}

#[test]
fn current_materialized_session_switches_while_busy_without_forking() {
    let fixture = Fixture::new("current-busy");
    let (source, path) = fixture.seed("当前");
    let before = entries(path.parent().unwrap());
    fixture
        .runtime
        .acquire_turn(&fixture.scope, &fixture.config)
        .unwrap();
    let info = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .expect("点击当前文件在 busy 下也必须直切");
    assert!(!info.switched);
    assert_eq!(info.session_id, source);
    assert!(info.messages.is_empty());
    assert_eq!(entries(path.parent().unwrap()), before);
    fixture.runtime.release_turn(&fixture.scope);
}

#[test]
fn unpublished_batch_blocks_new_session_then_publishes_before_reset() {
    let fixture = Fixture::new("guard");
    let (source, source_path) = fixture.seed("保留这批");
    fixture.finish_seed();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    let dir = source_path.parent().unwrap().to_path_buf();
    std::fs::remove_dir_all(&dir).unwrap();
    fixture
        .runtime
        .with_session(&fixture.scope, |session| {
            let payload = serde_json::json!({
                "kind": "llm_request",
                "request": {"system": session.system(), "messages": session.input()}
            });
            session.jsonl().record(&payload);
        })
        .unwrap();
    let pending_path = dir.join(format!("{}.jsonl", pending.session_id));
    assert!(!pending_path.exists(), "发布失败不得留下最终文件");
    let health = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .persistence;
    assert!(
        !health.history_gap.present,
        "内存批次尚在，不得制造 history_gap"
    );

    let error = fixture
        .runtime
        .new_session(&fixture.scope)
        .expect_err("未发布批次不得被新会话丢弃");
    assert_eq!(error.code, "harness_persistence_unpublished");
    assert_eq!(
        fixture
            .runtime
            .current_session_id(&fixture.scope)
            .as_deref(),
        Some(pending.session_id.as_str())
    );
    assert_eq!(
        fixture
            .runtime
            .snapshot(&fixture.scope, &fixture.config)
            .session_token,
        pending.session_token
    );

    std::fs::create_dir_all(&dir).unwrap();
    fixture
        .runtime
        .new_session(&fixture.scope)
        .expect("权限恢复后应先发布再重置");
    let file = jsonl::read_session_file(&pending_path).unwrap();
    assert_eq!(file.records[0]["kind"], "session_open");
    assert_eq!(file.records[1]["kind"], "llm_request");
}

fn kinds(file: &jsonl::SessionFile) -> Vec<&str> {
    file.records
        .iter()
        .map(|record| record["kind"].as_str().unwrap_or("unknown"))
        .collect()
}

#[test]
fn first_real_turn_publishes_exact_initial_batch_after_title_and_notices() {
    let fixture = Fixture::new("initial-batch");
    let (source, source_path) = fixture.seed("源问题");
    append_title_and_notice(&source_path, "source");
    fixture.finish_seed();
    let source_bytes = std::fs::read(&source_path).unwrap();
    let source_mtime = std::fs::metadata(&source_path).unwrap().modified().unwrap();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    let pending_path = source_path
        .parent()
        .unwrap()
        .join(format!("{}.jsonl", pending.session_id));
    assert!(!pending_path.exists());

    fixture.send("续聊", "继续回答");
    let file = jsonl::read_session_file(&pending_path).unwrap();
    assert_eq!(
        kinds(&file),
        vec![
            "session_open",
            "session_title",
            "notice_delivered",
            "llm_request",
            "llm_response"
        ]
    );
    assert_eq!(file.session_open["opened_from"], "restore");
    assert_eq!(file.session_open["restored_from"], source);
    assert_eq!(file.records[1]["decision"], "inherit");
    assert_eq!(file.records[2]["wake_batch"], "batch-source");
    assert_eq!(std::fs::read(&source_path).unwrap(), source_bytes);
    assert_eq!(
        std::fs::metadata(&source_path).unwrap().modified().unwrap(),
        source_mtime
    );
    let health = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .persistence;
    assert!(health.history_written);
    assert!(!health.history_gap.present);
}

#[test]
fn empty_source_stays_empty_until_first_real_turn() {
    let fixture = Fixture::new("empty-source");
    fixture
        .runtime
        .acquire_turn(&fixture.scope, &fixture.config)
        .unwrap();
    fixture.runtime.release_turn(&fixture.scope);
    let source = fixture.runtime.current_session_id(&fixture.scope).unwrap();
    let source_path = fixture
        .runtime
        .with_session(&fixture.scope, |session| {
            session
                .jsonl()
                .record(&serde_json::json!({"kind": "loop_max_reached"}));
            session.jsonl().path().to_path_buf()
        })
        .unwrap();
    fixture.finish_seed();
    let before = entries(source_path.parent().unwrap());
    let info = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    assert!(info.messages.is_empty());
    assert_eq!(entries(source_path.parent().unwrap()), before);
    fixture.send("空源首问", "空源首答");
    let file = jsonl::read_session_file(
        &source_path
            .parent()
            .unwrap()
            .join(format!("{}.jsonl", info.session_id)),
    )
    .unwrap();
    assert_eq!(
        kinds(&file),
        vec!["session_open", "llm_request", "llm_response"]
    );
}

#[test]
fn collision_preserves_existing_file_and_same_identity_publishes_once_after_retry() {
    let fixture = Fixture::new("collision");
    let (source, source_path) = fixture.seed("撞名");
    fixture.finish_seed();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    let pending_path = source_path
        .parent()
        .unwrap()
        .join(format!("{}.jsonl", pending.session_id));
    std::fs::write(&pending_path, b"existing bytes\n").unwrap();
    fixture.send("不会覆盖", "对话仍继续");
    assert_eq!(std::fs::read(&pending_path).unwrap(), b"existing bytes\n");
    let health = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .persistence;
    assert!(!health.history_written);
    assert!(!health.history_gap.present);

    std::fs::remove_file(&pending_path).unwrap();
    fixture
        .runtime
        .with_session(&fixture.scope, |session| {
            session.jsonl().record(&serde_json::json!({
                "kind": "session_title",
                "decision": "keep",
                "reason": "cadence",
                "title": "撞名"
            }));
        })
        .unwrap();
    let file = jsonl::read_session_file(&pending_path).unwrap();
    assert_eq!(file.session_open["session_id"], pending.session_id);
    assert_eq!(
        file.records
            .iter()
            .filter(|record| record["kind"] == "llm_request")
            .count(),
        1
    );
    assert_eq!(
        file.records
            .iter()
            .filter(|record| record["kind"] == "llm_response")
            .count(),
        1
    );
    let health = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .persistence;
    assert!(health.history_written);
    assert!(!health.history_gap.present);
}

#[test]
fn failed_provider_turn_and_explicit_retry_keep_one_file_and_exact_counts() {
    let fixture = Fixture::new("provider-retry");
    let (source, source_path) = fixture.seed("失败重试");
    fixture.finish_seed();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    let dir = source_path.parent().unwrap().to_path_buf();
    std::fs::remove_dir_all(&dir).unwrap();
    fixture.send_script(
        "只入队一次",
        r#"{"responses":[{"error":{"code":"harness_network_failed","message":"断","kind":"network_send"}}]}"#,
    );
    let pending_path = dir.join(format!("{}.jsonl", pending.session_id));
    assert!(!pending_path.exists());
    let health = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .persistence;
    assert!(!health.history_written);
    assert!(!health.history_gap.present);

    std::fs::create_dir_all(&dir).unwrap();
    let retry_turn = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .retry
        .unwrap()
        .turn;
    let failed = fixture
        .runtime
        .begin_retry(&fixture.scope, &fixture.config, retry_turn)
        .unwrap();
    let mut client = super::llm::MockClient::from_str(
        r#"{"responses":[{"text":"重试成功"}]}"#,
        "lazy-restore-explicit-retry",
    )
    .unwrap();
    turn::run_turn_resume_for(
        &NullSink,
        &fixture.runtime,
        &fixture.scope,
        &fixture.config,
        failed.user_text,
        &mut client,
    );
    fixture.runtime.release_turn(&fixture.scope);

    let file = jsonl::read_session_file(&pending_path).unwrap();
    assert_eq!(
        kinds(&file),
        vec![
            "session_open",
            "llm_request",
            "llm_response",
            "llm_error",
            "llm_request",
            "llm_response"
        ]
    );
    assert_eq!(
        fixture
            .runtime
            .current_session_id(&fixture.scope)
            .as_deref(),
        Some(pending.session_id.as_str())
    );
    let input = fixture
        .runtime
        .with_session(&fixture.scope, |session| session.input().to_vec())
        .unwrap();
    let user_messages = input
        .iter()
        .filter(|item| item["role"] == "user")
        .filter(|item| item["content"].to_string().contains("只入队一次"))
        .count();
    assert_eq!(user_messages, 1, "显式重试不得新增用户消息");
    let health = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .persistence;
    assert!(health.history_written);
    assert!(!health.history_gap.present);
}

#[test]
fn threshold_compact_skip_keeps_uncompressed_session_and_complete_batch() {
    let mut fixture = Fixture::new("compact-threshold");
    let (source, source_path) = fixture.seed("阈值压缩");
    fixture.finish_seed();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    let dir = source_path.parent().unwrap().to_path_buf();
    std::fs::remove_dir_all(&dir).unwrap();
    fixture.config.auto_compact = true;
    fixture.config.warn_ctx_pct = 0.0;
    fixture.send_script(
        "触发阈值",
        r#"{"responses":[
          {"text":"未压缩回答","usage":{"input_tokens":100,"cached_tokens":0,"output_tokens":1}},
          {"text":"不得采用的摘要"}
        ]}"#,
    );
    let pending_path = dir.join(format!("{}.jsonl", pending.session_id));
    assert!(!pending_path.exists());
    assert_eq!(
        fixture
            .runtime
            .current_session_id(&fixture.scope)
            .as_deref(),
        Some(pending.session_id.as_str())
    );
    let input = fixture
        .runtime
        .with_session(&fixture.scope, |session| session.input().to_vec())
        .unwrap();
    assert!(input
        .iter()
        .any(|item| item["content"].to_string().contains("未压缩回答")));
    assert!(!input
        .iter()
        .any(|item| item["content"].to_string().contains("不得采用的摘要")));

    std::fs::create_dir_all(&dir).unwrap();
    fixture
        .runtime
        .with_session(&fixture.scope, |session| {
            session.jsonl().try_publish_pending()
        })
        .unwrap();
    let file = jsonl::read_session_file(&pending_path).unwrap();
    assert_eq!(
        kinds(&file),
        vec![
            "session_open",
            "llm_request",
            "llm_response",
            "llm_request",
            "llm_response"
        ]
    );
}

struct CollectSink(Arc<Mutex<Vec<serde_json::Value>>>);
impl EventSink for CollectSink {
    fn emit(&self, payload: serde_json::Value) {
        self.0.lock().unwrap().push(payload);
    }
}

#[test]
fn overflow_compact_skip_falls_back_to_original_error_without_retry() {
    let mut fixture = Fixture::new("compact-overflow");
    let (source, source_path) = fixture.seed("超限压缩");
    fixture.finish_seed();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    let dir = source_path.parent().unwrap().to_path_buf();
    std::fs::remove_dir_all(&dir).unwrap();
    fixture.config.auto_compact = true;
    fixture
        .runtime
        .acquire_turn(&fixture.scope, &fixture.config)
        .unwrap();
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = CollectSink(events.clone());
    let mut client = super::llm::MockClient::from_str(
        r#"{"responses":[
          {"error":{"code":"context_length_exceeded","message":"too long"}},
          {"text":"不得采用的溢出摘要"},
          {"text":"不得出现的第三次请求"}
        ]}"#,
        "lazy-restore-overflow",
    )
    .unwrap();
    turn::run_turn_for(
        &sink,
        &fixture.runtime,
        &fixture.scope,
        &fixture.config,
        "触发溢出".to_string(),
        None,
        &mut client,
    );
    fixture.runtime.release_turn(&fixture.scope);

    let errors: Vec<serde_json::Value> = events
        .lock()
        .unwrap()
        .iter()
        .filter(|event| event["type"] == "error")
        .cloned()
        .collect();
    assert_eq!(errors.len(), 1);
    assert_eq!(errors[0]["code"], "context_length_exceeded");
    assert_eq!(
        fixture
            .runtime
            .current_session_id(&fixture.scope)
            .as_deref(),
        Some(pending.session_id.as_str())
    );
    assert!(!dir.join(format!("{}.jsonl", pending.session_id)).exists());
    let input = fixture
        .runtime
        .with_session(&fixture.scope, |session| session.input().to_vec())
        .unwrap();
    assert!(!input
        .iter()
        .any(|item| item["content"].to_string().contains("不得采用的溢出摘要")));

    std::fs::create_dir_all(&dir).unwrap();
    fixture
        .runtime
        .with_session(&fixture.scope, |session| {
            session.jsonl().try_publish_pending()
        })
        .unwrap();
    let file =
        jsonl::read_session_file(&dir.join(format!("{}.jsonl", pending.session_id))).unwrap();
    assert_eq!(
        kinds(&file),
        vec![
            "session_open",
            "llm_request",
            "llm_response",
            "llm_request",
            "llm_response",
            "llm_error"
        ]
    );
}

#[test]
fn unpublished_batch_blocks_resume_then_publishes_before_switch() {
    use std::os::unix::fs::PermissionsExt;

    let fixture = Fixture::new("resume-guard");
    let (a, a_path) = fixture.seed("A");
    fixture.finish_seed();
    let (b, _) = fixture.seed("B");
    fixture.finish_seed();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &a)
        .unwrap();
    let dir = a_path.parent().unwrap().to_path_buf();
    let original_mode = std::fs::metadata(&dir).unwrap().permissions().mode();
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o500)).unwrap();
    fixture
        .runtime
        .with_session(&fixture.scope, |session| {
            let payload = serde_json::json!({
                "kind": "llm_request",
                "request": {"system": session.system(), "messages": session.input()}
            });
            session.jsonl().record(&payload);
        })
        .unwrap();
    let same = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &a)
        .unwrap();
    assert!(!same.switched);
    assert_eq!(same.session_id, pending.session_id);
    assert_eq!(same.session_token, pending.session_token);
    let before = fixture
        .runtime
        .snapshot(&fixture.scope, &fixture.config)
        .persistence;

    let error = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &b)
        .expect_err("未发布批次不得被另一历史替换");
    assert_eq!(error.code, "harness_persistence_unpublished");
    assert_eq!(
        fixture
            .runtime
            .current_session_id(&fixture.scope)
            .as_deref(),
        Some(pending.session_id.as_str())
    );
    assert_eq!(
        fixture
            .runtime
            .snapshot(&fixture.scope, &fixture.config)
            .persistence,
        before
    );

    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(original_mode)).unwrap();
    let switched = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &b)
        .unwrap();
    assert!(switched.switched);
    let file =
        jsonl::read_session_file(&dir.join(format!("{}.jsonl", pending.session_id))).unwrap();
    assert_eq!(kinds(&file), vec!["session_open", "llm_request"]);
}

#[test]
fn duplicate_send_intent_accepts_only_one_turn_and_one_request() {
    let fixture = Fixture::new("double-send");
    let (source, source_path) = fixture.seed("双击");
    fixture.finish_seed();
    let pending = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    fixture
        .runtime
        .acquire_turn(&fixture.scope, &fixture.config)
        .unwrap();
    let error = fixture
        .runtime
        .acquire_turn(&fixture.scope, &fixture.config)
        .unwrap_err();
    assert_eq!(error.code, "harness_busy");
    let mut client = super::llm::MockClient::from_str(
        r#"{"responses":[{"text":"只回答一次"}]}"#,
        "lazy-restore-double-send",
    )
    .unwrap();
    turn::run_turn_for(
        &NullSink,
        &fixture.runtime,
        &fixture.scope,
        &fixture.config,
        "只发送一次".to_string(),
        None,
        &mut client,
    );
    fixture.runtime.release_turn(&fixture.scope);
    let file = jsonl::read_session_file(
        &source_path
            .parent()
            .unwrap()
            .join(format!("{}.jsonl", pending.session_id)),
    )
    .unwrap();
    assert_eq!(
        file.records
            .iter()
            .filter(|record| record["kind"] == "llm_request")
            .count(),
        1
    );

    assert_eq!(
        file.records
            .iter()
            .filter(|record| record["kind"] == "llm_response")
            .count(),
        1
    );
}

// ---------------------------------------------------------------------------
// 全应用重启后的中断标注恢复（change fix-harness-restart-marks-dec08）
//
// 判据口径：session JSONL 里的 `turn_aborted` / `turn_steer_interrupted` sidecar 在恢复时
// 投影到「产出该响应的」恢复 assistant 行；这里用**真实留存文件**做夹具（seed 会走一遍真实
// turn 循环，合成轮次用与线上同形的 `llm_request` / `llm_response` 记录追加），断言
// `harness_resume_session` 回放给前端的 `messages` 的 status——不是内部中间量。
// ---------------------------------------------------------------------------

/// 追加一条合成会话轮次：`llm_request`（messages 与真实留存同形）→ `llm_response` →
/// 可选 sidecar。恢复只读留存，因此夹具不需要走 provider / turn 循环。
fn append_synthetic_turn(
    path: &Path,
    system: &str,
    messages: &[serde_json::Value],
    response: serde_json::Value,
    sidecar: Option<serde_json::Value>,
) {
    let mut records = vec![
        serde_json::json!({
            "kind": "llm_request",
            "request": {"system": system, "messages": messages}
        }),
        response,
    ];
    if let Some(sidecar) = sidecar {
        records.push(sidecar);
    }
    append_records(path, &records);
}

fn live_system(fixture: &Fixture) -> String {
    fixture
        .runtime
        .with_session(&fixture.scope, |session| session.system().to_string())
        .unwrap()
}

fn live_input(fixture: &Fixture) -> Vec<serde_json::Value> {
    fixture
        .runtime
        .with_session(&fixture.scope, |session| session.input().to_vec())
        .unwrap()
}

fn resume_messages(fixture: &Fixture, source: &str) -> Vec<super::session::PanelMessage> {
    fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, source)
        .unwrap()
        .messages
}

/// steer 用户项的真实 wire 形状（机器字段来自 `turn` 的入队口径）。
fn steer_user_item(text: &str) -> serde_json::Value {
    let mut item = super::session::user_item(text);
    item[turn::USER_ORIGIN_FIELD] = serde_json::json!(turn::USER_ORIGIN_INTERACTIVE);
    item[turn::STEER_INJECTED_FIELD] = serde_json::json!(true);
    item
}

fn assistant_rows(messages: &[super::session::PanelMessage]) -> Vec<(String, Option<String>)> {
    messages
        .iter()
        .filter(|message| message.role == "assistant")
        .map(|message| {
            (
                message.text.clone().unwrap_or_default(),
                message.status.clone(),
            )
        })
        .collect()
}

/// 停止轮：末条 `llm_response` 之后紧贴 `turn_aborted`，恢复后该响应的 assistant 行带
/// `stopped`（D383 的恢复面）。
#[test]
fn stopped_mark_is_restored_from_turn_aborted_sidecar() {
    let fixture = Fixture::new("marks-stopped");
    let (source, path) = fixture.seed("停止前的提问");
    fixture.finish_seed();
    append_records(&path, &[serde_json::json!({"kind": "turn_aborted"})]);

    let messages = resume_messages(&fixture, &source);
    assert_eq!(
        assistant_rows(&messages),
        vec![("答：停止前的提问".to_string(), Some("stopped".to_string()))],
        "停止 sidecar 必须投影到被停止响应自己的 assistant 行"
    );
}

/// steer 抢占轮：被抢占响应有可见正文 ⇒ 恢复后该行带 `steer_interrupted`，而同轮的续跑行
/// 与其他轮次的行不受影响（多响应轮不贴错行）。
#[test]
fn steer_mark_is_restored_on_the_preempted_row_not_the_turn_tail() {
    let fixture = Fixture::new("marks-steer-visible");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let partial = "STEER910-PARTIAL 半截正文";
    let mut second_request = base.clone();
    second_request.push(super::session::assistant_item(partial, None)[0].clone());
    second_request.push(steer_user_item("q910-STEER"));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({"kind": "llm_response", "text": partial}),
        Some(serde_json::json!({"kind": "turn_steer_interrupted"})),
    );
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({"kind": "llm_response", "text": "STEER910-CONTINUE 继续"}),
        None,
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(rows.len(), 3, "基础轮 + 被抢占轮 + 续跑轮：{rows:?}");
    assert_eq!(rows[0].1, None, "基础轮的正常回答不得被误标：{rows:?}");
    assert_eq!(
        rows[1].1.as_deref(),
        Some(turn::PANEL_STATUS_STEER_INTERRUPTED),
        "标注必须落在被抢占的那一行：{rows:?}"
    );
    assert_eq!(rows[2].1, None, "续跑行是正常完成，不得带标注：{rows:?}");
}

/// steer 抢占轮只有**空白字符**：live 的可见正文判据（trim 后非空）为假 ⇒ 恢复同样不挂标注。
#[test]
fn whitespace_only_steer_response_gets_no_restored_mark() {
    let fixture = Fixture::new("marks-steer-whitespace");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let mut second_request = base.clone();
    second_request.push(super::session::assistant_item("\n\n", None)[0].clone());
    second_request.push(steer_user_item("q910-WS-STEER"));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({"kind": "llm_response", "text": "\n\n"}),
        Some(serde_json::json!({"kind": "turn_steer_interrupted"})),
    );
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({"kind": "llm_response", "text": "WS910-CONTINUE 继续"}),
        None,
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert!(
        rows.iter().any(|(text, _)| text == "\n\n"),
        "空白正文行仍在恢复面板里（前端 trim 后不上屏）：{rows:?}"
    );
    assert!(
        rows.iter()
            .all(|(_, status)| status.as_deref() != Some(turn::PANEL_STATUS_STEER_INTERRUPTED)),
        "只有空白字符的被抢占正文 MUST NOT 挂转向标注：{rows:?}"
    );
}

/// steer 抢占轮只有思考、没有任何 assistant 正文项：恢复面板没有可标行，不得伪造标注。
#[test]
fn thinking_only_steer_response_gets_no_restored_mark() {
    let fixture = Fixture::new("marks-steer-thinking");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let reasoning = serde_json::json!({
        "type": "reasoning",
        "summary": [{"type": "summary_text", "text": "THINK910 只想不说"}],
        "encrypted_content": "opaque"
    });
    let mut second_request = base.clone();
    second_request.push(super::session::assistant_item("", Some(&reasoning))[0].clone());
    second_request.push(steer_user_item("q910-THINK-STEER"));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": "",
            "reasoning": reasoning
        }),
        Some(serde_json::json!({"kind": "turn_steer_interrupted"})),
    );
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({"kind": "llm_response", "text": "THINK910-CONTINUE 继续"}),
        None,
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(rows.len(), 2, "只有基础轮与续跑轮有正文：{rows:?}");
    assert!(
        rows.iter()
            .all(|(_, status)| status.as_deref() != Some(turn::PANEL_STATUS_STEER_INTERRUPTED)),
        "只有思考的被抢占轮 MUST NOT 挂转向标注：{rows:?}"
    );
}

/// 多响应轮 + 被停止响应**有正文**：标注落在被停止响应自己的行上，不落在同轮前一段正文上。
#[test]
fn stopped_mark_attaches_to_the_aborted_response_row_in_multi_response_turn() {
    let fixture = Fixture::new("marks-stopped-multi");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let first = "MULTI910-A 第一段正文";
    let second = "MULTI910-B 被停止的第二段";
    let mut second_request = base.clone();
    second_request.push(super::session::assistant_item(first, None)[0].clone());
    second_request.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    second_request.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": first,
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({"kind": "llm_response", "text": second}),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(rows.len(), 3, "基础轮 + 第一段 + 被停止段：{rows:?}");
    assert_eq!(rows[1].1, None, "同轮前一段正文不得被误标：{rows:?}");
    assert_eq!(
        rows[2].1.as_deref(),
        Some("stopped"),
        "「已停止」必须落在被停止响应自己的行上：{rows:?}"
    );
}

/// 多响应轮 + 被停止响应**无正文**（中断落在工具执行段）：live 的 D383 口径是「本轮最后
/// 一条 assistant 行」——恢复必须标同轮前一段正文，且**不得**越过轮次边界误标上一轮。
#[test]
fn stopped_mark_falls_back_to_last_assistant_of_the_aborted_turn_only() {
    let fixture = Fixture::new("marks-stopped-fallback");
    let (source, path) = fixture.seed("FALLBACK910 基础轮");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let first = "FALLBACK910-PART-A 本轮已有正文";
    let mut second_request = base.clone();
    second_request.push(super::session::assistant_item(first, None)[0].clone());
    second_request.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    second_request.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": first,
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({
            "kind": "llm_response",
            "text": "",
            "tool_calls": [{"id": "c2", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(rows.len(), 2, "基础轮 + 本轮前一段正文：{rows:?}");
    assert_eq!(
        rows[0].1, None,
        "轮次边界之外的基础轮回答 MUST NOT 被误标：{rows:?}"
    );
    assert_eq!(
        rows[1].1.as_deref(),
        Some("stopped"),
        "无正文的停止轮标本轮最后一条 assistant 行：{rows:?}"
    );
}

/// 被停止轮**从未产出过任何 assistant 正文**（工具调用段就停了）：live 的
/// `mark_last_assistant_stopped` 找不到本轮的 assistant 行 ⇒ 不标；恢复 MUST NOT 越过轮次
/// 边界回头误标上一轮的正文。
#[test]
fn stop_with_no_assistant_row_in_turn_gets_no_mark() {
    let fixture = Fixture::new("marks-stopped-boundary");
    let (source, path) = fixture.seed("BOUNDARY910 基础轮");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let mut second_request = base.clone();
    second_request.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    second_request.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": "",
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({
            "kind": "llm_response",
            "text": "",
            "tool_calls": [{"id": "c2", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(
        rows.len(),
        1,
        "本轮没有 assistant 正文，只有基础轮一行：{rows:?}"
    );
    assert_eq!(
        rows[0].1, None,
        "本轮没有 assistant 行 ⇒ 不标，MUST NOT 回头误标上一轮：{rows:?}"
    );
}

/// 旧留存没有 sidecar：恢复照常完成、不挂任何中断标注、不报错。
#[test]
fn legacy_file_without_sidecar_restores_without_marks_or_error() {
    let fixture = Fixture::new("marks-legacy");
    let (source, _path) = fixture.seed("旧会话");
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(rows.len(), 1, "旧留存照常恢复出 assistant 行：{rows:?}");
    assert_eq!(rows[0].1, None, "没有 sidecar ⇒ 不挂标注：{rows:?}");
}

/// 标注跨**链式恢复**存活（第 2 跳）：恢复派生文件发布时把已恢复历史的标注写成
/// `panel_marks_seed`，再次恢复该派生文件时标注接回同一行。
#[test]
fn interrupted_marks_survive_a_second_restore_hop() {
    let fixture = Fixture::new("marks-chain-2");
    let (source, source_path) = fixture.seed("CHAIN910 源提问");
    fixture.finish_seed();
    append_records(&source_path, &[serde_json::json!({"kind": "turn_aborted"})]);

    let first = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    assert_eq!(
        assistant_rows(&first.messages),
        vec![("答：CHAIN910 源提问".into(), Some("stopped".into()))],
        "第 1 跳：sidecar 投影出标注"
    );

    // 让恢复派生文件真正发布（惰性发布：首条真实请求落 session_open + initial_records）。
    fixture.send("CHAIN910 续聊", "CHAIN910 继续回答");
    let first_id = first.session_id.clone();
    let first_path = source_path
        .parent()
        .unwrap()
        .join(format!("{first_id}.jsonl"));
    let file = jsonl::read_session_file(&first_path).unwrap();
    assert!(
        file.records
            .iter()
            .any(|record| record["kind"] == "panel_marks_seed"),
        "恢复派生文件必须在发布时写下标注种子"
    );
    fixture.finish_seed();

    let second = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &first_id)
        .unwrap();
    let rows = assistant_rows(&second.messages);
    assert_eq!(
        rows,
        vec![
            ("答：CHAIN910 源提问".into(), Some("stopped".into())),
            ("CHAIN910 继续回答".into(), None),
        ],
        "第 2 跳：种子标注仍接回原 assistant 行，新轮不误标：{rows:?}"
    );
}

/// 标注跨链式恢复**连续 3 跳**存活（所有 hop 逐跳断言）；每跳都把种子并集重写进新派生文件。
#[test]
fn interrupted_marks_survive_three_restore_hops() {
    let fixture = Fixture::new("marks-chain-3");
    let (source, source_path) = fixture.seed("CHAIN910 三跳源提问");
    fixture.finish_seed();
    append_records(&source_path, &[serde_json::json!({"kind": "turn_aborted"})]);

    let mut current = source;
    for hop in 1..=3 {
        let info = fixture
            .runtime
            .resume_session(&fixture.scope, &fixture.config, &current)
            .unwrap();
        let rows = assistant_rows(&info.messages);
        assert_eq!(
            rows[0],
            ("答：CHAIN910 三跳源提问".into(), Some("stopped".into())),
            "第 {hop} 跳：源停止标注必须仍在首行：{rows:?}"
        );
        fixture.send(
            &format!("CHAIN910 三跳续聊{hop}"),
            &format!("CHAIN910 三跳回答{hop}"),
        );
        current = info.session_id;
        fixture.finish_seed();
    }
}

/// 继承种子（历史轮次）与本文件 sidecar（本文件发生的轮次）在恢复时取并集，各落自己的行。
#[test]
fn inherited_seed_marks_merge_with_file_local_sidecar_marks() {
    let fixture = Fixture::new("marks-chain-merge");
    let (source, source_path) = fixture.seed("MERGE910 源提问");
    fixture.finish_seed();
    append_records(&source_path, &[serde_json::json!({"kind": "turn_aborted"})]);

    let first = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &source)
        .unwrap();
    fixture.send("MERGE910 续聊", "MERGE910 本文件回答");
    let derived_id = first.session_id.clone();
    let derived_path = source_path
        .parent()
        .unwrap()
        .join(format!("{derived_id}.jsonl"));
    // 派生文件里的这一轮也被停止：sidecar 描述它自己的末条响应。
    append_records(
        &derived_path,
        &[serde_json::json!({"kind": "turn_aborted"})],
    );
    fixture.finish_seed();

    let second = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &derived_id)
        .unwrap();
    let rows = assistant_rows(&second.messages);
    assert_eq!(
        rows,
        vec![
            ("答：MERGE910 源提问".into(), Some("stopped".into())),
            ("MERGE910 本文件回答".into(), Some("stopped".into())),
        ],
        "继承种子与本文件 sidecar 应合并成两条标注：{rows:?}"
    );
}

/// 种子是 fail closed 的：位置越界 / 指向非 assistant 行 / 未知 status 一律忽略，恢复不报错、
/// 也不把标注贴到别的行。
#[test]
fn malformed_seed_marks_are_ignored_fail_closed() {
    let fixture = Fixture::new("marks-seed-invalid");
    let (source, path) = fixture.seed("SEED910 源提问");
    fixture.finish_seed();
    append_records(
        &path,
        &[jsonl::panel_marks_seed_payload(&[
            (0, "stopped".to_string()),
            (99, "stopped".to_string()),
            (1, "not_a_status".to_string()),
        ])],
    );

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(rows.len(), 1, "恢复照常完成：{rows:?}");
    assert_eq!(rows[0].1, None, "非法种子不得产出标注：{rows:?}");
}

/// 撤回派生文件（只有 `withdraw_seed`、没有 llm_request）恢复时同样从 `panel_marks_seed`
/// 接回标注——撤回点之前的前缀历史与标注一起接力。
#[test]
fn withdraw_derived_seed_marks_are_restored() {
    use std::io::Write as _;

    let fixture = Fixture::new("marks-withdraw-resume");
    let (_source, source_path) = fixture.seed("WITHDRAW910 源提问");
    let open = jsonl::read_session_file(&source_path).unwrap().session_open;
    fixture.finish_seed();

    let new_id = jsonl::new_session_id();
    let new_path = source_path
        .parent()
        .unwrap()
        .join(format!("{new_id}.jsonl"));
    let mut file = std::fs::File::create(&new_path).unwrap();
    writeln!(
        file,
        "{}",
        serde_json::json!({"ts": jsonl::unix_secs_now(), "payload": open})
    )
    .unwrap();
    drop(file);
    let prefix = vec![
        super::session::user_item("WITHDRAW910 前缀提问"),
        super::session::assistant_item("WITHDRAW910 前缀回答", None)[0].clone(),
    ];
    append_records(
        &new_path,
        &[
            jsonl::withdraw_seed_payload(&prefix),
            jsonl::panel_marks_seed_payload(&[(1, "stopped".to_string())]),
        ],
    );

    let info = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &new_id)
        .unwrap();
    let rows = assistant_rows(&info.messages);
    assert_eq!(
        rows,
        vec![("WITHDRAW910 前缀回答".into(), Some("stopped".into()))],
        "撤回派生文件的前缀历史标注必须接回：{rows:?}"
    );
}

/// 评审 r1 P2-1 现场 1（恢复面）：同一轮先 steer 抢占、随后无可见正文的续跑段被停止——
/// live 保持被抢占行的「已按你的消息转向」（裁决乙），恢复必须产出同一结果、不出现停止标注。
#[test]
fn stop_after_steer_keeps_steer_mark_on_restore() {
    let fixture = Fixture::new("marks-stop-after-steer");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let partial = "R1-PARTIAL 半截正文";
    let mut second_request = base.clone();
    second_request.push(super::session::assistant_item(partial, None)[0].clone());
    second_request.push(steer_user_item("r1-STEER"));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({"kind": "llm_response", "text": partial}),
        Some(serde_json::json!({"kind": "turn_steer_interrupted"})),
    );
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({
            "kind": "llm_response",
            "text": "",
            "tool_calls": [{"id": "c9", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(
        rows,
        vec![
            ("答：源提问".to_string(), None),
            (
                "R1-PARTIAL 半截正文".to_string(),
                Some(turn::PANEL_STATUS_STEER_INTERRUPTED.to_string())
            ),
        ],
        "停止段无可见正文：恢复必须保持转向标注、且不出现停止标注：{rows:?}"
    );
}

/// 评审 r1 P2-1 现场 2（恢复面）：本轮先有一次只有空白字符的 steer 抢占（live 不落行），
/// 随后无正文续跑段被停止——恢复回落必须跳过不渲染的空白行，标在本轮最后一条可见行上。
#[test]
fn stop_fallback_skips_invisible_steer_rows_on_restore() {
    let fixture = Fixture::new("marks-stop-fallback-whitespace");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let first = "R2-A 本轮已有正文";
    let mut second_request = base.clone();
    second_request.push(super::session::assistant_item(first, None)[0].clone());
    second_request.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    second_request.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": first,
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    let mut third_request = second_request.clone();
    third_request.push(super::session::assistant_item("  ", None)[0].clone());
    third_request.push(steer_user_item("r2-STEER"));
    append_synthetic_turn(
        &path,
        &system,
        &second_request,
        serde_json::json!({"kind": "llm_response", "text": "  "}),
        Some(serde_json::json!({"kind": "turn_steer_interrupted"})),
    );
    append_synthetic_turn(
        &path,
        &system,
        &third_request,
        serde_json::json!({"kind": "llm_response", "text": ""}),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(
        rows,
        vec![
            ("答：源提问".to_string(), None),
            ("R2-A 本轮已有正文".to_string(), Some("stopped".to_string())),
            ("  ".to_string(), None),
        ],
        "停止标注必须落在最后一条可见行、空白行不承接标记：{rows:?}"
    );
}

/// 评审 r1 P2-1 的边界：本轮最后一条可见 assistant 行已被 steer 转向时，停止**不得回退**到
/// 更早的可见行（live 的 `mark_last_assistant_stopped` 只看最后一行，steer 行命中即不标）。
#[test]
fn stop_does_not_reach_back_past_a_steer_marked_tail() {
    let fixture = Fixture::new("marks-no-backoff");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let first = "R3-A 前一段可见正文";
    let partial = "R3-B 被抢占的半截正文";
    let mut request_b = base.clone();
    request_b.push(super::session::assistant_item(first, None)[0].clone());
    request_b.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    request_b.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    let mut request_c = request_b.clone();
    request_c.push(super::session::assistant_item(partial, None)[0].clone());
    request_c.push(steer_user_item("r3-STEER"));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": first,
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &request_b,
        serde_json::json!({"kind": "llm_response", "text": partial}),
        Some(serde_json::json!({"kind": "turn_steer_interrupted"})),
    );
    append_synthetic_turn(
        &path,
        &system,
        &request_c,
        serde_json::json!({"kind": "llm_response", "text": ""}),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(
        rows,
        vec![
            ("答：源提问".to_string(), None),
            ("R3-A 前一段可见正文".to_string(), None),
            (
                "R3-B 被抢占的半截正文".to_string(),
                Some(turn::PANEL_STATUS_STEER_INTERRUPTED.to_string())
            ),
        ],
        "停止必须停在最后一行（转向行），MUST NOT 回退标更早的正文：{rows:?}"
    );
}

/// 评审 r2 P2-3（恢复面）：普通工具轮的空白行（正文 "\n\n" + tool）不承接停止标注；
/// 回落标在本轮最后一条可见行上——与 live 的 `mark_last_assistant_stopped` 同口径。
#[test]
fn restore_stop_skips_whitespace_only_tool_round_rows() {
    let fixture = Fixture::new("r2-restore-whitespace-tool");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let visible = "R2-A 可见正文";
    let mut request_b = base.clone();
    request_b.push(super::session::assistant_item(visible, None)[0].clone());
    request_b.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    request_b.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    let mut request_c = request_b.clone();
    request_c.push(super::session::assistant_item("\n\n", None)[0].clone());
    request_c.push(super::session::function_call_item(
        "c2",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    request_c.push(super::session::function_call_output_item(
        "c2",
        r#"{"ok":true}"#,
    ));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": visible,
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &request_b,
        serde_json::json!({
            "kind": "llm_response",
            "text": "\n\n",
            "tool_calls": [{"id": "c2", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &request_c,
        serde_json::json!({"kind": "llm_response", "text": ""}),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(
        rows,
        vec![
            ("答：源提问".to_string(), None),
            ("R2-A 可见正文".to_string(), Some("stopped".to_string())),
            ("\n\n".to_string(), None),
        ],
        "停止标注必须落在最后一条可见行，空白工具行不承接：{rows:?}"
    );
}

/// 评审 r2 P2-3（恢复面，无可见正文）：本轮没有任何可见 assistant 行（两轮空白工具轮 +
/// 空白正文被停止）⇒ 不落停止标注；被停止响应自身的空白行也不标。
#[test]
fn restore_whitespace_only_stop_turn_has_no_mark() {
    let fixture = Fixture::new("r2-restore-whitespace-stop");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let mut request_b = base.clone();
    request_b.push(super::session::assistant_item("\n\n", None)[0].clone());
    request_b.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    request_b.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    let mut request_c = request_b.clone();
    request_c.push(super::session::assistant_item("\n\n", None)[0].clone());
    request_c.push(super::session::function_call_item(
        "c2",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    request_c.push(super::session::function_call_output_item(
        "c2",
        r#"{"ok":true}"#,
    ));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": "\n\n",
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &request_b,
        serde_json::json!({
            "kind": "llm_response",
            "text": "\n\n",
            "tool_calls": [{"id": "c2", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &request_c,
        serde_json::json!({"kind": "llm_response", "text": "\n\n"}),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert!(
        rows.iter().all(|(_, status)| status.is_none()),
        "没有可见正文被切断 ⇒ 全部 assistant 行都不带标注：{rows:?}"
    );
    assert!(
        rows.iter()
            .all(|(_, status)| status.as_deref() != Some("stopped")),
        "MUST NOT 落「已停止」：{rows:?}"
    );
}

/// 评审 r3 P2-4（恢复面）：被停止段本身只有空白字符、本轮前面有可见正文 ⇒ 按「该响应
/// 无正文」回落到最后一条可见行（与 live 同口径），空白段自身不承接标注。
#[test]
fn restore_whitespace_stop_segment_falls_back_to_visible_row() {
    let fixture = Fixture::new("r3-restore-whitespace-stop-segment");
    let (source, path) = fixture.seed("源提问");
    let system = live_system(&fixture);
    let base = live_input(&fixture);
    let visible = "R3-A 可见正文";
    let mut request_b = base.clone();
    request_b.push(super::session::assistant_item(visible, None)[0].clone());
    request_b.push(super::session::function_call_item(
        "c1",
        "vault_read",
        r#"{"path":"a.md"}"#,
    ));
    request_b.push(super::session::function_call_output_item(
        "c1",
        r#"{"ok":true}"#,
    ));
    append_synthetic_turn(
        &path,
        &system,
        &base,
        serde_json::json!({
            "kind": "llm_response",
            "text": visible,
            "tool_calls": [{"id": "c1", "name": "vault_read", "arguments": "{\"path\":\"a.md\"}"}]
        }),
        None,
    );
    append_synthetic_turn(
        &path,
        &system,
        &request_b,
        serde_json::json!({"kind": "llm_response", "text": "  "}),
        Some(serde_json::json!({"kind": "turn_aborted"})),
    );
    fixture.finish_seed();

    let rows = assistant_rows(&resume_messages(&fixture, &source));
    assert_eq!(
        rows,
        vec![
            ("答：源提问".to_string(), None),
            ("R3-A 可见正文".to_string(), Some("stopped".to_string())),
            ("  ".to_string(), None),
        ],
        "空白停止段按无正文回落，标在最后一条可见行：{rows:?}"
    );
}

/// 评审 r1 P3-1：种子校验的三个子条件各自有区分度（越界 / 非 assistant 位置 / 未知 status
/// 分别由不同条件挡下）——任一校验被删都会让对应子用例红。
#[test]
fn seeded_marks_validate_position_role_and_status() {
    let restored = vec![
        super::session::user_item("问"),
        super::session::assistant_item("答一", None)[0].clone(),
        super::session::assistant_item("答二", None)[0].clone(),
    ];
    let seed = |marks: &[(usize, String)]| vec![jsonl::panel_marks_seed_payload(marks)];
    assert!(
        super::seeded_panel_marks(&seed(&[(9, "stopped".to_string())]), &restored).is_empty(),
        "越界位置必须被挡下"
    );
    assert!(
        super::seeded_panel_marks(&seed(&[(0, "stopped".to_string())]), &restored).is_empty(),
        "非 assistant 位置必须被挡下"
    );
    assert!(
        super::seeded_panel_marks(&seed(&[(1, "not_a_status".to_string())]), &restored).is_empty(),
        "未知 status 必须被挡下"
    );
    assert_eq!(
        super::seeded_panel_marks(&seed(&[(2, "steer_interrupted".to_string())]), &restored),
        vec![(2, turn::PANEL_STATUS_STEER_INTERRUPTED.to_string())],
        "合法种子保留（位置 2 = 第二条 assistant 行）"
    );
}

/// 换入后台会话（`live-<令牌>`）与「新会话 / 恢复历史」同样受未发布批次守卫保护：当前会话有已激活
/// 却未发布的批次时，换入被拒、当前会话与缓冲原样保留；权限恢复后才先发布再换入
/// （change harness-multisession-dec16 评审必修 2：换入曾直接 remove 当前会话，绕过守卫）。
#[test]
fn live_swap_is_blocked_by_the_unpublished_batch_guard() {
    let fixture = Fixture::new("live-swap-guard");
    let (a_src, _) = fixture.seed("A");
    fixture.finish_seed();
    let (b_src, b_path) = fixture.seed("B");
    fixture.finish_seed();
    // A：恢复后起一轮（在途）→ 新会话把它转后台。
    let a = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &a_src)
        .unwrap();
    fixture
        .runtime
        .acquire_turn(&fixture.scope.pinned(a.session_token), &fixture.config)
        .unwrap();
    fixture.runtime.new_session(&fixture.scope).unwrap();
    // B：当前会话，已激活且发布失败（目录被移走）。
    let b = fixture
        .runtime
        .resume_session(&fixture.scope, &fixture.config, &b_src)
        .unwrap();
    let dir = b_path.parent().unwrap().to_path_buf();
    std::fs::remove_dir_all(&dir).unwrap();
    fixture
        .runtime
        .with_session(&fixture.scope, |session| {
            let payload = serde_json::json!({
                "kind": "llm_request",
                "request": {"system": session.system(), "messages": session.input()}
            });
            session.jsonl().record(&payload);
        })
        .unwrap();

    let error = fixture
        .runtime
        .resume_session(
            &fixture.scope,
            &fixture.config,
            &format!("live-{}", a.session_token),
        )
        .expect_err("未发布批次不得被换入后台会话丢弃");
    assert_eq!(error.code, "harness_persistence_unpublished");
    assert_eq!(
        fixture.runtime.session_token_of(&fixture.scope),
        Some(b.session_token),
        "当前会话原样保留"
    );
    assert!(
        fixture
            .runtime
            .residents(&fixture.scope)
            .iter()
            .any(|r| r.token == a.session_token && !r.is_current),
        "后台会话也没被动"
    );

    std::fs::create_dir_all(&dir).unwrap();
    let swapped = fixture
        .runtime
        .resume_session(
            &fixture.scope,
            &fixture.config,
            &format!("live-{}", a.session_token),
        )
        .expect("权限恢复后先发布再换入");
    assert!(swapped.switched);
    let published = dir.join(format!("{}.jsonl", b.session_id));
    assert!(published.exists(), "B 的未发布批次已先发布");
}
