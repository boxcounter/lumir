// 定时任务面板 v2「今日动态」的**纯视图模型层**（change add-cron-task-visibility-dec20，
// Alex 2026-12-21 确认方向 A）。
//
// 分层（tests/unit 纪律：本层纯逻辑不造 DOM 替身）：
//   - 本模块：后端 `cron_list` 的读数 → 面板结构（指示钮三态、标题汇总、「等你处理」色块、
//     「今天」时间线、「接下来」行、「近 7 天」按天汇总、「全部任务」行、失败详情、保留上限
//     提示）。全部是纯函数，单测在这一层断言。
//   - src/cron-panel.ts：DOM 适配（浮层装配、行内菜单、焦点与 Escape 纪律）。
//
// 数据只有两个真源（后端 `cron_list` 合并后的读数）：配置与 `cron-state.json`。前端不另存
// 任务表或运行记录，也不在这里重算调度——「接下来」用后端给的 `next_fire`。

import { t } from "./copy";
import type { CopyKey } from "./copy";
import type { LandingTarget } from "./cron-landing";
import { hourlyScheduleText } from "./cron-schedule";

export type { LandingTarget };

/** 一条运行记录（后端 `cron_list` 的形状；字段与 `cron-state.json` 的 `runs` 段同源）。 */
export interface CronRun {
  started_at: number;
  source: string;
  status: string;
  session_id: string | null;
  /** 该次运行由「再试一次」发起。 */
  retry: boolean;
  /** 失败归类（闭集合码）；成功 / 未终态记录为 null。 */
  failure: { step: string; reason: string } | null;
  /** 落地目标快照（本次运行回报的落地位置；无回报为 null）。字段与 cron-state.json 的 runs 段同源。 */
  landing: LandingTarget | null;
  /** 该次运行的 token 用量（运行终态捕获；无模型调用时为 null）。 */
  usage: { input_tokens: number; output_tokens: number } | null;
  /** 只补最近一次时被跳过的更早应触发时刻数（仅 scheduled 来源且 > 0 时在场）。 */
  missed: number | null;
  /** 跨 vault 运行的目标 vault 显示名（vault 目录名，不是绝对路径；change
   *  add-cron-cross-vault-run-dec21 D6）：运行发起时目标 vault 不是用户当前打开的 vault 才在场。 */
  vault: string | null;
  /** 脚本任务的运行事实（后端 `cron_list` 的 `script` 段，change add-cron-script-executor-dec22 §4.1）：
   *  agent 任务与旧读数缺省。只含退出码、耗时、指纹与 vault 相对路径，不含输出与脚本全文。 */
  script?: ScriptRun | null;
}

/** 一次脚本运行的事实（字段与后端 `ScriptRunInfo` 同源）。 */
export interface ScriptRun {
  exit_code?: number | null;
  duration_ms?: number | null;
  script_sha256?: string | null;
  write_dirs?: string[];
  net?: string | null;
  /** 写越界时被拒的路径：vault 相对路径，或固定标记 `outside_vault`；绝不是绝对路径。 */
  denied_path?: string | null;
}

/** 写越界落在目标 vault 之外时后端 `denied_path` 的固定标记。 */
const OUTSIDE_VAULT = "outside_vault";

export interface CronTask {
  id: string;
  name: string;
  vault: string;
  at: string;
  days: string[];
  /** 小时间隔（缺省 = 每日一次）。 */
  every_hours: number | null;
  delivery: string;
  /** 执行者（`agent` 缺省 / `script`）；旧读数缺键按 agent 处理。 */
  executor?: string;
  paused: boolean;
  next_fire: { date: string; minutes: number } | null;
  last_run: CronRun | null;
  runs: CronRun[];
  /** 今日 token 用量（后端由当日记录派生；无模型调用时为 null）。 */
  today_tokens: number | null;
  /** 目标 vault 不是用户当前打开的 vault 时的显示名（vault 目录名，不是绝对路径）；当前 vault
   *  的任务与未登记的目标为 null。 */
  vault_name: string | null;
  /** 目标 vault 从未在 Lumir 里打开过（注册表里没有稳定 id）——面板给一句人话。 */
  vault_unregistered: boolean;
  /** 无人值守运行且目标 vault 策略档位是「逐个问我」——需要确认的操作不会执行（后端按
   *   delivery 过滤：notify-then-run 的交互运行不设此位），面板给一句人话。 */
  vault_ask_tier: boolean;
}

