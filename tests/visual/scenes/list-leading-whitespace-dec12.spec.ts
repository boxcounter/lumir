// 项内段落行的行首空白可见与列映射几何（change show-list-leading-whitespace-dec12；合同 docs/specs/lists.md
// L1 / L3 / L5 / L6，living spec editor-live-preview「列表项段落行的行首空白可见与列映射几何」）。
//
// 结构 / 几何断言，无像素基线。几何一律取元素 / Range 矩形，不用 coordsAtPos。WebKit 对文本 run 的 Range
// 矩形做整数截断（WKWebView 探针与 Playwright WebKit 实测），所以精确判据（≤ 0.5 / 0.1px）取**元素矩形**：
// 行首空白字符两侧的间隙 widget .cm-lp-ws-gap（前半的左缘 = 该字符起始列边界、后半的右缘 = 终止列边界，
// data-col 标列号）、marker 盒右缘（= 项正文列 B）、行元素左缘（= 正文左缘）；正文首字符的 Range 读数只作
// 补充，WebKit 下容差放宽到 1.05px（截断误差上限）。两引擎各跑一次（webkit-realua 项目）。期望值由本文件的独立模型算出：k 与列宽只读源码文本，
// B 取同一渲染里该项 marker 行正文首字符 x（项首行几何不在本 change 的改动面内，由 lists.spec.ts /
// lists-hanging-indent.spec.ts 钉住），u = B ÷ 本项正文列的单位数（嵌套增量 = 1 单位的独立递推）。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/列表项段落行的行首空白可见与列映射几何
// Guards: docs/specs/lists.md#L1 — 项内段落行的行首空白可见，按列映射显示（change show-list-leading-whitespace-dec12）
// Guards: docs/specs/lists.md#L3 — 几何与光标位置无关
// Guards: docs/specs/lists.md#L5 — 列表的隐藏源码区间是水平导航的一个原子步（M795；change show-list-leading-whitespace-dec12 改写）
// Guards: docs/specs/lists.md#L6 — 列表项内容起点输入的跨层一致性（M830）

const cols = (text: string): number => { let c = 0; for (const ch of text) c += ch === "\t" ? 4 - (c % 4) : 1; return c; };

interface Kind { name: string; marker: string; width: number; depths: number; tabNest?: boolean }
// width = 显示标记单位数（显示标签长 + 任务框 3.5 + 1）；单项组的有序显示编号 = 源码数字、恒带尾点（N1：
// 源码 2) 显示 2.）。tabNest = 子项用 tab 缩进（\t- / \t1. ，k 含 tab 展开的列，评审 r1 P1-1）。
const KINDS: Kind[] = [
  { name: "ul", marker: "-", width: 2, depths: 4 },
  { name: "ol", marker: "1.", width: 3, depths: 3 },
  { name: "olten", marker: "10.", width: 4, depths: 3 },
  { name: "olhundred", marker: "100.", width: 5, depths: 2 },
  { name: "olparen", marker: "2)", width: 3, depths: 2 },
  { name: "task", marker: "- [ ]", width: 5.5, depths: 3 },
  { name: "oltask", marker: "1. [ ]", width: 6.5, depths: 2 },
  { name: "ultab", marker: "-", width: 2, depths: 3, tabNest: true },
  { name: "oltab", marker: "1.", width: 3, depths: 3, tabNest: true },
];
const FW = "\u3000";

interface Row { tag: string; lead: string; c: number; k: number; bodyUnits: number; markerTag: string; wrap: boolean; fw: string }
const FILLER = " synthetic filler words for observing the soft wrap left edge of this continuation row, long enough to wrap twice at the narrow width";

