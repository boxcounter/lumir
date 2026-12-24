//! 运行公共层（change add-harness-subagents design §2）：一次运行 = 触发来源 + 会话目标 +
//! 工具策略 + 预算 + 批准策略，由同一个工具循环（[`super::turn`]）执行。
//!
//! **去留口径（tasks §0.3）**：本层按**实际消费者**决定去留——当前消费者是交互回合
//! （[`SessionContext`]）与委托运行（[`subagents::ChildContext`]）；cron 按自己的 change 接入。
//! 不因单一原语（某条事件、
//! 某个字段）的变化删改本层，也**不保留兼容层**：没有消费者、也没有已发布契约的字段直接删，
//! 不写迁移 / 双写 / 过渡路径。cron 与子运行共用本层时，差异只落在契约值上（会话目标、批准
//! 策略、预算），MUST NOT 各自复制一份循环。
//!
//! **纯 Rust**：本模块不依赖 tauri（ADR 0002 §7）。事件经 [`EventSink`] 注入，类型可在单测
//! 与将来的 headless 后端中原样构造；`RunSpec` 是 cron / 委托交接载荷的形状（design §2.4），
//! 因此除 `deadline`（`Instant` 不可序列化，跨进程交接恒为 None）外可序列化。
//!
//! **设计取舍**：`ToolPolicy::allow` 用 `Vec<String>` 而非 `&'static str`——交接载荷要能反
//! 序列化，借用形态做不到；工具集本身仍是闭集合（`tools::TOOL_NAMES`），字符串只是它的线格式。

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::mpsc;
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::commands::CommandError;
use crate::config::HarnessConfig;
use crate::fs_io::IgnorePolicy;

use super::agents;
use super::approval::{ApprovalDecision, ApprovalRequest, ApprovalSignal};
use super::events::{self, EventSink};
use super::jsonl;
use super::llm::{self, Usage};
use super::permissions;
use super::review;
use super::review_gate;
use super::session::{self, PanelMessage};
use super::title::TitleJob;
use super::tools;
use super::{Runtime, VaultScope};

use super::{scheduler, subagents};

/// 触发来源。仅用于诊断、事件归属与预留策略，**不用于分支循环行为**——三类来源跑同一套循环。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RunOrigin {
    /// 用户输入（交互回合）。
    User,
    /// cron 到点 / 拉取 / 点击发起的无人值守运行。
    Cron { task: String, run_id: String },
    /// 父会话的 `task` 调用委派出来的子运行。
    Delegation {
        parent_session: String,
        call_id: String,
    },
}

/// 会话目标：一次运行把消息写进哪份会话状态，决定事件去向与留存落点。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SessionTarget {
    /// 用户当前会话（交互槽位）。
    Interactive,
    /// 无人值守运行槽位（cron）：与交互槽位物理分离，事件不进用户 transcript。
    Unattended { key: String },
    /// 子运行：内存态会话，不注册进 `Runtime`。
    Child { run_id: String },
}

/// 工具白名单：运行契约的一部分（change add-harness-subagents design §2.1）。
/// `SessionContext` 构造时按它过滤工具定义——cron 交接声明 9 件 vault 工具，因此无人值守
/// 运行看不见 `task`；交互路径没有交接契约（`None`），暴露完整注册表。子运行另按定义
/// `tools` 字段过滤（`subagents::ChildContext`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToolPolicy {
    /// 允许的工具名闭集合（元素必须是 `tools::TOOL_NAMES` 的成员）。
    pub allow: Vec<String>,
}

/// 三重失控闸（design §7）。子运行的预算来自定义字段，**已按配置上限夹取**；交互路径只有
/// 轮次上限（`loop_max`），`max_tokens` / `deadline` 不参与判定。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunBudget {
    /// 最多 LLM 往返轮次。
    pub max_rounds: u32,
    /// token 预算（单段累计）；0 表示无 token 闸（交互路径）。
    pub max_tokens: u64,
    /// 绝对截止时刻。`Instant` 只在进程内成立，跨进程交接恒为 `None`（cron 只带轮次上限）。
    #[serde(skip)]
    pub deadline: Option<Instant>,
}

/// 批准策略：交互会话与子运行的 ask 透传给同一个人（同一次会话）；cron 的无人值守槽位拒绝。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ApprovalPolicy {
    /// 交互会话：走既有批准闸，卡片进当前会话。
    Interactive,
    /// 子运行：批准卡透传到父会话（`run_id` 用于卡片归属）。
    PassthroughFrom { run_id: String },
    /// 无人值守：无人可问。需要问人的调用按**拒绝**回送模型（`approval_unavailable`），运行继续；
    /// 不挂起等待，也不再中止整次运行（change replace-permission-modes-with-review-tiers-dec12）。
    RejectUnavailable,
}

/// 预算 / 闸的停止原因（`RunOutcome::Partial.stopped_by` 的闭集合）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StopReason {
    /// 轮次上限。
    Rounds,
    /// token 预算。
    Tokens,
    /// 时间闸。
    Time,
    /// provider 配额 / 限流（不重试、不自动降档）。
    Quota,
    /// API 错误但已有文本（partial）。
    Error,
}

impl StopReason {
    /// 线格式（诊断事件与结果信封共用）。
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Rounds => "rounds",
            Self::Tokens => "tokens",
            Self::Time => "time",
            Self::Quota => "quota",
            Self::Error => "error",
        }
    }
}

/// 一次运行的终态。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunOutcome {
    Completed,
    /// 触顶 / 配额 / API 中断但已有产出：如实标停止原因，可 resume。
    Partial {
        stopped_by: StopReason,
    },
    Failed {
        code: String,
        message: String,
    },
    Aborted,
}

/// 一段运行自己的用量（不描述父会话；按模型分桶由收尾方决定）。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct UsageDelta {
    pub input_tokens: u64,
    pub cached_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
}

impl From<Usage> for UsageDelta {
    fn from(usage: Usage) -> Self {
        Self {
            input_tokens: usage.input_tokens,
            cached_tokens: usage.cached_tokens,
            output_tokens: usage.output_tokens,
            cache_write_tokens: usage.cache_write_tokens,
        }
    }
}

/// 一次运行的报告（子运行引擎与 cron 回执的共用形状）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunReport {
    pub outcome: RunOutcome,
    /// 本段实际使用的模型 id（调用级覆盖生效后的值）。
    pub model: String,
    pub usage: UsageDelta,
    pub rounds: u32,
    /// 被权限 / 批准拒绝的调用数。
    pub denials: u32,
    /// 已产出的助手文本（partial / completed 时可能为空串）。
    pub summary: Option<String>,
    /// 工具调用计数（工具名 → 次数）。
    pub tool_calls: BTreeMap<String, u32>,
}

/// 一次运行的输入契约（design §2.1）。**不含任务知识**：不认路径、不认 vault 约定、不认场景名。
/// `background` 只决定**收尾投递方式**（立即返回 `running` + 完成时通知 vs. 本回合等待结果），
/// 不改变循环本体。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunSpec {
    pub origin: RunOrigin,
    pub session_target: SessionTarget,
    pub tool_policy: ToolPolicy,
    pub budget: RunBudget,
    pub approval_policy: ApprovalPolicy,
    pub background: bool,
}

/// 预算判定（循环每轮开头问一次）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BudgetVerdict {
    /// 继续本轮。
    Continue,
    /// 触顶：按原因收尾（轮次 → `loop_max` 提示；token / 时间 → partial）。
    Exhausted(StopReason),
}

/// 批准闸的结果（[`RunContext::approval`] 的返回面）。
#[derive(Debug)]
pub enum ApprovalOutcome {
    Decided(ApprovalDecision),
    /// 用户停止了本轮：待决项随中断收回，调用未执行。
    Withdrawn,
    /// 批准通道已关闭（会话被重置 / vault 已切换）。
    Stale,
    /// 无人值守槽位不等待批准（`RejectUnavailable`）：原因码 / 文案由上下文给出。
    Unavailable {
        code: String,
        message: String,
    },
    /// 挂起失败（找不到会话等）。
    Failed(CommandError),
}

/// 并行编排调用（`task`）的句柄：**启动即返回**，[`Self::join`] 阻塞到本调用收敛。
///
/// 结果项的形状 = 既有工具调用的 `(调用项, 输出项)` 对，调用侧按调用序号回填（design §12.2）。
pub trait OrchestrationCall: Send {
    fn join(self: Box<Self>) -> (serde_json::Value, serde_json::Value);

