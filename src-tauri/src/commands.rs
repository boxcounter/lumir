//! invoke / event 契约薄约定 —— M1 接缝（架构复查 P1-2）。
//!
//! M1 起所有 webview ↔ Rust core 通信遵守以下约定：
//! Tauri 默认将参数名映射为 camelCase；本仓含下划线参数的 command 统一使用
//! `#[tauri::command(rename_all = "snake_case")]`，前端 IPC 键与 Rust 保持一致。
//!
//! ## command 命名
//!
//! `<domain>_<verb>`，snake_case，invoke 名即 Rust 函数名（`tauri::generate_handler!`
//! 自动保持一致）。domain 用模块名：`config_get`、`fs_scan_workspace`、
//! `link_graph_resolve`（后两个为后续波次示例，本波不实现）。
//!
//! ## 错误信封
//!
//! 所有 command 返回 `Result<T, CommandError>`。`CommandError` 经 serde 序列化后
//! 作为 invoke 的 reject 值传给前端，结构为 `{ code, message }`：
//! - `code`：机器可判定的稳定标识，snake_case，如 `config_home_unknown`；
//! - `message`：人话（中文），前端可直接展示（ADR 0002 §5 要求非法配置给出人话错误）。
//!
//! 前端统一由 `src/ipc.ts` 的薄封装 unwrap，不把原始 reject 值散落各调用点。
//!
//! ## 事件命名
//!
//! Rust → webview 事件名用 `<domain>:<event>`，如 `config:changed`、
//! `fs:entry_changed`。payload 类型与 command 返回值同一来源（见下）。
//!
//! ## payload 类型单一来源：ts-rs
//!
//! Rust struct/enum 是唯一定义点，`#[derive(TS)]` + `#[ts(export)]` 在
//! `cargo test` 时把 TS 类型导出到 `src/bindings/`（生成物入仓，diff 可见漂移）。
//! 选型 ts-rs 而非 specta/tauri-specta 的理由见 Cargo.toml 注释。

use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, RwLock, RwLockReadGuard};
use tauri::{Emitter, Manager};
use ts_rs::TS;

use crate::cron::CronPort;

use crate::config::{self, ConfigSnapshot};
use crate::fs_io::{self, FsChange, FsEntry, FsEntryChangedEvent, VaultWatcher};

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ReadSnapshot {
    pub content: String,
    pub revision: String,
}
use crate::link_graph::{self, CreateNoteResult, LinkGraph, LinkResolveResult};

/// command 错误信封（serde 序列化）。
///
/// **职责分层（M282，change ui-language-i18n 的 D6 裁决）**：
///   - `code` = 上屏文案的**键**：前端按它取文案表的条目（`src/copy.ts` 的 `errorText`），
///     因此上屏文本随界面语言切换；
///   - `params` = 那条文案要插的值（**按需携带**）：键名与文案表里的 `{占位名}` 同名；
///   - `message` = **诊断日志的内容**与**未知 code 的兜底**（固定中文，不随界面语言变）——
///     code 已知时 MUST NOT 直接上屏。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct CommandError {
    /// 机器可判定的稳定标识，snake_case。
    pub code: String,
    /// 人话错误（中文）：日志内容与未知 code 的兜底，**不随界面语言变**。
    pub message: String,
    /// 上屏文案的参数（键名 = `src/copy-data.ts` 里那条文案的 `{占位名}`）。
    /// **空时不序列化**（`skip_serializing_if`），因此 TS 侧要按「可能缺席」读
    ///（`src/copy.ts` 的 `ErrorEnvelope.params?` 就是这么声明的——ts-rs 的 `#[ts(optional)]`
    /// 只接受 `Option<T>` 字段，这里不改类型，只在生成物上留一句注记）。
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty")]
    pub params: std::collections::HashMap<String, String>,
}

impl CommandError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            params: std::collections::HashMap::new(),
        }
    }

    /// 补一个上屏文案的参数（键名与文案表里那条文案的 `{占位名}` 同名）。可链式调用：
    /// `CommandError::new(code, msg).param("rel", rel).param("reason", e.to_string())`。
    ///
    /// 口径（M282，change ui-language-i18n 的 D6 裁决）：**模板里的 `{name}` 就是 Rust
    /// `format!` 的内联变量名**，值一般原样传（`&str` / `String` / `Path::display()`）；
    /// `{e}` 一类的 Display 值统一映射成 `reason`（文案表用 `{reason}`）。链式而不是数组
    /// 字面量：数组要求元素同型（`&str` 与 `String` 混不进一个数组），链式让每个参数各自
    /// 泛型化。**同一个 code 的每个构造点都必须提供该 code 文案的全部占位名**——缺一个，
    /// 前端 `t()` 会因缺参抛错并回落到中文 `message`（有一条门禁盯着这件事）。
    pub fn param<K: Into<String>, V: ToString>(mut self, key: K, value: V) -> Self {
        self.params.insert(key.into(), value.to_string());
        self
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for CommandError {}

/// 读取当前生效配置 —— 契约链路的示例 command（M1 验证用）。
///
/// 证明：invoke 注册 → serde 序列化 → ts-rs 类型导出 → 前端 ipc.ts 调用 →
/// 错误信封前端可展示。配置加载本身见 [`config`]。
#[tauri::command]
pub fn config_get() -> Result<ConfigSnapshot, CommandError> {
    config::load()
}

// ---------------------------------------------------------------------------
// settings（change add-model-automation-settings-oct24 tasks §3）
// ---------------------------------------------------------------------------

/// 设置面读快照：只含设置面的键（provider 条目 raw / 生效、revision、引用面、命名目标、
/// 文件状态与能力矩阵）。**完整 API Key 不经本命令回传**，至多带末 4 位；既有的
/// [`config_get`] 契约不变（它仍返回整份生效配置，设置面不消费它的 `api_key`）。
#[tauri::command]
pub fn settings_get() -> Result<crate::settings::SettingsSnapshot, CommandError> {
    let path = config::config_dir()?.join("config.json");
    Ok(crate::settings::snapshot_at(&path))
}

/// 设置面保存：强类型 patch（未知字段整笔拒绝），锁内「严格读 → 比对 revision → 应用 →
/// 严格复解析 → 非回归判据 → 引用完整性 → 原子写」。Blocked / Conflict / FileInvalid 都是
/// `Ok(outcome)`（附最新快照与字段级错误）；只有写盘失败这类命令级失败才 `Err`。
#[tauri::command]
pub fn settings_apply(
    patch: serde_json::Value,
) -> Result<crate::settings::SettingsApplyOutcome, CommandError> {
    let path = config::config_dir()?.join("config.json");
    crate::settings::apply_at(&path, patch)
}

// ---------------------------------------------------------------------------
// vault-workspace / fs-io（add-vault-workspace）
// ---------------------------------------------------------------------------

/// 已打开 vault 的快照：根路径 + 全量枚举结果。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct VaultInfo {
    /// 稳定 vault 身份。
    pub vault_id: String,
    /// vault 根目录绝对路径。
    pub root: String,
    pub entries: Vec<FsEntry>,
    pub remap_candidates: Vec<crate::vault_registry::VaultWorkspace>,
    // 装载代次（change preserve-vault-handoff-dec25）：已提交的装载为其代次；准备结果为
    // **源**代次（发起准备时的当前代次，未打开为 0）。写类命令必须带回它。
    #[ts(type = "number")]
    pub generation: u64,
    // 准备阶段的一次性提交凭据：非空 = 待 `vault_commit_open` 提交；已提交 / remap 候选为 null。
    pub ticket: Option<String>,
}

/// `vault_commit_open` 的返回：提交后的装载（`ticket` 为 null）+ 源库清理是否有失败。
/// 清理失败不回滚提交（已裁决：保留新库，提示源库可能仍有恢复副本）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct VaultCommitResult {
    pub info: VaultInfo,
    pub cleanup_failed: bool,
}

/// 前端启动时查询的 vault 状态。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct VaultStatus {
    /// 当前打开的 vault；未打开为 null。
    pub vault: Option<VaultInfo>,
    /// 人话提示（如 last_vault 恢复失败）；无提示为 null。前端可直接展示。
    pub notice: Option<String>,
    /// 启动恢复是否仍在进行（change startup-restore-off-main-thread）：true = 恢复线程仍
    /// 在跑（此时 `vault` 必为 null）；false = 终态（已打开，或未打开 + 可选 notice）。
    pub restore_pending: bool,
}

/// 进程内 vault 状态：同一时刻只有一个打开的 vault（spec：重复打开替换）。
pub struct VaultState {
    inner: Mutex<VaultInner>,
    /// 写命令与切库提交的串行化闸（change preserve-vault-handoff-dec25）：写类命令在核对
    /// 代次后持**读**闸做 IO（彼此并行、不持 `inner` 总锁）；提交持**写**闸——等在途写入
    /// 收尾、挡住新写入穿过提交点。
    write_gate: RwLock<()>,
}

/// 已打开的 vault：根路径 + **本次装载编译的规则表**（change vault-open-ignore-set §4.5：
/// 规则表在装载时编译一次、随 vault 存活；物化集合也活在这里，随 vault 重建，
/// MUST NOT 跨 vault 串用）。
struct OpenVault {
    root: PathBuf,
    policy: fs_io::IgnorePolicy,
    /// vault 稳定 id（注册表 id）：harness 会话留存按它分目录（`sessions/<id>/`）。
    /// 打开路径上由 `reconcile_vault` 给出、随 `PreparedVaultOpen` 一并提交——不新造查表。
    vault_id: String,
    /// 本装载监听器的身份（[`VaultWatcher::load_id`]）：watch 回调据此判断事件是否属于当前装载。
    load_id: u64,
}

/// 准备完成、等待提交的打开（单槽：新准备替换旧准备，旧 ticket 随之失效）。
struct PendingOpen {
    ticket: String,
    source_generation: u64,
    prepared: PreparedVaultOpen,
    /// 准备时目标未注册：提交时才以此 id 注册（取消 / 失效不留下注册项）。
    register_id: Option<String>,
}

#[derive(Default)]
struct VaultInner {
    vault: Option<OpenVault>,
    /// drop 即停止监听（见 fs_io::VaultWatcher）。
    watcher: Option<VaultWatcher>,
    /// 启动恢复失败的人话提示，前端经 vault_current 取走后仍保留（幂等）。
    notice: Option<String>,
    /// wikilink 正反链索引（ADR 0002 §3）：vault 打开时建立，随 watch 增量维护。
    graph: LinkGraph,
    /// 打开世代号（M159）：每次**成功**提交 +1（启动为 0）。启动恢复在 `begin_restore`
    /// 记下当时的世代，提交时比对——用户抢先成功打开的 vault 优先，过期恢复结果整包丢弃。
    generation: u64,
    /// 启动恢复进行态（终态口径见 [`VaultStatus::restore_pending`]）。
    restore_pending: bool,
    /// 待提交的打开（见 [`PendingOpen`]）。
    pending: Option<PendingOpen>,
    /// 未提交监听器的事件缓冲（按监听器身份）：准备期间到达的事件先存这里，提交时交出
    /// 重放；准备被取消 / 替换 / 让位时随之丢弃。
    buffers: HashMap<u64, Vec<FsChange>>,
}

impl Default for VaultState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(VaultInner::default()),
            write_gate: RwLock::new(()),
        }
    }
}

fn stale_error() -> CommandError {
    CommandError::new(
        "vault_stale",
        "操作所属的 vault 装载已失效（已切换、重开或提交凭据已用过），未执行",
    )
}

fn new_ticket() -> String {
    format!(
        "{:016x}{:016x}",
        rand::random::<u64>(),
        rand::random::<u64>()
    )
}

impl VaultInner {
    /// 提交一次打开：**唯一**写 root/watcher/graph 的入口。先起好新 watcher 再替换，
    /// 旧 watcher 随字段覆盖被 drop、监听停止；成功提交即世代 +1（M159 让位规则）。
    /// 返回该监听器在准备期间缓冲的事件（调用方负责重放）。
    fn commit(&mut self, prepared: PreparedVaultOpen) -> Vec<FsChange> {
        let PreparedVaultOpen {
            root,
            watcher,
            graph,
            policy,
            vault_id,
            ..
        } = prepared;
        let load_id = watcher.load_id();
        let buffered = self.buffers.remove(&load_id).unwrap_or_default();
        if !buffered.is_empty() {
            // 仍在重放中的监听器不能提前改为实时投递。
            self.buffers.insert(load_id, Vec::new());
        }
        self.watcher = Some(watcher);
        self.vault = Some(OpenVault {
            root,
            policy,
            vault_id,
            load_id,
        });
        self.notice = None;
        self.graph = graph;
        self.generation += 1;
        buffered
    }

    /// 丢弃槽内的待提交打开（连同其事件缓冲）。
    fn drop_pending(&mut self) {
        if let Some(old) = self.pending.take() {
            self.buffers.remove(&old.prepared.watcher.load_id());
        }
    }
}

/// 仅测试：前台 vault 状态的可比快照（root / 稳定 id / 世代号 / watcher 身份 / 链接索引指纹 / 启动恢复态）。
#[cfg(test)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct VaultStateSnapshot {
    pub root: Option<PathBuf>,
    pub vault_id: Option<String>,
    pub generation: u64,
    pub watcher: Option<usize>,
    pub graph: String,
    pub notice: Option<String>,
    pub restore_pending: bool,
}

impl VaultState {
    /// 仅测试：一次持锁取全部前台字段（跨 vault 后台运行装配前后各取一次，断言逐字段相等）。
    #[cfg(test)]
    pub(crate) fn test_snapshot(&self) -> VaultStateSnapshot {
        let inner = self.inner.lock().expect("vault state poisoned");
        VaultStateSnapshot {
            root: inner.vault.as_ref().map(|v| v.root.clone()),
            vault_id: inner.vault.as_ref().map(|v| v.vault_id.clone()),
            generation: inner.generation,
            watcher: inner.watcher.as_ref().map(|w| w.identity()),
            graph: inner.graph.fingerprint(),
            notice: inner.notice.clone(),
            restore_pending: inner.restore_pending,
        }
    }

    /// 进入恢复进行态并记下当前世代（启动恢复线程的起点）。
    pub fn begin_restore(&self) -> u64 {
        let mut inner = self.inner.lock().expect("vault state poisoned");
        inner.restore_pending = true;
        inner.generation
    }

    /// 启动恢复的**唯一**提交点（design §3.2）：单次持锁比对世代与「是否已有 vault」，
    /// 不符即整包丢弃——含失败 notice（用户已成功打开的 vault 不该被上次 vault 的提示
    /// 污染）。无论哪条分支都置 `restore_pending = false`；返回终局是否被应用。
    pub fn finish_restore(&self, generation: u64, outcome: RestoreOutcome) -> bool {
        self.finish_restore_buffered(generation, outcome).is_some()
    }

    /// [`Self::finish_restore`] 的完整形态：已应用时返回 `Some(准备期间缓冲的事件)`，
    /// 丢弃时返回 None（并丢掉那份缓冲）。启动恢复线程据此重放事件。
    pub fn finish_restore_buffered(
        &self,
        generation: u64,
        outcome: RestoreOutcome,
    ) -> Option<Vec<FsChange>> {
        // 与用户提交（含持久注册）的最终段互斥，避免注册成功后被启动恢复抢先。
        let _gate = self.write_gate.write().unwrap_or_else(|p| p.into_inner());
        let mut inner = self.inner.lock().expect("vault state poisoned");
        inner.restore_pending = false;
        if inner.generation != generation || inner.vault.is_some() {
            if let RestoreOutcome::Opened(prepared) = &outcome {
                inner.buffers.remove(&prepared.watcher.load_id());
            }
            return None;
        }
        Some(match outcome {
            RestoreOutcome::Opened(prepared) => inner.commit(*prepared),
            RestoreOutcome::Notice(notice) => {
                inner.notice = Some(notice);
                Vec::new()
            }
            RestoreOutcome::Idle => Vec::new(),
        })
    }

    /// 当前状态快照（`vault_current` command 与测试共用）：vault 非空时按 root 重新对账
    /// 稳定身份并全量枚举（用**当前** vault 的规则表——枚举结果必须与装载时的口径一致）。
    ///
    /// **锁收窄**（finding 20260917-worker-rustasync）：reconcile_vault（注册表扫描 + 写盘）
    /// 与 scan_workspace（全树遍历）移出锁——锁内只取快照（root/policy/notice/pending），
    /// 与 `fs_scan_workspace` 的 `root_and_policy` 形态对齐。IO 仍在调用线程上（vault_current
    /// 是同步 command），收窄的只是持锁时长，不是主线程占用——两者正交。语义变化：notice /
    /// restore_pending 在取锁瞬间采样，而非在枚举完成后读取——两次采样之间恢复可能已完成，
    /// 返回值短暂滞后一拍，下一轮轮询即收敛（前端本来就是轮询拉取）。
    pub fn status(&self) -> Result<VaultStatus, CommandError> {
        let (root, policy, notice, restore_pending, generation) = {
            let inner = self.inner.lock().expect("vault state poisoned");
            match &inner.vault {
                Some(vault) => (
                    vault.root.clone(),
                    vault.policy.clone(),
                    inner.notice.clone(),
                    inner.restore_pending,
                    inner.generation,
                ),
                None => {
                    return Ok(VaultStatus {
                        vault: None,
                        notice: inner.notice.clone(),
                        restore_pending: inner.restore_pending,
                    })
                }
            }
        };
        let vault = Some(VaultInfo {
            vault_id: crate::vault_registry::reconcile_vault(&root)?.id,
            root: root.display().to_string(),
            entries: fs_io::scan_workspace(&root, &policy)?,
            remap_candidates: vec![],
            generation,
            ticket: None,
        });
        Ok(VaultStatus {
            vault,
            notice,
            restore_pending,
        })
    }

    fn root(&self) -> Result<PathBuf, CommandError> {
        self.inner
            .lock()
            .expect("vault state poisoned")
            .vault
            .as_ref()
            .map(|vault| vault.root.clone())
            .ok_or_else(|| CommandError::new("vault_not_open", "尚未打开 vault，请先选择目录"))
    }

    /// 当前代次（未打开为 0 之前的初值；每次成功提交 +1）。
    pub fn current_generation(&self) -> u64 {
        self.inner.lock().expect("vault state poisoned").generation
    }

    /// 写类命令的入口核对（change preserve-vault-handoff-dec25）：先取读闸，再短持总锁核对
    /// 「已打开且代次相符」，返回根与读闸。调用方持闸做 IO（不持总锁）——提交要等这些
    /// 在途写入收尾，旧装载的命令因此不会在新库生效。
    pub fn loaded(
        &self,
        generation: u64,
    ) -> Result<(RwLockReadGuard<'_, ()>, PathBuf), CommandError> {
        let gate = self.write_gate.read().unwrap_or_else(|p| p.into_inner());
        let inner = self.inner.lock().expect("vault state poisoned");
        let vault = inner
            .vault
            .as_ref()
            .ok_or_else(|| CommandError::new("vault_not_open", "尚未打开 vault，请先选择目录"))?;
        if inner.generation != generation {
            return Err(stale_error());
        }
        let root = vault.root.clone();
        drop(inner);
        Ok((gate, root))
    }

    /// 为即将建流的监听器登记事件缓冲（须先于 [`fs_io::watch_tagged`]）。
    fn register_buffer(&self, load_id: u64) {
        self.inner
            .lock()
            .expect("vault state poisoned")
            .buffers
            .insert(load_id, Vec::new());
    }

    fn unregister_buffer(&self, load_id: u64) {
        self.inner
            .lock()
            .expect("vault state poisoned")
            .buffers
            .remove(&load_id);
    }

    /// 把准备结果放进待提交槽，返回一次性 ticket。槽内原有的准备被替换（其 ticket 失效）。
    pub fn stash_prepared_open(
        &self,
        prepared: PreparedVaultOpen,
        source_generation: u64,
        register_id: Option<String>,
    ) -> String {
        let ticket = new_ticket();
        let mut inner = self.inner.lock().expect("vault state poisoned");
        inner.drop_pending();
        inner.pending = Some(PendingOpen {
            ticket: ticket.clone(),
            source_generation,
            prepared,
            register_id,
        });
        ticket
    }

    /// 取消一次准备：ticket 相符才丢弃（不相符即已被替换 / 提交，幂等成功）。不动当前装载。
    pub fn cancel_prepared_open(&self, ticket: &str) {
        let mut inner = self.inner.lock().expect("vault state poisoned");
        if inner.pending.as_ref().is_some_and(|p| p.ticket == ticket) {
            inner.drop_pending();
        }
    }

    /// 单点提交（change preserve-vault-handoff-dec25）：持写闸（等在途写入、挡新写入），
    /// 核对 ticket 与源代次，相符才替换当前装载。任何拒绝都不改当前库；ticket 一次性，
    /// 重复提交得到 `vault_stale`。返回提交结果与源库（根 + 代次），供调用方做定向清理。
    pub fn commit_prepared_open(
        &self,
        ticket: &str,
        generation: u64,
    ) -> Result<CommittedOpen, CommandError> {
        let _gate = self.write_gate.write().unwrap_or_else(|p| p.into_inner());
        let pending = {
            let mut inner = self.inner.lock().expect("vault state poisoned");
            if !inner.pending.as_ref().is_some_and(|p| p.ticket == ticket) {
                return Err(stale_error());
            }
            if inner.generation != generation
                || inner.pending.as_ref().map(|p| p.source_generation) != Some(generation)
            {
                inner.drop_pending();
                return Err(stale_error());
            }
            inner.pending.take().expect("pending checked above")
        };
        // 注册表写入在总锁外（仍在写闸内：提交段很短，且不是批量 IO）。失败 = 未提交。
        if let Some(id) = &pending.register_id {
            if let Err(e) = crate::vault_registry::vault_register(
                id.clone(),
                pending.prepared.root.display().to_string(),
            ) {
                self.unregister_buffer(pending.prepared.watcher.load_id());
                return Err(e);
            }
        }
        let mut inner = self.inner.lock().expect("vault state poisoned");
        if inner.generation != generation {
            // 释放总锁期间启动恢复抢先提交：让位，不覆盖。
            inner.buffers.remove(&pending.prepared.watcher.load_id());
            return Err(stale_error());
        }
        let source = inner
            .vault
            .as_ref()
            .map(|vault| (vault.root.clone(), inner.generation));
        let PendingOpen { mut prepared, .. } = pending;
        let entries = std::mem::take(&mut prepared.entries);
        let load_id = prepared.watcher.load_id();
        let info = VaultInfo {
            vault_id: prepared.vault_id.clone(),
            root: prepared.root.display().to_string(),
            entries,
            remap_candidates: vec![],
            generation: 0,
            ticket: None,
        };
        let buffered = inner.commit(prepared);
        let info = VaultInfo {
            generation: inner.generation,
            ..info
        };
        Ok(CommittedOpen {
            info,
            source,
            load_id,
            buffered,
        })
    }

    /// 当前 vault 的根 + 规则表（`fs_scan_dir` / `fs_scan_workspace` / 存在探测共用；
    /// **pub 消费方：harness 运行时（M302）**——会话按 vault 建、工具路径解析与
    /// vault_search 复用同一份装载时编译的规则表。未打开返回 `vault_not_open`。
    pub fn root_and_policy(&self) -> Result<(PathBuf, fs_io::IgnorePolicy), CommandError> {
        self.root_policy_and_id()
            .map(|(root, policy, _)| (root, policy))
    }

