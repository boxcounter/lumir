// src/ime-linear-compose.ts — 普通文本 IME 组合的撤销分组（change fix-ime-undo-grouping-dec11 tasks 2/3）。
//
// 两条缺陷都发生在**线性普通文本**（段落）上，与 table-selection change 的 cell 矩形会话互补：
//
// - F（组合并入无关步骤）：compositionend 清掉 CM 的 `compositionFirstChange`（view L5334）后，
//   首拍回读被标成精确 `input.type.compose`（不带 `.start`），CM history `addChanges` L507 对其无条件
//   并入早于本次组合的无关事件。修法：把「本次组合尚无 `.start` 回读」时到达的精确 `.compose` 首拍
//   改标为 `.compose.start`，走 329fda90 规则（sessionJoinToEvent 对 `.start` 返回 false）另起事件。
//   改标在矩形会话（imeCollapseSession）活跃时 MUST NOT 生效（矩形会话要的是 L507 并进收拢事件）。
//
// - 非空选区上组合后取消：选中一个词打拼音再 Esc，WKWebView 现状是词被删掉。本 change 的目标行为
//   （Alex 裁决「A。」）是取消 = 文档回到组合前（词恢复）。判据按**结果**判（结算后文档恰好等于
//   「组合前文档删去被替换区间」且该处无插入），MUST NOT 用 `compositionend.data`（Safari 取消时把
//   marked text 当 data 送来）。
//
// 组合跟踪（hasComposeStart / pendingReplace）放在 createEditor 闭包对象里：compositionstart 的 DOM
//  handler 复位（不派发，不靠「结算后复位」——composition-settle 超重试上限会静默 return，标志会卡住）。
import { Annotation, EditorSelection, EditorState, Text, Transaction } from "@codemirror/state";
import type { Extension, TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { cancelCompositionSettle, scheduleCompositionSettle } from "./composition-settle";
import { imeCollapseSession } from "./ime-collapse-session";
import { trialHistoryTransaction } from "./undo-commands";

/** 一次线性组合的跟踪状态（createEditor 闭包持有，跨会话共享；compositionstart 复位）。 */
export interface LinearComposeTracking {
  /** 本次组合是否已有 `.compose.start` 回读（F 改标判据）。 */
  hasComposeStart: boolean;
  /** 非空选区组合前捕获：组合前文档 / 选区 / 被替换区间（取消恢复用）。 */
  pendingReplace: { from: number; to: number; preDoc: Text; preSelection: EditorSelection } | null;
}

export function createLinearComposeTracking(): LinearComposeTracking {
  return { hasComposeStart: false, pendingReplace: null };
}

/** compositionstart 复位（纯闭包变更，不派发）：新一轮组合开始，标记与捕获都清空。 */
export function resetLinearComposeTracking(tracking: LinearComposeTracking): void {
  tracking.hasComposeStart = false;
  tracking.pendingReplace = null;
}

/** 取事务的全部 annotations（`Transaction.annotations` 在公共类型里是 @internal，运行时存在——改标要原样保留）。 */
function transactionAnnotations(tr: Transaction): readonly Annotation<unknown>[] {
  return (tr as unknown as { annotations: readonly Annotation<unknown>[] }).annotations;
}

/** 把精确 `input.type.compose` 改标为 `input.type.compose.start`：保留原事务 changes / selection / effects /
 *  scrollIntoView 与除 userEvent 外的全部 annotations（含 `Transaction.time`、`setComposing` 等），只换 userEvent。 */
function retagComposeStart(tr: Transaction): TransactionSpec {
  return {
    changes: tr.changes,
    selection: tr.selection,
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    annotations: [
      ...transactionAnnotations(tr).filter((a) => a.type !== Transaction.userEvent),
      Transaction.userEvent.of("input.type.compose.start"),
    ],
  };
}

/** 事务过滤器：F 改标 + 非空选区首拍捕获。 */
export function linearComposeFilter(tracking: LinearComposeTracking): Extension {
  return EditorState.transactionFilter.of((tr) => {
    const ue = tr.annotation(Transaction.userEvent);
    if (ue !== "input.type.compose.start" && ue !== "input.type.compose") return tr;
    if (tracking.hasComposeStart) return tr;
    // 首拍：记录已有 `.start`，非空选区上捕获组合前文档与选区（供取消恢复）。
    tracking.hasComposeStart = true;
    if (!tr.startState.selection.main.empty) {
      tracking.pendingReplace = {
        from: tr.startState.selection.main.from,
        to: tr.startState.selection.main.to,
        preDoc: tr.startState.doc,
        preSelection: tr.startState.selection,
      };
    }
    // F 改标：矩形会话外、精确 `.compose` 首拍改标为 `.compose.start`。
    if (ue === "input.type.compose" && imeCollapseSession(tr.startState) === null) {
      return retagComposeStart(tr);
    }
    return tr;
  });
}

/** 结算线性组合：判取消 → 撤销组合自己的（非空）事件恢复被替换文本。返回要派发的撤销事务，或 null（不取消 / 无从撤 / 校验不符）。
 *  纯函数（EditorState 层可测）：不 dispatch，由调用方决定是否派发。 */
export function settleLinearCompose(state: EditorState, tracking: LinearComposeTracking): Transaction | null {
  const pending = tracking.pendingReplace;
  tracking.pendingReplace = null;
  if (pending === null) return null;
  // 判据按结果：结算后文档恰好等于「组合前文档删去被替换区间」（该处无插入 ⇒ 未提交文本）。
  const cancelDoc = pending.preDoc.replace(pending.from, pending.to, Text.empty);
  if (!state.doc.eq(cancelDoc)) return null;
  // 撤销组合自己的那一个（非空）事件；校验撤销后文档与选区都回到组合前。
  const tr = trialHistoryTransaction(undo, state);
  if (tr === null) return null;
  if (!tr.state.doc.eq(pending.preDoc)) return null;
  if (!tr.state.selection.eq(pending.preSelection)) return null;
  return tr;
}

function settleLinearComposeInView(view: EditorView, tracking: LinearComposeTracking): void {
  const tr = settleLinearCompose(view.state, tracking);
  if (tr !== null) view.dispatch(tr);
}

/** compositionstart 复位 + compositionend 结算（挂进 md 模式）。返回 false 不消费事件。 */
export function linearComposeHandlers(tracking: LinearComposeTracking): Extension {
  return EditorView.domEventHandlers({
    compositionstart: (_event, view) => {
      cancelCompositionSettle(view, "linear-ime");
      resetLinearComposeTracking(tracking);
      return false;
    },
    compositionend: (_event, view) => {
      scheduleCompositionSettle(view, "linear-ime", () => settleLinearComposeInView(view, tracking), 0, () => {
        // 放弃分支（DOM 断开 / 结算超时）只清捕获、不派发——不能靠结算后复位把标志卡住。
        tracking.pendingReplace = null;
      });
      return false;
    },
  });
}

