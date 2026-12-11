# Proposal: 错误一眼可辨——三主题统一的非色彩标记、保存被挡指引、错误提示条 8 秒加关闭钮

- Change ID: `add-eink-error-markers-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

Alex 在 eink 主题下遇到两个现场：设置面板里 provider 名称含大写字母或空格时，错误句看起来和普通提示一样，用户只知道保存不了，找不到原因；harness 面板里 key 所属的 coding plan 额度用完，报错也是普通文字样式。Alex 已裁决 eink 保持**严格单色**，不引入红色等强调色，错误必须靠单色手段表达。

**根因（已用代码与渲染取证）**：eink 主题把错误语义色整体映射成了正文黑。`--danger` 在 eink 为 `#000000`、`--danger-tint` 为 `transparent`（src/style.css:130-131），而全部错误呈现面只靠这两个 token 区分于普通文字。结果是错误句的计算样式与正文只差字号：设置面板字段错误句 `color: rgb(0,0,0)`、11.5px、字重 400、无边框，紧跟其上的提示句是 `rgb(110,110,110)`、11px（Playwright 计算样式实测，见 `.local/reviews/dogfood-dec11/eink-errors/computed-styles.json` 的 `S1-field-error/eink`）。harness 错误行 `.lumir-hp-error` 在 eink 为 12px 黑字、无底、无边（src/harness-panel.css:1024-1030）。

**light 与 dark 同族**：这两个主题现在也只靠红色表达错误。W3C 对「颜色不作为唯一视觉手段」的说明把「错误用红色显示」列为典型反例，并建议在颜色之外用形状或文字传达含义（[Understanding SC 1.4.1: Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)，2026-12-11 抓取）。所以标记在三个主题里同构出现，light 与 dark 保留红色作为增强。

**问题不止两处**。审计到的受影响面（逐项样式与证据见 design.md §1）：

- 设置面板：字段错误句、输入框错态边线（eink 下 1px 黑，与所有输入框的默认边线相同）、模型行错误句、顶部错误横幅（1px 黑框，和同页卡片边框一样）、底栏「需要修正（N 项）」状态。
- harness 面板：transcript 错误行、能力闸拒绝的图片卡片错态。
- 全局：错误 toast 与普通 toast 是同一个块（`ToastTone` 只有 `neutral` 与 `success` 两档，src/main.ts:1947），3.5 秒后自动消失（src/main.ts:2112）。
- 其他：文件树重命名非法名的行内错误、崩溃备份失败横幅、退出确认框的失败状态行。

另有一个**与主题无关**的缺陷，渲染时顺带证实：设置面板「写盘失败」（保存调用抛错）只在正文顶部出一条横幅，没有滚动或聚焦（src/settings-panel.ts:3541-3545，横幅在 :2047-2053），底栏状态仍写「有未保存的修改」。用户若已滚到页面下半部，看不到任何失败信号。截图见 `.local/reviews/dogfood-dec11/eink-errors/screenshots/settings-save-error-banner-eink.png`。

## What Changes

1. **三主题统一的非色彩错误标记**（`ui-design-system` ADDED「错误态的非色彩标记」）：错误句加「✕」字形前缀与半粗字重；块级错误（字段错误句、harness 错误行）加 3px 实心左条；错态输入框边线加粗到 2px；横幅加 5px 左条；底栏错误状态加字形与半粗字重。条与字形取 `--danger`（eink 下即黑，light 与 dark 下仍是红）。零新色值、零新灰、零新文案键。
2. **错误提示条（toast 的 error 语气）**（`ui-design-system` ADDED「错误提示条的语气与停留」）：`ToastTone` 增加 `error`，带字形与提示条内的竖条，停留 8 秒后自动消失（与带动作按钮的提示条同档；时长映射 `LIFETIME_MS` 在 src/toast-stack.ts），并带关闭钮可提前关。既有关闭钮只在「sticky 加 dismissible」时出现，本 change 把它放宽到 error 语气（判据 `isClosable`，同在 src/toast-stack.ts）。（实现批更正：起草稿引的 src/main.ts:2112 / :2071 在堆叠 change 落地后已不是计时与关闭钮的位置。）后端失败的提示归入 error 语气（起草稿写作「经 `errorText` 渲染的提示」，实现期 lead 代裁按本意放宽为全部后端失败，见节点 1），其余提示保持现状（无动作 3.5 秒、带动作按钮 8 秒）。
3. **保存被挡与保存失败的指引**（`settings` ADDED「保存被挡与保存失败的指引」）：被挡时顶部横幅汇总每一处错误（字段名加原因，可点击跳转），底栏错误状态旁给「转到第一处」；写盘失败时横幅粘在正文区顶部、底栏转为错误态「保存失败」。
4. **harness 错误行的可辨认**（`harness` ADDED「错误行的非色彩可辨认」）：错误行取上述标记；错误之后又有新消息时仍可一眼找到。工具调用失败行已有「✕」字形，不改。

