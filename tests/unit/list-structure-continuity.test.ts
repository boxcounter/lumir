// 有序列表 Enter 的结构连续性（change stabilize-list-editing-semantics-dec05；合同
// docs/specs/lists.md 的 L10，spec delta「有序列表 Enter 的结构连续性与稳定终态」）。
//
// 缺陷：`aaaa\n1. |bbbb\n2. c` 的首项正文起点按 Enter，上游把首项拆成空项并重编号；空列表项
// 不能打断紧邻段落，整棵 OrderedList 随之降成 Paragraph。生产命令必须在同一事务里补一个
// 容器感知的必要空行，把结果写成合法 CommonMark。
//
// 本层的判据全部由合同文字给出（不 import 生产期望值、不从生产输出反抄）：
//   - 逐字节文档与选区（每个形态的期望值手写在 CASES 里）；
//   - 用**真 lezer 解析器**独立断言操作后的语义结构：目标 OrderedList 的 item 数、祖先容器
//     链、Blockquote 数量、item 的 ListMark 文本；
//   - 必要空行的精确内容（顶层 / 嵌套为空物理行；有引用祖先时只含外层缩进与引用前缀，
//     无行尾空白）；
//   - 目标列表内部 item 之间不额外插空行（祖先列表 tight→loose 是明示接受代价，不断言祖先
//     tight）；
//   - 一次 Enter = 一个事务、一次 undo 逐字恢复、一次 redo 逐字恢复。
//
// change preserve-list-split-separator-dec05 起，正文起点拆分出的旧空项保留拆分前的分隔
// 空白（`1. ` / `1.\t` / `1.   `），普通形态为 `1. \n2. alpha`；该规则与容器 / 位置无关，
// 且存量无空格空项不被迁移。
//
// 反向必红（证据落 .local/missions/preserve-list-split-separator-dec05/）：
//   - 关掉 `listSplitContinuityChanges`（恒返回 null）后「文档逐字 / 语义结构」断言变红；
//   - 改成总插原始空行（不判 Blockquote 祖先）后引用形态的 Blockquote 数量断言变红；
//   - 把空行与拆分拆成两个事务后一次 undo 的断言变红；
//   - 去掉通用层的旧空项分隔补丁后所有非合法化形态的 `1. ` / tab / 多空白断言变红；
//   - 让通用层与合法化层同时补旧空项分隔（双补丁）后旧空项行出现两段空白，断言变红。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { history, redo, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { enterWithAutoIndent } from "../../src/enter-indent.ts";
import type { EditorMode } from "../../src/bindings/EditorMode.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];
const PARSER = markdown({ base: markdownLanguage, extensions: [GFM] }).language.parser;

interface Shape {
  name: string;
  from: number;
  to: number;
  children: Shape[];
}

type ParseTree = ReturnType<typeof PARSER.parse>;
type TreeNode = ParseTree["topNode"];

function shapeOf(tree: ParseTree): Shape {
  const convert = (node: TreeNode): Shape => {
    const children: Shape[] = [];
    for (let child = node.firstChild; child; child = child.nextSibling) children.push(convert(child));
    return { name: node.name, from: node.from, to: node.to, children };
  };
  return convert(tree.topNode);
}

interface OrderedListFacts {
  list: Shape;
  /** 从文档根到该列表的祖先节点名（不含列表自身）。 */
  ancestors: string[];
  items: Shape[];
  marks: string[];
}

function orderedLists(root: Shape, doc: string): OrderedListFacts[] {
  const out: OrderedListFacts[] = [];
  const visit = (node: Shape, ancestors: string[]): void => {
    if (node.name === "OrderedList") {
      const items = node.children.filter((child) => child.name === "ListItem");
      const marks = items.map((item) => {
        const mark = item.children.find((child) => child.name === "ListMark");
        assert.ok(mark, "ListItem 必须带 ListMark");
        return doc.slice(mark.from, mark.to);
      });
      out.push({ list: node, ancestors: [...ancestors], items, marks });
    }
    for (const child of node.children) visit(child, [...ancestors, node.name]);
  };
  visit(root, []);
  return out;
}

