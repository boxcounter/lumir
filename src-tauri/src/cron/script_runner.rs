//! 脚本任务的同步运行器（change add-cron-script-executor-dec22 tasks 3.1–3.6 / 4.3–4.5）。
//!
//! 输入：任务配置意图、目标库身份与路径、宿主授权记录；输出：不含脚本输出与绝对路径的自包含
//! [ScriptOutcome]。本模块不接调度、不写 last_fired、不写运行记录、不管批准——这些归调用方。
//!
//! # 判定短路
//! 运行器不调用 decide_layers、不调审查模型、不进批准闸；只跑 command_rules::evaluate 的 forbid
//! 判定（review 结论被忽略，MUST NOT 接受 escalate）。
//!
//! # 执行的是批准并核验的内容
//! 授权记录（脚本指纹 / 解释器 / 参数 / 写根 / 网络档）是唯一权限来源；沙箱写根与网络档取自
//! 授权记录的生效快照，而不是可手改的配置意图。合同是「逐次运行前核验」：发起前最后一次复验
//! 指纹与授权版本，再交 on_ready 终审，随后按 argv 原样路径（ADR）交解释器。**不承诺**抵抗同一
//! OS 用户在沙箱外于核验与解释器打开文件之间改写脚本（解释器按路径二次打开，无只读句柄 / stdin
//! 可钉字节）；沙箱内命令与 agent 写工具改不了 .lumir/。执行期间禁止重写同一任务脚本由宿主
//! 通道守卫（调用方负责）。事后复验（content_changed_during_run）只是诊断信号，不是防线。
//!
//! # 输出只进诊断通道
//! stdout / stderr 在本模块内丢弃，ScriptOutcome 不含输出，也不含绝对路径。

use std::path::{Path, PathBuf};

use crate::config::{CronExecutor, CronTask};
use crate::cron::script_approvals::{
    ApprovalRecord, CheckOutcome, NetworkTier, ObservedScript, ScriptApprovals, StoreError,
};
use crate::harness::command_rules::{self, CommandVerdict};
use crate::harness::sandbox::{
    canonicalize_lenient, default_backend, NetworkMode, SandboxBackend, SandboxLevel, SandboxSpec,
};
use crate::harness::sandbox_spec;
use crate::harness::tools::{cli_interpreter_available, cli_run_sandboxed_notify, ToolContext};
use crate::policy::{Policy, SandboxMode};

use crate::fs_io::script_files;

/// 目标库：根路径与稳定 id（由调用方按统一 vault 作用域构造点给出）。
#[derive(Debug, Clone, Copy)]
pub struct ScriptTarget<'a> {
    pub root: &'a Path,
    pub stable_id: &'a str,
}

/// 失败发生的步骤（两级归类的第一级）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptStep {
    /// 未发起。
    Start,
    /// 脚本执行（进程已起）。
    Run,
}

/// 失败原因码（任务 4.2 闭集合）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptFailureCode {
    ExitNonzero,
    Timeout,
    WriteOutOfScope,
    SandboxUnavailable,
    PolicyInvalid,
    ScriptMissing,
    ScriptUnreadable,
    FingerprintMismatch,
    ApprovalRequiredForScript,
    Forbidden,
    SandboxLevelUnsupported,
    /// 目标 vault 不可用（调用方映射到现行原因码 vault）。
    VaultUnavailable,
}

impl ScriptFailureCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ExitNonzero => "exit_nonzero",
            Self::Timeout => "timeout",
            Self::WriteOutOfScope => "write_out_of_scope",
            Self::SandboxUnavailable => "sandbox_unavailable",
            Self::PolicyInvalid => "policy_invalid",
            Self::ScriptMissing => "script_missing",
            Self::ScriptUnreadable => "script_unreadable",
            Self::FingerprintMismatch => "fingerprint_mismatch",
            Self::ApprovalRequiredForScript => "approval_required_for_script",
            Self::Forbidden => "forbidden",
            Self::SandboxLevelUnsupported => "sandbox_level_unsupported",
            Self::VaultUnavailable => "vault_unavailable",
        }
    }

    pub fn step(self) -> ScriptStep {
        match self {
            Self::ExitNonzero | Self::Timeout | Self::WriteOutOfScope => ScriptStep::Run,
            _ => ScriptStep::Start,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScriptFailure {
    pub step: ScriptStep,
    pub code: ScriptFailureCode,
}

impl ScriptFailure {
    fn of(code: ScriptFailureCode) -> Self {
        Self {
            step: code.step(),
            code,
        }
    }
}

/// 被拒写入路径（不落绝对路径）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeniedPath {
    /// 目标 vault 内的相对路径。
    Relative(String),
    /// 目标 vault 之外。
    OutsideVault,
}

/// 当次生效的能力清单（库内相对路径，"." = 库根）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EffectiveScope {
    pub write_dirs: Vec<String>,
    pub network: NetworkTier,
}

/// 一次运行的自包含结论：不含 stdout / stderr，不含绝对路径。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScriptOutcome {
    /// 进程是否已发起（决定调用方是否写 last_fired）。
    pub started: bool,
    pub failure: Option<ScriptFailure>,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    /// 发起前核验过的脚本指纹。
    pub fingerprint: Option<String>,
    /// 授权后生效的能力清单。
    pub scope: Option<EffectiveScope>,
    pub denied_path: Option<DeniedPath>,
    /// 运行结束后复验发现脚本正文已变（诊断信号；本次运行已发生）。
    pub content_changed_during_run: bool,
}

impl ScriptOutcome {
    fn empty() -> Self {
        Self {
            started: false,
            failure: None,
            exit_code: None,
            duration_ms: 0,
            fingerprint: None,
            scope: None,
            denied_path: None,
            content_changed_during_run: false,
        }
    }

    fn start_fail(mut self, code: ScriptFailureCode) -> Self {
        self.failure = Some(ScriptFailure::of(code));
        self
    }

    pub fn succeeded(&self) -> bool {
        self.started && self.failure.is_none()
    }
}

/// 沙箱环境注入点：生产取注册表与配置目录真源，测试注入合成值。
pub(crate) struct RunEnv<'a> {
    pub backend: &'a dyn SandboxBackend,
    pub registry: Result<Vec<PathBuf>, String>,
    pub config_dirs: Vec<PathBuf>,
    pub skip_interpreter_check: bool,
}

