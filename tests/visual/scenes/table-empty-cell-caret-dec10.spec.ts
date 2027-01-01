// 空 cell 的编辑位置（change propose-table-selection-shape-dec09；Alex 2026-12-10 真机现场）。
//
// 合同：editor-live-preview「选区形状：线性范围与 cell 矩形」的「空 cell 的编辑位置」段与场景「空 cell 里的光标与
// IME 组合留在该格」。现场：清空一格（或单击空 cell）后光标画成整行高、停在空 cell 与下一格的分界上；在空 cell 里
// 用中文输入法组合，marked text 进了相邻 cell 的 DOM。根因：空 cell 曾由原子 replace widget 覆盖整个 slot，widget 里
// 没有可编辑的文本位置，CodeMirror 只能把光标与原生 DOM 选区放在 widget 外缘。
//
// 不变量（任意非零宽空 cell，生成器扫 表头 / 数据行 × 首 / 中 / 末列 × 对齐空白 1–3 个 × 有无首尾管道 × 顶层 / 引用里）：
// 折叠光标落在空 cell 落点时 (a) 原生 DOM 选区的焦点是该 cell 元素之内的文本节点；(b) 光标矩形在该 cell 盒之内（1px），
// 高度 ≤ 该 cell 的计算行高 + 1px；(c) 在此开始的组合（合成：compositionstart + 原生 insertText 写 marked text，再替换为
// 提交文字）marked text 的 DOM 在该 cell 之内，提交后文字落进该 cell 的 slot、其余字节不变。chromium 另跑一条 CDP 的真组合
// （Input.imeSetComposition / Input.insertText）。两支（chromium + 真机同款 UA 的 WebKit）同判；真机终审归验收场景 266f。
//
// 零宽 slot（短行补出的空列、紧贴的 `||`）没有源码字节承载文本位置，不在本不变量之内（合同里写明的已知边界）。
import { expect, test, type Page } from "@playwright/test";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { emptyCellLanding } from "../../../src/selection-shape";
import { gridTablesInRange } from "../../../src/cell-geometry";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/选区形状：线性范围与 cell 矩形
// Guards: openspec:editor-live-preview/cell 矩形选区上的编辑
// Guards: openspec:editor-live-preview/IME 组合与键入的撤销分组
// Guards: openspec:editor-live-preview/IME 组合范围与作者选区分离

const PATH = "empty-cell.md";

