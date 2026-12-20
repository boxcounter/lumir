import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { stubTauri } from "./tauri-stub";
import { BASE_ENTRIES, BASE_FILES, base64Of, openDocument } from "./activatable-support";
// Guards: openspec:editor-live-preview/图片引用的原文与图片并显
// Guards: openspec:attachment-display/图片显示宽度的时序无关性

// 图片行高度与点击落点的不变量（fix-image-click-offset-dec20）：任意图片形态 × 是否套链接 × 在文档中的位置 × 主题，
// settle 后每个渲染行的高度表块高 = DOM 行高，且在行文字（或行盒）中心点击映射回该行。
// 修前：冷启动（无几何缓存）时「加载中」状态行在流内，图片插入那一拍 CM 量到「图 + 状态行」，随后状态行撤掉却无人回报，
// 高度表多出约一行，之后每一行的 posAtCoords 都下移（真机现场：点第 5 行落第 7 行）。

const svg = (w: number, h: number, fill: string): string =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="' + w + '" height="' + h + '" fill="' + fill + '"/></svg>';
const PERCENT = readFileSync(new URL("../fixtures/markdown-combo/percent-width.svg", import.meta.url), "utf8");
const IMAGES: Record<string, string> = {
  "assets/badge.svg": svg(88, 20, "#d9e7d4"),
  "assets/medium.svg": svg(320, 120, "#dfe8f5"),
  "assets/wide.svg": svg(2000, 400, "#f3e3d3"),
  "assets/percent.svg": PERCENT,
};
const KINDS = ["badge", "medium", "wide", "percent", "missing"] as const;
type Kind = (typeof KINDS)[number];
const ref = (k: Kind, linked: boolean): string => {
  const img = "![" + k + "](assets/" + k + ".svg)";
  return linked ? "[" + img + "](note.md)" : img;
};

/** 生成器：每个 (形态, 套链接) 组合一张图，前缀文字决定图片在行首或行中（位置维度），图片前后夹多行目标文字。 */
function docOf(position: "start" | "inline"): string {
  const parts: string[] = ["首行参照文字。"];
  let n = 0;
  for (const k of KINDS) for (const linked of [false, true]) {
    parts.push((position === "inline" ? "徽章：" : "") + ref(k, linked));
    parts.push("TARGET-" + (n++) + "-甲");
    parts.push("TARGET-" + (n++) + "-乙");
  }
  return parts.join("\n\n") + "\n";
}

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 400)));

interface Row { line: number; text: string; dom: number; block: number; hit: number | null }

async function readRows(page: Page): Promise<Row[]> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as any).cmTile.root.view;
    return [...document.querySelectorAll(".cm-content > .cm-line")].map((el) => {
      el.scrollIntoView({ block: "center" });
      const pos = view.posAtDOM(el, 0);
      const line = view.state.doc.lineAt(pos);
      const r = el.getBoundingClientRect();
      const block = view.lineBlockAt(line.from);
      const range = document.createRange();
      range.selectNodeContents(el);
      const textRects = [...range.getClientRects()].filter((t) => t.width > 0 && t.height > 0 && t.height < 40);
      const t = textRects[0];
      const x = t ? t.left + Math.min(t.width / 2, 20) : r.left + 10;
      const y = t ? t.top + t.height / 2 : r.top + r.height / 2;
      const hit = view.posAtCoords({ x, y }, false);
      return { line: line.number, text: line.text, dom: r.height, block: block.height, hit: hit === null ? null : view.state.doc.lineAt(hit).number };
    });
  });
}

function fixtureOf(doc: string, images: Record<string, string>, theme: "light" | "dark") {
  return {
    entries: [
      { path: "doc.md", kind: "file" as const, size: doc.length, mtime_ms: 0 },
      { path: "note.md", kind: "file" as const, size: 4, mtime_ms: 0 },
      ...Object.keys(IMAGES).map((p) => ({ path: p, kind: "file" as const, size: IMAGES[p].length, mtime_ms: 0 })),
      ...BASE_ENTRIES,
    ],
    files: { "doc.md": doc, "note.md": "# n\n", ...IMAGES, ...BASE_FILES },
    attachments: Object.fromEntries(Object.entries(images).map(([p, s]) => [p, base64Of(s)])),
    config: { theme, keys: {} },
  };
}

