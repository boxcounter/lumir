import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: docs/specs/editor-caret.md#选区层几何合同（选区层不进入行号 gutter）

// 不变量（docs/specs/editor-caret.md「选区层几何合同」）：行号开启时，对任意视口宽度 ×
// 行号位数（1..3 位）× 选区（起点为空行 / 非空行、跨 1..N 行）× 主题，每个
// `.cm-selectionBackground` 矩形的左缘 MUST >= `.cm-gutters` 右缘，且 >= `.cm-content`
// 左缘。
// 缺陷形态：左侧轨道最小 24px（正文居中合同，m281 钉死、不改），而 2–3 位行号的 gutter 盒约 34px，
// 窄视口下溢出到正文列左缘；选区层的中间行 / 末行矩形从 content 左缘起画，因此盖住行号右半。fixture 全部合成。

const LINES = Array.from({ length: 230 }, (_, i) => (i % 3 === 2 ? "" : `合成段落第 ${i + 1} 行的内容。`));
const DOC = LINES.join("\n");

async function open(page: Page, theme: "light" | "dark" | "eink"): Promise<void> {
  await stubTauri(page, {
    root: "/mock/vault",
    vault_id: "v1",
    files: { "e.md": DOC },
    entries: [{ path: "e.md", name: "e.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    config: { theme, line_numbers: "on" },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="e.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("合成段落第");
}

/** 选 [fromLine 行首, toLine 行尾]（1 基行号），并滚入视口。 */
async function selectLines(page: Page, fromLine: number, toLine: number): Promise<void> {
  await page.evaluate(([a, b]) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({
      selection: { anchor: view.state.doc.line(a).from, head: view.state.doc.line(b).to },
      scrollIntoView: true,
    });
  }, [fromLine, toLine] as const);
  await page.waitForTimeout(120);
}

// 第 3k 行（1 基）为空行；起点覆盖空行 / 非空行，位数覆盖 1 / 2 / 3 位行号
const CASES: Array<[number, number]> = [[3, 6], [4, 7], [5, 9], [30, 34], [99, 103], [219, 223], [221, 226], [222, 228]];

for (const width of [1280, 900, 700, 520]) {
  for (const theme of ["light", "dark", "eink"] as const) {
    test(`选区层不进入行号 gutter · 宽 ${width} · ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, theme);
      for (const [a, b] of CASES) {
        await selectLines(page, a, b);
        const r = await page.evaluate(() => {
          const cr = document.querySelector(".cm-content")!.getBoundingClientRect();
          const g = document.querySelector(".cm-gutters")!.getBoundingClientRect();
          const lefts = [...document.querySelectorAll(".cm-selectionBackground")].map((e) => e.getBoundingClientRect().left);
          return { lefts, contentLeft: cr.left, gutterRight: g.right };
        });
        expect(r.lefts.length, `选区 ${a}→${b} 应有选区矩形`).toBeGreaterThan(0);
        for (const left of r.lefts) {
          expect(left, `选区 ${a}→${b}：左缘进入 gutter`).toBeGreaterThanOrEqual(r.gutterRight - 0.5);
          expect(left, `选区 ${a}→${b}：左缘越过正文左缘`).toBeGreaterThanOrEqual(r.contentLeft - 0.5);
        }
      }
    });
  }
}
