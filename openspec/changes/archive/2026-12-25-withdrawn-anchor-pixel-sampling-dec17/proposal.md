# Proposal: 真机像素采样改为「文本 / 节点锚点 + 偏移」，并把漂移报警前移到标定步

> **撤回记录（2026-12-25）**：Alex 明确「第二项不做，并且撤销，就是清理它」。本提案停止，不进入实施或待评审队列。
>
> - 承接：不另立项。真机验收沿用现有窗口坐标；若排版变动导致采样漂移，由对应场景维护者核实落点。
> - 遗留：未引入定位探针，未迁移采样点，也未新增标定或修改阈值。没有产品代码、现行规格或配套专项规格需要回退。下文与同目录设计和任务仅为原稿，不是现行计划。

- Change ID: anchor-pixel-sampling-dec17
- 日期: 2026-12-17
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

真机验收套件的 `pixel` 断言用窗口截图取色，判定选区底色、字形是否可读、浮层是否真的画出来——这些现象 AX 读不到。它现在只能接受**写死的窗口局部坐标**：排版一变，坐标数字不变，落点却可能漂到空白或另一种承载面。

2026-12-16 合入的引用块前缀排版改动（提交 `14dd7496`：`>` 前缀在任何选区下恒隐藏，正文左移约 13pt）就撞上了这一点。场景 [68-selection-contrast](../../../../scripts/acceptance/scenarios/68-selection-contrast.md) 的 eink「强调段笔画」采样点 `(549,212)` 落到纯选区底色上，采样方块亮度跨度 0，判红；随后提交 `59006763` 只把点手工改到 `(510,212)`，阈值一字未动。这是**测试 oracle 缺陷**：产品渲染没有坏，坏的是采样点不再落在它要测的字形上。

视觉门禁兜不住这一层。[tests/visual/scenes/m291-selection-contrast.spec.ts](../../../../tests/visual/scenes/m291-selection-contrast.spec.ts) 用 DOM 的 `view.coordsAtPos` 现算采样点，但「强调段字形跨度」在 chromium 只打印读数、不断言——文件里写明 chromium 对这条假绿，真机 68 是唯一 oracle。真机侧下一次排版变化仍会以「手写坐标静默漂移」的形式出现。

**核心不是给少数控件加锚点。** 只看 AX 节点 bbox 会误判成「编辑器行内字形没有 bbox，所以 47 条 / 90 点只能保留坐标，68 也锚不了」。但真机页面本身就是 WKWebView：仓库已有只读 dev-only 页面探针先例（`do=styleProbe`、`do=layoutProbe`、`do=quoteProbe`），视觉侧的 m291 也用 `view.coordsAtPos` 现算采样点。页面内可以拿到 CodeMirror 与普通 DOM 的真实排版几何；AX 拿不到的行内字形、表格 cell、transcript / 浮层文本，页面探针能拿到。

**重盘（2026-12-17）。** 用到像素取色的场景共 17 个：`pixel` 10 个场景、**53 条断言、97 个坐标点引用（38 个去重点）**；`geom.painted` 7 个场景、8 条断言，已经走 `geom.target` 的节点 bbox，无写死坐标。

重盘后的归类：

| 场景 | pixel 断言 | 点引用 | 文本锚点 | AX 节点锚点 | 保留坐标 |
|---|---:|---:|---:|---:|---:|
| 64-bold-selection-drawselection | 7 | 14 | 14 | 0 | 0 |
| 66-code-block-selection | 13 | 25 | 25 | 0 | 0 |
| 68-selection-contrast | 19 | 34 | 34 | 0 | 0 |
| 117-harness-composer-soft-break | 4 | 4 | 4 | 0 | 0 |
| 118-harness-composer-autoscroll | 2 | 3 | 3 | 0 | 0 |
| 119-toast-anchor-pane | 2 | 4 | 1 | 3 | 0 |
| 120-list-lazy-continuation-indent | 1 | 1 | 1 | 0 | 0 |
| 224-harness-scroll-lock | 1 | 1 | 1 | 0 | 0 |
| 232-harness-ctxpop-width | 1 | 1 | 1 | 0 | 0 |
| 266-selection-delete-widgets | 3 | 10 | 10 | 0 | 0 |
| **合计** | **53** | **97** | **94** | **3** | **0** |

去重后 38 个点：36 个文本锚点、2 个 AX 节点锚点（119 的右 pane 两块底色，分别锚到 `AXList` 的 bbox 顶缘与 `AXWindow` 的右下角，再按标定偏移）。**97/97 都能锚定，写死坐标语法没有消费者 → 删除。** 文本锚点负责到字形盒（CodeMirror `coordsAtPos` / DOM `Range.getClientRects`），空带 / 纸面 / 行尾空白等点锚到同一行的文字字符再加 `dx/dy` 偏移；纯分栏底色区锚到邻近节点 bbox 加偏移。

## What Changes

