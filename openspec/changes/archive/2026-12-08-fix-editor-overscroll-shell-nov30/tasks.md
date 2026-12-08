# Tasks: fix-editor-overscroll-shell-nov30

## 1. 实现前置：根因测量（不动产品行为）

- [x] 1.0 测量工具与验收场景（准备阶段历史记录，已结束）：`scripts/acceptance/lib/scroll-probe.mjs`
      （采集器 + 归因摘要）、`scripts/acceptance/lib/scroll-probe-server.mjs`（请求/回传协议）、
      `scripts/acceptance/driver/scroll-probe-driver.mjs`（页面驱动，含 wheel 路径记录）、
      `scripts/acceptance/probe-scroll-boundary.mjs`（CLI）、
      `scripts/acceptance/scenarios/891-shell-overscroll-boundary-nov30.md`（场景，tier full）。
      归因单测 12/12 + 协议单测 10/10 PASS，`check-suite.sh` 355/355 PASS，
      `run.mjs --check` / `coverage.mjs --check` PASS，env 门控下 `vite build` 退出 0。
      这些只是工具就绪，不构成回弹已验。
- [x] 1.1 已按窗口命令起真实 app 做测量（2026-11-30）：`LUMIR_ACCEPTANCE_SCROLL_PROBE=1
      node scripts/acceptance/run.mjs 891 --keep-app`（WKWebView；验收 vault `/tmp/lumir-m102-acceptance`）。
      未修版本上 891 **PASS**（证据 `.../891-shell-overscroll-boundary-nov30-unfixed/`），这次 PASS
      后来成为「AX 几何对合成层位移是盲的」的证据，不是修复成立的证据。
- [x] 1.2 已用探针 + 连续手势采样：手势 `lib/cgevent-click.swift` **mode 9**（began → changed ×45 →
      保持 5s → ended）；离散 mode 8 **不触发**该回弹，不能用于此判据。`cmScrollers` 已补为全部实例
      （双 pane 时不再只读左 pane）。wheel 路径由 `scroll-probe-driver.mjs` 记录最近 40 条白名单结构
      事件，随 `scroll-probe.mjs` 快照回传。
- [x] 1.3 位移口径已固定：窗口截图按设备像素（dpr 2）判 modeline 上边界；根 `auto` 时同一手势
      `restY=1644 → holdY=1518`，**126 设备像素 = 63 CSS px**（早先全屏截图粗读 66 CSS px，同量级）。
      light / dark 用 `lib/modeline-pixel-drift.swift` 的模板判据（静止图上下边界标定 + 保持图模板
      匹配），避免窗口外框强横线造成假绿。
- [x] 1.4 时点已采：`rest` / `hold` / `after` 三态窗口截图，外加正常滚动（mode 8）与向上越界；证据在
      `.local/probes/overscroll-root/`（`native-*`、`baseline-*`、`root-none-*`、`long-contain-*`）。
- [x] 1.5 归因结论：**②合成层回弹**，并补上零范围路径的根因。**静止态**探针：`root.scrollHeight −
      clientHeight = 0`、`scrollTop` / `scrollY` / `visualViewport.offsetTop` 全 0，modeline rect
      `top=775 / bottom=800` 不变；DOM rect 与 AX bbox 对合成层位移不可见。**根因追加**：短文档零范围
      时 wheel 路径 `cm-content`（633/633）→ `cm-scroller`（contain，743/743）→ `cm-editor` →
      `editor-pane` → `editor-pane-row` → `.pane`（contain，743/743）→ `.app-shell` → `#app` →
      `body` → `html` 每级范围都是 0，事件仍到根；根 `auto` 时 `deltaPx=-126`，根 `none` 后 0。
      长文档有范围时内层 `contain` 能挡住（`.cm-scroller` 范围 1374、根 `auto`、`deltaPx=0`）。
      因此早先「只内层 contain 已修复」的结论标 **superseded**。
- [x] 1.6 真机判据通道：modeline 栏宽入口钮的 AX bbox **可读**（`@1693,1324 90×41`），但它对回弹
      是盲的（未修版本 891 也 PASS）⇒ 回弹判据改走手势保持期像素；891 继续守 AX 可见几何与内层滚动，
      场景头已写明「不能单凭本场景宣称回弹已修」。
- [x] 1.7 若测量结论要求采用 Non-goals 已否决的手段（例如只有 `position: fixed` 能达到合同），
      或发现根因是另一处布局缺陷、修法会扩到本 change 之外：**停下**，带读数与选项上报 Alex，
      不自行扩 scope。
      —— **未触发**（2026-12-08 核对）：根层 `overscroll-behavior: none` + 内层 `contain` 即达合同，未用任何
      Non-goals 已否决的手段，也未发现需扩 scope 的其他布局缺陷（见 2.4 的 dec08 矩阵）。

