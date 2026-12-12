# Tasks: align-link-activation-dec11

## 0. 探针（先行，结果写进 design.md 再动实现）

- [x] 0.1 真机 WKWebView 探针：Alex 05:50 观察「按住 ⌘ 时光标为手形」，原「变箭头」问题未复现——不再改 ⌘ 光标；探针脚本 `scripts/acceptance/probe-link-cursor.mjs` / `scripts/acceptance/probes/link-activation.md` 已备（未执行，因问题未复现）。
- [x] 0.2 真机探针：普通点击外链零闪烁——Alex 06:00「没有闪一下」；双击「能接受」。

## 1. 编辑器正文

- [x] 1.1 `src/link-follow.ts`：普通点击按类别分派——应用内笔记照旧跟随，纯锚点与 `⌘⏎` 同结果，外链 / 资产弹链接菜单；抬起判定沿用 `pointerClickOutcome`（扩出「menu」结果，单测覆盖修饰键 / 位移 / 源会话三条）。
- [x] 1.2 新模块 `src/link-menu.ts`：菜单 DOM（完整目标换行、打开项 / 复制 / 编辑）、持焦与键盘（`↑` `↓` `⌃N` `⌃P` `Enter` `Esc` `⌃G` `Tab`）、Escape 层栈登记、主动 / 被动关闭的焦点归还、面内放置与翻转钳制；打开项调用 `link.follow` 的同一条跟随函数。
- [x] 1.3 命令 `link.actions`（`Alt-Enter`，global，命中才消费）：`src/keys.ts`、`src/command-meta.ts`、`src/main.ts`；判定复用 `linkTargetAt`。
- [x] 1.4 外观：vault 外只读文档不可激活内部链接去手形（Alex 06:00「没有显示手形」）、按住 ⌃ 去手形（含 harness 外链，显式 `cursor: default`）已完成并有场景；⌘ 按住光标 Alex 05:50 观察为手形、原「变箭头」问题未复现，不再改。

## 2. harness

- [x] 2.1 `src/harness-panel.ts` 的 `createLinkEl`：普通点击 / `Enter` 弹菜单（无编辑项），`⌘`-点击 / `⌘⏎` 直达，`⌃`-点击让开；锚 `tabIndex = 0`；路径 button、已加载缩略图同样显式 `tabIndex = 0`。
- [x] 2.2 按键落在这些元素上时 composer 的发送 / 编辑逻辑不触发（单测或视觉场景覆盖）。

## 3. 文案与规格清扫

- [x] 3.1 `文案-Copy.md` 与 `src/copy-data.ts` 登记 proposal 第 5 条列出的词条（编号取实现时的下一个空闲号），同批确认无未被消费的词条。
- [x] 3.2 全仓 `rg` 「既有安全语义」「裸点击 SHALL 不拦截」与代码注释里的同义旧口径（含 `src/link-follow.ts` 的注释），随本 change 改准，不留新旧并存。

## 4. 测试

- [x] 4.1 新视觉场景 `tests/visual/scenes/activatable-link-menu-dec11.spec.ts`：本 change 全部 `activatable-elements` 与 `keymap-commands` 新场景（计算 `cursor`、桩记录 `open_external_url` / `link_open_path`、剪贴板、选区前后、焦点归属、eink 计算样式）。
- [x] 4.2 回扫并改写既有期望：`tests/visual/scenes/render-link.spec.ts`、`tests/visual/scenes/m460-harness-transcript-link-and-time.spec.ts`（点击改为先弹菜单）、`tests/visual/scenes/url-cjk-boundary-nov21.spec.ts`、`tests/visual/scenes/unify-document-navigation-dec06.spec.ts`、`tests/unit/keys.test.ts` 的绑定计数、键位面板场景（`m131-keymap-table` / `m133-describe-bindings`）里的条目数。
- [x] 4.3 新增 / 修改的断言逐条做反向必红（例：把菜单恢复选区的代码去掉，「选区与点击前相同」必须判红），两次读数进证据。

## 5. 真机验收

- [x] 5.1 改写 `scripts/acceptance/scenarios/12-links.md`（外链 / 资产普通点击改为弹菜单，⌘-Click 直达不变）与 `scripts/acceptance/scenarios/152-harness-transcript-link-and-time.md`（面板链接普通点击弹菜单、⌘-点击直达）。
- [x] 5.2 新场景：`12m-link-menu-dec11` 与 `152t-harness-link-tab` 已写并经真机运行（读数见各自证据目录）；vault 外只读文档内部链接无手形（Alex 06:00「没有显示手形」）、⌘ 按住光标为手形（Alex 05:50 观察，未复现「变箭头」）。
- [x] 5.3 回扫 `scripts/acceptance/scenarios/899-unify-document-navigation-dec06.md` 与 `865-wikilink-caret-reveal-nov24.md` 的普通点击期望，确认内部链接口径未变。

## 6. 视觉基线（人肉裁决点）

- [x] 6.1 跑 `scripts/visual/run.sh` 列出失败与缺失基线；预期清单：新场景的菜单截图（浅 / 深 / eink 各一，新增）、键位面板整页截图（多一行 `link.actions`，若该场景有整页基线）。实际清单以运行结果为准。（实际清单：仅新增 5 张元素级基线——编辑器 浅 / 深 / eink、harness 浅 / eink；键位面板场景无整页基线，只改了行数断言，无基线变化）
- [x] 6.2 把新旧截图放到 `.local/reviews/<批次>/align-link-activation/` 并停下报告，**不执行 `--update`**，等 Alex 过目。（候选与原型对照放在 `.local/reviews/dogfood-dec11/baselines/impl-align-link-activation-dec11/`；lead 按 Alex 22:10 的授权于 2026-12-12 01:05 代为过目、准许新建，decision-log 有记录；基线于 8eba5166 新建，没有 `--update` 其他基线）

## 7. 验证

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（合并 master 后读数见提交说明）
- [x] 7.2 `scripts/gate.sh visual` 全绿（照抄 `GATE RESULT` 原文行与退出码）（读数：50f865d8 上 `GATE RESULT: 17/17 PASS（SKIP 0）`，exit 0，`.local/missions/impl-align-link-activation-dec11/gate-visual.log`；合并 master 与评审 r1 修复之后的整档复跑见 r1-delta 的读数）
- [x] 7.3 节点 2 记录已按 `proposal.md` 五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因，见 proposal.md。
