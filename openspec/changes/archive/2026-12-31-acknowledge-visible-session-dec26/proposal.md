# Proposal: 只在当前会话内容显示后清除未读

- 日期：2026-12-26
- 节点 1：按 `AGENTS.md` 确定性缺陷自决。现有 `harness` 的「面板收起与跨 vault 的活动在场」「会话列表的后台状态与入口」已规定已读时机和标记，不修改规格或产品取舍。

## Why

会话收起期间完成后，重开可见正文，标题栏已恢复空闲，会话列表却仍显示「完成未读」。重开只通知了库级活动记录，按会话的未读仅在进入快照时清除，两个时机不等价。

## What Changes

对每个已知会话，资料库、会话身份与已显示的内容同时匹配才算查看。面板重开与快照返回的先后顺序不得影响结果。后台会话、隐藏的目标会话与来自别的库的记录不因当前面板显示而被确认。失败仍是失败，停止不自行产生或清除未读。

## Non-goals

不合并两套活动记录，不改变通知投递、列表排序、审批、运行、会话存储或读写授权。不改基线、文案、视觉样式。

## Impact

限制在现有会话面板的已读接线与合成浏览器场景。用带令牌的当前与后台会话、跨库切换和面板开合验证。

## 实施与验证边界

- 在现有浏览器夹具中复现。修前和验证日志在主仓 `.local/reports/session-visible-20261226.rEsgwk/`，正文可见而列表仍未读的合成图在 `.local/reports/unread-proof-20261226.eceOvm/current-hidden-with-text.png`。
- 会话活动记录已包含 viewed 事件，复用它，不建立新未读表。切入驻留会话时，目标令牌早于正文绑定；在接受进入快照并完成渲染之前，空面板不能确认已读。标题栏只补读当前会话空闲时仍有效的未读，不用会话账本替代当前轮次相位。
- 合成浏览器覆盖会话行标记、标题栏和库切换，不能代替真实系统通知、原生键盘或实际模型执行。

## 节点 2：归档记录

实施提交 `7f6bfff04e0f6f134f56bd30aa4671d56b8a4849` 已有独立评审 clean / merge。审阅与门禁证据在主仓 `.local/reports/session-visible-20261226.rEsgwk/`。

| 状态 | 值 | 证据 |
|---|---|---|
| implemented | 是 | `3ca40392` 修正显示时机；`7f6bfff0` 修正旧快照失败后新结果的确认 |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0，见 `gate-final.log`；八项新场景和独立评审见 `gate-steps/visual-regression.log`、`review.md` |
| native PASS | 否 | 面板活动和跨库活动已可列为会话候选，仅完成离线对照；多会话还需前台及审批条件。三项均缺本版原生结果，候选不等于放行。 |
| archived | 否 | 待原生验证边界收口和独立归档放行 |

### 归档前：2026-12-31

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | `3ca40392`、`7f6bfff0`，均在 master |
| released | 否 | 本批不打包 |
| machine PASS | 是 | 见上表；本批另跑 `gate.sh quick`（读数见归档后段） |
| native PASS | 是 | `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-30-final/252-harness-activity-presence/status.txt` = PASS（前台）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-30-final/253-harness-vault-activity/status.txt` = PASS，前后台双条件一致；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-30-final/994-harness-multisession-dec16/status.txt` = PASS（同日修复废纸篓卡死后，修复提交 `7e792a59`）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-bg-coexist/253-harness-vault-activity/status.txt` = PASS（安装版在场，后台跑道） |
| archived | 否：待归档 | — |

1. **方案已批准**：节点 1（确定性缺陷自决，见头部）。实施期无扩 scope。
2. **独立评审**：本批非作者 reviewer（`reviewer-close`）在 tip `30f1b342` 结论 clean / merge，无 P1 / P2；其 P3 已按意见补改，补改后复核见归档后段。此前的评审：初审在 `3ca40392` 提出快照失败滞留风险，复审在 `7f6bfff0` 结论 clean / merge（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/session-visible-20261226.rEsgwk/review.md` 第 3 行）。
3. **tasks**：6 项全部勾选。
4. **门禁与真机证据**：见上表。边界：三项原生场景证明没有回归，但都没有断言「重开后会话列表行不再显示完成未读」；缺陷已修好由浏览器夹具的机器门禁证明（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/session-visible-20261226.rEsgwk/gate-steps/visual-regression.log`），不在原生证据里。原生证据的打包构建未记构建提交，按时间在 `7e792a59` 之后。
5. **规格对账（归档前读数，2026-12-31）**：零 delta（无 `specs/` 目录）。`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 4 份 delta，1 条 MODIFIED，对比 51 段，无静默丢段；归档队列 4 项已完成 change 均有唯一条目）`；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 40 passed, 0 failed (40 items)`；`bash scripts/gate.sh quick` → `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual 依赖未装，本批不改视觉）。

### 归档后：2026-12-31

- 补改后复核：非作者 reviewer（`reviewer-close`）在 tip `a3897ab5` 确认 clean / merge，四份可归档。
- 归档提交 `47d69d38`（零 delta，living spec 无改动）。
- `node scripts/openspec-archive.mjs acknowledge-visible-session-dec26` 退出码 0：`Task status: ✓ Complete`；`Change 'acknowledge-visible-session-dec26' archived as '2026-12-31-acknowledge-visible-session-dec26'.`。
- 修链与门禁：`归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- `node scripts/openspec-archive-check.mjs --archived acknowledge-visible-session-dec26` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-31-acknowledge-visible-session-dec26 没有 specs/ 增量，无需对账）`。
- `docs/backlog.md` 归档跟踪队列里本 change 的条目随归档核销删除。
