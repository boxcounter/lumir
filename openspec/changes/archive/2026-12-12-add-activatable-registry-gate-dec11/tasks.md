# Tasks: add-activatable-registry-gate-dec11

## 0. 前置

- [x] 0.1 确认第 1、2 环已实现并合并（普查需要所有登记面合规）。核对：第 1 环 `align-link-activation-dec11` 与第 2 环 `align-snapshot-link-activation-dec11` 均已归档进本地 master（第 2 环合并 35e1c5cd、归档 cd5931fb），本分支已 `git merge master`（24277339）。

## 1. 注册表层

- [x] 1.1 登记表数据与对账单测。**实现形态与原稿的一处差异**：数据放 `tests/unit/activatable-registry.ts`（`REGISTRY`、受控词表、内容类名前缀表、控件豁免表、面表），对账单测是 `tests/unit/activatable-registry.test.ts`。原因：普查场景跑在 Playwright 里，不能 import 一个 node:test 文件（import 即注册并执行其中的用例），数据分文件才能让两层共读同一份真源；先例 `tests/unit/editor-transition-matrix.ts`。单测内容：静态扫描 `src/style.css`、`src/harness-panel.css`、`src/preview/*.ts`（CodeMirror 主题对象）；双向对账；测试指针存在性；词表校验；每个面至少一条声明；手势与外观一致（外观如实的机器化）；旁路防线（脚本直接写 cursor）。
- [x] 1.2 文件末尾逐条反向输入：未登记的手形选择器（CSS 与主题两路）、僵尸选择器与僵尸控件豁免、删一条登记、不存在的测试指针、词表外取值、缺手势、漏登的面、空声明面混入元素登记、有手形却点不动 / 可点却没手形 / 无手形却登记规则 / ⌃ 按住仍显示手形、脚本直接写 cursor，各自判红。

## 2. 普查层

- [x] 2.1 合成 fixture `tests/visual/fixtures/activatable-census/`（七份：editor / readonly / frontmatter / table / codeblock / harness-body / harness-table；其余 harness 面的消息在场景里内联）。信息卫生：域名一律 `example.invalid`，笔记名与路径是合成的；提交前 grep 过。
- [x] 2.2 `tests/visual/scenes/activatable-census.spec.ts`：十个面各一个用例；每面遍历内容根下全部自己声明手形的元素（排除继承来的后代、控件、面内 chrome）并要求命中登记；空声明面断言零手形；每类元素实测三态 hover 与七种手势里能合成的六种（普通点击、⌘-点击、⌃-点击、拖拽、⌘⏎、Enter、⌥⏎；编辑面的 Enter 是换行，不测），再对每一个手形元素各点一次。两个引擎（chromium、webkit-realua）。
- [x] 2.3 反向必红：两层。**常驻**：场景内五个用例把同一条判据（`censusFace`）跑在变异输入上（幽灵手形元素点不动、漏登元素、漏登的面、空声明面里塞手形元素、声明与实际不符），要求判红。**源码级一次性实验**（读数见 `.local/missions/impl-add-activatable-registry-gate-dec11/mutation-readings.log`）：（a）把表格全屏遮罩根的委托监听改挂 dblclick → 表格快照面 chromium 与 WebKit 都判红，逐元素「有手形却点不动」；（b）给代码块全屏内容加手形规则 → 空声明面判红；（c）删一条登记 → 单测与普查都判红。恢复后判绿。第一次做 (a) 时变异让 tsc 失败、build 失败、用了旧产物而「绿」，读数作废，已用可编译的变异重做（见读数日志）。

## 3. 门禁接线

- [x] 3.1 `tests/unit/run.mjs` 按 `*.test.ts` 收录新单测（`gate.sh quick` 的 unit-tests：见 gate-quick.log）；新场景在 `LUMIR_VISUAL_STRUCTURAL=1` 下全部执行（结构 / 计算属性断言，不含像素），并加入 `tests/visual/playwright.config.ts` 的 webkit-realua testMatch。

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（`gate.sh quick` 的 openspec-validate）。
- [x] 4.2 `scripts/gate.sh visual` 全绿：`GATE RESULT: 17/17 PASS（SKIP 0）`，exit 0（队列放行后整档，日志 `.local/missions/impl-add-activatable-registry-gate-dec11/gate-visual.log`）。
- [x] 4.3 节点 2 记录按 `proposal.md` 五态表填写。

