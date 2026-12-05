# Proposal: 有序空 marker 的列表反馈必须先有分隔空白

- Change ID: require-list-marker-separator-dec05
- 日期: 2026-12-05
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 节点 1：**通过**（2026-12-05）。Alex 原话「好，采纳。请你安排。」批准分隔空白门控及 proposal 所列全部裁决点；本 change 明确替代 `stabilize-list-editing-semantics-dec05` 裁决点 2 的“无空格也构成候选”子决策，其余结构连续性、通用新项规范化、loose 与多行降级合同不变。

## Why

输入 `1.` 后显示列表 marker，继续输入 `s` 后显示普通文本 `1.s`。只读生产判定与真 parser 已确认：`1.s` 在 CommonMark 中不是列表项，最终回到普通文本是正确的；问题是编辑器先显示了不应过早出现的列表反馈。

当前行为由两层规则共同形成：

- 文档首部的 `1.` 是真空列表项，活动行仍显示 marker；
- 段落后的 `1.` 由上次新增的裸候选显示 marker。

因此只撤回裸候选不完整。必须同时处理真列表活动空项的呈现，才能避免“先进入列表、下一字符又退出”的跳变。

本次事后审查还发现，现有 Chromium 用例已把“提交后回到字面文本”写成预期。这证明验证覆盖了状态变化，却没有审查中间态是否合理。相关证据与复盘见 `.local/reviews/list-no-space-continuation-dec05/postmortem.md` 和 `.local/probes/list-no-space-continuation-dec05/readings.json`。

## What Changes

1. **活动空 marker 以分隔空白作为列表反馈门槛**：当判据选区与有序空 marker 行相接，且 marker 后没有 ASCII 空格或 tab 时，该行 SHALL 显示原文，MUST NOT 隐藏源码、创建 marker widget、施加列表悬挂缩进或提供 marker 原子导航区间。真空项覆盖全部合法 `\d{1,9}[.)]` 编号，裸候选撤回仍只涉及原特判的 `1.` / `1)`。
2. **第一个分隔空白触发反馈**：输入第一个 `[ \t]` 后，活动行才恢复既有 marker widget 与悬挂缩进；后续空白逐字保留，NBSP、全角空格等 Unicode 空白不计入分隔符。
3. **区分真列表与裸候选生命周期**：真空列表在光标离开后恢复正常渲染；段落后无空格形态不再是裸候选，保持原文。文档在任何门控变化中逐字节不变。
4. **命令与呈现同源**：段落后无空格形态恢复普通文本命令，不触发整 marker Backspace、Enter 空项退出或列表 IME 内容起点闸门；真空列表的结构命令仍按真列表处理，不因活动行 reveal 改变。
5. **补全连续输入验证**：按 `1` → `.` → 普通字符 / CJK / 空格 / tab 的序列断言文档、原文、widget、悬挂缩进、隐藏区间、选区和稳定终态，并覆盖 Backspace、undo/redo、粘贴、直接装载、caret 往返及 IME 全生命周期。活动无空格真空项没有 `hidden.to`，普通输入与 IME 走普通文本路径；Enter、真列表 Backspace、编号等结构命令仍按真列表处理。

本条是既有“每个可见列表项恰有一个 marker widget”与悬挂缩进要求的**唯一例外**：活动无空格真空项没有 `hidden.to`，普通输入与 IME 走普通文本路径，不属于列表内容起点；Enter、真列表 Backspace、编号等结构命令仍按真列表处理，带分隔空白候选继续走既有 L6。其它要求及非活动无空格真空项继续适用。

## Alex 裁决点

| # | 裁决点 | 推荐 | 备选与否因 |
|---|---|---|---|
| 1 | 无空格空 marker 的活动反馈 | **先显示原文，首个空格 / tab 后才显示 marker**；真空列表离开恢复渲染，裸候选撤回 | 仅撤回裸候选会漏掉文档首部真列表闪现；保持现状会保留不可预测的中间态 |
| 2 | 是否自动补分隔空白 | **不自动补字节** | 自动补空格会让字面 `1.s` 难输入，并改变 IME / 粘贴 / undo 的编辑粒度 |
| 3 | 分隔符范围 | **首个 ASCII 空格或 tab**；后续空白逐字保留 | NBSP / 全角空格不计入，避免把非 Markdown 分隔符当成列表入口 |

## Non-goals

