# Proposal: 修复表格与代码块全屏「每次打开的初始滚动位置」缺陷

- Change ID: `fix-fullscreen-scroll-origin-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

你在桌面应用里观察到的现象是真实缺陷：打开表格 A 的全屏查看，横向滑到中间，关掉，再打开表格 B 的全屏查看，B 停在中间位置而不是最左。经探针复现与定位，代码块全屏有同一缺陷。

根因一句话：打开全屏时把滚动位置清零的代码，在「遮罩还处于隐藏状态」时执行；对隐藏元素设置滚动位置是空操作，浏览器不记录它；关闭时浏览器保存滚动位置、下次显示时恢复，于是 A 的位置带给了 B。

一个出人意料的发现：这个缺陷不是 macOS 系统 WebKit 独有，Chromium 和 WebKit 都会复现（探针读数两引擎都泄漏）。现有视觉测试没抓到，是因为它只测了「宽表之后接窄表」，窄表没有横向溢出，恢复的位置被自动钳到 0，恰好掩盖了缺陷。

## What Changes

1. `editor-live-preview`「表格放大全屏查看」MODIFIED：补一条不变量——每次打开遮罩时，内容器的初始滚动位置恒为原点（横向与纵向都是 0），与上一次打开无关。
2. `editor-live-preview`「代码块放大全屏查看」MODIFIED：补同一条不变量。

不变量条款见 `specs/editor-live-preview/spec.md`；修复方向（为什么把清零挪到显示之后）与测试计划见 `design.md`。

## Non-goals

- 不改变打开即持焦、关闭交还焦点、关闭时清选区这三条既有时序的语义（修复只是把清零动作挪到显示之后）。
- 不改变全屏内容的来源（表格深克隆 / 代码块按行重建）、不缩放、折行口径。
- 不新增任何配置项或命令。
- 不碰表格选区（`impl-table-selection-shape-dec10` 另一条线）的实现。

## Impact

- 影响的 specs：`editor-live-preview`（两个 MODIFIED requirement）。
- 影响的代码/系统：`src/table-fullscreen.ts` 与 `src/code-block-fullscreen.ts` 的遮罩装配——把滚动清零从「加载内容」挪到「显示遮罩」；纯前端，不动 Rust。
- 关联约束：ADR 0003 §3（不改写源文件）；ADR 0002 §6（打开路径零新增工作，清零本就存在、只是挪位置）。
- 依赖：无代码依赖；与表格选区 change 无文件重叠。

## 节点 1：提案评审（2026-12-11 已裁决）

Alex 原话：「批准。」（2026-12-11 21:00）。无价值/行为裁决点——把「每次打开都从原点开始」这一显然正确的不变量补进规格并修实现。依 AGENTS.md「已裁决事项不等开工口令」，实现随节点 1 通过后立项。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `e3165492`；分支 `impl-fix-fullscreen-scroll-origin-dec11`） | 实现面评审 r3 clean 绑 `112ac230` + r3-delta clean 绑 `1dd7b4aa` |
| released | 否：本批不打包 | — |
| machine PASS | 是（quick 15/15 + visual 16/17，唯一红为环境 INVALID） | gate quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0；gate visual 16/17，唯一红 `editing-oracle.spec.ts:1099` chromium settle 63.8ms，判环境 INVALID（`.local/reviews/dogfood-dec11/decision-log.md` 03:55、`.local/probes/ime-oracle-dec11/report.md`） |
| native PASS | 是：40o / 62o PASS + master 反向必红 FAIL + 回扫 40/223/227 PASS | `.local/acceptance/2026-12-12/{40o-fullscreen-scroll-origin,62o-fullscreen-scroll-origin-codeblock}/status.txt` = PASS；`red/{40o-fullscreen-scroll-origin,62o-fullscreen-scroll-origin-codeblock}/status.txt` = FAIL（反向必红）；回扫 `40-table-fullscreen-view` / `223-harness-block-fullscreen` / `227-fullscreen-select-esc` = PASS |
| archived | 是（归档提交 `5eae4613`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 38 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11「批准。」，记录于 proposal「节点 1」节。实现期无静默扩 scope——diff 只含滚动清零挪到 show 之后（`src/table-fullscreen.ts` / `src/code-block-fullscreen.ts`）、m240/m277 原点断言、40o/62o 真机场景 + 读数通道，与「What Changes / Non-goals」一致（独立评审 r1→r3 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix → r1-delta needs-fix → r2 needs-fix → r3 clean（无 P1/P2，P3×1）+ r3-delta clean（`.local/reviews/dogfood-dec11/review-fs-scroll-r1.md` / `-r1-delta.md` / `-r2.md` / `-r3.md`），评审面 `112ac230`、r3-delta `1dd7b4aa`。tip 之后 `084180d1`（r3 P3-1 的 `moved: true` → 分轴写法，纯措辞）+ `c119e44d`（tasks 4.4 勾选，文档）。
3. **tasks 完成**：tasks.md 17 项全勾（4.4 真机 40o/62o PASS + master 反向必红判红、5.5 节点 2 记录已填）；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。visual 唯一红项按「失败与 finding 归类」计**环境 INVALID**（负载敏感阈值 flake，master 既有）。基线零更新。
5. **规格对账（归档前读数）**：editor-live-preview 2 条 MODIFIED（`表格放大全屏查看`、`代码块放大全屏查看`，各补「每次打开的初始滚动位置为原点」scenario）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。本 change 是有序链首环：`propose-table-fullscreen-wrap-dec11`（叠在本分支上）与它 MODIFIED 同一条 requirement，本环 MUST 先归档、提交并 `--archived` PASS 后，下一环才可归档。

### 归档后 — 2026-12-12：

- 合并提交：`e3165492`（`git merge --no-ff`，五要件指针见提交信息；本分支基于 master `1551bf33`，无冲突）。
- 归档提交：`5eae4613`（父提交 `e3165492`）；归档目录 `openspec/changes/archive/2026-12-12-fix-fullscreen-scroll-origin-dec11/`，并入后的 living spec `openspec/specs/editor-live-preview/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-fullscreen-scroll-origin-dec11`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`~ 2 modified`）；`Totals: + 0, ~ 2, - 0, → 0`；`Change 'fix-fullscreen-scroll-origin-dec11' archived as '2026-12-12-fix-fullscreen-scroll-origin-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-fix-fullscreen-scroll-origin-dec11：2 条 MODIFIED，对比 38 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 有序链下一环：`propose-table-fullscreen-wrap-dec11`（叠在本分支上）待归档；本环已归档 + `--archived` PASS，其基线（并入后 living spec）可信，下一环可据此归档。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`，无新建 living spec）。
