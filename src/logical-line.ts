// src/logical-line.ts — ⌃⇧N / ⌃⇧P 的逻辑行步长（纯函数，只读文档文本）。
//
// 为什么单独成模块：判定只读 `Text`（硬换行分隔的源文档逻辑行），不碰 view、坐标测量或选区
// 绘制，因此 tests/unit 可以直接用真 `Text` / `EditorState` 驱动（editor.ts 的 import 图带构造
// 参数属性，单测的 strip-only 装载会直接抛——与 src/list-indent.ts / src/cell-geometry.ts 同源）。
//
// 合同（change fix-logical-line-selection-nov30 的 keymap-commands shift-extend requirement）：
// - 步长单位是**源文档逻辑行**；软折行产生的屏行不是停靠点。
// - 从行中起点起，第一次按键补齐 head 一侧的本行部分：向下落到**本行之后**的逻辑行行首
//   （本行是末行时落到本行行尾）；向上落到本行行首。
// - 从逻辑行边界（行首 / 行尾）起，每按一次恰好纳入 / 移出一个完整逻辑行：向下落到再下一
//   逻辑行行首（新纳入行是末行时落到它的行尾）；向上落到上一逻辑行行首。
// - 首 / 末行没有相邻逻辑行时原地不动（调用方不越出文档）。
//
// 表格行与块级 replace widget 的硬化不在这里：表格整步交给既有竖直移动路径，块级钳制复用
// clampAcrossBlockWidgets（都在 editor.ts）——本模块只回答「下一个逻辑行边界在哪」。
import type { Text } from "@codemirror/state";

/** 从 `head` 出发按逻辑行走一步后的 head（不含表格 / 块级硬化；原地不动时返回 `head`）。
 *
 *  「本行还有未选内容」只按硬边界内的字符判定：head 停在行尾（`line.to`，不含换行）时算已到
 *  边界，下一次纳入的是相邻行——这正是 keymap-commands 里「anchor 停在行尾向下 / 行首向上时，
 *  本次纳入的是相邻行而不是 anchor 行」的口径。 */
export function logicalLineHead(doc: Text, head: number, forward: boolean): number {
  const line = doc.lineAt(head);
  if (forward) {
    if (head < line.to) {
      // 补齐本行：落到本行之后的逻辑行行首；本行是末行则到行尾。
      return line.number < doc.lines ? doc.line(line.number + 1).from : line.to;
    }
    if (line.number >= doc.lines) return head;
    // head 已在行尾：纳入下一逻辑行，落到再下一逻辑行行首；新纳入行是末行时到它的行尾。
    const next = doc.line(line.number + 1);
    return next.number < doc.lines ? doc.line(next.number + 1).from : next.to;
  }
  if (head > line.from) return line.from;
  if (line.number <= 1) return head;
  return doc.line(line.number - 1).from;
}
