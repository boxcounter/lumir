// 链接菜单（change align-link-activation-dec11；ADR 0010 裁决点 1 的方案 (3)）。
//
// ↗︎ 类链接（外链、vault 内资产）的主动作：普通点击 / 焦点所在时的 Enter / 命令 link.actions
// 弹出锚在链接下方的小菜单——完整目标、打开、复制、（可编辑面才有的）编辑。⌘-点击与 ⌘⏎ 仍直达
// 打开，不经本模块。
//
// 模块边界（谁在哪）：
//   - 本模块只管**菜单本身**：DOM、持焦与键盘、Escape 层栈登记、焦点归还、放置与钳制。
//     菜单项的**动作**由调用方给（open / edit / restoreFocus 在请求里），复制交给装配层注入的
//     copyText（剪贴板写入与成功 / 失败提示在 main.ts，与行号 / 块复制同一条通道）。
//     本模块不 import ipc、不知道链接怎么分类、不碰编辑器——编辑面（src/link-follow.ts）与只读面
//     （src/harness-panel.ts）是它的两个调用方，两边行为同源。
//   - 键盘口径是 propose-popup-nav-contract-dec11 的统一合同，整组在共用 helper（src/popup-nav.ts）：
//     ↑↓ ≡ ⌃N/⌃P（同一移动实现，到端钳制、不环绕）、Enter 执行、Esc ≡ ⌃G（同一层栈、同一关闭函数）、
//     输入法组合期整组让路、焦点移出被动关闭且不抢焦点。本模块只声明游标 / 执行 / Tab，不再有自己的
//     键位识别或游标移动；浮层登记表（src/popup-registry.ts）里有 `link-menu` 一条。
//   - 菜单监听只挂在菜单元素与它的项上；MUST NOT 挂容器级 mousedown preventDefault
//     （REVIEW.md「标题栏 preventDefault」条）。项上的 mousedown preventDefault 是为了
//     「点项不夺焦点、click 能活到执行」（tree-menu 同款），不是容器级。

