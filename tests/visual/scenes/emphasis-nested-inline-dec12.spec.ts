import { expect, test, type Page } from "@playwright/test";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { GFM } from "@lezer/markdown";
import { stubTauri, guardPageChannel, openedUrls } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/强调系祖先内的行内构造渲染不变量
// Guards: openspec:editor-live-preview/方括号文本不构成链接

// 强调系祖先内的行内构造渲染不变量（change fix-emphasis-nested-inline-dec12 新增的 requirement
// 「强调系祖先内的行内构造渲染不变量」，editor-live-preview 的 ADDED delta；归档后并入
// openspec/specs/editor-live-preview/spec.md 的同名 requirement）。
//
// 不变量：封闭列表内的行内构造 N 出现在任意强调系祖先链（Emphasis / StrongEmphasis / Strikethrough，
// 任意嵌套深度与组合）内、且外层强调处于渲染态时，N 的渲染态与它不在强调内时逐字符相同，外层强调
// 样式叠加其上；外层强调显露时（含端点相接，或 callout 内容行被触及）整段显露源码、N 不留渲染态。
// 缺陷现场是强调分支剪掉子树：`**[x](u)**` 的 `[` / `](u)` 原文可见。
//
// 判据（逐字符的渲染模型，不比像素）：把一行 `.cm-line` 的 DOM 展开成「可见字符 + 该字符的
// cm-lp-* 类集合（含 title 属性）」序列，widget（尾标 / 图片 / wikilink / 列表 marker）算一个
// 伪字符、只取其自身类与（尾标的）可见文字；纯隐藏的 replace 占位不可见，不进模型。同一块类型里成对放「裸 N」与「强调包裹的 N」两行：
//   1. 去掉强调三类之后，两行的序列 MUST 逐项相等（N 的装饰相同、没有多出的源码字符）；
//   2. 包裹行每个非空白可见字符的强调类 MUST 等于裸行同位字符的强调类 ∪ 外层链的强调类
//      （外层样式叠加，内层强调自身的样式保留）。
// 生成器扫「外层强调种类 × 嵌套深度 × 内层节点种类 × 所在块」；每个用例先在 Node 侧用同一份
// lezer 语法（markdownLanguage + GFM，与 src/editor.ts 的 markdownConfig 同源）自检「N 的强调祖先链
// 恰好是生成的那条链」，确保 fixture 真的落在输入分布里，而不是被解析成了别的形状。

type Kind = "strong" | "em" | "strike";
const EMPH_CLASS: Record<Kind, string> = { strong: "cm-lp-strong", em: "cm-lp-em", strike: "cm-lp-strike" };
const EMPH_NODE: Record<Kind, string> = { strong: "StrongEmphasis", em: "Emphasis", strike: "Strikethrough" };
const EMPH_CLASSES = new Set(Object.values(EMPH_CLASS));

/** 内层节点：源码、语法树里它的节点名（自检用）、该节点相对源码起点的偏移。 */
interface Inner {
  id: string;
  src: string;
  node: string;
  /** 行内节点是否经 lezer 产出（wikilink 不是语法树节点，由 wikilinks.ts 的词法定位）。 */
  lezer: boolean;
}
const INNERS: Inner[] = [
  { id: "外链", src: "[显示文本](https://example.invalid/x)", node: "Link", lezer: true },
  { id: "内链", src: "[笔记链接](note.md)", node: "Link", lezer: true },
  { id: "裸URL", src: "https://example.invalid/bare", node: "URL", lezer: true },
  { id: "角括号", src: "<https://example.invalid/auto>", node: "Autolink", lezer: true },
  { id: "行内代码", src: "`代码`", node: "InlineCode", lezer: true },
  { id: "图片", src: "![图片](https://example.invalid/i.png)", node: "Image", lezer: true },
  { id: "内层粗体", src: "**内层**", node: "StrongEmphasis", lezer: true },
  { id: "内层斜体", src: "*内层*", node: "Emphasis", lezer: true },
  { id: "wikilink", src: "[[笔记]]", node: "", lezer: false },
];

/** 外层链（由内到外）：长度 1..maxDepth，删除线不直接嵌删除线（GFM 词法不成立）。 */
function chains(maxDepth: number): Kind[][] {
  const out: Kind[][] = [];
  const grow = (chain: Kind[]): void => {
    if (chain.length > 0) out.push(chain);
    if (chain.length === maxDepth) return;
    for (const k of ["strong", "em", "strike"] as const) {
      if (k === "strike" && chain[chain.length - 1] === "strike") continue;
      grow([...chain, k]);
    }
  };
  grow([]);
  return out;
}