export interface CronListResponse {
  has_tasks: boolean;
  failed_count: number;
  pending_count: number;
  runs_max: number;
  tasks: CronTask[];
}

// ---------------------------------------------------------------------------
// 指示钮
// ---------------------------------------------------------------------------

export type CronIndicatorState = "ok" | "pending" | "failed";

export interface CronIndicatorView {
  hidden: boolean;
  state: CronIndicatorState;
  /** 完整可访问名（进 `title` 与 `aria-label`；WKWebView 下 AX 可读的唯一载体）。 */
  title: string;
  /** 红色数字的内容；无失败时为空串（徽标不显示）。 */
  badge: string;
}

/** 「有任务 × 今天两个计数」→ 指示钮视图模型。没有有效任务时整钮隐藏（无空态入口）。 */
export function cronIndicatorView(input: {
  hasTasks: boolean;
  failedCount: number;
  pendingCount: number;
}): CronIndicatorView {
  if (!input.hasTasks) return { hidden: true, state: "ok", title: "", badge: "" };
  const state: CronIndicatorState =
    input.failedCount > 0 ? "failed" : input.pendingCount > 0 ? "pending" : "ok";
  const word =
    state === "failed"
      ? t("D1391", { count: input.failedCount })
      : state === "pending"
        ? t("D1392")
        : t("D1393");
  return {
    hidden: false,
    state,
    title: `${t("D1374")}：${word}`, // i18n-exempt: glyph（全角冒号分隔符）
    badge: state === "failed" ? String(input.failedCount) : "",
  };
}

// ---------------------------------------------------------------------------
// 时间与标签
// ---------------------------------------------------------------------------

/** `Date#getDay()` 的下标 → 星期词（0 = 周日）。 */
const WEEKDAY_BY_INDEX: readonly CopyKey[] = ["D543", "D537", "D538", "D539", "D540", "D541", "D542"];

const WEEKDAY_BY_NAME: Record<string, CopyKey> = {
  mon: "D537",
  tue: "D538",
  wed: "D539",
  thu: "D540",
  fri: "D541",
  sat: "D542",
  sun: "D543",
};

