# Proposal: 空态 tips 与 Harness 新建会话焦点

- Change ID: refine-pane-tips-session-focus-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（裁决），AI agent（起草与实现）

> 节点 1：**通过**（2026-12-06）。Alex 激活 `delegate` 并原话「采纳你的建议。请你安排。」；
> 批准范围为下文的四条改动与自裁结论。自裁记录：① Content pane tips 删除 Quote / Harness，
> 新增 Quick Open / Split Pane / Close Pane，顺序按既有槽位替换（Outline、Quick Open、
> Knowledge links、Split Pane、Close Pane）；② Harness 空态删除 D346 长提示，改为两条紧凑
> tips（⌘⇧A 展开 / 收起 + Quote to chat），复用既有空态容器与 token，不做大卡片；③ 键位
> 间距只加在 tips 展示层（`glyphOfToken` 的可选 `spaced`，默认 false），键位面板 / 文档不变；
> ④ 只在显式新建会话成功且世代 / vault 仍匹配时聚焦 composer，失败 / 迟到 / 切 vault / 历史
> 恢复不抢焦点。明确不更新视觉基线；像素变化只生成候选供 Alex 过目。

## Why

- Content pane 空态仍把 Quote / Harness 当作卖点，但 Quick Open、Split Pane 与 Close Pane 才是
  当前更常用的入口；旧 tips 的顺序与文案已与产品能力脱节。
- Harness 空态只有一句「与当前文档对话」的长提示，不告诉用户展开 / 收起面板与摘录入口；
  文案已成为弱引导。
- 显式新建会话后，用户通常要继续输入；当前成功回包不把焦点交回 composer，需要额外点击。

## What Changes

1. **Content pane tips**：`src/workspace-tips.ts` 的五条顺序改为 Outline、Quick Open、Knowledge
   links、Split Pane、Close Pane；删除 Quote / Harness 两条，新增三条产品特有动作。键位字形从
   `src/keys.ts` 的默认绑定动态派生，不在 tips 源码硬编码。
2. **Harness 空态 tips**：移除 D346 长提示，在既有 `.lumir-hp-empty` 容器内增加紧凑的两条 tips
   （⌘⇧A 展开 / 收起 Harness 面板、Quote to chat）；复用既有 CSS / token，不引入大卡片、按钮或
   输入框。旧文案零消费者后从文案表切断。
3. **tips 展示层键位间距**：`src/key-glyphs.ts` 的 `glyphOfToken` 增加默认 false 的可选 `spaced`；
   tips 使用 `⇧ ⌘ O` 形态，默认字形保持 `⇧⌘O` 逐字不变。键位面板、文档与分发层不受影响。
4. **显式新建会话焦点**：`startNewSession` 在 `harness_new_session` 成功、view 世代 / vault 仍匹配、
   `preserveComposerAcrossSessionSwitch` 之后聚焦 composer；保留文字 / 卡片 / Skill / 光标 / 撤销
   历史与草稿。失败、迟到回包、切 vault、恢复 / 切换历史会话不抢焦点。

## Non-goals

- 不新增 pane 命令、不改键位绑定、不做全局键位字形改版（只加 tips 的 spaced 展示档）。
- 不重做 Harness 空态的几何 / 字号基线，不引入大卡片、营销式设计或第二动作。
- 不在失败 / 迟到 / 切 vault / 历史恢复路径抢焦点，不改这些路径的既有语义。
- 不更新视觉基线；像素变化只生成候选截图，不 `--update`。
- 不改 backlog、不合并 / 推送 / 归档，不做最终真机。

## Impact

- specs：`pane-layout` 的「无标签文档 pane 的空工作区」、`first-run-onboarding` 的「首启工作区
  初始构成」、`harness` 的空态排版与新建会话焦点。
- code：`src/workspace-tips.ts`、`src/key-glyphs.ts`、`src/harness-panel.ts`、
  `src/harness-panel.css`、`src/copy-data.ts`、`文案-Copy.md`。
- tests：workspace tips / key glyph 单测、Harness 空态与 composer 会话保留 Chromium 场景、
  first-run / no-tab 视觉场景、真机 897。
- 关联约束：ADR 0003 §3（不改写源文件）、REVIEW.md「同一语义两处真源」「断言等价于子串」。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：已合并 | 实现 `f1971fd91f190e531abfc0a42bbb06e643e5d476`；合并 `79f23baf` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是：最终整栈 quick `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0 | `.local/missions/unify-document-navigation-dec06/gate-quick-after-ready-fix.log`；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0（`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`） |
| native PASS | 是：最终整栈场景 897 PASS | `.local/acceptance/2026-12-06-ux-navigation-final-r2/897-refine-harness-new-session-focus/status.txt` |
| archived | 是：归档提交 `39896a407d09afee097c753db4ae3430550f8f53`，`--archived` PASS、exit 0 | 3 条 MODIFIED / 对比 44 段 / 人工恢复 0 / 声明认领 0；`.local/missions/archive-ux-navigation-dec06/refine-audit.log` |

### 归档前五要件

1. 节点 1 已批；视觉候选由 Alex「批准更新基线」、正式基线由 Alex「批准正式基线」（2026-12-06）。
2. K3 独立终审 clean/merge 绑 `b03483b38b695ce83a0f282791291236b9440fd3`：`.local/reviews/refine-pane-tips-session-focus-dec06/final-independent-review.md`。
3. 实现、反向红、quick 与 native 任务均完成；仅最终归档项在归档时核销。
4. 最新 quick / native 见五态表；视觉更新 2167 passed / 0 failed / exit 0：`.local/missions/unify-document-navigation-dec06/visual-update-final.log`；完整 gate visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0：`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
5. 归档前对账与严格校验随 quick 通过；`docs/backlog.md` 本 change 队列条目唯一。
