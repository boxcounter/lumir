// 编辑器会话只读第二层防线（`EditorState.changeFilter`）判据的唯一出处。
//
// 为什么住在叶子模块而不是留在 `src/editor.ts`：editor.ts 的模块图带 DOM 与 TypeScript 参数属性，
// 单测层不能 import；此前单测按「逐字同形」复刻了判据，产品代码改坏时它照样绿（REVIEW.md
// 「同一语义两处真源」条）。判据抽在这里，editor.ts 的 changeFilter 与单测引用同一份实现。
// 本模块只依赖 @codemirror/state 的类型与 editor-annotations 的注解，DOM-free，单测可直接 import。
import type { Transaction } from "@codemirror/state";
import { trustedLoad } from "./editor-annotations";

/**
 * 是否放行一条事务（`EditorState.changeFilter` 的返回值）：
 * 不可编辑会话拒收一切改文档的事务，`trustedLoad` 标记的装载事务例外。
 * 撤销 / 重做事务带 `filter: false`，在进入 changeFilter 之前已绕过（见 editor.ts 的说明）。
 */
export function allowSessionChange(tr: Transaction, editable: boolean): boolean {
  return !(tr.docChanged && !editable && !tr.annotation(trustedLoad));
}
