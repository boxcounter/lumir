# Proposal: 统一 `>` 与容器前缀的显露规则

- Change ID: unify-quote-prefix-reveal-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 状态: 已合并并归档（节点 1 Alex 2026-12-14 裁决 B + 2a；合并 `a89634c6`）。

## 节点 1：裁决记录

Alex 2026-12-14 裁决，原话「采纳。」：⚠ 裁决点 1 选 **B**（容器前缀恒渲染，任何容器里都不显露 `>`）；⚠ 裁决点 2 选 **2a**（callout 内容行按节点显露）。下文选项说明保留原样作留档；spec 增量已按 B + 2a 改写。

实现期补充（不扩 scope，属 B 的应有之义，评审时请核）：
- 向后删除（评审 r1 P2-1，编排方 2026-12-14 裁 A）：`⌃H` 与物理 Backspace 同一条删除链——先上游 `deleteMarkupBackward`，再按字素删（落进隐藏前缀时整段删）；结果屏幕不变时删掉 `←` 会跨过的范围，与水平原子步同一份判定。**代价**：引用续行（第二行起）的行首 Backspace 直接与上一行并行（`> abc\n> def` → `> abcdef`），不再先减一层 `>`；减层只能在引用首行的内容起点，或在源码模式等其它方式里改。另一后果（r1-delta P3）：上游不处理的位置按隐藏区间整段删——引用里代码块内容行的行首删除会删掉整段 `> `、让该行脱离引用（`> ```\n> q\n> ```` → `> ```\nq\n> ````）；`- > q`、`- > > q` 一次删光全部隐藏前缀。已写进 delta 的已知边界与场景。
- 容器里非段落块行（代码 / 表格）上的 `>` 与分隔空格按 B 改为恒隐藏；`>` 之前的列表项缩进是空白，保持「Markdown 渲染保真」(j) 的已登记口径（隐藏、光标驻留时显露，评审 r1 P2-2）。
- 「live preview 装饰层」里的场景「callout 的行级显露不因节点范围口径收窄」与 2a 相反，按 workflow「给 requirement 里的场景换名」走 RENAMED → REMOVED → ADDED 桥接，换成「callout 内容行按节点范围级显露」。

## Why

Markdown 编辑盘点报告（2026-12-14，Alex 原话「采纳，请你安排。」）6.2 节列了三条口径不一的显露规则，它们回答的是同一个问题——「行首的 `>` 什么时候露出来」——却给了三个答案：

| 编号 | 场景 | 今天的行为 | 代码出处 |
|---|---|---|---|
| B1 | callout 内容行 | 光标在行内任意位置，整行的 `**` / `*` / 链接等定界符一起显出（按「行」显露） | `src/preview/inline-render-state.ts` 的 `calloutLineRevealsSource`（M119 案例补丁） |
| B2 | 普通引用行 | 光标严格进入该行才显出 `>`；空光标停在行首不显出（标题行 `#` 同一位置会显出） | `src/preview/livePreview.ts` 的 `QuoteMark` 分支（`touchesSource`，严格重叠） |
| B3 | 引用里的列表行 | `>` 永不显出，前缀是一个原子步 | `src/preview/lists.ts` 的 `listLineRender`（`prefix` 恒隐藏）；合同 `openspec/specs/editor-live-preview/spec.md`「引用与 callout 容器链里的行首空白可见与列带几何」 |

用户能直接看到不一致：

```markdown
> 普通引用
> - a
>   b
```

光标在第 1 行（不在行首）时 `>` 显出；在第 2、3 行时 `>` 永不显出。同一个字符、同一层引用，规则不同。三条规则的理由都只有历史（M109 / M110 / M119 / M297），没有一条写成合同里的原则。

## What Changes

新增一条 requirement「引用前缀 `>` 与 callout 内容行的显露口径」，把三条规则收成一条。规则本身是下面的 ⚠ 裁决点 1；spec 增量按推荐项起草，裁决后按所选选项改写。

### ⚠ 裁决点 1：`>` 何时显露

下文每个选项都用同一段源码说明用户看到什么：

```markdown
> 引用 **粗**
> - a
>   b
> [!note] 标题
> callout 正文 *斜*
```

（第 4、5 行实际属于另一个引用块时才是 callout；这里只为把三种行放在一起说明。）

#### 选项 A：行触及即显露（含行首），所有容器一致

- **用户看到什么**：光标在第 1、2、3 行的任何位置（含行首），该行的 `>` 都显出。第 2 行显出 `>` 时列表 marker 照旧是渲染态（`–`）。离开该行，`>` 收回成竖线。
- **代价**：
  - 光标上下移动经过引用里的列表时，每进一行，正文右移 `> ` 两列，离开再左移。今天普通引用行已有这个跳动，A 把它扩到引用里的列表。
  - 实现面最大：`lists.ts` 的隐藏区间要拆成「`>` 段（随光标显露）」与「marker 段（恒渲染）」，水平原子步、输入法内容起点（lists.md L5 / L6）、列带几何都要重排；引用相关视觉基线需重截（基线更新须 Alex 过目）。
