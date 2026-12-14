// 引用与 callout 容器链里的行首空白可见与列带几何（change show-quote-leading-whitespace-dec13；合同 editor-live-preview
// 「引用与 callout 容器链里的行首空白可见与列带几何」与「Markdown 渲染保真」(e)–(i)）。
//
// 结构 / 几何断言，无像素基线，两引擎各跑一次（webkit-realua）。期望值由本文件的独立模型算出：k 与列数只读源码文本；
// B（项正文列像素）取同一渲染里该项 marker 行正文首字符 x 减 marker 盒左缘；u = B ÷ 本项正文列的单位数；容器内容左缘
// 取行盒左缘 + 竖线宽 + 内距（计算样式）；空格自然宽取同一容器里「多一个空格」的对照行之差。
// 输入分布：容器链 {引用, 两层引用, callout, 引用里的 ul / ol / 任务, ul / ol / 任务里的引用, ul 里的 callout,
// ul 里的引用里的 ul} × 行首空白（0..k+2 列、tab、lazy）× 光标（不在行 / 在行内）× 栏宽 {1280, 640} × 软折行。
// 判据：
//   W1 非语法空白在 DOM 里可见（行内文本含这些字符，光标不在行时也在）；
//   W2 正文首字符 x = 模型值（引用里的列表段落行：内容左缘 + X(c)；列表项里的引用行：内容左缘 + 自然宽 ×（c − k）⁺；
//      引用段落的 lazy 行：内容左缘 + 自然宽 × c）；
//   W3 竖线不随本行空白移动：同一引用块各行的行盒左缘（= 自层竖线左缘）相同；列表项里的引用行竖线落在项正文列 B；
//   W4 光标进入该行后，列表项带的右缘与竖线 x 不变（只允许 \`>\` 与分隔符显露）；
//   W5 软折行：引用里的列表段落行第 2 屏行落在内容左缘 + X(c)，列表项里的引用行落在内容左缘。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/引用与 callout 容器链里的行首空白可见与列带几何
// Guards: openspec:editor-live-preview/Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）
// Guards: openspec:editor-live-preview/引用前缀 `>` 与 callout 内容行的显露口径

const cols = (text: string): number => { let c = 0; for (const ch of text) c += ch === "\t" ? 4 - (c % 4) : 1; return c; };
const LONG = " filler words that keep going across the reading column until this continuation must wrap onto a second visual row for sure, then a few more";

type Expect =
  | { kind: "listPara"; marker: string; c: number; k: number; units: number }
  | { kind: "quoteInItem"; marker: string; c: number; k: number; head: string }
  | { kind: "lazyPara"; ref: string; natRef: string; c: number }
  | { kind: "lazyInItem"; marker: string; ref: string; natRef: string; extra: number };

interface Row { tag: string; exp: Expect; wrap: boolean; lead: string }

