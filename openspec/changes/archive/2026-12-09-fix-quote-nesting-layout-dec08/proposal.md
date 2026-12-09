# Proposal: 容器链逐层平移——嵌套引用每层一条竖线、列表项内的引用随项缩进、容器内 lazy 行落在容器内容左缘

- Change ID: fix-quote-nesting-layout-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

节点 1：Alex 2026-12-08 批准另开 change 修复（原话「好，另开一个 change 来修复。」，编排方转述）。第 2 项（容器内 lazy 行）的归属判断由编排方在 Alex /delegate 授权下裁决「按编辑器自身合同 L1 修」（见 Why 第 2 条）。渲染缺陷按 [rendering-defect-contract-first.md](../../../../docs/process/rendering-defect-contract-first.md) 合同先行：条款写进本 change 的 `editor-live-preview` delta，属性测试先在 master 上判红，再与修复同批。

**有序链**：本 change 与 change `fix-quote-list-indent-dec08`（已合并、未归档）MODIFIED 同一条 requirement「Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）」。本 delta 以**前一环归档后的 living** 为基线：整块复制前一环 delta 的同名 requirement 再改（它新增的「容器平移不变量」段与已知边界段在本 delta 里被改写）。归档 MUST 串行：先归档 `fix-quote-list-indent-dec08` 并取得 `--archived` PASS，再归档本 change；乱序会让前一环用更早的基线整块覆盖本环的增量（`docs/process/openspec-workflow.md`「有序 change 链一次批量裁决」）。

## Why

前一环（`fix-quote-list-indent-dec08`）把「容器内列表 = 顶层列表平移容器内距」写成不变量，但输入面只覆盖从文档第 1 列起头的单层容器，并登记了三处既有缺陷为已知边界（其评审 r1 的实测反例）。本 change 收掉这三处：

