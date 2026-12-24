//! 脚本任务的宿主侧授权记录（change add-cron-script-executor-dec22；Alex 2026-12-24 裁决口径）。
//!
//! 本模块是「已确认脚本的执行判定」里的授权存储层：把用户批准卡确认过的**权限快照**独立落盘，
//! 与可手改的任务配置分离，供运行器在每次运行前比对。
//!
//! # 为什么独立于任务配置
//!
//! 任务配置（`[cron].tasks[]`）里的 `script` / `interpreter` / `script_args` / `write_dirs` /
//! `net_hosts` 只承载**意图**，用户可手改。正文指纹不是授权、不是签名、不是模型参数，MUST NOT
//! 与手改配置混在一起——否则手改配置把 `write_dirs` 扩一个目录，授权就跟着「变了」而无人确认。
//! 确认过的权限（脚本正文指纹、实际可写根、实际网络档、批准卡授权版本）只落在本模块的独立记录
//! `cron-script-approvals.json` 里，仅由宿主确认 / 撤销通道写入。
//!
//! # 不暴露、不自动授权
//!
//! - 本模块**不是** IPC 面、**不是**模型工具、**不**进任何 `tauri` command 或 harness 工具清单；
//! - 只有显式 [`ScriptApprovals::approve`]（确认通道）才写入授权；[`ScriptApprovals::check`] 永远不会
//!   因「意图非空」而自动授予权限——非空 `net_hosts` 只是用途声明，等价于 [`NetworkTier::OutboundUnrestricted`]，
//!   不是白名单；
//! - 授权记录缺失 / 损坏 / 相对当前意图扩或混合扩缩，一律按「未确认」拒绝运行。
//!
//! # 纯收窄与「重启不可复宽」
//!
//! 纯收窄 = 同任务 id、同脚本、解释器与参数不变，写目录按真实规范化子目录覆盖收窄、网络按
//! `offline` ⊂ `outbound_unrestricted` 收窄（非空换非空不变）。宿主在 [`ScriptApprovals::check`] 观察到
//! 纯收窄时，SHALL 先在写锁内把授权记录原子收窄并持久化，**持久化失败 ⇒ 不运行**（返回
//! [`StoreError::Write`]，与「未确认」区分）；收窄已持久化后，重启读盘看到的是收窄后的值，复宽即扩、
//! 拒绝恢复更宽权限。混合扩缩（一维扩、另一维缩）不是纯收窄，不放大。
//!
//! # 调用方契约（锁序与已排队旧授权）
//!
//! - **锁序**：本模块自己持一把进程内 [`Mutex`]（叶子依赖，从不回调调用方）。调用方 MUST NOT 在
//!   持有自己的写锁（如配置写锁）时调用 [`ScriptApprovals::approve`] / [`ScriptApprovals::check`] /
//!   [`ScriptApprovals::revoke`]，以免与另一条「先拿本模块锁、再拿配置锁」的路径成环；若要两把锁同取，
//!   全局只允许一个方向，并在调用点注明。
//! - **已排队旧授权**：[`ScriptApprovals::check`] 返回的 [`CheckOutcome::Approved`] 带 `version`
//!   （批准卡授权版本，单调递增）。一次 `check` 通过之后、真正发起运行的副作用之前，任务可能被
//!   重载 / 删除 / 替换（这些动作会 bump 版本或撤销记录）。运行器 MUST 在发起前用上一次拿到的
//!   `version` 再 `check` 一次（`expected_version: Some(version)`）；返回 [`CheckOutcome::StaleVersion`]
//!   或任何非 [`CheckOutcome::Approved`] 即放弃，绝不能拿着旧判决继续运行。
//!
//! # 威胁边界
//!
//! 本记录不防同一 OS 用户有意同时直接篡改宿主私有文件，MUST NOT 声称防篡改；它挡的是 agent、
//! 脚本与运行时的无意 / 越权路径。

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

/// 串行化授权管理和任务重载的短事务，先于配置/授权文件锁获取。
/// 禁止持有时等待调度线程响应或实际执行脚本。
pub(crate) fn management_guard() -> MutexGuard<'static, ()> {
    static MANAGEMENT: Mutex<()> = Mutex::new(());
    MANAGEMENT.lock().unwrap_or_else(|e| e.into_inner())
}

fn active_scripts() -> MutexGuard<'static, BTreeSet<String>> {
    static ACTIVE: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
    ACTIVE.lock().unwrap_or_else(|e| e.into_inner())
}

/// 管理写入方在 management_guard 内检查；执行期间不可换掉正在使用的脚本。
pub(crate) fn script_in_use(id: &str) -> bool {
    active_scripts().contains(id)
}

/// 仅阻止同任务的宿主写入，不在整个运行期间锁住其他任务。
#[derive(Debug)]
pub(crate) struct ScriptLease(String);

impl ScriptLease {
    pub(crate) fn acquire(id: &str) -> Option<Self> {
        let _guard = management_guard();
        active_scripts()
            .insert(id.to_owned())
            .then(|| Self(id.to_owned()))
    }
}

impl Drop for ScriptLease {
    fn drop(&mut self) {
        active_scripts().remove(&self.0);
    }
}

/// 授权文件 schema 版本：读取时与实现不符即视为损坏（fail-closed，零迁移代码）。
pub const APPROVALS_VERSION: u32 = 1;

/// 授权文件名（Lumir 隔离配置根下，与 `cron-state.json` 同级；沙箱对 Lumir 配置目录读写皆拒、
/// agent 写类工具不触及）。
pub const APPROVALS_FILE_NAME: &str = "cron-script-approvals.json";

/// 授权文件路径（配置目录根下）。与 `cron::state_path` 同族：调用方用它拼出 `load` 的入参。
pub fn approvals_path(config_dir: &Path) -> PathBuf {
    config_dir.join(APPROVALS_FILE_NAME)
}

