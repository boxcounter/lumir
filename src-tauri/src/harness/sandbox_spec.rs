//! `cli_run` 沙箱输入的装配（change add-cli-run-sandbox-dec12 design `2 / `3）：把「当前 vault 的
//! 策略 + vault 注册表 + `grants`」翻成 [`SandboxSpec`]。规则文本与启动都在 [`super::sandbox`]，
//! 本模块只决定**哪些路径**不可读 / 要保护——匹配语义仍只在 `Policy::matches` 一处（模式的段语法由
//! `Policy::patterns` 暴露，译成 Seatbelt 正则只在 `sandbox::glob_regex_tail` 一处）。
//!
//! 来源三类（合并成同一份 `deny_read` / `deny_globs`）：
//! 1. 当前 vault 的 deny（字面路径 ⇒ `subpath`；带通配符 ⇒ 正则，并枚举盘上现有命中项做祖先链保护）；
//! 2. 其他已登记 vault 的根（排除当前 vault；被 `grants` 覆盖者除外）；
//! 3. 被授权 vault 自己的 deny（策略非法 ⇒ 该 vault 整体不可读并产生告警，不影响当前 vault 的回合）。
//!
//! 「授权覆盖一个 vault」= 授权路径是该 vault 的根或其祖先目录；授权路径**位于**一个 vault 里面时，
//! 该 vault 的根仍整体不可读，只挖掉授权子树（`require-not`，规则里没有 allow），该 vault 自己的 deny
//! 照样生效（不变量 3）。当前 vault 嵌在被拒的 vault 里时同样挖掉当前 vault。

use super::sandbox::{
    canonicalize_lenient, DenyGlob, DenyRead, SandboxError, SandboxLevel, SandboxSpec,
};
use crate::policy::{
    normalize_grant_path, GrantAccess, Policy, PolicyError, SandboxMode, POLICY_DIR_REL, POLICY_REL,
};
use std::path::{Path, PathBuf};

/// 给面板的告警（`harness_sandbox_state` 与每次装配同源）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SandboxWarning {
    /// 被授权的 vault 自己的策略文件非法：它整体不可读（对被授权方 fail-closed）。
    GrantedVaultInvalid { vault: PathBuf, reason: String },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SandboxPlan {
    pub spec: SandboxSpec,
    pub warnings: Vec<SandboxWarning>,
}

/// 装配失败的两种形态：当前 vault 的策略非法（沿用 `policy_invalid` 口径）/ 其余原因沙箱建不起来。
#[derive(Debug)]
pub enum PrepareError {
    PolicyInvalid(PolicyError),
    Unavailable(SandboxError),
}

/// 已登记 vault 的根（注册表是唯一真源）。单测里不读真实配置目录：默认空，可用 [`set_test_registry`] 注入。
pub fn registered_roots() -> Result<Vec<PathBuf>, SandboxError> {
    #[cfg(test)]
    {
        Ok(TEST_REGISTRY.with(|cell| cell.borrow().clone().unwrap_or_default()))
    }
    #[cfg(not(test))]
    {
        crate::vault_registry::registered_vault_paths()
            .map_err(|e| SandboxError::new(format!("无法读取 vault 注册表：{}", e.message)))
    }
}

#[cfg(test)]
thread_local! {
    static TEST_REGISTRY: std::cell::RefCell<Option<Vec<PathBuf>>> = const { std::cell::RefCell::new(None) };
}

/// 测试注入：本线程内 [`registered_roots`] 返回给定列表。
#[cfg(test)]
pub fn set_test_registry(roots: Vec<PathBuf>) {
    TEST_REGISTRY.with(|cell| *cell.borrow_mut() = Some(roots));
}

/// Lumir 的配置目录（`config::config_dir`，按 XDG / HOME 解析；注册表、其他 vault 的会话留存、provider key 都在里面）。
/// 取不到（HOME 与 XDG 都没有）= `None`，没有可保护的东西。单测里不碰真实配置目录：默认 `None`，可用
/// [`set_test_config_dir`] 注入。
pub fn sandbox_config_dir() -> Option<PathBuf> {
    #[cfg(test)]
    {
        TEST_CONFIG_DIR.with(|cell| cell.borrow().clone())
    }
    #[cfg(not(test))]
    {
        crate::config::config_dir().ok()
    }
}

#[cfg(test)]
thread_local! {
    static TEST_CONFIG_DIR: std::cell::RefCell<Option<PathBuf>> = const { std::cell::RefCell::new(None) };
}

