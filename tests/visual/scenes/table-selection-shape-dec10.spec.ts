// 选区形状的绘制合同（ADR 0009；change propose-table-selection-shape-dec09 tasks 3.1–3.5）。
//
// 合同：editor-live-preview「选区形状：线性范围与 cell 矩形」的绘制合同段 + 「live preview 装饰层」的选区
// 可见范围段（design.md §6 的 P1–P7）。chromium 与真机同款 UA 的 WebKit 跑结构层（读 DOM 盒子）；像素层归
// 真机场景截图取色（M285 已证明 chromium 像素层对选区呈现是假绿）。
//
// 期望的 cell 集合由 Node 侧对同一份源码跑**同一个形状函数**得到（P3 的口径就是「被整格着色的 cell 集合 =
// 形状函数给出的集合」——形状函数本身的独立对账在 tests/unit/selection-shape.test.ts，那里期望值由生成器自算）。
import { expect, test, type Page } from "@playwright/test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { selectionShape, shapeCoveredCells } from "../../../src/selection-shape";
import { gridTablesInRange } from "../../../src/cell-geometry";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/选区形状：线性范围与 cell 矩形
// Guards: openspec:editor-live-preview/cell 矩形选区上的编辑
// Guards: openspec:editor-live-preview/live preview 装饰层
// Guards: adr:0009

const PATH = "shape.md";

async function openDoc(page: Page, doc: string, theme: "light" | "dark" | "eink" = "light"): Promise<void> {
  await stubTauri(page, { root: "/mock/vault", vault_id: "v1", files: { [PATH]: doc }, entries: [{ path: PATH, name: PATH, kind: "file", size: doc.length, mtime_ms: 0 }], config: { theme } });
  await page.goto("/");
  await page.locator('.ft-row[title="' + PATH + '"]').click();
  await expectCurrentDoc(page, PATH);
  await expect.poll(() => page.evaluate(() => document.querySelectorAll(".cm-lp-table").length)).toBeGreaterThan(0);
}

function nodeState(doc: string): EditorState {
  const st = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })] });
  ensureSyntaxTree(st, doc.length, 5000);
  return st.update({}).state;
}

/** Node 侧期望：被整格着色的 cell（"表序:行:列"）——形状覆盖的 cell + 被线性完整包住的表的全部 cell。 */
function expectedCells(st: EditorState, anchor: number, head: number): string[] {
  const s = st.update({ selection: EditorSelection.single(anchor, head) }).state;
  const shape = selectionShape(s);
  const tables = gridTablesInRange(s, 0, s.doc.length);
  const order = (from: number) => tables.findIndex((t) => t.from === from);
  const out = new Set<string>();
  for (const c of shapeCoveredCells(shape)) out.add(order(c.table.from) + ":" + c.row + ":" + c.col);
  const linear = shape.kind === "linear" ? [{ from: shape.from, to: shape.to }] : shape.kind === "combo" ? shape.linear : [];
  for (const r of linear) for (const t of tables) if (r.from < r.to && r.from <= t.from && r.to >= t.to) {
    t.rows.forEach((row, ri) => row.slots.forEach((_, ci) => out.add(order(t.from) + ":" + ri + ":" + ci)));
  }
  return [...out].sort();
}

interface Reading {
  selected: string[];
  bands: { x: number; y: number; w: number; h: number }[];
  tableRows: { top: number; bottom: number; left: number; right: number }[];
  lineH: number;
  cursorShown: boolean;
  wrongBg: string[];
}

/** 页面读数：整格着色的 cell、选区带矩形、表格行盒、光标层是否可见、着色 cell 的底色是否 = --sel-band。 */
async function select(page: Page, anchor: number, head: number): Promise<Reading> {
  return page.evaluate(async ([a, h]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: a, head: h } });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => requestAnimationFrame(r));
    const tables = [...document.querySelectorAll(".cm-lp-table")];
    const selected: string[] = [];
    const wrongBg: string[] = [];
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--sel-band)";
    document.body.appendChild(probe);
    const band = getComputedStyle(probe).backgroundColor;
    probe.remove();
    tables.forEach((t, ti) => {
      [...t.querySelectorAll(".cm-lp-table-row")].forEach((row, ri) => {
        row.querySelectorAll(".cm-lp-table-cell").forEach((cell) => {
          if (!cell.classList.contains("cm-lp-table-cell-selected")) return;
          const key = ti + ":" + ri + ":" + (Number(cell.getAttribute("aria-colindex")) - 1);
          selected.push(key);
          if (getComputedStyle(cell).backgroundColor !== band) wrongBg.push(key);
        });
      });
    });
    const bands = [...document.querySelectorAll(".cm-selectionLayer .cm-selectionBackground")].map((b) => {
      const r = b.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const tableRows = [...document.querySelectorAll(".cm-lp-table-row")].map((r) => {
      const b = r.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
    });
    const cursor = document.querySelector(".cm-cursorLayer") as HTMLElement | null;
    return { selected: selected.sort(), bands, tableRows, lineH: view.defaultLineHeight, cursorShown: cursor !== null && getComputedStyle(cursor).display !== "none", wrongBg };
  }, [anchor, head] as const);
}

