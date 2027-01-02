---
# 266r — cell 矩形选区上开始 IME 组合的探针（change propose-table-selection-shape-dec09 tasks 1.1，dev-only）。
# 自动段：合成 IME 序列驱动（imeDrive 的 rect-* case，原型挂点与读数在 dev-probe/ime-rect-probe.mjs），
# 真实 WKWebView、isTrusted:false 事件；判据只钉「读数已采到」，结论读报告字段（正文「读法」）。
# 原生 TSM 是否跟随收拢后的位置组合不在自动段可达范围（README「native WKWebView IME 不可达」）：
# 正文「人工段」用 rect-arm-* 装原型后由人用真实输入法操作，再 rect-read 读数。
id: "266r-table-rect-ime-probe"
item: 266
tier: evidence
title: 探针——cell 矩形选区上开始 IME 组合：收拢 / 只改选区 / 拒绝三条路径 × 挂点 / 取消 / 先改 DOM，组合期归一门控（合成事件 + 人工段）
fixtures: [table-rect-ime.md]
open: table-rect-ime.md
marker: "表格矩形 IME 探针"
steps:
  - name: 记录 fixture 基线（驱动只改内存，不写盘）
    do: record
    file: table-rect-ime.md
    as: rectImeBase
  - name: 截取起点现场
    do: settle
    expect:
      - shot: 00-起点
  - name: rect-control-cell（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-control-cell, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-control-cell 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-control-cell.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-control-cell, fatal: false }
      - shot: 01-rect-control-cell
  - name: rect-main（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-main, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-main 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-main.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-main, fatal: false }
      - shot: 02-rect-main
  - name: rect-main-keydown（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-main-keydown, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-main-keydown 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-main-keydown.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-main-keydown, fatal: false }
      - shot: 03-rect-main-keydown
  - name: rect-main-cancel（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-main-cancel, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-main-cancel 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-main-cancel.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-main-cancel, fatal: false }
      - shot: 04-rect-main-cancel
  - name: rect-main-early（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-main-early, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-main-early 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-main-early.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-main-early, fatal: false }
      - shot: 05-rect-main-early
  - name: rect-select（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-select, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-select 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-select.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-select, fatal: false }
      - shot: 06-rect-select
  - name: rect-select-early（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-select-early, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-select-early 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-select-early.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-select-early, fatal: false }
      - shot: 07-rect-select-early
  - name: rect-refuse（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-refuse, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-refuse 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-refuse.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-refuse, fatal: false }
      - shot: 08-rect-refuse
  - name: rect-refuse-early（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-refuse-early, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-refuse-early 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-refuse-early.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-refuse-early, fatal: false }
      - shot: 09-rect-refuse-early
  - name: rect-compose-trailing（第 7 行 `| cx | d | 甲 |`）
    do: imeDrive
    ime: { case: rect-compose-trailing, line: 7, timeoutMs: 10000 }
    expect:
      - label: rect-compose-trailing 读数已采到（非 fatal）
        file:
          path: "env:acceptance/ime/rect-compose-trailing.jsonl"
          jsonl: { run_tag: "$runTag", case: rect-compose-trailing, fatal: false }
      - shot: 10-rect-compose-trailing
  - name: fixture 未被写盘
    do: settle
    expect:
      - label: fixture 字节未变
        file: { path: table-rect-ime.md, unchangedSince: rectImeBase }
      - label: fixture mtime 未变
        file: { path: table-rect-ime.md, mtimeUnchangedSince: rectImeBase }
---

# 266r —— cell 矩形选区上开始 IME 组合（探针 1.1）

只服务 change `propose-table-selection-shape-dec09` 的 tasks 1.1：在**没有产品实现**的前提下，用探针自带的原型
（`scripts/acceptance/dev-probe/ime-rect-probe.mjs`：fixture 形态的最小行切分、三条路径的挂点、事务层兜底、组合标志）
回答 design.md §12 的三条路径在真实 WKWebView 里的 JS 侧行为。产品实现按读数另写（tasks 2.x / 6.5），本场景不判产品。

## case 与报告字段

每个 case 开始前驱动把文档复位为打开时的 fixture 原文（不进撤销历史），矩形 = 第 7 行首两格（anchor 在 `cx` 起点、head 在 `d` 末端）。
报告落 `<envHome>/lumir/acceptance/ime/<case>.jsonl`，字段：

- `hook_fired`（挂点与是否 preventDefault）、`doc_after_hook` / `sel_after_hook`（挂点 dispatch 之后、marked text 进 DOM 之前）；
- `doc_during` / `marked_connected` / `marked_pos`（组合中）；`doc_final` / `row_state` / `row_dom`（结算后）；
- `dom_state_divergent`（屏幕有字、文档没有这一类发散）、`rejected_trs`（原型兜底拒收的事务数）；
- `undo_depth_added`、`after_one_undo_doc_is_base` / `after_one_undo_sel`（收拢 + 提交是否一个撤销步、撤销是否还原矩形）、`redo_restores_final`；
- `rect-compose-trailing`：`composing_trs`、`ungated_would_rewrite`（不门控时组合期会被归一改写的事务数）、`rewrites_outside_composition`、`tr_log`。

