# Proposal: 可激活元素的声明注册表与普查门禁——让 ADR 0010 由机器强制执行

- Change ID: add-activatable-registry-gate-dec11
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 链位置：有序链第 3 环；前两环 `align-link-activation-dec11`、`align-snapshot-link-activation-dec11`。

> 节点 1：**通过**。Alex 2026-12-11 对三个对齐 change 逐个回「同意。」；对六个补充点：「同意。」并「其余 5 项我没有异议。」补充点取推荐项（门禁放在第 3 环，不设待修豁免名单）。批准范围为本 proposal 的 What Changes 与补充点的推荐项；不再等开工口令。

## Why

- Alex 2026-12-11 对 [ADR 0010](../../../../docs/adr/0010-activatable-elements-principle.md)：「原则要强制执行。」编排方解读：注册表单测双向对账 + 视觉普查场景，都进门禁（ADR 0010 裁决记录）。
- 现状里外观与行为脱节的四处（编辑器外链、vault 外只读文档、两种全屏快照）都是「新面没有声明、或声明只写行为没写外观」的产物。只靠人读规格拦不住下一个新面；表格全屏就是在规格写明「克隆不带监听」之后照样漏掉的。
- 可行性证据：本轮 chromium 探针在两秒内读到了计算 `cursor` 与桩里的打开调用次数（ADR 0010 Context），普查层需要的读数都可得。

## What Changes

1. **`activatable-elements`** ADDED「可激活面的声明注册表与普查门禁」：注册表的字段与受控词表、空声明、两层判据、责任边界。评审 r1 返修后的判据口径：静态层默认全收（全部 CSS / TS）、克隆点登记、登记值由手势表推导期望值、旁路各形态判红；普查层补按住 `⌃` / `⌘` 与 `:hover` 态的遍历、命中无手形登记判红。
2. 新单测 `tests/unit/activatable-registry.test.ts`（进 `scripts/gate.sh quick` 的 `unit-tests` 与 CI 前端单测）。
3. 新视觉场景 `tests/visual/scenes/activatable-census.spec.ts`（结构层，CI `visual.yml` 与本地 `scripts/gate.sh visual` 都跑）。
4. 初始登记覆盖十个面，其中代码块全屏与 frontmatter 属性盒是空声明。

## Non-goals

- 本 change 自身不改产品行为，只加判据；**不设待修豁免名单**（补充点 1）。首跑是否即绿取决于前面各环是否真的合规——独立评审 r1 用手势表推导读数发现还有三处违反（harness 图片缩略图、摘录引用卡片、路径链接）与快照 `⌥⏎`、缩略图 `⌘⏎` 两处缺口，由同一分支上的后续 change `fix-activatable-deviations-dec12` 先修，修好之后本环才归档；判据里的「偏离清单」只收等 Alex 裁决的项（目前只有编辑器图片单击语义一条）。
- 不判 WKWebView 原生光标（chromium 看不到，AX 树没有光标形状）。
- 不把注册表做成运行时分派。

## Impact

- specs：`activatable-elements`。
- code：无产品代码；新增 `tests/unit/activatable-registry.test.ts`、`tests/visual/scenes/activatable-census.spec.ts` 与合成 fixture `tests/visual/fixtures/activatable-census/`。
- 门禁：`scripts/gate.sh` 的 quick 与 visual 档各多一项读数；CI 的 `visual.yml` 多一个结构层场景。
- 视觉基线：普查场景只做计算属性与桩记录断言，不截图，不产生基线。

## 需 Alex 确认的补充点