function build(): { doc: string; rows: Row[] } {
  // natqa / natwide：同一引用段落里差 20 个空格的对照行，给出引用正文字号下的空格自然宽（WebKit 的 Range 读数截成整数，
  // 除以 20 后误差 ≤ 0.05px）。
  const lines: string[] = ["# 引用行首空白（合成 fixture）", "", "topref paragraph", "", "> natqa ref", ">" + " ".repeat(21) + "natwide ref", ""];
  const rows: Row[] = [];
  const push = (tag: string, exp: Expect, lead: string, wrap = false) => rows.push({ tag, exp, wrap, lead });
  // 引用里的列表（ul / ol / 任务），c 从分隔符之后量。
  for (const [name, marker, units, k] of [["ul", "- ", 2, 2], ["ol", "1. ", 3, 3], ["tk", "- [ ] ", 5.5, 6]] as const) {
    for (const [qname, q] of [["q", "> "], ["n", "> > "], ["c", "> "]] as const) {
      const head = qname + name + "mk";
      if (qname === "c") lines.push("> [!tip] Callout " + head);
      lines.push(q + marker + head + " item");
      const leads = [" ", " ".repeat(k - 1), " ".repeat(k), " ".repeat(k + 1), " ".repeat(k + 2), "\t"];
      for (const [i, ws] of [...new Set(leads)].entries()) {
        const tag = qname + name + "p" + i;
        lines.push(q + ws + tag + " body");
        push(tag, { kind: "listPara", marker: head, c: cols(q + ws) - cols(q), k, units }, ws);
      }
      const wtag = qname + name + "w";
      lines.push(q + " ".repeat(k + 1) + wtag + LONG);
      push(wtag, { kind: "listPara", marker: head, c: k + 1, k, units }, " ".repeat(k + 1), true);
      lines.push("");
    }
  }
  // 列表项里的引用（ul / ol / 任务 / callout / 引用里的列表）。
  for (const [name, marker, inds] of [["iul", "- ", ["  ", "   ", "\t"]], ["iol", "1. ", ["   ", "    "]], ["itk", "- [ ] ", ["  ", "     "]]] as const) {
    const mk = name + "mk";
    lines.push(marker + mk + " item");
    const k = cols(marker);
    const head = name + "h";
    lines.push(inds[0] + "> " + head + " quote head");
    for (const [i, ind] of inds.entries()) {
      const tag = name + "q" + i;
      lines.push(ind + "> " + tag + " body");
      push(tag, { kind: "quoteInItem", marker: mk, c: cols(ind), k, head }, ind);
    }
    const wtag = name + "w";
    lines.push(inds[0] + "> " + wtag + LONG);
    push(wtag, { kind: "quoteInItem", marker: mk, c: cols(inds[0]), k, head }, inds[0], true);
    // lazy：省掉 \`>\`（缩进 = k / k − 1 / 0 / k + 1）。
    const lz = name + "lz";
    lines.push(inds[0] + "> " + lz + "ref paragraph");
    lines.push(inds[0] + ">  " + lz + "nat paragraph");
    for (const [i, ws] of [" ".repeat(k), " ".repeat(Math.max(1, k - 1)), "", " ".repeat(k + 1)].entries()) {
      // 先接回 \`>\` 行再写 lazy 行：每个 lazy 行都接在同一段落里。
      const tag = lz + i;
      lines.push(ws + tag + " lazy");
      push(tag, { kind: "lazyInItem", marker: mk, ref: lz + "ref", natRef: lz + "nat", extra: Math.max(0, cols(ws) - (name === "itk" ? 6 : k)) }, ws);
    }
    lines.push("");
  }
  lines.push("- cimk item", "  > [!tip] Callout in item", "  > cicq body", "  >  cicx body", "");
  push("cicq", { kind: "quoteInItem", marker: "cimk", c: 2, k: 2, head: "cicq" }, "  ");
  lines.push("- qlmk item", "  > - qlimk inner", "  >   qlip body", "  >    qlix body", "");
  push("qlip", { kind: "listPara", marker: "qlimk", c: 2, k: 2, units: 2 }, "  ");
  push("qlix", { kind: "listPara", marker: "qlimk", c: 3, k: 2, units: 2 }, "  ");
  // 引用段落的 lazy 行（不在列表项里）：空白按自然宽。
  for (const [name, q] of [["pz", "> "], ["nz", "> > "]] as const) {
    lines.push(q + name + "ref paragraph", q + " " + name + "nat paragraph");
    for (const [i, ws] of [" ", "  ", "   "].entries()) {
      const tag = name + i;
      lines.push((name === "nz" ? ">" : "") + ws + tag + " lazy");
      // nz 的 lazy 行写出外层 `>`：其后第一个空格是分隔符（语法字符），其余是非语法空白。
      const c = name === "nz" ? ws.length - 1 : ws.length;
      push(tag, { kind: "lazyPara", ref: name + "ref", natRef: name + "nat", c }, name === "nz" ? ws.slice(1) : ws);
    }
    lines.push("");
  }
  // 列表项里引用中的非段落块（评审 r1 P2-1）：HTML 块、围栏代码块首行、ATX / setext 标题、分隔线前后——这些行的项缩进
  // 仍按修订前口径隐藏、正文落在引用内容左缘（合同「不在本 requirement 内」）。
  lines.push("- bkmk item", "  > <div data-k=\"x\" title=bkhtml >", "  > bkhtmlbody inside", "  > </div>", "", "- bkmk2 item", "  > # bkatx heading", "  > bksetext title", "  > ---", "");
  lines.push("tail paragraph");
  return { doc: lines.join("\n"), rows };
}

