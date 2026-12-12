# Tasks: fix-link-menu-identity-and-registry-gaps-dec12

## 1. 失败测试先行（修前必须红）

- [x] 1.1 新增视觉场景 `tests/visual/scenes/link-menu-identity-dec12.spec.ts`，挂进 `tests/visual/playwright.config.ts` 的 webkit-realua `testMatch`：两个 pane 各开一份文件（链接落在各自文档的同一显示文本区间；产品不允许同一文件在两个 pane 里同时打开，所以没法按字面造「同文件双 pane」）、菜单开着时点另一 pane 的链接；菜单开着时程序化改文档后点原位置链接；对照组：同 pane 同链接、文档未改动，再点仍关闭。修前 chromium 与 webkit-realua 两个引擎前两条都红（4/4 红、对照 2/2 绿；读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/01-link-menu-identity-red-before-fix.log`，测试提交 `e8b169d7`）。
- [x] 1.2 `tests/unit/activatable-registry.test.ts` 增加反向用例（修前红）：别名赋值、`attributeStyleMap.set`、`index.html` 三种旁路；偏离跟踪指针不存在、CI 上非空清单、清单为空不触发。
- [x] 1.3 修前红读数落盘并提交测试（单测侧读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/02-registry-gate-tests-red-before-fix.log`，提交 `0657788f`）。

## 2. 实现

- [x] 2.1 `src/link-follow.ts`：`menuKeyOf` 改为含 `EditorView` 身份与 `view.state.doc` 身份（弱引用表分配序号），`openLinkMenuFor` 与 mousedown 判定两处同源。
- [x] 2.2 `tests/unit/activatable-registry.test.ts`：旁路扫描补三种写法；`derivedProblems` 的跟踪指针判据改验文件存在 + CI 非空判红；删去 `DEVIATIONS.length === 0` 硬断言（由新判据取代）。
- [x] 2.3 修后两个引擎的新场景全绿（6/6，另跑 activatable-link-menu-dec11 与 link-menu-viewport-dec11 共 47 条全绿）；撤销 `menuKeyOf` 新增成分做变异：去掉文档成分 ⇒ 场景 2 在两引擎红；两个成分都去掉（修前形态）⇒ 场景 1、2 在两引擎红；只去掉视图成分 ⇒ 仍全绿——视图成分在现行产品里无法单独造出区别（同一文档不会同时在两个视图里），是防御性成分，没有可判的场景，如实记录（读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/04-link-menu-key-mutations.log`）。

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 `scripts/gate.sh quick` 全绿（含 docs-check、对账门禁）
- [x] 3.3 `scripts/gate.sh visual` 整档（走 `/tmp/lumir-visual-gate.queue` 队列）全绿；`GATE RESULT` 原文行 + 退出码入记录（第一次 16/17 因 popup-nav-matrix 负载 flake 判红，第二次 17/17 PASS，见 proposal 节点 2 记录）
- [x] 3.4 新增 / 修改的断言逐条做**反向必红**实测：每种旁路写法各一条常驻反向用例；对被测实现各做一次变异（别名收集失效 / attributeStyleMap 判据失效 / index.html 退出扫描 / 指针存在性失效 / CI 判红失效 / 退回「含字样」旧判据）都被对应用例抓红，恢复后 31/31 绿（读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/03-registry-gate-mutations.log`）；链接菜单两条场景在修前代码上两个引擎都红（见 1.1）。
- 说明：`DEVIATIONS.length === 0` 的硬断言已删除（2.2），由「指针存在 + CI 非空判红」取代；`tests/unit/node-env.d.ts` 补了 `node:child_process` 与 `path.basename` 两条类型声明（单测层不装 @types/node）。
- [x] 3.5 无新增验收场景：本 change 无真机行为变化（AGENTS.md 真机验收套件一节「新功能 mission 附验收场景」不适用，原因：只改切换判据的同一性定义，视觉场景已在 WebKit 真引擎里判）。
- [x] 3.6 节点 2 记录按 `proposal.md` 的五态表填写。

## 4. 独立评审 r1 返修（lead 2026-12-12 裁定；评审卷 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/review-small-fixes-r1.md`）

- [x] 4.1 P2-1：跟踪指针须是 `.local/` 下的普通文件（目录、仓内已有文件、仓库外路径、`..` 穿越都判红），两条反向用例 + 变异读数（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/12-review-r1-registry-mutations.log` G、H；修前红 `11-review-r1-registry-tests-red.log`）。
- [x] 4.2 P2-2（回补）：当前检出是 master（分支 master，或 detached 且 HEAD 等于本地 master tip）时非空 DEVIATIONS 判红；其他分支本地可绿，CI 照旧；三种情形各有用例，变异 I、J、K 判红。
- [x] 4.3 P3-1：对照用例补「菜单开着时只改选区 / 空 effect 事务，再点同一条链接仍关闭」；`identityOf(view.state.doc)` → `identityOf(view.state)` 的变异在 chromium 与 webkit-realua 都红（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/10-link-menu-state-identity-mutation.log`）。
- [x] 4.4 P3-2：旁路扫描补 `<T>` / `satisfies` / 三元 / `||` / 链式赋值取别名与 `Object.assign` 字符串键、计算键；变异 L–P 判红；范围外写法写进 `design.md`「已知边界」。
- [x] 4.5 P3：proposal / delta / 注释删去「另一个 pane 的编辑」这一改动来源。
- [x] 4.6 popup-nav-matrix「quick-open 组合期让路」竞态：单独一个提交（`5f06ca66`）让 quick-open 的 `open()` 等到恰好 1 个 `aria-selected` 项再返回；等待改 130ms 的变异 ×10（两引擎）240/240 全绿（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/09-popup-nav-quickopen-race.log`；修前 130ms 变异 10/10 红为评审 r1 的读数）。第一次整档那条失败归类改为「已归因：测试竞态，已修」。
- [x] 4.7 `git merge master` 后 quick 15/15、相关单 spec 279 passed、持锁整档 visual 17/17 全绿，节点 2 记录已更新。
