//! `cli_run` 子进程沙箱（change add-cli-run-sandbox-dec12，ADR 0011 第 4 节「宽松」级别）。
//!
//! 结构是一个端口 + 三个适配：
//! - [`SandboxBackend`]：把「要跑的命令」包成「真正 spawn 的命令」（[`LaunchPlan`]）。
//! - macOS 适配 [`SeatbeltBackend`]：经系统自带 `/usr/bin/sandbox-exec` 启动，规则由
//!   [`render_permissive`]（宽松）/ [`render_strict`]（严格，Codex 基础策略为底稿，见仓库根 `NOTICE`）生成。
//! - 其他平台适配 [`UnavailableBackend`]：恒返回「不可用」，调用方据此回 `cli_sandbox_unavailable`
//!   （fail-closed，命令不执行）。
//! - 直通适配 `Passthrough`：**只存在于 `cfg(test)`**，让与沙箱无关的既有 `cli_run` 单测在
//!   Linux CI 上照常运行；release / 非测试构建里这个类型根本不存在（见本文件末尾的断言测试）。
//!
//! 输入是显式的 [`SandboxSpec`]（不可读路径与通配 deny、只读策略目录、祖先链保护路径）：由
//! [`super::sandbox_spec`] 按当前 vault 的策略文件（`deny` / `grants` / `sandbox`）、vault 注册表与 Lumir
//! 配置目录装配；本模块只负责把它渲染成规则并经 `sandbox-exec` 启动，不读策略。
//!
//! 规则写法以探针结论为准（design §4.1，读数在本机 `.local/probes/cli-run-sandbox-dec12/`，不入库）：
//! - 路径参数一律先 `realpath` 再经 `-D` 传入——Seatbelt 匹配的是解析后的真实路径，参数却按字面匹配，
//!   `/tmp/...`、含 `..` 或符号链接的参数会**静默**匹配不到任何文件。
//! - 路径只经 `-D` 传入、不拼进规则文本。
//! - 后写的匹配规则优先：所有 deny 追加在 `(allow default)` 之后，deny 之后不再出现任何 allow。
//! - `(deny appleevent-send)` 拦 `osascript`；`open -a` 不受它约束，另需
//!   `(deny mach-lookup (global-name "com.apple.lsd.modifydb") (global-name "com.apple.lsd.mapdb"))`。
//! - 规则里 MUST NOT 出现 `(allow job-creation)`：放行后 `launchctl submit` 提交的 launchd 任务
//!   不在沙箱里，能读出 deny 文件。
//! - 不用 `(?i)`（Seatbelt 正则里是语法错误；路径过滤本身大小写不敏感，`subpath` 即可拦大小写变体）。
//! - 宽松规则是我们自己的 `allow default` + deny；严格规则（change replace-permission-modes-with-review-tiers-dec12）
//!   以 Codex 的 `seatbelt_base_policy.sbpl`（Apache-2.0，原文存于 `prompts/seatbelt_base_policy.sbpl`）为
//!   「默认拒绝」底稿，署名见 `NOTICE`。严格级别另需：放行 `com.apple.TrustEvaluationAgent` 的 mach-lookup（否则
//!   `curl` 的 TLS 校验失败，第 2 环探针 P6）；`.git` 目录只读（提交须带 `escalate`）。

use std::ffi::{OsStr, OsString};
use std::path::{Component, Path, PathBuf};

/// 沙箱级别：`Strict`（缺省，默认拒绝）、`Permissive`（写盘不限）、`Off`（只能由人设置）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SandboxLevel {
    Strict,
    Permissive,
    Off,
}

/// 命令沙箱的网络档。cli_run 模型命令 = NetworkMode::Open（现状全开）；脚本执行者由
/// SandboxSpec::script_sandbox 按能力清单显式传入 Offline / NetworkApproved。
///
/// MUST NOT 从 net_hosts 列表非空自行推断用户批准——未授权默认 NetworkMode::Offline（不联网）。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum NetworkMode {
    /// 现状：外连与入站全开（ADR 0011 第 4 节；模型命令 / 其他任务）。
    #[default]
    Open,
    /// 不联网：外连与监听都拒绝（脚本任务 net_hosts 为空）。
    Offline,
    /// 已明确授权的外连：只放行 outbound、不放行 inbound（net_hosts 非空，仅声明用途、不是白名单）。
    NetworkApproved,
}

/// 一条「不可读」路径（目录按子树、文件按单个文件）。
///
/// - 规则同时拒绝改名 / 删除它与它**一直到 `/`** 的各级祖先目录——否则 `mv a b` 能把 `a/finance/` 的内容
///   搬到不受保护的路径下（第 1 环评审 r1 P1-1 的 `cli_run` 侧同类缺口），而同一次命令里
///   `mv ~/Documents ~/Docs2 && cat ~/Docs2/<vault>/finance/q3.md` 也会绕过按旧路径生成的规则（lead 裁定，
///   2026-12-13：祖先保护扩到 `/`）。
/// - `except`：从子树里挖掉的路径（当前 vault 嵌在被拒的 vault 里、授权路径位于被拒的 vault 里、
///   策略文件本身）——用 `require-not` 表达，规则里不出现 allow。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DenyRead {
    pub path: PathBuf,
    pub except: Vec<PathBuf>,
}

impl DenyRead {
    /// 没有例外的简单条目（单测与只需要「读被拒」的调用方用）。
    pub fn plain(path: PathBuf) -> Self {
        Self {
            path,
            except: Vec::new(),
        }
    }
}

/// 一条带通配符的 deny 模式，按 `root` 下的路径段翻成 Seatbelt 正则（`Policy` 模式语法的唯一译码处）。
/// `segments` 是 `Policy` 编译后的小写段（`**` 独立成段）；命中即覆盖整个子树。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DenyGlob {
    pub root: PathBuf,
    pub segments: Vec<String>,
    pub except: Vec<PathBuf>,
}