    /// 编排结果的值（工具输出信封）：调用侧用它走统一的工具收尾（面板行 / 事件 / 结果项）。
    /// 缺省从 [`Self::join`] 的 `function_call_output.output` 字符串还原——测试替身不需要
    /// 单独实现。
    fn result_value(self: Box<Self>) -> serde_json::Value {
        let (_, output_item) = self.join();
        output_item
            .get("output")
            .and_then(|value| value.as_str())
            .and_then(|text| serde_json::from_str(text).ok())
            .unwrap_or_default()
    }
}

/// 工具循环对运行上下文的唯一依赖面（design §2.1）。实现方：
/// [`SessionContext`]（交互 / cron 槽位）、子运行上下文（change 后续批次）。
///
/// 会话经 [`Self::with_session`] 暴露（而非返回 `&mut Session`）：会话本身由 `Runtime` 的锁
/// 托管，直接交出可变引用会破坏「只在读写会话的那一刻持锁」的纪律（模块头）。
pub trait RunContext {
    /// 在会话锁内执行一段读写。循环中途的调用只会 `Ok`（busy 协议保证会话存在）。
    fn with_session<R>(
        &mut self,
        f: impl FnOnce(&mut session::Session) -> R,
    ) -> Result<R, CommandError>;

    /// 事件出口（调用侧已盖好 vault 信封）。
    fn sink(&self) -> &dyn EventSink;

    /// 本回合的工具定义快照。交互上下文 = 当前注册表（`task` 的注册与清单注入由
    /// §2/§3 的 agents + task 工具提供；`[harness.subagents].enabled=false` 时不得出现 `task`）；
    /// 有运行契约的槽位再按 `RunSpec.tool_policy` 过滤（cron 的 9 件白名单因此不含 `task`）。
    fn tool_definitions(&self) -> Vec<serde_json::Value>;

    /// 权限判定。调用侧只给工具名、主体串与参数；判定层序在 `permissions::decide` 里，本方法不复制一份。
    fn decide(&self, tool: &str, subject: &str, args: &serde_json::Value) -> permissions::Verdict;

    /// 批准闸：挂起请求（含事件上屏）并等待决定。
    fn approval(
        &mut self,
        request: ApprovalRequest,
        rx: mpsc::Receiver<ApprovalSignal>,
    ) -> ApprovalOutcome;

    /// 本策略下的批准语义（决定「挂起等待」还是「直接拒绝」）。
    fn approval_policy(&self) -> ApprovalPolicy;

    /// 无人值守策略的**预览前短路**：策略为 [`ApprovalPolicy::RejectUnavailable`] 时返回
    /// `(code, message)`（调用方把它当工具结果回送模型，运行继续）；其余策略返回 `None`。
    ///
    /// 调用方 MUST 在生成批准预览**之前**问它——无人值守下「需要批准」的调用一律按拒绝，不再另做预览。
    /// 旧口径（`approval_required` 中止整次运行）已随 change replace-permission-modes-with-review-tiers-dec12 退役。
    fn reject_unavailable(&mut self) -> Option<(String, String)> {
        None
    }

    /// 审查模型的输入来源：本次运行的**用户消息**（见 [`review_gate::user_messages_of_session`]；子运行取父会话）。
    fn review_user_messages(&mut self) -> Vec<review::UserMessage>;

    /// 发起一次审查调用（独立 client；锁外 HTTP，可被「停止」打断）。`None` = 等待期间本轮已被停止，调用按未执行回送。
    fn run_review(&mut self, input: &review::ReviewInput) -> Option<review_gate::ReviewRun>;

    /// 记一次审查结论到**本回合共用的**熔断计数器（连续 3 次或最近 50 次里 10 次被拒）；父回合与子运行合并计数。
    fn review_record(&mut self, decision: review::Decision) -> Option<review::BreakerTrip>;

    /// 本回合的熔断是否已触发。
    fn review_tripped(&mut self) -> Option<review::BreakerTrip>;

    /// 预算判定（轮次 / token / 时间；交互路径只有轮次）。
    fn budget(&self, rounds: u32) -> BudgetVerdict;

    /// 预算触顶的收尾（交互 = `loop_max` 提示；子运行 = partial 收敛）。
    fn on_budget_exhausted(&mut self, reason: StopReason);

    /// 留存一条 JSONL 记录（交互 = 会话留存；子运行 = 审计流水）。
    fn persist(&mut self, record: serde_json::Value);

    /// 本轮是否已被请求停止。
    fn aborted(&self) -> bool;

    /// 运行中注入的**流式抢占**判据（change add-harness-steer-message-dec06，design §2.4）：
    /// 收件箱非空且用户未请求停止时为真。
    ///
    /// 它与 [`Self::aborted`] **共用同一处轮询点**（[`super::turn::TurnStreamSink`] 的
    /// `StreamSink::aborted`，SSE 读循环 / mock 分片节拍都只问那一个口）——MUST NOT 另起第二套
    /// 轮询或第二条收流路径。缺省 `false` = 不参与抢占的运行面（子运行 / 单测替身）。
    fn steer_preempt(&self) -> bool {
        false
    }

    /// Web 独立工作单元使用的同一取消事实源（拥有所有权，可跨阻塞 DNS / HTTP 轮询）。
    fn web_abort(&self) -> std::sync::Arc<dyn Fn() -> bool + Send + Sync>;

    fn vault_root(&self) -> &Path;

    fn ignore_policy(&self) -> &IgnorePolicy;

    /// 回合正常完成后的收尾钩子（交互 = 自动命名任务判定；子运行 = `None`）。
    fn after_turn(&mut self, user_text: &str) -> Option<TitleJob>;

    /// 压缩续聊的会话侧收尾（交互 = 轮换留存文件 + 重装系统上下文；子运行 = 只压内存态输入）。
    fn begin_compacted_session(&mut self, summary: &str) -> Result<CompactOutcome, CommandError>;

    /// 若该调用属于**并行编排**（`task`），启动它并返回句柄；`None` = 按普通工具串行执行。
    /// 交互上下文实现 `task` 的启动；子运行上下文永远 `None`（深度 1）。
    ///
    /// 对 `task` 调用**恒返回句柄**（包括被拒 / disabled 的调用）：拒绝也要产出一条与普通
    /// 工具同形的结果项，调用方不必为编排工具再写一条错误分支。
    fn orchestrate(&mut self, _call: &llm::ToolCall) -> Option<Box<dyn OrchestrationCall>> {
        None
    }

    /// 该运行是否允许执行这个工具（子运行的定义白名单；交互路径恒 true）。
    /// 执行层二次校验（design §8.2）用它挡住模型幻觉出的未声明工具名。
    fn tool_allowed(&self, _name: &str) -> bool {
        true
    }

    /// 调度工具端口（change add-cron-conversational-registration tasks 2.2）：交互上下文返回
    /// `turn::run_turn` 注入的端口；**交接契约槽位与子运行恒 `None`**——那些运行的注册表里
    /// 本来就没有三件调度工具。
    fn cron_port(&self) -> Option<std::sync::Arc<dyn crate::cron::CronPort>> {
        None
    }

    /// 落地位置回报端口（change add-cron-run-landing-dec22）：只有 cron 运行（含无人值守）返回
    /// Some；交互会话与子运行恒 None——那些运行的注册表里本来就没有该工具。
    fn landing_port(&self) -> Option<std::sync::Arc<dyn crate::cron::LandingPort>> {
        None
    }

    fn web_port(&self) -> Option<std::sync::Arc<dyn super::web::WebToolPort>> {
        None
    }

    /// 策略工具 `permissions_update` 是否对本次运行存在（change add-vault-permission-policy-dec12
    /// design §5.3）：**只有交互主会话**为 true——与 [`Self::cron_port`] 同口径，交接契约槽位
    /// （cron）与子运行恒 false，那些运行的注册表里本来就没有它。
    fn policy_tool_enabled(&self) -> bool {
        false
    }

    /// 本会话的读账本（写冲突检测的读时 hash 来源）；子运行 / 单测上下文缺省 `None`。
    fn read_ledger(&self) -> Option<super::tools::ReadLedger> {
        None
    }

    /// 用户回合开始（在 user 消息入队**之前**调用）：交互上下文借此把排队中的后台完成
    /// 通知并入本回合输入、取消待起唤醒并清零链计数（design §12.6.2）。
    fn begin_user_turn(&mut self) {}

    /// 一次 provider 请求的许可（design §12.3）：父会话自己的往返优先、子请求 FIFO。
    /// 返回的 guard 在 `complete` 期间持有，drop 即归还。缺省 None = 不受闸约束（单测替身）。
    fn request_permit(&self) -> Option<scheduler::RequestPermit> {
        None
    }

