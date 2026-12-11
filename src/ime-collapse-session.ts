// src/ime-collapse-session.ts — IME 收拢会话（design.md §14：在 history 层解决撤销分组）。
//
// 会话 = 「矩形 / 组合形状上开始组合 → 收拢 → 组合回读 → 结算」这一段生命周期。会话状态放进 StateField：
// transactionExtender（(a) 选区回读排除）与 joinToEvent（(b) 会话感知并组）只拿得到 state，拿不到 view；
// 由收拢事务的 effect 开启，`setState` 换文档天然清掉（DS14-P1-1）。
//
// 会话里维护「收拢之后的组合净改动」：一个 ChangeSet 逐拍 compose；遇到带 appRewrite 且 addToHistory:false 的改写
// （改名对账）不结束会话，用 ChangeSet.map 把净改动变基到改写之后（DS14-R2-P2-1）。结算时先判取消（净改动为空）、
// 再判提交（undoDepth − depthBefore == 1 即单个事件覆盖整个会话），否则走 ChangeSet 合成重放退路（§14.2 (c)）。
//
// 结束条件穷举（§14.2）：仍需结算判定——blur、切标签 / 关标签 / setState、结算超时（view 层驱动，settle 后清会话）；
// 直接放弃、不判定——外来改文档事务（trustedLoad、backupRestore、undo / redo、Lumir 命令），本模块的 field update 置 null 并落诊断。
//
// 纪律：strip-only 语法（单测层直接加载，EditorState + history 复现 trace 事务序）。
import { ChangeSet, EditorSelection, EditorState, StateEffect, StateField, Transaction } from "@codemirror/state";
import type { Extension, Text } from "@codemirror/state";
import { invertedEffects, isolateHistory, undo } from "@codemirror/commands";
import { appRewrite } from "./editor-annotations";
import { planShapeEdit, rectEdit } from "./rect-edit";
import { selectionShape } from "./selection-shape";

/** 会话里的一条改动：beat = 组合回读（input.type.compose*）；否则是 appRewrite 改名对账（addToHistory:false）。 */
export interface ImeCollapseEdit {
  beat: boolean;
  changes: ChangeSet;
}

/** IME 收拢会话。 */
export interface ImeCollapseSession {
  /** 收拢前的文档。 */
  preDoc: Text;
  /** 收拢事务的净改动（preDoc → collapsedDoc）。 */
  collapseChange: ChangeSet;
  /** 收拢前的选区（取消后要恢复；经改名映射）。 */
  preSelection: EditorSelection;
  /** 收拢之后按文档序的每条改动。 */
  edits: ImeCollapseEdit[];
  /** 会话唯一 id（R2-P1-2）：marker 携带它，结算只数/撤当前 id 的事件，老会话 redo 不算数。 */
  sessionId: number;
}

/** 收拢事务携带的会话开启 effect（field update 据此开启会话）。 */
export const openImeCollapseSession = StateEffect.define<{
  preDoc: Text;
  collapseChange: ChangeSet;
  preSelection: EditorSelection;
  sessionId: number;
}>();

/** 结算 / 放弃后关闭会话的 effect（field update 据此置 null）。 */
export const closeImeCollapseSession = StateEffect.define();

/** 会话状态：null = 无会话。收拢事务开启；外来改文档事务直接放弃（置 null）。 */
export const imeCollapseSessionField = StateField.define<ImeCollapseSession | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(openImeCollapseSession)) return { ...effect.value, edits: [] };
      if (effect.is(closeImeCollapseSession)) return null;
    }
    if (value === null) return null;
    if (!tr.docChanged) return value;
    // 改名对账（appRewrite / input.rewrite + addToHistory:false）不结束会话、进 edits 记作 rename（DS14-R2-P2-1）。
    if (tr.annotation(Transaction.addToHistory) === false && (tr.annotation(appRewrite) === true || tr.isUserEvent("input.rewrite"))) {
      return { ...value, edits: [...value.edits, { beat: false, changes: tr.changes }] };
    }
    // 组合 / 直接输入族的回读（insertText / insertCompositionText / deleteCompositionText / insertFromComposition）记作 beat——
    // 首次 marked text 回读可能不带 .compose 标签（view L4468 只在 composing 或 compositionend 后 50ms 内补 .compose）。
    if (tr.isUserEvent("input.type") || tr.isUserEvent("input.delete") || tr.isUserEvent("delete")) {
      return { ...value, edits: [...value.edits, { beat: true, changes: tr.changes }] };
    }
    // 外来改文档事务（trustedLoad / backupRestore / undo / redo / Lumir 命令）：直接放弃、不判定。
    reportImeCollapseDiagnostic("会话期间出现外来改文档事务，放弃会话（userEvent=" + (tr.annotation(Transaction.userEvent) ?? "<none>") + "）"); // i18n-exempt: log
    return null;
  },
});

