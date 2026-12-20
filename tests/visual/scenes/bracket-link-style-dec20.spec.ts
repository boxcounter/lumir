import { expect, test, type Page } from "@playwright/test";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { GFM } from "@lezer/markdown";
import { stubTauri, guardPageChannel } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/方括号文本不构成链接
// Guards: openspec:editor-live-preview/标准 Markdown 链接的形态分类与 live preview 渲染
// Guards: openspec:activatable-elements/可激活元素的外观如实

// 链接样式不变量（change fix-bracket-link-highlight-dec20）。
//
// 缺陷：lezer 把每个 `Link` / `Image` 子树都标成 `tags.link`，编辑器高亮给它链接色 + 下划线，于是方括号文本 `[S]`、引用点
// `[S][ref]` / `[S][]`、`[S] (x)`、`![S]` 都长得像链接。bracket-bare-url-dec12.spec.ts 只比 `cm-lp-*` 类，读不到高亮层的样式，所以没拦住。
//
// 不变量（逐字符读**计算样式**，不比像素）：
// A. 方括号文本里的 S 与同块、同外层强调下不在方括号里的 S 逐字符计算样式相同（颜色、有无下划线、字重、字形、是否在链接层元素里）；
//    方括号与后缀的样式等于同行普通正文。
// B. 渲染态下任一字符带链接色或下划线 ⇒ 它在链接层产出的元素里（`.cm-lp-link` / `.cm-lp-wikilink` / 尾标）——即链接样式区间 ⊆ 链接层
//    （src/preview/links.ts）认定的链接 / 字面 URL 区间。
// C. 反向：标准链接的显示文本照旧带链接色与下划线（链接样式区间 ⊇ 标准链接）。
// 生成器扫「方括号形态 × S 的内容（含强调链 / 行内代码 / 字面 URL）× 外层强调链 × 块上下文」。

type Glyph = { ch: string; sig: string };

const CONTENTS: Array<{ id: string; src: string }> = [
  { id: "纯文本", src: "甲乙" },
  { id: "斜体", src: "*甲*乙" },
  { id: "粗体", src: "**甲**乙" },
  { id: "粗斜体", src: "***甲***乙" },
  { id: "删除线", src: "~~甲~~ 乙" },
  { id: "行内代码", src: "`码` 乙" },
  { id: "裸URL", src: "甲 https://example.invalid/in 乙" },
];
/** 方括号形态：前缀（`!` 或空）+ 后缀（非链接）。 */
const FORMS: Array<{ id: string; bang: boolean; suffix: string }> = [
  { id: "[S]", bang: false, suffix: "" },
  { id: "[S][r]", bang: false, suffix: "[r]" },
  { id: "[S][]", bang: false, suffix: "[]" },
  { id: "[S] (x)", bang: false, suffix: " (note.md)" },
  { id: "[S](x", bang: false, suffix: "(note.md" },
  { id: "![S]", bang: true, suffix: "" },
];
const OUTERS: Array<[string, string]> = [["", ""], ["*", "*"], ["**", "**"], ["***", "***"], ["~~", "~~"], ["**~~", "~~**"]];
type Block = "段落" | "列表项" | "引用" | "标题" | "表格cell" | "callout内容行";
const BLOCKS: Block[] = ["段落", "列表项", "引用", "标题", "表格cell", "callout内容行"];

