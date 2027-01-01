# Proposal: modeline 拿掉路径段与「未保存」后缀，左段只留大纲指示段

- Change ID: slim-modeline-path-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

2027-01-01 批次对齐会话（09:18–09:45），裁决表 H 项：「modeline 拿掉路径段和『未保存』后缀，左段只留 ToC。未保存只看 tab 上的 dirty 点。vault 外文件的完整（绝对）路径放进该 tab 的悬停提示。」Alex 逐条确认后原话：「开工，全部都可以安排了」。本 change 范围严格限于 H 项。

实施期两处表外小取舍经编排方同意（lead 2027-01-01 回复「两条都同意」）：大纲指示段前导的「›」随路径段一并删除；「无当前文件」这句文案没有消费者后删除。二者的截图随完工报告给 Alex 过目。

## Why

modeline 左段原是「文件路径（+「（未保存）」后缀）› 当前标题链」。Alex 的反馈：modeline 内容太多、路径太长（worktree 路径尤其长），他很少看路径。同一信息在别处都已有：

- 当前是哪个文件：活跃 pane 的选中态标签、文件树高亮。
- 有没有未保存：标签上的 dirty 点（逐标签，比 modeline 只描述前台文档更全）。
- 完整路径：标签的悬停提示。vault 内是 vault 相对路径；vault 外只读标签现状就是完整绝对路径 + 「文件不在当前 vault，因此只读」（`src/tabs.ts` 的 `renderTabs`，单测 `tests/unit/tabs.test.ts` 已钉）。

## What Changes

- **modeline 左段只留大纲指示段**（ui-design-system「应用骨架布局」、toc-outline「当前位置指示与标题提取」）：删除 `.modeline-path` 与写入它的 `syncDirtyIndicator`；指示段前导「›」删除；无标题文档 / 无打开文件时左段为空。
- **未保存只由标签表达**：modeline 不再出现「（未保存）」。标签的 dirty 点与读屏名里的「（未保存）」不变。
- **空态不再写「无当前文件」**（multi-tabs「文件树联动与空态」「标签的关闭操作」「无 Tab 空工作区与 dirty 判定」、pane-layout 三条）：空态的表达改为「文件树无高亮、modeline 右段读数清空」，pane 内的使用小贴士不变。文案「无当前文件 / No file open」失去唯一消费者，删除（编号不复用）。
- **vault 外只读标签的悬停提示**（multi-tabs「vault 外只读标签的可见标记」）：现状已是完整绝对路径，本 change 只在规格里写明它是界面上唯一的路径读数；普通标签的悬停提示（vault 相对路径）不变。
- keymap-commands「行号 gutter 的右键复制」里「与 modeline 路径段同一份语义」改指标签悬停提示。
- 测试观测点迁移：视觉场景里约 235 处把 `.modeline-path` 当「当前文件 / 未保存」读数的断言，改读选中态标签的 `data-path` 与 dirty 点（双 pane 时按文件树高亮解析活跃 pane 的那个标签，读不到判红）；真机场景同步改判据。

## Non-goals

- 不改标签的形态、悬停提示的普通口径、dirty 点样式。
- 不改 modeline 右段（行数 / 图片读数、版本号、栏宽、行号、主题、cron 钮）。
- 不改大纲指示段的内容与交互（标题链、点击开浮层）。
- 不新增设置开关。

## Impact

