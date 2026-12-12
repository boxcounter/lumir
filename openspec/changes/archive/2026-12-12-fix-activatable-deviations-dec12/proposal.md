# Proposal: 修复 ADR 0010 对齐后的三处手势违反——harness 图片缩略图、摘录引用卡片、路径链接

- Change ID: fix-activatable-deviations-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 链位置：ADR 0010 对齐有序链第 4 环（前三环 `align-link-activation-dec11`、`align-snapshot-link-activation-dec11` 已归档，`add-activatable-registry-gate-dec11` 已实现待归档）。实现须在第 3 环合并之后开始（要改它的登记表，见 tasks 0.1）；规格 delta 与第 3 环的 ADDED requirement 不同名，归档顺序不受限。

> 节点 1：**通过**。lead 依 Alex 2026-12-11 22:10 授权代批：本提案无新裁决点，严格执行 ADR 0010。批准范围为本 proposal 的 What Changes；「与普查读数的两处差异」一节的两条是起草时对 ADR 手势表的逐条核对结果，随本批准一并过目。

## Why

[ADR 0010](../../../../docs/adr/0010-activatable-elements-principle.md) 第 3 条手势表规定：`⌃`-点击让回系统、MUST NOT 激活；`⇧` / `⌥`-点击与拖拽让回原生选区、MUST NOT 激活；第 1 条规定按住 `⌃` 时 MUST NOT 显示手形。`activatable-elements` 的「主动作与手势表」与「可激活元素的外观如实」已把这些写成规格。

第 3 环（`add-activatable-registry-gate-dec11`）建登记表与普查场景时，逐元素实测了手势，读到三处产品实况与上述条款不符（读数：`.local/missions/impl-add-activatable-registry-gate-dec11/readings.md`「与 ADR 0010 手势表不一致的实况」；该目录在 git 外，随清理轮换）。第 3 环按「不改产品行为」的口径把实况原样登记，所以首跑为绿。三处都是对已批 ADR 的违反，ADR 没有留白：

| 元素 | ADR 要求 | 普查读到的实况 | 代码位置（master） |
|---|---|---|---|
| harness 图片卡缩略图（`.lumir-hp-qc-thumb`） | `⌃`-点击让回系统；按住 `⌃` 去手形；拖拽不激活 | `⌃`-点击打开放大层；按住 `⌃` 仍是 `zoom-in`；起止都在缩略图内的拖拽打开放大层 | `src/harness-panel.ts:5740-5744`（click 监听不看修饰键与位移）、`src/harness-panel.css:2575-2577` |
| 摘录引用卡片（`.lumir-hp-qcard`，含消息摘录卡） | 同上，另 `⌥⏎` 不消费 | `⌃`-点击、卡内拖拽、`⌥⏎` 都跳回；按住 `⌃` 仍是手形 | `src/harness-panel.ts:5880`、`:5887-5893`（click 与 keydown 不看修饰键与位移）、`src/harness-panel.css:2332` |
| harness 路径链接（`.lumir-hp-pathlink`，正文与工具卡片） | 拖拽不激活 | 起止都在元素内的拖拽会打开（外链 `.lumir-hp-link` 与快照遮罩的委托监听有位移判据，路径链接没有） | `src/harness-panel.ts:2273-2278`（只判 `ctrlKey`）对照 `:2342-2351`、`src/table-fullscreen.ts:680` |

三处的共同成因是：每个元素各写各的 click 监听，没有共用判据。外链与快照遮罩各自内联了一份位移判据（`Math.hypot(...) > CLICK_JITTER_PX`），新增的三类元素没有抄。这是 REVIEW.md「同一语义两处真源」条的形态，再各抄一份会得到第三、第四份。

第 3 环自身也留了一个口子：登记表允许把违反手势表的实况声明为「跳回」「查看」，注册表层与普查层都只核对「声明与实况一致」，不核对「声明与手势表一致」。三处违反因此被登记为合规。本 change 把这条核对补进注册表层（What Changes 第 5 条）。

## What Changes

