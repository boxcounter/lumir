// 裸 marker 候选的活动行语义与块级降级（change stabilize-list-editing-semantics-dec05；
// 合同 docs/specs/lists.md 的 B1 / B4）。
//
// 两条合同：
//   1. 无尾随空白的 `1.` / `1)`（仅起始编号 1）在光标驻留时与 `1. ` / `1) ` 一样是候选；
//      渲染、Enter 空项退出、内容起点 Backspace、水平原子导航与 IME 内容起点判定同源，
//      MUST NOT 只改装饰而让命令仍按普通段落处理。
//   2. 同一段落容器内无空行分隔的相邻有序裸 marker 行组成一个候选块；多行都未形成真列表时
//      整块按字面文本降级，MUST NOT 只给光标所在行补 widget。不同容器（引用 / 外层列表 /
//      段落）分块；单行候选仍按第 1 条反馈。
//
// 本层用**真 lezer 解析器** + 生产纯函数（`listLineRender` / `listHiddenRangeAt` /
// `listContentStartAt` / `bareListMarkerLine`）与生产 Enter / Backspace 命令体（假 view）。
// 反向必红见 .local/missions/stabilize-list-editing-semantics-dec05/：关掉多行降级后
// 「整块原文 / 无原子步」断言必须变红；删掉无空格候选识别后 Enter / Backspace / 导航 / IME
// 四组断言必须同时变红。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import {
  bareListMarkerLine,
  bareMarkerBlockDegraded,
  listContentStartAt,
  listHiddenRangeAt,
  listLineInfo,
  listLineRender,
} from "../../src/preview/lists.ts";
import { backspaceBareMarkerLine, enterWithAutoIndent } from "../../src/enter-indent.ts";
import type { EditorMode } from "../../src/bindings/EditorMode.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function stateAt(doc: string, caret = 0, extensions: Extension[] = MD): EditorState {
  return completeTree(
    EditorState.create({ doc, extensions, selection: EditorSelection.cursor(caret) }),
  );
}

interface LineRenderReading {
  bare: string | null;
  hidden: { from: number; to: number } | null;
}

/** 每行的候选判定（editing 由调用方给，等价于「光标驻留该行」的渲染门控）。 */
function renders(doc: string, editing: boolean): LineRenderReading[] {
  const state = stateAt(doc);
  const tree = syntaxTree(state);
  const out: LineRenderReading[] = [];
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    const render = listLineRender(tree, state.doc, line, editing);
    out.push({ bare: render.bare?.marker ?? null, hidden: render.hidden });
  }
  return out;
}

function pressEnter(doc: string, caret: number, options: { readOnly?: boolean; history?: boolean } = {}) {
  const extensions: Extension[] = [...MD];
  if (options.history === true) extensions.push(history());
  if (options.readOnly === true) extensions.push(EditorState.readOnly.of(true));
  const state = completeTree(EditorState.create({ doc, extensions, selection: EditorSelection.cursor(caret) }));
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: Transaction) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = enterWithAutoIndent(view, "md" satisfies EditorMode, true);
  return { handled, state: next, dispatches };
}

function pressBackspace(doc: string, caret: number) {
  const state = stateAt(doc, caret);
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: Transaction) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = backspaceBareMarkerLine(view);
  return { handled, state: next, dispatches };
}

// ---------------------------------------------------------------------------
// A. 活动行候选识别：无空格 `1.` / `1)` 与有空格形态同形；`2.` 等不扩面
// ---------------------------------------------------------------------------

test("无空格候选：`para\\n1.` / `para\\n1)` 在光标驻留时按候选渲染，源码字节不变", () => {
  for (const [doc, marker, hidden] of [
    ["para\n1.", "1.", { from: 5, to: 7 }],
    ["para\n1)", "1)", { from: 5, to: 7 }],
    ["para\n  1.", "1.", { from: 5, to: 9 }],
    ["> para\n> 1.", "1.", { from: 7, to: 11 }],
  ] as const) {
    const rows = renders(doc, true);
    assert.equal(rows[1].bare, marker, `${JSON.stringify(doc)}：第 2 行应为候选`);
    assert.deepEqual(rows[1].hidden, hidden, `${JSON.stringify(doc)}：隐藏区间不符`);
  }
});

