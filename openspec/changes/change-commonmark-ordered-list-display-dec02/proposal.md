# Proposal: 有序列表显示编号改为 CommonMark 口径

- Change ID: `change-commonmark-ordered-list-display-dec02`
- 日期: 2026-12-02
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

现行显示编号来自 M218 C3 的「组内序号 + 父项复合编号」方案：`orderedItemLabel(prefix, index)`
按 `1.` / `1.1` / `1.5.1` 拼接，父列表是 ol 时子项带父前缀，且**完全不读源码数字**——顶层
`9. / 10. / 100.` 的组显示为 `1. / 2. / 3.`，`5.` 起号的组也显示 `1.`。change
`rework-list-tab-line-model-nov27`（2026-11-27）把「显示编号按组序计算、不读源码字面数字」
登记为行模型的**接受差异**（其 design §3 ③），代价是显示序号与文档语义脱节。

这与 CommonMark 及同类编辑器（Obsidian / GitHub / Typora）的显示口径不一致：CommonMark
规定有序列表的语义只取**组首项**的源码数字作为 `start`，后续项按位置递增；嵌套组各自起算，
不拼父前缀。读者在 Lumir 里看到的 `1.1 / 1.2` 或 `1. / 2. / 3.`（源码 `9. / 10. / 100.`）
在别的渲染器里会变成另一组数字，复制出去的文档编号也对不上。

Alex 2026-12-02 明确选择**路线 A**：Lumir 的显示遵循 CommonMark，与其他编辑器一致。
本提案即该裁决的落地，节点 1 通过。

## What Changes

1. **新增 requirement「有序列表显示编号遵循 CommonMark」**（capability `editor-live-preview`）：
   每组显示编号的起点 = 该组**首项**的源码数字；组内第 k 项显示 `start + k − 1`；MUST NOT 读
   后续项的源码数字、MUST NOT 拼接父项编号；嵌套组各自独立起算；渲染 MUST NOT 改写文档字节。
   四种必测形态：start>1（`5.` → `5./6.`）、重复源码 1（`1./1./1.` → `1./2./3.`）、多层嵌套
   （父 `1.` 下子 `1./2.` 不显示 `1.1/1.2`）、混合 ul/ol（ol 组只由自己的首项起算）。
2. **修改「Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）」**：引用内列表原句
   「嵌套层级、多位编号与任务状态 SHALL 保留，MUST NOT 重新编号」在显示层已不成立（显示
   编号按第 1 条重算）——改为「源码编号 MUST NOT 改写；显示编号按「有序列表显示编号遵循
   CommonMark」requirement；嵌套与任务状态照旧保留」。
3. **修改「列表内容起点输入的跨层一致性」与「块边界纵向几何的源码同步稳定性」**：把
   「glyph/复合序号」「含复合编号的新组」等旧表述改准（显示编号不再是复合编号）。
4. **修改 keymap-commands「列表行缩进键（TAB / SHIFT+TAB）」**：原文「显示编号由渲染层按
   组序计算、不读源码字面数字」改为 CommonMark 口径（首项源码数字参与、后续项不参与），
   源码编号一律不改写的部分不变。
5. **质量合同 `docs/specs/lists.md`**：新增 N1 不变量（编号口径 + 证伪方式），并把 L2 / L8
   与证伪方式里的「复合编号 / 父 ol 复合编号」改准。
6. **实现与测试**：`src/preview/lists.ts` 的 `orderedItemLabel(start, index)` 与
   `orderedStart()`；删除 `GroupScan` / `GroupContext` 的 `prefix`（父前缀没有消费者，按
   「变更默认直接切断」删除，不留兼容层）。单元（`content-restyle`、`list-group-estimate`、
   新增 `list-ordered-numbering`）与视觉（`lists`、`markdown-editing-stability`）先红后绿。

## Non-goals

- **不改源文档 / 编辑命令 / 缩进算法 / 保存链路**：源码编号逐字节不动，不做保存时重排；
  TAB / SHIFT+TAB 的行为（`rework-list-tab-line-model-nov27` 的行模型）不变。
- **不改 CommonMark 嵌套解析语义**：哪些行构成嵌套列表仍由解析器决定（例如非 1 起号的
  有序列表不能打断段落，这是解析语义，本 change 不触碰）。
- **不改 ul glyph / 字号档 / 颜色 / 悬挂缩进机制**，也不改 `)` 分隔符归一到 `.` 的既有显示
  归一（只把「起始数字」换成组首项源码值）。
- **不改真机输入通道 / IME / 光标几何 / 组合恢复链**。
- **不更新任何既有视觉基线**：Alex 2026-12-03 已批准路线 A 的实际显示效果（候选 before/after/
  diff 在主仓 `.local/reviews/commonmark-list-display-dec02/`），但该批准只覆盖这一显示效果，不是
  「任意额外基线变化」的授权；本 change 的显示变化不落在任何既有像素基线的内容上（见 design §6），
  因此未执行 `--update`。

## Impact

- 影响的 specs：`editor-live-preview`（新增 1 条 + 修改 3 条 requirement）、
  `keymap-commands`（修改「列表行缩进键」）。
- 影响的代码 / 系统：`src/preview/lists.ts`（编号公式与组扫描字段）；`src/preview/theme.ts`
  的注释口径。
- 影响的测试：3 个单元文件、2 个视觉场景（另有 `render-quote-list` 的注释口径）。
- 关联约束：ADR 0003 §3（不改写源文件铁律）；[rendering-defect-contract-first.md](../../../docs/process/rendering-defect-contract-first.md)
  （先定位合同条款 + 不变量级属性测试）；[tests/visual/README.md](../../../tests/visual/README.md)
  的基线更新纪律（人肉裁决点）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 本 change 分支的实现提交（`src/preview/lists.ts` + 测试 + 规格）；合并后以 merge hash 为准 |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `openspec validate --all --strict` 41 passed / 0 failed；`scripts/docs-check.sh` PASS；`pnpm test` 2247 pass / 0 fail；`pnpm exec tsc --noEmit` 退出码 0；目标视觉场景 `scenes/lists.spec.ts` 22 passed、`scenes/markdown-editing-stability.spec.ts` + `scenes/render-quote-list.spec.ts` 145 passed（chromium + webkit-realua） |
| native PASS | 不适用 | 既有真机场景无显示编号断言（AX 是源码口径），编号 oracle 在 chromium DOM；本 worktree 无 `src-tauri/target`，未做全量 cargo 构建 |
| archived | 否 | 待归档（视觉基线已裁决：既有基线无需更新） |

**视觉基线裁决（2026-12-03）**：Alex 核过候选审批图（`before.png` / `after.png` / `diff.png`，
主仓 `.local/reviews/commonmark-list-display-dec02/`）后明确「没有异议，这个审批图通过」，批准
**路线 A 的实际显示效果**；该批准不扩大为「任意额外基线变化」的授权。既有像素基线无需更新，
未执行 `--update`——受影响的列表正文不落在任何既有像素基线的内容上（清点与原因见 `design.md` §6）。
全量视觉由主会话在跑；若出现候选图之外的基线差异，送回 Alex 裁决，不据本次批准自行更新。

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。
