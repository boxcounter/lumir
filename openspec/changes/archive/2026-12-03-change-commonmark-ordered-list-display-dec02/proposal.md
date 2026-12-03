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
- 关联约束：ADR 0003 §3（不改写源文件铁律）；[rendering-defect-contract-first.md](../../../../docs/process/rendering-defect-contract-first.md)
  （先定位合同条款 + 不变量级属性测试）；[tests/visual/README.md](../../../../tests/visual/README.md)
  的基线更新纪律（人肉裁决点）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `45c01501bc6b1c96e79a67163de37c032626d834`（父提交 `664c1ab9`；K3 绑定 tip `191888498f1fb5fb7397e90ea03b5077dad119f4`），实现含 `src/preview/lists.ts` + 测试 + 规格 |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 完整档 `GATE RESULT: 14/15 PASS（SKIP 0）`，唯一 FAIL 为 `unit-tests` 的 link-suggest 本地计时（2246/2247，万文件过滤 37.92ms > 25ms），`visual-regression` PASS（1465s）（`.local/missions/commonmark-list-display-dec02/gate-visual.log`）；quick 复跑 `GATE RESULT: 13/13 PASS（SKIP 0）`（同目录 `gate-quick-retry.log`）；merge 后 docs-check PASS（同目录 `docs-check-merge.log`）；`validate --all --strict` 41 passed / 0 failed；`pnpm test` 2247 pass / 0 fail；`tsc --noEmit` 退出码 0；目标视觉 `scenes/lists.spec.ts` 22 passed、`scenes/markdown-editing-stability.spec.ts` + `scenes/render-quote-list.spec.ts` 145 passed（chromium + webkit-realua）；master push `31425acf` 的 docs-check / visual / perf CI 均 success（runs `46998058686` / `46998058568` / `46998058560`） |
| native PASS | 不适用 | AX 只暴露源码文本（`AXTextArea.value`），读不到显示编号；既有验收场景无显示编号断言，oracle 在 chromium DOM（tasks 4.8） |
| archived | 是 | 归档提交 `d6c3f75c`；`--archived` PASS（4 条 MODIFIED / 97 段 / 人工恢复 0 / 声明认领 0） |

**视觉基线裁决（2026-12-03）**：Alex 核过候选审批图（`before.png` / `after.png` / `diff.png`，
主仓 `.local/reviews/commonmark-list-display-dec02/`）后明确「没有异议，这个审批图通过」，批准
**路线 A 的实际显示效果**；该批准不扩大为「任意额外基线变化」的授权。既有像素基线无需更新，
未执行 `--update`——受影响的列表正文不落在任何既有像素基线的内容上（清点与原因见 `design.md` §6）。

**归档前五要件事实（2026-12-03）**：

1. **方案已批准**：Alex 2026-12-02 选择路线 A（显示编号遵循 CommonMark），节点 1 通过；实现期
   未扩 scope（Non-goals 已核对：源码编号 / 缩进 / 解析 / 基线均未动）。视觉候选另经 Alex
   2026-12-03 批准（原话「没有异议，这个审批图通过」）。
2. **独立 reviewer**：K3 verdict **clean / merge**，P1/P2/P3=0，绑定 tip
   `191888498f1fb5fb7397e90ea03b5077dad119f4`（`.local/reviews/commonmark-list-display-dec02/k3-verdict.md`）。
3. **tasks 完成**：`tasks.md` 全部勾选（含 4.7 视觉基线裁决、4.9 节点 2 记录）；无放弃项。
4. **门禁与真机证据**：machine PASS 见上表（完整视觉 14/15 的唯一红是 link-suggest 本地计时，
   非本 change 行为；quick 复跑 13/13）。两 change 合并后的集成视觉 `visual-regression` PASS
   （`.local/missions/list-hanging-indent-dec02/gate-visual-integrated-r2.log`），该轮 `cargo-test`
   的 withdraw 偶发红由全量 lib 复跑 `1308 passed / 0 failed` 收口
   （同目录 `cargo-test-lib-retry.log`）；native 不适用（理由见上表）。
5. **规格对账（归档前读数）**：`openspec-archive-check.mjs` 门禁模式 PASS（扫过 12 份 delta，
   11 条 MODIFIED，对比 206 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）；
   `validate --all --strict` 41 passed / 0 failed；`scripts/docs-check.sh` PASS；`docs/backlog.md`
   有且仅有一条本 change 条目。

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

**归档后记录（2026-12-03 09:35 CST）**：

- **归档提交**：`d6c3f75c`。
- **包装器输出**：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 1 added` / `~ 3 modified`）；`keymap-commands: update`（`~ 1 modified`）；`Totals: + 1, ~ 4, - 0, → 0`；归档为 `2026-12-03-change-commonmark-ordered-list-display-dec02`。
- **修链**：`归档后修链 2 处（扫过 5 篇 Markdown / 2 条相对链接）`——proposal.md:67 `../../../docs/process/rendering-defect-contract-first.md → ../../../../docs/process/rendering-defect-contract-first.md`；:68 `../../../tests/visual/README.md → ../../../../tests/visual/README.md`。`openspec-links: PASS（校验 728 条相对链接，全部可达）`。
- **`--archived`**：`PASS（openspec/changes/archive/2026-12-03-change-commonmark-ordered-list-display-dec02：4 条 MODIFIED，对比 97 段；人工恢复 0 段，声明认领 0 段）`。
