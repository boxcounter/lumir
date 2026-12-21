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
