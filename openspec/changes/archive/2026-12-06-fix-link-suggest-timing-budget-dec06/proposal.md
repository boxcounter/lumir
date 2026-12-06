# Proposal: link-suggest 计时断言的预算按实测分布放宽（消除负载敏感假红）

- Change ID: fix-link-suggest-timing-budget-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-06，Alex 原话）**：「好。另外，我接受提高预算。」
> ——同意另起一个改动，且接受**提高预算**这一手段（不限于多次取中位数）。

## Why

`tests/unit/link-suggest.test.ts:213` 的「大库与 1MB 文档：万文件过滤保持在 25ms 内、当前行触发保持在 16ms 内」
在机器负载高时假红。2026-12-06 的实测：在 steer 分支上完整 quick 跑出 41.56ms、单独复跑又跑出 58.13ms 超预算，
而两次单独复跑之间有一次 2447/2447 全绿；同一份代码 20 分钟前在视觉档里 PASS。`HANDOFF.md` 已按「原样复跑」登记这条边界。

后果：仓库规矩是「本地门禁全绿才允许提交合并请求」，机器一忙就拿不到绿读数，门禁形同虚设；而这条断言与被测代码
无关（steer change 不碰 `link-suggest`）。

## What Changes

1. **先实测**：在一台安静的机器上跑 N 次（建议 N ≥ 20），记录两个计时（万文件过滤 / 当前行触发）的分布
   （min / median / p95 / max），证据落 `.local/`（git 外）并在测试注释里给可 `ls` 的指针。
2. **按实测分布放宽预算**：预算 = 实测 p95 × 安全系数（建议 2），两个断言各自算；注释写明实测日期、机器、分布与系数。
   Alex 已接受提高预算这一手段。
3. **可选加固**：把单次计时改成「N 次取中位数」以降低单次抖动——中位数只降噪，**不得**因此把预算放回原值。
4. 断言语义不变：仍然守「万文件过滤 / 当前行触发不退化」，只是预算按实测分布设定。

## Non-goals

- **不改 `src/**` 的 link-suggest 实现**：这是测试预算口径的修正，不是性能优化。
- **不改其它计时断言**。
- **不并进 steer / 解耦 change**。

## Impact

- 影响的 specs：无（零产品行为变更，`skip_specs: true`）。
- 影响的文件：`tests/unit/link-suggest.test.ts`（预算常量 + 注释 + 可选的多次取中位数）。
- 关联约束：门禁「本地全绿才允许提交」；REVIEW.md「证据只在终端跑过，没落成文件或指针已失效」条——实测分布必须落成可核证据。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | `tests/unit/link-suggest.test.ts`：`FILTER_BUDGET_MS = 100`（p95 49.94 × 2）、`TRIGGER_BUDGET_MS = 16`（保持，理由见注释与 `tasks.md` 2.1）；`src/**` 未改 |
| released | 不适用 | 本批不打包 |
| machine PASS | 单测层与两条文档门禁绿；`scripts/gate.sh quick` 待编排方跑 | `node tests/unit/run.mjs` 连续 5 次 2433/2433 退出码 0；`validate --all --strict` 39 passed / 0 failed（退出码 0）；`scripts/docs-check.sh` PASS（退出码 0）；`tsc -p tests/unit/tsconfig.json` 退出码 0；反向必红两次读数见下 |
| native PASS | 不适用 | 纯测试口径 change，无真机项 |
| archived | 是 | 归档提交 `b2a92ac9`；`node scripts/openspec-archive-check.mjs --archived fix-link-suggest-timing-budget-dec06` → `openspec-archive-check: PASS（… 没有 specs/ 增量，无需对账）`，退出码 0（2026-12-06）；详见本节「归档后记录」 |

反向必红读数（2026-12-06）：`FILTER_BUDGET_MS = 1` → exit=1，2432 pass / 1 fail，「万文件过滤 14.06ms 超过预算 1ms」；
`TRIGGER_BUDGET_MS = 0.001` → exit=1，2432 pass / 1 fail，「1MB 文档当前行触发 0.05ms 超过预算 0.001ms」；还原后 exit=0，2433 pass / 0 fail。
实测分布与全部原始读数（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/link-suggest-timing-dec06/`。

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 触发侧偏离公式的说明（独立评审建议留档）

`TRIGGER_BUDGET_MS` 保持 16ms，**未**按「p95 × 2」收紧：照公式会得到 0.12ms，低于同批次实测 max 0.76ms，
等于用本 change 的手段制造它要消除的负载敏感假红；Alex 批准的是「提高预算」而非收紧。
该偏离已写进 `tasks.md` 2.1 与测试注释。

### 归档后记录（2026-12-06）

- 合并与推送：分支 tip `5e5512e2` 合并进 master（合并提交 `a8aa7605`），已 push 到 `origin/master`。
- 合并前门禁（master `a8aa7605`）：`GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；日志 `.local/missions/steer-dec06/gate-quick-master-link-suggest.log`。
- 分支上的门禁读数绑在 tip `f1968cf9`（`12/12 PASS（SKIP 1）`，SKIP 为该 worktree 未装 `tests/visual` 依赖）；独立评审在最终 tip `5e5512e2` 上复跑 docs-check / validate / 单测全绿。
- 归档提交：`b2a92ac9`（`chore(openspec): 归档 fix-link-suggest-timing-budget-dec06（零 delta；backlog 队列条目核销）`）。
- 包装器输出：`Task status: ✓ Complete`；`Change 'fix-link-suggest-timing-budget-dec06' archived as '2026-12-06-fix-link-suggest-timing-budget-dec06'.`；零 delta，无 living spec 变更。
- 修链读数：`归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 733 条相对链接，全部可达）`。
- `--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-06-fix-link-suggest-timing-budget-dec06 没有 specs/ 增量，无需对账）`，退出码 0，2026-12-06。
- 归档跟踪队列条目已按 backlog 卫生核销删除。
- 后续 change（评审建议，不阻塞本 change）：① `tests/unit/replace-widget-registry.test.ts:147 / :368` 的「link-suggest 的 16ms 同步预算」过期注释；