/** 当前 state 的会话（无会话 null）。 */
export function imeCollapseSession(state: EditorState): ImeCollapseSession | null {
  return state.field(imeCollapseSessionField, false) ?? null;
}

// --- 诊断（best-effort；不打断被观测路径） ---------------------------------------------------------------------

let reportImeCollapseDiagnostic: (message: string) => void = (message) => {
  // 无后端时 console.warn 是唯一可观察出口；接入 logEvent 需先扩 Rust 白名单（本 change 范围外）。
  try { console.warn("[ime-collapse] " + message); } catch { /* 忽略 */ }
};

/** 测试注入诊断出口（production 用默认 console.warn）。 */
export function setImeCollapseDiagnostic(report: (message: string) => void): void {
  reportImeCollapseDiagnostic = report;
}

/** 落一条诊断（供 filter 兜底 / field 放弃 / settle 退路调用）。 */
export function logImeCollapseDiagnostic(message: string): void {
  reportImeCollapseDiagnostic(message);
}

// --- 收拢计划 -------------------------------------------------------------------------------------------------

/** 当前选区上的收拢计划（清空被覆盖 cell、光标到左上格内容起点；组合：线性部分删除、吸附行清空、光标在线性部分起点）。
 *  线性 / 空选区 / 只读返回 null。 */
export function collapsePlanForState(state: EditorState): {
  changes: ChangeSet;
  selection: EditorSelection;
  effects: readonly StateEffect<unknown>[];
} | null {
  if (state.readOnly || state.selection.main.empty) return null;
  const shape = selectionShape(state);
  if (shape.kind === "linear") return null;
  const plan = planShapeEdit(state, shape, { kind: "type", text: "" });
  if (plan === null || !plan.ok) return null;
  const sessionId = nextImeSessionId++;
  return {
    changes: plan.changes,
    selection: plan.selection,
    effects: [openImeCollapseSession.of({
      preDoc: state.doc,
      collapseChange: plan.changes,
      preSelection: state.selection,
      sessionId,
    }), imeSessionMarker.of(sessionId)],
  };
}

// --- 结算用纯计算 -----------------------------------------------------------------------------------------------

/** 结算时的组合净改动（beats 逐拍 compose、改名变基）与改名累计（文本保留）。 */
export interface SettleComposition {
  /** collapsedDoc → collapsedDoc + beats（只含组合回读，不含改名）。 */
  netChange: ChangeSet;
  /** collapsedDoc + beats → current（改名对账，文本保留）。 */
  renames: ChangeSet;
}

/** 把会话的 edits 拆成「组合净改动」与「改名累计」两条正交的 ChangeSet。改名与组合拍交错时，逐拍变基到各自帧。 */
export function settleComposition(session: ImeCollapseSession): SettleComposition {
  const collapsedDoc = session.collapseChange.apply(session.preDoc);
  let beats = ChangeSet.empty(collapsedDoc.length);
  let renames = ChangeSet.empty(collapsedDoc.length);
  for (const edit of session.edits) {
    if (edit.beat) {
      const beatsDoc = beats.apply(collapsedDoc);
      const beatInBeats = edit.changes.map(renames.invert(beatsDoc));
      beats = beats.compose(beatInBeats);
      renames = renames.map(beatInBeats);
    } else {
      renames = renames.compose(edit.changes);
    }
  }
  return { netChange: beats, renames };
}

