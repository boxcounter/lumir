# Proposal: 引用 / callout 内的列表按顶层列表几何平移容器内距渲染

- Change ID: fix-quote-list-indent-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

节点 1：Alex 2026-12-08 批准修复（编排方转述的派发口径：「Alex approved fixing it on 2026-12-08」）。渲染缺陷按 [rendering-defect-contract-first.md](../../../../docs/process/rendering-defect-contract-first.md) 合同先行：条款写进本 change 的 `editor-live-preview` delta，属性测试与修复同批。

## Why

Alex 2026-12-08 报告（editor live preview，light 主题）：引用块里同时有段落与无序列表时，引用内各行的左缘不对齐，列表 marker `–` 几乎贴着 2px 竖线，看起来像树而不是列表。截图实测：引用内 marker 与顶层 marker 同 x，引用段落正文比竖线右移约一个内距，列表正文却只比竖线右移一个 marker 列。

根因（代码核实）：`src/preview/theme.ts` 的 `.cm-line.cm-lp-list-line` 用 `padding-inline-start: var(--lp-list-body)` 写列表内容列，它与引用行的 `.cm-line.cm-lp-quote-line`（`padding-left: var(--sp-7)`）、callout 行的 `.cm-line.cm-lp-callout-line`（`padding-left: var(--sp-6)`）同特异性、注入在后，于是整条覆盖掉容器内距——容器内的列表行只剩竖线 + 顶层的列表内容列。修复前属性测试的读数：引用 / 嵌套引用内每一项的 `marker − 容器内容左缘` 比顶层少 14px（= `--sp-7`），callout / 引用内 callout 少 12px（= `--sp-6`），44 项 × 2 个字号档全部判红（`.local/reviews/fix-quote-list-indent-dec08/property-test-prefix-red.log`）。

living spec 现有条款（「Markdown 渲染保真」第 3 项）只写了「与正文里的列表走同一套标记装饰与正文对齐」，没有可证伪的几何表述；既有场景 `render-quote-list.spec.ts` 的判据是「引用内正文 x > 顶层正文 x」，2px 竖线就能让它在缺陷形态下照绿（REVIEW.md「断言等价于子串，没有区分度」条的同族形态）。

## What Changes

- MODIFIED `editor-live-preview`「Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）」：第 3 项补**容器平移不变量**——容器（引用 / callout / 嵌套引用 / 引用内 callout）内的列表几何 = 顶层同形列表几何平移容器内容左缘，逐项给出 marker 偏移、悬挂宽度、折行续行、段落内容左缘四条判据；容器内距单一写值；新增一条 Scenario。
- 实现：容器内距改由 CSS 自定义属性 `--lp-quote-inset` 写出（引用 `--sp-7`、callout `--sp-6`，值不变），容器行的 `padding-left` 与列表行的内容列 `calc(var(--lp-quote-inset, 0px) + var(--lp-list-body))` 读同一份值；顶层行没有该属性，几何逐值不变。裸 marker 候选行的前缀列只数引用前缀之后的行首缩进（不再把 `> ` 折成单位数，否则内距重复计入）。
- 属性测试：新增 `tests/visual/scenes/quote-list-geometry.spec.ts`（结构断言，CI 照跑）——生成器扫 容器 5 种 × 列表形态 5 种（含长项折行），另一用例扫 5 种容器的裸 marker 候选行；既有 `render-quote-list.spec.ts` 的弱判据改成同一不变量的单案回归。

## Non-goals

- 不改容器本身的观感：竖线宽度 / 颜色、内距值（`--sp-7` / `--sp-6`）、callout 底色与标题行都不变。
- 不改嵌套引用 `> >` 的现有呈现（当前与单层引用同一条竖线、同一内距；是否逐层缩进是独立的视觉裁决，见下方「待裁」）。
- 不改 harness pane 的 HTML 引用渲染（已探针确认无此缺陷）。
- 不改列表的单位数递推（「嵌套列表悬挂缩进的内容列递推」requirement）与 marker 外观。
- 不修嵌在列表项内的引用 / callout（`- outer` 下接 `  > para` / `  > - inner`）：竖线不随列表项缩进、行首空白可见，是既有缺陷；不变量条款把它登记为已知边界，输入面只覆盖从文档第 1 列起头的容器。评审 r1 探针读数：内层 marker 相对引用段落首字符的偏移修复前 2.36px、修复后 16.36px（顶层同形为 0），修复后偏差变大，由编排方另提 change 给 Alex。
- 不修容器内的 lazy continuation（`> - item` 下接 `> lazy`）：该行按真续行渲染在列表正文列（评审 r1 探针：正文 x 414.78，引用段落 398），顶层同形行按段落渲染；既有缺陷，与 `docs/backlog.md` 的「lazy continuation 引用块 / 1–3 空格两档未覆盖」条、`docs/specs/lists.md` 的已知边界同源，同样登记为已知边界。

## Impact

