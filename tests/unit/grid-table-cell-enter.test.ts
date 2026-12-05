// grid 表格 cell 内的 Enter / Shift-Enter 导航（change fix-grid-table-cell-enter-dec05；
// 合同 openspec change 的「Enter 换行与自动缩进」MODIFIED requirement）。
//
// 本层分两段：
//   1. 纯函数 `gridEnterTarget` / `gridTableIntersectsRange`：真 EditorState + 真 lezer，
//      覆盖表头 / 数据行 / 末行 / 空 cell / 短行补空列 / 无首尾 pipe / 引用内表 / 转义 pipe /
//      分隔行 / 管道空隙 / 降级表；期望落点由文本身份（`indexOf`）算出，不从生产输出反抄。
//   2. 生产命令 `enterWithAutoIndent` 与 `enterGridTableCell`：文档不变、caret 精确、
//      auto_indent=false 同行为、只读不改文档、非空选区只消费、纯选区事务不进撤销栈。
//      Shift-Enter 的键位装配在 src/editor.ts（本层不可 import，见 cell-geometry.ts 文件头），
//      这里直接驱动共享的命令体；真键盘与 DOM 由 Chromium 场景覆盖。
//
// 反向必红证据见 .local/missions/fix-grid-table-cell-enter-dec05/。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { history, undoDepth } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTree } from "@codemirror/language";
import { findTables } from "../../src/preview/table.ts";
import { cellClamp, gridEnterTarget, gridTableIntersectsRange } from "../../src/cell-geometry.ts";
import { enterGridTableCell, enterWithAutoIndent } from "../../src/enter-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function stateAt(doc: string, caret: number, options: { readOnly?: boolean; selection?: { anchor: number; head: number } } = {}): EditorState {
  const extensions: Extension[] = [...MD, history()];
  if (options.readOnly === true) extensions.push(EditorState.readOnly.of(true));
  return completeTree(
    EditorState.create({
      doc,
      extensions,
      selection: options.selection === undefined ? EditorSelection.cursor(caret) : EditorSelection.range(options.selection.anchor, options.selection.head),
    }),
  );
}

interface PressResult {
  handled: boolean;
  state: EditorState;
  dispatches: number;
}

function press(state: EditorState, autoIndent = true): PressResult {
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: Transaction) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = enterWithAutoIndent(view, "md", autoIndent);
  return { handled, state: next, dispatches };
}

function runGridCommand(state: EditorState): PressResult {
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: Transaction) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = enterGridTableCell(view);
  return { handled, state: next, dispatches };
}

const at = (doc: string, needle: string, offset = 0): number => {
  const index = doc.indexOf(needle);
  assert.ok(index >= 0, `fixture 里找不到 ${JSON.stringify(needle)}`);
  return index + offset;
};

interface NavigationCase {
  name: string;
  doc: string;
  caret: (doc: string) => number;
  target: (doc: string) => number | null;
}