async function openDoc(page: Page, doc: string): Promise<void> {
  await stubTauri(page, { root: "/mock/vault", vault_id: "v1", files: { [PATH]: doc }, entries: [{ path: PATH, name: PATH, kind: "file", size: doc.length, mtime_ms: 0 }] });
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

// --- 生成器 ---------------------------------------------------------------
interface Sample { id: string; table: string; row: number; col: number; }

function genTable(prefix: string, outer: boolean, columns: number, emptyRow: number, emptyCol: number, spaces: number): string {
  const cell = (r: number, c: number) => (r === emptyRow && c === emptyCol ? " ".repeat(spaces) : " " + (r === 0 ? "h" : "v" + r) + c + " ");
  const row = (r: number) => {
    const cells = Array.from({ length: columns }, (_, c) => cell(r, c));
    // 无首尾管道：首格去掉左侧空白、末格去掉右侧空白（与手写的裸表同形）
    if (!outer) { cells[0] = cells[0].trimStart(); cells[columns - 1] = cells[columns - 1].trimEnd(); }
    return prefix + (outer ? "|" : "") + cells.join("|") + (outer ? "|" : "");
  };
  const sep = prefix + (outer ? "|" + Array(columns).fill(" --- ").join("|") + "|" : Array(columns).fill("---").join(" | "));
  return [row(0), sep, row(1), row(2)].join("\n");
}

/** 生成器：表头 / 数据行 × 首 / 中 / 末列 × 对齐空白 1–3 个 × 有无首尾管道（裸表只放中间列，首尾格在裸表里没有对齐空白可留）× 顶层 / 引用。 */
function samples(): Sample[] {
  const out: Sample[] = [];
  for (const row of [0, 1]) for (const col of [0, 1, 2]) for (const spaces of [1, 2, 3]) for (const outer of [true, false]) {
    if (!outer && col !== 1) continue;
    const quoted = (row + col + spaces) % 2 === 1;
    const prefix = quoted ? "> " : "";
    out.push({ id: (row === 0 ? "表头" : "数据") + "·列" + col + "·空白" + spaces + (outer ? "" : "·裸表") + (quoted ? "·引用" : ""), table: genTable(prefix, outer, 3, row, col, spaces), row, col });
  }
  return out;
}

interface Located { id: string; landing: number; rowFrom: number; col: number; slotFrom: number; slotTo: number; }

/** 生成整篇文档（每张表之间隔一段正文）并在 Node 侧用同一份表格模型算出每个样本空 cell 的 slot 与落点。 */
function buildDoc(list: Sample[]): { doc: string; located: Located[] } {
  const parts: string[] = ["# 空 cell 编辑位置", ""];
  for (const s of list) parts.push("段落 " + s.id + "。", "", s.table, "");
  const doc = parts.join("\n");
  const st = nodeState(doc);
  const tables = gridTablesInRange(st, 0, doc.length);
  if (tables.length !== list.length) throw new Error("生成器：grid 表 " + tables.length + " 张，样本 " + list.length + " 个（有样本没被识别为 grid 表）");
  const located = list.map((s, i) => {
    const row = tables[i].rows[s.row];
    const slot = row.slots[s.col];
    if (doc.slice(slot.from, slot.to).trim() !== "" || slot.to <= slot.from) throw new Error("生成器：样本 " + s.id + " 的目标 slot 不是非零宽空 cell");
    return { id: s.id, landing: emptyCellLanding(slot), rowFrom: row.from, col: s.col, slotFrom: slot.from, slotTo: slot.to };
  });
  return { doc, located };
}

interface CaretReading { problems: string[]; anchor: number; head: number; }

/** 读 (a)(b)：DOM 选区焦点 + 绘制光标矩形 vs 目标 cell 盒。target 由行起点与列定位（读 DOM，只读）。 */
async function readCaret(page: Page, t: Located): Promise<CaretReading> {
  return page.evaluate(async (t) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => requestAnimationFrame(r));
    const problems: string[] = [];
    const lineFrom = view.state.doc.lineAt(t.rowFrom).from;
    let lineEl: HTMLElement | undefined;
    for (let i = 0; i < 40 && !lineEl; i++) {
      lineEl = [...(view.contentDOM as HTMLElement).querySelectorAll<HTMLElement>(".cm-lp-table-row")].find((el) => view.posAtDOM(el, 0) === lineFrom);
      if (!lineEl) await new Promise((r) => requestAnimationFrame(r));
    }
    const cell = lineEl?.querySelector<HTMLElement>('.cm-lp-table-cell[aria-colindex="' + (t.col + 1) + '"]') ?? null;
    if (!cell) return { problems: [t.id + "：找不到目标 cell 元素"], anchor: -1, head: -1 };
    const sel = document.getSelection();
    const focus = sel?.focusNode ?? null;
    if (!(focus instanceof Text)) problems.push(t.id + "：(a) DOM 选区焦点不是文本节点（" + (focus ? focus.nodeName + "." + (focus as Element).className : "null") + "）");
    else if (!cell.contains(focus)) problems.push(t.id + "：(a) DOM 选区焦点不在目标 cell 内（在 " + (focus.parentElement?.closest(".cm-lp-table-cell")?.getAttribute("aria-colindex") ?? "cell 外") + "）");
    const cursor = document.querySelector<HTMLElement>(".cm-cursorLayer .cm-cursor");
    const box = cell.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(cell).lineHeight);
    if (!cursor) problems.push(t.id + "：(b) 没有绘制光标");
    else {
      const c = cursor.getBoundingClientRect();
      const fmt = (r: DOMRect) => [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(",");
      if (c.left < box.left - 1 || c.right > box.right + 1 || c.top < box.top - 1 || c.bottom > box.bottom + 1) problems.push(t.id + "：(b) 光标 [" + fmt(c) + "] 越出 cell 盒 [" + fmt(box) + "]");
      if (!(c.height <= lh + 1)) problems.push(t.id + "：(b) 光标高 " + c.height + " > cell 行高 " + lh + " + 1");
      if (!(c.height >= 1)) problems.push(t.id + "：(b) 光标高 " + c.height);
    }
    const main = view.state.selection.main;
    return { problems, anchor: main.anchor, head: main.head };
  }, t);
}

async function placeAt(page: Page, pos: number): Promise<void> {
  await page.evaluate(async (p) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: p }, userEvent: "select" });
    // 行高估算会随测量更正：反复把目标行滚到视口中部，直到该行渲染进 DOM（WebKit 上一次滚动常落在估算位置之外）
    const lineFrom = view.state.doc.lineAt(p).from;
    for (let i = 0; i < 40; i++) {
      view.scrollDOM.scrollTop = Math.max(0, view.lineBlockAt(p).top - view.scrollDOM.clientHeight / 2);
      await new Promise((r) => requestAnimationFrame(r));
      if ([...(view.contentDOM as HTMLElement).querySelectorAll(".cm-line")].some((el) => view.posAtDOM(el, 0) === lineFrom)) break;
    }
  }, pos);
  await page.waitForTimeout(40);
}

/** 目标 cell 中心（视口坐标），先把该行滚进视口中部。 */
async function cellCenter(page: Page, t: Located): Promise<{ x: number; y: number }> {
  return page.evaluate(async (t) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    // 直接滚 scrollDOM（不带选区的 scrollIntoView 效果在本应用里不保证生效）：把该行放到视口中部。
    view.scrollDOM.scrollTop = Math.max(0, view.lineBlockAt(t.rowFrom).top - view.scrollDOM.clientHeight / 2);
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
    const lineFrom = view.state.doc.lineAt(t.rowFrom).from;
    let lineEl: HTMLElement | undefined;
    for (let i = 0; i < 40 && !lineEl; i++) {
      lineEl = [...(view.contentDOM as HTMLElement).querySelectorAll<HTMLElement>(".cm-lp-table-row")].find((el) => view.posAtDOM(el, 0) === lineFrom);
      if (!lineEl) await new Promise((r) => requestAnimationFrame(r));
    }
    const r = lineEl!.querySelector<HTMLElement>('.cm-lp-table-cell[aria-colindex="' + (t.col + 1) + '"]')!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, t);
}