1. **新增只读的 dev-only 文本锚点页面探针。** 与 `styleProbe` / `layoutProbe` / `quoteProbe` 同架构：Vite dev server 注入、场景静默拉起、只读、不改 DOM / 焦点 / 选区 / 滚动。给定 `{ text: 字面子串, nth?, char?, scope? }`，探针在页面内定位该子串第 `char` 个字符的字形盒：
   - **CodeMirror scope**：在 `view.state.doc` 的文本里定位子串，用 `view.coordsAtPos`（必要时 `view.posAtDOM` / 同 scope 的 DOM 文本 Range）取字形盒；处理源码态 / 渲染态 / 表格等 replaced widget 的可见几何。
   - **普通 DOM scope**：按文档序遍历可见文本节点，把子串匹配映射到文本节点，用 `Range.getClientRects` 取该字符的矩形（支持跨 inline 节点）。
   - 返回**窗口局部点**（口径：viewport CSS px 在此 app 的 overlay titlebar 下等于窗口点；`devicePixelRatio` 只记录、不参与换算；窗口原点核对 `innerWidth/innerHeight` 与 AX 快照的窗口矩形）。解析不到、不可见、scope 不唯一、命中歧义、字符越界都报明确错因；**不回退到写死坐标**。
   - 探针只在 dev flavour 存在（与 `styleProbe` 同）：`bundleBinary()` 时这些文本锚点断言是 `InfraError`（整场 INVALID），不是产品 FAIL。

2. **`pixel` 采样点改为「锚点 + 偏移」两种形态，删除写死坐标。**
   - **文本锚点**：`anchor: { text, nth?, char?, scope? }`，解析结果是该字符的字形盒（bbox）。
   - **AX 节点锚点**（第二种形态）：`anchor: { role?, name?, any?, nth? }`，与 `click` target 同口径，取节点 bbox；`name` 是裸正则源、`any` 走 matcher。
   - 两种形态都接 `at: {x,y}`（bbox 内比例参考点，0–1，缺省中心）与 `dx/dy`（窗口局部点偏移，缺省 0）。`pixel` 点的 `{x,y}` 坐标形态**删除**，`--check` 挡回；不留双写法或回退。
   - `same` / `differ` / `contrast` 的语义、`patch` / `tol` / `min` 阈值不变。锚点解析失败带锚点原文与区分开的错因（找不到 / 歧义 / 无 bbox / 不可见 / 越界等），不静默。

3. **换算仍只有一条路。** 文本锚点：探针返回字符盒（viewport CSS px）；runner 核对视口与窗口矩形、换成窗口点，加 `at` / `dx/dy`。AX 节点锚点：bbox 来自该断言自己的 `mode=full` 快照（截图像素），按 `bounds/shot` 比例折成窗口点再加 `at` / `dx/dy`。最终采样仍走 `sampleWindowPx` → `pointToShotPx` 一处换算成截图像素，中间不提前取整。`devicePixelRatio` 不参与换算（截图缩放由快照 header 的 `shot.w/bounds.w` 给出）。

4. **标定步是锚点之外的第二道防线。** 保留 `pixel` 断言作为标定（`label` 以「标定」开头，排在终判前，同锚点 / 同偏移）；给 8 个场景的全部 **14 个 `contrast` 点**加同点、低阈值的「采样方块非纯底色」标定，复用 66、68 既有「标定采样点」步；117 / 118 在状态改变前补锚点标定。锚点解析失败与标定失败都归因为测试 oracle 漂移，不记产品缺陷。

5. **迁移与清理：**
   - 10 个 `pixel` 场景全部迁到文本锚点（94 点引用）或 AX 节点锚点（3 点引用）；逐场景清单、文本来源与偏移策略见 [design.md](design.md) 与 [tasks.md](tasks.md)。
   - 删除 `pixel` 点的 `{x,y}` 语法及静态校验分支；更新 [scripts/acceptance/README.md](../../../../scripts/acceptance/README.md) 的 `pixel` 表、坐标空间、已知边界；更新所有引用「pixel 只支持坐标 / 不支持锚定」的场景注释。
   - `.openspec.yaml` 用 `schema: spec-driven` + `skip_specs: true`：本 change 只改验收测试工具与流程文档，零产品行为变更、无 capability delta；这是「零行为变更的例外」的使用理由。

## Non-goals

- **不改产品代码或产品行为**：`src/**`、`src-tauri/**` 不动；无 spec 增量、无新 capability。
- **不把文本锚点探针做成 bundle / 安装版能力**：与 `styleProbe` / `layoutProbe` / `quoteProbe` 同属 dev-only 只读探针。bundle 实例下文本锚点断言为 INVALID（不用于判产品缺陷）；需要 bundle 上像素断言的那些场景不在本 change。
- **不保留写死坐标形态**：97/97 已可锚定，0 个坐标消费者；不做坐标 / 锚点双写法或解析失败回退。
- **不改阈值 / 容差 / 采样方块大小，不重标既有语义判据，不改 `painted` / `geom` 的节点 bbox 语义，不改色值断言**。
- **不改视觉门禁 / chromium 侧 m291 的采样点计算，不新增视觉基线**；不改产品 DOM / CSS 类名，不改文案。
- **不追求探针能定位隐藏文本**：只定位当前视口内可见、有实际布局盒的文字；被隐藏 / 被 replaced widget 遮蔽的字形解析不到就明报失败。
- **不新增用户可见功能、harness 工具或 AI 工具**：只改验收 agent 侧工具。