1. **列表项内的引用 / callout**（`- outer` 下接 `  > para`、`  > - inner`）：竖线贴在行盒左缘、不随项缩进，`>` 前的两个空格原样可见；引用里的列表被当成外层列表的第 2 层（缩进、glyph 都按第 2 层）。r1 探针读数：内层 marker 相对引用段落首字符偏移 2.36px（前一环修复前）/ 16.36px（修复后），顶层同形是 0。
2. **容器内的 lazy continuation**（`> - item` 下接 `> lazy`）：渲染在列表正文列（r1：414.78），而不是引用段落列（398）。CommonMark 0.31.2 §5.2 的 Laziness 条款与 §5.1 引用的 basic case 合起来看，`> - item\n> lazy` 与顶层 `- item\nlazy` 的归属相同——都是列表项段落的 lazy 续行（[spec.commonmark.org/0.31.2](https://spec.commonmark.org/0.31.2/)）。决定渲染位置的是编辑器自己的合同：`docs/specs/lists.md` 的 L1 已对顶层形态做了知情偏离（按段落渲染在行首，与 Obsidian live preview 一致）。按容器平移不变量，容器内同形行应落在容器内容左缘；现状与 L1 不一致，lists.md 的已知边界「引用块内的 lazy continuation」与 backlog「lazy continuation 引用块 / 1–3 空格两档未覆盖」条都把它记为待修。CommonMark 归属不变，只改渲染。
3. **嵌套引用 `> >`**：每层各推一条同名行 class，CodeMirror 合并成一条竖线、一份内距——两层、三层引用看起来和单层一样；引用内 callout 只剩 callout 的色条，外层引用的竖线消失。HTML 的嵌套 blockquote 与 harness pane 都是每层一条竖线。

修复前属性测试读数（master `e2527d8e` 构建，`.local/reviews/fix-quote-nesting-layout-dec08/property-base-final.log`）：容器链 24 条全部判红（N1 / N2 / N4 与列表项链的 G2 / G3），单层引用 / callout 的 N1 / N2 绿（判据本身有区分度）。

## What Changes

- MODIFIED `editor-live-preview`「Markdown 渲染保真」第 3 项：容器平移不变量从「第 1 列起头的单层容器」推广到**容器链**（引用 / callout / 列表项任意嵌套），逐项判据补 (e) 每层一条竖线、(f) 容器内 lazy 行落在容器内容左缘、(g) 引用是列表嵌套的边界；列表项内容器的 `>` 前缩进在渲染态隐藏；竖线宽 / 内距 / callout 族色单一写值。已知边界改写为新的三条（1–3 空格 lazy、非段落 / 列表块不在判据内、callout 套 callout 的底色不叠合）。新增三条 Scenario。
- 文档：`docs/specs/lists.md` L1 平移进容器、删除已知边界「引用块内的 lazy continuation」（「lazy 行带 1–3 个空格缩进」不动）；`docs/backlog.md` 对应条目只留 1–3 空格一档；`docs/specs/replace-widget-contracts.md` 登记新的隐藏站点 `quote-indent`。
- 实现（`src/preview/**`）：行所在的容器链由新模块 `containers.ts` 单一判定，livePreview（竖线 / 内距 / 外层竖线）与 ListLayout（项正文列像素）读同一份；最内层仍是行盒的 `border-left` + `padding-left`，外层竖线与外层 callout 底色画在行盒 `margin-left` 让出的区域（`::before` 背景层）。lazy 判据改为「容器前缀之后无缩进」。
- 属性测试：`tests/visual/scenes/quote-list-geometry.spec.ts` 加容器链用例（链长 1–3 × Q / C / L，24 条链 × 段落 / lazy / 4 种列表形态，竖线条数与位置用像素采样判），单层容器矩阵加「列表项内的引用 / callout」两种容器；`tests/unit/list-lazy-continuation.test.ts` 加容器内 L1 / L2 归属用例。

### 评审 r1 的返修（同一 change 内）

- P2-1：引用起于列表项首行（`- > 引文` / `1. > 引文` / `- > [!tip]`）时，行盒整体平移把 marker 推进了竖线之后。改为「自层」退到该项所在容器、项内各层的竖线与底色画在行盒里 marker 之后，marker 留在兄弟项的 marker 列（条款 (h)）。
- P3-1：列表项内引用段落的 lazy 续行（`- a` / `  > b` / `  c`）行首缩进可见、比上一行右偏 7.97px。改为隐藏前缀之后的缩进（条款 (i)）。
- P3-2：`>` 后的 tab 按 4 列制表位展开计算缩进（`>\tb` 是真续行），单测改正。
- P3-3：补列表项内引用缩进「驻留显露 / 离开隐藏 / 缩进里键入只插入该字符」的自动化用例，登记表指针指向它。

## Non-goals

- 不改单层顶层引用 / callout 的观感：竖线宽、内距值（`--sp-7` / `--sp-6`）、配色、callout 标题行都逐值不变（既有像素基线在门禁里照绿）。
- 不改 CommonMark 解析归属（只改渲染位置）；不动 lazy 行带 1–3 空格缩进那一档（lists.md 的已知边界「lazy 行带 1–3 个空格缩进」）。
- 不改容器里围栏代码块 / 表格 / 公式 / mermaid 的横向几何（不在判据内，登记为已知边界）。
- 不改 harness pane 的 HTML 引用渲染；不改列表的单位数递推与 marker 外观。

## Impact

- 影响的 specs：`editor-live-preview`
- 影响的代码/系统：`src/preview/containers.ts`（新）、`livePreview.ts`（引用行装饰）、`lists.ts`（容器偏移变量、父列表在引用处截断、lazy 判据）、`theme.ts`（单一写值变量、外层竖线层）；单测两份、视觉场景一份。
- 关联约束：ADR 0003 §3（渲染不改写文档，场景逐字节核对）；视觉基线更新是人肉裁决点（预期变化的基线清单见 design.md 与节点 2 记录）。

## 待裁（Alex）

- **嵌套竖线的观感**（审美，Alex 定）：候选 A（推荐）每层同一条 2px `--border` 竖线，与 HTML 嵌套 blockquote、harness pane 同口径；候选 B 外层竖线减淡为 `--border-soft`、只有最内层是 `--border`。两者几何完全相同，只差 `theme.ts` 里 `--lp-outer-bar-quote` 一个值：普通引用竖线的颜色只在一处按「是否最内层」取值（评审 r2 P3-1 修正后），引用起于列表项首行时同一条竖线也与后续行同色，由属性测试 N7 钉住。当前实现 = A。前后对照：`.local/reviews/fix-quote-nesting-layout-dec08/sbs-looks-light.png` / `sbs-looks-dark.png`（左 修复前 / 中 A / 右 B）。**已裁（2026-12-09）：Alex 看不出 A / B 差异，lead 保留 A，Alex「其他的我没有异议。」**
- **引用内列表的 glyph**（评审 r1 提出、编排方要求一并送裁）：条款 (g) 让引用里的列表从第 1 层起算，嵌在列表项内的引用里的列表因此显示第 1 层的「–」（修复前是第 2 层的「◦」）。另一种做法是缩进照样从引用内容左缘起算、只让 glyph 沿用外层列表的层级（HTML UA 样式表的后代选择器就是这样）。当前实现 = 重置为「–」。对照：`.local/reviews/fix-quote-nesting-layout-dec08/sbs-glyph-in-quote-in-list.png`（上 light / 下 dark，左 当前 / 右 沿用第 2 层 glyph；右侧只换 glyph，marker 字号档仍是第 1 层）。
- **像素基线**：无预期变化。现有整页 / 元素基线里没有嵌套引用、列表项内引用或容器内 lazy 行的输入（全仓 fixture 与场景内联源码检索），单层顶层引用 / callout 的 DOM 与计算样式逐值不变；`scripts/gate.sh visual` 在默认容差下全绿（见节点 2 记录）。不需要 `--update`。若 Alex 选候选 B，同样不影响任何既有基线。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现 `25ab1af7`/`a5234864`/`e9ec9361`/`24857d7c` + 措辞 `a2a9a42e`，合并 `e79d77e7` |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 评审 r3 tip `24857d7c` 上 quick `GATE RESULT: 13/13 PASS（SKIP 0）`、visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`.local/reviews/fix-quote-nesting-layout-dec08/r3/gate-{quick,visual}.out`）；集成 visual 15/15（`.local/missions/batch-dec08/integ2-gate-visual.log`） |
| native PASS | 不适用 | 纯渲染几何，判据在 chromium 属性测试 + 真机同款 UA 的 WebKit 复跑（`r3/tip-qlg-{chromium,webkit}.log`，各 10 passed）；未跑真机 WKWebView 场景 |
| archived | 是 | 归档提交 `3b6bd7ed`；`--archived` PASS（1 条 MODIFIED / 19 段 / 人工恢复 0 / 声明认领 0）；归档后 `validate --all --strict` `Totals: 37 passed, 0 failed (37 items)` |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 归档前（五要件）— 2026-12-09

1. **方案已批准**：节点 1 Alex 2026-12-08「好，另开一个 change 来修复。」（编排方转述）；观感 A / B 已裁——Alex 2026-12-09 看不出 A / B 差异，lead 保留 A（推荐），Alex「其他的我没有异议。」；实现期未扩 scope。
2. **独立 reviewer**：r1 changes-requested（P2-1/P3-1/P3-2/P3-3）→ r2 clean（`ccf69070`）→ r3 clean / merge 绑 tip `24857d7c`（P3-2 同色条款收窄措辞，随 `a2a9a42e` 落地）；合并 `e79d77e7`。`.local/reviews/fix-quote-nesting-layout-dec08/review-r{1,2,3}.md`。
3. **tasks**：全部勾选（6.4 观感裁决、6.5 节点 2 记录本批勾选）。
4. **门禁与真机证据**：machine PASS 见上表；native 不适用（纯渲染几何，WebKit 同 UA 复跑 10 passed）。
5. **规格对账**：editor-live-preview 1 条 MODIFIED；`validate --all --strict` PASS；`openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

**归档顺序**：本 change 是有序链 `fix-quote-list-indent-dec08` → `fix-quote-nesting-layout-dec08` 的第二环；前一环已归档（提交 `8cae8ecd`、`--archived` PASS）。

### 归档后 — 2026-12-09

- 归档提交：`3b6bd7ed`。
- 包装器输出：`node scripts/openspec-archive.mjs fix-quote-nesting-layout-dec08` → `Task status: ✓ Complete`（Proposal 有非阻塞 warning：Why 段超 1000 字符）；`editor-live-preview: update`，`~ 1 modified`（`Totals: + 0, ~ 1, - 0, → 0`）；`Change 'fix-quote-nesting-layout-dec08' archived as '2026-12-09-fix-quote-nesting-layout-dec08'`。
- 修链读数：`归档后修链 1 处（扫过 4 篇 Markdown / 1 条相对链接）`——`proposal.md:7：../../../docs/process/rendering-defect-contract-first.md → ../../../../docs/process/rendering-defect-contract-first.md`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`node scripts/openspec-archive-check.mjs --archived fix-quote-nesting-layout-dec08` → `PASS（1 条 MODIFIED，对比 19 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后 `validate --all --strict` → `Totals: 37 passed, 0 failed (37 items)`。
