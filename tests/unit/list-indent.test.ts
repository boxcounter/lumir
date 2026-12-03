// src/list-indent.ts 的纯判定单测（change rework-list-tab-line-model-nov27）：
// **行模型**的 TAB / SHIFT+TAB 口径——操作对象是选区触及的行，不是列表项 / 子树。
//
// 取代 M239（change list-tab-indent）的项 / 子树用例：旧实现只读 `selection.main.head`，把 head
// 所属 `ListItem` 覆盖的全部行整体平移；本模型逐行判定、逐行写回，未选中的行不缩进 / 凸排。
// change renumber-list-on-indent-dec03 起，受影响的有序组按最终结构重排编号（见第 5 条）。
//
// 为什么这条口径能在本层测：判定只读 EditorState（文档 + 解析树），不碰 view、不碰坐标、不碰渲染层
//（与 tests/unit/cell-geometry.test.ts 同一形态）。runner（readOnly 提前返回 + 单次 dispatch）留在
// src/editor.ts，本层测不到——那一半归 chromium 场景（tests/visual/scenes/m239-list-tab-indent.spec.ts）
// 与真机场景 43 / 888。
//
// 六条实现期口径（写在这里，避免下一个人按「整项 / 固定 2 空格」的直觉改回去）：
// 1. **行集 = 选区触及的行**：空选区取 head 行；非空选区取与选区相交的行，终点恰在行首的那行不计
//   （与 CM `changeBySelectedLine` 的选择口径一致）。
// 2. **首行用结构目标、续行用内容列宽**：父项 marker 行**不在行集内**时，首行 TAB 的量 = 上一同级项
//   内容列 − 本行 marker 列（`1. a` 之下要 3 空格、`10. b` 之下要 4 空格，固定 2 会嵌不进去）；
//   续行的量 = 所属项的内容列宽。
// 3. **首项 TAB 无操作（父项 marker 行不在行集内时）**：没有上一同级项可嵌套，写入只会留下不可见
//   的空白 diff（M239 的 S1b 理由在行模型下仍成立）；父项在行集内时首子项按父项联动可写（第 7 条）。
//   首项的续行照常按内容列宽处理。
// 4. **不带子树**：选中一行只改这一行；同一项未选中的续行 / 子项 MUST NOT 被「顺手」平移。
// 5. **受影响组重排编号**（change renumber-list-on-indent-dec03）：按移动后的最终结构判定受影响的
//   `OrderedList` 组——最终组成员集合与对应旧组不同，或本次 indent 新建的子列表。新建缩进子列表
//   首项 = 1；其余组保留对应旧组首项的源码数字（顶层 start>1、既有子组非 1 起都保留），组内按位置
//   连续。未受影响的组与其它文本逐字节不动。行模型不搬子树，缩进父项时未选中的子项会被重挂到新组，
//   它们也属于受影响组（否则 1 / 3 / 4 跳号）。marker 宽度变化时后代缩进按 docs/specs/lists.md L9
//   在同一事务内同步。
// 6. **单次 dispatch**：多行编辑是一个 changeset，一次 undo 全还原；命令不重设选区。
// 7. **父项联动**（change fix-parent-child-list-indent-nov30）：项首行的父项（最近祖先列表项）marker
//   行也在行集内时，目标列 = 父项移动后的内容列（marker 列 + 实际位移 + 内容列宽）；凸排跟随父项
//   的实际位移，父项位移 0（顶层父项 / 父项自身也是未选中的家族首项）时子项不单独凸排。这是
//   「没有上一同级项 MUST NOT 写」的有界例外，不是「全选区统一步长」——不许拿 head 的步长套别的行。

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTree } from "@codemirror/language";
import { history, undo } from "@codemirror/commands";
import { listIndentChange } from "../../src/list-indent.ts";
import type { ListIndentDirection } from "../../src/list-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

/** 真 EditorState + 真 markdown 解析器，光标落在第 `line` 行第 `column` 列。 */
function caret(doc: string, line: number, column = 0): EditorState {
  const base = completeTree(EditorState.create({ doc, extensions: MD }));
  const target = base.doc.line(line);
  return base.update({ selection: EditorSelection.cursor(Math.min(target.from + column, target.to)) }).state;
}

/** 真 EditorState + 真 markdown 解析器，选区从 `fromLine:fromColumn` 到 `toLine:toColumn`。 */
function selection(doc: string, fromLine: number, fromColumn: number, toLine: number, toColumn: number): EditorState {
  const base = completeTree(EditorState.create({ doc, extensions: MD }));
  const from = base.doc.line(fromLine);
  const to = base.doc.line(toLine);
  return base.update({
    selection: EditorSelection.range(
      Math.min(from.from + fromColumn, from.to),
      Math.min(to.from + toColumn, to.to),
    ),
  }).state;
}

/** 真 EditorState + 真 markdown 解析器，多 range 选区（每项 `[fromLine, fromColumn, toLine, toColumn]`）。
 *  当前产品入口只有单 range（`allowMultipleSelections` 未开），本 helper 只用于钉「行集 = 全部
 *  range 的并集」这一实现口径——父项联动用例里「父项 + 非首子项」的选区形态需要它。 */
function multiSelection(doc: string, ranges: [number, number, number, number][]): EditorState {
  const base = completeTree(
    EditorState.create({ doc, extensions: [...MD, EditorState.allowMultipleSelections.of(true)] }),
  );
  const at = (lineNo: number, column: number): number => {
    const line = base.doc.line(lineNo);
    return Math.min(line.from + column, line.to);
  };
  return base.update({
    selection: EditorSelection.create(
      ranges.map(([fromLine, fromColumn, toLine, toColumn]) =>
        EditorSelection.range(at(fromLine, fromColumn), at(toLine, toColumn)),
      ),
    ),
  }).state;
}

/** 一次按键后的文档全文；无操作（不 dispatch）时返回 null——与「动完正好等于原样」区分开。 */
function shifted(state: EditorState, dir: ListIndentDirection): string | null {
  const edit = listIndentChange(state, dir);
  if (edit === null) return null;
  return state.update({ changes: edit.changes }).state.doc.toString();
}