/// 运行一条脚本任务（同步阻塞，直到进程组结束或超时）。on_ready 在最后一次核验之后、发起之前
/// 调用（指纹、库内相对写根、网络档），返回 false ⇒ 不发起。
pub fn run_script(
    task: &CronTask,
    target: &ScriptTarget<'_>,
    approvals: &ScriptApprovals,
    aborted: &dyn Fn() -> bool,
    on_ready: &dyn Fn(&str, &[String], NetworkTier) -> bool,
    on_started: &dyn Fn(),
) -> ScriptOutcome {
    let env = RunEnv {
        backend: default_backend(),
        registry: sandbox_spec::registered_roots().map_err(|error| error.user_message()),
        config_dirs: sandbox_spec::sandbox_config_dirs(),
        skip_interpreter_check: false,
    };
    run_script_in(task, target, approvals, aborted, on_ready, on_started, &env)
}

pub(crate) fn run_script_in(
    task: &CronTask,
    target: &ScriptTarget<'_>,
    approvals: &ScriptApprovals,
    aborted: &dyn Fn() -> bool,
    on_ready: &dyn Fn(&str, &[String], NetworkTier) -> bool,
    on_started: &dyn Fn(),
    env: &RunEnv<'_>,
) -> ScriptOutcome {
    use ScriptFailureCode as C;
    let mut out = ScriptOutcome::empty();
    if task.executor != CronExecutor::Script {
        return out.start_fail(C::PolicyInvalid);
    }
    // 1 目标 vault。
    let Ok(vault) = std::fs::canonicalize(target.root) else {
        return out.start_fail(C::VaultUnavailable);
    };
    if !vault.is_dir() {
        return out.start_fail(C::VaultUnavailable);
    }
    // 2 策略与沙箱级别：只在 strict 下运行。
    let Ok(policy) = Policy::load(&vault) else {
        return out.start_fail(C::PolicyInvalid);
    };
    if policy.sandbox_mode() != SandboxMode::Strict {
        return out.start_fail(C::SandboxLevelUnsupported);
    }
    // 3 forbid 短路（review 结论忽略，不接受 escalate）。
    let Ok(script_rel) = script_files::script_rel(&task.script) else {
        return out.start_fail(C::ScriptUnreadable);
    };
    let interpreter = task.interpreter.as_str();
    let mut argv = vec![interpreter.to_string(), script_rel.clone()];
    argv.extend(task.script_args.iter().cloned());
    if let CommandVerdict::Forbid { .. } = command_rules::evaluate(&argv, policy.commands()) {
        return out.start_fail(C::Forbidden);
    }
    // 4 写根（意图）规范化。
    let Some(intent_roots) = canonical_write_roots(&vault, &task.write_dirs) else {
        return out.start_fail(C::PolicyInvalid);
    };
    // 5 脚本正文指纹。
    let fingerprint = match script_fingerprint(&vault, &task.script) {
        Ok(value) => value,
        Err(code) => return out.start_fail(code),
    };
    // 6 授权校验。
    let vault_text = vault.to_string_lossy().to_string();
    let network = NetworkTier::from_hosts(&task.net_hosts);
    macro_rules! observed {
        ($fp:expr, $ver:expr) => {
            make_observed(
                task,
                target.stable_id,
                &vault_text,
                $fp,
                &intent_roots,
                network,
                $ver,
            )
        };
    }
    let record = match approvals.check(&observed!(&fingerprint, None)) {
        Ok(CheckOutcome::Approved { record, .. }) => record,
        Ok(CheckOutcome::ContentChanged) => return out.start_fail(C::FingerprintMismatch),
        Ok(_) | Err(_) => return out.start_fail(C::ApprovalRequiredForScript),
    };
    out.fingerprint = Some(fingerprint.clone());
    let scope = effective_scope(&vault, &record);
    out.scope = Some(scope.clone());
    // 7 沙箱 spec：写根与网络取自授权记录的生效快照。
    let spec = match build_spec(&vault, &policy, &record, env) {
        Ok(spec) => spec,
        Err(code) => return out.start_fail(code),
    };
    // 8 发起前最后一次核验：指纹再算一遍 + 授权版本不得陈旧。
    match script_fingerprint(&vault, &task.script) {
        Ok(again) if again == fingerprint => {}
        Ok(_) => return out.start_fail(C::FingerprintMismatch),
        Err(code) => return out.start_fail(code),
    }
    match approvals.check(&observed!(&fingerprint, Some(record.version))) {
        Ok(CheckOutcome::Approved {
            narrowed: false, ..
        }) => {}
        _ => return out.start_fail(C::ApprovalRequiredForScript),
    }
    if !interpreter_ok(interpreter, env) {
        return out.start_fail(C::SandboxUnavailable);
    }
    if !on_ready(&fingerprint, &scope.write_dirs, scope.network) {
        return out.start_fail(C::ApprovalRequiredForScript);
    }
    // 9 发起：与 cli_run 同一个 spawn 点（进程组清理、整次调用截止时间）。
    let ignore = crate::fs_io::IgnorePolicy::load(
        &vault,
        &[],
        &crate::config::VaultConfig::default().ignore,
    );
    let ctx = ToolContext {
        root: &vault,
        policy: &ignore,
        skills: &[],
        cron: None,
        landing: None,
        web: None,
        web_access: Default::default(),
        web_abort: std::sync::Arc::new(|| false),
        policy_tool: false,
        reads: None,
    };
    let call = serde_json::json!({"command": interpreter, "args": &argv[1..]});
    let began = std::time::Instant::now();
    let result = cli_run_sandboxed_notify(
        &call,
        &ctx,
        u128::from(task.timeout) * 1000,
        aborted,
        &spec,
        env.backend,
        on_started,
    );
    out.duration_ms = u64::try_from(began.elapsed().as_millis()).unwrap_or(u64::MAX);
    // 10 收口（输出在此丢弃）。
    let value = &result.value;
    if !result.succeeded() {
        match value["code"].as_str().unwrap_or("") {
            "cli_sandbox_unavailable" | "cli_spawn_failed" => {
                // 命令没有执行：解释器起不来并入 sandbox_unavailable。
                out.failure = Some(ScriptFailure::of(C::SandboxUnavailable));
                return out;
            }
            "cli_timeout" => out.failure = Some(ScriptFailure::of(C::Timeout)),
            // turn_aborted / cli_wait_failed：进程已起，按运行失败收口。
            _ => out.failure = Some(ScriptFailure::of(C::ExitNonzero)),
        }
        out.started = true;
    } else {
        out.started = true;
        out.exit_code = value["exit_code"]
            .as_i64()
            .and_then(|c| i32::try_from(c).ok());
        if out.exit_code != Some(0) {
            let hint = value["sandbox_hint"]
                .as_str()
                .map(str::to_string)
                .or_else(|| {
                    // 脚本常报相对路径：先还原成绝对路径再交给 cli_run 同一个判定函数。
                    crate::harness::tools::sandbox_write_denied_hint(
                        &absolutize_stderr(value["stderr"].as_str().unwrap_or(""), &vault),
                        &spec,
                        &vault,
                    )
                });
            let denied = hint
                .as_deref()
                .and_then(denied_token)
                .map(|token| classify_denied(&vault, &token));
            match denied {
                Some(path) => {
                    out.denied_path = Some(path);
                    out.failure = Some(ScriptFailure::of(C::WriteOutOfScope));
                }
                None => out.failure = Some(ScriptFailure::of(C::ExitNonzero)),
            }
        }
    }
    // 11 事后复验。
    out.content_changed_during_run = script_fingerprint(&vault, &task.script)
        .map(|after| after != fingerprint)
        .unwrap_or(true);
    out
}

