import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:keymap-commands/shift-extend 扩选
// Guards: openspec:keymap-commands/列表行缩进键与有序编号重排（TAB / SHIFT+TAB）
// Guards: openspec:harness/composer 竖直移动的同列位口径

// change fix-logical-line-selection-nov30 的真引擎判据：⌃⇧N / ⌃⇧P 的步长单位是**源文档逻辑行**，
// 软折行屏行不是停靠点；普通 ⌃N / ⌃P 与 composer 的 ⇧⌃N / ⇧⌃P 不动。
//
// 本文件与 tests/unit/logical-line.test.ts 的分工：单测钉纯步长（每键 head、反向、边界回落）；
// 这里钉单测测不到的部分——真软折行前提、drawSelection 的 band 是否整行覆盖、TAB 真实键路
// 端到端、表格 / 块级 widget 的硬化复用、以及 composer 反向护栏。
//
// 每条折行用例都先断言「这一行确实折成多屏」（行首序列长度 > 1）：否则测试在未折行的窗口里
// 恒真，逻辑行与视觉行的差异根本不存在（REVIEW.md「假绿」条的防线：先造一个必须让它 FAIL 的
// 输入）。

const LONG = "LONGLOGICAL ".repeat(28).trim();
const WRAP_DOC = `para-before\n${LONG}\nafter-line`;
const LAST_LONG = "LASTWRAP ".repeat(34).trim();
const LAST_WRAP_DOC = `lead-line\n${LAST_LONG}`;
const CONT_DOC = "- Z\n- A first line\n  continuation line with hidden indent\n- B\n- C";

const LIST_ITEM = `- A ${"listwrap ".repeat(26).trim()} QALINE`;
const LIST_DOC = `- Z\n${LIST_ITEM}\n- B\n- C`;

const TABLE_DOC = `表前段落。\n\n| A | B |\n| --- | --- |\n| cell1 | cell2 |\n| cell3 | cell4 |\n\n表后段落。\n`;

const MATH_DOC = `公式前文字。\n\n$$\ny = a + b\n$$\n\n末尾段落。\n`;

const EDITOR_VIEW = ".cm-content";

