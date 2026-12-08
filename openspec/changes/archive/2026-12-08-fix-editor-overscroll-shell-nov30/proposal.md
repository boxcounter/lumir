# Proposal: 壳层滚动边界与 modeline 贴底（根层 none + 内层 contain）

- Change ID: `fix-editor-overscroll-shell-nov30`
- 日期: 2026-11-30
- 角色: Alex Lee（评审 / 裁决），AI agent（起草）

> 节点 1（提案评审）：**通过**。Alex 原话「四项都按推荐」（2026-11-30），批准本提案四项裁决；
> 逐项记录见文末「节点 1：裁决记录」。
>
> **实现状态（取代早先「只读准备 / 未实现」表述）**：内层 `contain` 实现（提交 `a780bb6c`，
> 已随 0.21.1 发布）在 0.21.1 真机复测**仍失败**；根层 `html, body { overscroll-behavior: none }`
> 已落在本分支实现中；提交 / 合并 / CI 以 git 历史与批次报告为准。旧「只 pane / scroller contain 已修复」的结论标
> **superseded**，失败史保留在「真机测量结论」节。原生证据目前为**部分**：light 零范围已由新探针
> 复核（红绿 + 负向守卫），eink / dark 零范围、窗口档与大纲 / 查找 / vault 切换等仍有缺口；
> 完整视觉门禁 15/15 PASS（启动早于评审后探针改动），最终 quick 13/13 PASS；K3 clean/merge，合并与 CI 全绿，0.21.2 已打包；归档暂缓。

## Why

在内容 pane 里把文档滚到底后继续滚动（触控板惯性 / 滚轮），modeline 会被整体抬高；精确读数为
**126 设备像素 = 63 CSS px**（dpr 2；早先 66 CSS px 为粗读，同一量级）。这是合成层把整页内容
上移，不是 modeline 自身布局位移；松手后回弹，但保持期间 modeline 下方露出窗口底色。modeline 是
常驻状态行（路径 / 大纲指示段 / 语法 · 行数 · 编码等），它被顶出视口即违反「壳层固定、只有内容
滚动」的骨架不变量，不是观感偏好问题。

已核对的事实（仓内可复核）：

- **modeline 是普通网格行，不是浮层、不是固定定位**：`.app-shell` 是 `display: grid`，
  `grid-template-rows` 为三行（标题栏 / `minmax(0, 1fr)` 主行 / modeline，`src/style.css:392-404`），
  `.modeline` 为 `grid-row: 3`、`height: var(--layout-modeline-h)`（`src/style.css:695-709`）。
  壳层不滚动时它恒贴视口底；它上移就说明位移发生在它之外。
- **壳层按声明是满高、根不应有可滚动溢出**：`html` / `body` / `#app` 均 `height: 100%`
  （`src/style.css:273-278`），`.app-shell` `height: 100%`（`:392-404`）。
- **最内层滚动器 → `.pane` → 根，修复前没有任何纵向 overscroll 阻断**：仓内 `overscroll` 声明只有
  横轴的 `overscroll-behavior-inline: contain`（`src/style.css:1622` 块级横滚容器、`:1916` 宽表容器、
  `src/harness-panel.css:698` 同族）。`.cm-scroller` 自身没有 overflow / overscroll 声明（横向
  overflow 来自 CodeMirror 自带规则；滚动条分档把它归「原生 overlay 豁免」档）。`.pane` 是
  `overflow: auto`（`src/style.css:1221-1225`）。这正是本 change 要补的两层：内层阻断与根层最后防线。
- **既有规格不覆盖这条边界**：`ui-design-system` 的「应用骨架布局」只定义骨架几何与信息落位，
  未规定壳层不滚动、未规定越界滚动的阻断点，也未规定「零滚动范围路径」由哪一层兜住。

### 根因（已坐实，supersedes 早先的待测清单）

2026-11-30 在 0.21.1 之后用**同一连续手势**（`lib/cgevent-click.swift` mode 9）做 A/B，结论：

