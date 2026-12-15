# Change: add-harness-session-picker-key-dec15

- 状态: 已归档（2026-12-15）
- 节点 1：通过（Alex 2026-12-15「采纳。请你安排。」）
- 节点 2：五要件齐由编排方归档——独立评审 reviewer-dec15 clean-with-nits（评审 tip 284cc66a，nit 由 45c03d15 只改注释修正）；tasks 7/7；quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`、visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`；真机 1302 1/1 PASS（worktree 下 .local/acceptance/2026-12-15/）；9 张基线 Alex 过目「基线更新」；合并 1f700114
- 键位裁决：⌘⇧H（Alex 2026-12-15「采纳推荐」）

## Why

切换 harness 会话现在只能用鼠标点标题栏的会话段。会话浮层本身已支持键盘上下选择与 Enter 恢复（统一导航合同，src/popup-nav.ts），缺的只是一个打开它的键位。

## What Changes

- 新增全局命令 `harness.sessions`，默认绑定 `Cmd-Shift-H`（作用域 global：编辑器、文件树、搜索框、浮层、harness composer 持焦时都能按）。
- 行为：harness pane 未打开时先打开 pane 再展开会话浮层；浮层已展开时再按一次收起（与点击会话段同一条 toggle 路径）。键盘展开后焦点落在浮层第一项，之后沿用浮层既有的键盘导航、Enter 恢复、Escape 收起。
- 命令进命令面板（labelKey 新增中英文案），键位字形从默认绑定表派生。
- 空 transcript 的 tips 增加第三条「⌘⇧H 切换会话」，字形同样从绑定表派生。

## 不做什么

- 不改会话浮层的内容、排序、删除与恢复语义。
- 不引入多键序列（如 `C-x b`）。
- 不加「上一个 / 下一个会话」循环切换命令。

## 冲突复核

- 默认绑定表内无 `Cmd-Shift-H` 占用（2026-12-15 逐条核对 src/keys.ts）。
- macOS 系统级无 ⌘⇧H 全局快捷键；Finder 的「前往个人文件夹」只在 Finder 内生效。WKWebView 不预占该组合（真机验收场景核对）。

## 影响面

- `src/keys.ts`（绑定表 + 文档条目）、`src/command-meta.ts`、`src/main.ts`（命令路由）、`src/harness-panel.ts`（对外 `openSessions()` 与 tips 第三条）、`src/copy-data.ts` 与 `文案-Copy.md`（新文案）。
- 测试：单测（绑定冲突 / 命令登记）、视觉场景（tips 三条 + 键盘展开焦点）、真机验收场景（WKWebView 下 ⌘⇧H 可达）。