async function openDoc(page: Page, files: Record<string, string>, name: string): Promise<void> {
  await stubTauri(page, {
    entries: Object.keys(files).map((path) => ({ path, kind: "file", size: files[path].length, mtime_ms: 0 })),
    files,
    links: {},
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
  await expectCurrentDoc(page, name);
  await expect(page.locator(".cm-content")).toBeVisible();
}

async function docLines(page: Page, selector = EDITOR_VIEW): Promise<{ from: number; to: number; text: string }[]> {
  return page.evaluate((selector) => {
    const view = (document.querySelector(selector) as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const lines: { from: number; to: number; text: string }[] = [];
    for (let n = 1; n <= view.state.doc.lines; n += 1) {
      const line = view.state.doc.line(n);
      lines.push({ from: line.from, to: line.to, text: line.text });
    }
    return lines;
  }, selector);
}

async function selection(page: Page, selector = EDITOR_VIEW): Promise<{ anchor: number; head: number; empty: boolean }> {
  return page.evaluate((selector) => {
    const view = (document.querySelector(selector) as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return { anchor: main.anchor, head: main.head, empty: main.empty };
  }, selector);
}

async function setCaret(page: Page, pos: number, selector = EDITOR_VIEW): Promise<void> {
  await page.evaluate(({ selector, pos }) => {
    const view = (document.querySelector(selector) as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: pos } });
    view.focus();
  }, { selector, pos });
}

/** 逻辑行 `[from, to]` 内每一屏行的行首序列（含首行 from；长度 = 屏行数）。
 *  用 CM 自己的 `moveToLineBoundary(..., includeWrap)` 取折行点，不假设字体宽度。 */
async function rowStarts(page: Page, from: number, to: number, selector = EDITOR_VIEW): Promise<number[]> {
  return page.evaluate(({ selector, from, to }) => {
    const view = (document.querySelector(selector) as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const EditorSelection = view.state.selection.constructor as { cursor(pos: number): unknown };
    const starts = [from];
    let pos = from;
    for (;;) {
      const next = view.moveToLineBoundary(EditorSelection.cursor(pos), true, true).head as number;
      if (next <= pos || next >= to) break;
      starts.push(next);
      pos = next;
    }
    return starts;
  }, { selector, from, to });
}

interface Band {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

async function selectionBands(page: Page): Promise<Band[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll(".cm-selectionLayer .cm-selectionBackground")].map((el) => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }),
  );
}

/** 行编辑区的左右缘：与 CM `rectanglesForRange` 的 leftSide / rightSide 同一算式
 *（contentDOM 内容盒 + 首行 `.cm-line` 的左右 padding）。 */
async function lineEdges(page: Page): Promise<{ left: number; right: number }> {
  return page.evaluate(() => {
    const content = document.querySelector(".cm-content")!;
    const line = content.querySelector(".cm-line") as HTMLElement | null;
    const style = line ? window.getComputedStyle(line) : null;
    const rect = content.getBoundingClientRect();
    return {
      left: rect.left + (style ? parseInt(style.paddingLeft) + Math.min(0, parseInt(style.textIndent)) : 0),
      right: rect.right - (style ? parseInt(style.paddingRight) : 0),
    };
  });
}

async function rowVertical(page: Page, pos: number, selector = EDITOR_VIEW): Promise<{ top: number; bottom: number; left: number }> {
  return page.evaluate(({ selector, pos }) => {
    const view = (document.querySelector(selector) as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const coords = view.coordsAtPos(pos, 1);
    return { top: coords.top, bottom: coords.bottom, left: coords.left };
  }, { selector, pos });
}

/** band 是否逐屏行覆盖整个逻辑行：每个屏行都要有一块覆盖到右缘的底色。
 *  首屏行的底色从选区起点（anchor 的 x）起，后续屏行由 CM 画成从左缘起的整行块——
 *  两者的左缘因此分别按起点 x / 内容左缘判。右缘默认到内容右缘（选区继续到下一行 = 开放端）；
 *  `endsAt` 给出「选区正好结束在某逻辑行行尾」（末行折行）时，最后一条屏行的底色只到该行
 *  最后一个字符的右缘——末行没有下一行的开放端可借。 */
async function expectFullLineBand(page: Page, rowStartList: number[], endsAt?: number): Promise<void> {
  const edges = await lineEdges(page);
  const endRight = endsAt === undefined ? null : await page.evaluate((pos) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const coords = view.coordsAtPos(pos, -1);
    return coords ? coords.right : null;
  }, endsAt);
  for (const [index, row] of rowStartList.entries()) {
    const bandRect = await rowVertical(page, row);
    const expectedLeft = index === 0 ? bandRect.left : edges.left;
    const expectedRight = index === rowStartList.length - 1 && endRight !== null ? endRight : edges.right;
    await expect.poll(async () => {
      const bands = await selectionBands(page);
      return bands.some(
        (b) =>
          b.top <= bandRect.top + 1 &&
          b.bottom >= bandRect.bottom - 1 &&
          b.left <= expectedLeft + 2 &&
          b.right >= expectedRight - 2,
      );
    }, { message: `屏行 ${row} 应有从 ${expectedLeft} 到 ${expectedRight} 的整行底色` }).toBe(true);
  }
}

interface LandingInfo {
  head: number;
  assoc: number;
  degenerate: boolean;
}

/** 选区 head 的落点读数：位置、state.assoc、以及 assoc 侧（退化时用 1）的坐标是否退化。 */
async function landingInfo(page: Page): Promise<LandingInfo> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    const coords = view.coordsAtPos(main.head, main.assoc || 1);
    return {
      head: main.head,
      assoc: main.assoc,
      degenerate: coords === null || (coords.top === 0 && coords.left === 0 && coords.right === 0 && coords.bottom === 0),
    };
  });
}

