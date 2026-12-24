//! Harness 对话运行时（change add-harness-probe，ADR 0007 探针的 Rust core）。
//!
//! 分层与既有纪律：
//! - 面板（m303）只消费事件与 `harness_state` 快照，本会话状态全部在 Rust、绑定 vault
//!   （design §2）：内存态一个 vault 一个活跃会话（sessions 按 vault 键控、resume 铸新 id
//!   替换槽位），切 vault 切换、切回恢复、关 vault 丢弃、app 重启清空；盘上按 vault 分目录
//!   留存多份历史会话 JSONL、浮层可切换 / 新建 / 恢复（M433）；webview 重载经 `harness_state`
//!   恢复渲染。**无人值守运行例外**（change add-cron-runtime-daemon §6.2）：`run-then-notify` /
//!   `silent-run` 在 [`Runtime::isolated`] 的独立实例上跑（运行槽位），与交互会话槽位物理分离
//!   ——事件不发往面板，终态由 `cron:run_finished` 回执。
//! - LLM 调用与 SSE 解析在专线程（`lumir-harness-llm`，ADR 0002 §6 热路径隔离），
//!   keypress-to-paint 零新增。
//! - IPC 边界走 JSON String（M302 纪律：命令返回值不为此新增 ts-rs 类型）；
//!   唯一例外是恢复命令的返回 [`session::SessionResumeInfo`]（reshape-harness-session-
//!   recording：前端恢复 mission 的依赖契约，随实现同 PR 导出）。
//! - 工具执行层抽象为「工具名 + JSON 参数 → JSON 结果」注册表（ADR 0007 Decision 3 留口，
//!   未来 headless CLI 后端翻译成同一中间表示即可接入，面板零改动）。
//!
//! 子模块：
//! - [`session`]：会话（messages、usage、pending approval、JSONL 句柄）、恢复返回类型
//!   与 vault → 会话映射
//! - [`context`]：系统上下文装配（固定身份段 + AGENTS.md 三层 + Skill 索引）与 Skill 双根发现
//! - [`llm`]：provider 预设表、OpenAI Responses API client（reqwest blocking + SSE）、mock provider
//! - [`tools`]：9 件 vault 操作工具（+ 编排 / 调度工具）的定义与执行
//! - [`permissions`]：六层权限判定流程（命令规则 forbid > 路径策略 > vault 内写重定向 > 必问人 > 免审执行 >
//!   越界动作按档位处理）与 cli_run 命令分类；[`command_rules`]：必审命令规则；[`review`] /
//!   [`review_gate`]：审查模型与它的接线
//! - [`approval`]：批准闸的挂起请求结构
//! - [`diff`]：edits → unified diff 预览
//! - [`jsonl`]：会话留存（配置目录，append-only，MUST NOT 写入 vault）
//! - [`draft`]：composer 草稿 sidecar（配置目录 `harness/drafts/<vault 稳定 id>.json`，
//!   按 vault 一份；MUST NOT 触碰 vault）
//! - [`agents`]：子代理定义文件（两作用域扫描、frontmatter 校验、优先级、内建 `explore`、清单）
//! - [`run`]：运行公共层（`RunSpec` / `RunContext`；交互槽位的 `SessionContext` 实现）
//! - [`subagents`]：子运行引擎与中枢（`ChildContext`、三重闸、resume 保留表、后台通知与自动唤醒）
//! - [`scheduler`]：并发与唤醒调度原语（provider 请求闸、会话级并发许可、链闸常量）
//! - [`turn`]：工具循环编排（上下文注入、多轮往返、loop_max、自动压缩、超限重试）
//! - [`events`]：`harness:event` 九类事件载荷（与 m303 面板共用的钉死契约）
//! - [`thinking`]：思考程度档位／provider 能力与请求映射、reasoning 展示文本提取（M362）

pub mod agents;
pub mod anthropic;
pub mod approval;
pub mod attachments;
pub mod command_rules;
pub mod context;
pub mod diff;
pub mod draft;
pub mod events;
pub mod jsonl;
pub mod llm;
pub mod permissions;
pub mod plan;
pub mod review;
pub mod review_gate;
pub mod run;
pub mod sandbox;
pub mod sandbox_spec;
pub mod scheduler;
pub mod session;
pub mod subagents;
pub mod thinking;
pub mod title;
pub mod tools;
pub mod turn;
pub mod web;

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, Weak};

use tauri::Manager;

use crate::commands::CommandError;
use crate::config::{self, HarnessConfig};
use crate::fs_io::IgnorePolicy;

/// 当前 vault 的运行时作用域：根 + 装载时编译的忽略规则表。
///
/// 由 command 层（`lib.rs` 注册处解析 `commands::VaultState`）解析后传进来——本模块
/// 不直接依赖 tauri 的 State 类型，工具循环与单测拿到的都是这个纯数据作用域
/// （ADR 0002 §7：核心数据结构不耦合 UI 层）。
#[derive(Clone)]
pub struct VaultScope {
    pub root: PathBuf,
    pub policy: IgnorePolicy,
    /// vault 稳定 id（注册表 id，`vault-<pid>-<n>`）：会话留存目录名（`sessions/<id>/`）。
    /// 已打开的 vault 恒有它（`reconcile_vault` 是登记点），故会话写入路径没有「id 缺失」分支。
    pub vault_id: String,
    /// 会话寻址（change harness-multisession-dec16）：`Some(token)` = 钉住逻辑会话令牌
    /// （`Session::subagent_token`）；`None` = 该 vault 的**当前会话**。轮次线程、子代理中枢
    /// 与前端命令都钉令牌，切走当前会话不会让它们漂到别的会话上。
    pub session: Option<u64>,
}

impl VaultScope {
    /// 钉住会话令牌的副本。
    pub fn pinned(&self, token: u64) -> VaultScope {
        let mut scope = self.clone();
        scope.session = Some(token);
        scope
    }

    /// 会话映射的键：vault 根路径字符串。**归属判据用它，不是目录名**——同一 vault 的两种
    /// 路径拼写仍各成一个会话（M312 不修，见 design §3）。
    pub fn key(&self) -> String {
        self.root.display().to_string()
    }
}

/// 会话表的寻址（change harness-multisession-dec16 design D1 / D2）：**当前会话住在键 `root`**，
/// 后台会话住在 `root#<令牌>`。未钉令牌的 scope（`session: None`）永远指当前会话——既有单会话
/// 代码路径与测试因此不变；钉了令牌的 scope（轮次线程、前端命令）先看当前会话的令牌是否吻合，
/// 不吻合再找后台键。切走当前会话 = 把在途会话从 `root` 挪到 `root#<令牌>`，线程钉的令牌照旧可达。
pub(crate) trait SessionTable {
    fn key_of(&self, scope: &VaultScope) -> SessionKey;
    fn find(&self, scope: &VaultScope) -> Option<&session::Session>;
    fn find_mut(&mut self, scope: &VaultScope) -> Option<&mut session::Session>;
}

/// 会话表的键（结构化，不拼字符串前缀——`root#令牌` 的字符串形态会让「以 `#` 结尾的另一个 vault
/// 根」与后台键混淆）：`token = None` 是该 vault 的**当前会话**，`Some` 是后台会话。
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct SessionKey {
    pub(crate) root: String,
    pub(crate) token: Option<u64>,
}

impl SessionKey {
    pub(crate) fn current(root: &str) -> Self {
        Self {
            root: root.to_string(),
            token: None,
        }
    }
    pub(crate) fn background(root: &str, token: u64) -> Self {
        Self {
            root: root.to_string(),
            token: Some(token),
        }
    }
}

impl SessionTable for HashMap<SessionKey, session::Session> {
    fn key_of(&self, scope: &VaultScope) -> SessionKey {
        let root = scope.key();
        let current = SessionKey::current(&root);
        match scope.session {
            None => current,
            Some(token) => {
                if self.get(&current).map(|s| s.subagent_token()) == Some(token) {
                    current
                } else {
                    SessionKey::background(&root, token)
                }
            }
        }
    }
    fn find(&self, scope: &VaultScope) -> Option<&session::Session> {
        let key = self.key_of(scope);
        self.get(&key)
    }
    fn find_mut(&mut self, scope: &VaultScope) -> Option<&mut session::Session> {
        let key = self.key_of(scope);
        self.get_mut(&key)
    }
}

/// 当前会话让位（design D2）：在途 / 排队 / 待批的转后台继续跑，空闲的像从前一样退出内存。
fn demote_current(sessions: &mut HashMap<SessionKey, session::Session>, root: &str) -> bool {
    match sessions.remove(&SessionKey::current(root)) {
        Some(old) => {
            if old.is_busy() {
                let key = SessionKey::background(root, old.subagent_token());
                sessions.insert(key, old);
            }
            true
        }
        None => false,
    }
}

/// 找后台会话：按令牌（`live-<令牌>` 行）或按它持有的已发布文件 id。
fn find_background(
    sessions: &mut HashMap<SessionKey, session::Session>,
    root: &str,
    live_token: Option<u64>,
    session_id: &str,
) -> Option<SessionKey> {
    if let Some(token) = live_token {
        let key = SessionKey::background(root, token);
        return sessions.contains_key(&key).then_some(key);
    }
    for (key, s) in sessions.iter_mut() {
        if key.root == root
            && key.token.is_some()
            && jsonl::JsonlWriter::session_id_from_path(s.jsonl().path()).as_deref()
                == Some(session_id)
        {
            return Some(key.clone());
        }
    }
    None
}

/// Harness 运行时状态（tauri managed state）：vault → 会话映射 + 全局限量。
///
/// `Clone` 是给工具循环专线程用的（`Arc` 共享同一份会话表，线程内照旧经 `Mutex` 访问）。
#[derive(Clone)]
pub struct Runtime {
    inner: Arc<RuntimeInner>,
}

struct RuntimeInner {
    sessions: Mutex<HashMap<SessionKey, session::Session>>,
    /// 「新会话」重置后，下一次建立该 vault 会话时的 `opened_from`（reset）——
    /// 文件边界口径：重置 = 旧文件封闭 + 新文件首行 opened_from=reset。懒建立语义不变
    /// （重置本身不建会话），故用这个挂起映射衔接（键随会话建立移除）。
    pending_open: Mutex<HashMap<String, &'static str>>,
    /// 批准请求 id 的单调序号（`ap-<n>`，进程内唯一即可）。
    approval_seq: AtomicU64,
    /// 无人值守运行槽（change add-cron-runtime-daemon §6.2）：`run-then-notify` / `silent-run`
    /// 每次运行在**独立的 Runtime 实例**上跑——会话表与交互槽位物理分离，事件不发往面板
    /// （transcript 因此不可能被后台运行污染），终态记录在 `terminal` 供回执使用。
    isolated: bool,
    /// 本轮运行的终态（仅 isolated 实例记录）：`done` / `error` / `aborted` 三类的最后一次。
    terminal: Mutex<Option<TurnTerminal>>,
    /// 在途运行的契约工具白名单（`RunSpec.tool_policy`，按 vault 键控）：`start_turn` 在
    /// 拿到 busy 之后写入、`release_turn` 清掉；`SessionContext` 构造时读取一次。
    /// 交互路径没有交接契约 ⇒ 该 vault 无条目 ⇒ 完整注册表。
    tool_policies: Mutex<HashMap<String, run::ToolPolicy>>,
    /// 留存健康跃迁的事件出口（change add-persistence-health-status-nov23 design §4.5）：
    /// 写失败可能发生在轮次之外（批准 / 标题 / 继承 / 恢复），因此出口挂在 Runtime 而不是轮次
    /// 私有的 `TauriEventSink` 上。`lib.rs` 在 setup 里装配；隔离运行（`Runtime::isolated()`）
    /// 不装配——健康只进日志，不向面板呈现。`None` = 无面板可发（测试 / 运行槽）。
    persistence_forward: Mutex<Option<Arc<dyn events::EventSink>>>,
    /// 预取的一次 provider 请求许可（change add-cron-cross-vault-run-dec21）：无人值守运行
    /// 起跑前按 `cron::UNATTENDED_PROVIDER_WAIT` 等到的那一枚，交给本次运行的**第一个** provider
    /// 请求消费（`SessionContext::request_permit` 取走它）；之后的请求照常走闸。运行实例随运行
    /// 结束回收，未被消费的许可随之归还——不会永久占住一个名额。
    initial_permit: Mutex<Option<scheduler::RequestPermit>>,
}

/// 一次运行的终态读数（`cron_run_finished` 回执的素材）：成功与否只由 turn 的终态事件决定，
/// 不从会话字符串或摘要猜（REVIEW.md「同一语义两处真源」条）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnTerminal {
    pub ok: bool,
    /// 失败时的错误码（`error` 事件的 code；`aborted` 记 `aborted`）。
    pub error: Option<String>,
}

/// [`Runtime`] 的弱引用（change add-harness-subagents 评审 r1 P1-1）：子运行中枢与事件
/// 出口挂在会话上，而会话又在 Runtime 里——中枢若持强 Runtime 就形成
/// `RuntimeInner.sessions → Session.subagent_hub → HubInner → RuntimeInner` 的引用环，
/// cron 的每次独立 `Runtime::isolated()` 运行结束后都无法回收。中枢只持弱引用：
/// 运行实例结束后 upgrade 失败，唤醒调度与收尾自然停摆。
#[derive(Clone)]
pub(crate) struct WeakRuntime {
    inner: Weak<RuntimeInner>,
}

impl Runtime {
    /// 见 [`WeakRuntime`]。只有需要在会话生命周期之外继续工作的持有方（子运行中枢 /
    /// 终态 sink）才该降级；其余调用方照旧持有 `Runtime` 克隆。
    pub(crate) fn downgrade(&self) -> WeakRuntime {
        WeakRuntime {
            inner: Arc::downgrade(&self.inner),
        }
    }
}

impl WeakRuntime {
    pub(crate) fn upgrade(&self) -> Option<Runtime> {
        self.inner.upgrade().map(|inner| Runtime { inner })
    }

    /// 运行实例已不存在时按无人值守处理（不参与唤醒）。
    pub(crate) fn is_isolated(&self) -> bool {
        self.upgrade()
            .map(|runtime| runtime.is_isolated())
            .unwrap_or(true)
    }

    pub(crate) fn with_session<R>(
        &self,
        scope: &VaultScope,
        f: impl FnOnce(&mut session::Session) -> R,
    ) -> Result<R, CommandError> {
        match self.upgrade() {
            Some(runtime) => runtime.with_session(scope, f),
            None => Err(CommandError::new(
                "harness_no_session",
                "运行实例已结束，会话不可用",
            )),
        }
    }

    /// 测试专用：sessions 锁是否正被持有（评审 P2-4 的证伪探针——emit 回调里调用它，
    /// 若为 true 就说明事件发送仍在全局 Session 锁内）。
    #[cfg(test)]
    pub(crate) fn sessions_lock_contended(&self) -> bool {
        self.upgrade()
            .map(|runtime| runtime.sessions_lock_contended())
            .unwrap_or(false)
    }
}

impl Default for Runtime {
    fn default() -> Self {
        Self {
            inner: Arc::new(RuntimeInner {
                sessions: Mutex::new(HashMap::new()),
                pending_open: Mutex::new(HashMap::new()),
                approval_seq: AtomicU64::new(0),
                isolated: false,
                terminal: Mutex::new(None),
                tool_policies: Mutex::new(HashMap::new()),
                persistence_forward: Mutex::new(None),
                initial_permit: Mutex::new(None),
            }),
        }
    }
}

impl Runtime {
    /// 无人值守运行槽的运行时实例（design §6.2 的「等价的独立运行时实例」）：与交互槽位
    /// 的会话表完全分离，`turn::run_turn` 在它上面不发 `harness:event`、只记录终态。
    pub fn isolated() -> Self {
        let mut runtime = Self::default();
        if let Some(inner) = Arc::get_mut(&mut runtime.inner) {
            inner.isolated = true;
        }
        runtime
    }

    /// 是否无人值守运行槽：`run_turn` 据此选择静默 sink；`SessionContext::approval_policy`
    /// 据此判 `RejectUnavailable`（`gated_execute` 在生成预览之前短路中止本运行）。
    pub fn is_isolated(&self) -> bool {
        self.inner.isolated
    }

    /// 挂上本次运行的预取 provider 许可（见 `RuntimeInner::initial_permit`）。
    pub(crate) fn set_initial_permit(&self, permit: scheduler::RequestPermit) {
        *self
            .inner
            .initial_permit
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(permit);
    }

    /// 取走预取的 provider 许可（没有即 `None`，调用方照常走闸）。
    pub(crate) fn take_initial_permit(&self) -> Option<scheduler::RequestPermit> {
        self.inner
            .initial_permit
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
    }

    /// 装配留存健康的事件出口（`lib.rs` setup 在 `.manage(Runtime::default())` 之后调用一次）。
    /// 隔离运行不调用：`Runtime::isolated()` 的 forward 恒为 `None`，健康只进诊断日志。
    pub fn attach_persistence_forward(&self, sink: Arc<dyn events::EventSink>) {
        *self
            .inner
            .persistence_forward
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(sink);
    }

    /// 给某个 vault 的会话留存建健康上报口：每次跃迁发一条带 vault 信封的 `persistence` 事件。
    ///
    /// 出口的唯一装配点是这里——`jsonl.rs` 只拿到一个回调，不依赖 tauri / AppHandle
    /// （ADR 0002 §7）。隔离运行恒返回 `None`（健康只进日志，不向面板呈现）。
    pub(crate) fn persistence_reporter(
        &self,
        scope: &VaultScope,
    ) -> Option<jsonl::PersistenceReporter> {
        if self.is_isolated() {
            return None;
        }
        let sink = self
            .inner
            .persistence_forward
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()?;
        let vault = scope.key();
        Some(Arc::new(move |health: &jsonl::PersistenceHealth| {
            let mut payload = events::persistence(health);
            events::stamp_vault(&mut payload, &vault);
            sink.emit(payload);
        }))
    }

    /// 记录本轮终态（`turn::run_turn` 的 sink 在 `done` / `error` / `aborted` 时调用）。
    /// 只保留最后一次：终态事件在一轮里至多出现一次（本方法对重复调用幂等覆盖）。
    pub fn record_terminal(&self, terminal: TurnTerminal) {
        *self
            .inner
            .terminal
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(terminal);
    }

    /// 取走本轮终态（运行线程在 `run_turn` 返回后调用一次）。
    pub fn take_terminal(&self) -> Option<TurnTerminal> {
        self.inner
            .terminal
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
    }

    /// 挂上本轮运行的工具白名单（`RunSpec.tool_policy`，change add-harness-subagents
    /// design §2.1 的运行契约值）：`start_turn` 在拿到 busy 之后写入，`release_turn` 清掉。
    /// `SessionContext` 构造时读一次——回合内工具集不随契约变化漂移。
    pub(crate) fn set_tool_policy(&self, scope: &VaultScope, policy: run::ToolPolicy) {
        self.inner
            .tool_policies
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(scope.key(), policy);
    }

