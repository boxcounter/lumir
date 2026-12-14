// src/preview/hidden-tail-caret.ts 的不变量单测（M539，Alex 裁决：点击粗体渲染内容
// 最后一个字形之后（含行末档），光标落在闭合 `**` 之后，而不是之前）。
//
// 这一层钉的是**落点修正的判定本身**：哪些文档位置算「渲染态隐藏尾标内的落点」、
// 修正到哪个位置、哪些输入必须不动（显露态 / 键盘移动 / 非空选区 / 无尾标构造）。
// 坐标那一半（点击 x → posAtCoords 的映射、零宽隐藏段两侧坐标相同）需要真实布局，
// 归 Alex dogfood 手感验收——在无 DOM 的层里造坐标只会是空断言（REVIEW.md 「断言等价于子串」条）。
//
// 机理（被测代码文件头有完整版）：渲染态下 `**` / `](url)` 被隐藏、零占宽，「末字之后」
// 的点击坐标同时对应收尾标记前后两个文档位置，WebKit 只回可见文本内的位置（标记之前）。
// 修正器把这类落点推到整个行内构造的收尾标记之后；显露判定走 M259 按压快照，所以
// 测试里点击前要先按真实 app 的次序开按压窗口（beginPointerPress 先于 CM 落点派发）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import {
  pointerPressField,
  pointerPressFrame,
} from "../../src/preview/reveal-gate.ts";
import {
  adjustHiddenInlineTailCaret,
  hiddenInlineTailCaretFilter,
} from "../../src/preview/hidden-tail-caret.ts";
import { frontmatterBlockField } from "../../src/preview/frontmatter.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

/** 真机点击时序的骨架：解析完整 → 开按压窗口（快照=按下前选区）→ 落下指针选区。 */
function click(doc: string, snapshotPos: number, clickPos: number, userEvent = "select.pointer"): EditorState {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(snapshotPos),
    extensions: [...MD, pointerPressField, hiddenInlineTailCaretFilter],
  });
  state = completeTree(state);
  state = state.update({ effects: pointerPressFrame.of(state.selection) }).state;
  return state.update({
    selection: EditorSelection.cursor(clickPos),
    userEvent,
  }).state;
}

/** 纯函数层的便捷入口（不开按压窗口、不装过滤器，判定的显露口径用活选区=快照外）。 */
function adjust(doc: string, pos: number): number {
  let state = EditorState.create({ doc, selection: EditorSelection.cursor(0), extensions: [...MD, pointerPressField] });
  state = completeTree(state);
  // 显式开一个「快照在范围外」的按压窗口：与真机时序一致，且让 rangeRevealsSource
  // 的判据选区不等于被测落点本身（否则含端点口径会让「隐藏」永远判不中——那正是
  // 按压快照在 M259 之后成为修正前提的原因）。
  state = state.update({ effects: pointerPressFrame.of(state.selection) }).state;
  return adjustHiddenInlineTailCaret(state, pos);
}

// `raw` 在 doc 里的 [from, to]（from=首个定界符起点，to=收尾定界符之后）。
const rangeOf = (doc: string, raw: string): [number, number] => {
  const from = doc.indexOf(raw);
  return [from, from + raw.length];
};

// ---------------------------------------------------------------------------
// 核心判据矩阵（纯函数层）
// ---------------------------------------------------------------------------

test("粗体行末档：末字之后的落点修正到闭合 ** 之后", () => {
  const doc = "标题\n\n本节末尾是 **粗体内容**\n";
  const [from, to] = rangeOf(doc, "**粗体内容**");
  const tailStart = to - 2; // 收尾 `**` 的起点 = 「末字之后」点击会落到的位置
  assert.equal(adjust(doc, tailStart), to);
  // 区分度：行末再往后一位（换行符位）不受修正
  assert.equal(adjust(doc, to), to);
  assert.equal(adjust(doc, from - 1), from - 1);
});

test("粗体非行末档（行中后跟文字）：末字之后的落点同样修正到闭合 ** 之后", () => {
  const doc = "点击 **粗体** 后面的字\n";
  const [, to] = rangeOf(doc, "**粗体**");
  assert.equal(adjust(doc, to - 2), to);
});

test("粗体内部落点不动：内容里、开头标记之后、闭合标记之后都原样返回", () => {
  const doc = "点击 **粗体** 后面\n";
  const [from, to] = rangeOf(doc, "**粗体**");
  for (const pos of [from + 2, from + 3, to - 3, to]) {
    assert.equal(adjust(doc, pos), pos, `pos=${pos}`);
  }
});