async function insertedText(page: Page): Promise<string> {
  return readDocument(page);
}

test("折行逻辑行：每键一跳整行、band 覆盖全部屏行、选区外无底色", async ({ page }) => {
  await openDoc(page, { "wrap.md": WRAP_DOC }, "wrap.md");
  const lines = await docLines(page);
  expect(lines.length, "fixture 行数固定").toBe(3);
  const second = lines[1];
  const third = lines[2];

  // 折行前提守卫：这一行必须在当前窗口里折成多屏（否则本用例没有区分度）。
  const rows = await rowStarts(page, second.from, second.to);
  expect(rows.length, `逻辑行 2 必须软折行（当前 ${rows.length} 屏）`).toBeGreaterThan(1);

  await setCaret(page, second.from);
  await page.keyboard.press("Control+Shift+n");
  // 每键逻辑行状态：一次按键跨过整条折行逻辑行，head 落在下一逻辑行行首。
  expect(await selection(page)).toEqual({ anchor: second.from, head: third.from, empty: false });
  expect(await insertedText(page), "扩选不改文档").toBe(WRAP_DOC);
  await expectFullLineBand(page, rows);
  // 选区外（head 所在行）不得出现底色：CM 的端点块允许覆盖到行首的 content padding，
  // 但不允许越过行首盖住任何文本。
  const thirdRow = await rowVertical(page, third.from);
  const bands = await selectionBands(page);
  expect(
    bands.filter((b) => b.top < thirdRow.bottom - 1 && b.bottom > thirdRow.top + 1 && b.right > thirdRow.left + 2),
    "head 行文本不在选区内，不应有底色块",
  ).toEqual([]);

  // 末行：再按一次落入末行行尾（边界回落），再按原地不动。
  await page.keyboard.press("Control+Shift+n");
  expect(await selection(page)).toEqual({ anchor: second.from, head: third.to, empty: false });
  await page.keyboard.press("Control+Shift+n");
  expect(await selection(page)).toEqual({ anchor: second.from, head: third.to, empty: false });

  // 反向逐行收缩：末行行尾 → 末行行首 → 本行行首 → 首行行首，不回到行中起点。
  await page.keyboard.press("Control+Shift+p");
  expect((await selection(page)).head).toBe(third.from);
  await page.keyboard.press("Control+Shift+p");
  expect((await selection(page)).head).toBe(second.from);
  await page.keyboard.press("Control+Shift+p");
  expect((await selection(page)).head).toBe(lines[0].from);
  await page.keyboard.press("Control+Shift+p");
  expect((await selection(page)).head).toBe(lines[0].from);
});

test("行中起点：第一次补到本行行尾之后，band 不越过 anchor 补齐整行", async ({ page }) => {
  await openDoc(page, { "wrap.md": WRAP_DOC }, "wrap.md");
  const lines = await docLines(page);
  const second = lines[1];
  const third = lines[2];
  const rows = await rowStarts(page, second.from, second.to);
  expect(rows.length, "逻辑行 2 必须软折行").toBeGreaterThan(1);

  // 反向护栏：普通 ⌃N 仍逐视觉行（一次一屏行），不许被本 change 改判成逻辑行。
  await setCaret(page, second.from);
  await page.keyboard.press("Control+n");
  expect((await selection(page)).head, "普通 ⌃N 仍逐视觉行").toBe(rows[1]);
  await page.keyboard.press("Control+p");
  // 从屏行行首向上落到上一屏行（第 1 行内，goal column 按行尾钳制）；关键是它没有按逻辑行
  // 回退到「本行行首」那条新口径。
  expect((await selection(page)).head, "普通 ⌃P 逐视觉行落到上一逻辑行的屏行内").toBeLessThanOrEqual(lines[0].to);

  const start = second.from + 5;
  await setCaret(page, start);
  await page.keyboard.press("Control+Shift+n");
  expect(await selection(page), "head 落到下一逻辑行行首（本行行尾之后）").toEqual({
    anchor: start,
    head: third.from,
    empty: false,
  });

  // band 从 anchor 的 x 起、不越过 anchor 向前补到行首（anchor 行按普通字符区间）。
  const anchorCoords = await rowVertical(page, start);
  const edges = await lineEdges(page);
  await expect.poll(async () => {
    const bands = await selectionBands(page);
    return bands.some((b) => b.left >= anchorCoords.left - 2 && b.left > edges.left + 10);
  }, { message: "首屏行的底色应从 anchor 处开始，而不是行首" }).toBe(true);
  await expectFullLineBand(page, rows.slice(1));
});

