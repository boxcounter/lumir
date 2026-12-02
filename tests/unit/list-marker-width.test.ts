// 有序列表 Enter 自动编号重排（renumberList）后，后代缩进同步的合同单测
//（change fix-ordered-list-marker-width-dec02；合同 docs/specs/lists.md L9）。
//
// 缺陷：上游 `insertNewlineContinueMarkupCommand` 的 `renumberList` 把后续项的字面编号
// 顺延（`9.`→`10.`），marker 变宽使该项内容列 3→4，但它只改数字、不碰后代行。后代仍保持
// 3 空格时，CommonMark 不再把子项解析进该项——解析树深度从 2 掉到 1。
//
// 本层跑的是生产命令体 `enterWithAutoIndent`（与 tests/unit/enter-indent.test.ts 同一假 view
// 手法），真 `EditorState` + 真 lezer markdown 解析器。判据同时看：
//   1. 解析树里每行文本 token 所处的 ListItem 深度（不能只看显示编号 / 字面数字）；
//   2. 完整源文档字节（后代缩进、未受影响行、空白行）；
//   3. 一次 undo 还原（同一事务）。
//
// 反向必红：临时关闭后代同步（`markerWidthReindentChanges` 恒返回 null）后，本文件里
// 「后代缩进 / 嵌套深度」断言必须变红；读数落 `.local/probes/list-marker-width-dec02/`。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, EditorSelection } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { history, undo } from "@codemirror/commands";
import { markdown, markdownLanguage, insertNewlineContinueMarkupCommand } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { enterWithAutoIndent } from "../../src/enter-indent.ts";
import { listLineInfo, listLineRender, markerTextAt } from "../../src/preview/lists.ts";
import type { EditorMode } from "../../src/bindings/EditorMode.ts";
import { completeTree } from "./syntax-tree.ts";

type SyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

interface PressResult {
  handled: boolean;
  doc: string;
  cursor: number;
  dispatches: number;
  state: EditorState;
}

/** 生产 Enter 命令体的假 view 驱动；光标落在 `pos`（默认文档末尾）。带真 `history()`，
 *  以便断言「一次 Enter = 一次撤销步」。 */
function pressEnterAt(doc: string, pos = doc.length): PressResult {
  const state = completeTree(
    EditorState.create({
      doc,
      extensions: [...MD, history()],
      selection: EditorSelection.cursor(pos),
    }),
  );
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: { state: EditorState }) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const mode: EditorMode = "md";
  const handled = enterWithAutoIndent(view, mode, true);
  return { handled, doc: next.doc.toString(), cursor: next.selection.main.head, dispatches, state: next };
}

function pressEnterAtEndOf(doc: string, token: string): PressResult {
  const at = doc.indexOf(token);
  assert.ok(at >= 0, `fixture 里找不到 token ${token}`);
  const lineEnd = doc.indexOf("\n", at);
  const pos = lineEnd < 0 ? doc.length : lineEnd;
  return pressEnterAt(doc, pos);
}

/** 一次 `undo` 命令后的文档与光标（在同一个真 `history()` 扩展上）。 */
function undoOnce(state: EditorState): { doc: string; cursor: number } {
  let next = state;
  undo({ state, dispatch: (tr) => { next = tr.state; } });
  return { doc: next.doc.toString(), cursor: next.selection.main.head };
}

/** token 所在行的缩进（行首空格数）与解析树 ListItem 深度。 */
function lineShape(doc: string, token: string): { indent: number; depth: number; text: string; line: number } {
  const at = doc.indexOf(token);
  assert.ok(at >= 0, `输出里找不到 token ${token}`);
  const state = completeTree(
    EditorState.create({ doc, extensions: MD, selection: EditorSelection.cursor(at) }),
  );
  const line = state.doc.lineAt(at);
  const indent = /^ */.exec(line.text)?.[0].length ?? 0;
  // 引用内的行首是 `>`，直接 resolve 行首会落在 ListItem 之外；marker 行取 marker 起点，
  // 其余行取首个非空白 / 非引用符字符。判定单位仍是「这一行的内容属于哪个 ListItem」。
  const marker = markerTextAt(line.text, line.from);
  const anchor = marker
    ? marker.markerFrom
    : line.from + Math.max(0, line.text.search(/[^ \t>]/));
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(anchor, 1);
  let depth = 0;
  while (node && node.name !== "Document") {
    if (node.name === "ListItem") depth += 1;
    node = node.parent;
  }
  return { indent, depth, text: line.text.slice(indent), line: line.number };
}

