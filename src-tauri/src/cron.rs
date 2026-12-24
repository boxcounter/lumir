//! cron 通用任务机制——判定、时间换算与触发去重状态（change add-cron-runtime-daemon）。
//!
//! 本模块是机制里**没有 tauri 依赖**的那一半（ADR 0002 第 7 条）：
//!
//! - [`decide`]：唯一的判定函数（design §3）。**纯函数**——不读时钟、不碰磁盘，四个触发源
//!   （定时器 / 启动 / 主窗口获得焦点 / 目标 vault 打开成功）都只走它。定时器 tick 因此是
//!   纯内存比较，冷启动与 keypress-to-paint 合同零接触面。
//! - [`plan`]：判定 + 派发策略的唯一合成点（design §5）。也是纯函数——「到点后该投通知、
//!   该发起运行、还是该落一条 skip」在进副作用之前就已决定，副作用（通知、事件、写盘）全在
//!   `lib.rs` 的接线层。
//! - [`handoff`]：运行交接载荷（`RunSpec` + 任务载荷）的**唯一**合成点（change
//!   add-harness-subagents design §2.4）。同样纯函数——定时派发与点击发起共用它，接线层只把
//!   结果 emit 出去。
//! - [`plan_click`]：点击通知的落点（`Defer` / `Run` / `OpenSession` / `FocusOnly` / `Reject`）
//!   的唯一判定点（M752）。纯函数——接线层只执行，不再自行判「桥是否就绪 / 今日是否点过」。
//! - [`DeliveryRetry`]：投递失败后的重试节奏（M637）。纯状态机——指数退避与当日失败上限都在
//!   这里，时刻由调用方注入；重试动作与日志策略在接线层（`lib.rs`）。
//! - `at` / `days` 解析与本地时间换算（[`chrono::Local`]；判定接受**注入**的 [`LocalNow`]，
//!   单测不依赖系统时区）。
//! - `cron-state.json` 的读写（原子替换、四类读取失败一律视为「无状态」）。
//!
//! ## 机制不知道任务要做什么
//!
//! 本模块认的只有「调度 + 会话形态 + 触达策略」：任务要写哪个文件、路径怎么拼、完成条件是
//! 什么，全都由 `prompt` 与目标 vault 的 `AGENTS.md` 表达（design §2）。因此这里没有、也
//! MUST NOT 出现任何任务 id、样例路径或样例小节标题的字面量。
//!
//! ## 时间口径（design §4.3）
//!
//! - **应触发时刻**（change add-cron-hourly-schedule-dec21）：判据是「本地时钟已越过该任务的一个
//!   应触发时刻、且该时刻尚未触发过」，不是「恰好等于 `at`」——tick 抖动、休眠、晚启动都不影响
//!   正确性。时刻集合由 `at` 与 `every_hours` 派生（[`latest_due_moment`] 是唯一的派生入口）。
//! - **DST 跳过的小时**：网格上那个本地时刻不存在，该时刻自然跳过。
//! - **DST 重复的小时 / 时钟回拨**：`last_fired` 的高水位语义（早于等于该时刻都不再派发）把第二次
//!   抑制掉；回拨到昨日时既有记录**保留不删**，最多抑制当天一次触发（保守方向）。
//! - **只补最晚一个、跨日不补**：今天之内错过多个应触发时刻只补最晚一个；昨天及更早的时刻一律
//!   不补、不计入 `missed`。

pub mod script_approvals;
pub mod script_management;
pub mod script_runner;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Datelike, FixedOffset, Local, TimeZone, Timelike};
use serde::{Deserialize, Serialize};

use crate::commands::CommandError;
use crate::config::{
    CronTask, CronTaskIssue, CronWeekday, DeliveryPolicy, SessionShape, UiLanguage,
};
use crate::fs_io;
use crate::harness::run::{
    ApprovalPolicy, RunBudget, RunOrigin, RunSpec, SessionTarget, ToolPolicy,
};
use crate::harness::tools::{LANDING_TOOL_NAME, TOOL_NAMES};

/// 定时器 tick 周期：30s 一次纯内存比较（design §4.1）。任务量在几十条以内无感。
pub const TICK: Duration = Duration::from_secs(30);

/// 触发去重状态的 schema 版本。读取时与实现不符即视为「无状态」（design §8）。
///
/// 版本 2（change add-cron-hourly-schedule-dec21）：`last_fired` 由本地日期改为应触发时刻
/// （`YYYY-MM-DD HH:MM`）。版本 1 的旧档按「version 与实现不符」处理，零迁移代码。
pub const STATE_VERSION: u32 = 2;

/// 触发去重状态文件名（配置目录根下，与 `window-state.json` / `vault-sessions/` 同级）。
pub const STATE_FILE_NAME: &str = "cron-state.json";

// ---------------------------------------------------------------------------
// 触发源与时间
// ---------------------------------------------------------------------------

/// 触发源（design §4）：定时器 + 三个拉取兜底时机。四者共用同一个判定函数，差别只在
/// 「何时调用」与「当日跳过的任务要不要再试一次」。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trigger {
    /// 进程内 30s tick。
    Timer,
    /// 启动就绪后一次。
    Startup,
    /// 主窗口获得焦点（200ms 内合并）。
    Focus,
    /// 目标 vault 打开成功后一次。
    VaultOpen,
    /// 用户点击通知后发起的一次运行（`cron:run` 的 `trigger=click` + `Interactive` 槽位，
    /// design §5.1）。
    Click,
    /// 「立即运行」按钮发起的一次运行（change add-cron-task-visibility-dec20）：交互会话
    /// 槽位、来源 `manual`，与 `Click` 同一段发起实现。
    Manual,
}

impl Trigger {
    /// 诊断事件里的字面量（`cron_notified.trigger` / `cron_run_started.trigger`）。
    pub fn as_str(self) -> &'static str {
        match self {
            Trigger::Timer => "timer",
            Trigger::Startup => "startup",
            Trigger::Focus => "focus",
            Trigger::VaultOpen => "vault-open",
            Trigger::Click => "click",
            Trigger::Manual => "manual",
        }
    }

    /// 拉取兜底（启动 / 焦点 / vault 打开）。当日被跳过的任务允许它们重试；定时器不重试
    /// （design §6.5：避免日志噪音，补跑落在下一次拉取触发）。
    pub fn is_pull(self) -> bool {
        matches!(self, Trigger::Startup | Trigger::Focus | Trigger::VaultOpen)
    }
}

/// 注入的「本地当前时间」：判定的全部时间输入，构造与判定分离，单测因此不读系统时区。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalNow {
    /// 本地日期 `YYYY-MM-DD`——通知台账与点击去重的键（`last_fired` 的键是应触发时刻，见
    /// [`Moment`]）。
    pub date: String,
    pub weekday: CronWeekday,
    /// 本地时钟自午夜起的分钟数（0..=1439）。
    pub minutes_since_midnight: u16,
}

impl LocalNow {
    /// 从带本地偏移的时刻构造（`Local::now().fixed_offset()` 或测试里的固定偏移）。
    pub fn from_datetime(dt: DateTime<FixedOffset>) -> Self {
        let weekday = match dt.weekday() {
            chrono::Weekday::Mon => CronWeekday::Mon,
            chrono::Weekday::Tue => CronWeekday::Tue,
            chrono::Weekday::Wed => CronWeekday::Wed,
            chrono::Weekday::Thu => CronWeekday::Thu,
            chrono::Weekday::Fri => CronWeekday::Fri,
            chrono::Weekday::Sat => CronWeekday::Sat,
            chrono::Weekday::Sun => CronWeekday::Sun,
        };
        Self {
            date: dt.date_naive().to_string(),
            weekday,
            minutes_since_midnight: (dt.hour() * 60 + dt.minute()) as u16,
        }
    }

    /// 本机本地时间（唯一读时钟的地方；判定函数只收注入值）。
    pub fn now() -> Self {
        Self::from_datetime(Local::now().fixed_offset())
    }
}

// ---------------------------------------------------------------------------
// 解析：at / days
// ---------------------------------------------------------------------------

/// `at` 的解析：`HH:MM`（`00:00`–`23:59`）⇒ 自午夜起的分钟数。
///
/// 严格形态——恰好 5 个字符、冒号在第 3 位、四位都是 ASCII 数字，**不接受**首尾空白 / 单
/// 位数小时 / 缺冒号。非法时返回人话原因（校验 warning 与诊断事件共用这一条文案，避免第二
/// 处真源）。
pub fn parse_at(text: &str) -> Result<u16, &'static str> {
    const REASON: &str = "非法（应为 HH:MM 的 24 小时制时间，00:00–23:59）";
    let bytes = text.as_bytes();
    if bytes.len() != 5
        || bytes[2] != b':'
        || !bytes[..2]
            .iter()
            .chain(bytes[3..].iter())
            .all(|byte| byte.is_ascii_digit())
    {
        return Err(REASON);
    }
    let hour = (bytes[0] - b'0') as u16 * 10 + (bytes[1] - b'0') as u16;
    let minute = (bytes[3] - b'0') as u16 * 10 + (bytes[4] - b'0') as u16;
    if hour > 23 || minute > 59 {
        return Err(REASON);
    }
    Ok(hour * 60 + minute)
}

/// `days` 元素的闭集合解析：`mon` … `sun`。未知取值返回 `None`（校验期丢该项 + warning）。
///
/// 取值表只有一份（[`CronWeekday::as_str`]），这里只是它在调度侧的入口——`at` / `days` 的
/// 解析口径归本模块（design §9），名字清单不在这里再抄一遍。
pub fn parse_weekday(text: &str) -> Option<CronWeekday> {
    CronWeekday::parse(text)
}

// ---------------------------------------------------------------------------
// 判定函数
// ---------------------------------------------------------------------------

/// 应触发时刻（change add-cron-hourly-schedule-dec21）：本地日期 + 自午夜起的分钟数。判定、
/// 去重状态（`last_fired` 的时刻键）、下一次触发与「错过次数」全部只认这一种形态。
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct Moment {
    /// 本地日期 `YYYY-MM-DD`。
    pub date: String,
    /// 自午夜起的分钟数（0..=1439）。
    pub minutes: u16,
}

impl Moment {
    /// 时刻键（`YYYY-MM-DD HH:MM`）：`last_fired` 的写入值与 skip 去重的键。
    pub fn key(&self) -> String {
        moment_key(&self.date, self.minutes)
    }
}

/// 时刻键的**唯一**写法（`YYYY-MM-DD HH:MM`；与 `LocalNow::date` 同口径的串形态，仍然不用
/// `serde` 时间类型）。
pub fn moment_key(date: &str, minutes: u16) -> String {
    format!("{date} {:02}:{:02}", minutes / 60, minutes % 60)
}

/// 解析时刻键；形态不对返回 `None`（调用方按「没有去重状态」处理，不抛错、不阻断）。
pub fn parse_moment(text: &str) -> Option<Moment> {
    let (date, time) = text.split_once(' ')?;
    if date.len() != 10 || chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err() {
        return None;
    }
    Some(Moment {
        date: date.to_string(),
        minutes: parse_at(time).ok()?,
    })
}

/// `every_hours` 的解析（change add-cron-hourly-schedule-dec21）：整数 `1..=23`。
///
/// 装载期校验与 `cron_task_create` 共用这一条原因文案（与 [`parse_at`] 同族——频率是任务的
/// 核心设定，非法即丢项，MUST NOT 回落到每日一次）。
pub fn parse_every_hours(value: &serde_json::Value) -> Result<u16, &'static str> {
    const REASON: &str = "非法（应为 1–23 的整数小时）";
    match value.as_u64() {
        Some(hours) if (1..=23).contains(&hours) => Ok(hours as u16),
        _ => Err(REASON),
    }
}

/// 网格步长（分钟）：缺省 `every_hours` = 每天只有 `at` 一个时刻（步长一天）。
fn step_minutes(every_hours: Option<u16>) -> i64 {
    every_hours.map_or(24 * 60, |hours| i64::from(hours) * 60)
}

/// 本地日期的序数（天）：网格相位与跨日连续性的换算基准。
fn day_ordinal(date: &str) -> Option<i64> {
    chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .ok()
        .map(|date| i64::from(date.num_days_from_ce()))
}

/// 该本地时刻是否落在以 `at` 为相位、每隔 `step` 分钟的**连续均匀网格**上
/// （`at + k × step`，k 为整数，跨日连续）。
fn on_grid(at_minutes: u16, step: i64, date: &str, minutes: u16) -> bool {
    day_ordinal(date).is_some_and(|days| {
        (days * 24 * 60 + i64::from(minutes) - i64::from(at_minutes)).rem_euclid(step) == 0
    })
}

/// 本地日期的星期（`days` 过滤按每个应触发时刻所在本地日期判定）。
fn weekday_of(date: chrono::NaiveDate) -> CronWeekday {
    match date.weekday() {
        chrono::Weekday::Mon => CronWeekday::Mon,
        chrono::Weekday::Tue => CronWeekday::Tue,
        chrono::Weekday::Wed => CronWeekday::Wed,
        chrono::Weekday::Thu => CronWeekday::Thu,
        chrono::Weekday::Fri => CronWeekday::Fri,
        chrono::Weekday::Sat => CronWeekday::Sat,
        chrono::Weekday::Sun => CronWeekday::Sun,
    }
}

/// 最晚一个**可派发**的应触发时刻（change add-cron-hourly-schedule-dec21 design §2）：满足
/// 「所在本地日期 = 今天、`last_fired < f ≤ now`、命中 `days`」的 `f` 里最晚的一个；不存在 ⇒
/// `None`。
///
/// 判定函数（[`decide`]）、注册 / 恢复种子（[`plan_reload`]）与批准卡的「今天还触不触发」
/// （[`create_preview`]）共用这一个派生入口，MUST NOT 各自再写一份调度逻辑。
pub fn latest_due_moment(
    at_minutes: u16,
    every_hours: Option<u16>,
    days: &[CronWeekday],
    now: &LocalNow,
    last_fired: Option<&str>,
) -> Option<Moment> {
    if !days.contains(&now.weekday) {
        return None;
    }
    let step = step_minutes(every_hours);
    let high_water = last_fired.and_then(parse_moment);
    let mut minutes = now.minutes_since_midnight;
    loop {
        if on_grid(at_minutes, step, &now.date, minutes) {
            let candidate = Moment {
                date: now.date.clone(),
                minutes,
            };
            // 高水位语义：早于等于 `last_fired` 的时刻都不再派发——今天更早的时刻因此也不必再看。
            return match high_water {
                Some(fired) if fired >= candidate => None,
                _ => Some(candidate),
            };
        }
        if minutes == 0 {
            return None;
        }
        minutes -= 1;
    }
}

/// 本次派发因「只补最晚一个」跳过的更早应触发时刻数（design §4）：严格位于 `last_fired` 与本次
/// 触发时刻 `f` 之间（开区间）、命中 `days`、且所在本地日期 = 今天的时刻个数。昨天及更早的时刻
/// 不补、不计入。无 `last_fired`（首次触发）时是今天在 `f` 之前的全部网格时刻。
pub fn missed_before(
    at_minutes: u16,
    every_hours: Option<u16>,
    days: &[CronWeekday],
    now: &LocalNow,
    last_fired: Option<&str>,
    fired: &Moment,
) -> u64 {
    if fired.date != now.date || !days.contains(&now.weekday) {
        return 0;
    }
    let step = step_minutes(every_hours);
    let low = last_fired
        .and_then(parse_moment)
        .filter(|moment| moment.date == now.date)
        .map(|moment| moment.minutes);
    let mut missed = 0;
    for minutes in 0..fired.minutes {
        if !on_grid(at_minutes, step, &now.date, minutes) {
            continue;
        }
        if low.is_some_and(|low| minutes <= low) {
            continue;
        }
        missed += 1;
    }
    missed
}

/// 判定函数的输入（design §3）：`at` 解析值、`every_hours`、`days`、注入的本地时间、去重状态。
pub struct CheckInput<'a> {
    pub at_minutes: u16,
    /// 小时间隔（缺省 = 每日一次）。
    pub every_hours: Option<u16>,
    pub days: &'a [CronWeekday],
    pub now: &'a LocalNow,
    pub last_fired: Option<&'a str>,
    /// 暂停态：`true` 时无论是否到点都不动作（change add-cron-task-visibility-dec20）。
    pub paused: bool,
}

/// 判定结果。**没有「已满足」这一档**——「这个时刻是不是真的需要做事」由 prompt 在运行时判断，
/// 机制只保证「同一应触发时刻至多触发一次」（design §3）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    /// 未到点、今天不轮到这个任务、或该时刻已触发过（含被种子覆盖）。
    NotDue,
    /// 有一个可派发的应触发时刻（最晚的那个）。
    Fire(Moment),
}

/// **纯函数**：不读时钟、不碰磁盘。四个触发源都只走它。
pub fn decide(input: &CheckInput) -> Decision {
    // 暂停态先判：暂停的任务无论是否到点都不动作（MUST NOT 投通知、MUST NOT 发起运行、
    // MUST NOT 写 last_fired）。复用 Decision::NotDue——「不动作」对调用方是同一个事实。
    if input.paused {
        return Decision::NotDue;
    }
    match latest_due_moment(
        input.at_minutes,
        input.every_hours,
        input.days,
        input.now,
        input.last_fired,
    ) {
        Some(moment) => Decision::Fire(moment),
        None => Decision::NotDue,
    }
}

/// 下一次触发时间（列表显示用；change add-cron-task-visibility-dec20 design §1）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NextFire {
    /// 本地日期 `YYYY-MM-DD`。
    pub date: String,
    /// 自午夜起的分钟数（网格上那个时刻；每日任务即 `at` 的解析值）。
    pub minutes: u16,
}

/// 计算下一次触发：在应触发时刻集合上找「> now 的最小且命中 `days` 的时刻」（change
/// add-cron-hourly-schedule-dec21 design §5）。后端用同一份时刻集合派生算出，前端不重算
/// （避免第二份调度逻辑）。`None` = 已暂停（没有下一次触发）。
pub fn next_fire(
    days: &[CronWeekday],
    at_minutes: u16,
    every_hours: Option<u16>,
    now: &LocalNow,
    paused: bool,
) -> Option<NextFire> {
    if paused {
        return None;
    }
    let step = step_minutes(every_hours);
    let today = chrono::NaiveDate::parse_from_str(&now.date, "%Y-%m-%d").ok()?;
    // 今天从「现在之后」找起，其后每天从零点找起；`days` 非空，至多 7 天内必命中。
    for offset in 0..=7i64 {
        let date = today + chrono::Duration::days(offset);
        if !days.contains(&weekday_of(date)) {
            continue;
        }
        let date_text = date.to_string();
        let start = if offset == 0 {
            now.minutes_since_midnight.saturating_add(1)
        } else {
            0
        };
        let mut minutes = start;
        while minutes < 24 * 60 {
            if on_grid(at_minutes, step, &date_text, minutes) {
                return Some(NextFire {
                    date: date_text,
                    minutes,
                });
            }
            minutes += 1;
        }
    }
    None
}

// ---------------------------------------------------------------------------
// 派发策略（判定 + 触达策略的唯一合成点）
// ---------------------------------------------------------------------------

/// 一次不派发的原因（`cron_run_skipped.reason` 的闭集合）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkipReason {
    /// 该任务上一次运行仍在进行中（同一任务同一时刻至多一个在途运行）。
    Busy,
    /// 目标 vault 从未在 Lumir 里打开过（注册表里没有它的稳定 id；change
    /// add-cron-cross-vault-run-dec21 D2）。
    VaultUnregistered,
    /// 目标目录不存在或不可读。
    VaultUnavailable,
    /// 目标 vault 的权限策略文件不可读或非法（fail-closed）。
    PolicyInvalid,
    /// 后台运行等 provider 许可超过上限（未发起；下一次拉取触发重新评估）。
    ProviderQueueTimeout,
}

impl SkipReason {
    pub fn as_str(self) -> &'static str {
        match self {
            SkipReason::Busy => "busy",
            SkipReason::VaultUnregistered => "vault_unregistered",
            SkipReason::VaultUnavailable => "vault_unavailable",
            SkipReason::PolicyInvalid => "policy_invalid",
            SkipReason::ProviderQueueTimeout => "provider_queue_timeout",
        }
    }
}

/// 一次派发对应的应触发时刻与它跳过的更早时刻数（写去重状态与运行记录用；change
/// add-cron-hourly-schedule-dec21）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Dispatch {
    /// 本次派发的应触发时刻（`last_fired` 写它的时刻键）。
    pub moment: Moment,
    /// 因「只补最晚一个」被跳过的更早时刻数（今天；无则 0）。
    pub missed: u64,
}

/// 到点后该做什么（副作用在执行层）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Plan {
    /// 无需动作：未到点 / 该时刻已触发 / 定时器遇到该时刻已跳过的任务。
    Idle,
    /// `notify-then-run`：投「到点」通知；投递成功才写 `last_fired`。
    Notify(Dispatch),
    /// `run-then-notify` / `silent-run`：发起运行交接；交接被接受才写 `last_fired`。
    Handoff(Dispatch),
    /// 不派发，落 `cron_run_skipped(reason)`。
    Skip(SkipReason, Moment),
}

/// [`plan`] 的输入：判定输入 + 派发所需的运行时事实（全部注入，不读任何全局状态）。
pub struct PlanInput<'a> {
    pub task: &'a CronTask,
    pub at_minutes: u16,
    pub now: &'a LocalNow,
    pub last_fired: Option<&'a str>,
    /// 该任务是否已有在途运行。
    pub inflight: bool,
    /// 该任务是否已发起一次无人值守运行、但**尚未被接受**（正在做交接前的可派发性检查或
    /// 等 provider 许可）。这一轮不动作：既不重复派发，也不落 skip——那一次发起自有它的终局。
    pub pending_start: bool,
    /// 该任务在**哪个应触发时刻**已经落过一条 `cron_run_skipped`（同一时刻内去重，避免日志噪音；
    /// 下一个时刻是新的派发，不受上一时刻的 skip 影响）。
    pub skipped_moment: Option<&'a str>,
    pub trigger: Trigger,
    /// 暂停态（`task.paused` 原值）：透传给 [`decide`] 的「未暂停」条件。
    pub paused: bool,
}

/// 判定 + 派发策略的**唯一合成点**：纯函数。
///
/// 规则（design §5 / §5.4；change add-cron-cross-vault-run-dec21 的 D4 / D5）：
/// 1. [`decide`] 不给 `Fire` ⇒ `Idle`；
/// 2. 定时器遇到「该应触发时刻已跳过」的任务不再尝试（补跑交给下一次拉取触发）；
/// 3. `notify-then-run` 只投通知——点击以前没有任何模型调用；
/// 4. `run-then-notify` / `silent-run` 要发起运行：已有在途运行 ⇒ `busy`；已发起未接受
///    （`pending_start`）⇒ `Idle`；否则一律 `Handoff`——**目标 vault 是否当前打开、当前有没有
///    打开 vault、前端接线层是否就绪都不再是前提**（无人值守运行按目标 vault 在后台起跑，
///    绝不切换用户当前 vault）。可派发性（目标是否登记 / 目录是否可读 / 策略是否合法）不在
///    这里判：`plan` 不读文件系统，见 [`check_dispatchable`]。
pub fn plan(input: &PlanInput) -> Plan {
    let decision = decide(&CheckInput {
        at_minutes: input.at_minutes,
        every_hours: input.task.every_hours,
        days: &input.task.days,
        now: input.now,
        last_fired: input.last_fired,
        paused: input.paused,
    });
    let Decision::Fire(moment) = decision else {
        return Plan::Idle;
    };
    let key = moment.key();
    if !input.trigger.is_pull() && input.skipped_moment == Some(key.as_str()) {
        return Plan::Idle;
    }
    let dispatch = Dispatch {
        missed: missed_before(
            input.at_minutes,
            input.task.every_hours,
            &input.task.days,
            input.now,
            input.last_fired,
            &moment,
        ),
        moment,
    };
    match input.task.delivery {
        DeliveryPolicy::NotifyThenRun => Plan::Notify(dispatch),
        DeliveryPolicy::RunThenNotify | DeliveryPolicy::SilentRun => {
            if input.pending_start {
                return Plan::Idle;
            }
            if input.inflight {
                return Plan::Skip(SkipReason::Busy, dispatch.moment);
            }
            Plan::Handoff(dispatch)
        }
    }
}

// ---------------------------------------------------------------------------
// 交接前的可派发性检查（change add-cron-cross-vault-run-dec21）
// ---------------------------------------------------------------------------

/// 后台运行等 provider 许可的上限（lead 2026-12-23 裁决）：超过即记为「未发起」、原因码
/// [`SkipReason::ProviderQueueTimeout`]、不写 `last_fired`，由下一次拉取触发重新评估。
/// 此前 provider 闸既无超时也无取消，被挡住的运行总时长没有上界（design §6 ②）。
pub const UNATTENDED_PROVIDER_WAIT: Duration = Duration::from_secs(10 * 60);

/// 目标 vault 的身份读数（vault 注册表**只读**查找的结果）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TargetVault {
    /// 稳定 id（会话留存目录名 `sessions/<id>/`）。
    pub id: String,
    /// 显示名 = vault 目录名（注册表显示名的口径）；MUST NOT 是绝对路径。
    pub name: String,
}

/// 交接前可派发性检查的结论：可派发（带目标 vault 身份）或跳过（带原因）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Dispatchability {
    Ready(TargetVault),
    Skip(SkipReason),
}

/// 交接前的可派发性检查（独立于触发判定的一步）：目标 vault 是否已登记、目标目录是否可读、
/// 目标 vault 的策略文件是否可读且合法。
///
/// **只读**：读目标目录本身，不写盘、不写 `last_fired`、不改变任务集、**不写 vault 注册表**
/// （注册表查找由调用方以只读入口给出，`registered` 为 `None` 即「从未在 Lumir 里打开过」）。
/// 三项判据各落一条可区分的 [`SkipReason`]；顺序固定：未登记 ⇒ 目录 ⇒ 策略（未登记时没有
/// 稳定 id，连会话留存目录都建不出来，先判它）。
pub fn check_dispatchable(
    root: &Path,
    registered: Option<TargetVault>,
    policy_ok: bool,
) -> Dispatchability {
    let Some(target) = registered else {
        return Dispatchability::Skip(SkipReason::VaultUnregistered);
    };
    // 目录必须存在且可读（`read_dir` 打开目录句柄即同时回答「是不是目录」与「读不读得了」）。
    if std::fs::read_dir(root).is_err() {
        return Dispatchability::Skip(SkipReason::VaultUnavailable);
    }
    if !policy_ok {
        return Dispatchability::Skip(SkipReason::PolicyInvalid);
    }
    Dispatchability::Ready(target)
}

/// 面板点名 vault 的读数（纯函数）：任务的目标 vault **不是**用户当前打开的 vault 时给显示名；
/// 是当前 vault 时不给（零像素变化）；目标 vault 从未登记时给「未登记」标记，由面板上屏那句人话。
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct VaultBadge {
    /// 目标 vault 的显示名（vault 目录名）；当前 vault 的任务与未登记的目标为 `None`。
    pub name: Option<String>,
    /// 目标 vault 在注册表里没有稳定 id（从未在 Lumir 里打开过）。
    pub unregistered: bool,
    /// 无人值守运行（`silent-run` / `run-then-notify`）且目标 vault 的策略档位是 `ask`：
    /// 需要用户确认的操作（`vault_delete`、命中 review 规则的 `cli_run` 等）在无人值守下按拒绝
    /// 回送、**不会执行**；`vault_patch` / `vault_create` / `vault_move` 免审、照常执行。
    /// 面板据此给一句人话。交互运行（`notify-then-run` 点击发起）不设此位。
    pub ask_tier: bool,
}

/// [`VaultBadge`] 的唯一合成点。`target` / `current` 都取**规范化**根（`ScheduledTask::vault_root`
/// 与后端 `canonicalize` 后的当前根），逐字比较。
pub fn vault_badge(
    target: &str,
    current: Option<&str>,
    registered: Option<&TargetVault>,
    ask_tier: bool,
) -> VaultBadge {
    if current == Some(target) {
        return VaultBadge::default();
    }
    match registered {
        Some(vault) => VaultBadge {
            name: Some(vault.name.clone()),
            unregistered: false,
            ask_tier,
        },
        None => VaultBadge {
            name: None,
            unregistered: true,
            ask_tier: false,
        },
    }
}

/// 是否需要给「需要确认不执行」的 ask 档提示（change add-cron-cross-vault-run-dec21 返修）：
/// 目标 vault 是 `ask` 档**且**任务是无人值守运行（`silent-run` / `run-then-notify`）；`notify-then-run`
/// 是点击发起的交互运行、用户在场批准照常生效，不提示。`ask_tier` 由调用方按策略文件档位给出。
pub fn unattended_ask_hint(delivery: DeliveryPolicy, ask_tier: bool) -> bool {
    ask_tier && !matches!(delivery, DeliveryPolicy::NotifyThenRun)
}

/// 无人值守准入的**原子分界**（change add-cron-cross-vault-run-dec21 返修）：`Waiting → Starting` 由
/// 准入线程在取得许可、重核之后、任何会话副作用之前做单次 CAS；`Waiting → Cancelled` 由守护线程
/// （重载发现任务被移除 / 暂停 / 换配置）做。两个 CAS 只有一个能赢：
/// - 取消赢 ⇒ 准入线程的 [`AdmissionGate::try_start`] 失败，绝不启动、无副作用；
/// - 启动赢 ⇒ 登记保留到终态 / 起跑失败（重载不再取消它），`accept_run` / `finish` 照常收口。
///
/// `cancel_flag` 是取消位的投影（[`AdmissionGate::cancel`] 胜出时置位），供 provider 许可等待的
/// 短轮询做锁无关检查；起跑边界本身只看 `phase` 的 CAS，多读一次取消位不改 CAS 的互斥语义。
pub struct AdmissionGate {
    phase: std::sync::atomic::AtomicU8,
    cancel_flag: std::sync::atomic::AtomicBool,
}

const PHASE_WAITING: u8 = 0;
const PHASE_STARTING: u8 = 1;
const PHASE_CANCELLED: u8 = 2;

impl AdmissionGate {
    pub fn new() -> std::sync::Arc<Self> {
        std::sync::Arc::new(Self {
            phase: std::sync::atomic::AtomicU8::new(PHASE_WAITING),
            cancel_flag: std::sync::atomic::AtomicBool::new(false),
        })
    }

    /// 准入线程：`Waiting → Starting`（单次 CAS）。`true` = 启动赢；`false` = 已被取消，绝不启动。
    pub fn try_start(&self) -> bool {
        self.phase
            .compare_exchange(
                PHASE_WAITING,
                PHASE_STARTING,
                std::sync::atomic::Ordering::AcqRel,
                std::sync::atomic::Ordering::Acquire,
            )
            .is_ok()
    }

    /// 守护线程：`Waiting → Cancelled`（单次 CAS）。`true` = 取消赢（调用方退队）；`false` = 已启动，
    /// 不取消（登记保留）。
    pub fn cancel(&self) -> bool {
        let won = self
            .phase
            .compare_exchange(
                PHASE_WAITING,
                PHASE_CANCELLED,
                std::sync::atomic::Ordering::AcqRel,
                std::sync::atomic::Ordering::Acquire,
            )
            .is_ok();
        if won {
            self.cancel_flag
                .store(true, std::sync::atomic::Ordering::Release);
        }
        won
    }

    /// provider 许可等待期间轮询的取消位（锁无关）。
    pub fn cancel_flag(&self) -> &std::sync::atomic::AtomicBool {
        &self.cancel_flag
    }
}

// ---------------------------------------------------------------------------
// 点击通知的落点（判定与副作用的分离点，M752）
// ---------------------------------------------------------------------------

/// 点击通知后该落到哪（副作用在执行层 `lib.rs::CronRunner`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClickPlan {
    /// 前端接线层未就绪：**保留**这次点击，就绪后再执行。通知一经点掉，系统不会再给第二次
    /// 点击，这里丢弃等于把「点击即意图」丢掉（M752）。
    ///
    /// planner 只报「未就绪」这个事实；**保留还是退回**由接线层按平台定
    /// （[`NotReadyPolicy`]：macOS 的响应已被 delegate 收走 ⇒ 一律保留；非 macOS 的逐条等待
    /// 通道维持既有的「退回 + 提示」）。
    Defer,
    /// 在交互会话槽位发起运行。
    Run,
    /// 已有该任务的会话：只打开它，不重复运行（重复点击幂等）。
    OpenSession(String),
    /// 首次点击发起的运行还没有回执：只聚焦窗口，不产生第二次运行。
    FocusOnly,
    /// 无法落地（`run-then-notify` 没有可恢复的会话 / `silent-run` 没有通知可点）。
    Reject(&'static str),
}

/// [`plan_click`] 的输入：点击那一刻的全部运行时事实（全部注入，不读全局状态）。
pub struct ClickInput<'a> {
    pub delivery: DeliveryPolicy,
    /// 被点的那条通知的种类（change add-cron-notification-relaunch §5.2）：到点通知按「今天跑
    /// 没跑」判，结果 / 失败通知按 [`Self::session_snapshot`] 判。
    pub kind: NoticeKind,
    /// 该条通知的**上下文快照会话**（结果 / 失败通知在场；到点通知恒 `None`）。
    ///
    /// 这是「点的是哪条通知」的唯一答案：MUST NOT 用任务的 `tasks.<task>.session_id`（最新一次
    /// 运行）顶替——同一任务可以有多条通知，各自持有不同的会话。
    pub session_snapshot: Option<&'a str>,
    /// 该任务是否已有在途运行（同一任务同一时刻至多一个）：并发点击时后到者只聚焦。
    pub inflight: bool,
    /// 前端接线层是否已就绪（`cron:run` 监听器已在场）：未就绪时 `app.emit` 返回 Ok 但事件
    /// 无人接收，任何点击都不能当成已落地。
    pub bridge_ready: bool,
    /// 今日是否已有点击记录；`Some(None)` = 有记录但那次运行的回执还没带回会话 id。
    pub clicked_today: Option<Option<&'a str>>,
    /// 去重状态里的会话 id，且该会话是**今天**开始的：进程重启后 `clicked_today` 会丢，
    /// 用它补「今天已经跑过」这一道判据。
    pub state_session_today: Option<&'a str>,
}