test("TAB 端到端：两次 ⌃⇧N 恰好缩进 A、B（长行只计一行），一次撤销还原；反向 ⇧⌃P + SHIFT+TAB 复原", async ({ page }) => {
  await openDoc(page, { "list.md": LIST_DOC }, "list.md");
  const lines = await docLines(page);
  expect(lines.length, "fixture 行数固定").toBe(4);
  const a = lines[1];
  const b = lines[2];
  const c = lines[3];

  // 折行前提守卫：A 是软折行的列表项，但逻辑行仍只有一条。
  const rows = await rowStarts(page, a.from, a.to);
  expect(rows.length, `列表项 A 必须软折行（当前 ${rows.length} 屏）`).toBeGreaterThan(1);

  await setCaret(page, a.from);
  await page.keyboard.press("Control+Shift+n");
  expect((await selection(page)).head, "第一次按键：A 整行纳入，head 到 B 行首").toBe(b.from);
  await page.keyboard.press("Control+Shift+n");
  expect((await selection(page)).head, "第二次按键：B 整行纳入，head 到 C 行首").toBe(c.from);

  await page.keyboard.press("Tab");
  const indented = `- Z\n  ${LIST_ITEM}\n  - B\n- C`;
  await expect.poll(() => insertedText(page), { message: "TAB 恰好缩进 A、B，C 逐字节不变" }).toBe(indented);

  await page.keyboard.press("Meta+z");
  await expect.poll(() => insertedText(page), { message: "一次撤销还原整次多行缩进" }).toBe(LIST_DOC);

  // 反向：先正向缩进一次，再从 C 行首向上一行一行选回 A、B，SHIFT+TAB 凸排复原。
  await setCaret(page, a.from);
  await page.keyboard.press("Control+Shift+n");
  await page.keyboard.press("Control+Shift+n");
  await page.keyboard.press("Tab");
  await expect.poll(() => insertedText(page)).toBe(indented);

  const indentedLines = await docLines(page);
  const aIndented = indentedLines[1];
  const bIndented = indentedLines[2];
  const cIndented = indentedLines[3];
  await setCaret(page, cIndented.from);
  await page.keyboard.press("Control+Shift+p");
  expect((await selection(page)).head, "反向第一次：C 行首 → B 行首").toBe(bIndented.from);
  await page.keyboard.press("Control+Shift+p");
  expect((await selection(page)).head, "反向第二次：B 行首 → A 行首").toBe(aIndented.from);
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => insertedText(page), { message: "SHIFT+TAB 恰好凸排 A、B，文档复原" }).toBe(LIST_DOC);
});