/** (c) 合成组合：compositionstart → 原生 insertText 写 marked text（浏览器按 DOM 选区落字，正是输入法的落点）→ 读 marked text
 *  所在 cell → 选中 marked text 换成提交文字 → compositionend。返回 marked text 是否在目标 cell 内。 */
async function composeSynthetic(page: Page, t: Located, marked: string, commit: string): Promise<string[]> {
  return page.evaluate(async ([t, marked, commit]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    const problems: string[] = [];
    const lineFrom = view.state.doc.lineAt(t.rowFrom).from;
    let lineEl: HTMLElement | undefined;
    for (let i = 0; i < 40 && !lineEl; i++) {
      lineEl = [...(view.contentDOM as HTMLElement).querySelectorAll<HTMLElement>(".cm-lp-table-row")].find((el) => view.posAtDOM(el, 0) === lineFrom);
      if (!lineEl) await new Promise((r) => requestAnimationFrame(r));
    }
    const cell = lineEl?.querySelector<HTMLElement>('.cm-lp-table-cell[aria-colindex="' + (t.col + 1) + '"]') ?? null;
    view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    document.execCommand("insertText", false, marked);
    // 同步读（DOM 观察者的回读在微任务里，此刻 DOM 仍是浏览器落字的原样）
    const sel = document.getSelection()!;
    const node = sel.focusNode;
    const holder = node instanceof Text && node.data.includes(marked) ? node : null;
    if (!holder) problems.push(t.id + "：(c) 找不到 marked text 所在文本节点（焦点 " + (node?.nodeName ?? "null") + "）");
    else if (!cell || !cell.contains(holder)) problems.push(t.id + "：(c) marked text 落在目标 cell 之外（" + (holder.parentElement?.closest(".cm-lp-table-cell")?.getAttribute("aria-colindex") ? "列 " + holder.parentElement!.closest(".cm-lp-table-cell")!.getAttribute("aria-colindex") : "cell 外") + "）");
    if (holder) {
      const end = sel.focusOffset;
      const range = document.createRange();
      range.setStart(holder, Math.max(0, end - marked.length));
      range.setEnd(holder, end);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand("insertText", false, commit);
    }
    view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: commit }));
    await new Promise((r) => setTimeout(r, 80));
    return problems;
  }, [t, marked, commit] as const);
}

