// 行号 gutter 复制菜单的「作用行」标记（change mark-gutter-menu-line-jan01）：菜单开着时，被右键的
// 那一格行号换底色；菜单关闭即恢复。
//
// 为什么是 StateField + `gutterLineClass`，而不是直接给行号 DOM 加 class：CM 的 gutter 元素随视口 /
// 高度变化被复用与重写（`GutterElement.setMarkers` 每次整串重写 `className`），直接改 DOM 的 class
// 会在下一次滚动或重排时被静默抹掉。经 `gutterLineClass` 提供的行标记由 CM 自己在每次同步时贴上，
// 与 `highlightActiveLineGutter` 同一条通道。
//
// 在场期的唯一真源：`src/editor.ts` 在菜单**确实打开**后派发 `setGutterMenuTarget.of(行首位置)`，
// 菜单 teardown 的 `onClose` 回调派发 `setGutterMenuTarget.of(null)`；文档一变化字段自己清空（见下）。
// 装 / 卸两条事务只带本 effect：
// 不改文档、不改选区、不滚动、不进撤销史。
//
// 本模块零 DOM（只有 CM 的 state / marker 对象），`tests/unit/gutter-menu-mark.test.ts` 直接加载。

import { RangeSet, StateEffect, StateField } from "@codemirror/state";
import type { EditorState } from "@codemirror/state";
import { GutterMarker, gutterLineClass } from "@codemirror/view";
import { GUTTER_MENU_TARGET_CLASS } from "./gutter-copy";

// 只带 `elementClass`、不带 `toDOM`：不替换行号数字，只给该格加 class（与 activeLineGutter 同形）。
class GutterMenuTargetMarker extends GutterMarker {
  constructor() {
    super();
    this.elementClass = GUTTER_MENU_TARGET_CLASS;
  }
}

const marker = new GutterMenuTargetMarker();

/** 设置（某行任一位置，落到所在行的行首）或清除（`null`）作用行标记。 */
export const setGutterMenuTarget = StateEffect.define<number | null>();

/** 作用行标记字段：至多一行带标记（新标记替换旧标记）。
 *
 *  **文档一变化就清除**（编辑、外部改盘重载、harness 写入都算）：菜单复制的行号在右键那一刻锁定，
 *  文档变了以后「标的那一行」与「要复制的那一行」不再是同一个东西。编排方裁定（评审 r1 P3-1）：
 *  文档变化时菜单直接关闭、标记一并清除，而不是让标记跟着内容挪——关菜单由 `src/editor.ts` 做，
 *  这里只保证标记不残留（含后台会话只换代 state、没有视图更新的路径）。 */
export const gutterMenuTargetField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    let next = tr.docChanged ? RangeSet.empty : value;
    for (const effect of tr.effects) {
      if (!effect.is(setGutterMenuTarget)) continue;
      if (effect.value === null) {
        next = RangeSet.empty;
      } else {
        const pos = Math.max(0, Math.min(effect.value, tr.state.doc.length));
        next = RangeSet.of([marker.range(tr.state.doc.lineAt(pos).from)]);
      }
    }
    return next;
  },
  provide: (field) => gutterLineClass.from(field),
});

/** 当前带标记的行号（1 基）；没有标记时 `null`。断言口与调试读数用。 */
export function gutterMenuTargetLine(state: EditorState): number | null {
  const set = state.field(gutterMenuTargetField, false);
  if (set === undefined) return null;
  const cursor = set.iter();
  return cursor.value === null ? null : state.doc.lineAt(cursor.from).number;
}