/** P1 / P2 的几何判据：表格行上没有任何线性选中带；单条带高不超过两倍行高（整窗带 = 33,554,428 px）。 */
function geometryProblems(r: Reading): string[] {
  const out: string[] = [];
  for (const b of r.bands) {
    if (b.h > r.lineH * 2.5) out.push("带高 " + b.h);
    for (const row of r.tableRows) {
      const overlapY = Math.min(b.y + b.h, row.bottom) - Math.max(b.y, row.top);
      const overlapX = Math.min(b.x + b.w, row.right) - Math.max(b.x, row.left);
      if (overlapY > 1 && overlapX > 1) out.push("表格行上有线性带 " + JSON.stringify(b));
    }
  }
  return out;
}

// --- 生成器 ---------------------------------------------------------------
interface Sample { id: string; doc: string; points: number[]; }

function genSample(prefix: string, head: string, columns: number, pad: boolean, outer: boolean, short: boolean): Sample {
  const sp = pad ? " " : "";
  const rowText = (vals: string[]) => prefix + (outer ? "|" : "") + vals.map((v) => sp + v + sp).join("|") + (outer ? "|" : "");
  const vals = (r: number, n = columns) => Array.from({ length: n }, (_, c) => (r === 1 && c === 1 ? "甲乙" : "v" + r + c));
  const lines = ["前文段落一句。", "", ...(head ? [head] : []), rowText(vals(0)), prefix + (outer ? "|" : "") + Array.from({ length: columns }, () => sp + "---" + sp).join("|") + (outer ? "|" : ""), rowText(vals(1)), rowText(vals(2, short ? columns - 1 : columns)), "", "后文段落一句。", ""];
  const doc = lines.join("\n");
  const points = new Set<number>();
  const lineStart = (i: number) => lines.slice(0, i).join("\n").length + (i > 0 ? 1 : 0);
  const base = 2 + (head ? 1 : 0);
  for (const li of [base, base + 2, base + 3]) {
    const from = lineStart(li);
    const text = lines[li];
    points.add(from);
    points.add(from + text.length);
    for (let i = 0; i < text.length; i++) if (text[i] === "|") { points.add(from + i); points.add(from + i + 1); }
    const v = text.indexOf("v");
    if (v >= 0) points.add(from + v + 1);
    const cj = text.indexOf("甲");
    if (cj >= 0) points.add(from + cj + 1);
  }
  points.add(lineStart(base + 1) + prefix.length + 2); // 分隔行中间
  points.add(3); // 前文段落中间
  points.add(doc.indexOf("后文") + 2);
  return { id: [prefix || "top", columns, pad ? "pad" : "flush", outer ? "outer" : "bare", short ? "short" : "full"].join("/"), doc, points: [...points].sort((a, b) => a - b) };
}

const SAMPLES: Sample[] = [];
for (const [prefix, head] of [["", ""], ["> ", ""], ["  ", "- 列表项"]] as const)
  for (const columns of [2, 3])
    for (const pad of [true, false])
      for (const outer of [true, false]) {
        if (head && !outer) continue;
        SAMPLES.push(genSample(prefix, head, columns, pad, outer, outer && columns === 3 && pad));
      }

