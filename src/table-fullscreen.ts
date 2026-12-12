// 表格放大全屏查看（M240；capability：editor-live-preview，change table-fullscreen-view
// 的裁决点 1/2/4）。本文件与 src/lightbox.ts / src/toc.ts 同级同形：DOM 惰性建立、四条关闭
// 路径回同一个 close、就地 Esc（不进统一键位表）、blur 兜底不抢焦点。
//
// 形态：应用内全屏遮罩 + 居中面板壳，壳内是**打开那一刻渲染态 grid 的只读快照副本**。
// 与 M184 图片 lightbox 的三处差异，各有理由：
//
//   1. 快照**不缩放**。图片 lightbox 的口径是「适配遮罩且不放大」，表格相反——表格的价值就在
//      自然尺寸（宽表在阅读栏里只能看到局部正是本能力的由来），故快照按自然尺寸呈现，放不下
//      由壳内双向滚动承载（src/style.css 的 .lumir-table-fs-panel）。
//   2. 快照由既有 DOM **深克隆**得到。cell 内容是文档的活源码位置（line/mark 装饰，不是 replace
//      widget），cell 里的链接 / 行内代码 / 图片都已是渲染好的 DOM；从源码切片重建第二套呈现
//      口径会丢掉全部 inline 渲染（REVIEW.md 「同一语义两处真源」条的形态，两套口径必然漂移）。克隆也 MUST NOT
//      改成「搬动原节点」：CM 装饰 DOM 归 CM 管，搬走会让编辑器布局与装饰状态脱节（M184 否决
//      「搬 <img>」的同款理由）。
//   3. 关闭路径的第三条是「再执行一次 table.toggle-fullscreen」（toggle），对位 M184 的
//      「遮罩内再次双击图片」——本遮罩没有可双击的内容，命令入口才是它的自然对偶。
//
// 只读是**结构性**的，不是一条要维护的开关：克隆不带事件监听、不在编辑器 contenteditable
// 子树内，因此没有编辑路径可言；快照里也没有「当前选区」——选区是编辑态，克隆时把 CM 的运行态
// 残留一并摘掉（见 cleanSnapshot）。克隆里的 `<img>` 因此不响应双击再放大（快照只读语义的
// 应有之义，写进 change 的 spec 已知边界）。
//
// 打开与关闭 MUST NOT 改写文档：只读一份 DOM 副本、只切换层叠显隐（ADR 0003 §3）。
//
// 读屏名复用表格容器既有的 `Markdown 表格 N` 标签**同一来源**——本模块不生成它，由调用方把
// 源元素上那份既有标签传进来（src/preview/table-trigger.ts 从 `.cm-lp-table` 的 aria-label 取），
// MUST NOT 在本文件里另写一份字面量。
//
// Esc MUST NOT 写进统一键位表：表的不变量是「一个 token 一条绑定」，`Esc` 已被
// `editor.widget-escape` 占用，同 token 第二条绑定会被构造期拒绝（见 src/keys.ts）。就地消费 +
// preventDefault 后，window 上的分发器对已消费事件让路——与本仓其余浮层同款。

// 状态机本体自 M277 起在 src/overlay-state.ts（三处浮层共用一份「四条关闭路径回同一个 close」
// 的守卫）；本文件只保留表格侧的 surface 与遮罩 DOM 装配。

