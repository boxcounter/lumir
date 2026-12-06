// 退出弹框的**纯逻辑层**（change add-quit-save-all-dialog-nov27；discard 两阶段由
// change quit-discard-all-dec06 接入）。
//
// 为什么与 DOM 分开：退出是唯一会结束进程的动作，保存 / 备份清理 / 退出之间的竞态（保存期间
// 新 dirty、弹框关闭后保存才完成、重复触发、退出被后端拒绝、备份写到一半）必须能在无 DOM、
// 无 Tauri 的单测里驱动。视图层（`src/quit-dialog.ts`）只负责渲染状态、焦点与键盘；本模块
// 不碰 DOM、不取文案。
//
// 两条出口共用单飞与代次：
//   1. 保存全部并退出（既有）：保存屏障成功 → 本地复查无新 dirty → 受控退出；
//   2. 放弃全部并退出（本 change）：备份静默化（取消待写、等完在途）→ 显式 discard 退出命令。
//      **不调用保存屏障**，也不以「无 dirty」为条件；dirty 真源一直保持到进程结束。
//
// 代次（generation）只服务一件事：弹框关闭 / 复位之后，**在途**的保存 / 清理完成不得补发一次
// 退出。没有它，用户在保存期间关掉弹框（防御性分支，正常 UI 已禁用），保存完成时会静默退出。
//
// discard 的失败恢复：清理失败或退出被拒时，尚未退出的进程仍持有脏缓冲——必须让
// `restoreBackupProtection` 把备份保护重新建立起来，否则用户留在应用里的修改会失去崩溃备份。

/** 退出流程的状态。`closed` 是视图的显隐，不属于本状态机。 */
export type QuitFlowState = "idle" | "saving" | "discarding" | "quitting" | "failed";

/** 失败原因：保存未闭环 / 保存后又出现新 dirty / 清理准备失败 / 有写盘在途 / 退出未被受理。 */
export type QuitFailure = "save" | "dirty" | "cleanup" | "busy" | "quit";

export interface QuitFlowDeps {
  /** 既有保存全部屏障（`save-all.ts` 的 `run`）：只有全部成功才返回 true。 */
  saveAll(): Promise<boolean>;
  /** 当前是否还有脏标签（全部 pane 的并集）；在屏障成功之后同步复查。 */
  anyDirty(): boolean;
  /** 受控退出命令；reject = 后端拒绝（dirty 镜像仍为 true）或通道失败。 */
  quit(): Promise<void>;
  /** 当前全部脏标签的 vault 相对路径（实时读取；第二确认与清理都以这一份为准）。 */
  dirtyPaths(): string[];
  /** discard 入口的前置判据：已有保存 / 写盘在途时不得开始清理（不自动排队补做）。 */
  canDiscard(): boolean;
  /** 备份静默化：取消待写 debounce、阻止新备份、await 在途备份；false = 不能安全开始。 */
  prepareDiscard(paths: string[]): Promise<boolean>;
  /** 显式「放弃全部并退出」命令；reject = 后端拒绝 / 通道失败。 */
  discardQuit(paths: string[]): Promise<void>;
  /** 清理失败 / 退出被拒后恢复仍 dirty 文档的备份保护（幂等）。 */
  restoreBackupProtection(paths: string[]): void;
  /** 状态变化（视图据此渲染；失败原因只在 `failed` 时给出）。 */
  onState(state: QuitFlowState, failure?: QuitFailure): void;
}

export interface QuitFlow {
  /** 执行一次「保存全部并退出」；返回本次是否真的发出了退出请求（失败 / 并发 / 代次失效都是 false）。 */
  saveAndQuit(): Promise<boolean>;
  /** 执行一次「放弃全部并退出」；返回本次是否真的发出了 discard 退出请求。 */
  discardAndQuit(): Promise<boolean>;
  /** 复位：推进代次并回到 idle。在途保存 / 清理的完成结果随之作废（不补退出）。 */
  reset(): void;
  /** 退出在途时后端又拦下了一次（例如 ExitRequested 再次看到 dirty）：回到 failed(quit)，
   *  让用户手动重试。不是 quitting 时是 no-op（重复拦截不改变当前状态）。 */
  noteQuitBlocked(): void;
  state(): QuitFlowState;
  failure(): QuitFailure | null;
}