function blockSource(block: Block, bare: string, wrapped: string): { text: string; bareLine: number; wrappedLine: number } {
  switch (block) {
    case "段落": return { text: `${bare}\n\n${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "列表项": return { text: `- ${bare}\n- ${wrapped}\n`, bareLine: 0, wrappedLine: 1 };
    case "引用": return { text: `> ${bare}\n\n> ${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "标题": return { text: `## ${bare}\n\n## ${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "表格cell": return { text: `| 列 |\n| --- |\n| ${bare} |\n| ${wrapped} |\n`, bareLine: 2, wrappedLine: 3 };
    case "callout内容行": return { text: `> [!note] 标题\n> ${bare}\n\n> [!note] 标题\n> ${wrapped}\n`, bareLine: 1, wrappedLine: 4 };
  }
}

interface Case { label: string; bang: boolean; content: string; suffix: string; bareLine: number; wrappedLine: number }
/** 标准链接对照行（不变量 C）：显示文本 `示例` 必须带链接色与下划线；外层是删除线时与旧高亮一样只划删除线、不加下划线（删除线规则在 link 规则之后）。 */
interface Control { label: string; line: number; strike: boolean }

function generate(): { doc: string; cases: Case[]; controls: Control[] } {
  const parts: string[] = ["链接样式属性测试起点（光标停在这一行）。\n\n"];
  let line = 3;
  const cases: Case[] = [];
  const controls: Control[] = [];
  for (const block of BLOCKS) for (const [open, close] of OUTERS) {
    for (const form of FORMS) for (const c of CONTENTS) {
      const bare = `${open}前 ${c.src} 后${close}`;
      const wrapped = `${open}前 ${form.bang ? "!" : ""}[${c.src}]${form.suffix} 后${close}`;
      const b = blockSource(block, bare, wrapped);
      cases.push({ label: `${block} / 外${open || "无"} / ${form.id} / ${c.id}`, bang: form.bang, content: c.src, suffix: form.suffix, bareLine: line + b.bareLine, wrappedLine: line + b.wrappedLine });
      parts.push(b.text, "\n");
      line += b.text.split("\n").length;
    }
    const std = `${open}前 [示例](https://example.invalid/std) 后${close}`;
    const b = blockSource(block, "对照", std);
    controls.push({ label: `${block} / 外${open || "无"} / 标准链接`, line: line + b.wrappedLine, strike: open.includes("~~") });
    parts.push(b.text, "\n");
    line += b.text.split("\n").length;
  }
  parts.push("[r]: https://example.invalid/def\n\n链接样式属性测试终点。\n");
  return { doc: parts.join(""), cases, controls };
}
const { doc: DOC, cases: CASES, controls: CONTROLS } = generate();

/** 生成器自检：方括号行的 `[` 确实起一个没有 `(target)` 的 `Link` / `Image` 节点（落在缺陷输入域里）。 */
function selfCheck(): string[] {
  const state = EditorState.create({ doc: DOC, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })] });
  const tree = ensureSyntaxTree(state, DOC.length, 10_000);
  if (tree === null) return ["语法树未能覆盖整篇"];
  const problems: string[] = [];
  for (const c of CASES) {
    const wl = state.doc.line(c.wrappedLine);
    const open = wl.from + wl.text.indexOf(`${c.bang ? "!" : ""}[${c.content}]`);
    const want = c.bang ? "Image" : "Link";
    let node: ReturnType<typeof tree.resolveInner> | null = null;
    for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(open, 1); n; n = n.parent) if (n.name === want && n.from === open) { node = n; break; }
    if (node === null) { problems.push(`${c.label}: 方括号不是 ${want} 节点`); continue; }
    if (node.getChildren("LinkMark").some((m) => state.doc.sliceString(m.from, m.to) === "(")) problems.push(`${c.label}: 方括号后紧跟 ( LinkMark`);
  }
  return problems;
}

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

const key = (g: Glyph): string => `${g.ch}|${g.sig}`;
const styled = (g: Glyph): boolean => g.sig.startsWith("accent") || g.sig.includes("|u=true");

/** 不变量 A + B。 */
function violations(c: Case, bare: Glyph[], wrapped: Glyph[]): string[] {
  const out: string[] = [];
  for (const g of wrapped) if (styled(g) && !g.sig.endsWith("L=true")) { out.push(`${c.label}: 「${g.ch}」带链接样式却不在链接层区间里（${g.sig}）`); break; }
  const head = bare.findIndex((g) => g.ch === "前");
  let tail = -1;
  for (let i = bare.length - 1; i >= 0; i--) if (bare[i].ch === "后") { tail = i; break; }
  if (head < 0 || tail <= head + 1) return [...out, `${c.label}: 裸行找不到「前 … 后」`];
  const asText = (ch: string): Glyph => ({ ch, sig: bare[head].sig });
  const expected = [
    ...bare.slice(0, head + 2),
    ...(c.bang ? [asText("!")] : []),
    asText("["),
    ...bare.slice(head + 2, tail - 1),
    asText("]"),
    ...Array.from(c.suffix).map(asText),
    ...bare.slice(tail - 1),
  ];
  if (expected.map(key).join("\u0001") === wrapped.map(key).join("\u0001")) return out;
  const at = expected.findIndex((g, i) => wrapped[i] === undefined || key(g) !== key(wrapped[i]));
  out.push(`${c.label}: 第 ${at} 个字形期望 ${expected[at] ? key(expected[at]) : "（行尾）"}，实得 ${wrapped[at] ? key(wrapped[at]) : "（行尾）"}`);
  return out;
}

async function openDoc(page: Page, name: string, doc: string, marker: string): Promise<void> {
  await stubTauri(page, { entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }], files: { [name]: doc } });
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
  await expect(page.locator(".cm-content")).toContainText(marker);
}