function assertShape(doc: string, expected: Record<string, { indent: number; depth: number }>): void {
  for (const [token, want] of Object.entries(expected)) {
    const got = lineShape(doc, token);
    assert.equal(got.indent, want.indent, `${token}：缩进应为 ${want.indent}`);
    assert.equal(got.depth, want.depth, `${token}：解析树 ListItem 深度应为 ${want.depth}`);
  }
}

/** 上游原始输出（同一命令、同配置），用于证明本层只动了行首空白、没有改编号 / 文本。 */
function upstreamDoc(doc: string, pos: number): string {
  const state = completeTree(EditorState.create({ doc, extensions: MD, selection: EditorSelection.cursor(pos) }));
  let next = state;
  const command = insertNewlineContinueMarkupCommand({ nonTightLists: false });
  const handled = command({ state, dispatch: (tr) => { next = tr.state; } });
  assert.equal(handled, true, "上游续行命令应接管该 fixture");
  return next.doc.toString();
}

/** 去掉行首结构性缩进（含引用前缀之后的缩进），只留编号与文本，用于证明本层没有改
 *  编号 / 正文——引用内的缩进加在 `>` 之后，不能只剥行首空格。 */
const stripIndent = (text: string): string =>
  text
    .split("\n")
    .map((line) => {
      const m = /^((?:[ \t]*>[ \t]?)*)[ \t]*/.exec(line);
      return (m?.[1] ?? "") + line.slice(m?.[0].length ?? 0);
    })
    .join("\n");

// ---------------------------------------------------------------------------
// A. 编号变宽：9→10、99→100、999→1000（显式整文档字节）
// ---------------------------------------------------------------------------

test("9→10：重新编号项的 3 空格子项与 6 空格孙项一起 +1，未变宽项不动", () => {
  const input = "7. seven\n8. eight\n9. nine\n   1. child\n      1. grand\n10. ten";
  const { doc, handled, dispatches } = pressEnterAtEndOf(input, "eight");
  assert.equal(handled, true);
  assert.equal(dispatches, 1, "一次 Enter MUST 是一个事务");
  assert.equal(
    doc,
    "7. seven\n8. eight\n9. \n10. nine\n    1. child\n       1. grand\n11. ten",
  );
  assertShape(doc, {
    seven: { indent: 0, depth: 1 },
    eight: { indent: 0, depth: 1 },
    nine: { indent: 0, depth: 1 },
    child: { indent: 4, depth: 2 },
    grand: { indent: 7, depth: 3 },
    ten: { indent: 0, depth: 1 },
  });
});

test("99→100：两位变三位，4 空格子项 → 5、7 空格孙项 → 8", () => {
  const input = "98. alpha\n99. bravo\n    1. child\n       1. grand\n100. delta";
  const { doc, handled } = pressEnterAtEndOf(input, "alpha");
  assert.equal(handled, true);
  assert.equal(
    doc,
    "98. alpha\n99. \n100. bravo\n     1. child\n        1. grand\n101. delta",
  );
  assertShape(doc, {
    bravo: { indent: 0, depth: 1 },
    child: { indent: 5, depth: 2 },
    grand: { indent: 8, depth: 3 },
    delta: { indent: 0, depth: 1 },
  });
});

test("999→1000：三位变四位，5 空格子项 → 6、8 空格孙项 → 9", () => {
  const input = "998. Alpine\n999. Bravo\n     1. Child\n        1. Grand\n1000. Delta";
  const { doc, handled } = pressEnterAtEndOf(input, "Alpine");
  assert.equal(handled, true);
  assert.equal(
    doc,
    "998. Alpine\n999. \n1000. Bravo\n      1. Child\n         1. Grand\n1001. Delta",
  );
  assertShape(doc, {
    Bravo: { indent: 0, depth: 1 },
    Child: { indent: 6, depth: 2 },
    Grand: { indent: 9, depth: 3 },
    Delta: { indent: 0, depth: 1 },
  });
});

// ---------------------------------------------------------------------------
// B. 只动内容列真的变了的项：8→9 的兄弟项后代逐字节不动
// ---------------------------------------------------------------------------