    /// 当前 vault 的根 + 规则表 + 稳定 id（[`Self::root_and_policy`] 的姊妹口）。
    /// **pub 消费方：harness 运行时**——会话留存按 vault 稳定 id 分目录
    /// （`<config_dir>/harness/sessions/<vault 稳定 id>/`），id 与根 / 规则表同一次快照取，不新造查表。
    pub fn root_policy_and_id(
        &self,
    ) -> Result<(PathBuf, fs_io::IgnorePolicy, String), CommandError> {
        self.inner
            .lock()
            .expect("vault state poisoned")
            .vault
            .as_ref()
            .map(|vault| {
                (
                    vault.root.clone(),
                    vault.policy.clone(),
                    vault.vault_id.clone(),
                )
            })
            .ok_or_else(|| CommandError::new("vault_not_open", "尚未打开 vault，请先选择目录"))
    }

    /// 全量枚举结果建链接索引（open_vault 与测试共用）。
    ///
    /// **惰性条目不进索引**（§4.6 的装载路径）：索引的输入是「主动枚举的条目」，MUST NOT 依赖
    /// UI 交互历史（同一 vault 两次打开的解析结果一致）——用户展开过惰性目录也不改变这一点。
    ///
    /// **已知边界**（spec「全类型递归枚举」的已知边界段，实现期在此给出指针）：指向惰性区域的
    /// `[[wikilink]]` 与 `![[img.png]]` 因此解析为 `unresolved` / 找不到附件——用户在文件树里
    /// 展开那个目录、点开文件**照常可读**（打开链路是路径直读，不查索引）。这条降级是有意的
    /// （索引的确定性优先），不是漏实现。
    fn build_graph(root: &Path, entries: &[FsEntry]) -> LinkGraph {
        let mut graph = LinkGraph::new();
        for e in entries {
            if e.kind != fs_io::FsEntryKind::File || e.lazy {
                continue;
            }
            let content = if link_graph::is_markdown(&e.path) {
                // 单文件读取失败不阻塞建图：索引缺其派生信息，路径仍在候选全集
                fs_io::read_text_file(root, &e.path).ok()
            } else {
                None
            };
            graph.upsert(&e.path, content.as_deref());
        }
        graph
    }

    /// watch 增量 → 链接索引就地更新（tasks 1.4：复用 fs:entry_changed 事件流）。
    ///
    /// **增量路径同样不许把惰性条目带进索引**（§4.6，r2/r3 评审 P1-3）：`lazy` 标记由后端在
    /// 过滤 / 投递那一步用同一份规则表算出，这里只消费、MUST NOT 重算。反例（本 change 之前
    /// 必然发生）：`HANDOFF.md` 被 `.gitignore` 声明，外部改写它 ⇒ 事件投递 ⇒ 它一度进入链接
    /// 索引 ⇒ `[[HANDOFF]]` 本会话内可解析、重开后不可解析。
    ///
    /// **deleted 方向无条件移除**（幂等：本来不在索引里就是空操作）：因此该方向不消费 `lazy`
    /// ——这也绕开了「被删路径 stat 不到、目录限定模式判不准类型」的歧义。
    /// **锁收窄**（finding 20260917-worker-rustasync）：磁盘读（`read_text_file`：读文件 +
    /// 双 canonicalize）移出锁——先在锁外读本批涉及的 md 内容，再取锁只做内存 upsert。
    /// 批量变更（git checkout、同步客户端批量回写）不再把整段 IO 压进锁窗口挡主线程的
    /// link_graph_resolve / document_save（同一把锁）。读本批内容到重新取锁之间 vault 可能
    /// 已被替换（打开 / 恢复提交）：这批事件属于旧 vault 的 watcher，比对 root + generation
    /// 不符即整批丢弃——不许把旧 vault 的路径 upsert 进新 vault 的索引（旧实现持锁全程，
    /// 天然免疫这一点；这是收窄后唯一新增的竞态守护）。
    pub fn apply_fs_changes(&self, changes: &[FsChange]) {
        let load_id = {
            let inner = self.inner.lock().expect("vault state poisoned");
            match &inner.vault {
                Some(vault) => vault.load_id,
                None => return,
            }
        };
        self.apply_for_load(load_id, changes);
    }

    /// watch 回调的归属入口：事件属于未提交的准备 ⇒ 存入缓冲、返回 None；属于当前装载 ⇒
    /// 更新索引并返回 `Some(代次)`（调用方据此 emit）；其余（旧装载 / 已丢弃的准备）⇒ None。
    pub fn route_fs_changes(&self, load_id: u64, changes: &[FsChange]) -> Option<u64> {
        {
            let mut inner = self.inner.lock().expect("vault state poisoned");
            if let Some(buffer) = inner.buffers.get_mut(&load_id) {
                buffer.extend(changes.iter().cloned());
                return None;
            }
        }
        self.apply_for_load(load_id, changes)
    }

    /// 先重放最早的事件。重放期间新到的批次仍入队，取空和转实时在同一把锁下完成。
    /// 读文件和投递事件都在锁外；若再次换库，apply_for_load 会拒绝旧监听器。
    fn drain_committed(
        &self,
        load_id: u64,
        mut batch: Vec<FsChange>,
        mut emit: impl FnMut(FsEntryChangedEvent),
    ) {
        while !batch.is_empty() {
            let Some(generation) = self.apply_for_load(load_id, &batch) else {
                self.unregister_buffer(load_id);
                return;
            };
            emit(FsEntryChangedEvent {
                changes: batch,
                generation,
            });
            let mut inner = self.inner.lock().expect("vault state poisoned");
            let Some(queue) = inner.buffers.get_mut(&load_id) else {
                return;
            };
            if queue.is_empty() {
                inner.buffers.remove(&load_id);
                return;
            }
            batch = std::mem::take(queue);
        }
    }

    /// 按监听器身份更新索引：前后两次持锁都核对「当前装载仍是 `load_id`」，不符整批丢弃。
    fn apply_for_load(&self, load_id: u64, changes: &[FsChange]) -> Option<u64> {
        let (root, generation) = {
            let inner = self.inner.lock().expect("vault state poisoned");
            match &inner.vault {
                Some(vault) if vault.load_id == load_id => (vault.root.clone(), inner.generation),
                _ => return None,
            }
        };
        // 读失败保持现有「宁缺毋滥」语义：content=None ⇒ upsert 时只登记路径、不解析派生信息。
        let mut contents: std::collections::HashMap<String, Option<String>> =
            std::collections::HashMap::new();
        for c in changes {
            if c.kind != fs_io::FsChangeKind::Deleted
                && !c.lazy
                && c.entry_kind != Some(fs_io::FsEntryKind::Dir)
                && link_graph::is_markdown(&c.path)
            {
                contents.insert(c.path.clone(), fs_io::read_text_file(&root, &c.path).ok());
            }
        }
        let mut inner = self.inner.lock().expect("vault state poisoned");
        let same_vault = inner.vault.as_ref().is_some_and(|vault| {
            vault.load_id == load_id && vault.root == root && inner.generation == generation
        });
        if !same_vault {
            return None; // vault 已被替换：整批属于旧 watcher，丢弃（见上方 doc）
        }
        for c in changes {
            match c.kind {
                fs_io::FsChangeKind::Deleted => inner.graph.remove(&c.path),
                _ => {
                    if c.lazy {
                        continue; // 惰性条目：树照常收行，索引不收（§4.6）
                    }
                    if c.entry_kind == Some(fs_io::FsEntryKind::Dir) {
                        continue; // 目录本身不进候选全集
                    }
                    if link_graph::is_markdown(&c.path) {
                        let content = contents.get(&c.path).cloned().flatten();
                        inner.graph.upsert(&c.path, content.as_deref());
                    } else {
                        inner.graph.upsert(&c.path, None);
                    }
                }
            }
        }
        Some(generation)
    }
}

/// [`VaultState::commit_prepared_open`] 的结果。
pub struct CommittedOpen {
    pub info: VaultInfo,
    /// 被替换的源装载（根 + 代次）；启动后首次打开为 None。
    pub source: Option<(PathBuf, u64)>,
    /// 新装载的监听器身份（重放缓冲事件用）。
    pub load_id: u64,
    /// 准备期间缓冲的事件。
    pub buffered: Vec<FsChange>,
}

/// 打开 vault 的第一阶段（M159 两阶段拆分）：全部 IO 与副作用——remap 门、注册表对账、
/// 起 watch、全量枚举、建索引——都在这里完成，**不改写 `VaultState`**。未提交即 drop 的
/// watcher 等于不监听，所以「准备失败 / 被丢弃」都不会留下半个打开态。
pub struct PreparedVaultOpen {
    /// vault 根目录绝对路径。
    pub root: PathBuf,
    /// 稳定 vault 身份（`reconcile_vault` 的结果）。
    pub vault_id: String,
    pub entries: Vec<FsEntry>,
    /// 提交时随 [`VaultInner::commit`] 接管；提前 drop 即停止监听。
    pub watcher: VaultWatcher,
    /// 全量枚举结果建出的链接索引。
    pub graph: LinkGraph,
    /// 本次装载编译的规则表（change vault-open-ignore-set §4.5）：随 vault 一起提交、
    /// 一起被替换——它是「一份策略、五个使用点」的那一份（枚举 / 按需枚举 / watch /
    /// 子树补全 / 名字校验）。
    pub policy: fs_io::IgnorePolicy,
}

/// [`prepare_vault_open`] 的两种结果：真正备好的打开，或 remap 候选短路（**没有**打开
/// 任何 vault，行为与拆分前逐字一致）。
pub enum PreparedOpen {
    Remap {
        root: PathBuf,
        candidates: Vec<crate::vault_registry::VaultWorkspace>,
    },
    /// Boxed：`PreparedVaultOpen` 比 Remap 分支大一个数量级（clippy::large_enum_variant）。
    Ready(Box<PreparedVaultOpen>),
}

/// vault 根的唯一拼写（M779，2026-10-28 裁决 A：`prepare_vault_open` 统一采用规范化根）。
///
/// 为什么必须在**打开入口**归一一次，而不是各调用点各猜：harness 会话表按**根路径字符串**
/// 分桶（`VaultScope::key()`，M312 的既有设计不改），同一个目录的两种拼写因此是两个会话。
/// 现场（253 真机复跑）：启动恢复拿配置里的 `/tmp/...` 打开、vault 列表拿注册表里的
/// `/private/tmp/...` 切回，切回时 `harness_state` 命中不了原来那个会话，返回
/// `StateSnapshot::empty` —— 面板呈假空闲、历史消失，而那一轮其实还在旧桶里跑。
///
/// 归一后三种入口（启动恢复 / 列表切换 / 定时任务目标）打开同一目录得到同一个根：
/// `VaultState.root`、`harness_state.vault`、召回用的 `session_open.vault_root` 与注册表
/// `VaultWorkspace.path` 逐字同源（注册表本就存规范化路径，见 `vault_registry`）。
pub fn canonical_vault_root(root: &std::path::Path) -> Result<PathBuf, CommandError> {
    root.canonicalize()
        .map_err(|_| CommandError::new("workspace_path", "无法规范化 vault 路径"))
}

/// 打开 vault 的第一阶段实现（见 [`PreparedVaultOpen`]）。
pub fn prepare_vault_open(
    app: &tauri::AppHandle,
    root: PathBuf,
    force_new: bool,
) -> Result<PreparedOpen, CommandError> {
    prepare_vault_open_with(app, root, force_new, false).map(|(open, _)| open)
}

/// 准备实现。`defer_register = true`（用户主动打开）时**不**写注册表：目标未注册则只预分配
/// id，返回的第二项为待提交时注册的 id——取消、失效或让位都不留下注册项与列表记账。
/// 启动恢复传 false，沿用就地对账。
fn prepare_vault_open_with(
    app: &tauri::AppHandle,
    root: PathBuf,
    force_new: bool,
    defer_register: bool,
) -> Result<(PreparedOpen, Option<String>), CommandError> {
    // 根先归一（见 [`canonical_vault_root`]）：后面的 remap 门、注册表身份、`VaultState.root`、
    // 会话分桶键全部吃这一个值——「同一 vault 一种拼写」是本函数的不变量，不是调用方的义务。
    let root = canonical_vault_root(&root)?;
    // 已注册路径直接打开，不受 remap 门影响（M121 修复：幽灵注册项曾拦停
    // 已注册 vault）。门判定只读——reconcile_vault 对未注册路径有注册 side effect，
    // 不能用来探测「目标未注册」。
    if !force_new {
        if let Some(candidates) = crate::vault_registry::remap_gate(&root)? {
            return Ok((PreparedOpen::Remap { root, candidates }, None));
        }
    }
    // 稳定身份：恢复路径就地对账；用户打开只读查表，未注册则预分配 id、提交时注册。
    let (vault_id, register_id) = if defer_register {
        match crate::vault_registry::find_registered(&root)? {
            Some(workspace) => (workspace.id, None),
            None => {
                let id = crate::vault_registry::vault_id();
                (id.clone(), Some(id))
            }
        }
    } else {
        (crate::vault_registry::reconcile_vault(&root)?.id, None)
    };
    // 规则表在**装载时编译一次**（spec「全类型递归枚举」）：现场读一次配置取两档名字与
    // 用户规则的来源清单（`config::load()` 本来就是按需读盘，MUST NOT 为它引入启动期缓存
    // ——那会把「配置改动下次装载生效」这条口径做坏）。配置读不到（配置目录不可确定）时
    // 用出厂默认：打开 vault 是主结果，不该被一次配置读取失败拦停。
    let vault_config = config::load()
        .map(|snapshot| snapshot.config.vault)
        .unwrap_or_default();
    let policy = fs_io::IgnorePolicy::load(&root, &vault_config.rule_files, &vault_config.ignore);
    // 顺序：先 watch（FSEvents 流起点在此刻）再全量枚举，消除 scan→watch 的
    // 事件空窗；枚举结果随后播种进 watcher 的已知路径集（修正重放的误报 Create）。
    let app_for_watch = app.clone();
    let watch_root = root.clone();
    // watch 建流的耗时单独记一条读数（M283 的 1.2）：它落在这段里，而此前**从未测过**
    // ——「指示静止 + beachball」的窗口有没有它、要不要把整段移出主线程（裁决点 3）都挂在
    // 这个数上。本 change 起 `vault_open_path` 已是 `#[command(async)]`（见其注释），整段
    // 不再占 IPC 主线程；这条读数照旧保留，它是「三段各占多少」的对照。
    let watch_started = std::time::Instant::now();
    // 监听器身份在建流前分配并登记缓冲（change preserve-vault-handoff-dec25）：未提交期间
    // 的事件进缓冲、提交时重放；属于旧装载 / 被丢弃准备的事件既不进索引也不 emit。
    let load_id = fs_io::next_watch_id();
    let state_for_prepare = app.state::<VaultState>();
    state_for_prepare.register_buffer(load_id);
    let prepared = (|| {
        let watcher = fs_io::watch_tagged(
            load_id,
            &watch_root,
            &policy,
            move |changes: Vec<FsChange>| {
                emit_routed_changes(&app_for_watch, load_id, changes);
            },
        )?;
        crate::logging::slow_callback(
            "vault_open_watch",
            &format!("{:.1}", watch_started.elapsed().as_secs_f64() * 1000.0),
        );
        // 打开段的**分段读数**（change vault-open-ignore-set §6.2）：两条都**无条件记录**
        //（与 `vault_open_watch` 同口径，阈值不是这里的判据）——「日志里没有这一行」与「它很快」
        // 事后不可区分。真机跑一次之后：`vault_load_open`（前端总时长）− 本两条 ≈ 序列化 + 传输
        // + JSON.parse，那正是「真机 5.5s vs 合成 3.1s」缺口归因要的那个残差。
        let scan_started = std::time::Instant::now();
        let entries = fs_io::scan_workspace(&root, &policy)?;
        crate::logging::slow_callback(
            "vault_open_scan",
            &format!("{:.1}", scan_started.elapsed().as_secs_f64() * 1000.0),
        );
        watcher.seed(entries.iter().map(|e| e.path.clone()));
        let graph_started = std::time::Instant::now();
        let graph = VaultState::build_graph(&root, &entries);
        crate::logging::slow_callback(
            "vault_open_graph",
            &format!("{:.1}", graph_started.elapsed().as_secs_f64() * 1000.0),
        );
        Ok(PreparedVaultOpen {
            root: root.clone(),
            vault_id,
            entries,
            watcher,
            graph,
            policy: policy.clone(),
        })
    })();
    match prepared {
        Ok(prepared) => Ok((PreparedOpen::Ready(Box::new(prepared)), register_id)),
        Err(e) => {
            state_for_prepare.unregister_buffer(load_id);
            Err(e)
        }
    }
}

/// watch 回调体：按监听器身份归属后，属于当前装载的批次更新索引（先于 emit）并带代次 emit。
fn emit_routed_changes(app: &tauri::AppHandle, load_id: u64, changes: Vec<FsChange>) {
    if let Some(generation) = app
        .state::<VaultState>()
        .route_fs_changes(load_id, &changes)
    {
        // webview 尚未就绪时 emit 失败无害：前端启动后经 vault_current 拉全量
        let _ = app.emit(
            "fs:entry_changed",
            FsEntryChangedEvent {
                changes,
                generation,
            },
        );
    }
}

/// 重放提交前缓冲的事件（提交 / 启动恢复提交之后调用）。
pub fn replay_buffered_changes(app: &tauri::AppHandle, load_id: u64, buffered: Vec<FsChange>) {
    app.state::<VaultState>()
        .drain_committed(load_id, buffered, |event| {
            let _ = app.emit("fs:entry_changed", event);
        });
}

/// 打开 vault 的第二阶段：单次持锁提交，返回是否提交（prepare 的产物被 `commit` 接管后
/// 其 watch 随之生效）。用户主动打开一律无条件提交——「让位给用户抢先打开的 vault」这条
/// 世代判定只有一处实现，在 [`VaultState::finish_restore`]（启动恢复的唯一提交点）。
pub fn commit_vault_open(state: &VaultState, prepared: PreparedVaultOpen) -> bool {
    let mut inner = state.inner.lock().expect("vault state poisoned");
    let _ = inner.commit(prepared);
    true
}

/// 启动恢复的终局（design §3.2/§5）：由恢复线程在提交前算出，交
/// [`VaultState::finish_restore`] 单次持锁裁决应用或整体丢弃。
pub enum RestoreOutcome {
    /// 恢复成功：提交已备好的打开结果。
    Opened(Box<PreparedVaultOpen>),
    /// 以人话提示结束（路径失效 / 配置加载失败 / 打开失败 / remap 候选）。
    Notice(String),
    /// 无 `last_vault`：终态是「未打开且无提示」，不写任何状态。
    Idle,
}

/// 打开 vault 的准备路径（`vault_open` / `vault_open_path` 共用，change
/// preserve-vault-handoff-dec25）：只准备、不提交——当前库、监听、最近打开记录都不动。
/// 返回待提交的 VaultInfo（源代次 + 一次性 ticket）；remap 候选短路无 ticket。
fn prepare_open_for_commit(
    app: &tauri::AppHandle,
    state: &VaultState,
    root: PathBuf,
    force_new: bool,
) -> Result<VaultInfo, CommandError> {
    let source_generation = state.current_generation();
    match prepare_vault_open_with(app, root, force_new, true)? {
        (PreparedOpen::Remap { root, candidates }, _) => Ok(VaultInfo {
            vault_id: candidates[0].id.clone(),
            root: root.display().to_string(),
            entries: vec![],
            remap_candidates: candidates,
            generation: source_generation,
            ticket: None,
        }),
        (PreparedOpen::Ready(prepared), register_id) => {
            let prepared = *prepared;
            let mut info = VaultInfo {
                vault_id: prepared.vault_id.clone(),
                root: prepared.root.display().to_string(),
                entries: prepared.entries.clone(),
                remap_candidates: vec![],
                generation: source_generation,
                ticket: None,
            };
            info.ticket = Some(state.stash_prepared_open(prepared, source_generation, register_id));
            Ok(info)
        }
    }
}

/// last_vault 写回（配置即数据纪律，ADR 0002 §5）：
/// 在既有配置 JSON 上逐字段改写（未知字段原样保留），tmp + rename 原子写入。
pub fn write_last_vault(root: &Path) -> Result<(), CommandError> {
    write_last_vault_to(&config::config_dir()?.join("config.json"), root)
}

/// 指定配置文件路径的写回（可测：不依赖真实配置目录）。
///
/// **读在锁内**（change add-model-automation-settings-oct24 task 2.9）：旧实现先宽容读、再
/// 取 [`config::CONFIG_WRITE_LOCK`] 落盘，两个写者会各自读到旧版本并互相顶掉（丢键）。现在
/// 整段读—改—写走同一把锁与同一个原子写（`update_json_atomic`），不新增第二套实现。
pub(crate) fn write_last_vault_to(path: &Path, root: &Path) -> Result<(), CommandError> {
    config::update_json_atomic(path, |value| {
        merge_last_vault(value, root);
        Ok(())
    })
}

/// version 的写入纪律（merge_last_vault / merge_ui_value / [`config::update_json_atomic`]
/// 共用）：仅在缺失或不高于当前 schema 时写入——更高版本说明配置由更新版本的应用写入，盲写
/// 会把版本标记降回当前值（失真），保留原值让 config::load 继续按高版本 warning。
pub(crate) fn bump_config_version(value: &mut serde_json::Value) {
    let version = value.get("version").and_then(|v| v.as_u64());
    if version.is_none_or(|v| v <= u64::from(config::SCHEMA_VERSION)) {
        value["version"] = serde_json::json!(config::SCHEMA_VERSION);
    }
}

/// 逐字段改写 last_vault 的纯函数部分（可测）。
fn merge_last_vault(value: &mut serde_json::Value, root: &Path) {
    bump_config_version(value);
    value["last_vault"] = serde_json::json!(root.display().to_string());
}

/// 配置表的单键合并写（M301 泛化，change add-harness-probe §11）：把 `section.<key>` 这一个键
/// 写进 config.json，其余字段（含未知字段与其它表）逐键保留。
///
/// 两个调用方、**同一份实现**（不留第二套写通道）：`config_set_ui_value`（前端两个运行期回写点
/// ——栏宽拖拽、主题 / 语言切换）等价于 `section = "ui"`；本命令是任意表名的泛化入口。
/// 前端失败降级为 toast + 诊断日志，运行期值不回滚（与 remember_last_vault 同口径）。
/// **写通道不校验取值**——非法值由下次启动的 `validate()` 兜（既有边界）。
#[tauri::command(rename_all = "snake_case")]
pub fn config_set_value(
    section: String,
    key: String,
    value: serde_json::Value,
) -> Result<(), CommandError> {
    write_config_value_to(
        &config::config_dir()?.join("config.json"),
        &section,
        &key,
        &value,
    )
}

/// `[ui]` 表的单键合并写（M228，change content-width-drag，节点 1 裁决 D3：「写回
/// config.json」+「命令做成通用键值写入」）。第一个调用方是栏宽拖拽松手后的
/// `ui.content_width` 持久化；**M237 主题切换的 `ui.theme` 复用同一通道**（change
/// live-theme-switch——运行期切换不新增第二个写命令，同一条语义不留两套写通道）。
///
/// M301 泛化后本命令是 `config_set_value(section = "ui")` 的**同义入口**：命令名与参数形状
/// 保持不动（前端 `src/ipc.ts` 的 `configSetUiValue` 零改动），实现委托给泛化路径。
#[tauri::command(rename_all = "snake_case")]
pub fn config_set_ui_value(key: String, value: serde_json::Value) -> Result<(), CommandError> {
    config_set_value("ui".to_string(), key, value)
}