/** 由内到外套定界符；相邻两层同字符时换写法（`**` ↔ `__`、`_` ↔ `*`），避免拼成另一种 run。 */
function wrap(content: string, chain: readonly Kind[]): string {
  let s = content;
  for (const k of chain) {
    const d = k === "strike" ? "~~" : k === "strong" ? (s.startsWith("*") ? "__" : "**") : s.startsWith("_") ? "*" : "_";
    s = `${d}${s}${d}`;
  }
  return s;
}

type Block = "段落" | "列表项" | "引用" | "标题" | "表格cell" | "callout内容行";
const BLOCKS: Block[] = ["段落", "列表项", "引用", "标题", "表格cell", "callout内容行"];

/** 一个用例在文档里占的两行（裸 / 包裹）与它们的块形态。 */
function blockSource(block: Block, bare: string, wrapped: string): { text: string; bareLine: number; wrappedLine: number } {
  // bareLine / wrappedLine 是相对本块首行的 0 基偏移。
  switch (block) {
    case "段落":
      return { text: `${bare}\n\n${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "列表项":
      return { text: `- ${bare}\n- ${wrapped}\n`, bareLine: 0, wrappedLine: 1 };
    case "引用":
      return { text: `> ${bare}\n\n> ${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "标题":
      return { text: `## ${bare}\n\n## ${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "表格cell":
      return { text: `| 列 |\n| --- |\n| ${bare} |\n| ${wrapped} |\n`, bareLine: 2, wrappedLine: 3 };
    case "callout内容行":
      // 内容行行首留一个「前」：显露矩阵把光标放在它后面（同一行、不触及强调范围），判 M119 行级显露。
      return {
        text: `> [!note] 标题\n> 前 ${bare}\n\n> [!note] 标题\n> 前 ${wrapped}\n`,
        bareLine: 1,
        wrappedLine: 4,
      };
  }
}

interface Case {
  label: string;
  inner: Inner;
  chain: Kind[];
  block: Block;
  bareLine: number; // 文档行号（1 基）
  wrappedLine: number;
  bareSrc: string;
  wrappedSrc: string;
  /** 方括号维度：方括号外那层强调（方括号字符本身应带的强调类）；其余维度不用。 */
  outer?: Kind[];
}

/** 生成器：深度 ≤ 2 的全部链 × 全部内层节点 × 全部块；深度 3 的链只在段落里全扫（组合数控量）。 */
function generate(): { doc: string; cases: Case[] } {
  const parts: string[] = ["属性测试起点（光标停在这一行，不触及任何强调范围）。\n\n"];
  let line = 3;
  const cases: Case[] = [];
  const push = (inner: Inner, chain: Kind[], block: Block) => {
    // 甲 / 乙 是强调内、N 外的普通字符：每个用例都有可判「外层样式叠加」的文字（图片 / wikilink
    // 这类整体替换的 N 自身没有可见字符）；与 N 之间留空格，裸 URL 才有词法边界。
    const bare = `甲 ${inner.src} 乙`;
    const wrapped = wrap(bare, chain);
    const b = blockSource(block, bare, wrapped);
    cases.push({
      label: `${block} / ${chain.join(">")} / ${inner.id}`,
      inner, chain, block,
      bareLine: line + b.bareLine,
      wrappedLine: line + b.wrappedLine,
      bareSrc: bare, wrappedSrc: wrapped,
    });
    parts.push(b.text, "\n");
    line += b.text.split("\n").length; // 块行数 + 分隔空行
  };
  for (const block of BLOCKS) {
    for (const chain of chains(2)) for (const inner of INNERS) push(inner, chain, block);
  }
  for (const chain of chains(3).filter((c) => c.length === 3)) for (const inner of INNERS) push(inner, chain, "段落");
  parts.push("属性测试终点。\n");
  return { doc: parts.join(""), cases };
}

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

/** 生成器自检：N 的节点在包裹行里的强调祖先链恰好是生成的链（由内到外），在裸行里为空。 */
function selfCheck(doc: string, cases: readonly Case[]): string[] {
  const state = EditorState.create({ doc, extensions: MD });
  const tree = ensureSyntaxTree(state, doc.length, 10_000);
  if (tree === null) return ["语法树未能覆盖整篇"];
  const problems: string[] = [];
  const chainAt = (lineNo: number, src: string, inner: Inner): string[] | null => {
    const line = state.doc.line(lineNo);
    const at = line.text.indexOf(src);
    if (at < 0) return null;
    const pos = line.from + at + 1;
    let node = tree.resolveInner(pos, 1);
    // 走到 N 本身：内层强调取「直接包着内容的那一层」（它自己的链从父节点算起）
    while (node.name !== inner.node) {
      if (!node.parent) return null;
      node = node.parent;
    }
    if (node.from !== line.from + at || node.to !== line.from + at + src.length) return null;
    const out: string[] = [];
    for (let p = node.parent; p; p = p.parent) {
      if (p.name === "StrongEmphasis" || p.name === "Emphasis" || p.name === "Strikethrough") out.push(p.name);
    }
    return out;
  };
  for (const c of cases) {
    // wikilink 不是语法树节点：自检外层链本身（用 甲 所在的位置向上数强调祖先）。
    const probe: Inner = c.inner.lezer ? c.inner : { ...c.inner, src: "甲", node: "" };
    const expected = c.chain.map((k) => EMPH_NODE[k]);
    if (!c.inner.lezer) {
      const line = state.doc.line(c.wrappedLine);
      const pos = line.from + line.text.indexOf("甲");
      const got: string[] = [];
      for (let p: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1); p; p = p.parent) {
        if (p.name === "StrongEmphasis" || p.name === "Emphasis" || p.name === "Strikethrough") got.push(p.name);
      }
      if (got.join(">") !== expected.join(">")) problems.push(`${c.label}: 链 ${got.join(">")} ≠ ${expected.join(">")}`);
      continue;
    }
    const wrappedChain = chainAt(c.wrappedLine, probe.src, probe);
    const bareChain = chainAt(c.bareLine, probe.src, probe);
    if (wrappedChain === null || bareChain === null) {
      problems.push(`${c.label}: 节点 ${probe.node} 不在预期位置`);
      continue;
    }
    if (bareChain.length !== 0) problems.push(`${c.label}: 裸行带强调祖先 ${bareChain.join(">")}`);
    if (wrappedChain.join(">") !== expected.join(">")) {
      problems.push(`${c.label}: 包裹行链 ${wrappedChain.join(">")} ≠ ${expected.join(">")}`);
    }
  }
  return problems;
}

/** 页面侧：读一批行的逐字符渲染模型；未渲染或不在已装饰区间的行不返回。 */
type Glyph = { ch: string; cls: string[] };
async function readLines(page: Page, lineNos: number[]): Promise<Record<number, Glyph[]>> {
  return page.locator(".cm-content").evaluate((el, nos) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const out: Record<number, { ch: string; cls: string[] }[]> = {};
    const decorated = (from: number, to: number) => view.visibleRanges.some((r: { from: number; to: number }) => r.from <= from && r.to >= to);
    const classesOf = (node: Node | null, stop: Element): string[] => {
      const set: string[] = [];
      for (let e = node instanceof Element ? node : node?.parentElement ?? null; e && e !== stop; e = e.parentElement) {
        for (const c of Array.from(e.classList)) if (c.startsWith("cm-lp-")) set.push(c);
        if (e.classList.contains("cm-lp-link") && e.getAttribute("title")) set.push(`title=${e.getAttribute("title")}`);
      }
      return Array.from(new Set(set)).sort();
    };
    for (const no of nos) {
      const line = view.state.doc.line(no);
      if (!decorated(line.from, line.to)) continue;
      let lineEl: Element | null = null;
      try {
        const at = view.domAtPos(line.from);
        const n = at.node as Node;
        lineEl = (n instanceof Element ? n : n.parentElement)?.closest(".cm-line") ?? null;
      } catch { lineEl = null; }
      if (!lineEl) continue;
      const glyphs: { ch: string; cls: string[] }[] = [];
      const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
          const cls = classesOf(node, lineEl!);
          for (const ch of Array.from(node.textContent ?? "")) glyphs.push({ ch, cls });
          return;
        }
        if (!(node instanceof Element)) return;
        if (node.classList.contains("cm-widgetBuffer") || node.tagName === "BR") return;
        if (node.getAttribute("contenteditable") === "false") {
          // widget = 一个伪字符：自身的 cm-lp-* 类（祖先的强调类照收），尾标带上可见文字
          const own = Array.from(node.classList).filter((c) => c.startsWith("cm-lp-")).sort();
          const text = node.classList.contains("cm-lp-link-mark") ? node.textContent ?? "" : "";
          // 纯隐藏的 replace（无 widget 的 `Decoration.replace({})`）上屏为空的不可编辑占位：
          // 它不是可见内容，不进模型——被隐藏的定界符恰好以「不出现」体现。
          if (own.length === 0 && (node.textContent ?? "") === "") return;
          glyphs.push({ ch: `<widget ${own.join(".")}${text}>`, cls: classesOf(node.parentElement, lineEl!) });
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

/** 把每一行都滚进视口读一遍（装饰只为 visibleRanges 构建）。 */
async function readAll(page: Page, lineNos: number[]): Promise<Map<number, Glyph[]>> {
  const got = new Map<number, Glyph[]>();
  let last = -1;
  for (let guard = 0; guard < 600 && got.size < lineNos.length; guard++) {
    const pending = lineNos.filter((n) => !got.has(n));
    const batch = await readLines(page, pending);
    for (const [k, v] of Object.entries(batch)) got.set(Number(k), v);
    const next = lineNos.find((n) => !got.has(n));
    if (next === undefined) break;
    await page.locator(".cm-content").evaluate((el, no) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      const pos = view.state.doc.line(no).from;
      view.dispatch({ effects: view.constructor.scrollIntoView(pos, { y: "start", yMargin: 80 }) });
    }, next);
    if (next === last) {
      // 停滞：表格这类块级包装里的行，引擎的高度估计会让 scrollIntoView 停在目标行之前一点。
      // 直接把滚动口往下推半屏（滚动口不一定是 view.scrollDOM，按「真能滚」向上找）。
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

function strip(glyphs: Glyph[]): string[] {
  return glyphs.map((g) => `${g.ch}|${g.cls.filter((c) => !EMPH_CLASSES.has(c)).join(",")}`);
}

/** 不变量判定：返回违反项（空 = 成立）。 */
function violations(c: Case, bare: Glyph[], wrapped: Glyph[]): string[] {
  const out: string[] = [];
  const a = strip(bare);
  const b = strip(wrapped);
  if (a.join("\u0001") !== b.join("\u0001")) {
    out.push(`${c.label}: 渲染序列不同\n    裸   ${bare.map((g) => g.ch).join("")}\n    包裹 ${wrapped.map((g) => g.ch).join("")}`);
    return out;
  }
  const chainCls = c.chain.map((k) => EMPH_CLASS[k]);
  // 块自带的、在强调链之外的可见字符（callout 内容行行首的「前」）：强调类 MUST 与裸行相同（不叠加）。
  let firstText = true;
  for (let i = 0; i < bare.length; i++) {
    if (bare[i].ch.trim() === "" || bare[i].ch.startsWith("<widget")) continue;
    const outside = firstText && c.block === "callout内容行" && bare[i].ch === "前";
    firstText = false;
    const own = bare[i].cls.filter((x) => EMPH_CLASSES.has(x));
    const want = new Set(outside ? own : [...own, ...chainCls]);
    const got = new Set(wrapped[i].cls.filter((x) => EMPH_CLASSES.has(x)));
    if (want.size !== got.size || [...want].some((x) => !got.has(x))) {
      out.push(`${c.label}: 第 ${i} 个字符「${bare[i].ch}」强调类 ${[...got].join(",")} ≠ ${[...want].join(",")}`);
      break;
    }
  }
  return out;
}

const { doc: DOC, cases: CASES } = generate();

// 方括号文本维度（评审 r1-delta P3-1）：`[甲 N 乙]` 这类方括号在语法树里是无 `(target)` 的 `Link`，
// 方括号本身保持原文，里面的行内构造按普通文本渲染。对照是「同一段内容去掉两侧方括号」：
// 去掉包裹行的首个 `[` 与末个 `]` 两个可见字符后，两行的逐字符渲染模型 MUST 逐项相等（含强调类）。
// 内层取不含链接的构造（标准链接嵌进方括号会改变 CommonMark 的链接文本解析，不属本维度），
// 方括号里再套 0 / 1 / 2 层强调。wikilink `[[x]]` 不在本维度：它归 wikilink 层整体处理。
// 裸 URL 不在本维度：lezer 把方括号里的裸 URL 挂成该 `Link` 的 `URL` 子节点（`[甲 https://… 乙]`
// = `Link > LinkMark, URL, LinkMark`），这一形态由 change fix-bracket-bare-url-link-dec12 修复并由
// bracket-bare-url-dec12.spec.ts 的属性测试守（方括号内容 × 后缀 × 外层强调 × 块上下文）。
const BRACKET_INNERS = INNERS.filter((i) => ["角括号", "行内代码", "图片", "内层粗体", "内层斜体"].includes(i.id));
const BRACKET_CHAINS: Kind[][] = [[], ["strong"], ["em", "strike"]];
// 方括号**外**再套 0 / 1 层强调（评审 r1-delta2 P3-2：条款写「方括号外可再有或没有强调链」）：
// 对照行同样套这一层，去掉两个方括号后两行仍须逐字符相等（含强调类）。
const BRACKET_OUTERS: Kind[][] = [[], ["strong"]];
function generateBracket(): { doc: string; cases: Case[] } {
  const parts: string[] = ["方括号维度起点（光标停在这一行）。\n\n"];
  let line = 3;
  const cases: Case[] = [];
  for (const block of BLOCKS) {
    for (const outer of BRACKET_OUTERS) for (const chain of BRACKET_CHAINS) {
      for (const inner of BRACKET_INNERS) {
        const content = wrap(`甲 ${inner.src} 乙`, chain);
        const bare = wrap(content, outer);
        const wrapped = wrap(`[${content}]`, outer);
        const b = blockSource(block, bare, wrapped);
        cases.push({
          label: `${block} / ${outer.length ? `外${outer.join(">")}` : "外无"} [${chain.join(">") || "无强调"}] / ${inner.id}`,
          inner, chain: [...chain, ...outer], block, outer,
          bareLine: line + b.bareLine,
          wrappedLine: line + b.wrappedLine,
          bareSrc: bare, wrappedSrc: wrapped,
        });
        parts.push(b.text, "\n");
        line += b.text.split("\n").length;
      }
    }
  }
  parts.push("方括号维度终点。\n");
  return { doc: parts.join(""), cases };
}
const { doc: BRACKET_DOC, cases: BRACKET_CASES } = generateBracket();

/** 方括号维度自检：包裹行里 N 的祖先链 = 生成的强调链，且外面恰有一个无 URL 子节点的 `Link`（本维度的内层都不含裸 URL，方括号文本因此也没有 URL 子节点）；裸行没有 `Link` 祖先。 */
function bracketSelfCheck(): string[] {
  const state = EditorState.create({ doc: BRACKET_DOC, extensions: MD });
  const tree = ensureSyntaxTree(state, BRACKET_DOC.length, 10_000);
  if (tree === null) return ["语法树未能覆盖整篇"];
  const problems: string[] = [];
  const probe = (lineNo: number, c: Case): { emph: string[]; noUrlLinks: number } | null => {
    const line = state.doc.line(lineNo);
    const at = line.text.indexOf(c.inner.src);
    if (at < 0) return null;
    let node = tree.resolveInner(line.from + at + 1, 1);
    while (node.name !== c.inner.node) {
      if (!node.parent) return null;
      node = node.parent;
    }
    const emph: string[] = [];
    let noUrlLinks = 0;
    for (let p = node.parent; p; p = p.parent) {
      if (p.name === "StrongEmphasis" || p.name === "Emphasis" || p.name === "Strikethrough") emph.push(p.name);
      if (p.name === "Link") noUrlLinks += p.getChild("URL") === null ? 1 : 100;
    }
    return { emph, noUrlLinks };
  };
  for (const c of BRACKET_CASES) {
    const expected = c.chain.map((k) => EMPH_NODE[k]).join(">");
    const w = probe(c.wrappedLine, c);
    const b = probe(c.bareLine, c);
    if (!w || !b) {
      problems.push(`${c.label}: 节点 ${c.inner.node} 不在预期位置`);
      continue;
    }
    if (w.emph.join(">") !== expected || w.noUrlLinks !== 1) problems.push(`${c.label}: 包裹行祖先 ${w.emph.join(">")} / Link×${w.noUrlLinks}`);
    if (b.emph.join(">") !== expected || b.noUrlLinks !== 0) problems.push(`${c.label}: 裸行祖先 ${b.emph.join(">")} / Link×${b.noUrlLinks}`);
  }
  return problems;
}

// 显露矩阵的输入：wikilink 不在「整段显露、无混合态」子句里（它由独立词法层按自身严格重叠显露，
// 条款显式排除），其余内层构造 × 深度 ≤ 2 的链 × 全部块。光标落点：callout 内容行放在行首「前」之后
//（同行、不触及强调范围 ⇒ M119 行级显露）；其余块交替放在最外层强调的起点（端点相接）与内容「甲」前。
const REVEAL_CASES = CASES.filter((c) => c.inner.lezer && c.chain.length <= 2);
const FORBIDDEN_IN_REVEALED = ["cm-lp-link", "cm-lp-link-mark", "cm-lp-inline-code", "cm-lp-image", ...EMPH_CLASSES];

test("生成器自检：每个用例的强调祖先链与生成意图一致，覆盖面达到声明的维度", () => {
  expect(selfCheck(DOC, CASES)).toEqual([]);
  // 覆盖面：五类块 × 九类内层节点 × 三种外层种类都在，深度 1 / 2 / 3 都在
  expect(new Set(CASES.map((c) => c.block)).size).toBe(BLOCKS.length);
  expect(new Set(CASES.map((c) => c.inner.id)).size).toBe(INNERS.length);
  expect(new Set(CASES.flatMap((c) => c.chain)).size).toBe(3);
  expect(new Set(CASES.map((c) => c.chain.length))).toEqual(new Set([1, 2, 3]));
  expect(REVEAL_CASES.length).toBeGreaterThan(0);
  expect(new Set(REVEAL_CASES.map((c) => c.block)).size).toBe(BLOCKS.length);
});

test("强调系祖先链内的行内节点：渲染态与不在强调内时逐字符相同，外层强调样式叠加", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await guardPageChannel(
    page,
    async (p) => {
      const name = "emphasis-nested.md";
      await stubTauri(p, { entries: [{ path: name, kind: "file", size: DOC.length, mtime_ms: 0 }], files: { [name]: DOC } });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      await expect(p.locator(".cm-content")).toContainText("属性测试起点");
      const lineNos = CASES.flatMap((c) => [c.bareLine, c.wrappedLine]);
      // widget 有异步态（wikilink 解析 / 图片载入），读数不一致时整轮重读，最多三轮
      let problems: string[] = [];
      for (let round = 0; round < 3; round++) {
        const got = await readAll(p, lineNos);
        problems = [];
        for (const c of CASES) {
          const bare = got.get(c.bareLine);
          const wrapped = got.get(c.wrappedLine);
          if (!bare || !wrapped) {
            problems.push(`${c.label}: 行未读到（不可读 ≠ 相同）`);
            continue;
          }
          problems.push(...violations(c, bare, wrapped));
        }
        if (problems.length === 0) break;
        await p.waitForTimeout(300);
      }
      expect(problems.slice(0, 20), `共 ${problems.length} / ${CASES.length} 个用例违反不变量`).toEqual([]);
      // 渲染不写文档（ADR 0003 §3）
      expect(await readDocument(p)).toBe(DOC);
    },
    { testInfo },
  );
});

/** 把某一行带进已装饰区间后读它（显露矩阵逐用例用；读不到返回 null，由调用方记违例）。 */
async function readOneLine(page: Page, lineNo: number): Promise<Glyph[] | null> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const got = await readLines(page, [lineNo]);
    if (got[lineNo]) return got[lineNo];
    await page.locator(".cm-content").evaluate((el, [no, k]) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      if (k === 0) {
        view.dispatch({ effects: view.constructor.scrollIntoView(view.state.doc.line(no).from, { y: "center" }) });
        return;
      }
      // 表格这类块级包装里的行，引擎高度估计会让 scrollIntoView 停在目标行之前：逐步下推
      let s: HTMLElement | null = view.scrollDOM as HTMLElement;
      while (s && s.scrollHeight - s.clientHeight < 2) s = s.parentElement;
      if (s) s.scrollTop += 120;
    }, [lineNo, attempt] as const);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
  return null;
}

test("显露矩阵：外层强调显露（端点相接 / 内容内；callout 内容行与普通段落同判，裁决 2a）时整段显露源码，内层构造不留渲染态", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await guardPageChannel(
    page,
    async (p) => {
      const name = "emphasis-nested.md";
      await stubTauri(p, { entries: [{ path: name, kind: "file", size: DOC.length, mtime_ms: 0 }], files: { [name]: DOC } });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      await expect(p.locator(".cm-content")).toContainText("属性测试起点");
      const problems: string[] = [];
      for (let i = 0; i < REVEAL_CASES.length; i++) {
        const c = REVEAL_CASES[i];
        const line = DOC.split("\n")[c.wrappedLine - 1];
        const lineFrom = DOC.split("\n").slice(0, c.wrappedLine - 1).reduce((n, l) => n + l.length + 1, 0);
        // callout 内容行不再有行级显露（change unify-quote-prefix-reveal-dec14）：与其它块同样把光标放进外层强调。
        const at =
          i % 2 === 0
              ? lineFrom + line.indexOf(c.wrappedSrc)
              : lineFrom + line.indexOf("甲");
        await p.locator(".cm-content").evaluate((el, pos) => {
          const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
          view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
        }, at);
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const glyphs = await readOneLine(p, c.wrappedLine);
        if (!glyphs) {
          problems.push(`${c.label}: 行未读到（不可读 ≠ 已显露）`);
          continue;
        }
        const text = glyphs.filter((g) => !g.ch.startsWith("<widget")).map((g) => g.ch).join("");
        // 图片例外（change add-image-reveal-and-cmd-enter-dec12，Alex 2026-12-12 采纳 C「原文与图片并显」，评审 r1 P2-1 编排方裁修法一）：
        // 强调显露时其中的图片**保留**、排在原文之后——图片 widget 不再算「残留渲染」，反而必须在场；引用原文照样必须整段可见
        //（上面的 text 判据不变）。表格 cell 里的标准图片本就保持源码、不渲染，那里仍不得出现图片 widget。其余内层构造的判据不变。
        const imageKept = c.inner.node === "Image" && c.block !== "表格cell";
        const leaked = glyphs.find(
          (g) =>
            g.cls.some((x) => FORBIDDEN_IN_REVEALED.includes(x)) ||
            /cm-lp-(link-mark|wikilink)/.test(g.ch) ||
            (!imageKept && /cm-lp-image/.test(g.ch)),
        );
        const imageMissing = imageKept && !glyphs.some((g) => /cm-lp-image/.test(g.ch));
        if (!text.includes(c.wrappedSrc) || leaked || imageMissing) {
          problems.push(
            `${c.label} @${at - lineFrom}: 显露态 ${text}${leaked ? ` 残留渲染 ${leaked.ch}|${leaked.cls.join(",")}` : ""}${imageMissing ? " 图片未并显" : ""}`,
          );
        }
      }
      expect(problems.slice(0, 20), `共 ${problems.length} / ${REVEAL_CASES.length} 个显露用例违反「整段显露」`).toEqual([]);
      expect(await readDocument(p)).toBe(DOC);
    },
    { testInfo },
  );
});

test("方括号文本：生成器自检，方括号里的行内构造与去掉方括号时逐字符渲染相同", async ({ page }, testInfo) => {
  expect(bracketSelfCheck()).toEqual([]);
  expect(new Set(BRACKET_CASES.map((c) => c.block)).size).toBe(BLOCKS.length);
  test.setTimeout(180_000);
  await guardPageChannel(
    page,
    async (p) => {
      const name = "bracket-nested.md";
      await stubTauri(p, { entries: [{ path: name, kind: "file", size: BRACKET_DOC.length, mtime_ms: 0 }], files: { [name]: BRACKET_DOC } });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      await expect(p.locator(".cm-content")).toContainText("方括号维度起点");
      // 列表 marker 等块级装饰与 widget 有异步态：读数不一致时整轮重读，最多三轮（同上一条用例）
      let problems: string[] = [];
      for (let round = 0; round < 3; round++) {
      const got = await readAll(p, BRACKET_CASES.flatMap((c) => [c.bareLine, c.wrappedLine]));
      problems = [];
      const key = (g: Glyph) => `${g.ch}|${g.cls.join(",")}`;
      for (const c of BRACKET_CASES) {
        const bare = got.get(c.bareLine);
        const wrapped = got.get(c.wrappedLine);
        if (!bare || !wrapped) {
          problems.push(`${c.label}: 行未读到（不可读 ≠ 相同）`);
          continue;
        }
        const open = wrapped.findIndex((g) => g.ch === "[");
        let close = -1;
        for (let i = wrapped.length - 1; i >= 0; i--) if (wrapped[i].ch === "]") { close = i; break; }
        const brackets = [wrapped[open], wrapped[close]];
        const inner = wrapped.filter((_, i) => i !== open && i !== close);
        // 方括号是原文：不带链接类；强调类恰为方括号外那层（外层强调叠加在方括号字符上）
        const outerCls = (c.outer ?? []).map((k) => EMPH_CLASS[k]).sort().join(",");
        const bracketOk = (g: Glyph | undefined) =>
          g !== undefined && !g.cls.some((x) => x.startsWith("cm-lp-link")) &&
          g.cls.filter((x) => EMPH_CLASSES.has(x)).sort().join(",") === outerCls;
        if (open < 0 || close <= open || !brackets.every(bracketOk)) {
          problems.push(`${c.label}: 方括号不是原文 ${wrapped.map((g) => g.ch).join("")}`);
        } else if (inner.map(key).join("\u0001") !== bare.map(key).join("\u0001")) {
          problems.push(`${c.label}: 渲染序列不同\n    裸   ${bare.map((g) => g.ch).join("")}\n    方括号 ${wrapped.map((g) => g.ch).join("")}`);
        }
      }
      if (problems.length === 0) break;
      await p.waitForTimeout(300);
      }
      expect(problems.slice(0, 20), `共 ${problems.length} / ${BRACKET_CASES.length} 个方括号用例违反不变量`).toEqual([]);
      expect(await readDocument(p)).toBe(BRACKET_DOC);
    },
    { testInfo },
  );
});

test("wikilink 内层不重复装饰：`[[…]]` 里的强调归 wikilink 层整体处理（渲染态是 widget，显露态是原文）", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc = "起点。\n\n前 [[甲 **粗** 乙]] 后，对照 [甲 **粗2** 乙] 尾\n";
      const name = "wikilink-nested.md";
      await stubTauri(p, { entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }], files: { [name]: doc } });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      const line = p.locator(".cm-line", { hasText: "对照" });
      // 渲染态：一个 wikilink widget；方括号文本里的粗体照常加粗（正向对照），wikilink 里没有第二层强调装饰
      await expect(line.locator(".cm-lp-wikilink")).toHaveCount(1);
      await expect(line.locator(".cm-lp-strong")).toHaveCount(1);
      await expect(line.locator(".cm-lp-strong")).toHaveText("粗2");
      // 显露态（光标进 wikilink）：wikilink 原文逐字可见，里面的 `**` 不被隐藏
      await p.locator(".cm-content").evaluate((el, pos) => {
        const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        view.dispatch({ selection: { anchor: pos } });
      }, doc.indexOf("甲") + 1);
      await expect(line).toContainText("[[甲 **粗** 乙]]");
      await expect(line.locator(".cm-lp-strong")).toHaveCount(1);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});

