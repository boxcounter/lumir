# Proposal: 新建 harness 会话快捷键 ⌘⇧N（行号开关让出默认键）

- Change ID: add-harness-new-session-key-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：通过。Alex 2027-01-01 对齐会话逐条确认批次裁决表后原话：「开工，全部都可以安排了」。本项即该表 D 行：「⌘⇧N，global 作用域（与 ⌘⇧A、⌘⇧H 同族）；pane 没开时先开 pane 再新建；效果与标题栏「新会话」钮同一路径。原来占 ⌘⇧N 的「切换行号」不再有默认键（仍可点 modeline 行号钮、可在 [keys] 自绑）」。范围严格限于此。

## Why

新建 harness 会话现在只能用鼠标点标题栏 harness 段的 ＋ 钮。打开面板（⌘⇧A）和切换会话（⌘⇧H）都有键位，新建会话缺一个。⌘⇧N 是「新建」的通行键，但它被行号开关占着；Alex 裁决把它让给新建会话。

## What Changes

- 新增全局命令 `harness.new-session`，默认绑定 ⌘⇧N（harness 的「新建会话的键盘入口」，ADDED）：pane 未开先开，再调用 ＋ 钮的同一个 `startNewSession`。
- `view.toggle-line-numbers` 保留，改为默认不绑键、登记进 `KEYLESS_COMMAND_IDS`；modeline 行号钮是默认入口，`[keys]` 可自绑（keymap-commands「行号开关命令」MODIFIED；ui-design-system「行号指示钮」MODIFIED，只改一条场景里的 ⌘⇧N）。
- 文案：新增 D1600（⌘⇧N 绑定来由，含三来源冲突核实）、D1601（命令标签）；原 D973（⌘⇧N 切行号的来由）零消费者退场、编号不复用。
- 重新生成 lumir skill 的 `references/keys.md` / `references/config.md` 与 skill-eval 题集。

## Non-goals

- 不改 ＋ 钮与新建会话本身的行为（焦点、composer 保留、原会话转后台、失败处理）。
- 不给行号开关另找默认键；不加新的空态 tips 条目（tips 只有 ⌘⇧A / ⌘⇧H 两条，不提行号）。
- 不做「用户配置里已有 ⌘⇧N 绑定」的迁移：`[keys]` 覆盖照常按键位替换。

## 冲突复核（⌘⇧N）

- 表内：改动后 `src/keys.ts` 里 `Cmd-Shift-N` 只指向 `harness.new-session`（单测钉住一条）。
- 原生菜单：muda 预置 accelerator 不含 ⇧⌘N；自定义菜单项不带 accelerator。
- macOS 系统级：2027-01-01 本机 `defaults export com.apple.symbolichotkeys`（macOS 27.3）63 条里没有 key code 45（N）的条目。

## Impact

- 影响的 specs：harness、keymap-commands、ui-design-system
- 影响的代码：`src/keys.ts`、`src/command-meta.ts`、`src/main.ts`、`src/harness-panel.ts`（句柄暴露 `startNewSession`）、`src/copy-data.ts` + `文案-Copy.md`；注释口径（`src/line-numbers.ts`、`src-tauri/src/config.rs`、`src/bindings/UiConfig.ts`、`docs/specs/config-reference.md`）
- 测试：单测 `tests/unit/keys.test.ts`；视觉新场景 `harness-new-session-key-jan01.spec.ts`，改 `m281-goto-line` / `code-pane-workspace` / `slim-chrome-tips-modeline-dec19` / `m133-describe-bindings`；真机场景新增 1370、改 722
- 视觉：无像素变化（键位面板行数 +1 只在交互态，未进整页基线）

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `7b486d63`（分支 `feat/harness-new-session-key-jan01` @ `9c6d988b`） |
| released | 否 | 本批不打包 |
| machine PASS | 是（含一项环境类放行） | 合并树整档 `scripts/gate.sh visual`：`94af53f3`（本批第一批合入后的集成树）上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`；最终合并树 `5ac21f72`（第二批合入后）上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1，唯一红项是 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」30.0s 超时（不属本批改动面），负载降到 1 分钟 < 4 后单跑 3 次全过（29.1s / 28.5s / 29.1s），编排方按**环境 INVALID（负载敏感）**放行，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`、`visual-r3.log`、`100k-reruns.log`（同目录）；同树 `gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（`m8-quick.log`）。该用例已按 Alex 2027-01-01 22:35「挪到性能档」另行处理。分支期：`9c6d988b` 上 `gate.sh quick` `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/new-session-key/gate-quick.log`）；分支整档 visual 只在 r1 前的 `5e312bf3` 上跑过，不作最终证据（评审 r2 P3-1 要求的新 tip 整档由上述集成树读数满足） |
| native PASS | 是 | 打包测试版 `com.lumir.app.acceptance`（构建自 master `8d01e289`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段；2027-01-01 21:37–22:25 跑批）；逐个读过 `status.txt`：1370 PASS、722 PASS（722 改为经 `[keys]` 把 ⌘⇧N 绑回行号开关）；目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/<场景 id>/status.txt`，汇总 `summary.md` / `results.json` |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 对齐会话裁决表 D 项，原话「开工，全部都可以安排了」（文首节点 1；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`）。无像素变化，不涉审美过目。未扩范围。
2. 独立评审：r2（**评审 tip `9c6d988b`** = 合并的分支 tip）verdict **nits**（无 P1 / P2）、合并建议 **merge**；唯一 P3-1（新 tip 上重跑整档 visual）由集成树读数满足（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-new-session-key/review-r2.md`，r1 在同目录）。
3. tasks：全部勾选。
4. 门禁与真机：见上表。反向必红见 tasks 3.5 指针。远端 CI（2027-01-01 22:3x 用 `gh run list --branch master` 现读）：`d901329d` 的 rust / docs-check / visual / perf 四条均 `completed success`；`8402fbeb` 的 docs-check / visual / perf 均 `success`（未改 rust.yml 路径，rust 不适用）；`8d01e289` 四条均 `success`（如 [rust](https://github.com/boxcounter/lumir/actions/runs/53146497068)、[docs-check](https://github.com/boxcounter/lumir/actions/runs/53146497191)）。
5. 规格对账：归档前（分支 `chore/archive-jan01-batch`）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。读数见下「归档后」前的提交说明与批次报告。harness 只 ADDED「新建会话的键盘入口」；keymap-commands「行号开关命令」与 ui-design-system「行号指示钮」只有本 change 改，无有序链依赖。后续 `add-harness-new-session-tip-jan01` 依赖本 change 的命令与默认绑定（非 requirement 基线依赖），排在本 change 之后。

**归档后**

- 包装器：`Totals: + 1, ~ 2, - 0, → 0`；`归档后修链 0 处（扫过 5 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 归档提交 `04d837b0`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-01-add-harness-new-session-key-jan01：2 条 MODIFIED，对比 49 段；人工恢复 0 段，声明认领 0 段）`（2027-01-01）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。