const NAVIGATION_CASES: NavigationCase[] = [
  {
    name: "三数据行逐行下移：表头 → 第一数据行 → 第二 → 第三",
    doc: "| H |\n| --- |\n| A |\n| B |\n| C |\n",
    caret: (doc) => at(doc, "H"),
    target: (doc) => at(doc, "A"),
  },
  {
    name: "第二数据行 → 第三数据行",
    doc: "| H |\n| --- |\n| A |\n| B |\n| C |\n",
    caret: (doc) => at(doc, "A"),
    target: (doc) => at(doc, "B"),
  },
  {
    name: "末数据行原地",
    doc: "| H |\n| --- |\n| A |\n| B |\n| C |\n",
    caret: (doc) => at(doc, "C"),
    target: () => null,
  },
  {
    name: "两列：表头第二列 → 第一数据行第二列",
    doc: "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n",
    caret: (doc) => at(doc, "h2"),
    target: (doc) => at(doc, "c2"),
  },
  {
    name: "两列：数据行第一列 → 下一数据行第一列",
    doc: "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n",
    caret: (doc) => at(doc, "c1"),
    target: (doc) => at(doc, "d1"),
  },
  {
    name: "空 cell：当前数据行为空，仍按列下移",
    doc: "| h1 | h2 |\n| --- | --- |\n|  | c2 |\n| d1 | d2 |\n",
    caret: (doc) => at(doc, "|  |") + 1,
    target: (doc) => at(doc, "d1"),
  },
  {
    name: "空 cell：目标 cell 为空，落点取空 cell 左缘",
    doc: "| h1 | h2 |\n| --- | --- |\n| c1 |  |\n| d1 | d2 |\n",
    caret: (doc) => at(doc, "h2"),
    target: (doc) => at(doc, "| c1 |  |") + "| c1 |".length,
  },
  {
    name: "短行补空列：表头第三列 → 短行补出的零宽空列",
    doc: "| h1 | h2 | h3 |\n| --- | --- | --- |\n| c1 | c2 |\n| d1 | d2 | d3 |\n",
    caret: (doc) => at(doc, "h3"),
    target: (doc) => at(doc, "| c1 | c2 |") + "| c1 | c2 |".length,
  },
  {
    name: "无首尾 pipe：表头第二列 → 第一数据行第二列",
    doc: "h1 | h2\n--- | ---\nc1 | c2\n",
    caret: (doc) => at(doc, "h2"),
    target: (doc) => at(doc, "c2"),
  },
  {
    name: "引用内表：表头第二列 → 第一数据行第二列",
    doc: "> | h1 | h2 |\n> | --- | --- |\n> | c1 | c2 |\n> | d1 | d2 |\n",
    caret: (doc) => at(doc, "h2"),
    target: (doc) => at(doc, "c2"),
  },
  {
    name: "引用内表：数据行第一列 → 下一数据行第一列",
    doc: "> | h1 | h2 |\n> | --- | --- |\n> | c1 | c2 |\n> | d1 | d2 |\n",
    caret: (doc) => at(doc, "c1"),
    target: (doc) => at(doc, "d1"),
  },
  {
    name: "引用前缀（表头行）：在 grid 块内但非 cell 内容，原位",
    doc: "> | h1 | h2 |\n> | --- | --- |\n> | c1 | c2 |\n> | d1 | d2 |\n",
    caret: () => 0,
    target: () => null,
  },
  {
    name: "转义 pipe 不增列：表头第一列 → 第一数据行第一列",
    doc: "| a\\|x | b |\n| --- | --- |\n| c | d |\n",
    caret: (doc) => at(doc, "a"),
    target: (doc) => at(doc, "c"),
  },
  {
    name: "转义 pipe 不增列：表头第二列 → 第一数据行第二列",
    doc: "| a\\|x | b |\n| --- | --- |\n| c | d |\n",
    caret: (doc) => at(doc, "b"),
    target: (doc) => at(doc, "d"),
  },
  {
    name: "分隔行：原位",
    doc: "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n",
    caret: (doc) => at(doc, "---"),
    target: () => null,
  },
  {
    name: "行首（首管道之前）：原位",
    doc: "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n",
    caret: (doc) => at(doc, "| h1"),
    target: () => null,
  },
  {
    name: "数据行尾（尾管道之后）：原位",
    doc: "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n",
    caret: (doc) => at(doc, "| c1 | c2 |") + "| c1 | c2 |".length,
    target: () => null,
  },
  {
    name: "降级 / 非矩形表：不参与 grid 导航",
    doc: "| H |\n| --- |\n| A | B |\n",
    caret: (doc) => at(doc, "H"),
    target: () => null,
  },
];

test("gridEnterTarget：位置矩阵的精确落点 / 原位 / 非 grid", () => {
  for (const item of NAVIGATION_CASES) {
    const state = stateAt(item.doc, item.caret(item.doc));
    const result = gridEnterTarget(state, item.caret(item.doc));
    if (item.name.startsWith("降级")) {
      assert.equal(result, null, `${item.name}：非矩形表必须返回 null（继续原生源码换行）`);
      continue;
    }
    assert.ok(result, `${item.name}：必须识别为 grid 块`);
    assert.equal(result.target, item.target(item.doc), `${item.name}：落点不符`);
  }

  const plain = "alpha beta\n";
  assert.equal(gridEnterTarget(stateAt(plain, 2), 2), null, "grid 外返回 null");
});

test("gridTableIntersectsRange：选区与 grid 相交的判据", () => {
  const doc = "top\n\n| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n";
  const state = stateAt(doc, 0);
  assert.equal(gridTableIntersectsRange(state, at(doc, "c1"), at(doc, "c2")), true, "cell 内选区");
  assert.equal(gridTableIntersectsRange(state, at(doc, "top"), at(doc, "c2")), true, "跨入表格的选区");
  assert.equal(gridTableIntersectsRange(state, 0, 2), false, "表格之前的选区");
  assert.equal(gridTableIntersectsRange(state, at(doc, "c1"), at(doc, "c1")), false, "折叠选区不算相交");

  const quoted = "> | h1 | h2 |\n> | --- | --- |\n> | c1 | c2 |\n";
  const quoteState = stateAt(quoted, 0);
  assert.equal(gridTableIntersectsRange(quoteState, 0, 1), true, "引用前缀行也算与表块相交");

  const degraded = "| H |\n| --- |\n| A | B |\n";
  const degradedState = stateAt(degraded, 0);
  assert.equal(gridTableIntersectsRange(degradedState, at(degraded, "A"), at(degraded, "B")), false, "降级表不算 grid");
});