## 2. 实现

- [x] 2.1 已按 1.5 的结论落两层阻断：`src/style.css` 根层新增
      `html, body { overscroll-behavior: none; }`，并**保留**既有
      `.pane, .editor-pane .cm-scroller { overscroll-behavior: contain; }`。根层是零范围路径与任何
      绕过内层或无内层容器落点（标题栏等）的最后防线；内层负责有滚动范围时在手势附近消费越界量。
      就地注释已同步为根层最后防线 + 实测 63 CSS px + 不用 fixed / 全局 hidden + 不是滚动条声明。
      评审后复跑确认根 `none` 已恢复；验收 dev 实例已关闭。提交 / 合并 / CI 以批次报告为准。
- [x] 2.2 不触发：1.5 判为合成层回弹、根无真实溢出，未改布局（`root.scrollHeight − clientHeight = 0`）；
      根层只加 `overscroll-behavior: none`，不是 `overflow: hidden`，不裁切、不改变可滚动范围。
- [x] 2.3 自检通过：`git diff` 无 `position: fixed` 承载 modeline、无根 / `.app-shell` 的
      `overflow: hidden`、无 `transition` / `animation` 掩盖位移；新增声明只有 `overscroll-behavior`。
- [x] 2.4 覆盖性核对（2026-12-08 补齐，见本项末尾「dec08 矩阵」；下文是 11-30 的部分覆盖原记录）：
      **新探针 light 零范围（已验，2026-11-30）**——`review-zero-short-down`（1200×800 双 doc
      左 pane foo 短文，`--expect-target cm-scroller --expect-boundary zero`）：`run.json`
      observedRange=0 / scrollTop=0、40 条本次 wheel，holding 后 6ms 开始截图、98ms 完成、
      ended 约 4000ms 后，`deltaPx=0` / exit0；`review-zero-unfixed` 同路径根 `auto`
      `deltaPx=-126` / exit1；`review-zero-wrong-boundary` 在 light 零范围场景上要求 `bottom`，
      触发前置守卫 exit2，且目录无 `analysis.json` / `run.json`。同一 label 的首次错误落点在长文范围 2277 被
      zero 断言判 2，后被正确左 pane 证据覆盖，不单列独立证据。隐私核对：440 个 event path 元素
      无 id、无生成 class。
      **已验（历史读数）**——长文档普通滚动与上下越界（eink 长文、双 doc 左 / 右 pane 上下）；
      doc+harness 左文档向下、composer 向下、空 transcript 上下、长 transcript 可滚动范围 1263
      （普通上滚到 0、下滚到上限，上下越界 delta0；第二轮流式上滚后范围 2386，停止钮消失后
      `native-streaming-after-end.png` 保持阅读位置与未读浮钮）；Quick Open 列表可滚动范围 1776
      （正常滚动与上下越界 delta0；根 `auto` 对照同样 delta0，非红态）；宽表最左列横滚到最右列
      （modeline delta0）；标题栏向下。**文件树只能记普通向下滚动**：`native-eink-filetree-down`
      实测 scrollTop 120→900、范围 1561，**未到底，不是向下越界**。
      **未验 / 作废**——`final-guard-short-down` 实际落在长文范围 2277、scrollTop 100→880，
      **标签作废**，不得作为短文档零范围证据；light 零范围已由新探针复核，但 **eink / dark 零范围、
      520 / 900 / 1440 窗口档、三主题下的其他 pane 组合仍未验**；文件树向下越界（未到底）与向上
      越界未验；浮层只有 Quick Open，**大纲 / 查找 / vault 切换未验**。结构视觉 = 单 pane、
      doc+harness、代码块横滚、根 `none` 计算值（A3 / A4）。891 的 AX 几何只守可见几何，不计入
      回弹覆盖。不追全笛卡尔矩阵。
      **dec08 矩阵（编排方定的有限矩阵，2026-12-08，master `4ce0684d` 起的验收 dev 实例，证据
      `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/overscroll-root/dec08/README.md`）**：12 行 exit 0、`deltaPx=0`——eink / dark 零范围上下（A1–A4）、light 520 / 900 / 1440
      零范围向下与 1440 长文到底继续向下（B1–B4）、dark 双 doc 左 / 右长文到底（C1–C2）、文件树真正到底继续向下与
      到顶继续向上（D1–D2，范围 1771，前置 bottom / top 均成立）；对照行把根改回 `auto` 得 `deltaPx=-90` / exit 1，
      判据有区分度。首轮另有 4 行 exit 2，是探针目标选错（不是前置不可建），按评审 r1 改正目标后补跑全部
      exit 0、`deltaPx=0`：C3 light doc+harness transcript（空态、range 0，target `lumir-hp-transcript`）、E1 大纲浮层
      （target `modeline`；手势先把大纲列表滚到它自己的底 996 / 996 再继续向下）、E2 查找条（手势落在查找条输入框本体，target `app-shell`）、E3 vault 切换浮层（target `app-shell`）；补跑 4 行均为 light 主题，「dark + 浮层」这格没有 exit 0 行。
      **最终 17 行：16 行 exit 0 + 对照 1 行 exit 1，0 行 exit 2。** **判据 v2**：原像素判据因 modeline 下边缘贴图像底边、
      上下边界对永远配不上，实际锁的是随整页移动的模板；按评审 r1 改为单边界锁定 modeline 上边缘，合成位移 ±20 / +40 / +107px
      精确测出、只动顶部元素时判 0；13 行旧读数离线重判后结论不变（12 行 0，对照仍 -90），旧判读文件保留。
      **方法学偏差**：委派会话没有屏幕录制权限，截图改走 computer use 能力的窗口截图（≤2048 宽缩放），细节见证据 README。
