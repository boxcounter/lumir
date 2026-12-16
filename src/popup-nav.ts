// 浮层的统一导航合同的共用实现（change propose-popup-nav-contract-dec11；合同正文在
// `keymap-commands` 的「浮层的统一导航合同」，登记表在 `src/popup-registry.ts`）。
//
// 为什么是一个模块：此前 8 个浮层各写一份游标移动与按键识别（quick-open / tabs / tree-menu / toc /
// vault-switcher / bindings-panel / skill-menu / link-suggest），口径恰好一致只是巧合；下一次新增浮层或
// 改一处口径，没有任何东西保证其余几处同步（REVIEW.md「同一语义两处真源」条）。本模块把**可共用的三件事**
// 收成唯一一份，并由登记表单测（tests/unit/popup-nav-registry.test.ts）强制「登记为持焦列表类 / 候选类的
// 模块必须引用本模块、不得手写 `Ctrl-N` / `Ctrl-P`」：
//
//   1. `popupNavIntent`：键 → 意图（next / prev / accept），**含组合期准入**。`↑` ≡ `⌃P`、`↓` ≡ `⌃N`，
//      只认无修饰的方向键与只带 Ctrl 的 N / P（`⌃⇧N` 是 composer 的扩选，`⌘N` / `⌥↓` 归别处）。组合期
//      （`isComposing` 或 `keyCode === 229`）整组让路——对没有输入框的菜单同样生效（调同一个
//      `isImeKeydown`，不另写一份）。
//   2. `moveCursor`：唯一的游标移动：到端钳制、不环绕（Emacs 的 C-n 在末行停止；与 selector-contract C7
//      一致）；被禁用项跳过；空列表 -1。
//   3. `bindPopupNav`：DOM 浮层的 keydown 装配。顺序固定：输入法确认窗 → 组合期 → 浮层前置 → 层栈
//      （`Esc` 与 `⌃G` 都经 `escapeRouter.handle`）→ 导航键 → 浮层自有键。候选类没有自己的 keydown
//      宿主（键经 `editor.cursor-up/down` 到达），只复用前两件。
//
// 第四件（change popup-nav-pointer-cursor-dec16）：**指针接管游标**。列表里只有一个标记（游标）：指针真实移动
// （坐标变化的 `mousemove`）把游标移到指针所在行，静止指针不夺游标。判据（`pointerCoordsChanged` / `pointerMoved`）与
// 装配（`bindPopupPointer`，`bindPopupNav` 的 `pointerTarget` 字段内部调它）只此一份；浮层只声明「事件目标 → 行下标」。
//
// 这些键 MUST NOT 进 `KEY_BINDINGS`（「一个 token 一条绑定」不变量不动）：它们由本模块在浮层就地消费。
//
// 零 DOM 的核心（前两件）可在单测环境直接跑；`bindPopupNav` 与 `bindFocusLeave` 只依赖
// `addEventListener` 的结构，单测用替身宿主。

import { escapeRouter, type EscapeRouter } from "./escape-router";
import { isImeKeydown, type ImeKeydownLike } from "./ime-keys";
import { keyToken, type KeyEventLike } from "./keys";

/** 导航意图：移动到下一项 / 上一项、执行游标项的主动作。 */
export type PopupNavIntent = "next" | "prev" | "accept";

/** 意图判定读到的键事件形状（`KeyboardEvent` 满足它；单测用字面量构造）。 */
export type PopupNavKeyEvent = KeyEventLike & ImeKeydownLike;

/**
 * 键 → 导航意图。组合期（`isComposing` 为真或 `keyCode === 229`）→ `null`；带 ⇧ ⌘ ⌥ 的同名键 → `null`
 *（走 `keyToken` 的规范化：`⌃⇧N` 的 token 是 `Ctrl-Shift-N`，不命中）；`↓` / `⌃N` → next，
 * `↑` / `⌃P` → prev，无修饰 `Enter` → accept。
 *
 * `Esc` 与 `⌃G` 不在这里：它们归层栈（`escapeRouter.handle`，同一份准入）。
 */