/** changeset 里实际 change 的条数（`ChangeSet.length` 是文档长度，不是条数）。 */
function changeCount(changes: ChangeSet): number {
  let count = 0;
  changes.iterChanges(() => {
    count += 1;
  }, true);
  return count;
}

/** 断言一次按键的产物（`null` 期望写在这里，省得每条用例都判 no-op）。 */
function moved(state: EditorState, dir: ListIndentDirection, expected: string | null, label: string): void {
  assert.equal(shifted(state, dir), expected, `${label} 按 ${dir}`);
}

/** 每行列表项的结构深度向量（`ListItem` 的祖先 `ListItem` 个数；非列表行 / 空行记 -1），行序与
 *  文档一致、末尾换行产生的空尾行不进向量。与逐字节期望配对使用：空白对了但归属错了（父子被
 *  压平成兄弟）必须判红。oracle 走**重新解析**的 lezer 树，不复用实现里的列算法。 */
function listDepths(doc: string): number[] {
  const state = completeTree(EditorState.create({ doc, extensions: MD }));
  const byLine = new Map<number, number>();
  syntaxTree(state).iterate({
    enter: (ref) => {
      if (ref.name !== "ListItem") return;
      let depth = 0;
      for (let parent = ref.node.parent; parent; parent = parent.parent) {
        if (parent.name === "ListItem") depth++;
      }
      byLine.set(state.doc.lineAt(ref.from).number, depth);
    },
  });
  const lineCount = doc.endsWith("\n") ? state.doc.lines - 1 : state.doc.lines;
  const out: number[] = [];
  for (let n = 1; n <= lineCount; n++) out.push(byLine.get(n) ?? -1);
  return out;
}

/** 断言一次按键的产物：逐字节全文 + 每行列表项的嵌套深度向量（父项联动的主判据——同一份空白
 *  若把子项落成父项的同级项，逐字节期望与深度向量至少一条必红）。 */
function movedShape(
  state: EditorState,
  dir: ListIndentDirection,
  expected: string,
  expectedDepths: number[],
  label: string,
): void {
  const result = shifted(state, dir);
  assert.equal(result, expected, `${label} 按 ${dir}`);
  assert.ok(result !== null, `${label} 按 ${dir} 应有非空产物（不能让 no-op 混过深度比较）`);
  assert.deepEqual(listDepths(result), expectedDepths, `${label} 按 ${dir} 后的结构深度`);
}

// ---------------------------------------------------------------------------
// 单行：只动该行，不带子树
// ---------------------------------------------------------------------------

test("TAB：只缩进光标所在行，未选中的续行 / 子项逐字节不动", () => {
  const doc = "- a\n- b\n  - b1\n";
  moved(caret(doc, 2, 2), "indent", "- a\n  - b\n  - b1\n", "光标在 b 行（b1 未选中）");
  // 续行也不被「顺手」带走：光标在项首行时只动首行
  moved(caret("- a\n  cont\n- b\n", 3, 0), "indent", "- a\n  cont\n  - b\n", "光标在 b 行（a 的续行未选中）");
  // 续行自身被选中时按内容列宽处理，不碰所属项首行
  moved(caret("- a\n  cont\n- b\n", 2, 3), "indent", "- a\n    cont\n- b\n", "光标在续行");
});

test("SHIFT+TAB：只凸排光标所在行，未选中的子项逐字节不动", () => {
  const doc = "- a\n  - b\n    - c\n";
  moved(caret(doc, 2, 3), "outdent", "- a\n- b\n    - c\n", "光标在 b 行（c 未选中）");
  // 续行按自身内容列宽收缩：`  cont` 再删一层成为顶层 lazy continuation
  moved(caret("- a\n  cont\n", 2, 3), "outdent", "- a\ncont\n", "光标在续行");
});

test("SHIFT+TAB：多缩进的项一次回到祖先层（按结构目标，不是机械减固定值）", () => {
  moved(caret("- a\n    - b\n", 2, 5), "outdent", "- a\n- b\n", "b 多缩了 2 格");
  moved(caret("9. a\n10. b\n   2. c\n", 3, 4), "outdent", "9. a\n10. b\n2. c\n", "3 空格在 `10.` 下不构成嵌套：c 是顶层兄弟项");
});

test("TAB：有序列表按上一同级项的内容列取步长，新子列表从 1 起", () => {
  moved(caret("1. x\n2. y\n", 2, 0), "indent", "1. x\n   1. y\n", "`1. ` 的内容列 = 3");
  moved(caret("9. a\n10. b\n2. c\n", 3, 0), "indent", "9. a\n10. b\n    1. c\n", "`10. ` 之下要 4 空格");
  moved(caret("1) a\n2) b\n", 2, 0), "indent", "1) a\n   1) b\n", "`)` 分隔符同样只动数字段");
  // 续行按所属项的内容列宽（`1. ` = 3），不按 2
  moved(caret("1. a\n   cont\n", 2, 4), "indent", "1. a\n      cont\n", "有序项续行");
  moved(caret("1. a\n      cont\n", 2, 7), "outdent", "1. a\n   cont\n", "有序项续行凸排");
});

// ---------------------------------------------------------------------------
// 首项 / 顶层：无嵌套目标
// ---------------------------------------------------------------------------

test("首项 TAB 无操作；首项续行与多行选区里的其余行照常", () => {
  moved(caret("- a\n- b\n", 1, 2), "indent", null, "第一项无上一同级项");
  moved(caret("1. a\n2. b\n", 1, 3), "indent", null, "有序列表第一项");
  moved(selection("- a\n- b\n", 1, 0, 2, 3), "indent", "- a\n  - b\n", "选中两项：首项不动，b 并入 a");
  // 嵌套层的首项：TAB 无操作；SHIFT+TAB 按祖先层正常凸排
  moved(caret("- a\n  - b\n", 2, 3), "indent", null, "子列表第一项");
  moved(caret("- a\n  - b\n", 2, 3), "outdent", "- a\n- b\n", "子列表第一项凸排");
});

test("顶层 SHIFT+TAB 无操作；多余的行首空白顺带抹平", () => {
  moved(caret("- a\n- b\n", 1, 2), "outdent", null, "顶层项无空白可减");
  moved(caret("  - a\n", 1, 4), "outdent", "- a\n", "解析上仍是顶层项：抹平多余空白");
});

