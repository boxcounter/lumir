# Proposal: 编辑器图片行「原文与图片并显」+ 图片的 ⌘⏎ 键盘查看

- Change ID: add-image-reveal-and-cmd-enter-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 节点 1：**通过**。Alex 2026-12-12 采纳 C + ⌘⏎ 合并立项（对两份讨论备忘的推荐：显露取 C「原文与图片并显」，`⌘⏎` 扩展既有「打开链接」命令）；探针后 Alex 2026-12-12 20:00「好，采纳推荐」：套在链接里的图片按**外层链接优先**（键鼠一致），并显 C 同样覆盖套在链接里的图片。批准范围为本 proposal 的 What Changes；实现取舍写在 [design.md](design.md)。探针读数：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-image-reveal-and-cmd-enter-dec12/probe.md`。

## Why

编辑器把图片引用整段替换成图片，不看光标位置（`src/preview/livePreview.ts` 的 Image 分支与 `![[…]]` 的嵌入分支）。光标用方向键或双击进入引用后，图片照旧显示、光标消失；这时键入会写进看不见的原文，改说明文字时屏幕上毫无变化。链接、分隔线、标题、公式、mermaid 图在光标进入时都显露原文，图片是唯一的例外。2026-09-18 否掉「图片显露」的理由是「点一下图片，图片就会消失」；`fix-editor-image-click-dec12` 把单击改成放大之后，单击不再移动光标，这条理由已不成立。

同时，编辑器里的图片只能用鼠标看大图。ADR 0010 第 4 条要求每个可激活元素都有键盘路径（编辑面靠 `⌘⏎`，[ADR 0010](../../../../docs/adr/0010-activatable-elements-principle.md)），上一个 change 把它登记成已知缺口。两件事改的是同一段代码，且「显露时图片仍在页面上」正是 `⌘⏎` 能复用已加载图像源的前提（规格禁止为放大再读一次字节），所以合并立项。

## What Changes

1. **原文与图片并显（显露 C）**：渲染成图片 widget 的引用（`![alt](path)`，含外部 `http(s)` 的占位终态；`![[file]]` 附件嵌入，含无解析器时的降级渲染），在选区与引用区间严格重叠时显露原文、图片保留：原文可见可编辑，同一个图片 widget 改挂在引用末尾，因为图片占满栏宽，它排在原文的下一行。端点不显露（与链接同口径）；探针证实 `↑` / `↓` 经过图片行只停在两端，所以纵向移动不跳动，`←` / `→` 走进内部才显露，跳动只有一行字高。改路径时图片当场跟着变。→ `editor-live-preview` 新增「图片引用的原文与图片并显」，MODIFIED「live preview 装饰层」的显露清单。
2. **套在链接里、强调里的图片同样并显**（强调一条是评审 r1 P2-1 补的）：链接显露原文时（光标进入 `[![徽章](b.svg)](https://…)`），链接里的图片保留，排在原文下一行（今天图片会整张消失）；复用第 1 条的同一份实现。
3. **`⌘⏎` 查看图片**：光标在图片引用的起点或内部、该图已渲染出终态 `<img>` 时，`⌘⏎`（既有命令 `link.follow`）打开这张图的放大遮罩，与单击同一个遮罩、同一图像源，不读第二次字节；加载中 / 失败 / 远程占位 / cell 里的源码形态按键无操作；组合期不打开。→ `attachment-display` 新增「编辑器图片的键盘查看（⌘⏎）」，MODIFIED「放大查看的字节来源与性能边界」（删掉「已知缺口」那句）与「图片单击放大查看（lightbox）」（双击进入源码后的显露口径改为并显）；`keymap-commands` MODIFIED「链接跟随」（链接先于图片、命令标签、「无操作」的条件）。
4. **套在链接里的图片外层链接优先**：光标在这类图片的任何位置按 `⌘⏎` 都跟随外层链接（`src/preview/links.ts` 向上找链接时不再在图片节点处停下），`⌥⏎` 同样按外层链接弹菜单；鼠标保持现状（单击弹链接菜单、`⌘`-点击打开链接，不开大图）。探针读数：鼠标今天就是外层优先，键盘取同一层后键鼠一致。→ `activatable-elements` MODIFIED「主动作与手势表」。
5. **表格全屏快照不混入原文**：光标停在 cell 里 `![[…]]` 的源码中打开全屏时，快照里只有图片、没有原文（显露的原文带标记类，克隆清理时摘掉）。
6. **命令名**：D632 由「打开链接 / Follow link」改为「打开链接 / 查看图片 / Follow link / view image」，键位查看面板随之显示；D302（`⌘⏎` 绑定来由）末尾补一句图片。都是改原条目文字，不取新号（D1170–D1172 原样留空）。
7. **登记表同步**：`tests/unit/activatable-registry.ts` 删掉「编辑器图片 `⌘⏎` 不激活」的特例理由，编辑器图片登记 `cmdEnter: 查看`；`tests/unit/replace-widget-registry.test.ts` 与人读版 `docs/specs/replace-widget-contracts.md` 里四条图片 widget 构造的显露策略由「恒渲染」改为「严格重叠即并显」。`docs/backlog.md`「图片行显露口径」条随本 change 删除。
8. **测试与真机场景**：新视觉场景 `tests/visual/scenes/image-reveal-dec12.spec.ts`（chromium + webkit-realua），失败测试先行、逐条反向必红；既有场景按新口径回扫；真机场景 `222h-editor-image-reveal-cmd-enter-dec12`（既有编号 222 + 字母后缀）只写不跑。

## Non-goals

- 不改提示类形态（附件未接线、嵌入目标不存在、笔记嵌入不支持、块引用不支持）：它们不是图片 widget，显露口径维持恒渲染。
- 不改鼠标在套链接图片上的行为（外层链接优先维持现状），不改普通图片的单击 / 双击手势。
- 不改表格 cell 里标准图片 `![](…)` 保持源码的既有边界。
- 不改放大遮罩本身（形态、缩放、关闭路径、焦点兜底）；不新增命令 id 与绑定（`⌘⏎` 是既有命令的扩展）。
- 不改 ADR 0010 的规则条文（`⌘⏎` 本就是原则，本 change 是落地）。只改现状表「编辑器正文 · 图片」一格的现状描述为落地后的事实（单击放大、双击 / 方向键进源码、`⌘⏎` 查看、套链接图片按外层链接），注明 Alex 2026-12-12 两次裁决（编排方 2026-12-12 指示）。
- 终点是否也算「在图片上」（光标停在图片引用之后按 `⌘⏎`）：本 change 取「起点算、终点不算」（与 wikilink 同口径），手感归 Alex dogfood。

## Impact

- specs：`editor-live-preview`（MODIFIED 2、ADDED 1；第 2 条 MODIFIED 是合并 master 后的「强调系祖先内的行内构造渲染不变量」——评审 r1 P2-1 编排方裁「强调显露时其中的图片并显」，原文「图片 widget 一并撤下」不改就新旧并存）、`attachment-display`（MODIFIED 2、ADDED 1）、`activatable-elements`（MODIFIED 1）、`keymap-commands`（MODIFIED 1）。MODIFIED 块均整块复制现行正文后增改。`keymap-commands` 那一条超出最初任务单的 delta 清单，编排方 2026-12-12 接受：`⌘⏎` 的命令就定义在「链接跟随——⌘⏎ 与 ⌘-Click 同一命令」里，原文写着「光标不在链接上时同样无操作」、判定只认链接，不改就与「⌘⏎ 查看图片」新旧并存（REVIEW.md「设定类现状断言只读了一句」条：一句过时旧话就是下一次误引用的入口）。
- docs：`docs/adr/0010-activatable-elements-principle.md` 现状表一格（只改现状列，不动规则条文）。
- code：`src/preview/livePreview.ts`（Image 分支、链接分支、嵌入分支）、`src/preview/links.ts`、`src/preview/image-activation.ts`、`src/link-follow.ts`、`src/table-fullscreen.ts`（快照清理）、`src/copy-data.ts`。Rust 不动。
- docs：`文案-Copy.md`（D632 / D302）、`docs/specs/replace-widget-contracts.md`、`docs/backlog.md`（删一条）。
- tests：新视觉场景、`tests/visual/playwright.config.ts`（webkit-realua 名单）、两份登记表、受影响的既有场景回扫。
- 视觉：图片显露态是新像素（原文一行 + 图片下移）。候选截图由编排方 2026-12-12 依 Alex 授权（已裁方案的基线由编排方代过目）过目放行，新增两张 chromium 元素级基线 `tests/visual/baselines/image-reveal-dec12.spec.ts-snapshots/image-reveal-{standard,linked}-chromium-darwin.png`。
- 关联约束：ADR 0010 第 4 条；ADR 0003 §3（不改写文档）；ADR 0002 §6（文档打开与键入路径零新增工作：取图只在 `⌘⏎` 时扫描该引用附近的 DOM）；REVIEW.md「浮层 / 菜单关闭后交还焦点」（WebKit 必测）、「同一语义两处真源」（打开句柄只一份）、「设定类现状断言只读了一句」（旧表述同批清扫）、「文案改号只改了文案表」（本 change 不改号）。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `e6a9f945`；分支 `add-image-reveal-and-cmd-enter-dec12`） | 实现 `4fda41d7`、r1 返修 `da94abe6`、tip `e01f9446`（r1-delta clean 绑点） |
| released | 否：本批不打包 | 无 |
| machine PASS | 是（整档 visual 17/17） | `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`.local/missions/add-image-reveal-and-cmd-enter-dec12/28-gate-visual-r1.log`，`51f973a7`，3008 passed；`e01f9446` 只改 proposal / tasks 3 行）；quick 15/15（合 master 后） |
| native PASS | 是：222h / 222g / 12m 3/3 PASS（`e01f9446`）+ 首轮 222h + 6 回扫 7/7（`48c0e05e`） | `.local/acceptance/2026-12-12/image-reveal-r2/`（3 场景）；`.local/acceptance/2026-12-12/image-reveal/`（7 场景） |
| archived | 是（归档提交 `581b078f`；`--archived` PASS） | `--archived` PASS（6 条 MODIFIED / 138 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-12「采纳你的建议」（C + ⌘⏎ 合并立项）+「好，采纳推荐」（套链接图片外层链接优先、C 覆盖），记录于 proposal「节点 1」节。实现期 lead 代裁（`.local/reviews/dogfood-dec11/decision-log.md` 20:55 基线 / ADR 现状列、22:05 粗体里图片同样并显、22:50 改写另一会话 fix-emphasis-nested-inline-dec12 显露矩阵断言并 MODIFIED 其 living requirement）。
2. **独立 reviewer**：非作者 reviewer，r1 changes-requested（`.local/reviews/dogfood-dec11/review-image-reveal-r1.md`）→ r1-delta clean（`.local/reviews/dogfood-dec11/review-image-reveal-r1-delta.md`，绑 `e01f9446`）。
3. **tasks 完成**：tasks.md 全勾；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线 4 张候选 + 2 张像素基线，lead 依 Alex 授权代过目。
5. **规格对账（归档前读数）**：activatable-elements 1 条 MODIFIED、attachment-display 1 条 MODIFIED + 1 条 ADDED、editor-live-preview 1 条 MODIFIED + 1 条 ADDED、keymap-commands 1 条 MODIFIED；`validate --all --strict` PASS；`docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS（无静默丢段）；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

### 归档后 — 2026-12-13：

- 合并提交：`e6a9f945`（`git merge --no-ff`，分支基于 master `660ef916` + 2 条 ime 测试修复，无冲突）。
- 归档提交：`581b078f`（父提交 `dcad7e96`）；归档目录 `openspec/changes/archive/2026-12-13-add-image-reveal-and-cmd-enter-dec12/`，并入后的 living spec `openspec/specs/{activatable-elements,attachment-display,editor-live-preview,keymap-commands}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs add-image-reveal-and-cmd-enter-dec12`，exit 0）：`Task status: ✓ Complete`；`activatable-elements: update`（`~ 1`）、`attachment-display: update`（`+ 1 added`、`~ 2`）、`editor-live-preview: update`（`+ 1 added`、`~ 2`）、`keymap-commands: update`（`~ 1`）；`Totals: + 2, ~ 6, - 0, → 0`；`Change 'add-image-reveal-and-cmd-enter-dec12' archived as '2026-12-13-add-image-reveal-and-cmd-enter-dec12'`；`openspec-links: PASS（校验 772 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 7 篇 Markdown / 2 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-13-add-image-reveal-and-cmd-enter-dec12：6 条 MODIFIED，对比 138 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-13）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-13）。
- 新建 capability Purpose 核对：不适用（只改既有 `activatable-elements` / `attachment-display` / `editor-live-preview` / `keymap-commands`，无新建 living spec）。
