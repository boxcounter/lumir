// 标准链接的语法样式（链接色 + 下划线）只落在链接层认定的区间上（change fix-bracket-link-highlight-dec20）。
//
// 缺陷：@lezer/markdown 的 styleTags 把 `Link/... Image/...` 整个子树标成 `tags.link`，编辑器的 HighlightStyle 给
// `tags.link` 上链接色与下划线——于是**每个** `Link` 节点都长得像链接，包括方括号文本 `[S]`、引用点 `[S][ref]` / `[ref]`、
// `[S] (x)` 这类不是链接的形态（违反 editor-live-preview「方括号文本不构成链接」）。
//
// 不变量：带 `tags.link` 链接样式的区间 == 链接层（links.ts 的 carriesLinkSyntaxStyle）认定的节点区间。高亮层因此不再
// 给 `tags.link` 任何样式（editor.ts 的 HighlightStyle 只留 `tags.url`），这里按链接层的判据逐节点补回同一组样式；
// 本模块不自己判断「是不是链接」（REVIEW.md「同一语义两处真源」条）。
//
// 旧外观的复刻（评审 r1 P2）：旧规则把 link 类与子孙节点自己的高亮类放在**同一个** span 上，同一样式表里的先后决定谁赢；
// 这里的 mark 是**外层**元素，颜色会被内层 span 的颜色盖掉、下划线会传播给内层。因此按旧级联逐条补齐：
// 1. HighlightStyle 里排在 link 规则**之前**且自带颜色的类（comment、keyword / operator / punctuation、string / regexp / number）
//    在链接里仍取链接色——旧级联里 link 规则在后、赢；
// 2. 删除线（排在 link 规则**之后**）在链接里只划删除线、不加下划线——旧级联里 strikethrough 规则在后、赢；删除线包住整条
//    链接（`~~[t](u)~~`）与链接里含删除线两种形态同理，这些区间只给链接色（`-plain` 类）；
// 3. 标题（`ATXHeading` / `SetextHeading` / 表头 `TableHeader`，tag 是 heading，规则排在 link 之后、`color: inherit`）里的链接不取链接色、
//    继承外层颜色——旧级联里 heading 规则在后、赢；下划线照旧（heading 规则不设 text-decoration）。这些链接落 `-inherit` 类；
// 4. 挂载了嵌套语法树的节点（行内 HTML `<b>`，由 HTML 解析器高亮）从来不继承 link 类：这些区间不落 mark。
// 第 2–4 条的节点名与 lezer / lang-markdown 的 styleTags、挂载点对应；改 HighlightStyle 的规则次序时这里要跟着改。
// 验证范围：tests/visual/scenes/bracket-link-style-dec20.spec.ts 的「标准链接标签内嵌高亮」对照组（与 master 构建逐字符对拍过的
// 计算样式：注释、行内代码、强调、删除线、实体 / 转义、行内 HTML、标题、链接标题、blocked 形态，渲染态与显露态，三主题）
// 与既有像素基线；不声称覆盖此外的组合。显露态同样带样式，与旧高亮一致——高亮从来不区分渲染 / 显露态。

import { syntaxTree } from "@codemirror/language";
import type { HighlightStyle } from "@codemirror/language";
import { Prec, RangeSetBuilder } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { tags } from "@lezer/highlight";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { carriesLinkSyntaxStyle } from "./links";

type SyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

// 类名不带 `cm-lp-` 前缀：这是高亮层的级联复刻，不是 live preview 的语义装饰（逐字符场景按 `cm-lp-*` 读装饰语义，
// 删除线 / 标题下的修饰类若带该前缀会被当成新装饰，emphasis-nested-inline-dec12 判红即此）。
export const LINK_SYNTAX_CLASS = "cm-link-syntax";
/** 只给链接色、不加下划线：删除线区间（见头注释第 2 条）。 */
export const LINK_SYNTAX_PLAIN_CLASS = "cm-link-syntax-plain";
/** 颜色继承外层：标题里的链接（见头注释第 3 条）。 */
export const LINK_SYNTAX_INHERIT_CLASS = "cm-link-syntax-inherit";
const marks = new Map<string, Decoration>();
function markOf(plain: boolean, inherit: boolean): Decoration {
  const cls = [LINK_SYNTAX_CLASS, plain ? LINK_SYNTAX_PLAIN_CLASS : "", inherit ? LINK_SYNTAX_INHERIT_CLASS : ""].filter((c) => c !== "").join(" ");
  let m = marks.get(cls);
  if (m === undefined) marks.set(cls, (m = Decoration.mark({ class: cls })));
  return m;
}
const HEADING = /^(ATXHeading\d|SetextHeading\d|TableHeader)$/;
function inHeading(node: SyntaxNode): boolean {
  for (let n = node.parent; n; n = n.parent) if (HEADING.test(n.name)) return true;
  return false;
}

