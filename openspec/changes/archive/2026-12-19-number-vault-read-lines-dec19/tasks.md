# Tasks: number-vault-read-lines-dec19

## 1. 工具输出

- [x] 1.1 `vault_read` 的 `content` 逐行加 `<右对齐行号>→` 前缀，行号从 `offset` 起算；空行带前缀；字符级截断不切半个前缀
- [x] 1.2 `vault_read` / `vault_patch` 工具描述写明「行号前缀不属于文件内容，`old_string` 不得包含它」
- [x] 1.3 单测：首页、翻页（offset > 1）、位数跨越（9→10 行）、空行、CRLF、字符截断、内容本身含 `→`
- [x] 1.4 同步依赖 `vault_read` 原文的既有单测与 mock fixture

## 2. 纪律

- [x] 2.1 改写 `src-tauri/src/harness/prompts/path-reference.md`（触发面、独立完整路径、行号取自前缀）
- [x] 2.2 更新 `context.rs` 中纪律覆盖面的单测（`path_reference_covers_reference_discipline`）

## 3. AI 入口

- [x] 3.1 本 change 即修改 AI 入口（工具输出与系统上下文）；按需重跑 `scripts/gen-lumir-skill.mjs` 并 `--check`

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `scripts/gate.sh quick` 全绿（`GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0；SKIP 为 tsc-visual，依赖未装）
- [x] 4.3 新增断言逐条做反向必红实测（如去掉前缀、行号偏一），两次读数记进证据（行号偏一：`vault_read` 4 条中 3 FAILED；恢复后 4 passed）
- [x] 4.4 真机验收场景：不新增。理由：行为只对模型可见，验收套件跑在 mock provider 上，代表不了真实模型书写习惯（与「路径引用纪律」遵从度同口径）
- [x] 4.5 （改为合并后由 Alex 日常使用抽样，Alex 2026-12-19 裁决「具体的效果可以等，我可以由我来日常使用」；不阻塞归档）抽样观察（人工，不作机器判据）：用真实 provider 在同一 vault 上跑改动前后各一轮 dogfood，统计回复里「提到 vault 内容处附可点位置」的比例，记进证据
- [x] 4.6 节点 2 记录按 `proposal.md` 五态表填写