/// 默认配置目录 `$HOME/.config/lumir`（`config_dir()` 在 `XDG_CONFIG_HOME` 未设置时落的位置）。
/// `XDG_CONFIG_HOME` 指向别处时它仍是用户真实的配置目录（里面有真实的 provider 密钥），所以也算受保护目录
///（change protect-lumir-config-read；Windows 没有这个默认位置）。HOME 取不到 = `None`，如实跳过。
/// 单测里不碰真实 HOME：默认 `None`，可用 [`set_test_home_config_dir`] 注入。
pub fn default_home_config_dir() -> Option<PathBuf> {
    #[cfg(test)]
    {
        TEST_HOME_CONFIG_DIR.with(|cell| cell.borrow().clone())
    }
    #[cfg(all(not(test), not(target_os = "windows")))]
    {
        std::env::var_os("HOME")
            .filter(|h| !h.is_empty())
            .map(|h| PathBuf::from(h).join(".config").join("lumir"))
    }
    #[cfg(all(not(test), target_os = "windows"))]
    {
        None
    }
}

#[cfg(test)]
thread_local! {
    static TEST_HOME_CONFIG_DIR: std::cell::RefCell<Option<PathBuf>> = const { std::cell::RefCell::new(None) };
}

/// 测试注入：本线程内 [`default_home_config_dir`] 返回给定目录。
#[cfg(test)]
pub fn set_test_home_config_dir(dir: Option<PathBuf>) {
    TEST_HOME_CONFIG_DIR.with(|cell| *cell.borrow_mut() = dir);
}

/// 系统账户数据库（`getpwuid_r(getuid())`）里的家目录下的 `.config/lumir`。进程环境变量 `HOME` 可被改写
/// （评测运行器即如此），此时 `HOME` 推导的目录不是用户真实的配置目录；账户库不受环境变量影响
///（change config-dir-real-home）。取不到（查询失败、家目录为空或非绝对路径、非 Unix）= `None`，如实跳过。
/// 单测里绝不查真实账户：默认 `None`，可用 [`set_test_account_home_config_dir`] 注入。
pub fn account_home_config_dir() -> Option<PathBuf> {
    #[cfg(test)]
    {
        TEST_ACCOUNT_HOME_CONFIG_DIR.with(|cell| cell.borrow().clone())
    }
    #[cfg(all(not(test), unix))]
    {
        account_home_dir().map(|h| h.join(".config").join("lumir"))
    }
    #[cfg(all(not(test), not(unix)))]
    {
        None
    }
}

#[cfg(all(not(test), unix))]
fn account_home_dir() -> Option<PathBuf> {
    use std::ffi::CStr;
    use std::os::unix::ffi::OsStrExt;
    // SAFETY: getpwuid_r 把结果写进调用方提供的 passwd 与 buf；buf 在读取 pw_dir 期间一直存活。
    unsafe {
        let mut buf = vec![0u8; 4096];
        loop {
            let mut pwd: libc::passwd = std::mem::zeroed();
            let mut result: *mut libc::passwd = std::ptr::null_mut();
            let rc = libc::getpwuid_r(
                libc::getuid(),
                &mut pwd,
                buf.as_mut_ptr() as *mut libc::c_char,
                buf.len(),
                &mut result,
            );
            if rc == libc::ERANGE && buf.len() < (1 << 20) {
                buf.resize(buf.len() * 2, 0);
                continue;
            }
            if rc != 0 || result.is_null() || pwd.pw_dir.is_null() {
                return None;
            }
            let dir = std::ffi::OsStr::from_bytes(CStr::from_ptr(pwd.pw_dir).to_bytes());
            let path = PathBuf::from(dir);
            return (path.is_absolute() && !dir.is_empty()).then_some(path);
        }
    }
}

#[cfg(test)]
thread_local! {
    static TEST_ACCOUNT_HOME_CONFIG_DIR: std::cell::RefCell<Option<PathBuf>> = const { std::cell::RefCell::new(None) };
}

/// 测试注入：本线程内 [`account_home_config_dir`] 返回给定目录。
#[cfg(test)]
pub fn set_test_account_home_config_dir(dir: Option<PathBuf>) {
    TEST_ACCOUNT_HOME_CONFIG_DIR.with(|cell| *cell.borrow_mut() = dir);
}

/// 全部受保护的配置目录：`config_dir()` 的解析结果 + 默认的 `$HOME/.config/lumir` + 账户库家目录下的 `.config/lumir`，规范化后相同只算一个。
/// 沙箱（`prepare`）与 vault 工具闸（`policy::in_lumir_config_dir`）共用这一个集合。
pub fn sandbox_config_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    for dir in [
        sandbox_config_dir(),
        default_home_config_dir(),
        account_home_config_dir(),
    ]
    .into_iter()
    .flatten()
    {
        let key = canonicalize_lenient(&dir).unwrap_or_else(|_| dir.clone());
        if !dirs.iter().any(|existing| {
            canonicalize_lenient(existing).unwrap_or_else(|_| existing.clone()) == key
        }) {
            dirs.push(dir);
        }
    }
    dirs
}