    /// 当前在途运行的契约白名单；`None` = 交互路径（没有交接契约，暴露完整注册表）。
    pub(crate) fn tool_policy(&self, scope: &VaultScope) -> Option<run::ToolPolicy> {
        self.inner
            .tool_policies
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&scope.key())
            .cloned()
    }

    /// 本 vault 的驻留会话（当前 + 后台）：给会话清单标注令牌，并为「文件尚未发布的在途 / 排队
    /// 会话」补行（design D5）。只读，不写盘。
    pub fn residents(&self, scope: &VaultScope) -> Vec<Resident> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let root = scope.key();
        let mut out = Vec::new();
        for (key, s) in sessions.iter_mut() {
            if key.root != root {
                continue;
            }
            let file_id = jsonl::JsonlWriter::session_id_from_path(s.jsonl().path())
                .filter(|_| s.jsonl().path().exists());
            let first_user_text = s
                .panel()
                .iter()
                .find(|m| m.role == "user")
                .and_then(|m| m.text.clone());
            out.push(Resident {
                token: s.subagent_token(),
                file_id,
                busy: s.is_busy(),
                waiting: s.pending_count(),
                is_current: key.token.is_none(),
                title: s.title().map(str::to_string),
                first_user_text,
            });
        }
        out
    }

    /// 作用域所指会话的逻辑令牌（无会话 = `None`）。
    pub fn session_token_of(&self, scope: &VaultScope) -> Option<u64> {
        let sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        sessions.find(scope).map(|s| s.subagent_token())
    }

    /// 当前 vault 会话的留存 session id（运行回执的 `session_id`）：取自 JSONL 文件名——
    /// 与恢复 / 删除同一口径，不另维护第二份映射。
    pub fn current_session_id(&self, scope: &VaultScope) -> Option<String> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        sessions
            .find_mut(scope)
            .and_then(|session| jsonl::JsonlWriter::session_id_from_path(session.jsonl().path()))
    }
    fn next_approval_id(&self) -> String {
        format!(
            "ap-{}",
            self.inner
                .approval_seq
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
        )
    }

    /// 占用当前 vault 的会话并开始一轮对话（`harness_send` 专用）：会话不存在则建立
    /// （首次装配系统上下文 + 打开 JSONL 句柄），已 busy 则拒绝——一轮一次，批准闸期间
    /// 会话被工具循环线程持有，第二个 send 必须得到明确错误而不是排队静默。
    ///
    /// 返回会话的逻辑令牌：调用侧据此把 scope **钉**到这个会话（`VaultScope::pinned`），之后切走
    /// 当前会话不会让轮次线程漂到别的会话上。钉了令牌的 scope 找不到会话 = `harness_session_unknown`
    /// （MUST NOT 回落到当前会话，也 MUST NOT 新建）。
    pub fn acquire_turn(
        &self,
        scope: &VaultScope,
        config: &HarnessConfig,
    ) -> Result<u64, CommandError> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        match sessions.find(scope) {
            Some(existing) => {
                if existing.is_busy() {
                    return Err(CommandError::new(
                        "harness_busy",
                        "对话正在处理中（或正等待批准），请等本轮结束后再发送",
                    ));
                }
            }
            None if scope.session.is_some() => return Err(session_unknown_error()),
            None => {}
        }
        let session = if scope.session.is_some() {
            sessions.find_mut(scope).expect("checked above")
        } else {
            ensure_session(&mut sessions, self, scope, config)?
        };
        session.begin_turn();
        // 新一轮复位上一轮的停止请求（中断标志不带进新轮；M348）。
        session.clear_abort();
        Ok(session.subagent_token())
    }

    /// 重试的原子守卫 + 取票（change add-harness-turn-retry-nov23 design §4.2）。
    ///
    /// 同一把锁内依次完成：无会话 → 忙 → 无失败 → 世代 / 轮次过期 → **vision 前置闸** →
    /// `input_len` 二道保险 → 取走 `failed`（消费，防重放）→ `begin_turn()`（推进世代、
    /// 置 Running、清 abort）。返回失败记录（含 `user_text`）；起线程失败时调用侧用
    /// [`Self::rollback_retry`] 放回。
    ///
    /// vision 闸 MUST 在消费 `failed` **之前**——拒绝时 `failed` 原样保留、零 provider 请求，
    /// 快照 `retry` 仍在，用户切回支持图片的模型后可再点。能力判据与 `harness_send` 的
    /// [`image_gate_error`] 同一实现（同一错误码），不另立第二套。
    pub fn begin_retry(
        &self,
        scope: &VaultScope,
        config: &HarnessConfig,
        turn: u64,
    ) -> Result<session::FailedTurn, CommandError> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let Some(session) = sessions.find_mut(scope) else {
            return Err(CommandError::new(
                "harness_no_session",
                "当前没有会话，无法重试",
            ));
        };
        if session.is_busy() {
            return Err(CommandError::new(
                "harness_busy",
                "对话正在处理中（或正等待批准），请等本轮结束后再重试",
            ));
        }
        let Some(failed) = session.failed().cloned() else {
            return Err(CommandError::new(
                "harness_no_failed_turn",
                "没有可重试的失败轮次（可能已发送新消息、开了新会话或恢复了历史会话）",
            ));
        };
        if turn != failed.turn || session.turn_seq() != failed.turn {
            return Err(CommandError::new(
                "harness_turn_stale",
                "这次失败已过期（会话已推进到新的轮次），请重新查看最新状态",
            ));
        }
        // vision 前置闸：读失败轮的 input（不是显示面），与发送路径同一判据、同一错误码。
        if let Some(error) = image_gate_error_for_input(session.input(), config) {
            return Err(error);
        }
        if session.input_len() != failed.input_len {
            return Err(CommandError::new(
                "harness_turn_stale",
                "这次失败已过期（会话历史已变化），请重新查看最新状态",
            ));
        }
        session.take_failed();
        session.begin_turn();
        session.clear_abort();
        Ok(failed)
    }

    /// 重试线程起不来时的回滚（`harness_retry` 的 `harness_thread_failed` 路径）：
    /// 放回 `failed`、回滚 `turn_seq`、`end_turn()`——一次瞬时资源失败不得把重试入口也吞掉。
    /// MUST 只用于「尚未起线程」的失败路径。
    pub fn rollback_retry(&self, scope: &VaultScope, failed: session::FailedTurn) {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(session) = sessions.find_mut(scope) {
            session.rollback_turn_seq(failed.turn);
            session.restore_failed(failed);
            session.end_turn();
        }
    }

    /// 设置当前 vault 会话的思考程度档位（`harness_set_thinking_effort` 的实现体，M362）。
    ///
    /// 会话不存在时**即时建立**（与 [`Self::acquire_turn`] 同一条建立路径）：面板一打开就可能
    /// 点思考 chip，而档位是**会话状态**——「写档位」不能依赖「用户已发过消息」。档位不写回
    /// 配置（Alex 2026-10-06 裁决点 1）；新建会话丢弃会话对象，档位随之回到默认 High。
    pub fn set_thinking_effort(
        &self,
        scope: &VaultScope,
        config: &HarnessConfig,
        effort: thinking::ThinkingEffort,
    ) -> Result<(), CommandError> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        ensure_session(&mut sessions, self, scope, config)?.set_thinking_effort(effort);
        Ok(())
    }

    /// 请求停止当前 vault 的在途轮次（M348，发送钮停止态点击；design §5「不再继续」）。
    /// 置中断标志 + 收回待决批准项（通道发 Withdrawn，批准闸等待线程随即醒来）；
    /// 实际的收口（已产出内容标注「已停止」、JSONL 记 turn_aborted、发 aborted 事件、
    /// 释放 busy）由工具循环线程在检查点完成，本命令不等待。
    /// 无在途轮次（已完成/从未开始）返回 `harness_not_running`——调用方（前端停止钩子）
    /// 据此知道「等终态事件即可」，不是异常。
    pub fn request_abort(&self, scope: &VaultScope) -> Result<(), CommandError> {
        // 先收回会话内的停止标志与待批项，**释放 sessions 锁之后**再把停止广播给子运行：
        // `broadcast_abort` 会读会话（`walk_stopped_by_user`），在锁内调用会自锁。
        // 前台 `task` 在父循环里同步 join，等不到父线程的下一个轮询点——因此必须在这里
        // 直接广播（design §12.4「前台 + 本回合起的后台」）。
        let hub = self.with_session(scope, |s| {
            if !s.is_busy() {
                return Err(CommandError::new(
                    "harness_not_running",
                    "当前没有正在进行的对话轮次",
                ));
            }
            s.request_abort();
            Ok(s.subagent_hub())
        })??;
        if let Some(hub) = hub {
            hub.broadcast_abort();
        }
        Ok(())
    }

    /// 一轮结束（含错误路径）：释放 busy。会话对象保留（消息历史是状态）。
    /// 本轮契约的工具白名单随 busy 一起撤销——它只描述在途运行，不得漏进下一次交互发送。
    ///
    /// **顺序即正确性**：先撤销白名单、再放 busy。反过来的话，两步之间同 vault 的新一轮可以
    /// `acquire_turn` 成功（busy 已清）并读到上一轮遗留的策略，把交互回合错误过滤成 cron 的
    /// 9 件工具。结束的回合不再需要策略；新的 cron 回合会在拿到 busy 后自行覆写。
    pub fn release_turn(&self, scope: &VaultScope) {
        {
            let mut policies = self
                .inner
                .tool_policies
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            policies.remove(&scope.key());
        }
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(s) = sessions.find_mut(scope) {
            s.end_turn();
        }
    }

    /// 挂一个批准请求进当前会话（工具循环线程在锁内调用），返回请求 id。
    pub fn park_approval(
        &self,
        scope: &VaultScope,
        request: approval::ApprovalRequest,
    ) -> Result<String, CommandError> {
        let id = self.next_approval_id();
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let session = sessions
            .find_mut(scope)
            .ok_or_else(|| CommandError::new("harness_no_session", "会话已不存在，批准请求失效"))?;
        session.park_approval(request.with_id(id.clone()));
        Ok(id)
    }

    /// 对当前会话做可变操作；无会话返回 `harness_no_session`。
    /// 闭包返回普通值，结果包成 `Ok`——只有「无会话」一个错误源。
    pub fn with_session<R>(
        &self,
        scope: &VaultScope,
        f: impl FnOnce(&mut session::Session) -> R,
    ) -> Result<R, CommandError> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let session = sessions.find_mut(scope).ok_or_else(|| {
            if scope.session.is_some() {
                session_unknown_error()
            } else {
                CommandError::new("harness_no_session", "当前 vault 还没有对话会话")
            }
        })?;
        // 健康跃迁只入队；**释放 sessions 锁之后**才交给 reporter（design §4.5）。
        let transitions = session.jsonl().transitions();
        let result = f(session);
        drop(sessions);
        transitions.flush();
        Ok(result)
    }

    /// 测试专用：sessions 锁是否正被持有（`try_lock` 的 WouldBlock 判据）。
    #[cfg(test)]
    pub(crate) fn sessions_lock_contended(&self) -> bool {
        matches!(
            self.inner.sessions.try_lock(),
            Err(std::sync::TryLockError::WouldBlock)
        )
    }

    /// 当前 vault 的会话快照（`harness_state` 用）：无会话时空态（面板宽容解析）。
    ///
    /// 思考能力标记按当前 provider + model 从配置 schema 现算（`HarnessConfig::effort_supported`，
    /// M373：能力表 = `providers.<id>.models` 的逐模型声明）——能力是环境属性、与有没有会话
    /// 无关，空态也要给对（见 `StateSnapshot::empty` 的注释）。
    pub fn snapshot(&self, scope: &VaultScope, config: &HarnessConfig) -> session::StateSnapshot {
        let supported = config.effort_supported(&config.provider, llm::active_model(config));
        let sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        match sessions.find(scope) {
            Some(s) => s.snapshot(config.warn_ctx_pct, supported),
            None => session::StateSnapshot::empty(&scope.key(), config.warn_ctx_pct, supported),
        }
    }

    /// 测试读：作用域所指会话是否占用（无会话 = 不 busy）。
    #[cfg(test)]
    fn session_busy(&self, scope: &VaultScope) -> bool {
        let sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        sessions.find(scope).map(|s| s.is_busy()).unwrap_or(false)
    }

    fn guard_unpublished_replacement(&self, scope: &VaultScope) -> Result<(), CommandError> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let Some(session) = sessions.find_mut(scope) else {
            return Ok(());
        };
        // 在途 / 排队 / 待批的当前会话切走时转后台，缓冲随会话保留，不需要这道守卫。
        if session.is_busy() || !session.jsonl().has_unpublished_history() {
            return Ok(());
        }
        let transitions = session.jsonl().transitions();
        session.jsonl().try_publish_pending();
        let unpublished = session.jsonl().has_unpublished_history();
        drop(sessions);
        transitions.flush();
        if unpublished {
            return Err(CommandError::new(
                "harness_persistence_unpublished",
                "对话暂未保存，不能切换或新建会话；请先检查磁盘空间与目录权限后重试",
            ));
        }
        Ok(())
    }

    /// 「新会话」（`harness_new_session` 的实现体，命令层只解析 scope）。
    ///
    /// 无会话（从未提问 / 刚重置）时目标状态已成立，平凡成功；busy 返回 `harness_busy`。
    /// 已激活且仍未发布的恢复批次若再次发布失败，则返回
    /// `harness_persistence_unpublished`，当前会话与缓冲保持不变。其余空闲调用结果恒为新空会话。
    ///
    /// 历史（M350）：旧实现用 `with_session` 探测 busy，无会话时被 `harness_no_session`
    /// 短路成错误——面板「New session → 报错 → 再点仍报错」的根因就是新建会话前恰好
    /// 还没有会话。故 busy 探测必须走 [`Self::session_busy`] 这条宽容路径，
    /// `with_session` 的语义保持不变（approve 等路径仍需 `harness_no_session`）。
    pub fn new_session(&self, scope: &VaultScope) -> Result<(), CommandError> {
        // 在途 / 排队 / 待批的会话不再拦「新会话」：它转后台继续跑（change harness-multisession-dec16）。
        self.reset_session(scope)
    }

    /// 「新会话」重置：丢弃旧会话对象（消息历史随之清空），下次访问按新会话装配
    /// （系统上下文重读 AGENTS.md / Skill 索引）。**留存是文件边界口径**：旧 JSONL 文件
    /// 封闭不再追加，下一次建立会话时开新文件、首行 `session_open.opened_from=reset`
    /// （挂起在 `pending_open`，保持懒建立语义：重置本身不建文件）。无会话时是空操作
    /// （幂等）。
    ///
    /// **思考程度档位随会话对象一起丢弃**（M362，Alex 裁决点 1「新会话回到默认」）——
    /// 档位是会话状态，不存在这里的第二个副本，故这一处 remove 就是重置的完整实现。
    pub fn reset_session(&self, scope: &VaultScope) -> Result<(), CommandError> {
        self.guard_unpublished_replacement(scope)?;
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        // 「新会话」永远作用于**当前会话**（住在键 root），与 scope 是否钉令牌无关。
        let root = scope.key();
        let existed = demote_current(&mut sessions, &root);
        drop(sessions);
        if existed {
            self.inner
                .pending_open
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(scope.key(), "reset");
        }
        Ok(())
    }

    /// 从留存文件恢复会话（`harness_resume_session` 的实现体）：只读源文件并重建内存会话，
    /// 查看阶段不建目录或文件；首次真实 `llm_request` 才发布 opened_from=restore 的新 JSONL。
    /// 当前文件与同源 pending 直切；真正切换时 busy 拒绝，未发布批次由统一守卫保护。
    ///
    /// **面板视角一并重建**（M398，design §6.2「面板（transcript）从灌回的 input 重建」）：
    /// 灌回的 wire 条目经 [`restored_panel_messages`] 映射成面板消息（user / assistant /
    /// tool，reasoning 明文挂其后的 assistant），既存进新会话的 `panel`（会话两份视角不漂，
    /// 快照重载后照旧渲染历史），也随 [`session::SessionResumeInfo`] 返回给前端一次重放。
    /// 中断标注（「已停止」/「已按你的消息转向」）同批从 `turn_aborted` /
    /// `turn_steer_interrupted` sidecar 投影到对应 assistant 行（[`restored_panel_marks`]），
    /// 并与恢复派生文件继承的 `panel_marks_seed` 种子合并（[`merged_panel_marks`]）——
    /// 全应用重启后与 live 同口径呈现，且跨任意跳数的恢复链存活（design §6）。
    pub fn resume_session(
        &self,
        scope: &VaultScope,
        config: &HarnessConfig,
        session_id: &str,
    ) -> Result<session::SessionResumeInfo, CommandError> {
        let live_token = session_id
            .strip_prefix("live-")
            .and_then(|rest| rest.parse::<u64>().ok());
        if live_token.is_none() && !jsonl::is_valid_session_id(session_id) {
            return Err(CommandError::new(
                "harness_session_invalid",
                format!("非法的 session id：{session_id}"),
            ));
        }
        // 换入后台会话（`live-<令牌>` 行 / 后台持有的文件）会让出当前会话：先过「未发布批次」守卫，
        // 与新会话 / 恢复历史同一道（design §3.7）——守卫要自己取 sessions 锁，所以必须在下面的锁之外。
        let will_swap = {
            let mut sessions = self
                .inner
                .sessions
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            find_background(&mut sessions, &scope.key(), live_token, session_id).is_some()
        };
        if will_swap {
            self.guard_unpublished_replacement(scope)?;
        }
        {
            let mut sessions = self
                .inner
                .sessions
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            let root = scope.key();
            let cur = SessionKey::current(&root);
            // 同一份已发布文件在内存里只允许一个会话持有（design D2）：命中后台会话就换入它，
            // 不 fork、不新增文件、不读源。
            if let Some(key) = find_background(&mut sessions, &root, live_token, session_id) {
                demote_current(&mut sessions, &root);
                let promoted = sessions.remove(&key).expect("just found");
                let info = session::SessionResumeInfo {
                    session_id: session_id.to_string(),
                    session_token: promoted.subagent_token(),
                    restored_items: 0,
                    messages: promoted.panel().to_vec(),
                    switched: true,
                    withdrawable: promoted.withdrawable(),
                };
                sessions.insert(cur, promoted);
                return Ok(info);
            }
            if let Some(token) = live_token {
                // 不在后台：已是当前会话 → 直切；否则令牌失效。
                if let Some(current) = sessions.get_mut(&cur) {
                    if current.subagent_token() == token {
                        return Ok(session::SessionResumeInfo {
                            session_id: session_id.to_string(),
                            session_token: token,
                            restored_items: 0,
                            messages: Vec::new(),
                            switched: false,
                            withdrawable: current.withdrawable(),
                        });
                    }
                }
                return Err(session_unknown_error());
            }
            if let Some(current) = sessions.get_mut(&cur) {
                let current_id = jsonl::JsonlWriter::session_id_from_path(current.jsonl().path());
                let same_pending = current.jsonl().pending_restore_source() == Some(session_id);
                if current_id.as_deref() == Some(session_id) || same_pending {
                    return Ok(session::SessionResumeInfo {
                        session_id: current_id.unwrap_or_else(|| session_id.to_string()),
                        session_token: current.subagent_token(),
                        restored_items: 0,
                        messages: Vec::new(),
                        switched: false,
                        withdrawable: current.withdrawable(),
                    });
                }
                // 在途 / 排队 / 待批的当前会话不拦恢复：它在下面转后台继续跑。
            }
        }
        // 恢复占用必须在**读取源文件之前**登记（与撤回的「检查派生 + 删除 A」共用一把栅栏锁）：
        // 否则独立 Runtime（cron 专用会话）可以先读完 A、撤回扫描看不到尚未发布的派生并删掉 A，
        // 随后这里仍发布携带被撤回上下文的派生文件（change add-harness-message-withdraw-nov26）。
        // 早期返回（读失败 / 跨 vault / 非法）时局部 guard 随即释放。
        let claim = session::claim_resume(session_id);
        let path = jsonl::vault_sessions_path(&scope.vault_id)?.join(format!("{session_id}.jsonl"));
        let file = jsonl::read_session_file(&path)?;
        let open = &file.session_open;
        if !session_belongs_to_scope(open, scope) {
            return Err(CommandError::new(
                "harness_session_vault_mismatch",
                "该会话留存属于另一个 vault，不能恢复到当前 vault",
            )
            .param("vault_root", open["vault_root"].to_string()));
        }
        let system = open["system"]
            .as_str()
            .ok_or_else(|| CommandError::new("harness_session_invalid", "session_open 缺 system"))?
            .to_string();
        // 源会话的有效标题（change add-session-auto-naming，design D7 的继承点之二）：有则随
        // 新文件的 `session_open` 之后写一条 `decision=inherit`，会话名在轮换后保持连续；源无
        // 标题记录时不写——恢复会灌回原始首条用户消息，回落名字与源会话一致。
        let inherited_title = jsonl::effective_title(&file.records);
        // 恢复入口：源文件里**最后一条会话轮次** llm_request——压缩调用是内部汇总
        // 调用（system 是压缩指令，与会话 system 不同），天然被这个判据排除。
        let conversation_requests: Vec<(usize, &serde_json::Value)> = file
            .records
            .iter()
            .enumerate()
            .filter(|(_, r)| r["kind"] == "llm_request")
            .filter(|(_, r)| r["request"]["system"].as_str() == Some(system.as_str()))
            .map(|(index, r)| (index, &r["request"]))
            .collect();
        let (messages, effort) = match conversation_requests.last() {
            Some((_, request)) => {
                let messages = request["messages"].as_array().cloned().ok_or_else(|| {
                    CommandError::new("harness_session_invalid", "llm_request 缺 messages")
                })?;
                // 思考档位取最后一条请求实际发出的值（params.thinking），回落首行声明。
                let effort = request["params"]["thinking"]
                    .as_str()
                    .and_then(|s| {
                        serde_json::from_value(serde_json::Value::String(s.to_string())).ok()
                    })
                    .or_else(|| serde_json::from_value(open["thinking"].clone()).ok())
                    .unwrap_or_default();
                (messages, effort)
            }
            // 撤回 fork 的 B 在首条真实请求之前只有 `withdraw_seed`（change
            // add-harness-message-withdraw-nov26）：前缀历史由它原样承载，恢复不能退化成空会话
            // （否则「撤回后切走再回来」会把保留下来的历史一起丢掉）。档位回落首行声明。
            None => (
                jsonl::withdraw_seed_messages(&file.records).unwrap_or_default(),
                serde_json::from_value(open["thinking"].clone()).unwrap_or_default(),
            ),
        };
        // 折叠末尾未入请求的响应（design §6.2 第 4 步）：锚点请求之后若还配对着一条
        // llm_response（会话最常见的结束形态——末轮答复后用户尚未再提问），把它折进
        // 灌回的 input——reasoning 回放项在前、assistant 消息项（M372 空正文跳过）、
        // tool_calls 的 function_call 项成组压尾（M360 项序）。带悬空调用的形态按原样
        // 灌回（响应未带、wire 里也无处可取输出项）——design 登记的边界口径。
        let mut restored = messages;
        // 灌回项的逐项归属（M460）：与 `restored` 同步增长、逐位对齐（先按锚点请求的
        // messages 归位，随后折叠进来的响应项各归该响应）。时间读数与「产出它的 response」
        // 同一次遍历派生；后者是全应用重启后的中断标注投影（change fix-harness-restart-marks-dec08）。
        let mut restored_origins = match conversation_requests.last() {
            Some((index, _)) => {
                restored_item_origins(&file.records, &file.record_ts, *index, &system)
            }
            None => Vec::new(),
        };
        if let Some((index, _)) = conversation_requests.last() {
            if let Some(response) = file
                .records
                .get(index + 1)
                .filter(|r| r["kind"] == "llm_response")
            {
                // D5（change add-harness-turn-retry-nov23）：带 `error` 的响应**不折叠**——
                // 半截正文 / 思考 / 工具调用都不进恢复后的 input 与面板。恢复结果停在失败前
                // 已完成的最后一项；错误行本身仍是 live 面，不由恢复重建。
                // 既有成功响应的折叠行为逐字节不变。
                let failed_response = response.get("error").is_some_and(|error| !error.is_null());
                if !failed_response {
                    // 折叠项的戳 = 这条响应的信封 ts（响应落盘时刻）；记录缺 ts 时记 None
                    //（前端不显示时间，不伪造读数）。产出响应 = `index + 1` 本身（折叠前提就是
                    // 锚点请求之后紧贴一条 `llm_response`），中断标注投影据此认出这一行。
                    let at = file.record_ts.get(index + 1).copied().flatten();
                    let folded = ItemOrigin {
                        response: Some(index + 1),
                        ts: at,
                    };
                    for item in session::assistant_item(
                        response["text"].as_str().unwrap_or(""),
                        response.get("reasoning"),
                    ) {
                        restored.push(item);
                        restored_origins.push(folded);
                    }
                    if let Some(calls) = response["tool_calls"].as_array() {
                        for call in calls {
                            restored.push(session::function_call_item(
                                call["id"].as_str().unwrap_or(""),
                                call["name"].as_str().unwrap_or(""),
                                call["arguments"].as_str().unwrap_or(""),
                            ));
                            restored_origins.push(folded);
                        }
                    }
                }
            }
        }
        // 读数重算（M526）：种子 = 源文件首行落账（链式恢复的增量基底；旧文件无键 ⇒ 零值）+
        // 其后会话轮次 usage 的累计（压缩调用是内部汇总调用，不计入）。快照与累计器一并灌进
        // 新会话——恢复后控制行/气泡显示源会话最近一次真实读数，后续累计接着重算值继续。
        // 窗口取当前配置的声明值（读数是投影，分母随现配置，与 live 侧每轮现算同口径）。
        let window = config.context_window(&config.provider, llm::active_model(config));
        let (usage_snapshot, cache_totals) = session::usage_from_records(
            &file.records,
            &system,
            window,
            session::usage_seed(&file.session_open),
        );
        // 子运行分桶重算（change add-harness-subagents design §9.2）：`subrun` sidecar 按模型
        // 归桶累加，种子来自源文件首行（链式恢复 / 压缩边界的桶从这里接上）。它是「父会话之外
        // 的用量」，MUST NOT 进上面的 ctx% / cache% 重算。
        let subrun_buckets = session::subrun_usage_from_records(
            &file.records,
            session::subrun_usage_seed(&file.session_open),
        );
        // 逐 run 终态汇总（M822）：恢复出的 `task` 行据它对账「启动信封里的 running」。
        // 种子来自源文件首行（链式恢复 / 压缩边界）：新文件没有旧 sidecar 时从种子接上。
        let subrun_runs = session::subrun_runs_from_records(
            &file.records,
            session::subrun_runs_seed(&file.session_open),
        );
        // 续写新文件：session_open 沿用源文件的装配事实（system 全文 + assembly 清单），
        // provider / model / thinking 记**当前**配置（后续请求实际使用的身份）；
        // opened_from=restore + restored_from=源会话 id（谱系链：这份会话恢复自哪份）。
        // 读数种子随之落账（usage + cache_totals）——这份文件再被恢复时从种子起算。
        let assembly = open
            .get("assembly")
            .cloned()
            .unwrap_or_else(|| serde_json::json!([]));
        let new_id = jsonl::new_session_id();
        let open_payload = serde_json::json!({
            "kind": "session_open",
            "session_id": new_id,
            "vault_root": scope.key(),
            "opened_from": "restore",
            "restored_from": session_id,
            "provider": config.provider,
            "model": llm::active_model(config),
            // wire 方言（与 [`session_open_payload`] 同一条读数）：续写文件记录当前配置的
            // 实际方言；源会话不带该键（旧文件）不影响恢复——恢复充分性只靠本文件的键。
            "wire_api": config.wire_api(),
            "thinking": effort,
            "system": system,
            "assembly": assembly,
            "usage": serde_json::to_value(usage_snapshot).unwrap_or_default(),
            "cache_totals": serde_json::to_value(cache_totals).unwrap_or_default(),
            // 子运行分桶种子（链式恢复用）：这份文件再被恢复时，桶从这里的值起算。
            "subrun_usage": serde_json::to_value(&subrun_buckets).unwrap_or_default(),
            // 逐 run 终态汇总种子（M822）：这份文件再被恢复时，`task` 行的终态真源不断档。
            "subrun_runs": serde_json::to_value(&subrun_runs).unwrap_or_default(),
        });
        // 面板视角重建（M398）：灌回的 input 项映射成面板消息，reasoning 明文挂其后的
        // assistant。先建好再 move `restored` 进会话。approval sidecar（kind=approval，
        // 批准的终态记录）按文件序收集，供工具行回填 decision——「已采纳 / 已拒绝」的
        // 可见性随恢复保留（M413）。
        let approvals: Vec<(String, String)> = file
            .records
            .iter()
            .filter(|r| r["kind"] == "approval")
            .filter_map(|r| {
                Some((
                    r["tool"].as_str()?.to_string(),
                    r["decision"].as_str()?.to_string(),
                ))
            })
            .collect();
        // 「已接纳投递、未被消费」的后台完成通知（change add-harness-subagents design §12.6.4；
        // 标记写在收敛入队时、早于上屏）：
        // 留存里的投递标记若未被任何 `llm_request.messages` 消费，就据标记 + `subrun`
        // sidecar 重建通知并上屏；它在这里直接进灌回的 input（用户下一次发言的请求里就带着
        // 它），MUST NOT 自动起回合——恢复不是收敛事件。标记同时复制进新文件，保证「重建
        // 后再次退出」仍可恢复。
        let restored_notices = subagents::restored_notices(&file.records);
        let restored_items = restored.len();
        // 全应用重启后的中断标注（change fix-harness-restart-marks-dec08）：继承种子（恢复派生
        // 文件的已恢复历史）∪ 本文件 sidecar 投影（本文件发生的轮次）——live 的「已停止」/
        // 「已按你的消息转向」因此跨任意次数重启存活；两者都没有时为空（不报错、不推断）。
        let marks = merged_panel_marks(&file.records, &system, &restored, &restored_origins);
        let (mut messages, user_panel_index, row_input) =
            restored_panel_messages_with_users(&restored, &restored_origins, &approvals, &marks);
        // 审查结论随恢复回到工具卡（`review` sidecar 按 call_id 配对，精确，不像 approval 靠次序）。
        apply_review_sidecars(&mut messages, &row_input, &restored, &file.records);
        // 恢复期重建撤回目标（change withdraw-restored-user-message-nov27）：在追加恢复通知
        // **之前**算——通知是系统注入的 user 项，不是用户发出去的那一句，永远不参与目标。
        let restored_target = restored_withdraw_target(&restored, &user_panel_index);
        for notice in &restored_notices {
            restored.push(session::user_item(&notice.text));
            // 通知是恢复期追加的 user 项：没有产出响应、也没有留存 ts（与 restored 保持逐位对齐）。
            restored_origins.push(ItemOrigin::default());
            messages.push(session::PanelMessage {
                role: "notice".into(),
                text: Some(subagents::notice_display_text(&notice.text)),
                summary: Some(notice.wake_batch.clone()),
                name: None,
                web_input: None,
                status: None,
                reasoning: None,
                decision: None,
                review: None,
                user_authored: false,
                ts: jsonl::unix_secs_now(),
            });
        }
        let mut initial_records = Vec::new();
        if let Some(title) = &inherited_title {
            initial_records.push(title::inherit_payload(title));
        }
        initial_records.extend(restored_notices.iter().map(|notice| {
            serde_json::json!({
                "kind": "notice_delivered",
                "run_ids": notice.run_ids,
                "wake_batch": notice.wake_batch,
                "shown_at": jsonl::unix_secs_now(),
            })
        }));
        // 跨链标注种子（change fix-harness-restart-marks-dec08）：把本恢复面合并后的标注
        // 写成新文件的一条记录，位置键 = 恢复项在「派生文件首条真实请求 messages 前缀」里的
        // 位置——派生文件再次被恢复时据此把标注接回同一行；逐跳重写即并集接力。
        if !marks.is_empty() {
            initial_records.push(jsonl::panel_marks_seed_payload(&marks));
        }
        let writer = jsonl::JsonlWriter::create_restore(
            &new_id,
            session_id,
            &scope.vault_id,
            &open_payload,
            initial_records,
            self.persistence_reporter(scope),
        )?;
        let mut new_session =
            session::Session::new(scope.root.clone(), system, restored, effort, writer);
        // 会话两份视角（input / panel）随同一个动作一起成立——不重建的话恢复出的会话面板为空，
        // 快照重载（webview reload / 切回）后历史照旧丢，与前端本次一次重放的内容也不一致。
        for message in messages.iter().cloned() {
            new_session.push_panel(message);
        }
        // 读数落种（M526）：恢复出的会话从源会话的最近一次真实读数接着显示/累计
        // （快照与累计器同源自上面的重算，事件/快照两条通道此后看到的与留存可推导值一致）。
        new_session.restore_usage(usage_snapshot, cache_totals);
        // 分桶落种与之同源（同一条「live 与留存可推导值一致」纪律）。
        new_session.restore_subrun_usage(subrun_buckets);
        new_session.restore_subrun_runs(subrun_runs);
        if let Some(title) = &inherited_title {
            new_session.set_title(Some(title.clone()));
        }
        new_session.attach_resume_claim(claim);
        if let Some(target) = restored_target {
            new_session.set_restored_withdraw_target(target);
        }
        let new_token = new_session.subagent_token();
        let withdrawable = new_session.withdrawable();
        self.guard_unpublished_replacement(scope)?;
        {
            let mut sessions = self
                .inner
                .sessions
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            let root = scope.key();
            demote_current(&mut sessions, &root);
            sessions.insert(SessionKey::current(&root), new_session);
        }
        self.inner
            .pending_open
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&scope.key());
        Ok(session::SessionResumeInfo {
            session_id: new_id,
            session_token: new_token,
            restored_items,
            messages,
            switched: true,
            withdrawable,
        })
    }

    /// 删除一份历史会话留存（`harness_delete_session` 的实现体，M406）：删的是**文件**
    ///（`sessions/<vault 稳定 id>/<id>.jsonl`）。活跃会话的当前留存拒删（`harness_session_active`——
    /// 它的 writer 还在往这份文件追加，删掉会让留存静默断流；压缩 / 恢复换过文件的，
    /// 旧文件可删）。文件已不存在按幂等成功处理（重复删除 / 竞态删除不是错误）。
    /// vault 归属校验与列举 / 恢复同一口径（[`session_belongs_to_scope`]）。
    pub fn delete_session(&self, scope: &VaultScope, session_id: &str) -> Result<(), CommandError> {
        if !jsonl::is_valid_session_id(session_id) {
            return Err(CommandError::new(
                "harness_session_invalid",
                format!("非法的 session id：{session_id}"),
            ));
        }
        // 活跃会话拒删先于落盘判读：比对当前会话 writer 的文件名（与 jsonl 的命名纪律同一条
        // 判据）。须在存在性判断**之前**——writer 是惰性的（create 只挂起 session_open，首条
        // record 才落盘），「活跃但尚无记录」的会话文件还不存在，走到幂等分支会误报成功。
        {
            let mut sessions = self
                .inner
                .sessions
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            // 当前会话与全部后台会话持有的文件都拒删（运行中 / 待批 / 排队 / 未读驻留）。
            let root = scope.key();
            let mut idle_background: Option<SessionKey> = None;
            for (key, active) in sessions.iter_mut() {
                if key.root != root {
                    continue;
                }
                let active_id = jsonl::JsonlWriter::session_id_from_path(active.jsonl().path());
                if active_id.as_deref() == Some(session_id) {
                    // 当前会话与在途 / 排队 / 待批的后台会话拒删；空闲的后台会话（完成未读 /
                    // 失败）可删——先让它退出内存，下面照常删文件。
                    if key.token.is_none() || active.is_busy() {
                        return Err(CommandError::new(
                            "harness_session_active",
                            "该会话正在进行中，不能删除",
                        ));
                    }
                    idle_background = Some(key.clone());
                }
            }
            if let Some(key) = idle_background {
                sessions.remove(&key);
            }
        }
        let path = jsonl::vault_sessions_dir(&scope.vault_id)?.join(format!("{session_id}.jsonl"));
        // 幂等：目标已不存在 = 删除已达成（重复点删除 / 外部清理），不算错误。
        if !path.exists() {
            return Ok(());
        }
        let file = jsonl::read_session_file(&path)?;
        if !session_belongs_to_scope(&file.session_open, scope) {
            return Err(CommandError::new(
                "harness_session_vault_mismatch",
                "该会话留存属于另一个 vault，不能删除",
            )
            .param("vault_root", file.session_open["vault_root"].to_string()));
        }
        std::fs::remove_file(&path).map_err(|e| {
            CommandError::new(
                "harness_session_delete_failed",
                format!("删除会话留存失败（{}）：{e}", path.display()),
            )
            .param("path", path.display().to_string())
            .param("reason", e.to_string())
        })
    }

    /// 撤回最近一条用户消息及其后全部轮次（change add-harness-message-withdraw-nov26；
    /// change withdraw-restored-user-message-nov27 把来源闸向恢复出来的交互会话打开）。
    ///
    /// 语义是「从模型上下文与显示历史里一起拿掉」，不是视觉删除；工具副作用**不回滚**，只在
    /// 回执里如实列出（`tool_names`）供前端二次确认。
    ///
    /// 原子顺序（任何失败都不能先丢 A）：
    /// 1. 校验（idle / 来源 / 目标项）与派生会话初检；
    /// 2. 建 B 并**立即发布**（`session_open` + 标题继承 + `withdraw_seed`）——失败即返回，
    ///    A 一个字节不动；
    /// 3. 发布后再复核一次派生会话（排除 B）——命中则删 B、A 保持原样；
    /// 4. 删除 A 的 JSONL——失败则删 B、A 保持原样（就地回滚；A 的内存态从未被丢弃，不需要
    ///    重新恢复它）；
    /// 5. 换入 B、丢弃 A（`Drop` 收口子运行中枢与待唤醒）。
    ///
    /// 「A」是被撤回消息所在的那份留存：交互轮是当前会话自己的文件；恢复件是**恢复来源**——
    /// 恢复是惰性发布，本进程尚未跑过任何轮时当前会话没有自己的文件（见调用点 `delete_id`）。
    pub fn withdraw_last_turn(
        &self,
        scope: &VaultScope,
        config: &HarnessConfig,
        confirm: bool,
    ) -> Result<session::WithdrawOutcome, CommandError> {
        let mut sessions = self
            .inner
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let key = sessions.key_of(scope);
        // 撤回只作用于当前会话（住在键 root）：后台会话没有撤回入口，B 换入的槽位必须是 root。
        if key.token.is_some() && sessions.contains_key(&key) {
            return Err(CommandError::new(
                "harness_withdraw_not_applicable",
                "只能撤回当前会话的最近一条用户消息；请先切到该会话",
            ));
        }
        let Some(session) = sessions.get_mut(&key) else {
            return Err(if scope.session.is_some() {
                session_unknown_error()
            } else {
                CommandError::new("harness_no_session", "当前没有会话，无法撤回")
            });
        };
        if session.is_busy() {
            return Err(CommandError::new(
                "harness_busy",
                "对话正在处理中；请先停止本轮，再撤回",
            ));
        }
        // 来源闸（change withdraw-restored-user-message-nov27）：两条合法来源——本进程的交互 /
        // 重试轮，或恢复出来且本进程尚未跑过任何轮时的恢复目标。跑过任何轮之后只看轮次来源：
        // cron / 自动唤醒 / 子运行轮因此让会话不可撤回，恢复目标 MUST NOT 越过该闸复活。
        let source = match session.last_turn_origin() {
            Some(origin) if !origin.is_interactive() => {
                return Err(CommandError::new(
                    "harness_withdraw_not_applicable",
                    "最近一轮不是你在本窗口发出的消息（cron / 自动唤醒 / 子运行），不能撤回",
                ));
            }
            Some(_) => match session.withdraw_target() {
                Some(target) => session::WithdrawSource::Turn(target),
                // 交互轮但目标已失效（压缩 / 历史替换）——与既有口径一致。
                None => {
                    return Err(CommandError::new(
                        "harness_withdraw_nothing",
                        "当前会话没有可撤回的用户消息（历史已被压缩或替换）",
                    ));
                }
            },
            None => match session.restored_withdraw_target() {
                Some(target) => session::WithdrawSource::Restored(target),
                // 本进程没跑过任何轮、恢复期也没重建出目标：旧留存没有来源标记 / 已压缩。
                // 安全拒绝——不猜目标、不补写标记。
                None => {
                    return Err(CommandError::new(
                        "harness_withdraw_not_applicable",
                        "当前会话没有可撤回的交互消息（恢复出的旧留存没有来源标记，或历史已被压缩替换）",
                    ));
                }
            },
        };
        // 目标只认**记录下来的下标**（交互轮入队时 / 恢复时从来源标记重建）：后台通知
        // （blocked / 触顶分支）同样是 input 里的 user 项，按「最后一条 role=user」反推会把通知
        // 当作目标并错删真实用户轮次（K3 P1-1）。
        let input = session.input().to_vec();
        let target = source.target();
        let stale = || {
            CommandError::new(
                "harness_withdraw_not_applicable",
                "撤回目标已失效（会话历史在入队后被替换或压缩），不能撤回",
            )
        };
        let Some(target_item) = input.get(target.input) else {
            return Err(stale());
        };
        if target_item["role"].as_str() != Some("user") {
            return Err(stale());
        }
        // 本轮之后混入了**非交互来源**的 user 项（后台通知 / 自动唤醒通知）⇒ 拒绝：这些通知不是
        // 用户发出去的消息，删掉它们会把后台结果静默吞掉，还会让工具清单从空切片起算、绕过二次确认。
        //
        // change add-harness-steer-message-dec06（design §3）：本轮运行中注入的 steer 用户项**带
        // 交互来源标记**，撤回照常执行——steer 项随该轮一并移除，撤回目标不变；后台通知项照旧拒绝。
        if input.iter().skip(target.input + 1).any(|item| {
            item["role"].as_str() == Some("user") && !turn::is_interactive_user_item(item)
        }) {
            return Err(CommandError::new(
                "harness_withdraw_tail_notice",
                "本轮之后又到达了后台通知；为避免把通知当成你的消息处理，请先发下一条消息再撤回",
            ));
        }
        let index = target.input;
        let tool_names = turn_tool_names(&input[index + 1..]);
        if !confirm && !tool_names.is_empty() {
            return Ok(session::WithdrawOutcome {
                needs_confirmation: true,
                tool_names,
                info: None,
            });
        }
        let Some(active_id) = jsonl::JsonlWriter::session_id_from_path(session.jsonl().path())
        else {
            return Err(CommandError::new(
                "harness_withdraw_failed",
                "当前会话还没有留存身份，无法撤回",
            ));
        };
        // 删除目标（change withdraw-restored-user-message-nov27）：交互轮撤回删自己的留存；
        // 恢复件撤回删**恢复来源**——恢复是惰性发布，本进程尚未跑过任何轮时当前会话没有自己的
        // 文件，被撤回的消息物理上只在来源留存里（删自己的空身份等于什么都没删，来源会复活它）。
        let delete_id = match source {
            session::WithdrawSource::Turn(_) => active_id.clone(),
            session::WithdrawSource::Restored(_) => session
                .jsonl()
                .pending_restore_source()
                .map(str::to_string)
                .ok_or_else(|| {
                    CommandError::new("harness_withdraw_failed", "恢复来源身份缺失，无法撤回")
                        .param("reason", "pending_restore_source missing")
                })?,
        };
        let withdrawn = withdrawn_composer(target_item);
        // 祖先链副本检测要按项级深比较找同一条消息，而 `input` 随后被 drop——先留一份。
        let target_item = target_item.clone();
        let prefix = input[..index].to_vec();
        drop(input);
        // 面板与 input 同源：按同一目标下标截断（不是「最后一条 role=user」）。
        let kept_panel: Vec<session::PanelMessage> = match session.panel().get(target.panel) {
            Some(message) if message.role == "user" => session.panel()[..target.panel].to_vec(),
            _ => return Err(stale()),
        };
        // 撤回派生文件的标注种子（change fix-harness-restart-marks-dec08）：前缀 `input[..i]`
        // 原样进 B，标注按前缀项位置接力；面板行与重建面对不齐时 fail closed（见 helper）。
        let panel_marks = withdraw_seed_marks(&prefix, &kept_panel);
        let system = session.system().to_string();
        let effort = session.thinking_effort();
        let usage = session.usage();
        let cache_totals = *session.cache_totals();
        let subrun_usage = session.subrun_usage().clone();
        let subrun_runs = session.subrun_runs().clone();
        let title = session.title().map(str::to_string);
        // B 的装配记录沿用 A 的 `assembly`，从**被删除的那份留存**读（交互轮 = 自己的文件；
        // 恢复件 = 恢复来源 A——当前会话是惰性恢复，还没有文件）。**读失败 / 缺键一律拒绝**：
        // 静默置空会造出「assembly 缺失的 B」并把 A 永久删除（K3 P2-3）。
        let delete_path =
            jsonl::vault_sessions_path(&scope.vault_id)?.join(format!("{delete_id}.jsonl"));
        let assembly = jsonl::read_session_open(&delete_path)
            .map_err(|error| {
                CommandError::new(
                    "harness_withdraw_read_failed",
                    "无法读取会话的装配记录，撤回已取消；原会话未改动",
                )
                .param("reason", error.message)
            })?
            .get("assembly")
            .cloned()
            .filter(serde_json::Value::is_array)
            .ok_or_else(|| {
                CommandError::new(
                    "harness_withdraw_read_failed",
                    "当前会话的装配记录缺少 assembly，撤回已取消；原会话未改动",
                )
                .param("reason", "session_open 缺 assembly")
            })?;
        let first_user_text = prefix
            .iter()
            .find(|item| item["role"].as_str() == Some("user"))
            .and_then(first_paragraph_text);

        // 栅栏从「检查恢复占用 / 派生」一直持到「删除 A」：与 `resume_session` 的登记互斥，
        // 独立 Runtime 的恢复因此不可能落在两次扫描之间（K3 P1-3）。本会话自己的占用不在
        // 这里释放——成功换入 B 时旧 `Session` 被 drop，占用才随之释放（失败路径必须保留）。
        let fence = session::lock_resume_fence();
        // 恢复件撤回：本会话自己也登记着从来源恢复的占用——**不释放**，只按「除自己之外」的
        // 占用拒绝（K3 P1-2）：撤回中途失败时本会话仍可能用内存里的旧历史发布派生文件，
        // 提前释放会让独立 Runtime 趁隙恢复并删掉来源，撤回被复活。成功换出（旧 Session 被
        // drop）时占用才由 `ResumeClaim` 释放，失败路径因此天然保留保护。
        if session.foreign_resume_claim_count(&delete_id) > 0 {
            return Err(CommandError::new(
                "harness_withdraw_resume_in_flight",
                "有另一个会话正在从它恢复（如 cron 专用会话）；请等这次运行结束后再撤回",
            ));
        }
        // 恢复件的祖先链副本检测：被撤回的消息若还留在更早的留存里，删掉来源之后切回那份
        // 会话就是复活——命中即拒绝，不静默留副本（change withdraw-restored-user-message-nov27）。
        if matches!(source, session::WithdrawSource::Restored(_)) {
            let copies = ancestor_copy_ids(scope, &delete_id, &target_item)?;
            if !copies.is_empty() {
                return Err(withdraw_copy_error(&copies));
            }
        }
        // 派生会话初检：A 有任何一个「从它恢复出来」的会话就拒绝；任何不可读候选一律
        // fail closed（无法排除派生 = 不允许删除 A）。
        let derived = derived_session_ids(scope, &delete_id, None)?;
        if !derived.is_empty() {
            return Err(derived_withdraw_error(&derived));
        }

        jsonl::vault_sessions_dir(&scope.vault_id)?;
        let new_id = jsonl::new_session_id();
        let open_payload = serde_json::json!({
            "kind": "session_open",
            "session_id": new_id,
            "vault_root": scope.key(),
            "opened_from": "withdraw",
            "restored_from": delete_id,
            "provider": config.provider,
            "model": llm::active_model(config),
            "wire_api": config.wire_api(),
            "thinking": effort.as_str(),
            "system": system,
            "assembly": assembly,
            "usage": serde_json::to_value(usage).unwrap_or_default(),
            "cache_totals": serde_json::to_value(cache_totals).unwrap_or_default(),
            "subrun_usage": serde_json::to_value(&subrun_usage).unwrap_or_default(),
            "subrun_runs": serde_json::to_value(&subrun_runs).unwrap_or_default(),
        });
        let mut initial_records = Vec::new();
        if let Some(title) = &title {
            initial_records.push(title::inherit_payload(title));
        }
        // 前缀历史的唯一载体：首条真实请求之前，B 靠它恢复「撤回点之前」的上下文
        // （`resume_session` / `first_user_text` 的回落读点）。原样搬运内存 `input[..i]`，
        // 不从请求 / 响应重新拼装。
        initial_records.push(jsonl::withdraw_seed_payload(&prefix));
        if !panel_marks.is_empty() {
            initial_records.push(jsonl::panel_marks_seed_payload(&panel_marks));
        }
        let writer = jsonl::JsonlWriter::create_restore(
            &new_id,
            &delete_id,
            &scope.vault_id,
            &open_payload,
            initial_records,
            self.persistence_reporter(scope),
        )?;
        let mut new_session =
            session::Session::new(scope.root.clone(), system, prefix, effort, writer);
        // 发布失败 = B 不存在：直接返回，A 未动。
        new_session.jsonl().publish_now()?;
        for message in kept_panel.iter().cloned() {
            new_session.push_panel(message);
        }
        new_session.restore_usage(usage, cache_totals);
        new_session.restore_subrun_usage(subrun_usage);
        new_session.restore_subrun_runs(subrun_runs);
        if let Some(title) = &title {
            new_session.set_title(Some(title.clone()));
        }
        let new_token = new_session.subagent_token();
        let b_path = jsonl::vault_sessions_path(&scope.vault_id)?.join(format!("{new_id}.jsonl"));

        // 发布之后的**任何**失败都回滚 B（不能留下孤儿会话）：复核派生 → unlink A。
        //
        // 先 unlink A、后换入 B：删除失败时 A 的内存态与文件都还在，就地删 B 即可回滚。
        // A 的 writer 仍开着文件也不会阻止 unlink（POSIX）；换入之后 `Drop` 关闭它。
        let after_publish = (|| -> Result<(), CommandError> {
            // 发布后复核（排除刚建的 B）：同一把栅栏内，恢复登记不可能插进来；仍复核一次
            // 兜住「B 发布期间外部进程直接落盘派生文件」这类盘面变化。
            let derived = derived_session_ids(scope, &delete_id, Some(&new_id))?;
            if !derived.is_empty() {
                return Err(derived_withdraw_error(&derived));
            }
            let a_path = delete_path.clone();
            if a_path.exists() {
                #[cfg(test)]
                let removed =
                    if FAIL_NEXT_SOURCE_UNLINK.swap(false, std::sync::atomic::Ordering::SeqCst) {
                        Err(std::io::Error::new(
                            std::io::ErrorKind::PermissionDenied,
                            "injected source unlink failure",
                        ))
                    } else {
                        std::fs::remove_file(&a_path)
                    };
                #[cfg(not(test))]
                let removed = std::fs::remove_file(&a_path);
                removed.map_err(|error| {
                    CommandError::new(
                        "harness_withdraw_delete_failed",
                        "撤回失败：无法删除原会话留存；原会话与输入区均未改变",
                    )
                    .param("path", a_path.display().to_string())
                    .param("reason", error.to_string())
                })?;
            }
            Ok(())
        })();
        if let Err(failure) = after_publish {
            drop(new_session);
            let leftover = discard_published_session(&b_path);
            return Err(match leftover {
                // 回滚成功：A 仍是当前会话，如实报失败原因。
                None => failure,
                // 双故障：A 保留但 B 也留在了盘上（清单可能多一行）。这不能用「原会话与输入区
                // 均未改变」一句话收口——必须显式暴露未完成回滚（K3 P2-1）。
                Some(path) => CommandError::new(
                    "harness_withdraw_rollback_incomplete",
                    "撤回未完成：原会话已保留，但新建的会话没能清理（清单里可能多出一行，可手动删除）",
                )
                .param("cause", failure.code.clone())
                .param("session_id", new_id.clone())
                .param("path", path),
            });
        }

        drop(fence);
        sessions.insert(key.clone(), new_session);
        self.inner
            .pending_open
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&key.root);
        Ok(session::WithdrawOutcome {
            needs_confirmation: false,
            tool_names,
            info: Some(session::SessionWithdrawInfo {
                session_id: new_id,
                session_token: new_token,
                messages: kept_panel,
                withdrawn,
                title,
                first_user_text,
            }),
        })
    }
}

