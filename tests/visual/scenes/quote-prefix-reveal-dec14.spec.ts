import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/引用前缀 `>` 与 callout 内容行的显露口径

// change unify-quote-prefix-reveal-dec14（Alex 2026-12-14 裁决 B + 2a）的渲染层不变量：
// 容器前缀 `>` 在任何选区下都不出现在渲染文本里；水平移动跨过它是一个原子步；内容起点 Backspace 删一层标记
// （上游 deleteMarkupBackward）。纯函数层的同一条不变量在 tests/unit/quote-prefix-reveal-dec14.test.ts。

const LINES = [
  "> 普通引用 **粗**",
  "> 续行",
  "",
  "> > 嵌套 *斜*",
  "",
  "> - 引用里的列表",
  ">   续段",
  "",
  "> [!note] 标题",
  "> callout 正文 *斜*",
  "",
  "- > 列表里的引用",
  "",
  "尾段。",
];
const DOC = LINES.join("\n") + "\n";
const lineFrom = (n: number) => LINES.slice(0, n - 1).reduce((s, l) => s + l.length + 1, 0);
const QUOTE_LINES = LINES.map((l, i) => (l.includes(">") ? i + 1 : 0)).filter((n) => n > 0);

async function open(page: Page) {
  await stubTauri(page, { entries: [{ path: "q.md", kind: "file", size: DOC.length, mtime_ms: 0 }], files: { "q.md": DOC } });
  await page.goto("/");
  await page.locator('.ft-row[title="q.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("尾段");
}

async function setCaret(page: Page, pos: number) {
  await page.locator(".cm-content").evaluate((el, p) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: p } });
    view.focus();
  }, pos);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function head(page: Page): Promise<number> {
  return page.locator(".cm-content").evaluate((el) => (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view.state.selection.main.head);
}

/** 渲染文本里出现 `>` 的引用行（只读可见文本节点，widget 不算）。 */
async function leakedLines(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")]
      .map((el) => el.textContent ?? "")
      .filter((t) => t.includes(">")),
  );
}

test("任一光标位置下，引用 / 嵌套引用 / 引用里的列表 / callout / 列表里的引用都不显露 `>`", async ({ page }) => {
  await open(page);
  expect(await leakedLines(page), "光标在别处").toEqual([]);
  let probes = 0;
  for (const n of QUOTE_LINES) {
    const from = lineFrom(n);
    for (let p = from; p <= from + LINES[n - 1].length; p++) {
      await setCaret(page, p);
      const leaked = await leakedLines(page);
      expect(leaked, `光标在第 ${n} 行 @${p - from}`).toEqual([]);
      probes++;
    }
  }
  // 选区跨过全部引用行
  await page.locator(".cm-content").evaluate((el, to) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: 0, head: to } });
  }, DOC.length - 1);
  expect(await leakedLines(page), "全选").toEqual([]);
  expect(probes).toBeGreaterThan(80);
  expect(await readDocument(page)).toBe(DOC);
});

test("⌃F / ⌃B 跨过隐藏的容器前缀是一步（行首 ↔ 内容起点）", async ({ page }) => {
  await open(page);
  const cases: [number, string][] = [[1, "普通引用"], [4, "嵌套"], [10, "callout"], [12, "列表里的引用"]];
  for (const [n, word] of cases) {
    const start = lineFrom(n);
    const content = start + LINES[n - 1].indexOf(word);
    await setCaret(page, start);
    await page.keyboard.press("Control+f");
    expect(await head(page), `第 ${n} 行 ⌃F 一步到内容起点`).toBe(content);
    await page.keyboard.press("Control+b");
    expect(await head(page), `第 ${n} 行 ⌃B 一步回行首`).toBe(start);
  }
});

test("内容起点 Backspace 删最内一层标记（上游 deleteMarkupBackward）", async ({ page }) => {
  await open(page);
  const content = lineFrom(4) + LINES[3].indexOf("嵌套");
  await setCaret(page, content);
  await page.keyboard.press("Backspace");
  const after = await readDocument(page);
  expect(after.split("\n")[3], "> > 嵌套 → > 嵌套").toBe("> 嵌套 *斜*");
  expect(after.replace("> 嵌套 *斜*", "> > 嵌套 *斜*")).toBe(DOC);
  expect(await leakedLines(page)).toEqual([]);
});

test("引用续行行首 Backspace 与 ⌃H：与上一行并行（屏幕必有变化）", async ({ page }) => {
  for (const key of ["Backspace", "Control+h"]) {
    await open(page);
    const content = lineFrom(2) + LINES[1].indexOf("续行");
    await setCaret(page, content);
    await page.keyboard.press(key);
    const after = await readDocument(page);
    expect(after.split("\n")[0], key).toBe("> 普通引用 **粗**续行");
    expect(await leakedLines(page)).toEqual([]);
  }
});

test("引用里列表的内容起点：⌃H 与 Backspace 同结果（先删列表 marker）", async ({ page }) => {
  for (const key of ["Backspace", "Control+h"]) {
    await open(page);
    await setCaret(page, lineFrom(6) + LINES[5].indexOf("引用里的列表"));
    await page.keyboard.press(key);
    expect((await readDocument(page)).split("\n")[5], key).toBe("> 引用里的列表");
  }
});
