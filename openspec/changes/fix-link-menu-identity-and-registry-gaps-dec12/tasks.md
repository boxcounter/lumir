# Tasks: fix-link-menu-identity-and-registry-gaps-dec12

## 1. 失败测试先行（修前必须红）

- [ ] 1.1 新增视觉场景 `tests/visual/scenes/link-menu-identity-dec12.spec.ts`，挂进 `tests/visual/playwright.config.ts` 的 webkit-realua `testMatch`：两个 pane 各开一份文件（链接落在各自文档的同一显示文本区间；产品不允许同一文件在两个 pane 里同时打开，所以没法按字面造「同文件双 pane」）、菜单开着时点另一 pane 的链接；菜单开着时程序化改文档后点原位置链接；对照组：同 pane 同链接、文档未改动，再点仍关闭。修前 chromium 与 webkit-realua 两个引擎前两条都红（读数落 `.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/`）。
- [ ] 1.2 `tests/unit/activatable-registry.test.ts` 增加反向用例（修前红）：别名赋值、`attributeStyleMap.set`、`index.html` 三种旁路；偏离跟踪指针不存在、CI 上非空清单、清单为空不触发。
- [ ] 1.3 修前红读数落盘并提交测试。

## 2. 实现

- [ ] 2.1 `src/link-follow.ts`：`menuKeyOf` 改为含 `EditorView` 身份与 `view.state.doc` 身份（弱引用表分配序号），`openLinkMenuFor` 与 mousedown 判定两处同源。
- [ ] 2.2 `tests/unit/activatable-registry.test.ts`：旁路扫描补三种写法；`derivedProblems` 的跟踪指针判据改验文件存在 + CI 非空判红；删去 `DEVIATIONS.length === 0` 硬断言（由新判据取代）。
- [ ] 2.3 修后两个引擎的新场景全绿；撤销 `menuKeyOf` 的两项新增成分各做一次反向必红（变异读数落盘）。

## 3. 验证

- [ ] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 3.2 `scripts/gate.sh quick` 全绿（含 docs-check、对账门禁）
- [ ] 3.3 `scripts/gate.sh visual` 整档（走 `/tmp/lumir-visual-gate.queue` 队列）全绿；`GATE RESULT` 原文行 + 退出码入记录
- [ ] 3.4 新增 / 修改的断言逐条做**反向必红**实测：每种旁路写法各一条常驻反向用例（实测判红、恢复判绿）；链接菜单两条场景在修前代码上两个引擎都红（见 1.1）；无其他断言变化。
- [ ] 3.5 无新增验收场景：本 change 无真机行为变化（AGENTS.md 真机验收套件一节「新功能 mission 附验收场景」不适用，原因：只改切换判据的同一性定义，视觉场景已在 WebKit 真引擎里判）。
- [ ] 3.6 节点 2 记录按 `proposal.md` 的五态表填写。
