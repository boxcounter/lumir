# Proposal: 阻止内容 pane 的越界滚动穿透到壳层，modeline 恒贴视口底

- Change ID: `fix-editor-overscroll-shell-nov30`
- 日期: 2026-11-30
- 角色: Alex Lee（评审 / 裁决），AI agent（起草）

> 节点 1（提案评审）：**通过**。Alex 原话「四项都按推荐」（2026-11-30），批准本提案全部四项裁决；
> 逐项记录见文末「节点 1：裁决记录」。批准后本 change 只做了只读测量与验收准备，未改
> `src/style.css` 或任何产品行为。

## Why

在内容 pane 里把文档滚到底后继续滚动（触控板惯性 / 滚轮），modeline 会被整体抬高；本次现场
截图量得位移 **66 CSS px**。若机制是可视视口回弹，表现为一次可见的竖向抖动；若机制是根真实溢出，
则是一个松手后不回位的持久位移。两者都违反同一条骨架不变量，区别留待测量（见下节）。modeline 是
常驻状态行（路径 / 大纲指示段 / 语法 · 行数 · 编码等），它被顶出视口时露出的是一片窗口底色，
因此这不是观感偏好问题，而是「壳层固定、只有内容滚动」的骨架不变量被破坏。

已核对的事实（均为仓内可复核的现状，不是推断）：

- **modeline 是普通网格行，不是浮层、不是固定定位**：`.app-shell` 是 `display: grid`，
  `grid-template-rows` 为三行（标题栏 / `minmax(0, 1fr)` 主行 / modeline，`src/style.css:392-404`），
  `.modeline` 为 `grid-row: 3`、`height: var(--layout-modeline-h)`（`src/style.css:695-709`）。
  壳层不滚动时它恒贴视口底；它上移就说明位移发生在它之外。
- **壳层按声明是满高、根不应有可滚动溢出**：`html` / `body` / `#app` 均 `height: 100%`
  （`src/style.css:273-278`），`.app-shell` `height: 100%`（`:392-404`）。
- **最内层滚动器 → `.pane` → 根，三段都没有纵向 overscroll 阻断**：仓内 `overscroll` 声明只有三处，
  全部是横轴的 `overscroll-behavior-inline: contain`（`src/style.css:1606` 块级横滚容器、`:1900`
  宽表容器、`src/harness-panel.css:698` 同族），没有任何一处声明纵向阻断。`.cm-scroller` 在仓内没有
  overflow / overscroll 声明（横向 overflow 来自 CodeMirror 自带规则；滚动条分档把它归「原生 overlay
  豁免」档，见 `openspec/specs/ui-design-system/spec.md` 的「滚动条分档与滚动容器注册表」）。`.pane` 是
  `overflow: auto`（`src/style.css:1221-1225`），同一白名单里的注记是「备而不用：编辑器撑满高度时
  实际不滚动」。
- **WKWebView 的橡皮筋在本仓是已观测现象**：`src/harness-scroll-lock.ts:46` 明确按「macOS 橡皮筋
  把 `scrollTop` 拉过上限（或拉到负）」处理读数。因此「回弹位移」与「根真实溢出」是两种可能机制，
  本提案不预设是哪一种。
- **既有规格不覆盖这条边界**：`ui-design-system` 的「应用骨架布局」只定义骨架几何与信息落位，
  未规定壳层不滚动、也未规定越界滚动的阻断点；`editor-live-preview` 与 `ui-design-system` 的
  滚动条条款只管滚动条形态与档位，不管滚动链的传播。

### 待测事实（本 change 不假设，先测量）

- 位移的机制到底是 ①**根真实溢出**（`document.scrollingElement.scrollHeight > clientHeight`、
  `scrollY` 真的变化），还是 ②**WKWebView 可视视口回弹**（根无溢出，可视视口被拉动），
  或是 ③内层元素自身的位移 / 变换。三者的修法不同。
- WKWebView 对非根滚动容器上 `overscroll-behavior` 的实际执行情况（当前 WebKit 构建的实测行为，
  不是规范推断）。仓内已有引擎读数口径：`src/style.css:1525` 记 WebKit 26.5 / chromium 151；
  `tests/visual/README.md` 钉 chromium `151.0.7922.34`。
- 66 CSS px 的取数口径（截图设备像素 ÷ `devicePixelRatio`；2x 屏上对应 132 设备像素）。

## What Changes