export function popupNavIntent(event: PopupNavKeyEvent): PopupNavIntent | null {
  if (isImeKeydown(event)) return null;
  switch (keyToken(event)) {
    case "ArrowDown":
    case "Ctrl-N":
      return "next";
    case "ArrowUp":
    case "Ctrl-P":
      return "prev";
    case "Enter":
      return "accept";
    default:
      return null;
  }
}

/**
 * 唯一的游标移动。**行为以迁移前各浮层的读数为准**（评审 r1 P3-3，design §3「迁入不改变可见行为」）。
 *
 * - 到端**钳制**，不环绕；`enabled(i) === false` 的项被跳过；沿方向找不到可用项时留在原位；
 * - 空列表返回 -1；
 * - 没有游标（`current` 越界，或当前项被禁用）：缺省 `entry: "first"`——两个方向都落**首个可用项**
 *   （迁移前 quick-open 无高亮行时 ↑ 落首行、link-suggest 当前项被禁用时取首个可用项）；
 *   `entry: "directional"`——↓ 取首个、↑ 取最后一个可用项（键位面板初始 -1 的原口径，唯一的使用方）；
 *   全部禁用则原样返回 `current`。
 */
export function moveCursor(
  count: number,
  current: number,
  delta: 1 | -1,
  enabled?: (index: number) => boolean,
  entry: "first" | "directional" = "first",
): number {
  if (count <= 0) return -1;
  const usable = (index: number): boolean => enabled === undefined || enabled(index);
  // 没有游标：越界，或当前项被禁用（等同没有——迁移前 link-suggest 在这种情形一律落首个可用项）。
  const hasCursor = current >= 0 && current < count && usable(current);
  const enteringBackward = !hasCursor && entry === "directional" && delta < 0;
  let index = hasCursor ? current + delta : enteringBackward ? count - 1 : 0;
  const step = hasCursor ? delta : enteringBackward ? -1 : 1;
  for (; index >= 0 && index < count; index += step) {
    if (usable(index)) return index;
  }
  return current;
}

/**
 * 「Ctrl+N / Ctrl+P 家族」：只带 Ctrl（⇧ 可有）的 N / P。它们在编辑器与 composer 里是行移动 / 扩选
 * （`⌃⇧N` 是扩选），候选类在**不把它们当导航消费**时要据此收口——这里是唯一的识别点，浮层模块
 * MUST NOT 自己写 `key === "n"`。
 */
export function isCtrlLineKey(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">): boolean {
  if (!event.ctrlKey || event.metaKey || event.altKey) return false;
  const key = event.key.toLowerCase();
  return key === "n" || key === "p";
}

/** `bindPopupNav` 的浮层侧声明。 */
export interface PopupNavSpec {
  /** 项数。 */
  count(): number;
  /** 当前游标（-1 = 没有）。 */
  cursor(): number;
  /** 把游标放到 index：标记模式改 `is-active` / aria；焦点模式 `items[i].focus()`。只在游标真的变了才调。 */
  setCursor(index: number): void;
  /** `Enter`：执行游标项的登记主动作。返回 `false` = 这一拍没有消费（不 `preventDefault`）。 */
  accept(index: number): boolean | void;
  /** 被禁用的项被 `moveCursor` 跳过。 */
  enabled?(index: number): boolean;
  /**
   * 带输入框的浮层的 IME 确认窗（`imeEnterAdmission().blocks`）：返回 true = 这一拍归输入法。
   * 它是有状态的，所以**每一拍**都会被调用（先于本模块自己的组合期判断）。
   */
  blocks?(event: KeyboardEvent): boolean;
  /**
   * 先于层栈运行的就地前置（vault 切换器的确认态：「第一次 Esc / ⌃G 只撤确认」）。返回 true = 整拍到此为止。
   * 调用方 MUST 自己处理 `preventDefault`。
   */
  preempt?(event: KeyboardEvent): boolean;
  /** 导航键移动游标之前调用（vault 切换器：移动游标先取消确认态，取消会改游标）。 */
  beforeMove?(): void;
  /**
   * 指针接管游标（change popup-nav-pointer-cursor-dec16）：事件目标 → 当前游标空间的行下标，不在任何可接管行上（空白 /
   * 分隔线 / 标题 / 输入框 / 提示行）返回 `null`。声明了它，`bindPopupNav` 才给 host 挂 `mousemove`；坐标比较、同坐标忽略、
   * 与当前游标相同时无操作、`beforeMove` → `setCursor` 的顺序全在 helper 里，浮层 MUST NOT 另写行级 mousemove /
   * mouseenter / mouseover 改游标。`enabled(i) === false` 的行同样不接管；vault 的 `aria-disabled` 失效行属游标空间，照常接管。
   */
  pointerTarget?(target: EventTarget | null): number | null;
  /** 浮层自有键（`Delete` / `Backspace` / `Tab` 等），在导航键之后运行；返回 true = 已处理，本模块代为 `preventDefault`。 */
  extra?(event: KeyboardEvent, token: string): boolean;
}

