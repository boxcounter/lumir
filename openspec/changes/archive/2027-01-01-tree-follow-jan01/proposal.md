# Proposal: 打开文件时左栏自动跟随；定位落点居中；长列表尾部留空；「切换到它所属的 vault 并定位」落点回归

- Change ID: tree-follow-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（裁决），AI agent（起草与实现）

## 节点 1 依据

Alex 2027-01-01 09:18–09:45 对齐会话逐条确认批次事项表后的原话：「开工，全部都可以安排了」。本 change
覆盖表中两项：

- A「标签菜单 Switch to Its Vault and Reveal… 执行后左栏没定位到该文件」——缺陷：先复现，再修；
- E「打开文件时左栏自动跟随」——默认跟随：前台文档变化时文件树展开祖先、滚进视口、标当前行；本批不加设置开关。

E 的惰性目录口径由 Alex 2027-01-01 10:05 改定，原话：「去掉例外，全部跟随」。事项表里「惰性目录下的文件
不自动跟随」一句以此为准作废：惰性目录（fs-io 惰性档 / VCS 忽略）下的文件同样跟随，由既有定位按需取数
展开；不显示档（`.git` 等）本来不在树里，定位是空动作，沿用现状；不加「定位不到」的提示（Alex 2027-01-01 15:07 原话：「不用做，你也不用记下来，这件事情不用做」）。

同日追加的两条裁决（经编排方转达，原话照抄）：

- 定位落点，Alex 2027-01-01 11:10：「看不见就滚到正中间吧」。目标行完整落在左栏可视区内不动，否则滚到垂直
  居中；菜单定位、自动跟随、目录定位三种定位同一条（三种定位一致由编排方定）。动因：Alex 反馈目录结构复杂时
  定位后目标行贴在左栏最底部，不容易看到。
- 长列表尾部空白，Alex 2027-01-01 11:15：「一起做，底部留3行空白」。动因：列表长到要滚动时最后一行贴着左栏
  底边，滚到底后没有空白可以右键新建。

## Why

左栏此前只在用户点「Reveal in File Tree」时才定位；打开文件、切标签只改当前行的高亮，不展开祖先、不滚动。
文件在折叠目录里或在首屏之外时，用户看不到「当前文件在哪」。同类编辑器的默认行为是跟随：VS Code 的
`explorer.autoReveal` 默认 `true`、Zed 的 `project_panel.auto_reveal_entries` 默认 `true`（均为常见默认，
基于经验，未在本轮联网核实）。

A 的缺陷在 chromium 视觉桩上未复现（12 格矩阵全绿，记录见 design.md §1），Alex 后来也复现不了，推测当时
文件在被忽略的目录里。E 落地后，「切换并定位」最后一步打开目标文件本身会触发一次跟随，惰性目录下的目标
也会被展开，A 的推测现场因此由 E 一并覆盖；A 的落点不变量矩阵保留为回归断言。

## What Changes

- multi-tabs「文件树联动与空态」MODIFIED（以 change `slim-modeline-path-jan01` 的同名 delta 为底，两者之和；该 change 先归档）：前台文档**变化**时左栏 SHALL 自动跟随（展开全部祖先、滚进视口、
  标当前行），惰性祖先按需取数；同一前台的重复同步 MUST NOT 再展开或滚动。新增三个场景。
- file-tree「在树中定位路径」MODIFIED：消费者增加自动跟随，两者共用同一份定位实现；「滚进视口」改为完整可见
  不动、否则垂直居中。新增两个场景。
- file-tree「目录定位不动当前行」MODIFIED：滚动落点与上条同一口径、同一份实现。
- file-tree「vault 根的新建入口」MODIFIED：长列表尾部固定留约 3 行行高空白，属于既有「列表尾部之下」命中面。
  新增一个场景。
- 代码：`src/tree.ts` 新增 `FileTree.followActive` 与唯一滚动出口 `scrollTreeRowIntoView`，程序化展开时同步
  目录箭头；`src/main.ts` 的 `syncActiveDocument` 改调 `followActive`；`src/style.css` 的 `.filetree` 底部内边距
  改为 3 个行高（由 `--layout-tree-row-h` 推算）。

## Non-goals

- 不加设置开关（事项表裁决）。
- 不改「定位请求的显式例外」：标签菜单的定位仍把当前行临时改到被定位的那一行。
- 不改不显示档的可见性。

## Impact

