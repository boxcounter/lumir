import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:editor-live-preview/live preview 装饰层

// 分隔线行的显露判据（dec15 dogfood）：横线 widget 替换整行源码，空光标只能停在行首 / 行尾，
// 严格重叠判据漏掉这两处 ⇒ 光标不可见。改为与标题 / 强调同一口径（含端点相接）后，
// 行首、行内、行尾三处都显露源码；光标在相邻行时仍渲染横线（判据不外溢）。

async function setCursor(page: Page, line: number, col: "start" | "mid" | "end"): Promise<void> {
  await page.locator(".cm-content").first().evaluate((el, [n, c]) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const l = view.state.doc.line(n);
    const at = c === "start" ? l.from : c === "end" ? l.to : l.from + 1;
    view.dispatch({ selection: { anchor: at } });
    view.focus();
  }, [line, col] as const);
}

for (const src of ["---", "- ---", "> ***"]) {
  test(`分隔线 ${src}：光标在行首 / 行内 / 行尾显露源码，相邻行渲染横线`, async ({ page }) => {
    const DOC = `# t\n\npara\n\n${src}\n\nafter\n`;
    await stubTauri(page, { entries: [{ path: "hr.md", kind: "file", size: DOC.length, mtime_ms: 0 }], files: { "hr.md": DOC }, links: {} });
    await page.goto("/");
    await page.locator('.ft-row[title="hr.md"]').click();
    await expect(page.locator(".cm-content")).toContainText("after");
    for (const col of ["start", "mid", "end"] as const) {
      await setCursor(page, 5, col);
      await expect(page.locator(".cm-lp-hr"), `光标在${col}`).toHaveCount(0);
    }
    for (const line of [4, 6]) {
      await setCursor(page, line, "start");
      await expect(page.locator(".cm-lp-hr"), `光标在第 ${line} 行`).toHaveCount(1);
    }
  });
}
