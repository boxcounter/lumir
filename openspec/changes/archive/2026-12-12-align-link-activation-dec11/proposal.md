# Proposal: 链接激活对齐 ADR 0010——`↗︎` 链接普通点击弹菜单、外观如实、只读面键盘可达

- Change ID: align-link-activation-dec11
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 链位置：有序链 `align-link-activation-dec11` → `align-snapshot-link-activation-dec11` → `add-activatable-registry-gate-dec11` 的第 1 环（顺序理由见「链与顺序」）。

> 节点 1：**通过**。Alex 2026-12-11 对三个对齐 change 逐个回「同意。」；对六个补充点：「同意。」并「其余 5 项我没有异议。」另加一条要求原话：「这个菜单需要支持 CTRL + N/P 和上下箭头选择，并且 enter 表示选中。」——已由 `specs/activatable-elements/spec.md` 第 75 行（「链接菜单」的键盘段：`↑` / `↓` 与 `⌃N` / `⌃P` 移动、`Enter` 执行当前项）覆盖，并补显式场景「菜单项用 ⌃N / ⌃P / ↑ / ↓ 移动、Enter 选中」。批准范围为本 proposal 的 What Changes 与补充点的推荐项；不再等开工口令。

## Why

- [ADR 0010](../../../../docs/adr/0010-activatable-elements-principle.md) 已 accepted。Alex 2026-12-11 原话：「采纳推荐方案（3）。那组细节我接受。原则要强制执行。」本 change 把编辑器正文与 harness 正文对齐到它；快照遮罩与机器门禁分别在第 2、3 环。
- 现状与 ADR 冲突的地方（读码 + chromium 探针，读数见 ADR 0010 Context）：编辑器外链显示手形，普通点击却只放光标、显露源码（`open_external_url` 0 次）；按住 ⌘ 时真机光标变回箭头（Alex 观察，机制未定位）；vault 外只读文档里不可激活的内部链接照样显示手形（`src/link-follow.ts:85`、`:252`、`:267-269`，读码推断）；harness 外链普通点击直接打开，与编辑器不同义；harness 的 `<a>` 是否能 Tab 到取决于 WebKit 设置（未核实）。
- `openspec/specs/keymap-commands/spec.md:473` 的「裸点击 SHALL 不拦截（链接文本可正常落点编辑）」是 12-06 改设定后没清扫的旧句，与同文件 `:716` 相矛盾（REVIEW.md「现状断言只读了一句话」条）。`:716` 与 `multi-tabs` 的「既有安全语义」没有出处：安全措施是 Rust 侧白名单与路径校验，与手势无关（`keymap-commands/spec.md:731-735`）。

## What Changes

1. **新 capability `activatable-elements`**（ADDED 四条）：「可激活元素的外观如实」「主动作与手势表」「链接菜单」「只读面可激活元素的键盘路径」。它们是 ADR 0010 Decision 1–5、7 的规格化；第 3 环再加「声明注册表与普查门禁」。
2. **`keymap-commands`**：MODIFIED「鼠标路径的 ⌘ / ⌃ 拆分」（清掉 `:473` 旧句，改为按类别执行主动作，新增 ⌃-Click 外链场景）；MODIFIED「链接跟随——⌘⏎ 与 ⌘-Click 同一命令」（外链 / 资产普通点击弹菜单、纯锚点普通点击与 ⌘⏎ 同结果、菜单点击恢复按压前选区、菜单本身不落 `link_open`；新增两个场景，既有十个场景逐条保留）；ADDED「链接菜单命令——link.actions」（`⌥⏎`，全局作用域，命中才消费）。
3. **`multi-tabs`**：MODIFIED「打开语义」，只改「文档内链接跟随」一项里关于外链 / 资产 / 锚点的那一句，改为引用 `keymap-commands` 与 ADR 0010；其余正文与场景逐字保留。
4. **`harness`**：MODIFIED「对话面板」，模型输出里的链接改为按手势表激活（普通点击 / `Enter` 弹菜单，`⌘`-点击 / `⌘⏎` 直达，`⌃`-点击让开，锚显式可聚焦）；「裸 URL 上屏为链接」场景的 THEN 随之改写，其余场景逐字保留。附带一处形式改动：该块里指向 `docs/specs/table-reading.md` 的相对链接改为行内代码路径（同文件 `:6322` 已是这种写法）。原因是 delta 比 living 深一层，原样照抄的相对链接在 delta 里不可达、改深一层又会在归档后让 living 不可达，现有修链包装器只修归档目录、不修 living。
5. **文案**（`文案-Copy.md` 登记，编号实现时取下一个空闲号；当前各分支最大号为 D1168，在 `impl-table-selection-shape-dec10` 上）：菜单读屏名「链接操作 / Link actions」、「在浏览器打开 / Open in browser」、「用邮件应用打开 / Open in Mail」、「用默认应用打开 / Open with default app」、「复制链接 / Copy link」、「编辑链接 / Edit link」、复制成功提示「已复制链接 / Copied link」、`link.actions` 的命令名与键位面板来由各一条。

