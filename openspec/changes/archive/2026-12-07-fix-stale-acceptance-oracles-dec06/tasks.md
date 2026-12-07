# Tasks: fix-stale-acceptance-oracles-dec06

## 1. 逐场景改写

- [x] 1.1 `34-restyle-theme-skeleton`：`:42` / `:55` 拆成两条独立判据或改用相邻同级结构判据；`:102-106` 已知边界按实测改写。
- [x] 1.2 `39-titlebar-identity`：`:15` / `:44` 改结构判据（两个相邻同级 `AXStaticText`）；`:29` 改「modeline 右段尾恰为 `· $appVersion`」；
      `:101-107` 已知边界按实测改写。
- [x] 1.3 `96-harness-transcript-restore`：`:218-221` 改用 `metaLine` 判据；`:272-277` 的注按实测改写。
- [x] 1.4 `117-harness-composer-soft-break`：探针重标或改为从 composer 的 AX bbox 派生；修 `steps.md:26` 的假绿。
- [x] 1.5 `224-harness-scroll-lock`：重标到当前末行带，或改成区域扫描。
- [x] 1.6 `64-bold-selection-drawselection`：`(480,156)` 下移到带内；补「带内 vs 带外」的防空转正观测。
- [x] 1.7 `726-harness-skill-hybrid-invocation`：`:113-116` / `:195-196` / `:218-219` 四条形状正则改成键序无关判据；
      **不动** `:330-331` 的请求行数断言。

## 2. 反向必红

- [x] 2.1 每条改写后的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（节点在场性 / 文本 / 几何 / 通道），实测判红；
      恢复后判绿。两次读数记进证据。无断言变化的不适用。

## 3. 验证

- [x] 3.1 `node scripts/acceptance/run.mjs --check` 退出码 0（静态校验；若 front-matter 变了就重新生成 `COVERAGE.md`）。
- [x] 3.2 `bash scripts/acceptance/check-suite.sh` 通过。
- [x] 3.3 跑批验证（已 `git merge origin/master` 拿到 DSH 驱动）：`--batch core` 37 场景 35 PASS + 2 FAIL + 0 INVALID；
      34 / 96 / 117 / 224 / 64 / 726 整场 PASS，39 的 3 条改写断言 PASS（两条范围外 FAIL 见 `proposal.md` 五态表）。
- [x] 3.4 `scripts/gate.sh quick` 绿（编排方跑）：`GATE RESULT: 12/12 PASS（SKIP 1）`，退出码 0（tip `2e1901f0`；SKIP 为 `tsc-visual`，该 worktree 未装依赖）。
- [x] 3.5 节点 2 记录按 `proposal.md` 五态表填写。
