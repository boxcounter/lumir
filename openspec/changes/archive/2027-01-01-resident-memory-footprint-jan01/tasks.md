# Tasks: resident-memory-footprint-jan01

> 证据落主仓 `.local/reports/resident-memory-footprint-jan01/`（git 外）。

## 1. 实现

- [x] 1.1 `scripts/perf/memory.mjs`：footprint 输出解析 `parseFootprintOutput`、逐 pid 挂读数 `attachFootprint`、一次取多 pid `readFootprints`（均导出）；门禁样本值改为被归因进程 footprint 合计，RSS 合计落 meta（`rssSamples` / `rawRssSamples`、逐进程 `rssKB` / `footprintBytes`）；外来 helper 剔除按同口径逐 pid 扣减
- [x] 1.2 取不到读数 ⇒ `footprint-unavailable`（归入不可测），不回退 RSS；日志 `memory sample` 行保留原形状、行尾追加 footprint
- [x] 1.3 `tests/perf/thresholds.json`：resident-memory 阈值 150，注明 phys_footprint 口径

## 2. 机器断言

- [x] 2.1 `scripts/perf/memory.test.mjs` 新增：解析（含单位换算、Summary 行不计入、垃圾输入）、求和（不含非归因 pid、RSS 另存）、缺读数判不可测且不补 RSS、整轮丢弃与连续不可测报 unmeasurable、一次调用带全部 pid 与失败路径、外来 helper 按 footprint 扣减、meta 口径字段；阈值断言改为 150；既有 28 例保持绿（合计 35 例）
- [x] 2.2 反向必红：12 个变异体逐条判红（RSS 补缺、去掉不可测理由、门禁值改回 RSS、扣减改回 RSS、去掉单位换算、Summary 行计入、失败时丢 stdout、不可测种类漏登记、只传一个 pid、meta 口径写错、阈值改回 250、helper 明细缺 footprint），恢复后 35/35 绿（证据 `revred/`）

## 3. 读数

- [x] 3.1 本机 gate all（提交 `perf(memory): 常驻内存门禁改用 phys_footprint 合计` 之上）的 resident-memory：footprint 合计 131.08 / 126.03 / 118.89 / 118.88 / 118.88MB，max 131.08MB < 150 通过；RSS 诊断合计 236.69MB max；4 个被归因进程（主进程 + GPU / WebContent / Networking）均取到 footprint；attempt 1 clean（perf-memory.log、gate-all-resident-memory.json、gate-all-gate-status.json）

## 4. AI 入口

- [x] 4.1 豁免：perf-measurement 已在 `scripts/lumir-skill-exempt.json` 豁免清单（性能测量方法学，与用户使用无关）；本 change 不新增工具 / 命令 / 参数

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（36 passed；另见 gate quick 的 openspec-validate）
- [x] 5.2 `scripts/gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（gate-quick.log；首跑因 tests/visual 依赖未装 `16/16 PASS（SKIP 1，沿用 0）`，装依赖后重跑，旧日志 gate-quick-r1-visual-deps-missing.log）；`scripts/gate.sh all`：`GATE RESULT: 26/26 PASS（SKIP 0，沿用 0）` 退出码 0（gate-all.log）
- [x] 5.3 节点 2 记录按 proposal 五态表填写（见 proposal「节点 2：归档记录」）