test("非粗体行与纯文本完全不受影响", () => {
  const doc = "普通的一行文字，没有任何标记。\n";
  for (const pos of [0, 5, 10, doc.length - 1]) {
    assert.equal(adjust(doc, pos), pos, `pos=${pos}`);
  }
});

test("斜体与删除线同族同判：末字之后修正到收尾标记之后", () => {
  const em = "前文 *斜体字* 后文\n";
  const [, emTo] = rangeOf(em, "*斜体字*");
  assert.equal(adjust(em, emTo - 1), emTo);
  const strike = "前文 ~~删除线~~ 后文\n";
  const [, stTo] = rangeOf(strike, "~~删除线~~");
  assert.equal(adjust(strike, stTo - 2), stTo);
});

test("嵌套强调：落点在 `***` 的收尾 run 内时逐轮外推到最外层之后", () => {
  const doc = "嵌套 ***深粗*** 后文\n";
  // 可见内容 `深粗` 之后、内层 `**` 之前——点击会落到的位置
  const innerTail = doc.indexOf("深粗") + 2;
  const [, outerTo] = rangeOf(doc, "***深粗***");
  assert.equal(adjust(doc, innerTail), outerTo);
});

test("链接同根同修：显示文本末字之后的落点修正到整条链接之后", () => {
  const doc = "请看 [标签文字](https://example.com) 谢谢\n";
  const labelTo = doc.indexOf("](");
  const [, to] = rangeOf(doc, "[标签文字](https://example.com)");
  assert.equal(adjust(doc, labelTo), to);
});

test("blocked 链接不装饰（保持原文）：落点不当作链接尾标修正", () => {
  const doc = "看 [点我](javascript:alert(1)) 谢谢\n";
  const labelTo = doc.indexOf("](");
  assert.equal(adjust(doc, labelTo), labelTo);
});

test("标签内的粗体：落点归粗体自己的收尾标记管（闭合 ** 之后、仍在标签内），不跳到链接尾", () => {
  const doc = "看 [**粗体字**](https://example.com) 谢谢\n";
  const boldTail = doc.indexOf("粗体字") + 3; // `**粗体字**` 收尾 `**` 的起点
  const boldTo = boldTail + 2;
  assert.equal(adjust(doc, boldTail), boldTo);
  assert.equal(boldTo, doc.indexOf("]", 4), "修正点是闭合 ** 之后、] 之前（仍在标签内）");
  assert.ok(boldTo < doc.indexOf("(https"), "绝不跳到链接尾标之外");
});

test("强调里的链接：显示文本末字之后的落点越过链接尾、再越过外层强调的收尾标记（取最外层）", () => {
  // change fix-emphasis-nested-inline-dec12：`**[x](u)**` 的链接自此渲染，链接尾 `](u)` 之后紧跟外层
  // 强调的收尾隐藏 run；只修到链接尾会让光标停在 `)` 与 `**` 之间（仍在零宽隐藏段里）。
  for (const [raw, label] of [
    ["**[粗体链接](https://example.invalid/a)**", "粗体链接"],
    ["_**[两层链接](https://example.invalid/b)**_", "两层链接"],
    ["~~[删除线链接](note.md)~~", "删除线链接"],
  ] as const) {
    const doc = `看 ${raw} 谢谢\n`;
    const labelTo = doc.indexOf(label) + label.length;
    const [, to] = rangeOf(doc, raw);
    assert.equal(adjust(doc, labelTo), to, raw);
    // 区分度：链接尾（外层收尾标记之前）不是终点
    assert.notEqual(adjust(doc, labelTo), doc.indexOf(")", labelTo) + 1, raw);
  }
});

// 显露态 → 不动（评审 r1 P2-1 / P3-3）：判据与装饰层同一份（src/preview/inline-render-state.ts）。
// 每条负向用例旁边配同一份文档、快照在渲染态时的正向对照（REVIEW.md「读不到当成空」条）。
test("强调显露态里的链接：快照在外层收尾标记之后 / 在强调内容里，点链接末字之后不动（`](url)` 可见）", () => {
  {
    const doc = "看 **[xy](https://example.invalid/u)** 谢\n";
    const [, to] = rangeOf(doc, "**[xy](https://example.invalid/u)**");
    const labelTo = doc.indexOf("xy") + 2;
    assert.equal(click(doc, to, labelTo).selection.main.head, labelTo, "快照在外层 ** 之后：强调整段显露，落点是精确位");
    assert.equal(click(doc, 0, labelTo).selection.main.head, to, "对照：快照在强调外（渲染态）时修正到最外层之后");
  }
  {
    const doc = "看 **a [xy](https://example.invalid/u) b**\n";
    const labelTo = doc.indexOf("xy") + 2;
    const linkTo = doc.indexOf(")") + 1;
    assert.equal(click(doc, doc.indexOf("a "), labelTo).selection.main.head, labelTo, "快照在强调内容里：不动");
    assert.equal(click(doc, 0, labelTo).selection.main.head, linkTo, "对照：渲染态修正到链接尾（强调中间的链接不越过 ` b**`）");
  }
});