async function docText(page: Page): Promise<string> {
  return page.evaluate(() => (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view.state.doc.toString());
}

const LIST = samples();
const { doc: DOC, located: LOCATED } = buildDoc(LIST);

test.describe("空 cell 的编辑位置（「空 cell 的编辑位置」不变量）", () => {
  test("生成器矩阵：单击空 cell 后光标落在空 cell 落点，DOM 选区焦点在该 cell 的文本节点里，光标矩形在 cell 盒内、高 ≤ 行高", async ({ page }) => {
    await openDoc(page, DOC);
    const problems: string[] = [];
    for (const t of LOCATED) {
      const c = await cellCenter(page, t);
      await page.mouse.click(c.x, c.y);
      const r = await readCaret(page, t);
      if (r.anchor !== t.landing || r.head !== t.landing) problems.push(t.id + "：落点 " + r.anchor + "/" + r.head + " ≠ 空 cell 落点 " + t.landing);
      problems.push(...r.problems);
    }
    expect(LOCATED.length).toBeGreaterThanOrEqual(20);
    expect(problems).toEqual([]);
  });

  test("生成器矩阵：程序化落在空 cell 的 slot 闭区间内任一位置，(a)(b) 同样成立", async ({ page }) => {
    await openDoc(page, DOC);
    const problems: string[] = [];
    for (const t of LOCATED) {
      for (let pos = t.slotFrom; pos <= t.slotTo; pos++) {
        await placeAt(page, pos);
        const r = await readCaret(page, t);
        problems.push(...r.problems.map((p) => p + "（pos=" + pos + "，slot [" + t.slotFrom + "," + t.slotTo + "]）"));
      }
    }
    expect(problems).toEqual([]);
  });

  test("生成器矩阵：在空 cell 落点开始的合成组合，marked text 的 DOM 留在该 cell，提交后文字落进该 cell 的 slot", async ({ page }) => {
    test.setTimeout(120_000);
    const problems: string[] = [];
    // 只装载一次：同一页里反复 goto 在 WebKit 上会让编辑器量出 30 万 px 的估算高度、视口错位（与产品无关的现场问题）；
    // 样本之间用一个程序化整篇替换把文档还原。
    await openDoc(page, DOC);
    for (const t of LOCATED) {
      await page.evaluate(async (doc) => {
        const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
        if (view.state.doc.toString() !== doc) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc }, selection: { anchor: 0 } });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, DOC);
      await placeAt(page, t.landing);
      problems.push(...(await readCaret(page, t)).problems);
      problems.push(...(await composeSynthetic(page, t, "shi", "是")));
      const got = await docText(page);
      const want = DOC.slice(0, t.landing) + "是" + DOC.slice(t.landing);
      if (got !== want) problems.push(t.id + "：(c) 提交后文档不符：该行为 " + JSON.stringify(got.slice(got.lastIndexOf("\n", t.rowFrom) + 1, got.indexOf("\n", t.rowFrom))));
    }
    expect(problems).toEqual([]);
  });

  test("清空一格后（三击选中内容 + Backspace）光标留在该格：DOM 选区焦点在该格文本节点里、光标在 cell 盒内、高 ≤ 行高；随后键入落进该格", async ({ page }) => {
    const doc = "# t\n\n| a | b |\n| --- | --- |\n| cx | d |\n";
    await openDoc(page, doc);
    const st = nodeState(doc);
    const table = gridTablesInRange(st, 0, doc.length)[0];
    const row = table.rows[1];
    const t0: Located = { id: "清空后", landing: 0, rowFrom: row.from, col: 0, slotFrom: row.slots[0].from, slotTo: row.slots[0].to };
    const c = await cellCenter(page, t0);
    await page.mouse.click(c.x, c.y, { clickCount: 3 });
    await page.keyboard.press("Backspace");
    expect(await docText(page)).toBe("# t\n\n| a | b |\n| --- | --- |\n|  | d |\n");
    const after = nodeState("# t\n\n| a | b |\n| --- | --- |\n|  | d |\n");
    const slot = gridTablesInRange(after, 0, after.doc.length)[0].rows[1].slots[0];
    const t: Located = { ...t0, landing: emptyCellLanding(slot), slotFrom: slot.from, slotTo: slot.to };
    const r = await readCaret(page, t);
    expect(r.problems).toEqual([]);
    await page.keyboard.type("Q");
    expect(await docText(page)).toBe("# t\n\n| a | b |\n| --- | --- |\n| Q | d |\n");
  });

  test("真组合（CDP Input.imeSetComposition，chromium 专属）：空 cell 里组合 shi → 提交 是，marked text 在该格、提交后落进该格", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CDP 输入法通道只在 chromium");
    const doc = "# t\n\n| a | b | c |\n| --- | --- | --- |\n| x |  | z |\n";
    await openDoc(page, doc);
    const st = nodeState(doc);
    const row = gridTablesInRange(st, 0, doc.length)[0].rows[1];
    const slot = row.slots[1];
    const t: Located = { id: "CDP", landing: emptyCellLanding(slot), rowFrom: row.from, col: 1, slotFrom: slot.from, slotTo: slot.to };
    const c = await cellCenter(page, t);
    await page.mouse.click(c.x, c.y);
    expect((await readCaret(page, t)).problems).toEqual([]);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "shi", selectionStart: 3, selectionEnd: 3 });
    const where = await page.evaluate(async (t) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const lineFrom = view.state.doc.lineAt(t.rowFrom).from;
      let lineEl: HTMLElement | undefined;
      for (let i = 0; i < 40 && !lineEl; i++) {
        lineEl = [...(view.contentDOM as HTMLElement).querySelectorAll<HTMLElement>(".cm-lp-table-row")].find((el) => view.posAtDOM(el, 0) === lineFrom);
        if (!lineEl) await new Promise((r) => requestAnimationFrame(r));
      }
      const cells2 = [...lineEl!.querySelectorAll<HTMLElement>(".cm-lp-table-cell")];
      return cells2.map((el) => el.getAttribute("aria-colindex") + ":" + (el.textContent ?? ""));
    }, t);
    expect(where.filter((w) => w.includes("shi"))).toEqual(["2:" + doc.slice(slot.from, t.landing) + "shi" + doc.slice(t.landing, slot.to)]);
    await cdp.send("Input.insertText", { text: "是" });
    await page.waitForTimeout(80);
    expect(await docText(page)).toBe(doc.slice(0, t.landing) + "是" + doc.slice(t.landing));
  });
});

test.describe("IME 收拢（tasks 6.5）在新呈现下的复核", () => {
  test("两格矩形上开始组合：收拢后光标在左上格的空 cell 落点，DOM 选区焦点在该格文本节点里、光标在格盒内；marked text 留在左上格，提交后 | 是 |  |，一次撤销回到原文", async ({ page }) => {
    const doc = "| a | b |\n| --- | --- |\n| cx | d |\n| e | f |\n";
    await openDoc(page, doc);
    await page.evaluate(([a, h]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.focus();
      view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
    }, [doc.indexOf("cx"), doc.indexOf("d |") + 1] as const);
    await page.waitForTimeout(40);
    const collapsed = "| a | b |\n| --- | --- |\n|  |  |\n| e | f |\n";
    const st = nodeState(collapsed);
    const row = gridTablesInRange(st, 0, collapsed.length)[0].rows[1];
    const t: Located = { id: "收拢", landing: emptyCellLanding(row.slots[0]), rowFrom: row.from, col: 0, slotFrom: row.slots[0].from, slotTo: row.slots[0].to };
    // compositionstart → 收拢（tableInputHandlers）；收拢后读 (a)(b)，再在同一个组合里写 marked text 并提交
    const marked = await page.evaluate(async (t) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const doc = view.state.doc.toString();
      const main = view.state.selection.main;
      const lineFrom = view.state.doc.lineAt(t.rowFrom).from;
      const lineEl = [...(view.contentDOM as HTMLElement).querySelectorAll<HTMLElement>(".cm-lp-table-row")].find((el) => view.posAtDOM(el, 0) === lineFrom);
      const cell = lineEl?.querySelector<HTMLElement>('.cm-lp-table-cell[aria-colindex="1"]') ?? null;
      const sel = document.getSelection()!;
      const focusInCell = sel.focusNode instanceof Text && !!cell && cell.contains(sel.focusNode);
      const c = document.querySelector<HTMLElement>(".cm-cursorLayer .cm-cursor")?.getBoundingClientRect() ?? null;
      const box = cell?.getBoundingClientRect() ?? null;
      const lh = cell ? parseFloat(getComputedStyle(cell).lineHeight) : 0;
      const cursorInCell = !!c && !!box && c.left >= box.left - 1 && c.right <= box.right + 1 && c.top >= box.top - 1 && c.bottom <= box.bottom + 1 && c.height <= lh + 1 && c.height >= 1;
      document.execCommand("insertText", false, "shi");
      const holder = sel.focusNode;
      const markedInCell = holder instanceof Text && holder.data.includes("shi") && !!cell && cell.contains(holder);
      const range = document.createRange();
      range.setStart(holder!, Math.max(0, sel.focusOffset - 3));
      range.setEnd(holder!, sel.focusOffset);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand("insertText", false, "是");
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "是" }));
      await new Promise((r) => setTimeout(r, 120));
      return { doc, anchor: main.anchor, head: main.head, focusInCell, cursorInCell, markedInCell, after: view.state.doc.toString() };
    }, t);
    expect(marked.doc).toBe(collapsed);
    expect([marked.anchor, marked.head]).toEqual([t.landing, t.landing]);
    expect({ focusInCell: marked.focusInCell, cursorInCell: marked.cursorInCell, markedInCell: marked.markedInCell }).toEqual({ focusInCell: true, cursorInCell: true, markedInCell: true });
    expect(marked.after).toBe("| a | b |\n| --- | --- |\n| 是 |  |\n| e | f |\n");
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(60);
    expect(await docText(page)).toBe(doc);
  });
});


