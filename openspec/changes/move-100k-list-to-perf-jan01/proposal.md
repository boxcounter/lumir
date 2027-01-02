# Proposal: 把 100k 密集列表回调预算从视觉档挪到性能档

- Change ID: move-100k-list-to-perf-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：Alex 2027-01-01 22:30 问：「10万行的列表听起来有点像是压力性能测试，是不是应该放到性能测试里面去？」；22:35 裁决：「挪到性能档」。本 change 的范围严格限于这句裁决：换测量入口与跑法，预算数值与判据语义不变。

## Why

视觉档用例 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」在低负载（1 分钟 load 3.2–3.6）下单跑要 28.5–29.1s，而视觉档的 test timeout 是 30s（读数 `.local/missions/jan01/integrate/100k-reruns.log`，3 次单跑）。整档负载一高就超时：本批（2027-01-01）视觉整档因它红了 3 次，master 上同样会红。它判的是「10 万行列表的后台扫描切片耗时」，是负载预算，与布局、配色、像素无关。留在视觉档，每次高负载都会拿一个和被测改动无关的红卡住整档。

## What Changes

- `perf-measurement` 新增一个本地性能端点「100k 密集有序列表后台回调预算」（spec 增量 ADDED 一条 requirement）：端点定义、工具链、采样口径、fixture 写进 `docs/specs/perf-measurement.md` 第 6 节。
- 判据逐字沿用视觉档时期：100k 项、3 轮、16ms 回调的 nearest-rank p95 < 60ms（2026-09-16 Alex 裁决的预算），外加每轮样本数 > 190、末端显示编号 `100000.[x]`、文档逐字一致。
- 入口 `scripts/perf/dense-list.mjs`：跑前等 1 分钟负载 < 3.0（最长 20 分钟，等不到照样跑并记负载），单 worker 串行；接进 `scripts/gate.sh all` 的 perf 段，排在其余测量之后。端点本体 `tests/visual/perf/dense-list-callbacks.spec.ts`，配置 `tests/visual/playwright.perf.config.ts`（与视觉档配置分开）。读数落 `.local/perf/dense-list-100k-callbacks.json`。
- 视觉档删掉这条用例；`lists.spec.ts` 的注释与 `playwright.config.ts` 的串行跑道名单同步改（该文件不再含墙钟判据）。`tests/visual/README.md` 的历史说明补去向；`docs/backlog.md`「100k 密集列表用例贴着 30s 超时」条随本 change 删除。

## Non-goals

- 不放宽预算（仍是 60ms）、不改采样（仍是 3 轮 16ms 回调的 p95）、不改 fixture。
- 不进 CI：`perf.yml` 不跑浏览器端点；不进 `tests/perf/thresholds.json` 与 `check-thresholds.mjs`（判据只在端点本身判一次）。
- 不是 ADR 0002 §6 的合同数字，不占用、也不恢复一次性校准额度。
- 不改产品代码（`src/preview/lists.ts` 不动）。

## Impact

- 影响的 specs：`perf-measurement`（ADDED 一条 requirement）。
- 影响的代码/系统：`scripts/gate.sh`（all 档多一项 `perf-dense-list`）、`scripts/perf/dense-list.mjs`（新）、`tests/visual/perf/`（新）、`tests/visual/playwright.perf.config.ts`（新）、`tests/visual/tsconfig.json`（include 扩到新文件）、`tests/visual/scenes/lists.spec.ts`（删用例）、`tests/visual/playwright.config.ts`（串行名单）、文档三处。
- 关联约束：视觉档少一条用例，整档时长约减 30s；gate all 多约 35s（低负载）加负载等待。
- AI 入口：豁免，`perf-measurement` 已在 `scripts/lumir-skill-exempt.json`（性能测量方法学，与用户使用无关）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支，未合并） | 分支 `chore/move-100k-list-to-perf-jan01`：实现 `145c3f66`（rebase 到 master `0db3d881` 后对应 `84d64d8e`：补丁只差 backlog 上下文，视觉输入不变，评审 r1 以 range-diff 核过），记录 `b473a0ea`；评审 r1 的 P2-1 / P3 修复为其后的新提交 |
| released | 不适用 | 本批不打包；本 change 不改产品代码 |
| machine PASS | 是（分支） | `scripts/gate.sh visual` @ `145c3f66`（rebase 到 master `0db3d881` 后对应 `84d64d8e`：补丁只差 backlog 上下文，视觉输入不变，评审 r1 以 range-diff 核过）：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（主仓 `.local/missions/jan01/perf-100k/gate-visual.log`）。新端点单跑 PASS：p95 13.00ms / n=1955，负载 12.97/11.64/9.23（等 20 分钟未降到 3，照样测量；`run1.log`）。反向必红：预算 1ms 判红、exit 1（`mut-1ms.log`）。`gate.sh all` 整档未由作者跑：lead 归档前在 tip 上补跑 gate all，读数回填。评审 r1 修复后的读数见 tasks 3.6–3.8 |
| native PASS | 不适用 | 不改产品行为，无真机项 |
| archived | 否：待归档 | — |
