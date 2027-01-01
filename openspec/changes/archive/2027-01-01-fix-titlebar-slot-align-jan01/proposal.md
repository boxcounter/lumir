# Proposal: 标题栏 harness 段与 pane 分隔条对齐（按分隔条实测位置分槽）

- Change ID: fix-titlebar-slot-align-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

Alex 2027-01-01 对齐会话逐条确认本批事项后说：「开工，全部都可以安排了」。本项是其中的 B：「大屏（27 寸 5K，窗口近乎全屏，harness 开着，右边双栏）上 harness 会话 tab 没与 pane 分割线左对齐」，裁决为「缺陷：先复现（大视口 + DPR 2 模拟）。复现不出就登记 backlog 并写清尝试过的条件」。已复现，按缺陷修；不改任何产品设定，只让现行规格「段宽与 pane 像素对齐」真正成立。

## Why

现行 `ui-design-system`「应用骨架布局」要求 harness 段与 pane 分隔条对齐，并把机制写成「标签槽与 harness 段挂同一份 splitRatio 分宽」。实测这个机制只在「比例 0.5 + 侧栏展开」时对齐。

复现（`tests/visual` 夹具，chromium DPR 1 / DPR 2 与 webkit DPR 2 三组，窗口宽 1200 / 1728 / 2560 / 3008；读数 = harness 段左缘 − 分隔条 hairline 中线）：

| 条件 | 修前偏差 | 修后偏差 |
|---|---|---|
| 默认 1:1，侧栏展开 | 0.0px | 0.0px |
| 分隔条拖到 0.3 | +1.7px | 0.0px |
| 分隔条拖到 0.72 | −2.9px | 0.0px |
| 侧栏宽 311px + 0.72 | −2.9px | 0.0px |
| 侧栏收起（⌘B），比例 0.72 | +41.6px | 0.0px |
| 侧栏收起（⌘B），默认 1:1 | 约 +80px（对照图实测） | 0.0px |