/// 一次 `cli_run` 的沙箱输入。所有路径都必须是绝对路径；后端负责 `realpath` 规范化。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SandboxSpec {
    pub level: SandboxLevel,
    /// 命令派生的整棵进程树都不可读的路径：当前 vault 的 deny、其他已登记 vault 的根、被授权
    /// vault 自己的 deny 由调用方（[`super::sandbox_spec`]）合并后传入。
    pub deny_read: Vec<DenyRead>,
    /// 带通配符的 deny 模式（见 [`DenyGlob`]）。
    pub deny_globs: Vec<DenyGlob>,
    /// 额外需要祖先链保护的路径（通配模式在盘上的现有命中项）；它们到 `/` 的各级祖先不能改名 / 删除。
    pub guard_paths: Vec<PathBuf>,
    /// 命令不可写的目录子树（当前 vault 的 `.lumir/`、其他已登记 vault 的整个根、Lumir 配置目录），不影响读；它们到 `/` 的祖先链同样不能改名 / 删除。
    pub policy_dirs: Vec<PathBuf>,
    /// 额外的**写**拒绝（不影响读）：被 `write` 授权覆盖的其他 vault 里，授权范围之外的部分与它自己的 deny 路径
    /// （授权只放开授权范围，该 vault 的 `.lumir/` 与 deny 仍拒写；评审 review-c-r1-delta1 N-P2-2）。
    pub deny_write: Vec<DenyRead>,
    /// 同上，带通配符的 deny 模式。
    pub deny_write_globs: Vec<DenyGlob>,
    /// 严格级别的可写根：当前 vault 根与 `write` 授权路径（宽松 / 关闭级别忽略）。每个根下的 `.git` 目录（任意深度）只读。
    pub write_roots: Vec<PathBuf>,
    /// 严格级别的**单次**提权写路径（`cli_run` 的 `escalate.write_paths`，已批准）：只放宽写，排在 deny 块之前的
    /// 最后一组 allow，因此 deny 读取、`.lumir/` 只读与祖先保护仍然盖过它。
    pub escalate_write: Vec<PathBuf>,
    /// 网络档：模型命令 NetworkMode::Open；脚本执行者由 SandboxSpec::script_sandbox 显式传入。
    pub network: NetworkMode,
    /// 严格级别是否把 /tmp、/var/tmp、std::env::temp_dir() 追加进可写根。模型命令 = true（现状）；
    /// 脚本执行者 = false（只写声明目录，临时目录一并收窄，探针 1）。
    pub temp_writable: bool,
}

impl SandboxSpec {
    /// 简单形态：只有「不可读路径」与「只读策略目录」，无祖先链、无通配、无例外（单测用）。
    pub fn permissive(deny_read: Vec<PathBuf>, policy_dirs: Vec<PathBuf>) -> Self {
        Self {
            level: SandboxLevel::Permissive,
            deny_read: deny_read.into_iter().map(DenyRead::plain).collect(),
            deny_globs: Vec::new(),
            guard_paths: Vec::new(),
            policy_dirs,
            deny_write: Vec::new(),
            deny_write_globs: Vec::new(),
            write_roots: Vec::new(),
            escalate_write: Vec::new(),
            network: NetworkMode::Open,
            temp_writable: true,
        }
    }

    /// 空 spec（无 deny、无策略目录）：`Off` 级别的载体。
    pub fn empty(level: SandboxLevel) -> Self {
        Self {
            level,
            deny_read: Vec::new(),
            deny_globs: Vec::new(),
            guard_paths: Vec::new(),
            policy_dirs: Vec::new(),
            deny_write: Vec::new(),
            deny_write_globs: Vec::new(),
            write_roots: Vec::new(),
            escalate_write: Vec::new(),
            network: NetworkMode::Open,
            temp_writable: true,
        }
    }

    /// 严格级别的简单形态（单测用）：可写根 + 不可读路径 + 只读策略目录。
    pub fn strict(
        write_roots: Vec<PathBuf>,
        deny_read: Vec<PathBuf>,
        policy_dirs: Vec<PathBuf>,
    ) -> Self {
        let mut spec = Self::permissive(deny_read, policy_dirs);
        spec.level = SandboxLevel::Strict;
        spec.write_roots = write_roots;
        spec
    }

    /// 脚本执行者的受限沙箱构造点（opt-in，change add-cron-script-executor-dec22）。在既有
    /// SandboxSpec（由 super::sandbox_spec::build 装配，带全部 deny / 策略目录 / 祖先链 /
    /// 委托通道保护）之上收窄，不放宽任何既有保护：
    ///
    /// - 只接受 strict：permissive / off 无法按声明强制写入范围（ADR 0016 裁决三），拒绝。
    /// - 可写根 = write_dirs（canonicalize 后必须落在目标 vault 内），不再追加临时目录、vault 根、
    ///   写授权（探针 1）。
    /// - 网络档显式传入：Offline（不联网）或 NetworkApproved（只外连、不监听）。Open 拒绝——
    ///   脚本不允许隐式全开，MUST NOT 从 net_hosts 非空推断授权，未授权默认不联网。
    /// - 清空 escalate_write：脚本执行者 MUST NOT 使用 escalate（ADR 0016 第 3 节）。
    pub fn script_sandbox(
        mut base: SandboxSpec,
        vault_root: &Path,
        write_dirs: &[PathBuf],
        network: NetworkMode,
    ) -> Result<SandboxSpec, SandboxError> {
        if base.level != SandboxLevel::Strict {
            return Err(SandboxError::new(
                "脚本执行者只在 strict 沙箱级别下运行：permissive / off 无法按声明强制写入范围",
            ));
        }
        if network == NetworkMode::Open {
            return Err(SandboxError::new(
                "脚本执行者必须显式声明网络档（Offline 或 NetworkApproved），不允许 Open",
            ));
        }
        let vault = canonicalize_lenient(vault_root)?;
        let mut roots: Vec<PathBuf> = Vec::new();
        for dir in write_dirs {
            let canonical = canonicalize_lenient(dir)?;
            if !canonical.starts_with(&vault) {
                return Err(SandboxError::new(format!(
                    "脚本声明目录不在目标 vault 内：{}",
                    dir.display()
                )));
            }
            if !roots.contains(&canonical) {
                roots.push(canonical);
            }
        }
        base.write_roots = roots;
        base.temp_writable = false;
        base.network = network;
        base.escalate_write.clear();
        Ok(base)
    }
}

/// 沙箱无法建立（或启动器自身失败）的原因。调用方回 `cli_sandbox_unavailable`，命令不执行。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SandboxError {
    pub reason: String,
}

impl SandboxError {
    pub fn new(reason: impl Into<String>) -> Self {
        Self {
            reason: reason.into(),
        }
    }

    /// 给模型 / 人看的报错文案（design §2a 原文）。
    pub fn user_message(&self) -> String {
        format!(
            "无法建立命令沙箱（{}），命令未执行。如需临时继续使用命令，可把 `.lumir/permissions.json` 的 `sandbox` 设为 `off`，期间隐私不保证。",
            self.reason
        )
    }
}

/// 真正要 spawn 的命令。`sandboxed` 为真表示 `program` 是沙箱启动器（其 stderr 前缀 / 退出码
/// 有特殊含义，见 [`classify_launcher_failure`]）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LaunchPlan {
    pub program: OsString,
    pub args: Vec<OsString>,
    pub sandboxed: bool,
}

impl LaunchPlan {
    fn direct(program: &OsStr, args: &[String]) -> Self {
        Self {
            program: program.to_os_string(),
            args: args.iter().map(OsString::from).collect(),
            sandboxed: false,
        }
    }
}

/// 沙箱后端端口。
pub trait SandboxBackend: Send + Sync {
    fn wrap(
        &self,
        spec: &SandboxSpec,
        program: &OsStr,
        args: &[String],
    ) -> Result<LaunchPlan, SandboxError>;
}

