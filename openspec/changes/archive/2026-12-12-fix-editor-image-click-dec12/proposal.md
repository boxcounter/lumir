# Proposal: 编辑器里单击图片打开大图，进源码改用方向键或双击

- Change ID: fix-editor-image-click-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 链位置：ADR 0010 对齐有序链第 5 环（前四环 `align-link-activation-dec11`、`align-snapshot-link-activation-dec11`、`add-activatable-registry-gate-dec11`、`fix-activatable-deviations-dec12` 均已归档）。本 change 是第 4 环 Non-goals 点名的「第 4 处」：编辑器正文图片的单击语义。

> 节点 1：**通过**。Alex 2026-12-12「采纳 B。」（对编排方提出的三选一：A 改实现让单击进源码 / B 单击打开大图、进源码改用方向键或双击 / C 改 ADR 承认现状）。批准范围为本 proposal 的 What Changes；实现期细节（双击怎样与单击共存、进入点取哪里、⌘⏎ 缺口）是起草时的设计取舍，写在 [design.md](design.md)，随本批准一并过目。

## Why

[ADR 0010](../../../../docs/adr/0010-activatable-elements-principle.md) 手势表写「图片：单击进源码、双击放大」（Alex 既有裁决 M111 / M112）。第 3 环建登记表与普查场景时读到的实况与它不符：终态 `<img>` 的 `mousedown` 被 `preventDefault`（`src/preview/attachments.ts`，为的是不让原生 caret 滞留进被替换的 widget DOM），单击既不放光标也不激活；只有双击能放大。登记表把它记成一条偏离（`DEVIATIONS`「编辑器图片单击」），等 Alex 在 A / B / C 里裁决。

Alex 裁决 B：**单击打开大图**。理由与现状一致——harness 图片卡、表格全屏快照里的图片都是单击放大（`harness/spec.md` 图片卡、`editor-live-preview` 快照条款），编辑器里单击无反应是唯一的例外；ADR 第 2 条也把图片与附件引用的主动作定为「查看」。进源码改用方向键（既有）或双击（新增）。

## What Changes