test.describe("选区形状：绘制合同属性测试（P1–P4）", () => {
  // 各样本独占 page，文档、期望和统计量均在用例内创建；单跑和串行回退仍按声明顺序。
  if (process.env.LUMIR_VISUAL_LANE === "parallel") test.describe.configure({ mode: "parallel" });
  for (const sample of SAMPLES) {
    test("属性 " + sample.id, async ({ page }, info) => {
      test.setTimeout(240_000);
      // WebKit headless 的帧节奏慢约 5 倍：同一组样本在 webkit-realua 上隔一取一（两个方向仍都覆盖）
      const stride = info.project.name === "webkit-realua" ? 4 : 2;
      await openDoc(page, sample.doc);
      const st = nodeState(sample.doc);
      const problems: string[] = [];
      let pairs = 0;
      const pts = sample.points;
      for (let i = 0; i < pts.length; i++) for (let j = 0; j < pts.length; j++) {
        if (i === j || (i + j) % stride !== 0) continue; // 方向两种都覆盖：(i,j) 与 (j,i) 同余
        const [a, h] = [pts[i], pts[j]];
        pairs++;
        const r = await select(page, a, h);
        const want = expectedCells(st, a, h);
        const tag = sample.id + " [" + a + "," + h + "]";
        if (JSON.stringify(r.selected) !== JSON.stringify(want)) problems.push(tag + " P3 cell 集合 " + JSON.stringify(r.selected) + " ≠ " + JSON.stringify(want));
        if (r.wrongBg.length) problems.push(tag + " P4 底色 " + r.wrongBg.join(","));
        for (const g of geometryProblems(r)) problems.push(tag + " P1/P2 " + g);
        const cellular = want.length > 0 && selectionShape(st.update({ selection: EditorSelection.single(a, h) }).state).kind !== "linear";
        if (cellular && r.cursorShown) problems.push(tag + " 矩形形状下画了独立光标");
        if (problems.length > 12) break;
      }
      expect(problems, "样本 " + pairs + " 对").toEqual([]);
      expect(pairs).toBeGreaterThan(stride === 2 ? 40 : 20);
    });
  }
});

const BASE_DOC = ["# 合成", "", "一段普通文字。", "", "| 名称 | 数量 | 备注 |", "| --- | --- | --- |", "| cx | **粗** | 甲 |", "| 苹果 |  | 乙 |", "", "- 列表项", "", "> 引用一句", ""].join("\n");

