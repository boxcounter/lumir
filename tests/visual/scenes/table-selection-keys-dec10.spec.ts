// 表格里的键盘扩选与矩形上的键盘命令（ADR 0009；change propose-table-selection-shape-dec09 tasks 4.1–4.4）。
//
// 合同：keymap-commands「shift-extend 扩选」的「grid 表格里的水平扩选」「`⇧` 方向键进统一键位表」两段与两条新场景
//（「cell 内容边缘的下一次扩选升级为 cell 矩形」「表格外的 ⇧ 方向键仍走原生」）、「表格 cell 的删除边界」的矩形段、
//「编辑器光标命令的硬化底座」的矩形折叠段。chromium 与真机同款 UA 的 WebKit 跑同一组真按键（经统一键位分发器）；
// 真机终审归验收场景 266 / 266p（第 8 组）。
import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: adr:0009
// Guards: openspec:editor-live-preview/选区形状：线性范围与 cell 矩形
// Guards: openspec:editor-live-preview/cell 矩形选区上的编辑
// Guards: openspec:keymap-commands/shift-extend 扩选
// Guards: openspec:keymap-commands/表格 cell 的删除边界
// Guards: openspec:editor-live-preview/指针选区的语法包裹外扩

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


test.describe("矩形上的普通移动键先折叠到 head 格（tasks 4.4）", () => {
  const T3 = "| a | b |\n| --- | --- |\n| c | dd |\n| e | f |\n";
  const c = T3.indexOf("c");
  const dd = T3.indexOf("dd");
  const cases: [string, string, number][] = [
    ["→", "ArrowRight", dd + 2],
    ["⌃F", "Control+f", dd + 2],
    ["←", "ArrowLeft", dd],
    ["⌃B", "Control+b", dd],
    ["⌃E", "Control+e", dd + 2],
    // ⌃A 沿用既有口径：行的可见行首 = 行首管道之后第一个可测量位置（keymap-commands「⌃A 落点在隐藏内容邻接位」）
    ["⌃A", "Control+a", c - 1],
    ["↓", "ArrowDown", T3.indexOf("f")],
    ["⌃N", "Control+n", T3.indexOf("f")],
    ["↑", "ArrowUp", T3.indexOf("b")],
    ["⌃P", "Control+p", T3.indexOf("b")],
  ];
  for (const [label, key, expected] of cases) {
    test(label + "：从 c、dd 两格矩形（head 在 dd）折叠后按既有语义移动，落点不在管道符旁、文档不变", async ({ page }) => {
      await openDoc(page, T3);
      await place(page, c, dd + 1);
      await page.keyboard.press(key);
      const s = await snap(page);
      expect(s.doc).toBe(T3);
      expect([s.anchor, s.head]).toEqual([expected, expected]);
      expect(s.selected).toEqual([]);
    });
  }
  test("反向矩形（head 在 c）：→ 折叠到 c 内容右缘、← 折叠到 c 内容起点", async ({ page }) => {
    await openDoc(page, T3);
    await place(page, dd + 2, c);
    await page.keyboard.press("ArrowRight");
    expect((await snap(page)).head).toBe(c + 1);
    await place(page, dd + 2, c + 1);
    await page.keyboard.press("ArrowLeft");
    expect((await snap(page)).head).toBe(c);
  });
});