## Non-goals

- 不改内部链接（wikilink、相对路径 md）的普通点击跟随与落点（12-06 裁决）；内部链接不进菜单。
- 不改打开许可：scheme 白名单与 vault 路径校验仍只在 Rust 侧，菜单的打开项走同一条命令。
- 不做锚点跳转本身（纯锚点的跟随结果仍是现有提示）。
- 不改表格全屏与 harness 块全屏里的链接（第 2 环）；不加注册表与普查门禁（第 3 环）。
- 不改图片 / 附件的手势（编辑面单击进源码、双击查看，既有裁决）。
- 不做菜单的子菜单、不做「在文件树中定位」等额外项。

## 链与顺序

- 第 1 环（本 change）不依赖表格全屏的两个在途 change，可先行实现与归档。
- 第 2 环 `align-snapshot-link-activation-dec11` MODIFIED「表格放大全屏查看」，其基线是 `fix-fullscreen-scroll-origin-dec11` → `propose-table-fullscreen-wrap-dec11` 叠加后的全文；它还要用本环的链接菜单。
- 第 3 环 `add-activatable-registry-gate-dec11` 的普查场景要求所有登记面已合规，放最后才能一上线就是绿的，不需要豁免名单（AGENTS.md「变更默认直接切断」：不留过渡期）。代价：第 1、2 环落地期间原则还没有机器判据。

## Impact

- specs：`activatable-elements`（新）、`keymap-commands`、`multi-tabs`、`harness`。
- code：`src/link-follow.ts`（普通点击按类别分派、按压前选区恢复）、新模块 `src/link-menu.ts`（菜单 DOM、键盘、Escape 层、焦点归还、放置钳制）、`src/harness-panel.ts`（`createLinkEl` 的手势与 `tabIndex`）、`src/preview/theme.ts` 与 `src/style.css`（手形规则与修饰键状态、菜单样式）、`src/keys.ts` / `src/command-meta.ts` / `src/main.ts`（`link.actions`）、`src/copy-data.ts` / `文案-Copy.md`。Rust 不动。
- tests：见 tasks（新视觉场景、改写 `render-link` / `m460` / 键位计数、真机 12 / 152 改写与新场景）。
- 视觉基线：新场景的菜单截图是**新增基线**；键位面板若有整页基线会因多一行而变。两类都先截图送 Alex 过目，不执行 `--update`（tasks 第 6 节）。
- 关联约束：ADR 0010（本 change 的依据）、ADR 0003 §3（不改写文档）、ADR 0006（Emacs keybinding：`⌥` 为 Meta，`⌥⏎` 未占用）、REVIEW.md「标题栏 preventDefault」条（菜单与链接监听挂在元素上，不挂容器级 mousedown preventDefault）。

## 需 Alex 确认的补充点（ADR 未写到，起草时按推荐写进了规格）