- 不改变已有列表结构连续性、通用新项前缀与分隔规范化、loose 保留、B4 多行降级或编号规则。
- 不自动插入空格，不修改 CommonMark / lezer 解析语义，不统一其它 Markdown 构造的显露规则。
- 不改变带分隔空白的裸 marker Backspace / Enter / IME 合同，不改变真列表结构命令。
- 不在本 change 处理表格 Enter、无序 / 任务列表意图或派生状态复盘中的其他候选问题。

## Impact

- 影响的 specs：`editor-live-preview` 的裸 marker requirement；专项合同 `docs/specs/lists.md`。
- 影响的代码/系统：预计 `src/preview/lists.ts` 的呈现与隐藏区间判定，以及对应单元、Chromium 和真机验收场景。
- 关联约束：ADR 0003 §3 源文件铁律；`docs/process/rendering-defect-contract-first.md`；REVIEW.md「断言等价于子串」与「同一语义两处真源」。

## 节点 2：归档记录（实现完成后填写）

记录日期：2026-12-05。状态分列如下（五态各自独立，不以一项代替另一项）：

- **implemented**：是。mission 分支 `feat/require-list-marker-separator-dec05`（基线 `006a805b`），实现提交 `fc2374dd`（前置实现提交 `24acdb9`）；未 merge / 未 push。
- **released**：否。本批不打包，无 release 产物。
- **machine PASS**：是。`pnpm test` → 2370 pass / 0 fail；`pnpm build` → PASS（tsc + vite build）；`openspec validate --all --strict` → `Totals: 40 passed, 0 failed`（exit 0）；`scripts/docs-check.sh` → PASS（exit 0）；`scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`（exit 0）；本地完整视觉 `LUMIR_VISUAL_PORT=1491 scripts/visual/run.sh` → `2121 passed` / 13 skipped（exit 0）。证据：`.local/missions/require-list-marker-separator-dec05/`（`pnpm-test.log` / `openspec-validate.log` / `docs-check.log` / `gate-quick.log` / `visual-full-rerun2.log` / `isolation-runs.log`）。
- **native PASS**：否（未跑，不记 PASS）。新增 `scripts/acceptance/scenarios/895-list-marker-separator-dec05.md`（`1.` + 普通字符、`1.` + 空格 + 普通字符、caret 离开与精确落盘、`2.` / `9)` 同形），并更新 894 / 153；真机由主会话在 WKWebView 执行，本 mission 未操作安装版。
- **archived**：否。待独立评审、归档前对账与归档；本 mission 不 merge / 不 archive。

失败四类归因（2026-11-27 口径）：

- **产品缺陷**：0。
- **测试 oracle 缺陷**（不计产品 FAIL，均已修正）：
  1. 旧单测 / 独立模型仍把无空格 `1.` / `1)` 当候选，与新合同相反——改为撤回候选 + 原文矩阵；
  2. 新 Chromium 用例的 fixture 起点（`para\n` 带尾随换行）、嵌套原文期望（漏算行首缩进）、真列表 Backspace 期望（按单字素而非既有整 marker 删除）不符真实行为——修正期望；
  3. `markdown-editing-stability` 的嵌套新组首帧仍期望 `.` 后立刻出 marker——改为「`.` 后原文、首个分隔空白出 marker」；
  4. 全量视觉首次 `gate visual` 因 2 条上述过期期望 exit 1（`GATE RESULT: 14/15 PASS`）；修正后第二次全量运行只剩 `m440-harness-image-card` 的时序 flake（单测同场景 3× 复跑全过，与列表无关），第三次全量 `2121 passed` exit 0。
- **环境 INVALID**：0。
- **需求或视觉迭代**：本 change 是 Alex 已批准的分隔空白门控（列表反馈语义变更），不属于回归；旧行为固化的断言按新合同更新。

反向必红（**故意破坏的自验，不是产品缺陷**）：分别破坏活动无空格 reveal、首个分隔空白触发、真列表离开恢复、命令分流后，对应单测与 Chromium 断言均 exit 1；恢复后 `green-unit.log` / `green-visual.log` exit 0。证据：`.local/missions/require-list-marker-separator-dec05/reverse-red/`。

归档前对账：本 mission 不归档；`openspec validate` 与 `docs-check`（含归档对账门禁模式）已通过，独立评审 / 归档由主会话继续。