test.describe("指针（tasks 5.1）", () => {
  const PD = ["一段普通文字。", "", "| 名称 | 数量 | 备注 |", "| --- | --- | --- |", "| cx | **粗** | 甲 |", "|  | 3 | 乙 |", ""].join("\n");
  const cell = (page: Page, row: number, col: number) => page.locator(".cm-lp-table-row").nth(row).locator(".cm-lp-table-cell").nth(col);
  async function center(page: Page, row: number, col: number): Promise<{ x: number; y: number }> {
    const b = await cell(page, row, col).boundingBox();
    if (!b) throw new Error("cell 不可见");
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }

  test("拖选跨 cell：按住期间即整格着色、无整窗带；松开后不进语法包裹外扩（端点不变）、文档不变", async ({ page }) => {
    await openDoc(page, PD);
    const a = await center(page, 1, 0);
    // 终点落在 **粗** 格右缘内侧：区间完整覆盖「粗」的渲染文本——线性选区在这里会被外扩到 `**` 之外
    const bb = await cell(page, 1, 1).boundingBox();
    if (!bb) throw new Error("cell 不可见");
    const b = { x: bb.x + bb.width - 3, y: a.y };
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 6, a.y);
    const during = await snap(page);
    expect(during.selected).toEqual(["0:1:0", "0:1:1"]);
    expect(geometryProblems(during)).toEqual([]);
    await page.mouse.up();
    const after = await snap(page);
    expect(after.selected).toEqual(["0:1:0", "0:1:1"]);
    expect([after.anchor, after.head]).toEqual([during.anchor, during.head]);
    expect(after.doc).toBe(PD);
  });

  test("⇧ 点击跨 cell 成矩形：两格整格着色", async ({ page }) => {
    await openDoc(page, PD);
    const a = await center(page, 1, 0);
    const b = await center(page, 2, 2);
    await page.mouse.click(a.x, a.y);
    await page.keyboard.down("Shift");
    await page.mouse.click(b.x, b.y);
    await page.keyboard.up("Shift");
    const s = await snap(page);
    expect(s.selected).toEqual(["0:1:0", "0:1:1", "0:1:2", "0:2:0", "0:2:1", "0:2:2"]);
    expect(geometryProblems(s)).toEqual([]);
  });

  test("cell 内三击只选中该 cell 的内容（不选整行源码）；随后键入只替换这一格", async ({ page }) => {
    await openDoc(page, PD);
    const a = await center(page, 1, 0);
    await page.mouse.click(a.x, a.y, { clickCount: 3 });
    const s = await snap(page);
    const cx = PD.indexOf("cx");
    expect([Math.min(s.anchor, s.head), Math.max(s.anchor, s.head)]).toEqual([cx, cx + 2]);
    expect(s.selected).toEqual([]);
    await page.keyboard.type("Q");
    expect((await snap(page)).doc).toBe(PD.replace("| cx |", "| Q |"));
  });

  test("空 cell 内三击：落在空 cell 落点（不选整行）", async ({ page }) => {
    await openDoc(page, PD);
    const e = await center(page, 2, 0);
    await page.mouse.click(e.x, e.y, { clickCount: 3 });
    const s = await snap(page);
    const landing = PD.indexOf("|  | 3") + 2;
    expect([s.anchor, s.head]).toEqual([landing, landing]);
  });

  test("空 cell 内单击：折叠光标落在空 cell 落点、随后键入进这一格；非空 cell 单击照旧落格内（对照）", async ({ page }) => {
    await openDoc(page, PD);
    const e = await center(page, 2, 0);
    await page.mouse.click(e.x, e.y);
    let s = await snap(page);
    const landing = PD.indexOf("|  | 3") + 2;
    expect([s.anchor, s.head]).toEqual([landing, landing]);
    expect(s.selected).toEqual([]);
    await page.keyboard.type("Q");
    expect((await snap(page)).doc).toBe(PD.replace("|  | 3", "| Q | 3"));
    // 对照：非空 cell 单击照旧在格内放一个折叠光标（不选中整表、不落空 cell）
    await openDoc(page, PD);
    const c = await center(page, 1, 0);
    await page.mouse.click(c.x, c.y);
    s = await snap(page);
    const cx = PD.indexOf("cx");
    expect(s.anchor).toBe(s.head);
    // 落点在该 cell 的 slot 闭区间内（| cx | 的 slot 是 [cx-1, cx+3)，含行尾管道边界）；
    // 对照判据只要求「非空 cell 单击放折叠光标、不选整表」，不要求落在某个字素上。
    expect(s.anchor).toBeGreaterThanOrEqual(cx - 1);
    expect(s.anchor).toBeLessThanOrEqual(cx + 3);
    expect(s.selected).toEqual([]);
    expect(s.doc).toBe(PD);
  });

  // 评审 r1-delta4 R5-P2-1：空 cell 上的按下曾被整个接管（preventDefault + 落折叠光标），从空 cell 起拖选与 ⇧ 点击空 cell
  // 都被吃成一个折叠光标。合同：「键盘与指针」段——单击落点在松开时补正，拖选与 ⇧ 点击照常成 cell 矩形。
  test("从空 cell 起拖选到相邻格：形成两格矩形（不被空 cell 单击落点吃掉）；文档不变", async ({ page }) => {
    await openDoc(page, PD);
    const e = await center(page, 2, 0);
    const n = await center(page, 2, 1);
    await page.mouse.move(e.x, e.y);
    await page.mouse.down();
    await page.mouse.move((e.x + n.x) / 2, e.y, { steps: 4 });
    await page.mouse.move(n.x, n.y, { steps: 4 });
    await page.mouse.up();
    const s = await snap(page);
    expect(s.selected).toEqual(["0:2:0", "0:2:1"]);
    expect(s.doc).toBe(PD);
    expect(geometryProblems(s)).toEqual([]);
  });

  test("⇧ 点击空 cell：从原 anchor（cx 格内）扩选成两行一列矩形，anchor 不丢；文档不变", async ({ page }) => {
    await openDoc(page, PD);
    const c = await center(page, 1, 0);
    await page.mouse.click(c.x, c.y);
    const anchor = (await snap(page)).anchor;
    const cx = PD.indexOf("cx");
    expect(anchor).toBeGreaterThanOrEqual(cx - 1);
    expect(anchor).toBeLessThanOrEqual(cx + 3);
    const e = await center(page, 2, 0);
    await page.keyboard.down("Shift");
    await page.mouse.click(e.x, e.y);
    await page.keyboard.up("Shift");
    const s = await snap(page);
    expect(s.anchor).toBe(anchor);
    expect(s.selected).toEqual(["0:1:0", "0:2:0"]);
    expect(s.doc).toBe(PD);
  });
});