## 5. 独立评审 r1 返修（lead 裁定 2026-12-12 11:10；评审：`.local/reviews/dogfood-dec11/review-align-3-r1.md`）

- [x] 5.1 P1-2 机器层：登记加 `category`（note / anchor / out / image / path-file / path-dir / excerpt / inert），面加 `surface`（editor / snapshot / harness）；`expectedOutcomes` / `expectedHover` 由 ADR 0010 手势表按「类别 × 面结构」推导每一格；单测 `derivedProblems` 比对登记值与推导值，不同的格子必须在 `DEVIATIONS`（只收等 Alex 裁决的项，带 `pending-for-alex.md` 跟踪指针；回到期望值即僵尸）。目前只有「编辑器图片单击语义」一条。反向输入：违反手势表的登记值、⌘⏎ 与 ⌘-点击不一致、⌃ 仍显示手形、僵尸偏离、缺跟踪指针、去掉偏离后图片单击立刻红。
- [x] 5.2 P1-2 修违规：同一分支上实现 change `fix-activatable-deviations-dec12`（路径链接 / 缩略图 / 摘录卡接入共用判据，⌃ 外观，快照 ⌥⏎，缩略图 ⌘⏎），登记值随之改为合规；两个 change 分开提交、tasks 各自勾。
- [x] 5.3 P1-1：静态扫描**默认全收**——`src/**` 全部 CSS 与全部 TS（含 `src/preview` 之外的主题对象）里的手形规则，要么被登记认领、要么在 `CONTROLS` 写理由（共 81 条控件 + 2 条前缀内控件）；`cursor` 取变量 / 计算键 / 手形写在非选择器键位置记 problem；克隆点（`cloneNode` / `importNode`）登记呈现的面（`CLONE_SITES`）。评审的 11 种造法写成常驻反向用例 M0–M11。
- [x] 5.4 P2-1：普查对每个手形元素点一次后，命中「无手形」登记判红；补按住 ⌃（内容根下 MUST 零手形）、按住 ⌘、指针悬停到每个可见元素（`:hover` 才出现的手形）三种再遍历；常驻反向用例各一（`inert` 链接被样式回归带上手形、`:hover` 幽灵元素）。
- [x] 5.5 P2-2：fixture 补 composer 引用卡（文件摘录卡与消息摘录卡，经草稿恢复）、transcript 用户消息图片缩略图、transcript 消息引用卡；内容根支持选择器列表；composer 引用卡与 transcript 引用卡是同一元素族，登记在「摘录引用卡片」一条下（note 写明两态、composer 无键盘路径），按手势表推导值判。
- [x] 5.6 P3-1：旁路防线补 `cssText` / `Object.assign(el.style, …)` / `setAttribute("style", …)` / `style["cursor"]` / `innerHTML` 内联样式，各一条反向用例。
- [x] 5.7 P3-2：编辑面（caret 模式）的 ⌃-点击在 chromium 只发 `contextmenu`，该格 chromium 不判（场景里写明理由并留 annotation），WebKit 判；其余模式补发带 `ctrlKey` 的合成 `click` 两引擎都判。
- [x] 5.8 P3-3：变异实验脚本 `scripts/visual/mutation-check.sh`——构建失败即中止、打印变异前 / 后 / 恢复后的主包哈希；REVIEW.md「断言等价于子串，没有区分度」条补了这条现场。源码级读数 .local/missions/impl-add-activatable-registry-gate-dec11/fix-mutations.log` / `fix-mutations-2.log`。
- [x] 5.9 delta spec 与 Non-goals 随 P1 改写（扫描口径默认全收、登记值由手势表推导、偏离清单、克隆点；「首跑即绿」改为「前面各环真合规后才归档」）。
- [x] 5.10 重跑 `gate.sh quick` 与整档 `gate.sh visual`（队列），照抄 `GATE RESULT` 行——见节点 2 记录。
  - **完成**：`gate.sh quick` `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0；`gate.sh visual` `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（见节点 2 记录）。
