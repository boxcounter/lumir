// 表格全屏「智能折行」——编辑器来源（change propose-table-fullscreen-wrap-dec11，tasks 4.1 / 2.6）。
//
// 判据只落在不变量上（填满 / 保序 / 可读下限 / 文本不变 / 不记忆 / 只在点击时测量 / 编辑器内表格不变），
// 不碰整页像素基线；求解规则本体的数值对账在 tests/unit/table-wrap-widths.test.ts。
// 每条负向断言都配同场景的正观测（窄表无钮 ↔ 宽表有钮；放得下不折行 ↔ 放不下折行），避免「读不到当成空」
// （REVIEW.md「读不到当成空」条）。对话面板来源的同一组判据在 harness-table-fullscreen-wrap-dec11.spec.ts。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri, configApplied } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { countMeasure, measureCalls, readWrap } from "./table-fullscreen-wrap-readings";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/表格放大全屏查看
// Guards: openspec:keymap-commands/表格全屏折行命令——table.toggle-fullscreen-wrap
// Guards: openspec:keymap-commands/表格全屏查看命令——table.toggle-fullscreen

const DOC_PATH = "scene.md";
const OPEN_KEY = "Cmd-j";
const OPEN_PRESS = "Meta+j";
const WRAP_KEY = "Ctrl-Shift-j";
const WRAP_PRESS = "Control+Shift+j";

// ---- 合成表（与 sim-fill.mjs 同一族生成器；不含任何真实 vault 内容） ----
const cjkPool = "天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈剑号巨阙珠称夜光果珍李柰菜重芥姜";
function cjkStr(n: number, seed: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += cjkPool[(seed * 7 + i * 3) % cjkPool.length];
  return s;
}
const shortA = ["苹果", "香蕉汁", "橙", "西瓜皮", "梨子", "桃"];
const OUTLIER = cjkStr(80, 3);

const NARROW = ["| 名称 | 数量 |", "| --- | --- |", "| 苹果 | 3 |", "| 香蕉汁 | 12 |"].join("\n");

/** Alex 的例子：列 A 多数 2–3 字、仅一格 80 字；列 B 每格约 40 字——自然宽约 1700px，放不进 1200 视口。 */
const WIDE = (() => {
  const rows = ["| 列A | 列B |", "| --- | --- |"];
  for (let i = 0; i < 24; i++) rows.push(`| ${i === 12 ? OUTLIER : shortA[i % 6]} | ${cjkStr(36 + (i % 9), i)} |`);
  return rows.join("\n");
})();

/** 首列超长（默认态被强制不折行）：折行态下首列也必须折行。 */
const FIRST = (() => {
  const rows = ["| 编号 | 说明 | 备注 |", "| --- | --- | --- |"];
  for (let i = 0; i < 10; i++) rows.push(`| ${cjkStr(55 + (i % 5), i)} | ${cjkStr(30, i + 4)} | ${cjkStr(20, i + 9)} |`);
  return rows.join("\n");
})();

/** 真机场景 40w 的宽表形态：第 1 列只有「行 N」（短、含一个空格，放得下）、其余 6 列各约 10–20 字。
 *  折行态下第 1 列不得被压到自然宽以下——否则「行 N」在空格处折成两行（真机 WKWebView 缺陷现场）。 */
const NARROW_FIRST = (() => {
  const rows = ["| 值 | 定义说明 | 判断标准 | 典型场景举例 | 恢复成本估计 | 建议时间段 | 备注说明 |", "| --- | --- | --- | --- | --- | --- | --- |"];
  for (let n = 1; n <= 6; n++) {
    rows.push(`| 行 ${n} | 单人、专注、认知负荷高的状态与它的完整描述 | 需要持续注意力与深度思考才能推进的工作 | 写设计稿、读论文、改架构这类整块工作 | 高，被打断两分钟约需十到十五分钟恢复 | 上午九点半到十二点之间 | 每日至少两块到三块 |`);
  }
  return rows.join("\n");
})();

const SOURCE = ["# 折行场景", "", "前段落。", "", NARROW, "", WIDE, "", FIRST, "", NARROW_FIRST, ""].join("\n");

type CmView = {
  state: { doc: { toString(): string }; selection: { main: { head: number } } };
  dispatch(spec: { selection?: { anchor: number } }): void;
  focus(): void;
};

