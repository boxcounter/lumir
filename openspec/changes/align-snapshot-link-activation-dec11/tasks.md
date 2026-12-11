# Tasks: align-snapshot-link-activation-dec11

## 0. 前置

- [ ] 0.1 确认 `align-link-activation-dec11` 已实现（链接菜单可用），`propose-table-fullscreen-wrap-dec11` 的实现已合并；本 delta 的基线与折行 change 终稿逐字核对，有差异先重抄。

## 1. 表格全屏（编辑器）

- [ ] 1.1 `src/table-fullscreen.ts`：克隆时对原元素取 `posAtDOM`，把位置写到克隆元素的数据属性；遮罩根委托监听把普通点击 / ⌘-点击 / `Enter` / `⌘⏎` / `⌥⏎` 映射到 `src/link-follow.ts` 的同一份判定与跟随；内部链接先走遮罩既有关闭实现再跟随。
- [ ] 1.2 快照里的可激活元素 `tabIndex = 0`，`Tab` / `⇧Tab` 在它们之间循环；折行钮仍不进 `Tab` 序。
- [ ] 1.3 图片引用单击打开放大遮罩，关闭后焦点回全屏遮罩（若 Alex 选补充点 1 的备选，改为去掉手形并在此注明）。

## 2. harness 块全屏

- [ ] 2.1 表格快照里的外链与路径链接经遮罩根委托监听激活，复用面板正文的同一出口；文件打开后遮罩关闭。

## 3. 测试

- [ ] 3.1 改写 `tests/visual/scenes/m240-table-fullscreen.spec.ts`：`Tab` 期望改为「在链接间循环、不出遮罩」，新增本 change 四个场景（含「每个手形元素都有主动作」的普查断言）。
- [ ] 3.2 改写 `tests/visual/scenes/m634-harness-block-fullscreen.spec.ts`，新增表格快照链接场景。
- [ ] 3.3 反向必红：去掉委托监听后「外观与行为一致」场景必须判红；恢复后判绿。

## 4. 真机验收

- [ ] 4.1 回扫 `scripts/acceptance/scenarios/40-table-fullscreen-view.md`、`223-harness-block-fullscreen.md`、`227-fullscreen-select-esc.md` 的 `Tab` 与点击期望；新增一条真机场景：快照里内部链接跟随、外链菜单、`Esc` 分层关闭。

## 5. 视觉基线（人肉裁决点）

- [ ] 5.1 跑 `scripts/visual/run.sh` 列出受影响基线（预期只有新增场景的截图）；新旧截图放 `.local/reviews/<批次>/align-snapshot-links/` 后停下报告，不执行 `--update`。

## 6. 验证

- [ ] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 6.2 `scripts/gate.sh visual` 全绿（照抄 `GATE RESULT` 原文行与退出码）
- [ ] 6.3 归档顺序核对：`fix-fullscreen-scroll-origin-dec11` 与 `propose-table-fullscreen-wrap-dec11` 均已归档且 `--archived` PASS 后才归档本 change。
- [ ] 6.4 节点 2 记录按 `proposal.md` 五态表填写。
