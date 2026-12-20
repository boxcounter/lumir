// md 高亮规则表与 link-syntax-style.ts 级联复刻的对账（change fix-url-link-style-dec20，评审 r2 P3）。
// link-syntax-style.ts 的链接样式是外层 mark，要复刻旧「link 规则与子孙高亮类同一个 span、样式表先后定胜负」的结果：
// 规则表里排在旧链接规则之前、带颜色的 tag 在链接里输给链接色；之后、与链接样式冲突的 tag 每个都要有专门分支。
// 规则表加 / 挪 / 改规则时这里先红，提示同步 link-syntax-style.ts。
import { test } from "node:test";
import assert from "node:assert/strict";
import { tags } from "@lezer/highlight";
import { COLORED_BEFORE_LINK, CONFLICTING_AFTER_LINK, LINK_RULE_INDEX, MD_HIGHLIGHT_RULES, mdHighlightStyle } from "../../src/preview/md-highlight.ts";

test("旧链接规则之前、带颜色的 tag 恰为 comment / keyword / operator / punctuation / string / regexp / number（链接里取链接色）", () => {
  assert.deepEqual(COLORED_BEFORE_LINK, [tags.comment, tags.keyword, tags.operator, tags.punctuation, tags.string, tags.regexp, tags.number]);
});
test("旧链接规则之后、与链接样式冲突的 tag 恰为 heading（-inherit 分支）与 strikethrough（-plain 分支）", () => {
  assert.deepEqual(CONFLICTING_AFTER_LINK, [tags.heading, tags.strikethrough]);
});
test("LINK_RULE_INDEX 落在 string 组之后、heading 之前", () => {
  assert.ok((MD_HIGHLIGHT_RULES[LINK_RULE_INDEX - 1].tag as unknown[]).includes(tags.string));
  assert.equal(MD_HIGHLIGHT_RULES[LINK_RULE_INDEX].tag, tags.heading);
});
test("高亮层不给 link / url 任何样式（链接样式只由 linkSyntaxStyle 按链接层判据给出）", () => {
  assert.equal(mdHighlightStyle.style([tags.link]), null);
  assert.equal(mdHighlightStyle.style([tags.url]), null);
  for (const rule of MD_HIGHLIGHT_RULES) {
    const list = Array.isArray(rule.tag) ? rule.tag : [rule.tag];
    assert.ok(!list.includes(tags.link));
    assert.ok(!list.includes(tags.url));
  }
});
test("COLORED_BEFORE_LINK 的每个 tag 在 HighlightStyle 里确有类名（link-syntax-style 据此写覆盖规则）", () => {
  for (const tag of COLORED_BEFORE_LINK) assert.notEqual(mdHighlightStyle.style([tag]), null);
});
