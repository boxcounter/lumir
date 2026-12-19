// 文件内搜索（M139）——编辑器侧的搜索能力与搜索 panel。
//
// 能力底座取 @codemirror/search 的官方扩展：搜索状态（`search()` 装的 searchState）、
// 全匹配高亮（官方 searchHighlighter，`cm-searchMatch` / `cm-searchMatch-selected`）、
// 上一个 / 下一个（`findNext` / `findPrevious`）、大小写与整词口径（`SearchQuery`）全部由
// 官方实现承担，本模块只做三件事：
//   1. 经官方扩展点 `SearchConfig.createPanel` 重制 panel UI（editorial 语言，样式在
//      src/search-panel.css）：官方 panel 没有**匹配计数**——官方的 DOM 是一排「输入框 +
//      按钮 + 复选框」平铺，既拿不到计数也没法按排版基线排版。能力留官方，界面归我们。
//   2. 把 ⌘F 交给 keys.ts 的统一键位层（`app.search-open`，global 作用域），
//      命令实现在装配层 main.ts。
//   3. 关闭时把焦点交还编辑器（`closeSearch`）。
//
// 本版能力集（change add-in-file-replace-dec19，R1–R4 已裁决）：查找 / 全匹配高亮 / 上一个 /
// 下一个 / 大小写切换 / 匹配计数 / 单次替换 / 全部替换。替换是面板第二行的字面替换（与查找
// 共用同一个 SearchQuery、同一份大小写开关），不是官方 replace* 命令的入口；事务算定与
// 撤销隔离见下面的 planReplaceOne / planReplaceAll。不做正则 / 整词 / 仅选区。
//
// 键位口径：⌘F 走统一键位层（keys.ts 的 KEY_BINDINGS，M139 条目）。panel 自己的关闭键
// （Escape / ⌃G）与输入框内的 Enter / ⇧Enter 由本模块的 DOM 监听就地消费，**不进键位表**——
// 理由与 M133 键位面板同一套：统一表里一个 token 只能有一条绑定，而 Escape 已被
// editor.widget-escape（带 when 条件）占用。两条路径不会互相遮蔽：panel 打开时焦点在 panel 里，
// 而 editor 作用域的判定是「事件目标在 contentDOM 内」，那条绑定因此不命中；本模块的监听挂在
// panel 根上，靠 DOM 事件顺序先于 window 上的分发器消费（分发器对 defaultPrevented 让路）。
//
// 已知边界（如实记录，不在本 mission 修）：
// - 高亮只看视口：官方 searchHighlighter 按 `view.visibleRanges` 出装饰，视口外的匹配不画
//   （计数仍是全文档的）。
// - live preview 下匹配落在被 widget 替换掉的源码上时不会有可见高亮（替换装饰盖住了 mark），
//   `findNext` 仍会把选区移过去；具体行为见 completion report。

import type { ChangeSpec, EditorState, Extension, TransactionSpec } from "@codemirror/state";
import { EditorSelection } from "@codemirror/state";
import { t } from "./copy";
import { EditorView } from "@codemirror/view";
import type { Panel, ViewUpdate } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  search,
  searchPanelOpen,
  setSearchQuery,
} from "@codemirror/search";
import { keyToken } from "./keys";
import { bindImeLifecycle, imeEnterAdmission } from "./ime-keys";
import { escapeRouter, registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { focusPreservingReadingPosition } from "./scroll-position-view";

/** 计数上限：与官方 selectMatches / 高亮器同一量级（1000）。超过就只报下界（显示 1000+），
 *  不为一篇超大文档的精确计数拖住每次按键。 */
const MATCH_COUNT_LIMIT = 1000;

interface MatchTally {
  /** 当前选区落在第几个匹配上（0 起）；选区不在任何匹配上时 -1。 */
  index: number;
  total: number;
  /** 达到 MATCH_COUNT_LIMIT：total 是下界。 */
  capped: boolean;
}

const EMPTY_TALLY: MatchTally = { index: -1, total: 0, capped: false };

/** 全文档匹配计数 + 当前匹配序号。查询非法（空 / 正则写错）时返回空计数。 */
export function tallyMatches(state: EditorState, query: SearchQuery): MatchTally {
  if (!query.valid) return EMPTY_TALLY;
  const selection = state.selection.main;
  const cursor = query.getCursor(state.doc);
  let index = -1;
  let total = 0;
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    if (index < 0 && step.value.from === selection.from && step.value.to === selection.to) index = total;
    total += 1;
    if (total >= MATCH_COUNT_LIMIT) return { index, total, capped: true };
  }
  return { index, total, capped: false };
}