1. `mailto:` 链接的打开项写作「用邮件应用打开」（ADR 只写了浏览器与默认应用两种）。
2. 菜单一打开就持有焦点，包括鼠标打开：菜单开着时打字不会进文档，要先 `Esc` 或点别处。理由是 `Esc` 与 `↑` / `↓` 必须立刻可用。
3. 「复制链接」成功后弹一条成功提示「已复制链接」，与行号复制、块复制的既有反馈同族。
4. 按住 `⌃` 时去掉手形（ADR 第 1 条的直接推论），需要一个全局的修饰键状态；若觉得没必要可删掉这一款。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `22374310`；分支 `impl-align-link-activation-dec11`） | 实现面评审 r2-delta clean 绑 `8eb33f18` |
| released | 否：本批不打包（dogfood 批次，发布另起） | — |
| machine PASS | 是（整档 visual 17/17） | 整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`.local/missions/impl-align-link-activation-dec11/gate-visual-lead-r2.log`，跑在 `8eb33f18`） |
| native PASS | 是：12 / 12m / 152 / 152t PASS + 12v 四条关闭路径 PASS + 反向必红 FAIL | `.local/acceptance/2026-12-12/align-1/`、`align-1-r2/`（12/12m/152/152t）；`align-1-r3/`（12v PASS、12v-red55f1fd35 反向必红 FAIL） |
| archived | 是（归档提交 `e243180b`；`--archived` PASS） | `--archived` PASS（4 条 MODIFIED / 83 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-12「同意。」×3 + 补充点同意 + 菜单键位要求（`↑``↓``⌃N``⌃P``Enter`），记录于 proposal「节点 1」节。实现期无静默扩 scope——diff 只含链接菜单模块、普通点击分派、`link.actions` 命令、harness 手势、inert 外观与修饰键镜像，与「What Changes / Non-goals」一致（独立评审 r1→r2-delta 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix（`.local/reviews/dogfood-dec11/review-align-1-r1.md`）→ r1-delta clean（`-r1-delta.md`）→ r2 clean（`-r2.md`，视口跳段修复）→ r2-delta clean（`-r2-delta.md`），绑定 tip `8eb33f18`。
3. **tasks 完成**：tasks.md 全勾（0.1/1.4 按 Alex 05:50「按住 ⌘ 光标为手形、原『变箭头』未复现」不再改 ⌘ 光标；0.2 附 Alex 06:00「没有闪一下」「能接受」（双击）；5.2 附 Alex 06:00「没有显示手形」（vault 外只读）；7.3 节点 2 记录已填）。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。5 张链接菜单新基线经 lead 按 Alex 22:10 授权代为过目准许（decision-log 01:05）。
5. **规格对账（归档前读数）**：multi-tabs 1 条 MODIFIED、harness 1 条 MODIFIED、keymap-commands 1 条 MODIFIED + 1 条 ADDED、activatable-elements 1 条 ADDED；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。本 change 是 ADR 0010 对齐有序链第 1 环：align-snapshot-link-activation-dec11 → add-activatable-registry-gate-dec11 排在本环之后。

### 归档后 — 2026-12-12：

- 合并提交：`22374310`（`git merge --no-ff`，五要件指针见提交信息）。
- 归档提交：`e243180b`（父提交 `22374310`）；归档目录 `openspec/changes/archive/2026-12-12-align-link-activation-dec11/`，并入后的 living spec `openspec/specs/{activatable-elements,harness,keymap-commands,multi-tabs}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs align-link-activation-dec11`，exit 0）：`Task status: ✓ Complete`；`activatable-elements: create`（`+ 4 added`）、`harness: update`（`~ 1 modified`）、`keymap-commands: update`（`+ 1 added`、`~ 2 modified`）、`multi-tabs: update`（`~ 1 modified`）；`Totals: + 5, ~ 4, - 0, → 0`；`Change 'align-link-activation-dec11' archived as '2026-12-12-align-link-activation-dec11'`；`openspec-links: PASS（校验 761 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 7 篇 Markdown / 1 条相对链接）`——proposal.md:12 的 `../../../docs/adr/...` → `../../../../docs/adr/...`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-align-link-activation-dec11：4 条 MODIFIED，对比 83 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12；activatable-elements 为新建 capability，无基线可对账，INFO 跳过）。
- 新建 capability Purpose 核对：`activatable-elements` 为新建 living spec，占位 Purpose 已手写替换（「定义内容里可激活元素的交互原则，对齐 ADR 0010：外观如实 / 手势同义 / 每个面显式声明」），`validate --all --strict` 复跑 `Totals: 36 passed, 0 failed`。
- 合并 master 的冲突解决：`src/copy-data.ts` / `文案-Copy.md` 的 D 编号（align D1173–D1182 与 eink D1183–D1186、wrap D1195–D1197 无碰撞，合并为 D1173→D1197 顺序）；`tests/visual/playwright.config.ts` webkit-realua testMatch 补 `link-menu-viewport-dec11`（align 新增，勿漏）；`tests/visual/scenes/m133-describe-bindings.spec.ts` 命令计数 39→40（link.actions + table.toggle-fullscreen-wrap 都进 NON_TAB_GLOBAL）；`scripts/acceptance/COVERAGE.md` 重生成（362 场景 / 311 item）。单元测试 2675 pass / 0 fail；受影响视觉 spec chromium 67 passed、webkit-realua（link-menu-viewport）6 passed。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 有序链第 1 环完成：下一环 `align-snapshot-link-activation-dec11`（以本 change 终稿为底稿）可据此归档。
