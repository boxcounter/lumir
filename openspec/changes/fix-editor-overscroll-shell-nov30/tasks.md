# Tasks: fix-editor-overscroll-shell-nov30

## 1. 实现前置：根因测量（不动产品行为）

- [x] 1.0 测量工具与验收场景草案已就绪（本 change 只做只读准备，未采真机读数）：
      `scripts/acceptance/lib/scroll-probe.mjs`（采集器 + 归因摘要）、
      `scripts/acceptance/lib/scroll-probe-server.mjs`（请求/回传协议）、
      `scripts/acceptance/driver/scroll-probe-driver.mjs`（页面驱动）、
      `scripts/acceptance/probe-scroll-boundary.mjs`（CLI）、
      `scripts/acceptance/scenarios/891-shell-overscroll-boundary-nov30.md`（场景草案，tier full）。
      归因单测 12/12 + 协议单测 10/10 PASS，`check-suite.sh` 355/355 PASS，
      `run.mjs --check` / `coverage.mjs --check` PASS，env 门控下 `vite build` 退出 0；
      **未起真机、未跑 Chromium 仪表**，不得据此声称回弹已验。
- [x] 1.1 已按窗口命令起真实 app 做测量（2026-11-30 11:36–11:38）：`LUMIR_ACCEPTANCE_SCROLL_PROBE=1
      node scripts/acceptance/run.mjs 891 --keep-app`（WKWebView；验收 vault `/tmp/lumir-m102-acceptance`）。
      未修版本上 891 **PASS**（证据 `.../891-shell-overscroll-boundary-nov30-unfixed/`）。
- [x] 1.2 已用探针 + 连续手势采样：探针 `--label pre-fix-rest`；手势
      `lib/cgevent-click.swift` **mode 9**（began → changed ×45 → 保持 5s → ended）——离散 mode 8 不触发
      回弹。探针读数为 DOM-only，回弹在它之外；像素读数见 1.3。`cmScrollers` 已补为全部实例
      （双 pane 时不再只读左 pane）。
- [x] 1.3 位移口径已固定：`screencapture -x` 3200×1800、dpr 2，modeline 灰带在 x=900 列的上沿 / 下沿
      逐帧量；静止 1632–1679、保持态 1506–1553 ⇒ **126 设备像素 = 63 CSS px**（原截图读数 66 CSS px
      同量级）。位移来自整页合成层平移，不等同于任何单个布局常量。
- [x] 1.4 五个时点已采（修复后）：`post-fix-rest` / `post-fix-normal`（mode 8 上滚，右 pane scrollTop
      2665→0）/ `post-fix-overscroll`（mode 9 保持期）/ `post-fix-release`；向上越界另有一组
      `up-{rest,hold,after}.png`。五段读数与截图在 `.local/probes/editor-overscroll-shell-nov30/post-fix/`。
- [x] 1.5 归因结论：**②可视视口 / 合成层回弹**。**静止态**探针（保持期只留了像素，未采 DOM JSON）：
      `root.scrollHeight − clientHeight = 0`、`scrollTop` / `scrollY` / `visualViewport.offsetTop` 全 0，
      modeline rect `top=775 / bottom=800` 不变；DOM rect 与 AX bbox 对合成层位移不可见。结论由
      「静止根无溢出 + 保持期整层像素位移 + DOM/AX 对该位移盲」组合得出，不把静止读数写成与 hold
      同刻采集。读数与截图落 `.local/probes/editor-overscroll-shell-nov30/`（`readings.md` +
      `pre-fix/` + `post-fix/`）。
- [x] 1.6 真机判据通道：modeline 栏宽入口钮的 AX bbox **可读**（`@1693,1324 90×41`），但它对回弹
      是盲的（未修版本 891 PASS）⇒ 回弹判据改走手势保持期像素；891 继续守 AX 可见几何与内层滚动，
      场景头已写明「不能单凭本场景宣称回弹已修」。
- [ ] 1.7 若测量结论要求采用 Non-goals 已否决的手段（例如只有 `position: fixed` 能达到合同），
      或发现根因是另一处布局缺陷、修法会扩到本 change 之外：**停下**，带读数与选项上报 Alex，
      不自行扩 scope。

## 2. 实现

- [x] 2.1 已按 1.5 的结论声明阻断：`src/style.css` 新增
      `.pane, .editor-pane .cm-scroller { overscroll-behavior: contain; }`，就地注释写明链条、实测
      63 CSS px 与「不是滚动条声明」；阻断点选最内层滚动器 + pane 边界，根与布局未动。
- [x] 2.2 不触发：1.5 判为合成层回弹、根无真实溢出，未改布局（`root.scrollHeight − clientHeight = 0`）。
- [x] 2.3 自检通过：`git diff` 无 `position: fixed` 承载 modeline、无根 / `.app-shell` 的
      `overflow: hidden`、无 `transition` / `animation` 掩盖位移。
- [ ] 2.4 覆盖性核对（**部分完成，未勾**）：已验——891 单 pane 长 / 短文、双 pane 右 pane 向下越界、
      1200 / 900 两档宽（AX 锚点，默认 light 主题）；手势保持期像素 = 900×800、双文档 pane、light、
      向下与向上；结构视觉 = 单 pane、doc+harness（仅壳层几何与所有 `.pane` 计算值）、一个代码块横滚。
      **未验**：单 pane 与 doc+harness 的手势保持期像素、harness transcript / composer 越界与跟随状态、
      三主题像素、侧栏越界、浮层内滚动、最小宽度到工作区逐档、宽表横滚、双 pane 左侧与双 pane 向上。
      已批准的 spec 判定面不缩窄；本条在补齐或由集成后验收前保持未勾。