async function openDoc(page: Page, options: { theme?: "light" | "dark" | "eink"; counting?: boolean } = {}): Promise<void> {
  if (options.counting === true) await countMeasure(page);
  await stubTauri(page, {
    entries: [{ path: DOC_PATH, kind: "file", size: SOURCE.length, mtime_ms: 0 }],
    files: { [DOC_PATH]: SOURCE },
    config: { keys: { [OPEN_KEY]: "table.toggle-fullscreen", [WRAP_KEY]: "table.toggle-fullscreen-wrap" }, theme: options.theme ?? "light" },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${DOC_PATH}"]`).click();
  await expect(page.locator(".cm-lp-table")).toHaveCount(4);
  await configApplied(page);
  await expectCurrentDoc(page, DOC_PATH);
  await page.waitForTimeout(80);
}

async function caretAt(page: Page, needle: string): Promise<void> {
  await page.evaluate((n) => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } };
    const view = el.cmTile.root.view;
    const at = view.state.doc.toString().indexOf(n);
    if (at < 0) throw new Error(`fixture 里找不到 ${n}`);
    view.dispatch({ selection: { anchor: at + 2 } });
    view.focus();
  }, needle);
}

const TABLES = {
  narrow: "| 名称 | 数量 |",
  wide: "| 列A | 列B |",
  first: "| 编号 | 说明 | 备注 |",
  shortFirst: "| 值 | 定义说明 |",
} as const;

async function openTable(page: Page, which: keyof typeof TABLES): Promise<void> {
  await caretAt(page, TABLES[which]);
  await page.keyboard.press(OPEN_PRESS);
  await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  await expect(page.locator(".lumir-table-fs-snapshot > .cm-lp-table")).toHaveCount(1);
}

const wrapButton = (page: Page) => page.locator(".lumir-table-fs-wrap-trigger");

test("折行钮只在放不下时出现：窄表无钮且保持自然宽，宽表有钮、默认不折行、几何同引入前", async ({ page }) => {
  await openDoc(page);

  await openTable(page, "narrow");
  const narrow = await readWrap(page);
  // 窄表：没有钮（不在可见布局里、不进读屏树——hidden 属性即不渲染）
  expect(narrow.hasButton).toBe(false);
  await expect(wrapButton(page)).toBeHidden();
  await expect(page.locator(".lumir-table-fs-overlay").getByRole("button")).toHaveCount(0);
  expect(narrow.tableWidth).toBeLessThan(narrow.capacity - 200); // 正观测：确实远窄于可用宽，没有被拉伸
  expect(narrow.panelScrollWidth).toBeLessThanOrEqual(narrow.panelClientWidth);
  // 窄表按钮不存在时命令门不命中：事件不消费（见下方命令入口场景），这里只确认没有折行类
  expect(narrow.isWrappedClass).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();

  await openTable(page, "wide");
  const wide = await readWrap(page);
  expect(wide.hasButton).toBe(true);
  expect(wide.pressed).toBe("false");
  expect(wide.buttonLabel).toBe("智能折行");
  // 默认几何：自然宽、横向可滚（与 fix 之前一致）、首列不折行
  expect(wide.tableWidth).toBeGreaterThan(wide.capacity + 100);
  expect(wide.panelScrollWidth).toBeGreaterThan(wide.panelClientWidth + 100);
  expect(wide.isWrappedClass).toBe(false);
  expect(wide.firstColWhiteSpace).not.toBe("pre-wrap");
  // 钮在面板可视盒外沿右上方（落在遮罩内边距里），不压内容
  expect(wide.buttonRect).not.toBeNull();
  const b = wide.buttonRect!;
  expect(b.top + b.height).toBeLessThanOrEqual(wide.panelRect.top + 1);
  expect(Math.abs(b.left + b.width - (wide.panelRect.left + wide.panelRect.width))).toBeLessThanOrEqual(1);
  expect(b.width).toBe(26);
  expect(b.height).toBe(24);
});

test("定位框零几何足迹：框盒 = 面板盒；面板宽 = min(表宽 + 内边距与边框, 遮罩内容区)；窄表居中", async ({ page }) => {
  await openDoc(page);
  const viewport = page.viewportSize()!;
  for (const which of ["narrow", "wide"] as const) {
    await openTable(page, which);
    const r = await readWrap(page);
    expect(r.frameRect).toEqual(r.panelRect);
    const chrome = 2 * 24 + 2; // 面板左右内边距 + 边框（light）
    const expected = Math.min(r.tableWidth + chrome, viewport.width - 80);
    expect(Math.abs(r.panelRect.width - expected)).toBeLessThanOrEqual(1);
    // 水平居中于视口（遮罩 flex 居中）：左右余量相等
    expect(Math.abs(r.panelRect.left - (viewport.width - (r.panelRect.left + r.panelRect.width)))).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();
  }
});