test("外层强调显露时内层强调一并显露：点内层收尾标记之前不动（装饰层在显露的强调上剪枝）", () => {
  const doc = "看 **a *b* c** 谢\n";
  const innerTail = doc.indexOf("b*") + 1; // 内层 `*` 之前
  const innerTo = innerTail + 1;
  assert.equal(click(doc, doc.indexOf("a "), innerTail).selection.main.head, innerTail, "快照在外层强调内容里：内层 * 可见，不动");
  assert.equal(click(doc, 0, innerTail).selection.main.head, innerTo, "对照：渲染态修正到内层 * 之后");
});

test("callout 内容行按节点显露（裁决 2a，M119 行级显露退役）：同行未触及的强调照常修正，与普通段落同判", () => {
  const doc = "> [!note] 标题\n> 前文 **粗体** 后文 **[xy](https://example.invalid/u)** 尾\n";
  const [, boldTo] = rangeOf(doc, "**粗体**");
  const boldTail = boldTo - 2;
  const [, outerTo] = rangeOf(doc, "**[xy](https://example.invalid/u)**");
  const labelTo = doc.indexOf("xy") + 2;
  const sameLine = doc.indexOf("前文") + 1; // 同一内容行、不触及任一强调范围
  const titleLine = doc.indexOf("标题") + 1; // callout 首行（另一行）
  assert.equal(click(doc, sameLine, boldTail).selection.main.head, boldTo, "同行但未触及该强调：渲染态，修正到 ** 之后");
  assert.equal(click(doc, sameLine, labelTo).selection.main.head, outerTo, "同行但未触及：修正到最外层之后");
  assert.equal(click(doc, titleLine, boldTail).selection.main.head, boldTo, "快照在另一行：同样修正");
  assert.equal(click(doc, titleLine, labelTo).selection.main.head, outerTo, "快照在另一行：同样修正");
  const inBold = doc.indexOf("粗体") + 1;
  assert.equal(click(doc, inBold, boldTail).selection.main.head, boldTail, "触及该强调本身：** 可见，不动（节点范围级显露）");
  // 普通段落同一组输入给出同一组答案（与 callout 同判）。
  const plain = doc.replace("> [!note] 标题\n> ", "标题\n\n");
  const [, pBoldTo] = rangeOf(plain, "**粗体**");
  assert.equal(click(plain, plain.indexOf("前文") + 1, pBoldTo - 2).selection.main.head, pBoldTo, "普通段落对照");
});

// 装饰层在**链接 / 图片 / 块上下文**上的剪枝同样算「显露 / 原文」（评审 r1-delta P2-1）：判据出自
// src/preview/inline-render-state.ts 的同一份祖先与上下文检查。
test("链接被触及（整条显露含标签内的 `**`）：点标签里粗体的末字之后不动；对照：链接未被触及时修正到 `**` 之后", () => {
  const doc = "看 [a **xy** b](https://example.invalid/u) 谢\n";
  const boldTail = doc.indexOf("xy") + 2;
  assert.equal(click(doc, doc.indexOf("a "), boldTail).selection.main.head, boldTail, "快照在链接里：** 可见，不动");
  assert.equal(click(doc, doc.indexOf("谢"), boldTail).selection.main.head, boldTail + 2, "对照：渲染态修正到 ** 之后");
});

test("方括号文本（无 `(target)`）按普通文本（P3-1）：里面的粗体照常修正；wikilink 区间里的不修正", () => {
  {
    const doc = "看 [a **xy** b] 谢\n";
    const boldTail = doc.indexOf("xy") + 2;
    assert.equal(click(doc, doc.indexOf("谢"), boldTail).selection.main.head, boldTail + 2, "方括号不剪枝：粗体处于渲染态");
    assert.equal(click(doc, doc.indexOf("a "), boldTail).selection.main.head, boldTail + 2, "光标在方括号里但不触及粗体：仍是渲染态");
  }
  {
    const doc = "看 [[a **xy** b]] 谢\n";
    const boldTail = doc.indexOf("xy") + 2;
    assert.equal(click(doc, doc.indexOf("a "), boldTail).selection.main.head, boldTail, "wikilink 归 wikilink 层整体处理：不修正");
  }
});