test("任务标记与 `*` 标记不改写：只动行首空白", () => {
  moved(caret("- [ ] a\n- [x] b\n", 2, 7), "indent", "- [ ] a\n  - [x] b\n", "任务标记缩进");
  moved(caret("- [ ] a\n  - [x] b\n", 2, 9), "outdent", "- [ ] a\n- [x] b\n", "任务标记凸排");
  moved(caret("* a\n* b\n", 2, 2), "indent", "* a\n  * b\n", "`*` 标记不换写");
  moved(caret("* a\n  * b\n", 2, 4), "outdent", "* a\n* b\n", "`*` 标记凸排");
});

test("无操作：非列表行、空行、代码块内、引用正文", () => {
  moved(caret("para\n\n- a\n", 1, 2), "indent", null, "段落");
  moved(caret("para\n\n- a\n", 1, 2), "outdent", null, "段落");
  moved(caret("# 标题\n\n- a\n", 1, 2), "indent", null, "标题");
  moved(caret("- a\n\n- b\n", 2, 0), "indent", null, "空行");
  moved(caret("```\n- a\n```\n", 2, 2), "indent", null, "围栏代码块内");
  moved(caret("> 引用段落\n", 1, 3), "indent", null, "引用内但不是列表");
  // 列表项内的围栏代码块同样不写（禁区优先于列表归属）
  moved(caret("- a\n  ```\n  code\n  ```\n", 3, 3), "indent", null, "列表项内的代码块");
});

// ---------------------------------------------------------------------------
// 引用前缀
// ---------------------------------------------------------------------------

test("引用内列表：插入 / 删除点在最内层 `>` 与其分隔空白之后", () => {
  moved(caret("> - a\n> - b\n", 2, 4), "indent", "> - a\n>   - b\n", "单层引用");
  moved(caret("> - a\n>   - b\n", 2, 6), "outdent", "> - a\n> - b\n", "单层引用凸排");
  moved(caret("> > - a\n> > - b\n", 2, 6), "indent", "> > - a\n> >   - b\n", "嵌套引用");
  moved(caret("> > - a\n> >   - b\n", 2, 8), "outdent", "> > - a\n> > - b\n", "嵌套引用凸排");
  // 引用行本身（`>` 与其后一个分隔空格）不可删
  moved(caret("> - a\n", 1, 4), "outdent", null, "该层已是顶层");
  // 单个 `> - a` 是该列表的首项：TAB 无操作（与正文首项同判，P1 的钉子）
  moved(caret("> - a\n", 1, 4), "indent", null, "引用内单首项");
});

// ---------------------------------------------------------------------------
// 多行选区：逐行处理，未选行不动
// ---------------------------------------------------------------------------

test("多行选区 SHIFT+TAB：正向逐行凸排，未选中的首行与子项不动", () => {
  const doc = "- a\n  - b\n    - c\n  - d\n";
  moved(selection(doc, 2, 0, 4, 5), "outdent", "- a\n- b\n  - c\n- d\n", "第 2–4 行正向");
});

test("多行选区 SHIFT+TAB：反向选区得到同一结果", () => {
  const doc = "- a\n  - b\n    - c\n  - d\n";
  moved(selection(doc, 4, 5, 2, 0), "outdent", "- a\n- b\n  - c\n- d\n", "第 4→2 行反向");
});

test("选区尾落在行首不计入：终点那一行不动", () => {
  const doc = "- a\n  - b\n    - c\n  - d\n";
  moved(selection(doc, 2, 0, 4, 0), "outdent", "- a\n- b\n  - c\n  - d\n", "到第 4 行行首为止");
});

test("多行选区 TAB：块内各行按各自结构步长缩进，新子列表按位置编号", () => {
  moved(selection("- a\n- b\n- c\n", 2, 0, 3, 3), "indent", "- a\n  - b\n  - c\n", "b / c 并入 a");
  moved(selection("1. a\n2. b\n3. c\n", 2, 0, 3, 3), "indent", "1. a\n   1. b\n   2. c\n", "有序列表各自 3 空格");
  // 有序块 TAB 后 SHIFT+TAB 逐字节回到原样（编号 1/2 凸排回顶层后接回 2/3，再回原样）
  const indented = "1. a\n   1. b\n   2. c\n";
  moved(selection(indented, 2, 0, 3, 3), "outdent", "1. a\n2. b\n3. c\n", "有序块往返");
});

// ---------------------------------------------------------------------------
// 父项联动：父项 marker 行在行集内时，子项落到父项移动后的内容列
//（change fix-parent-child-list-indent-nov30；逐字节期望 + 结构深度向量成对判）
// ---------------------------------------------------------------------------

test("TAB：父项与全部子项同选时整族右移，父子层级不变、未选中的首行不动", () => {
  movedShape(
    selection("- a\n- b\n  - b1\n  - b2\n", 2, 0, 4, 6),
    "indent",
    "- a\n  - b\n    - b1\n    - b2\n",
    [0, 1, 2, 2],
    "bullet 家族 b / b1 / b2",
  );
  // 首项 a 也在行集内但自身无位移（记 0）不妨碍后续两行：b 仍按上一同级项右移，b1 跟随 b
  movedShape(
    selection("- a\n- b\n  - b1\n", 1, 0, 3, 7),
    "indent",
    "- a\n  - b\n    - b1\n",
    [0, 1, 2],
    "首项 + 父项 + 子项全选",
  );
});

test("TAB：父子 marker 宽度不同时子项落到父项移动后的内容列，父项按新组重排", () => {
  // `10. ` 的内容列宽 4：父项右移 3 格后内容列落在 7；子项从 4 直接落到 7（不是再叠一层）。
  // 父项并入 a 的新子列表后编号 10 → 1，marker 变窄 1 列，子项按 L9 同步左移 1 格到 6。
  movedShape(
    selection("9. a\n10. b\n    - b1\n", 2, 0, 3, 8),
    "indent",
    "9. a\n   1. b\n      - b1\n",
    [0, 1, 2],
    "`10.` 父项 + `- ` 子项",
  );
  // 有序父项 + 有序子项：父项内容列 3，右移后 6；子项从 3 落到 6。子项所在子组不受影响，
  // 源码编号保持字面值（重复 1 是原组的既有写法）。
  movedShape(
    selection("1. a\n2. b\n   1. b1\n   1. b2\n", 2, 0, 4, 8),
    "indent",
    "1. a\n   1. b\n      1. b1\n      1. b2\n",
    [0, 1, 2, 2],
    "有序家族",
  );
});