function buildDoc(kinds: Kind[] = KINDS, filler = FILLER): { doc: string; rows: Row[] } {
  const lines: string[] = ["# 行首空白列映射（合成 fixture）", "", "wsref top paragraph", ""];
  const rows: Row[] = [];
  for (const kind of kinds) {
    for (let depth = 1; depth <= kind.depths; depth++) {
      let indent = "";
      let body = 0;
      let markerLine = "";
      const markerTag = "item-" + kind.name + "-d" + depth;
      for (let d = 1; d <= depth; d++) {
        markerLine = indent + kind.marker + " " + (d === depth ? markerTag : "parent-" + kind.name + "-" + depth + "-" + d);
        lines.push(markerLine);
        body = d === 1 ? kind.width : body + 1 + kind.width;
        // 子项缩进 = 父项的 CommonMark 内容列（任务框不计，否则任务子项会变成缩进代码块）；tabNest 用
        // d 个 tab（4d 列，落在父项内容列与其 + 4 之间，lezer 解析为嵌套项）。
        indent = kind.tabNest ? "\t".repeat(d) : " ".repeat(cols(indent + kind.marker.replace(/ \[[ xX]\]$/, "")) + 1);
      }
      const k = cols(markerLine.slice(0, markerLine.indexOf(markerTag)));
      // marker 行自身的行首空白原样（含 tab）+ marker 宽的空格：c = k 的「源码对齐」写法（tab 嵌套下即 tab + 空格）。
      const prefix = markerLine.slice(0, markerLine.indexOf(kind.marker));
      const aligned = prefix + " ".repeat(cols(markerLine.slice(0, markerLine.indexOf(markerTag))) - cols(prefix));
      // tab 在非末位 / 多个 tab / 空格与 tab 交错（评审 r1 P1-1 的漏测形态）。
      const leads = [...new Set(["", " ", " ".repeat(Math.max(1, k - 1)), " ".repeat(k), " ".repeat(k + 1), " ".repeat(k + 3), "\t", " \t", "\t ", "\t  ", "\t\t ", "  \t ", "\t \t", aligned])];
      const add = (lead: string, wrap: boolean, prefix: string, fw = "") => {
        const tag = prefix + "-" + kind.name + "-d" + depth + "-" + rows.length;
        lines.push(lead + fw + tag + (wrap ? filler : " body"));
        rows.push({ tag, lead, c: cols(lead), k, bodyUnits: body, markerTag, wrap, fw });
      };
      for (const lead of leads) add(lead, false, "r");
      // U+3000 全角空格是正文字符（评审 r1 P2-1）：只有其前的 ASCII 空白进列映射。
      add(" ".repeat(k), false, "f", FW + FW);
      add("", false, "f", FW + FW);
      add(" ".repeat(Math.max(1, k - 1)), true, "w");
      add(" ".repeat(k), true, "w");
      add(" ".repeat(k + 2), true, "w");
      // 第二段：隔空行后的缩进须 < CommonMark 内容列 + 4，否则是缩进代码块（任务项按 k = 6 缩进的第二段就是
      // 代码块，不是段落）。
      const cm = cols(markerLine.slice(0, markerLine.indexOf(markerTag)).replace(/[[ xX]] +$/, ""));
      lines.push("");
      add(" ".repeat(cm), false, "p");
      add(" ".repeat(Math.min(k + 1, cm + 3)), false, "p");
      lines.push("", "sep paragraph " + kind.name + depth, "");
    }
  }
  lines.push("1. A", "   1. a", "2. B", "   1. b", "   2. bbfield", " Cfield", "4. D", "");
  lines.push("> - qa quoted", ">   qb quoted", ">  qc quoted", "", "> qz plainquote", "", "- na", "", " nb outside", "", "tail paragraph");
  return { doc: lines.join("\n"), rows };
}

const { doc: DOC, rows: ROWS } = buildDoc();
// 320px 栏宽折行极多，整篇渲染进视口的高度不可行：用 ul / tab 嵌套 / 任务三类的子集（同一生成器）。
const NARROW = buildDoc(KINDS.filter((k) => ["ul", "ultab", "task"].includes(k.name)).map((k) => ({ ...k, depths: Math.min(k.depths, 2) })), " short filler wraps here");

