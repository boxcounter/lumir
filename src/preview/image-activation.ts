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
//
// 按下阻止默认行为（与公式 / mermaid widget 同款）：原生 caret / 选区若滞留在被替换的 widget DOM 上，装饰重建后 CM
// 读取会把落点映射到文档起点。单击不改选区、不放光标；图片行的显露口径维持现状（图片恒渲染，进入源码区间后仍渲染）。
//
// 关闭大图后焦点交还编辑器走 focusPreservingReadingPosition（REVIEW.md「浮层 / 菜单关闭后交还焦点」条：WebKit 下裸 focus
// 会把视口拽回视口外的旧光标处）；放大 / 关闭都不写选区，所以没有「聚焦前恢复视口外选区」那一层问题。

import { EditorView } from "@codemirror/view";
import { elementClickOutcome, elementPressOf, elementReleaseOf, imageSourceEntry, isDoubleClickUpgrade } from "../pointer-gesture";
import type { ElementPress } from "../pointer-gesture";
import { focusPreservingReadingPosition } from "../scroll-position-view";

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
  const from = view.posAtDOM(wrap);
  const to = from + rawRef.length;
  if (to > view.state.doc.length || view.state.sliceDoc(from, to) !== rawRef) return false;
  const rect = img.getBoundingClientRect();
  const side = clientX < rect.left + rect.width / 2 ? "start" : "end";
  view.dispatch({ selection: { anchor: imageSourceEntry({ from, to }, side) }, userEvent: "select.pointer" });
  return true;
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
export function wireImageActivation(img: HTMLImageElement, wrap: HTMLElement, rawRef: string, viewer: ImageViewer): void {
  img.classList.add("cm-lp-image-zoom");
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
    if (enterSource(view, wrap, img, rawRef, event.clientX)) focusPreservingReadingPosition(view);
  });
}