/// 批准卡授权版本：单调递增。每次 approve / revoke / 纯收窄持久化都 +1；记录里存的是它获批
/// （或最近一次被收窄）那一刻的版本，运行器用它检测「上一次 `check` 之后记录又被改过」的陈旧判决。
pub type ApprovalVersion = u64;

/// 实际网络档（Alex 2026-12-24 裁决的两档；`net_hosts` 不是白名单，仅声明用途）。
///
/// - [`NetworkTier::Offline`]：`net_hosts` 为空 ⇒ 不发射网络放行规则、网络关闭（「不访问任何主机」）。
/// - [`NetworkTier::OutboundUnrestricted`]：`net_hosts` 非空 ⇒ 按最小权限发射 `(allow network-outbound)`
///   （仅主动出站、可访问任意主机；MUST NOT 发射入站监听）。主机名列表本身不授予任何权限。
///
/// 档位偏序：`offline` ⊂ `outbound_unrestricted`（离线更窄）。从空到非空是「离线 → 不受限出站」
/// 的**扩张**，从非空到空是**纯收窄**，非空换非空网络能力不变。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NetworkTier {
    /// 网络关闭（`net_hosts` 为空）。
    Offline,
    /// 仅主动出站、可访问任意主机（`net_hosts` 非空；主机名列表只是用途声明）。
    OutboundUnrestricted,
}

impl NetworkTier {
    /// 诊断 / 落盘的字面量。
    pub fn as_str(self) -> &'static str {
        match self {
            NetworkTier::Offline => "offline",
            NetworkTier::OutboundUnrestricted => "outbound_unrestricted",
        }
    }

    /// 由「主机名意图」派生实际网络档的**唯一**入口：空 ⇒ 离线；非空 ⇒ 不受限出站。
    /// 主机名列表只是用途声明——MUST NOT 从列表本身推断任何白名单 / 权限加权。
    pub fn from_hosts(net_hosts: &[String]) -> Self {
        if net_hosts.is_empty() {
            NetworkTier::Offline
        } else {
            NetworkTier::OutboundUnrestricted
        }
    }

    /// 是否比 `other` 更宽松（更宽松 = 更危险，相对已授权档是**扩张**，需要重新批准）。
    pub fn more_permissive_than(self, other: Self) -> bool {
        matches!(
            (self, other),
            (NetworkTier::OutboundUnrestricted, NetworkTier::Offline)
        )
    }
}

/// 一条已确认脚本的授权快照（`cron-script-approvals.json` 里以任务 id 为键的值）。
///
/// MUST NOT 存脚本正文或模型输出；`write_roots` 是 canonicalize 后落在目标 vault 内的**最小覆盖**
/// 绝对路径集合（被父目录覆盖的冗余子目录在写入时已剔除），升序。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApprovalRecord {
    /// 任务 id（键）。
    pub task_id: String,
    /// 目标 vault 的稳定 id（会话留存目录名 `sessions/<id>/`）。
    pub stable_id: String,
    /// 目标 vault 的规范化根（`canonicalize` 后）。
    pub canonical_root: String,
    /// `.lumir/scripts/` 下的扁平脚本文件名。
    pub script: String,
    /// 确认时的脚本正文 sha256（`script_sha256`，由 Lumir 从确认正文计算）。
    pub fingerprint: String,
    pub interpreter: String,
    pub args: Vec<String>,
    /// 实际可写根（最小覆盖，canonicalize 后的绝对路径，升序）。
    pub write_roots: Vec<String>,
    /// 实际网络档（由 `net_hosts` 是否为空派生）。
    pub network: NetworkTier,
    /// 批准卡授权版本（获批 / 最近一次收窄时的 [`ApprovalVersion`]）。
    pub version: ApprovalVersion,
}

/// 一次确认的入参（宿主确认通道构造；`write_roots` 必须是 canonicalize 后落在目标 vault 内的
/// 绝对路径）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Approval {
    pub task_id: String,
    pub stable_id: String,
    pub canonical_root: String,
    pub script: String,
    pub fingerprint: String,
    pub interpreter: String,
    pub args: Vec<String>,
    pub write_roots: Vec<String>,
    pub network: NetworkTier,
}

/// [`ScriptApprovals::check`] 的输入：当前配置意图 + 运行期事实（全部注入，本模块不读时钟、不做
/// 路径 IO——canonicalize 与指纹现算都是调用方职责）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ObservedScript<'a> {
    pub task_id: &'a str,
    pub stable_id: &'a str,
    pub canonical_root: &'a str,
    pub script: &'a str,
    /// 运行前由 `fs_io::file_revision` 现算的脚本正文 sha256。
    pub fingerprint: &'a str,
    pub interpreter: &'a str,
    pub args: &'a [String],
    /// 当前配置意图的写根（canonicalize 后）；空 = 不写 vault 内任何文件。
    pub write_roots: &'a [String],
    /// 当前意图派生的实际网络档（`NetworkTier::from_hosts(net_hosts)`）。
    pub network: NetworkTier,
    /// 上一次 `check` 拿到的授权版本（检测陈旧判决）；`None` = 不校验版本。
    pub expected_version: Option<ApprovalVersion>,
}

/// [`ScriptApprovals::check`] 的结论。除 [`CheckOutcome::Approved`] 外，其余一律「不运行」；
/// [`StoreError`] 则把「持久化失败 / 记录损坏」与「干净的未确认」再分开。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CheckOutcome {
    /// 授权有效：当前意图落在已批准范围内。`record` 是**生效**的授权快照（可能刚被原子收窄过），
    /// 运行器按它构造沙箱；`narrowed` 为 `true` 表示本次 `check` 把纯收窄持久化了。
    Approved {
        record: ApprovalRecord,
        narrowed: bool,
    },
    /// 脚本正文变化（指纹不符）——与「授权缺失 / 扩缩」分开收口（`fingerprint_mismatch`）。
    ContentChanged,
    /// 没有该任务 id 的授权记录（从未确认 / 已被撤销）。
    Missing,
    /// 目标身份变化（稳定 id / 规范化根 / 脚本文件名）——需要重新批准。
    IdentityChanged { reason: IdentityReason },
    /// 解释器或参数变化——需要重新批准。
    ArgsChanged,
    /// 权限扩张或混合扩缩（写根超出已批准覆盖 / 网络档放宽）——需要重新批准。
    Expanded { dimension: Dimension },
    /// 审批版本不匹配：调用方拿到的旧判决已过期（记录已被收窄 / 重新批准）——需要重新批准。
    StaleVersion {
        expected: ApprovalVersion,
        current: ApprovalVersion,
    },
}