test("点击折行后填满、保序、可读下限、文本逐字节不变；再点一次回到自然宽", async ({ page }) => {
  await openDoc(page);
  await openTable(page, "wide");
  const before = await readWrap(page);

  await wrapButton(page).click();
  const after = await readWrap(page);
  expect(after.pressed).toBe("true");
  expect(after.isWrappedClass).toBe(true);
  expect(after.tipText).toBe("恢复不折行");
  // 填满：表宽 = 可用宽（≤1px），遮罩内容器无横向滚动
  expect(Math.abs(after.tableWidth - after.capacity)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.capacity - (page.viewportSize()!.width - 130))).toBeLessThanOrEqual(1);
  expect(after.panelScrollWidth).toBeLessThanOrEqual(after.panelClientWidth);
  // 保序 + 可读下限：列 A（多数 2–3 字、一个 80 字离群格）不宽于列 B；不低于 4 个 CJK 字 + 右内边距
  const [colA, colB] = after.columnWidths;
  expect(colA).toBeLessThanOrEqual(colB + 1);
  expect(colA).toBeGreaterThanOrEqual(4 * 13 + 14 - 2);
  expect(after.columnWidths.reduce((s, w) => s + w, 0)).toBeCloseTo(after.tableWidth, 0);
  // 文本不变：折行只改布局
  expect(after.text).toBe(before.text);
  expect(after.cellCount).toBe(before.cellCount);
  // 折行真的发生了：离群格折成多行（整表高度大于不折行态）
  expect(after.panelScrollHeight).toBeGreaterThan(before.panelScrollHeight);

  await wrapButton(page).click();
  const back = await readWrap(page);
  expect(back.pressed).toBe("false");
  expect(back.isWrappedClass).toBe(false);
  expect(back.tracks).toBeNull();
  expect(back.tableWidth).toBeCloseTo(before.tableWidth, 0);
  expect(back.panelScrollWidth).toBeGreaterThan(back.panelClientWidth + 100);
  expect(back.text).toBe(before.text);
});

test("宽窗口下保序有区分度：1728 宽时空余很多，列 A（离群格撑大的列）仍不得宽于列 B", async ({ page }) => {
  // 视口 1200 时可用宽只有 1070，「把空余全给离群列」与保序实现的读数相近；1728 时空余近 300px，
  // 把它们全给列 A（F3，Alex 最初担心的形态：列 A 近 1000px、宽于列 B）与 F1（约 601 / 997）才分得开。
  await page.setViewportSize({ width: 1728, height: 900 });
  await openDoc(page);
  await openTable(page, "wide");
  expect((await readWrap(page)).hasButton).toBe(true); // 自然宽约 1700 > 可用宽 1598：仍放不下
  await wrapButton(page).click();
  const r = await readWrap(page);
  expect(Math.abs(r.tableWidth - r.capacity)).toBeLessThanOrEqual(1);
  const [colA, colB] = r.columnWidths;
  expect(colA).toBeLessThanOrEqual(colB + 1);
  expect(colA).toBeLessThan(r.capacity * 0.5); // 不是「A 吃掉全部空余」：离群格最多折几行，A 不到一半
});

test("首列也折行；关闭折行后首列恢复不折行", async ({ page }) => {
  await openDoc(page);
  await openTable(page, "first");
  const before = await readWrap(page);
  expect(before.hasButton).toBe(true);
  expect(before.firstColWhiteSpace).not.toBe("pre-wrap");
  const lineBox = before.firstBodyRowHeights[2]; // 备注列（20 字，不折行态下单行）的行高 = 单行格高度
  expect(before.firstBodyRowHeights[0]).toBeCloseTo(lineBox, 0);

  await wrapButton(page).click();
  const after = await readWrap(page);
  expect(after.firstColWhiteSpace).toBe("pre-wrap");
  expect(after.firstBodyRowHeights[0]).toBeGreaterThan(lineBox + 8); // 首列格子折成多行
  expect(Math.abs(after.tableWidth - after.capacity)).toBeLessThanOrEqual(1);

  await wrapButton(page).click();
  const back = await readWrap(page);
  expect(back.firstColWhiteSpace).not.toBe("pre-wrap");
  expect(back.firstBodyRowHeights[0]).toBeCloseTo(lineBox, 0);
});

