// 编辑器里图片的点击激活（change fix-editor-image-click-dec12；ADR 0010 第 3 条手势表；Alex 2026-12-12 采纳 B）。
//
// 手势：
//   - 普通点击 / ⌘-点击 = 放大（图片的主动作是「查看」，各面一致）；⌃ / ⇧ / ⌥-点击、非主键、拖拽、双击的第二下、
//     组合期（IME）都不放大。判据只有一处：src/pointer-gesture.ts 的 elementClickOutcome（与 harness 缩略图同一份）。
//   - 双击 = 收起大图并把光标放进该引用的源码区间（进入点取点击所在一侧，imageSourceEntry）。第一击已经放大了大图，
//     第二击因此落在遮罩上、到不了图片自己的监听：升级判据在 window 捕获段的 mousedown 上做（isDoubleClickUpgrade），
//     由本模块惟一的一份窗口监听承担（惰性安装，不进文档打开路径与键入路径，ADR 0002 §6）。图片自己的 dblclick 监听
//     兜底「第一击没有放大」的形态（例如第一击带了修饰键）。
//   - 方向键进入源码区间的口径不变（走键位层，不在本模块）。
//   - ⌘⏎（change add-image-reveal-and-cmd-enter-dec12）：光标在引用起点或内部时打开同一张 <img> 的大图（openImageAt），
//     复用这里登记的同一个查看句柄；链接先于图片的次序在 src/link-follow.ts。
//
// 按下阻止默认行为（与公式 / mermaid widget 同款）：原生 caret / 选区若滞留在被替换的 widget DOM 上，装饰重建后 CM
// 读取会把落点映射到文档起点。单击不改选区、不放光标；进入源码区间后图片行按「原文与图片并显」显露（change
// add-image-reveal-and-cmd-enter-dec12：原文可见、图片排在原文下一行，widget 改挂在引用末尾——sourceRangeOf 两种位置都认）。
//
// 关闭大图后焦点交还编辑器走 focusPreservingReadingPosition（REVIEW.md「浮层 / 菜单关闭后交还焦点」条：WebKit 下裸 focus
// 会把视口拽回视口外的旧光标处）；放大 / 关闭都不写选区，所以没有「聚焦前恢复视口外选区」那一层问题。

import { EditorView } from "@codemirror/view";
import { elementClickOutcome, elementPressOf, elementReleaseOf, imageSourceEntry, isDoubleClickUpgrade } from "../pointer-gesture";
import type { ElementPress } from "../pointer-gesture";
import { focusPreservingReadingPosition } from "../scroll-position-view";
import { imageRefAt, imageRevealAnchor } from "./links";
import type { ImageRef } from "./links";
import { touchesSource } from "./reveal-gate";

/** 装配层给图片的放大查看句柄（livePreview 由 ctx.lightbox() 造出；未接线时整个 widget 不挂监听）。 */
export interface ImageViewer {
  /** 打开大图；`onClose` 在这次打开结束时恰好调用一次（四条关闭路径都触发）。 */
  open(img: HTMLImageElement, rawRef: string, onClose: () => void): void;
  /** 收起大图并交还焦点（双击升级用）；已关闭时是空操作。 */
  close(): void;
}

interface Opened {
  press: ElementPress;
  viewer: ImageViewer;
  wrap: HTMLElement;
  img: HTMLImageElement;
  rawRef: string;
}

/** 每张已接线的终态 `<img>` 的查看句柄与引用原文（change add-image-reveal-and-cmd-enter-dec12）：⌘⏎ 取图走它，
 *  与单击同一个 viewer、同一张 `<img>`——不另写打开实现，也不读第二次字节（attachment-display 的同一图像源条款）。 */
const viewers = new WeakMap<HTMLImageElement, { viewer: ImageViewer; rawRef: string }>();

/** 当前由图片单击打开、尚未关闭的大图（至多一个：遮罩是模态层）。 */
let opened: Opened | null = null;
const installed = new WeakSet<Window>();

/** 图片所在的编辑器视图；取不到（脱离文档）返回 null。 */
function viewOfImage(wrap: HTMLElement): EditorView | null {
  const editor = wrap.closest(".cm-editor");
  return editor === null ? null : EditorView.findFromDOM(editor as HTMLElement);
}

