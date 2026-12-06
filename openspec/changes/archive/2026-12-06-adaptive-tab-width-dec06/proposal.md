# Proposal: 标签的紧凑静止态与空间不足时的自适应收缩（Stage 1 + Stage 2）

- Change ID: adaptive-tab-width-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（授权与监督），AI agent（起草与实现）
- 节点 1: **通过**（2026-12-06）。Alex 原话：「采纳你的建议。请你安排。」（Stage 1）
- 节点 1（Stage 2）: **通过**（2026-12-06）。Alex 反馈：「Stage1 不够：关闭按钮右侧仍有空白，
  希望减少每个 TAB 不必要的浪费空间。」——这是对 Stage 2 方案的新批准，按「已裁决事项不等
  开工口令」直接实施，不需要再等口令。

## Why

1200px 窗口下，`chapter-XX-probe.md` 这类长名的 11 个标签已经溢出（实测 14px），12 个溢出 97px。
Stage 1 放开了**空间不足时的收缩**（`flex: 0 1 auto` + 状态 min-width），容量边界与横向滚动不再
只能靠整条滚动；但每个标签的静止态仍保留 Stage 1 之前的 chrome：右侧 padding 12、标签与关闭钮
之间 gap 7、图标 / dirty 点与文件名之间 gap 7。Alex 的反馈是：关闭按钮右侧仍有空白，Stage 1 不够，
希望减少每个 TAB 不必要的浪费空间。

Stage 2 因此只收紧这三处与「关闭钮右侧空白」直接相关的 chrome，并同步扣减状态下限；字体、高度、
关闭钮 / 图标尺寸、`max-width` 与标签之间的间隔全部不动，避免把「省空间」扩大成整体密度改版。

## What Changes

1. **Stage 1（已实现，保留）**：`src/style.css` 的 `.tab` 由 `flex: 0 0 auto` 改为 `flex: 0 1 auto`；
   `src/tabs.ts` 写 `is-dirty` / `is-readonly` 状态类；空间不足时按状态 min-width 收缩。
2. **Stage 2（本次）**：
   - `.tab` 右 padding `12px → 8px`，左 padding 保持 `12px`（按住 Command 的序号槽位）；
   - `.tab` 的 tab↔close gap `7px → 5px`；
   - `.tab-open` 内的 icon / dirty 点↔name gap `7px → 5px`；
   - 状态下限同步扣减：clean `calc(43px + 2.5em)`、dirty `calc(54px + 2.5em)`、
     lock `calc(58px + 2.5em)`、未来 dirty+lock 组合 `calc(69px + 2.5em)`。公式来自既有 chrome
     的逐项扣减（左 12 + 右 8 + 边框 2 + tab gap 5 + close 16 = 43；dirty + 圆点 6 + gap 5；
     lock + 图标 10 + gap 5；组合取两者之和），不另写无解释的魔术数。
   - **不改**：字号、29px 高度、16×16 关闭钮、dirty 点 / 锁图标、`max-width: 230px`、
     标签之间 4px 间隔（保留标签间辨识）。
3. **静止态判据翻转**：不再承诺「与 Stage 1 逐像素一致」，改为断言相对 Stage 1 chrome 的精确
   减少——clean `-6px`、dirty / lock `-8px`——并守住 name / close / dirty / lock 的几何不重叠。
4. **测试**：`tests/visual/scenes/adaptive-tab-width-dec06.spec.ts` 更新为 Stage 2 判据
   （静止态精确扣减、新下限 43/54/58、容量边界 11 容纳 / 12 起溢出、窄窗 / 双 pane、⌘ 序号、
   收缩态真实关闭点击）；`m149-tabs.spec.ts` 的溢出 precondition 注释与期望随 Stage 2 同步；
   `tab-dynamic-numbering-nov27.spec.ts` 的溢出夹具按当前最大滚动距离夹取，不再写死旧几何的 37px。
5. **视觉基线**：受影响候选（至少 single / dirty / two-tabs / overflow，以及 m303 titlebar、
   m320 pane-split 等实际受影响基线）产出到 `.local/reviews/adaptive-tab-width-dec06/`，
   **不 `--update`**；当前候选是 Stage 1 + Stage 2 的合成结果，替代旧 Stage 1 候选。
6. **反向红**：恢复右 padding / gap 必须让 Stage 2 宽度断言红；恢复 Stage 1 最小宽度必须让下限
   断言红。证据落主仓 `.local/missions/adaptive-tab-width-dec06/`。

