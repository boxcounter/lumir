# Tasks: tree-follow-jan01

> 证据落主仓 `.local/missions/jan01/tree-follow/`（git 外）。

## 1. 缺陷 A（切换并定位的落点）

- [x] 1.1 复现：chromium 桩 12 格矩阵修前全绿，记录见 design.md §1（未复现）
- [x] 1.2 回归断言：`tests/visual/scenes/tree-follow-jan01.spec.ts` 第一节保留为落点不变量矩阵（单独 fix 提交）
- [x] 1.3 反向必红：去掉切换后的 revealPath ⇒ 10/12 判红（a-revred.log），恢复 12/12 绿（a-green.log）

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

## 人工步骤

- 无：本 change 不起、不操作任何 Lumir 实例；场景 1350 的真机跑批由编排方合并后统一做，只用已批的测试版。开工预检（`node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/tree-follow-jan01/tasks.md`，2027-01-01 12:05）读数：`PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 5.2 `scripts/gate.sh visual`：`db7d2cb6` 上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（gate-visual-4.log）；本项留待编排方合并后勾选并落归档队列条目（全勾即触发归档队列判据）
- [x] 5.3 新增断言逐条反向必红（见 1.3 / 2.5）