/// 点击的落点判定：纯函数，接线层只执行。
///
/// 规则（design §4.5 / §4.6 / §5.1 / §5.2）：
/// 1. 接线层未就绪 ⇒ `Defer`（保留点击，就绪后重放；不落失败诊断、不插点击去重）；
/// 2. `notify-then-run`：今日已点击过 ⇒ 有会话就打开、回执未到就只聚焦；否则去重状态里
///    今日开始的会话 ⇒ 打开；都没有 ⇒ 发起运行；
/// 3. `run-then-notify`：有会话 ⇒ 打开，没有 ⇒ 拒绝（`session_missing`）；
/// 4. `silent-run`：没有通知可点 ⇒ 拒绝（`no_notification`）。
pub fn plan_click(input: &ClickInput<'_>) -> ClickPlan {
    if !input.bridge_ready {
        return ClickPlan::Defer;
    }
    // `silent-run` 没有通知可点（不会走到这里，防御）。
    if input.delivery == DeliveryPolicy::SilentRun {
        return ClickPlan::Reject("no_notification");
    }
    match input.kind {
        NoticeKind::Trigger => {
            if let Some(clicked) = input.clicked_today {
                return match clicked {
                    Some(session_id) => ClickPlan::OpenSession(session_id.to_string()),
                    // 首次点击的运行还没有回执：只聚焦，不产生第二次运行。
                    None => ClickPlan::FocusOnly,
                };
            }
            // 去重记录丢了（进程重启）但仍有在途运行：并发点击的后到者同样只聚焦。
            if input.inflight {
                return ClickPlan::FocusOnly;
            }
            if let Some(session_id) = input.state_session_today {
                return ClickPlan::OpenSession(session_id.to_string());
            }
            ClickPlan::Run
        }
        // 结果 / 失败通知：**只用上下文快照**（`state_session_today` 回答不了这个问题）。
        NoticeKind::Result | NoticeKind::Failure => match input.session_snapshot {
            Some(session_id) => ClickPlan::OpenSession(session_id.to_string()),
            None => ClickPlan::Reject("session_missing"),
        },
    }
}

/// 接线层未就绪期间被拒点击的人话提示（文案 code）：`app.emit` 在前端监听器未注册时静默丢弃，
/// 冷启动重放的被拒点击（task_unknown / notice_stale）会因此无声消失，违反「MUST NOT 静默」。
/// 未就绪时暂存、就绪后补发一次；有界、同 code 去重，进程退出即丢弃。
#[derive(Debug, Default)]
pub struct PendingNotices(Vec<&'static str>);

impl PendingNotices {
    pub const LIMIT: usize = 4;

    /// 就绪时返回 `Some(code)` 交调用方直接发；未就绪时暂存并返回 `None`。
    pub fn route(&mut self, ready: bool, code: &'static str) -> Option<&'static str> {
        if ready {
            return Some(code);
        }
        if !self.0.contains(&code) {
            while self.0.len() >= Self::LIMIT {
                self.0.remove(0);
            }
            self.0.push(code);
        }
        None
    }

    /// 取走全部暂存提示（一次性）。
    pub fn take_all(&mut self) -> Vec<&'static str> {
        std::mem::take(&mut self.0)
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

/// 接线层未就绪期间被保留的点击：通知点掉后系统不会再给一次点击，丢弃等于把用户意图丢掉
/// （M752）；本 change 起存的是**整份已校验上下文**——重放要恢复「被点那条」的会话，只留任务 id
/// 会让重放退化成「按最新会话重算」（§6）。
///
/// 有界（[`Self::LIMIT`] 条）：同一任务后到者覆盖前者（用户点的永远是最后那条），不同任务各留
/// 一条，超出丢最旧。进程退出即丢弃（进程内，不落盘）。
#[derive(Debug, Default)]
pub struct DeferredClick(Vec<(ClickContext, ClickSource)>);

impl DeferredClick {
    /// 保留上限（design §6）：不同任务各一条。
    pub const LIMIT: usize = 4;

    /// 保留一次点击。被顶掉（同任务覆盖 / 超出上限）的条目**返回**给调用方补
    /// `cron_click(ok=false, error=not_ready)`——那次点击确实没能落地，不该静默消失。
    pub fn defer(
        &mut self,
        context: ClickContext,
        source: ClickSource,
    ) -> Vec<(ClickContext, ClickSource)> {
        let mut dropped = Vec::new();
        if let Some(index) = self
            .0
            .iter()
            .position(|(deferred, _)| deferred.task == context.task)
        {
            dropped.push(self.0.remove(index));
        }
        while self.0.len() >= Self::LIMIT {
            dropped.push(self.0.remove(0));
        }
        self.0.push((context, source));
        dropped
    }

    /// 取走全部待执行的点击（一次性：重放之后不再保留）。
    pub fn take_all(&mut self) -> Vec<(ClickContext, ClickSource)> {
        std::mem::take(&mut self.0)
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

// ---------------------------------------------------------------------------
// 投递失败的重试节奏（M637）
// ---------------------------------------------------------------------------

/// 单个应触发时刻的投递失败上限：连续失败达到该次数即放弃该时刻剩余的重试（change
/// add-cron-hourly-schedule-dec21：口径由「当日」改为「同一应触发时刻」——下一个时刻是新的派发，
/// 不被上一时刻的失败压住）。
///
/// 为什么要有上限：投递失败最常见的成因是**持续的**身份 / 权限问题（未签名的安装包被通知
/// 守护进程拒收，M636 定论），下一次 tick 重试必然同样失败。没有上限时这类失败每 30s 重试
/// 一整天、把同一条 warning 刷满日志（10-23 一天 123 条），真正的信号反而被埋掉。
pub const DELIVERY_RETRY_LIMIT: u32 = 8;

/// 首次失败后的重试间隔（= 一个 tick）。之后每次失败翻倍，封顶 [`DELIVERY_RETRY_MAX`]。
pub const DELIVERY_RETRY_BASE: Duration = TICK;

/// 退避间隔的上限：覆盖显示睡眠 / 通知守护进程重启这类分钟级的瞬时故障，又不至于把重试
/// 拖到用户早已不需要这条提醒的时刻。
pub const DELIVERY_RETRY_MAX: Duration = Duration::from_secs(15 * 60);

/// 第 `failures` 次失败（1-based）到下一次尝试的间隔：指数退避、封顶 15 分钟。
///
/// 序列（`failures` 1..=7）：30s、1m、2m、4m、8m、15m、15m——累计约 45 分钟的重试窗口，
/// 正好覆盖瞬时故障，又给第 [`DELIVERY_RETRY_LIMIT`] 次失败后的放弃留了明确边界。
/// `failures == 0`（没有失败过）返回零间隔。
pub fn delivery_retry_delay(failures: u32) -> Duration {
    if failures == 0 {
        return Duration::ZERO;
    }
    // 2^(failures-1) 会在 u32 上溢出，先夹到封顶所需的上限（5 次翻倍 = 16 分钟 > 封顶）。
    let doublings = failures.saturating_sub(1).min(5);
    DELIVERY_RETRY_BASE
        .saturating_mul(1 << doublings)
        .min(DELIVERY_RETRY_MAX)
}

/// 一条任务的投递失败重试状态（内存态，不落盘）。
///
/// 不落盘的理由：进程重启本身就是一次彻底的重试（主线程 run loop、通知守护进程连接都重建），
/// 把计数写进 `cron-state.json` 会让「今天已经试过 N 次」跨重启生效，反而挡住重启后真正可能
/// 成功的那次尝试。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeliveryRetry {
    /// 计数所属的应触发时刻键（`YYYY-MM-DD HH:MM`）：换时刻重新计数。
    moment: String,
    failures: u32,
    /// 下一次允许尝试的时刻。
    next_attempt: Instant,
}

/// 一次失败后的处置：调用方据此决定落哪条日志（第一次失败与该时刻放弃各一条，中间静默）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RetryOutcome {
    /// 继续按退避重试：`failures` 是累计次数，`next_in` 是到下一次尝试的间隔。
    Retry { failures: u32, next_in: Duration },
    /// 已达到该时刻的上限，这个应触发时刻不再重试（下一个时刻重新开始计数）。
    GivenUp { failures: u32 },
}

impl DeliveryRetry {
    pub fn new(moment: &str, now: Instant) -> Self {
        Self {
            moment: moment.to_string(),
            failures: 0,
            next_attempt: now,
        }
    }

    /// 当前是否该尝试投递：该时刻已放弃则恒 `false`；换了一个应触发时刻则 `true`（重新计）。
    pub fn ready(&self, moment: &str, now: Instant) -> bool {
        if self.moment != moment {
            return true;
        }
        self.failures < DELIVERY_RETRY_LIMIT && now >= self.next_attempt
    }

    /// 记一次失败并推进退避窗口。换时刻时先清空旧计数（上一时刻的失败不该压住这一时刻的第一次
    /// 尝试）。
    pub fn record_failure(&mut self, moment: &str, now: Instant) -> RetryOutcome {
        if self.moment != moment {
            *self = Self::new(moment, now);
        }
        self.failures += 1;
        if self.failures >= DELIVERY_RETRY_LIMIT {
            return RetryOutcome::GivenUp {
                failures: self.failures,
            };
        }
        let next_in = delivery_retry_delay(self.failures);
        self.next_attempt = now + next_in;
        RetryOutcome::Retry {
            failures: self.failures,
            next_in,
        }
    }

    /// 已累计的失败次数（诊断用；调用方靠 [`RetryOutcome`] 决定日志，不靠这个值再判一次）。
    pub fn failures(&self) -> u32 {
        self.failures
    }
}

// ---------------------------------------------------------------------------
// 运行交接载荷（RunSpec + 任务载荷）
// ---------------------------------------------------------------------------

/// 一次运行交接的载荷：运行契约（[`RunSpec`]）+ 任务载荷。
///
/// `RunSpec` 按 change `add-harness-subagents` design §2.1 刻意**不含任务知识**——目标 vault、
/// prompt、会话形态与模型覆盖不是运行契约的一部分。因此交接载荷 = 契约 + 任务载荷；
/// `#[serde(flatten)]` 让两者在线上是一层平铺字段（前端按 `RunSpec` 反序列化契约，另取任务
/// 字段完成 vault / 会话装配），不存在第二套交接形状。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Handoff {
    #[serde(flatten)]
    pub spec: RunSpec,
    /// 触发源字面量（`timer` / `startup` / `focus` / `vault-open` / `click`）：只服务诊断事件
    /// `cron_run_started.trigger`。行为分支（会话槽位 / 批准策略）只读 `spec` 的枚举值，不读这个
    /// 字符串——同一语义不在两处各判一次（REVIEW.md「同一语义两处真源」条）。
    pub trigger: String,
    /// 目标 vault 的**规范化**根（[`ScheduledTask::wire_vault`]）：前端 `ensureCronVault` 拿它与
    /// 已装载的 vault 根做字符串比较（`samePath` 只去尾斜杠），而 vault 根是后端 canonicalize
    /// 后的路径——给配置原值会让软链拼写（macOS `/tmp` → `/private/tmp`）在前端假判成另一个
    /// vault，点击时多做一次整库重载（2026-12-23 真机现场）。
    pub vault: String,
    pub prompt: String,
    /// 会话形态 `new` / `dedicated`（`RunSpec` 不含任务知识，故留在载荷里）。
    pub session: String,
    /// `dedicated` 档的续写会话 id（来自 `cron-state.json`）；`new` 档为 `None`。
    pub session_id: Option<String>,
    pub model: Option<String>,
    /// 本次运行对应的**完整任务配置**（change add-cron-cross-vault-run-dec21 的过期上下文闸）：
    /// provider 许可等待期间任务可能被改（prompt / model / delivery / session / at / days /
    /// 暂停 / 换目标 vault），起跑前与当前配置逐字段比对，任一变化即拒绝。
    ///
    /// **只用于后端无人值守准入，不序列化**（`#[serde(skip)]`）：点击 / 手动运行的 `cron:run`
    /// 事件载荷结构 MUST NOT 因这个字段改变（前端反序列化的是 `RunSpec` + 任务载荷，不读它）。
    #[serde(skip)]
    pub task: CronTask,
}

/// [`handoff`] 的输入：全部注入，函数本身不读时钟、随机数或配置。
pub struct HandoffInput<'a> {
    /// 调度形态的任务（任务本体 + 规范化后的目标 vault 根）：载荷的 `vault` 字段取
    /// [`ScheduledTask::wire_vault`]，调用方 MUST NOT 另传一份路径（配置原值在前端会假判成
    /// 另一个 vault，见该方法的说明）。
    pub scheduled: &'a ScheduledTask,
    /// 本轮运行 id（由调用方生成：[`new_run_id`]）。
    pub run_id: &'a str,
    pub trigger: Trigger,
    /// 运行时轮次上限（`[harness].loop_max`，与 `SessionContext::budget` 同一读数）。
    pub loop_max: u32,
    /// `cron-state.json` 里该任务的续写会话 id。
    pub session_id: Option<&'a str>,
}

/// 运行契约与任务载荷的**唯一**合成点（change `add-harness-subagents` design §2.4）：纯函数。
///
/// - 定时 / 拉取运行 ⇒ `SessionTarget::Unattended` + `ApprovalPolicy::RejectUnavailable`
///   （无人可批：需要问人的越界动作按**拒绝**回送模型、运行继续——change
///   `replace-permission-modes-with-review-tiers-dec12` 取代了旧的「中止整次运行」；`review` 档仍由审查模型代批）；
/// - 点击发起（[`Trigger::Click`]）与「立即运行」（[`Trigger::Manual`]）⇒
///   `SessionTarget::Interactive` + `ApprovalPolicy::Interactive`（用户在场、显式意图，批准卡
///   照既有方式出现，design §6.2）；
/// - `budget` 只填轮次上限（cron 没有 token / 时间闸）；`background = false`（cron 走自己的
///   通知链路，不是委托的后台运行）。
pub fn handoff(input: &HandoffInput<'_>) -> Handoff {
    let interactive = matches!(input.trigger, Trigger::Click | Trigger::Manual);
    Handoff {
        spec: RunSpec {
            origin: RunOrigin::Cron {
                task: input.scheduled.task.id.clone(),
                run_id: input.run_id.to_string(),
            },
            // 无人值守运行在独立 `Runtime` 实例上跑（§6.2 的「等价形态」），槽位键取本轮
            // run_id：每次运行一个槽位，不与其它任务 / 其它轮次共用会话状态。
            session_target: if interactive {
                SessionTarget::Interactive
            } else {
                SessionTarget::Unattended {
                    key: input.run_id.to_string(),
                }
            },
            // cron 运行的白名单 = 9 件 vault 操作工具 + 落地位置回报工具（10 件，仍是闭集合）。
            // 落地工具**不在** `TOOL_NAMES`（`TOOL_NAMES` 同时是子运行定义白名单的界，加进去会让
            // 子运行也拿到它），因此这里显式拼 10 件白名单——编排工具 `task` 不在 `TOOL_NAMES`
            // 里，cron 也不是委派的父回合。这份白名单是**被执行**的契约值：`SessionContext` 构造时
            // 按它过滤工具定义（M602），`subagents.enabled` 打开也不会把 `task` 带进无人值守运行。
            tool_policy: ToolPolicy {
                allow: TOOL_NAMES
                    .iter()
                    .map(|name| (*name).to_string())
                    .chain(std::iter::once(LANDING_TOOL_NAME.to_string()))
                    .collect(),
            },
            budget: RunBudget {
                max_rounds: input.loop_max,
                max_tokens: 0,
                deadline: None,
            },
            approval_policy: if interactive {
                ApprovalPolicy::Interactive
            } else {
                ApprovalPolicy::RejectUnavailable
            },
            background: false,
        },
        trigger: input.trigger.as_str().to_string(),
        vault: input.scheduled.wire_vault().to_string(),
        prompt: input.scheduled.task.prompt.clone(),
        session: input.scheduled.task.session.as_str().to_string(),
        session_id: match input.scheduled.task.session {
            SessionShape::Dedicated => input.session_id.map(str::to_string),
            SessionShape::New => None,
        },
        model: input.scheduled.task.model.clone(),
        task: input.scheduled.task.clone(),
    }
}

// ---------------------------------------------------------------------------
// 落地位置回报（ADR 0015 第 5 条）：执行者在运行结果里回报「点击后打开哪个文件、定位到哪里」
// ---------------------------------------------------------------------------

/// 落地目标快照。状态文件与通知里只落 vault 相对 `path`（不含 vault 根），MUST NOT 落任何
/// 绝对路径；`revision` 是回报时刻的文件内容指纹（后端计算，与 `fs_io::file_revision` 逐字相同）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LandingReport {
    /// vault 相对路径（经 `fs_io::resolve_in_vault_for_agent` 校验，MUST NOT 是绝对路径）。
    pub path: String,
    /// 单段标题文本（精确匹配、区分大小写；可选）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heading: Option<String>,
    /// 1-based 行号（可选）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    /// 回报时刻的文件内容 sha256（后端在回报时读文件计算，MUST NOT 接受执行者提供的指纹）。
    pub revision: String,
}

/// 回报校验错误（工具回执的结构化错误码 + 人话）。
#[derive(Debug, Clone)]
pub struct LandingError {
    pub code: &'static str,
    pub message: String,
}

impl LandingError {
    fn path_invalid(message: &'static str) -> Self {
        Self {
            code: "landing_path_invalid",
            message: message.to_string(),
        }
    }

    fn path_escape() -> Self {
        Self {
            code: "landing_path_escape",
            message: "回报的 path 必须是目标 vault 内的相对路径".to_string(),
        }
    }

    /// 「不存在 / deny / 非文件」三种成因共用这一条——回执与错误码逐字相同，执行者无法据此
    /// 判断目标是否存在（spec「目标不存在与不可见同形」）。
    fn target_unreadable() -> Self {
        Self {
            code: "landing_target_unreadable",
            message: "运行结果指向的文件不存在或不可读".to_string(),
        }
    }
}

/// `path` 形状上限（与前端 `isWellFormedVaultPath` 的上限同口径）。
const LANDING_PATH_MAX: usize = 1024;
/// `heading` 单段标题文本的上限（字符数）。
const LANDING_HEADING_MAX: usize = 200;

/// 校验一笔回报并产出带 `revision` 的 `LandingReport`。校验顺序（design §2.2）：
/// `path` 形状 → vault 边界（agent deny 闸，命中与「不存在」同形）→ 可读文件（算 revision）
/// → `heading` / `line` 形状。任一失败整笔丢弃并返回结构化错误，MUST NOT 部分采纳。
///
/// `root` 是本次运行的目标 vault 根（`ToolContext::root`），MUST NOT 用执行者给的任何根。
pub fn validate_landing(
    root: &Path,
    path: &str,
    heading: Option<&str>,
    line: Option<u32>,
) -> Result<LandingReport, LandingError> {
    // 1. path 形状（design §2.2 第 1 步）。
    if path.is_empty() || path.len() > LANDING_PATH_MAX {
        return Err(LandingError::path_invalid(
            "path 不能为空且不能超过 1024 字符",
        ));
    }
    // 2. vault 边界（agent deny 闸）：逃逸（绝对路径 / .. / 符号链接）与「不存在 / deny」分两个
    // 错误码；deny 命中与「不存在」同形（resolve_in_vault_for_agent 返回同一 fs_not_found）。
    let canonical = match fs_io::resolve_in_vault_for_agent(root, path) {
        Ok(canonical) => canonical,
        Err(error) if error.code == "fs_path_escape" => return Err(LandingError::path_escape()),
        Err(_) => return Err(LandingError::target_unreadable()),
    };
    // 3. 可读文件 + revision（后端计算）。
    let revision =
        fs_io::file_revision(root, path).map_err(|_| LandingError::target_unreadable())?;
    // 4. heading 形状（design §2.2 第 4 步）。
    if let Some(heading) = heading {
        let heading = heading.trim();
        if heading.is_empty()
            || heading.contains('\n')
            || heading.chars().count() > LANDING_HEADING_MAX
        {
            return Err(LandingError::path_invalid(
                "heading 若给出必须是非空、不含换行、不超过 200 字符的单段标题文本",
            ));
        }
    }
    // 5. line 形状（design §2.2 第 5 步）。
    if let Some(line) = line {
        if line == 0 {
            return Err(LandingError::path_invalid("line 若给出必须是 ≥ 1 的行号"));
        }
    }
    // 存规范化后的 vault 相对路径（canonical 真身折回相对形态，不是模型给的原样 path）：`./` 前缀与
    // 符号链接组件都归一，与前端 openFile / fsReadSnapshot 的解析同一份真身。
    let rel = vault_relative(root, &canonical).unwrap_or_else(|| path.to_string());
    Ok(LandingReport {
        path: rel,
        heading: heading.map(|heading| heading.trim().to_string()),
        line,
        revision,
    })
}

/// canonical 绝对路径折回 vault 相对路径（`/` 分隔）；不是 vault 内路径时为 None。
fn vault_relative(root: &Path, canonical: &Path) -> Option<String> {
    let canon_root = root.canonicalize().ok()?;
    let rel = canonical.strip_prefix(&canon_root).ok()?;
    let mut parts: Vec<&str> = Vec::new();
    for component in rel.components() {
        // canonicalize 之后不存在 CurDir / ParentDir / RootDir，只会有 Normal 组件；
        // 任一组件非 UTF-8 就整条退回（filter_map 会静默少一段，拼出错的路径；P3-1）。
        if let std::path::Component::Normal(name) = component {
            parts.push(name.to_str()?);
        }
    }
    Some(parts.join("/"))
}

/// 落地位置回报端口（tasks 1.1）：契约在 `cron.rs`，实现落 `lib.rs`，单测用替身。
///
/// `root` 是本次运行的目标 vault 根。实现负责：校验（`validate_landing`）、按 run_id 覆盖
/// 存储（多次回报以最后一次为准）、落 `cron_landing_reported` / `cron_landing_rejected` 诊断。
pub trait LandingPort: Send + Sync {
    fn report(
        &self,
        root: &Path,
        path: &str,
        heading: Option<&str>,
        line: Option<u32>,
    ) -> Result<(), LandingError>;
}

// ---------------------------------------------------------------------------
// 运行期任务集：装载与重载共用的形态与纯函数
// ---------------------------------------------------------------------------

/// 守护线程的一条待评估任务：配置里的任务 + 解析一次的 `at` 分钟数 + 规范化的目标 vault 根
/// （`canonicalize`——macOS `/tmp` → `/private/tmp` 软链下，配置路径与 vault 根逐字比较会假判
/// 「不是当前 vault」）。启动装载与运行期重载共用同一个构造点（[`schedule_of`]）。
#[derive(Debug, Clone)]
pub struct ScheduledTask {
    pub task: CronTask,
    pub at_minutes: u16,
    pub vault_root: String,
}

impl ScheduledTask {
    /// 交给前端的目标 vault 根：`cron:run` / `cron:open_session` / `cron:landing` 三个事件载荷
    /// `vault` 字段的**唯一取值**（与判定侧同源，都取规范化根）。
    ///
    /// 为什么不能给配置原值：前端 `ensureCronVault` 拿它与已装载的 vault 根做字符串比较
    /// （`samePath` 只去尾斜杠），而 vault 根是后端 canonicalize 后的路径。macOS `/tmp` →
    /// `/private/tmp` 这类软链拼写下，前端会把同一个 vault 判成另一个，点击通知时多做一次整库
    /// 重载——2026-12-23 真机现场（验收 vault 配 `/tmp/...`、注册表存 `/private/tmp/...`）：落地
    /// 的打开被并发重载作废，`landAt` 静默无提示。
    pub fn wire_vault(&self) -> &str {
        &self.vault_root
    }
}

/// `cron:open_session` 事件载荷的**唯一构造点**（纯函数）：恢复该次运行的会话。
pub fn open_session_payload(scheduled: &ScheduledTask, session_id: &str) -> serde_json::Value {
    serde_json::json!({
        "task": scheduled.task.id,
        "vault": scheduled.wire_vault(),
        "session_id": session_id,
    })
}

/// `cron:landing` 事件载荷的**唯一构造点**（纯函数）：`mode` = `prompt`（终态提示，用户点动作
/// 才落地）/ `immediate`（结果通知点击直接落地）；`run_id` 只在 `prompt` 档带。
pub fn landing_payload(
    mode: &str,
    scheduled: &ScheduledTask,
    run_id: Option<&str>,
    landing: &LandingReport,
) -> serde_json::Value {
    let mut payload = serde_json::Map::new();
    payload.insert("mode".to_string(), serde_json::json!(mode));
    if let Some(run_id) = run_id {
        payload.insert("run_id".to_string(), serde_json::json!(run_id));
    }
    payload.insert("task".to_string(), serde_json::json!(scheduled.task.id));
    payload.insert(
        "vault".to_string(),
        serde_json::json!(scheduled.wire_vault()),
    );
    payload.insert("path".to_string(), serde_json::json!(landing.path));
    payload.insert("revision".to_string(), serde_json::json!(landing.revision));
    if let Some(heading) = &landing.heading {
        payload.insert("heading".to_string(), serde_json::json!(heading));
    }
    if let Some(line) = landing.line {
        payload.insert("line".to_string(), serde_json::json!(line));
    }
    serde_json::Value::Object(payload)
}

/// 把生效任务清单转成调度形态。**启动装载与运行期重载的唯一共用实现**（change
/// add-cron-conversational-registration tasks 3.3）：`parse_at` 与 vault 路径规范化都只在这里。
///
/// 返回的第二项是「校验期已挡住、运行期仍解析不出 `at`」的漂移项（实现漂移 / 校验后文件被改坏）；
/// 调用方据此落 `cron_task_invalid`，不静默丢。
pub fn schedule_of(tasks: &[CronTask]) -> (Vec<ScheduledTask>, Vec<CronTaskIssue>) {
    let mut scheduled = Vec::with_capacity(tasks.len());
    let mut drift = Vec::new();
    for task in tasks {
        match parse_at(&task.at) {
            Ok(at_minutes) => {
                let vault_root = std::fs::canonicalize(&task.vault)
                    .unwrap_or_else(|_| PathBuf::from(&task.vault))
                    .display()
                    .to_string();
                scheduled.push(ScheduledTask {
                    task: task.clone(),
                    at_minutes,
                    vault_root,
                });
            }
            Err(reason) => drift.push(CronTaskIssue {
                task: task.id.clone(),
                field: "at".to_string(),
                reason: reason.to_string(),
            }),
        }
    }
    (scheduled, drift)
}

/// 重载回执（change add-cron-conversational-registration design §3.1）：守护线程处理完一次
/// 重载后给调用方的一次性答复。`applied` = 替换后的任务数，`seeded` = 写了当日种子的 id，
/// `error` = 本次重载失败的原因（失败时线程保留原任务集）。
#[derive(Debug, Clone)]
pub struct ReloadOutcome {
    pub applied: usize,
    pub seeded: Vec<String>,
    pub error: Option<String>,
    /// 本次重载时线程读到的通知权限快照（M635）：注册回执据此判断要不要告知用户「通知送不
    /// 出去」。它是**同一次申请**的回流，不构成第二处申请。
    pub notify_permission: NotifyPermission,
}

/// 把重载回执投影成工具侧可见的生效状态（design §2.4 / §3.8）：**只有收到回执且没有失败原因**
/// 才算 `Active`；回执超时（`None`，线程不在或 1s 内没处理）或失败回执一律 `pending_restart`。
pub fn effect_of(outcome: Option<&ReloadOutcome>) -> (CronEffect, Vec<String>) {
    match outcome {
        Some(outcome) if outcome.error.is_none() => (CronEffect::Active, outcome.seeded.clone()),
        _ => (CronEffect::PendingRestart, Vec::new()),
    }
}

// ---------------------------------------------------------------------------
// 通知权限（M635：拒权可见性）
// ---------------------------------------------------------------------------

/// 通知权限的判据快照。**判据只有一处**：`lib.rs` 的 `ensure_notification_permission`
/// 在 macOS 打包实例上申请 / 读取一次，结果随重载回执与注册回执回流，注册回执与
/// `config_warning` 读的是同一份快照（MUST NOT 另起一次申请——「未决定」时申请会弹系统
/// 对话框，第二处申请等于让注册动作多弹一次窗）。
///
/// **「被拒」有两种成因，措辞必须分开**（M636 定论，2026-10-23）：macOS 26 的
/// usernotificationsd 按**调用进程的代码签名身份**判定资格。安装包只有 linker ad-hoc 签名
/// （Info.plist 未绑定、TeamIdentifier 为空）时，系统认不到该 bundle id，`requestAuthorization`
/// 与 `addNotificationRequest` 一律被拒；此时系统设置里「Lumir」条目即使开着，也属于**另一个
/// 签过名的身份**（探针 / 验收副本），与本进程无关——让用户「去系统设置打开」是误导。
/// 判据因此读 `authorizationStatus`：`NotDetermined`（系统里没有本客户端的授权记录）⇒
/// [`NotifyPermission::Unrecognized`]，`Denied` ⇒ [`NotifyPermission::Denied`]。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotifyPermission {
    /// 已授权；或该平台 / 运行形态没有可查询的权限模型（dev flavour 走 legacy 投递、非 macOS
    /// 没有查询 API）——这两种情况不阻断任何动作，投递失败仍交给 design §5.4 的下一次评估。
    Granted,
    /// 用户在系统设置里明确拒绝过本应用的通知。
    Denied,
    /// 系统里没有本客户端的授权记录：签名身份没被认可（安装包缺少有效签名）。设置里开着的
    /// 条目属于别的身份，改它没有用。
    Unrecognized,
    /// 申请 / 查询本身失败：**无法判定**。与上面两档分开，不把人话提示建立在猜测上。
    Unknown,
}

impl NotifyPermission {
    /// 通知送不出去（用户拒绝 / 系统不认可身份）：注册回执与可见提示要说话的两种情况。
    pub fn blocks_delivery(self) -> bool {
        matches!(
            self,
            NotifyPermission::Denied | NotifyPermission::Unrecognized
        )
    }
}

/// 注册回执里「通知送不出去」的告知句（文案 deck 的 D551 / D552）。
///
/// **消费者是 Rust 侧**（`lib.rs` 的 `CronToolPort::create` 把它放进注册回执）：模型读到工具
/// 回执后按 `cron-reference.md` 的指令原样转达给用户。取哪一列由注册那一刻的界面语言决定
/// （与 D321 的选择口径同源：注册是一次性动作，早于它 / 晚于它的界面语言切换不回溯改句）。
///
/// 两档措辞对应两种成因（见 [`NotifyPermission`]）：`Denied` 才让用户去系统设置打开；
/// `Unrecognized` 说的是签名身份没被认可——设置里的条目是别的身份，改它不解决问题。
pub fn notify_permission_notice(
    permission: NotifyPermission,
    language: UiLanguage,
) -> Option<&'static str> {
    match (permission, language) {
        (NotifyPermission::Denied, UiLanguage::Zh) => Some(
            "通知权限被拒，通知无法送达。这条任务到点不会有提醒。请到「系统设置 › 通知 › Lumir」里打开通知权限",
        ),
        (NotifyPermission::Denied, UiLanguage::En) => Some(
            "Notification permission is denied, so this task won't alert you when it's due. Allow notifications for Lumir in System Settings › Notifications",
        ),
        (NotifyPermission::Unrecognized, UiLanguage::Zh) => Some(
            "系统未认可当前 Lumir 的通知身份（安装包缺少有效签名），通知无法送达。这条任务到点不会有提醒",
        ),
        (NotifyPermission::Unrecognized, UiLanguage::En) => Some(
            "macOS doesn't recognize this Lumir's notification identity (the installed app lacks a valid signature), so notifications can't be delivered. This task won't alert you when it's due",
        ),
        _ => None,
    }
}

/// 注册回执要不要带「通知送不出去」的告知（M635 的判别点，纯函数）。
///
/// 只有 `notify-then-run` 档依赖通知投递：`silent-run` 本来就不发通知；`run-then-notify` 的
/// 运行照常发生，通知发不出去由「投递连续失败」的可见提示收口（[`NotifyFailureStreak`]）
/// ——注册时先报一条会让同一件事说两遍。权限判为 `Unknown` 时不报：没读到结论就不声称坏了。
pub fn registration_notice(
    delivery: DeliveryPolicy,
    permission: NotifyPermission,
    language: UiLanguage,
) -> Option<&'static str> {
    if delivery != DeliveryPolicy::NotifyThenRun || !permission.blocks_delivery() {
        return None;
    }
    notify_permission_notice(permission, language)
}

/// 投递连续失败时可见提示的 `code`（`cron:notice` 载荷的取值，文案在
/// `src/copy-data.ts` 的 `CRON_NOTICE_COPY` 里登记）。
///
/// 身份没被认可是最常见的成因（M636），两档分开是为了不把用户引向「去打开一个开着的开关」；
/// 其它成因（含已授权却投递失败、无法判定）统一走通用档。
pub fn delivery_failed_code(permission: Option<NotifyPermission>) -> &'static str {
    match permission {
        Some(NotifyPermission::Unrecognized) => "cron_notify_delivery_failed_identity",
        _ => "cron_notify_delivery_failed",
    }
}