- 影响的 specs：`editor-live-preview`
- 影响的代码/系统：`src/preview/theme.ts`（引用 / callout / 列表行三条样式）、`src/preview/lists.ts`（裸 marker 行前缀列一行）；视觉场景两份；像素基线中含「引用 / callout 内列表」的整页图会变（清单见节点 2 记录，基线更新等 Alex 过目）。
- 关联约束：ADR 0003 §3（渲染不改写文档，场景逐字节核对）；视觉基线更新是人肉裁决点。

## 待裁（Alex）

- 像素基线（**已裁**：Alex 2026-12-08 原话「更新。」，三张已按下方清单更新，见节点 2 记录）：前后对照在 git 外的本地评审目录 `.local/reviews/fix-quote-list-indent-dec08/`：
  - `render-quote-list.png`（`scenes/render-quote-list.spec.ts`）：默认容差下判红，是唯一被门禁拦下的一张。
  - `callout-rendering.png`、`callout-theme.png`（`scenes/callout.spec.ts`）：callout 内两行列表右移 12px，同机前后两次截图逐像素比对有 1112 个像素不同（bbox 79×35），但落在默认容差（threshold 0.2 + ratio 0.001）内、门禁照绿。不更新的话基线会一直记着修复前的版式，后续漂移从容差里扣。
- 观感：引用内 marker 现在与引用段落首字符左对齐（与顶层列表 marker 和顶层段落的关系一致）。harness pane 的 HTML 引用把 bullet 缩在 ul 内边距里（marker 比段落再右移一档），两处约定不同；本 change 按编辑器顶层约定平移，是否改成 HTML 那种缩进由 Alex 定。
- 嵌套引用 `> >` 现在与单层引用共用一条竖线、同一内距（修复前后都是这样），是否逐层缩进另行裁决。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现 `9ad4cb28` + 基线更新 `144ceeec`，合并 `238cb191` |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 合并后 quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`.local/missions/batch-dec08/gate-quick-after-quote2-merge.log`）；视觉 `render-quote-list.spec.ts` + `callout.spec.ts` 像素模式 11 passed（`.local/reviews/fix-quote-list-indent-dec08/r1-gate/r3-two-specs.log`）；集成视觉 2170 passed / 1 failed（editing-oracle:1099 IME 计时 65ms>60，环境 INVALID，单跑 5×4 全绿） |
| native PASS | 不适用：纯渲染几何，无真机 WKWebView 场景 | 判据在 chromium 属性测试 + 真机同款 UA 的 WebKit 复跑（`quote-list-geometry.spec.ts`） |
| archived | 是 | 归档提交 `8cae8ecd`；`--archived` PASS（1 条 MODIFIED / 15 段 / 人工恢复 0 / 声明认领 0）；归档后 `validate --all --strict` `Totals: 38 passed, 0 failed (38 items)` |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 归档前（五要件）— 2026-12-09

1. **方案已批准**：节点 1 Alex 2026-12-08 批准修复（编排方转述）；实现期未扩 scope。
2. **独立 reviewer**：r1 changes-requested（tip `7267607b`，P2-1/P3-1/P3-2）→ r2 clean（`80249c78`）→ r3 clean / merge 绑 tip `144ceeec`（基线增量：逐像素核对三张基线 = Alex 过目截图）；合并 `238cb191`。`.local/reviews/fix-quote-list-indent-dec08/review-r{1,2,3}.md`。
3. **tasks**：全部勾选（3.5 节点 2 记录本批勾选）。
4. **门禁与真机证据**：machine PASS 见上表；native 不适用（纯渲染几何）。像素基线更新经 Alex 2026-12-08「更新。」（人肉裁决点）——只对 `render-quote-list.spec.ts` / `callout.spec.ts` 跑 chromium `--update-snapshots=all`，`git status` 仅三张 PNG 变化，逐像素等于送审截图（差异 0）。
5. **规格对账**：editor-live-preview 1 条 MODIFIED；`validate --all --strict` PASS；`openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

### 归档后 — 2026-12-09

- 归档提交：`8cae8ecd`。
- 包装器输出：`node scripts/openspec-archive.mjs fix-quote-list-indent-dec08` → `Task status: ✓ Complete`；`editor-live-preview: update`，`~ 1 modified`（`Totals: + 0, ~ 1, - 0, → 0`）；`Change 'fix-quote-list-indent-dec08' archived as '2026-12-09-fix-quote-list-indent-dec08'`。
- 修链读数：`归档后修链 1 处（扫过 3 篇 Markdown / 1 条相对链接）`——`proposal.md:7：../../../docs/process/rendering-defect-contract-first.md → ../../../../docs/process/rendering-defect-contract-first.md`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`node scripts/openspec-archive-check.mjs --archived fix-quote-list-indent-dec08` → `PASS（1 条 MODIFIED，对比 15 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后 `validate --all --strict` → `Totals: 38 passed, 0 failed (38 items)`。