async function expectInvariant(page: Page, lines: number): Promise<void> {
  const rows = await readRows(page);
  expect(rows.length, "全部行都已渲染").toBe(lines);
  for (const r of rows) {
    const tag = "第 " + r.line + " 行「" + r.text.slice(0, 40) + "」";
    expect(Math.abs(r.block - r.dom), tag + "：高度表块高 " + r.block + " = DOM 行高 " + r.dom).toBeLessThanOrEqual(1);
    expect(r.hit, tag + "：行中心点击落回本行（落到第 " + r.hit + " 行）").toBe(r.line);
  }
}

// 变矮形态：重建时按会话几何缓存预留终态尺寸，终态却比预留矮（换成更矮的图 / 解码失败落占位）——测量之后的变矮。
test("图片行测量后变矮（按缓存预留、终态更矮或失败）：高度表仍跟上 DOM、行中心点击落回本行", async ({ page }) => {
  const doc = docOf("start");
  await page.setViewportSize({ width: 1200, height: 4000 });
  await stubTauri(page, fixtureOf(doc, IMAGES, "light"));
  await openDocument(page, "doc.md");
  await expect(page.locator(".cm-lp-image img")).toHaveCount(8);
  await settle(page);
  const shrunk = { ...IMAGES, "assets/medium.svg": svg(320, 12, "#dfe8f5"), "assets/wide.svg": "not an image", "assets/percent.svg": svg(40, 8, "#eee") };
  await page.evaluate((v) => (window as any).__setBackendVault(v), fixtureOf(doc, shrunk, "light"));
  await page.locator('.ft-row[title="note.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("note.md");
  await page.locator('.ft-row[title="doc.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("doc.md");
  await expect(page.locator(".cm-lp-image-error")).toHaveCount(4);
  await expect(page.locator(".cm-lp-image-status")).toHaveCount(0);
  await settle(page);
  await expectInvariant(page, doc.split("\n").length);
});

for (const theme of ["light", "dark"] as const) for (const position of ["start", "inline"] as const) {
  test("图片行高度表 = DOM 行高、行中心点击落回本行：" + theme + " / 图片" + (position === "start" ? "独占行首" : "跟在文字后"), async ({ page }) => {
    const doc = docOf(position);
    await page.setViewportSize({ width: 1200, height: 4000 });
    await stubTauri(page, {
      entries: [
        { path: "doc.md", kind: "file" as const, size: doc.length, mtime_ms: 0 },
        { path: "note.md", kind: "file" as const, size: 4, mtime_ms: 0 },
        ...Object.keys(IMAGES).map((p) => ({ path: p, kind: "file" as const, size: IMAGES[p].length, mtime_ms: 0 })),
        ...BASE_ENTRIES,
      ],
      files: { "doc.md": doc, "note.md": "# n\n", ...IMAGES, ...BASE_FILES },
      attachments: Object.fromEntries(Object.entries(IMAGES).map(([p, s]) => [p, base64Of(s)])),
      config: { theme, keys: {} },
    });
    await openDocument(page, "doc.md");
    await expect(page.locator(".cm-lp-image img")).toHaveCount(8);
    await expect(page.locator(".cm-lp-image-error")).toHaveCount(2);
    await expect(page.locator(".cm-lp-image-status")).toHaveCount(0);
    await settle(page);
    const rows = await readRows(page);
    expect(rows.length, "全部行都已渲染").toBe(doc.split("\n").length);
    for (const r of rows) {
      const tag = "第 " + r.line + " 行「" + r.text.slice(0, 40) + "」";
      expect(Math.abs(r.block - r.dom), tag + "：高度表块高 " + r.block + " = DOM 行高 " + r.dom).toBeLessThanOrEqual(1);
      expect(r.hit, tag + "：行中心点击落回本行（落到第 " + r.hit + " 行）").toBe(r.line);
    }
  });
}
