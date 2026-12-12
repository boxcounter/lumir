# Tasks: fix-editor-image-click-dec12

## 0. 前置

- [x] 0.1 节点 1：Alex 2026-12-12「采纳 B。」（见 proposal）。
- [x] 0.2 开工前过 REVIEW.md「浮层 / 菜单关闭后交还焦点」「同一语义两处真源」「断言等价于子串，没有区分度」「值或开关声明了却没有消费者」四条，对照 design 第 1、2、5、6 节。
  - **完成**：已读；点击判据只一份（`elementClickOutcome`）、关闭后交还焦点走 `focusPreservingReadingPosition` 且 WebKit 必测、每条负向断言配正向对照、`editFirst` 零消费者退役。

## 1. 失败测试先行（两引擎，WebKit 必须跑）

- [x] 1.1 新视觉场景 `tests/visual/scenes/editor-image-click-dec12.spec.ts`；`tests/visual/playwright.config.ts` 的 webkit-realua `testMatch` 加入；单测补 `tests/unit/pointer-gesture.test.ts`、改 `tests/unit/activatable-registry.ts` / `.test.ts`；在未改 `src/` 的 tip 上跑，读数落 `.local/missions/fix-editor-image-click-dec12/`。
  - **完成**：提交 `8128053c`；红读数 `01-red-new-spec.log`（两引擎 28 红 2 绿，2 绿是方向键进入口径不变的对照）、`02-red-census-editor-body.log`（普查 editor-body 两引擎红：hover / click / cmdClick / dblClick 逐格不符）；单测 3 红（pointer-gesture 缺导出；`.cm-lp-image-zoom` 规则不存在的僵尸登记）。
- [x] 1.2 登记表改合规值、`DEVIATIONS` 清空、`editFirst` 退役，先于产品改动提交。
  - **完成**：同 `8128053c`。

## 2. 实现

- [x] 2.1 `src/pointer-gesture.ts`：`elementClickOutcome` 加 `detail ≥ 2 → ignore`；新增 `isDoubleClickUpgrade`、`imageSourceEntry`；单测转绿。
- [x] 2.2 `src/preview/image-activation.ts`（新）+ `attachments.ts` / `livePreview.ts` 接线：单击 / ⌘-点击放大、双击升级、兜底 `dblclick`、组合期守卫、焦点走 `focusPreservingReadingPosition`。
- [x] 2.3 `src/preview/theme.ts`：`.cm-lp-image-zoom` 的 `zoom-in` 与按住 `⌃` 的 `default`。无新 token、无新文案。
  - **完成**：提交 `3e833cfa`；新场景两引擎 30 条全绿（`03-green-new-spec.log`）。

## 3. 反向必红（逐条断言各造一个必须让它红的输入）

- [x] 3.1 变异实验走 `scripts/visual/mutation-check.sh`（构建失败即中止，变异前 / 后 / 恢复后主包哈希都在日志里）。
  - **完成**：`04-mutation-*.log`——m1 去掉修饰键判据 → 「⌃ / ⇧ / ⌥…」红；m2 位移判据改成 1e9 → 同一条红（拖拽）；m3 去掉组合期守卫 → 「组合期」红；m4 不装升级监听 → 「双击图片」红；m5 `src/main.ts` 交还焦点改裸 `view.focus()` → webkit-realua 「阅读位置」三条关闭路径红；m5b 同一变异在 chromium 上 4 条全绿（`04-mutation-m5b-bare-focus-chromium.log`，证实 chromium 无区分度，符合 REVIEW 29）；m8 去掉图片自身 `dblclick` 兜底 → 「双击兜底」两引擎红；m6 删掉 `⌃` 去手形规则 → 「指针外观」红；m7 去掉 `detail ≥ 2` 判据 → 单测红。每条恢复后主包哈希回到变异前（日志「恢复后」行）。

## 4. 登记表、普查与既有场景回扫

- [x] 4.1 `activatable-census`（两引擎）与相关既有场景回扫：`fix-activatable-deviations-dec12`、`harness-image-click-view-keyboard-dec08`、`m440-harness-image-card`、`m423-message-excerpt`、`m240-table-fullscreen-links`、`m634-harness-block-fullscreen`、`m633-image-quote`、`m629-image-tab-preview`、`activatable-link-menu-dec11`。
  - **完成**：`06-related.log`——普查全档与 9 个相关场景两引擎 213 绿 + 1 红（普查 editor-body 两引擎各 1 条：`dblClick` 读到「查看」，成因是 `worldOf` 把 hidden 的遮罩节点当「打开着」，oracle 缺陷，已改为判 `:not([hidden])`），复跑 `07-census-rerun.log` 20 绿；普查新增「旧口径声明判红」反向用例两引擎绿（`08-census-reverse-old-click.log`）。
