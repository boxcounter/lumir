// 普通点击的抬手判定（change unify-document-navigation-dec06 r1）。
//
// 按下时记录的目标只对**按下那一刻**的文档有效。抬手前必须把三类事实一起复查：
// 修饰键（按下后才按 / 按下又松开）、指针位移（拖拽不是点击）、源会话身份（按住期间切标签 /
// 换文档）。放在独立模块里是为了让判定可单测——DOM 手势测试只能覆盖其中一部分。
//
// 交互层（link-follow）负责：mousedown 记录、按下后的修饰键 keydown 作废、window 级过期清理；
// 本模块只回答「这次抬手该跟随、弹链接菜单还是忽略」（结果三选一，change align-link-activation-dec11；
// 「跟随还是菜单」由按下时的类别带进来，修饰键 / 位移 / 源会话三条判定对两者完全相同）。

/** 一次按下记录的、与文档身份有关的快照。 */
export interface GestureStart {
  x: number;
  y: number;
  session: object;
  path: string | undefined;
  /** 按下时命中的链接类别决定的**主动作**（ADR 0010）：应用内笔记 / 纯锚点 = "follow"，
   *  外链 / vault 内资产 = "menu"（弹链接菜单）。缺省视为 "follow"。 */
  action?: "follow" | "menu";
}

/** 抬起事件的判定面（只取需要的字段，测试不必造 MouseEvent）。 */
export interface GestureRelease {
  x: number;
  y: number;
  button: number;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
}

/** 抬手瞬间的源会话身份。 */
export interface GestureActive {
  session: object;
  path: string | undefined;
}

/** 点击抖动上限（像素）：超过即视为拖拽，不导航。 */
export const CLICK_JITTER_PX = 4;

/** 修饰键投影（点击与键盘共用同一份规则）。 */
export interface ModifierKeys {
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
}

/** ⌃ / ⇧ / ⌥ 任一在场：让回系统次级点击 / 原生选区，MUST NOT 激活（ADR 0010 第 3 条）。⌘ 不在此列：它是直达修饰。
 *  编辑面的 pointerClickOutcome 与只读面的 elementClickOutcome 共用这一处，MUST NOT 在调用方再内联。 */
function blocksActivation(m: ModifierKeys): boolean {
  return m.ctrlKey || m.shiftKey || m.altKey;
}

/** 只读面元素（harness 外链 / 路径链接 / 图片缩略图 / 摘录卡片、快照遮罩里的克隆）的按下记录：只有坐标，没有文档身份。 */
export interface ElementPress {
  x: number;
  y: number;
}

/** 只读面元素的 click 事件投影。 */
export interface ElementRelease extends ModifierKeys {
  x: number;
  y: number;
  /** MouseEvent.detail：键盘合成的 click 是 0（没有按下记录、坐标 0,0）。 */
  detail: number;
  button: number;
}

/**
 * 只读面元素的 click 判据（change fix-activatable-deviations-dec12；ADR 0010 第 3 条）：
 *   - 非主键、⌃ / ⇧ / ⌥ 任一在场 → ignore（⌃-点击在 macOS 上由系统转为次级点击，MUST NOT 依赖浏览器是否为它派发 click，
 *     所以调用方的 click 监听必须调这里，而不是指望事件不来）；
 *   - 键盘合成的 click（detail 为 0）不判位移；否则有按下记录且位移超过 CLICK_JITTER_PX → ignore（拖选 / 拖拽也会派发 click）；
 *   - 其余：⌘ 在场 = cmd，否则 plain。cmd 与 plain 分开返回，因为 ↗︎ 类要把 cmd 走直达、其余类别两者同结果。
 * 「起止都落在同一元素内」由 click 事件本身保证（起止不在同一元素时 click 派发在公共祖先上，元素监听不会触发）。
 */
export function elementClickOutcome(press: ElementPress | null, release: ElementRelease): "plain" | "cmd" | "ignore" {
  if (release.button !== 0) return "ignore";
  if (blocksActivation(release)) return "ignore";
  if (release.detail !== 0 && press !== null && Math.hypot(release.x - press.x, release.y - press.y) > CLICK_JITTER_PX) {
    return "ignore";
  }
  return release.metaKey ? "cmd" : "plain";
}

/** MouseEvent → 按下记录 / click 投影（事件字段口径只此一处：clientX / clientY）。 */
export function elementPressOf(event: MouseEvent): ElementPress {
  return { x: event.clientX, y: event.clientY };
}
export function elementReleaseOf(event: MouseEvent): ElementRelease {
  return {
    x: event.clientX,
    y: event.clientY,
    detail: event.detail,
    button: event.button,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
  };
}

/** 只读面元素的 keydown 事件投影。 */
export interface ElementKey extends ModifierKeys {
  key: string;
}

/**
 * 只读面元素的键盘判据：无修饰 Enter = plain，⌘⏎ = cmd，⌥⏎ = alt（只有 ↗︎ 类调用方消费，其余类别当 ignore），
 * 其余修饰组合（⌃⏎ / ⇧⏎ 与任何多修饰）= ignore；Space 只在调用方声明接受（原生 button 才需要）且无修饰时 = plain。
 * 组合期（IME）的按键由调用方先挡，这里不看。
 */
export function elementKeyOutcome(event: ElementKey, options: { space?: boolean } = {}): "plain" | "cmd" | "alt" | "ignore" {
  if (event.key === " ") {
    return options.space === true && !event.metaKey && !event.shiftKey && !event.altKey && !event.ctrlKey ? "plain" : "ignore";
  }
  if (event.key !== "Enter") return "ignore";
  if (event.ctrlKey || event.shiftKey) return "ignore";
  if (event.metaKey && event.altKey) return "ignore";
  if (event.metaKey) return "cmd";
  if (event.altKey) return "alt";
  return "plain";
}

export function pointerClickOutcome(
  start: GestureStart,
  release: GestureRelease,
  active: GestureActive,
): "follow" | "menu" | "ignore" {
  if (release.button !== 0) return "ignore";
  if (release.metaKey || blocksActivation(release)) return "ignore";
  if (Math.hypot(release.x - start.x, release.y - start.y) > CLICK_JITTER_PX) return "ignore";
  if (active.session !== start.session || active.path !== start.path) return "ignore";
  return start.action ?? "follow";
}