/** 改名在 preDoc 坐标下的映射（preDoc → preDoc + 改名），供取消后恢复矩形选区与退路重放。 */
export function renamesInPreDoc(session: ImeCollapseSession, composition: SettleComposition): ChangeSet {
  const collapseBeats = session.collapseChange.compose(composition.netChange);
  return composition.renames.map(collapseBeats.invert(session.preDoc));
}

/** 取消 ⇔ 组合净改动为空（经改名变基后；DS14-R2-P2-1 / DS14-R3-P3-1 先判取消再判提交）。 */
export function isCancelSession(composition: SettleComposition): boolean {
  return composition.netChange.empty;
}

/** 退路重放（§14.2 (c)）：collapse + 净改动 在「preDoc + 改名」坐标下合成单条 ChangeSet（不字符串差异，R6-P2-1 不回来）。 */
export function fallbackReplayChanges(session: ImeCollapseSession, composition: SettleComposition): ChangeSet {
  const collapseBeats = session.collapseChange.compose(composition.netChange);
  return collapseBeats.map(renamesInPreDoc(session, composition));
}

/** 取消后要恢复的矩形选区（收拢前选区经改名映射；DS14-R3-P1-1）。 */
export function cancelRestoreSelection(session: ImeCollapseSession, composition: SettleComposition): EditorSelection {
  return session.preSelection.map(renamesInPreDoc(session, composition));
}

// --- 三个挂点（(a) extender / (b) joinToEvent / (e) 多行收拢 filter） ----------------------------------------------

/** (b) 会话感知 joinToEvent：会话事务（收拢 + 组合回读）恒并组；普通事务保留 329fda90 语义（compose.start 不与刚键入的
 *  列表 marker 并组）。会话状态读 tr.state（joinToEvent 只拿得到 state，拿不到 view）。 */
export function sessionJoinToEvent(tr: Transaction, adjacent: boolean): boolean {
  if (tr.state.field(imeCollapseSessionField, false) != null) return true;
  return adjacent && tr.annotation(Transaction.userEvent) !== "input.type.compose.start";
}

/** (a) 只挡「收拢之后、首拍并入之前」的纯选区回读：加 addToHistory:false，防它给收拢事件补 selectionsAfter 破坏 L503 合并。
 *  判据收窄为 !docChanged && 无 effects && 有 selection（DS14-P2-5）；窗口 = 会话活跃且还没有任何组合拍。 */
export function imeCollapseHistoryExtender(tr: Transaction): { annotations: ReturnType<typeof Transaction.addToHistory.of> } | null {
  if (tr.docChanged || tr.effects.length > 0 || tr.selection === undefined) return null;
  const session = tr.startState.field(imeCollapseSessionField, false);
  if (session == null) return null;
  if (session.edits.some((edit) => edit.beat)) return null;
  return { annotations: Transaction.addToHistory.of(false) };
}

/** CM compositionstart observer 的 "input" 删除签名：spec 无 selection、纯删除、删的正好是各非空选区区间（S14C-P2-2）。
 *  observer 先于 handler 运行（view runHandlers 先 observers 后 handlers），handler 的 flag 到不了这里，只能用事务签名精确匹配。 */
function isObserverCompositionDelete(tr: Transaction): boolean {
  if (tr.selection !== undefined) return false;
  const ranges = tr.startState.selection.ranges.filter((r) => !r.empty);
  if (ranges.length === 0) return false;
  const actual: Array<{ from: number; to: number; insert: string }> = [];
  tr.changes.iterChanges((fromA, toA, _fb, _tb, inserted) => actual.push({ from: fromA, to: toA, insert: inserted.toString() }));
  if (actual.length !== ranges.length) return false;
  for (let i = 0; i < actual.length; i++) {
    if (actual[i].from !== ranges[i].from || actual[i].to !== ranges[i].to || actual[i].insert !== "") return false;
  }
  return true;
}

/** 从回读里只取插入文本（忽略删除区间——绝不保留跨管道符的删除，S14C-P2-1）；无插入返回 null。 */
function insertedTextOf(changes: ChangeSet): string | null {
  let text = "";
  changes.iterChanges((_f, _t, _fb, _tb, inserted) => { text += inserted.toString(); });
  return text === "" ? null : text;
}