test.describe("指针（tasks 5.1）外扩门控", () => {
  const PD = ["一段普通文字。", "", "| 名称 | 数量 | 备注 |", "| --- | --- | --- |", "| cx | **粗** | 甲 |", "|  | 3 | 乙 |", ""].join("\n");
  test("松开时选区是 cell 矩形（head 恰在「粗」之后、隐藏 ** 之前）：mouseup 不做语法包裹外扩；同一格内线性选区照常外扩", async ({ page }) => {
    await openDoc(page, PD);
    const cx = PD.indexOf("cx");
    const cu = PD.indexOf("粗");
    const fire = () => page.evaluate(() => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.contentDOM.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
    });
    await place(page, cx, cu + 1);
    await fire();
    let s = await snap(page);
    expect([s.anchor, s.head]).toEqual([cx, cu + 1]);
    // 对照：同一格内完整覆盖「粗」的线性选区照常外扩到 ** 之外（区分度）
    await place(page, cu, cu + 1);
    await fire();
    s = await snap(page);
    expect([s.anchor, s.head]).toEqual([cu - 2, cu + 3]);
  });
});


test.describe("消费者清单回补（tasks 6.0）", () => {
  test("矩形覆盖含行内公式的 cell：公式不显露源码、cell 盒逐值不变；cell 内线性选区覆盖公式时照旧显露", async ({ page }) => {
    const MD = ["| 名称 | 值 |", "| --- | --- |", "| 甲 | $x+1$ |", "| 乙 | 二 |", ""].join("\n");
    await openDoc(page, MD);
    const boxes = () => page.evaluate(() => [...document.querySelectorAll(".cm-lp-table-cell")].map((c) => { const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(","); }));
    const rawShown = () => page.evaluate(() => (document.querySelector(".cm-lp-table") as HTMLElement).innerText.includes("$x+1$"));
    await place(page, MD.indexOf("乙"));
    const before = await boxes();
    expect(await rawShown()).toBe(false);
    await place(page, MD.indexOf("甲"), MD.indexOf("二") + 1);
    expect((await snap(page)).selected.length).toBe(4);
    expect(await rawShown()).toBe(false);
    expect(await boxes()).toEqual(before);
    await place(page, MD.indexOf("$x"), MD.indexOf("1$") + 2);
    expect(await rawShown()).toBe(true);
  });
});


// --- 第 6 组：编辑入口 -------------------------------------------------------------------------------
const T4b = "| a | b |\n| --- | --- |\n| c | d |\n| e | f |\n";
const notice = (page: Page, re: RegExp) => expect(page.getByText(re).first()).toBeVisible();

