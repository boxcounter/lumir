import { expect, test, type Page } from "@playwright/test";
import { stubTauri, guardPageChannel } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/标准 Markdown 链接的形态分类与 live preview 渲染
// Guards: openspec:activatable-elements/可激活元素的外观如实

// 字面 URL 与 blocked 形态的链接样式不变量（change fix-url-link-style-dec20）。
//
// 缺陷：lezer 把每个 `URL` / `Autolink` 节点标成 `tags.url`，编辑器高亮给它链接色 + 下划线——于是无 scheme 的 `www.` / 裸邮箱字面、
// 白名单外 scheme（`xmpp:`、`[t](javascript:…)` 这类 blocked 标准链接）、光标显露态下的字面 URL、裸 URL 被吞进的中文尾巴都像链接，
// 违反「不可用 / 无 scheme 保持原文」「显露即撤下链接样式」「CJK 不进入链接」。
//
// 不变量（逐字符读计算样式）：
// A. 渲染态：可装饰的字面 URL（http / https / mailto，形态 2 / 3 / 4）的目标字符带链接色 + 下划线（外层删除线时为删除线、无下划线），
//    且在链接层元素里；同一行其余字符（定义行前缀、CJK 尾巴、正文）不带链接样式。
// B. 渲染态：不可装饰的形态（无 scheme、白名单外 scheme、blocked 标准链接）整行没有任何链接色或下划线。
// C. 显露态（光标在该构造上）：两类都没有任何链接色或下划线。
// 「链接样式」= 链接色或下划线（eink 下链接色与正文同为黑色，那时只剩下划线可判）。
// 生成器扫「形态 × 块上下文 × 外层强调」。

type Glyph = { ch: string; sig: string };

interface Form { id: string; src: string; target: string | null; defLine?: boolean }
const FORMS: Form[] = [
  { id: "裸https", src: "https://example.invalid/a1", target: "https://example.invalid/a1" },
  { id: "裸mailto", src: "mailto:someone@example.invalid", target: "mailto:someone@example.invalid" },
  { id: "角括号", src: "<https://example.invalid/a2>", target: "https://example.invalid/a2" },
  { id: "CJK尾巴", src: "https://example.invalid/a3中文尾巴", target: "https://example.invalid/a3" },
  { id: "定义行", src: "[d1]: https://example.invalid/a4", target: "https://example.invalid/a4", defLine: true },
  { id: "www", src: "www.example.invalid/n1", target: null },
  { id: "裸邮箱", src: "someone@example.invalid", target: null },
  { id: "xmpp", src: "xmpp:someone@example.invalid", target: null },
  { id: "blocked-javascript", src: "[链](javascript:void)", target: null },
  { id: "blocked-file", src: "[链](file:///tmp/n2)", target: null },
];
type Block = "段落" | "列表项" | "引用" | "标题" | "表格cell" | "callout内容行";
const BLOCKS: Block[] = ["段落", "列表项", "引用", "标题", "表格cell", "callout内容行"];
const OUTERS: Array<[string, string]> = [["", ""], ["**", "**"], ["~~", "~~"]];

function blockLine(block: Block, body: string): { text: string; offset: number } {
  switch (block) {
    case "段落": return { text: `${body}\n`, offset: 0 };
    case "列表项": return { text: `- ${body}\n`, offset: 0 };
    case "引用": return { text: `> ${body}\n`, offset: 0 };
    case "标题": return { text: `## ${body}\n`, offset: 0 };
    case "表格cell": return { text: `| 列 |\n| --- |\n| ${body} |\n`, offset: 2 };
    case "callout内容行": return { text: `> [!note] 标题\n> ${body}\n`, offset: 1 };
  }
}

interface Case { label: string; form: Form; strike: boolean; line: number; srcAt: number }

