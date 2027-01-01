# Proposal: 行号 gutter 右键菜单开着时标出被右键的那一行

- Change ID: `mark-gutter-menu-line-jan01`
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> 节点 1（提案评审）：**通过**——Alex 2027-01-01 对齐会话逐条确认裁决表后说「开工，全部都可以安排了」。
> 本项是该表的 F 项，裁决原文：「菜单开着时，被右键的那一格行号换底色；菜单关闭即恢复」。范围严格限于这一句。

## Why

Alex 反馈（2027-01-01）：行号 gutter 右键弹出复制菜单后，gutter 本身没有任何视觉变化，看不出菜单作用在哪一行。
现状（living spec `keymap-commands`「行号 gutter 的右键复制」，change `gutter-copy-menu-dec20` 落地）：菜单在指针处弹出，
右键只读、零副作用，但没有「作用行」的提示；右键的若恰好是当前行，当前行行号的底色与菜单无关，也不能当提示。
文件树右键菜单早有同类提示（菜单作用行 `is-menu-target`），gutter 菜单缺这一块。

## What Changes

1. 菜单开着时，被右键的那一格行号 SHALL 换底色：底色取既有 token `--sel-band`（编辑器选区带），文字取 `--text`，零新增色值。
2. 标记在场期严格等于「菜单开着」：菜单确实弹出后才出现；执行菜单项、Esc / ⌃G、点菜单外、焦点移出、被新菜单替换，任一路径关闭即恢复。同一时刻至多一格。
3. 三主题（light / dark / eink）、两模式（md / 只读 code）同一口径；右键当前行时显示作用行底色。
4. 标记只改颜色，不改行号格的盒几何；不改文档、选区、dirty、撤销栈、滚动位置（唯一的事务只携带标记状态）。

## Non-goals

- 不标正文行（只标行号格），不加动画，不改菜单本身的外观与项集。
- 不新增命令、键位、配置项或文案。
- 不改行号 gutter 的在场合同（`[ui] line_numbers` 两档、`⌥G` 临时档、无标签 pane 无 gutter）。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）」整条替换：新增「作用行标记」一段与两条 Scenario，零副作用段改准为「唯一允许的事务是标记」）。
- 影响的代码：新增 `src/gutter-menu-mark.ts`（StateField + CM `gutterLineClass`）；`src/editor.ts`（右键开菜单后标记、`onClose` 清除、baseTheme 样式）；`src/gutter-copy.ts`（端口 `open` 返回是否打开、请求带 `onClose`、标记 class 常量）；`src/gutter-copy-menu.ts`（teardown 调 `onClose`）；`src/main.ts`（透传 `onClose`、返回是否打开）。
- 测试与验收：新增 `tests/unit/gutter-menu-mark.test.ts`、`tests/visual/scenes/gutter-menu-mark-jan01.spec.ts`（chromium + webkit-realua）；新增真机场景 1375。
- 视觉：未被原型覆盖的可见变化（菜单开着时那一格变色）。既有像素基线都不含开着的菜单，预期无基线变化；改前 / 改后截图交 Alex 过目。