async function clip(page: Page, type: "paste" | "copy" | "cut", data: Record<string, string> = {}, image = false): Promise<{ prevented: boolean; out: Record<string, string> }> {
  return page.evaluate(([type, data, image]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    const dt = new DataTransfer();
    for (const [k, v] of Object.entries(data as Record<string, string>)) dt.setData(k, v);
    if (image) dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "x.png", { type: "image/png" }));
    const event = new ClipboardEvent(type as string, { bubbles: true, cancelable: true, clipboardData: dt });
    view.contentDOM.dispatchEvent(event);
    return { prevented: event.defaultPrevented, out: { plain: dt.getData("text/plain"), html: dt.getData("text/html") } };
  }, [type, data, image] as const);
}

async function beforeInput(page: Page, inputType: string, data: string | null = null): Promise<boolean> {
  return page.evaluate(([inputType, data]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    const event = new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: inputType as string, data: data as string | null });
    view.contentDOM.dispatchEvent(event);
    return event.defaultPrevented;
  }, [inputType, data] as const);
}

test.describe("cell 矩形上的编辑入口（tasks 6.1 / 6.1a / 6.6）", () => {
  test("键入进左上格、其余格清空（反向选区 f → c）；一次撤销恢复原文与两行两列整格着色、一次重做恢复键入后", async ({ page }) => {
    await openDoc(page, T4b);
    await place(page, T4b.indexOf("f") + 1, T4b.indexOf("c"));
    await page.keyboard.type("Q");
    let s = await snap(page);
    expect(s.doc).toBe("| a | b |\n| --- | --- |\n| Q |  |\n|  |  |\n");
    expect([s.anchor, s.head]).toEqual([s.doc.indexOf("Q") + 1, s.doc.indexOf("Q") + 1]);
    await page.keyboard.press("Meta+z");
    s = await snap(page);
    expect(s.doc).toBe(T4b);
    expect(s.selected).toEqual(["0:1:0", "0:1:1", "0:2:0", "0:2:1"]);
    await page.keyboard.press("Meta+Shift+z");
    s = await snap(page);
    expect(s.doc).toBe("| a | b |\n| --- | --- |\n| Q |  |\n|  |  |\n");
    // 重做落在编辑留下的光标上（评审 r1-delta），不是 CM 把编辑前的矩形映射回来的两格选区
    expect([s.anchor, s.head]).toEqual([s.doc.indexOf("Q") + 1, s.doc.indexOf("Q") + 1]);
    expect(s.selected).toEqual([]);
  });

  for (const key of ["Backspace", "Delete"]) {
    test(key + " 清空四格、保留结构、四格仍整格着色；一次撤销还原", async ({ page }) => {
      await openDoc(page, T4b);
      await place(page, T4b.indexOf("c"), T4b.indexOf("f") + 1);
      await page.keyboard.press(key);
      const s = await snap(page);
      expect(s.doc).toBe("| a | b |\n| --- | --- |\n|  |  |\n|  |  |\n");
      expect(s.selected).toEqual(["0:1:0", "0:1:1", "0:2:0", "0:2:1"]);
      await page.keyboard.press("Meta+z");
      expect((await snap(page)).doc).toBe(T4b);
    });
  }

  test("Enter 只消费；拼写替换等未列出的原生输入被消费、不改文档、给一句说明", async ({ page }) => {
    await openDoc(page, T4b);
    await place(page, T4b.indexOf("c"), T4b.indexOf("d") + 1);
    await page.keyboard.press("Enter");
    expect((await snap(page)).doc).toBe(T4b);
    expect(await beforeInput(page, "insertReplacementText", "zz")).toBe(true);
    expect(await beforeInput(page, "formatBold")).toBe(true);
    const s = await snap(page);
    expect(s.doc).toBe(T4b);
    expect(s.selected).toEqual(["0:1:0", "0:1:1"]);
    await notice(page, /不能作用在选中的表格格子上|can't be applied to the selected table cells/);
  });

  test("事务层兜底：不带矩形编辑标记、碰表的 dispatch 被拒收（用户事件给说明）；只改表外段落的照常落地；撤销放行", async ({ page }) => {
    const DOC2 = "前文一句。\n\n" + T4b + "\n后文 一句。\n";
    await openDoc(page, DOC2);
    await place(page, DOC2.indexOf("c"), DOC2.indexOf("d") + 1);
    const tryDispatch = (from: number, to: number, insert: string, userEvent?: string) => page.evaluate(([from, to, insert, userEvent]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.dispatch({ changes: { from, to, insert }, ...(userEvent ? { userEvent } : {}) });
    }, [from, to, insert, userEvent] as const);
    await tryDispatch(DOC2.indexOf("c"), DOC2.indexOf("d") + 1, "", "delete.selection");
    expect((await snap(page)).doc).toBe(DOC2);
    await notice(page, /不能作用在选中的表格格子上|can't be applied/);
    const later = DOC2.indexOf("后文") + 2;
    await tryDispatch(later, later, "Z");
    expect((await snap(page)).doc).toBe(DOC2.replace("后文 ", "后文Z "));
    await page.keyboard.press("Meta+z");
    expect((await snap(page)).doc).toBe(DOC2);
  });

  test("只读会话（vault 外）：可选可复制、整格着色；键入 / Delete / 粘贴都不改文档", async ({ page }) => {
    const EXT = "/Users/alex/lumir-external-vault/notes/tsel-ro.md";
    await stubTauri(page, { root: "/mock/vault", vault_id: "v1", files: { [PATH]: "x\n" }, entries: [{ path: PATH, name: PATH, kind: "file", size: 2, mtime_ms: 0 }], externalFiles: { [EXT]: T4b } });
    await page.goto("/");
    await page.locator('.ft-row[title="' + PATH + '"]').click();
    await expect(page.locator(".modeline-path")).toHaveText(PATH);
    await page.locator(".cm-content").click();
    await page.keyboard.press("Meta+p");
    await expect(page.locator(".lumir-qo")).toBeVisible();
    await page.keyboard.type(EXT);
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => document.querySelectorAll(".cm-lp-table").length)).toBeGreaterThan(0);
    await place(page, T4b.indexOf("c"), T4b.indexOf("d") + 1);
    expect((await snap(page)).selected).toEqual(["0:1:0", "0:1:1"]);
    const copied = await clip(page, "copy");
    expect(copied.out.plain).toBe("c\td");
    await page.keyboard.type("Q");
    await page.keyboard.press("Delete");
    await clip(page, "paste", { "text/plain": "zz" });
    expect((await snap(page)).doc).toBe(T4b);
  });
});

