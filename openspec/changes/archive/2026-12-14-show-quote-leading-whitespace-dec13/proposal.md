# Proposal: 引用与 callout 里的行首空白始终可见，按列带几何显示

- Change ID: `show-quote-leading-whitespace-dec13`
- 日期: 2026-12-13
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 一句话先看懂

12-12 修掉了顶层列表续行藏空白的问题。同样的藏法在引用（`>`）、callout 和多层引用里还剩三处：引用里列表项的续行（`> - a` 下面写 `>    b`，不管缩进几格，`b` 都落在 `a` 的正文列）；列表项里的引用行（`- a` 下面写 `  > q`，竖线左边那两格只在光标进入时才出现，文字随之跳动约 21px）；以及省掉 `>` 的 lazy 续行里的空白。改后这些空白一律画出来，每层 `>` 和紧跟它的那一个空格仍被竖线替换。

Alex 会看到的不同：标准写法完全不变，包括编辑器按 Enter 自己写出的缩进。手写的非标准缩进按源码列如实显示。引用里列表续行的规则与 12-12 顶层列表续行相同，只是起点从正文左缘移到引用内容左缘。竖线、callout 色条与内距的位置都不动。光标会一格一格走过这些空白，删一个空白，文字就挪一格。普通引用段落里 `>` 后多打的空格今天已经可见，不受影响。

## Why

- **原则一**（2026-12-12，change `show-list-leading-whitespace-dec12`，已归档）：编辑层里的语法字符可以被渲染替换（光标触及时显露），非语法字符始终可见；对齐只能改可见字符的显示宽度。该 change 的 Non-goal (a) 把引用 / callout 留给本 change：「`>` 后一个分隔空格属标记、其余为非语法字符，同一原则适用」。
- **原则二**（ADR 0012「编辑层只显露、不预演」，accepted）：显示结构 = 解析树，按键与显示共用解析树判定。
- **现状盘点**（真 lezer + 本分支生产构建，chromium，design §1）：被藏的非语法空白集中在三条路径。`src/preview/lists.ts` `listLineRender` 的引用内续行分支整段隐藏 `[行首, 正文)`，而且不看光标，形态 7 的 c = 1 / 2 / 3 / tab 一律落在 32.78px。`src/preview/livePreview.ts` 的 `hideQuoteIndent` 隐藏列表项里引用行 `>` 前的缩进与 lazy 行的空白，只在光标严格进入该行时显露（形态 9、10）。同一个 `hideQuoteIndent` 的 lazy 分支藏掉普通引用 lazy 行的空白（形态 5、6）。普通引用 / callout 段落行 `>` 后多出的空白今天已是可见文本（形态 1–4），原则已满足。
- **CommonMark 0.31.2 §5.1**：block quote marker 是「`>` + 其后一个空格」（或单独一个 `>`），「optionally preceded by up to three spaces of indentation」。`>` 后紧跟 tab 时 tab 按三列展开，其中一列属于定界符。所以语法字符只有每层的 `>` 与那一列分隔符（design §2.1）。
- 按渲染缺陷合同先行规则（`docs/process/rendering-defect-contract-first.md`），本 change 先写不变量，再配输入分布级的属性测试。

## What Changes

1. **新增不变量「引用与 callout 容器链里的行首空白可见与列带几何」**（`editor-live-preview` ADDED）。容器链行的行首按 CommonMark 容器匹配逐层切分，只有每层 `>` 与其分隔符列是语法字符，其余空白始终可见、可停靠、逐字符导航。几何按列带：每层容器占一条宽度由容器决定的带（列表项 = 该项正文列 B，引用 = 竖线 + 内距），竖线与内容左缘不随本行空白移动（既有不变量 (e)–(i)）。
   - 列表项带内的空白按该项的 X(j) 画（同 L1，k、B、u 同一份取法）。
   - 内容带内的空白：在引用里的列表项段落行上按该项的 X(j) 平移到引用内容左缘，其余行按自然宽。
   - 回归：标准写法与无空白 lazy 行的竖线、内容左缘、正文 x 逐值不变（≤ 0.1px）。
   - 输入分布：容器链（引用 / callout / 多层引用 / 引用内列表 / 列表项内引用 / 二者叠加）× `>` 后空白 0..n（含 tab，按 §2.2 展开，分隔符那一列属标记）× `>` 前空白 0..3 × 是否 lazy × 软折行 × 光标在行与否。