test("放得下的列不被压窄：第 1 列「行 N」在折行态下宽度 ≥ 自然宽、格子仍单行（真机 WKWebView 缺陷：折成「行」/「N」）", async ({ page }) => {
  await openDoc(page);
  await openTable(page, "shortFirst");
  // 折行前（自然宽）：逐格记录每列最宽格的渲染宽（grid 轨道 = max-content，即该列自然宽含右内边距）与每格行数
  const lineCount = (): Promise<number[][]> =>
    page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>(".lumir-table-fs-snapshot .cm-lp-table-row")];
      return rows.map((row) =>
        [...row.querySelectorAll<HTMLElement>(".cm-lp-table-cell")].map((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          // 行数 = 不同 line-top 的个数（同 m703 的口径，避免行内元素的重叠 rect 把一行数成两行）
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        }),
      );
    });
  const natural = await readWrap(page);
  expect(natural.hasButton).toBe(true);
  const naturalFirstCol = natural.columnWidths[0];
  const naturalLines = await lineCount();
  expect(naturalLines.flat().every((n) => n === 1)).toBe(true); // 正观测：自然宽下全部格子单行

  await wrapButton(page).click();
  const wrapped = await readWrap(page);
  expect(wrapped.pressed).toBe("true");
  expect(Math.abs(wrapped.tableWidth - wrapped.capacity)).toBeLessThanOrEqual(1);
  // 第 1 列放得下，宽度不得小于自然宽（容差 0.5px）；且首列格子（「值」「行 1」…「行 6」）仍是单行
  expect(wrapped.columnWidths[0]).toBeGreaterThanOrEqual(naturalFirstCol - 0.5);
  const lines = await lineCount();
  expect(lines.map((row) => row[0])).toEqual([1, 1, 1, 1, 1, 1, 1]);
  // 同一条不变量的一般形式：任一列若折行后宽度 ≥ 自然宽，则该列全部格子仍单行
  const columnWidths = wrapped.columnWidths;
  const naturalWidths = natural.columnWidths;
  columnWidths.forEach((w, c) => {
    if (w >= naturalWidths[c] - 0.5) expect(lines.map((row) => row[c]).every((n) => n === 1)).toBe(true);
  });
});

test("一般形式：折行后宽度 ≥ 自然宽的列，其全部格子仍单行（三张宽表，Chromium + WebKit）", async ({ page }) => {
  await openDoc(page);
  let checkedTotal = 0;
  for (const which of ["wide", "first", "shortFirst"] as const) {
    await openTable(page, which);
    const natural = await readWrap(page);
    await wrapButton(page).click();
    const wrapped = await readWrap(page);
    const lines = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".lumir-table-fs-snapshot .cm-lp-table-row")].map((row) =>
        [...row.querySelectorAll<HTMLElement>(".cm-lp-table-cell")].map((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        }),
      ),
    );
    wrapped.columnWidths.forEach((w, c) => {
      if (w < natural.columnWidths[c] - 0.5) return; // 这一列被求解收窄过（离群格 / 超宽列），折行是预期
      checkedTotal++;
      expect(lines.map((row) => row[c]).every((n) => n === 1), `${which} 第 ${c + 1} 列宽 ${w} ≥ 自然宽 ${natural.columnWidths[c]}，格子却折行了`).toBe(true);
    });
    await page.keyboard.press("Escape");
    await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();
  }
  expect(checkedTotal, "正观测：确有放得下的列被检验（判据不是空转）").toBeGreaterThan(0);
});

