# Tasks: fix-titlebar-slot-align-jan01

> 证据落主仓 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tab-align/`（git 外）。

## 1. 复现

- [x] 1.1 探针：窗口宽 1200 / 1728 / 2560 / 3008 × chromium DPR 1、DPR 2、webkit DPR 2 × 默认比例 / 0.3 / 0.72 / 侧栏 311px / 侧栏收起；修前读数 `before/matrix-*.json`（偏差与窗口宽、DPR 无关，随比例与侧栏状态变化）

## 2. 合同

- [x] 2.1 ui-design-system「应用骨架布局」：对齐写成不变量（≤ 1px，扫窗口宽 / DPR / 比例 / 侧栏），机制改为「分隔条实测位置」，加场景；首段与「分栏后的容器几何」场景里的「槽宽比例」改为「两槽分界随分隔条」
- [x] 2.2 multi-tabs「标签栏的显示与形态」：「两槽宽度比例与 `pane_split_ratio` 同源」改为「两槽分界跟随分隔条」，场景同步（评审 r1 P2-1）

## 3. 实现

- [x] 3.1 `src/main.ts`：`applySplitRatio` 只管 pane 比例、不读布局；`alignTitlebarSlots` 按分隔条中线给左槽定宽；ResizeObserver 观察左 pane 挂载元素与 traffic 区（拖拽的每次移动不再同步强制布局，评审 r1 P3-2）；分栏开合时 `applySplitChrome` 同步对齐一次
- [x] 3.2 `src/shell.ts` 暴露 `titlebarTraffic`；旧「同一份 splitRatio 对齐」注释清扫（style.css / harness-panel.ts / harness-panel.css 两处 / m303 场景注释）；偏差读数统一为「约 traffic 宽 ×（1 − 比例）：1:1 约 80px、0.72 约 42px」

## 4. 机器断言

- [x] 4.1 属性测试 `tests/visual/scenes/titlebar-slot-align-jan01.spec.ts`：harness 与双文档两种分栏，窗口宽 5 档 × 比例 5 档，外加侧栏 311px、侧栏收起；偏差 ≤ 1px；单 pane 不留 inline 布局样式。chromium 与 webkit-realua（DPR 2）各判一次
- [x] 4.2 反向必红（`scripts/visual/mutation-check.sh`）：两槽改回按比例 flex ⇒ 2 例红（`revred-ratio-flex.log`，退出码 1）；去掉 ResizeObserver ⇒ 2 例红（`revred-no-observer.log`，退出码 1）；恢复后主包哈希回到变异前
- [x] 4.3 评审 r1 P3-3 补四条用例：侧栏收起后开 harness（含拖到 0.72）、双文档直接切 harness（保持 1:1）、双文档收回单 pane 零残留、只改 traffic 区宽度（加长产品名，pane 行不动）
- [x] 4.4 r1 反向必红（证据目录 `revred-r1-*.log`，均退出码 1，恢复后主包哈希回到变异前）：只删 traffic 观察 ⇒「只有 traffic 区变宽」1 例红；删分栏开合时的同步对齐 ⇒「双文档直接切 harness」1 例红（`r1-no-split-sync-v2`；首版用例先拖到 0.3，左 pane 宽度有净变化、观察回调兜住，读数 0 例红，已改用 1:1 钉住）；删单 pane 的 flex 清理 ⇒ 2 例红；两槽改回按比例 flex ⇒ 5 例红；只删左 pane 观察 ⇒ 5 例红

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`：36 passed, 0 failed
- [x] 5.2 `scripts/gate.sh visual`：最终证据取集成树——`94af53f3` 上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`）；最终合并树 `5ac21f72` 上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）` 退出码 1，唯一红为 100k 列表用例，按环境类放行（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`）。分支提交 `3f97914a` 上的 19/19（`gate-visual.log`）是 r1 返修与 rebase 前的读数，不作最终证据。既有基线零更新
- [x] 5.3 真机：场景 1355 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/1355-titlebar-slot-align/status.txt`）

## 人工步骤

- 无：本 change 不起、不操作任何 Lumir 实例；5.3 的真机跑批由编排方合并后统一执行，沿用已批的测试版身份，不声明新程序。开工预检 `node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/fix-titlebar-slot-align-jan01/tasks.md`（2027-01-01，rebase 到 7190fb57 后）读数：`PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`

## 6. 验收场景

- [x] 6.1 新增 `scripts/acceptance/scenarios/1355-titlebar-slot-align.md`（大窗口三态截图 + 在场判据），`run.mjs --check` 通过，COVERAGE.md 重新生成

## 7. AI 入口

- [x] 7.1 豁免：纯布局缺陷修复，不新增工具 / 命令 / 参数，对模型不可见