2. **改写「Markdown 渲染保真」**（MODIFIED）：「列表项内的容器行缩进 SHALL 隐藏」一句改为「始终可见」并指向新不变量；(i) 补一句 lazy 行带空白时的落点；已知边界其一改为「容器里的非段落块仍按 (j)」；两条 Scenario 改准（缩进可见、只有 `>` 随光标显露）。
3. **改写「列表项段落行的行首空白可见与列映射几何」**（MODIFIED）：「不在本 requirement 内」一段把引用内列表行与列表项内引用行改指向新不变量；末条 Scenario 改为新口径。
4. **语法字符的显露口径不变**（design §2.6）：普通引用行与列表项里的引用行，光标严格进入时显露 `> `；引用里的列表行不显露，隐藏区间收窄为容器前缀的语法字符段，仍是一个原子步。
5. **按键与输入**：不改 Enter / Backspace / Tab 的任何命令，新可达位置沿用上游结果，由单测钉住（design §2.7 的表）。这些行不是列表内容起点。组合前缀守卫按位置工作，已覆盖这些位置，补测试与真机证据。
6. **实现手段**（design §3，实现期落地口径）：容器前缀切分抽成 `containers.ts` 里的单一纯函数 `containerLineSegments`，列表层（`lists.ts`）按它画列带；`hideQuoteIndent` 只留给容器里代码块首行与表格行；列表项里的引用行保留原行盒几何（竖线不动），项缩进作可见文本补宽到项正文列、引用带用定宽间隙承担、负首行缩进把首屏行拉回容器左缘；间隙 widget 沿用 12-12 的 `WhitespaceGap`。专项合同 `docs/specs/lists.md`、`editor-caret.md`、`replace-widget-contracts.md` 随实现提交，修订稿在 design §6。

## Non-goals

- **容器里与列表项里的非段落块**：围栏 / 缩进代码块、表格、块级公式、HTML 块、ATX 与 setext 标题、分隔线的行，容器前缀与项缩进仍按「Markdown 渲染保真」(j) 隐藏、光标驻留时显露。标题与分隔线是评审 r1 返修时补入的（编排方代裁，范围收窄）：依据 12-12 Non-goal (c) 把「标题行」列为列表项里的非段落块，`docs/specs/lists.md` 已知边界 2 同口径；实测标题进列带会让正文偏开 0.94px（标题字号的空白自然宽与正文不同）。12-12 Non-goal (c) 建议与本 change 同批立项；它涉及块级包装、横滚容器与公式源码切片，几何手段不同，建议另立 change。
- **项首行（marker 行）marker 前的空白**：含引用里的 `>   - a`，与顶层项首行同口径（L2），随 marker widget 替换。
- **callout 首行的 `[!type]` 标记段**、只含空白或只有 `>` 的行。
- **顶层引用 `>` 前 1–3 个空格的位置**：今天可见、画在竖线右侧，不改（design §2.3）。
- **引用里列表项 c = 0 lazy 行随光标显露 `> `**（现状，与同列表其他行不一致）：不在本 change。
- 不改任何按键命令语义、不改 `src/enter-indent.ts` / `src/keys.ts`；不改写源文件（ADR 0003 §3）；不改视口增量构建（ADR 0002 §6）。

## 行为变化（Alex 会注意到的）

数值为 chromium、正文 15px 的读数（design §1.2）；WKWebView 空格略窄（3.79 vs 3.98px）。