test("折行开关不记忆：重开同一张表、再开另一张宽表都回到不折行", async ({ page }) => {
  await openDoc(page);
  await openTable(page, "wide");
  await wrapButton(page).click();
  expect((await readWrap(page)).pressed).toBe("true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();

  await openTable(page, "wide");
  const again = await readWrap(page);
  expect(again.pressed).toBe("false");
  expect(again.isWrappedClass).toBe(false);
  expect(again.tableWidth).toBeGreaterThan(again.capacity + 100);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();

  await openTable(page, "first");
  const other = await readWrap(page);
  expect(other.hasButton).toBe(true);
  expect(other.pressed).toBe("false");
  expect(other.isWrappedClass).toBe(false);
});

test("命令入口：遮罩开且钮存在时切换；放得下（无钮）与遮罩未开时不消费事件", async ({ page }) => {
  await openDoc(page);
  // 观察「事件是否被消费」：在 window 上挂一个晚于应用分发器的监听，读 defaultPrevented。
  await page.evaluate(() => {
    const w = window as unknown as { __prevented: boolean[] };
    w.__prevented = [];
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "j") w.__prevented.push(e.defaultPrevented);
    });
  });
  const prevented = (): Promise<boolean[]> => page.evaluate(() => (window as unknown as { __prevented: boolean[] }).__prevented.slice());

  // 遮罩未开
  await caretAt(page, TABLES.wide);
  await page.keyboard.press(WRAP_PRESS);
  expect(await prevented()).toEqual([false]);

  // 遮罩开着但表放得下（无钮）
  await openTable(page, "narrow");
  expect((await readWrap(page)).hasButton).toBe(false);
  await page.keyboard.press(WRAP_PRESS);
  expect(await prevented()).toEqual([false, false]);
  expect((await readWrap(page)).isWrappedClass).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();

  // 遮罩开着且钮存在：命令等价于点钮（正观测，证明上面两条「不消费」不是命令根本没绑上）
  await openTable(page, "wide");
  await page.keyboard.press(WRAP_PRESS);
  expect(await prevented()).toEqual([false, false, true]);
  const on = await readWrap(page);
  expect(on.pressed).toBe("true");
  expect(Math.abs(on.tableWidth - on.capacity)).toBeLessThanOrEqual(1);
  await page.keyboard.press(WRAP_PRESS);
  expect((await readWrap(page)).pressed).toBe("false");
});

test("点钮不关遮罩、不丢文本选区、不动文档与编辑器选区", async ({ page }) => {
  await openDoc(page);
  const docBefore = await readDocument(page);
  await openTable(page, "wide");
  const caret = await page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } };
    return el.cmTile.root.view.state.selection.main.head;
  });
  // 在快照里选中一段文本（第 3 行第 2 列）
  const selected = await page.evaluate(() => {
    const cells = document.querySelectorAll<HTMLElement>(".lumir-table-fs-snapshot .cm-lp-table-cell[aria-colindex='2']");
    const text = cells[3].firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 2);
    range.setEnd(text, 9);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    return sel.toString();
  });
  expect(selected.length).toBe(7);

  await wrapButton(page).click();
  let r = await readWrap(page);
  expect(r.open).toBe(true);
  expect(r.focusInside).toBe(true);
  expect(r.selection).toBe(selected);
  expect(r.pressed).toBe("true");

  await wrapButton(page).click();
  r = await readWrap(page);
  expect(r.open).toBe(true);
  expect(r.selection).toBe(selected);
  expect(r.pressed).toBe("false");

  await page.keyboard.press("Escape");
  expect(await readDocument(page)).toBe(docBefore);
  const caretAfter = await page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } };
    return el.cmTile.root.view.state.selection.main.head;
  });
  expect(caretAfter).toBe(caret);
});

test("窗口宽度变化时重新求解：缩窄时表宽始终 = 可用宽；放宽到放得下时钮消失、回到自然宽", async ({ page }) => {
  await openDoc(page);
  await openTable(page, "wide");
  await wrapButton(page).click();
  const first = await readWrap(page);
  expect(Math.abs(first.tableWidth - first.capacity)).toBeLessThanOrEqual(1);

  for (const width of [1000, 800]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(async () => {
        const r = await readWrap(page);
        return Math.abs(r.tableWidth - r.capacity) <= 1 && Math.abs(r.capacity - (width - 130)) <= 1;
      })
      .toBe(true);
    const r = await readWrap(page);
    expect(r.pressed).toBe("true");
    expect(r.panelScrollWidth).toBeLessThanOrEqual(r.panelClientWidth);
  }

  // 放宽到自然宽放得下（自然宽约 1700）：钮消失、折行态撤销、回到自然宽度
  await page.setViewportSize({ width: 2200, height: 800 });
  await expect.poll(async () => (await readWrap(page)).hasButton).toBe(false);
  const wide = await readWrap(page);
  expect(wide.isWrappedClass).toBe(false);
  expect(wide.tableWidth).toBeLessThan(wide.capacity);
  expect(wide.tableWidth).toBeGreaterThan(1500); // 正观测：回到自然宽，不是被压成别的东西

  // 再缩回来：钮重新出现，仍为不折行（折行态没有被「记住」）
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect.poll(async () => (await readWrap(page)).hasButton).toBe(true);
  expect((await readWrap(page)).pressed).toBe("false");
});