// --- IME 收拢会话的撤销分组与取消（Alex 2026-12-11 真机现场：提交后要 ⌘Z 三次；Esc 取消后两格停在清空态）------------------
// 合同：「cell 矩形选区上的编辑」IME 段的「判据只看结果、不看事件序」。原生输入法的事件序拿不到（isTrusted:false 只能模拟），
// 这里按推断的几种原生次序逐条造：首次回读不带 compose 标签、组合中夹纯选区回读、提交与组合相隔超过并组间隔；取消以
// deleteCompositionText（组合期原生删 marked text）+ compositionend.data 非空、或 compositionend.data 为空到达。判据：
// 撤销栈深度（history 的 done 栈长度）与一次 ⌘Z / ⌘⇧Z 的结果。
const RDOC = "| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n";
const RCOMMIT = "| a | b | c |\n| --- | --- | --- |\n| 是 |  | 甲 |\n";
const RCELLS = ["0:1:0", "0:1:1"];

/** 页面读数：文档、选区、整格着色的 cell、撤销栈深度（history 的 done 栈长度，与 @codemirror/commands 的 undoDepth 同口径）。 */
async function histSnap(page: Page): Promise<{ doc: string; anchor: number; head: number; cells: string[]; depth: number }> {
  return page.evaluate(() => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    const hist = (view.state.values as any[]).find((v) => v && typeof v === "object" && Array.isArray(v.done) && Array.isArray(v.undone));
    const cells: string[] = [];
    [...document.querySelectorAll(".cm-lp-table")].forEach((t, ti) => [...t.querySelectorAll(".cm-lp-table-row")].forEach((row, ri) =>
      row.querySelectorAll(".cm-lp-table-cell.cm-lp-table-cell-selected").forEach((c) => cells.push(ti + ":" + ri + ":" + (Number(c.getAttribute("aria-colindex")) - 1)))));
    const main = view.state.selection.main;
    return { doc: view.state.doc.toString(), anchor: main.anchor, head: main.head, cells: cells.sort(), depth: hist ? hist.done.length : -1 };
  });
}

async function selectRect(page: Page): Promise<void> {
  await page.evaluate(([a, h]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
  }, [RDOC.indexOf("cx"), RDOC.indexOf("d |") + 1] as const);
  await page.waitForTimeout(60);
}