/** `bindPopupNav` 需要的宿主形状（`HTMLElement` 满足；单测用替身）。 */
export type PopupNavHost = Pick<EventTarget, "addEventListener" | "removeEventListener">;

// ---------------------------------------------------------------------------
// 指针接管游标
// ---------------------------------------------------------------------------

/**
 * 「指针真实移动」的坐标判据（唯一一份）：`clientX` / `clientY` 相对上一次已知坐标有变化。没有上一次坐标（null）算变化
 *（harness Skill 候选既有的口径，行为逐字不变）。`mouseenter` / `mouseover` 以及坐标没变的 `mousemove` 都不是真实移动：
 * WKWebView 在滚动 / 重排后会向静止指针补发同坐标 `mousemove`。
 */
export function pointerCoordsChanged(
  prevX: number | null,
  prevY: number | null,
  x: number,
  y: number,
): boolean {
  return !(x === prevX && y === prevY);
}

/** 指针事件里判据读到的形状。 */
export interface PointerEventLike {
  clientX: number;
  clientY: number;
}

// 全应用唯一的指针位置跟踪。基线必须在浮层打开**之前**就开始记：键盘打开浮层时指针早已静止在某处，
// 只在浮层 host 上记的话，拿不到基线就分不清「打开后补发的同坐标事件」与真实移动。
let lastPointerX: number | null = null;
let lastPointerY: number | null = null;
// 同一个事件只比较一次：全局捕获监听先于浮层监听运行并写回坐标，浮层监听读到的必须仍是「相对写回前坐标」的判定，
// 否则每次真实移动到浮层时都已变成同坐标而永不接管（design §2.2）。
const pointerVerdicts = new WeakMap<object, boolean>();

/**
 * 这次 `mousemove` 是不是指针真实移动：相对已知坐标变化才算；没有已知坐标时（应用启动后指针从未动过）这一拍只建立
 * 基线、不算移动。判定按事件缓存，同一事件被全局跟踪与浮层监听各问一次，答案相同。
 */
export function pointerMoved(event: PointerEventLike): boolean {
  const cached = pointerVerdicts.get(event);
  if (cached !== undefined) return cached;
  const moved =
    lastPointerX !== null && pointerCoordsChanged(lastPointerX, lastPointerY, event.clientX, event.clientY);
  lastPointerX = event.clientX;
  lastPointerY = event.clientY;
  pointerVerdicts.set(event, moved);
  return moved;
}

/** 安装全应用唯一的指针坐标跟踪（window 捕获、passive；应用装配调一次）。返回卸载函数。 */
export function installPointerTracker(
  target: Pick<EventTarget, "addEventListener" | "removeEventListener"> = window,
): () => void {
  const onMove = (raw: Event): void => {
    pointerMoved(raw as MouseEvent);
  };
  target.addEventListener("mousemove", onMove, { capture: true, passive: true });
  return () => target.removeEventListener("mousemove", onMove, { capture: true });
}