test("TAB：从非首子项开始的选区也跟随父项；未选中子项不跟随位移，但随 marker 宽度平移", () => {
  // 多 range：父项 b 与 b2 / b3（b1 未选中）。钉的是「行集 = 全部 range 的并集 + 父项联动
  // 只认行集里的父项 marker 行」——b2 / b3 都落到 b 移动后的内容列，不在前一项上再叠一层。
  movedShape(
    multiSelection("- a\n- b\n  - b1\n  - b2\n  - b3\n", [
      [2, 0, 2, 3],
      [4, 0, 5, 4],
    ]),
    "indent",
    "- a\n  - b\n  - b1\n    - b2\n    - b3\n",
    [0, 1, 1, 2, 2],
    "父项 + 非首子项 b2 / b3",
  );
  // 判别夹具（bullet 家族天然不判别：b1 的旧内容列 4 恰等于父项移动后的新内容列）：
  // `10. ` 父项移动后内容列 7，未选中 b1 的旧内容列只有 6——跟随父项得 7、跟随旧 b1 得 6。
  // b 并入 a 的新子列表后编号 10 → 1（宽度 −1），b1 未选中、不跟随父项位移，但按 L9 随
  // marker 宽度左移 1 格（4 → 3）；b2 / b3 跟随父项到 7，再随宽度到 6。
  movedShape(
    multiSelection("9. a\n10. b\n    - b1\n    - b2\n    - b3\n", [
      [2, 0, 2, 3],
      [4, 0, 5, 4],
    ]),
    "indent",
    "9. a\n   1. b\n   - b1\n      - b2\n      - b3\n",
    [0, 1, 1, 2, 2],
    "混合宽度 + 非首子项",
  );
});

test("TAB：反向选区的父子联动结果与正向逐字节相同", () => {
  const doc = "- a\n- b\n  - b1\n  - b2\n";
  movedShape(
    selection(doc, 4, 6, 2, 0),
    "indent",
    "- a\n  - b\n    - b1\n    - b2\n",
    [0, 1, 2, 2],
    "反向选区（anchor 在下）",
  );
});

test("TAB：引用内的父项与子项同选，两层都只在最内层 `>` 之后加空格", () => {
  movedShape(
    selection("> - a\n> - b\n>   - b1\n", 2, 0, 3, 8),
    "indent",
    "> - a\n>   - b\n>     - b1\n",
    [0, 1, 2],
    "引用内父子",
  );
});

test("TAB：三层嵌套逐层跟随父项", () => {
  movedShape(
    selection("- a\n- b\n  - b1\n    - b11\n", 2, 0, 4, 9),
    "indent",
    "- a\n  - b\n    - b1\n      - b11\n",
    [0, 1, 2, 3],
    "三层父子",
  );
});

test("SHIFT+TAB：父子同选时整族按父项的实际位移左移（含 `10.` 宽度）", () => {
  // 规范形态（均匀宽度、正常嵌套）：父项旧 marker 列恰等于「祖先 marker + 内容列宽」，旧规则与
  // 父项联动在这个形态上同果——本组判别夹具在下方两条（过缩进 / 混合宽度）。
  movedShape(
    selection("- a\n  - b\n    - b1\n", 2, 0, 3, 8),
    "outdent",
    "- a\n- b\n  - b1\n",
    [0, 0, 1],
    "bullet 家族凸排",
  );
  // 判别夹具：父项多缩了 2 格。父项实际位移 −4，子项跟随到「位移后的内容列」2；旧规则按父项
  // 旧 marker 列 4 只删 4 格、把子项留在 4——「先缩进再凸排」也不互逆。
  movedShape(
    selection("- a\n    - b\n        - b1\n", 2, 0, 3, 12),
    "outdent",
    "- a\n- b\n  - b1\n",
    [0, 0, 1],
    "过缩进家族凸排",
  );
  movedShape(
    selection("1. a\n   10. b\n       - c\n", 2, 0, 3, 11),
    "outdent",
    "1. a\n2. b\n   - c\n",
    [0, 0, 1],
    "有序 / 无序混合凸排",
  );
});

test("缩进与凸排互逆：`10.` 宽父项 + 子项先 TAB 再 SHIFT+TAB 逐字节回到原样", () => {
  const doc = "9. a\n10. b\n    - b1\n";
  const indented = "9. a\n   1. b\n      - b1\n";
  movedShape(selection(doc, 2, 0, 3, 8), "indent", indented, [0, 1, 2], "互逆：先缩进");
  movedShape(selection(indented, 2, 0, 3, 9), "outdent", doc, [0, 0, 1], "互逆：再凸排");
});

test("父项未选中时首子项 TAB 仍无操作", () => {
  moved(caret("- a\n- b\n  - b1\n", 3, 4), "indent", null, "父项 b 的 marker 行不在行集内");
  // 区分度对照：把父项 b 的 marker 行也纳入行集，同一形态立刻有非空产物（上一条不是恒真）
  assert.ok(
    listIndentChange(selection("- a\n- b\n  - b1\n", 2, 0, 3, 6), "indent") !== null,
    "父项在行集内时同一形态必须可写（证明上一条 no-op 的区分度）",
  );
});