1. **共用判据**：`src/pointer-gesture.ts` 增一个只读面元素用的纯函数，输入按下记录与抬起事件，输出 `plain` / `cmd` / `ignore`；另增一个键盘判据，输入键事件，输出是否激活。外链（`createLinkEl`）与表格全屏遮罩的委托监听改调它，行为不变；路径链接、缩略图、摘录卡片接入它。MUST NOT 在任一元素上再内联位移或修饰键判断。
2. **三处元素合规**：
   - 缩略图：起止都在缩略图内且位移不超过点击抖动、无 `⌃` / `⇧` / `⌥` 才放大；`Enter` 与 `⌘⏎` 放大，`⌥⏎` / `⌃⏎` / `⇧⏎` 不放大；按住 `⌃` 时指针退为 `default`。
   - 摘录引用卡片（composer 内与已发送消息里，文件摘录卡与消息摘录卡同一元素族）：同上判据；已发送卡片的 `Enter` / `Space` / `⌘⏎` 跳回，`⌥⏎` / `⌃⏎` / `⇧⏎` 不跳回；按住 `⌃` 时指针退为 `default`。
   - 路径链接（正文与工具卡片）：补位移判据与 `⇧` / `⌥`-点击让开；键盘口径不变（既有 `Enter` / `⌘⏎` 激活，`⌥⏎` / `⌃⏎` / `⇧⏎` 不激活）。
3. **外观**：`src/harness-panel.css` 里已有的 `:root[data-mod-ctrl] …{ cursor: default }` 规则（外链与路径链接用）加上缩略图与摘录卡片两个选择器。不新增修饰键监听，不新增 token。
4. **规格**：`activatable-elements` MODIFIED 三条（「可激活元素的外观如实」「主动作与手势表」「只读面可激活元素的键盘路径」），把位移、修饰与键盘判据写成适用于每类只读面元素的条款；`harness` MODIFIED 三条（「摘录引用卡片」「输出中的 vault 路径可点击」「harness 图片卡的放大查看」），各加该元素的手势条款与场景。每个 MODIFIED 块整块复制现行正文，只增不删。
5. **登记表与普查收紧**：第 3 环的登记表里这三类元素的声明由「实况」改为合规声明（逐项见 design.md）；注册表单测增加一条手势表一致性核对（任一登记的 `⌃`-点击与拖拽 MUST 为「不激活」，非 `↗︎` 类的 `⌥⏎` MUST 为「不激活」），今后再有「按实况登记违反」会在注册表层判红。普查场景由登记值驱动，改登记后自动按新口径实测，不另改场景的遍历逻辑。
6. **快照里 ↗︎ 类的 `⌥⏎`（lead 追加，同一份手势表）**：表格全屏快照里的外链与 vault 内资产（编辑器快照与 harness 块全屏快照）按 `⌥⏎` 弹出链接菜单（与普通点击同一个菜单，只读面无「编辑链接」项）；快照里的应用内笔记、纯锚点、图片、路径链接按 `⌥⏎` 不消费（遮罩保持原样）。实现是在遮罩根的 keydown 里用共用键盘判据的 `alt` 结果，`SnapshotGesture` 增一个 `"alt"`，两个装配（`src/snapshot-activation.ts` 经 `activateSnapshotLink`、`src/harness-panel.ts` 的 `harnessSnapshotActivation`）各自按类别消费或放过。
7. **图片缩略图的 `⌘⏎` = `⌘`-点击（lead 追加）**：缩略图的 `keydown` 显式接管 `Enter` 变体：无修饰与 `⌘` 放大，`⌥` / `⌃` / `⇧` 不放大。修前读数（旧 src，chromium，见 tasks 1.1）证实这是产品缺口：缩略图 `⌘⏎` 不放大，不是登记漏填。
8. **测试与真机场景**：新视觉场景覆盖三类元素的拖拽、`⌃` / `⇧` / `⌥`-点击、键盘修饰、`⌃` 按住外观，两个引擎都跑（WebKit 必跑）；真机场景 `161g` / `127g` / `121g` 只写不跑。

## 与普查读数的差异（实现期已用读数核实）

