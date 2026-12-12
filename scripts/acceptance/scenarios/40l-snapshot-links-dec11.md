---
# change align-snapshot-link-activation-dec11（ADR 0010 对齐链第 2 环）：表格全屏快照里的链接可激活。
# 编号按「相关既有场景 + 小写字母后缀」约定取 40l（item 取既有的 40）。
#
# **待真机时段（只写不跑）**：本场景由实现 mission 起草，按任务口径没有在真机上执行过。两处需首次真机跑时校准：
#   ① 链接的点击落点：快照里的链接没有自己的 AX 节点（与编辑器正文同），按快照表（AXTable）的 bbox 比例取点
#      （dx / dy 是按 fixture 的列宽估的：右列左缘约 0.3、链接文字在其左侧约 0.25 宽；两行各占 1/3 高）；
#   ② 「Tab 在链接间循环」不入本场景：press_key("tab") 在 WKWebView 通道不可达（scripts/acceptance/README.md「Tab /
#      Shift-Tab 不可达」条）；键盘路径的判据在 tests/visual/scenes/m240-table-fullscreen.spec.ts 的 6.4（chromium）。
# 光标形状 / 手形不在 AX 树里，归 probes（scripts/acceptance/probes/link-activation.md 的待真机清单）。
id: "40l-snapshot-links-dec11"
item: 40
tier: full
title: 表格全屏快照里的链接：外链弹菜单（遮罩不收、无编辑项）、Esc 分层关闭、内部链接先收遮罩再就地跟随
fixtures: [table-fullscreen-links.md, table-fullscreen.md]
open: table-fullscreen-links.md
marker: "表格全屏链接场景"
config:
  keys: { "Cmd-j": "table.toggle-fullscreen" }