// ---------------------------------------------------------------------------
// 投递连续失败（M635：app 内可见提示）
// ---------------------------------------------------------------------------

/// 投递连续失败的可见提示阈值：达到即上屏一次，同一段连续失败只上屏一次。
///
/// 3 次的取法：`notify-then-run` 的投递失败按退避重试（首次 30s，见 [`DeliveryRetry`]，M637），
/// 3 次 ≈ 1.5 分钟——足以排除一次抖动，又不至于让用户等到下次交互才发现提醒根本没来。
pub const NOTIFY_FAILURE_NOTICE_AFTER: u32 = 3;

/// 通知投递的连续失败计数：**纯状态**，不含上屏动作（上屏在 `lib.rs` 的接线层）。
///
/// 计数是**全进程**的，不分任务：失败原因是应用级的（权限 / 投递后端），按任务各记一份只会
/// 让同一件事在若干任务上各报一遍。
#[derive(Debug, Default)]
pub struct NotifyFailureStreak {
    consecutive: u32,
    surfaced: bool,
}

impl NotifyFailureStreak {
    /// 记一次成功：清零，并把「本段已上屏」复位——下一段连续失败会重新提示。
    pub fn record_success(&mut self) {
        self.consecutive = 0;
        self.surfaced = false;
    }

    /// 记一次失败。返回 `Some(次数)` = **这一次**该上屏（已达阈值且本段尚未上屏过）；
    /// 其余情况返回 `None`，调用方据此不重复打扰。
    pub fn record_failure(&mut self) -> Option<u32> {
        self.consecutive = self.consecutive.saturating_add(1);
        if self.consecutive >= NOTIFY_FAILURE_NOTICE_AFTER && !self.surfaced {
            self.surfaced = true;
            return Some(self.consecutive);
        }
        None
    }

    /// 当前连续失败次数（诊断事件与上屏文案的 `{count}` 共用这一读数）。
    pub fn consecutive(&self) -> u32 {
        self.consecutive
    }
}

/// 一次重载的计划（纯函数的输出）：新任务集 + 被删除的 id + 写入当日种子的 id + 轮次预算。
#[derive(Debug, Clone)]
pub struct ReloadPlan {
    /// 替换后的任务集。
    pub tasks: Vec<ScheduledTask>,
    /// 本次从任务集消失的 id（调用方据此清理 `skipped_today` / `clicked_today`；
    /// **在途运行不在此列**——它还要收尾并回执）。
    pub removed: Vec<String>,
    /// 本次写入当日种子的任务 id（`ack.seeded`、工具回执的 `skip_today` 都读它）。
    pub seeded: Vec<String>,
    /// 随配置读数更新的轮次预算（`[harness].loop_max`，交接载荷的唯一预算来源）。
    pub loop_max: u32,
}

/// 运行期重载的**纯函数**部分（change add-cron-conversational-registration design §3.3）：
/// 不读时钟、不碰磁盘、不做 IO——时钟由调用方注入，状态只改内存副本。
///
/// 规则：只有**本次新增**的任务、以及「暂停 → 恢复」的既有任务可能写种子，判据是
/// [`latest_due_moment`]（与判定函数同一个派生入口）：种子写「最晚一个 ≤ 现在的应触发时刻」，
/// 把现在及之前的所有应触发时刻视为已播种（change add-cron-hourly-schedule-dec21 design §3）。
/// 启动装载引入的任务不走这里（启动补触发是既有语义，design §8）。
pub fn plan_reload(
    previous: &[ScheduledTask],
    next: Vec<ScheduledTask>,
    loop_max: u32,
    now: &LocalNow,
    state: &mut CronState,
) -> ReloadPlan {
    let previous_ids: BTreeSet<&str> = previous
        .iter()
        .map(|scheduled| scheduled.task.id.as_str())
        .collect();
    let mut seeded = Vec::new();
    for scheduled in &next {
        if previous_ids.contains(scheduled.task.id.as_str()) {
            // 既有任务只有「暂停 → 恢复」才可能写种子（spec「过点恢复不补触发」）；其它既有任务
            // （改 at / 不变）不写种子。
            let was_paused = previous
                .iter()
                .find(|prev| prev.task.id == scheduled.task.id)
                .map(|prev| prev.task.paused)
                .unwrap_or(false);
            if !(was_paused && !scheduled.task.paused) {
                continue;
            }
        }
        // 种子 = 最晚一个 ≤ 现在的应触发时刻：已过时刻不补发，下一个未来时刻起正常派发。
        let due = latest_due_moment(
            scheduled.at_minutes,
            scheduled.task.every_hours,
            &scheduled.task.days,
            now,
            state.last_fired(&scheduled.task.id),
        );
        if let Some(moment) = due {
            state.mark_fired(&scheduled.task.id, &moment.key());
            seeded.push(scheduled.task.id.clone());
        }
    }
    let next_ids: BTreeSet<&str> = next
        .iter()
        .map(|scheduled| scheduled.task.id.as_str())
        .collect();
    let removed = previous_ids
        .into_iter()
        .filter(|id| !next_ids.contains(*id))
        .map(str::to_string)
        .collect();
    ReloadPlan {
        tasks: next,
        removed,
        seeded,
        loop_max,
    }
}

/// 重载后清理「属于被删任务、且纯内存、无后续消费者」的记录（design §3.3 第 5 步）：
/// `skipped_today` / `clicked_today` 只服务派发与点击去重，任务不再存在即无意义。
///
/// **in-flight 记录不经过这里**（调用方不传它）：被删任务的在途运行还要收尾并回执，
/// MUST NOT 因任务消失而丢弃终态。
pub fn retain_live_tasks<T>(
    entries: &mut std::collections::HashMap<String, T>,
    removed: &[String],
) {
    entries.retain(|task, _| !removed.contains(task));
}

// ---------------------------------------------------------------------------
// 触发去重状态（cron-state.json）
// ---------------------------------------------------------------------------

/// 单个任务的去重记录。两个字段都可缺：`last_fired` 在派发成功或运行期注册写当日种子时写，
/// `session_id` 只在运行终态回执带回时写。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CronTaskRecord {
    /// 「最近一次已派发或已播种的应触发时刻」（`YYYY-MM-DD HH:MM`，本地时间）：早于等于它的
    /// 所有应触发时刻都不再派发（高水位）。schema 版本 2 起是时刻粒度（change
    /// add-cron-hourly-schedule-dec21）；版本 1 的日期粒度旧档整体作废，不做迁移。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_fired: Option<String>,
    /// 最近一次运行落到的会话 id：`dedicated` 的续写与结果通知点击后的会话恢复都靠它。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
}

/// 一条运行记录的来源（change add-cron-task-visibility-dec20）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunSource {
    /// 到点定时触发。
    Scheduled,
    /// 列表里的「立即运行」。
    Manual,
    /// 点击 `notify-then-run` 到点通知发起的运行。
    Click,
}

impl RunSource {
    pub fn as_str(self) -> &'static str {
        match self {
            RunSource::Scheduled => "scheduled",
            RunSource::Manual => "manual",
            RunSource::Click => "click",
        }
    }
}

/// 一条运行记录的终态（change add-cron-task-visibility-dec20）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunStatus {
    /// 运行已发起、尚未收到终态回执。
    InFlight,
    /// 运行完成。
    Completed,
    /// 运行失败。
    Failed,
    /// `notify-then-run` 已投递「到点」通知、用户尚未点击（「提醒过但没处理」）。
    Notified,
}

impl RunStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            RunStatus::InFlight => "in_flight",
            RunStatus::Completed => "completed",
            RunStatus::Failed => "failed",
            RunStatus::Notified => "notified",
        }
    }
}

/// 一条运行记录。字段只含开始时间、来源、终态、会话标识与失败归类（spec「运行记录」）——
/// MUST NOT 记录 prompt、运行正文或 vault **绝对**路径。落地目标（可选）只含 vault **相对**路径
/// （见 LandingReport 与「落地目标的终态快照」）。
///
/// 另有两个可选字段（change add-cron-hourly-schedule-dec21）：`usage`（该次运行的 token 用量）与
/// `missed`（只补最近一次时被跳过的时刻数）；缺省不落盘，旧文件读作缺省。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunUsage {
    /// 输入 token（非负整数）。
    pub input_tokens: u64,
    /// 输出 token（非负整数）。
    pub output_tokens: u64,
}

impl RunUsage {
    /// 合计（「今日 token 用量」按它对当日记录求和）。
    pub fn total(&self) -> u64 {
        self.input_tokens.saturating_add(self.output_tokens)
    }

    /// 累加一次模型调用（一轮往返或一次压缩调用）的用量：运行用量累加器的**唯一**实现。
    /// 累加器按运行新建，因此 `dedicated` 会话跨次累计的读数不会被重复计入（每次运行只记自己
    /// 那一段）。
    pub fn add(&mut self, input_tokens: u64, output_tokens: u64) {
        self.input_tokens = self.input_tokens.saturating_add(input_tokens);
        self.output_tokens = self.output_tokens.saturating_add(output_tokens);
    }
}

/// `missed` 的落盘判据（design §4）：只在来源为 `scheduled` 且大于 0 时在场。
fn scheduled_missed(source: RunSource, missed: Option<u64>) -> Option<u64> {
    if source == RunSource::Scheduled {
        missed.filter(|count| *count > 0)
    } else {
        None
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunRecord {
    /// 开始时间（unix 毫秒）。
    pub started_at: i64,
    pub source: RunSource,
    pub status: RunStatus,
    /// 该次运行落到的会话 id（结果通知点击恢复靠它；到点通知的 `notified` 记录没有）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    /// 失败归类（闭集合码；仅 `failed` 记录在场）。旧文件缺键读作 `None`，不做迁移。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure: Option<RunFailure>,
    /// 该次运行由「再试一次」发起（时间线行据此标「重试成功」）。缺省 `false`。
    #[serde(default, skip_serializing_if = "is_false")]
    pub retry: bool,
    /// 落地目标快照（本次运行回报的落地位置；终态时写入，无回报为 None）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub landing: Option<LandingReport>,
    /// 该次运行的 token 用量（运行终态回执捕获；`notified` 记录、未到模型调用即失败的运行与
    /// 未来不调模型的脚本任务缺省）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<RunUsage>,
    /// 本次派发因「只补最近一次」跳过的更早应触发时刻数（仅 `scheduled` 来源且 > 0 时在场）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub missed: Option<u64>,
    /// 跨 vault 运行的目标 vault 显示名（vault 目录名；change add-cron-cross-vault-run-dec21
    /// D6）：运行发起时目标 vault 不是用户当前打开的 vault 才在场。MUST NOT 记绝对路径；
    /// 显示名不参与会话归属与派发判定。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vault: Option<String>,
    /// 脚本任务的运行事实（change add-cron-script-executor-dec22 §4.1）：agent 任务与旧文件缺省。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub script: Option<ScriptRunInfo>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// 一次失败「卡在哪一步」（change add-cron-task-visibility-dec20 v2）：闭集合，由回执错误码
/// 归类，不携带任何自由文本。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FailureStep {
    /// 还没开始跑：打开 vault / 会话槽位 / 发送前检查就失败。
    Start,
    /// 跑起来了，中途出错或被中止。
    Run,
}

impl FailureStep {
    pub fn as_str(self) -> &'static str {
        match self {
            FailureStep::Start => "start",
            FailureStep::Run => "run",
        }
    }
}

/// 失败原因（闭集合）：前端按码给人话文案；机制 MUST NOT 记录 prompt、文档正文或 vault 路径。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FailureReason {
    /// 会话槽位正忙，没接上这次运行。
    Busy,
    /// 目标 vault 打不开 / 不是当前 vault。
    Vault,
    /// 模型服务没连上或模型报错（含空响应、超时、拒答）。
    Model,
    /// 运行被中止（用户停止 / 审查熔断）。
    Stopped,
    /// 其它原因（归不进上面四类）。
    Other,
    // --- 脚本任务（change add-cron-script-executor-dec22 §4.2）---
    /// 步骤 run：脚本退出码非 0。
    ExitNonzero,
    /// 步骤 run：超过任务声明的 timeout。
    Timeout,
    /// 步骤 run：写入越过 write_dirs（被沙箱拒绝）。
    WriteOutOfScope,
    /// 步骤 start：沙箱不可用，命令未执行。
    SandboxUnavailable,
    /// 步骤 start：沙箱 / 能力声明无法构成合法策略。
    PolicyInvalid,
    /// 步骤 start：脚本文件不存在。
    ScriptMissing,
    /// 步骤 start：脚本文件不可读。
    ScriptUnreadable,
    /// 步骤 start：脚本正文与授权记录里的指纹不符。
    FingerprintMismatch,
    /// 步骤 start：授权缺失 / 损坏 / 权限相对授权扩大。
    ApprovalRequiredForScript,
    /// 步骤 start：命中 forbid 规则。
    Forbidden,
    /// 步骤 start：沙箱级别不是 strict。
    SandboxLevelUnsupported,
}

impl FailureReason {
    pub fn as_str(self) -> &'static str {
        match self {
            FailureReason::Busy => "busy",
            FailureReason::Vault => "vault",
            FailureReason::Model => "model",
            FailureReason::Stopped => "stopped",
            FailureReason::Other => "other",
            FailureReason::ExitNonzero => "exit_nonzero",
            FailureReason::Timeout => "timeout",
            FailureReason::WriteOutOfScope => "write_out_of_scope",
            FailureReason::SandboxUnavailable => "sandbox_unavailable",
            FailureReason::PolicyInvalid => "policy_invalid",
            FailureReason::ScriptMissing => "script_missing",
            FailureReason::ScriptUnreadable => "script_unreadable",
            FailureReason::FingerprintMismatch => "fingerprint_mismatch",
            FailureReason::ApprovalRequiredForScript => "approval_required_for_script",
            FailureReason::Forbidden => "forbidden",
            FailureReason::SandboxLevelUnsupported => "sandbox_level_unsupported",
        }
    }
}

/// 一条失败记录的归类结果（写进 `runs`，只含两个闭集合码）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunFailure {
    pub step: FailureStep,
    pub reason: FailureReason,
}

/// 脚本任务失败原因 → 两级归类的**唯一**映射（步骤 `run` = 脚本执行；`start` = 未发起）。
/// 非脚本原因码沿用既有口径（vault 起 start，其余 run）。
pub fn script_failure(reason: FailureReason) -> RunFailure {
    let step = match reason {
        FailureReason::ExitNonzero
        | FailureReason::Timeout
        | FailureReason::WriteOutOfScope
        | FailureReason::Model
        | FailureReason::Stopped
        | FailureReason::Other => FailureStep::Run,
        FailureReason::Busy
        | FailureReason::Vault
        | FailureReason::SandboxUnavailable
        | FailureReason::PolicyInvalid
        | FailureReason::ScriptMissing
        | FailureReason::ScriptUnreadable
        | FailureReason::FingerprintMismatch
        | FailureReason::ApprovalRequiredForScript
        | FailureReason::Forbidden
        | FailureReason::SandboxLevelUnsupported => FailureStep::Start,
    };
    RunFailure { step, reason }
}

/// 脚本运行是否「到达终态」：只有到达终态才可写 `last_fired`（未发起类不写、当日不自动重试）。
/// 来源为 `manual` 的运行无论结果都不读写 `last_fired`，由调用方遵守。
pub fn script_reaches_terminal(failure: Option<FailureReason>) -> bool {
    matches!(
        failure,
        None | Some(
            FailureReason::ExitNonzero | FailureReason::Timeout | FailureReason::WriteOutOfScope
        )
    )
}

/// 一次脚本发起尝试。拒绝准入与成功启动必须保留同一组调度事实。
pub struct ScriptAttempt<'a> {
    pub task: &'a str,
    pub source: RunSource,
    pub started_at: i64,
    pub retry: bool,
    pub missed: Option<u64>,
    pub vault: Option<&'a str>,
}

/// 脚本任务当次生效的网络档（与授权记录同口径）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScriptNet {
    Offline,
    OutboundUnrestricted,
}

/// 脚本运行记录的能力清单快照：指纹、vault 相对可写根、网络档。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScriptCapabilities {
    pub script_sha256: String,
    pub write_dirs: Vec<String>,
    pub net: ScriptNet,
}

/// 写进 `RunRecord.script` 的事实。MUST NOT 含 stdout / stderr、脚本全文、vault 绝对路径。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScriptRunInfo {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub script_sha256: Option<String>,
    #[serde(default)]
    pub write_dirs: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub net: Option<ScriptNet>,
    /// 写越界时被拒的路径：vault 相对路径，或固定标记 [`OUTSIDE_VAULT`]；绝不落绝对路径。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub denied_path: Option<String>,
}

/// 写越界落在目标 vault 之外时 `denied_path` 的固定标记。
pub const OUTSIDE_VAULT: &str = "outside_vault";

/// 把调用方给的被拒路径收口成可落盘形态：已是 vault 相对（非空、不以 / 开头、无 `..`）原样保留，
/// 否则一律记 [`OUTSIDE_VAULT`]。
pub fn sanitize_denied_path(path: &str) -> String {
    if path.is_empty() || path.starts_with('/') || path.split('/').any(|s| s == "..") {
        OUTSIDE_VAULT.to_string()
    } else {
        path.to_string()
    }
}

/// 脚本运行终态输入。`failure = None` 且退出码为 0（或无退出码）⇒ completed，否则 failed。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScriptOutcome {
    pub exit_code: Option<i32>,
    pub duration_ms: Option<u64>,
    pub failure: Option<FailureReason>,
    /// 仅 `write_out_of_scope` 有意义：被拒路径原文（内部会经 [`sanitize_denied_path`] 收口）。
    pub denied_path: Option<String>,
}

impl ScriptCapabilities {
    /// 落盘前的卫生收口：write_dirs 只留 vault 相对路径（丢绝对路径与含 `..` 的项）。
    fn into_info(self) -> ScriptRunInfo {
        ScriptRunInfo {
            exit_code: None,
            duration_ms: None,
            script_sha256: Some(self.script_sha256),
            write_dirs: self
                .write_dirs
                .into_iter()
                .filter(|d| {
                    !d.is_empty() && !d.starts_with('/') && !d.split('/').any(|s| s == "..")
                })
                .collect(),
            net: Some(self.net),
            denied_path: None,
        }
    }
}

/// 回执错误码 → 失败归类的**唯一**归类点。错误码本身不进 `cron-state.json`（它可能带上游
/// 服务的细节），落盘的只有这两个闭集合码。
pub fn classify_failure(code: &str) -> RunFailure {
    let step = match code {
        "harness_busy"
        | "vault_not_open"
        | "harness_session_invalid"
        | "harness_no_session"
        | "cron_run_failed" => FailureStep::Start,
        _ if code.starts_with("vault_") => FailureStep::Start,
        _ => FailureStep::Run,
    };
    let reason = match code {
        "harness_busy" => FailureReason::Busy,
        "aborted" | "harness_review_breaker" => FailureReason::Stopped,
        "harness_network_failed"
        | "harness_http_error"
        | "harness_timeout"
        | "harness_empty_response"
        | "harness_refusal"
        | "harness_pause_turn_unsupported" => FailureReason::Model,
        _ if code.starts_with("vault_") => FailureReason::Vault,
        _ if code.starts_with("llm_") || code.starts_with("provider_") => FailureReason::Model,
        _ => FailureReason::Other,
    };
    RunFailure { step, reason }
}

/// 每任务运行记录的上限：新记录挤出最旧的（spec「运行记录」）。
pub const RUNS_MAX: usize = 10;

/// 指示钮与面板标题汇总共用的两个计数——**都由 `runs` 派生**，MUST NOT 另立第二套运行状态。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CronCounts {
    /// 今天尚未解决的失败次数（指示钮的红色数字）。
    pub failed: usize,
    /// 今天提醒过、还没处理的条数（指示钮的空心环）。
    pub pending: usize,
}

/// 一条记录的本地日期（`YYYY-MM-DD`）；时刻不可解析时返回空串（按「不是今天」处理）。
pub fn local_date_of(millis: i64) -> String {
    Local
        .timestamp_millis_opt(millis)
        .single()
        .map(|dt| dt.date_naive().to_string())
        .unwrap_or_default()
}

/// 今天的两个计数：
/// - 未解决的失败 = 今天的 `failed` 记录，其后同一任务**没有**再完成过一次（「再试一次」成功后
///   计数随之归零）；
/// - 还没处理的提醒 = 今天的 `notified` 记录，其后同一任务**没有任何**后续记录（点击 / 运行即
///   视为已处理）。
pub fn counts(state: &CronState, today: &str) -> CronCounts {
    let mut out = CronCounts::default();
    for records in state.runs.values() {
        for (index, record) in records.iter().enumerate() {
            if local_date_of(record.started_at) != today {
                continue;
            }
            let later = &records[index + 1..];
            match record.status {
                RunStatus::Failed => {
                    if !later.iter().any(|next| next.status == RunStatus::Completed) {
                        out.failed += 1;
                    }
                }
                RunStatus::Notified if later.is_empty() => out.pending += 1,
                _ => {}
            }
        }
    }
    out
}

/// 立即运行在途互斥的判定（change add-cron-task-visibility-dec20 design §2）：纯函数，接线层只执行。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunNowPlan {
    /// 无在途运行：发起一次新运行（来源 `manual`）。
    Start,
    /// 已有在途运行且会话已知（`dedicated` 续写的会话在发起时即可得）：打开该会话，不重复发起。
    OpenSession(String),
    /// 已有在途运行但会话未知（`new` 会话尚未回执）：不发起、不静默，由接线层给一句人话提示。
    InFlightUnknown,
}

/// 立即运行在途互斥的**唯一判定点**：`inflight_session` = 该任务在途运行的会话快照（`None` = 无在途；
/// `Some(None)` = 在途但会话未知；`Some(Some(id))` = 在途且会话已知）。不读写 `last_fired`，
/// 已暂停的任务仍可立即运行（暂停只管定时派发，本判定不读 `paused`）。
pub fn plan_run_now(inflight_session: Option<Option<&str>>) -> RunNowPlan {
    match inflight_session {
        None => RunNowPlan::Start,
        Some(Some(session_id)) => RunNowPlan::OpenSession(session_id.to_string()),
        Some(None) => RunNowPlan::InFlightUnknown,
    }
}

/// `cron-state.json` 的形态。任务从配置删掉后其记录**惰性残留**——不为清理做启动期扫描
/// （design §8）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CronState {
    pub version: u32,
    pub tasks: BTreeMap<String, CronTaskRecord>,
    /// 通知台账（change add-cron-notification-relaunch §4）：request id → 派发快照。
    /// 只在 macOS 打包实例写入；`#[serde(default)]` 让旧文件读进来就是空台账（不做迁移）。
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub notices: BTreeMap<String, NoticeRecord>,
    /// 运行记录（change add-cron-task-visibility-dec20）：任务 id → 该任务最近至多 [`RUNS_MAX`]
    /// 条记录（新记录挤出最旧）。旧文件（无 `runs` 段）读进来是空记录，不做迁移。
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub runs: BTreeMap<String, Vec<RunRecord>>,
}

impl Default for CronState {
    fn default() -> Self {
        Self {
            version: STATE_VERSION,
            tasks: BTreeMap::new(),
            notices: BTreeMap::new(),
            runs: BTreeMap::new(),
        }
    }
}

impl CronState {
    /// 该任务最近一次已派发 / 已播种的应触发时刻（判定与派发共用的唯一读数）。
    pub fn last_fired(&self, task: &str) -> Option<&str> {
        self.tasks
            .get(task)
            .and_then(|record| record.last_fired.as_deref())
    }

    /// 写 `last_fired` 的唯一入口（`moment` 是应触发时刻键 `YYYY-MM-DD HH:MM`，本地时间）：
    /// 派发成功与运行期注册 / 恢复种子共用。
    ///
    /// 触发时刻只前进不倒退（change add-cron-cross-vault-run-dec21）：无人值守准入跨 provider
    /// 许可等待窗口时任务可能被重注册（换 `at`），准入线程带回的 `moment` 可能早于当前
    /// `last_fired`；写回去会让已过的应触发时刻被重复触发。字符串键是本地时间的
    /// `YYYY-MM-DD HH:MM`，字典序即时序。
    pub fn mark_fired(&mut self, task: &str, moment: &str) {
        let record = self.tasks.entry(task.to_string()).or_default();
        let should_advance = record
            .last_fired
            .as_deref()
            .map(|previous| moment > previous)
            .unwrap_or(true);
        if should_advance {
            record.last_fired = Some(moment.to_string());
        }
    }

    /// 运行终态回执带回的会话 id（`None` 表示该次运行没有会话，不改写既有值）。
    pub fn set_session(&mut self, task: &str, session_id: Option<&str>) {
        let Some(session_id) = session_id else {
            return;
        };
        let record = self.tasks.entry(task.to_string()).or_default();
        record.session_id = Some(session_id.to_string());
    }

    pub fn session_id(&self, task: &str) -> Option<&str> {
        self.tasks
            .get(task)
            .and_then(|record| record.session_id.as_deref())
    }

    /// 读一个任务的运行记录（`runs` 段；缺失读作空，与文件其余字段同口径——不报错）。
    pub fn runs(&self, task: &str) -> &[RunRecord] {
        self.runs.get(task).map(Vec::as_slice).unwrap_or(&[])
    }

    /// 运行发起：追加一条 `in_flight` 记录（新记录挤出最旧，至多 [`RUNS_MAX`] 条）。
    /// `retry` = 这次运行由失败详情里的「再试一次」发起。
    /// `vault` = 跨 vault 运行的目标 vault 显示名（当前 vault 的运行传 `None`）。
    pub fn record_run_start(
        &mut self,
        task: &str,
        source: RunSource,
        started_at: i64,
        retry: bool,
        missed: Option<u64>,
        vault: Option<&str>,
    ) {
        let records = self.runs.entry(task.to_string()).or_default();
        records.push(RunRecord {
            started_at,
            source,
            status: RunStatus::InFlight,
            session_id: None,
            failure: None,
            retry,
            landing: None,
            usage: None,
            missed: scheduled_missed(source, missed),
            vault: vault.map(str::to_string),
            script: None,
        });
        while records.len() > RUNS_MAX {
            records.remove(0);
        }
    }

    /// 运行终态：把该任务最新一条 `in_flight` 记录更新为 `completed` / `failed` 并写会话标识
    /// 与失败归类（闭集合码；成功时恒为 `None`）与落地目标快照（无回报为 `None`，与终态同一次落盘）。
    /// 同一任务同一时刻至多一个在途运行（并发互斥），「最新一条 in_flight」就是唯一的那条。
    /// `usage` 是该次运行的 token 用量（运行终态回执捕获；没有模型调用时为 `None`）。
    pub fn record_run_finish(
        &mut self,
        task: &str,
        ok: bool,
        session_id: Option<String>,
        failure: Option<RunFailure>,
        landing: Option<LandingReport>,
        usage: Option<RunUsage>,
    ) {
        let Some(records) = self.runs.get_mut(task) else {
            return;
        };
        let status = if ok {
            RunStatus::Completed
        } else {
            RunStatus::Failed
        };
        if let Some(record) = records
            .iter_mut()
            .rev()
            .find(|record| record.status == RunStatus::InFlight)
        {
            record.status = status;
            record.failure = if ok { None } else { failure };
            record.landing = landing;
            record.usage = usage;
            if session_id.is_some() {
                record.session_id = session_id;
            }
        }
    }

    /// 脚本运行发起：追加 `in_flight` 记录（无会话）。MUST NOT 读写 `tasks`（`last_fired` 由调用方
    /// 按 [`script_reaches_terminal`] 决定）。
    pub fn record_script_start(&mut self, attempt: ScriptAttempt<'_>, caps: ScriptCapabilities) {
        let ScriptAttempt {
            task,
            source,
            started_at,
            retry,
            missed,
            vault,
        } = attempt;
        self.record_run_start(task, source, started_at, retry, missed, vault);
        if let Some(record) = self
            .runs
            .get_mut(task)
            .and_then(|records| records.last_mut())
        {
            record.script = Some(caps.into_info());
        }
    }

    /// 脚本运行终态：把最新 `in_flight` 更新为 `completed` / `failed`，补退出码与耗时。
    pub fn record_script_finish(&mut self, task: &str, outcome: ScriptOutcome) {
        let ok = outcome.failure.is_none() && outcome.exit_code.is_none_or(|c| c == 0);
        let failure = if ok {
            None
        } else {
            Some(script_failure(
                outcome.failure.unwrap_or(FailureReason::ExitNonzero),
            ))
        };
        self.record_run_finish(task, ok, None, failure, None, None);
        if let Some(record) = self
            .runs
            .get_mut(task)
            .and_then(|records| records.iter_mut().rev().find(|r| r.script.is_some()))
        {
            let info = record.script.get_or_insert(ScriptRunInfo {
                exit_code: None,
                duration_ms: None,
                script_sha256: None,
                write_dirs: Vec::new(),
                net: None,
                denied_path: None,
            });
            info.exit_code = outcome.exit_code;
            info.duration_ms = outcome.duration_ms;
            info.denied_path = if outcome.failure == Some(FailureReason::WriteOutOfScope) {
                outcome.denied_path.as_deref().map(sanitize_denied_path)
            } else {
                None
            };
        }
    }

    /// 未发起：直接追加一条 `failed`（步骤 `start`）。不写 `last_fired`。
    pub fn record_script_not_started(
        &mut self,
        attempt: ScriptAttempt<'_>,
        reason: FailureReason,
        caps: Option<ScriptCapabilities>,
    ) {
        let ScriptAttempt {
            task,
            source,
            started_at,
            retry,
            missed,
            vault,
        } = attempt;
        let records = self.runs.entry(task.to_string()).or_default();
        let info = caps
            .map(ScriptCapabilities::into_info)
            .unwrap_or(ScriptRunInfo {
                exit_code: None,
                duration_ms: None,
                script_sha256: None,
                write_dirs: Vec::new(),
                net: None,
                denied_path: None,
            });
        records.push(RunRecord {
            started_at,
            source,
            status: RunStatus::Failed,
            session_id: None,
            failure: Some(RunFailure {
                step: FailureStep::Start,
                reason,
            }),
            retry,
            landing: None,
            usage: None,
            missed: scheduled_missed(source, missed),
            vault: vault.map(str::to_string),
            script: Some(info),
        });
        while records.len() > RUNS_MAX {
            records.remove(0);
        }
    }

    /// `notify-then-run` 到点通知投递成功：追加一条 `notified` 记录（「已提醒、未点击」）。
    /// 这条记录没有 `usage`（未到模型调用）；`missed` 与派发同一判据。
    pub fn record_notified(&mut self, task: &str, started_at: i64, missed: Option<u64>) {
        let records = self.runs.entry(task.to_string()).or_default();
        records.push(RunRecord {
            started_at,
            source: RunSource::Scheduled,
            status: RunStatus::Notified,
            session_id: None,
            failure: None,
            retry: false,
            landing: None,
            usage: None,
            missed: scheduled_missed(RunSource::Scheduled, missed),
            vault: None,
            script: None,
        });
        while records.len() > RUNS_MAX {
            records.remove(0);
        }
    }

    /// 今日 token 用量（**派生**读数，change add-cron-hourly-schedule-dec21）：对 `started_at` 落在
    /// 今天（本地日期）的记录把 `usage` 求和。MUST NOT 另存累计字段——它是 `runs` 的投影；当天
    /// 没有任何带用量的记录时为 `None`（无模型调用，列表显示空）。
    pub fn today_tokens(&self, task: &str, today: &str) -> Option<u64> {
        let mut total = 0u64;
        let mut any = false;
        for record in self.runs(task) {
            if local_date_of(record.started_at) != today {
                continue;
            }
            if let Some(usage) = &record.usage {
                any = true;
                total = total.saturating_add(usage.total());
            }
        }
        any.then_some(total)
    }

    /// 最近一次运行记录（列表「最近一次运行」）。追加序即时间序，取末项。
    pub fn last_run(&self, task: &str) -> Option<&RunRecord> {
        self.runs.get(task).and_then(|records| records.last())
    }

    /// 台账条目（跨进程点击的唯一依据）：`None` = 本机没有这条通知的记录。
    pub fn notice(&self, request_id: &str) -> Option<&NoticeRecord> {
        self.notices.get(request_id)
    }

    /// 写一条台账条目（写入即快照）并做有界裁剪。
    ///
    /// **原子性由调用方负责**：两条写入路径都要求这一次 `save_state` 里同时含本条目与该路径的
    /// 去重事实（到点通知 = `last_fired`；结果 / 失败通知 = 当时的完整状态）。因此本函数只改
    /// 内存，落盘一律由调用方紧接着的那次 [`save_state`] 完成。
    pub fn record_notice(&mut self, request_id: &str, record: NoticeRecord, today: &str) {
        self.notices.insert(request_id.to_string(), record);
        self.prune_notices(today);
    }

    /// 台账有界（§4）：先按保留窗口裁，再按条数上限裁；顺序键是「派发日期 + request id」。
    /// MUST NOT 触碰 `tasks` 段。
    fn prune_notices(&mut self, today: &str) {
        if let Ok(today_date) = chrono::NaiveDate::parse_from_str(today, "%Y-%m-%d") {
            let cutoff = (today_date - chrono::Duration::days(NOTICE_LEDGER_KEEP_DAYS)).to_string();
            self.notices.retain(|_, record| record.date >= cutoff);
        }
        while self.notices.len() > NOTICE_LEDGER_MAX {
            let oldest = self
                .notices
                .iter()
                .min_by(|left, right| {
                    (left.1.date.as_str(), left.0.as_str())
                        .cmp(&(right.1.date.as_str(), right.0.as_str()))
                })
                .map(|(request_id, _)| request_id.clone());
            match oldest {
                Some(request_id) => {
                    self.notices.remove(&request_id);
                }
                None => break,
            }
        }
    }
}