test("显露口径不变：光标落在外层强调范围内时整段显露源码，内层节点一并显露", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc = "起点。\n\n**甲 [显示文本](https://example.invalid/x) 乙**\n\n终点。\n";
      const name = "emphasis-reveal.md";
      await stubTauri(p, { entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }], files: { [name]: doc } });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      const line = p.locator(".cm-line", { hasText: "显示文本" });
      // 渲染态（正观测）：链接装饰在场、源码不可见
      await expect(line.locator(".cm-lp-link")).toHaveCount(1);
      await expect(line).not.toContainText("](https://");
      // 光标移进外层强调的内容（甲 之后）：整段显露，含内层链接的 `[` / `](url)` 与 `**`
      await p.locator(".cm-content").evaluate((el, pos) => {
        const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      }, doc.indexOf("甲") + 1);
      await expect(line).toContainText("**甲 [显示文本](https://example.invalid/x) 乙**");
      await expect(line.locator(".cm-lp-link")).toHaveCount(0);
      await expect(line.locator(".cm-lp-strong")).toHaveCount(0);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});

test("激活：强调里的链接可 ⌘-点击与 ⌘⏎ 打开，打开的是该链接自己的目标", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc =
        "起点。\n\n**[粗体外链](https://example.invalid/strong-link)**\n\n_甲 ~~[斜删外链](https://example.invalid/em-strike)~~ 乙_\n\n**甲 https://example.invalid/strong-bare 乙**\n";
      const name = "emphasis-activate.md";
      await stubTauri(p, { entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }], files: { [name]: doc } });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      // 渲染态（前提）：三处都装饰为链接
      await expect(p.locator(".cm-lp-link")).toHaveCount(3);
      // 鼠标路径：⌘-点击加粗里的链接显示文字
      await p.locator(".cm-lp-link", { hasText: "粗体外链" }).click({ modifiers: ["Meta"] });
      await expect.poll(async () => openedUrls(p)).toEqual(["https://example.invalid/strong-link"]);
      // 两层嵌套里的链接同样可点
      await p.locator(".cm-lp-link", { hasText: "斜删外链" }).click({ modifiers: ["Meta"] });
      await expect.poll(async () => openedUrls(p)).toEqual([
        "https://example.invalid/strong-link",
        "https://example.invalid/em-strike",
      ]);
      // 键盘路径：光标放进强调里的裸 URL（显露态），⌘⏎ 打开它
      await p.locator(".cm-content").evaluate((el, pos) => {
        const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      }, doc.indexOf("strong-bare"));
      await p.keyboard.press("Meta+Enter");
      await expect.poll(async () => openedUrls(p)).toEqual([
        "https://example.invalid/strong-link",
        "https://example.invalid/em-strike",
        "https://example.invalid/strong-bare",
      ]);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});