/** (e) 多行矩形 / 组合形状的收拢：改写 CM compositionstart observer 派发的那条 userEvent "input" 删除为收拢计划；
 *  首拍回读改写只作兜底、命中即落诊断（改写的组合拍保留原 userEvent）。 */
export function imeCollapseFilter(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged) return tr;
    const userEvent = tr.annotation(Transaction.userEvent);
    const state = tr.startState;
    // 主路径：只改写 CM compositionstart observer 的 "input" 删除（多行矩形 / 组合；其余 "input" 原样放行、交给兜底层）。
    if (userEvent === "input") {
      if (isObserverCompositionDelete(tr)) {
        const shape = selectionShape(state);
        if (shape.kind !== "linear") {
          const plan = collapsePlanForState(state);
          if (plan !== null) {
            return [{ changes: plan.changes, selection: plan.selection, effects: plan.effects, annotations: [rectEdit.of(true), isolateHistory.of("before")], userEvent: "input.type.compose.start", scrollIntoView: tr.scrollIntoView }];
          }
        }
      }
      return tr;
    }
    // 兜底：组合首拍到达时仍有非线性选区、且没有会话（compositionstart 收拢没发生）：只取插入文本、插到收拢光标处，落诊断。
    if (userEvent === "input.type.compose.start" && imeCollapseSession(state) === null && !tr.effects.some((e) => e.is(openImeCollapseSession))) {
      const shape = selectionShape(state);
      if (shape.kind !== "linear") {
        const plan = collapsePlanForState(state);
        if (plan !== null) {
          logImeCollapseDiagnostic("首拍回读兜底收拢（compositionstart 收拢未发生）"); // i18n-exempt: log
          const inserted = insertedTextOf(tr.changes);
          if (inserted === null) {
            logImeCollapseDiagnostic("首拍回读兜底拒收：无法提取插入文本，交兜底层"); // i18n-exempt: log
            return tr;
          }
          const caret = plan.selection.main.head;
          const changes = plan.changes.compose(ChangeSet.of([{ from: caret, insert: inserted }], plan.changes.newLength));
          const selection = EditorSelection.single(caret + inserted.length);
          return [{ changes, selection, effects: plan.effects, annotations: [rectEdit.of(true), isolateHistory.of("before")], userEvent: "input.type.compose.start", scrollIntoView: tr.scrollIntoView }];
        }
      }
    }
    return tr;
  });
}

// --- 会话 marker 与结算（S14C-P1-2：不数 undoDepth，用 marker 追踪会话事件） ----------------------------------------

let nextImeSessionId = 1;
/** 会话事务的 marker（值 = 会话唯一 id）：随 invertedEffects 进 history 事件，undo 时随事件 effects 带回。 */
export const imeSessionMarker = StateEffect.define<number>();

/** 会话内 beat / rename 事务打 marker（collapse 由 dispatch 处显式打；外来改文档不标——它结束会话，不应随 marker 撤销）。 */
export function imeSessionMarkerExtender(tr: Transaction): { effects: readonly StateEffect<number>[] } | null {
  if (!tr.docChanged) return null;
  const session = tr.startState.field(imeCollapseSessionField, false);
  if (session == null) return null;
  const isRename = tr.annotation(Transaction.addToHistory) === false && (tr.annotation(appRewrite) === true || tr.isUserEvent("input.rewrite"));
  const isBeat = tr.isUserEvent("input.type") || tr.isUserEvent("input.delete") || tr.isUserEvent("delete");
  if (!isRename && !isBeat) return null;
  return { effects: [imeSessionMarker.of(session.sessionId)] };
}

/** invertedEffects provider：把 marker（含会话 id）带进 history 事件，undo 时随事件 effects 带回。 */
export const imeSessionMarkerInvertedEffects = invertedEffects.of((tr) => {
  for (const e of tr.effects) if (e.is(imeSessionMarker)) return [imeSessionMarker.of(e.value)];
  return [];
});