/// 测试注入：本线程内 [`sandbox_config_dir`] 返回给定目录。
#[cfg(test)]
pub fn set_test_config_dir(dir: Option<PathBuf>) {
    TEST_CONFIG_DIR.with(|cell| *cell.borrow_mut() = dir);
}

/// 读策略 + 注册表 + 配置目录并装配（`cli_run` 与 `harness_sandbox_state` 共用）。
pub fn prepare(vault_root: &Path) -> Result<SandboxPlan, PrepareError> {
    let policy = Policy::load(vault_root).map_err(PrepareError::PolicyInvalid)?;
    // 级别 off 时不读注册表：命令本来就不进沙箱。
    if policy.sandbox_mode() == SandboxMode::Off {
        return Ok(SandboxPlan {
            spec: SandboxSpec::empty(SandboxLevel::Off),
            warnings: Vec::new(),
        });
    }
    let registry = registered_roots().map_err(PrepareError::Unavailable)?;
    build_with_config_dirs(vault_root, &policy, &registry, &sandbox_config_dirs())
        .map_err(PrepareError::Unavailable)
}

/// 提权路径与已登记 vault 的关系检查（评审 review-c-r1 P1-1）：返回 `Some(原因)` ⇒ 拒绝这条提权路径。
///
/// - 路径是任一已登记 vault 的根（含当前 vault：它本来就可写，不需要提权）；
/// - 路径**包含**任一已登记 vault（含当前 vault）：一条授权会同时放开其他 vault 的文件与它们的 `.lumir`；
/// - 路径位于**未被写授权覆盖**的其他 vault 之内（沙箱本来就拒写其他 vault 的整个根，提权不得解除）。
///
/// 路径含 `.lumir` 段与当前 vault 的 deny 由调用方先查。`path` / `current` / `registry` / `write_grants`
/// 都要求已规范化（`registry` 里不存在的路径自行跳过）。
pub fn escalation_conflict(
    path: &Path,
    current: &Path,
    registry: &[PathBuf],
    write_grants: &[PathBuf],
) -> Option<String> {
    let mut roots: Vec<PathBuf> = vec![current.to_path_buf()];
    for root in registry {
        if let Ok(real) = std::fs::canonicalize(root) {
            if !roots.contains(&real) {
                roots.push(real);
            }
        }
    }
    for root in &roots {
        let is_current = root == current;
        // 不点名其他 vault（vault 之间默认互相不可见，回送给模型的原因也不泄露它们的名字）。
        if path == root.as_path() {
            return Some(if is_current {
                "它是当前 vault 的根，本来就可写，不需要提权；请只列 vault 之外确需写入的路径"
                    .to_string()
            } else {
                "它是另一个已登记 vault 的根：其他 vault 对命令整体不可写，提权不能解除".to_string()
            });
        }
        if root.starts_with(path) {
            return Some(if is_current {
                "它包含当前 vault：请列出更窄的路径（提权不能一次放开整个包含 vault 的目录）"
                    .to_string()
            } else {
                "它包含另一个已登记的 vault：一条提权不能放开其他 vault（含它们的 .lumir 策略目录）；请列出更窄的路径".to_string()
            });
        }
        if !is_current
            && path.starts_with(root)
            && !write_grants.iter().any(|grant| path.starts_with(grant))
        {
            return Some(
                "它位于另一个已登记的 vault 之内，而该 vault 没有写授权：其他 vault 对命令整体不可写，提权不能解除"
                    .to_string(),
            );
        }
    }
    None
}

/// 盘上枚举通配模式现有命中项的条目数上限：超出按失败处理（fail-closed）。
const WALK_LIMIT: usize = 300_000;

/// 装配（不含配置目录保护；单测与只关心 vault 规则的调用方用）。
pub fn build(
    current_root: &Path,
    policy: &Policy,
    registry: &[PathBuf],
) -> Result<SandboxPlan, SandboxError> {
    build_with_config_dir(current_root, policy, registry, None)
}

/// 装配（纯函数，除读盘外无副作用）。`registry` 是已登记 vault 的根（可含当前 vault 与不存在的路径）；
/// `config_dir` 是 Lumir 配置目录（整体拒绝读写并带祖先链保护：注册表、其他 vault 的会话留存、provider
/// key 都在里面，改注册表能解除 vault 隔离，读会话留存能读到其他 vault 的内容——评审 review-b-r1 P1-2）。
pub fn build_with_config_dir(
    current_root: &Path,
    policy: &Policy,
    registry: &[PathBuf],
    config_dir: Option<&Path>,
) -> Result<SandboxPlan, SandboxError> {
    let dirs: Vec<PathBuf> = config_dir.map(Path::to_path_buf).into_iter().collect();
    build_with_config_dirs(current_root, policy, registry, &dirs)
}

