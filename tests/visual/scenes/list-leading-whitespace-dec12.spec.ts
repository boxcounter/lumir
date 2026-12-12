// 项内段落行的行首空白可见与列映射几何（change show-list-leading-whitespace-dec12；合同 docs/specs/lists.md
// L1 / L3 / L5 / L6，living spec editor-live-preview「列表项段落行的行首空白可见与列映射几何」）。
//
// 结构 / 几何断言，无像素基线。几何一律取元素 / Range 矩形，不用 coordsAtPos。WebKit 对文本 run 的 Range
// 矩形做整数截断（WKWebView 探针与 Playwright WebKit 实测），所以精确判据（≤ 0.5 / 0.1px）取**元素矩形**：
// 行首空白装饰段 .cm-lp-ws 的左右缘、marker 盒右缘（= 项正文列 B）、行元素左缘（= 正文左缘）；逐字符的
// Range 读数只作补充，WebKit 下容差放宽到 1.05px（截断误差上限）。两引擎各跑一次（webkit-realua 项目）：
// 空格自然宽的 canvas / DOM 差（0.2px / 列）只在 WebKit 出现，只跑 chromium 证不到实测扣除的必要性。期望值由本文件的独立模型算出：k 与列宽只读源码文本，
// B 取同一渲染里该项 marker 行正文首字符 x（项首行几何不在本 change 的改动面内，由 lists.spec.ts /
// lists-hanging-indent.spec.ts 钉住），u = B ÷ 本项正文列的单位数（嵌套增量 = 1 单位的独立递推）。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";

const cols = (text: string): number => { let c = 0; for (const ch of text) c += ch === "\t" ? 4 - (c % 4) : 1; return c; };

interface Kind { name: string; marker: string; width: number }
// width = 显示标记单位数（标签长 + 任务框 3.5 + 1）；单项组的有序显示编号 = 源码数字（N1）。
const KINDS: Kind[] = [
  { name: "ul", marker: "-", width: 2 },
  { name: "ol", marker: "1.", width: 3 },
  { name: "olten", marker: "10.", width: 4 },
  { name: "task", marker: "- [ ]", width: 5.5 },
];

interface Row { tag: string; lead: string; c: number; k: number; bodyUnits: number; markerTag: string; wrap: boolean }
const FILLER = " synthetic filler words for observing the soft wrap left edge of this continuation row, long enough to wrap twice at the narrow width";

