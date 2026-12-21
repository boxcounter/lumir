// modeline 的 cron 指示钮与任务列表浮层（change add-cron-task-visibility-dec20）。
//
// 数据只来自配置与 `cron-state.json`（后端 `cron_list` 只读查询，design §1），前端不另存一份
// 任务表或运行记录。指示钮三态由后端 `cron:state` 事件推送（只带三态，不带记录），每次打开
// 列表重新拉全量。
//
// 分层（tests/unit 纪律：本层纯逻辑不造 DOM 替身）：
//   - 纯逻辑 cronIndicatorView()：三态 × 窄窗 → 视图模型（hidden / title / 可见标签），
//     单测在这一层断言标题与降级；
//   - DOM 适配 createCronUi()：popover 装配、列表渲染、三个操作与运行记录展开。

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { onRelabel, t } from "./copy";
import type { CopyKey } from "./copy";
import { registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";

export type CronIndicator = "idle" | "running" | "unread_failure";

export interface CronIndicatorView {
  hidden: boolean;
  title: string;
  label: string;
}

const INDICATOR_KEY: Record<CronIndicator, CopyKey> = {
  idle: "D1375",
  running: "D1376",
  unread_failure: "D1377",
};

/** 「有任务 × 三态 × 窄窗」→ 指示钮视图模型。没有有效任务时整钮隐藏。 */
export function cronIndicatorView(input: {
  hasTasks: boolean;
  indicator: CronIndicator;
  narrow: boolean;
}): CronIndicatorView {
  if (!input.hasTasks) return { hidden: true, title: "", label: "" };
  const state = t(INDICATOR_KEY[input.indicator]);
  return {
    hidden: false,
    title: `${t("D1374")}：${state}`, // i18n-exempt: glyph（全角冒号分隔符）
    label: input.narrow ? "" : state,
  };
}

interface CronTaskRow {
  id: string;
  name: string;
  vault: string;
  at: string;
  days: string[];
  delivery: string;
  paused: boolean;
  next_fire: { date: string; minutes: number } | null;
  last_run: CronRun | null;
  runs: CronRun[];
}

interface CronRun {
  started_at: number;
  source: string;
  status: string;
  session_id: string | null;
}

interface CronListResponse {
  has_tasks: boolean;
  indicator: CronIndicator;
  tasks: CronTaskRow[];
}

const WEEKDAY_KEY: Record<string, CopyKey> = {
  mon: "D537",
  tue: "D538",
  wed: "D539",
  thu: "D540",
  fri: "D541",
  sat: "D542",
  sun: "D543",
};

const DELIVERY_KEY: Record<string, CopyKey> = {
  "notify-then-run": "D529",
  "run-then-notify": "D530",
  "silent-run": "D531",
};

const RUN_STATUS_KEY: Record<string, CopyKey> = {
  in_flight: "D1376",
  completed: "D1389",
  failed: "D1384",
  notified: "D1379",
};

function formatMinutes(minutes: number): string {
  const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
  const minute = String(minutes % 60).padStart(2, "0");
  return `${hour}:${minute}`;
}

function scheduleLabel(task: CronTaskRow): string {
  const allDays = task.days.length >= 7;
  if (allDays) return t("D1388").replace("{time}", task.at);
  const days = task.days.map((day) => t(WEEKDAY_KEY[day] ?? "")).join("、"); // i18n-exempt: glyph（列表分隔符）
  return t("D1390").replace("{time}", task.at).replace("{days}", days);
}

function nextFireLabel(task: CronTaskRow): string {
  if (task.paused) return t("D1378");
  if (task.next_fire === null) return t("D1378");
  const date = task.next_fire.date.slice(5);
  return `${date} ${formatMinutes(task.next_fire.minutes)}`;
}

function lastRunLabel(task: CronTaskRow): string {
  if (task.last_run === null) return "—";
  const time = new Date(task.last_run.started_at);
  const clock = `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
  const status = t(RUN_STATUS_KEY[task.last_run.status] ?? "");
  return `${clock} ${status}`;
}

export interface CronUiDeps {
  mount: HTMLElement;
  trigger: HTMLButtonElement;
  /** 打开某次运行的会话（复用结果通知点击的恢复实现，main.ts 注入）。 */
  openSession: (vault: string, sessionId: string) => void;
  /** 窄窗退让（图标形态）的判据，main.ts 注入（matchMedia）。 */
  isNarrow: () => boolean;
}

export interface CronUi {
  /** 拉全量并渲染列表（打开时调用）。 */
  refresh(): Promise<void>;
  close(): void;
  isOpen(): boolean;
}

export function createCronUi(deps: CronUiDeps): CronUi {
  const { mount, trigger } = deps;
  const popover = document.createElement("div");
  popover.id = "lumir-cron-popover";
  popover.className = "cron-popover";
  popover.setAttribute("popover", "auto");
  popover.setAttribute("aria-labelledby", "lumir-cron-popover-title");
  const title = document.createElement("h2");
  title.id = "lumir-cron-popover-title";
  title.className = "cron-popover-title";
  // 空态 / 加载失败时它是列表内唯一的可聚焦落点（打开即焦点在列表内的兜底）。
  title.tabIndex = -1;
  const list = document.createElement("div");
  list.className = "cron-popover-list";
  list.setAttribute("role", "list");
  popover.append(title, list);
  mount.append(popover);

  let open = false;
  function close(): void {
    if (!open) return;
    popover.hidePopover();
    open = false;
    unregisterEscapeLayer("cron-popover");
    trigger.setAttribute("aria-expanded", "false");
    if (popover.contains(document.activeElement) || document.activeElement === document.body) {
      trigger.focus();
    }
  }

  function applyIndicator(payload: { has_tasks: boolean; indicator: CronIndicator }): void {
    const view = cronIndicatorView({
      hasTasks: payload.has_tasks,
      indicator: payload.indicator,
      narrow: deps.isNarrow(),
    });
    trigger.hidden = view.hidden;
    trigger.title = view.title;
    trigger.setAttribute("aria-label", view.title);
    trigger.dataset.state = payload.indicator;
    const label = trigger.querySelector<HTMLElement>(".modeline-cron-label");
    if (label !== null) label.textContent = view.label;
    // 无任务 ⇒ 指示钮隐藏，浮层随之关闭，不残留陈旧列表（原条件 !hidden && !has_tasks 恒假）
    if (view.hidden) {
      close();
    }
  }

  function render(tasks: CronTaskRow[]): void {
    list.replaceChildren();
    if (tasks.length === 0) {
      const empty = document.createElement("p");
      empty.className = "cron-popover-empty";
      empty.textContent = t("D1387");
      list.append(empty);
      return;
    }
    for (const task of tasks) {
      list.append(renderRow(task));
    }
  }

  function renderRow(task: CronTaskRow): HTMLElement {
    const row = document.createElement("div");
    row.className = "cron-row";
    row.setAttribute("role", "listitem");
    const head = document.createElement("button");
    head.type = "button";
    head.className = "cron-row-head";
    head.setAttribute("aria-expanded", "false");
    const name = document.createElement("span");
    name.className = "cron-row-name";
    name.textContent = task.name;
    const summary = document.createElement("span");
    summary.className = "cron-row-summary";
    summary.textContent = `${scheduleLabel(task)} · ${t(DELIVERY_KEY[task.delivery] ?? "")}`;
    const meta = document.createElement("span");
    meta.className = "cron-row-meta";
    const next = document.createElement("span");
    next.textContent = `${t("D1386")} ${nextFireLabel(task)}`;
    const last = document.createElement("span");
    last.textContent = `${t("D1385")} ${lastRunLabel(task)}`;
    meta.append(next, last);
    head.append(name, summary, meta);
    row.append(head);
    // 三个操作常驻在行上（spec「每行 SHALL 提供暂停 / 恢复、立即运行与打开会话」），
    // 展开只显示运行记录。
    row.append(renderActions(task));
    const body = document.createElement("div");
    body.className = "cron-row-body";
    body.hidden = true;
    body.append(renderRuns(task));
    row.append(body);
    head.addEventListener("click", () => {
      const expanded = head.getAttribute("aria-expanded") === "true";
      head.setAttribute("aria-expanded", String(!expanded));
      body.hidden = expanded;
    });
    return row;
  }

  function renderActions(task: CronTaskRow): HTMLElement {
    const actions = document.createElement("div");
    actions.className = "cron-row-actions";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "cron-action";
    toggle.textContent = task.paused ? t("D1383") : t("D1382");
    toggle.addEventListener("click", () => {
      void invoke("cron_pause", { id: task.id, paused: !task.paused }).then(() => refresh());
    });
    const runNow = document.createElement("button");
    runNow.type = "button";
    runNow.className = "cron-action";
    runNow.textContent = t("D1380");
    runNow.addEventListener("click", () => {
      void invoke("cron_run_now", { id: task.id });
    });
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "cron-action";
    openBtn.textContent = t("D1381");
    openBtn.disabled = task.last_run?.session_id == null;
    openBtn.addEventListener("click", () => {
      if (task.last_run?.session_id != null) {
        deps.openSession(task.vault, task.last_run.session_id);
        close();
      }
    });
    actions.append(toggle, runNow, openBtn);
    return actions;
  }

  function renderRuns(task: CronTaskRow): HTMLElement {
    const runs = document.createElement("ul");
    runs.className = "cron-runs";
    for (const run of task.runs) {
      const item = document.createElement("li");
      item.className = "cron-run";
      const time = new Date(run.started_at);
      const clock = `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
      item.textContent = `${clock} ${t(RUN_STATUS_KEY[run.status] ?? "")}`;
      if (run.session_id != null) {
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "cron-action";
        openBtn.textContent = t("D1381");
        openBtn.addEventListener("click", () => {
          deps.openSession(task.vault, run.session_id as string);
          close();
        });
        item.append(openBtn);
      }
      runs.append(item);
    }
    return runs;
  }

  async function refresh(): Promise<void> {
    try {
      const data = (await invoke("cron_list")) as CronListResponse;
      applyIndicator(data);
      render(data.tasks);
      // 打开列表即清除「未读失败」（design §3），后端重推一次三态。
      void invoke("cron_list_opened");
    } catch {
      // 后端不可用（启动早期 / 无后端）时列表显示空态，不抛出；指示钮三态由 cron:state 事件维持。
      render([]);
    }
    // 打开即焦点进列表：落在首行展开头；空态 / 加载失败落在标题（tabindex=-1）。
    const first = list.querySelector<HTMLElement>(".cron-row-head");
    (first ?? title).focus();
  }

  function show(): void {
    if (open) return;
    popover.showPopover();
    open = true;
    trigger.setAttribute("aria-expanded", "true");
    registerEscapeLayer("cron-popover", close);
    void refresh();
  }

  trigger.addEventListener("click", () => {
    if (open) close();
    else show();
  });
  popover.addEventListener("toggle", (raw) => {
    const event = raw as Event & { newState: string };
    if (event.newState !== "closed") return;
    open = false;
    unregisterEscapeLayer("cron-popover");
    trigger.setAttribute("aria-expanded", "false");
    if (popover.contains(document.activeElement) || document.activeElement === document.body) {
      trigger.focus();
    }
  });

  const relabel = (): void => {
    title.textContent = t("D1374");
  };
  relabel();
  onRelabel(relabel);

  // 后端推送三态（任务集 / 运行记录变化时）；任务表不在载荷里，列表打开时才拉全量。
  void listen<{ has_tasks: boolean; indicator: CronIndicator }>("cron:state", (event) => {
    applyIndicator(event.payload);
  }).catch(() => {});

  return { refresh, close, isOpen: () => open };
}
