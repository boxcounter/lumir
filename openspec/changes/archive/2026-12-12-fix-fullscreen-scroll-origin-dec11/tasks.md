# Tasks: fix-fullscreen-scroll-origin-dec11

## 1. 修复实现（表格全屏）

- [x] 1.1 `src/table-fullscreen.ts` 的 show()：在 `overlay.hidden = false` 之后同步执行 `panel.scrollTop = 0; panel.scrollLeft = 0;`，并把 load() 里的两条清零删掉（就地注释说明为何挪到 show）。
- [x] 1.2 确认状态机顺序 load → show → focus（`src/overlay-state.ts:50-54`）不变，focus 语义与滚动清零无交互。

## 2. 修复实现（代码块全屏）

- [x] 2.1 `src/code-block-fullscreen.ts` 的 show()：同 1.1，把清零挪到 `overlay.hidden = false` 之后。
- [x] 2.2 确认代码块侧同款时序（load → show → focus）。

## 3. 属性测试 / 视觉场景

- [x] 3.1 新增「宽表 → 宽表」滚动原点断言：打开宽表 A 滚到非原点、关闭、打开宽表 B，断言 panel.scrollLeft === 0 且 panel.scrollTop === 0。落 `tests/visual/scenes/m240-table-fullscreen.spec.ts` 的 5.6c（另一张 × 同一张，横纵两轴）。
- [x] 3.2 代码块同款：代码块 A → 代码块 B（code_block_wrap=false，含超长行），断言 panel.scrollLeft === 0 且 panel.scrollTop === 0。落 `tests/visual/scenes/m277-code-block-fullscreen.spec.ts` 的 5.5c。
- [x] 3.3 保留「宽表 → 窄表」旧场景，并在注释里写明它为什么假绿（窄表无溢出、scrollLeft 被钳到 0），防后来者再把它当滚动原点判据。
- [x] 3.4 反向必红：变异体删 scrollTop / 删 scrollLeft 各跑一次，5.6c/5.5c 都判红；恢复后判绿。两次读数落 `.local/missions/fix-fullscreen-scroll-origin-dec11/readings.md`。

## 4. 真机验收场景

- [x] 4.1 新增 `scripts/acceptance/scenarios/40o-fullscreen-scroll-origin.md` + `fixtures/table-fullscreen-wide.md`：打开宽表 A → 滚动 → 关闭 → 打开宽表 B → `do: fsScrollOrigin` 断言初始滚动位置为原点。
- [x] 4.2 新增 `scripts/acceptance/scenarios/62o-fullscreen-scroll-origin-codeblock.md` + `fixtures/code-block-fullscreen-wide.md`：代码块同款。
- [x] 4.3 滚动位置读数通道：`.lumir-table-fs-panel` / `.lumir-codeblock-fs-panel` 加入 `scroll-probe.mjs` 的 `SCROLL_PROBE_CHAIN` 白名单；新增 `lib/fs-scroll-origin.mjs` + execute.mjs 的 `do: fsScrollOrigin` + run.mjs 的 `LUMIR_ACCEPTANCE_SCROLL_PROBE=1` 注入门。
- [x] 4.4 反向必红：真机 WKWebView 已跑——40o / 62o 修复构建 PASS（`.local/acceptance/2026-12-12/{40o-fullscreen-scroll-origin,62o-fullscreen-scroll-origin-codeblock}/status.txt`），master 反向必红判红（`.local/acceptance/2026-12-12/red/{40o-fullscreen-scroll-origin,62o-fullscreen-scroll-origin-codeblock}/status.txt` = FAIL）。device-runner 提交 1dd7b4aa、lead 提交 084180d1 已并入 tip。

## 5. 规格与验证

- [x] 5.1 specs 增量（editor-live-preview 两个 MODIFIED requirement）与实现合同一致，含新增「每次打开初始滚动位置为原点」scenario。
- [x] 5.2 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 5.3 `scripts/docs-check.sh` 通过（相对链接、backlog 归档跟踪队列、spec 对账门禁）。
- [x] 5.4 新增/修改断言逐条反向必红：视觉层变异体（3.4，`.local/missions/fix-fullscreen-scroll-origin-dec11/readings.md`）+ 真机 master 反向必红（4.4，`.local/acceptance/2026-12-12/red/`）两次读数都进证据。
- [x] 5.5 节点 2 记录已按 proposal.md「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因，见 proposal.md
