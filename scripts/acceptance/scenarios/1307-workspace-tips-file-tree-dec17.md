---
id: "1307-workspace-tips-file-tree-dec17"
item: 1307
tier: full
title: 使用小贴士：content pane 四条（含文件树 ⌘ B 与查看快捷键 ⌘ /）；Harness 空态同式三条（末位新建会话），无摘录到对话
fixtures: [goto-line-long.md]
open: goto-line-long.md
marker: "段一"
# change harness-composer-and-tips-dec17 的真机半边（(c) 段）+ change slim-chrome-tips-modeline-dec19（2026-12-19）：
# 关掉最后一个标签得到空工作区：共享 tips 改为四条（Outline / Quick open / File tree / View shortcuts），
# 第 3 条「文件树」右侧 ⌘ B，第 4 条「查看快捷键」右侧 ⌘ /（app.describe-bindings，Alex 2026-12-19 放行）；
# 旧三条（知识链接 / 拆分窗格 / 关闭窗格）退场。再开 harness（空 transcript）：Harness 空态用同一份列表样式，
# 只有 Harness 面板 / Harness 会话 / 新建会话三条（第 3 条随 change add-harness-new-session-tip-jan01 加入），旧的「摘录到对话 / 选中文本」手势行已退场。真机本轮未运行（实现 worker
# 无桌面会话；Alex 正在用电脑），只过静态校验；同样式（计算样式逐项一致）归
# tests/visual/scenes/harness-composer-tips-dec17.spec.ts，新四条的结构断言归 slim-chrome-tips-modeline-dec19.spec.ts。
steps:
  - name: 关掉最后一个标签，回到共享空工作区
    do: key
    key: "cmd+w"
    expect:
      - label: 标题在场
        ax: { has: "使用小贴士" }
      - label: 第三条「文件树」标题与说明在场
        ax: { has: "文件树" }
      - label: 文件树条目说明
        ax: { has: "收起或展开左侧文件树。" }
      - label: 右侧键位 ⌘ B
        ax: { has: "⌘ B" }
      - label: 第四条「查看快捷键」标题与说明在场
        ax: { has: "查看快捷键" }
      - label: 查看快捷键条目说明
        ax: { has: "打开键位速查，查看全部快捷键。" }
      - label: 右侧键位 ⌘ /
        ax: { has: "⌘ /" }
      - label: 旧三条不再出现（知识链接 / 拆分窗格 / 关闭窗格）
        ax: { not: "知识链接" }
      - label: 旧三条不再出现（拆分窗格）
        ax: { not: "拆分窗格" }
      - label: 旧三条不再出现（关闭窗格）
        ax: { not: "关闭窗格" }
      - shot: 01-四条
  - name: ⌘/ 打开键位速查（第 4 条快捷键的允许项）
    do: keys
    keys: ["cmd+/"]
    expect:
      - label: 键位速查面板在场（D63 面板标题；「键位速查」子串也被 tips 说明含，必须用面板专属串）
        ax: { has: "键位速查（生效中）" }
  - name: Escape 关闭键位速查，再 ⌘⇧A 打开 harness pane（空 transcript）
    do: key
    key: escape
    expect:
      - label: 键位速查已关闭
        ax: { not: "键位速查（生效中）" }
  - name: ⌘⇧A 打开 harness pane（空 transcript）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: Harness 空态的 tips：会话一条在场
        ax: { has: "Harness 会话" }
      - label: Harness 空态的 tips：第 3 条新建会话在场（change add-harness-new-session-tip-jan01）
        ax: { has: "开始新的对话。" }
      - label: 旧手势行已退场
        ax: { not: "选中文本 →" }
      - shot: 02-harness空态
---

# 1307-workspace-tips-file-tree-dec17

## 首次真机跑与修后状态（2026-12-19）

首次真机跑（lead 执行）16 断言 1 FAIL：Escape 后 `ax: { not: "键位速查" }` 被空态 tips 的说明「打开键位速查，查看全部快捷键。」
误匹配（文档文本里本就有该词，负向断言恒假红；同一串也让「面板在场」正向断言无区分度）。归类：**测试 oracle 缺陷**
（0 产品缺陷）。已改为面板专属标题 D63「键位速查（生效中）」做正 / 负判。静态校验通过，真机复跑待 lead 排期。