/** 面板里的计数文案：`当前/总数`；未选中任何匹配时「0/总数」；超过上限报下界。 */
function tallyLabel(tally: MatchTally): string {
  if (tally.capped) return t("D72.2", { total: tally.total });
  return t("D72.1", { current: tally.index < 0 ? 0 : tally.index + 1, total: tally.total });
}

interface MatchSpan {
  from: number;
  to: number;
}

function spanOf(match: { from: number; to: number }): MatchSpan {
  return { from: match.from, to: match.to };
}

/** 查询在 state.doc 上的第一处匹配（范围 [from, to)），没有则 null。 */
function firstMatch(state: EditorState, query: SearchQuery, from: number, to: number = state.doc.length): MatchSpan | null {
  if (!query.valid || from > to) return null;
  const step = query.getCursor(state.doc, from, to).next();
  return step.done ? null : spanOf(step.value);
}

/** 「当前匹配」的判据与 tallyMatches 同源：主选区恰等于一个匹配时返回它，否则 null。 */
function currentMatch(state: EditorState, query: SearchQuery): MatchSpan | null {
  if (!query.valid) return null;
  const selection = state.selection.main;
  for (let cursor = query.getCursor(state.doc), step = cursor.next(); !step.done; step = cursor.next()) {
    if (step.value.from === selection.from && step.value.to === selection.to) return spanOf(step.value);
  }
  return null;
}

/** 单次「替换」的事务算定（纯函数）：按当前 state 当场算定替换区间与替换后的选区。
 *
 *  - 「当前匹配」= 主选区恰等于一个匹配；否则按「下一个」的口径（从选区末尾往后找，含环绕）
 *    直接替换第一处匹配（节点 1 裁决 R3），不会先只选中。
 *  - 替换串按字面插入（直接作为 changes.insert，不走 `$` 模板 / 正则）。
 *  - 替换后选区移到替换文本末尾之后的下一处匹配；先向文档尾找，再环绕到替换区间之前——
 *    不从替换文本起点重扫，所以 `a` → `aa` 不会命中刚插入的 `a`。
 *  - 只读 / 查询无效 / 无匹配时返回 null（动作入口直接早退，不产生事务）。
 */
export function planReplaceOne(state: EditorState, query: SearchQuery): TransactionSpec | null {
  if (state.readOnly || !query.valid) return null;
  const selection = state.selection.main;
  let target = currentMatch(state, query);
  if (target === null) {
    target = firstMatch(state, query, selection.to) ?? firstMatch(state, query, 0);
  }
  if (target === null) return null;
  const changes: ChangeSpec = { from: target.from, to: target.to, insert: query.replace };
  // 在替换前 state 的一次 update 里算出新文档（不 dispatch），下一处的偏移不跨事件缓存。
  const after = state.update({ changes }).state;
  const end = target.from + query.replace.length;
  const next = firstMatch(after, query, end) ?? firstMatch(after, query, 0, target.from);
  return {
    changes,
    selection: next === null ? EditorSelection.cursor(end) : EditorSelection.single(next.from, next.to),
    userEvent: "input.replace",
    annotations: [isolateHistory.of("full")],
  };
}

