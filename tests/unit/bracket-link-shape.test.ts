// 方括号文本不是链接（change fix-bracket-bare-url-link-dec12）：「是不是标准链接」只认 `]` 后紧跟 `(target)`
//（src/preview/links.ts 的 inlineTargetOf / standardLinkParts），不认「有没有 URL 子节点」——lezer 把方括号文本里的
// 裸 URL 也挂成该 `Link` 的 `URL` 子节点（`[甲 https://x 乙]` = `Link > LinkMark, URL, LinkMark`）。
//
// 这一层钉判定本身在四个消费面上同源生效（装饰层的 DOM 读数归 tests/visual/scenes/bracket-bare-url-dec12.spec.ts）：
//   - 形态判定：standardLinkParts / standardLinkAt 对方括号文本一律 null；
//   - 激活：方括号里的每个裸 URL / 角括号自动链接经 literalLinkAt 命中、目标逐字是它自己（⌘⏎ / ⌘-点击 / ⌥⏎ 菜单 /
//     快照激活都走 link-follow.ts 的 linkTargetAt，wikilink → 标准链接 → 字面 URL 三段，后两段就是这里的两个入口）；
//   - 落点修正：方括号文本没有隐藏尾标，`]` 前后的落点原样返回；
//   - 语法包裹外扩：方括号文本不在封闭集合里，完整覆盖其内容不把方括号吞进选区。
// 输入由生成器扫「方括号内容 × 方括号后缀（非链接形态）× 外层强调 × 块上下文」；同一组内容配标准链接对照
//（`[S](target)` 各写法），对照组的行为 MUST 不变。负向断言旁都有同文档正观测（REVIEW.md「读不到当成空」条）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { SelectionRange } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTree } from "@codemirror/language";
import { literalLinkAt, soleImageOfLink, standardImageTarget, standardLinkAt, standardLinkParts } from "../../src/preview/links.ts";
import { envelopeOf, expandSelectionToSyntax } from "../../src/preview/syntax-envelope.ts";
import { adjustHiddenInlineTailCaret } from "../../src/preview/hidden-tail-caret.ts";
import { pointerPressField, pointerPressFrame } from "../../src/preview/reveal-gate.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function stateOf(doc: string, selection: EditorSelection | SelectionRange = EditorSelection.cursor(0)): EditorState {
  let state = completeTree(EditorState.create({ doc, selection, extensions: [...MD, pointerPressField] }));
  // 按压快照在文档起点（不触及被测构造）：与真机点击时序一致，落点修正的显露判据据此取「按下前」选区。
  state = state.update({ effects: pointerPressFrame.of(state.selection) }).state;
  return state;
}

/** 方括号内容：每种都含至少一个字面 URL（裸 / 角括号），`urls` 是它们的原文与在内容里的出现顺序。 */
interface Content {
  id: string;
  src: string;
  urls: string[];
}
const CONTENTS: Content[] = [
  { id: "URL独占", src: "https://example.invalid/only", urls: ["https://example.invalid/only"] },
  { id: "两侧文字", src: "甲 https://example.invalid/mid 乙", urls: ["https://example.invalid/mid"] },
  { id: "两条URL", src: "甲 https://example.invalid/one 与 http://example.invalid/two 乙", urls: ["https://example.invalid/one", "http://example.invalid/two"] },
  { id: "角括号", src: "甲 <https://example.invalid/angle> 乙", urls: ["https://example.invalid/angle"] },
  { id: "裸加角括号", src: "https://example.invalid/b1 与 <https://example.invalid/a1>", urls: ["https://example.invalid/b1", "https://example.invalid/a1"] },
  { id: "带强调", src: "*甲* https://example.invalid/em 乙", urls: ["https://example.invalid/em"] },
  { id: "带行内代码", src: "`码` https://example.invalid/code 乙", urls: ["https://example.invalid/code"] },
  { id: "mailto", src: "甲 mailto:someone@example.invalid 乙", urls: ["mailto:someone@example.invalid"] },
];

/** 方括号之后的非链接后缀：无、完整引用、折叠引用、空格隔开的括号、未闭合括号、转义括号。 */
const SUFFIXES = ["", "[r]", "[]", " (note.md)", "(note.md", "\\(note.md)"];
const OUTERS = ["", "**", "~~"];
type Block = "段落" | "列表项" | "引用" | "标题" | "表格cell" | "callout内容行";
const BLOCKS: Block[] = ["段落", "列表项", "引用", "标题", "表格cell", "callout内容行"];

