# Proposal: composer 行中卡片锚点的原生 caret 归属

- Change ID: `fix-composer-midline-card-caret-dec02`
- 日期: 2026-12-02
- 角色: Alex Lee（评审 / 裁决），AI agent（起草）

> 节点 1（提案评审）：**通过**。Alex 于 2026-12-02 对「卡片后左移：共享导航的视图层模式问题」
> 无异议并要求安排，视为批准本提案；实现范围以本文件 What Changes / Non-goals 为界，不另行扩 scope。

## Why

composer 的卡片是零长度块级 widget：同一文档偏移在视觉上把文字拆成上下两行。已证实（Chromium 与
WebKit 均复现）的缺陷：文档 `AABB`、卡片 anchor 为 2（行中）、caret 在 3 时按 ⌃B（或 ←），模型
`head = 2 / assoc = +1` 正确，但**原生 DOM Selection 落在卡片上方 `AA` 行的行尾**，而不是卡片下方
`BB` 行的行首。用户看到的光标停在卡片上方；紧接着键入的字符却落进卡片下方的模型位置——光标位置与
输入位置分离，违反「插入点始终在卡片下方」的既有合同（`docs/specs/harness-composer.md` HC1 第 2、4 条）。

根因链（已坐实，证据见 `design.md` §1 与 `.local/probes/composer-nav-dec02/`）：

- `@codemirror/view` 的 `updateSelection` 对折叠光标用 `main.assoc || 1` 选 DOM 侧别
  （`node_modules/@codemirror/view/dist/index.js:3095-3098`，view 6.43.15）；`assoc = 0` 与 `+1`
  等价，都会被当成「after 侧」。
- `inlineDOMNearPos`（同文件 `:3265-3297`）在零长度 block widget 的锚点上按 side 在「上方行尾」
  与「下方行首」之间选 tile；实测 side `+1` 选中上方行尾，side `-1` 选中下方行首（两引擎一致）。
- 后移（⌃B / ←）与选区折叠产出的正是 `assoc = +1 / 0`；行首锚点走 `domAtPos` 分支、无卡文本没有
  widget，两者都不复现。`coordsAtPos` 的测量值不是原生 caret 落点的可靠 oracle，不能拿它反推。

## What Changes

1. **合同条款**：在 `docs/specs/harness-composer.md` 新增 HC7「行中卡片锚点的 caret 归属」——
   落在行中卡片锚点的折叠 caret SHALL 归属卡片下方那一行（模型 `assoc = -1`）；行首锚点与无卡文本
   不受该归一约束；`coordsAtPos` 不得作为判据。
2. **规格增量**：`harness` capability 的「CM composer 的 Emacs 文本导航族」按 MODIFIED 整条替换
   （整块复制 living requirement 后追加条款与场景），不新造 capability、不另立重复 requirement。
3. **实现**：只改 `src/harness-composer.ts` 的共享水平移动层（`runComposerCommand` 的
   `editor.cursor-forward` / `editor.cursor-backward` / `editor.extend-char-*` 四个 case 收口到同一个
   包装）。落点仍由 CM 的移动原语（`EditorView.moveByChar`）决定，包装只把**落在行中卡片锚点的
   折叠 caret** 的 `assoc` 归一为 `-1`；head / anchor / goalColumn / bidiLevel 与卡片 anchor /
   `mapPos` 语义不变，每次按键只发一次 selection 事务（不追加文档事务）。不改键位表、不改卡片
   decoration（`block: true, side: -1`）、不写 msgquote 专属分支。
4. **测试（先红后绿）**：单测覆盖 assoc 归一矩阵（前进 / 后退 / 折叠 / 扩选、行首 / 行中锚点、
   多卡同锚、无卡文本）；视觉场景以 `document.getSelection()` 的节点 / offset / rect 为判据，
   断言原生 caret 落在卡片后的目标 `.cm-line`，并在 `chromium` 与 `webkit-realua` 两个 project
   各跑一遍；新断言先构造必红输入并留日志，再恢复判绿。
5. **验收场景评估**：核对 `scripts/acceptance` 的 composer 场景能否观察原生 caret；AX 不暴露
   contenteditable 的光标位（场景 140 的既有判据只用「键入探针字符的落点」），本 change 如实记录
   「桌面原生 caret 由 Playwright WebKit + 原生 DOM Selection 覆盖」的边界，不造假场景。

## Non-goals

- 不改统一键位表（`src/keys.ts`）与命令 id；⌃F/⌃B、←/→、⇧ 扩选仍走同一条命令。
- 不改卡片 anchor 契约、`mapPos(anchor, -1)` 映射、插入落位规则与 `composerBlocks()` 块序。
- 不改卡片 decoration 的 `block` / `side`、不改 widget DOM 结构、不加新 widget。
- 不改竖直移动（⌃N/⌃P）的列位口径，不改词扩选 / 删除命令的落点。
- 不引入基于 `coordsAtPos`、`caretRangeFromPoint` 或 DOM Range 几何的 caret 反推。
- 不新增配置键、不加兼容层或开关；缺陷路径只有一处，直接切断。
- 不跑全量视觉门禁、不更新任何视觉基线、不打包 / 不发布。

