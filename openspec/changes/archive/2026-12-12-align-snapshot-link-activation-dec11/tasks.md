# Tasks: align-snapshot-link-activation-dec11

## 0. 前置

- [x] 0.1 确认 `align-link-activation-dec11` 已实现（链接菜单可用），`propose-table-fullscreen-wrap-dec11` 的实现已合并；本 delta 的基线与折行 change 终稿逐字核对，有差异先重抄。（2026-12-12：已 merge `impl-table-fullscreen-wrap-dec11`；本 delta 两个 spec 与折行 change 的 delta 逐字 diff，差异只有本 change 的有意改动——起草注记、「快照里的可激活元素」与「叠层与窗口失活」两段、两处 `Tab` 表述、`blur` 的窗口内口径、新增场景；折行段落、其余场景逐字一致。`fix-fullscreen-scroll-origin-dec11` 已归档进 master。折行分支评审若有新提交需再核。）

## 1. 表格全屏（编辑器）

- [x] 1.1 `src/table-fullscreen.ts`：克隆时对原元素取 `posAtDOM`，把位置写到克隆元素的数据属性；遮罩根委托监听把普通点击 / ⌘-点击 / `Enter` / `⌘⏎` / `⌥⏎` 映射到 `src/link-follow.ts` 的同一份判定与跟随；内部链接先走遮罩既有关闭实现再跟随。（实现：配对与 `posAtDOM` 在 `src/snapshot-activation.ts`，委托监听在 `src/table-fullscreen.ts`，判定与跟随复用 `src/link-follow.ts` 新增的 `activateSnapshotLink`；遮罩既有关闭实现 = 状态机的 `close("navigate")`。`⌥⏎` 不做：delta 与 ADR 第 4 条只定 `Enter` / `⌘⏎`，harness 面板正文的 `⌥⏎` 是面板自己的口径，快照里按 delta 为准。）
- [x] 1.2 快照里的可激活元素 `tabIndex = 0`，`Tab` / `⇧Tab` 在它们之间循环；折行钮仍不进 `Tab` 序。（折行钮 `tabIndex = -1` 且 mousedown 不抢焦点；Tab 循环只遍历带 `data-lumir-act` 的克隆元素，`m240-table-fullscreen-links.spec.ts` 6.10 在带折行钮的宽表里逐次 Tab 断言焦点从不落在钮上、点钮后遮罩仍开且链接仍持焦。）
- [x] 1.3 图片引用单击打开放大遮罩，关闭后焦点回全屏遮罩（若 Alex 选补充点 1 的备选，改为去掉手形并在此注明）。（Alex 取推荐项。实测边界：cell 里只有方言嵌入 `![[x.png]]` 渲染成图片 widget，`![](…)` 在 cell 里保持源码、没有可点的图——living spec 既有已知边界；放大层 `z-index` 20 → 30，保证叠在全屏遮罩之上。）

## 2. harness 块全屏

- [x] 2.1 表格快照里的外链与路径链接经遮罩根委托监听激活，复用面板正文的同一出口；文件打开后遮罩关闭。（`src/harness-panel.ts` 的 `harnessSnapshotActivation`：外链走 `openLinkMenu` / `openLinkDirect`，路径链接走创建时登记的同一个 `activate`；克隆里 `<a>` 摘掉 `href`，快照里没有可导航元素。）

## 3. 测试

- [x] 3.1 改写 `tests/visual/scenes/m240-table-fullscreen.spec.ts`：`Tab` 期望改为「在链接间循环、不出遮罩」，新增本 change 四个场景（含「每个手形元素都有主动作」的普查断言）。（6.x 组自 r1 起在 `tests/visual/scenes/m240-table-fullscreen-links.spec.ts`，同时跑 chromium 与 webkit-realua；m240 本体的 5.3 / 5.6c 在 WebKit 下另有既有红灯，不归本 change，m240 仍只跑 chromium。）
- [x] 3.2 改写 `tests/visual/scenes/m634-harness-block-fullscreen.spec.ts`，新增表格快照链接场景。
- [x] 3.3 反向必红：去掉委托监听后「外观与行为一致」场景必须判红；恢复后判绿。

## 4. 真机验收

- [x] 4.1 回扫 `scripts/acceptance/scenarios/40-table-fullscreen-view.md`、`223-harness-block-fullscreen.md`、`227-fullscreen-select-esc.md` 的 `Tab` 与点击期望。（回扫结论：三份场景都不按 `Tab`，也不点快照里的链接——40 / 227 的 fixture 表不含链接，点击落点是遮罩空白区与文档内的表，223 的 harness fixture 表格 cell 无链接；`⌘A` / `Esc` 期望不受影响。无需改动。）
- [x] 4.2 新增真机场景 `40l-snapshot-links-dec11` PASS（含窗口失活探针，dcbd879d，`.local/acceptance/2026-12-12/align-2-r3/`）；首轮 40l / 40 / 223 / 227 / 12m PASS（`.local/acceptance/2026-12-12/align-2/`、`align-2-r2/`）。

## 5. 视觉基线（人肉裁决点）

- [x] 5.1 视觉基线零变化（新增视觉断言全为结构 / 几何 / 计算属性断言，无像素基线新增或更新）。

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（gate.sh quick 的 openspec-validate 档 PASS，2026-12-12，GATE RESULT: 15/15 PASS（SKIP 0），退出码 0；日志 .local/missions/impl-align-snapshot-link-activation-dec11/gate-quick-2.log）
- [x] 6.2 整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`dcbd879d`，`.local/missions/impl-align-snapshot-link-activation-dec11/gate-visual-lead.log`）
- [x] 6.3 归档顺序核对：`fix-fullscreen-scroll-origin-dec11` 与 `propose-table-fullscreen-wrap-dec11` 均已归档且 `--archived` PASS（本 change 的 MODIFIED 以两者终稿为底稿，`openspec-archive-check` 门禁模式无静默丢段）。
- [x] 6.4 节点 2 记录已按 `proposal.md` 五态表填写（implemented / released / machine PASS / native PASS / archived），见 proposal.md。
