# Tasks: stabilize-keypress-to-paint-ci-dec15

## 1. 合同

- [x] 1.1 perf-measurement「keypress-to-paint 测量」「门禁模式与一次性校准」MODIFIED（本 change 的 spec delta，含塌缩先于基线比较）
- [x] 1.2 `docs/specs/perf-measurement.md` 第 2 节「采样口径」与「相对回归门禁」写入快模态判据、塌缩规则与顺序、慢占比上报、回放与灵敏度数据

## 2. 实现

- [x] 2.1 `scripts/perf/lib/stats.mjs`：`fastModeSummary(samples, cutMs, minFast)` 返回 `fastMedian`（快样本 < minFast 时为 null）、`fastCount`、`slowFraction`；`writeResult` 接受 `extra` 字段
- [x] 2.2 `scripts/perf/keypress-to-paint.mjs`：结果文件写入上述字段与 `fastCutMs`（分界取自 thresholds.json），日志打印慢占比；下界声明不变
- [x] 2.3 `tests/perf/thresholds.json`：keypress-to-paint `gate: "fastMedian"`、`fastCutMs: 45`、`minFastSamples: 5`，`_comment` 更新依据
- [x] 2.4 `scripts/perf/check-thresholds.mjs`：`fastCount < minFastSamples` 时判 `fail`、reason `fast-mode-collapsed`，先于读数有效性与一切基线路径（enforce 下拒合，不进基线）；判据附 `slowFraction` 与 `fastCount`

## 3. 自测（`scripts/perf/keypress-fast-mode.test.mjs`，经 `check-thresholds.test.mjs` 导入，随 gate quick 的 perf-fixture-tests 与 perf.yml 夹具 step 同一条命令执行）

- [x] 3.1 `fastModeSummary`：双峰样本（24 个 20ms + 26 个 100ms）`fastMedian` = 20、整批 median 落在慢峰；全慢返回 null；分界值 45 计入快模态
- [x] 3.2 `check-thresholds`：快模态塌缩在满基线、基线缺失、口径切换、薄基线四条路径下均判 `fail/fast-mode-collapsed`、exit 1、reason 不是 `result-missing` / `invalid-reading`、读数不进基线；慢占比 10%→70% 而快模态不变判 `pass`；快模态 +100% 判 `fail/regression-over-tolerance`
- [x] 3.3 基线历史 `gate: "median"` 时判 `skip/gate-mismatch`，`update-baseline` 以 `fastMedian` 重建
- [x] 3.4 回放夹具 `tests/perf/fixtures/ktp-replay-dec15.json`（40 run × 50 样本，只含数字）：新判据假红 0、旧判据假红 3；每样本 +30ms 30/30 判红

## 4. 验证

- [x] 4.1 `scripts/gate.sh quick`（由合并 tip a63d77dd 上 gate visual 覆盖：`GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0；0cc2408e 上 gate all 的 keypress 读数 fastMedian=9.85ms）
- [x] 4.2 合并后观察 master perf run：前 5 次为薄基线 warning；之后至少 5 次 run 的 keypress 判据为 `pass`，记录各次 `fastMedian` 与 `slowFraction`（run 链接进节点 2 块）。**结果（2026-12-16 统计，合并点 0594d050 之后 13 次已完成的 master push run）**：薄基线期 6 次（`skip/gate-mismatch` 1 + `skip/baseline-thin` 5）——49437376875 18.60ms / 28%、49446686822 24.00ms / 50%、49538384953 17.35ms / 56%、49548144907 20.55ms / 36%、49554255574 23.00ms / 54%（run 因 cold-start 回退拒合，keypress 本身 skip）、49555192933 24.20ms / 58%；之后 5 次判 `pass`——49582707354 29.80ms / 54%、49587674480 19.00ms / 42%、49599515234 16.30ms / 52%、49610262591 18.75ms / 28%、49672401050 13.20ms / 62%（格式 run id fastMedian / slowFraction）。另 2 次 49582536112、49591658066 为 job cancelled（被后续 push 取代，无日志），无测量。全程无 `fast-mode-collapsed`、无 keypress 回退拒合
- [x] 4.3 workflow_dispatch 在合并后的 master 上手动跑 3 次（同代码），三次 `fastMedian` 的最大 / 最小比 ≤1.85（历史全距 29.3/16.0 = 1.83）；若 >1.85 允许整组重跑一次，重跑仍超才判失败。依据：40 个历史 fastMedian 穷举三元组，391/9880（约 4%）的比值 >1.6，故不用 1.6。**结果（2026-12-15，master 134a46dc）**：run 49437585982 / 49437599490 / 49437613435 的 fastMedian = 22.70 / 20.10 / 26.45ms，最大 / 最小比 1.32 ≤ 1.85，三次均 success；合并后首个 push run 49437376875 为 18.60ms（薄基线 warning）