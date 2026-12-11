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
import { isolateHistory, undo } from "@codemirror/commands";
import { cancelCompositionSettle, scheduleCompositionSettle } from "./composition-settle";
import { imeCollapseSession, isObserverCompositionDelete, openImeCollapseSession } from "./ime-collapse-session";
import { selectionShape } from "./selection-shape";
import { rectEdit } from "./rect-edit";
import { appRewrite, backupRestore, trustedLoad } from "./editor-annotations";
import { selectionNormalized } from "./selection-normalize";
import { collectHistoryTransactions } from "./undo-commands";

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

/** 把精确 `input.type.compose` 改标为 `input.type.compose.start`：保留原事务 changes / selection / effects /
 *  scrollIntoView 与已知注解（`Transaction.time`、`Transaction.addToHistory`），只换 userEvent。
 *
 *  为什么只重建已知注解而不是读 `Transaction.annotations` 全量：`Transaction.annotations` 在公共类型里是
 *  @internal，没有公开的「枚举全部注解」API，强转会依赖 `@codemirror/state` 的内部结构（评审 IUG-P3-1）。
 *  组合回读事务上只会带 `time` / `userEvent`（及显式的 `addToHistory`）这三类注解，重建已知注解即完整；
 *  CM 升级改了内部字段时，下面的 P3-1 单测（time / setComposing / addToHistory 保留）会判红。 */
function retagComposeStart(tr: Transaction): TransactionSpec {
  const annotations: Annotation<unknown>[] = [];
  const time = tr.annotation(Transaction.time);
  if (time !== undefined) annotations.push(Transaction.time.of(time));
  const addToHistory = tr.annotation(Transaction.addToHistory);
  if (addToHistory !== undefined) annotations.push(Transaction.addToHistory.of(addToHistory));
  annotations.push(Transaction.userEvent.of("input.type.compose.start"));
  return {
    changes: tr.changes,
    selection: tr.selection,
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    annotations,
  };
}

/** 改标只作用于「形态确定的组合回读」：事务上若带着任何一个已知注解（isolateHistory / Transaction.remote /
 *  rectEdit / appRewrite / trustedLoad / backupRestore / selectionNormalized），就跳过改标、原样放行。
 *  这些注解意味着该事务不是纯组合回读（改名对账、装载、撤销、归一等），改标重建已知注解会丢掉它们
 *  （评审 r1-delta IUG-D-P3-1）。 */
function hasBlockedAnnotation(tr: Transaction): boolean {
  return (
    tr.annotation(isolateHistory) !== undefined ||
    tr.annotation(Transaction.remote) !== undefined ||
    tr.annotation(rectEdit) !== undefined ||
    tr.annotation(appRewrite) !== undefined ||
    tr.annotation(trustedLoad) !== undefined ||
    tr.annotation(backupRestore) !== undefined ||
    tr.annotation(selectionNormalized) !== undefined
  );
}

/** 事务过滤器：F 改标 + 非空选区首拍捕获（两个来源：观察者删除 / 首拍回读）。
 *
 *  P3-2（评审 IUG-P3-2）：过滤器在 `state.update` 期间改写 `tracking`，可能捕获到**未落地**的事务
 *  （如被 rectEditGuard 拒收的回读）——所以结算必须按**结果**核对（文档等于「组合前删去被替换区间」
 *  才恢复），不能只看「捕获到了 pendingReplace」。 */