    /// 一轮 LLM 往返开始（`round` 从 1 起）：子运行据此发进度事件与计轮次。
    fn on_round(&mut self, _round: u32) {}

    /// 一轮往返的用量（`usage` 已累加进会话）：子运行据此累计段预算。
    fn on_round_usage(&mut self, _usage: &UsageDelta) {}

    /// 压缩调用自己的用量：计入段预算，但**不进任何模型桶**（design §7.5）。
    fn on_compact_usage(&mut self, _usage: &UsageDelta) {}

    /// LLM 错误（上下文超限压缩重试前的原始错误也走这里）：子运行据此分 `quota` / `error`。
    fn on_llm_error(&mut self, _error: &llm::TurnError) {}

    /// 上下文超限的压缩重试成功：显式撤销上一条错误（否则子运行会把已恢复的溢出误判为终态）。
    fn on_llm_error_recovered(&mut self) {}

    /// 一次工具调用的结果（执行后）：子运行据此计 `tool_calls` 与 `denied_calls`。
    fn on_tool_result(&mut self, _name: &str, _result: &serde_json::Value) {}

    /// 一轮助手文本（可能为空）：子运行据此保留「最后一条非空助手文本」作摘要。
    fn on_assistant_text(&mut self, _text: &str) {}

    /// mock 游标进度（design §18）：`parent_consumed` = 本回合父客户端已弹条数，
    /// `region_span` = fixture 声明的子运行区间长度，`script_len` = 脚本总条数。
    /// 真 provider 上下文不需要它；实现方只对 mock 生效。
    fn note_mock_progress(
        &mut self,
        _parent_consumed: usize,
        _region_span: usize,
        _script_len: Option<usize>,
    ) {
    }

    /// 本回合由子运行预分配 / 消费的 mock 条数（父会话游标回写时叠加，design §18）。
    fn external_mock_consumed(&self) -> usize {
        0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompactOutcome {
    Rotated,
    SkippedUnpublished,
}

/// 交互 / cron 槽位的上下文实现（design §2.2）：会话与事件都走既有 `Runtime` 协议，语义与
/// 回抽前逐字节一致。
pub struct SessionContext<'a> {
    sink: &'a dyn EventSink,
    /// 可跨线程持有的同一事件出口（子运行 / 自动唤醒回合在父回合结束后仍要发事件）。
    owned_sink: Option<std::sync::Arc<dyn EventSink>>,
    runtime: &'a Runtime,
    scope: &'a VaultScope,
    config: &'a HarnessConfig,
    /// 本回合的子代理定义快照（change add-harness-subagents design §4.1：每回合开头扫描一次，
    /// 回合内不回读磁盘，不做 watcher）。
    catalog: agents::AgentCatalog,
    /// 本会话的子运行中枢（父会话对象持有；本回合开始时把事件出口与配置快照同步进去）。
    hub: Option<std::sync::Arc<subagents::SubagentHub>>,
    /// 本回合运行契约的工具白名单（`RunSpec.tool_policy`）：构造时从 runtime 取一次。
    /// `None` = 交互路径（没有交接契约，暴露完整注册表）。
    tool_policy: Option<ToolPolicy>,
    /// 调度工具端口（change add-cron-conversational-registration）：由 `turn::run_turn` 注入，
    /// **只在交互路径**（`tool_policy = None`）对模型可见 / 可执行（[`Self::cron_port`] 的判据）。
    /// 单测直接构造上下文时缺省 `None`。
    cron: Option<std::sync::Arc<dyn crate::cron::CronPort>>,
    /// 落地位置回报端口（change add-cron-run-landing-dec22）：由 turn::run_turn 注入，只有
    /// cron 交接契约槽位（含无人值守）持有；交互路径与子运行缺省 None。
    landing: Option<std::sync::Arc<dyn crate::cron::LandingPort>>,
    /// 本次运行的用量累加器（change add-cron-hourly-schedule-dec21）：只有 cron 运行注入。每轮
    /// 往返与压缩调用的用量累加在这里，运行终态回执取走写进运行记录；交互路径与子运行缺省 None。
    usage_sink: Option<std::sync::Arc<std::sync::Mutex<crate::cron::RunUsage>>>,
    /// 本轮持有的全局并发名额（change harness-multisession-dec16）：等待批准期间让出、批准后续跑
    /// 优先重取。单测直接构造上下文时缺省 `None`（不占额度）。
    turn_slot: Option<std::sync::Arc<super::scheduler::TurnSlot>>,
    /// 验收构建（`acceptance-web` feature）的 Web 端口覆盖：普通构建没有这个字段，
    /// 生产装配始终从官方 provider 现建。只在合成 HTTP 集成测试里注入。
    #[cfg(feature = "acceptance-web")]
    web_port_override: Option<std::sync::Arc<dyn super::web::WebToolPort>>,
}

/// 回合取消的唯一事实源：主会话看 session 的停止标志，并在读到停止时广播给本回合起的子运行。
/// `aborted()`（工具循环）与 `web_abort()`（Web 独立工作单元）共用这一处判据。
fn session_aborted(
    runtime: &Runtime,
    scope: &VaultScope,
    hub: Option<&subagents::SubagentHub>,
) -> bool {
    let aborted = runtime
        .with_session(scope, |session| session.abort_requested())
        .unwrap_or(false);
    // 父回合停止是**广播**的（design §12.4）：本回合起的子运行在下一检查点收敛
    // `Aborted`。只在读到停止时同步一次，正常路径零开销。
    if aborted {
        if let Some(hub) = hub {
            hub.broadcast_abort();
        }
    }
    aborted
}

/// 压缩跨边界的子运行种子（M822）：模型桶 + 逐 run 终态汇总。新文件没有旧的 `subrun` sidecar，
/// 不落种的话压缩后恢复会让后台失败 / 部分结果重新显示成「运行中」。取值与 `rotate` 在同一把
/// 锁内完成（调用点），后台段收尾的 sidecar 不会插进种子与文件切换之间。
fn compact_subrun_seeds(session: &session::Session) -> (serde_json::Value, serde_json::Value) {
    (
        serde_json::to_value(session.subrun_usage()).unwrap_or_default(),
        serde_json::to_value(session.subrun_runs()).unwrap_or_default(),
    )
}

impl<'a> SessionContext<'a> {
    pub fn new(
        sink: &'a dyn EventSink,
        runtime: &'a Runtime,
        scope: &'a VaultScope,
        config: &'a HarnessConfig,
    ) -> Self {
        Self::new_with_owned_sink(sink, None, runtime, scope, config)
    }

    /// 生产入口（`turn::run_turn`）：除借用的 sink 外，再给一份可跨线程持有的同一出口。
    pub fn new_with_owned_sink(
        sink: &'a dyn EventSink,
        owned_sink: Option<std::sync::Arc<dyn EventSink>>,
        runtime: &'a Runtime,
        scope: &'a VaultScope,
        config: &'a HarnessConfig,
    ) -> Self {
        // 定义快照在回合开头取一次：磁盘改动下一回合生效；同一回合内的请求共用同一份清单，
        // 不会出现「同一回合前后定义不一致」。装载期 warning / 容量事件在扫描后落诊断日志。
        let catalog = agents::AgentCatalog::load(&scope.root, config);
        catalog.log_diagnostics();
        // 运行契约的工具白名单（change add-harness-subagents design §2.1）：`start_turn` 在
        // 拿到 busy 后把 `RunSpec.tool_policy` 挂到 runtime 上，本构造点读取一次。回合内
        // 工具集因此不随运行期状态变化漂移；交互路径没有契约 ⇒ `None`。
        let tool_policy = runtime.tool_policy(scope);
        // 中枢随父会话对象存亡：这里只做「取或建」并把本回合的事件出口 / 配置同步进去。
        let hub = runtime
            .with_session(scope, |session| {
                let token = session.subagent_token();
                session.ensure_subagent_hub(|| {
                    std::sync::Arc::new(subagents::SubagentHub::new(
                        runtime.clone(),
                        scope.clone(),
                        config.clone(),
                        token,
                    ))
                })
            })
            .ok();
        if let Some(hub) = &hub {
            hub.set_sink(owned_sink.clone());
            hub.set_config(config);
        }
        Self {
            sink,
            owned_sink,
            runtime,
            scope,
            config,
            catalog,
            hub,
            tool_policy,
            cron: None,
            landing: None,
            usage_sink: None,
            turn_slot: None,
            #[cfg(feature = "acceptance-web")]
            web_port_override: None,
        }
    }