| case | 路径 | 变体 |
|---|---|---|
| `rect-control-cell` | 对照：折叠光标在 `c|x`，无原型 | 今天的 cell 内组合 |
| `rect-main` / `-keydown` | 收拢（清空两格 + 光标到左上格内容起点） | 挂 compositionstart / keydown 229 |
| `rect-main-cancel` | 收拢 | 组合取消 |
| `rect-main-early` / `rect-select-early` / `rect-refuse-early` | 三条路径 | marked text 先于挂点进 DOM |
| `rect-select` | 只改选区（选中左上格内容） | |
| `rect-refuse` | keydown 229 / compositionstart preventDefault | |
| `rect-compose-trailing` | 原型归一过滤器 + 组合标志门控 | 折叠光标在行尾管道之外 |

## 证据边界

- 合成事件（`isTrusted:false`）+ 驱动自己的 DOM 改动：不证明原生 TSM / 候选窗 / marked text 是否跟随收拢后的位置。
- **对照组先读**：chromium 与 webkit-realua 两层上 `rect-control-cell` 的 `marked_connected=false`、提交文本未落地——合成驱动在 grid cell 里
  本身就保不住 marked text 节点（CM 回读后重绘 cell）。真机上对照组若同样如此，所有 case 的「提交 / 取消 / 撤销步」读数都只是驱动形态，
  只取「挂点时序、首次插入落点、兜底拒收、DOM 是否重新同步」四类读数；提交侧结论归人工段。

## 人工段（真实输入法，可选；需要人手）

自动段跑完后不退出实例，按下表逐行操作（输入法：系统自带简体拼音）。每行之前先发 `rect-arm-<路径>`（装原型 + 建矩形），
操作完发 `rect-read` 读数（同一 `imeDrive` 通道）。本段需要人手与真实输入法，编排方另行安排；自动段不依赖它：

| 行 | arm | 操作 | 记录 |
|---|---|---|---|
| N1 | `rect-arm-main` | 打 `shi`，空格选「是」 | 屏幕上 `是` 落在哪一格；`rect-read` 的 `row_state`；⌘Z 一次后的行文本 |
| N2 | `rect-arm-main` | 打 `shi`，Esc 取消 | 行文本；⌘Z 一次后是否回到 `| cx | d | 甲 |` |
| N3 | `rect-arm-select` | 打 `shi`，空格选「是」 | 行文本（预期 `| 是 | d | 甲 |`） |
| N4 | `rect-arm-refuse` | 打 `shi` | 候选窗是否出现；`rejected_trs`；屏幕与 `row_state` 是否一致 |

结论只落 `.local/acceptance/<日期>-ime-matrix/ledger.md`（git 外），与 262 同一纪律。

## 人工段 · 实现后的真实输入法终判（change propose-table-selection-shape-dec09 tasks 6.5「待原生终判」）

上面的 N1–N4 跑的是探针原型（`rect-arm-*`）。实现落地后另按下表用**产品代码**做一次（不装原型：在 `| cx | d | 甲 |` 上把光标放在 `c` 之前按 `⇧→` ×3 建两格矩形，
输入法：系统自带简体拼音；每行之前 ⌘Z 回到原文）。判据写的是合同期望，读数与截图同样只落 `.local/acceptance/<日期>-ime-matrix/ledger.md`：

| 行 | 操作 | 期望（合同） |
|---|---|---|
| R1 | 打 `shi`，空格选「是」 | 该行源码 `\| 是 \|  \| 甲 \|`；候选窗与 marked text 落在左上格；一次 ⌘Z 回到原文与两格选区 |
| R2 | 打 `shi`，Esc 取消 | 文档与两格选区回到组合前（收拢被撤回）；不留空格、不留半截拼音 |
| R3 | 打 `shi`，Backspace 删到空再 Esc | 同 R2 |
| R4 | 选区改成从段落选进表格（整行吸附）后打 `shi` 选「是」 | 线性部分被替换为 `是`、吸附行清空；一次 ⌘Z 还原 |
| R5 | 拼音输入法开着、**不打字**，在两格矩形上依次按 `⇧→`、`←`、`↓`、`⌘C`、单按 `⇧` / `⌥` / `⌘` | 文档逐字节不变、矩形不被清空（评审 r1 P3-4：确认 WebKit 不会对这些键报 keyCode 229 而误触发收拢）；`⇧→` 照常扩选、`←` 照常折叠 |
| R6 | 光标停在行尾管道之外（折叠光标、非矩形）后开始**日文**输入法组合，用能产生**分节选中**（分段高亮）的输入法做一次组合回读 | 组合期间回读的非空分节选区不被归一抹掉（`state.selection` 与 DOM 选区保持该分节区间；评审 r1-delta R3-P2-1：折叠光标起步时 `compositionstart` 不写组合标志，由 `input.type.compose` 回读事务在过滤器里补写）；组合结算后选区正常折叠、文档逐字节不变 |