/// 同 [`build_with_config_dir`]，配置目录是一个集合（`config_dir()` 解析结果 + 默认 `$HOME/.config/lumir`）。
pub fn build_with_config_dirs(
    current_root: &Path,
    policy: &Policy,
    registry: &[PathBuf],
    config_dirs: &[PathBuf],
) -> Result<SandboxPlan, SandboxError> {
    if policy.sandbox_mode() == SandboxMode::Off {
        return Ok(SandboxPlan {
            spec: SandboxSpec::empty(SandboxLevel::Off),
            warnings: Vec::new(),
        });
    }
    let current = std::fs::canonicalize(current_root).map_err(|e| {
        SandboxError::new(format!("无法解析 vault 根 {}：{e}", current_root.display()))
    })?;
    let strict = policy.sandbox_mode() == SandboxMode::Strict;
    let mut spec = SandboxSpec::empty(if strict {
        SandboxLevel::Strict
    } else {
        SandboxLevel::Permissive
    });
    let mut warnings = Vec::new();
    // 严格级别的可写根：当前 vault + `write` 授权（读授权不进可写根）。写授权指向已登记 vault 时，
    // 该 vault 的 `.lumir/` 仍由下面的 policy_dirs 兜住只读，deny 仍不可读（不变量 2、3）。
    if strict {
        spec.write_roots.push(current.clone());
        for grant in policy.grants() {
            if grant.access == GrantAccess::Write {
                spec.write_roots
                    .push(canonicalize_lenient(Path::new(&normalize_grant_path(
                        &grant.path,
                    )))?);
            }
        }
    }

    // 1. 当前 vault。
    add_vault_denies(&mut spec, &current, policy, &[], false)?;
    spec.policy_dirs.push(current.join(POLICY_DIR_REL));

    // 1b. Lumir 配置目录：读写都拒（读 deny 同时带「不可改名 / 删除 / 克隆」的祖先链保护）。
    for config_dir in config_dirs {
        let config = canonicalize_lenient(config_dir)?;
        // 当前 vault 恰在配置目录里（只有合成环境才会）：挖掉它，否则连 cwd 都读不了。
        let except = if current.starts_with(&config) {
            vec![current.clone()]
        } else {
            Vec::new()
        };
        spec.deny_read.push(DenyRead {
            path: config.clone(),
            except,
        });
        if !spec.policy_dirs.contains(&config) {
            spec.policy_dirs.push(config);
        }
    }

    // 2. 授权路径（规范化；vault 外的路径在宽松级别本来就可读，只有它与其他 vault 的关系有意义）。
    let grants: Vec<PathBuf> = policy
        .grants()
        .iter()
        .map(|grant| canonicalize_lenient(Path::new(&normalize_grant_path(&grant.path))))
        .collect::<Result<_, _>>()?;
    // 其中 `write` 授权（写授权同时包含读）：对其他已登记 vault 的「整个根拒写」给它让路。
    let write_grants: Vec<PathBuf> = policy
        .grants()
        .iter()
        .filter(|grant| grant.access == GrantAccess::Write)
        .map(|grant| canonicalize_lenient(Path::new(&normalize_grant_path(&grant.path))))
        .collect::<Result<_, _>>()?;

    // 3. 其他已登记 vault（路径已不存在的跳过；去重；排除当前 vault）。
    let mut others: Vec<PathBuf> = Vec::new();
    for root in registry {
        let Ok(canonical) = std::fs::canonicalize(root) else {
            continue;
        };
        if canonical != current && !others.contains(&canonical) {
            others.push(canonical);
        }
    }
    for vault in &others {
        // 「互不可见」= 不可读也不可写（lead 代裁，评审 review-b-r1-delta1 N-P3-2）：沙箱级别非 off 时，其他已登记
        // vault 的**整个根**拒绝写入（只读授权者同样不可写，write 授权在第 3 环）——否则 A 的命令能往 B 里植入
        // 文件 / 改它的策略（不变量 2，评审 review-b-r1 P1-3）。当前 vault 嵌在该 vault 里面时没法整体拒写
        // （cwd 在里面），退而求其次只拒写它的策略目录。
        // 写授权让路（评审 review-c-r1-delta1 N-P2-2）：授权覆盖整个 vault ⇒ 只拒写它的 `.lumir/`；授权只覆盖 vault 里的
        // 子树 ⇒ 拒写 `.lumir/` 加「整个根扣掉授权子树」；授权范围内的普通文件可写。该 vault 自己的 deny 路径在下面按
        // 「写授权 vault」同样拒写（见 `add_vault_denies` 的 `write_too`）。
        let write_covered = write_grants.iter().any(|grant| vault.starts_with(grant));
        let write_inside: Vec<PathBuf> = write_grants
            .iter()
            .filter(|grant| grant.starts_with(vault) && *grant != vault)
            .cloned()
            .collect();
        let write_granted = write_covered || !write_inside.is_empty();
        let write_denied = if current.starts_with(vault) || write_granted {
            vault.join(POLICY_DIR_REL)
        } else {
            vault.clone()
        };
        if !spec.policy_dirs.contains(&write_denied) {
            spec.policy_dirs.push(write_denied);
        }
        if !write_covered && !write_inside.is_empty() && !current.starts_with(vault) {
            spec.deny_write.push(DenyRead {
                path: vault.clone(),
                except: write_inside,
            });
        }
        let covered = grants.iter().any(|grant| vault.starts_with(grant));
        let inside: Vec<PathBuf> = grants
            .iter()
            .filter(|grant| grant.starts_with(vault) && *grant != vault)
            .cloned()
            .collect();
        // 当前 vault 嵌在这个 vault 里：挖掉它（否则连 cwd 都读不了）。
        let current_inside: Vec<PathBuf> = if current.starts_with(vault) {
            vec![current.clone()]
        } else {
            Vec::new()
        };
        let mut hole = current_inside.clone();
        if covered || !inside.is_empty() {
            match Policy::load(vault) {
                Ok(other_policy) => {
                    if !covered {
                        hole.extend(inside);
                        spec.deny_read.push(DenyRead {
                            path: vault.clone(),
                            except: hole,
                        });
                    }
                    add_vault_denies(
                        &mut spec,
                        vault,
                        &other_policy,
                        &current_inside,
                        write_granted,
                    )?;
                    continue;
                }
                Err(error) => {
                    // 被授权 vault 的策略非法：对被授权方 fail-closed，读写都不放（写授权也不让路）。
                    if write_granted && !current.starts_with(vault) {
                        spec.policy_dirs.push(vault.clone());
                    }
                    warnings.push(SandboxWarning::GrantedVaultInvalid {
                        vault: vault.clone(),
                        reason: error.message,
                    })
                }
            }
        }
        spec.deny_read.push(DenyRead {
            path: vault.clone(),
            except: current_inside,
        });
    }
    Ok(SandboxPlan { spec, warnings })
}

