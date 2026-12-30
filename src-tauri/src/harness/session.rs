//! 会话：一个 vault 的内存态对话状态（design §2「会话边界」）。
//!
//! 一个会话同时维护两份视角：
//! - `input`：OpenAI Responses API 形状的消息项（`session::input_item` 构造），直接喂 LLM；
//! - `panel`：面板渲染模型（role: user/assistant/tool/compact + text/summary/name/status/ts），
//!   是 `harness_state` 快照的消息来源（m303 消费形状）。
//!
//! 两边随同一个动作一起更新，MUST NOT 各自漂移——面板上看到的与模型看到的永远是同一会话。

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::commands::CommandError;

use super::approval::{ApprovalDecision, ApprovalRequest, ApprovalSignal};
use super::attachments::DeliveryPart;
use super::jsonl::{JsonlWriter, PersistenceHealth};
use super::llm::{normalize_reasoning_item, Usage};
use super::permissions::DecisionReason;
use super::scheduler::AutoWakeSnapshot;
use super::subagents::SubagentHub;
use super::thinking::ThinkingEffort;
use super::title::TitleSchedule;

/// 面板消息（`harness_state` 快照 `messages[]` 的元素；m303 宽容解析，缺字段=空态）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct PanelMessage {
    /// user / assistant / tool / compact。
    pub role: String,
    /// 完整文本（user/assistant 的主内容）。
    /// **空时不序列化**（`skip_serializing_if`）——TS 侧按「可能缺席」读。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// 恢复重建的思考展示文本（M398）：仅当 wire 的 reasoning 回放项里取得到**明文**时带值
    /// （kimi 的 `encrypted_content` 项取不到 → 缺省，不伪造）。活会话的思考块由
    /// `reasoning_chunk` 事件驱动、不进面板记录——本字段只在恢复重建的面板消息上有值。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
    /// 摘要（compact 消息的压缩摘要，面板可展开）。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    /// 工具名（tool 消息）。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Web 工具调用的完整输入（query / URL）：与 live `started` 的参数摘要同一份 arguments，
    /// 但不截断。供恢复路径的默认行与「查看详情」使用——失败记录的 `summary` 是错误摘要，
    /// 不能当参数用。非 Web 工具 / 旧记录缺省，恢复端安全降级（MUST NOT 伪造）。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web_input: Option<super::web::output::PanelWebInput>,
    /// 执行状态：tool 消息的工具终态（done / denied / rejected / error）；
    /// assistant 消息的中断标注（"stopped" = 本轮被用户停止，面板 D383 徽标的数据源，M348）。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    /// 批准闸决定（tool 消息，M413）：进过批准闸的调用带「approved」/「rejected」——
    /// 「已采纳」可见性与免闸直执行的区分靠它（status 两者都是 done）。allow / deny 规则
    /// 路径没有批准动作，字段缺席。快照恢复路径从 JSONL 的 approval sidecar 回填。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decision: Option<String>,
    /// 审查模型的结论（tool 消息）：审查参与判定的调用带它（工具卡据此显示「已由审查模型放行 / 审查未通过」一行）。
    /// 与 `done` 事件的 `review` 键同源同形；没有审查参与的调用缺席。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub review: Option<PanelReview>,
    /// 这一行是**用户亲手发出**的消息（发送路径入队时置位；恢复时按 `USER_ORIGIN_FIELD` 来源标记重建）：审查模型的输入只认
    /// 它（评审 review-c-r1 P2-2）。压缩摘要、后台通知、恢复期重建出的摘要 user 行都不带它。仅后端内部使用，不上线。
    #[serde(skip)]
    #[ts(skip)]
    pub user_authored: bool,
    /// 消息入会话的时刻（UNIX 秒）；面板据它显示时间读数（0 = 无读数，前端不显示、不伪造）。
    // 打戳点是 `Session::push_panel` 的每个构造处，取时用 `super::jsonl::unix_secs_now`——
    // 与留存记录的 `ts` 同一取时点（两处各自取时会漂）。**恢复重建的消息**（M460）的戳不是
    // 当下时刻，而是留存**信封 ts** 沿记录序的归属值（`harness::restored_messages_ts`），
    // 归属不到记 0。
    // ts-rs 默认把 u64 映成 bigint，而 JSON.parse 出来的是 number：与 FsEntry::size 同处理。
    #[ts(type = "number")]
    pub ts: u64,
}

/// 审查模型对一次越界动作的结论（工具卡的审查行）：`decision` = `allow` / `deny`，`rationale` = 模型给的理由全文。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct PanelReview {
    pub decision: String,
    pub rationale: String,
}

/// 本回合缓存命中率的**成因标注**（M443，design §3.4）：仅针对最近一次往返，由后端一处判定
/// （前端 MUST NOT 自行猜成因）。序列化为 snake_case 字符串（`cold_start` / `block_dilution`），
/// 前端按值取文案（成因句落 hover 气泡，见 design §5.2）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CacheNote {
    /// 本回合 `cached_tokens == 0`：会话首个请求的典型冷启动；中途前缀缓存过期导致的零命中
    /// 落同一句（裁决点 3 的 A 案——用户问的是「为什么没命中」，两者同一解释）。
    ColdStart,
    /// 本回合新增 tokens 超过已缓存前缀的一半：大块新内容把命中率**算术摊薄**，非缓存失效。
    BlockDilution,
}

/// 面板用量读数（常驻控制行 ctx% / cache% 与其 hover 气泡的数据源）。
///
/// 本结构的**序列化**就是两条载体的读数键集合（M534）：`harness_state` 快照的 `usage` 与
/// `harness:event` 的 `usage` 事件同吃这一份 `Serialize`（[`super::events::usage`] 另加一个
/// 判别键 `type`）——加字段即两端同改，MUST NOT 让任一侧另列一份键清单（REVIEW.md 「同一语义两处真源」条；
/// 事件侧曾手列键、漏掉 M526 的绝对值键，live 气泡因此静默回落百分比形态）。
///
/// M443 起口径拆开：`ctx_pct` 仍是最近一次请求的值，cache 侧分**会话累计**（控制行主读数）
/// 与**单回合**（气泡辅读数）两个投影——两者是同一批计数器的两个投影，MUST NOT 各算各的
/// （design §2 的一致性原则）。
///
/// M526 起带绝对值字段（`input_tokens` / `cached_tokens[_session]` / `context_window`）：
/// hover 气泡的 tokens 读数由此出，数据不可得时前端走降级文案、MUST NOT 编造（`context_window`
/// 为 0 = 无上限值，前端不显示百分比与上限）。`has_usage` 是「有没有真读数」的判据——六键零值
/// 是缺省不是读数，从未发过请求的会话据它隐藏读数区（否则即「0% · 0%」虚报）。
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct UsageSnapshot {
    /// 上下文窗口已用 %（最近一次 input tokens ÷ 模型窗口，窗口来自配置 schema）。
    pub ctx_pct: f64,
    /// 会话累计命中率（`Σcached ÷ Σinput`，本逻辑会话内所有带 usage 的往返）——控制行主读数。
    pub cache_pct_session: f64,
    /// 最近一次往返的单回合命中率（`cached ÷ input`）——hover 气泡辅读数。
    pub cache_pct_turn: f64,
    /// 最近一次往返的缓存写入 tokens（provider 不提供时 0）。
    pub cache_write_tokens: u64,
    /// 本逻辑会话累计的缓存写入 tokens。
    pub cache_write_tokens_session: u64,
    /// 本回合的成因标注（无标注 = null）。
    pub cache_note: Option<CacheNote>,
    /// 最近一次往返的 input tokens（M526，气泡「上下文已用」绝对值）。
    pub input_tokens: u64,
    /// 最近一次往返的 cached tokens（M526，气泡「本回合缓存命中」绝对值）。
    pub cached_tokens: u64,
    /// 本逻辑会话累计 cached tokens（M526，气泡「会话累计命中」绝对值）。
    pub cached_tokens_session: u64,
    /// `ctx_pct` 的分母（M526：当时算读数用的模型上下文窗口；0 = 无上限值，前端降级）。
    pub context_window: u64,
    /// 是否已有带 usage 的往返（M526：false = 从未发过请求，读数区整体隐藏）。
    pub has_usage: bool,
}

/// 本逻辑会话的缓存计数累计器（design §3.2）：挂在 [`Session`] 上、只增不减；会话建立 /
/// 「新会话」重置 / 自动压缩开新逻辑会话各起一段（前两者是新建 `Session`，压缩是
/// [`Session::rotate`] 的就地清零）。**从历史恢复不是清零点**（M526）：以源会话留存的读数
/// 重算值为基底继续累计——恢复与压缩因此能把 `(快照, 累计器)` 灌进新会话 / 存进新文件首行。
///
/// M526 起随 `session_open` 落盘（恢复/压缩时作下一文件的读数种子）并可以灌回——`pub` 是
/// 留存重算（[`usage_from_records`]）与恢复路径的需要；累加与读数算法只在
/// [`Self::accumulate`] / [`Self::snapshot`] 两处，MUST NOT 另写一套。
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct CacheTotals {
    /// Σ input_tokens。
    pub input: u64,
    /// Σ cached_tokens。
    pub cached: u64,
    /// Σ cache_write_tokens。
    pub writes: u64,
    /// 带 usage 的往返计数（「有没有样本」的判据；`Σinput` 可能为 0 而样本非 0）。
    pub samples: u64,
}

impl CacheTotals {
    /// 累加一次往返（live 的 `record_usage` 与留存的 [`usage_from_records`] 重算共此一份）。
    fn accumulate(&mut self, usage: &Usage) {
        self.input += usage.input_tokens;
        self.cached += usage.cached_tokens;
        self.writes += usage.cache_write_tokens;
        self.samples += 1;
    }

    /// 由累计器 + 最近一次往返算出全部读数（读数算法的唯一产出点）：
    /// live、留存重算、恢复种子三处吃的是同一个值。
    fn snapshot(&self, usage: &Usage, window: u64) -> UsageSnapshot {
        let ctx_pct = if window == 0 {
            0.0
        } else {
            usage.input_tokens as f64 * 100.0 / window as f64
        };
        let cache_pct_turn = if usage.input_tokens == 0 {
            0.0
        } else {
            usage.cached_tokens as f64 * 100.0 / usage.input_tokens as f64
        };
        let cache_pct_session = if self.samples == 0 || self.input == 0 {
            0.0
        } else {
            self.cached as f64 * 100.0 / self.input as f64
        };
        UsageSnapshot {
            ctx_pct,
            cache_pct_session,
            cache_pct_turn,
            cache_write_tokens: usage.cache_write_tokens,
            cache_write_tokens_session: self.writes,
            cache_note: cache_note(usage),
            input_tokens: usage.input_tokens,
            cached_tokens: usage.cached_tokens,
            cached_tokens_session: self.cached,
            context_window: window,
            has_usage: self.samples > 0,
        }
    }
}

/// 本回合成因判定（后端唯一一处，design §3.4）：
///
/// 1. `cached == 0`（且 `input > 0`）→ [`CacheNote::ColdStart`]；
/// 2. 否则 `cached > 0` 且 `input − cached > cached ÷ 2`（等价于单回合命中率 < 66.7%）→
///    [`CacheNote::BlockDilution`]；
/// 3. 否则 `None`。
///
/// 阈值取「新增 > 已缓存前缀的一半」——落在 M438 实测的摊薄现场（input 12786 / cached 6400：
/// 新增 6386 > 3200），稳态（新增仅最后不完整块）不误报。MUST NOT 用「比上一回合低多少」
/// 一类相对判据（无基线、易抖动）。
fn cache_note(usage: &Usage) -> Option<CacheNote> {
    if usage.input_tokens == 0 {
        return None; // 无输入的往返谈不上命中率，不标注（input==0 边界）。
    }
    if usage.cached_tokens == 0 {
        return Some(CacheNote::ColdStart);
    }
    // 新增 > 已缓存的一半（整数口径与实数口径等价：cached 为偶数时 cached÷2 整除，
    // 为奇数时 floor 后 +1 恰是「> 半数」的最小整数）；saturating_sub 防 provider 报出
    // cached > input 的异常读数时下溢。
    if usage.input_tokens.saturating_sub(usage.cached_tokens) * 2 > usage.cached_tokens {
        return Some(CacheNote::BlockDilution);
    }
    None
}

/// 子运行用量桶（change add-harness-subagents design §9.1）：键 = **实际使用的模型 id**，
/// 每段收尾累加一次。父会话自己的 `ctx%` / cache% 只由父自己的往返计算，MUST NOT 掺入这里
/// 的数字——跨模型混算的百分比没有解释力。
///
/// `samples` / `segments`：前者是带 usage 的收尾段数（与 `CacheTotals::samples` 同口径），
/// 后者是子运行段数（resume 的每一段各加一）。live 侧的唯一累加点是
/// [`Session::record_subrun_usage`] / [`Session::mark_subrun_segment`]；恢复侧从父会话留存的
/// `subrun` sidecar 重算（[`subrun_usage_from_records`]），两者吃同一个 [`Self::accumulate`]
/// ——「live 分桶表 == 恢复重算分桶表」是这一处共享换来的，MUST NOT 两套求和。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SubrunUsage {
    pub input: u64,
    pub cached: u64,
    pub writes: u64,
    pub output: u64,
    pub samples: u64,
    pub segments: u64,
}

impl SubrunUsage {
    /// 累加一段收尾的用量（live 记账与留存重算共此一份）。
    fn accumulate(&mut self, usage: &Usage) {
        self.input += usage.input_tokens;
        self.cached += usage.cached_tokens;
        self.writes += usage.cache_write_tokens;
        self.output += usage.output_tokens;
        self.samples += 1;
    }
}

/// 从留存记录的 `usage` 块还原 [`Usage`]（恢复路径的重算输入）：`llm_response.usage` 的
/// wire 口径四键——input / cached 必填（缺了就不是一次可计的往返），output / cache_write
/// 缺省 0（`record_llm_response` 恒四键落盘，缺键只可能来自手工改过的文件，宽容不炸）。
fn usage_from_json(value: &serde_json::Value) -> Option<Usage> {
    let number = |key: &str| value[key].as_u64();
    Some(Usage {
        input_tokens: number("input_tokens")?,
        cached_tokens: number("cached_tokens")?,
        output_tokens: number("output_tokens").unwrap_or(0),
        cache_write_tokens: number("cache_write_tokens").unwrap_or(0),
    })
}

/// 从留存记录重算读数（恢复路径，M526）：`llm_request` / `llm_response` 严格交替成对，响应的
/// usage 归属其前一条请求——只有**会话轮次**（请求的 system == 会话 system）计入；压缩调用是
/// 内部汇总调用（system 是压缩指令），与 live 侧 `rotate` 清零累计的口径一致，MUST NOT 计入。
/// **`subrun` sidecar 也不计入这里**（它不是父会话的往返）：子运行用量走
/// [`subrun_usage_from_records`] 按模型分桶，父会话的 ctx% / cache% 因此不被子运行稀释。
///
/// `seed` = 源文件 `session_open` 落账的读数与累计（[`usage_seed`] 的解析产物）——链式恢复
/// （恢复出的会话再被恢复）时它是增量基底；旧文件无种子键 ⇒ 零值缺省。窗口取**当前**配置的
/// 声明值：读数是投影，分母随现配置（与 live 侧每轮现算同口径）。返回的 (快照, 累计器) 同值
/// 同源，由调用侧一并灌进新会话（[`Session::restore_usage`]）并落进新文件的首行。
pub fn usage_from_records(
    records: &[serde_json::Value],
    system: &str,
    window: u64,
    seed: (UsageSnapshot, CacheTotals),
) -> (UsageSnapshot, CacheTotals) {
    let mut totals = seed.1;
    let mut snapshot = seed.0;
    let mut conversation_pending = false;
    for record in records {
        match record["kind"].as_str() {
            Some("llm_request") => {
                conversation_pending = record["request"]["system"].as_str() == Some(system);
            }
            Some("llm_response") => {
                // 任何响应都消耗配对位（错误 / 空响应同样成对落盘）——防御形态不齐的文件。
                let conversation = conversation_pending;
                conversation_pending = false;
                if !conversation {
                    continue;
                }
                let Some(usage) = record.get("usage").and_then(usage_from_json) else {
                    continue;
                };
                totals.accumulate(&usage);
                snapshot = totals.snapshot(&usage, window);
            }
            _ => {}
        }
    }
    (snapshot, totals)
}

/// `session_open` 读数种子的宽容解析（M526）：恢复/压缩开新文件时随首行落账（`usage` +
/// `cache_totals` 两键），链式恢复从这里起算。旧文件无种子键 / 形状不符 ⇒ 零值缺省——重算
/// 只凭记录也能回到正确读数，种子只是让「会话累计」口径跨过文件边界不断档。
pub fn usage_seed(open: &serde_json::Value) -> (UsageSnapshot, CacheTotals) {
    let usage = open
        .get("usage")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default();
    let totals = open
        .get("cache_totals")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default();
    (usage, totals)
}