/// 指定配置文件路径的「表 + 键」合并写（可测：不依赖真实配置目录）。
///
/// 读—改—写放在**同一把锁**里（change harness-permission-rules-oct23 design §4）：本通道与
/// 权限规则写回（`config::append_permission_rule_to` / `remove_permission_rule_to`）写的是
/// 同一张 `[harness]` 表，各自「先读后写」会丢更新。锁与原子写实现都在
/// [`config::update_json_atomic`]（单一实现，不新增第二套）。
pub(crate) fn write_config_value_to(
    path: &Path,
    section: &str,
    key: &str,
    section_value: &serde_json::Value,
) -> Result<(), CommandError> {
    if section.trim().is_empty() {
        return Err(CommandError::new(
            "config_write_failed",
            "配置表名不能为空".to_string(),
        ));
    }
    if key.trim().is_empty() {
        return Err(CommandError::new(
            "config_write_failed",
            format!("{section} 配置键不能为空"),
        ));
    }
    // 点分嵌套路径（M373）的段校验：`providers.kimi.model` 形态要求每段非空
    // （`a..b` / 首尾点是笔误，静默写出空字符串键会让配置难以人读修复）。
    if key.split('.').any(|part| part.trim().is_empty()) {
        return Err(CommandError::new(
            "config_write_failed",
            format!("{section} 配置键 \"{key}\" 非法（点分路径的每一级都必须非空）"),
        ));
    }
    config::update_json_atomic(path, |value| {
        merge_config_value(value, section, key, section_value);
        Ok(())
    })
}

/// 合并写 `<section>.<key>` 的纯函数部分（可测）：只改这一个键，其余字段（含未知字段与其它表）
/// 逐键保留；该表不是对象时重置为空对象（错形状不拖垮整份配置，与读入侧的宽容同路）。
///
/// M301 泛化：原 `merge_ui_value` 里写死的 `"ui"` 变成 `section` 参数，
/// `merge_ui_value(v, k, x)` ≡ `merge_config_value(v, "ui", k, x)`，行为逐条不变。
///
/// M373：`key` 支持**点分嵌套路径**（如 `providers.kimi.model`）——`[harness]` 的 model 维度
/// 写回需要第三级键；路径逐段下钻、缺失或非对象的中间段就地重置为空对象（与「该表不是对象
/// 时重置」同一条宽容口径），空段（`a..b` / 首尾点）拒绝。无点的键行为与泛化前逐字节一致。
fn merge_config_value(
    value: &mut serde_json::Value,
    section: &str,
    key: &str,
    section_value: &serde_json::Value,
) {
    bump_config_version(value);
    if !value.get(section).is_some_and(|entry| entry.is_object()) {
        value[section] = serde_json::json!({});
    }
    let path: Vec<&str> = key.split('.').collect();
    if path.len() == 1 {
        value[section][key] = section_value.clone();
        return;
    }
    // 点分路径：逐段下钻，最后一段落值。空段已由写通道命令层拒掉（write_config_value_to
    // 的段校验），写通道不校验取值是既有边界。
    let mut slot = &mut value[section];
    for part in &path[..path.len() - 1] {
        if !slot.get(*part).is_some_and(|entry| entry.is_object()) {
            slot[*part] = serde_json::json!({});
        }
        slot = &mut slot[*part];
    }
    slot[path[path.len() - 1]] = section_value.clone();
}

/// 打开成功后的记忆写回：失败降级为 warning，MUST NOT 让整条打开失败（M127
/// 修复 M121 reviewer 记录的既有分歧——打开成功却因记忆写失败返回 Err，前端
/// 不装载已打开的 vault）。打开是主结果，记忆只影响下次启动的自动恢复。
pub fn remember_last_vault(root: &Path) {
    match config::config_dir() {
        Ok(dir) => {
            remember_last_vault_to(&dir.join("config.json"), root);
        }
        Err(e) => warn_last_vault_failed(&e),
    }
}

/// 指定路径的记忆写回（可测）：写失败打 warning 并返回 false，不传播错误。
pub(crate) fn remember_last_vault_to(path: &Path, root: &Path) -> bool {
    match write_last_vault_to(path, root) {
        Ok(()) => true,
        Err(e) => {
            warn_last_vault_failed(&e);
            false
        }
    }
}

fn warn_last_vault_failed(e: &CommandError) {
    eprintln!("lumir: 记录 last_vault 失败（vault 已打开，本次忽略）：{e}");
}

/// 读一次当前生效的界面语言（M282，change ui-language-i18n 的 D6 裁决：「由操作系统渲染的
/// 界面文本无法运行期切换 —— 后端在弹出时读一次当前语言并据此取值；已弹出的对话框不跟随」）。
///
/// 配置读不到（首次启动 / 配置损坏）时按出厂默认 `En`（与 `UiConfig::default().language` 同值）
/// ——这里 MUST NOT 让一次标题取值把「打开 vault」这条链路打红。
pub(crate) fn current_ui_language() -> crate::config::UiLanguage {
    crate::config::load()
        .map(|snapshot| snapshot.config.ui.language)
        .unwrap_or(crate::config::UiLanguage::En)
}

/// 原生目录选择器的标题（OS 渲染，前端不可达）。两档文案与 `src/copy-data.ts` 的 D321 逐字一致。
///
/// **这是全仓唯一一处 Rust 侧持有可见文案的地方**，理由在 D321 的设计意图列里写着：那个对话框
/// 由 OS 画，跑在 webview 之外的 Rust 进程里，前端拿不到也改不了。因此它是**有意的第二处**
/// 文案落点，不是漏迁移的残留——文案表的 D321 就是它的评审面，英文列与这里的 `En` 分支逐字对应。
fn picker_title(language: crate::config::UiLanguage) -> &'static str {
    match language {
        crate::config::UiLanguage::Zh => "选择 vault 目录",
        crate::config::UiLanguage::En => "Choose a vault folder",
    }
}

/// 打开成功后的记账（M127 的 `last_vault` + M162 的注册项 `last_opened_at`）：两者在
/// **同一次成功路径**上写，都只降级 warning（打开是主结果，两者都只影响下次启动与列表顺序）。
///
/// `remap_candidates` 非空 = 这次被 remap 门拦下、没有打开任何 vault（`open_vault` 的
/// 短路返回），一律不记账——否则一次没有发生的打开会改写列表排序，并被记成「上次打开的
/// vault」。启动恢复不调本函数：它不改写 `last_vault`（本来就是从它恢复的），只在提交之后
/// 记账 `last_opened_at`（见 `lib.rs` 的 `RestoreGuard::finish`）。
pub fn remember_open(info: &VaultInfo) {
    if !info.remap_candidates.is_empty() {
        return;
    }
    remember_last_vault(Path::new(&info.root));
    crate::vault_registry::mark_opened(&info.vault_id);
}

/// 调系统目录选择器并**准备**打开 vault；用户取消返回 Ok(None)，不产生错误状态。
/// 只准备不提交（见 [`prepare_open_for_commit`]）；记账在 [`vault_commit_open`]。
#[tauri::command(rename_all = "snake_case")]
pub async fn vault_open(
    app: tauri::AppHandle,
    state: tauri::State<'_, VaultState>,
    force_new: bool,
) -> Result<Option<VaultInfo>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title(picker_title(current_ui_language()))
        .pick_folder()
        .await;
    let Some(handle) = picked else {
        return Ok(None);
    };
    let root = handle.path().to_path_buf();
    Ok(Some(prepare_open_for_commit(
        &app, &state, root, force_new,
    )?))
}

/// 按已知路径直接打开 vault（无目录选择器）：仅用于重映射确认后的重开——
/// 路径来自用户刚刚在选择器里选中的 VaultInfo.root，确认动作（作为新 vault /
/// 确认映射）不应再弹一次选择器让用户重选同一目录。
///
/// **线程语义**（change vault-open-ignore-set §5）：标 `#[command(async)]`（保持同步 `fn`
/// 形态，tauri 宏生成 `sync_threadpool` 语义——body 在 async 运行时的 worker 上执行，不占 IPC
/// 主线程；返回值的 JSON 序列化同在那个 worker 里）。此前它与 `vault_open`（本来就是
/// `async fn`）跑同一段 `open_vault` 工作却一条在主线程内联、一条不在，用户可观察的差别是
/// 打开段期间 webview 能否重绘（条目数大的 vault 上整窗不可交互、进度指示静止、只能等）。
/// 本 change 把 outlier 拉平：两条 path 的线程语义一致。
///
/// 已知不完美（与 `vault_open` 同形，不引入形态分叉）：body 里是**阻塞式文件 IO**，跑在
/// async 运行时的 worker 上会占住一个 worker（不是 `spawn_blocking`）。同仓 `vault_open`
/// 已是这个形态，且没有读数表明需要改成 `spawn_blocking`。
#[tauri::command(async, rename_all = "snake_case")]
pub fn vault_open_path(
    app: tauri::AppHandle,
    state: tauri::State<'_, VaultState>,
    path: &str,
    force_new: bool,
) -> Result<VaultInfo, CommandError> {
    prepare_open_for_commit(&app, &state, PathBuf::from(path), force_new)
}

/// 提交一次已准备的打开（change preserve-vault-handoff-dec25 的单点提交）。ticket 一次性、
/// `generation` 须等于准备时的源代次且仍是当前代次，否则 `vault_stale`，当前库不动。
/// 提交后只按**源库根 + 源代次**清理 `discard_paths` 的工作备份（不重新询问当前库）；清理
/// 失败只置 `cleanup_failed`，不把已提交的打开报成失败。
#[tauri::command(async, rename_all = "snake_case")]
pub fn vault_commit_open(
    app: tauri::AppHandle,
    state: tauri::State<'_, VaultState>,
    ticket: String,
    generation: u64,
    discard_paths: Vec<String>,
) -> Result<VaultCommitResult, CommandError> {
    let committed = state.commit_prepared_open(&ticket, generation)?;
    let cleanup_failed = discard_source_backups(committed.source.as_ref(), &discard_paths);
    // 打开成功才记账：last_vault 与 last_opened_at 同次写入，都降级 warning（M127）。
    remember_open(&committed.info);
    // 目标 vault 打开成功即投一次拉取触发（design §4.2 第三行）：只投通道，不判定、
    // 不做 IO。同一语义只接线在这一个提交点；remap 短路与准备都不投。
    crate::cron_poke(&app, crate::cron::Trigger::VaultOpen);
    replay_buffered_changes(&app, committed.load_id, committed.buffered);
    Ok(VaultCommitResult {
        info: committed.info,
        cleanup_failed,
    })
}

/// 源库定向清理：逐条按源根 + 源代次丢弃工作备份；任一失败返回 true（其余照清）。
/// 无源库（首次打开）而有待清路径 ⇒ 无从定位，按失败报告，不猜路径。
pub(crate) fn discard_source_backups(source: Option<&(PathBuf, u64)>, paths: &[String]) -> bool {
    let Ok(base) = crate::recovery::backup_dir() else {
        return !paths.is_empty();
    };
    discard_source_backups_in(&base, source, paths)
}

pub(crate) fn discard_source_backups_in(
    base: &Path,
    source: Option<&(PathBuf, u64)>,
    paths: &[String],
) -> bool {
    let Some((root, generation)) = source else {
        return !paths.is_empty();
    };
    let mut failed = false;
    for path in paths {
        if let Err(e) = crate::recovery::discard_owned_in(base, root, path, *generation, None) {
            eprintln!("lumir: 切库后清理源库备份失败（{path}）：{e}");
            failed = true;
        }
    }
    failed
}

/// 取消一次准备：丢弃待提交结果与其监听器，当前库与最近打开记录不变。
#[tauri::command(rename_all = "snake_case")]
pub fn vault_cancel_open(
    state: tauri::State<'_, VaultState>,
    ticket: String,
) -> Result<(), CommandError> {
    state.cancel_prepared_open(&ticket);
    Ok(())
}

/// 启动后查询当前 vault 状态（含恢复进行态与恢复失败的人话提示）。
#[tauri::command]
pub fn vault_current(state: tauri::State<'_, VaultState>) -> Result<VaultStatus, CommandError> {
    state.status()
}

/// 全量重扫当前 vault（前端按需调用；watch 期间常规刷新走增量事件）。
#[tauri::command]
pub fn fs_scan_workspace(
    state: tauri::State<'_, VaultState>,
) -> Result<Vec<FsEntry>, CommandError> {
    let (root, policy) = state.root_and_policy()?;
    fs_io::scan_workspace(&root, &policy)
}

/// 按需枚举一个目录的**一层**条目（change vault-open-ignore-set §4.3）：文件树展开惰性目录时
/// 的唯一取数通道。惰性条目的子孙不在装载时的枚举结果里，树 MUST NOT 把它们当作空目录渲染。
///
/// 分类口径与 [`fs_scan_workspace`] 完全同源（hidden 档丢弃、lazy 档或用户规则命中出一行且 `lazy`、
/// 其余正常），且**只枚举一层**、不递归下钻。路径走与所有读取路径同源的 vault 内校验
///（MUST NOT 为按需枚举放松边界）；目标不存在 / 不是目录 ⇒ 人话 `CommandError`。
///
/// **线程语义**（§5.2）：标 `#[command(async)]`（同 `vault_open_path`）。一次展开可能是几万条
///（`.tower/worktrees` 下层），不能占 IPC 主线程。
///
/// 成功返回即把该目录登记进**物化集合**（watch 判定惰性子树事件是否实时的唯一开关）。
#[tauri::command(async, rename_all = "snake_case")]
pub fn fs_scan_dir(
    state: tauri::State<'_, VaultState>,
    dir: &str,
) -> Result<Vec<FsEntry>, CommandError> {
    let (root, policy) = state.root_and_policy()?;
    // 一次展开的读数（§6.2）：**有条件**（阈值 250ms，与前端 `phaseMs` 同口径）——展开一个
    // 条目数很大的目录时用户会看到明确的等待，值得留一条；小目录不记，不稀释日志。
    let started = std::time::Instant::now();
    let entries = fs_io::scan_dir(&root, &policy, dir)?;
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    if ms >= 250.0 {
        crate::logging::slow_callback("vault_scan_dir", &format!("{ms:.1}"));
    }
    Ok(entries)
}

/// 批量探测一组 vault 相对路径是否存在（change vault-open-ignore-set §4.11）：返回其中确实
/// 存在的那些。消费方是会话恢复的「在不在 vault 内」判定与阅读位置的存量键修剪——两者都不能
/// 只看装载时的枚举结果（被用户规则命中的惰性文件在树里可见、可打开，却永不进枚举）。
///
/// **批量**而不是逐条：两个消费点的候选数都不小（会话条目数、阅读位置键上限 200），逐条走 IPC
/// 会把 N 次往返叠在装载路径上。一次命令、一次往返、N 次 stat。
///
/// 越界（绝对路径 / `..` / 符号链接逃逸）与不存在的路径一律不出现在返回集合里、且不逐条报错
///（两者对调用方同义）；边界校验本身照旧执行，越界路径不会被 stat。本命令只 stat，
/// MUST NOT 创建 / 改写 / 删除任何文件。
#[tauri::command]
pub fn fs_paths_exist(
    state: tauri::State<'_, VaultState>,
    paths: Vec<String>,
) -> Result<Vec<String>, CommandError> {
    let root = state.root()?;
    Ok(fs_io::paths_exist(&root, &paths))
}

/// 读 vault 内文本文件与绑定 revision 快照（UTF-8）。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_read_snapshot(
    state: tauri::State<'_, VaultState>,
    generation: u64,
    path: &str,
) -> Result<ReadSnapshot, CommandError> {
    let (_gate, root) = state.loaded(generation)?;
    let (content, revision) = fs_io::read_text_snapshot(&root, path)?;
    Ok(ReadSnapshot { content, revision })
}

/// vault 外文本文件的只读快照（change quick-open-file-oct23 的 `fs-io` ADDED
/// 「vault 外只读读取通道」；消费方只有 `quick-open` 的 vault 外只读会话）。
///
/// `path` 是后端 `canonicalize` 后的**真实路径**（跟随符号链接；macOS `/tmp` →
/// `/private/tmp`）。装配层拿它解析「这个外部文件属于哪个已注册 vault」——注册表里存的是
/// canonicalize 后的根，用用户输入的原样 `/tmp/...` 去比会假判成未注册。外部会话的
/// `session.path` 仍保留用户输入的原样绝对路径，两者各司其职。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ExternalTextSnapshot {
    pub path: String,
    pub content: String,
}

/// 按**绝对路径**读取一个 vault 外文本文件（只读、只读单个文件、不列举目录）。
///
/// 形状校验、常规文件判定、50MB 上限、UTF-8 解码与 canonicalize 全在
/// [`fs_io::read_external_text`] 里（Rust 侧强制，webview 不参与）；本命令只做转发。
/// 它**不依赖 vault**（未打开 vault 时同样可用），也不改任何 vault 状态。既有「vault 内路径
/// 约束」一条不放宽——vault 内文件仍经 `fs_read_snapshot` 读。
#[tauri::command]
pub fn fs_read_external(path: &str) -> Result<ExternalTextSnapshot, CommandError> {
    let text = fs_io::read_external_text(path)?;
    Ok(ExternalTextSnapshot {
        path: text.path,
        content: text.content,
    })
}

/// Quick Open 显式尾斜杠外部目录的一层只读枚举；与单文件读取接口完全分开。
#[tauri::command(async, rename_all = "snake_case")]
pub fn fs_list_external_dir(path: &str) -> Result<Vec<fs_io::ExternalDirEntry>, CommandError> {
    fs_io::list_external_dir(path)
}

/// 单文件元数据（M218 doc-title/doc-meta 块的数据源）：mtime 取不到为 null，
/// 与 `FsEntry.mtime_ms` 同口径。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct FsFileMeta {
    /// 修改时间（Unix 毫秒）；取不到时为 null。
    #[ts(type = "number | null")]
    pub mtime_ms: Option<i64>,
}

/// 读 vault 内单文件的元数据（doc-meta「修改于」需要 mtime；`fs_read_snapshot`
/// 不带它，文件列表的 `FsEntry` 又不覆盖「保存后即时刷新」这条路径，故单开）。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_file_mtime(
    state: tauri::State<'_, VaultState>,
    path: &str,
) -> Result<FsFileMeta, CommandError> {
    let root = state.root()?;
    Ok(FsFileMeta {
        mtime_ms: fs_io::file_mtime_ms(&root, path)?,
    })
}

/// 读 vault 内二进制附件，返回 base64（裁决点 A：invoke + base64）。
#[tauri::command]
pub fn fs_read_attachment(
    state: tauri::State<'_, VaultState>,
    path: &str,
) -> Result<String, CommandError> {
    fs_io::read_attachment(&state.root()?, path)
}

/// 把剪贴板图片字节落盘为 vault 内附件（change paste-clipboard-image 的写原语，M416）。
///
/// 本命令只做一件事：把已打开 vault 的根喂给 [`fs_io::write_attachment`]——解码、50MB 上限
/// （转码前判定）、转码（png → WebP 无损；jpeg / webp 原样）、内容寻址命名（转码后字节 SHA-256
/// 前 16 位）、全 vault 同名去重与原子写全在那一处。参数名用 snake_case（`dir_rel`
/// / `data_base64` / `source_mime`），与 `document_save` 的既有口径一致。
///
/// 返回 `{ path, name }`：前端用 `name` 拼 `![[name]]` 引用，**不自己算 hash、不调
/// `fs_paths_exist`**——命名与去重的唯一事实源在 Rust 侧（design §1 / §3）。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_write_attachment(
    state: tauri::State<'_, VaultState>,
    dir_rel: &str,
    data_base64: &str,
    source_mime: &str,
) -> Result<fs_io::WrittenAttachment, CommandError> {
    let (root, policy) = state.root_and_policy()?;
    fs_io::write_attachment(&root, &policy, dir_rel, data_base64, source_mime)
}

/// 图片语义命名（change add-semantic-image-naming，design §3–§5）：粘贴落盘之后的异步尾巴。
///
/// 前端**不 await** 这条命令（粘贴事务早已完成）；结果回来时对账打开中的会话并弹 toast。
/// 线程语义与 `fetch_url_title` 相同：`async fn` + `spawn_blocking`。阻塞 HTTP 的 client
/// （20 秒超时，见 `llm::naming_client`）必须在 blocking 线程上构造、使用、销毁；MUST NOT
/// 写成 `#[command(async)]` + 同步 body，否则 reqwest blocking client 在 Tokio worker 上
/// drop 会在 debug 构建里 panic，令 invoke 永不 settle。
///
/// 全部失败都返回 `Ok(NamingOutcome { status: skipped, code: … })`，MUST NOT 让后端错误冒到
/// 前端弹失败 toast（spec：高频路径静默降级）。配置在**调用时**读一次（= 粘贴时刻的快照，
/// design §1 的生效时点）。
#[tauri::command(rename_all = "snake_case")]
pub async fn attachment_semantic_name(
    app: tauri::AppHandle,
    _state: tauri::State<'_, VaultState>,
    path: String,
    note_path: Option<String>,
    before: String,
    after: String,
) -> Result<crate::attachment_naming::NamingOutcome, CommandError> {
    let snapshot = match crate::attachment_naming::load_config() {
        Ok(snapshot) => snapshot,
        Err(_) => {
            // 配置目录不可解析：与「开关关闭」同一处置（命名是可选增强，不报错）。
            return Ok(crate::attachment_naming::NamingOutcome::skipped(
                &path,
                crate::attachment_naming::CODE_CONFIG,
            ));
        }
    };
    let request = crate::attachment_naming::NamingRequest {
        path,
        note_path,
        before,
        after,
    };
    Ok(run_attachment_semantic_name(app, snapshot, request).await)
}

async fn run_attachment_semantic_name<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    snapshot: crate::config::ConfigSnapshot,
    request: crate::attachment_naming::NamingRequest,
) -> crate::attachment_naming::NamingOutcome {
    let outcome_path = request.path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let emit = |event: &crate::attachment_naming::NamingEcho| {
            let _ = app.emit("attachment:naming", event);
        };
        // State 有调用方生命周期，不能捕获进 'static 闭包；AppHandle 在 blocking 线程内
        // 重新取到的是同一份托管状态。
        let state = app.state::<VaultState>();
        crate::attachment_naming::run(&state, &snapshot, request, &emit)
    })
    .await
    .unwrap_or_else(|error| {
        eprintln!("lumir: 图片语义命名任务异常结束：{error}");
        crate::attachment_naming::NamingOutcome::skipped(
            &outcome_path,
            crate::attachment_naming::CODE_MODEL_FAILED,
        )
    })
}

/// 撤销一次语义改名（design §6）：与改名对称的反向操作。令牌一次性、过期即失效；
/// 放弃条件命中时返回结构化错误（前端按 code 弹人话 toast——撤销是用户显式动作，MUST NOT
/// 静默）。撤销不发起模型请求；既有 `#[command(async)]` 线程语义不变。
#[tauri::command(async, rename_all = "snake_case")]
pub fn attachment_semantic_undo(
    app: tauri::AppHandle,
    state: tauri::State<'_, VaultState>,
    token: String,
) -> Result<crate::attachment_naming::NamingOutcome, CommandError> {
    use tauri::Emitter;
    let emit = move |event: &crate::attachment_naming::NamingEcho| {
        let _ = app.emit("attachment:naming", event);
    };
    crate::attachment_naming::undo(&state, &token, &emit)
}

