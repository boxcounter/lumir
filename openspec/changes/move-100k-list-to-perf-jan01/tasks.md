# Tasks: move-100k-list-to-perf-jan01

## 1. 性能端点

- [x] 1.1 `docs/specs/perf-measurement.md` 新增第 6 节（端点定义、工具链、采样口径、fixture），目录与制品表补三行
- [x] 1.2 端点本体 `tests/visual/perf/dense-list-callbacks.spec.ts`：判据逐字沿用视觉档时期（100k 项、3 轮、16ms 回调 p95 < 60ms、每轮样本 > 190、末端 `100000.[x]`、文档逐字一致）；先落盘再判预算
- [x] 1.3 专用配置 `tests/visual/playwright.perf.config.ts`（testDir ./perf、workers 1、retries 0）；`tests/visual/tsconfig.json` include 新文件
- [x] 1.4 入口 `scripts/perf/dense-list.mjs`：等负载（< 3.0，最长 20 分钟，等不到照样跑）、端口检查、删旧结果、串行调 Playwright
- [x] 1.5 `scripts/gate.sh all` 接入 `perf-dense-list`（vite-build 成功才跑，排在其余测量之后）

## 2. 视觉档清理

- [x] 2.1 `tests/visual/scenes/lists.spec.ts` 删除该用例与不再使用的 `summarize` import，Guards 保留（其余用例仍守 N1 等条款），文件头注明去向
- [x] 2.2 `tests/visual/playwright.config.ts`：`lists.spec.ts` 移出 `SERIAL_TIMING_SPECS`（不再含墙钟判据）
- [x] 2.3 `tests/visual/README.md` 历史说明补去向；`docs/backlog.md`「100k 密集列表用例贴着 30s 超时」条删除
- [x] 2.4 AI 入口：豁免——`perf-measurement` 已在 `scripts/lumir-skill-exempt.json`（性能测量方法学，与用户使用无关），不改能力索引

## 人工步骤

- 无：只改门禁脚本、测试与文档，不碰桌面、不起 Lumir 实例

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 新端点单跑（`node scripts/perf/dense-list.mjs`）PASS：p95 13.00ms（n=1955，每轮 731/660/564），负载 20 分钟没降到 3 以下、开跑时 12.97/11.64/9.23，读数与日志在主仓 `.local/missions/jan01/perf-100k/run1{,.log}`
- [x] 3.3 反向必红：预算改成 1ms 判红（`p95 11.20ms 超出预算 1ms`，exit 1，结果文件照常写出，`.local/missions/jan01/perf-100k/mut-1ms{,.log}`）；恢复 60ms 后即 3.2 的判绿
- [x] 3.4 `scripts/gate.sh visual` 整档全绿：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（HEAD `145c3f66`；parallel 2574 passed / 5 skipped，serial 1240 passed / 18 skipped；日志 `.local/missions/jan01/perf-100k/gate-visual.log` 与 `gate-visual-regression.log`）
- [x] 3.5 节点 2 记录按 `proposal.md` 五态表填写