| 场景 | 今天 | 改后 |
|---|---|---|
| 标准写法：`> - a` / `>   b`、`- a` / `  > q`、`1. a` / `   > q`、无空白 lazy 行、普通引用段落 | — | 不变（逐值相同） |
| 引用里列表续行缩进少于正文列（`> - a` / `>  b`） | `b` 被推到 `a` 的正文列（32.78） | 落在引用内容左缘 + X(1)（24.39），空白可见 |
| 引用里列表续行缩进多于正文列（`> - a` / `>    b`；`> 1. a` / `>     b`） | 拉回正文列（32.78 / 41.17） | 多出的每列往右 1 个单位（41.17 / 49.56） |
| 列表项里的引用行 `  > q` | 竖线左边两格看不见；光标进入时两格与 `>` 一起出现，文字右跳约 21px | 两格常驻可见；光标进入时只显露 `> `，文字右移约 13px（与普通引用行相同） |
| 列表项里的引用行多一格缩进（`- a` / `   > q`） | 与标准写法同位（32.78） | 竖线不动，多出的一格画在竖线右侧（36.76） |
| 引用 lazy 续行带空白（`> a` / `  q`；`> > a` / `>   q`） | 空白藏掉，`q` 在内容左缘（16 / 32） | 空白按自然宽可见（23.97 / 39.97） |
| 列表项里引用的 lazy 行（`- a` / `  > b` / `  c`） | 空白藏掉 | 空白画在竖线左侧，`c` 位置不变 |
| 任务项里按 CommonMark 两格写的引用（`- [ ] a` / `  > q`） | 空白藏掉，竖线在任务正文列 | 两格可见、占 [0, 15.38]，竖线与正文不动 |
| 引用里的列表续行上按 ⌃F / → 经过空白 | 一步跨过容器前缀加全部缩进 | 一步跨过 `> `，再逐格走过缩进 |
| 这些空白中间按 Enter / Backspace | 大多到不了 | 沿用上游 Markdown 命令（design §2.7 表），结果与普通文本位置同类 |
| 引用里的列表续行正文起点用输入法 | 走列表内容起点闸门 | 走普通文本路径（与顶层续行一致） |
| AX / DOM 文本 | 这些行不含被藏的空白 | 含 |

## 裁决点

无裁决点。design §7 列出了由既有裁决 / 不变量推出的取舍，供否决：普通引用段落按自然宽（12-12 裁决 1 = A）；引用里的列表按 L1 的 X(j)，任务项 k 取任务框之后（12-12 方案 A、裁决 2 = T1）；`>` 前多出的空格画在竖线右侧（不变量 (e)）；`>` 显露口径不变；不改按键命令（ADR 0012、选项 P）。

## Impact

- 影响的 specs：`editor-live-preview`（ADDED「引用与 callout 容器链里的行首空白可见与列带几何」；MODIFIED「Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）」「列表项段落行的行首空白可见与列映射几何」）。专项合同 `docs/specs/lists.md`、`docs/specs/editor-caret.md` C6、`docs/specs/replace-widget-contracts.md` 随实现提交（design §6）。
- 有序链：两条 MODIFIED 以在途 change `retire-bare-marker-editing-state` 的 delta 为底稿（它也改这两条 requirement）。该 change 须先归档；本 change 在它合并进 master 后 rebase，复跑归档对账与 validate。
- 影响的代码：`src/preview/containers.ts`（容器前缀切分、块级公式行的 facet）、`src/preview/lists.ts`（引用里列表行的隐藏区间与 indent、列带装饰、量具加 callout 档）、`src/preview/livePreview.ts`（`hideQuoteIndent` 收窄到块级行）、`src/preview/theme.ts`（`cm-lp-quote-pull`、`--lp-callout-font-size`）；验收套件 `layoutProbe` 新增 `container` 读数。不改 `src/enter-indent.ts`、`src/keys.ts`、`src/editor.ts` 命令层、`src/composition-prefix-guard.ts`。
- 影响的测试：`quote-list-geometry.spec.ts`（原样绿是回归判据）、`reveal-only-guard` 单测与 spec、`composition-prefix-guard.spec.ts`、`replace-widget-registry.test.ts`、`list-lazy-continuation.test.ts`、`list-content-start.test.ts`；新增单测与属性测试、真机场景。PNG 基线预计不变，以 `--stale-check` 证实。
- 关联约束：ADR 0003 §3（不改写文档）、ADR 0002 §6（视口增量构建）、ADR 0012、AGENTS.md「基线更新是人肉裁决点」。