const { doc: DOC, rows: ROWS } = build();

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 9000 });
  await stubTauri(page, { entries: [{ path: "qws.md", kind: "file", size: DOC.length, mtime_ms: 0 }], files: { "qws.md": DOC }, config: { theme: "light" } });
  await page.goto("/");
  await page.locator('.ft-row[title="qws.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("tail paragraph");
  await expect.poll(() => page.locator(".cm-lp-quote-pull").count(), { timeout: 5000 }).toBeGreaterThan(8);
  await page.waitForTimeout(200);
}

interface Read { text: string; textX: number; box: number; content: number; band: number | null; markerLeft: number; markerRight: number; rows: number[]; cls: string }

async function readAll(page: Page, tags: string[]): Promise<Record<string, Read>> {
  return page.evaluate((tags) => {
    const cc = document.querySelector(".cm-content") as HTMLElement;
    const origin = cc.getBoundingClientRect().left + parseFloat(getComputedStyle(cc).paddingLeft);
    const lines = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    const out: Record<string, unknown> = {};
    for (const tag of tags) {
      const el = lines.find((l) => (l.textContent ?? "").includes(tag + " "));
      if (!el) { out[tag] = null; continue; }
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let textX = NaN;
      const rows: number[] = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if ((n as Text).parentElement?.closest("[contenteditable=false]")) continue;
        const at = (n as Text).data.indexOf(tag);
        if (at < 0) continue;
        // 文本节点从标识起（列带装饰把行首空白切成独立节点）时取节点矩形：WebKit 下也是分数精度，0.1px 的回归判据（d）
        // 才有意义；否则退到单字符 Range（WebKit 截断 ≤ 1px）。
        const r = document.createRange();
        if (at === 0) r.selectNodeContents(n); else { r.setStart(n, at); r.setEnd(n, at + 1); }
        textX = r.getBoundingClientRect().left - origin;
        let lastTop = -1;
        for (let i = at; i < (n as Text).data.length; i++) {
          const c = document.createRange(); c.setStart(n, i); c.setEnd(n, i + 1);
          const rect = c.getBoundingClientRect();
          if (rect.width === 0) continue;
          if (lastTop < 0 || rect.top > lastTop + 4) { rows.push(rect.left - origin); lastTop = rect.top; }
        }
        break;
      }
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect().left - origin;
      const trails = [...el.querySelectorAll<HTMLElement>(".cm-lp-ws-gap-trail")].filter((g) => g.dataset.col !== "-1");
      const band = trails.length ? Math.max(...trails.map((g) => g.getBoundingClientRect().right)) - origin : null;
      const marker = el.querySelector<HTMLElement>(".cm-lp-list-marker");
      out[tag] = { text: el.textContent ?? "", textX, box, content: box + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), band, markerLeft: marker ? marker.getBoundingClientRect().left - origin : NaN, markerRight: marker ? marker.getBoundingClientRect().right - origin : NaN, rows, cls: el.className };
    }
    return out as Record<string, Read>;
  }, tags);
}

