# Tasks: propose-table-fullscreen-wrap-dec11

## 1. 求解模块（纯函数）

- [x] 1.1 新增 `src/table-wrap-widths.ts`：输入每列的格子文本宽度（已量好的数值）与可用宽，输出像素列宽；导出常数（`Q`、`K`、可读下限、右内边距）集中一处。实现 F1（保序填满，贪心；Alex 2026-12-11 裁决，求解步骤见 design.md §3.3）。 （实现：`src/table-wrap-widths.ts`。常数 `WRAP_QUANTILE / WRAP_MAX_LINES / WRAP_FLOOR_* / WRAP_GROW_STEP` 集中导出；「右内边距」不在常数里——按 1.1a 由适配层从计算样式读后作为输入传入。实现期发现的保序补丁见 design §3.6）
- [x] 1.1a 求解函数的输入与来源无关：每列的「格子文本宽度列表 + 单元格水平内边距」；两种 DOM 的适配各自产出这份输入（见 2.7、2.8），MUST NOT 在适配里复制常数。
- [x] 1.2 小表规则、`Σmax ≤ W` 原样返回、`Σfloor ≥ W` 取下限三个分支各有单测。
- [x] 1.3 `tests/unit/table-wrap-widths.test.ts`：属性测试（和为 W、不低于下限、保序、确定性）+ 与 `.local/probes/table-wrap-dec11/sim-fill-output.md` 的数据对账（两列示例与四列示例的列宽）。 （37 条：sim-fill 对账 16 + 不变量 16 + 三个分支 + 小表规则 + 反向必红 + 400 张随机表）

## 2. 全屏遮罩

- [x] 2.1 `src/table-fullscreen.ts`：新增不滚动的定位框与折行钮（`aria-pressed`、`mousedown` preventDefault、不进 Tab 序），钮的显隐在**遮罩显示之后**判定（自然宽 > 面板内容盒宽）。
- [x] 2.2 折行态切换在同一份克隆 DOM 上：读单元格文本（按 `aria-colindex`）、画布测量、求解、写 `is-wrapped` 与两个 CSS 变量；关闭折行去掉 class。
- [x] 2.3 每次 `open` 重置为不折行（不记忆）；`close` 清理。
- [x] 2.4 `ResizeObserver` 观察面板：折行态下重求解，放得下时钮消失并回到自然宽度；非折行态只重算钮的显隐。
- [x] 2.5 `src/style.css`：钮样式（共享类 + 打开态 + eink）、`.cm-lp-table.is-wrapped` 的轨道与表宽、折行态解除首列 nowrap。MUST NOT 新增 token 与组件级色值。
- [x] 2.7 编辑器来源适配：按 `aria-colindex` 读 cell 文本，写 `--cm-lp-table-tracks` / `--cm-lp-table-width`，解除首列 nowrap。
- [x] 2.8 对话面板来源适配：读 `th` / `td` 文本，内边距取计算样式，写 `<colgroup>` + `table-layout: fixed`（样式落 `src/harness-panel.css`，紧挨 `.lumir-hp-table`）；关闭折行移除 `<colgroup>`。确认 `src/harness-panel.ts` 的 `openTable` 接线与 transcript 内表格零改动。
- [x] 2.6 核对定位框对既有全屏几何零变化（既有全屏几何读数场景逐值不变）。 （改动前后面板盒 / 表盒 / 滚动读数 3 表 × 2 视口逐值相同，读数 `.local/missions/impl-table-fullscreen-wrap-dec11/geometry-frame-zero-footprint.txt`）

## 3. 命令与文案