/** 单测用：清掉坐标基线。 */
export function resetPointerTracker(): void {
  lastPointerX = null;
  lastPointerY = null;
}

/**
 * 事件目标 → 行下标：目标自身或其祖先命中 `selector` 且那个元素在 `rows` 里才算；否则 `null`。
 * 各浮层的 `pointerTarget` 共用它，不各写一份下标运算。
 */
export function pointerRowIndex(
  target: unknown,
  rows: ArrayLike<unknown>,
  selector: string,
): number | null {
  const closest = (target as { closest?: (sel: string) => unknown } | null)?.closest;
  if (typeof closest !== "function") return null;
  const row = closest.call(target, selector);
  if (row === null || row === undefined) return null;
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index] === row) return index;
  }
  return null;
}

/** `bindPopupPointer` 的浮层侧声明（`PopupNavSpec` 里同名字段的子集）。 */
export type PopupPointerSpec = Pick<PopupNavSpec, "cursor" | "setCursor" | "beforeMove" | "enabled"> &
  Required<Pick<PopupNavSpec, "pointerTarget">>;

/**
 * 在 `host` 上挂指针接管：只监听 `mousemove`（不监听 mouseenter / mouseover）；坐标没有真实变化 → 忽略；目标不是可接管行、
 * 被 `enabled` 跳过、或就是当前游标行 → 不动（不调 `beforeMove`，所以不会误取消 vault 的确认态）；否则
 * `beforeMove()` 后 `setCursor(index)`。不触发 accept / 点击 / 关闭，不碰编辑器光标与文档。返回解绑函数。
 * 自己处理 keydown 的浮层（键位面板）直接用它；走 `bindPopupNav` 的浮层声明 `pointerTarget` 即可。
 */
export function bindPopupPointer(host: PopupNavHost, spec: PopupPointerSpec): () => void {
  const onMove = (raw: Event): void => {
    const event = raw as MouseEvent;
    if (!pointerMoved(event)) return;
    const index = spec.pointerTarget(event.target);
    if (index === null || index < 0) return;
    if (spec.enabled?.(index) === false) return;
    if (index === spec.cursor()) return;
    spec.beforeMove?.();
    spec.setCursor(index);
  };
  host.addEventListener("mousemove", onMove);
  return () => host.removeEventListener("mousemove", onMove);
}

/**
 * 在 `host` 上挂合同的 keydown：组合期让路 → 前置 → 层栈（Esc ≡ ⌃G）→ 导航键（↑↓ ≡ ⌃N/⌃P、Enter）→ 自有键。
 * 返回解绑函数。
 *
 * `router` 缺省是应用级单例；单测传独立实例。
 */
export function bindPopupNav(
  host: PopupNavHost,
  spec: PopupNavSpec,
  router: EscapeRouter = escapeRouter,
): () => void {
  const onKeydown = (raw: Event): void => {
    const event = raw as KeyboardEvent;
    // 输入法确认窗是有状态的：每一拍都要过它（它自己也覆盖组合期）。
    if (spec.blocks?.(event) === true) return;
    // 组合期整组让路——没有输入框的菜单同样适用（合同「组合期」条：MUST NOT 以「菜单里不会有组合」为由省略）。
    if (isImeKeydown(event)) return;
    if (spec.preempt?.(event) === true) return;
    // Esc 与 ⌃G：同一层栈、同一关闭函数；已消费 / 非关闭键 / pane 栈顶时返回 false，继续往下走。
    if (router.handle(event)) return;
    const intent = popupNavIntent(event);
    if (intent === "next" || intent === "prev") {
      spec.beforeMove?.();
      const current = spec.cursor();
      const next = moveCursor(spec.count(), current, intent === "next" ? 1 : -1, spec.enabled);
      // 键被消费（含到端钳制与空列表）：MUST NOT 穿透到文档 / 移动编辑器光标。
      event.preventDefault();
      if (next >= 0 && next !== current) spec.setCursor(next);
      return;
    }
    if (intent === "accept") {
      if (spec.accept(spec.cursor()) !== false) event.preventDefault();
      return;
    }
    const token = keyToken(event);
    if (token === null) return;
    if (spec.extra?.(event, token) === true) event.preventDefault();
  };
  host.addEventListener("keydown", onKeydown);
  const unbindPointer =
    spec.pointerTarget === undefined
      ? undefined
      : bindPopupPointer(host, { ...spec, pointerTarget: spec.pointerTarget.bind(spec) });
  return () => {
    host.removeEventListener("keydown", onKeydown);
    unbindPointer?.();
  };
}