function inBlock(block: Block, body: string): string {
  switch (block) {
    case "段落": return `${body}\n`;
    case "列表项": return `- ${body}\n`;
    case "引用": return `> ${body}\n`;
    case "标题": return `## ${body}\n`;
    case "表格cell": return `| 列 |\n| --- |\n| ${body} |\n`;
    case "callout内容行": return `> [!note] 标题\n> ${body}\n`;
  }
}

interface Case {
  label: string;
  doc: string;
  /** `[` 与配对 `]` 在文档里的位置。 */
  open: number;
  close: number;
  content: Content;
}

function cases(): Case[] {
  const out: Case[] = [];
  for (const block of BLOCKS) for (const outer of OUTERS) for (const suffix of SUFFIXES) for (const content of CONTENTS) {
    const body = `前 ${outer}[${content.src}]${suffix}${outer} 后`;
    // 定义行给完整引用一个真目标：引用点照样不是链接（lezer 不把定义处的 URL 挂到引用点）。
    const doc = `起点。\n\n${inBlock(block, body)}\n[r]: https://example.invalid/def\n`;
    const open = doc.indexOf(`[${content.src}]`);
    out.push({ label: `${block} / 外${outer || "无"} / [${content.id}]${suffix || "（无后缀）"}`, doc, open, close: open + 1 + content.src.length, content });
  }
  return out;
}
const CASES = cases();

/** 自 pos 处的语法树节点向上，第一个从 `open` 起的 `Link` 节点（方括号本身）。 */
function bracketNode(state: EditorState, open: number) {
  for (let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(open, 1); n; n = n.parent) {
    if (n.name === "Link" && n.from === open) return n;
  }
  return null;
}

test("生成器自检：每个用例的方括号都是 lezer 的 `Link` 节点，且含 URL 内容的用例都挂着 `URL` 子节点（缺陷的输入域）", () => {
  let withUrlChild = 0;
  for (const c of CASES) {
    const state = stateOf(c.doc);
    const node = bracketNode(state, c.open);
    assert.ok(node, `${c.label}: 方括号没被解析成 Link`);
    if (node.getChild("URL") !== null) withUrlChild++;
  }
  // 角括号形态的 URL 挂在 Autolink 下，不是 Link 的直接子节点；其余 6 种内容 × 全部组合都落在缺陷输入域里。
  const expected = CASES.filter((c) => c.content.id !== "角括号").length;
  assert.equal(withUrlChild, expected);
  assert.equal(new Set(CASES.map((c) => c.label)).size, CASES.length);
});

test("形态判定：方括号文本（无 `(target)`）一律不是标准链接；方括号里每个字面 URL 都经字面入口命中、目标逐字是它自己", () => {
  const problems: string[] = [];
  for (const c of CASES) {
    const state = stateOf(c.doc);
    const node = bracketNode(state, c.open)!;
    if (standardLinkParts(node, state.doc) !== null) problems.push(`${c.label}: standardLinkParts 非空`);
    for (const pos of [c.open, c.open + 1, c.close - 1, c.close]) {
      if (standardLinkAt(state, pos) !== null) problems.push(`${c.label}: standardLinkAt(${pos - c.open}) 命中`);
    }
    let from = c.open + 1;
    for (const url of c.content.urls) {
      const at = c.doc.indexOf(url, from);
      from = at + url.length;
      for (const pos of [at, at + Math.floor(url.length / 2), at + url.length]) {
        const hit = literalLinkAt(state, pos);
        if (hit === null || hit.form.url !== url || hit.from !== at || hit.to !== at + url.length) {
          problems.push(`${c.label}: ${url} @${pos - at} 字面入口 ${hit === null ? "未命中" : `${hit.form.url} [${hit.from - at}, ${hit.to - at})`}`);
        }
      }
    }
    // 方括号字符本身不在任何链接上（正文）
    if (literalLinkAt(state, c.open) !== null && !c.content.src.startsWith("http")) problems.push(`${c.label}: \`[\` 上命中字面 URL`);
  }
  assert.deepEqual(problems.slice(0, 20), [], `共 ${problems.length} 条违例 / ${CASES.length} 个用例`);
});

