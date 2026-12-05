# Proposal: grid 表格内的 Enter 改为同列下一行导航

- Change ID: fix-grid-table-cell-enter-dec05
- 日期: 2026-12-05
- 角色: Alex Lee（授权与监督），AI agent（起草与实现）

> 节点 1：**通过**（2026-12-05）。Alex 激活 `delegate` 并要求「请你更新报告，并继续推进落实」，明确授权常规交互决策由 agent 自裁。本 change 选择 org-table 的 `RET` 下一行语义，理由是它保持 GFM grid、不写额外字节、不引入多行 cell 或增删行特性；末行不自动建行。该自裁与理由在此明示，不冒充 Alex 已看过本提案后逐项批准。

## Why

当前 md grid 表格 cell 内的折叠 Enter 落入散文裸换行回落。它可能让表格降级为源码，也可能在 grid 仍存在时把数据移入幻影行。比如 `| c | d |` 在 `c` 后按 Enter 得到 `| c\n| d |`；表仍在，但 `d` 从原行第二列移到新行第一列。仅检查 Table 节点或 grid 是否存在无法发现这种错位。

报告已把该缺口列为 P0。只禁止裸换行但让 Enter 完全 no-op 会让真机无法区分正确行为与丢键，因此需要可观测的导航后件。

## What Changes

1. **grid 内不插入裸换行**：Enter 与 Shift-Enter 在矩形且未降级的 grid 表格块内 MUST NOT 向文档插入 `\n`，不得拆散 grid 或造成数据错位。
2. **折叠 caret 下移同列**：光标位于 cell 内容区时，Enter / Shift-Enter SHALL 移到下一数据行的同列 cell 内容起点；表头进入第一数据行。已是最后数据行时原地不动。分隔行、管道 / 空隙及块内其他位置保持原位，文档逐字节不变。
3. **选区与配置边界**：与 grid 表块相交的非空选区按 Enter / Shift-Enter 时消费按键但保持文档与选区不变，防止换行替换破坏 grid。行为不受 `editor.auto_indent` 影响；纯选区事务不新增撤销步；只读会话不产生文档变更。
4. **复用唯一表格模型**：通过 `findTables` / `cellClamp` / `cellContentRange` 的既有 grid、row、slot 与内容边界判定实现纯函数，不另写 pipe 正则解析，不改渲染或 DOM 回读闸门。
5. **合同与验证**：删除矩阵中 table-cell Enter 的“无合同”N/A，补显式位置 / 容器 / 选区 / 配置测试、Chromium 真实编辑器与 WKWebView sentinel 落盘验收。

## Non-goals

- 不在 cell 内插入或渲染 `<br>`，不引入多行 cell。
- 不新增 / 删除表格行列；末行 Enter 不自动建行。
- 不改变降级 / 非矩形表的源码编辑；这些形态继续允许普通换行。
- 不改变表格外 Enter / Shift-Enter、列表 / 引用续行、IME 组合期事件规则或 `Tab` 的既有作用面。
- 不处理当前未启用的多光标，不改 CommonMark / GFM 解析器，不更新视觉基线，不打包发布。

## Impact

- 影响的 specs：`editor-live-preview` 的「Enter 换行与自动缩进」。
- 影响的代码/系统：`src/enter-indent.ts`、`src/cell-geometry.ts` 与 `src/editor.ts` 的 Enter / Shift-Enter 装配；独立模型、状态矩阵、Chromium 与真机验收。
- 关联约束：ADR 0003 §3 源文件铁律；ADR 0006 的 Emacs keybinding PKM 定位；org-mode `org-table-next-row` 先例；REVIEW.md「同一语义两处真源」「读不到当成空」。

## 节点 2：归档记录

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现 `3d1fa46c`；P2 返修 `ca27de9e3e1a30f02a49f70888c89799e28b6454` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是 | quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0；`pnpm test` 2382/2382；validate 40/40。日志 `.local/missions/fix-grid-table-cell-enter-dec05/gate-quick-ca27de9e.log` / `gate-visual-ca27de9e.log` |
| native PASS | 是 | 896 最终 19 断言 / 0 失败；03 / 59 回归分别 15 / 29 断言、0 失败。证据 `.local/acceptance/2026-12-05-grid-table-enter-native-final/` 与 `2026-12-05-grid-table-enter-native-r2/` |
| archived | 是 | 归档提交 `87eb16a2`；`--archived` PASS（1 条 MODIFIED / 32 段 / 人工恢复 0 / 声明认领 0），日志 `.local/missions/fix-grid-table-cell-enter-dec05/archive-audit.log` |

### 归档前五要件

1. **方案已批准**：Alex 通过 `delegate` 授权常规交互自裁；选择有 org-table 先例的下一行同列导航，理由与边界已在本提案节点 1 明示。
2. **独立 reviewer 结论 clean / merge**：K3.1 Pro 最终 clean/merge 绑 `ca27de9e3e1a30f02a49f70888c89799e28b6454`；初轮 P2 多字节 oversize 与内部 pipe 归属均已修复，剩余场景疑点经真实生产链路复核后撤回。
3. **tasks 完成或有放弃理由**：1.1–2.5 全部完成；2.6 是归档后步骤，保持未勾，不是放弃项。
4. **门禁与真机证据通过**：quick 13/13、完整 visual 15/15、native 896/03/59 全绿；native 哨兵在“只消费不移动”变异下精确判红，恢复后 PASS，见 `native-reverse-red.md`。
5. **规格对账无丢段**：delta = `editor-live-preview` 1 条 MODIFIED；MODIFIED 保留全部旧 requirement 与 Scenario；archive-check / validate / docs-check 通过，backlog 队列仅一条本 change 条目。

### 失败归类

- **产品缺陷**：初轮 oversize 与内部 pipe 两个 P2 已修复并反向验证；最终无未修 P1/P2。
- **测试 oracle / 驱动缺陷**：896 首轮大写 Q 被注入为小写 q，修正为小写 sentinel；不属于产品 FAIL。
- **环境 INVALID / 非本 change flake**：`link-suggest` 计时在负载下偶发超预算，目标与全量复跑通过；不计本 change 产品缺陷。
- **需求或视觉迭代**：本 change 是报告授权的表格导航行为合同，不更新视觉基线。

### 归档后记录

- 实现合并：`15cc4abe`。合并后 master quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；真机 896 / 03 / 59 为 3/3 PASS（19 / 15 / 29 条断言、0 失败），证据 `.local/acceptance/2026-12-05-grid-table-enter-master-15cc4abe/`。
- 归档包装器：`Totals: + 0, ~ 1, - 0, → 0`；归档目录 `openspec/changes/archive/2026-12-05-fix-grid-table-cell-enter-dec05/`；修链 0 处，`openspec-links` PASS（728 条相对链接全部可达）。
- 归档提交：`87eb16a2`。归档后审计：`PASS（1 条 MODIFIED，对比 32 段；人工恢复 0 段，声明认领 0 段）`，证据 `.local/missions/fix-grid-table-cell-enter-dec05/archive-audit.log`。
- released 仍为否：本批不打包；push 与远端 CI 终态由批次收尾记录。