- [x] 2.5 滚动条分档不受影响：`scrollbar-registry.test.ts` 通过；新增单测断言两个消费者不持有
      `scrollbar-width` / `::-webkit-scrollbar`，新增声明只有 `overscroll-behavior`。

## 3. 验证

- [x] 3.1 新增 Chromium 结构场景（`tests/visual/scenes/shell-scroll-boundary-nov30.spec.ts`），断言：
      链上各容器的 `overscroll-behavior-x/y` 计算值符合合同；根 `scrollHeight === clientHeight`；
      modeline `getBoundingClientRect().bottom` 与 `innerHeight` 偏差 ≤ 1；壳矩形贴视口；
      在 `.cm-scroller` 滚到底后继续投滚轮，上述不变量仍成立；内层仍能滚（`scrollTop` 变化）且块级
      横滚容器存在、可见、`scrollLeft` 仍可变化。
- [x] 3.2 3.1 的每条保留断言都有**独立红态**（结构视觉统一 `expect.soft` + 稳定 ID，同 test 内不短路）：
      A1/A2/D6 ← 删声明；B1/B8/C1/C5/D1/D4 ← `#app { height:120vh }`；B2 ← modeline 常量移位；
      B3/B4 ← `.app-shell { transform }`；B5/B6 ← `.cm-content { display:none }`（B6 另有
      `.cm-scroller { overflow:visible }`）；B7/C2/C4 ← rest **之后**才移位（时序 mutation）；
      D3 ← 短文档 `min-height:2400px`；C3 ← 块级 `overflow: clip`。**setup 守卫**：D6a 非空 pane
      集合 ← `LUMIR_SHELL_MUTATE=empty-pane-set` 清空 `.pane` class；C3a 可见性 ←
      `.cm-lp-block-scroll { visibility:hidden }`（元素仍在 DOM）。删除了无独立反例的
      `window.scrollY === 0`（根 scrollable=0 时不可能非零）。逐条表与全部原卷：
      `.local/probes/editor-overscroll-shell-nov30/reverse-red/README.md` + `p2-1-r2-*.log`；
      恢复后 4 视觉 test 全绿。
- [x] 3.3 真机验收场景：`scripts/acceptance/scenarios/891-shell-overscroll-boundary-nov30.md`
      （`item: 891`，tier full；`COVERAGE.md` 已由生成器重算）。**实际执行的子集**：
      单 pane / 1200 宽——长文向下、向上，短文向下、向上；双 pane / 1200 宽——右 pane 长文向下；
      双 pane / 900 宽——右 pane 长文向下。判据 = modeline 锚点的 AX 几何 `record` → `unchangedSince`
      不变，且 `geom` 判其完整落在视口内；fixed / unfixed 两支均 PASS。
      **未执行**：双 pane 向上、双 pane 短文、双 pane 左侧、单 pane 900 宽，以及完整笛卡尔矩阵——
      这些留在 2.4 的未覆盖清单，本项不得读成矩阵已覆盖。
- [ ] 3.4 回扫既有滚动类场景，确认期望未被本 change 改坏：至少 `224-harness-scroll-lock`、
      `26-svg-scroll-stability`、`28-remember-reading-position`、`06-callout-and-width`、
      `218-harness-bubble-and-scrollbar`；改动涉及 pane 滚动时一并跑 `14-tabs` / `119-toast-anchor-pane`。
      **本批不跑（窗口指令）**：本 change 只新增两条 `overscroll-behavior` 声明，不改既有滚动逻辑；
      由 891 + 结构视觉 + `scrollbar-registry` 覆盖，全量滚动场景回归留待批次收尾。
- [x] 3.5 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（39/39，退出 0）。
- [x] 3.6 按窗口指令跑**聚焦档**（不跑全量 `gate.sh`）：`node --test … shell-scroll-boundary.test.ts
      scrollbar-registry.test.ts` → 14/14 PASS；`LUMIR_VISUAL_PORT=4283 LUMIR_VISUAL_STRUCTURAL=1
      scripts/visual/run.sh scenes/shell-scroll-boundary-nov30.spec.ts` → **4 passed**（拆成 4 个独立
      test，含 doc+harness）；未更新任何基线。
- [x] 3.7 视觉基线：本批**未更新、未新增**任何基线；结构场景不写截图断言，整页像素层未动。
- [x] 3.8 证据落盘：测量读数、Chromium 场景输出、真机 `status.txt` 与截图均在 `.local/` 下且写报告前
      `ls` 得到；不把证据留在 worktree（合并后会被清理）。
- [x] 3.9 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released /
      machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算。
- [ ] 3.10 实现 PR 合并时在 `docs/backlog.md` 的归档跟踪队列落一条本 change 记录（``- **`fix-editor-overscroll-shell-nov30`**（…）``）；
      本 change 不是 backlog 既有条目的修复（`docs/backlog.md` 无对应条目），无需删除条目。
