# Tasks: fix-activatable-deviations-dec12

## 0. 前置

- [ ] 0.1 确认第 3 环 `add-activatable-registry-gate-dec11` 已合并进本地 master（`tests/unit/activatable-registry.ts`、`tests/visual/scenes/activatable-census.spec.ts` 在 master 上），本分支 `git merge master`。第 3 环未合并时不开工：登记表是本 change 的改动面。
- [ ] 0.2 开工前过一遍 REVIEW.md 的「同一语义两处真源」「标题栏 preventDefault」「断言等价于子串，没有区分度」三条，对照 design.md 第 1、3、6 节。

## 1. 失败测试先行（两引擎，WebKit 必须跑）

- [ ] 1.1 新视觉场景 `tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts`（合成 fixture，域名 `example.invalid`，信息卫生 grep 一遍）：对路径链接（文件与目录，正文与工具卡片）、已加载缩略图（transcript 与 composer）、摘录引用卡片（composer 与已发送，含消息摘录卡）三类元素，逐条断言：① 元素内按下、移动超过 4px、元素内松开不激活；② `⌃`-点击（真 `⌃` 点击加补发带 `ctrlKey` 的合成 `click`）不激活；③ `⇧`-点击、`⌥`-点击不激活；④ 键盘：`Enter`、`⌘⏎` 激活，`⌥⏎`、`⌃⏎`、`⇧⏎` 不激活；⑤ 按住 `⌃` 时缩略图与卡片的计算 `cursor` 是 `default`，松开恢复；⑥ 每条负向断言配正向对照：同一元素不移动的普通点击、`⌘`-点击仍激活，元素内起、元素外止的拖拽不激活。**先在未改 `src/` 的 tip 上跑**，读数落 `.local/missions/<mission>/red-baseline.log`：各条按预期红；③ 与 `⌘⏎` 若修前已绿（读码推断被证伪），删去对应断言并把结论写回 proposal「与普查读数的两处差异」。
- [ ] 1.2 先只改登记表（第 3 节）、不改产品，跑 `activatable-census` 两引擎：这三类元素的 `ctrlClick`、`drag`、`altEnter`、hover `ctrl` 必须按新声明红（读数落同一日志）。若某项没红，说明普查的手法读不到该违反，先修普查手法再往下。
- [ ] 1.3 `tests/unit/pointer-gesture.test.ts` 先写新判据的单测（修饰键各组合、位移边界 `CLICK_JITTER_PX` 与 `+1`、`detail === 0` 不判位移、`button !== 0`、键盘判据的 `Enter` / `⌘⏎` / `⌥⏎` / `Space`），此时因函数不存在而红。
- [ ] 1.4 `tests/visual/playwright.config.ts` 的 webkit-realua `testMatch` 加入新场景；确认两引擎的用例数都进了日志（本机没有 Playwright webkit 构建时 `[visual] 跳过 project webkit-realua` 是跳过，不算 WebKit 已跑，须换有 webkit 的环境）。

## 2. 共用判据接入

- [ ] 2.1 `src/pointer-gesture.ts`：按 design.md 第 1 节增点击判据与键盘判据，修饰键规则与 `pointerClickOutcome` 共用同一内部函数；1.3 的单测转绿。
- [ ] 2.2 `createLinkEl` 与 `src/table-fullscreen.ts` 的遮罩委托监听改调点击判据，行为不变（`m460-harness-transcript-link-and-time`、`m634-harness-block-fullscreen`、`m240-table-fullscreen-links`、`activatable-link-menu-dec11` 回归全绿）；`rg CLICK_JITTER_PX src` 确认 `src/` 里只剩判据所在文件一处用法。
- [ ] 2.3 路径链接：`createPathLinkEl` 加按下记录，`click` 调判据，keydown 调键盘判据；保留元素级 `mousedown` preventDefault 与 `pathLinkActivators` 登记。
- [ ] 2.4 缩略图：`createImageCardEl` 的 `mousedown` 加记录（保留 preventDefault），`click` 调判据，加 `Enter` 修饰键拦截；`Space` 保持原生。
- [ ] 2.5 摘录卡片：`createCardEl` 的 composer 与 transcript 两态 `click` 调判据；transcript 的 `keydown` 调键盘判据；`×` 的 `stopPropagation` 与跳回出口不动。
- [ ] 2.6 `src/harness-panel.css`：`data-mod-ctrl` 规则加缩略图与摘录卡片两个选择器（显式 `default`）。无新 token、无新文案（`rg D117[0-2] src 文案-Copy.md` 确认没有人取用本批剩余号）。
- [ ] 2.7 表格全屏快照的 `⌥⏎`（lead 追加）：`SnapshotGesture` 增 `"alt"`；`src/table-fullscreen.ts` 遮罩根 keydown 用共用键盘判据分派；`src/link-follow.ts` 的 `activateSnapshotLink` 对 `alt` 且非 `↗︎` 类返回 false（先于「应用内跳转收遮罩」）；`src/snapshot-activation.ts` 图片对 `alt` 放过；`src/harness-panel.ts` 的 `harnessSnapshotActivation` 路径链接对 `alt` 放过、外链弹同一个菜单。
- [ ] 2.8 缩略图 `⌘⏎`（lead 追加）：见 2.4 的 `keydown` 接管。