async function openDoc(page: Page, width: number, fontSize?: number, doc: string = DOC) {
  // 整篇都要在视口内渲染（CM 只渲染视口附近），窄栏与大字号折行多，取更高的视口。
  await page.setViewportSize({ width, height: fontSize && fontSize > 20 ? 60000 : width < 500 ? 60000 : width < 1000 ? 40000 : 24000 });
  await stubTauri(page, { entries: [{ path: "ws.md", kind: "file", size: doc.length, mtime_ms: 0 }], files: { "ws.md": doc }, ...(fontSize ? { config: { font_size: fontSize } } : {}) });
  await page.goto("/");
  await page.locator('.ft-row[title="ws.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("tail paragraph");
  await expect.poll(() => page.locator(".cm-lp-list-ws").count(), { timeout: 5000 }).toBeGreaterThan(30);
  await page.waitForTimeout(150);
}

interface Span { text: string; left: number; right: number; lead: boolean; col: number; x: number }
interface Reading { found: boolean; cls: string; lefts: number[]; textX: number; rowStarts: number[]; wsSpans: number; leadText: string; spans: Span[]; markerRight: number }

/** 一行的读数：行首每个空白字符的 Range 左缘、正文首字符左缘、各屏行首字符左缘（均相对正文左缘 = 顶层段落首字符 x）。 */
async function readRows(page: Page, tags: string[]): Promise<Record<string, Reading>> {
  return page.evaluate((needles) => {
    const lineOf = (tag: string) => Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes(tag));
    const rectOf = (node: Text, i: number) => { const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1); return r.getBoundingClientRect(); };
    const firstCharX = (tag: string): number => {
      const line = lineOf(tag);
      if (!line) return NaN;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if ((n as Text).parentElement?.closest(".cm-lp-list-marker")) continue;
        const at = (n as Text).data.indexOf(tag);
        if (at >= 0) return rectOf(n as Text, at).left;
      }
      return NaN;
    };
    const ref = lineOf("wsref")!.getBoundingClientRect().left;
    const refText = firstCharX("wsref") - ref;
    const out: Record<string, unknown> = { __refText: { textX: refText } };
    for (const tag of needles) {
      const line = lineOf(tag);
      if (!line) { out[tag] = { found: false }; continue; }
      const lefts: number[] = [];
      let textX = NaN;
      const rowStarts: number[] = [];
      let lastTop = -Infinity;
      let leadText = "";
      let inLead = true;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n as Text;
        if (t.parentElement?.closest(".cm-lp-list-marker")) continue;
        for (let i = 0; i < t.data.length; i++) {
          const ch = t.data[i];
          const rect = rectOf(t, i);
          if (inLead && (ch === " " || ch === "\t")) { lefts.push(rect.left - ref); leadText += ch; continue; }
          if (inLead) { inLead = false; textX = rect.left - ref; }
          // 屏行首字符含空格：break-spaces 下折到下一屏行的空格占在行首（与普通段落同一排版），屏行左缘取它。
          if (rect.width > 0 && rect.top > lastTop + 2) { rowStarts.push(rect.left - ref); lastTop = rect.top; }
        }
      }
      // marker 行 / 对照行：正文首字符取目标串自身（marker widget 已跳过）。
      if (!/^[rwpf]-/.test(tag)) textX = firstCharX(tag) - ref;
      const spans = Array.from(line.querySelectorAll<HTMLElement>(".cm-lp-ws-gap")).map((el) => { const b = el.getBoundingClientRect(); const lead = el.classList.contains("cm-lp-ws-gap-lead"); return { text: el.dataset.col ?? "", left: b.left - ref, right: b.right - ref, lead, col: Number(el.dataset.col), x: (lead ? b.left : b.right) - ref }; });
      const marker = line.querySelector<HTMLElement>(".cm-lp-list-marker");
      out[tag] = { found: true, cls: line.className, lefts, textX, rowStarts, wsSpans: spans.length, leadText, spans, markerRight: marker ? marker.getBoundingClientRect().right - ref : NaN };
    }
    return out as Record<string, Reading>;
  }, tags);
}

function predicted(row: Row, B: number): { lefts: number[]; textX: number } {
  const u = B / row.bodyUnits;
  const X = (j: number) => (j <= row.k ? (j * B) / row.k : B + (j - row.k) * u);
  const lefts: number[] = [];
  let col = 0;
  for (const ch of row.lead) { lefts.push(X(col)); col += ch === "\t" ? 4 - (col % 4) : 1; }
  return { lefts, textX: X(col) };
}

