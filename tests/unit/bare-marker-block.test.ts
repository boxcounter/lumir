// 裸 marker 候选的活动行语义与块级降级（change stabilize-list-editing-semantics-dec05，
// change require-list-marker-separator-dec05 修订；合同 docs/specs/lists.md 的 B1 / B4）。
//
// 两条合同：
//   1. 空 marker 行只有在 marker 后存在首个 ASCII 空格 / tab 时才是候选；带分隔空白的
//      `1. ` / `1) ` / `2. abc` 等保持既有渲染与命令。行尾无分隔空白的 `1.` / `1)` 不再是
//      裸候选（活动行显示原文，Enter / Backspace / 导航 / IME 走普通文本路径）；真列表空项
//      由语法树接管。
//   2. 同一段落容器内无空行分隔的相邻有序 marker 文本组成一个候选块；多行都未形成真列表时
//      整块按字面文本降级，MUST NOT 只给光标所在行补 widget。无空格的 `1.` 虽已不是候选，
//      仍是观察块里的 marker 文本。不同容器（引用 / 外层列表 / 段落）分块；单行候选仍按
//      第 1 条反馈。
//
// 本层用**真 lezer 解析器** + 生产纯函数（`listLineRender` / `listHiddenRangeAt` /
// `listContentStartAt` / `bareListMarkerLine`）与生产 Enter / Backspace 命令体（假 view）。
// 反向必红见 .local/missions/require-list-marker-separator-dec05/：关掉多行降级后
// 「整块原文 / 无原子步」断言必须变红；退回无空格候选后「原文 / 普通命令」断言必须变红。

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
  markerTextAt,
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
// A. 活动行候选识别：只有首个分隔空白构成候选；无空格 EOL 形态已撤回
// ---------------------------------------------------------------------------

test("无空格 EOL marker 不再是候选：段落后 `1.` / `1)` / `2.` 均显示原文，无隐藏区间", () => {
  for (const doc of ["para\n1.", "para\n1)", "para\n2.", "para\n9)", "para\n  1.", "> para\n> 1."]) {
    const rows = renders(doc, true);
    assert.equal(rows[1].bare, null, `${JSON.stringify(doc)}：第 2 行不得成为候选`);
    assert.equal(rows[1].hidden, null, `${JSON.stringify(doc)}：不得隐藏任何源码`);
  }
  // 非编辑态同值（门控不改文档；两种状态都是原文）。
  assert.deepEqual(renders("para\n1.", false), renders("para\n1.", true));
});

