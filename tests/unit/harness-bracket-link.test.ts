// harness 面板 Markdown 渲染：方括号文本不构成链接（change fix-harness-bracket-link-dec12）。
//
// 缺陷：面板的 `Link` 分支只看 `getChild("URL")`——lezer 把方括号文本里的裸 URL 也挂成 `Link` 的 `URL` 子节点，
// 于是 `[甲 https://… 乙]`、`[https://…]`、引用点 `[https://…][r]` 被渲染成一个锚，（原先 URL 子节点还被整段跳过，
// 显示文本里的 URL 丢失）；`[https://a](https://b)` 有两个 `URL` 子节点，href 取到标签里的 a。
// 判据与编辑器同一份：`src/preview/links.ts` 的 `inlineTargetOf`（`]` 紧跟 `(`，目标取 `(` 之后的 URL）。
//
// 不变量（合同条款见 openspec/specs/harness/spec.md「方括号文本不构成链接」）——输入分布 = 方括号内容 × 后缀 × 外层强调 ×
// 块上下文：
//   I1  方括号文本里不产「整段方括号」的锚：方括号与后缀原文可见；S 与它不在方括号里时渲染相同（逐节点）。
//   I2  S 里的裸 URL / 自动链接按面板既有的字面 URL 规则：一个只含 URL 的锚（href = 文本 = URL）。
//   I3  标准链接 `[S](target)`：href 取 `(` 之后的目标；显示文本是 `[` 与 `]` 之间的全部内容（含标签里的 URL，按文本）；
//       锚内不再嵌锚。
//   I4  图片同一判据：无 `(target)` 的 `![S]` 不是图片（`!` 与方括号是正文，S 同 I1 / I2）；标准图片仍按转义原文展示（隐私口径不变）。
//
// 模型法（对齐编辑器侧 bracket-link-shape 的口径）：控制文档里把 S 换成一个纯文本占位符，渲染后在序列化串里把占位符换成
// 「`[` + S 的期望序列化 + `]` + 后缀」；期望由内容表按构造给出，不引用被测渲染器。

import { test } from "node:test";
import assert from "node:assert/strict";
import { GFM, parser } from "@lezer/markdown";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { renderMarkdownInto } from "../../src/harness-panel.ts";
import { standardImageTarget, standardLinkParts } from "../../src/preview/links.ts";
import { completeTree } from "./syntax-tree.ts";
import type { PathLinkRenderContext } from "../../src/harness-panel.ts";

// ---------------------------------------------------------------------------
// 最小 DOM 替身（有序子节点：序列化要看节点顺序；各持一份替身是刻意的，见 tabs.test.ts 文件头）
// ---------------------------------------------------------------------------