/** 本地日期键 `YYYY-MM-DD`（与后端 `last_fired` / `next_fire.date` 同一口径）。 */
export function dateKey(millis: number): string {
  const date = new Date(millis);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 本地时刻 `HH:MM`。 */
export function clock(millis: number): string {
  const date = new Date(millis);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** 触达策略的人话标签（与批准卡同一份文案 D529–D531）。 */
export function deliveryLabel(delivery: string): string {
  const key: CopyKey =
    delivery === "run-then-notify" ? "D530" : delivery === "silent-run" ? "D531" : "D529";
  return t(key);
}

/** 频率（`days` 缺省 / 全周 = 每天；否则星期名拼接）。 */
export function frequencyLabel(task: CronTask): string {
  // 小时级：以 `at` 为相位、每隔 N 小时（change add-cron-hourly-schedule-dec21）；星期子集照旧拼在后面。
  // 后端恒给 `every_hours`（缺省为 null）；旧读数缺键时按每日口径处理，不猜。
  if (task.every_hours !== null && task.every_hours !== undefined) {
    const hourly = hourlyScheduleText(task.every_hours, task.at);
    if (task.days.length >= 7) return hourly;
    const days = task.days.map((day) => t(WEEKDAY_BY_NAME[day] ?? "D537")).join("、"); // i18n-exempt: glyph（顿号分隔符）
    return `${hourly} · ${days}`; // i18n-exempt: glyph（间隔号分隔符）
  }
  if (task.days.length >= 7) return t("D1433", { time: task.at });
  const days = task.days.map((day) => t(WEEKDAY_BY_NAME[day] ?? "D537")).join("、"); // i18n-exempt: glyph（顿号分隔符）
  return t("D1434", { days, time: task.at });
}

interface FlatRun {
  task: CronTask;
  run: CronRun;
  index: number;
}

function flatRuns(tasks: readonly CronTask[]): FlatRun[] {
  const out: FlatRun[] = [];
  for (const task of tasks) {
    task.runs.forEach((run, index) => out.push({ task, run, index }));
  }
  return out;
}

/** 该任务的这条记录之后是否还有记录（提醒是否已被处理、失败是否已被重试解决）。 */
function laterRuns(task: CronTask, index: number): CronRun[] {
  return task.runs.slice(index + 1);
}

// ---------------------------------------------------------------------------
// 失败详情
// ---------------------------------------------------------------------------

export interface FailureDetail {
  /** 时间读数（今天 HH:MM）。 */
  time: string;
  /** 这次运行发生在哪个 vault（跨 vault 运行的显示名；不是跨 vault 运行时为 null）。 */
  vault: string | null;
  /** 卡在哪一步；后端没给归类时为 null（不编）。 */
  step: string | null;
  /** 原因（闭集合码的人话文案）。 */
  reason: string;
  /** 已重试几次；推不出（0 次）时为 null，这一项不显示。 */
  retries: number | null;
  /** 脚本写越界时被拒的位置（vault 相对路径或「目标 vault 之外」）；其它失败为 null。 */
  deniedPath: string | null;
}

const FAILURE_STEP_KEY: Record<string, CopyKey> = { start: "D1416", run: "D1417" };
const FAILURE_REASON_KEY: Record<string, CopyKey> = {
  busy: "D1418",
  vault: "D1419",
  model: "D1420",
  stopped: "D1421",
  other: "D1422",
  // 脚本任务的原因码（change add-cron-script-executor-dec22 §4.2）。
  exit_nonzero: "D1526",
  timeout: "D1527",
  write_out_of_scope: "D1528",
  sandbox_unavailable: "D1529",
  policy_invalid: "D1530",
  script_missing: "D1531",
  script_unreadable: "D1532",
  fingerprint_mismatch: "D1533",
  approval_required_for_script: "D1534",
  forbidden: "D1535",
  sandbox_level_unsupported: "D1536",
};

/** 这条任务是脚本任务（执行者 script）。脚本任务没有会话：行与菜单都不给「打开会话」。 */
export function isScriptTask(task: CronTask): boolean {
  return task.executor === "script";
}

/** 这次运行是脚本运行：任务是脚本任务，或记录里带脚本事实。 */
function isScriptRun(task: CronTask, run: CronRun): boolean {
  return isScriptTask(task) || (run.script !== undefined && run.script !== null);
}

/** 耗时的人话（毫秒 / 秒 / 分秒三档；只做显示换算）。 */
export function durationText(ms: number): string {
  if (ms < 1000) return t("D1523", { ms: Math.round(ms) });
  const tenths = Math.round(ms / 100) / 10;
  if (tenths < 60) return t("D1524", { seconds: Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1) });
  const total = Math.round(ms / 1000);
  return t("D1525", { minutes: Math.floor(total / 60), seconds: total % 60 });
}

/** 成本读数里的脚本段：退出码与耗时（在场才给；绝不含输出）。 */
function scriptParts(run: CronRun): string[] {
  const parts: string[] = [];
  const script = run.script;
  if (script === undefined || script === null) return parts;
  if (script.exit_code !== undefined && script.exit_code !== null) {
    parts.push(t("D1521", { code: script.exit_code }));
  }
  if (script.duration_ms !== undefined && script.duration_ms !== null) {
    parts.push(t("D1522", { duration: durationText(script.duration_ms) }));
  }
  return parts;
}

/** 被拒路径的显示：vault 外只说「目标 vault 之外」，vault 内给相对路径；缺省为 null。 */
function deniedPathText(run: CronRun): string | null {
  const denied = run.script?.denied_path;
  if (denied === undefined || denied === null || denied === "") return null;
  return denied === OUTSIDE_VAULT ? t("D1538") : denied;
}

/** 目标 vault 的次要文字（显示名）：只在目标 vault 不是当前打开的 vault 时给（后端判定）。 */
function vaultNameOf(task: CronTask): string | null {
  return task.vault_name === undefined ? null : task.vault_name;
}

/** 目标 vault 未登记的人话（后端给标记，文案在前端取）。 */
function unregisteredHintOf(task: CronTask): string | null {
  return task.vault_unregistered === true ? t("D1473") : null;
}

/** 无人值守运行且目标 vault 是「逐个问我」档的人话：需要确认的操作不会执行。
 *  后端只在 `silent-run` / `run-then-notify` 时给这个标记（`vault_badge_of` 已按 delivery 过滤），
 *  `notify-then-run` 的交互运行不提示。 */
function askTierHintOf(task: CronTask): string | null {
  return task.vault_ask_tier === true ? t("D1474") : null;
}

/** 失败详情（时间 / 卡在哪一步 / 原因 / 已重试几次）——全部由记录推，不编造。 */
export function failureDetail(task: CronTask, index: number): FailureDetail {
  const run = task.runs[index];
  const stepKey = run.failure === null ? undefined : FAILURE_STEP_KEY[run.failure.step];
  const retries = laterRuns(task, index).filter(
    (next) => next.retry && dateKey(next.started_at) === dateKey(run.started_at),
  ).length;
  // 脚本运行的「跑到一半」叫「脚本执行」（change add-cron-script-executor-dec22 §4.2）。
  const scriptRunStep = isScriptRun(task, run) && run.failure?.step === "run";
  return {
    time: t("D1423", { time: clock(run.started_at) }),
    vault: run.vault === undefined ? null : run.vault,
    step: scriptRunStep ? t("D1539") : stepKey === undefined ? null : t(stepKey),
    reason: t(FAILURE_REASON_KEY[run.failure?.reason ?? "other"] ?? "D1422"),
    retries: retries > 0 ? retries : null,
    deniedPath: run.failure?.reason === "write_out_of_scope" ? deniedPathText(run) : null,
  };
}

// ---------------------------------------------------------------------------
// 面板模型
// ---------------------------------------------------------------------------

export type RowAction = "open" | "why" | "now-run" | "session" | "land";

export interface TimelineRow {
  /** 行键（任务 id + 记录下标；同一次运行在时间线与按天展开里共用）。 */
  key: string;
  taskId: string;
  taskName: string;
  time: string;
  kind: "ok" | "fail" | "wait" | "run";
  /** 一句人话结果（含备注）。 */
  result: string;
  /** 运行成本与补跑标记（「补跑，错过 N 次 · 本次用量 N tokens」）；两者都不在场时为 null。 */
  cost: string | null;
  /** 成本读数的分段（每段内部不换行，段与段之间可换行）；无成本读数时为空数组。 */
  costParts: readonly string[];
  action: RowAction | null;
  actionLabel: string;
  sessionId: string | null;
  /** 落地目标（带落地目标的运行记录主动作「打开并定位」；无回报为 null）。 */
  landing: LandingTarget | null;
  detail: FailureDetail | null;
  /** 任务目标 vault 的显示名（目标 vault 不是当前打开的 vault 时在场；当前 vault 为 null）。 */
  vault: string | null;
  /** 脚本运行：行上显示「脚本」标记；没有会话，也没有任何打开会话的动作。 */
  script: boolean;
}

export interface AttentionRow {
  key: string;
  taskId: string;
  taskName: string;
  line2: string;
  action: "now-run";
  actionLabel: string;
}

export interface NextRow {
  taskId: string;
  taskName: string;
  time: string;
  line1: string;
  line2: string;
}

export interface WeekDayRow {
  dateKey: string;
  label: string;
  /** `wait` = 那天只有没处理的提醒、没有任何运行；
   *  `unfinished` = 没有失败、但有没跑完的运行（`in_flight` 残留）——中性态，不声称完成。 */
  kind: "ok" | "fail" | "wait" | "unfinished";
  summary: string;
  runs: TimelineRow[];
}

export interface TaskRow {
  taskId: string;
  name: string;
  paused: boolean;
  /** 目标 vault 的显示名（目标 vault 不是当前打开的 vault 时在场；当前 vault 为 null）。 */
  vault: string | null;
  /** 目标 vault 从未在 Lumir 里打开过的人话提示（否则 null）。 */
  unregisteredHint: string | null;
  /** 无人值守运行需要确认的操作不会执行的人话提示（否则 null）。 */
  askTierHint: string | null;
  /** 脚本任务：行上显示「脚本」标记，菜单没有「打开会话」。 */
  script: boolean;
  /** 「频率 · 做法」。 */
  line2: string;
  frequency: string;
  how: string;
  /** 今日 token 用量（「今日 N tokens」；无模型调用时为 null）。 */
  todayTokens: string | null;
  runs: TimelineRow[];
}

export interface CronPanelModel {
  summary: string;
  attention: AttentionRow[];
  today: TimelineRow[];
  next: NextRow | null;
  week: WeekDayRow[];
  tasks: TaskRow[];
  /** 保留上限提示（某任务记录已顶到上限时在场；否则 null）。 */
  retentionHint: string | null;
}

function rowOf(flat: FlatRun): TimelineRow {
  const { task, run, index } = flat;
  const key = `${task.id}:${index}`;
  const time = clock(run.started_at);
  const script = isScriptRun(task, run);
  // 脚本运行没有会话：即使读数里带了 session_id 也不当作可打开的会话。
  const sessionId = script ? null : run.session_id;
  // 后端无回报时省略 landing 键（读作 undefined）；这里归一成 null，下游判「无落地目标」。
  const landing = run.landing ?? null;
  // 「补跑，错过 N 次」与单次用量（在场时才显示；两者都由后端记录派生，前端不重算）。单独成段，
  // 不并进 `result`——那一行是单行截断的，成本读数不能被截掉。
  const cost: string[] = scriptParts(run);
  if (run.missed !== null && run.missed !== undefined) cost.push(t("D1469", { count: run.missed }));
  if (run.usage !== null && run.usage !== undefined) {
    cost.push(t("D1470", { tokens: run.usage.input_tokens + run.usage.output_tokens }));
  }
  const costText = cost.length > 0 ? cost.join(" · ") : null; // i18n-exempt: glyph（间隔号分隔符）
  if (run.status === "completed") {
    const note = run.retry ? t("D1406") : run.source === "manual" ? t("D1405") : null;
    return {
      key,
      taskId: task.id,
      taskName: task.name,
      time,
      kind: "ok",
      result: note === null ? t("D1389") : `${t("D1389")} · ${note}`,
      cost: costText,
      costParts: cost,
      // 带落地目标的运行记录：主动作「打开并定位」，「打开会话」收进「…」菜单（spec「落地入口
      // 与点击语义分叉」）；无落地目标维持「打开」= 恢复会话。
      action: landing === null ? (sessionId === null ? null : "open") : "land",
      actionLabel: landing === null ? t("D1408") : t("D1438"),
      sessionId,
      landing,
      detail: null,
      vault: vaultNameOf(task),
      script,
    };
  }
  if (run.status === "failed") {
    const resolved = laterRuns(task, index).some((next) => next.status === "completed");
    return {
      key,
      taskId: task.id,
      taskName: task.name,
      time,
      kind: "fail",
      result: resolved ? `${t("D1384")} · ${t("D1407")}` : t("D1384"),
      cost: costText,
      costParts: cost,
      action: "why",
      actionLabel: t("D1409"),
      sessionId,
      landing: null,
      detail: failureDetail(task, index),
      vault: vaultNameOf(task),
      script,
    };
  }
  if (run.status === "notified") {
    return {
      key,
      taskId: task.id,
      taskName: task.name,
      time,
      kind: "wait",
      result: t("D1379"),
      cost: costText,
      costParts: cost,
      action: "now-run",
      actionLabel: t("D1404"),
      sessionId: null,
      landing: null,
      detail: null,
      vault: vaultNameOf(task),
      script,
    };
  }
  return {
    key,
    taskId: task.id,
    taskName: task.name,
    time,
    kind: "run",
    result: t("D1376"),
    cost: costText,
    costParts: cost,
    action: sessionId === null ? null : "session",
    actionLabel: t("D1381"),
    sessionId,
    landing: null,
    detail: null,
    vault: vaultNameOf(task),
    script,
  };
}

function byStartedAt(left: FlatRun, right: FlatRun): number {
  return left.run.started_at - right.run.started_at;
}

/** 「等你处理」色块：今天提醒过、之后没有任何后续记录的事项（主动作「现在运行」）。 */
export function attentionRows(tasks: readonly CronTask[], now: number): AttentionRow[] {
  const today = dateKey(now);
  const rows: AttentionRow[] = [];
  for (const task of tasks) {
    task.runs.forEach((run, index) => {
      if (run.status !== "notified") return;
      if (dateKey(run.started_at) !== today) return;
      if (laterRuns(task, index).length > 0) return;
      rows.push({
        key: `${task.id}:${index}`,
        taskId: task.id,
        taskName: task.name,
        line2: t("D1403", { time: clock(run.started_at) }),
        action: "now-run",
        actionLabel: t("D1404"),
      });
    });
  }
  return rows;
}

/** 「今天」时间线：今天的每条记录一行，按开始时间升序。 */
export function todayRows(tasks: readonly CronTask[], now: number): TimelineRow[] {
  const today = dateKey(now);
  return flatRuns(tasks)
    .filter((flat) => dateKey(flat.run.started_at) === today)
    .sort(byStartedAt)
    .map(rowOf);
}

/** 「接下来」行：今天还要跑的第一件（用后端给的 `next_fire`，前端不重算调度）。 */
export function nextRow(tasks: readonly CronTask[], now: number): NextRow | null {
  const today = dateKey(now);
  const candidates = tasks
    .filter((task) => !task.paused && task.next_fire !== null && task.next_fire.date === today)
    .sort((left, right) => (left.next_fire?.minutes ?? 0) - (right.next_fire?.minutes ?? 0));
  const task = candidates[0];
  if (task === undefined || task.next_fire === null) return null;
  const minutes = task.next_fire.minutes;
  const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return {
    taskId: task.id,
    taskName: task.name,
    time,
    line1: t("D1424", { name: task.name }),
    line2: t("D1425", { time, how: deliveryLabel(task.delivery) }),
  };
}

/** 「近 7 天」：今天之前的 7 个本地日，按天一行汇总（只列有记录的日子，最近的在前）。 */
/** 计入「运行次数」的终态：真正发起过运行的三种；`notified` 只是提醒过、没跑，不算运行。 */
const RUN_STATUSES: readonly string[] = ["completed", "failed", "in_flight"];

export function weekRows(tasks: readonly CronTask[], now: number): WeekDayRow[] {
  const all = flatRuns(tasks);
  const today = dateKey(now);
  const days: WeekDayRow[] = [];
  for (let offset = 1; offset <= 7; offset += 1) {
    const dayMillis = now - offset * 24 * 60 * 60 * 1000;
    const key = dateKey(dayMillis);
    if (key === today) continue;
    const runs = all.filter((flat) => dateKey(flat.run.started_at) === key).sort(byStartedAt);
    if (runs.length === 0) continue;
    // 运行次数只数真正发生过的运行；只有未处理提醒的日子不声称「运行」，改说「N 条提醒等你处理」。
    const runCount = runs.filter((flat) => RUN_STATUSES.includes(flat.run.status)).length;
    const failed = runs.filter((flat) => flat.run.status === "failed").length;
    const pending = runs.filter((flat) => flat.run.status === "notified").length;
    const unfinished = runs.filter((flat) => flat.run.status === "in_flight").length;
    days.push({
      dateKey: key,
      label: t(WEEKDAY_BY_INDEX[new Date(dayMillis).getDay()] ?? "D537"),
      kind: failed > 0 ? "fail" : runCount === 0 ? "wait" : unfinished > 0 ? "unfinished" : "ok",
      // 「全部完成」只在当天每一条运行都是 completed 时才说：有失败先按失败口径（D1427，本就不声称
      // 完成）；没有失败但留着 in_flight（运行中途进程崩溃、终态回执丢失的残留）时改说 D1436，
      // 不把「没跑完」说成「全部完成」。
      summary:
        failed > 0
          ? t("D1427", { count: runCount, failed })
          : runCount === 0
            ? t("D1435", { count: pending })
            : unfinished > 0
              ? t("D1436", { count: runCount, unfinished })
              : t("D1426", { count: runCount }),
      runs: runs.map(rowOf),
    });
  }
  return days;
}

/** 「全部任务」：每任务一行（名称、「频率 · 做法」、行尾菜单），可再展开看频率 / 做法 / 最近几次。 */
export function taskRows(tasks: readonly CronTask[]): TaskRow[] {
  return tasks.map((task) => {
    const frequency = frequencyLabel(task);
    const how = deliveryLabel(task.delivery);
    // 今日 token 用量（后端派生；无模型调用时不显示这一段）。
    const todayTokens =
      task.today_tokens === null || task.today_tokens === undefined
        ? null
        : t("D1468", { tokens: task.today_tokens });
    return {
      taskId: task.id,
      name: task.name,
      paused: task.paused,
      vault: vaultNameOf(task),
      unregisteredHint: unregisteredHintOf(task),
      askTierHint: askTierHintOf(task),
      script: isScriptTask(task) || task.runs.some((run) => run.script !== undefined && run.script !== null),
      line2: `${frequency} · ${how}`,
      todayTokens,
      frequency,
      how,
      runs: task.runs.map((run, index) => rowOf({ task, run, index })),
    };
  });
}

/** 保留上限提示：某任务的记录数已顶到后端给的上限（更早的记录已被挤出）。 */
export function retentionHint(tasks: readonly CronTask[], runsMax: number): string | null {
  const truncated = tasks.some((task) => task.runs.length >= runsMax);
  return truncated ? t("D1428", { max: runsMax }) : null;
}

/** 标题右侧的一句汇总：有待处理先说待处理，其次今天的失败，都没事说下一件。 */
export function summaryText(input: {
  pendingCount: number;
  failedCount: number;
  next: NextRow | null;
}): string {
  if (input.pendingCount > 0) return t("D1394", { count: input.pendingCount });
  if (input.failedCount > 0) return t("D1395", { count: input.failedCount });
  if (input.next !== null) return t("D1396", { time: input.next.time, name: input.next.taskName });
  return t("D1397");
}

/** 后端读数 → 面板模型（纯函数；`now` 由调用方注入，单测不读系统时钟）。 */
export function buildPanelModel(data: CronListResponse, now: number): CronPanelModel {
  const next = nextRow(data.tasks, now);
  return {
    summary: summaryText({
      pendingCount: data.pending_count,
      failedCount: data.failed_count,
      next,
    }),
    attention: attentionRows(data.tasks, now),
    today: todayRows(data.tasks, now),
    next,
    week: weekRows(data.tasks, now),
    tasks: taskRows(data.tasks),
    retentionHint: retentionHint(data.tasks, data.runs_max),
  };
}
