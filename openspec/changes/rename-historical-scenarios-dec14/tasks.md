# Tasks: rename-historical-scenarios-dec14

证据目录（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/rename-historical-scenarios-dec14/`。

## 1. 规格增量

- [x] 1.1 `specs/editor-live-preview/spec.md`：RENAMED 两条 requirement 到临时名、REMOVED 临时名、ADDED 原名整条新文本（三个场景换名；三行「历史场景名」说明删除；其余逐字节照抄 living spec）。
- [x] 1.2 `proposal.md`：Why / What / Non-goals / Impact、方案选择（三种写法实测）、节点 1 口径。

- [x] 1.3 `scripts/openspec-archive-check.mjs`：识别 RENAMED 桥接（`parseRenames`、ADDED 腾名按整块替换对账、REMOVED 可指本 delta 的 RENAMED TO 名、RENAMED FROM 须在 living）；`scripts/openspec-archive-check.test.mjs` 补五条用例（含反向）；`docs/process/openspec-workflow.md` 补口径。

## 2. 合同文档

- [x] 2.1 `docs/specs/lists.md` S3：删去「历史场景名」指针。
- [x] 2.2 `rg` 清扫：旧三个场景名在 `openspec/changes/archive/` 之外只应出现在 living spec（归档时换名）与本 change 的 proposal（旧名 → 新名表）；`docs/specs/` 与 `src/`、`tests/` 零处。

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 与 `bash scripts/docs-check.sh` 通过（原文行与退出码见编排方报告）。
- [x] 3.2 归档前 requirement 级对账：在临时 clone 里跑 `node scripts/openspec-archive.mjs rename-historical-scenarios-dec14`，对 living spec 前后做 requirement 级比较（脚本 `.local/missions/rename-historical-scenarios-dec14/living-diff-check.mjs`）：两条换名 requirement 仅三个场景标题与三行说明不同，其余 requirement 逐字节不变，名集合相同。
- [x] 3.3 （归档时执行；随归档提交勾选，--archived 读数见 proposal 节点 2「归档后」）独立评审 clean / merge；`node scripts/openspec-archive.mjs rename-historical-scenarios-dec14`，提交归档结果后跑 `node scripts/openspec-archive-check.mjs --archived rename-historical-scenarios-dec14` 取得 PASS；`docs/backlog.md` 归档跟踪条目随归档核销。