## 节点 1：提案评审

Alex 2026-12-13 裁决（经 lead 转达）原话：「看懂了。同意。」本提案无裁决点；design §7 列出的由既有裁决 / 不变量推出的取舍一并认可。按「已裁决事项不等开工口令」进入实现。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `19bebb40`；分支 `propose-quote-leading-ws-dec13`，最终 tip `4349256a`，代码 `ac99edbe`） | 实现 `e5d095ac` / `9854e829` / `d8b49ee0` / `504a79fa` / `a2a93469` / `42f0cffa`；合入 origin/master `85353fe6` 的合并提交 `5019d571`；评审 r1 返修 `b0b6f438`；r1-delta 之后只有 `ac99edbe`（proposal Non-goal 文字 + 两处注释） |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 最终 tip `ac99edbe`：`scripts/gate.sh visual` → `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（visual-regression 3114 passed / 18 skipped，52.7m；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/gate-visual-final.log`、`gate-visual-final-visual-regression.log`），零基线差异、零 `--update`。返修 tip `84e7d21f` 的 quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`gate-quick-r1fix.log`） |
| native PASS | 是 | 新场景 120q PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/acceptance/120q-quote-leading-whitespace-dec13/status.txt`），反向（装回旧隐藏）17 条判红（`acceptance-120q-reverse-red-evidence/`）；回扫 120 / 120w / 06 / 36 / 43 / 894 / 261 / 271 / 272 共 9 个 PASS（`acceptance/<id>/status.txt`）；系统拼音人工探针 999v PASS（Alex 操作，`evidence-999v-quote-ws-ime-manual-tmp-20261213-223336/status.txt`）。真机第一轮跑在实现 tip `a2a93469` / `42f0cffa`，之后的产品改动是 r1 返修（非段落块判据 `isContainerBlockLine`），所以在 r1 返修后的最终代码上**补跑**（2026-12-14 00:3x，分支 tip `4349256a`，代码 `ac99edbe`，非沙箱，DSH 驱动，起跑前无跑批锁、无在场 Lumir 实例、安装版未在跑）：120q + 回扫 120 / 120w / 06 / 36 / 43 / 894 / 261 / 271 / 272 共 `结论：10/10 PASS`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/acceptance-final-ac99edbe.log`，各场景 `acceptance/final-ac99edbe/<id>/status.txt` = PASS；120q 19.3s）。999v 系统拼音人工探针是 r1 返修前的读数（Alex 操作），返修只收窄非段落块行的项缩进隐藏，不碰组合路径，沿用 |
| archived | 是（归档提交 `94d5fc35`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 56 段 / 0 丢段，1 条 ADDED 已并入），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-13「看懂了。同意。」（经 lead 转达），design §7 的取舍一并认可。实现期代裁见下方「代裁项」，都是范围收窄或手段选择，没有扩 scope。
2. **独立 reviewer**：review-ws。r1 needs-changes 绑 `a17ee863`（`/Users/boxcounter/Code/Boxcounter/lumir/.wt/propose-quote-leading-ws-dec13/.local/reviews/show-quote-leading-whitespace-dec13-r1.md`：P2 × 1、P3 × 3，返修见 tasks §7）→ r1-delta clean-with-nits 绑 `84e7d21f`（`…-r1-delta.md`：P3 × 2，文字同步，已在 `ac99edbe` 收口）。`84e7d21f` 之后只有 `ac99edbe` 一个提交（proposal Non-goal 文字与 `lists.ts` / `livePreview.ts` 两处注释），origin/master 截至 2026-12-14 00:31 没有新提交，未再合并。
3. **tasks**：全勾。
4. **门禁与真机证据**：见上表，machine 与 native 分列；改了 `src/preview/**` 与 `theme.ts`，整档像素层 visual 在最终 tip 上绿。
5. **规格对账（归档前读数，合并后的 master，见下文「归档前读数（合并后）」）**：`openspec-archive-check: PASS（扫过 2 份 delta，4 条 MODIFIED，对比 92 段，无静默丢段；…）`；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；docs-check PASS（随 visual 档）；归档跟踪队列有且仅有一条本 change 条目。两条 MODIFIED 以 `retire-bare-marker-editing-state` 归档后的 living 为底稿，逐行对照只差本 change 的改动行（tasks 0.2）。


