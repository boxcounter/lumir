# Tasks: adaptive-tab-width-dec06

## 1. Stage 1 实现与判据（已实现，保留）

- [x] 1.1 新增 spec delta（multi-tabs，ADDED；旧段保留），写明 Stage 1 自裁理由与不做的 Stage 2。
- [x] 1.2 `src/style.css`：`.tab` 改 `flex: 0 1 auto`，加 clean / dirty / lock / 组合态 min-width；`src/tabs.ts` 写 `is-dirty` / `is-readonly` 状态类。
- [x] 1.3 新增 `tests/visual/scenes/adaptive-tab-width-dec06.spec.ts`：收缩不低于状态下限；长名 ellipsis、name 不压 close；dirty/lock/close 完整可见；⌘ 动态序号；窄窗 / 双 pane；容量边界与横向滚动 / 活跃项 reveal。
- [x] 1.4 更新 `tests/visual/scenes/m149-tabs.spec.ts` 溢出 precondition（14 个标签 + 显式余量 >24px）。
- [x] 1.5 产出 `titlebar-overflow-chromium-darwin.png` 候选（不 `--update`）；证据落 `.local/reviews/adaptive-tab-width-dec06/` 与 `.local/missions/adaptive-tab-width-dec06/`。

## 2. Stage 2 实现与判据

- [x] 2.1 `src/style.css`：`.tab` 右 padding `12px→8px`（左 12 保留 Command 槽位）、tab↔close gap `7px→5px`；`.tab-open` 内 icon↔name gap `7px→5px`。字号 / 29px 高度 / 16×16 关闭钮 / dirty 点 / 锁图标 / `max-width: 230px` / 标签间 4px 间隔全不动。
- [x] 2.2 状态下限同步扣减：clean `43px + 2.5em`、dirty `54px + 2.5em`、lock `58px + 2.5em`、组合 `69px + 2.5em`；注释按 chrome 逐项写明公式。
- [x] 2.3 `tests/visual/scenes/adaptive-tab-width-dec06.spec.ts`：静止态改为断言相对 Stage 1 chrome 的精确减少（clean -6 / dirty -8 / lock -8）+ 几何不重叠；新下限 43/54/58；容量边界改为 11 容纳 / 12 起溢出；窄窗 / 双 pane 开到真正溢出；新增收缩态真实关闭点击。
- [x] 2.4 `tests/visual/scenes/m149-tabs.spec.ts`：溢出 precondition 注释按 Stage 1+2 更新（14 个仍有 >24px 溢出带）；元素级基线期望随 Stage 2 更新（由候选与后续 `--update` 承担）。
- [x] 2.5 更新 spec delta / proposal / tasks：移除「静止态不变」与「Stage 2 不做」，记录 Alex 的 Stage 2 新批准与三处 chrome 的边界。
- [x] 2.6 产出所有受影响候选与 diff（single / dirty / two-tabs / overflow + m303 / m320 的 6 张基线）到 `.local/reviews/adaptive-tab-width-dec06/stage1+2/`（10 张候选 + 5 张 diff）；不 `--update`，README 写清当前候选是 Stage 1+2。
- [x] 2.7 反向红：恢复右 padding / gap ⇒ 静止态宽度断言 `1 failed`；恢复 Stage 1 最小宽度 ⇒ `3 failed`（min-width / 收缩 / 容量）。证据落主仓 `.local/missions/adaptive-tab-width-dec06/`。
- [x] 2.8 修正两处旧合同注释；Command 动态序号溢出夹具按当前最大滚动距离夹取，避免把 37px 输入被浏览器夹到 25px 误判为产品回归。

## 3. 验证与收尾

- [x] 3.1 `pnpm test`（2401/2401）、`pnpm build`、`openspec validate --all --strict`（42/42）、
      `docs-check` 通过；相关 Chromium 结构模式最终读数以 `structural-after-review*.log` 为准。
- [x] 3.2 最终整栈真机 8/8 PASS（含本变更相关 897 / 898 / 865 / 899 / 884 / 239 与回归 03 / 59）；证据 `.local/acceptance/2026-12-06-ux-navigation-final-r2/`。
- [x] 3.3 完整 `scripts/gate.sh visual`：`GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0；证据 `.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
- [x] 3.4 节点 2 五态与归档审计完成；独立 reviewer clean/merge。