/// 状态文件路径（配置目录根下，与 `window-state.json` 同级）。
pub fn state_path(config_dir: &Path) -> PathBuf {
    config_dir.join(STATE_FILE_NAME)
}

/// 读取触发去重状态。四类失败——文件缺失、不可读、非合法 JSON、`version` 不符——对调用方
/// 的语义**完全相同**：「没有去重状态」（最多导致一次重复触发）。一律不抛错、不阻断启动；
/// 缺失是常态不告警，其余三类各返回一条人话 warning。
pub fn load_state(path: &Path) -> (CronState, Vec<String>) {
    let display = path.display();
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return (CronState::default(), Vec::new());
        }
        Err(error) => {
            return (
                CronState::default(),
                vec![format!(
                    "无法读取触发去重状态 {display}：{error}，已按无状态处理（今日可能重复触发一次）"
                )],
            );
        }
    };
    let parsed: serde_json::Value = match serde_json::from_str(&text) {
        Ok(value) => value,
        Err(error) => {
            return (
                CronState::default(),
                vec![format!(
                    "触发去重状态 {display} 不是合法 JSON（{error}），已按无状态处理（今日可能重复触发一次）"
                )],
            );
        }
    };
    let version = parsed.get("version").and_then(|value| value.as_u64());
    if version != Some(STATE_VERSION as u64) {
        return (
            CronState::default(),
            vec![format!(
                "触发去重状态 {display} 的 version 与实现（v{STATE_VERSION}）不符，已按无状态处理（今日可能重复触发一次）"
            )],
        );
    }
    match serde_json::from_value::<CronState>(parsed) {
        Ok(state) => (state, Vec::new()),
        Err(error) => (
            CronState::default(),
            vec![format!(
                "触发去重状态 {display} 的形状不合法（{error}），已按无状态处理（今日可能重复触发一次）"
            )],
        ),
    }
}

/// 写触发去重状态：临时文件 + `rename` 原子替换。失败返回人话原因（调用方降级为 warning，
/// 最多导致一次重复通知 / 重复触发，design §8 接受）。
pub fn save_state(path: &Path, state: &CronState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("无法创建配置目录 {}：{error}", parent.display()))?;
    }
    let body = serde_json::to_string_pretty(state)
        .map_err(|error| format!("触发去重状态无法序列化：{error}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, body).map_err(|error| format!("无法写入 {}：{error}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|error| format!("无法落盘 {}：{error}", path.display()))
}

/// 一次通知的时钟读数（毫秒）：**request id 与平台 id 的唯一共同来源**。
///
/// 两个 id 必须同源（tasks 1.4「返回值与系统里的请求标识是同一个」）：分两次取时钟会得到两个
/// 不同的数，非 macOS 上「返回的 request id」就与系统里的通知 id 对不上——点击响应按平台 id
/// 路由，等于把上下文表与系统脱钩。
pub fn notify_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0)
}

/// 运行记录的时钟读数（unix 毫秒）：`runs` 段 `started_at` 的唯一来源。
pub fn unix_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as i64)
        .unwrap_or(0)
}

/// 台账与上下文用的 request id（macOS / 诊断可读形态）：`lumir-cron-{task}-{kind}-{millis}`。
///
/// 形状只是给人看的线索，**不被解析**（任务 id 允许含 `-`）：识别一律查台账 / 上下文表。
pub fn notification_request_id(task: &str, kind: NoticeKind, millis: u128) -> String {
    format!("lumir-cron-{task}-{}-{millis}", kind.as_str())
}

/// 非 macOS 的平台通知 id（notify-rust 的跨平台 API 是 `u32`），与 [`notification_request_id`]
/// **同一份 `millis`**。低位截断足够区分「不同次投递」，也更贴合平台的 id 语义。
pub fn platform_notification_id(millis: u128) -> u32 {
    (millis % u32::MAX as u128) as u32
}

/// 非 macOS 上对外的 request id：**平台 id 的十进制形态**——返回值与系统里的标识逐字相同
/// （`notify_rust::Notification::id(platform_notification_id(millis))`）。
pub fn platform_request_id(millis: u128) -> String {
    platform_notification_id(millis).to_string()
}

/// 运行交接的 `run_id`：进程内自增序号 + 毫秒时间戳 + 随机段（日志里可读、进程内唯一）。
pub fn new_run_id() -> String {
    static SEQ: AtomicU32 = AtomicU32::new(0);
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0);
    let seq = SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{millis:x}-{seq:x}-{:04x}", rand::random::<u16>())
}

// ---------------------------------------------------------------------------
// 通知台账 / 点击上下文 / 接收判据（change add-cron-notification-relaunch）
// ---------------------------------------------------------------------------
//
// 本段全部是**纯函数与纯状态**（ADR 0002 第 7 条）：点击「是否被接受、接受后做什么」在进
// 副作用之前就已决定，副作用（聚焦窗口、emit、运行交接、写盘）全在 `lib.rs` 的接线层。
// 两条接收通道（进程内 / 跨进程）只在这里分叉一次，之后共用同一份 [`ClickContext`]。

/// 台账保留窗口（天）：派发日期早于「今天 − 该值」的条目在每次写入时裁掉（§4「有界」）。
pub const NOTICE_LEDGER_KEEP_DAYS: i64 = 7;

/// 台账条数上限：超出按「派发日期 + request id」排序丢最旧。
pub const NOTICE_LEDGER_MAX: usize = 32;

/// 一条已投递通知的种类（与 `cron_notified.kind` 同一词表，也是通知正文的分档依据）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NoticeKind {
    /// `notify-then-run` 的「到点」通知：点击 = 发起运行。
    Trigger,
    /// `run-then-notify` 成功终态后的「已完成」通知：点击 = 恢复该次运行的会话。
    Result,
    /// `run-then-notify` 失败终态后的「运行失败」通知：同上（恢复，不重跑）。
    Failure,
}

impl NoticeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            NoticeKind::Trigger => "trigger",
            NoticeKind::Result => "result",
            NoticeKind::Failure => "failure",
        }
    }
}

/// 台账条目：写入即快照，后续运行 MUST NOT 改写既有条目。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoticeRecord {
    /// 任务 id（原样存储，不做切分或解析——任务 id 允许含 `-`）。
    pub task: String,
    pub kind: NoticeKind,
    /// 派发的本地日期（`YYYY-MM-DD`）：跨天点击的判据。
    pub date: String,
    /// 该次运行的会话标识（结果 / 失败通知在场；到点通知没有）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    /// 落地目标快照（结果 / 失败通知在终态时写入；到点通知投递时还没有回报，恒为 None）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub landing: Option<LandingReport>,
}

/// 已校验的点击上下文（§5.2）：两个入口交出**同一形状**，处置层只按它分叉。
///
/// 结构上刻意不持有「任务最新会话」之类可回读的位置：结果 / 失败通知的会话只来自
/// `session_id`（投递点那一次构造的快照），因此「读最新会话」的实现无法从这份结构里取到值。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClickContext {
    /// 台账的键（进程内通道为投递时生成的 id）；诊断与去重都用它。
    pub request_id: String,
    /// 任务 id（已校验仍在当前任务集）。
    pub task: String,
    /// 通知种类——决定「发起运行」还是「恢复会话」。
    pub kind: NoticeKind,
    /// 该条通知的**快照**会话标识（到点通知为 `None`）。
    pub session_id: Option<String>,
    /// 该条通知的**快照**落地目标（结果 / 失败通知在终态时写入；到点通知为 None）。
    pub landing: Option<LandingReport>,
    /// 派发本地日期（跨进程通道已校验等于今天）。
    pub date: String,
}

impl ClickContext {
    /// 从台账条目构造上下文（跨进程通道）。
    pub fn from_notice(request_id: &str, notice: &NoticeRecord) -> Self {
        Self {
            request_id: request_id.to_string(),
            task: notice.task.clone(),
            kind: notice.kind,
            session_id: notice.session_id.clone(),
            landing: notice.landing.clone(),
            date: notice.date.clone(),
        }
    }

    /// 从投递点那一次构造直接生成上下文（进程内通道）：与台账条目同源同形——两条通道的差别
    /// 只在「从哪里取回这份上下文」，不在形状。
    pub fn from_delivery(
        request_id: &str,
        task: &str,
        kind: NoticeKind,
        session_id: Option<&str>,
        landing: Option<LandingReport>,
        date: &str,
    ) -> Self {
        Self {
            request_id: request_id.to_string(),
            task: task.to_string(),
            kind,
            session_id: session_id.map(str::to_string),
            landing,
            date: date.to_string(),
        }
    }

    /// 该上下文的台账条目形态（写入点与进程内表登记共用这一份构造）。
    pub fn notice(&self) -> NoticeRecord {
        NoticeRecord {
            task: self.task.clone(),
            kind: self.kind,
            date: self.date.clone(),
            session_id: self.session_id.clone(),
            landing: self.landing.clone(),
        }
    }
}

/// 点击的来源（`cron_click.source` 的闭集合）：只影响诊断，不影响处置。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClickSource {
    /// 投递它的进程内被点击（所有平台；上下文来自进程内上下文表）。
    InProcess,
    /// 投递它的进程已退出，系统拉起新进程后点击（仅 macOS 打包实例；上下文来自台账）。
    Relaunch,
}

impl ClickSource {
    pub fn as_str(self) -> &'static str {
        match self {
            ClickSource::InProcess => "in-process",
            ClickSource::Relaunch => "relaunch",
        }
    }
}

/// 已校验点击被拒的分类原因（`cron_click.error` 的闭集合，三条互不合并）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClickRejection {
    /// 台账里没有该 request id（旧版本遗留 / 已被裁剪 / 台账写失败）：不上屏提示。
    NoticeUnknown,
    /// 台账里的任务已被删除。
    TaskUnknown,
    /// 派发日期不是今天（跨天点击）。
    NoticeStale,
}

impl ClickRejection {
    pub fn as_str(self) -> &'static str {
        match self {
            ClickRejection::NoticeUnknown => "notice_unknown",
            ClickRejection::TaskUnknown => "task_unknown",
            ClickRejection::NoticeStale => "notice_stale",
        }
    }

    /// 用户可见提示的文案 code（`CRON_NOTICE_COPY` 的键）。
    ///
    /// `notice_unknown` 刻意没有提示：旧版本遗留 / 被裁剪的通知被点属正常噪声，弹一条
    /// 「这条提醒不认识」只会吵人。
    pub fn notice_code(self) -> Option<&'static str> {
        match self {
            ClickRejection::NoticeUnknown => None,
            ClickRejection::TaskUnknown => Some("cron_click_task_deleted"),
            ClickRejection::NoticeStale => Some("cron_click_notice_stale"),
        }
    }
}

/// [`accept_click`] 的输入：两条通道各自的上下文来源 + 两条共用判据的运行时事实。
pub struct AcceptInput<'a> {
    pub request_id: &'a str,
    /// **进程内上下文表**命中项（所有平台；`None` = 本进程没有投递过这条通知）。
    /// 命中即证明来源成立，因此进程内通道**不读** `state`（台账写失败不影响它）。
    pub in_process: Option<&'a ClickContext>,
    /// **通知台账**（仅 macOS 打包实例有内容；其它平台恒空）。
    pub state: &'a CronState,
    /// 当前任务集的 id 集合。
    pub live_tasks: &'a [String],
    /// 今天的本地日期（`YYYY-MM-DD`）。
    pub today: &'a str,
}

/// 接收判据（§5.1）：四条全过才算「被接受的点击」，否则按分类原因拒绝。
///
/// 判据 1（动作归一化为 `tap`）由平台层在进入本函数之前完成（[`normalize_action`]）：
/// 非 `tap` 的响应根本不进处置，也就不会走到这里。
pub fn accept_click(
    input: &AcceptInput<'_>,
) -> Result<(ClickContext, ClickSource), ClickRejection> {
    let (context, source) = resolve_context(input).ok_or(ClickRejection::NoticeUnknown)?;
    if !input.live_tasks.iter().any(|id| id == &context.task) {
        return Err(ClickRejection::TaskUnknown);
    }
    if context.date != input.today {
        return Err(ClickRejection::NoticeStale);
    }
    Ok((context, source))
}

/// 判据 2（上下文来源）单独一步：命中即给出上下文与来源，判据 3 / 4 由 [`accept_click`] 接着判。
///
/// 拆出来的唯一用途是**诊断**：被拒绝时调用方仍想知道「这条通知是发给哪个任务、什么种类」——
/// `notice_unknown` 连上下文都没有，那条日志的 task 只能是空串。
pub fn resolve_context(input: &AcceptInput<'_>) -> Option<(ClickContext, ClickSource)> {
    match input.in_process {
        // 进程内通道：命中即证明这条通知是本进程投递的——**不读台账**。
        Some(context) => Some((context.clone(), ClickSource::InProcess)),
        // 跨进程通道：按 request id 反查台账。
        None => input.state.notice(input.request_id).map(|notice| {
            (
                ClickContext::from_notice(input.request_id, notice),
                ClickSource::Relaunch,
            )
        }),
    }
}

/// 通知动作（§3 第 3 条）：平台层把系统的动作标识归一化到这份内部词表。
///
/// 补这一层的原因是自持平台层删掉了 `mac-usernotifications` + `notify-rust` 的转换层：
/// 若把系统原始字符串直接交给 `Tap` 判据，**所有正文点击都会被当成非 tap 忽略**（本 change
/// 要修的跨进程点击首当其冲）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NoticeAction {
    /// 点通知本体（系统默认动作）。
    Tap,
    /// 用户关掉通知（系统 dismiss 动作）。
    Dismiss,
    /// 自定义动作按钮（本仓没有动作按钮，属防御）。
    Custom(String),
}

/// 系统默认动作标识（Apple 的常量值）：点通知正文时报上来的就是它。
pub const UN_DEFAULT_ACTION_IDENTIFIER: &str = "com.apple.UNNotificationDefaultActionIdentifier";

/// 系统 dismiss 动作标识。
pub const UN_DISMISS_ACTION_IDENTIFIER: &str = "com.apple.UNNotificationDismissActionIdentifier";

/// 动作标识 → 内部词表（**唯一**归一化点）。
pub fn normalize_action(identifier: &str) -> NoticeAction {
    if identifier == UN_DEFAULT_ACTION_IDENTIFIER {
        return NoticeAction::Tap;
    }
    if identifier == UN_DISMISS_ACTION_IDENTIFIER {
        return NoticeAction::Dismiss;
    }
    NoticeAction::Custom(identifier.to_string())
}

/// 界面未就绪时的策略（`handle_click` 的附加参数，§5.1 的「未就绪时保留还是退回」）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotReadyPolicy {
    /// 保留整份上下文，接线层就绪后重放（macOS：用户手里没有第二次点击的机会）。
    Defer,
    /// 立即退回 `not_ready` 并提示（非 macOS 的逐条等待通道，既有语义）。
    Reject,
}

/// 同日点击记录（`clicked_today` 的值）：日期 + 该次运行回执带回的会话。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClickedNotice {
    pub date: String,
    pub session_id: Option<String>,
}

/// 会话 id 是否属于今天（`s<unix_millis>-<suffix>` 的格式由 `jsonl::new_session_id` 唯一产出）：
/// 进程重启后 `clicked_today` 丢了，靠它把「今天已经跑过」与「昨天留下的 session_id」分开。
pub fn session_started_today(session_id: &str, now: &LocalNow) -> bool {
    use chrono::TimeZone;
    let millis = session_id
        .strip_prefix('s')
        .and_then(|rest| rest.split('-').next())
        .and_then(|value| value.parse::<i64>().ok());
    let Some(millis) = millis else {
        return false;
    };
    chrono::Local
        .timestamp_millis_opt(millis)
        .single()
        .map(|moment| moment.date_naive().to_string() == now.date)
        .unwrap_or(false)
}

/// 点击判定的「今日会话」输入（`ClickInput::state_session_today`）的唯一装配处：从持久状态
/// （`cron-state.json` 的 `tasks.<id>.session_id`）取该任务的会话，只保留**今天开始**的那条。
/// 进程重启后 `clicked_today` 丢失，同日再点能否只打开会话、不重跑，全靠这一步。
pub fn state_session_today(state: &CronState, task: &str, now: &LocalNow) -> Option<String> {
    state
        .session_id(task)
        .filter(|session_id| session_started_today(session_id, now))
        .map(str::to_string)
}

// ---------------------------------------------------------------------------
// 调度工具（cron_task_create / list / remove）的领域面
// ---------------------------------------------------------------------------
//
// 本段是**没有 tauri 依赖**的那一半（ADR 0002 第 7 条）：参数草稿 → 校验 → 读—改—写同一把锁
// （`config::update_json_atomic`）→ 生效任务。运行期重载通道（`CronMessage::Reload`）在
// `lib.rs` 的接线层，经 [`CronPort`] 注入；工具执行侧（`harness::tools`）只经端口取结果。

/// `cron_task_create` 的参数草稿：**只保模型实际给出的字段**（值为 `None` 的键不写进配置——
/// 缺省值跟随出厂默认，写死会把「跟随默认」钉成写入当天的取值，design §4.2）。
///
/// 字段保留原始 JSON 值而不是先反序列化成强类型：形状错误（`"at": 21`）要走与装载期**同一句**
/// 原因文案（`cron_task_invalid(field=at)`），先 serde 解析会把它变成另一种错误口径。
#[derive(Debug, Clone, Default)]
pub struct CronTaskDraft {
    pub id: Option<serde_json::Value>,
    pub name: Option<serde_json::Value>,
    pub at: Option<serde_json::Value>,
    pub prompt: Option<serde_json::Value>,
    pub vault: Option<serde_json::Value>,
    pub days: Option<serde_json::Value>,
    pub every_hours: Option<serde_json::Value>,
    pub executor: Option<serde_json::Value>,
    pub script: Option<serde_json::Value>,
    pub interpreter: Option<serde_json::Value>,
    pub script_args: Option<serde_json::Value>,
    pub timeout: Option<serde_json::Value>,
    pub write_dirs: Option<serde_json::Value>,
    pub net_hosts: Option<serde_json::Value>,
    /// 脚本正文（只用于脚本任务的创建 / 确认；MUST NOT 写进任务配置，见 [`Self::item`]）。
    pub script_body: Option<serde_json::Value>,
    /// agent 对脚本的人话说明（只进批准卡，不落盘）。
    pub explanation: Option<serde_json::Value>,
    pub delivery: Option<serde_json::Value>,
    pub session: Option<serde_json::Value>,
    pub model: Option<serde_json::Value>,
}

impl CronTaskDraft {
    /// 从工具参数取已知键（未知键忽略；`null` 视同缺席）。
    ///
    /// `default_vault` 是会话当前 vault 根：`vault` 缺席时**必须落成绝对路径**（运行坐标不能在
    /// 运行期重新推导，design §4.2 的唯一例外）。
    pub fn from_args(args: &serde_json::Value, default_vault: &str) -> Self {
        let value = |key: &str| args.get(key).filter(|value| !value.is_null()).cloned();
        Self {
            id: value("id"),
            name: value("name"),
            at: value("at"),
            prompt: value("prompt"),
            vault: value("vault").or_else(|| Some(serde_json::Value::String(default_vault.into()))),
            days: value("days"),
            every_hours: value("every_hours"),
            executor: value("executor"),
            script: value("script"),
            interpreter: value("interpreter"),
            script_args: value("script_args"),
            timeout: value("timeout"),
            write_dirs: value("write_dirs"),
            net_hosts: value("net_hosts"),
            script_body: value("script_body"),
            explanation: value("explanation"),
            delivery: value("delivery"),
            session: value("session"),
            model: value("model"),
        }
    }

    /// 待校验 / 待写入的任务项：**只含给出的键**（`id` / `at` / `prompt` / `vault` 恒在）。
    pub(crate) fn item(&self) -> serde_json::Map<String, serde_json::Value> {
        let mut item = serde_json::Map::new();
        let mut put = |key: &str, value: &Option<serde_json::Value>| {
            if let Some(value) = value {
                item.insert(key.to_string(), value.clone());
            }
        };
        put("id", &self.id);
        put("name", &self.name);
        put("at", &self.at);
        put("prompt", &self.prompt);
        put("vault", &self.vault);
        put("days", &self.days);
        put("every_hours", &self.every_hours);
        put("executor", &self.executor);
        put("script", &self.script);
        put("interpreter", &self.interpreter);
        put("script_args", &self.script_args);
        put("timeout", &self.timeout);
        put("write_dirs", &self.write_dirs);
        put("net_hosts", &self.net_hosts);
        put("delivery", &self.delivery);
        put("session", &self.session);
        put("model", &self.model);
        item
    }
}

/// 调度工具的结构化失败（工具信封 `{"ok":false,"code","message"}` 的来源）。
///
/// `reason` 保留与装载期**逐字相同**的那句原因（`message` 已把 `field` 与它拼在一起）——两条
/// 通道共用 [`crate::config::validate_cron_task`]，文案不在这里另写一份。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CronToolError {
    pub code: String,
    pub message: String,
    /// 第一处问题所在字段（`cron_task_rejected` 的 `field`；无字段时为 `None`）。
    pub field: Option<String>,
    /// 与装载期同一句原因（`message` 的组成部分）。
    pub reason: Option<String>,
    /// 相关任务 id（可能为空：id 本身不可读时）。
    pub task: Option<String>,
}

impl CronToolError {
    fn unsupported_script_confirmation() -> Self {
        Self {
            code: "tool_unknown".into(),
            message: "此端口不支持脚本确认".into(),
            field: None,
            reason: None,
            task: None,
        }
    }
    pub(crate) fn invalid(issue: CronTaskIssue) -> Self {
        Self {
            code: "cron_task_invalid".to_string(),
            message: format!("{}：{}", issue.field, issue.reason),
            field: Some(issue.field),
            reason: Some(issue.reason),
            task: Some(issue.task),
        }
    }

    fn exists(id: &str, existing_at: &str) -> Self {
        Self {
            code: "cron_task_exists".to_string(),
            message: format!(
                "任务 id \"{id}\" 已存在（at = {existing_at}）：请先用 cron_task_remove 删除，或换一个 id"
            ),
            field: Some("id".to_string()),
            reason: Some("与既有任务重名".to_string()),
            task: Some(id.to_string()),
        }
    }

    pub(crate) fn not_found(id: &str) -> Self {
        Self {
            code: "cron_task_not_found".to_string(),
            message: format!("任务 id \"{id}\" 不存在"),
            field: Some("id".to_string()),
            reason: Some("不存在该任务".to_string()),
            task: Some(id.to_string()),
        }
    }

    /// `cron_task_remove` 的 `id` 缺失 / 不是字符串（该工具没有装载期对照，原因文案在此定义）。
    pub fn missing_id() -> Self {
        Self {
            code: "cron_task_invalid".to_string(),
            message: "id：缺失或不是字符串".to_string(),
            field: Some("id".to_string()),
            reason: Some("缺失或不是字符串".to_string()),
            task: None,
        }
    }

    /// `cron_task_pause` 的 `paused` 缺失 / 不是布尔（该工具没有装载期对照，原因文案在此定义）。
    pub fn missing_paused() -> Self {
        Self {
            code: "cron_task_invalid".to_string(),
            message: "paused：缺失或不是布尔值".to_string(),
            field: Some("paused".to_string()),
            reason: Some("缺失或不是布尔值".to_string()),
            task: None,
        }
    }

    /// 落盘失败的映射：沿用 `config.rs` 既有错误码（不新增同义码，design §2.4）。
    pub fn from_command_error(error: CommandError) -> Self {
        Self {
            code: error.code,
            message: error.message,
            field: None,
            reason: None,
            task: None,
        }
    }
}

/// 注册 / 删除的生效状态：只有线程回执确认过才算 `Active`。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CronEffect {
    /// 运行时已确认重载（新任务已进入派发）。
    Active,
    /// 配置已写入但运行时未确认（ack 超时 / 通道断 / 线程回执失败）：下次启动生效。
    PendingRestart,
}

impl CronEffect {
    pub fn as_str(self) -> &'static str {
        match self {
            CronEffect::Active => "active",
            CronEffect::PendingRestart => "pending_restart",
        }
    }

    pub fn is_active(self) -> bool {
        matches!(self, CronEffect::Active)
    }
}

/// `cron_task_create` 的回执载荷（工具侧只加 `ok`）。
#[derive(Debug, Clone)]
pub struct CronCreateOutcome {
    pub task: CronTask,
    pub effect: CronEffect,
    /// 注册时刻已过点 ⇒ 线程写了当日种子，今天不会再触发（design §8）。
    pub skip_today: bool,
    /// 注册回执里「通知送不出去」的告知句（[`notify_permission_notice`] 的取值，M635）。
    ///
    /// 只在 `notify-then-run` 档且权限被判为 `Denied` 时在场：`silent-run` 本来就不发通知；
    /// `run-then-notify` 的运行照常发生，通知发不出去由「投递连续失败」的可见提示收口
    /// （[`NotifyFailureStreak`]）——注册时先报一条会让同一件事说两遍。
    pub notice: Option<&'static str>,
}

/// `cron_task_remove` 的回执载荷。
#[derive(Debug, Clone)]
pub struct CronRemoveOutcome {
    pub id: String,
    pub effect: CronEffect,
    /// 脚本任务删除时的补充说明（脚本文件未能删除等）；不含正文。
    pub notice: Option<String>,
}

/// `cron_task_confirm_script` 的回执载荷。
#[derive(Debug, Clone)]
pub struct CronConfirmOutcome {
    pub task: CronTask,
    pub effect: CronEffect,
}

/// `cron_task_pause` 的回执载荷。
#[derive(Debug, Clone)]
pub struct CronPauseOutcome {
    pub id: String,
    pub paused: bool,
    pub effect: CronEffect,
    /// 恢复时已过点：本次重载写了当日种子，今天不再触发（spec「过点恢复不补触发」）。
    pub skip_today: bool,
}

/// `cron_task_list` 的一行（列表与工具共用同一查询，design §1）：任务要素 + 暂停态 +
/// 最近触发日 + 下一次触发 + 最近一次运行（`cron-state.json` 只读）。
#[derive(Debug, Clone)]
pub struct CronTaskSummary {
    pub id: String,
    pub name: String,
    pub vault: String,
    pub at: String,
    pub days: Vec<CronWeekday>,
    /// 小时间隔（缺省 = 每日一次）。
    pub every_hours: Option<u16>,
    pub delivery: DeliveryPolicy,
    pub session: SessionShape,
    pub paused: bool,
    /// 执行者与脚本能力清单摘要（agent 任务时为 `agent` 与空值）；不含脚本正文。
    pub executor: &'static str,
    pub script: String,
    pub write_dirs: Vec<String>,
    pub net_hosts: Vec<String>,
    /// `last_fired` 的语义是「早于等于该应触发时刻都不再派发」；状态文件缺失 / 损坏时为 `None`
    /// （不报错）。
    pub last_fired: Option<String>,
    /// 下一次触发时间；`None` = 已暂停。
    pub next_fire: Option<NextFire>,
    /// 最近一次运行记录（`runs` 段末项；无记录为 `None`）。
    pub last_run: Option<RunRecord>,
    /// 该任务的完整运行记录（至多 [`RUNS_MAX`] 条；列表展开显示用）。
    pub runs: Vec<RunRecord>,
    /// 今日 token 用量（由当日记录的 `usage` 求和**派生**；当天没有带用量的记录时为 `None`）。
    pub today_tokens: Option<u64>,
}

/// 一条运行记录的 JSON 形态（列表行与工具回执共用的**唯一**写法）：只含开始时间、来源、终态、
/// 会话标识、失败归类、重试标记与落地目标——MUST NOT 带 prompt、运行正文或 vault **绝对**路径。
fn run_json(run: &RunRecord) -> serde_json::Value {
    let mut value = serde_json::json!({
        "started_at": run.started_at,
        "source": run.source.as_str(),
        "status": run.status.as_str(),
        "session_id": run.session_id,
        "retry": run.retry,
        "failure": run.failure.map(|failure| serde_json::json!({
            "step": failure.step.as_str(),
            "reason": failure.reason.as_str(),
        })),
    });
    if let Some(landing) = &run.landing {
        value["landing"] = landing_json(landing);
    }
    if let Some(usage) = &run.usage {
        value["usage"] = serde_json::json!({
            "input_tokens": usage.input_tokens,
            "output_tokens": usage.output_tokens,
        });
    }
    if let Some(missed) = run.missed {
        value["missed"] = serde_json::json!(missed);
    }
    if let Some(vault) = &run.vault {
        value["vault"] = serde_json::json!(vault);
    }
    if let Some(script) = &run.script {
        value["script"] = serde_json::json!({
            "exit_code": script.exit_code,
            "duration_ms": script.duration_ms,
            "script_sha256": script.script_sha256,
            "write_dirs": script.write_dirs,
            "net": script.net,
            "denied_path": script.denied_path,
        });
    }
    value
}

/// 落地目标的 JSON 形态：只含 vault 相对 path / 可选 heading / 可选 line / revision——
/// MUST NOT 落 vault 绝对路径或任何绝对路径。
fn landing_json(landing: &LandingReport) -> serde_json::Value {
    serde_json::json!({
        "path": landing.path,
        "heading": landing.heading,
        "line": landing.line,
        "revision": landing.revision,
    })
}

impl CronTaskSummary {
    /// 列表行与工具回执共用的 JSON 形态（`cron_task_list` 回执 + 前端 `cron_list` 命令）。
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::json!({
            "id": self.id,
            "name": self.name,
            "vault": self.vault,
            "at": self.at,
            "days": days_json(&self.days),
            "every_hours": self.every_hours,
            "delivery": self.delivery.as_str(),
            "session": self.session.as_str(),
            "paused": self.paused,
            "executor": self.executor,
            "script": self.script,
            "write_dirs": self.write_dirs,
            "net_hosts": self.net_hosts,
            "network": script_approvals::NetworkTier::from_hosts(&self.net_hosts).as_str(),
            "last_fired": self.last_fired,
            "next_fire": self.next_fire.as_ref().map(|next| serde_json::json!({
                "date": next.date,
                "minutes": next.minutes,
            })),
            "last_run": self.last_run.as_ref().map(run_json),
            "runs": self.runs.iter().map(run_json).collect::<Vec<_>>(),
            "today_tokens": self.today_tokens,
        })
    }
}

/// 工具执行侧的端口（change add-cron-conversational-registration tasks 2.2）：`cron.rs` 只定
/// 义契约、`lib.rs` 落实现（那里才有重载通道与 tauri 状态）。单测用替身注入。
///
/// `Send + Sync`：交互上下文会被 scoped 线程借用（`harness.rs` 的并发用例），端口是实现方
/// 持有的 `tauri::AppHandle` / 测试替身，天然满足。
pub trait CronPort: Send + Sync {
    fn create(
        &self,
        draft: CronTaskDraft,
        revision: Option<&str>,
    ) -> Result<CronCreateOutcome, CronToolError>;
    fn list(&self) -> Result<Vec<CronTaskSummary>, CronToolError>;
    fn remove(&self, id: &str) -> Result<CronRemoveOutcome, CronToolError>;
    fn pause(&self, id: &str, paused: bool) -> Result<CronPauseOutcome, CronToolError>;
    /// 脚本任务创建的预览绑定（读盘与解析，不落盘、不改盘）：返回 binding revision，批准采纳后
    /// 作为 `create` 的 expected_revision 重算比对。默认不支持（测试替身按需覆盖）。
    fn create_binding(&self, _draft: &CronTaskDraft) -> Result<String, CronToolError> {
        Err(CronToolError::unsupported_script_confirmation())
    }
    /// 重新确认脚本（正文 / 能力清单）；默认不支持（测试替身按需覆盖）。`revision` 是批准卡预览
    /// 时算好的绑定指纹。
    fn confirm_script(
        &self,
        _draft: CronTaskDraft,
        _revision: Option<&str>,
    ) -> Result<CronConfirmOutcome, CronToolError> {
        Err(CronToolError::unsupported_script_confirmation())
    }
    /// `cron_task_confirm_script` 的批准卡载荷（读盘与授权记录，不落盘）。
    fn confirm_preview(&self, _draft: &CronTaskDraft) -> Result<serde_json::Value, CronToolError> {
        Err(CronToolError::unsupported_script_confirmation())
    }
}

/// `days` 的规范化串（`mon,tue,…`）：诊断事件与成功回执共用的唯一写法。
pub fn days_label(days: &[CronWeekday]) -> String {
    days.iter()
        .map(|day| day.as_str())
        .collect::<Vec<_>>()
        .join(",")
}

/// 批准卡上的 `days`（数组形态；design §6.3 的载荷形状）。
pub fn days_json(days: &[CronWeekday]) -> Vec<&'static str> {
    days.iter().map(|day| day.as_str()).collect()
}