1. **新增规格条款**（`ui-design-system`）：壳层（`html` / `body` / `#app` / `.app-shell`）不参与滚动，
   `window.scrollY` 恒为 0、根无真实溢出；modeline 底缘恒贴视口底（偏差 ≤ 1 CSS px）；内容 pane 的
   越界滚动在「最内层滚动器 → pane → 根」链上被阻断，阻断点与链条逐容器核对、不留绕过路径；
   阻断不得改变内层滚动、横向滚动、浮层与三主题下的几何；Chromium 结构断言不得充当 WKWebView
   回弹行为的证据。条款与场景见 `specs/ui-design-system/spec.md`。
2. **实现前置：根因测量**（列入 `tasks.md` 第 1 组，实现动代码之前完成）：在真实 WKWebView 里逐元素
   读 `scrollTop` / `scrollHeight` / `clientHeight` / `getBoundingClientRect()` 与计算样式，并在
   静止、正常滚动、到底继续滚、到顶继续滚、松手回落五个时点采样，据此把现象归入上面三种机制之一。
   测量结论决定阻断点与是否需要先修布局；**不允许跳过测量直接套一层 `overscroll-behavior`**。
3. **实现方式（推荐，待测量确认后定稿）**：保留内层滚动手感，在 pane / 编辑器边界声明越界阻断
   （`.pane` 的 `overscroll-behavior`，必要时补 `.cm-scroller`），使越界量在到达根滚动器之前被消费；
   若测量结论是根真实溢出，则先修布局让根无溢出，阻断声明照旧补齐（两者不互相替代）。
   **不使用** `position: fixed` 承载 modeline、**不使用**根 / 壳的全局 `overflow: hidden`、
   **不使用**过渡 / 动画掩盖位移。
4. **验证双轨**：Chromium（Playwright）结构场景断言声明值与几何不变量；WKWebView 真机场景用真实
   滚轮 / 触控板在边界继续滚动，断言 modeline 几何不变且完整落在视口内。两轨各自出读数，互不替代。

## 方案与取舍

| 方案 | 结论 | 理由 |
|---|---|---|
| 在 pane / 编辑器边界阻断越界传播（推荐） | 采纳为方向 | 保留 `.cm-scroller` 的原生惯性手感；不动布局层级；阻断点在最靠近手势的父级，链上其它容器保持现状 |
| `position: fixed` 承载 modeline | 否决 | modeline 是大纲浮层的定位块、也是网格几何的一部分；改固定定位会把它从网格行里摘出去，影响浮层定位与全部整页基线，且掩盖了「壳在动」这个真问题 |
| 根 / `.app-shell` 加 `overflow: hidden` | 否决 | 全局裁切会一并吃掉本应溢出的表面（浮层、菜单、tooltip 的溢出语义），并把「根被滚动」的成因藏起来 |
| 用动画 / 过渡把位移抹平 | 否决 | 掩盖位移而不是消除位移；回弹仍会发生，只是变得难以观察与断言 |
| 关闭内层惯性 / 改成整页滚动 | 否决 | 手感退化，且把内容滚动搬到根上，正好制造我们要消除的形态 |

## Non-goals

- 不改 modeline 的内容、排版、高度（25px）、字号与右段信息；不把它移出 `.app-shell` 网格。
- 不改滚动条分档：`.cm-scroller` 仍是「原生 overlay 豁免」档，`.pane` 的档位不变；本 change 的
  `overscroll-behavior` 声明不是 `scrollbar-width` / `::-webkit-scrollbar` 声明。
- 不抑制编辑器自身的滚动惯性、不做滚动吸附或分页，不加「回顶」按钮、不加到底提示。
- 不修图片异步加载引起的文档高度变化、不修 harness transcript 的跟随滚动逻辑。
- 不改三主题的色值 / 阴影 / 圆角；不新增 token。
- 不引入兼容层或配置开关：本 change 没有任何「旧行为保留」的消费者。
- 不打包、不发布。

## Impact

- 影响的 specs：`ui-design-system`（新增一条 requirement，见 delta）。
- 影响的代码 / 系统：`src/style.css` 的壳层与滚动容器声明（`.pane`，可能含 `.cm-scroller`）；
  `tests/visual/scenes/` 新增结构场景；`scripts/acceptance/scenarios/` 新增或扩展真机场景。
  不涉及 Rust 侧、不涉及 IPC、不新增配置键。