class Node_ {
  kids: Node_[] = [];
  parent: Node_ | null = null;
  href = "";
  title = "";
  className = "";
  tabIndex = 0;
  type = "";
  readonly dataset: Record<string, string> = {};
  readonly attrs = new Map<string, string>();
  readonly tag: string;
  private value: string;
  constructor(tag: string, value = "") {
    this.tag = tag;
    this.value = value;
  }
  get textContent(): string {
    return this.value + this.kids.map((kid) => kid.textContent).join("");
  }
  set textContent(next: string) {
    this.kids = next === "" ? [] : [new Node_("#text", next)];
    this.value = "";
  }
  get children(): Node_[] {
    return this.kids.filter((kid) => kid.tag !== "#text");
  }
  get childElementCount(): number {
    return this.children.length;
  }
  get parentElement(): Node_ | null {
    return this.parent;
  }
  append(...incoming: Node_[]): void {
    for (const node of incoming) {
      node.parent = this;
      this.kids.push(node);
    }
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  addEventListener(): void {}
  closest(): Node_ | null {
    return null;
  }
  querySelectorAll(): Node_[] {
    return [];
  }
  /** 深度优先收集标签命中的后代（含自身）。 */
  all(tag: string): Node_[] {
    const out: Node_[] = this.tag === tag ? [this] : [];
    for (const kid of this.kids) out.push(...kid.all(tag));
    return out;
  }
}

function installFakeDom(): void {
  (globalThis as unknown as Record<string, unknown>).document = {
    createElement: (tag: string) => new Node_(tag),
    createElementNS: (_ns: string, tag: string) => new Node_(tag),
    createTextNode: (text: string) => new Node_("#text", text),
  };
}

/** 序列化：文本原样、元素 `<tag>…</tag>`、锚带 href、路径按钮记为 `<path>`；相邻文本节点自然拼接。 */
function ser(node: Node_): string {
  if (node.tag === "#text") return node.textContent;
  const inner = node.kids.map(ser).join("");
  if (node.tag === "a") return `<a href="${node.href}">${inner}</a>`;
  // 路径按钮记完整路径（`title`）：可见文本是短名（change harness-path-shorthand-jan01），这里守的是候选切段口径。
  if (node.className === "lumir-hp-pathlink") return `<path>${node.title}</path>`;
  return `<${node.tag}>${inner}</${node.tag}>`;
}

function render(source: string, ctx?: PathLinkRenderContext): Node_ {
  installFakeDom();
  const host = new Node_("div");
  renderMarkdownInto(host as unknown as HTMLElement, source, ctx);
  return host;
}

// ---------------------------------------------------------------------------
// 输入分布
// ---------------------------------------------------------------------------

const U = "https://example.invalid/bare";
const W = "https://example.invalid/second";
const T = "https://example.invalid/target";
const MARK = "ΩΩ";

/** 期望片段：t = 正文；a = 字面 URL 锚（href = URL，文本缺省 = URL）；m = 包一层标签。 */
type Seg = { t: string } | { a: string; text?: string } | { m: string; of: Seg[] };
const t = (text: string): Seg => ({ t: text });
const a = (url: string, text?: string): Seg => ({ a: url, text });

function expectOf(segs: Seg[]): string {
  return segs
    .map((seg) => {
      if ("t" in seg) return seg.t;
      if ("a" in seg) return `<a href="${seg.a}">${seg.text ?? seg.a}</a>`;
      return `<${seg.m}>${expectOf(seg.of)}</${seg.m}>`;
    })
    .join("");
}

/** 方括号内容 S：原文 + 期望（按字面 URL 规则）+ 其中 URL 个数。 */
interface Content {
  name: string;
  s: string;
  segs: Seg[];
  urls: number;
}

const CONTENTS: Content[] = [
  { name: "两侧有正文的裸 URL", s: `甲 ${U} 乙`, segs: [t("甲 "), a(U), t(" 乙")], urls: 1 },
  { name: "只有 URL", s: U, segs: [a(U)], urls: 1 },
  { name: "两个 URL", s: `${U} 和 ${W}`, segs: [a(U), t(" 和 "), a(W)], urls: 2 },
  { name: "无 scheme 的 www", s: "www.example.invalid/a", segs: [a("www.example.invalid/a")], urls: 1 },
  { name: "邮箱字面量", s: "me@example.invalid", segs: [a("me@example.invalid")], urls: 1 },
  { name: "角括号自动链接", s: `甲 <${U}> 乙`, segs: [t("甲 "), a(U), t(" 乙")], urls: 1 },
  { name: "强调里的 URL（前有强调）", s: `__粗__ ${U}`, segs: [{ m: "strong", of: [t("粗")] }, t(" "), a(U)], urls: 1 },
  { name: "URL 在强调内", s: `_斜 ${U} 尾_`, segs: [{ m: "em", of: [t("斜 "), a(U), t(" 尾")] }], urls: 1 },
  { name: "内层方括号", s: `[内 ${U}]`, segs: [t("[内 "), a(U), t("]")], urls: 1 },
  { name: "纯文字（无 URL）", s: "纯文字 abc", segs: [t("纯文字 abc")], urls: 0 },
];

interface Suffix {
  name: string;
  raw: string;
  /** 后缀在渲染态的正文（转义的反斜杠被吃掉）。 */
  shown: string;
}

const SUFFIXES: Suffix[] = [
  { name: "无", raw: "", shown: "" },
  { name: "引用标签 [r]", raw: "[r]", shown: "[r]" },
  { name: "空引用标签 []", raw: "[]", shown: "[]" },
  { name: "不相接的括号", raw: " (note.md)", shown: " (note.md)" },
  { name: "未闭合括号", raw: "(note.md", shown: "(note.md" },
  { name: "转义括号", raw: "\\(note.md)", shown: "(note.md)" },
];

const EMPHASES = [
  { name: "无", open: "", close: "", tag: "" },
  { name: "粗体", open: "**", close: "**", tag: "strong" },
  { name: "删除线", open: "~~", close: "~~", tag: "s" },
  { name: "斜体", open: "*", close: "*", tag: "em" },
];

const BLOCKS: { name: string; wrap: (line: string) => string }[] = [
  { name: "段落", wrap: (line) => line },
  { name: "列表项", wrap: (line) => `- ${line}` },
  { name: "引用", wrap: (line) => `> ${line}` },
  { name: "标题", wrap: (line) => `# ${line}` },
  { name: "表格 cell", wrap: (line) => `| 列 |\n|---|\n| ${line} |` },
];

/** 一行：`前 <inner> 后`，外层套强调。 */
function lineOf(inner: string, emphasis: (typeof EMPHASES)[number]): string {
  return `${emphasis.open}前 ${inner} 后${emphasis.close}`;
}

interface Case {
  label: string;
  /** 被测文档。 */
  doc: string;
  /** 控制文档（S 部分换成占位符）。 */
  control: string;
  /** 占位符处期望的序列化。 */
  expected: string;
}

/** 跑一组用例：控制文档渲染后把占位符换成期望串，应与被测文档的渲染逐字相同。返回违例。 */
function violationsOf(cases: Case[]): string[] {
  const out: string[] = [];
  for (const c of cases) {
    const control = ser(render(c.control));
    if (control.split(MARK).length !== 2) {
      out.push(`${c.label}：控制文档里占位符不恰出现一次（测试自身问题）：${control}`);
      continue;
    }
    const want = control.replace(MARK, c.expected);
    const got = ser(render(c.doc));
    if (got !== want) out.push(`${c.label}\n    文档 ${JSON.stringify(c.doc)}\n    期望 ${want}\n    实得 ${got}`);
  }
  return out;
}

function report(violations: string[], total: number): string {
  return `共 ${violations.length} 条违例 / ${total} 个用例\n${violations.slice(0, 4).join("\n")}`;
}

function bracketCases(prefix: string, label: string): Case[] {
  const cases: Case[] = [];
  for (const content of CONTENTS)
    for (const suffix of SUFFIXES)
      for (const emphasis of EMPHASES)
        for (const block of BLOCKS) {
          cases.push({
            label: `${label} / ${content.name} / 后缀 ${suffix.name} / 强调 ${emphasis.name} / ${block.name}`,
            doc: block.wrap(lineOf(`${prefix}[${content.s}]${suffix.raw}`, emphasis)),
            control: block.wrap(lineOf(MARK, emphasis)),
            expected: `${prefix}[${expectOf(content.segs)}]${suffix.shown}`,
          });
        }
  return cases;
}

// ---------------------------------------------------------------------------
// 生成器自检：输入域确实是缺陷输入（URL 子节点挂在 Link / Image 之下）
// ---------------------------------------------------------------------------

const mdParser = parser.configure([GFM]);

function hasUrlUnder(source: string, host: "Link" | "Image"): boolean {
  let found = false;
  mdParser.parse(source).iterate({
    enter(node) {
      if (node.name === "URL") {
        for (let p = node.node.parent; p !== null; p = p.parent) {
          if (p.name === host) found = true;
        }
      }
    },
  });
  return found;
}

test("生成器自检：含 URL 的内容在 [S] 与 ![S] 下都让 URL 挂在 Link / Image 节点之下（缺陷输入域）", () => {
  const missing: string[] = [];
  for (const content of CONTENTS) {
    if (content.urls === 0) continue;
    if (!hasUrlUnder(`[${content.s}]`, "Link")) missing.push(`[${content.s}] 没有 Link 之下的 URL`);
    if (!hasUrlUnder(`![${content.s}]`, "Image")) missing.push(`![${content.s}] 没有 Image 之下的 URL`);
  }
  assert.deepEqual(missing, [], "生成器没有覆盖缺陷输入——属性测试会空转");
  assert.ok(CONTENTS.some((content) => content.urls === 0), "对照：无 URL 的内容也在分布里");
});

// ---------------------------------------------------------------------------
// I1 / I2：方括号文本
// ---------------------------------------------------------------------------

test("方括号文本：方括号与后缀是正文、S 按正文渲染、里面的 URL 是只含 URL 的锚（内容 × 后缀 × 强调 × 块）", () => {
  const cases = bracketCases("", "方括号");
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

test("方括号文本的锚：href 非空、等于文本、不含方括号（绝对判据，不经模型）", () => {
  const bad: string[] = [];
  for (const content of CONTENTS)
    for (const suffix of SUFFIXES) {
      const host = render(`前 [${content.s}]${suffix.raw} 后`);
      const anchors = host.all("a");
      if (anchors.length !== content.urls) bad.push(`${content.name} / ${suffix.name}：锚 ${anchors.length} 个，应为 ${content.urls}`);
      for (const anchor of anchors) {
        if (anchor.href === "") bad.push(`${content.name}：空 href 的锚`);
        if (/[\[\]]/.test(anchor.textContent)) bad.push(`${content.name}：锚文本含方括号 ${anchor.textContent}`);
        if (anchor.textContent !== anchor.href) bad.push(`${content.name}：锚文本 ${anchor.textContent} ≠ href ${anchor.href}`);
      }
      const text = host.textContent;
      if (!text.includes(`[`) || !text.includes("]")) bad.push(`${content.name} / ${suffix.name}：方括号不可见 ${text}`);
    }
  assert.deepEqual(bad, []);
});

test("引用点与引用定义并存：引用点是方括号文本（不是锚），定义行不上屏", () => {
  const host = render(`见 [文字][ref] 与 [ref] 结束\n\n[ref]: ${T}`);
  assert.equal(host.all("a").length, 0, "引用点不产锚（lezer 不把定义处的 URL 挂到引用点，拿不到目标就不该猜）");
  assert.equal(ser(host), `<div><p>见 [文字][ref] 与 [ref] 结束</p></div>`);
});

test("别名 / wikilink 形态：面板没有 wikilink 语义，括号原文可见，URL 按字面 URL 规则", () => {
  assert.equal(ser(render("[[笔记]]")), "<div><p>[[笔记]]</p></div>");
  assert.equal(ser(render(`[[笔记|${U}]]`)), `<div><p>[[笔记|<a href="${U}">${U}</a>]]</p></div>`);
  assert.equal(ser(render(`[[${U}]]`)), `<div><p>[[<a href="${U}">${U}</a>]]</p></div>`);
  assert.equal(ser(render("![[a.png]]")), "<div><p>![[a.png]]</p></div>");
});

test("空目标 [x]() 不是标准链接（与编辑器同判据）：原文可见、不产空 href 锚", () => {
  const host = render("前 [x]() 后");
  assert.equal(host.all("a").length, 0);
  assert.equal(host.textContent, "前 [x]() 后");
});

test("方括号文本里的路径候选与正文同口径（passthrough 上下文）", () => {
  const ctx: PathLinkRenderContext = {
    isFile: (path) => path === "src/a.md",
    isDir: () => false,
    openFile: () => {},
    revealDir: () => {},
  };
  assert.equal(ser(render("见 [src/a.md] 后", ctx)), "<div><p>见 [<path>src/a.md</path>] 后</p></div>");
  assert.equal(ser(render("见 src/a.md 后", ctx)), "<div><p>见 <path>src/a.md</path> 后</p></div>", "对照：同一路径在正文里");
  // 标准链接的显示文本里不链接化（锚内不嵌可点元素，既有口径）。
  assert.equal(ser(render(`见 [src/a.md](${T}) 后`, ctx)), `<div><p>见 <a href="${T}">src/a.md</a> 后</p></div>`);
});

// ---------------------------------------------------------------------------
// I3：标准链接
// ---------------------------------------------------------------------------

interface Standard {
  name: string;
  src: string;
  /** 期望的锚（href 与锚内序列化）。 */
  href: string;
  inner: string;
}

const STANDARDS: Standard[] = [
  { name: "普通标签", src: `[文字](${T})`, href: T, inner: "文字" },
  { name: "标签是 URL（目标取 ( 之后）", src: `[${U}](${T})`, href: T, inner: U },
  { name: "标签含 URL 与正文", src: `[甲 ${U} 乙](${T})`, href: T, inner: `甲 ${U} 乙` },
  { name: "标签是 URL、目标是笔记", src: `[${U}](note.md)`, href: "note.md", inner: U },
  { name: "标签里强调含 URL", src: `[__粗__ ${U}](${T})`, href: T, inner: `<strong>粗</strong> ${U}` },
  { name: "URL 在强调内", src: `[_${U}_](${T})`, href: T, inner: `<em>${U}</em>` },
  { name: "标签里的角括号自动链接", src: `[甲 <${U}> 乙](${T})`, href: T, inner: `甲 ${U} 乙` },
  { name: "带 title", src: `[文字](${T} "标题")`, href: T, inner: "文字" },
  { name: "空标签", src: `[](${T})`, href: T, inner: "" },
];

test("标准链接：href 取 ( 之后的目标，显示文本是方括号之间的全部内容，锚内不嵌锚（内容 × 强调 × 块）", () => {
  const cases: Case[] = [];
  for (const std of STANDARDS)
    for (const emphasis of EMPHASES)
      for (const block of BLOCKS) {
        cases.push({
          label: `标准链接 / ${std.name} / 强调 ${emphasis.name} / ${block.name}`,
          doc: block.wrap(lineOf(std.src, emphasis)),
          control: block.wrap(lineOf(MARK, emphasis)),
          expected: `<a href="${std.href}">${std.inner}</a>`,
        });
      }
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

test("标准链接里没有嵌套锚、没有空 href（绝对判据）", () => {
  for (const std of STANDARDS) {
    const host = render(`前 ${std.src} 后`);
    const anchors = host.all("a");
    assert.equal(anchors.length, 1, `${std.name}：恰一个锚`);
    assert.equal(anchors[0].all("a").length, 1, `${std.name}：锚内不再嵌锚`);
    assert.equal(anchors[0].href, std.href, `${std.name}：href`);
  }
});

// ---------------------------------------------------------------------------
// I4：图片同一判据
// ---------------------------------------------------------------------------

test("无 (target) 的 ![S]：不是图片，! 与方括号是正文，S 同方括号文本（内容 × 后缀 × 强调 × 块）", () => {
  const cases = bracketCases("!", "![S]");
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

test("标准图片：按转义原文展示（不加载、不产锚），标签里的 URL 不成锚、不被当成图片源", () => {
  const sources = [
    "![alt](assets/b.png)",
    `![${U}](assets/b.png)`,
    `![甲 ${U} 乙](assets/b.png)`,
    `![alt](${T}/i.png)`,
    `![alt](${T}/i.png "标题")`,
  ];
  for (const source of sources) {
    const host = render(`前 ${source} 后`);
    assert.equal(host.all("a").length, 0, `${source}：不产锚`);
    assert.equal(ser(host), `<div><p>前 ${source} 后</p></div>`, `${source}：按原文展示`);
  }
});
// ---------------------------------------------------------------------------
// 与编辑器同一判据（单一真源）：编辑器 links.ts 判「标准链接 / 标准图片」⇔ 面板按标准形态渲染
// ---------------------------------------------------------------------------

test("与编辑器同判据：同一批输入上，编辑器判标准链接 / 标准图片 ⇔ 面板按标准形态渲染", () => {
  const label = `甲 ${U} 乙`;
  const tails = [
    "", "[r]", "[]", " (note.md)", "(note.md", "\\(note.md)",
    `(${T})`, `(${T} "标题")`, `( ${T} )`, `(<${T}>)`, "(note.md)", "()", "( )",
  ];
  let standard = 0;
  let nonStandard = 0;
  const diffs: string[] = [];
  for (const bang of ["", "!"])
    for (const outer of ["", "[", "!["])
      for (const tail of tails) {
        const source = `前 ${outer}${bang}[${label}]${tail}${outer === "" ? "" : "]"} 后`;
        const state = completeTree(EditorState.create({ doc: source, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })] }));
        // 编辑器侧：语法树里任一 Link / Image 节点是否为标准形态（同一份 links.ts 判据）。
        let editorStandardLink = false;
        let editorStandardImage = false;
        syntaxTree(state).iterate({
          enter(node) {
            if (node.name === "Link" && standardLinkParts(node.node, state.doc) !== null) editorStandardLink = true;
            if (node.name === "Image" && standardImageTarget(node.node, (from, to) => state.doc.sliceString(from, to)) !== null) editorStandardImage = true;
          },
        });
        // 面板侧：标准链接 = 有一个锚，文本是完整显示文本（label URL 不另成锚）；标准图片 = 不产锚（按转义原文展示）。
        const host = render(source);
        const anchors = host.all("a");
        const panelStandardLink = anchors.some((anchor) => anchor.textContent === label);
        const imageNodes = bang === "!" || outer === "![";
        const panelStandardImage = imageNodes && anchors.length === 0 && host.textContent.includes(`](`);
        if (editorStandardLink !== panelStandardLink) diffs.push(`链接 ${JSON.stringify(source)}：编辑器 ${editorStandardLink} / 面板 ${panelStandardLink}`);
        if (imageNodes && editorStandardImage !== panelStandardImage) diffs.push(`图片 ${JSON.stringify(source)}：编辑器 ${editorStandardImage} / 面板 ${panelStandardImage}`);
        if (editorStandardLink || editorStandardImage) standard += 1;
        else nonStandard += 1;
      }
  assert.deepEqual(diffs, []);
  assert.ok(standard > 0 && nonStandard > 0, `对照组两侧都要在场（标准 ${standard} / 非标准 ${nonStandard}）`);
});