/// 加载 / 重载时的纯收窄结论。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoadReconcile {
    /// 不是脚本任务。
    NotScript,
    /// 授权记录与意图一致，无需改动。
    Unchanged,
    /// 纯收窄已原子持久化。
    Narrowed,
    /// 意图相对授权记录扩 / 混合扩缩 / 身份 / 解释器 / 参数变化：不改记录，运行时拒绝。
    NeedsApproval,
    /// 没有该任务的授权记录。
    NoApproval,
    /// 收窄需要落盘但失败：记录保持原状，MUST NOT 运行。
    PersistFailed,
    /// 授权记录不可用。
    Corrupt,
    /// 目标 vault 无法解析，无从判定。
    VaultUnavailable,
}

/// 加载 / 重载时的纯收窄：不读脚本正文（拿记录自己的指纹比对，使正文变化不阻止收窄），只把
/// 授权记录收窄到当前意图，永不扩权。
pub fn reconcile_on_load(
    task: &CronTask,
    target: &ScriptTarget<'_>,
    approvals: &ScriptApprovals,
) -> LoadReconcile {
    if task.executor != CronExecutor::Script {
        return LoadReconcile::NotScript;
    }
    let Some(record) = approvals.record(&task.id) else {
        return LoadReconcile::NoApproval;
    };
    let Ok(vault) = std::fs::canonicalize(target.root) else {
        return LoadReconcile::VaultUnavailable;
    };
    let Some(roots) = canonical_write_roots(&vault, &task.write_dirs) else {
        return LoadReconcile::NeedsApproval;
    };
    let vault_text = vault.to_string_lossy().to_string();
    let observed = ObservedScript {
        task_id: &task.id,
        stable_id: target.stable_id,
        canonical_root: &vault_text,
        script: &task.script,
        fingerprint: &record.fingerprint,
        interpreter: task.interpreter.as_str(),
        args: &task.script_args,
        write_roots: &roots,
        network: NetworkTier::from_hosts(&task.net_hosts),
        expected_version: None,
    };
    match approvals.check(&observed) {
        Ok(CheckOutcome::Approved { narrowed: true, .. }) => LoadReconcile::Narrowed,
        Ok(CheckOutcome::Approved { .. }) => LoadReconcile::Unchanged,
        Ok(CheckOutcome::Missing) => LoadReconcile::NoApproval,
        Ok(_) => LoadReconcile::NeedsApproval,
        Err(StoreError::Write(_)) => LoadReconcile::PersistFailed,
        Err(_) => LoadReconcile::Corrupt,
    }
}

/// 解释器可用性：生产检查 PATH；测试后端（RunEnv.skip_interpreter_check）可跳过。
fn interpreter_ok(interpreter: &str, env: &RunEnv<'_>) -> bool {
    env.skip_interpreter_check || cli_interpreter_available(interpreter)
}

fn make_observed<'a>(
    task: &'a CronTask,
    stable_id: &'a str,
    vault_text: &'a str,
    fingerprint: &'a str,
    write_roots: &'a [String],
    network: NetworkTier,
    expected_version: Option<u64>,
) -> ObservedScript<'a> {
    ObservedScript {
        task_id: &task.id,
        stable_id,
        canonical_root: vault_text,
        script: &task.script,
        fingerprint,
        interpreter: task.interpreter.as_str(),
        args: &task.script_args,
        write_roots,
        network,
        expected_version,
    }
}

/// 意图写根 → canonicalize 后的绝对路径（必须在 vault 内，形状非法 / 越界返回 None）。
pub(super) fn canonical_write_roots(vault: &Path, write_dirs: &[String]) -> Option<Vec<String>> {
    let mut roots: Vec<String> = Vec::new();
    for dir in write_dirs {
        let rel = Path::new(dir);
        if dir.is_empty()
            || rel.is_absolute()
            || rel
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return None;
        }
        let canonical = canonicalize_lenient(&vault.join(rel)).ok()?;
        if canonical == vault
            || !canonical.starts_with(vault)
            || canonical.starts_with(vault.join(".lumir"))
        {
            return None;
        }
        let text = canonical.to_str()?.to_owned();
        if !roots.contains(&text) {
            roots.push(text);
        }
    }
    Some(roots)
}

/// 和宿主写入通道共用同一条指纹读取路径：逐段拒绝链接、文件类型检查与大小上限。
fn script_fingerprint(vault: &Path, script: &str) -> Result<String, ScriptFailureCode> {
    crate::fs_io::script_files::script_revision(vault, script).map_err(|e| {
        if e.code == "fs_not_found" {
            ScriptFailureCode::ScriptMissing
        } else {
            ScriptFailureCode::ScriptUnreadable
        }
    })
}

fn effective_scope(vault: &Path, record: &ApprovalRecord) -> EffectiveScope {
    let mut dirs: Vec<String> = record
        .write_roots
        .iter()
        .map(|root| match Path::new(root).strip_prefix(vault) {
            Ok(rel) if rel.as_os_str().is_empty() => ".".to_string(),
            Ok(rel) => rel.to_string_lossy().to_string(),
            // 不在库内的记录不会出现（沙箱构造会拒绝）；不落绝对路径。
            Err(_) => "(目标 vault 之外)".to_string(),
        })
        .collect();
    dirs.sort();
    EffectiveScope {
        write_dirs: dirs,
        network: record.network,
    }
}