/// 身份变化的具体维度（诊断用；不落盘）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdentityReason {
    StableId,
    CanonicalRoot,
    Script,
}

/// 扩张的维度（诊断用；不落盘）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Dimension {
    Write,
    Network,
}

/// 授权存储的失败（与 [`CheckOutcome`] 的「未确认」分开）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreError {
    /// 授权文件损坏：不可读 / 非 JSON / schema 版本不符 / 形状不符。调用方 fail-closed。
    Corrupt(String),
    /// 原子落盘失败（临时文件写 / `rename` 失败）。调用方 MUST NOT 视为已批准 / 已收窄，不得运行。
    Write(String),
    /// 入参违反契约（任务 id / 脚本名 / 指纹 / 写根形状非法）。
    Invalid(String),
}

/// 进程内一份授权存储：`Mutex` 串行化所有读写，持久化用「临时文件 + `rename`」原子替换。
///
/// `path` 是 `cron-script-approvals.json` 的绝对路径（Lumir 隔离配置根下，由调用方用
/// [`approvals_path`] 计算）。本模块只认路径，不读全局配置目录。
pub struct ScriptApprovals {
    path: PathBuf,
    inner: Mutex<StoreState>,
}

/// 落盘形态。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct StoreState {
    version: u32,
    /// 全局单调递增的授权版本计数。
    epoch: ApprovalVersion,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    approvals: BTreeMap<String, ApprovalRecord>,
}

impl StoreState {
    fn empty() -> Self {
        Self {
            version: APPROVALS_VERSION,
            epoch: 0,
            approvals: BTreeMap::new(),
        }
    }
}

/// [`ScriptApprovals::check`] 的纯判定结果（不落盘）。`Approved` 的 `narrowed` 带需要持久化的收窄后
/// 快照（`None` = 无需收窄）。
enum Eval {
    Approved {
        narrowed: Option<ApprovalRecord>,
    },
    Missing,
    ContentChanged,
    IdentityChanged {
        reason: IdentityReason,
    },
    ArgsChanged,
    Expanded {
        dimension: Dimension,
    },
    StaleVersion {
        expected: ApprovalVersion,
        current: ApprovalVersion,
    },
}