/// 撤回回执里的工具名（去重、按出现序）：只看被撤回那一轮里的 `function_call` 项——调用
/// 出现即视为「可能已产生副作用」（保守；denied / 失败的调用也列）。
///
/// **例外（change add-harness-steer-message-dec06，Alex 2026-12-06 裁决 (b)）**：抢占时
/// 「已完整解析但尚未执行」的调用也会压 `function_call` 项（配对输出是合成的「未执行」），
/// 它们**没有产生副作用**，MUST NOT 算进「本轮已执行」——否则撤回二次确认条会说谎
///（「本轮已执行：{tools}，这些操作不会撤销」与 transcript 同一行的「未执行」自相矛盾），
/// 且整轮只有未执行调用时会凭空多出一道确认闸（违反 delta「其说明 SHALL 同时给出本轮**已执行**
/// 的工具名」）。判据：按 `call_id` 找配对输出，`code` 为 [`turn::STEER_NOT_RUN_CODE`] 的跳过。
fn turn_tool_names(items: &[serde_json::Value]) -> Vec<String> {
    let mut not_run: HashSet<&str> = HashSet::new();
    for item in items {
        if item["type"].as_str() != Some("function_call_output") {
            continue;
        }
        let Some(call_id) = item["call_id"].as_str() else {
            continue;
        };
        let is_not_run = item["output"]
            .as_str()
            .and_then(|output| serde_json::from_str::<serde_json::Value>(output).ok())
            .and_then(|value| value["code"].as_str().map(str::to_string))
            .is_some_and(|code| code == turn::STEER_NOT_RUN_CODE);
        if is_not_run {
            not_run.insert(call_id);
        }
    }
    let mut names: Vec<String> = Vec::new();
    for item in items {
        if item["type"].as_str() != Some("function_call") {
            continue;
        }
        // 抢占时未执行的调用：配对输出是合成的「未执行」⇒ 不算已执行。
        if item["call_id"]
            .as_str()
            .is_some_and(|call_id| not_run.contains(call_id))
        {
            continue;
        }
        let Some(name) = item["name"].as_str() else {
            continue;
        };
        if !names.iter().any(|existing| existing == name) {
            names.push(name.to_string());
        }
    }
    names
}

/// 被撤回用户消息 → composer 素材：序列化文本（剥注入的上下文节）+ 显式 Skill 名。
///
/// 名字的完整名单在用户项的 `lumir_skill_trace` 上（成功与被拒 / 不存在的显式选择都在）；
/// `lumir_skill` part 只在成功加载时存在。先按 trace 的原选择序取，再补只出现在 part 上的
/// 旧记录名字，去重——失败 Skill 撤回后重发仍是显式调用（K3 P2-2）。trace 只给出名字，正文
/// 不外带（MUST NOT 把已发送的注入正文重新带回 composer / 模型）。
fn withdrawn_composer(item: &serde_json::Value) -> session::WithdrawnComposer {
    let content = &item["content"];
    let text = match content {
        serde_json::Value::String(text) => text.clone(),
        serde_json::Value::Array(parts) => {
            attachments::panel_text_of_content(parts).unwrap_or_default()
        }
        _ => String::new(),
    };
    let mut skills: Vec<String> = Vec::new();
    let trace_names = item[turn::SKILL_TRACE_FIELD]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|trace| {
            // **完整原名**优先（新记录）：展示名被 `truncate_summary` 截到 80 字符 + `…`，
            // 不能兼任恢复协议——长名的失败 / 被拒选择只有 trace 能提供原名（K3 P2-1）。
            // 旧记录缺 `raw_name` ⇒ 回落展示名：前端按 `/name` 找不到即安全降级，不从 `…` 猜。
            trace["raw_name"]
                .as_str()
                .filter(|name| !name.is_empty())
                .or_else(|| trace["name"].as_str())
        });
    let part_names = content
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|part| part["lumir_skill"].as_str());
    for name in trace_names.chain(part_names) {
        if !skills.iter().any(|existing| existing == name) {
            skills.push(name.to_string());
        }
    }
    session::WithdrawnComposer {
        text: turn::strip_context_section(&text).to_string(),
        skills,
    }
}

/// A 的派生会话：`restored_from` 链上能走回 `target` 的其它留存文件（`exclude` 用于发布 B
/// 之后的复核——B 自己就带着 `restored_from=A`，不排除就会被自己拦下）。
///
/// **fail closed**（K3 P1-3）：目录项读失败、任一 `*.jsonl` 首行不可读，一律返回错误而不是
/// 跳过——对不可逆删除而言「无法排除派生」必须拒绝撤回，宁可挡住也不能错删 A。
fn derived_session_ids(
    scope: &VaultScope,
    target: &str,
    exclude: Option<&str>,
) -> Result<Vec<String>, CommandError> {
    let dir = jsonl::vault_sessions_path(&scope.vault_id)?;
    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => {
            return Err(CommandError::new(
                "harness_withdraw_scan_failed",
                format!("无法读取会话留存目录 {}，撤回已取消：{e}", dir.display()),
            )
            .param("path", dir.display().to_string())
            .param("reason", e.to_string()))
        }
    };
    let mut parents: HashMap<String, Option<String>> = HashMap::new();
    for entry in entries {
        let entry = entry.map_err(|e| {
            CommandError::new(
                "harness_withdraw_scan_failed",
                format!("无法读取会话留存目录项，撤回已取消：{e}"),
            )
            .param("path", dir.display().to_string())
            .param("reason", e.to_string())
        })?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            continue;
        }
        let Some(id) = jsonl::JsonlWriter::session_id_from_path(&path) else {
            continue;
        };
        if id == target || exclude == Some(id.as_str()) {
            continue;
        }
        let open = jsonl::read_session_open(&path).map_err(|error| {
            CommandError::new(
                "harness_withdraw_scan_failed",
                format!(
                    "无法确认是否还有派生会话（{} 不可读），撤回已取消：{}",
                    path.display(),
                    error.message
                ),
            )
            .param("path", path.display().to_string())
            .param("reason", error.message)
        })?;
        let parent = open["restored_from"]
            .as_str()
            .filter(|parent| !parent.is_empty() && *parent != id)
            .map(str::to_string);
        parents.insert(id, parent);
    }
    const MAX_DEPTH: usize = 256;
    let mut derived = Vec::new();
    for id in parents.keys() {
        let mut visited: HashSet<String> = HashSet::new();
        let mut current = parents.get(id).cloned().flatten();
        let mut depth = 0;
        while let Some(parent) = current {
            if depth >= MAX_DEPTH || !visited.insert(parent.clone()) {
                break;
            }
            if parent == target {
                derived.push(id.clone());
                break;
            }
            current = parents.get(&parent).cloned().flatten();
            depth += 1;
        }
    }
    derived.sort();
    Ok(derived)
}

fn derived_withdraw_error(ids: &[String]) -> CommandError {
    CommandError::new(
        "harness_withdraw_derived_exists",
        format!(
            "该会话还有派生出来的会话（{}）；撤回会留下悬空的恢复来源，请先处理这些会话后再试",
            ids.join("、")
        ),
    )
    .param("sessions", ids.join(","))
}

/// `open.restored_from` 的规范化读取（空串 / 自指 ⇒ `None`，与派生检测同口径）。
fn restored_from_of(open: &serde_json::Value, id: &str) -> Option<String> {
    open["restored_from"]
        .as_str()
        .filter(|parent| !parent.is_empty() && *parent != id)
        .map(str::to_string)
}

/// 一条留存记录里是否含 `item`（项级深比较，不是正文匹配）：会话轮次请求的 `messages` 与
/// 撤回 fork 的 `withdraw_seed` 都是历史正文的持久化载体——两者都查，否则「祖先是一份撤回
/// fork」时副本会被漏掉。
fn record_contains_item(record: &serde_json::Value, item: &serde_json::Value) -> bool {
    let messages = match record["kind"].as_str() {
        Some("llm_request") => record["request"]["messages"].as_array(),
        Some(jsonl::WITHDRAW_SEED_KIND) => record["messages"].as_array(),
        _ => None,
    };
    messages.is_some_and(|messages| messages.iter().any(|existing| existing == item))
}

/// 恢复来源的祖先链上仍包含 `item` 的留存 id（change withdraw-restored-user-message-nov27）。
///
/// 恢复件撤回删除的是恢复来源 A，而 A 自己也可能是一份恢复件：它继承来的消息在更早的留存里
/// 还有副本，删掉 A 之后切回那份会话就是复活。删除前沿 `restored_from` 链逐层读留存、按
/// **项级深比较**找同一条消息（MUST NOT 用正文匹配）。任何一层不可读 ⇒ fail closed；链在盘上
/// 断开（祖先文件不存在）时只剩可读部分——那份留存已不在，没有可比的副本面。
fn ancestor_copy_ids(
    scope: &VaultScope,
    source: &str,
    item: &serde_json::Value,
) -> Result<Vec<String>, CommandError> {
    const MAX_DEPTH: usize = 256;
    let source_path = jsonl::vault_sessions_path(&scope.vault_id)?.join(format!("{source}.jsonl"));
    let source_open = jsonl::read_session_open(&source_path).map_err(|error| {
        CommandError::new(
            "harness_withdraw_scan_failed",
            format!(
                "无法读取恢复来源的首行（{} 不可读），为安全起见不撤回：{}",
                source_path.display(),
                error.message
            ),
        )
        .param("path", source_path.display().to_string())
        .param("reason", error.message)
    })?;
    let mut copies = Vec::new();
    let mut visited: HashSet<String> = HashSet::new();
    visited.insert(source.to_string());
    let mut current = restored_from_of(&source_open, source);
    let mut depth = 0;
    while let Some(id) = current {
        let path = jsonl::vault_sessions_path(&scope.vault_id)?.join(format!("{id}.jsonl"));
        if !path.exists() {
            // 链在盘上断开：这份祖先已不存在，没有可读的副本面。
            break;
        }
        // 环或超深：剩余链路枚举不完，就**无法证明没有副本**——fail closed，不当作「扫完
        // 了为空」继续删来源（K3 P2）。
        if depth >= MAX_DEPTH || !visited.insert(id.clone()) {
            let reason = if depth >= MAX_DEPTH {
                "ancestor depth exceeded"
            } else {
                "ancestor cycle"
            };
            return Err(CommandError::new(
                "harness_withdraw_scan_failed",
                format!(
                    "无法确认更早的留存里是否还有这条消息（祖先恢复链出现环或超过深度上限 {MAX_DEPTH}），撤回已取消：{}",
                    path.display()
                ),
            )
            .param("path", path.display().to_string())
            .param("reason", reason));
        }
        depth += 1;
        let file = jsonl::read_session_file(&path).map_err(|error| {
            CommandError::new(
                "harness_withdraw_scan_failed",
                format!(
                    "无法确认更早的留存里是否还有这条消息（{} 不可读），为安全起见不撤回：{}",
                    path.display(),
                    error.message
                ),
            )
            .param("path", path.display().to_string())
            .param("reason", error.message)
        })?;
        if file
            .records
            .iter()
            .any(|record| record_contains_item(record, item))
        {
            copies.push(id.clone());
        }
        current = restored_from_of(&file.session_open, &id);
    }
    copies.sort();
    Ok(copies)
}

fn withdraw_copy_error(ids: &[String]) -> CommandError {
    CommandError::new(
        "harness_withdraw_copy_exists",
        format!(
            "撤回已取消：这条消息还留在更早的会话留存（{}）里，删除后仍会留下副本；请先处理这些留存后再试",
            ids.join("、")
        ),
    )
    .param("sessions", ids.join(","))
}

/// 回滚时清理 B 的发布文件（best effort）：失败返回残留路径，由调用方升级为
/// `harness_withdraw_rollback_incomplete`（不允许把「A+B 都在盘上」报成干净失败）。
fn discard_published_session(path: &std::path::Path) -> Option<String> {
    #[cfg(test)]
    if FAIL_NEXT_CLEANUP.swap(false, std::sync::atomic::Ordering::SeqCst) {
        eprintln!("lumir: 撤回回滚清理新会话失败（注入）：{}", path.display());
        return Some(path.display().to_string());
    }
    match std::fs::remove_file(path) {
        Ok(()) => None,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => {
            eprintln!("lumir: 撤回回滚清理新会话失败（{}）：{e}", path.display());
            Some(path.display().to_string())
        }
    }
}

/// 测试注入：下一次删 A 失败 / 下一次清理 B 失败（双故障路径的确定性判据）。
#[cfg(test)]
static FAIL_NEXT_SOURCE_UNLINK: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);
#[cfg(test)]
static FAIL_NEXT_CLEANUP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// 会话留存归属当前 vault 的判据（恢复 / 列举 / 删除共用一处——同一语义两处真源会漂，
/// REVIEW.md 「同一语义两处真源」条）。
///
/// 判据比的是**目录身份**，不是路径字符串的某种写法（M779，2026-10-28 裁决 A）：
/// - 逐字相等直接通过——绝大多数文件的路径，零额外系统调用；
/// - 否则两侧都 `canonicalize` 后再比：打开入口已把根统一成规范化路径，而存量文件可能记着
///   另一种拼写（macOS `/tmp` → `/private/tmp` 这类软链）。逐字比较会把用户已有的会话判成
///   「属于另一个 vault」——列举里消失、恢复被拒，那是不可逆的用户数据损失；
/// - 规范化失败（目录已删 / 权限）才不认：两侧都取不到身份时没有理由放行。
///
/// 会话表仍按根字符串分桶（M312 的既有设计不改），存量 JSONL 一律不改写。
fn session_belongs_to_scope(open: &serde_json::Value, scope: &VaultScope) -> bool {
    let Some(recorded) = open["vault_root"].as_str() else {
        return false;
    };
    if recorded == scope.key() {
        return true;
    }
    match (std::fs::canonicalize(recorded), scope.root.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

/// 发送闸判据（change harness-composer-image-paste design §6；能力语义的**唯一**产出点——
/// 前端 MUST NOT 另立 vision 判定）：投递投影含 image part 且当前 provider + model
/// 未声明 vision 能力 → `harness_image_unsupported`（人话 message + `param` 模型名）。
/// 未列出 = 不支持（保守默认，与 `effort` 同侧）；mock 恒放行。抽出纯函数便于单测；
/// 命令层在 `acquire_turn` **之前**调用——拒绝路径不建会话、不入队。
fn image_gate_error(
    parts: &[attachments::DeliveryPart],
    config: &HarnessConfig,
) -> Option<CommandError> {
    let has_image = parts.iter().any(|part| part.kind == "image");
    vision_gate_error(has_image, config, ImageGateContext::Send)
}

/// 重试前置闸（change add-harness-turn-retry-nov23 tasks 4.3）：基于失败轮 `input` 里的
/// `input_image` parts，按**当前** provider / model 走**同一份**能力判据与同一错误码。
/// 文案用重试语境（指向「切换到支持图片的模型」），MUST NOT 照抄发送路径的「移除图片卡片」句
/// ——重试没有 composer 卡片可移除。
fn image_gate_error_for_input(
    input: &[serde_json::Value],
    config: &HarnessConfig,
) -> Option<CommandError> {
    vision_gate_error(input_has_image(input), config, ImageGateContext::Retry)
}

/// 失败 `input` 是否含图片 part（只认会话侧引用形态 `input_image`，与 wire 展开前的存储形状
/// 一致；显示面 cards 不是判据）。
fn input_has_image(input: &[serde_json::Value]) -> bool {
    input.iter().any(|item| {
        item.get("content")
            .and_then(|content| content.as_array())
            .is_some_and(|parts| {
                parts.iter().any(|part| {
                    part.get("type").and_then(|kind| kind.as_str()) == Some("input_image")
                })
            })
    })
}

/// vision 闸的语境（只影响文案；判据与错误码同一份）。
#[derive(Clone, Copy, PartialEq, Eq)]
enum ImageGateContext {
    /// 发送路径（有 composer 卡片可移除）。
    Send,
    /// 重试路径（只指向切换模型）。
    Retry,
}

fn vision_gate_error(
    has_image: bool,
    config: &HarnessConfig,
    context: ImageGateContext,
) -> Option<CommandError> {
    if !has_image || config.vision_supported(&config.provider, llm::active_model(config)) {
        return None;
    }
    let model = llm::active_model(config).to_string();
    let message = match context {
        ImageGateContext::Send => format!(
            "当前模型 {model} 不支持图片输入：请移除图片卡片后再发送，或切换到支持图片的模型"
        ),
        ImageGateContext::Retry => {
            format!("当前模型 {model} 不支持图片输入：请切换到支持图片的模型后重试")
        }
    };
    Some(CommandError::new("harness_image_unsupported", message).param("model", model))
}

/// 列举当前 vault 的留存会话（`harness_list_sessions` 的实现体，change
/// reshape-harness-session-recording 任务 2.1）：**只扫本 vault 的目录**
/// `<config_dir>/harness/sessions/<vault 稳定 id>/*.jsonl`，按 [`session_belongs_to_scope`]
/// （与恢复命令同一 vault 归属口径）过滤，**每份文件一行**，按最后活动时间倒序返回
/// （change rank-harness-sessions-by-last-activity-nov23：`last_activity_ts` 倒序 → 同值按
/// session id 倒序 → 无值最后；排序**只在这一处产生**，前端不再重排）。
/// 根下平铺的 `*.jsonl`（旧布局残留 / 脚本未跑）**不参与列举**——单一布局，无双读过渡层
/// （design §5；存量文件的可见证据是目录结构与一次性脚本的输出）。
///
/// 读不出 / 首行不是 `session_open` 的文件跳过并打一条 stderr——列举是面板历史选择器的
/// 数据源，一份损坏的留存不该让整份历史列表消失（恢复命令对**选中的**文件仍严格报错）。
/// 会话名素材是首条用户消息的**原文**：截断（约 20 字）的规则在前端。
pub fn list_sessions(scope: &VaultScope) -> Result<Vec<session::SessionSummary>, CommandError> {
    let dir = jsonl::vault_sessions_dir(&scope.vault_id)?;
    let entries = std::fs::read_dir(&dir).map_err(|e| {
        CommandError::new(
            "harness_session_unreadable",
            format!("无法读取会话留存目录 {}：{e}", dir.display()),
        )
        .param("path", dir.display().to_string())
        .param("reason", e.to_string())
    })?;
    // 链遍历的节点表（design §3.1）：一份文件一个节点；不建 referenced 集合、不找链头、
    // 不做异常分量扫描——每份文件各产出一行。
    let mut nodes: HashMap<String, ListedNode> = HashMap::new();
    let mut summaries = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            continue;
        }
        let Some(session_id) = jsonl::JsonlWriter::session_id_from_path(&path) else {
            continue;
        };
        let file = match jsonl::read_session_file(&path) {
            Ok(file) => file,
            Err(e) => {
                eprintln!(
                    "lumir: 会话列举跳过不可读的留存（{}）：{}",
                    path.display(),
                    e.message
                );
                continue;
            }
        };
        if !session_belongs_to_scope(&file.session_open, scope) {
            continue;
        }
        // 本文件自己的活动：llm_request / llm_response 信封 ts 的最大值（sidecar 一律不计入；
        // design §2.3）。
        let own_activity = file
            .records
            .iter()
            .zip(file.record_ts.iter())
            .filter(|(record, _)| {
                record["kind"] == "llm_request" || record["kind"] == "llm_response"
            })
            .filter_map(|(_, ts)| *ts)
            .max();
        // 谱系父：`session_open.restored_from`（空串 / 自指按无父处理；design §2.5）。
        let parent = file.session_open["restored_from"]
            .as_str()
            .filter(|parent| !parent.is_empty() && *parent != session_id)
            .map(str::to_string);
        nodes.insert(
            session_id.clone(),
            ListedNode {
                parent,
                own_activity,
                created: file.first_ts,
            },
        );
        summaries.push(session::SessionSummary {
            session_token: None,
            busy: None,
            waiting: None,
            session_id,
            first_user_text: first_user_text(&file),
            ts: file.first_ts,
            // 会话名首选源（change add-session-auto-naming）：有效标题的唯一读取口径；旧文件
            // 无 session_title 记录 ⇒ None ⇒ 前端安静回落首条用户消息截断（不迁移、不告警）。
            title: jsonl::effective_title(&file.records),
            // 下面统一沿链求值（链要收齐全部文件后才能走）。
            last_activity_ts: None,
        });
    }
    for summary in &mut summaries {
        summary.last_activity_ts = chained_activity_ts(&nodes, &summary.session_id);
    }
    // 唯一排序真源（design §3.2）：最后活动倒序 → 同值 session id 倒序 → 无值最后。
    // `Option` 的 `Ord` 把 `None` 排在 `Some` 之前，降序自然把无值者放末尾。
    summaries.sort_by(|a, b| {
        b.last_activity_ts
            .cmp(&a.last_activity_ts)
            .then_with(|| b.session_id.cmp(&a.session_id))
    });
    Ok(summaries)
}

/// 会话清单链遍历的节点（change rank-harness-sessions-by-last-activity-nov23，design §3.1）：
/// 一份 JSONL 文件的全部时间素材。
struct ListedNode {
    /// `session_open.restored_from`（非空、且 != 自身；否则 None）。
    parent: Option<String>,
    /// 本文件内 `llm_request` / `llm_response` 信封 ts 的最大值。
    own_activity: Option<u64>,
    /// 首行信封 ts（文件创建时刻）。
    created: Option<u64>,
}

/// 该文件与它 `restored_from` 祖先链上的最后活动时间（design §2.2 / §3.2）：
/// 链上 `llm_request` / `llm_response` 信封 ts 的**最大值**；链上没有轮次时回落链上**最早**的
/// 首行信封 ts；都没有 = None。`visited` 防环、深度上限 256（异常谱系不挂起）；父缺失 /
/// 自指即停。用「最早创建」而不是「链根」：线性链上二者相等，遇到环 / 缺失父时仍然有定义，
/// 不需要根身份与第三遍异常分量算法。
fn chained_activity_ts(nodes: &HashMap<String, ListedNode>, start: &str) -> Option<u64> {
    const MAX_DEPTH: usize = 256;
    let mut visited: HashSet<&str> = HashSet::new();
    let mut current = Some(start);
    let mut activity: Option<u64> = None;
    let mut earliest: Option<u64> = None;
    while let Some(id) = current {
        if visited.len() >= MAX_DEPTH || !visited.insert(id) {
            break;
        }
        let Some(node) = nodes.get(id) else { break };
        if let Some(ts) = node.own_activity {
            activity = Some(activity.map_or(ts, |best| best.max(ts)));
        }
        if let Some(ts) = node.created {
            earliest = Some(earliest.map_or(ts, |best| best.min(ts)));
        }
        current = node.parent.as_deref();
    }
    activity.or(earliest)
}

/// 会话名素材：文件内**第一条** `llm_request` 的首条 user 消息里**第一段提问文本**；
/// None = 该会话还没有可作名的用户文本（纯图片消息 / 无用户消息）。
///
/// 口径与前端活态路径 `firstUserTextOf`（`src/harness-panel.ts`）**逐条相同**（M662，change
/// quote-pipeline-consistency-oct24，Alex 2026-10-24 反馈 #2）：
///   - 第一个**非空段落**的文本，空白折叠成单空格、首尾去空白；
///   - 卡片元素（`<quote>` / `<msg-quote>` / `<image …/>`）不作名——它们是块边界，
///     也是 Alex 现场看到 `<quote file="…` 的直接来源（wire 原文进了回落名）；
///   - XML 实体还原（段落正文在 wire 上是转义形态，前端拿到的是原文）。
///
/// 为什么在 parts 上走而不是先拼串：图片 part 把消息切成若干 text run（`projectDelivery` 的
/// 投影），拼串会丢掉这个边界——[段落, 图, 段落] 拼起来是「前段后段」，取错段落。
///
/// 两侧共用同一份 fixture（`tests/unit/fixtures/session-name-fallback.json`）：前端
/// `tests/unit/session-name-fallback.test.ts` 与本文 `tests` 模块的单测各读一遍同一个期望值——
/// 这是「同一语义」在跨语言两层之间唯一可机器钉住的地方。
///
/// 上下文节剥离走后端（design §6.1「与标题栏会话名同口径」）：注入节的形态是
/// [`turn::assemble_user_message`] 的产物，形态的单一真源在那里——前端不复制 marker 字面量。
fn first_user_text(file: &jsonl::SessionFile) -> Option<String> {
    if let Some(request) = file.records.iter().find(|r| r["kind"] == "llm_request") {
        if let Some(messages) = request["request"]["messages"].as_array() {
            if let Some(message) = messages.iter().find(|m| m["role"] == "user") {
                return first_paragraph_text(message);
            }
        }
    }
    // 撤回 fork（change add-harness-message-withdraw-nov26）：首条真实请求之前，名字素材来自
    // `withdraw_seed` 里搬运的前缀——B 在清单里的名字因此与撤回前的 A 一致，不回落成「新会话」。
    let seed = jsonl::withdraw_seed_messages(&file.records)?;
    let message = seed.iter().find(|m| m["role"] == "user")?;
    first_paragraph_text(message)
}

/// wire user 消息 → 首个非空段落文本：content 既可能是 parts 数组（现行形态），也可能是
/// 单串（旧留存）。各 text part 之间不拼串——part 边界本身就是块边界。
fn first_paragraph_text(message: &serde_json::Value) -> Option<String> {
    match &message["content"] {
        serde_json::Value::String(text) => first_paragraph_in_text(text),
        serde_json::Value::Array(parts) => parts
            .iter()
            .filter_map(|part| part["text"].as_str())
            .find_map(first_paragraph_in_text),
        _ => None,
    }
}

/// 一段 wire 文本 → 首个非空段落：先剥注入的上下文节，再按卡片元素切块，取第一块有文本的；
/// 块内空白折叠、XML 实体还原。
fn first_paragraph_in_text(text: &str) -> Option<String> {
    let mut rest = turn::strip_context_section(text);
    while !rest.is_empty() {
        match next_card_split(rest) {
            Some((before, after)) => {
                if let Some(found) = collapse_question(before) {
                    return Some(found);
                }
                rest = after;
            }
            None => return collapse_question(rest),
        }
    }
    None
}

/// 找本段里第一个卡片元素的起点与它之后的位置：返回 `(元素之前的文本, 元素之后的剩余文本)`。
///
/// 只认序列化投影（`src/quote-card.ts` 的 `projectDelivery`）产出的三种元素形态。用户正文里的
/// 同名文字在 wire 上已被转义（`&lt;quote …`），不会命中——因此不需要再区分「真元素 / 用户原文」。
/// 元素不完整（缺收尾）时按「不是元素」处理（`None`）：宁可多一个角括号进名字，也不整段丢失。
fn next_card_split(text: &str) -> Option<(&str, &str)> {
    let candidates: [(usize, &str); 3] = [
        (text.find("<quote ").unwrap_or(usize::MAX), "</quote>"),
        (
            text.find("<msg-quote ").unwrap_or(usize::MAX),
            "</msg-quote>",
        ),
        (text.find("<image ").unwrap_or(usize::MAX), "/>"),
    ];
    let (start, terminator) = candidates
        .iter()
        .copied()
        .filter(|(index, _)| *index != usize::MAX)
        .min_by_key(|(index, _)| *index)?;
    let tail = &text[start..];
    let end = tail.find(terminator)? + terminator.len();
    Some((&text[..start], &text[start + end..]))
}

/// 块文本 → 名字素材：空白折叠成单空格、去首尾空白；空块 → None。空白折叠在实体还原**之前**
/// （实体还原不会造出空白）；XML 实体单次左到右消解（`&amp;lt;` 只还原成 `&lt;`，与
/// `src/harness-panel.ts` 的 `unescapeXmlEntities` 同一口径）。
fn collapse_question(text: &str) -> Option<String> {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return None;
    }
    Some(unescape_xml_entities(&collapsed))
}

