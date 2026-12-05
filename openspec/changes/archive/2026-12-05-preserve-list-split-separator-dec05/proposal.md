# Proposal: 列表正文起点拆分时保留旧空项的分隔空白

- Change ID: preserve-list-split-separator-dec05
- 日期: 2026-12-05
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 节点 1：**通过**（2026-12-05）。Alex 原话「采纳你推荐的方案，请你安排。」；批准范围为：保留手动输入 `1.` → `1.s` 的分隔空白门控，调整 Enter 正文起点拆分留下无空格旧空项的规则，只改显式编辑事务，不做存量迁移。

## Why

在 `1. alpha` 的正文起点连续按 Enter，当前生产命令依次得到 `1.\n2. alpha`、`1.\n2.\n3. alpha`。上游 CodeMirror 拆分时删除旧行光标前的尾随空白，旧 item 因正文下移而变空，同时失去 marker 后的分隔空白。

这些无空格空项在已有列表中是合法 CommonMark，但会命中 `require-list-marker-separator-dec05` 的活动原文例外：非活动行显示 marker，caret 进入后显示 `5.` 原文并取消悬挂缩进。手动输入门控解决了真实问题，不应撤回；需要修正的是 Enter 产生无空格旧空项的源码生成规则。

## What Changes

1. **旧空项保留分隔空白**：已有有序项在首个非空 Paragraph 内容起点拆分、且原项正文全部移至新 item 时，命令 SHALL 在原 marker 后保留拆分前的分隔空白（普通空格 / tab / 多空白），普通形态为 `1. \n2. alpha`。规则适用于文档首部、空行后、段落后、非首项、引用、嵌套及组合容器，不再只覆盖首项合法化形态。
2. **同一事务与单一补丁入口**：旧空项与新 item 的分隔空白、必要空行、前缀、编号及后代缩进继续合并在一次 Enter 事务中。既有首项合法化路径不得与通用补丁重复插入分隔空白；一次 undo 完整还原文档与选区。
3. **稳定呈现由源码形态自然成立**：Lumir 新生成的旧空项带 `[ \t]`，caret 进入时不命中无空格原文例外，既有 marker 与悬挂缩进保持稳定。相同文档与选区的稳定终态不依赖输入历史。
4. **覆盖连续拆分**：新增连续正文起点 Enter 的精确源码、真语法树、marker、选区与 undo/redo 判据，并更新真机场景验证 WKWebView 的逐字落盘和活动行呈现。

## Non-goals

- 不撤回或绕过手动输入的分隔空白门控；输入 `1.` 时不自动补空格，继续输入 `s` 仍得到普通文本 `1.s`。
- 不全局格式化、不迁移存量无空格空项；直接装载的 `5.` 在活动行仍按既有原文例外处理。
- 不改变真正空项上的 Enter 退出、嵌套凸级、Backspace、IME、显示编号或 CommonMark 解析规则。
- 不改变目标列表内部 tight / loose，不扩大必要空行规则的适用面，不引入新的渲染状态或编辑历史特判。
- 不处理其他 Markdown 构造，不更新视觉基线，不打包发布。

## Impact

- 影响的 specs：`editor-live-preview` 的「有序列表 Enter 的结构连续性与稳定终态」。
- 影响的代码/系统：`src/enter-indent.ts` 的拆分事务补丁；`docs/specs/lists.md`；独立编辑模型、单元 / Chromium 场景与真机场景 894。
- 关联约束：ADR 0003 §3 源文件铁律；`docs/process/rendering-defect-contract-first.md`；REVIEW.md「同一语义两处真源」「断言等价于子串」。

## 节点 2：归档记录

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现 `67d976e62e5449e322176a4e4d26818b08e168ac`；提案 `72eaad41` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是 | 最终 quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0；`pnpm test` 2371/2371；validate 40/40；日志在 `.local/missions/preserve-list-split-separator-dec05/` 的 `gate-quick-final-67d976e6.log` / `gate-visual-final-67d976e6-r2.log` |
| native PASS | 是 | 894 最终 42 断言 / 0 失败；895 / 153 回归分别 18 / 21 断言、0 失败。证据 `.local/acceptance/2026-12-05-list-split-separator-native-final/` 与 `2026-12-05-list-split-separator-native-r2/` |
| archived | 是 | 归档提交 `017b1dc5`；`--archived` PASS（1 条 MODIFIED / 16 段 / 人工恢复 0 / 声明认领 0），日志 `.local/missions/preserve-list-split-separator-dec05/archive-audit.log` |

### 归档前五要件

1. **方案已批准**：节点 1 通过（2026-12-05），Alex 原话「采纳你推荐的方案，请你安排。」；实现未改变手动输入门控、存量不迁移或空项退出边界。
2. **独立 reviewer 结论 clean / merge**：K3.1 Pro clean/merge 绑 `67d976e62e5449e322176a4e4d26818b08e168ac`，无 P1/P2；报告 `.local/reviews/preserve-list-split-separator-dec05/k3-verdict.md`。其后仅记录制品变化，不改生产代码。
3. **tasks 完成或有放弃理由**：1.1–2.5 全部完成；2.6 是归档后步骤，按任务原文保持未勾，不是放弃项。
4. **门禁与真机证据通过**：quick 13/13、完整 visual 15/15、native 894/895/153 均通过；新增 native 精确断言分别完成反向必红与恢复绿色，证据见 `native-reverse-red.md`。
5. **规格对账无丢段**：delta = `editor-live-preview` 1 条 MODIFIED；归档前 archive-check 随 docs-check / quick 通过，validate 40/40；backlog 归档队列有且仅有一条本 change 条目。

### 失败归类

- **产品缺陷**：最终实现与评审无未修 P1/P2。
- **测试 oracle 缺陷**：无遗留；反向红轮均为故意改错期望，不计产品 FAIL。
- **环境 INVALID**：真机 r1 被非在途主仓开发实例挡住，按归属规则正常 ⌘Q 后复跑通过；一次 visual 重跑发生浏览器 MachPortRendezvousServer 启动失败并导致 733 项级联失败，现场清理后首个失败场景单独 PASS，完整复跑 15/15。上述均不计产品 FAIL。
- **需求或视觉迭代**：本 change 是 Alex 批准的 Enter 分隔空白行为调整，不更新视觉基线，不作为回归计数。

### 归档后记录

- 实现合并：`fc890901`。合并后 master quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`gate-quick-master-fc890901-r2.log`）；真机 894 / 895 / 153 为 3/3 PASS（42 / 18 / 21 条断言、0 失败），证据 `.local/acceptance/2026-12-05-list-split-separator-master-fc890901/`。
- 归档包装器：`Totals: + 0, ~ 1, - 0, → 0`；归档目录 `openspec/changes/archive/2026-12-05-preserve-list-split-separator-dec05/`；修链 0 处，`openspec-links` PASS（728 条相对链接全部可达）。
- 归档提交：`017b1dc5`。归档后审计：`PASS（1 条 MODIFIED，对比 16 段；人工恢复 0 段，声明认领 0 段）`，证据 `.local/missions/preserve-list-split-separator-dec05/archive-audit.log`。
- released 仍为否：本批不打包；push 与远端 CI 终态由批次收尾记录。