test("候选只在首个 ASCII 空格 / tab 之后成立；`1.x` / 超长编号不是候选", () => {
  assert.equal(renders("para\n1. ", true)[1].bare, "1.");
  assert.equal(renders("para\n1.\t", true)[1].bare, "1.", "tab 也是分隔空白");
  assert.equal(renders("para\n2. abc", true)[1].bare, "2.");
  assert.equal(renders("para\n1.x", true)[1].bare, null, "marker 后无空白且有正文不是候选");
  assert.equal(renders("para\n1.\u00a0", true)[1].bare, null, "NBSP 不是分隔空白");
  assert.equal(renders("para\n1.\u3000", true)[1].bare, null, "全角空格不是分隔空白");
  assert.equal(renders("para\n1234567890.", true)[1].bare, null);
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
  // 无空格的 `1.` 已不是候选，但仍参与 B4 观察块：它不隐藏、相邻带空白行也不得单独出 widget。
  assert.equal(renders("> para\n> 1.", true)[1].bare, null, "引用内单行无空格 marker 是原文");
  const quoteSingle = "> para\n> 1. ";
  assert.equal(renders(quoteSingle, true)[1].bare, "1.", "引用内带分隔空白的单行候选仍反馈");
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

test("bareMarkerBlockDegraded：相邻同容器有序 marker 文本才整块降级；无空格 `1.` 仍参与划界", () => {
  const doc = "aaaa\n1.\n2) bbbbbbb\n3. ccccccc";
  const state = stateAt(doc);
  const tree = syntaxTree(state);
  // 无空格的 `1.` 不再是候选，但仍是观察块里的有序 marker 文本（`markerTextAt` 识别）。
  assert.equal(bareListMarkerLine(tree, state.doc, state.doc.line(2)), null, "无空格 `1.` 不是候选");
  assert.ok(markerTextAt(state.doc.line(2).text, state.doc.line(2).from), "文本级仍识别行尾形态");
  for (const number of [3, 4]) {
    const line = state.doc.line(number);
    const marker = bareListMarkerLine(tree, state.doc, line);
    assert.ok(marker, `第 ${number} 行应是带分隔空白的候选`);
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

test("无空格 EOL marker 上的 Enter：段落后是普通换行；真列表空项仍 M399 退出", () => {
  const plain = pressEnter("para\n1.", "para\n1.".length, { history: true });
  assert.equal(plain.handled, true, "普通文本换行由 Enter 命令体接管");
  assert.equal(plain.dispatches, 1, "必须只产生一个事务");
  assert.equal(plain.state.doc.toString(), "para\n1.\n", "段落后无空格 marker 走普通换行");
  assert.equal(plain.state.selection.main.head, "para\n1.\n".length, "光标落在新行末尾");
  let undone = plain.state;
  undo({ state: plain.state, dispatch: (tr: Transaction) => { undone = tr.state; } });
  assert.equal(undone.doc.toString(), "para\n1.", "一次 undo 应逐字还原");

  // 真列表空项：文档首部 / 空行后 / 列表续项（含全部合法编号），结构命令不因活动 reveal 改变。
  for (const [doc, expected] of [
    ["1.", ""],
    ["1)", ""],
    ["9)", ""],
    ["aaaa\n\n2.", "aaaa\n\n"],
    ["1. a\n2.", "1. a\n"],
  ] as const) {
    const result = pressEnter(doc, doc.length);
    assert.equal(result.handled, true, `${JSON.stringify(doc)}：Enter 应接管`);
    assert.equal(result.state.doc.toString(), expected, `${JSON.stringify(doc)}：真列表空项应退出`);
  }
});

test("无空格 EOL marker 的 Backspace：不接管（普通字素删除）；带分隔空白候选仍接管", () => {
  for (const doc of ["para\n1.", "para\n1)", "> para\n> 1.", "1."]) {
    const result = pressBackspace(doc, doc.length);
    assert.equal(result.handled, false, `${JSON.stringify(doc)}：Backspace MUST NOT 接管`);
    assert.equal(result.dispatches, 0);
    assert.equal(result.state.doc.toString(), doc, "不接管时文档逐字节不变");
  }
  // 带分隔空白的候选仍按 B3 单次删 marker。
  for (const doc of ["para\n1. ", "para\n1) ", "> para\n> 1. "]) {
    const result = pressBackspace(doc, doc.length);
    assert.equal(result.handled, true, `${JSON.stringify(doc)}：带分隔空白候选的 Backspace 应接管`);
    const expected = doc.startsWith(">") ? "> para\n> " : "para\n";
    assert.equal(result.state.doc.toString(), expected);
  }
});

test("无空格 EOL marker 没有水平原子步；带分隔空白候选与真列表仍有", () => {
  // 段落后无空格：完整原文可见，逐字素移动。
  for (const doc of ["para\n1.", "para\n1)", "> para\n> 1."]) {
    const line = stateAt(doc, doc.length).doc.line(2);
    const on = stateAt(doc, line.from);
    for (let pos = line.from + 1; pos < line.to; pos += 1) {
      assert.equal(listHiddenRangeAt(on, pos, true), null, `${JSON.stringify(doc)} pos=${pos}：不得钳制`);
      assert.equal(listHiddenRangeAt(on, pos, false), null, `${JSON.stringify(doc)} pos=${pos}：不得钳制`);
    }
  }

  // 真列表无空格真空项：活动行没有 hidden.to，也没有原子步（结构命令不受影响）。
  const real = stateAt("1.", 1);
  assert.equal(listHiddenRangeAt(real, 1, true), null, "真列表活动无空格真空项不得有原子步");
  assert.equal(listHiddenRangeAt(real, 1, false), null, "真列表活动无空格真空项不得有原子步");
  // 光标离开后恢复正常列表渲染：隐藏区间回来，导航恢复原子步（`1.` 的两字符一步）。
  const away = stateAt("1.\n\nx", 5);
  assert.equal(listHiddenRangeAt(away, 1, true), 2, "非活动无空格真空项按真列表隐藏 marker");

  // 带分隔空白候选仍是一个原子步。
  const candidate = "para\n1. ";
  const on = stateAt(candidate, candidate.length);
  assert.equal(listHiddenRangeAt(on, candidate.length - 2, true), candidate.length, "候选 marker 内部前进钳到内容起点");
  assert.equal(listHiddenRangeAt(on, candidate.length - 1, false), 5, "候选 marker 内部后退钳到可见行首");

  // 多行降级块没有原子步。
  const multi = "aaaa\n1.\n2. bbbbbbb\n3. ccccccc";
  const mid = multi.indexOf("bbbbbbb");
  const blockState = stateAt(multi, mid);
  const activeLine = blockState.doc.lineAt(mid);
  assert.equal(activeLine.text, "2. bbbbbbb");
  assert.equal(
    listHiddenRangeAt(blockState, activeLine.from + 1, true),
    null,
    "降级块活动行 marker 内部没有隐藏区间，水平移动不得跳字",
  );
});

test("无空格 EOL marker 不属于 IME 内容起点；带分隔空白候选与真列表仍接管", () => {
  // 段落后 / 真列表无空格：普通文本路径，L6 闸门不接管。
  for (const doc of ["para\n1.", "para\n1)", "> para\n> 1.", "1.", "aaaa\n\n9)"]) {
    const state = stateAt(doc, doc.length);
    assert.equal(listContentStartAt(state, doc.length), false, `${JSON.stringify(doc)}：不得归 IME 闸门`);
  }
  // 带分隔空白候选 / 真列表：内容起点仍归 L6。
  for (const doc of ["para\n1. ", "para\n2. ", "1. ", "aaaa\n\n9) "]) {
    const state = stateAt(doc, doc.length);
    assert.equal(listContentStartAt(state, doc.length), true, `${JSON.stringify(doc)}：内容起点应归 IME 闸门`);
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
