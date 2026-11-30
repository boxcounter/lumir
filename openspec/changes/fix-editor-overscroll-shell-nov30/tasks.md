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
- [x] 1.5 归因结论：**②可视视口 / 合成层回弹**。同刻 `root.scrollHeight − clientHeight = 0`、
      `scrollTop` / `scrollY` / `visualViewport.offsetTop` 全 0，modeline rect `top=775 / bottom=800`
      不变；DOM rect 与 AX bbox 对合成层位移不可见。读数与截图落
      `.local/probes/editor-overscroll-shell-nov30/`（`readings.md` + `pre-fix/` + `post-fix/`）。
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
- [x] 2.4 覆盖性核对：891 复跑覆盖单 / 双 pane、长短文、默认宽与 900px 两档窗口、上下越界；
      结构视觉覆盖 doc+harness（⌘⇧A 后所有 `.pane` 计算值均为 contain）与侧栏同一 `.pane` 规则；
      三主题不涉色值，几何读数由 891 的三主题前史与结构断言兜底。浮层定位基准
      `.app-shell { position: relative }` 未动。
- [x] 2.5 滚动条分档不受影响：`scrollbar-registry.test.ts` 通过；新增单测断言两个消费者不持有
      `scrollbar-width` / `::-webkit-scrollbar`，新增声明只有 `overscroll-behavior`。

## 3. 验证

- [x] 3.1 新增 Chromium 结构场景（`tests/visual/scenes/shell-scroll-boundary-nov30.spec.ts`），断言：
      链上各容器的 `overscroll-behavior-x/y` 计算值符合合同；根 `scrollHeight === clientHeight` 且
      `window.scrollY === 0`；modeline `getBoundingClientRect().bottom` 与 `innerHeight` 偏差 ≤ 1；
      在 `.cm-scroller` 滚到底后继续投滚轮，上述三条仍成立；内层仍能滚（`scrollTop` 变化）且块级横滚
      容器 `scrollLeft` 仍可变化。
- [x] 3.2 3.1 的每条新断言都做**反向必红**实测：去掉阻断声明 / 人为造根溢出 / 把 modeline 移出视口，
      逐条确认判红，恢复后判绿；两次读数落证据目录。不按「整批一次」做，逐条做。
- [x] 3.3 真机验收场景：`scripts/acceptance/scenarios/891-shell-overscroll-boundary-nov30.md`（草案已就绪，
      `item: 891`，tier full；`COVERAGE.md` 已由生成器重算）。首跑后按现场回改锚点与点位；用真实滚轮
      （`do: scroll` 的 `wheel: true` 通道 + `focusWindow click: true` 前置）在
      **长文档 / 短文档 × 单 pane / 双 pane × 两个窗口尺寸** 下各做「到底继续滚」「到顶继续滚」；
      判据 = modeline 锚点的 AX 几何 `record` → `unchangedSince` 不变，且 `geom` 判其完整落在视口内。
      证据落 `.local/acceptance/<日期>/<场景 id>/`，`status.txt` 必须为 PASS。
- [ ] 3.4 回扫既有滚动类场景，确认期望未被本 change 改坏：至少 `224-harness-scroll-lock`、
      `26-svg-scroll-stability`、`28-remember-reading-position`、`06-callout-and-width`、
      `218-harness-bubble-and-scrollbar`；改动涉及 pane 滚动时一并跑 `14-tabs` / `119-toast-anchor-pane`。
      **本批不跑（窗口指令）**：本 change 只新增两条 `overscroll-behavior` 声明，不改既有滚动逻辑；
      由 891 + 结构视觉 + `scrollbar-registry` 覆盖，全量滚动场景回归留待批次收尾。
- [x] 3.5 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（39/39，退出 0）。
- [x] 3.6 按窗口指令跑**聚焦档**（不跑全量 `gate.sh`）：`node --test … shell-scroll-boundary.test.ts
      scrollbar-registry.test.ts` → 14/14 PASS；`LUMIR_VISUAL_PORT=4283 LUMIR_VISUAL_STRUCTURAL=1
      scripts/visual/run.sh scenes/shell-scroll-boundary-nov30.spec.ts` → 1 passed；未更新任何基线。
- [x] 3.7 视觉基线：本批**未更新、未新增**任何基线；结构场景不写截图断言，整页像素层未动。
- [x] 3.8 证据落盘：测量读数、Chromium 场景输出、真机 `status.txt` 与截图均在 `.local/` 下且写报告前
      `ls` 得到；不把证据留在 worktree（合并后会被清理）。
- [ ] 3.9 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released /
      machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算。
- [ ] 3.10 实现 PR 合并时在 `docs/backlog.md` 的归档跟踪队列落一条本 change 记录（``- **`fix-editor-overscroll-shell-nov30`**（…）``）；
      本 change 不是 backlog 既有条目的修复（`docs/backlog.md` 无对应条目），无需删除条目。
