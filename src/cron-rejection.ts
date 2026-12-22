// cron 被拒点击提示的纯逻辑（change fix-cron-rejection-notice-dec21）：按 code 分流、锚点解析与
// 收口分档。零 DOM、零依赖——src/main.ts 只负责 DOM 与定位，判据落在这里（单测直接驱动）。
// 时长与关闭钮仍由 src/toast-stack.ts 的唯一映射派生（lifetimeMs / isClosable / toastKindOf），
// 这里不另立时长档、不复制数值。

/** 两条点击被拒 code（语义见 src/copy.ts 的 cronNoticeTone；投递连续失败不在本 change 改动面）。 */
export const CRON_CLICK_REJECTION_CODES: ReadonlySet<string> = new Set([
  "cron_click_task_deleted",
  "cron_click_notice_stale",
]);

/** `cron:notice` 载荷是否属于「点击被拒」两条 code（走 cron 锚点，其余仍走 harnessPaneMount）。 */
export function isCronClickRejection(code: string | undefined): boolean {
  return code !== undefined && CRON_CLICK_REJECTION_CODES.has(code);
}

/** 一条被拒提示的呈现计划：锚点 + 收口（有无动作钮 / 是否常驻可关闭）。时长与关闭钮由调用方
 *  经 toast-stack 的既有映射派生——neutral 有动作 = 8000ms，sticky && dismissible = 常驻可关闭。 */
export interface CronRejectionPlan {
  anchor: "indicator" | "modeline-right";
  hasAction: boolean;
  sticky: boolean;
  dismissible: boolean;
}

/** 收口分档 + 锚点解析（有有效任务 = cron 指示钮在场）：
 *  - 有有效任务 → 锚指示钮，带「打开定时任务」动作钮（自动消失）；
 *  - 无有效任务 → 回退 modeline 右段，无动作钮 + 常驻可关闭。MUST NOT 回落正文区。 */
export function cronRejectionPlan(hasTasks: boolean): CronRejectionPlan {
  if (hasTasks) {
    return { anchor: "indicator", hasAction: true, sticky: false, dismissible: false };
  }
  return { anchor: "modeline-right", hasAction: false, sticky: true, dismissible: true };
}

/** 指示钮首次状态的闸门（fix-cron-rejection-variant-dec22）：冷启动重放时，被拒提示可能早于
 *  首次 cron:state 到达——指示钮仍是初始隐藏态，据此判「有无有效任务」会把有任务的场景误判成
 *  无任务档。闸门跟踪首次状态是否已应用，并提供「等它已知」的异步面；超时兜底后由调用方读当时
 *  状态决定，MUST NOT 丢失提示。零 DOM、零依赖，单测直接驱动。
 *
 *  残余（已明账，按裁决只补注释、不改逻辑）：
 *  - 超时后不置位：若首次状态事件丢失，之后每条被拒提示都要再等 2 秒兜底（不丢提示，只多等）；
 *  - 首次 cron:state 迟到超过 2 秒：提示会以错档上屏且不会自愈——后续 cron:state 只重定位锚点、
 *    不改已上屏提示的档位。正常路径下 BridgeReady 必定在重放后 emit_indicator
 *    （src-tauri/src/lib.rs:1467-1471），2 秒足够。 */
export class CronIndicatorGate {
  private known = false;
  private waiters: Array<() => void> = [];

  /** 首次状态是否已应用（applyIndicator / onIndicatorChange 之后为 true）。 */
  isKnown(): boolean {
    return this.known;
  }

  /** 标记首次状态已应用。幂等：后续调用不再唤醒任何等待者。 */
  markKnown(): void {
    if (this.known) return;
    this.known = true;
    const waiters = this.waiters;
    this.waiters = [];
    for (const wake of waiters) wake();
  }

  /** 等首次状态已知。已知则立即 resolve true；超时则 resolve false（兜底，调用方读当时状态）。 */
  waitKnown(timeoutMs: number): Promise<boolean> {
    if (this.known) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      let timedOut = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const wake = (): void => {
        if (timer !== null) clearTimeout(timer);
        resolve(!timedOut);
      };
      timer = setTimeout(() => {
        timedOut = true;
        this.waiters = this.waiters.filter((w) => w !== wake);
        wake();
      }, timeoutMs);
      this.waiters.push(wake);
    });
  }
}
