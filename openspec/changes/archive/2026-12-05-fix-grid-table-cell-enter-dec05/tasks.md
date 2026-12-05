# Tasks: fix-grid-table-cell-enter-dec05

## 1. grid 表格 Enter 合同与实现

- [x] 1.1 将 grid 内 Enter / Shift-Enter 不插裸换行、同列下一数据行、末行 / 其他区域原位、非空选区不变及边界写入 spec delta；MODIFIED 整块保留既有 requirement。
- [x] 1.2 在 `src/cell-geometry.ts` 增加可单测的纯判定，复用 findTables / cellClamp / cellContentRange；覆盖表头、数据行、末行、空 cell、短行补空列、无首尾 pipe、引用内表与转义 pipe。
- [x] 1.3 在 `src/enter-indent.ts` 与 `src/editor.ts` 装配 Enter / Shift-Enter 分支；只读守卫在前、auto_indent 不接管该导航、非空选区不替换、grid 外与降级表行为不变，纯选区事务无 history 步。
- [x] 1.4 更新独立模型和 `editor-transition-matrix`：删除 table-cell Enter 的无合同 N/A，将 idle / settling 折叠格纳入高风险族；不让模型复制第二份表格解析。
- [x] 1.5 新增 Chromium 与真机场景，覆盖文档不变、精确 caret、grid 保持、auto_indent=false、Shift-Enter、非空选区、降级表对照及 native sentinel 精确落盘。

## 2. 验证与收尾

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 2.2 `pnpm test`、`scripts/gate.sh quick` 与本地完整 `scripts/gate.sh visual` 通过；不更新视觉基线。（2382/2382；quick 13/13、visual 15/15，均 SKIP 0 / exit 0）
- [x] 2.3 新增 / 修改断言逐条做反向必红：至少覆盖分支缺失、只消费不移动、仍插换行、错误 caret、auto_indent 置后及 native sentinel；红 / 绿证据落 `.local/`。（含两个 P2 返修与 native sentinel，见 `.local/missions/fix-grid-table-cell-enter-dec05/`）
- [x] 2.4 真机新场景及 03 / 59 回归 PASS，证据落 `.local/acceptance/`。（896 最终 19 断言；03 / 59 分别 15 / 29 断言，均 0 失败）
- [x] 2.5 节点 2 五态、五要件与失败归因完成；独立 reviewer clean/merge、归档前对账与队列唯一性齐全。（K3 clean/merge 绑 `ca27de9e`）
- [x] 2.6 归档提交 `87eb16a2` 后执行 `node scripts/openspec-archive-check.mjs --archived fix-grid-table-cell-enter-dec05`，取得 `PASS（1 条 MODIFIED，对比 32 段；人工恢复 0 段，声明认领 0 段）`；实现合并 `15cc4abe`，push / CI 终态由批次收尾记录。