/** @codemirror/lang-markdown 给这些节点挂载 HTML 解析器（头注释第 3 条；行内 HTML 注释 `Comment` 不挂载，照常继承）。 */
const HTML_MOUNTS = new Set(["HTMLTag", "HTMLBlock"]);

type Piece = { from: number; to: number; plain: boolean };

function underStrike(node: SyntaxNode): boolean {
  for (let n = node.parent; n; n = n.parent) if (n.name === "Strikethrough") return true;
  return false;
}

/** 一条带样式节点的 mark 分段：去掉挂载了嵌套语法树的子孙区间，删除线区间标成 plain。 */
function piecesOf(node: SyntaxNode): Piece[] {
  const allPlain = underStrike(node);
  const cuts: Piece[] = []; // 按 from 升序、互不重叠
  const cursor = node.cursor();
  const walk = (): void => {
    if (!cursor.firstChild()) return;
    do {
      const mounted = HTML_MOUNTS.has(cursor.name);
      if (mounted) cuts.push({ from: cursor.from, to: cursor.to, plain: false });
      else if (!allPlain && cursor.name === "Strikethrough") cuts.push({ from: cursor.from, to: cursor.to, plain: true });
      else walk();
    } while (cursor.nextSibling());
    cursor.parent();
  };
  walk();
  const out: Piece[] = [];
  let pos = node.from;
  for (const c of cuts) {
    if (c.from > pos) out.push({ from: pos, to: c.from, plain: allPlain });
    if (c.plain && c.to > c.from) out.push(c);
    pos = Math.max(pos, c.to);
  }
  if (node.to > pos) out.push({ from: pos, to: node.to, plain: allPlain });
  return out;
}

function build(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { doc } = view.state;
  const tree = syntaxTree(view.state);
  let last = -1;
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(ref) {
        if (ref.name !== "Link" && ref.name !== "Image") return;
        if (!carriesLinkSyntaxStyle(ref.node, doc)) return; // 方括号文本：不带样式，继续看里面有没有标准链接
        // 可见区间相邻时同一节点会被访问两次；子孙已被整段覆盖，不再下钻。
        if (ref.from >= last) {
          const inherit = inHeading(ref.node);
          for (const p of piecesOf(ref.node)) builder.add(p.from, p.to, markOf(p.plain, inherit));
          last = ref.to;
        }
        return false;
      },
    });
  }
  return builder.finish();
}

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.state) !== syntaxTree(u.startState)) {
        this.decorations = build(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

/** HighlightStyle 里排在 link 规则之前、自带颜色的 tag（头注释第 1 条）；与 editor.ts 的 md HighlightStyle 的规则次序对应。 */
const COLORED_BEFORE_LINK = [tags.comment, tags.keyword, tags.operator, tags.punctuation, tags.string, tags.regexp, tags.number];

/** 样式值与原 HighlightStyle 的 `[tags.link, tags.url]` 规则逐项相同；`style` 是 md 模式的 HighlightStyle，用来取第 1 条的类名。 */
function theme(style: HighlightStyle): Extension {
  const spec: Record<string, Record<string, string>> = {
    [`.${LINK_SYNTAX_CLASS}`]: { color: "var(--accent)", textDecoration: "underline" },
    [`.${LINK_SYNTAX_PLAIN_CLASS}`]: { textDecoration: "none" },
    [`.${LINK_SYNTAX_INHERIT_CLASS}`]: { color: "inherit" },
  };
  const inner = new Set<string>();
  for (const tag of COLORED_BEFORE_LINK) for (const cls of (style.style([tag]) ?? "").split(" ")) if (cls !== "") inner.add(cls);
  for (const cls of inner) spec[`.${LINK_SYNTAX_CLASS}:not(.${LINK_SYNTAX_INHERIT_CLASS}) .${cls}`] = { color: "var(--accent)" };
  return EditorView.baseTheme(spec);
}

/** 装在 md 模式的 syntaxHighlighting 之后。 */
export function linkSyntaxStyle(style: HighlightStyle): Extension {
  return [Prec.high(plugin), theme(style)];
}