impl ScriptApprovals {
    /// 读取授权记录。文件缺失 = 空记录（无任何授权，`check` 一律 [`CheckOutcome::Missing`]）；
    /// 文件存在但不可读 / 非 JSON / schema 版本不符 / 形状不符 = [`StoreError::Corrupt`]（fail-closed）。
    pub fn load(path: &Path) -> Result<Self, StoreError> {
        let state = match std::fs::read_to_string(path) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => StoreState::empty(),
            Err(error) => {
                return Err(StoreError::Corrupt(format!(
                    "无法读取授权记录 {}：{error}",
                    path.display()
                )));
            }
            Ok(text) => {
                let parsed: serde_json::Value = serde_json::from_str(&text).map_err(|error| {
                    StoreError::Corrupt(format!(
                        "授权记录 {} 不是合法 JSON（{error}）",
                        path.display()
                    ))
                })?;
                if parsed.get("version").and_then(|value| value.as_u64())
                    != Some(APPROVALS_VERSION as u64)
                {
                    return Err(StoreError::Corrupt(format!(
                        "授权记录 {} 的 version 与实现（v{APPROVALS_VERSION}）不符",
                        path.display()
                    )));
                }
                serde_json::from_value::<StoreState>(parsed).map_err(|error| {
                    StoreError::Corrupt(format!(
                        "授权记录 {} 的形状不合法（{error}）",
                        path.display()
                    ))
                })?
            }
        };
        Ok(Self {
            path: path.to_path_buf(),
            inner: Mutex::new(state),
        })
    }

    /// 显式批准 / 重新批准一条脚本任务：把确认过的权限快照写入记录（同 id 覆盖旧记录 = 重新批准，
    /// 版本 +1）。**这是唯一的授权入口**——没有任何其它路径（含 [`ScriptApprovals::check`]）会因输入
    /// 非空而自动授权。
    ///
    /// 落盘失败返回 [`StoreError::Write`] 且内存不提交（记录保持原状）；成功返回新记录的授权版本。
    pub fn approve(&self, approval: &Approval) -> Result<ApprovalVersion, StoreError> {
        let mut record = validate_approval(approval)?;
        let mut guard = self.lock();
        let mut candidate = (*guard).clone();
        candidate.epoch += 1;
        record.version = candidate.epoch;
        candidate.approvals.insert(record.task_id.clone(), record);
        persist(&candidate, &self.path).map_err(StoreError::Write)?;
        let version = candidate.epoch;
        *guard = candidate;
        Ok(version)
    }

    /// 显式撤销一条任务的授权。删除 / 替换任务（`remove` + `create`）、装载期无效配置的失效逻辑都调它。
    /// 返回 `true` = 确实删掉了一条记录（版本 +1）；`false` = 本来就没有记录（无副作用、版本不变）。
    pub fn revoke(&self, task_id: &str) -> Result<bool, StoreError> {
        let mut guard = self.lock();
        let mut candidate = (*guard).clone();
        if candidate.approvals.remove(task_id).is_none() {
            return Ok(false);
        }
        candidate.epoch += 1;
        persist(&candidate, &self.path).map_err(StoreError::Write)?;
        *guard = candidate;
        Ok(true)
    }

    /// 撤销全部授权（兜底 / 整库重置）。返回撤销的记录数；空库返回 `0`（无副作用）。
    pub fn revoke_all(&self) -> Result<usize, StoreError> {
        let mut guard = self.lock();
        let mut candidate = (*guard).clone();
        let count = candidate.approvals.len();
        if count == 0 {
            return Ok(0);
        }
        candidate.approvals.clear();
        candidate.epoch += 1;
        persist(&candidate, &self.path).map_err(StoreError::Write)?;
        *guard = candidate;
        Ok(count)
    }

    /// 仅在成功解析整个配置后调用。丢项、删除、改回模型任务均撤销已有授权；
    /// 外层管理锁确保不能和未写完配置的创建操作交错。一次落盘，失败不提交内存。
    pub(crate) fn retain_scripts(&self, live: &BTreeSet<&str>) -> Result<usize, StoreError> {
        let mut guard = self.lock();
        let count = guard
            .approvals
            .keys()
            .filter(|id| !live.contains(id.as_str()))
            .count();
        if count == 0 {
            return Ok(0);
        }
        let mut candidate = (*guard).clone();
        candidate
            .approvals
            .retain(|id, _| live.contains(id.as_str()));
        candidate.epoch += 1;
        persist(&candidate, &self.path).map_err(StoreError::Write)?;
        *guard = candidate;
        Ok(count)
    }

    /// 只读取一条授权记录（运行器构造沙箱 / 诊断用；不落盘、不改版本）。
    pub fn record(&self, task_id: &str) -> Option<ApprovalRecord> {
        self.lock().approvals.get(task_id).cloned()
    }

    /// 当前全局授权版本（诊断 / 陈旧判决用）。
    pub fn epoch(&self) -> ApprovalVersion {
        self.lock().epoch
    }

    /// 运行前授权校验（唯一判定入口：纯逻辑在 [`evaluate`]，本方法只负责锁内收窄持久化）。
    ///
    /// 结论分三层：
    /// - [`CheckOutcome::Approved`]：可运行（`record` 是生效快照；纯收窄已在锁内持久化）；
    /// - 其它 [`CheckOutcome`]：不运行，且是**干净**的「未确认 / 扩缩 / 正文变化」（见各变体）；
    /// - [`StoreError::Write`]：纯收窄需要持久化但落盘失败——**不是**「未确认」，MUST NOT 运行，
    ///   且授权记录保持原状，下次加载重试收窄。
    pub fn check(&self, observed: &ObservedScript<'_>) -> Result<CheckOutcome, StoreError> {
        let mut guard = self.lock();
        match evaluate(&guard, observed) {
            Eval::Missing => Ok(CheckOutcome::Missing),
            Eval::ContentChanged => Ok(CheckOutcome::ContentChanged),
            Eval::IdentityChanged { reason } => Ok(CheckOutcome::IdentityChanged { reason }),
            Eval::ArgsChanged => Ok(CheckOutcome::ArgsChanged),
            Eval::Expanded { dimension } => Ok(CheckOutcome::Expanded { dimension }),
            Eval::StaleVersion { expected, current } => {
                Ok(CheckOutcome::StaleVersion { expected, current })
            }
            Eval::Approved { narrowed: None } => match guard.approvals.get(observed.task_id) {
                Some(record) => Ok(CheckOutcome::Approved {
                    record: record.clone(),
                    narrowed: false,
                }),
                // 有记录才走到 Approved；防御性兜底为 Missing。
                None => Ok(CheckOutcome::Missing),
            },
            Eval::Approved {
                narrowed: Some(record),
            } => {
                let mut candidate = (*guard).clone();
                candidate.epoch += 1;
                let version = candidate.epoch;
                let mut narrowed = record;
                narrowed.version = version;
                candidate
                    .approvals
                    .insert(narrowed.task_id.clone(), narrowed.clone());
                persist(&candidate, &self.path).map_err(StoreError::Write)?;
                *guard = candidate;
                Ok(CheckOutcome::Approved {
                    record: narrowed,
                    narrowed: true,
                })
            }
        }
    }

    /// 取锁：从毒化恢复（本模块只在落盘成功后提交内存，毒化时内存仍是一致的快照）。
    fn lock(&self) -> MutexGuard<'_, StoreState> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// 原子落盘：临时文件 + `rename`（与 `cron::save_state` 同族）。失败返回人话原因。
fn persist(state: &StoreState, path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|error| format!("无法创建授权记录目录 {}：{error}", parent.display()))?;
        }
    }
    let body = serde_json::to_string_pretty(state)
        .map_err(|error| format!("授权记录无法序列化：{error}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, body).map_err(|error| format!("无法写入 {}：{error}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|error| format!("无法落盘 {}：{error}", path.display()))
}

/// `approve` 入参的契约校验 + 归一化：任务 id / 脚本名 / 指纹 / 写根形状非法即拒；写根归一为
/// canonicalize 后绝对路径的**最小覆盖**（升序）。
fn validate_approval(approval: &Approval) -> Result<ApprovalRecord, StoreError> {
    if approval.task_id.is_empty() {
        return Err(StoreError::Invalid("task_id 不能为空".to_string()));
    }
    validate_flat_script(&approval.script)?;
    validate_fingerprint(&approval.fingerprint)?;
    if approval.stable_id.is_empty() {
        return Err(StoreError::Invalid(
            "目标 vault 稳定 id 不能为空".to_string(),
        ));
    }
    if approval.canonical_root.is_empty() || !approval.canonical_root.starts_with('/') {
        return Err(StoreError::Invalid(
            "目标 vault 规范化根必须是绝对路径".to_string(),
        ));
    }
    if approval.interpreter.is_empty() {
        return Err(StoreError::Invalid("解释器不能为空".to_string()));
    }
    for root in &approval.write_roots {
        if !root.starts_with('/') {
            return Err(StoreError::Invalid(format!("写根必须是绝对路径：{root}")));
        }
    }
    Ok(ApprovalRecord {
        task_id: approval.task_id.clone(),
        stable_id: approval.stable_id.clone(),
        canonical_root: approval.canonical_root.clone(),
        script: approval.script.clone(),
        fingerprint: approval.fingerprint.clone(),
        interpreter: approval.interpreter.clone(),
        args: approval.args.clone(),
        write_roots: minimal_cover(&normalize_roots(&approval.write_roots)),
        network: approval.network,
        version: 0, // 由 approve 在写锁内填充
    })
}