import { keyToken } from "./keys";
import { BLOCK_TRIGGER_CLASS } from "./preview/block-trigger";
// 显露态图片引用原文的标记类：快照里图片保持渲染形态、不混入原文（change add-image-reveal-and-cmd-enter-dec12）。
import { IMAGE_SOURCE_CLASS } from "./preview/attachments";
import { escapeRouter, registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { clearSelectionWithin, selectAllOf } from "./overlay-select";
import { createOverlayState } from "./overlay-state";
import type { OverlayCloseReason, OverlayState, OverlaySurface } from "./overlay-state";
import { mirrorThemeScope } from "./overlay-scope";
import { isImeKeydown } from "./ime-keys";
import { LINK_MENU_CLASS } from "./link-menu";
import { elementClickOutcome, elementKeyOutcome, elementPressOf, elementReleaseOf } from "./pointer-gesture";
import type { ElementPress } from "./pointer-gesture";

/** 快照里「可激活元素」的标记属性（遮罩根上的委托监听、Tab 循环、普查断言共用同一份字面量）。
 *  值是元素类别（`link` / `image`），由装配方在克隆时写入；克隆里 MUST NOT 挂任何监听。 */
export const SNAPSHOT_ACT_ATTR = "data-lumir-act";
const SNAPSHOT_ACT_SELECTOR = `[${SNAPSHOT_ACT_ATTR}]`;

/** 把克隆里的一个元素标成可激活：写类别属性、显式可聚焦（`tabIndex = 0`，MUST NOT 依赖 WebKit 的
 *  「Tab 到链接」设置，ADR 0010 第 4 条）。只写属性，不挂监听。 */
export function markActivatable(el: HTMLElement, kind: string): void {
  el.setAttribute(SNAPSHOT_ACT_ATTR, kind);
  el.tabIndex = 0;
}

/** 快照里的手势：普通点击 / Enter = primary，⌘-点击 / ⌘⏎ = direct，⌥⏎ = alt（只有 ↗︎ 类弹链接菜单，其余类别不消费）。 */
export type SnapshotGesture = "primary" | "direct" | "alt";

/** 遮罩给激活实现的服务（装配方不查遮罩 DOM）。 */
export interface SnapshotHost {
  /** 导航收尾：经遮罩既有的同一个关闭实现收起遮罩（交还焦点），随后调用方跟随。 */
  close(): void;
  /** 遮罩的可视区（视口坐标）：叠在遮罩之上的菜单据此钳制。 */
  bounds(): { left: number; top: number; right: number; bottom: number };
  /** 叠层（菜单 / 放大图）主动关闭后把焦点还给发起元素；遮罩已收起时无操作。 */
  restoreFocus(el: HTMLElement): void;
  /** 叠层（放大图）关闭之后补判（在放大层自己的焦点归还跑完之后）：焦点已回到遮罩内 = 无事；
   *  没回到遮罩内（放大层被动关闭——窗口内另开了面板、焦点被抢走）= 遮罩按 `blur` 口径一并关闭，
   *  否则「遮罩开着、焦点却在被遮住的文档上」，键入会穿透改写文档；窗口失活（`!document.hasFocus()`）
   *  时不关，把焦点放回发起元素，窗口重新激活时焦点就在遮罩里。 */
  afterLayerClosed(el: HTMLElement): void;
}

/** 快照的可激活元素装配（change align-snapshot-link-activation-dec11，ADR 0010）。
 *  由打开遮罩的一方提供：它知道快照取自哪里（编辑器视图 / harness 面板），因此也知道点击该怎么
 *  映射回源头的同一份判定与出口——遮罩本身不分类、不判链接。 */
export interface SnapshotActivation {
  /** 克隆刚得到、尚未清理时调用一次：按与源同构的选择器把源元素与克隆元素配对，给克隆写标记与
   *  定位数据（`markActivatable` + 数据属性）。 */
  decorate(source: HTMLElement, clone: HTMLElement): void;
  /** 遮罩根的委托监听把手势交过来；`el` 是带标记的克隆元素。 */
  activate(el: HTMLElement, gesture: SnapshotGesture, host: SnapshotHost): void;
  /** 遮罩关闭时收起它开出的叠层（菜单）。 */
  dismiss?(): void;
}

/** 叠在遮罩之上的子层：焦点移进它们不算「焦点离开遮罩」（blur 兜底不关）。子层被动关闭（放大层的
 *  blur 兜底）时焦点没回到遮罩内，由 `SnapshotHost.afterLayerClosed` 补判，见那里。 */
const CHILD_LAYER_SELECTOR = `.${LINK_MENU_CLASS}, .lumir-lightbox-overlay`;
import { t } from "./copy";
import { cellOfText, solveWrapWidths } from "./table-wrap-widths";
import type { WrapCell } from "./table-wrap-widths";

/** 遮罩对外的唯一入口。外部（命令实现）只表达「打开这张表 / 关掉遮罩 / 现在开着吗」，
 *  关闭路径的其余三个（`Esc` / 点击遮罩 / 焦点离开）在遮罩内部自治。
 *  `selectAll` 供菜单「全选」的落面按（D3）：内容根归遮罩自己管，装配层不查遮罩 DOM。 */
export interface TableFullscreen {
  /** 打开遮罩，快照取自 `source`（渲染态的 `.cm-lp-table` 子树）；`label` 是该表既有的
   *  读屏名（同一来源，见文件头）。`activation` 缺省 = 快照里没有可激活元素。 */
  open(source: HTMLElement, label: string, activation?: SnapshotActivation): void;
  close(reason: TableFullscreenCloseReason): void;
  isOpen(): boolean;
  selectAll(): void;
  /** 折行钮当前是否存在（遮罩已打开且快照表的自然宽超过可用宽）。命令 `table.toggle-fullscreen-wrap`
   *  的命令级门读它。 */
  canWrap(): boolean;
  /** 切换折行态（等价于点折行钮）；钮不存在时什么都不做并返回 false（命令据此不消费事件）。 */
  toggleWrap(): boolean;
  isWrapped(): boolean;
}

/** 遮罩的五个 DOM 动作（状态机的驱动面）。真实现见 createTableFullscreen；单测注入假实现——
 *  「四条关闭路径回到同一个 close、焦点交还与否、打开态再关是空操作」这组守卫因此能在无 DOM 的
 *  层里逐条断言（tests/unit 的纪律：这一层不造 DOM 替身）。
 *
 *  内容类型是 HTMLElement（快照源元素）：状态机原样透传给 surface.load。 */
export type TableFullscreenSurface = OverlaySurface<HTMLElement>;

/** 五条关闭路径。前三条是用户路径（关闭后交还焦点），`document` 是**文档代际变化**（外部重载
 *  把正文换掉：快照内容已不存在，调用方在重载处显式关闭，同样交还焦点），`blur` 是焦点兜底
 *  （不抢焦点）——兜住「遮罩之上另开了面板」（窗口内焦点离开）；**表格遮罩的这条不再兜「窗口失活」**
 *  （change align-snapshot-link-activation-dec11：执行菜单打开项 / ⌘-点击外链会让浏览器夺走焦点，规格要求
 *  遮罩此时保持打开，`!document.hasFocus()` 的失焦不关，见 focusout 监听）；**不兜文档代际变化**
 *  （M286 实测证伪：重载不移动焦点，那条 blur 从不触发）。
 *  M277 起取值来源是 src/overlay-state.ts（三处浮层共用同一份状态机，REVIEW.md 「同一语义两处真源」条）。 */
export type TableFullscreenCloseReason = OverlayCloseReason;

export type TableFullscreenState = OverlayState<HTMLElement>;

/** 状态机本体在 src/overlay-state.ts（M277 抽取，三处浮层共用）；这里保留本模块的类型名，
 *  调用方与既有的单测因此不需要知道那份抽取。 */
export function createTableFullscreenState(surface: TableFullscreenSurface): TableFullscreenState {
  return createOverlayState(surface);
}

/**
 * 克隆卫生（design §2，tasks 2.2）：把 CM 的**运行态残留**从快照里摘掉。
 *
 * 三条各有来处，不是照抄：
 *   - `img.cm-widgetBuffer` / 行内非 cell 的占位元素：CM6 在隐藏的 replace 位置插的零宽
 *     widget buffer，是**自动放置的 grid item**（src/style.css 的
 *     `.cm-lp-table .cm-lp-table-row > :not(.cm-lp-table-cell):not(.lumir-table-fs-trigger)`
 *     规则就是为它们写的，触发钮是那条规则唯一的豁免项）。克隆里物理摘除，不依赖那条 CSS
 *     规则——快照是只读物，不该留着「编辑器运行态」的痕迹。
 *   - 触发钮：本 change 自己加的 `Decoration.widget`（.lumir-table-fs-trigger），它就在
 *     grid 子树里，克隆会带走一份。摘掉它，快照即「零 chrome」。
 *   - 未渲染区的占位（`.cm-gap`，CM 渲染视口外内容用的）：它在 grid 子树里、带着未渲染行的
 *     **高度**，留着会让快照出现一块与任何内容都不对应的空白（实测读数见 tasks 2.4 的现场）。
 *     摘掉之后快照 = 打开那一刻**已渲染**的那部分表格——这正是「打开那一刻渲染态 grid 的副本」
 *     的字面口径；「长表只看到已渲染的部分」写进 change 的已知边界。
 *   - 选区层：M285（装 `drawSelection`）之前本应用走原生 DOM 选区、DOM 里没有 `.cm-selectionLayer`
 *     / `.cm-cursorLayer`（1.1 读数）；**M285 起这两个层真实在场**，克隆会连「当前选区」这个
 *     编辑态假 affordance 一起带走。因此下面这两个选择器从「纯防御」变成真拦得住的那一条——
 *     快照是只读物，不该留着「编辑器运行态」的痕迹。
 *   - 显露态图片引用的原文（`.cm-lp-image-source`，change add-image-reveal-and-cmd-enter-dec12）：光标停在 cell 里
 *     `![[…]]` 的源码中时编辑器原文与图片并显；快照里图片 MUST 保持渲染形态、不混入原文，摘掉原文那段即可，图片 widget 原样保留。
 */
/** 快照容器的 class（样式、主题 scope 镜像与断言三处共用一份字面量）。 */
const SNAPSHOT_CLASS = "lumir-table-fs-snapshot";

export function cleanSnapshot(root: HTMLElement): void {
  const leftovers = root.querySelectorAll(
    `img.cm-widgetBuffer, .lumir-table-fs-trigger, .lumir-block-trigger, .cm-gap, .cm-selectionLayer, .cm-cursorLayer, .cm-selectionBackground, .${IMAGE_SOURCE_CLASS}`,
  );
  for (const el of [...leftovers]) el.remove();
  // 克隆自身也不带可编辑语义（原元素本就没有，这里是「只读」的显式声明）。
  root.removeAttribute("contenteditable");
  for (const el of root.querySelectorAll("[contenteditable]")) el.removeAttribute("contenteditable");
}

// ---------------------------------------------------------------------------
// 折行（change propose-table-fullscreen-wrap-dec11）
//
// 全屏是单实例遮罩，快照源有两种 DOM：编辑器里的 CSS grid（`.cm-lp-table`，span 单元格）与对话
// 面板里的真 `<table>`。折行钮、出现条件、默认态、不记忆、命令与求解函数（src/table-wrap-widths.ts）
// 是同一份；差异只有「读单元格文本 + 样式」与「写回列宽」两处，即下面的 WrapAdapter——
// 适配只产出求解函数的输入，MUST NOT 各带一份常数（REVIEW.md「同一语义两处真源」条）。
//
// 测量（画布 measureText）与求解只在点击钮 / 执行命令时发生，打开与关闭路径零新增；打开时只读一次
// 克隆表的自然宽与遮罩可用宽（两次几何读取，决定钮出不出现）。
// ---------------------------------------------------------------------------

/** 折行钮图标（14×14 / viewBox 16 / 1.4px 描边 / currentColor，与块级动作钮同族）。 */
export const WRAP_ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.6 H14"/><path d="M2 8 H10.2 A2.2 2.2 0 0 1 10.2 12.4 H7.4"/><path d="M8.9 10.9 L7.2 12.4 L8.9 13.9"/><path d="M2 12.4 H4.4"/></svg>';

type WrapRole = "head" | "first" | "body";

interface WrapSourceCell {
  /** 该格的文本（适配层已按来源口径取好：编辑器取 textContent，面板折叠空白）。 */
  text: string;
  /** 代表该格字体 / 内边距的元素；空格子（短行补出的）为 null。 */
  el: HTMLElement | null;
  role: WrapRole;
}

interface WrapGrid {
  rows: WrapSourceCell[][];
  headerRows: number;
}

interface WrapAdapter {
  read(root: HTMLElement): WrapGrid;
  apply(root: HTMLElement, widths: readonly number[]): void;
  clear(root: HTMLElement): void;
}

const px = (n: number): string => `${n.toFixed(2)}px`;

/** 编辑器来源：`.cm-lp-table` 里每行一个 `.cm-lp-table-row`，cell 是 `span.cm-lp-table-cell`，按
 *  `aria-colindex` 分列，表头行的 cell 带 `role="columnheader"`。 */
const gridAdapter: WrapAdapter = {
  read(root) {
    const cols = Number(root.getAttribute("aria-colcount")) || 0;
    const rows: WrapSourceCell[][] = [];
    let headerRows = 0;
    for (const row of root.querySelectorAll<HTMLElement>(".cm-lp-table-row")) {
      const cells = [...row.querySelectorAll<HTMLElement>(".cm-lp-table-cell")].filter(
        (cell) => cell.parentElement?.closest(".cm-lp-table-cell") === null || cell.parentElement?.closest(".cm-lp-table-cell") === undefined,
      );
      const header = cells.some((cell) => cell.getAttribute("role") === "columnheader");
      if (header && rows.length === headerRows) headerRows++;
      const out: WrapSourceCell[] = [];
      for (const cell of cells) {
        const index = (Number(cell.getAttribute("aria-colindex")) || 1) - 1;
        const role: WrapRole = header ? "head" : index === 0 ? "first" : "body";
        const existing = out[index];
        if (existing !== undefined) existing.text += cell.textContent ?? "";
        else out[index] = { text: cell.textContent ?? "", el: cell, role };
      }
      rows.push(out);
    }
    const width = Math.max(cols, ...rows.map((r) => r.length));
    for (const r of rows) for (let c = 0; c < width; c++) r[c] ??= { text: "", el: null, role: "body" };
    return { rows, headerRows };
  },
  apply(root, widths) {
    root.classList.add(WRAPPED_CLASS);
    root.style.setProperty("--cm-lp-table-tracks", widths.map(px).join(" "));
    root.style.setProperty("--cm-lp-table-width", px(widths.reduce((s, w) => s + w, 0)));
  },
  clear(root) {
    root.classList.remove(WRAPPED_CLASS);
    root.style.removeProperty("--cm-lp-table-tracks");
    root.style.removeProperty("--cm-lp-table-width");
  },
};

/** 对话面板来源：真 `<table>`（thead / tbody / th / td）。折行 = 插一个 `<colgroup>`（每列一个
 *  `<col>`，宽度为整列宽）+ `table-layout: fixed`（样式在 src/harness-panel.css）。 */
const tableAdapter: WrapAdapter = {
  read(root) {
    const table = root as HTMLTableElement;
    const rows: WrapSourceCell[][] = [];
    let headerRows = 0;
    for (const row of table.rows) {
      const inHead = row.parentElement?.tagName === "THEAD";
      if (inHead) headerRows++;
      rows.push(
        [...row.cells].map((cell) => ({
          text: (cell.textContent ?? "").replace(/\s+/g, " ").trim(),
          el: cell,
          role: inHead ? ("head" as const) : ("body" as const),
        })),
      );
    }
    const width = Math.max(0, ...rows.map((r) => r.length));
    for (const r of rows) while (r.length < width) r.push({ text: "", el: null, role: "body" });
    return { rows, headerRows };
  },
  apply(root, widths) {
    this.clear(root);
    root.classList.add(WRAPPED_CLASS);
    root.style.setProperty("--cm-lp-table-width", px(widths.reduce((s, w) => s + w, 0)));
    const group = document.createElement("colgroup");
    for (const w of widths) {
      const col = document.createElement("col");
      col.style.width = px(w);
      group.append(col);
    }
    root.insertBefore(group, root.firstChild);
  },
  clear(root) {
    root.classList.remove(WRAPPED_CLASS);
    root.style.removeProperty("--cm-lp-table-width");
    for (const group of root.querySelectorAll(":scope > colgroup")) group.remove();
  },
};

/**
 * 写回用的像素值向上取整到 0.01px：`toFixed(2)` 的四舍五入有一半情况往下取，轨道比浏览器按 1/64px 向上
 * 对齐后的文本自然宽窄 0.02px 就会在空格 / CJK 字间折行（WebKit 实测）。取整多出来的几百分之一像素，从
 * 仍在折行（宽度小于自然宽）的最宽那一列里扣回，合计不变。
 */
export function roundUpWidths(widths: readonly number[], naturals: readonly number[]): number[] {
  const up = widths.map((w) => Math.ceil(w * 100 - 1e-9) / 100);
  const excess = up.reduce((s, w) => s + w, 0) - widths.reduce((s, w) => s + w, 0);
  let pick = -1;
  up.forEach((w, c) => {
    if (w < (naturals[c] ?? 0) - 0.01 && (pick < 0 || w > up[pick])) pick = c;
  });
  if (pick >= 0 && excess > 0) up[pick] = Math.max(widths[pick], up[pick] - excess);
  return up;
}

/** 折行态的 class（两种来源共用；样式在 src/style.css 与 src/harness-panel.css）。 */
const WRAPPED_CLASS = "is-wrapped";

function wrapAdapterFor(root: HTMLElement): WrapAdapter | null {
  if (root.classList.contains("cm-lp-table")) return gridAdapter;
  if (root.tagName === "TABLE") return tableAdapter;
  return null;
}

/** 量一个 CJK 字宽用的样本字（转义写法：文案门禁禁止 src 里出现中文字面量，这不是文案）。 */
const CJK_SAMPLE = String.fromCharCode(0x6c49);

const cssPx = (value: string): number => Number.parseFloat(value) || 0;

/** 各列在不折行态下的真实渲染宽（含内边距）：每列取第一个有元素的格子读一次宽度（grid 的 cell 与表格的
 *  th / td 的宽度都等于所在列宽）。点击时 O(列数) 次读取，不逐格读。 */
function naturalColumnWidths(grid: WrapGrid): number[] {
  const cols = grid.rows[0]?.length ?? 0;
  const out: number[] = [];
  for (let c = 0; c < cols; c++) {
    const el = grid.rows.map((row) => row[c]?.el).find((e) => e !== null && e !== undefined) ?? null;
    out.push(el === null ? 0 : el.getBoundingClientRect().width);
  }
  return out;
}

/** 水平内边距合计（取代表 cell 的计算样式，不写常量）。 */
function horizontalPadding(el: HTMLElement | null): number {
  if (el === null) return 0;
  const cs = getComputedStyle(el);
  return cssPx(cs.paddingLeft) + cssPx(cs.paddingRight);
}

/**
 * 读快照表 → 求解 → 写回（点击 / 命令时一次完成）。返回是否真的写了折行态。
 * 文本宽度用画布 measureText 估计，字体取各角色代表 cell 的计算样式；只估计不定论——最终折行由浏览器
 * 按轨道宽度完成，偏差至多多折或少折一行（overflow-wrap: anywhere 兜底，不会裁切）。
 */
function solveAndApply(root: HTMLElement, adapter: WrapAdapter, available: number): boolean {
  // 折行态下重新求解（窗口宽度变化）时克隆表正处于折行态：先回到不折行态再读真实自然宽（同一个同步
  // 任务内，不绘制）。
  adapter.clear(root);
  const grid = adapter.read(root);
  if (grid.rows.length === 0 || grid.rows[0].length === 0) return false;
  const context = document.createElement("canvas").getContext("2d");
  if (context === null) return false;

  const cache = new Map<string, number>();
  const measureWith = (font: string) => (s: string): number => {
    const key = `${font}|${s}`;
    let w = cache.get(key);
    if (w === undefined) {
      context.font = font;
      w = context.measureText(s).width;
      cache.set(key, w);
    }
    return w;
  };
  // 每个角色只读一次计算样式（不逐格读样式 / 布局）：字体、字距取该角色的第一个代表 cell。
  const styleOf = new Map<WrapRole, { font: string; spacing: number }>();
  const roleStyle = (role: WrapRole, el: HTMLElement | null): { font: string; spacing: number } | null => {
    const known = styleOf.get(role);
    if (known !== undefined) return known;
    if (el === null) return null;
    const cs = getComputedStyle(el);
    const spacing = cs.letterSpacing === "normal" ? 0 : cssPx(cs.letterSpacing);
    const style = { font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, spacing };
    styleOf.set(role, style);
    return style;
  };
  for (const row of grid.rows) for (const cell of row) roleStyle(cell.role, cell.el);
  const fallback = styleOf.get("body") ?? [...styleOf.values()][0];
  if (fallback === undefined) return false;

  const rows: WrapCell[][] = grid.rows.map((row) =>
    row.map((cell) => {
      const style = styleOf.get(cell.role) ?? fallback;
      return cellOfText(cell.text, measureWith(style.font), style.spacing);
    }),
  );
  const bodyCell = grid.rows.flat().find((cell) => cell.role !== "head" && cell.el !== null) ?? grid.rows.flat().find((cell) => cell.el !== null);
  const padding = horizontalPadding(bodyCell?.el ?? null);
  const cjkWidth = measureWith((styleOf.get("body") ?? fallback).font)(CJK_SAMPLE);

  const naturals = naturalColumnWidths(grid);
  const solved = solveWrapWidths({ rows, headerRows: grid.headerRows, padding, cjkWidth, naturalWidths: naturals }, available);
  // 求解的输入已含各列的真实自然宽（下界），`fits`（自然宽合计不超过可用宽）只可能出现在「布局说放不下、
  // 差值在取整误差内」的边缘：保持自然宽，不按比例放大——放大会保留被离群格撑大的 max 的大小关系，
  // 让离群列宽过典型宽更大的列（违反保序）。
  const widths = roundUpWidths(solved.widths, naturals);
  adapter.apply(root, widths);
  return true;
}

export interface TableFullscreenOptions {
  mount: HTMLElement;
  /** 关闭后把焦点交还编辑器：焦点一直在遮罩上，不交还就「关掉了也走不了」（同键位面板）。 */
  restoreFocus(): void;
}

/** 装配遮罩（DOM、焦点、四条关闭路径）。DOM 惰性建立：首次打开时才建——文档打开路径与
 *  键入路径因此零新增工作（ADR 0002 §6；spec 的「文档打开路径零新增」scenario）。 */
export function createTableFullscreen(options: TableFullscreenOptions): TableFullscreen {
  let state: TableFullscreenState | null = null;
  /** 快照容器（全选的落面）。菜单路径与遮罩内 ⌘A 共用一处内容根，MUST NOT 由装配层查 DOM。 */
  let selectRoot: HTMLElement | null = null;
  /** 本次打开的可激活元素装配（change align-snapshot-link-activation-dec11）；遮罩收起时清空。 */
  let activation: SnapshotActivation | null = null;
  let host: SnapshotHost | null = null;
  /** 遮罩根（惰性建立后赋值）：host 的几何 / 焦点服务读它。 */
  let overlayRoot: HTMLElement | null = null;

  // 折行态（每次打开重置：不记忆，不跨次、不跨表、不写配置）。
  /** 当前快照的克隆根与它的适配；load 时建、关闭后失效。 */
  let current: { root: HTMLElement; adapter: WrapAdapter | null; natural: number } | null = null;
  let wrapped = false;
  let wrapButton: HTMLButtonElement | null = null;
  let wrapTip: HTMLElement | null = null;
  let measureAvailable: () => number = () => 0;
  let lastSolvedAvailable = 0;
  /** 窗口宽度不变时连续由观察器触发的重求解次数（防御：滚动条出没引起的来回振荡）。 */
  let observerSolves = 0;
  let lastInnerWidth = 0;
  let resizeObserver: ResizeObserver | null = null;
  /** 面板（滚动容器）：求解前后保存 / 恢复滚动位置——求解会短暂回到不折行态读真实自然宽，那一刻的布局更矮，浏览器会把过大的 scrollTop 钳小。 */
  let scroller: HTMLElement | null = null;

  function syncWrapButton(visible: boolean): void {
    if (wrapButton === null || wrapTip === null) return;
    wrapButton.hidden = !visible;
    wrapButton.setAttribute("aria-pressed", String(wrapped && visible));
    wrapButton.setAttribute("aria-label", t("D1195"));
    wrapTip.textContent = wrapped ? t("D1196") : t("D1195");
  }

  function setWrapped(next: boolean, available: number): void {
    if (current === null || current.adapter === null) return;
    if (next) {
      const top = scroller?.scrollTop ?? 0;
      const left = scroller?.scrollLeft ?? 0;
      wrapped = solveAndApply(current.root, current.adapter, available);
      lastSolvedAvailable = available;
      if (scroller !== null) {
        scroller.scrollTop = top;
        scroller.scrollLeft = left;
      }
    } else {
      current.adapter.clear(current.root);
      wrapped = false;
    }
  }

  /** 钮是否出现 + 折行态下随可用宽重算。只读两次几何（克隆表的自然宽在打开时读过一次并缓存、
   *  可用宽现读），不进求解；折行态下可用宽变化才重新求解（窗口调整）。 */
  function refreshWrap(fromObserver: boolean): void {
    if (current === null || current.adapter === null) return;
    const available = measureAvailable();
    const canWrap = current.natural > available + 0.5;
    if (!canWrap) {
      if (wrapped) setWrapped(false, available);
      syncWrapButton(false);
      return;
    }
    if (wrapped && Math.abs(available - lastSolvedAvailable) > 0.5) {
      if (window.innerWidth !== lastInnerWidth) observerSolves = 0;
      lastInnerWidth = window.innerWidth;
      if (!fromObserver || observerSolves++ < 3) setWrapped(true, available);
    }
    syncWrapButton(true);
  }

  function toggleWrap(): boolean {
    if (state?.isOpen() !== true || current === null || current.adapter === null) return false;
    const available = measureAvailable();
    if (!(current.natural > available + 0.5)) return false;
    observerSolves = 0;
    lastInnerWidth = window.innerWidth;
    setWrapped(!wrapped, available);
    syncWrapButton(true);
    return true;
  }

  /** 层栈里的「关闭这一层」唯一实现（change fix-escape-overlay-close-oct24）：注销 + 状态机的
   *  `close("escape")`（含交还焦点）。就地键处理器与窗口级兜底都调它——两层路径共用一份实现，
   *  且**注销必须在这里**：状态机本身不碰层栈（它是共享的纯逻辑模块），只在 handle 的 close() 里
   *  注销会让「按 Esc 关闭」这条路径留下一个已关闭的层占着栈顶，下一拍 Escape 被它静默吞掉。 */
  function closeByEscape(): void {
    unregisterEscapeLayer("table-fullscreen");
    state?.close("escape");
  }

  function ensureState(): TableFullscreenState {
    if (state !== null) return state;

    const overlay = document.createElement("div");
    overlay.className = "lumir-table-fs-overlay";
    overlay.hidden = true;
    overlay.tabIndex = -1;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const panel = document.createElement("div");
    panel.className = "lumir-table-fs-panel";
    const snapshot = document.createElement("div");
    snapshot.className = SNAPSHOT_CLASS;
    panel.append(snapshot);
    // 不滚动的定位框：给折行钮当包含块，钮因此落在面板可视盒外沿右上方、不随内容滚动。零几何足迹
    //（面板盒与加框前逐值一致，见 tests/visual/scenes/table-fullscreen-wrap-dec11.spec.ts 的几何核对）。
    const frame = document.createElement("div");
    frame.className = "lumir-table-fs-frame";
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${BLOCK_TRIGGER_CLASS} lumir-table-fs-wrap-trigger`;
    button.innerHTML = WRAP_ICON;
    button.hidden = true;
    button.setAttribute("aria-pressed", "false");
    // mousedown 不抢焦点（同既有触发钮）：否则遮罩失焦触发 blur 关闭路径，也会清掉快照里的文本选区。
    // 钮不进 Tab 序（遮罩内 Tab 被就地消费），键盘入口是命令 table.toggle-fullscreen-wrap。
    button.tabIndex = -1;
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      toggleWrap();
    });
    const tip = document.createElement("span");
    tip.className = "lumir-table-fs-tip";
    tip.setAttribute("aria-hidden", "true");
    wrapButton = button;
    wrapTip = tip;
    scroller = panel;
    frame.append(panel, button, tip);
    overlay.append(frame);
    options.mount.append(overlay);
    overlayRoot = overlay;
    // 可用宽 = 遮罩内容区能给面板内容盒的最大宽（遮罩内边距、面板边框与内边距之外）。按容量而不是
    // 面板当前宽度算：折行态下面板宽 = 表宽，窗口放宽时面板自己不会变宽。
    measureAvailable = () => {
      const o = getComputedStyle(overlay);
      const p = getComputedStyle(panel);
      return (
        overlay.clientWidth -
        cssPx(o.paddingLeft) - cssPx(o.paddingRight) -
        cssPx(p.borderLeftWidth) - cssPx(p.borderRightWidth) -
        cssPx(p.paddingLeft) - cssPx(p.paddingRight)
      );
    };
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => refreshWrap(true));
    }

    const created = createTableFullscreenState({
      load(source, label) {
        overlay.setAttribute("aria-label", label);
        snapshot.replaceChildren();
        mirrorThemeScope(source, snapshot, SNAPSHOT_CLASS);
        const copy = source.cloneNode(true) as HTMLElement;
        // 配对在清理之前：源与克隆此刻同构，按同一选择器逐个对应（清理只摘不在选择器内的残留）。
        activation?.decorate(source, copy);
        cleanSnapshot(copy);
        snapshot.append(copy);
        // 每次打开回到不折行：新克隆本来就没有折行态，这里只重置状态与钮（遮罩此刻仍是 display:none，
        // 不量任何几何——对隐藏元素量宽度读到 0，见 show 里的判定）。
        wrapped = false;
        current = { root: copy, adapter: wrapAdapterFor(copy), natural: 0 };
        syncWrapButton(false);
      },
      show: () => {
        overlay.hidden = false;
        // 滚动位置必须在显示之后清零：display:none 期间对没有渲染盒的元素赋 scrollLeft 是空操作
        //（CSSOM View），而关闭时浏览器保存滚动位置、下次显示时恢复——上一张表滚到过右端时，
        // 新快照会继承那个横向位置。先显示再清零，赋值才真正生效（每次打开滚动位置为原点的不变量）。
        panel.scrollTop = 0;
        panel.scrollLeft = 0;
        // 钮的显隐在遮罩显示**之后**判定（display:none 时没有布局盒）：读一次克隆表自然宽并缓存，
        // 再与可用宽比较。不量文本、不求解（那只在点击时发生）。
        if (current !== null && current.adapter !== null) {
          current.natural = current.root.getBoundingClientRect().width;
          refreshWrap(false);
          resizeObserver?.observe(overlay);
        }
      },
      hide: () => {
        resizeObserver?.disconnect();
        // 先把落在遮罩内的 DOM 选区清掉，再隐藏：隐藏一个还持有选区的子树会让浏览器把选区
        // 异步搬迁（实测 0–300ms 内出现一次 selectionchange），CM 会把搬迁后的位置同步成
        // caret 0，把「关闭后交还焦点、caret 不动」的口径打破。同步清掉就没有被搬迁的选区。
        clearSelectionWithin(overlay);
        overlay.hidden = true;
        activation?.dismiss?.();
        activation = null;
      },
      focus: () => overlay.focus(),
      restoreFocus: () => options.restoreFocus(),
    });

    // 点击遮罩（面板以外的区域）关闭。MUST preventDefault：点击非可聚焦元素会让遮罩失焦，
    // 焦点兜底那条 blur 会把遮罩关掉且**不抢焦点**，随后这次点击的关闭路径已经无事可做，
    // 焦点掉到 <body>——表现是「关掉了，但键盘没回到编辑器」（M184 design §4.2 的坑）。
    overlay.addEventListener("mousedown", (event) => {
      if (event.target !== overlay) return;
      event.preventDefault();
      created.close("overlay");
    });
    // 关闭键就地消费（Esc）；⌘A 就地全选快照内容（M650：遮罩是第三个能持焦、有可选文本的
    // 面，不消费就会落到引擎的文档级全选——选区含标题栏与蒙层后的正文；见 change design §2）。
    // Tab 挡在遮罩内——放行 Tab 会让焦点走进编辑器内容区，而遮罩还开着（快照里有可激活元素时在它们之间循环，没有时就地消费，见下），
    // 后续按键就又能穿透到文档（aria-modal 的语义当场失效）。
    overlay.addEventListener("keydown", (event) => {
      // Escape 归**窗口级兜底同一个** `escapeRouter.handle`（change fix-escape-overlay-close-oct24）：
    // 按层的打开序关**栈顶**（不持焦的 hover 提示可以后开在下层之上），关闭实现是该层登记时的
    // 既有 close；准入（无修饰才关、组合期让路、已消费让路）也只有那一份。无修饰才是关闭意图；带修饰键
      // 只消费默认行为、不关遮罩；组合期归输入法。就地判据与窗口级兜底同源，本文件不再自判。
      if (escapeRouter.handle(event)) return;
      const token = keyToken(event);
      if (token === null) return;
      // 组合期的 Escape 不消费也不关（上面那条返回 false 才走到这里）；其余 token 照旧。
      if (token === "Escape") return;
      if (token === "Cmd-A") { // token 归一化把单字符键名大写（键位表里写 Cmd-a）
        event.preventDefault();
        selectAllOf(snapshot);
        return;
      }
      // 快照里的可激活元素（ADR 0010 第 4 条）：焦点所在时 Enter = 普通点击、⌘⏎ = ⌘-点击、⌥⏎ = 链接菜单命令
      //（只有 ↗︎ 类弹链接菜单，其余类别不消费）；组合期的 Enter 归输入法（isImeKeydown）。判据与其余只读面共用
      //（src/pointer-gesture.ts）。任何 Enter 变体都 preventDefault：同时挡掉 <button> 克隆的原生 Enter 激活
      //（否则同一次按键激活两次）与窗口级分发器；⌃⏎ / ⇧⏎ 因此既不激活也不落到遮罩的其他按键处理。
      if (event.key === "Enter" && !isImeKeydown(event)) {
        const actEl = actElementOf(event.target);
        if (actEl !== null) {
          event.preventDefault();
          const outcome = elementKeyOutcome(event);
          if (outcome === "plain") dispatchActivation(actEl, "primary");
          else if (outcome === "cmd") dispatchActivation(actEl, "direct");
          else if (outcome === "alt") dispatchActivation(actEl, "alt");
          return;
        }
      }
      // Tab / ⇧Tab 在快照里的可激活元素间循环、不出遮罩；没有可激活元素时就地消费。
      if (token === "Tab" || token === "Shift-Tab") {
        event.preventDefault();
        const items = [...snapshot.querySelectorAll<HTMLElement>(SNAPSHOT_ACT_SELECTOR)];
        if (items.length === 0) return;
        const at = items.indexOf(document.activeElement as HTMLElement);
        const last = items.length - 1;
        const next = token === "Tab" ? (at < 0 || at >= last ? 0 : at + 1) : at <= 0 ? last : at - 1;
        items[next].focus();
        return;
      }
      if (!created.handleKeyToken(token)) return;
      // 先于 window 上的分发器消费：分发器对已消费事件（defaultPrevented）让路。
      event.preventDefault();
    });
    // 点击 / 激活快照里的可激活元素（遮罩根上的委托监听；克隆里不挂任何监听，结构性只读不变）。
    // 抬起（click）时判定：按下只记位置——拖选文字也会派发 click，位移超过点击抖动或有非折叠选区
    // 即视为选择手势、不激活；⌃ / ⇧ / ⌥-点击让回系统与原生选区（ADR 0010 手势表）。
    // 选区判据只认**本次按下期间新产生**的选区：mousedown 时记下快照里原本有没有非折叠选区——WebKit 在
    // 拖选之后的下一次原地点击里，click 时刻选区仍未折叠（chromium 已折叠），不区分就会让那次点击无反应。
    // 键盘合成的 click（Space 激活 <button> 克隆，detail = 0，坐标 0,0）没有按下记录，不适用位移 / 选区判据。
    let pressAt: (ElementPress & { hadSelection: boolean }) | null = null;
    const selectionInSnapshot = (): boolean => {
      const selection = window.getSelection();
      return selection !== null && !selection.isCollapsed && snapshot.contains(selection.anchorNode);
    };
    overlay.addEventListener("mousedown", (event) => {
      pressAt = { ...elementPressOf(event), hadSelection: selectionInSnapshot() };
    });
    overlay.addEventListener("click", (event) => {
      // 每次 click 都结束上一次按下记录（点空白处也清，不让它残留到之后的键盘合成 click）。
      const start = pressAt;
      pressAt = null;
      const actEl = actElementOf(event.target);
      if (actEl === null) return;
      // 一律拦下默认行为：克隆里若还有可导航的元素（<a href>）也不得让 webview 导航。
      event.preventDefault();
      // 修饰键 / 位移判据与其余只读面元素共用（src/pointer-gesture.ts）；「非折叠选区」判据是快照面特有的，仍留在这里。
      const outcome = elementClickOutcome(start, elementReleaseOf(event));
      if (outcome === "ignore") return;
      if (event.detail !== 0 && selectionInSnapshot() && !(start?.hadSelection ?? false)) return;
      dispatchActivation(actEl, outcome === "cmd" ? "direct" : "primary");
    });
    function actElementOf(target: EventTarget | null): HTMLElement | null {
      const el = target instanceof Element ? target.closest<HTMLElement>(SNAPSHOT_ACT_SELECTOR) : null;
      return el !== null && snapshot.contains(el) ? el : null;
    }
    function dispatchActivation(el: HTMLElement, gesture: SnapshotGesture): void {
      if (activation === null || host === null) return;
      activation.activate(el, gesture, host);
    }

    // 焦点离开遮罩即关闭，且不抢焦点（照 src/toc.ts 的口径）：它兜住「在遮罩之上另开了面板」
    //（global 作用域的命令在模态层上照常生效，新面板抢走焦点）与「窗口失活」两件事。
    // 用 focusout（冒泡）而不是 blur：遮罩里的可激活元素可聚焦后，焦点常在子元素上，遮罩自身的 blur
    // 听不到「子元素失焦」。焦点移进遮罩自己的后代、或移进叠在它之上的子层（链接菜单 / 放大图）都
    // 不算离开——那两层的主动关闭自己把焦点还回来，被动关闭时遮罩保持打开、由 Esc / 点击收起。
    //
    // **文档代际变化不在它的射程**（M286 改正这条注释，原稿声称它兜住三件事）：外部改写当前
    // 文档时 app 会就地重载，而重载**不移动焦点**（`reloadSession` 不调 `view.focus()`）——
    // M279 的 T6 实测遮罩一直持焦、这条 blur 从不触发，遮罩因此停在一份已不存在的内容上。
    // 现在由装配层在重载处显式 `close("document")`（`src/main.ts` 的 `closeDocumentOverlays`）。
    // 窗口失活（`relatedTarget` 为空且 `!document.hasFocus()`）不算离开：执行菜单里的打开项 / ⌘-点击外链会让
    // 系统浏览器夺走焦点，规格要求此时遮罩保持打开；用户回到应用时焦点仍在原元素（失活不改 activeElement），
    // 即回到原来的全屏阅读位置。窗口内的焦点离开（另一个元素、另开面板）仍按原口径关闭。
    overlay.addEventListener("focusout", (event) => {
      const next = event.relatedTarget;
      if (next instanceof Element && (overlay.contains(next) || next.closest(CHILD_LAYER_SELECTOR) !== null)) return;
      if (next === null && !document.hasFocus()) return;
      created.close("blur");
    });

    state = created;
    selectRoot = snapshot;
    return created;
  }

  const handle: TableFullscreen = {
    open(source, label, next) {
      activation = next ?? null;
      const state = ensureState();
      host ??= {
        close: () => handle.close("navigate"),
        bounds: () => {
          const r = overlayRoot!.getBoundingClientRect();
          return {
            left: Math.max(r.left, 0),
            top: Math.max(r.top, 0),
            right: Math.min(r.right, window.innerWidth),
            bottom: Math.min(r.bottom, window.innerHeight),
          };
        },
        restoreFocus: (el) => {
          if (!overlayRoot!.hidden && el.isConnected) el.focus({ preventScroll: true });
        },
        // 放大层的 onClose 在它自己的焦点归还**之前**触发；微任务排到归还之后再判。
        afterLayerClosed: (el) => {
          queueMicrotask(() => {
            const root = overlayRoot;
            if (root === null || root.hidden || state?.isOpen() !== true) return;
            if (root.contains(document.activeElement)) return;
            if (!document.hasFocus()) {
              if (el.isConnected) el.focus({ preventScroll: true });
              return;
            }
            handle.close("blur");
          });
        },
      };
      state.open(source, label);
      // 层栈登记与开合同源（change fix-escape-overlay-close-oct24）：注销在 close()——五条
      // 关闭路径（Esc / 点遮罩 / toggle / blur / 文档换代）都经过它。关闭实现复用状态机的
      // `close("escape")`（含交还焦点），MUST NOT 在兜底里另写一份。
      registerEscapeLayer("table-fullscreen", closeByEscape);
    },
    close(reason) {
      if (state?.isOpen() === true) unregisterEscapeLayer("table-fullscreen");
      state?.close(reason);
    },
    isOpen() {
      return state?.isOpen() ?? false;
    },
    selectAll() {
      if (state?.isOpen() !== true || selectRoot === null) return;
      selectAllOf(selectRoot);
    },
    canWrap() {
      return state?.isOpen() === true && wrapButton !== null && !wrapButton.hidden;
    },
    toggleWrap,
    isWrapped() {
      return state?.isOpen() === true && wrapped;
    },
  };
  return handle;
}