- **短文档（`.cm-scroller` 与 `.pane` 都可滚动范围为 0）时，内层 `contain` 在事件路径上但没有可消费的滚动量**。
  40 条 wheel 快照（`scroll-probe-driver.mjs` 记录、`scroll-probe.mjs` 随快照回传）显示路径为
  `cm-content`（633/633）→ `cm-scroller`（`contain`，743/743）→ `.cm-editor` → `.editor-pane` →
  `.editor-pane-row` → `.pane`（`contain`，743/743）→ `.app-shell` → `#app` → `body` → `html`，
  **每级可滚动范围都是 0**；事件因此仍到达根。
- **根 `overscroll-behavior: auto` 时，合成层把整页上移 126 设备像素（63 CSS px）**；三主题短文都
  复现（`deltaPx=-126`）。这就是 0.21.1 仍失败的路径：它只有内层 `contain`，没有根层最后防线。
- **`html` / `body` 声明 `overscroll-behavior: none` 后，同一手势保持期 `deltaPx=0`**。根层 `none`
  是零范围路径上唯一还在起作用的阻断点。
- **长文档有滚动范围时，内层 `contain` 能阻止壳层**：同一 A/B 里 `.cm-scroller` 范围 1374、声明
  `contain`，根仍是 `auto`，像素 `deltaPx=0`（`.local/probes/overscroll-root/long-contain-analysis.json`）。
  这解释了早先「修完就 0」的读数为何只对有范围的路径成立，不能外推到零范围路径。
- **机制是 WKWebView 合成层回弹，不是根真实溢出，也不是 eink / harness 特有**：静止态探针
  `root.scrollHeight − clientHeight = 0`、`scrollTop` / `window.scrollY` / `visualViewport.offsetTop`
  全 0，modeline rect `top=775 / bottom=800`（视口 800）不变；而保持期整层像素位移 126。DOM
  `getBoundingClientRect` 与 AX bbox 对该位移**是盲的**——同一现场逐值不变，891 场景在未修版本上
  也 PASS。因此 **DOM / AX 读数不能作回弹判据**，判据必须是手势保持期的窗口像素。

### 旧结论的失败史（保留，标 superseded）

- 首轮测量（2026-11-30 上午）量得 66 CSS px 量级的整页上移，判定为 WKWebView 合成层回弹。
- 首轮修复 `a780bb6c` 只在 `.pane` 与 `.editor-pane .cm-scroller` 声明 `overscroll-behavior:
  contain`；当时的「修复后复测」得到 `deltaPx=0`，但该次手势落在**有滚动范围**的路径上，
  零范围短文档没有被覆盖。这条结论因此被 0.21.1 真机复测推翻：**只内层 contain 不足**。
- 0.21.1 的 CSS 面（含 `a780bb6c` 的内层 `contain`、根仍 `auto`）在短文档零范围路径上复现 63 CSS px
  位移（本轮真实 WKWebView A/B 复测）；本轮 A/B 才把「根层最后防线」补上。旧读数与旧结论保留可追溯，
  但不得再作为「已修复」的依据。

## What Changes

1. **新增规格条款**（`ui-design-system`）：壳层（`html` / `body` / `#app` / `.app-shell`）不参与滚动，
   `window.scrollY` 恒为 0、根无真实溢出；modeline 底缘恒贴视口底（偏差 ≤ 1 CSS px）；内容 pane 的
   越界滚动在「最内层滚动容器 → pane → 根」链上被阻断。**任一滚动链——包括内层可滚动范围为 0 的
   短文档路径——最终 MUST 受根 `html` / `body` 的 `overscroll-behavior: none` 约束**；内层
   `contain` 是必要但不充分的附加防线，MUST NOT 以「内层已声明 contain」替代根层 `none`。
   条款与场景见 `specs/ui-design-system/spec.md`。