async function assertMapping(page: Page, label: string, webkit: boolean, rows: Row[] = ROWS) {
  const markerTags = [...new Set(rows.map((r) => r.markerTag))];
  const read = await readRows(page, [...rows.map((r) => r.tag), ...markerTags]);
  const refText = (read as unknown as Record<string, { textX: number }>).__refText.textX;
  const rangeTol = webkit ? 1.05 : 0.5;
  const failures: string[] = [];
  for (const row of rows) {
    const r = read[row.tag];
    // B = marker 盒右缘（元素矩形，两引擎都是分数精度）；项首行正文首字符落在这里（悬挂缩进合同）。
    const B = read[row.markerTag].markerRight;
    if (!r.found || !Number.isFinite(B)) { failures.push(row.tag + "：行未渲染"); continue; }
    const want = predicted(row, B);
    if (r.leadText !== row.lead) failures.push(row.tag + "：行首空白在 DOM 中不可见 / 不完整（" + JSON.stringify(r.leadText) + " ≠ " + JSON.stringify(row.lead) + "）");
    if (r.wsSpans !== 2 * row.lead.length) failures.push(row.tag + "：间隙 widget " + r.wsSpans + " 个 ≠ 2 × 行首空白 " + row.lead.length);
    if (/\bcm-lp-list-line\b/.test(r.cls)) failures.push(row.tag + "：项内段落行不得挂 cm-lp-list-line");
    if (row.c > 0 && !/\bcm-lp-list-ws\b/.test(r.cls)) failures.push(row.tag + "：缺 cm-lp-list-ws 行装饰");
    // 精确判据：每个间隙的列边界（前半左缘 / 后半右缘）= X(data-col)（元素矩形，≤ 0.5px）。
    const u = B / row.bodyUnits;
    const X = (j: number) => (j <= row.k ? (j * B) / row.k : B + (j - row.k) * u);
    for (const gap of r.spans) {
      if (!(Math.abs(gap.x - X(gap.col)) <= 0.5)) failures.push(row.tag + "：第 " + gap.col + " 列边界（" + (gap.lead ? "前半左缘" : "后半右缘") + "）" + gap.x.toFixed(2) + " ≠ X = " + X(gap.col).toFixed(2));
    }
    // 每个字符的起止列：前半间隙的列 = 起始列，后半间隙的列 = 终止列（tab 跨它展开的列）。
    let walk = 0;
    row.lead.split("").forEach((ch, i) => {
      const a = r.spans[2 * i], b = r.spans[2 * i + 1];
      const next = walk + (ch === "\t" ? 4 - (walk % 4) : 1);
      if (!a || !b || a.col !== walk || b.col !== next || !a.lead || b.lead) failures.push(row.tag + "：第 " + i + " 个行首空白字符的间隙列号 " + a?.col + "→" + b?.col + " ≠ " + walk + "→" + next);
      walk = next;
    });
    const end = r.spans.length ? r.spans[r.spans.length - 1].right : 0;
    if (!(Math.abs(r.textX - want.textX) <= rangeTol)) failures.push(row.tag + "：正文首字符 " + r.textX.toFixed(2) + " ≠ X(c) = " + want.textX.toFixed(2) + "（c=" + row.c + " k=" + row.k + "）");
    // 回归：c = k 与 c = 0 与修订前逐值相同（修订前 = 本项 marker 行正文列 B / 正文左缘）。
    if (row.c === row.k && !(Math.abs(end - B) <= 0.1)) failures.push(row.tag + "：c = k 行首空白终点 " + end.toFixed(3) + " 与项正文列 B " + B.toFixed(3) + " 偏差 > 0.1px");
    if (row.c === 0 && !(Math.abs(r.textX - refText) <= 0.1)) failures.push(row.tag + "：c = 0 正文 " + r.textX.toFixed(3) + " 不在正文左缘（顶层段落 " + refText.toFixed(3) + "）");
    if (row.wrap) {
      if (r.rowStarts.length < 2) failures.push(row.tag + "：长行没有折行（fixture 失效）");
      r.rowStarts.slice(1).forEach((x, i) => { if (!(Math.abs(x - want.textX) <= rangeTol + 0.5)) failures.push(row.tag + "：第 " + (i + 2) + " 屏行左缘 " + x.toFixed(2) + " ≠ X(c) = " + want.textX.toFixed(2)); });
    }
  }
  expect(failures, label + "：" + failures.length + " 条违反 L1（共 " + rows.length + " 行）\n" + failures.slice(0, 20).join("\n")).toEqual([]);
}