test.describe("IME 收拢会话：撤销分组与取消按结算结果判定（2026-12-11 真机现场）", () => {
  test("提交：首次回读不带 compose 标签、中间夹纯选区回读、提交相隔超过并组间隔——结算后撤销栈只多一步，一次 ⌘Z 回原文与两格矩形，⌘⇧Z 回提交", async ({ page }) => {
    await openDoc(page, RDOC);
    await selectRect(page);
    const before = await histSnap(page);
    expect(before.cells).toEqual(RCELLS);
    await page.evaluate(async () => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const Tr = view.state.update({}).constructor;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      const at = view.state.selection.main.head;
      // WebKit 的 DOM 选区回读（纯选区事务，进撤销史的 selectionsAfter）
      view.dispatch({ selection: { anchor: at }, userEvent: "select" });
      // marked text 的首次回读不带 compose 标签，且与收拢相隔超过 500ms 并组间隔
      view.dispatch({ changes: { from: at, insert: "shi" }, selection: { anchor: at + 3 }, userEvent: "input.type", annotations: Tr.time.of(Date.now() + 1000) });
      // 提交（候选「是」替换 marked text），又隔了一个并组间隔
      view.dispatch({ changes: { from: at, to: at + 3, insert: "是" }, selection: { anchor: at + 1 }, userEvent: "input.type", annotations: Tr.time.of(Date.now() + 2000) });
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "是" }));
      await new Promise((r) => setTimeout(r, 200));
    });
    const after = await histSnap(page);
    expect(after.doc).toBe(RCOMMIT);
    expect(after.depth).toBe(before.depth + 1);
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    const undone = await histSnap(page);
    expect({ doc: undone.doc, cells: undone.cells, depth: undone.depth }).toEqual({ doc: RDOC, cells: RCELLS, depth: before.depth });
    await page.keyboard.press("Meta+Shift+z");
    await page.waitForTimeout(80);
    expect((await histSnap(page)).doc).toBe(RCOMMIT);
  });

  test("提交（原生 DOM 路径）：DOM 里写 marked text，再以 insertText 替换为提交文字（WKWebView 的候选提交路径）——结算后撤销栈只多一步，一次 ⌘Z 回原文与两格矩形", async ({ page }) => {
    await openDoc(page, RDOC);
    await selectRect(page);
    const before = await histSnap(page);
    await page.evaluate(async () => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      // marked text：原生输入法走 insertCompositionText，这里直接写进 DOM 选区所在文本节点（见取消用例的注释）
      const sel = document.getSelection()!;
      const node = sel.focusNode as Text;
      node.insertData(sel.focusOffset, "shi");
      sel.collapse(node, sel.focusOffset + 3);
      await new Promise((r) => setTimeout(r, 30));
      const range = document.createRange();
      range.setStart(node, Math.max(0, sel.focusOffset - 3));
      range.setEnd(node, sel.focusOffset);
      sel.removeAllRanges();
      sel.addRange(range);
      // 等编辑器回读这次 DOM 选区（WebKit 的 selectionchange 晚一拍），再以「候选以 insertText 提交」替换 marked text
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      document.execCommand("insertText", false, "是");
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "是" }));
      await new Promise((r) => setTimeout(r, 200));
    });
    const after = await histSnap(page);
    expect(after.doc).toBe(RCOMMIT);
    expect(after.depth).toBe(before.depth + 1);
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    const undone = await histSnap(page);
    expect({ doc: undone.doc, cells: undone.cells, depth: undone.depth }).toEqual({ doc: RDOC, cells: RCELLS, depth: before.depth });
  });

  // --- 多行矩形（2026-12-11 真机现场：多行矩形收拢未发生、toast 拒收）------------------
  // 合成序 = 原生单行 trace（compositionstart → 收拢 → 首拍回读）+ CM compositionstart observer 的多行行为：
  // compositionstart 时 CM observer 派发 "input" 删除（多行线性范围整体删除），收拢改由 handler 完成、observer 删除被 filter 中和。
  const RDOC2 = "| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n| 苹果 | 3 | 乙 |\n";
  const RCOLLAPSED2 = "| a | b | c |\n| --- | --- | --- |\n|  |  | 甲 |\n|  |  | 乙 |\n";
  const RCOMMIT2 = "| a | b | c |\n| --- | --- | --- |\n| 是 |  | 甲 |\n|  |  | 乙 |\n";
  const RCELLS2 = ["0:1:0", "0:1:1", "0:2:0", "0:2:1"];

  test("多行矩形：compositionstart 收拢两行矩形，提交后一次 ⌘Z 回原文与两行矩形", async ({ page }) => {
    await openDoc(page, RDOC2);
    await page.evaluate(([a, h]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.focus();
      view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
    }, [RDOC2.indexOf("cx"), RDOC2.indexOf("3")] as const);
    await page.waitForTimeout(60);
    const before = await histSnap(page);
    expect(before.cells).toEqual(RCELLS2);
    // compositionstart → CM observer 的 "input" 删除被中和、handler 收拢两行矩形。
    const collapsed = await page.evaluate(async () => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const doc = view.state.doc.toString();
      // marked text 直接写进 DOM 选区所在文本节点（原生输入法走 insertCompositionText）
      const sel = document.getSelection()!;
      const node = sel.focusNode as Text;
      node.insertData(sel.focusOffset, "shi");
      sel.collapse(node, sel.focusOffset + 3);
      await new Promise((r) => setTimeout(r, 30));
      const range = document.createRange();
      range.setStart(node, Math.max(0, sel.focusOffset - 3));
      range.setEnd(node, sel.focusOffset);
      sel.removeAllRanges();
      sel.addRange(range);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      document.execCommand("insertText", false, "是");
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "是" }));
      await new Promise((r) => setTimeout(r, 200));
      return doc;
    });
    expect(collapsed).toBe(RCOLLAPSED2);
    const after = await histSnap(page);
    expect(after.doc).toBe(RCOMMIT2);
    expect(after.depth).toBe(before.depth + 1);
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    const undone = await histSnap(page);
    expect({ doc: undone.doc, cells: undone.cells, depth: undone.depth }).toEqual({ doc: RDOC2, cells: RCELLS2, depth: before.depth });
  });

  // --- 组合形状（段落选进表格整行吸附）：线性部分删除、吸附行清空，收拢同样由 handler 完成 ------------------
  const RDOC3 = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n";
  const RCOLLAPSED3 = "前文甲\n\n|  |  |\n| --- | --- |\n|  |  |\n";
  const RCOMMIT3 = "前文甲是\n\n|  |  |\n| --- | --- |\n|  |  |\n";

  test("组合形状（段落选进表格）：compositionstart 收拢（线性部分删除 + 吸附行清空），提交后一次 ⌘Z 回原文与组合形状", async ({ page }) => {
    await openDoc(page, RDOC3);
    await page.evaluate(([a, h]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.focus();
      view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
    }, [RDOC3.indexOf("乙"), RDOC3.indexOf("c") + 1] as const);
    await page.waitForTimeout(60);
    const before = await histSnap(page);
    // compositionstart → CM observer 的 "input" 删除被中和、handler 收拢组合形状。
    const collapsed = await page.evaluate(async () => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const doc = view.state.doc.toString();
      // marked text 直接写进 DOM 选区所在文本节点（原生输入法走 insertCompositionText）
      const sel = document.getSelection()!;
      const node = sel.focusNode as Text;
      node.insertData(sel.focusOffset, "shi");
      sel.collapse(node, sel.focusOffset + 3);
      await new Promise((r) => setTimeout(r, 30));
      const range = document.createRange();
      range.setStart(node, Math.max(0, sel.focusOffset - 3));
      range.setEnd(node, sel.focusOffset);
      sel.removeAllRanges();
      sel.addRange(range);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      document.execCommand("insertText", false, "是");
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "是" }));
      await new Promise((r) => setTimeout(r, 200));
      return doc;
    });
    expect(collapsed).toBe(RCOLLAPSED3);
    const after = await histSnap(page);
    expect(after.doc).toBe(RCOMMIT3);
    expect(after.depth).toBe(before.depth + 1);
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    const undone = await histSnap(page);
    expect({ doc: undone.doc, anchor: undone.anchor, head: undone.head, depth: undone.depth })
      .toEqual({ doc: RDOC3, anchor: before.anchor, head: before.head, depth: before.depth });
  });

  // --- 全空矩形提交（退路 ChangeSet 合成重放）：提交后折叠光标在「是」末尾（S14C-R5-P3-2）------------------
  const EDOC = "| a | b | c |\n| --- | --- | --- |\n|  |  | 甲 |\n";
  const ECOMMIT = "| a | b | c |\n| --- | --- | --- |\n| 是 |  | 甲 |\n";

  test("全空矩形提交（退路重放）：提交后折叠光标在「是」末尾、一次 ⌘Z 回原文与空矩形", async ({ page }) => {
    await openDoc(page, EDOC);
    await page.evaluate(([a, h]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.focus();
      view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
    }, [EDOC.indexOf("|  |  |") + 1, EDOC.indexOf("|  |  |") + 4] as const);
    await page.waitForTimeout(60);
    const before = await histSnap(page);
    // compositionstart → 空矩形收拢只改选区（无字节）；「shi」首拍与提交相隔 >500ms，会话拆成多事件 → 退路 ChangeSet 合成重放。
    const collapsed = await page.evaluate(async () => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const Tr = view.state.update({}).constructor;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      const doc = view.state.doc.toString();
      const at = view.state.selection.main.head;
      // 首拍回读「shi」（与收拢相隔 >500ms）
      view.dispatch({ changes: { from: at, insert: "shi" }, selection: { anchor: at + 3 }, userEvent: "input.type.compose.start", annotations: Tr.time.of(Date.now() + 1000) });
      // 提交「是」（deleteCompositionText 删掉 marked text，再 insertFromComposition），再隔 >500ms
      view.dispatch({ changes: { from: at, to: at + 3 }, selection: { anchor: at }, userEvent: "input.type.compose", annotations: Tr.time.of(Date.now() + 2000) });
      view.dispatch({ changes: { from: at, insert: "是" }, selection: { anchor: at + 1 }, userEvent: "input.type.compose", annotations: Tr.time.of(Date.now() + 2001) });
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "是" }));
      await new Promise((r) => setTimeout(r, 250));
      return doc;
    });
    expect(collapsed).toBe(EDOC);
    const after = await histSnap(page);
    expect(after.doc).toBe(ECOMMIT);
    expect(after.head).toBe(ECOMMIT.indexOf("是") + 1);
    expect(after.anchor).toBe(after.head);
    expect(after.depth).toBe(before.depth + 1);
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    const undone = await histSnap(page);
    expect({ doc: undone.doc, anchor: undone.anchor, head: undone.head, depth: undone.depth })
      .toEqual({ doc: EDOC, anchor: before.anchor, head: before.head, depth: before.depth });
  });

  for (const variant of [
    { id: "deleteCompositionText 后 compositionend.data = marked text", endData: "shi", del: "native" },
    { id: "deleteCompositionText 后 compositionend.data = 空串", endData: "", del: "native" },
    { id: "marked text 由 DOM 直接移除（无输入事件）后 compositionend.data = marked text", endData: "shi", del: "mutation" },
  ] as const) {
    test("取消（Esc）：" + variant.id + "——文档与两格矩形回到组合前、撤销栈深度与收拢前相同", async ({ page }) => {
      await openDoc(page, RDOC);
      await selectRect(page);
      const before = await histSnap(page);
      await page.evaluate(async (variant) => {
        const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
        view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        // marked text 直接写进 DOM 选区所在文本节点（原生输入法走 insertCompositionText；execCommand("insertText") 会被当成
        // 「候选以 insertText 提交」——lists 会为它补一次 compositionend，那是提交路径，不是 marked text）
        const sel = document.getSelection()!;
        const node = sel.focusNode as Text;
        node.insertData(sel.focusOffset, "shi");
        const end = sel.focusOffset + 3;
        sel.collapse(node, end);
        await new Promise((r) => setTimeout(r, 30));
        if (variant.del === "native") {
          const range = document.createRange();
          range.setStart(node, Math.max(0, end - 3));
          range.setEnd(node, end);
          sel.removeAllRanges();
          sel.addRange(range);
          document.execCommand("delete");
        } else {
          node.deleteData(Math.max(0, end - 3), 3);
        }
        view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: variant.endData }));
        await new Promise((r) => setTimeout(r, 250));
      }, variant);
      const after = await histSnap(page);
      expect({ doc: after.doc, cells: after.cells, depth: after.depth }).toEqual({ doc: RDOC, cells: RCELLS, depth: before.depth });
    });
  }

  // --- 组合期混入应用改写（input.rewrite / appRewrite）：评审侧效应审查（redo 栈 / 混入编辑 / 500ms 并组）--------------
  // 收拢会话结算只看文档、不看事件序。组合期里应用自己发起的改写（改名对账 `input.rewrite`）与收拢 / 提交交错时，
  // 结算必须不丢改写、不丢提交；取消仍撤回收拢。doc 带表尾段落，改写落在表尾（在收拢区间之后，不改动收拢光标位置）。
  const IDOC = "| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n\n尾部段落。\n";
  const IREWRITE = { from: IDOC.indexOf("尾部"), to: IDOC.indexOf("尾部") + 2, insert: "改" };
  const ICOMMIT = "| a | b | c |\n| --- | --- | --- |\n| 是 |  | 甲 |\n\n改段落。\n";
  const ICANCEL = "| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n\n改段落。\n";

  async function selectRectI(page: Page): Promise<void> {
    await page.evaluate(([a, h]) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      view.focus();
      view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
    }, [IDOC.indexOf("cx"), IDOC.indexOf("d |") + 1] as const);
    await page.waitForTimeout(60);
  }

  test("提交 + 组合期混入应用改写（input.rewrite）：改写与提交都保留、撤销栈只多一步、一次 ⌘Z 回改写前原文", async ({ page }) => {
    await openDoc(page, IDOC);
    await selectRectI(page);
    const before = await histSnap(page);
    await page.evaluate(async (rewrite) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const Tr = view.state.update({}).constructor;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      const at = view.state.selection.main.head;
      // marked text 的首次回读（不带 compose 标签，与收拢相隔超过并组间隔）
      view.dispatch({ changes: { from: at, insert: "shi" }, selection: { anchor: at + 3 }, userEvent: "input.type", annotations: Tr.time.of(Date.now() + 1000) });
      // 组合期混入应用改写（改名对账 input.rewrite，落在表尾，与收拢区间不重叠；addToHistory:false 不进撤销史）
      view.dispatch({ changes: rewrite, userEvent: "input.rewrite", annotations: [Tr.addToHistory.of(false)] });
      // 提交（候选「是」替换 marked text）
      view.dispatch({ changes: { from: at, to: at + 3, insert: "是" }, selection: { anchor: at + 1 }, userEvent: "input.type", annotations: Tr.time.of(Date.now() + 2000) });
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "是" }));
      await new Promise((r) => setTimeout(r, 200));
    }, IREWRITE);
    const after = await histSnap(page);
    expect(after.doc).toBe(ICOMMIT);
    expect(after.depth).toBe(before.depth + 1);
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    // 改名对账 addToHistory:false 不进撤销史：一次 ⌘Z 只撤销收拢与提交，改名仍在（改段落）。
    expect((await histSnap(page)).doc).toBe(ICANCEL);
  });

  test("取消 + 组合期混入应用改写（input.rewrite）：取消仍撤回收拢、改写保留", async ({ page }) => {
    await openDoc(page, IDOC);
    await selectRectI(page);
    const before = await histSnap(page);
    await page.evaluate(async (rewrite) => {
      const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
      const Tr = view.state.update({}).constructor;
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const sel = document.getSelection()!;
      const node = sel.focusNode as Text;
      node.insertData(sel.focusOffset, "shi");
      const end = sel.focusOffset + 3;
      sel.collapse(node, end);
      await new Promise((r) => setTimeout(r, 30));
      // 组合期混入应用改写（表尾；addToHistory:false 不进撤销史）
      view.dispatch({ changes: rewrite, userEvent: "input.rewrite", annotations: [Tr.addToHistory.of(false)] });
      // 取消：deleteCompositionText 删 marked text，compositionend.data = marked text
      const range = document.createRange();
      range.setStart(node, Math.max(0, end - 3));
      range.setEnd(node, end);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand("delete");
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "shi" }));
      await new Promise((r) => setTimeout(r, 250));
    }, IREWRITE);
    const after = await histSnap(page);
    // 合同：取消撤回收拢（cells 回到 cx/d）、改名保留在表尾；改名 addToHistory:false 不进撤销栈
    expect({ doc: after.doc, cells: after.cells, depth: after.depth }).toEqual({ doc: ICANCEL, cells: RCELLS, depth: before.depth });
  });
});