2. **实现**：`src/style.css` 在根层声明 `html, body { overscroll-behavior: none }`，并**保留**既有
   `.pane, .editor-pane .cm-scroller { overscroll-behavior: contain }`。内层 `contain` 负责有滚动范围
   时在手势附近消费越界量；根层 `none` 负责零范围路径与任何绕过内层的传播路径，是最后一道防线。
   不改布局、不改滚动链 DOM、不改内层滚动实现。
3. **不使用**：`position: fixed` 承载 modeline、根或 `.app-shell` 的 `overflow: hidden`、过渡 / 动画
   掩盖位移、关闭内层惯性或改成整页滚动。根层 `overscroll-behavior: none` 与 `overflow: hidden`
   不是一回事：前者只阻断越界滚动传播，不裁切内容、不改变可滚动范围、不影响浮层溢出。
4. **验证双轨**：Chromium（Playwright）结构场景断言声明值与几何不变量；WKWebView 真机用连续手势
   （mode 9）+ 手势保持期窗口截图判像素位移。两轨各自出读数，互不替代；**Chromium 绿不得写成
   「回弹已修」**，DOM / AX 几何也不得单独充当回弹判据。

## 方案与取舍

| 方案 | 结论 | 理由 |
|---|---|---|
| 根层 `html, body { overscroll-behavior: none }` + 保留内层 `contain` | 采纳 | 根层兜住零范围路径与任何绕过内层的传播；内层保留有范围时的手势附近消费，手感不变 |
| 只在 `.pane` / `.cm-scroller` 声明 `contain` | superseded：不足 | 零范围路径上内层在 wheel 路径里但没有可滚动量，事件仍到根；0.21.1 真机复现 63 CSS px |
| `position: fixed` 承载 modeline | 否决 | modeline 是大纲浮层的定位块、也是网格几何的一部分；改固定定位会把它从网格行里摘出去，影响浮层定位与全部整页基线，且掩盖了「壳在动」这个真问题 |
| 根 / `.app-shell` 加 `overflow: hidden` | 否决 | 全局裁切会一并吃掉本应溢出的表面（浮层、菜单、tooltip 的溢出语义），并把「根被滚动」的成因藏起来；它与 `overscroll-behavior: none` 语义不同，不能互相替代 |
| 用动画 / 过渡把位移抹平 | 否决 | 掩盖位移而不是消除位移；回弹仍会发生，只是变得难以观察与断言 |
| 关闭内层惯性 / 改成整页滚动 | 否决 | 手感退化，且把内容滚动搬到根上，正好制造我们要消除的形态 |

## Non-goals

- 不改 modeline 的内容、排版、高度（25px）、字号与右段信息；不把它移出 `.app-shell` 网格。
- 不改滚动条分档：`.cm-scroller` 仍是「原生 overlay 豁免」档，`.pane` 的档位不变；本 change 的
  `overscroll-behavior` 声明不是 `scrollbar-width` / `::-webkit-scrollbar` 声明。
- 不抑制编辑器自身的滚动惯性、不做滚动吸附或分页，不加「回顶」按钮、不加到底提示。
- 不修图片异步加载引起的文档高度变化、不修 harness transcript 的跟随滚动逻辑。
- 不改三主题的色值 / 阴影 / 圆角；不新增 token。
- 不引入兼容层或配置开关：本 change 没有任何「旧行为保留」的消费者；0.21.1 的旧内层实现不需要
  迁移或双写，直接由根层修正覆盖。
- 不打包、不发布。

## Impact

- 影响的 specs：`ui-design-system`（新增一条 requirement，见 delta）。
- 影响的代码 / 系统：`src/style.css` 的根层与滚动容器声明；`tests/unit/shell-scroll-boundary.test.ts`
  与 `tests/visual/scenes/shell-scroll-boundary-nov30.spec.ts` 补根层判据与 root-auto 红态；
  `scripts/acceptance/` 新增手势像素探针与 modeline 像素判据。不涉及 Rust 侧、不涉及 IPC、不新增配置键。