function countNodes(node: Shape, name: string): number {
  return (node.name === name ? 1 : 0) + node.children.reduce((sum, child) => sum + countNodes(child, name), 0);
}

function lineNumberAt(doc: string, pos: number): number {
  let line = 1;
  for (let index = 0; index < Math.min(pos, doc.length); index += 1) if (doc[index] === "\n") line += 1;
  return line;
}

interface PressResult {
  handled: boolean;
  state: EditorState;
  dispatches: number;
}

/** 生产 Enter 命令体的假 view 驱动（真 EditorState + 真 parser + 真 history）。 */
function pressEnterOnState(state: EditorState): PressResult {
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

function pressEnter(doc: string, caret: number): PressResult {
  return pressEnterOnState(
    completeTree(
      EditorState.create({
        doc,
        extensions: [...MD, history()],
        selection: EditorSelection.cursor(caret),
      }),
    ),
  );
}

function undoOnce(state: EditorState): EditorState {
  let next = state;
  undo({ state, dispatch: (tr: Transaction) => { next = tr.state; } });
  return next;
}

function redoOnce(state: EditorState): EditorState {
  let next = state;
  redo({ state, dispatch: (tr: Transaction) => { next = tr.state; } });
  return next;
}

interface Case {
  name: string;
  doc: string;
  caret: (doc: string) => number;
  expected: string;
  expectedCaret: (doc: string) => number;
  /** 目标 OrderedList 的祖先链（从 Document 起，不含列表自身）。 */
  ancestors: string[];
  /** 目标列表 item 的 ListMark 文本。 */
  marks: string[];
  /** 目标列表首行前插入的必要空行原文；null = 该形态不需要插入。 */
  blankLine: string | null;
  /** 目标列表首项的完整源码行（拆分项是首项时含旧空项保留的分隔空白）。 */
  firstItemLine: string;
  /** loose list：目标列表内部本来就有空行（上游 loose 分隔），跳过「内部无空行」检查。 */
  loose?: boolean;
}

const at = (needle: string, offset = 0) => (doc: string): number => {
  const index = doc.indexOf(needle);
  assert.ok(index >= 0, `fixture / 期望文档里找不到 ${JSON.stringify(needle)}`);
  return index + offset;
};

// 输入分布矩阵（高风险组合全覆盖 + 代表 pairwise；不为凑数做全笛卡尔）：
//   位置 × 分隔 × 容器
//   - 顶层：文档首部 / 空行后 × tab / 四空格；段落后 × 单空格 / tab / 四空格；
//     非首项 × 单空格 / tab / 四空格 / 多空格。
//   - 引用：段落后 × 单空格 / tab；非首项 × 单空格 / tab / 多空格；引用前缀 `>\t` × tab。
//   - 嵌套：段落后 × 单空格 / tab。
//   - 引用 × 外层列表：段落后 × 单空格 / tab（B 反例）。
//   - loose list：顶层 / 引用 / 嵌套 × 普通空格（保留上游 `\n\n` / `>\n>` / 缩进空行）。
//   不变量：精确 doc / selection；目标 OrderedList item 数 = 原数 + 1；祖先容器链不变；
//   旧空项保留原项的分隔空白（且只一段）；新 item 行前缀 = 原项 line.from → mark.from 的
//   完整结构前缀；新 marker 后为合法 space/tab；必要空行只出现在首项 + 紧邻前导段落的
//   合法化格；一次 undo / redo。
const CASES: Case[] = [
  {
    name: "顶层 .：首项正文起点拆空，补物理空行",
    doc: "aaaa\n1. bbbbbbb\n2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "1. ",
  },
  {
    name: "顶层 )：与 . 同构",
    doc: "aaaa\n1) bbbbbbb\n2) ccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1) \n2) bbbbbbb\n3) ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1)", "2)", "3)"],
    blankLine: "",
    firstItemLine: "1) ",
  },
  {
    name: "引用：必要空行只含引用前缀，Blockquote 不拆开",
    doc: "> aaaa\n> 1. bbbbbbb\n> 2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "> aaaa\n>\n> 1. \n> 2. bbbbbbb\n> 3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "Blockquote"],
    marks: ["1.", "2.", "3."],
    blankLine: ">",
    firstItemLine: "> 1. ",
  },
  {
    name: "嵌套：原外层列表项内补物理空行，子列表保留",
    doc: "- parent\n   continuation\n   1. bbbbbbb\n   2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "- parent\n   continuation\n\n   1. \n   2. bbbbbbb\n   3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "BulletList", "ListItem"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "   1. ",
  },
  {
    name: "引用 × 外层列表：空行保留外层缩进与引用前缀",
    doc: "- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "- parent\n   > aaaa\n   >\n   > 1. \n   > 2. bbbbbbb\n   > 3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "BulletList", "ListItem", "Blockquote"],
    marks: ["1.", "2.", "3."],
    blankLine: "   >",
    firstItemLine: "   > 1. ",
  },
  {
    name: "双层引用：空行保留完整引用前缀",
    doc: "> > aaaa\n> > 1. bbbbbbb\n> > 2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "> > aaaa\n> >\n> > 1. \n> > 2. bbbbbbb\n> > 3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "Blockquote", "Blockquote"],
    marks: ["1.", "2.", "3."],
    blankLine: "> >",
    firstItemLine: "> > 1. ",
  },
  {
    name: "文档首部：无前导段落，不插空行，旧空项保留普通空格",
    doc: "1. bbbbbbb\n2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "1. \n2. bbbbbbb\n3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: null,
    firstItemLine: "1. ",
  },
  {
    name: "空行之后：列表已有合法分隔，不插空行，旧空项保留普通空格",
    doc: "aaaa\n\n1. bbbbbbb\n2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: null,
    firstItemLine: "1. ",
  },
  {
    name: "非首项：列表早已合法，不插空行，旧空项保留普通空格",
    doc: "aaaa\n1. aaa\n2. bbbbbbb\n3. ccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n1. aaa\n2. \n3. bbbbbbb\n4. ccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "1. aaa",
  },
  {
    name: "首项正文中间：首项仍非空，不插空行",
    doc: "aaaa\n1. bbbbbbb\n2. ccccccc",
    caret: at("bbbbbbb", 2),
    expected: "aaaa\n1. bb\n2. bbbbb\n3. ccccccc",
    expectedCaret: at("bbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: null,
    firstItemLine: "1. bb",
  },
  {
    name: "分隔空白多于一个：空首项保留原分隔",
    doc: "aaaa\n1.   bbbbbbb\n2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1.   \n2.   bbbbbbb\n3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "1.   ",
  },
  {
    name: "首项带续行：正文与续行一起下移，列表仍成立",
    doc: "aaaa\n1. bbbbbbb\n   cont\n2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1. \n2. bbbbbbb\n   cont\n3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "1. ",
  },
  {
    name: "硬换行结尾的段落：列表仍打断它，补空行",
    doc: "aaaa  \n1. bbbbbbb\n2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa  \n\n1. \n2. bbbbbbb\n3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "1. ",
  },
  {
    name: "tab 分隔：上游新 item 丢掉分隔，修复须同时补首项与新项的 marker 边界",
    doc: "aaaa\n1.\tbbbbbbb\n2.\tccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1.\t\n2.\tbbbbbbb\n3.\tccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "1.\t",
  },
  {
    name: "四空格分隔：上游新 item 同样丢分隔，补回原分隔风格",
    doc: "aaaa\n1.    bbbbbbbb\n2.    cccccccc",
    caret: at("bbbbbbbb"),
    expected: "aaaa\n\n1.    \n2.    bbbbbbbb\n3.    cccccccc",
    expectedCaret: at("bbbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "1.    ",
  },
  {
    name: "引用前缀含 tab：真列表不被裸行分派抢占，保留同一 Blockquote 与重编号",
    doc: ">\taaaa\n>\t1. bbbbbbb\n>\t2. ccccccc",
    caret: at("bbbbbbb"),
    expected: ">\taaaa\n>\n>\t1. \n>\t2. bbbbbbb\n>\t3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "Blockquote"],
    marks: ["1.", "2.", "3."],
    blankLine: ">",
    firstItemLine: ">\t1. ",
  },
  {
    name: "文档首部 × tab：通用层同时补旧空项与新 item 的 tab 分隔，不插空行",
    doc: "1.\tbbbbbbb\n2.\tccccccc",
    caret: at("bbbbbbb"),
    expected: "1.\t\n2.\tbbbbbbb\n3.\tccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: null,
    firstItemLine: "1.\t",
  },
  {
    name: "文档首部 × 四空格：通用层补回旧空项与新 item 的四空格分隔",
    doc: "1.    bbbbbbbb\n2.    cccccccc",
    caret: at("bbbbbbbb"),
    expected: "1.    \n2.    bbbbbbbb\n3.    cccccccc",
    expectedCaret: at("bbbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: null,
    firstItemLine: "1.    ",
  },
  {
    name: "空行后 × tab：列表已合法，不插空行，旧空项与新 item 都保留 tab",
    doc: "aaaa\n\n1.\tbbbbbbb\n2.\tccccccc",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1.\t\n2.\tbbbbbbb\n3.\tccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: null,
    firstItemLine: "1.\t",
  },
  {
    name: "空行后 × 四空格：同上，旧空项与新 item 都补回四空格",
    doc: "aaaa\n\n1.    bbbbbbbb\n2.    cccccccc",
    caret: at("bbbbbbbb"),
    expected: "aaaa\n\n1.    \n2.    bbbbbbbb\n3.    cccccccc",
    expectedCaret: at("bbbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3."],
    blankLine: null,
    firstItemLine: "1.    ",
  },
  {
    name: "非首项 × tab：通用层对任意项生效，旧空项保留 tab，首项与列表结构不变",
    doc: "1.\tfirst\n2.\tbbbbbbb\n3.\tccccccc",
    caret: at("bbbbbbb"),
    expected: "1.\tfirst\n2.\t\n3.\tbbbbbbb\n4.\tccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "1.\tfirst",
  },
  {
    name: "非首项 × 四空格：同上，旧空项保留四空格",
    doc: "1.    first\n2.    bbbbbbbb\n3.    cccccccc",
    caret: at("bbbbbbbb"),
    expected: "1.    first\n2.    \n3.    bbbbbbbb\n4.    cccccccc",
    expectedCaret: at("bbbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "1.    first",
  },
  {
    name: "非首项 × 多空格：旧空项保留整段拆分前空白，不压成一个空格",
    doc: "1.   first\n2.   bbbbbbb\n3.   ccccccc",
    caret: at("bbbbbbb"),
    expected: "1.   first\n2.   \n3.   bbbbbbb\n4.   ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "1.   first",
  },
  {
    name: "引用 × 非首项 × 多空格：前缀与旧空项空白同时保留",
    doc: "> 1.   first\n> 2.   bbbbbbb\n> 3.   ccccccc",
    caret: at("bbbbbbb"),
    expected: "> 1.   first\n> 2.   \n> 3.   bbbbbbb\n> 4.   ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "Blockquote"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "> 1.   first",
  },
  {
    name: "引用 × 非首项 × tab：新 item 前缀沿用原项，旧空项保留 tab，编号只由上游重排",
    doc: "> 1. first\n> 2.\tbbbbbbb\n> 3.\tccccccc",
    caret: at("bbbbbbb"),
    expected: "> 1. first\n> 2.\t\n> 3.\tbbbbbbb\n> 4.\tccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "Blockquote"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "> 1. first",
  },
  {
    name: "引用 tab × 非首项 × tab：前缀与旧空项 / 新 item 分隔同时走通用层",
    doc: ">\t1. first\n>\t2.\tbbbbbbb\n>\t3.\tccccccc",
    caret: at("bbbbbbb"),
    expected: ">\t1. first\n>\t2.\t\n>\t3.\tbbbbbbb\n>\t4.\tccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "Blockquote"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: ">\t1. first",
  },
  {
    name: "嵌套 × tab：外层列表项内补空行，新 item 沿用原项缩进与 tab 分隔",
    doc: "- parent\n   continuation\n   1.\tbbbbbbb\n   2.\tccccccc",
    caret: at("bbbbbbb"),
    expected: "- parent\n   continuation\n\n   1.\t\n   2.\tbbbbbbb\n   3.\tccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "BulletList", "ListItem"],
    marks: ["1.", "2.", "3."],
    blankLine: "",
    firstItemLine: "   1.\t",
  },
  {
    name: "引用 × 外层列表 × tab：新 item 前缀必须恢复外层缩进与引用 tab，不是顶层上游前缀",
    doc: "-\tparent\n    >\taaaa\n    >\t1. bbbbbbb\n    >\t2. ccccccc",
    caret: at("bbbbbbb"),
    expected: "-\tparent\n    >\taaaa\n    >\n    >\t1. \n    >\t2. bbbbbbb\n    >\t3. ccccccc",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document", "BulletList", "ListItem", "Blockquote"],
    marks: ["1.", "2.", "3."],
    blankLine: "    >",
    firstItemLine: "    >\t1. ",
  },
  {
    name: "顶层 loose list × 普通空格：第二项拆分保留上游 loose 空行与旧空项分隔",
    doc: "1. a\n\n2. b\n\n3. c",
    caret: at("b"),
    expected: "1. a\n\n2. \n\n3. b\n\n4. c",
    expectedCaret: at("b"),
    ancestors: ["Document"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "1. a",
    loose: true,
  },
  {
    name: "引用 loose list × 普通空格：保留 `>\n>` 空行与旧空项分隔，只规范化 item 行",
    doc: "> 1. a\n>\n> 2. b\n>\n> 3. c",
    caret: at("b"),
    expected: "> 1. a\n>\n> 2. \n>\n> 3. b\n>\n> 4. c",
    expectedCaret: at("b"),
    ancestors: ["Document", "Blockquote"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "> 1. a",
    loose: true,
  },
  {
    name: "嵌套 loose list × 普通空格：保留缩进空行、目标内层 OrderedList 与旧空项分隔",
    doc: "1. parent\n   1. a\n\n   2. b\n\n   3. c",
    caret: at("b"),
    expected: "1. parent\n   1. a\n\n   2. \n  \n   3. b\n\n   4. c",
    expectedCaret: at("b"),
    ancestors: ["Document", "OrderedList", "ListItem"],
    marks: ["1.", "2.", "3.", "4."],
    blankLine: null,
    firstItemLine: "   1. a",
    loose: true,
  },
  {
    name: "单项：首项正文起点拆分只补空行并下移唯一 item（无兄弟项可重编号）",
    doc: "aaaa\n1. bbbbbbb",
    caret: at("bbbbbbb"),
    expected: "aaaa\n\n1. \n2. bbbbbbb",
    expectedCaret: at("bbbbbbb"),
    ancestors: ["Document"],
    marks: ["1.", "2."],
    blankLine: "",
    firstItemLine: "1. ",
  },
];

function assertStructure(item: Case, doc: string): void {
  const root = shapeOf(PARSER.parse(doc));
  const lists = orderedLists(root, doc);
  // 嵌套有序列表会同时出现外层与目标内层两棵 OrderedList；按预期 item 序列选目标。
  const target = lists.find(
    (candidate) =>
      candidate.items.length === item.marks.length &&
      candidate.marks.every((mark, index) => mark === item.marks[index]),
  );
  assert.ok(target, `${item.name}：找不到预期 item 序列的目标 OrderedList`);
  assert.deepEqual(target.ancestors, item.ancestors, `${item.name}：目标列表的祖先容器链变了`);
  assert.deepEqual(target.marks, item.marks, `${item.name}：目标列表的 item 编号 / 分隔符不符`);
  assert.equal(target.items.length, item.marks.length, `${item.name}：item 数不符`);

  // 目标列表内部 item 之间不插空行（祖先 tight→loose 是接受代价，不在本条内）；
  // loose list 的上游空行是既有结构，由精确 doc 断言，不在此条循环里判。
  const listLines = doc.split("\n");
  if (item.loose !== true) {
    const first = lineNumberAt(doc, target.list.from);
    const last = lineNumberAt(doc, Math.max(target.list.from, target.list.to - 1));
    for (let number = first; number <= last; number += 1) {
      assert.notEqual(
        listLines[number - 1].trim(),
        "",
        `${item.name}：目标列表内部不得出现空行（第 ${number} 行）：${JSON.stringify(listLines[number - 1])}`,
      );
    }
  }

  if (item.blankLine !== null) {
    const listLine = lineNumberAt(doc, target.list.from);
    assert.ok(listLine >= 2, `${item.name}：目标列表前应有必要空行`);
    assert.equal(listLines[listLine - 2], item.blankLine, `${item.name}：必要空行的原文不符`);
    assert.ok(
      !/[ \t]$/.test(listLines[listLine - 2]),
      `${item.name}：必要空行不得带行尾空白：${JSON.stringify(listLines[listLine - 2])}`,
    );
  }
  assert.equal(
    listLines[lineNumberAt(doc, target.list.from) - 1],
    item.firstItemLine,
    `${item.name}：目标列表首项的源码行不符（含旧空项分隔）`,
  );
  // 引用形态：所有祖先引用容器保持，不得拆出第二个 Blockquote。
  const expectedQuotes = item.ancestors.filter((name) => name === "Blockquote").length;
  assert.equal(countNodes(root, "Blockquote"), expectedQuotes, `${item.name}：Blockquote 数量变了`);
}

test("Enter 正文起点拆分：32 个形态矩阵（位置 × 分隔 × 容器 + loose）的文档 / 选区 / 语义结构 / 必要空行 / 旧空项分隔", () => {
  for (const item of CASES) {
    const caret = item.caret(item.doc);
    const result = pressEnter(item.doc, caret);
    assert.equal(result.handled, true, `${item.name}：生产 Enter 未接管`);
    assert.equal(result.dispatches, 1, `${item.name}：一个 Enter 必须只产生一个事务`);
    const actual = result.state.doc.toString();
    assert.equal(actual, item.expected, `${item.name}：文档逐字不符`);
    assert.equal(result.state.selection.main.head, item.expectedCaret(item.expected), `${item.name}：caret 不符`);
    assertStructure(item, actual);
  }
});

test("一次 undo 逐字恢复编辑前文档与选区；一次 redo 恢复编辑后", () => {
  for (const item of CASES) {
    const caret = item.caret(item.doc);
    const result = pressEnter(item.doc, caret);
    const after = result.state;
    assert.equal(after.doc.toString(), item.expected, `${item.name}：前置失败（文档不符）`);

    const undone = undoOnce(after);
    assert.equal(undone.doc.toString(), item.doc, `${item.name}：一次 undo 未逐字恢复原文`);
    assert.equal(undone.selection.main.anchor, caret, `${item.name}：一次 undo 未恢复原选区 anchor`);
    assert.equal(undone.selection.main.head, caret, `${item.name}：一次 undo 未恢复原选区 head`);

    const redone = redoOnce(undone);
    assert.equal(redone.doc.toString(), item.expected, `${item.name}：一次 redo 未恢复编辑后文档`);
    assert.equal(redone.selection.main.head, item.expectedCaret(item.expected), `${item.name}：一次 redo 未恢复编辑后 caret`);
  }
});

test("连续三次正文起点 Enter：逐次精确文档 / 选区，四 item 单一 OrderedList，逐次 undo / redo", () => {
  // 合同场景（change preserve-list-split-separator-dec05）：`1. alpha` 连续三次 Enter →
  // `1. \n2. \n3. \n4. alpha`；每个旧空项都保留原分隔空白，三次按键各是一个撤销步。
  const steps = [
    { after: "1. \n2. alpha", caret: "1. \n2. ".length },
    { after: "1. \n2. \n3. alpha", caret: "1. \n2. \n3. ".length },
    { after: "1. \n2. \n3. \n4. alpha", caret: "1. \n2. \n3. \n4. ".length },
  ];
  const snapshots: Array<{ doc: string; caret: number }> = [{ doc: "1. alpha", caret: "1. ".length }];
  let state = completeTree(
    EditorState.create({
      doc: "1. alpha",
      extensions: [...MD, history()],
      selection: EditorSelection.cursor("1. ".length),
    }),
  );
  for (const step of steps) {
    const result = pressEnterOnState(state);
    assert.equal(result.handled, true, "连续拆分必须由生产 Enter 接管");
    assert.equal(result.dispatches, 1, "每次 Enter 必须只产生一个事务");
    state = completeTree(result.state);
    assert.equal(state.doc.toString(), step.after, "连续拆分的文档逐字不符");
    assert.equal(state.selection.main.head, step.caret, "caret 必须落在新 item 正文起点");
    snapshots.push({ doc: step.after, caret: step.caret });
  }

  // 真语法树：单个四 item 的 OrderedList，编号 1.–4.，无前导段落。
  const doc = state.doc.toString();
  const lists = orderedLists(shapeOf(PARSER.parse(doc)), doc);
  assert.equal(lists.length, 1, "连续拆分后必须仍是一棵 OrderedList");
  assert.equal(lists[0].items.length, 4);
  assert.deepEqual(lists[0].marks, ["1.", "2.", "3.", "4."]);
  assert.deepEqual(lists[0].ancestors, ["Document"]);
  assert.deepEqual(
    doc.split("\n"),
    ["1. ", "2. ", "3. ", "4. alpha"],
    "三个旧空项都必须保留原分隔空白",
  );

  // 逐次 undo：每次退回上一按键前的文档与选区；逐次 redo 恢复。
  let current = state;
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    current = undoOnce(current);
    assert.equal(current.doc.toString(), snapshots[index].doc, `第 ${index + 1} 次 undo 文档不符`);
    assert.equal(current.selection.main.head, snapshots[index].caret, `第 ${index + 1} 次 undo 选区不符`);
  }
  for (let index = 0; index < steps.length; index += 1) {
    current = redoOnce(current);
    assert.equal(current.doc.toString(), snapshots[index + 1].doc, `第 ${index + 1} 次 redo 文档不符`);
    assert.equal(current.selection.main.head, snapshots[index + 1].caret, `第 ${index + 1} 次 redo 选区不符`);
  }
});

test("只读会话不触碰文档", () => {
  const doc = "aaaa\n1. bbbbbbb\n2. ccccccc";
  const state = completeTree(
    EditorState.create({
      doc,
      extensions: [...MD, history(), EditorState.readOnly.of(true)],
      selection: EditorSelection.cursor(doc.indexOf("bbbbbbb")),
    }),
  );
  let next = state;
  let dispatches = 0;
  const handled = enterWithAutoIndent(
    { state, dispatch: (tr: Transaction) => { dispatches += 1; next = tr.state; } } as unknown as EditorView,
    "md",
    true,
  );
  assert.equal(handled, false);
  assert.equal(dispatches, 0);
  assert.equal(next.doc.toString(), doc);
});

test("非空选区上的 Enter 不进入结构连续路径（统一选区替换合同）", () => {
  const doc = "aaaa\n1. bbbbbbb\n2. ccccccc";
  const from = doc.indexOf("bbbbbbb");
  const state = completeTree(
    EditorState.create({ doc, extensions: [...MD, history()], selection: EditorSelection.range(from, from + 3) }),
  );
  let next = state;
  const handled = enterWithAutoIndent(
    { state, dispatch: (tr: Transaction) => { next = tr.state; } } as unknown as EditorView,
    "md",
    true,
  );
  assert.equal(handled, true);
  // 用换行替换选区：不补必要空行、不改选区之外的字节（上游既有行为）。
  assert.equal(next.doc.toString(), "aaaa\n1. \nbbbb\n2. ccccccc");
  assert.equal(next.selection.main.head, 9);
});