- 影响的 specs：multi-tabs、file-tree
- 影响的代码：`src/tree.ts`、`src/main.ts`、`src/style.css`；测试 `tests/unit/tree-reveal.test.ts`、
  `tests/visual/scenes/tree-follow-jan01.spec.ts`；验收场景 1350
- 无新文案、无配置、无数据迁移

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `5ac21f72`（分支 `fix/tree-follow-jan01` @ `e2720311`） |
| released | 否：本批不打包 | 无 |
| machine PASS | 是（含一项环境类放行） | 本 change 在第二批合入，不在 `94af53f3` 集成树内，整档读数只取最终合并树：`5ac21f72` 上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1，唯一红项是 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」30.0s 超时（不属本 change 改动面），负载降到 1 分钟 < 4 后单跑 3 次全过（29.1s / 28.5s / 29.1s），编排方按**环境 INVALID（负载敏感）**放行；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`、`visual-r3.log`、`100k-reruns.log`（同目录）；同树 `gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（`m8-quick.log`）。该用例已按 Alex 2027-01-01 22:35「挪到性能档」另行处理。分支期 quick / 定点视觉读数在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tree-follow/`，只作过程记录 |
| native PASS | 是（部分覆盖） | 打包测试版 `com.lumir.app.acceptance`（构建自 master `8d01e289`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段；2027-01-01 21:37–22:25 跑批）；逐个读过 `status.txt`：1350 PASS；目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/<场景 id>/status.txt`，汇总 `summary.md` / `results.json`。未覆盖项照实写：定位落点居中与长列表尾部 3 行空白没有真机场景（套件无滚动通道，见 tasks 3a.6 与 design §4），只有视觉层断言与截图 |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 对齐会话裁决表 A、E 两项，原话「开工，全部都可以安排了」；E 的惰性目录口径 10:05「去掉例外，全部跟随」；追加裁决 11:10「看不见就滚到正中间吧」、11:15「一起做，底部留3行空白」；不显示档的提示 15:07「不用做，你也不用记下来，这件事情不用做」（见上文节点 1；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`）。截图 Alex 12:00「两组截图都可以」（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tree-follow/README.md`「Alex 裁决」段）。树点击只补齐被裁一截（评审 r2 N-1）属落点合同内的修正，未扩范围。
2. 独立评审：r3（tip `fb4711b8`）nits / merge（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tree-follow/review-r3.md`）；r3 之后分支多一个提交 `e2720311`（「评审 r3 返修」，改 `src/tree.ts`、单测、design、tasks），r4 增量复审 `fb4711b8..e2720311` verdict **clean**、合并建议 **merge**，**评审 tip `e2720311`** = 合并的分支 tip（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tree-follow/review-r4.md`）。r4 的两条 P3 不挡归档，编排方另派人处理：S-1（R-3 修法缺入库回归单测，r4 的探针修前红、修后绿）；S-2（共享取数导致提示去重）已写进 design「已知边界」。
3. tasks：全部勾选。
4. 门禁与真机：见上表。反向必红读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tree-follow/*revred*.log`（逐条见 tasks 1.3 / 2.5 / 3a / 3b / 3c / 3d）。性能读数见 design §5。远端 CI（2027-01-01 22:3x 用 `gh run list --branch master` 现读）：`d901329d` 的 rust / docs-check / visual / perf 四条均 `completed success`；`8402fbeb` 的 docs-check / visual / perf 均 `success`（未改 rust.yml 路径，rust 不适用）；`8d01e289` 四条均 `success`（如 [rust](https://github.com/boxcounter/lumir/actions/runs/53146497068)、[docs-check](https://github.com/boxcounter/lumir/actions/runs/53146497191)）。
5. 规格对账：归档前（分支 `chore/archive-jan01-batch`）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。读数见下「归档后」前的提交说明与批次报告。有序链位置：multi-tabs「文件树联动与空态」链的第二环，前一环 `slim-modeline-path-jan01` 已归档（`e2bcd865`，`--archived` PASS）；本 delta 以 slim 的块为底重抄（评审 r1 P1-1），归档前逐行核对 slim 的增改行全部在场、删去行无残留。file-tree 三条只有本 change 改。

**归档后**

- 包装器：`Totals: + 0, ~ 4, - 0, → 0`；`归档后修链 0 处（扫过 5 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 归档提交 `df6b4e6a`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-01-tree-follow-jan01：4 条 MODIFIED，对比 59 段；人工恢复 0 段，声明认领 0 段）`（2027-01-01）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。