test.describe("拖放与 cell 内输入（tasks 6.1b / 6.1e / 6.2）", () => {
  test("矩形上的 dragstart 被阻止；拖进 grid cell 的文字按 cell 内粘贴口径（压平换行、转义管道符）", async ({ page }) => {
    await openDoc(page, T4b);
    await place(page, T4b.indexOf("c"), T4b.indexOf("d") + 1);
    const blocked = await page.evaluate(() => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const event = new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
      view.contentDOM.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(blocked).toBe(true);
    expect((await snap(page)).doc).toBe(T4b);
    await place(page, T4b.indexOf("a"));
    const e = await page.locator(".cm-lp-table-row").nth(2).locator(".cm-lp-table-cell").nth(0).boundingBox();
    await page.evaluate(([x, y]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const dt = new DataTransfer();
      dt.setData("text/plain", "x\ny|z");
      view.contentDOM.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    }, [e!.x + e!.width - 4, e!.y + e!.height / 2] as const);
    const doc = (await snap(page)).doc;
    // 落点取坐标（在 e 与对齐空白之间的哪一位由引擎决定）；判据是结构：仍是两格、拖入的文字压平并转义后落在第一格、f 不动
    expect(doc.split("\n")[3]).toMatch(/^\| ?(e ?x y\\\|z|x y\\\|z ?e) ?\| f \|$/);
  });

  const BARE = "a | b\n--- | ---\nc | d\n";
  for (const [label, at, key] of [["Backspace", 1, "Backspace"], ["⌃H", 1, "Control+h"], ["Delete", 0, "Delete"], ["⌃D", 0, "Control+d"]] as const) {
    test("无首尾竖线表：折叠光标 " + label + " 删空首格 → 只给这一行补行首竖线，d 留在第二列", async ({ page }) => {
      await openDoc(page, BARE);
      await place(page, BARE.indexOf("c") + at);
      await page.keyboard.press(key);
      const s = await snap(page);
      expect(s.doc).toBe("a | b\n--- | ---\n|  | d\n");
      await page.keyboard.press("Meta+z");
      expect((await snap(page)).doc).toBe(BARE);
    });
  }

  test("cell 里键入 | 写成 \\|；先键入 \\ 再键入 | 只得到 \\|（按结果源码判）", async ({ page }) => {
    const T2b = "| a | b |\n| --- | --- |\n| c | d |\n";
    await openDoc(page, T2b);
    await place(page, T2b.indexOf("c") + 1);
    await page.keyboard.type("|");
    expect((await snap(page)).doc).toBe(T2b.replace("| c |", "| c\\| |"));
    await page.keyboard.type("\\|");
    expect((await snap(page)).doc).toBe(T2b.replace("| c |", "| c\\|\\| |"));
  });
});

test.describe("粘贴 / 复制 / 剪切（tasks 6.3 / 6.4）", () => {
  test("矩形上粘贴：一个格的值写进每格；TSV 块从左上角写；块比矩形大整次拒绝并写明两边行列数；URL 当作格值", async ({ page }) => {
    await openDoc(page, T4b);
    const cd = [T4b.indexOf("c"), T4b.indexOf("d") + 1] as const;
    await place(page, ...cd);
    await clip(page, "paste", { "text/plain": "x|y" });
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| x\\|y | x\\|y |\n| e | f |\n");
    await page.keyboard.press("Meta+z");
    await place(page, T4b.indexOf("c"), T4b.indexOf("f") + 1);
    await clip(page, "paste", { "text/plain": "1\t2\n3\t4" });
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n");
    await page.keyboard.press("Meta+z");
    expect((await snap(page)).doc).toBe(T4b);
    await place(page, ...cd);
    await clip(page, "paste", { "text/plain": "1\t2\n3\t4" });
    expect((await snap(page)).doc).toBe(T4b);
    await notice(page, /2 行 × 2 列.*1 行 × 2 列|2 × 2 cells.*1 × 2/);
    await place(page, ...cd);
    await clip(page, "paste", { "text/plain": "https://example.com/p" });
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| https://example.com/p | https://example.com/p |\n| e | f |\n");
  });

  test("矩形上粘贴 HTML 表格按表格取格；粘贴图片整次拒绝、不改文档并给说明", async ({ page }) => {
    await openDoc(page, T4b);
    await place(page, T4b.indexOf("c"), T4b.indexOf("f") + 1);
    await clip(page, "paste", { "text/html": "<table><tr><td>1</td><td><b>2</b></td></tr><tr><td>3</td><td>4</td></tr></table>", "text/plain": "1 2 3 4" });
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n");
    await page.keyboard.press("Meta+z");
    await place(page, T4b.indexOf("c"), T4b.indexOf("d") + 1);
    const r = await clip(page, "paste", {}, true);
    expect(r.prevented).toBe(true);
    expect((await snap(page)).doc).toBe(T4b);
    await notice(page, /格子里放不了图片|images can't go into table cells/);
  });

  test("cell 内粘贴：多行压平；TSV 块从本格起整格覆盖；超出表格整次拒绝", async ({ page }) => {
    const T2b = "| a | b |\n| --- | --- |\n| c | d |\n";
    await openDoc(page, T2b);
    await place(page, T2b.indexOf("c") + 1);
    await clip(page, "paste", { "text/plain": "x\ny" });
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| cx y | d |\n");
    await page.keyboard.press("Meta+z");
    await place(page, T2b.indexOf("c") + 1);
    await clip(page, "paste", { "text/plain": "1\t2" });
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |\n");
    await page.keyboard.press("Meta+z");
    await place(page, T2b.indexOf("c") + 1);
    await clip(page, "paste", { "text/plain": "1\t2\t3" });
    expect((await snap(page)).doc).toBe(T2b);
    await notice(page, /1 行 × 3 列.*1 行 × 2 列|1 × 3 cells.*1 × 2/);
  });

  test("复制矩形得 TSV 与同形 <table>；剪切同一剪贴板内容并与 Delete 同一文档结果、一次撤销还原", async ({ page }) => {
    const DOCC = "| a | b |\n| --- | --- |\n| c\\| | d |\n";
    await openDoc(page, DOCC);
    await place(page, DOCC.indexOf("a"), DOCC.indexOf("d") + 1);
    const copied = await clip(page, "copy");
    expect(copied.prevented).toBe(true);
    expect(copied.out.plain).toBe("a\tb\nc|\td");
    expect(copied.out.html).toBe("<table><tr><td>a</td><td>b</td></tr><tr><td>c|</td><td>d</td></tr></table>");
    const cut = await clip(page, "cut");
    expect(cut.out).toEqual(copied.out);
    expect((await snap(page)).doc).toBe("|  |  |\n| --- | --- |\n|  |  |\n");
    await page.keyboard.press("Meta+z");
    expect((await snap(page)).doc).toBe(DOCC);
  });
});

test.describe("IME 收拢（tasks 6.5，主路径；待原生终判）", () => {
  test("矩形上 compositionstart：先收拢为两格清空、光标在左上格内容起点；以空串结束则撤回收拢", async ({ page }) => {
    await openDoc(page, T4b);
    await place(page, T4b.indexOf("c"), T4b.indexOf("d") + 1);
    await page.evaluate(() => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    });
    let s = await snap(page);
    expect(s.doc).toBe("| a | b |\n| --- | --- |\n|  |  |\n| e | f |\n");
    const landing = s.doc.indexOf("|  |  |") + 2;
    expect([s.anchor, s.head]).toEqual([landing, landing]);
    await page.evaluate(() => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    });
    await page.waitForTimeout(60);
    s = await snap(page);
    expect(s.doc).toBe(T4b);
    expect(s.selected).toEqual(["0:1:0", "0:1:1"]);
  });
});


