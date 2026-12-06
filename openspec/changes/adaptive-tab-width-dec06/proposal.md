# Proposal: 标签在空间不足时自适应收缩（Stage 1）

- Change ID: adaptive-tab-width-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（授权与监督），AI agent（起草与实现）
- 节点 1: **通过**（2026-12-06）。Alex 原话：「采纳你的建议。请你安排。」

## Why

1200px 窗口下，`chapter-XX-probe.md` 这类长名的 11 个标签已经溢出（实测 14px），12 个溢出 97px。当前 `.tab` 是 `flex: 0 0 auto`，标签只能整条横向滚动；键盘切换 / 关闭后的活跃标签 reveal 虽然由 `ensureActiveVisible` 兜底，但用户需要横向滚动才能看到相邻标签。固定宽度还让“容量边界”落在 10/11 个附近，而窗口再窄或双 pane 时更早溢出。

Stage 1 只放开**空间不足时的收缩**：空间足够时 flex-basis auto 仍取内容宽，静止态逐像素不变；空间不足时按状态 min-width 收缩，保留文件名 ellipsis、dirty 点、只读锁与关闭钮。Stage 2（削 padding / gap / 字号 / 高度 / 关闭钮 / 图标 / max-width 230）会改变静止态与设计 token，本 change 不做。

## What Changes

1. `src/style.css` 的 `.tab`：`flex: 0 0 auto` → `flex: 0 1 auto`，并加状态 min-width：
   - clean `calc(49px + 2.5em)`（49 = 左右 padding 24 + 边框 2 + tab/关闭钮 gap 7 + 关闭钮 16）；
   - dirty `calc(62px + 2.5em)`（+ 圆点 6 + gap 7）；
   - lock `calc(66px + 2.5em)`（+ 锁图标 10 + gap 7）；
   - dirty+lock 当前互斥，CSS 仍留组合规则 `calc(79px + 2.5em)`（两者 chrome 之和），避免未来组合被 dirty 规则错误覆盖。
2. `src/tabs.ts` 在 `.tab` 上写状态类 `is-dirty` / `is-readonly`；`.tab-name` 的 `min-width:0` / ellipsis 不变，关闭钮 / dirty 点 / 锁图标仍 `flex:none`。
3. 更新 `tests/visual/scenes/m149-tabs.spec.ts` 的溢出 precondition：14 个标签 + 显式 `scrollWidth > clientWidth + 24` 余量，避免 Stage 1 下的临界假绿。
4. 新增 `tests/visual/scenes/adaptive-tab-width-dec06.spec.ts`：静止单/双/脏/锁宽度与“无收缩自然宽”逐项一致；收缩不低于状态下限；长名 ellipsis 且不压 close；dirty/lock/close 完整可见；⌘ 动态序号不错位；窄窗 / 双 pane 可用；10/11/12 容量边界与横向滚动 / 活跃项 reveal 不回归。
5. 只产 `titlebar-overflow-chromium-darwin.png` 候选（不 `--update`），其余基线实际验证不变。

## Non-goals

- **不做 Stage 2**：不削 padding / gap / 字号 / 高度 / 关闭钮 / 图标，不改 `max-width: 230px`。
- 不引入 JS 量宽、容器查询或新断点；不改变标签的打开 / 关闭 / 切换语义。
- 不改变 `ensureActiveVisible`、横向滚动承载、原生拖拽排序（仍不做）。
- 不更新视觉基线；候选由 Alex 过目后再决定。
- 不跑完整 visual / 真机（主会话负责）。

## Impact

- 影响的 specs：`multi-tabs`，新增“空间不足时自适应收缩”requirement；旧 requirement 段落保留不改。
- 影响的代码：`src/style.css`、`src/tabs.ts`、`tests/visual/scenes/m149-tabs.spec.ts`、新增 Chromium scene。
- 关联约束：视觉基线人肉裁决、`REVIEW.md` 的“断言等价于子串 / 读不到当成空 / 基线被容差吞掉”条目、`ADR 0001` 的视觉门禁分层。

## Stage 1 自裁理由

- 只改 flex 收缩与 min-width；静止态的 padding / gap / 字号 / 高度 / 关闭钮 / 图标 / max-width 全不变，可用元素级基线逐像素验证。
- Stage 2 会改变设计 token 与静止态，需要产品 / 视觉裁决；本 change 不借性能问题扩大范围。
- 不引入 JS 量宽 / 容器查询：CSS flex + min-width 已满足 Stage 1，且避免测量与布局的时序问题。
