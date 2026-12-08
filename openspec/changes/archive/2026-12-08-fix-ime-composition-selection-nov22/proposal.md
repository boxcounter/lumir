# Proposal: 分离 IME 组合范围与作者选区呈现

- Change ID: `fix-ime-composition-selection-nov22`
- 日期: 2026-11-22
- 角色: Alex Lee（原始缺陷报告、方案裁决），AI agent（诊断与实现）

> 评审记录
> 节点 1：Alex 指出普通正文只显示 IME marked text，而列表把同一内部组合范围画成灰色选区；
> 明确认可“保留摘录手势组合期闸门，并在共享编辑器层分离组合范围与作者选区”的方案，
> 要求先同步到 0.14.0 最终实现再处理。

## Why

IME 组合期间 CodeMirror 可用非空 `selection.main` 跟踪 marked text。真实 WKWebView 日志证明
普通正文与列表都有这份内部范围；列表的灰色呈现不是用户主动选择。此前只给 Quote to chat
增加 `compositionStarted` 闸门，阻止了误触发，但没有统一组合范围的视觉语义。

## What Changes

- 在共享编辑器组合事件层标记组合状态；组合期间 selection layer MUST NOT 把内部组合范围
  绘制为作者选区，正文、无序 / 有序 / 嵌套列表同一判据。
- 保留原生 marked text 与 CodeMirror 内部选区状态，不为视觉目的强制折叠选区，不改变列表
  marker、SourceShield、组合删除或提交恢复链。
- 保留 Quote to chat 的组合期闸门作为消费者侧防线。
- 扩充既有 CDP 真引擎回归：先证明组合范围确实进入 selection layer，再断言该层在组合期不可见；
  取消与提交后仍不触发摘录，正常作者选区合同不变。

## Non-goals

- 不新增列表专用 CSS 覆盖，不关闭 `drawSelection()`，不修改正常鼠标 / 键盘选区呈现。
- 不把 Chromium CDP 结果冒充原生 WKWebView 候选窗证据；原生手感仍由 Alex 在隔离环境复验。
- 不修改视觉基线，不新增依赖。

## Impact

- 影响的 specs：editor-live-preview。
- 影响的代码：共享编辑器选区呈现、Quote to chat 浏览器回归。
- 关联合同：选区可见范围、列表 L6 组合输入一致性、真实 vault 只读。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「节点 2 五要件」「状态分列」。

**归档前（五要件）** — 2026-12-08：

1. **方案已批准**：节点 1 见文首评审记录（Alex 认可「保留摘录手势组合期闸门，并在共享编辑器层分离组合范围与作者选区」）；实现期未扩 scope。
2. **独立 reviewer clean / merge**：r1 hold（`.tower/comms/reviews/review-archive-fix-ime-composition-selection-nov22-r1.md`，P2：1.2 缺判红读数、视觉文件改动表述错）已返修，r2 clean / archive-ready（`.tower/comms/reviews/review-archive-fix-ime-composition-selection-nov22-r2.md`，绑定 `9147575d`）。
3. **tasks**：全部勾选；3.3 以 Alex 2026-12-08 原话「没有见过了。」作证，未另做隔离实例复验（就地写明）。
4. **门禁与真机证据**：本 change 改过 `tests/visual/scenes/m345-quote-card.spec.ts` 与 `src/editor.ts` 的 CM 主题；像素层：含 `83b812b6` 的树上完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`（2026-11-24 19:19，早于 0.15.0 版本提交，`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/ux-improvements/progress-tail-candidates/gate-visual-approved.log`）；当前 master quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（2026-12-08，`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/ime-archive-dec08-gate-quick-r2.log`）；修复前判红 / 修复后判绿读数见 tasks 1.2（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/ime-composition-redgreen-dec08/`）；native：原生 TSM 无自动化通道，以 Alex 日常使用陈述作证（tasks 3.3）。
5. **规格对账**：`openspec-archive-check --change fix-ime-composition-selection-nov22` PASS（1 条 MODIFIED，对比 27 段，无静默丢段；队列条目唯一）；`validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 提交 `83b812b6`（2026-11-22） |
| released | 是：0.15.0 起 | `git merge-base --is-ancestor 83b812b6 bb4f5ffb` 为真（`bb4f5ffb` = `chore(release): 0.15.0`）；release 记录 `.local/releases/release-0.15.0/index.md` 未逐条列 change |
| machine PASS | 是 | visual `GATE RESULT: 15/15 PASS（SKIP 0）`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/ux-improvements/progress-tail-candidates/gate-visual-approved.log`）；quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/ime-archive-dec08-gate-quick-r2.log`） |
| native PASS | 不适用自动化；Alex 日常使用陈述 | tasks 3.3 |
| archived | 是 | 归档提交 `443febf3`；`--archived` 2026-12-08 09:45 PASS（1 条 MODIFIED，对比 27 段） |

**归档后**：包装器输出 `+ 1 added` / `~ 1 modified` / `Totals: + 1, ~ 1, - 0, → 0` / `Specs updated successfully.`；修链 0 处，`openspec-links: PASS（校验 733 条相对链接，全部可达）`；归档后 `validate --all --strict` `Totals: 32 passed, 0 failed (32 items)`。