test("无空格候选不扩面：`2.` / `2)` / 带正文的无空白 marker 不是候选", () => {
  assert.equal(renders("para\n2.", true)[1].bare, null, "`2.` 不能打断段落，不是候选");
  assert.equal(renders("para\n2)", true)[1].bare, null);
  assert.equal(renders("para\n1.x", true)[1].bare, null, "marker 后无空白且有正文不是候选");
  assert.equal(renders("para\n1234567890.", true)[1].bare, null);
});

test("有空格形态保持既有候选；单行 `2. abc` 仍是候选", () => {
  assert.equal(renders("para\n1. ", true)[1].bare, "1.");
  assert.equal(renders("para\n2. abc", true)[1].bare, "2.");
  assert.equal(renders("para\n+ ", true)[1].bare, "+");
});

test("真列表 / setext / 代码块内的同形文本不被候选抢", () => {
  assert.equal(renders("1. ", true)[0].bare, null, "文档首部的 `1. ` 已被语法树接管");
  assert.equal(renders("para\n\n1.", true)[2].bare, null, "空行后的 `1.` 是真列表空项");
  assert.equal(renders("para\n- ", true)[1].bare, null, "setext 下线");
  assert.equal(renders("```\n1.\n```", true)[1].bare, null, "围栏代码块");
});

// ---------------------------------------------------------------------------
// B. 多行候选块：整块字面降级，不逐行混排
// ---------------------------------------------------------------------------

test("多行裸 marker fixture：整块按字面文本降级（无 bare / 无隐藏区间）", () => {
  const doc = "aaaa\n1.\n2. bbbbbbb\n3. ccccccc";
  const editing = renders(doc, true);
  for (const index of [1, 2, 3]) {
    assert.equal(editing[index].bare, null, `第 ${index + 1} 行不得单独补 widget`);
    assert.equal(editing[index].hidden, null, `第 ${index + 1} 行不得隐藏源码`);
  }
  // 光标离开后的字面态同值（渲染门控不改文档；两种状态都是整块原文）。
  assert.deepEqual(renders(doc, false), editing);
});

test("`para\\n2. abc` 经裸行 Enter 形成的多行非真列表整块降级", () => {
  const before = "para\n2. abc";
  assert.equal(renders(before, true)[1].bare, "2.", "单行创建候选仍按第 1 条反馈");
  const entered = pressEnter(before, before.length);
  assert.equal(entered.state.doc.toString(), "para\n2. abc\n3. ");
  const rows = renders(entered.state.doc.toString(), true);
  for (const index of [1, 2]) {
    assert.equal(rows[index].bare, null, `第 ${index + 1} 行不得单独补 widget`);
    assert.equal(rows[index].hidden, null);
  }
});

test("引用前缀含 tab：真列表项由 listLineInfo 接管，裸行判定不误抢；同形裸候选仍命中", () => {
  const real = ">\taaaa\n>\t1. bbbbbbb\n>\t2. ccccccc";
  const realState = stateAt(real);
  const realTree = syntaxTree(realState);
  for (const number of [2, 3]) {
    const line = realState.doc.line(number);
    const info = listLineInfo(realTree, realState.doc, line);
    assert.ok(info.item, `第 ${number} 行应被解析进 ListItem`);
    assert.equal(info.first, true, `第 ${number} 行是项首行`);
    assert.equal(info.rendered, true);
    assert.equal(bareListMarkerLine(realTree, realState.doc, line), null, "真列表 MUST NOT 被裸行判定接管");
    const render = listLineRender(realTree, realState.doc, line, true);
    assert.equal(render.bare, null, "真列表项不得走 bare 渲染");
    assert.ok(render.hidden, "真列表项应有隐藏区间");
  }

  // 引用内的 lazy 候选仍应命中（`2.` 不能打断 `para`），不能被 tab 扫描误当成真列表。
  const bareDoc = ">\tpara\n>\t2. abc";
  const bareState = stateAt(bareDoc);
  const bareLine = bareState.doc.line(2);
  assert.equal(
    bareListMarkerLine(syntaxTree(bareState), bareState.doc, bareLine)?.marker,
    "2.",
    "引用内 tab 前缀的裸候选仍应由 bare 路径接管",
  );
});

