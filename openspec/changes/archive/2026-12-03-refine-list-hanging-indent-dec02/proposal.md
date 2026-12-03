# Proposal: 列表每层缩进由 +2 个 marker 单位降为 +1

- Change ID: `refine-list-hanging-indent-dec02`
- 日期: 2026-12-02
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 前序：CommonMark 显示编号已落地并归档（实现 `73439b20`，合并 `45c01501`，归档提交 `d6c3f75c`；
  change `change-commonmark-ordered-list-display-dec02`）
- 节点 1：Alex 2026-12-02 已同意——另立视觉 change，将列表每层额外缩进 +2 降为 +1；
  不新增配置，不改源码缩进；节点 1 通过。
- 视觉候选裁决：Alex 2026-12-03 对三主题（light / dark / eink）的 before / after / diff 候选
  （主仓 `.local/reviews/list-hanging-indent-dec02/`）明确「通过」，批准 **+1 的实际效果**。
  批准范围**仅限候选图展示的变化**（深度 ≥2 的列表行每层横向收紧 1 个单位，深度 1 与非列表
  内容不动），**不扩大为允许候选外的任何变化**。现有视觉基线未改；K3 独立复核
  （clean / merge，bound `d6a9e891`，`k3-verdict.md` 同目录）确认目标 diff 不涉及既有
  baselines。

## Why

现行嵌套列表的内容列递推是「父组内容列 + **2 个 marker 宽度单位** + 本层 marker 宽」
（`src/preview/lists.ts` 的 `groupContext`）。在正文锚 15px、标记字号 13.5px 的默认排版下，
每多一层，正文比父层再多缩进约 2 个数字宽（≈16px）——多层列表（3–4 层）在窄栏里可用宽度
消耗过快，观感上也比 CommonMark 渲染器（Obsidian / GitHub / Typora，每层一个 marker 宽）
更松。Alex 2026-12-02 dogfood 时判定层级间距偏大，要求在**不改源码缩进、不新增配置**的
前提下，把每层额外缩进降为 **1 个 marker 宽度单位**。

这是渲染层的显示口径调整，不是解析语义变更：文档里的源码缩进（TAB / SHIFT+TAB 写入的空格、
Enter 续行）逐字节不变，解析树里的嵌套深度也不变；只有渲染出的内容列（`--lp-list-body`）
及其悬挂缩进随之收紧。

## What Changes

1. **新增 requirement「嵌套列表悬挂缩进的内容列递推」**（capability `editor-live-preview`）：
   任意列表项行的内容列 SHALL 递推——顶层 = 本组 marker 宽；嵌套 = 父组内容列 + **1 个 marker
   宽度单位** + 本组 marker 宽。系数恒为 1，MUST NOT 随层级 / 列表类型（ul / ol / task）/
   marker 位数（1 / 9 / 10 / 100）/ 字号 / 主题改变，MUST NOT 新增配置项。
2. **实现**：`src/preview/lists.ts` 的 `groupContext()` 把嵌套增量从 `2` 改为 `1`；后续
   `body = context.indent + shape.width`、marker 宽度 / 编号 / 组扫描 / 编辑 / 保存 / CommonMark
   解析判定一律不动。
3. **机器断言（先红后绿）**：新增单元测试 `tests/unit/list-hanging-indent.test.ts`（1–4 层 ×
   ul / ol / task × marker 1 / 9 / 10 / 100，断言递推与「父内容列 → 子 marker 左缘 = 1 单位」），
   新增视觉场景 `tests/visual/scenes/lists-hanging-indent.spec.ts`（真实渲染下断言内容列递推、
   marker 右缘与正文悬挂对齐、文档字节与解析深度不变；覆盖 light / dark / eink 与字号变化）。
4. **候选图**：before / after / diff 落主仓 `.local/reviews/list-hanging-indent-dec02/`，
   供 Alex 人肉裁决；**不更新像素基线**（基线更新是人肉裁决点，归后续 mission）。
5. **质量合同不加条款**：`docs/specs/lists.md` 文件头明确把「悬挂缩进像素」排除在该文件的
   管辖面之外，本条不变量落在 OpenSpec requirement（`editor-live-preview`），不另立第二真源。

## Non-goals

- **不改源码缩进**：TAB / SHIFT+TAB（`src/list-indent.ts` 的行模型）、Enter 续行、保存载荷与
  磁盘字节都不变；源码里的嵌套缩进仍是 CommonMark 要求的列数，不随渲染口径改写。
- **不改解析语义**：哪些行构成嵌套列表仍由 lezer / CommonMark 决定；不把解析后的嵌套深度
  压平，也不按渲染列反推源码结构。
- **不新增配置项**：没有「列表缩进系数」开关；系数 1 是渲染口径的一部分。
- **不改 marker 宽度 / 编号 / 字号档 / glyph / 颜色**：`groupItemShape`、canvas 测量、
  `MARKER_FONT_RATIOS`、CommonMark 显示编号、任务标记的 3.5 单位宽度一律不动。
- **不改其他列表相关几何**：裸 marker 行、lazy continuation 行、引用内列表的渲染归属、
  光标几何（C1）、纵向几何（L8）均不变；引用内列表只是随同一份内容列递推自然收紧。