- 关联约束：
  - 滚动条注册表（`tests/unit/scrollbar-registry.test.ts`）不是本 change 的判据面，但改 `overflow`
    邻近声明后必须重跑，确认三档声明未被误改。
  - 动过 `src/style.css` 后按 `AGENTS.md` 门禁节本地跑 `scripts/gate.sh visual`；整页像素基线若变化
    属人肉裁决点（[tests/visual/README.md](../../../../tests/visual/README.md)），先给 Alex 过目。
  - `REVIEW.md`『新增 / 修改 overflow 容器没先定档』条：本 change 不新增容器，但改动 `overflow`
    邻近语义，实现时须逐容器核对右缘 12px 内是否有常驻可交互件，并按核对结果决定是否需要配套留白。
  - 真机测量与验收窗口：旧记录 **2026-11-30 11:32–13:25**（本地）已 superseded；根层 A/B 的截图与
    读数时间戳为 **2026-11-30T10:55–11:25Z**（本地 18:55–19:25），追加时段与申报口径以批次报告为准。
    不得挪用用户真实 vault（只读）；全部手势与 fixture 使用合成验收 vault。

## 验证分工（Chromium 结构断言 vs WKWebView 真机）

- **Chromium 能判的**：`scrollbar-registry` 与计算样式（`html` / `body` / `.pane` / `.cm-scroller` 的
  `overscroll-behavior-x/y` 计算值）、根的 `scrollHeight === clientHeight`、`window.scrollY === 0`、
  modeline `getBoundingClientRect().bottom` 与 `innerHeight` 的偏差、以及「内层仍能滚」（`.cm-scroller`
  的 `scrollTop` 随滚动变化、块级横滚容器 `scrollLeft` 变化）。这些都是必要判据，但只证明声明与几何
  不变量。`LUMIR_SHELL_MUTATE=root-auto` 把根计算值改回 `auto`，用于证明根层断言有区分度（只让
  A3 / A4 红）。
- **Chromium 不能判的**：WKWebView 的可视视口回弹 / 橡皮筋。`tests/visual` 的判据面是结构、计算属性
  与像素，没有「可视视口是否被拉动」的读数通道；DOM `getBoundingClientRect` 与 AX bbox 对该位移
  逐值不变（2026-11-30 实测，891 场景未修版本也 PASS）。因此 **Chromium 绿不得写成「回弹已修」**。
- **真机判据**：`node scripts/acceptance/probe-shell-rubber-band.mjs` 用 `mode 9` 连续手势，在
  `rest` / `hold` / `after` 三个时点截同一窗口，`lib/modeline-pixel-drift.swift` 比较静止图与保持图的
  modeline 上边界；像素位移 > 2 设备像素判红。`--base-url` / `--expect-target` /
  `--expect-boundary` 必填，按最后一个本次 wheel 事件断言目标与范围 / 边界；前置不成立退出码 2。
  退出码 `0` = 场景前置成立且稳定、`1` = 检到位移、`2` = 通道 / 前置 / 图片 / 参数无效；**退出码 2
  不是 PASS**，必须修前置后重跑。`geom` 的 AX 读数只守「AX 可见几何」，是必要但不充分条件。
- **wheel 路径只作辅助**：`scroll-probe-driver.mjs` 记录最近 40 条**白名单结构** wheel 事件（tag /
  role / 白名单结构 class token / 滚动量与 overflow / overscroll / position；不含 DOM id、文本、
  原始 SVG id 或任意 class），`scroll-probe.mjs` 的快照带 `wheelEvents`。它用于解释「事件到了哪一层、
  哪一层范围是 0」，不能替代像素判据；页面探针的 `no-displacement` 归因同样是 DOM 读数，保持期也
  可能判无位移，不得据此判绿。
- **测量通道的退路**：若 modeline 在某主题 / 尺寸下读不到可判边界，判据返回退出码 2 并如实记录，
  不得降级成截图目测或「没检到位移 = PASS」。

