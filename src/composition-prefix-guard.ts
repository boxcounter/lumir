// 输入法组合删空时，组合起点之前的源码 MUST 逐字节不变（change retire-bare-marker-editing-state；合同
// docs/specs/lists.md L6「组合删除不越过组合起点」）。
//
// 现场（2026-12-13 真机 999r P2 / 999t，系统拼音 + WKWebView）：在 `- a` 下的 `  1. ` 行尾组合 pingguo，再逐个退格
// 删空。WebKit 的 pending composition 删除不可取消（`isBeforeInputEventCancelable` 为 false），它先删 marked text，
// 再把组合前紧邻的 marker 形可编辑文本 `1. ` 一起删掉；CM 的 DOM 回读把两次删除都写进 state（两条
// `input.type.compose` 事务，组合期内、compositionend 之前）。同一构建上普通文字 `  ab ` 不被吞（999t c1）。
// 撤销裸 marker 编辑态之前，这类行光标驻留时 `1. ` 被不可编辑的 marker widget 替换，WebKit 吞不到——那是旧编辑态的
// 副作用保护；按字面显示后保护消失，故在状态层补这条防线（不动渲染，ADR 0012）。
//
// 手段：transaction filter。组合进行中（compositionstart 记下起点，到 compositionend 之后的同一任务为止），
// CM 的组合期 DOM 回读事务（`input.type.compose`）若删到组合起点之前，把删除收窄到起点之后；显式编辑命令不受约束；起点之前的源码原样保留。被 WebKit 从 DOM 里删掉、但 state
// 保留下来的那段文字由 CM 的回读脏标记重绘回 DOM（chromium 探针实测 state 与 DOM 一致，见
// tests/visual/scenes/composition-prefix-guard.spec.ts）。只收窄**纯删除**；带插入的变更不改写（不猜意图）。

import { EditorState, Transaction } from "@codemirror/state";
import type { ChangeSpec, Extension, TransactionSpec } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";

/** 组合起点的持有者：一个 EditorView 一份（由 `compositionPrefixGuard` 的事件处理器维护）。 */
export interface CompositionAnchor {
  /** 当前组合的起点（源码位置）；不在组合里为 null。 */
  start: number | null;
  /** 代次：compositionend 后延迟清空时用来识别「其间又开始了新组合」。 */
  generation: number;
  /** compositionend 已到、延迟清空尚未执行（这一拍内 CM 可能还会 flush 回读）。 */
  ending: boolean;
}

export function createCompositionAnchor(): CompositionAnchor {
  return { start: null, generation: 0, ending: false };
}

/** 纯判定：把 `tr` 中删到 `start` 之前的纯删除收窄到 `start` 之后；不需要改写时返回 null。
 *
 *  **前提**：被改写的是 CM 的 DOM 回读事务（`@codemirror/view` 的 applyDOMChange），它今天只携带 changes、主选区、
 *  `userEvent` 与 `scrollIntoView`。改写后的 spec 只复制 changes、主选区、effects、`scrollIntoView` 与 `userEvent`——
 *  其余 annotation 与次选区会被丢掉。若以后有别的 transactionFilter 先给 compose 回读事务加 annotation（filter 按注册
 *  逆序执行，后注册的先跑），或 CM 的回读开始携带多选区，必须在这里一并复制，否则会被静默丢掉。 */
export function clampCompositionPrefix(tr: Transaction, start: number): TransactionSpec | null {
  if (!tr.docChanged) return null;
  let touches = false;
  let mixed = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (fromA < start && toA > fromA) {
      touches = true;
      if (inserted.length > 0) mixed = true;
    }
  });
  if (!touches || mixed) return null;
  const changes: ChangeSpec[] = [];
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (fromA < start && inserted.length === 0) {
      if (toA > start) changes.push({ from: start, to: toA });
      return;
    }
    changes.push({ from: fromA, to: toA, insert: inserted });
  });
  const next = tr.startState.changes(changes);
  // 选区：原事务的新选区先映回旧文档，再沿收窄后的变更前推；落点不早于组合起点。
  const inverse = tr.changes.invert(tr.startState.doc);
  const mapPos = (pos: number): number => next.mapPos(Math.max(start, inverse.mapPos(pos, 1)), 1);
  const selection = tr.selection
    ? { anchor: mapPos(tr.newSelection.main.anchor), head: mapPos(tr.newSelection.main.head) }
    : undefined;
  const userEvent = tr.annotation(Transaction.userEvent);
  return {
    changes: next,
    selection,
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    annotations: userEvent === undefined ? [] : [Transaction.userEvent.of(userEvent)],
  };
}

/** 编辑器扩展：维护组合起点，并用 transaction filter 守住「组合删除不越过组合起点」。`anchor` 缺省时自建一份；
 *  单测传入自己的 anchor 直接设定起点（不依赖 DOM 事件）。 */
export function compositionPrefixGuard(anchor: CompositionAnchor = createCompositionAnchor()): Extension {
  return [
    EditorView.domEventHandlers({
      compositionstart: (_event, view) => {
        const main = view.state.selection.main;
        anchor.start = Math.min(main.anchor, main.head);
        anchor.generation += 1;
        anchor.ending = false;
        return false;
      },
      compositionend: () => {
        // 不在 compositionend 当拍清空：CM 会在组合结束时 flush 尚未读取的 DOM 变动，那次回读同样要受约束。
        const generation = anchor.generation;
        anchor.ending = true;
        setTimeout(() => {
          if (anchor.generation !== generation) return;
          anchor.start = null;
          anchor.ending = false;
        }, 0);
        return false;
      },
    }),
    // 兜底：组合已结束（`compositionStarted` 为假）却没收到 compositionend（失焦、宿主打断等）时，在下一次 view
    // 更新里清空起点——否则陈旧的起点会让之后的普通删除被错误收窄。filter 先于本插件运行，组合结束那一拍的
    // DOM 回读仍受约束。
    ViewPlugin.define(() => ({
      update(update) {
        if (anchor.start !== null && !update.view.compositionStarted && !anchor.ending) anchor.start = null;
      },
    })),
    EditorState.transactionFilter.of((tr) => {
      if (anchor.start === null) return tr;
      const start = Math.min(anchor.start, tr.startState.doc.length);
      // 只约束 CM 的组合期 DOM 回读（`input.type.compose`，含 compositionend 之后 50ms 内的那次 flush，见
      // @codemirror/view 的 applyDOMChange）。显式编辑命令（Backspace / 行合并等，`delete.*`）照常执行——
      // compositionend 之后同一同步拍内的 deleteBackward 合法地删到组合起点之前（editor-transition-matrix 的 settling 格）。
      const spec = tr.isUserEvent("input.type.compose") ? clampCompositionPrefix(tr, start) : null;
      const changes = spec ? tr.startState.changes(spec.changes ?? []) : tr.changes;
      anchor.start = changes.mapPos(start, -1);
      return spec ?? tr;
    }),
  ];
}
