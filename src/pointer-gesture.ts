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

export function pointerClickOutcome(
  start: GestureStart,
  release: GestureRelease,
  active: GestureActive,
): "follow" | "menu" | "ignore" {
  if (release.button !== 0) return "ignore";
  if (release.metaKey || release.shiftKey || release.altKey || release.ctrlKey) return "ignore";
  if (Math.hypot(release.x - start.x, release.y - start.y) > CLICK_JITTER_PX) return "ignore";
  if (active.session !== start.session || active.path !== start.path) return "ignore";
  return start.action ?? "follow";
}