/// 父会话留存的 `subrun` sidecar 重算按模型分桶（change add-harness-subagents design §9.2）：
/// 每条记录归 `model` 桶、累加其 `usage` 块并计一段。与 live 侧共用 [`SubrunUsage::accumulate`]
/// ——求和与记录顺序无关，并行 run 的完成顺序因此不影响结果。
///
/// `seed` = 源文件 `session_open.subrun_usage` 的解析产物（[`subrun_usage_seed`]）：链式恢复
/// （恢复出的会话再被恢复）与压缩边界把此前的桶带过来；全新会话无该键 ⇒ 空表。
///
/// 不可归桶的记录（缺 `model`）**跳过但不炸**：手工改坏的文件不该让恢复失败。父会话自己的
/// `ctx%` / cache% 不经这里——`subrun` 记录不进 [`usage_from_records`] 的往返配对。
pub fn subrun_usage_from_records(
    records: &[serde_json::Value],
    seed: BTreeMap<String, SubrunUsage>,
) -> BTreeMap<String, SubrunUsage> {
    let mut buckets = seed;
    for record in records {
        if record["kind"].as_str() != Some("subrun") {
            continue;
        }
        let Some(model) = record["model"].as_str().filter(|model| !model.is_empty()) else {
            continue;
        };
        let usage = match record.get("usage") {
            Some(value) => usage_from_json(value).unwrap_or_default(),
            // 失败段 / 段前中止：`usage` 缺省按零值计（段的「存在」仍要计进 segments）。
            None => Usage::default(),
        };
        let bucket = buckets.entry(model.to_string()).or_default();
        bucket.accumulate(&usage);
        bucket.segments += 1;
    }
    buckets
}

/// 父会话留存的 `subrun` sidecar → 逐 run 汇总（M822）：与 live 侧 `record_subrun_run` 同一
/// 合并口径，恢复后的 `task` 行终态与 live 一致。
pub fn subrun_runs_from_records(
    records: &[serde_json::Value],
    seed: BTreeMap<String, SubrunRunSnapshot>,
) -> BTreeMap<String, SubrunRunSnapshot> {
    let mut runs = seed;
    for record in records {
        if record["kind"].as_str() != Some("subrun") {
            continue;
        }
        let Some(run_id) = record["run_id"].as_str().filter(|id| !id.is_empty()) else {
            continue;
        };
        let usage = record.get("usage").cloned().unwrap_or_default();
        let number =
            |key: &str| -> u64 { usage.get(key).and_then(|value| value.as_u64()).unwrap_or(0) };
        let segment = SubrunRunSnapshot {
            run_id: run_id.to_string(),
            agent: record["agent"].as_str().unwrap_or("").to_string(),
            description: record["description"].as_str().unwrap_or("").to_string(),
            model: record["model"].as_str().unwrap_or("").to_string(),
            background: record["background"].as_bool().unwrap_or(false),
            status: record["status"].as_str().unwrap_or("").to_string(),
            stopped_by: record["stopped_by"].as_str().map(str::to_string),
            rounds: record["rounds"].as_u64().unwrap_or(0) as u32,
            segments: record["segment"].as_u64().unwrap_or(0) as u32,
            input_tokens: number("input_tokens"),
            cached_tokens: number("cached_tokens"),
            output_tokens: number("output_tokens"),
            duration_ms: record["duration_ms"].as_u64().unwrap_or(0),
            tool_calls: record["tool_calls"].as_u64().unwrap_or(0) as u32,
        };
        runs.entry(run_id.to_string())
            .and_modify(|existing| existing.accumulate(segment.clone()))
            .or_insert(segment);
    }
    runs
}

/// `session_open.subrun_runs` 的宽容解析（链式恢复 / 压缩边界的种子）：键 = run id。
/// 与 [`subrun_usage_seed`] 同一纪律——缺键 / 形状不符 ⇒ 空表，重算只凭 sidecar 也能回到
/// 正确读数；种子只补「新文件没有旧 sidecar」的缺口（评审 P1-3）。
pub fn subrun_runs_seed(open: &serde_json::Value) -> BTreeMap<String, SubrunRunSnapshot> {
    open.get("subrun_runs")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default()
}

/// `session_open.subrun_usage` 的宽容解析（链式恢复 / 压缩边界的种子）：键 = 模型 id，
/// 值 = [`SubrunUsage`] 的序列化。缺键 / 形状不符 ⇒ 空表（重算只凭记录也能回到正确读数）。
pub fn subrun_usage_seed(open: &serde_json::Value) -> BTreeMap<String, SubrunUsage> {
    open.get("subrun_usage")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default()
}

impl StateSnapshot {
    /// 空态快照（无会话 / 未打开 vault）：面板宽容解析下全空即合法。
    /// `vault` 仍是当前 scope 的键——「这个空态属于哪个 vault」是快照准入判据的一半
    ///（M312：切 vault 之后回来的旧快照要按标识丢弃）。
    ///
    /// `thinking_supported` 由调用侧从配置 schema 现算（`HarnessConfig::effort_supported`，
    /// M373：能力表 = `providers.<id>.models` 的逐模型声明）：
    /// 无会话时档位是默认 High，但「这个 provider 能不能调」与有没有会话无关，空态也要给出
    /// 正确的能力标记，否则面板一打开 chip 会先亮后灰（M362）。
    pub fn empty(vault: &str, warn_ctx_pct: f64, thinking_supported: bool) -> Self {
        Self {
            vault: vault.to_string(),
            session_token: 0,
            messages: Vec::new(),
            usage: UsageSnapshot::default(),
            pending_approvals: Vec::new(),
            auto_wake: AutoWakeSnapshot::default(),
            subrun_usage: BTreeMap::new(),
            live_subruns: Vec::new(),
            plan: Vec::new(),
            subrun_runs: Vec::new(),
            warn_ctx_pct,
            in_flight: false,
            thinking: ThinkingState {
                level: ThinkingEffort::default(),
                supported: thinking_supported,
            },
            title: None,
            persistence: PersistenceHealth::default(),
            retry: None,
            pending_steer: Vec::new(),
            withdraw_target_panel: None,
            withdrawable: false,
        }
    }
}

/// 思考程度在快照里的读出面（面板思考 chip 的数据源，M362）。
///
/// 键集合与序列化同在 `harness_state` 的 `thinking` 字段里：`level` = 当前档位（会话内生效，
/// 新会话回到默认 High），`supported` = 当前 provider + model 是否支持程度调节
///（false ⇒ 前端置灰禁用 + hover 说明，Alex 2026-10-06 裁决点 2）。
#[derive(Debug, Clone, Copy, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ThinkingState {
    pub level: ThinkingEffort,
    pub supported: bool,
}

/// `harness_state` 返回的快照（键集合是 m303 消费形状的超集）。
#[derive(Debug, Clone, Serialize)]
pub struct StateSnapshot {
    /// 会话标识 = vault 根路径（M312）：面板据此丢弃「切走之后才回来的」旧快照
    /// （与 `harness:event` 的信封字段同源：都是 `VaultScope::key()`）。
    pub vault: String,
    /// 逻辑会话身份（MUST NOT 与 `subagent_token` 各造一份：它就是同一个会话对象令牌）。
    /// 新会话 / 从历史恢复 / app 重启会换新值；自动压缩换文件沿用。前端用它丢弃旧逻辑
    /// 会话的迟到 `persistence` 事件；`0` = 无会话（空态）。
    pub session_token: u64,
    pub messages: Vec<PanelMessage>,
    pub usage: UsageSnapshot,
    /// 呈现读：当前 vault 的会话是否**真的**有轮次在跑（change add-harness-activity-presence
    /// §4）。「终态已发、尚未释放」窗口里为 **false**——面板据此就地收口，MUST NOT 复活。
    /// 键恒在场（空态同形 `false`）；协议位 `busy` **不进快照**（它与界面状态在这个窗口里
    /// 恰好相反，同名会把下一位读者引向同一个错误）。
    pub in_flight: bool,
    /// 当前挂起的批准请求，按 ask 时间排序（change add-harness-subagents design §8.3：
    /// 并行时多个子运行可以同时等批准）。空表即「无待批」——单槽 `pending_approval`
    /// 字段已随本次迁移删除（快照字段一次迁净，不留旧键）。
    pub pending_approvals: Vec<PendingApprovalSnapshot>,
    /// 自动唤醒状态（design §12.6.3）：链计数 / 上限 / 触顶原因。面板据它渲染提示行。
    pub auto_wake: AutoWakeSnapshot,
    /// 子运行用量分桶（design §9.1）：键 = 模型 id。父会话读数不掺这些数字。
    pub subrun_usage: BTreeMap<String, SubrunUsage>,
    /// 在跑的子运行（change rework-harness-delegation-ux-nov02）：切回 vault 时前端据此重建
    /// 任务行与「停止」能力。**只含活动表里的 run**——切走期间已收尾的不在表里，因此不会被
    /// 复活成运行中；前台 run 的读数随每回合 progress 就地更新，段收尾后整项移除。
    pub live_subruns: Vec<LiveSubrunSnapshot>,
    /// 计划清单（change harness-plan-progress-dec16）：会话内存态，恒在场（空态 `[]`）。
    pub plan: Vec<super::plan::PlanItem>,
    /// 已收尾 run 的逐 run 汇总（M822）：恢复出的 `task` 行在启动信封之后收尾时，靠它对账
    /// 终态（信封里的 `status: running` 是后台调用当时的快照，不是结果）。按 `run_id` 合并
    /// 多段：rounds / steps / tokens / 段数 / 用时都是求和，status 取最近一段。
    pub subrun_runs: Vec<SubrunRunSnapshot>,
    /// 上下文用量警示阈值（面板警示条用，缺省 85）。
    pub warn_ctx_pct: f64,
    /// 思考程度档位与 provider 能力（面板思考 chip 的数据源，M362）。
    pub thinking: ThinkingState,
    /// 会话有效标题（change add-session-auto-naming，design D11）：无标题时**缺键**（前端按
    /// 「可能缺席」读并回落首条用户消息口径）。取值来自 [`super::jsonl::effective_title`] 的
    /// 同一读取口径（活会话是内存态的有效标题，恢复 / 列举从留存读）。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// 留存健康（change add-persistence-health-status-nov23）：两维 + `history_written`，
    /// 六键 + `history_gap` 三键恒在场（`StateSnapshot::empty` 同形）。取值来自会话持有的
    /// `JsonlWriter`（唯一写点与唯一上报点），快照与 `persistence` 事件同吃一份 `Serialize`。
    pub persistence: PersistenceHealth,
    /// 可重试的失败轮次（change add-harness-turn-retry-nov23 design §6.2）：`{"turn":N}`；
    /// 无失败 / 不可重试 / 非交互轮次时**缺键**。只暴露轮次标识——错误行是 live 面，快照
    /// 重建的是尾部通用动作行，不复制 code / message / 半截正文。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry: Option<RetrySnapshot>,
    /// 收件箱里尚未被轮首消费的运行中注入消息（change add-harness-steer-message-dec06）：
    /// 供中途接管与 webview 重载重放「待注入」气泡。MUST NOT 并进 `messages`——它还没进会话。
    /// 恒在场（空态同形 `[]`）。
    pub pending_steer: Vec<PendingSteerSnapshot>,
    /// 撤回目标在 `messages` 里的**面板下标**（评审 G1）：前端快照重绘后据此把撤回钮的宿主
    /// 指向那一条，而不是「最后一条 user 消息」。
    ///
    /// 缺这条时：收口转新一轮的批次有 ≥2 条待注入消息、而这批 `steer_consumed` 事件没被当前
    /// 视图观察到（webview 重载 / 中途接管 / 切 vault）时，前端只能落到「最后一条 user 消息」，
    /// 而后端目标是批次**第一条**——撤回钮挂错宿主，悬停预览少画批次前面的条目，点击后实际
    /// 删除范围比预览大（违反 delta「预览只描述实际可执行的撤回」）。
    ///
    /// 恒在场（空态 / 无合法撤回目标时为 `null`）。
    pub withdraw_target_panel: Option<usize>,
    /// 最近一条用户消息能否撤回：仅本进程发起的交互发送 / 重试轮、或恢复出来且本进程尚未跑过
    /// 任何轮时的恢复目标为 true；空会话、cron / 自动唤醒轮、没有来源标记的旧记录为 false。
    /// 面板据它决定最后一条用户消息是否挂撤回钮——**只做可见性**，真正的判定仍由撤回命令复跑
    /// （busy / 目标项 / 派生会话都要在动作时点重新校验）。恒在场（空态同形 `false`）。
    pub withdrawable: bool,
}

/// 在跑子运行的一行（`harness_state.live_subruns`，change rework-harness-delegation-ux-nov02）：
/// 前端切回 vault 时据此重建任务行。只含**活动表**里的 run；`elapsed_ms` 是本段的已运行时长
/// （resume 段不累计——跨段总时长不可由事件推出，不伪造）。
#[derive(Debug, Clone, Serialize)]
pub struct LiveSubrunSnapshot {
    pub run_id: String,
    pub agent: String,
    pub description: String,
    pub model: String,
    pub background: bool,
    /// 这是该 run 的第几段（resume 段 = 2、3…）。
    pub segment: u32,
    pub rounds: u32,
    pub tool_calls: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_tool: Option<String>,
    pub elapsed_ms: u64,
}

/// 已收尾子运行的逐 run 汇总（`harness_state.subrun_runs`，change
/// rework-harness-delegation-ux-nov02）：多段按 `run_id` 合并（rounds / steps / tokens / 段数 /
/// 用时求和，status 取最近一段）。恢复出的 `task` 行据此把「启动信封里的 running」对账成终态。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SubrunRunSnapshot {
    pub run_id: String,
    pub agent: String,
    pub description: String,
    pub model: String,
    /// 后台 run 的终态行在切回 / 重载后仍要「保留到用户确认」；前台异常只在对话流里。
    /// 旧种子缺键按 false（前台）解析——宁可少留一行，也不把前台失败误报成后台待确认。
    #[serde(default)]
    pub background: bool,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stopped_by: Option<String>,
    pub rounds: u32,
    pub segments: u32,
    pub input_tokens: u64,
    pub cached_tokens: u64,
    pub output_tokens: u64,
    pub duration_ms: u64,
    pub tool_calls: u32,
}

impl SubrunRunSnapshot {
    /// 段收尾时就地合并（同一 run 的多段累加；status / 模型取最近一段）。
    pub fn accumulate(&mut self, segment: SubrunRunSnapshot) {
        self.agent = segment.agent;
        self.description = segment.description;
        self.model = segment.model;
        self.background = segment.background;
        self.status = segment.status;
        self.stopped_by = segment.stopped_by;
        self.rounds = self.rounds.saturating_add(segment.rounds);
        self.segments = self.segments.max(segment.segments);
        self.input_tokens = self.input_tokens.saturating_add(segment.input_tokens);
        self.cached_tokens = self.cached_tokens.saturating_add(segment.cached_tokens);
        self.output_tokens = self.output_tokens.saturating_add(segment.output_tokens);
        self.duration_ms = self.duration_ms.saturating_add(segment.duration_ms);
        self.tool_calls = self.tool_calls.saturating_add(segment.tool_calls);
    }
}

/// 面板可见的批准请求摘要（不含通道 sender）。
#[derive(Debug, Clone, Serialize)]
pub struct PendingApprovalSnapshot {
    pub id: String,
    pub tool: String,
    /// 写工具的 unified diff 预览（无则缺省）。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diff: Option<String>,
    /// CLI 的完整 argv（无则缺省）。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub argv: Option<Vec<String>>,
    /// 批准卡上展示的用途句（cli_run，design §3.4；无则缺省）。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub purpose: Option<String>,
    /// 判定依据（M459）：这次调用为什么进闸——面板批准卡「判定依据」行的数据源。与
    /// `harness:event` 的 `approval_request.reason` 同源同形（都取自 `ApprovalRequest.reason`）；
    /// 无则缺省（旧载荷 / 自动放行的层）。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<DecisionReason>,
    /// 定时任务预览（change add-cron-conversational-registration design §6.3）：与
    /// `approval_request.cron_task` 同源同形（都取自 `ApprovalRequest.cron_task`）。无则缺省。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cron_task: Option<serde_json::Value>,
    /// 策略变更预览（`permissions_update`）：与 `approval_request.policy_change` 同源同形。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub policy_change: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web: Option<super::web::output::WebApprovalPayload>,
    /// 提权申请（`cli_run` 的 `escalate`）：与 `approval_request.escalate` 同源同形。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub escalate: Option<serde_json::Value>,
    /// 发起者（change add-harness-subagents design §8.3）：父会话自己的调用恒 `Interactive`，
    /// 子运行透传的请求带 agent / run_id / description。
    pub source: super::approval::ApprovalSource,
}

impl PendingApprovalSnapshot {
    pub fn from_request(r: &ApprovalRequest) -> Self {
        Self {
            id: r.id.clone(),
            tool: r.tool.clone(),
            diff: r.diff.clone(),
            argv: r.argv.clone(),
            purpose: r.purpose.clone(),
            reason: r.reason.clone(),
            cron_task: r.cron_task.clone(),
            policy_change: r.policy_change.clone(),
            web: r.web.clone(),
            escalate: r.escalate.clone(),
            source: r.source.clone(),
        }
    }
}