fn validate_flat_script(script: &str) -> Result<(), StoreError> {
    crate::config::validate_script_name(script)
        .map_err(|reason| StoreError::Invalid(format!("脚本文件名无效（{reason}）")))
}

fn validate_fingerprint(fingerprint: &str) -> Result<(), StoreError> {
    if fingerprint.len() != 64 || !fingerprint.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(StoreError::Invalid(format!(
            "脚本指纹必须是 64 位十六进制：{fingerprint}"
        )));
    }
    Ok(())
}

/// 规范化单个写根：去掉尾斜杠（canonicalize 后的绝对路径通常没有尾斜杠，防御）。
fn normalize_root(root: &str) -> String {
    let trimmed = root.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    }
}

/// 规范化写根集合：去尾斜杠、去重。
fn normalize_roots(roots: &[String]) -> BTreeSet<String> {
    roots.iter().map(|root| normalize_root(root)).collect()
}

/// 最小覆盖：剔除被父目录覆盖的冗余子目录（`logs/` 与 `logs/archive/` 只留 `logs/`），升序。
fn minimal_cover(roots: &BTreeSet<String>) -> Vec<String> {
    let mut minimal: Vec<String> = Vec::new();
    for candidate in roots.iter() {
        let covered = roots
            .iter()
            .any(|other| other != candidate && is_covered_by(candidate, other));
        if !covered {
            minimal.push(candidate.clone());
        }
    }
    minimal
}

/// `child` 是否被 `parent` 覆盖（相等或为其子目录）。两个入参都必须是 canonicalize 后的绝对路径。
fn is_covered_by(child: &str, parent: &str) -> bool {
    child == parent
        || child
            .strip_prefix(parent)
            .is_some_and(|rest| rest.starts_with('/'))
}

