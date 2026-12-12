# Tasks: fix-activatable-deviations-dec12

## 0. 前置

- [x] 0.1 确认第 3 环 `add-activatable-registry-gate-dec11` 已合并进本地 master（`tests/unit/activatable-registry.ts`、`tests/visual/scenes/activatable-census.spec.ts` 在 master 上），本分支 `git merge master`。第 3 环未合并时不开工：登记表是本 change 的改动面。
  - **完成**：同一分支上先于本 change 提交（第 3 环登记表与普查场景在本分支，未经 master）；合并顺序与归档顺序由编排方定。
- [x] 0.2 开工前过一遍 REVIEW.md 的「同一语义两处真源」「标题栏 preventDefault」「断言等价于子串，没有区分度」三条，对照 design.md 第 1、3、6 节。
  - **完成**：已读；共用判据落 `src/pointer-gesture.ts`、三类元素的 `mousedown` preventDefault 都留在元素级、断言都配正向对照。

## 1. 失败测试先行（两引擎，WebKit 必须跑）

- [x] 1.1 新视觉场景 `tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts`（合成 fixture，域名 `example.invalid`，信息卫生 grep 一遍）：对路径链接（文件与目录，正文与工具卡片）、已加载缩略图（transcript 与 composer）、摘录引用卡片（composer 与已发送，含消息摘录卡）三类元素，逐条断言：① 元素内按下、移动超过 4px、元素内松开不激活；② `⌃`-点击（真 `⌃` 点击加补发带 `ctrlKey` 的合成 `click`）不激活；③ `⇧`-点击、`⌥`-点击不激活；④ 键盘：`Enter`、`⌘⏎` 激活，`⌥⏎`、`⌃⏎`、`⇧⏎` 不激活；⑤ 按住 `⌃` 时缩略图与卡片的计算 `cursor` 是 `default`，松开恢复；⑥ 每条负向断言配正向对照：同一元素不移动的普通点击、`⌘`-点击仍激活，元素内起、元素外止的拖拽不激活。**先在未改 `src/` 的 tip 上跑**，读数落 `.local/missions/<mission>/red-baseline.log`：各条按预期红；③ 与 `⌘⏎` 若修前已绿（读码推断被证伪），删去对应断言并把结论写回 proposal「与普查读数的两处差异」。
  - **完成**：新场景 `tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts`（27 条 / 引擎）；未改 `src/` 的 tip 上两引擎 **42 红 12 绿**（.local/missions/impl-add-activatable-registry-gate-dec11/red-baseline-fix-deviations.log`；dist `main-DH0rUqHw.js`）。读码推断核实：旧 src 探针（`probe-old-src-modifiers.txt`）路径链接与缩略图的 ⇧ / ⌥-点击修前就激活（证实）、缩略图 ⌘⏎ 修前不放大（产品缺口，非登记漏填），差异节已写回 proposal。
- [x] 1.2 先只改登记表（第 3 节）、不改产品，跑 `activatable-census` 两引擎：这三类元素的 `ctrlClick`、`drag`、`altEnter`、hover `ctrl` 必须按新声明红（读数落同一日志）。若某项没红，说明普查的手法读不到该违反，先修普查手法再往下。
  - **完成**：只改登记表、不改产品，普查两引擎：表格快照 / harness 正文 / 工具卡片 / 图片卡 / 块全屏 / 摘录卡共 **12 红**（.local/missions/impl-add-activatable-registry-gate-dec11/census-red-oldsrc.log`，旧 src 构建 `main-DH0rUqHw.js`）；普查的拖拽与 ⌃-点击手法读得到这些违反。
- [x] 1.3 `tests/unit/pointer-gesture.test.ts` 先写新判据的单测（修饰键各组合、位移边界 `CLICK_JITTER_PX` 与 `+1`、`detail === 0` 不判位移、`button !== 0`、键盘判据的 `Enter` / `⌘⏎` / `⌥⏎` / `Space`），此时因函数不存在而红。
  - **完成**：`tests/unit/pointer-gesture.test.ts` 先写、因函数不存在而红（`does not provide an export named elementClickOutcome`），实现后 14 绿（含位移边界、`detail === 0`、非主键、键盘判据、4px 钉死）。