test("生产 Enter：表头 → 第一数据行，文档不变、caret 精确、无撤销步", () => {
  const doc = "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n";
  const caret = at(doc, "h2");
  const state = stateAt(doc, caret);
  const beforeDepth = undoDepth(state);
  const result = press(state);
  assert.equal(result.handled, true, "grid 内 Enter 必须消费");
  assert.equal(result.dispatches, 1, "移动是纯选区事务");
  assert.equal(result.state.doc.toString(), doc, "文档必须逐字节不变");
  assert.equal(result.state.selection.main.head, at(doc, "c2"), "caret 必须落在下一数据行同列内容起点");
  assert.equal(undoDepth(result.state), beforeDepth, "纯选区事务不得新增撤销步");

  const second = press(completeTree(result.state));
  assert.equal(second.handled, true);
  assert.equal(second.state.doc.toString(), doc);
  assert.equal(second.state.selection.main.head, at(doc, "d2"), "继续下移同列");

  const last = press(completeTree(second.state));
  assert.equal(last.handled, true, "末行仍必须消费（不得插裸换行）");
  assert.equal(last.dispatches, 0, "末行原位，无 dispatch");
  assert.equal(last.state.doc.toString(), doc);
  assert.equal(last.state.selection.main.head, at(doc, "d2"), "末行 caret 原位");
});

test("生产 Enter：auto_indent=false 同行为；Shift-Enter 共享同一命令体", () => {
  const doc = "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n";
  const caret = at(doc, "h1");
  const off = press(stateAt(doc, caret), false);
  assert.equal(off.handled, true);
  assert.equal(off.state.doc.toString(), doc);
  assert.equal(off.state.selection.main.head, at(doc, "c1"), "auto_indent=false 也必须下移");

  const shift = runGridCommand(stateAt(doc, caret));
  assert.equal(shift.handled, true, "Shift-Enter 在 grid 内委托同一命令体");
  assert.equal(shift.state.doc.toString(), doc);
  assert.equal(shift.state.selection.main.head, at(doc, "c1"));
  assert.equal(runGridCommand(stateAt("alpha beta\n", 2)).handled, false, "grid 外 Shift-Enter 不接管");
});

test("生产 Enter：空 cell / 短行补空列 / 引用内表 / 转义 pipe 的落点", () => {
  const cases: Array<{ doc: string; from: string; to: string }> = [
    { doc: "| h1 | h2 |\n| --- | --- |\n|  | c2 |\n| d1 | d2 |\n", from: "|  |", to: "d1" },
    { doc: "> | h1 | h2 |\n> | --- | --- |\n> | c1 | c2 |\n> | d1 | d2 |\n", from: "c1", to: "d1" },
    { doc: "| a\\|x | b |\n| --- | --- |\n| c | d |\n", from: "b", to: "d" },
    { doc: "h1 | h2\n--- | ---\nc1 | c2\n", from: "h2", to: "c2" },
  ];
  for (const item of cases) {
    const caret = item.from === "|  |" ? item.doc.indexOf(item.from) + 1 : at(item.doc, item.from);
    const result = press(stateAt(item.doc, caret));
    assert.equal(result.handled, true, `${item.from}：必须消费`);
    assert.equal(result.state.doc.toString(), item.doc, `${item.from}：文档不变`);
    assert.equal(result.state.selection.main.head, at(item.doc, item.to), `${item.from}：落点不符`);
  }

  const short = "| h1 | h2 | h3 |\n| --- | --- | --- |\n| c1 | c2 |\n| d1 | d2 | d3 |\n";
  const result = press(stateAt(short, at(short, "h3")));
  assert.equal(result.handled, true);
  assert.equal(result.state.doc.toString(), short);
  assert.equal(
    result.state.selection.main.head,
    at(short, "| c1 | c2 |") + "| c1 | c2 |".length,
    "短行补空列的落点取空列左缘（行尾）",
  );
});

