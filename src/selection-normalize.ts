// src/selection-normalize.ts — 钳后线性选区归一进 state.selection（change propose-table-selection-shape-dec09 tasks 2.2c）。
//
// 合同：editor-live-preview「选区形状：线性范围与 cell 矩形」的归一段。形状是钳过的线性、且与 state.selection
// 不相等时（端点在行尾管道之外 / 行首管道之前 / 容器前缀上），把选区改成钳后区间——此后剪切、复制、IME 回读、
// 拖动、Emacs 删除与 yank、粘贴等一切读 state.selection 的既有线性路径都只碰钳后区间，不必逐个接管（design.md §5.1）。
//
// 三条路径（约束各不相同，MUST NOT 混用）：
// - 同事务：transactionFilter 只追加一个 sequential 的选区规格；不增删 annotation / userEvent / scrollIntoView，
//   尤其不加 addToHistory:false（history 对那种事务只记映射，带改动的编辑会变得撤销不了）。
// - 单独事务：按压窗口（M259）关闭、IME 组合结算、绕过过滤器的事务（撤销 / 重做 filter:false）落地后形状仍与选区
//   不等时，排在本次更新之后 dispatch；只改选区、不滚动、addToHistory:false。
// - 不归一：按压窗口内（只在形状上钳，不和鼠标抢落点）；IME 组合期（标志由 compositionstart / compositionend + 结算
//   回调写进 composingField，过滤器读它，不只看 userEvent——那会漏掉组合期的纯选区事务）。
import { Annotation, EditorSelection, EditorState, StateEffect, StateField, Transaction } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import type { ViewUpdate } from "@codemirror/view";
import { endPointerPress, pointerPressField, pointerPressFrame } from "./preview/reveal-gate";
import { caretAssocFix, normalizedMainSelection } from "./selection-shape";
import { cancelCompositionSettle, scheduleCompositionSettle } from "./composition-settle";

/** 组合标志：compositionstart 置真，compositionend 之后等 CM 回读完最终文本（结算）再置假。 */
export const setComposing = StateEffect.define<boolean>();

export const composingField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setComposing)) value = effect.value;
    return value;
  },
});

/** 单独归一事务的标记（只供诊断与测试辨认，不参与判据）。 */
export const selectionNormalized = Annotation.define<true>();

function suspended(state: EditorState): boolean {
  return state.field(composingField, false) === true || (state.field(pointerPressField, false) ?? null) !== null;
}

/** 单独归一的目标：不在暂停时段、且形状与选区不等时返回钳后端点；折叠光标停在 grid cell 两端而关联方向朝着隐藏管道符时，
 *  返回同一位置、朝 cell 内侧关联的光标（`assoc`；editor-live-preview「空 cell 的编辑位置」）；否则 null（幂等判据）。 */
export function pendingNormalization(state: EditorState): { anchor: number; head: number; assoc?: -1 | 1 } | null {
  if (suspended(state)) return null;
  const assoc = caretAssocFix(state);
  if (assoc !== null) return { anchor: state.selection.main.head, head: state.selection.main.head, assoc };
  return normalizedMainSelection(state);
}

function caretSelection(state: EditorState, assoc: -1 | 1): EditorSelection {
  return state.selection.replaceRange(EditorSelection.cursor(state.selection.main.head, assoc));
}

const sameTransactionNormalize = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection && !tr.docChanged) return tr;
  // 组合回读事务（CM 的 input.type.compose 与 6.5 的 input.type.compose.start）：在同一事务里补写组合标志、不归一。
  // 组合起点若是折叠光标，compositionstart 不写标志（避免多一次 dispatch 撞上 wikilink 零 dispatch 合同），但日文输入法的分节选中
  // 会在组合中把非空选区经 input.type.compose 回读进 state.selection——这里补写，防止下面把它当作者选区归一改写（评审 r1-delta R3-P2-1）。
  if (tr.isUserEvent("input.type.compose")) return [tr, { effects: setComposing.of(true) }];
  // 带文档改动的事务按新文档算形状（tr.state）；组合标志或按压窗口在新状态里仍在时不归一。
  const next = tr.state;
  if (tr.newSelection.main.empty) {
    // 折叠光标只改关联方向（位置不变，不钳）：停在 grid cell 两端时朝 cell 内侧关联，原生 DOM 选区与绘制光标才落在该格的
    // 文本位置上（「空 cell 的编辑位置」）。组合标志在场时不动（IME 组合期 MUST NOT 改写选区）；按压窗口内照做——位置不变，
    // 不和鼠标抢落点。
    if (next.field(composingField, false) === true) return tr;
    const assoc = caretAssocFix(next);
    return assoc === null ? tr : [tr, { selection: caretSelection(next, assoc), sequential: true }];
  }
  if (suspended(next)) return tr;
  const target = normalizedMainSelection(next);
  if (target === null) return tr;
  return [tr, { selection: target, sequential: true }];
});

