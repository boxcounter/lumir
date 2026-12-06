// 退出前的确认弹框（change add-quit-save-all-dialog-nov27；change quit-discard-all-dec06 起
// 提供「放弃全部并退出」的两阶段出口）。
//
// 缺陷现场：dirty 时 ⌘Q / 关窗被后端守卫拦下，前端只弹右下角 sticky toast（旧 D232），
// 用户视线在左上角编辑器，看不到提示。本模块把拦截做成**居中模态**：
//   - 初始阶段：说明 + 「保存全部并退出」（主按钮）/「放弃全部并退出…」（danger、分离、
//     非默认焦点）/「取消」；
//   - 第二确认：同一个 card 换成「放弃全部未保存的修改？」+ 实时 dirty 数，默认焦点 Cancel。
//     第一次点 Discard 只换界面，零保存、零退出；最终确认才走显式 discard 退出命令。
//
// 分层：保存 / 备份清理 / 退出的竞态全部在 `src/quit-flow.ts`（无 DOM 单测）；这里只做 DOM、
// 焦点、键盘与可访问性。保存复用 `save-all.ts` 的既有屏障（装配层注入 `saveAll.run`），
// 退出只走受控命令（后端复核 dirty 镜像）；MUST NOT 合成键盘事件。前端 MUST NOT 调用
// `markCleanOf` / 伪造 dirty=false——dirty 真源保持到进程真正退出。
//
// 可访问性合同：`role="dialog"` + `aria-modal` + `aria-labelledby` / `aria-describedby`；
// 背景 `#app` 置 inert（记录打开前的值，关闭时还原——设置面板可能已把它置为 inert）；
// 初始焦点主按钮、第二确认焦点 Cancel；Tab / Shift+Tab 在弹框内循环；两个阶段 Escape 都等同
// 取消；关闭后焦点还原；状态行 `role="status"`（polite）。
//
// 单例与重复事件：`open()` 幂等，已打开直接返回（第二确认页上的重复 quit_blocked 不重置
// 阶段）；保存 / 清理 / 退出在途时取消路径被忽略（否则用户取消后保存完成仍会退出）。

