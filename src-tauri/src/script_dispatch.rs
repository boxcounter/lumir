//! 脚本不占用模型会话。只有守护线程写运行记录，执行线程只做检查、启动与等待。
//! 同一发送者按序送达 Ready → Spawned → Finished。准入失败可直接送 Finished。
use super::{
    config, cron, logging, CronMessage, CronRunResult, CronRunner, CronRuntime, InflightRun,
    ScheduledTask, ScriptStore,
};
use cron::script_approvals::{NetworkTier, ScriptLease};
use cron::script_runner::{
    self as runner, DeniedPath, LoadReconcile, ScriptFailureCode, ScriptTarget,
};
use cron::{
    FailureReason as Reason, RunSource, ScriptCapabilities, ScriptNet, ScriptOutcome, Trigger,
};
use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::sync::mpsc;
use std::time::Instant;
use tauri::Manager;

pub(super) enum Event {
    Ready(String, ScriptCapabilities, mpsc::Sender<bool>),
    Spawned(String),
    Finished(String, Result<ScriptOutcome, Reason>),
}

#[derive(Default)]
pub(super) struct Jobs {
    running: HashMap<String, Job>,
    blocked: BTreeSet<String>,
    rejected: HashMap<String, (String, Reason)>,
    unavailable: bool,
}

struct Job {
    scheduled: ScheduledTask,
    trigger: Trigger,
    moment: Option<String>,
    missed: Option<u64>,
    retry: bool,
    vault: Option<String>,
    caps: Option<ScriptCapabilities>,
    spawned: bool,
    previous: Option<String>,
    started: Instant,
}

impl Job {
    fn source(&self) -> RunSource {
        match self.trigger {
            Trigger::Manual => RunSource::Manual,
            Trigger::Click => RunSource::Click,
            _ => RunSource::Scheduled,
        }
    }

    fn current(&self, tasks: &[ScheduledTask]) -> bool {
        tasks
            .iter()
            .any(|s| s.task == self.scheduled.task && s.vault_root == self.scheduled.vault_root)
    }

    fn attempt(&self) -> cron::ScriptAttempt<'_> {
        cron::ScriptAttempt {
            task: &self.scheduled.task.id,
            source: self.source(),
            started_at: cron::unix_millis(),
            retry: self.retry,
            missed: self.missed,
            vault: self.vault.as_deref(),
        }
    }

    fn spawned(&mut self, state: &mut cron::CronState) {
        if self.spawned {
            return;
        }
        let Some(caps) = self.caps.take() else {
            return;
        };
        let id = &self.scheduled.task.id;
        state.record_script_start(self.attempt(), caps);
        if let Some(moment) = &self.moment {
            self.previous = state.last_fired(id).map(str::to_owned);
            state.mark_fired(id, moment);
        }
        self.spawned = true;
    }

    fn settle(
        &self,
        state: &mut cron::CronState,
        result: Result<ScriptOutcome, Reason>,
    ) -> Option<Reason> {
        let id = &self.scheduled.task.id;
        match result {
            Ok(outcome) if self.spawned => {
                let reason = outcome.failure;
                state.record_script_finish(id, outcome);
                reason
            }
            other => {
                let reason = other.err().unwrap_or(Reason::SandboxUnavailable);
                if self.spawned {
                    // sandbox-exec 进程已创建，却未能启动脚本。不能消耗调度时刻。
                    if let Some(moment) = &self.moment {
                        if state.last_fired(id) == Some(moment.as_str()) {
                            if let Some(record) = state.tasks.get_mut(id) {
                                record.last_fired.clone_from(&self.previous);
                            }
                        }
                    }
                    state.record_script_finish(
                        id,
                        ScriptOutcome {
                            exit_code: None,
                            duration_ms: None,
                            failure: Some(reason),
                            denied_path: None,
                        },
                    );
                } else {
                    state.record_script_not_started(self.attempt(), reason, self.caps.clone());
                }
                Some(reason)
            }
        }
    }
}

impl Jobs {
    /// 失效的授权可在下次拉取时重新核实，但同一时刻同一拒绝不应刷屏。
    /// 手动、点击与实际已经启动过的进程始终保留独立回执。
    fn repeated_rejection(&mut self, job: &Job, result: &Result<ScriptOutcome, Reason>) -> bool {
        let id = &job.scheduled.task.id;
        let (Some(moment), Err(reason), false) = (&job.moment, result, job.spawned) else {
            self.rejected.remove(id);
            return false;
        };
        let rejection = (moment.clone(), *reason);
        if self.rejected.get(id) == Some(&rejection) {
            return true;
        }
        self.rejected.insert(id.clone(), rejection);
        false
    }