1. 门禁放在第 3 环（前两环落地后首跑即绿）。备选是先上门禁、用一份待修名单豁免现有四处缺陷；这是一种过渡期，与「变更默认直接切断」不合，不推荐。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `effad8eb`；分支 `impl-add-activatable-registry-gate-dec11`，首版 `86e7cfed`，评审 r1 返修后 tip 50121d90） | 分支 tip |
| released | 否：本批不打包 | 无 |
| machine PASS | 是（r1 返修后，归档前读数，tip 50121d90） | `gate.sh quick`：`GATE RESULT: 15/15 PASS（SKIP 0）`，exit 0；`gate.sh visual`（队列放行后整档）：`GATE RESULT: 17/17 PASS（SKIP 0）`，exit 0，`GATE PASS visual-regression 2667s`，Playwright 2917 passed / 14 skipped，含 `activatable-census` 36 条（两引擎）全 ✓。反向必红：单测 24 条（评审的 11 种造法 M0–M11 + 旁路五形态 + 克隆点 + 手势表推导 + 偏离清单）、场景内 7 条常驻变异用例（含命中无手形登记、`:hover` 幽灵）、源码级变异 `fix-mutations.log` / `fix-mutations-2.log` 与首轮 `mutation-readings.log`（首轮 (a) 的假绿与重做见 `readings.md`）。证据目录 `.local/missions/impl-add-activatable-registry-gate-dec11/`。独立 reviewer 复审与规格对账（archive-check 门禁模式）由编排方在归档前补记。 |
| native PASS | 不适用 | 本环只加机器判据；WKWebView 原生光标不在判定面内，归第 1 环真机探针与 Alex 手感验收；普查的 WebKit 分支是 Playwright webkit（真机同款 UA），不是真机 |
| archived | 是（归档提交 `42b3c014`；`--archived` PASS） | `--archived` PASS（0 条 MODIFIED / 0 丢段，1 条 ADDED 已并入），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11「同意。」「原则要强制执行。」（ADR 0010 链批量裁决，补充点取推荐项），记录于 proposal「节点 1」节。
2. **独立 reviewer**：registry r1 changes-requested（`.local/reviews/dogfood-dec11/review-align-3-r1.md`，绑 `0a16357a`；lead 裁定选 A 先修违规）→ r1-delta clean（`.local/reviews/dogfood-dec11/review-align-3-r1-delta.md`，绑 `f356b00e`，两个 change 都 clean）。
3. **tasks 完成**：tasks.md 全勾（5.1–5.10 r1 返修逐项；4.3 节点 2 记录已填）。
4. **门禁与真机证据**：见上表 machine PASS / native PASS（不适用）两行。基线零变化。
5. **规格对账（归档前读数）**：activatable-elements 1 条 ADDED；`validate --all --strict` PASS；`docs-check.sh` PASS；`openspec-archive-check` 门禁模式 PASS；归档跟踪队列有唯一条目。本 change 是 ADR 0010 链第 3 环，依赖 `fix-activatable-deviations-dec12` 先归档（期望值由修复后行为推导）。

### 送裁告知项（行为裁决未决，不阻塞归档）

DEVIATIONS 里「编辑器图片单击」一条，跟踪 `.local/reviews/dogfood-dec11/pending-for-alex.md`，待 Alex 裁决。

### 归档后 — 2026-12-12：

- 合并提交：`effad8eb`（`git merge --no-ff`，与第 4 环同一次 merge，五要件指针见提交信息）。
- 归档提交：`42b3c014`（父提交 `cf1cc58e`，即第 4 环 fix-activatable-deviations-dec12 归档后记录）；归档目录 `openspec/changes/archive/2026-12-12-add-activatable-registry-gate-dec11/`，并入后的 living spec `openspec/specs/activatable-elements/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs add-activatable-registry-gate-dec11`，exit 0）：`Task status: ✓ Complete`；`activatable-elements: update`（`+ 1 added`）；`Totals: + 1, ~ 0, - 0, → 0`；`Change 'add-activatable-registry-gate-dec11' archived as '2026-12-12-add-activatable-registry-gate-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 3 篇 Markdown / 1 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-add-activatable-registry-gate-dec11：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12；1 条 ADDED 已并入）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 新建 capability Purpose 核对：不适用（只改既有 `activatable-elements`，无新建 living spec）。
- 归档顺序核对：第 4 环 `fix-activatable-deviations-dec12` 已先归档 + `--archived` PASS（提交 `7f4a77e9`），本环期望值由修复后行为推导，据此归档。