/// 写入一条任务（读—改—写同一把锁，design §4.1）：校验走 [`crate::config::validate_cron_task`]
/// （「一条合法任务」的唯一定义，design §5），只写模型给出的键。
///
/// 唯一性判据是**文件里出现的全部 id**（含装载期因非法而被丢弃的项）：否则文件里会有两条同 id
/// 的项，下次启动的「保留首项」会把刚写进去的那条丢掉（design §5 的唯一加严）。
pub fn create_task_at(path: &Path, draft: &CronTaskDraft) -> Result<CronTask, CronToolError> {
    let item = serde_json::Value::Object(draft.item());
    let mut created: Option<CronTask> = None;
    let mut deferred: Option<CronToolError> = None;
    let write = crate::config::update_json_atomic(path, |root| {
        match apply_create(root, &item) {
            Ok(task) => {
                created = Some(task);
                Ok(())
            }
            Err(error) => {
                deferred = Some(error);
                // 闭包签名是 `Result<(), CommandError>`：哨兵错误只用来中止写入，真实失败经
                // `deferred` 原样带出（错误码与字段不丢）。哨兵复用既有 code——它永远不会
                // 到达用户面（`deferred` 有值即直接返回），不新增一个前端没有文案的错误码。
                Err(CommandError::new("config_write_failed", "任务未写入"))
            }
        }
    });
    if let Some(error) = deferred {
        return Err(error);
    }
    write.map_err(CronToolError::from_command_error)?;
    created.ok_or_else(|| {
        CronToolError::from_command_error(CommandError::new(
            "config_write_failed",
            "配置已写入但未能读出刚注册的任务",
        ))
    })
}

/// 锁内的新增逻辑：取 `[cron].tasks`、全部 id 查重、单条校验、只推入给出的键。
pub(crate) fn apply_create(
    root: &mut serde_json::Value,
    item: &serde_json::Value,
) -> Result<CronTask, CronToolError> {
    let tasks = cron_tasks_mut(root)?;
    let all_ids: Vec<String> = tasks
        .iter()
        .filter_map(|task| task.get("id").and_then(serde_json::Value::as_str))
        .map(str::to_string)
        .collect();
    // 重复脚本文件名：判据是**文件里出现的全部** script（含非法项），与 all_ids 同口径——
    // 否则会写入一条下次装载因「重名保留首项」而被丢弃的脚本任务。
    let all_scripts: Vec<String> = tasks
        .iter()
        .filter_map(|task| task.get("script").and_then(serde_json::Value::as_str))
        .map(str::to_string)
        .collect();
    let id_label = |_id: &str| "cron_task_create".to_string();
    let validated = match crate::config::validate_cron_task(
        item,
        "cron_task_create",
        &id_label,
        &all_ids,
        &all_scripts,
    ) {
        Ok(validated) => validated,
        Err(rejection) if rejection.duplicate => {
            let existing_at = tasks
                .iter()
                .find(|task| {
                    task.get("id").and_then(serde_json::Value::as_str)
                        == Some(rejection.issue.task.as_str())
                })
                .and_then(|task| task.get("at"))
                .and_then(serde_json::Value::as_str)
                .unwrap_or("未知");
            return Err(CronToolError::exists(&rejection.issue.task, existing_at));
        }
        Err(rejection) => return Err(CronToolError::invalid(rejection.issue)),
    };
    // 非致命回落（非法 delivery / session / model）在工具侧同样是拒绝：模型可以改对，
    // 而在配置里写一个下次装载要 warning 的值只会制造双份口径。
    if let Some(degraded) = validated.degraded.into_iter().next() {
        return Err(CronToolError::invalid(degraded));
    }
    tasks.push(item.clone());
    Ok(validated.task)
}

/// 删除一条任务（读—改—写同一把锁）：目标不存在报 `cron_task_not_found`，配置逐字节不变。
pub fn remove_task_at(path: &Path, id: &str) -> Result<(), CronToolError> {
    remove_checked(path, id, false)
}

/// 授权文件不可用时仅能删除模型任务。检查和删除在同一配置写事务内，
/// 不能在检查后把同 id 新换入的脚本当成普通任务删除。
pub(crate) fn remove_agent_only(path: &Path, id: &str) -> Result<(), CronToolError> {
    remove_checked(path, id, true)
}

fn remove_checked(path: &Path, id: &str, agent_only: bool) -> Result<(), CronToolError> {
    let mut deferred: Option<CronToolError> = None;
    let write =
        crate::config::update_json_atomic(path, |root| match apply_remove(root, id, agent_only) {
            Ok(()) => Ok(()),
            Err(error) => {
                deferred = Some(error);
                // 哨兵只用来中止写入；真实失败经 deferred 带出（见 create_task_at 同处注释）。
                Err(CommandError::new("config_write_failed", "任务未删除"))
            }
        });
    if let Some(error) = deferred {
        return Err(error);
    }
    write.map_err(CronToolError::from_command_error)
}

fn apply_remove(
    root: &mut serde_json::Value,
    id: &str,
    agent_only: bool,
) -> Result<(), CronToolError> {
    let tasks = cron_tasks_mut(root)?;
    let index = tasks
        .iter()
        .position(|task| task.get("id").and_then(serde_json::Value::as_str) == Some(id));
    match index {
        Some(index) => {
            if agent_only
                && (tasks[index].get("script").is_some()
                    || tasks[index].get("executor").is_some_and(|v| v != "agent"))
            {
                return Err(CronToolError::from_command_error(CommandError::new(
                    "config_write_failed",
                    "脚本授权记录不可用，无法撤销授权，任务未删除",
                )));
            }
            tasks.remove(index);
            Ok(())
        }
        None => Err(CronToolError::not_found(id)),
    }
}

/// 暂停 / 恢复一条任务（读—改—写同一把锁，design §2）：暂停写 `"paused": true`；恢复**删键**
/// （不写 `false`，与「缺省键不被写死」同口径）。目标不存在报 `cron_task_not_found`，配置逐字节不变。
pub fn pause_task_at(path: &Path, id: &str, paused: bool) -> Result<(), CronToolError> {
    let mut deferred: Option<CronToolError> = None;
    let write =
        crate::config::update_json_atomic(path, |root| match apply_pause(root, id, paused) {
            Ok(()) => Ok(()),
            Err(error) => {
                deferred = Some(error);
                // 哨兵只用来中止写入；真实失败经 deferred 带出（见 create_task_at 同处注释）。
                Err(CommandError::new("config_write_failed", "任务未更新"))
            }
        });
    if let Some(error) = deferred {
        return Err(error);
    }
    write.map_err(CronToolError::from_command_error)
}

fn apply_pause(root: &mut serde_json::Value, id: &str, paused: bool) -> Result<(), CronToolError> {
    let tasks = cron_tasks_mut(root)?;
    let Some(task) = tasks
        .iter_mut()
        .find(|task| task.get("id").and_then(serde_json::Value::as_str) == Some(id))
    else {
        return Err(CronToolError::not_found(id));
    };
    let Some(item) = task.as_object_mut() else {
        return Err(CronToolError::not_found(id));
    };
    if paused {
        item.insert("paused".to_string(), serde_json::Value::Bool(true));
    } else {
        item.remove("paused");
    }
    Ok(())
}

/// `[cron].tasks` 的可变槽位（缺失则创建；**形状非法时报错、不覆盖**——那是一份用户手写的
/// 内容，工具无权按「空表」把它抹掉）。
pub(crate) fn cron_tasks_mut(
    root: &mut serde_json::Value,
) -> Result<&mut Vec<serde_json::Value>, CronToolError> {
    let Some(root) = root.as_object_mut() else {
        return Err(CronToolError::from_command_error(CommandError::new(
            "config_write_failed",
            "配置文件的顶层不是对象，未写入",
        )));
    };
    let cron = root.entry("cron").or_insert_with(|| serde_json::json!({}));
    let Some(cron) = cron.as_object_mut() else {
        return Err(CronToolError::from_command_error(CommandError::new(
            "config_write_failed",
            "[cron] 不是对象，未写入（请先修好配置文件）",
        )));
    };
    let tasks = cron
        .entry("tasks")
        .or_insert_with(|| serde_json::Value::Array(Vec::new()));
    tasks.as_array_mut().ok_or_else(|| {
        CronToolError::from_command_error(CommandError::new(
            "config_write_failed",
            "cron.tasks 不是数组，未写入（请先修好配置文件）",
        ))
    })
}

/// 只读快照（`cron_task_list` 与前端列表共用，design §1）：配置宽读（失败按空表）+ 状态文件
/// 只读（缺失 / 损坏 → 空状态），返回列表行 + 完整状态（指示钮三态从后者派生）。
/// **不写任何文件**（含退役值迁移那笔写副作用——不走 `config::load`）。
pub fn cron_snapshot(config_path: &Path, state_path: &Path) -> (Vec<CronTaskSummary>, CronState) {
    let (state, _warnings) = load_state(state_path);
    let now = LocalNow::now();
    let summaries = crate::config::read_cron_tasks_at(config_path)
        .into_iter()
        .map(|task| {
            let at_minutes = parse_at(&task.at).unwrap_or(0);
            let last_fired = state.last_fired(&task.id);
            CronTaskSummary {
                last_fired: last_fired.map(str::to_string),
                next_fire: next_fire(&task.days, at_minutes, task.every_hours, &now, task.paused),
                last_run: state.last_run(&task.id).cloned(),
                runs: state.runs(&task.id).to_vec(),
                today_tokens: state.today_tokens(&task.id, &now.date),
                id: task.id,
                name: task.name,
                vault: task.vault,
                at: task.at,
                days: task.days,
                every_hours: task.every_hours,
                delivery: task.delivery,
                session: task.session,
                paused: task.paused,
                executor: task.executor.as_str(),
                script: task.script,
                write_dirs: task.write_dirs,
                net_hosts: task.net_hosts,
            }
        })
        .collect();
    (summaries, state)
}

/// 只读列出任务（`cron_task_list`）：`cron_snapshot` 的列表行部分。
pub fn list_tasks_at(config_path: &Path, state_path: &Path) -> Vec<CronTaskSummary> {
    cron_snapshot(config_path, state_path).0
}

/// 批准卡预览的只读查询：既有任务的 `at`（`cron_task_remove` 的卡片要展示它）。
pub fn find_task_at(config_path: &Path, id: &str) -> Option<String> {
    let value = crate::config::read_config_json(config_path);
    value
        .get("cron")
        .and_then(|cron| cron.get("tasks"))
        .and_then(serde_json::Value::as_array)?
        .iter()
        .find(|task| task.get("id").and_then(serde_json::Value::as_str) == Some(id))?
        .get("at")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
}

/// `cron_task_create` 的批准卡载荷（design §6.3）。`skip_today` 与线程用**同一个**纯判据
/// （[`latest_due_moment`]）算一次：卡片上「今天还会不会触发」是用户批准前最需要知道的一条。
pub fn create_preview(draft: &CronTaskDraft, now: &LocalNow) -> serde_json::Value {
    let days = draft_days(draft);
    let at = draft
        .at
        .as_ref()
        .and_then(serde_json::Value::as_str)
        .unwrap_or("");
    let every_hours = draft
        .every_hours
        .as_ref()
        .and_then(|value| parse_every_hours(value).ok());
    let skip_today = parse_at(at).is_ok_and(|at_minutes| {
        latest_due_moment(at_minutes, every_hours, &days, now, None).is_some()
    });
    let delivery = draft
        .delivery
        .as_ref()
        .and_then(serde_json::Value::as_str)
        .and_then(DeliveryPolicy::parse)
        .unwrap_or_default();
    let session = draft
        .session
        .as_ref()
        .and_then(serde_json::Value::as_str)
        .and_then(SessionShape::parse)
        .unwrap_or_default();
    let mut preview = serde_json::json!({
        "op": "create",
        "id": draft.id.as_ref().and_then(serde_json::Value::as_str).unwrap_or(""),
        "at": at,
        "days": days_json(&days),
        "every_hours": every_hours,
        "delivery": delivery.as_str(),
        "session": session.as_str(),
        "vault": draft.vault.as_ref().and_then(serde_json::Value::as_str).unwrap_or(""),
        "prompt": draft.prompt.as_ref().and_then(serde_json::Value::as_str).unwrap_or(""),
        "skip_today": skip_today,
    });
    if script_management::wants_script(draft) {
        preview["executor"] = serde_json::json!("script");
        preview["script"] = script_management::script_preview(draft, None);
    }
    preview
}