test("同一次重排里：8→9 的子项不动、9→10 的子项 +1（按项计算，不按整组统一）", () => {
  const input = "7. Alpha\n8. Bravo\n   1. BravoChild\n9. Charlie\n   1. CharlieChild\n10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(
    doc,
    "7. Alpha\n8. \n9. Bravo\n   1. BravoChild\n10. Charlie\n    1. CharlieChild\n11. Delta",
  );
  // 两个子项在重排前都是 3 空格、深度 2；Bravo 的内容列没变（8→9），它的子项 MUST 不动；
  // Charlie 的内容列 3→4，它的子项 +1。深度都保持 2。
  assertShape(doc, {
    BravoChild: { indent: 3, depth: 2 },
    CharlieChild: { indent: 4, depth: 2 },
  });
  assert.ok(doc.includes("\n   1. BravoChild\n"), "未受影响项的源码行逐字节不变");
});

// ---------------------------------------------------------------------------
// C. 已有不同合法缩进：按相同列数平移，不收敛到唯一缩进
// ---------------------------------------------------------------------------

test("已有额外缩进（内容列 +3）的后代整体 +1，相对缩进不被格式化掉", () => {
  const input = "8. Alpha\n9. Bravo\n      1. Child\n         1. Grand\n10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(
    doc,
    "8. Alpha\n9. \n10. Bravo\n       1. Child\n          1. Grand\n11. Delta",
  );
  assertShape(doc, {
    Child: { indent: 7, depth: 2 },
    Grand: { indent: 10, depth: 3 },
  });
});

test("`)` 分隔符与无序子项：同样按内容列平移", () => {
  const input = "8) Alpha\n9) Bravo\n   - Bullet\n10) Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(doc, "8) Alpha\n9) \n10) Bravo\n    - Bullet\n11) Delta");
  assertShape(doc, {
    Bravo: { indent: 0, depth: 1 },
    Bullet: { indent: 4, depth: 2 },
    Delta: { indent: 0, depth: 1 },
  });
});

test("嵌套列表内部的重排：受影响项自己的 marker 带缩进，后代仍 +1", () => {
  const input = "1. Parent\n   8. Alpha\n   9. Bravo\n      1. Charlie\n   10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(doc, "1. Parent\n   8. Alpha\n   9. \n   10. Bravo\n       1. Charlie\n   11. Delta");
  assertShape(doc, {
    Parent: { indent: 0, depth: 1 },
    Bravo: { indent: 3, depth: 2 },
    Charlie: { indent: 7, depth: 3 },
    Delta: { indent: 3, depth: 2 },
  });
});

test("空项退出导致的编号变窄（100→99）：后代按 -1 同步，不写行尾空白", () => {
  // 空项 99 上 Enter：上游删标记并把 100. 缩成 99.，内容列 4→3；子项从 4 空格回到 3。
  const input = "98. a\n99. \n100. x\n     1. child";
  const pos = input.indexOf("99. ") + 3;
  const { doc } = pressEnterAt(input, pos);
  assertShape(doc, {
    x: { indent: 0, depth: 1 },
    child: { indent: 4, depth: 2 },
  });
  // 空项退出自身会在被删行留下上游的残留空白（`" "`）；那不是后代行，归上游行为。
  // 本层只负责子项的 -1，不额外改写空白行。
  assert.equal(doc.split("\n")[1], " ", "空白行形态与上游一致（本层不追加空白）");
});

test("非目标：新插入 marker 行不触发后代重挂（只有 renumber 改变已有项内容列才处理）", () => {
  // 在带子项的末项行尾 Enter，上游把子项挂到新空项下；新 marker 行没有「旧内容列」，
  // 不在 L9 的收窄面内，本层 MUST NOT 改写既有输出。
  const input = "9. nine\n   1. child";
  const { doc } = pressEnterAtEndOf(input, "nine");
  assert.equal(doc, "9. nine\n10. \n   1. child");
});

test("单层与三层后代、内容列恰好的缩进都同步（矩阵）", () => {
  const cases: Array<{ input: string; expected: string; shapes: Record<string, { indent: number; depth: number }> }> = [
    {
      input: "8. A\n9. B\n   1. C\n10. D",
      expected: "8. A\n9. \n10. B\n    1. C\n11. D",
      shapes: { B: { indent: 0, depth: 1 }, C: { indent: 4, depth: 2 }, D: { indent: 0, depth: 1 } },
    },
    {
      input: "8. A\n9. B\n   1. C\n      1. D\n         1. E\n10. F",
      expected: "8. A\n9. \n10. B\n    1. C\n       1. D\n          1. E\n11. F",
      shapes: {
        B: { indent: 0, depth: 1 },
        C: { indent: 4, depth: 2 },
        D: { indent: 7, depth: 3 },
        E: { indent: 10, depth: 4 },
        F: { indent: 0, depth: 1 },
      },
    },
  ];
  for (const { input, expected, shapes } of cases) {
    const { doc } = pressEnterAtEndOf(input, "A");
    assert.equal(doc, expected);
    assertShape(doc, shapes);
  }
});

