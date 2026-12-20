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
// 与旧高亮逐像素一致的三点：样式值与原 `{ tag: [tags.link, tags.url] }` 规则相同；覆盖整个节点（旧规则带 `/...`，
// 子孙全继承）；与语法高亮同为 Prec.high、紧随其后装配，与 live preview 装饰的嵌套次序不变。显露态（光标进入链接）同样带样式，
// 与旧高亮一致——高亮从来不区分渲染 / 显露态。

import { syntaxTree } from "@codemirror/language";
import { Prec, RangeSetBuilder } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { carriesLinkSyntaxStyle } from "./links";

export const LINK_SYNTAX_CLASS = "cm-lp-link-syntax";
const MARK = Decoration.mark({ class: LINK_SYNTAX_CLASS });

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
        if (ref.from >= last && ref.from < ref.to) {
          builder.add(ref.from, ref.to, MARK);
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

/** 样式值与原 HighlightStyle 的 `[tags.link, tags.url]` 规则逐项相同。 */
const theme = EditorView.baseTheme({
  [`.${LINK_SYNTAX_CLASS}`]: { color: "var(--accent)", textDecoration: "underline" },
});

/** 装在 md 模式的 syntaxHighlighting 之后。 */
export function linkSyntaxStyle(): Extension {
  return [Prec.high(plugin), theme];
}