/// 按 spec 的级别决定是否经后端：`Off` 不经沙箱直接 spawn（vault 工具对 deny 的拦截不变，
/// 由别处保证）；其余级别必须由后端成功包装，失败即 `Err`——不存在「失败时回退无沙箱」的路径。
pub fn plan_launch(
    backend: &dyn SandboxBackend,
    spec: &SandboxSpec,
    program: &OsStr,
    args: &[String],
) -> Result<LaunchPlan, SandboxError> {
    match spec.level {
        SandboxLevel::Off => Ok(LaunchPlan::direct(program, args)),
        SandboxLevel::Permissive | SandboxLevel::Strict => backend.wrap(spec, program, args),
    }
}

/// 生产环境的后端：macOS 是 Seatbelt，其他平台是「不可用」。
pub fn production_backend() -> &'static dyn SandboxBackend {
    #[cfg(target_os = "macos")]
    {
        &SeatbeltBackend::SYSTEM
    }
    #[cfg(not(target_os = "macos"))]
    {
        &UnavailableBackend
    }
}

/// `cli_run` 默认用的后端：非测试构建恒为 [`production_backend`]。
#[cfg(not(test))]
pub fn default_backend() -> &'static dyn SandboxBackend {
    production_backend()
}

/// 测试构建：与沙箱无关的既有 `cli_run` 单测走直通（Linux CI 上没有 `sandbox-exec`）；
/// 沙箱行为的测试显式传入真实后端。
#[cfg(test)]
pub fn default_backend() -> &'static dyn SandboxBackend {
    &Passthrough
}

/// 非 macOS 适配：沙箱不可用。
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub struct UnavailableBackend;

impl SandboxBackend for UnavailableBackend {
    fn wrap(
        &self,
        _spec: &SandboxSpec,
        _program: &OsStr,
        _args: &[String],
    ) -> Result<LaunchPlan, SandboxError> {
        Err(SandboxError::new("当前平台不是 macOS，没有可用的沙箱后端"))
    }
}

/// 直通适配：**仅测试构建存在**。非测试构建里没有这个类型，任何引用它的代码都编译不过。
#[cfg(test)]
pub struct Passthrough;

#[cfg(test)]
impl SandboxBackend for Passthrough {
    fn wrap(
        &self,
        _spec: &SandboxSpec,
        program: &OsStr,
        args: &[String],
    ) -> Result<LaunchPlan, SandboxError> {
        Ok(LaunchPlan::direct(program, args))
    }
}

/// macOS Seatbelt 适配：`sandbox-exec -p <规则> -D<键>=<值>… -- <command> <args…>`。
/// `sandbox-exec` 在同一进程里施加规则后 `execvp` 目标命令，因此 pid / 进程组不变，
/// 既有的 killpg 清理与超时语义原样成立。
#[cfg(any(target_os = "macos", test))]
pub struct SeatbeltBackend {
    exec: &'static str,
}

#[cfg(any(target_os = "macos", test))]
impl SeatbeltBackend {
    pub const SYSTEM_EXEC: &'static str = "/usr/bin/sandbox-exec";
    pub const SYSTEM: SeatbeltBackend = SeatbeltBackend {
        exec: Self::SYSTEM_EXEC,
    };

    /// 指向别处的启动器路径（测试用：模拟 `sandbox-exec` 不存在）。
    #[cfg(test)]
    pub const fn with_exec(exec: &'static str) -> Self {
        Self { exec }
    }
}

#[cfg(any(target_os = "macos", test))]
impl SandboxBackend for SeatbeltBackend {
    fn wrap(
        &self,
        spec: &SandboxSpec,
        program: &OsStr,
        args: &[String],
    ) -> Result<LaunchPlan, SandboxError> {
        if !Path::new(self.exec).is_file() {
            return Err(SandboxError::new(format!("{} 不存在", self.exec)));
        }
        let rules = match spec.level {
            SandboxLevel::Strict => render_strict(spec)?,
            _ => render_permissive(spec)?,
        };
        let mut launch_args: Vec<OsString> = vec!["-p".into(), rules.profile.into()];
        for (key, value) in &rules.params {
            let mut arg = OsString::from(format!("-D{key}="));
            arg.push(value);
            launch_args.push(arg);
        }
        launch_args.push("--".into());
        launch_args.push(program.to_os_string());
        launch_args.extend(args.iter().map(OsString::from));
        Ok(LaunchPlan {
            program: self.exec.into(),
            args: launch_args,
            sandboxed: true,
        })
    }
}

/// 生成的 Seatbelt 规则与它引用的参数（值均已 `realpath` 规范化）。
#[cfg(any(target_os = "macos", test))]
#[derive(Debug, PartialEq, Eq)]
pub struct SeatbeltRules {
    pub profile: String,
    pub params: Vec<(String, PathBuf)>,
}

/// 参数池：同一条规范路径只占一个参数（例外路径、祖先链经常重复）。
#[cfg(any(target_os = "macos", test))]
struct ParamPool {
    params: Vec<(String, PathBuf)>,
}

#[cfg(any(target_os = "macos", test))]
impl ParamPool {
    /// 返回路径对应的参数名；首次出现按 `label` 命名。
    fn key(&mut self, label: &str, path: PathBuf) -> String {
        if let Some((key, _)) = self.params.iter().find(|(_, existing)| *existing == path) {
            return key.clone();
        }
        let key = format!("{label}_{}", self.params.len());
        self.params.push((key.clone(), path));
        key
    }
}

/// 一条 `subpath` 过滤器，可带例外：`(require-all (subpath P) (require-not (subpath X)) …)`。
#[cfg(any(target_os = "macos", test))]
fn subpath_filter(
    pool: &mut ParamPool,
    label: &str,
    entry: &DenyRead,
) -> Result<String, SandboxError> {
    let base = format!(
        "(subpath (param \"{}\"))",
        pool.key(label, canonicalize_lenient(&entry.path)?)
    );
    if entry.except.is_empty() {
        return Ok(base);
    }
    let mut nots = String::new();
    for except in &entry.except {
        let key = pool.key("EXCEPT", canonicalize_lenient(except)?);
        nots.push_str(&format!(" (require-not (subpath (param \"{key}\")))"));
    }
    Ok(format!("(require-all {base}{nots})"))
}

/// `Policy` 的模式段翻成 Seatbelt 正则（相对 `root`；`root` 经 `regex-quote` 取自参数，不拼进规则文本）。
/// 语义与 `Policy::matches` 对齐：命中任一前缀即覆盖其子树，故以 `(/.*)?$` 收尾；`**` 段匹配零段或多段，
/// 段内 `*` 不跨 `/`；其余字符一律转义（`"` 与控制字符无法安全转义，按「任意一个字符」放宽——只会多拒不会少拒）。
/// 不使用 `(?i)`：路径过滤本身大小写不敏感。以 `dir_only` 区分「只匹配目录」的细节不翻译（文件与目录同名时多拒）。
#[cfg(any(target_os = "macos", test))]
pub fn glob_regex_tail(segments: &[String]) -> Result<String, SandboxError> {
    let mut out = String::new();
    for segment in segments {
        if segment == "**" {
            out.push_str("(/[^/]+)*");
            continue;
        }
        out.push('/');
        let mut previous_star = false;
        for ch in segment.chars() {
            match ch {
                '*' => {
                    if !previous_star {
                        out.push_str("[^/]*");
                    }
                    previous_star = true;
                    continue;
                }
                '"' | '\\' => out.push('.'),
                c if c.is_control() => out.push('.'),
                '.' | '^' | '$' | '+' | '?' | '(' | ')' | '[' | ']' | '{' | '}' | '|' => {
                    out.push('\\');
                    out.push(ch);
                }
                c => out.push(c),
            }
            previous_star = false;
        }
    }
    out.push_str("(/.*)?$");
    // 单条正则字面量上限约 1 KB（探针 P2）：留余量，超长按失败处理（fail-closed）。
    if out.len() > 900 {
        return Err(SandboxError::new("deny 模式太长，无法翻成沙箱规则"));
    }
    Ok(out)
}

