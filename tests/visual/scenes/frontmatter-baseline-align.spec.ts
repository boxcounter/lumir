import { expect, test } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:frontmatter-properties/frontmatter 解析为 properties 区块

// frontmatter 字段名列（mono 11px）与值列（正文 13px）字号不同：两列须**首行基线对齐**，
// 否则字段名看上去比值高出半行（dec15 dogfood 截图：`week` 与 `2026-W50` 不在一条线上）。
// 判据：在每个单元格首部插一个零尺寸 inline-block 探针——其底边即该行文字基线——两列逐行
// 比较，差 ≤ 0.5px。多行值（折行）只比首行，字段名对齐首行是表格基线对齐的定义。

const DOC = "---\nweek: 2026-W50\nstatus: resolved\ntags: [alpha, beta]\nsummary: 一段很长很长的摘要文本，用来验证值折行时字段名仍与首行对齐。一段很长很长的摘要文本，用来验证值折行时字段名仍与首行对齐。\n---\n\n# 正文\n";

const VAULT: VaultFixture = {
  entries: [{ path: "fm-align.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "fm-align.md": DOC },
  links: {},
};

for (const fontSize of [15, 20]) {
  test(`frontmatter 字段名与值首行基线对齐（编辑器字号 ${fontSize}px）`, async ({ page }) => {
    await stubTauri(page, { ...VAULT, config: { font_size: fontSize } });
    await page.goto("/");
    await page.locator('.ft-row[title="fm-align.md"]').click();
    await expect(page.locator(".cm-lp-fm-key")).toHaveCount(4);
    const rows = await page.evaluate(() => {
      const baseline = (cell: Element): number => {
        const probe = document.createElement("span");
        probe.style.cssText = "display:inline-block;width:0;height:0;";
        cell.prepend(probe);
        const y = probe.getBoundingClientRect().bottom;
        probe.remove();
        return y;
      };
      return Array.from(document.querySelectorAll(".cm-lp-fm-key")).map((key) => {
        const value = key.nextElementSibling as Element;
        return { key: key.textContent, dy: baseline(value) - baseline(key) };
      });
    });
    for (const row of rows) {
      expect(Math.abs(row.dy), `字段 ${row.key} 与值的首行基线差`).toBeLessThanOrEqual(0.5);
    }
  });
}