test("生产 Enter：分隔行 / 管道 / 行首尾原位，文档不变", () => {
  const doc = "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n";
  const positions = [at(doc, "---"), at(doc, "| h1"), at(doc, "| c1 | c2 |") + "| c1 | c2 |".length];
  for (const caret of positions) {
    const state = stateAt(doc, caret);
    const result = press(state);
    assert.equal(result.handled, true, `pos ${caret}：grid 内必须消费`);
    assert.equal(result.dispatches, 0, `pos ${caret}：原位无 dispatch`);
    assert.equal(result.state.doc.toString(), doc, `pos ${caret}：文档不变`);
    assert.equal(result.state.selection.main.head, caret, `pos ${caret}：caret 原位`);
  }
});

test("生产 Enter：非空选区与 grid 相交只消费，文档 / 选区不变且无撤销步", () => {
  const doc = "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n";
  const anchor = at(doc, "c1");
  const head = at(doc, "c2");
  const state = stateAt(doc, 0, { selection: { anchor, head } });
  const beforeDepth = undoDepth(state);
  const result = press(state);
  assert.equal(result.handled, true);
  assert.equal(result.dispatches, 0, "只消费，不 dispatch");
  assert.equal(result.state.doc.toString(), doc);
  assert.equal(result.state.selection.main.anchor, anchor);
  assert.equal(result.state.selection.main.head, head);
  assert.equal(undoDepth(result.state), beforeDepth, "纯选区事务不得新增撤销步");

  // 表格之前的普通选区仍走原生换行替换（不在 grid 内，不接管）。
  const outside = "alpha beta\n";
  const outsideResult = press(stateAt(outside, 0, { selection: { anchor: 2, head: 6 } }));
  assert.equal(outsideResult.handled, true, "非 grid 选区仍由 md 换行回落处理");
  assert.equal(outsideResult.state.doc.toString(), "al\nbeta\n");
});

test("生产 Enter：只读不改文档；降级 / 非矩形表保留原生源码换行", () => {
  const doc = "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n";
  const readOnly = stateAt(doc, at(doc, "h1"), { readOnly: true });
  const readOnlyResult = press(readOnly);
  assert.equal(readOnlyResult.handled, false, "只读会话 Enter 不接管");
  assert.equal(readOnlyResult.dispatches, 0);
  assert.equal(readOnlyResult.state.doc.toString(), doc);
  assert.equal(runGridCommand(readOnly).handled, false, "只读会话 Shift-Enter 也不接管");

  const degraded = "| H |\n| --- |\n| A | B |\n";
  const degradedState = stateAt(degraded, at(degraded, "A"));
  assert.equal(runGridCommand(degradedState).handled, false, "降级表不参与 grid 导航");
  const degradedResult = press(degradedState);
  assert.equal(degradedResult.handled, true, "降级表继续走 md 换行回落");
  assert.equal(degradedResult.state.doc.toString(), "| H |\n| --- |\n| \nA | B |\n", "降级表保留原生源码换行");
});

test("多字节 oversize：caret / range / cellClamp 都用完整 Table 的 sourceBytes 判定", () => {
  const cjk = "| h |\n| --- |\n| " + "漢".repeat(22000) + " |\n";
  const bigState = stateAt(cjk, at(cjk, "漢"));
  const bigModel = findTables(
    (from, to) => cjk.slice(from, to),
    cjk.length,
    syntaxTree(bigState),
    0,
    cjk.length,
  )[0];
  assert.ok(bigModel, "fixture 必须解析成 Table");
  assert.equal(bigModel.degraded, true, "22,000 CJK 表必须判降级");
  assert.equal(bigModel.reason, "oversize");
  assert.ok(bigModel.sourceBytes > 64 * 1024, "sourceBytes 必须按完整 Table 计算（> 64 KiB）");
  assert.equal(cellClamp(bigState, at(cjk, "漢")), null, "cellClamp 点查询不得把降级大表当 grid");
  assert.equal(gridEnterTarget(bigState, at(cjk, "漢")), null, "Enter 不得在降级大表内导航");
  assert.equal(
    gridTableIntersectsRange(bigState, at(cjk, "漢"), at(cjk, "漢") + 1),
    false,
    "选区不得把降级大表当 grid",
  );
  assert.equal(runGridCommand(bigState).handled, false, "Shift-Enter 同样不得导航");
  const bigEnter = press(bigState);
  assert.equal(bigEnter.handled, true, "降级大表继续走 md 换行回落");
  assert.notEqual(bigEnter.state.doc.toString(), cjk, "降级大表必须允许原生源码换行");

  // 同字节 ASCII：字符数本身超过 64 KiB，按长度降级；再验证一次路径一致。
  const ascii = "| h |\n| --- |\n| " + "A".repeat(66025) + " |\n";
  const asciiState = stateAt(ascii, at(ascii, "A"));
  const asciiModel = findTables(
    (from, to) => ascii.slice(from, to),
    ascii.length,
    syntaxTree(asciiState),
    0,
    ascii.length,
  )[0];
  assert.ok(asciiModel && asciiModel.degraded, "同字节 ASCII 表必须降级");
  assert.equal(cellClamp(asciiState, at(ascii, "A")), null);
  assert.equal(gridEnterTarget(asciiState, at(ascii, "A")), null);

  // 小型 CJK 对照：6,000 字节未过阈值，仍是 grid 且可导航。
  const small = "| h |\n| --- |\n| " + "漢".repeat(2000) + " |\n";
  const smallState = stateAt(small, at(small, "h"));
  const smallModel = findTables(
    (from, to) => small.slice(from, to),
    small.length,
    syntaxTree(smallState),
    0,
    small.length,
  )[0];
  assert.ok(smallModel && !smallModel.degraded, "小型 CJK 表不得降级");
  assert.notEqual(cellClamp(smallState, at(small, "h")), null);
  assert.equal(gridEnterTarget(smallState, at(small, "h"))?.target, at(small, "漢"));
  assert.equal(gridTableIntersectsRange(smallState, at(small, "h"), at(small, "h") + 1), true);
});