for (const width of [1280, 640, 320]) {
  test("L1：列表类型 × 深度 1–3 × 行首列数（0 / 1 / k−1 / k / k+1 / k+3 / tab / 混排）× 紧邻 / 第二段 × 软折行 " + width, async ({ page, browserName }) => {
    const narrow = width < 500;
    await openDoc(page, width, undefined, narrow ? NARROW.doc : DOC);
    await assertMapping(page, "栏宽 " + width, browserName === "webkit", narrow ? NARROW.rows : ROWS);
    // Alex 现场：Cfield 前 1 个空格，所属项是二级项 bbfield（k = 6），落在 B / 6。
    const f = await readRows(page, ["bbfield", "Cfield"]);
    expect(f["Cfield"].spans.length, "Alex 现场：行首 1 个空格两侧各一个间隙").toBe(2);
    expect(Math.abs(f["Cfield"].spans[1].right - f["bbfield"].markerRight / 6), "Alex 现场 C = X(1) = B_bb / 6").toBeLessThanOrEqual(0.5);
    // 引用内的同形行（change show-quote-leading-whitespace-dec13）：分隔符之后的空白按同一份 X(j) 从引用内容左缘起映射——
    // `>   qb`（c = k = 2）与 `qa` 正文同 x，`>  qc`（c = 1）落在 X(1) = B / 2；列表外普通段落按自然宽（裁决 1 = A）。
    // 细则与分布级断言见 quote-leading-whitespace-dec13.spec.ts。
    const q = await readRows(page, ["qa quoted", "qb quoted", "qc quoted", "qz plainquote", "nb outside"]);
    expect(Math.abs(q["qb quoted"].textX - q["qa quoted"].textX), "引用内 c = k 续行与项正文同 x").toBeLessThanOrEqual(1.05);
    const half = (q["qa quoted"].textX - q["qz plainquote"].textX) / 2;
    expect(Math.abs(q["qa quoted"].textX - q["qc quoted"].textX - half), "引用内 c = 1 续行落在 X(1) = B / 2").toBeLessThanOrEqual(1.05);
    expect(q["qb quoted"].wsSpans, "引用内 c = 2：两个空白各两半间隙").toBe(4);
    expect(q["qc quoted"].wsSpans, "引用内 c = 1：一个空白两半间隙").toBe(2);
    expect(q["nb outside"].wsSpans, "列表外普通段落不挂 cm-lp-ws").toBe(0);
    expect(q["nb outside"].textX, "列表外普通段落 1 个空格按自然宽（< 6px）").toBeLessThan(6);
    expect(q["nb outside"].textX).toBeGreaterThan(1);
    expect(await readDocument(page), "渲染不改写文档").toBe(narrow ? NARROW.doc : DOC);
  });
}

test("L1：编辑器字号 32px 档几何同样成立（空格自然宽随字体重测）", async ({ page, browserName }) => {
  await openDoc(page, 1280, 32);
  await assertMapping(page, "32px", browserName === "webkit");
});

test("L3：光标进入行首空白 / 正文起点后几何不变", async ({ page }) => {
  await openDoc(page, 1280);
  const sample = ROWS.filter((r) => r.c > 0 && !r.wrap).filter((_, i) => i % 5 === 0);
  const before = await readRows(page, sample.map((r) => r.tag));
  for (const row of sample) {
    for (const offset of [0, 1, row.lead.length]) {
      await page.evaluate(({ tag, offset }) => {
        const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        const at = view.state.doc.toString().indexOf(tag);
        view.focus();
        view.dispatch({ selection: { anchor: view.state.doc.lineAt(at).from + offset } });
      }, { tag: row.tag, offset });
      await page.waitForTimeout(30);
      const after = (await readRows(page, [row.tag]))[row.tag];
      const endOf = (x: Reading) => (x.spans.length ? x.spans[x.spans.length - 1].right : NaN);
      expect(Math.abs(endOf(after) - endOf(before[row.tag])), row.tag + " 光标在第 " + offset + " 个字符").toBeLessThanOrEqual(0.1);
    }
  }
});