/// 把一个 vault 的 deny 模式并入 spec：字面路径 ⇒ [`DenyRead`]，带通配符 ⇒ [`DenyGlob`] + 盘上现有命中项的
/// 祖先链保护。策略文件本身挖出例外（`Policy::matches` 对它恒为 false，读取不受限）。
fn add_vault_denies(
    spec: &mut SandboxSpec,
    root: &Path,
    policy: &Policy,
    extra_except: &[PathBuf],
    write_too: bool,
) -> Result<(), SandboxError> {
    let mut except = vec![root.join(POLICY_REL)];
    except.extend(extra_except.iter().cloned());
    let mut has_wildcard = false;
    for pattern in policy.patterns() {
        if pattern.segments.iter().any(|segment| segment.contains('*')) {
            has_wildcard = true;
            let glob = DenyGlob {
                root: root.to_path_buf(),
                segments: pattern.segments.to_vec(),
                except: except.clone(),
            };
            if write_too {
                spec.deny_write_globs.push(glob.clone());
            }
            spec.deny_globs.push(glob);
        } else {
            let mut path = root.to_path_buf();
            for segment in pattern.raw_segments {
                path.push(segment);
            }
            let entry = DenyRead {
                path,
                except: except.clone(),
            };
            if write_too {
                spec.deny_write.push(entry.clone());
            }
            spec.deny_read.push(entry);
        }
    }
    if has_wildcard {
        for path in matched_entries(root, policy)? {
            spec.guard_paths.push(path);
        }
    }
    Ok(())
}