test("落点修正：方括号文本没有隐藏尾标，`]` 之前 / 之后的落点原样返回", () => {
  const problems: string[] = [];
  for (const c of CASES) {
    const state = stateOf(c.doc);
    for (const pos of [c.close, c.close + 1]) {
      const got = adjustHiddenInlineTailCaret(state, pos);
      // 外层强调的收尾 `**` 紧跟在 `]` 之后（无后缀）时，`]` 之后的落点归强调自己的尾标修正——那是强调的口径，
      // 不是链接的；这里只断言「不会因为把方括号当链接而被推过 `]`」。
      const emphasisTail = pos === c.close + 1 && c.doc.slice(pos, pos + 2) === (c.label.includes("外**") ? "**" : "~~");
      if (got !== pos && !emphasisTail) problems.push(`${c.label}: 落点 ${pos - c.open} → ${got - c.open}`);
    }
  }
  assert.deepEqual(problems.slice(0, 20), [], `共 ${problems.length} 条违例`);
  // 正观测：标准链接的标签末字之后照旧修正到整条链接之后（同一判据的对照组）
  const doc = "起点。\n\n前 [甲 https://example.invalid/mid 乙](https://example.invalid/t) 后\n";
  const labelTo = doc.indexOf("](");
  assert.equal(adjustHiddenInlineTailCaret(stateOf(doc), labelTo), doc.indexOf(") 后") + 1);
});

test("语法包裹外扩：完整覆盖方括号内容不外扩到方括号（方括号文本不在封闭集合里）", () => {
  const problems: string[] = [];
  for (const c of CASES) {
    const state = stateOf(c.doc);
    const node = bracketNode(state, c.open)!;
    if (envelopeOf(node, state.doc) !== null) problems.push(`${c.label}: envelopeOf(Link) 非空`);
    const sel = EditorSelection.single(c.open + 1, c.close);
    const got = expandSelectionToSyntax(stateOf(c.doc, sel), sel).main;
    if (got.from <= c.open || got.to > c.close) problems.push(`${c.label}: 外扩到 [${got.from - c.open}, ${got.to - c.open})`);
  }
  assert.deepEqual(problems.slice(0, 20), [], `共 ${problems.length} 条违例`);
  // 正观测：同一内容写成标准链接时，完整覆盖标签外扩到整条链接
  const doc = "前 [甲 https://example.invalid/mid 乙](https://example.invalid/t) 后\n";
  const from = doc.indexOf("[");
  const to = doc.indexOf(") 后") + 1;
  const sel = EditorSelection.single(from + 1, doc.indexOf("]("));
  const got = expandSelectionToSyntax(stateOf(doc, sel), sel).main;
  assert.deepEqual([got.from, got.to], [from, to]);
});

test("标准链接对照组：各写法仍是标准链接，目标取 `(` 之后的 URL（标签里有 URL 时不取标签里的）", () => {
  const forms: Array<[src: string, target: string, label: string]> = [
    ["[示例](https://example.invalid/t)", "https://example.invalid/t", "示例"],
    ["[示例](<https://example.invalid/t>)", "<https://example.invalid/t>", "示例"],
    ["[示例]( https://example.invalid/t )", "https://example.invalid/t", "示例"],
    ["[](https://example.invalid/t)", "https://example.invalid/t", ""],
    ["[示例](https://example.invalid/t \"标题\")", "https://example.invalid/t", "示例"],
    ["[https://example.invalid/label](https://example.invalid/t)", "https://example.invalid/t", "https://example.invalid/label"],
    ["[甲 https://example.invalid/label 乙](note.md)", "note.md", "甲 https://example.invalid/label 乙"],
    ["[示例](note.md)", "note.md", "示例"],
  ];
  for (const [src, target, label] of forms) {
    const doc = `前 ${src} 后\n`;
    const state = stateOf(doc);
    const at = doc.indexOf(src);
    const link = standardLinkAt(state, at + 1);
    assert.ok(link, `${src}: 应是标准链接`);
    assert.equal(link.target, target, `${src}: 目标`);
    assert.equal(doc.slice(link.labelFrom, link.labelTo), label, `${src}: 标签`);
    assert.deepEqual([link.from, link.to], [at, at + src.length], `${src}: 范围`);
    assert.equal(doc.slice(link.urlFrom, link.urlTo), target, `${src}: 目标源码区间`);
    // 标签里的字面 URL 不经字面入口（归标准链接管，不叠两层）
    const inLabel = label.indexOf("https://");
    if (inLabel >= 0) assert.equal(literalLinkAt(state, link.labelFrom + inLabel + 1), null, `${src}: 标签里的 URL 不入选`);
  }
  // 未闭合与空目标：不是标准链接（与修前同），未闭合时括号后的裸 URL 是正文里的字面 URL
  const unclosed = "前 [示例](https://example.invalid/u 后\n";
  assert.equal(standardLinkAt(stateOf(unclosed), unclosed.indexOf("[") + 1), null);
  assert.equal(literalLinkAt(stateOf(unclosed), unclosed.indexOf("https"))?.form.url, "https://example.invalid/u");
  const empty = "前 [示例]() 后\n";
  assert.equal(standardLinkAt(stateOf(empty), empty.indexOf("[") + 1), null);
});