    /// 验收构建专用：把合成 HTTP 端口交给本回合（只有 `acceptance-web` feature 下存在）。
    #[cfg(feature = "acceptance-web")]
    pub fn with_web_port_for_acceptance(
        mut self,
        port: std::sync::Arc<dyn super::web::WebToolPort>,
    ) -> Self {
        self.web_port_override = Some(port);
        self
    }

    /// 注入调度工具端口（`turn::run_turn` 的接线点）：交互路径持有一个，
    /// [`Self::cron_port`] 在交接契约槽位仍返回 `None`——可见面与可执行面共用一个判据。
    /// 挂上本轮的并发名额（`turn::run_turn_inner` 在取到名额后调用）。
    pub fn with_turn_slot(
        mut self,
        slot: Option<std::sync::Arc<super::scheduler::TurnSlot>>,
    ) -> Self {
        self.turn_slot = slot;
        self
    }

    pub fn with_cron_port(
        mut self,
        port: Option<std::sync::Arc<dyn crate::cron::CronPort>>,
    ) -> Self {
        self.cron = port;
        self
    }

    /// 注入落地位置回报端口（`turn::run_turn` 的接线点）：cron 交接契约槽位持有一个，
    /// 交互路径与子运行缺省 None。
    pub fn with_landing_port(
        mut self,
        port: Option<std::sync::Arc<dyn crate::cron::LandingPort>>,
    ) -> Self {
        self.landing = port;
        self
    }

    /// 注入本次运行的用量累加器（`turn::run_turn` 的接线点）：cron 运行持有一个，交互路径与
    /// 子运行缺省 None。
    pub fn with_usage_sink(
        mut self,
        sink: Option<std::sync::Arc<std::sync::Mutex<crate::cron::RunUsage>>>,
    ) -> Self {
        self.usage_sink = sink;
        self
    }

    /// 本回合是否**交互发送路径**（没有交接契约）：三件调度工具的唯一注册面。
    fn is_interactive(&self) -> bool {
        self.tool_policy.is_none()
    }
}

impl RunContext for SessionContext<'_> {
    fn with_session<R>(
        &mut self,
        f: impl FnOnce(&mut session::Session) -> R,
    ) -> Result<R, CommandError> {
        self.runtime.with_session(self.scope, f)
    }

    fn sink(&self) -> &dyn EventSink {
        self.sink
    }

    fn tool_definitions(&self) -> Vec<serde_json::Value> {
        let mut definitions = gate_tool_definitions(
            tools::definitions_with_subagents(&self.catalog),
            self.config.subagents.enabled,
        );
        // 三件调度工具只在**交互发送路径**追加（change add-cron-conversational-registration
        // design §2.2）：交接契约槽位（cron 定时 / 点击）与子运行拿到的定义里没有它们。
        if self.is_interactive() {
            definitions.push(super::plan::definition());
            definitions.extend(tools::cron_definitions());
            definitions.extend(tools::policy_definitions());
            definitions.extend(tools::settings_definitions());
            if self.config.web_access.is_valid_and_enabled() {
                definitions.extend(super::web::definitions());
            }
        } else {
            // 落地位置回报工具只在 cron 交接契约槽位注册（change add-cron-run-landing-dec22
            // design §3.3）：交互路径与子运行不进这里，白名单过滤后只有 cron 看得见它。
            definitions.push(tools::landing_definition());
        }
        filter_tool_definitions(definitions, self.tool_policy.as_ref())
    }

    fn cron_port(&self) -> Option<std::sync::Arc<dyn crate::cron::CronPort>> {
        if !self.is_interactive() {
            return None;
        }
        self.cron.clone()
    }

    fn landing_port(&self) -> Option<std::sync::Arc<dyn crate::cron::LandingPort>> {
        self.landing.clone()
    }

    fn on_round_usage(&mut self, usage: &UsageDelta) {
        if let Some(sink) = &self.usage_sink {
            if let Ok(mut total) = sink.lock() {
                total.add(usage.input_tokens, usage.output_tokens);
            }
        }
    }

    /// 压缩调用也是本次运行的模型调用：用量同样计入运行记录（不进任何模型桶的口径只服务
    /// 子运行的分桶读数）。
    fn on_compact_usage(&mut self, usage: &UsageDelta) {
        self.on_round_usage(usage);
    }

    fn policy_tool_enabled(&self) -> bool {
        self.is_interactive()
    }

    fn read_ledger(&self) -> Option<super::tools::ReadLedger> {
        self.runtime
            .with_session(self.scope, |session| session.read_ledger())
            .ok()
    }

    fn web_port(&self) -> Option<std::sync::Arc<dyn super::web::WebToolPort>> {
        #[cfg(feature = "acceptance-web")]
        if let Some(port) = &self.web_port_override {
            return Some(port.clone());
        }
        if !self.is_interactive()
            || (self.config.web_access.status == super::web::config::WebAccessConfigStatus::Valid
                && !self.config.web_access.enabled)
        {
            return None;
        }
        Some(std::sync::Arc::new(super::web::ConfiguredWebToolPort::new(
            self.config,
        )))
    }

    fn decide(&self, tool: &str, subject: &str, args: &serde_json::Value) -> permissions::Verdict {
        if super::web::operation(tool).is_some() {
            return permissions::decide_web(
                &self.config.web_access.origin_deny,
                tool,
                subject,
                self.config.web_access.approval,
            );
        }
        permissions::decide_for_vault(&self.scope.root, tool, subject, args)
    }

    fn review_user_messages(&mut self) -> Vec<review::UserMessage> {
        self.runtime
            .with_session(self.scope, |session| {
                review_gate::user_messages_of_session(session)
            })
            .unwrap_or_default()
    }

    fn run_review(&mut self, input: &review::ReviewInput) -> Option<review_gate::ReviewRun> {
        let rx = review_gate::spawn_review(
            self.runtime.clone(),
            self.scope.clone(),
            self.config.clone(),
            input.clone(),
        );
        review_gate::wait_review(&rx, &|| RunContext::aborted(self))
    }

    fn review_record(&mut self, decision: review::Decision) -> Option<review::BreakerTrip> {
        self.runtime
            .with_session(self.scope, |session| session.review_record(decision))
            .ok()
            .flatten()
    }

    fn review_tripped(&mut self) -> Option<review::BreakerTrip> {
        self.runtime
            .with_session(self.scope, |session| session.review_tripped())
            .ok()
            .flatten()
    }

    fn approval(
        &mut self,
        request: ApprovalRequest,
        rx: mpsc::Receiver<ApprovalSignal>,
    ) -> ApprovalOutcome {
        // 无人值守策略的短路与代码 / 文案同出一处（`reject_unavailable`）：正常调用方已在
        // 预览前短路（`gated_execute` 顶部），这里保留同一道判断作防御，语义与 master 等价。
        if let Some((code, message)) = self.reject_unavailable() {
            return ApprovalOutcome::Unavailable { code, message };
        }
        // 事件载荷的展示字段在请求被 park 前取出（park 取走所有权）；批准卡与事件同源。
        let tool = request.tool.clone();
        let diff = request.diff.clone();
        let argv = request.argv.clone();
        let purpose = request.purpose.clone();
        let reason = request.reason.clone();
        let cron_task = request.cron_task.clone();
        let policy_change = request.policy_change.clone();
        let web = request.web.clone();
        let escalate = request.escalate.clone();
        let id = match self.runtime.park_approval(self.scope, request) {
            Ok(id) => id,
            Err(error) => return ApprovalOutcome::Failed(error),
        };
        self.sink.emit(events::approval_request_full(
            &id,
            &tool,
            diff.as_deref(),
            argv.as_deref(),
            purpose.as_deref(),
            reason.as_ref(),
            None,
            cron_task.as_ref(),
            web.as_ref(),
            policy_change.as_ref(),
            escalate.as_ref(),
        ));
        // 未决批准项不自动超时通过：通道失效（会话重置 / vault 切换）⇒ 判过期，不执行。
        // 等待批准期间让出并发名额：两张没处理的批准卡不能把额度占满（design D4）。
        if let Some(slot) = &self.turn_slot {
            slot.park();
        }
        let outcome = match rx.recv() {
            Ok(ApprovalSignal::Decided(decision)) => ApprovalOutcome::Decided(decision),
            Ok(ApprovalSignal::Withdrawn) => ApprovalOutcome::Withdrawn,
            Err(_) => ApprovalOutcome::Stale,
        };
        // 批准后续跑：按「续跑优先」重新取名额；已被停止则不宣告排队、直接放弃（本轮正在收口）。
        // `resume=false` 时这个已批准的工具调用不占名额：它随本轮的停止检查点收口（不再执行），
        // 名额账与 `TurnSlot` 的 Drop 一致（已让出就不二次释放）。
        if let Some(slot) = self.turn_slot.clone() {
            let runtime = self.runtime;
            let scope = self.scope;
            let sink = self.sink;
            let queued = std::cell::Cell::new(false);
            let got = slot.resume(
                &|| {
                    runtime
                        .with_session(scope, |s| s.abort_requested())
                        .unwrap_or(true)
                },
                &|stats| {
                    queued.set(true);
                    sink.emit(events::turn_queued(stats, true));
                },
            );
            if got && queued.get() {
                sink.emit(events::turn_dequeued(slot.stats()));
            }
        }
        outcome
    }