## Non-goals

- 不缩字号、不缩 29px 高度、不缩 16×16 关闭钮、不缩 dirty 点 / 锁图标、不改 `max-width: 230px`。
- 不缩标签之间的 4px 间隔；不改变标签间距的辨识度。
- 不引入 JS 量宽、容器查询或新断点；不改变标签的打开 / 关闭 / 切换语义。
- 不改变 `ensureActiveVisible`、横向滚动承载、原生拖拽排序（仍不做）。
- 不更新视觉基线；候选由 Alex 过目后再决定。不跑完整 visual / 真机（主会话负责）。

## Impact

- 影响的 specs：`multi-tabs` 的 ADDED requirement「标签的紧凑静止态与空间不足时的自适应收缩」
  （Stage 1 + Stage 2 合并描述）。
- 影响的代码：`src/style.css`、`src/tabs.ts`（Stage 1 已有状态类；本次不改）、
  `tests/visual/scenes/adaptive-tab-width-dec06.spec.ts`、`tests/visual/scenes/m149-tabs.spec.ts`。
- 受影响的视觉基线：`tab-bar-single` / `tab-bar-dirty` / `tab-bar-two-tabs` /
  `titlebar-overflow`，以及实际运行确认的 m303 / m320 标题栏或整页基线。
- 关联约束：视觉基线人肉裁决、`REVIEW.md` 的「断言等价于子串 / 读不到当成空 / 基线被容差吞掉」
  条目、`ADR 0001` 的视觉门禁分层。

## Stage 1 自裁理由（历史）

- Stage 1 只改 flex 收缩与 min-width；静止态的 padding / gap / 字号 / 高度 / 关闭钮 / 图标 /
  max-width 全不变，可用元素级基线逐像素验证。
- 不引入 JS 量宽 / 容器查询：CSS flex + min-width 已满足溢出承载，且避免测量与布局的时序问题。
- Stage 2 当时因会改变静止态与设计 token 而留给产品 / 视觉裁决；Alex 2026-12-06 的反馈即该裁决。

## Stage 2 边界（本次自裁范围）

- 只动三处 chrome（右 padding、tab↔close gap、tab-open 内 gap）与由它们推出的 min-width。
- 静止态宽度减少按状态分类：clean 只受右 padding 与 tab gap 影响（-6）；dirty / lock 额外受
  tab-open 内 gap 影响（-8）。`max-width: 230px` 的标签在两种 chrome 下都可能仍取上限，因此
  精确扣减断言使用未触顶的自然宽标签；触顶标签只判几何不重叠。
- 容量断言按实测更新：Stage 2 下 11 个长名标签仍容纳，12 个开始溢出（Stage 1 的边界是 10/11）。

## 节点 2：归档记录

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：已合并 | 最终实现 `2087b0739b9f0b4a7169c7316f5817e0551eff45`；合并 `6bbee6a0` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是：最终整栈 quick `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0；相关结构 38/38 | `.local/missions/unify-document-navigation-dec06/gate-quick-after-ready-fix.log`、`.local/missions/adaptive-tab-width-dec06/structural-after-review-r2.log`；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0（`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`） |
| native PASS | 是：最终整栈 8/8 PASS | `.local/acceptance/2026-12-06-ux-navigation-final-r2/summary.md` |
| archived | 是：归档提交 `2ec68ed2da2cd26ae7b22ee7d56b132d9e1a6aa0`，`--archived` PASS、exit 0 | 0 条 MODIFIED / 0 段 / 人工恢复 0 / 声明认领 0；`.local/missions/archive-ux-navigation-dec06/adaptive-audit.log` |

### 归档前五要件

1. Stage 1 / Stage 2 节点 1 均已批；视觉候选由 Alex「批准更新基线」、正式基线由 Alex「批准正式基线」（2026-12-06）。
2. K3 独立终审 clean/merge 绑 `2087b0739b9f0b4a7169c7316f5817e0551eff45`：`.local/reviews/adaptive-tab-width-dec06/final-independent-review.md`。
3. 实现、反向红、结构、quick 与 native 任务均完成；仅完整视觉与最终归档项在门禁 / 归档时核销。
4. 最新 quick / native 见五态表；视觉更新 2167 passed / 0 failed / exit 0：`.local/missions/unify-document-navigation-dec06/visual-update-final.log`；完整 gate visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0：`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
5. 归档前对账与严格校验随 quick 通过；`docs/backlog.md` 本 change 队列条目唯一。
