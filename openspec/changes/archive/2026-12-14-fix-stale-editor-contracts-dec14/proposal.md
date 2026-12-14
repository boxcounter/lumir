# Proposal: 清掉编辑区合同里的陈旧文本（纯文本修订，不改行为）

- Change ID: fix-stale-editor-contracts-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：Alex 2026-12-14 采纳编辑区总体盘点报告，原话「采纳，请你安排。」（报告第六节 6.4 与 6.2 的 B10、B11）。报告路径 `.local/reviews/markdown-editing-overview-dec14/report.md`（git 外）。

## Why

后来的 agent 读到合同里已失效的旧表述，会照旧规则改代码（REVIEW.md 第 22 条的坑）。总体盘点在 6.4 找出 8 处陈旧文本，另有三处文字残留与 B10、B11。每一处改前都已核对现状，证据见下表。

## What Changes

### A. living spec `editor-live-preview`（经本 change 的 MODIFIED delta，共 9 条 requirement）

| 位置（改前行号） | 陈旧点 | 现状证据 | 改法 |
|---|---|---|---|
| 6.4 #1：Purpose（:5） | 称 code 模式「仅高亮且只读」 | 同文件 :926、:936 已写 code 模式可编辑；提交 `71d99eeb`（2026-09-27，editable-non-md-files / M241） | Purpose 不属 requirement，delta 无法承载，**在 living 直接改一句**（见「代裁项」） |
| #1：JSON 场景（:105-106）、YAML 场景（:363-364）、着色一致场景（:662） | 「只读 code 模式」「文件仍不可编辑」 | 同上 | 去掉「只读」字样与「仍不可编辑」断言；可编辑性由 :926/:936 断言 |
| #1：结构解析前提（:639-641） | 「前提是 code 模式只读」 | 缓存键是 (语言, 内容)；`src/code-structure.ts:349`、`src/code-identifiers.ts:520` 现状为条数上限、超出整体清空、不做 LRU | 改为「缓存身份与可编辑性无关，每次编辑即新键；淘汰口径沿用实现现状」 |
| #1：高亮生命周期（:787-788） | 「重算只发生在选区变化与文档装载（只读没有键入路径）」 | `src/code-identifiers.ts:671`：`tr.docChanged || tr.selection !== undefined` 即重算 | 改为选区变化、文档变化、文档装载三类 |
| #1：dotfile 可编辑性（:989-991） | 「可编辑通道落地前维持只读 code 模式」 | `openspec/specs/editor-live-preview/spec.md:926`：按 fileClass 为 code 或 text 裁决 | 改为「通道已落地，按文件类裁决」 |
| 残留 :26 | 报告称 M539 对链接写「照常显露」 | 核对后 :26 本身准确（描述修正前的落点）。不实的是场景 THEN（:68）。探针（`.local/reviews/fix-stale-editor-contracts-dec14/probe-link-reveal.out.txt`）：光标在链接末端 `linkRendered=true`（不显露），在 `](` 前 `false`；粗体末端 `boldRendered=false`（显露）。判据 `src/preview/reveal-gate.ts:75-77` 严格重叠 | :68 改为强调范围显露、链接不显露 |
| 残留 :82/:924 | 模式裁决规则在两条 requirement 各写一遍 | 两处同文 | 规则只留「模式配置来源」；「单内核双模式…」改为指向它 |
| 残留 :142/:144/:205 | 「裁决点 D1 / D4 推荐项、取备选时…」未清 | change `bare-url-cmd-click` 提案「裁决记录」：Alex 2026-09-27「采纳建议。」，D1–D6 全按推荐项落地 | 改成已裁决的事实，删「取备选」分支 |
| B10：多光标（:3175-3178） | 为不存在的状态写规则 | `src/editor.ts:933`、`src/selection-shape.ts:171`：`allowMultipleSelections` 关闭；spec :2552 同说明 | 保留规则，标明「当前无适用状态，启用多光标后才生效」 |

被改的 requirement：live preview 装饰层；JSON 键名与值分色；标准 Markdown 链接的形态分类与 live preview 渲染；YAML 代码块的键名配色；代码文件的结构解析（语言分层注册表）；高亮呈现与生命周期；单内核双模式与可编辑性落地；dotfile 与 JSONC 文件的可编辑性；Enter 换行与自动缩进。每条整块照抄后只改上表所列字节，场景名全部不变。