/** 「全部替换」的事务算定（纯函数）：一次收集全文档全部非重叠匹配（不受 1000 显示上限截断），
 *  在同一份替换前文档上一次算定 changes；空查询 / 无匹配 / 只读时返回 null。空替换串 = 删除。 */
export function planReplaceAll(state: EditorState, query: SearchQuery): TransactionSpec | null {
  if (state.readOnly || !query.valid) return null;
  const changes: ChangeSpec[] = [];
  for (let cursor = query.getCursor(state.doc), step = cursor.next(); !step.done; step = cursor.next()) {
    changes.push({ from: step.value.from, to: step.value.to, insert: query.replace });
  }
  if (changes.length === 0) return null;
  return {
    changes,
    userEvent: "input.replace.all",
    annotations: [isolateHistory.of("full")],
  };
}

/** 「替换」动作：只改面板绑定的这个 view 的缓冲区，单事务 / 单撤销步（isolateHistory full）。 */
export function replaceOne(view: EditorView): boolean {
  const spec = planReplaceOne(view.state, getSearchQuery(view.state));
  if (spec === null) return false;
  view.dispatch(spec);
  return true;
}

/** 「全部替换」动作：一次事务改全文档所有匹配（不受视口 / 选区 / 1000 计数上限限制）。 */
export function replaceAll(view: EditorView): boolean {
  const spec = planReplaceAll(view.state, getSearchQuery(view.state));
  if (spec === null) return false;
  view.dispatch(spec);
  return true;
}

/**
 * 搜索 panel（editorial 语言）：一行 bar，左侧「查找」+ 输入框，右侧计数 + 上一个/下一个 +
 * 大小写开关 + 关闭。官方 `openSearchPanel` / `closeSearchPanel` 靠 `[main-field]` 属性找主
 * 输入框（打开态再按 ⌘F 会把焦点与选区移回它），故该属性是面板与官方流程的接口，不可省。
 */
