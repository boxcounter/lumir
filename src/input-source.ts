// 最近输入来源追踪（change unify-selection-focus-style-dec16，ui-design-system「可聚焦控件的输入来源感知焦点框」）。
//
// 写 `:root` 的 `data-input-source`：捕获阶段的 keydown → "keyboard"，pointerdown → "pointer"；
// 安装时写初始值 "pointer"（尚无输入时不画框）。默认焦点框由 src/style.css 按这个属性决定，
// 不依赖引擎的 :focus-visible 启发式——WKWebView 会把程序化交还焦点（如 closeSessPop 的
// sessionButton.focus()）判成键盘焦点，鼠标关闭浮层后残留蓝框（design §2）。
//
// 只写属性：不 preventDefault / stopPropagation，不动焦点与选区，不持久化。监听挂在 window 的
// 捕获阶段（最外层），保证同一次 keydown / pointerdown 引发的焦点迁移之前就已写好，浮层的
// stopPropagation 也挡不住它。

export type InputSource = "keyboard" | "pointer";

export const INPUT_SOURCE_ATTR = "data-input-source";

interface Target {
  addEventListener(type: string, listener: () => void, options: { capture: boolean }): void;
  removeEventListener(type: string, listener: () => void, options: { capture: boolean }): void;
}

interface RootElement {
  setAttribute(name: string, value: string): void;
}

const installed = new WeakMap<object, () => void>();

/** 安装一次（同一 target 重复调用返回同一个 dispose，不重复挂监听）；返回 dispose 供单测拆除。 */
export function installInputSourceTracker(target: Target = window, root: RootElement = document.documentElement): () => void {
  const existing = installed.get(target);
  if (existing) return existing;
  const set = (source: InputSource) => () => root.setAttribute(INPUT_SOURCE_ATTR, source);
  const onKey = set("keyboard");
  const onPointer = set("pointer");
  root.setAttribute(INPUT_SOURCE_ATTR, "pointer");
  target.addEventListener("keydown", onKey, { capture: true });
  target.addEventListener("pointerdown", onPointer, { capture: true });
  const dispose = () => {
    target.removeEventListener("keydown", onKey, { capture: true });
    target.removeEventListener("pointerdown", onPointer, { capture: true });
    installed.delete(target);
  };
  installed.set(target, dispose);
  return dispose;
}
