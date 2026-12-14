# Tasks: fix-stale-editor-contracts-dec14

证据目录（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/fix-stale-editor-contracts-dec14/`。

## 1. 规格增量与文档

- [x] 1.1 `specs/editor-live-preview/spec.md`：9 条 requirement MODIFIED 整块照抄并改所列字节（场景名不变）。
- [x] 1.2 living spec Purpose 一句。
- [x] 1.3 `table-reading.md`、`foundation-markdown.md`、`lists.md` L10、`REVIEW.md` 第 8/9 条、`backlog.md`（#4 核销、#7 余项）、ADR 0012 勘误。
- [x] 1.4 对账文档 `backlog-reconciliation.md`。

## 2. 验证

- [x] 2.1 `validate --all --strict`、`scripts/docs-check.sh` 通过。
- [x] 2.2 对账：delta 与 living 逐块比对，只有预期行不同。

## 3. 归档

- [x] 3.1 （归档时执行；随归档提交勾选）独立评审 clean / merge；`node scripts/openspec-archive.mjs fix-stale-editor-contracts-dec14`，提交后 `--archived` PASS。