- [x] 1.4 `tests/visual/playwright.config.ts` 的 webkit-realua `testMatch` 加入新场景；确认两引擎的用例数都进了日志（本机没有 Playwright webkit 构建时 `[visual] 跳过 project webkit-realua` 是跳过，不算 WebKit 已跑，须换有 webkit 的环境）。
  - **完成**：webkit-realua `testMatch` 已加；本机有 Playwright webkit 构建，两引擎各 27 条都进了日志（54 条）。

## 2. 共用判据接入

- [x] 2.1 `src/pointer-gesture.ts`：按 design.md 第 1 节增点击判据与键盘判据，修饰键规则与 `pointerClickOutcome` 共用同一内部函数；1.3 的单测转绿。
  - **完成**：`elementClickOutcome` / `elementKeyOutcome` / `elementPressOf` / `elementReleaseOf`，修饰键规则与 `pointerClickOutcome` 共用内部函数 `blocksActivation`。
- [x] 2.2 `createLinkEl` 与 `src/table-fullscreen.ts` 的遮罩委托监听改调点击判据，行为不变（`m460-harness-transcript-link-and-time`、`m634-harness-block-fullscreen`、`m240-table-fullscreen-links`、`activatable-link-menu-dec11` 回归全绿）；`rg CLICK_JITTER_PX src` 确认 `src/` 里只剩判据所在文件一处用法。
  - **完成**：`createLinkEl` 与 `src/table-fullscreen.ts` 遮罩委托监听已改调；`rg CLICK_JITTER_PX src` 只剩 `src/pointer-gesture.ts`；`m460` / `m634` / `m240-*` / `activatable-link-menu-dec11` 回归 156 绿。
- [x] 2.3 路径链接：`createPathLinkEl` 加按下记录，`click` 调判据，keydown 调键盘判据；保留元素级 `mousedown` preventDefault 与 `pathLinkActivators` 登记。
  - **完成**：已接入；元素级 `mousedown` preventDefault 与 `pathLinkActivators` 保留。
- [x] 2.4 缩略图：`createImageCardEl` 的 `mousedown` 加记录（保留 preventDefault），`click` 调判据，加 `Enter` 修饰键拦截；`Space` 保持原生。
  - **完成**：已接入；`keydown` 对所有 `Enter` 变体 `preventDefault`，无修饰与 ⌘ 直接放大，Space 保持原生。
- [x] 2.5 摘录卡片：`createCardEl` 的 composer 与 transcript 两态 `click` 调判据；transcript 的 `keydown` 调键盘判据；`×` 的 `stopPropagation` 与跳回出口不动。
  - **完成**：已接入（composer 与 transcript 两态；composer 的 `mousedown` 记录按下点并保留 preventDefault）。
- [x] 2.6 `src/harness-panel.css`：`data-mod-ctrl` 规则加缩略图与摘录卡片两个选择器（显式 `default`）。无新 token、无新文案（`rg D117[0-2] src 文案-Copy.md` 确认没有人取用本批剩余号）。
  - **完成**：`src/harness-panel.css` 加两个选择器，值显式 `default`；无新 token、无新文案（本批剩余文案号未取用）。
- [x] 2.7 表格全屏快照的 `⌥⏎`（lead 追加）：`SnapshotGesture` 增 `"alt"`；`src/table-fullscreen.ts` 遮罩根 keydown 用共用键盘判据分派；`src/link-follow.ts` 的 `activateSnapshotLink` 对 `alt` 且非 `↗︎` 类返回 false（先于「应用内跳转收遮罩」）；`src/snapshot-activation.ts` 图片对 `alt` 放过；`src/harness-panel.ts` 的 `harnessSnapshotActivation` 路径链接对 `alt` 放过、外链弹同一个菜单。
  - **完成**：已实现（`SnapshotGesture` 增 `"alt"`，编辑器快照经 `activateSnapshotLink`、harness 快照经 `harnessSnapshotActivation`）；场景两条（编辑器表格快照、harness 表格快照）两引擎绿。