- [x] 4.2 `markdown-combo.spec.ts` 的 M184 组：`dblclick` 打开改 `click`，负对照改「图内拖拽不开、单击才开」。
  - **完成**：chromium 18 绿（`05-markdown-combo.log`）。
- [x] 4.3 `tests/unit/replace-widget-registry.test.ts` 锚点（`dblclick` → `wireImageActivation`）与备注、`docs/specs/replace-widget-contracts.md` 两行措辞。

## 5. 文档与规格

- [x] 5.1 delta：`specs/attachment-display`（REMOVED 旧 + ADDED 新）、`specs/activatable-elements`（MODIFIED 3 条，整块复制）。
- [x] 5.2 ADR 0010：手势表图片一格、第 3 条面差异第 1 点、裁决记录补 Alex 2026-12-12「采纳 B。」。
- [x] 5.3 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾后 docs-check 要求有且仅有一条）。
  - **完成**：已落（条目 `fix-editor-image-click-dec12`）。DEVIATIONS 那条的跟踪指针指向的 `.local/reviews/dogfood-dec11/pending-for-alex.md` 在 git 外，不涉及 backlog 条目删除。

## 6. 真机验收场景（只写不跑）

- [x] 6.1 `scripts/acceptance/scenarios/222g-editor-image-click-lightbox-dec12.md`：单击放大、修饰 / 拖拽不放大、双击进入源码区间；按住 `⌃` 的指针外观与双击时遮罩闪现的手感留截图证据、归 Alex。`scripts/acceptance/COVERAGE.md` 与套件自检（`scripts/acceptance/check-suite.sh`）按口径更新。
  - **完成**：场景已写（只写不跑，头注列出首次真机跑要校准的三项）；`COVERAGE.md` 已重新生成；`check-suite.sh` 随 quick 的 `acceptance-suite` 绿。

## 7. 验证

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过；`scripts/docs-check.sh` 在 tip 上绿。
  - **完成**：`validate --all --strict` 34 项全过（含本 change）；docs-check 在本分支 tip 的读数见 proposal 节点 2 记录。
- [x] 7.2 `CARGO_TARGET_DIR=/tmp/lumir-target-fix-editor-image-click-dec12 scripts/gate.sh quick`：照抄 `GATE RESULT` 行与退出码。
  - **完成**：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`.local/missions/fix-editor-image-click-dec12/10-gate-quick.log`，tip `6ebace1a`）。
- [x] 7.3 `scripts/gate.sh visual`（整档，走 `/tmp/lumir-visual-gate.queue` 队列）：照抄 `GATE RESULT` 行与退出码。
  - **完成**：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`11-gate-visual.log`；`GATE PASS visual-regression 2882s`，Playwright 2949 passed / 14 skipped，新场景 30 条在内；队列 `/tmp/lumir-visual-gate.queue` 放行后整档，起 17:12 止 18:00，锁已释放、队列行已删；基线零变化）。
- [x] 7.4 节点 2 记录按 `proposal.md` 五态表填写；失败项按四类归因，不混算。
  - **完成**：已填；失败项仅一例（普查 `worldOf` 把 hidden 遮罩当打开着）= 测试 oracle 缺陷，不计产品 FAIL。

## 8. 评审 r1 返修（changes-requested，`.local/reviews/dogfood-dec11/review-image-click-r1.md`）

- [x] 8.1 P2-1：delta 加 `attachment-display`「放大查看的字节来源与性能边界」MODIFIED（整块复制，打开路径改单击、已知边界补 `⌘⏎` 缺口、两条 scenario 改单击）与 `harness`「harness 图片卡的放大查看」MODIFIED（整块复制，改一句理由）；`scripts/acceptance/fixtures/lightbox.md` 与 `markdown-combo` M209 断言消息、相关注释同批清扫。
- [x] 8.2 P3-1：REMOVED 的 Reason 改成真实约束（对账门禁按名字配对、不认 RENAMED + MODIFIED；REMOVED 不做逐段对账，人工逐条核对结论写明）；proposal 同步。
- [x] 8.3 P3-2：m5 变异在 chromium 上补跑，日志 `04-mutation-m5b-bare-focus-chromium.log`（4 条全绿）；design / tasks / proposal 措辞改为有日志支撑的说法。
- [x] 8.4 P3-3：222g 双击步骤用 editorWitness 读主选区（head 42），前后各一次见证，文档基线不变；头注③写明判据与「什么都没做必判红」。
- [x] 8.5 P3-4：补「双击兜底」场景（两引擎）与 m8 反向必红（两引擎红，`04-mutation-m8-*`）。
- [x] 8.6 P3-6：「主动作与手势表」判据口径段补一句双击第二下（`detail` ≥ 2）不激活。
- [x] 8.7 P3-5：告知项写入 design 第 9 节，随 222g 手感截图报 Alex。
- [x] 8.8 `git merge master`（REVIEW 第 30 条、门禁负载复核修复，纯 docs / scripts）。
