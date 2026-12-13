// harness 面板 Markdown 渲染：裸 URL 的文本边界（change fix-panel-bare-url-cjk-dec13）。
//
// 缺陷：面板的 appendLiteralUrl 直接取 GFM URL 节点的整段原文作锚的文本与 href。GFM 的路径段是 [^\s<]*，
// 紧跟裸 URL 的 CJK / 全角字符被一并吞进节点——「见 https://example.invalid/abc中文说明」的锚文本与 href 含「中文说明」。
// 编辑器侧同一边界已在 change fix-bare-url-cjk-boundary-nov21 修过，判据单点在 src/preview/links.ts（urlNodeTarget /
// bareUrlTarget）；面板与编辑器是同一语义的两个消费面，必须共用那一份（REVIEW.md「同一语义两处真源」条）。
//
// 不变量（合同条款见 openspec/specs/harness/spec.md「harness 面板里裸 URL 的文本边界」）——输入分布 =
// URL 形态 × 紧随字符类别 × 所在块 / 外层强调 / 方括号文本：
//   I1  裸 URL 的锚（文本与 href）止于首个 CJK / 全角字符之前；该字符及其后同一 URL 节点里的全部字符是紧随的正文，不入锚、
//       不另成锚（含其中的 ASCII 路径字符与另一个 URL）。
//   I2  非 CJK Unicode（café / путь / δοκιμή）、ASCII 路径字符、百分号编码完整留在锚里，不触发截断。
//   I2' 收窄处再按 GFM 扩展自动链接的尾随标点规则剔除（? ! . , : * _ ~、不配对的 )、实体引用 &…;）：紧贴 CJK 之前的这些标点
//       是紧随的正文，不在锚里；配对的括号与其它 ASCII 字符（- = / # %41）留在锚里。
//   I3  收窄只作用于裸 URL：角括号自动链接、标准链接目标、标准链接的显示文本、标准图片原文、代码里的 URL 不变。
//   I4  收窄之后的尾部按正文渲染（路径候选照常扫描）。
//   I5  与编辑器同判据：同一输入上面板锚的 href 恒等于编辑器 literalLinkOfNode 的目标；面板源码不另写 CJK 判据。
//
// 模型法（同 harness-bracket-link.test.ts）：控制文档里把 URL 部分换成纯文本占位符，渲染后把占位符换成「按构造给出的期望」，
// 与被测文档的渲染逐字比较；期望不引用被测渲染器。本文件的 TS 代码不用模板字符串，字符串一律拼接。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { GFM, parser } from "@lezer/markdown";
import { renderMarkdownInto } from "../../src/harness-panel.ts";
import { literalLinkOfNode, urlNodeTarget } from "../../src/preview/links.ts";
import { completeTree } from "./syntax-tree.ts";
import type { PathLinkRenderContext } from "../../src/harness-panel.ts";

// ---------------------------------------------------------------------------
// 最小 DOM 替身（有序子节点；各持一份替身是刻意的，见 tabs.test.ts 文件头）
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