## Impact

- 影响的 specs：`harness`（MODIFIED「CM composer 的 Emacs 文本导航族」，见 delta）。
- 影响的代码：`src/harness-composer.ts`（共享水平移动层）；`tests/unit/composer-nav.test.ts`、
  `tests/visual/scenes/composer-midline-caret-dec02.spec.ts`（新增场景）、
  `tests/visual/playwright.config.ts`（`webkit-realua` testMatch 加该场景文件）。
- 影响的文档：`docs/specs/harness-composer.md`（新增 HC7）、本 change 的 proposal / tasks / design。
- 关联约束：`REVIEW.md`『同一语义两处真源』条——移动目标仍由 CM 单一原语给出，包装不复制
  bidi / 簇 / 跨行逻辑；『断言等价于子串』条——新断言以 DOM Selection 节点 / offset 为判据，不查
  `head` 或文本子串。
- 真机面：不新增桌面取证；验收套件只记录「AX 无原生 caret 读数」的边界，桌面取舍由主会话裁决。

## 节点 1：裁决记录

Alex 于 2026-12-02 对「卡片后左移：共享导航的视图层模式问题」**无异议并要求安排**。批准范围：
按本提案修复共享 composer 水平移动层的 caret 归属；不改键位表、卡片 anchor / `mapPos`、msgquote
专属代码；测试与证据按仓库既有先红后绿口径执行。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `f164bc3d5199854c811820f4eb0abf81e31b9c24`（K3 评审绑定 tip `4dd76089799fc2e5ad7d96b8aec02c33bcc8f747`）；实现只动 `src/harness-composer.ts` 的 `moveComposerChar` + `normalizedCardCaret`，键位表 / 卡片 anchor / `mapPos` / decoration 未动 |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 完整视觉档 `GATE RESULT: 15/15 PASS（SKIP 0）`（`.local/missions/composer-caret-dec02/gate-visual.log`）；`pnpm test`：`ℹ tests 2240 / pass 2240 / fail 0`（`.local/probes/composer-caret-dec02/green/unit-all.log`）；根 `tsc --noEmit` exit 0（`green/tsc-root.log`）；`tests/visual` 的 `tsc --noEmit` exit 0（`green/tsc-visual.log`）；目标场景 `chromium` + `webkit-realua` 各 10/10：`20 passed`（`green/visual.log`） |
| native PASS | 不适用（无真机项） | `scripts/acceptance` 的 AX 通道不暴露 contenteditable 光标位（场景 140 头部与 README 同口径）；桌面原生 caret 由 Playwright WebKit + 原生 DOM Selection 覆盖，是否补桌面取证由主会话裁决 |
| archived | 是 | 归档提交 `686dcc49f94db10684cc47b7cf22f2e3b8e843d4`；`--archived` PASS（1 条 MODIFIED / 9 段 / 人工恢复 0 / 声明认领 0） |

**五要件（归档前）**：

1. **方案已批准**：Alex 2026-12-02 对「卡片后左移：共享导航的视图层模式问题」无异议并要求安排（见本文件节点 1）。
2. **独立 reviewer**：K3 verdict **clean / merge**，P1/P2/P3=0，绑定 `4dd76089`（`.local/reviews/composer-caret-dec02/k3-verdict.md`）。
3. **tasks**：20/20 全部勾选；无放弃项。
4. **门禁与真机证据**：machine PASS 见上表（完整视觉档与目标场景双引擎）；native 不适用，原因见上表。证据指针写记录时已 `ls`，均在主仓 `.local/`。
5. **规格对账（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS（扫过 20 份 delta，17 条 MODIFIED，对比 304 段，无静默丢段）；`validate --all --strict` 43 passed / 0 failed；`docs/backlog.md` 归档跟踪队列有且仅有一条本 change 条目（`bash scripts/docs-check.sh` PASS，78/80 行）。

**归档后记录**：

- **归档提交**：`686dcc49f94db10684cc47b7cf22f2e3b8e843d4`。
- **包装器输出**：`Task status: ✓ Complete`；`harness: update`；`~ 1 modified`；`Totals: + 0, ~ 1, - 0, → 0`；归档为 `2026-12-02-fix-composer-midline-card-caret-dec02`。
- **修链**：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 724 条相对链接，全部可达）`。
- **`--archived`**：`PASS（openspec/changes/archive/2026-12-02-fix-composer-midline-card-caret-dec02：1 条 MODIFIED，对比 9 段；人工恢复 0 段，声明认领 0 段）`。