test("wikilink 内层不是字面 URL：`[[https://…]]` 与别名形态里的 URL 归 wikilink 层，字面入口不命中", () => {
  const doc = "前 [[https://example.invalid/wiki]] 与 [[笔记|https://example.invalid/alias]] 后，对照 [https://example.invalid/bracket]\n";
  const state = stateOf(doc);
  assert.equal(literalLinkAt(state, doc.indexOf("https://example.invalid/wiki") + 3), null);
  assert.equal(literalLinkAt(state, doc.indexOf("https://example.invalid/alias") + 3), null);
  assert.equal(standardLinkAt(state, doc.indexOf("https://example.invalid/wiki") + 3), null);
  // 正观测：同一行的方括号文本里的 URL 命中
  assert.equal(literalLinkAt(state, doc.indexOf("https://example.invalid/bracket") + 3)?.form.url, "https://example.invalid/bracket");
});
// ---------------------------------------------------------------------------
// 图片维度：`![S]` 没有 `(target)` 时不是图片（`!` 与方括号是正文），与 `[S]` 同一判据（inlineTargetOf）
// ---------------------------------------------------------------------------

/** 自 open 处向上，第一个从 open 起的 `Image` 节点。 */
function imageNode(state: EditorState, open: number) {
  for (let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(open, 1); n; n = n.parent) {
    if (n.name === "Image" && n.from === open) return n;
  }
  return null;
}

const IMAGE_CASES = CASES.filter((c) => c.label.includes("外无")).map((c) => {
  const doc = c.doc.replace(`[${c.content.src}]`, `![${c.content.src}]`);
  return { ...c, doc, open: c.open, close: c.close + 1, label: `图片 / ${c.label}` };
});

test("图片维度：无 `(target)` 的 `![S]` 不是标准图片，S 里的字面 URL 经字面入口命中且目标逐字是它自己", () => {
  const problems: string[] = [];
  let withUrlChild = 0;
  for (const c of IMAGE_CASES) {
    const state = stateOf(c.doc);
    const node = imageNode(state, c.open);
    if (node === null) { problems.push(`${c.label}: \`![\` 没被解析成 Image`); continue; }
    if (node.getChild("URL") !== null) withUrlChild++;
    if (standardImageTarget(node, (a, b) => state.doc.sliceString(a, b)) !== null) problems.push(`${c.label}: standardImageTarget 非空`);
    let from = c.open + 2;
    for (const url of c.content.urls) {
      const at = c.doc.indexOf(url, from);
      from = at + url.length;
      const hit = literalLinkAt(state, at + 1);
      if (hit === null || hit.form.url !== url) problems.push(`${c.label}: ${url} 字面入口 ${hit === null ? "未命中" : hit.form.url}`);
    }
  }
  assert.deepEqual(problems.slice(0, 20), [], `共 ${problems.length} 条违例 / ${IMAGE_CASES.length} 个用例`);
  // 缺陷输入域：除角括号外的用例里 Image 都挂着 URL 子节点（旧判据据此把它当图片）
  assert.equal(withUrlChild, IMAGE_CASES.filter((c) => c.content.id !== "角括号").length);
});