1. **单击 / ⌘-点击放大**：编辑器正文里终态 `<img>` 的普通点击与 `⌘`-点击打开放大遮罩（复用 `src/lightbox.ts`，放大图取内联 `<img>` 的同一图像源）。判据复用 `src/pointer-gesture.ts` 的 `elementClickOutcome`：仅主键、位移不超过点击抖动、`⌃` / `⇧` / `⌥` 任一在场不放大、双击的第二下不放大；`elementClickOutcome` 因此增一条 `detail ≥ 2 → ignore`（对 harness 缩略图 / 路径链接等既有调用方同样适用：第二下本就不是新的点击）。IME 组合期不放大。单击不改选区、不改文档、不显露源码。
2. **双击进入源码**：单击已经打开了遮罩，双击的第二击因此落在遮罩上。新增「双击升级」：遮罩由这张图的单击打开后，位置相近的无修饰主键第二击（`detail` 2）收起遮罩，并把光标放进该引用的源码区间（进入点取按下位置所在的一侧：左半起点后一格、右半终点前一格，与方向键从该侧进入的第一步同一位置）。图片自己的 `dblclick` 监听兜底「第一击没有放大」的形态。图片行的显露口径不变（图片恒渲染）。方向键进入不变。
3. **外观**：已接线的终态 `<img>` 悬停 `zoom-in`，按住 `⌘` 保持，按住 `⌃` 退为显式 `default`（沿用 `data-mod-ctrl` 镜像，不新增修饰键监听）。
4. **焦点与阅读位置**：遮罩关闭后交还焦点走 `focusPreservingReadingPosition`（既有，`src/main.ts` 装配）；双击升级路径同样。WebKit 下光标在视口外一屏以上时，各条打开 / 关闭 / 进入路径前后 `scrollTop` 不变。
5. **规格**：`attachment-display` 的「图片双击放大查看（lightbox）」改写为「图片单击放大查看（lightbox）」（要改的是 requirement 名：仓内对账门禁 `openspec-archive-check` 按名字配对 MODIFIED，不认 RENAMED + 新名 MODIFIED，所以用同批 REMOVED + ADDED；门禁不对 REMOVED 做逐段对账，旧段落由人工逐条核对，在新块里各有原文或改写）；兄弟 requirement「放大查看的字节来源与性能边界」与 `harness` 的「harness 图片卡的放大查看」各一条 MODIFIED，只改「打开路径只有双击」「双击在编辑器图片上是既有放大手势」这类旧表述（评审 r1 P2-1）；`activatable-elements` MODIFIED 三条（外观如实补编辑器图片；主动作与手势表改写面差异第 1 点——普通点击在各面一律执行主动作，「编辑优先」类别退役，并补图片手势场景；注册表条补「替代手势」字段与偏离清单可为空）。每个 MODIFIED 块整块复制现行正文，只增改。
6. **ADR 0010**：手势表「编辑器正文 · 图片」一格改为单击放大并注明 Alex 2026-12-12 裁决；第 3 条面差异第 1 点同步改写；裁决记录补这一条。
7. **登记表与普查收紧**：`tests/unit/activatable-registry.ts` 的编辑器图片登记改为合规值（单击 / ⌘-点击「查看」，hover `zoom-in` / `zoom-in` / 非手形，替代手势 `dblClick` 「进入编辑」，给手形的规则 `.cm-lp-image-zoom`）；`DEVIATIONS` 那一条删除，清单变空；`ElementEntry.editFirst` 字段退役（零消费者，REVIEW.md「值或开关声明了却没有消费者」条）；`expectedOutcomes` 里图片按面区分的分支删去（各面一致），仅留一处带理由的容差（见 Non-goals 的 ⌘⏎ 缺口）。注册表单测增合成偏离的反向输入，证明清单为空时僵尸 / 缺跟踪指针 / 未登记的违反三条判据仍有效。普查场景由登记值驱动，不改遍历逻辑，仅去掉 `editFirst` 的点击偏移。
8. **测试与真机场景**：新视觉场景 `tests/visual/scenes/editor-image-click-dec12.spec.ts`（chromium + webkit-realua 各 16 条，含图片自身 `dblclick` 兜底分支）；既有 `markdown-combo.spec.ts` 的 M184 组把「双击打开」改为「单击打开」，负对照改为「图内拖拽不开、单击才开」；真机场景 `222g-editor-image-click-lightbox-dec12`（既有编号 222 + 字母后缀）只写不跑；双击步骤用 editorWitness 读主选区（head 42 = 引用起点后一格），双击什么都没做时判红。

## Non-goals

- **不改图片行的显露口径**：图片恒渲染、不随选区显露（`docs/backlog.md`「图片行显露口径」Alex 裁 A = 维持现状）。因此**双击进入源码后光标在被替换区间内不可见**，方向键进入同样如此；这是既有口径的后果，本 change 不为双击新增显露。是否让图片行随选区显露是另立的待办。
- **不做 `⌘⏎` 键盘放大**：ADR 第 4 条要求「每个可激活元素有键盘路径」，编辑面靠 `⌘⏎`；图片在编辑面没有这条路径（规格原就写「未定义」）。放大图 MUST 取内联 `<img>` 的同一图像源，不得为键盘路径新增第二条字节读取路径；光标在图片源码区间里时内联 `<img>` 仍在 DOM 中，可行，但取源与光标 / 图片的对应规则要另行设计与评审。已知缺口，见 design.md 第 7 节；登记表对这一格保留带理由的容差（接受「不激活」），不进 `DEVIATIONS`（它不是等 Alex 裁决的项，是待排期的缺口）。
- 不改放大遮罩本身（形态、缩放、模态、三条关闭路径、焦点兜底），不改独立图片查看面（`image-viewer`，双击放大那条是另一个 requirement）。
- 不改 harness 图片卡与表格快照里图片的单击放大（本就单击）；唯一波及它们的是 `elementClickOutcome` 的 `detail ≥ 2` 判据。
- 不新增可见文案，不新增视觉元素，不产生新像素，无视觉基线变化。本 change 不使用文案号（本批剩余的 D1170–D1172 原样留空）。