test("生成器自检：每个方括号都是没有 (target) 的 Link / Image 节点，维度覆盖达到声明", () => {
  expect(selfCheck()).toEqual([]);
  expect(CASES.length).toBe(BLOCKS.length * OUTERS.length * FORMS.length * CONTENTS.length);
  expect(CONTROLS.length).toBe(BLOCKS.length * OUTERS.length);
});

test("链接样式不变量：方括号文本与不在方括号里逐字符同样式；链接样式只在链接层区间里；标准链接照旧带链接样式", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await guardPageChannel(
    page,
    async (p) => {
      await openDoc(p, "bracket-link-style.md", DOC, "链接样式属性测试起点");
      const lineNos = [...CASES.flatMap((c) => [c.bareLine, c.wrappedLine]), ...CONTROLS.map((c) => c.line)];
      let problems: string[] = [];
      for (let round = 0; round < 3; round++) {
        const got = await readAll(p, lineNos);
        problems = [];
        for (const c of CASES) {
          const bare = got.get(c.bareLine);
          const wrapped = got.get(c.wrappedLine);
          if (!bare || !wrapped) { problems.push(`${c.label}: 行未读到（不可读 ≠ 相同）`); continue; }
          problems.push(...violations(c, bare, wrapped));
        }
        for (const c of CONTROLS) {
          const glyphs = got.get(c.line);
          if (!glyphs) { problems.push(`${c.label}: 行未读到`); continue; }
          const label = glyphs.filter((g) => g.ch === "示" || g.ch === "例");
          if (label.length !== 2 || !label.every((g) => g.sig.startsWith("accent") && g.sig.includes(c.strike ? "|u=false|lt=true" : "|u=true|lt=false") && g.sig.endsWith("L=true"))) {
            problems.push(`${c.label}: 显示文本应带链接色 + ${c.strike ? "删除线" : "下划线"}，实得 ${label.map(key).join(" ")}`);
          }
          for (const g of glyphs) if (styled(g) && !g.sig.endsWith("L=true")) { problems.push(`${c.label}: 「${g.ch}」带链接样式却不在链接层区间里`); break; }
        }
        if (problems.length === 0) break;
        await p.waitForTimeout(300);
      }
      expect(problems.slice(0, 12), `共 ${problems.length} 处违反不变量（${CASES.length} 个方括号用例 + ${CONTROLS.length} 个标准链接对照）`).toEqual([]);
      expect(await readDocument(p)).toBe(DOC);
    },
    { testInfo },
  );
});

test("显露态：光标停在方括号文本里时方括号与 S 同样不带链接样式", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc = "显露起点。\n\n前 [甲 **乙** 丙][r] 后\n\n[r]: https://example.invalid/def\n";
      await openDoc(p, "bracket-link-reveal.md", doc, "显露起点");
      await p.locator(".cm-content").evaluate((el, pos) => {
        const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      }, doc.indexOf("甲") + 1);
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const got = await readLines(p, [3]);
      const glyphs = got[3] ?? [];
      // 方括号原文可见（强调标记的显露按强调节点自己的判据，不在本条内）。
      expect(glyphs.map((g) => g.ch).join("")).toMatch(/^前 \[甲 (\*\*)?乙(\*\*)? 丙\]\[r\] 后$/);
      expect(glyphs.filter(styled).map(key)).toEqual([]);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});