function buildDoc(): { doc: string; rows: Row[] } {
  const lines: string[] = ["# 行首空白列映射（合成 fixture）", "", "wsref top paragraph", ""];
  const rows: Row[] = [];
  for (const kind of KINDS) {
    for (let depth = 1; depth <= 3; depth++) {
      let indent = "";
      let body = 0;
      let markerLine = "";
      const markerTag = "item-" + kind.name + "-d" + depth;
      for (let d = 1; d <= depth; d++) {
        markerLine = indent + kind.marker + " " + (d === depth ? markerTag : "parent-" + kind.name + "-" + depth + "-" + d);
        lines.push(markerLine);
        body = d === 1 ? kind.width : body + 1 + kind.width;
        // 子项缩进 = 父项的 CommonMark 内容列（任务框不计，否则任务子项会变成缩进代码块）。
        indent = " ".repeat(cols(indent + kind.marker.replace(/ \[[ xX]\]$/, "")) + 1);
      }
      const k = cols(markerLine.slice(0, markerLine.indexOf(markerTag)));
      const leads = [...new Set(["", " ", " ".repeat(Math.max(1, k - 1)), " ".repeat(k), " ".repeat(k + 1), " ".repeat(k + 3), "\t", " \t"])];
      const add = (lead: string, wrap: boolean, prefix: string) => {
        const tag = prefix + "-" + kind.name + "-d" + depth + "-" + rows.length;
        lines.push(lead + tag + (wrap ? FILLER : " body"));
        rows.push({ tag, lead, c: cols(lead), k, bodyUnits: body, markerTag, wrap });
      };
      for (const lead of leads) add(lead, false, "r");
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
  lines.push("> - qa quoted", ">   qb quoted", ">  qc quoted", "", "- na", "", " nb outside", "", "tail paragraph");
  return { doc: lines.join("\n"), rows };
}

const { doc: DOC, rows: ROWS } = buildDoc();

async function openDoc(page: Page, width: number, fontSize?: number) {
  // 整篇都要在视口内渲染（CM 只渲染视口附近），窄栏与大字号折行多，取更高的视口。
  await page.setViewportSize({ width, height: fontSize && fontSize > 20 ? 26000 : width < 1000 ? 16000 : 9000 });
  await stubTauri(page, { entries: [{ path: "ws.md", kind: "file", size: DOC.length, mtime_ms: 0 }], files: { "ws.md": DOC }, ...(fontSize ? { config: { font_size: fontSize } } : {}) });
  await page.goto("/");
  await page.locator('.ft-row[title="ws.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("tail paragraph");
  await expect.poll(() => page.locator(".cm-lp-list-ws").count(), { timeout: 5000 }).toBeGreaterThan(50);
  await page.waitForTimeout(150);
}

interface Span { text: string; left: number; right: number }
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
          if (ch !== " " && rect.width > 0 && rect.top > lastTop + 2) { rowStarts.push(rect.left - ref); lastTop = rect.top; }
        }
      }
      // marker 行 / 对照行：正文首字符取目标串自身（marker widget 已跳过）。
      if (!/^[rwp]-/.test(tag)) textX = firstCharX(tag) - ref;
      const spans = Array.from(line.querySelectorAll<HTMLElement>(".cm-lp-ws")).map((el) => { const b = el.getBoundingClientRect(); return { text: el.textContent ?? "", left: b.left - ref, right: b.right - ref }; });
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

async function assertMapping(page: Page, label: string, webkit: boolean) {
  const markerTags = [...new Set(ROWS.map((r) => r.markerTag))];
  const read = await readRows(page, [...ROWS.map((r) => r.tag), ...markerTags]);
  const refText = (read as unknown as Record<string, { textX: number }>).__refText.textX;
  const rangeTol = webkit ? 1.05 : 0.5;
  const failures: string[] = [];
  for (const row of ROWS) {
    const r = read[row.tag];
    // B = marker 盒右缘（元素矩形，两引擎都是分数精度）；项首行正文首字符落在这里（悬挂缩进合同）。
    const B = read[row.markerTag].markerRight;
    if (!r.found || !Number.isFinite(B)) { failures.push(row.tag + "：行未渲染"); continue; }
    const want = predicted(row, B);
    if (r.leadText !== row.lead) failures.push(row.tag + "：行首空白在 DOM 中不可见 / 不完整（" + JSON.stringify(r.leadText) + " ≠ " + JSON.stringify(row.lead) + "）");
    if (row.c > 0 && r.wsSpans === 0) failures.push(row.tag + "：缺 cm-lp-ws 装饰");
    if (/\bcm-lp-list-line\b/.test(r.cls)) failures.push(row.tag + "：项内段落行不得挂 cm-lp-list-line");
    if (row.c > 0 && !/\bcm-lp-list-ws\b/.test(r.cls)) failures.push(row.tag + "：缺 cm-lp-list-ws 行装饰");
    // 精确判据：每个装饰段的左右缘 = 它首尾列的 X（元素矩形，≤ 0.5px）。
    let col = 0;
    let at = 0;
    for (const span of r.spans) {
      const startCol = col;
      for (const ch of span.text) col += ch === "\t" ? 4 - (col % 4) : 1;
      at += span.text.length;
      const u = B / row.bodyUnits;
      const X = (j: number) => (j <= row.k ? (j * B) / row.k : B + (j - row.k) * u);
      if (!(Math.abs(span.left - X(startCol)) <= 0.5) || !(Math.abs(span.right - X(col)) <= 0.5)) failures.push(row.tag + "：装饰段 " + JSON.stringify(span.text) + " [" + span.left.toFixed(2) + ", " + span.right.toFixed(2) + "] ≠ [X(" + startCol + "), X(" + col + ")] = [" + X(startCol).toFixed(2) + ", " + X(col).toFixed(2) + "]");
    }
    if (row.c > 0 && at !== row.lead.length) failures.push(row.tag + "：装饰段只覆盖了 " + at + " / " + row.lead.length + " 个行首空白字符");
    const end = r.spans.length ? r.spans[r.spans.length - 1].right : 0;
    // 逐字符 Range 读数（WebKit 截断，容差放宽）。
    want.lefts.forEach((x, i) => { if (!(Math.abs(r.lefts[i] - x) <= rangeTol)) failures.push(row.tag + "：第 " + i + " 个空白左缘 " + r.lefts[i]?.toFixed(2) + " ≠ X = " + x.toFixed(2)); });
    if (!(Math.abs(r.textX - want.textX) <= rangeTol)) failures.push(row.tag + "：正文首字符 " + r.textX.toFixed(2) + " ≠ X(c) = " + want.textX.toFixed(2) + "（c=" + row.c + " k=" + row.k + "）");
    // 回归：c = k 与 c = 0 与修订前逐值相同（修订前 = 本项 marker 行正文列 B / 正文左缘）。
    if (row.c === row.k && !(Math.abs(end - B) <= 0.1)) failures.push(row.tag + "：c = k 行首空白终点 " + end.toFixed(3) + " 与项正文列 B " + B.toFixed(3) + " 偏差 > 0.1px");
    if (row.c === 0 && !(Math.abs(r.textX - refText) <= 0.1)) failures.push(row.tag + "：c = 0 正文 " + r.textX.toFixed(3) + " 不在正文左缘（顶层段落 " + refText.toFixed(3) + "）");
    if (row.wrap) {
      if (r.rowStarts.length < 2) failures.push(row.tag + "：长行没有折行（fixture 失效）");
      r.rowStarts.slice(1).forEach((x, i) => { if (!(Math.abs(x - want.textX) <= rangeTol + 0.5)) failures.push(row.tag + "：第 " + (i + 2) + " 屏行左缘 " + x.toFixed(2) + " ≠ X(c) = " + want.textX.toFixed(2)); });
    }
  }
  expect(failures, label + "：" + failures.length + " 条违反 L1（共 " + ROWS.length + " 行）\n" + failures.slice(0, 20).join("\n")).toEqual([]);
}

for (const width of [1280, 640]) {
  test("L1：列表类型 × 深度 1–3 × 行首列数（0 / 1 / k−1 / k / k+1 / k+3 / tab / 混排）× 紧邻 / 第二段 × 软折行 " + width, async ({ page, browserName }) => {
    await openDoc(page, width);
    await assertMapping(page, "栏宽 " + width, browserName === "webkit");
    // Alex 现场：Cfield 前 1 个空格，所属项是二级项 bbfield（k = 6），落在 B / 6。
    const f = await readRows(page, ["bbfield", "Cfield"]);
    expect(f["Cfield"].spans.length, "Alex 现场：行首 1 个空格有装饰段").toBe(1);
    expect(Math.abs(f["Cfield"].spans[0].right - f["bbfield"].markerRight / 6), "Alex 现场 C = X(1) = B_bb / 6").toBeLessThanOrEqual(0.5);
    // 已知边界：引用内续行仍隐藏、落在正文列；列表外普通段落按自然宽（裁决 1 = A）。
    const q = await readRows(page, ["qa quoted", "qb quoted", "qc quoted", "nb outside"]);
    expect(Math.abs(q["qb quoted"].textX - q["qa quoted"].textX), "引用内 3 空格续行落在正文列（修订前口径）").toBeLessThanOrEqual(1.05);
    expect(Math.abs(q["qc quoted"].textX - q["qa quoted"].textX), "引用内 2 空格续行落在正文列（修订前口径）").toBeLessThanOrEqual(1.05);
    expect(q["qb quoted"].wsSpans + q["qc quoted"].wsSpans, "引用内不挂 cm-lp-ws").toBe(0);
    expect(q["nb outside"].wsSpans, "列表外普通段落不挂 cm-lp-ws").toBe(0);
    expect(q["nb outside"].textX, "列表外普通段落 1 个空格按自然宽（< 6px）").toBeLessThan(6);
    expect(q["nb outside"].textX).toBeGreaterThan(1);
    expect(await readDocument(page), "渲染不改写文档").toBe(DOC);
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

test("L5：⌃F / ⌃B 与 ← / → 逐字符走过行首空白（无原子步），光标 x 单调逐格；行首 ⌃D 可见地左移一格且一次撤销复原", async ({ page }) => {
  await openDoc(page, 1280);
  for (const row of ROWS.filter((r) => r.tag.startsWith("r-") && r.c > 0 && (r.c === r.k || r.lead === "\t"))) {
    const from = await lineFromOf(page, row.tag);
    for (const [fwd, back] of [["Control+f", "Control+b"], ["ArrowRight", "ArrowLeft"]] as const) {
      await setHead(page, from);
      let prevX = await caretX(page);
      for (let i = 1; i <= row.lead.length; i++) {
        await page.keyboard.press(fwd);
        await page.waitForTimeout(30);
        expect(await headPos(page), row.tag + " " + fwd + " 第 " + i + " 次只前进一个字符").toBe(from + i);
        const x = await caretX(page);
        expect(x, row.tag + " " + fwd + " 第 " + i + " 次光标右移一格").toBeGreaterThan(prevX + 1);
        prevX = x;
      }
      for (let i = row.lead.length - 1; i >= 0; i--) {
        await page.keyboard.press(back);
        await page.waitForTimeout(30);
        expect(await headPos(page), row.tag + " " + back + " 逐字符后退").toBe(from + i);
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
  const cells = await page.evaluate((tag) => {
    const line = Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes(tag))!;
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    const out: { left: number; right: number; y: number }[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      for (let i = 0; i < t.data.length; i++) {
        if (t.data[i] !== " ") return out;
        const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1);
        const b = r.getBoundingClientRect();
        out.push({ left: b.left, right: b.right, y: b.top + b.height / 2 });
      }
    }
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
  expect(Math.min(...sel.filter((r) => r.width > 0).map((r) => r.left)), "选区从行首（第一个空白的左缘）起").toBeLessThanOrEqual(cells[0].left + 1);
  // 读 copy 事件里编辑器写入的 text/plain（window 冒泡阶段，在编辑器的 copy 处理之后），两引擎同一通道、不需剪贴板权限。
  await page.evaluate(() => { (window as unknown as { __wsCopied?: string }).__wsCopied = undefined; window.addEventListener("copy", (e) => { (window as unknown as { __wsCopied?: string }).__wsCopied = e.clipboardData?.getData("text/plain"); }, { once: true }); });
  await page.keyboard.press("Meta+c");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __wsCopied?: string }).__wsCopied), { message: "复制 = 源码切片（含行首空白）" }).toBe(DOC.slice(from, from + row.c + 3));
});

test("L6：项内段落行的正文起点与行首空白内部走普通 IME 路径，提交的字符不进字距段（CDP 真引擎组合）", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CDP 只存在于 Chromium；WebKit 原生 IME 归真机人工探针");
  await openDoc(page, 1280);
  const cdp = await page.context().newCDPSession(page);
  for (const [prefix, at] of [["r-ul-d1", "text"], ["r-ol-d2", "inside"], ["r-task-d1", "text"]] as const) {
    const row = ROWS.find((r) => r.tag.startsWith(prefix) && r.c === r.k)!;
    const from = await lineFromOf(page, row.tag);
    const pos = at === "text" ? from + row.lead.length : from + 1;
    await setHead(page, pos);
    const base = await readDocument(page);
    await cdp.send("Input.imeSetComposition", { text: "s", selectionStart: 1, selectionEnd: 1 });
    await expect.poll(() => readDocument(page)).toBe(base.slice(0, pos) + "s" + base.slice(pos));
    await cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
    await expect.poll(() => readDocument(page), { message: row.tag + " 组合删空回到基线" }).toBe(base);
    await cdp.send("Input.imeSetComposition", { text: "sh", selectionStart: 2, selectionEnd: 2 });
    await cdp.send("Input.insertText", { text: "是" });
    await expect.poll(() => readDocument(page)).toBe(base.slice(0, pos) + "是" + base.slice(pos));
    await page.waitForTimeout(120);
    const placed = await page.evaluate((tag) => {
      const line = Array.from(document.querySelectorAll<HTMLElement>(".cm-line")).find((el) => (el.textContent ?? "").includes(tag))!;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n as Text;
        if (t.data.includes("是")) return { inWs: !!t.parentElement?.closest(".cm-lp-ws") };
      }
      return null;
    }, row.tag);
    expect(placed, row.tag + " 提交的字符在 DOM 里").not.toBeNull();
    expect(placed!.inWs, row.tag + "（" + at + "）：提交的字符不在 cm-lp-ws 字距段里").toBe(false);
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page), { message: row.tag + " 一次撤销" }).toBe(base);
  }
});