/// 纯函数命令（design §5.3 / task 6.3）：对**给定文本**重算 wikilink 末段改写点，MUST NOT
/// 碰磁盘。dirty 文档（引用只在内存里）的对账走这条；匹配与改写语义全在
/// `link_graph::retarget_text`（前端不复制解析）。
#[tauri::command(rename_all = "snake_case")]
pub fn wikilink_retarget_text(
    text: &str,
    from_rel: &str,
    to_rel: &str,
) -> Vec<crate::attachment_naming::TextChangePayload> {
    crate::attachment_naming::wikilink_retarget_text(text, from_rel, to_rel)
}

#[tauri::command(rename_all = "snake_case")]
pub fn fs_file_revision(
    state: tauri::State<'_, VaultState>,
    path: &str,
) -> Result<String, CommandError> {
    fs_io::file_revision(&state.root()?, path)
}

#[tauri::command(rename_all = "snake_case")]
pub fn document_save(
    state: tauri::State<'_, VaultState>,
    generation: u64,
    path: &str,
    expected_revision: &str,
    content: &str,
) -> Result<String, CommandError> {
    // 持读闸写盘：切库提交等这次写入收尾；旧装载的保存不会落进新库（代次不符即拒绝）。
    let (_gate, root) = state.loaded(generation)?;
    match fs_io::save_document(&root, path, expected_revision, content) {
        Ok(revision) => Ok(revision),
        Err(e) => {
            // 诊断埋点：CAS 冲突是本族里最要紧的摩擦信号（kind 冲突检测点就在这）。
            if e.code == "document_conflict" {
                crate::logging::save_conflict(path, &e.code);
            }
            Err(e)
        }
    }
}

/// 编辑器未保存修改（dirty）的后端镜像（M101 退出守卫）：前端 onDirty 每次变化
/// 经 document_set_dirty 同步；lib.rs 的退出/关窗守卫据此拦截。前端是唯一事实源，
/// 后端只保存最近一次上报值，不做独立推导。
/// 防滞留（M107）：镜像可能滞留 stale true——webview 重载后前端 dirty 复位为
/// false，而后端仍保留重载前的 true，退出将被永久拦截。因此前端初始化后主动
/// 推送一次当前 dirty 值（启动时必为 false，即复位镜像），见 src/main.ts。
#[derive(Default)]
pub struct DirtyState(AtomicBool);

impl DirtyState {
    pub fn set(&self, dirty: bool) {
        self.0.store(dirty, Ordering::SeqCst);
    }

    pub fn is_dirty(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

#[tauri::command]
pub fn document_set_dirty(
    state: tauri::State<'_, DirtyState>,
    dirty: bool,
) -> Result<(), CommandError> {
    state.set(dirty);
    Ok(())
}

/// 受控退出的守卫判据（change add-quit-save-all-dialog-nov27）：dirty 镜像仍为 true 时拒绝。
/// 抽成纯函数是让单测直接驱动两档——命令本体里的 `app.exit(0)` 需要真实 AppHandle，无 DOM/
/// 无窗口的单测跑不到；判据留在可测的这一层，命令只做「判据 + 退出」两步。
pub fn quit_allowed(state: &DirtyState) -> Result<(), CommandError> {
    if state.is_dirty() {
        return Err(CommandError::new(
            "quit_blocked_dirty",
            "仍有未保存的修改，未退出",
        ));
    }
    Ok(())
}

/// 受控退出的**执行体**（change quit-discard-all-dec06 抽出以便反向红）：先复核 dirty 镜像，
/// 通过后才执行退出动作。命令本体只注入 `app.exit(0)`；守卫判据 [`quit_allowed`] 逐字不变。
/// 抽出的唯一目的是让「守卫真的接在退出动作之前」有无 AppHandle 的机器判据——删掉 `?` 或把
/// 顺序倒过来都会让 `quit_guarded_refuses_dirty_and_exits_once_when_clean` 变红。
pub fn run_quit_guarded(state: &DirtyState, exit: impl FnOnce()) -> Result<(), CommandError> {
    quit_allowed(state)?;
    exit();
    Ok(())
}

/// 受控退出（change add-quit-save-all-dialog-nov27）：前端「保存全部并退出」在保存屏障成功
/// 且本地复查无新 dirty 之后调用。命令内 MUST 复核 dirty 镜像——前端 MUST NOT 凭任意字符串
/// 命令绕过退出守卫；镜像仍为 true 时返回 `quit_blocked_dirty`，前端留在弹框内、不自动重试。
/// 复核通过后 `app.exit(0)` 仍会经过 `RunEvent::ExitRequested` 的既有守卫（此时镜像为 false）。
#[tauri::command]
pub fn app_quit(
    app: tauri::AppHandle,
    state: tauri::State<'_, DirtyState>,
) -> Result<(), CommandError> {
    run_quit_guarded(&state, || app.exit(0))
}

/// 删除一批 dirty 文档的崩溃备份，全部成功后才清 dirty 镜像并执行退出动作（change
/// quit-discard-all-dec06）。抽成可测函数：命令本体里的 `app.exit(0)` 需要真实 AppHandle，
/// 无窗口单测跑不到「删完才清镜像、才退出」这个顺序。
///
/// 任一删除失败立即返回 Err：不再继续删、不清镜像、不执行退出——前端据此留在弹框内，并把仍
/// dirty 文档的备份保护重新建立起来。已删除的前几条不回滚：它们正是用户明确要丢弃的内容；
/// 退出没发生时前端会为仍 dirty 的路径重写备份。
pub fn discard_all_and_quit(
    base: &Path,
    root: &Path,
    generation: u64,
    dirty_paths: &[String],
    dirty: &DirtyState,
    exit: impl FnOnce(),
) -> Result<(), CommandError> {
    for path in dirty_paths {
        // 只丢本装载的工作备份；未处理的旧记录（崩溃遗留）保留。
        crate::recovery::discard_owned_in(base, root, path, generation, None)?;
    }
    dirty.set(false);
    exit();
    Ok(())
}

/// 显式放弃全部未保存修改并退出（change quit-discard-all-dec06）：只有前端完成第二确认、
/// 且备份静默化（取消待写 + 等完在途）之后才调用。与 `app_quit` 的分工：普通 `app_quit`
/// 永不放行 dirty；本命令是另一条**显式授权**的入口，但顺序固定——先删备份，全部成功后才
/// 清镜像并 `app.exit(0)`。MUST NOT 只清镜像：残留备份会在下次启动时追问是否恢复已放弃的内容。
#[tauri::command(rename_all = "snake_case")]
pub fn app_discard_all_quit(
    app: tauri::AppHandle,
    dirty: tauri::State<'_, DirtyState>,
    vault: tauri::State<'_, VaultState>,
    generation: u64,
    dirty_paths: Vec<String>,
) -> Result<(), CommandError> {
    let (_gate, root) = vault.loaded(generation)?;
    if dirty_paths.is_empty() {
        // 没有待清理的备份（例如弹框打开后保存完成）：仍是用户显式确认的退出。
        dirty.set(false);
        app.exit(0);
    } else {
        discard_all_and_quit(
            &crate::recovery::backup_dir()?,
            &root,
            generation,
            &dirty_paths,
            &dirty,
            || app.exit(0),
        )?;
    }
    Ok(())
}

/// 前端诊断事件统一入口（change add-diagnostics-logging）：前端不自行写日志文件，
/// 关键事件（渲染失败、保存冲突、崩溃备份、config warning、慢回调采样、外部修改命中）
/// 全部经这一条命令交给 Rust 侧落盘。
///
/// 事件名是 [`crate::logging::LogEventName`] 枚举——事件集与字段白名单的唯一来源在
/// Rust（TS 联合类型由 ts-rs 导出给前端 import），前端不另立清单；枚举反序列化失败
/// 即白名单外事件名，被 invoke 层拒绝。字段白名单校验在 logging 侧，拒绝时返回
/// `log_event_rejected` 错误信封（调用方按 best-effort 处理，日志不打断业务）。
#[tauri::command(rename_all = "snake_case")]
pub fn log_event(
    event: crate::logging::LogEventName,
    fields: HashMap<String, String>,
) -> Result<(), CommandError> {
    crate::logging::log_frontend_event(event, fields)
}

// ---------------------------------------------------------------------------
// 外链打开（M144，change add-external-link-open）
// ---------------------------------------------------------------------------

/// 外链 scheme 白名单——**唯一来源**。只有这三类能交给系统默认应用；其余 scheme
/// 一律拒绝（`file:` / `javascript:` / 应用自定义协议…）：文档内容不该能指挥操作
/// 系统去打开任意东西。前端不复制这份清单，它只把编辑器里读到的 URL 原文递过来。
const EXTERNAL_URL_SCHEMES: [&str; 3] = ["http", "https", "mailto"];

/// 去 CommonMark 的尖括号包裹形式（`[a](<https://x>)`）与首尾空白。
fn target_text(raw: &str) -> &str {
    let text = raw.trim();
    text.strip_prefix('<')
        .and_then(|inner| inner.strip_suffix('>'))
        .unwrap_or(text)
        .trim()
}

/// 归一 URL 的 scheme：命中白名单返回规范小写写法（`HTTP://x` 与 `http://x` 同归一），
/// 其余情况（白名单外的 scheme、没有 scheme）一律返回 `other`——诊断日志只记分类，
/// 不记原文。
fn scheme_label(target: &str) -> &'static str {
    let Some((scheme, _)) = target.split_once(':') else {
        return "other";
    };
    EXTERNAL_URL_SCHEMES
        .iter()
        .copied()
        .find(|allowed| allowed.eq_ignore_ascii_case(scheme))
        .unwrap_or("other")
}

/// 能否交给系统打开：scheme 在白名单内，且目标里没有空白 / 控制字符。
/// 后者是「还原不可信」的护栏——目标里混进空白或控制字符说明我们对这条 URL 的
/// 还原不可靠，宁可拒绝也不要把半截字符串递给系统。返回 (scheme 标签, 目标)。
fn openable_external_url(raw: &str) -> Option<(&'static str, &str)> {
    let target = target_text(raw);
    let scheme = scheme_label(target);
    if scheme == "other" || target.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    Some((scheme, target))
}

/// 在系统默认应用打开外链（http / https / mailto）。
///
/// 为什么用插件而不是自己拼 `open` 命令：跨平台语义由插件持有（macOS 走 NSWorkspace
/// 等价路径），本仓不维护一套平台分支。为什么走 Rust 侧而不是前端 JS API：webview 对
/// opener 命令的 ACL 保持默认拒绝（capabilities 不加任何 `opener:*` 权限），唯一入口
/// 是这条 command——scheme 校验、诊断埋点、错误信封都只在一个地方，webview 里没有第二
/// 条能绕开校验去开 URL 的路径。
///
/// 校验落在 Rust：前端可能被文档内容影响（URL 来自 Markdown 正文），信任边界在这一侧。
/// 拒绝时返回 `open_url_rejected`（前端 toast 人话），失败时返回 `open_url_failed`。
#[tauri::command(rename_all = "snake_case")]
pub fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), CommandError> {
    use tauri_plugin_opener::OpenerExt;

    let Some((scheme, target)) = openable_external_url(&url) else {
        crate::logging::link_open(
            "blocked-scheme",
            "rejected",
            Some(scheme_label(target_text(&url))),
        );
        return Err(CommandError::new(
            "open_url_rejected",
            format!("打不开这类链接：{url}——只支持 http、https、mailto"),
        )
        .param("raw", url));
    };
    match app.opener().open_url(target, None::<&str>) {
        Ok(()) => {
            crate::logging::link_open("external", "opened", Some(scheme));
            Ok(())
        }
        Err(e) => {
            crate::logging::link_open("external", "failed", Some(scheme));
            Err(
                CommandError::new("open_url_failed", format!("打开链接失败：{e}"))
                    .param("reason", e.to_string()),
            )
        }
    }
}

/// 取一个 http / https 网页的标题（change add-url-paste-title-nov21）。
///
/// **线程语义**：`async fn` + `spawn_blocking`（先例 `vault_registry.rs` 的 `vault_list`）。
/// MUST NOT 写成 `#[command(async)]` + 同步 body：那条路径由宏走
/// `respond_async_serialized` → `async_runtime::spawn`，body 跑在 async 运行时的 worker 上，
/// 而 `reqwest::blocking` 的 client 会在 debug 构建里自建 shell runtime——在 worker 上 drop 它
/// 即 `Cannot drop a runtime in a context where blocking is not allowed`（真机 app.log 现场，
/// fix/url-title-blocking-nov21）。panic 打断的是这个 IPC 任务本身，invoke 永不 settle，标题
/// 不上屏；即使不 panic，5 秒的阻塞请求也会占住一个 worker。阻塞客户端因此只在
/// `spawn_blocking` 的线程上构造、使用、销毁。
///
/// 网络 / 超时 / 响应状态 / HTML 解析都在 `crate::url_title`；本命令只负责构造带 UA 与超时的
/// client，并把错误转成既有信封。
///
/// 网络 / 读取失败返回 `Err`，前端据此保留原始 URL；`Ok(None)` = 请求到达但**没有可用
/// 标题**（非 2xx、非精确 HTML media type、没有 `<title>`、空标题、超长标题、非 UTF-8）。
#[tauri::command(rename_all = "snake_case")]
pub async fn fetch_url_title(url: String) -> Result<Option<String>, CommandError> {
    tauri::async_runtime::spawn_blocking(move || {
        let client = reqwest::blocking::Client::builder()
            .timeout(crate::url_title::FETCH_TIMEOUT)
            .user_agent(format!("Lumir/{}", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| {
                CommandError::new(
                    "url_title_client_failed",
                    format!("初始化取标题请求失败：{e}"),
                )
            })?;
        crate::url_title::fetch_title(&client, &url)
            .map_err(|e| CommandError::new("url_title_failed", e))
    })
    .await
    .map_err(|e| {
        CommandError::new("url_title_failed", format!("取网页标题失败：{e}"))
            .param("reason", e.to_string())
    })?
}

// ---------------------------------------------------------------------------
// 相对路径链接（M145，change add-external-link-open 的形态矩阵补全）
// ---------------------------------------------------------------------------

/// 解析相对路径 md 链接 `[x](note.md)`：以 `from` 所在目录为基准（`./` `..` 归一，
/// 允许 `..` 只要不越出 vault 根），命中的 vault 相对路径经 link_graph 的文件全集
/// 判定——语义与 wikilink 的名称匹配不同源，见 `LinkGraph::resolve_relative`。
///
/// 返回 `None` = 解析不到（目标不存在 / 越出 vault 根 / 空路径）。**这不是错误**：
/// 前端只给「链接目标不存在」toast，MUST NOT 创建文件（一键创建是 wikilink 的显式
/// 动作，相对路径链接不继承它）。`#fragment` 部分按 M145 口径忽略。
#[tauri::command(rename_all = "snake_case")]
pub fn link_resolve_note(
    state: tauri::State<'_, VaultState>,
    from: String,
    target: String,
) -> Result<Option<String>, CommandError> {
    let inner = state.inner.lock().expect("vault state poisoned");
    if inner.vault.is_none() {
        return Err(CommandError::new(
            "vault_not_open",
            "尚未打开 vault，请先选择目录",
        ));
    }
    Ok(inner.graph.resolve_relative(&from, &target))
}

/// 在系统默认应用打开 vault 内的非 md 文件 `[x](./doc.pdf)` / 目录 `[x](docs/)`。
///
/// 与 `open_external_url` 同一分层与同一条最小权限路径（opener 插件的 IPC 对 webview
/// 保持默认拒绝，唯一入口是本仓 command）。区别在信任边界：外链校验的是 scheme，
/// 这里校验的是**目标必须落在 vault 内**——路径归一后交给 `fs_io::resolve_in_vault`
/// （拒绝绝对路径 / `..` / 符号链接逃逸，且目标必须存在），前缀校验与读取链路同源。
/// 越界 → `link_path_rejected`，不存在 / 不可访问 → 透传 fs 侧的人话错误。
#[tauri::command(rename_all = "snake_case")]
pub fn link_open_path(
    app: tauri::AppHandle,
    state: tauri::State<'_, VaultState>,
    from: String,
    target: String,
) -> Result<(), CommandError> {
    use tauri_plugin_opener::OpenerExt;

    let root = state.root()?;
    let Some(rel) = link_graph::relative_vault_path(&from, &target) else {
        crate::logging::link_open("asset", "rejected", None);
        return Err(CommandError::new(
            "link_path_rejected",
            format!("打不开这个目标：{target}——它不在 vault 内"),
        )
        .param("target", target));
    };
    let abs = match fs_io::resolve_in_vault(&root, &rel) {
        Ok(abs) => abs,
        Err(e) => {
            crate::logging::link_open("asset", "rejected", None);
            return Err(e);
        }
    };
    let Some(abs) = abs.to_str() else {
        crate::logging::link_open("asset", "rejected", None);
        return Err(CommandError::new(
            "link_path_rejected",
            format!("打不开这个目标：{rel}——路径含非 UTF-8 字符"),
        )
        .param("target", rel));
    };
    match app.opener().open_path(abs, None::<&str>) {
        Ok(()) => {
            crate::logging::link_open("asset", "opened", None);
            Ok(())
        }
        Err(e) => {
            crate::logging::link_open("asset", "failed", None);
            Err(
                CommandError::new("link_path_failed", format!("打开文件失败：{e}"))
                    .param("reason", e.to_string()),
            )
        }
    }
}

// ---------------------------------------------------------------------------
// 崩溃备份（M127，change save-hardening）
// ---------------------------------------------------------------------------

/// 写本装载的工作备份（change preserve-vault-handoff-dec25：按装载代次归属，见 recovery 模块）。
/// `base_revision` = 备份时编辑器已知的磁盘 revision，恢复后的保存按 CAS 对账。
/// `restored_token` 指名一条已被用户恢复的旧记录：本次写入成功即接手，该记录退出。
/// 写失败返回人话错误，前端只当 warning（不打断编辑）。
#[tauri::command(rename_all = "snake_case")]
pub fn recovery_backup(
    state: tauri::State<'_, VaultState>,
    generation: u64,
    path: &str,
    content: &str,
    base_revision: &str,
    restored_token: Option<String>,
) -> Result<(), CommandError> {
    let (_gate, root) = state.loaded(generation)?;
    crate::recovery::backup_owned(
        &root,
        path,
        content,
        base_revision,
        generation,
        restored_token.as_deref(),
    )?;
    // 诊断埋点：备份写入成功（recovery 的既有事件点）。
    crate::logging::recovery_written(path);
    Ok(())
}

/// 按 token 读一条待处理记录：正文与基准来自同一次读取；记录已不在返回 null（不是错误）。
/// `base_revision` 为 null = 基准未知，恢复侧按必定冲突处理。
#[tauri::command(rename_all = "snake_case")]
pub fn recovery_load(
    state: tauri::State<'_, VaultState>,
    generation: u64,
    path: &str,
    token: &str,
) -> Result<Option<crate::recovery::BackupEntry>, CommandError> {
    let (_gate, root) = state.loaded(generation)?;
    let entry = crate::recovery::load_pending(&root, path, token)?;
    if entry.is_some() {
        // 诊断埋点：读到备份 = 用户选择了「恢复内容」（恢复链路在 Rust 侧唯一的可观测点；
        // 随后的编辑器装载在前端，Rust 不可见）。
        crate::logging::recovery_restored(path);
    }
    Ok(entry)
}

/// 丢弃记录；幂等。无 token 只清本装载的工作备份；有 token 只清那条精确记录。
#[tauri::command(rename_all = "snake_case")]
pub fn recovery_discard(
    state: tauri::State<'_, VaultState>,
    generation: u64,
    path: &str,
    token: Option<String>,
) -> Result<(), CommandError> {
    let (_gate, root) = state.loaded(generation)?;
    crate::recovery::discard_owned(&root, path, generation, token.as_deref())
}

/// 当前 vault 中不属于本装载的待处理记录（路径 + token）：前端据此给恢复提示。
#[tauri::command(rename_all = "snake_case")]
pub fn recovery_list(
    state: tauri::State<'_, VaultState>,
    generation: u64,
) -> Result<Vec<crate::recovery::RecoveryRef>, CommandError> {
    let (_gate, root) = state.loaded(generation)?;
    crate::recovery::list_pending(&root, generation)
}

// ---------------------------------------------------------------------------
// link graph / wikilink（add-wikilink）
// ---------------------------------------------------------------------------

/// 解析单条 wikilink（装饰三态与跳转共用）。`from` = 链接所在文件的 vault 相对路径，
/// `link` = 链接原文（含 `[[`/`]]`，embed 含 `!` 前缀）。语义唯一实现见 link_graph。
#[tauri::command]
pub fn link_graph_resolve(
    state: tauri::State<'_, VaultState>,
    from: &str,
    link: &str,
) -> Result<LinkResolveResult, CommandError> {
    let inner = state.inner.lock().expect("vault state poisoned");
    if inner.vault.is_none() {
        return Err(CommandError::new(
            "vault_not_open",
            "尚未打开 vault，请先选择目录",
        ));
    }
    inner.graph.resolve_link(from, link)
}

/// 未创建链接一键创建（spec §4.4，裁决点 I）：当前文件所在目录建空文件。
/// （from 在 vault 根时建于根；target 含 `/` 时按 vault 根相对并补中间目录）。
/// MUST NOT 覆盖或改写任何既有文件（ADR 0003 §3 铁律）：目标已存在 = 索引过期，
/// 报 `wikilink_target_exists`，前端重新解析。
///
/// **索引外同名探测**（change fix-wikilink-unindexed-duplicate-nov22）：链接解析只看索引，
/// 而索引按可见性规则建——惰性目录里的同名笔记不在索引里，直接按确定性路径创建会造出
/// 重复文件（fs-io spec 此前的已知边界）。本命令因此分三段：
///
/// 1. 短持锁：取 root / 规则表 / 代际，并跑 `create_target`（词法、路径、unsupported 与
///    「当前索引已可解析」的校验都留在 resolver 的唯一实现里，不复制语义）；
/// 2. 无锁有界扫描（[`fs_io::scan_vault_for_wikilink_target`]）+ 临时 [`LinkGraph`] 复用
///    `resolve_link`：resolved / ambiguous 都算冲突；**完整扫描且零候选**才放行；
/// 3. 重新短持锁核对 root + generation，再走原有 [`LinkGraph::create_note`]（索引重查与
///    底层 `O_EXCL` 不变）。
///
/// 扫描期间不持锁是要点：同步的 `link_graph_resolve` 也在这把锁上，持锁扫描会把等待转嫁给
/// IPC 主线程。错误码复用 `wikilink_target_exists` / `wikilink_create_failed`，前端零改动。
///
/// **剩余边界**（不做绝对承诺）：外部进程在「探测结束 → 创建」之间往别的目录放同名文件，
/// 本命令防不住（跨进程竞态）；它只保证自身不再制造重复。超限 / 读不到一律拒绝——「无法
/// 证明不存在」不等于「不存在」。
#[tauri::command]
pub async fn wikilink_create(
    state: tauri::State<'_, VaultState>,
    from: String,
    link: String,
) -> Result<CreateNoteResult, CommandError> {
    create_note_guarded(&state, from, link).await
}

/// 一键创建的两阶段实现（[`wikilink_create`] 只做委托）。
pub(crate) async fn create_note_guarded(
    state: &VaultState,
    from: String,
    link: String,
) -> Result<CreateNoteResult, CommandError> {
    create_note_guarded_with_budget(state, from, link, fs_io::ProbeBudget::default()).await
}

/// 预算显式传入：生产走 [`fs_io::ProbeBudget::default`]，测试用极小预算覆盖 fail-closed
/// （不为了测试真的造两万个目录项）。
async fn create_note_guarded_with_budget(
    state: &VaultState,
    from: String,
    link: String,
    budget: fs_io::ProbeBudget,
) -> Result<CreateNoteResult, CommandError> {
    let (root, policy, generation) = {
        let inner = state.inner.lock().expect("vault state poisoned");
        let vault = inner
            .vault
            .as_ref()
            .ok_or_else(|| CommandError::new("vault_not_open", "尚未打开 vault，请先选择目录"))?;
        inner.graph.create_target(&from, &link)?;
        (vault.root.clone(), vault.policy.clone(), inner.generation)
    };

    let probe_root = root.clone();
    let probe_from = from.clone();
    let probe_link = link.clone();
    tauri::async_runtime::spawn_blocking(move || {
        probe_unindexed_duplicate(&probe_root, &policy, &probe_from, &probe_link, budget)
    })
    .await
    .map_err(|e| {
        CommandError::new(
            "wikilink_create_failed",
            format!("同名探测任务异常结束：{e}"),
        )
    })??;

    finish_create_in_same_generation(state, &root, generation, &from, &link)
}

/// 索引外同名探测（`spawn_blocking` 线程内执行，不持 `VaultState` 锁）：有界扫描 →
/// 临时 [`LinkGraph`] → 复用 `resolve_link`。
///
/// 冲突（resolved / ambiguous）优先于「扫描不完整」：已经看到的候选是既成事实，即使扫描
/// 后来超限也照报；只有「完整扫描且零候选」才返回 Ok。超限 / 读不到按「无法证明不存在」
/// 拒绝（fail-closed）。临时图用完即弃，MUST NOT 合并进常驻索引——惰性候选是否进索引是
/// 可见性规则的事，与本探测无关。
fn probe_unindexed_duplicate(
    root: &Path,
    policy: &fs_io::IgnorePolicy,
    from: &str,
    link: &str,
    budget: fs_io::ProbeBudget,
) -> Result<(), CommandError> {
    let scan = fs_io::scan_vault_for_wikilink_target(root, policy, budget);
    let mut graph = LinkGraph::new();
    for path in &scan.files {
        // 不读正文：标题锚点只影响 anchor 状态，不影响 resolved / ambiguous 判定。
        graph.upsert(path, None);
    }
    let res = graph.resolve_link(from, link)?;
    match res.status {
        link_graph::LinkStatus::Resolved | link_graph::LinkStatus::Ambiguous => {
            let hit = if res.status == link_graph::LinkStatus::Ambiguous {
                res.candidates.join("、")
            } else {
                res.path.clone().unwrap_or_default()
            };
            return Err(CommandError::new(
                "wikilink_target_exists",
                format!("索引外已存在同名目标：{hit}（索引可能已过期），已拒绝创建以免重复"),
            ));
        }
        // Unsupported 到不了这里（`create_target` 已拒绝 block_ref）；Unresolved 即零候选。
        _ => {}
    }
    if !scan.complete {
        return Err(CommandError::new(
            "wikilink_create_failed",
            format!(
                "无法在有限范围内完成同名探测（{}），未创建文件",
                scan.incomplete_reason.unwrap_or_else(|| "未知原因".into())
            ),
        ));
    }
    Ok(())
}

/// 探测之后的提交段：同一把锁内核对 vault 仍是探测时那一个（root + generation），
/// 相符才走原有 [`LinkGraph::create_note`]（它自己重查索引，底层 `O_EXCL` 创建不变）。
///
/// 代际不一致 = 探测结果属于旧 vault，MUST 整包丢弃——不许把「旧 vault 里没有同名文件」
/// 当成「新 vault 里也没有」（`apply_fs_changes` 的同一条先例）。
fn finish_create_in_same_generation(
    state: &VaultState,
    root: &Path,
    generation: u64,
    from: &str,
    link: &str,
) -> Result<CreateNoteResult, CommandError> {
    let mut inner = state.inner.lock().expect("vault state poisoned");
    let same_vault = inner
        .vault
        .as_ref()
        .is_some_and(|vault| vault.root.as_path() == root && inner.generation == generation);
    if !same_vault {
        return Err(CommandError::new(
            "wikilink_create_failed",
            "探测期间 vault 已切换，未创建文件",
        ));
    }
    let created = inner.graph.create_note(root, from, link)?;
    Ok(CreateNoteResult { created })
}

/// 通用文件创建（editable-non-md-files §3.8）：按**显式 vault 相对路径**建空文件，
/// 保留调用方给的扩展名（`note.txt` 的恢复副本是 `note-恢复.txt`，无扩展名文件同样无
/// 扩展名）。与 [`wikilink_create`] 的差别是这里不经 wikilink 解析、也不强拼 `.md`——
/// 「另存为新文件」对非 md 文本要恢复成同类型文件，走 `create_note` 会得到 `.md`。
/// 写纪律（O_EXCL 不覆盖、补中间目录、vault 内路径校验）与 create_note 共用同一实现
///（`LinkGraph::create_file`）。返回创建后的 vault 相对路径。
#[tauri::command(rename_all = "snake_case")]
pub fn create_file(
    state: tauri::State<'_, VaultState>,
    path: &str,
) -> Result<String, CommandError> {
    let mut inner = state.inner.lock().expect("vault state poisoned");
    let root = inner
        .vault
        .as_ref()
        .map(|vault| vault.root.clone())
        .ok_or_else(|| CommandError::new("vault_not_open", "尚未打开 vault，请先选择目录"))?;
    inner.graph.create_file(&root, path)
}

// ---------------------------------------------------------------------------
// 文件级操作（M244，change file-tree-context-menu §3.1-§3.6）
//
// 五条命令全部只作用于 vault 内路径，安全边界与读取链路同源（`fs_io::resolve_in_vault`
// 或其新建变体 `resolve_new_in_vault`）。写纪律与 [`create_file`] 同族：撞名不覆盖、
// 失败不留半状态。命令层只做「取 vault 根 + 委托 fs_io」——路径判定与 IO 都在 fs_io 里
// （本模块不重复一套校验，REVIEW.md 「同一语义两处真源」条）。
// ---------------------------------------------------------------------------

/// 删除 = **移到系统废纸篓**（裁决点 2）：删除必须可恢复，MUST NOT 提供永久删除入口。
/// 目录连子孙整棵入篓；失败返回 `fs_trash_failed` 且提示明示「未删除任何内容」。
/// `hidden` 档命中的路径被拒（`fs_name_invalid`，判定在 `fs_io::trash_entry` 里）。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_trash_entry(
    state: tauri::State<'_, VaultState>,
    rel: String,
) -> Result<(), CommandError> {
    let (root, policy) = state.root_and_policy()?;
    fs_io::trash_entry(&root, &policy, &rel)
}