/// XML 实体单次左到右消解（`&amp;` 先不解，避免把 `&amp;lt;` 解成 `<`——那是用户原文 "&lt;"）。
fn unescape_xml_entities(value: &str) -> String {
    const ENTITIES: [&str; 4] = ["&amp;", "&lt;", "&gt;", "&quot;"];
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(index) = rest.find('&') {
        out.push_str(&rest[..index]);
        rest = &rest[index..];
        match ENTITIES
            .into_iter()
            .find(|entity| rest.starts_with(*entity))
        {
            Some(entity) => {
                out.push_str(match entity {
                    "&amp;" => "&",
                    "&lt;" => "<",
                    "&gt;" => ">",
                    _ => "\"",
                });
                rest = &rest[entity.len()..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// 从一条 wire 消息项取正文（[`session::user_item`] / [`session::assistant_item`] 的逆：
/// content 数组里的各 text part 拼接；兼容 content 直接是字符串的形态）。user 与 assistant 的
/// content 形状同构（`{type, text}` part 数组），故两处共用这一个取值口。
fn message_content_text(message: &serde_json::Value) -> Option<String> {
    match &message["content"] {
        serde_json::Value::String(text) => Some(text.clone()),
        serde_json::Value::Array(parts) => {
            let mut out = String::new();
            for part in parts {
                if let Some(text) = part["text"].as_str() {
                    out.push_str(text);
                }
            }
            if out.is_empty() {
                None
            } else {
                Some(out)
            }
        }
        _ => None,
    }
}

/// 把留存里的 `review` 记录（kind=review，带 call_id / decision / rationale）回填到对应的工具行上。
/// 只认 allow / deny 两种结论（`error` 没有结论、工具卡没有审查行）；找不到配对的行不推断。
fn apply_review_sidecars(
    messages: &mut [session::PanelMessage],
    row_input: &[usize],
    restored: &[serde_json::Value],
    records: &[serde_json::Value],
) {
    let mut by_call: std::collections::HashMap<&str, session::PanelReview> =
        std::collections::HashMap::new();
    for record in records.iter().filter(|r| r["kind"] == "review") {
        let (Some(call_id), Some(decision), Some(rationale)) = (
            record["call_id"].as_str(),
            record["decision"].as_str(),
            record["rationale"].as_str(),
        ) else {
            continue;
        };
        if decision == "allow" || decision == "deny" {
            by_call.insert(
                call_id,
                session::PanelReview {
                    decision: decision.to_string(),
                    rationale: rationale.to_string(),
                },
            );
        }
    }
    if by_call.is_empty() {
        return;
    }
    for (row, message) in messages.iter_mut().enumerate() {
        if message.role != "tool" {
            continue;
        }
        let Some(item) = row_input.get(row).and_then(|index| restored.get(*index)) else {
            continue;
        };
        if let Some(review) = item["call_id"].as_str().and_then(|id| by_call.get(id)) {
            message.review = Some(review.clone());
        }
    }
}

/// 工具输出 JSON → 面板细分终态（done / denied / rejected / error，M406 恢复回填用）：
/// 与 turn.rs `handle_call` 的 live 持久化是同一张映射表——turn.rs 现归 M407，收编成
/// 单一真源是两个分支合并后的后续项，先在这里镜像（本注释是唯一的指针；turn.rs 侧的
/// 回指随 M407 合并后一并补）。
/// 输出形状不符（缺 `ok` 布尔位）→ None：不推断、不填。
fn panel_status_of(output: &serde_json::Value) -> Option<&'static str> {
    match output["ok"].as_bool() {
        Some(true) => Some("done"),
        Some(false) => Some(match output["code"].as_str() {
            // 与 turn.rs `tool_status_of` 同一张表：被拒绝类（规则 / 审查 / 无人值守无人可批）都是 denied。
            Some(
                "permission_denied"
                | "review_denied"
                | "review_unavailable"
                | "approval_unavailable",
            ) => "denied",
            Some("approval_rejected") => "rejected",
            _ => "error",
        }),
        None => None,
    }
}

/// 一条灌回 wire 项的留存归属：时间读数（M460）+ 产出它的那条 `llm_response` 记录下标
/// （全应用重启后的中断标注投影，change fix-harness-restart-marks-dec08 的数据源）。
#[derive(Clone, Copy, Default)]
struct ItemOrigin {
    /// 产出该项的 `llm_response` 在 `records` 里的下标；user 项 / 归属不到时为 `None`。
    response: Option<usize>,
    /// 该归属记录的信封 ts（UNIX 秒）；无读数时 `None`（前端不显示时间，不伪造）。
    ts: Option<u64>,
}

/// 灌回项的归属表（时间 + 产出响应）：给会话轮次某一条 `llm_request` 的 messages 逐项配
/// 一个 `ItemOrigin`，返回表与那批 messages 等长、逐位对齐。
///
/// 归属沿**记录的写入点**推——不猜时间、不猜来源：
/// - `llm_request` 的信封 ts = 该请求的发送时刻，其 messages 里**本轮新增的 user 项**就是
///   这一刻入队的 ⇒ 归这条请求的 ts（[`turn::record_llm_request`] 是写入点）。
/// - assistant / function_call / function_call_output 项由更早一次 `llm_response` 产出 ⇒
///   归**产出它的那条响应**的信封 ts 与记录下标（工具循环内同轮多项共享同一次响应）。
/// - messages 数组按轮**累积追加**：同一项在后续请求里原样重复出现，逐位比对后**沿用上次
///   归属**（不因再次出现而改戳/改产出响应）；压缩把数组换掉时前缀比对失配，新项按自己的
///   角色重新归位，旧归属不串到新项上。
/// - 压缩调用自己的 `llm_request`（system 是压缩指令）**不参与**：它的 messages 不是会话
///   数组，纳入比对会把前缀错位。
/// - 归属不到（记录缺 ts / 该位置之前没有响应记录）记 `None` —— 前端不显示时间，不伪造读数。
fn restored_item_origins(
    records: &[serde_json::Value],
    record_ts: &[Option<u64>],
    request_index: usize,
    system: &str,
) -> Vec<ItemOrigin> {
    let mut origins: Vec<ItemOrigin> = Vec::new();
    let mut prev_msgs: &[serde_json::Value] = &[];
    let mut last_response: Option<ItemOrigin> = None;
    for (index, record) in records.iter().enumerate().take(request_index + 1) {
        if record["kind"] == "llm_response" {
            last_response = Some(ItemOrigin {
                response: Some(index),
                ts: record_ts.get(index).copied().flatten(),
            });
            continue;
        }
        if record["kind"] != "llm_request" || record["request"]["system"].as_str() != Some(system) {
            continue;
        }
        let Some(messages) = record["request"]["messages"].as_array() else {
            continue;
        };
        let at = record_ts.get(index).copied().flatten();
        let next: Vec<ItemOrigin> = messages
            .iter()
            .enumerate()
            .map(|(position, item)| {
                if position < prev_msgs.len() && prev_msgs[position] == *item {
                    return origins.get(position).copied().unwrap_or_default();
                }
                if item["role"].as_str() == Some("user") {
                    ItemOrigin {
                        response: None,
                        ts: at,
                    }
                } else {
                    last_response.unwrap_or_default()
                }
            })
            .collect();
        origins = next;
        prev_msgs = messages;
    }
    origins
}

/// 只取时间读数的旧视图（M460 的既有测试沿用）：与 [`restored_item_origins`] 同一次遍历
/// 派生，MUST NOT 另写一份归属逻辑。
#[cfg(test)]
fn restored_messages_ts(
    records: &[serde_json::Value],
    record_ts: &[Option<u64>],
    request_index: usize,
    system: &str,
) -> Vec<Option<u64>> {
    restored_item_origins(records, record_ts, request_index, system)
        .into_iter()
        .map(|origin| origin.ts)
        .collect()
}

/// 最近一条在 `before` 之前的 `llm_response` 记录下标（sidecar 的响应定位）。
fn preceding_response_index(records: &[serde_json::Value], before: usize) -> Option<usize> {
    (0..before)
        .rev()
        .find(|index| records[*index]["kind"] == "llm_response")
}

/// 最近一条在 `before` 之前的会话轮次 `llm_request` 记录下标（压缩调用按 system 排除）。
fn preceding_conversation_request_index(
    records: &[serde_json::Value],
    system: &str,
    before: usize,
) -> Option<usize> {
    (0..before).rev().find(|index| {
        records[*index]["kind"] == "llm_request"
            && records[*index]["request"]["system"].as_str() == Some(system)
    })
}

/// 一条 `llm_response` 是否结束了它所属的轮次（`next_request` 是紧随其后的会话请求）。
///
/// 轮次在新一轮的首条用户消息处开始，所以「下一个请求是否属于同一轮」只能由上一个响应的
/// 收口形态判定：
/// - 响应带错误 / 之后记了 `turn_aborted` / `loop_max_reached` ⇒ 轮次已收口；
/// - 响应带 tool call ⇒ 循环本来就会继续同一轮；
/// - 响应不带 tool call 却还有下一个请求 ⇒ 唯一形态是 steer 抢占（`turn_steer_interrupted`
///   之后 `continue`）——没有这条 sidecar 就是新一轮。
fn response_ends_turn(
    records: &[serde_json::Value],
    response_index: usize,
    next_request_index: usize,
) -> bool {
    let response = &records[response_index];
    if response.get("error").is_some_and(|error| !error.is_null()) {
        return true;
    }
    let mut turn_ended = false;
    let mut steer_continued = false;
    for record in &records[response_index + 1..next_request_index] {
        match record["kind"].as_str() {
            Some("turn_aborted") | Some("loop_max_reached") => turn_ended = true,
            // sidecar kind（不是面板 status 值）：抢占后同轮 continue 的留存痕迹。
            Some("turn_steer_interrupted") => steer_continued = true,
            _ => {}
        }
    }
    if turn_ended {
        return true;
    }
    let has_calls = response["tool_calls"]
        .as_array()
        .is_some_and(|calls| !calls.is_empty());
    // 带 tool call 的响应本来就会让循环继续同一轮（只可能是同轮）；无 tool call 却有下一个
    // 请求，才需要 `turn_steer_interrupted` 解释成「抢占后 continue」。
    if has_calls {
        return false;
    }
    !steer_continued
}

/// `response_index` 所属轮次的起始会话请求记录下标（D383 回落标注的轮次边界）。
fn turn_start_request_index(
    records: &[serde_json::Value],
    system: &str,
    response_index: usize,
) -> Option<usize> {
    let request_index = preceding_conversation_request_index(records, system, response_index)?;
    let mut start: Option<usize> = None;
    let mut last_response: Option<usize> = None;
    for (index, record) in records.iter().enumerate().take(request_index + 1) {
        if record["kind"] == "llm_response" {
            last_response = Some(index);
            continue;
        }
        if record["kind"] != "llm_request" || record["request"]["system"].as_str() != Some(system) {
            continue;
        }
        let starts = match (start, last_response) {
            (None, _) => true,
            (Some(_), Some(response)) => response_ends_turn(records, response, index),
            (Some(_), None) => true,
        };
        if starts {
            start = Some(index);
        }
    }
    start
}

/// 产出 `response_index` 这条响应的 assistant 面板行的恢复项下标（没有该行时为 `None`）。
fn restored_assistant_item_of_response(
    restored: &[serde_json::Value],
    origins: &[ItemOrigin],
    response_index: usize,
) -> Option<usize> {
    restored.iter().enumerate().find_map(|(index, item)| {
        let produced = origins.get(index).and_then(|origin| origin.response);
        (item["role"].as_str() == Some("assistant") && produced == Some(response_index))
            .then_some(index)
    })
}

/// 中断轮里**最后一条有可见正文、且未被 steer 标注**的 assistant 行——只收产出响应落在
/// `(turn_start, response]` 同一轮内的项。live 的 `mark_last_assistant_stopped(panel_base)`
/// 是这条口径的唯一来源（change fix-harness-restart-marks-dec08 评审 r1 P2-1 起）：
///
/// - 此前轮次的 assistant 行 MUST NOT 被误标（轮次边界）；
/// - 只有空白字符 / 前端不渲染的行 MUST NOT 承接停止标注——live 面板里没有「只有空白字符的
///   steer 抢占行」（`turn.rs::steer_interrupt_turn` 只落可见正文的面板行），恢复面必须跳过
///   这类 input 项，否则标注会落在用户看不见的行上；
/// - 已被 steer 转向的行 MUST NOT 被覆写成「已停止」（live 同规则：停止段没有可见正文时，
///   本轮最后一条 assistant 行仍是那条被抢占行——没有切断任何可见正文）。
fn last_turn_assistant_item(
    restored: &[serde_json::Value],
    origins: &[ItemOrigin],
    turn_start_request: usize,
    response_index: usize,
    steer_marked: &std::collections::BTreeMap<usize, String>,
) -> Option<usize> {
    // 先取 live 眼里「本轮最后一条可见 assistant 行」——live 面板里没有空白 steer 行，
    // 所以非可见项在这里就被跳过。
    let candidate = restored
        .iter()
        .enumerate()
        .rev()
        .find_map(|(index, item)| {
            let produced = origins.get(index).and_then(|origin| origin.response)?;
            if item["role"].as_str() != Some("assistant")
                || produced <= turn_start_request
                || produced > response_index
            {
                return None;
            }
            let text = message_content_text(item)?;
            turn::has_visible_text(&text).then_some(index)
        })?;
    // live 的 `mark_last_assistant_stopped` 只动最后一行：若它已被 steer 转向，停止**不再
    // 往更早的行回退**（返回 false）。恢复必须同口径——MUST NOT 跳过这一行去标更早的正文。
    if steer_marked.contains_key(&candidate) {
        return None;
    }
    Some(candidate)
}

/// 从留存 sidecar 投影出恢复面板的中断标注：返回「恢复项下标 → `PanelMessage.status`」。
///
/// 只认 `turn_aborted`（D383「已停止」）与 `turn_steer_interrupted`（「已按你的消息转向」）
/// 两类 sidecar——它们都是**响应落盘之后立刻写**的（[`turn::abort_turn`] /
/// [`turn::steer_interrupt_turn`]），因此由文件序里最近的一条 `llm_response` 定位它描述的
/// 那条响应。标注落位 / 可见性逐字对齐 live：
/// - steer：只在该响应产出了**可见正文**（[`turn::has_visible_text`]，trim 后非空）时标——
///   与 live 的 `steer_interrupt_turn` 落面板行、`steer_consumed.has_text` 同一判据；
/// - 已停止：该响应正文**可见**（`has_visible_text`，与 live `abort_turn` 落停止行同一判据）
///   时标它自己的行；正文为空或只有空白字符（中断落在工具执行段 / 没有可见正文被切断）时
///   标 live 的「本轮最后一条可见、未被转向的 assistant 行」（[`last_turn_assistant_item`]），
///   绝不以「整个会话最后一行」代替；
/// - 同一行两类标注争用：先收集全部 steer 标注（第一遍），停止回落跳过这些行（第二遍）——
///   与 live 的 `mark_last_assistant_stopped` 的「不覆写 steer 行」同规则（评审 r1 P2-1）；
/// - 旧留存没有 sidecar ⇒ 不产出任何标注（不报错、不推断）。
fn restored_panel_marks(
    records: &[serde_json::Value],
    system: &str,
    restored: &[serde_json::Value],
    origins: &[ItemOrigin],
) -> Vec<(usize, String)> {
    let mut marks: std::collections::BTreeMap<usize, String> = std::collections::BTreeMap::new();
    // 第一遍：steer 标注——先确定「哪些行已被转向」，停止回落必须跳过它们。
    for (record_index, record) in records.iter().enumerate() {
        if record["kind"].as_str() != Some("turn_steer_interrupted") {
            continue;
        }
        let Some(response_index) = preceding_response_index(records, record_index) else {
            continue;
        };
        let response_text = records[response_index]["text"].as_str().unwrap_or("");
        if !turn::has_visible_text(response_text) {
            continue;
        }
        if let Some(item) = restored_assistant_item_of_response(restored, origins, response_index) {
            marks
                .entry(item)
                .or_insert_with(|| turn::PANEL_STATUS_STEER_INTERRUPTED.to_string());
        }
    }
    // 第二遍：停止标注（本行已有 steer 标注时不覆写——与 live 的裁决乙同规则）。
    for (record_index, record) in records.iter().enumerate() {
        if record["kind"].as_str() != Some("turn_aborted") {
            continue;
        }
        let Some(response_index) = preceding_response_index(records, record_index) else {
            continue;
        };
        let response_text = records[response_index]["text"].as_str().unwrap_or("");
        let target = if turn::has_visible_text(response_text) {
            restored_assistant_item_of_response(restored, origins, response_index).or_else(|| {
                turn_start_request_index(records, system, response_index).and_then(|turn_start| {
                    last_turn_assistant_item(restored, origins, turn_start, response_index, &marks)
                })
            })
        } else {
            turn_start_request_index(records, system, response_index).and_then(|turn_start| {
                last_turn_assistant_item(restored, origins, turn_start, response_index, &marks)
            })
        };
        if let Some(item) = target {
            // 停止走「写入」而非「保留已有」：正确性由 target 的选择保证（最后一条可见行若
            // 已被 steer 转向则 target=None，绝不回退）。若去掉该选择规则而这里仍用 insert，
            // 反向必红会立刻把转向标注覆写成「已停止」。
            marks.insert(item, "stopped".to_string());
        }
    }
    marks.into_iter().collect()
}

/// 恢复派生文件种子里的标注（继承历史）——按「恢复项位置」落位（change
/// fix-harness-restart-marks-dec08 的跨链持久化，design §6）。
///
/// 位置键是**恢复派生文件重建面上的项位置**：派生文件首条真实请求的 messages 前缀就是父文件
/// 的恢复项序列，逐位相同，因此种子可以跨任意次重启 / 恢复接力。落地前 fail closed 校验：
/// 位置必须在恢复项范围内、该项必须是 assistant 行、status 必须是已知的两值之一——链上格式
/// 漂移（位置错位）宁可丢标注也不误标到别的行；旧文件没有种子时为空。
fn seeded_panel_marks(
    records: &[serde_json::Value],
    restored: &[serde_json::Value],
) -> Vec<(usize, String)> {
    jsonl::panel_marks_seed(records)
        .into_iter()
        .filter(|(position, status)| {
            (status == "stopped" || status == turn::PANEL_STATUS_STEER_INTERRUPTED)
                && restored
                    .get(*position)
                    .is_some_and(|item| item["role"].as_str() == Some("assistant"))
        })
        .collect()
}

/// 恢复面板标注的合并口径：**继承种子 ∪ 本文件 sidecar 投影**。
///
/// - 种子来自恢复派生文件的 `panel_marks_seed`（继承历史；链式恢复逐跳重写种子，标注因此
///   跨任意次数重启存活）；
/// - sidecar 投影只描述**本文件里发生的**响应（`turn_aborted` / `turn_steer_interrupted`）；
/// - 同一位置两边都有时以 sidecar 为准（本文件的事实更新），结果按位置升序（渲染顺序）。
fn merged_panel_marks(
    records: &[serde_json::Value],
    system: &str,
    restored: &[serde_json::Value],
    origins: &[ItemOrigin],
) -> Vec<(usize, String)> {
    let mut merged: std::collections::BTreeMap<usize, String> =
        seeded_panel_marks(records, restored).into_iter().collect();
    for (position, status) in restored_panel_marks(records, system, restored, origins) {
        merged.insert(position, status);
    }
    merged.into_iter().collect()
}

/// 把灌回 LLM 的 input 项按序映射成面板渲染消息（M398 恢复路径，design §6.2「面板
/// （transcript）从灌回的 input 重建」）：user → user、assistant 消息项 → assistant、
/// function_call 项 → tool（摘要走 [`turn::summarize_args`]，与 live 面板持久化的那份同源）。
///
/// 边界（如实登记）：
/// - **reasoning 只带明文**：wire 的 reasoning 回放项经 [`thinking::reasoning_text`] 能取出
///   明文时挂在**紧随其后的** assistant 消息上（kimi 的 `encrypted_content` 项取不到 → 缺席，
///   不伪造块）；工具轮只发调用、无正文 assistant 记录承载时该 reasoning 丢弃（面板无宿主）。
/// - **ts 来自留存信封**（M460）：wire 项自身不带时间戳，逐项戳由
///   [`restored_item_origins`] 沿记录序归位（user 项 = 所属请求的发送时刻，assistant /
///   function_call 项 = 产出它的那次响应时刻）；归属不到的项记 0 = 无读数
///   （前端不显示相对时间，不伪造）。
/// - **tool 行细分终态回填**（M406）：function_call 配对得到的 function_call_output
///   （输出 JSON 原文）提供 `status`（[`panel_status_of`]，与 live 持久化同一映射）与
///   `text`（输出 JSON 原文——前端拒绝原因 / 失败详情的数据源）；悬空调用（响应未带
///   输出项）与输出形状不符的，status 缺席（不推断），前端按摘要形状回落判定。
/// - **decision 回填**（M413）：`approvals` 是 JSONL approval sidecar 按文件序的
///   `(工具, approved|rejected)` 列表——工具行按工具名对**每一次 function_call 出现**次序
///   消费（第 N 次出现的工具 T 配第 N 条 T 的 sidecar，与实现一致），回填面板 decision 字段；
///   sidecar 耗尽后缺席（不推断）。**已知错配面**（M413 r1 P2-2，backlog 在案）：sidecar 只
///   记过闸的调用、不记 call 关联，同一会话内同工具既有 allow 直执行又过闸时，两侧次序对
///   不齐，decision 会贴错行——精确配对待 sidecar 记 request id ↔ call id。仅影响恢复路径的
///   展示字段（live 路径 decision 由 handle_call 直写，无此问题）。
#[cfg(test)]
fn restored_panel_messages(
    restored: &[serde_json::Value],
    restored_ts: &[Option<u64>],
    approvals: &[(String, String)],
) -> Vec<session::PanelMessage> {
    // 只带时间读数、不带产出响应的测试视图（M460 的既有断言用）；归属仍走同一实现。
    let origins: Vec<ItemOrigin> = restored_ts
        .iter()
        .map(|ts| ItemOrigin {
            response: None,
            ts: *ts,
        })
        .collect();
    restored_panel_messages_with_users(restored, &origins, approvals, &[]).0
}

/// 测试入口：只给恢复项、不带时间读数 / 审批 sidecar / 标注（面板行来源标记等断言用）。
#[cfg(test)]
pub(crate) fn restored_panel_messages_with_users_for_test(
    restored: &[serde_json::Value],
) -> (Vec<session::PanelMessage>, Vec<(usize, usize)>, Vec<usize>) {
    restored_panel_messages_with_users(restored, &[], &[], &[])
}

/// [`restored_panel_messages`] 的唯一实现：另返回「input 下标 → 该 user 项在面板里的行下标」
/// 的映射（change withdraw-restored-user-message-nov27 用它重建恢复件的撤回目标）。
/// 只有真正产出面板行的 user 项进映射——没有行的项不能当目标（撤回会取空截断点）。
///
/// `marks` 是 [`restored_panel_marks`] 投影出的「恢复项下标 → 中断标注」：只在 assistant
/// 行上消费（user / tool / notice 行不带），与 live 面板的 status 取值同一集合。
fn restored_panel_messages_with_users(
    restored: &[serde_json::Value],
    origins: &[ItemOrigin],
    approvals: &[(String, String)],
    marks: &[(usize, String)],
) -> (Vec<session::PanelMessage>, Vec<(usize, usize)>, Vec<usize>) {
    // 工具结果按 call_id 先成图：调用项与输出项在 wire 里成组分离（同轮全部调用在前、
    // 输出在后，同序配对——provider 合同，M360），function_call 项落面板消息时按此回填。
    let mut outputs: std::collections::HashMap<&str, &str> = std::collections::HashMap::new();
    for item in restored {
        if item["type"].as_str() == Some("function_call_output") {
            if let (Some(call_id), Some(output)) =
                (item["call_id"].as_str(), item["output"].as_str())
            {
                outputs.insert(call_id, output);
            }
        }
    }
    // approval sidecar 按工具名分队列：function_call 项按序消费（同工具第 N 次调用配
    // 第 N 条 sidecar）。
    let mut approval_queue: std::collections::HashMap<&str, std::collections::VecDeque<&str>> =
        std::collections::HashMap::new();
    for (tool, decision) in approvals {
        approval_queue
            .entry(tool.as_str())
            .or_default()
            .push_back(decision.as_str());
    }
    let mut messages = Vec::new();
    // 面板行下标 → 产出该行的恢复项下标（撤回派生文件的标注种子靠它把面板 status 反查回位置）。
    let mut row_input: Vec<usize> = Vec::new();
    // input 下标 → 面板行下标（只收真正产出面板行的 user 项；恢复件撤回目标的唯一来源）。
    let mut user_panel_index: Vec<(usize, usize)> = Vec::new();
    let mut pending_reasoning: Option<String> = None;
    for (index, item) in restored.iter().enumerate() {
        let at = origins.get(index).and_then(|origin| origin.ts).unwrap_or(0);
        match item["type"].as_str() {
            Some("reasoning") => {
                pending_reasoning = thinking::reasoning_text(item);
            }
            Some("function_call") => {
                // 工具轮（本轮无正文 assistant 记录承载 reasoning）：面板无宿主，丢弃。
                pending_reasoning = None;
                let output = item["call_id"]
                    .as_str()
                    .and_then(|id| outputs.get(id).copied());
                let (text, status) = match output {
                    Some(raw) => {
                        let parsed = serde_json::from_str::<serde_json::Value>(raw).ok();
                        (
                            Some(raw.to_string()),
                            parsed.as_ref().and_then(panel_status_of),
                        )
                    }
                    None => (None, None),
                };
                let tool_name = item["name"].as_str().unwrap_or("");
                let arguments = item["arguments"].as_str().unwrap_or("");
                let web_input =
                    self::web::output::PanelWebInput::from_arguments(tool_name, arguments);
                let decision = approval_queue
                    .get_mut(tool_name)
                    .and_then(|queue| queue.pop_front())
                    .map(str::to_string);
                messages.push(session::PanelMessage {
                    role: "tool".into(),
                    text,
                    reasoning: None,
                    summary: Some(turn::summarize_args_for(tool_name, arguments)),
                    name: Some(tool_name.to_string()),
                    web_input,
                    status: status.map(str::to_string),
                    decision,
                    review: None,
                    user_authored: false,
                    ts: at,
                });
                row_input.push(index);
            }
            // 工具结果项不单独落面板消息——它的信息已回填给配对的 function_call 消息
            //（status / text，见上）；live 面板同样只显「调用了什么、带了什么参数」。
            Some("function_call_output") => {}
            _ => match item["role"].as_str() {
                Some("user") => {
                    // 面板文本从 wire 项还原（design §4.4）：content 数组形态经
                    // `attachments::panel_text_of_content`——文本 part 原文 + 图片 part 的
                    // `<image …/>` 占位行，与发送时入队的面板文本**同一条还原函数**，两侧
                    // 不可能漂（REVIEW.md 「同一语义两处真源」条）；图片卡片因此按原交错还原进面板。
                    // content 直接是字符串的旧形态走历史拼接口径。
                    let text = match item["content"].as_array() {
                        Some(content) => attachments::panel_text_of_content(content),
                        None => message_content_text(item),
                    };
                    if let Some(text) = text {
                        messages.push(session::PanelMessage {
                            role: "user".into(),
                            text: Some(text),
                            reasoning: None,
                            summary: None,
                            name: None,
                            web_input: None,
                            status: None,
                            decision: None,
                            review: None,
                            user_authored: turn::is_interactive_user_item(item),
                            ts: at,
                        });
                        row_input.push(index);
                        user_panel_index.push((index, messages.len() - 1));
                    }
                    // 显式 Skill 痕迹（change add-explicit-skill-trace-nov26）：用户消息项的本地字段
                    // 是恢复路径的唯一重建源——live 与恢复共用 `explicit_skill_panel_message`，
                    // 名称 / 终态 / 原因 / 时刻逐值一致；旧留存无该字段时零输出（不伪造）。
                    for trace in item[turn::SKILL_TRACE_FIELD]
                        .as_array()
                        .into_iter()
                        .flatten()
                    {
                        let Ok(mut trace) =
                            serde_json::from_value::<turn::ExplicitSkillTrace>(trace.clone())
                        else {
                            continue;
                        };
                        if trace.ts == 0 {
                            trace.ts = at;
                        }
                        messages.push(turn::explicit_skill_panel_message(&trace));
                        row_input.push(index);
                    }
                }
                Some("assistant") => {
                    let text = message_content_text(item).unwrap_or_default();
                    if text.is_empty() {
                        // 空正文轮不落面板消息（与 live 的 M367 口径一致）；其挂带的
                        // reasoning 无宿主，一并丢弃。
                        pending_reasoning = None;
                    } else {
                        // 全应用重启后的中断标注：sidecar 经 [`restored_panel_marks`] 投影成
                        // 这一行的 status（与 live 同一组取值 / 同一可见性判据）。
                        let status = marks
                            .iter()
                            .find(|(marked, _)| *marked == index)
                            .map(|(_, status)| status.clone());
                        messages.push(session::PanelMessage {
                            role: "assistant".into(),
                            text: Some(text),
                            reasoning: pending_reasoning.take(),
                            summary: None,
                            name: None,
                            web_input: None,
                            status,
                            decision: None,
                            review: None,
                            user_authored: false,
                            ts: at,
                        });
                        row_input.push(index);
                    }
                }
                _ => {}
            },
        }
    }
    (messages, user_panel_index, row_input)
}

/// 恢复期重建撤回目标（change withdraw-restored-user-message-nov27）：灌回 input 里**最后一条
/// 带交互来源标记的 user 项**及其面板行下标。
///
/// 判据只看持久化的机器标记（[`turn::USER_ORIGIN_FIELD`]），MUST NOT 用正文文本推断——后台通知
/// 与压缩摘要同样是 user 项，通知正文里的标记串不是来源证据。没有标记（本 change 之前的旧留存）、
/// 命中项没有面板行（内容为空）时返回 `None`：恢复出的会话就是没有可撤回目标，安全拒绝，
/// MUST NOT 猜一条目标、MUST NOT 给旧记录补写标记。
fn restored_withdraw_target(
    input: &[serde_json::Value],
    user_panel_index: &[(usize, usize)],
) -> Option<session::WithdrawTarget> {
    let input = input.iter().rposition(turn::is_interactive_user_item)?;
    let panel = user_panel_index
        .iter()
        .find(|(index, _)| *index == input)
        .map(|(_, panel)| *panel)?;
    Some(session::WithdrawTarget { input, panel })
}

/// 撤回派生文件的标注种子（change fix-harness-restart-marks-dec08）：把撤回点之前保留的
/// 面板 status 反查回**前缀项位置**（前缀 `input[..i]` 原样进 B，位置因此可跨链接力）。
///
/// 对齐判据 = 「前缀的重建面与 live 面板逐行同 role」：正常会话两者一致；live 侧存在恢复面
/// 不重建的行（error / compact / retry 行等）或 role 对不上时 **fail closed 返回空**——
/// 宁可丢标注，也绝不按错位下标把标注贴到别的行。
fn withdraw_seed_marks(
    prefix: &[serde_json::Value],
    kept_panel: &[session::PanelMessage],
) -> Vec<(usize, String)> {
    let origins = vec![ItemOrigin::default(); prefix.len()];
    let (reconstructed, _, row_input) =
        restored_panel_messages_with_users(prefix, &origins, &[], &[]);
    if reconstructed.len() != kept_panel.len() {
        return Vec::new();
    }
    let mut marks = Vec::new();
    for (row, built) in reconstructed.iter().enumerate() {
        let Some(kept) = kept_panel.get(row) else {
            return Vec::new();
        };
        if built.role != kept.role {
            return Vec::new();
        }
        let Some(status) = kept.status.as_deref() else {
            continue;
        };
        if kept.role == "assistant"
            && (status == "stopped" || status == turn::PANEL_STATUS_STEER_INTERRUPTED)
        {
            if let Some(index) = row_input.get(row) {
                marks.push((*index, status.to_string()));
            }
        }
    }
    marks
}

/// 驻留会话的清单读数（见 [`Runtime::residents`]）。
pub struct Resident {
    pub token: u64,
    /// 已发布文件的 session id；文件尚未落盘（排队中的首次发送等）为 `None`。
    pub file_id: Option<String>,
    pub busy: bool,
    pub waiting: usize,
    pub is_current: bool,
    pub title: Option<String>,
    pub first_user_text: Option<String>,
}

/// 钉了令牌的命令找不到会话（已作废 / 不属于本 vault / 已被丢弃）。
pub(crate) fn session_unknown_error() -> CommandError {
    CommandError::new(
        "harness_session_unknown",
        "找不到这个会话（可能已被替换、删除或所属 vault 已关闭）",
    )
}

/// 取得（必要时建立）该 vault 的会话：会话不存在时装配系统上下文、开新留存文件
/// （首行挂起 `session_open`，`opened_from` 取 pending_open 里的 reset 或 new），
/// system 全文与 assembly 清单原样灌进首行。
///
/// **唯一建立路径**（M362 收拢）：`acquire_turn` 与 `set_thinking_effort` 都经这里——两处各写
/// 一份建立逻辑必然漂移（REVIEW.md 「同一语义两处真源」条）。建立失败（留存文件打开失败）在插入之前返回，
/// 不留下半态会话（与收拢前 `acquire_turn` 的 entry 先判后插同口径）。
fn ensure_session<'a>(
    sessions: &'a mut HashMap<SessionKey, session::Session>,
    runtime: &Runtime,
    scope: &VaultScope,
    config: &HarnessConfig,
) -> Result<&'a mut session::Session, CommandError> {
    let root = scope.key();
    let key = SessionKey::current(&root);
    if !sessions.contains_key(&key) {
        let assembled = context::assemble_system(&scope.root);
        let session_id = jsonl::new_session_id();
        let opened_from = runtime
            .inner
            .pending_open
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&root)
            .unwrap_or("new");
        let open = session_open_payload(
            scope,
            config,
            &assembled,
            &session_id,
            opened_from,
            thinking::ThinkingEffort::default(),
            OpenExtras::default(),
        );
        let writer = jsonl::JsonlWriter::create(
            &session_id,
            &scope.vault_id,
            &open,
            runtime.persistence_reporter(scope),
        )?;
        sessions.insert(
            key.clone(),
            session::Session::new(
                scope.root.clone(),
                assembled.text,
                Vec::new(),
                thinking::ThinkingEffort::default(),
                writer,
            ),
        );
    }
    Ok(sessions.get_mut(&key).expect("just ensured"))
}

/// 构造 `session_open` 首行（三处装配点共用：会话建立 / 「新会话」重置 / 自动压缩，
/// 外加恢复的 resume——resume 内联自拼，不走本函数但同键集合）。完整装配记录 = system
/// 全文逐字节、每来源的路径与存在与否、provider / 模型 / 思考档位、opened_from
/// （new / reset / compact / resume；compact 时 compact_summary 在场）。
///
/// `assembled` 是当次装配的结构化结果——调用侧 MUST 与灌给会话的 system 全文同源
/// （同一次 `assemble_system`）；`thinking` 是该会话此刻的实际档位（首条记录前用户
/// 可能已切档，挂起行可由 `update_pending_open` 修正）。
///
/// `extras`（M526 收拢）：开新文件首行随附的可选内容——compact 摘要与读数种子。读数种子
/// `(读数快照, 累计器)` 在恢复/压缩时落进首行，这份文件再被恢复时从种子起算（链式恢复、
/// 跨压缩边界的读数因此不断档）；两者都是「开新文件时的一次性附加面」，合成一个参数免得
/// 装配形参膨胀。`OpenExtras::default()`（全新会话）不落这两键，恢复侧按零值缺省。
#[derive(Default)]
pub(crate) struct OpenExtras<'a> {
    /// compact 摘要（`opened_from=compact` 时在场，随首行留存）。
    pub compact_summary: Option<&'a str>,
    /// 读数种子（恢复/压缩时在场）。
    pub usage_seed: Option<(session::UsageSnapshot, session::CacheTotals)>,
}

pub(crate) fn session_open_payload(
    scope: &VaultScope,
    config: &HarnessConfig,
    assembled: &context::AssembledSystem,
    session_id: &str,
    opened_from: &str,
    thinking: thinking::ThinkingEffort,
    extras: OpenExtras<'_>,
) -> serde_json::Value {
    let mut payload = serde_json::json!({
        "kind": "session_open",
        "session_id": session_id,
        "vault_root": scope.key(),
        "opened_from": opened_from,
        "provider": config.provider,
        "model": llm::active_model(config),
        // wire 方言（change add-harness-chat-completions-dialect）：恢复充分性的推导依据之一
        // ——同一份 JSONL + 代码版本 + 该键能逐字节重建任意一轮的 wire 体。缺省值同样在场
        //（Mock 也写 `responses`：字段不缺席，含义是「这一轮没有真实 HTTP body」）。
        "wire_api": config.wire_api(),
        "thinking": thinking.as_str(),
        "system": assembled.text,
        "assembly": assembled.manifest,
    });
    if let Some(summary) = extras.compact_summary {
        payload["compact_summary"] = serde_json::json!(summary);
    }
    if let Some((usage, totals)) = extras.usage_seed {
        payload["usage"] = serde_json::to_value(usage).unwrap_or_default();
        payload["cache_totals"] = serde_json::to_value(totals).unwrap_or_default();
    }
    payload
}

