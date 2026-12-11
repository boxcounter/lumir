# Proposal: 修复表格与代码块全屏「每次打开的初始滚动位置」缺陷

- Change ID: `fix-fullscreen-scroll-origin-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

你在桌面应用里观察到的现象是真实缺陷：打开表格 A 的全屏查看，横向滑到中间，关掉，再打开表格 B 的全屏查看，B 停在中间位置而不是最左。经探针复现与定位，代码块全屏有同一缺陷。

根因一句话：打开全屏时把滚动位置清零的代码，在「遮罩还处于隐藏状态」时执行；对隐藏元素设置滚动位置是空操作，浏览器不记录它；关闭时浏览器保存滚动位置、下次显示时恢复，于是 A 的位置带给了 B。

一个出人意料的发现：这个缺陷不是 macOS 系统 WebKit 独有，Chromium 和 WebKit 都会复现（探针读数两引擎都泄漏）。现有视觉测试没抓到，是因为它只测了「宽表之后接窄表」，窄表没有横向溢出，恢复的位置被自动钳到 0，恰好掩盖了缺陷。

## What Changes

1. `editor-live-preview`「表格放大全屏查看」MODIFIED：补一条不变量——每次打开遮罩时，内容器的初始滚动位置恒为原点（横向与纵向都是 0），与上一次打开无关。
2. `editor-live-preview`「代码块放大全屏查看」MODIFIED：补同一条不变量。

不变量条款见 `specs/editor-live-preview/spec.md`；修复方向（为什么把清零挪到显示之后）与测试计划见 `design.md`。

## Non-goals

- 不改变打开即持焦、关闭交还焦点、关闭时清选区这三条既有时序的语义（修复只是把清零动作挪到显示之后）。
- 不改变全屏内容的来源（表格深克隆 / 代码块按行重建）、不缩放、折行口径。
- 不新增任何配置项或命令。
- 不碰表格选区（`impl-table-selection-shape-dec10` 另一条线）的实现。

## Impact

- 影响的 specs：`editor-live-preview`（两个 MODIFIED requirement）。
- 影响的代码/系统：`src/table-fullscreen.ts` 与 `src/code-block-fullscreen.ts` 的遮罩装配——把滚动清零从「加载内容」挪到「显示遮罩」；纯前端，不动 Rust。
- 关联约束：ADR 0003 §3（不改写源文件）；ADR 0002 §6（打开路径零新增工作，清零本就存在、只是挪位置）。
- 依赖：无代码依赖；与表格选区 change 无文件重叠。

## 节点 1：提案评审（2026-12-11 已裁决）

Alex 原话：「批准。」（2026-12-11 21:00）。无价值/行为裁决点——把「每次打开都从原点开始」这一显然正确的不变量补进规格并修实现。依 AGENTS.md「已裁决事项不等开工口令」，实现随节点 1 通过后立项。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔commit hash；已合并写 merge hash〕 |
| released | 否 | 〔版本号 + release index；本批不打包写原因〕 |
| machine PASS | 否 | 〔GATE RESULT 原文行 + 退出码；或命令 + 计数 + 日志〕 |
| native PASS | 否 | 〔场景 id + .local/acceptance/... 的 status.txt；无真机项写原因〕 |
| archived | 否：待归档 | 〔归档提交 hash + --archived PASS 读数；归档前写「否：待归档」〕 |

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节。