三组引擎 / DPR 读数一致，各窗口宽读数也一致：偏差**不随窗口宽度或 DPR 变化**，只随分隔条比例和侧栏状态变化。Alex 的大屏现场大概率是拖过分隔条或收起了侧栏；大屏上 pane 更宽，人更容易去拖分隔条。原始读数：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tab-align/before/`（修前）与同目录 `matrix-*.json`（修后）。

根因：标题栏与 pane 行用同一份 flexGrow 分宽，但两边的参与者不同。

- pane 行里有分隔条，净占 1px；
- 两个标签槽各带 6px `padding-left`，`flex-basis: 0` 时 padding 不参与按比例分配，比例偏离 0.5 时两槽的 padding 差被放大；
- 侧栏收起时，网格首列归 0，而标题栏 traffic 区按内容取宽（约 159px），两条行的起点差 ~159px，再按比例分配就偏约 159 ×（1 − 比例）：1:1 时约 80px、0.72 时约 42px。

## What Changes

- **multi-tabs「标签栏的显示与形态」**：「两槽宽度比例 SHALL 跟随分隔条位置（与 `pane_split_ratio` 同源）」改为「两槽分界 SHALL 跟随分隔条」，同名场景同步改写。侧栏收起时两槽宽度比必然不等于 pane 比，旧句与新不变量冲突。
- **ui-design-system「应用骨架布局」**：harness 段（及双文档 pane 的右槽）左缘与分隔条中线偏差 ≤ 1px，写成对窗口宽、DPR、比例、侧栏宽度、侧栏收起恒成立的不变量；机制改为「两槽分界取分隔条实测位置」，删去「挂同一份 splitRatio」的旧机制表述；新增一条大窗口 + 非默认比例 + 侧栏收起的场景。
- 实现：左 pane 挂载元素或 traffic 区尺寸变化时（ResizeObserver，布局后、绘制前），以及分栏开合时，把左槽宽设为「分隔条中线 − traffic 区右缘」，右槽吃满余宽。拖拽路径只写 pane 比例、不读布局。单 pane 形态不变。

## Non-goals

- 不改分隔条比例的语义、钳制区间、持久化，不改 pane 宽度。
- 不改标签、harness 段的外观与内边距。
- 不处理「分隔条距 traffic 区右缘不足左槽左内边距（6px）」这个域：左槽是 border-box，宽度不会小于它的 padding，此时最多差 6px。只在侧栏收起且窗口很窄时出现（比例 0.2 时窗口宽约小于 800px）；那片区域被系统交通灯和产品标识占着。

## Impact

- 影响的 specs：ui-design-system（应用骨架布局）、multi-tabs（标签栏的显示与形态：两槽分界跟随分隔条，替掉「两槽宽度比例与 `pane_split_ratio` 同源」）。
- 影响的代码：`src/main.ts`（`applySplitRatio` / 新增 `alignTitlebarSlots` 与 ResizeObserver）、`src/shell.ts`（暴露 traffic 区元素）；相关注释同步（`src/style.css`、`src/harness-panel.ts`、`src/harness-panel.css`）。
- 测试：新增 `tests/visual/scenes/titlebar-slot-align-jan01.spec.ts`（chromium + webkit DPR 2）；新增真机验收场景 1355（截图证据）。
- 视觉：默认比例 + 侧栏展开时两槽几何与修前逐像素相同，既有基线不应变化；只有拖过分隔条或侧栏收起的画面会变（harness 段回到分隔条处）。修前 / 修后对照图（左栏收起、分隔条 0.72，light / dark）在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tab-align/`，Alex 2027-01-01 13:00 过目：「两组截图都可以」。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `aec48fab`（分支 `fix/harness-tab-align-jan01` @ `d403e5db`） |
| released | 否 | 本批不打包 |
| machine PASS | 是（含一项环境类放行） | 合并树整档 `scripts/gate.sh visual`：`94af53f3`（本批第一批合入后的集成树）上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`；最终合并树 `5ac21f72`（第二批合入后）上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1，唯一红项是 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」30.0s 超时（不属本批改动面），负载降到 1 分钟 < 4 后单跑 3 次全过（29.1s / 28.5s / 29.1s），编排方按**环境 INVALID（负载敏感）**放行，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`、`visual-r3.log`、`100k-reruns.log`（同目录）；同树 `gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（`m8-quick.log`）。该用例已按 Alex 2027-01-01 22:35「挪到性能档」另行处理。分支提交 `3f97914a` 上的 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tab-align/gate-visual.log`）是 r1 返修与 rebase 前的读数，之后 `src/main.ts` 改过，**不作最终证据** |
| native PASS | 是 | 打包测试版 `com.lumir.app.acceptance`（构建自 master `8d01e289`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段；2027-01-01 21:37–22:25 跑批）；逐个读过 `status.txt`：1355 PASS（大窗口三态截图在该目录 `shots/`）；同时触及的 14、79、79@bg 也为 PASS；目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/<场景 id>/status.txt`，汇总 `summary.md` / `results.json` |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 对齐会话裁决表 B 项，原话「开工，全部都可以安排了」（见上文节点 1；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`）。已复现，按缺陷修，不改产品设定。修前 / 修后截图 Alex 13:00「两组截图都可以」（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tab-align/index.md`「Alex 裁决」段）。
2. 独立评审：r2（tip `b8e9f78b`）verdict nits，合并建议 hold，条件为整档 visual 全绿（已由集成树读数满足，见上表）（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tab-align/review-r2.md`）；r2 之后分支多一个提交 `d403e5db`（delta multi-tabs 改一句，即 r2 P3-1 的建议文字），r3 增量复审 `b8e9f78b..d403e5db` verdict **clean**、合并建议 **merge**，**评审 tip `d403e5db`** = 合并的分支 tip（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tab-align/review-r3.md`）。
3. tasks：全部勾选。
4. 门禁与真机：见上表。反向必红读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tab-align/revred-*.log`（均退出码 1，恢复后主包哈希回到变异前）。远端 CI（2027-01-01 22:3x 用 `gh run list --branch master` 现读）：`d901329d` 的 rust / docs-check / visual / perf 四条均 `completed success`；`8402fbeb` 的 docs-check / visual / perf 均 `success`（未改 rust.yml 路径，rust 不适用）；`8d01e289` 四条均 `success`（如 [rust](https://github.com/boxcounter/lumir/actions/runs/53146497068)、[docs-check](https://github.com/boxcounter/lumir/actions/runs/53146497191)）。
5. 规格对账：归档前（分支 `chore/archive-jan01-batch`）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。读数见下「归档后」前的提交说明与批次报告。有序链位置：ui-design-system「应用骨架布局」链的第二环，前一环 `slim-modeline-path-jan01` 已归档（`e2bcd865`，`--archived` PASS），本 delta 以 slim 的块为底重抄，归档前逐行核对 slim 的增改行全部在场；后一环是 `add-external-change-marks-jan01`（不在本批归档范围）。multi-tabs「标签栏的显示与形态」只有本 change 改。

**归档后**

- 包装器：`Totals: + 0, ~ 2, - 0, → 0`；`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 归档提交 `74d85cab`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-01-fix-titlebar-slot-align-jan01：2 条 MODIFIED，对比 41 段；人工恢复 0 段，声明认领 0 段）`（2027-01-01）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。