async function lineFromOf(page: Page, tag: string): Promise<number> {
  return page.evaluate((t) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    return view.state.doc.lineAt(view.state.doc.toString().indexOf(t)).from;
  }, tag);
}
async function setHead(page: Page, pos: number) {
  await page.evaluate((p) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: p } });
  }, pos);
  await page.waitForTimeout(40);
}
async function headPos(page: Page): Promise<number> {
  return page.evaluate(() => (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view.state.selection.main.head);
}
async function caretX(page: Page): Promise<number> {
  return page.locator(".cm-cursor-primary").first().evaluate((el) => el.getBoundingClientRect().left);
}

/** L5 光标落位的轮询上限（慢帧 / 慢机下光标层重画可晚数百 ms；真偏差不会自行消失，超时即红）。 */
const CARET_POLL_MS = 4_000;

test("L5：⌃F / ⌃B 与 ← / → 逐字符走过行首空白（无原子步），光标画在 X(j)（assoc = ±1 都对拍）；行首 ⌃D 可见地左移一格且一次撤销复原", async ({ page, browserName }) => {
  test.setTimeout(300_000);
  await openDoc(page, 1280);
  // 光标横向取 .cm-cursor-primary 元素矩形的中线（CM 光标 margin-left −0.6px），相对正文左缘；WebKit 的
  // coordsAtPos 截断误差上限 1.05px（评审 r1-delta P3-a）。
  const tol = browserName === "webkit" ? 1.05 : 0.5;
  const caretAt = async () => page.evaluate(() => {
    const c = document.querySelector(".cm-cursor-primary")!.getBoundingClientRect();
    const ref = Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes("wsref"))!.getBoundingClientRect().left;
    return c.left + c.width / 2 - ref;
  });
  // 光标落位：轮询到 ≤ tol，再等两帧复读一次仍 ≤ tol（防「一瞬间正确」的读数；慢帧下光标层重画晚于事务，见 CARET_POLL_MS）。
  const caretSettlesAt = async (target: number, message: string) => {
    await expect.poll(async () => Math.abs((await caretAt()) - target), { message, timeout: CARET_POLL_MS, intervals: [25, 50, 100] }).toBeLessThanOrEqual(tol);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(Math.abs((await caretAt()) - target), message + "（复读：落位后又被挪走）").toBeLessThanOrEqual(tol);
  };
  for (const row of ROWS.filter((r) => r.tag.startsWith("r-") && r.c > 0 && /^r-(ul|ol|task|ultab)-d[12]-/.test(r.tag) && (r.c === r.k || /\t/.test(r.lead)))) {
    const from = await lineFromOf(page, row.tag);
    const B = (await readRows(page, [row.markerTag]))[row.markerTag].markerRight;
    const u = B / row.bodyUnits;
    const X = (j: number) => (j <= row.k ? (j * B) / row.k : B + (j - row.k) * u);
    const colAt: number[] = [0];
    for (const ch of row.lead) colAt.push(colAt[colAt.length - 1] + (ch === "\t" ? 4 - (colAt[colAt.length - 1] % 4) : 1));
    // 每个位置分别以 assoc = −1 / +1 放光标，光标都必须画在该位置的列边界上。
    for (let i = 0; i <= row.lead.length; i++) {
      for (const assoc of [-1, 1]) {
        await page.evaluate(({ p, a }) => {
          const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
          view.focus();
          const ES = view.state.selection.constructor;
          view.dispatch({ selection: ES.create([ES.cursor(p, a)]) });
        }, { p: from + i, a: assoc });
        // 光标层随 CM 测量周期（rAF）重画：慢帧下固定睡眠读到上一位置的旧光标（CI 首跑实测 8.30 vs X(2) = 16.78，
        // 重试才绿）。改为轮询到光标落位或超时——真偏差持续存在，轮询超时照样判红（反向必红不受影响）。
        await caretSettlesAt(X(colAt[i]), row.tag + " 第 " + i + " 个位置 assoc=" + assoc + "：光标应画在 X(" + colAt[i] + ") = " + X(colAt[i]).toFixed(2));
      }
    }
    for (const [fwd, back] of [["Control+f", "Control+b"], ["ArrowRight", "ArrowLeft"]] as const) {
      await setHead(page, from);
      for (let i = 1; i <= row.lead.length; i++) {
        await page.keyboard.press(fwd);
        await page.waitForTimeout(30);
        expect(await headPos(page), row.tag + " " + fwd + " 第 " + i + " 次只前进一个字符").toBe(from + i);
        await caretSettlesAt(X(colAt[i]), row.tag + " " + fwd + " 第 " + i + " 次：光标画在 X(" + colAt[i] + ")");
      }
      for (let i = row.lead.length - 1; i >= 0; i--) {
        await page.keyboard.press(back);
        await page.waitForTimeout(30);
        expect(await headPos(page), row.tag + " " + back + " 逐字符后退").toBe(from + i);
        await caretSettlesAt(X(colAt[i]), row.tag + " " + back + " 后退到第 " + i + " 个位置：光标画在 X(" + colAt[i] + ")");
      }
    }
  }
  const row = ROWS.find((r) => r.tag.startsWith("r-ul-d2") && r.c === r.k)!;
  const before = await readRows(page, [row.tag, row.markerTag]);
  const from = await lineFromOf(page, row.tag);
  await setHead(page, from);
  await page.keyboard.press("Control+d");
  await page.waitForTimeout(80);
  expect(await readDocument(page)).toBe(DOC.slice(0, from) + DOC.slice(from + 1));
  const B = before[row.markerTag].markerRight;
  const endOf = (x: Reading) => (x.spans.length ? x.spans[x.spans.length - 1].right : NaN);
  const after = (await readRows(page, [row.tag]))[row.tag];
  expect(Math.abs(endOf(after) - ((row.k - 1) * B) / row.k), "⌃D 后行首空白终点 = X(k − 1)").toBeLessThanOrEqual(0.5);
  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(80);
  expect(await readDocument(page), "一次撤销复原文档").toBe(DOC);
  expect(Math.abs(endOf((await readRows(page, [row.tag]))[row.tag]) - B), "撤销后回到 B").toBeLessThanOrEqual(0.1);
});

