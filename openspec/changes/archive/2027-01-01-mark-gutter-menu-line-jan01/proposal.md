# Proposal: 行号 gutter 右键菜单开着时标出被右键的那一行

- Change ID: `mark-gutter-menu-line-jan01`
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> 节点 1（提案评审）：**通过**——Alex 2027-01-01 对齐会话逐条确认裁决表后说「开工，全部都可以安排了」。
> 本项是该表的 F 项，裁决原文：「菜单开着时，被右键的那一格行号换底色；菜单关闭即恢复」。范围严格限于这一句。
> 视觉过目：Alex 2027-01-01 13:10 看过改前 / 改后截图（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-gutter-mark/`），回复「行号底色可以」（记录于该目录 README.md）。
> 实施期裁定（编排方，2027-01-01，评审 r1 P3-1）：菜单开着时文档一变化（编辑、外部改盘、harness 写入）就关菜单、清标记，不出现「标的是一行、复制的是另一行」。

## Why

Alex 反馈（2027-01-01）：行号 gutter 右键弹出复制菜单后，gutter 本身没有任何视觉变化，看不出菜单作用在哪一行。
现状（living spec `keymap-commands`「行号 gutter 的右键复制」，change `gutter-copy-menu-dec20` 落地）：菜单在指针处弹出，
右键只读、零副作用，但没有「作用行」的提示；右键的若恰好是当前行，当前行行号的底色与菜单无关，也不能当提示。
文件树右键菜单早有同类提示（菜单作用行 `is-menu-target`），gutter 菜单缺这一块。

## What Changes

1. 菜单开着时，被右键的那一格行号 SHALL 换底色：底色取既有 token `--sel-band`（编辑器选区带），文字取 `--text`，零新增色值。
2. 标记在场期严格等于「菜单开着」：菜单确实弹出后才出现；执行菜单项、Esc / ⌃G、点菜单外、焦点移出、被新菜单替换，任一路径关闭即恢复。同一时刻至多一格。
5. 菜单开着时菜单所属文档发生变化（键入、外部改盘后的重载、harness 写入），菜单立即关闭（不执行项、不写剪贴板），标记随之清除。
3. 三主题（light / dark / eink）、两模式（md / 只读 code）同一口径；右键当前行时显示作用行底色。
4. 标记只改颜色，不改行号格的盒几何；不改文档、选区、dirty、撤销栈、滚动位置（唯一的事务只携带标记状态）。

## Non-goals

- 不标正文行（只标行号格），不加动画，不改菜单本身的外观与项集。
- 不新增命令、键位、配置项或文案。
- 不改行号 gutter 的在场合同（`[ui] line_numbers` 两档、`⌥G` 临时档、无标签 pane 无 gutter）。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）」整条替换：新增「作用行标记」一段与两条 Scenario，零副作用段改准为「唯一允许的事务是标记」）。
- 影响的代码：新增 `src/gutter-menu-mark.ts`（StateField + CM `gutterLineClass`）；`src/editor.ts`（右键开菜单后标记、`onClose` 清除、baseTheme 样式）；`src/gutter-copy.ts`（端口 `open` 返回是否打开、请求带 `onClose`、标记 class 常量）；`src/gutter-copy-menu.ts`（teardown 调 `onClose`）；`src/main.ts`（透传 `onClose`、返回是否打开）。
- 测试与验收：新增 `tests/unit/gutter-menu-mark.test.ts`、`tests/visual/scenes/gutter-menu-mark-jan01.spec.ts`（chromium + webkit-realua）；新增真机场景 1375。
- 视觉：未被原型覆盖的可见变化（菜单开着时那一格变色）。既有像素基线都不含开着的菜单，预期无基线变化；改前 / 改后截图交 Alex 过目。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `2fc6b98d`（分支 `feat/gutter-menu-line-mark-jan01` @ `785f5933`）；合并后集成修改 `94af53f3`（见要件 4） |
| released | 否 | 本批不打包 |
| machine PASS | 是（含一项环境类放行） | 合并树整档 `scripts/gate.sh visual`：`94af53f3`（本批第一批合入后的集成树）上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`；最终合并树 `5ac21f72`（第二批合入后）上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1，唯一红项是 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」30.0s 超时（不属本批改动面），负载降到 1 分钟 < 4 后单跑 3 次全过（29.1s / 28.5s / 29.1s），编排方按**环境 INVALID（负载敏感）**放行，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`、`visual-r3.log`、`100k-reruns.log`（同目录）；同树 `gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（`m8-quick.log`）。该用例已按 Alex 2027-01-01 22:35「挪到性能档」另行处理。分支期两次整档 18/19（`gutter-mark-visual-regression-r1.log` / `-r4.log`，同一 100k 用例）只作过程记录 |
| native PASS | 是 | 打包测试版 `com.lumir.app.acceptance`（构建自 master `8d01e289`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段；2027-01-01 21:37–22:25 跑批）；逐个读过 `status.txt`：1375 PASS；本 change 同时触及的 707、722、50b 也为 PASS；目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/<场景 id>/status.txt`，汇总 `summary.md` / `results.json`。707 的首跑 FAIL：50 与 707 首跑（21:52、21:55）FAIL、复跑（21:58、21:59）PASS，归类**环境 INVALID**：首跑时前台被 DeepSeek Harness 抢走（首跑 click 自报 `frontmost=DeepSeek Harness`，出处为编排方会话里的 run 输出）；首跑现场已被复跑覆盖，归因依据是 `run.log` 的 FAIL 行与编排方判定，不计产品 FAIL |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 对齐会话裁决表 F 项，原话「开工，全部都可以安排了」（文首评审记录；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`）。视觉过目：Alex 13:10「行号底色可以」（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-gutter-mark/README.md`「Alex 裁决」段）。实施期「文档变化即关菜单」由编排方按评审 r1 P3-1 裁定，属已批行为（标记在场期 = 菜单开着）的收口，未扩范围。
2. 独立评审：r2（tip `868dfe3e`）clean / merge（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-gutter-mark/review-r2.md`）；r2 之后分支多一个提交 `785f5933`（只改视觉 spec 一行断言，即 r2 P3-6 的建议），r3 增量复审 `868dfe3e..785f5933` verdict **clean**、合并建议 **merge**，**评审 tip `785f5933`** = 合并的分支 tip（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-gutter-mark/review-r3.md`）。
3. tasks：全部勾选。
4. 门禁与真机：见上表。合并后 master 上 `tests/visual/scenes/gutter-menu-mark-jan01.spec.ts` 另有两处集成修改，由编排方在合并树上做、不在 r3 增量内：合入 `56a6e1b6` / `2fc6b98d` 时把观测点从 `.modeline-path` 换成 `tests/visual/scenes/current-doc.ts`（r2 P3-4 指出的冲突），`94af53f3` 把「点菜单外正文」分支的 dirty 比较改为按值；两处随整档门禁一起验过（`94af53f3` 上 19/19），改后反向必红 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/gutter-dirty-reverse-red.log`（`2 failed`，serial exit=1）、恢复判绿 `gutter-dirty-restore-green.log`（`2 passed`，exit=0），汇总 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`。反向必红 M1–M8：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/gutter-mark-MUTATIONS.md`、`gutter-mark-mutations-r3.log`。未覆盖项照实写：tasks 4.3 说真机场景 1375 的反向必红随合并后跑批做，但跑批目录里只有正向 PASS，未找到反向读数；本 change 的新断言在单测与视觉层已逐条反向必红，真机层只算正向证据。远端 CI（2027-01-01 22:3x 用 `gh run list --branch master` 现读）：`d901329d` 的 rust / docs-check / visual / perf 四条均 `completed success`；`8402fbeb` 的 docs-check / visual / perf 均 `success`（未改 rust.yml 路径，rust 不适用）；`8d01e289` 四条均 `success`（如 [rust](https://github.com/boxcounter/lumir/actions/runs/53146497068)、[docs-check](https://github.com/boxcounter/lumir/actions/runs/53146497191)）。
5. 规格对账：归档前（分支 `chore/archive-jan01-batch`）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。读数见下「归档后」前的提交说明与批次报告。有序链位置：keymap-commands「行号 gutter 的右键复制」链的第二环，前一环 `slim-modeline-path-jan01` 已归档（`e2bcd865`，`--archived` PASS）；本 delta 以 slim 的块为底重抄，归档前逐行核对 slim 的增改行在本 delta 全部在场、删去行无残留。

**归档后**

- 包装器：`Totals: + 0, ~ 1, - 0, → 0`；`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 归档提交 `aacaf6bd`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-01-mark-gutter-menu-line-jan01：1 条 MODIFIED，对比 29 段；人工恢复 0 段，声明认领 0 段）`（2027-01-01）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。