/// 预览用的 `days`：给出且可解析时用给出的（忽略非法项），否则全周（缺省口径）。
fn draft_days(draft: &CronTaskDraft) -> Vec<CronWeekday> {
    if let Some(serde_json::Value::Array(items)) = &draft.days {
        let days: Vec<CronWeekday> = items
            .iter()
            .filter_map(|item| item.as_str().and_then(parse_weekday))
            .collect();
        if !days.is_empty() {
            return days;
        }
    }
    CronWeekday::ALL.to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use std::sync::atomic::AtomicU32;

    /// 固定偏移（+08:00）构造时刻：单测因此**完全不读系统时区**（design §12）。
    fn at(date: (i32, u32, u32), hour: u32, minute: u32) -> DateTime<FixedOffset> {
        let offset = FixedOffset::east_opt(8 * 3600).expect("固定偏移合法");
        offset
            .with_ymd_and_hms(date.0, date.1, date.2, hour, minute, 0)
            .single()
            .expect("单一时区下的时刻唯一")
    }

    fn now(date: (i32, u32, u32), hour: u32, minute: u32) -> LocalNow {
        LocalNow::from_datetime(at(date, hour, minute))
    }

    /// ask 档提示只对无人值守运行（change add-cron-cross-vault-run-dec21 返修）：`silent-run` /
    /// `run-then-notify` 且 ask 档 → 提示；`notify-then-run`（点击交互、用户在场）→ 不提示；
    /// 非 ask 档 → 不提示。vault_patch / create / move 在 ask 档免审照常执行，故提示措辞只说
    /// 「需要确认的操作不会执行」，不说「写不进文件」。
    #[test]
    fn unattended_ask_hint_only_fires_for_unattended_ask_tier() {
        assert!(unattended_ask_hint(DeliveryPolicy::SilentRun, true));
        assert!(unattended_ask_hint(DeliveryPolicy::RunThenNotify, true));
        assert!(
            !unattended_ask_hint(DeliveryPolicy::NotifyThenRun, true),
            "点击交互运行不提示"
        );
        assert!(
            !unattended_ask_hint(DeliveryPolicy::SilentRun, false),
            "非 ask 档不提示"
        );
        assert!(!unattended_ask_hint(DeliveryPolicy::NotifyThenRun, false));
    }

    /// 准入原子分界（change add-cron-cross-vault-run-dec21 返修）：`Waiting → Cancelled` 与
    /// `Waiting → Starting` 两个 CAS 只有一个能赢。先取消后尝试启动、先启动后取消、取消位投影与
    /// 取消幂等各一条独立判据——这是「取消赢绝不启动、启动赢保留登记」的机械保证。
    #[test]
    fn admission_gate_is_an_atomic_boundary_between_cancel_and_start() {
        use std::sync::atomic::Ordering;

        // 先取消后尝试启动：cancel 赢，try_start 失败，绝不启动。
        let g1 = AdmissionGate::new();
        assert!(g1.cancel(), "取消赢");
        assert!(!g1.try_start(), "取消后 try_start 失败，绝不启动");
        assert!(
            g1.cancel_flag().load(Ordering::SeqCst),
            "取消位投影供等待轮询"
        );
        assert!(!g1.cancel(), "已取消再 cancel 失败（幂等）");
        assert!(g1.cancel_flag().load(Ordering::SeqCst), "取消位保持 true");

        // 先启动后取消：try_start 赢，cancel 失败（登记保留到终态 / 起跑失败）。
        let g2 = AdmissionGate::new();
        assert!(g2.try_start(), "启动赢");
        assert!(!g2.cancel(), "已启动后 cancel 失败，不取消");
        assert!(!g2.cancel_flag().load(Ordering::SeqCst), "启动赢不置取消位");
        assert!(!g2.try_start(), "已启动再 try_start 失败（单次启动）");
    }

    /// 2026-10-18 是周日。
    const SUNDAY: (i32, u32, u32) = (2026, 10, 18);
    /// 2026-10-17 是周六。
    const SATURDAY: (i32, u32, u32) = (2026, 10, 17);

    fn input<'a>(
        at_minutes: u16,
        days: &'a [CronWeekday],
        now: &'a LocalNow,
        last_fired: Option<&'a str>,
    ) -> CheckInput<'a> {
        CheckInput {
            at_minutes,
            every_hours: None,
            days,
            now,
            last_fired,
            paused: false,
        }
    }

    /// 小时级判定输入（`every_hours` 给出的版本）。
    fn hourly_input<'a>(
        at_minutes: u16,
        every_hours: u16,
        days: &'a [CronWeekday],
        now: &'a LocalNow,
        last_fired: Option<&'a str>,
    ) -> CheckInput<'a> {
        CheckInput {
            at_minutes,
            every_hours: Some(every_hours),
            days,
            now,
            last_fired,
            paused: false,
        }
    }

    fn moment_of(date: &str, minutes: u16) -> Moment {
        Moment {
            date: date.to_string(),
            minutes,
        }
    }

    #[test]
    fn local_now_reads_local_date_weekday_and_minutes() {
        let moment = now(SUNDAY, 21, 5);
        assert_eq!(moment.date, "2026-10-18");
        assert_eq!(moment.weekday, CronWeekday::Sun);
        assert_eq!(moment.minutes_since_midnight, 21 * 60 + 5);
    }

    #[test]
    fn parse_at_accepts_every_valid_minute_of_the_day() {
        assert_eq!(parse_at("00:00"), Ok(0));
        assert_eq!(parse_at("09:05"), Ok(9 * 60 + 5));
        assert_eq!(parse_at("23:59"), Ok(23 * 60 + 59));
    }

    /// 非法形态逐条：越界、单位数、缺冒号、空格、空串、非 ASCII 数字。
    #[test]
    fn parse_at_rejects_every_invalid_form() {
        for text in ["24:00", "21:60", "9:5", "21-00", " 21:00", "21:00 ", ""] {
            assert!(parse_at(text).is_err(), "{text:?} 应判非法");
        }
        assert!(parse_at("2１:00").is_err(), "全角数字应判非法");
    }

    // ---- 落地位置回报校验（change add-cron-run-landing-dec22）----

    /// 临时 vault：建目录 + 一个文件，返回根与相对路径。
    fn landing_fixture(name: &str) -> (PathBuf, String) {
        let root =
            std::env::temp_dir().join(format!("lumir-landing-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let rel = "日志/2026-12-22.md".to_string();
        let file = root.join(&rel);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "# 2026-12-22\n\n内容\n").unwrap();
        (root, rel)
    }

    #[test]
    fn validate_landing_accepts_and_computes_revision() {
        let (root, rel) = landing_fixture("ok");
        let report = validate_landing(&root, &rel, Some("2026-12-22"), Some(12)).unwrap();
        assert_eq!(report.path, rel);
        assert_eq!(report.heading.as_deref(), Some("2026-12-22"));
        assert_eq!(report.line, Some(12));
        // revision 与 fs_io::file_revision 逐字相同（tasks 1.5）。
        assert_eq!(report.revision, fs_io::file_revision(&root, &rel).unwrap());
    }

    #[test]
    fn validate_landing_rejects_each_failure_shape() {
        let (root, rel) = landing_fixture("bad");
        // path 空 / 超长 → landing_path_invalid
        assert_eq!(
            validate_landing(&root, "", None, None).unwrap_err().code,
            "landing_path_invalid"
        );
        let long = "a".repeat(1025);
        assert_eq!(
            validate_landing(&root, &long, None, None).unwrap_err().code,
            "landing_path_invalid"
        );
        // 绝对路径 / .. 逃逸 → landing_path_escape
        assert_eq!(
            validate_landing(&root, "/etc/passwd", None, None)
                .unwrap_err()
                .code,
            "landing_path_escape"
        );
        assert_eq!(
            validate_landing(&root, "../x.md", None, None)
                .unwrap_err()
                .code,
            "landing_path_escape"
        );
        // 不存在 → landing_target_unreadable
        assert_eq!(
            validate_landing(&root, "missing.md", None, None)
                .unwrap_err()
                .code,
            "landing_target_unreadable"
        );
        // heading 含换行 → landing_path_invalid
        assert_eq!(
            validate_landing(&root, &rel, Some("a\nb"), None)
                .unwrap_err()
                .code,
            "landing_path_invalid"
        );
        // line = 0 → landing_path_invalid
        assert_eq!(
            validate_landing(&root, &rel, None, Some(0))
                .unwrap_err()
                .code,
            "landing_path_invalid"
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    /// P3-3（change add-cron-run-landing-dec22）：命中 agent 侧 deny 闸的路径与「不存在」回执逐字同形
    /// （spec「目标不存在与不可见同形」），执行者无法据此判断该路径是否存在。
    #[test]
    fn validate_landing_deny_is_same_shape_as_missing() {
        let (root, rel) = landing_fixture("deny");
        // 写 deny 规则挡住存在的路径（日志/）。
        std::fs::create_dir_all(root.join(".lumir")).unwrap();
        std::fs::write(
            root.join(".lumir/permissions.json"),
            r#"{"deny": ["日志/"]}"#,
        )
        .unwrap();
        let denied = validate_landing(&root, &rel, None, None).unwrap_err();
        let missing = validate_landing(&root, "missing.md", None, None).unwrap_err();
        assert_eq!(denied.code, "landing_target_unreadable");
        assert_eq!(missing.code, "landing_target_unreadable");
        assert_eq!(
            denied.message, missing.message,
            "deny 命中与不存在必须逐字同形"
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    /// P3-1（change add-cron-run-landing-dec22）：canonical 路径含非 UTF-8 组件时，vault_relative 必须
    /// 返回 None（走退回原样 path 的分支），MUST NOT 静默丢掉该组件拼出少一段的路径。
    #[cfg(unix)]
    #[test]
    fn vault_relative_returns_none_on_non_utf8_component() {
        use std::os::unix::ffi::OsStrExt;
        let root =
            std::env::temp_dir().join(format!("lumir-landing-nonutf8-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let canon_root = root.canonicalize().unwrap();
        // 合成一条含非 UTF-8 组件的 canonical 路径（不落盘——macOS 文件系统不接受 \xff 文件名）。
        let bad_name = std::ffi::OsStr::from_bytes(b"bad-\xff-name.md");
        let canonical = canon_root.join(bad_name);
        assert!(vault_relative(&root, &canonical).is_none());
        let _ = std::fs::remove_dir_all(&root);
    }
    #[test]
    fn landing_handoff_whitelist_is_ten_and_excludes_subrun_boundary() {
        // TOOL_NAMES 保持 9 件不变——它是子运行定义白名单的界（tasks 2.2）。
        assert_eq!(TOOL_NAMES.len(), 9);
        assert!(!TOOL_NAMES.contains(&LANDING_TOOL_NAME));
        let task = crate::config::CronTask {
            id: "t".to_string(),
            name: "任务".to_string(),
            vault: "/tmp/v".to_string(),
            at: "21:00".to_string(),
            days: CronWeekday::ALL.to_vec(),
            every_hours: None,
            prompt: "p".to_string(),
            delivery: DeliveryPolicy::RunThenNotify,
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
        let scheduled = ScheduledTask {
            task: task.clone(),
            at_minutes: 0,
            vault_root: task.vault.clone(),
        };
        let handoff = handoff(&HandoffInput {
            scheduled: &scheduled,
            run_id: "r1",
            trigger: Trigger::Timer,
            loop_max: 3,
            session_id: None,
        });
        // 10 件白名单 = 9 件 vault 工具 + 落地回报工具。
        assert_eq!(handoff.spec.tool_policy.allow.len(), 10);
        assert!(handoff
            .spec
            .tool_policy
            .allow
            .iter()
            .any(|name| name == LANDING_TOOL_NAME));
        assert!(handoff
            .spec
            .tool_policy
            .allow
            .iter()
            .all(|name| TOOL_NAMES.contains(&name.as_str()) || name == LANDING_TOOL_NAME));
    }

    fn landing_report() -> LandingReport {
        LandingReport {
            path: "日志/2026-12-22.md".to_string(),
            heading: Some("2026-12-22".to_string()),
            line: Some(12),
            revision: "abc123".to_string(),
        }
    }

    /// 事件载荷的目标 vault 必须是规范化根（[`ScheduledTask::wire_vault`]），不是配置原值：
    /// 前端 `ensureCronVault` 用字符串比较判「目标 vault 是否当前 vault」，软链拼写（macOS
    /// `/tmp` → `/private/tmp`）下给原值会让点击路径多做一次整库重载（2026-12-23 真机现场）。
    /// 三个载荷（`cron:run` 交接 / `cron:open_session` / `cron:landing`）逐个钉住。
    #[test]
    fn wire_payloads_carry_the_canonical_vault_root_not_the_config_spelling() {
        let base =
            std::env::temp_dir().join(format!("lumir-cron-wire-vault-{}", std::process::id()));
        let real = base.join("real-vault");
        let link = base.join("link-vault");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&real).unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let canonical = std::fs::canonicalize(&real).unwrap().display().to_string();

        let task = crate::config::CronTask {
            id: "t".to_string(),
            name: "任务".to_string(),
            vault: link.display().to_string(),
            at: "21:00".to_string(),
            days: CronWeekday::ALL.to_vec(),
            every_hours: None,
            prompt: "p".to_string(),
            delivery: DeliveryPolicy::RunThenNotify,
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
        let (scheduled, issues) = schedule_of(std::slice::from_ref(&task));
        assert!(issues.is_empty());
        let scheduled = &scheduled[0];
        assert_ne!(scheduled.wire_vault(), task.vault, "配置原值是软链拼写");
        assert_eq!(scheduled.wire_vault(), canonical);

        // cron:run 交接载荷。
        let handoff = handoff(&HandoffInput {
            scheduled,
            run_id: "r1",
            trigger: Trigger::Timer,
            loop_max: 3,
            session_id: None,
        });
        assert_eq!(handoff.vault, canonical);

        // cron:open_session 载荷。
        let open = open_session_payload(scheduled, "s-1");
        assert_eq!(open["vault"], serde_json::json!(canonical));
        assert_eq!(open["task"], serde_json::json!("t"));
        assert_eq!(open["session_id"], serde_json::json!("s-1"));

        // cron:landing 载荷（immediate 不带 run_id，prompt 带）。
        let immediate = landing_payload("immediate", scheduled, None, &landing_report());
        assert_eq!(immediate["vault"], serde_json::json!(canonical));
        assert_eq!(immediate["mode"], serde_json::json!("immediate"));
        assert!(immediate.get("run_id").is_none());
        assert_eq!(immediate["path"], serde_json::json!("日志/2026-12-22.md"));
        let prompt = landing_payload("prompt", scheduled, Some("r1"), &landing_report());
        assert_eq!(prompt["vault"], serde_json::json!(canonical));
        assert_eq!(prompt["run_id"], serde_json::json!("r1"));

        let _ = std::fs::remove_dir_all(&base);
    }

    /// tasks 3.4（change add-cron-run-landing-dec22）：终态把同一份落地目标写成两处快照——逐字相同、
    /// 只含 vault 相对路径；无回报时两处都不带落地目标；裁剪 / 挤出整条进行；到点通知条目不被回填。
    #[test]
    fn landing_terminal_snapshots_share_one_source_and_are_pruned_whole() {
        // 1. 两处快照逐字相同，且只含 vault 相对路径。
        let mut state = CronState::default();
        state.record_run_start("t", RunSource::Scheduled, 1000, false, None, None);
        state.record_run_finish(
            "t",
            true,
            Some("s-1".to_string()),
            None,
            Some(landing_report()),
            None,
        );
        let run_landing = state.last_run("t").unwrap().landing.clone().unwrap();
        let click = ClickContext::from_delivery(
            "req-1",
            "t",
            NoticeKind::Result,
            Some("s-1"),
            Some(landing_report()),
            "2026-12-22",
        );
        let click_landing = click.notice().landing.clone().unwrap();
        assert_eq!(run_landing, click_landing, "两处快照逐字相同");
        assert_eq!(run_landing.path, "日志/2026-12-22.md");
        assert!(
            !run_landing.path.starts_with('/'),
            "只落 vault 相对路径，不落绝对路径"
        );

        // 2. 无回报时两处都不带落地目标字段。
        let mut state2 = CronState::default();
        state2.record_run_start("t", RunSource::Scheduled, 1000, false, None, None);
        state2.record_run_finish("t", true, Some("s-1".to_string()), None, None, None);
        assert!(
            state2.last_run("t").unwrap().landing.is_none(),
            "无回报的运行记录不带落地目标"
        );
        let click2 = ClickContext::from_delivery(
            "req-2",
            "t",
            NoticeKind::Result,
            Some("s-1"),
            None,
            "2026-12-22",
        );
        assert!(
            click2.notice().landing.is_none(),
            "无回报的点击上下文不带落地目标"
        );

        // 3a. 运行记录挤出整条进行：落地目标随旧记录一起消失。
        let mut state3 = CronState::default();
        state3.record_run_start("t", RunSource::Scheduled, 1000, false, None, None);
        state3.record_run_finish(
            "t",
            true,
            Some("s-1".to_string()),
            None,
            Some(landing_report()),
            None,
        );
        assert!(state3.runs("t")[0].landing.is_some());
        for index in 0..RUNS_MAX {
            state3.record_run_start(
                "t",
                RunSource::Scheduled,
                2000 + index as i64,
                false,
                None,
                None,
            );
        }
        assert_eq!(state3.runs("t").len(), RUNS_MAX);
        assert!(
            !state3
                .runs("t")
                .iter()
                .any(|record| record.landing.is_some()),
            "带落地目标的旧记录被整条挤出"
        );

        // 3b. 台账裁剪整条进行：超上限时最旧条目连同落地目标一起消失。
        let mut state4 = CronState::default();
        let first = ClickContext::from_delivery(
            "req-00",
            "t",
            NoticeKind::Result,
            Some("s-1"),
            Some(landing_report()),
            "2026-12-22",
        );
        state4.record_notice("req-00", first.notice(), "2026-12-22");
        assert!(state4.notice("req-00").unwrap().landing.is_some());
        for index in 1..(NOTICE_LEDGER_MAX + 1) {
            let context = ClickContext::from_delivery(
                &format!("req-{index:02}"),
                "t",
                NoticeKind::Result,
                Some("s-1"),
                None,
                "2026-12-22",
            );
            state4.record_notice(&format!("req-{index:02}"), context.notice(), "2026-12-22");
        }
        assert_eq!(state4.notices.len(), NOTICE_LEDGER_MAX);
        assert!(
            state4.notice("req-00").is_none(),
            "带落地目标的旧台账条目被整条裁掉"
        );

        // 4. 到点通知条目不被回填：投递时还没有回报，台账条目是投递时刻的快照。
        let trigger = ClickContext::from_delivery(
            "req-t",
            "t",
            NoticeKind::Trigger,
            None,
            None,
            "2026-12-22",
        );
        assert!(
            trigger.notice().landing.is_none(),
            "到点通知条目不带落地目标、也不被回填"
        );
    }

    /// 真值表：可派发时刻 × 高水位（change add-cron-hourly-schedule-dec21：去重键是应触发时刻）。
    #[test]
    fn decide_truth_table() {
        let moment = now(SUNDAY, 21, 0);
        let all = CronWeekday::ALL;
        // 已过点 + 该时刻未触发 ⇒ Fire(21:00)
        assert_eq!(
            decide(&input(21 * 60, &all, &moment, None)),
            Decision::Fire(moment_of("2026-10-18", 21 * 60))
        );
        // 已过点 + 该时刻已触发（高水位 = 21:00）⇒ NotDue
        assert_eq!(
            decide(&input(21 * 60, &all, &moment, Some("2026-10-18 21:00"))),
            Decision::NotDue
        );
        // 未到点 ⇒ NotDue（无论高水位在哪）
        assert_eq!(
            decide(&input(21 * 60 + 1, &all, &moment, None)),
            Decision::NotDue
        );
        assert_eq!(
            decide(&input(21 * 60 + 1, &all, &moment, Some("2026-10-18 21:00"))),
            Decision::NotDue
        );
    }

    /// 「越过应触发时刻」而不是「恰好等于」：晚一分钟、晚一小时都算到点，派发的仍是那个时刻。
    #[test]
    fn decide_treats_any_later_minute_as_due() {
        let moment = now(SUNDAY, 22, 30);
        assert_eq!(
            decide(&input(21 * 60, &CronWeekday::ALL, &moment, None)),
            Decision::Fire(moment_of("2026-10-18", 21 * 60))
        );
    }

    #[test]
    fn decide_filters_by_weekday() {
        let saturday = now(SATURDAY, 21, 5);
        let sunday = now(SUNDAY, 21, 5);
        let days = [CronWeekday::Wed];
        assert_eq!(
            decide(&input(21 * 60, &days, &saturday, None)),
            Decision::NotDue
        );
        assert_eq!(
            decide(&input(21 * 60, &days, &sunday, None)),
            Decision::NotDue
        );
        let wednesday = now((2026, 10, 21), 21, 0);
        assert_eq!(
            decide(&input(21 * 60, &days, &wednesday, None)),
            Decision::Fire(moment_of("2026-10-21", 21 * 60))
        );
    }

    /// 跨日边界：昨日 23:59 已触发 ⇒ 该时刻不再派发；今日 00:01 是新的应触发时刻 ⇒ 重新允许。
    #[test]
    fn decide_handles_the_midnight_boundary() {
        let late_night = now(SATURDAY, 23, 59);
        assert_eq!(
            decide(&input(
                23 * 60 + 59,
                &CronWeekday::ALL,
                &late_night,
                Some("2026-10-17 23:59")
            )),
            Decision::NotDue
        );
        let just_after_midnight = now(SUNDAY, 0, 1);
        assert_eq!(
            decide(&input(
                1,
                &CronWeekday::ALL,
                &just_after_midnight,
                Some("2026-10-17 23:59")
            )),
            Decision::Fire(moment_of("2026-10-18", 1)),
            "下一个应触发时刻是新的派发"
        );
        // 跨日不补：今日 00:01 对 21:00 的任务仍未到点。
        assert_eq!(
            decide(&input(
                21 * 60,
                &CronWeekday::ALL,
                &just_after_midnight,
                Some("2026-10-17 23:59")
            )),
            Decision::NotDue
        );
    }

    /// DST 跳过的小时：02:30 被跳过时，03:00 的 tick 即为已过点。
    #[test]
    fn decide_covers_a_skipped_dst_hour() {
        let moment = now(SUNDAY, 3, 0);
        assert_eq!(
            decide(&input(2 * 60 + 30, &CronWeekday::ALL, &moment, None)),
            Decision::Fire(moment_of("2026-10-18", 2 * 60 + 30))
        );
    }

    /// DST 重复的小时：同一本地时刻第二次出现时，`last_fired` 的高水位语义挡住第二次触发。
    #[test]
    fn decide_covers_a_repeated_dst_hour() {
        let moment = now(SUNDAY, 1, 30);
        assert_eq!(
            decide(&input(90, &CronWeekday::ALL, &moment, None)),
            Decision::Fire(moment_of("2026-10-18", 90))
        );
        assert_eq!(
            decide(&input(
                90,
                &CronWeekday::ALL,
                &moment,
                Some("2026-10-18 01:30")
            )),
            Decision::NotDue
        );
    }

    /// 时钟回拨：日期倒退时既有 last_fired 保留不删；高水位语义抑制这次触发（保守方向）。
    #[test]
    fn clock_rollback_keeps_the_existing_record() {
        let mut state = CronState::default();
        state.mark_fired("task", "2026-10-18 21:00");
        let rolled_back = now(SATURDAY, 21, 0);
        assert_eq!(
            decide(&input(
                21 * 60,
                &CronWeekday::ALL,
                &rolled_back,
                state.last_fired("task")
            )),
            Decision::NotDue,
            "回拨后的时刻早于高水位：抑制，不重复派发"
        );
        assert_eq!(
            state.last_fired("task"),
            Some("2026-10-18 21:00"),
            "回拨不删既有记录"
        );
    }

    // -----------------------------------------------------------------------
    // 派发策略
    // -----------------------------------------------------------------------

    fn task_with(delivery: DeliveryPolicy, days: Vec<CronWeekday>) -> CronTask {
        CronTask {
            id: "task-a".to_string(),
            name: "任务 A".to_string(),
            vault: "/tmp/vault-a".to_string(),
            at: "21:00".to_string(),
            days,
            every_hours: None,
            prompt: "synthetic prompt".to_string(),
            delivery,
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
        }
    }

    fn plan_for<'a>(
        task: &'a CronTask,
        now: &'a LocalNow,
        last_fired: Option<&'a str>,
        inflight: bool,
        skipped_moment: Option<&'a str>,
        trigger: Trigger,
    ) -> Plan {
        plan(&PlanInput {
            task,
            at_minutes: 21 * 60,
            now,
            last_fired,
            inflight,
            pending_start: false,
            skipped_moment,
            trigger,
            paused: task.paused,
        })
    }

    /// 计划的种类与应触发时刻键（`Dispatch` 的 `missed` 另有专测）。
    fn notify_of(plan: &Plan) -> Option<String> {
        match plan {
            Plan::Notify(dispatch) => Some(dispatch.moment.key()),
            _ => None,
        }
    }

    fn handoff_of(plan: &Plan) -> Option<String> {
        match plan {
            Plan::Handoff(dispatch) => Some(dispatch.moment.key()),
            _ => None,
        }
    }

    fn skip_of(plan: &Plan) -> Option<(SkipReason, String)> {
        match plan {
            Plan::Skip(reason, moment) => Some((*reason, moment.key())),
            _ => None,
        }
    }

    #[test]
    fn plan_keeps_notify_then_run_at_a_notification_only() {
        let task = task_with(DeliveryPolicy::NotifyThenRun, CronWeekday::ALL.to_vec());
        let moment = now(SUNDAY, 21, 0);
        assert_eq!(
            notify_of(&plan_for(&task, &moment, None, false, None, Trigger::Timer)),
            Some("2026-10-18 21:00".to_string()),
            "缺省档只投通知：当前没有 vault 也不影响"
        );
    }

    /// 无人值守运行不再要求「目标 vault 是当前 vault」（change add-cron-cross-vault-run-dec21
    /// 的 D5 / tasks 3.1）：目标不是当前 vault、当前没有打开任何 vault、前端接线层未就绪，一律
    /// `Handoff`——可派发性在交接前另查，`plan` 不读文件系统。
    #[test]
    fn plan_hands_off_whatever_the_current_vault_is() {
        let task = task_with(DeliveryPolicy::RunThenNotify, CronWeekday::ALL.to_vec());
        let moment = now(SUNDAY, 21, 0);
        assert_eq!(
            handoff_of(&plan_for(&task, &moment, None, false, None, Trigger::Timer)),
            Some("2026-10-18 21:00".to_string())
        );
        assert_eq!(
            handoff_of(&plan_for(
                &task,
                &moment,
                None,
                false,
                None,
                Trigger::Startup
            )),
            Some("2026-10-18 21:00".to_string()),
            "拉取触发同样不看当前 vault"
        );
    }

    /// 已发起未接受（`pending_start`：正在交接前检查或等 provider 许可）⇒ `Idle`：既不重复派发，
    /// 也不落一条 `busy` skip——那一次发起自有它的终局（接受 / 拒绝）。
    #[test]
    fn plan_is_idle_while_a_start_is_pending() {
        let task = task_with(DeliveryPolicy::SilentRun, CronWeekday::ALL.to_vec());
        let moment = now(SUNDAY, 21, 0);
        let plan = plan(&PlanInput {
            task: &task,
            at_minutes: 21 * 60,
            now: &moment,
            last_fired: None,
            inflight: false,
            pending_start: true,
            skipped_moment: None,
            trigger: Trigger::Startup,
            paused: task.paused,
        });
        assert!(matches!(plan, Plan::Idle));
    }

    #[test]
    fn plan_skips_a_task_that_already_has_a_run_in_flight() {
        let task = task_with(DeliveryPolicy::SilentRun, CronWeekday::ALL.to_vec());
        let moment = now(SUNDAY, 21, 0);
        assert_eq!(
            skip_of(&plan_for(&task, &moment, None, true, None, Trigger::Focus)),
            Some((SkipReason::Busy, "2026-10-18 21:00".to_string()))
        );
    }

    /// 定时器不重试**该应触发时刻**已跳过的任务；拉取兜底照旧重试。换一个应触发时刻则是新的
    /// 派发，不受上一时刻的 skip 影响。`busy` 在这里只当「这一轮会被判 skip」的读数。
    #[test]
    fn plan_retries_only_on_pull_triggers() {
        let task = task_with(DeliveryPolicy::SilentRun, CronWeekday::ALL.to_vec());
        let moment = now(SUNDAY, 21, 0);
        assert!(
            matches!(
                plan_for(
                    &task,
                    &moment,
                    None,
                    true,
                    Some("2026-10-18 21:00"),
                    Trigger::Timer
                ),
                Plan::Idle
            ),
            "同一时刻已跳过：定时器不再尝试"
        );
        assert_eq!(
            skip_of(&plan_for(
                &task,
                &moment,
                None,
                true,
                Some("2026-10-18 21:00"),
                Trigger::VaultOpen
            )),
            Some((SkipReason::Busy, "2026-10-18 21:00".to_string())),
            "拉取兜底照旧重试"
        );
        assert_eq!(
            skip_of(&plan_for(
                &task,
                &moment,
                None,
                true,
                Some("2026-10-18 09:00"),
                Trigger::Timer
            )),
            Some((SkipReason::Busy, "2026-10-18 21:00".to_string())),
            "skip 记在别的时刻：这个时刻照常派发"
        );
    }

    #[test]
    fn plan_is_idle_when_not_due_or_already_fired() {
        let task = task_with(DeliveryPolicy::NotifyThenRun, CronWeekday::ALL.to_vec());
        let early = now(SUNDAY, 9, 0);
        assert!(matches!(
            plan_for(&task, &early, None, false, None, Trigger::Timer),
            Plan::Idle
        ));
        let fired = now(SUNDAY, 21, 30);
        assert!(
            matches!(
                plan_for(
                    &task,
                    &fired,
                    Some("2026-10-18 21:00"),
                    false,
                    None,
                    Trigger::Timer
                ),
                Plan::Idle
            ),
            "该时刻已触发：不重复派发"
        );
        let weekend_only = task_with(DeliveryPolicy::SilentRun, vec![CronWeekday::Wed]);
        assert!(matches!(
            plan_for(&weekend_only, &fired, None, false, None, Trigger::Timer),
            Plan::Idle
        ));
    }

    // -----------------------------------------------------------------------
    // 运行交接载荷（RunSpec + 任务载荷）
    // -----------------------------------------------------------------------

    fn handoff_for<'a>(
        task: &'a CronTask,
        trigger: Trigger,
        session_id: Option<&'a str>,
    ) -> Handoff {
        let scheduled = ScheduledTask {
            task: task.clone(),
            at_minutes: 0,
            vault_root: "/tmp/vault-a".to_string(),
        };
        handoff(&HandoffInput {
            scheduled: &scheduled,
            run_id: "run-1",
            trigger,
            loop_max: 42,
            session_id,
        })
    }

    /// 定时 / 拉取运行：无人值守槽位 + 无人可批即拒；预算只填轮次上限。
    #[test]
    fn handoff_for_scheduled_runs_is_unattended_and_rejects_approvals() {
        let task = task_with(DeliveryPolicy::RunThenNotify, CronWeekday::ALL.to_vec());
        let payload = handoff_for(&task, Trigger::Timer, None);

        assert_eq!(
            payload.spec.origin,
            RunOrigin::Cron {
                task: "task-a".to_string(),
                run_id: "run-1".to_string(),
            }
        );
        assert_eq!(
            payload.spec.session_target,
            SessionTarget::Unattended {
                key: "run-1".to_string()
            }
        );
        assert_eq!(
            payload.spec.approval_policy,
            ApprovalPolicy::RejectUnavailable
        );
        assert_eq!(
            payload.spec.budget,
            RunBudget {
                max_rounds: 42,
                max_tokens: 0,
                deadline: None,
            }
        );
        assert!(!payload.spec.background);
        assert_eq!(payload.trigger, "timer");
        assert_eq!(payload.vault, "/tmp/vault-a");
        assert_eq!(payload.prompt, "synthetic prompt");
        assert_eq!(payload.session, "new");
        assert_eq!(payload.session_id, None);
        assert_eq!(payload.model, None);
    }

    /// 点击发起：交互槽位 + 交互批准；会话槽位与批准策略都由契约值表达，不另带字符串判据。
    #[test]
    fn handoff_for_clicked_runs_uses_the_interactive_slot() {
        let task = task_with(DeliveryPolicy::NotifyThenRun, CronWeekday::ALL.to_vec());
        let payload = handoff_for(&task, Trigger::Click, None);

        assert_eq!(payload.spec.session_target, SessionTarget::Interactive);
        assert_eq!(payload.spec.approval_policy, ApprovalPolicy::Interactive);
        assert_eq!(payload.trigger, "click");
    }

    /// `dedicated` 只在其态下携带续写会话 id；`new` 档即使收到 id 也不带（避免下游误续写）。
    #[test]
    fn handoff_carries_session_id_only_for_dedicated_tasks() {
        let mut task = task_with(DeliveryPolicy::SilentRun, CronWeekday::ALL.to_vec());
        assert_eq!(
            handoff_for(&task, Trigger::Timer, Some("session-9")).session_id,
            None
        );

        task.session = crate::config::SessionShape::Dedicated;
        assert_eq!(
            handoff_for(&task, Trigger::Timer, Some("session-9")).session_id,
            Some("session-9".to_string())
        );
    }

    /// 线格式钉死：RunSpec 字段平铺（不嵌套 `spec`），任务载荷是 sibling 字段。
    /// 区分度：把 `#[serde(flatten)]` 换成嵌套对象、或漏掉任务字段，本用例必 FAIL。
    #[test]
    fn handoff_serializes_as_a_flat_run_spec_plus_task_payload() {
        let task = task_with(DeliveryPolicy::RunThenNotify, CronWeekday::ALL.to_vec());
        let value = serde_json::to_value(handoff_for(&task, Trigger::Timer, None)).unwrap();

        assert!(value.get("spec").is_none(), "契约字段必须平铺：{value}");
        assert_eq!(value["origin"]["kind"], "cron");
        assert_eq!(value["origin"]["task"], "task-a");
        assert_eq!(value["origin"]["run_id"], "run-1");
        assert_eq!(value["session_target"]["kind"], "unattended");
        assert_eq!(
            value["approval_policy"]["kind"], "reject_unavailable",
            "无人值守运行不得把批准策略写成交互：{value}"
        );
        // 10 件 = 9 件 vault 操作工具（change add-harness-vault-workspace-list 起含 `vault_list`）
        // + 落地位置回报工具；交接契约把整套工具授予 cron 运行，且 MUST NOT 含 `task`。
        assert_eq!(value["tool_policy"]["allow"].as_array().unwrap().len(), 10);
        assert!(
            !value["tool_policy"]["allow"]
                .as_array()
                .unwrap()
                .iter()
                .any(|name| name == "task"),
            "契约不得把委派工具 task 授予 cron 运行：{value}"
        );
        assert_eq!(value["budget"]["max_rounds"], 42);
        assert_eq!(value["budget"]["max_tokens"], 0);
        assert_eq!(value["background"], false);
        assert_eq!(value["trigger"], "timer");
        assert_eq!(value["vault"], "/tmp/vault-a");
        assert_eq!(value["prompt"], "synthetic prompt");
        assert_eq!(value["session"], "new");
        assert_eq!(value["session_id"], serde_json::Value::Null);
        assert_eq!(value["model"], serde_json::Value::Null);
    }

    // -----------------------------------------------------------------------
    // 状态文件
    // -----------------------------------------------------------------------

    /// 独占新建的临时目录（无 tempfile 依赖，与 config.rs / logging.rs 的测试惯例一致）。
    struct TempDir(PathBuf);
    static SEQ: AtomicU32 = AtomicU32::new(0);

    impl TempDir {
        fn new() -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let path = base.join(format!(
                    "lumir-cron-test-{}-{}-{:016x}",
                    std::process::id(),
                    SEQ.fetch_add(1, Ordering::Relaxed),
                    rand::random::<u64>(),
                ));
                match std::fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("create temp dir {}: {error}", path.display()),
                }
            }
            panic!("create temp dir: 16 次随机目录名全部撞名");
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// 判据 5 的装配层（重启后同日再点）：从磁盘上的 cron-state.json 读回状态，经
    /// `state_session_today` 装配 `ClickInput`——今天开始的会话 ⇒ 只打开不运行；昨天的会话 ⇒
    /// 不压制今天的运行。`clicked_today` 置空，模拟进程重启后内存去重已丢。
    #[test]
    fn restart_click_plan_is_assembled_from_the_state_file() {
        let now = LocalNow::now();
        let now_millis = chrono::Local::now().timestamp_millis();
        let today = format!("s{now_millis}-aaaa");
        let yesterday = format!("s{}-bbbb", now_millis - 24 * 60 * 60 * 1000);
        let dir = TempDir::new();
        let path = state_path(dir.path());
        std::fs::write(
            &path,
            serde_json::json!({
                "version": STATE_VERSION,
                "tasks": {
                    "t-today": { "session_id": today },
                    "t-yesterday": { "session_id": yesterday },
                }
            })
            .to_string(),
        )
        .unwrap();
        let (state, warnings) = load_state(&path);
        assert!(warnings.is_empty(), "{warnings:?}");

        let plan_for = |task: &str| {
            let session = state_session_today(&state, task, &now);
            plan_click(&ClickInput {
                state_session_today: session.as_deref(),
                ..click_input(DeliveryPolicy::NotifyThenRun)
            })
        };
        assert_eq!(
            plan_for("t-today"),
            ClickPlan::OpenSession(today.clone()),
            "重启后同日再点：只打开今天那次会话，不重跑"
        );
        assert_eq!(
            plan_for("t-yesterday"),
            ClickPlan::Run,
            "昨天的会话不压制今天的运行"
        );
        assert_eq!(
            plan_for("t-absent"),
            ClickPlan::Run,
            "状态里没有会话 ⇒ 照常运行"
        );
    }

    #[test]
    fn missing_state_file_is_silently_empty() {
        let dir = TempDir::new();
        let (state, warnings) = load_state(&state_path(dir.path()));
        assert_eq!(state, CronState::default());
        assert!(warnings.is_empty(), "缺失是常态，不告警：{warnings:?}");
    }

    #[test]
    fn corrupt_state_file_falls_back_with_warning() {
        for body in ["{not json", "{\"version\":1,\"tasks\":[]}"] {
            let dir = TempDir::new();
            let path = state_path(dir.path());
            std::fs::write(&path, body).unwrap();
            let (state, warnings) = load_state(&path);
            assert_eq!(state, CronState::default());
            assert_eq!(warnings.len(), 1, "body={body:?}");
        }
    }

    /// 旧档（version 1，`last_fired` 只到日期粒度）按「版本不符」处理：视为无状态 + 一条 warning，
    /// 零迁移代码（change add-cron-hourly-schedule-dec21 tasks 2.2）。
    ///
    /// 反向必红：把文件里的 `"version": 1` 改成当前实现版本（2）时本用例必 FAIL——那时不再有
    /// warning，`warnings[0]` 越界 panic。
    #[test]
    fn version_1_state_is_treated_as_no_state_with_warning() {
        let dir = TempDir::new();
        let path = state_path(dir.path());
        std::fs::write(
            &path,
            r#"{"version":1,"tasks":{"a":{"last_fired":"2026-10-18"}}}"#,
        )
        .unwrap();
        let (state, warnings) = load_state(&path);
        assert_eq!(state, CronState::default(), "旧档视为无状态，不做迁移");
        assert_eq!(warnings.len(), 1, "{warnings:?}");
        assert!(warnings[0].contains("version"), "{warnings:?}");
        // 当前实现版本读得回（版本相符 ⇒ 无 warning）。
        let current = format!(r#"{{"version":{STATE_VERSION},"tasks":{{}}}}"#);
        std::fs::write(&path, current).unwrap();
        let (state, warnings) = load_state(&path);
        assert_eq!(state, CronState::default());
        assert!(warnings.is_empty(), "{warnings:?}");
    }

    #[test]
    fn state_round_trips_through_atomic_replace() {
        let dir = TempDir::new();
        let path = state_path(dir.path());
        let mut state = CronState::default();
        state.mark_fired("task-a", "2026-10-18 21:00");
        state.set_session("task-a", Some("session-1"));
        save_state(&path, &state).expect("写状态");

        let (loaded, warnings) = load_state(&path);
        assert!(warnings.is_empty(), "{warnings:?}");
        assert_eq!(loaded, state);
        assert_eq!(loaded.last_fired("task-a"), Some("2026-10-18 21:00"));
        assert_eq!(loaded.session_id("task-a"), Some("session-1"));
        assert!(
            !path.with_extension("json.tmp").exists(),
            "原子写不应留下临时文件"
        );
    }

    /// `session_id` 缺省不写进磁盘（状态文件只记在场字段），读回仍是 `None`。
    #[test]
    fn session_id_is_optional_on_the_record() {
        let dir = TempDir::new();
        let path = state_path(dir.path());
        let mut state = CronState::default();
        state.mark_fired("task-a", "2026-10-18 21:00");
        save_state(&path, &state).expect("写状态");
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("session_id"), "{text}");
        let (loaded, _) = load_state(&path);
        assert_eq!(loaded.session_id("task-a"), None);
        // set_session(None) 不改写既有值
        loaded.clone().set_session("task-a", None);
        assert_eq!(loaded.session_id("task-a"), None);
    }

    #[test]
    fn run_ids_are_unique_within_the_process() {
        let first = new_run_id();
        let second = new_run_id();
        assert_ne!(first, second);
        assert!(!first.is_empty());
    }

    // -----------------------------------------------------------------------
    // 运行期任务集重载（change add-cron-conversational-registration design §3.3 / tasks 3.6）
    // -----------------------------------------------------------------------

    fn scheduled(id: &str, at: &str, days: Vec<CronWeekday>) -> ScheduledTask {
        let task = CronTask {
            id: id.to_string(),
            name: "合成任务".to_string(),
            vault: "/tmp/vault-a".to_string(),
            at: at.to_string(),
            days,
            every_hours: None,
            prompt: "synthetic prompt".to_string(),
            delivery: DeliveryPolicy::NotifyThenRun,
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
        let at_minutes = parse_at(at).expect("测试里的 at 合法");
        ScheduledTask {
            task,
            at_minutes,
            vault_root: "/tmp/vault-a".to_string(),
        }
    }

    fn scheduled_paused(id: &str, at: &str) -> ScheduledTask {
        let mut scheduled = scheduled(id, at, CronWeekday::ALL.to_vec());
        scheduled.task.paused = true;
        scheduled
    }

    /// 立即运行在途互斥：无在途 → 发起；在途且会话已知（dedicated）→ 打开；在途且会话未知（new）→ 提示。
    #[test]
    fn plan_run_now_splits_start_open_and_unknown() {
        assert_eq!(plan_run_now(None), RunNowPlan::Start);
        assert_eq!(
            plan_run_now(Some(Some("s-9"))),
            RunNowPlan::OpenSession("s-9".to_string())
        );
        assert_eq!(plan_run_now(Some(None)), RunNowPlan::InFlightUnknown);
    }

    /// 恢复（暂停 → 未暂停）且当日已过点：写当日种子、不补触发（spec「过点恢复不补触发」）。
    #[test]
    fn plan_reload_resume_after_due_writes_seed_and_skips_today() {
        let previous = vec![scheduled_paused("t", "21:00")];
        let next = vec![scheduled("t", "21:00", CronWeekday::ALL.to_vec())];
        let moment = now((2026, 10, 18), 21, 30);
        let mut state = CronState::default();
        let plan = plan_reload(&previous, next, 50, &moment, &mut state);
        assert_eq!(plan.seeded, vec!["t".to_string()], "过点恢复写种子");
        assert_eq!(
            state.last_fired("t"),
            Some("2026-10-18 21:00"),
            "种子 = 最晚一个 ≤ 现在的应触发时刻；已过时刻不补发"
        );
    }

    /// 新增 / 移除 / 改 `at` 三种变化一次覆盖：任务集整体替换、被删 id 上报、`loop_max` 随重载更新。
    #[test]
    fn plan_reload_replaces_the_set_and_reports_removed_ids() {
        let previous = vec![
            scheduled("kept", "21:00", CronWeekday::ALL.to_vec()),
            scheduled("gone", "22:00", CronWeekday::ALL.to_vec()),
        ];
        let next = vec![
            // 同 id 改 at：算「替换」，不算新增，因此不写种子。
            scheduled("kept", "23:00", CronWeekday::ALL.to_vec()),
            scheduled("fresh", "23:30", CronWeekday::ALL.to_vec()),
        ];
        let moment = now((2026, 10, 18), 21, 30);
        let mut state = CronState::default();
        state.set_session("gone", Some("session-9"));
        let plan = plan_reload(&previous, next, 50, &moment, &mut state);

        assert_eq!(plan.tasks.len(), 2);
        assert_eq!(plan.tasks[0].task.at, "23:00", "任务集按文件当下内容替换");
        assert_eq!(plan.removed, vec!["gone".to_string()]);
        assert_eq!(plan.loop_max, 50);
        assert!(plan.seeded.is_empty(), "改 at 不是新增：{plan:?}");
        // 被删任务的状态记录惰性残留（不为清理做扫描）。
        assert_eq!(state.session_id("gone"), Some("session-9"));
    }

    /// 只有**本次新增且注册时刻已过点**的任务写当日种子；未到点的照常派发。
    #[test]
    fn plan_reload_seeds_only_new_tasks_that_are_already_due() {
        let previous = vec![scheduled("old", "21:00", CronWeekday::ALL.to_vec())];
        let next = vec![
            scheduled("old", "21:00", CronWeekday::ALL.to_vec()),
            scheduled("due", "20:00", CronWeekday::ALL.to_vec()),
            scheduled("later", "22:00", CronWeekday::ALL.to_vec()),
        ];
        let moment = now((2026, 10, 18), 21, 30);
        let mut state = CronState::default();
        let plan = plan_reload(&previous, next, 50, &moment, &mut state);

        assert_eq!(plan.seeded, vec!["due".to_string()]);
        assert_eq!(state.last_fired("due"), Some("2026-10-18 20:00"));
        assert_eq!(state.last_fired("later"), None, "未到点不写种子");
        assert_eq!(state.last_fired("old"), None, "既有任务不走种子");
    }

    /// 新增任务的 `days` 不含今天 ⇒ 不写种子（判据与 `decide` 同一组输入）。
    #[test]
    fn plan_reload_does_not_seed_when_today_is_not_in_days() {
        let moment = now((2026, 10, 18), 21, 30); // 周日
        let next = vec![scheduled("weekday-only", "20:00", vec![CronWeekday::Mon])];
        let mut state = CronState::default();
        let plan = plan_reload(&[], next, 50, &moment, &mut state);

        assert!(plan.seeded.is_empty());
        assert_eq!(state.last_fired("weekday-only"), None);
    }

    /// 重载回执投影（design §3.8）：只有「收到回执且没有失败原因」才是 active；超时 / 失败回执
    /// 一律 pending_restart。区分度：把 `None` 当 active（「写了文件就说生效」）本用例必 FAIL。
    #[test]
    fn effect_of_ack_distinguishes_active_from_pending_restart() {
        let ok = ReloadOutcome {
            applied: 2,
            seeded: vec!["daily-log".to_string()],
            error: None,
            notify_permission: NotifyPermission::Granted,
        };
        let (effect, seeded) = effect_of(Some(&ok));
        assert_eq!(effect, CronEffect::Active);
        assert_eq!(seeded, vec!["daily-log".to_string()]);

        let failed = ReloadOutcome {
            applied: 1,
            seeded: Vec::new(),
            error: Some("配置文件不是合法 JSON".to_string()),
            notify_permission: NotifyPermission::Granted,
        };
        assert_eq!(effect_of(Some(&failed)).0, CronEffect::PendingRestart);
        assert_eq!(effect_of(None).0, CronEffect::PendingRestart);
        assert!(effect_of(None).1.is_empty());
    }

    /// 投递连续失败的可见提示（M635）：达到阈值那一次上屏一次，同一段连续失败不重复提示；
    /// 成功清零后，下一段连续失败重新提示。
    ///
    /// 区分度（REVIEW.md「断言等价于子串」条）：把「只提示一次」写成「每次达阈值都提示」或
    /// 「首次失败就提示」，下面 `assert_eq!(None)` / `assert_eq!(Some(3))` 都会红。
    #[test]
    fn notify_failure_streak_surfaces_once_per_streak() {
        let mut streak = NotifyFailureStreak::default();
        assert_eq!(streak.record_failure(), None);
        assert_eq!(streak.record_failure(), None);
        assert_eq!(streak.consecutive(), 2);
        assert_eq!(
            streak.record_failure(),
            Some(NOTIFY_FAILURE_NOTICE_AFTER),
            "达到阈值那一次必须返回次数（调用方据此上屏）"
        );
        assert_eq!(streak.record_failure(), None, "同一段连续失败不重复上屏");
        assert_eq!(streak.consecutive(), 4);

        streak.record_success();
        assert_eq!(streak.consecutive(), 0);
        assert_eq!(streak.record_failure(), None);
        assert_eq!(streak.record_failure(), None);
        assert_eq!(
            streak.record_failure(),
            Some(NOTIFY_FAILURE_NOTICE_AFTER),
            "清零后的下一段连续失败要重新提示"
        );
    }

    /// 注册告知句的两档措辞（D551 / D552，M636 定论）：拒绝与「身份未被认可」必须分开——
    /// 后者让用户「去系统设置打开」是误导（设置里的条目属于别的签名身份）。区分度：两档写成
    /// 同一句、或身份档里出现「系统设置」的引导，本用例必 FAIL。
    #[test]
    fn notify_permission_notice_splits_denied_from_unrecognized() {
        let denied_zh = notify_permission_notice(NotifyPermission::Denied, UiLanguage::Zh).unwrap();
        let denied_en = notify_permission_notice(NotifyPermission::Denied, UiLanguage::En).unwrap();
        let identity_zh =
            notify_permission_notice(NotifyPermission::Unrecognized, UiLanguage::Zh).unwrap();
        let identity_en =
            notify_permission_notice(NotifyPermission::Unrecognized, UiLanguage::En).unwrap();

        assert_ne!(denied_zh, identity_zh, "两档成因不能共用一句");
        assert_ne!(denied_en, identity_en);
        assert!(denied_zh.contains("系统设置"), "{denied_zh}");
        assert!(denied_en.contains("System Settings"), "{denied_en}");
        assert!(identity_zh.contains("签名") && identity_en.contains("signature"));
        assert!(
            !identity_zh.contains("系统设置") && !identity_en.contains("System Settings"),
            "身份档 MUST NOT 把用户引向系统设置：{identity_zh} / {identity_en}"
        );
        assert_eq!(
            notify_permission_notice(NotifyPermission::Granted, UiLanguage::Zh),
            None
        );
        assert_eq!(
            notify_permission_notice(NotifyPermission::Unknown, UiLanguage::Zh),
            None
        );
    }

    /// 注册告知的判别点（M635）：只有 `notify-then-run` × 「送不出去」才出句；已授权 /
    /// 无法判定 / 其它两档一律不出句。区分度：把判据写成「只要被拒就出句」（漏掉档位）本用例必 FAIL。
    #[test]
    fn registration_notice_only_for_notify_then_run_when_blocked() {
        for permission in [NotifyPermission::Denied, NotifyPermission::Unrecognized] {
            assert_eq!(
                registration_notice(DeliveryPolicy::NotifyThenRun, permission, UiLanguage::Zh),
                notify_permission_notice(permission, UiLanguage::Zh),
                "notify-then-run 且送不出去：出句"
            );
        }
        for permission in [NotifyPermission::Granted, NotifyPermission::Unknown] {
            assert_eq!(
                registration_notice(DeliveryPolicy::NotifyThenRun, permission, UiLanguage::Zh),
                None,
                "没读到「送不出去」就不出句：{permission:?}"
            );
        }
        for delivery in [DeliveryPolicy::RunThenNotify, DeliveryPolicy::SilentRun] {
            assert_eq!(
                registration_notice(delivery, NotifyPermission::Denied, UiLanguage::Zh),
                None,
                "只有 notify-then-run 依赖通知投递：{delivery:?}"
            );
        }
    }

    /// 连续失败提示的措辞分档（M635 / M636）：身份未被认可时点名签名成因，其余走通用档
    /// ——通用档不能把「系统设置」说成唯一出路（已授权仍失败时它不解决问题）。
    #[test]
    fn delivery_failed_code_splits_identity_cause() {
        assert_eq!(
            delivery_failed_code(Some(NotifyPermission::Unrecognized)),
            "cron_notify_delivery_failed_identity"
        );
        for permission in [
            None,
            Some(NotifyPermission::Denied),
            Some(NotifyPermission::Granted),
            Some(NotifyPermission::Unknown),
        ] {
            assert_eq!(
                delivery_failed_code(permission),
                "cron_notify_delivery_failed",
                "{permission:?}"
            );
        }
    }

    /// 空表替换不 panic：任务全删是合法状态（守护空转）。
    #[test]
    fn plan_reload_to_an_empty_set_is_silent() {
        let previous = vec![scheduled("only", "21:00", CronWeekday::ALL.to_vec())];
        let moment = now((2026, 10, 18), 21, 30);
        let mut state = CronState::default();
        let plan = plan_reload(&previous, Vec::new(), 12, &moment, &mut state);

        assert!(plan.tasks.is_empty());
        assert_eq!(plan.removed, vec!["only".to_string()]);
        assert!(plan.seeded.is_empty());
        assert_eq!(plan.loop_max, 12);
    }

    /// 被删任务的内存记录清理边界（design §3.3 第 5 步）：`skipped_today` / `clicked_today`
    /// 清掉，**在途运行记录保留**（它还要收尾并回执）。区分度：把 inflight 也传进
    /// `retain_live_tasks` 的实现在下列断言里必 FAIL。
    #[test]
    fn reload_pruning_clears_memory_marks_but_keeps_inflight() {
        let removed = vec!["gone".to_string()];
        let mut skipped: std::collections::HashMap<String, String> = [
            ("gone".to_string(), "2026-10-18".to_string()),
            ("kept".to_string(), "2026-10-18".to_string()),
        ]
        .into_iter()
        .collect();
        let mut clicked: std::collections::HashMap<String, String> =
            [("gone".to_string(), "2026-10-18".to_string())]
                .into_iter()
                .collect();
        let mut inflight: std::collections::HashMap<String, String> =
            [("run-1".to_string(), "gone".to_string())]
                .into_iter()
                .collect();

        retain_live_tasks(&mut skipped, &removed);
        retain_live_tasks(&mut clicked, &removed);
        // in-flight 明确不经过 prune。
        assert!(!skipped.contains_key("gone"));
        assert!(skipped.contains_key("kept"));
        assert!(clicked.is_empty());
        assert_eq!(
            inflight.remove("run-1").as_deref(),
            Some("gone"),
            "被删任务的在途运行必须保留到终态回执"
        );
    }

    // -----------------------------------------------------------------------
    // 调度工具的落盘语义（change add-cron-conversational-registration tasks 2.8 / 2.9）
    // -----------------------------------------------------------------------

    fn task_args() -> serde_json::Value {
        serde_json::json!({
            "id": "daily-log",
            "name": "写日记",
            "at": "21:00",
            "prompt": "写今日 log",
            "vault": "/tmp/vault-a",
        })
    }

    /// 成功 create：① 新项在场 ② 模型没给的键缺席 ③ 其它表与未知顶层键保留 ④ `version` 未降
    /// ⑤ 工具侧零写 `cron-state.json`。
    #[test]
    fn create_task_writes_only_the_given_keys_and_keeps_the_rest() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        let state = state_path(dir.path());
        std::fs::write(
            &config,
            r#"{"version":7,"unknown_top":{"keep":[1,2]},"ui":{"theme":"dark"},"cron":{"tasks":[]}}"#,
        )
        .unwrap();
        std::fs::write(&state, r#"{"version":1,"tasks":{}}"#).unwrap();
        let state_meta = std::fs::metadata(&state).unwrap();
        let state_body = std::fs::read(&state).unwrap();

        let draft = CronTaskDraft::from_args(&task_args(), "/tmp/vault-a");
        let task = create_task_at(&config, &draft).expect("合法任务应写入");
        assert_eq!(task.id, "daily-log");

        let value: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&config).unwrap()).unwrap();
        let tasks = value["cron"]["tasks"].as_array().unwrap();
        assert_eq!(tasks.len(), 1);
        let item = &tasks[0];
        assert_eq!(item["id"], "daily-log");
        assert_eq!(item["at"], "21:00");
        assert_eq!(item["prompt"], "写今日 log");
        assert_eq!(item["vault"], "/tmp/vault-a");
        for absent in [
            "days",
            "delivery",
            "session",
            "model",
            "executor",
            "script",
            "interpreter",
            "script_args",
            "timeout",
            "write_dirs",
            "net_hosts",
        ] {
            assert!(
                item.get(absent).is_none(),
                "缺省键不得写死：{absent}：{item}"
            );
        }
        assert_eq!(value["unknown_top"], serde_json::json!({"keep": [1,2]}));
        assert_eq!(value["ui"], serde_json::json!({"theme": "dark"}));
        assert_eq!(value["version"], serde_json::json!(7), "高版本不降回");

        // 工具不写状态文件：内容与 mtime 都不变。
        assert_eq!(
            std::fs::read(&state).unwrap(),
            state_body,
            "状态文件内容被改"
        );
        assert_eq!(
            std::fs::metadata(&state).unwrap().modified().unwrap(),
            state_meta.modified().unwrap(),
            "状态文件 mtime 被改（工具侧零写）"
        );
    }

    /// agent 任务经工具写入→装载往返：不序列化出任何脚本字段（避免保存→重载误判成「agent 带
    /// 脚本字段」而丢项）。
    #[test]
    fn create_agent_task_reloads_without_script_fields() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        std::fs::write(&config, r#"{"cron":{"tasks":[]}}"#).unwrap();
        let draft = CronTaskDraft::from_args(
            &serde_json::json!({"id":"a","name":"任务","at":"21:00","prompt":"p","vault":"/tmp/v"}),
            "/tmp/v",
        );
        create_task_at(&config, &draft).expect("合法 agent 任务应写入");
        let reloaded = crate::config::read_cron_tasks_at(&config);
        assert_eq!(reloaded.len(), 1);
        assert_eq!(reloaded[0].executor, crate::config::CronExecutor::Agent);
        assert!(reloaded[0].script.is_empty());
        assert!(reloaded[0].write_dirs.is_empty());
        assert!(reloaded[0].net_hosts.is_empty());
        let raw: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&config).unwrap()).unwrap();
        let item = &raw["cron"]["tasks"][0];
        for key in [
            "executor",
            "script",
            "interpreter",
            "script_args",
            "timeout",
            "write_dirs",
            "net_hosts",
        ] {
            assert!(item.get(key).is_none(), "{key} 不得写死：{item}");
        }
    }

    /// 脚本任务空能力清单（write_dirs=[] / net_hosts=[]）经工具写入→装载往返：字段保留、不误判。
    #[test]
    fn create_script_task_empty_capabilities_round_trips() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        std::fs::write(&config, r#"{"cron":{"tasks":[]}}"#).unwrap();
        let draft = CronTaskDraft::from_args(
            &serde_json::json!({
                "id":"s","name":"脚本","at":"21:00","vault":"/tmp/v",
                "executor":"script","script":"x.sh","write_dirs":[],"net_hosts":[]
            }),
            "/tmp/v",
        );
        create_task_at(&config, &draft).expect("合法脚本任务应写入");
        let reloaded = crate::config::read_cron_tasks_at(&config);
        assert_eq!(reloaded.len(), 1);
        assert_eq!(reloaded[0].executor, crate::config::CronExecutor::Script);
        assert_eq!(reloaded[0].script, "x.sh");
        assert!(reloaded[0].write_dirs.is_empty());
        assert!(reloaded[0].net_hosts.is_empty());
        assert_eq!(
            reloaded[0].interpreter,
            crate::config::CronInterpreter::Bash
        );
        assert_eq!(reloaded[0].timeout, 60);
    }

    /// 失败路径（非法 / 重名 / 落盘失败）配置逐字节不变。
    ///
    /// 区分度：同组用例先做一次**成功写**（同一个文件、同一个入口），证明文件可写；否则「失败
    /// 也没改」可能只是「根本写不进去」。
    #[test]
    fn create_task_failures_leave_the_config_byte_identical() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        std::fs::write(
            &config,
            r#"{"version":1,"cron":{"tasks":[{"id":"taken","name":"既有","vault":"/tmp/v","at":"22:00","prompt":"p"}]}}"#,
        )
        .unwrap();

        // 先证明可写：成功写一条，再回到原内容做失败断言。
        let ok = CronTaskDraft::from_args(
            &serde_json::json!({"id":"fresh","name":"新任务","at":"09:00","prompt":"p","vault":"/tmp/v"}),
            "/tmp/v",
        );
        create_task_at(&config, &ok).expect("同文件必须先可写");
        std::fs::write(
            &config,
            r#"{"version":1,"cron":{"tasks":[{"id":"taken","name":"既有","vault":"/tmp/v","at":"22:00","prompt":"p"}]}}"#,
        )
        .unwrap();
        let before = std::fs::read(&config).unwrap();

        for (args, code) in [
            (
                serde_json::json!({"id":"bad","name":"坏任务","at":"25:00","prompt":"p","vault":"/tmp/v"}),
                "cron_task_invalid",
            ),
            (
                serde_json::json!({"id":"taken","name":"重名","at":"09:00","prompt":"p","vault":"/tmp/v"}),
                "cron_task_exists",
            ),
        ] {
            let draft = CronTaskDraft::from_args(&args, "/tmp/v");
            let error = create_task_at(&config, &draft).expect_err("应拒绝");
            assert_eq!(error.code, code, "{error:?}");
            assert_eq!(
                std::fs::read(&config).unwrap(),
                before,
                "失败不得改动配置：{args}"
            );
        }

        // 落盘失败：父路径是普通文件，连目录都建不出来。
        let blocker = dir.path().join("blocker");
        std::fs::write(&blocker, b"not a dir").unwrap();
        let draft = CronTaskDraft::from_args(&task_args(), "/tmp/vault-a");
        let error = create_task_at(&blocker.join("config.json"), &draft).expect_err("应拒绝");
        assert_eq!(error.code, "config_write_failed", "{error:?}");
    }

    /// 重名的唯一性判据是**文件里的全部 id**（含装载期因非法而被丢弃的项）：否则下次启动的
    /// 「保留首项」会把刚写进去的那条丢掉。
    #[test]
    fn create_task_rejects_ids_that_only_appear_in_dropped_items() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        std::fs::write(
            &config,
            r#"{"cron":{"tasks":[{"id":"ghost","vault":"/tmp/v","at":"25:00","prompt":"p"}]}}"#,
        )
        .unwrap();
        let draft = CronTaskDraft::from_args(
            &serde_json::json!({"id":"ghost","at":"09:00","prompt":"p","vault":"/tmp/v"}),
            "/tmp/v",
        );
        let error = create_task_at(&config, &draft).expect_err("装载期丢弃的 id 也算重名");
        assert_eq!(error.code, "cron_task_exists", "{error:?}");
        assert!(
            error.message.contains("25:00"),
            "应指出既有任务的 at：{error:?}"
        );
    }

    /// 装载期与工具侧**同一句原因**（design §5 / tasks 1.2）：同一组非法形态经两条入口各跑一次，
    /// `field` 与原因文案逐字相等。区分度：任何一处文案被改写，本用例必 FAIL。
    #[test]
    fn load_and_tool_report_the_same_field_and_reason() {
        for item in [
            serde_json::json!({"id":"x","vault":"/tmp/v","at":"25:00","prompt":"p"}),
            serde_json::json!({"id":"","vault":"/tmp/v","at":"21:00","prompt":"p"}),
            serde_json::json!({"id":"x","vault":"relative/path","at":"21:00","prompt":"p"}),
            serde_json::json!({"id":"x","vault":"/tmp/v","at":"21:00","prompt":"   "}),
            serde_json::json!({"id":"x","vault":"/tmp/v","at":"21:00","prompt":"p","days":[]}),
            serde_json::json!({"id":"x","vault":"/tmp/v","at":21,"prompt":"p"}),
        ] {
            let dir = TempDir::new();
            let config = dir.path().join("config.json");
            let body = serde_json::json!({"cron":{"tasks":[item]}});
            std::fs::write(&config, serde_json::to_string(&body).unwrap()).unwrap();

            let snapshot = crate::config::load_from(&config);
            let load_issue = snapshot
                .cron_issues
                .first()
                .unwrap_or_else(|| panic!("装载期应丢弃：{item}"));
            // 工具侧换一个 id：重名检查先于字段检查，同 id 会掩盖本用例要比的字段文案。
            let mut tool_args = item.clone();
            if tool_args["id"] == serde_json::json!("x") {
                tool_args["id"] = serde_json::json!("tool-side");
            }
            let draft = CronTaskDraft::from_args(&tool_args, "/tmp/v");
            let error = create_task_at(&config, &draft).expect_err("工具侧应拒绝");

            assert_eq!(error.code, "cron_task_invalid", "{item}");
            assert_eq!(
                error.field.as_deref(),
                Some(load_issue.field.as_str()),
                "字段定位不一致：{item}"
            );
            assert_eq!(
                error.reason.as_deref(),
                Some(load_issue.reason.as_str()),
                "原因文案不一致：{item}"
            );
        }
    }

    #[test]
    fn unavailable_store_blocks_script_removal_only() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        let data = serde_json::json!({"cron":{"tasks":[{"id":"a"},{"id":"b","executor":"agent"},{"id":"c","executor":"script","script":"task.sh"}]}});
        std::fs::write(&config, data.to_string()).unwrap();
        remove_agent_only(&config, "a").unwrap();
        remove_agent_only(&config, "b").unwrap();
        let before = std::fs::read(&config).unwrap();
        assert_eq!(
            remove_agent_only(&config, "c").unwrap_err().code,
            "config_write_failed"
        );
        assert_eq!(std::fs::read(&config).unwrap(), before);
        assert_eq!(
            crate::config::read_config_json(&config)["cron"]["tasks"],
            serde_json::json!([data["cron"]["tasks"][2]])
        );
    }

    /// `remove`：目标存在则删除并回执；不存在报 `cron_task_not_found` 且配置逐字节不变。
    #[test]
    fn remove_task_deletes_only_the_named_entry() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        std::fs::write(
            &config,
            r#"{"cron":{"tasks":[{"id":"a","vault":"/tmp/v","at":"21:00","prompt":"p"},{"id":"b","vault":"/tmp/v","at":"22:00","prompt":"p"}]}}"#,
        )
        .unwrap();
        remove_task_at(&config, "a").expect("应删除");
        let value: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&config).unwrap()).unwrap();
        let tasks = value["cron"]["tasks"].as_array().unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0]["id"], "b");

        let before = std::fs::read(&config).unwrap();
        let error = remove_task_at(&config, "missing").expect_err("不存在应报错");
        assert_eq!(error.code, "cron_task_not_found", "{error:?}");
        assert_eq!(std::fs::read(&config).unwrap(), before, "失败不得改配置");
    }

    /// `list`：读配置有效任务 + 只读状态文件；状态缺失时 `last_fired = None`，存在时取当日值。
    #[test]
    fn list_tasks_reads_config_and_state_without_writing() {
        let dir = TempDir::new();
        let config = dir.path().join("config.json");
        let state = state_path(dir.path());
        std::fs::write(
            &config,
            r#"{"cron":{"tasks":[{"id":"a","name":"任务A","vault":"/tmp/v","at":"21:00","prompt":"p"},{"id":"broken","name":"坏项","vault":"/tmp/v","at":"25:00","prompt":"p"}]}}"#,
        )
        .unwrap();

        let tasks = list_tasks_at(&config, &state);
        assert_eq!(tasks.len(), 1, "非法项在列表里不可见（与装载期同一套校验）");
        assert_eq!(tasks[0].id, "a");
        assert_eq!(tasks[0].last_fired, None);

        let mut cron_state = CronState::default();
        cron_state.mark_fired("a", "2026-10-18 21:00");
        save_state(&state, &cron_state).unwrap();
        let before = std::fs::read(&config).unwrap();
        let tasks = list_tasks_at(&config, &state);
        assert_eq!(tasks[0].last_fired.as_deref(), Some("2026-10-18 21:00"));
        assert_eq!(std::fs::read(&config).unwrap(), before, "list 不写配置文件");

        // 配置不可解析 ⇒ 空表（宽读，不报错）。
        std::fs::write(&config, "{not json").unwrap();
        assert!(list_tasks_at(&config, &state).is_empty());
    }

    /// 批准卡预览：`skip_today` 与线程用同一个判据；缺省字段按缺省档展示。
    #[test]
    fn create_preview_reports_due_state_and_defaults() {
        let draft = CronTaskDraft::from_args(
            &serde_json::json!({"id":"a","at":"21:00","prompt":"p"}),
            "/abs/vault",
        );
        let before = create_preview(&draft, &now((2026, 10, 18), 20, 0));
        assert_eq!(before["skip_today"], serde_json::json!(false));
        assert_eq!(before["vault"], "/abs/vault");
        assert_eq!(before["delivery"], "notify-then-run");
        assert_eq!(before["session"], "new");
        assert_eq!(
            before["days"],
            serde_json::json!(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])
        );
        assert_eq!(before["prompt"], "p");

        let after = create_preview(&draft, &now((2026, 10, 18), 21, 30));
        assert_eq!(after["skip_today"], serde_json::json!(true));
    }

    /// 退避序列：30s 起、逐次翻倍、封顶 15 分钟；没有失败就没有退避。
    #[test]
    fn delivery_retry_delay_doubles_and_caps() {
        use super::{delivery_retry_delay, DELIVERY_RETRY_MAX};
        assert_eq!(delivery_retry_delay(0), std::time::Duration::ZERO);
        assert_eq!(delivery_retry_delay(1), std::time::Duration::from_secs(30));
        assert_eq!(delivery_retry_delay(2), std::time::Duration::from_secs(60));
        assert_eq!(delivery_retry_delay(3), std::time::Duration::from_secs(120));
        assert_eq!(delivery_retry_delay(4), std::time::Duration::from_secs(240));
        assert_eq!(delivery_retry_delay(5), std::time::Duration::from_secs(480));
        assert_eq!(delivery_retry_delay(6), DELIVERY_RETRY_MAX);
        assert_eq!(delivery_retry_delay(7), DELIVERY_RETRY_MAX);
        // 极端输入不 panic、不溢出。
        assert_eq!(delivery_retry_delay(u32::MAX), DELIVERY_RETRY_MAX);
    }

    /// 退避窗口内的评估不重试、窗口过后重试；达到**该应触发时刻**的上限后本时刻恒不重试，换一个
    /// 应触发时刻重新开始（change add-cron-hourly-schedule-dec21：口径由「当日」改为「时刻」）。
    #[test]
    fn delivery_retry_backs_off_then_gives_up_for_the_moment() {
        use super::{DeliveryRetry, RetryOutcome, DELIVERY_RETRY_LIMIT};
        use std::time::{Duration, Instant};

        let t0 = Instant::now();
        let moment = "2026-10-23 09:00";
        let mut retry = DeliveryRetry::new(moment, t0);
        assert!(retry.ready(moment, t0), "首次尝试立即允许");

        // 第 1 次失败：30s 内不重试。
        let outcome = retry.record_failure(moment, t0);
        assert_eq!(
            outcome,
            RetryOutcome::Retry {
                failures: 1,
                next_in: Duration::from_secs(30)
            }
        );
        assert!(!retry.ready(moment, t0));
        assert!(!retry.ready(moment, t0 + Duration::from_secs(29)));
        assert!(retry.ready(moment, t0 + Duration::from_secs(30)));

        // 连续失败到上限：最后一次返回 GivenUp，此后本时刻不再允许尝试。
        let mut at = t0 + Duration::from_secs(30);
        let mut last = None;
        while retry.failures() + 1 < DELIVERY_RETRY_LIMIT {
            last = Some(retry.record_failure(moment, at));
            at += Duration::from_secs(60 * 60);
        }
        let outcome = retry.record_failure(moment, at);
        assert_eq!(
            outcome,
            RetryOutcome::GivenUp {
                failures: DELIVERY_RETRY_LIMIT
            },
            "第 {DELIVERY_RETRY_LIMIT} 次失败即本时刻放弃（中间结果：{last:?}）"
        );
        assert!(!retry.ready(moment, at + Duration::from_secs(24 * 60 * 60)));

        // 换一个应触发时刻：重新计数，立即允许（小时级任务不会被上一时刻的失败压住）。
        let next_moment = "2026-10-23 10:00";
        assert!(retry.ready(next_moment, at));
        assert_eq!(
            retry.record_failure(next_moment, at),
            RetryOutcome::Retry {
                failures: 1,
                next_in: Duration::from_secs(30)
            },
            "下一个应触发时刻的第一次失败按新时刻重新计数"
        );
    }

    // ── 点击通知的落点（M752） ─────────────────────────────────────────────
    //
    // 这四条形状是真实的现场来源：①冷启动期点掉通知（接线层还没装好）、②同一通知点两次、
    // ③进程重启后点昨天的通知、④`run-then-notify` / `silent-run` 的点击落点。

    fn click_input<'a>(delivery: DeliveryPolicy) -> ClickInput<'a> {
        ClickInput {
            delivery,
            kind: match delivery {
                DeliveryPolicy::RunThenNotify => NoticeKind::Result,
                _ => NoticeKind::Trigger,
            },
            session_snapshot: None,
            inflight: false,
            bridge_ready: true,
            clicked_today: None,
            state_session_today: None,
        }
    }

    #[test]
    fn click_defers_while_the_bridge_is_not_ready() {
        for delivery in [
            DeliveryPolicy::NotifyThenRun,
            DeliveryPolicy::RunThenNotify,
            DeliveryPolicy::SilentRun,
        ] {
            let input = ClickInput {
                bridge_ready: false,
                ..click_input(delivery)
            };
            assert_eq!(
                plan_click(&input),
                ClickPlan::Defer,
                "{delivery:?}：接线层未就绪时点击必须保留（通知点掉就没有第二次机会），不得按失败落地"
            );
        }
    }

    #[test]
    fn first_click_runs_and_repeat_click_only_opens() {
        let input = click_input(DeliveryPolicy::NotifyThenRun);
        assert_eq!(plan_click(&input), ClickPlan::Run, "首次点击 = 发起运行");

        let running = ClickInput {
            clicked_today: Some(None),
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(
            plan_click(&running),
            ClickPlan::FocusOnly,
            "首次运行还没回执：只聚焦，不得起第二次运行"
        );

        let done = ClickInput {
            clicked_today: Some(Some("s-today")),
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(
            plan_click(&done),
            ClickPlan::OpenSession("s-today".to_string()),
            "今日已跑过：只打开那次会话"
        );
    }

    #[test]
    fn yesterday_session_does_not_suppress_todays_run() {
        // 进程重启丢了 `clicked_today`：今日开始的会话才作「今天已跑过」的判据。
        let input = ClickInput {
            state_session_today: None,
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(
            plan_click(&input),
            ClickPlan::Run,
            "去重状态里的会话属于昨天 ⇒ 今天照常发起运行（跨日重新允许）"
        );

        let today = ClickInput {
            state_session_today: Some("s-today"),
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(
            plan_click(&today),
            ClickPlan::OpenSession("s-today".to_string()),
            "今日已跑过（进程重启后靠去重状态补判）：只打开，不重复运行"
        );
    }

    #[test]
    fn result_and_silent_notifications_land_on_their_own_actions() {
        // 结果通知的会话来自**点击上下文的快照**（change add-cron-notification-relaunch
        // §5.2）：tasks 段里的最新会话在这条路径上不参与判定。
        let result = ClickInput {
            session_snapshot: Some("s-run"),
            ..click_input(DeliveryPolicy::RunThenNotify)
        };
        assert_eq!(
            plan_click(&result),
            ClickPlan::OpenSession("s-run".to_string()),
            "结果通知点击：恢复该次运行的会话，不重新运行"
        );

        let missing = click_input(DeliveryPolicy::RunThenNotify);
        assert_eq!(
            plan_click(&missing),
            ClickPlan::Reject("session_missing"),
            "没有可恢复的会话 ⇒ 拒绝并给人话反馈"
        );

        let silent = click_input(DeliveryPolicy::SilentRun);
        assert_eq!(
            plan_click(&silent),
            ClickPlan::Reject("no_notification"),
            "silent-run 没有通知可点"
        );
    }

    #[test]
    fn deferred_click_keeps_only_the_latest_and_is_one_shot() {
        let mut deferred = DeferredClick::default();
        assert!(deferred.is_empty());
        let first = crate::cron::ClickContext {
            request_id: "req-1".to_string(),
            task: "task-a".to_string(),
            kind: NoticeKind::Trigger,
            session_id: None,
            landing: None,
            date: "2026-10-28".to_string(),
        };
        let second = crate::cron::ClickContext {
            request_id: "req-2".to_string(),
            ..first.clone()
        };
        assert!(deferred.defer(first, ClickSource::Relaunch).is_empty());
        let replaced = deferred.defer(second, ClickSource::Relaunch);
        assert_eq!(
            replaced
                .iter()
                .map(|(context, _)| context.request_id.as_str())
                .collect::<Vec<_>>(),
            vec!["req-1"],
            "同任务后到者覆盖先到者，被顶掉的那条交回调用方补 not_ready"
        );
        let taken = deferred.take_all();
        assert_eq!(taken.len(), 1);
        assert_eq!(
            taken[0].0.request_id, "req-2",
            "后到的点击覆盖先到的：用户点的永远是最后那条"
        );
        assert!(
            deferred.take_all().is_empty(),
            "重放是一次性的，不得重复执行"
        );
    }

    /// 保留是**整份上下文**（r1 合同）：重放要恢复被点那条通知的会话，只留任务 id 会让重放
    /// 退化成「按最新会话重算」。
    #[test]
    fn deferred_click_keeps_the_whole_context() {
        let mut deferred = DeferredClick::default();
        let context = crate::cron::ClickContext {
            request_id: "req-9".to_string(),
            task: "task-a".to_string(),
            kind: NoticeKind::Result,
            session_id: Some("sess-snapshot".to_string()),
            landing: None,
            date: "2026-10-28".to_string(),
        };
        deferred.defer(context.clone(), ClickSource::Relaunch);
        let taken = deferred.take_all();
        assert_eq!(taken[0].0, context, "整份上下文逐字段保留");
        assert_eq!(
            taken[0].1,
            ClickSource::Relaunch,
            "来源也一起保留（诊断用）"
        );
    }

    // -----------------------------------------------------------------------
    // 运行记录 / 指示钮 / 下一次触发（change add-cron-task-visibility-dec20）
    // -----------------------------------------------------------------------

    #[test]
    fn paused_tasks_do_not_fire() {
        let moment = now(SUNDAY, 21, 0);
        let mut check = input(21 * 60, &CronWeekday::ALL, &moment, None);
        check.paused = true;
        assert_eq!(decide(&check), Decision::NotDue, "暂停的任务不动作");
    }

    #[test]
    fn run_records_cap_at_ten_and_update_terminal_status() {
        let mut state = CronState::default();
        for i in 0..12 {
            state.record_run_start("t", RunSource::Scheduled, 1000 + i, false, None, None);
        }
        assert_eq!(state.runs("t").len(), RUNS_MAX);
        assert_eq!(state.runs("t")[0].started_at, 1002, "最旧两条被挤出");
        state.record_run_finish("t", true, Some("s-9".to_string()), None, None, None);
        let last = state.runs("t").last().unwrap();
        assert_eq!(last.status, RunStatus::Completed);
        assert_eq!(last.session_id.as_deref(), Some("s-9"));
        assert!(last.failure.is_none(), "成功记录不带失败归类");
        state.record_notified("t", 2000, None);
        assert_eq!(state.runs("t").last().unwrap().status, RunStatus::Notified);
    }

    #[test]
    fn failed_record_carries_closed_set_failure_and_retry_flag() {
        let mut state = CronState::default();
        state.record_run_start("a", RunSource::Manual, 1000, true, None, None);
        state.record_run_finish(
            "a",
            false,
            None,
            Some(classify_failure("harness_network_failed")),
            None,
            None,
        );
        let last = state.runs("a").last().unwrap();
        assert_eq!(last.status, RunStatus::Failed);
        assert!(last.retry, "「再试一次」发起的运行带标记");
        assert_eq!(
            last.failure,
            Some(RunFailure {
                step: FailureStep::Run,
                reason: FailureReason::Model,
            })
        );
    }

    #[test]
    fn failure_classification_is_a_closed_set() {
        assert_eq!(
            classify_failure("harness_busy"),
            RunFailure {
                step: FailureStep::Start,
                reason: FailureReason::Busy
            }
        );
        assert_eq!(
            classify_failure("vault_not_open"),
            RunFailure {
                step: FailureStep::Start,
                reason: FailureReason::Vault
            }
        );
        assert_eq!(
            classify_failure("llm_upstream"),
            RunFailure {
                step: FailureStep::Run,
                reason: FailureReason::Model
            }
        );
        assert_eq!(
            classify_failure("aborted"),
            RunFailure {
                step: FailureStep::Run,
                reason: FailureReason::Stopped
            }
        );
        assert_eq!(
            classify_failure("no_terminal"),
            RunFailure {
                step: FailureStep::Run,
                reason: FailureReason::Other
            }
        );
    }

    #[test]
    fn counts_count_todays_unresolved_failures_and_unhandled_reminders() {
        let mut state = CronState::default();
        let today_millis = Local::now().timestamp_millis();
        let yesterday = today_millis - 24 * 60 * 60 * 1000;
        let today = local_date_of(today_millis);
        // 昨天的失败不计入今天。
        state.record_run_start("old", RunSource::Scheduled, yesterday, false, None, None);
        state.record_run_finish(
            "old",
            false,
            None,
            Some(classify_failure("aborted")),
            None,
            None,
        );
        assert_eq!(counts(&state, &today), CronCounts::default());
        // 今天的失败：未解决 ⇒ 1。
        state.record_run_start("a", RunSource::Scheduled, today_millis, false, None, None);
        state.record_run_finish(
            "a",
            false,
            None,
            Some(classify_failure("aborted")),
            None,
            None,
        );
        assert_eq!(counts(&state, &today).failed, 1);
        // 「再试一次」成功后归零。
        state.record_run_start("a", RunSource::Manual, today_millis + 1, true, None, None);
        state.record_run_finish("a", true, None, None, None, None);
        assert_eq!(counts(&state, &today).failed, 0);
        // 今天的提醒：没有后续记录 ⇒ 1；点击发起运行后 ⇒ 0。
        state.record_notified("b", today_millis, None);
        assert_eq!(counts(&state, &today).pending, 1);
        state.record_run_start("b", RunSource::Click, today_millis + 1, false, None, None);
        assert_eq!(counts(&state, &today).pending, 0);
    }

    #[test]
    fn next_fire_is_none_when_paused_and_finds_the_next_day() {
        let sunday_2100 = now(SUNDAY, 21, 0);
        assert!(next_fire(&CronWeekday::ALL, 21 * 60, None, &sunday_2100, true).is_none());
        let sunday_0900 = now(SUNDAY, 9, 0);
        let today = next_fire(&CronWeekday::ALL, 21 * 60, None, &sunday_0900, false).unwrap();
        assert_eq!(today.date, "2026-10-18");
        assert_eq!(today.minutes, 21 * 60);
        let tomorrow = next_fire(&CronWeekday::ALL, 21 * 60, None, &sunday_2100, false).unwrap();
        assert_eq!(tomorrow.date, "2026-10-19");
        let wed = next_fire(&[CronWeekday::Wed], 21 * 60, None, &sunday_2100, false).unwrap();
        assert_eq!(wed.date, "2026-10-21");
    }

    // -----------------------------------------------------------------------
    // 应触发时刻模型（change add-cron-hourly-schedule-dec21）
    // -----------------------------------------------------------------------

    /// 每日任务退化为单时刻：网格每天只有 `at` 一个时刻。
    #[test]
    fn daily_task_degenerates_to_a_single_moment_per_day() {
        let all = CronWeekday::ALL;
        assert_eq!(
            latest_due_moment(21 * 60, None, &all, &now(SUNDAY, 20, 59), None),
            None,
            "未到点：没有可派发时刻"
        );
        for (hour, minute) in [(21, 0), (21, 1), (23, 59)] {
            assert_eq!(
                latest_due_moment(21 * 60, None, &all, &now(SUNDAY, hour, minute), None),
                Some(moment_of("2026-10-18", 21 * 60))
            );
        }
        assert_eq!(
            latest_due_moment(21 * 60, None, &all, &now((2026, 10, 19), 0, 1), None),
            None,
            "跨日不补：次日凌晨今天还没到点"
        );
    }

    /// `every_hours = 1`：逐整点（分钟分量与 `at` 对齐）。
    #[test]
    fn hourly_grid_fires_every_hour_at_the_phase_minute() {
        let all = CronWeekday::ALL;
        assert_eq!(
            latest_due_moment(9 * 60, Some(1), &all, &now(SUNDAY, 15, 10), None),
            Some(moment_of("2026-10-18", 15 * 60))
        );
        assert_eq!(
            latest_due_moment(9 * 60 + 30, Some(1), &all, &now(SUNDAY, 15, 10), None),
            Some(moment_of("2026-10-18", 14 * 60 + 30)),
            "at 的分钟分量是所有时刻的分钟对齐"
        );
        let next = next_fire(&all, 9 * 60, Some(1), &now(SUNDAY, 15, 10), false).unwrap();
        assert_eq!(next.date, "2026-10-18");
        assert_eq!(next.minutes, 16 * 60, "下一次触发是最近一个未过点的时刻");
    }

    /// 跨日连续的均匀网格：`at = 22:00`、`every_hours = 4` ⇒ 02:00、06:00、10:00、14:00、18:00、22:00；
    /// `at = 09:00`、`every_hours = 4` ⇒ 01:00、05:00、09:00、13:00、17:00、21:00。
    #[test]
    fn cross_day_grid_is_continuous() {
        let grid = |at_minutes: u16, every_hours: u16| -> Vec<u16> {
            (0..(24 * 60))
                .filter(|minutes| {
                    on_grid(
                        at_minutes,
                        step_minutes(Some(every_hours)),
                        "2026-10-18",
                        *minutes,
                    )
                })
                .collect()
        };
        assert_eq!(
            grid(22 * 60, 4),
            vec![2 * 60, 6 * 60, 10 * 60, 14 * 60, 18 * 60, 22 * 60]
        );
        assert_eq!(
            grid(9 * 60, 4),
            vec![60, 5 * 60, 9 * 60, 13 * 60, 17 * 60, 21 * 60]
        );
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(4),
                &CronWeekday::ALL,
                &now(SUNDAY, 1, 30),
                None
            ),
            Some(moment_of("2026-10-18", 60)),
            "凌晨取今天最晚一个已过点的时刻（网格不以当日为界）"
        );
    }

    /// `days` 过滤按应触发时刻所在本地日期的 weekday 判。
    #[test]
    fn days_filter_uses_the_moment_local_date() {
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(1),
                &[CronWeekday::Sun],
                &now(SUNDAY, 15, 10),
                None
            ),
            Some(moment_of("2026-10-18", 15 * 60))
        );
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(1),
                &[CronWeekday::Mon],
                &now(SUNDAY, 15, 10),
                None
            ),
            None
        );
    }

    /// `latest_due_moment`：未到点 / 已过点 / 高水位覆盖 / 跨日取最晚一个。
    #[test]
    fn latest_due_moment_respects_now_and_high_water() {
        let all = CronWeekday::ALL;
        assert_eq!(
            latest_due_moment(9 * 60, Some(4), &all, &now(SUNDAY, 0, 30), None),
            None,
            "未到点：今天还没有任何网格时刻过点（01:00 起）"
        );
        assert_eq!(
            latest_due_moment(9 * 60, Some(4), &all, &now(SUNDAY, 9, 0), None),
            Some(moment_of("2026-10-18", 9 * 60)),
            "恰在时刻上算到点"
        );
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(4),
                &all,
                &now(SUNDAY, 13, 5),
                Some("2026-10-18 09:00")
            ),
            Some(moment_of("2026-10-18", 13 * 60))
        );
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(4),
                &all,
                &now(SUNDAY, 9, 5),
                Some("2026-10-18 09:00")
            ),
            None,
            "早于等于高水位的时刻不再派发"
        );
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(4),
                &all,
                &now(SUNDAY, 9, 5),
                Some("2026-10-17 21:00")
            ),
            Some(moment_of("2026-10-18", 9 * 60)),
            "高水位在昨天：今天已过点的时刻照常"
        );
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(4),
                &all,
                &now(SUNDAY, 9, 5),
                Some("2026-10-18")
            ),
            Some(moment_of("2026-10-18", 9 * 60)),
            "形态不对的 last_fired 按「没有去重状态」处理"
        );
    }

    /// 时刻键的写法与解析（`last_fired` 的串形态）。
    #[test]
    fn moment_key_round_trips() {
        assert_eq!(moment_key("2026-10-18", 9 * 60 + 5), "2026-10-18 09:05");
        assert_eq!(
            parse_moment("2026-10-18 09:05"),
            Some(moment_of("2026-10-18", 9 * 60 + 5))
        );
        for bad in [
            "2026-10-18",
            "2026-10-18 25:00",
            "2026-13-18 09:00",
            "",
            "2026-10-18 09:05:00",
        ] {
            assert_eq!(parse_moment(bad), None, "{bad:?} 形态不对");
        }
    }

    /// `every_hours` 形态：只接受 1..=23 的整数（tasks 1.4）。
    ///
    /// 反向必红：`24` 判红、`23` 判绿——把上界放宽到 24 时本用例必 FAIL。
    #[test]
    fn every_hours_accepts_1_to_23_and_rejects_everything_else() {
        for hours in 1..=23u64 {
            assert_eq!(
                parse_every_hours(&serde_json::json!(hours)),
                Ok(hours as u16),
                "{hours} 应合法"
            );
        }
        for bad in [
            serde_json::json!(0),
            serde_json::json!(-1),
            serde_json::json!(2.5),
            serde_json::json!(24),
            serde_json::json!("2"),
            serde_json::json!(true),
            serde_json::json!(null),
        ] {
            assert!(parse_every_hours(&bad).is_err(), "{bad} 应非法");
        }
    }

    /// 装载期与 `cron_task_create` 两侧同一套校验与同一句原因文案：非法即丢项 / 拒绝写入。
    #[test]
    fn load_and_tool_reject_the_same_every_hours_shape() {
        let item = |every: serde_json::Value| {
            serde_json::json!({
                "id": "a",
                "name": "任务",
                "vault": "/abs/v",
                "at": "09:00",
                "every_hours": every,
                "prompt": "p"
            })
        };
        let label = |id: &str| format!("cron.tasks 的 \"{id}\"");
        for hours in [1u16, 23] {
            let validated = crate::config::validate_cron_task(
                &item(serde_json::json!(hours)),
                "x",
                &label,
                &[],
                &[],
            );
            assert!(validated.is_ok(), "{hours} 应通过");
            assert_eq!(validated.unwrap().task.every_hours, Some(hours));
        }
        let load =
            crate::config::validate_cron_task(&item(serde_json::json!(24)), "x", &label, &[], &[])
                .unwrap_err();
        assert_eq!(load.issue.field, "every_hours");

        let dir = TempDir::new();
        let path = dir.path().join("config.json");
        let before = "{\"cron\":{\"tasks\":[]}}";
        std::fs::write(&path, before).unwrap();
        let draft = CronTaskDraft::from_args(&item(serde_json::json!(24)), "/abs/v");
        let error = create_task_at(&path, &draft).unwrap_err();
        assert_eq!(error.code, "cron_task_invalid");
        assert_eq!(error.field.as_deref(), Some("every_hours"));
        assert_eq!(
            error.reason,
            Some(load.issue.reason),
            "两条通道的原因文案逐字相同"
        );
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            before,
            "非法参数不落盘"
        );
    }

    /// 小时级注册种子：15:30 注册 `at = 09:00`、`every_hours = 1` ⇒ 种子 15:00（最晚一个 ≤ 现在的
    /// 应触发时刻），已过时刻不补发，16:00 起正常判定（tasks 2.3）。
    #[test]
    fn plan_reload_seeds_hourly_task_with_the_latest_due_moment() {
        let mut hourly = scheduled("h", "09:00", CronWeekday::ALL.to_vec());
        hourly.task.every_hours = Some(1);
        let moment = now((2026, 10, 18), 15, 30);
        let mut state = CronState::default();
        let plan = plan_reload(&[], vec![hourly], 50, &moment, &mut state);
        assert_eq!(plan.seeded, vec!["h".to_string()]);
        assert_eq!(state.last_fired("h"), Some("2026-10-18 15:00"));
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(1),
                &CronWeekday::ALL,
                &now((2026, 10, 18), 15, 45),
                state.last_fired("h")
            ),
            None,
            "已过时刻不补发"
        );
        assert_eq!(
            latest_due_moment(
                9 * 60,
                Some(1),
                &CronWeekday::ALL,
                &now((2026, 10, 18), 16, 5),
                state.last_fired("h")
            ),
            Some(moment_of("2026-10-18", 16 * 60)),
            "16:00 起按正常判定派发"
        );
    }

    /// 只补最晚一个：错过 6 个时刻只补第 6 个（更早的不回补），跨日只补今天最晚一个（tasks 3.1）。
    #[test]
    fn decide_fires_only_the_latest_due_moment_and_counts_missed() {
        let all = CronWeekday::ALL;
        let at = 9 * 60;
        let now_1510 = now(SUNDAY, 15, 10);
        let fired = moment_of("2026-10-18", 15 * 60);
        assert_eq!(
            decide(&hourly_input(
                at,
                1,
                &all,
                &now_1510,
                Some("2026-10-18 08:00")
            )),
            Decision::Fire(fired.clone()),
            "只补最晚一个已过点的时刻"
        );
        assert_eq!(
            missed_before(
                at,
                Some(1),
                &all,
                &now_1510,
                Some("2026-10-18 08:00"),
                &fired
            ),
            6,
            "09:00–14:00 六个时刻被跳过"
        );
        assert_eq!(
            decide(&hourly_input(
                at,
                1,
                &all,
                &now_1510,
                Some("2026-10-18 15:00")
            )),
            Decision::NotDue,
            "补发后该时刻不再触发，更早的也不回补"
        );
        // 跨日：昨天全天未运行，今日 10:00 启动 ⇒ 只补今天 10:00；昨天的时刻不补、不计入 missed。
        let now_1000 = now(SUNDAY, 10, 0);
        let today_fired = moment_of("2026-10-18", 10 * 60);
        assert_eq!(
            decide(&hourly_input(
                at,
                1,
                &all,
                &now_1000,
                Some("2026-10-17 23:00")
            )),
            Decision::Fire(today_fired.clone())
        );
        assert_eq!(
            missed_before(
                at,
                Some(1),
                &all,
                &now_1000,
                Some("2026-10-17 23:00"),
                &today_fired
            ),
            10,
            "只数今天被跳过的时刻（00:00–09:00）"
        );
    }

    /// 同一应触发时刻内不自动重试；下一个应触发时刻是新的派发（tasks 3.2）。
    #[test]
    fn a_failed_moment_does_not_block_the_next_moment() {
        let all = CronWeekday::ALL;
        let at = 9 * 60;
        assert_eq!(
            decide(&hourly_input(
                at,
                1,
                &all,
                &now(SUNDAY, 15, 30),
                Some("2026-10-18 15:00")
            )),
            Decision::NotDue,
            "15:00 时刻内不重试"
        );
        assert_eq!(
            decide(&hourly_input(
                at,
                1,
                &all,
                &now(SUNDAY, 16, 5),
                Some("2026-10-18 15:00")
            )),
            Decision::Fire(moment_of("2026-10-18", 16 * 60)),
            "16:00 时刻照常作为一次新的派发"
        );
    }

    /// 运行记录的 `usage`：终态写入；`notified` 记录与未到模型调用即失败的运行缺省（tasks 4.3）。
    ///
    /// 反向必红：把 `usage` 挪到 `notified` 记录上时本用例必 FAIL（落盘形态断言）。
    #[test]
    fn usage_is_written_at_terminal_and_never_on_notified_records() {
        let mut state = CronState::default();
        state.record_run_start("t", RunSource::Scheduled, 1000, false, None, None);
        state.record_run_finish(
            "t",
            true,
            Some("s-1".to_string()),
            None,
            None,
            Some(RunUsage {
                input_tokens: 100,
                output_tokens: 40,
            }),
        );
        assert_eq!(
            state.last_run("t").unwrap().usage,
            Some(RunUsage {
                input_tokens: 100,
                output_tokens: 40
            })
        );
        state.record_notified("t", 2000, None);
        let notified = state.last_run("t").unwrap();
        assert_eq!(notified.status, RunStatus::Notified);
        assert!(notified.usage.is_none(), "notified 记录不带 usage");
        let value: serde_json::Value =
            serde_json::from_str(&serde_json::to_string(&state).unwrap()).unwrap();
        let runs = value["runs"]["t"].as_array().unwrap();
        assert!(runs[0].get("usage").is_some(), "终态记录落盘带 usage");
        assert!(runs[1].get("usage").is_none(), "notified 记录不落 usage 键");

        let mut failed = CronState::default();
        failed.record_run_start("t", RunSource::Scheduled, 1000, false, None, None);
        failed.record_run_finish(
            "t",
            false,
            None,
            Some(classify_failure("harness_busy")),
            None,
            None,
        );
        assert!(
            failed.last_run("t").unwrap().usage.is_none(),
            "未到模型调用即失败的运行缺省"
        );
    }

    /// `missed` 只在来源为 `scheduled` 且大于 0 时落盘。
    #[test]
    fn missed_is_persisted_only_for_scheduled_and_positive() {
        let mut state = CronState::default();
        state.record_run_start("a", RunSource::Scheduled, 1000, false, Some(6), None);
        assert_eq!(state.last_run("a").unwrap().missed, Some(6));
        state.record_run_start("a", RunSource::Scheduled, 1001, false, Some(0), None);
        assert_eq!(state.last_run("a").unwrap().missed, None, "0 不落盘");
        state.record_run_start("a", RunSource::Scheduled, 1002, false, None, None);
        assert_eq!(state.last_run("a").unwrap().missed, None);
        state.record_run_start("a", RunSource::Manual, 1003, false, Some(6), None);
        assert_eq!(
            state.last_run("a").unwrap().missed,
            None,
            "手动运行不带 missed"
        );
        state.record_run_start("a", RunSource::Click, 1004, false, Some(6), None);
        assert_eq!(
            state.last_run("a").unwrap().missed,
            None,
            "点击运行不带 missed"
        );
        state.record_notified("a", 1005, Some(3));
        assert_eq!(state.last_run("a").unwrap().missed, Some(3));
    }

    /// 今日 token 用量由当日记录求和派生；昨天的记录不计入；没有带用量的记录时为空。
    #[test]
    fn today_tokens_sums_todays_records_and_is_none_without_usage() {
        let mut state = CronState::default();
        let today_millis = Local::now().timestamp_millis();
        let yesterday = today_millis - 24 * 60 * 60 * 1000;
        let today = local_date_of(today_millis);
        for (index, total) in [100u64, 200, 300].into_iter().enumerate() {
            state.record_run_start(
                "t",
                RunSource::Scheduled,
                today_millis + index as i64,
                false,
                None,
                None,
            );
            state.record_run_finish(
                "t",
                true,
                None,
                None,
                None,
                Some(RunUsage {
                    input_tokens: total - 40,
                    output_tokens: 40,
                }),
            );
        }
        assert_eq!(state.today_tokens("t", &today), Some(600));
        state.record_run_start("t", RunSource::Scheduled, yesterday, false, None, None);
        state.record_run_finish(
            "t",
            true,
            None,
            None,
            None,
            Some(RunUsage {
                input_tokens: 1000,
                output_tokens: 0,
            }),
        );
        assert_eq!(
            state.today_tokens("t", &today),
            Some(600),
            "昨天的记录不计入"
        );
        assert_eq!(
            state.today_tokens("other", &today),
            None,
            "没有带用量的记录时为空"
        );
    }

    /// 损坏文件读作空记录（不报错、不阻断）。
    #[test]
    fn corrupt_state_reads_as_empty_runs() {
        let dir = TempDir::new();
        let path = state_path(dir.path());
        std::fs::write(&path, "{not json").unwrap();
        let (state, warnings) = load_state(&path);
        assert!(state.runs("t").is_empty());
        assert_eq!(state.today_tokens("t", "2026-10-18"), None);
        assert_eq!(warnings.len(), 1);
    }

    /// 运行用量累加器按运行新建：`dedicated` 会话跨次累计的读数不重复计数（每次运行只记自己那段）。
    #[test]
    fn per_run_usage_accumulator_does_not_double_count_dedicated_sessions() {
        let mut first = RunUsage::default();
        first.add(100, 40);
        first.add(50, 10);
        assert_eq!(first.total(), 200);
        let mut second = RunUsage::default();
        second.add(20, 5);
        assert_eq!(second.total(), 25, "第二次运行不带第一次的 200");
    }
}

