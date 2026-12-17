---
id: "1307-workspace-tips-file-tree-dec17"
item: 1307
tier: full
title: 使用小贴士：content pane 六条含文件树 ⌘ B；Harness 空态同式两条，无摘录到对话
fixtures: [goto-line-long.md]
open: goto-line-long.md
marker: "段一"
# change harness-composer-and-tips-dec17 的真机半边（(c) 段）。关掉最后一个标签得到空工作区：共享 tips 现在有六条，
# 末位「文件树」带右侧键位 ⌘ B；再开 harness（空 transcript）：Harness 空态用同一份列表样式，只有 Harness 面板 /
# Harness 会话两条，旧的「摘录到对话 / 选中文本」手势行已退场。同样式（计算样式逐项一致）归
# tests/visual/scenes/harness-composer-tips-dec17.spec.ts，真机只判 AX 可读的文字与在场性。
steps:
  - name: 关掉最后一个标签，回到共享空工作区
    do: key
    key: "cmd+w"
    expect:
      - label: 标题在场
        ax: { has: "使用小贴士" }
      - label: 第六条「文件树」标题与说明在场
        ax: { has: "文件树" }
      - label: 文件树条目说明
        ax: { has: "收起或展开左侧文件树。" }
      - label: 右侧键位 ⌘ B
        ax: { has: "⌘ B" }
      - shot: 01-六条
  - name: ⌘⇧A 打开 harness pane（空 transcript）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: Harness 空态的两条 tips
        ax: { has: "Harness 会话" }
      - label: 旧手势行已退场
        ax: { not: "选中文本 →" }
      - shot: 02-harness空态
---

# 1307-workspace-tips-file-tree-dec17

## 未覆盖（如实）

本场景在本次实现中尚未做真机 PASS 运行（实现 worker 无桌面会话），状态写作「未验」。