#[cfg(any(target_os = "macos", test))]
fn glob_filter(pool: &mut ParamPool, glob: &DenyGlob) -> Result<String, SandboxError> {
    let root_key = pool.key("GLOB_ROOT", canonicalize_lenient(&glob.root)?);
    let tail = glob_regex_tail(&glob.segments)?;
    // 普通字符串字面量（不是 #"..." 正则字面量）：反斜杠要写成两个。
    let tail = tail.replace('\\', "\\\\");
    let base =
        format!("(regex (string-append \"^\" (regex-quote (param \"{root_key}\")) \"{tail}\"))");
    if glob.except.is_empty() {
        return Ok(base);
    }
    let mut nots = String::new();
    for except in &glob.except {
        let key = pool.key("EXCEPT", canonicalize_lenient(except)?);
        nots.push_str(&format!(" (require-not (subpath (param \"{key}\")))"));
    }
    Ok(format!("(require-all {base}{nots})"))
}

/// 宽松级别规则：`(allow default)` 打底，所有 deny 追加在后（后写的匹配规则优先）。
#[cfg(any(target_os = "macos", test))]
pub fn render_permissive(spec: &SandboxSpec) -> Result<SeatbeltRules, SandboxError> {
    let mut profile = String::from("(version 1)\n(allow default)\n");
    let mut pool = ParamPool { params: Vec::new() };
    append_deny_block(&mut profile, &mut pool, spec)?;
    Ok(SeatbeltRules {
        profile,
        params: pool.params,
    })
}

/// 严格级别的基础策略：Codex `seatbelt_base_policy.sbpl`（Apache-2.0）原文，以 `(deny default)` 起头。
#[cfg(any(target_os = "macos", test))]
const STRICT_BASE_POLICY: &str = include_str!("prompts/seatbelt_base_policy.sbpl");

/// 严格级别的 Lumir 增补（改写自 Codex seatbelt_network_policy.sbpl，署名见 NOTICE）：全盘可读。
/// 网络放行本身不在这里写死，由 render_strict 按 NetworkMode 发射。固定部分里不出现
/// (allow job-creation)（放行后 launchctl submit 能起沙箱外的任务）。
#[cfg(any(target_os = "macos", test))]
const STRICT_ADDITIONS_READ: &str = r#"
; ---- Lumir additions (strict level) ----
; read: the whole filesystem; deny entries are appended at the very end (last matching rule wins).
(allow file-read*)
"#;

/// 网络引导（改写自 Codex seatbelt_network_policy.sbpl，署名见 NOTICE）：DNS / TLS 校验所需的
/// mach 服务与 sysctl。这些放行本身不等于联网——真正的联网由 render_strict 按 NetworkMode
/// 发射的 network-outbound / network-inbound 规则决定；Offline 档不发射这一段。
/// TrustEvaluationAgent 的 mach-lookup 必须放行，否则 curl 的 TLS 校验失败（第 2 环探针 P6）。
#[cfg(any(target_os = "macos", test))]
const STRICT_ADDITIONS_NET_BOOTSTRAP: &str = r#"
(allow system-socket (require-all (socket-domain AF_SYSTEM) (socket-protocol 2)))
(allow mach-lookup
  (global-name "com.apple.bsd.dirhelper")
  (global-name "com.apple.system.opendirectoryd.membership")
  (global-name "com.apple.SecurityServer")
  (global-name "com.apple.networkd")
  (global-name "com.apple.ocspd")
  (global-name "com.apple.trustd.agent")
  (global-name "com.apple.TrustEvaluationAgent")
  (global-name "com.apple.SystemConfiguration.DNSConfiguration")
  (global-name "com.apple.SystemConfiguration.configd"))