function check(read: Record<string, Read>, webkit: boolean): string[] {
  const tol = webkit ? 1.05 : 0.5;
  const fail: string[] = [];
  // B = marker 盒右缘 − 左缘（元素矩形，两引擎都是分数精度；项首行正文落在 marker 盒右缘，悬挂缩进合同）。
  const B = (marker: string) => read[marker].markerRight - read[marker].markerLeft;
  const nat = (read["natwide"].textX - read["natqa"].textX) / 20;
  for (const row of ROWS) {
    const r = read[row.tag];
    if (!r) { fail.push(row.tag + "：行未渲染"); continue; }
    // W1：非语法空白（不含 \`>\` 与分隔空格）在行内文本里。
    const visibleLead = row.lead.replace(/^>/, "");
    if (visibleLead && !r.text.includes(visibleLead + row.tag)) fail.push(row.tag + "：行首空白不可见（" + JSON.stringify(r.text.slice(0, 12)) + "）");
    const e = row.exp;
    let want = NaN;
    if (e.kind === "listPara") {
      const b = B(e.marker);
      const u = b / e.units;
      const X = (j: number) => (j <= e.k ? (j * b) / e.k : b + (j - e.k) * u);
      want = read[e.marker].markerLeft + X(e.c);
      if (row.wrap) r.rows.slice(1).forEach((x, i) => { if (!(Math.abs(x - want) <= tol + 0.5)) fail.push(row.tag + "：第 " + (i + 2) + " 屏行 " + x.toFixed(2) + " ≠ " + want.toFixed(2)); });
    } else if (e.kind === "quoteInItem") {
      const b = B(e.marker);
      // W3：竖线（行盒左缘）落在项正文列，与引用首行同 x。
      if (!(Math.abs(r.box - read[e.marker].markerRight) <= 0.5)) fail.push(row.tag + "：竖线 " + r.box.toFixed(2) + " ≠ 项正文列 " + read[e.marker].markerRight.toFixed(2));
      if (read[e.head] && !(Math.abs(r.box - read[e.head].box) <= 0.5)) fail.push(row.tag + "：竖线与引用首行错位");
      if (r.band !== null && e.c >= e.k && !(Math.abs(r.band - read[e.marker].markerRight) <= 0.5)) fail.push(row.tag + "：列表项带右缘 " + r.band.toFixed(2) + " ≠ B " + read[e.marker].markerRight.toFixed(2));
      void b;
      // 多出的列（c > k，不含横跨带边界的 tab）在竖线右侧按自然宽。
      want = r.content + (e.c > e.k && !row.lead.includes("\t") ? nat * (e.c - e.k) : 0);
      if (row.wrap) r.rows.slice(1).forEach((x, i) => { if (!(Math.abs(x - r.content) <= tol + 0.5)) fail.push(row.tag + "：第 " + (i + 2) + " 屏行 " + x.toFixed(2) + " ≠ 内容左缘 " + r.content.toFixed(2)); });
    } else if (e.kind === "lazyPara") {
      want = read[e.ref].textX + nat * e.c;
    } else {
      want = read[e.ref].textX + nat * e.extra;
      if (!(Math.abs(r.box - read[e.ref].box) <= 0.5)) fail.push(row.tag + "：lazy 行竖线与引用行错位");
    }
    if (!(Math.abs(r.textX - want) <= tol)) fail.push(row.tag + "：正文 " + r.textX.toFixed(2) + " ≠ 模型 " + want.toFixed(2));
  }
  return fail;
}

/** (d) 的标准形态：c = k 的引用里项内段落行、缩进恰为 k 的列表项里的引用行、无多余空白的 lazy 行。 */
function standard(row: Row): boolean {
  const e = row.exp;
  if (row.wrap) return false;
  if (e.kind === "listPara") return e.c === e.k;
  if (e.kind === "quoteInItem") return e.c === e.k && !row.lead.includes("\t");
  if (e.kind === "lazyInItem") return e.extra === 0 && row.lead.length > 0 && !row.lead.includes("\t");
  return e.c === 0;
}

test("(d) 回归：标准写法的正文首字符与修订前逐值相同（≤ 0.1px，评审 r1 P3-1）", async ({ page }) => {
  await open(page, 1280);
  const rows = ROWS.filter(standard);
  const tags = [...new Set(["natqa", "natwide", ...rows.map((r) => r.tag), ...rows.flatMap((r) => "marker" in r.exp ? [r.exp.marker] : []), ...rows.flatMap((r) => "ref" in r.exp ? [r.exp.ref, r.exp.natRef] : [])])];
  const read = await readAll(page, tags);
  const fail: string[] = [];
  for (const row of rows) {
    const r = read[row.tag];
    const e = row.exp;
    // 修订前这些行的正文落点：引用里项内段落行 = 该项正文列（marker 盒右缘）；列表项里的引用行 = 行盒 + 竖线 + 内距；
    // lazy 行 = 同一段落 `>` 行的正文 x。三者都是元素 / 节点矩形，两引擎都是分数精度。
    const want = e.kind === "listPara" ? read[e.marker].markerRight : e.kind === "quoteInItem" ? r.content : read[(e as { ref: string }).ref].textX;
    if (!(Math.abs(r.textX - want) <= 0.1)) fail.push(row.tag + "：正文 " + r.textX.toFixed(3) + " ≠ 修订前落点 " + want.toFixed(3));
  }
  expect(rows.length, "分布自检：标准形态行数").toBeGreaterThanOrEqual(15);
  expect(fail, fail.join("\n")).toEqual([]);
});