## 方案选择依据

材料：交互原型 `.local/reviews/dogfood-dec11/eink-errors/prototype.html`（页内按钮切场景、主题、方案），截图在同目录 `prototype-shots/`。

四个候选方案（A 字形加字重、B 左粗条加字形加字重、C 反色标签、D 虚线框）的对比见 design.md §3，选 B 的理由是它沿用 eink 既有语言（harness 留存警示块已有 3px 左条，src/harness-panel.css:2348-2354；工具失败行已有「✕」），纯 CSS，不新增文案键；不选 C，因为黑底白字在 eink 里已表示「当前」与「主按钮」；不选 D，因为虚线是新线型且 1.4px 在 1x 屏会取整成 1px。

## 节点 1：提案评审（2026-12-11 已裁决，无残留）

Alex 原话（两次，均经 lead 转述）：

- 2026-12-11 21:00：「采纳推荐的 B。三个主题都改。加指引。采纳推荐的 8 秒。错误提示条一直留着，直到我关掉它。」
- 2026-12-11 21:10，针对上条中「8 秒」与「一直留着」的冲突，澄清为：「8秒」。

两条合起来的结论：错误提示条停留 8 秒后自动消失，不常驻；仍保留关闭钮可提前关。

逐条落点：

| 裁决点 | 结果 | 落在 |
|---|---|---|
| 1 单色方案 | 采纳 B | What Changes 1；design §3、§6 |
| 2 标记范围 | 三个主题都改（推荐是只改 eink，Alex 改为三主题；lead 补充的理由是 light 与 dark 现在也只靠红色，不满足 SC 1.4.1，见 Why） | What Changes 1；spec 三主题同构；tasks 5.x 受影响基线清单 |
| 3 保存被挡的指引 | 包含 | What Changes 3 |
| 4 错误 toast 时长 | 8 秒（21:00 先说「一直留着」，21:10 澄清为「8秒」） | What Changes 2；spec「错误提示条的语气与停留」 |

**实现期 lead 代裁（2026-12-12，lead 按 Alex 本批授权）**：
- 错误归类规则按本意执行：**后端失败 → error，前端本地一次性轻提示 → 原语气**；「经 `errorText` 渲染」只是起草时的识别手段，不是规则本身。因此经 `errorMessage` 的后端失败（配置写回、tree 菜单动作、vault 重定位、惰性目录取数、harness 缩略图读取、阅读位置写回）与后端事件 / 固定文案类失败（cron:notice 的通知投递连续失败 D553 / D554、保存全部失败 D1050、重命名后引用部分未更新 D471）同样归 error；浏览器剪贴板失败与通知点击被拒（D873 / D874）保持原语气。清单见 tasks 4.2 的证据文件。
- **delta spec 归类措辞**由「经后端错误信封经 `errorText` 渲染的失败出口」改为「后端失败的提示条（后端命令拒绝、错误信封或后端事件携带的失败码）」：这是 lead 代裁项。Alex 落盘的原话是对起草句（带 errorText 字样）的「同意默认规则。」，本意表述（后端失败用错误样式、前端一次性轻提示保持原样）出自 lead 转述，供 Alex 抽看。
- 网页访问的字段错误计入「需要修正（N 项）」与汇总横幅（改前漏计）。
- 崩溃备份横幅只在第一段文案前放一个 ✕（两段各放会把 1200 宽下并排的两段挤成两行）。

**错误归类规则（起草时的默认假设，Alex 2026-12-11 确认：「同意默认规则。」；原型亦经 Alex 过目：「我看了原型，同意。」）**：哪些提示算「错误」。默认规则：由后端错误信封经 `errorText` 渲染的失败出口归 error；前端本地判定的轻提示（链接目标不存在、锚点暂不支持、已撤回等）保持原语气。理由：把所有失败类轻提示都改成 error 档，会让「链接目标不存在」这类一次性提示也带关闭钮、停留拉长到 8 秒。归类清单见 tasks 4.2。

## Non-goals

- 不引入任何新色值或新灰度。eink 保持严格单色；light 与 dark 的红色保持原值，不调色。
- 不改错误文案内容，不改后端错误分类。harness 的 provider 错误（如额度用完）是后端把服务商原文透传（`harness_http_error` 没有文案表条目，落回 message，src/copy-data.ts:3462 一带），「怎么办」是否出现取决于服务商原文；要在界面上稳定给出「额度用完，请充值或换 provider」需要后端按错误类型分类（后端已有额度错误判定函数 src-tauri/src/harness/llm.rs:679，目前只用于子运行收敛），那是单独的后续 change。
- 不改提示条的堆叠布局、瞬态上限、同文本合并计数、读屏容器语义：这些归 `propose-toast-stack-dec11`（见下节）。
- 不改工具调用失败行（已有「✕」字形）、活动状态点（已用形状表达）。
- 不新增前端校验：字段错误仍由后端诊断给出（settings spec「设置面的校验与警告呈现」）。
- 不改键位、配置格式、持久化格式。