/// 盘上当前命中 deny 的条目（命中的目录不再下探：它的子树整体已被覆盖）。不跟随符号链接。
fn matched_entries(root: &Path, policy: &Policy) -> Result<Vec<PathBuf>, SandboxError> {
    let mut found = Vec::new();
    let mut visited = 0usize;
    let mut stack: Vec<(PathBuf, String)> = vec![(root.to_path_buf(), String::new())];
    while let Some((dir, dir_rel)) = stack.pop() {
        let entries = std::fs::read_dir(&dir)
            .map_err(|e| SandboxError::new(format!("无法枚举 {}：{e}", dir.display())))?;
        for entry in entries {
            let entry =
                entry.map_err(|e| SandboxError::new(format!("无法枚举 {}：{e}", dir.display())))?;
            visited += 1;
            if visited > WALK_LIMIT {
                return Err(SandboxError::new(format!(
                    "{} 下的条目太多（超过 {WALK_LIMIT}），无法展开通配 deny 的现有命中项",
                    root.display()
                )));
            }
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                return Err(SandboxError::new(format!(
                    "{} 下有非 UTF-8 的文件名，无法判定 deny",
                    dir.display()
                )));
            };
            let rel = if dir_rel.is_empty() {
                name.to_string()
            } else {
                format!("{dir_rel}/{name}")
            };
            let meta = std::fs::symlink_metadata(entry.path()).map_err(|e| {
                SandboxError::new(format!("无法读取 {}：{e}", entry.path().display()))
            })?;
            let is_dir = meta.is_dir();
            if policy.matches(&rel, is_dir) {
                found.push(entry.path());
            } else if is_dir {
                stack.push((entry.path(), rel));
            }
        }
    }
    Ok(found)
}

// ---------------------------------------------------------------------------
// 批准卡要素（design `5）：一条授权指向了什么
// ---------------------------------------------------------------------------

/// 授权路径指向的已登记 vault（最内层的那一个）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GrantVault {
    pub name: String,
    /// 它自己策略文件里的 deny 条数；策略文件非法时为 `None`（授权后它整体不可读）。
    pub denies: Option<usize>,
    /// 授权路径位于该 vault 里面（不是它的根）。
    pub inside: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GrantInfo {
    pub vault: Option<GrantVault>,
    /// 授权路径（目录）包含的其他已登记 vault 的名称：它们都将对 agent 可读。
    pub contains: Vec<String>,
    /// 授权路径是用户主目录本身或其上层：附醒目提示。
    pub broad: bool,
}

fn vault_name(root: &Path) -> String {
    root.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| root.display().to_string())
}

/// 描述一条授权（路径已通过 `validate_grant_path`）。`registry` 与 `current_root` 同 [`build`]：
/// 当前 vault 不算「其他 vault」。
pub fn describe_grant(path: &str, registry: &[PathBuf], current_root: &Path) -> GrantInfo {
    let granted = canonicalize_lenient(Path::new(&normalize_grant_path(path)))
        .unwrap_or_else(|_| PathBuf::from(normalize_grant_path(path)));
    let current =
        std::fs::canonicalize(current_root).unwrap_or_else(|_| current_root.to_path_buf());
    let mut roots: Vec<PathBuf> = Vec::new();
    for root in registry {
        if let Ok(canonical) = std::fs::canonicalize(root) {
            if canonical != current && !roots.contains(&canonical) {
                roots.push(canonical);
            }
        }
    }
    // 最内层包含（或等于）授权路径的 vault。
    let vault = roots
        .iter()
        .filter(|root| granted.starts_with(root))
        .max_by_key(|root| root.components().count())
        .map(|root| GrantVault {
            name: vault_name(root),
            denies: Policy::load(root).ok().map(|policy| policy.deny().len()),
            inside: *root != granted,
        });
    let mut contains: Vec<String> = roots
        .iter()
        .filter(|root| root.starts_with(&granted) && **root != granted)
        .map(|root| vault_name(root))
        .collect();
    contains.sort();
    let broad = home_dir().is_some_and(|home| home.starts_with(&granted));
    GrantInfo {
        vault,
        contains,
        broad,
    }
}

fn home_dir() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    std::fs::canonicalize(home).ok()
}