- **不在本 mission 更新视觉基线**：候选图只作裁决材料。

## Impact

- 影响的 specs：`editor-live-preview`（新增 1 条 requirement）。
- 影响的代码 / 系统：`src/preview/lists.ts`（`groupContext` 的嵌套增量一处）；渲染出的
  `--lp-list-body` / `--lp-list-marker` 行内样式随递推变化。
- 影响的测试：新增 1 个单元文件、1 个视觉场景；既有列表单测（`list-group-estimate` 等）与
  列表视觉场景（`lists`、`render-quote-list`、`markdown-editing-stability`）的断言口径不变，
  只需实跑确认仍绿。
- 关联约束：ADR 0003 §3（不改写源文件铁律）；
  [rendering-defect-contract-first.md](../../../../docs/process/rendering-defect-contract-first.md)
  （先写可证伪的不变量 + 属性测试）；
  [tests/visual/README.md](../../../../tests/visual/README.md) 的基线更新纪律。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现提交 `859772c4`（`src/preview/lists.ts` 的 `groupContext` 一处 + 测试 + 规格）；合并提交 `75c13016de1c5b102e32b46b384ce667428468c1`（K3 绑定 tip `d6a9e891925e36ab6453a36bfeba5212a3586e68`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | mission 读数：`validate --all --strict` 42/42、`pnpm test` 2255/2255、`tsc --noEmit` 退出 0、`docs-check` PASS、目标视觉 `scenes/lists-hanging-indent.spec.ts` 3 passed（light/dark/eink）+ 相关列表视觉 27 passed（`.local/probes/list-hanging-indent-dec02/`）；两 change 合并后集成档 `GATE RESULT: 14/15 PASS（SKIP 0）`——唯一 FAIL `cargo-test` 为 withdraw 回滚测试偶发（1307 passed / 1 failed），`visual-regression` PASS（1516s）（`.local/missions/list-hanging-indent-dec02/gate-visual-integrated-r2.log`），lib 全量复跑 `1308 passed / 0 failed`（同目录 `cargo-test-lib-retry.log`）；master push `31425acf` 的 docs-check / visual / perf CI 均 success（runs `46998058686` / `46998058568` / `46998058560`） |
| native PASS | 不适用 | AX 为源码口径，不提供内容列 / 悬挂缩进几何；几何 oracle 在 chromium DOM / Playwright，既有验收场景无该断言（tasks 4.6） |
| archived | 是 | 归档提交 `1ec0b0b5`；`--archived` PASS（0 条 MODIFIED / 0 段 / 人工恢复 0 / 声明认领 0） |

**归档前五要件事实（2026-12-03 归档期核对）**：

1. 方案已批准：Alex 2026-12-02 同意另立视觉 change、+2 → +1、不新增配置、不改源码缩进，
   节点 1 通过；实现期无 scope 扩张（只改 `groupContext`）。视觉候选另经 Alex 2026-12-03
   批准（范围仅限候选图展示的 +1 效果，见文件头「视觉候选裁决」）。
2. 独立 reviewer 结论：K3 复核 clean / merge（bound `d6a9e891`，P1=0 / P2=0 / P3=0，
   `k3-verdict.md` 同目录）；本记录提交只做裁决归档、不改代码 / 测试 / spec delta，归档批次
   按当时 tip 复核绑定。
3. tasks：全部勾选；4.7 的候选图已落主仓且既有基线保持不动（2026-12-03 Alex 批准，范围仅限
   候选图展示的 +1 效果），4.10 记录视觉裁决；无放弃项。
4. 门禁与证据：见上表 machine PASS——mission 读数与两 change 合并后的集成档都在；集成档
   `cargo-test` 的 withdraw 偶发红由 lib 全量复跑 `1308 passed / 0 failed` 收口，
   `visual-regression` PASS；无真机项（native 不适用，理由见 tasks 4.6）。
5. 规格对账（归档前读数）：delta 全部为 `## ADDED Requirements`（无 MODIFIED 整块替换风险）；
   `openspec-archive-check.mjs` 门禁模式 PASS（扫过 10 份 delta，7 条 MODIFIED，对比 109 段，
   无静默丢段；已完成 change 均有唯一条目）；`validate --all --strict` 40 passed / 0 failed
   （CommonMark change 归档后的读数）；`docs-check.sh` PASS；`docs/backlog.md` 有且仅有一条本
   change 条目。

**归档后记录（2026-12-03 09:37 CST）**：

- **归档提交**：`1ec0b0b5`。
- **包装器输出**：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 1 added`）；`Totals: + 1, ~ 0, - 0, → 0`；归档为 `2026-12-03-refine-list-hanging-indent-dec02`。
- **修链**：`归档后修链 2 处（扫过 4 篇 Markdown / 2 条相对链接）`——proposal.md:70 `../../../docs/process/rendering-defect-contract-first.md → ../../../../docs/process/rendering-defect-contract-first.md`；:72 `../../../tests/visual/README.md → ../../../../tests/visual/README.md`。`openspec-links: PASS（校验 728 条相对链接，全部可达）`。
- **`--archived`**：`PASS（openspec/changes/archive/2026-12-03-refine-list-hanging-indent-dec02：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`。