test("多行降级按容器分块：同段落相邻行降级，跨容器的单行候选不受影响", () => {
  const single = "para\n2. abc\n- x";
  const rows = renders(single, true);
  assert.equal(rows[1].bare, "2.", "上一行是普通段落、下一行是另一容器（BulletList），本行仍是单行候选");
  assert.equal(rows[2].bare, null, "真列表项不由裸行分支接管");

  const quote = "> aaaa\n> 1.\n> 2. bbbbbbb\n> 3. ccccccc";
  for (const index of [1, 2, 3]) {
    assert.equal(renders(quote, true)[index].bare, null, `引用内多行块第 ${index + 1} 行降级`);
  }
  const quoteSingle = "> para\n> 1.";
  assert.equal(renders(quoteSingle, true)[1].bare, "1.", "引用内单行候选仍反馈");
});

test("外层列表项内的零缩进 lazy 多行块：整块降级；单行仍候选", () => {
  const single = "- a\n2. abc";
  assert.equal(renders(single, true)[1].bare, "2.", "外层列表项内单行 lazy 候选仍反馈");
  const multi = "- a\n2. abc\n3. def";
  const rows = renders(multi, true);
  for (const index of [1, 2]) {
    assert.equal(rows[index].bare, null, `外层列表项内多行块第 ${index + 1} 行降级`);
    assert.equal(rows[index].hidden, null);
  }
});

test("bareMarkerBlockDegraded：相邻同容器有序裸行才整块降级；编号 / 分隔符不参与划界", () => {
  const doc = "aaaa\n1.\n2) bbbbbbb\n3. ccccccc";
  const state = stateAt(doc);
  const tree = syntaxTree(state);
  for (const number of [2, 3, 4]) {
    const line = state.doc.line(number);
    const marker = bareListMarkerLine(tree, state.doc, line);
    assert.ok(marker, `第 ${number} 行应是裸 marker 行`);
    assert.equal(bareMarkerBlockDegraded(tree, state.doc, line, marker), true, `第 ${number} 行应整块降级`);
  }
  const singleState = stateAt("para\n2. abc");
  const singleTree = syntaxTree(singleState);
  const singleLine = singleState.doc.line(2);
  const singleMarker = bareListMarkerLine(singleTree, singleState.doc, singleLine);
  assert.ok(singleMarker);
  assert.equal(bareMarkerBlockDegraded(singleTree, singleState.doc, singleLine, singleMarker), false);
});

// ---------------------------------------------------------------------------
// C. 命令与装饰同源：Enter 退出 / Backspace / 水平原子步 / IME 内容起点
// ---------------------------------------------------------------------------

test("无空格候选 Enter：空项退出与 `1. ` 同口径，一次事务", () => {
  for (const doc of ["para\n1.", "para\n1)", "> para\n> 1."]) {
    const result = pressEnter(doc, doc.length, { history: true });
    assert.equal(result.handled, true, `${JSON.stringify(doc)}：Enter 应接管`);
    assert.equal(result.dispatches, 1, `${JSON.stringify(doc)}：必须只产生一个事务`);
    const expected = doc.startsWith(">") ? "> para\n> " : "para\n";
    assert.equal(result.state.doc.toString(), expected, `${JSON.stringify(doc)}：退出结果不符`);
    assert.equal(result.state.selection.main.head, expected.length, `${JSON.stringify(doc)}：光标应落在删后位置`);
    const undone = (() => {
      let next = result.state;
      undo({ state: result.state, dispatch: (tr: Transaction) => { next = tr.state; } });
      return next.doc.toString();
    })();
    assert.equal(undone, doc, `${JSON.stringify(doc)}：一次 undo 应逐字还原`);
  }
});