    fn approval_policy(&self) -> ApprovalPolicy {
        if self.runtime.is_isolated() {
            ApprovalPolicy::RejectUnavailable
        } else {
            ApprovalPolicy::Interactive
        }
    }

    fn reject_unavailable(&mut self) -> Option<(String, String)> {
        if self.approval_policy() != ApprovalPolicy::RejectUnavailable {
            return None;
        }
        Some(unattended_rejection())
    }

    fn budget(&self, rounds: u32) -> BudgetVerdict {
        if rounds >= self.config.loop_max {
            BudgetVerdict::Exhausted(StopReason::Rounds)
        } else {
            BudgetVerdict::Continue
        }
    }

    fn on_budget_exhausted(&mut self, reason: StopReason) {
        // 交互路径只可能因轮次触顶；token / 时间是子运行的闸，由子上下文自己收尾。
        if reason != StopReason::Rounds {
            return;
        }
        let loop_max = self.config.loop_max;
        let text = format!(
            "已达到工具循环上限（{loop_max} 轮），本轮已停止。问题可能过大，建议开新会话后拆小提问。"
        );
        let _ = self.with_session(|session| {
            for item in session::assistant_item(&text, None) {
                session.push_input(item);
            }
            session.push_panel(PanelMessage {
                role: "assistant".into(),
                text: Some(text.clone()),
                summary: None,
                name: None,
                web_input: None,
                status: None,
                reasoning: None,
                decision: None,
                review: None,
                user_authored: false,
                ts: jsonl::unix_secs_now(),
            });
            session.jsonl().record(&serde_json::json!({
                "kind": "loop_max_reached",
                "loop_max": loop_max,
            }));
        });
        self.sink.emit(events::text_chunk(&text));
    }

    fn persist(&mut self, record: serde_json::Value) {
        let _ = self.with_session(|session| session.jsonl().record(&record));
    }

    fn aborted(&self) -> bool {
        session_aborted(self.runtime, self.scope, self.hub.as_deref())
    }

    /// 流式抢占判据（design §2.4）：收件箱非空**且**用户未请求停止——`abort_requested` 已置时
    /// steer MUST NOT 抢占、MUST NOT 撤销停止（裁决点 1）。
    fn steer_preempt(&self) -> bool {
        self.runtime
            .with_session(self.scope, |session| {
                session.steer_requested() && !session.abort_requested()
            })
            .unwrap_or(false)
    }
    fn web_abort(&self) -> std::sync::Arc<dyn Fn() -> bool + Send + Sync> {
        let runtime = self.runtime.clone();
        let scope = self.scope.clone();
        let hub = self.hub.clone();
        std::sync::Arc::new(move || session_aborted(&runtime, &scope, hub.as_deref()))
    }

    fn vault_root(&self) -> &Path {
        &self.scope.root
    }

    fn ignore_policy(&self) -> &IgnorePolicy {
        &self.scope.policy
    }

    fn after_turn(&mut self, user_text: &str) -> Option<TitleJob> {
        super::title::job_after_turn(self.runtime, self.scope, self.config, user_text)
    }

    fn orchestrate(&mut self, call: &llm::ToolCall) -> Option<Box<dyn OrchestrationCall>> {
        if call.name != "task" {
            return None;
        }
        let hub = self.hub.clone()?;
        Some(Box::new(subagents::start_task(
            &hub,
            self.config,
            &self.catalog,
            call,
            self.owned_sink.clone(),
        )))
    }

    fn begin_user_turn(&mut self) {
        // 无人值守槽位（cron）不参与自动唤醒与链计数（design §12.6.1）。
        if self.runtime.is_isolated() {
            return;
        }
        let Some(hub) = self.hub.clone() else {
            return;
        };
        if let Some(notice) = hub.begin_user_turn() {
            let _ = self.with_session(|session| {
                subagents::insert_notice_message(session, &notice.text, Some(&notice.batch_id))
            });
        }
    }

    fn request_permit(&self) -> Option<scheduler::RequestPermit> {
        // 预取的准入许可（change add-cron-cross-vault-run-dec21）：无人值守运行起跑前已按
        // `cron::UNATTENDED_PROVIDER_WAIT` 等到一枚，本运行的第一个 provider 请求消费它；没有
        // 预取许可（或已消费）时照常走闸。
        if let Some(permit) = self.runtime.take_initial_permit() {
            return Some(permit);
        }
        let priority = if self.runtime.is_isolated() {
            scheduler::RequestPriority::Child
        } else {
            scheduler::RequestPriority::Parent
        };
        Some(scheduler::acquire_provider_request(
            &self.config.provider,
            self.config.subagents.max_concurrent,
            priority,
        ))
    }

    fn note_mock_progress(
        &mut self,
        parent_consumed: usize,
        region_span: usize,
        script_len: Option<usize>,
    ) {
        if let Some(hub) = &self.hub {
            let base = self
                .runtime
                .with_session(self.scope, |session| session.mock_cursor())
                .unwrap_or(0);
            hub.note_mock_progress(base, parent_consumed, region_span, script_len);
        }
    }

    fn external_mock_consumed(&self) -> usize {
        self.hub
            .as_ref()
            .map(|hub| hub.external_mock_consumed())
            .unwrap_or(0)
    }

    fn begin_compacted_session(&mut self, summary: &str) -> Result<CompactOutcome, CommandError> {
        let can_rotate = self.runtime.with_session(self.scope, |session| {
            if session.jsonl().has_unpublished_history() {
                session.jsonl().try_publish_pending();
            }
            !session.jsonl().has_unpublished_history()
        })?;
        if !can_rotate {
            return Ok(CompactOutcome::SkippedUnpublished);
        }
        let context_section =
            self.with_session(|session| session.current_context().map(str::to_string))?;
        // 压缩是一次汇总调用，档位照会话现值；读数种子带压缩前的快照 + **清零**的累计器。
        let session_effort = self
            .with_session(|session| session.thinking_effort())
            .unwrap_or_default();
        let usage_snapshot = self
            .with_session(|session| session.usage())
            .unwrap_or_default();
        // 压缩前源会话的有效标题：新文件在 `session_open` 之后追加一条 `decision=inherit`
        // ——不继承的话新文件的首条用户消息是压缩模板文字，回落口径会把模板当会话名。
        let inherited_title = self
            .with_session(|session| session.title().map(str::to_string))
            .unwrap_or(None);
        let assembled = super::context::assemble_system(self.vault_root());
        let session_id = jsonl::new_session_id();
        let open = super::session_open_payload(
            self.scope,
            self.config,
            &assembled,
            &session_id,
            "compact",
            session_effort,
            super::OpenExtras {
                compact_summary: Some(summary),
                usage_seed: Some((usage_snapshot, session::CacheTotals::default())),
            },
        );
        let writer = jsonl::JsonlWriter::create(
            &session_id,
            &self.scope.vault_id,
            &open,
            self.runtime.persistence_reporter(self.scope),
        )?;
        let _ = self.with_session(|session| {
            let mut items = vec![session::user_item(&format!(
                "（此前会话已压缩为摘要，接着摘要继续）\n{summary}"
            ))];
            if let Some(section) = &context_section {
                items.push(session::user_item(section));
            }
            session.replace_input(items);
            session.push_panel(PanelMessage {
                role: "compact".into(),
                text: None,
                summary: Some(summary.to_string()),
                name: None,
                web_input: None,
                status: None,
                reasoning: None,
                decision: None,
                review: None,
                user_authored: false,
                ts: jsonl::unix_secs_now(),
            });
            // 文件边界即压缩留痕：压缩事件类（旧 compact kind）已废弃。
            session.rotate(assembled.text, writer);
            // 子运行分桶跨过压缩边界（change add-harness-subagents design §9.2）：新文件没有
            // 压缩前的 `subrun` sidecar，桶必须随 `session_open` 落种，否则这份会话再被恢复
            // 时分桶会归零（live 表挂在 Session 对象上不清零，留存不可推导即两套读数）。
            // 取值与 rotate 在同一把锁内完成——后台段收尾的 sidecar 不会插进种子与文件切换之间。
            let (buckets, runs) = compact_subrun_seeds(session);
            session.jsonl().update_pending_open(|open| {
                open["subrun_usage"] = buckets;
                open["subrun_runs"] = runs;
            });
            // 继承标题（design D7）：新文件 `session_open` 之后紧接 `inherit` 记录。
            if let Some(title) = &inherited_title {
                session
                    .jsonl()
                    .record(&super::title::inherit_payload(title));
                session.set_title(Some(title.clone()));
            }
        });
        self.sink.emit(events::compact(summary));
        // 继承标题也发一次 title 事件：面板先按 compact 重置视图，再应用续用的标题。
        if let Some(title) = &inherited_title {
            self.sink.emit(events::title(title));
        }
        Ok(CompactOutcome::Rotated)
    }
}