/**
 * 把光标放进图片引用的源码区间（不改文档）；`clientX` 决定进入哪一侧。区间由 widget 的位置与引用原文长度给出，
 * 位置处的文档文本与引用原文不一致（widget 已陈旧）时不动选区。返回是否放了光标。
 */
function enterSource(view: EditorView, wrap: HTMLElement, img: HTMLImageElement, rawRef: string, clientX: number): boolean {
  const range = sourceRangeOf(view, wrap, rawRef);
  if (range === null) return false;
  const { from, to } = range;
  const rect = img.getBoundingClientRect();
  const side = clientX < rect.left + rect.width / 2 ? "start" : "end";
  view.dispatch({ selection: { anchor: imageSourceEntry({ from, to }, side) }, userEvent: "select.pointer" });
  return true;
}

/**
 * widget 对应的引用区间（取不到返回 null）。widget 的两种挂法由 CM 的位置映射直接区分，不按文本猜（评审 r1 P3-1：两张相同
 * 图片首尾紧贴时，按文本匹配会把第一张的并显 widget 认成第二张的渲染 widget）：
 *   - 渲染态是 `Decoration.replace`，widget 盖住整段引用——widget 前后两端的文档位置不同，区间就是 [前端, 后端)；
 *   - 并显态（change add-image-reveal-and-cmd-enter-dec12）是挂在 imageRevealAnchor（引用末尾或外层标准链接末尾）的点 widget——
 *     前后两端同位；源是挂载点之前、被选区触及（touchesSource，与装饰层同一判据）、挂载点恰为这里的那条引用。
 * 原文还要与 widget 登记的引用原文一致（防陈旧 widget）。
 */
function sourceRangeOf(view: EditorView, wrap: HTMLElement, rawRef: string): ImageRef | null {
  const { state } = view;
  // 按 widget 在父节点里的前后两个边界取位置（posAtDOM(wrap, n) 对 widget 内部恒给起点，实测两种挂法读数相同，分不开）。
  const parent = wrap.parentNode;
  if (parent === null) return null;
  const index = Array.prototype.indexOf.call(parent.childNodes, wrap) as number;
  const start = view.posAtDOM(parent, index);
  const end = view.posAtDOM(parent, index + 1);
  const matches = (ref: ImageRef): boolean => ref.to <= state.doc.length && state.sliceDoc(ref.from, ref.to) === rawRef;
  if (end > start) {
    const ref = { from: start, to: end };
    return matches(ref) ? ref : null;
  }
  const base = Math.max(0, start - 4096);
  const text = state.sliceDoc(base, start);
  for (let i = text.lastIndexOf(rawRef); i >= 0; i = i === 0 ? -1 : text.lastIndexOf(rawRef, i - 1)) {
    const ref = imageRefAt(state, base + i);
    if (ref === null || ref.from !== base + i || !matches(ref)) continue;
    if (touchesSource(state, ref.from, ref.to) && imageRevealAnchor(state, ref) === start) return ref;
  }
  return null;
}

/**
 * ⌘⏎ 查看光标处的图片（change add-image-reveal-and-cmd-enter-dec12；attachment-display「编辑器图片的键盘查看（⌘⏎）」）。
 * `ref` 是引用区间（src/preview/links.ts 的 imageRefAt）。在编辑器 DOM 里找这条引用的**终态** `<img>`——已接线（在 viewers 里）、
 * 引用原文相同、widget 位置是区间起点（渲染态）或终点（并显态）——交给它接线时登记的同一个 viewer 打开。找不到（加载中 / 失败 /
 * 远程占位 / 行不在渲染视口 / cell 里的源码形态）即无操作，与鼠标「占位没有打开路径」一致；组合期不打开。只在按键时扫描，
 * 不进文档打开与键入路径。返回是否打开。
 */