/// `harness_resume_session` 的返回（ts-rs 导出；前端恢复 UI mission 的消费形状）：
/// 查看阶段只重建内存会话；session id 是未发布或已发布的恢复身份，
/// `switched=false` 时前端不得重放返回消息。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SessionResumeInfo {
    /// 当前或未发布的恢复身份；首次真实请求前不保证对应文件已存在。
    pub session_id: String,
    /// 新逻辑会话的身份（后端 `Session::subagent_token`）：前端据此把恢复期间先到的
    /// `persistence` 事件归到新会话，并丢弃旧会话的迟到事件。u64 → number 与 `ts` 同处理。
    #[ts(type = "number")]
    pub session_token: u64,
    /// 灌回的 LLM 侧历史条数（`input` 项数）：源文件最后一条会话轮次 llm_request 的
    /// messages，加末尾未入请求的 llm_response 折叠项（design §6.2 第 4 步——reasoning
    /// 回放项 + assistant 消息 + 悬空的 function_call 项）；空会话恢复为 0。
    pub restored_items: usize,
    /// 面板重建用的渲染消息（M398，design §6.2「面板（transcript）从灌回的 input 重建」）：
    /// 把灌回的 input 项按序映射成面板视角的 user / assistant / tool 消息（reasoning 明文
    /// 挂在紧随其后的 assistant 消息上），新会话的 `panel` 与之一致（同一份重建结果的副本，
    /// 快照恢复与本次返回因此不会漂）。前端据此一次重放、不必再拉 `harness_state`。
    pub messages: Vec<PanelMessage>,
    /// 是否真正替换了当前会话；false 表示当前文件直切或同源 pending 复用。
    pub switched: bool,
    /// 恢复出的会话是否可撤回最近一条用户消息（change withdraw-restored-user-message-nov27）。
    /// 恢复流程不重取 `harness_state`，撤回钮的可见性因此要随回执一起回来——取值与快照
    /// `withdrawable` 同一判据（`Session::withdrawable`）。恒在场；`switched=false` 时是当前
    /// 会话的读数（前端不重放消息，但可见性仍以它为准）。
    pub withdrawable: bool,
}

/// 被撤回的用户消息在 composer 侧的重建素材（change add-harness-message-withdraw-nov26）。
///
/// `text` 是**序列化文本**（与 `PanelMessage.text` / `parseQuoteMessage` 的输入同形：
/// `<quote>` / `<msg-quote>` / `<image …/>` 块按原交错保留），自动注入的「当前编辑器上下文」
/// 节已由后端剥掉——前端不复制注入形态的字面量。`skills` 是显式 Skill 名（来自用户消息项上
/// 的 `lumir_skill` part）：正文属注入内容，MUST NOT 回到 composer。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct WithdrawnComposer {
    pub text: String,
    pub skills: Vec<String>,
}

/// `harness_withdraw` 的返回（ts-rs 导出）。
///
/// 两段式确认：`needs_confirmation=true` 表示**什么都没做**——只回执本轮已执行的工具名，
/// 前端据此出二次确认；用户确认后用 `confirm=true` 再调一次（届时全部校验与派生检测重新
/// 复跑，不信任第一次的读数）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct WithdrawOutcome {
    pub needs_confirmation: bool,
    /// 被撤回那一轮里出现过的 `function_call` 工具名（去重，按出现序）。非空即「可能已产生
    /// 副作用」——撤回不回滚它们，文案必须如实列出。
    pub tool_names: Vec<String>,
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub info: Option<SessionWithdrawInfo>,
}

/// 一次成功的撤回：B 的身份与面板重放素材（形状参照 [`SessionResumeInfo`]）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SessionWithdrawInfo {
    /// 新逻辑会话 B 的 id（已发布，文件在场）。
    pub session_id: String,
    /// B 的会话令牌：前端据此作废旧会话的迟到 `persistence` 事件。
    #[ts(type = "number")]
    pub session_token: u64,
    /// B 的面板消息（撤回点之前的全部历史），前端一次重放。
    pub messages: Vec<PanelMessage>,
    /// composer 重建素材（原文 + 显式 Skill 名）。
    pub withdrawn: WithdrawnComposer,
    /// 继承的有效标题（源会话有标题时）；无则缺键，前端回落首条用户消息口径。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// 与 `harness_list_sessions` 同一口径的首条用户消息文本（B 的种子前缀），供标题栏 /
    /// 会话名即时刷新，不必再拉一次清单。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_user_text: Option<String>,
}

/// `harness_list_sessions` 的元素（ts-rs 导出；前端会话选择器的消费形状）：
/// 一份本 vault 留存会话的摘要。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SessionSummary {
    /// 留存文件名去 `.jsonl`（`sessions/<vault 稳定 id>/<session_id>.jsonl`）；也是恢复命令的入参。
    pub session_id: String,
    /// 文件内第一条 `llm_request` 的首条 user 消息的**原始提问段**——自动注入的
    /// 「当前编辑器上下文」节已由后端剥除（`turn.rs` 的 `strip_context_section`；注入形态的
    /// 单一真源在那里）；未截断——会话名「约 20 字」的截断规则在前端。该会话还没有用户消息时为 None。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_user_text: Option<String>,
    /// 首行 `session_open` 信封的 UNIX 秒（会话建立时刻）；缺 ts 的历史文件为 None。
    // ts-rs 默认把 u64 映成 bigint，而 JSON.parse 出来的是 number：与 `PanelMessage::ts`
    // 同处理。
    #[ts(optional)]
    #[ts(type = "number")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ts: Option<u64>,
    /// 会话有效标题（change add-session-auto-naming，design D11）：`jsonl::effective_title`
    /// 的读数；无 `session_title` 记录的旧文件为**缺键**（前端回落首条用户消息口径）。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// 该文件的最后活动时间（change rank-harness-sessions-by-last-activity-nov23，design §2.2）：
    /// 自身与 `session_open.restored_from` 祖先链上 `llm_request` / `llm_response` 信封 ts 的
    /// 最大值；链上没有任何轮次时回落链上最早的首行信封 ts。None = 无任何可信时间——
    /// 排序置后、界面不显示时间格（MUST NOT 用 id 前缀或其它派生值伪造）。
    // ts-rs 默认把 u64 映成 bigint：与 `ts` 同处理（JSON.parse 出来是 number）。
    #[ts(optional)]
    #[ts(type = "number")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_activity_ts: Option<u64>,
    /// 驻留会话的逻辑令牌（change harness-multisession-dec16）：该行对应一个仍在内存里的会话
    /// （当前或后台）时带值；前端据此把清单行对上活动记录、点击时按令牌切换而不是走恢复。
    /// 文件尚未发布的在途 / 排队会话以 `live-<令牌>` 作 `session_id` 出现（design D5）。
    #[ts(optional)]
    #[ts(type = "number")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_token: Option<u64>,
    /// 驻留会话此刻是否有轮次在途 / 排队 / 待批（重载后前端账本对账用；非驻留行缺键）。
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub busy: Option<bool>,
    /// 驻留会话的待批项数（同上；缺键 = 0）。
    #[ts(optional)]
    #[ts(type = "number")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waiting: Option<u64>,
}

/// 程序性中止的原因（change add-cron-runtime-daemon §3.5）：`code` 进诊断事件与回执
///（现行：审查熔断 `harness_review_breaker`；旧的无人值守 `approval_required` 已退役——无人可批的调用按拒绝回送、运行继续），
/// `message` 是人话说明。
#[derive(Debug, Clone)]
pub struct StopReason {
    pub code: &'static str,
    pub message: String,
}

/// 会话级轮次状态（change add-harness-activity-presence §4）。
///
/// 它把今天的一位 `busy` 拆成「轮次在跑」与「终态已发、会话尚未释放」两档——前端靠本地
/// 记忆分不出这两者（design §4 的两条反例：终态在离开期间被事件过滤、终态后释放前的发送
/// 被拒），所以真值只能在这里。
///
/// 两个读口由**同一个状态**派生，MUST NOT 各存一份：
/// - 协议读 [`Session::is_busy`]（`phase != Idle`）：语义逐字等于升级前的 `busy`，
///   六个既有读点（`acquire_turn` / `new_session` / `request_abort` / `session_busy` /
///   子运行 `parent_busy` 与唤醒合并 / 标题任务）不受影响；
/// - 呈现读 [`Session::in_flight`]（仅 `Running`）：进 `harness_state` 快照的 `in_flight`。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnPhase {
    /// 没有轮次。
    Idle,
    /// 轮次在跑、终态未发。
    Running,
    /// 终态已发、`release_turn` 尚未执行：协议上仍占用，界面已不在途。
    Finishing,
}

/// 一次仍可重试的失败（change add-harness-turn-retry-nov23 design §4.1）。
///
/// 只保留三个字段，各自有消费者：`turn`（动作绑定 + 世代守卫）、`input_len`（廉价二道保险：
/// 失败到重试之间 `input` 长度变了就说明历史被改过）、`user_text`（重试成功后的会话自动命名
/// ——「首轮 / 5 轮节奏」不因一次失败而永久跳过）。`code` / `http_status` / `round` /
/// `tools_executed` 无消费者，不设。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FailedTurn {
    /// 失败时的 `turn_seq`。
    pub turn: u64,
    /// 失败时 `session.input` 的长度。
    pub input_len: usize,
    /// 本轮用户提问原文段（已剥掉自动注入的编辑器上下文节）。
    pub user_text: String,
}

/// `harness_state.retry` 的载荷（change add-harness-turn-retry-nov23 design §6.2）：
/// 只暴露轮次标识，不暴露 code / message / 半截正文——错误行是 live 面，快照重建的是尾部
/// 的通用动作行。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct RetrySnapshot {
    pub turn: u64,
}

/// 进程级「恢复源占用」表与栅栏（change add-harness-message-withdraw-nov26）。
///
/// 为什么需要跨 Runtime：无人值守 cron 跑在独立 `Runtime` 上，它的专用会话经 `resume_session`
/// 恢复——**恢复是惰性发布**（首条真实请求才落盘）。若交互侧撤回只扫盘上文件，独立 Runtime 可以
/// 先读完 A、撤回扫描看不到尚未发布的派生、撤回删掉 A，随后该 Runtime 仍发布携带被撤回上下文的
/// 派生文件。这里把「登记恢复 + 读取 A」与「检查派生 + 删除 A」放进同一把栅栏锁，二者线性化：
/// - 恢复先登记 ⇒ 撤回看到占用，拒绝；
/// - 撤回先删 A ⇒ 恢复随后读取失败，派生无从产生。
///
/// 占用挂在恢复出的 `Session` 上（[`ResumeClaim`]）：会话被丢弃（新会话 / 换会话 / 运行结束）
/// 即释放；发布之后即使占用仍在也不放宽撤回——盘上的派生文件已由扫描拦住，这里只多一层保守。
static RESUME_FENCE: Mutex<()> = Mutex::new(());
static RESUME_CLAIMS: LazyLock<Mutex<HashMap<String, usize>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// 撤回侧持有：从「检查占用 / 扫描派生」到「删除 A」的整段必须与恢复登记互斥。
pub(crate) fn lock_resume_fence() -> MutexGuard<'static, ()> {
    RESUME_FENCE.lock().unwrap_or_else(|e| e.into_inner())
}

/// 当前有多少个会话正在从 `source` 恢复（未发布的也算）。
pub(crate) fn resume_claim_count(source: &str) -> usize {
    RESUME_CLAIMS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(source)
        .copied()
        .unwrap_or(0)
}

/// 登记一次「从 `source` 恢复」的占用（在读取源文件**之前**调用）。
pub(crate) fn claim_resume(source: &str) -> ResumeClaim {
    let _fence = lock_resume_fence();
    *RESUME_CLAIMS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(source.to_string())
        .or_insert(0) += 1;
    ResumeClaim {
        source: source.to_string(),
    }
}

/// 恢复占用的生命周期令牌：随恢复出的 `Session` 存亡。释放只取占用表锁、**不取栅栏**
/// （撤回持有栅栏时会 drop 旧会话；这里再取栅栏会自锁）。
pub(crate) struct ResumeClaim {
    source: String,
}

impl Drop for ResumeClaim {
    fn drop(&mut self) {
        let mut claims = RESUME_CLAIMS.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(count) = claims.get_mut(&self.source) {
            *count = count.saturating_sub(1);
            if *count == 0 {
                claims.remove(&self.source);
            }
        }
    }
}

/// 撤回目标（change add-harness-message-withdraw-nov26）：最近一次交互用户消息在两份视角里的
/// 下标。两份视角同一次入队产生，撤回按它们同时截断——MUST NOT 各用各的反推口径（那正是
/// 「通知被当成用户消息」的入口）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WithdrawTarget {
    /// `Session.input` 里的下标（该 user 项的入队位置）。
    pub input: usize,
    /// `Session.panel` 里的下标（同一消息的 user 行；痕迹行紧随其后）。
    pub panel: usize,
}

/// 撤回目标的来源（change withdraw-restored-user-message-nov27）。
///
/// 两个来源互斥且优先级固定：本进程跑过任何轮之后只看轮次来源（恢复目标 MUST NOT 复活）；
/// 只有「恢复出来、本进程尚未跑过任何轮」时才用恢复期重建的目标。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WithdrawSource {
    /// 本进程交互 / 重试轮入队时记录的下标（既有行为）。
    Turn(WithdrawTarget),
    /// 恢复时从留存重建的目标（最近一条带交互来源标记的用户消息）。
    Restored(WithdrawTarget),
}

impl WithdrawSource {
    pub fn target(self) -> WithdrawTarget {
        match self {
            WithdrawSource::Turn(target) | WithdrawSource::Restored(target) => target,
        }
    }
}

/// 收件箱里一条**尚未被轮首消费**的运行中注入消息（change add-harness-steer-message-dec06）。
///
/// 它只在内存里：消费之前 MUST NOT 进 `input`、面板或 JSONL（design §2.1 / §2.7）。载荷与普通
/// 发送走同一份投递投影（parts / 上下文节 / 显式 Skill 名），因此消费时能逐字节复用既有入队口径。
#[derive(Debug, Clone)]
pub struct PendingSteer {
    /// 进程内单调的收件箱 id（`harness_steer` 回执与 `harness_steer_cancel` 的入参）。
    pub steer_id: u64,
    /// 幂等键：同一 `request_id` 重复到达只入队一次（design §2.2）。
    pub request_id: String,
    /// 投递投影（与 `harness_send` 的 `parts_json` 同一形状）。
    pub parts: Vec<DeliveryPart>,
    /// 自动注入的「当前编辑器上下文」节（与普通发送同一份生成结果）。
    pub context_section: Option<String>,
    /// 显式 Skill 名（与普通发送同一份解析结果）。
    pub skill_names: Vec<String>,
    /// 到达时刻（UNIX 秒）——事件与快照的可见面读数。
    pub arrived_ts: u64,
}

/// `harness_state.pending_steer` 的元素：待注入消息的**渲染素材**（ts-rs 导出）。
///
/// MUST NOT 并进 `messages`——它还没进会话，只是「下一轮开始前会送达」的可见态。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct PendingSteerSnapshot {
    /// 收件箱 id（撤回入参）。
    #[ts(type = "number")]
    pub steer_id: u64,
    /// 幂等键。
    pub request_id: String,
    /// 面板文本投影（引用卡 / 图片占位按原交错；自动注入的上下文节**不在**其中）。
    pub text: String,
    /// 显式 Skill 名（按选择顺序去重）。
    pub skills: Vec<String>,
    /// 到达时刻（UNIX 秒）。
    #[ts(type = "number")]
    pub arrived_ts: u64,
}

/// `harness_steer` 的回执（ts-rs 导出）。
///
/// `disposition` 是闭集合：`queued` = 会话在途，消息已进收件箱；`started_new_turn` = 会话不在途，
/// 按普通发送起了新一轮（竞态口径，design §2.2）。`steer_id` 在 `queued` 时是收件箱 id，
/// `started_new_turn` 时为 `0`（= 不适用，与 `session_token` / `ts` 的零值口径一致）。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SteerOutcome {
    pub disposition: String,
    #[ts(type = "number")]
    pub steer_id: u64,
    /// 同一 `request_id` 重复到达：回执与首次相同，本键为 true（幂等，design §2.2）。
    pub duplicate: bool,
}

/// `harness_steer` 的两种落点。
pub const STEER_DISPOSITION_QUEUED: &str = "queued";
/// 见 [`STEER_DISPOSITION_QUEUED`]。
pub const STEER_DISPOSITION_STARTED_NEW_TURN: &str = "started_new_turn";

