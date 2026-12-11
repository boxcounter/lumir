// 表格全屏折行场景（change propose-table-fullscreen-wrap-dec11）两个 spec 共用的页面读数。
// 只读：一次 evaluate 取齐折行钮、快照表、面板与遮罩的几何，断言留给各 spec。

import type { Page } from "@playwright/test";

export interface WrapReading {
  open: boolean;
  /** 折行钮是否「存在」：在 DOM 里、未 hidden、有非零渲染盒（不在读屏树的不可见钮不算存在）。 */
  hasButton: boolean;
  buttonInDom: boolean;
  pressed: string | null;
  buttonLabel: string | null;
  buttonRect: { left: number; top: number; width: number; height: number } | null;
  tipText: string | null;
  tableWidth: number;
  /** 遮罩给面板内容盒的最大宽：遮罩内容区 − 面板边框与内边距（独立于实现里的同一公式：这里直接读计算样式）。 */
  capacity: number;
  panelClientWidth: number;
  panelScrollWidth: number;
  panelClientHeight: number;
  panelScrollHeight: number;
  panelRect: { left: number; top: number; width: number; height: number };
  frameRect: { left: number; top: number; width: number; height: number } | null;
  /** 第一行（表头）各列单元格的渲染宽（含内边距）。 */
  columnWidths: number[];
  /** 第一个数据行各列单元格的渲染高。 */
  firstBodyRowHeights: number[];
  text: string;
  cellCount: number;
  firstColWhiteSpace: string;
  hasColgroup: boolean;
  isWrappedClass: boolean;
  tracks: string | null;
  selection: string;
  focusInside: boolean;
}

export function readWrap(page: Page): Promise<WrapReading> {
  return page.evaluate(() => {
    const overlay = document.querySelector<HTMLElement>(".lumir-table-fs-overlay");
    const panel = overlay?.querySelector<HTMLElement>(".lumir-table-fs-panel") ?? null;
    const frame = overlay?.querySelector<HTMLElement>(".lumir-table-fs-frame") ?? null;
    const button = overlay?.querySelector<HTMLElement>(".lumir-table-fs-wrap-trigger") ?? null;
    const tip = overlay?.querySelector<HTMLElement>(".lumir-table-fs-tip") ?? null;
    const table = overlay?.querySelector<HTMLElement>(".lumir-table-fs-snapshot")?.firstElementChild as HTMLElement | null;
    const rect = (el: Element | null) => {
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    };
    const px = (v: string) => Number.parseFloat(v) || 0;
    let capacity = 0;
    if (overlay !== null && panel !== null) {
      const o = getComputedStyle(overlay);
      const p = getComputedStyle(panel);
      capacity =
        overlay.clientWidth - px(o.paddingLeft) - px(o.paddingRight) -
        px(p.borderLeftWidth) - px(p.borderRightWidth) - px(p.paddingLeft) - px(p.paddingRight);
    }
    const isGrid = table?.classList.contains("cm-lp-table") === true;
    const headCells = table === null ? [] : isGrid
      ? [...table.querySelectorAll<HTMLElement>(".cm-lp-table-row:first-child .cm-lp-table-cell")]
      : [...table.querySelectorAll<HTMLElement>("thead th")];
    const bodyCells = table === null ? [] : isGrid
      ? [...(table.querySelectorAll<HTMLElement>(".cm-lp-table-row")[1]?.querySelectorAll<HTMLElement>(".cm-lp-table-cell") ?? [])]
      : [...table.querySelectorAll<HTMLElement>("tbody tr:first-child td")];
    const buttonBox = button?.getBoundingClientRect();
    const sel = window.getSelection();
    return {
      open: overlay !== null && !overlay.hidden,
      hasButton: button !== null && !button.hidden && (buttonBox?.width ?? 0) > 0 && (buttonBox?.height ?? 0) > 0,
      buttonInDom: button !== null,
      pressed: button?.getAttribute("aria-pressed") ?? null,
      buttonLabel: button?.getAttribute("aria-label") ?? null,
      buttonRect: rect(button),
      tipText: tip?.textContent ?? null,
      tableWidth: table?.getBoundingClientRect().width ?? 0,
      capacity,
      panelClientWidth: panel?.clientWidth ?? 0,
      panelScrollWidth: panel?.scrollWidth ?? 0,
      panelClientHeight: panel?.clientHeight ?? 0,
      panelScrollHeight: panel?.scrollHeight ?? 0,
      panelRect: rect(panel) ?? { left: 0, top: 0, width: 0, height: 0 },
      frameRect: rect(frame),
      columnWidths: headCells.map((c) => c.getBoundingClientRect().width),
      firstBodyRowHeights: bodyCells.map((c) => c.getBoundingClientRect().height),
      text: table?.textContent ?? "",
      cellCount: table?.querySelectorAll(".cm-lp-table-cell, th, td").length ?? 0,
      firstColWhiteSpace: bodyCells[0] === undefined ? "" : getComputedStyle(bodyCells[0]).whiteSpace,
      hasColgroup: table?.querySelector(":scope > colgroup") != null,
      isWrappedClass: table?.classList.contains("is-wrapped") ?? false,
      tracks: table?.style.getPropertyValue("--cm-lp-table-tracks") || null,
      selection: sel === null ? "" : sel.toString(),
      focusInside: overlay !== null && overlay.contains(document.activeElement),
    };
  });
}

/** 对 canvas measureText 计数（折行的文本宽度测量只在点击时发生）。必须在 page.goto 之前挂。 */
export async function countMeasure(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __measureCalls: number };
    w.__measureCalls = 0;
    const original = CanvasRenderingContext2D.prototype.measureText;
    CanvasRenderingContext2D.prototype.measureText = function (this: CanvasRenderingContext2D, text: string) {
      w.__measureCalls++;
      return original.call(this, text);
    };
  });
}

export const measureCalls = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __measureCalls: number }).__measureCalls);