#[cfg(test)]
mod pending_notice_tests {
    use super::*;

    #[test]
    fn not_ready_notice_is_held_not_emitted() {
        let mut held = PendingNotices::default();
        assert_eq!(held.route(false, "cron_click_task_deleted"), None);
        assert!(!held.is_empty());
    }

    #[test]
    fn held_notice_replays_exactly_once_after_ready() {
        let mut held = PendingNotices::default();
        held.route(false, "cron_click_notice_stale");
        assert_eq!(held.take_all(), vec!["cron_click_notice_stale"]);
        assert!(held.take_all().is_empty(), "补发后不再保留");
    }

    #[test]
    fn ready_notice_emits_directly_and_holds_nothing() {
        let mut held = PendingNotices::default();
        assert_eq!(
            held.route(true, "cron_click_task_deleted"),
            Some("cron_click_task_deleted")
        );
        assert!(held.is_empty());
    }

    #[test]
    fn held_notices_are_bounded_and_deduped() {
        let mut held = PendingNotices::default();
        held.route(false, "a");
        held.route(false, "a");
        assert_eq!(held.take_all(), vec!["a"], "同 code 只留一条");
        for code in ["a", "b", "c", "d", "e"] {
            held.route(false, code);
        }
        assert_eq!(held.take_all(), vec!["b", "c", "d", "e"], "超上限丢最旧");
    }
}

