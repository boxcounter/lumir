# Proposal: Harness 空态 tips 增加第三条「新建会话」（⌘⇧N）

- Change ID: add-harness-new-session-tip-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：通过。Alex 2027-01-01 16:10 原话：「我希望“新建会话”这个快捷键也出现在harness pane的tips里面……这个基线我就通过了，不用等我审批，不用卡在我这儿」。范围严格限于：Harness 空态 tips 从两条改为三条，第三条是「新建会话」（⌘⇧N，`harness.new-session`），放在末位；因此变化的视觉基线已由 Alex 预先批准，仍逐张核对「只多了一条 tips」。

## Why

change `add-harness-new-session-key-jan01` 给新建 harness 会话加了 ⌘⇧N，但 Harness 空态 tips 只列 ⌘⇧A（面板）与 ⌘⇧H（会话列表）两条，新键没有可发现的入口。Alex 要求把它也放进 tips。

## What Changes

- `harness`「Harness 空态 tips 与显式新建会话焦点」MODIFIED：tips 从两条改为三条，第 3 条「新建会话」（⌘⇧N，`harness.new-session`，说明「开始新的对话。」/ "Start a new chat."）；两个场景的「恰好两条」「只有两条」随之改为三条。
- `harness`「Harness composer、空态与运行提示排版」MODIFIED：正文与场景里「两条 tips」的引用改为三条，其余逐字不动（避免 living spec 新旧表述并存）。
- 文案：新增 D1640（标签「新建会话」/ "New session"）、D1641（说明）。键位字形仍从默认绑定表派生。
- 重新生成 lumir skill（AI 入口）。

## Non-goals

- 不改 content pane 的四条 tips，不改 tips 的样式与结构。
- 不改 ⌘⇧N 命令本身；不碰 `add-harness-new-session-key-jan01` 新增的「新建会话的键盘入口」requirement。

## Impact

- 影响的 specs：harness
- 影响的代码：`src/workspace-tips.ts`、`src/copy-data.ts` + `文案-Copy.md`、`src/harness-panel.ts`（注释）
- 测试：单测 `tests/unit/workspace-tips.test.ts`；视觉场景 `harness-composer-tips-dec17` / `harness-session-picker-key-dec15` / `slim-chrome-tips-modeline-dec19` / `harness-new-session-key-jan01` / `m303-harness-panel`；真机场景 1370、1307 加第 3 条判据，其余场景只改注释口径
- 视觉：Harness 空态多一条 tips；含 Harness 空态的整页基线随之变化（清单见 tasks 3.5）
- 依赖：承接 `add-harness-new-session-key-jan01`（`harness.new-session` 命令与默认绑定来自它）

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支） | 分支 `feat/harness-tips-new-session-jan01`，见完工报告 |
| released | 否 | 本批不打包 |
| machine PASS | 见 tasks 3.x | `GATE RESULT` 原文见完工报告 |
| native PASS | 否：待 lead 合并后统一真机跑批 | 场景 1370、1307 |
| archived | 否：待归档 | — |