/// 一个 vault 的会话。
pub struct Session {
    root: PathBuf,
    /// 系统上下文（固定身份段 + AGENTS.md 三层 + Skill 索引 的装配全文），
    /// 会话建立时装配一次；自动压缩开新逻辑会话时重新装配并整体换入。
    system: String,
    /// LLM 侧消息项（Responses API `input` 形状）。**单一事实源**：面板消息由它派生、
    /// 留存里的 `llm_request.messages` 逐字节等于它每次发送时的快照。
    input: Vec<serde_json::Value>,
    /// 面板渲染消息。
    panel: Vec<PanelMessage>,
    usage: UsageSnapshot,
    /// 计划清单（内存态，见 [`super::plan`]）。
    plan: Vec<super::plan::PlanItem>,
    /// 本逻辑会话的缓存计数累计（M443；随 [`Session::rotate`] 清零，见 [`CacheTotals`]）。
    cache_totals: CacheTotals,
    /// 会话级轮次状态（change add-harness-activity-presence §4）：协议读 [`Session::is_busy`]
    /// 与呈现读 [`Session::in_flight`] 由它**同一份**派生，MUST NOT 各存一份。
    turn_phase: TurnPhase,
    /// 轮次世代（change add-harness-turn-retry-nov23 design §4.1）：每次 `begin_turn` 推进，
    /// **不落盘、不进 wire**——只用于「这次失败还是不是当前这一轮」的重试守卫。对外只出现在
    /// `retry.turn` 里做动作绑定，读者无法拿它寻址任何持久化对象。
    turn_seq: u64,
    /// 当前仍可重试的最近一次失败（仅交互用户轮 / 重试轮登记）。失败事实是**内存态**：
    /// 不落 JSONL、不跨重启 / 历史恢复；`begin_turn` 推进世代时清空。
    failed: Option<FailedTurn>,
    /// 挂起的批准请求列表（change add-harness-subagents design §8.3：父会话自己的调用与
    /// 子运行透传的请求共用一个列表，按 ask 时间排序——并行时可以有多个同时在等）。
    pending: Vec<ApprovalRequest>,
    /// 本轮被请求停止（M348）：`harness_abort` 置位、工具循环在检查点收口；
    /// `acquire_turn` 开新一轮时清零。中断语义是「不再继续」，不回滚已产出内容。
    abort_requested: bool,
    /// 程序性中止的原因（change add-cron-runtime-daemon §3.5）：审查熔断
    /// （`harness_review_breaker`）这类程序性中止，终态必须如实带错误码，不能伪装成用户主动停止。
    /// `None` = 普通中断（`aborted` 事件）。
    stop_reason: Option<StopReason>,
    /// 最近一次提问注入的「当前编辑器上下文」节（压缩续聊时原样重注入）。
    current_context: Option<String>,
    /// 思考程度档位（M362，Alex 2026-10-06 裁决：Low / High / Max，默认 High）。
    /// **会话内生效、不写回配置**：影响其后发出的消息，新会话（对象被丢弃重造）随之回到默认。
    thinking_effort: ThinkingEffort,
    /// 会话级 mock 游标（M456）：本会话已弹出的 fixture 条数。mock provider 的 client 每轮
    /// 重建，游标存在会话上才能「同一会话的第二轮接着上一轮弹」（见
    /// [`super::turn::run_turn`] 与 [`super::llm::wrap_cursor`]）。真 provider 不消费它。
    /// 新会话（对象被丢弃重造）随之回到 0。
    mock_cursor: usize,
    /// 会话有效标题（change add-session-auto-naming）：**内存态的唯一读数**——由命名调用写入、
    /// 轮换继承时由调用侧灌入；恢复 / 列举从留存经 [`super::jsonl::effective_title`] 读。
    title: Option<String>,
    /// 命名调度的内存态（首轮触发 / 周期 / 漂移 / 单飞行；design D1）。随逻辑会话轮换重置。
    title_schedule: TitleSchedule,
    /// mock 标题队列的会话级游标（本会话已弹过的 `titles` 条数，design D12）：与 `mock_cursor`
    /// 同路——client 每次调用重建，游标存在会话上才能「依次取 initial、keep」。
    title_cursor: usize,
    /// mock 审查队列的会话级游标（本会话已弹过的 `reviews` 条数）。
    review_cursor: usize,
    /// 审查熔断计数器（同一回合内；父回合与它派出的子运行**共用这一份**，评审 review-c-r1 P3-6）：每个新回合
    /// （`clear_abort`）重置。
    review_breaker: super::review::DenialTracker,
    /// 会话实例令牌（change add-harness-subagents）：每次 `Session::new` 铸一个新值。
    /// 子运行用它判「父会话是否还是当初那一个」——重置 / 恢复 / 切 vault 会丢弃并重建
    /// 会话对象，令牌随之改变，仍在跑的后台 run 在下个检查点收敛为已中止。
    subagent_token: u64,
    /// 读账本（change harness-multisession-dec16 design D6）：路径 → 读到时的内容 hash。
    read_ledger: super::tools::ReadLedger,
    /// 子运行中枢（延迟建立在第一次出现子代理场景时）：保留表、并发许可、自动唤醒调度
    /// 都挂在**父会话**的生命周期上——会话对象被丢弃即整块随 `Drop` 收口。
    subagent_hub: Option<Arc<SubagentHub>>,
    /// 子运行用量分桶（design §9.1）：键 = 模型 id，每段收尾累加一次。
    subrun_usage: BTreeMap<String, SubrunUsage>,
    /// 逐 run 的终态汇总（M822）：sidecar 写入时就地合并，恢复时由同名字段重算。
    subrun_runs: BTreeMap<String, SubrunRunSnapshot>,
    /// 最近一次真正开跑的轮次来源（change add-harness-message-withdraw-nov26）：撤回只对
    /// 交互发送 / 重试轮开放——cron / 自动唤醒 / 子运行推入的用户项不是「用户发出去又后悔
    /// 的那一句」。**内存态**：不落盘、不进 wire；重启后会话本就清空，恢复出来的会话回到
    /// `None`（未在本进程发过言 ⇒ 没有可撤回的轮次）。
    last_turn_origin: Option<super::turn::TurnOrigin>,
    /// 最近一次**交互用户消息**在 `input` / `panel` 里的下标（change 同上）：撤回按它取目标，
    /// MUST NOT 用「最后一条 role=user」反推——后台通知（blocked / 触顶分支）也是 input 里的
    /// user 项、panel 里的 notice 行，反推会把通知当目标并错删真实用户轮次。
    /// `replace_input` / 压缩轮换会让下标失效，一并清零。
    withdraw_target: Option<WithdrawTarget>,
    /// 恢复出来的会话的撤回目标（change withdraw-restored-user-message-nov27）：由
    /// [`Self::restored_withdraw_target`] 的读者在 `resume_session` 里按灌回 input 的
    /// **交互来源标记**重建。不是本进程发起的轮次，因此不写 `last_turn_origin`；本进程一旦
    /// 跑过任何轮（含 cron / 自动唤醒），来源闸只看轮次来源，这个目标 MUST NOT 复活。
    restored_withdraw_target: Option<WithdrawTarget>,
    /// 本会话是从哪一份源恢复出来的占用（`None` = 不是恢复出来的）。随会话丢弃释放。
    resume_claim: Option<ResumeClaim>,
    /// Anthropic 思考块的「思考下限」（change add-harness-anthropic-messages-dec08 design D10）：
    /// 下标小于它的 reasoning 项发送时不带思考块。**只在内存里**——恢复后丢失，首个请求若再触发
    /// 前缀校验失败就再兜底一次（成本一次重发）。0 = 无下限。
    thinking_floor: usize,
    /// 运行中注入的**收件箱**（change add-harness-steer-message-dec06，design §2.1）：按到达顺序
    /// 排列，消费之前 MUST NOT 写 `input` / 面板 / JSONL。轮首 drain、收口时转新一轮。
    pending_steer: Vec<PendingSteer>,
    /// 收件箱 id 的进程内单调序号。
    steer_seq: u64,
    /// 已受理过的 `request_id` → `steer_id`（幂等键，design §2.2）：**含已消费**的——重复到达
    /// 无论消息还在收件箱还是已进 `input`，都只认第一次。
    steer_requests: HashMap<String, u64>,
    jsonl: JsonlWriter,
}

/// 会话令牌的自增序号（进程内唯一；会话对象重建即换新令牌）。
fn next_subagent_token() -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::SeqCst)
}

/// 会话对象被丢弃（「新会话」重置 / 恢复替换 / 关闭 vault / 应用退出）时的收口：
/// 中止所有仍在跑的子运行、清空保留表与唤醒调度（design §12.4 / §9.3）。
impl Drop for Session {
    fn drop(&mut self) {
        if let Some(hub) = self.subagent_hub.take() {
            hub.shutdown();
        }
    }
}

impl Session {
    pub fn new(
        root: PathBuf,
        system: String,
        input: Vec<serde_json::Value>,
        thinking_effort: ThinkingEffort,
        jsonl: JsonlWriter,
    ) -> Self {
        // 回放形状归一（M464）：恢复旧会话时灌回的 input 里，reasoning 项可能仍是带 `rs_*`
        // id 的旧形状（记录早于本改动）；会话 input 是 wire 请求的**唯一事实源**，在此归一
        // 保证其后每条 llm_request 与 wire body 都不再带 id。新会话 input 为空、非 reasoning
        // 项原样通过，故幂等无副作用（[`normalize_reasoning_item`] 对非 reasoning 项是 no-op）。
        let input: Vec<serde_json::Value> = input
            .into_iter()
            .map(|item| normalize_reasoning_item(&item))
            .collect();
        let subagent_token = next_subagent_token();
        jsonl.set_session_token(subagent_token);
        Self {
            root,
            system,
            input,
            panel: Vec::new(),
            plan: Vec::new(),
            usage: UsageSnapshot::default(),
            cache_totals: CacheTotals::default(),
            turn_phase: TurnPhase::Idle,
            turn_seq: 0,
            failed: None,
            pending: Vec::new(),
            abort_requested: false,
            stop_reason: None,
            current_context: None,
            thinking_effort,
            mock_cursor: 0,
            title: None,
            title_schedule: TitleSchedule::default(),
            title_cursor: 0,
            review_cursor: 0,
            review_breaker: super::review::DenialTracker::new(),
            subagent_token,
            read_ledger: Default::default(),
            subagent_hub: None,
            subrun_usage: BTreeMap::new(),
            subrun_runs: BTreeMap::new(),
            last_turn_origin: None,
            withdraw_target: None,
            restored_withdraw_target: None,
            resume_claim: None,
            thinking_floor: 0,
            pending_steer: Vec::new(),
            steer_seq: 0,
            steer_requests: HashMap::new(),
            jsonl,
        }
    }

    /// 记录本轮来源（`run_turn_core` 在轮次真正开跑时调用一次，见
    /// [`super::turn::run_turn_core_with_mode`]）。
    pub fn set_last_turn_origin(&mut self, origin: super::turn::TurnOrigin) {
        self.last_turn_origin = Some(origin);
    }

    /// 记录本轮的撤回目标（`run_turn_core` 在用户消息入队前取下标、入队后写入）。
    pub fn set_withdraw_target(&mut self, target: WithdrawTarget) {
        self.withdraw_target = Some(target);
    }

    /// 本轮撤回目标（没有交互用户消息入队时为 `None`）。
    pub fn withdraw_target(&self) -> Option<WithdrawTarget> {
        self.withdraw_target
    }

    /// 接上恢复期重建的撤回目标（`resume_session` 成功换入时调用一次）。
    pub fn set_restored_withdraw_target(&mut self, target: WithdrawTarget) {
        self.restored_withdraw_target = Some(target);
    }

    /// 恢复期重建的撤回目标（命令层与快照共用 [`Self::withdraw_source`] 这一判据）。
    pub fn restored_withdraw_target(&self) -> Option<WithdrawTarget> {
        self.restored_withdraw_target
    }

    /// 除本会话之外，还有多少个会话正在从 `source` 恢复（撤回的占用闸）。
    ///
    /// 恢复件撤回删的是自己的恢复来源，本会话自己就登记在占用表里——先释放再检查会打开
    /// 「失败后保护丢失」的窗口（K3 P1-2）：撤回中途失败（派生 / 祖先链 / 发布 / 删除 / 回滚）
    /// 时本会话仍在用内存里的旧历史，它 MUST 继续占着来源，否则独立 Runtime 能趁隙恢复并
    /// 撤回删除来源，之后本会话再发布就把被撤回的消息复活。因此占用**不提前释放**：这里只
    /// 把总数减掉自己那一份，其余照旧拒绝；成功换出（旧 `Session` 被 drop）时才由
    /// [`ResumeClaim`] 的 `Drop` 释放。
    ///
    /// 调用方 MUST 持有恢复栅栏：`claim_resume` 也要取栅栏，检查期间不会有新占用插进来
    ///（别的会话 drop 只会让计数变小，不影响「有外来占用即拒绝」的判定）。
    pub(crate) fn foreign_resume_claim_count(&self, source: &str) -> usize {
        let own = self
            .resume_claim
            .as_ref()
            .is_some_and(|claim| claim.source == source);
        resume_claim_count(source).saturating_sub(usize::from(own))
    }

    /// 接上「从某源恢复」的占用（`resume_session` 成功换入时调用一次）。
    pub(crate) fn attach_resume_claim(&mut self, claim: ResumeClaim) {
        self.resume_claim = Some(claim);
    }

    /// 最近一轮的来源（命令层用它区分「来源不可撤回」与「没有目标」两类拒绝）。
    pub fn last_turn_origin(&self) -> Option<super::turn::TurnOrigin> {
        self.last_turn_origin
    }

    /// 撤回的合法来源：本进程交互 / 重试轮，或「恢复出来且本进程尚未跑过任何轮」时的恢复目标。
    ///
    /// 优先级固定（change withdraw-restored-user-message-nov27）：跑过任何轮之后只看轮次
    /// 来源——cron / 自动唤醒 / 子运行轮因此让会话不可撤回，恢复目标 MUST NOT 越过该闸复活。
    pub fn withdraw_source(&self) -> Option<WithdrawSource> {
        match self.last_turn_origin {
            Some(origin) if origin.is_interactive() => {
                self.withdraw_target.map(WithdrawSource::Turn)
            }
            Some(_) => None,
            None => self.restored_withdraw_target.map(WithdrawSource::Restored),
        }
    }

    /// 最近一条用户消息是否可撤回：有合法来源，**且**仍有可寻址的撤回目标（压缩轮换 /
    /// 历史替换会让目标失效）。快照 `withdrawable` 与命令层来源闸读它——快照只做可见性，
    /// 命令层仍分别校验来源与目标，好给出准确的拒绝原因。
    pub fn withdrawable(&self) -> bool {
        self.withdraw_source().is_some()
    }

    /// 撤回目标在面板里的下标（评审 G1）：与 `withdrawable` 同一判据（[`Self::withdraw_source`]），
    /// 只是把 `WithdrawTarget::panel` 露给快照。无合法撤回目标时为 `None`。
    pub fn withdraw_target_panel(&self) -> Option<usize> {
        self.withdraw_source().map(|source| source.target().panel)
    }

    /// 缓存计数累计的只读投影（撤回 fork 把它作为新文件的 `session_open` 种子）。
    pub fn cache_totals(&self) -> &CacheTotals {
        &self.cache_totals
    }

    /// 会话实例令牌（见字段注释）：子运行保存启动时的值，检查点比对。
    /// 本会话的读账本（`ToolContext::reads` 借它做读时 hash 写时比对）。
    pub fn read_ledger(&self) -> super::tools::ReadLedger {
        self.read_ledger.clone()
    }

    pub fn subagent_token(&self) -> u64 {
        self.subagent_token
    }

    /// 子运行中枢（已建立时）。
    pub fn subagent_hub(&self) -> Option<Arc<SubagentHub>> {
        self.subagent_hub.clone()
    }

    /// 取得或建立子运行中枢（`make` 只在首次调用时执行）。中枢随会话对象存亡，
    /// 因此不需要在重置 / 恢复 / 切 vault 各挂一支清理钩子。
    pub fn ensure_subagent_hub(
        &mut self,
        make: impl FnOnce() -> Arc<SubagentHub>,
    ) -> Arc<SubagentHub> {
        self.subagent_hub.get_or_insert_with(make).clone()
    }

    /// 记一段子运行用量到分桶表（design §9.1 的唯一累加口；每段收尾调一次）。
    pub fn record_subrun_usage(&mut self, model: &str, usage: &Usage) {
        self.subrun_usage
            .entry(model.to_string())
            .or_default()
            .accumulate(usage);
    }

    /// 段计数（`segments` 与往返样本分开计：一段可以有零个带 usage 的往返）。
    pub fn mark_subrun_segment(&mut self, model: &str) {
        self.subrun_usage
            .entry(model.to_string())
            .or_default()
            .segments += 1;
    }

    /// 子运行用量分桶表的只读视图。
    pub fn subrun_usage(&self) -> &BTreeMap<String, SubrunUsage> {
        &self.subrun_usage
    }

    /// 逐 run 终态汇总（压缩 / 恢复开新文件时随 `session_open` 落种）。
    pub fn subrun_runs(&self) -> &BTreeMap<String, SubrunRunSnapshot> {
        &self.subrun_runs
    }

    /// 恢复路径的分桶落种（design §9.2）：以留存重算值整体换入，其后的段接着它继续累加。
    /// 与 [`Self::restore_usage`] 同一条纪律——快照 / 累计与留存可推导值一致。
    pub fn restore_subrun_usage(&mut self, buckets: BTreeMap<String, SubrunUsage>) {
        self.subrun_usage = buckets;
    }