export function openImageAt(view: EditorView, ref: { from: number; to: number }): boolean {
  if (view.compositionStarted) return false;
  const rawRef = view.state.sliceDoc(ref.from, ref.to);
  for (const img of view.contentDOM.querySelectorAll<HTMLImageElement>(".cm-lp-image img")) {
    const entry = viewers.get(img);
    const wrap = img.closest<HTMLElement>(".cm-lp-image");
    if (entry === undefined || entry.rawRef !== rawRef || wrap === null) continue;
    const owned = sourceRangeOf(view, wrap, rawRef);
    if (owned === null || owned.from !== ref.from) continue;
    entry.viewer.open(img, rawRef, () => {});
    return true;
  }
  return false;
}

/** window 捕获段的 mousedown：单击已放大后的第二击（落在遮罩上）升级为「进入源码」。 */
function onWindowMouseDown(event: MouseEvent): void {
  const current = opened;
  if (current === null) return;
  // 任何不是双击第二下的按下都结束这次升级窗口：免得几秒后在同一位置的另一对连击被误当成升级。
  if (event.detail !== 2) {
    opened = null;
    return;
  }
  const upgrade = isDoubleClickUpgrade(current.press, {
    x: event.clientX,
    y: event.clientY,
    button: event.button,
    detail: event.detail,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
  });
  const view = upgrade && current.wrap.isConnected ? viewOfImage(current.wrap) : null;
  if (view === null) return; // 不升级：这次按下交给遮罩自己的关闭路径
  event.preventDefault();
  event.stopImmediatePropagation();
  opened = null;
  // 先放光标、再收大图（收大图会交还焦点）、最后聚焦这张图所在的编辑器：选区先落进视口内，聚焦时没有视口外的旧选区可揭示。
  enterSource(view, current.wrap, current.img, current.rawRef, event.clientX);
  current.viewer.close();
  focusPreservingReadingPosition(view);
}

/** 给一张终态 `<img>` 接线（占位与加载态没有 `<img>`，因此没有激活路径——结构性事实，不是开关）。 */
/** 显露态改替代文字时 widget 原地更新（ImageWidget.updateDOM，不重建 <img>）：把这张图登记的引用原文换成新的，
 *  之后的单击 / 双击 / ⌘⏎ 都按新原文定位（评审 r1 P3-3）。没接线的图（不在登记里）是空操作。 */
export function retargetImageActivation(img: HTMLImageElement, rawRef: string): void {
  const entry = viewers.get(img);
  if (entry !== undefined) entry.rawRef = rawRef;
}

export function wireImageActivation(img: HTMLImageElement, wrap: HTMLElement, initialRawRef: string, viewer: ImageViewer): void {
  img.classList.add("cm-lp-image-zoom");
  const entry = { viewer, rawRef: initialRawRef };
  viewers.set(img, entry);
  let press: ElementPress | null = null;
  img.addEventListener("mousedown", (event) => {
    event.preventDefault();
    press = event.button === 0 ? elementPressOf(event) : null;
  });
  img.addEventListener("click", (event) => {
    const down = press;
    press = null;
    if (elementClickOutcome(down, elementReleaseOf(event)) === "ignore") return;
    const view = viewOfImage(wrap);
    // 组合期（IME）：放大会把焦点交给遮罩、打断组合，这次点击不激活。
    if (view === null || view.compositionStarted) return;
    event.preventDefault();
    const win = img.ownerDocument.defaultView;
    if (win !== null && !installed.has(win)) {
      installed.add(win);
      win.addEventListener("mousedown", onWindowMouseDown, true);
    }
    const rawRef = entry.rawRef;
    const mine: Opened = { press: down ?? elementPressOf(event), viewer, wrap, img, rawRef };
    viewer.open(img, rawRef, () => {
      if (opened === mine) opened = null;
    });
    opened = mine;
  });
  // 兜底：第一击没有放大（带修饰键 / 组合期）时的双击仍然进入源码；大图已经开着时 dblclick 到不了这里（由上面的升级处理）。
  img.addEventListener("dblclick", (event) => {
    event.preventDefault();
    const view = viewOfImage(wrap);
    if (view === null || view.compositionStarted) return;
    if (enterSource(view, wrap, img, entry.rawRef, event.clientX)) focusPreservingReadingPosition(view);
  });
}
