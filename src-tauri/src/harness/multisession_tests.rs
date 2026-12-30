//! 同一 vault 内多会话并行的会话表语义（change harness-multisession-dec16 design D1 / D2）。
//!
//! 判据口径：每条用例都要能在「一个 vault 一个会话槽、命令按 vault 寻址」的旧实现上红——
//! 旧实现下第二个 `acquire_turn` 撞 `harness_busy`、`new_session` 被拒、钉令牌的 scope 没有意义。

use super::{decorate_with_residents, Resident, Runtime, VaultScope};
use crate::config;
use crate::fs_io::IgnorePolicy;
use crate::test_support::{xdg_test_lock, XdgLock};
use std::path::PathBuf;

struct Fixture {
    root: PathBuf,
    scope: VaultScope,
    config: config::HarnessConfig,
    runtime: Runtime,
    _xdg: XdgLock,
}

impl Fixture {
    fn new(name: &str) -> Self {
        let lock = xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-multisession-{name}-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        lock.set_config_home(root.join("xdg"));
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-multisession".to_string(),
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
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

/// A 在途时新建 B：B 能发送，A 留在后台；不同会话互不 busy，同一会话仍互斥。
#[test]
fn different_sessions_run_in_parallel_same_session_stays_exclusive() {
    let f = Fixture::new("parallel");
    let a = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.new_session(&f.scope).unwrap();
    let b = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    assert_ne!(a, b, "两个会话必须是两个令牌");

    let pinned_a = f.scope.pinned(a);
    let pinned_b = f.scope.pinned(b);
    for (name, scope) in [("A", &pinned_a), ("B", &pinned_b)] {
        let error = f
            .runtime
            .acquire_turn(scope, &f.config)
            .expect_err("同一会话第二次发送必须被拒");
        assert_eq!(error.code, "harness_busy", "{name}");
    }
    assert!(f.runtime.session_busy(&pinned_a) && f.runtime.session_busy(&pinned_b));

    // 释放 A 后 A 可再次发送，B 不受影响。
    f.runtime.release_turn(&pinned_a);
    assert!(!f.runtime.session_busy(&pinned_a));
    assert!(f.runtime.session_busy(&pinned_b));
    f.runtime.acquire_turn(&pinned_a, &f.config).unwrap();
}

/// 钉了令牌的命令不回落到当前会话：未知 / 已被替换的令牌是 `harness_session_unknown`。
#[test]
fn pinned_unknown_token_never_falls_back_to_current_session() {
    let f = Fixture::new("unknown");
    let current = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.release_turn(&f.scope.pinned(current));

    let bogus = f.scope.pinned(current + 1000);
    let error = f
        .runtime
        .acquire_turn(&bogus, &f.config)
        .expect_err("未知令牌不得新建会话");
    assert_eq!(error.code, "harness_session_unknown");
    let error = f.runtime.with_session(&bogus, |_| ()).unwrap_err();
    assert_eq!(error.code, "harness_session_unknown");
    // 未钉令牌（当前会话）不受影响，且没有被 bogus 的失败新建出第二个会话。
    assert_eq!(f.runtime.residents(&f.scope).len(), 1);

    // 空闲会话被「新会话」替换后，旧令牌失效（空闲会话退出内存）。
    f.runtime.new_session(&f.scope).unwrap();
    let error = f
        .runtime
        .with_session(&f.scope.pinned(current), |_| ())
        .unwrap_err();
    assert_eq!(error.code, "harness_session_unknown");
}

/// 驻留集：只有在途 / 排队 / 待批的会话切走后留在后台；空闲会话退出内存。
#[test]
fn only_busy_sessions_stay_resident_after_switching_away() {
    let f = Fixture::new("resident");
    let idle = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.release_turn(&f.scope.pinned(idle));
    f.runtime.new_session(&f.scope).unwrap();
    assert!(
        f.runtime.residents(&f.scope).is_empty(),
        "空闲会话切走即退出内存"
    );

    let busy = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.new_session(&f.scope).unwrap();
    let residents = f.runtime.residents(&f.scope);
    assert_eq!(residents.len(), 1);
    assert_eq!(residents[0].token, busy);
    assert!(residents[0].busy && !residents[0].is_current);
}

/// 后台会话的命令按令牌寻址：停止作用于被钉的会话，不是当前会话。
#[test]
fn abort_targets_the_pinned_background_session() {
    let f = Fixture::new("abort");
    let a = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.new_session(&f.scope).unwrap();
    let b = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();

    f.runtime.request_abort(&f.scope.pinned(a)).unwrap();
    let a_aborted = f
        .runtime
        .with_session(&f.scope.pinned(a), |s| s.abort_requested())
        .unwrap();
    let b_aborted = f
        .runtime
        .with_session(&f.scope.pinned(b), |s| s.abort_requested())
        .unwrap();
    assert!(a_aborted, "被钉的 A 收到停止");
    assert!(!b_aborted, "当前会话 B 不受影响");
}

/// 清单：未发布文件的在途会话补一行 `live-<令牌>`，排在最前；已发布文件的行带令牌。
#[test]
fn list_rows_carry_tokens_and_unpublished_busy_sessions_get_a_row() {
    let mut rows = vec![super::session::SessionSummary {
        session_id: "s1700000000000-abcdef".into(),
        first_user_text: Some("旧会话".into()),
        ts: Some(1),
        title: None,
        last_activity_ts: Some(1),
        session_token: None,
        busy: None,
        waiting: None,
    }];
    decorate_with_residents(
        &mut rows,
        vec![
            Resident {
                token: 7,
                file_id: Some("s1700000000000-abcdef".into()),
                busy: false,
                waiting: 0,
                is_current: true,
                title: None,
                first_user_text: None,
            },
            Resident {
                token: 9,
                file_id: None,
                busy: true,
                waiting: 0,
                is_current: false,
                title: Some("排队中的会话".into()),
                first_user_text: Some("第一句".into()),
            },
            Resident {
                token: 11,
                file_id: None,
                busy: false,
                waiting: 0,
                is_current: false,
                title: None,
                first_user_text: None,
            },
        ],
    );
    assert_eq!(rows.len(), 2, "空闲且无文件的驻留会话不补行");
    assert_eq!(rows[0].session_id, "live-9");
    assert_eq!(rows[0].session_token, Some(9));
    assert_eq!(rows[1].session_token, Some(7));
}

/// 点击清单里的 live 行：后台在途会话换入当前，原当前（在途）转后台——不 fork、不新增会话。
#[test]
fn live_row_swaps_background_and_current_without_forking() {
    let f = Fixture::new("promote");
    let a = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.new_session(&f.scope).unwrap();
    let b = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();

    let info = f
        .runtime
        .resume_session(&f.scope, &f.config, &format!("live-{a}"))
        .expect("live 行直接换入");
    assert!(info.switched);
    assert_eq!(info.session_token, a);
    let residents = f.runtime.residents(&f.scope);
    assert_eq!(residents.len(), 2, "没有 fork 出第三个会话");
    assert!(residents.iter().find(|r| r.token == a).unwrap().is_current);
    assert!(!residents.iter().find(|r| r.token == b).unwrap().is_current);
    // 当前会话的未钉令牌命令现在作用于 A。
    assert_eq!(f.runtime.session_token_of(&f.scope), Some(a));

    // 再点自己：直切，零副作用。
    let again = f
        .runtime
        .resume_session(&f.scope, &f.config, &format!("live-{a}"))
        .unwrap();
    assert!(!again.switched);

    let error = f
        .runtime
        .resume_session(&f.scope, &f.config, "live-999999")
        .expect_err("不存在的令牌");
    assert_eq!(error.code, "harness_session_unknown");
}

/// 切到后台会话时，空闲的原当前会话照旧退出内存（驻留集只留必要会话）。
#[test]
fn promoting_a_background_session_drops_the_idle_former_current() {
    let f = Fixture::new("promote-idle");
    let a = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.new_session(&f.scope).unwrap();
    let b = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    f.runtime.release_turn(&f.scope.pinned(b));
    f.runtime
        .resume_session(&f.scope, &f.config, &format!("live-{a}"))
        .unwrap();
    let residents = f.runtime.residents(&f.scope);
    assert_eq!(residents.len(), 1, "空闲的 B 退出内存");
    assert_eq!(residents[0].token, a);
}

/// 两个会话各有一张待批卡：A 的采纳只送到 A 的等待者，B 的卡原样待批、通道无信号；
/// 两张卡的 id 不撞（批准序号是运行时级的，不按会话从 0 起）。
#[test]
fn approving_in_one_session_never_reaches_the_other_sessions_waiter() {
    use super::approval::{ApprovalRequest, ApprovalSignal};
    let f = Fixture::new("approve-routing");
    let a = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    let (tx_a, rx_a) = std::sync::mpsc::channel();
    let id_a = f
        .runtime
        .park_approval(
            &f.scope.pinned(a),
            ApprovalRequest::new("vault_delete".into(), None, None, None, None, tx_a),
        )
        .unwrap();
    f.runtime.new_session(&f.scope).unwrap();
    let b = f.runtime.acquire_turn(&f.scope, &f.config).unwrap();
    let (tx_b, rx_b) = std::sync::mpsc::channel();
    let id_b = f
        .runtime
        .park_approval(
            &f.scope.pinned(b),
            ApprovalRequest::new("vault_delete".into(), None, None, None, None, tx_b),
        )
        .unwrap();
    assert_ne!(id_a, id_b, "两张待批卡的 id 不得相同");

    // harness_approve 的寻址：令牌钉 A。
    f.runtime
        .with_session(&f.scope.pinned(a), |s| {
            s.resolve_approval(&id_a, true, None)
        })
        .unwrap()
        .unwrap();
    assert!(matches!(
        rx_a.try_recv(),
        Ok(ApprovalSignal::Decided(d)) if d.approved
    ));
    assert!(rx_b.try_recv().is_err(), "B 的等待者不得收到 A 的决定");
    let b_pending = f
        .runtime
        .with_session(&f.scope.pinned(b), |s| s.pending_ids())
        .unwrap();
    assert_eq!(b_pending, vec![id_b.clone()], "B 的卡仍待批");
    // 错投：拿 A 的 id 对 B 采纳必须找不到，不得误决 B 的卡。
    let err = f
        .runtime
        .with_session(&f.scope.pinned(b), |s| {
            s.resolve_approval(&id_a, true, None)
        })
        .unwrap()
        .unwrap_err();
    assert_eq!(err.code, "approval_not_found");
    assert!(rx_b.try_recv().is_err());
}