steps:
  - name: 基线：记录磁盘文件 sha256/mtime（全程不改写源文件）
    do: record
    file: table-fullscreen-links.md
    as: doc
    expect:
      - label: 磁盘基线已记下
        file: { path: table-fullscreen-links.md, exists: true }

  - name: caret 进表并打开全屏（⌘J）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.5
    dy: 0.2
    expect:
      - label: caret 已进表（grid 表仍在）
        ax: { has: "Markdown 表格 1" }
  - name: 执行 table.toggle-fullscreen
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩打开（模态接管：标签栏从 AX 树里消失）
        ax: { not: "关闭 table-fullscreen-links.md" }
      - label: 快照表几何非零
        ax: { count: { pattern: "/AXTable \\(Markdown 表格 1\\) @\\d+,\\d+ [1-9]\\d*×[1-9]\\d*/", exact: 1 } }
      - shot: 遮罩打开

  - name: 普通点击快照里的外链（第 2 行右列）：弹出链接菜单，遮罩不收
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.45
    dy: 0.5
    expect:
      - label: 菜单出现（读屏名「链接操作」）
        ax: { has: "链接操作" }
      - label: 首行是完整 URL
        ax: { has: "https://example.invalid/snap" }
      - label: 项集：打开项与复制项
        ax: { has: "在浏览器打开" }
      - label: 只读面没有「编辑链接」项
        ax: { not: "编辑链接" }
      - label: 遮罩仍开着（快照遮罩组仍在：AXGroup (Markdown 表格 1) @0,0；菜单挂 body 层会让标签栏短暂回到 AX 树，不作判据）
        ax: { has: "/AXGroup \\(Markdown 表格 1\\) @0,0/" }
      - label: 弹菜单不是打开：没有任何打开尝试的诊断事件
        file: { path: "env:logs/*.jsonl", not: '/"event":"link_open".*"category":"external"/' }
      - shot: 外链菜单

  - name: Esc 只关菜单（分层关闭）
    do: key
    key: "escape"
    expect:
      - label: 菜单已关闭
        ax: { not: "链接操作" }
      - label: 遮罩仍开着
        ax: { not: "关闭 table-fullscreen-links.md" }
      - shot: Esc 之后

  # 窗口失活探针（评审 r1-delta2 (3) 补强）：证明窗口真的失活过（link_open 事件 + 前台读数）、遮罩组正向在场、
  # 焦点仍在链接上、键入不穿透。外链用 example.invalid（无害：浏览器只显示解析失败页）。
  - name: 探针：点外链弹菜单，执行「在浏览器打开」（系统浏览器被激活）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.45
    dy: 0.5
    expect:
      - label: 菜单出现
        ax: { has: "链接操作" }
  - name: 点「在浏览器打开」项
    do: clickInNode
    target: { role: "AXMenuItem", any: "在浏览器打开" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: 菜单已关闭（执行项后）
        ax: { not: "链接操作" }
  - name: 等浏览器激活与 link_open 事件落定
    do: sleep
    ms: 1500
    expect:
      - label: 真的打开过外链（link_open category=external outcome=opened）
        file: { path: "env:logs/*.jsonl", has: '/"category":"external".*"event":"link_open".*"outcome":"opened"/' }
  - name: 读前台（应非 Lumir——系统浏览器已激活）
    do: frontmost
  - name: 探针：切回 Lumir 窗口
    do: focusWindow
    expect:
      - label: 遮罩组正向在场（AXGroup Markdown 表格 1 @0,0）
        ax: { has: "/AXGroup \\(Markdown 表格 1\\) @0,0/" }
      - label: 焦点在外链上（AXGroup 名称 = URL）
        ax: { focused: { role: "AXGroup", name: "https://example.invalid/snap" } }
      - shot: 切回后
  - name: 读前台（应已切回 Lumir）
    do: frontmost
  - name: 按一个字符 x（遮罩持焦时不应穿透进编辑器）
    do: key
    key: "x"
    expect:
      - label: 文档未变（x 未穿透；编辑器内容在遮罩下不可读，磁盘是权威信号）
        file: { path: table-fullscreen-links.md, unchangedSince: doc }
      - label: 遮罩仍开着
        ax: { has: "/AXGroup \\(Markdown 表格 1\\) @0,0/" }
  - name: Esc 收尾（退出遮罩）
    do: key
    key: "escape"
    expect:
      - label: 遮罩已退场
        ax: { has: "关闭 table-fullscreen-links.md" }

  - name: 普通点击快照里的内部链接（第 3 行右列）：先收遮罩，再在当前标签就地跟随
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.5
    dy: 0.83
    expect:
      - label: 遮罩已退场（标签栏回到 AX 树）
        ax: { has: "关闭 table-fullscreen.md" }
      - label: 当前标签已就地换成目标文档（旧文档的标签不再在场——没有新开第二个标签）
        ax: { not: "关闭 table-fullscreen-links.md" }
      - label: 目标文档正文在场
        editor: { has: "表格全屏场景" }
      - label: 焦点交给目标文档的编辑器
        ax: { focused: "AXTextArea" }
      - shot: 跟随之后

  - name: 全程不改写源文件
    expect:
      - label: 磁盘文件 sha256 与基线相同
        file: { path: table-fullscreen-links.md, unchangedSince: doc }
---

表格全屏快照里的链接激活（ADR 0010 对齐链第 2 环，change align-snapshot-link-activation-dec11）的真机判据。

## 与视觉场景的分工

- 手势表的全部细节（⌘-点击新标签、⌘⏎ / Enter、⌃-点击让开、拖选不激活、图片单击放大、「每个手形元素都有主动作」的
  普查）判在 `tests/visual/scenes/m240-table-fullscreen.spec.ts` 的 6.x 与 `m634-harness-block-fullscreen.spec.ts`
  （chromium + webkit，桩记账）。本场景只验**真实 WKWebView 下**两件事：外链菜单叠在遮罩之上并带正确 AX 名，内部
  链接先收遮罩再就地跟随（含焦点交接）。
- 「遮罩开着」沿用 40 号的口径：快照表几何非零 + 标签栏节点从 AX 树消失两条一起钉。
- 菜单项**不执行**：「在浏览器打开」会真的唤起系统浏览器；打开项的接线判在视觉场景（桩记账 `open_external_url`）。

## 待真机时段

首次真机跑要核对：点击落点（dx / dy）是否落在链接文字上；菜单是否叠在遮罩之上（AX 里「链接操作」是否可读）；
Esc 是否先关菜单（遮罩保持）。落点偏了只会假红（点到空白什么都不弹），不会假绿。