// ---------------------------------------------------------------------------
// D. 引用前缀、围栏代码块、loose list 空行
// ---------------------------------------------------------------------------

test("引用内的列表：缩进加在引用前缀之后，引用内容列与嵌套深度保持", () => {
  const input = "> 8. Alpha\n> 9. Bravo\n>    1. Child\n> 10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(doc, "> 8. Alpha\n> 9. \n> 10. Bravo\n>     1. Child\n> 11. Delta");
  assertShape(doc, {
    Bravo: { indent: 0, depth: 1 },
    Child: { indent: 0, depth: 2 },
    Delta: { indent: 0, depth: 1 },
  });
  assert.equal(doc.split("\n")[3], ">     1. Child", "引用内容里多一格，而不是在 `>` 之前加空格");
});

test("围栏代码块：围栏与代码内容行同步 +1，代码文本逐字保留、仍在项内", () => {
  const input = "8. Alpha\n9. Bravo\n   ```\n   code > literal\n   ```\n10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(
    doc,
    "8. Alpha\n9. \n10. Bravo\n    ```\n    code > literal\n    ```\n11. Delta",
  );
  assertShape(doc, {
    Bravo: { indent: 0, depth: 1 },
    code: { indent: 4, depth: 1 },
    Delta: { indent: 0, depth: 1 },
  });
});

test("loose list 的空行保持为空，不被写入行尾空白", () => {
  const input = "8. Alpha\n9. Bravo\n   1. Child\n\n   1. Sibling\n10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(doc, "8. Alpha\n9. \n10. Bravo\n    1. Child\n\n    1. Sibling\n11. Delta");
  assert.equal(
    doc.split("\n").some((line) => line.length > 0 && /^[ \t]+$/.test(line)),
    false,
    "MUST NOT 产生只含空白的行",
  );
  assertShape(doc, {
    Child: { indent: 4, depth: 2 },
    Sibling: { indent: 4, depth: 2 },
  });
});

// ---------------------------------------------------------------------------
// D2. P1（K3 r1）：tab 缩进必须按 CommonMark 制表位平移，不能插入空格改变 tab 停位
// ---------------------------------------------------------------------------

test("tab 缩进正向 +1：插在既有缩进之后，tab 停位不动，子项深度保持 2", () => {
  const input = "8. Alpha\n9. Bravo\n   \t1. Child\n10. Delta";
  // 修前（在 tab 前插空格）：`    \t1. Child` → tab 从第 4 列跳到第 8 列，子项掉成深度 1。
  // 修后：空格落在 tab 之后 → `   \t 1. Child`，marker 列 4→5，仍是 Bravo 的子项。
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(doc, "8. Alpha\n9. \n10. Bravo\n   \t 1. Child\n11. Delta");
  assertShape(doc, { Bravo: { indent: 0, depth: 1 }, Child: { indent: 3, depth: 2 } });
});

test("tab 缩进多层后代：每层都在既有缩进之后 +1，深度 2 / 3 保持", () => {
  const input = "8. Alpha\n9. Bravo\n   \t1. Child\n   \t   \t1. Grand\n10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(
    doc,
    "8. Alpha\n9. \n10. Bravo\n   \t 1. Child\n   \t   \t 1. Grand\n11. Delta",
  );
  assertShape(doc, {
    Bravo: { indent: 0, depth: 1 },
    Child: { indent: 3, depth: 2 },
    Grand: { indent: 3, depth: 3 },
  });
});

test("tab 缩进负向 -1（末尾有空格）：删 tab 之后的空格，深度保持 2", () => {
  const input = "98. a\n99. \n100. x\n\t 1. child";
  const { doc } = pressEnterAt(input, input.indexOf("99. ") + 3);
  // 空项退出自身可能在被删行留下上游的空白残留（不属于后代行）；这里只钉后代行。
  assert.equal(doc.split("\n").at(-1), "\t1. child");
  assertShape(doc, { x: { indent: 0, depth: 1 }, child: { indent: 0, depth: 2 } });
});