function generate(): { doc: string; cases: Case[] } {
  let doc = "字面链接属性测试起点（光标停在这一行）。\n\n";
  let line = 3;
  const cases: Case[] = [];
  for (const form of FORMS) for (const block of form.defLine ? (["段落"] as Block[]) : BLOCKS) for (const [open, close] of form.defLine ? [["", ""]] : OUTERS) {
    const body = form.defLine ? form.src : `${open}前 ${form.src} 后${close}`;
    const b = blockLine(block, body);
    const lineStart = doc.length + b.text.split("\n").slice(0, b.offset).join("\n").length + (b.offset > 0 ? 1 : 0);
    const srcAt = lineStart + b.text.split("\n")[b.offset].indexOf(form.src);
    cases.push({ label: `${block} / 外${open || "无"} / ${form.id}`, form, strike: open === "~~", line: line + b.offset, srcAt });
    doc += b.text + "\n";
    line += b.text.split("\n").length;
  }
  doc += "字面链接属性测试终点。\n";
  return { doc, cases };
}
const { doc: DOC, cases: CASES } = generate();

/** 页面侧：逐字符读计算样式签名。下划线是装饰传播（不继承到子元素的计算值），所以沿祖先链到 `.cm-line` 找。 */
async function readLines(page: Page, lineNos: number[]): Promise<Record<number, Glyph[]>> {
  return page.locator(".cm-content").evaluate((el, nos) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const probe = document.createElement("span");
    probe.style.color = "var(--accent)";
    el.appendChild(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    const out: Record<number, { ch: string; sig: string }[]> = {};
    const decorated = (from: number, to: number) => view.visibleRanges.some((r: { from: number; to: number }) => r.from <= from && r.to >= to);
    const sigOf = (host: Element, stop: Element): string => {
      let underline = false;
      let strike = false;
      for (let e: Element | null = host; e && e !== stop.parentElement; e = e.parentElement) {
        const line = getComputedStyle(e).textDecorationLine;
        if (line.includes("underline")) underline = true;
        if (line.includes("line-through")) strike = true;
      }
      const cs = getComputedStyle(host);
      const linkLayer = host.closest(".cm-lp-link, .cm-lp-wikilink, .cm-lp-link-mark") !== null;
      return `${cs.color === accent ? "accent" : cs.color}|u=${underline}|lt=${strike}|w=${cs.fontWeight}|s=${cs.fontStyle}|L=${linkLayer}`;
    };
    for (const no of nos) {
      const line = view.state.doc.line(no);
      if (!decorated(line.from, line.to)) continue;
      let lineEl: Element | null = null;
      try {
        const n = view.domAtPos(line.from).node as Node;
        lineEl = (n instanceof Element ? n : n.parentElement)?.closest(".cm-line") ?? null;
      } catch { lineEl = null; }
      if (!lineEl) continue;
      const glyphs: { ch: string; sig: string }[] = [];
      const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
          const sig = sigOf(node.parentElement!, lineEl!);
          for (const ch of Array.from(node.textContent ?? "")) glyphs.push({ ch, sig });
          return;
        }
        if (!(node instanceof Element)) return;
        if (node.classList.contains("cm-widgetBuffer") || node.tagName === "BR") return;
        if (node.getAttribute("contenteditable") === "false") {
          if (node.classList.contains("cm-lp-link-mark")) glyphs.push({ ch: "<尾标>", sig: sigOf(node, lineEl!) });
          return;
        }
        for (const child of Array.from(node.childNodes)) walk(child);
      };
      for (const child of Array.from(lineEl.childNodes)) walk(child);
      out[no] = glyphs;
    }
    return out;
  }, lineNos);
}

async function readAll(page: Page, lineNos: number[]): Promise<Map<number, Glyph[]>> {
  const got = new Map<number, Glyph[]>();
  let last = -1;
  for (let guard = 0; guard < 1200 && got.size < lineNos.length; guard++) {
    const batch = await readLines(page, lineNos.filter((n) => !got.has(n)));
    for (const [k, v] of Object.entries(batch)) got.set(Number(k), v);
    const next = lineNos.find((n) => !got.has(n));
    if (next === undefined) break;
    await page.locator(".cm-content").evaluate((el, no) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      view.dispatch({ effects: view.constructor.scrollIntoView(view.state.doc.line(no).from, { y: "start", yMargin: 80 }) });
    }, next);
    if (next === last) {
      await page.locator(".cm-content").evaluate((el) => {
        const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        let s: HTMLElement | null = view.scrollDOM as HTMLElement;
        while (s && s.scrollHeight - s.clientHeight < 2) s = s.parentElement;
        if (s) s.scrollTop += Math.max(200, s.clientHeight / 2);
      });
    }
    last = next;
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
  return got;
}


