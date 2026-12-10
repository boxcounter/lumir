// 表格里的键盘扩选与矩形上的键盘命令（ADR 0009；change propose-table-selection-shape-dec09 tasks 4.1–4.4）。
//
// 合同：keymap-commands「shift-extend 扩选」的「grid 表格里的水平扩选」「`⇧` 方向键进统一键位表」两段与两条新场景
//（「cell 内容边缘的下一次扩选升级为 cell 矩形」「表格外的 ⇧ 方向键仍走原生」）、「表格 cell 的删除边界」的矩形段、
//「编辑器光标命令的硬化底座」的矩形折叠段。chromium 与真机同款 UA 的 WebKit 跑同一组真按键（经统一键位分发器）；
// 真机终审归验收场景 266 / 266p（第 8 组）。
import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";

const PATH = "keys.md";

async function openDoc(page: Page, doc: string): Promise<void> {
  await stubTauri(page, { root: "/mock/vault", vault_id: "v1", files: { [PATH]: doc }, entries: [{ path: PATH, name: PATH, kind: "file", size: doc.length, mtime_ms: 0 }] });
  await page.goto("/");
  await page.locator('.ft-row[title="' + PATH + '"]').click();
  await expect(page.locator(".modeline-path")).toHaveText(PATH);
  await expect.poll(() => page.evaluate(() => document.querySelectorAll(".cm-lp-table").length)).toBeGreaterThan(0);
}

async function place(page: Page, anchor: number, head = anchor): Promise<void> {
  await page.evaluate(([a, h]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
  }, [anchor, head] as const);
  await page.waitForTimeout(40);
}

interface Snap {
  doc: string;
  anchor: number;
  head: number;
  selected: string[];
  bands: { x: number; y: number; w: number; h: number }[];
  rows: { top: number; bottom: number; left: number; right: number }[];
  lineH: number;
  undo: number;
}

async function snap(page: Page): Promise<Snap> {
  return page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    const selected: string[] = [];
    [...document.querySelectorAll(".cm-lp-table")].forEach((t, ti) => {
      [...t.querySelectorAll(".cm-lp-table-row")].forEach((row, ri) => {
        row.querySelectorAll(".cm-lp-table-cell-selected").forEach((cell) => selected.push(ti + ":" + ri + ":" + (Number(cell.getAttribute("aria-colindex")) - 1)));
      });
    });
    const bands = [...document.querySelectorAll(".cm-selectionLayer .cm-selectionBackground")].map((b) => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const rows = [...document.querySelectorAll(".cm-lp-table-row")].map((r) => { const b = r.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; });
    const m = view.state.selection.main;
    return { doc: view.state.doc.toString(), anchor: m.anchor, head: m.head, selected: selected.sort(), bands, rows, lineH: view.defaultLineHeight, undo: 0 };
  });
}

/** P1 / P2：表格行上没有线性带；单条带高不超过 2.5 行高（整窗带 = 33,554,428 px）。 */
function geometryProblems(r: Snap): string[] {
  const out: string[] = [];
  for (const b of r.bands) {
    if (b.h > r.lineH * 2.5) out.push("带高 " + b.h);
    for (const row of r.rows) {
      const oy = Math.min(b.y + b.h, row.bottom) - Math.max(b.y, row.top);
      const ox = Math.min(b.x + b.w, row.right) - Math.max(b.x, row.left);
      if (oy > 1 && ox > 1) out.push("表格行上有线性带");
    }
  }
  return out;
}

/** 在 window 冒泡阶段（与统一分发器同一挂点，注册在它之后）记录每次 keydown 的 defaultPrevented。 */
async function watchPrevented(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as any).__prevented = [];
    window.addEventListener("keydown", (e) => { if (e.key.startsWith("Arrow")) (window as any).__prevented.push(e.defaultPrevented); });
  });
}
const prevented = (page: Page) => page.evaluate(() => (window as any).__prevented as boolean[]);