## 测量与验收准备（准备阶段已结束，工具保留）

- **根层 A/B 探针**：`scripts/acceptance/probe-shell-rubber-band.mjs`（真实 mode 9 连续手势 +
  rest / hold / after 窗口截图 + 像素判据）、`scripts/acceptance/lib/modeline-pixel-drift.swift`
  （静止图**只搜索窗底 320 设备像素**，用相距约 50 设备像素的 modeline 上下边界共同标定；保持图做
  上边界模板匹配。这样既避免 light 主题下窗口外框的强横线锁错，也避免把 Quick Open 等浮层的列表行
  误认为 modeline；图片尺寸不一致 / 找不到边界时退出 2）。命令行合同：`--base-url` /
  `--expect-target` / `--expect-boundary` 必填，按**最后一个本次 wheel 事件**断言目标与范围 / 边界；
  `hold.png` 必须完整落在 `holding` 相位内；`run.json` 记录相位与期望 / 实读。
- **滚动链读数**：`scripts/acceptance/lib/scroll-probe.mjs` 的 `collectScrollProbe(chain)` 在页面内
  只读 root / body / `#app` / `.app-shell` / `.modeline` / pane 链 / `.cm-scroller` 的滚动量与 rect、
  `overflow` / `overscroll-behavior` 计算值；`scroll-probe-driver.mjs` 回传 wheel 路径；
  `probe-scroll-boundary.mjs` 提供 `--label` / `--samples` / `--duration-ms` / `--interval-ms` /
  `--analyze`。端点由 `vite.config.ts` 在 `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_SCROLL_PROBE=1`
  双门控下注入，普通 dev 与生产构建都没有端点。
- **验收场景**：`scripts/acceptance/scenarios/891-shell-overscroll-boundary-nov30.md`
  （`item: 891`，`tier: full`）以 modeline 右段「栏宽」入口钮为几何锚点，覆盖单 / 双 pane、
  长短文档、1200px 与 900px 两档窗口、上下越界；`scripts/acceptance/COVERAGE.md` 已由生成器重算。
  该场景只守 AX 可见几何与内层滚动回归，**不承担回弹判据**。
- **已跑的机器校验（历史读数，非全量门禁）**：`scroll-probe` 归因单测 12/12、
  协议单测 10/10、`check-suite.sh` 355/355、`run.mjs --check` / `coverage.mjs --check`、
  门控下 `vite build` 退出 0。根层新增判据的绿基线与反向红态见下节。

## 真机测量结论（2026-11-30）

### 旧 A/B（superseded）：只证明了有滚动范围的路径

- 未修版本上 891 **PASS**（`geom` 基线 `@1693,1324 90×41` 逐值不变）；连续手势保持期 modeline 灰带
  从 1632–1679 移到 1506–1553（设备像素）＝ 63 CSS px。
- `a780bb6c` 之后同一手势读得灰带恒 1632–1679；但该次手势落在**有滚动范围**的路径上，零范围短文档
  未被覆盖。0.21.1 复测失败后，这条「修复后 0」的结论标 superseded，只能作为「内层 contain 对有范围
  路径有效」的证据。原卷：`.local/probes/editor-overscroll-shell-nov30/{pre-fix,post-fix}/`、
  `.local/acceptance/2026-11-30/891-shell-overscroll-boundary-nov30-{unfixed,fixed}/`。

### 新 A/B（根因坐实）：零范围路径必须由根层兜住

- **红**：根 `overscroll-behavior: auto`（等价 0.21.1 的 CSS 面：内层 `contain`、根 `auto`），
  eink / light / dark 短文档同一手势保持期 **`deltaPx=-126`**（63 CSS px）。light / dark 用
  `modeline-pixel-drift.swift` 的模板判据复判；三主题红态都成立。