### B. 其余文档（不经 OpenSpec）

| 报告编号 | 文件 | 现状证据 | 改法 |
|---|---|---|---|
| #2 | `docs/specs/table-reading.md` 第 77 行 | ADR 0009 与 living spec「表格 cell 内的原生键入与单字符删除」「cell 矩形选区上的编辑」：cell 内键入、剪切、粘贴、删除是编辑动作 | 阅读类交互仍不得改文档；键入与剪贴删除按 ADR 0009 归编辑 |
| #3 | `docs/specs/foundation-markdown.md` 第 51 行 | `docs/specs/lists.md` N1：显示编号 = 首项数字 + 位置 − 1 | 删「保留原始编号」，改为引用 N1，并写明源码数字不被改写 |
| #4 | `docs/backlog.md` 「lazy continuation 1–3 空格」条 | lists.md L1 适用范围「行首空白列数 c 从 0 到 ≥ k+n」「语法树归属含 lazy」；`tests/unit/list-leading-whitespace-dec12.test.ts:167` 含 `- a\n bcd`（c=1 的 lazy 行）；`tests/visual/scenes/list-leading-whitespace-dec12.spec.ts`、`quote-leading-whitespace-dec13.spec.ts` | 核销该条 |
| #5 | `docs/adr/0012-editing-reveal-only.md` 第 82 行 | `rg insertOrderedList src` 0 处；`git show 6a510a78` 删除了 `src/editor.ts` 与 `src/enter-indent.ts` 里的拦截（2026-10-28，早于 ADR 起草） | 按 adr-lifecycle「accepted 后勘误」改写，头字段加修订，裁决记录加原话 |
| #6 | `REVIEW.md` 第 8 条 | `MAX_FRONTMATTER_LINES` 单一（`frontmatter.ts:60`，`wikilinks.ts:133` 同源）；`editor.ts:97` 导入 `LANGUAGES`；原引 `editor.ts:878` 已不是语言表 | 换成现值，补 6.3 的现存例子，条目保留 |
| #8 | `REVIEW.md` 第 9 条 | `editor.measure` 随 `a58c9bca`（2026-09-12）清除，`src/`、`src-tauri/src` 零处；`"incomplete"` 随 `6e8e70a5` 清除，`table.ts` 零处 | 报告说「假开关待删」已过时：两处都已不在，**不涉及代码**；条目改写为历史现场，保留防线 |
| #7 | `docs/backlog.md` 「历史聚合逐项对账」 | 子项来自 `bdff1820^` 的 backlog 第 152 行；逐项对账见 `.local/reviews/fix-stale-editor-contracts-dec14/backlog-reconciliation.md` | 只做编辑区子项：核销 2 项，其余登记现状，条目保留并写明余项 |
| B11 | `docs/specs/lists.md` L10 | 提交 `926182c8`、`src/enter-indent.ts:63-68`、living spec Enter 条 M399 例外 | 新增一款「空项 Enter 退一级」，写明理由 |

## Non-goals

- 不改任何行为，不动 `src/**`、测试、验收场景。
- 不重写 living spec 里其他含「只读」字样的位置（:290、:294、:733 的 fixture 描述，及场景名「只读 code 模式的正文行走文件级口径」；场景不可更名），记为余项。
- 不改 `src` 逻辑。另含一处 src 注释同步（`code-structure.ts`、`code-identifiers.ts` 里「code 模式只读」的旧前提），只改注释，不改逻辑，单独一个提交。
- 不处理 C1、C2、B1–B9 与 6.3。

## Impact

- 影响的 specs：`editor-live-preview`（9 条 MODIFIED，文本级）。
- 文档：见 B 表。另有 `src/code-structure.ts`、`src/code-identifiers.ts` 的注释同步（不改逻辑）。ADR 0012 头部加修订字段。
- 关联约束：ADR 0012；`docs/process/adr-lifecycle.md`「accepted 后勘误」。

## 代裁项