/// 同目录改末段名（裁决点 3 的落地：树内联编辑提交后调它）。目标已存在返回
/// `fs_already_exists`，MUST NOT 覆盖。返回改名后的 vault 相对路径——前端据此做
/// 打开中 session 的路径 remap（裁决点 5）。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_rename_entry(
    state: tauri::State<'_, VaultState>,
    rel: String,
    new_name: String,
) -> Result<String, CommandError> {
    let (root, policy) = state.root_and_policy()?;
    fs_io::rename_entry(&root, &policy, &rel, &new_name)
}

/// 跨目录移动（M530，文件树拖拽移入目录的后端）：委托 `fs_io::fs_move_entry`——两端
/// 都在 vault 内约束里，撞名 MUST NOT 覆盖，目标父目录必须已存在，跨卷如实报错。
/// 改名是它的同目录特例（rename 是移动的一种），session 路径 remap 与改名同一装配口径。
/// 目录移入自身/后代经 `fs_move_into_self` 显式拒绝（fs_io 层的前置判定）。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_move_entry(
    state: tauri::State<'_, VaultState>,
    from_rel: String,
    to_rel: String,
) -> Result<String, CommandError> {
    let (root, policy) = state.root_and_policy()?;
    fs_io::fs_move_entry(&root, &policy, &from_rel, &to_rel)
}

/// 在目录下新建空文件（§3.5）。`create_new` 原子语义：撞名即 `fs_already_exists`，
/// 不覆盖。自动打开由前端在**成功路径**上做（不等 watcher 回响，design §3.5）。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_create_file(
    state: tauri::State<'_, VaultState>,
    parent_rel: String,
    name: String,
) -> Result<String, CommandError> {
    let (root, policy) = state.root_and_policy()?;
    fs_io::create_file_entry(&root, &policy, &parent_rel, &name)
}

/// 在目录下新建子目录（§3.6）：与 [`fs_create_file`] 同构，新建目录不自动展开父目录。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_create_dir(
    state: tauri::State<'_, VaultState>,
    parent_rel: String,
    name: String,
) -> Result<String, CommandError> {
    let (root, policy) = state.root_and_policy()?;
    fs_io::create_dir_entry(&root, &policy, &parent_rel, &name)
}

/// 在系统文件管理器里定位并选中该条目（§3.4；macOS = Finder）。与 [`link_open_path`]
/// 同一条最小权限路径：opener 插件对 webview 保持默认拒绝，唯一入口是本 command。
/// 命令名用跨平台语义 `reveal`（他日的 Linux/Windows 语义由插件持有），前端菜单文案
/// 按 macOS 写「在 Finder 中显示」。本命令**不产生任何文件系统变更**。
#[tauri::command(rename_all = "snake_case")]
pub fn fs_reveal_in_finder(
    app: tauri::AppHandle,
    state: tauri::State<'_, VaultState>,
    rel: String,
) -> Result<(), CommandError> {
    use tauri_plugin_opener::OpenerExt;

    let root = state.root()?;
    let abs = fs_io::resolve_in_vault(&root, &rel)?;
    let Some(abs) = abs.to_str() else {
        return Err(CommandError::new(
            "fs_reveal_failed",
            format!("无法定位 {rel}——路径含非 UTF-8 字符"),
        )
        .param("rel", rel));
    };
    app.opener().reveal_item_in_dir(abs).map_err(|e| {
        CommandError::new(
            "fs_reveal_failed",
            format!("无法在 Finder 中显示 {rel}：{e}"),
        )
        .param("rel", rel)
    })
}