test("父项没有可动位移时子项不单独凸排 / 缩进", () => {
  // 顶层父项 SHIFT+TAB 无目标：子项跟随 0 位移，整族 no-op——MUST NOT 把子项单独凸到顶层
  moved(selection("- a\n  - b\n", 1, 0, 2, 4), "outdent", null, "顶层父项 + 子项凸排");
  moved(selection("- a\n  - b\n    - c\n", 1, 0, 3, 6), "outdent", null, "三层全选凸排");
  // 家族首项（无上一同级项）TAB：子项跟随 0 位移，同样不凭空写空白
  moved(selection("- a\n  - b\n", 1, 0, 2, 4), "indent", null, "家族首项 + 子项缩进");
  // 引用内同理：`> - a` 已是引用层首项、可删空白为 0 ⇒ 子项跟随 0 位移，整族 no-op
  moved(selection("> - a\n>   - b\n", 1, 0, 2, 7), "outdent", null, "引用内顶层父项 + 子项凸排");
  // 区分度对照：同一引用列表里父项确有可凸层时，命令必须可写（证明上一条不是恒真）
  assert.ok(
    listIndentChange(selection("> - a\n>   - b\n>     - c\n", 2, 0, 3, 9), "outdent") !== null,
    "引用内父项可凸时同一命令必须可写（上一条 no-op 的区分度）",
  );
});

test("父项零位移时过缩进子项及后代整条不动（含引用 / 反向 / 互逆）", () => {
  // 合同：父项本次实际位移为 0 时，子项目标列 = 它当前所在的列——不是父项内容列。
  // 子项比父内容列多缩进时同样不动（MUST NOT 被单独收敛/凸排），这正是 K3 P2-1 的反例。
  moved(selection("- a\n    - b\n", 1, 0, 2, 7), "outdent", null, "过缩进子项凸排");
  moved(selection("- a\n    - b\n", 1, 0, 2, 7), "indent", null, "过缩进子项缩进");
  // 反向选区：同一行集、同一结果（anchor 方向不影响）
  moved(selection("- a\n    - b\n", 2, 7, 1, 0), "outdent", null, "反向选区");
  // 多层：0 位移逐层传递，后代同样整条不动
  moved(selection("- a\n    - b\n        - c\n", 1, 0, 3, 11), "outdent", null, "三层过缩进");
  // 引用前缀内同理：`> - a` 可删空白为 0，过缩进子项不单独收敛到 `> ` 之后的内容列
  moved(selection("> - a\n>     - b\n", 1, 0, 2, 9), "outdent", null, "引用内过缩进子项");
  // 互逆：两个方向都 no-op，文档逐字节不变（先 TAB 再 SHIFT+TAB 不制造位移）
  moved(selection("- a\n    - b\n", 1, 0, 2, 7), "indent", null, "互逆第一步（TAB）");
  moved(selection("- a\n    - b\n", 1, 0, 2, 7), "outdent", null, "互逆第二步（SHIFT+TAB）");
  // 对照：父项确有可凸层时，过缩进子项照常跟随父项的实际位移（证明上组不是恒真）
  movedShape(
    selection("- z\n  - a\n      - b\n", 2, 0, 3, 9),
    "outdent",
    "- z\n- a\n  - b\n",
    [0, 0, 1],
    "父项可凸的过缩进子项",
  );
});

test("单次 dispatch：整族父项 + 子项编辑一次 undo 还原全部被触及行", () => {
  const doc = "- a\n- b\n  - b1\n  - b2\n";
  const base = completeTree(EditorState.create({ doc, extensions: [...MD, history()] }));
  let state = base.update({
    selection: EditorSelection.range(base.doc.line(2).from, base.doc.line(4).to),
  }).state;
  const edit = listIndentChange(state, "indent");
  assert.ok(edit !== null);
  assert.equal(changeCount(edit.changes), 3, "父项 + 两个子项 ⇒ 三条行首空白 change");
  state = state.update({ changes: edit.changes, userEvent: "input.indent" }).state;
  assert.equal(state.doc.toString(), "- a\n  - b\n    - b1\n    - b2\n");
  const target = { state, dispatch: (tr: { state: EditorState }) => { state = tr.state; } };
  undo(target);
  assert.equal(state.doc.toString(), doc, "一次 undo 应还原整族编辑");
});

test("用户截图形态：6 行嵌套选区逐行凸排，首行与未选中的子项不受牵连", () => {
  const doc = [
    "- alpha",
    "  - bravo",
    "    - charlie",
    "    - delta",
    "  - echo",
    "  - foxtrot",
    "    - golf",
    "  - hotel",
    "- india",
    "",
  ].join("\n");
  // 选第 3–8 行（charlie … hotel，共 6 行）；第 1 / 2 / 9 行未选中
  const expected = [
    "- alpha",
    "  - bravo",
    "  - charlie",
    "  - delta",
    "- echo",
    "- foxtrot",
    "  - golf",
    "- hotel",
    "- india",
    "",
  ].join("\n");
  moved(selection(doc, 3, 0, 8, 8), "outdent", expected, "6 行选区");
});

test("混合列表 / 非列表选区：只处理列表行", () => {
  moved(selection("para\n- a\n- b\n", 1, 0, 3, 3), "indent", "para\n- a\n  - b\n", "段落不写、首项不动");
  // 区分度：head 在段落行（反向选区）。旧 head 模型会因「head 不在列表项内」整体 no-op。
  moved(selection("para\n- a\n- b\n", 3, 3, 1, 0), "indent", "para\n- a\n  - b\n", "head 在段落行也处理列表行");
  // 选区把代码块行也包进来：代码块行跳过，列表行照常
  const doc = "- a\n- b\n\n```\ncode\n```\n- c\n";
  moved(selection(doc, 2, 0, 5, 4), "indent", "- a\n  - b\n\n```\ncode\n```\n- c\n", "代码块行跳过");
});

test("禁区优先于列表归属：列表项内的表格行 / 缩进代码块行不写", () => {
  // 表格在列表项内（真 lezer：TableDelimiter < Table < ListItem）
  const table = "- a\n- b\n  | h1 | h2 |\n  | -- | -- |\n  | v1 | v2 |\n";
  moved(caret(table, 4, 4), "indent", null, "表格行单独");
  moved(selection(table, 2, 0, 4, 3), "indent", "- a\n  - b\n  | h1 | h2 |\n  | -- | -- |\n  | v1 | v2 |\n", "选区含表格行：只缩 b");
  // 缩进代码块在列表项内（CodeText < CodeBlock < ListItem）
  const code = "- a\n- b\n\n      code line\n";
  moved(caret(code, 4, 7), "indent", null, "缩进代码块行单独");
  moved(selection(code, 2, 0, 4, 7), "indent", "- a\n  - b\n\n      code line\n", "选区含代码块行：只缩 b");
  // 块级 HTML 在树里是 CommentBlock / HTMLBlock，内容再包一层内嵌 Document；
  // listItemForLine 向上遍历先停在内嵌 Document ⇒ 不写。HTMLBlock 仍与 lists.ts / block-geometry.ts 同口径。
  const html = "- a\n- b\n  <!-- c -->\n";
  moved(caret(html, 3, 4), "indent", null, "列表项内的 HTML 注释行");
});