/** 状态层（单测直接装）：组合标志 + 同事务归一。 */
export const selectionNormalizationState: Extension = [composingField, sameTransactionNormalize];

/** 立即做一次单独归一（不在 update 回调里调用）；返回是否 dispatch 了。 */
export function normalizeSelectionNow(view: EditorView): boolean {
  const target = pendingNormalization(view.state);
  if (target === null) return false;
  const selection = target.assoc !== undefined ? caretSelection(view.state, target.assoc) : { anchor: target.anchor, head: target.head };
  view.dispatch({ selection, annotations: [Transaction.addToHistory.of(false), selectionNormalized.of(true)] });
  return true;
}

/** 编辑入口的前置：按压窗口内发生编辑时先关窗并归一，再按归一后的选区执行（M259「文档变化即关窗」同口径）。
 *  组合期什么都不做。 */
export function settleSelectionBeforeEdit(view: EditorView): void {
  if (view.state.field(composingField, false) === true) return;
  // 折叠光标起步的组合在 compositionstart 时不写组合标志；keydown 229 / beforeinput(insertCompositionText) 走到这里时，
  // 编辑器自己的组合状态已在场——此时 MUST NOT 改写选区（含关联方向，评审 r1-delta4 R5-P3-1）。
  if (view.composing || view.compositionStarted) return;
  if ((view.state.field(pointerPressField, false) ?? null) !== null) endPointerPress(view);
  normalizeSelectionNow(view);
}

const MODIFIER_KEYS = new Set(["Shift", "Meta", "Control", "Alt", "CapsLock", "Fn"]);

const separateNormalize = ViewPlugin.fromClass(
  class {
    scheduled = false;
    destroyed = false;
    view: EditorView;
    constructor(view: EditorView) {
      this.view = view;
    }
    update(update: ViewUpdate) {
      if (this.scheduled) return;
      const relevant = update.selectionSet || update.docChanged ||
        update.transactions.some((tr) => tr.effects.some((e) => e.is(pointerPressFrame) || e.is(setComposing)));
      if (!relevant || pendingNormalization(update.state) === null) return;
      this.scheduled = true;
      // CodeMirror 不允许在 update 回调里同步 dispatch：排到本次更新之后。
      queueMicrotask(() => {
        this.scheduled = false;
        if (!this.destroyed) normalizeSelectionNow(this.view);
      });
    }
    destroy() {
      this.destroyed = true;
      cancelCompositionSettle(this.view, "selection-shape");
    }
  },
);

const compositionFlag = EditorView.domEventObservers({
  compositionstart: (_event, view) => {
    cancelCompositionSettle(view, "selection-shape");
    // 只在组合开始时选区非空才写标志（第 9 组全量回归发现）：折叠光标上的组合（绝大多数中文输入）里归一本就不会发生——
    // 归一只作用于非空选区，组合期 CM 的选区一直是折叠光标（探针 1.1：不门控时组合期改写同样 0 次）；而在 compositionstart
    // 上多一次 dispatch 会撞上 wikilink 候选「DOM 已是最终候选、observer 仍有待回读记录」时零 dispatch 的既有合同
    // （tests/visual/scenes/wikilink-suggestion.spec.ts 的 compositionend 用例）。
    if (view.state.field(composingField, false) !== true && !view.state.selection.main.empty) view.dispatch({ effects: setComposing.of(true) });
  },
  compositionend: (_event, view) => {
    scheduleCompositionSettle(view, "selection-shape", () => {
      if (view.state.field(composingField, false) === true) view.dispatch({ effects: setComposing.of(false) });
    });
  },
});

const editEntryNormalize = EditorView.domEventHandlers({
  beforeinput: (_event, view) => {
    settleSelectionBeforeEdit(view);
    return false;
  },
  keydown: (event, view) => {
    if (!MODIFIER_KEYS.has(event.key)) settleSelectionBeforeEdit(view);
    return false;
  },
  cut: (_event, view) => {
    settleSelectionBeforeEdit(view);
    return false;
  },
  copy: (_event, view) => {
    settleSelectionBeforeEdit(view);
    return false;
  },
  paste: (_event, view) => {
    settleSelectionBeforeEdit(view);
    return false;
  },
  dragstart: (_event, view) => {
    settleSelectionBeforeEdit(view);
    return false;
  },
});

/** md 模式装配点：状态层 + 单独归一 + 组合标志 + 编辑入口前置。编辑入口前置须排在其它 DOM 处理器之前
 *  （装配方用 Prec.highest 包它）。 */
export const selectionNormalization: { state: Extension; view: Extension; entry: Extension } = {
  state: selectionNormalizationState,
  view: [separateNormalize, compositionFlag],
  entry: editEntryNormalize,
};