export function createQuitFlow(deps: QuitFlowDeps): QuitFlow {
  let state: QuitFlowState = "idle";
  let failure: QuitFailure | null = null;
  let generation = 0;
  /** 已静默化、尚未被清理闭环的路径。退出答应后进程结束；失败 / 复位时据此恢复备份保护。 */
  let pendingDiscardPaths: string[] | null = null;

  const set = (next: QuitFlowState, why: QuitFailure | null = null): void => {
    state = next;
    failure = why;
    deps.onState(next, why ?? undefined);
  };

  /** 恢复备份保护（幂等）：只在确实进入过静默化时调用一次；复位 / 失败路径共用。 */
  function restoreProtection(): void {
    if (pendingDiscardPaths === null) return;
    const paths = pendingDiscardPaths;
    pendingDiscardPaths = null;
    deps.restoreBackupProtection(paths);
  }

  async function saveAndQuit(): Promise<boolean> {
    // 单飞：保存 / 退出 / 清理在途时重复触发一律拒绝（视图也禁用按钮，这里是第二道，
    // 不靠 UI 单独承担）。
    if (state === "saving" || state === "discarding" || state === "quitting") return false;
    const gen = ++generation;
    set("saving");
    let saved: boolean;
    try {
      saved = await deps.saveAll();
    } catch {
      saved = false;
    }
    // 弹框已关闭 / 已复位：本次保存的完成结果不得补发退出。
    if (gen !== generation) return false;
    if (!saved) {
      set("failed", "save");
      return false;
    }
    // 屏障成功之后、退出之前的最后一道本地复查（后端命令还会复核 dirty 镜像）。
    if (deps.anyDirty()) {
      set("failed", "dirty");
      return false;
    }
    set("quitting");
    try {
      await deps.quit();
    } catch {
      if (gen !== generation) return false;
      set("failed", "quit");
      return false;
    }
    // 退出命令受理后进程即将结束；即使 invoke 提前 resolve，也不回退状态、不重试。
    if (gen !== generation) return false;
    return true;
  }

  async function discardAndQuit(): Promise<boolean> {
    if (state === "saving" || state === "discarding" || state === "quitting") return false;
    // 有保存 / 写盘在途：拒绝并留在安全动作，不排队、不自动补做（用户稍后自己再确认）。
    if (!deps.canDiscard()) {
      set("failed", "busy");
      return false;
    }
    const paths = deps.dirtyPaths();
    const gen = ++generation;
    set("discarding");
    let prepared: boolean;
    try {
      prepared = await deps.prepareDiscard(paths);
    } catch {
      prepared = false;
    }
    if (gen !== generation) {
      // 弹框已复位：清理准备已经可能关掉了备份排期，恢复保护后再作废本次结果。
      deps.restoreBackupProtection(paths);
      return false;
    }
    if (!prepared) {
      deps.restoreBackupProtection(paths);
      set("failed", "cleanup");
      return false;
    }
    pendingDiscardPaths = paths;
    set("quitting");
    try {
      await deps.discardQuit(paths);
    } catch {
      restoreProtection();
      if (gen !== generation) return false;
      set("failed", "quit");
      return false;
    }
    // 退出命令受理后进程即将结束。代次失效（退出途中又被拦截）时由 noteQuitBlocked 恢复保护。
    if (gen !== generation) {
      restoreProtection();
      return false;
    }
    return true;
  }

  function reset(): void {
    generation += 1;
    restoreProtection();
    if (state !== "idle" || failure !== null) set("idle");
  }

  function noteQuitBlocked(): void {
    if (state !== "quitting") return;
    // 在途退出请求的代次作废：它此后无论 resolve 还是 reject 都不得再改状态 / 报成功。
    generation += 1;
    restoreProtection();
    set("failed", "quit");
  }

  return {
    saveAndQuit,
    discardAndQuit,
    reset,
    noteQuitBlocked,
    state: () => state,
    failure: () => failure,
  };
}
