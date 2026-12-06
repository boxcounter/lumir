# Tasks: fix-link-suggest-timing-budget-dec06

## 1. 实测

- [x] 1.1 实测完成（2026-12-06，Apple M6 / macOS 27.2.1 / Node v26.13.1，两个批次各 N=30）：
      整套并发（`node tests/unit/run.mjs`，170 个测试文件并发，load 18-27）：
      万文件过滤 min 3.01 / median 4.23 / p95 49.94 / max 69.61 ms；当前行触发 min 0.04 / median 0.05 / p95 0.06 / max 0.76 ms。
      单文件（无套件并发）：万文件过滤 median 2.20 / p95 2.39 / max 2.44 ms；当前行触发 median 0.03 / p95 0.04 / max 0.04 ms。
      负载口径：测量前 load 2.58 / 2.67 / 3.23（12 核），无 cargo / rustc；整套批次的 load 18-27 由套件自身并发压出，
      即门禁真实条件（假红就发生在该条件），故预算以整套批次为准，不取单文件低分位。
      证据（git 外，可 `ls`）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/link-suggest-timing-dec06/`
      （`README.md` / `distribution.json` / `timings.jsonl` / `timings-single.jsonl` / `raw-samples*.txt` / `measure*.sh` / `probe-link-suggest.test.ts`）。

## 2. 调整

- [x] 2.1 预算 = 实测 p95 × 2：万文件过滤 49.94 × 2 = 99.88 → `FILTER_BUDGET_MS = 100`（原 25ms）。
      当前行触发 p95 × 2 = 0.12ms 低于实测 max（0.76ms）与原 16ms，照公式收紧只会制造新的负载敏感假红，
      与本 change 目的相反，故 `TRIGGER_BUDGET_MS` 保持 16ms（对实测 max 约 21 倍余量）。
      依据（实测日期、机器、两批次分布、系数、证据绝对路径、已知代价）已写进测试注释。
- [x] 2.2 可选项**不采用**：提案禁止因中位数把预算放回原值，而按中位数分布重算的 p95 × 2 会落在原值以下；
      单次计时 + 100ms 预算已覆盖实测 max（69.61ms）并留约 1.4 倍余量。

## 3. 验证

- [x] 3.1 `node tests/unit/run.mjs` 连续 5 次全绿（每次 tests 2433 / pass 2433 / fail 0，退出码 0；
      读数见证据目录 `verify-5x.txt`）。
- [x] 3.2 `scripts/gate.sh quick`（编排方跑）：在 tip `f1968cf9` 上 `GATE RESULT: 12/12 PASS（SKIP 1）`，退出码 0；
      同 tip 单独复跑 `bash scripts/docs-check.sh` → `docs-check: PASS`，退出码 0。
      SKIP 为 `tsc-visual`（该 worktree 未装 `tests/visual` 依赖），本 change 不碰视觉代码。
      说明：3.2 勾选使 tasks 变 7/7 后，机器判据要求 `docs/backlog.md` 有且仅有一条归档跟踪条目——
      条目已补（提交 `f1968cf9`），补之前的绿读数不可复现，故本条只认 `f1968cf9` 上的读数。
- [x] 3.3 反向必红：`FILTER_BUDGET_MS = 1` 时 exit=1（2432 pass / 1 fail，「万文件过滤 14.06ms 超过预算 1ms」）；
      `TRIGGER_BUDGET_MS = 0.001` 时 exit=1（2432 pass / 1 fail，「1MB 文档当前行触发 0.05ms 超过预算 0.001ms」）；
      还原 100ms / 16ms 后 exit=0（2433 pass / 0 fail）。读数见证据目录 `README.md`。
- [x] 3.4 节点 2 五态表已按实测与验证读数填写（`proposal.md`）；`scripts/gate.sh quick` 与归档 / 合并由编排方收口。