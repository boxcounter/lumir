# Tasks: add-harness-session-picker-key-dec15

## 1. 实现

- [x] 1.1 `src/keys.ts` 登记 `Cmd-Shift-H` → `harness.sessions`（global）与文档条目；`src/command-meta.ts` 登记命令名与别名
- [x] 1.2 `src/harness-panel.ts` 暴露 `openSessions()`：复用会话段的 toggle 路径，键盘展开时聚焦第一项；`src/main.ts` 路由（pane 未开先开）
- [x] 1.3 空态 tips 第三条，字形经 `glyphForCommand("harness.sessions")` 派生；`src/copy-data.ts` 与 `文案-Copy.md` 新文案（zh / en）

## 2. 验证

- [x] 2.1 单测：绑定表无冲突、命令可经命令面板检索
- [x] 2.2 视觉场景：空态三条 tips（结构断言）；⌘⇧H 展开 / 再按收起 / composer 持焦不插字 / pane 未开先开
- [ ] 2.3 新增真机验收场景：WKWebView 下 ⌘⇧H 可达并能键盘恢复会话（场景 1302 已写、--check 通过；真跑被在场的安装版 Lumir 挡住，待 Alex 决定是否 --pause-installed）
- [ ] 2.4 `scripts/gate.sh quick` 与 `visual` 全绿；空态 tips 若改变整页基线，截图送 Alex 过目后再更新
