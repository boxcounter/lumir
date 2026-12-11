# Tasks: propose-table-fullscreen-wrap-dec11

## 1. 求解模块（纯函数）

- [ ] 1.1 新增 `src/table-wrap-widths.ts`：输入每列的格子文本宽度（已量好的数值）与可用宽，输出像素列宽；导出常数（`Q`、`K`、可读下限、右内边距）集中一处。实现节点 1 裁决后的填满规则（推荐 F1）。
- [ ] 1.2 小表规则、`Σmax ≤ W` 原样返回、`Σfloor ≥ W` 取下限三个分支各有单测。
- [ ] 1.3 `tests/unit/table-wrap-widths.test.ts`：属性测试（和为 W、不低于下限、保序、确定性）+ 与 `.local/probes/table-wrap-dec11/sim-fill-output.md` 的数据对账（两列示例与四列示例的列宽）。

## 2. 全屏遮罩

- [ ] 2.1 `src/table-fullscreen.ts`：新增不滚动的定位框与折行钮（`aria-pressed`、`mousedown` preventDefault、不进 Tab 序），钮的显隐在**遮罩显示之后**判定（自然宽 > 面板内容盒宽）。
- [ ] 2.2 折行态切换在同一份克隆 DOM 上：读单元格文本（按 `aria-colindex`）、画布测量、求解、写 `is-wrapped` 与两个 CSS 变量；关闭折行去掉 class。
- [ ] 2.3 每次 `open` 重置为不折行（不记忆）；`close` 清理。
- [ ] 2.4 `ResizeObserver` 观察面板：折行态下重求解，放得下时钮消失并回到自然宽度；非折行态只重算钮的显隐。
- [ ] 2.5 `src/style.css`：钮样式（共享类 + 打开态 + eink）、`.cm-lp-table.is-wrapped` 的轨道与表宽、折行态解除首列 nowrap。MUST NOT 新增 token 与组件级色值。
- [ ] 2.6 核对定位框对既有全屏几何零变化（既有全屏几何读数场景逐值不变）。

## 3. 命令与文案

- [ ] 3.1 `src/keys.ts`：登记 `table.toggle-fullscreen-wrap`（`COMMAND_IDS` / `GLOBAL_COMMAND_IDS` / `KEYLESS_COMMAND_IDS`），命令级门：遮罩已打开且折行钮存在。
- [ ] 3.2 `src/command-meta.ts` 登记读屏名与别名；`src/main.ts` 装配实现。
- [ ] 3.3 `文案-Copy.md` 登记三条词条（钮读屏名、打开态提示、命令名，中英各一）；同批清扫是否有未被消费的词条。
- [ ] 3.4 `app.describe-bindings` 面板对新命令显示「未绑定」的对账。

## 4. 视觉场景与真机验收

- [ ] 4.1 新增视觉场景覆盖 design §7 列出的断言，落 `tests/visual/scenes/` 新文件（不改既有 m240 场景的判据，只引用其几何读数）。
- [ ] 4.2 扩展 `scripts/acceptance/scenarios/40-table-fullscreen-view.md`：宽表有钮、点击折行、窄表无钮、关闭再开不折行；手感项只留截图。
- [ ] 4.3 视觉基线：新增态的基线截图 Alex 过目后再 `--update`（人肉裁决点）；动过 `src/style.css` 后本地跑一次 `scripts/gate.sh visual`。
- [ ] 4.4 真机补测：求解 + 测量耗时（目标单次任务 ≤16ms）、画布估计与真实折行的一致率；读数写进证据。

## 5. 文档与规格

- [ ] 5.1 `docs/specs/table-reading.md` §3 末尾加指针句（见 design §5）；同批 `rg` 确认没有「全屏一律不折行」的旧句遗留。
- [ ] 5.2 `editor-live-preview` 与 `keymap-commands` 的 specs 增量与实现合同一致；归档前核对本 change 的 MODIFIED 块仍包含 `fix-fullscreen-scroll-origin-dec11` 的增量（归档顺序：先它、后本 change）。

## 6. 验证

- [ ] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 6.2 `scripts/docs-check.sh` 通过（含 MODIFIED 对账门禁）
- [ ] 6.3 新增 / 修改的断言逐条做**反向必红**实测（design §7 的四个反例），两次读数记进证据
- [ ] 6.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；失败项按四类归因，不混算。