// eink 下链接色与正文同为黑色：颜色维度没有区分度，只判下划线（与 bracket-link-style-dec20 的 eink 口径同）。
const state = { colorMeaningful: true };
const styled = (g: Glyph): boolean => (state.colorMeaningful && g.sig.startsWith("accent")) || g.sig.includes("|u=true");
const show = (gs: Glyph[]): string => gs.map((g) => g.ch).join("");

function renderedViolations(c: Case, glyphs: Glyph[]): string[] {
  const text = show(glyphs);
  const t = c.form.target;
  if (t === null) {
    const bad = glyphs.find(styled);
    return bad ? [`${c.label}: 不可装饰的形态里「${bad.ch}」带链接样式（${bad.sig}） 行=${text}`] : [];
  }
  const at = text.indexOf(t);
  if (at < 0) return [`${c.label}: 行里找不到目标 ${t}，行=${text}`];
  const out: string[] = [];
  const want = c.strike ? "|u=false|lt=true" : "|u=true|lt=false";
  for (let k = 0; k < glyphs.length; k++) {
    const g = glyphs[k];
    if (g.ch.startsWith("<尾标")) continue;
    const inTarget = k >= at && k < at + t.length;
    if (inTarget && !(g.sig.startsWith("accent") && g.sig.includes(want) && g.sig.endsWith("L=true"))) { out.push(`${c.label}: 目标字符「${g.ch}」应带链接样式，实得 ${g.sig}`); break; }
    if (!inTarget && styled(g)) { out.push(`${c.label}: 目标外「${g.ch}」带链接样式（${g.sig}） 行=${text}`); break; }
  }
  return out;
}

async function openDoc(page: Page, name: string, doc: string, marker: string): Promise<void> {
  await stubTauri(page, { entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }], files: { [name]: doc } });
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
  await expect(page.locator(".cm-content")).toContainText(marker);
}

async function setCursor(page: Page, pos: number): Promise<void> {
  await page.locator(".cm-content").evaluate((el, p) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: p }, scrollIntoView: true });
    view.focus();
  }, pos);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test("生成器自检：维度覆盖达到声明，每个用例的源码位置落在该行", () => {
  const lines = DOC.split("\n");
  for (const c of CASES) expect(lines[c.line - 1], c.label).toContain(c.form.src);
  expect(CASES.length).toBe(FORMS.filter((f) => !f.defLine).length * BLOCKS.length * OUTERS.length + FORMS.filter((f) => f.defLine).length);
  expect(CASES.filter((c) => c.form.target === null).length).toBeGreaterThan(0);
});

for (const theme of ["light", "dark", "eink"]) test(`字面 URL 与 blocked 形态：渲染态只有可装饰目标带链接样式，显露态全部撤下（${theme}）`, async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await guardPageChannel(
    page,
    async (p) => {
      await openDoc(p, "url-link-style.md", DOC, "字面链接属性测试起点");
      await p.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      state.colorMeaningful = theme !== "eink";
      const problems: string[] = [];
      const rendered = await readAll(p, CASES.map((c) => c.line));
      for (const c of CASES) {
        const glyphs = rendered.get(c.line);
        if (!glyphs) { problems.push(`${c.label}: 行未读到`); continue; }
        problems.push(...renderedViolations(c, glyphs));
      }
      for (const c of CASES) {
        await setCursor(p, c.srcAt + 3);
        const glyphs = (await readLines(p, [c.line]))[c.line];
        if (!glyphs) { problems.push(`${c.label}: 显露态行未读到`); continue; }
        const bad = glyphs.find(styled);
        if (bad) problems.push(`${c.label}: 显露态「${bad.ch}」仍带链接样式（${bad.sig}） 行=${show(glyphs)}`);
      }
      expect(problems.slice(0, 15), `共 ${problems.length} 处违反（${CASES.length} 个用例）`).toEqual([]);
      expect(await readDocument(p)).toBe(DOC);
    },
    { testInfo },
  );
});