/** 序列化：文本原样、元素 <tag>…</tag>、锚带 href、路径按钮记为 <path>；相邻文本节点自然拼接。 */
function ser(node: Node_): string {
  if (node.tag === "#text") return node.textContent;
  const inner = node.kids.map(ser).join("");
  if (node.tag === "a") return '<a href="' + node.href + '">' + inner + "</a>";
  if (node.className === "lumir-hp-pathlink") return "<path>" + inner + "</path>";
  return "<" + node.tag + ">" + inner + "</" + node.tag + ">";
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

const MARK = "ΩΩ";
const OTHER = "https://example.invalid/other";

/** URL 形态的主干（含 scheme 的路径形态）。末字符是字母数字：无紧随字符时 GFM 不会修剪它。 */
const PREFIXES = [
  "https://example.invalid/abc",
  "http://example.invalid:8080/a/b",
  "https://example.invalid/p?q=1&x=2#frag",
  "https://example.invalid/a_b-c.d/e",
];
/** 紧贴主干的非 CJK 延续：非 CJK Unicode、百分号编码、ASCII 路径字符，全部必须留在锚里（I2）。末字符仍是字母数字。 */
const MIDS = ["", "café", "путь", "δοκιμή", "naïve/über", "%E4%B8%AD", "%E4%B8%AD%E6%96%87?q=%E4%B8%AD", "x_y-z.w~v/u"];
/** 主干 + 延续 = 锚应当覆盖的目标；另加三个无法接延续的形态（仅主机、www 字面量、邮箱字面量，面板既有口径是它们也上屏为锚）。 */
const BASES: string[] = [];
for (const prefix of PREFIXES) for (const mid of MIDS) BASES.push(prefix + mid);
BASES.push("https://example.invalid", "www.example.invalid/abc", "me@example.invalid");

/** 紧随字符类别：无 / Han / 假名 / 谚文 / 全角标点 / 全角字母数字 / CJK 之后接 ASCII 路径字符与另一个 URL。
 *  「另一个 URL」只对带路径的形态成立（路径段 [^\s<]* 把它整段吞进同一个 URL 节点，由边界收为正文）；仅主机与邮箱的 URL 节点止于
 *  域名（没有 / 就没有路径段可吞），其后的 https://… 是语法树里**另一个**独立的裸 URL，照常成锚——见单独的一条用例。 */
const TAILS: { name: string; text: string }[] = [
  { name: "无", text: "" },
  { name: "Han", text: "中文说明" },
  { name: "平假名", text: "かな" },
  { name: "片假名", text: "カナ" },
  { name: "谚文", text: "한국어" },
  { name: "全角逗号", text: "，" },
  { name: "全角句号", text: "。" },
  { name: "顿号", text: "、" },
  { name: "全角括号", text: "（" },
  { name: "全角字母", text: "ＡＢＣ" },
  { name: "全角数字", text: "１２３" },
  { name: "CJK 后接 ASCII 路径字符", text: "中文说明abc/def.html" },
  { name: "CJK 后接另一个 URL", text: "中文" + OTHER },
];
const CUT_TAILS = TAILS.filter((tail) => tail.text !== "");
const HOST_ONLY = "https://example.invalid";
const EMAIL = "me@example.invalid";
/** 某个形态在某个紧随字符下的「另一个 URL」是否被吞进同一个 URL 节点（没有路径段的形态——仅主机、邮箱——不吞）。 */
function swallowsOtherUrl(base: string, tail: { text: string }): boolean {
  return !((base === HOST_ONLY || base === EMAIL) && tail.text.includes(OTHER));
}

const EMPHASES = [
  { name: "无", open: "", close: "" },
  { name: "粗体", open: "**", close: "**" },
  { name: "删除线", open: "~~", close: "~~" },
  { name: "斜体", open: "*", close: "*" },
];

const BLOCKS: { name: string; wrap: (line: string) => string }[] = [
  { name: "段落", wrap: (line) => line },
  { name: "列表项", wrap: (line) => "- " + line },
  { name: "引用", wrap: (line) => "> " + line },
  { name: "标题", wrap: (line) => "# " + line },
  { name: "表格 cell", wrap: (line) => "| 列 |\n|---|\n| " + line + " |" },
];

interface Case {
  label: string;
  doc: string;
  control: string;
  expected: string;
}

function anchor(href: string, text: string = href): string {
  return '<a href="' + href + '">' + text + "</a>";
}

/** 跑一组用例：控制文档渲染后把占位符换成期望串，应与被测文档的渲染逐字相同。返回违例。 */
function violationsOf(cases: Case[]): string[] {
  const out: string[] = [];
  for (const c of cases) {
    const control = ser(render(c.control));
    if (control.split(MARK).length !== 2) {
      out.push(c.label + "：控制文档里占位符不恰出现一次（测试自身问题）：" + control);
      continue;
    }
    const want = control.replace(MARK, c.expected);
    const got = ser(render(c.doc));
    if (got !== want) out.push(c.label + "\n    文档 " + JSON.stringify(c.doc) + "\n    期望 " + want + "\n    实得 " + got);
  }
  return out;
}

function report(violations: string[], total: number): string {
  return "共 " + violations.length + " 条违例 / " + total + " 个用例\n" + violations.slice(0, 4).join("\n");
}

/** 一行：前 <inner> 后，外层套强调。 */
function lineOf(inner: string, emphasis: (typeof EMPHASES)[number]): string {
  return emphasis.open + "前 " + inner + " 后" + emphasis.close;
}

// ---------------------------------------------------------------------------
// 生成器自检 + 绝对判据（不经模型）
// ---------------------------------------------------------------------------

const mdParser = parser.configure([GFM]);

/** 语法树里第一个 URL 节点的原文。 */
function firstUrlNodeText(source: string): string | null {
  let found: string | null = null;
  mdParser.parse(source).iterate({
    enter(node) {
      if (found === null && node.name === "URL") found = source.slice(node.from, node.to);
    },
  });
  return found;
}

test("生成器自检：带路径的形态里，紧随的 CJK / 全角字符确被 GFM 吞进同一个 URL 节点（缺陷输入域）；无路径形态的节点止于域名", () => {
  const missing: string[] = [];
  for (const base of BASES)
    for (const tail of CUT_TAILS) {
      const node = firstUrlNodeText("前 " + base + tail.text + " 后");
      const hasPath = base !== HOST_ONLY && base !== EMAIL;
      const want = hasPath ? base + tail.text : base;
      if (node !== want) missing.push(base + " / " + tail.name + "：URL 节点 " + JSON.stringify(node) + "，应为 " + JSON.stringify(want));
    }
  assert.deepEqual(missing, [], "生成器没有覆盖缺陷输入——属性测试会空转");
});

/** 独立于被测实现的 CJK / 全角字符类（测试自带的绝对判据，口径取自 spec 条款：Han / 假名 / 谚文 / CJK 符号与全角块）。 */
const CJK_OR_FULLWIDTH = /[\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uFE30-\uFE6F\uFF00-\uFFEF]/u;

test("绝对判据：裸 URL 的锚（文本与 href）不含任何 CJK / 全角字符；非 CJK 的非 ASCII 字符照常在锚里", () => {
  const bad: string[] = [];
  let withNonAscii = 0;
  for (const base of BASES)
    for (const tail of TAILS)
      for (const block of BLOCKS) {
        const host = render(block.wrap("前 " + base + tail.text + " 后"));
        for (const a of host.all("a")) {
          if (a.href !== a.textContent) bad.push(base + " / " + tail.name + "：href ≠ 文本");
          if (CJK_OR_FULLWIDTH.test(a.href)) bad.push(base + " / " + tail.name + " / " + block.name + "：锚含 CJK / 全角：" + a.href);
          if (/[^\x00-\x7F]/.test(a.href)) withNonAscii += 1;
        }
      }
  assert.deepEqual(bad, []);
  assert.ok(withNonAscii > 0, "对照组在场：café / путь / δοκιμή 确实留在了锚里（否则本条会被「全部截成 ASCII」蒙混）");
});

test("没有路径段的形态（仅主机、邮箱）：URL 节点止于域名，其后的 CJK 是正文，再往后独立的 https://… 是另一个裸 URL，照常成锚", () => {
  for (const base of [HOST_ONLY, EMAIL]) {
    const got = ser(render("前 " + base + "中文" + OTHER + " 后"));
    assert.equal(got, "<div><p>前 " + anchor(base) + "中文" + anchor(OTHER) + " 后</p></div>", base);
  }
});

// ---------------------------------------------------------------------------
// I1 / I2：块 × 外层强调 × URL 形态 × 紧随字符
// ---------------------------------------------------------------------------

test("裸 URL 的文本边界：锚止于首个 CJK / 全角字符之前，紧随字符是正文，非 CJK 延续留在锚里（形态 × 紧随字符 × 强调 × 块）", () => {
  const cases: Case[] = [];
  for (const base of BASES)
    for (const tail of TAILS.filter((t) => swallowsOtherUrl(base, t)))
      for (const emphasis of EMPHASES)
        for (const block of BLOCKS) {
          cases.push({
            label: "裸 URL / " + base + " / 紧随 " + tail.name + " / 强调 " + emphasis.name + " / " + block.name,
            doc: block.wrap(lineOf(base + tail.text, emphasis)),
            control: block.wrap(lineOf(MARK, emphasis)),
            expected: anchor(base) + tail.text,
          });
        }
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

test("裸 URL 紧贴强调闭合定界符：锚止于 CJK 之前，紧随字符留在强调内（强调 × 块）", () => {
  const cases: Case[] = [];
  const tight = [
    { name: "粗体", open: "**", close: "**", tag: "strong" },
    { name: "删除线", open: "~~", close: "~~", tag: "s" },
    { name: "斜体", open: "*", close: "*", tag: "em" },
  ];
  for (const base of BASES)
    for (const tail of CUT_TAILS.filter((t) => swallowsOtherUrl(base, t)))
      for (const mark of tight)
        for (const block of BLOCKS) {
          cases.push({
            label: "紧贴闭合 / " + base + " / 紧随 " + tail.name + " / " + mark.name + " / " + block.name,
            doc: block.wrap(mark.open + base + tail.text + mark.close),
            control: block.wrap(mark.open + MARK + mark.close),
            expected: anchor(base) + tail.text,
          });
        }
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

// ---------------------------------------------------------------------------
// I2'：紧贴 CJK 之前的 ASCII 尾随标点按 GFM 规则剔除（收窄后补做；lezer 只修剪节点末尾）
// ---------------------------------------------------------------------------

/** 紧贴 CJK 之前的 ASCII 后缀：keep = 留在锚里的部分，rest = 剔除后落到锚后正文里的部分。 */
const PUNCT_SUFFIXES: { s: string; keep: string; rest: string }[] = [
  { s: ".", keep: "", rest: "." },
  { s: ",", keep: "", rest: "," },
  { s: "!", keep: "", rest: "!" },
  { s: "?", keep: "", rest: "?" },
  { s: ":", keep: "", rest: ":" },
  { s: "*", keep: "", rest: "*" },
  { s: "_", keep: "", rest: "_" },
  { s: "~", keep: "", rest: "~" },
  { s: ".,!?", keep: "", rest: ".,!?" },
  { s: ")", keep: "", rest: ")" },
  { s: ").", keep: "", rest: ")." },
  { s: "&amp;", keep: "", rest: "&amp;" },
  { s: "&#38;", keep: "", rest: "&#38;" },
  { s: "&#x26;", keep: "", rest: "&#x26;" },
  { s: "(b)", keep: "(b)", rest: "" },
  { s: "(b).", keep: "(b)", rest: "." },
  { s: "(b)).", keep: "(b)", rest: ")." },
  { s: "-", keep: "-", rest: "" },
  { s: "=", keep: "=", rest: "" },
  { s: "/", keep: "/", rest: "" },
  { s: "#", keep: "#", rest: "" },
  { s: "%41", keep: "%41", rest: "" },
];

test("紧贴 CJK 之前的 ASCII 标点：GFM 会剔除的进锚后正文，配对括号与其它字符留在锚里（形态 × 后缀 × 紧随字符 × 块）", () => {
  const bases = [...PREFIXES, "www.example.invalid/abc", HOST_ONLY, EMAIL];
  const cases: Case[] = [];
  for (const base of bases)
    for (const suffix of PUNCT_SUFFIXES)
      for (const tail of CUT_TAILS.filter((t) => swallowsOtherUrl(base, t)))
        for (const block of BLOCKS) {
          // 没有路径段的形态（仅主机 / 邮箱）：节点止于域名，后缀整个不在节点里，全部是锚后的正文。例外：
          //   - 仅主机后的 / 是路径起点（节点含 /），与带路径形态同口径；
          //   - - 与 _ 是域名字符（\w / -），会改变域名本身甚至让 lezer 判定不是 URL，不属于「标点紧贴 CJK」这条分布，跳过。
          const noPath = base === HOST_ONLY || base === EMAIL;
          if (noPath && (suffix.s === "-" || suffix.s === "_")) continue;
          const slashIsPath = base === HOST_ONLY && suffix.s === "/";
          const keep = noPath && !slashIsPath ? "" : suffix.keep;
          const rest = noPath && !slashIsPath ? suffix.s : suffix.rest;
          cases.push({
            label: "尾随标点 / " + base + " / 后缀 " + JSON.stringify(suffix.s) + " / 紧随 " + tail.name + " / " + block.name,
            doc: block.wrap(lineOf(base + suffix.s + tail.text, EMPHASES[0])),
            control: block.wrap(lineOf(MARK, EMPHASES[0])),
            expected: anchor(base + keep) + rest + tail.text,
          });
        }
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

test("与 GFM 自身尾随标点规则对拍：同一后缀，后面是中文时收窄 + 补剔的目标 === 后面没有中文时 lezer 自己修剪出的 URL 节点", () => {
  const bases = [...PREFIXES, "www.example.invalid/abc"];
  const diffs: string[] = [];
  let lezerTrimmed = 0;
  let lezerKept = 0;
  for (const base of bases)
    for (const suffix of PUNCT_SUFFIXES) {
      const plain = firstUrlNodeText("前 " + base + suffix.s + " 后");
      const withCjk = "前 " + base + suffix.s + "中文 后";
      let narrowed: string | null = null;
      mdParser.parse(withCjk).iterate({
        enter(node) {
          if (narrowed === null && node.name === "URL") narrowed = urlNodeTarget(node.node as never, withCjk.slice(node.from, node.to));
        },
      });
      if (plain === null || narrowed === null) {
        diffs.push(base + " / " + JSON.stringify(suffix.s) + "：取不到 URL 节点");
        continue;
      }
      if (plain.length < (base + suffix.s).length) lezerTrimmed += 1;
      else lezerKept += 1;
      if (plain !== narrowed) diffs.push(base + " / " + JSON.stringify(suffix.s) + "：lezer 自己修剪得 " + JSON.stringify(plain) + "，收窄后得 " + JSON.stringify(narrowed));
    }
  assert.deepEqual(diffs, []);
  assert.ok(lezerTrimmed > 20 && lezerKept > 10, "对照组两侧都在场（lezer 剔除 " + lezerTrimmed + " / 保留 " + lezerKept + "），否则规则漂移时本条不会红");
});

// ---------------------------------------------------------------------------
// 方括号文本内（change fix-harness-bracket-link-dec12 的方括号文本：里面的裸 URL 同样走边界）
// ---------------------------------------------------------------------------

test("方括号文本里的裸 URL 同样止于 CJK 之前：方括号与紧随字符是正文（形态 × 紧随字符 × 方括号写法 × 块）", () => {
  const forms: { name: string; wrap: (x: string) => string; shown: (a: string, tail: string) => string }[] = [
    { name: "[甲 X 乙]", wrap: (x) => "[甲 " + x + " 乙]", shown: (a, tail) => "[甲 " + a + tail + " 乙]" },
    { name: "[X]", wrap: (x) => "[" + x + "]", shown: (a, tail) => "[" + a + tail + "]" },
    { name: "[X][r]", wrap: (x) => "[" + x + "][r]", shown: (a, tail) => "[" + a + tail + "][r]" },
    { name: "![甲 X 乙]", wrap: (x) => "![甲 " + x + " 乙]", shown: (a, tail) => "![甲 " + a + tail + " 乙]" },
  ];
  const cases: Case[] = [];
  for (const base of BASES)
    for (const tail of TAILS.filter((t) => swallowsOtherUrl(base, t)))
      for (const form of forms)
        for (const block of BLOCKS) {
          cases.push({
            label: "方括号文本 / " + base + " / 紧随 " + tail.name + " / " + form.name + " / " + block.name,
            doc: block.wrap(lineOf(form.wrap(base + tail.text), EMPHASES[0])),
            control: block.wrap(lineOf(MARK, EMPHASES[0])),
            expected: form.shown(anchor(base), tail.text),
          });
        }
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

// ---------------------------------------------------------------------------
// I3：收窄只作用于裸 URL
// ---------------------------------------------------------------------------

const SCHEME_BASES = BASES.filter((base) => base.startsWith("http"));
const TARGET = "https://example.invalid/target";

test("角括号自动链接不收窄：href 与文本是完整的 URL（含 CJK / 全角）", () => {
  const cases: Case[] = [];
  for (const base of SCHEME_BASES)
    for (const tail of CUT_TAILS)
      for (const block of BLOCKS) {
        cases.push({
          label: "角括号 / " + base + " / 紧随 " + tail.name + " / " + block.name,
          doc: block.wrap(lineOf("<" + base + tail.text + ">", EMPHASES[0])),
          control: block.wrap(lineOf(MARK, EMPHASES[0])),
          expected: anchor(base + tail.text),
        });
      }
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

test("标准链接：目标里的 CJK 不收窄；显示文本里的 URL 按文本整段落地、不成锚", () => {
  const cases: Case[] = [];
  for (const base of SCHEME_BASES)
    for (const tail of CUT_TAILS)
      for (const block of BLOCKS) {
        cases.push({
          label: "标准链接目标 / " + base + " / 紧随 " + tail.name + " / " + block.name,
          doc: block.wrap(lineOf("[见](" + base + tail.text + ")", EMPHASES[0])),
          control: block.wrap(lineOf(MARK, EMPHASES[0])),
          expected: anchor(base + tail.text, "见"),
        });
        cases.push({
          label: "标准链接显示文本 / " + base + " / 紧随 " + tail.name + " / " + block.name,
          doc: block.wrap(lineOf("[甲 " + base + tail.text + " 乙](" + TARGET + ")", EMPHASES[0])),
          control: block.wrap(lineOf(MARK, EMPHASES[0])),
          expected: anchor(TARGET, "甲 " + base + tail.text + " 乙"),
        });
      }
  const violations = violationsOf(cases);
  assert.equal(violations.length, 0, report(violations, cases.length));
});

test("标准图片与代码里的 URL 不变：按转义原文 / 代码原文展示，不产锚", () => {
  for (const base of SCHEME_BASES)
    for (const tail of CUT_TAILS) {
      const url = base + tail.text;
      const image = "![alt](" + url + ")";
      const host = render("前 " + image + " 后");
      assert.equal(host.all("a").length, 0, image + "：不产锚");
      assert.equal(ser(host), "<div><p>前 " + image + " 后</p></div>", image + "：按原文展示");
      const inline = render("前 " + "`" + url + "`" + " 后");
      assert.equal(inline.all("a").length, 0, "行内代码里的 URL 不产锚");
      assert.ok(inline.textContent.includes(url), "行内代码保持原文 " + url);
      const fenced = render("```\n" + url + "\n```");
      assert.equal(fenced.all("a").length, 0, "围栏代码里的 URL 不产锚");
      assert.ok(fenced.textContent.includes(url), "围栏代码保持原文 " + url);
    }
});

// ---------------------------------------------------------------------------
// I4：收窄之后的尾部按正文渲染（路径候选照常）
// ---------------------------------------------------------------------------

test("尾部按正文渲染：路径候选在尾部与正文里同口径（形态 × 紧随字符）", () => {
  const ctx: PathLinkRenderContext = {
    isFile: (path) => path === "src/a.md",
    isDir: () => false,
    openFile: () => {},
    revealDir: () => {},
  };
  const violations: string[] = [];
  let linked = 0;
  for (const base of BASES)
    // 不含「另一个 URL」一类：对照文本里的 https://… 作为正文本身会成锚，与「URL 节点内的尾部是纯文本」不是同一个对照。
    for (const tail of CUT_TAILS.filter((t) => !t.text.includes(OTHER))) {
      // 对照：同一段尾部文字不挂在 URL 后面，作为正文时的渲染（路径是否可点由既有路径候选规则决定，这里不重判）。
      const body = ser(render("见 " + tail.text + "src/a.md 后", ctx));
      if (body.includes("<path>")) linked += 1;
      const want = body.replace("<div><p>见 ", "<div><p>见 " + anchor(base));
      const got = ser(render("见 " + base + tail.text + "src/a.md 后", ctx));
      if (got !== want) violations.push(base + " / " + tail.name + "\n    期望 " + want + "\n    实得 " + got);
    }
  assert.equal(violations.length, 0, report(violations, BASES.length * (CUT_TAILS.length - 1)));
  assert.ok(linked > 0, "对照组在场：至少有一类紧随字符让尾部里的 src/a.md 成为路径链接（否则本条空转）");
});

// ---------------------------------------------------------------------------
// I5：与编辑器同判据
// ---------------------------------------------------------------------------

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

/** 编辑器侧：文档里第一个裸 URL 节点的 literalLinkOfNode 目标；非外链（www / 邮箱）或不入选返回 null。 */
function editorTarget(source: string): string | null {
  const state = completeTree(EditorState.create({ doc: source, extensions: MD }));
  let found: string | null | undefined;
  syntaxTree(state).iterate({
    enter(node) {
      if (found !== undefined || node.name !== "URL") return;
      found = literalLinkOfNode(node.node, state.doc)?.target ?? null;
    },
  });
  assert.notEqual(found, undefined, "编辑器语法树里应有 URL 节点：" + source);
  return found ?? null;
}

test("与编辑器同判据：同一输入上面板锚的 href 恒等于编辑器 literalLinkOfNode 的目标（含 ASCII 标点紧贴 CJK 的边缘形态）", () => {
  // ASCII 标点紧贴 CJK（含会被尾随标点规则剔除的与不会被剔除的）：两侧共用 urlNodeTarget，口径必须逐字相同。
  const punctMids = ["", ".", ",", ")", ";", "!", "-", "/", "?", "(b)", "(b).", "&amp;", "_"];
  const diffs: string[] = [];
  let compared = 0;
  for (const prefix of PREFIXES)
    for (const mid of [...MIDS, ...punctMids])
      for (const tail of TAILS) {
        const source = "前 " + prefix + mid + tail.text + " 后";
        const editor = editorTarget(source);
        const anchors = render(source).all("a");
        if (editor === null) {
          diffs.push(source + "：编辑器没有入选（测试自身问题，scheme 形态应入选）");
          continue;
        }
        compared += 1;
        if (anchors.length < 1 || anchors[0].href !== editor || anchors[0].textContent !== editor) {
          diffs.push(JSON.stringify(source) + "：编辑器目标 " + editor + " / 面板锚 " + (anchors[0] ? anchors[0].href + " | " + anchors[0].textContent : "无"));
        }
      }
  assert.deepEqual(diffs, []);
  assert.ok(compared > 300, "对照样本量（实际 " + compared + "）");
});

test("单一真源：面板源码从 src/preview/links 引入 urlNodeTarget，不自带 CJK / 全角判据", () => {
  const source = readFileSync(new URL("../../src/harness-panel.ts", import.meta.url), "utf8");
  assert.match(source, /import \{[^}]*\burlNodeTarget\b[^}]*\} from "\.\/preview\/links"/, "面板须引入 urlNodeTarget");
  assert.match(source, /urlNodeTarget\(node, raw\)/, "appendLiteralUrl 须经 urlNodeTarget 取目标");
  assert.doesNotMatch(source, /CJK_BOUNDARY|Script=Han\|Script=Hiragana|\\u3000-\\u303F|\\uFF00-\\uFFEF/, "面板 MUST NOT 另写一份 CJK 边界判据");
});