// 文本输入面就地键的共享 IME 准入（change fix-input-face-ime-keys-dec02）。
//
// 合同：`docs/specs/text-input-faces.md` 的 T4。三条必须被挡住的确认序（缺陷现场
// `.local/probes/tree-ime-enter-dec02/evidence.json`）：
//   ① `compositionstart` → `Enter(isComposing=true, keyCode=229)`
//   ② `compositionstart` → `Enter(isComposing=false, keyCode=229)`
//   ③ `compositionstart` → `compositionend` → `Enter(isComposing=false, keyCode=13)`
//
// ①② 靠谓词（`isComposing` / `keyCode === 229`）就能挡；③ 是 WebKit 的事件序反转
// （WebKit bug 165004：脚本先收到 `compositionend`，确认 keydown 到达时 `isComposing` 已复位），
// 必须用 `compositionstart` / `compositionend` 自跟踪出一扇短确认窗。本模块把 composer 已有的
// `ImeKeyGate` 原样搬来共享，并给原生输入面一层 `imeEnterAdmission`。
//
// 本模块零 DOM 依赖：只在类型层引用 `EventTarget`，运行期不读 `document` / `window`，
// 因此 `tests/unit/ime-keys.test.ts` 可以在零 DOM 单测里逐条驱动三条序列。
//
// 边界：IME 的候选确认键是**无修饰 Enter**；⇧Enter / ⌘Enter / ⌃Enter / ⌥Enter 不是确认键，
// MUST NOT 被确认窗吞掉。原生输入面的确认拍只让路（调用方不 `preventDefault`、不执行产品
// 动作）；composer 仍保持既有吞键语义（`preventDefault` + 不发送 / 不换行），见
// `src/harness-panel.ts` 的 composer 入口。