class LumirSearchPanel implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  private readonly view: EditorView;
  private readonly input: HTMLInputElement;
  private readonly replaceInput: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly stepPrev: HTMLButtonElement;
  private readonly stepNext: HTMLButtonElement;
  private readonly caseToggle: HTMLButtonElement;
  private readonly replaceButton: HTMLButtonElement;
  private readonly replaceAllButton: HTMLButtonElement;
  /** 就地键的 IME 准入（组合期 + WebKit end-first 确认窗），与契约 T4 同一份实现。 */
  private readonly ime = imeEnterAdmission();
  /** 上一次同步过的 state：panel 的 update 在每次视图更新都会来，用 state 同一性挡掉
   *  与查询/文档/选区无关的更新（纯视口变化），省掉一次全文档扫描。 */
  private lastState: EditorState | null = null;

  constructor(view: EditorView) {
    this.view = view;
    this.dom = document.createElement("div");
    this.dom.className = "lumir-search";

    // 第一行：查找（既有七件套，一个都不动）。[main-field] 只能留在查找输入框上——官方
    // openSearchPanel 靠它找回焦点，既有验收场景 892 也用 .lumir-search-input 定位它。
    const findRow = document.createElement("div");
    findRow.className = "lumir-search-row";

    const label = document.createElement("span");
    label.className = "lumir-search-label";
    label.textContent = t("D68");

    const input = document.createElement("input");
    input.type = "text";
    input.className = "lumir-search-input";
    input.setAttribute("main-field", "true");
    input.setAttribute("aria-label", t("D68"));
    input.spellcheck = false;
    input.autocomplete = "off";
    this.input = input;

    const count = document.createElement("span");
    count.className = "lumir-search-count";
    // 计数是随查询变化的活信息，读屏应播报（视觉上是 bar 右侧的数字）。
    count.setAttribute("aria-live", "polite");
    this.count = count;

    this.stepPrev = this.makeButton(t("D69.1"), "lumir-search-button", () => findPrevious(this.view));
    this.stepNext = this.makeButton(t("D69.2"), "lumir-search-button", () => findNext(this.view));
    this.caseToggle = this.makeButton("Aa", "lumir-search-button lumir-search-case", () => this.toggleCase());
    this.caseToggle.setAttribute("aria-label", t("D70"));
    const close = this.makeButton("×", "lumir-search-button lumir-search-close", () => closeSearch(this.view));
    close.setAttribute("aria-label", t("D71"));

    findRow.append(label, input, count, this.stepPrev, this.stepNext, this.caseToggle, close);

    // 第二行：替换（面板打开即显示，节点 1 裁决 R2）。替换输入框用独立类名，MUST NOT 让
    // .lumir-search-input 同时命中两个 input（892 / 881 与 mount() 的 input.select() 都靠它）。
    const replaceRow = document.createElement("div");
    replaceRow.className = "lumir-search-row lumir-search-replace-row";

    const replaceLabel = document.createElement("span");
    // 与查找标签同款样式的独立类名：既有 `.lumir-search-label` 单元素定位（search-panel 场景）
    // 不能被第二行的标签打破。
    replaceLabel.className = "lumir-search-replace-label";
    replaceLabel.textContent = t("D1358");

    const replaceInput = document.createElement("input");
    replaceInput.type = "text";
    replaceInput.className = "lumir-search-replace-input";
    replaceInput.setAttribute("aria-label", t("D1360"));
    replaceInput.spellcheck = false;
    replaceInput.autocomplete = "off";
    this.replaceInput = replaceInput;

    this.replaceButton = this.makeButton(t("D1358"), "lumir-search-button lumir-search-replace", () => {
      replaceOne(this.view);
    });
    this.replaceAllButton = this.makeButton(t("D1359"), "lumir-search-button lumir-search-replace-all", () => {
      replaceAll(this.view);
    });
    const replaceActions = document.createElement("div");
    replaceActions.className = "lumir-search-replace-actions";
    replaceActions.append(this.replaceButton, this.replaceAllButton);
    replaceRow.append(replaceLabel, replaceInput, replaceActions);

    this.dom.append(findRow, replaceRow);

    input.addEventListener("input", () => this.commit());
    replaceInput.addEventListener("input", () => this.commit());
    bindImeLifecycle(input, this.ime);
    bindImeLifecycle(replaceInput, this.ime);
    // 关闭键与 Enter 就地消费，不进键位表（理由见文件头）。preventDefault 让 window 上的
    // 分发器让路；不 stopPropagation——那会变成第二条键位路径的雏形。
    this.dom.addEventListener("keydown", (event) => this.onKeydown(event));

    this.sync(view.state);
  }

  /** 面板内的按钮：统一「按下不动焦点」——鼠标点击不该把焦点从输入框带走（键盘流不断），
   *  键盘 Tab 到按钮时仍走原生激活路径（mousedown 不拦）。 */
  private makeButton(text: string, className: string, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", run);
    return button;
  }

  mount(): void {
    this.input.focus();
    this.input.select();
  }

  update(update: ViewUpdate): void {
    if (update.state === this.lastState) return;
    this.sync(update.state);
  }

  /** 把 DOM 与 state 对齐（state 是唯一事实源：外部 setSearchQuery 也能改口径）。 */
  private sync(state: EditorState): void {
    this.lastState = state;
    const query = getSearchQuery(state);
    // 只在真的不同才赋值：写入 value 会把光标推到末尾（输入中会跳）。
    if (this.input.value !== query.search) this.input.value = query.search;
    if (this.replaceInput.value !== query.replace) this.replaceInput.value = query.replace;
    const tally = tallyMatches(state, query);
    const label = tallyLabel(tally);
    if (this.count.textContent !== label) this.count.textContent = label;
    this.count.classList.toggle("is-empty", query.valid && tally.total === 0);
    const empty = tally.total === 0;
    this.stepPrev.disabled = empty;
    this.stepNext.disabled = empty;
    const replaceDisabled = state.readOnly || !query.valid || empty;
    this.replaceButton.disabled = replaceDisabled;
    this.replaceAllButton.disabled = replaceDisabled;
    this.replaceButton.setAttribute("aria-disabled", String(replaceDisabled));
    this.replaceAllButton.setAttribute("aria-disabled", String(replaceDisabled));
    this.caseToggle.classList.toggle("is-on", query.caseSensitive);
    this.caseToggle.setAttribute("aria-pressed", String(query.caseSensitive));
  }

  /** 输入框内容 → 搜索查询（与官方 panel 同一时机：input 事件即提交，不等回车）。 */
  private commit(): void {
    const current = getSearchQuery(this.view.state);
    const next = new SearchQuery({
      search: this.input.value,
      caseSensitive: current.caseSensitive,
      literal: current.literal,
      regexp: current.regexp,
      replace: this.replaceInput.value,
      wholeWord: current.wholeWord,
      test: current.test,
    });
    if (next.eq(current)) return;
    this.view.dispatch({ effects: setSearchQuery.of(next) });
  }

  private toggleCase(): void {
    const current = getSearchQuery(this.view.state);
    this.view.dispatch({
      effects: setSearchQuery.of(new SearchQuery({
        search: current.search,
        caseSensitive: !current.caseSensitive,
        literal: current.literal,
        regexp: current.regexp,
        replace: current.replace,
        wholeWord: current.wholeWord,
        test: current.test,
      })),
    });
  }

  private onKeydown(event: KeyboardEvent): void {
    // IME 准入先于一切就地分支（合同 docs/specs/text-input-faces.md 的 T4）：组合期与
    // compositionend 后确认窗内的无修饰 Enter 归输入法——不关闭、不导航、不 preventDefault。
    if (this.ime.blocks(event)) return;
    // Escape 归**窗口级兜底同一个** `escapeRouter.handle`（change fix-escape-overlay-close-oct24）：
    // 按层的打开序关**栈顶**（不持焦的 hover 提示可以后开在下层之上），关闭实现是该层登记时的
    // 既有 close；准入（无修饰才关、组合期让路、已消费让路）也只有那一份。本处理器的 ⇧/⌘/⌃/⌥+Escape
    // 与组合期判断与窗口级兜底同源，MUST NOT 在这里再判一次「是不是关闭意图」。
    // ⌃G 同一路：统一导航合同里 Esc ≡ ⌃G（同一层栈、同一准入、同一关闭函数 closeSearch），本文件不再有
    // 就地的 ⌃G 判断。
    if (escapeRouter.handle(event)) return;
    const token = keyToken(event);
    if (token === null) return;
    // 模态面板的 Tab 循环（keymap-commands 的「浮层的统一导航合同」/ 登记名 search）：
    // 按 DOM 顺序遍历查找框、替换框、各个按钮与关闭钮，首尾相接不落到正文。禁用钮自然跳过。
    if (token === "Tab" || token === "Shift-Tab") {
      event.preventDefault();
      this.moveFocus(token === "Shift-Tab");
      return;
    }
    if (event.target === this.input) {
      // 查找框：Enter / ⇧Enter = 下一个 / 上一个（既有语义不变）。
      if (token === "Enter") {
        event.preventDefault();
        findNext(this.view);
      } else if (token === "Shift-Enter") {
        event.preventDefault();
        findPrevious(this.view);
      }
    } else if (event.target === this.replaceInput) {
      // 替换框：Enter = 单次「替换」，⇧Enter = 上一个匹配（与查找同向导航）。
      if (token === "Enter") {
        event.preventDefault();
        replaceOne(this.view);
      } else if (token === "Shift-Enter") {
        event.preventDefault();
        findPrevious(this.view);
      }
    }
    // 按钮聚焦：不拦，让原生激活（click）生效。
  }

  /** 面板内 Tab / ⇧Tab 的焦点循环：按 DOM 中的原生顺序，过滤禁用控件。 */
  private moveFocus(backward: boolean): void {
    const stops = Array.from(this.dom.querySelectorAll<HTMLElement>("input, button")).filter(
      (node) => !(node as HTMLButtonElement).disabled && node.tabIndex >= 0,
    );
    if (stops.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const index = active === null ? -1 : stops.indexOf(active);
    const next = index < 0 ? (backward ? stops.length - 1 : 0) : (index + (backward ? -1 : 1) + stops.length) % stops.length;
    stops[next]?.focus();
  }
}