    /// 段收尾的逐 run 汇总（与 `subrun` sidecar 同一次调用写入）：恢复后 `task` 行的终态真源。
    pub fn record_subrun_run(&mut self, run: SubrunRunSnapshot) {
        self.subrun_runs
            .entry(run.run_id.clone())
            .and_modify(|existing| existing.accumulate(run.clone()))
            .or_insert(run);
    }

    /// 恢复 / 链式恢复的逐 run 汇总种子（与分桶重算同一口径）。
    pub fn restore_subrun_runs(&mut self, runs: BTreeMap<String, SubrunRunSnapshot>) {
        self.subrun_runs = runs;
    }

    pub fn root(&self) -> &PathBuf {
        &self.root
    }

    pub fn system(&self) -> &str {
        &self.system
    }

    /// Anthropic 思考下限（见字段注释）；turn 每次请求前写给 client。
    pub fn thinking_floor(&self) -> usize {
        self.thinking_floor
    }

    /// 前缀校验兜底发生后记下新的下限（只增不减：旧项的思考块一旦失效就一直失效）。
    pub fn raise_thinking_floor(&mut self, floor: usize) {
        self.thinking_floor = self.thinking_floor.max(floor);
    }

    /// 当前思考程度档位（请求构造读它，见 [`super::turn`] 的 `build_request`）。
    pub fn thinking_effort(&self) -> ThinkingEffort {
        self.thinking_effort
    }

    /// 设置档位（`harness_set_thinking_effort` 的落点）。档位同时修正留存首行挂起的
    /// `session_open.thinking`（首条记录落盘前仍可改，落盘后历史不改写）。
    pub fn set_thinking_effort(&mut self, effort: ThinkingEffort) {
        self.thinking_effort = effort;
        let value = effort.as_str();
        self.jsonl
            .update_pending_open(|open| open["thinking"] = value.into());
    }

    /// 会话级 mock 游标（M456，见字段注释）。
    pub fn mock_cursor(&self) -> usize {
        self.mock_cursor
    }

    /// 设置会话级 mock 游标（[`super::turn::run_turn`] 一轮结束回写，按脚本长度 wrap）。
    pub fn set_mock_cursor(&mut self, cursor: usize) {
        self.mock_cursor = cursor;
    }

    /// 会话有效标题（内存态；`None` = 尚无标题，展示回落首条用户消息口径）。
    pub fn title(&self) -> Option<&str> {
        self.title.as_deref()
    }

    /// 写入有效标题（命名调用的落盘点；轮换继承由调用侧灌入同一值）。
    ///
    /// **单写入者不变量**（design D6 的「唯一读取口径」）：每次 `set_title(Some(x))` 都与一条携带
    /// `x` 的 `session_title` 记录**同批发生**（命名落盘 / 恢复 inherit / 压缩 inherit 三处），
    /// 因此内存态恒等于「文件内最后一条带 title 的记录」——快照出口读内存态与读
    /// [`super::jsonl::effective_title`] 同值，不构成第二份 last-wins 逻辑。
    /// 全量替换计划（`update_plan`）。
    pub fn set_plan(&mut self, plan: Vec<super::plan::PlanItem>) {
        self.plan = plan;
    }

    pub fn set_title(&mut self, title: Option<String>) {
        self.title = title;
    }

    /// 命名调度状态机（轮完成点的触发判定与评估结束的释放）。
    pub fn title_schedule(&self) -> &TitleSchedule {
        &self.title_schedule
    }

    pub fn title_schedule_mut(&mut self) -> &mut TitleSchedule {
        &mut self.title_schedule
    }

    /// 本会话已弹过的 mock `titles` 条数（会话级标题游标，design D12）。
    pub fn title_cursor(&self) -> usize {
        self.title_cursor
    }

    pub fn set_title_cursor(&mut self, cursor: usize) {
        self.title_cursor = cursor;
    }

    /// 记一次审查结论（父回合与子运行共用）；返回熔断触发情况。
    pub fn review_record(
        &mut self,
        decision: super::review::Decision,
    ) -> Option<super::review::BreakerTrip> {
        self.review_breaker.record(decision)
    }

    /// 本回合的审查熔断是否已触发。
    pub fn review_tripped(&self) -> Option<super::review::BreakerTrip> {
        self.review_breaker.tripped()
    }

    /// 本会话已弹过的 mock `reviews` 条数（审查调用的会话级游标，与 `title_cursor` 同路）。
    pub fn review_cursor(&self) -> usize {
        self.review_cursor
    }

    pub fn set_review_cursor(&mut self, cursor: usize) {
        self.review_cursor = cursor;
    }

    /// 协议读（`is_busy`）：轮次占用会话即真——`Running` 与 `Finishing` 都为真。
    ///
    /// 定义是 `phase != Idle`，因此与升级前的一位 `busy` **语义逐字相同**；
    /// 六个既有读点（在途拒绝发送 / 新会话、请求停止、会话忙探测、子运行的
    /// `parent_busy` 与唤醒合并、标题任务）一律不改。
    /// 待批项数（会话列表「待批 N」/ 重载后账本对账用；子运行透传的卡不在这里）。
    /// 测试专用：待批项 id（按 ask 时间序）。
    #[cfg(test)]
    pub(crate) fn pending_ids(&self) -> Vec<String> {
        self.pending.iter().map(|p| p.id.clone()).collect()
    }

    pub fn pending_count(&self) -> usize {
        self.pending.len()
    }

    pub fn is_busy(&self) -> bool {
        self.turn_phase != TurnPhase::Idle
    }

    /// 呈现读（`in_flight`）：只有「轮次在跑、终态未发」为真。
    ///
    /// 「终态已发、尚未释放」窗口（`Finishing`）在这里为**假**——界面据它就地收口，
    /// 不必猜终态事件是否还在路上（design §4）。
    pub fn in_flight(&self) -> bool {
        self.turn_phase == TurnPhase::Running
    }

    /// 轮次状态（测试与诊断用；协议读者只接触上面两个读口）。
    pub fn turn_phase(&self) -> TurnPhase {
        self.turn_phase
    }

    /// 开新一轮（`acquire_turn` / `begin_retry` 在忙判定通过之后调用）：`Idle → Running`。
    /// 同时推进轮次世代并清空可重试失败（change add-harness-turn-retry-nov23）：任何新轮次
    /// 开始都让旧的重试动作失效——这是「失败后用户又发新消息 / 开了新会话」的守卫来源。
    pub fn begin_turn(&mut self) {
        self.turn_phase = TurnPhase::Running;
        self.turn_seq = self.turn_seq.saturating_add(1);
        self.failed = None;
    }

    /// 终态已发（终态发射 helper 在发事件**之前**调用）：`Running → Finishing`。
    ///
    /// 幂等：已经是 `Finishing` / `Idle` 时不动——终态路径可能重复收口（评审 r1 的
    /// 「终态之后再来终态不残留」），但它绝不能把一个 `Idle` 会话拉回占用态。
    pub fn finish_turn(&mut self) {
        if self.turn_phase == TurnPhase::Running {
            self.turn_phase = TurnPhase::Finishing;
        }
    }

    /// 释放会话（`release_turn`）：任意状态 → `Idle`（保持该函数今天的幂等语义）。
    pub fn end_turn(&mut self) {
        self.turn_phase = TurnPhase::Idle;
    }

    /// 当前轮次世代（重试守卫与 `retry.turn` 的读数）。
    pub fn turn_seq(&self) -> u64 {
        self.turn_seq
    }

    /// `session.input` 的当前长度（失败登记 / 重试二道保险）。
    pub fn input_len(&self) -> usize {
        self.input.len()
    }

    /// 登记一次仍可重试的失败（仅交互用户轮 / 重试轮；调用点由 `TurnOrigin` 把关）。
    pub fn record_failed(&mut self, turn: u64, input_len: usize, user_text: String) {
        self.failed = Some(FailedTurn {
            turn,
            input_len,
            user_text,
        });
    }

    /// 当前可重试失败的只读视图（守卫判定用）。
    pub fn failed(&self) -> Option<&FailedTurn> {
        self.failed.as_ref()
    }

    /// 取走失败记录（`begin_retry` 在锁内消费，防重放）。
    pub fn take_failed(&mut self) -> Option<FailedTurn> {
        self.failed.take()
    }

    /// 起线程失败时把失败记录放回（`harness_retry` 的 `harness_thread_failed` 路径）。
    /// MUST 只用于「尚未起线程」的失败路径——轮次已开始后复活旧失败状态会造出重复动作。
    pub fn restore_failed(&mut self, failed: FailedTurn) {
        self.failed = Some(failed);
    }

    /// 起线程失败时回滚轮次世代（与 [`Self::restore_failed`] 同一路径）：保证
    /// `failed.turn == turn_seq`，动作行不需要换绑。
    pub fn rollback_turn_seq(&mut self, turn: u64) {
        self.turn_seq = turn;
    }

    pub fn input(&self) -> &[serde_json::Value] {
        &self.input
    }

    pub fn push_input(&mut self, item: serde_json::Value) {
        self.input.push(item);
    }

    pub fn replace_input(&mut self, items: Vec<serde_json::Value>) {
        self.input = items;
        // 历史被整体替换（压缩 / 恢复）：旧下标不再指向原项，撤回目标随之失效。
        self.withdraw_target = None;
        self.restored_withdraw_target = None;
        // Anthropic 思考下限同理（评审 r1 P2-1）：它记的是旧历史里的下标，压缩后新历史的下标
        // 指向无关项——不清零，会把压缩后正在进行的工具回合里的思考块静默丢掉（官方要求工具
        // 回合内必须原样回放思考块，违反时静默降质）。
        self.thinking_floor = 0;
    }

    /// 面板消息入队（`ts` 由构造点用 [`super::jsonl::unix_secs_now`] 打戳——入会话时刻即构造时刻）。
    pub fn push_panel(&mut self, message: PanelMessage) {
        self.panel.push(message);
    }

    /// 记录一次带 usage 的 LLM 往返（M443，design §3.2/§3.3）：先把本次计数累加进会话累计器，
    /// 再由此算出全部读数、存下并**返回**快照——turn 侧拿这一个返回值同时喂事件与快照两条通道
    /// （MUST NOT 两套算法，REVIEW.md 「同一语义两处真源」条）。读数算法在 [`CacheTotals::snapshot`]。
    pub fn record_usage(&mut self, usage: &Usage, window: u64) -> UsageSnapshot {
        self.cache_totals.accumulate(usage);
        let snapshot = self.cache_totals.snapshot(usage, window);
        self.usage = snapshot;
        snapshot
    }

    /// 恢复路径的读数落种（M526）：快照与累计器同值、同源自 [`usage_from_records`] 的留存重算
    /// ——恢复后控制行/气泡显示源会话最近一次真实读数，其后的累计接着重算值继续（两条通道
    /// 此后看到的值与留存可推导值一致，REVIEW.md 「同一语义两处真源」条）。
    pub fn restore_usage(&mut self, usage: UsageSnapshot, totals: CacheTotals) {
        self.usage = usage;
        self.cache_totals = totals;
    }

    pub fn usage(&self) -> UsageSnapshot {
        self.usage
    }

    pub fn jsonl(&mut self) -> &mut JsonlWriter {
        &mut self.jsonl
    }

    /// 测试专用：换一份留存句柄（故障注入）。健康与上报口从旧句柄沿用——与 `rotate` 同口径，
    /// 测试因此能往 Runtime 建立的会话里注入写失败而不改变会话身份。
    #[cfg(test)]
    pub(crate) fn replace_jsonl_writer(&mut self, mut writer: JsonlWriter) {
        writer.adopt_health_from(&self.jsonl);
        self.jsonl = writer;
    }

    /// 换系统上下文 + 换留存句柄（自动压缩开新逻辑会话的落点）：旧文件封闭不再追加，
    /// 新句柄带自己的 `session_open`（opened_from=compact）。输入历史由调用侧替换。
    ///
    /// 累计器随逻辑会话边界清零（M443）——压缩后的读数从零重新起算。**读数快照不清零**：
    /// 面板此刻显示的是压缩前那一轮的读数，与既有的 ctx% 行为一致（「压缩后 usage 仍是压缩前
    /// 读数，下轮请求才更新」），且两条通道（事件 / 快照）看到的是同一个值——在这里清快照会让
    /// 「实时面仍是旧值、重载后面变成 0」的错位出现（REVIEW.md 「同一语义两处真源」条同族）。
    ///
    /// 会话自动命名（design D8 的轮换条款）：调度计数与 mock 标题游标随逻辑会话重置（cadence
    /// 不从记录重建——记录不携带轮序号）；**有效标题不清**——继承标题由调用侧随新文件的
    /// `inherit` 记录一起灌入（`set_title`），新会话（对象重造）才从无标题起步。
    pub fn rotate(&mut self, system: String, mut jsonl: JsonlWriter) {
        // 自动压缩是同一逻辑会话换文件：两维 + `history_written` 与上报口一并沿用
        // （新文件首次成功只把当前写健康转 ok，MUST NOT 清除缺口）。
        jsonl.adopt_health_from(&self.jsonl);
        self.system = system;
        self.jsonl = jsonl;
        self.cache_totals = CacheTotals::default();
        self.title_schedule.reset();
        // 压缩轮换：input 由调用侧整体替换，撤回目标的下标不再成立（恢复目标同此）。
        self.withdraw_target = None;
        self.restored_withdraw_target = None;
        self.title_cursor = 0;
    }

    pub fn set_current_context(&mut self, section: Option<String>) {
        self.current_context = section;
    }

    pub fn current_context(&self) -> Option<&str> {
        self.current_context.as_deref()
    }

    /// 面板快照。`thinking_supported` 由调用侧从配置 schema 现算
    ///（`HarnessConfig::effort_supported`，M373——会话不知道 provider，能力标记不在这里
    /// 判定）。
    pub fn snapshot(&self, warn_ctx_pct: f64, thinking_supported: bool) -> StateSnapshot {
        StateSnapshot {
            vault: self.root.display().to_string(),
            session_token: self.subagent_token,
            messages: self.panel.clone(),
            usage: self.usage,
            pending_approvals: self
                .pending
                .iter()
                .map(PendingApprovalSnapshot::from_request)
                .collect(),
            auto_wake: self
                .subagent_hub
                .as_ref()
                .map(|hub| hub.wake_snapshot())
                .unwrap_or_default(),
            subrun_usage: self.subrun_usage.clone(),
            live_subruns: self
                .subagent_hub
                .as_ref()
                .map(|hub| hub.live_snapshot())
                .unwrap_or_default(),
            plan: self.plan.clone(),
            subrun_runs: self.subrun_runs.values().cloned().collect(),
            warn_ctx_pct,
            in_flight: self.in_flight(),
            thinking: ThinkingState {
                level: self.thinking_effort,
                supported: thinking_supported,
            },
            title: self.title.clone(),
            persistence: self.persistence(),
            retry: self
                .failed
                .as_ref()
                .map(|failed| RetrySnapshot { turn: failed.turn }),
            pending_steer: self.pending_steer_snapshot(),
            withdraw_target_panel: self.withdraw_target_panel(),
            withdrawable: self.withdrawable(),
        }
    }

    /// 当前集会话的留存健康（两维 + `history_written`）。健康挂在留存句柄上：自动压缩换文件
    /// 时由 `rotate` 沿用到新句柄，新会话 / 从历史恢复建新句柄、从空健康起算。
    pub fn persistence(&self) -> PersistenceHealth {
        self.jsonl.persistence().unwrap_or_default()
    }

    /// 挂起批准请求（工具循环线程 park 前调用）。列表按 ask 时间排序（push 即时间序）：
    /// 父会话自己的调用与多个子运行透传的请求可以同时在等，决策只回给发起者。
    pub fn park_approval(&mut self, request: ApprovalRequest) {
        self.pending.push(request);
    }

    /// `harness_approve` 的落点：按 id 找到挂起请求并把决定发回工具循环线程。人的决定只对那一次调用有效，
    /// 不缓存、不沉淀为规则（ADR 0011 第 5 节）。
    pub fn resolve_approval(
        &mut self,
        request_id: &str,
        approved: bool,
        reason: Option<String>,
    ) -> Result<(), CommandError> {
        let index = self
            .pending
            .iter()
            .position(|pending| pending.id == request_id)
            .ok_or_else(|| {
                CommandError::new(
                    "approval_not_found",
                    format!("批准请求 {request_id} 不存在或已被处理"),
                )
            })?;
        let pending = self.pending.remove(index);
        let tx: Sender<ApprovalSignal> = pending.tx;
        self.jsonl.record(&serde_json::json!({
            "kind": "approval",
            "id": pending.id,
            "tool": pending.tool,
            "decision": if approved { "approved" } else { "rejected" },
            "reason": reason,
        }));
        // 发送失败 = 等待线程已不在（会话被重置等），人话报错即可，不 panic。
        tx.send(ApprovalSignal::Decided(ApprovalDecision {
            approved,
            reason,
        }))
        .map_err(|_| {
            CommandError::new(
                "approval_stale",
                "批准请求已失效（对话线程已结束），请重试本轮提问",
            )
        })
    }