// --- 评审 r1 的回补（P2-2 / P2-4 / P3-2 / P3-3）-------------------------------------------------------
test.describe("评审 r1 回补", () => {
  test("P2-2（裁定 B）：cell 里的 \\| 渲染为一个可见的 |、是一个 caret 步长；折叠光标在它后面 Backspace / 前面 Delete 删掉整个 \\| 序列", async ({ page }) => {
    const ESC = "| a | b |\n| --- | --- |\n| x\\|y | d |\n";
    await openDoc(page, ESC);
    const shown = await page.locator(".cm-lp-table-row").nth(1).locator(".cm-lp-table-cell").nth(0).innerText();
    expect(shown.trim()).toBe("x|y");
    const pipe = ESC.indexOf("\\|");
    // 一个 caret 步长：从反斜杠之前按一次 → 落到管道符之后，中间不停靠
    await place(page, pipe);
    await page.keyboard.press("ArrowRight");
    expect((await snap(page)).head).toBe(pipe + 2);
    await page.keyboard.press("ArrowLeft");
    expect((await snap(page)).head).toBe(pipe);
    await place(page, pipe + 2);
    await page.keyboard.press("Backspace");
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| xy | d |\n");
    await page.keyboard.press("Meta+z");
    await place(page, pipe);
    await page.keyboard.press("Delete");
    expect((await snap(page)).doc).toBe("| a | b |\n| --- | --- |\n| xy | d |\n");
  });

  test("P2-4：完整包住整张表的选区 Delete 删掉整张表源码；文档以表格开头 / 结尾时 ⌘A 后键入 Q 得 Q", async ({ page }) => {
    const WRAP = "上方段落。\n\n| a | b |\n| --- | --- |\n| c | d |\n\n下方段落。\n";
    await openDoc(page, WRAP);
    await place(page, WRAP.indexOf("方段落") , WRAP.lastIndexOf("方段落"));
    await page.keyboard.press("Delete");
    expect((await snap(page)).doc).toBe("上方段落。\n");
    const EDGE = "| a | b |\n| --- | --- |\n| c | d |\n";
    await openDoc(page, EDGE);
    await place(page, EDGE.indexOf("c"));
    await page.keyboard.press("Meta+a");
    await page.keyboard.type("Q");
    expect((await snap(page)).doc).toBe("Q");
  });

  test("P2-4 / P3-3：矩形在场时拖进被选中的格不改文档；拖进矩形之外的格按 cell 内粘贴口径写入", async ({ page }) => {
    await openDoc(page, T4b);
    await place(page, T4b.indexOf("c"), T4b.indexOf("d") + 1);
    const dropAt = async (row: number, col: number, text: string) => {
      const b = await page.locator(".cm-lp-table-row").nth(row).locator(".cm-lp-table-cell").nth(col).boundingBox();
      await page.evaluate(([x, y, text]) => {
        const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
        const dt = new DataTransfer();
        dt.setData("text/plain", text as string);
        view.contentDOM.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x as number, clientY: y as number }));
      }, [b!.x + b!.width / 2, b!.y + b!.height / 2, text] as const);
    };
    await dropAt(1, 0, "zz");
    expect((await snap(page)).doc).toBe(T4b);
    await notice(page, /不能作用在选中的表格格子上|can't be applied/);
    await dropAt(2, 1, "k|m");
    const line = (await snap(page)).doc.split("\n")[3];
    expect(line).toMatch(/^\| e \| ?(f ?k\\\|m|k\\\|m ?f) ?\|$/);
  });

  test("P2-4：从段落选进表格（整行吸附）后 Enter / Shift-Enter 只消费：文档与形状不变", async ({ page }) => {
    const MIX = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n";
    await openDoc(page, MIX);
    await place(page, MIX.indexOf("乙"), MIX.indexOf("c") + 1);
    const before = await snap(page);
    expect(before.selected.length).toBe(4);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Shift+Enter");
    const after = await snap(page);
    expect(after.doc).toBe(MIX);
    expect([after.anchor, after.head]).toEqual([before.anchor, before.head]);
    expect(after.selected).toEqual(before.selected);
  });

  test("P3-2：无首尾竖线表一格内的 ⌘X / 粘贴纯空白 / 拖走首格文字都过同一结构校验与逐行补竖线（d 留在第二列）", async ({ page }) => {
    const BARE = "段落。\n\na | b\n--- | ---\nc | d\n";
    await openDoc(page, BARE);
    const c = BARE.indexOf("c |");
    await place(page, c, c + 1);
    const cut = await clip(page, "cut");
    expect(cut.out.plain).toBe("c");
    expect((await snap(page)).doc).toBe(BARE.replace("c | d", "|  | d"));
    await page.keyboard.press("Meta+z");
    expect((await snap(page)).doc).toBe(BARE);
    await place(page, c, c + 1);
    await clip(page, "paste", { "text/plain": " " });
    expect((await snap(page)).doc.split("\n")[4]).toMatch(/^\|\s+\| d$/);
    await page.keyboard.press("Meta+z");
    await place(page, c, c + 1);
    const para = await page.locator(".cm-line").first().boundingBox();
    await page.evaluate(([x, y]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const dt = new DataTransfer();
      view.contentDOM.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
      dt.setData("text/plain", "c");
      view.contentDOM.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x as number, clientY: y as number }));
    }, [para!.x + para!.width - 2, para!.y + para!.height / 2] as const);
    const lines = (await snap(page)).doc.split("\n");
    expect(lines[0]).toContain("c");
    expect(lines[4]).toBe("|  | d");
  });
});