test("图片对照组：标准图片的目标取 `(` 之后的 URL；标签里的 URL 不入字面入口；`![[…]]` 嵌入里的 URL 不入字面入口", () => {
  const forms: Array<[src: string, target: string]> = [
    ["![图](https://example.invalid/i.png)", "https://example.invalid/i.png"],
    ["![图](<assets/a b.png>)", "<assets/a b.png>"],
    ["![](assets/a.png)", "assets/a.png"],
    ["![https://example.invalid/label](assets/b.png)", "assets/b.png"],
    ["![图](assets/c.png \"标题\")", "assets/c.png"],
  ];
  for (const [src, target] of forms) {
    const doc = `前 ${src} 后\n`;
    const state = stateOf(doc);
    const node = imageNode(state, doc.indexOf(src));
    assert.ok(node, `${src}: Image 节点`);
    assert.equal(standardImageTarget(node, (a, b) => state.doc.sliceString(a, b))?.target, target, `${src}: 目标`);
    const inLabel = src.indexOf("https://example.invalid/label");
    if (inLabel >= 0) assert.equal(literalLinkAt(state, doc.indexOf(src) + inLabel + 2), null, `${src}: 标准图片标签里的 URL 不入选`);
  }
  const embed = "前 ![[https://example.invalid/embed]] 后，对照 ![https://example.invalid/bracket]\n";
  const state = stateOf(embed);
  assert.equal(literalLinkAt(state, embed.indexOf("https://example.invalid/embed") + 3), null, "嵌入里的 URL 不入选");
  assert.equal(literalLinkAt(state, embed.indexOf("https://example.invalid/bracket") + 3)?.form.url, "https://example.invalid/bracket", "正观测");
});

test("图片维度·落点修正：无 `(target)` 的 `![…]` 里的强调照常渲染、末字之后修正到 `**` 之后；标准图片 alt 里的不修正（整体是 widget）", () => {
  const doc = "起点。\n\n前 ![甲 **粗体** 乙] 后\n\n对照 ![**粗体二**](assets/a.png) 尾\n";
  const tail = doc.indexOf("粗体**") + 2; // `粗体` 之后、收尾 `**` 之前
  assert.equal(adjustHiddenInlineTailCaret(stateOf(doc), tail), tail + 2, "方括号文本里的粗体：推过收尾 **");
  const tail2 = doc.indexOf("粗体二**") + 3;
  assert.equal(adjustHiddenInlineTailCaret(stateOf(doc), tail2), tail2, "标准图片 alt 里：装饰层剪枝，不修正");
});

test("标准链接标签里的无 `(target)` `![S]`：每个位置的激活都命中外层链接、目标是 `(` 之后那个；字面入口不叠层（评审 r1 P2-1）", () => {
  // 输入分布：S 取 CONTENTS 全部内容 × 标签里 `![S]` 前后有无正文；对照：链接之外的位置不命中（判据不是恒命中）。
  // 标签里是**标准图片**时同样归外层链接：change add-image-reveal-and-cmd-enter-dec12（Alex 2026-12-12 采纳「外层链接优先」，
  // 鼠标本来就是外层链接优先，键盘取同一层）——此前这里的对照断言「标准图片那一段不归外层链接」是旧口径。
  const problems: string[] = [];
  let checked = 0;
  for (const c of CONTENTS) for (const [pre, post] of [["甲 ", " 丙"], ["", ""]] as const) {
    const label = `${pre}![${c.src}]${post}`;
    const doc = `起点。\n\n前 [${label}](https://example.invalid/outer) 后\n`;
    const state = stateOf(doc);
    const at = doc.indexOf(`[${label}]`);
    const outer = standardLinkAt(state, at + 1);
    // 生成器自检：外层确实是标准链接（不成链的用例不属本维度；末尾断言全部用例都入列）
    if (outer === null || outer.target !== "https://example.invalid/outer" || outer.from !== at) continue;
    checked++;
    const img = doc.indexOf("![", at);
    for (let pos = img; pos <= img + 2 + c.src.length + 1; pos++) {
      const hit = standardLinkAt(state, pos);
      if (hit === null || hit.target !== "https://example.invalid/outer") problems.push(`${c.id} ${JSON.stringify(label)} @${pos - img}: standardLinkAt ${hit === null ? "null" : hit.target}`);
      if (literalLinkAt(state, pos) !== null) problems.push(`${c.id} ${JSON.stringify(label)} @${pos - img}: 字面入口叠层`);
    }
  }
  assert.deepEqual(problems.slice(0, 20), [], `共 ${problems.length} 条违例`);
  // 覆盖面：全部内容 × 两种前后文都入列（外层都解析成标准链接——自检没有丢掉任何用例）
  assert.equal(checked, CONTENTS.length * 2);
  // 标签里是标准图片时，图片那一段同样归外层链接（外层链接优先，change add-image-reveal-and-cmd-enter-dec12）；
  // 对照：链接之外的「前」「后」不命中。
  const doc = "前 [甲 ![乙](assets/p.png) 丙](https://example.invalid/outer) 后\n";
  const state = stateOf(doc);
  assert.equal(standardLinkAt(state, doc.indexOf("乙"))?.target, "https://example.invalid/outer", "标准图片内命中外层链接");
  assert.equal(standardLinkAt(state, doc.indexOf("丙"))?.target, "https://example.invalid/outer", "正观测");
  assert.equal(standardLinkAt(state, doc.indexOf("前")), null, "对照：链接之外不命中");
  assert.equal(standardLinkAt(state, doc.indexOf("后")), null, "对照：链接之外不命中");
});