import { t } from "./copy";
import { registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { bindFocusLeave, bindPopupNav, pointerRowIndex } from "./popup-nav";

/** 打开项的措辞类别：决定文案，不决定能不能开（打开许可只由 Rust 侧判定）。 */
export type LinkOpenKind = "browser" | "mail" | "default-app";

/** 视口坐标矩形。 */
export interface LinkMenuRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 引用列表（change add-gfm-footnotes-dec19，activatable-elements「脚注的激活与外观」）：同一个浮层、同一套
 *  放置 / 焦点 / 键盘 / 切换语义 / 焦点归还，只是项换成「行号 + 片段」，没有目标行与打开 / 复制 / 编辑项。 */
export interface LinkMenuList {
  /** 每项一处引用（文档序）：label = 引用处片段，hint = 行号；执行即跳到该引用。 */
  items: ReadonlyArray<{ label: string; hint: string; run(): void }>;
  /** 初始焦点项（出发项或 0）。 */
  initial: number;
}

export interface LinkMenuRequest {
  /** 有值 = 引用列表；此时 target / openKind / open / edit 不参与渲染。 */
  list?: LinkMenuList;
  /** 菜单对应的链接身份（同一份文档内的同一条链接 = 同一个 key）：菜单开着时再普通点击**同一个**链接 =
   *  关闭菜单（切换语义，lead 裁定 2026-12-12），点**另一个**链接 = 在新链接处弹菜单。 */
  key?: string;
  /** 完整目标（外链为解码后的 URL，资产为目标原文）；完整显示、按字符换行、可选中。 */
  target: string;
  openKind: LinkOpenKind;
  /** 渲染态链接的锚点（视口坐标）：菜单放在 bottom 之下、左缘对齐 left，放不下翻到 top 之上。 */
  anchor: { left: number; top: number; bottom: number };
  /** 所在面的可视区（视口坐标）；每次放置现取（面板可能被缩放 / 分栏改变）。 */
  bounds(): LinkMenuRect;
  /** 锚点此刻的位置（视口坐标）；锚点不可见 / 已被移除返回 null。面内滚动事件到来时据此判断菜单是否
   *  真的脱离了锚点：位置没变的滚动事件（滚动已在菜单打开前完成、事件才到——Playwright 的
   *  scrollIntoView 与程序化滚动都会这样）不关闭菜单。缺省 = 任何滚动都关闭。 */
  currentAnchor?(): { left: number; top: number; bottom: number } | null;
  /** 打开项：走 link.follow 的同一条打开链路（编辑面）/ 外链打开命令（只读面）。 */
  open(): void;
  /** 编辑项：只有可编辑面给；只读面没有这一项。 */
  edit?(): void;
  /** 主动关闭（Esc / ⌃G / Tab / 执行项）后把焦点还给发起处；被动关闭 MUST NOT 调它。 */
  restoreFocus(): void;
}

export interface LinkMenuDeps {
  /** 复制链接：写剪贴板并给成功 / 失败提示（装配层实现，与块复制同一条通道）。 */
  copyText(text: string): void;
}

export interface LinkMenuHandle {
  open(request: LinkMenuRequest): void;
  /** 关闭；restore=true（缺省）= 主动关闭，归还焦点；false = 被动关闭，不抢焦点。 */
  close(restore?: boolean): void;
  isOpen(): boolean;
  /** 当前菜单的链接身份（请求的 key）；没开或请求没带 key 时 null。 */
  openKey(): string | null;
  /** 菜单元素（断言口）；未打开时 null。 */
  element(): HTMLElement | null;
}

/** 层栈 id 与菜单类名（视觉场景与登记表按它们取）。 */
export const LINK_MENU_LAYER_ID = "link-menu";
export const LINK_MENU_CLASS = "lumir-link-menu";
/** 引用列表形态的附加类名（视觉场景与普查据它区分「弹出引用列表」与「弹出链接菜单」）。 */
export const LINK_MENU_LIST_CLASS = "lumir-link-menu-refs";
/** 引用列表每项的片段元素。 */
export const LINK_MENU_SNIPPET_CLASS = "lumir-link-menu-snippet";

/** 菜单与锚点的间距、面内边距（px）。 */
const ANCHOR_GAP = 6;
const EDGE_MARGIN = 8;

// ---------------------------------------------------------------------------
// 零 DOM 的纯函数（单测直接跑）
// ---------------------------------------------------------------------------

/** 放置：锚点之下、左缘对齐；下方放不下翻到上方；整体钳制在 bounds 内。 */
export function placeLinkMenu(
  anchor: { left: number; top: number; bottom: number },
  size: { width: number; height: number },
  bounds: LinkMenuRect,
): { left: number; top: number } {
  const maxLeft = Math.max(bounds.left, bounds.right - size.width - EDGE_MARGIN);
  const left = Math.min(Math.max(anchor.left, bounds.left + EDGE_MARGIN), maxLeft);
  const below = anchor.bottom + ANCHOR_GAP;
  const above = anchor.top - ANCHOR_GAP - size.height;
  let top = below;
  if (below + size.height > bounds.bottom - EDGE_MARGIN && above >= bounds.top + EDGE_MARGIN) top = above;
  const maxTop = Math.max(bounds.top, bounds.bottom - size.height - EDGE_MARGIN);
  top = Math.min(Math.max(top, bounds.top + EDGE_MARGIN), maxTop);
  return { left, top };
}

/** 打开项的文案编号（src/copy-data.ts：D1174 / D1175 / D1176）。 */
export function openLabel(kind: LinkOpenKind): string {
  switch (kind) {
    case "browser":
      return t("D1174");
    case "mail":
      return t("D1175");
    case "default-app":
      return t("D1176");
  }
}

// ---------------------------------------------------------------------------
// 菜单
// ---------------------------------------------------------------------------

interface MenuItem {
  el: HTMLButtonElement;
  run(): void;
}

class LinkMenu implements LinkMenuHandle {
  private menu: HTMLDivElement | null = null;
  private items: MenuItem[] = [];
  private cursor = 0;
  private request: LinkMenuRequest | null = null;
  private readonly onDocMouseDown = (event: MouseEvent): void => {
    const menu = this.menu;
    if (menu === null) return;
    if (event.target instanceof Node && menu.contains(event.target)) return;
    this.close(false);
  };

  private readonly deps: LinkMenuDeps;

  // 任何滚动（编辑器 / 面板 / 页面）都让菜单脱离它的锚点：被动关闭（change align-link-activation-dec11 评审 r1
  // P3-4）。滚动事件不冒泡，只能在 document 捕获段收；菜单自己内部的滚动不算。焦点还在菜单里（用户没
  // 去别处）时才归还发起处——否则关掉菜单会让焦点落到 body、键盘悬空；焦点已在别处则 MUST NOT 抢。
  private readonly onScroll = (event: Event): void => {
    const menu = this.menu;
    if (menu === null) return;
    if (event.target instanceof Node && menu.contains(event.target)) return;
    const request = this.request;
    if (request?.currentAnchor !== undefined) {
      const now = request.currentAnchor();
      const was = request.anchor;
      // 锚点没动（`<= 1px`）：这是一条过期的滚动事件，菜单仍贴着它的链接，不关。
      if (
        now !== null &&
        Math.abs(now.left - was.left) <= 1 &&
        Math.abs(now.top - was.top) <= 1 &&
        Math.abs(now.bottom - was.bottom) <= 1
      ) {
        return;
      }
    }
    this.close(menu.contains(document.activeElement));
  };

  constructor(deps: LinkMenuDeps) {
    this.deps = deps;
  }

  isOpen(): boolean {
    return this.menu !== null;
  }

  openKey(): string | null {
    return this.menu === null ? null : (this.request?.key ?? null);
  }

  element(): HTMLElement | null {
    return this.menu;
  }

  open(request: LinkMenuRequest): void {
    if (this.menu !== null) this.teardown();
    this.request = request;
    const menu = document.createElement("div");
    menu.className = LINK_MENU_CLASS;
    menu.setAttribute("role", "menu");
    const list = request.list;
    menu.setAttribute("aria-label", list !== undefined ? t("D1370") : t("D1173"));
    // 容器可聚焦（不进 Tab 序）：在目标行里按下选文字时焦点留在菜单内，键盘仍然有效。
    menu.tabIndex = -1;
    if (list !== undefined) menu.classList.add(LINK_MENU_LIST_CLASS);
    if (list === undefined) {
      const targetEl = document.createElement("div");
      targetEl.className = "lumir-link-menu-target";
      targetEl.id = "lumir-link-menu-target";
      targetEl.textContent = request.target;
      menu.setAttribute("aria-describedby", targetEl.id);
      menu.append(targetEl);
    }

    const rows: Array<{ label: string; hint?: string; snippet?: boolean; run(): void }> =
      list !== undefined
        ? list.items.map((item) => ({ label: item.label, hint: item.hint, snippet: true, run: () => this.executeHandingFocus(item.run) }))
        : [
            { label: openLabel(request.openKind), hint: t("D1182"), run: () => this.execute(request.open) },
            { label: t("D1177"), run: () => this.execute(() => this.deps.copyText(request.target)) },
          ];
    if (list === undefined && request.edit !== undefined) {
      const edit = request.edit;
      rows.push({ label: t("D1178"), run: () => this.execute(edit) });
    }
    this.items = rows.map((row, index) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "lumir-link-menu-item";
      el.setAttribute("role", "menuitem");
      el.tabIndex = -1;
      const label = document.createElement("span");
      label.textContent = row.label;
      // 引用列表的片段：每项单行，超出由样式截断加省略号（与是否当前项无关）。
      if (row.snippet === true) label.className = LINK_MENU_SNIPPET_CLASS;
      el.append(label);
      if (row.hint !== undefined) {
        const hint = document.createElement("span");
        hint.className = "lumir-link-menu-hint";
        hint.textContent = row.hint;
        hint.setAttribute("aria-hidden", "true");
        el.append(hint);
      }
      // 点项不夺焦点（click 要活到执行）；只挂在项上，不挂容器（目标行要能选中文字）。
      el.addEventListener("mousedown", (event) => event.preventDefault());
      el.addEventListener("click", () => row.run());
      menu.append(el);
      return { el, run: row.run };
    });

    bindPopupNav(menu, {
      count: () => this.items.length,
      cursor: () => this.cursor,
      setCursor: (index) => this.setCursor(index, true),
      accept: (index) => this.items[index]?.run(),
      // 指针真实移动接管游标（取代此前的 mouseenter：目标一进入就换游标，不区分静止指针；
      // change popup-nav-pointer-cursor-dec16）。
      pointerTarget: (target) =>
        pointerRowIndex(target, this.items.map((item) => item.el), ".lumir-link-menu-item"),
      // Tab 与 Esc / ⌃G 同为主动关闭：焦点回发起处（链接菜单 requirement），默认焦点遍历不再走。
      extra: (_event, token) => {
        if (token !== "Tab" && token !== "Shift-Tab") return false;
        this.close(true);
        return true;
      },
    });
    // 焦点确实移到菜单**之外的节点**时被动关闭且不抢焦点；relatedTarget 为空（点在不可聚焦处 / 窗口失活）
    // 交给 document mousedown 兜底，不在这里猜。
    bindFocusLeave(menu, () => this.close(false));

    menu.style.left = "0px";
    menu.style.top = "0px";
    document.body.append(menu);
    this.menu = menu;
    document.addEventListener("mousedown", this.onDocMouseDown, true);
    document.addEventListener("scroll", this.onScroll, true);
    registerEscapeLayer(LINK_MENU_LAYER_ID, () => this.close(true));

    const pos = placeLinkMenu(
      request.anchor,
      { width: menu.offsetWidth, height: menu.offsetHeight },
      request.bounds(),
    );
    menu.style.left = pos.left + "px";
    menu.style.top = pos.top + "px";
    this.setCursor(list !== undefined ? Math.min(Math.max(list.initial, 0), Math.max(rows.length - 1, 0)) : 0, true);
  }

  close(restore = true): void {
    if (this.menu === null) return;
    const request = this.request;
    this.teardown();
    if (restore && request !== null) request.restoreFocus();
  }

  private teardown(): void {
    document.removeEventListener("mousedown", this.onDocMouseDown, true);
    document.removeEventListener("scroll", this.onScroll, true);
    unregisterEscapeLayer(LINK_MENU_LAYER_ID);
    const menu = this.menu;
    this.menu = null;
    this.items = [];
    this.request = null;
    this.cursor = 0;
    // 先摘掉再 remove：移除持焦元素会触发 focusout，此时 this.menu 已空，不会重入 close。
    menu?.remove();
  }

  /** 引用列表的项：动作自己负责把焦点交回并放下新选区（跳转），所以这里只关闭、不走 restoreFocus。
   *  restoreFocus 是「保住阅读位置」的交还（focusPreservingReadingPosition 会在下一帧再写回一次旧视口）：
   *  紧接着的跳转若先于那次写回，视口会被拽回出发处、光标却在目标处（2026-12-20 门禁偶发超时的根因）。 */
  private executeHandingFocus(action: () => void): void {
    this.close(false);
    action();
  }

  /** 执行项：先主动关闭（归还焦点）再执行动作——动作（编辑 = 把光标放进源码）要落在已归还焦点的编辑器上。 */
  private execute(action: () => void): void {
    this.close(true);
    action();
  }

  private setCursor(index: number, focus: boolean): void {
    if (this.items.length === 0) return;
    this.cursor = index;
    this.items.forEach((item, i) => item.el.classList.toggle("is-current", i === index));
    if (focus) this.items[index].el.focus({ preventScroll: true });
  }
}

export function createLinkMenu(deps: LinkMenuDeps): LinkMenuHandle {
  return new LinkMenu(deps);
}