test("列表项里引用中的非段落块行（HTML 块 / ATX 与 setext 标题）保持修订前口径：项缩进隐藏，正文在引用内容左缘（评审 r1 P2-1）", async ({ page, browserName }) => {
  await open(page, 1280);
  const tol = browserName === "webkit" ? 1.05 : 0.5;
  const read = await readAll(page, ["bkhtml", "bkhtmlbody", "bkatx", "bksetext"]);
  for (const tag of ["bkhtmlbody", "bkatx", "bksetext"]) {
    const r = read[tag];
    expect(r, tag + "：行未渲染").toBeTruthy();
    expect(r.text.startsWith(tag), tag + "：项缩进不可见（修订前口径，实测 " + JSON.stringify(r.text.slice(0, 8)) + "）").toBe(true);
    expect(/\bcm-lp-quote-pull\b/.test(r.cls), tag + "：不进列带").toBe(false);
    expect(Math.abs(r.textX - r.content), tag + "：正文 " + r.textX.toFixed(2) + " 落在引用内容左缘 " + r.content.toFixed(2)).toBeLessThanOrEqual(tol);
  }
  expect(read["bkhtml"].text.startsWith("<div"), "HTML 块首行同样隐藏项缩进").toBe(true);
});

for (const width of [1280, 640]) {
  test("W1–W5：容器链 × 行首空白 × 软折行 " + width, async ({ page, browserName }) => {
    await open(page, width);
    const tags = [...new Set(["natqa", "natwide", ...ROWS.map((r) => r.tag), ...ROWS.flatMap((r) => "marker" in r.exp ? [r.exp.marker] : []), ...ROWS.flatMap((r) => "ref" in r.exp ? [r.exp.ref, r.exp.natRef] : []), ...ROWS.flatMap((r) => "head" in r.exp ? [r.exp.head] : [])])];
    const read = await readAll(page, tags);
    const fail = check(read, browserName === "webkit");
    expect(fail, fail.length + " 条违反（共 " + ROWS.length + " 行）\n" + fail.slice(0, 25).join("\n")).toEqual([]);
    expect(ROWS.length, "分布自检：被测行数").toBeGreaterThanOrEqual(50);
    expect(await readDocument(page), "渲染不改写文档").toBe(DOC);
  });
}

test("W4：光标进入列表项里的引用行与引用里的列表段落行后，空白的列边界与竖线不变", async ({ page }) => {
  await open(page, 1280);
  const tags = ["iulq0", "iulq1", "iolq0", "qulp2", "qolp3", "iullz0", "cicq", "qlip"];
  const before = await readAll(page, tags);
  for (const tag of tags) {
    await page.locator(".cm-content").evaluate((el, tag) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      const text: string = view.state.doc.toString();
      const at = text.indexOf(tag + " ");
      view.focus();
      view.dispatch({ selection: { anchor: at + 2 } });
    }, tag);
    await page.waitForTimeout(80);
    const now = (await readAll(page, [tag]))[tag];
    const was = before[tag];
    expect(Math.abs(now.box - was.box), tag + "：竖线（行盒左缘）不随光标移动").toBeLessThanOrEqual(0.5);
    if (was.band !== null) expect(Math.abs((now.band ?? NaN) - was.band), tag + "：列表项带右缘不随光标移动").toBeLessThanOrEqual(0.5);
    expect(now.text.length - was.text.length, tag + "：光标进入只允许显露 \`>\` 与分隔符").toBeLessThanOrEqual(4);
  }
});