test("纯空白行不写：空行不产生行尾空格", () => {
  const doc = "- a\n- b\n\n- c\n";
  moved(selection(doc, 2, 0, 4, 3), "indent", "- a\n  - b\n\n  - c\n", "空行保持空");
  assert.ok(!listIndentChange(caret("- a\n  \n- b\n", 2, 0), "indent"), "纯空白行本身不产生编辑");
});

test("单行内的部分选区：只处理该行", () => {
  const doc = "- a\n- b\n  - b1\n";
  moved(selection(doc, 2, 1, 2, 3), "indent", "- a\n  - b\n  - b1\n", "只选了 b");
});

// ---------------------------------------------------------------------------
// 多 range / 单次 dispatch / 选区映射
// ---------------------------------------------------------------------------

test("多 range：并集去重，同一行的多个 range 只缩进一次", () => {
  const doc = "- a\n- b\n- c\n- d\n";
  // 多选在 CM 里默认被折叠成 main range（`allowMultipleSelections` 未开）；本用例显式打开它，
  // 钉住「命令按全部 range 展开行集」这一实现口径（当前产品入口只有单 range，属防御性覆盖）。
  const base = completeTree(
    EditorState.create({ doc, extensions: [...MD, EditorState.allowMultipleSelections.of(true)] }),
  );
  const b = base.doc.line(2);
  const d = base.doc.line(4);
  const state = base.update({
    selection: EditorSelection.create([
      EditorSelection.cursor(b.from + 1),
      EditorSelection.cursor(b.from + 3), // 与上一条同一行：行集并集必须去重
      EditorSelection.cursor(d.from + 2),
    ]),
  }).state;
  const edit = listIndentChange(state, "indent");
  assert.ok(edit !== null);
  assert.equal(changeCount(edit.changes), 2, "两个不同行 ⇒ 两条 change；同一行的第三个 range 不得重复插入");
  assert.equal(shifted(state, "indent"), "- a\n  - b\n- c\n  - d\n");
});

test("单次 dispatch：一次 undo 还原整次多行编辑（含所有被触及行）", () => {
  const doc = "- a\n- b\n- c\n- d\n";
  const base = completeTree(EditorState.create({ doc, extensions: [...MD, history()] }));
  let state = base.update({
    selection: EditorSelection.range(base.doc.line(2).from, base.doc.line(4).to),
  }).state;
  const edit = listIndentChange(state, "indent");
  assert.ok(edit !== null);
  state = state.update({ changes: edit.changes, userEvent: "input.indent" }).state;
  assert.equal(state.doc.toString(), "- a\n  - b\n  - c\n  - d\n");
  const target = { state, dispatch: (tr: { state: EditorState }) => { state = tr.state; } };
  undo(target);
  assert.equal(state.doc.toString(), doc, "一次 undo 应还原整次编辑");
});

test("选区与 caret 按 change mapping 平移，命令不重设选区", () => {
  const doc = "- a\n- b\n- c\n";
  const base = completeTree(EditorState.create({ doc, extensions: MD }));
  const line2 = base.doc.line(2);
  const state = base.update({ selection: EditorSelection.cursor(line2.from + 2) }).state;
  const edit = listIndentChange(state, "indent");
  assert.ok(edit !== null);
  const next = state.update({ changes: edit.changes }).state;
  // 插入发生在光标之前：光标随映射右移，仍在 b 行内
  assert.equal(next.doc.lineAt(next.selection.main.head).number, 2);
  assert.equal(next.selection.main.head, line2.from + 4, "光标应随行首插入的 2 空格右移");

  // 非空选区：anchor / head 都随 change mapping 平移，方向保持（命令不重设选区）。
  const block = "- a\n  - b\n  - c\n";
  const nested = completeTree(EditorState.create({ doc: block, extensions: MD }));
  const forward = nested.update({
    selection: EditorSelection.range(nested.doc.line(2).from, nested.doc.line(3).to),
  }).state;
  const forwardEdit = listIndentChange(forward, "outdent");
  assert.ok(forwardEdit !== null);
  const afterForward = forward.update({ changes: forwardEdit.changes }).state;
  assert.equal(afterForward.doc.toString(), "- a\n- b\n- c\n");
  assert.equal(afterForward.selection.main.anchor, afterForward.doc.line(2).from, "正向 anchor 映射到 b 行行首");
  assert.equal(afterForward.selection.main.head, afterForward.doc.line(3).to, "正向 head 映射到 c 行行尾");
  assert.ok(afterForward.selection.main.anchor < afterForward.selection.main.head, "正向选择方向保持");

  const reverse = nested.update({
    selection: EditorSelection.range(nested.doc.line(3).to, nested.doc.line(2).from),
  }).state;
  const reverseEdit = listIndentChange(reverse, "outdent");
  assert.ok(reverseEdit !== null);
  const afterReverse = reverse.update({ changes: reverseEdit.changes }).state;
  assert.equal(afterReverse.doc.toString(), "- a\n- b\n- c\n");
  assert.equal(afterReverse.selection.main.anchor, afterReverse.doc.line(3).to, "反向 anchor 映射到 c 行行尾");
  assert.equal(afterReverse.selection.main.head, afterReverse.doc.line(2).from, "反向 head 映射到 b 行行首");
  assert.ok(afterReverse.selection.main.anchor > afterReverse.selection.main.head, "反向选择方向保持");
});

// ---------------------------------------------------------------------------
// 有序编号重排（change renumber-list-on-indent-dec03）
// 判据：逐字节全文 + 结构深度向量；start 保留 / 新建子列表 1 起 / 受影响组连续。
// ---------------------------------------------------------------------------

