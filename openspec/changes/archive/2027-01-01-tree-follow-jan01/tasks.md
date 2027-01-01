# Tasks: tree-follow-jan01

> 证据落主仓 `.local/missions/jan01/tree-follow/`（git 外）。

## 1. 缺陷 A（切换并定位的落点）

- [x] 1.1 复现：chromium 桩 12 格矩阵修前全绿，记录见 design.md §1（未复现）
- [x] 1.2 回归断言：`tests/visual/scenes/tree-follow-jan01.spec.ts` 第一节保留为落点不变量矩阵（单独 fix 提交）
- [x] 1.3 反向必红：去掉切换后的 revealPath ⇒ 10/12 判红（a-revred.log），恢复 12/12 绿（a-green.log）；读数取自 A 的回归提交（rebase 后为 `90fec446`，E 落地前），见 design §1
- [x] 1.4 矩阵补不显示档一格（`.git` 下的文件 ⇒ 静默空动作），design §1 补说明（评审 r1 P2-4）

## 2. 自动跟随（E）

- [x] 2.1 `src/tree.ts`：`FileTree.followActive`，复用 `reveal`（惰性祖先按需取数，Alex 10:05 裁决「去掉例外，全部跟随」）
- [x] 2.2 `src/main.ts`：`syncActiveDocument` 改调 `tree.followActive`
- [x] 2.3 单测属性矩阵与四条边界（`tests/unit/tree-reveal.test.ts`）
- [x] 2.4 视觉场景四条（`tests/visual/scenes/tree-follow-jan01.spec.ts` 第二节）
- [x] 2.5 反向必红：不跟随 ⇒ 单测 12 条、视觉 4/4 判红（e-unit-revred-nofollow.log、e-vis-revred-nofollow.log）；
      去掉「只在前台变化时跟随」⇒ 重复同步两条判红（e-unit-revred-guard.log、e-vis-revred-guard.log）；恢复全绿（e-vis-green.log）

## 3. 定位落点居中与长列表尾部空白（Alex 11:10 / 11:15 追加裁决）

- [x] 3a.1 `src/tree.ts`：唯一滚动出口 `scrollTreeRowIntoView`（完整可见不动，否则 `block: center`）+ 纯函数 `treeRowFullyVisible`
- [x] 3a.2 程序化展开同步目录箭头（`expandNode`），单测补断言；反向必红：去掉同步 ⇒ 9 条红（caret-revred.log）
- [x] 3a.3 视觉三条落点断言；反向必红：改回 nearest ⇒ 两条居中断言红、不动断言绿（landing-revred-nearest.log）；
      去掉「完整可见不动」⇒ 不动断言红（landing-revred-always.log）
- [x] 3a.4 `src/style.css`：`.filetree` 底部内边距 = `calc(3 * var(--layout-tree-row-h))`
- [x] 3a.5 视觉三条尾部空白断言；反向必红：底部内边距改回 `--sp-6` ⇒「≥ 3 行高」红（tail-revred.log）
- [x] 3a.6 真机场景不扩（套件无滚动通道，滚不到长列表底部），见 design.md §4
- [x] 3a.7 截图：`.local/reviews/jan01-tree-follow/`（落点候选、实现后的居中落点、长列表滚到底 light / dark）

## 3. 真机验收场景

- [x] 3.1 新增 `scripts/acceptance/scenarios/1350-tree-follow-jan01.md`：打开折叠目录里的文件 ⇒ 树展开到该行；
      过套件 `--check`

## 4. AI 入口

- [x] 4.1 `scripts/lumir-skill-capabilities.json` 的 file-tree 条目补「打开文件时左栏自动跟随」，重新生成 lumir skill

## 3b. 评审 r1 返修

- [x] 3b.1 P1-1：multi-tabs「文件树联动与空态」以 slim-modeline-path-jan01 的 delta（`b1bf79da`，与 integrate/jan01-batch 逐字相同）为底整块重抄，三处 modeline 口径逐字在场；本 change 的跟随段与场景保留。归档顺序：modeline 先、本 change 后
- [x] 3b.2 P2-1：「已跟随」只在落地后记；前台路径经 `applyChanges` 进入模型时补跟随。单测三条；反向必红：去掉补跟随 / 去掉「落地才记」各判红 1 条（r1-catchup-revred.log、r1-landed-revred.log）
- [x] 3b.3 P2-2：spec 与 design 改准尾部空白的滚动口径；视觉补边界用例（差不到 3 行 ⇒ 可滚、gap ≥ 3 行高）
- [x] 3b.4 P2-3：性能读数见 design §5；`renderChildren` 改一次挂载（去 O(n²)），跟随挪到首帧之后；脚本 `.local/missions/jan01/tree-follow/perf-probe.spec.ts`、`perf-run.sh`
- [x] 3b.5 P3-2：尾部右键用例改点在末行下 2 行高处（旧底距必红：r1-tail-revred.log 3/4 红，余下一条是短列表用例）；删掉键入空步骤；spec / design 删掉 dirty 例子
- [x] 3b.6 P3-3：完整可见判定用 `clientTop` + `clientHeight`
- [x] 3b.7 P3-4：菜单定位带代次，前台变化即作废；单测 1 条，反向必红（r1-menuguard-revred.log）
- [x] 3b.8 P3-5：同一惰性目录的取数失败提示只弹一次（换 vault 清空）
- [x] 3b.9 P3-6：注释与 design 的 nearest 残留改准

## 3c. 评审 r2 返修

- [x] 3c.1 N-1：树点击发起的打开只补齐被裁的一截（`nearest`），其余入口照旧居中；multi-tabs delta 补例外与场景；单测 1 条、视觉 1 条；反向必红：单测 r2-n1-route-revred.log、视觉 r2-n1-visual-revred.log
- [x] 3c.2 N-3：菜单定位落地即接管本次前台的跟随；单测 1 条；反向必红 r2-n3-settle-revred.log
- [x] 3c.3 N-4：惰性取数带发起方，只对定位 / 跟随的失败提示去重；单测 1 条（发起方）；反向必红 r2-n4-origin-revred.log
- [x] 3c.4 N-5：`lazyDirFailureToasted` 挪到 `loadVault` 的文档注释上方
- [x] 3c.5 N-6：文档里 rebase 前的提交号换成分支上真实存在的提交号
- [x] 3c.6 P2-4 的裁决原话照抄进 design §1 与 proposal

## 3d. 评审 r3 返修

- [x] 3d.1 R-2：只有自动跟随报 `locate`，菜单定位与目录链接改报 `manual`（失败每次提示）；发起方单测覆盖四种入口；反向必红 r3-r2-origin-revred.log
- [x] 3d.2 R-1：N-3 单测末步改为折叠目录里的文件，断言祖先展开并有一次滚动；反向必红（去掉跟随）该条判红，r3-r1-nofollow-revred.log
- [x] 3d.3 R-3 / R-4：design 写明已知边界；R-3 顺手在「前台没变」分支清掉点击记录

## 人工步骤

- 无：本 change 不起、不操作任何 Lumir 实例；场景 1350 的真机跑批由编排方合并后统一做，只用已批的测试版。开工预检（`node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/tree-follow-jan01/tasks.md`，2027-01-01 12:05）读数：`PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 5.2 `scripts/gate.sh visual` 整档：合并树 `5ac21f72`（本 change 合入后）上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）` 退出码 1，唯一红为 100k 列表用例，按环境类放行（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`）；归档队列条目随节点 2 记录同提交落
- [x] 5.3 新增断言逐条反向必红（见 1.3 / 2.5）