/** 编辑器扩展：装官方搜索能力 + 我们的 panel（top 位置，样式见 src/search-panel.css）。 */
export function lumirSearch(): Extension {
  return search({ top: true, createPanel: (view) => new LumirSearchPanel(view) });
}

/** 把一个 SearchQuery 的 replace 换成指定值（其余字段原样保留）。 */
function withReplace(query: SearchQuery, replace: string): SearchQuery {
  if (query.replace === replace) return query;
  return new SearchQuery({
    search: query.search,
    caseSensitive: query.caseSensitive,
    literal: query.literal,
    regexp: query.regexp,
    replace,
    wholeWord: query.wholeWord,
    test: query.test,
  });
}

/** ⌘F 入口（keys.ts 的 app.search-open）：打开 panel，已打开则把焦点与选区移回输入框。 */
export function openSearch(view: EditorView): void {
  // 官方 openSearchPanel 在「面板已开 / 重开」时会用 defaultQuery 按当前选区重算查询，
  // 那个 SearchQuery 不带 replace 字段 → 会把替换串清空。替换串是本编辑视图 state 里
  // 的一部分（关闭 / 重新打开不丢），这里在官方流程之后把 replace 原样补回。
  const preservedReplace = getSearchQuery(view.state).replace;
  openSearchPanel(view);
  const current = getSearchQuery(view.state);
  if (current.replace !== preservedReplace) {
    view.dispatch({ effects: setSearchQuery.of(withReplace(current, preservedReplace)) });
  }
  // 层栈登记与开合同源（change fix-escape-overlay-close-oct24）：关闭那一侧的注销在
  // closeSearch——Esc / ⌃G / × 三条关闭路径都经过它。
  registerEscapeLayer("search", () => closeSearch(view), "popup", "editor");
}