/// 授权校验的**纯函数**部分：不碰磁盘、不碰时钟、不改状态。判定顺序（缺失 → 版本 → 身份 → 正文 →
/// 参数 → 写扩 → 网扩 → 纯收窄 / 相等）保证任一维度变化都不会让旧授权复活。
fn evaluate(state: &StoreState, observed: &ObservedScript<'_>) -> Eval {
    let Some(record) = state.approvals.get(observed.task_id) else {
        return Eval::Missing;
    };
    if let Some(expected) = observed.expected_version {
        if expected != record.version {
            return Eval::StaleVersion {
                expected,
                current: record.version,
            };
        }
    }
    if record.stable_id != observed.stable_id {
        return Eval::IdentityChanged {
            reason: IdentityReason::StableId,
        };
    }
    if record.canonical_root != observed.canonical_root {
        return Eval::IdentityChanged {
            reason: IdentityReason::CanonicalRoot,
        };
    }
    if record.script != observed.script {
        return Eval::IdentityChanged {
            reason: IdentityReason::Script,
        };
    }
    if record.fingerprint != observed.fingerprint {
        return Eval::ContentChanged;
    }
    if record.interpreter != observed.interpreter || record.args != observed.args {
        return Eval::ArgsChanged;
    }
    // 写维度：最小覆盖下，任一当前写根不被已批准覆盖 = 扩；集合不等 = 纯收窄。
    let record_minimal =
        minimal_cover(&record.write_roots.iter().cloned().collect::<BTreeSet<_>>());
    let observed_minimal = minimal_cover(&normalize_roots(observed.write_roots));
    let write_expanded = observed_minimal.iter().any(|root| {
        !record_minimal
            .iter()
            .any(|approved| is_covered_by(root, approved))
    });
    if write_expanded {
        return Eval::Expanded {
            dimension: Dimension::Write,
        };
    }
    let write_narrowed = observed_minimal != record_minimal;
    // 网络维度：更宽松 = 扩；档位不等（且不扩）= 纯收窄。
    if observed.network.more_permissive_than(record.network) {
        return Eval::Expanded {
            dimension: Dimension::Network,
        };
    }
    let network_narrowed = observed.network != record.network;
    if write_narrowed || network_narrowed {
        Eval::Approved {
            narrowed: Some(ApprovalRecord {
                task_id: record.task_id.clone(),
                stable_id: record.stable_id.clone(),
                canonical_root: record.canonical_root.clone(),
                script: record.script.clone(),
                fingerprint: record.fingerprint.clone(),
                interpreter: record.interpreter.clone(),
                args: record.args.clone(),
                write_roots: observed_minimal,
                network: observed.network,
                version: record.version, // 由 check 在写锁内 bump
            }),
        }
    } else {
        Eval::Approved { narrowed: None }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    const FP: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const FP_OTHER: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    /// 独占新建的临时目录（无 tempfile 依赖，与 cron.rs / config.rs 的测试惯例一致）。
    struct TempDir(PathBuf);
    static SEQ: AtomicU32 = AtomicU32::new(0);

    impl TempDir {
        fn new() -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let path = base.join(format!(
                    "lumir-script-approvals-{}-{}-{:016x}",
                    std::process::id(),
                    SEQ.fetch_add(1, Ordering::Relaxed),
                    rand::random::<u64>()
                ));
                match std::fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("create temp dir {}: {error}", path.display()),
                }
            }
            panic!("create temp dir: 16 次随机目录名全部撞名");
        }

        fn store_path(&self) -> PathBuf {
            self.0.join(APPROVALS_FILE_NAME)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn approval(task_id: &str) -> Approval {
        Approval {
            task_id: task_id.to_string(),
            stable_id: "vault-a".to_string(),
            canonical_root: "/vault".to_string(),
            script: "nightly.sh".to_string(),
            fingerprint: FP.to_string(),
            interpreter: "bash".to_string(),
            args: Vec::new(),
            write_roots: vec!["/vault/logs".to_string()],
            network: NetworkTier::OutboundUnrestricted,
        }
    }

    fn observed(task_id: &str) -> ObservedScript<'_> {
        ObservedScript {
            task_id,
            stable_id: "vault-a",
            canonical_root: "/vault",
            script: "nightly.sh",
            fingerprint: FP,
            interpreter: "bash",
            args: &[],
            write_roots: &[],
            network: NetworkTier::OutboundUnrestricted,
            expected_version: None,
        }
    }

    fn open(dir: &TempDir) -> ScriptApprovals {
        ScriptApprovals::load(&dir.store_path()).expect("空文件加载成功")
    }

    #[test]
    fn execution_lease_excludes_same_task_but_not_other_scripts() {
        let lease = ScriptLease::acquire("lease-a").unwrap();
        assert!(script_in_use("lease-a"));
        assert!(ScriptLease::acquire("lease-a").is_none());
        let _independent = ScriptLease::acquire("lease-b").unwrap();
        drop(lease);
        assert!(!script_in_use("lease-a"));
        assert!(ScriptLease::acquire("lease-a").is_some());
    }

    #[test]
    fn reload_revokes_orphans_without_granting_new_tasks() {
        let dir = TempDir::new();
        let store = open(&dir);
        let keep = store.approve(&approval("keep")).unwrap();
        store.approve(&approval("deleted")).unwrap();
        store.approve(&approval("invalid")).unwrap();
        let live = BTreeSet::from(["keep", "new"]);
        assert_eq!(store.retain_scripts(&live).unwrap(), 2);
        let reopened = open(&dir);
        assert_eq!(reopened.record("keep").unwrap().version, keep);
        for id in ["new", "deleted", "invalid"] {
            assert_eq!(
                reopened.check(&observed(id)).unwrap(),
                CheckOutcome::Missing
            );
        }
        let epoch = reopened.epoch();
        assert_eq!(reopened.retain_scripts(&live).unwrap(), 0);
        assert_eq!(reopened.epoch(), epoch);
    }

    fn roots(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    // -------------------------------------------------------------------
    // 正反输入：身份 / 版本 / 正文 / 参数 / 写扩 / 网扩
    // -------------------------------------------------------------------

    #[test]
    fn approve_then_matching_check_is_approved_and_not_narrowed() {
        let dir = TempDir::new();
        let store = open(&dir);
        let version = store.approve(&approval("t1")).unwrap();
        assert_eq!(version, 1);
        let write_roots = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            ..observed("t1")
        };
        match store.check(&obs).unwrap() {
            CheckOutcome::Approved { record, narrowed } => {
                assert!(!narrowed);
                assert_eq!(record.version, 1);
                assert_eq!(record.write_roots, vec!["/vault/logs".to_string()]);
                assert_eq!(record.network, NetworkTier::OutboundUnrestricted);
            }
            other => panic!("应批准，得到 {other:?}"),
        }
    }

    #[test]
    fn check_without_approval_is_missing() {
        let dir = TempDir::new();
        let store = open(&dir);
        assert_eq!(store.check(&observed("t1")).unwrap(), CheckOutcome::Missing);
    }

    #[test]
    fn fingerprint_change_is_content_changed_not_missing() {
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        let obs = ObservedScript {
            fingerprint: FP_OTHER,
            ..observed("t1")
        };
        assert_eq!(store.check(&obs).unwrap(), CheckOutcome::ContentChanged);
    }

    #[test]
    fn identity_changes_require_reapproval() {
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        let obs = ObservedScript {
            stable_id: "vault-b",
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::IdentityChanged {
                reason: IdentityReason::StableId
            }
        );
        let obs = ObservedScript {
            canonical_root: "/other-vault",
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::IdentityChanged {
                reason: IdentityReason::CanonicalRoot
            }
        );
        let obs = ObservedScript {
            script: "other.sh",
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::IdentityChanged {
                reason: IdentityReason::Script
            }
        );
    }

    #[test]
    fn interpreter_or_args_change_requires_reapproval() {
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        let obs = ObservedScript {
            interpreter: "python3",
            ..observed("t1")
        };
        assert_eq!(store.check(&obs).unwrap(), CheckOutcome::ArgsChanged);
        let args = vec!["--dry".to_string()];
        let obs = ObservedScript {
            args: &args,
            ..observed("t1")
        };
        assert_eq!(store.check(&obs).unwrap(), CheckOutcome::ArgsChanged);
    }

    #[test]
    fn write_expansion_requires_reapproval() {
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        // 已批准 /vault/logs；扩到 /vault/notes（未被覆盖）。
        let write_roots = roots(&["/vault/logs", "/vault/notes"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::Expanded {
                dimension: Dimension::Write
            }
        );
    }

    #[test]
    fn network_expansion_requires_reapproval() {
        let dir = TempDir::new();
        let store = open(&dir);
        let mut a = approval("t1");
        a.network = NetworkTier::Offline;
        a.write_roots = Vec::new();
        store.approve(&a).unwrap();
        // 已批准 offline；扩到 outbound_unrestricted。
        let obs = ObservedScript {
            network: NetworkTier::OutboundUnrestricted,
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::Expanded {
                dimension: Dimension::Network
            }
        );
    }

    #[test]
    fn non_empty_net_hosts_is_intent_not_whitelist() {
        // 非空换非空（不同主机名）⇒ 网络档都是 outbound_unrestricted，不算扩张、不算收窄。
        assert_eq!(
            NetworkTier::from_hosts(&roots(&["a.com"])),
            NetworkTier::OutboundUnrestricted
        );
        assert_eq!(
            NetworkTier::from_hosts(&roots(&["b.com"])),
            NetworkTier::OutboundUnrestricted
        );
        assert_eq!(NetworkTier::from_hosts(&[]), NetworkTier::Offline);
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        let write_roots = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            network: NetworkTier::OutboundUnrestricted,
            ..observed("t1")
        };
        match store.check(&obs).unwrap() {
            CheckOutcome::Approved { narrowed, .. } => assert!(!narrowed),
            other => panic!("应批准（非空换非空不变），得到 {other:?}"),
        }
    }

    #[test]
    fn stale_version_requires_reapproval() {
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        let write_roots = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            ..observed("t1")
        };
        let version = match store.check(&obs).unwrap() {
            CheckOutcome::Approved { record, .. } => record.version,
            other => panic!("应批准，得到 {other:?}"),
        };
        // 用错误版本再查 ⇒ 陈旧判决。
        let stale = ObservedScript {
            write_roots: &write_roots,
            expected_version: Some(version + 1),
            ..observed("t1")
        };
        assert_eq!(
            store.check(&stale).unwrap(),
            CheckOutcome::StaleVersion {
                expected: version + 1,
                current: version
            }
        );
    }

    // -------------------------------------------------------------------
    // 纯收窄：写目录子集 / 子目录、网络 offline 收窄、混合扩缩不放大
    // -------------------------------------------------------------------

    #[test]
    fn pure_write_narrowing_is_persisted() {
        let dir = TempDir::new();
        let store = open(&dir);
        let mut a = approval("t1");
        a.write_roots = roots(&["/vault/logs", "/vault/notes"]);
        store.approve(&a).unwrap();
        let write_roots = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            ..observed("t1")
        };
        match store.check(&obs).unwrap() {
            CheckOutcome::Approved { record, narrowed } => {
                assert!(narrowed);
                assert_eq!(record.version, 2);
                assert_eq!(record.write_roots, vec!["/vault/logs".to_string()]);
            }
            other => panic!("应纯收窄，得到 {other:?}"),
        }
    }

    #[test]
    fn pure_write_narrowing_to_subdirectory_is_persisted() {
        let dir = TempDir::new();
        let store = open(&dir);
        let mut a = approval("t1");
        a.write_roots = roots(&["/vault/logs"]);
        store.approve(&a).unwrap();
        // logs → logs/archive（子目录覆盖收窄）。
        let write_roots = roots(&["/vault/logs/archive"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            ..observed("t1")
        };
        match store.check(&obs).unwrap() {
            CheckOutcome::Approved { record, narrowed } => {
                assert!(narrowed);
                assert_eq!(record.write_roots, vec!["/vault/logs/archive".to_string()]);
            }
            other => panic!("应纯收窄（子目录），得到 {other:?}"),
        }
    }

    #[test]
    fn pure_network_narrowing_is_persisted() {
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        // outbound_unrestricted → offline。
        let write_roots = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            network: NetworkTier::Offline,
            ..observed("t1")
        };
        match store.check(&obs).unwrap() {
            CheckOutcome::Approved { record, narrowed } => {
                assert!(narrowed);
                assert_eq!(record.network, NetworkTier::Offline);
            }
            other => panic!("应纯收窄（网络），得到 {other:?}"),
        }
    }

    #[test]
    fn mixed_expand_shrink_requires_reapproval() {
        let dir = TempDir::new();
        let store = open(&dir);
        let mut a = approval("t1");
        a.write_roots = roots(&["/vault/logs", "/vault/notes"]);
        a.network = NetworkTier::Offline;
        store.approve(&a).unwrap();
        // 一维缩（写目录 logs/notes → logs）、另一维扩（offline → outbound）⇒ 混合扩缩，不放大。
        let write_roots = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &write_roots,
            network: NetworkTier::OutboundUnrestricted,
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::Expanded {
                dimension: Dimension::Network
            }
        );
    }

    #[test]
    fn identity_change_dominates_even_with_narrowing() {
        let dir = TempDir::new();
        let store = open(&dir);
        let mut a = approval("t1");
        a.write_roots = roots(&["/vault/logs", "/vault/notes"]);
        store.approve(&a).unwrap();
        // 身份变了（脚本名），写目录同时收窄 ⇒ 身份变化优先，绝不借旧授权复活。
        let write_roots = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            script: "other.sh",
            write_roots: &write_roots,
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::IdentityChanged {
                reason: IdentityReason::Script
            }
        );
    }

    // -------------------------------------------------------------------
    // 重启 / 重载：收窄持久化后复宽被拒、撤销后失效
    // -------------------------------------------------------------------

    #[test]
    fn after_restart_rewidening_is_rejected() {
        let dir = TempDir::new();
        {
            let store = open(&dir);
            let mut a = approval("t1");
            a.write_roots = roots(&["/vault/logs", "/vault/notes"]);
            store.approve(&a).unwrap();
            let narrow = roots(&["/vault/logs"]);
            let obs = ObservedScript {
                write_roots: &narrow,
                ..observed("t1")
            };
            assert!(matches!(
                store.check(&obs).unwrap(),
                CheckOutcome::Approved { narrowed: true, .. }
            ));
        }
        // 模拟重启：从磁盘重新加载。
        let store = open(&dir);
        // 复宽回 logs+notes ⇒ 扩，拒绝（已撤回的 notes 不可借旧值恢复）。
        let rewind = roots(&["/vault/logs", "/vault/notes"]);
        let obs = ObservedScript {
            write_roots: &rewind,
            ..observed("t1")
        };
        assert_eq!(
            store.check(&obs).unwrap(),
            CheckOutcome::Expanded {
                dimension: Dimension::Write
            }
        );
        // 收窄后的 logs 仍是当前授权。
        let narrow = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &narrow,
            ..observed("t1")
        };
        assert!(matches!(
            store.check(&obs).unwrap(),
            CheckOutcome::Approved {
                narrowed: false,
                ..
            }
        ));
    }

    #[test]
    fn revoke_and_revoke_all_invalidate_approvals() {
        let dir = TempDir::new();
        let store = open(&dir);
        store.approve(&approval("t1")).unwrap();
        store.approve(&approval("t2")).unwrap();
        assert!(store.revoke("t1").unwrap());
        assert!(!store.revoke("t1").unwrap());
        assert_eq!(store.check(&observed("t1")).unwrap(), CheckOutcome::Missing);
        assert_eq!(store.revoke_all().unwrap(), 1);
        assert_eq!(store.check(&observed("t2")).unwrap(), CheckOutcome::Missing);
        // 撤销后重启仍无授权。
        let store = open(&dir);
        assert_eq!(store.check(&observed("t1")).unwrap(), CheckOutcome::Missing);
    }

    // -------------------------------------------------------------------
    // 并发：锁内原子，落盘与内存一致
    // -------------------------------------------------------------------

    #[test]
    fn concurrent_approve_and_check_keep_state_consistent() {
        let dir = TempDir::new();
        let store = std::sync::Arc::new(open(&dir));
        let mut handles = Vec::new();
        for i in 0..8 {
            let store = std::sync::Arc::clone(&store);
            handles.push(std::thread::spawn(move || {
                let task = format!("task-{i}");
                let dir_path = format!("/vault/d{i}");
                let mut a = approval(&task);
                a.write_roots = roots(&[dir_path.as_str()]);
                store.approve(&a).unwrap();
                let wr = roots(&[dir_path.as_str()]);
                let obs = ObservedScript {
                    task_id: &task,
                    write_roots: &wr,
                    ..observed("t1")
                };
                assert!(matches!(
                    store.check(&obs).unwrap(),
                    CheckOutcome::Approved { .. }
                ));
            }));
        }
        for handle in handles {
            handle.join().unwrap();
        }
        // 落盘与内存一致：重启后 8 条都在、版本单调到 8。
        let store = open(&dir);
        assert_eq!(store.epoch(), 8);
        for i in 0..8 {
            let task = format!("task-{i}");
            assert!(store.record(&task).is_some(), "任务 {task} 应已批准");
        }
    }

    #[test]
    fn concurrent_approve_and_revoke_same_task_never_tears_state() {
        let dir = TempDir::new();
        let store = std::sync::Arc::new(open(&dir));
        let mut handles = Vec::new();
        for i in 0..16 {
            let store = std::sync::Arc::clone(&store);
            handles.push(std::thread::spawn(move || {
                if i % 2 == 0 {
                    let _ = store.approve(&approval("t1"));
                } else {
                    let _ = store.revoke("t1");
                }
            }));
        }
        for handle in handles {
            handle.join().unwrap();
        }
        // 无论交错顺序，终态必须自洽：有记录 ⇒ 版本与 epoch 一致且能 reload；无记录 ⇒ Missing。
        let reloaded = open(&dir);
        match reloaded.record("t1") {
            Some(record) => {
                assert_eq!(record.version, reloaded.epoch());
                assert_eq!(reloaded.record("t1").unwrap(), record);
            }
            None => assert_eq!(
                reloaded.check(&observed("t1")).unwrap(),
                CheckOutcome::Missing
            ),
        }
    }

    // -------------------------------------------------------------------
    // 丢失 / 损坏 / 写失败
    // -------------------------------------------------------------------

    #[test]
    fn missing_file_is_an_empty_store_not_corrupt() {
        let dir = TempDir::new();
        let store = ScriptApprovals::load(&dir.store_path()).unwrap();
        assert_eq!(store.check(&observed("t1")).unwrap(), CheckOutcome::Missing);
    }

    #[test]
    fn corrupt_file_is_rejected_not_silently_empty() {
        let dir = TempDir::new();
        let cases: Vec<String> = vec![
            "not json".to_string(),
            serde_json::json!({ "version": 999, "approvals": {} }).to_string(),
            serde_json::json!({ "version": 1, "approvals": { "t": 123 } }).to_string(),
        ];
        for (index, text) in cases.iter().enumerate() {
            let path = dir.store_path();
            std::fs::write(&path, text).unwrap();
            match ScriptApprovals::load(&path) {
                Err(StoreError::Corrupt(_)) => {}
                _ => panic!("case {index} 应判损坏，却加载成功或给出其它错误"),
            }
        }
    }

    #[test]
    fn approve_write_failure_is_not_confirmed() {
        let dir = TempDir::new();
        let path = dir.store_path();
        // 先以空文件加载（成功），再把目录换成同名文件，让 approve 的落盘失败——顺序不能反：
        // 先 sabotage 会让 load 把「Not a directory」判成损坏，而不是走到 approve 的落盘失败。
        let store = ScriptApprovals::load(&path).unwrap();
        std::fs::remove_dir_all(&dir.0).unwrap();
        std::fs::write(&dir.0, b"x").unwrap();
        match store.approve(&approval("t1")) {
            Err(StoreError::Write(_)) => {}
            other => panic!("应落盘失败，得到 {other:?}"),
        }
        // 持久化失败 ≠ 已批准：记录保持原状（无授权）。
        assert_eq!(store.check(&observed("t1")).unwrap(), CheckOutcome::Missing);
        let _ = std::fs::remove_file(&dir.0);
    }

    #[test]
    fn narrowing_write_failure_is_not_approved() {
        let dir = TempDir::new();
        let store = open(&dir);
        let mut a = approval("t1");
        a.write_roots = roots(&["/vault/logs", "/vault/notes"]);
        store.approve(&a).unwrap();
        // 让落盘失败：删掉目录、在原地放一个同名文件。
        std::fs::remove_dir_all(&dir.0).unwrap();
        std::fs::write(&dir.0, b"x").unwrap();
        let narrow = roots(&["/vault/logs"]);
        let obs = ObservedScript {
            write_roots: &narrow,
            ..observed("t1")
        };
        match store.check(&obs) {
            Err(StoreError::Write(_)) => {}
            other => panic!("收窄落盘应失败，得到 {other:?}"),
        }
        // 内存未提交收窄：完整范围仍能匹配（narrowed:false），收窄范围仍会再次尝试落盘并失败。
        let full = roots(&["/vault/logs", "/vault/notes"]);
        let obs_full = ObservedScript {
            write_roots: &full,
            ..observed("t1")
        };
        assert!(matches!(
            store.check(&obs_full).unwrap(),
            CheckOutcome::Approved {
                narrowed: false,
                ..
            }
        ));
        let _ = std::fs::remove_file(&dir.0);
    }
}
