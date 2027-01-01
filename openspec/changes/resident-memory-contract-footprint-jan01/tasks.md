# Tasks: resident-memory-contract-footprint-jan01

> 证据落主仓 `.local/missions/memory-contract-footprint-jan01/`（git 外）。

## 1. 实现

- [x] 1.1 新增 ADR 0019（只取代 ADR 0002 §6 常驻内存一项），ADR 0002 §6 就地加注，`docs/adr/README.md` 索引加行、0002 状态列加注
- [x] 1.2 `scripts/perf/memory.mjs`：导出 `CONTRACT_MB = 150`，结果 `contract` 字段改用它
- [x] 1.3 引用面改准：ADR 0005、`openspec/project.md`、`docs/specs/perf-measurement.md`（标题、总约定、合同 / 门禁分叉改为已合一，历史叙述标历史）、`docs/specs/foundation-markdown.md`、`docs/specs/harness-composer.md`、`docs/process/openspec-workflow.md`（历史约定加注）、`tests/perf/thresholds.json` 与 `.github/workflows/perf.yml` 注释、`src/image-viewer.ts` 注释
- [x] 1.4 `docs/backlog.md`「常驻内存：合同值待定」改写为只剩可省项候选
- [x] 1.5 perf-measurement delta：MODIFIED「性能测量总约定」「常驻内存测量」「门禁模式与一次性校准」（整条复制现行正文再改）
- [x] 1.6 归档提交里手改 living spec Purpose 第 5 行：「常驻内存 <200MB」改为新合同值，并给「ADR 文本修订登记为 follow-up」加历史标注（已由 ADR 0019 办完）；记入归档记录

## 2. 机器断言

- [x] 2.1 `scripts/perf/memory.test.mjs`：断言 `CONTRACT_MB === 150` 且等于 `thresholds.json` 的门禁阈值，用例名改为「contract 150 与门禁阈值同数」；`scripts/perf/check-thresholds.test.mjs` 夹具 `contract` 改 150
- [x] 2.2 反向必红：`CONTRACT_MB` 改 200 / 149、门禁阈值改 151，各判红 1 例；恢复后 50/50 绿（证据 `revred/`）

## 3. AI 入口

- [x] 3.1 豁免：perf-measurement 已在 `scripts/lumir-skill-exempt.json` 豁免清单（性能测量方法学，与用户使用无关）；本 change 不新增工具 / 命令 / 参数

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `node scripts/openspec-archive-check.mjs` 门禁模式 PASS
- [x] 4.3 `scripts/gate.sh quick` at e96a52ba 工作区：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（编排方重跑，主仓 `.local/missions/memory-contract-footprint-jan01/gate-quick-lead.log`；作者自跑那次在 cargo-test 后中断，日志 `gate-quick.log` 无结果行）；不跑 gate all：只改 `contract` 字段与文档，内存读数不变
- [x] 4.4 节点 2：独立评审 r2 clean / merge（tip 68db9d5f），记录见 proposal「节点 2：归档记录」

## 人工步骤

- 无：只改文档与测量脚本的 contract 字段，不碰桌面、不起 app
