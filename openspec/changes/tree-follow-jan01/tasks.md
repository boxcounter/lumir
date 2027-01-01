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

## 3. 真机验收场景

- [x] 3.1 新增 `scripts/acceptance/scenarios/1350-tree-follow-jan01.md`：打开折叠目录里的文件 ⇒ 树展开到该行；
      过套件 `--check`

## 4. AI 入口

- [x] 4.1 `scripts/lumir-skill-capabilities.json` 的 file-tree 条目补「打开文件时左栏自动跟随」，重新生成 lumir skill

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 5.2 `scripts/gate.sh visual`（GATE RESULT 原文见提交说明与完工报告）
- [x] 5.3 新增断言逐条反向必红（见 1.3 / 2.5）