const MAIN_ORDERED = "1. a\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h\n";
const MAIN_ORDERED_INDENTED = "1. a\n2. b\n   1. c\n   2. d\n3. e\n4. f\n5. g\n6. h\n";

test("主例：顶层 1–8 选中 3–4 行 TAB —— 新子列表 1/2，顶层剩余项连续前移", () => {
  movedShape(
    selection(MAIN_ORDERED, 3, 0, 4, 3),
    "indent",
    MAIN_ORDERED_INDENTED,
    [0, 0, 1, 1, 0, 0, 0, 0],
    "主例 8 行",
  );
  // 单行形态：只缩进 3. c，子列表 1，顶层 d..h 前移为 3..7
  movedShape(
    selection(MAIN_ORDERED, 3, 0, 3, 3),
    "indent",
    "1. a\n2. b\n   1. c\n3. d\n4. e\n5. f\n6. g\n7. h\n",
    [0, 0, 1, 0, 0, 0, 0, 0],
    "主例单行",
  );
});

test("反向选区得到同一重排结果", () => {
  movedShape(
    selection(MAIN_ORDERED, 4, 3, 3, 0),
    "indent",
    MAIN_ORDERED_INDENTED,
    [0, 0, 1, 1, 0, 0, 0, 0],
    "主例反向选区",
  );
});

test("并入既有子列表：保留该组 start（1 起与非 1 起都保留）", () => {
  movedShape(
    selection("1. a\n   1. x\n   2. y\n2. b\n", 4, 0, 4, 3),
    "indent",
    "1. a\n   1. x\n   2. y\n   3. b\n",
    [0, 1, 1, 1],
    "并入 start 1 的子组",
  );
  movedShape(
    selection("1. a\n   3. x\n   4. y\n2. b\n", 4, 0, 4, 3),
    "indent",
    "1. a\n   3. x\n   4. y\n   5. b\n",
    [0, 1, 1, 1],
    "并入 start 3 的子组",
  );
});

test("顶层 start>1 保留；新子列表仍从 1 起", () => {
  movedShape(
    selection("5. a\n6. b\n7. c\n", 2, 0, 2, 3),
    "indent",
    "5. a\n   1. b\n6. c\n",
    [0, 1, 0],
    "顶层 start 5",
  );
});

test("受影响组的重复 1 规范化为连续序号；未受影响组不动", () => {
  movedShape(
    selection("1. a\n1. b\n1. c\n", 2, 0, 2, 3),
    "indent",
    "1. a\n   1. b\n2. c\n",
    [0, 1, 0],
    "重复 1",
  );
});

test("混合 ul / ol：只重排 ordered 组，bullet 组逐字节不动", () => {
  movedShape(
    selection("- a\n- b\n1. c\n2. d\n3. e\n", 4, 0, 5, 3),
    "indent",
    "- a\n- b\n1. c\n   1. d\n   2. e\n",
    [0, 0, 0, 1, 1],
    "bullet 组 + ordered 组",
  );
  // 有序父项缩进时未选中的 bullet 子项留在旧列，成为父项的同级项（行模型不搬子树）
  movedShape(
    selection("1. a\n2. b\n   - c\n", 2, 0, 2, 3),
    "indent",
    "1. a\n   1. b\n   - c\n",
    [0, 1, 1],
    "有序父项 + bullet 子项",
  );
});

test("引用内列表：编号重排只改 marker 数字段，引用前缀不动", () => {
  movedShape(
    selection("> 1. a\n> 2. b\n> 3. c\n> 4. d\n", 3, 0, 4, 5),
    "indent",
    "> 1. a\n> 2. b\n>    1. c\n>    2. d\n",
    [0, 0, 1, 1],
    "引用内编号重排",
  );
});

test("缩进父项时未选中的子项按最终组重排，不留跳号", () => {
  movedShape(
    selection("1. a\n2. b\n   3. c\n   4. d\n", 2, 0, 2, 3),
    "indent",
    "1. a\n   1. b\n   2. c\n   3. d\n",
    [0, 1, 1, 1],
    "未选中子项被重挂",
  );
});

test("SHIFT+TAB：旧组首项离开后由新首项承接组 start", () => {
  movedShape(
    selection("1. a\n   1. x\n   2. y\n2. b\n", 2, 0, 2, 3),
    "outdent",
    "1. a\n2. x\n   1. y\n3. b\n",
    [0, 0, 1, 0],
    "旧组 start 1",
  );
  movedShape(
    selection("1. a\n   7. x\n   8. y\n2. b\n", 2, 0, 2, 3),
    "outdent",
    "1. a\n2. x\n   7. y\n3. b\n",
    [0, 0, 1, 0],
    "旧组 start 7",
  );
});

test("空项是普通组成员：随受影响组重排数字段", () => {
  movedShape(
    selection("1. a\n2. \n3. c\n4. d\n", 3, 0, 4, 3),
    "indent",
    "1. a\n2. \n   1. c\n   2. d\n",
    [0, 0, 1, 1],
    "空项 + 缩进",
  );
});

test("Enter 续行产出的空项 TAB：新子列表首项为 1（Alex 复现形态）", () => {
  movedShape(
    selection("1. a\n2. b\n3. \n", 3, 0, 3, 3),
    "indent",
    "1. a\n2. b\n   1. \n",
    [0, 0, 1],
    "续行空项 3. → 子项 1.",
  );
});

test("未受影响的有序组（含手写非连续编号）逐字节不动", () => {
  movedShape(
    selection("1. a\n2. b\n3. c\n\npara\n\n7. x\n9. y\n", 2, 0, 2, 3),
    "indent",
    "1. a\n   1. b\n2. c\n\npara\n\n7. x\n9. y\n",
    [0, 1, 0, -1, -1, -1, 0, 0],
    "第二组不动",
  );
});

test("标记宽度变化：unmoved 项 9→10 的后代同一事务内右移 1 列", () => {
  movedShape(
    selection("1. a\n   5. x\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h\n9. i\n    - child\n10. j\n", 2, 0, 2, 3),
    "outdent",
    "1. a\n2. x\n3. b\n4. c\n5. d\n6. e\n7. f\n8. g\n9. h\n10. i\n     - child\n11. j\n",
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
    "9→10 后代 +1",
  );
});