test("块上下文剪枝：显露的 frontmatter 块与降级表格里的 `**` 是原文，不修正；对照：普通段落修正", () => {
  const fmDoc = "---\ntitle: a **xy** b\n---\n\n正文 **xy** 尾\n";
  const fmTail = fmDoc.indexOf("xy") + 2;
  const bodyTail = fmDoc.lastIndexOf("xy") + 2;
  const fmState = (snap: number, pos: number) => {
    let state = EditorState.create({
      doc: fmDoc,
      selection: EditorSelection.cursor(snap),
      extensions: [...MD, pointerPressField, frontmatterBlockField, hiddenInlineTailCaretFilter],
    });
    state = completeTree(state);
    state = state.update({ effects: pointerPressFrame.of(state.selection) }).state;
    return state.update({ selection: EditorSelection.cursor(pos), userEvent: "select.pointer" }).state.selection.main.head;
  };
  assert.equal(fmState(fmDoc.indexOf("title"), fmTail), fmTail, "frontmatter 显露：不修正");
  assert.equal(fmState(fmDoc.indexOf("尾"), bodyTail), bodyTail + 2, "对照：正文粗体修正");

  const tableDoc = "| h |\n| --- |\n| a **xy** b | 多出的格 |\n\n尾\n";
  const tableTail = tableDoc.indexOf("xy") + 2;
  assert.equal(click(tableDoc, tableDoc.indexOf("尾"), tableTail).selection.main.head, tableTail, "降级表格保持原文：不修正");
  const okTable = "| h |\n| --- |\n| a **xy** b |\n\n尾\n";
  const okTail = okTable.indexOf("xy") + 2;
  assert.equal(click(okTable, okTable.indexOf("尾"), okTail).selection.main.head, okTail + 2, "对照：grid 表格的 cell 里修正");
});

test("blocked 链接：被触及时整条显露（不修正），未被触及时标签里的粗体照常渲染（修正）", () => {
  const doc = "看 [a **xy** b](javascript:x) 谢\n";
  const boldTail = doc.indexOf("xy") + 2;
  assert.equal(click(doc, doc.indexOf("a "), boldTail).selection.main.head, boldTail, "被触及：不修正");
  assert.equal(click(doc, doc.indexOf("谢"), boldTail).selection.main.head, boldTail + 2, "未被触及：修正");
});

test("行内 code 无本形态问题：反引号渲染态可见，落点原样返回", () => {
  const doc = "前文 `code` 后文\n";
  const tick = doc.indexOf("`", 4); // 收尾反引号位
  assert.equal(adjust(doc, tick), tick);
  assert.equal(adjust(doc, tick - 1), tick - 1);
});

// ---------------------------------------------------------------------------
// 事务过滤器集成层：消费面（哪些 transaction 会被修正）
// ---------------------------------------------------------------------------

test("指针点击（select.pointer + 按压窗口）落下隐藏尾标内：过滤器把光标推到 ** 之后", () => {
  const doc = "点击 **粗体** 后面\n";
  const [, to] = rangeOf(doc, "**粗体**");
  const state = click(doc, 0, to - 2);
  assert.equal(state.selection.main.head, to, "光标应落在闭合 ** 之后");
  assert.ok(state.selection.main.empty);
});

test("显露态（按下前快照已在粗体内）不修正：落点是合法精确位", () => {
  const doc = "点击 **粗体** 后面\n";
  const [from, to] = rangeOf(doc, "**粗体**");
  const state = click(doc, from + 3, to - 2);
  assert.equal(state.selection.main.head, to - 2, "显露态点击必须保持落点不动");
});

test("键盘移动不经过滤器：光标可以停在闭合 ** 之前（方向键不会在尾标边界被顶死）", () => {
  const doc = "点击 **粗体** 后面\n";
  const [, to] = rangeOf(doc, "**粗体**");
  const state = click(doc, 0, to - 2, "select.keyboard");
  assert.equal(state.selection.main.head, to - 2);
});

test("非空选区（拖拽 / 双击 / 三击）不修正", () => {
  const doc = "点击 **粗体** 后面\n";
  const [from, to] = rangeOf(doc, "**粗体**");
  let state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(0),
    extensions: [...MD, pointerPressField, hiddenInlineTailCaretFilter],
  });
  state = completeTree(state);
  state = state.update({ effects: pointerPressFrame.of(state.selection) }).state;
  const dragged = state.update({
    selection: EditorSelection.range(from - 2, to - 2),
    userEvent: "select.pointer",
  }).state;
  assert.equal(dragged.selection.main.head, to - 2, "拖拽选区必须原样落地");
  assert.ok(!dragged.selection.main.empty);
});

test("文档逐字节不变：修正只动选区", () => {
  const doc = "点击 **粗体** 后面\n";
  const [, to] = rangeOf(doc, "**粗体**");
  const state = click(doc, 0, to - 2);
  assert.equal(state.doc.toString(), doc);
});
