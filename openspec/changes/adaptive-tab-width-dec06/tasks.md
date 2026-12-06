# Tasks: adaptive-tab-width-dec06

## 1. Stage 1 实现与判据

- [x] 1.1 新增 spec delta（multi-tabs，ADDED；旧段保留），写明 Stage 1 自裁理由与不做的 Stage 2。
- [x] 1.2 `src/style.css`：`.tab` 改 `flex: 0 1 auto`，加 clean / dirty / lock / 组合态 min-width；`src/tabs.ts` 写 `is-dirty` / `is-readonly` 状态类。不动 padding / gap / 字号 / 高度 / 关闭钮 / 图标 / max-width。
- [x] 1.3 新增 `tests/visual/scenes/adaptive-tab-width-dec06.spec.ts`：静止单/双/脏/锁宽度不变；收缩不低于状态下限；长名 ellipsis、name 不压 close；dirty/lock/close 完整可见；⌘ 动态序号；窄窗 / 双 pane；10/11/12 容量边界与横向滚动 / 活跃项 reveal。
- [x] 1.4 更新 `tests/visual/scenes/m149-tabs.spec.ts` 溢出 precondition：14 个标签 + 显式余量 >24px，避免 Stage 1 下变成假绿。
- [x] 1.5 产出 `titlebar-overflow-chromium-darwin.png` 候选（不 `--update`），其余基线实际验证不变；证据落 `.local/reviews/adaptive-tab-width-dec06/` 与 `.local/missions/adaptive-tab-width-dec06/`。

## 2. 验证与收尾

- [x] 2.1 `pnpm test`、相关 Chromium、`pnpm build`、`openspec validate --all --strict`、`docs-check` 通过。
  - `pnpm test` 2401/2401；相关 Chromium：新 scene 5/5、结构模式 30/30（m149 + adaptive + dynamic-numbering + titlebar-identity）；`titlebar-overflow` 候选已产出（不 update）；`m320-pane-split` 的双 pane 标题栏基线 PASS，`pane-split-empty-right` 为文件头已登记的待过目旧基线（与本 change 无关）。
- [x] 2.2 新增 / 修改断言逐条反向必红：去掉收缩、去掉 min-width 分别让对应判据红；证据落 `.local/missions/adaptive-tab-width-dec06/`。
  - 去掉收缩：新 scene 3 failed（收缩 / 容量 / 窄窗）；去掉 min-width：4 failed（静止 / 收缩 / 容量 / 窄窗）；m149 用 11 个标签验证余量 precondition 红（溢出 13px < 24px）。恢复后全部结构判据绿。
- [ ] 2.3 完整 `scripts/gate.sh visual` 与真机验收；按本批指示留给主会话，不勾。
- [ ] 2.4 节点 2（五态 / 归档 / CI）留待归档阶段，不勾。