test("表格行沿用 ⌃N 的表格路由与 cell 吸附（扩选只多保留 anchor）", async ({ page }) => {
  await openDoc(page, { "table.md": TABLE_DOC }, "table.md");
  const lines = await docLines(page);
  const row = lines[4].text.indexOf("cell1");
  const start = lines[4].from + row + 2;

  await setCaret(page, start);
  await page.keyboard.press("Control+n");
  const moveHead = (await selection(page)).head;
  expect(moveHead).toBeGreaterThan(start);

  await setCaret(page, start);
  await page.keyboard.press("Control+Shift+n");
  const extended = await selection(page);
  expect(extended, "扩选与 ⌃N 同一表格行落点").toEqual({ anchor: start, head: moveHead, empty: false });
  expect(await insertedText(page)).toBe(TABLE_DOC);
  // 形状（change propose-table-selection-shape-dec09 tasks 7.3；keymap-commands「扩选跨表格行」）：两端分属上下两行的 cell，
  // 形状是一列两行的 cell 矩形——两格整格着色、同一列，表格行上没有线性选中带。
  const shape = await page.evaluate(() => {
    const cells = [...document.querySelectorAll(".cm-lp-table-cell-selected")].map((c) => c.getAttribute("aria-colindex"));
    const rows = [...document.querySelectorAll(".cm-lp-table-row")].map((r) => r.getBoundingClientRect());
    const bandsOnRows = [...document.querySelectorAll(".cm-selectionLayer .cm-selectionBackground")].filter((b) => {
      const r = b.getBoundingClientRect();
      return rows.some((row) => Math.min(r.bottom, row.bottom) - Math.max(r.top, row.top) > 1 && Math.min(r.right, row.right) - Math.max(r.left, row.left) > 1);
    }).length;
    return { cells, bandsOnRows };
  });
  expect(shape.cells.length, "一列两行：两格整格着色").toBe(2);
  expect(new Set(shape.cells).size, "两格同一列").toBe(1);
  expect(shape.bandsOnRows, "表格行上没有线性选中带").toBe(0);

  // 从表前空行一步进入表格：逻辑行落点是表头行首（表格行）⇒ 整步交给 ⌃N 的路由与 cell 吸附。
  const entry = lines[1].from;
  await setCaret(page, entry);
  await page.keyboard.press("Control+n");
  const entryHead = (await selection(page)).head;
  expect(entryHead).toBeGreaterThan(entry);
  await setCaret(page, entry);
  await page.keyboard.press("Control+Shift+n");
  expect((await selection(page)).head, "进入表格的那一步与 ⌃N 同一落点（cell 吸附）").toBe(entryHead);
  expect(await insertedText(page)).toBe(TABLE_DOC);
});

test("块级 widget：紧邻正文行一步落进块内最近源码行，不跨过整块", async ({ page }) => {
  await openDoc(page, { "math.md": MATH_DOC }, "math.md");
  const lines = await docLines(page);
  const before = lines[1].from; // $$ 前的空行
  const after = lines[5].from; // $$ 后的空行
  const blockFrom = lines[2].from;
  const blockTo = lines[4].to;

  await expect(page.locator(".cm-lp-math-block")).toHaveCount(1);
  await setCaret(page, before);
  await page.keyboard.press("Control+Shift+n");
  expect((await selection(page)).head, "向下进块：落在块内（块起始 +1），不跨过整块").toBe(blockFrom + 1);
  await expect(page.locator(".cm-lp-math-block"), "落点进块即显露源码").toHaveCount(0);
  expect(await insertedText(page)).toBe(MATH_DOC);

  await setCaret(page, after);
  await page.keyboard.press("Control+Shift+p");
  expect((await selection(page)).head, "向上进块：落在块内（块结束 -1）").toBe(blockTo - 1);
  expect(await insertedText(page)).toBe(MATH_DOC);
});

test("末行自身软折行：一次 ⌃⇧N 到行尾，全部屏行都有 band", async ({ page }) => {
  await openDoc(page, { "last.md": LAST_WRAP_DOC }, "last.md");
  const lines = await docLines(page);
  expect(lines.length, "fixture 行数固定").toBe(2);
  const last = lines[1];
  const rows = await rowStarts(page, last.from, last.to);
  expect(rows.length, `末行必须软折行（当前 ${rows.length} 屏）`).toBeGreaterThan(1);

  await setCaret(page, last.from);
  await page.keyboard.press("Control+Shift+n");
  expect(await selection(page), "末行一次纳入整行，head 到末行行尾").toEqual({
    anchor: last.from,
    head: last.to,
    empty: false,
  });
  expect(await insertedText(page), "扩选不改文档").toBe(LAST_WRAP_DOC);
  await expectFullLineBand(page, rows, last.to);
  await page.keyboard.press("Control+Shift+n");
  expect((await selection(page)).head, "末行行尾再按原地不动").toBe(last.to);
});

