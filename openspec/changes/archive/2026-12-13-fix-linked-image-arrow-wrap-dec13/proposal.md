# Proposal: 套在链接里的图片，外层链接的尾标贴在图片右下角外侧

- Change ID: fix-linked-image-arrow-wrap-dec13
- 日期: 2026-12-13
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 节点 1：**通过**。Alex 2026-12-13「修，请你安排。但先不要安排真机验证。」；两份候选外观（A 尾标贴图片右下角外侧、B 尾标叠在图片右上角内侧）对比后 Alex 2026-12-13 选 **A**（满栏宽大图让出尾标宽度）。同日 Alex 解除「先不安排真机」：真机场景照写、过 `--check`、不由本 change 跑（由 device-runner 统一安排）。候选截图与读数：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/baselines/fix-linked-image-arrow-wrap-dec13/candidates/README.md`。

## Why

README 徽章这类写法 `[![徽章](b.svg)](https://…)` 正常显示时，外层链接的 `↗︎` 尾标单独掉到图片下一行（Alex 2026-12-12 真机截图，`.local/acceptance/2026-12-12/image-reveal/alex-shots/01-普通图片并显态.jpeg`）。原因是两件事叠在一起：图片包装盒 `.cm-lp-image` 恒为 `width: 100%`（`src/preview/theme.ts`，图片宽度不变量 M182 的机制落点，与图片多宽无关），尾标是挂在链接末尾的另一个 widget，只能排进包装盒之后的新行框。探针读数（chromium 与真机同款 UA 的 WebKit 一致）：小徽章 88×20 图片底边 299 / 尾标顶边 319，中等 320×120 与满栏宽 672×134 同样掉行，每处多占约 25px。

## What Changes

1. **尾标画在图片旁边**：标准链接的显示内容**恰好**是一张标准图片时（显示文本区间与一个 `Image` 子节点首尾相同），渲染态下外层链接的尾标改由图片 widget 画在图片挂载盒的右下角外侧——尾标底边与图片底边对齐、左缘紧贴图片右缘，与图片同一行框；链接自己不再单独出尾标 widget。尾标字符、类别（`↗︎` / `→`）、`aria-hidden` 与正文链接的尾标同一份实现。图片加载中、远程图片的占位终态与读取失败的占位同样带尾标，跟在占位之后同一行。→ `editor-live-preview` MODIFIED「标准 Markdown 链接的形态分类与 live preview 渲染」。
2. **满栏宽的图让出尾标宽度**：带尾标的图片宽度 = min(固有宽, 栏宽 − 1em)，固有尺寸不确定的 = 栏宽 − 1em；1em 放得下尾标（0.8em 的一个字形加 2px）。仍只由固有尺寸与栏宽决定，首开与重开收敛到同一宽度，窗口变化时跟着栏宽走。窄图宽度不变。→ `attachment-display` MODIFIED「图片显示宽度的时序无关性」；`docs/specs/image-reading.md` §2 同步一句。
3. **显露态不变**：光标进入链接后，链接整条显露原文、图片排在原文下一行、不带尾标、宽度回到不套链接时，与修前逐值相同；进出显露态仍是同一个 `<img>`、不重读字节（尾标原地增删）。
4. **点击与读屏不变**：单击尾标或图片弹出外层链接的菜单，`⌘`-点击直接打开外层链接，与修前相同（尾标的命中范围从图片下一行移到图片右侧）；尾标照旧不进阅读顺序，图片 alt 不变。
5. **登记表与人读文档**：`tests/unit/replace-widget-registry.test.ts` 与 `docs/specs/replace-widget-contracts.md` 的 `image-local` / `image-remote` 两条补尾标与宽度口径、测试指针；`tests/unit/activatable-registry.ts` 编辑器图片一条的说明补一句。
6. **套链接图片的指针外观如实**（lead 2026-12-13 并入本 change：修前就有的偏差，违反 ADR 0010 第 1 条「外观如实」，无新裁决点；评审 r1 P2-1 后扩到全部形态，r1-delta P2-C 后扩到显露态）：外层链接可激活时，链接里的**任何**图片（图片恰好是全部显示内容、链接里还有文字、多张图、alt 为空等）的指针取链接的手形（按住 `⌃` 时退为 default），不再显示放大光标——单击弹链接菜单、`⌘`-点击打开链接，从不放大。外层链接不可激活（没有解析基准）时链接不拦截点击、单击照旧放大，保留放大光标。普查 `activatable-census` 的编辑器 fixture 加入一枚套外链的徽章与一条「文字 + 图片」的外链，`tests/unit/activatable-registry.ts` 为它新增一条登记（类别 ↗︎、手势同外链），编辑器图片一条的选择器排除它；修前普查判红「点击声明『查看』、实测『弹出链接菜单』」。→ 同一条 MODIFIED 补一句。
7. **测试与真机场景**：新视觉场景 `tests/visual/scenes/linked-image-arrow-dec13.spec.ts`（chromium + webkit-realua，失败测试先行、反向必红）；新增 chromium 元素级像素基线一张（lead 依 Alex 授权代过目放行）；一个真机场景 `222i` 覆盖小徽章与满栏宽两种形态，只写、过 `--check`、由 device-runner 跑。

## Non-goals

- 不改普通图片（不在链接里）的任何口径：宽度、挂载盒、引用钮、单击放大。
- 不改显示文本里除图片外还有文字、有多张图片、或图片被强调包着的链接：尾标仍挂在链接末尾（文字之后本就在同一行；多图 / 强调形态少见，留待需要时另立）。
- 不改 `![[…]]` 嵌入放在链接里的形态（它归 wikilink 词法层，不是标准 `Image` 节点）。
- 不改尾标的光标形状：尾标沿用正文链接尾标的口径，不另设手形。
- 不改显露态本身；渲染态比显露态矮约 25px（尾标不再占一行），光标进入时下方内容下移约 25px，与独立图片进入显露态的跳动相同——这是选 A 的已知代价，接受。

## Impact

- 影响的 specs：`editor-live-preview`（MODIFIED 1）、`attachment-display`（MODIFIED 1）。两块均整块复制现行正文后增改。
- 影响的代码：`src/preview/livePreview.ts`（链接分支、图片装饰入参）、`src/preview/attachments.ts`（`ImageWidget` 的尾标、几何缓存键、钉宽）、`src/preview/links.ts`（`soleImageOfLink`）、新 `src/preview/link-mark.ts`（尾标元素单一出处）、`src/preview/theme.ts`（尾标定位与让宽）。Rust 不动；无新文案（尾标字符沿用 D77 / D80 对应常量）。
- docs：`docs/specs/image-reading.md` §2、`docs/specs/replace-widget-contracts.md` 两行。
- tests：新视觉场景、`tests/visual/fixtures/activatable-census/editor.md` 与 `tests/visual/scenes/activatable-support.ts`（普查 fixture 加徽章、图片计数 1 → 2）、`tests/visual/playwright.config.ts`（webkit-realua 名单）、两份登记表、`tests/unit/image-widget.test.ts` 与 `tests/unit/bracket-link-shape.test.ts` 各补一条。
- 视觉：新增 `tests/visual/baselines/linked-image-arrow-dec13.spec.ts-snapshots/linked-image-arrow-rendered-chromium-darwin.png`（候选待 lead / Alex 过目后才 `--update`）；既有基线不变（既有基线里没有渲染态的套链接图片，并显态基线 `image-reveal-linked` 是显露态，不受影响——以整档 visual 读数为准）。
- 关联约束：M182 图片宽度不变量（宽度仍只由固有尺寸与栏宽决定，公式对带尾标的图片减 1em）；M187 会话内尺寸一致（带尾标的图片几何另记一键）；ADR 0003 §3（不改写文档）；REVIEW.md「同一语义两处真源」（尾标元素一处产出）、「设定类现状断言只读了一句」（`image-reading.md` 同批改准）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `860071c1`；分支 `fix-linked-image-arrow-wrap-dec13`） | 评审 r1-delta2 clean 绑 `3e8e3a05` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 整档 visual 在 `cab43727`（评审 r1-delta 返修 + 合入 master 后）：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`.local/missions/fix-linked-image-arrow-wrap-dec13/80-gate-visual.log`）；同 tip quick `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`78-gate-quick.log`） |
| native PASS | 是：222i PASS（`3e8e3a05`）+ 222h / 12m PASS（`35b800bc`） | `.local/acceptance/2026-12-13/badge-arrow-final2/`（222i）、`.local/acceptance/2026-12-13/badge-arrow-final/`（222h / 12m，其后 src 未变） |
| archived | 是（归档提交 `619f37e5`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 50 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-13「修，请你安排。但先不要安排真机验证。」+「A」（外观 A：套链接图片的 ↗ 尾标与图片同一行）+「可以跑真机了」，记录于 proposal「节点 1」节。实现期 lead 代裁（`.local/reviews/dogfood-dec11/decision-log.md` 2026-12-13 各行：09:45 基线与并入光标修复、12:25、17:40 两行、17:50 与 20:05 更正、19:50）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix（`.local/reviews/dogfood-dec11/review-badge-arrow-r1.md`）→ r1-delta needs-fix（`-r1-delta.md`）→ r1-delta2 clean（`-r1-delta2.md`，绑 `3e8e3a05`）。
3. **tasks 完成**：tasks.md 全勾（4.7 真机 222i + 222h/12m PASS、4.8 节点 2 记录已填）；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线 1 张像素基线，lead 依 Alex 选定的 A 代过目。
5. **规格对账（归档前读数）**：attachment-display 1 条 MODIFIED（图片显示宽度的时序无关性）、editor-live-preview 1 条 MODIFIED（标准 Markdown 链接的形态分类）；`validate --all --strict` PASS；`docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS（无静默丢段）；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

### 归档后 — 2026-12-13：

- 合并提交：`860071c1`（`git merge --no-ff`，分支基于 master `b0a84db3`，无冲突）。
- 归档提交：`619f37e5`（父提交 `860071c1`）；归档目录 `openspec/changes/archive/2026-12-13-fix-linked-image-arrow-wrap-dec13/`，并入后的 living spec `openspec/specs/{attachment-display,editor-live-preview}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-linked-image-arrow-wrap-dec13`，exit 0）：`Task status: ✓ Complete`；`attachment-display: update`（`~ 1 modified`）、`editor-live-preview: update`（`~ 1 modified`）；`Totals: + 0, ~ 2, - 0, → 0`；`Change 'fix-linked-image-arrow-wrap-dec13' archived as '2026-12-13-fix-linked-image-arrow-wrap-dec13'`；`openspec-links: PASS（校验 773 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 1 条相对链接）`（attachment-display 一条 `../../../docs/specs/image-reading.md` 标注「未修——规则不覆盖，留给链接门禁判」，链接门禁 `openspec-links: PASS`）。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-13-fix-linked-image-arrow-wrap-dec13：2 条 MODIFIED，对比 50 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-13）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-13）。
- 新建 capability Purpose 核对：不适用（只改既有 `attachment-display` / `editor-live-preview`，无新建 living spec）。
