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
展开；不显示档（`.git` 等）本来不在树里，定位是空动作，沿用现状；不加「定位不到」的提示（Alex 2027-01-01 15:07 裁决）。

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

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 `fix/tree-follow-jan01`） | 见分支提交 |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | `db7d2cb6`：visual `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0；quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（主仓 `.local/missions/jan01/tree-follow/gate-visual-4.log`、`gate-quick-4.log`） |
| native PASS | 否：真机跑批由编排方合并后统一做 | 场景 1350 |
| archived | 否：待归档 | 无 |
