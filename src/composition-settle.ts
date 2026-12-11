import type { EditorView } from "@codemirror/view";

export type CompositionSettleConsumer = "lists" | "link-suggest" | "skill-menu" | "selection-shape" | "rect-ime" | "url-title" | "linear-ime";

const timers = new WeakMap<EditorView, Map<CompositionSettleConsumer, ReturnType<typeof setTimeout>>>();

export function cancelCompositionSettle(view: EditorView, consumer: CompositionSettleConsumer): void {
  const byConsumer = timers.get(view);
  const timer = byConsumer?.get(consumer);
  if (timer !== undefined) clearTimeout(timer);
  byConsumer?.delete(consumer);
}

/** 等 CM 回读最终组合文本后再执行一次；绝不在 pending MutationRecord 上 dispatch。
 *  放弃分支（DOM 已断开 / pending 与 compositionStarted 超过重试上限）回调 `gaveUp`——
 *  IME 收拢会话（consumer "rect-ime"）据此跑一次结算 / 放弃（design.md §14.2 的结算超时结束条件；
 *  DS14-R2-P2-3：这两条放弃分支要回调会话，不能静默 return）。 */
export function scheduleCompositionSettle(
  view: EditorView,
  consumer: CompositionSettleConsumer,
  settled: () => void,
  attempt = 0,
  gaveUp?: () => void,
): void {
  cancelCompositionSettle(view, consumer);
  let byConsumer = timers.get(view);
  if (byConsumer === undefined) {
    byConsumer = new Map();
    timers.set(view, byConsumer);
  }
  byConsumer.set(consumer, setTimeout(() => {
    byConsumer?.delete(consumer);
    if (!view.dom.isConnected) {
      gaveUp?.();
      return;
    }
    const observer = (view as unknown as { observer?: { pendingRecords(): readonly unknown[] } }).observer;
    const pending = observer ? observer.pendingRecords().length : -1;
    if (pending > 0) {
      if (attempt < 200) {
        scheduleCompositionSettle(view, consumer, settled, attempt + 1, gaveUp);
        return;
      }
      gaveUp?.();
      return;
    }
    if (view.compositionStarted) {
      if (attempt < 25) {
        scheduleCompositionSettle(view, consumer, settled, attempt + 1, gaveUp);
        return;
      }
      gaveUp?.();
      return;
    }
    settled();
  }, attempt === 0 ? 0 : 8));
}