import { onRelabel, t } from "./copy";
import { escapeDisposition, escapeRouter, registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { isImeKeydown } from "./ime-keys";
import { createQuitFlow } from "./quit-flow";
import type { QuitFailure, QuitFlowState } from "./quit-flow";

const LAYER_ID = "quit-save-all-dialog";

const C = {
  title: "D1068",
  body: "D1069",
  primary: "D1070",
  cancel: "D136",
  saving: "D1071",
  saveFailed: "D1072",
  dirtyRace: "D1073",
  quitRefused: "D1074",
  quitting: "D1075",
  discard: "D1118",
  confirmTitle: "D1119",
  confirmBody: "D1120",
  discardFinal: "D1121",
  discarding: "D1122",
  discardFailed: "D1123",
  discardBusy: "D1124",
} as const;

/** 第一次点 Discard 到最终确认之间的最小间隔：同一位置的双击 / 键盘重复不得把第二次事件
 *  当成第二阶段的确认。 */
const CONFIRM_ARM_MS = 500;

type Stage = "choice" | "confirmDiscard";

export interface QuitDialogDeps {
  /** 遮罩挂载点（`document.body`：必须是 `#app` 的兄弟，才能把 `#app` 整体置为 inert）。 */
  mount: HTMLElement;
  /** 打开期间置 `inert` 的背景根（`#app`）。 */
  inertRoot: HTMLElement;
  /** 既有保存全部屏障（`save-all.ts` 的 `run`）。 */
  saveAll(): Promise<boolean>;
  /** 当前是否还有脏标签（全部 pane 的并集）。 */
  anyDirty(): boolean;
  /** 受控退出命令（`ipc.ts` 的 `appQuit`）。 */
  quit(): Promise<void>;
  /** 当前全部脏标签的路径（第二确认的实时 dirty 数与清理清单）。 */
  dirtyPaths(): string[];
  /** discard 入口的前置判据（保存全部在跑 / 有保存写盘在途时为 false）。 */
  canDiscard(): boolean;
  /** 备份静默化（`save-controller.ts` 的 `prepareDiscard`）。 */
  prepareDiscard(paths: string[]): Promise<boolean>;
  /** 显式「放弃全部并退出」命令（`ipc.ts` 的 `appDiscardAllQuit`）。 */
  discardQuit(paths: string[]): Promise<void>;
  /** 清理失败 / 退出被拒后恢复仍 dirty 文档的备份保护。 */
  restoreBackupProtection(paths: string[]): void;
  /** 关闭后没有可还原的打开前元素时的兜底（交还编辑器）。 */
  restoreFocus(): void;
}

export interface QuitDialogHandle {
  /** 打开弹框；已打开时幂等（连续 quit_blocked 不叠弹、不重置确认阶段）。 */
  open(): void;
  /** 关闭弹框（只给取消 / Escape / 点遮罩用；保存、清理或退出在途时忽略）。 */
  close(): void;
  isOpen(): boolean;
  state(): QuitFlowState;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string): HTMLButtonElement {
  const node = element("button", className);
  node.type = "button";
  return node;
}

export function createQuitDialog(deps: QuitDialogDeps): QuitDialogHandle {
  const overlay = element("div", "lumir-quit-overlay");
  overlay.hidden = true;

  const card = element("section", "lumir-quit-card");
  card.tabIndex = -1;
  card.id = "lumir-quit-dialog";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");

  const title = element("h2", "lumir-quit-title");
  title.id = "lumir-quit-title";
  card.setAttribute("aria-labelledby", title.id);

  const body = element("p", "lumir-quit-body");
  body.id = "lumir-quit-body";
  card.setAttribute("aria-describedby", body.id);

  const status = element("p", "lumir-quit-status");
  status.setAttribute("role", "status");

  const actions = element("div", "lumir-quit-actions");
  const discardButton = button("lumir-quit-btn lumir-quit-btn-danger");
  const cancelButton = button("lumir-quit-btn lumir-quit-btn-secondary");
  const primaryButton = button("lumir-quit-btn lumir-quit-btn-primary");
  // danger 在前、CSS 用 `margin-right:auto` 与其他动作隔开；主按钮保持在最右（macOS 习惯）。
  actions.append(discardButton, cancelButton, primaryButton);

  card.append(title, body, status, actions);
  overlay.append(card);
  deps.mount.append(overlay);

  let returnFocus: HTMLElement | null = null;
  let previousInert = false;
  let stage: Stage = "choice";
  let confirmEnteredAt = 0;

  const flow = createQuitFlow({
    saveAll: deps.saveAll,
    anyDirty: deps.anyDirty,
    quit: deps.quit,
    dirtyPaths: deps.dirtyPaths,
    canDiscard: deps.canDiscard,
    prepareDiscard: deps.prepareDiscard,
    discardQuit: deps.discardQuit,
    restoreBackupProtection: deps.restoreBackupProtection,
    onState: (state, failure) => render(state, failure),
  });

  function render(state: QuitFlowState, failure?: QuitFailure): void {
    const confirm = stage === "confirmDiscard";
    const busy = state === "saving" || state === "discarding" || state === "quitting";
    primaryButton.disabled = busy;
    cancelButton.disabled = busy;
    discardButton.disabled = busy;
    // 第二确认不再展示「保存全部并退出」：同一 card 只保留最终确认与取消。
    primaryButton.hidden = confirm;
    card.setAttribute("aria-busy", busy ? "true" : "false");

    title.textContent = confirm ? t(C.confirmTitle) : t(C.title);
    // dirty 数实时读取：最终确认前的保存完成 / 放弃会让计数变化，不能用打开弹框时的快照。
    body.textContent = confirm
      ? t(C.confirmBody, { count: String(deps.dirtyPaths().length) })
      : t(C.body);
    discardButton.textContent = confirm ? t(C.discardFinal) : t(C.discard);
    cancelButton.textContent = t(C.cancel);
    primaryButton.textContent = t(C.primary);

    if (state === "saving") {
      status.textContent = t(C.saving);
      status.dataset.tone = "muted";
    } else if (state === "discarding") {
      status.textContent = t(C.discarding);
      status.dataset.tone = "muted";
    } else if (state === "quitting") {
      status.textContent = t(C.quitting);
      status.dataset.tone = "muted";
    } else if (state === "failed") {
      status.textContent =
        failure === "cleanup"
          ? t(C.discardFailed)
          : failure === "busy"
            ? t(C.discardBusy)
            : failure === "dirty"
              ? t(C.dirtyRace)
              : failure === "quit"
                ? t(C.quitRefused)
                : t(C.saveFailed);
      status.dataset.tone = "error";
      // 禁用按钮会把焦点送回 body（浏览器行为）；失败后把焦点放回安全动作——第二确认是
      // Cancel（点击可能仍停在 destructive 上），初始阶段是主按钮；MUST NOT 落到 destructive。
      if (confirm) cancelButton.focus();
      else if (!card.contains(document.activeElement)) primaryButton.focus();
    } else {
      status.textContent = "";
      delete status.dataset.tone;
    }
  }

  function relabel(): void {
    render(flow.state(), flow.failure() ?? undefined);
  }

  function focusables(): HTMLElement[] {
    return [...card.querySelectorAll<HTMLElement>("button, [tabindex]")].filter(
      (node) =>
        !node.hasAttribute("disabled") &&
        node.tabIndex >= 0 &&
        node.getClientRects().length > 0,
    );
  }

  function moveFocus(backward: boolean): void {
    const stops = focusables();
    if (stops.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const index = active === null ? -1 : stops.indexOf(active);
    const next =
      index < 0 ? (backward ? stops.length - 1 : 0) : (index + (backward ? -1 : 1) + stops.length) % stops.length;
    stops[next]?.focus();
  }

  function setStage(next: Stage): void {
    if (stage === next) return;
    stage = next;
    confirmEnteredAt = next === "confirmDiscard" ? Date.now() : 0;
    render(flow.state(), flow.failure() ?? undefined);
    if (next === "confirmDiscard") cancelButton.focus();
    else primaryButton.focus();
  }

  function requestCancel(): void {
    // 保存 / 清理 / 退出在途：取消意图被消费但不关层（否则保存完成后仍会退出）。
    const state = flow.state();
    if (state === "saving" || state === "discarding" || state === "quitting") return;
    close();
  }

  function open(): void {
    if (!overlay.hidden) {
      // 已在退出中又收到拦截 = 后端没有放行（如 ExitRequested 再次看到 dirty）：回到失败态、
      // 重新启用动作，让用户手动重试；不叠弹、不自动重试。其余状态（含第二确认页）的重复
      // 拦截是 no-op，MUST NOT 重置阶段。
      flow.noteQuitBlocked();
      return;
    }
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousInert = deps.inertRoot.inert;
    stage = "choice";
    confirmEnteredAt = 0;
    overlay.hidden = false;
    deps.inertRoot.inert = true;
    registerEscapeLayer(LAYER_ID, requestCancel);
    flow.reset();
    render(flow.state(), flow.failure() ?? undefined);
    primaryButton.focus();
  }

  function close(): void {
    if (overlay.hidden) return;
    overlay.hidden = true;
    deps.inertRoot.inert = previousInert;
    unregisterEscapeLayer(LAYER_ID);
    stage = "choice";
    confirmEnteredAt = 0;
    flow.reset();
    const target = returnFocus;
    returnFocus = null;
    if (target !== null && target.isConnected) target.focus();
    else deps.restoreFocus();
  }

  primaryButton.addEventListener("click", () => {
    void flow.saveAndQuit();
  });
  discardButton.addEventListener("click", () => {
    if (stage === "choice") {
      // 第一点击只换界面：零保存、零清理、零退出。
      setStage("confirmDiscard");
      return;
    }
    // 阶段切换的同一位置双击 / 双触发：第二次点击必须被吞掉，不能直接成为最终确认。
    if (Date.now() - confirmEnteredAt < CONFIRM_ARM_MS) return;
    void flow.discardAndQuit();
  });
  cancelButton.addEventListener("click", () => requestCancel());

  overlay.addEventListener("mousedown", (event) => {
    if (event.target === overlay) requestCancel();
  });

  overlay.addEventListener("keydown", (event) => {
    if (isImeKeydown(event)) return;
    if (event.defaultPrevented) return;
    const topLayer = escapeRouter.top();
    if (topLayer !== null && topLayer.id !== LAYER_ID) {
      if (escapeRouter.handle(event)) return;
    }
    const disposition = escapeDisposition(event);
    if (disposition === "close") {
      event.preventDefault();
      requestCancel();
      return;
    }
    if (disposition === "swallow") {
      event.preventDefault();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      moveFocus(event.shiftKey);
    }
  });

  relabel();
  onRelabel(relabel);

  return {
    open,
    close: requestCancel,
    isOpen: () => !overlay.hidden,
    state: () => flow.state(),
  };
}