1. Purpose 段无法走 delta，直接改了 living 一句（只改「code 模式只读」这一处字面）。
2. B10 选「保留规则并标注条件」而非删除：删除会丢失将来启用多光标时的约束。
3. B11 的 Alex 原话在仓内找不到（`926182c8` 只写「按裁决」），lists.md 以 living spec 转述为准并如实注明，请 Alex 补原话。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `5ab5b70c`；分支 `fix-stale-editor-contracts-dec14`，tip `04d4ec74`，基于 master `21d9c9c1`） | 提案与 delta `0e5016d7`、文档修订 `a2704aab`、ADR 0013（proposed）`654f38b1`、src 注释同步 `411baeb2`、评审 r1 返修 `04d4ec74` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 分支 tip：quick `GATE RESULT: 14/14 PASS（SKIP 1）`，退出码 0（SKIP 为 tsc-visual：worktree 未装 tests/visual 依赖，环境；lead 提供读数）；合并后主仓 master 的无 SKIP quick 在归档后补跑，读数见「归档后」。`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`validate fix-stale-editor-contracts-dec14 --strict` `valid`；docs-check PASS。不触渲染面（`src/` 仅两处注释，非注释改动行 0，我在合并提交上核过），无需 visual |
| native PASS | 不适用 | 纯文档与注释，无真机项 |
| 独立评审 | 是：r1 clean-with-nits，绑 `654f38b1` | `.local/reviews/fix-stale-editor-contracts-dec14-r1.md`（无 P1 / P2；3 条 P3，不阻塞）；其后 `411baeb2`（两处 src 注释）与 `04d4ec74`（proposal 补注释同步与 Purpose 授权记录、delta 两处间距），lead 已核 src 非注释行为 0，评审时的未提交注释改动即 `411baeb2` |
| archived | 是（归档提交 `f78fe98c`；`--archived` PASS） | `--archived` PASS（9 条 MODIFIED / 181 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-14 采纳编辑区总体盘点报告，原话「采纳，请你安排。」（报告第六节 6.4 与 6.2 的 B10、B11）。
2. **独立 reviewer**：r1 clean-with-nits 绑 `654f38b1`（见上表）。
3. **tasks**：全勾（2.1、2.2 随本记录勾选，3.1 随归档勾选）。
4. **门禁证据**：见上表；纯文档，无真机；不触渲染面。
5. **规格对账（归档前读数，合并后的 master）**：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 2 份 delta，11 条 MODIFIED，对比 217 段，无静默丢段；…）`（合计含另一份活跃 delta，本 change 为 9 条 MODIFIED）；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；归档跟踪队列有且仅有一条本 change 条目。

### 节点 2 记录与授权

- living spec Purpose 直接改写一句：delta 无法承载 Purpose；编排方 lead 2026-12-14 授权，依据 Alex「采纳，请你安排。」；评审 r1 已逐字核对只改该短语。
- ADR 0013（编辑区上位原则汇编）随本分支进入 master，**状态保持 proposed，等 Alex 审**，归档不改它的状态。

### 归档后（归档时填写）
- 合并提交：`5ab5b70c`（`git merge --no-ff`；分支基于 master `21d9c9c1`，合并时 origin/master 未前进，无冲突）。
- 归档提交：`f78fe98c`（父提交为归档前记录）；并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+20 / −19 行，纯文本修订）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-stale-editor-contracts-dec14`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`~ 9 modified`）；`Totals: + 0, ~ 9, - 0, → 0`；`Specs updated successfully.`；`Change 'fix-stale-editor-contracts-dec14' archived as '2026-12-14-fix-stale-editor-contracts-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-fix-stale-editor-contracts-dec14：9 条 MODIFIED，对比 181 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 09:41）。Purpose 那一句在 living 里已是新表述（旧「仅高亮且只读」0 处、新「仅高亮、可编辑」1 处）。
- 归档后 `validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`，`docs-check: PASS`。
- **主仓 master 无 SKIP 的 quick**（归档提交 `f78fe98c` 上）：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`.local/missions/fix-stale-editor-contracts-dec14/gate-quick-master-f78fe98c.log`）。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
- ADR 0013 随本批进入 master，状态保持 proposed，等 Alex 审。
