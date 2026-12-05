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

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否：实现待完成 | 待填 commit |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 否：待门禁 | 待填 GATE RESULT 与日志 |
| native PASS | 否：待真机 | 待填场景与 `.local/acceptance/` 指针 |
| archived | 否：待归档 | 待填归档提交与 `--archived` 读数 |

归档前补五要件事实与指针；归档后补包装器输出、修链读数、归档提交和 `--archived` 审计。失败按产品缺陷 / 测试 oracle 缺陷 / 环境 INVALID / 需求或视觉迭代分列。