// 标准链接标签内嵌高亮（评审 r1 P2，change fix-bracket-link-highlight-dec20）：旧高亮把 link 类与子孙节点自己的高亮类放在同一个 span 上，
// 由样式表先后决定谁赢；新实现的链接样式是外层 mark，必须复刻同一结果。期望值来自 master 构建的逐字符计算样式对拍
//（.local/missions/fix-bracket-link-highlight-dec20/r1-master-diff/），按类别写成断言而不是色值快照：
// L = 链接色 + 下划线；S = 链接色 + 删除线、无下划线；A = 链接色、无下划线；T = 同行正文的颜色、无下划线；H = 同行正文的颜色 + 下划线（标题里显露的链接）。
type Cat = "L" | "S" | "A" | "T" | "H";
const NESTED: Array<{ id: string; src: string; reveal: boolean; want: Array<[string, Cat]> }> = [
  { id: "注释", src: "前 [链<!-- c -->接](https://example.invalid/x) 后", reveal: false, want: [["前 ", "T"], ["链<!-- c -->接", "L"], [" 后", "T"]] },
  { id: "注释·显露", src: "前 [链<!-- c -->接](https://example.invalid/x) 后", reveal: true, want: [["前 ", "T"], ["[链<!-- c -->接](https://example.invalid/x)", "L"], [" 后", "T"]] },
  { id: "行内代码", src: "前 [链`码`接](https://example.invalid/x) 后", reveal: false, want: [["前 ", "T"], ["链`码`接", "L"], [" 后", "T"]] },
  { id: "强调", src: "前 [链*斜*接**粗**](https://example.invalid/x) 后", reveal: false, want: [["前 ", "T"], ["链斜接粗", "L"], [" 后", "T"]] },
  { id: "实体与转义·标题串", src: "前 [链&amp;接\\*](https://example.invalid/x \"题\") 后", reveal: true, want: [["前 ", "T"], ["[链&amp;接\\*](https://example.invalid/x \"题\")", "L"], [" 后", "T"]] },
  { id: "删除线在内", src: "前 [链~~删~~接](https://example.invalid/x) 后", reveal: false, want: [["前 ", "T"], ["链", "L"], ["删", "S"], ["接", "L"], [" 后", "T"]] },
  { id: "删除线在外", src: "前 ~~[链接](https://example.invalid/x)~~ 后", reveal: false, want: [["前 ", "T"], ["链接", "S"], [" 后", "T"]] },
  { id: "行内HTML", src: "前 [链<b>标</b>接](https://example.invalid/x) 后", reveal: false, want: [["前 ", "T"], ["链", "L"], ["<", "T"], ["b", "A"], [">", "T"], ["标", "L"], ["</", "T"], ["b", "A"], [">", "T"], ["接", "L"], [" 后", "T"]] },
  // blocked 形态保持原文、没有链接样式（change fix-url-link-style-dec20 起；此前与旧高亮一致带样式）。
  { id: "blocked", src: "前 [链接](javascript:void) 后", reveal: false, want: [["前 ", "T"], ["[链接](javascript:void)", "T"], [" 后", "T"]] },
  { id: "标题·显露", src: "## 前 [链*接*](https://example.invalid/x) 后", reveal: true, want: [["前 ", "T"], ["[链*接*](https://example.invalid/x)", "H"], [" 后", "T"]] },
];

/** 一个字形是否符合类别（eink 下链接色与正文同为黑色，颜色维度此时无区分度，只剩线型）。 */
function matches(g: Glyph, want: Cat, plainColor: string): boolean {
  const [color, u, lt] = g.sig.split("|");
  const line = { L: "u=true|lt=false", S: "u=false|lt=true", A: "u=false|lt=false", T: "u=false|lt=false", H: "u=true|lt=false" }[want];
  const colorOk = want === "T" || want === "H" ? color === plainColor || (plainColor === "accent" && color === "accent") : color === "accent";
  return colorOk && `${u}|${lt}` === line;
}

for (const theme of ["light", "dark", "eink"]) test(`标准链接标签内嵌高亮：注释 / 行内代码 / 强调 / 删除线 / 行内 HTML / 标题里的链接样式与旧高亮同级联（${theme}）`, async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc = "内嵌起点。\n\n" + NESTED.map((r) => r.src).join("\n\n") + "\n";
      await openDoc(p, "bracket-link-nested.md", doc, "内嵌起点");
      await p.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      const problems: string[] = [];
      for (const [i, row] of NESTED.entries()) {
        const lineNo = 3 + i * 2;
        const lineFrom = doc.split("\n").slice(0, lineNo - 1).join("\n").length + 1;
        // 渲染态光标停在首行；显露态光标放进该行的 `[` 之后
        const pos = row.reveal ? lineFrom + row.src.indexOf("[") + 1 : 0;
        await p.locator(".cm-content").evaluate((el, at) => {
          const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
          view.dispatch({ selection: { anchor: at } });
          view.focus();
        }, pos);
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const glyphs = ((await readLines(p, [lineNo]))[lineNo] ?? []).filter((g) => !g.ch.startsWith("<尾标"));
        const text = glyphs.map((g) => g.ch).join("");
        const wantText = row.want.map(([s]) => s).join("");
        const at = text.indexOf(wantText);
        if (at < 0) { problems.push(`${row.id}: 行文本 ${text} 不含 ${wantText}`); continue; }
        const plainColor = glyphs[at].sig.split("|")[0];
        const want = row.want.flatMap(([s, c]) => Array.from(s).map(() => c));
        const bad = want.findIndex((c, k) => !matches(glyphs[at + k], c, plainColor));
        if (bad >= 0) problems.push(`${row.id}: 「${Array.from(wantText)[bad]}」期望 ${want[bad]}，实得 ${glyphs[at + bad].sig}`);
      }
      expect(problems).toEqual([]);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});