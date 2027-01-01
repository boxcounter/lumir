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

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支） | 分支 `feat/harness-new-session-key-jan01`，见完工报告 |
| released | 否 | 本批不打包 |
| machine PASS | 见 tasks 3.x | `GATE RESULT` 原文见完工报告 |
| native PASS | 否：待 lead 合并后统一真机跑批 | 场景 1370、722 |
| archived | 否：待归档 | — |