test("隐藏 marker / 续行缩进：落点留在行首，assoc 取可见侧且坐标非退化", async ({ page }) => {
  await openDoc(page, { "cont.md": CONT_DOC }, "cont.md");
  const lines = await docLines(page);
  const a = lines[1];
  const cont = lines[2];
  const b = lines[3];
  expect(cont.text.startsWith("  "), "续行行首是会被渲染吞掉的源码缩进").toBe(true);
  expect(b.text.startsWith("- "), "B 行行首是隐藏/replace 的列表 marker").toBe(true);

  // 向下：A 行首 → 续行行首（行首缩进被 replace 吞掉）。
  await setCaret(page, a.from);
  await page.keyboard.press("Control+Shift+n");
  let info = await landingInfo(page);
  expect(info.head, "落点仍是续行行首，不被推进行内").toBe(cont.from);
  expect(info.assoc, "向下扩选停在上一屏侧（可见侧）").toBe(-1);
  expect(info.degenerate, "assoc 侧坐标非退化").toBe(false);

  // 再向下：B 行首（列表 marker 被 replace 成可见 widget）。
  await page.keyboard.press("Control+Shift+n");
  info = await landingInfo(page);
  expect(info.head, "落点仍是 B 行行首").toBe(b.from);
  expect(info.degenerate, "marker 行行首坐标非退化").toBe(false);

  // 向上：B 行首 → 续行行首（反向取下一屏侧）。
  await setCaret(page, b.from);
  await page.keyboard.press("Control+Shift+p");
  info = await landingInfo(page);
  expect(info.head, "向上落点仍是续行行首").toBe(cont.from);
  expect(info.assoc, "向上扩选停在下一屏侧（可见侧）").toBe(1);
  expect(info.degenerate, "assoc 侧坐标非退化").toBe(false);
});

/** 打开 harness 面板并给 composer 填入一条无硬换行的长文本（等价 m831 的 draft 注入，少一层 stub）。 */
async function openComposerWith(page: Page, text: string): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "ime.md", kind: "file", size: 4, mtime_ms: 0 }],
    files: { "ime.md": "# CDP\n" },
    links: {},
  });
  await page.goto("/");
  await page.locator('.ft-row[title="ime.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await page.locator(".lumir-hp-composer .cm-line").first().click();
  await page.evaluate((value) => {
    const view = (document.querySelector(".lumir-hp-composer .cm-content") as any).cmTile.root.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value }, selection: { anchor: 0 } });
    view.focus();
  }, text);
  await expect.poll(async () => (await selection(page, ".lumir-hp-composer .cm-content")).head).toBe(0);
}

test("composer 护栏：⇧⌃N 仍逐渲染行（软折行逐屏行），不套用编辑器的逻辑行步长", async ({ page }) => {
  const long = "abcdefghij".repeat(20);
  await openComposerWith(page, long);
  const rows = await rowStarts(page, 0, long.length, ".lumir-hp-composer .cm-content");
  expect(rows.length, "composer 文本必须软折成多屏").toBeGreaterThan(1);

  await page.keyboard.press("Control+Shift+n");
  const state = await selection(page, ".lumir-hp-composer .cm-content");
  expect(state, "composer 一步只跨一个屏行（若套用逻辑行口径则停在 0）").toEqual({
    anchor: 0,
    head: rows[1],
    empty: false,
  });
  expect(await selection(page, ".lumir-hp-composer .cm-content")).not.toEqual({ anchor: 0, head: 0, empty: false });
});