    pub(super) fn busy(&self, id: &str) -> bool {
        self.running.values().any(|job| job.scheduled.task.id == id)
    }

    pub(super) fn load(app: &tauri::AppHandle, tasks: &[ScheduledTask], fallback: bool) -> Self {
        let mut jobs = Self::default();
        // 全局配置解析失败并非删除所有任务。
        if !fallback {
            jobs.reconcile(app, tasks);
        }
        jobs
    }

    /// 调用方持有管理事务锁；在下一次派发前，即使暂停的任务也必须同步撤权。
    pub(super) fn reconcile(&mut self, app: &tauri::AppHandle, tasks: &[ScheduledTask]) {
        self.blocked.clear();
        self.unavailable = true;
        let state = app.state::<ScriptStore>();
        let Ok(store) = state.inner() else {
            return;
        };
        let scripts = tasks
            .iter()
            .filter(|s| s.task.executor == config::CronExecutor::Script);
        let live: BTreeSet<_> = scripts.clone().map(|s| s.task.id.as_str()).collect();
        self.rejected.retain(|id, _| live.contains(id.as_str()));
        if store.retain_scripts(&live).is_err() {
            logging::config_warning("cron", "撤销失效脚本授权失败，本轮不运行脚本");
            return;
        }
        self.unavailable = false;
        for s in scripts {
            let root = Path::new(&s.vault_root);
            let Ok(Some(vault)) = crate::vault_registry::find_registered(root) else {
                continue;
            };
            let target = ScriptTarget {
                root,
                stable_id: &vault.id,
            };
            if matches!(
                runner::reconcile_on_load(&s.task, &target, store),
                LoadReconcile::PersistFailed | LoadReconcile::Corrupt
            ) {
                self.blocked.insert(s.task.id.clone());
            }
        }
    }
}

fn reason(code: ScriptFailureCode) -> Reason {
    match code {
        ScriptFailureCode::ExitNonzero => Reason::ExitNonzero,
        ScriptFailureCode::Timeout => Reason::Timeout,
        ScriptFailureCode::WriteOutOfScope => Reason::WriteOutOfScope,
        ScriptFailureCode::SandboxUnavailable => Reason::SandboxUnavailable,
        ScriptFailureCode::PolicyInvalid => Reason::PolicyInvalid,
        ScriptFailureCode::ScriptMissing => Reason::ScriptMissing,
        ScriptFailureCode::ScriptUnreadable => Reason::ScriptUnreadable,
        ScriptFailureCode::FingerprintMismatch => Reason::FingerprintMismatch,
        ScriptFailureCode::ApprovalRequiredForScript => Reason::ApprovalRequiredForScript,
        ScriptFailureCode::Forbidden => Reason::Forbidden,
        ScriptFailureCode::SandboxLevelUnsupported => Reason::SandboxLevelUnsupported,
        ScriptFailureCode::VaultUnavailable => Reason::Vault,
    }
}

fn execute(
    app: &tauri::AppHandle,
    id: &str,
    scheduled: &ScheduledTask,
) -> Result<ScriptOutcome, Reason> {
    let _lease = ScriptLease::acquire(&scheduled.task.id).ok_or(Reason::Busy)?;
    let state = app.state::<ScriptStore>();
    let store = state
        .inner()
        .as_ref()
        .map_err(|_| Reason::ApprovalRequiredForScript)?;
    let runtime = app.state::<CronRuntime>();
    let root = Path::new(&scheduled.vault_root);
    let vault = super::dispatch_target(root).map_err(|skip| match skip {
        cron::SkipReason::PolicyInvalid => Reason::PolicyInvalid,
        _ => Reason::Vault,
    })?;
    let target = ScriptTarget {
        root,
        stable_id: &vault.id,
    };
    let ready = |digest: &str, dirs: &[String], network| {
        let caps = ScriptCapabilities {
            script_sha256: digest.to_owned(),
            write_dirs: dirs.to_vec(),
            net: match network {
                NetworkTier::Offline => ScriptNet::Offline,
                NetworkTier::OutboundUnrestricted => ScriptNet::OutboundUnrestricted,
            },
        };
        // 重新加载、暂停和删除由同一个调度线程按消息顺序处理。
        let (tx, rx) = mpsc::channel();
        runtime.send(CronMessage::Script(Event::Ready(id.to_owned(), caps, tx)));
        rx.recv_timeout(std::time::Duration::from_secs(10))
            .unwrap_or(false)
    };
    let spawned = || runtime.send(CronMessage::Script(Event::Spawned(id.to_owned())));
    let result = runner::run_script(&scheduled.task, &target, store, &|| false, &ready, &spawned);
    let failure = result.failure.map(|failure| reason(failure.code));
    if !result.started || !cron::script_reaches_terminal(failure) {
        return Err(failure.unwrap_or(Reason::SandboxUnavailable));
    }
    Ok(ScriptOutcome {
        exit_code: result.exit_code,
        duration_ms: Some(result.duration_ms),
        failure,
        denied_path: result.denied_path.map(|path| match path {
            DeniedPath::Relative(path) => path,
            DeniedPath::OutsideVault => cron::OUTSIDE_VAULT.to_owned(),
        }),
    })
}