/** settle 的 view 抽象（单测用 fake、生产用 EditorView 的 dispatch）。 */
export interface SettleView {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/** 取一条 undo 事务（不派发）；无可撤或栈顶是纯选区返回 null。 */
function undoTransaction(state: EditorState): Transaction | null {
  let tr: Transaction | null = null;
  const ok = undo({ state, dispatch: (t: Transaction) => { tr = t; } });
  return ok && tr !== null ? tr : null;
}

/** 撤销所有带当前会话 id 的事件，直到栈顶事件不带该 id（会话边界；S14C-P1-2 / R2-P1-2）。 */
function undoMarked(view: SettleView, sessionId: number): void {
  for (;;) {
    const tr = undoTransaction(view.state);
    if (tr === null) break;
    if (!(tr.effects as readonly StateEffect<number>[]).some((e) => e.is(imeSessionMarker) && e.value === sessionId)) break;
    view.dispatch(tr);
  }
}

/** 栈顶连续带当前会话 id 的事件数（提交判据：==1 单事件覆盖整个会话、>1 退路；只用公开 undo API，不读 CM 内部）。 */
function countMarkedEventsOnTop(state: EditorState, sessionId: number): number {
  let n = 0;
  let s = state;
  for (;;) {
    const tr = undoTransaction(s);
    if (tr === null) break;
    if (!(tr.effects as readonly StateEffect<number>[]).some((e) => e.is(imeSessionMarker) && e.value === sessionId)) break;
    n++;
    s = tr.state;
  }
  return n;
}

/** 结算会话：先取消后提交（§14.2 (c)）；返回判定结果（"none" = 无会话）。editor.ts 只包一层并冲刷 URL。 */
export function settleImeCollapse(view: SettleView): "none" | "cancel" | "commit" | "fallback" {
  const session = imeCollapseSession(view.state);
  if (session === null) return "none";
  const composition = settleComposition(session);
  // 先关会话：undo 事务带 filter:false 不进 transactionFilter，但 field update 仍会把它当外来改文档放弃。
  view.dispatch(view.state.update({ effects: closeImeCollapseSession.of(null) }));
  if (isCancelSession(composition)) {
    undoMarked(view, session.sessionId);
    const expected = cancelRestoreSelection(session, composition);
    if (!view.state.selection.eq(expected)) {
      view.dispatch(view.state.update({ selection: expected, annotations: Transaction.addToHistory.of(false) }));
    }
    return "cancel";
  }
  // 提交：栈顶恰好一个带 marker 的事件 = 单个事件覆盖整个会话。
  if (countMarkedEventsOnTop(view.state, session.sessionId) === 1) {
    view.dispatch(view.state.update({ selection: view.state.selection, userEvent: "select" })); // recordSelectionAfterEdit
    return "commit";
  }
  // 退路：合成重放成单条。
  logImeCollapseDiagnostic("结算退路：会话拆成多个事件，ChangeSet 合成重放"); // i18n-exempt: log
  const finalSelection = view.state.selection;
  undoMarked(view, session.sessionId);
  // 起点校验：撤回到的文档必须等于「preDoc + 改名」，否则放弃重放（不派发、不写坏文档，S14C-P1-2）。
  const expectedStart = renamesInPreDoc(session, composition).apply(session.preDoc);
  if (!view.state.doc.eq(expectedStart)) {
    logImeCollapseDiagnostic("退路起点校验失败：文档与预期不符，放弃重放"); // i18n-exempt: log
    return "fallback";
  }
  const replayChanges = fallbackReplayChanges(session, composition);
  const replaySelection = finalSelection.map(replayChanges.invert(view.state.doc), 1);
  view.dispatch(view.state.update({
    changes: replayChanges,
    selection: replaySelection,
    annotations: [rectEdit.of(true), isolateHistory.of("full")],
    userEvent: "input.type", // S14C-P1-1：不用 input.type.compose（CM 无条件并组），input.type + isolateHistory full 另起事件。
  }));
  view.dispatch(view.state.update({ selection: view.state.selection, userEvent: "select" })); // recordSelectionAfterEdit
  return "fallback";
}

