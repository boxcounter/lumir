import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PATH_MENTION_LIMIT,
  buildPathMentionItems,
  createPathMentionIndexCache,
  hoverPathMention,
  movePathMention,
  pathMentionInsertText,
  pathMentionNavigationDelta,
  pathMentionSelectionSpec,
  pathMentionTokenAt,
  samePathMentionState,
  syncPathMentionState,
} from "../../src/path-mention.ts";

// change add-harness-at-path-jan01：composer 的 @ 路径提及（纯函数层）。fixture 全部合成。

const sources = {
  files: ["notes/plan.md", "notes/Plan-B.md", "readme.md", "img/cover.png", "my notes/plan a.md"],
  dirs: ["notes", "img", "my notes"],
};

test("token：行首、空白后、中文紧贴成立；邮箱与单词内不成立；空白截断", () => {
  assert.deepEqual(pathMentionTokenAt("@no", 3), { from: 0, to: 3, query: "no" });
  assert.deepEqual(pathMentionTokenAt("看 @notes/p", 10), { from: 2, to: 10, query: "notes/p" });
  assert.deepEqual(pathMentionTokenAt("别读@notes", 8), { from: 2, to: 8, query: "notes" });
  assert.deepEqual(pathMentionTokenAt("(@a", 3), { from: 1, to: 3, query: "a" });
  assert.deepEqual(pathMentionTokenAt("x\n@", 3), { from: 2, to: 3, query: "" });
  assert.equal(pathMentionTokenAt("me@mail.com", 11), null);
  assert.equal(pathMentionTokenAt("a_@b", 4), null);
  assert.equal(pathMentionTokenAt("@no te", 6), null, "空白之后不再是查询");
  assert.equal(pathMentionTokenAt("plain text", 5), null);
  assert.equal(pathMentionTokenAt("@x", 9), null, "越界 caret");
});

test("token 放行集（评审 r1 P2-1）：URL 路径、冒号后、连写 @@ 不触发；括号、引号、全角标点后触发", () => {
  for (const text of ["https://medium.com/@alice", "x.com/@a", "foo/@a", "@@a", "a:@b", "v1@x", "a-@b"]) {
    assert.equal(pathMentionTokenAt(text, text.length), null, text);
  }
  for (const [text, from] of [["(@a", 1], ["[@a", 1], ["\"@a", 1], ["'@a", 1], ["“@a", 1], ["「@a", 1], ["，@a", 1], ["x\t@a", 2]] as const) {
    assert.equal(pathMentionTokenAt(text, text.length)?.from, from, text);
  }
});

test("没有 @ 查询时不取候选来源；有查询时才取（评审 r1 P2-2）", () => {
  let calls = 0;
  const lookup = (query: string) => {
    calls += 1;
    return buildPathMentionItems(sources, query);
  };
  for (const text of ["hello world", "me@mail.com", "看 notes/plan.md"]) {
    assert.equal(syncPathMentionState(null, text, text.length, lookup), null, text);
  }
  assert.equal(calls, 0, "无 @ 查询的按键不调 lookup");
  const state = syncPathMentionState(null, "x @pla", 6, lookup, 10)!;
  assert.equal(calls, 1);
  assert.deepEqual(state.token, { from: 12, to: 16, query: "pla" }, "offset 把行内位置换回文档位置");
});

test("索引缓存：同一 key 不重建；key 变了才 load；加字查询在上一轮子集里筛，结果与全量一致", () => {
  const cache = createPathMentionIndexCache();
  let loads = 0;
  const handle = (key: string, src = sources) => ({ key, load: () => { loads += 1; return src; } });
  const full = (q: string) => buildPathMentionItems(sources, q).map((i) => i.label);
  for (const q of ["", "n", "no", "not", "notes/", "notes/p", "zzz", "zzzz"]) {
    assert.deepEqual(cache.query(handle("v1"), q).map((i) => i.label), full(q), q);
  }
  assert.equal(loads, 1, "同一 key 只建一次索引");
  const grown = { files: [...sources.files, "notes/plan-c.md"], dirs: sources.dirs };
  assert.deepEqual(cache.query(handle("v2", grown), "notes/p").map((i) => i.label), buildPathMentionItems(grown, "notes/p").map((i) => i.label));
  assert.equal(loads, 2, "key 变了才重建");
  assert.equal(cache.builtKey, "v2");
  assert.equal(cache.warm(handle("v2")), false, "key 未变时预热是空动作");
  assert.equal(cache.warm(handle("v3")), true);
  cache.query(handle("v3"), "n");
  assert.equal(loads, 3, "预热之后同 key 的查询不再建索引");
});

