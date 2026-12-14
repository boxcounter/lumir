import { expect, test } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/live preview 装饰层
// Guards: openspec:editor-live-preview/强调系祖先内的行内构造渲染不变量

// M119 的 callout 内容行行级显露已退役（change unify-quote-prefix-reveal-dec14，Alex 2026-12-14 裁决 B + 2a）：
// callout 内容行与普通段落同判、按节点显露——光标碰到哪个构造只显露那一个；容器前缀 `>` 在任何选区下都不显露。
// 本文件第一条用例钉这两条新口径（M119 原缺陷「光标到不了定界符旁」由节点级显露本身满足：光标进入强调即显露其定界符）。

const CALLOUT_DOC = `# Callout 源码显露

> [!note] 标题
> 第一行 **加粗** 与 \`code\` 还有 *斜体*。
> 第二行正文。

> 普通引用 **加粗** 保持渲染。

末尾段落。
`;

async function openCalloutDoc(page: import("@playwright/test").Page) {
  await stubTauri(page, { entries: [{ path: "c.md", kind: "file", size: CALLOUT_DOC.length, mtime_ms: 0 }], files: { "c.md": CALLOUT_DOC } });
  await page.goto("/");
  await page.locator('.ft-row[title="c.md"]').click();
  await expect(page.locator(".cm-lp-callout-type")).toHaveCount(1);
}

test("callout 内容行按节点显露（只显露光标所在的构造），`>` 恒不显露；普通引用同判", async ({ page }) => {
  await openCalloutDoc(page);
  const contentLine = page.locator(".cm-line.cm-lp-callout-line", { hasText: "第一行" });
  const quoteLine = page.locator(".cm-line.cm-lp-quote-line", { hasText: "普通引用" });

  // 默认渲染态：加粗/代码/斜体均有样式，源码标记不裸露
  await expect(contentLine.locator(".cm-lp-strong", { hasText: "加粗" })).toHaveCount(1);
  await expect(contentLine.locator(".cm-lp-inline-code", { hasText: "`code`" })).toHaveCount(1);
  await expect(contentLine.locator(".cm-lp-em", { hasText: "斜体" })).toHaveCount(1);
  await expect(contentLine).not.toContainText("**");

  // 光标进入「加粗」：只显露这一个强调的 `**`，同行的斜体与行内代码保持渲染态（节点范围级，裁决 2a）
  await contentLine.locator(".cm-lp-strong").click();
  await expect(contentLine).toContainText("**加粗**");
  await expect(contentLine.locator(".cm-lp-strong")).toHaveCount(0);
  await expect(contentLine.locator(".cm-lp-em", { hasText: "斜体" })).toHaveCount(1);
  await expect(contentLine.locator(".cm-lp-inline-code", { hasText: "`code`" })).toHaveCount(1);
  await expect(contentLine).not.toContainText("*斜体*");
  // 容器前缀恒渲染：光标在该行，`>` 仍不显露（裁决 B）
  await expect(contentLine).not.toContainText(">");

  // 普通引用行同判：光标进入加粗显露 `**`，`>` 不显露
  await quoteLine.locator(".cm-lp-strong").click();
  await expect(quoteLine).toContainText("**加粗**");
  await expect(quoteLine.locator(".cm-lp-strong", { hasText: "加粗" })).toHaveCount(0);
  await expect(quoteLine).not.toContainText(">");
  // 光标仍在该行但落在加粗之外：强调回到渲染态，`>` 仍不显露
  const afterBold = CALLOUT_DOC.indexOf("> 普通引用 **加粗**") + "> 普通引用 **加粗**".length + 1;
  await page.evaluate((pos) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: pos } });
    view.focus();
  }, afterBold);
  await page.waitForTimeout(80);
  await expect(quoteLine).not.toContainText(">");
  await expect(quoteLine).not.toContainText("**");
  await expect(quoteLine.locator(".cm-lp-strong", { hasText: "加粗" })).toHaveCount(1);
  await expect(contentLine.locator(".cm-lp-strong", { hasText: "加粗" })).toHaveCount(1);
  // 离开后 callout 行恢复渲染：`**` 不裸露
  await expect(contentLine).not.toContainText("**");

  await page.locator(".cm-line", { hasText: "末尾段落" }).click();
  await expect(contentLine.locator(".cm-lp-strong", { hasText: "加粗" })).toHaveCount(1);
  await expect(quoteLine.locator(".cm-lp-strong", { hasText: "加粗" })).toHaveCount(1);
  expect(await readDocument(page)).toBe(CALLOUT_DOC);
});

test("callout 首行标题内的 inline 格式同样显露", async ({ page }) => {
  const TITLED = `> [!warning] 注意 **加粗** 标题
> 正文。
`;
  await stubTauri(page, { entries: [{ path: "t.md", kind: "file", size: TITLED.length, mtime_ms: 0 }], files: { "t.md": TITLED } });
  await page.goto("/");
  await page.locator('.ft-row[title="t.md"]').click();
  const firstLine = page.locator(".cm-line.cm-lp-callout-first");
  // 渲染态：[!warning] 替换为类型标签，标题内加粗渲染
  await expect(page.locator(".cm-lp-callout-type")).toHaveCount(1);
  await expect(firstLine.locator(".cm-lp-strong", { hasText: "加粗" })).toHaveCount(1);
  // 光标进入首行：[!warning] 源码显露（M110）且标题内 ** 同样显露（M119）
  await firstLine.locator(".cm-lp-strong").click();
  await expect(page.locator(".cm-lp-callout-type")).toHaveCount(0);
  await expect(firstLine).toContainText("[!warning]");
  await expect(firstLine).toContainText("**加粗**");
  expect(await readDocument(page)).toBe(TITLED);
});