    /// 本轮被请求停止（M348）：置位标志、收回待决批准项（通道发 Withdrawn）。
    /// 返回是否确实有在途的待决批准项被收回（测试与如实记录用）。中断的留存痕迹
    /// 由工具循环收口时的 `turn_aborted` sidecar 承担（`turn_abort_requested` /
    /// `approval_withdrawn` 是 wire 可推导的，已废弃——批准项的收回结果就是
    /// 「该调用未执行」，随历史进下一条 `llm_request.messages`）。
    pub fn request_abort(&mut self) -> bool {
        self.abort_requested = true;
        let withdrawn = std::mem::take(&mut self.pending);
        for request in &withdrawn {
            // 发失败 = 等待线程已不在，与 resolve_approval 同口径，不 panic。
            let _ = request.tx.send(ApprovalSignal::Withdrawn);
        }
        !withdrawn.is_empty()
    }

    /// 只收回某一个 run 的待批项（面板停止单个子运行，design §12.4）：其它 run 与父会话
    /// 自己的待批项不受影响。返回是否确实收回了。
    pub fn withdraw_approvals_of_run(&mut self, run_id: &str) -> bool {
        let mut kept = Vec::with_capacity(self.pending.len());
        let mut withdrawn = Vec::new();
        for request in std::mem::take(&mut self.pending) {
            let belongs = matches!(
                &request.source,
                super::approval::ApprovalSource::Subrun { run_id: owner, .. } if owner == run_id
            );
            if belongs {
                withdrawn.push(request);
            } else {
                kept.push(request);
            }
        }
        self.pending = kept;
        for request in &withdrawn {
            let _ = request.tx.send(ApprovalSignal::Withdrawn);
        }
        !withdrawn.is_empty()
    }

    pub fn abort_requested(&self) -> bool {
        self.abort_requested
    }

    /// 程序性中止（change add-cron-runtime-daemon §3.5）：置中断标志并记录原因。与用户主动
    /// 停止走同一条收口路径，区别只在终态事件：有原因时发 `error(code, message)`，不是
    /// `aborted`——回执因此能带 `harness_review_breaker` 这类具体原因而不是笼统的「被停止」。
    pub fn stop_with(&mut self, code: &'static str, message: &str) {
        self.abort_requested = true;
        self.stop_reason = Some(StopReason {
            code,
            message: message.to_string(),
        });
    }

    /// 取走程序性中止原因（收口时调用一次）。
    pub fn take_stop_reason(&mut self) -> Option<StopReason> {
        self.stop_reason.take()
    }

    /// 开新一轮时复位中断标志（`acquire_turn` 调用）：上一轮的停止请求不带进新轮。
    pub fn clear_abort(&mut self) {
        self.abort_requested = false;
        self.stop_reason = None;
        self.review_breaker = super::review::DenialTracker::new();
    }

    /// 中断收口（M348）：把**本轮最后一条可见** assistant 面板消息标注为「已停止」
    /// （status = "stopped"，面板 D383 徽标的数据源）。`base` 是一轮开始时面板消息的
    /// 条数（`run_turn_for` 在 user 消息入队后记录）——只在 base 之后的消息里找，
    /// 此前轮次的历史消息绝不误标。返回是否标到了消息——本轮没有可见 assistant 行时
    /// （中断发生在任何可见文本产出之前 / 只有空白字符）如实返回 false。
    ///
    /// **已被 steer 转向的行不覆写**（change fix-harness-restart-marks-dec08 评审 r1 P2-1，
    /// Alex 裁决乙）：同一轮里先发生抢占（半截回答标 `steer_interrupted`）、随后续跑段没有
    /// 可见正文就被停止时，本轮最后一条 assistant 行仍是那条被抢占行——停止在这里**没有切断
    /// 任何可见正文**，SHALL 保持「已按你的消息转向」，MUST NOT 改标「已停止」（steer requirement
    /// 明令被抢占的半截回答 MUST NOT 标注「已停止」）。返回 false 表示没有落下停止标注；
    /// 恢复路径（`restored_panel_marks`）以同一规则产出同一结果。
    pub fn mark_last_assistant_stopped(&mut self, base: usize) -> bool {
        // 只认**可见**的 assistant 行（评审 r2 P2-3）：普通工具轮也会落只有空白字符的行
        // （正文只有空白字符 + tool call），它在前端不渲染，MUST NOT 承接停止标注；
        // 恢复路径用同一判据（`turn::has_visible_text`）。候选是空 ⇒ 本轮没有可见正文
        // 被切断，不标。
        let Some(message) = self
            .panel
            .iter_mut()
            .enumerate()
            .rev()
            .find(|(index, m)| {
                *index >= base
                    && m.role == "assistant"
                    && m.text.as_deref().is_some_and(super::turn::has_visible_text)
            })
            .map(|(_, m)| m)
        else {
            return false;
        };
        if message.status.as_deref() == Some(super::turn::PANEL_STATUS_STEER_INTERRUPTED) {
            return false;
        }
        message.status = Some("stopped".to_string());
        true
    }

    // ── 运行中消息注入（steer，change add-harness-steer-message-dec06）──────────────

    /// 收件箱的只读视图（快照 / 测试 / 诊断）。
    pub fn pending_steer(&self) -> &[PendingSteer] {
        &self.pending_steer
    }

    /// 流式抢占的判据（design §2.4 的 `steer_requested`）：**与 `abort_requested` 独立的第二个
    /// 标志**，由收件箱派生而非另存一份——撤回一条之后标志与可见态 MUST NOT 漂移（REVIEW.md
    /// 「同一语义两处真源」条）。`abort_requested` 已置时调用方不读它（优先级见 turn.rs）。
    pub fn steer_requested(&self) -> bool {
        !self.pending_steer.is_empty()
    }

    /// 入队一条待注入消息（`harness_steer` 的落点）。**幂等**：同一 `request_id` 第二次到达
    /// 不重复入队，返回首次的 `steer_id` 且 `duplicate = true`。
    ///
    /// 只写收件箱——MUST NOT 碰 `input` / `panel` / JSONL（design §2.1）。
    pub fn enqueue_steer(
        &mut self,
        request_id: &str,
        parts: Vec<DeliveryPart>,
        context_section: Option<String>,
        skill_names: Vec<String>,
        arrived_ts: u64,
    ) -> (u64, bool) {
        if let Some(existing) = self.steer_requests.get(request_id) {
            return (*existing, true);
        }
        self.steer_seq = self.steer_seq.saturating_add(1);
        let steer_id = self.steer_seq;
        self.steer_requests.insert(request_id.to_string(), steer_id);
        self.pending_steer.push(PendingSteer {
            steer_id,
            request_id: request_id.to_string(),
            parts,
            context_section,
            skill_names,
            arrived_ts,
        });
        (steer_id, false)
    }

    /// 取走收件箱里的全部消息（按到达顺序）。轮首消费与收口转新一轮共用这一处——
    /// MUST NOT 另写第二份 drain。
    pub fn take_pending_steer(&mut self) -> Vec<PendingSteer> {
        std::mem::take(&mut self.pending_steer)
    }

    /// 起轮 / 入队失败时把**已取走**的收件箱项原样放回（评审 P2-1）：保持到达顺序——插回队首，
    /// 先于失败之后才到达的新项。
    ///
    /// **MUST NOT** 走 [`Self::enqueue_steer`]：这些 `request_id` 已在 `steer_requests` 里，
    /// 走入队会被判成重复而整条丢弃（那正是「静默丢失」）。
    pub fn restore_pending_steer(&mut self, items: Vec<PendingSteer>) {
        if items.is_empty() {
            return;
        }
        let mut merged = items;
        merged.append(&mut self.pending_steer);
        self.pending_steer = merged;
    }

    /// 撤回一条**尚未消费**的待注入消息（`harness_steer_cancel` 的落点）：只从收件箱移除，
    /// 不碰 `input` / `panel` / 任何文件（design §3）。找不到返回 `None`。
    pub fn remove_pending_steer(&mut self, steer_id: u64) -> Option<PendingSteer> {
        let index = self
            .pending_steer
            .iter()
            .position(|pending| pending.steer_id == steer_id)?;
        Some(self.pending_steer.remove(index))
    }

    /// 收件箱的快照投影（`harness_state.pending_steer`）。
    pub fn pending_steer_snapshot(&self) -> Vec<PendingSteerSnapshot> {
        self.pending_steer
            .iter()
            .map(|pending| {
                let content = super::attachments::content_of_parts(&pending.parts);
                let text = super::attachments::panel_text_of_content(&content).unwrap_or_default();
                let mut skills: Vec<String> = Vec::new();
                for name in &pending.skill_names {
                    if !skills.iter().any(|existing| existing == name) {
                        skills.push(name.clone());
                    }
                }
                PendingSteerSnapshot {
                    steer_id: pending.steer_id,
                    request_id: pending.request_id.clone(),
                    text: super::turn::strip_context_section(&text).to_string(),
                    skills,
                    arrived_ts: pending.arrived_ts,
                }
            })
            .collect()
    }

    /// 面板消息条数（中断标注的 base 计数用）。
    pub fn panel_len(&self) -> usize {
        self.panel.len()
    }

    /// 面板消息的只读切片（撤回在内存里截断面板，与 `input` 同口径取用）。
    pub fn panel(&self) -> &[PanelMessage] {
        &self.panel
    }
}

// ---------------------------------------------------------------------------
// Responses API 消息项构造（input 数组的三种角色）
// ---------------------------------------------------------------------------

/// user 消息项：`{"role":"user","content":[{"type":"input_text","text":...}]}`。
pub fn user_item(text: &str) -> serde_json::Value {
    serde_json::json!({
        "role": "user",
        "content": [{"type": "input_text", "text": text}],
    })
}

/// assistant 消息项（文本 + 可选 reasoning 项，reasoning 按各厂规则归一回放形状）。
///
/// Responses API 的回放口径：assistant 输出以 message 项承载（content 用 `output_text`），
/// reasoning 项作为独立项**紧随其前**——kimi 的 `summary` 项、deepseek thinking 的
/// `content` reasoning_text parts 项同此位置（deepseek 带 tools 时不回传即 400，M306 真机
/// 实测；协议依据见 [`super::llm`] 模块文档）。reasoning 项经
/// [`super::llm::normalize_reasoning_item`] 归一（M464：**剥掉 `id`**、保
/// summary/content/encrypted_content）——恢复旧会话时记录里的 reasoning 可能仍是带 `rs_*`
/// id 的旧形状，这道归一是**回放构造**上的兜底（新会话在捕获侧已归一，此处幂等）。
///
/// **空正文不发消息项**（M372，真 API 实测）：`text` 为空时（工具轮只发调用、无正文）
/// 返回里只有 reasoning 项、没有 assistant 消息项——空 `output_text` 会原样进下一次
/// 请求的 input，Kimi Code 订阅端（`k3-256k` 等，兼容层）即以
/// `Invalid request: text content is empty` 400 拒掉整条请求。reasoning 项仍照上述形状回传
/// （M306 纪律一行不改）。
pub fn assistant_item(text: &str, reasoning: Option<&serde_json::Value>) -> Vec<serde_json::Value> {
    let mut items = Vec::new();
    if let Some(r) = reasoning {
        items.push(normalize_reasoning_item(r));
    }
    if !text.is_empty() {
        items.push(serde_json::json!({
            "role": "assistant",
            "content": [{"type": "output_text", "text": text}],
        }));
    }
    items
}

/// 工具调用与结果对：function_call 项（回放模型自己的调用）+ function_call_output 项。
///
/// 入 input 的**顺序**是 provider 合同：同一轮的调用项须成组在输出项之前（交错即 400，
/// M360 真 API 实测；成组压栈的唯一落点是 [`super::turn`] 的 `flush_call_items`）。
pub fn function_call_item(call_id: &str, name: &str, arguments: &str) -> serde_json::Value {
    serde_json::json!({
        "type": "function_call",
        "call_id": call_id,
        "name": name,
        "arguments": arguments,
    })
}