/** `bindFocusLeave` 的 DOM 判据（缺省走真实 DOM；单测注入）。 */
export interface FocusLeaveProbe {
  isNode(value: unknown): value is Node;
  contains(node: Node): boolean;
}

export interface FocusLeaveOptions {
  /**
   * 浮层的触发钮（chip / 入口钮）。**鼠标按在触发钮上**引起的焦点移动不算「离开」：触发钮的 click 是
   * 「开 → 关」的切换点，浮层若在 mousedown 的焦点移动里先被动关掉，随后的 click 会再开一次（闪一下，
   * aria-expanded 假翻）。判据是「这一次焦点移动之前有一次落在触发钮上的 mousedown、且其 click 还没发生」，只豁免一次；
   * 键盘（⇧Tab）移到触发钮仍然算离开。mousedown 监听挂在 document 捕获段、**不 preventDefault**
   * （REVIEW.md「标题栏 preventDefault」条）。
   */
  trigger?: HTMLElement;
  /** 监听 mousedown 的文档（缺省 `document`；单测注入）。 */
  doc?: Pick<Document, "addEventListener" | "removeEventListener">;
  probe?: FocusLeaveProbe;
}

/**
 * 焦点离开持焦列表类浮层即被动关闭（合同「关闭」条）：`focusout` 的 `relatedTarget` 是**宿主之外的节点**
 * 时调 `onLeave`。`relatedTarget === null`（内容重建摘除持焦件、窗口失活、点在不可聚焦处）**不关**——
 * harness 的菜单类浮层重建后靠 `pickRebuildFocus` 保焦，null 即关会与它冲突；窗口失活与点击外部走各面既有的
 * 外部点击路径。被动关闭 MUST NOT 抢焦点：`onLeave` 由调用方实现成 `close(false)`。
 */
export function bindFocusLeave(
  host: HTMLElement,
  onLeave: () => void,
  options: FocusLeaveOptions = {},
): () => void {
  const { trigger, probe } = options;
  const isNode = probe?.isNode ?? ((value: unknown): value is Node => value instanceof Node);
  const contains = probe?.contains ?? ((node: Node): boolean => host.contains(node));
  const doc = trigger === undefined ? undefined : (options.doc ?? document);
  let pressedTrigger = false;
  const onMouseDown = (raw: Event): void => {
    const target = (raw as MouseEvent).target;
    pressedTrigger = trigger !== undefined && isNode(target) && trigger.contains(target);
  };
  // 「按下触发钮」只覆盖这一次点击引起的焦点移动：click 之后复位。打开浮层的那次点击同样落在触发钮上，若不复位，
  // 标记会一直挂到下一次 focusout——于是鼠标打开之后的 ⇧Tab 回触发钮被误当成鼠标按下而豁免（评审 r1 P2-1）。
  const onClick = (): void => {
    pressedTrigger = false;
  };
  const onFocusOut = (raw: Event): void => {
    const next = (raw as FocusEvent).relatedTarget;
    if (!isNode(next) || contains(next)) return;
    if (trigger !== undefined && pressedTrigger && trigger.contains(next)) {
      pressedTrigger = false;
      return;
    }
    pressedTrigger = false;
    onLeave();
  };
  host.addEventListener("focusout", onFocusOut);
  doc?.addEventListener("mousedown", onMouseDown, true);
  doc?.addEventListener("click", onClick, true);
  return () => {
    host.removeEventListener("focusout", onFocusOut);
    doc?.removeEventListener("mousedown", onMouseDown, true);
    doc?.removeEventListener("click", onClick, true);
  };
}