test("tab 缩进负向 -1（末尾无空格）：按目标列重写缩进，tab → tab+3 空格，深度保持 2", () => {
  const input = "98. a\n99. \n100. x\n\t\t1. child";
  const { doc } = pressEnterAt(input, input.indexOf("99. ") + 3);
  assert.equal(doc.split("\n").at(-1), "\t   1. child");
  assertShape(doc, { x: { indent: 0, depth: 1 }, child: { indent: 0, depth: 2 } });
});

// ---------------------------------------------------------------------------
// D3. P2（K3 r1）：CommonMark 允许引用前缀 `>` 前有 0–3 个空格
// ---------------------------------------------------------------------------

test("共享 markerTextAt 识别 1–3 个空格 + `>`；4 个空格按缩进代码不识别", () => {
  for (const prefix of [" ", "  ", "   "]) {
    const marker = markerTextAt(`${prefix}> 1. abc`);
    assert.ok(marker, `前缀 ${JSON.stringify(prefix)} 应识别为引用内的列表 marker`);
    assert.equal(marker.quote, `${prefix}> `, "quote 保留前导空格，供退出 / 续行复用");
    assert.equal(marker.markerFrom, prefix.length + 2);
    assert.equal(marker.contentFrom, prefix.length + 5);
  }
  assert.equal(markerTextAt("    > 1. abc"), null, "4 个前导空格是缩进代码，不是引用");
});

test("共享 markerTextAt 的渲染消费者：` > 1.` 按引用内列表渲染，4 空格仍不识别", () => {
  const quoted = completeTree(EditorState.create({ doc: " > 1. abc", extensions: MD }));
  const quotedLine = quoted.doc.line(1);
  const info = listLineInfo(syntaxTree(quoted), quoted.doc, quotedLine);
  assert.equal(info.rendered, true, "` > 1.` 应被渲染层认作引用内的列表项");
  assert.ok(info.item, "语法树归属 ListItem");
  const render = listLineRender(syntaxTree(quoted), quoted.doc, quotedLine, true);
  assert.equal(render.hidden?.from, 0, "渲染层隐藏区间从行首（含前导空格）开始");
  assert.equal(render.bare, null, "真列表项不走裸 marker 分支");

  const code = completeTree(EditorState.create({ doc: "    > 1. abc", extensions: MD }));
  const codeLine = code.doc.line(1);
  const codeInfo = listLineInfo(syntaxTree(code), code.doc, codeLine);
  assert.equal(codeInfo.rendered, false, "4 个前导空格是缩进代码，不按引用列表渲染");
  assert.equal(markerTextAt(codeLine.text), null);
});

test("引用前缀前有 1 个空格：重排后子项深度保持 2", () => {
  const input = " > 8. Alpha\n > 9. Bravo\n >    1. Child\n > 10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.ok(doc.includes("\n >     1. Child\n"), `子项应多缩进一格：${JSON.stringify(doc)}`);
  assertShape(doc, { Bravo: { indent: 1, depth: 1 }, Child: { indent: 1, depth: 2 }, Delta: { indent: 1, depth: 1 } });
});

test("引用前缀前的空格数逐行不同（1 / 2 / 3）：仍按各自前缀定位缩进区间，深度保持 2", () => {
  const input = " > 8. Alpha\n  > 9. Bravo\n   >    1. Child\n > 10. Delta";
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assertShape(doc, { Bravo: { indent: 2, depth: 1 }, Child: { indent: 3, depth: 2 }, Delta: { indent: 1, depth: 1 } });
  assert.ok(doc.includes("   >     1. Child"), `子项在自身引用前缀之后 +1：${JSON.stringify(doc)}`);
});

// ---------------------------------------------------------------------------
// E. 未受影响列表组逐字节不变
// ---------------------------------------------------------------------------

test("未受影响的其它列表组（空行 / 标题分隔）逐字节不变", () => {
  const tail = "\n\n1. Other\n2. Second\n\n# Heading\n\n3. Third\n4. Fourth";
  const input = `8. Alpha\n9. Bravo\n   1. Child\n10. Delta${tail}`;
  const { doc } = pressEnterAtEndOf(input, "Alpha");
  assert.equal(doc, `8. Alpha\n9. \n10. Bravo\n    1. Child\n11. Delta${tail}`);
  assert.ok(doc.endsWith(tail), "未受影响的列表组与标题区 MUST 逐字节不变");
  assertShape(doc, { Other: { indent: 0, depth: 1 }, Third: { indent: 0, depth: 1 } });
});