#[cfg(test)]
mod tests {
    use super::super::sandbox::NetworkMode;
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lumir-spec-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::canonicalize(dir).unwrap()
    }

    fn vault(base: &Path, name: &str, policy: &str) -> PathBuf {
        let root = base.join(name);
        std::fs::create_dir_all(root.join(".lumir")).unwrap();
        std::fs::write(root.join(".lumir/permissions.json"), policy).unwrap();
        root
    }

    fn built(current: &Path, registry: &[PathBuf]) -> SandboxPlan {
        let policy = Policy::load(current).unwrap();
        build(current, &policy, registry).unwrap()
    }

    #[test]
    fn literal_and_wildcard_denies_take_different_shapes() {
        let base = tmp("shapes");
        let v = vault(
            &base,
            "v",
            r#"{"deny": ["Finance/", "a/b.md", "**/*.key", "x/*.tmp"]}"#,
        );
        std::fs::create_dir_all(v.join("deep/er")).unwrap();
        std::fs::write(v.join("deep/er/s.key"), "k").unwrap();
        let plan = built(&v, &[]);
        let literal: Vec<PathBuf> = plan.spec.deny_read.iter().map(|d| d.path.clone()).collect();
        // 字面路径保留原文大小写（按真实路径写 subpath）。
        assert_eq!(literal, vec![v.join("Finance"), v.join("a/b.md")]);
        // 策略文件挖出例外：Policy::matches 对它恒为 false。
        assert!(plan.spec.deny_read[0]
            .except
            .contains(&v.join(".lumir/permissions.json")));
        assert_eq!(plan.spec.deny_globs.len(), 2);
        assert_eq!(plan.spec.deny_globs[0].segments, ["**", "*.key"]);
        // 通配模式在盘上的现有命中项进祖先链保护。
        assert!(plan
            .spec
            .guard_paths
            .iter()
            .any(|g| *g == v.join("deep/er/s.key")));
        assert_eq!(plan.spec.policy_dirs, vec![v.join(".lumir")]);
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn glob_regex_translation_is_exact_and_escaped() {
        let seg = |s: &[&str]| s.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            glob_tail(&seg(&["**", "*.secret.md"])),
            r"(/[^/]+)*/[^/]*\.secret\.md(/.*)?$"
        );
        assert_eq!(glob_tail(&seg(&["a**b"])), r"/a[^/]*b(/.*)?$");
        assert_eq!(
            glob_tail(&seg(&["(x)", "[y]+$^|{}?"])),
            r"/\(x\)/\[y\]\+\$\^\|\{\}\?(/.*)?$"
        );
        // 不能安全转义的字符放宽成「任意一个字符」：只会多拒。
        assert_eq!(glob_tail(&seg(&["a\"b"])), "/a.b(/.*)?$");
        assert_eq!(glob_tail(&seg(&["a\\b"])), "/a.b(/.*)?$");
        // 超长按失败处理（fail-closed）。
        let long = "x".repeat(950);
        assert!(super::super::sandbox::glob_regex_tail(&[long]).is_err());
    }

    fn glob_tail(segments: &[String]) -> String {
        super::super::sandbox::glob_regex_tail(segments).unwrap()
    }

    #[test]
    fn other_vaults_are_denied_unless_granted_and_current_is_excluded() {
        let base = tmp("others");
        let a = vault(&base, "a", "{}");
        let b = vault(&base, "b", r#"{"deny": ["people/"]}"#);
        let c = vault(&base, "c", "{}");
        let ghost = base.join("ghost-no-longer-exists");
        let plan = built(&a, &[a.clone(), b.clone(), c.clone(), ghost, b.clone()]);
        let denied: Vec<&PathBuf> = plan.spec.deny_read.iter().map(|d| &d.path).collect();
        assert_eq!(
            denied,
            vec![&b, &c],
            "当前 vault、不存在的路径、重复项都不进拒绝列表"
        );
        assert!(plan.warnings.is_empty());
        // 授权 b：b 的根不再整体拒绝，换成 b 自己的 deny。
        std::fs::write(
            a.join(".lumir/permissions.json"),
            format!(
                r#"{{"grants": [{{"path": "{}", "access": "read"}}]}}"#,
                b.display()
            ),
        )
        .unwrap();
        let plan = built(&a, &[a.clone(), b.clone(), c.clone()]);
        let denied: Vec<PathBuf> = plan.spec.deny_read.iter().map(|d| d.path.clone()).collect();
        assert_eq!(denied, vec![b.join("people"), c.clone()]);
        // 其他已登记 vault（含只读授权者）的整个根都拒绝写入。
        assert!(plan.spec.policy_dirs.contains(&b) && plan.spec.policy_dirs.contains(&c));
        assert!(
            !plan.spec.policy_dirs.contains(&a),
            "当前 vault 自己不整体拒写"
        );
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn grants_inside_a_vault_and_nested_current_vault_become_exceptions() {
        let base = tmp("holes");
        let outer = vault(&base, "outer", r#"{"deny": ["private/"]}"#);
        let inner = vault(&outer, "inner", "{}");
        std::fs::create_dir_all(outer.join("shared")).unwrap();
        // 当前 vault 嵌在 outer 里：outer 整体拒绝，但挖掉当前 vault。
        let plan = built(&inner, &[outer.clone(), inner.clone()]);
        assert_eq!(plan.spec.deny_read.len(), 1);
        assert_eq!(plan.spec.deny_read[0].path, outer);
        assert_eq!(plan.spec.deny_read[0].except, vec![inner.clone()]);
        // 授权位于 outer 里面的子树：根仍整体拒绝，挖掉授权子树；outer 的 deny 照样生效。
        let other = vault(&base, "cur", "{}");
        std::fs::write(
            other.join(".lumir/permissions.json"),
            format!(
                r#"{{"grants": [{{"path": "{}", "access": "read"}}]}}"#,
                outer.join("shared").display()
            ),
        )
        .unwrap();
        let plan = built(&other, &[other.clone(), outer.clone()]);
        let root_entry = plan
            .spec
            .deny_read
            .iter()
            .find(|d| d.path == outer)
            .unwrap();
        assert_eq!(root_entry.except, vec![outer.join("shared")]);
        assert!(plan
            .spec
            .deny_read
            .iter()
            .any(|d| d.path == outer.join("private")));
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn invalid_granted_policy_denies_the_whole_vault_and_warns() {
        let base = tmp("invalid");
        let b = vault(&base, "b", "not json");
        let a = vault(&base, "a", "{}");
        std::fs::write(
            a.join(".lumir/permissions.json"),
            format!(
                r#"{{"grants": [{{"path": "{}", "access": "read"}}]}}"#,
                b.display()
            ),
        )
        .unwrap();
        let plan = built(&a, &[a.clone(), b.clone()]);
        assert_eq!(plan.spec.deny_read.len(), 1);
        assert_eq!(plan.spec.deny_read[0].path, b);
        assert!(
            plan.spec.deny_read[0].except.is_empty(),
            "授权不能给策略非法的 vault 开口"
        );
        assert_eq!(plan.warnings.len(), 1);
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn off_level_yields_an_empty_spec_without_touching_the_registry() {
        let base = tmp("off");
        let a = vault(&base, "a", r#"{"sandbox": "off", "deny": ["x/"]}"#);
        set_test_registry(vec![base.join("b")]);
        let plan = prepare(&a).unwrap();
        assert_eq!(plan.spec, SandboxSpec::empty(SandboxLevel::Off));
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn prepare_reports_an_invalid_current_policy_as_policy_invalid() {
        let base = tmp("prep-invalid");
        let a = vault(&base, "a", r#"{"sandbox": "bogus"}"#);
        assert!(matches!(prepare(&a), Err(PrepareError::PolicyInvalid(_))));
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn enormous_walks_fail_closed_instead_of_hanging() {
        // 上限本身（30 万条）不在单测里造；这里只验证不可读目录会让装配失败而不是静默跳过。
        let base = tmp("walk");
        let a = vault(&base, "a", r#"{"deny": ["**/*.key"]}"#);
        let locked = a.join("locked");
        std::fs::create_dir_all(&locked).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
            let policy = Policy::load(&a).unwrap();
            let err = build(&a, &policy, &[]).expect_err("读不了的目录必须失败");
            assert!(err.reason.contains("无法枚举"), "{err:?}");
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn prepare_wires_the_lumir_config_dir_and_registry_into_the_spec() {
        let base = tmp("prepare-wiring");
        let a = vault(&base, "a", "{}");
        let b = vault(&base, "b", "{}");
        let config = base.join("cfg/lumir");
        std::fs::create_dir_all(&config).unwrap();
        set_test_registry(vec![a.clone(), b.clone()]);
        set_test_config_dir(Some(config.clone()));
        let plan = prepare(&a).unwrap();
        let real_config = std::fs::canonicalize(&config).unwrap();
        // 走生产接线（prepare → sandbox_config_dir → build）：配置目录读写都拒绝、其他 vault 的根拒读拒写。
        assert!(
            plan.spec.deny_read.iter().any(|d| d.path == real_config),
            "{plan:?}"
        );
        assert!(plan.spec.policy_dirs.contains(&real_config), "{plan:?}");
        assert!(plan.spec.deny_read.iter().any(|d| d.path == b), "{plan:?}");
        assert!(plan.spec.policy_dirs.contains(&b), "{plan:?}");
        // 配置目录没注入（取不到）时规格里没有它：证明上面的断言确实来自 prepare 的接线。
        set_test_config_dir(None);
        let plain = prepare(&a).unwrap();
        assert!(!plain.spec.deny_read.iter().any(|d| d.path == real_config));
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn script_sandbox_composes_with_build_to_narrow_write_roots() {
        let base = tmp("script-compose");
        let v = vault(&base, "v", "{}");
        let declared = v.join("logs");
        std::fs::create_dir_all(&declared).unwrap();
        let plan = built(&v, &[]);
        assert_eq!(plan.spec.level, SandboxLevel::Strict);
        // build 装配出的可写根是 vault 根；script_sandbox 收窄到声明目录、关闭临时目录、网络 Offline。
        let narrowed = SandboxSpec::script_sandbox(
            plan.spec.clone(),
            &v,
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
        // build 装配出的 deny / 策略目录保护原样保留。
        assert_eq!(narrowed.policy_dirs, plan.spec.policy_dirs);
        assert_eq!(narrowed.deny_read, plan.spec.deny_read);
        std::fs::remove_dir_all(&base).ok();
    }
}
