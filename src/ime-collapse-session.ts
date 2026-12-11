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
import { isolateHistory, undoDepth } from "@codemirror/commands";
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
  /** 收拢前撤销栈深度（undoDepth）。 */
  depthBefore: number;
  /** 收拢前的选区（取消后要恢复；经改名映射）。 */
  preSelection: EditorSelection;
  /** 收拢之后按文档序的每条改动。 */
  edits: ImeCollapseEdit[];
}

/** 收拢事务携带的会话开启 effect（field update 据此开启会话）。 */
export const openImeCollapseSession = StateEffect.define<{
  preDoc: Text;
  collapseChange: ChangeSet;
  depthBefore: number;
  preSelection: EditorSelection;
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
  open: ReturnType<typeof openImeCollapseSession.of>;
} | null {
  if (state.readOnly || state.selection.main.empty) return null;
  const shape = selectionShape(state);
  if (shape.kind === "linear") return null;
  const plan = planShapeEdit(state, shape, { kind: "type", text: "" });
  if (plan === null || !plan.ok) return null;
  return {
    changes: plan.changes,
    selection: plan.selection,
    open: openImeCollapseSession.of({
      preDoc: state.doc,
      collapseChange: plan.changes,
      depthBefore: undoDepth(state),
      preSelection: state.selection,
    }),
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

/** (e) 多行矩形 / 组合形状的收拢：改写 CM compositionstart observer 派发的那条 userEvent "input" 删除为收拢计划；
 *  首拍回读改写只作兜底、命中即落诊断（改写的组合拍保留原 userEvent）。 */
export function imeCollapseFilter(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged) return tr;
    const userEvent = tr.annotation(Transaction.userEvent);
    const state = tr.startState;
    // 主路径：CM compositionstart observer 的 "input" 删除（多行矩形 / 组合；单行矩形 CM 不派发删除、由 handler 收拢）。
    if (userEvent === "input") {
      const shape = selectionShape(state);
      if (shape.kind !== "linear" && !(shape.kind === "rect" && shape.rowTop === shape.rowBottom)) {
        const plan = collapsePlanForState(state);
        if (plan !== null) {
          return [{ changes: plan.changes, selection: plan.selection, effects: plan.open, annotations: [rectEdit.of(true), isolateHistory.of("before")], userEvent: "input.type.compose.start", scrollIntoView: tr.scrollIntoView }];
        }
      }
      return tr;
    }
    // 兜底：组合首拍到达时仍有非线性选区、且没有会话（compositionstart 收拢没发生）：收拢 + 首拍文本，落诊断。
    if (userEvent === "input.type.compose.start" && imeCollapseSession(state) === null) {
      const shape = selectionShape(state);
      if (shape.kind !== "linear") {
        const plan = collapsePlanForState(state);
        if (plan !== null) {
          logImeCollapseDiagnostic("首拍回读兜底收拢（compositionstart 收拢未发生）"); // i18n-exempt: log
          const rebasedBeat = tr.changes.map(plan.changes);
          const changes = plan.changes.compose(rebasedBeat);
          const selection = EditorSelection.single(rebasedBeat.mapPos(plan.selection.main.head, 1));
          return [{ changes, selection, effects: plan.open, annotations: [rectEdit.of(true), isolateHistory.of("before")], userEvent: "input.type.compose.start", scrollIntoView: tr.scrollIntoView }];
        }
      }
    }
    return tr;
  });
}