// ---------------------------------------------------------------------------
// Tauri commands（契约由 tower 钉死，与 m303 面板共用，MUST NOT 改名/改签名）
// ---------------------------------------------------------------------------

/// 策略文件有效性闸（change add-vault-permission-policy-dec12 design §2.2）：每个发起新回合的入口
/// 共用这一处——非法即 `policy_invalid`（写明文件路径与第一处错误，面板错误行直出）。
fn ensure_policy_valid(root: &std::path::Path) -> Result<(), CommandError> {
    crate::policy::Policy::load(root)
        .map(|_| ())
        .map_err(|error| {
            CommandError::new(
                "policy_invalid",
                format!("权限策略文件不可用，无法发起对话：{error}"),
            )
            .param("file", crate::policy::POLICY_REL)
            .param("reason", error.message)
        })
}

/// 从 VaultState 解析 harness 作用域（command 层唯一依赖 commands 类型的点；
/// `root_and_policy` 的 pub 可见性由 M302 申请、tower 批准）。
fn vault_scope(vault: &crate::commands::VaultState) -> Result<VaultScope, CommandError> {
    let (root, policy, vault_id) = vault.root_policy_and_id()?;
    Ok(VaultScope {
        root,
        policy,
        vault_id,
        session: None,
    })
}

/// 同 [`vault_scope`]，并把会话令牌钉进作用域（`None` = 当前会话）。前端的会话级命令一律带令牌
/// （change harness-multisession-dec16 design D1）：切走当前会话后，迟到的批准 / 停止 / 重试
/// 仍然落在发起它们的那个会话上。
fn vault_scope_for(
    vault: &crate::commands::VaultState,
    session_token: Option<u64>,
) -> Result<VaultScope, CommandError> {
    let mut scope = vault_scope(vault)?;
    scope.session = session_token;
    Ok(scope)
}

/// 当前文件是否被权限策略的 deny 保护（change add-vault-permission-policy-dec12 design §3）：
/// 输入区上方的上下文 chip 据此显示「当前文件受权限策略保护，未注入」。判定与 `harness_send` 的
/// 注入闸同一个函数（[`crate::policy::rel_denied`]），前端不自己判。策略文件非法时返回 `true`
///（fail-closed；发送本来也会被拒）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_path_denied(
    vault: tauri::State<'_, crate::commands::VaultState>,
    path: String,
) -> Result<bool, CommandError> {
    let scope = vault_scope(&vault)?;
    Ok(crate::policy::rel_denied(&scope.root, &path))
}

/// 当前 vault 的沙箱状态（change add-cli-run-sandbox-dec12 design §2a / §3）：面板据此在级别为 `off` 时
/// 常驻「沙箱已关闭」提示、给被授权 vault 的策略非法告警。判定与 `cli_run` 共用 [`sandbox_spec::prepare`]
/// （同一个装配函数，前端不自己判）。形状：`{ level: "permissive" | "off" | "invalid" | "unavailable",
/// warnings: [{ kind: "granted_vault_invalid", vault: <名称>, path, reason }] }`；`invalid` = 当前 vault
/// 的策略文件非法（发起回合本来就会被拒），`unavailable` = 沙箱建不起来（`cli_run` 会报错）。
///
/// **线程语义**：`async fn` + `spawn_blocking`——装配要读策略文件与注册表，带通配 deny 时还会枚举 vault，
/// 不能占主线程（面板每次发送 / 回合收尾 / 输入框获焦都会重取）。
#[tauri::command(rename_all = "snake_case")]
pub async fn harness_sandbox_state(
    vault: tauri::State<'_, crate::commands::VaultState>,
) -> Result<serde_json::Value, CommandError> {
    let scope = vault_scope(&vault)?;
    // 闭包 panic / 运行时 join 失败：按「状态未知」回（面板不显示任何提示，真正的拦截在后端 `cli_run`）。
    Ok(
        tauri::async_runtime::spawn_blocking(move || sandbox_state_value(&scope.root))
            .await
            .unwrap_or_else(|_| serde_json::json!({ "level": "unavailable", "warnings": [] })),
    )
}

fn sandbox_state_value(root: &std::path::Path) -> serde_json::Value {
    let mut value = sandbox_state_core(root);
    // 审批档位与沙箱级别同属输入框旁的一个控件（change replace-permission-modes-with-review-tiers-dec12）：
    // `tier` 取当前 vault 策略文件的生效值（缺省 `review`）；策略文件非法时为 null（`level` 同时是 `invalid`）。
    value["tier"] = match crate::policy::Policy::load(root) {
        Ok(policy) => serde_json::json!(policy.tier().as_str()),
        Err(_) => serde_json::Value::Null,
    };
    value
}

fn sandbox_state_core(root: &std::path::Path) -> serde_json::Value {
    use sandbox_spec::{PrepareError, SandboxWarning};
    match sandbox_spec::prepare(root) {
        Ok(plan) => {
            let level = match plan.spec.level {
                sandbox::SandboxLevel::Off => "off",
                sandbox::SandboxLevel::Permissive => "permissive",
                sandbox::SandboxLevel::Strict => "strict",
            };
            let warnings: Vec<serde_json::Value> = plan
                .warnings
                .iter()
                .map(|warning| match warning {
                    SandboxWarning::GrantedVaultInvalid { vault, reason } => serde_json::json!({
                        "kind": "granted_vault_invalid",
                        "vault": vault.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| vault.display().to_string()),
                        "path": vault.display().to_string(),
                        "reason": reason,
                    }),
                })
                .collect();
            serde_json::json!({ "level": level, "warnings": warnings })
        }
        Err(PrepareError::PolicyInvalid(_)) => {
            serde_json::json!({ "level": "invalid", "warnings": [] })
        }
        Err(PrepareError::Unavailable(_)) => {
            serde_json::json!({ "level": "unavailable", "warnings": [] })
        }
    }
}

/// 把用户在输入框旁控件上的切换写进当前 vault 的策略文件（用户本人的动作，**不出批准卡**；文件不存在时新建）。
/// 策略文件非法时拒绝（不覆盖人手写坏的内容）。写入走 `policy::write_atomic`（进程内锁 + 写前复读 + 原子替换）。
fn write_user_policy_setting(
    root: &std::path::Path,
    tier: Option<crate::policy::Tier>,
    sandbox: Option<crate::policy::SandboxMode>,
) -> Result<(), CommandError> {
    if let Err(error) = crate::policy::Policy::load(root) {
        return Err(CommandError::new(
            "policy_invalid",
            format!("权限策略文件不可用（{error}），未写入；请先修正该文件"),
        )
        .param("file", crate::policy::POLICY_REL)
        .param("reason", error.message));
    }
    crate::policy::write_user_setting(root, tier, sandbox).map_err(|error| match error {
        crate::policy::WriteError::ChangedConcurrently => CommandError::new(
            "policy_changed_concurrently",
            "权限策略文件刚被改动，本次切换未写入；请重试",
        ),
        crate::policy::WriteError::Failed(message) => CommandError::new(
            "policy_write_failed",
            format!("写入权限策略文件失败：{message}"),
        )
        .param("reason", message),
    })
}

/// 切换当前 vault 的审批档位（`review` / `ask` / `full`）。对下一次判定生效。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_set_tier(
    vault: tauri::State<'_, crate::commands::VaultState>,
    tier: String,
) -> Result<(), CommandError> {
    let scope = vault_scope(&vault)?;
    let tier = crate::policy::Tier::parse(&tier).ok_or_else(|| {
        CommandError::new(
            "harness_tier_invalid",
            format!("审批档位 {tier} 非法（可选：review / ask / full）"),
        )
        .param("tier", tier.clone())
    })?;
    write_user_policy_setting(&scope.root, Some(tier), None)
}

/// 切换当前 vault 的沙箱级别（`strict` / `permissive` / `off`）。这是**用户**的入口：`off` 只能经这里或手改策略文件
///（`permissions_update` 的 `set_sandbox` 拒绝 `off`）；确认框由前端负责。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_set_sandbox(
    vault: tauri::State<'_, crate::commands::VaultState>,
    sandbox: String,
) -> Result<(), CommandError> {
    let scope = vault_scope(&vault)?;
    let mode = crate::policy::SandboxMode::parse(&sandbox).ok_or_else(|| {
        CommandError::new(
            "harness_sandbox_invalid",
            format!("沙箱级别 {sandbox} 非法（可选：strict / permissive / off）"),
        )
        .param("sandbox", sandbox.clone())
    })?;
    write_user_policy_setting(&scope.root, None, Some(mode))
}

#[tauri::command(rename_all = "snake_case")]
pub fn harness_skills_list(
    vault: tauri::State<'_, crate::commands::VaultState>,
) -> Result<Vec<context::SkillSummary>, CommandError> {
    let scope = vault_scope(&vault)?;
    let skills = context::discover_skills(&scope.root);
    Ok(context::skill_summaries(&skills))
}

/// 发送一条提问。立即返回：工具循环在 `lumir-harness-llm` 专线程跑，进展经
/// `harness:event` 事件推送；上下文块 `context_json` 是 TS 侧组装的
/// `{path, selection?} | {path, viewport_range?}`（宽容解析，见 [`turn::parse_context`]）。
///
/// 投递投影 `parts_json` 是 TS 侧 `serializeDelivery` 的产物（有序 text/image part 数组，
/// design §4.2）——前端是序列化的唯一执行者，Rust 只做「parts → content 数组」构造。
///
/// 发送闸（design §6，能力判据的唯一产出点）：投影含 image part 且当前 provider + model
/// 未声明 vision 能力 → `harness_image_unsupported`（人话 message + `param` 模型名），
/// **不建会话、不入队**；前端收到该 code → toast + 把消息里的图片卡片标错误态（前端
/// MUST NOT 另立能力判定）。放行后含图消息照常入队——会话侧与 JSONL 恒为引用形态，
/// base64 展开落在 client 发送前（`attachments::expand_image_refs`）。
fn parse_explicit_skill_names(skills_json: &str) -> Result<Vec<String>, CommandError> {
    serde_json::from_str::<Vec<String>>(skills_json).map_err(|e| {
        CommandError::new(
            "harness_skills_invalid",
            format!("Skill 选择元数据必须是字符串数组：{e}"),
        )
        .param("reason", e.to_string())
    })
}

/// 发送预检的产物（`harness_send` 与 `harness_steer` **共用同一份预检**，design §2.2）：
/// Skill 名解析 → 投递投影解析 → 发送期缺失态 → 图片能力闸 → 上下文块解析。
/// MUST NOT 出现第二套预检——steer 消息与普通消息的能力面因此逐字相同。
struct SendPayload {
    parts: Vec<attachments::DeliveryPart>,
    context_section: Option<String>,
    skill_names: Vec<String>,
}

fn send_preflight(
    parts_json: &str,
    context_json: &str,
    skills_json: &str,
    config: &HarnessConfig,
    vault_root: &std::path::Path,
) -> Result<SendPayload, CommandError> {
    let skill_names = parse_explicit_skill_names(skills_json)?;
    let parts = attachments::parse_delivery_parts(parts_json)?;
    // 发送期缺失态（task 4.7）：没有 provider / 缺 Key / 缺 Base URL / 没有模型时在建会话之前
    // 给出人话错误——顺序在图片闸之前，否则「没有 provider 却附了图」会报成图片不支持。
    llm::send_preflight(config)?;
    // 发送闸（design §6，能力判据的唯一产出点）：不建会话、不入队。
    if let Some(error) = image_gate_error(&parts, config) {
        return Err(error);
    }
    let mut context = turn::parse_context(context_json)?;
    // 编辑器上下文的 deny 闸（design §3，权威判定在这里；前端 chip 只是同判据的呈现）：当前文件命中
    // deny 时整段不注入——路径与视口行范围都不进消息。
    if context
        .path
        .as_deref()
        .is_some_and(|path| crate::policy::rel_denied(vault_root, path))
    {
        context = turn::ContextBlock::default();
    }
    let context_section = turn::context_section(&context);
    Ok(SendPayload {
        parts,
        context_section,
        skill_names,
    })
}

#[tauri::command(rename_all = "snake_case")]
pub fn harness_send<R: tauri::Runtime>(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    app: tauri::AppHandle<R>,
    parts_json: String,
    context_json: String,
    skills_json: String,
    session_token: Option<u64>,
) -> Result<(), CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let config = config::load()?.config.harness;
    let payload = send_preflight(
        &parts_json,
        &context_json,
        &skills_json,
        &config,
        &scope.root,
    )?;
    // `harness_send` 的 busy 语义**保持不变**（`acquire_turn` 仍回 `harness_busy`）：
    // 在途注入走独立的 `harness_steer`，MUST NOT 让普通发送悄悄变成注入（design §2.2）。
    start_turn(
        app,
        runtime.inner().clone(),
        scope,
        config,
        payload.parts,
        payload.context_section,
        payload.skill_names,
        // 交互发送没有运行交接契约：注册表原样暴露（`None`）。
        None,
        None,
        None,
        // 交互发送不记运行用量（运行记录只服务定时任务）。
        None,
        // 交互用户轮：失败允许登记可重试状态（design §8）。
        turn::TurnOrigin::Interactive,
    )
}

/// 运行中消息注入（change add-harness-steer-message-dec06，design §2.2）。
///
/// - 会话**不 busy** → 走普通发送路径（`started_new_turn`），MUST NOT 让用户重发；
/// - 会话 busy → 写进收件箱（`queued` + `steer_id`），**只写收件箱**：消费之前 MUST NOT 进
///   `input` / 面板 / JSONL；
/// - 幂等：同一 `request_id` 重复到达只入队一次，回执与首次相同（`duplicate = true`）；
/// - stopping 期间照常入队（不碰 `abort_requested`，裁决点 1）。
///
/// busy 判定与入队在**同一把会话锁**里完成：与「收口转新一轮」的取走线性化——判定之后才起的
/// 轮次不会把这条消息漏在收件箱里（design §2.5）。
#[tauri::command(rename_all = "snake_case")]
#[allow(clippy::too_many_arguments)] // Tauri 命令的入参就是前端的具名参数；session_token 是多会话寻址的第 8 个。
pub fn harness_steer<R: tauri::Runtime>(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    app: tauri::AppHandle<R>,
    parts_json: String,
    context_json: String,
    skills_json: String,
    request_id: String,
    session_token: Option<u64>,
) -> Result<session::SteerOutcome, CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let config = config::load()?.config.harness;
    let payload = send_preflight(
        &parts_json,
        &context_json,
        &skills_json,
        &config,
        &scope.root,
    )?;
    let arrived_ts = jsonl::unix_secs_now();
    let runtime_ref = runtime.inner().clone();
    let enqueue = |runtime: &Runtime, scope: &VaultScope| {
        runtime
            .with_session(scope, |session| {
                if !session.is_busy() {
                    return None;
                }
                Some(session.enqueue_steer(
                    &request_id,
                    payload.parts.clone(),
                    payload.context_section.clone(),
                    payload.skill_names.clone(),
                    arrived_ts,
                ))
            })
            // 无会话 = 不 busy（M350 的宽容探测）：按普通发送走。
            .unwrap_or(None)
    };
    if let Some((steer_id, duplicate)) = enqueue(&runtime_ref, &scope) {
        emit_steer_queued(
            &app,
            &runtime_ref,
            &scope,
            steer_id,
            &request_id,
            arrived_ts,
        );
        return Ok(session::SteerOutcome {
            disposition: session::STEER_DISPOSITION_QUEUED.to_string(),
            steer_id,
            duplicate,
        });
    }
    match start_turn(
        app.clone(),
        runtime_ref.clone(),
        scope.clone(),
        config.clone(),
        payload.parts.clone(),
        payload.context_section.clone(),
        payload.skill_names.clone(),
        None,
        None,
        None,
        None,
        turn::TurnOrigin::Interactive,
    ) {
        Ok(()) => Ok(session::SteerOutcome {
            disposition: session::STEER_DISPOSITION_STARTED_NEW_TURN.to_string(),
            steer_id: 0,
            duplicate: false,
        }),
        // 竞态：判定与起轮之间会话刚落进 busy ⇒ 入收件箱（与已在途时同一口径）。
        Err(error) if error.code == "harness_busy" => {
            let Some((steer_id, duplicate)) = enqueue(&runtime_ref, &scope) else {
                return Err(error);
            };
            emit_steer_queued(
                &app,
                &runtime_ref,
                &scope,
                steer_id,
                &request_id,
                arrived_ts,
            );
            Ok(session::SteerOutcome {
                disposition: session::STEER_DISPOSITION_QUEUED.to_string(),
                steer_id,
                duplicate,
            })
        }
        Err(error) => Err(error),
    }
}

/// `steer_queued` 事件（design §2.6）：只带元数据，正文不在事件里——正文真源是收件箱项。
fn emit_steer_queued<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    runtime: &Runtime,
    scope: &VaultScope,
    steer_id: u64,
    request_id: &str,
    arrived_ts: u64,
) {
    use events::EventSink as _;
    let token = runtime
        .with_session(scope, |session| session.subagent_token())
        .unwrap_or(0);
    let sink = turn::TauriEventSink(app.clone());
    let scoped = events::ScopedSink::new(&sink, scope.key(), token);
    scoped.emit(events::steer_queued(steer_id, request_id, arrived_ts));
}

/// 撤回一条**尚未被轮首消费**的待注入消息（design §3）：只从收件箱移除，不碰 `input` / 面板 /
/// 任何文件——MUST NOT 产生任何文件变化。回执给前端回填 composer（原文在前、当前输入在后）。
///
/// **幂等**：收件箱里已经没有这条（已被轮首消费 / 已撤回过 / id 不认识）时返回 `null`——
/// 目标状态「它不在收件箱里」已经成立，不另造一个错误码（前端按「无事可做」处理）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_steer_cancel(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    steer_id: u64,
    session_token: Option<u64>,
) -> Result<Option<session::WithdrawnComposer>, CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let Some(pending) =
        runtime.with_session(&scope, |session| session.remove_pending_steer(steer_id))?
    else {
        return Ok(None);
    };
    let content = attachments::content_of_parts(&pending.parts);
    let text = attachments::panel_text_of_content(&content).unwrap_or_default();
    let mut skills: Vec<String> = Vec::new();
    for name in &pending.skill_names {
        if !skills.iter().any(|existing| existing == name) {
            skills.push(name.clone());
        }
    }
    Ok(Some(session::WithdrawnComposer {
        text: turn::strip_context_section(&text).to_string(),
        skills,
    }))
}

/// 显式重试（change add-harness-turn-retry-nov23 design §4.2）：在同一个会话、同一个逻辑轮次
/// 里重新发出失败的那一次 provider 往返。
///
/// 原子守卫与取票在 [`Runtime::begin_retry`]（同一把锁内：无会话 / 忙 / 无失败 / 世代过期 /
/// vision 前置闸 / `input_len` 不符 → 消费 `failed` → `begin_turn`）。线程体与发送路径共用
/// `turn::run_turn_resume`（sink / client / catch_unwind / release / title 的同一实现），
/// **MUST NOT** 再调 `acquire_turn`——此时相位已是 Running，二次 acquire 必得 busy。
///
/// 线程起不来：`rollback_retry` 放回 `failed`、回滚 `turn_seq`、`end_turn()`，返回
/// `harness_thread_failed`——用户可再点，这不是自动重试。
///
/// 配置级失败（provider 刚被删 / Key 刚被清）：`begin_retry` 已消费旧失败，本设计不自动恢复
/// （与「配置级失败不提供重试」一致）；错误事件照常上屏，用户修好配置后重新发送。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_retry(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    app: tauri::AppHandle,
    turn: u64,
    session_token: Option<u64>,
) -> Result<(), CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    // 策略文件非法 ⇒ 不重发失败轮次（与 `start_turn` 同一判据；放在 `begin_retry` 之前，
    // 不消费可重试状态——文件修好后「重试」钮照常可用）。
    ensure_policy_valid(&scope.root)?;
    // 配置快照只读一次：vision 前置闸与重试线程 MUST 使用同一份（不在检查后重新 load）。
    let config = config::load()?.config.harness;
    let failed = runtime.inner().begin_retry(&scope, &config, turn)?;
    let scope = match runtime.inner().session_token_of(&scope) {
        Some(token) => scope.pinned(token),
        None => scope,
    };
    let runtime_thread = runtime.inner().clone();
    let runtime_rollback = runtime.inner().clone();
    let scope_thread = scope.clone();
    let scope_rollback = scope.clone();
    let user_text = failed.user_text.clone();
    if let Err(e) = std::thread::Builder::new()
        .name("lumir-harness-llm".into())
        .spawn(move || {
            turn::run_turn_resume(app, runtime_thread, scope_thread, config, user_text);
        })
    {
        runtime_rollback.rollback_retry(&scope_rollback, failed);
        return Err(
            CommandError::new("harness_thread_failed", format!("无法启动对话线程：{e}"))
                .param("reason", e.to_string()),
        );
    }
    Ok(())
}

/// 运行发起的**单一实现**（change add-cron-runtime-daemon §3.2 / §3.4）：`harness_send` 与
/// `harness_cron_run` 都只经它——acquire busy → 起 `lumir-harness-llm` 线程 → `turn::run_turn`。
/// 两条入口的差别只有「哪个 runtime 实例 + 有没有终态回调」，不存在第二套发送 / 装配逻辑。
///
/// `completion` 在轮次结束后（`run_turn` 已释放 busy）在线程内调用一次：cron 入口用它投
/// `cron:run_finished`，普通发送传 `None`。
///
/// `tool_policy` 是运行契约（`RunSpec.tool_policy`）在白名单维度的**唯一消费入口**：拿到 busy
/// 之后挂到 runtime 上，`SessionContext` 构造时读取并过滤工具定义，`release_turn` 清掉。
/// 交互发送传 `None`（没有交接契约 ⇒ 完整注册表）；cron 两个槽位都传契约值。
#[allow(clippy::too_many_arguments)] // 两个入口共用这一条运行实现；拆结构体只会把参数换个容器。
fn start_turn<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    runtime: Runtime,
    scope: VaultScope,
    config: HarnessConfig,
    parts: Vec<attachments::DeliveryPart>,
    context_section: Option<String>,
    skill_names: Vec<String>,
    tool_policy: Option<run::ToolPolicy>,
    landing: Option<std::sync::Arc<dyn crate::cron::LandingPort>>,
    usage_sink: Option<std::sync::Arc<std::sync::Mutex<crate::cron::RunUsage>>>,
    completion: Option<Box<dyn FnOnce() + Send>>,
    origin: turn::TurnOrigin,
) -> Result<(), CommandError> {
    // 策略文件非法 ⇒ 不发起新回合（fail-closed，change add-vault-permission-policy-dec12 design §2.2）：
    // 在 `acquire_turn` 之前拒绝，不占 busy、不建会话状态；文件修好后的下一次发送即恢复。
    ensure_policy_valid(&scope.root)?;
    let token = runtime.acquire_turn(&scope, &config)?;
    // 钉住令牌：轮次线程之后的每次会话访问都落在这个会话上，用户切走当前会话不会让它漂移。
    let scope = scope.pinned(token);
    if let Some(policy) = tool_policy {
        // 契约在拿到 busy 之后才挂上：acquire 失败（busy）不得留下本轮策略。
        runtime.set_tool_policy(&scope, policy);
    }
    let runtime_thread = runtime.clone();
    let runtime_release = runtime.clone();
    let scope_release = scope.clone();
    if let Err(e) = std::thread::Builder::new()
        .name("lumir-harness-llm".into())
        .spawn(move || {
            turn::run_turn(
                app,
                runtime_thread,
                scope,
                config,
                parts,
                context_section,
                skill_names,
                origin,
                landing,
                usage_sink,
            );
            if let Some(completion) = completion {
                completion();
            }
        })
    {
        // 起线程失败：释放 busy，别把会话永远留在占用态。
        runtime_release.release_turn(&scope_release);
        return Err(
            CommandError::new("harness_thread_failed", format!("无法启动对话线程：{e}"))
                .param("reason", e.to_string()),
        );
    }
    Ok(())
}

/// 收口转新一轮的运行发起（change add-harness-steer-message-dec06，design §2.5）：与
/// [`start_turn`] 同一条链路——`acquire_turn`（busy 判定）→ 起 `lumir-harness-llm` 线程 →
/// `turn::run_turn_steer_batch`。MUST NOT 新增触发源、MUST NOT 在循环内按来源分叉。
/// 收口转新一轮的**判空 + 取票**（不含起线程；抽成独立函数以便单测——`run_turn_inner` 的收口块
/// 此前零覆盖，这正是评审 F1 那个 P1 全量测试没红的原因）。
///
/// **先判空、再 `acquire_turn`**（评审 F1）：空收件箱时**不碰 busy、不碰 `failed` / `turn_seq`**——
/// `acquire_turn` 会 `begin_turn()`，它会 `turn_seq += 1` 且 `self.failed = None`；无条件 acquire 会把
/// 失败轮登记的 `failed` 静默清空，「失败轮显式重试」因此被废掉（change add-harness-turn-retry-nov23
/// 的静默功能回归）。
///
/// 竞态推演（不丢消息）：判空与 acquire 之间到达的 steer 看到 `!busy`（上一轮已 `release_turn`）⇒
/// 直接 `started_new_turn`、不进收件箱；acquire 因别的轮次在跑而失败 ⇒ 收件箱原样保留，该轮自己的
/// 轮首 drain 会消费它。
///
/// 顺带：收口不再无条件占用 busy 窗口（并发 `harness_send` 不会再撞上 `harness_busy`）。
pub(crate) fn acquire_steer_handover(
    runtime: &Runtime,
    scope: &VaultScope,
    config: &HarnessConfig,
) -> Result<Option<Vec<session::PendingSteer>>, CommandError> {
    let has_pending = runtime
        .with_session(scope, |session| !session.pending_steer().is_empty())
        .unwrap_or(false);
    if !has_pending {
        return Ok(None);
    }
    // 同 `start_turn`：策略文件非法时不转新一轮，收件箱原样保留。
    ensure_policy_valid(&scope.root)?;
    runtime.acquire_turn(scope, config)?;
    let items = runtime
        .with_session(scope, |session| session.take_pending_steer())
        .unwrap_or_default();
    if items.is_empty() {
        // 拿到 busy 之后收件箱已被别的路径取空（撤回 / 竞态）：没有可发的内容，平凡释放。
        runtime.release_turn(scope);
        return Ok(None);
    }
    Ok(Some(items))
}

/// 收口转新一轮的运行发起（change add-harness-steer-message-dec06，design §2.5）：与
/// [`start_turn`] 同一条链路——`acquire_turn`（busy 判定）→ 起 `lumir-harness-llm` 线程 →
/// `turn::run_turn_steer_batch`。MUST NOT 新增触发源、MUST NOT 在循环内按来源分叉。
///
/// 起线程失败时把已取走的项**放回收件箱**（[`session::Session::restore_pending_steer`]，
/// 不走 `enqueue_steer`——`request_id` 已在幂等键表里）。
pub(crate) fn start_turn_steer_batch<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    runtime: Runtime,
    scope: VaultScope,
    config: HarnessConfig,
) -> Result<(), CommandError> {
    let Some(items) = acquire_steer_handover(&runtime, &scope, &config)? else {
        return Ok(());
    };
    let scope = match runtime.session_token_of(&scope) {
        Some(token) => scope.pinned(token),
        None => scope,
    };
    let runtime_thread = runtime.clone();
    let runtime_release = runtime.clone();
    let scope_release = scope.clone();
    let restore_runtime = runtime.clone();
    let restore_scope = scope.clone();
    let restore_items = items.clone();
    if let Err(e) = std::thread::Builder::new()
        .name("lumir-harness-llm".into())
        .spawn(move || {
            turn::run_turn_steer_batch(app, runtime_thread, scope, config, items);
        })
    {
        // 起线程失败：释放 busy，别把会话永远留在占用态（与 `start_turn` 同一处置），
        // 并把已取走的项放回收件箱——MUST NOT 静默丢失。
        runtime_release.release_turn(&scope_release);
        let _ = restore_runtime.with_session(&restore_scope, |session| {
            session.restore_pending_steer(restore_items)
        });
        return Err(
            CommandError::new("harness_thread_failed", format!("无法启动对话线程：{e}"))
                .param("reason", e.to_string()),
        );
    }
    Ok(())
}

/// `cron:run` 交接的运行入口（change add-cron-runtime-daemon §3.3 / §3.4 / §3.7）。
///
/// 与 `harness_send` 共用同一条运行实现（`Runtime::acquire_turn` + `turn::run_turn`），差别只在
/// **会话槽位**：`slot = "interactive"` 用进程共享的交互运行时（点击发起，用户能看见）；
/// `slot = "run"` 用 [`Runtime::isolated`] 的独立实例（无人值守，事件不渲染进当前 transcript）。
///
/// 运行终态由 `cron:run_finished` 事件交给前端接线层，再由 `cron_run_result` 命令回执——
/// 终态只有那一个产出点（design §6.1）。
/// `harness_cron_run` 的入参（一个对象参数：字段平铺会让 command 签名超过 clippy 的参数
/// 上限）：**运行契约（`RunSpec`）+ 任务载荷**，与 `cron:run` 的线格式同一形状。
///
/// `RunSpec` 按 change add-harness-subagents design §2.1 不含任务知识，所以目标 vault、prompt、
/// 会话形态与模型覆盖是契约之外的 sibling 字段。本入口只校验并执行契约：会话槽位与批准语义
/// 都从 `spec` 的枚举值取，不另看字符串。
#[derive(Debug, Clone, serde::Deserialize)]
pub struct CronRunRequest {
    #[serde(flatten)]
    pub spec: run::RunSpec,
    /// 触发源字面量：只进诊断事件 `cron_run_started.trigger`。
    pub trigger: String,
    pub target_vault: String,
    pub prompt: String,
    pub session: String,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
}

/// cron 运行的终态回执形态（两个入口的**唯一**差别）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CronReceipt {
    /// 交互槽位（点击发起 / 立即运行）：终态事件交前端接线层，由 `cron_run_result` 命令回执。
    Event,
    /// 无人值守槽位：终态由 completion 闭包直接投给守护线程（`crate::cron_run_result`），
    /// 不经前端——后台运行不要求主窗口在场，也不发 `cron:run_finished`。
    Direct,
}

/// cron 运行契约的入口校验（两个入口共用）：返回 `(task, run_id)`。
fn validate_cron_spec(spec: &run::RunSpec) -> Result<(String, String), CommandError> {
    if spec.background {
        return Err(CommandError::new(
            "run_spec_invalid",
            "cron 运行不是后台委派",
        ));
    }
    // cron 只有轮次预算（`max_tokens` / `deadline` 无人值守路径不参与判定）：带了别的闸即拒，
    // 不让契约声明一个没有消费者的阈值。
    if spec.budget.max_tokens != 0 || spec.budget.deadline.is_some() {
        return Err(CommandError::new(
            "run_spec_invalid",
            "cron 运行只支持轮次预算",
        ));
    }
    if !(config::LOOP_MAX_MIN..=config::LOOP_MAX_MAX).contains(&spec.budget.max_rounds) {
        return Err(CommandError::new(
            "run_spec_invalid",
            "轮次预算超出合法区间",
        ));
    }
    // 触发来源必须是 cron：`task` + `run_id` 是终态回执与去重状态的关联键。
    let run::RunOrigin::Cron { task, run_id } = spec.origin.clone() else {
        return Err(CommandError::new(
            "run_spec_invalid",
            "cron 运行只接受 cron 触发来源",
        ));
    };
    if let Some(unknown) = spec.tool_policy.allow.iter().find(|name| {
        !tools::TOOL_NAMES.contains(&name.as_str()) && name.as_str() != tools::LANDING_TOOL_NAME
    }) {
        return Err(CommandError::new(
            "run_spec_invalid",
            format!("工具白名单含未知工具：{unknown}"),
        ));
    }
    Ok((task, run_id))
}

/// 不读 `VaultState` 的 `VaultScope` 构造点（change add-cron-cross-vault-run-dec21 tasks 1.1）：
/// `root` = 目标 vault 的规范化根；`policy` = `IgnorePolicy::load`（与打开链路同一范式，
/// `commands.rs` 的 `prepare_open`）；`vault_id` 由调用方从注册表**只读**查找给出；
/// `session = None`（该 vault 的当前会话）。
///
/// 本函数 MUST NOT 读 `VaultState`——后台运行绝不碰用户当前打开的 vault（单测
/// `unattended_scope_never_reads_vault_state` 按源码钉住这条边界）。
pub(crate) fn vault_scope_for_target(root: &std::path::Path, vault_id: &str) -> VaultScope {
    let vault_config = config::load()
        .map(|snapshot| snapshot.config.vault)
        .unwrap_or_default();
    VaultScope {
        root: root.to_path_buf(),
        policy: IgnorePolicy::load(root, &vault_config.rule_files, &vault_config.ignore),
        vault_id: vault_id.to_string(),
        session: None,
    }
}

/// 无人值守运行的过期上下文闸（change add-cron-cross-vault-run-dec21；lead 2026-12-23 裁决 + 返修）：
/// provider 许可等待最多 [`crate::cron::UNATTENDED_PROVIDER_WAIT`]，期间任务可能被移除 / 暂停 /
/// 重新注册换目标 vault。起跑前重读配置核对**整份有效配置 + 稳定目标 + 稳定身份 + 可派发性**：
/// 任务已删、已暂停、同 id 同库改 prompt / model / delivery / session / at / days / every_hours /
/// 目标 vault / name、或规范化根变（软链重指）、或稳定 id 变（重注册换 id）、或目标目录 / 策略
/// 重新不可派发，一律判 `task_changed`，不按过期上下文（旧 prompt / 旧 vault / 旧调度）起跑。
fn ensure_task_current(
    task_id: &str,
    original: &config::CronTask,
    target_root: &std::path::Path,
    vault_id: &str,
) -> Result<(), CommandError> {
    let snapshot = config::load()?;
    let (scheduled, _drift) = crate::cron::schedule_of(&snapshot.config.cron.tasks);
    let current = ensure_task_matches(&scheduled, task_id, original)?;
    // 稳定目标：规范化根逐字一致——配置字符串不变而软链指向变了时，`CronTask` 的 `PartialEq` 会漏掉，
    // 这里用 `schedule_of` 解析出的 `vault_root`（已 canonicalize）与排队前捕获的根再比一次。
    let canonical =
        |p: &std::path::Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    if canonical(std::path::Path::new(&current.vault_root)) != canonical(target_root) {
        return Err(CommandError::new(
            "task_changed",
            "任务目标 vault 已改变，本次运行未发起",
        ));
    }
    // 稳定身份 + 重新核可派发性：稳定 id 不变、目标目录仍可读、策略文件仍可读且合法。
    let registered = crate::vault_registry::find_registered(target_root)
        .ok()
        .flatten()
        .map(|entry| crate::cron::TargetVault {
            id: entry.id,
            name: crate::vault_registry::display_name(&entry.path),
        });
    if registered.as_ref().map(|v| v.id.as_str()) != Some(vault_id) {
        return Err(CommandError::new(
            "task_changed",
            "任务目标 vault 已重新注册，本次运行未发起",
        ));
    }
    let policy_ok = crate::policy::Policy::load(target_root).is_ok();
    match crate::cron::check_dispatchable(target_root, registered, policy_ok) {
        crate::cron::Dispatchability::Ready(_) => Ok(()),
        crate::cron::Dispatchability::Skip(_) => Err(CommandError::new(
            "task_changed",
            "任务目标 vault 已不可派发，本次运行未发起",
        )),
    }
}