起草时按 ADR 手势表逐格核对，与普查报告的口径有两处不同。二者都是对 ADR 的直接读法，不是新裁决。实现期用旧 src（dist `main-DH0rUqHw.js`）上的探针核实，读数见 `.local/missions/impl-add-activatable-registry-gate-dec11/probe-old-src-modifiers.txt`。

1. **摘录卡片的 `⌘⏎` 不属于违反**。ADR 手势表里 `⌘⏎` 等于 `⌘`-点击，`⌘`-点击对「其余」类别同主动作；摘录回指卡片的主动作是跳回，所以 `⌘⏎` 跳回是合规的。`⌥⏎` 只对 `↗︎` 类有定义，其余类别不消费，所以摘录卡的 `⌥⏎` 不应跳回。**缩略图的 `⌘⏎` 则是产品缺口**：起草时按读码推断是「登记漏填」，旧 src 探针读到缩略图 `⌘⏎` 不放大（普查首跑登记的「不激活」是实况），所以本 change 改产品，不只改登记。
2. **`⇧` / `⌥`-点击是读码补充，已被证实**。登记表的七种手势不含 `⇧` / `⌥`-点击，普查没测过。旧 src 探针：路径链接与缩略图的 `⇧`-点击、`⌥`-点击都会激活（新标签 / 放大），与手势表「`⇧` / `⌥`-点击让回原生选区」不符；摘录卡片读码同形（click 监听不看修饰键），由新场景的两引擎断言覆盖。

## Non-goals

- 第 4 处（编辑器正文图片的单击语义：规格写「单击进源码」，实况是 mousedown 被拦、单击既不放光标也不激活）不在本 change，等 Alex 裁决。
- 不改任何元素的主动作与落点（缩略图仍放大、卡片仍跳回、路径链接仍打开或定位），不改外链菜单、不改快照遮罩的激活语义。
- 不新增可见文案，不新增视觉元素，不产生新像素，因此没有视觉基线变化。本 change 不使用文案号（本批剩余的 D1170–D1172 原样留空）。
- 不把 `⇧` / `⌥` 加进登记表的手势词表与 hover 态（词表由第 3 环的 ADDED requirement 定义，本 change 不改它）；`⇧` / `⌥` 按住时的指针外观不在 ADR 第 1 条的点名范围内（只点名 `⌃`），也不改。
- 不改 composer 卡片的 `×` / `@` 控件（控件不在 ADR 0010 范围内，登记表里是控件豁免）。

## Impact