test.describe("从对齐空白起步的扩选（2026-12-10 真机 266c T4 现场）", () => {
  test("引用里的表：点进数据行 → ⌃A → ⇧→ ×3 → 键入 Q 得 > | Q |  |（不吃对齐空格）；顶层表 ⌃A → ⇧→ ×1 → Q 得 | Q | d |", async ({ page }) => {
    const DOC3 = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n";
    await openDoc(page, DOC3);
    const clickRow = async (nth: number) => {
      const b = await page.locator(".cm-lp-table").nth(nth).boundingBox();
      await page.mouse.click(b!.x + b!.width * 0.3, b!.y + b!.height * 0.75);
      await page.waitForTimeout(80);
    };
    await clickRow(1);
    await page.keyboard.press("Control+a");
    const heads: number[] = [];
    for (let i = 0; i < 3; i++) { await page.keyboard.press("Shift+ArrowRight"); heads.push((await snap(page)).head); }
    const qc = DOC3.indexOf("qc");
    expect(heads).toEqual([qc + 1, qc + 2, DOC3.indexOf("qd")]);
    expect((await snap(page)).anchor).toBe(qc);
    await page.keyboard.type("Q");
    expect((await snap(page)).doc.split("\n")[8]).toBe("> | Q |  |");
    await page.keyboard.press("Meta+z");
    expect((await snap(page)).doc).toBe(DOC3);
    await clickRow(0);
    await page.keyboard.press("Control+a");
    // c 只有一个字：第一次 ⇧→ 选中 c 本身（不是 c 前面的对齐空格）
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.type("Q");
    expect((await snap(page)).doc.split("\n")[4]).toBe("| Q | d |");
  });
});

