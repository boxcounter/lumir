# Tasks: document-paragraph-and-cell-math-contracts-dec15

## 1. 合同

- [x] 1.1 `editor-live-preview` ADDED「普通段落首行不缩进且左对齐」「表格 cell 内同行 $$ 渲染为行内公式」

## 2. Guards

- [x] 2.1 `tests/visual/scenes/paragraph.spec.ts` Guards 改为 `openspec:editor-live-preview/普通段落首行不缩进且左对齐`；fixture 正文里「保留两端对齐」与新合同矛盾，改为「左对齐、右侧自然参差」（节点 1 评审 P3）
- [x] 2.2 `tests/visual/scenes/m119-table-math.spec.ts` Guards 改为 `openspec:editor-live-preview/表格 cell 内同行 $$ 渲染为行内公式`

## 3. 验证与归档

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate document-paragraph-and-cell-math-contracts-dec15 --strict` 与 `bash scripts/docs-check.sh` PASS
- [x] 3.2 `node scripts/openspec-archive.mjs document-paragraph-and-cell-math-contracts-dec15`，提交后 `--archived` 审计 PASS（归档提交 eff229c3；修链 0 处；`--archived` PASS：0 条 MODIFIED / 0 丢段）