/// [`ensure_task_current`] 的纯比较段（不读配置，单测直接驱动）：`scheduled` 里的当前任务与发起
/// 时刻登记的 `original` 逐字段相等（`CronTask` 的 `PartialEq`），任一字段变化（prompt / model /
/// delivery / session / at / days / every_hours / 暂停 / 目标 vault / name）都判 `task_changed`。
/// 返回命中的当前任务，供调用方做规范化根 / 稳定 id 的二次比较。
fn ensure_task_matches<'a>(
    scheduled: &'a [crate::cron::ScheduledTask],
    task_id: &str,
    original: &config::CronTask,
) -> Result<&'a crate::cron::ScheduledTask, CommandError> {
    let Some(current) = scheduled
        .iter()
        .find(|scheduled| scheduled.task.id == task_id)
    else {
        return Err(CommandError::new(
            "task_changed",
            "任务已删除或不存在，本次运行未发起",
        ));
    };
    if &current.task != original {
        return Err(CommandError::new(
            "task_changed",
            "任务配置已改变，本次运行未发起",
        ));
    }
    Ok(current)
}

/// 一次 cron 运行的发起（两个入口共用的**唯一**运行实现）：装配配置与会话形态、注入落地回报
/// 端口与用量累加器、起 `start_turn`、记 `cron_run_started`。
///
/// `admission` = 无人值守运行的 provider 许可准入上限（`Some` 时在起跑前按该上限等一枚许可，
/// 超时即 `provider_queue_timeout`、**不发起**；`None` = 交互槽位，照常在第一次请求时取许可）。
struct CronLaunch {
    spec: run::RunSpec,
    trigger: String,
    prompt: String,
    shape: config::SessionShape,
    session_id: Option<String>,
    model: Option<String>,
    /// 无人值守运行的**完整任务配置**（过期上下文闸 [`ensure_task_current`] 用）；交互槽位为
    /// `None`（点击 / 手动运行没有 provider 许可等待窗口，发起时任务即已解析）。
    task: Option<config::CronTask>,
    /// 无人值守运行的准入原子分界（[`crate::cron::AdmissionGate`]）：`Waiting → Starting` 在取得
    /// 许可、重核之后、任何会话副作用之前 CAS；交互槽位为 `None`。
    gate: Option<std::sync::Arc<crate::cron::AdmissionGate>>,
}

fn launch_cron_run(
    app: &tauri::AppHandle,
    run_runtime: Runtime,
    scope: VaultScope,
    launch: CronLaunch,
    receipt: CronReceipt,
    admission: Option<std::time::Duration>,
) -> Result<(), CommandError> {
    let CronLaunch {
        spec,
        trigger,
        prompt,
        shape,
        session_id,
        model,
        task: original_task,
        gate,
    } = launch;
    let (task, run_id) = validate_cron_spec(&spec)?;
    let mut base = config::load()?.config.harness;
    // 契约的轮次预算是本次运行的唯一预算来源（cron 启动装载 / 运行期经注册通道重载；
    // 配置文件变化本身不触发重读，改动最迟在下一次启动或下一次注册重载时生效）。
    base.loop_max = spec.budget.max_rounds;
    let (config, warning) = with_model_override(&base, model.as_deref());
    if let Some(warning) = warning {
        crate::logging::config_warning("cron", &warning);
    }
    // 发送期缺失态（task 4.7）：无人值守运行同样在建会话之前失败并回执人话错误。
    llm::send_preflight(&config)?;
    // provider 许可准入（change add-cron-cross-vault-run-dec21；lead 2026-12-23 裁决）：
    // 无人值守运行起跑前最多等 `admission` 这么久；超时即「未发起」（`provider_queue_timeout`），
    // 不建会话、不起线程。拿到的那一枚交给本次运行的第一个 provider 请求消费。
    let permit = match admission {
        Some(timeout) => match scheduler::acquire_provider_request_until(
            &config.provider,
            config.subagents.max_concurrent,
            scheduler::RequestPriority::Child,
            Some(timeout),
            gate.as_deref().map(|g| g.cancel_flag()),
        ) {
            Some(permit) => Some(permit),
            None => {
                // 超时与取消都返回 None：取消（任务被移除 / 暂停 / 换配置置位）记 `task_changed`，
                // 超时记 `provider_queue_timeout`。两条路径都不建会话、不写 `last_fired`。
                if gate
                    .as_deref()
                    .is_some_and(|g| g.cancel_flag().load(std::sync::atomic::Ordering::SeqCst))
                {
                    return Err(CommandError::new(
                        "task_changed",
                        "排队等模型服务许可期间任务已取消，本次运行未发起",
                    ));
                }
                return Err(CommandError::new(
                    "provider_queue_timeout",
                    "排队等模型服务许可超时，本次运行未发起",
                ));
            }
        },
        None => None,
    };
    // 无人值守运行在 provider 许可等待期间任务可能被移除 / 暂停 / 换配置（lead 2026-12-23 裁决）：
    // 起跑前重读配置核对整份有效配置，过期上下文（任务已删 / 已暂停 / prompt / model / delivery /
    // session / at / 目标 vault 任一变化）不得起跑。`original_task` 只在无人值守槽位 `Some`。
    if let Some(original) = &original_task {
        ensure_task_current(&task, original, &scope.root, &scope.vault_id)?;
    }
    // 原子分界（change add-cron-cross-vault-run-dec21 返修）：取得许可并重核之后、任何会话副作用
    // 之前，`Waiting → Starting` 单次 CAS。取消赢则绝不启动；启动赢则登记保留到终态 / 起跑失败。
    if let Some(gate) = &gate {
        if !gate.try_start() {
            return Err(CommandError::new(
                "task_changed",
                "排队期间任务已取消，本次运行未发起",
            ));
        }
    }
    // 会话形态（design §6.3）：`new` 新建；`dedicated` 用状态里的 session_id 续写（缺少即新建）。
    // 续写失败（源文件缺失 / 损坏）回落新建——任务不因历史留存缺失而停摆。
    match (shape, session_id.as_deref()) {
        (config::SessionShape::Dedicated, Some(id)) => {
            if let Err(error) = run_runtime.resume_session(&scope, &config, id) {
                if error.code == "harness_busy" {
                    return Err(error);
                }
                crate::logging::config_warning(
                    "cron",
                    &format!(
                        "专用会话 {id} 无法恢复（{}），本次改为新建会话",
                        error.message
                    ),
                );
                run_runtime.new_session(&scope)?;
            }
        }
        _ => run_runtime.new_session(&scope)?,
    }
    if let Some(permit) = permit {
        run_runtime.set_initial_permit(permit);
    }
    let log_task = task.clone();
    // 落地位置回报端口（change add-cron-run-landing-dec22）：每一次 cron 运行都注入一个接收端
    // （含无人值守），端口持有任务 / 运行身份与共享落地表，工具线程写、守护线程终态取走。
    let landing = std::sync::Arc::new(crate::LandingToolPort::new(
        task.clone(),
        run_id.clone(),
        app.state::<crate::CronRuntime>().landings(),
    ));
    let completion_runtime = run_runtime.clone();
    let scope_for_turn = scope.clone();
    let app_for_turn = app.clone();
    // 本次运行的用量累加器（change add-cron-hourly-schedule-dec21）：每轮往返与压缩调用的用量
    // 累加在这里，终态时交给守护线程写进运行记录。`new` 会话即会话总量；`dedicated` 会话跨次
    // 累计，这里累加的是**本次运行**的增量，天然不重复计数。
    let usage_sink = std::sync::Arc::new(std::sync::Mutex::new(crate::cron::RunUsage::default()));
    let usage_for_completion = usage_sink.clone();
    let completion: Box<dyn FnOnce() + Send> = Box::new(move || {
        let terminal = completion_runtime.take_terminal().unwrap_or(TurnTerminal {
            ok: false,
            error: Some("no_terminal".to_string()),
        });
        let session_id = completion_runtime.current_session_id(&scope_for_turn);
        if let Ok(usage) = usage_for_completion.lock() {
            if usage.total() > 0 {
                app_for_turn
                    .state::<crate::CronRuntime>()
                    .record_usage(&run_id, *usage);
            }
        }
        match receipt {
            CronReceipt::Direct => crate::cron_run_result(
                &app_for_turn,
                &run_id,
                terminal.ok,
                session_id,
                terminal.error,
            ),
            CronReceipt::Event => {
                let payload = serde_json::json!({
                    "run_id": run_id,
                    "task": task,
                    "ok": terminal.ok,
                    "session_id": session_id,
                    "error": terminal.error,
                });
                use tauri::Emitter;
                if let Err(error) = app_for_turn.emit(crate::CRON_RUN_FINISHED_EVENT, payload) {
                    crate::logging::config_warning(
                        "cron",
                        &format!("运行终态事件投递失败，回执可能丢失：{error}"),
                    );
                }
            }
        }
    });
    let parts = vec![attachments::DeliveryPart {
        kind: "text".to_string(),
        text: Some(prompt),
        name: None,
        label: None,
    }];
    start_turn(
        app.clone(),
        run_runtime,
        scope,
        config,
        parts,
        None,
        Vec::new(),
        // 契约的工具白名单原样交给运行层：`SessionContext` 只暴露其中声明的工具。
        // 定时 / 点击两个槽位共用这一条链路（点击槽也用契约值，不回落交互全量）。
        Some(spec.tool_policy),
        Some(landing),
        Some(usage_sink),
        Some(completion),
        // cron 运行（含交互槽）：失败按运行契约回执，不产生可重试状态（design §8）。
        turn::TurnOrigin::Cron,
    )?;
    // 交接被接受（acquire 成功、线程已起）才记「运行已开始」——失败路径由前端回执落终态。
    crate::logging::cron_run_started(&log_task, &trigger, shape.as_str(), model.as_deref());
    Ok(())
}

/// 无人值守 cron 运行的**后端起跑入口**（change add-cron-cross-vault-run-dec21 tasks 2.1）：
/// 进程内调用（不是 tauri command），按目标 vault 装配、不读 `VaultState`、不经前端。
///
/// 与 `harness_cron_run` 共用 [`launch_cron_run`] 这一条运行实现（`Runtime::isolated()` +
/// `start_turn`），差别只有槽位（无人值守）、终态回执（直接投守护线程）与 provider 许可准入
/// （[`crate::cron::UNATTENDED_PROVIDER_WAIT`]）。MUST NOT 另写一套发送 / 装配逻辑。
#[allow(clippy::too_many_arguments)]
pub(crate) fn start_unattended_run(
    app: &tauri::AppHandle,
    spec: run::RunSpec,
    trigger: &str,
    target_root: &std::path::Path,
    vault_id: &str,
    prompt: String,
    session: &str,
    session_id: Option<String>,
    model: Option<String>,
    task: config::CronTask,
    gate: &std::sync::Arc<crate::cron::AdmissionGate>,
) -> Result<(), CommandError> {
    // 入口只接受无人值守契约：会话目标与批准策略必须自洽（cron 入口不接受子运行目标）。
    if !matches!(spec.session_target, run::SessionTarget::Unattended { .. }) {
        return Err(CommandError::new(
            "run_spec_invalid",
            "无人值守运行只接受无人值守会话目标",
        ));
    }
    if spec.approval_policy != run::ApprovalPolicy::RejectUnavailable {
        return Err(CommandError::new(
            "run_spec_invalid",
            "会话目标与批准策略不一致",
        ));
    }
    let shape = config::SessionShape::parse(session).ok_or_else(|| {
        CommandError::new(
            "harness_session_invalid",
            format!("未知的会话形态：{session}"),
        )
    })?;
    let scope = vault_scope_for_target(target_root, vault_id);
    launch_cron_run(
        app,
        Runtime::isolated(),
        scope,
        CronLaunch {
            spec,
            trigger: trigger.to_string(),
            prompt,
            shape,
            session_id,
            model,
            task: Some(task),
            gate: Some(std::sync::Arc::clone(gate)),
        },
        CronReceipt::Direct,
        Some(crate::cron::UNATTENDED_PROVIDER_WAIT),
    )
}

#[tauri::command(rename_all = "snake_case")]
pub fn harness_cron_run(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    app: tauri::AppHandle,
    payload: CronRunRequest,
) -> Result<(), CommandError> {
    let CronRunRequest {
        spec,
        trigger,
        target_vault,
        prompt,
        session,
        session_id,
        model,
    } = payload;
    // 运行契约的入口校验（契约的消费者就在这一层）：会话目标决定槽位与批准策略，两者必须
    // 自洽；cron 入口不接受子运行目标、后台委派或非 cron 触发来源。
    let (run_runtime, slot_approval) = match &spec.session_target {
        run::SessionTarget::Interactive => {
            (runtime.inner().clone(), run::ApprovalPolicy::Interactive)
        }
        run::SessionTarget::Unattended { .. } => {
            (Runtime::isolated(), run::ApprovalPolicy::RejectUnavailable)
        }
        run::SessionTarget::Child { .. } => {
            return Err(CommandError::new(
                "run_spec_invalid",
                "cron 运行不接受子运行会话目标",
            ));
        }
    };
    if spec.approval_policy != slot_approval {
        return Err(CommandError::new(
            "run_spec_invalid",
            "会话目标与批准策略不一致",
        ));
    }
    validate_cron_spec(&spec)?;
    let scope = vault_scope(&vault)?;
    // 目标 vault 必须已是当前 vault：点击 / 立即运行由前端先走既有 vault 打开链路（design §6.5）。
    // 两侧都做 canonicalize——配置里的绝对路径可能是 `/tmp/...` 而 vault 根是 `/private/tmp/...`
    // （macOS 软链），逐字比较会假判不同。无人值守运行不经这里（见 `start_unattended_run`）。
    let canonical =
        |path: &std::path::Path| std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let target = canonical(std::path::Path::new(&target_vault));
    if target != canonical(&scope.root) {
        return Err(CommandError::new(
            "vault_not_open",
            "目标任务属于另一个 vault；无人值守运行不会切换当前 vault",
        ));
    }
    let shape = config::SessionShape::parse(&session).ok_or_else(|| {
        CommandError::new(
            "harness_session_invalid",
            format!("未知的会话形态：{session}"),
        )
    })?;
    launch_cron_run(
        &app,
        run_runtime,
        scope,
        CronLaunch {
            spec,
            trigger,
            prompt,
            shape,
            session_id,
            model,
            task: None,
            gate: None,
        },
        CronReceipt::Event,
        None,
    )
}

/// 任务 `model` 覆盖的解析（change add-cron-runtime-daemon §3.7；change
/// add-model-automation-settings-oct24 §4.3 改为按 active **条目**）：按运行时
/// `[harness].providers.<active>.models` 的声明解析；已声明 ⇒ 本次会话用该模型；
/// 未声明 ⇒ 回落该 provider 的生效模型 + 一条 warning，任务不丢。
///
/// mock 是 fixture 驱动档、没有模型维度：覆盖被忽略且不告警（不伪造一个不存在的模型 id）。
/// 没有 active provider 时覆盖无处可写：同样忽略（发送期会给 `harness_provider_missing`）。
pub fn with_model_override(
    config: &HarnessConfig,
    model: Option<&str>,
) -> (HarnessConfig, Option<String>) {
    let Some(model) = model.map(str::trim).filter(|model| !model.is_empty()) else {
        return (config.clone(), None);
    };
    let Some(entry) = config.provider_entry(&config.provider) else {
        return (config.clone(), None);
    };
    if entry.preset == config::ProviderPreset::Mock {
        return (config.clone(), None);
    }
    if !entry.models.iter().any(|spec| spec.id == model) {
        let fallback = llm::active_model(config).to_string();
        return (
            config.clone(),
            Some(format!(
                "任务声明的模型 {model} 未在 [harness].providers.{}.models 中声明，本次回落 {fallback}",
                config.provider,
            )),
        );
    }
    let mut resolved = config.clone();
    if let Some(entry) = resolved.providers.get_mut(&resolved.provider) {
        entry.model = model.to_string();
    }
    (resolved, None)
}

/// 落盘一张 composer 粘贴的剪贴板图片（change harness-composer-image-paste design §5）：
/// harness 侧内容寻址存储 `attachments/<vault 稳定 id>/`（MUST NOT 触碰 vault），
/// 返回 `{name, width, height}`——前端据此插图片卡片。链路复用 vault 附件的
/// fs_io 原语（转码 / 寻址 / 原子写 / 50MB 上限判据），落点解析失败（无有效 vault）即
/// 拒绝落盘 + 人话错误，不留半截。
///
/// **线程语义**：`async fn` + `spawn_blocking`。base64 解码、PNG / SVG 转码与原子写是
/// CPU / IO 重活，放到 blocking pool 才不会占住 IPC dispatcher（轻量命令在转码期间照常
/// 回包；判据见 `ipc_responsiveness_tests`）。`State` 是借用 guard，不能进 `'static` 闭包：
/// 入口一次取齐 owned `vault_id`，闭包只碰它——**写操作按发起时的 vault 完成**，调度期间
/// 切 vault 不改写落点，也 MUST NOT 在闭包里重新读「当前 vault」。
#[tauri::command(rename_all = "snake_case")]
pub async fn harness_write_image(
    vault: tauri::State<'_, crate::commands::VaultState>,
    data_base64: String,
    source_mime: String,
) -> Result<attachments::HarnessWrittenImage, CommandError> {
    let vault_id = vault_scope(&vault)?.vault_id;
    tauri::async_runtime::spawn_blocking(move || {
        attachments::write_image(&vault_id, &data_base64, &source_mime)
    })
    .await
    .map_err(|error| {
        // 只有闭包 panic / 运行时 join 失败到这里；panic 点在原子写的 rename 前后都可能，
        // 不能报成普通失败（UI 侧读 `attachment_write_unknown` = 结果未知）。
        CommandError::new(
            "attachment_write_unknown",
            format!("保存图片结果未知：{error}"),
        )
        .param("reason", error.to_string())
    })?
}

/// 读回一张 harness 图片附件的 base64（缩略图渲染用；design §5.4）：落点 =
/// `attachments/<当前 vault 稳定 id>/`，限 `pasted-<hash16>.<ext>` 形态、限尺寸、
/// 路径逃逸防护——引用名只在本 vault 目录内唯一，MUST NOT 跨 vault 查找。
///
/// **线程语义**：同 [`harness_write_image`]——`async fn` + `spawn_blocking`，读盘与逐字节
/// base64 编码都在 blocking pool 上；入口取 owned `vault_id`，闭包不碰 `State`。
#[tauri::command(rename_all = "snake_case")]
pub async fn harness_read_image(
    vault: tauri::State<'_, crate::commands::VaultState>,
    name: String,
) -> Result<String, CommandError> {
    let vault_id = vault_scope(&vault)?.vault_id;
    let failed_name = name.clone();
    tauri::async_runtime::spawn_blocking(move || attachments::read_image(&vault_id, &name))
        .await
        .map_err(|error| {
            CommandError::new(
                "harness_image_read_failed",
                format!("无法读取图片附件：{error}"),
            )
            .param("name", failed_name)
            .param("reason", error.to_string())
        })?
}

/// 批准 / 拒绝一个挂起的批准请求。`reason` 为拒绝原因（可选），随工具结果回送模型。
///
/// 人对越界动作的批准**只对那一次调用有效**（ADR 0011 第 5 节）：没有「本会话不再问」，也没有「以后都允许」——
/// 前端旧版随请求带来的 `remember` / `persist_rule` 参数不再被读取（tauri 会忽略多余的入参）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_approve(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    request_id: String,
    approved: bool,
    reason: Option<String>,
    session_token: Option<u64>,
) -> Result<(), CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    runtime.with_session(&scope, |s| {
        s.resolve_approval(&request_id, approved, reason)
    })?
}

/// 停止当前在途轮次（M348，发送钮停止态点击；design §5：中断 = 「不再继续」，非回滚）。
/// 立即返回：中断收口由工具循环线程在停止检查点完成（已产出内容标注「已停止」、
/// 待决批准项收回、JSONL 记 turn_aborted、发 `aborted` 事件回 idle）。
/// 无在途轮次返回 `harness_not_running`（竞态：轮次刚好结束——终态事件随后就到）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_abort(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    session_token: Option<u64>,
) -> Result<(), CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    runtime.request_abort(&scope)
}

/// 「新会话」：清空当前 vault 会话的消息历史并重新装配系统上下文（JSONL 留存不受影响）。
/// 不变量（M350）：任意会话状态下调用均成功，结果恒为新空会话——无会话是平凡成功态，
/// 只有 busy 返回 `harness_busy`。实现体在 [`Runtime::new_session`]（命令层只解析 scope）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_new_session(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
) -> Result<(), CommandError> {
    let scope = vault_scope(&vault)?;
    runtime.new_session(&scope)
}

/// 当前 vault 会话快照 JSON（供 webview 重载后面板恢复渲染）。
/// 键集合是 m303 消费形状的超集：`vault`（会话标识 = vault 根路径，M312）/ `messages[]` /
/// `usage` / `pending_approvals`（列表，change add-harness-subagents §8.3 起替代单槽
/// `pending_approval`）/ `auto_wake`（链计数 / 上限 / 触顶原因）/ `subrun_usage`（按模型分桶）/
/// `live_subruns`（在跑 run 的进度快照，M822）/ `subrun_runs`（已收尾 run 的逐 run 汇总，M822）/
/// `warn_ctx_pct` / `thinking`（M362：`{level, supported}`）/
/// `title`（change add-session-auto-naming：有效标题，无标题时缺键——前端回落首条用户消息口径）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_state(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    session_token: Option<u64>,
) -> Result<String, CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let config = config::load()?.config.harness;
    let snapshot = runtime.snapshot(&scope, &config);
    serde_json::to_string(&snapshot).map_err(|e| {
        CommandError::new("harness_state_failed", format!("无法序列化会话快照：{e}"))
            .param("reason", e.to_string())
    })
}

/// 面板停止单个子运行（design §12.4 / tasks §10.2 的「停止」按钮）：只停该 run，其它 run
/// 不受影响；它的待批项收回、收敛为 `aborted`、不触发唤醒。实现体唯一在
/// [`subagents::SubagentHub::stop_run`]，本命令只做 scope 解析与「找不到该 run」的宽容化——
/// 与收敛事件赛跑是常态（run 刚好收尾），不当作错误。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_subagent_stop(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    run_id: String,
    session_token: Option<u64>,
) -> Result<bool, CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let hub = runtime
        .with_session(&scope, |s| s.subagent_hub())
        .ok()
        .flatten();
    Ok(hub.is_some_and(|hub| hub.stop_run(&run_id)))
}

/// 任务区触顶提示行的「继续」（design §12.6.3 / tasks §10.8）：等价一次用户发言——链清零、
/// `blocked` 清空、`pending` 非空时立即按待处理通知起一个回合。实现体唯一在
/// [`subagents::SubagentHub::continue_wake`]。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_subagent_continue(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    session_token: Option<u64>,
) -> Result<(), CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let hub = runtime
        .with_session(&scope, |s| s.subagent_hub())
        .ok()
        .flatten();
    if let Some(hub) = hub {
        hub.continue_wake();
    }
    Ok(())
}

/// 设置当前会话的思考程度档位（M362，change add-harness-thinking-display-and-effort）。
/// 取值为闭集合 `low` / `high` / `max`（[`thinking::ThinkingEffort`]）；**会话内生效、不写回
/// 配置**：影响其后发出的消息，新建会话（`harness_new_session`）回到默认 High。
/// 无会话时即时建立会话再落档位（面板一打开就可能点思考 chip，见 [`Runtime::set_thinking_effort`]）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_set_thinking_effort(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    effort: thinking::ThinkingEffort,
    session_token: Option<u64>,
) -> Result<(), CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let config = config::load()?.config.harness;
    runtime.set_thinking_effort(&scope, &config, effort)
}

/// 全局并发闸读数（会话列表脚注「同时运行 N / 上限 · 排队 K」；列表每次打开现拉一次）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_turn_gate() -> scheduler::TurnGateStats {
    scheduler::TurnGate::global().stats()
}

/// 从留存文件恢复会话（change reshape-harness-session-recording 的恢复入口）：
/// `session_id` 是 `sessions/<vault 稳定 id>/<id>.jsonl` 的文件名（形态校验防目录穿越）。读源文件
/// 最后一条会话轮次 `llm_request` 的完整请求体，system + messages 原样灌进新会话并
/// 续写**新**留存文件（opened_from=restore、restored_from=源会话 id——恢复的地基：文件边界 + 会话身份 + 谱系链）。
/// 返回 `SessionResumeInfo`（ts-rs 导出）：新会话标识 + 灌回条数 + **面板重建消息**
/// （M398）——前端据此一次重放历史 transcript，不必再拉 `harness_state`。busy 态返回
/// `harness_busy`；源文件不属于当前 vault 返回 `harness_session_vault_mismatch`。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_resume_session(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    session_id: String,
) -> Result<session::SessionResumeInfo, CommandError> {
    let scope = vault_scope(&vault)?;
    let config = config::load()?.config.harness;
    runtime.resume_session(&scope, &config, &session_id)
}

/// 列举当前 vault 的历史会话（change reshape-harness-session-recording 任务 2.1；面板
/// 会话选择器的数据源）：返回 `SessionSummary` 数组，按 session id 时间序倒序。过滤与
/// 恢复命令同一 vault 归属口径；会话名素材是首条用户消息原文（截断约 20 字归前端）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_list_sessions(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
) -> Result<Vec<session::SessionSummary>, CommandError> {
    let scope = vault_scope(&vault)?;
    let mut rows = list_sessions(&scope)?;
    decorate_with_residents(&mut rows, runtime.residents(&scope));
    Ok(rows)
}

/// 把驻留会话标注到清单行上（change harness-multisession-dec16 design D5）：已发布文件的行带
/// 令牌；文件未发布的在途 / 排队会话补一行 `live-<令牌>`（排在最前——它此刻正在活动）。
/// 排序口径不变：仍由后端列举产生，前端不重排。
pub(crate) fn decorate_with_residents(
    rows: &mut Vec<session::SessionSummary>,
    residents: Vec<Resident>,
) {
    let mut unpublished = Vec::new();
    for resident in residents {
        match &resident.file_id {
            Some(file_id) => {
                if let Some(row) = rows.iter_mut().find(|r| &r.session_id == file_id) {
                    row.session_token = Some(resident.token);
                    row.busy = Some(resident.busy);
                    row.waiting = Some(resident.waiting as u64);
                }
            }
            None if resident.busy => unpublished.push(session::SessionSummary {
                session_id: format!("live-{}", resident.token),
                first_user_text: resident.first_user_text,
                ts: None,
                title: resident.title,
                last_activity_ts: Some(jsonl::unix_secs_now()),
                session_token: Some(resident.token),
                busy: Some(true),
                waiting: Some(resident.waiting as u64),
            }),
            None => {}
        }
    }
    if !unpublished.is_empty() {
        unpublished.append(rows);
        *rows = unpublished;
    }
}

/// 删除一份历史会话留存（M406；面板会话选择器的行内删除入口）：`session_id` 是
/// `sessions/<vault 稳定 id>/<id>.jsonl` 的文件名（形态校验防目录穿越）。活跃会话的当前留存拒删
/// （`harness_session_active`）；vault 归属不符拒删（`harness_session_vault_mismatch`，
/// 与列举 / 恢复同一口径）；文件已不存在按幂等成功处理。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_delete_session(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    session_id: String,
) -> Result<(), CommandError> {
    let scope = vault_scope(&vault)?;
    runtime.delete_session(&scope, &session_id)
}

/// 撤回最近一条用户消息（change add-harness-message-withdraw-nov26）：创建并立即发布从撤回点
/// 开始的新逻辑会话 B，成功后删除原会话 A 的 JSONL。
///
/// `confirm` 是两段式确认的第二段：`false` 时若本轮执行过工具，**什么都不做**、只回执工具名；
/// 前端出二次确认后再以 `true` 调一次（届时 busy / 来源 / 目标项 / 派生会话全部复跑）。
#[tauri::command(rename_all = "snake_case")]
pub fn harness_withdraw(
    vault: tauri::State<'_, crate::commands::VaultState>,
    runtime: tauri::State<'_, Runtime>,
    confirm: bool,
    session_token: Option<u64>,
) -> Result<session::WithdrawOutcome, CommandError> {
    let scope = vault_scope_for(&vault, session_token)?;
    let config = config::load()?.config.harness;
    runtime.inner().withdraw_last_turn(&scope, &config, confirm)
}

#[cfg(test)]
mod lazy_restore_tests;
#[cfg(test)]
mod multisession_tests;
#[cfg(all(test, target_os = "macos"))]
mod sandbox_escape_tests;
#[cfg(test)]
mod steer_tests;
#[cfg(test)]
mod withdraw_tests;
#[cfg(test)]
mod tests {
    use super::*;

