// 行号 gutter 复制菜单的作用行标记（change mark-gutter-menu-line-jan01）：状态层。
// DOM 层（行号格真的换底色、关闭路径逐条恢复、三主题可辨）归
// tests/visual/scenes/gutter-menu-mark-jan01.spec.ts。
import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState } from "@codemirror/state";
import { gutterLineClass } from "@codemirror/view";
import { gutterMenuTargetField, gutterMenuTargetLine, setGutterMenuTarget } from "../../src/gutter-menu-mark.ts";
import { GUTTER_MENU_TARGET_CLASS } from "../../src/gutter-copy.ts";

const DOC = "第一行\n第二行\n第三行\n第四行\n";
const fresh = (): EditorState => EditorState.create({ doc: DOC, extensions: [gutterMenuTargetField] });

test("初始没有标记；设置后标在所给位置所在行（落到行首），清除后恢复无标记", () => {
  let state = fresh();
  assert.equal(gutterMenuTargetLine(state), null);
  const midLine3 = state.doc.line(3).from + 1;
  state = state.update({ effects: setGutterMenuTarget.of(midLine3) }).state;
  assert.equal(gutterMenuTargetLine(state), 3);
  state = state.update({ effects: setGutterMenuTarget.of(null) }).state;
  assert.equal(gutterMenuTargetLine(state), null);
});

test("至多一行：新标记替换旧标记", () => {
  let state = fresh();
  state = state.update({ effects: setGutterMenuTarget.of(state.doc.line(1).from) }).state;
  state = state.update({ effects: setGutterMenuTarget.of(state.doc.line(4).from) }).state;
  assert.equal(gutterMenuTargetLine(state), 4);
  const set = state.field(gutterMenuTargetField);
  let count = 0;
  for (const cursor = set.iter(); cursor.value !== null; cursor.next()) count += 1;
  assert.equal(count, 1);
});

test("标记事务零副作用：文档与选区不变，不产生可撤销的改动", () => {
  const state = fresh();
  const tr = state.update({ effects: setGutterMenuTarget.of(state.doc.line(2).from) });
  assert.equal(tr.docChanged, false);
  assert.equal(tr.selection, undefined);
  assert.equal(tr.state.doc.toString(), DOC);
  assert.ok(tr.state.selection.eq(state.selection));
});

test("菜单开着时文档在上方插入新行：标记随改动映射，仍指向原来那一行的内容", () => {
  let state = fresh();
  state = state.update({ effects: setGutterMenuTarget.of(state.doc.line(3).from) }).state;
  state = state.update({ changes: { from: 0, insert: "新插入\n" } }).state;
  assert.equal(gutterMenuTargetLine(state), 4);
  assert.equal(state.doc.line(4).text, "第三行");
});

test("越界位置钳到文档末尾所在行，不抛错", () => {
  let state = fresh();
  state = state.update({ effects: setGutterMenuTarget.of(10_000) }).state;
  assert.equal(gutterMenuTargetLine(state), state.doc.lines);
});

test("经 gutterLineClass 提供：行标记的 class 正是 GUTTER_MENU_TARGET_CLASS", () => {
  let state = fresh();
  state = state.update({ effects: setGutterMenuTarget.of(state.doc.line(2).from) }).state;
  const classes: string[] = [];
  for (const set of state.facet(gutterLineClass)) {
    for (const cursor = set.iter(); cursor.value !== null; cursor.next()) {
      classes.push(`${state.doc.lineAt(cursor.from).number}:${cursor.value.elementClass}`);
    }
  }
  assert.deepEqual(classes, [`2:${GUTTER_MENU_TARGET_CLASS}`]);
});
