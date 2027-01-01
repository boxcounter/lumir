# Lumir 命令与默认键位

写法：Cmd=⌘ Ctrl=⌃ Alt=⌥ Shift=⇧；含 Alt 的键写物理键名（Alt-KeyS = ⌥S）。「（无默认键位）」= 默认不占键，用户可经 config 的 keys 绑定。

用户配置的 keys（settings_read 键 keys）= 覆盖表：「键位 → 命令 id」把该键位改绑到该命令，「键位 → null」解绑该键位；覆盖只换这一个键位，其余默认键位照常有效。所以某命令的生效键位 = 下表默认键位去掉被解绑 / 被改绑走的键位，再加上覆盖里指向它的键位。

| 命令 id | 默认键位 | 说明 |
|---|---|---|
| `app.describe-bindings` | `Cmd-/` | 键位速查 |
| `app.quick-open` | `Cmd-p` | 快速打开文件 |
| `app.search-open` | `Cmd-f` | 文件内查找 |
| `app.search-replace-open` | `Cmd-Alt-KeyF` | 查找并替换 |
| `app.settings-open` | `Cmd-,` | 设置面板 |
| `block.copy` | （无默认键位） | 复制整块 |
| `code-block.toggle-fullscreen` | （无默认键位） | 代码块全屏 |
| `document.change-next` | （无默认键位） | 下一处改动 |
| `document.change-prev` | （无默认键位） | 上一处改动 |
| `document.changes-seen` | （无默认键位） | 看过了（清除改动标记） |
| `document.save` | `Cmd-s` | 保存文件 |
| `document.save-all` | （无默认键位） | 保存全部 |
| `editor.cursor-backward` | `Ctrl-b` `ArrowLeft` | 后移一个字符 |
| `editor.cursor-down` | `ArrowDown` `Ctrl-n` | 下移一行 |
| `editor.cursor-forward` | `Ctrl-f` `ArrowRight` | 前移一个字符 |
| `editor.cursor-up` | `ArrowUp` `Ctrl-p` | 上移一行 |
| `editor.delete-char-backward` | `Ctrl-h` | 删除前一个字符 |
| `editor.delete-char-forward` | `Ctrl-d` | 删除后一个字符 |
| `editor.delete-word-backward` | `Alt-Backspace` | 删除前一个词 |
| `editor.delete-word-forward` | `Alt-KeyD` `Alt-Delete` | 删除后一个词 |
| `editor.extend-char-backward` | `Ctrl-Shift-b` | 扩选前一个字符 |
| `editor.extend-char-forward` | `Ctrl-Shift-f` | 扩选后一个字符 |
| `editor.extend-line-down` | `Ctrl-Shift-n` | 向下扩选一行 |
| `editor.extend-line-end` | `Ctrl-Shift-e` | 扩选到行尾 |
| `editor.extend-line-start` | `Ctrl-Shift-a` | 扩选到行首 |
| `editor.extend-line-up` | `Ctrl-Shift-p` | 向上扩选一行 |
| `editor.extend-word-backward` | `Alt-KeyB` | 向前扩选一个词 |
| `editor.extend-word-forward` | `Alt-KeyF` | 向后扩选一个词 |
| `editor.focus-block-scroll` | `Ctrl-Alt-KeyS` | 聚焦块滚动区 |
| `editor.goto-line` | `Alt-KeyG` | 跳到指定行 |
| `editor.keyboard-quit` | `Ctrl-g` | 取消选择 |
| `editor.kill-line` | `Ctrl-k` | 剪切到行尾 |
| `editor.line-end` | `Ctrl-e` | 移到行尾 |
| `editor.line-start` | `Ctrl-a` | 移到行首 |
| `editor.list-indent` | `Tab` | 缩进列表行 |
| `editor.list-outdent` | `Shift-Tab` | 凸排列表行 |
| `editor.recenter` | `Ctrl-l` | 光标居中 |
| `editor.redo` | `Cmd-Shift-z` `Ctrl-Alt-Minus` | 重做 |
| `editor.scroll-page-down` | `Ctrl-v` | 向下翻页 |
| `editor.scroll-page-up` | `Alt-KeyV` | 向上翻页 |
| `editor.select-all` | `Cmd-a` | 全选 |
| `editor.table-extend-backward` | `Shift-ArrowLeft` | 表格内向左扩选 |
| `editor.table-extend-down` | `Shift-ArrowDown` | 表格内向下扩选 |
| `editor.table-extend-forward` | `Shift-ArrowRight` | 表格内向右扩选 |
| `editor.table-extend-up` | `Shift-ArrowUp` | 表格内向上扩选 |
| `editor.transpose-chars` | `Ctrl-t` | 交换相邻字符 |
| `editor.undo` | `Cmd-z` `Ctrl-/` `Ctrl-_` | 撤销 |
| `editor.widget-escape` | `Escape` | 退出块滚动区 |
| `editor.widget-scroll-end` | `End` | 块滚动到末尾 |
| `editor.widget-scroll-home` | `Home` | 块滚动到开头 |
| `editor.widget-scroll-left` | （无默认键位） | 块滚动到左侧 |
| `editor.widget-scroll-right` | （无默认键位） | 块滚动到右侧 |
| `editor.yank` | `Ctrl-y` | 粘贴（yank） |
| `harness.new-session` | `Cmd-Shift-N` | 新建 Harness 会话 |
| `harness.sessions` | `Cmd-Shift-H` | 展开或收起 Harness 会话列表 |
| `harness.toggle` | `Cmd-Shift-A` | 打开或收起 Harness 面板 |
| `link.actions` | `Alt-Enter` | 链接操作菜单 |
| `link.follow` | `Cmd-Enter` | 打开链接 / 查看图片 |
| `nav.back` | `Cmd-[` | 后退 |
| `nav.forward` | `Cmd-]` | 前进 |
| `pane.close` | `Alt-KeyW` | 关闭窗格 |
| `pane.other` | `Alt-KeyO` | 切到另一个窗格 |
| `pane.split` | `Alt-KeyS` | 拆分窗格 |
| `tab.close` | `Cmd-w` | 关闭标签 |
| `tab.goto-1` … `tab.goto-9` | Cmd-1 Cmd-2 Cmd-3 Cmd-4 Cmd-5 Cmd-6 Cmd-7 Cmd-8 Cmd-9 | 跳到第 N 个标签 |
| `tab.next` | `Ctrl-Tab` `Cmd-}` `Cmd->` | 下一个标签 |
| `tab.prev` | `Ctrl-Shift-Tab` `Cmd-{` `Cmd-<` | 上一个标签 |
| `tab.toggle-pin` | （无默认键位） | 固定 / 取消固定标签 |
| `table.toggle-fullscreen` | （无默认键位） | 表格全屏 |
| `table.toggle-fullscreen-wrap` | （无默认键位） | 表格全屏折行 |
| `toc.toggle` | `Cmd-Shift-o` | 打开大纲 |
| `vault.switcher` | `Cmd-o` | 切换 vault |
| `view.language-cycle` | `Cmd-Shift-L` | 切换界面语言 |
| `view.text-scale-down` | `Cmd--` | 缩小文字 |
| `view.text-scale-reset` | `Cmd-0` | 重置字号 |
| `view.text-scale-up` | `Cmd-=` `Cmd-+` | 放大文字 |
| `view.theme-cycle` | `Cmd-Shift-T` | 切换主题 |
| `view.toggle-code-block-wrap` | （无默认键位） | 切换代码块折行 |
| `view.toggle-line-numbers` | （无默认键位） | 切换行号显示 |
| `view.toggle-line-wrap` | （无默认键位） | 切换折行 |
| `view.toggle-sidebar` | `Cmd-b` | 收起或展开左栏 |