    fn policy_vault(tag: &str, policy_text: Option<&str>) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "lumir-harness-policy-{tag}-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        std::fs::create_dir_all(dir.join("finance")).unwrap();
        std::fs::write(dir.join("finance/q3.md"), "x").unwrap();
        std::fs::write(dir.join("open.md"), "x").unwrap();
        if let Some(text) = policy_text {
            std::fs::create_dir_all(dir.join(".lumir")).unwrap();
            std::fs::write(dir.join(".lumir/permissions.json"), text).unwrap();
        }
        dir
    }

    /// 策略文件非法 ⇒ 不发起新回合（start_turn / steer 收口共用这一判据）：错误码 `policy_invalid`，
    /// 带文件路径与第一处错误两个参数；改正后下一次即恢复（change add-vault-permission-policy-dec12 task 1.3）。
    #[test]
    fn ensure_policy_valid_blocks_new_turns_until_the_file_is_fixed() {
        let vault = policy_vault("valid", Some(r#"{"deyn": []}"#));
        let error = ensure_policy_valid(&vault).expect_err("未知键必须 fail-closed");
        assert_eq!(error.code, "policy_invalid");
        assert!(
            error.message.contains(".lumir/permissions.json"),
            "{}",
            error.message
        );
        assert!(error.message.contains("未知字段 deyn"), "{}", error.message);
        assert_eq!(
            error.params.get("file").map(String::as_str),
            Some(".lumir/permissions.json")
        );
        assert!(error
            .params
            .get("reason")
            .unwrap()
            .contains("未知字段 deyn"));
        // 其余非法形态同样挡住。
        for text in [
            "{oops",
            "[]",
            r#"{"deny": "x"}"#,
            r#"{"deny": ["/abs"]}"#,
            r#"{"deny": [""]}"#,
        ] {
            std::fs::write(vault.join(".lumir/permissions.json"), text).unwrap();
            assert!(ensure_policy_valid(&vault).is_err(), "{text}");
        }
        // 修好 / 删掉都恢复。
        std::fs::write(
            vault.join(".lumir/permissions.json"),
            r#"{"deny": ["finance/"]}"#,
        )
        .unwrap();
        assert!(ensure_policy_valid(&vault).is_ok());
        std::fs::remove_file(vault.join(".lumir/permissions.json")).unwrap();
        assert!(ensure_policy_valid(&vault).is_ok());
        std::fs::remove_dir_all(&vault).ok();
    }

    /// 编辑器上下文：当前文件命中 deny 时整段不注入（路径与视口行范围都不进消息）；
    /// 未命中或无策略文件时照旧（change add-vault-permission-policy-dec12 task 2.8）。
    #[test]
    fn send_preflight_drops_the_editor_context_of_a_denied_file() {
        let _xdg = crate::test_support::xdg_test_lock();
        let vault = policy_vault("context", Some(r#"{"deny": ["finance/"]}"#));
        _xdg.set_config_home(vault.join("xdg"));
        let config = config::test_mock(Some("/tmp/fixture.json"));
        let parts = r#"[{"kind":"text","text":"问一句"}]"#;
        let denied = serde_json::json!({
            "path": "finance/q3.md",
            "viewport_range": {"from_line": 3, "to_line": 7}
        })
        .to_string();
        let payload = send_preflight(parts, &denied, "[]", &config, &vault).expect("预检");
        assert_eq!(payload.context_section, None, "命中 deny：整段不注入");
        // 大小写变体同样按真身 / 折叠判。
        let variant = serde_json::json!({"path": "Finance/Q3.md"}).to_string();
        let payload = send_preflight(parts, &variant, "[]", &config, &vault).expect("预检");
        assert_eq!(payload.context_section, None);
        // 对照：未命中的文件照常注入路径与视口行范围。
        let open = serde_json::json!({
            "path": "open.md",
            "viewport_range": {"from_line": 3, "to_line": 7}
        })
        .to_string();
        let payload = send_preflight(parts, &open, "[]", &config, &vault).expect("预检");
        let section = payload.context_section.expect("未命中必须注入");
        assert!(
            section.contains("open.md") && section.contains("3-7"),
            "{section}"
        );
        std::fs::remove_dir_all(&vault).ok();
    }

    /// M398：恢复重建的面板消息映射——wire 项按序映射成面板视角（user / assistant /
    /// tool），reasoning 明文挂其后的 assistant；空正文轮与工具结果项不落消息；不带时间
    /// 归属表（`&[]`）时重建消息的 ts 恒为 0（= 无读数，前端不显示时间、不伪造）；
    /// 戳的归属本身见 `restored_panel_messages_carries_envelope_ts_per_item`（M460）。
    #[test]
    fn restored_panel_messages_maps_wire_items_in_order() {
        let restored = vec![
            session::user_item("zqxalpha"),
            // deepseek 形态的 reasoning 回放项：明文在 content parts 里。
            serde_json::json!({
                "type": "reasoning",
                "content": [{"type": "reasoning_text", "text": "先想清楚"}],
            }),
            session::assistant_item("先答一句。", None)[0].clone(),
            session::function_call_item("c1", "vault_read", r#"{"path":"a.md"}"#),
            session::function_call_output_item("c1", r#"{"ok":true}"#),
            // 工具轮的 reasoning（本轮无正文 assistant 承载）：面板无宿主，丢弃。
            serde_json::json!({
                "type": "reasoning",
                "content": [{"type": "reasoning_text", "text": "被丢的思考"}],
            }),
            session::function_call_item("c2", "vault_bogus", "{}"),
            session::assistant_item("收尾。", None)[0].clone(),
        ];
        let messages = restored_panel_messages(&restored, &[], &[]);
        let roles: Vec<&str> = messages.iter().map(|m| m.role.as_str()).collect();
        assert_eq!(
            roles,
            vec!["user", "assistant", "tool", "tool", "assistant"]
        );

        assert_eq!(messages[0].text.as_deref(), Some("zqxalpha"));
        assert_eq!(messages[1].text.as_deref(), Some("先答一句。"));
        assert_eq!(messages[1].reasoning.as_deref(), Some("先想清楚"));
        assert_eq!(messages[1].ts, 0, "重建消息无 wire 时间戳：不伪造");
        assert_eq!(messages[2].name.as_deref(), Some("vault_read"));
        assert_eq!(messages[2].summary.as_deref(), Some(r#"{"path":"a.md"}"#));
        // M406 细分终态回填：配对输出 {"ok":true} → done + 输出 JSON 原文进 text。
        assert_eq!(messages[2].status.as_deref(), Some("done"));
        assert_eq!(messages[2].text.as_deref(), Some(r#"{"ok":true}"#));
        assert_eq!(messages[3].name.as_deref(), Some("vault_bogus"));
        // 悬空调用（无配对输出项）：status / text 缺席——不推断、不伪造。
        assert_eq!(messages[3].status, None);
        assert_eq!(messages[3].text, None);
        // 工具轮挂带的 reasoning 不串到别处，收尾 assistant 无 reasoning。
        assert_eq!(messages[4].text.as_deref(), Some("收尾。"));
        assert_eq!(messages[4].reasoning, None);
    }

    /// M460（缺陷二的数据源）：恢复重建的面板消息带**留存信封 ts**，逐项按
    /// [`restored_messages_ts`] 的归属取自己那一项的值；归属不到（旧文件缺 ts）的项记 0 =
    /// 无读数，前端不显示时间（与带 ts 的项并存时逐项独立，不整批伪造）。
    #[test]
    fn restored_panel_messages_carries_envelope_ts_per_item() {
        let restored = vec![
            session::user_item("问"),
            session::assistant_item("答。", None)[0].clone(),
            session::function_call_item("c1", "vault_read", r#"{"path":"a.md"}"#),
            session::function_call_output_item("c1", r#"{"ok":true}"#),
        ];
        // ts 表与 wire 项逐位对齐（工具输出项不落面板消息，表照旧给全）。
        let ts = [Some(100), Some(105), Some(105), Some(105)];
        let messages = restored_panel_messages(&restored, &ts, &[]);
        assert_eq!(
            messages.iter().map(|m| m.ts).collect::<Vec<u64>>(),
            vec![100, 105, 105]
        );
        let messages = restored_panel_messages(&restored, &[Some(100), None, None, None], &[]);
        assert_eq!(
            messages.iter().map(|m| m.ts).collect::<Vec<u64>>(),
            vec![100, 0, 0]
        );
    }

    /// 显式 Skill 痕迹（change add-explicit-skill-trace-nov26）：恢复路径从用户消息项的本地字段
    /// `lumir_skill_trace` 重建同一批工具行，位置紧跟该用户消息；成功行进正文 part 但**不**把
    /// 正文带进面板消息；缺字段的旧留存保持原样（不伪造痕迹行）。
    #[test]
    fn restored_panel_messages_rebuilds_explicit_skill_trace_rows() {
        let mut user = session::user_item("question");
        user["content"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({
                "type": "input_text",
                "text": "[已加载 Skill：demo]\nUNIQUE-SKILL-BODY",
                "lumir_skill": "demo"
            }));
        user["lumir_skill_trace"] = serde_json::json!([
            {"name": "demo", "status": "done", "ts": 101},
            {"name": "ghost", "status": "error", "code": "skill_not_found",
             "message": "技能 ghost 不存在", "ts": 101}
        ]);
        let restored = vec![user, session::assistant_item("答。", None)[0].clone()];
        let messages = restored_panel_messages(&restored, &[Some(100), Some(105)], &[]);
        let roles: Vec<&str> = messages.iter().map(|m| m.role.as_str()).collect();
        assert_eq!(roles, vec!["user", "tool", "tool", "assistant"]);
        assert_eq!(messages[0].text.as_deref(), Some("question"));
        assert_eq!(messages[1].name.as_deref(), Some("explicit_skill"));
        assert_eq!(messages[1].status.as_deref(), Some("done"));
        assert_eq!(messages[1].ts, 101, "痕迹行取痕迹项自带的入队时刻");
        let args =
            serde_json::from_str::<serde_json::Value>(messages[1].summary.as_deref().unwrap())
                .unwrap();
        assert_eq!(args["name"], "demo");
        assert_eq!(messages[2].name.as_deref(), Some("explicit_skill"));
        assert_eq!(messages[2].status.as_deref(), Some("error"));
        assert_eq!(messages[2].ts, 101);
        let text = messages[2].text.as_deref().unwrap();
        assert!(text.contains("skill_not_found"), "{text}");
        assert!(text.contains("技能 ghost 不存在"), "{text}");
        assert!(
            !serde_json::to_string(&messages)
                .unwrap()
                .contains("UNIQUE-SKILL-BODY"),
            "恢复面板不得出现 Skill 正文"
        );

        // 旧留存（无该字段）：不产生痕迹行——不伪造。
        let plain = vec![session::user_item("旧问题")];
        let messages = restored_panel_messages(&plain, &[], &[]);
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].role, "user");
    }

    /// change rank-harness-sessions-by-last-activity-nov23 §3.2：链遍历的防环、自指与深度上限。
    #[test]
    fn chained_activity_ts_guards_cycles_self_refs_and_depth() {
        let node = |parent: Option<&str>, own: Option<u64>, created: Option<u64>| ListedNode {
            parent: parent.map(str::to_string),
            own_activity: own,
            created,
        };
        // 纯环 A↔B：取环上最大活动，遍历终止。
        let mut nodes = HashMap::new();
        nodes.insert("a".to_string(), node(Some("b"), Some(10), Some(100)));
        nodes.insert("b".to_string(), node(Some("a"), Some(20), Some(50)));
        assert_eq!(chained_activity_ts(&nodes, "a"), Some(20));
        assert_eq!(chained_activity_ts(&nodes, "missing"), None);
        // 自指：只算自己（不再沿自身兜一圈）。
        let mut self_ref = HashMap::new();
        self_ref.insert("a".to_string(), node(Some("a"), None, Some(100)));
        assert_eq!(chained_activity_ts(&self_ref, "a"), Some(100));
        // 深度上限 256：300 环长链从末端起步，只走前 256 环——最早创建 = 44（299-255），
        // 链根 n0 的 0 取不到。这是兜底上限的存在性判据（线性链通常 1–3 环，不触顶）。
        let mut deep = HashMap::new();
        for i in 0..300u64 {
            let parent = if i == 0 {
                None
            } else {
                Some(format!("n{}", i - 1))
            };
            deep.insert(
                format!("n{i}"),
                ListedNode {
                    parent,
                    own_activity: None,
                    created: Some(i),
                },
            );
        }
        assert_eq!(chained_activity_ts(&deep, "n299"), Some(44));
    }

    /// 会话轮次的 `llm_request`（时间读数归属走查的素材）。
    fn conversation_request(messages: Vec<serde_json::Value>) -> serde_json::Value {
        serde_json::json!({"kind": "llm_request", "request": {"system": "S", "messages": messages}})
    }

    /// M779（2026-10-28 裁决 A）：存量会话的 `vault_root` 记着另一种拼写时，仍归属当前 vault。
    ///
    /// 现场：打开入口把根统一成规范化路径之后，升级前写下的 `/tmp/...` 会与现在的
    /// `/private/tmp/...` 逐字不等。逐字判据会把用户已有的会话判成「属于另一个 vault」——
    /// 列举里消失、恢复被拒。判据因此比目录身份；不同目录、目录已删、缺字段一律不认。
    #[test]
    fn session_belongs_to_scope_compares_directory_identity() {
        let root = std::env::temp_dir().join(format!(
            "lumir-m779-attribution-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let link = root.join("vault-link");
        std::os::unix::fs::symlink(&vault, &link).unwrap();

        // 两侧都规范化的 scope（打开入口的产出）与记着原始拼写的旧文件。
        let canonical = vault.canonicalize().unwrap();
        let scope = VaultScope {
            root: canonical.clone(),
            policy: IgnorePolicy::load(
                &canonical,
                &[".gitignore".to_string()],
                &crate::config::VaultConfig::default().ignore,
            ),
            vault_id: "vault-attribution".to_string(),
            session: None,
        };
        let recorded = |value: serde_json::Value| serde_json::json!({ "vault_root": value });

        // ① 逐字相等（同一拼写）：通过。
        assert!(session_belongs_to_scope(
            &recorded(serde_json::json!(scope.key())),
            &scope
        ));
        // ② 另一条拼写（软链 / 未规范化的临时路径）：规范化后同一目录 ⇒ 通过。
        assert!(session_belongs_to_scope(
            &recorded(serde_json::json!(link.display().to_string())),
            &scope
        ));
        assert!(session_belongs_to_scope(
            &recorded(serde_json::json!(vault.display().to_string())),
            &scope
        ));
        // ③ 未规范化的 scope（单测 / 内部调用可能这样构造）与其中一种拼写的记录：也通过
        //    ——两侧都规范化，任何一侧是原始拼写都不影响判断。
        let raw_scope = VaultScope {
            root: vault.clone(),
            policy: scope.policy.clone(),
            vault_id: scope.vault_id.clone(),
            session: None,
        };
        assert!(session_belongs_to_scope(
            &recorded(serde_json::json!(link.display().to_string())),
            &raw_scope
        ));
        // ④ 另一个目录：不认。
        let other = root.join("other-vault");
        std::fs::create_dir_all(&other).unwrap();
        assert!(!session_belongs_to_scope(
            &recorded(serde_json::json!(other.display().to_string())),
            &scope
        ));
        // ⑤ 目录已删（规范化失败）：不认——没有身份可比时不放行。
        let gone = root.join("gone-vault");
        std::fs::create_dir_all(&gone).unwrap();
        std::fs::remove_dir_all(&gone).unwrap();
        assert!(!session_belongs_to_scope(
            &recorded(serde_json::json!(gone.display().to_string())),
            &scope
        ));
        // ⑥ 缺字段 / 非字符串：不认（旧坏文件不得冒充归属）。
        assert!(!session_belongs_to_scope(&serde_json::json!({}), &scope));
        assert!(!session_belongs_to_scope(
            &recorded(serde_json::json!(42)),
            &scope
        ));

        std::fs::remove_dir_all(&root).ok();
    }

    /// M662（change quote-pipeline-consistency-oct24）：会话名的回落口径，跨层同一份 fixture——
    /// 前端 `firstUserTextOf`（`tests/unit/session-name-fallback.test.ts`）与这里各读一遍同一组
    /// 素材与期望值。任一侧漂移，自己那条单测就红。
    ///
    /// 现场（Alex 2026-10-24 反馈 #2）：quote 会话的浮层行显示 `<quote file="…`——后端取的是
    /// wire 原文，卡片元素与 XML 实体原样进了回落名；前端活态路径取的是段落原文。两侧口径
    /// 一致后，标题事件到达时浮层行的「按上屏名改名」也才命中（旧名相等）。
    #[test]
    fn first_user_text_matches_shared_fixture() {
        let raw = include_str!("../../tests/unit/fixtures/session-name-fallback.json");
        let fixture: serde_json::Value = serde_json::from_str(raw).expect("fixture 是合法 JSON");
        let cases = fixture["cases"].as_array().expect("cases 是数组");
        assert!(!cases.is_empty(), "fixture 没有用例");
        for case in cases {
            let name = case["name"].as_str().unwrap_or("?");
            let expected = case["expected"].as_str().map(str::to_string);
            let content = match case.get("content") {
                Some(content) => content.clone(),
                None => {
                    // parts → wire content（现行留存形态：text part + image part）。
                    let parts = case["parts"].as_array().expect("parts 是数组");
                    serde_json::Value::Array(
                        parts
                            .iter()
                            .map(|part| {
                                if part["kind"] == "text" {
                                    serde_json::json!({"type": "input_text", "text": part["text"]})
                                } else {
                                    serde_json::json!({
                                        "type": "input_image",
                                        "image_url": format!(
                                            "lumir-attachment://{}",
                                            part["name"].as_str().unwrap_or("")
                                        ),
                                    })
                                }
                            })
                            .collect(),
                    )
                }
            };
            let message = serde_json::json!({"role": "user", "content": content});
            assert_eq!(first_paragraph_text(&message), expected, "case: {name}");
            // 文件级入口（first_user_text）与单消息口径一致。
            let file = jsonl::SessionFile {
                first_ts: None,
                session_open: serde_json::json!({}),
                records: vec![conversation_request(vec![message])],
                record_ts: vec![],
            };
            assert_eq!(first_user_text(&file), expected, "case: {name}");
        }
    }

    /// 卡片元素不完整（缺收尾）时按「不是元素」处理：宁可把角括号写进名字，也不整段丢失。
    #[test]
    fn first_paragraph_text_keeps_malformed_card_text() {
        let message = serde_json::json!({
            "role": "user",
            "content": "问 <quote file=\"x\">没有收尾",
        });
        assert_eq!(
            first_paragraph_text(&message).as_deref(),
            Some("问 <quote file=\"x\">没有收尾")
        );
    }

    /// 没有用户文本的消息（纯图片 / 只有卡片）：回落值为 None（调用方显示「新会话」，不伪造）。
    #[test]
    fn first_paragraph_text_none_without_user_text() {
        let image_only = serde_json::json!({
            "role": "user",
            "content": [{"type": "input_image", "image_url": "lumir-attachment://pasted-0123456789abcdef.webp"}],
        });
        assert_eq!(first_paragraph_text(&image_only), None);
        let card_only = serde_json::json!({
            "role": "user",
            "content": "<image ref=\"pasted-0123456789abcdef.webp\" type=\"image/webp\"/>",
        });
        assert_eq!(first_paragraph_text(&card_only), None);
    }

    /// M460：逐项 ts 的**归属走查**（沿记录序，不猜时间）——user 项归它所属 `llm_request`
    /// 的信封 ts；assistant / function_call / function_call_output 项归产出它的上一条
    /// `llm_response`；数组按轮累积追加，前缀延续项**沿用上次归属**（同一项不因再次出现而
    /// 改戳）；压缩调用（system 不同）不参与比对；缺记录 ts / 没有前序响应时记 `None`。
    #[test]
    fn restored_messages_ts_walks_the_record_sequence() {
        let q1 = session::user_item("q1");
        let a1 = session::assistant_item("a1", None)[0].clone();
        let q2 = session::user_item("q2");
        let a2 = session::assistant_item("a2", None)[0].clone();
        let q3 = session::user_item("q3");
        let records = vec![
            conversation_request(vec![q1.clone()]),
            serde_json::json!({"kind": "llm_response", "text": "a1"}),
            conversation_request(vec![q1.clone(), a1.clone(), q2.clone()]),
            serde_json::json!({"kind": "llm_response", "text": "a2"}),
            // 压缩调用：system 不同、messages 是压缩提示——不参与会话数组的前缀比对。
            serde_json::json!({
                "kind": "llm_request",
                "request": {"system": "压缩指令", "messages": [session::user_item("汇总")]},
            }),
            conversation_request(vec![
                q1.clone(),
                a1.clone(),
                q2.clone(),
                a2.clone(),
                q3.clone(),
            ]),
        ];
        let record_ts = [
            Some(100),
            Some(105),
            Some(200),
            Some(208),
            Some(250),
            Some(300),
        ];
        assert_eq!(
            restored_messages_ts(&records, &record_ts, 5, "S"),
            vec![Some(100), Some(105), Some(200), Some(208), Some(300)]
        );
        // 缺 ts 的记录：它那一项（及沿用它的项）记 None，其余按各自记录归位。
        let record_ts = [None, Some(105), None, Some(208), Some(250), Some(300)];
        assert_eq!(
            restored_messages_ts(&records, &record_ts, 5, "S"),
            vec![None, Some(105), None, Some(208), Some(300)]
        );
        // 首条请求之前没有响应可归：非 user 项的戳缺席（构造性边界，不猜）。
        let head = vec![conversation_request(vec![a1.clone()])];
        assert_eq!(
            restored_messages_ts(&head, &[Some(100)], 0, "S"),
            vec![None]
        );
    }

    /// M406：细分终态映射与 live 持久化同表——ok=false 按 code 分 denied / rejected /
    /// error；输出 JSON 原文随 text 带出（前端拒绝原因的取数点）；输出形状不符
    /// （缺 ok 位 / 非 JSON）时 status 缺席但原文仍带出（前端按摘要形状回落判定）。
    #[test]
    fn restored_panel_messages_backfills_tool_status() {
        let restored = vec![
            session::function_call_item("c1", "vault_patch", r#"{"path":"a.md"}"#),
            session::function_call_item("c2", "cli_run", r#"{"command":"rm"}"#),
            session::function_call_item("c3", "vault_read", r#"{"path":"b.md"}"#),
            session::function_call_item("c4", "vault_read", r#"{"path":"c.md"}"#),
            // 输出项成组压尾（M360 合同：全部调用在前、输出在后，同序配对）。
            session::function_call_output_item(
                "c1",
                r#"{"ok":false,"code":"approval_rejected","message":"别动这个文件"}"#,
            ),
            session::function_call_output_item(
                "c2",
                r#"{"ok":false,"code":"permission_denied","message":"权限规则拒绝"}"#,
            ),
            session::function_call_output_item("c3", "not-json"),
        ];
        let messages = restored_panel_messages(&restored, &[], &[]);
        assert_eq!(messages.len(), 4);
        assert_eq!(messages[0].status.as_deref(), Some("rejected"));
        assert_eq!(
            messages[0].text.as_deref(),
            Some(r#"{"ok":false,"code":"approval_rejected","message":"别动这个文件"}"#),
            "拒绝原因全文随输出 JSON 原文带出（summary 里那份被截断，不取）"
        );
        assert_eq!(messages[1].status.as_deref(), Some("denied"));
        // c3 的输出非 JSON：status 缺席（不推断），原文仍带出。
        assert_eq!(messages[2].status, None);
        assert_eq!(messages[2].text.as_deref(), Some("not-json"));
        // c4 无配对输出：status / text 双缺席。
        assert_eq!(messages[3].status, None);
        assert_eq!(messages[3].text, None);
    }

    /// reasoning 明文取不到（kimi 的 `encrypted_content` 形态）时不挂 reasoning——不伪造块。
    #[test]
    fn restored_panel_messages_drops_opaque_reasoning() {
        let restored = vec![
            serde_json::json!({"type": "reasoning", "encrypted_content": "opaque"}),
            session::assistant_item("正文。", None)[0].clone(),
        ];
        let messages = restored_panel_messages(&restored, &[], &[]);
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].reasoning, None);
        assert_eq!(messages[0].text.as_deref(), Some("正文。"));
    }

    /// 工具行摘要与 live 面板持久化的那份同源（[`turn::summarize_args`]）：超长参数截断。
    #[test]
    fn restored_tool_summary_reuses_summarize_args() {
        let long = format!(r#"{{"path":"{}"}}"#, "a".repeat(200));
        let restored = vec![session::function_call_item("c1", "vault_read", &long)];
        let messages = restored_panel_messages(&restored, &[], &[]);
        assert_eq!(
            messages[0].summary.clone().unwrap(),
            turn::summarize_args(&long)
        );
        assert!(messages[0].summary.as_deref().unwrap().ends_with('…'));
    }

    /// M413：decision 回填——工具行经批准闸的 approved / rejected 终态从 JSONL approval
    /// 审查结论随恢复回到工具卡：按 call_id 精确配对；`error`（没有结论）与无配对的行不推断；被拒类错误码的行状态是 denied。
    #[test]
    fn restored_tool_rows_get_review_notes_by_call_id_and_denied_status_for_review_codes() {
        let call = |id: &str, name: &str| serde_json::json!({"type": "function_call", "call_id": id, "name": name, "arguments": "{}"});
        let output = |id: &str, body: serde_json::Value| serde_json::json!({"type": "function_call_output", "call_id": id, "output": body.to_string()});
        let restored = vec![
            call("c1", "vault_delete"),
            call("c2", "vault_delete"),
            call("c3", "vault_delete"),
            output("c1", serde_json::json!({"ok": true})),
            output(
                "c2",
                serde_json::json!({"ok": false, "code": "review_denied", "message": "审查未通过"}),
            ),
            output(
                "c3",
                serde_json::json!({"ok": false, "code": "review_unavailable", "message": "x"}),
            ),
        ];
        let (mut messages, _, row_input) =
            restored_panel_messages_with_users(&restored, &[], &[], &[]);
        let records = vec![
            serde_json::json!({"kind": "review", "call_id": "c1", "decision": "allow", "rationale": "用户要求。"}),
            serde_json::json!({"kind": "review", "call_id": "c2", "decision": "deny", "rationale": "没授权。"}),
            serde_json::json!({"kind": "review", "call_id": "c3", "decision": "error", "code": "harness_review_failed"}),
        ];
        apply_review_sidecars(&mut messages, &row_input, &restored, &records);
        assert_eq!(
            messages[0]
                .review
                .as_ref()
                .map(|r| (r.decision.as_str(), r.rationale.as_str())),
            Some(("allow", "用户要求。"))
        );
        assert_eq!(
            messages[1].review.as_ref().map(|r| r.decision.as_str()),
            Some("deny")
        );
        assert!(messages[2].review.is_none(), "error 没有结论");
        assert_eq!(messages[0].status.as_deref(), Some("done"));
        assert_eq!(messages[1].status.as_deref(), Some("denied"));
        assert_eq!(messages[2].status.as_deref(), Some("denied"));
    }

    /// sidecar 按工具名次序回填（「已采纳」可见性随恢复保留）；免闸工具行（allow 路径，
    /// 无 sidecar）与 sidecar 耗尽的行缺席，不推断。已知错配面（同工具闸内/闸外混合调用
    /// 次序对不齐）见 `restored_panel_messages` 的 doc comment 与 backlog，本条不覆盖。
    #[test]
    fn restored_tool_decision_backfilled_from_approval_sidecars() {
        let restored = vec![
            session::function_call_item("c1", "vault_delete", r#"{"path":"a.md"}"#),
            session::function_call_output_item("c1", r#"{"ok":true}"#),
            session::function_call_item("c2", "vault_delete", r#"{"path":"b.md"}"#),
            session::function_call_output_item(
                "c2",
                r#"{"ok":false,"code":"approval_rejected","message":"先别删"}"#,
            ),
            // allow 路径直执行（vault_patch 默认档免闸）：无 sidecar，decision 缺席。
            session::function_call_item("c3", "vault_patch", r#"{"path":"c.md"}"#),
            session::function_call_output_item("c3", r#"{"ok":true}"#),
        ];
        let approvals = vec![
            ("vault_delete".to_string(), "approved".to_string()),
            ("vault_delete".to_string(), "rejected".to_string()),
        ];
        let messages = restored_panel_messages(&restored, &[], &approvals);
        assert_eq!(messages[0].decision.as_deref(), Some("approved"));
        assert_eq!(messages[1].decision.as_deref(), Some("rejected"));
        assert_eq!(messages[2].decision, None, "免闸工具行没有批准决定");
    }

    /// harness-composer-image-paste：恢复路径从 wire 引用还原图片卡片（design §4.4）——
    /// user 项的 content 数组（input_text / input_image 交错，image_url 为
    /// lumir-attachment:// 引用）经 panel_text_of_content 还原成面板文本占位元素，
    /// 交错顺序逐位保留，图片引用与留存一致。
    #[test]
    fn restored_panel_messages_restores_image_cards_from_refs() {
        let restored = vec![
            serde_json::json!({
                "role": "user",
                "content": [
                    {"type": "input_text", "text": "先看图"},
                    {"type": "input_image", "image_url": "lumir-attachment://pasted-a0123456789bc.webp"},
                    {"type": "input_text", "text": "这里哪里不对？"},
                ],
            }),
            session::assistant_item("图里第二行有错。", None)[0].clone(),
        ];
        let messages = restored_panel_messages(&restored, &[], &[]);
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0].role, "user");
        assert_eq!(
            messages[0].text.as_deref(),
            Some(
                "先看图\n<image ref=\"pasted-a0123456789bc.webp\" type=\"image/webp\"/>\n这里哪里不对？"
            ),
            "图片卡片按原交错还原成面板文本占位元素"
        );
        assert_eq!(messages[1].role, "assistant");
    }

    /// harness-composer-image-paste 任务 3.5：发送闸的拒绝 / 放行路径（design §6）。
    /// 判据四档：声明 true 放行、声明 false 拒绝、缺键（未声明）拒绝、mock 恒放行。
    #[test]
    fn image_gate_blocks_and_allows_by_vision_declaration() {
        let text_only = vec![attachments::DeliveryPart {
            kind: "text".into(),
            text: Some("纯文本".into()),
            name: None,
            label: None,
        }];
        let with_image = vec![
            attachments::DeliveryPart {
                kind: "text".into(),
                text: Some("看图".into()),
                name: None,
                label: None,
            },
            attachments::DeliveryPart {
                kind: "image".into(),
                text: None,
                name: Some("pasted-a0123456789bc.webp".into()),
                label: Some("Image 1".into()),
            },
        ];
        let model_spec = |vision: bool| crate::config::HarnessModelSpec {
            id: "kimi-vision-probe".into(),
            effort: false,
            vision,
            window: 262_144,
            json_object: false,
        };
        // kimi + vision:true → 放行（含图消息正常入队）。
        let mut config = config::test_harness(
            "kimi",
            config::test_provider(config::ProviderPreset::Kimi, "sk", &[]),
        );
        config.providers.get_mut("kimi").unwrap().model = "kimi-vision-probe".into();
        config.providers.get_mut("kimi").unwrap().models = vec![model_spec(true)];
        assert!(image_gate_error(&with_image, &config).is_none());
        // kimi + vision:false → 拒绝，code/param 形状钉住。
        config.providers.get_mut("kimi").unwrap().models = vec![model_spec(false)];
        let error = image_gate_error(&with_image, &config).expect("vision:false 必须拒");
        assert_eq!(error.code, "harness_image_unsupported");
        assert_eq!(
            error.params.get("model").map(String::as_str),
            Some("kimi-vision-probe")
        );
        // 缺键（空清单 = 未列出）→ 同样拒绝（保守默认）。
        config.providers.get_mut("kimi").unwrap().models = vec![];
        assert!(image_gate_error(&with_image, &config).is_some());
        // 纯文本消息不受闸影响（vision:false 也放行）。
        config.providers.get_mut("kimi").unwrap().models = vec![model_spec(false)];
        assert!(image_gate_error(&text_only, &config).is_none());
        // mock 恒放行（fixture 驱动，验收要断言含图消息正常入队）。
        let mock_config = config::test_mock(Some("/tmp/fixture.json"));
        assert!(image_gate_error(&with_image, &mock_config).is_none());
    }

    /// `new_session` 的状态机合同（验收场景 92 的低层判据）：
    ///
    /// **普通空闲会话状态下调用均成功，结果恒为新空会话**；未发布批次的例外由 lazy_restore_tests 另行覆盖。
    /// 历史（M350）：旧实现无会话时被 `harness_no_session` 短路成错误——「新会话 → 报错 →
    /// 再点仍报错」的根因。这条用例把三态一次钉死，防它被 `with_session` 的严格语义带回来。
    #[test]
    fn new_session_is_idempotent_in_any_idle_state() {
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-new-session-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        _xdg.set_config_home(root.join("xdg"));

        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-new-session".to_string(),
            session: None,
        };
        let config = config::test_mock(Some("/tmp/fixture.json"));
        let runtime = Runtime::default();

        // ① 无会话（从未提问 / 刚重置）：平凡成功，且不凭空建会话。
        runtime
            .new_session(&scope)
            .expect("无会话时 new_session 必须成功（M350 回归点）");
        runtime.new_session(&scope).expect("重复调用同样成功");
        assert!(
            runtime.current_session_id(&scope).is_none(),
            "无会话时重置不得凭空建立会话（懒建立语义）"
        );

        // ② 有会话：成功且会话被丢弃（下次访问按新会话装配）。
        runtime.acquire_turn(&scope, &config).unwrap();
        runtime
            .with_session(&scope, |s| {
                s.push_input(session::user_item("first-question"))
            })
            .unwrap();
        runtime.release_turn(&scope);
        let session_id = runtime.current_session_id(&scope).expect("一轮后应有会话");
        runtime
            .new_session(&scope)
            .expect("空闲会话状态下 new_session 必须成功");
        assert!(
            runtime.current_session_id(&scope).is_none(),
            "重置后旧会话必须被丢弃（会话 id {session_id} 仍在 = 新会话没生效）"
        );

        // ③ 重置之后再重置：仍是成功（幂等，而不是「只能重置一次」）。
        runtime.new_session(&scope).expect("重置后再重置必须成功");

        // ④ 在途轮次（change harness-multisession-dec16）：新会话不再被拒，在途会话转后台继续跑。
        let token = runtime.acquire_turn(&scope, &config).unwrap();
        runtime
            .new_session(&scope)
            .expect("在途轮次上的新会话必须成功（原会话转后台）");
        assert!(
            runtime.current_session_id(&scope).is_none(),
            "当前槽位是空槽：在途会话不再占着它"
        );
        let pinned = scope.pinned(token);
        assert!(
            runtime.session_busy(&pinned),
            "转后台的会话仍在途，按令牌可达"
        );
        let residents = runtime.residents(&scope);
        assert_eq!(residents.len(), 1);
        assert!(residents[0].busy && !residents[0].is_current);
        runtime.release_turn(&pinned);

        let _ = std::fs::remove_dir_all(&root);
    }

    /// 运行槽位与交互会话槽位分离（change add-cron-runtime-daemon §3.1 的契约测试）：
    /// 无人值守运行在独立的 runtime 实例上跑，交互槽位的会话 id、消息历史与内容**逐字节
    /// 不变**；后台运行自己的会话 id 不同、留存照常落 per-vault 目录。
    #[test]
    fn run_slot_does_not_touch_the_interactive_session() {
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-cron-slot-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        _xdg.set_config_home(root.join("xdg"));

        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-cron-slot".to_string(),
            session: None,
        };
        let config = config::test_mock(Some("/tmp/fixture.json"));

        // 交互槽位：一条用户消息 + 会话 id 作为基线。
        let interactive = Runtime::default();
        assert!(!interactive.is_isolated());
        interactive.acquire_turn(&scope, &config).unwrap();
        interactive
            .with_session(&scope, |s| {
                s.push_input(session::user_item("interactive-question"))
            })
            .unwrap();
        let interactive_id = interactive.current_session_id(&scope).expect("交互会话 id");
        let interactive_input = interactive
            .with_session(&scope, |s| s.input().to_vec())
            .unwrap();
        interactive.release_turn(&scope);

        // 运行槽位：独立实例，一条后台消息。
        let run = Runtime::isolated();
        assert!(run.is_isolated());
        run.acquire_turn(&scope, &config).unwrap();
        run.with_session(&scope, |s| {
            s.push_input(session::user_item("cron-question"))
        })
        .unwrap();
        run.release_turn(&scope);

        // 交互槽位逐字节不变（id / 消息历史 / 内容三重判据）。
        assert_eq!(
            interactive.current_session_id(&scope).as_deref(),
            Some(interactive_id.as_str()),
            "无人值守运行不得改写 / 替换交互会话 id"
        );
        assert_eq!(
            interactive
                .with_session(&scope, |s| s.input().to_vec())
                .unwrap(),
            interactive_input,
            "无人值守运行的事件不得进入交互会话的消息历史"
        );
        // 运行槽位自己的会话 id 不同、内容各自独立（留存仍按 per-vault 布局落盘）。
        let run_id = run.current_session_id(&scope).expect("运行会话 id");
        assert_ne!(run_id, interactive_id);
        assert!(run
            .with_session(&scope, |s| s
                .input()
                .iter()
                .any(|item| item["content"].to_string().contains("cron-question")))
            .unwrap());
        assert!(!interactive
            .with_session(&scope, |s| s
                .input()
                .iter()
                .any(|item| item["content"].to_string().contains("cron-question")))
            .unwrap());

        let _ = std::fs::remove_dir_all(&root);
    }

    /// 探针（M590 验收批）：前台 `task` 委派走完整回合循环时，父续写条目必须落在子运行
    /// 预分配的 mock 区间**之后**（design §18）——父的下一轮从子区间之后接着弹。
    ///
    /// 这条用例是验收场景 8.1 / 8.16 的地基：脚本布局 = 父第 1 条（task 调用）→ 子 1 条 →
    /// 父续写 1 条。父若没有跳过子区间，第二轮会把子运行的响应当成自己的续写（最终回答
    /// 变成子结论），断言因此能红。
    #[test]
    fn mock_parent_continues_after_child_region() {
        struct Collect(std::sync::Arc<std::sync::Mutex<Vec<serde_json::Value>>>);
        impl events::EventSink for Collect {
            fn emit(&self, payload: serde_json::Value) {
                self.0.lock().unwrap().push(payload);
            }
        }
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-subagent-region-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(vault.join(".lumir/agents")).unwrap();
        std::fs::write(
            vault.join(".lumir/agents/research.md"),
            "---\nname: research\ndescription: 调研\n---\n你是调研子代理。\n",
        )
        .unwrap();
        _xdg.set_config_home(root.join("xdg"));

        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-subagent-region".to_string(),
            session: None,
        };
        let config = config::test_mock(Some("/tmp/fixture.json"));
        let runtime = Runtime::default();
        runtime.acquire_turn(&scope, &config).unwrap();
        let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = Collect(events.clone());
        let script = r#"{"responses":[
            {"text":"派一个任务。","tool_calls":[{"id":"c1","name":"task","arguments":"{\"agent\":\"research\",\"prompt\":\"查一查\",\"description\":\"梳理变更\"}"}]},
            {"text":"子结论。"},
            {"text":"父总结。"},
            {"text":"再派一个任务。","tool_calls":[{"id":"c2","name":"task","arguments":"{\"agent\":\"research\",\"prompt\":\"再查\",\"description\":\"第二轮\"}"}]},
            {"text":"子结论二。"},
            {"text":"父总结二。"}
        ],"subrun_span":1}"#;
        let mut client = llm::MockClient::from_str(script, "subagent-region").unwrap();
        turn::run_turn_for(
            &sink,
            &runtime,
            &scope,
            &config,
            "派个活".to_string(),
            None,
            &mut client,
        );
        // 第二轮：新 client 从会话游标接着弹（与生产 `run_turn` 同一装配）。游标不得把子运行
        // 预分配区间数两遍（M590 真机 188 现场：双计数后第二轮弹到空条目 ⇒「模型返回了空响应」）。
        let cursor = runtime
            .with_session(&scope, |session| session.mock_cursor())
            .unwrap();
        let mut second = llm::MockClient::from_str(script, "subagent-region")
            .unwrap()
            .with_start(cursor);
        turn::run_turn_for(
            &sink,
            &runtime,
            &scope,
            &config,
            "再来一个".to_string(),
            None,
            &mut second,
        );
        runtime.release_turn(&scope);
        let snapshot = runtime.snapshot(&scope, &config);
        let assistant_texts: Vec<String> = snapshot
            .messages
            .iter()
            .filter(|message| message.role == "assistant")
            .filter_map(|message| message.text.clone())
            .collect();
        assert!(
            assistant_texts.iter().any(|text| text == "父总结。"),
            "父续写条目必须被弹到（父在子区间之后接着弹）：{assistant_texts:?}"
        );
        assert!(
            !assistant_texts.iter().any(|text| text == "子结论。"),
            "子运行的响应不得被父当成本轮续写：{assistant_texts:?}"
        );
        assert!(
            assistant_texts.iter().any(|text| text == "父总结二。"),
            "第二轮必须从会话游标接着弹（双计数会让它弹到空条目）：{assistant_texts:?}"
        );
        // 子运行确实跑完了：分桶表里有一段读数（`run_turn_for` 不带 owned sink，事件面
        // 在本用例里不可见——生产入口 `run_turn` 才把它接进中枢；判据取会话侧的事实）。
        let usage = runtime
            .with_session(&scope, |session| session.subrun_usage().clone())
            .unwrap();
        assert!(
            usage.values().map(|bucket| bucket.segments).sum::<u64>() >= 1,
            "子运行应完成一段并计入分桶：{usage:?}"
        );
        let _ = events;
        let _ = std::fs::remove_dir_all(&root);
    }

    /// 任务模型覆盖（change add-cron-runtime-daemon §3.7）：已声明 ⇒ 本次会话用该模型；
    /// 未声明 ⇒ 回落 provider 生效模型 + 一条 warning（任务不丢）；mock 没有模型维度，
    /// 覆盖被忽略且不告警。
    #[test]
    fn model_override_resolves_declared_models_only() {
        let config = config::test_harness(
            "kimi",
            config::test_provider(
                config::ProviderPreset::Kimi,
                "sk",
                &[("declared-model", true, false, 65_536)],
            ),
        );

        let (resolved, warning) = with_model_override(&config, Some("declared-model"));
        assert_eq!(llm::active_model(&resolved), "declared-model");
        assert!(warning.is_none(), "已声明模型不应告警：{warning:?}");

        let (fallback, warning) = with_model_override(&config, Some("undeclared-model"));
        assert_eq!(
            llm::active_model(&fallback),
            "declared-model",
            "未声明 ⇒ 回落 provider 生效模型（清单首项）"
        );
        assert!(
            warning.unwrap_or_default().contains("undeclared-model"),
            "未声明必须给一条人话 warning"
        );

        let mock = config::test_mock(Some("/tmp/fixture.json"));
        let (resolved, warning) = with_model_override(&mock, Some("ignored-model"));
        assert_eq!(resolved, mock);
        assert!(warning.is_none(), "mock 没有模型维度，不应告警");
    }

    /// `cron:run` 的线格式与 `CronRunRequest` 同形：`RunSpec` 字段平铺 + 任务载荷。
    /// 区分度：把 `#[serde(flatten)]` 换成嵌套 `spec` 字段、或改坏 RunSpec 的枚举线格式，
    /// 本用例必 FAIL。
    #[test]
    fn cron_run_request_deserializes_the_flat_run_spec_payload() {
        let payload = serde_json::json!({
            "origin": {"kind": "cron", "task": "task-a", "run_id": "run-1"},
            "session_target": {"kind": "unattended", "key": "run-1"},
            "tool_policy": {"allow": tools::TOOL_NAMES},
            "budget": {"max_rounds": 42, "max_tokens": 0},
            "approval_policy": {"kind": "reject_unavailable"},
            "background": false,
            "trigger": "timer",
            "target_vault": "/tmp/vault-a",
            "prompt": "synthetic prompt",
            "session": "new",
            "session_id": null,
            "model": null,
        });
        let request: CronRunRequest = serde_json::from_value(payload).unwrap();

        assert_eq!(
            request.spec.origin,
            run::RunOrigin::Cron {
                task: "task-a".to_string(),
                run_id: "run-1".to_string(),
            }
        );
        assert_eq!(
            request.spec.session_target,
            run::SessionTarget::Unattended {
                key: "run-1".to_string()
            }
        );
        assert_eq!(
            request.spec.approval_policy,
            run::ApprovalPolicy::RejectUnavailable
        );
        assert_eq!(request.spec.budget.max_rounds, 42);
        assert_eq!(request.spec.budget.max_tokens, 0);
        assert!(!request.spec.background);
        assert_eq!(
            request.spec.tool_policy.allow,
            tools::TOOL_NAMES
                .iter()
                .map(|name| (*name).to_string())
                .collect::<Vec<_>>()
        );
        assert_eq!(request.trigger, "timer");
        assert_eq!(request.target_vault, "/tmp/vault-a");
        assert_eq!(request.prompt, "synthetic prompt");
        assert_eq!(request.session, "new");
        assert_eq!(request.session_id, None);
        assert_eq!(request.model, None);
    }

    /// cron 的无人值守运行与交互路径共用同一个 per-provider 请求闸（change
    /// add-harness-subagents design §12.3）：`SessionContext::request_permit` 只按
    /// `runtime.is_isolated()` 选优先级，闸本身是进程内单例（键 = provider）。
    ///
    /// 区分度：若 cron 槽位没接闸（返回 `None`）或另起一个闸，持有侧不会挡住交互侧，
    /// `waiting_parents` 恒 0，本用例必 FAIL。
    #[test]
    fn isolated_cron_run_shares_the_provider_request_gate() {
        use run::RunContext as _;

        struct NullSink;
        impl events::EventSink for NullSink {
            fn emit(&self, _payload: serde_json::Value) {}
        }

        // 选 kimi：本仓库的调度器用例走 deepseek、其余运行用例走 mock，避免共享闸互相干扰。
        // 许可数 = max_concurrent + 1 = 1：占住唯一许可即可观察另一侧的等待。
        let config = HarnessConfig {
            subagents: config::SubagentsConfig {
                max_concurrent: 0,
                ..Default::default()
            },
            ..config::test_harness(
                "kimi",
                config::test_provider(config::ProviderPreset::Kimi, "sk", &[]),
            )
        };
        let provider = "kimi";
        let root = std::env::temp_dir().join(format!(
            "lumir-cron-gate-{}-{}",
            std::process::id(),
            std::line!()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        // `SessionContext::new` 会经 `AgentCatalog::load` 解析配置目录：取 XDG 锁并指到临时目录
        // （否则读用户真实的 `~/.config/lumir/agents`，串行跑时 guard 必红）。
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        let scope = VaultScope {
            root: root.clone(),
            policy: {
                let defaults = config::VaultConfig::default();
                IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-cron-gate".to_string(),
            session: None,
        };
        let sink = NullSink;
        let isolated = Runtime::isolated();
        let interactive = Runtime::default();
        let cron_ctx = run::SessionContext::new(&sink, &isolated, &scope, &config);
        let user_ctx = run::SessionContext::new(&sink, &interactive, &scope, &config);

        let held = cron_ctx
            .request_permit()
            .expect("cron 槽位必须受 provider 请求闸约束");
        assert_eq!(
            scheduler::provider_gate_state(provider).0,
            1,
            "cron 运行应占住共享闸的许可"
        );

        std::thread::scope(|threads| {
            let handle = threads.spawn(move || {
                let _permit = user_ctx
                    .request_permit()
                    .expect("交互槽位必须受 provider 请求闸约束");
            });
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
            while scheduler::provider_gate_state(provider).1 == 0
                && std::time::Instant::now() < deadline
            {
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            assert_eq!(
                scheduler::provider_gate_state(provider).1,
                1,
                "cron 持有的许可必须挡住交互路径（两处是同一份闸）"
            );
            drop(held);
            handle.join().unwrap();
        });
        assert_eq!(
            scheduler::provider_gate_state(provider),
            (0, 0, 0),
            "全部许可归还后闸应回到空闲"
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    /// 协议读在 `Finishing` 上仍为占用（change add-harness-activity-presence tasks 1.5）：
    /// 「终态已发、尚未释放」的窗口里，第二个 `send` 与 `new_session` 照旧被 `harness_busy`
    /// 拒绝——协议语义逐字不变，变的只是**呈现读**（`in_flight` 已为假）。
    ///
    /// 区分度：把 `is_busy()` 实现成 `in_flight()`（两读合一）时本用例必红，而那正是 r2 P2-1
    /// 要防的形态——窗口里放行第二个 `send` 会让同一会话上跑两轮。
    #[test]
    fn finishing_window_still_rejects_protocol_calls() {
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-finishing-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        _xdg.set_config_home(root.join("xdg"));

        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-finishing".to_string(),
            session: None,
        };
        let config = config::test_mock(Some("/tmp/fixture.json"));
        let runtime = Runtime::default();

        runtime.acquire_turn(&scope, &config).unwrap();
        // 终态已发、尚未释放：会话停在 Finishing（`release_turn` 还没跑）。
        runtime
            .with_session(&scope, |session| session.finish_turn())
            .unwrap();
        assert_eq!(
            runtime
                .with_session(&scope, |session| session.turn_phase())
                .unwrap(),
            session::TurnPhase::Finishing
        );
        assert!(
            !runtime.snapshot(&scope, &config).in_flight,
            "呈现读：不在途"
        );
        assert!(runtime.session_busy(&scope), "协议读：仍占用");

        // 第二次 send 被拒（语义与升级前逐字相同）。
        let error = runtime
            .acquire_turn(&scope, &config)
            .expect_err("Finishing 窗口里的第二个 send 必须被拒");
        assert_eq!(error.code, "harness_busy");
        // 新会话不再被拒：Finishing 窗口里的会话转后台，释放后才算空闲（按令牌寻址）。
        let token = runtime.session_token_of(&scope).expect("会话在场");
        runtime
            .new_session(&scope)
            .expect("Finishing 窗口里的 new_session 转后台，不再被拒");
        let pinned = scope.pinned(token);
        assert!(runtime.session_busy(&pinned), "后台会话仍占用，直到释放");

        // 释放之后才是真正可发送（窗口结束）。
        runtime.release_turn(&pinned);
        assert!(!runtime.session_busy(&pinned));
        runtime.acquire_turn(&pinned, &config).unwrap();

        let _ = std::fs::remove_dir_all(&root);
    }

    /// R4（change add-persistence-health-status-nov23）：切 vault 不清健康；事件只带本 vault
    /// 信封；A→B→A 后 A 的缺口仍在。区分度：把健康挂在「当前展示的 vault」而不是会话上、
    /// 或切 vault 时顺手重建会话，都会让 A 的 gap 变回 false。
    #[test]
    fn r4_vault_switch_keeps_session_health_and_scopes_events() {
        struct Collect(Arc<Mutex<Vec<serde_json::Value>>>);
        impl events::EventSink for Collect {
            fn emit(&self, payload: serde_json::Value) {
                self.0.lock().unwrap().push(payload);
            }
        }
        struct FailSink;
        impl jsonl::LineSink for FailSink {
            fn write_line(&mut self, _line: &str) -> Result<(), jsonl::LineWriteError> {
                Err(jsonl::LineWriteError {
                    error: std::io::Error::other("scripted failure"),
                    partial: false,
                })
            }
        }
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-persistence-r4-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault_a = root.join("vault-a");
        let vault_b = root.join("vault-b");
        std::fs::create_dir_all(&vault_a).unwrap();
        std::fs::create_dir_all(&vault_b).unwrap();
        _xdg.set_config_home(root.join("xdg"));
        let scope = |path: &PathBuf, id: &str| VaultScope {
            root: path.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(path, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: id.to_string(),
            session: None,
        };
        let a = scope(&vault_a, "vault-r4-a");
        let b = scope(&vault_b, "vault-r4-b");
        let config = config::test_mock(None);
        let runtime = Runtime::default();
        let sink = Collect(Arc::new(Mutex::new(Vec::new())));
        let seen = sink.0.clone();
        runtime.attach_persistence_forward(Arc::new(sink));

        runtime.acquire_turn(&a, &config).unwrap();
        let writer = jsonl::JsonlWriter::at_path_with_sink(
            root.join("a-health.jsonl"),
            &serde_json::json!({}),
            Box::new(FailSink),
            None,
        );
        runtime
            .with_session(&a, |session| session.replace_jsonl_writer(writer))
            .unwrap();
        runtime
            .with_session(&a, |session| {
                session
                    .jsonl()
                    .record(&serde_json::json!({"kind": "llm_request", "request": {}}));
            })
            .unwrap();
        let snapshot_a = serde_json::to_value(runtime.snapshot(&a, &config)).unwrap();
        let health_a = snapshot_a["persistence"].clone();
        assert_eq!(health_a["history_gap"]["present"], serde_json::json!(true));

        // 切到 B：B 自身的健康是 ok；A 的会话不被销毁。
        runtime.acquire_turn(&b, &config).unwrap();
        let health_b =
            serde_json::to_value(runtime.snapshot(&b, &config)).unwrap()["persistence"].clone();
        assert_eq!(health_b["state"], serde_json::json!("ok"));
        assert_eq!(health_b["history_gap"]["present"], serde_json::json!(false));

        // 切回 A：缺口仍在（切 vault MUST NOT 清除 / 重置任何会话的健康）。
        let health_a_again =
            serde_json::to_value(runtime.snapshot(&a, &config)).unwrap()["persistence"].clone();
        assert_eq!(
            health_a_again["history_gap"]["present"],
            serde_json::json!(true),
            "切回 A 后缺口必须仍在：{health_a_again}"
        );

        // 事件只带 A 的 vault 信封（B 没有写失败，不发事件）；逻辑会话 token 与快照一致。
        let events = seen.lock().unwrap().clone();
        assert!(!events.is_empty(), "A 的失败必须发 persistence 事件");
        let token = snapshot_a["session_token"]
            .as_u64()
            .expect("快照带逻辑会话 token");
        assert!(token > 0);
        for event in &events {
            assert_eq!(event["type"], serde_json::json!("persistence"));
            assert_eq!(event["vault"], serde_json::json!(a.key()));
            assert_eq!(event["session_token"], serde_json::json!(token));
            assert_eq!(event["history_gap"]["present"], serde_json::json!(true));
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    /// R9：显式「新会话」后旧健康不残留；下一次建立的会话从空健康起算。
    #[test]
    fn r9_new_session_resets_persistence_health() {
        struct FailSink;
        impl jsonl::LineSink for FailSink {
            fn write_line(&mut self, _line: &str) -> Result<(), jsonl::LineWriteError> {
                Err(jsonl::LineWriteError {
                    error: std::io::Error::other("scripted failure"),
                    partial: false,
                })
            }
        }
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-persistence-r9-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        _xdg.set_config_home(root.join("xdg"));
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-r9".to_string(),
            session: None,
        };
        let config = config::test_mock(None);
        let runtime = Runtime::default();
        runtime.acquire_turn(&scope, &config).unwrap();
        let writer = jsonl::JsonlWriter::at_path_with_sink(
            root.join("r9-health.jsonl"),
            &serde_json::json!({}),
            Box::new(FailSink),
            None,
        );
        runtime
            .with_session(&scope, |session| session.replace_jsonl_writer(writer))
            .unwrap();
        runtime
            .with_session(&scope, |session| {
                session
                    .jsonl()
                    .record(&serde_json::json!({"kind": "llm_request", "request": {}}));
            })
            .unwrap();
        runtime.release_turn(&scope);
        let before =
            serde_json::to_value(runtime.snapshot(&scope, &config)).unwrap()["persistence"].clone();
        assert_eq!(before["history_gap"]["present"], serde_json::json!(true));

        runtime.new_session(&scope).unwrap();
        let empty =
            serde_json::to_value(runtime.snapshot(&scope, &config)).unwrap()["persistence"].clone();
        assert_eq!(
            empty["state"],
            serde_json::json!("ok"),
            "新会话后 MUST NOT 继续显示旧状态：{empty}"
        );
        assert_eq!(empty["history_gap"]["present"], serde_json::json!(false));

        runtime.acquire_turn(&scope, &config).unwrap();
        let fresh =
            serde_json::to_value(runtime.snapshot(&scope, &config)).unwrap()["persistence"].clone();
        assert_eq!(fresh["state"], serde_json::json!("ok"));
        assert_eq!(fresh["severity"], serde_json::Value::Null);
        assert_eq!(fresh["history_written"], serde_json::json!(false));
        assert_eq!(fresh["history_gap"]["present"], serde_json::json!(false));
        let _ = std::fs::remove_dir_all(&root);
    }

    /// P2-4（独立评审）：留存健康事件 MUST NOT 在全局 sessions 锁内发送。
    /// 探针 sink 在 emit 回调里检查 sessions 锁是否被持有；当前实现把 reporter 调在
    /// `with_session` 的锁内，探针会看到 WouldBlock——本用例因此判红（修好后转绿）。
    #[test]
    fn persistence_events_are_emitted_outside_the_sessions_lock() {
        struct LockProbe {
            runtime: WeakRuntime,
            seen: Arc<std::sync::atomic::AtomicUsize>,
            contended: Arc<std::sync::atomic::AtomicBool>,
        }
        impl events::EventSink for LockProbe {
            fn emit(&self, _payload: serde_json::Value) {
                self.seen.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                if self.runtime.sessions_lock_contended() {
                    self.contended
                        .store(true, std::sync::atomic::Ordering::SeqCst);
                }
            }
        }
        struct FailSink;
        impl jsonl::LineSink for FailSink {
            fn write_line(&mut self, _line: &str) -> Result<(), jsonl::LineWriteError> {
                Err(jsonl::LineWriteError {
                    error: std::io::Error::other("scripted failure"),
                    partial: false,
                })
            }
        }
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-persistence-lock-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        _xdg.set_config_home(root.join("xdg"));
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-lock".to_string(),
            session: None,
        };
        let config = config::test_mock(None);
        let runtime = Runtime::default();
        let seen = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let contended = Arc::new(std::sync::atomic::AtomicBool::new(false));
        runtime.attach_persistence_forward(Arc::new(LockProbe {
            runtime: runtime.downgrade(),
            seen: seen.clone(),
            contended: contended.clone(),
        }));
        runtime.acquire_turn(&scope, &config).unwrap();
        let writer = jsonl::JsonlWriter::at_path_with_sink(
            root.join("lock-health.jsonl"),
            &serde_json::json!({}),
            Box::new(FailSink),
            None,
        );
        runtime
            .with_session(&scope, |session| session.replace_jsonl_writer(writer))
            .unwrap();
        runtime
            .with_session(&scope, |session| {
                session
                    .jsonl()
                    .record(&serde_json::json!({"kind": "llm_request", "request": {}}));
            })
            .unwrap();
        assert!(
            seen.load(std::sync::atomic::Ordering::SeqCst) > 0,
            "失败跃迁必须发出 persistence 事件"
        );
        assert!(
            !contended.load(std::sync::atomic::Ordering::SeqCst),
            "persistence 事件在 sessions 锁内被发送（design §4.5 MUST NOT）"
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    // ---- change add-harness-turn-retry-nov23：R3 / R16（重试守卫与 vision 前置闸）----

    /// R3 + R16：`begin_retry` 的六道守卫（无会话 / 忙 / 无失败 / 世代过期 / vision 前置闸 /
    /// input_len 二道保险）与 `rollback_retry` 的回滚。vision 拒绝 MUST 在消费 failed 之前：
    /// failed 原样保留、input 不动（零 provider 请求由「没有 client」结构性保证——本函数不
    /// 构造任何 client）。
    #[test]
    fn begin_retry_guards_and_vision_preflight() {
        let _xdg = crate::test_support::xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-retry-guards-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        _xdg.set_config_home(root.join("xdg"));

        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-retry-guards".to_string(),
            session: None,
        };
        let model_spec = |vision: bool| crate::config::HarnessModelSpec {
            id: "retry-probe-model".into(),
            effort: false,
            vision,
            window: 262_144,
            json_object: false,
        };
        let mut config = config::test_harness(
            "kimi",
            config::test_provider(config::ProviderPreset::Kimi, "sk", &[]),
        );
        config.providers.get_mut("kimi").unwrap().model = "retry-probe-model".into();
        config.providers.get_mut("kimi").unwrap().models = vec![model_spec(false)];
        let runtime = Runtime::default();

        // ① 无会话。
        let error = runtime.begin_retry(&scope, &config, 1).unwrap_err();
        assert_eq!(error.code, "harness_no_session");

        // 建立会话（acquire 会 begin_turn：turn_seq = 1）后释放。
        runtime.acquire_turn(&scope, &config).unwrap();
        let turn = runtime.with_session(&scope, |s| s.turn_seq()).unwrap();
        runtime.release_turn(&scope);

        // ② 无失败。
        let error = runtime.begin_retry(&scope, &config, turn).unwrap_err();
        assert_eq!(error.code, "harness_no_failed_turn");

        // 登记一次文本轮失败（input 只有用户消息）。
        runtime
            .with_session(&scope, |s| {
                s.push_input(serde_json::json!({
                    "role": "user",
                    "content": [{"type": "input_text", "text": "问题"}],
                }));
                let turn = s.turn_seq();
                s.record_failed(turn, s.input_len(), "问题".into());
            })
            .unwrap();

        // ③ 世代过期：turn 对不上。
        let error = runtime.begin_retry(&scope, &config, turn + 7).unwrap_err();
        assert_eq!(error.code, "harness_turn_stale");

        // ④ 正常放行：消费 failed、begin_turn、相位 Running。
        let failed = runtime
            .begin_retry(&scope, &config, turn)
            .expect("守卫放行");
        assert_eq!(failed.turn, turn);
        assert_eq!(failed.user_text, "问题");
        let phase = runtime.with_session(&scope, |s| s.turn_phase()).unwrap();
        assert_eq!(phase, session::TurnPhase::Running);
        assert!(runtime.snapshot(&scope, &config).retry.is_none());

        // ⑤ 起线程失败的回滚：failed 放回、世代回滚、会话回 Idle。
        runtime.rollback_retry(&scope, failed);
        assert_eq!(
            runtime.snapshot(&scope, &config).retry.map(|r| r.turn),
            Some(turn)
        );
        let phase = runtime.with_session(&scope, |s| s.turn_phase()).unwrap();
        assert_eq!(phase, session::TurnPhase::Idle);
        let seq = runtime.with_session(&scope, |s| s.turn_seq()).unwrap();
        assert_eq!(seq, turn, "turn_seq 回滚到失败时的值");

        // ⑥ vision 前置闸：失败 input 含图 + 当前模型未声明 vision ⇒ 拒绝、failed 保留、
        // input 不动（消费发生在闸之后）。
        runtime
            .with_session(&scope, |s| {
                s.push_input(serde_json::json!({
                    "role": "user",
                    "content": [
                        {"type": "input_text", "text": "看图"},
                        {"type": "input_image", "image_url": "lumir-attachment://pasted-x.webp"}
                    ],
                }));
                let turn = s.turn_seq();
                s.record_failed(turn, s.input_len(), "看图".into());
            })
            .unwrap();
        let input_before = runtime.with_session(&scope, |s| s.input_len()).unwrap();
        let error = runtime.begin_retry(&scope, &config, turn).unwrap_err();
        assert_eq!(error.code, "harness_image_unsupported");
        assert!(
            error.message.contains("切换到支持图片的模型"),
            "重试语境文案不得照抄「移除图片卡片」：{}",
            error.message
        );
        assert_eq!(
            runtime.snapshot(&scope, &config).retry.map(|r| r.turn),
            Some(turn),
            "vision 拒绝必须保留 failed"
        );
        assert_eq!(
            runtime.with_session(&scope, |s| s.input_len()).unwrap(),
            input_before,
            "vision 拒绝不得动 input"
        );
        // 切回支持 vision 的模型后可重试。
        config.providers.get_mut("kimi").unwrap().models = vec![model_spec(true)];
        let failed = runtime
            .begin_retry(&scope, &config, turn)
            .expect("vision 支持后可重试");
        runtime.rollback_retry(&scope, failed);

        // ⑦ input_len 二道保险：失败登记后历史又变了 ⇒ 过期。
        runtime
            .with_session(&scope, |s| {
                s.push_input(serde_json::json!({
                    "role": "user",
                    "content": [{"type": "input_text", "text": "又一条"}],
                }));
            })
            .unwrap();
        let error = runtime.begin_retry(&scope, &config, turn).unwrap_err();
        assert_eq!(error.code, "harness_turn_stale");

        // ⑧ 忙优先于无失败：在途轮次上重试请求得 busy。
        runtime.acquire_turn(&scope, &config).unwrap();
        let error = runtime.begin_retry(&scope, &config, turn).unwrap_err();
        assert_eq!(error.code, "harness_busy");
        runtime.release_turn(&scope);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn restored_web_panel_preserves_source_error_and_truncation_metadata() {
        let search = serde_json::json!({
            "ok": true, "provider": "deepseek", "provider_id": "deepseek-work",
            "operation": "search", "attempts": 1, "trust": "untrusted",
            "truncated": true, "truncated_fields": ["results"],
            "query": "full synthetic query", "results": []
        })
        .to_string();
        let fetch = serde_json::json!({
            "ok": false, "provider": "deepseek", "provider_id": "deepseek-work",
            "operation": "fetch", "attempts": 3, "trust": "untrusted",
            "truncated": false, "truncated_fields": [], "code": "web_http_error",
            "message": "synthetic", "http_status": 503,
            "source": {"url": "https://other.example/b", "title": "", "snippet": null,
                "summary": null, "content": null, "content_format": null,
                "site": "other.example", "date": null, "authority": null}
        })
        .to_string();
        let restored = vec![
            session::function_call_item(
                "web-1",
                "web_search",
                r#"{"query":"full synthetic query"}"#,
            ),
            session::function_call_item(
                "web-2",
                "web_fetch",
                r#"{"url":"https://other.example/b"}"#,
            ),
            session::function_call_output_item("web-1", &search),
            session::function_call_output_item("web-2", &fetch),
        ];
        let messages = restored_panel_messages(&restored, &[], &[]);
        assert_eq!(messages.len(), 2);
        let search_text = messages[0].text.as_deref().unwrap();
        assert!(search_text.contains("\"truncated\":true"));
        assert!(search_text.contains("\"truncated_fields\":[\"results\"]"));
        assert!(search_text.contains("full synthetic query"));
        let fetch_text = messages[1].text.as_deref().unwrap();
        assert!(fetch_text.contains("https://other.example/b"));
        assert!(fetch_text.contains("\"http_status\":503"));
        assert!(fetch_text.contains("\"attempts\":3"));
        assert_eq!(messages[1].status.as_deref(), Some("error"));
        // 评审 P1-1：JSONL 恢复同样把完整输入带进面板记录，恢复行不再依赖 summary。
        assert_eq!(
            messages[0]
                .web_input
                .as_ref()
                .and_then(|input| input.query.as_deref()),
            Some("full synthetic query")
        );
        assert_eq!(
            messages[1]
                .web_input
                .as_ref()
                .and_then(|input| input.url.as_deref()),
            Some("https://other.example/b")
        );
    }

    /// 过期上下文闸（change add-cron-cross-vault-run-dec21；lead 2026-12-23 返修）：
    /// `ensure_task_matches` 逐字段比对，任一字段变化都判 `task_changed`——不只 id / 暂停 / 目标
    /// vault，prompt / model / delivery / session / at / days / every_hours / name 任一变化都算。
    /// 每种情况独立判据，避免「只核 id/暂停/目标」时同 id 同库改配置仍按旧任务起跑。
    #[test]
    fn ensure_task_matches_rejects_every_kind_of_config_change() {
        use crate::config::{CronTask, CronWeekday, DeliveryPolicy, SessionShape};
        use crate::cron::ScheduledTask;

        let base = CronTask {
            id: "t".into(),
            name: "任务".into(),
            vault: "/tmp/v".into(),
            at: "09:00".into(),
            days: CronWeekday::ALL.to_vec(),
            every_hours: None,
            prompt: "旧 prompt".into(),
            delivery: DeliveryPolicy::SilentRun,
            session: SessionShape::New,
            model: None,
            paused: false,
            executor: crate::config::CronExecutor::Agent,
            script: String::new(),
            interpreter: crate::config::CronInterpreter::Bash,
            script_args: Vec::new(),
            timeout: crate::config::DEFAULT_SCRIPT_TIMEOUT_SECS,
            write_dirs: Vec::new(),
            net_hosts: Vec::new(),
        };
        let scheduled_of = |task: &CronTask| ScheduledTask {
            task: task.clone(),
            at_minutes: 9 * 60,
            vault_root: "/tmp/v".into(),
        };

        assert!(
            ensure_task_matches(&[scheduled_of(&base)], "t", &base).is_ok(),
            "原样通过"
        );
        assert_eq!(
            ensure_task_matches(&[], "t", &base).unwrap_err().code,
            "task_changed",
            "任务被删除"
        );

        // 每种字段变化各一条独立判据。
        let mut paused = base.clone();
        paused.paused = true;
        assert!(
            ensure_task_matches(&[scheduled_of(&paused)], "t", &base).is_err(),
            "暂停"
        );
        let mut prompt = base.clone();
        prompt.prompt = "新 prompt".into();
        assert!(
            ensure_task_matches(&[scheduled_of(&prompt)], "t", &base).is_err(),
            "prompt"
        );
        let mut model = base.clone();
        model.model = Some("m".into());
        assert!(
            ensure_task_matches(&[scheduled_of(&model)], "t", &base).is_err(),
            "model"
        );
        let mut delivery = base.clone();
        delivery.delivery = DeliveryPolicy::RunThenNotify;
        assert!(
            ensure_task_matches(&[scheduled_of(&delivery)], "t", &base).is_err(),
            "delivery"
        );
        let mut session = base.clone();
        session.session = SessionShape::Dedicated;
        assert!(
            ensure_task_matches(&[scheduled_of(&session)], "t", &base).is_err(),
            "session"
        );
        let mut at = base.clone();
        at.at = "10:00".into();
        assert!(
            ensure_task_matches(&[scheduled_of(&at)], "t", &base).is_err(),
            "at"
        );
        let mut every_hours = base.clone();
        every_hours.every_hours = Some(1);
        assert!(
            ensure_task_matches(&[scheduled_of(&every_hours)], "t", &base).is_err(),
            "every_hours"
        );
        let mut name = base.clone();
        name.name = "改名".into();
        assert!(
            ensure_task_matches(&[scheduled_of(&name)], "t", &base).is_err(),
            "name"
        );
        let mut vault = base.clone();
        vault.vault = "/tmp/other".into();
        assert!(
            ensure_task_matches(&[scheduled_of(&vault)], "t", &base).is_err(),
            "换目标 vault"
        );
    }

    /// 无人值守装配绑定目标 vault B、不碰用户当前 vault A（change add-cron-cross-vault-run-dec21
    /// tasks 1.1 / 4.4；可执行合成数据测试，不是源码字符串）：`vault_scope_for_target` 用 B 的根与
    /// 稳定 id 构造 scope，session 为 None（不占当前会话槽）。scope 的 root 与 A 不同根——后台
    /// 运行的 vault 工具据此在 B 内解析相对路径，A 的内容不在运行坐标里。
    #[test]
    fn vault_scope_for_target_binds_b_and_never_touches_a() {
        // `vault_scope_for_target` 读配置（`config::load`）：必须隔离到临时 XDG 目录，不碰真实配置目录
        // （缺这一步时本用例在无 XDG 环境下被 test_support 的真实目录守卫判红，与被测行为无关）。
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(std::env::temp_dir().join(format!(
            "lumir-scope-for-target-xdg-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        )));
        let a = policy_vault("scope-a", None);
        let b = policy_vault("scope-b", None);
        std::fs::write(a.join("a.md"), "A 的内容").unwrap();
        std::fs::write(b.join("open.md"), "B 的允许内容").unwrap();

        let scope = vault_scope_for_target(&b, "acc-b");
        assert_eq!(scope.root, b, "scope 绑定 B 的根");
        assert_eq!(scope.vault_id, "acc-b", "稳定 id 按目标 vault 传");
        assert_ne!(scope.root, a, "scope 不碰 A");
        assert!(scope.session.is_none(), "后台运行不占当前会话槽");
        // B 的允许文件在 scope 的根下（相对路径从 B 解析），A 的文件不在。
        assert!(
            scope.root.join("open.md").exists(),
            "B 的允许文件在 scope 根下"
        );
        assert!(
            !scope.root.join("a.md").exists(),
            "A 的文件不在 B 的 scope 里"
        );
    }
}