- **绿**：`html, body { overscroll-behavior: none }` 后同一手势 `deltaPx=0`。
- **有范围时内层仍有效**：`.cm-scroller` 范围 1374、`contain`、根 `auto` 时 `deltaPx=0`，说明内层
  `contain` 不是无效，而是零范围路径缺少根层最后防线。
- **light 零范围新探针（复审后，2026-11-30）**：`review-zero-short-down`（1200×800 双 doc 左 pane
  foo 短文，`--expect-target cm-scroller --expect-boundary zero`）的 `run.json` 记录
  observedRange=0 / scrollTop=0、40 条本次 wheel；holding 后 6ms 开始截图、98ms 完成、ended 约
  4000ms 后；`deltaPx=0` / exit0。`review-zero-unfixed` 同路径根 `auto`：`deltaPx=-126` / exit1。
  `review-zero-wrong-boundary` 在 light 零范围场景上要求 `bottom`，触发前置守卫：exit2，目录无
  `analysis.json` / `run.json`。同一 label 的首次错误落点在长文范围 2277 被 zero 断言判 2，后被正确
  左 pane 证据覆盖，不单列独立证据。隐私核对：440 个 event path 元素无 id、无生成 class。
- 证据：`.local/probes/overscroll-root/`（`baseline-*`、`root-none-*`、`e2e-*`、`long-contain-*`、
  `native-*` 截图与 `*-analysis.json`；wheel 路径见 `readings-*.json` 的 `wheelEvents`）。
- **像素分析汇总**：`pixel-analysis-summary.json` 共 38 组；修复后全部 **exit 0 / delta 0**；红态只有
  `baseline`、`e2e-baseline`、`native-dark-unfixed-short-down`、`native-light-unfixed-short-down`，
  均 **exit 1 / delta -126**。该汇总不含 `final-guard-short-down` 作废标签，也不含复审后的
  `review-zero-*`；light 零范围已由新探针复核（见上），eink / dark 零范围与窗口档仍待重跑，
  不能把「全部 exit 0」读成判定面覆盖。

### 已有像素证据的组合（部分，逐组可复核）

- light 零范围（新探针）：见「新 A/B」的 `review-zero-short-down` / `-unfixed` / `-wrong-boundary`。
- 单 pane 长文：eink 长文正常滚动（`scrollTop` 到底、回 0）与上下越界。
- 分栏面：双 doc 左 / 右 pane 上下越界；doc + harness 左文档向下、composer 向下、空 transcript 上下、
  长 transcript（可滚动范围 1263；上滚到 0、下滚到上限，上下越界 delta0；第二轮流式上滚后范围
  2386，停止钮消失后 `native-streaming-after-end.png` 仍保持阅读位置与未读浮钮）。
- 其他滚动面：标题栏向下；Quick Open 列表（可滚动范围 1776）正常滚动与上下越界；宽表从最左列
  横滚到最右列（modeline delta0）。
- **文件树只有普通向下滚动**：`native-eink-filetree-down` 实测 `scrollTop` 120→900、范围 1561，
  未到底，**不是向下越界**。
- **对照（不是绿态也不是红态）**：根 `auto` 的 Quick Open（列表范围 1776）同样 `deltaPx=0`——该有
  可滚动列表路径未出现同类回弹，不能伪报红态，也不能据此判修复有效。
- **红态历史**：根 `auto` 的 `baseline` / `e2e-baseline` / `native-dark-unfixed-short-down` /
  `native-light-unfixed-short-down` 均 `deltaPx=-126`，保留为根因证据；`review-zero-unfixed` 已在
  light 零范围上复现 `-126` / exit1，eink / dark 零范围仍待重跑。

### 未验 / 作废 / 边界（不得读成全笛卡尔）

- **短文档零范围**：light 零范围已由新探针复核（`review-zero-short-down` exit0 / `-unfixed`
  exit1、-126 / `-wrong-boundary` exit2）；`final-guard-short-down` 仍作废（实际长文范围 2277、
  `scrollTop` 100→880），不得作为证据。**eink / dark 零范围、520 / 900 / 1440 窗口档、三主题下的
  其他 pane 组合仍未验**。