- [x] 2.8 缩略图 `⌘⏎`（lead 追加）：见 2.4 的 `keydown` 接管。
  - **完成**：已实现（见 2.4）；场景「键盘手势 · 缩略图」两处两引擎绿。

## 3. 登记表与普查收紧

- [x] 3.1 `tests/unit/activatable-registry.ts`：按 design.md 第 5 节的表改三类元素的声明，`note` 改写为合规说明。
  - **完成**：已改；`note` 改写为合规说明。
- [x] 3.2 `tests/unit/activatable-registry.test.ts`：加手势表一致性核对（任一登记 `ctrlClick` 与 `drag` 为「不激活」；`altEnter` 为「不激活」，值为「弹出链接菜单」的 `↗︎` 类除外），文件末尾加三个必须判红的反向输入。
  - **完成**：一致性简式核对已加（`tests/unit/activatable-registry.test.ts` 的 `entryProblems`，三个反向输入）；第 3 环返修后的「期望值由 ADR 手势表推导」核对（`derivedProblems`）是它的强化版，本 change 的违反点由它兜住。
- [x] 3.3 两引擎复跑 `activatable-census`：1.2 的红转绿；`gate.sh quick` 的 `unit-tests` 绿。
  - **完成**：两引擎复跑 `activatable-census`：1.2 的红转绿（32 条绿），`gate.sh quick` 的 `unit-tests` 绿。

## 4. 回扫既有期望

- [x] 4.1 回扫 `harness-image-click-view-keyboard-dec08`、`m440-harness-image-card`、`m423-message-excerpt`、`harness-path-link-keep-position-nov23`、`m632-path-line-range-link` 里对这三类元素的点击与键盘期望（含 `Enter` / `Space`），逐条核对仍成立；有改动的写明原因。
  - **完成**：回扫 `harness-image-click-view-keyboard-dec08` / `m440` / `m423` / `harness-path-link-keep-position-nov23` / `m632` 等 11 份场景 156 绿（含 webkit）；单测里 `harness-thumb-cache` 与 `harness-transcript-render` 的点击替身缺 `button` / `detail` 字段（真事件一定有），已补真 MouseEvent 主键字段，原因写在替身注释里。
- [x] 4.2 回扫真机场景 `161-harness-path-link`、`162-harness-dir-link`、`121-harness-message-excerpt`、`127-harness-composer-image-paste`、`222-image-quote-to-chat`、`223-harness-block-fullscreen` 里对这三类元素的点击期望（真机 `click` 经 AXPress，不经鼠标位移，应不受影响），确认口径未变。
  - **完成**：161 / 162 / 121 / 127 / 222 / 223 对这三类元素都是 AXPress / 坐标点击，没有 `modifiers`、没有 `drag`（121 的 `drag` 是在编辑器正文造选区）；点击经 AXPress 无位移无修饰，口径未变。

## 5. 真机验收场景（只写不跑）

- [x] 5.1 `scripts/acceptance/scenarios/161g-harness-path-link-gestures.md`：真机 WKWebView 里路径链接的拖拽不打开、`⌃`-点击不打开（并关掉随之弹出的系统菜单）、`⌥`-点击不打开；末步普通点击仍打开（对照）。
  - **完成**：已写，未跑。
- [x] 5.2 `scripts/acceptance/scenarios/127g-harness-image-thumb-gestures.md`：缩略图的拖拽 / `⌃`-点击 / `⌥`-点击不放大，按住 `⌃` 时指针不是放大镜（指针形状没有 AX 读数，该项截图留证、归 Alex 手感，场景里标注），末步普通点击放大。
  - **完成**：已写，未跑。
- [x] 5.3 `scripts/acceptance/scenarios/121g-harness-excerpt-card-gestures.md`：摘录卡片的拖拽 / `⌃`-点击 / `⌥`-点击 / `⌥⏎` 不跳回，`⌘⏎` 与普通点击跳回，按住 `⌃` 时指针不是手形（同上截图留证）。
  - **完成**：已写，未跑。