- [x] 3.1 `src/keys.ts`：登记 `table.toggle-fullscreen-wrap`（`COMMAND_IDS` / `GLOBAL_COMMAND_IDS` / `KEYLESS_COMMAND_IDS`），命令级门：遮罩已打开且折行钮存在。
- [x] 3.2 `src/command-meta.ts` 登记读屏名与别名；`src/main.ts` 装配实现。
- [x] 3.3 `文案-Copy.md` 登记三条词条（钮读屏名、打开态提示、命令名，中英各一）；同批清扫是否有未被消费的词条。 （取号 D1195–D1197，避开并行分支已占的 D1156–D1194（编排方按会话分配号段）；清扫：本 change 新增的三条均有消费点）
- [x] 3.4 `app.describe-bindings` 面板对新命令显示「未绑定」的对账。 （`tests/unit/keys.test.ts` 新增用例 + 既有 bindings-panel 对账；真机面板显示「未绑定」归 40w 之外的既有场景）

## 4. 视觉场景与真机验收

- [x] 4.1a 面板来源视觉场景（参照 `tests/visual/scenes/m703-harness-table-scroll.spec.ts` 夹具）：放不下才出钮、折行后填满 / 保序 / 文本不变、不记忆与关闭折行回到固有宽、transcript 内表格逐值不变；Chromium 与 WebKit 都要有读数。
- [x] 4.1 新增视觉场景覆盖 design §7 列出的断言，落 `tests/visual/scenes/` 新文件（不改既有 m240 场景的判据，只引用其几何读数）。
- [x] 4.2 扩展真机验收：新场景 `40w-table-fullscreen-wrap`（跨分支编号约定：既有编号 + 字母后缀，未直接改 `40-table-fullscreen-view.md`）。**40w 已真机 PASS（19ed6e4d）；折行后的列宽观感与钮位置只留截图，归 Alex 手感裁决**。真机首跑发现的「行 1」折行缺陷见 design §3.7，修复后需 device-runner 复跑并重截折行前 / 后。
- [x] 4.3 视觉基线：新增态的基线截图 Alex 过目后再 `--update`（人肉裁决点）；动过 `src/style.css` 后本地跑一次 `scripts/gate.sh visual`。 （本 change 的新增视觉断言全部是结构 / 计算属性 / 几何断言，没有新增像素基线，**未执行任何 --update**；`gate.sh visual` 整档 17/17 PASS，既有基线零变化，读数 `.local/missions/impl-table-fullscreen-wrap-dec11/gate-visual-final.txt`）
- [ ] 4.4 〔待真机时段〕真机补测：求解 + 测量耗时（目标单次任务 ≤16ms）、画布估计与真实折行的一致率；读数写进证据。

## 5. 文档与规格

- [x] 5.1 `docs/specs/table-reading.md` §3 末尾加指针句（见 design §5）；同批 `rg` 确认没有「全屏一律不折行」的旧句遗留。
- [ ] 5.2 〔归档前由编排方核对；fs-scroll 已归档，本 change 的 editor-live-preview 块以其全文为底稿，docs-check 的 MODIFIED 对账已绿；align-snapshot-link-activation-dec11 排在本 change 之后，以本 change 终稿为底稿〕 `editor-live-preview`、`harness` 与 `keymap-commands` 的 specs 增量与实现合同一致；归档前核对 `harness` 的 MODIFIED 块仍包含现行全文（`rg` 确认期间没有别的 change 动过那条 requirement）、`editor-live-preview` 的 MODIFIED 块仍包含 `fix-fullscreen-scroll-origin-dec11` 的增量（归档顺序：先它、后本 change）。

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.2 `scripts/docs-check.sh` 通过（含 MODIFIED 对账门禁）
- [x] 6.3 新增 / 修改的断言逐条做**反向必红**实测（design §7 的四个反例），两次读数记进证据 （读数在 `.local/missions/impl-table-fullscreen-wrap-dec11/reverse-red-M1…M4*.txt`（红）与 `green-readings.txt`（绿）；M1 在单测与视觉层都判红，M2 首版变异体是空操作、已改为有效变异体后判红，M3 / M4 判红；真机后补 M5「放得下的列被压窄」（chromium + webkit 判红）与 M6「保序第三遍」（多种子随机表判红））
- [ ] 6.4 〔归档阶段由编排方填写〕节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；失败项按四类归因，不混算。