test("点击行首空白落到最近列边界；选区高亮覆盖行首空白；复制得到源码原文", async ({ page }) => {
  await openDoc(page, 1280);
  const row = ROWS.find((r) => r.tag.startsWith("r-ol-d3") && r.c === r.k + 1)!;
  const from = await lineFromOf(page, row.tag);
  // 每一列 = [该字符前半间隙左缘, 后半间隙右缘]（元素矩形）；纵向取正文首字符的行盒中线。
  const cells = await page.evaluate((tag) => {
    const line = Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes(tag))!;
    const gaps = Array.from(line.querySelectorAll<HTMLElement>(".cm-lp-ws-gap")).map((el) => el.getBoundingClientRect());
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let y = NaN;
    for (let n = walker.nextNode(); n && !Number.isFinite(y); n = walker.nextNode()) {
      const t = n as Text;
      const i = t.data.search(/\S/);
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1);
      const b = r.getBoundingClientRect();
      y = b.top + b.height / 2;
    }
    const out: { left: number; right: number; y: number }[] = [];
    for (let i = 0; i + 1 < gaps.length; i += 2) out.push({ left: gaps[i].left, right: gaps[i + 1].right, y });
    return out;
  }, row.tag);
  expect(cells.length).toBe(row.c);
  for (let j = 0; j < cells.length; j++) {
    const w = cells[j].right - cells[j].left;
    await page.mouse.click(cells[j].left + w * 0.25, cells[j].y);
    await page.waitForTimeout(40);
    expect(await headPos(page), "第 " + j + " 格的 1/4 处 → 左边界").toBe(from + j);
    await page.mouse.click(cells[j].left + w * 0.75, cells[j].y);
    await page.waitForTimeout(40);
    expect(await headPos(page), "第 " + j + " 格的 3/4 处 → 右边界").toBe(from + j + 1);
  }
  await page.evaluate(({ a, b }) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: a, head: b } });
  }, { a: from, b: from + row.c + 3 });
  await page.waitForTimeout(60);
  const sel = await page.locator(".cm-selectionBackground").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, width: r.width })));
  expect(sel.filter((r) => r.width > 0).length).toBeGreaterThan(0);
  // CM 的选区层按文本 Range 画：从第一个空白字形起，行首前半间隙（≤ 半列）不着色，属观感边界（design §4）。
  expect(Math.min(...sel.filter((r) => r.width > 0).map((r) => r.left)), "选区从行首第一列内起").toBeLessThanOrEqual((cells[0].left + cells[0].right) / 2);
  // 读 copy 事件里编辑器写入的 text/plain（window 冒泡阶段，在编辑器的 copy 处理之后），两引擎同一通道、不需剪贴板权限。
  await page.evaluate(() => { (window as unknown as { __wsCopied?: string }).__wsCopied = undefined; window.addEventListener("copy", (e) => { (window as unknown as { __wsCopied?: string }).__wsCopied = e.clipboardData?.getData("text/plain"); }, { once: true }); });
  await page.keyboard.press("Meta+c");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __wsCopied?: string }).__wsCopied), { message: "复制 = 源码切片（含行首空白）" }).toBe(DOC.slice(from, from + row.c + 3));
});