- 关联约束：
  - 滚动条注册表（`tests/unit/scrollbar-registry.test.ts`）不是本 change 的判据面，但改 `overflow`
    相关声明后必须重跑，确认三档声明未被误改。
  - 动过 `src/style.css` 后按 `AGENTS.md` 门禁节本地跑 `scripts/gate.sh visual`；整页像素基线若变化
    属人肉裁决点（[tests/visual/README.md](../../../tests/visual/README.md)），先给 Alex 过目。
  - `REVIEW.md`『新增 / 修改 overflow 容器没先定档』条：本 change 不新增容器，但改动 `overflow`
    邻近语义，实现时须逐容器核对右缘 12px 内是否有常驻可交互件，并按核对结果决定是否需要配套留白。
  - 真机测量与验收窗口：**2026-11-30 11:32–13:25**（本地时间）。超窗未完成则重新向 Alex 申报时段，
    不得挪用用户真实 vault（只读）。

## 验证分工（Chromium 结构断言 vs WKWebView 真机）

- **Chromium 能判的**：`scrollbar-registry` 与计算样式（链上各容器的 `overscroll-behavior-x/y` 计算值）、
  根的 `scrollHeight === clientHeight`、`window.scrollY === 0`、modeline `getBoundingClientRect().bottom`
  与 `innerHeight` 的偏差、以及「内层仍能滚」（`.cm-scroller` 的 `scrollTop` 随滚动变化、块级横滚容器
  `scrollLeft` 变化）。这些都是必要判据，但只证明声明与几何不变量。
- **Chromium 不能判的**：WKWebView 的可视视口回弹 / 橡皮筋。`tests/visual` 的判据面是结构、计算属性与
  像素，没有「可视视口是否被拉动」的读数通道，本仓也没有在 Chromium 上判定该行为的先例；因此
  **Chromium 绿不得写成「回弹已修」**，也不得拿它替代真机读数。
- **真机判据**：WKWebView 下真实滚轮 / 触控板在上下边界继续滚动，读数取 modeline 的 AX 几何
  （`geom` 的 `record` / `unchangedSince`，见 `scripts/acceptance/README.md` 的 `geom` 条）——位移即判红；
  同时要求该几何完整落在视口内。验收套件没有 `scrollTop` 读数通道（`do: scroll` 只能证明滚动链路通），
  所以「根未滚动」这一半在真机侧只能由 modeline 几何 + 截图证据间接判，直接读数归 Chromium 与
  tasks 1 的测量探针。
- **测量通道的退路**：若 modeline 在 AX 里没有 bbox，则按 `scripts/acceptance/lib/ime-driver.mjs` /
  `vault-open-driver.mjs` 的先例加一个仅在验收 dev server 注入的页面侧探针（不改产品代码路径），
  用它输出几何读数；不得因为「读不到」就把判据降级成截图目测。

## 测量与验收准备（已就绪，未采真机读数）

节点 1 批准后只做了只读测量与验收准备，未改 `src/style.css` 或任何产品行为：

- **采集器**：`scripts/acceptance/lib/scroll-probe.mjs` 的 `collectScrollProbe(chain)` 在页面内只读
  root / body / `#app` / `.app-shell` / `.modeline` / `.pane-editor` / `.editor-pane-row` /
  `.editor-pane` / `.cm-editor` / `.cm-scroller` / `.cm-content` / 文件树 / 全部 `.pane` 的
  `scrollTop` / `scrollHeight` / `clientHeight` / `scrollWidth` / `clientWidth` / rect，以及
  `overflow` / `overscroll-behavior` 计算值。Node 侧 `summarizeScrollProbe` 把一串时序折成
  root-overflow / shell-displacement / viewport-rubber-band / drift-unclassified / no-displacement
  五档**提示**；缺必需元素一律 `inconclusive-missing-elements`，MUST NOT 把「读不到」当 0 漂移。
- **注入与取数**：`scripts/acceptance/driver/scroll-probe-driver.mjs` 页面侧轮询请求、回传只读采样；
  请求/回传协议（超时、单待采样互斥、id 失配、页面侧报错）在
  `scripts/acceptance/lib/scroll-probe-server.mjs`，有独立单测。`vite.config.ts` 以
  `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_SCROLL_PROBE=1` 双门控 mount 端点
  （普通 dev 与生产构建都没有端点）。`scripts/acceptance/probe-scroll-boundary.mjs` 提供
  `--label` / `--samples` / `--duration-ms` / `--interval-ms` / `--analyze`，证据落**主仓**
  `.local/probes/editor-overscroll-shell-nov30/`（worktree 清理后仍可复核）。