#[cfg(test)]
mod click_tests {
    use super::*;

    fn task_ids(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|id| id.to_string()).collect()
    }

    fn click_input(delivery: DeliveryPolicy) -> ClickInput<'static> {
        ClickInput {
            delivery,
            kind: match delivery {
                DeliveryPolicy::RunThenNotify => NoticeKind::Result,
                _ => NoticeKind::Trigger,
            },
            session_snapshot: None,
            inflight: false,
            bridge_ready: true,
            clicked_today: None,
            state_session_today: None,
        }
    }

    fn notice(task: &str, kind: NoticeKind, date: &str, session: Option<&str>) -> NoticeRecord {
        NoticeRecord {
            task: task.to_string(),
            kind,
            date: date.to_string(),
            session_id: session.map(str::to_string),
            landing: None,
        }
    }

    fn context(
        request_id: &str,
        task: &str,
        kind: NoticeKind,
        session: Option<&str>,
    ) -> ClickContext {
        ClickContext::from_delivery(request_id, task, kind, session, None, "2026-10-28")
    }

    // ---- 台账 ----

    /// 台账条目写入即快照；旧文件（无 `notices` 段）读进来是空台账，不做迁移。
    #[test]
    fn notice_ledger_reads_old_state_as_empty_and_round_trips() {
        let old = r#"{"version":2,"tasks":{"a":{"last_fired":"2026-10-27 21:00"}}}"#;
        let state: CronState = serde_json::from_str(old).expect("无 notices 段的存档仍可读");
        assert!(state.notices.is_empty(), "旧文件不迁移，读成空台账");
        assert_eq!(state.last_fired("a"), Some("2026-10-27 21:00"));

        let mut state = state;
        state.record_notice(
            "req-1",
            notice("a", NoticeKind::Result, "2026-10-28", Some("s1-x")),
            "2026-10-28",
        );
        let text = serde_json::to_string(&state).expect("可序列化");
        let parsed: CronState = serde_json::from_str(&text).expect("往返可读");
        assert_eq!(parsed, state);
        assert_eq!(
            parsed.notice("req-1").map(|record| record.kind),
            Some(NoticeKind::Result)
        );
    }

    /// 有界裁剪：先按保留窗口，再按条数上限；`tasks` 段逐字不变。
    #[test]
    fn notice_ledger_prunes_without_touching_tasks() {
        let mut state = CronState::default();
        state.mark_fired("a", "2026-10-28 21:00");
        state.set_session("a", Some("s9-x"));
        state.record_notice(
            "old",
            notice("a", NoticeKind::Trigger, "2026-10-20", None),
            "2026-10-20",
        );
        state.record_notice(
            "keep",
            notice("a", NoticeKind::Trigger, "2026-10-22", None),
            "2026-10-28",
        );
        assert!(state.notice("old").is_none(), "早于今天 − 7 天的条目被裁掉");
        assert!(state.notice("keep").is_some());
        assert_eq!(state.last_fired("a"), Some("2026-10-28 21:00"));
        assert_eq!(state.session_id("a"), Some("s9-x"));

        // 条数上限：塞满后最旧的先走。
        let mut state = CronState::default();
        for index in 0..(NOTICE_LEDGER_MAX + 5) {
            state.record_notice(
                &format!("req-{index:02}"),
                notice("a", NoticeKind::Trigger, "2026-10-28", None),
                "2026-10-28",
            );
        }
        assert_eq!(state.notices.len(), NOTICE_LEDGER_MAX);
        assert!(state.notice("req-00").is_none());
        assert!(state
            .notice(&format!("req-{:02}", NOTICE_LEDGER_MAX + 4))
            .is_some());
    }

    /// 同一任务的多条条目各自独立：后写的不改写既有条目的快照会话。
    #[test]
    fn ledger_entries_are_snapshots() {
        let mut state = CronState::default();
        state.record_notice(
            "req-a",
            notice("a", NoticeKind::Result, "2026-10-28", Some("sess-a")),
            "2026-10-28",
        );
        state.record_notice(
            "req-b",
            notice("a", NoticeKind::Result, "2026-10-28", Some("sess-b")),
            "2026-10-28",
        );
        assert_eq!(
            state
                .notice("req-a")
                .and_then(|record| record.session_id.as_deref()),
            Some("sess-a")
        );
        assert_eq!(
            state
                .notice("req-b")
                .and_then(|record| record.session_id.as_deref()),
            Some("sess-b")
        );
    }

    // ---- 通知 id 的同源性（r1 P2-4） ----

    /// 非 macOS 的 request id 必须就是系统里的通知 id（平台 id 的十进制形态），且两者由**同一次**
    /// 时钟读数派生。分两次取时钟的实现（一个字符串 id + 另一个 u32）在这里必红。
    #[test]
    fn platform_request_id_is_the_platform_id() {
        let millis = 1_790_000_000_123_u128;
        // 十进制形态：小数值原样，大数值按平台 id 的低位截断——判据是「与平台 id 同一个值」，
        // 不是某个写死的字面量。
        assert_eq!(platform_request_id(12_345), "12345");
        assert_eq!(
            platform_request_id(millis),
            platform_notification_id(millis).to_string(),
            "返回值必须与系统里的请求标识逐字相同"
        );
        assert_eq!(
            platform_request_id(millis).parse::<u32>(),
            Ok(platform_notification_id(millis)),
            "返回的 id 反过来解析出来仍是系统里那个 id"
        );
        assert_ne!(
            platform_notification_id(millis),
            platform_notification_id(millis + 1),
            "不同次投递要拿到不同 id（否则系统会按 id 替换掉上一条）"
        );
        // macOS 的 request id 形状仍带任务 / 种类 / 毫秒，供诊断阅读；它不被解析。
        assert_eq!(
            notification_request_id("task-a", NoticeKind::Trigger, millis),
            "lumir-cron-task-a-trigger-1790000000123"
        );
        assert_eq!(
            notification_request_id("acc-cron-click-run", NoticeKind::Result, millis),
            "lumir-cron-acc-cron-click-run-result-1790000000123",
            "任务 id 含 `-` 时形状仍只是线索"
        );
    }

    // ---- 动作归一化 ----

    /// 系统默认动作标识必须归一为 `Tap`：把原始字符串直接交给 `Tap` 判据的实现（只认内部字面量
    /// 的实现）在这条上必红——本 change 要修的正文点击就走在它上面。
    #[test]
    fn system_default_action_normalizes_to_tap() {
        assert_eq!(
            normalize_action(UN_DEFAULT_ACTION_IDENTIFIER),
            NoticeAction::Tap
        );
        assert_eq!(
            normalize_action(UN_DISMISS_ACTION_IDENTIFIER),
            NoticeAction::Dismiss
        );
        assert_eq!(
            normalize_action("com.lumir.custom"),
            NoticeAction::Custom("com.lumir.custom".to_string())
        );
        // 原始系统标识不能直接当内部动作：它既不是 `"tap"`，也不该被当成 Tap 之外的处置路径。
        assert_ne!(UN_DEFAULT_ACTION_IDENTIFIER, "tap");
    }

    // ---- 接收判据真值表 ----

    #[test]
    fn accept_click_in_process_channel_ignores_the_ledger() {
        let state = CronState::default(); // 台账为空 / 写失败的同形
        let in_process = context("req-1", "task-a", NoticeKind::Result, Some("sess-a"));
        let live = task_ids(&["task-a"]);
        let (accepted, source) = accept_click(&AcceptInput {
            request_id: "req-1",
            in_process: Some(&in_process),
            state: &state,
            live_tasks: &live,
            today: "2026-10-28",
        })
        .expect("进程内命中即接受：台账为空不构成拒绝理由");
        assert_eq!(source, ClickSource::InProcess);
        assert_eq!(accepted.session_id.as_deref(), Some("sess-a"));
    }

    #[test]
    fn accept_click_relaunch_channel_uses_the_ledger() {
        let mut state = CronState::default();
        state.record_notice(
            "req-2",
            notice("task-a", NoticeKind::Trigger, "2026-10-28", None),
            "2026-10-28",
        );
        let live = task_ids(&["task-a"]);
        let (accepted, source) = accept_click(&AcceptInput {
            request_id: "req-2",
            in_process: None,
            state: &state,
            live_tasks: &live,
            today: "2026-10-28",
        })
        .expect("台账命中即接受");
        assert_eq!(source, ClickSource::Relaunch);
        assert_eq!(accepted.kind, NoticeKind::Trigger);
        assert_eq!(accepted.session_id, None);

        // 台账外 request id：拒绝，且不上屏提示。
        let rejected = accept_click(&AcceptInput {
            request_id: "req-2",
            in_process: None,
            state: &CronState::default(),
            live_tasks: &live,
            today: "2026-10-28",
        })
        .expect_err("台账里没有该 request id");
        assert_eq!(rejected, ClickRejection::NoticeUnknown);
        assert_eq!(rejected.notice_code(), None);
    }

    #[test]
    fn accept_click_rejects_deleted_task_and_stale_notice() {
        let mut state = CronState::default();
        state.record_notice(
            "req-3",
            notice("task-a", NoticeKind::Trigger, "2026-10-28", None),
            "2026-10-28",
        );
        let live = task_ids(&["task-b"]);
        assert_eq!(
            accept_click(&AcceptInput {
                request_id: "req-3",
                in_process: None,
                state: &state,
                live_tasks: &live,
                today: "2026-10-28",
            })
            .expect_err("任务已被删除"),
            ClickRejection::TaskUnknown
        );

        // 任务在、日期不是今天：跨天点击拒绝（两条通道同一判据）。
        let in_process = context("req-4", "task-b", NoticeKind::Trigger, None);
        let live = task_ids(&["task-b"]);
        assert_eq!(
            accept_click(&AcceptInput {
                request_id: "req-4",
                in_process: Some(&in_process),
                state: &state,
                live_tasks: &live,
                today: "2026-10-29",
            })
            .expect_err("派发日期不是今天"),
            ClickRejection::NoticeStale
        );

        // 三条拒绝码各有各的用户提示，不合并。
        assert_eq!(
            ClickRejection::TaskUnknown.notice_code(),
            Some("cron_click_task_deleted")
        );
        assert_eq!(
            ClickRejection::NoticeStale.notice_code(),
            Some("cron_click_notice_stale")
        );
        assert_eq!(ClickRejection::NoticeUnknown.as_str(), "notice_unknown");
    }

    /// 任务 id 允许含 `-`：识别全靠台账 / 上下文，不解析 request id 的字符串形状。
    #[test]
    fn accept_click_does_not_parse_the_request_id() {
        let mut state = CronState::default();
        let request_id = "lumir-cron-acc-cron-click-run-trigger-1700000000000";
        state.record_notice(
            request_id,
            notice(
                "acc-cron-click-run",
                NoticeKind::Trigger,
                "2026-10-28",
                None,
            ),
            "2026-10-28",
        );
        let live = task_ids(&["acc-cron-click-run"]);
        let (accepted, _) = accept_click(&AcceptInput {
            request_id,
            in_process: None,
            state: &state,
            live_tasks: &live,
            today: "2026-10-28",
        })
        .expect("含 `-` 的任务 id 照样识别");
        assert_eq!(accepted.task, "acc-cron-click-run");
    }

    // ---- 上下文与处置计划 ----

    #[test]
    fn click_context_round_trips_through_the_ledger_shape() {
        let ctx = ClickContext::from_delivery(
            "req-5",
            "task-a",
            NoticeKind::Failure,
            Some("sess-5"),
            None,
            "2026-10-28",
        );
        let from_ledger = ClickContext::from_notice("req-5", &ctx.notice());
        assert_eq!(from_ledger, ctx, "两条通道交出同一形状");
    }

    /// **区分度用例**（design §5.2 可达性说明）：处置层必须用上下文快照，而不是任务的最新会话。
    #[test]
    fn click_plan_opens_the_snapshot_session_not_the_latest_one() {
        // **区分度用例**（design §5.2）：结果 / 失败通知的会话只来自点击上下文的快照。
        // 判据是「给处置层的输入里根本没有『任务最新会话』这个位置」——`ClickInput` 没有
        // 那个字段，`state_session_today` 只服务到点通知的重启后判据。把实现改成读最新会话，
        // 这条用例就没有任何输入能让它返回 `sess-latest`，因此必然判红。
        let snapshot = ClickInput {
            kind: NoticeKind::Result,
            session_snapshot: Some("sess-snapshot"),
            ..click_input(DeliveryPolicy::RunThenNotify)
        };
        assert_eq!(
            plan_click(&snapshot),
            ClickPlan::OpenSession("sess-snapshot".to_string())
        );

        // 同一任务两条条目各持不同快照：点哪条开哪条。
        for (request_id, expected) in [("req-6", "sess-first"), ("req-7", "sess-second")] {
            let _ = request_id;
            let entry = ClickInput {
                kind: NoticeKind::Failure,
                session_snapshot: Some(expected),
                ..click_input(DeliveryPolicy::RunThenNotify)
            };
            assert_eq!(
                plan_click(&entry),
                ClickPlan::OpenSession(expected.to_string()),
                "每次恢复的都是被点那条条目快照里的会话"
            );
        }

        // 到点通知没有快照会话：这条路径上 `session_snapshot` 不参与判定（由「今天跑没跑」判）。
        let trigger = ClickInput {
            kind: NoticeKind::Trigger,
            session_snapshot: None,
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(plan_click(&trigger), ClickPlan::Run);
    }

    #[test]
    fn click_plan_covers_trigger_idempotency() {
        // 到点通知按「今天跑没跑」判：`clicked_today` 的两种形态（有 / 无会话）+ 在途 + 昨日记录。
        let running = ClickInput {
            clicked_today: Some(None),
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(
            plan_click(&running),
            ClickPlan::FocusOnly,
            "回执未到：只聚焦"
        );

        let done = ClickInput {
            clicked_today: Some(Some("sess-today")),
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(
            plan_click(&done),
            ClickPlan::OpenSession("sess-today".to_string()),
            "当日已跑过：只打开那条会话，不重跑"
        );

        let inflight = ClickInput {
            inflight: true,
            ..click_input(DeliveryPolicy::NotifyThenRun)
        };
        assert_eq!(
            plan_click(&inflight),
            ClickPlan::FocusOnly,
            "进程重启丢了去重记录但有在途运行：并发点击的后到者只聚焦"
        );

        assert_eq!(
            plan_click(&click_input(DeliveryPolicy::NotifyThenRun)),
            ClickPlan::Run,
            "全新点击：发起运行"
        );

        // 结果 / 失败通知没有快照会话 ⇒ 拒绝（不是「读最新会话」再试一次）。
        let missing = ClickInput {
            kind: NoticeKind::Failure,
            session_snapshot: None,
            ..click_input(DeliveryPolicy::RunThenNotify)
        };
        assert_eq!(plan_click(&missing), ClickPlan::Reject("session_missing"));

        // silent-run 没有通知可点。
        assert_eq!(
            plan_click(&click_input(DeliveryPolicy::SilentRun)),
            ClickPlan::Reject("no_notification")
        );
    }
}

#[cfg(test)]
mod script_ledger_tests {
    use super::*;

    fn caps() -> ScriptCapabilities {
        ScriptCapabilities {
            script_sha256: "ab".repeat(32),
            write_dirs: vec!["out".into(), "/abs".into(), "a/../b".into()],
            net: ScriptNet::Offline,
        }
    }

    fn outcome(exit: Option<i32>, failure: Option<FailureReason>) -> ScriptOutcome {
        ScriptOutcome {
            exit_code: exit,
            duration_ms: Some(5),
            failure,
            denied_path: None,
        }
    }

    #[test]
    fn every_reason_maps_to_two_level_terminal_failed() {
        use FailureReason::*;
        let run = [ExitNonzero, Timeout, WriteOutOfScope];
        let start = [
            SandboxUnavailable,
            PolicyInvalid,
            ScriptMissing,
            ScriptUnreadable,
            FingerprintMismatch,
            ApprovalRequiredForScript,
            Forbidden,
            SandboxLevelUnsupported,
            Vault,
        ];
        for reason in run {
            let mut s = CronState::default();
            s.record_script_start(
                ScriptAttempt {
                    task: "t",
                    source: RunSource::Scheduled,
                    started_at: 1,
                    retry: false,
                    missed: None,
                    vault: None,
                },
                caps(),
            );
            s.record_script_finish("t", outcome(Some(1), Some(reason)));
            let r = s.last_run("t").unwrap();
            assert_eq!(r.status, RunStatus::Failed);
            assert_eq!(
                r.failure,
                Some(RunFailure {
                    step: FailureStep::Run,
                    reason
                })
            );
            assert!(script_reaches_terminal(Some(reason)));
            assert!(s.last_fired("t").is_none());
        }
        for reason in start {
            let mut s = CronState::default();
            s.record_script_not_started(
                ScriptAttempt {
                    task: "t",
                    source: RunSource::Scheduled,
                    started_at: 1,
                    retry: true,
                    missed: Some(2),
                    vault: None,
                },
                reason,
                None,
            );
            let r = s.last_run("t").unwrap();
            assert_eq!(r.status, RunStatus::Failed);
            assert_eq!(
                r.failure,
                Some(RunFailure {
                    step: FailureStep::Start,
                    reason
                })
            );
            assert!(r.retry);
            assert_eq!(r.missed, Some(2));
            assert!(r.script.is_some(), "UI 靠 script 区分脚本任务");
            assert!(!script_reaches_terminal(Some(reason)));
            assert!(s.tasks.is_empty(), "未发起不写 last_fired");
        }
        assert!(script_reaches_terminal(None));
    }

    #[test]
    fn success_and_nonzero_exit_and_old_records() {
        let mut s = CronState::default();
        s.record_script_start(
            ScriptAttempt {
                task: "t",
                source: RunSource::Manual,
                started_at: 1,
                retry: false,
                missed: None,
                vault: None,
            },
            caps(),
        );
        s.record_script_finish("t", outcome(Some(0), None));
        assert_eq!(s.last_run("t").unwrap().status, RunStatus::Completed);
        s.record_script_start(
            ScriptAttempt {
                task: "t",
                source: RunSource::Manual,
                started_at: 2,
                retry: false,
                missed: None,
                vault: None,
            },
            caps(),
        );
        s.record_script_finish("t", outcome(Some(3), None));
        let r = s.last_run("t").unwrap();
        assert_eq!(r.failure.unwrap().reason, FailureReason::ExitNonzero);
        assert!(s.tasks.is_empty(), "手动不读写 last_fired");
        // 旧记录缺 script 键仍可读
        let old: RunRecord =
            serde_json::from_str(r#"{"started_at":1,"source":"scheduled","status":"completed"}"#)
                .unwrap();
        assert!(old.script.is_none());
        assert!(run_json(&old).get("script").is_none());
    }

    #[test]
    fn record_has_no_absolute_paths_or_output() {
        let mut s = CronState::default();
        s.record_script_start(
            ScriptAttempt {
                task: "t",
                source: RunSource::Scheduled,
                started_at: 1,
                retry: false,
                missed: Some(3),
                vault: None,
            },
            caps(),
        );
        let mut o = outcome(Some(1), Some(FailureReason::WriteOutOfScope));
        o.denied_path = Some("/Users/x/secret.txt".into());
        s.record_script_finish("t", o);
        let r = s.last_run("t").unwrap();
        let info = r.script.as_ref().unwrap();
        assert_eq!(info.write_dirs, vec!["out".to_string()]);
        assert_eq!(info.denied_path.as_deref(), Some(OUTSIDE_VAULT));
        assert_eq!(r.missed, Some(3));
        let json = run_json(r).to_string();
        assert!(!json.contains("/Users") && !json.contains("/abs") && !json.contains("stdout"));
        assert_eq!(sanitize_denied_path("notes/a.md"), "notes/a.md");
        assert_eq!(sanitize_denied_path("../x"), OUTSIDE_VAULT);
        let back: CronState = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert_eq!(back, s);
    }
}
