// 行号 gutter 的复制菜单（change gutter-copy-menu-dec20）：右键 gutter 后在指针处弹出的两项菜单
// （复制相对路径 / 复制绝对路径；vault 外只读文档只有绝对路径一项）。
//
// 模块边界（谁在哪）：
//   - 本模块只管菜单本身：DOM、持焦与键盘、Escape 层栈登记、焦点归还、指针处放置。菜单项的
//     动作由调用方给（`run`），主模块在动作里复用既有剪贴板 + toast 通道（`copyPathLine`）。
//   - 键盘口径是 `src/popup-nav.ts` 的统一合同（与 link-menu / tree-menu 同一份）：↑↓ ≡ ⌃N / ⌃P、
//     Enter 执行、Esc ≡ ⌃G 经同一层栈关闭、焦点移出被动关闭、指针真实移动接管游标。本模块
//     MUST NOT 有第二套键位识别、游标移动或指针坐标判断。
//   - 放置算法复用 link-menu 的 `placeLinkMenu`（指针 / 锚点之下、下方放不下翻到上方、视口钳制）。
//   - DOM 监听只挂在菜单元素与它的项上；项上的 mousedown preventDefault 是为了「点项不夺走
//     编辑器 / 跳转输入条的焦点、click 能活到执行」（link-menu / tree-menu 同款）。MUST NOT 挂
//     容器级 mousedown preventDefault（REVIEW.md「标题栏 preventDefault」条）。

import { registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { bindFocusLeave, bindPopupNav, pointerRowIndex } from "./popup-nav";
import { placeLinkMenu } from "./link-menu";

/** 层栈 id 与菜单类名（浮层登记表 / 视觉场景 / 断句按它们取）。 */
export const GUTTER_COPY_MENU_LAYER_ID = "gutter-copy-menu";
export const GUTTER_COPY_MENU_CLASS = "lumir-gutter-copy-menu";
/** 每个菜单项的类名（指针接管游标的选择器）。 */
export const GUTTER_COPY_MENU_ITEM_CLASS = "lumir-gutter-copy-menu-item";

/** 菜单项：`label` 是上屏文案，`run` 是选中后的动作（调用方负责写剪贴板与反馈）。 */
export interface GutterCopyMenuEntry {
  label: string;
  run(): void;
}

export interface GutterCopyMenuRequest {
  /** 指针视口坐标（右键的 clientX / clientY）：菜单放在指针处（或翻到上方）。 */
  x: number;
  y: number;
  /** 项集（顺序固定：相对在前；vault 外只读只有绝对一项）。至少一项。 */
  items: readonly GutterCopyMenuEntry[];
  /** 主动关闭（Esc / ⌃G / Enter 执行完毕）后把焦点还给右键前的归属。 */
  restoreFocus(): void;
  /** 被动关闭（点击菜单外 / 焦点离开）后的收尾；被动关闭本身 MUST NOT 抢焦点。 */
  onPassiveClose?(): void;
  /** 任一关闭路径都调一次（含被下一次 `open` 替换）：在 teardown 里、先于焦点归还 / 被动收尾。
   *  调用方用它撤掉「菜单开着」期间的外部标记（行号格底色，change mark-gutter-menu-line-jan01）。 */
  onClose?(): void;
}

export interface GutterCopyMenuHandle {
  open(request: GutterCopyMenuRequest): void;
  /** 关闭；restore=true（缺省）= 主动关闭，归还焦点；false = 被动关闭，不抢焦点。 */
  close(restore?: boolean): void;
  isOpen(): boolean;
  /** 菜单元素（断言口）；未打开时 null。 */
  element(): HTMLElement | null;
  /** `node` 是否在菜单里（联动保持的浮层据此判断「焦点移交给菜单」不算离开）。 */
  owns(node: Node | null): boolean;
}

interface MenuItem {
  el: HTMLButtonElement;
  run(): void;
}

class GutterCopyMenu implements GutterCopyMenuHandle {
  private menu: HTMLDivElement | null = null;
  private items: MenuItem[] = [];
  private cursor = 0;
  private request: GutterCopyMenuRequest | null = null;

  private readonly onDocMouseDown = (event: MouseEvent): void => {
    const menu = this.menu;
    if (menu === null) return;
    if (event.target instanceof Node && menu.contains(event.target)) return;
    this.close(false);
  };

  isOpen(): boolean {
    return this.menu !== null;
  }

  element(): HTMLElement | null {
    return this.menu;
  }

  owns(node: Node | null): boolean {
    return node !== null && this.menu !== null && this.menu.contains(node);
  }

  open(request: GutterCopyMenuRequest): void {
    if (this.menu !== null) this.teardown();
    const menu = document.createElement("div");
    menu.className = GUTTER_COPY_MENU_CLASS;
    menu.setAttribute("role", "menu");
    menu.tabIndex = -1;

    this.request = request;
    this.items = request.items.map((item) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = GUTTER_COPY_MENU_ITEM_CLASS;
      el.setAttribute("role", "menuitem");
      el.tabIndex = -1;
      el.textContent = item.label;
      // 点项不夺焦点（click 要活到执行）；只挂在项上，不挂容器。
      el.addEventListener("mousedown", (event) => event.preventDefault());
      el.addEventListener("click", () => this.execute(item.run));
      menu.append(el);
      return { el, run: () => this.execute(item.run) };
    });

    bindPopupNav(menu, {
      count: () => this.items.length,
      cursor: () => this.cursor,
      setCursor: (index) => this.setCursor(index, true),
      accept: (index) => this.items[index]?.run(),
      pointerTarget: (target) =>
        pointerRowIndex(target, this.items.map((item) => item.el), "." + GUTTER_COPY_MENU_ITEM_CLASS),
    });
    // 焦点移到菜单之外的节点即被动关闭、不抢焦点（合同「关闭」条）；relatedTarget 为空交给
    // document mousedown 兜底。
    bindFocusLeave(menu, () => this.close(false));

    menu.style.left = "0px";
    menu.style.top = "0px";
    document.body.append(menu);
    this.menu = menu;
    this.cursor = 0;
    document.addEventListener("mousedown", this.onDocMouseDown, true);
    registerEscapeLayer(GUTTER_COPY_MENU_LAYER_ID, () => this.close(true));

    const pos = placeLinkMenu(
      { left: request.x, top: request.y, bottom: request.y },
      { width: menu.offsetWidth, height: menu.offsetHeight },
      { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
    );
    menu.style.left = pos.left + "px";
    menu.style.top = pos.top + "px";
    this.setCursor(0, true);
  }

  close(restore = true): void {
    if (this.menu === null) return;
    const request = this.request;
    this.teardown();
    if (restore) request?.restoreFocus();
    else request?.onPassiveClose?.();
  }

  private teardown(): void {
    document.removeEventListener("mousedown", this.onDocMouseDown, true);
    unregisterEscapeLayer(GUTTER_COPY_MENU_LAYER_ID);
    const menu = this.menu;
    const request = this.request;
    this.menu = null;
    this.items = [];
    this.request = null;
    this.cursor = 0;
    // 先摘掉再 remove：移除持焦元素会触发 focusout，此时 this.menu 已空，不会重入 close。
    menu?.remove();
    // 关闭信号的唯一出口：执行项 / Esc / ⌃G / 点菜单外 / 焦点移出 / 被新菜单替换都经 teardown。
    request?.onClose?.();
  }

  /** 执行项：先主动关闭（归还焦点）再执行动作——剪贴板写入与 toast 落在已归还焦点之后。 */
  private execute(action: () => void): void {
    this.close(true);
    action();
  }

  private setCursor(index: number, focus: boolean): void {
    if (this.items.length === 0) return;
    this.cursor = index;
    this.items.forEach((item, i) => item.el.classList.toggle("is-current", i === index));
    if (focus) this.items[index]?.el.focus({ preventScroll: true });
  }
}

export function createGutterCopyMenu(): GutterCopyMenuHandle {
  return new GutterCopyMenu();
}
