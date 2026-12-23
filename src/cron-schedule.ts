// 小时级调度摘要（列表 `cron-view.ts` 与批准卡 `harness-panel.ts` 共用同一取值点——
// REVIEW.md「同一语义两处真源」条：同一语义只应有一处产出）。
import { t } from "./copy";

/** 小时级调度摘要：英文单数用 D1479「Every hour (from {time})」，复数英文与中文用
 *  D1467「每 {n} 小时 / Every {n} hours」。中文无单复数区分，D1479 的中文列与 D1467(n=1)
 *  同文，因此按 n 是否为 1 选键即可，不必显式判语言。 */
export function hourlyScheduleText(everyHours: number, at: string): string {
  return everyHours === 1 ? t("D1479", { time: at }) : t("D1467", { n: everyHours, time: at });
}