## 依赖与先后

- **`propose-toast-stack-dec11`（另一个起草中的 change，提示条纵向堆叠、同文本合并计数、瞬态上限 3、读屏语义）：它先落，本 change 后落。** 理由：现在所有提示条都 absolute 叠在同一个右下角位置（src/style.css:1185-1208），多条错误条不堆叠会互相盖住。它的 spec 全部 ADDED 在 `ui-design-system`（「提示条的纵向堆叠、同文本合并与瞬态数量上限」「提示条的读屏语义」），本 change 的 requirement 名称不同，不冲突。接口（与该 change 的起草方对齐，2026-12-11，以其最终口径为准）：
  1. error 语气是**带计时的瞬态**（无动作按钮、8 秒），**计入**它的瞬态上限（同一 pane 同时最多 3 条）。它的 spec 按行为定义，不写 error 字样，所以谁先合并都成立。
  2. 挤占次序：第 4 条瞬态出现时，先收起 neutral 或 success 语气里剩余可见时间最短的一条；只有现有瞬态全是 error 时，才收起其中剩余时间最短的 error。即 error 计入上限（总高度有界），但收起次序后于 neutral 与 success：error 不会被普通提示挤掉，只会被更新的 error 挤掉。若 Alex 改判 error 不计入上限，该 change 改一句 spec，本 change 的实现不受影响。
  3. 合并：计数键 = 文案文本加语气；error 重复出现时合并为一条并显示「×N」，计时重置为一个完整周期（8 秒）。计数是提示条内部的元素，继承本 change 给语气加的样式。
  4. 提前关闭：它保证提示条的所有移除路径（自动消失、上限收起、关闭钮、点击）共用一个 `removeToast(el)`（src/main.ts），负责取消该条计时；本 change 的关闭钮与 Escape 走同一个 `dismiss` → `removeToast(el)`，不留悬空计时。关闭钮与 Escape 监听原先只挂在「sticky 且 dismissible」上，本 change 把条件放宽为「sticky 且 dismissible，或 tone 为 error」（判据收在 src/toast-stack.ts 的 `isClosable`）。（实现批更正：起草稿写的是「它提供关闭钮合同、本 change 只调用」，实际关闭钮的条件放宽由本 change 做。）
  5. 停留时长：它把「语气加有无动作按钮 → 自动消失时长」收敛成 src/toast-stack.ts 的一处映射 `LIFETIME_MS`（无动作 3500ms，带动作 8000ms）；`ToastTone` 的真源也在 src/toast-stack.ts。本 change 在 `ToastTone` 加 `error`，在 `LIFETIME_MS` 加一项 `error: { plain: 8000, actioned: 8000 }`，不另改计时逻辑。（实现批更正：起草稿把 `ToastTone` 与时长写在 src/main.ts。）
  6. 读屏：它的堆叠容器带 `role="status"` 与 `aria-atomic="false"`，并允许子提示条自带更高档 role。它不建「语气 → 播报档」映射函数（只有一档）；本 change 在 `showToast` 创建提示条元素时按 tone 直接设置 `role="alert"`（仅 error），neutral 与 success 不自带、靠容器播报。嵌套的 alert-in-status 是否重复播报**未验证**（没有读屏软件可测）。（实现批更正：起草稿写的是「在映射里加一项」。）
  7. 现有 sticky 去重（src/main.ts:2016-2028）由它按有无动作按钮分流：带动作按钮的常驻提示保持原去重；无动作按钮的提示由合并规则取代。error 条不是 sticky，不走这一支。
  8. 边界：本 change 不碰堆叠布局、上限、合并算法、容器；它不碰语气样式（竖条、字形、前缀、字重）。
  若本 change 先合并，error 条仍可工作（8 秒、可关闭），只是多条会重叠，直到堆叠 change 落地。
- **`propose-provider-base-url-visible-dec11`（已合并，master 098ba92a）**：它把 Base URL 字段移到设置面板基础区，MODIFIED 的是 settings 里的两个别的 requirement。本 change 在 settings 里只 ADDED 一条新 requirement，不冲突。汇总横幅的字段显示名取各控件当时的标签，Base URL 字段位置变化不影响。视觉基线有交叠（见 tasks 5.x），后合并方重截。

## Impact