/// 无人值守运行里「需要问人」的调用的拒绝回送（code, message）：交互运行与子运行共用同一份文案。
/// 调用被当作拒绝，**运行继续**（旧口径是以 `approval_required` 中止整次运行）。
pub(crate) fn unattended_rejection() -> (String, String) {
    (
        "approval_unavailable".to_string(),
        "这是无人值守运行，没有人可以批准这次调用，已按拒绝处理（该动作没有执行）。请换一种不需要批准的做法，或在运行报告里说明这一步需要人来完成。".to_string(),
    )
}

/// 工具定义的 kill switch（`[harness.subagents].enabled`）：关闭时编排工具 `task` 不注册。
///
/// `task` 由 [`tools::definitions_with_subagents`] 按定义快照追加（`gate_tool_definitions`
/// 是**唯一**的关闭点——交互上下文与将来的子运行上下文都从这里取快照）。定义名是跨层契约
/// （`task` 工具名），MUST NOT 在别处再写一份过滤。
fn gate_tool_definitions(
    mut definitions: Vec<serde_json::Value>,
    enabled: bool,
) -> Vec<serde_json::Value> {
    if !enabled {
        definitions.retain(|definition| definition["name"] != "task");
    }
    definitions
}

/// 运行契约的工具白名单闸（`RunSpec.tool_policy.allow`，change add-harness-subagents
/// design §2.1）：白名单是闭集合，模型只看得见其中声明的工具。
///
/// `None` = 交互路径没有交接契约（完整注册表）；`Some` = 契约唯一真源——成员之外的注册表
/// 条目（包括按 `[harness.subagents].enabled` 刚注册的 `task`）一律不暴露。放行仍归权限管线，
/// 本函数只决定「可见」。
fn filter_tool_definitions(
    definitions: Vec<serde_json::Value>,
    policy: Option<&ToolPolicy>,
) -> Vec<serde_json::Value> {
    let Some(policy) = policy else {
        return definitions;
    };
    definitions
        .into_iter()
        .filter(|definition| {
            definition["name"]
                .as_str()
                .is_some_and(|name| policy.allow.iter().any(|allowed| allowed == name))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct NullSink;

    impl EventSink for NullSink {
        fn emit(&self, _payload: serde_json::Value) {}
    }

    /// 压缩携带逐 run 终态汇总（M822）：种子写进新文件后，再恢复（文件没有旧 sidecar）
    /// 必须得到同一份汇总——否则后台失败/部分结果会在压缩后恢复时变回「运行中」。
    #[test]
    fn compact_carries_subrun_run_seed() {
        let writer = jsonl::JsonlWriter::at_path(
            std::path::PathBuf::from("/tmp/lumir-m822-compact/x.jsonl"),
            &serde_json::json!({}),
        );
        let mut session = session::Session::new(
            std::path::PathBuf::from("/tmp/lumir-m822-compact"),
            "sys".into(),
            Vec::new(),
            crate::harness::thinking::ThinkingEffort::default(),
            writer,
        );
        session.record_subrun_run(session::SubrunRunSnapshot {
            run_id: "r1".into(),
            agent: "research".into(),
            description: "后台两段".into(),
            model: "mock-fast".into(),
            background: true,
            status: "failed".into(),
            stopped_by: None,
            rounds: 3,
            segments: 1,
            input_tokens: 10,
            cached_tokens: 2,
            output_tokens: 1,
            duration_ms: 900,
            tool_calls: 4,
        });
        let (_, runs) = compact_subrun_seeds(&session);
        assert_eq!(runs["r1"]["run_id"], "r1");
        assert_eq!(runs["r1"]["status"], "failed");
        assert_eq!(runs["r1"]["background"], true);
        let restored = session::subrun_runs_from_records(
            &[],
            session::subrun_runs_seed(&serde_json::json!({ "subrun_runs": runs })),
        );
        assert_eq!(restored, *session.subrun_runs());
    }

    /// `enabled=false` 时工具清单与既有 9 件基线**深度相等**（change design §2.2 的回归锚）：
    /// 回抽改变的唯一数据面是「工具定义来自上下文」，关闭子代理时必须逐字节回到旧清单。
    /// 区分度：`gate_tool_definitions` 不删除 `task` 时本用例在合成定义上必 FAIL（见下一条）。
    #[test]
    fn disabled_subagents_keep_the_eight_tool_baseline() {
        let root = std::env::temp_dir().join(format!("lumir-run-tools-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        // JSONL 落点走 XDG_CONFIG_HOME（REVIEW.md「测试污染真实环境」条：不写真实 ~/.config/lumir）。
        // 取进程级 XDG 锁并把 XDG 指到临时目录（drop 时先复原 env 再放锁，见 `crate::test_support`）。
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(root.join("xdg"));

        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-test-1".to_string(),
            session: None,
        };
        let mut config = crate::config::test_mock(Some("/tmp/fixture.json"));
        config.subagents.enabled = false;

        let runtime = Runtime::default();
        runtime.acquire_turn(&scope, &config).unwrap();
        let sink = NullSink;
        let ctx = SessionContext::new(&sink, &runtime, &scope, &config);
        // 交互路径 = 9 件 vault 工具（逐字节不变）+ 3 件调度工具 + 2 件 Web 工具（子代理关闭时 `task` 缺席）。
        let definitions = ctx.tool_definitions();
        assert_eq!(
            definitions[..tools::definitions().len()],
            tools::definitions()[..],
            "enabled=false 时 9 件 vault 清单必须逐字节不变"
        );
        assert_eq!(
            definitions.len(),
            tools::TOOL_NAMES.len()
                + 1 // update_plan（交互路径追加）
                + tools::CRON_TOOL_NAMES.len()
                + tools::policy_definitions().len()
                + tools::settings_definitions().len()
                + crate::harness::web::WEB_TOOL_NAMES.len()
        );
        let names: Vec<&str> = definitions
            .iter()
            .map(|definition| definition["name"].as_str().unwrap())
            .collect();
        for cron_tool in tools::CRON_TOOL_NAMES {
            assert!(
                names.contains(&cron_tool),
                "交互路径应注册 {cron_tool}：{names:?}"
            );
        }
        assert!(
            names.contains(&tools::POLICY_TOOL_NAME),
            "交互路径应注册策略工具：{names:?}"
        );
        assert!(
            !names.contains(&"task"),
            "子代理关闭时 task 必须缺席：{names:?}"
        );
        runtime.release_turn(&scope);
        let _ = std::fs::remove_dir_all(&root);
    }

    /// enabled=true 时编排工具 `task` 追加注册，描述里带定义快照的清单（内建 `explore` 恒在场，
    /// vault 级定义同回合可见）。
    #[test]
    fn enabled_subagents_register_task_with_the_catalog() {
        let root = std::env::temp_dir().join(format!("lumir-run-task-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(root.join("xdg"));

        let vault = root.join("vault");
        let agents = vault.join(".lumir").join("agents");
        std::fs::create_dir_all(&agents).unwrap();
        std::fs::write(
            agents.join("research.md"),
            "---\nname: research\ndescription: 调研任务\n---\n正文\n",
        )
        .unwrap();
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-test-2".to_string(),
            session: None,
        };
        let config = crate::config::test_mock(Some("/tmp/fixture.json"));
        assert!(config.subagents.enabled);

        let runtime = Runtime::default();
        runtime.acquire_turn(&scope, &config).unwrap();
        let sink = NullSink;
        let ctx = SessionContext::new(&sink, &runtime, &scope, &config);
        let definitions = ctx.tool_definitions();
        assert_eq!(
            definitions.len(),
            tools::definitions().len()
                + 1
                + 1 // update_plan（交互路径追加）
                + tools::CRON_TOOL_NAMES.len()
                + tools::policy_definitions().len()
                + tools::settings_definitions().len()
                + crate::harness::web::WEB_TOOL_NAMES.len()
        );
        let task = definitions
            .iter()
            .find(|definition| definition["name"] == "task")
            .expect("enabled=true 时 task 必须注册");
        let description = task["description"].as_str().unwrap();
        assert!(description.contains("可用子代理"), "{description}");
        assert!(description.contains("- explore："), "{description}");
        assert!(
            description.contains("- research：调研任务"),
            "{description}"
        );
        runtime.release_turn(&scope);
        let _ = std::fs::remove_dir_all(&root);
    }

    /// 运行契约的工具白名单是**唯一真源**（change add-harness-subagents design §2.1）：
    /// cron 交接声明 `tool_policy.allow` = 9 件 vault 工具（不含 `task`），即使
    /// `[harness.subagents].enabled=true`，`SessionContext::tool_definitions` 也不得暴露 `task`。
    ///
    /// 区分度：同配置下交互路径（无契约，见上一条用例）会注册 `task`——去掉白名单过滤后本
    /// 用例必 FAIL。断言直接取 `cron::handoff` 产出的契约值，而不是在测试里另抄一份 9 件表。
    #[test]
    fn cron_tool_policy_hides_task_even_when_subagents_enabled() {
        let root = std::env::temp_dir().join(format!("lumir-run-policy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(root.join("xdg"));

        let vault = root.join("vault");
        std::fs::create_dir_all(vault.join(".lumir").join("agents")).unwrap();
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-test-3".to_string(),
            session: None,
        };
        let config = crate::config::test_mock(Some("/tmp/fixture.json"));
        assert!(config.subagents.enabled);

        let task = crate::config::CronTask {
            id: "task-a".to_string(),
            name: "任务 A".to_string(),
            vault: vault.display().to_string(),
            at: "21:00".to_string(),
            days: crate::config::CronWeekday::ALL.to_vec(),
            every_hours: None,
            prompt: "synthetic prompt".to_string(),
            delivery: crate::config::DeliveryPolicy::RunThenNotify,
            session: crate::config::SessionShape::New,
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
        let scheduled = crate::cron::ScheduledTask {
            task: task.clone(),
            at_minutes: 0,
            vault_root: task.vault.clone(),
        };
        let handoff = crate::cron::handoff(&crate::cron::HandoffInput {
            scheduled: &scheduled,
            run_id: "run-1",
            trigger: crate::cron::Trigger::Timer,
            loop_max: 42,
            session_id: None,
        });

        let runtime = Runtime::default();
        runtime.acquire_turn(&scope, &config).unwrap();
        runtime.set_tool_policy(&scope, handoff.spec.tool_policy);
        let sink = NullSink;
        let ctx = SessionContext::new(&sink, &runtime, &scope, &config);
        let definitions = ctx.tool_definitions();
        let mut expected = tools::definitions();
        expected.push(tools::landing_definition());
        assert_eq!(
            definitions, expected,
            "cron 契约的 10 件白名单 = 9 件 vault 工具 + 落地回报工具"
        );
        assert!(
            definitions
                .iter()
                .any(|defined| defined["name"] == tools::LANDING_TOOL_NAME),
            "落地回报工具对 cron 运行可见：{definitions:?}"
        );
        assert!(
            !definitions.iter().any(|defined| defined["name"] == "task"),
            "契约未声明 task，无人值守运行不得看见委派工具"
        );
        assert!(
            !definitions.iter().any(|defined| tools::CRON_TOOL_NAMES
                .contains(&defined["name"].as_str().unwrap_or_default())),
            "交接契约槽位不得看见三件调度工具：{definitions:?}"
        );
        assert!(
            !definitions
                .iter()
                .any(|defined| defined["name"] == tools::POLICY_TOOL_NAME),
            "交接契约槽位不得看见策略工具：{definitions:?}"
        );

        // 白名单随 busy 一起撤销：下一轮交互发送回到完整注册表（task 与三件调度工具重新可见）。
        runtime.release_turn(&scope);
        assert!(runtime.tool_policy(&scope).is_none());
        let ctx = SessionContext::new(&sink, &runtime, &scope, &config);
        assert_eq!(
            ctx.tool_definitions().len(),
            tools::definitions().len()
                + 1
                + 1 // update_plan（交互路径追加）
                + tools::CRON_TOOL_NAMES.len()
                + tools::policy_definitions().len()
                + tools::settings_definitions().len()
                + crate::harness::web::WEB_TOOL_NAMES.len()
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    /// cron 无人值守运行的工作区事实（change add-harness-vault-workspace-list）：走**真实运行链**
    /// ——cron 交接契约（`cron::handoff`）→ `Runtime::isolated()`（生产同一构造）→
    /// `set_tool_policy` → `turn::run_turn_for`（同一循环入口，`SessionContext` 内部按
    /// `ctx.vault_root()` 建 `ToolContext`）→ 工具执行。不直接构造 `ToolContext`。
    ///
    /// 判据：system 含该 vault 的绝对根（工作区段）；`cli_run("pwd")` 的 stdout 是该 vault。
    #[test]
    fn cron_run_workspace_root_reaches_system_and_cli_run_cwd() {
        struct Collect(std::sync::Arc<std::sync::Mutex<Vec<serde_json::Value>>>);
        impl crate::harness::events::EventSink for Collect {
            fn emit(&self, payload: serde_json::Value) {
                self.0.lock().unwrap().push(payload);
            }
        }

        let root = std::env::temp_dir().join(format!(
            "lumir-run-cron-workspace-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(root.join("xdg"));

        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-cron-workspace".to_string(),
            session: None,
        };
        let config = crate::config::test_mock(Some("/tmp/fixture.json"));

        // 交接契约取真实值（工具白名单不另抄一份）：cron 的无人值守槽位就是这条 spec。
        let task = crate::config::CronTask {
            id: "task-ws".to_string(),
            name: "确认工作目录".to_string(),
            vault: vault.display().to_string(),
            at: "21:00".to_string(),
            days: crate::config::CronWeekday::ALL.to_vec(),
            every_hours: None,
            prompt: "确认工作目录".to_string(),
            delivery: crate::config::DeliveryPolicy::RunThenNotify,
            session: crate::config::SessionShape::New,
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
        let scheduled = crate::cron::ScheduledTask {
            task: task.clone(),
            at_minutes: 0,
            vault_root: task.vault.clone(),
        };
        let handoff = crate::cron::handoff(&crate::cron::HandoffInput {
            scheduled: &scheduled,
            run_id: "run-ws",
            trigger: crate::cron::Trigger::Timer,
            loop_max: 3,
            session_id: None,
        });

        let runtime = Runtime::isolated();
        runtime.acquire_turn(&scope, &config).unwrap();
        runtime.set_tool_policy(&scope, handoff.spec.tool_policy);
        let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = Collect(events.clone());
        let script = r#"{"responses":[
            {"text":"先确认工作目录。","tool_calls":[{"id":"c-ws","name":"cli_run","arguments":"{\"command\":\"pwd\",\"purpose\":\"确认无人值守运行的工作目录\"}"}]},
            {"text":"完成。"}
        ]}"#;
        let mut client =
            crate::harness::llm::MockClient::from_str(script, "cron-workspace").unwrap();
        crate::harness::turn::run_turn_for(
            &sink,
            &runtime,
            &scope,
            &config,
            "跑一次".to_string(),
            None,
            &mut client,
        );

        let system = runtime
            .with_session(&scope, |session| session.system().to_string())
            .expect("cron 运行应建出会话");
        assert!(system.contains("===== 工作区 ====="), "{system}");
        assert!(
            system.contains(&format!("Vault 绝对根路径：{}", vault.display())),
            "cron 的 system 必须含当前 vault 绝对根：{system}"
        );

        let snapshot = runtime.snapshot(&scope, &config);
        let pwd_output = snapshot
            .messages
            .iter()
            .filter(|message| message.role == "tool")
            .filter_map(|message| message.text.as_deref())
            .find(|text| text.contains("\"command\":\"pwd\""))
            .expect("cron 运行里应有一条 cli_run(pwd) 工具行")
            .to_string();
        // 子进程的 `PWD` 被显式同步为上下文根，`pwd`（逻辑模式）逐字节回显它——因此断言可以
        // 直接比 display 形态：cwd 与注入的绝对根是同一个字符串，不靠后缀猜测。
        assert!(
            pwd_output.contains(&format!("\"stdout\":\"{}\\n\"", vault.display())),
            "cron 的 pwd 必须逐字节等于当前 vault 根：{pwd_output}"
        );
        assert!(
            !pwd_output.contains("\"stdout\":\"/\\n\""),
            "cron 的 pwd 不得返回 /：{pwd_output}"
        );

        runtime.release_turn(&scope);
        let _ = events;
        let _ = std::fs::remove_dir_all(&root);
    }

    /// P1-1 回归（change add-cron-run-landing-dec22）：落地位置回报工具的可见面与可执行面由同一个
    /// 判据控制（spec harness「落地位置回报工具」）。cron 交接契约槽位（注入 landing 端口）里脚本化
    /// 调用 run_report_landing 必须走到执行臂、回报落盘；交互槽位（无 landing 端口）里同名调用回
    /// tool_unknown。走真实 turn 循环（run_turn_for_with_landing / run_turn_for），不是直接构造 ToolContext。
    #[test]
    fn landing_tool_executes_in_cron_slot_and_is_unknown_outside_it() {
        struct CollectPort(std::sync::Arc<std::sync::Mutex<Vec<crate::cron::LandingReport>>>);
        impl crate::cron::LandingPort for CollectPort {
            fn report(
                &self,
                root: &std::path::Path,
                path: &str,
                heading: Option<&str>,
                line: Option<u32>,
            ) -> Result<(), crate::cron::LandingError> {
                match crate::cron::validate_landing(root, path, heading, line) {
                    Ok(report) => {
                        self.0.lock().unwrap().push(report);
                        Ok(())
                    }
                    Err(error) => Err(error),
                }
            }
        }

        let root = std::env::temp_dir().join(format!("lumir-landing-turn-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("日志.md"), "# 标题\n正文").unwrap();
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(root.join("xdg"));

        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::write(vault.join("日志.md"), "# 标题\n正文").unwrap();
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-landing".to_string(),
            session: None,
        };
        let config = crate::config::test_mock(Some("/tmp/fixture.json"));

        let task = crate::config::CronTask {
            id: "task-land".to_string(),
            name: "落地任务".to_string(),
            vault: vault.display().to_string(),
            at: "21:00".to_string(),
            days: crate::config::CronWeekday::ALL.to_vec(),
            every_hours: None,
            prompt: "回报位置".to_string(),
            delivery: crate::config::DeliveryPolicy::RunThenNotify,
            session: crate::config::SessionShape::New,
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
        let scheduled = crate::cron::ScheduledTask {
            task: task.clone(),
            at_minutes: 0,
            vault_root: task.vault.clone(),
        };
        let handoff = crate::cron::handoff(&crate::cron::HandoffInput {
            scheduled: &scheduled,
            run_id: "run-land",
            trigger: crate::cron::Trigger::Timer,
            loop_max: 3,
            session_id: None,
        });

        // cron 槽位：注入 landing 端口 + 10 件白名单 → 脚本化调用被接受、回报落盘。
        let runtime = Runtime::isolated();
        runtime.acquire_turn(&scope, &config).unwrap();
        runtime.set_tool_policy(&scope, handoff.spec.tool_policy);
        let reports = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let port: std::sync::Arc<dyn crate::cron::LandingPort> =
            std::sync::Arc::new(CollectPort(reports.clone()));
        let script = r#"{"responses":[
            {"text":"运行完成。","tool_calls":[{"id":"land-1","name":"run_report_landing","arguments":"{\"path\":\"日志.md\",\"line\":3}"}]},
            {"text":"回报完成。"}
        ]}"#;
        let mut client = crate::harness::llm::MockClient::from_str(script, "landing-cron").unwrap();
        crate::harness::turn::run_turn_for_with_landing(
            &NullSink,
            &runtime,
            &scope,
            &config,
            "跑一次".to_string(),
            None,
            port,
            &mut client,
        );
        let accepted = reports.lock().unwrap();
        assert_eq!(
            accepted.len(),
            1,
            "cron 槽位里 run_report_landing 必须走到执行臂"
        );
        assert_eq!(accepted[0].path, "日志.md");
        runtime.release_turn(&scope);

        // 交互槽位：无 landing 端口 → 同名调用回 tool_unknown（走 run_turn_for，不注入端口）。
        let runtime2 = Runtime::isolated();
        runtime2.acquire_turn(&scope, &config).unwrap();
        let mut client2 =
            crate::harness::llm::MockClient::from_str(script, "landing-interactive").unwrap();
        crate::harness::turn::run_turn_for(
            &NullSink,
            &runtime2,
            &scope,
            &config,
            "跑一次".to_string(),
            None,
            &mut client2,
        );
        let snapshot = runtime2.snapshot(&scope, &config);
        let tool_unknown = snapshot.messages.iter().any(|message| {
            message.role == "tool"
                && message
                    .text
                    .as_deref()
                    .is_some_and(|text| text.contains("tool_unknown"))
        });
        assert!(
            tool_unknown,
            "交互槽位里 run_report_landing 必须回 tool_unknown：{snapshot:?}"
        );
        runtime2.release_turn(&scope);
        let _ = std::fs::remove_dir_all(&root);
    }

    /// 契约也承载「子集」：白名单之外的注册表条目一律不暴露（模型看不见未声明的工具）。
    #[test]
    fn tool_policy_filters_arbitrary_subsets() {
        let policy = ToolPolicy {
            allow: vec!["vault_read".to_string()],
        };
        let filtered = filter_tool_definitions(tools::definitions(), Some(&policy));
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0]["name"], "vault_read");
    }

    /// kill switch 对 `task` 真的生效：合成的 `task` 定义在关闭时被移除、打开时保留。
    #[test]
    fn disabled_subagents_drop_the_task_definition() {
        let task = serde_json::json!({"type": "function", "name": "task"});
        let mut definitions = tools::definitions();
        definitions.push(task.clone());

        let closed = gate_tool_definitions(definitions.clone(), false);
        assert_eq!(closed, tools::definitions(), "关闭时 task 必须缺席");
        assert!(!closed.iter().any(|defined| defined["name"] == "task"));

        let open = gate_tool_definitions(definitions, true);
        assert_eq!(open.len(), tools::definitions().len() + 1);
        assert_eq!(open.last(), Some(&task));
    }

    #[test]
    fn web_tool_registration_is_interactive_enabled_and_valid_only() {
        let root = std::env::temp_dir().join(format!(
            "lumir-run-web-registry-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(root.join("xdg"));
        let vault = root.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let scope = VaultScope {
            root: vault.clone(),
            policy: {
                let defaults = crate::config::VaultConfig::default();
                IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore)
            },
            vault_id: "vault-web-registry".to_string(),
            session: None,
        };
        let runtime = Runtime::default();
        let sink = NullSink;

        for (web_access, expected_definitions, expected_port) in [
            (
                crate::harness::web::config::WebAccessConfig::default(),
                true,
                true,
            ),
            (
                crate::harness::web::config::WebAccessConfig {
                    enabled: false,
                    ..Default::default()
                },
                false,
                false,
            ),
            (
                crate::harness::web::config::validate_web_access(Some(&serde_json::json!("on"))).0,
                false,
                true,
            ),
        ] {
            let mut config = crate::config::test_mock(Some("/tmp/fixture.json"));
            config.subagents.enabled = false;
            config.web_access = web_access;
            runtime.acquire_turn(&scope, &config).unwrap();
            let ctx = SessionContext::new(&sink, &runtime, &scope, &config);
            let definitions = ctx.tool_definitions();
            for name in crate::harness::web::WEB_TOOL_NAMES {
                assert_eq!(
                    definitions
                        .iter()
                        .any(|definition| definition["name"] == name),
                    expected_definitions,
                    "{definitions:?}"
                );
            }
            assert_eq!(ctx.web_port().is_some(), expected_port);
            runtime.release_turn(&scope);
        }

        let mut config = crate::config::test_mock(Some("/tmp/fixture.json"));
        config.web_access =
            crate::harness::web::config::validate_web_access(Some(&serde_json::json!(null))).0;
        runtime.acquire_turn(&scope, &config).unwrap();
        runtime.set_tool_policy(
            &scope,
            ToolPolicy {
                allow: tools::TOOL_NAMES.map(str::to_string).to_vec(),
            },
        );
        let ctx = SessionContext::new(&sink, &runtime, &scope, &config);
        let definitions = ctx.tool_definitions();
        for name in crate::harness::web::WEB_TOOL_NAMES {
            assert!(!tools::TOOL_NAMES.contains(&name));
            assert!(!definitions
                .iter()
                .any(|definition| definition["name"] == name));
        }
        assert!(ctx.web_port().is_none());
        runtime.release_turn(&scope);
        let _ = std::fs::remove_dir_all(&root);
    }
}