- **与其他规则的关系**：与标题行 `#` 的「含端点、整行」口径（M297）一致。

#### 选项 B（推荐）：容器前缀恒渲染，任何容器里都不显露

- **用户看到什么**：第 1、2、3 行无论光标在哪，`>` 都只显示为竖线，和今天引用里的列表一样；水平移动跨过整段前缀是一个原子步。要加一层引用，在内容起点打 `>` 即可（`> ` 后打 `> ` 得到 `> > `）；Backspace 在内容起点的行为见下方「B 需要补的规则」。
- **代价**：
  - 普通引用行今天能看到并直接改 `>`，B 之后看不到。改引用层数只能靠在内容起点打字或 Backspace。
  - 需要补一条 Backspace 规则（内容起点的 Backspace 删一层 `>` 还是与上一行合并），这是一个新的行为点，实现前另附场景。
  - 实现面中等：删掉 `livePreview.ts` `QuoteMark` 分支的显露判据，普通引用行的前缀改走与引用列表相同的原子步；普通引用相关视觉基线需重截。
- **为什么推荐**：
  - 与列表 marker 同一个原则。Lumir 的列表 marker 今天已经是恒渲染（只有「无空格空项」一个登记在案的例外）。`>` 和 marker 都是**容器前缀**：它们决定的是结构，结构已经由竖线和缩进画出来了。B 把规则说成一句话：「容器前缀恒渲染；行内定界符按节点显露；标题 `#` 按行显露」。
  - B3 已经是这条规则，B 只是把 B2 的普通引用并过来。改动方向是「把少数例外并入多数」，不是反过来。
  - 光标上下移动时正文不再横向跳动。
- **未验证**：其他编辑器（如 Obsidian）在这一点上的做法本提案没有实测，不作为依据。

#### 选项 C：保持现状，把三条理由写成合同

- **用户看到什么**：与今天相同（见 Why 的表）。
- **代价**：用户可见的不一致保留；合同里要为 B2、B3 各写一条理由，而盘点没有找到原则层面的理由，只能写「历史口径」。后来的 agent 读到三条规则，仍会各改各的。
- **适用**：如果 Alex 认为三处的使用频率低、不值得动视觉基线。

### ⚠ 裁决点 2：callout 内容行按行还是按节点显露（B1）

- **选项 2a（推荐）：按节点**。callout 内容行与普通段落一样，只有光标碰到的那个构造显出定界符：
  ```markdown
  > [!note]
  > 这是 **粗体** 和 *斜体*
  ```
  光标在「粗体」里时只显出 `**`，`*斜体*` 保持渲染态。代价：M119 当时修的真机缺陷（callout 里光标到不了定界符旁）要重新确认不复发；实现前先跑一次真机探针（WKWebView），探针红就回到 2b。
- **选项 2b：保留按行，并把 M119 的原因写进合同**。代价：callout 与普通段落的口径差保留，需要从 M119 的现场还原原因（目前代码注释只写了「M119」）。
- callout 标题行（`> [!note] 标题`）的显露口径不在本裁决点内，保持现状。

## Non-goals

- 不改标题 `#`、强调、链接、图片的显露口径（报告 B6 标准链接严格重叠另案处理）。
- 不改列表 marker 的显露口径（无空格空项的例外保留）。
- 不改容器前缀之后的行首空白（「始终可见」的既有合同不动）。
- 不改公式 / mermaid 的显露（另一个 change 在处理按压快照闸门）。
- 本提案不实现：裁决前不改代码。

## Impact

