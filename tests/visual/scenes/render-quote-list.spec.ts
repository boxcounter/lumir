import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { readFileSync } from "node:fs";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）
// Guards: openspec:editor-live-preview/有序列表显示编号遵循 CommonMark

// 引用内的列表（M138）：blockquote 里的有序/无序/嵌套列表按常规列表渲染——同一个
// 标记 widget、同一套正文起点对齐。此前只有 callout 放开这条路径，
// 普通引用里的列表停在源码态（`> - 甲项` 原样显示）。
// 标记体系本身是 M218 C3 口径：sans 族 + tabular-nums、ul glyph `–`/`◦`；有序编号自
// change change-commonmark-ordered-list-display-dec02 起按 CommonMark（组首项源码数字起、
// 组内位置递增，不拼父前缀）——本 fixture 各组首项都是 1（或父项是 ul 的子组源码 1/2），
// 显示值因此与旧口径一致，只有口径表述随本 change 改准。
const source = readFileSync(new URL("../fixtures/render-quote-list/quote-list.md", import.meta.url), "utf8");

async function open(page: Page): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "quote-list.md", kind: "file", size: source.length, mtime_ms: 0 }],
    files: { "quote-list.md": source },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="quote-list.md"]').click();
  await expect(page.locator(".cm-lp-quote-line .cm-lp-list-marker").first()).toBeVisible();
}

/** 行内正文起点 x：跳过标记 widget，取第一个可见字符的 Range 横坐标。 */
async function bodyX(page: Page, needle: string, scope = ".cm-lp-list-line"): Promise<number | null> {
  return page.locator(scope, { hasText: needle }).first().evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest(".cm-lp-list-marker")) continue;
      const text = node.textContent ?? "";
      for (let i = 0; i < text.length; i++) {
        if (/\s/.test(text[i])) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0) return rect.x;
      }
    }
    return null;
  });
}

test("引用内的有序/无序/嵌套列表按常规列表渲染", async ({ page }) => {
  await open(page);

  // 标记 widget：以 `>` 开头的行只显示渲染态标记，源码 `> -` 不再出现。
  // 先等嵌套列表的组宽度就绪（组元数据未完整时该行暂不装饰，后台扫描补上）。
  await expect(page.locator(".cm-lp-quote-line.cm-lp-list-line")).toHaveCount(6);
  const lines = await page.locator(".cm-lp-quote-line.cm-lp-list-line").evaluateAll((els) => els.map((el) => el.textContent));
  expect(lines).toEqual(["–甲项", "–乙项", "1.嵌套一", "2.嵌套二", "1.有序一", "2.有序二"]);
  // 整个引用块的行文本里不再出现源码标记（QuoteMark 与列表标记都被顶掉）
  const quoteText = await page.locator(".cm-lp-quote-line").evaluateAll((els) => els.map((el) => el.textContent ?? "").join("\n"));
  expect(quoteText).not.toContain(">");
  expect(quoteText).not.toContain("- ");

  // 标记族与编号口径（M218 C3 + change change-commonmark-ordered-list-display-dec02）：标记
  // widget 走正文族（sans，--editor-font-family），数字带 tabular-nums 等宽；有序编号按
  // CommonMark 由各组自己的首项源码数字起算（组内递增、不拼父前缀），源码后续项的字面数字
  // 不是显示口径。
  const markers = await page.locator(".cm-lp-quote-line .cm-lp-list-marker").evaluateAll((els) =>
    els.map((el) => ({ text: el.textContent ?? "", font: getComputedStyle(el).fontFamily, numeric: getComputedStyle(el).fontVariantNumeric })),
  );
  expect(markers.map((marker) => marker.text)).toEqual(["–", "–", "1.", "2.", "1.", "2."]);
  for (const marker of markers) {
    expect(marker.font).toContain("sans-serif");
    expect(marker.font).not.toContain("monospace");
    expect(marker.numeric).toContain("tabular-nums");
  }

  // 正文起点对齐：同一列表内各条共用一个正文列（有序/无序相邻两张表各自成组，
  // 与正文里的列表同规则）；嵌套项更深一层
  const bullet = (await bodyX(page, "甲项"))!;
  expect(Math.abs((await bodyX(page, "乙项"))! - bullet)).toBeLessThanOrEqual(1);
  const ordered = [(await bodyX(page, "有序一"))!, (await bodyX(page, "有序二"))!];
  expect(Math.abs(ordered[1] - ordered[0])).toBeLessThanOrEqual(1);
  const nested = [(await bodyX(page, "嵌套一"))!, (await bodyX(page, "嵌套二"))!];
  expect(Math.abs(nested[1] - nested[0])).toBeLessThanOrEqual(1);
  expect(nested[0]).toBeGreaterThan(bullet);
  // 引用内的列表 = 顶层列表平移引用内容内距（change fix-quote-list-indent-dec08；不变量的矩阵
  // 属性测试在 quote-list-geometry.spec.ts，这里是 Alex 报告形态的单案回归）：引用内 marker /
  // 正文相对引用段落首字符的偏移，与顶层 marker / 正文相对顶层段落首字符的偏移逐项相等。
  // 旧判据只要求「引用内正文 > 顶层正文」，2px 竖线就能让它在缺陷形态下照绿。
  const quoteEdge = (await bodyX(page, "引用里的列表：", ".cm-lp-quote-line"))!;
  const topEdge = (await bodyX(page, "普通列表对照：", ".cm-line"))!;
  const top = (await bodyX(page, "丙项"))!;
  expect(Math.abs((bullet - quoteEdge) - (top - topEdge)), "引用内正文相对引用内容左缘 == 顶层正文相对顶层内容左缘").toBeLessThanOrEqual(0.5);
  const markerShift = await page.evaluate(() => {
    const left = (needle: string) => {
      const line = [...document.querySelectorAll<HTMLElement>(".cm-lp-list-line")].find((el) => (el.textContent ?? "").includes(needle));
      const marker = line?.querySelector<HTMLElement>(".cm-lp-list-marker");
      if (!marker) throw new Error(`读不到 marker：${needle}`);
      return marker.getBoundingClientRect().left;
    };
    return { quote: left("甲项"), top: left("丙项") };
  });
  expect(Math.abs((markerShift.quote - quoteEdge) - (markerShift.top - topEdge)), "引用内 marker 相对引用内容左缘 == 顶层 marker 相对顶层内容左缘").toBeLessThanOrEqual(0.5);

  // 渲染不写文档（源码保护）
  expect(await readDocument(page)).toBe(source);

  await expectScreenshot(page, "render-quote-list.png");
});