- [x] 5.4 三个场景 `node scripts/acceptance/run.mjs --check` 通过（只校验格式，不运行）；`scripts/acceptance/COVERAGE.md` 按既有口径重生成。
  - **完成**：`run.mjs --check` 370 个场景通过；`coverage.mjs` 已重生成。

## 6. 反向必红

逐条做，不是整批；每条在 chromium 与 webkit-realua 各判一次，红 / 绿两次读数进 `.local/missions/<mission>/`。

- [x] 6.1 路径链接：临时去掉 `click` 里的判据调用，① 拖拽断言必红；恢复转绿。
  - **完成**：路径链接去掉点击判据：两引擎「指针手势 · 路径链接」6 条红（`fix-mutations.log`）。
- [x] 6.2 缩略图：临时去掉判据调用，②③ 与拖拽断言必红；临时去掉 `Enter` 修饰键拦截，`⌥⏎` 断言必红；恢复转绿。
  - **完成**：缩略图去掉点击判据：4 红；去掉键盘判据：4 红（两引擎）。
- [x] 6.3 摘录卡片：同 6.2（`click` 与 `keydown` 各去一次）。
  - **完成**：摘录卡去掉点击判据：8 红；去掉键盘判据：4 红（两引擎）。
- [x] 6.4 外观：临时去掉 CSS 里新加的两个选择器，⑤ 的 `cursor` 断言必红；再把值改写成 `auto`，断言仍必红（钉死显式值）。
  - **完成**：去掉两个选择器：12 红；值改 `auto`：8 红（两引擎）。
- [x] 6.5 判据本体：把 `CLICK_JITTER_PX` 改成 40，单测与拖拽场景必红。
  - **完成**：`CLICK_JITTER_PX` 改 40：拖拽场景 4 红；单测起初**没红**（边界测试都相对常量），已加「钉死 4px」一条，复跑单测红（`fix-mutations-2.log`）。
- [x] 6.6 登记表一致性核对：把某条登记的 `drag` 改成「跳回」，单测必红；改回转绿。
  - **完成**：路径链接登记的 `drag` 改回实况：单测 3 条红（`fix-mutations-2.log`，`--no-build` 形态）。
- [x] 6.7 用来判红的变异必须先确认真的进了被测产物（第 3 环 mutation-a 的教训：变异让 tsc 失败而跑在旧产物上，读数作废）：每次变异后核对 build 退出码为 0。
  - **完成**：变异实验统一走 `scripts/visual/mutation-check.sh`：构建失败即中止、打印变异前 / 后 / 恢复后的主包哈希（变异后必须与变异前不同）；全部 build exit 0，恢复后回到 `main-Cv84LNyV.js`。

## 7. 验证

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
  - **完成**：`validate --all --strict` 通过（`gate.sh quick` 的 `openspec-validate` 行）。
- [x] 7.2 `scripts/gate.sh quick` 全绿，照抄 `GATE RESULT` 原文行与退出码。
  - **完成**：`GATE RESULT: 15/15 PASS（SKIP 0）`，exit 0（.local/missions/impl-add-activatable-registry-gate-dec11/gate-quick-r2.log`）。
- [x] 7.3 `scripts/gate.sh visual` 全绿，照抄 `GATE RESULT` 原文行与退出码；预期没有任何基线变化，若出现基线差异先停手核对，不执行 `--update`。
  - **完成**：`GATE RESULT: 17/17 PASS（SKIP 0）`，exit 0（队列放行后整档，`GATE PASS visual-regression 2667s`，Playwright 2917 passed / 14 skipped，含 `fix-activatable-deviations-dec12` 54 条与 `activatable-census` 36 条两引擎全 ✓；.local/missions/impl-add-activatable-registry-gate-dec11/gate-visual-r2.log`、`gate-visual-regression-r2-full.log`）；没有任何基线变化（本 change 无新像素）。
- [x] 7.4 节点 2 记录按 `proposal.md` 五态表填写；native PASS 写「场景 161g / 127g / 121g 已写未跑」或实际运行读数，不把「已写」写成「已验」。
  - **完成**：已按 `proposal.md` 五态表填写：native PASS 写「场景 161g / 127g / 121g 已写未跑」。