## Impact

- specs：`attachment-display`（REMOVED 1 + ADDED 1：单击放大查看；MODIFIED 1：字节来源与性能边界）、`activatable-elements`（MODIFIED 3 条）、`harness`（MODIFIED 1 条：图片卡的放大查看，只改一句理由）。
- code：`src/pointer-gesture.ts`、`src/preview/image-activation.ts`（新）、`src/preview/attachments.ts`、`src/preview/livePreview.ts`、`src/preview/theme.ts`。Rust 不动。
- docs：`docs/adr/0010-activatable-elements-principle.md`、`docs/specs/replace-widget-contracts.md`（两行措辞）。
- tests：`tests/unit/pointer-gesture.test.ts`、`tests/unit/activatable-registry.ts` 与 `.test.ts`、`tests/unit/replace-widget-registry.test.ts`（锚点与备注）、新视觉场景、`tests/visual/scenes/markdown-combo.spec.ts`、`tests/visual/scenes/activatable-census.spec.ts`、`tests/visual/playwright.config.ts`（webkit-realua testMatch）。
- 真机验收：`222g-editor-image-click-lightbox-dec12`（只写不跑）。
- 关联约束：ADR 0010 第 1、3、4、6 条；REVIEW.md「同一语义两处真源」（点击判据只一份）、「浮层 / 菜单关闭后交还焦点」（WebKit 必测）、「断言等价于子串，没有区分度」（每条负向断言配正向对照）、「值或开关声明了却没有消费者」（editFirst 退役）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `13b049e5`；分支 `fix-editor-image-click-dec12`） | 红测试 `8128053c`、实现 `3e833cfa`、文档与回扫 `6ebace1a` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是（实现 tip `6ebace1a`；其后只改 tasks / proposal / backlog 文档） | quick：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`.local/missions/fix-editor-image-click-dec12/10-gate-quick.log`）；visual：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`11-gate-visual.log`，`GATE PASS visual-regression 2882s`，Playwright 2949 passed / 14 skipped） |
| native PASS | 是：222g（新，含 editorWitness）+ 222 / 127 / 135 / 148 5/5 PASS（`0f50cf0e`） | `.local/acceptance/2026-12-12/image-click/` 5 场景 status.txt = PASS |
| archived | 是（归档提交 `52d17531`；`--archived` PASS） | `--archived` PASS（5 条 MODIFIED / 79 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-12「采纳 B。」；实现期没有静默扩 scope（⌘⏎ 键盘放大按 Non-goals 不做，作为已知缺口记入 design 第 7 节）。
2. **独立 reviewer**：r1 changes-requested（`.local/reviews/dogfood-dec11/review-image-click-r1.md`，对 `f5a310ce`，代码面无 P1 / P2；P2-1 兄弟 requirement 旧表述 + 6 条 P3），返修见 tasks 第 8 节；r1-delta clean（`.local/reviews/dogfood-dec11/review-image-click-r1-delta.md`，绑 `0f50cf0e`；`660ead6e` 只是按 nit 改 Migration 一句）。
3. **tasks**：除 7.x 外全勾；7.x 见 tasks.md 逐条读数。
4. **门禁与真机证据**：machine 见上表；native 未跑（上表）。动过视觉相关代码（`src/preview/theme.ts`）已跑本地像素层 `gate.sh visual` 全绿，基线零变化。
5. **规格对账（归档前读数）**：`scripts/openspec-archive-check.mjs` 门禁模式 PASS（扫过 3 份 delta，5 条 MODIFIED，无静默丢段）；`validate --all --strict` 34 项全过；归档跟踪队列有且仅有一条条目。

### 节点 2 告知项（不阻塞）

双击首击大图闪现、快速重按被识别成双击两条边界，已在 `.local/reviews/dogfood-dec11/pending-for-alex.md`，待 Alex 手感裁决。delta 用 REMOVED + ADDED（attachment-display），REMOVED 不做逐段对账，评审已人工逐条核对旧 5 个 scenario。