## 3. 登记表与普查收紧

- [ ] 3.1 `tests/unit/activatable-registry.ts`：按 design.md 第 5 节的表改三类元素的声明，`note` 改写为合规说明。
- [ ] 3.2 `tests/unit/activatable-registry.test.ts`：加手势表一致性核对（任一登记 `ctrlClick` 与 `drag` 为「不激活」；`altEnter` 为「不激活」，值为「弹出链接菜单」的 `↗︎` 类除外），文件末尾加三个必须判红的反向输入。
- [ ] 3.3 两引擎复跑 `activatable-census`：1.2 的红转绿；`gate.sh quick` 的 `unit-tests` 绿。

## 4. 回扫既有期望

- [ ] 4.1 回扫 `harness-image-click-view-keyboard-dec08`、`m440-harness-image-card`、`m423-message-excerpt`、`harness-path-link-keep-position-nov23`、`m632-path-line-range-link` 里对这三类元素的点击与键盘期望（含 `Enter` / `Space`），逐条核对仍成立；有改动的写明原因。
- [ ] 4.2 回扫真机场景 `161-harness-path-link`、`162-harness-dir-link`、`121-harness-message-excerpt`、`127-harness-composer-image-paste`、`222-image-quote-to-chat`、`223-harness-block-fullscreen` 里对这三类元素的点击期望（真机 `click` 经 AXPress，不经鼠标位移，应不受影响），确认口径未变。

## 5. 真机验收场景（只写不跑）

- [ ] 5.1 `scripts/acceptance/scenarios/161g-harness-path-link-gestures.md`：真机 WKWebView 里路径链接的拖拽不打开、`⌃`-点击不打开（并关掉随之弹出的系统菜单）、`⌥`-点击不打开；末步普通点击仍打开（对照）。
- [ ] 5.2 `scripts/acceptance/scenarios/127g-harness-image-thumb-gestures.md`：缩略图的拖拽 / `⌃`-点击 / `⌥`-点击不放大，按住 `⌃` 时指针不是放大镜（指针形状没有 AX 读数，该项截图留证、归 Alex 手感，场景里标注），末步普通点击放大。
- [ ] 5.3 `scripts/acceptance/scenarios/121g-harness-excerpt-card-gestures.md`：摘录卡片的拖拽 / `⌃`-点击 / `⌥`-点击 / `⌥⏎` 不跳回，`⌘⏎` 与普通点击跳回，按住 `⌃` 时指针不是手形（同上截图留证）。
- [ ] 5.4 三个场景 `node scripts/acceptance/run.mjs --check` 通过（只校验格式，不运行）；`scripts/acceptance/COVERAGE.md` 按既有口径重生成。

## 6. 反向必红

逐条做，不是整批；每条在 chromium 与 webkit-realua 各判一次，红 / 绿两次读数进 `.local/missions/<mission>/`。

- [ ] 6.1 路径链接：临时去掉 `click` 里的判据调用，① 拖拽断言必红；恢复转绿。
- [ ] 6.2 缩略图：临时去掉判据调用，②③ 与拖拽断言必红；临时去掉 `Enter` 修饰键拦截，`⌥⏎` 断言必红；恢复转绿。
- [ ] 6.3 摘录卡片：同 6.2（`click` 与 `keydown` 各去一次）。
- [ ] 6.4 外观：临时去掉 CSS 里新加的两个选择器，⑤ 的 `cursor` 断言必红；再把值改写成 `auto`，断言仍必红（钉死显式值）。
- [ ] 6.5 判据本体：把 `CLICK_JITTER_PX` 改成 40，单测与拖拽场景必红。
- [ ] 6.6 登记表一致性核对：把某条登记的 `drag` 改成「跳回」，单测必红；改回转绿。
- [ ] 6.7 用来判红的变异必须先确认真的进了被测产物（第 3 环 mutation-a 的教训：变异让 tsc 失败而跑在旧产物上，读数作废）：每次变异后核对 build 退出码为 0。

## 7. 验证

- [ ] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 7.2 `scripts/gate.sh quick` 全绿，照抄 `GATE RESULT` 原文行与退出码。
- [ ] 7.3 `scripts/gate.sh visual` 全绿，照抄 `GATE RESULT` 原文行与退出码；预期没有任何基线变化，若出现基线差异先停手核对，不执行 `--update`。
- [ ] 7.4 节点 2 记录按 `proposal.md` 五态表填写；native PASS 写「场景 161g / 127g / 121g 已写未跑」或实际运行读数，不把「已写」写成「已验」。
