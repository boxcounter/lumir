//! 批准闸（design §6-§7）：需要人确认的工具调用的挂起 / 采纳 / 拒绝。人的批准只对那一次调用有效。
//!
//! 一次一轮至多一个挂起请求：工具循环线程把请求（含回传通道）park 进会话后
//! 阻塞在 `rx.recv()` 上；`harness_approve` 按 id 找到请求、记录 JSONL、经通道发回决定。
//! **未决批准项不自动超时通过**——通道无超时，线程可以一直等（关 vault / 新会话 /
//! 进程退出才会让它失效）；唯一的主动收口是「停止本轮」（M348）：`request_abort`
//! 收回待决项并经通道发回 [`ApprovalSignal::Withdrawn`]，等待线程据此如实记
//! 「本轮已停止」，而不是混同「批准通道已关闭」。

use std::sync::mpsc::Sender;

use serde::Serialize;

use super::permissions::DecisionReason;

/// 批准请求的发起者（change add-harness-subagents design §8.3）：父会话自己的调用是
/// `Interactive`；子运行的调用带 agent / run_id / description，卡片据此点名发起者。
///
/// 形状是 internally tagged（`{"kind":"subrun","agent":…}`）——与 `ApprovalRequest.reason`
/// 同一种线格式，前端按 `kind` 分支。序列化只在事件与快照两条 UI 通道上使用。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ApprovalSource {
    /// 父会话自己的工具调用（既有形态）。
    Interactive,
    /// 子运行透传上来的批准卡。
    Subrun {
        agent: String,
        run_id: String,
        description: String,
    },
}

/// 面板发回的采纳 / 拒绝决定。
#[derive(Debug, Clone)]
pub struct ApprovalDecision {
    pub approved: bool,
    /// 拒绝原因（可选），随工具结果回送模型。
    pub reason: Option<String>,
}

/// 批准通道上的一次性信号：采纳 / 拒绝决定，或「本轮被停止」的收回。
#[derive(Debug)]
pub enum ApprovalSignal {
    Decided(ApprovalDecision),
    /// 用户停止了本轮：待决项随中断收回，调用未执行（M348）。
    Withdrawn,
}

/// 挂起中的批准请求（会话内一次一个）。
///
/// diff / argv 按工具给：写类附 diff，cli_run 附 argv。
/// revision 不在此携带：CAS 基准由 `gated_execute` 的闭包变量直通执行入口
/// （`preview.revision` → `execute_with_revision`），请求对象只承载面板可见
/// 的展示字段（diff/argv）与决定通道。
#[derive(Debug)]
pub struct ApprovalRequest {
    pub id: String,
    pub tool: String,
    /// 写工具的 unified diff 预览（vault_patch / vault_create）。
    pub diff: Option<String>,
    /// CLI 的完整 argv（cli_run）。
    pub argv: Option<Vec<String>>,
    /// 批准卡上展示的用途句（cli_run，design §3.4）；来源是
    /// [`super::tools::ApprovalPreview::purpose`]，事件与快照都从这里取（单一真源）。
    pub purpose: Option<String>,
    /// 判定依据（M459，change add-approval-decision-reason）：这次调用**为什么**进闸
    /// （`DecisionReason`，来自既有批准层或独立 Web 策略）。事件与快照两条 UI 通道都从这里取
    /// （单一真源）；`None` = 无依据可讲（旧载荷 / 未来新增的 Ask 层未标依据）。
    pub reason: Option<DecisionReason>,
    /// 定时任务预览（change add-cron-conversational-registration design §6.3）：`cron_task_create` /
    /// `cron_task_remove` 的五要素快照（`prompt` 全文只在这里出现，不进诊断日志）。
    /// 事件载荷键 `cron_task` 与 `PendingApprovalSnapshot.cron_task` 同源（都取自本字段）。
    pub cron_task: Option<serde_json::Value>,
    /// 策略变更预览（`permissions_update`，change add-vault-permission-policy-dec12 design §5.2）：
    /// 逐条「变更 + 效果」。事件载荷键 `policy_change` 与 `PendingApprovalSnapshot.policy_change`
    /// 同源同形（都取自本字段）。批准卡只有采纳 / 拒绝两个决策动作。
    pub policy_change: Option<serde_json::Value>,
    pub web: Option<super::web::output::WebApprovalPayload>,
    /// 提权申请（`cli_run` 的 `escalate` 入参原样：`{write_paths, justification}`）：批准卡逐条列出要额外写的路径。
    /// 事件载荷键 `escalate` 与 `PendingApprovalSnapshot.escalate` 同源同形。
    pub escalate: Option<serde_json::Value>,
    /// 发起者（design §8.3）：交互调用是 `Interactive`，子运行透传的请求带来源三件。
    pub source: ApprovalSource,
    /// 决定回传通道（harness_approve 发 Decided；停止本轮发 Withdrawn）。
    pub tx: Sender<ApprovalSignal>,
}

impl ApprovalRequest {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        tool: String,
        diff: Option<String>,
        argv: Option<Vec<String>>,
        purpose: Option<String>,
        reason: Option<DecisionReason>,
        tx: Sender<ApprovalSignal>,
    ) -> Self {
        Self {
            id: String::new(),
            tool,
            diff,
            argv,
            purpose,
            reason,
            cron_task: None,
            policy_change: None,
            web: None,
            escalate: None,
            source: ApprovalSource::Interactive,
            tx,
        }
    }

    pub fn with_id(mut self, id: String) -> Self {
        self.id = id;
        self
    }

    /// 附带定时任务预览（`cron_task_create` / `cron_task_remove` 的批准卡载荷）。
    pub fn with_cron_task(mut self, cron_task: Option<serde_json::Value>) -> Self {
        self.cron_task = cron_task;
        self
    }

    /// 附带策略变更预览（`permissions_update` 的批准卡载荷）。
    pub fn with_policy_change(mut self, policy_change: Option<serde_json::Value>) -> Self {
        self.policy_change = policy_change;
        self
    }

    /// 附带提权申请（带 `escalate` 的 `cli_run` 批准卡载荷）。
    pub fn with_escalate(mut self, escalate: Option<serde_json::Value>) -> Self {
        self.escalate = escalate;
        self
    }

    pub fn with_web(mut self, web: Option<super::web::output::WebApprovalPayload>) -> Self {
        self.web = web;
        self
    }

    /// 子运行透传的请求（design §8.3）：卡片点名发起者。
    pub fn with_source(mut self, source: ApprovalSource) -> Self {
        self.source = source;
        self
    }
}