- **浮层**：spec 要求大纲 / 快速打开 / 查找 / vault 切换；目前只有 Quick Open，**大纲 / 查找 /
  vault 切换未验**。
- **文件树**：向下越界与向上越界均未验（向下只到 900，未到底）。
- 宽表只验从左到右的横向滚动与 modeline 稳定，未做横向越界手势。
- 全量滚动类既有场景回归（tasks 3.4）未执行：runner 起跑自检因用户已有安装版 Lumir 实例而拒绝，
  未关闭 / 注入安装版；手工覆盖不能冒充指定场景的全量 PASS。
- 上述是**部分证据**，不是规格判定面已覆盖，也不等于全笛卡尔矩阵；K3 已 clean/merge，合并与 CI 已完成。
  完整视觉门禁已终态 **`GATE RESULT: 15/15 PASS（SKIP 0）` exit 0**（visual-regression 1455s，日志
  `.local/probes/overscroll-root/gate-visual.log`，未更新基线）；最新 quick 亦终态
  **`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0**（日志 `.local/probes/overscroll-root/gate-quick-final.log`）。
  视觉门禁启动早于评审后的探针改动，视觉产品 / 场景未再改；机器 PASS 不等于原生全覆盖。

## 节点 1：裁决记录

Alex 于 2026-11-30 原话「**四项都按推荐**」，批准本提案全部四项：

1. 新增「壳层不滚动 + modeline 贴底 + 边界阻断」的规格条款（delta 落在 `ui-design-system`）。
2. 把根因测量作为实现前置；允许测量结论在「边界阻断」与「先修根溢出」之间选择实现路径，
   两者都在本条合同内，不构成 scope 变化。
3. 实现采用「保留内层滚动手感、在边界阻断」的方向；不用 `position: fixed`、
   不用根 / 壳的全局 `overflow: hidden`、不用过渡或动画掩盖位移。
4. 真机测量与验收占用 **2026-11-30 11:32–13:25**（本地）的机器窗口。

**根层追加（supersedes 只在内层阻断的落地方式）**：0.21.1 复测证明只在内层阻断不足。根层
`html, body { overscroll-behavior: none }` 仍在第 3 项「边界阻断、保留内层手感」的方向内，且不触碰
Non-goals 已否决的手段（不是 `position: fixed`、不是 `overflow: hidden`、不是动画），因此不构成
影响面升级；若后续发现只能采用已否决手段才能达成合同，实现停下、带读数回报 Alex。
旧窗口记录之外的真机时段见「Impact」的窗口说明。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。**本表不沿用旧 implemented commit，也不把
部分覆盖写成全量 PASS。**

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：本分支实现已就绪；具体 tip 以 git 历史为准 | `src/style.css` 新增 `html, body { overscroll-behavior: none; }`，保留 `.pane, .editor-pane .cm-scroller { overscroll-behavior: contain; }`；旧内层实现 `a780bb6c` 已被 0.21.1 真机复测判为不足（superseded），不作本行指针 |
| released | 是：0.21.2 | 版本提交 `1412459479231d947ff674aefd66f898c0d998bc`；release index `.local/releases/release-0.21.2/index.md`；`PACK RESULT: PASS`、`VERIFY RESULT: PASS`，sha256 `2d9a37e87b31ad4b220603156eb5f391fdc64c8f481cd42957085e30f6b6af29` |
| machine PASS | **是（实现合并机器判据；不等于归档放行）** | 完整视觉门禁 **`GATE RESULT: 15/15 PASS（SKIP 0）`**，exit 0，visual-regression 1455s，日志 `.local/probes/overscroll-root/gate-visual.log`；未更新基线。该门禁启动早于评审后的探针改动，视觉产品 / 场景未再改。评审后最新工作区 quick **`GATE RESULT: 13/13 PASS（SKIP 0）`**，exit 0，日志 `.local/probes/overscroll-root/gate-quick-final.log`；验收自测 359/359 PASS（`check-suite-review-fixes.log`）。K3 clean/merge 绑定 `6eea453e`，合并 `af7a3d4e`；功能与版本提交 CI 均 SUCCESS |
| native PASS | **是（编排方定的有限矩阵，全部行成立）** | **2026-12-08 dec08 矩阵**（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/overscroll-root/dec08/README.md`，像素判据 v2：单边界锁定 modeline 上边缘）：16 行 `deltaPx=0` / exit 0——eink / dark 零范围上下；light 520 / 900 / 1440 零范围与 1440 长文到底；dark 双 doc 左右到底；light doc+harness transcript（空态、range 0）；文件树真到底 / 到顶（范围 1771）；大纲（列表到自身底后继续）/ 查找条 / vault 切换浮层（补跑 4 行为 light 主题）；对照根 `auto` `deltaPx=-90` / exit 1。**3.4 回扫**：224 / 26 / 06 / 218 / 14 / 891 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-08-overscroll-sweep/`），119 / 28 首跑为测试 oracle 缺陷，修正后复跑 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-08-overscroll-sweep/r2-119-28/`）。**11-30 历史读数**：light 零范围、单 pane 长文、长 transcript 范围 1263、Quick Open 1776、宽表横滚、标题栏（旧判据；`final-guard-short-down` 作废） |
| archived | 是 | 归档提交 `0313018f`；`--archived` 2026-12-08 09:02 PASS（0 条 MODIFIED） |