- **验收场景**：`scripts/acceptance/scenarios/891-shell-overscroll-boundary-nov30.md`
  （`item: 891`，`tier: full`）以 modeline 右段「栏宽」入口钮为几何锚点，覆盖单 / 双 pane、
  长短文档、默认宽与 900px 两档窗口、上下越界；`scripts/acceptance/COVERAGE.md` 已由生成器重算。
  **已真机跑过两次**（2026-11-30：未修版本 PASS、修复后 PASS）；首跑确认锚点 bbox 可读，但该 bbox
  对合成层回弹是盲的——回弹判据是手势保持期像素，见下节。
- **已跑的校验（准备阶段）**：`node --test scripts/acceptance/lib/scroll-probe.test.mjs` 12/12 PASS
  （五档归因的区分度、缺元素不当 0）；`node --test scripts/acceptance/lib/scroll-probe-server.test.mjs`
  10/10 PASS（含 `POST /result` 必须回 204、否则页面侧 fetch 永久悬挂的回归——协议抽出时抓到并
  修掉）；`bash scripts/acceptance/check-suite.sh` 355/355 PASS；
  `node scripts/acceptance/run.mjs --check` PASS（314 个场景）；
  `node scripts/acceptance/coverage.mjs --check` PASS；`LUMIR_ACCEPTANCE_PORT=1430
  LUMIR_ACCEPTANCE_SCROLL_PROBE=1 pnpm exec vite build` 退出码 0（config 与插件工厂可加载）。
  结构视觉 `shell-scroll-boundary-nov30.spec.ts` **4 passed**（`expect.soft` + 断言 ID）；**逐断言**
  反向必红 A1…D6（含「rest 之后才移位」的时序 mutation）的红绿原卷在
  `.local/probes/editor-overscroll-shell-nov30/reverse-red/`。上述只是准备与机器判据读数；真机结果
  与范围见下节。

窗口内的测量命令（app 由验收 runner 起，探针才能注入；`--keep-app` 让 app 留在场供人工注入滚轮）：

```bash
# 终端 A：起验收实例并保留（场景判定不影响 app 留场）
LUMIR_ACCEPTANCE_SCROLL_PROBE=1 node scripts/acceptance/run.mjs 891 --keep-app

# 终端 B：分时点采样（滚轮由 KimiCU / cgevent-click.swift mode 8 在 A 的窗口内注入）
node scripts/acceptance/probe-scroll-boundary.mjs --label rest --wait-timeout-ms 60000
node scripts/acceptance/probe-scroll-boundary.mjs --label normal --duration-ms 2000 --interval-ms 40
node scripts/acceptance/probe-scroll-boundary.mjs --label overscroll --duration-ms 3000 --interval-ms 40
node scripts/acceptance/probe-scroll-boundary.mjs --label release --duration-ms 1500 --interval-ms 40
node scripts/acceptance/probe-scroll-boundary.mjs --analyze .local/probes/editor-overscroll-shell-nov30/<readings>.json
```

## 真机测量结论（2026-11-30，窗口内）

- **机制 = WKWebView 合成层回弹，不是根真实溢出**。连续滚动手势（mode 9）保持期间，modeline 灰带
  从 1632–1679 移到 1506–1553（设备像素，dpr 2）＝ **63 CSS px**；**静止态**探针读数（保持期只留了
  像素，未采 DOM JSON）：根 `scrollHeight − clientHeight = 0`、`scrollTop` / `window.scrollY` /
  `visualViewport.offsetTop` 全 0，modeline rect `top=775 / bottom=800`（视口 800）不变。结论由
  「静止根无溢出 + 保持期整层像素位移 + DOM/AX 对该位移盲」三者组合得出，不把静止读数写成与
  hold 同刻采集。
- **DOM 与 AX 几何对合成层位移是盲的**：同一现场下 `getBoundingClientRect` 与 891 的 `geom`
  基线 `@1693,1324 90×41` 逐值不变；未修版本上 891 **PASS**。因此 891 的 `geom` 只能守
  「AX 可见的几何」，回弹是否消除必须由**手势保持期的像素读数**判（探针与截图口径见
  `.local/probes/editor-overscroll-shell-nov30/readings.md`）。
- **修复落点**：`.pane` 与 `.editor-pane .cm-scroller` 声明 `overscroll-behavior: contain`，把越界量
  消费在编辑器 / pane 边界；不改根布局、不用 fixed / 全局 hidden / 动画。
