# Tasks: fix-editor-overscroll-shell-nov30

## 1. 实现前置：根因测量（不动产品行为）

- [x] 1.0 测量工具与验收场景草案已就绪（本 change 只做只读准备，未采真机读数）：
      `scripts/acceptance/lib/scroll-probe.mjs`（采集器 + 归因摘要）、
      `scripts/acceptance/lib/scroll-probe-server.mjs`（请求/回传协议）、
      `scripts/acceptance/driver/scroll-probe-driver.mjs`（页面驱动）、
      `scripts/acceptance/probe-scroll-boundary.mjs`（CLI）、
      `scripts/acceptance/scenarios/890-shell-overscroll-boundary-nov30.md`（场景草案，tier full）。
      归因单测 11/11 + 协议单测 10/10 PASS，`check-suite.sh` 354/354 PASS，
      `run.mjs --check` / `coverage.mjs --check` PASS，env 门控下 `vite build` 退出 0；
      **未起真机、未跑 Chromium 仪表**，不得据此声称回弹已验。
- [ ] 1.1 起真实 app 做测量：`LUMIR_ACCEPTANCE_SCROLL_PROBE=1 node scripts/acceptance/run.mjs 890 --keep-app`
      （WKWebView；验收 vault `/tmp/lumir-m102-acceptance`，用户真实 vault **只读**）。起实例前若刚跑过
      `cargo test`，先重新 `cargo build --features custom-protocol`（`AGENTS.md` 的「白屏陷阱」）。
      机器窗口：2026-11-30 11:32–13:25（本地）；超窗先向 Alex 重新申报。
- [ ] 1.2 用探针逐时点采样（rest / normal / overscroll / release），每段落一份
      `.local/probes/editor-overscroll-shell-nov30/readings-<label>-*.json`：
      `node scripts/acceptance/probe-scroll-boundary.mjs --label <时点> --duration-ms … --interval-ms 40`。
      滚轮由 KimiCU 或 `lib/cgevent-click.swift` 的 mode 8 在外部注入；探针只读，不滚页面。
      逐元素读数（`scrollTop` / `scrollHeight` / `clientHeight` / rect / 计算样式）由采集器覆盖，
      不再手抄；若某元素 `present:false`，摘要会归 inconclusive——按缺元素处理，不当 0。
- [ ] 1.3 复现并固定 66 CSS px 的取数口径：同一现场截图 → 标出 modeline 位移前后的像素差 → 按
      `devicePixelRatio`（或显示缩放）折成 CSS px，写明截图分辨率与折算算式。同时记录位移是否恰好等于
      「越界距离」，或与 modeline 行高 / 标题栏 / 其它常量有关（用于区分机制）。
- [ ] 1.4 五个时点各采样一次（时序，不取单帧）：静止、正常滚动中、到底后继续滚（惯性未停）、
      到顶后继续滚、松手回落之后。
- [ ] 1.5 归因三选一并写结论：①根真实溢出（根 `scrollHeight > clientHeight` 或 `scrollY ≠ 0`）；
      ②可视视口回弹（根无溢出、`visualViewport` 偏移变化）；③内层元素自身位移 / 变换。
      结论落 `.local/probes/editor-overscroll-shell-nov30/readings.md`，含原始读数表与截图路径。
- [ ] 1.6 真机判据通道：场景 890 第一步用 `geom` 记录 modeline 栏宽入口钮的 bbox；若该节点没有
      bbox（首跑即红），真机读数改走探针的 `readings-*.json`（root / `.cm-scroller` / modeline 的
      原始几何），并回来改 890 的判据——不得因「读不到」降级成截图目测。
- [ ] 1.7 若测量结论要求采用 Non-goals 已否决的手段（例如只有 `position: fixed` 能达到合同），
      或发现根因是另一处布局缺陷、修法会扩到本 change 之外：**停下**，带读数与选项上报 Alex，
      不自行扩 scope。

## 2. 实现

- [ ] 2.1 按 1.5 的结论在链上声明越界阻断：首选 `.pane`（`src/style.css:1221-1225`），必要时补
      `.cm-scroller`；逐容器写一条就地注释，说明「最内层滚动器 → pane → 根」的链条、阻断点选择与
      已知引擎差异（引用 1.5 的实测读数，不写推断）。