### r1 返修后的读数（tip 见最终回复）

- quick：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`.local/missions/fix-editor-image-click-dec12/12-gate-quick-r1.log`，返修提交 `89334de8`，已 merge master）。
- 相关单 spec 两引擎：editor-image-click-dec12 + markdown-combo + activatable-census 相关用例 `58 passed`（`13-r1-specs.log`）；整档 `gate.sh visual` 未复跑（返修只动测试与文档，新增 1 条场景已在上面单跑；src 与 r1 评审时的 `f5a310ce` 逐字相同）。

### 红绿读数与反向必红（证据目录 `.local/missions/fix-editor-image-click-dec12/`）

- 红（未改 `src/`）：`01-red-new-spec.log` 新场景两引擎 28 红 2 绿；`02-red-census-editor-body.log` 普查 editor-body 两引擎红；单测 3 红。
- 绿：`03-green-new-spec.log` 新场景两引擎 30/30。
- 变异实验（`scripts/visual/mutation-check.sh`，主包哈希变异前 / 后 / 恢复后见各日志）：`04-mutation-m1…m7`，逐条判红；m5（交还焦点改裸 `view.focus()`）只有 webkit-realua 红；同一变异在 chromium 上补跑（`04-mutation-m5b-bare-focus-chromium.log`）4 条全绿，证实 chromium 对这一缺陷没有区分度；m8（去掉图片自身 `dblclick` 兜底）两引擎红（`04-mutation-m8-*`）。
- 既有场景回扫：`05-markdown-combo.log`（chromium 18 绿，M184 组改单击）、`06-related.log` + `07-census-rerun.log`、`08-census-reverse-old-click.log`。

### 给编排方的三条提示（行为 / 排期，非阻塞）

1. **双击进入源码后光标不可见**：图片行恒渲染、不随选区显露（既有口径，backlog「图片行显露口径」Alex 裁 A），方向键进入同样不可见。本 change 不改它；B 的「进源码」因此只能从选区位置 / 后续键入体现。是否让图片行随选区显露，建议单独立项。
2. **双击时遮罩会闪现约一个双击间隔再收起**：单击立即放大与双击进源码共存的固有代价（design 第 2 节，延迟打开方案被否）。手感归 Alex，真机场景 222g 留截图。
3. **编辑面图片没有 ⌘⏎ 键盘放大路径**（ADR 第 4 条缺口）：design 第 7 节给出可行性读数，建议另立 change；登记表对该格有一处带理由的容差。

分支 tip：见最终回复（本表写入后再有一次提交，hash 以 `git log` 为准）。

### 归档后 — 2026-12-12：

- 合并提交：`13b049e5`（`git merge --no-ff`，五要件指针见提交信息；分支基于 master `96038dff`，无冲突）。
- 归档提交：`52d17531`（父提交 `3e1d183e`）；归档目录 `openspec/changes/archive/2026-12-12-fix-editor-image-click-dec12/`，并入后的 living spec `openspec/specs/{activatable-elements,attachment-display,harness}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-editor-image-click-dec12`，exit 0）：`Task status: ✓ Complete`；`activatable-elements: update`（`~ 3 modified`）、`attachment-display: update`（`+ 1 added`、`~ 1 modified`、`- 1 removed`）、`harness: update`（`~ 1 modified`）；`Totals: + 1, ~ 5, - 1, → 0`；`Change 'fix-editor-image-click-dec12' archived as '2026-12-12-fix-editor-image-click-dec12'`；`openspec-links: PASS（校验 767 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 6 篇 Markdown / 5 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-fix-editor-image-click-dec12：5 条 MODIFIED，对比 79 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12；attachment-display 的 REMOVED 1 条不做逐段对账，评审已人工逐条核对旧 5 个 scenario）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 新建 capability Purpose 核对：不适用（只改既有 `activatable-elements` / `attachment-display` / `harness`，无新建 living spec）。