test("`![[…]]` 嵌入的语法形状：`Image` 下恰有一个覆盖 `[…]` 的内层 `Link`（links.ts / inline-render-state.ts 两处防御性 wikilink 排除所依赖的假设）", () => {
  // 两处 Image 层的 wikilink 排除在现行形状下不可达（评审 r1 P3-2）：嵌入里的一切先被这个内层 Link 的 wikilink 区间判据截住。
  // 这里钉住形状本身——parser 升级改了形状时这条先红，提醒复核那两处冗余是否变成承重判据。
  for (const src of ["![[https://example.invalid/embed]]", "![[a.png|300]]", "![[笔记]]", "![[笔记|https://example.invalid/alias]]"]) {
    const doc = `前 ${src} 后\n`;
    const state = stateOf(doc);
    const node = imageNode(state, doc.indexOf(src));
    assert.ok(node, `${src}: Image 节点`);
    const inner = node.getChildren("Link");
    assert.equal(inner.length, 1, `${src}: 内层 Link 个数`);
    assert.equal(doc.slice(inner[0].from, inner[0].to), src.slice(2, -1), `${src}: 内层 Link 覆盖 [ … ]`);
  }
});

// change fix-linked-image-arrow-wrap-dec13：「图片恰好是链接全部显示内容」的语法判据——命中时装饰层把尾标交给图片 widget 去画。
test("soleImageOfLink：只在显示文本恰好是一张标准图片时命中", () => {
  const cases: Array<{ src: string; image: string | null }> = [
    { src: "[![徽章](b.svg)](https://example.invalid/x)", image: "![徽章](b.svg)" },
    { src: "[![徽章](b.svg)](note.md)", image: "![徽章](b.svg)" },
    { src: "[![](b.svg)](https://example.invalid/x)", image: "![](b.svg)" },
    { src: "[![徽章](https://example.invalid/b.svg)](https://example.invalid/x)", image: "![徽章](https://example.invalid/b.svg)" },
    // 反例：显示文本里另有文字 / 两张图 / 强调包着图片 / 不是标准图片（无 `(target)`）
    { src: "[前缀 ![徽章](b.svg)](https://example.invalid/x)", image: null },
    { src: "[![徽章](b.svg) 后缀](https://example.invalid/x)", image: null },
    { src: "[![甲](a.svg)![乙](b.svg)](https://example.invalid/x)", image: null },
    { src: "[**![徽章](b.svg)**](https://example.invalid/x)", image: null },
    { src: "[![徽章]](https://example.invalid/x)", image: null },
    { src: "[纯文字](https://example.invalid/x)", image: null },
  ];
  for (const c of cases) {
    const state = stateOf(c.src + "\n");
    const doc = state.doc;
    let link: Parameters<typeof standardLinkParts>[0] | null = null;
    syntaxTree(state).iterate({ enter: (ref) => { if (link === null && ref.name === "Link" && ref.from === 0) link = ref.node; } });
    assert.ok(link, c.src + "：找不到外层 Link");
    const parts = standardLinkParts(link, doc);
    assert.ok(parts, c.src + "：外层应是标准链接");
    const got = soleImageOfLink(link, parts, doc);
    assert.equal(got === null ? null : doc.sliceString(got.from, got.to), c.image, c.src);
  }
});