- 影响的 specs：`editor-live-preview`（新增本 requirement；选 A 或 B 时，「引用与 callout 容器链里的行首空白可见与列带几何」里「语法字符的隐藏与显露口径」一句须同批改写，归档前按 MODIFIED 整块对账）；`docs/specs/replace-widget-contracts.md` 的 `quote-mark` / `quote-indent` / `list-quote-prefix` 三行；`docs/specs/editor-caret.md` 的原子步条款。
- 影响的代码：`src/preview/livePreview.ts`（QuoteMark 分支）、`src/preview/lists.ts`（容器前缀隐藏区间，仅 A）、`src/preview/inline-render-state.ts`（callout 行级显露，裁决点 2a）。
- 视觉基线：A、B 都要重截引用相关基线，属人肉裁决点。
- 关联约束：ADR 0012（结构判定读语法树，本提案不改判定，只改显露）；合同先行规则（实现时配「显露口径」不变量的属性测试 + 反向必红）。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `a89634c6`；分支 `unify-quote-prefix-reveal-dec14`，tip `212a5256`，合入 origin/master `f4c7de26` 于 `e99ff488`） | 实现 `14dd7496`；节点 1 裁决与 spec 增量 `d2ff10ef`；评审 r1 返修 `4a76978f`、`1b990ffe`；真机 oracle 修 `c7b9d4d8`；删除可见性判据补嵌套层数 `d628aa6e`；tasks `1f13daad`；delta / proposal / 注释 `212a5256` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 分支 tip `212a5256`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`；`d628aa6e`：整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码均 0（`.local/missions/unify-quote-prefix-reveal-dec14/gate-visual-final.log`，lead 提供读数）。合并 tip `c9e5f876`（合入 origin/master `1651c31e`，无冲突）：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`（`gate-quick-merge-c9e5f876.log`）；整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-visual-merge-c9e5f876.log`；首次 `17/18`：端口 4273 被另一会话的 `vite preview`（fix-thumb-height-dec14 的 worktree）占用，gate 拒跑，visual-regression 0s 即失败，环境冲突、不计产品 FAIL，日志 `…-run1-port4273-conflict.log`；改用 `LUMIR_VISUAL_PORT=4373` 按队列重跑）。最终合并 tip `e99ff488`（再合入 `f4c7de26`）：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`（`gate-quick-merge-e99ff488.log`）；visual 沿用 `c9e5f876`：之后合入的 origin/master 只触 `src/harness-panel.css` 缩略图与两张 harness 基线，与引用前缀、`src/preview/lists.ts` 无文件重叠。视觉基线零差异、零 `--update`，无需 Alex 过目 |
| native PASS | 是 | 真机 `06c-callout-node-reveal-dec14`、`06-callout-and-width`、`120q-quote-leading-whitespace-dec13` 3/3 PASS，在 `d628aa6e` 上；`06c` 在 master 反向必红 7 FAIL（`.local/missions/unify-quote-prefix-reveal-dec14/native-06c-master-reverse-r2.log`）；run 目录 `.local/acceptance/2026-12-14-unify-quote-prefix-reveal-runs/`（`status.txt` = PASS）与 `.local/acceptance/2026-12-14-unify-quote-prefix-reveal/`。本次未再跑真机 |
| 独立评审 | 是：r1 needs-changes 绑 `d2ff10ef` → r1-delta clean-with-nits 绑 `1f13daad` | `.local/reviews/unify-quote-prefix-reveal-dec14-r1.md`、`…-r1-delta.md`；其后 `212a5256` 只改 delta / proposal / 一处注释（lead 核过 src 非注释改动 0） |
| archived | 是（归档提交 `b09f9c58`；`--archived` PASS） | `--archived` PASS（5 条 MODIFIED / 132 段 / 0 丢段；2 ADDED 并入、1 RENAMED + 1 REMOVED 桥接已落），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-14 裁决 B + 2a，原话「采纳。」（见「节点 1：裁决记录」）；实现期行为点由 lead 代裁，记录在 `.local/reviews/findings-dec13-night/decision-log.md`，并已写进「实现期补充」。
2. **独立 reviewer**：r1 needs-changes 绑 `d2ff10ef` → r1-delta clean-with-nits 绑 `1f13daad`（见上表）。
3. **tasks**：全勾（3.4 随本记录勾选）。
4. **门禁与真机证据**：见上表，machine 与 native 分列。
5. **规格对账（归档前读数，合并后的 master）**：见「归档前读数（合并后）」。

### 归档前读数（合并后）

合并后的 master（`a89634c6` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 2 份 delta，7 条 MODIFIED，对比 168 段，无静默丢段；…）`（本 change 的 delta 含 MODIFIED、ADDED 与 RENAMED→REMOVED→ADDED 桥接，另一份是 add-cron-notification-relaunch）；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目。

### 归档后（归档时填写）
- 合并提交：`a89634c6`（`git merge --no-ff`；分支先后合入 origin/master `1651c31e`（于 `c9e5f876`）与 `f4c7de26`（于 `e99ff488`），均无冲突，合并时 origin/master 未再前进）。
- 归档提交：`b09f9c58`（父提交为归档前记录）；并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+131 / −84 行）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs unify-quote-prefix-reveal-dec14`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 2 added`、`~ 4 modified`、`- 1 removed`、`→ 1 renamed`）；`Totals: + 2, ~ 4, - 1, → 1`；`Specs updated successfully.`；`Change 'unify-quote-prefix-reveal-dec14' archived as '2026-12-14-unify-quote-prefix-reveal-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-unify-quote-prefix-reveal-dec14：5 条 MODIFIED，对比 132 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 22:33）。living 里旧场景名「callout 的行级显露不因节点范围口径收窄」0 处，新场景名「callout 内容行按节点范围级显露」1 处。
- 归档后 `validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