/** 输入法组合期 / 确认拍的自报信号（`KeyboardEvent` 满足它；单测用字面量构造）。 */
export interface ImeKeydownLike {
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * 共享 IME 谓词：`isComposing` 为真或 `keyCode === 229`（VK_PROCESSKEY）。
 *
 * 这是「组合期 + 同拍确认」的快速判断，不是完整准入：WebKit end-first 序的确认 keydown
 * 可能 `isComposing=false`、`keyCode=13`，需要 `imeEnterAdmission` 的确认窗。
 */
export function isImeKeydown(event: ImeKeydownLike): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

/**
 * IME 组合期 Enter 拦截门（M361 2.3，原 `src/harness-panel.ts` 内实现，本 change 原样搬移）。
 * WKWebView 下「确认候选」那拍 Enter 的 keydown.isComposing 不可靠——WebKit 先派
 * compositionend 再派确认 keydown（isComposing 已是 false），单看谓词挡不住。改用
 * compositionstart/end 自跟踪 + 双序防线：
 *
 * - Chromium 序（确认 Enter 在组合期内到达）：keydown 分支吞掉，并 endDisarmed——随后的
 *   compositionend 不再开窗，避免用户紧接着再按一次 Enter 想提交时被误吞；
 * - WebKit 序（compositionend 先到）：compositionend 开一扇短确认窗，窗口内紧邻的无修饰
 *   Enter 按确认拍吞掉（consume 后关窗）；
 * - 窗口外 Enter / 非 Enter 键一律放行（不得破坏正常 Enter 与 ⇧Enter）。
 *
 * 纯函数、now 一律外注，假时钟可测。
 */
export interface ImeKeyGate {
  /** compositionstart 之后、compositionend 之前。 */
  composing: boolean;
  /** 确认窗截止（epoch ms）：compositionend 时刻 + IME_CONFIRM_WINDOW_MS；0 = 未开窗。 */
  confirmUntil: number;
  /** 组合期内那拍 Enter 已被吞：随后的 compositionend 不开确认窗。 */
  endDisarmed: boolean;
}

export const IME_CONFIRM_WINDOW_MS = 250;

export function imeKeyGate(): ImeKeyGate {
  return { composing: false, confirmUntil: 0, endDisarmed: false };
}

export function imeGateCompositionStart(gate: ImeKeyGate): ImeKeyGate {
  return { composing: true, confirmUntil: 0, endDisarmed: false };
}

export function imeGateCompositionEnd(gate: ImeKeyGate, now: number): ImeKeyGate {
  return {
    composing: false,
    confirmUntil: gate.endDisarmed ? 0 : now + IME_CONFIRM_WINDOW_MS,
    endDisarmed: false,
  };
}

/** 驱动一拍 keydown：swallow = true 表示「IME 候选确认拍」——调用方须不执行产品动作。 */
export function imeGateKeydown(
  gate: ImeKeyGate,
  key: string,
  now: number,
): { gate: ImeKeyGate; swallow: boolean } {
  if (key === "Enter") {
    if (gate.composing) {
      // Chromium 序的确认拍：吞；compositionend 随后就到，但不再开窗。
      return { gate: { ...gate, endDisarmed: true }, swallow: true };
    }
    if (gate.confirmUntil > now) {
      // WebKit 序的确认拍：吞并关窗；再下一拍 Enter 就是真提交。
      return { gate: { ...gate, confirmUntil: 0 }, swallow: true };
    }
    // 窗口外的真 Enter：放行，顺手清掉过期窗。
    return { gate: { ...gate, confirmUntil: 0 }, swallow: false };
  }
  // 非 Enter 键是真实输入：关掉确认窗（组合期状态不动——编辑键仍走 IME 原生路径）。
  return { gate: { ...gate, confirmUntil: 0 }, swallow: false };
}

/** keydown 里准入判断真正读到的形状（`KeyboardEvent` 满足它；单测用字面量构造）。 */
export interface ImeKeyEventLike extends ImeKeydownLike {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

/**
 * 原生输入面的 Enter 双序准入。
 *
 * - `blocks(event)` 返回 true = 这一拍归输入法：调用方 MUST NOT `preventDefault`、
 *   MUST NOT 执行提交 / 导航 / 新增等产品动作；
 * - 组合期任何键都归输入法；无修饰 Enter 额外置 `endDisarmed`（compositionend 不开窗）；
 * - 组合结束后确认窗内的无修饰 Enter 被吞；⇧ / ⌘ / ⌃ / ⌥ 组合键不是 IME 确认键，放行并关窗；
 * - 非 Enter 键按真实输入处理，关闭确认窗。
 */
export interface ImeEnterAdmission {
  compositionStart(): void;
  compositionEnd(now?: number): void;
  blocks(event: ImeKeyEventLike, now?: number): boolean;
}

/** 无修饰 Enter（IME 候选确认键的唯一形态）。 */
function isPlainEnter(event: ImeKeyEventLike): boolean {
  return (
    event.key === "Enter" &&
    event.shiftKey !== true &&
    event.metaKey !== true &&
    event.ctrlKey !== true &&
    event.altKey !== true
  );
}

export function imeEnterAdmission(): ImeEnterAdmission {
  let gate = imeKeyGate();
  return {
    compositionStart(): void {
      gate = imeGateCompositionStart(gate);
    },
    compositionEnd(now: number = Date.now()): void {
      gate = imeGateCompositionEnd(gate, now);
    },
    blocks(event: ImeKeyEventLike, now: number = Date.now()): boolean {
      if (gate.composing) {
        // 组合期的一切键都归输入法；确认 Enter 随后的 compositionend 不再开窗。
        if (isPlainEnter(event)) gate = { ...gate, endDisarmed: true };
        return true;
      }
      if (isImeKeydown(event)) return true;
      // 只有无修饰 Enter 走确认窗；组合键与其它键按「非 Enter」处理，放行并关窗。
      const decision = imeGateKeydown(gate, isPlainEnter(event) ? "Enter" : "Other", now);
      gate = decision.gate;
      return decision.swallow;
    },
  };
}

/**
 * 给一个输入宿主挂 compositionstart / compositionend。绑定的是宿主自己的事件（原生 input /
 * textarea 或浮层容器——CompositionEvent 会冒泡），与 `imeEnterAdmission.blocks` 共用同一份
 * 状态；调用方在 keydown 的第一行调 `blocks`。
 */
export function bindImeLifecycle(
  target: Pick<EventTarget, "addEventListener">,
  admission: ImeEnterAdmission,
): void {
  target.addEventListener("compositionstart", () => admission.compositionStart());
  target.addEventListener("compositionend", () => admission.compositionEnd());
}