test("L6：项内段落行的正文起点与行首空白内部走普通 IME 路径，提交的字符不进字距段（CDP 真引擎组合）", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CDP 只存在于 Chromium；WebKit 原生 IME 归真机人工探针");
  await openDoc(page, 1280);
  const cdp = await page.context().newCDPSession(page);
  for (const [prefix, at, lead] of [["r-ul-d1", "text", null], ["r-ol-d2", "inside", null], ["r-task-d1", "text", null], ["r-ultab-d2", "text", "\t  "]] as const) {
    const row = ROWS.find((r) => r.tag.startsWith(prefix) && (lead === null ? r.c === r.k : r.lead === lead))!;
    const from = await lineFromOf(page, row.tag);
    const pos = at === "text" ? from + row.lead.length : from + 1;
    await setHead(page, pos);
    const base = await readDocument(page);
    await cdp.send("Input.imeSetComposition", { text: "s", selectionStart: 1, selectionEnd: 1 });
    await expect.poll(() => readDocument(page)).toBe(base.slice(0, pos) + "s" + base.slice(pos));
    await cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
    await expect.poll(() => readDocument(page), { message: row.tag + " 组合删空回到基线" }).toBe(base);
    // 组合期（评审 r1 P2-2）：候选按自然宽显示、不进任何带宽度调整的节点；正文起点组合时候选从 X(c) 起，
    // 其后的字符紧接候选（没有额外间隔）。
    await cdp.send("Input.imeSetComposition", { text: "shi", selectionStart: 3, selectionEnd: 3 });
    await expect.poll(() => readDocument(page)).toBe(base.slice(0, pos) + "shi" + base.slice(pos));
    const during = await page.evaluate((tag) => {
      const line = Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes(tag))!;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n as Text;
        const i = t.data.indexOf("shi");
        if (i < 0) continue;
        const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 3);
        const box = r.getBoundingClientRect();
        let nextLeft = NaN;
        if (t.data.length > i + 3) { const after = document.createRange(); after.setStart(t, i + 3); after.setEnd(t, i + 4); nextLeft = after.getBoundingClientRect().left; }
        const ref = document.createElement("span");
        const cs = getComputedStyle(t.parentElement!);
        ref.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
        for (const prop of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontFeatureSettings", "fontVariationSettings", "fontKerning"] as const) ref.style[prop] = cs[prop];
        ref.textContent = "shi";
        document.body.appendChild(ref);
        const natural = ref.getBoundingClientRect().width;
        ref.remove();
        const wsref = Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes("wsref"))!.getBoundingClientRect().left;
        return { width: box.width, natural, left: box.left - wsref, nextLeft, right: box.right, spacing: getComputedStyle(t.parentElement!).letterSpacing };
      }
      return null;
    }, row.tag);
    expect(during, row.tag + "（" + at + "）组合中候选在 DOM 里").not.toBeNull();
    expect(Math.abs(during!.width - during!.natural), row.tag + "（" + at + "）组合中候选按自然宽（" + during!.width.toFixed(2) + " vs " + during!.natural.toFixed(2) + "，字距 " + during!.spacing + "）").toBeLessThanOrEqual(0.5);
    if (Number.isFinite(during!.nextLeft)) expect(Math.abs(during!.nextLeft - during!.right), row.tag + " 候选后的字符紧接候选").toBeLessThanOrEqual(0.5);
    if (at === "text") {
      const B = (await readRows(page, [row.markerTag]))[row.markerTag].markerRight;
      const u = B / row.bodyUnits;
      const Xc = row.c <= row.k ? (row.c * B) / row.k : B + (row.c - row.k) * u;
      expect(Math.abs(during!.left - Xc), row.tag + " 正文起点组合：候选从 X(c) 起（" + during!.left.toFixed(2) + " vs " + Xc.toFixed(2) + "）").toBeLessThanOrEqual(0.5);
    }
    await cdp.send("Input.imeSetComposition", { text: "sh", selectionStart: 2, selectionEnd: 2 });
    await cdp.send("Input.insertText", { text: "是" });
    await expect.poll(() => readDocument(page)).toBe(base.slice(0, pos) + "是" + base.slice(pos));
    await page.waitForTimeout(120);
    const placed = await page.evaluate((tag) => {
      const line = Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes(tag))!;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n as Text;
        if (t.data.includes("是")) return { inWs: !!t.parentElement?.closest(".cm-lp-ws-tab, .cm-lp-ws-gap") };
      }
      return null;
    }, row.tag);
    expect(placed, row.tag + " 提交的字符在 DOM 里").not.toBeNull();
    expect(placed!.inWs, row.tag + "（" + at + "）：提交的字符不在行首空白的装饰节点里").toBe(false);
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page), { message: row.tag + " 一次撤销" }).toBe(base);
  }
});
