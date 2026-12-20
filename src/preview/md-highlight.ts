// md 模式的语法高亮规则（从 editor.ts 提出，change fix-url-link-style-dec20）。
//
// 规则次序有意义：link-syntax-style.ts 的链接样式是外层 mark，要复刻「旧 `[tags.link, tags.url]` 规则与子孙节点的高亮类在同一个 span 上、
// 样式表先后决定谁赢」的级联（见那里的头注释）。`LINK_RULE_INDEX` 标出旧规则所在的位置；它之前、自带颜色的 tag 由
// `COLORED_BEFORE_LINK` 从这张表**推导**（不手抄），之后的规则由 tests/unit/md-highlight-order.test.ts 对账。
//
// `tags.link` / `tags.url` 都不在这里上样式：lezer 把所有 `Link` 子树标成 `tags.link`（方括号文本因此像链接，
// change fix-bracket-link-highlight-dec20），把所有 `URL` / `Autolink` 节点标成 `tags.url`（无 scheme 的 `www.`、白名单外 scheme、
// 显露态的字面 URL 因此也像链接，change fix-url-link-style-dec20）。链接样式只由 linkSyntaxStyle 按链接层的判据给出。

import { HighlightStyle } from "@codemirror/language";
import type { TagStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import type { Tag } from "@lezer/highlight";

export const MD_HIGHLIGHT_RULES: readonly TagStyle[] = [
  { tag: tags.comment, color: "var(--text-3)" },
  { tag: [tags.keyword, tags.operator, tags.punctuation], color: "var(--text)" },
  { tag: [tags.string, tags.regexp, tags.number], color: "var(--accent)" },
  // ← 旧 `{ tag: [tags.link, tags.url], color: "var(--accent)", textDecoration: "underline" }` 在这里（LINK_RULE_INDEX）
  { tag: tags.heading, color: "inherit", fontWeight: "inherit" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
];

/** 旧链接规则在 MD_HIGHLIGHT_RULES 里的位置：它之前的规则输给链接样式，之后的规则赢过链接样式。 */
export const LINK_RULE_INDEX = 3;

export const mdHighlightStyle = HighlightStyle.define([...MD_HIGHLIGHT_RULES]);

const tagsOf = (rule: TagStyle): readonly Tag[] => (Array.isArray(rule.tag) ? rule.tag : [rule.tag as Tag]);

/** 排在旧链接规则之前、自带颜色的 tag：链接里它们仍取链接色（link-syntax-style.ts 头注释第 1 条）。 */
export const COLORED_BEFORE_LINK: readonly Tag[] = MD_HIGHLIGHT_RULES.slice(0, LINK_RULE_INDEX)
  .filter((rule) => rule.color !== undefined)
  .flatMap(tagsOf);

/** 排在旧链接规则之后、会与链接样式（color / text-decoration）冲突的 tag：每个都必须在 link-syntax-style.ts 有对应的复刻分支。 */
export const CONFLICTING_AFTER_LINK: readonly Tag[] = MD_HIGHLIGHT_RULES.slice(LINK_RULE_INDEX)
  .filter((rule) => rule.color !== undefined || rule.textDecoration !== undefined)
  .flatMap(tagsOf);