### 归档前读数（合并后）

合并后的 master（`19bebb40` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 2 份 delta，4 条 MODIFIED，对比 92 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`（计数是全部活跃 delta 的合计；本 change 的 delta = 1 ADDED + 2 MODIFIED）；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`。

### 代裁项（实现期，供节点 2 核对）

- `>` 前多出的空格画在竖线右侧（O2），依据不变量 (e)；Alex 节点 1 一并认可。
- `hideQuoteIndent` 不删除，只留给非段落块行；列表项里引用行保留原行盒几何，用负首行缩进拉回（design §3）。
- 非段落块补入 ATX / setext 标题与分隔线（编排方代裁，范围收窄）：依据 12-12 Non-goal (c) 与 lists.md 已知边界 2，实测标题进列带偏 0.94px（tasks 7.1）。
- (d) 的 0.1px 不放宽，补断言（lead 代裁，tasks 7.3）。
- 公式在光标驻留时项缩进显露、x 不变，属驻留显露，接受（tasks 7.4）。
- lists.md 已知边界 1 改指针、不重编号（tasks 2.1）；999v 提示音按组内步序（tasks 1.1）。

### 失败与归类

- 首轮受影响 spec 17 条红（`visual-subset-r1.log`）：编码旧口径的断言（需求迭代，改写）、WebKit 负偏移截断与同行多 marker 的 k（产品缺陷，已修，tasks 3.2）。
- 120q 首跑 FAIL：测试 oracle 缺陷（vite 中间件未转发 `container`、正则多写 `/m`），不计产品 FAIL。
- 评审 r1 P2-1：产品缺陷（HTML 块行），已修；复核时的标题偏移同属此类，一并修。
- 变异实验两次作废重做（m2 首版 tsc 失败、m8 首版 perl 未生效）：测试 oracle 缺陷，读数作废后重做。
- 6.3 的 5 张零容差漂移：既有，与 base 逐张相同，不计。

### 归档后（归档时填写）
- 合并提交：`19bebb40`（`git merge --no-ff`，五要件指针见提交信息；分支已含 origin/master `85353fe6`，合并无冲突）。
- 归档提交：`94d5fc35`（父提交为归档前记录）；归档目录 `openspec/changes/archive/2026-12-14-show-quote-leading-whitespace-dec13/`，并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+59 / −6 行）一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs show-quote-leading-whitespace-dec13`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 1 added`、`~ 2 modified`）；`Totals: + 1, ~ 2, - 0, → 0`；`Specs updated successfully.`；`Change 'show-quote-leading-whitespace-dec13' archived as '2026-12-14-show-quote-leading-whitespace-dec13'.`；`openspec-links: PASS（校验 776 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-show-quote-leading-whitespace-dec13：2 条 MODIFIED，对比 56 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 00:43）；living spec 已含新 requirement「引用与 callout 容器链里的行首空白可见与列带几何」。
- 归档后 `validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