fn build_spec(
    vault: &Path,
    policy: &Policy,
    record: &ApprovalRecord,
    env: &RunEnv<'_>,
) -> Result<SandboxSpec, ScriptFailureCode> {
    let registry = env
        .registry
        .as_ref()
        .map_err(|_| ScriptFailureCode::SandboxUnavailable)?;
    let plan = sandbox_spec::build_with_config_dirs(vault, policy, registry, &env.config_dirs)
        .map_err(|_| ScriptFailureCode::SandboxUnavailable)?;
    if plan.spec.level != SandboxLevel::Strict {
        return Err(ScriptFailureCode::SandboxLevelUnsupported);
    }
    let roots: Vec<PathBuf> = record.write_roots.iter().map(PathBuf::from).collect();
    let mode = match record.network {
        NetworkTier::Offline => NetworkMode::Offline,
        NetworkTier::OutboundUnrestricted => NetworkMode::NetworkApproved,
    };
    SandboxSpec::script_sandbox(plan.spec, vault, &roots, mode)
        .map_err(|_| ScriptFailureCode::PolicyInvalid)
}

/// 把 stderr 里「Operation not permitted」行中的相对路径记号还原成 vault 下的绝对路径。
/// 脚本 cwd 是 vault 根，shell 按原样报相对记号（实测形如
/// `.lumir/scripts/a.sh: line 2: ../x: Operation not permitted`），而被拒路径判定只认绝对路径。
/// 含 `..` 段的记号同样还原：`..` 交给 `canonicalize_lenient` 经已存在的祖先解析，落点是否在
/// vault 内由 [`classify_denied`] 判。文件名里带 `..` 但没有 `..` 段的记号（`a..b.txt`）照旧不动。
fn absolutize_stderr(stderr: &str, vault: &Path) -> String {
    stderr
        .lines()
        .map(|line| {
            if !line
                .to_ascii_lowercase()
                .contains("operation not permitted")
            {
                return line.to_string();
            }
            line.split_whitespace()
                .map(|word| {
                    let token = word.trim_matches(|c: char| {
                        matches!(c, '\'' | '"' | ':' | ',' | '(' | ')' | '`')
                    });
                    if !token.starts_with('/')
                        && (token.contains('/') || token.contains('.'))
                        && (has_parent_dir(token) || !token.contains(".."))
                    {
                        vault.join(token).to_string_lossy().to_string()
                    } else {
                        word.to_string()
                    }
                })
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// 记号里是否有真正的 `..` 段（`../x`、`logs/../notes/x`）；`a..b.txt` 这类普通段不算。
fn has_parent_dir(token: &str) -> bool {
    Path::new(token)
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
}

/// 从 cli_run 的 sandbox_hint 取被拒路径（格式见 tools::sandbox_write_denied_hint，测试钉住）。
fn denied_token(hint: &str) -> Option<String> {
    let rest = hint.strip_prefix("写入 ")?;
    let end = rest.find(" 被沙箱拒绝")?;
    Some(rest[..end].to_string())
}

fn classify_denied(vault: &Path, token: &str) -> DeniedPath {
    match canonicalize_lenient(Path::new(token)) {
        Ok(path) => match path.strip_prefix(vault) {
            Ok(rel) if rel.as_os_str().is_empty() => DeniedPath::Relative(".".to_string()),
            Ok(rel) => DeniedPath::Relative(rel.to_string_lossy().to_string()),
            Err(_) => DeniedPath::OutsideVault,
        },
        Err(_) => DeniedPath::OutsideVault,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{CronInterpreter, CronWeekday, DeliveryPolicy, SessionShape};
    use crate::cron::script_approvals::Approval;
    use crate::harness::sandbox::SeatbeltBackend;

    const SECRET: &str = "SYNTH-SECRET-OUTPUT-7731";

    struct Fx {
        base: PathBuf,
        vault: PathBuf,
        other: PathBuf,
        approvals: ScriptApprovals,
    }

    impl Fx {
        fn new(name: &str) -> Self {
            // 夹具放在临时目录之外：脚本沙箱不放开临时目录，但 vault 外写入用 /tmp 判定。
            let base = std::fs::canonicalize(env!("CARGO_MANIFEST_DIR"))
                .unwrap()
                .join("target")
                .join(format!("lumir-script-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&base);
            let vault = base.join("vault");
            let other = base.join("other");
            for dir in [
                vault.join(".lumir/scripts"),
                vault.join("logs"),
                vault.join("notes"),
                other.join(".lumir"),
            ] {
                std::fs::create_dir_all(dir).unwrap();
            }
            let approvals = ScriptApprovals::load(&base.join("cfg/approvals.json")).unwrap();
            Self {
                base,
                vault,
                other,
                approvals,
            }
        }

        fn script(&self, name: &str, body: &str) {
            std::fs::write(self.vault.join(".lumir/scripts").join(name), body).unwrap();
        }

        fn policy(&self, json: &str) {
            std::fs::write(self.vault.join(".lumir/permissions.json"), json).unwrap();
        }

        fn task(&self, script: &str, write_dirs: &[&str], net: &[&str]) -> CronTask {
            CronTask {
                id: "t1".to_string(),
                name: "合成任务".to_string(),
                vault: self.vault.to_string_lossy().to_string(),
                at: "21:00".to_string(),
                days: CronWeekday::ALL.to_vec(),
                every_hours: None,
                prompt: String::new(),
                delivery: DeliveryPolicy::RunThenNotify,
                session: SessionShape::New,
                model: None,
                paused: false,
                executor: CronExecutor::Script,
                script: script.to_string(),
                interpreter: CronInterpreter::Sh,
                script_args: Vec::new(),
                timeout: 20,
                write_dirs: write_dirs.iter().map(|s| s.to_string()).collect(),
                net_hosts: net.iter().map(|s| s.to_string()).collect(),
            }
        }

        fn fingerprint(&self, script: &str) -> String {
            script_fingerprint(&std::fs::canonicalize(&self.vault).unwrap(), script).unwrap()
        }

        fn approve(&self, task: &CronTask) {
            let vault = std::fs::canonicalize(&self.vault).unwrap();
            let roots = canonical_write_roots(&vault, &task.write_dirs).unwrap();
            self.approvals
                .approve(&Approval {
                    task_id: task.id.clone(),
                    stable_id: "stable-1".to_string(),
                    canonical_root: vault.to_string_lossy().to_string(),
                    script: task.script.clone(),
                    fingerprint: self.fingerprint(&task.script),
                    interpreter: task.interpreter.as_str().to_string(),
                    args: task.script_args.clone(),
                    write_roots: roots,
                    network: NetworkTier::from_hosts(&task.net_hosts),
                })
                .unwrap();
        }

        fn run(&self, task: &CronTask) -> ScriptOutcome {
            self.run_with(task, &|| false, &|_, _, _| true)
        }

        fn run_with(
            &self,
            task: &CronTask,
            aborted: &dyn Fn() -> bool,
            on_ready: &dyn Fn(&str, &[String], NetworkTier) -> bool,
        ) -> ScriptOutcome {
            let env = RunEnv {
                backend: &SeatbeltBackend::SYSTEM,
                registry: Ok(vec![self.other.clone()]),
                config_dirs: vec![self.base.join("cfg")],
                skip_interpreter_check: false,
            };
            run_script_in(
                task,
                &ScriptTarget {
                    root: &self.vault,
                    stable_id: "stable-1",
                },
                &self.approvals,
                aborted,
                on_ready,
                &|| {},
                &env,
            )
        }
    }

    impl Drop for Fx {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.base);
        }
    }

    fn code(out: &ScriptOutcome) -> Option<ScriptFailureCode> {
        out.failure.map(|f| f.code)
    }

    /// 从宿主创建到真实沙箱执行，不直接填授权记录。仅访问本地临时监听器。
    #[cfg(target_os = "macos")]
    #[test]
    fn managed_task_reloads_runs_and_cannot_regain_revoked_network() {
        use crate::cron::{self, script_management, CronTaskDraft};
        use std::net::TcpListener;
        let mut fx = Fx::new("host-network-chain");
        let cfg = fx.base.join("cfg/config.json");
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let body = format!(
            "printf ping >/dev/tcp/127.0.0.1/{port} || exit 7\nprintf done > logs/result\n"
        );
        let input = serde_json::json!({
            "id":"t1", "name":"合成任务", "at":"09:00", "delivery":"silent-run",
            "executor":"script", "script":"check.sh", "interpreter":"bash",
            "script_body":body, "explanation":"仅连接本机回环测试服务",
            "write_dirs":["logs"], "net_hosts":["127.0.0.1"]
        });
        let draft = CronTaskDraft::from_args(&input, fx.vault.to_str().unwrap());
        let preview = cron::create_preview(&draft, &cron::LocalNow::now());
        assert_eq!(preview["script"]["network"], "outbound_unrestricted");
        assert_eq!(preview["script"]["body"], body);
        assert!(!cfg.exists());
        assert!(fx.approvals.record("t1").is_none());
        let env = script_management::Env {
            config_path: &cfg,
            approvals: &fx.approvals,
            stable_id_of: &|_| Some("stable-1".to_owned()),
        };
        let binding = script_management::create_binding(&env, &draft).unwrap();
        let created = script_management::create(&env, &draft, Some(&binding)).unwrap();
        let config_text = std::fs::read_to_string(&cfg).unwrap();
        assert!(!config_text.contains("printf"));
        let mut task = crate::config::read_cron_tasks_at(&cfg).remove(0);
        assert_eq!(created, task);
        let row = cron::list_tasks_at(&cfg, &fx.base.join("state.json"))
            .remove(0)
            .to_json();
        assert_eq!(row["executor"], "script");
        assert_eq!(row["network"], "outbound_unrestricted");
        assert!(row.get("script_body").is_none());
        let approval_path = fx.base.join("cfg/approvals.json");
        fx.approvals = ScriptApprovals::load(&approval_path).unwrap();
        let run = fx.run(&task);
        assert!(run.succeeded(), "{run:?}");
        assert!(listener.accept().is_ok());
        assert_eq!(
            std::fs::read_to_string(fx.vault.join("logs/result")).unwrap(),
            "done"
        );
        task.net_hosts.clear();
        let target = ScriptTarget {
            root: &fx.vault,
            stable_id: "stable-1",
        };
        assert!(matches!(
            reconcile_on_load(&task, &target, &fx.approvals),
            LoadReconcile::Narrowed
        ));
        fx.approvals = ScriptApprovals::load(&approval_path).unwrap();
        let offline = fx.run(&task);
        assert_eq!(offline.exit_code, Some(7), "{offline:?}");
        assert_eq!(
            listener.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
        task.net_hosts.push("127.0.0.1".into());
        let refused = fx.run(&task);
        assert!(!refused.started);
        assert_eq!(
            code(&refused),
            Some(ScriptFailureCode::ApprovalRequiredForScript)
        );
        assert_eq!(
            listener.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn runner_protects_the_config_directory_and_requires_a_working_sandbox() {
        use crate::harness::sandbox::UnavailableBackend;
        let fx = Fx::new("config-and-sandbox");
        let task = fx.task("probe.sh", &["logs"], &[]);
        let target = ScriptTarget {
            root: &fx.vault,
            stable_id: "stable-1",
        };
        // 有效脚本首尾各写一次允许目录，用作进程是否真正执行的正向对照。
        fx.script("probe.sh", "echo begin > logs/start\necho changed > ../cfg/marker 2>/dev/null && exit 8\necho end > logs/end\n");
        fx.approve(&task);
        let marker = fx.base.join("cfg/marker");
        std::fs::write(&marker, "intact").unwrap();
        let env = RunEnv {
            backend: &UnavailableBackend,
            registry: Ok(vec![fx.other.clone()]),
            config_dirs: vec![fx.base.join("cfg")],
            skip_interpreter_check: false,
        };
        let refused = run_script_in(
            &task,
            &target,
            &fx.approvals,
            &|| false,
            &|_, _, _| true,
            &|| panic!("未装配沙箱必须拒绝启动"),
            &env,
        );
        assert_eq!(code(&refused), Some(ScriptFailureCode::SandboxUnavailable));
        assert!(!refused.started);
        assert!(!fx.vault.join("logs/start").exists());
        let normal = fx.run(&task);
        assert!(normal.succeeded(), "{normal:?}");
        assert_eq!(
            std::fs::read_to_string(fx.vault.join("logs/start")).unwrap(),
            "begin\n"
        );
        assert_eq!(
            std::fs::read_to_string(fx.vault.join("logs/end")).unwrap(),
            "end\n"
        );
        assert_eq!(std::fs::read_to_string(marker).unwrap(), "intact");
    }

    #[test]
    fn approved_script_runs_in_declared_scope_without_leaking_output_or_paths() {
        let fx = Fx::new("ok");
        fx.script("a.sh", &format!("echo {SECRET}\necho ok > logs/out.txt\n"));
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.exit_code, Some(0));
        assert!(!out.content_changed_during_run);
        assert_eq!(
            out.scope,
            Some(EffectiveScope {
                write_dirs: vec!["logs".to_string()],
                network: NetworkTier::Offline
            })
        );
        assert_eq!(
            out.fingerprint.as_deref(),
            Some(fx.fingerprint("a.sh").as_str())
        );
        assert_eq!(
            std::fs::read_to_string(fx.vault.join("logs/out.txt")).unwrap(),
            "ok\n"
        );
        let text = format!("{out:?}");
        assert!(!text.contains(SECRET), "输出泄漏 {text}");
        assert!(
            !text.contains(fx.base.to_str().unwrap()),
            "绝对路径泄漏 {text}"
        );
    }

    #[test]
    fn zero_review_and_approval_gates_in_every_tier() {
        for tier in ["review", "ask", "full"] {
            let fx = Fx::new(&format!("tier-{tier}"));
            fx.policy(&format!(r#"{{"tier":"{tier}"}}"#));
            fx.script("a.sh", "echo hi > logs/o.txt\n");
            let task = fx.task("a.sh", &["logs"], &[]);
            fx.approve(&task);
            assert!(fx.run(&task).succeeded(), "tier {tier}");
        }
    }

    #[test]
    fn forbid_rule_blocks_before_launch() {
        let fx = Fx::new("forbid");
        fx.policy(r#"{"commands":[{"pattern":"sh *","decision":"forbid"}]}"#);
        fx.script("a.sh", "echo hi > logs/o.txt\n");
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(code(&out), Some(ScriptFailureCode::Forbidden), "{out:?}");
        assert!(!out.started);
        assert!(!fx.vault.join("logs/o.txt").exists());
    }

    #[test]
    fn non_strict_levels_do_not_launch() {
        for level in ["permissive", "off"] {
            let fx = Fx::new(&format!("lvl-{level}"));
            fx.policy(&format!(r#"{{"sandbox":"{level}"}}"#));
            fx.script("a.sh", "echo hi > logs/o.txt\n");
            let task = fx.task("a.sh", &["logs"], &[]);
            fx.approve(&task);
            let out = fx.run(&task);
            assert_eq!(code(&out), Some(ScriptFailureCode::SandboxLevelUnsupported));
            assert!(!out.started);
            assert!(!fx.vault.join("logs/o.txt").exists());
        }
    }

    #[test]
    fn fingerprint_mismatch_skips_and_reapproval_restores() {
        let fx = Fx::new("fp");
        fx.script("a.sh", "echo 1 > logs/o.txt\n");
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        fx.script("a.sh", "echo 2 > logs/o.txt\n");
        let out = fx.run(&task);
        assert_eq!(code(&out), Some(ScriptFailureCode::FingerprintMismatch));
        assert!(!out.started);
        assert!(!fx.vault.join("logs/o.txt").exists());
        fx.approve(&task);
        assert!(fx.run(&task).succeeded());
    }

    #[test]
    fn script_directory_must_remain_the_managed_directory() {
        let fx = Fx::new("script-dir");
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.script("a.sh", "printf done > logs/result\n");
        fx.approve(&task);
        let dir = fx.vault.join(".lumir/scripts");
        let other = fx.vault.join("other-scripts");
        std::fs::rename(&dir, &other).unwrap();
        std::os::unix::fs::symlink(&other, &dir).unwrap();
        let result = fx.run(&task);
        assert_eq!(code(&result), Some(ScriptFailureCode::ScriptUnreadable));
        assert!(!result.started);
        assert!(!fx.vault.join("logs/result").exists());
    }

    #[test]
    fn missing_unreadable_and_unapproved_are_distinct() {
        let fx = Fx::new("miss");
        let task = fx.task("a.sh", &["logs"], &[]);
        assert_eq!(code(&fx.run(&task)), Some(ScriptFailureCode::ScriptMissing));
        fx.script("real.sh", "true\n");
        std::os::unix::fs::symlink("real.sh", fx.vault.join(".lumir/scripts/a.sh")).unwrap();
        assert_eq!(
            code(&fx.run(&task)),
            Some(ScriptFailureCode::ScriptUnreadable)
        );
        let task2 = fx.task("real.sh", &["logs"], &[]);
        assert_eq!(
            code(&fx.run(&task2)),
            Some(ScriptFailureCode::ApprovalRequiredForScript)
        );
    }

    #[test]
    fn widened_intent_needs_approval_and_never_launches() {
        let fx = Fx::new("wide");
        fx.script("a.sh", "echo hi > logs/o.txt\n");
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        for wider in [
            fx.task("a.sh", &["logs"], &["example.invalid"]),
            fx.task("a.sh", &["logs", "notes"], &[]),
            {
                let mut t = fx.task("a.sh", &["logs"], &[]);
                t.script_args = vec!["x".to_string()];
                t
            },
            {
                let mut t = fx.task("a.sh", &["logs"], &[]);
                t.interpreter = CronInterpreter::Bash;
                t
            },
        ] {
            let out = fx.run(&wider);
            assert_eq!(
                code(&out),
                Some(ScriptFailureCode::ApprovalRequiredForScript)
            );
            assert!(!out.started);
        }
        assert!(!fx.vault.join("logs/o.txt").exists());
    }

    #[test]
    fn on_ready_false_blocks_launch_and_sees_verified_facts() {
        let fx = Fx::new("ready");
        fx.script("a.sh", "echo hi > logs/o.txt\n");
        let task = fx.task("a.sh", &["logs"], &["h.invalid"]);
        fx.approve(&task);
        let want = fx.fingerprint("a.sh");
        let out = fx.run_with(&task, &|| false, &|fp, dirs, net| {
            assert_eq!(fp, want);
            assert_eq!(dirs, ["logs".to_string()]);
            assert_eq!(net, NetworkTier::OutboundUnrestricted);
            false
        });
        assert!(!out.started);
        assert_eq!(
            code(&out),
            Some(ScriptFailureCode::ApprovalRequiredForScript)
        );
        assert!(!fx.vault.join("logs/o.txt").exists());
    }

    #[test]
    fn on_started_fires_only_after_a_real_spawn() {
        let fx = Fx::new("started");
        fx.script("a.sh", "true\n");
        let task = fx.task("a.sh", &[], &[]);
        fx.approve(&task);
        let hits = std::cell::Cell::new(0);
        let env = RunEnv {
            backend: &SeatbeltBackend::SYSTEM,
            registry: Ok(vec![]),
            config_dirs: vec![],
            skip_interpreter_check: false,
        };
        let target = ScriptTarget {
            root: &fx.vault,
            stable_id: "stable-1",
        };
        let out = run_script_in(
            &task,
            &target,
            &fx.approvals,
            &|| false,
            &|_, _, _| true,
            &|| hits.set(hits.get() + 1),
            &env,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(hits.get(), 1);
        let out = run_script_in(
            &task,
            &target,
            &fx.approvals,
            &|| false,
            &|_, _, _| false,
            &|| hits.set(hits.get() + 1),
            &env,
        );
        assert!(!out.started);
        assert_eq!(hits.get(), 1, "拒绝发起时不得调用 on_started");
    }

    #[test]
    fn writes_outside_scope_fail_and_report_denied_path() {
        let fx = Fx::new("oos");
        fx.script("a.sh", "echo x > notes/leak.md\n");
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(
            code(&out),
            Some(ScriptFailureCode::WriteOutOfScope),
            "{out:?}"
        );
        assert!(out.started);
        assert_eq!(
            out.denied_path,
            Some(DeniedPath::Relative("notes/leak.md".into()))
        );
        assert!(!fx.vault.join("notes/leak.md").exists());

        let outside = format!("/tmp/lumir-script-oos-{}", std::process::id());
        fx.script("b.sh", &format!("echo x > {outside}\n"));
        let task = fx.task("b.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(
            code(&out),
            Some(ScriptFailureCode::WriteOutOfScope),
            "{out:?}"
        );
        assert_eq!(out.denied_path, Some(DeniedPath::OutsideVault));
        assert!(!Path::new(&outside).exists());
        assert!(!format!("{out:?}").contains(&outside));
    }

    /// 含 `..` 段的相对目标落在 vault 之外（脚本 cwd 是 vault 根）：沙箱拒绝后归类
    /// `write_out_of_scope`，被拒路径记 `OutsideVault`，结论里不落绝对路径。
    #[test]
    fn relative_parent_dir_target_outside_vault_is_write_out_of_scope() {
        let fx = Fx::new("parent-dir-outside");
        let name = format!("acc-outside-{}", std::process::id());
        let outside = fx.base.join(&name);
        fx.script(
            "a.sh",
            &format!(
                "echo in-scope > logs/in-scope.txt\necho denied-probe > ../{name} || exit 3\n"
            ),
        );
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(
            code(&out),
            Some(ScriptFailureCode::WriteOutOfScope),
            "{out:?}"
        );
        assert!(out.started);
        assert_eq!(out.exit_code, Some(3), "{out:?}");
        assert_eq!(out.denied_path, Some(DeniedPath::OutsideVault), "{out:?}");
        assert_eq!(
            std::fs::read_to_string(fx.vault.join("logs/in-scope.txt")).unwrap(),
            "in-scope\n"
        );
        assert!(!outside.exists(), "沙箱必须拦住 vault 之外的写入");
        assert!(
            !format!("{out:?}").contains(outside.to_str().unwrap()),
            "绝对路径泄漏 {out:?}"
        );
    }

    /// 含 `..` 段但落回 vault 内的相对目标：按解析后的 vault 相对路径归类，不记 `OutsideVault`。
    #[test]
    fn relative_parent_dir_target_inside_vault_reports_vault_relative_path() {
        let fx = Fx::new("parent-dir-inside");
        fx.script(
            "a.sh",
            "echo denied-probe > logs/../notes/leak.md || exit 3\n",
        );
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(
            code(&out),
            Some(ScriptFailureCode::WriteOutOfScope),
            "{out:?}"
        );
        assert_eq!(
            out.denied_path,
            Some(DeniedPath::Relative("notes/leak.md".into())),
            "{out:?}"
        );
        assert_eq!(out.exit_code, Some(3), "{out:?}");
        assert!(!fx.vault.join("notes/leak.md").exists());
    }

    /// 反例：stderr 里没有被拒路径（普通失败行、或只有拒绝字样没有路径）时仍按退出码收口。
    #[test]
    fn nonzero_exit_without_denied_path_stays_exit_nonzero() {
        let fx = Fx::new("no-denied-path");
        fx.script(
            "a.sh",
            "echo ok > logs/o.txt\necho 'plain failure' >&2\nexit 5\n",
        );
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(code(&out), Some(ScriptFailureCode::ExitNonzero), "{out:?}");
        assert_eq!(out.denied_path, None, "{out:?}");
        assert_eq!(out.exit_code, Some(5), "{out:?}");
        assert!(out.started);

        fx.script(
            "b.sh",
            "echo ok > logs/o.txt\necho 'sh: Operation not permitted' >&2\nexit 6\n",
        );
        let task = fx.task("b.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(code(&out), Some(ScriptFailureCode::ExitNonzero), "{out:?}");
        assert_eq!(out.denied_path, None, "{out:?}");
        assert_eq!(out.exit_code, Some(6), "{out:?}");
        assert!(out.started);
    }

    /// 记号级口径：只还原「拒绝行里的相对路径记号」；绝对路径、文件名里带 `..` 但没有 `..` 段的
    /// 记号、以及不含拒绝字样的行一律不动。
    #[test]
    fn absolutize_stderr_rewrites_only_relative_path_tokens_on_denied_lines() {
        let vault = Path::new("/vault");
        assert_eq!(
            absolutize_stderr("sh: ../acc-outside.txt: Operation not permitted", vault),
            // 被还原的记号按去引号后的形态回写（原有行为：去尾部冒号再以空格拼接）。
            "sh: /vault/../acc-outside.txt Operation not permitted"
        );
        assert_eq!(
            absolutize_stderr("sh: logs/../notes/a.txt: Operation not permitted", vault),
            "sh: /vault/logs/../notes/a.txt Operation not permitted"
        );
        assert_eq!(
            absolutize_stderr("sh: notes/a.txt: Operation not permitted", vault),
            "sh: /vault/notes/a.txt Operation not permitted"
        );
        assert_eq!(
            absolutize_stderr("sh: /tmp/x: Operation not permitted", vault),
            "sh: /tmp/x: Operation not permitted"
        );
        assert_eq!(
            absolutize_stderr("sh: notes/a..b.txt: Operation not permitted", vault),
            "sh: notes/a..b.txt: Operation not permitted"
        );
        assert_eq!(
            absolutize_stderr("sh: ../x: No such file or directory", vault),
            "sh: ../x: No such file or directory"
        );
    }

    #[test]
    fn script_cannot_rewrite_itself_or_policy_dir() {
        let fx = Fx::new("self");
        fx.script("a.sh", "echo x >> .lumir/scripts/a.sh\n");
        let task = fx.task("a.sh", &["logs"], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(code(&out), Some(ScriptFailureCode::ExitNonzero), "{out:?}");
        assert!(!out.content_changed_during_run);
        assert_eq!(fx.fingerprint("a.sh"), out.fingerprint.unwrap());
    }

    #[test]
    fn nonzero_exit_is_exit_nonzero_with_code() {
        let fx = Fx::new("exit");
        fx.script("a.sh", "exit 7\n");
        let task = fx.task("a.sh", &[], &[]);
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(code(&out), Some(ScriptFailureCode::ExitNonzero));
        assert_eq!(out.exit_code, Some(7));
        assert!(out.started);
        assert_eq!(out.scope.unwrap().write_dirs, Vec::<String>::new());
    }

    #[test]
    fn timeout_kills_the_whole_process_group() {
        let fx = Fx::new("timeout");
        fx.script("a.sh", "sleep 60 &\necho $! > logs/pid\nwait\n");
        let mut task = fx.task("a.sh", &["logs"], &[]);
        task.timeout = 1;
        fx.approve(&task);
        let out = fx.run(&task);
        assert_eq!(code(&out), Some(ScriptFailureCode::Timeout), "{out:?}");
        assert!(out.started);
        assert!(
            out.duration_ms >= 900 && out.duration_ms < 15_000,
            "{out:?}"
        );
        let pid: i32 = std::fs::read_to_string(fx.vault.join("logs/pid"))
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        let alive = std::process::Command::new("/bin/kill")
            .args(["-0", &pid.to_string()])
            .output()
            .unwrap()
            .status
            .success();
        assert!(!alive, "后台子进程应随进程组被清理");
    }

    #[test]
    fn aborted_callback_stops_the_run() {
        let fx = Fx::new("abort");
        fx.script("a.sh", "sleep 60\n");
        let task = fx.task("a.sh", &[], &[]);
        fx.approve(&task);
        let out = fx.run_with(&task, &|| true, &|_, _, _| true);
        assert!(out.started);
        assert_eq!(code(&out), Some(ScriptFailureCode::ExitNonzero));
        assert!(out.duration_ms < 15_000);
    }

    #[test]
    fn vault_unavailable_and_non_script_task() {
        let fx = Fx::new("vault");
        fx.script("a.sh", "true\n");
        let task = fx.task("a.sh", &[], &[]);
        let env = RunEnv {
            backend: &SeatbeltBackend::SYSTEM,
            registry: Ok(vec![]),
            config_dirs: vec![],
            skip_interpreter_check: false,
        };
        let gone = fx.base.join("nope");
        let out = run_script_in(
            &task,
            &ScriptTarget {
                root: &gone,
                stable_id: "s",
            },
            &fx.approvals,
            &|| false,
            &|_, _, _| true,
            &|| {},
            &env,
        );
        assert_eq!(code(&out), Some(ScriptFailureCode::VaultUnavailable));
        let mut agent = task.clone();
        agent.executor = CronExecutor::Agent;
        assert_eq!(
            code(&fx.run(&agent)),
            Some(ScriptFailureCode::PolicyInvalid)
        );
    }

    #[test]
    fn symlinked_write_dir_escaping_vault_is_policy_invalid() {
        let fx = Fx::new("link");
        std::os::unix::fs::symlink(&fx.other, fx.vault.join("esc")).unwrap();
        fx.script("a.sh", "true\n");
        let task = fx.task("a.sh", &["esc"], &[]);
        assert_eq!(code(&fx.run(&task)), Some(ScriptFailureCode::PolicyInvalid));
    }

    #[test]
    fn reconcile_narrows_persists_and_never_rewidens() {
        let fx = Fx::new("narrow");
        fx.script("a.sh", "echo hi > logs/o.txt\n");
        let wide = fx.task("a.sh", &["logs", "notes"], &["h.invalid"]);
        fx.approve(&wide);
        let target = ScriptTarget {
            root: &fx.vault,
            stable_id: "stable-1",
        };
        let narrow = fx.task("a.sh", &["logs"], &[]);
        // 正文变化不阻止收窄（不读正文）。
        fx.script("a.sh", "echo changed\n");
        assert_eq!(
            reconcile_on_load(&narrow, &target, &fx.approvals),
            LoadReconcile::Narrowed
        );
        assert_eq!(
            reconcile_on_load(&narrow, &target, &fx.approvals),
            LoadReconcile::Unchanged
        );
        // 重启读盘：仍是收窄后的值，复宽即扩。
        let reloaded = ScriptApprovals::load(&fx.base.join("cfg/approvals.json")).unwrap();
        let rec = reloaded.record("t1").unwrap();
        assert_eq!(rec.network, NetworkTier::Offline);
        assert_eq!(rec.write_roots.len(), 1);
        assert_eq!(
            reconcile_on_load(&wide, &target, &reloaded),
            LoadReconcile::NeedsApproval
        );
        let mut agent = narrow.clone();
        agent.executor = CronExecutor::Agent;
        assert_eq!(
            reconcile_on_load(&agent, &target, &fx.approvals),
            LoadReconcile::NotScript
        );
        let mut other = narrow.clone();
        other.id = "zz".to_string();
        assert_eq!(
            reconcile_on_load(&other, &target, &fx.approvals),
            LoadReconcile::NoApproval
        );
    }

    #[test]
    fn narrowing_persist_failure_blocks_run() {
        use std::os::unix::fs::PermissionsExt;
        let fx = Fx::new("persist");
        fx.script("a.sh", "echo hi > logs/o.txt\n");
        fx.approve(&fx.task("a.sh", &["logs"], &["h.invalid"]));
        let narrow = fx.task("a.sh", &["logs"], &[]);
        let cfg = fx.base.join("cfg");
        std::fs::set_permissions(&cfg, std::fs::Permissions::from_mode(0o500)).unwrap();
        let target = ScriptTarget {
            root: &fx.vault,
            stable_id: "stable-1",
        };
        let reconcile = reconcile_on_load(&narrow, &target, &fx.approvals);
        let out = fx.run(&narrow);
        std::fs::set_permissions(&cfg, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(reconcile, LoadReconcile::PersistFailed);
        assert_eq!(
            code(&out),
            Some(ScriptFailureCode::ApprovalRequiredForScript)
        );
        assert!(!out.started);
        assert!(!fx.vault.join("logs/o.txt").exists());
    }

    #[test]
    fn denied_hint_format_is_pinned_to_the_real_producer() {
        let root = std::env::temp_dir().join(format!("lumir-pin-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let spec = SandboxSpec::strict(vec![root.clone()], vec![], vec![]);
        let hint = crate::harness::tools::sandbox_write_denied_hint(
            "sh: /opt/x/y.txt: Operation not permitted",
            &spec,
            &root,
        )
        .expect("hint");
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(denied_token(&hint).as_deref(), Some("/opt/x/y.txt"));
    }

    #[test]
    fn failure_codes_map_to_two_level_steps() {
        use ScriptFailureCode as C;
        for c in [C::ExitNonzero, C::Timeout, C::WriteOutOfScope] {
            assert_eq!(c.step(), ScriptStep::Run);
        }
        for c in [
            C::SandboxUnavailable,
            C::PolicyInvalid,
            C::ScriptMissing,
            C::ScriptUnreadable,
            C::FingerprintMismatch,
            C::ApprovalRequiredForScript,
            C::Forbidden,
            C::SandboxLevelUnsupported,
            C::VaultUnavailable,
        ] {
            assert_eq!(c.step(), ScriptStep::Start);
        }
    }
}
