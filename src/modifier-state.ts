// 全局修饰键状态（change align-link-activation-dec11，ADR 0010 第 1 条「外观如实」）。
//
// 手形光标要随修饰键实时变化：按住 ⌃ 时 ⌃-点击让回系统、不激活任何可激活元素，所以此刻它们
// 不是「点了会动作」的元素，MUST NOT 显示手形。CSS 没有修饰键伪类，只能由本模块把键状态
// 镜像成根节点上的属性，样式再按属性切 `cursor`（样式落点：src/preview/theme.ts 的链接规则、
// src/harness-panel.css 的 `.lumir-hp-link`）。
//
// 只镜像 ⌃：⌘ 按住时可直达元素本来就该保持手形，样式层无事可做——「按住 ⌘ 时真机光标变回
// 箭头」的成因不在本仓样式里（`src/` 没有任何按修饰键改光标的代码），要等真机探针定位后再决定
// 是否需要第二个属性（tasks 0.1，探针脚本 scripts/acceptance/probes/link-activation.md）。
// 没有消费者的状态不先声明（REVIEW.md「值或开关声明了却没有消费者」条）。
//
// 属性在 keydown / keyup 上维护，窗口失焦（⌃⇥ 一类切走时 keyup 收不到）一律清空，
// 否则属性会永久停在「按住」上——光标永久不是手形，静默失效。

export const MOD_CTRL_ATTR = "data-mod-ctrl";

/** 把 ⌃ 的按住状态镜像到 `root` 上；返回卸载函数。 */
export function installModifierState(win: Window = window, root: HTMLElement = win.document.documentElement): () => void {
  const set = (down: boolean): void => {
    // 先比较再写：Emacs 的 ⌃ 组合键在打字热路径上，每拍都写一次根属性会白白触发样式失效。
    if (root.hasAttribute(MOD_CTRL_ATTR) === down) return;
    if (down) root.setAttribute(MOD_CTRL_ATTR, "");
    else root.removeAttribute(MOD_CTRL_ATTR);
  };
  // 以事件自带的 ctrlKey 为准（keydown / keyup / 鼠标事件都带当前修饰键快照），不自己数按下次数：
  // 自数会在丢 keyup（失焦、系统快捷键吞掉）时漂移。
  const onKey = (event: KeyboardEvent): void => set(event.ctrlKey);
  const onMouse = (event: MouseEvent): void => set(event.ctrlKey);
  const onBlur = (): void => set(false);
  win.addEventListener("keydown", onKey, true);
  win.addEventListener("keyup", onKey, true);
  // 鼠标事件补一道同步：⌃ 在窗口外松开 / 在别的应用里按下再回来时，下一次指针移动就校正。
  win.addEventListener("mousemove", onMouse, true);
  win.addEventListener("blur", onBlur);
  return () => {
    win.removeEventListener("keydown", onKey, true);
    win.removeEventListener("keyup", onKey, true);
    win.removeEventListener("mousemove", onMouse, true);
    win.removeEventListener("blur", onBlur);
    set(false);
  };
}
