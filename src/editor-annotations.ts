// 编辑器事务注解的唯一出处（change cursor-visibility-oct23 的 2.7）。
//
// `trustedLoad` 标记「应用自己的装载事务」：整篇替换 + 选区复位，不属于用户编辑。
// 消费方有两处——
//   · `src/editor.ts` 的 `changeFilter`（不可编辑会话放行装载）与 `dispatchTrusted` /
//     `loadedState`（给装载事务打标）；
//   · `src/preview/livePreview.ts` 的 `frontmatterCaretFilter`（装载事务不走边界光标分流，
//     由装载路径显式把初始光标放到正文首行——否则「打开只有 frontmatter 的文档」会立刻
//     变成源码）。
//
// 为什么住在叶子模块而不是留在 editor.ts：livePreview 也要读它，而 editor → livePreview
// 的 import 关系已经存在，反向 import 会成环；注解只依赖 @codemirror/state，两边都能 import，
// 也不会出现第二份定义（REVIEW.md「同一语义两处真源」条）。
import { Annotation } from "@codemirror/state";

export const trustedLoad = Annotation.define<boolean>();

/** 崩溃备份恢复（change propose-table-selection-shape-dec09 tasks 6.1d）：`src/save-controller.ts` 的恢复路径以一条整篇替换
 *  写入备份，随后提示「已恢复」。cell 矩形上的事务层兜底（`src/rect-guard.ts`）按本 annotation 点名豁免——不带它，恢复会被
 *  拦下而提示照弹。 */
export const backupRestore = Annotation.define<boolean>();

/** 应用自己发起的文档改写（change propose-table-selection-shape-dec09 评审 r1 P1-1）：不是用户这一刻的按键 / 粘贴 / 拖放，而是
 *  应用替用户维护文档的写入——改名对账（`src/editor.ts` 的 `applySessionChanges`，经 `src/main.ts` 的 `retargetSession`）与
 *  粘贴 URL 后的异步标题升级。cell 矩形上的事务层兜底（`src/rect-guard.ts`）按本 annotation 点名豁免：拦下它们会静默丢掉
 *  磁盘上已经改过的引用（dirty 文档随后保存会写回旧名）。 */
export const appRewrite = Annotation.define<boolean>();