impl CronRunner {
    pub(super) fn start_script(
        &mut self,
        scheduled: &ScheduledTask,
        trigger: Trigger,
        dispatch: Option<&cron::Dispatch>,
        retry: bool,
    ) {
        let id = &scheduled.task.id;
        if self.scripts.busy(id)
            || self.inflight.values().any(|r| &r.task == id)
            || self.admitting.values().any(|r| &r.task == id)
        {
            return;
        }
        let run_id = cron::new_run_id();
        self.scripts.running.insert(
            run_id.clone(),
            Job {
                scheduled: scheduled.clone(),
                trigger,
                retry,
                moment: dispatch.map(|d| d.moment.key()),
                missed: dispatch.map(|d| d.missed),
                vault: Self::cross_vault_name(&self.app, &scheduled.vault_root),
                caps: None,
                spawned: false,
                previous: None,
                started: Instant::now(),
            },
        );
        if self.scripts.unavailable || self.scripts.blocked.contains(id) {
            self.script_event(Event::Finished(
                run_id,
                Err(Reason::ApprovalRequiredForScript),
            ));
            return;
        }
        let app = self.app.clone();
        let job_id = run_id.clone();
        let task = scheduled.clone();
        let worker = std::thread::Builder::new()
            .name("lumir-cron-script".into())
            .spawn(move || {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    execute(&app, &job_id, &task)
                }))
                .unwrap_or(Err(Reason::SandboxUnavailable));
                app.state::<CronRuntime>()
                    .send(CronMessage::Script(Event::Finished(job_id, result)));
            });
        if worker.is_err() {
            self.script_event(Event::Finished(run_id, Err(Reason::SandboxUnavailable)));
        }
    }

    pub(super) fn script_event(&mut self, event: Event) {
        match event {
            Event::Ready(id, caps, ack) => {
                let Some(job) = self.scripts.running.get_mut(&id) else {
                    return;
                };
                let current = job.current(&self.tasks)
                    && !self.scripts.unavailable
                    && !self.scripts.blocked.contains(&job.scheduled.task.id);
                if current {
                    job.caps = Some(caps);
                }
                let _ = ack.send(current);
            }
            Event::Spawned(id) => {
                let Some(job) = self.scripts.running.get_mut(&id) else {
                    return;
                };
                job.spawned(&mut self.state);
                logging::cron_run_started(
                    &job.scheduled.task.id,
                    job.trigger.as_str(),
                    "script",
                    None,
                );
                self.persist_state();
                self.emit_indicator();
            }
            Event::Finished(id, result) => {
                let Some(job) = self.scripts.running.remove(&id) else {
                    return;
                };
                let task = &job.scheduled.task;
                if !job.current(&self.tasks) && !job.spawned {
                    if job.trigger == Trigger::Click {
                        self.clicked_today.remove(&task.id);
                    }
                    return;
                }
                if result.is_err() {
                    if let Some(moment) = &job.moment {
                        self.skipped_moment.insert(task.id.clone(), moment.clone());
                    }
                    if job.trigger == Trigger::Click {
                        self.clicked_today.remove(&task.id);
                    }
                }
                if self.scripts.repeated_rejection(&job, &result) {
                    return;
                }

                let failure = job.settle(&mut self.state, result);
                let run = InflightRun {
                    task: task.id.clone(),
                    name: task.name.clone(),
                    delivery: task.delivery,
                    trigger: job.trigger,
                    started: job.started,
                    session_id: None,
                };
                self.publish_result(
                    &run,
                    CronRunResult {
                        run_id: id,
                        ok: failure.is_none(),
                        session_id: None,
                        error: failure.map(|r| r.as_str().to_owned()),
                    },
                    None,
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cron::{CronState, RunStatus};
    const ID: &str = "scheduled-script";
    const OLD: &str = "2026-12-24 08:00";
    const SLOT: &str = "2026-12-24 09:00";

    fn job(trigger: Trigger) -> Job {
        let item = serde_json::json!({"id": ID, "name":"晨间任务", "vault":"/tmp/synthetic-vault", "at":"09:00",
            "executor":"script", "script":"hello.sh", "write_dirs":[], "net_hosts":[], "delivery":"silent-run"});
        let task = config::validate_cron_task(&item, "task", &str::to_string, &[], &[])
            .unwrap()
            .task;
        let scheduled = cron::schedule_of(&[task]).0.remove(0);
        Job {
            scheduled,
            trigger,
            moment: (trigger == Trigger::Timer).then(|| SLOT.to_owned()),
            missed: Some(2),
            retry: false,
            vault: Some("Other".into()),
            caps: Some(ScriptCapabilities {
                script_sha256: "a".repeat(64),
                write_dirs: vec![],
                net: ScriptNet::Offline,
            }),
            spawned: false,
            previous: None,
            started: Instant::now(),
        }
    }

    #[test]
    fn pull_rechecks_without_repeating_the_same_failure_notice() {
        let mut jobs = Jobs::default();
        let mut run = job(Trigger::Timer);
        let rejected = Err(Reason::FingerprintMismatch);
        assert!(!jobs.repeated_rejection(&run, &rejected));
        run.trigger = Trigger::Focus;
        assert!(jobs.repeated_rejection(&run, &rejected));
        assert!(!jobs.repeated_rejection(&run, &Err(Reason::ScriptMissing)));
        run.moment = Some("2026-12-24 10:00".into());
        assert!(!jobs.repeated_rejection(&run, &Err(Reason::ScriptMissing)));
        assert!(!jobs.repeated_rejection(&job(Trigger::Manual), &rejected));
        assert!(!jobs.repeated_rejection(&job(Trigger::Click), &rejected));
    }

    #[test]
    fn only_accepted_scheduled_scripts_consume_a_slot() {
        for trigger in [Trigger::Timer, Trigger::Manual, Trigger::Click] {
            let mut state = CronState::default();
            state.mark_fired(ID, OLD);
            let mut run = job(trigger);
            run.spawned(&mut state);
            run.spawned(&mut state);
            assert_eq!(state.runs[ID].len(), 1);
            assert_eq!(state.runs[ID][0].status, RunStatus::InFlight);
            assert_eq!(
                state.last_fired(ID),
                Some(if trigger == Trigger::Timer { SLOT } else { OLD })
            );
            let result = ScriptOutcome {
                exit_code: Some(7),
                duration_ms: Some(37),
                failure: Some(Reason::ExitNonzero),
                denied_path: None,
            };
            assert_eq!(
                run.settle(&mut state, Ok(result)),
                Some(Reason::ExitNonzero)
            );
            let row = &state.runs[ID][0];
            assert_eq!(row.source, run.source());
            assert_eq!(row.status, RunStatus::Failed);
            assert_eq!(row.script.as_ref().unwrap().exit_code, Some(7));
            assert_eq!(row.session_id, None);
            assert_eq!(
                state.last_fired(ID),
                Some(if trigger == Trigger::Timer { SLOT } else { OLD })
            );
        }
    }

    #[test]
    fn rejected_launch_preserves_the_previous_high_water_mark() {
        for spawned in [false, true] {
            let mut state = CronState::default();
            state.mark_fired(ID, OLD);
            let mut run = job(Trigger::Timer);
            if spawned {
                run.spawned(&mut state);
            }
            run.settle(&mut state, Err(Reason::SandboxUnavailable));
            assert_eq!(state.last_fired(ID), Some(OLD));
            assert_eq!(state.runs[ID].len(), 1);
            assert_eq!(
                state.runs[ID][0].failure,
                Some(cron::script_failure(Reason::SandboxUnavailable))
            );
        }
    }

    #[test]
    fn admission_observes_pause_removal_and_configuration_replacement() {
        let run = job(Trigger::Timer);
        let mut tasks = vec![run.scheduled.clone()];
        assert!(run.current(&tasks));
        tasks[0].task.paused = true;
        assert!(!run.current(&tasks));
        tasks[0].task.paused = false;
        tasks[0].task.net_hosts.push("example.invalid".into());
        assert!(!run.current(&tasks));
        assert!(!run.current(&[]));
    }
}
