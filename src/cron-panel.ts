// modeline 的 cron 指示钮与任务面板浮层（change add-cron-task-visibility-dec20，v2「今日动态」；
// Alex 2026-12-21 确认方向 A）。
//
// 分层：
//   - src/cron-view.ts：纯视图模型（指示钮三态、标题汇总、各区块的行、失败详情、保留上限提示）；
//   - 本模块：DOM 适配——浮层装配、行内菜单、展开态、焦点与 Escape 纪律、四个后端动作。
//
// 数据只来自后端 `cron_list`（配置与 `cron-state.json` 的合并读数），前端不另存任务表或运行
// 记录；`cron:state` 事件只带 `has_tasks` 与今天两个计数，浮层开着时据此重取全量。
//
// 没有有效任务时不显示任何入口：指示钮整颗隐藏、浮层随之关闭（无空态面板、无命令）。

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { onRelabel, t } from "./copy";
import { registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { createToolIcon } from "./tool-icon";
import { buildPanelModel, cronIndicatorView, isScriptTask } from "./cron-view";
import type {
  AttentionRow,
  CronListResponse,
  CronPanelModel,
  CronTask,
  LandingTarget,
  NextRow,
  TaskRow,
  TimelineRow,
  WeekDayRow,
} from "./cron-view";

export interface CronUiDeps {
  mount: HTMLElement;
  trigger: HTMLButtonElement;
  /** 打开某次运行的会话（复用结果通知点击的恢复实现，main.ts 注入）。 */
  openSession: (vault: string, sessionId: string) => void;
  /** 打开并定位到某次运行回报的落地位置（change add-cron-run-landing-dec22，main.ts 注入）。 */
  landAt: (vault: string, target: LandingTarget) => void;
  /** 指示钮显隐 / 读数变化时通知（main.ts 用它重同步 cron 提示堆叠的锚点）。 */
  onIndicatorChange?: () => void;
}

export interface CronUi {
  /** 拉全量并渲染面板（打开时调用）。 */
  refresh(): Promise<void>;
  close(): void;
  /** 打开面板（change fix-cron-rejection-notice-dec21 的「打开定时任务」动作钮调用）。调用前
   *  已判有有效任务（指示钮在场）；面板开着时不重复打开。 */
  open(): void;
  /** 打开面板并展开「全部任务」（脚本结果通知点击的无参事件 `cron:open_tasks` 调用；只改面板展开态，
   *  不切 vault、不重跑、不恢复会话）。面板已开时只展开、不重复打开。 */
  openAllTasks(): void;
  isOpen(): boolean;
}

const POPOVER_ID = "lumir-cron-popover";

type IconKind = "ok" | "fail" | "wait" | "run" | "next" | "off" | "unfinished";

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text?: string): HTMLButtonElement {
  const node = document.createElement("button");
  node.className = className;
  node.type = "button";
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 成本读数的一段一行（change add-cron-hourly-schedule-dec21）：每段内部不换行（`.cron-row-meta-part`
 *  的 `white-space: nowrap`），段与段之间留一个可断行的空格——窄宽度下宁可整段掉到下一行，也不把
 *  「本次用量 150 tokens」拆成数字与单位两行。 */
function metaOf(parts: readonly string[]): HTMLElement {
  const meta = el("div", "cron-row-meta");
  parts.forEach((part, index) => {
    if (index > 0) meta.append(" ");
    meta.append(el("span", "cron-row-meta-part", index < parts.length - 1 ? `${part} ·` : part));
  });
  return meta;
}

/** 目标 vault 的人话提示（未登记 / 需要确认不执行，change add-cron-cross-vault-run-dec21）：
 *  单独一行、可换行——直接放文本，**不套** `.cron-row-meta-part`（那是成本读数的 nowrap 分段，
 *  长句套它会锁死成单行、挤到菜单区）。颜色 / 字号沿用 `.cron-row-meta` 的 meta 档。 */
function hintOf(text: string): HTMLElement {
  return el("div", "cron-row-meta", text);
}

/** 目标 vault 的次要文字（显示名 = vault 目录名，MUST NOT 是绝对路径）：与调度摘要同一档字号
 *  与次要文字色族（change add-cron-cross-vault-run-dec21 D6）；在场时返回节点，否则 null。 */
function vaultTag(name: string | null): HTMLElement | null {
  return name === null ? null : el("span", "cron-row-vault", name);
}

/** 状态图标：完成 / 失败复用 harness pane 的工具调用图标（同一份资源与颜色 token）；
 *  待处理 = 空心环、接下来 / 已暂停 = 空心环、运行中 = 实心点、没跑完 = 中性空心环（不用完成
 *  对勾——那天有 in_flight 残留，不声称完成）（形状承载语义，墨水屏下颜色退场）。 */
function iconOf(kind: IconKind): HTMLElement {
  const wrap = el("span", `cron-ic is-${kind}`);
  wrap.setAttribute("aria-hidden", "true");
  if (kind === "ok") wrap.append(createToolIcon("done"));
  if (kind === "fail") wrap.append(createToolIcon("fail"));
  return wrap;
}

export function createCronUi(deps: CronUiDeps): CronUi {
  const { mount, trigger } = deps;
  const popover = document.createElement("div");
  popover.id = POPOVER_ID;
  popover.className = "cron-popover";
  popover.setAttribute("popover", "auto");
  popover.setAttribute("aria-labelledby", `${POPOVER_ID}-title`);
  const head = el("div", "cron-popover-head");
  const title = el("h2", "cron-popover-title", t("D1374"));
  title.id = `${POPOVER_ID}-title`;
  // 面板里一个可聚焦行都没有时的兜底落点（tabindex=-1）。
  title.tabIndex = -1;
  const summary = el("span", "cron-popover-summary");
  head.append(title, summary);
  const body = el("div", "cron-popover-body");
  popover.append(head, body);
  mount.append(popover);

  // 展开态（重渲染后保持）。
  const state = {
    weekOpen: false,
    tasksOpen: false,
    dayKeys: new Set<string>(),
    detailKeys: new Set<string>(),
    taskKeys: new Set<string>(),
    /** 行尾菜单展开在哪一行（行键，不是任务 id——同一任务在时间线与全部任务里各有一行）。 */
    menuKey: null as string | null,
  };
  let open = false;
  let tasks: CronTask[] = [];
  const counts = { failed: 0, pending: 0 };
  let runsMax = 10;

  function taskById(id: string): CronTask | undefined {
    return tasks.find((task) => task.id === id);
  }

  function focusKeyOf(node: Element | null): string | null {
    return node === null ? null : node.getAttribute("data-focus-key");
  }

  function focusByKey(key: string | null): boolean {
    if (key === null) return false;
    const target = popover.querySelector<HTMLElement>(`[data-focus-key="${key}"]`);
    if (target === null) return false;
    target.focus();
    return true;
  }

  function focusFirst(): void {
    const first = popover.querySelector<HTMLElement>(".cron-popover-body [data-nav]");
    (first ?? title).focus();
  }

  function navAttr<T extends HTMLElement>(node: T, key: string): T {
    node.setAttribute("data-nav", "");
    node.setAttribute("data-focus-key", key);
    return node;
  }

  // ── 动作 ────────────────────────────────────────────────────────────────

  function openSessionOf(taskId: string, sessionId: string | null): void {
    const task = taskById(taskId);
    if (task === undefined || sessionId === null) return;
    deps.openSession(task.vault, sessionId);
    close();
  }

  function lastSessionOf(task: CronTask): string | null {
    for (let index = task.runs.length - 1; index >= 0; index -= 1) {
      const session = task.runs[index].session_id;
      if (session !== null) return session;
    }
    return null;
  }

  function nowRun(taskId: string): void {
    // 语义等同点击那条到点通知：唤起、必要时打开目标 vault、在交互会话槽位发起运行。
    void invoke("cron_run_notified", { id: taskId }).catch(() => {});
    close();
  }

  function retry(taskId: string): void {
    void invoke("cron_run_now", { id: taskId, retry: true }).catch(() => {});
  }

  function togglePause(task: CronTask): void {
    void invoke("cron_pause", { id: task.id, paused: !task.paused })
      .then(() => refresh())
      .catch(() => {});
  }

  function runNow(taskId: string): void {
    void invoke("cron_run_now", { id: taskId, retry: false }).catch(() => {});
  }

  function rowAction(row: TimelineRow): void {
    if (row.action === "open" || row.action === "session") {
      openSessionOf(row.taskId, row.sessionId);
      return;
    }
    if (row.action === "land") {
      // 带落地目标的运行记录：主动作「打开并定位」（spec「落地入口与点击语义分叉」）。
      const task = taskById(row.taskId);
      if (row.landing !== null && task !== undefined) {
        deps.landAt(task.vault, row.landing);
        close();
      }
      return;
    }
    if (row.action === "why") {
      if (state.detailKeys.has(row.key)) state.detailKeys.delete(row.key);
      else state.detailKeys.add(row.key);
      render(`row:${row.key}`);
      return;
    }
    if (row.action === "now-run") nowRun(row.taskId);
  }

  // ── 渲染 ────────────────────────────────────────────────────────────────

  function moreButton(task: CronTask, rowKey: string): HTMLButtonElement {
    const more = button("cron-more", "…");
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", String(state.menuKey === rowKey));
    more.setAttribute("aria-label", t("D1429", { name: task.name }));
    more.setAttribute("data-focus-key", `more:${rowKey}`);
    more.addEventListener("click", () => {
      state.menuKey = state.menuKey === rowKey ? null : rowKey;
      render(`more:${rowKey}`);
    });
    return more;
  }

  function menuOf(task: CronTask, rowKey: string): HTMLElement {
    const menu = el("div", "cron-menu");
    menu.setAttribute("role", "menu");
    const session = lastSessionOf(task);
    const items: Array<{ label: string; run: () => void; disabled: boolean }> = [
      { label: task.paused ? t("D1383") : t("D1382"), run: () => togglePause(task), disabled: false },
      { label: t("D1380"), run: () => runNow(task.id), disabled: false },
    ];
    // 脚本任务没有会话：菜单不给「打开会话」。
    if (!isScriptTask(task)) {
      items.push({
        label: t("D1381"),
        run: () => openSessionOf(task.id, session),
        disabled: session === null,
      });
    }
    items.forEach((item, index) => {
      const item_ = button("cron-menu-item", item.label);
      item_.setAttribute("role", "menuitem");
      item_.disabled = item.disabled;
      navAttr(item_, `menu:${task.id}:${index}`);
      item_.addEventListener("click", () => {
        state.menuKey = null;
        item.run();
        render(`more:${rowKey}`);
      });
      menu.append(item_);
    });
    return menu;
  }

  /** 行尾「…」与它展开的菜单（暂停 / 恢复、立即运行、打开会话）。 */
  function appendMore(wrap: HTMLElement, taskId: string, rowKey: string): void {
    const task = taskById(taskId);
    if (task === undefined) return;
    wrap.append(moreButton(task, rowKey));
    if (state.menuKey === rowKey) wrap.append(menuOf(task, rowKey));
  }

  function detailOf(row: TimelineRow): HTMLElement {
    const detail = el("div", "cron-detail");
    const list = el("dl", "cron-detail-list");
    const add = (label: string, value: string): void => {
      list.append(el("dt", "cron-detail-term", label), el("dd", "cron-detail-value", value));
    };
    const data = row.detail;
    if (data !== null) {
      add(t("D523"), data.time);
      if (data.vault !== null) detail.append(el("div", "cron-detail-line", t("D1475", { vault: data.vault })));
      if (data.step !== null) add(t("D1411"), data.step);
      add(t("D1412"), data.reason);
      if (data.deniedPath !== null) add(t("D1537"), data.deniedPath);
      if (data.retries !== null) detail.append(el("div", "cron-detail-line", t("D1413", { count: data.retries })));
    }
    detail.append(list);
    const actions = el("div", "cron-detail-actions");
    const again = navAttr(button("cron-detail-btn is-primary", t("D1414")), `retry:${row.key}`);
    again.addEventListener("click", () => retry(row.taskId));
    const session = navAttr(button("cron-detail-btn", t("D1415")), `detail-session:${row.key}`);
    // 该次失败没有留下会话时无从「看过程」：与「全部任务」菜单里的打开会话同口径，置灰而不是点了没反应。
    session.disabled = row.sessionId === null;
    session.addEventListener("click", () => openSessionOf(row.taskId, row.sessionId));
    // 脚本运行没有会话，不给「看过程」。
    if (row.script) actions.append(again);
    else actions.append(again, session);
    detail.append(actions);
    return detail;
  }

  function timelineRow(row: TimelineRow, withMenu: boolean): HTMLElement {
    const wrap = el("div", "cron-row");
    wrap.setAttribute("role", "listitem");
    const main = navAttr(button("cron-row-main"), `row:${row.key}`);
    const expanded = row.action === "why" && state.detailKeys.has(row.key);
    if (row.action === "why") main.setAttribute("aria-expanded", String(expanded));
    const text = el("span", "cron-row-text");
    const line1 = el("div", "cron-row-l1", row.taskName);
    if (row.script) line1.append(el("span", "cron-tag", t("D1520")));
    const vault = vaultTag(row.vault);
    if (vault !== null) line1.append(vault);
    text.append(line1, el("div", "cron-row-l2", row.result));
    // 运行成本与补跑标记（在场时）：单独一行、可换行，不被 l2 的单行截断吃掉。
    if (row.cost !== null) text.append(metaOf(row.costParts));
    main.append(el("span", "cron-row-time", row.time), iconOf(row.kind), text);
    if (row.action !== null) {
      // 失败详情展开后主动作切成「收起」（定稿原型同一形态）；收起态读视图模型给的「看原因」。
      const label = expanded ? t("D1410") : row.actionLabel;
      main.append(el("span", "cron-row-go", `${label} →`));
      main.addEventListener("click", () => rowAction(row));
    }
    wrap.append(main);
    if (withMenu) appendMore(wrap, row.taskId, `row:${row.key}`);
    if (expanded) wrap.append(detailOf(row));
    return wrap;
  }

  function attentionRow(row: AttentionRow): HTMLElement {
    const wrap = el("div", "cron-row cron-row-attn");
    wrap.setAttribute("role", "listitem");
    const main = navAttr(button("cron-row-main"), `attn:${row.key}`);
    const text = el("span", "cron-row-text");
    text.append(el("div", "cron-row-l1", row.taskName), el("div", "cron-row-l2", row.line2));
    main.append(iconOf("wait"), text, el("span", "cron-row-go", `${row.actionLabel} →`));
    main.addEventListener("click", () => nowRun(row.taskId));
    wrap.append(main);
    appendMore(wrap, row.taskId, `attn:${row.key}`);
    return wrap;
  }

  function nextRowOf(next: NextRow): HTMLElement {
    const wrap = el("div", "cron-row cron-row-next");
    wrap.setAttribute("role", "listitem");
    const main = navAttr(button("cron-row-main"), `next:${next.taskId}`);
    const text = el("span", "cron-row-text");
    text.append(el("div", "cron-row-l1", next.line1), el("div", "cron-row-l2", next.line2));
    main.append(el("span", "cron-row-time", next.time), iconOf("next"), text);
    main.addEventListener("click", () => {
      state.tasksOpen = true;
      state.taskKeys.add(next.taskId);
      render(`task:${next.taskId}`);
    });
    wrap.append(main);
    appendMore(wrap, next.taskId, `next:${next.taskId}`);
    return wrap;
  }

  function dayRow(day: WeekDayRow): HTMLElement {
    const wrap = el("div", "cron-row");
    wrap.setAttribute("role", "listitem");
    const expanded = state.dayKeys.has(day.dateKey);
    const main = navAttr(button("cron-row-main"), `day:${day.dateKey}`);
    main.setAttribute("aria-expanded", String(expanded));
    main.append(el("span", "cron-row-time", day.label), iconOf(day.kind), el("span", "cron-row-text", day.summary));
    main.addEventListener("click", () => {
      if (expanded) state.dayKeys.delete(day.dateKey);
      else state.dayKeys.add(day.dateKey);
      render(`day:${day.dateKey}`);
    });
    wrap.append(main);
    if (expanded) {
      const sub = el("div", "cron-sub");
      sub.setAttribute("role", "list");
      for (const run of day.runs) sub.append(timelineRow(run, false));
      wrap.append(sub);
    }
    return wrap;
  }

  function taskDetailOf(row: TaskRow): HTMLElement {
    const detail = el("div", "cron-detail");
    const list = el("dl", "cron-detail-list");
    list.append(
      el("dt", "cron-detail-term", t("D1430")),
      el("dd", "cron-detail-value", row.paused ? `${row.frequency}（${t("D1378")}）` : row.frequency), // i18n-exempt: glyph（全角括号）
      el("dt", "cron-detail-term", t("D1431")),
      el("dd", "cron-detail-value", row.how),
    );
    detail.append(list);
    detail.append(el("div", "cron-detail-caption", t("D1432")));
    const recent = el("ul", "cron-recent");
    for (const run of row.runs) {
      const item = el("li", "cron-recent-item");
      const recentText = el("span", "cron-recent-text", `${t("D1423", { time: run.time })} · ${run.result}`);
      if (run.script) recentText.append(el("span", "cron-tag", t("D1520")));
      const vault = vaultTag(run.vault);
      if (vault !== null) recentText.append(vault);
      item.append(iconOf(run.kind), recentText);
      if (run.cost !== null) item.append(metaOf(run.costParts));
      recent.append(item);
    }
    detail.append(recent);
    return detail;
  }

  function taskRowOf(row: TaskRow): HTMLElement {
    const wrap = el("div", `cron-row${row.paused ? " is-paused" : ""}`);
    wrap.setAttribute("role", "listitem");
    const expanded = state.taskKeys.has(row.taskId);
    const main = navAttr(button("cron-row-main"), `task:${row.taskId}`);
    main.setAttribute("aria-expanded", String(expanded));
    const text = el("span", "cron-row-text");
    const line1 = el("div", "cron-row-l1", row.name);
    if (row.script) line1.append(el("span", "cron-tag", t("D1520")));
    if (row.paused) line1.append(el("span", "cron-tag", t("D1378")));
    const vault = vaultTag(row.vault);
    if (vault !== null) line1.append(vault);
    text.append(line1, el("div", "cron-row-l2", row.line2));
    // 目标 vault 的两句人话（未登记 / 需要确认不执行）：单独一行、可换行，不被 l2 截断。
    if (row.unregisteredHint !== null) text.append(hintOf(row.unregisteredHint));
    if (row.askTierHint !== null) text.append(hintOf(row.askTierHint));
    // 今日 token 用量（在场时）：单独一行、可换行（成本读数保留 metaOf 的 nowrap 分段）。
    if (row.todayTokens !== null) text.append(metaOf([row.todayTokens]));
    main.append(iconOf(row.paused ? "off" : "next"), text);
    main.addEventListener("click", () => {
      if (expanded) state.taskKeys.delete(row.taskId);
      else state.taskKeys.add(row.taskId);
      render(`task:${row.taskId}`);
    });
    wrap.append(main);
    appendMore(wrap, row.taskId, `task:${row.taskId}`);
    if (expanded) wrap.append(taskDetailOf(row));
    return wrap;
  }

  /** 面板的一个区块（`data-section` 供场景与读屏定位；视觉不依赖它）。 */
  function section(key: string, label: string): HTMLElement {
    const wrap = el("div", "cron-section");
    wrap.dataset.section = key;
    if (label !== "") wrap.append(el("div", "cron-section-head", label));
    return wrap;
  }

  function toggleButton(key: "week" | "tasks", label: string, expanded: boolean): HTMLButtonElement {
    const node = navAttr(button("cron-toggle"), `toggle:${key}`);
    node.setAttribute("aria-expanded", String(expanded));
    node.append(el("span", "cron-caret", "›"), el("span", "cron-toggle-label", label));
    node.addEventListener("click", () => {
      if (key === "week") state.weekOpen = !state.weekOpen;
      else state.tasksOpen = !state.tasksOpen;
      render(`toggle:${key}`);
    });
    return node;
  }

  function render(focusKey: string | null = null): void {
    const model: CronPanelModel = buildPanelModel(
      {
        has_tasks: tasks.length > 0,
        failed_count: counts.failed,
        pending_count: counts.pending,
        runs_max: runsMax,
        tasks,
      },
      Date.now(),
    );
    summary.textContent = model.summary;
    body.replaceChildren();
    if (model.attention.length > 0) {
      const attn = section("attention", t("D1399"));
      attn.classList.add("cron-attn");
      attn.setAttribute("role", "list");
      for (const row of model.attention) attn.append(attentionRow(row));
      body.append(attn);
    }
    const today = section("today", t("D1400"));
    today.setAttribute("role", "list");
    for (const row of model.today) today.append(timelineRow(row, true));
    if (model.next !== null) today.append(nextRowOf(model.next));
    else today.append(el("div", "cron-quiet", t("D1398")));
    body.append(today);

    const week = section("week", "");
    week.append(toggleButton("week", t("D1401"), state.weekOpen));
    if (state.weekOpen) {
      const sub = el("div", "cron-sub");
      sub.setAttribute("role", "list");
      for (const day of model.week) sub.append(dayRow(day));
      week.append(sub);
      if (model.retentionHint !== null) week.append(el("div", "cron-quiet", model.retentionHint));
    }
    body.append(week);

    const all = section("tasks", "");
    all.append(toggleButton("tasks", t("D1402", { count: model.tasks.length }), state.tasksOpen));
    if (state.tasksOpen) {
      const sub = el("div", "cron-sub");
      sub.setAttribute("role", "list");
      for (const row of model.tasks) sub.append(taskRowOf(row));
      all.append(sub);
    }
    body.append(all);

    if (focusKey !== null && !focusByKey(focusKey)) focusFirst();
  }

  // ── 指示钮与开合 ────────────────────────────────────────────────────────

  function applyIndicator(payload: {
    has_tasks: boolean;
    failed_count: number;
    pending_count: number;
  }): void {
    counts.failed = payload.failed_count;
    counts.pending = payload.pending_count;
    const view = cronIndicatorView({
      hasTasks: payload.has_tasks,
      failedCount: payload.failed_count,
      pendingCount: payload.pending_count,
    });
    trigger.hidden = view.hidden;
    trigger.title = view.title;
    trigger.setAttribute("aria-label", view.title);
    trigger.dataset.state = view.state;
    const badge = trigger.querySelector<HTMLElement>(".modeline-cron-badge");
    if (badge !== null) badge.textContent = view.badge;
    // 无任务 ⇒ 指示钮隐藏，浮层随之关闭，不残留陈旧面板。
    if (view.hidden) close();
    deps.onIndicatorChange?.();
  }

  function handleEscape(): void {
    // 层栈的关层实现会在本函数返回后把这一层摘掉（`closeLayer` 的 finally），因此只收内层
    // （菜单 / 失败详情 / 任务详情）时要在下一个微任务里把面板层重新登记回去，否则第二次
    // Escape 就找不到层、面板关不掉。
    const rearm = (): void => {
      queueMicrotask(() => {
        if (open) registerEscapeLayer("cron-popover", handleEscape);
      });
    };
    if (state.menuKey !== null) {
      const key = `more:${state.menuKey}`;
      state.menuKey = null;
      render(key);
      rearm();
      return;
    }
    if (state.detailKeys.size > 0) {
      const key = [...state.detailKeys].pop() ?? null;
      state.detailKeys.clear();
      render(key === null ? null : `row:${key}`);
      rearm();
      return;
    }
    if (state.taskKeys.size > 0) {
      const key = [...state.taskKeys].pop() ?? null;
      state.taskKeys.clear();
      render(key === null ? null : `task:${key}`);
      rearm();
      return;
    }
    close();
  }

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

  async function refresh(): Promise<void> {
    try {
      const data = (await invoke("cron_list")) as CronListResponse;
      tasks = data.tasks;
      runsMax = data.runs_max;
      applyIndicator(data);
    } catch {
      // 后端不可用（启动早期 / 无后端）：不留陈旧面板，指示钮读数由 `cron:state` 事件维持。
      tasks = [];
    }
    render(focusKeyOf(document.activeElement));
  }

  function show(): void {
    if (open) return;
    popover.showPopover();
    open = true;
    trigger.setAttribute("aria-expanded", "true");
    registerEscapeLayer("cron-popover", handleEscape);
    void refresh().then(() => focusFirst());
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
  // ↑ / ↓ 在面板内的可聚焦行之间移动（Tab 仍按 DOM 序）。
  popover.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...popover.querySelectorAll<HTMLButtonElement>("[data-nav]")].filter(
      (node) => !node.disabled,
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "ArrowDown" ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
    items[index < 0 ? 0 : next].focus();
    event.preventDefault();
  });

  onRelabel(() => {
    title.textContent = t("D1374");
    if (open) render(focusKeyOf(document.activeElement));
  });

  // 后端推送读数（任务集 / 运行记录变化时）；任务表不在载荷里，面板开着时才重取全量。
  void listen<{ has_tasks: boolean; failed_count: number; pending_count: number }>(
    "cron:state",
    (event) => {
      applyIndicator(event.payload);
      if (open) void refresh();
    },
  ).catch(() => {});

  function openAllTasks(): void {
    state.tasksOpen = true;
    if (open) {
      void refresh();
      return;
    }
    show();
  }

  return { refresh, close, open: show, openAllTasks, isOpen: () => open };
}