/// 运行终态回执（change add-cron-runtime-daemon §3.3）：前端接线层在 `cron:run_finished`
/// 到达后调用一次。终态的唯一来源是这里——Rust 不据事件流或字符串猜成功与否
/// （REVIEW.md「同一语义两处真源」条）。
#[tauri::command(rename_all = "snake_case")]
pub fn cron_run_result(
    app: tauri::AppHandle,
    run_id: String,
    ok: bool,
    session_id: Option<String>,
    error: Option<String>,
) -> Result<(), CommandError> {
    crate::cron_run_result(&app, &run_id, ok, session_id, error);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub fn cron_bridge_ready(app: tauri::AppHandle) -> Result<(), CommandError> {
    crate::cron_bridge_ready(&app);
    Ok(())
}

/// 前端列表只读查询（change add-cron-task-visibility-dec20）：合并配置与 `cron-state.json`，
/// 返回列表行、今天两个计数与是否有任务。与 `cron_task_list` 复用同一查询（design §1）。
///
/// 跨 vault 的可见面读数（change add-cron-cross-vault-run-dec21 D6 / tasks 5.2）在这里补：目标
/// vault 不是用户当前打开的 vault 时给显示名（vault 目录名，MUST NOT 是绝对路径）；目标 vault
/// 从未登记时给「未登记」标记；目标 vault 是 `ask` 档时给「后台运行写不进文件」的标记。判定是
/// `cron::vault_badge` 纯函数，来源是注册表的**只读**查找与目标 vault 的策略文件——本命令不写
/// 注册表、不写 `cron-state.json`。
#[tauri::command(rename_all = "snake_case")]
pub fn cron_list(app: tauri::AppHandle) -> Result<serde_json::Value, CommandError> {
    let dir = crate::config::config_dir()?;
    let config_path = dir.join("config.json");
    let state_path = crate::cron::state_path(&dir);
    let (summaries, state) = crate::cron::cron_snapshot(&config_path, &state_path);
    let counts = crate::cron::counts(&state, &crate::cron::LocalNow::now().date);
    let current = app
        .state::<VaultState>()
        .root_and_policy()
        .ok()
        .map(|(root, _policy)| std::fs::canonicalize(&root).unwrap_or(root))
        .and_then(|root| root.to_str().map(str::to_string));
    Ok(serde_json::json!({
        "has_tasks": !summaries.is_empty(),
        "failed_count": counts.failed,
        "pending_count": counts.pending,
        "runs_max": crate::cron::RUNS_MAX,
        "tasks": summaries
            .iter()
            .map(|summary| {
                let mut value = summary.to_json();
                let badge = vault_badge_of(&summary.vault, current.as_deref(), summary.delivery);
                value["vault_name"] = serde_json::json!(badge.name);
                value["vault_unregistered"] = serde_json::json!(badge.unregistered);
                value["vault_ask_tier"] = serde_json::json!(badge.ask_tier);
                value
            })
            .collect::<Vec<_>>(),
    }))
}

/// 一条任务的目标 vault 可见面读数（[`crate::cron::vault_badge`] 的接线层）：注册表只读查找
/// + 目标 vault 策略档位。读不到注册表按未登记处理（fail-closed），读不到策略文件按非 `ask`。
///
/// `ask` 档提示只对**无人值守运行**（`silent-run` / `run-then-notify`）生效：`vault_patch` /
/// `vault_create` / `vault_move` 在 `ask` 档也免审照常执行，需要确认的操作（`vault_delete`、命中
/// review 规则的 `cli_run`）才按拒绝回送。`notify-then-run` 是点击发起的交互运行、用户在场，
/// 批准照常生效，不提示。
fn vault_badge_of(
    target: &str,
    current: Option<&str>,
    delivery: crate::config::DeliveryPolicy,
) -> crate::cron::VaultBadge {
    let root = std::fs::canonicalize(target).unwrap_or_else(|_| std::path::PathBuf::from(target));
    let registered = crate::vault_registry::find_registered(&root)
        .ok()
        .flatten()
        .map(|entry| crate::cron::TargetVault {
            id: entry.id,
            name: crate::vault_registry::display_name(&entry.path),
        });
    let ask_tier = crate::cron::unattended_ask_hint(
        delivery,
        crate::policy::Policy::load(&root)
            .map(|policy| policy.tier().as_str() == "ask")
            .unwrap_or(false),
    );
    let target = root.to_str().unwrap_or(target);
    crate::cron::vault_badge(target, current, registered.as_ref(), ask_tier)
}

/// 暂停 / 恢复（change add-cron-task-visibility-dec20）：与 `cron_task_pause` 共用同一个写入
/// 实现（design §2），语义逐字相同。
#[tauri::command(rename_all = "snake_case")]
pub fn cron_pause(
    app: tauri::AppHandle,
    id: String,
    paused: bool,
) -> Result<serde_json::Value, CommandError> {
    let port = crate::CronToolPort::new(app);
    let outcome = port
        .pause(&id, paused)
        .map_err(|error| CommandError::new(&error.code, error.message))?;
    Ok(serde_json::json!({
        "id": outcome.id,
        "paused": outcome.paused,
        "effect": outcome.effect.as_str(),
        "skip_today": outcome.skip_today,
    }))
}

/// 「立即运行」/「再试一次」（change add-cron-task-visibility-dec20）：工作项交给守护线程，
/// 线程内查在途互斥。`retry` = 这次运行由失败详情里的「再试一次」发起（时间线行据此标
/// 「重试成功」）；其余语义与「立即运行」逐字相同。
#[tauri::command(rename_all = "snake_case")]
pub fn cron_run_now(
    app: tauri::AppHandle,
    id: String,
    retry: Option<bool>,
) -> Result<(), CommandError> {
    app.state::<crate::CronRuntime>()
        .run_now(id, retry.unwrap_or(false));
    Ok(())
}

/// 「现在运行」（change add-cron-task-visibility-dec20 v2）：待处理提醒的主动作——语义等同
/// 点击那条到点通知（唤起窗口、必要时打开目标 vault、在交互会话槽位发起运行；同日已跑过则
/// 只打开已有会话）。
#[tauri::command(rename_all = "snake_case")]
pub fn cron_run_notified(app: tauri::AppHandle, id: String) -> Result<(), CommandError> {
    app.state::<crate::CronRuntime>().run_notified(id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// 临时配置文件（写回类单测用）：文件名带进程号 + 序号 + 随机段，`create_new` 独占新建，
    /// Drop 时删除。不用 `fs::write`：pid 回收后 crash 残留的同名文件会被静默覆盖 / 复用。
    /// 与 `config.rs` 测试模块里的同名辅助同形——两个模块各持一份是刻意的：测试辅助不进
    /// 生产代码的公共面（`pub(crate)` 会把测试脚手架漏进库的表层 API）。
    struct TempFile(std::path::PathBuf);
    static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

    impl TempFile {
        fn new(content: &str) -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let path = base.join(format!(
                    "lumir-commands-test-{}-{}-{:016x}.json",
                    std::process::id(),
                    SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
                    rand::random::<u64>(),
                ));
                let mut file = match std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&path)
                {
                    Ok(file) => file,
                    Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(err) => panic!("create temp config {}: {err}", path.display()),
                };
                file.write_all(content.as_bytes())
                    .expect("write temp config");
                return Self(path);
            }
            panic!("create temp config: 16 次随机文件名全部撞名");
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    /// 临时目录（恢复目录 / vault 根的替身）：随机名、`create_dir_all` 独占，Drop 时整棵删除。
    /// 备份路径含 SHA-256 目录名，沿用 `TempFile` 的随机命名口径避免并行测试互撞。
    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new() -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let path = base.join(format!(
                    "lumir-commands-dir-{}-{}-{:016x}",
                    std::process::id(),
                    SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
                    rand::random::<u64>(),
                ));
                match std::fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(err) => panic!("create temp dir {}: {err}", path.display()),
                }
            }
            panic!("create temp dir: 16 次随机目录名全部撞名");
        }

        fn path(&self) -> &std::path::Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn dirty_state_mirrors_latest_report() {
        let state = DirtyState::default();
        assert!(!state.is_dirty());
        state.set(true);
        assert!(state.is_dirty());
        state.set(false);
        assert!(!state.is_dirty());
    }

    /// 受控退出的守卫（change add-quit-save-all-dialog-nov27）：镜像仍 dirty 时必须拒绝，
    /// 且拒绝码是稳定标识（前端据此留在弹框内）；镜像清干净后才放行。前端传不了别的命令
    /// 字符串来绕过——`app_quit` 自己调这份判据。
    #[test]
    fn quit_allowed_blocks_dirty_and_passes_clean() {
        let state = DirtyState::default();
        state.set(true);
        let err = quit_allowed(&state).expect_err("dirty 镜像必须拒绝退出");
        assert_eq!(err.code, "quit_blocked_dirty");
        state.set(false);
        assert!(quit_allowed(&state).is_ok(), "清干净后应放行");
    }

    /// 显式 discard 的顺序不变量（change quit-discard-all-dec06）：全部备份删除成功之后才清
    /// dirty 镜像并退出；普通 `app_quit` 的守卫不受影响（`quit_guarded_*` / `quit_allowed`）。
    #[test]
    fn discard_all_and_quit_clears_mirror_only_after_all_deletions() {
        let base = TempDir::new();
        let root = TempDir::new();
        crate::recovery::backup_owned_in(
            base.path(),
            root.path(),
            "a.md",
            "# A 改",
            "rev-a",
            7,
            None,
        )
        .expect("写 a.md 备份");
        crate::recovery::backup_owned_in(
            base.path(),
            root.path(),
            "dir/b.md",
            "# B 改",
            "rev-b",
            7,
            None,
        )
        .expect("写 b.md 备份");
        let a = crate::recovery::entry_path(base.path(), root.path(), "a.md").unwrap();
        let b = crate::recovery::entry_path(base.path(), root.path(), "dir/b.md").unwrap();
        assert!(a.exists() && b.exists(), "前提：两份备份都在");

        let dirty = DirtyState::default();
        dirty.set(true);
        let mut exited = 0;
        discard_all_and_quit(
            base.path(),
            root.path(),
            7,
            &["a.md".to_string(), "dir/b.md".to_string()],
            &dirty,
            || exited += 1,
        )
        .expect("全部删除成功");

        assert!(!a.exists() && !b.exists(), "两份备份都必须删除");
        assert!(!dirty.is_dirty(), "全部清理成功后才允许清 dirty 镜像");
        assert_eq!(exited, 1, "清理闭环后恰好执行一次退出");
    }

    /// 任一删除失败：立即返回错误、**不清镜像、不退出**（前端据此保持 dirty 并恢复备份保护）。
    /// 现场用「备份路径被一个目录占住」制造真实的 `remove_file` 失败（非路径校验失败）。
    #[test]
    fn discard_all_and_quit_keeps_mirror_and_does_not_exit_when_a_deletion_fails() {
        let base = TempDir::new();
        let root = TempDir::new();
        let entry = crate::recovery::entry_path(base.path(), root.path(), "a.md").unwrap();
        std::fs::create_dir_all(entry.parent().unwrap()).unwrap();
        std::fs::create_dir(&entry).unwrap();

        let dirty = DirtyState::default();
        dirty.set(true);
        let mut exited = 0;
        let err = discard_all_and_quit(
            base.path(),
            root.path(),
            7,
            &["a.md".to_string()],
            &dirty,
            || exited += 1,
        )
        .expect_err("删除失败必须返回错误");
        assert_eq!(err.code, "recovery_discard_failed");
        assert!(dirty.is_dirty(), "删除失败时 MUST NOT 清 dirty 镜像");
        assert_eq!(exited, 0, "删除失败时 MUST NOT 执行退出");
    }

    /// 路径仍经 recovery 的既有越界校验：非法路径在删除前被拒绝，镜像保持 dirty、不退出。
    #[test]
    fn discard_all_and_quit_rejects_paths_outside_the_vault() {
        let base = TempDir::new();
        let root = TempDir::new();
        let dirty = DirtyState::default();
        dirty.set(true);
        let mut exited = 0;
        let err = discard_all_and_quit(
            base.path(),
            root.path(),
            7,
            &["../escape.md".to_string()],
            &dirty,
            || exited += 1,
        )
        .expect_err("越界路径必须拒绝");
        assert_eq!(err.code, "recovery_invalid_path");
        assert!(dirty.is_dirty(), "参数非法不得清 dirty 镜像");
        assert_eq!(exited, 0, "参数非法不得退出");
    }

    /// 普通 `app_quit` 的执行体：守卫接在退出动作之前，镜像干净才恰好退出一次。
    /// 删掉 `quit_allowed(...)?` 或把 exit 移到守卫前，本用例立刻变红。
    #[test]
    fn quit_guarded_refuses_dirty_and_exits_once_when_clean() {
        let dirty = DirtyState::default();
        dirty.set(true);
        let mut exited = 0;
        let err = run_quit_guarded(&dirty, || exited += 1).expect_err("dirty 必须拒绝");
        assert_eq!(err.code, "quit_blocked_dirty");
        assert_eq!(exited, 0, "守卫拒绝时 MUST NOT 执行退出");

        dirty.set(false);
        run_quit_guarded(&dirty, || exited += 1).expect("clean 应放行");
        assert_eq!(exited, 1, "clean 时恰好执行一次退出");
    }

    /// 外链 scheme 白名单（M144）：白名单内的 scheme 大小写不敏感归一到规范写法，
    /// 其余（含没有 scheme、相对路径、应用自定义协议）一律归 `other`。
    #[test]
    fn external_url_scheme_whitelist() {
        assert_eq!(scheme_label("https://example.invalid/x"), "https");
        assert_eq!(scheme_label("HTTPS://example.invalid/x"), "https");
        assert_eq!(scheme_label("http://example.invalid"), "http");
        assert_eq!(scheme_label("mailto:a@b.invalid"), "mailto");
        assert_eq!(scheme_label("MaIlTo:a@b.invalid"), "mailto");

        assert_eq!(scheme_label("javascript:alert(1)"), "other");
        assert_eq!(scheme_label("file:///etc/hosts"), "other");
        assert_eq!(scheme_label("obsidian://open?vault=x"), "other");
        assert_eq!(scheme_label("note.md"), "other");
        assert_eq!(scheme_label("/abs/path.md"), "other");
        assert_eq!(scheme_label("#heading"), "other");
        assert_eq!(scheme_label(""), "other");
    }

    /// 尖括号包裹形式与首尾空白：`[a](<https://x>)` 是 CommonMark 的写法，取出的是
    /// 里面的目标；只有成对时才剥（落单的 `<` 是目标内容的一部分）。
    #[test]
    fn external_url_target_text_strips_angle_wrapper() {
        assert_eq!(
            target_text("  https://x.invalid/y  "),
            "https://x.invalid/y"
        );
        assert_eq!(target_text("<https://x.invalid/y>"), "https://x.invalid/y");
        assert_eq!(target_text(" <mailto:a@b.invalid> "), "mailto:a@b.invalid");
        assert_eq!(target_text("<https://x.invalid"), "<https://x.invalid");
        assert_eq!(target_text("https://x.invalid>"), "https://x.invalid>");
    }

    /// 白名单内的 scheme 也可能因目标不可信被拒：解析出的目标含空白或控制字符时
    /// 不打开（还原不出用户真正想开的东西，宁可拒绝）。
    #[test]
    fn external_url_openable_requires_scheme_and_clean_target() {
        assert_eq!(
            openable_external_url("https://x.invalid/a"),
            Some(("https", "https://x.invalid/a"))
        );
        assert_eq!(
            openable_external_url("  <mailto:a@b.invalid> "),
            Some(("mailto", "mailto:a@b.invalid"))
        );
        assert_eq!(
            openable_external_url("https://x.invalid/a%20b"),
            Some(("https", "https://x.invalid/a%20b"))
        );

        assert_eq!(openable_external_url("https://x.invalid/a b"), None);
        assert_eq!(openable_external_url("https://x.invalid/a\nb"), None);
        assert_eq!(openable_external_url("https://x.invalid/\u{7}"), None);
        assert_eq!(openable_external_url("javascript:alert(1)"), None);
        assert_eq!(openable_external_url("note.md"), None);
    }

    #[test]
    fn merge_last_vault_sets_fields_and_preserves_unknown() {
        let mut value = serde_json::json!({"version": 1, "future_field": true});
        merge_last_vault(&mut value, Path::new("/tmp/vault"));
        assert_eq!(value["version"], serde_json::json!(config::SCHEMA_VERSION));
        assert_eq!(value["last_vault"], serde_json::json!("/tmp/vault"));
        assert_eq!(value["future_field"], serde_json::json!(true));
    }

    #[test]
    fn merge_last_vault_writes_version_when_missing_or_older() {
        let mut missing = serde_json::json!({});
        merge_last_vault(&mut missing, Path::new("/tmp/vault"));
        assert_eq!(
            missing["version"],
            serde_json::json!(config::SCHEMA_VERSION)
        );

        let mut older = serde_json::json!({"version": 0});
        merge_last_vault(&mut older, Path::new("/tmp/vault"));
        assert_eq!(older["version"], serde_json::json!(config::SCHEMA_VERSION));
    }

    #[test]
    fn merge_last_vault_preserves_newer_version() {
        let mut value = serde_json::json!({"version": 99});
        merge_last_vault(&mut value, Path::new("/tmp/vault"));
        // 高版本配置由更新版本应用写入，不把 version 降回当前值
        assert_eq!(value["version"], serde_json::json!(99));
        assert_eq!(value["last_vault"], serde_json::json!("/tmp/vault"));
    }

    /// M228（content-width-drag，D3 通用键值合并写）：写 `ui.content_width` 只动这一个键，
    /// 其余字段（`last_vault`、`editor` 表、`keys` 表、未知字段、ui 内其它键）逐键保留。
    #[test]
    fn merge_config_value_sets_key_and_preserves_everything_else() {
        let mut value = serde_json::json!({
            "version": 1,
            "last_vault": "/tmp/vault",
            "editor": {"mode": "code", "font_size": 18},
            "ui": {"theme": "dark"},
            "keys": {"view.toggle-wrap": "ctrl+w"},
            "future_field": {"nested": [1, 2]},
        });
        merge_config_value(&mut value, "ui", "content_width", &serde_json::json!(760));
        assert_eq!(value["ui"]["content_width"], serde_json::json!(760));
        assert_eq!(
            value["ui"]["theme"],
            serde_json::json!("dark"),
            "ui 内其它键保留"
        );
        assert_eq!(value["last_vault"], serde_json::json!("/tmp/vault"));
        assert_eq!(
            value["editor"],
            serde_json::json!({"mode": "code", "font_size": 18}),
            "其它表逐键保留"
        );
        assert_eq!(
            value["keys"],
            serde_json::json!({"view.toggle-wrap": "ctrl+w"})
        );
        assert_eq!(value["future_field"], serde_json::json!({"nested": [1, 2]}));
    }

    /// M301 泛化（change add-harness-probe §11）：同一份合并写对**任意表名**成立——写
    /// `harness.loop_max` 时 `ui` / 其它表 / 未知字段逐键保留，且能在同一份配置里先写 ui
    /// 再写 harness（两个 section 互不覆盖）。
    #[test]
    fn merge_config_value_writes_arbitrary_section() {
        let mut value = serde_json::json!({
            "version": 1,
            "last_vault": "/tmp/vault",
            "ui": {"theme": "dark"},
            "future_field": 7,
        });
        merge_config_value(&mut value, "harness", "loop_max", &serde_json::json!(4));
        merge_config_value(&mut value, "ui", "content_width", &serde_json::json!(920));
        assert_eq!(value["harness"]["loop_max"], serde_json::json!(4));
        assert_eq!(
            value["ui"],
            serde_json::json!({"theme": "dark", "content_width": 920})
        );
        assert_eq!(value["future_field"], serde_json::json!(7));
        // 目标表缺席 / 错形状 ⇒ 建成空对象再写这一个键（与 ui 同口径）
        let mut misshapen = serde_json::json!({"harness": "kimi", "last_vault": "/tmp/vault"});
        merge_config_value(&mut misshapen, "harness", "loop_max", &serde_json::json!(4));
        assert_eq!(misshapen["harness"], serde_json::json!({"loop_max": 4}));
        assert_eq!(misshapen["last_vault"], serde_json::json!("/tmp/vault"));
    }

    /// 既有 `ui` 表错形状（`"ui": "dark"`）时不拖垮整份配置：重置为空对象再写键。
    #[test]
    fn merge_config_value_resets_misshapen_ui_table() {
        let mut value = serde_json::json!({"ui": "dark", "last_vault": "/tmp/vault"});
        merge_config_value(&mut value, "ui", "content_width", &serde_json::json!(760));
        assert_eq!(value["ui"], serde_json::json!({"content_width": 760}));
        assert_eq!(value["last_vault"], serde_json::json!("/tmp/vault"));
    }

    /// M373：点分嵌套路径（`providers.kimi.model`）逐段下钻写第三级键——`[harness]` 的
    /// model 维度写回通道；中间段缺失 / 错形状就地重置为空对象（与表级同口径），
    /// 兄弟键（api_key / base_url / 其它 provider / 未知字段）逐键保留。
    #[test]
    fn merge_config_value_writes_dotted_path() {
        let mut value = serde_json::json!({
            "version": 1,
            "last_vault": "/tmp/vault",
            "harness": {
                "provider": "kimi",
                "providers": {
                    "kimi": {"api_key": "sk-x", "model": "kimi-k3", "base_url": "https://k.example/v1"},
                    "deepseek": {"api_key": "sk-d"}
                }
            },
            "future_field": 7,
        });
        merge_config_value(
            &mut value,
            "harness",
            "providers.kimi.model",
            &serde_json::json!("k3-256k"),
        );
        assert_eq!(
            value["harness"]["providers"]["kimi"]["model"],
            serde_json::json!("k3-256k")
        );
        assert_eq!(
            value["harness"]["providers"]["kimi"]["api_key"],
            serde_json::json!("sk-x"),
            "兄弟键保留"
        );
        assert_eq!(
            value["harness"]["providers"]["kimi"]["base_url"],
            serde_json::json!("https://k.example/v1")
        );
        assert_eq!(
            value["harness"]["providers"]["deepseek"],
            serde_json::json!({"api_key": "sk-d"}),
            "其它 provider 整段保留"
        );
        assert_eq!(value["harness"]["provider"], serde_json::json!("kimi"));
        assert_eq!(value["last_vault"], serde_json::json!("/tmp/vault"));
        assert_eq!(value["future_field"], serde_json::json!(7));
        // 中间段缺失 ⇒ 建成对象再写；中间段错形状（providers 是字符串）⇒ 就地重置。
        let mut sparse = serde_json::json!({"harness": {"provider": "kimi"}});
        merge_config_value(
            &mut sparse,
            "harness",
            "providers.deepseek.model",
            &serde_json::json!("deepseek-v4-pro"),
        );
        assert_eq!(
            sparse["harness"]["providers"]["deepseek"]["model"],
            serde_json::json!("deepseek-v4-pro")
        );
        let mut misshapen = serde_json::json!({"harness": {"providers": "kimi"}});
        merge_config_value(
            &mut misshapen,
            "harness",
            "providers.kimi.model",
            &serde_json::json!("kimi-k3"),
        );
        assert_eq!(
            misshapen["harness"]["providers"],
            serde_json::json!({"kimi": {"model": "kimi-k3"}})
        );
        // 写通道层：点分路径的空段（a..b / 首尾点）拒绝且不落盘。
        let dir = std::env::temp_dir().join(format!("lumir-dot-write-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        let target = dir.join("config.json");
        for key in ["providers..model", ".model", "providers."] {
            let err = write_config_value_to(&target, "harness", key, &serde_json::json!("x"))
                .expect_err("空段必须报错");
            assert_eq!(err.code, "config_write_failed");
        }
        assert!(!target.exists(), "非法参数不得落盘");
        std::fs::remove_dir_all(&dir).ok();
    }

    /// version 纪律与 merge_last_vault 共用（bump_config_version）：高版本不降回。
    #[test]
    fn merge_config_value_preserves_newer_version() {
        let mut value = serde_json::json!({"version": 99});
        merge_config_value(&mut value, "ui", "content_width", &serde_json::json!(760));
        assert_eq!(value["version"], serde_json::json!(99));
    }

    /// 写失败路径（配置路径的某个上级是文件，create_dir_all 必失败）：返回
    /// config_write_failed，不 panic；空键 / 空表名同样拒绝且不落盘。
    #[test]
    fn write_config_value_to_reports_write_failure() {
        let dir = std::env::temp_dir().join(format!("lumir-ui-write-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        let blocker = dir.join("blocker");
        std::fs::write(&blocker, b"not a dir").expect("write blocker file");
        let path = blocker.join("config.json");
        let err = write_config_value_to(&path, "ui", "content_width", &serde_json::json!(760))
            .expect_err("写不进的路径必须报错");
        assert_eq!(err.code, "config_write_failed");
        let good = dir.join("config.json");
        let err = write_config_value_to(&good, "ui", "  ", &serde_json::json!(760))
            .expect_err("空键必须报错");
        assert_eq!(err.code, "config_write_failed");
        assert_eq!(err.message, "ui 配置键不能为空", "既有文案逐字不变");
        let err = write_config_value_to(&good, "  ", "loop_max", &serde_json::json!(4))
            .expect_err("空表名必须报错");
        assert_eq!(err.code, "config_write_failed");
        assert!(!good.exists(), "非法参数不得落盘");
        std::fs::remove_dir_all(&dir).ok();
    }

    /// M301：泛化入口对 `[harness]` 表同样是「写回 → 下次启动读得回」——写 `harness.provider`
    /// 后 `config::load_from` 读回的就是这一档，且不产生校验 warning、其它表逐键保留。
    #[test]
    fn write_config_value_harness_round_trips_through_config_load() {
        let file = TempFile::new(
            r#"{"version":1,"last_vault":"/tmp/vault","ui":{"content_width":920},"future_field":7}"#,
        );
        // 先落一个合法的 mock 条目，再写 active id：provider 映射化之后，active 只在
        // 指向映射内条目时生效（悬空会回退 + warning）。
        write_config_value_to(
            &file.0,
            "harness",
            "providers.mock",
            &serde_json::json!({"preset": "mock", "fixture": "/tmp/fixture.json"}),
        )
        .expect("写回 provider 条目");
        write_config_value_to(&file.0, "harness", "provider", &serde_json::json!("mock"))
            .expect("写回 provider");

        let snap = config::load_from(&file.0);
        assert_eq!(snap.config.harness.provider, "mock");
        assert!(snap.config.harness.providers["mock"].configured);
        assert!(
            snap.warnings.is_empty(),
            "写回产物必须是干净配置：{:?}",
            snap.warnings
        );
        assert_eq!(snap.config.ui.content_width, 920.0, "其它表逐键保留");
        assert_eq!(snap.config.last_vault.as_deref(), Some("/tmp/vault"));
    }

    /// M237（change live-theme-switch，D3）：主题切换的写回产物必须是**下次启动读得回**的
    /// 那一份——写 `ui.theme` 之后 `config::load_from` 从同一路径读回的就是这一档，且 ui 表内
    /// 其它键（M228 的 `content_width`）与未知字段逐键保留。这条把「写回 → 下次启动首帧」这条
    /// 链路的两端钉在一起：只测 merge 的纯函数部分测不到「load 认得它」。
    #[test]
    fn write_ui_value_theme_round_trips_through_config_load() {
        let file = TempFile::new(
            r#"{"version":1,"last_vault":"/tmp/vault","ui":{"content_width":920},"future_field":7}"#,
        );
        write_config_value_to(&file.0, "ui", "theme", &serde_json::json!("dark"))
            .expect("写回主题");

        let snap = config::load_from(&file.0);
        assert_eq!(
            snap.config.ui.theme,
            config::UiTheme::Dark,
            "读回的就是写进去的那一档"
        );
        assert!(
            snap.warnings.is_empty(),
            "写回产物必须是干净配置（不产生校验 warning）：{:?}",
            snap.warnings
        );
        assert_eq!(snap.config.ui.content_width, 920.0, "ui 表内其它键保留");
        assert_eq!(snap.config.last_vault.as_deref(), Some("/tmp/vault"));
        // 未知字段在磁盘上原样保留（写回是合并写，不是整表重写）
        let text = std::fs::read_to_string(&file.0).expect("读回文件");
        assert!(text.contains("\"future_field\""), "{text}");
    }

    /// 取消勾选 Harness「Agent 单独设置」写入 JSON null（change widen-harness-reading-column-dec17）：
    /// config_set_ui_value 走既有合并写（原子替换）把该键写成显式 null，其余键 / 表逐键保留，
    /// 下次装载读回 None（跟随）且无 warning；再写回数值同样读得回。
    #[test]
    fn write_ui_value_harness_content_width_null_round_trips_and_preserves_fields() {
        let dir = TempDir::new();
        let path = dir.path().join("config.json");
        std::fs::write(
            &path,
            r#"{"version":1,"last_vault":"/tmp/vault","ui":{"theme":"dark","content_width":920,"harness_content_width":1100},"future_field":7}"#,
        )
        .expect("seed config");
        write_config_value_to(
            &path,
            "ui",
            "harness_content_width",
            &serde_json::json!(null),
        )
        .expect("写回 null");
        let text = std::fs::read_to_string(&path).expect("读回文件");
        let stored: serde_json::Value = serde_json::from_str(&text).expect("合法 JSON");
        assert!(
            stored["ui"]
                .as_object()
                .expect("ui 是对象")
                .contains_key("harness_content_width"),
            "必须写入显式 null 键而不是删键"
        );
        assert_eq!(
            stored["ui"]["harness_content_width"],
            serde_json::Value::Null
        );
        assert_eq!(stored["ui"]["theme"], serde_json::json!("dark"));
        assert_eq!(stored["ui"]["content_width"], serde_json::json!(920));
        assert_eq!(stored["last_vault"], serde_json::json!("/tmp/vault"));
        assert_eq!(stored["future_field"], serde_json::json!(7));
        let snap = config::load_from(&path);
        assert_eq!(snap.config.ui.harness_content_width, None, "null = 跟随");
        assert!(snap.warnings.is_empty(), "{:?}", snap.warnings);
        let mut entries: Vec<String> = std::fs::read_dir(dir.path())
            .expect("读目录")
            .map(|entry| {
                entry
                    .expect("目录项")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        entries.sort();
        assert_eq!(
            entries,
            vec!["config.json".to_string()],
            "原子写不留 tmp 残留"
        );
        write_config_value_to(
            &path,
            "ui",
            "harness_content_width",
            &serde_json::json!(1100),
        )
        .expect("写回数值");
        let snap = config::load_from(&path);
        assert_eq!(snap.config.ui.harness_content_width, Some(1100.0));
        assert_eq!(snap.config.ui.content_width, 920.0, "其它 ui 键保留");
        assert!(snap.warnings.is_empty(), "{:?}", snap.warnings);
    }

    /// 写回的三档都是合法的闭集合取值：写哪一档，load 就认哪一档（不做「只对 dark 成立」的
    /// 单点假设，MUST NOT 只测一档就把三档算作覆盖）。
    #[test]
    fn write_ui_value_theme_accepts_every_tier() {
        for (raw, want) in [
            ("light", config::UiTheme::Light),
            ("dark", config::UiTheme::Dark),
            ("eink", config::UiTheme::Eink),
        ] {
            let file = TempFile::new(r#"{"version":1}"#);
            write_config_value_to(&file.0, "ui", "theme", &serde_json::json!(raw))
                .expect("写回主题");
            let snap = config::load_from(&file.0);
            assert_eq!(snap.config.ui.theme, want, "{raw}");
        }
    }

    /// M127：last_vault 写失败必须降级为 warning（返回 false、不 panic、不传播），
    /// 打开成功不被记忆失败抹成失败。写成功路径同时验证字段落盘。
    #[test]
    fn remember_last_vault_degrades_write_failure_to_warning() {
        let dir =
            std::env::temp_dir().join(format!("lumir-last-vault-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        let good = dir.join("config.json");
        assert!(remember_last_vault_to(&good, Path::new("/tmp/vault")));
        let saved: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&good).unwrap()).unwrap();
        assert_eq!(saved["last_vault"], serde_json::json!("/tmp/vault"));

        // 父路径是一个普通文件 → create_dir_all 必失败
        let blocker = dir.join("not-a-dir");
        std::fs::write(&blocker, "x").unwrap();
        let bad = blocker.join("config.json");
        assert!(!remember_last_vault_to(&bad, Path::new("/tmp/vault")));

        let _ = std::fs::remove_dir_all(&dir);
    }

    // -----------------------------------------------------------------------
    // M159：启动恢复的两阶段状态机（begin/finish_restore + commit_vault_open）
    //
    // 这些测试不需要 AppHandle：`fs_io::watch` 只依赖目录与回调，因此 prepared 可以直接
    // 造出来，世代让位规则无线程即可覆盖（tasks 3.1/3.2 的判定面）。
    // -----------------------------------------------------------------------

    /// 恢复状态机测试用的临时 vault（Drop 时删除；沿用「无 tempfile 依赖」的既有纪律）。
    /// 目录名带 pid + 序号 + tag + 随机段，且用 `create_dir` 而非 `create_dir_all`：pid 回收后
    /// crash 残留目录会被静默复用；撞名即换随机段重试（同 `link_graph.rs` 的 `TempVaultDir`）。
    struct TempVault(PathBuf);

    impl TempVault {
        fn new(tag: &str) -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let path = base.join(format!(
                    "lumir-vault-restore-test-{}-{tag}-{}-{:016x}",
                    std::process::id(),
                    SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
                    rand::random::<u64>(),
                ));
                match std::fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(err) => panic!("create temp vault {}: {err}", path.display()),
                }
            }
            panic!("create temp vault: 16 次随机目录名全部撞名");
        }

        fn path(&self) -> PathBuf {
            self.0.clone()
        }
    }

    impl Drop for TempVault {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// 测试用策略：默认忽略地图（`config::VaultConfig::default()`）+ 给定用户规则清单。
    fn policy_with_rules(root: &Path, rule_files: &[String]) -> fs_io::IgnorePolicy {
        let defaults = config::VaultConfig::default();
        fs_io::IgnorePolicy::load(root, rule_files, &defaults.ignore)
    }

    /// 已备好的打开结果（prepare 的产物）。状态机测试不关心 entries/graph/policy——提交只是
    /// 搬移它们，因此取空（规则表用空清单：没有用户规则来源，只剩两档默认名字）。
    fn prepared(vault: &TempVault) -> PreparedVaultOpen {
        let root = vault.path();
        PreparedVaultOpen {
            root: root.clone(),
            vault_id: "test-vault".into(),
            entries: vec![],
            watcher: fs_io::watch(&root, &policy_with_rules(&root, &[]), |_| {})
                .expect("watch temp vault"),
            graph: LinkGraph::new(),
            policy: policy_with_rules(&root, &[]),
        }
    }

    fn root_of(state: &VaultState) -> Option<PathBuf> {
        state
            .inner
            .lock()
            .expect("vault state poisoned")
            .vault
            .as_ref()
            .map(|vault| vault.root.clone())
    }

    fn notice_of(state: &VaultState) -> Option<String> {
        state
            .inner
            .lock()
            .expect("vault state poisoned")
            .notice
            .clone()
    }

    fn pending_of(state: &VaultState) -> bool {
        state
            .inner
            .lock()
            .expect("vault state poisoned")
            .restore_pending
    }

    fn generation_of(state: &VaultState) -> u64 {
        state.inner.lock().expect("vault state poisoned").generation
    }

    // change preserve-vault-handoff-dec25：准备 / 单点提交 / 写命令代次核对 / 监听归属。

    fn tagged_prepared(state: &VaultState, vault: &TempVault) -> PreparedVaultOpen {
        let root = vault.path();
        let load_id = fs_io::next_watch_id();
        state.register_buffer(load_id);
        PreparedVaultOpen {
            root: root.clone(),
            vault_id: "test-vault".into(),
            entries: vec![],
            watcher: fs_io::watch_tagged(load_id, &root, &policy_with_rules(&root, &[]), |_| {})
                .expect("watch temp vault"),
            graph: LinkGraph::new(),
            policy: policy_with_rules(&root, &[]),
        }
    }

    fn md_change(path: &str) -> FsChange {
        FsChange {
            kind: fs_io::FsChangeKind::Created,
            path: path.into(),
            entry_kind: Some(fs_io::FsEntryKind::File),
            lazy: false,
        }
    }

    #[test]
    fn prepared_open_commits_once_and_rejects_reuse_without_touching_current() {
        let state = VaultState::default();
        let a = TempVault::new("handoff-a");
        let b = TempVault::new("handoff-b");
        assert!(commit_vault_open(&state, prepared(&a)));
        let ticket = state.stash_prepared_open(tagged_prepared(&state, &b), 1, None);
        assert_eq!(root_of(&state), Some(a.path()), "准备不改当前库");
        assert_eq!(generation_of(&state), 1);
        let committed = state.commit_prepared_open(&ticket, 1).expect("提交");
        assert_eq!(committed.info.generation, 2);
        assert_eq!(committed.info.ticket, None);
        assert_eq!(committed.source.as_ref().map(|s| s.1), Some(1));
        assert_eq!(root_of(&state), Some(b.path()));
        let err = state
            .commit_prepared_open(&ticket, 1)
            .err()
            .expect("重复提交");
        assert_eq!(err.code, "vault_stale");
        assert_eq!(generation_of(&state), 2, "重复提交不得再跃迁");
    }

    #[test]
    fn prepared_open_with_stale_generation_or_cancel_keeps_current() {
        let state = VaultState::default();
        let a = TempVault::new("stale-a");
        let b = TempVault::new("stale-b");
        let c = TempVault::new("stale-c");
        assert!(commit_vault_open(&state, prepared(&a)));
        let ticket = state.stash_prepared_open(tagged_prepared(&state, &b), 1, None);
        // 准备期间另一次提交（重开 / 启动恢复让位之外的切换）使源代次失效
        assert!(commit_vault_open(&state, prepared(&c)));
        let err = state
            .commit_prepared_open(&ticket, 1)
            .err()
            .expect("源代次失效");
        assert_eq!(err.code, "vault_stale");
        assert_eq!(root_of(&state), Some(c.path()));
        assert_eq!(generation_of(&state), 2);

        let ticket = state.stash_prepared_open(tagged_prepared(&state, &b), 2, None);
        state.cancel_prepared_open(&ticket);
        let err = state
            .commit_prepared_open(&ticket, 2)
            .err()
            .expect("取消后提交");
        assert_eq!(err.code, "vault_stale");
        assert_eq!(root_of(&state), Some(c.path()));
        assert!(
            state.inner.lock().unwrap().buffers.is_empty(),
            "取消丢掉缓冲"
        );
    }

    #[test]
    fn write_commands_reject_previous_generation() {
        let state = VaultState::default();
        let a = TempVault::new("gate-a");
        let b = TempVault::new("gate-b");
        assert_eq!(
            state.loaded(0).err().map(|e| e.code),
            Some("vault_not_open".into())
        );
        assert!(commit_vault_open(&state, prepared(&a)));
        assert_eq!(state.loaded(1).map(|(_, r)| r).ok(), Some(a.path()));
        assert!(commit_vault_open(&state, prepared(&b)));
        assert_eq!(
            state.loaded(1).err().map(|e| e.code),
            Some("vault_stale".into())
        );
    }

    #[test]
    fn watch_events_are_buffered_while_pending_and_dropped_after_replacement() {
        let state = VaultState::default();
        let a = TempVault::new("route-a");
        let b = TempVault::new("route-b");
        let pa = tagged_prepared(&state, &a);
        let a_id = pa.watcher.load_id();
        assert!(commit_vault_open(&state, pa));
        assert_eq!(state.route_fs_changes(a_id, &[md_change("x.md")]), Some(1));

        let pb = tagged_prepared(&state, &b);
        let b_id = pb.watcher.load_id();
        let ticket = state.stash_prepared_open(pb, 1, None);
        assert_eq!(
            state.route_fs_changes(b_id, &[md_change("early.md")]),
            None,
            "未提交只缓冲"
        );
        let committed = state.commit_prepared_open(&ticket, 1).unwrap();
        assert_eq!(committed.load_id, b_id);
        assert_eq!(
            committed.buffered,
            vec![md_change("early.md")],
            "准备期间事件不丢"
        );
        assert_eq!(
            state.route_fs_changes(a_id, &[md_change("late.md")]),
            None,
            "旧监听不得更新新库"
        );
        let removed = FsChange {
            kind: fs_io::FsChangeKind::Deleted,
            ..md_change("early.md")
        };
        assert_eq!(
            state.route_fs_changes(b_id, std::slice::from_ref(&removed)),
            None,
            "提交后的删除不能越过尚未重放的创建"
        );
        let mut delivered = Vec::new();
        state.drain_committed(b_id, committed.buffered, |event| {
            assert_eq!(event.generation, 2);
            delivered.extend(event.changes);
            if delivered.len() == 1 {
                assert_eq!(state.route_fs_changes(b_id, &[md_change("more.md")]), None);
            }
        });
        assert_eq!(
            delivered,
            vec![md_change("early.md"), removed, md_change("more.md")]
        );
        assert_eq!(
            state.route_fs_changes(b_id, &[md_change("live.md")]),
            Some(2)
        );
    }

    #[test]
    fn source_cleanup_only_touches_source_root_and_generation() {
        let base = TempDir::new();
        let a = TempDir::new();
        let b = TempDir::new();
        let rec = |root: &Path, gen: u64, text: &str| {
            crate::recovery::backup_owned_in(base.path(), root, "n.md", text, "rev", gen, None)
                .unwrap()
        };
        rec(a.path(), 1, "A 工作");
        rec(a.path(), 9, "A 旧记录");
        rec(b.path(), 2, "B 工作");
        let source = (a.path().to_path_buf(), 1);
        assert!(!discard_source_backups_in(
            base.path(),
            Some(&source),
            &["n.md".into()]
        ));
        let left_a = crate::recovery::list_pending_in(base.path(), a.path(), 1).unwrap();
        assert_eq!(left_a.len(), 1, "A 的其他记录保留");
        let left_b = crate::recovery::list_pending_in(base.path(), b.path(), 0).unwrap();
        assert_eq!(left_b.len(), 1, "B 的同名备份不动");
        assert!(
            discard_source_backups_in(base.path(), None, &["n.md".into()]),
            "无源库不猜路径"
        );
    }

    /// M159 3.1：`begin_restore` 置进行态，并把「此刻的世代」交给恢复任务作提交比对基准。
    #[test]
    fn begin_restore_marks_pending_and_reports_current_generation() {
        let state = VaultState::default();
        assert!(!pending_of(&state));
        assert_eq!(state.begin_restore(), 0);
        assert!(pending_of(&state));

        // 用户先打开过 vault：恢复记下的是跃迁之后的世代
        let a = TempVault::new("begin-a");
        assert!(commit_vault_open(&state, prepared(&a)));
        assert_eq!(state.begin_restore(), 1);
        assert!(pending_of(&state));
    }

    /// M159 3.1：世代一致时提交：写 root、清 notice、世代 +1、进行态清零。
    #[test]
    fn finish_restore_commits_and_bumps_generation_on_matching_generation() {
        let state = VaultState::default();
        let a = TempVault::new("finish-ok");
        let generation = state.begin_restore();
        assert!(state.finish_restore(generation, RestoreOutcome::Opened(Box::new(prepared(&a)))));
        assert_eq!(root_of(&state), Some(a.path()));
        assert_eq!(notice_of(&state), None);
        assert_eq!(generation_of(&state), 1);
        assert!(!pending_of(&state));
    }

    /// M159 3.1/3.2：用户抢先成功打开 B 后到达的**成功**恢复结果被整体丢弃，零副作用
    /// （prepared 被丢弃、世代不跃迁、当前 vault 不动、不写 notice）——spec「恢复结果不覆盖
    /// 用户已打开的 vault」。世代比对现在只有 `VaultState::finish_restore` 一处实现
    /// （M171 删掉了 `commit_vault_open` 的 `expect_generation` 参数，原先由它覆盖的这条
    /// 不变量一并归到这里）。
    #[test]
    fn finish_restore_discards_stale_success_and_keeps_user_vault() {
        let state = VaultState::default();
        let a = TempVault::new("stale-a");
        let b = TempVault::new("stale-b");
        let generation = state.begin_restore();
        assert!(commit_vault_open(&state, prepared(&b))); // 用户抢先成功打开 B
        assert!(!state.finish_restore(generation, RestoreOutcome::Opened(Box::new(prepared(&a)))));
        assert_eq!(root_of(&state), Some(b.path())); // 不是恢复给的 A
        assert_eq!(generation_of(&state), 1); // 丢弃不产生世代跃迁
        assert_eq!(notice_of(&state), None);
        assert!(!pending_of(&state));
    }

    /// M159 3.1：过期**失败**路径的提示同样被丢弃——用户已打开的 vault 不该被上次 vault
    /// 的失败提示污染（让位是整包的，不是只让 vault）。
    #[test]
    fn finish_restore_discards_stale_notice() {
        let state = VaultState::default();
        let b = TempVault::new("stale-notice");
        let generation = state.begin_restore();
        assert!(commit_vault_open(&state, prepared(&b)));
        assert!(!state.finish_restore(
            generation,
            RestoreOutcome::Notice("上次打开的 vault 已不可用：/gone".into())
        ));
        assert_eq!(notice_of(&state), None);
        assert_eq!(root_of(&state), Some(b.path()));
        assert!(!pending_of(&state));
    }

    /// M159 3.1：世代一致时提示路径写入 notice，且不碰 root 与世代（未打开任何 vault 的终态）。
    #[test]
    fn finish_restore_applies_notice_without_touching_vault() {
        let state = VaultState::default();
        let generation = state.begin_restore();
        assert!(state.finish_restore(
            generation,
            RestoreOutcome::Notice("配置加载失败：坏配置".into())
        ));
        assert_eq!(notice_of(&state), Some("配置加载失败：坏配置".into()));
        assert_eq!(root_of(&state), None);
        assert_eq!(generation_of(&state), 0);
        assert!(!pending_of(&state));
    }

    /// M159 3.1：四条结束路径（成功 / 无 last_vault / 提示 / 过期丢弃）走完，`restore_pending`
    /// 必为 false——否则界面会永远停在「恢复中」。
    #[test]
    fn restore_pending_clears_on_every_end_path() {
        // 成功
        let opened = VaultState::default();
        let a = TempVault::new("paths-opened");
        let generation = opened.begin_restore();
        opened.finish_restore(generation, RestoreOutcome::Opened(Box::new(prepared(&a))));
        assert!(!pending_of(&opened));

        // 无 last_vault（Idle：不写任何状态）
        let idle = VaultState::default();
        let generation = idle.begin_restore();
        assert!(idle.finish_restore(generation, RestoreOutcome::Idle));
        assert!(!pending_of(&idle));
        assert_eq!(root_of(&idle), None);
        assert_eq!(notice_of(&idle), None);

        // 提示（路径失效 / 配置加载失败 / 打开失败）
        let noticed = VaultState::default();
        let generation = noticed.begin_restore();
        noticed.finish_restore(
            generation,
            RestoreOutcome::Notice("恢复上次 vault 失败：坏了".into()),
        );
        assert!(!pending_of(&noticed));

        // 过期丢弃（用户抢先成功打开）
        let stale = VaultState::default();
        let b = TempVault::new("paths-stale");
        let generation = stale.begin_restore();
        assert!(commit_vault_open(&stale, prepared(&b)));
        assert!(!stale.finish_restore(generation, RestoreOutcome::Idle));
        assert!(!pending_of(&stale));
    }

    /// M159 3.1（M171 改道）：世代比对不符即拒绝，零副作用（prepared 被丢弃、世代不跃迁、
    /// 当前 vault 不动、不写 notice）。比对现在只有 `VaultState::finish_restore` 一处实现
    /// （原 `commit_vault_open(..., expect_generation)` 的参数已删），原先打在它身上的这条
    /// 断言改由本测试承担。
    #[test]
    fn finish_restore_rejects_mismatched_generation_without_side_effects() {
        let state = VaultState::default();
        let a = TempVault::new("commit-a");
        let b = TempVault::new("commit-b");
        let generation = state.begin_restore();
        assert!(commit_vault_open(&state, prepared(&b))); // 用户抢先成功打开 B
        assert!(!state.finish_restore(generation, RestoreOutcome::Opened(Box::new(prepared(&a)))));
        assert_eq!(root_of(&state), Some(b.path()));
        assert_eq!(generation_of(&state), 1);
        assert_eq!(notice_of(&state), None);
        assert!(!pending_of(&state));
    }

    /// finding 20260918-worker-rm-dead-param：`finish_restore` 拒绝条件的第二个操作数
    /// （`vault.is_some()`）此前零覆盖，而它是「恢复结果不覆盖用户已打开 vault」的最后一道门
    /// （恢复线程在 begin_restore 记世代之前用户就可能抢先打开——此时世代比对**通过**）。
    /// 本测试让世代一致、仅 vault 已打开，证明拒绝只能来自 `vault.is_some()` 这一半：
    /// 若将来有人删掉它，本测试必红（已实测：删掉该操作数本测试 FAILED）。
    #[test]
    fn finish_restore_rejects_open_vault_on_matching_generation() {
        let state = VaultState::default();
        let a = TempVault::new("root-some-a");
        let b = TempVault::new("root-some-b");
        assert!(commit_vault_open(&state, prepared(&b))); // 用户抢先成功打开 B：世代 → 1
        let generation = state.begin_restore();
        assert_eq!(
            generation,
            generation_of(&state),
            "前置：begin_restore 记下的世代与当前世代相同（vault 已打开不产生新跃迁）"
        );
        assert!(!state.finish_restore(generation, RestoreOutcome::Opened(Box::new(prepared(&a)))));
        assert_eq!(root_of(&state), Some(b.path())); // 不是恢复给的 A
        assert_eq!(generation_of(&state), 1); // 世代一致 ⇒ 拒绝来自 vault.is_some()，显式证据
        assert_eq!(notice_of(&state), None);
        assert!(!pending_of(&state));
    }

    /// M159 3.1：用户 picker 取消 / 打开失败都不提交，世代不变——恢复结果因此照常生效。
    /// 前端「只有成功装载才让位」与后端「失败不产生世代跃迁」在这一条上对称。
    #[test]
    fn restore_still_applies_when_user_open_did_not_commit() {
        let state = VaultState::default();
        let a = TempVault::new("no-commit-a");
        let generation = state.begin_restore();
        // 取消 / 打开异常：没有任何提交，世代仍是恢复记下的那个
        assert!(state.finish_restore(generation, RestoreOutcome::Opened(Box::new(prepared(&a)))));
        assert_eq!(root_of(&state), Some(a.path()));
    }

    /// M159：`vault_current` 的取值口（[`VaultState::status`]）如实报出进行态与终态。
    #[test]
    fn status_reports_restore_pending_then_terminal() {
        let state = VaultState::default();
        assert!(!state.status().unwrap().restore_pending);

        let generation = state.begin_restore();
        let pending = state.status().unwrap();
        assert!(pending.restore_pending);
        assert!(pending.vault.is_none());

        state.finish_restore(
            generation,
            RestoreOutcome::Notice("上次打开的 vault 已不可用：/gone".into()),
        );
        let terminal = state.status().unwrap();
        assert!(!terminal.restore_pending);
        assert_eq!(
            terminal.notice.as_deref(),
            Some("上次打开的 vault 已不可用：/gone")
        );
    }
    // -----------------------------------------------------------------------
    // M292（change vault-open-ignore-set）：索引口径与规则表随 vault 重建
    // -----------------------------------------------------------------------

    /// 建一个**已提交**的 vault：真目录 + 真规则表 + 真索引（走生产同一条装配路径），
    /// 供索引口径与策略生命周期的断言使用。
    fn committed_state(root: &Path, rule_files: &[&str]) -> VaultState {
        let files: Vec<String> = rule_files.iter().map(|s| s.to_string()).collect();
        let policy = policy_with_rules(root, &files);
        let entries = fs_io::scan_workspace(root, &policy).expect("scan");
        let graph = VaultState::build_graph(root, &entries);
        let state = VaultState::default();
        commit_vault_open(
            &state,
            PreparedVaultOpen {
                root: root.to_path_buf(),
                vault_id: "test-vault".into(),
                entries,
                watcher: fs_io::watch(root, &policy, |_| {}).expect("watch temp vault"),
                graph,
                policy,
            },
        );
        state
    }

    /// 链接索引里能不能解析出某个相对路径（`resolve_relative` 只查文件全集，是索引可见性的
    /// 最小可观察面）。
    fn indexed(state: &VaultState, from: &str, target: &str) -> Option<String> {
        state
            .inner
            .lock()
            .expect("vault state poisoned")
            .graph
            .resolve_relative(from, target)
    }

    /// tasks 5.1 ①②：装载路径与 watch 增量路径**都不许**把惰性条目带进链接索引
    ///（索引是磁盘 + 规则的纯函数，不是事件历史的函数）；deleted 方向无条件移除。
    ///
    /// 反例（本 change 之前必然发生）：`HANDOFF.md` 被 `.gitignore` 声明，外部改写它 ⇒ 事件
    /// 投递 ⇒ 它一度进入索引 ⇒ `[[HANDOFF]]` 本会话内可解析、重开后不可解析。
    #[test]
    fn lazy_entries_never_enter_the_link_index() {
        let v = TempVault::new("lazy-index");
        let root = &v.0;
        std::fs::create_dir_all(root.join(".local")).unwrap();
        std::fs::write(root.join(".local/tutorial.md"), "# 教程").unwrap();
        std::fs::write(root.join("visible.md"), "# 可见").unwrap();
        std::fs::write(root.join("index.md"), "# 索引").unwrap();
        std::fs::write(root.join(".gitignore"), ".local/\nHANDOFF.md\n").unwrap();
        std::fs::write(root.join("HANDOFF.md"), "# 交接").unwrap();
        let state = committed_state(root, &[".gitignore"]);

        // 装载路径：主动枚举的条目进索引，惰性条目一个都不进
        assert_eq!(
            indexed(&state, "index.md", "visible.md").as_deref(),
            Some("visible.md")
        );
        assert_eq!(
            indexed(&state, "index.md", ".local/tutorial.md"),
            None,
            "惰性目录里的文件 MUST NOT 进索引"
        );
        assert_eq!(
            indexed(&state, "index.md", "HANDOFF.md"),
            None,
            "用户规则命中的条目 MUST NOT 进索引（哪怕它是一个真实存在的 md）"
        );

        // 增量路径：惰性事件到达（树照常收行）但索引不动；非惰性事件照常进索引
        state.apply_fs_changes(&[FsChange {
            kind: fs_io::FsChangeKind::Created,
            path: ".local/tutorial.md".into(),
            entry_kind: Some(fs_io::FsEntryKind::File),
            lazy: true,
        }]);
        assert_eq!(indexed(&state, "index.md", ".local/tutorial.md"), None);
        state.apply_fs_changes(&[FsChange {
            kind: fs_io::FsChangeKind::Modified,
            path: "HANDOFF.md".into(),
            entry_kind: Some(fs_io::FsEntryKind::File),
            lazy: true,
        }]);
        assert_eq!(
            indexed(&state, "index.md", "HANDOFF.md"),
            None,
            "modified 与 created 同路：惰性事件都不许 upsert"
        );
        assert_eq!(
            indexed(&state, "index.md", "visible.md").as_deref(),
            Some("visible.md"),
            "别的东西不受影响"
        );
        state.apply_fs_changes(&[FsChange {
            kind: fs_io::FsChangeKind::Created,
            path: "later.md".into(),
            entry_kind: Some(fs_io::FsEntryKind::File),
            lazy: false,
        }]);
        assert_eq!(
            indexed(&state, "index.md", "later.md").as_deref(),
            Some("later.md"),
            "非惰性条目照常进索引"
        );

        // deleted 方向无条件移除（不消费 lazy）：已经（错误地）在索引里也要被摘掉
        state.apply_fs_changes(&[FsChange {
            kind: fs_io::FsChangeKind::Deleted,
            path: "later.md".into(),
            entry_kind: None,
            lazy: false,
        }]);
        assert_eq!(indexed(&state, "index.md", "later.md"), None);
    }

    /// tasks 4.2：切换 vault 后规则表**整体重建**——上一 vault 的物化登记不生效，新 vault 用
    /// 自己的 `.gitignore` 判定（策略随 [`VaultInner::commit`] 一起被替换）。
    #[test]
    fn vault_switch_rebuilds_policy_and_drops_previous_materialization() {
        let a = TempVault::new("policy-a");
        std::fs::create_dir_all(a.0.join(".local")).unwrap();
        std::fs::write(a.0.join(".gitignore"), ".local/\n").unwrap();
        let b = TempVault::new("policy-b");
        std::fs::create_dir_all(b.0.join("other")).unwrap();

        let state = committed_state(&a.0, &[".gitignore"]);
        let (root_a, policy_a) = state.root_and_policy().expect("root a");
        assert_eq!(root_a, a.0);
        assert_eq!(
            policy_a.classify(".local", true),
            fs_io::EntryClass::Lazy,
            "A 的规则生效"
        );
        fs_io::scan_dir(&root_a, &policy_a, ".local").expect("展开 A 的惰性目录");
        assert!(policy_a.is_materialized(".local"), "A 上登记了物化");

        // 切到 B：策略整体替换
        let state_b = committed_state(&b.0, &[".gitignore"]);
        let (root_b, policy_b) = state_b.root_and_policy().expect("root b");
        assert_eq!(root_b, b.0);
        assert!(
            !policy_b.is_materialized(".local"),
            "上一 vault 的物化登记 MUST NOT 在新 vault 上生效"
        );
        assert_eq!(
            policy_b.classify(".local", true),
            fs_io::EntryClass::Visible,
            "B 没有那条规则"
        );
        // 同一个状态对象上再开一次（模拟用户切回 A 再切到 B）：提交即整体替换
        commit_vault_open(
            &state,
            PreparedVaultOpen {
                root: b.0.clone(),
                vault_id: "test-vault".into(),
                entries: vec![],
                watcher: fs_io::watch(&b.0, &policy_b, |_| {}).expect("watch b"),
                graph: LinkGraph::new(),
                policy: policy_b.clone(),
            },
        );
        let (_, policy_now) = state.root_and_policy().expect("root now");
        assert!(
            !policy_now.is_materialized(".local"),
            "切换后旧登记不再可见"
        );
    }

    /// tasks 5.1 的装载面：`build_graph` 只吃主动枚举的条目——惰性条目（哪怕后端把它放进了
    /// entries 列表）一个都不进索引。
    #[test]
    fn build_graph_skips_lazy_entries() {
        let v = TempVault::new("build-graph-lazy");
        let root = &v.0;
        std::fs::create_dir_all(root.join(".local")).unwrap();
        std::fs::write(root.join(".local/tutorial.md"), "# t").unwrap();
        std::fs::write(root.join("note.md"), "# n").unwrap();
        // 惰性**文件**（用户规则命中的一份真 md）：它是 `build_graph` 必须按 `lazy` 跳过的
        // 那一类条目——惰性目录的子孙根本不进枚举结果，只靠目录那一条测不出这个守卫。
        std::fs::write(root.join("HANDOFF.md"), "# h").unwrap();
        std::fs::write(root.join(".gitignore"), ".local/\nHANDOFF.md\n").unwrap();
        let policy = policy_with_rules(root, &[".gitignore".to_string()]);
        let entries = fs_io::scan_workspace(root, &policy).expect("scan");
        // 前提：惰性条目确实在 entries 里（惰性可见）——目录与文件两种形态各一条
        assert!(
            entries.iter().any(|e| e.path == ".local" && e.lazy),
            "惰性目录必须在枚举结果里：{entries:?}"
        );
        assert!(
            entries
                .iter()
                .any(|e| e.path == "HANDOFF.md" && e.lazy && e.kind == fs_io::FsEntryKind::File),
            "惰性文件必须在枚举结果里：{entries:?}"
        );
        let graph = VaultState::build_graph(root, &entries);
        assert_eq!(
            graph.resolve_relative("note.md", "note.md").as_deref(),
            Some("note.md")
        );
        assert_eq!(
            graph.resolve_relative("note.md", ".local/tutorial.md"),
            None,
            "惰性目录里的条目 MUST NOT 进链接索引"
        );
        assert_eq!(
            graph.resolve_relative("note.md", "HANDOFF.md"),
            None,
            "惰性**文件**同样 MUST NOT 进链接索引（它是 lazy 守卫的直接判据）"
        );
    }

    /// 回归（fix/attachment-async-blocking-nov22）：命名命令走真实 reqwest blocking client 时，
    /// 在 Tokio 运行时任务里必须 settle、不得因 client drop 而 panic。配置、vault 与 HTTP 服务
    /// 都是本地临时设施，不读用户配置、不连接外网。
    #[test]
    fn attachment_semantic_name_settles_inside_async_runtime() {
        let _xdg = crate::test_support::xdg_test_lock();
        let vault = TempVault::new("attachment-async-vault");
        let config_root = TempVault::new("attachment-async-config");

        let bytes = b"attachment-async-regression";
        let hash16 = fs_io::short_hash(bytes);
        let name = fs_io::staging_name(&hash16, "webp");
        let path = format!("notes/{name}");
        let absolute = vault.path().join(&path);
        std::fs::create_dir_all(absolute.parent().expect("image parent")).expect("image dir");
        std::fs::write(&absolute, bytes).expect("stage image");

        let (base_url, server) = crate::url_title::serve_once(
            "200 OK",
            Some("text/event-stream"),
            "event: response.output_text.delta\ndata: {\"delta\":\"Harness Arch\"}\n\nevent: response.completed\ndata: {\"response\":{\"output\":[]}}\n\n",
            std::time::Duration::ZERO,
        );
        let config_dir = config_root.path().join("xdg/lumir");
        std::fs::create_dir_all(&config_dir).expect("config dir");
        std::fs::write(
            config_dir.join("config.json"),
            serde_json::json!({
                "harness": {
                    "provider": "local",
                    "attachment_naming": { "enabled": true },
                    "providers": {
                        "local": {
                            "preset": "kimi",
                            "api_key": "test-key",
                            "base_url": base_url,
                            "model": "vision-test",
                            "models": [{
                                "id": "vision-test",
                                "effort": false,
                                "vision": true,
                                "window": 262144
                            }]
                        }
                    }
                }
            })
            .to_string(),
        )
        .expect("config");
        _xdg.set_config_home(config_root.path().join("xdg"));

        let app = tauri::test::mock_app();
        app.manage(committed_state(&vault.path(), &[]));
        let handle = app.handle().clone();
        let snapshot = crate::attachment_naming::load_config().expect("test config");
        let request = crate::attachment_naming::NamingRequest {
            path: path.clone(),
            note_path: Some("notes/a.md".to_string()),
            before: "光标前".to_string(),
            after: "光标后".to_string(),
        };
        let outcome = tauri::async_runtime::block_on(tauri::async_runtime::spawn(async move {
            run_attachment_semantic_name(handle, snapshot, request).await
        }))
        .expect("命名命令不得 panic（阻塞客户端只能在 spawn_blocking 线程上存在）");
        server.join().expect("server");

        assert_eq!(
            outcome.status,
            crate::attachment_naming::NamingStatus::Renamed,
            "{outcome:?}"
        );
        let renamed = vault
            .path()
            .join(format!("notes/harness-arch-{}.webp", &hash16[..6]));
        assert!(renamed.exists(), "成功路径必须完成既有改名语义");
        assert!(!absolute.exists(), "暂存路径已按既有语义替换");
    }

    /// 回归（fix/url-title-blocking-nov21）：`fetch_url_title` 的阻塞客户端不得在 async 运行时的
    /// worker 上构造 / 使用 / 销毁；命令在任意 tokio 运行时任务里都必须 settle（标题 / Err），
    /// 不得 panic。
    ///
    /// 现场：旧实现是 `#[command(async)]` + 同步 body，宏把 body 放进 `async_runtime::spawn` 的
    /// 任务里（`respond_async_serialized`）；`reqwest::blocking` 的 client 在 debug 构建里自建的
    /// shell runtime 一旦在 worker 上 drop，就是 tokio `blocking/shutdown.rs` 的
    /// `Cannot drop a runtime in a context where blocking is not allowed`——panic 打断这个 IPC
    /// 任务，invoke 永不 settle、标题不上屏（真机 app.log 现场）。
    ///
    /// 派发方式照 IPC：任务起在 tauri 的全局运行时上，body 不在测试线程内联执行。成功与错误
    /// 两条路径都要 settle——只测成功路径的话，「错误路径提前 return、不碰客户端」的半修会漏掉。
    #[test]
    fn fetch_url_title_settles_inside_async_runtime() {
        let (url, server) = crate::url_title::serve_once(
            "200 OK",
            Some("text/html; charset=utf-8"),
            "<html><head><title>本地标题</title></head></html>",
            std::time::Duration::ZERO,
        );
        let result = tauri::async_runtime::block_on(tauri::async_runtime::spawn(async move {
            fetch_url_title(url).await
        }))
        .expect("成功路径不得 panic（阻塞客户端只能在 spawn_blocking 线程上存在）");
        server.join().expect("server");
        assert_eq!(
            result.expect("成功路径必须取到标题"),
            Some("本地标题".to_string())
        );

        // 错误路径：非法 scheme 在发请求前就被拒，同样不得在运行时 worker 上碰阻塞客户端。
        let result = tauri::async_runtime::block_on(tauri::async_runtime::spawn(async move {
            fetch_url_title("file:///tmp/x".to_string()).await
        }))
        .expect("错误路径不得 panic");
        assert!(result.is_err(), "非 http(s) 必须 settle 成 Err");
    }

    // -----------------------------------------------------------------------
    // wikilink_create：索引外同名目标的防重复探测
    // （change fix-wikilink-unindexed-duplicate-nov22）
    // -----------------------------------------------------------------------

    /// 造目录与文件（父目录自动补齐）：测试 vault 的初始状态。
    fn write_files(vault: &TempVault, files: &[(&str, &str)]) {
        for (rel, content) in files {
            let path = vault.path().join(rel);
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir).expect("create parent dir");
            }
            std::fs::write(path, content).expect("write test file");
        }
    }

    /// 全树快照（**不**经忽略集过滤）：冲突拒绝时「零新增 / 既有字节不变」的判据。
    fn tree_snapshot(root: &Path) -> Vec<(String, Vec<u8>)> {
        fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, Vec<u8>)>) {
            for item in std::fs::read_dir(dir).expect("read dir") {
                let item = item.expect("dir entry");
                let path = item.path();
                if item.file_type().expect("file type").is_dir() {
                    walk(root, &path, out);
                } else {
                    let rel = path
                        .strip_prefix(root)
                        .expect("inside root")
                        .to_string_lossy()
                        .replace('\\', "/");
                    out.push((rel, std::fs::read(&path).expect("read file")));
                }
            }
        }
        let mut out = Vec::new();
        walk(root, root, &mut out);
        out.sort();
        out
    }

    /// 按生产语义备好一次打开：索引只收非惰性条目（[`build_graph`]），规则表用给定清单。
    fn prepared_with_rules(vault: &TempVault, rule_files: &[&str]) -> PreparedVaultOpen {
        let root = vault.path();
        let rules: Vec<String> = rule_files.iter().map(|s| s.to_string()).collect();
        let policy = policy_with_rules(&root, &rules);
        let entries = fs_io::scan_workspace(&root, &policy).expect("scan test vault");
        let graph = VaultState::build_graph(&root, &entries);
        PreparedVaultOpen {
            root: root.clone(),
            vault_id: "test-vault".into(),
            entries,
            watcher: fs_io::watch(&root, &policy, |_| {}).expect("watch temp vault"),
            graph,
            policy,
        }
    }

    fn state_with_vault(vault: &TempVault, rule_files: &[&str]) -> VaultState {
        let state = VaultState::default();
        assert!(commit_vault_open(
            &state,
            prepared_with_rules(vault, rule_files)
        ));
        state
    }

    fn guarded_create(
        state: &VaultState,
        from: &str,
        link: &str,
        budget: fs_io::ProbeBudget,
    ) -> Result<CreateNoteResult, CommandError> {
        tauri::async_runtime::block_on(create_note_guarded_with_budget(
            state,
            from.to_string(),
            link.to_string(),
            budget,
        ))
    }

    fn resolve_in_state(state: &VaultState, from: &str, link: &str) -> LinkResolveResult {
        state
            .inner
            .lock()
            .expect("vault state poisoned")
            .graph
            .resolve_link(from, link)
            .expect("resolve")
    }

    fn materialized_in_state(state: &VaultState, dir: &str) -> bool {
        state
            .inner
            .lock()
            .expect("vault state poisoned")
            .vault
            .as_ref()
            .expect("vault open")
            .policy
            .is_materialized(dir)
    }

    /// 配置 `lazy` 档目录里的同名笔记：拒绝、零新增、索引不变、不登记物化。
    #[test]
    fn wikilink_create_rejects_unindexed_duplicate_in_config_lazy_dir() {
        let vault = TempVault::new("create-lazy-config");
        write_files(
            &vault,
            &[
                ("Alpha.md", "# Alpha\n"),
                ("target/Note.md", "# 构建产物里的同名笔记\n"),
            ],
        );
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());

        let err = guarded_create(
            &state,
            "Alpha.md",
            "[[Note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect_err("配置 lazy 目录里的同名笔记必须被拒绝");
        assert_eq!(err.code, "wikilink_target_exists");
        assert_eq!(
            tree_snapshot(&vault.path()),
            before,
            "拒绝时 MUST NOT 新增或改写任何文件"
        );
        assert_eq!(
            resolve_in_state(&state, "Alpha.md", "[[Note]]").status,
            crate::link_graph::LinkStatus::Unresolved,
            "拒绝后常驻索引仍不含惰性候选"
        );
        assert!(
            !materialized_in_state(&state, "target"),
            "探测 MUST NOT 登记物化（按需枚举之外的路径不许改变可见集）"
        );
    }

    /// 用户规则惰性目录里的同名笔记：同一拒绝口径。
    #[test]
    fn wikilink_create_rejects_unindexed_duplicate_in_user_rule_lazy_dir() {
        let vault = TempVault::new("create-lazy-user-rule");
        write_files(
            &vault,
            &[
                ("Alpha.md", "# Alpha\n"),
                (".gitignore", "drafts/\n"),
                ("drafts/Note.md", "# 草稿里的同名笔记\n"),
            ],
        );
        let state = state_with_vault(&vault, &[".gitignore"]);
        let before = tree_snapshot(&vault.path());

        let err = guarded_create(
            &state,
            "Alpha.md",
            "[[Note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect_err("用户规则惰性目录里的同名笔记必须被拒绝");
        assert_eq!(err.code, "wikilink_target_exists");
        assert_eq!(tree_snapshot(&vault.path()), before);
        assert_eq!(
            resolve_in_state(&state, "Alpha.md", "[[Note]]").status,
            crate::link_graph::LinkStatus::Unresolved
        );
        assert!(!materialized_in_state(&state, "drafts"));
    }

    /// 多个同名候选：同样只拒绝，不选择、不打开、不创建。
    #[test]
    fn wikilink_create_rejects_multiple_unindexed_candidates() {
        let vault = TempVault::new("create-ambiguous");
        write_files(
            &vault,
            &[
                ("Alpha.md", "# Alpha\n"),
                ("target/Note.md", "# 候选一\n"),
                ("dist/Note.md", "# 候选二\n"),
            ],
        );
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());

        let err = guarded_create(
            &state,
            "Alpha.md",
            "[[Note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect_err("多个同名候选必须拒绝");
        assert_eq!(err.code, "wikilink_target_exists");
        assert_eq!(tree_snapshot(&vault.path()), before);
        assert!(!vault.path().join("Note.md").exists());
    }

    /// 大小写折叠 / alias / heading：匹配语义复用既有 resolver，探测不另写一套。
    #[test]
    fn wikilink_create_matches_case_alias_and_heading_via_resolver() {
        let vault = TempVault::new("create-resolver-semantics");
        write_files(
            &vault,
            &[
                ("Alpha.md", "# Alpha\n"),
                ("target/Note.md", "# 同名笔记\n"),
            ],
        );
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());
        for link in ["[[NOTE]]", "[[Note|别名]]", "[[Note#标题]]"] {
            match guarded_create(&state, "Alpha.md", link, fs_io::ProbeBudget::default()) {
                Ok(created) => panic!(
                    "{link} 必须按既有 resolver 语义拒绝，实际创建了 {}",
                    created.created
                ),
                Err(err) => assert_eq!(err.code, "wikilink_target_exists", "{link}"),
            }
        }
        assert_eq!(tree_snapshot(&vault.path()), before);
    }

    /// 含 `/` 的目标：别处的路径后缀同名（`target/team/note.md` 对 `[[team/note]]`）也拒绝。
    #[test]
    fn wikilink_create_rejects_path_suffix_duplicate() {
        let vault = TempVault::new("create-path-suffix");
        write_files(
            &vault,
            &[
                ("Alpha.md", "# Alpha\n"),
                ("target/team/note.md", "# 后缀同名\n"),
            ],
        );
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());

        let err = guarded_create(
            &state,
            "Alpha.md",
            "[[team/note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect_err("路径后缀命中的同名笔记必须拒绝");
        assert_eq!(err.code, "wikilink_target_exists");
        assert_eq!(tree_snapshot(&vault.path()), before);
    }

    /// 根下已有 `team/note.md`（在索引里）：沿用既有「索引已可解析」拒绝。
    #[test]
    fn wikilink_create_rejects_indexed_root_relative_target() {
        let vault = TempVault::new("create-indexed-target");
        write_files(
            &vault,
            &[("Alpha.md", "# Alpha\n"), ("team/note.md", "# 已有笔记\n")],
        );
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());

        let err = guarded_create(
            &state,
            "Alpha.md",
            "[[team/note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect_err("索引里已可解析的目标必须拒绝");
        assert_eq!(err.code, "wikilink_target_exists");
        assert_eq!(tree_snapshot(&vault.path()), before);
    }

    /// 完整扫描且真正不存在：照旧创建空文件、补中间目录、创建后可解析。
    #[test]
    fn wikilink_create_still_creates_when_fully_absent() {
        let vault = TempVault::new("create-absent");
        write_files(
            &vault,
            &[("Alpha.md", "# Alpha\n"), ("sub/Gamma.md", "# Gamma\n")],
        );
        let state = state_with_vault(&vault, &[]);

        let created = guarded_create(
            &state,
            "Alpha.md",
            "[[新笔记]]",
            fs_io::ProbeBudget::default(),
        )
        .expect("零候选必须照旧创建");
        assert_eq!(created.created, "新笔记.md");
        assert_eq!(
            std::fs::read(vault.path().join("新笔记.md")).expect("created file"),
            Vec::<u8>::new(),
            "创建内容必须为空"
        );
        assert_eq!(
            resolve_in_state(&state, "Alpha.md", "[[新笔记]]").status,
            crate::link_graph::LinkStatus::Resolved,
            "创建后索引 upsert、重解析 resolved"
        );

        // 含 `/` 的目标：根相对创建 + 补齐中间目录
        let created = guarded_create(
            &state,
            "Alpha.md",
            "[[team/note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect("零候选必须照旧创建");
        assert_eq!(created.created, "team/note.md");
        assert!(vault.path().join("team/note.md").is_file());
    }

    /// 极小预算：超限 = 无法证明不存在 ⇒ 拒绝创建（fail-closed），不建文件。
    #[test]
    fn wikilink_create_fails_closed_when_probe_budget_exhausted() {
        let vault = TempVault::new("create-budget");
        write_files(&vault, &[("Alpha.md", "# Alpha\n")]);
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());

        let entry_limited = fs_io::ProbeBudget {
            max_entries: 0,
            max_duration: std::time::Duration::from_secs(60),
        };
        let err = guarded_create(&state, "Alpha.md", "[[新笔记]]", entry_limited)
            .expect_err("条目上限必须 fail-closed");
        assert_eq!(err.code, "wikilink_create_failed");
        assert_eq!(tree_snapshot(&vault.path()), before);

        let time_limited = fs_io::ProbeBudget {
            max_entries: 20_000,
            max_duration: std::time::Duration::ZERO,
        };
        let err = guarded_create(&state, "Alpha.md", "[[新笔记]]", time_limited)
            .expect_err("时长上限必须 fail-closed");
        assert_eq!(err.code, "wikilink_create_failed");
        assert_eq!(tree_snapshot(&vault.path()), before);
    }

    /// 目录读取失败不得被当成「零候选」。
    #[cfg(unix)]
    #[test]
    fn wikilink_create_fails_closed_when_directory_unreadable() {
        use std::os::unix::fs::PermissionsExt;

        let vault = TempVault::new("create-unreadable");
        write_files(
            &vault,
            &[
                ("Alpha.md", "# Alpha\n"),
                ("locked/Note.md", "# 读不到的目录\n"),
            ],
        );
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());
        let locked = vault.path().join("locked");
        let original = std::fs::metadata(&locked).expect("metadata").permissions();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000))
            .expect("chmod 000");
        if std::fs::read_dir(&locked).is_ok() {
            // root 身份下 000 目录照样可读：这条判据在本机不可构造，跳过而不是假红。
            std::fs::set_permissions(&locked, original).expect("restore mode");
            return;
        }
        let result = guarded_create(
            &state,
            "Alpha.md",
            "[[新笔记]]",
            fs_io::ProbeBudget::default(),
        );
        std::fs::set_permissions(&locked, original).expect("restore mode");

        let err = result.expect_err("目录读取失败必须 fail-closed");
        assert_eq!(err.code, "wikilink_create_failed");
        assert_eq!(tree_snapshot(&vault.path()), before, "不得建文件");
    }

    /// hidden 档子树不是候选来源：`.git/Note.md` 不与 `[[Note]]` 冲突。
    #[test]
    fn wikilink_create_ignores_hidden_subtree() {
        let vault = TempVault::new("create-hidden");
        write_files(
            &vault,
            &[
                ("Alpha.md", "# Alpha\n"),
                (".git/Note.md", "# 工具目录\n"),
                (".DS_Store", "hidden"),
            ],
        );
        let state = state_with_vault(&vault, &[]);

        let created = guarded_create(
            &state,
            "Alpha.md",
            "[[Note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect("hidden 档条目不应构成冲突");
        assert_eq!(created.created, "Note.md");
        assert_eq!(
            std::fs::read_to_string(vault.path().join(".git/Note.md")).expect("read"),
            "# 工具目录\n",
            "既有文件零改动"
        );
    }

    /// 索引过期：目标文件在提交后落到磁盘（图里没有）——探测发现它，报已有而非覆盖。
    #[test]
    fn wikilink_create_rejects_target_planted_after_index_built() {
        let vault = TempVault::new("create-stale-target");
        write_files(&vault, &[("Alpha.md", "# Alpha\n")]);
        let state = state_with_vault(&vault, &[]);
        let occupied = vault.path().join("Note.md");
        std::fs::write(&occupied, "既有内容").expect("plant stale file");

        let err = guarded_create(
            &state,
            "Alpha.md",
            "[[Note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect_err("磁盘上已存在的目标必须拒绝");
        assert_eq!(err.code, "wikilink_target_exists");
        assert_eq!(
            std::fs::read_to_string(&occupied).expect("read"),
            "既有内容",
            "MUST NOT 覆盖既有文件"
        );
    }

    /// 符号链接目录不跟随：链接目标里的同名笔记不构成冲突，也不产生外部访问。
    #[cfg(unix)]
    #[test]
    fn wikilink_create_does_not_follow_symlink_directory() {
        use std::os::unix::fs::symlink;

        let vault = TempVault::new("create-symlink-dir");
        let outside = TempVault::new("create-symlink-dir-outside");
        std::fs::write(outside.path().join("Note.md"), "# 库外\n").expect("write outside");
        write_files(&vault, &[("Alpha.md", "# Alpha\n")]);
        symlink(outside.path(), vault.path().join("linkdir")).expect("plant symlink");
        let state = state_with_vault(&vault, &[]);

        let created = guarded_create(
            &state,
            "Alpha.md",
            "[[Note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect("不跟随的符号链接目录不参与候选");
        assert_eq!(created.created, "Note.md");
        assert_eq!(
            std::fs::read_to_string(outside.path().join("Note.md")).expect("read"),
            "# 库外\n",
            "链接目标零改动"
        );
    }

    /// 符号链接文件自身可构成冲突（按非目录候选参与匹配）。
    #[cfg(unix)]
    #[test]
    fn wikilink_create_symlink_file_counts_as_conflict() {
        use std::os::unix::fs::symlink;

        let vault = TempVault::new("create-symlink-file");
        let outside = TempVault::new("create-symlink-file-outside");
        std::fs::write(outside.path().join("target.md"), "# 库外\n").expect("write outside");
        write_files(&vault, &[("Alpha.md", "# Alpha\n")]);
        symlink(
            outside.path().join("target.md"),
            vault.path().join("Note.md"),
        )
        .expect("plant symlink");
        let state = state_with_vault(&vault, &[]);
        let before = tree_snapshot(&vault.path());

        let err = guarded_create(
            &state,
            "Alpha.md",
            "[[Note]]",
            fs_io::ProbeBudget::default(),
        )
        .expect_err("符号链接文件必须构成冲突");
        assert_eq!(err.code, "wikilink_target_exists");
        assert_eq!(tree_snapshot(&vault.path()), before);
    }

    /// 探测期间 vault 代际变化（同 vault 重开 / 切到不同 vault）：最终对账拒绝，两个根都零误写。
    #[test]
    fn wikilink_create_rejects_when_vault_generation_changes() {
        let a = TempVault::new("create-generation-a");
        write_files(&a, &[("Alpha.md", "# Alpha\n")]);
        let b = TempVault::new("create-generation-b");
        write_files(&b, &[("Alpha.md", "# Beta\n")]);

        let state = state_with_vault(&a, &[]);
        let before_a = tree_snapshot(&a.path());
        let (root, generation) = {
            let inner = state.inner.lock().expect("vault state poisoned");
            (
                inner.vault.as_ref().expect("open").root.clone(),
                inner.generation,
            )
        };

        // 同 vault 重开：世代 +1
        assert!(commit_vault_open(&state, prepared_with_rules(&a, &[])));
        let err =
            finish_create_in_same_generation(&state, &root, generation, "Alpha.md", "[[Note]]")
                .expect_err("世代变化必须拒绝");
        assert_eq!(err.code, "wikilink_create_failed");
        assert_eq!(tree_snapshot(&a.path()), before_a, "不得误写");

        // 切到不同 vault：同样拒绝，两个根都零误写
        let before_b = tree_snapshot(&b.path());
        let (root, generation) = {
            let inner = state.inner.lock().expect("vault state poisoned");
            (
                inner.vault.as_ref().expect("open").root.clone(),
                inner.generation,
            )
        };
        assert!(commit_vault_open(&state, prepared_with_rules(&b, &[])));
        let err =
            finish_create_in_same_generation(&state, &root, generation, "Alpha.md", "[[Note]]")
                .expect_err("vault 切换必须拒绝");
        assert_eq!(err.code, "wikilink_create_failed");
        assert_eq!(tree_snapshot(&b.path()), before_b, "新 vault 不得误写");
        assert_eq!(tree_snapshot(&a.path()), before_a, "旧 vault 不得误写");
    }
}