test.describe("选区形状：2026-12-09 现场与绘制细则", () => {
  test("⇧→ ×3 的落点形态：两格整格着色、段落 / 列表 / 引用无选中带、无整窗带", async ({ page }) => {
    await openDoc(page, BASE_DOC);
    const c = BASE_DOC.indexOf("cx");
    const pipeRight = BASE_DOC.indexOf("| **粗**") + 1;
    const r = await select(page, c, pipeRight);
    expect(r.selected).toEqual(["0:1:0", "0:1:1"]);
    expect(r.bands).toEqual([]);
    expect(geometryProblems(r)).toEqual([]);
    expect(r.cursorShown).toBe(false);
  });

  test("3.2 矩形覆盖的 cell 不显露 cell 内源码：粗体标记保持隐藏、cell 盒逐值不变", async ({ page }) => {
    await openDoc(page, BASE_DOC);
    const boxes = () => page.evaluate(() => [...document.querySelectorAll(".cm-lp-table-cell")].map((c) => { const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(","); }));
    await select(page, BASE_DOC.indexOf("名称"), BASE_DOC.indexOf("名称"));
    const before = await boxes();
    const c = BASE_DOC.indexOf("cx");
    await select(page, c, BASE_DOC.indexOf("甲") + 1);
    expect(await page.locator(".cm-lp-table-row").nth(1).textContent()).not.toContain("**");
    expect(await boxes()).toEqual(before);
  });

  test("cell 内线性：只给字形着色、不越出 cell 盒、不整格着色", async ({ page }) => {
    await openDoc(page, BASE_DOC);
    const c = BASE_DOC.indexOf("cx");
    const r = await select(page, c, c + 2);
    expect(r.selected).toEqual([]);
    expect(r.bands).toEqual([]);
    const marks = await page.evaluate(() => [...document.querySelectorAll(".cm-lp-cell-text-selected")].map((m) => {
      const b = m.getBoundingClientRect();
      const cell = (m.closest(".cm-lp-table-cell") as HTMLElement).getBoundingClientRect();
      return { text: m.textContent, inside: b.left >= cell.left - 1 && b.right <= cell.right + 1 && b.top >= cell.top - 1 && b.bottom <= cell.bottom + 1 };
    }));
    expect(marks).toEqual([{ text: "cx", inside: true }]);
  });

  test("⌘A（文档以表格开头 / 结尾）：线性带不压表格行、全部 cell 整格着色、无整窗带", async ({ page }) => {
    const doc = "| a | b |\n| --- | --- |\n| c | d |\n\n中间段落。\n\n| e | f |\n| --- | --- |\n| g | h |";
    await openDoc(page, doc);
    const r = await select(page, 0, doc.length);
    expect(r.selected).toEqual(["0:0:0", "0:0:1", "0:1:0", "0:1:1", "1:0:0", "1:0:1", "1:1:0", "1:1:1"]);
    expect(geometryProblems(r)).toEqual([]);
    expect(r.bands.length).toBeGreaterThan(0);
  });

  for (const theme of ["light", "dark", "eink"] as const) {
    test("三主题：整格底色 = --sel-band（" + theme + "）", async ({ page }) => {
      await openDoc(page, BASE_DOC, theme);
      const c = BASE_DOC.indexOf("cx");
      const r = await select(page, c, BASE_DOC.indexOf("乙") + 1);
      expect(r.selected.length).toBe(6);
      expect(r.wrongBg).toEqual([]);
    });
  }

  test("P5 cell 盒在 无选区 / 矩形 / 按压期间 / 松开后 / 撤销后 逐值相同（含空 cell widget）", async ({ page }) => {
    await openDoc(page, BASE_DOC);
    const boxes = () => page.evaluate(() => [...document.querySelectorAll(".cm-lp-table-cell")].map((c) => { const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(","); }));
    const para = BASE_DOC.indexOf("普通");
    await select(page, para, para);
    const none = await boxes();
    const c = BASE_DOC.indexOf("cx");
    await select(page, c, BASE_DOC.indexOf("乙") + 1);
    const rect = await boxes();
    const from = await page.locator(".cm-lp-table-row").nth(1).locator(".cm-lp-table-cell").first().boundingBox();
    const to = await page.locator(".cm-lp-table-row").nth(2).locator(".cm-lp-table-cell").nth(2).boundingBox();
    await page.mouse.move(from!.x + 3, from!.y + from!.height / 2);
    await page.mouse.down();
    await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 6 });
    const pressing = await boxes();
    const pressingSelected = await page.locator(".cm-lp-table-cell-selected").count();
    await page.mouse.up();
    await page.waitForTimeout(80);
    const released = await boxes();
    await select(page, para, para);
    await page.keyboard.type("Z");
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    const undone = await boxes();
    expect({ rect, pressing, released, undone }).toEqual({ rect: none, pressing: none, released: none, undone: none });
    expect(pressingSelected).toBeGreaterThan(1);
  });

  test("3.4 摘录浮动钮：矩形形状上落在 head 格的盒子旁", async ({ page }) => {
    await openDoc(page, BASE_DOC);
    const c = BASE_DOC.indexOf("cx");
    const pipeRight = BASE_DOC.indexOf("| **粗**") + 1;
    await select(page, c, pipeRight);
    const btn = page.locator(".quote-gesture-btn");
    await expect(btn).toBeVisible({ timeout: 3000 });
    const cell = await page.locator(".cm-lp-table-row").nth(1).locator(".cm-lp-table-cell").nth(1).boundingBox();
    const b = await btn.boundingBox();
    expect(b!.x).toBeGreaterThan(cell!.x + cell!.width - 2);
    expect(b!.x).toBeLessThan(cell!.x + cell!.width + 40);
    expect(b!.y).toBeGreaterThan(cell!.y + cell!.height - 2);
    expect(b!.y).toBeLessThan(cell!.y + cell!.height + 40);
  });
});

// 3.5：钳过并归一的线性选区上执行剪切 / 拖动 / IME 起始 / ⌃D，每次之后每一根管道符逐字节保留；
// 拖拽松开后的归一不引起滚动。反向必红：关掉归一（src/selection-normalize.ts 的同事务与单独归一）后同一断言判红。
const NORM_DOC = "段落一。\n\n| x | hello |\n| --- | --- |\n\n段落二。\n";
const HE = NORM_DOC.indexOf("hello") + 2;
const ROW_END = NORM_DOC.indexOf("\n", HE);

