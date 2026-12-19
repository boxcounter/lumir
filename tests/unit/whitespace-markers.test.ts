// change blank-line-whitespace-markers-dec19：判据 whitespaceMarkerLine 的唯一真源单测。
// 纯函数只读 EditorState.selection 与光标逻辑行文本；浏览器层的装饰 DOM / 几何 / 键盘 /
// IME 断言在 tests/visual/scenes/blank-line-whitespace-markers-dec19.spec.ts。
//
// 多选区（ranges.length !== 1）在应用里不可达（allowMultipleSelections 关闭），这里用
// EditorState.allowMultipleSelections.of(true) 造出真实的 state 形态钉住那一条分支。
import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { whitespaceMarkerLine } from "../../src/preview/whitespace-markers.ts";

function stateOf(doc: string, selection = EditorSelection.cursor(0), extra: unknown[] = []): EditorState {
  return EditorState.create({ doc, selection, extensions: extra as never[] });
}

test("whitespaceMarkerLine：单个空光标在非空且整行只含 U+0020 / U+0009 的逻辑行上才返回该行", () => {
  const doc = ["alpha", "   ", "\t ", "", "\u3000", "\u00a0", "x", "  tail", "  "].join("\n");
  const s = stateOf(doc);
  const at = (n: number) => s.doc.line(n);
  assert.deepEqual(whitespaceMarkerLine(stateOf(doc, EditorSelection.cursor(at(2).from))), {
    from: at(2).from,
    text: "   ",
  });
  assert.deepEqual(whitespaceMarkerLine(stateOf(doc, EditorSelection.cursor(at(3).to))), {
    from: at(3).from,
    text: "\t ",
  });
  assert.deepEqual(whitespaceMarkerLine(stateOf(doc, EditorSelection.cursor(at(9).from))), {
    from: at(9).from,
    text: "  ",
  });
  // 行首 / 行中 / 行尾（line.to）都属于同一行。
  for (const pos of [at(2).from, at(2).from + 1, at(2).to]) {
    assert.deepEqual(whitespaceMarkerLine(stateOf(doc, EditorSelection.cursor(pos))), { from: at(2).from, text: "   " });
  }
  for (const n of [1, 4, 5, 6, 7, 8]) {
    assert.equal(whitespaceMarkerLine(stateOf(doc, EditorSelection.cursor(at(n).from))), null, "第 " + n + " 行不满足谓词");
  }
});

test("whitespaceMarkerLine：非空选区、反向选区、多选区一律 null", () => {
  const doc = "alpha\n   \nbeta";
  const from = doc.split("\n")[0].length + 1;
  const to = from + 3;
  assert.equal(whitespaceMarkerLine(stateOf(doc, EditorSelection.range(from, to))), null);
  assert.equal(whitespaceMarkerLine(stateOf(doc, EditorSelection.range(to, from))), null);
  assert.equal(whitespaceMarkerLine(stateOf(doc, EditorSelection.range(from, from + 1))), null);
  // 多选区：应用里 allowMultipleSelections 关闭，这里显式开 facet 造出 ranges.length === 2 的 state。
  const multi = EditorState.create({
    doc,
    selection: EditorSelection.create([EditorSelection.cursor(from), EditorSelection.cursor(from + 1)]),
    extensions: [EditorState.allowMultipleSelections.of(true)],
  });
  assert.equal(multi.selection.ranges.length, 2);
  assert.equal(whitespaceMarkerLine(multi), null);
});

test("whitespaceMarkerLine：空白字符集只认 U+0020 与 U+0009（U+3000 / NBSP / 其它控件字符不算）", () => {
  for (const text of ["\u3000", "\u00a0", "\u2003", "\u000b", " \u00a0", "x"]) {
    assert.equal(whitespaceMarkerLine(stateOf(text, EditorSelection.cursor(0))), null, JSON.stringify(text));
  }
  assert.deepEqual(whitespaceMarkerLine(stateOf("\t", EditorSelection.cursor(0))), { from: 0, text: "\t" });
});

test("whitespaceMarkerLine：不读焦点 / 可编辑性 / 只读；readOnly 与非 readOnly 同判", () => {
  const doc = "   ";
  const editable = stateOf(doc, EditorSelection.cursor(1));
  const readOnly = EditorState.create({
    doc,
    selection: EditorSelection.cursor(1),
    extensions: [EditorState.readOnly.of(true)],
  });
  assert.deepEqual(whitespaceMarkerLine(editable), { from: 0, text: "   " });
  assert.deepEqual(whitespaceMarkerLine(readOnly), { from: 0, text: "   " });
});