test("内部 pipe 左右端点与相邻空隙原位；cellClamp 仍按既有闭区间，空 cell 仍可导航", () => {
  const doc = "| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n";
  const state = stateAt(doc, 0);
  const headerPipe = at(doc, "| h1 | h2 |") + 5;
  const headerRightGap = headerPipe + 1;
  const headerLeftGap = headerPipe - 1;
  const headerTrailingGap = at(doc, "| h1 | h2 |") + 9;
  const headerTrailingPipe = at(doc, "| h1 | h2 |") + 10;
  const headerContent = at(doc, "h1");
  const secondContent = at(doc, "h2");

  // cellClamp 的既有语义不变：pipe 端点仍算相邻 cell 的 inside。
  assert.equal(cellClamp(state, headerPipe)?.inside, true, "cellClamp 不改既有闭区间语义");
  assert.equal(cellClamp(state, headerRightGap)?.inside, true, "cellClamp 不改既有闭区间语义");

  for (const pos of [headerLeftGap, headerPipe, headerRightGap, headerTrailingGap, headerTrailingPipe]) {
    const nav = gridEnterTarget(state, pos);
    assert.ok(nav, `pos ${pos}: 必须识别为 grid 块`);
    assert.equal(nav.target, null, `pos ${pos}: 内部 pipe / 相邻空隙必须原位`);
    const result = press(stateAt(doc, pos));
    assert.equal(result.handled, true, `pos ${pos}: 必须消费`);
    assert.equal(result.dispatches, 0, `pos ${pos}: 原位无 dispatch`);
    assert.equal(result.state.doc.toString(), doc, `pos ${pos}: 文档不变`);
    assert.equal(result.state.selection.main.head, pos, `pos ${pos}: caret 原位`);
  }

  for (const [pos, target] of [
    [headerContent, at(doc, "c1")],
    [secondContent, at(doc, "c2")],
  ] as const) {
    const nav = gridEnterTarget(state, pos);
    assert.ok(nav);
    assert.equal(nav.target, target, `pos ${pos}: 正文位置仍下移同列`);
  }

  // 数据行的内部 pipe / 右空隙同形。
  const dataLine = at(doc, "| c1 | c2 |");
  for (const pos of [dataLine + 5, dataLine + 6, dataLine + 10]) {
    const nav = gridEnterTarget(state, pos);
    assert.ok(nav, `data pos ${pos}: 必须识别为 grid 块`);
    assert.equal(nav.target, null, `data pos ${pos}: 内部 pipe / 空隙原位`);
  }

  // 空 cell 仍可导航：空格槽左缘（及槽内空白）都落到下一行同列内容起点。
  const empty = "| h1 | h2 |\n| --- | --- |\n|  | c2 |\n| d1 | d2 |\n";
  const emptyLine = at(empty, "|  | c2 |");
  for (const pos of [emptyLine + 1, emptyLine + 2]) {
    const nav = gridEnterTarget(stateAt(empty, pos), pos);
    assert.ok(nav, `empty pos ${pos}: 必须识别为 grid 块`);
    assert.equal(nav.target, at(empty, "d1"), `empty pos ${pos}: 空 cell 仍可导航`);
  }
});