const DOC = ["# 合成", "", "一段普通文字。", "", "| 名称 | 数量 | 备注 |", "| --- | --- | --- |", "| cx | d | 甲 |", "| 苹果 |  | 乙 |", "", "- 列表项", "", "> 引用一句", ""].join("\n");
const C = DOC.indexOf("cx");
const D = DOC.indexOf("d |");
const JIA = DOC.indexOf("甲");

test.describe("表格里的键盘扩选（tasks 4.1 / 4.2）", () => {
  for (const [label, key] of [["⇧→", "Shift+ArrowRight"], ["⌃⇧F", "Control+Shift+f"]] as const) {
    test(label + " ×5 从 c 之前：cx 线性 → 越界成两格矩形 → 三格 → 行末不动；每步无整窗带、文档不变", async ({ page }) => {
      await openDoc(page, DOC);
      await place(page, C);
      const heads: number[] = [];
      const cells: string[][] = [];
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press(key);
        const s = await snap(page);
        heads.push(s.head);
        cells.push(s.selected);
        expect(s.anchor).toBe(C);
        expect(geometryProblems(s), "第 " + (i + 1) + " 步").toEqual([]);
        expect(s.doc).toBe(DOC);
      }
      expect(heads).toEqual([C + 1, C + 2, D, JIA, JIA]);
      expect(cells).toEqual([[], [], ["0:1:0", "0:1:1"], ["0:1:0", "0:1:1", "0:1:2"], ["0:1:0", "0:1:1", "0:1:2"]]);
    });
  }

  test("⇧← 从三格矩形逐格收缩，回到 cx 所在格后按字素收缩", async ({ page }) => {
    await openDoc(page, DOC);
    await place(page, C, JIA);
    const heads: number[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Shift+ArrowLeft");
      heads.push((await snap(page)).head);
    }
    expect(heads).toEqual([D + 1, C + 2, C + 1]);
  });

  test("⇧↓ / ⇧↑ 在表格里与 ⌃⇧N / ⌃⇧P 同一落点：一列两行矩形、整格着色", async ({ page }) => {
    await openDoc(page, DOC);
    const runs: number[][] = [];
    for (const [down, up] of [["Shift+ArrowDown", "Shift+ArrowUp"], ["Control+Shift+n", "Control+Shift+p"]]) {
      await place(page, C);
      const heads: number[] = [];
      await page.keyboard.press(down);
      const s = await snap(page);
      heads.push(s.head);
      expect(s.selected).toEqual(["0:1:0", "0:2:0"]);
      expect(geometryProblems(s)).toEqual([]);
      await page.keyboard.press(up);
      heads.push((await snap(page)).head);
      runs.push(heads);
    }
    expect(runs[0]).toEqual(runs[1]);
  });

  test("⌃⇧E / ⌃⇧A 在矩形态到所在行末格 / 首格；⌥⇧F 在内容边缘越界一格", async ({ page }) => {
    await openDoc(page, DOC);
    await place(page, C, D);
    await page.keyboard.press("Control+Shift+e");
    expect((await snap(page)).head).toBe(JIA + 1);
    await page.keyboard.press("Control+Shift+a");
    expect((await snap(page)).head).toBe(C);
    await place(page, C, C + 2);
    await page.keyboard.press("Alt+Shift+f");
    const s = await snap(page);
    expect(s.head).toBe(D);
    expect(s.selected).toEqual(["0:1:0", "0:1:1"]);
  });

  test("表格外的 ⇧ 方向键不被消费（段落 / 列表 / 引用）；从段落 ⇧↓ 进入表格那一步也不消费，之后由 table-extend-down 接管", async ({ page }) => {
    await openDoc(page, DOC);
    await watchPrevented(page);
    for (const needle of ["普通", "列表项", "引用"]) {
      await place(page, DOC.indexOf(needle));
      for (const k of ["Shift+ArrowRight", "Shift+ArrowLeft", "Shift+ArrowDown", "Shift+ArrowUp"]) await page.keyboard.press(k);
    }
    expect(await prevented(page)).toEqual(Array(12).fill(false));
    await page.evaluate(() => { (window as any).__prevented = []; });
    // 表格正上方的空行：第一次 ⇧↓ 由原生把 head 带进表头行（不消费），第二次 head 已在表格行内 → 由命令接管
    const tableFrom = DOC.indexOf("| 名称");
    await place(page, tableFrom - 1);
    await page.keyboard.press("Shift+ArrowDown");
    const entered = await snap(page);
    expect(entered.head).toBeGreaterThanOrEqual(tableFrom);
    expect(entered.head).toBeLessThanOrEqual(DOC.indexOf("\n", tableFrom));
    await page.keyboard.press("Shift+ArrowDown");
    const s = await snap(page);
    expect(await prevented(page)).toEqual([false, true]);
    expect(s.head).toBeGreaterThan(DOC.indexOf("| cx"));
    expect(geometryProblems(s)).toEqual([]);
  });
});
const T2 = "| a | b |\n| --- | --- |\n| c | d |\n";
const CLEARED = "| a | b |\n| --- | --- |\n|  |  |\n";