// ---------------------------------------------------------------------------
// F. 一次 undo / 只改行首空白（显示编号与文本不变）
// ---------------------------------------------------------------------------

test("一次 undo 完整还原文档与光标（同一事务）", () => {
  const input = "7. seven\n8. eight\n9. nine\n   1. child\n      1. grand\n10. ten";
  const cursor = input.indexOf("eight") + "eight".length;
  const pressed = pressEnterAt(input, cursor);
  assert.equal(pressed.dispatches, 1);
  const restored = undoOnce(pressed.state);
  assert.equal(restored.doc, input, "一次 undo MUST 回到按键前全文");
  assert.equal(restored.cursor, cursor, "一次 undo MUST 回到按键前光标");
});

test("本层只改行首空白：去掉行首空格后与上游输出逐行相同（编号 / 文本不变）", () => {
  const inputs = [
    "7. seven\n8. eight\n9. nine\n   1. child\n      1. grand\n10. ten",
    "98. alpha\n99. bravo\n    1. child\n       1. grand\n100. delta",
    "8. A\n9. B\n   1. C\n10. D",
    "> 8. Alpha\n> 9. Bravo\n>    1. Child\n> 10. Delta",
  ];
  for (const input of inputs) {
    const at = input.indexOf("\n");
    const pos = at < 0 ? input.length : at;
    const pressed = pressEnterAt(input, pos);
    const upstream = upstreamDoc(input, pos);
    assert.equal(
      stripIndent(pressed.doc),
      stripIndent(upstream),
      "源码字面编号与文本 MUST 与上游逐行相同，本层只允许改行首空格",
    );
  }
});

// ---------------------------------------------------------------------------
// G. 生成式属性矩阵：编号宽 × 后代深度 × 额外缩进
// ---------------------------------------------------------------------------

test("属性矩阵：受影响项后代缩进整体 +1、深度不变；未变宽项与其它组不动", () => {
  for (const base of [9, 99, 999]) {
    for (const depth of [1, 2, 3]) {
      for (const extra of [0, 1, 2]) {
        const label = `base=${base} depth=${depth} extra=${extra}`;
        const cursorNumber = base - 1;
        const siblingNumber = base + 1;
        // `9. ` 的内容列 = 数字位数 + `.` + 空格。
        const contentCol = String(base).length + 2;
        const lines: string[] = [`${cursorNumber}. T0`, `${base}. T1`];
        const shapes: Record<string, { indent: number; depth: number }> = {
          T1: { indent: 0, depth: 1 },
        };
        let indent = contentCol;
        for (let level = 1; level <= depth; level += 1) {
          const token = `T${level + 1}`;
          lines.push(`${" ".repeat(indent + extra)}1. ${token}`);
          shapes[token] = { indent: indent + extra, depth: level + 1 };
          indent = indent + extra + 3;
        }
        lines.push(`${siblingNumber}. T${depth + 2}`, "", "1. U0", "2. U1");
        const tailStart = lines.indexOf("");
        const input = lines.join("\n");
        const { doc, handled } = pressEnterAtEndOf(input, "T0");
        assert.equal(handled, true, `${label}：应接管`);
        // 受影响项（T1）的每个后代 +1；兄弟项 T{depth+2} 的缩进不变。
        for (const [token, want] of Object.entries(shapes)) {
          const got = lineShape(doc, token);
          const delta = token === "T1" ? 0 : 1;
          assert.equal(
            got.indent,
            want.indent + delta,
            `${label} / ${token}：缩进应为 ${want.indent + delta}（受影响项后代 +1）`,
          );
          assert.equal(got.depth, want.depth, `${label} / ${token}：嵌套深度不变`);
        }
        assert.equal(lineShape(doc, `T${depth + 2}`).indent, 0, `${label}：兄弟项缩进不动`);
        // 未受影响的第二组逐字节不变。
        assert.ok(
          doc.endsWith(`\n\n1. U0\n2. U1`),
          `${label}：第二组 MUST 逐字节不变`,
        );
        // 空白行仍为空。
        assert.ok(doc.includes(`\n\n1. U0`), `${label}：分隔空行 MUST 保持为空`);
        void tailStart;
      }
    }
  }
});
