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
    canonicalize_lenient, Anchored, DenyGlob, DenyRead, SandboxError, SandboxLevel, SandboxSpec,
};
use crate::policy::{
    normalize_grant_path, Policy, PolicyError, SandboxMode, POLICY_DIR_REL, POLICY_REL,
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

/// 读策略 + 注册表并装配（`cli_run` 与 `harness_sandbox_state` 共用）。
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
    build(vault_root, &policy, &registry).map_err(PrepareError::Unavailable)
}

/// 盘上枚举通配模式现有命中项的条目数上限：超出按失败处理（fail-closed）。
const WALK_LIMIT: usize = 300_000;

/// 装配（纯函数，除读盘外无副作用）。`registry` 是已登记 vault 的根（可含当前 vault 与不存在的路径）。
pub fn build(
    current_root: &Path,
    policy: &Policy,
    registry: &[PathBuf],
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
    let mut spec = SandboxSpec::empty(SandboxLevel::Permissive);
    let mut warnings = Vec::new();

    // 1. 当前 vault。
    add_vault_denies(&mut spec, &current, policy, &[])?;
    spec.policy_dirs.push(Anchored {
        path: current.join(POLICY_DIR_REL),
        anchor: current.clone(),
    });

    // 2. 授权路径（规范化；vault 外的路径在宽松级别本来就可读，只有它与其他 vault 的关系有意义）。
    let grants: Vec<PathBuf> = policy
        .grants()
        .iter()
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
                            anchor: vault.clone(),
                            except: hole,
                        });
                    }
                    add_vault_denies(&mut spec, vault, &other_policy, &current_inside)?;
                    spec.policy_dirs.push(Anchored {
                        path: vault.join(POLICY_DIR_REL),
                        anchor: vault.clone(),
                    });
                    continue;
                }
                Err(error) => warnings.push(SandboxWarning::GrantedVaultInvalid {
                    vault: vault.clone(),
                    reason: error.message,
                }),
            }
        }
        spec.deny_read.push(DenyRead {
            path: vault.clone(),
            anchor: vault.clone(),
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
) -> Result<(), SandboxError> {
    let mut except = vec![root.join(POLICY_REL)];
    except.extend(extra_except.iter().cloned());
    let mut has_wildcard = false;
    for pattern in policy.patterns() {
        if pattern.segments.iter().any(|segment| segment.contains('*')) {
            has_wildcard = true;
            spec.deny_globs.push(DenyGlob {
                root: root.to_path_buf(),
                segments: pattern.segments.to_vec(),
                except: except.clone(),
            });
        } else {
            let mut path = root.to_path_buf();
            for segment in pattern.raw_segments {
                path.push(segment);
            }
            spec.deny_read.push(DenyRead {
                path,
                anchor: root.to_path_buf(),
                except: except.clone(),
            });
        }
    }
    if has_wildcard {
        for path in matched_entries(root, policy)? {
            spec.guard_paths.push(Anchored {
                path,
                anchor: root.to_path_buf(),
            });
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