test.describe("矩形上的删除 / kill / yank / 转置 / ⌃G（tasks 4.3）", () => {
  for (const [label, key] of [["⌃D", "Control+d"], ["⌃H", "Control+h"], ["⌃K", "Control+k"], ["⌥D", "Alt+d"], ["⌥⌫", "Alt+Backspace"]] as const) {
    test(label + " 在 c、d 两格上只清空内容：两格仍整格着色，一次撤销还原", async ({ page }) => {
      await openDoc(page, T2);
      await place(page, T2.indexOf("c"), T2.indexOf("d") + 1);
      await page.keyboard.press(key);
      const s = await snap(page);
      expect(s.doc).toBe(CLEARED);
      expect(s.selected).toEqual(["0:1:0", "0:1:1"]);
      expect(geometryProblems(s)).toEqual([]);
      await page.keyboard.press("Meta+z");
      expect((await snap(page)).doc).toBe(T2);
    });
  }

  test("⌃T 在矩形上不动文档；⌃G 折叠为 head 处的光标、不动文档", async ({ page }) => {
    await openDoc(page, T2);
    await place(page, T2.indexOf("c"), T2.indexOf("d") + 1);
    await page.keyboard.press("Control+t");
    expect((await snap(page)).doc).toBe(T2);
    await page.keyboard.press("Control+g");
    const s = await snap(page);
    expect(s.doc).toBe(T2);
    expect([s.anchor, s.head]).toEqual([T2.indexOf("d") + 1, T2.indexOf("d") + 1]);
    expect(s.selected).toEqual([]);
  });

  test("⌃K 把矩形写进 kill 槽（TSV），⌃Y 在同一矩形上按粘贴口径还原；块比矩形大时整次拒绝并说明两边行列数", async ({ page }) => {
    const T3 = "| a | b |\n| --- | --- |\n| c | d |\n| e | f |\n";
    await openDoc(page, T3);
    await place(page, T3.indexOf("c"), T3.indexOf("d") + 1);
    await page.keyboard.press("Control+k");
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n|  |  |\n| e | f |\n");
    await page.keyboard.press("Control+y");
    expect((await snap(page)).doc).toBe(T3);
    // 两行两列进槽，再往一行两列的矩形里 yank：放不下
    await place(page, T3.indexOf("c"), T3.indexOf("f") + 1);
    await page.keyboard.press("Control+k");
    await page.keyboard.press("Meta+z");
    expect((await snap(page)).doc).toBe(T3);
    await place(page, T3.indexOf("c"), T3.indexOf("d") + 1);
    await page.keyboard.press("Control+y");
    expect((await snap(page)).doc).toBe(T3);
    await expect(page.getByText(/2 行 × 2 列.*1 行 × 2 列|2 × 2 cells.*1 × 2/)).toBeVisible();
  });
});