- [ ] 2.2 若 1.5 判为根真实溢出：先修布局让根 `scrollHeight === clientHeight`，再补阻断声明；
      不得用阻断声明掩盖溢出，也不得用 `overflow: hidden` 裁掉溢出面。
- [ ] 2.3 自检禁止项：`git diff` 里不得出现 `position: fixed` 承载 modeline、根 / `.app-shell` 的
      `overflow: hidden`、以及任何用 `transition` / `animation` 掩盖位移的写法。
- [ ] 2.4 覆盖性核对：侧栏（`.pane-filetree` 同用 `.pane`）、双 pane（doc+doc）、doc+harness、
      长短文档、三主题下各看一遍，确认阻断不改变任何既有几何与滚动能力（含浮层定位基准
      `.app-shell { position: relative }` 不变）。
- [ ] 2.5 滚动条分档不受影响：不改 `.cm-scroller` 的豁免档声明、不改 `.pane` 的档位；检查新增声明
      只含 `overscroll-behavior`，不含 `scrollbar-width` / `::-webkit-scrollbar`。

## 3. 验证

- [ ] 3.1 新增 Chromium 结构场景（`tests/visual/scenes/shell-scroll-boundary-nov30.spec.ts`），断言：
      链上各容器的 `overscroll-behavior-x/y` 计算值符合合同；根 `scrollHeight === clientHeight` 且
      `window.scrollY === 0`；modeline `getBoundingClientRect().bottom` 与 `innerHeight` 偏差 ≤ 1；
      在 `.cm-scroller` 滚到底后继续投滚轮，上述三条仍成立；内层仍能滚（`scrollTop` 变化）且块级横滚
      容器 `scrollLeft` 仍可变化。
- [ ] 3.2 3.1 的每条新断言都做**反向必红**实测：去掉阻断声明 / 人为造根溢出 / 把 modeline 移出视口，
      逐条确认判红，恢复后判绿；两次读数落证据目录。不按「整批一次」做，逐条做。
- [ ] 3.3 真机验收场景：`scripts/acceptance/scenarios/890-shell-overscroll-boundary-nov30.md`（草案已就绪，
      `item: 890`，tier full；`COVERAGE.md` 已由生成器重算）。首跑后按现场回改锚点与点位；用真实滚轮
      （`do: scroll` 的 `wheel: true` 通道 + `focusWindow click: true` 前置）在
      **长文档 / 短文档 × 单 pane / 双 pane × 两个窗口尺寸** 下各做「到底继续滚」「到顶继续滚」；
      判据 = modeline 锚点的 AX 几何 `record` → `unchangedSince` 不变，且 `geom` 判其完整落在视口内。
      证据落 `.local/acceptance/<日期>/<场景 id>/`，`status.txt` 必须为 PASS。
- [ ] 3.4 回扫既有滚动类场景，确认期望未被本 change 改坏：至少 `224-harness-scroll-lock`、
      `26-svg-scroll-stability`、`28-remember-reading-position`、`06-callout-and-width`、
      `218-harness-bubble-and-scrollbar`；改动涉及 pane 滚动时一并跑 `14-tabs` / `119-toast-anchor-pane`。
- [ ] 3.5 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 3.6 本地门禁：`scripts/gate.sh quick`（含 `pnpm test` 与 docs-check、`scrollbar-registry` 单测）与
      `scripts/gate.sh visual`（动过 `src/style.css` 必须跑整档，CI 结构层绿不算像素层证据）；
      记录 `GATE RESULT` 原文行与退出码。
- [ ] 3.7 视觉基线：若整页基线出现像素差，按人肉裁决点处理——先给 Alex 过目再决定是否 `--update`；
      **不得**机械重截。
- [ ] 3.8 证据落盘：测量读数、Chromium 场景输出、真机 `status.txt` 与截图均在 `.local/` 下且写报告前
      `ls` 得到；不把证据留在 worktree（合并后会被清理）。
- [ ] 3.9 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released /
      machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算。
- [ ] 3.10 实现 PR 合并时在 `docs/backlog.md` 的归档跟踪队列落一条本 change 记录（``- **`fix-editor-overscroll-shell-nov30`**（…）``）；
      本 change 不是 backlog 既有条目的修复（`docs/backlog.md` 无对应条目），无需删除条目。
