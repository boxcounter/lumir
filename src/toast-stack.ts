// 提示条堆叠的纯逻辑（change propose-toast-stack-dec11，design §3 / §5）：自动消失时长映射、
// 合并键、瞬态上限的收起次序。零 DOM、零依赖——`src/main.ts` 的 `showToast` 只负责 DOM 与计时器，
// 判据落在这里，单测（tests/unit/toast-stack.test.ts）可以直接驱动。
//
// 名词：**常驻型**（persistent）= 没有自动消失计时的提示条，与语气无关；**带动作的自动消失**
// （actioned）= 带动作按钮、会自动消失的提示条（撤销类：可用窗口就是它的可见期）；**瞬态**
// （transient）= 会自动消失且没有动作按钮的提示条。

/** 提示条的语气。`success` 带 ✓ 前缀（只用于「用户动作已成功完成」的确认），`neutral` 不带；
 *  `error`（change add-eink-error-markers-dec11）带 ✕ 前缀、提示条内竖条与关闭钮，只用于**后端失败**
 *  （命令拒绝、错误信封、后端事件携带的失败码；文案经 `errorText` 取表或经 `errorMessage` 套模板都算）；
 *  前端本地判定的一次性轻提示（含浏览器剪贴板失败）保持原语气。
 *  这是语气集合的唯一真源：时长映射与收起次序都按它派生，新增语气时编译器会在这里报缺项。 */
export type ToastTone = "neutral" | "success" | "error";

export type ToastKind = "persistent" | "actioned" | "transient";

/** 同一个堆叠里瞬态提示条同时在场的上限（Alex 2026-12-11 裁决）。 */
export const TRANSIENT_CAP = 3;

/** 自动消失时长（ms），**唯一一处**映射：「语气 × 有无动作按钮」。合并重置计时与收起时的
 *  剩余时间都读这一处，`showToast` 里不得再出现 3500 / 8000 字面量。 */
const LIFETIME_MS: Record<ToastTone, { plain: number; actioned: number }> = {
  neutral: { plain: 3500, actioned: 8000 },
  success: { plain: 3500, actioned: 8000 },
  // error 无论有无动作按钮都停 8 秒（Alex 2026-12-11 21:10 裁决「8秒」；与带动作的提示条同档）。
  error: { plain: 8000, actioned: 8000 },
};

export function lifetimeMs(tone: ToastTone, hasActions: boolean): number {
  const entry = LIFETIME_MS[tone];
  return hasActions ? entry.actioned : entry.plain;
}

/** 是否追加关闭钮与 Escape 关闭：显式 dismissible 的常驻提示，或 error 语气（会自动消失，但用户
 *  MAY 提前关）。判据只在这一处，`showToast` 的关闭钮、Escape 监听与焦点回还都读它。 */
export function isClosable(tone: ToastTone, sticky: boolean, dismissible: boolean): boolean {
  return (sticky && dismissible) || tone === "error";
}

/** 分类：常驻（sticky）优先，其次看有无动作按钮。 */
export function toastKindOf(sticky: boolean, hasActions: boolean): ToastKind {
  if (sticky) return "persistent";
  return hasActions ? "actioned" : "transient";
}

/** 合并键：文案 + 语气（语气不同的同文案不合并）。 */
export function mergeKey(text: string, tone: ToastTone): string {
  return `${tone}\u0000${text}`;
}

/** 收起次序里「普通语气」：neutral / success 先于其它语气被收起。写成对普通语气的判断而不是
 *  对某个具体语气（如 error）的判断，所以新增语气不需要改这里——它因不在此列自然后收起。 */
function isOrdinaryTone(tone: ToastTone): boolean {
  return tone === "neutral" || tone === "success";
}

/** 堆叠里一条提示条的判据快照（`order` = 进入堆叠的先后，DOM 序）。 */
export interface StackEntry {
  id: number;
  kind: ToastKind;
  tone: ToastTone;
  /** 距自动消失还剩多少 ms；常驻型没有计时，此字段不被读取。 */
  remainingMs: number;
}

/**
 * 一条**新的瞬态**要进入堆叠时，若现有瞬态已达上限，返回要提前收起的那一条的 id，否则 null。
 * 只有 `transient` 参与与计数；`persistent` / `actioned` 既不计入上限也不会被选中。
 * 次序：先在普通语气（neutral / success）的瞬态里取剩余时间最短的；没有普通语气的才在其余语气里
 * 取剩余时间最短的；剩余时间相同取先进入的（`entries` 按进入先后排列）。
 */
export function pickEviction(entries: readonly StackEntry[], cap: number = TRANSIENT_CAP): number | null {
  const transients = entries.filter((entry) => entry.kind === "transient");
  if (transients.length < cap) return null;
  const ordinary = transients.filter((entry) => isOrdinaryTone(entry.tone));
  const pool = ordinary.length > 0 ? ordinary : transients;
  let victim = pool[0];
  for (const entry of pool) {
    if (entry.remainingMs < victim.remainingMs) victim = entry;
  }
  return victim.id;
}