(allow sysctl-read (sysctl-name-regex #"^net.routetable"))
"#;

/// 严格级别规则：Codex 基础策略（默认拒绝）+ 全盘读 + 只写 `write_roots` 与临时目录 + 网络 + `.git` 只读 +
/// 单次提权写路径 + 与宽松级别共用的 deny 块（不可读路径、`.lumir/` 只读、祖先链、委托通道）。
///
/// 规则顺序即语义（后写的匹配规则优先）：基础 allow → 可写根 → 各可写根下任意深度的 `.git` 只读 →
/// 提权 allow（**可以**重新放开 `.git`，这是 `git commit` 的路径）→ 共用 deny 块（盖过提权）。
#[cfg(any(target_os = "macos", test))]
pub fn render_strict(spec: &SandboxSpec) -> Result<SeatbeltRules, SandboxError> {
    let mut profile = String::from(STRICT_BASE_POLICY);
    profile.push_str(STRICT_ADDITIONS_READ);
    // 网络档：模型命令全开；脚本任务按显式传入的 Offline / NetworkApproved 发射。
    match spec.network {
        NetworkMode::Open => {
            profile.push_str("\n; network: unrestricted (model commands, ADR 0011 section 4).\n");
            profile.push_str("(allow network-outbound)\n");
            profile.push_str("(allow network-inbound)\n");
            profile.push_str(STRICT_ADDITIONS_NET_BOOTSTRAP);
        }
        NetworkMode::NetworkApproved => {
            profile.push_str("\n; network: outbound only (explicitly approved script task); no inbound listen.\n");
            profile.push_str("(allow network-outbound)\n");
            profile.push_str(STRICT_ADDITIONS_NET_BOOTSTRAP);
        }
        NetworkMode::Offline => {
            profile.push_str("\n; network: closed (script task with empty net_hosts); no outbound, no inbound.\n");
            profile.push_str("(deny network-outbound)\n");
            profile.push_str("(deny network-inbound)\n");
        }
    }
    let mut pool = ParamPool { params: Vec::new() };
    // 可写根：写授权 / 当前 vault；脚本执行者（temp_writable = false）不追加临时目录。
    let mut writable: Vec<PathBuf> = Vec::new();
    for root in &spec.write_roots {
        writable.push(canonicalize_lenient(root)?);
    }
    if spec.temp_writable {
        writable.push(canonicalize_lenient(Path::new("/tmp"))?);
        writable.push(canonicalize_lenient(Path::new("/var/tmp"))?);
        writable.push(canonicalize_lenient(&std::env::temp_dir())?);
    }
    writable.dedup();
    let mut seen: Vec<PathBuf> = Vec::new();
    profile.push_str(if spec.temp_writable {
        "\n; write: vault root, write grants and temp dirs only.\n"
    } else {
        "\n; write: declared script write dirs only (temp dirs narrowed out).\n"
    });
    for root in &writable {
        if seen.contains(root) {
            continue;
        }
        seen.push(root.clone());
        let key = pool.key("WRITE_ROOT", root.clone());
        profile.push_str(&format!(
            "(allow file-write* (subpath (param \"{key}\")))\n"
        ));
    }
    // `.git` 只读：只对 vault 根与写授权（不含临时目录）生效，任意深度；大小写不敏感（APFS）。
    profile
        .push_str("\n; .git is read-only under every writable project root (Codex precedent).\n");
    for root in &spec.write_roots {
        let key = pool.key("WRITE_ROOT", canonicalize_lenient(root)?);
        profile.push_str(&format!(
            "(deny file-write* (regex (string-append \"^\" (regex-quote (param \"{key}\")) \"(/.*)?/[.]git(/.*)?$\")))\n"
        ));
    }
    if !spec.escalate_write.is_empty() {
        profile.push_str("\n; one-call write escalation (approved): writes only, never reads.\n");
    }
    for path in &spec.escalate_write {
        let key = pool.key("ESCALATE", canonicalize_lenient(path)?);
        profile.push_str(&format!(
            "(allow file-write* (subpath (param \"{key}\")))\n"
        ));
    }
    // 提权放开 `.git` 是为了 `git commit`（写 index / objects / refs / logs / HEAD / COMMIT_EDITMSG），**不是**为了
    // 写 `hooks/` 与 `config`：用户在终端里运行 git 时它们会在沙箱外执行（`core.hooksPath` / `core.fsmonitor` /
    // hook 脚本），等于委托沙箱外程序代为执行（评审 review-c-r1 P2-4）。这两处在提权放行**之后**重新拒写。
    // 覆盖面：各可写根与各提权路径之下任意深度的 `.git`；提权路径自身落在 `.git` 之内时按该 `.git` 目录计。
    let mut git_scopes: Vec<PathBuf> = Vec::new();
    for root in spec.write_roots.iter().chain(spec.escalate_write.iter()) {
        let root = canonicalize_lenient(root)?;
        if !git_scopes.contains(&root) {
            git_scopes.push(root);
        }
    }
    if !git_scopes.is_empty() {
        profile.push_str(
            "\n; hooks/ and config inside .git stay read-only even when .git is escalated.\n",
        );
    }
    for scope in &git_scopes {
        let key = pool.key("GIT_SCOPE", scope.clone());
        profile.push_str(&format!(
            "(deny file-write* (regex (string-append \"^\" (regex-quote (param \"{key}\")) \"(/.*)?/[.]git/{GIT_PROTECTED}$\")))\n"
        ));
    }
    for path in &spec.escalate_write {
        let canonical = canonicalize_lenient(path)?;
        let mut gitdir = PathBuf::new();
        let mut found = false;
        for component in canonical.components() {
            gitdir.push(component.as_os_str());
            if component.as_os_str().to_string_lossy() == ".git" {
                found = true;
                break;
            }
        }
        if found {
            let key = pool.key("GIT_DIR", gitdir);
            profile.push_str(&format!(
                "(deny file-write* (regex (string-append \"^\" (regex-quote (param \"{key}\")) \"/{GIT_PROTECTED}$\")))\n"
            ));
        }
    }
    profile.push_str("\n; ---- generated deny block (appended last) ----\n");
    append_deny_block(&mut profile, &mut pool, spec)?;
    Ok(SeatbeltRules {
        profile,
        params: pool.params,
    })
}

/// `.git` 里提权也不放开的路径（相对 `.git/`；POSIX ERE 交替，不含 `?:`）：主仓库与子模块 / worktree 的 `hooks/`、
/// `config`、`config.worktree`。分支名叫 `config` 的 `refs/heads/config` 不在其内（锚在 `.git/` 之后的固定位置）。
#[cfg(any(target_os = "macos", test))]
const GIT_PROTECTED: &str = "(hooks(/.*)?|config|config[.]worktree|modules/.+/(hooks(/.*)?|config|config[.]worktree)|worktrees/[^/]+/(hooks(/.*)?|config[.]worktree))";

/// 两个级别共用的收尾 deny 块（**必须追加在全部 allow 之后**）：不可读路径、策略目录只读、祖先链不可改名 / 删除、
/// 委托执行通道。
#[cfg(any(target_os = "macos", test))]
fn append_deny_block(
    profile: &mut String,
    pool: &mut ParamPool,
    spec: &SandboxSpec,
) -> Result<(), SandboxError> {
    // 需要「不可改名 / 不可删除」的祖先链（去重后各一条 literal 规则）。
    let mut chain: Vec<PathBuf> = Vec::new();
    let mut add_chain = |path: &Path| -> Result<(), SandboxError> {
        let path = canonicalize_lenient(path)?;
        // 一直到 `/`（含自身）：改名任何一级祖先都会让按旧路径生成的规则失配。
        for ancestor in path.ancestors() {
            if !chain.iter().any(|existing| existing == ancestor) {
                chain.push(ancestor.to_path_buf());
            }
        }
        Ok(())
    };

    // 1. 不可读路径（当前 vault 的 deny / 其他 vault 根 / 被授权 vault 的 deny，由调用方合并）。
    let mut unlink_filters: Vec<String> = Vec::new();
    for entry in &spec.deny_read {
        let filter = subpath_filter(pool, "DENY_READ", entry)?;
        profile.push_str(&format!("(deny file-read* {filter})\n"));
        unlink_filters.push(filter);
        add_chain(&entry.path)?;
    }
    for glob in &spec.deny_globs {
        let filter = glob_filter(pool, glob)?;
        profile.push_str(&format!("(deny file-read* {filter})\n"));
        unlink_filters.push(filter);
        add_chain(&glob.root)?;
    }
    for guard in &spec.guard_paths {
        add_chain(guard)?;
    }
    // 2. 策略目录只读：保护策略文件不被命令改写；它的祖先链（含 vault 根，一直到 `/`）同样不能改名 / 删除。
    for dir in &spec.policy_dirs {
        let key = pool.key("POLICY_DIR", canonicalize_lenient(dir)?);
        profile.push_str(&format!("(deny file-write* (subpath (param \"{key}\")))\n"));
        add_chain(dir)?;
    }
    // 2b. 额外的写拒绝（被写授权覆盖的其他 vault：授权范围之外的部分与它的 deny 路径）。
    for entry in &spec.deny_write {
        let filter = subpath_filter(pool, "DENY_WRITE", entry)?;
        profile.push_str(&format!("(deny file-write* {filter})\n"));
    }
    for glob in &spec.deny_write_globs {
        let filter = glob_filter(pool, glob)?;
        profile.push_str(&format!("(deny file-write* {filter})\n"));
    }
    // 3. 不可读路径本身（含子树里的每一项）与祖先链不可改名 / 删除（探针 2026-12-12：改名的源端由
    //    `file-write-unlink` 管，目的端由 `file-write-create` 管；拦住源端即可）。
    for filter in &unlink_filters {
        profile.push_str(&format!("(deny file-write-unlink {filter})\n"));
    }
    for path in chain {
        let key = pool.key("CHAIN", path);
        profile.push_str(&format!(
            "(deny file-write-unlink (literal (param \"{key}\")))\n"
        ));
        // clonefile(2) 只检查**源目录本身**：克隆一个 deny 路径的祖先（vault 根、其父目录……）会把整棵子树
        // 带到规则覆盖不到的新路径下（评审 review-b-r1 P1-1，实测 python ctypes 一行即可）。按路径收窄：
        // 只拒绝以祖先链上的目录为源的克隆（实测 literal 过滤有效，subpath 对「源」无效），
        // 其余目录 / 文件的 cp -c 照常。
        profile.push_str(&format!("(deny file-clone (literal (param \"{key}\")))\n"));
    }
    // 4. 委托执行通道（探针 P5）。`osascript` 走 Apple Events；`open -a` 走 LaunchServices
    //    （不受 appleevent-send 约束），两个 mach 服务一并拦掉，`open` 在启动任何应用之前就失败。
    profile.push_str("(deny appleevent-send)\n");
    profile.push_str(
        "(deny mach-lookup (global-name \"com.apple.lsd.modifydb\") (global-name \"com.apple.lsd.mapdb\"))\n",
    );
    Ok(())
}

/// `realpath`，但允许路径尚不存在：对最深的已存在祖先做 `realpath`，再把不存在的尾部原样接回。
/// 这样「还没创建的 `.lumir/`」「尚不存在的 deny 目录」也能在以后被创建时被规则覆盖
/// （`subpath` 匹配目录本身，创建动作同样命中）。拒绝相对路径与尾部里的 `..`——
/// 它们无法被可靠地规范化，宁可让沙箱建不起来也不静默失配。
pub fn canonicalize_lenient(path: &Path) -> Result<PathBuf, SandboxError> {
    if !path.is_absolute() {
        return Err(SandboxError::new(format!(
            "沙箱路径必须是绝对路径：{}",
            path.display()
        )));
    }
    let mut existing: &Path = path;
    let mut tail: Vec<&OsStr> = Vec::new();
    loop {
        match std::fs::canonicalize(existing) {
            Ok(real) => {
                let mut result = real;
                for part in tail.iter().rev() {
                    result.push(part);
                }
                return Ok(result);
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                // `Path::file_name` 对以 `..` 结尾的路径返回 None：同样拒绝。
                let (Some(parent), Some(name)) = (existing.parent(), existing.file_name()) else {
                    return Err(SandboxError::new(format!(
                        "沙箱路径含无法规范化的片段（不存在的 `..` 或根）：{}",
                        path.display()
                    )));
                };
                if Path::new(name)
                    .components()
                    .any(|c| matches!(c, Component::ParentDir))
                {
                    return Err(SandboxError::new(format!(
                        "沙箱路径含无法规范化的 `..`：{}",
                        path.display()
                    )));
                }
                tail.push(name);
                existing = parent;
            }
            Err(e) => {
                return Err(SandboxError::new(format!(
                    "无法规范化沙箱路径 {}：{e}",
                    path.display()
                )))
            }
        }
    }
}

/// 沙箱启动器自身失败的判定（命令并未真正执行）。只在 `LaunchPlan::sandboxed` 时调用。
#[derive(Debug, PartialEq, Eq)]
pub enum LauncherFailure {
    /// 目标命令不存在 / 不可执行（`execvp()` 失败）：与无沙箱时的 `cli_spawn_failed` 同口径。
    CommandNotRunnable(String),
    /// 规则编译失败、`sandbox_apply` 失败等：沙箱没建起来，命令未执行。
    SandboxUnavailable(String),
}

/// `sandbox-exec` 自身的失败信息固定以 `sandbox-exec: ` 开头、退出码为 64 / 65 / 71
/// （实测：规则编译失败 65、`execvp` 失败 71）。命令自己的输出恰好长这样只会被当成失败，
/// 不会反过来放行任何东西。
pub fn classify_launcher_failure(exit_code: Option<i32>, stderr: &[u8]) -> Option<LauncherFailure> {
    if !matches!(exit_code, Some(64) | Some(65) | Some(71)) {
        return None;
    }
    let text = String::from_utf8_lossy(stderr);
    let first = text.lines().next()?;
    let rest = first.strip_prefix("sandbox-exec: ")?;
    if rest.starts_with("execvp() of ") {
        let detail = rest.rsplit_once(" failed: ").map_or(rest, |(_, d)| d);
        return Some(LauncherFailure::CommandNotRunnable(detail.to_string()));
    }
    Some(LauncherFailure::SandboxUnavailable(rest.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(deny: &[&str], policy: &[&str]) -> SandboxSpec {
        SandboxSpec::permissive(
            deny.iter().map(PathBuf::from).collect(),
            policy.iter().map(PathBuf::from).collect(),
        )
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lumir-sandbox-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rules_put_every_deny_after_allow_default_and_pass_paths_only_as_params() {
        let dir = temp_dir("rules");
        let secret = dir.join("fin\"ance (x)");
        std::fs::create_dir_all(&secret).unwrap();
        let rules = render_permissive(&spec(
            &[secret.to_str().unwrap()],
            &[dir.join(".lumir").to_str().unwrap()],
        ))
        .unwrap();
        let profile = &rules.profile;
        let allow_default = profile.find("(allow default)").unwrap();
        for deny in profile.match_indices("(deny ") {
            assert!(
                deny.0 > allow_default,
                "deny 必须在 allow default 之后：{profile}"
            );
        }
        assert_eq!(
            profile.matches("(allow").count(),
            1,
            "规则里只允许出现 allow default 一条 allow：{profile}"
        );
        assert!(!profile.contains("job-creation"), "{profile}");
        assert!(!profile.contains("(?i"), "{profile}");
        assert!(profile.contains("(deny appleevent-send)"), "{profile}");
        assert!(
            profile.contains(
                "(deny mach-lookup (global-name \"com.apple.lsd.modifydb\") (global-name \"com.apple.lsd.mapdb\"))"
            ),
            "{profile}"
        );
        assert!(
            profile.contains("(deny file-read* (subpath (param \"DENY_READ_0\")))"),
            "{profile}"
        );
        assert!(
            profile.contains("(deny file-write* (subpath (param \"POLICY_DIR_"),
            "{profile}"
        );
        // 路径只经参数传入：带引号 / 括号的路径不会出现在规则文本里。
        assert!(!profile.contains("finance"), "{profile}");
        assert!(!profile.contains(dir.to_str().unwrap()), "{profile}");
        assert_eq!(rules.params[0].0, "DENY_READ_0");
        // 祖先链：deny 路径与策略目录各自到 `/` 的每一级祖先都有一条 literal 的 unlink 拒绝（去重）。
        let real_dir = std::fs::canonicalize(&dir).unwrap();
        for ancestor in real_dir.ancestors() {
            assert!(
                rules.params.iter().any(|(_, p)| p == ancestor),
                "祖先 {} 没有参数：{rules:?}",
                ancestor.display()
            );
        }
        assert!(
            profile.matches("(deny file-write-unlink (literal").count()
                >= real_dir.ancestors().count(),
            "{profile}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn params_are_canonicalized_and_deduplicated() {
        let dir = temp_dir("canon");
        std::fs::create_dir_all(dir.join("a")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.join("a"), dir.join("link")).unwrap();
        let via_dots = dir.join("a").join("..").join("a");
        let via_link = dir.join("link");
        let rules = render_permissive(&spec(
            &[
                dir.join("a").to_str().unwrap(),
                via_dots.to_str().unwrap(),
                via_link.to_str().unwrap(),
            ],
            &[],
        ))
        .unwrap();
        let real = std::fs::canonicalize(dir.join("a")).unwrap();
        let deny_params: Vec<_> = rules
            .params
            .iter()
            .filter(|(key, _)| key.starts_with("DENY_READ"))
            .collect();
        assert_eq!(
            deny_params,
            vec![&("DENY_READ_0".to_string(), real)],
            "三种写法规范化后是同一条：只出一个 deny 参数、且是 realpath"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn not_yet_existing_paths_keep_their_tail_under_the_canonical_ancestor() {
        let dir = temp_dir("lenient");
        let real_dir = std::fs::canonicalize(&dir).unwrap();
        let got = canonicalize_lenient(&dir.join(".lumir")).unwrap();
        assert_eq!(got, real_dir.join(".lumir"));
        let got = canonicalize_lenient(&dir.join("x/y/z")).unwrap();
        assert_eq!(got, real_dir.join("x/y/z"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn unresolvable_paths_fail_rule_generation() {
        // 相对路径、尾部含 `..` 的不存在路径：不能可靠规范化，必须报错而不是静默失配。
        let relative = render_permissive(&spec(&["relative/path"], &[]));
        assert!(relative.is_err(), "{relative:?}");
        let dir = temp_dir("dotdot");
        let dotdot = dir.join("missing").join("..").join("x");
        let got = render_permissive(&spec(&[dotdot.to_str().unwrap()], &[]));
        assert!(got.is_err(), "{got:?}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn seatbelt_wrap_builds_sandbox_exec_argv_with_params_before_the_double_dash() {
        let dir = temp_dir("argv");
        let plan = SeatbeltBackend::SYSTEM
            .wrap(
                &spec(&[dir.to_str().unwrap()], &[]),
                OsStr::new("cat"),
                &["a b".to_string(), "-n".to_string()],
            )
            .unwrap_or_else(|e| panic!("本测试需要 /usr/bin/sandbox-exec（仅 macOS）：{e:?}"));
        assert!(plan.sandboxed);
        assert_eq!(plan.program, OsString::from("/usr/bin/sandbox-exec"));
        let args: Vec<String> = plan
            .args
            .iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(args[0], "-p");
        let real = std::fs::canonicalize(&dir).unwrap();
        assert_eq!(args[2], format!("-DDENY_READ_0={}", real.display()));
        // 所有 -D 参数都在 `--` 之前，命令与参数原样跟在后面。
        let split = args.iter().position(|a| a == "--").unwrap();
        assert!(
            args[2..split].iter().all(|a| a.starts_with("-D")),
            "{args:?}"
        );
        assert_eq!(&args[split..], ["--", "cat", "a b", "-n"]);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn missing_launcher_and_rule_failure_and_foreign_platform_are_unavailable() {
        let dir = temp_dir("unavail");
        let ok_spec = spec(&[dir.to_str().unwrap()], &[]);
        let missing = SeatbeltBackend::with_exec("/nonexistent/sandbox-exec");
        let err = missing.wrap(&ok_spec, OsStr::new("true"), &[]).unwrap_err();
        assert!(err.reason.contains("不存在"), "{err:?}");
        // 规则生成失败（相对路径）：与 sandbox-exec 是否存在无关——用不存在的启动器也先挡在存在性检查，
        // 这里换成一个必然存在的文件当启动器，单独覆盖「规则生成」这条失败路径。
        let err = SeatbeltBackend::with_exec("/bin/sh")
            .wrap(&spec(&["rel"], &[]), OsStr::new("true"), &[])
            .unwrap_err();
        assert!(err.reason.contains("绝对路径"), "{err:?}");
        let err = UnavailableBackend
            .wrap(&ok_spec, OsStr::new("true"), &[])
            .unwrap_err();
        assert!(err.reason.contains("macOS"), "{err:?}");
        // 文案是 design §2a 的原文骨架。
        let message = err.user_message();
        assert!(message.starts_with("无法建立命令沙箱（"), "{message}");
        assert!(message.contains("命令未执行"), "{message}");
        assert!(message.contains("`sandbox` 设为 `off`"), "{message}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn off_level_skips_the_backend_but_permissive_never_falls_back() {
        let dir = temp_dir("off");
        let mut off = spec(&[dir.to_str().unwrap()], &[]);
        off.level = SandboxLevel::Off;
        let plan =
            plan_launch(&UnavailableBackend, &off, OsStr::new("ls"), &["-l".into()]).unwrap();
        assert!(!plan.sandboxed);
        assert_eq!(plan.program, OsString::from("ls"));
        assert_eq!(plan.args, vec![OsString::from("-l")]);
        // 同一个不可用后端、非 Off 级别：必须报错，不得回退成无沙箱。
        let permissive = spec(&[dir.to_str().unwrap()], &[]);
        assert!(plan_launch(&UnavailableBackend, &permissive, OsStr::new("ls"), &[]).is_err());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn launcher_failures_are_classified_by_prefix_and_exit_code() {
        let exec_failed = b"sandbox-exec: execvp() of 'nope' failed: No such file or directory\n";
        assert_eq!(
            classify_launcher_failure(Some(71), exec_failed),
            Some(LauncherFailure::CommandNotRunnable(
                "No such file or directory".into()
            ))
        );
        let compile =
            b"sandbox-exec: invalid data type of path filter; expected pattern, got boolean\n";
        assert!(matches!(
            classify_launcher_failure(Some(65), compile),
            Some(LauncherFailure::SandboxUnavailable(_))
        ));
        // 命令自己的退出码 / 输出不被误判。
        assert_eq!(classify_launcher_failure(Some(1), compile), None);
        assert_eq!(classify_launcher_failure(Some(71), b"plain error\n"), None);
        assert_eq!(classify_launcher_failure(None, compile), None);
    }

    /// 直通适配必须只存在于测试构建（design §1：release 构建 MUST NOT 含它）。
    /// 类型本身在非测试构建里不存在，非测试代码引用它会编译失败——这条测试守住「定义上的
    /// `cfg(test)`」与「`default_backend` / `production_backend` 的非测试路径不碰它」的文本形状；
    /// 非测试编译与产物符号的核对见证据目录。
    #[test]
    fn passthrough_adapter_is_cfg_test_only() {
        let source = include_str!("sandbox.rs");
        let lines: Vec<&str> = source.lines().collect();
        let attrs_at = |idx: usize| -> Vec<&str> {
            lines[..idx]
                .iter()
                .rev()
                .take_while(|l| {
                    let t = l.trim_start();
                    t.starts_with("#[") || t.starts_with("///")
                })
                .copied()
                .collect()
        };
        let attrs_before = |needle: &str| -> Vec<&str> {
            let idx = lines
                .iter()
                .position(|l| l.trim_start().starts_with(needle))
                .unwrap_or_else(|| panic!("找不到 {needle}"));
            attrs_at(idx)
        };
        for needle in [
            "pub struct Passthrough;",
            "impl SandboxBackend for Passthrough",
        ] {
            assert!(
                attrs_before(needle)
                    .iter()
                    .any(|l| l.trim() == "#[cfg(test)]"),
                "{needle} 必须带 #[cfg(test)]"
            );
        }
        let fn_body = |needle: &str, nth: usize| -> (Vec<&str>, Vec<&str>) {
            let idx = lines
                .iter()
                .enumerate()
                .filter(|(_, l)| l.trim_start().starts_with(needle))
                .nth(nth)
                .unwrap_or_else(|| panic!("找不到 {needle}#{nth}"))
                .0;
            let end = lines[idx..].iter().position(|l| *l == "}").unwrap();
            (attrs_at(idx), lines[idx..idx + end].to_vec())
        };
        // default_backend 有两份：第一份（非测试）不得提到 Passthrough、必须是 cfg(not(test))。
        let (attrs, body) = fn_body("pub fn default_backend()", 0);
        assert!(
            attrs.iter().any(|l| l.trim() == "#[cfg(not(test))]"),
            "第一份 default_backend 必须是 #[cfg(not(test))]"
        );
        assert!(
            !body.iter().any(|l| l.contains("Passthrough")),
            "非测试的 default_backend 不得引用 Passthrough"
        );
        let (attrs, _) = fn_body("pub fn default_backend()", 1);
        assert!(attrs.iter().any(|l| l.trim() == "#[cfg(test)]"));
        // 生产后端选择也不含直通。
        let (_, body) = fn_body("pub fn production_backend()", 0);
        assert!(!body.iter().any(|l| l.contains("Passthrough")));
    }

    #[test]
    fn render_strict_honors_temp_writable_and_network_mode() {
        let dir = temp_dir("netmode");
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        let real_dir = std::fs::canonicalize(&dir).unwrap();
        let mut spec = SandboxSpec::strict(vec![dir.clone()], vec![], vec![dir.join(".lumir")]);
        // 缺省：网络全开、临时目录放开。
        let open = render_strict(&spec).unwrap();
        assert!(
            open.profile.contains("(allow network-outbound)"),
            "{open:?}"
        );
        assert!(open.profile.contains("(allow network-inbound)"), "{open:?}");
        assert!(
            !open.profile.contains("(deny network-outbound)"),
            "{open:?}"
        );
        let real_tmp = std::fs::canonicalize(std::env::temp_dir()).unwrap();
        assert!(
            open.params
                .iter()
                .any(|(k, p)| k.starts_with("WRITE_ROOT") && p == &real_tmp),
            "缺省必须放开临时目录：{open:?}"
        );
        // Offline：外连与入站都 deny，不出现任何 allow 网络。
        spec.network = NetworkMode::Offline;
        let offline = render_strict(&spec).unwrap();
        assert!(
            offline.profile.contains("(deny network-outbound)"),
            "{offline:?}"
        );
        assert!(
            offline.profile.contains("(deny network-inbound)"),
            "{offline:?}"
        );
        assert!(
            !offline.profile.contains("(allow network-outbound)"),
            "{offline:?}"
        );
        assert!(
            !offline.profile.contains("(allow network-inbound)"),
            "{offline:?}"
        );
        // NetworkApproved：只 outbound，无 inbound，但仍带网络引导。
        spec.network = NetworkMode::NetworkApproved;
        let approved = render_strict(&spec).unwrap();
        assert!(
            approved.profile.contains("(allow network-outbound)"),
            "{approved:?}"
        );
        assert!(
            !approved.profile.contains("(allow network-inbound)"),
            "{approved:?}"
        );
        assert!(
            approved.profile.contains("(allow mach-lookup"),
            "{approved:?}"
        );
        // temp_writable = false：只保留声明的写根，不追加临时目录。
        spec.temp_writable = false;
        let narrowed = render_strict(&spec).unwrap();
        let write_params: Vec<_> = narrowed
            .params
            .iter()
            .filter(|(k, _)| k.starts_with("WRITE_ROOT"))
            .collect();
        assert_eq!(write_params.len(), 1, "只保留声明的写根：{narrowed:?}");
        assert_eq!(write_params[0].1, real_dir, "{narrowed:?}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn script_sandbox_narrows_writes_rejects_non_strict_and_open() {
        let dir = temp_dir("script-sandbox");
        let vault = dir.join("vault");
        std::fs::create_dir_all(vault.join(".lumir")).unwrap();
        let declared = vault.join("logs");
        std::fs::create_dir_all(&declared).unwrap();
        let base = SandboxSpec::strict(vec![vault.clone()], vec![], vec![vault.join(".lumir")]);
        // 非 strict 拒绝。
        let mut perm = base.clone();
        perm.level = SandboxLevel::Permissive;
        assert!(SandboxSpec::script_sandbox(
            perm,
            &vault,
            std::slice::from_ref(&declared),
            NetworkMode::Offline
        )
        .is_err());
        // 网络档 Open 拒绝（脚本不允许隐式全开）。
        assert!(SandboxSpec::script_sandbox(
            base.clone(),
            &vault,
            std::slice::from_ref(&declared),
            NetworkMode::Open
        )
        .is_err());
        // 声明目录在 vault 外拒绝。
        let outside = dir.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        assert!(SandboxSpec::script_sandbox(
            base.clone(),
            &vault,
            std::slice::from_ref(&outside),
            NetworkMode::Offline
        )
        .is_err());
        // 合法：收窄到声明目录、关闭临时目录、网络档 = Offline、清空提权、保留 deny / 策略目录。
        let mut escalated = base.clone();
        escalated.escalate_write = vec![dir.join("x")];
        let narrowed = SandboxSpec::script_sandbox(
            escalated,
            &vault,
            std::slice::from_ref(&declared),
            NetworkMode::Offline,
        )
        .unwrap();
        assert_eq!(
            narrowed.write_roots,
            vec![std::fs::canonicalize(&declared).unwrap()]
        );
        assert!(!narrowed.temp_writable);
        assert_eq!(narrowed.network, NetworkMode::Offline);
        assert!(narrowed.escalate_write.is_empty());
        assert_eq!(narrowed.policy_dirs, base.policy_dirs);
        assert_eq!(narrowed.deny_read, base.deny_read);
        std::fs::remove_dir_all(&dir).ok();
    }
}