test("候选：文件与目录合并、大小写折叠子串、按显示文本排序，目录带尾斜杠", () => {
  const items = buildPathMentionItems(sources, "plan");
  assert.deepEqual(items.map((item) => item.label), ["my notes/plan a.md", "notes/Plan-B.md", "notes/plan.md"]);
  const dirs = buildPathMentionItems(sources, "notes/");
  assert.deepEqual(dirs.map((item) => `${item.kind}:${item.label}`), [
    "dir:my notes/",
    "file:my notes/plan a.md",
    "dir:notes/",
    "file:notes/Plan-B.md",
    "file:notes/plan.md",
  ]);
  assert.equal(buildPathMentionItems(sources, "").length, 8, "空查询即全量（含图片文件）");
  assert.deepEqual(buildPathMentionItems(sources, "zzz"), []);
  const many = { files: Array.from({ length: 150 }, (_, i) => `f${String(i).padStart(3, "0")}.md`), dirs: [] };
  assert.equal(buildPathMentionItems(many, "").length, PATH_MENTION_LIMIT);
});

test("插入形态：文件纯路径、目录单尾斜杠、含空白包反引号（lead 2027-01-01 裁决）", () => {
  assert.equal(pathMentionInsertText({ path: "notes/plan.md", kind: "file" }), "notes/plan.md");
  assert.equal(pathMentionInsertText({ path: "notes", kind: "dir" }), "notes/");
  assert.equal(pathMentionInsertText({ path: "my notes/plan a.md", kind: "file" }), "`my notes/plan a.md`");
  assert.equal(pathMentionInsertText({ path: "my notes", kind: "dir" }), "`my notes/`");
  assert.equal(pathMentionInsertText({ path: "tab\tname.md", kind: "file" }), "`tab\tname.md`");
  assert.equal(pathMentionInsertText({ path: "a `b`.md", kind: "file" }), "`` a `b`.md ``", "路径含反引号时用双反引号定界");
  assert.equal(pathMentionInsertText({ path: "中文/笔记.md", kind: "file" }), "中文/笔记.md", "非 ASCII 不算空白");
});

test("接受：替换 @查询 并补一个空格，后面已有空格不重复，光标落在空格之后", () => {
  const text = "请别读 @pla";
  const state = syncPathMentionState(null, text, text.length, sources)!;
  assert.equal(state.items[state.highlighted]!.label, "my notes/plan a.md");
  const spec = pathMentionSelectionSpec(text, state)!;
  const insert = "`my notes/plan a.md` ";
  assert.deepEqual(spec.changes, { from: 4, to: text.length, insert });
  assert.equal(spec.selection.anchor, 4 + insert.length);

  const mid = "@readm 之后";
  const s2 = syncPathMentionState(null, mid, 6, sources)!;
  const spec2 = pathMentionSelectionSpec(mid, s2)!;
  assert.deepEqual(spec2.changes, { from: 0, to: 7, insert: "readme.md " }, "吞掉后面已有的那个空格");
  const applied = mid.slice(0, spec2.changes.from) + spec2.changes.insert + mid.slice(spec2.changes.to);
  assert.equal(applied, "readme.md 之后");
});

test("游标：到端钳制、同 token 的重复同步按显示文本保留、query 变化回首项", () => {
  const text = "@notes";
  let state = syncPathMentionState(null, text, text.length, sources)!;
  assert.equal(state.highlighted, 0);
  state = movePathMention(state, -1);
  assert.equal(state.highlighted, 0, "首项再上移停住");
  state = movePathMention(movePathMention(state, 1), 1);
  const label = state.items[state.highlighted]!.label;
  const again = syncPathMentionState(state, text, text.length, sources)!;
  assert.equal(again.items[again.highlighted]!.label, label);
  assert.equal(samePathMentionState(state, again), true);
  const narrowed = syncPathMentionState(state, "@notes/p", 8, sources)!;
  assert.equal(narrowed.highlighted, 0);
  assert.equal(samePathMentionState(state, narrowed), false);
  for (let i = 0; i < 20; i += 1) state = movePathMention(state, 1);
  assert.equal(state.highlighted, state.items.length - 1, "末项再下移停住");
  assert.equal(hoverPathMention(state, 0).highlighted, 0);
  assert.equal(hoverPathMention(state, 99), state, "越界悬停不改");
  assert.equal(syncPathMentionState(null, "@zzz", 4, sources), null, "零命中不显示候选");
});

test("导航键：↑↓ 与 ⌃N/⌃P 同义，组合期与 Shift 不移动", () => {
  const base = { code: "", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, keyCode: 0 };
  assert.equal(pathMentionNavigationDelta({ ...base, key: "ArrowDown" }), 1);
  assert.equal(pathMentionNavigationDelta({ ...base, key: "ArrowUp" }), -1);
  assert.equal(pathMentionNavigationDelta({ ...base, key: "n", code: "KeyN", ctrlKey: true }), 1);
  assert.equal(pathMentionNavigationDelta({ ...base, key: "p", code: "KeyP", ctrlKey: true }), -1);
  assert.equal(pathMentionNavigationDelta({ ...base, key: "ArrowDown", isComposing: true, keyCode: 229 }), null);
  assert.equal(pathMentionNavigationDelta({ ...base, key: "ArrowDown", keyCode: 229 }), null);
  assert.equal(pathMentionNavigationDelta({ ...base, key: "ArrowDown", shiftKey: true }), null);
});
