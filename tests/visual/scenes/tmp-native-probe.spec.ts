import { expect, test } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
const DOC3 = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n";
const W3 = "段落一句。\n\n- 列表项\n\n> 引用一句\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| cx | d | 甲 |\n";
async function open(page: any, doc: string) {
  await stubTauri(page, { root: "/mock/vault", vault_id: "v1", files: { "t.md": doc }, entries: [{ path: "t.md", name: "t.md", kind: "file", size: doc.length, mtime_ms: 0 }] });
  await page.goto("/");
  await page.locator('.ft-row[title="t.md"]').click();
  await expect.poll(() => page.evaluate(() => document.querySelectorAll(".cm-lp-table").length)).toBeGreaterThan(0);
}
const sel = (page: any) => page.evaluate(() => { const v = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view; const m = v.state.selection.main; return { a: m.anchor, h: m.head, doc: v.state.doc.toString() }; });
const bands = (page: any) => page.evaluate(() => { const v = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view; return { lineH: v.defaultLineHeight, bands: [...document.querySelectorAll(".cm-selectionLayer .cm-selectionBackground")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }), cells: [...document.querySelectorAll(".cm-lp-table-cell-selected")].length }; });
test("T4", async ({ page }, info) => {
  await open(page, DOC3);
  const table = page.locator(".cm-lp-table").nth(1);
  const b = await table.boundingBox();
  await page.mouse.click(b!.x + b!.width * 0.3, b!.y + b!.height * 0.75);
  await page.waitForTimeout(100);
  const s0 = await sel(page);
  await page.keyboard.press("Control+a");
  const s1 = await sel(page);
  const steps = [];
  for (let i = 0; i < 3; i++) { await page.keyboard.press("Shift+ArrowRight"); steps.push(await sel(page)); }
  await page.keyboard.type("Q");
  const s2 = await sel(page);
  console.log("T4 " + info.project.name + " click=" + JSON.stringify([s0.a, s0.h]) + " ctrlA=" + s1.h + " qc=" + DOC3.indexOf("qc") + " steps=" + JSON.stringify(steps.map((s) => [s.a, s.h])) + " line=" + JSON.stringify(s2.doc.split("\n")[8]));
});
test("Bdisc", async ({ page }, info) => {
  await open(page, W3);
  const cx = W3.indexOf("cx");
  await page.evaluate((c: number) => { const v = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view; v.focus(); v.dispatch({ selection: { anchor: c } }); }, cx);
  await page.keyboard.press("Meta+Shift+ArrowRight");
  await page.waitForTimeout(150);
  console.log("BDISC " + info.project.name + " sel=" + JSON.stringify((await sel(page)).h) + " rowEnd=" + (W3.length - 1) + " " + JSON.stringify(await bands(page)));
  await page.evaluate((c: number) => { const v = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view; v.dispatch({ selection: { anchor: c } }); }, cx);
  await page.keyboard.press("Shift+ArrowRight"); await page.keyboard.press("Shift+ArrowRight"); await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+End");
  await page.waitForTimeout(150);
  console.log("BDISC-end " + info.project.name + " sel=" + JSON.stringify((await sel(page)).h) + " " + JSON.stringify(await bands(page)));
});