export function linearComposeFilter(tracking: LinearComposeTracking): Extension {
  return EditorState.transactionFilter.of((tr) => {
    const ue = tr.annotation(Transaction.userEvent);
    // 矩形会话的收拢事务带 openImeCollapseSession effect，不是普通线性组合的首拍——跳过（不捕获、不改标）。
    // 复位移到 domEventObservers 之后（评审 r1-delta IUG-D-P2-1），收拢事务排在复位之后，必须在这里挡住。
    if (tr.effects.some((e) => e.is(openImeCollapseSession))) return tr;
    // 来源一（多行线性选区）：CM compositionstart observer 先以 userEvent "input" 删掉跨行选区
    //（view dist L5317-5321）。只有线性选区走这条（矩形由 imeCollapseFilter 中和、会话自己处理）。
    // 无原生 trace 时按 REVIEW.md #28 同时处理两种顺序：观察者先删，或首拍回读直接替换（见下）。
    if (ue === "input" && isObserverCompositionDelete(tr) && selectionShape(tr.startState).kind === "linear") {
      if (tracking.pendingReplace === null) {
        const main = tr.startState.selection.main;
        tracking.pendingReplace = {
          from: main.from,
          to: main.to,
          preDoc: tr.startState.doc,
          preSelection: tr.startState.selection,
        };
      }
      return tr;
    }
    if (ue !== "input.type.compose.start" && ue !== "input.type.compose") return tr;
    if (tracking.hasComposeStart) return tr;
    // 首拍：记录已有 `.start`；来源二（单行 / WebKit 原生路径）：首拍回读直接替换非空选区。
    tracking.hasComposeStart = true;
    if (!tr.startState.selection.main.empty && tracking.pendingReplace === null) {
      const main = tr.startState.selection.main;
      tracking.pendingReplace = {
        from: main.from,
        to: main.to,
        preDoc: tr.startState.doc,
        preSelection: tr.startState.selection,
      };
    }
    // F 改标：矩形会话外、无已知注解的精确 `.compose` 首拍改标为 `.compose.start`。
    if (ue === "input.type.compose" && imeCollapseSession(tr.startState) === null && !hasBlockedAnnotation(tr)) {
      return retagComposeStart(tr);
    }
    return tr;
  });
}

/** 结算线性组合：判取消 → 撤销「空组合事件 + 观察者删除」恢复被替换文本（不新增撤销步）。
 *  返回要派发的撤销事务链（多行选区的观察者删除 + 空组合事件是两条，单行只一条），或 null。
 *  纯函数（EditorState 层可测）：不 dispatch，由调用方决定是否派发。 */
export function settleLinearCompose(state: EditorState, tracking: LinearComposeTracking): Transaction[] | null {
  const pending = tracking.pendingReplace;
  tracking.pendingReplace = null;
  if (pending === null) return null;
  // 判据按结果（P3-2）：结算后文档恰好等于「组合前文档删去被替换区间」（该处无插入 ⇒ 未提交文本）。
  const cancelDoc = pending.preDoc.replace(pending.from, pending.to, Text.empty);
  if (!state.doc.eq(cancelDoc)) return null;
  // 用 skip-empty 的试算链撤销「空组合事件 + 观察者删除」；校验链尾文档与选区都回到组合前。
  const trs = collectHistoryTransactions(undo, state);
  if (trs === null) return null;
  const last = trs[trs.length - 1];
  if (!last.state.doc.eq(pending.preDoc)) return null;
  if (!last.state.selection.eq(pending.preSelection)) return null;
  return trs;
}

function settleLinearComposeInView(view: EditorView, tracking: LinearComposeTracking): void {
  const trs = settleLinearCompose(view.state, tracking);
  if (trs !== null) view.dispatch(trs);
}

/** compositionstart 复位（domEventObservers）+ compositionend 结算（domEventHandlers，挂进 md 模式）。
 *
 *  复位 MUST 在 `domEventObservers`：插件 observer 排在 CM 内建 observer 之前执行（view dist computeHandlers），
 *  早于 CM compositionstart observer 派发的跨行删除——若放在 handler 阶段，会被那条删除之后才复位、把捕获清掉
 *  （评审 r1-delta IUG-D-P2-1）。 */
export function linearComposeHandlers(tracking: LinearComposeTracking): Extension {
  return [
    EditorView.domEventObservers({
      compositionstart: (_event, view) => {
        cancelCompositionSettle(view, "linear-ime");
        resetLinearComposeTracking(tracking);
      },
    }),
    EditorView.domEventHandlers({
      compositionend: (_event, view) => {
        scheduleCompositionSettle(view, "linear-ime", () => settleLinearComposeInView(view, tracking), 0, () => {
          // 放弃分支（DOM 断开 / 结算超时）只清捕获、不派发——不能靠结算后复位把标志卡住。
          tracking.pendingReplace = null;
        });
        return false;
      },
    }),
  ];
}