**归档前（五要件）** — 2026-12-08：

1. **方案已批准**：节点 1 Alex 2026-11-30「四项都按推荐」；根层追加在第 3 项方向内（见上节），未用 Non-goals 否决的手段。
2. **独立 reviewer clean / merge**：实现（含根层）K3 clean / merge 绑 `6eea453e`，合并 `af7a3d4e`；本批只补证据与记录、
   不改产品代码；记录与证据归档评审 r1 hold（`.tower/comms/reviews/review-archive-fix-editor-overscroll-shell-nov30-r1.md`）
   返修后 r2 clean / archive-ready 绑 `63809bdc`（同目录 `-r2.md`），r2 的 P3 标签口径已随归档前一并改准。
3. **tasks**：全部勾选；1.7 未触发，2.4 的补跑与判据 v2、3.4 的 oracle 缺陷均就地写明。
4. **门禁与真机**：master `e2d049d1` quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-08-overscroll-sweep/gate-quick.log`）；
   本批未改视觉相关文件，像素层沿用 11-30 完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`；真机见上表 native 行。
5. **规格对账**：`node scripts/openspec-archive-check.mjs --change fix-editor-overscroll-shell-nov30` PASS（1 份 delta、0 条 MODIFIED）；
   `validate fix-editor-overscroll-shell-nov30 --strict` PASS；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)` exit 0（2026-12-08）；归档队列条目唯一（`docs/backlog.md`）。

**归档后**：归档提交 `0313018f`（2026-12-08）；包装器输出 `ui-design-system: update` / `+ 1 added` / `Totals: + 1, ~ 0, - 0, → 0` / `Specs updated successfully.`；
归档后修链 1 处（`proposal.md:125`：`../../../tests/visual/README.md → ../../../../tests/visual/README.md`），`openspec-links: PASS（校验 733 条相对链接，全部可达）`；
`--archived fix-editor-overscroll-shell-nov30` 09:02 输出 PASS（0 条 MODIFIED，对比 0 段）；归档后 `validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`。

旧实现的评审（K3 clean/merge、集成 verdict 绑定 `b44a55f0`，`.local/reviews/integration-overscroll-nov30/`）
只覆盖内层 `contain`，**不覆盖**根层修正；根层追加需要新的独立评审与门禁读数后才能归档。
归档包装器与 `--archived` 审计待上述边界解除后执行。
