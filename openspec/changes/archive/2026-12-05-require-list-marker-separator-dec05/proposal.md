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

## 节点 2：归档记录

记录日期：2026-12-05。五态各自独立，不以一项代替另一项。

### 状态分列

- **implemented = 是**：实现提交 `24acdb90` / `fc2374dd`；真机场景落点与输入通道修正 `efc23f55` / `ddfbfb02`。生产代码在 `fc2374dd` 后未再改动。
- **released = 否**：本批不打包，无 release 产物。
- **machine PASS = 是**：最终 `scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0；最终完整 `scripts/gate.sh visual` → `GATE RESULT: 15/15 PASS（SKIP 0）`，exit 0，含本地像素层且未更新基线；`pnpm test` → 2370 pass / 0 fail；`pnpm build` → PASS；`openspec validate --all --strict` → 40 passed / 0 failed；`scripts/docs-check.sh` → PASS。证据目录 `.local/missions/require-list-marker-separator-dec05/`，最终门禁日志 `gate-quick-final-ddfbfb02.log` / `gate-visual-final-ddfbfb02.log`。
- **native PASS = 是**：最终 r3 的 895 / 894 / 153 为 3/3 PASS，分别 18 / 33 / 21 条断言、0 失败，整轮 exit 0。证据 `.local/acceptance/2026-12-05-list-marker-separator-native-r3/`，运行日志 `native-r3.log`。
- **archived = 是**：归档提交 `c2903608`；`node scripts/openspec-archive-check.mjs --archived require-list-marker-separator-dec05` 输出 `PASS（1 条 MODIFIED，对比 32 段；人工恢复 0 段，声明认领 0 段）`。

### 归档前五要件

1. **方案已批准**：节点 1 通过（2026-12-05）。Alex 原话「好，采纳。请你安排。」；实现未改变已批准的分隔空白门控、不自动补字节及结构连续性边界。
2. **独立 reviewer 结论 clean / merge**：K3.1 Pro 最终 clean/merge 绑 `ddfbfb02353716566780959aa5b3e3cacae547f4`，无 findings；报告 `.local/reviews/list-marker-separator-dec05/final-code-review.md`。其后仅允许记录制品变化，不改生产代码。
3. **tasks 完成或有放弃理由**：归档前任务 3.1–3.5 全部完成；3.6 是归档后步骤，按任务原文保持未勾，不是放弃项。
4. **要求的门禁与真机证据通过**：quick 13/13、完整 visual 15/15、native 3/3 均 exit 0；证据指针见状态分列。
5. **规格对账无丢段**：delta = `editor-live-preview` 1 条 MODIFIED + 1 条 ADDED，REMOVED 是旧裸 marker requirement 的显式替换；机械核验确认 6 个 REMOVED Scenario 与 living 逐字相同、13 个 MODIFIED Scenario 无旧段丢失。归档前 archive-check 随 quick / docs-check 通过；backlog 队列保留且仅保留一条本 change 条目。

### 失败归类

- **产品缺陷**：实现与最终评审未发现新增未修产品缺陷。
- **测试 oracle / 驱动缺陷**：旧断言仍把无空格 `1.` 当候选；新 Chromium fixture / 嵌缩进 / Backspace 期望不符合同；895 的 x 落点少一次 ⌃E；895 的组合空格 + s 被 AX marker 换行序列化误判 partial，894 的空格键注入未落地。均已修正，最终 native 3/3 PASS。
- **环境 INVALID / 非本 change flake**：完整视觉中途出现 `m440-harness-image-card` 时序 flake，目标场景复跑与最终完整门禁均通过；不计本 change 产品 FAIL。
- **需求或视觉迭代**：本 change 是 Alex 批准的分隔空白门控，不是把回归改写成预期；未更新视觉基线。

反向必红：分别破坏活动无空格 reveal、首个分隔空白触发、真列表离开恢复、命令分流后，对应单测与 Chromium 断言均 exit 1；恢复后全绿。证据 `.local/missions/require-list-marker-separator-dec05/reverse-red/`。

### 归档后记录

- 实现合并：`0606f5d8`。合并后 master quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；真机 895 / 894 / 153 为 3/3 PASS（18 / 33 / 21 条断言、0 失败），证据 `.local/acceptance/2026-12-05-list-marker-separator-master-0606f5d8/`。
- 归档包装器：`Totals: + 1, ~ 1, - 1, → 0`；归档目录 `openspec/changes/archive/2026-12-05-require-list-marker-separator-dec05/`；修链 0 处，`openspec-links` PASS（728 条相对链接全部可达）。
- 归档提交：`c2903608`。归档后审计：`PASS（1 条 MODIFIED，对比 32 段；人工恢复 0 段，声明认领 0 段）`，证据 `.local/missions/require-list-marker-separator-dec05/archive-audit.log`。
- released 仍为否：本批不打包；push 与远端 CI 终态由批次收尾记录。
