# Tasks: move-100k-list-to-perf-jan01

## 1. 性能端点

- [x] 1.1 `docs/specs/perf-measurement.md` 新增第 6 节（端点定义、工具链、采样口径、fixture），目录与制品表补三行
- [x] 1.2 端点本体 `tests/visual/perf/dense-list-callbacks.spec.ts`：判据逐字沿用视觉档时期（100k 项、3 轮、16ms 回调 p95 < 60ms、每轮样本 > 190、末端 `100000.[x]`、文档逐字一致）；先落盘再判预算
- [x] 1.3 专用配置 `tests/visual/playwright.perf.config.ts`（testDir ./perf、workers 1、retries 0）；`tests/visual/tsconfig.json` include 新文件
- [x] 1.4 入口 `scripts/perf/dense-list.mjs`：等负载（< 3.0，最长 20 分钟，等不到照样跑）、端口检查、删旧结果、串行调 Playwright
- [x] 1.6 负载等待常量单一真源（评审 r1 P2-1）：`scripts/perf/load-wait.env` 唯一定义三值，gate.sh `source` 它、dense-list.mjs 经 `scripts/perf/lib/load-wait.mjs` 读它（单跑也读同一文件，无内置缺省值）；`scripts/perf/load-wait.test.mjs` 断言两边同值（评审 r2 P3-2 起直接列在 gate.sh 与 perf.yml 的夹具命令行上，不再经 `check-thresholds.test.mjs` 导入）；spec 第 6 节「同值」改「复用」
- [x] 1.7 评审 r2 三条 P3：`load-wait.mjs` 拒 CRLF / 前导零 / 小数秒，同值测试比原始字符串并让 bash 做 `$((x+0))` 对照，补 CRLF、`015`、`1200.5` 反向必红（P3-1）；测试文件直接列进 gate.sh 与 perf.yml 的夹具命令行、删掉挂载 import，并加命令行自检（P3-2）；perf.yml 的 paths 加 `scripts/gate.sh` 与 `scripts/perf/load-wait.env`（P3-3）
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
- [x] 3.4 `scripts/gate.sh visual` 整档全绿：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（HEAD `145c3f66`（rebase 到 master `0db3d881` 后对应 `84d64d8e`：补丁只差 backlog 上下文，视觉输入不变，评审 r1 以 range-diff 核过）；parallel 2574 passed / 5 skipped，serial 1240 passed / 18 skipped；日志 `.local/missions/jan01/perf-100k/gate-visual.log` 与 `gate-visual-regression.log`）
- [x] 3.5 节点 2 记录按 `proposal.md` 五态表填写
- [x] 3.6 `scripts/gate.sh all`：lead 归档前在 tip 上补跑 gate all，读数回填（作者不跑，评审 r1 P3-1）。lead 在 tip `8a3c9be3` 上跑：`GATE RESULT: 27/27 PASS（SKIP 0，沿用 0）`，退出码 0；其中 `GATE PASS perf-dense-list 165s`，p95=11.80ms / median 6.30 / max 26.10 / n=1690（预算 <60ms），开跑前负载 2.96/5.16/7.56（等待 135s），结束后 3.80/5.12/7.46。日志：主仓 `.local/missions/jan01/perf-100k/gate-all-lead.log`、`gate-all-perf-dense-list.log`。
- [x] 3.7 评审 r1 修复的读数（基于 `b473a0ea` + 修复，修复提交之前跑）：`node --test scripts/perf/load-wait.test.mjs` 7/7 pass；反向必红逐边变异真文件——gate.sh 在 source 后另写 `LOAD_AVG_THRESHOLD=4.0` ⇒ exit 1，dense-list.mjs 把 `LOAD_WAIT_MAX_SECONDS` 改自带 600 ⇒ exit 1，恢复后 exit 0（`.local/missions/jan01/perf-100k/load-wait-mutation.log`）；perf 夹具命令 85/85 pass、exit 0（`r1-fix-perf-fixture.log`）；`openspec-archive-check: PASS`、`docs-check: PASS`（`r1-fix-checks.log`）
- [x] 3.9 评审 r2 修复的读数（基于 `d8c91425`）：`node --test scripts/perf/load-wait.test.mjs` 12/12 pass；解析器变异回旧口径 ⇒ 4 条红、exit 1，恢复 exit 0（`.local/missions/jan01/perf-100k/r2-parser-mutation.log`）；gate.sh 命令行删掉本测试 ⇒ 命令行自检红、exit 1，恢复 exit 0（`r2-cmdline-mutation.log`）；perf 夹具命令 90/90 pass、exit 0；`docs-check: PASS`（`r2-fix-checks.log`）
- [x] 3.8 评审 r1 修复后新端点单跑（端口 4373）：PASS，p95 11.20ms / median 6.30 / max 29.60（n=1694，每轮 569/557/568），等负载 165s 后开跑，负载 2.98/5.22/4.93，exit 0（`.local/missions/jan01/perf-100k/run2{,.log}`）