test("标记宽度变化：unmoved 项 10→9 的后代同一事务内左移 1 列", () => {
  movedShape(
    selection("1. a\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h\n9. i\n10. j\n    - child\n", 2, 0, 2, 3),
    "indent",
    "1. a\n   1. b\n2. c\n3. d\n4. e\n5. f\n6. g\n7. h\n8. i\n9. j\n   - child\n",
    [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    "10→9 后代 -1",
  );
});

test("标记宽度变化 + tab 缩进：正向追加空格，不改变既有 tab 停位", () => {
  movedShape(
    selection("1. a\n   5. x\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h\n9. i\n\t- child\n10. j\n", 2, 0, 2, 3),
    "outdent",
    "1. a\n2. x\n3. b\n4. c\n5. d\n6. e\n7. f\n8. g\n9. h\n10. i\n\t - child\n11. j\n",
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
    "tab 后代 +1",
  );
});

test("缩进 / 凸排与编号重排在同一 changeset：一次 undo 还原全部", () => {
  const base = completeTree(EditorState.create({ doc: MAIN_ORDERED, extensions: [...MD, history()] }));
  let state = base.update({
    selection: EditorSelection.range(base.doc.line(3).from, base.doc.line(4).to),
  }).state;
  const edit = listIndentChange(state, "indent");
  assert.ok(edit !== null);
  state = state.update({ changes: edit.changes, userEvent: "input.indent" }).state;
  assert.equal(state.doc.toString(), MAIN_ORDERED_INDENTED);
  const target = { state, dispatch: (tr: { state: EditorState }) => { state = tr.state; } };
  undo(target);
  assert.equal(state.doc.toString(), MAIN_ORDERED, "一次 undo 应同时还原空白与编号");
});


// ---------------------------------------------------------------------------
// reviewer P1 反例（2026-12-03 verdict CHANGES_REQUESTED）
// ---------------------------------------------------------------------------

test("P1-1 反例 A：移动项多于目标原成员时，start 取目标组首项而不是成员多数", () => {
  // a 下已有子组 [3. x]；b/c/d 三个顶层项缩进并入该子组。成员多数是 b/c/d 的原组（top），
  // 只能按最终组首项 x 的旧组取 start 3 ⇒ x=3 / b=4 / c=5 / d=6。
  movedShape(
    selection("1. a\n   3. x\n2. b\n3. c\n4. d\n", 3, 0, 5, 3),
    "indent",
    "1. a\n   3. x\n   4. b\n   5. c\n   6. d\n",
    [0, 1, 1, 1, 1],
    "P1-1 A：并入既有子组且移动项更多",
  );
});

test("P1-1 反例 B：凸排回祖先组时 start 取祖先组首项而不是被移动项原组", () => {
  // 整个子组 [7/8/9] 一起凸排回顶层；成员多数是原子组，但最终组首项是 a（顶层 start 1）。
  movedShape(
    selection("1. a\n   7. x\n   8. y\n   9. z\n", 2, 0, 4, 3),
    "outdent",
    "1. a\n2. x\n3. y\n4. z\n",
    [0, 0, 0, 0],
    "P1-1 B：整子组凸排回祖先组",
  );
});

test("P1-1 跨类型凸排：新建组保留被移动项的原编号（不回退旧子组 start）", () => {
  // - a 下 ordered 子组 [1. x / 2. y]；y 凸排到 bullet 层成为新 ordered 组的首项，
  // start 取 y 自己的原编号 2（旧子组 start 是 1，不能拿它把 y 压成 1）。
  movedShape(
    selection("- a\n   1. x\n   2. y\n", 3, 0, 3, 3),
    "outdent",
    "- a\n   1. x\n2. y\n",
    [0, 1, 0],
    "P1-1 跨类型凸排",
  );
});

test("P1-2：只缩进父项时，未选中的后代也随 marker 宽度平移", () => {
  // 10. b 缩进到 a 下并重排为 1.（宽度 4→3），未选中的 child 在旧树里是 b 的后代，
  // 按 L9 同一事务左移 1 格：4 → 3。
  movedShape(
    selection("9. a\n10. b\n    - child\n", 2, 0, 2, 3),
    "indent",
    "9. a\n   1. b\n   - child\n",
    [0, 1, 1],
    "P1-2 未选中后代随宽度平移",
  );
});

test("P1-3：围栏代码正文里的 `>` 不是引用前缀，补偿只动真实缩进", () => {
  // i 从 9. 变 10.（宽度 +1），其后代围栏代码块整体右移 1 格；代码正文 `> code` 的 `>`
  // 是 CodeText，MUST NOT 被当作引用前缀、MUST NOT 在 `>` 后插空格。
  movedShape(
    selection(
      "1. a\n   5. x\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h\n9. i\n   ```\n   > code\n   ```\n10. j\n",
      2,
      0,
      2,
      3,
    ),
    "outdent",
    "1. a\n2. x\n3. b\n4. c\n5. d\n6. e\n7. f\n8. g\n9. h\n10. i\n    ```\n    > code\n    ```\n11. j\n",
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, 0],
    "P1-3 围栏 CodeText 里的 >",
  );
});

test("P1-3 补充：引用内的围栏代码正文同样只按真实 Blockquote 层数缩进", () => {
  // 整组在引用内；i 9.→10. 后围栏 +1 格。正文行 `>    > code` 的第一个 > 是引用、第二个 >
  // 是 CodeText；补偿必须落在 4 个缩进空格上，引用前缀与代码正文都逐字节保留。
  movedShape(
    selection(
      "> 1. a\n>    5. x\n> 2. b\n> 3. c\n> 4. d\n> 5. e\n> 6. f\n> 7. g\n> 8. h\n> 9. i\n>    ```\n>    > code\n>    ```\n> 10. j\n",
      2,
      0,
      2,
      3,
    ),
    "outdent",
    "> 1. a\n> 2. x\n> 3. b\n> 4. c\n> 5. d\n> 6. e\n> 7. f\n> 8. g\n> 9. h\n> 10. i\n>     ```\n>     > code\n>     ```\n> 11. j\n",
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, 0],
    "P1-3 引用内围栏 CodeText",
  );
});