test("无空格候选 Backspace：内容起点第一次按键删 marker，一次事务", () => {
  for (const doc of ["para\n1.", "para\n1)", "> para\n> 1."]) {
    const result = pressBackspace(doc, doc.length);
    assert.equal(result.handled, true, `${JSON.stringify(doc)}：Backspace 应接管`);
    assert.equal(result.dispatches, 1);
    const expected = doc.startsWith(">") ? "> para\n> " : "para\n";
    assert.equal(result.state.doc.toString(), expected);
  }
});

test("无空格候选的水平导航：隐藏区间是一个原子步；多行降级块没有原子步", () => {
  const single = "para\n1.";
  const on = stateAt(single, single.length);
  for (let pos = 6; pos < 7; pos += 1) {
    assert.equal(listHiddenRangeAt(on, pos, true), 7, `pos=${pos} 前进应跨到内容起点`);
    assert.equal(listHiddenRangeAt(on, pos, false), 5, `pos=${pos} 后退应到可见行首`);
  }
  assert.equal(listHiddenRangeAt(on, 5, true), null, "行首边界不钳制");
  assert.equal(listHiddenRangeAt(on, 7, false), null, "内容起点边界不钳制");

  const away = stateAt(single, 0);
  assert.equal(listHiddenRangeAt(away, 6, true), null, "光标不在该行时源码可见，不得钳制");

  const multi = "aaaa\n1.\n2. bbbbbbb\n3. ccccccc";
  const mid = multi.indexOf("bbbbbbb");
  const blockState = stateAt(multi, mid);
  const activeLine = blockState.doc.lineAt(mid);
  assert.equal(activeLine.text, "2. bbbbbbb");
  // 探针必须落在**光标驻留行**（第 3 行）的 marker 内部：`2.` 的 `.` 位置。别用别行的
  // 换行位——那不在判据选区内，关闭多行降级时也恒为 null，没有区分度（机械核验 P2）。
  assert.equal(
    listHiddenRangeAt(blockState, activeLine.from + 1, true),
    null,
    "降级块活动行 marker 内部没有隐藏区间，水平移动不得跳字",
  );
});

test("无空格候选的 IME 内容起点判定与有空格候选一致；多行降级块不接管", () => {
  const withSpace = "para\n1. ";
  const noSpace = "para\n1.";
  for (const doc of [withSpace, noSpace]) {
    const on = stateAt(doc, doc.length);
    assert.equal(listContentStartAt(on, doc.length), true, `${JSON.stringify(doc)}：内容起点应归 IME 闸门`);
    const away = stateAt(doc, 0);
    assert.equal(listContentStartAt(away, doc.length), false, `${JSON.stringify(doc)}：光标不在该行时不接管`);
  }
  const multi = "aaaa\n1.\n2. bbbbbbb\n3. ccccccc";
  const atContent = multi.indexOf("bbbbbbb");
  const blockState = stateAt(multi, atContent);
  assert.equal(listContentStartAt(blockState, atContent), false, "整块降级时 IME 闸门不接管（命令与装饰同源）");
});

// ---------------------------------------------------------------------------
// D. 既有行为不动
// ---------------------------------------------------------------------------

test("既有真列表 Enter / Backspace / 只读路径逐字节不变", () => {
  const real = "1. uno\n2. dos";
  const entered = pressEnter(real, real.length);
  assert.equal(entered.state.doc.toString(), "1. uno\n2. dos\n3. ");

  const readOnly = "para\n1.";
  const ro = pressEnter(readOnly, readOnly.length, { readOnly: true });
  assert.equal(ro.handled, false);
  assert.equal(ro.dispatches, 0);
  assert.equal(ro.state.doc.toString(), readOnly);
});
