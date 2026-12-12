# Proposal: 快照遮罩里的链接可激活——表格全屏与 harness 块全屏对齐 ADR 0010

- Change ID: align-snapshot-link-activation-dec11
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 链位置：有序链第 2 环；前一环 `align-link-activation-dec11`（提供链接菜单与手势表）。`editor-live-preview`「表格放大全屏查看」另有基线链：`fix-fullscreen-scroll-origin-dec11` → `propose-table-fullscreen-wrap-dec11` → 本 change。

> 节点 1：**通过**。Alex 2026-12-11 对三个对齐 change 逐个回「同意。」；对六个补充点：「同意。」并「其余 5 项我没有异议。」补充点 1 取推荐项（快照里的图片单击打开放大遮罩）。批准范围为本 proposal 的 What Changes 与补充点的推荐项；不再等开工口令。

## Why

- Alex 2026-12-11 dogfood 发现表格全屏里的链接点击无反应。chromium 探针读数：快照里的链接 `cursor` 为 `pointer`、颜色与编辑器相同，普通点击与 ⌘-点击的 `open_external_url` 都是 0 次（ADR 0010 Context）。成因是快照为深克隆，规格只要求「克隆不带事件监听」（`openspec/specs/editor-live-preview/spec.md:991-994`），链接怎么点没有定义；主题 scope 被镜像进快照（`src/overlay-scope.ts:26-39`），手形规则随之生效。
- harness 块全屏的表格快照同一机制（`openspec/specs/harness/spec.md:2572-2574`），读码推断同样无反应，未探针。
- 修复方向由 [ADR 0010](../../../../docs/adr/0010-activatable-elements-principle.md) 推出（Consequences 第一项）：快照是只读面，所在标签是下方的编辑器标签，链接与编辑器里同义。

## What Changes

1. **`editor-live-preview`** MODIFIED「表格放大全屏查看」：新增「快照里的可激活元素」一段（内部链接先收遮罩再就地跟随、外链 / 资产弹菜单、图片单击放大、判定复用编辑器同一份实现、监听挂遮罩根不进克隆、元素可聚焦）；两处 `Tab` 表述改为「在可激活元素间循环、不出遮罩」；新增四个场景，既有十七个场景逐条保留。基线是折行 change 的 MODIFIED 全文（见起草注记）。
2. **`harness`** MODIFIED「对话里的代码块与表格全屏查看」：表格快照里的外链与路径链接按手势表激活；新增一个场景，既有十个场景逐条保留。基线是 master `45351620` 上折行 change 的该块终稿全文（含面板折行钮的段落与四个场景）。
3. 代码块全屏不改：代码上下文不产链接，它在第 3 环的注册表里登记为「无可激活元素」。

## Non-goals

- 不改快照的克隆方式、自然尺寸、折行、滚动原点与四条关闭路径（前两个在途 change 的内容）。
- 不给代码块全屏加任何可激活元素。
- 不新增文案（菜单词条由第 1 环登记）。

## Impact

- specs：`editor-live-preview`、`harness`。
- code：`src/table-fullscreen.ts`（克隆时写位置属性、遮罩根委托监听、`Tab` 循环）、`src/harness-panel.ts` 的块全屏装配、`src/link-follow.ts`（导出可供遮罩调用的判定 / 跟随入口）、`src/lightbox.ts`（叠在全屏遮罩上的焦点归还）。实现与 `propose-table-fullscreen-wrap-dec11` 的实现动同一个文件，实现顺序排在它之后。
- tests：改写 `tests/visual/scenes/m240-table-fullscreen.spec.ts`（`Tab` 期望、新增链接场景）、`tests/visual/scenes/m634-harness-block-fullscreen.spec.ts`；真机 `scripts/acceptance/scenarios/40-table-fullscreen-view.md`、`223-harness-block-fullscreen.md`、`227-fullscreen-select-esc.md` 回扫。
- 视觉基线：链接可聚焦不改静态像素；若新场景截了菜单叠遮罩的图，是新增基线，送 Alex 过目后再 `--update`。

## 需 Alex 确认的补充点