- specs：`activatable-elements`（MODIFIED 3 条）、`harness`（MODIFIED 3 条）。
- code：`src/pointer-gesture.ts`（共用判据）、`src/harness-panel.ts`（`createLinkEl`、`createPathLinkEl`、`createImageCardEl`、`createCardEl` 的监听）、`src/table-fullscreen.ts`（委托监听改调共用判据，行为不变）、`src/harness-panel.css`（`data-mod-ctrl` 规则加两个选择器）。Rust 不动。
- tests：`tests/unit/pointer-gesture.test.ts`（新判据）、`tests/unit/activatable-registry.ts` 与 `.test.ts`（登记改合规 + 手势表一致性核对）、新视觉场景 `tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts`、`tests/visual/playwright.config.ts`（webkit-realua testMatch 加新场景）；既有场景 `harness-image-click-view-keyboard-dec08`、`m440-harness-image-card`、`m423-message-excerpt`、`harness-path-link-keep-position-nov23`、`m632-path-line-range-link`、`m460-harness-transcript-link-and-time`、`m634-harness-block-fullscreen` 回扫。
- 真机验收：新增 `161g-harness-path-link-gestures`、`127g-harness-image-thumb-gestures`、`121g-harness-excerpt-card-gestures`（只写不跑）。
- 关联约束：ADR 0010 第 1、3、4、6 条；REVIEW.md「同一语义两处真源」（共用判据）、「标题栏 preventDefault」（这三类元素现有的元素级 `mousedown` preventDefault 保持元素级，不上移到容器）、「断言等价于子串，没有区分度」（拖拽与修饰点击的断言必须配一次不拖拽的正向点击）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `effad8eb`；分支 `impl-add-activatable-registry-gate-dec11`，与第 3 环同分支分开提交） | 评审 tip 50121d90 |
| released | 否：本批不打包 | 无 |
| machine PASS | 是（归档前读数，tip 50121d90） | `gate.sh quick`：`GATE RESULT: 15/15 PASS（SKIP 0）`，exit 0；`gate.sh visual`（队列放行后整档）：`GATE RESULT: 17/17 PASS（SKIP 0）`，exit 0，`GATE PASS visual-regression 2667s`，Playwright 2917 passed / 14 skipped；本 change 的新场景 54 条（chromium 27 + webkit-realua 27）、普查 36 条全 ✓；无基线变化。红基线（未改 src）42 红 12 绿，普查对旧 src + 新登记 12 红，源码级变异实验见 `fix-mutations.log` / `fix-mutations-2.log`。证据目录 `.local/missions/impl-add-activatable-registry-gate-dec11/`。独立 reviewer 评审与规格对账（archive-check 门禁模式）由编排方在归档前补记。 |
| native PASS | 是：161g / 127g / 121g（新）+ 152 / 152t / 127 / 121 / 12m / 40l 9/9 PASS（`fd2249b4`） | `.local/acceptance/2026-12-12/adr10-fixes/` 9 场景 status.txt = PASS |
| archived | 是（归档提交 `7f4a77e9`；`--archived` PASS） | `--archived` PASS（6 条 MODIFIED / 122 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 由 lead 依 Alex 2026-12-11 22:10 授权代批（无新裁决点，严格执行 ADR 0010；lead 追加两处：快照 ↗︎ 类 `⌥⏎`、缩略图 `⌘⏎`），记录于 decision-log 10:55。
2. **独立 reviewer**：registry r1 changes-requested（`.local/reviews/dogfood-dec11/review-align-3-r1.md`）→ r1-delta clean（`.local/reviews/dogfood-dec11/review-align-3-r1-delta.md`），绑 `f356b00e`（两个 change 都 clean）。
3. **tasks 完成**：tasks.md 全勾（5.1–5.4 真机场景已写并真机 PASS；7.4 节点 2 记录已填）。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线零变化（本 change 无新像素）。
5. **规格对账（归档前读数）**：activatable-elements + harness 各 MODIFIED；`validate --all --strict` PASS；`docs-check.sh` PASS；`openspec-archive-check` 门禁模式 PASS；归档跟踪队列有唯一条目。本 change 是 ADR 0010 链第 4 环，依赖第 3 环 `add-activatable-registry-gate-dec11` 的登记表（同分支，本 change 先归档）。

### 送裁告知项（行为裁决未决，不阻塞归档）

DEVIATIONS 里「编辑器图片单击」一条（图片单击语义偏离 ADR 0010 手势表推导值），跟踪 `.local/reviews/dogfood-dec11/pending-for-alex.md`，待 Alex 裁决。

### 归档后 — 2026-12-12：

- 合并提交：`effad8eb`（`git merge --no-ff`，与第 3 环同一次 merge，五要件指针见提交信息）。
- 归档提交：`7f4a77e9`（父提交 `effad8eb`）；归档目录 `openspec/changes/archive/2026-12-12-fix-activatable-deviations-dec12/`，并入后的 living spec `openspec/specs/{activatable-elements,harness}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-activatable-deviations-dec12`，exit 0）：`Task status: ✓ Complete`；`activatable-elements: update`（`~ 3 modified`）、`harness: update`（`~ 3 modified`）；`Totals: + 0, ~ 6, - 0, → 0`；`Change 'fix-activatable-deviations-dec12' archived as '2026-12-12-fix-activatable-deviations-dec12'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 5 篇 Markdown / 1 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-fix-activatable-deviations-dec12：6 条 MODIFIED，对比 122 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 新建 capability Purpose 核对：不适用（只改既有 `activatable-elements` / `harness`，无新建 living spec）。