- 影响的 specs：ui-design-system、multi-tabs、pane-layout、toc-outline、keymap-commands。
- 影响的代码：`src/shell.ts`、`src/main.ts`、`src/style.css`、`src/copy-data.ts` + `文案-Copy.md`；`tests/visual/scenes/**`（新增 `current-doc.ts` 观测 helper）；`scripts/acceptance/scenarios/**`。
- 视觉：modeline 左段变化，含 modeline 的整页基线需要更新——未被原型覆盖，更新前给 Alex 看截图。
- 关联约束：ADR 0002 §6（键入路径少一次 DOM 写入，无新增开销）。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `56a6e1b6`（分支 `feat/modeline-slim-jan01` @ `b1bf79da`） |
| released | 否 | 本批不打包 |
| machine PASS | 是（含一项环境类放行） | 合并树整档 `scripts/gate.sh visual`：`94af53f3`（本批第一批合入后的集成树）上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`；最终合并树 `5ac21f72`（第二批合入后）上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1，唯一红项是 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」30.0s 超时（不属本批改动面），负载降到 1 分钟 < 4 后单跑 3 次全过（29.1s / 28.5s / 29.1s），编排方按**环境 INVALID（负载敏感）**放行，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`、`visual-r3.log`、`100k-reruns.log`（同目录）；同树 `gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（`m8-quick.log`）。该用例已按 Alex 2027-01-01 22:35「挪到性能档」另行处理。分支期读数（`e2154ea3` 上 18/19，红项为 master 已过期的 9 张整页基线，追加更新后两个 spec 重跑全绿）只作过程记录，不作最终证据 |
| native PASS | 是 | 打包测试版 `com.lumir.app.acceptance`（构建自 master `8d01e289`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段；2027-01-01 21:37–22:25 跑批）；逐个读过 `status.txt`：1385 / 14 / 19 / 29 / 34 / 34@bg / 50 / 79 / 79@bg / 119 / 707 / 885 均为 PASS；目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/<场景 id>/status.txt`，汇总 `summary.md` / `results.json`。50 与 707 首跑（21:52、21:55）FAIL、复跑（21:58、21:59）PASS，归类**环境 INVALID**：首跑时前台被 DeepSeek Harness 抢走（首跑 click 自报 `frontmost=DeepSeek Harness`，出处为编排方会话里的 run 输出）；首跑现场已被复跑覆盖，归因依据是 `run.log` 的 FAIL 行与编排方判定，不计产品 FAIL |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 对齐会话裁决表 H 项，原话「开工，全部都可以安排了」（见上文节点 1；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`）。实施期两处表外小取舍（删「›」、删「无当前文件」文案）经编排方同意，截图经 Alex 2027-01-01 12:00 过目：「两组截图都可以」（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-modeline-slim/README.md`「Alex 裁决」段）。未扩范围。
2. 独立评审：r2（评审 tip `b1bf79da`，与合并的分支 tip 相同）verdict **clean**、合并建议 **merge**，前提是合并树整档 visual 绿（见上表）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-modeline-slim/review-r2.md`（r1 在同目录）。
3. tasks：全部勾选。
4. 门禁与真机：见上表 machine PASS / native PASS 两行。视觉基线：34 张因左段变化更新（Alex 12:00 批准，清单 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-modeline-slim/updated-baselines.txt`），另 9 张 master 已过期基线按在先裁决更新（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-modeline-slim/extra-9/README.md`）。反向必红读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/modeline-slim/mut-summary.txt`、`mut-r1-summary.txt`。远端 CI（2027-01-01 22:3x 用 `gh run list --branch master` 现读）：`d901329d` 的 rust / docs-check / visual / perf 四条均 `completed success`；`8402fbeb` 的 docs-check / visual / perf 均 `success`（未改 rust.yml 路径，rust 不适用）；`8d01e289` 四条均 `success`（如 [rust](https://github.com/boxcounter/lumir/actions/runs/53146497068)、[docs-check](https://github.com/boxcounter/lumir/actions/runs/53146497191)）。
5. 规格对账：归档前（分支 `chore/archive-jan01-batch`）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。读数见下「归档后」前的提交说明与批次报告。本 change 是 multi-tabs「文件树联动与空态」、keymap-commands「行号 gutter 的右键复制」、ui-design-system「应用骨架布局」三条有序链的第一环：`mark-gutter-menu-line-jan01`、`fix-titlebar-slot-align-jan01`、`tree-follow-jan01`、`add-external-change-marks-jan01` 的同名 delta 以本 change 的块为底，须在本 change 归档、`--archived` PASS 后再归档。

**归档后**

- 包装器：`Totals: + 0, ~ 10, - 0, → 0`；`归档后修链 0 处（扫过 7 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 归档提交 `e2bcd865`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-01-slim-modeline-path-jan01：10 条 MODIFIED，对比 185 段；人工恢复 0 段，声明认领 0 段）`（2027-01-01）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。

