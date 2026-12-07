# Tasks: classify-window-drag-env-invalid-dec07

## 0. 节点 1（提案评审）

- [x] 0.1 Alex 批准（2026-12-07 原话「按推荐。」）：取选项 B（运行内同窗控制拖拽），残余盲区接受、不做 C。

## 1. 实现（判定层，零产品行为变更）

- [x] 1.1 在 `scripts/acceptance/lib/execute.mjs` 抽纯函数 `classifyWindowDragFailure({ targetDelta, controlDelta, threshold })`
      （返回 `"FAIL" | "INVALID"`），并在 `check()` 的 `expect.window.moved` 分支接入：判红时读 `control`，
      对控制点跑一次 `injectDrag`（同 CGEvent 通道），读前后 `windowBounds`，按纯函数分类——
      `"FAIL"` 走 `fail`，`"INVALID"` 抛 `InfraError`（理由 + 控制读数）。
- [x] 1.2 静态校验（`checkScenario` 的 `window` 断言块）：`moved: true` 必带 `control`（`{x,y,dx,dy}` 数值，
      且与目标点 `target` 不同点）；`moved: false` 带 `control` 报 problem。
- [x] 1.3 场景 39（`scripts/acceptance/scenarios/39-titlebar-identity.md`）的 `moved: true` 断言补 `control`；
      控制点取值与 `tests/visual/scenes/titlebar-identity.spec.ts` 的「盒内采样点都是拖拽区」不变量同口径验证。
- [x] 1.4 前台守卫：控制拖拽沿用 drag case 的前台前提（drag 步骤 `tryForeground` 拿不到前台即抛错、到不了断言）；
      控制拖拽注入失败（swift 通道不可用）按环境项抛 `InfraError`，不误判成「控制点没动 → INVALID」。

## 2. 反向必红单测（`scripts/acceptance/lib/execute.test.mjs`，逐条先红后绿）

- [x] 2.1 FAIL 分支：目标 Δ=(0,0)、控制 Δ=(80,0) → 整场 `FAIL`（不是 INVALID）；先造「恒 INVALID」的退化输入判红。
- [x] 2.2 INVALID 分支：目标与控制都 Δ=(0,0) → 整场 `INVALID`（不是 FAIL）；先造「恒 FAIL」的退化输入判红。
- [x] 2.3 证据必带读数：INVALID 的 message / 记录缺「控制点」「控制 Δ」「自报」任一 → 判红。
- [x] 2.4 静态校验反向必红：`control` 与 `target` 同点 → `checkScenario` 报 problem。
- [x] 2.5 跑 `node --test scripts/acceptance/lib/execute.test.mjs`（及 `check-suite.sh`），全绿；读数落证据。

## 3. 文档

- [x] 3.1 `scripts/acceptance/README.md`：新增 `window.moved` 的 `control` 字段与「窗口拖拽类断言失败 → 控制拖拽判定
      INVALID/FAIL」口径；写明 INVALID 必带理由 + 控制读数。
- [x] 3.2 删除 `docs/backlog.md` 的 `#fix`「把 DSH 下窗口拖拽类断言的失败按「环境受限」记为 INVALID」条（同 PR）。
- [x] 3.3 `docs/specs/standing-decisions.md` 对应条目：「实现尚未落地」注记改指本 change（裁决原话不变）。

## 4. 门禁与真机（lead 复跑）

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（合并后 master `c449b4bf` 复跑，含在 quick 的 `GATE PASS openspec-validate`）。
- [x] 4.2 `bash scripts/docs-check.sh` 通过（含 archive-check 门禁模式与 backlog-check；合并后 quick 的 `GATE PASS docs-check`）。
- [x] 4.3 **lead 复跑** `--batch core`：场景 39 必须是 INVALID（带控制读数）或 PASS，**不得是 FAIL**；
      证据落 `.local/acceptance/`（git 外），读数列入节点 2 的 native PASS 状态。
      —— 2026-12-07 合并后 master `c449b4bf` 的 core 批：36 PASS + 0 FAIL + 1 INVALID，39 = INVALID（18 PASS 后控制拖拽
      同未移动，记录带目标 Δ / 控制点 / 向量 / 控制 Δ / 自报），`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-07-core-merged/39-titlebar-identity/status.txt`。

## 5. 评审与归档

- [x] 5.1 独立 reviewer clean / merge，绑定分支 tip（实现合并前）：r3 clean / merge 绑 `d8653910`
      （`.tower/comms/reviews/review-test-classify-window-drag-env-invalid-dec07-r3.md`；r1 / r2 各 p2-2items 已返修）。
- [x] 5.2 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；五要件齐后归档（零行为变更，
      包装器 `node scripts/openspec-archive.mjs classify-window-drag-env-invalid-dec07`，随后 `--archived` 审计 PASS）。