test("测量只在点击时发生：打开 / 关闭 / 重开零 measureText，点击后才有，取消折行不再测", async ({ page }) => {
  await openDoc(page, { counting: true });
  const base = await measureCalls(page);

  await openTable(page, "wide");
  await page.waitForTimeout(150);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();
  await openTable(page, "wide");
  await page.waitForTimeout(150);
  expect(await measureCalls(page)).toBe(base); // 打开 / 关闭 / 重开期间零新增

  await wrapButton(page).click();
  const afterClick = await measureCalls(page);
  expect(afterClick).toBeGreaterThan(base); // 正观测：点击确实触发了测量（计数器没坏）

  await wrapButton(page).click(); // 回到不折行：不需要测量
  expect(await measureCalls(page)).toBe(afterClick);
});

test("编辑器内的表格不受折行影响：渲染盒、列轨道、滚动状态逐值不变；文档逐字节不变", async ({ page }) => {
  await openDoc(page);
  const probe = () =>
    page.evaluate(() => {
      const grid = document.querySelectorAll<HTMLElement>(".cm-content .cm-lp-table")[1];
      const scroll = grid.closest<HTMLElement>(".cm-lp-table-scroll")!;
      const r = grid.getBoundingClientRect();
      return {
        left: r.left, top: r.top, width: r.width, height: r.height,
        tracks: getComputedStyle(grid).gridTemplateColumns,
        scrollWidth: scroll.scrollWidth, clientWidth: scroll.clientWidth, scrollLeft: scroll.scrollLeft,
        wrapped: grid.classList.contains("is-wrapped"),
        style: grid.getAttribute("style"),
      };
    });
  const docBefore = await readDocument(page);
  const before = await probe();
  expect(before.scrollWidth).toBeGreaterThan(before.clientWidth); // 正观测：编辑器里这张宽表确实横滚
  await openTable(page, "wide");
  await wrapButton(page).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();
  const after = await probe();
  expect(after).toEqual(before);
  expect(await readDocument(page)).toBe(docBefore);
});

test("三主题下钮的样式：light/dark 打开态取 --accent，eink 不折行态 --preview-bg 底、打开态 --sel 底，无阴影", async ({ page }) => {
  for (const theme of ["light", "dark", "eink"] as const) {
    await openDoc(page, { theme });
    await openTable(page, "wide");
    const read = () =>
      page.evaluate(() => {
        const btn = document.querySelector<HTMLElement>(".lumir-table-fs-wrap-trigger")!;
        const panel = document.querySelector<HTMLElement>(".lumir-table-fs-panel")!;
        const resolve = (v: string, prop: "color" | "backgroundColor") => {
          const probe = document.createElement("i");
          probe.style[prop] = `var(${v})`;
          document.body.append(probe);
          const value = getComputedStyle(probe)[prop];
          probe.remove();
          return value;
        };
        const cs = getComputedStyle(btn);
        return {
          color: cs.color, background: cs.backgroundColor, border: cs.borderTopColor, shadow: cs.boxShadow,
          previewBg: getComputedStyle(panel).backgroundColor,
          accent: resolve("--accent", "color"), sel: resolve("--sel", "backgroundColor"), selText: resolve("--sel-text", "color"),
          text: resolve("--text", "color"), borderTok: resolve("--border", "color"),
        };
      });
    const off = await read();
    expect(off.shadow).toBe("none");
    expect(off.background).toBe(off.previewBg);
    if (theme === "eink") expect(off.color).toBe(off.text);
    await wrapButton(page).click();
    await page.mouse.move(5, 5); // 把指针移开，读到的是打开态而不是 hover 态
    const on = await read();
    expect(on.shadow).toBe("none");
    if (theme === "eink") {
      expect(on.background).toBe(on.sel);
      expect(on.color).toBe(on.selText);
      expect(on.border).toBe(on.borderTok);
    } else {
      expect(on.color).toBe(on.accent);
      expect(on.border).toBe(on.accent);
    }
    // 区分度：打开态与不折行态在各主题的「承载变化的那一项」上确实不同（eink 是底色，light / dark 是前景色）
    if (theme === "eink") expect(on.background).not.toBe(off.background);
    else expect(on.color).not.toBe(off.color);
    await page.keyboard.press("Escape");
  }
});