- [x] 2.5 滚动条分档不受影响：`scrollbar-registry.test.ts` 通过；新增单测断言两个消费者不持有
      `scrollbar-width` / `::-webkit-scrollbar`，新增声明只有 `overscroll-behavior`。

## 3. 验证

- [x] 3.1 新增 Chromium 结构场景（`tests/visual/scenes/shell-scroll-boundary-nov30.spec.ts`），断言：
      链上各容器的 `overscroll-behavior-x/y` 计算值符合合同（A1 / A2 内层 `contain`，A3 / A4 根
      `html` / `body` 的 `none`）；根 `scrollHeight === clientHeight`；modeline
      `getBoundingClientRect().bottom` 与 `innerHeight` 偏差 ≤ 1；壳矩形贴视口；在 `.cm-scroller`
      滚到底后继续投滚轮，上述不变量仍成立；内层仍能滚（`scrollTop` 变化）且块级横滚容器存在、可见、
      `scrollLeft` 仍可变化。
- [x] 3.2 3.1 的每条保留断言都有**独立红态**（结构视觉统一 `expect.soft` + 稳定 ID，同 test 内不短路）：
      A1 / A2 / D6 ← 删声明；**A3 / A4 ← `LUMIR_SHELL_MUTATE=root-auto`（页面注入
      `html, body { overscroll-behavior: auto !important }`，只让 A3 / A4 红，A1 / A2 与 B / C / D
      仍绿）**；B1 / B8 / C1 / C5 / D1 / D4 ← `#app { height:120vh }`；B2 ← modeline 常量移位；
      B3 / B4 ← `.app-shell { transform }`；B5 / B6 ← `.cm-content { display:none }`（B6 另有
      `.cm-scroller { overflow:visible }`）；B7 / C2 / C4 ← rest **之后**才移位（时序 mutation）；
      D3 ← 短文档 `min-height:2400px`；C3 ← 块级 `overflow: clip`。**setup 守卫**：D6a 非空 pane
      集合 ← `LUMIR_SHELL_MUTATE=empty-pane-set` 清空 `.pane` class；C3a 可见性 ←
      `.cm-lp-block-scroll { visibility:hidden }`（元素仍在 DOM）。删除了无独立反例的
      `window.scrollY === 0`（根 scrollable=0 时不可能非零）。逐条表与全部原卷：
      `.local/probes/editor-overscroll-shell-nov30/reverse-red/README.md` +
      `.local/probes/overscroll-root/reverse-red/README.md`（根层 A3 / A4 与 root-auto 红态）。
- [x] 3.3 真机验收场景：`scripts/acceptance/scenarios/891-shell-overscroll-boundary-nov30.md`
      （`item: 891`，tier full；`COVERAGE.md` 已由生成器重算）。**实际执行的子集**：
      单 pane / 1200 宽——长文向下、向上，短文向下、向上；双 pane / 1200 宽——右 pane 长文向下；
      双 pane / 900 宽——右 pane 长文向下。判据 = modeline 锚点的 AX 几何 `record` → `unchangedSince`
      不变，且 `geom` 判其完整落在视口内；fixed / unfixed 两支均 PASS。**该 PASS 只证明 AX 可见几何
      稳定，不证明回弹已修**（未修版本也 PASS）；回弹判据归 1.2–1.5 的像素通道。
      **未执行**：双 pane 向上、双 pane 短文、双 pane 左侧、单 pane 900 宽，以及完整笛卡尔矩阵——
      其中双 pane 左右 / 上下已由 2.4 的手势像素判据覆盖（不是本场景的 AX 子集）；891 的 AX 子集
      仍不构成矩阵覆盖，本项不得读成全矩阵已验。