- **修复后复测**：同一手势（向下与向上各一次）rest / hold / after 三态 modeline 灰带恒为
  **1632–1679**（位移 0）；`.pane` 与两个 `.cm-scroller` 的计算值均为 `contain`；正常滚动仍把右 pane
  的 `scrollTop` 从 2665 拉到 0；891 复跑 **PASS**（39.8s）。证据
  `.local/probes/editor-overscroll-shell-nov30/`（`pre-fix/`、`post-fix/`、`readings.md`、
  `reverse-red/`）与 `.local/acceptance/2026-11-30/891-shell-overscroll-boundary-nov30-{unfixed,fixed}/`。
- **原生覆盖范围（不夸大）**：手势保持期像素只覆盖 **900×800、双文档 pane、light 主题、向下与向上
  越界**；891 的 AX 几何覆盖单 / 双 pane、长短文、1200 / 900 两档宽（light）。**未验**：单 pane 与
  doc+harness 的保持期像素、harness transcript / composer 越界与跟随状态、三主题像素、侧栏越界、
  浮层内滚动、最小宽度到工作区逐档、宽表横滚、双 pane 左侧与双 pane 向上。这些组合列在 tasks 2.4
  与节点 2，不得读成已验。



Alex 于 2026-11-30 原话「**四项都按推荐**」，批准本提案全部四项：

1. 新增「壳层不滚动 + modeline 贴底 + 边界阻断」的规格条款（delta 落在 `ui-design-system`）。
2. 把根因测量作为实现前置；允许测量结论在「边界阻断」与「先修根溢出」之间选择实现路径，
   两者都在本条合同内，不构成 scope 变化。
3. 实现采用「保留内层滚动手感、在 pane / 编辑器边界阻断」的方向；不用 `position: fixed`、
   不用根 / 壳的全局 `overflow: hidden`、不用过渡或动画掩盖位移。
4. 真机测量与验收占用 **2026-11-30 11:32–13:25**（本地）的机器窗口。

批准后本 change 的进展仅限只读测量 / 验收准备（见下节），未进入实现、未改 `src/style.css`
或任何产品行为。若测量发现必须采用 Non-goals 已否决的手段（例如只有 `position: fixed` 才能
达成），实现停下、带读数回报 Alex，由 Alex 重新裁决（`AGENTS.md` 影响面升级线）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：`a780bb6c` | `src/style.css` 的 `.pane, .editor-pane .cm-scroller { overscroll-behavior: contain; }`；tip 见提交流水 |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是 | 静态单测 14/14（`shell-scroll-boundary.test.ts` + `scrollbar-registry.test.ts`）；结构视觉 `shell-scroll-boundary-nov30.spec.ts` **4 passed**（`expect.soft` + 断言 ID，端口 4283，`LUMIR_VISUAL_STRUCTURAL=1`）；**逐断言反向必红 A1…D6**（含 rest 之后才移位的时序 mutation）红绿原卷见 `.local/probes/editor-overscroll-shell-nov30/reverse-red/README.md`；`check-suite.sh` 355/355；`validate --all --strict` 39/39；`docs-check` PASS。集成批 `70a46648` 完整门禁 `GATE RESULT: 15/15 PASS（SKIP 0）`、退出码 0（2037 视觉 / 2231 单测），日志 `.local/reviews/integration-overscroll-nov30/`；未更新基线 |
| native PASS | 部分：手势像素仅 900×800 / 双文档 pane / light / 向下与向上；891 AX 几何单双 pane、长短文、1200+900 宽 | 891 修复后 **PASS**（39.8s）：`.local/acceptance/2026-11-30/891-shell-overscroll-boundary-nov30-fixed/status.txt`；手势保持期 rest/hold/after 灰带恒 1632–1679（修复前 1506–1553 = 63 CSS px）：`.local/probes/editor-overscroll-shell-nov30/{pre-fix,post-fix}/`。**未覆盖**：单 pane 与 doc+harness 保持期像素、harness transcript/composer 越界、三主题像素、侧栏、浮层内滚动、最小到工作区逐档、宽表横滚、双 pane 左侧/向上 |
| archived | 否：暂缓归档 | tasks 2.4 的未覆盖原生组合须补齐或写明放弃理由；归档队列已登记 |

归档前评审已齐：K3 对原实现与最终集成均 clean/merge、P1/P2/P3=0，集成 verdict 绑定 `b44a55f0`
（`.local/reviews/integration-overscroll-nov30/integration-verdict.md`）。归档仍缺 tasks 2.4 的未覆盖
组合补齐或明确放弃理由，以及 3.4 的既有滚动场景回扫；不得把当前「部分」原生证据写成全量 PASS。
归档包装器与 `--archived` 审计待解除该边界后执行。