- 影响的 specs：`ui-design-system`（ADDED 两条）、`settings`（ADDED）、`harness`（ADDED）。全部 ADDED，不改写既有 requirement 正文，避免 MODIFIED 整块替换的丢段风险。
- 影响的代码/系统：`src/style.css`、`src/settings-panel.css`、`src/harness-panel.css`（样式层，三主题）；`src/settings-panel.ts`（汇总横幅、跳转、底栏错误态、写盘失败的横幅落位）；`src/main.ts`（toast 的 error 语气与调用点归类）；`src/copy-data.ts`（新增文案键，中英）。
- **视觉基线面（三主题后扩大）**：现有会变的 light 基线 5 张——`m734-settings-panel` 的 `05-add-duplicate` 与 `09-validation-error`、`persistence-health-nov23` 的 `recovery-banner` 与 `recovery-banner-element`、`tree-menu` 的 `inline-rename-invalid`；另需新增 dark 与 eink 的错误态基线。完整清单与处置步骤见 tasks 5.x。基线 `--update` 前新旧截图先放 `.local/reviews/dogfood-dec11/` 并停下报告，是 Alex 的人肉裁决点。
- 关联约束：性能合同不受影响（纯样式与低频事件）；不改写源文件（ADR 0003 §3）。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `bce15be9`；分支 `impl-eink-error-markers-dec11`） | 实现面评审 r1-delta clean 绑 `bc2f3956` |
| released | 否：本批不打包（dogfood 批次，发布另起） | — |
| machine PASS | 是（整档 visual 17/17） | 整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`.local/missions/impl-eink-error-markers-dec11/gate-visual-lead.log`，跑在 `bc2f3956`）；quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`gate-quick-r3.txt`，`bc2f3956`） |
| native PASS | 是：264e / 264 PASS（bc2f3956，eink-r2）+ 首轮 264e/264/119s/119/230b PASS（d141fe22，eink） | `.local/acceptance/2026-12-12/eink-r2/{264e-settings-blocked-summary-jump,264-first-run-provider-config}/status.txt` = PASS；`.local/acceptance/2026-12-12/eink/` 首轮 5 场景 = PASS；Alex 看过真机截图「挺好，符合我的预期。」 |
| archived | 是（归档提交 `9b578d86`；`--archived` PASS） | `--archived` PASS（0 条 MODIFIED / 0 丢段，4 条 ADDED 已并入），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11 四点裁决（21:00「采纳推荐的 B。三个主题都改。加指引。采纳推荐的 8 秒。」+ 21:10 澄清「8秒」）+ 错误归类规则「同意默认规则。」+ 原型「我看了原型，同意。」，记录于 proposal「节点 1」节。实现期 lead 代裁（按 Alex 本批授权）：错误归类按本意「后端失败 → error，前端本地轻提示 → 原语气」、delta spec 归类措辞、网页访问字段错误计入汇总、崩溃备份横幅只第一段放 ✕（`.local/reviews/dogfood-dec11/decision-log.md`）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix（`.local/reviews/dogfood-dec11/review-eink-r1.md`）→ r1-delta clean / merge（无 P1/P2，`.local/reviews/dogfood-dec11/review-eink-r1-delta.md`），绑定 tip `bc2f3956`。残留 P3-6（`focusOutlet` 重叠回滚兜底无用例覆盖，逻辑已读无误）不阻塞。
3. **tasks 完成**：tasks.md 全勾（1.1–6.4）；6.4 节点 2 记录已填。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线 5 张更新 + 9 张新建经 lead 按 Alex 22:10 授权代为过目（`.local/reviews/dogfood-dec11/baselines/impl-eink-error-markers-dec11/`；decision-log 00:25）。`02-narrow-900x700` 唯一判红为 master Base URL 布局的容差内残差，与本 change 无关（decision-log 22:28）。
5. **规格对账（归档前读数）**：ui-design-system 2 条 ADDED、settings 1 条 ADDED、harness 1 条 ADDED（全 ADDED，无 MODIFIED）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

### 归档后 — 2026-12-12：

- 合并提交：`bce15be9`（`git merge --no-ff`，五要件指针见提交信息；本分支基于 master，合入 `683168e4` 的 REVIEW.md 第 29 条，无冲突）。
- 归档提交：`9b578d86`（父提交 `bce15be9`）；归档目录 `openspec/changes/archive/2026-12-12-add-eink-error-markers-dec11/`，并入后的 living spec `openspec/specs/{harness,settings,ui-design-system}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs add-eink-error-markers-dec11`，exit 0）：`Task status: ✓ Complete`；`harness: update`（`+ 1 added`）、`settings: update`（`+ 1 added`）、`ui-design-system: update`（`+ 2 added`）；`Totals: + 4, ~ 0, - 0, → 0`；`Change 'add-eink-error-markers-dec11' archived as '2026-12-12-add-eink-error-markers-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 6 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-add-eink-error-markers-dec11：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 新建 capability Purpose 核对：不适用（只改既有 `harness` / `settings` / `ui-design-system`，无新建 living spec）。
