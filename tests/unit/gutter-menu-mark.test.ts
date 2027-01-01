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

test("文档一变化标记就清除（上方插行 / 删掉标记行 / 整篇替换）：不跟内容挪，也不留在锁定行号上", () => {
  // 评审 r1 P3-1 的编排方裁定：文档变了，复制的锁定行号与标记的行对不上，菜单关闭、标记清除。
  for (const change of [
    { from: 0, insert: "新插入\n" },
    { from: fresh().doc.line(2).from, to: fresh().doc.line(4).from },
    { from: 0, to: fresh().doc.length, insert: "整篇替换\n" },
    { from: fresh().doc.length, insert: "末尾追加\n" },
  ]) {
    let state = fresh();
    state = state.update({ effects: setGutterMenuTarget.of(state.doc.line(3).from) }).state;
    assert.equal(gutterMenuTargetLine(state), 3);
    state = state.update({ changes: change }).state;
    assert.equal(gutterMenuTargetLine(state), null, JSON.stringify(change));
  }
});

test("同一事务里先改文档、再设新标记：新标记保留（字段按事务后文档落行）", () => {
  let state = fresh();
  state = state.update({ effects: setGutterMenuTarget.of(state.doc.line(1).from) }).state;
  state = state.update({ changes: { from: 0, insert: "X\n" }, effects: setGutterMenuTarget.of(0) }).state;
  assert.equal(gutterMenuTargetLine(state), 1);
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
