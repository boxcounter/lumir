# Proposal: Harness 阅读栏随栏宽设置变宽并居中，用户消息靠右

- Change ID: widen-harness-reading-column-dec17
- 日期: 2026-12-17
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

大屏（27 寸 5K）上 harness pane 右侧大块空白。根因是 transcript 的消息上限写死为 `--layout-review-measure: 720px`
且左对齐（`src/harness-panel.css:2053-2055`、`src/style.css:235`），面板再宽消息也停在 720px。

Alex 在原型（5 个布局方案 × 对齐 × 宽代码块 × 用户消息位置）中体验后裁定（2026-12-17 会话）：

- 阅读栏宽跟随编辑器栏宽设置，在 pane 中**居中**；只做「窄栏居中」不接受。
- 宽代码块与表格**不伸出**阅读栏，超宽部分沿用局部横滚。
- 用户消息**靠右**（贴阅读栏右缘）。
- 需要能单独设置 Harness 栏宽，但**不新增 modeline 按钮**：默认跟随编辑器栏宽，在既有栏宽浮层里勾选「Agent 单独设置」才出现第二条 range。

同类产品口径（会话内核实）：ChatGPT 以 `--thread-content-max-width: 48rem` 居中；Zed agent panel 先加
`max_content_width`（默认 850）后又因用户要求加关闭开关（zed PR #52730、#54316）。本 change 取「上限 + 用户可调」，
不另立宽度设置面，复用编辑器已有入口。

## What Changes

- harness「Harness 阅读密度、消息节奏与阅读宽」（MODIFIED）：720px 左对齐上限 → 阅读栏取 `--layout-harness-measure`、居中；
  消息内块不伸出阅读栏；用户消息贴右缘；退役 `--layout-review-measure`。
- harness「Harness composer、空态与运行提示排版」（MODIFIED）：composer 输入区与阅读栏同宽同位（见裁决点 1）。
- content-width「Harness 栏宽配置项与跟随语义」（ADDED）：可选 `ui.harness_content_width`，缺省 / null 即跟随。
- content-width「Harness 栏宽的入口与持久化」（ADDED）：两个既有入口内加复选框 + 条件 range，写入沿用既有合并写通道。

## 待 Alex 裁决

1. **composer 是否与阅读栏对齐**。现行 living spec 明文「composer 与其外侧 MUST NOT 获得 720px 固定宽或阅读宽上限」。
   推荐：对齐（原型即此形态，输入框与回复同一根栏，视线不跳）。代价：推翻该条既有裁决；宽 pane 下输入框比现在窄。
   保持现状的代价：居中栏下方压一条通栏输入框，左右缘对不上。
2. **默认栏宽 720 → 760**。跟随编辑器默认值后，Harness 默认阅读栏比现在宽 40px；窄 pane（<760 可用宽）观感不变。
   推荐接受；不接受则需给 Harness 单独默认值，跟随语义随之变复杂。

## Non-goals

- 不改编辑器栏宽的取值区间、默认值、拖拽 / 浮层既有行为。
- 不做侧栏（thinking / 工具调用挪到右栏）与会话级状态侧栏；原型方案 D 不在本 change。
- 不做宽代码块 / 表格伸出（原型「铺满 / 适度伸出」）。
- 不改 Harness 字号、行高、消息间距与缩放语义。

## Impact

- 影响的 specs：harness、content-width
- 影响的代码/系统：`src/harness-panel.css`、`src/style.css`（token）、`src/content-width.ts` 与浮层 / 设置面板、
  Rust config（新字段 + validate + ts-rs 导出）、`src/copy.ts` 文案；视觉场景中依赖 720 的断言需回改（`grep` 命中
  `tests/visual/scenes/` 下 harness 相关 spec 约 8 个）；整页基线需重截（人肉裁决点）。
- 关联约束：配置即数据、单一真源（REVIEW.md「同一语义两处真源」）；bindings 漂移门禁。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 dsh-5e2bfa73-17f3 tip `2429a0d3`（实现 4ef0d619、f15d3be4；合并 master 47656084）；master merge hash 见归档后段 |
| released | 否 | 本批不打包 |
| machine PASS | 否（归因环境 / 既有问题） | 合并后 `gate.sh all`：`GATE RESULT: 25/26 PASS（SKIP 0，沿用 0）` 退出码 1，唯一 FAIL `perf-thresholds`（resident-memory 267MB > 250MB）；同机 A/B 3e7da710 同值（tasks 4.6）；Alex 2026-12-17「接受归因，现在合并。」。日志 `.local/reviews/widen-harness-reading-column-dec17/gate-all-merged.log`（worktree 清理后不可复核） |
| native PASS | 是 | 场景 946：`.local/acceptance/2026-12-17/946-harness-content-width-dec17/status.txt` = PASS；反向必红 `…-reverse-fail/status.txt` = FAIL（worktree 清理后不可复核） |
| archived | 是 | 归档提交 `e1abc26b`；`--archived` PASS（2 条 MODIFIED，对比 24 段） |

归档前五要件：
1. 方案已批准：Alex 2026-12-17「proposal 通过，请你安排。」；裁决点 1、2 按推荐；实现期 1800 组场景数值修正（48f239ea，属起草笔误，不改意图）。
2. 独立评审：claude-opus-5-5 clean / merge，绑 `16f559b1`，`.local/reviews/widen-harness-reading-column-dec17/review-opus.md`；其后改动为合并 master、基线重截、文案一句与 tasks/backlog 记账，无逻辑改动。
3. tasks：除 4.6 外全勾；4.6 就地写明归因与 Alex 裁决。
4. 门禁与真机：见上表；基线经 Alex 2026-12-17「可以更新。」，合并后容差内重截 16e28d9d。
5. 规格对账：`openspec-archive-check` 门禁模式 PASS；`validate --all --strict` PASS（gate openspec-validate PASS）；本 change tasks 未全勾，归档队列无需条目。

归档后：master 合并 `815d8a7c`；归档提交 `e1abc26b`；包装器输出「Specs updated successfully」（+2 / ~2）；归档后修链 0 处；lumir skill 无变化；`--archived widen-harness-reading-column-dec17` PASS（2026-12-17）。放行依据：机器 + 独立评审（五要件），machine 例外经 Alex 2026-12-17「接受归因，现在合并。」。
