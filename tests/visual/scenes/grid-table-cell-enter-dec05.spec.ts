// grid 表格 cell 内 Enter / Shift-Enter 的 Chromium 真编辑器场景
//（change fix-grid-table-cell-enter-dec05；合同「Enter 换行与自动缩进」MODIFIED requirement）。
//
// 分工：纯函数与生产命令体的精确落点 / 原位 / 选区 / 只读 / auto_indent 由
// tests/unit/grid-table-cell-enter.test.ts 判；本场景补真 EditorView + 真键盘 + 真 DOM：
// 文档逐字节不变、caret 精确、grid 仍渲染、modeline 不变、Shift-Enter 键位真的到同一命令、
// auto_indent=false 同行为、非空选区只消费、降级表仍插原生源码换行。
//
// 不写像素基线、不更新基线；所有 fixture 为合成文本。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/Enter 换行与自动缩进

const PATH = "grid-table-cell-enter-dec05.md";

async function openDoc(page: Page, text: string, config: { auto_indent?: boolean } = {}): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: PATH, kind: "file", size: text.length, mtime_ms: 0 }],
    files: { [PATH]: text },
    config,
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${PATH}"]`).click();
  await expect(page.locator(".modeline-path")).toHaveText(PATH);
}

async function setSelection(page: Page, anchor: number, head = anchor): Promise<void> {
  await page.locator(".cm-content").evaluate((el, selection) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection });
  }, { anchor, head });
}

async function caret(page: Page): Promise<number> {
  return page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    return view.state.selection.main.head as number;
  });
}

async function selection(page: Page): Promise<{ anchor: number; head: number }> {
  return page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return { anchor: main.anchor as number, head: main.head as number };
  });
}

const at = (doc: string, needle: string, offset = 0): number => {
  const index = doc.indexOf(needle);
  if (index < 0) throw new Error(`fixture 里找不到 ${JSON.stringify(needle)}`);
  return index + offset;
};

const TABLE = "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n";

test("Enter：表头 → 第一数据行 → 第二数据行 → 末行原位；文档 / grid / modeline 不变", async ({ page }) => {
  await openDoc(page, TABLE);
  await expect.poll(() => page.locator(".cm-lp-table").count()).toBe(1);
  await expect.poll(() => page.locator(".cm-lp-table-cell").count()).toBe(6);
  await setSelection(page, at(TABLE, "h2"));

  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(TABLE);
  await expect.poll(() => caret(page)).toBe(at(TABLE, "c2"));
  await expect.poll(() => page.locator(".cm-lp-table").count()).toBe(1);
  await expect(page.locator(".modeline-path")).toHaveText(PATH);

  await page.keyboard.press("Enter");
  await expect.poll(() => caret(page)).toBe(at(TABLE, "d2"));
  expect(await readDocument(page)).toBe(TABLE);

  await page.keyboard.press("Enter");
  await expect.poll(() => caret(page)).toBe(at(TABLE, "d2"));
  expect(await readDocument(page)).toBe(TABLE);
  await expect.poll(() => page.locator(".cm-lp-table-cell").count()).toBe(6);
});

test("Shift-Enter：同一 grid 导航；grid 外仍是裸换行", async ({ page }) => {
  await openDoc(page, TABLE);
  await setSelection(page, at(TABLE, "h1"));
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => readDocument(page)).toBe(TABLE);
  await expect.poll(() => caret(page)).toBe(at(TABLE, "c1"));

  // 对照：grid 外的 Shift-Enter 不得被本 change 接管（仍是裸换行）。
  const plain = "alpha beta\n";
  await openDoc(page, plain);
  await setSelection(page, at(plain, "beta"));
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => readDocument(page)).toBe("alpha \nbeta\n");
});

test("auto_indent=false：grid 导航不随缩进开关回退", async ({ page }) => {
  await openDoc(page, TABLE, { auto_indent: false });
  await setSelection(page, at(TABLE, "h2"));
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(TABLE);
  await expect.poll(() => caret(page)).toBe(at(TABLE, "c2"));
  await expect.poll(() => page.locator(".cm-lp-table-cell").count()).toBe(6);
});

test("非空选区与 grid 相交：Enter 只消费，文档 / 选区不变且无撤销步", async ({ page }) => {
  await openDoc(page, TABLE);
  const anchor = at(TABLE, "c1");
  const head = at(TABLE, "c2");
  await setSelection(page, anchor, head);
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(TABLE);
  await expect.poll(() => selection(page)).toEqual({ anchor, head });
  await expect.poll(() => page.locator(".cm-lp-table-cell").count()).toBe(6);

  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(80);
  expect(await readDocument(page)).toBe(TABLE);
  expect(await selection(page)).toEqual({ anchor, head });
});

test("内部 pipe / 相邻空隙原位；正文位置与空 cell 仍导航", async ({ page }) => {
  await openDoc(page, TABLE);
  const line = at(TABLE, "| h1 | h2 |");
  for (const pos of [line + 4, line + 5, line + 6, line + 9, line + 10]) {
    await setSelection(page, pos);
    await page.keyboard.press("Enter");
    await expect.poll(() => readDocument(page), { message: `pos ${pos}` }).toBe(TABLE);
    await expect.poll(() => caret(page), { message: `pos ${pos}` }).toBe(pos);
  }
  await setSelection(page, at(TABLE, "h2"));
  await page.keyboard.press("Enter");
  await expect.poll(() => caret(page)).toBe(at(TABLE, "c2"));

  const empty = "| h1 | h2 |\n| --- | --- |\n|  | c2 |\n| d1 | d2 |\n";
  await openDoc(page, empty);
  const emptyLine = at(empty, "|  | c2 |");
  await setSelection(page, emptyLine + 1);
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(empty);
  await expect.poll(() => caret(page)).toBe(at(empty, "d1"));
});

test("引用内表：grid 导航成立；降级 / 非矩形表仍插原生源码换行", async ({ page }) => {
  const quoted = "> | h1 | h2 |\n> | --- | --- |\n> | c1 | c2 |\n> | d1 | d2 |\n";
  await openDoc(page, quoted);
  await setSelection(page, at(quoted, "h2"));
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(quoted);
  await expect.poll(() => caret(page)).toBe(at(quoted, "c2"));
  await expect.poll(() => page.locator(".cm-lp-table-cell").count()).toBe(6);

  const degraded = "| H |\n| --- |\n| A | B |\n";
  await openDoc(page, degraded);
  await expect.poll(() => page.locator(".cm-lp-table-cell").count()).toBe(0);
  await setSelection(page, at(degraded, "A"));
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe("| H |\n| --- |\n| \nA | B |\n");
  await expect.poll(() => page.locator(".cm-lp-table-cell").count()).toBe(0);
});