- [x] 3.4 回扫既有滚动类场景，确认期望未被本 change 改坏：至少 `224-harness-scroll-lock`、
      `26-svg-scroll-stability`、`28-remember-reading-position`、`06-callout-and-width`、
      `218-harness-bubble-and-scrollbar`；改动涉及 pane 滚动时一并跑 `14-tabs` / `119-toast-anchor-pane`。
      **未执行**：runner 起跑自检检测到用户已有安装版 Lumir 实例而拒绝（退出码 2）；未关闭该实例、
      未注入安装版。手工覆盖的像素组合不能冒充这些指定场景的全量 PASS。
      —— **2026-12-08 已执行**（`--pause-installed` 通道，DSH 驱动）：master `4ce0684d` 上 224 / 26 / 06 / 218 / 14 / 891
      PASS；119 与 28 FAIL，均为**测试 oracle 缺陷**（119 断言旧空 pane 水印，空 pane 自 `make-no-tab-empty-workspace-nov28`
      起显示 tips；28 断言标题与正文同节点，AX 实为分节点），与本 change 无关；oracle 修正合并 `540f20f5`（评审 r2
      clean / merge）后在 master `e2d049d1` 复跑 119 PASS 8 / 28 PASS 18。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-08-overscroll-sweep/`（首跑）与
      `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-08-overscroll-sweep/r2-119-28/`（复跑）。
- [x] 3.5 本 change 的 OpenSpec 校验通过（退出 0）：`npx --yes @fission-ai/openspec@1.12.0 validate fix-editor-overscroll-shell-nov30 --strict`。旧记录「`validate --all --strict` 39/39」是改文档前的读数，本轮未复跑 `--all`，不得当作当前全量结论。
- [x] 3.6 聚焦档读数（由并行任务执行；本任务只改文档，未复跑）：聚焦单测 **5/5 PASS**
      （`tests/unit/shell-scroll-boundary.test.ts`，证据 `.local/probes/overscroll-root/reverse-red/unit-green.log`）；
      全量单测 **2232 passed**（同目录 `unit-all.log`）；结构视觉 **4 passed**
      （`shell-scroll-boundary-nov30.spec.ts`），`root-auto` mutation 只让 A3 / A4 红
      （`visual-root-auto.log`，1 failed / 3 passed）。未更新任何基线。
      **完整视觉门禁终态 `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0**，visual-regression 1455s，
      日志 `.local/probes/overscroll-root/gate-visual.log`；门禁启动早于评审后探针改动，视觉产品 /
      场景未再改。评审后最新工作区 quick **`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0**
      （`.local/probes/overscroll-root/gate-quick-final.log`），验收自测 359/359 PASS
      （`check-suite-review-fixes.log`）；机器判据通过不等于原生缺口关闭或归档放行。
- [x] 3.7 视觉基线：本批**未更新、未新增**任何基线；结构场景不写截图断言，整页像素层未动。
- [x] 3.8 证据落盘：根层 A/B 的截图、`*-analysis.json`、wheel 读数在
      `.local/probes/overscroll-root/`；旧内层实验在 `.local/probes/editor-overscroll-shell-nov30/`；
      891 的 `status.txt` 与截图在 `.local/acceptance/2026-11-30/`。均为主仓 `.local/`（git 外），
      不在 worktree 内。
- [x] 3.9 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released /
      machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算；
      **不沿用旧 commit `a780bb6c`，不把部分覆盖写成全量 PASS**。
- [x] 3.10 归档跟踪条目已更新（`docs/backlog.md` 归档跟踪队列的 `fix-editor-overscroll-shell-nov30` 条）：根 `none` 实现 `6eea453e`、合并
      `af7a3d4e`、K3 clean/merge、功能 CI 全 SUCCESS；0.21.2 版本提交 `14124594` 的 rust / perf / visual
      CI 全 SUCCESS，`PACK RESULT: PASS` / `VERIFY RESULT: PASS`，release index 与 sha256 已落
      `.local/releases/release-0.21.2/`。（以上为 11-30 读数。2026-12-08：2.4 dec08 矩阵与 3.4 回扫已补齐，条目已同步改写；本项完成不代表归档放行。）