1. 快照里的图片单击打开放大遮罩（ADR「只读面普通点击执行主动作」的推论，放大层叠在全屏层之上）。备选：快照里的图片不可激活、不显示手形（与现在一样不响应，只是外观如实）。推荐前者。
2. 在快照里点内部链接会先收起全屏再跳转；点外链只弹菜单、遮罩不收。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `35e1c5cd`；分支 `impl-align-snapshot-link-activation-dec11`） | 实现面评审 r1-delta2 clean（代码 / 测试）绑 `dcbd879d` |
| released | 否：本批不打包（dogfood 批次，发布另起） | — |
| machine PASS | 是（整档 visual 17/17） | 整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`.local/missions/impl-align-snapshot-link-activation-dec11/gate-visual-lead.log`，跑在 `dcbd879d`） |
| native PASS | 是：40l（含窗口失活）PASS + 40l/40/223/227/12m PASS | `.local/acceptance/2026-12-12/align-2-r3/40l-snapshot-links-dec11/status.txt` = PASS；`align-2/`、`align-2-r2/`（40l/40/223/227/12m） |
| archived | 是（归档提交 `cd5931fb`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 75 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex「同意。」（ADR 0010 链批量裁决）+ 补充点「快照里图片单击打开大图」同意，记录于 proposal「节点 1」节。实现期 lead 代裁：窗口失活不关遮罩、6.8 测试时序、40l 证据（`.local/reviews/dogfood-dec11/decision-log.md` 05:10 / 07:05 / 08:00）。实现期无静默扩 scope——diff 只含快照可激活元素（`src/snapshot-activation.ts`）、表格 / harness 块全屏的委托监听、`m240-table-fullscreen-links` / `m634` 场景、40l 真机场景，与「What Changes / Non-goals」一致（独立评审 r1→r1-delta2 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix（`.local/reviews/dogfood-dec11/review-align-2-r1.md`）→ r1-delta needs-fix（合并丢 testMatch，`-r1-delta.md`）→ r1-delta2（代码 / 测试 clean，`-r1-delta2.md`）。r1-delta2 唯一 P2（40l 证据）由 `dcbd879d` 补四项判据并真机 PASS，lead 08:00 核对判关闭。
3. **tasks 完成**：tasks.md 全勾（4.2 真机 40l PASS、5.1 基线零变化、6.2 整档 visual 17/17、6.3 归档顺序核对、6.4 节点 2 记录已填）；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线零变化（新增视觉断言全为结构 / 几何 / 计算属性断言，无像素基线）。
5. **规格对账（归档前读数）**：harness 1 条 MODIFIED、editor-live-preview 1 条 MODIFIED（editor-live-preview MODIFIED 以 `fix-fullscreen-scroll-origin-dec11` 与 `propose-table-fullscreen-wrap-dec11` 终稿为底稿）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS（无静默丢段）；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。本 change 是 ADR 0010 对齐链第 2 环：下一环 `add-activatable-registry-gate-dec11` 排在本环之后。

### 归档后 — 2026-12-12：

- 合并提交：`35e1c5cd`（`git merge --no-ff`，五要件指针见提交信息）。
- 归档提交：`cd5931fb`（父提交 `35e1c5cd`）；归档目录 `openspec/changes/archive/2026-12-12-align-snapshot-link-activation-dec11/`，并入后的 living spec `openspec/specs/{editor-live-preview,harness}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs align-snapshot-link-activation-dec11`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`~ 1 modified`）、`harness: update`（`~ 1 modified`）；`Totals: + 0, ~ 2, - 0, → 0`；`Change 'align-snapshot-link-activation-dec11' archived as '2026-12-12-align-snapshot-link-activation-dec11'`；`openspec-links: PASS（校验 761 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 4 篇 Markdown / 1 条相对链接）`——proposal.md:14 的 `../../../docs/adr/...` → `../../../../docs/adr/...`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-align-snapshot-link-activation-dec11：2 条 MODIFIED，对比 75 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 合并 master 的冲突解决：`src/copy-data.ts` / `文案-Copy.md` 的 D 编号（align D1173–D1182 已在 master，本 change 零新增 D 编号，取 master 侧 eink D1183–D1186 / wrap D1195–D1197）；`tests/visual/playwright.config.ts` webkit-realua testMatch 补 `m240-table-fullscreen-links`（本 change 新增，WebKit 独有判据，勿漏）；`tests/visual/scenes/m133-describe-bindings.spec.ts` 注释措辞取 master 侧（计数 40 不变）；`scripts/acceptance/COVERAGE.md` 重生成（363 场景 / 311 item）。单元测试 2675 pass / 0 fail；受影响视觉 spec chromium 69 passed / 1 skipped、webkit-realua m240-table-fullscreen-links 11 passed。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 有序链第 2 环完成：下一环 `add-activatable-registry-gate-dec11`（登记表门禁）可据此归档。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview` / `harness`，无新建 living spec）。