/** 替换输入框（面板第二行）。必须等面板 DOM 已在 view.dom 里之后调用。 */
function focusReplaceInput(view: EditorView): void {
  const input = view.dom.querySelector<HTMLInputElement>(".lumir-search-replace-input");
  if (input === null) return;
  input.focus();
  input.select();
}

/** ⌥⌘F 入口（app.search-replace-open）：打开同一个搜索面板并把焦点与选区交给替换输入框。
 *  面板已打开时只把焦点移回替换输入框——不重开面板、不重算搜索状态（共享同一份查找 /
 *  替换状态，包括替换串）。 */
export function openSearchReplace(view: EditorView): void {
  if (!searchPanelOpen(view.state)) openSearch(view);
  focusReplaceInput(view);
}

/** 关闭 panel 并把焦点交还编辑器（Esc / ⌃G / × 的落点）。
 *
 *  交还焦点走 `focusPreservingReadingPosition`（M280 收口）：把焦点放进编辑器是浏览器接管的
 *  视口动作，裸 `view.focus()` 会把视口拽回光标处——搜索期间视口通常已经离开光标（`findNext`
 *  跳远、用户滚着读），那一拍就是「关掉搜索，正文自己跳走」。
 *  （条款见 docs/design-parity-contract/overlay-close-reading-position.md。） */
function closeSearch(view: EditorView): void {
  if (!searchPanelOpen(view.state)) return;
  unregisterEscapeLayer("search");
  // 先交焦点再关：官方 closeSearchPanel 只在「焦点在 panel 内」时才还原焦点，这里显式
  // 还原，把「Esc 之后手不离键盘继续编辑」变成不依赖时序的保证。
  focusPreservingReadingPosition(view);
  closeSearchPanel(view);
}