## Impact

- **影响的 specs**：无。`.openspec.yaml` 声明 `skip_specs: true`——验收测试工具与流程文档变更，零产品行为变更，不属于用 `skip_specs` 绕开规格的产品变更。
- **影响的代码 / 系统**：新增 `scripts/acceptance/lib/text-anchor-probe.mjs` 与 `scripts/acceptance/driver/text-anchor-probe-driver.mjs`（dev-only 页面探针 + runner 客户端）；改 `vite.config.ts`（新端点与环境开关，同 `styleProbe`）、`scripts/acceptance/run.mjs`（场景含文本锚点时开探针）、`scripts/acceptance/lib/execute.mjs`（`pixel` 锚点解析、静态校验、删除坐标点）、`scripts/acceptance/lib/execute.test.mjs`（单测）、`scripts/acceptance/README.md`、10 个 `scripts/acceptance/scenarios/*.md`（迁移与标定）。不改 `src/`、`src-tauri/`、`tests/visual/`。
- **影响的真机证据**：迁移后 10 个 `pixel` 场景逐个真机重跑；新增探针精度实测（`coordsAtPos` / Range 的 WKWebView 截断误差、`devicePixelRatio` / 窗口原点口径）与标定步读数，证据落 `.local/acceptance/`（git 外）。
- **关联约束**：AGENTS.md 的「变更默认直接切断」（消费者答完后一次迁完、删坐标形态）、「AI 入口」（非用户可见功能，豁免并写理由）、「真机验收套件」；REVIEW.md 的「读不到当成空」「同一语义两处真源」「断言等价于子串」与「新断言的反向必红」；[docs/process/openspec-workflow.md](../../../../docs/process/openspec-workflow.md) 的零行为变更例外与状态分列。
- **风险（必读）**：
  - **探针只在 dev flavour 存在**（与 `styleProbe` 同）：Vite dev server 注入，`bundleBinary()` 下 10 个场景的文本锚点断言直接 `InfraError`（INVALID）。默认验收路径是 dev，不受影响；bundle 实例场景（通知点击等）不使用这 10 个 `pixel` 场景。
  - **WKWebView 精度**：`coordsAtPos` 与 `Range.getClientRects` 在 WKWebView 有整数截断（既有 layoutProbe 实测 ≤1px）。必须在 tasks 里做真机实测：探针返回的窗口点经 `pointToShotPx` 与截图墨迹位置对照，记录误差；**不能把截断误差当成产品对比度缺陷**。7pt 采样方块通常容得下 ≤1px 误差，但须实测后写结论。
  - **窗口原点 / dpr**：本 app 用 overlay titlebar（DOM 内标题栏），视口 CSS px 与窗口点 1:1；`devicePixelRatio` 不参与换算。必须核对 `innerWidth/innerHeight` 与 AX 窗口矩形；不一致就失败，不猜系数。
  - **文本匹配依赖可见文本**：`text` 命中多个 / scope 不唯一 / 字符越界 / 处于隐藏源码或 replaced widget 不可见时明确失败；不走坐标回退。DOM 类名 / 文案 / fixture 改动可能让锚点找不到——这是 fail-loud，按锚点更新。

## 待 Alex 裁决的取舍（节点 1）

| # | 取舍 | 选项与代价 | 默认建议 |
|---|---|---|---|
| D1 | 写死坐标点形态去留 | 重盘后 97/97 可锚定、0 消费者。A. 删除 `pixel` 点的 `{x,y}` 形态，`--check` 报红；未来若出现无法锚定的点，先改提案 / 加锚点形态。B. 保留坐标兜底，作为兼容形态。 | **A 删除**。没有消费者，保留兜底会让漂移重新静默。 |
| D2 | 编辑器内文字的锚定通道 | 不再另立：新增只读 dev-only 页面探针（同 `styleProbe` / `layoutProbe` / `quoteProbe`），在 WKWebView 页面内用 CodeMirror `posAtDOM` / `coordsAtPos` 与 DOM `Range.getClientRects` 定位文本子串字形盒。代价：只在 dev flavour 可用，bundle 实例 INVALID。 | **接受 dev-only，文本锚点为本 change 核心**。 |
| D3 | 标定步是否新增断言类型 / 执行器状态 | A. 复用现有 `pixel` 断言，`label` 以「标定」开头、排在终判前；失败仍是场景 FAIL、归因 oracle 漂移。B. 新增 `calibrate` 断言类型 / 短路状态。 | **A**。 |
| D4 | 标定步覆盖范围 | A. 只给锚点迁移点补；B. 给 8 个场景全部 14 个 `contrast` 点补同点低阈值「非纯底色」标定，复用 66 / 68 已有标定步。 | **B**。锚点是第一道防线，标定是第二道。 |

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否：待实现 | — |
| released | 不适用：本批不打包 | — |
| machine PASS | 否：待实现 | — |
| native PASS | 否：待实现 | — |
| archived | 否：待归档 | — |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。