pub fn function_call_output_item(call_id: &str, output: &str) -> serde_json::Value {
    serde_json::json!({
        "type": "function_call_output",
        "call_id": call_id,
        "output": output,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::jsonl::JsonlWriter;
    use crate::harness::llm::Usage;

    /// M372：空正文的 assistant 消息项不进回放 input（Kimi Code 订阅端对空 `output_text`
    /// 整条 400：`Invalid request: text content is empty`）。reasoning 项不受文本空否影响，
    /// 按 M306 纪律回传（M464 起先归一回放形状——剥 id）。
    #[test]
    fn assistant_item_omits_empty_text_message() {
        // 空正文且无 reasoning：什么都不产出（工具轮的常态——调用项另走
        // function_call_item，不经本函数）。
        assert!(assistant_item("", None).is_empty());
        // 空正文但有 reasoning：只有 reasoning 项（归一后 id 被剥，其余字段照旧）。
        let reasoning = serde_json::json!({"type": "reasoning", "id": "rs_1"});
        let items = assistant_item("", Some(&reasoning));
        assert_eq!(items, vec![serde_json::json!({"type": "reasoning"})]);
        // 非空正文：reasoning 在前、消息项在后（M306 形状不变）。
        let items = assistant_item("答案", Some(&reasoning));
        assert_eq!(items.len(), 2);
        assert_eq!(items[0], serde_json::json!({"type": "reasoning"}));
        assert!(items[0].get("id").is_none(), "回放项不得带 id");
        assert_eq!(items[1]["role"], "assistant");
        assert_eq!(items[1]["content"][0]["type"], "output_text");
        assert_eq!(items[1]["content"][0]["text"], "答案");
        // 无 reasoning 的非空正文：单消息项。
        let items = assistant_item("只有正文", None);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["role"], "assistant");
    }

    /// M464：回放构造对 reasoning 项归一（剥 id、保 summary/encrypted_content）——覆盖
    /// 「任何路径产物中不出现 id」里的回放 input 半边。三形态：新会话带 blob / 旧会话无 blob
    /// 降级为「摘要无 id」/ 非 reasoning 项原样。
    #[test]
    fn assistant_item_normalizes_reasoning_replay_shape() {
        let with_blob = serde_json::json!({
            "type": "reasoning", "id": "rs_new", "status": "completed",
            "summary": [{"type": "summary_text", "text": "新摘要"}],
            "encrypted_content": "blob-9"
        });
        let items = assistant_item("答", Some(&with_blob));
        assert!(items[0].get("id").is_none(), "id 必须剥掉：{}", items[0]);
        assert_eq!(items[0]["encrypted_content"], "blob-9");
        assert_eq!(
            items[0]["summary"],
            serde_json::json!([{"type": "summary_text", "text": "新摘要"}])
        );

        // 旧会话（无 blob）：降级为「摘要无 id」——仍是合法回放项，比带 id 更合官方口径。
        let old = serde_json::json!({
            "type": "reasoning", "id": "rs_old",
            "summary": [{"type": "summary_text", "text": "旧摘要"}]
        });
        let items = assistant_item("", Some(&old));
        assert_eq!(
            items,
            vec![serde_json::json!({
                "type": "reasoning",
                "summary": [{"type": "summary_text", "text": "旧摘要"}]
            })]
        );
    }

    /// M464：恢复旧会话时灌回的 input 在 [`Session::new`] 处归一回放形状——记录早于本改动、
    /// reasoning 项仍带 `rs_*` id，会话 input 是 wire 请求的唯一事实源，归一后其后每条请求都
    /// 不带 id。非 reasoning 项（user / assistant 消息）逐字节不变。
    #[test]
    fn session_input_normalizes_legacy_reasoning_items() {
        let restored = vec![
            serde_json::json!({"role": "user", "content": [{"type": "input_text", "text": "问"}]}),
            serde_json::json!({"type": "reasoning", "id": "rs_legacy",
                "summary": [{"type": "summary_text", "text": "旧思考"}]}),
            serde_json::json!({"role": "assistant", "content": [{"type": "output_text", "text": "答"}]}),
        ];
        let session = Session::new(
            std::path::PathBuf::from("/tmp/lumir-m464-session-test"),
            "sys".into(),
            restored,
            ThinkingEffort::default(),
            JsonlWriter::at_path(
                std::path::PathBuf::from("/tmp/lumir-m464-session-test/x.jsonl"),
                &serde_json::json!({}),
            ),
        );
        let input = session.input();
        assert_eq!(input.len(), 3);
        assert!(
            input[1].get("id").is_none(),
            "恢复的 reasoning 项不得带 id：{}",
            input[1]
        );
        assert_eq!(input[1]["type"], "reasoning");
        assert_eq!(input[1]["summary"][0]["text"], "旧思考");
        // 非 reasoning 项逐字节不变。
        assert_eq!(input[0]["role"], "user");
        assert_eq!(input[2]["role"], "assistant");
    }

    // ---- M443：缓存读数（会话累计 / 单回合 / 成因标注 / 序列化键集合） ----

    /// 测试用会话：留存句柄指向一个不会写盘的临时路径（`JsonlWriter::at_path` 惰性建文件，
    /// 本组用例只碰读数内存态，零磁盘副作用、零环境变量扰动——REVIEW.md 「测试污染真实环境」条）。
    fn panel_message(role: &str, text: &str, status: Option<&str>) -> PanelMessage {
        PanelMessage {
            role: role.into(),
            text: Some(text.into()),
            reasoning: None,
            summary: None,
            name: None,
            web_input: None,
            status: status.map(str::to_string),
            decision: None,
            review: None,
            user_authored: false,
            ts: 0,
        }
    }

    /// 评审 r1 P2-1（Alex 裁决乙）：停止**不覆写**已被 steer 转向的行——同一轮里先抢占、
    /// 随后无可见正文续跑段被停止时，本轮最后一条 assistant 行仍是那条被抢占行，停止没有
    /// 切断任何可见正文，MUST NOT 改标「已停止」。
    #[test]
    fn stopped_mark_does_not_overwrite_steer_mark() {
        let mut session = test_session();
        session.push_panel(panel_message("user", "问", None));
        let base = session.panel_len();
        session.push_panel(panel_message(
            "assistant",
            "半截回答",
            Some(crate::harness::turn::PANEL_STATUS_STEER_INTERRUPTED),
        ));
        assert!(
            !session.mark_last_assistant_stopped(base),
            "已被转向的行 MUST NOT 再落停止标注"
        );
        assert_eq!(
            session.panel()[1].status.as_deref(),
            Some(crate::harness::turn::PANEL_STATUS_STEER_INTERRUPTED),
            "被抢占行的标注必须保持「已按你的消息转向」"
        );
        // 对照：未标记的后续 assistant 行照常承接停止标注（避免判据空过）。
        session.push_panel(panel_message("assistant", "新的可见正文", None));
        assert!(session.mark_last_assistant_stopped(base));
        assert_eq!(session.panel()[2].status.as_deref(), Some("stopped"));
        assert_eq!(
            session.panel()[1].status.as_deref(),
            Some(crate::harness::turn::PANEL_STATUS_STEER_INTERRUPTED),
            "早先的转向标注不得被后续停止改动"
        );
    }

    /// 评审 r1 P2-1 的白空档对照（live 侧）：只有空白字符的 steer 抢占**不落面板行**
    /// （`steer_interrupt_turn` 只在可见正文时落行），因此本轮最后一条 assistant 行是有正文
    /// 的那条，停止标注照常落在它上面。
    #[test]
    fn stopped_mark_lands_on_last_visible_assistant_row() {
        let mut session = test_session();
        session.push_panel(panel_message("user", "问", None));
        let base = session.panel_len();
        session.push_panel(panel_message("assistant", "本轮已有正文", None));
        session.push_panel(panel_message("tool", "{\"ok\":true}", Some("done")));
        assert!(session.mark_last_assistant_stopped(base));
        assert_eq!(session.panel()[1].status.as_deref(), Some("stopped"));
    }

    fn test_session() -> Session {
        Session::new(
            std::path::PathBuf::from("/tmp/lumir-m443-session-test"),
            "sys".into(),
            Vec::new(),
            ThinkingEffort::default(),
            JsonlWriter::at_path(
                std::path::PathBuf::from("/tmp/lumir-m443-session-test/x.jsonl"),
                &serde_json::json!({}),
            ),
        )
    }

    #[test]
    fn plan_is_replaced_whole_and_exposed_in_snapshot() {
        use super::super::plan::{PlanItem, PlanStatus};
        let mut session = test_session();
        assert!(session.snapshot(85.0, true).plan.is_empty());
        let item = |s| PlanItem {
            content: "整理".into(),
            active_form: "正在整理".into(),
            status: s,
        };
        session.set_plan(vec![
            item(PlanStatus::Completed),
            item(PlanStatus::InProgress),
        ]);
        assert_eq!(session.snapshot(85.0, true).plan.len(), 2);
        session.set_plan(vec![item(PlanStatus::Pending)]);
        let plan = session.snapshot(85.0, true).plan;
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].status, PlanStatus::Pending);
    }

    fn usage(input: u64, cached: u64, writes: u64) -> Usage {
        Usage {
            input_tokens: input,
            cached_tokens: cached,
            output_tokens: 0,
            cache_write_tokens: writes,
        }
    }

    const WINDOW: u64 = 131_072;

    #[test]
    fn record_usage_splits_session_and_turn_readings() {
        let mut session = test_session();
        // 首轮：cached == 0 ⇒ 会话累计与单回合都是 0%（M438 的「50%」读数就是这么来的）。
        let first = session.record_usage(&usage(65536, 0, 1000), WINDOW);
        assert!((first.ctx_pct - 50.0).abs() < 1e-9);
        assert!((first.cache_pct_session - 0.0).abs() < 1e-9);
        assert!((first.cache_pct_turn - 0.0).abs() < 1e-9);
        assert_eq!(first.cache_write_tokens, 1000);
        assert_eq!(first.cache_write_tokens_session, 1000);
        assert_eq!(first.cache_note, Some(CacheNote::ColdStart));

        // 次轮高命中：会话累计 = Σcached ÷ Σinput = (0 + 9272) ÷ (65536 + 10146)。
        let second = session.record_usage(&usage(10146, 9272, 874), WINDOW);
        assert!((second.cache_pct_turn - 9272.0 * 100.0 / 10146.0).abs() < 1e-9);
        assert!((second.cache_pct_session - 9272.0 * 100.0 / 75682.0).abs() < 1e-9);
        // 单回合值与累计值确实不同（否则这条判据没有区分度）。
        assert!((second.cache_pct_turn - second.cache_pct_session).abs() > 1.0);
        assert_eq!(second.cache_write_tokens, 874);
        assert_eq!(second.cache_write_tokens_session, 1874);
        assert_eq!(second.cache_note, None);
        // 会话快照与返回值同源（事件与快照两条通道吃同一个值）。
        assert_eq!(session.usage().cache_pct_session, second.cache_pct_session);
    }

    #[test]
    fn record_usage_accumulates_across_three_turns() {
        let mut session = test_session();
        session.record_usage(&usage(1000, 200, 0), WINDOW);
        session.record_usage(&usage(2000, 1800, 0), WINDOW);
        let third = session.record_usage(&usage(4000, 3900, 0), WINDOW);
        // Σcached ÷ Σinput = (200 + 1800 + 3900) ÷ (1000 + 2000 + 4000)。
        assert!((third.cache_pct_session - 5900.0 * 100.0 / 7000.0).abs() < 1e-9);
    }

    #[test]
    fn new_logic_session_restarts_accumulation() {
        let mut session = test_session();
        session.record_usage(&usage(1000, 200, 0), WINDOW);
        session.record_usage(&usage(1000, 200, 0), WINDOW);
        assert!((session.usage().cache_pct_session - 20.0).abs() < 1e-9);
        // 自动压缩开新逻辑会话（就地轮换）：累计器清零、下一条读数只算新会话这一轮。
        session.rotate(
            "sys2".into(),
            JsonlWriter::at_path(
                std::path::PathBuf::from("/tmp/lumir-m443-session-test/y.jsonl"),
                &serde_json::json!({}),
            ),
        );
        let after = session.record_usage(&usage(1000, 500, 0), WINDOW);
        assert!((after.cache_pct_session - 50.0).abs() < 1e-9);
        assert_eq!(after.cache_write_tokens_session, 0);
    }

    #[test]
    fn cache_note_truth_table() {
        // 1. 冷启动：cached == 0 且 input > 0（会话首个请求的典型；TTL 过期落同一句）。
        assert_eq!(cache_note(&usage(1000, 0, 0)), Some(CacheNote::ColdStart));
        // 2. 大块摊薄：M438 实测现场 input 12786 / cached 6400 ⇒ 新增 6386 > 3200。
        assert_eq!(
            cache_note(&usage(12786, 6400, 0)),
            Some(CacheNote::BlockDilution)
        );
        // 3. 稳态（新增仅最后的不完整块）：新增 = 已缓存的一半整 —— 不大于，不标注。
        assert_eq!(cache_note(&usage(1500, 1000, 0)), None);
        // 4. 边界：恰好超过一半即标注。
        assert_eq!(
            cache_note(&usage(1501, 1000, 0)),
            Some(CacheNote::BlockDilution)
        );
        // 5. 命中率高的常态：无标注。
        assert_eq!(cache_note(&usage(10000, 9500, 0)), None);
        // 6. input == 0：谈不上命中率，不标注（也不落 ColdStart）。
        assert_eq!(cache_note(&usage(0, 0, 0)), None);
        // 7. cached == input（全命中）：无标注。
        assert_eq!(cache_note(&usage(1000, 1000, 0)), None);
        // 8. 异常读数（provider 报 cached > input）不下溢、不标注。
        assert_eq!(cache_note(&usage(100, 200, 0)), None);
    }

    #[test]
    fn usage_snapshot_serializes_new_key_set_only() {
        let snapshot = UsageSnapshot {
            ctx_pct: 67.2,
            cache_pct_session: 88.5,
            cache_pct_turn: 50.1,
            cache_write_tokens: 6174,
            cache_write_tokens_session: 12044,
            cache_note: Some(CacheNote::BlockDilution),
            input_tokens: 12786,
            cached_tokens: 6400,
            cached_tokens_session: 10300,
            context_window: 131_072,
            has_usage: true,
        };
        let value = serde_json::to_value(snapshot).unwrap();
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            vec![
                "cache_note",
                "cache_pct_session",
                "cache_pct_turn",
                "cache_write_tokens",
                "cache_write_tokens_session",
                "cached_tokens",
                "cached_tokens_session",
                "context_window",
                "ctx_pct",
                "has_usage",
                "input_tokens",
            ]
        );
        // 旧键退役：`cache_pct` 不再出现（复用旧键会留下「以为还是单回合」的静默陷阱）。
        assert!(value.get("cache_pct").is_none());
        // 成因标注按 snake_case 序列化（前端按值取文案）。
        assert_eq!(value["cache_note"], "block_dilution");
        assert_eq!(
            serde_json::to_value(CacheNote::ColdStart).unwrap(),
            "cold_start"
        );
        // 无标注时是 null（不是缺键）。
        let clean = serde_json::to_value(UsageSnapshot {
            cache_note: None,
            ..Default::default()
        })
        .unwrap();
        assert!(clean["cache_note"].is_null());
    }

    // ---- M526：恢复路径的读数重算（留存 → 种子 + 记录扫描 → 新会话） ----

    fn request_record(system: &str) -> serde_json::Value {
        serde_json::json!({
            "kind": "llm_request",
            "request": { "system": system, "messages": [] },
        })
    }

    fn response_record(input: u64, cached: u64, writes: u64) -> serde_json::Value {
        serde_json::json!({
            "kind": "llm_response",
            "text": "答",
            "usage": {
                "input_tokens": input,
                "cached_tokens": cached,
                "output_tokens": 1,
                "cache_write_tokens": writes,
            },
        })
    }

    #[test]
    fn usage_from_records_recomputes_session_cumulative() {
        // 两轮会话 + 一次压缩（内部调用，system 不同）+ 压缩后又一轮：压缩 usage 不计入。
        let compact_system = "压缩指令";
        let records = vec![
            request_record("sys"),
            response_record(1000, 200, 0),
            request_record("sys"),
            response_record(2000, 1800, 50),
            request_record(compact_system),
            response_record(99_999, 99_999, 99_999), // 压缩调用：MUST NOT 计入
            request_record("sys"),
            response_record(4000, 3900, 0),
        ];
        let (snapshot, totals) = usage_from_records(&records, "sys", WINDOW, Default::default());
        // Σcached ÷ Σinput = (200 + 1800 + 3900) ÷ (1000 + 2000 + 4000)（压缩轮排除）。
        assert!((snapshot.cache_pct_session - 5900.0 * 100.0 / 7000.0).abs() < 1e-9);
        assert!((snapshot.cache_pct_turn - 3900.0 * 100.0 / 4000.0).abs() < 1e-9);
        assert_eq!(snapshot.input_tokens, 4000);
        assert_eq!(snapshot.cached_tokens, 3900);
        assert_eq!(snapshot.cached_tokens_session, 5900);
        assert_eq!(snapshot.cache_write_tokens_session, 50);
        assert_eq!(snapshot.context_window, WINDOW);
        assert!(snapshot.has_usage);
        assert_eq!(totals.samples, 3);
        // 与 live 侧同一算法对拍：同输入灌进会话，读数逐字段相等。
        let mut session = test_session();
        for u in [
            usage(1000, 200, 0),
            usage(2000, 1800, 50),
            usage(4000, 3900, 0),
        ] {
            session.record_usage(&u, WINDOW);
        }
        assert_eq!(session.usage(), snapshot);
    }

    #[test]
    fn usage_from_records_ignores_responses_without_usage() {
        // 错误 / 空响应的 llm_response 不带 usage 块：不是一次可计的往返，跳过且消耗配对位。
        let records = vec![
            request_record("sys"),
            serde_json::json!({"kind": "llm_response", "text": "", "error": "harness_empty_response"}),
            request_record("sys"),
            response_record(1000, 500, 0),
        ];
        let (snapshot, totals) = usage_from_records(&records, "sys", WINDOW, Default::default());
        assert!(snapshot.has_usage);
        assert_eq!(totals.samples, 1);
        assert!((snapshot.cache_pct_session - 50.0).abs() < 1e-9);
    }

    #[test]
    fn usage_seed_parses_and_defaults() {
        // 落账 → 解析 round-trip：链式恢复的种子原样回来。
        let (snapshot, totals) = {
            let mut session = test_session();
            session.record_usage(&usage(1000, 200, 7), WINDOW);
            let snapshot = session.usage();
            let totals = CacheTotals {
                input: 1000,
                cached: 200,
                writes: 7,
                samples: 1,
            };
            (snapshot, totals)
        };
        let open = serde_json::json!({
            "kind": "session_open",
            "usage": serde_json::to_value(snapshot).unwrap(),
            "cache_totals": serde_json::to_value(totals).unwrap(),
        });
        let (usage, totals) = usage_seed(&open);
        assert_eq!(usage, snapshot);
        assert_eq!(totals.samples, 1);
        // 旧文件无种子键 ⇒ 零值缺省（has_usage false：从未发过请求的会话不假读数）。
        let (usage, totals) = usage_seed(&serde_json::json!({"kind": "session_open"}));
        assert!(!usage.has_usage);
        assert_eq!(totals.samples, 0);
        // 形状不符（手工改坏的文件）同样回落缺省，不炸。
        let (usage, _) = usage_seed(&serde_json::json!({"usage": "坏", "cache_totals": 42}));
        assert!(!usage.has_usage);
    }

    #[test]
    fn restore_usage_seeds_snapshot_and_totals() {
        // 恢复落种：快照即源会话最近一次真实读数；其后的累计从种子接着算（会话累计口径跨恢复不断档）。
        let records = vec![request_record("sys"), response_record(1000, 200, 0)];
        let (snapshot, totals) = usage_from_records(&records, "sys", WINDOW, Default::default());
        let mut session = test_session();
        session.restore_usage(snapshot, totals);
        assert_eq!(session.usage(), snapshot);
        assert!(session.usage().has_usage);
        let next = session.record_usage(&usage(3000, 2700, 0), WINDOW);
        // Σ = (200 + 2700) ÷ (1000 + 3000) —— 不是只从恢复后的新回合起算。
        assert!((next.cache_pct_session - 2900.0 * 100.0 / 4000.0).abs() < 1e-9);
    }

    // ---- 子运行用量分桶（change add-harness-subagents §5.1–5.3） ----

    fn subrun_record(
        model: &str,
        input: u64,
        cached: u64,
        writes: u64,
        output: u64,
        status: &str,
    ) -> serde_json::Value {
        serde_json::json!({
            "kind": "subrun",
            "run_id": "r-1",
            "segment": 1,
            "agent": "research",
            "description": "调研",
            "model": model,
            "status": status,
            "stopped_by": null,
            "rounds": 1,
            "denied_calls": 0,
            "usage": {
                "input_tokens": input,
                "cached_tokens": cached,
                "output_tokens": output,
                "cache_write_tokens": writes,
            },
        })
    }

    /// live 分桶表 == 恢复重算分桶表（tasks §5.3 的判据）：两个模型、partial、resume 的第二段、
    /// 零用量的失败段、并行乱序完成——逐字段相等。求和与记录顺序无关因此完成顺序不影响读数。
    #[test]
    fn subrun_usage_from_records_matches_live_buckets() {
        let records = vec![
            // model-b 先完成（并行乱序），model-a 的两段是 resume 的前后两段。
            subrun_record("model-b", 300, 100, 10, 20, "completed"),
            subrun_record("model-a", 1000, 200, 0, 50, "partial"),
            subrun_record("model-a", 400, 350, 5, 30, "completed"),
            subrun_record("model-b", 0, 0, 0, 0, "failed"),
        ];
        let recomputed = subrun_usage_from_records(&records, Default::default());

        let mut live = test_session();
        live.record_subrun_usage(
            "model-a",
            &Usage {
                input_tokens: 1000,
                cached_tokens: 200,
                output_tokens: 50,
                cache_write_tokens: 0,
            },
        );
        live.mark_subrun_segment("model-a");
        live.record_subrun_usage(
            "model-a",
            &Usage {
                input_tokens: 400,
                cached_tokens: 350,
                output_tokens: 30,
                cache_write_tokens: 5,
            },
        );
        live.mark_subrun_segment("model-a");
        live.record_subrun_usage(
            "model-b",
            &Usage {
                input_tokens: 300,
                cached_tokens: 100,
                output_tokens: 20,
                cache_write_tokens: 10,
            },
        );
        live.mark_subrun_segment("model-b");
        live.record_subrun_usage("model-b", &Usage::default());
        live.mark_subrun_segment("model-b");

        assert_eq!(live.subrun_usage(), &recomputed);
        let a = &recomputed["model-a"];
        assert_eq!(a.input, 1400);
        assert_eq!(a.cached, 550);
        assert_eq!(a.writes, 5);
        assert_eq!(a.output, 80);
        assert_eq!(a.samples, 2);
        assert_eq!(a.segments, 2);
        // 零用量段仍计 segments（「这一段发生过」是事实），samples 同进一。
        let b = &recomputed["model-b"];
        assert_eq!(b.input, 300);
        assert_eq!(b.samples, 2);
        assert_eq!(b.segments, 2);

        // 乱序：换一个完成顺序重算，结果逐字段相等。
        let mut reordered: Vec<serde_json::Value> = records.clone();
        reordered.reverse();
        assert_eq!(
            subrun_usage_from_records(&reordered, Default::default()),
            recomputed
        );
    }

    /// 逐 run 汇总（M822）：多段按 run_id 合并（rounds / steps / tokens / 用时求和，status 取
    /// 最近一段）；live 写入与留着重算逐字段相等。
    #[test]
    fn subrun_runs_merge_segments_and_match_restore() {
        let records = vec![
            serde_json::json!({
                "kind": "subrun", "run_id": "r1", "segment": 1, "agent": "research",
                "description": "两段任务", "model": "model-a", "background": true, "status": "partial",
                "stopped_by": "tokens", "rounds": 5, "denied_calls": 0,
                "tool_calls": 9, "duration_ms": 1200,
                "usage": {"input_tokens": 100, "cached_tokens": 40, "output_tokens": 7}
            }),
            serde_json::json!({
                "kind": "subrun", "run_id": "r1", "segment": 2, "agent": "research",
                "description": "两段任务", "model": "model-a", "background": true, "status": "completed",
                "rounds": 2, "denied_calls": 0,
                "tool_calls": 3, "duration_ms": 800,
                "usage": {"input_tokens": 50, "cached_tokens": 10, "output_tokens": 3}
            }),
            serde_json::json!({"kind": "llm_request"}),
        ];
        let recomputed = subrun_runs_from_records(&records, Default::default());
        let run = &recomputed["r1"];
        assert_eq!(run.status, "completed", "status 取最近一段");
        assert_eq!(run.stopped_by, None, "最近一段没有触顶原因");
        assert_eq!(run.rounds, 7);
        assert_eq!(run.segments, 2);
        assert_eq!(run.tool_calls, 12);
        assert_eq!(run.duration_ms, 2000);
        assert_eq!(run.input_tokens, 150);
        assert_eq!(run.cached_tokens, 50);
        assert_eq!(run.output_tokens, 10);

        // live 侧同一合并口径：两段 record_subrun_run 的结果与重算相等。
        let mut live = test_session();
        for segment in 1..=2u32 {
            let record = &records[(segment - 1) as usize];
            let usage = &record["usage"];
            live.record_subrun_run(SubrunRunSnapshot {
                run_id: "r1".into(),
                agent: "research".into(),
                description: "两段任务".into(),
                model: "model-a".into(),
                background: true,
                status: record["status"].as_str().unwrap().into(),
                stopped_by: record["stopped_by"].as_str().map(str::to_string),
                rounds: record["rounds"].as_u64().unwrap() as u32,
                segments: segment,
                input_tokens: usage["input_tokens"].as_u64().unwrap(),
                cached_tokens: usage["cached_tokens"].as_u64().unwrap(),
                output_tokens: usage["output_tokens"].as_u64().unwrap(),
                duration_ms: record["duration_ms"].as_u64().unwrap(),
                tool_calls: record["tool_calls"].as_u64().unwrap() as u32,
            });
        }
        assert_eq!(live.subrun_runs.values().next(), Some(run));
    }

    /// 逐 run 汇总的 session_open 种子（M822）：sidecar → restore（新文件只带种子）→ 再 restore
    /// 必须得到同一份汇总；压缩边界同一口径。
    #[test]
    fn subrun_runs_seed_round_trips_and_chains() {
        let mut session = test_session();
        session.record_subrun_run(SubrunRunSnapshot {
            run_id: "r1".into(),
            agent: "research".into(),
            description: "两段任务".into(),
            model: "model-a".into(),
            background: true,
            status: "partial".into(),
            stopped_by: Some("tokens".into()),
            rounds: 5,
            segments: 1,
            input_tokens: 100,
            cached_tokens: 40,
            output_tokens: 7,
            duration_ms: 1200,
            tool_calls: 9,
        });
        // 第一次恢复：新文件 session_open 带种子，没有旧 sidecar。
        let open = serde_json::json!({
            "subrun_runs": serde_json::to_value(session.subrun_runs()).unwrap(),
        });
        let seeded = subrun_runs_seed(&open);
        assert_eq!(seeded, *session.subrun_runs());
        let restored = subrun_runs_from_records(&[], seeded);
        assert_eq!(restored, *session.subrun_runs());
        // 第二次恢复：再序列化一次，仍逐字段相等（链式恢复不断档）。
        let open2 = serde_json::json!({
            "subrun_runs": serde_json::to_value(&restored).unwrap(),
        });
        assert_eq!(
            subrun_runs_from_records(&[], subrun_runs_seed(&open2)),
            restored
        );
        // 压缩边界：Session 上的汇总就是 pending open 的种子取值面。
        assert_eq!(session.subrun_runs().len(), 1);
    }

    /// `subrun` 记录不影响父会话自己的读数（ctx% / cache% 只由父的往返算）。
    #[test]
    fn subrun_records_do_not_change_parent_readings() {
        let mut records = vec![request_record("sys"), response_record(1000, 200, 0)];
        records.push(subrun_record(
            "model-a",
            999_999,
            999_999,
            7,
            999,
            "completed",
        ));
        records.push(request_record("sys"));
        records.push(response_record(2000, 1800, 5));
        let with_subruns = usage_from_records(&records, "sys", WINDOW, Default::default());
        // 与不含 subrun 记录的同一序列重算一致。
        let without_subruns: Vec<serde_json::Value> = records
            .iter()
            .filter(|record| record["kind"] != "subrun")
            .cloned()
            .collect();
        let expected = usage_from_records(&without_subruns, "sys", WINDOW, Default::default());
        assert_eq!(with_subruns, expected);
        // subrun 记录不会吃掉紧随请求的配对位：父会话的最近一次读数仍是自己的往返。
        assert_eq!(with_subruns.0.input_tokens, 2000);
        assert_eq!(with_subruns.1.samples, 2);
    }

    /// 链式恢复的种子：`session_open.subrun_usage` 落账 → 解析 round-trip；重算 = 种子 +
    /// 新记录（压缩 / 恢复开的新文件没有旧 `subrun` sidecar，桶不能从零起算）。
    #[test]
    fn subrun_usage_seed_round_trips_and_chains() {
        let mut session = test_session();
        session.record_subrun_usage("model-a", &usage(1000, 200, 0));
        session.mark_subrun_segment("model-a");
        let open = serde_json::json!({
            "kind": "session_open",
            "subrun_usage": serde_json::to_value(session.subrun_usage()).unwrap(),
        });
        let seed = subrun_usage_seed(&open);
        assert_eq!(&seed, session.subrun_usage());

        // 新文件里只有压缩 / 恢复之后的新段：重算 = 种子 + 记录。
        let records = vec![subrun_record("model-a", 500, 400, 3, 10, "completed")];
        let recomputed = subrun_usage_from_records(&records, seed.clone());
        assert_eq!(recomputed["model-a"].input, 1500);
        assert_eq!(recomputed["model-a"].writes, 3);
        assert_eq!(recomputed["model-a"].segments, 2);

        // 旧文件无种子键 / 形状不符 ⇒ 空表（不炸）。
        assert!(subrun_usage_seed(&serde_json::json!({"kind": "session_open"})).is_empty());
        assert!(subrun_usage_seed(&serde_json::json!({"subrun_usage": "坏"})).is_empty());
        // 手工改坏的单条记录（缺 model / usage 形状不符）跳过但不炸。
        let broken = vec![
            serde_json::json!({"kind": "subrun", "usage": {"input_tokens": 1}}),
            serde_json::json!({"kind": "subrun", "model": "model-a", "usage": "坏"}),
        ];
        let recovered = subrun_usage_from_records(&broken, Default::default());
        assert_eq!(recovered["model-a"].segments, 1);
        assert_eq!(recovered["model-a"].input, 0);
    }

    /// 恢复落种：分桶表整体换入后，后续段接着累加（与 live 同一条路径）。
    #[test]
    fn restore_subrun_usage_seeds_buckets() {
        let mut session = test_session();
        let mut seed = std::collections::BTreeMap::new();
        seed.insert(
            "model-a".to_string(),
            SubrunUsage {
                input: 1000,
                cached: 200,
                writes: 0,
                output: 50,
                samples: 1,
                segments: 1,
            },
        );
        session.restore_subrun_usage(seed);
        session.record_subrun_usage("model-a", &usage(500, 400, 3));
        session.mark_subrun_segment("model-a");
        let bucket = &session.subrun_usage()["model-a"];
        assert_eq!(bucket.input, 1500);
        assert_eq!(bucket.cached, 600);
        assert_eq!(bucket.writes, 3);
        assert_eq!(bucket.samples, 2);
        assert_eq!(bucket.segments, 2);
    }

    // ── 轮次状态机（change add-harness-activity-presence tasks 1.1 / 1.4）───────────────
    //
    // 两个读口由**同一个** `TurnPhase` 派生：协议读 `is_busy()`（`phase != Idle`，六个既有
    // 读点的语义逐字不变）与呈现读 `in_flight()`（仅 `Running`）。三条用例分别对「两读各存
    // 一份」「Finishing 被当成 Idle」「Finishing 被当成在途」三种错误实现有区分度。

    /// 三态转移：`Idle → Running → Finishing → Idle`，且每态两个读口的取值如下表。
    ///
    /// 区分度：把 `in_flight()` 实现成 `is_busy()` 的别名（不区分 Finishing）时中间一行必红；
    /// 把 `is_busy()` 实现成 `in_flight()` 的别名时第 3 行必红——那正是 r2 P2-1 的现场
    /// （终态后、释放前的发送会被误判为可发送）。
    #[test]
    fn turn_phase_derives_both_reads() {
        let mut session = test_session();
        assert_eq!(session.turn_phase(), TurnPhase::Idle);
        assert!(!session.is_busy());
        assert!(!session.in_flight());

        session.begin_turn();
        assert_eq!(session.turn_phase(), TurnPhase::Running);
        assert!(session.is_busy(), "Running：协议读为占用");
        assert!(session.in_flight(), "Running：呈现读为在途");

        session.finish_turn();
        assert_eq!(session.turn_phase(), TurnPhase::Finishing);
        assert!(
            session.is_busy(),
            "Finishing：协议读仍为占用（在途拒绝语义不变）"
        );
        assert!(
            !session.in_flight(),
            "Finishing：呈现读已不在途——窗口由后端一等状态承担"
        );

        session.end_turn();
        assert_eq!(session.turn_phase(), TurnPhase::Idle);
        assert!(!session.is_busy());
        assert!(!session.in_flight());
    }

    /// 幂等与不复活：`finish_turn` 只在 `Running` 上前移（重复终态不残留、也不把 Idle 拉回
    /// 占用）；`end_turn` 任意态都回 Idle（`release_turn` 今天的幂等语义）。
    #[test]
    fn turn_phase_transitions_are_idempotent() {
        let mut session = test_session();
        // 终态收口之后的重复终态：停在 Finishing，不回落也不二次推进。
        session.begin_turn();
        session.finish_turn();
        session.finish_turn();
        assert_eq!(session.turn_phase(), TurnPhase::Finishing);
        // Idle 上的终态收口（事件缺口 / 迟到终态）不得把会话拉回占用态。
        session.end_turn();
        session.finish_turn();
        assert_eq!(
            session.turn_phase(),
            TurnPhase::Idle,
            "Idle + 终态不得变占用"
        );
        // release 幂等：任意态都回 Idle。
        session.begin_turn();
        session.end_turn();
        session.end_turn();
        assert!(!session.is_busy());
    }

    /// 快照的呈现读：三态各自取值，键恒在场（面板读的是 JSON 键，不是 Rust 字段）。
    ///
    /// 区分度：把 `in_flight` 写成 `busy` 的别名时中间一行必红；空态快照漏键时最后一段必红
    /// （面板对缺键的宽容读法会退化成「事件驱动的两态」，即本次改动等于没生效）。
    #[test]
    fn snapshot_reports_in_flight_per_phase() {
        let mut session = test_session();
        let idle = serde_json::to_value(session.snapshot(85.0, true)).unwrap();
        assert_eq!(idle["in_flight"], serde_json::json!(false), "Idle：不在途");
        assert!(idle.get("busy").is_none(), "协议位 MUST NOT 进快照：{idle}");

        session.begin_turn();
        let running = serde_json::to_value(session.snapshot(85.0, true)).unwrap();
        assert_eq!(
            running["in_flight"],
            serde_json::json!(true),
            "Running：在途"
        );

        session.finish_turn();
        let finishing = serde_json::to_value(session.snapshot(85.0, true)).unwrap();
        assert_eq!(
            finishing["in_flight"],
            serde_json::json!(false),
            "Finishing：终态已发、尚未释放，呈现读为不在途"
        );

        // 空态快照同形：键恒在场且为 false（面板据此收口，不必区分「旧后端缺键」与「空会话」）。
        let empty = serde_json::to_value(StateSnapshot::empty("vault-a", 85.0, true)).unwrap();
        assert_eq!(empty["in_flight"], serde_json::json!(false));
    }

    // ---- change add-harness-turn-retry-nov23：失败状态生命周期（R2 / R7 / R17）----

    /// R2 / R7：可重试失败在快照里在场；`begin_turn` 推进世代并清空；`done` / `aborted` /
    /// 不可重试失败由调用侧不登记（这里断言「未登记 = 缺键」的基线）；新会话对象无失败。
    #[test]
    fn failed_state_lifecycle_and_snapshot() {
        let mut session = test_session();
        // 基线：空态快照缺键。
        let snapshot = serde_json::to_value(session.snapshot(85.0, true)).unwrap();
        assert!(
            snapshot.get("retry").is_none(),
            "无失败时 retry 必须缺键（不写 null）"
        );
        // 开一轮 → 世代推进；登记失败。
        session.begin_turn();
        assert_eq!(session.turn_seq(), 1);
        session.push_input(serde_json::json!({"role":"user","content":[]}));
        session.record_failed(session.turn_seq(), session.input_len(), "问题".into());
        session.finish_turn();
        session.end_turn();
        let snapshot = serde_json::to_value(session.snapshot(85.0, true)).unwrap();
        assert_eq!(snapshot["retry"], serde_json::json!({"turn": 1}));
        assert!(session.failed().is_some());
        // 读回：take 后为空、restore 放回。
        let failed = session.take_failed().expect("失败记录在场");
        assert_eq!(failed.turn, 1);
        assert_eq!(failed.input_len, 1);
        assert_eq!(failed.user_text, "问题");
        assert!(session.failed().is_none());
        session.restore_failed(failed);
        assert!(session.failed().is_some());
        // `begin_turn`（发送 / 重试 / 自动回合）：推进世代并清空失败。
        session.begin_turn();
        assert_eq!(session.turn_seq(), 2);
        assert!(session.failed().is_none(), "新轮次开始必须清空旧失败");
        let snapshot = serde_json::to_value(session.snapshot(85.0, true)).unwrap();
        assert!(snapshot.get("retry").is_none());
        // `rollback_turn_seq` 与 restore 配套：世代退回失败时的值。
        session.rollback_turn_seq(1);
        assert_eq!(session.turn_seq(), 1);
    }

    /// R17：`FailedTurn` 字段收敛为 turn / input_len / user_text（穷尽模式——多一个字段
    /// 即编译错，不会静默长回来）。
    #[test]
    fn failed_turn_has_exactly_three_fields() {
        let failed = FailedTurn {
            turn: 7,
            input_len: 3,
            user_text: "x".into(),
        };
        let FailedTurn {
            turn,
            input_len,
            user_text,
        } = failed;
        assert_eq!((turn, input_len, user_text.as_str()), (7, 3, "x"));
    }

    /// R7：空态快照同形缺键（`StateSnapshot::empty` 不写 `retry:null`）。
    #[test]
    fn empty_snapshot_has_no_retry_key() {
        let empty = serde_json::to_value(StateSnapshot::empty("vault-a", 85.0, true)).unwrap();
        assert!(empty.get("retry").is_none());
    }
}