const editorState = (page: Page) => page.evaluate(() => {
  const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
  const m = view.state.selection.main;
  return { doc: view.state.doc.toString() as string, anchor: m.anchor as number, head: m.head as number };
});
const pipeLines = (doc: string) => doc.split("\n").filter((l) => l.includes("|")).map((l) => l.replace(/[^|]/g, "").length);

async function clampedSelection(page: Page): Promise<void> {
  await page.evaluate(([a, h]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
  }, [HE, ROW_END] as const);
  await page.waitForTimeout(80);
}

test.describe("选区形状：钳后线性选区归一（tasks 3.5）", () => {
  test("行尾管道之后的 head 在同一事务里归一为「到这一格文字末尾」", async ({ page }) => {
    await openDoc(page, NORM_DOC);
    await clampedSelection(page);
    const st = await editorState(page);
    expect([st.anchor, st.head]).toEqual([HE, HE + 3]);
  });

  test("⌘X：管道符逐字节保留", async ({ page }) => {
    await openDoc(page, NORM_DOC);
    await clampedSelection(page);
    await page.keyboard.press("Meta+x");
    await page.waitForTimeout(80);
    const st = await editorState(page);
    expect(pipeLines(st.doc)).toEqual(pipeLines(NORM_DOC));
    expect(st.doc).toContain("| x | he |");
  });

  test("⌃D：管道符逐字节保留", async ({ page }) => {
    await openDoc(page, NORM_DOC);
    await clampedSelection(page);
    await page.keyboard.press("Control+d");
    await page.waitForTimeout(80);
    const st = await editorState(page);
    expect(pipeLines(st.doc)).toEqual(pipeLines(NORM_DOC));
  });

  test("拖动这块选区到段落（CM 自己的 dragstart / drop）：管道符逐字节保留", async ({ page }) => {
    await openDoc(page, NORM_DOC);
    await clampedSelection(page);
    await page.evaluate((target) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const sel = view.state.selection.main;
      const start = view.coordsAtPos(sel.from, 1);
      const dt = new DataTransfer();
      const from = document.elementFromPoint(start.left + 2, (start.top + start.bottom) / 2)!;
      from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: start.left + 2, clientY: (start.top + start.bottom) / 2 }));
      const to = view.coordsAtPos(target, 1);
      const el = document.elementFromPoint(to.left + 1, (to.top + to.bottom) / 2)!;
      el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: to.left + 1, clientY: (to.top + to.bottom) / 2 }));
    }, NORM_DOC.indexOf("段落二") + 2);
    await page.waitForTimeout(100);
    const st = await editorState(page);
    expect(pipeLines(st.doc)).toEqual(pipeLines(NORM_DOC));
  });

  test("在这块选区上开始一次 IME 组合（合成序列）：管道符逐字节保留", async ({ page }) => {
    await openDoc(page, NORM_DOC);
    await clampedSelection(page);
    await page.evaluate(async () => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const content = view.contentDOM as HTMLElement;
      content.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      const sel = window.getSelection()!;
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode("s");
      range.insertNode(node);
      sel.collapse(node, 1);
      content.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", data: "s", isComposing: true }));
      await new Promise((r) => setTimeout(r, 60));
      content.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "s" }));
      await new Promise((r) => setTimeout(r, 120));
    });
    const st = await editorState(page);
    expect(pipeLines(st.doc)).toEqual(pipeLines(NORM_DOC));
  });

  test("指针拖到行尾之外：按住期间不改写选区，松开后归一且 scrollTop / scrollLeft 逐值不变", async ({ page }) => {
    await openDoc(page, NORM_DOC);
    const start = await page.evaluate((p) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const c = view.coordsAtPos(p, 1);
      return { x: c.left + 1, y: (c.top + c.bottom) / 2 };
    }, HE);
    const scroll = () => page.evaluate(() => { const s = document.querySelector(".editor-pane .cm-scroller")!; return [s.scrollTop, s.scrollLeft]; });
    const before = await scroll();
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 400, start.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const st = await editorState(page);
    expect(st.anchor).toBe(HE);
    // 归一后 head 在末格 slot 之内（可停在内容末端或其后的对齐空白上，都是 cell 内线性）：选中切片不含管道符与换行
    expect(st.head).toBeGreaterThan(HE);
    expect(st.doc.slice(Math.min(st.anchor, st.head), Math.max(st.anchor, st.head))).not.toMatch(/[|\n]/);
    expect(await scroll()).toEqual(before);
  });
});
