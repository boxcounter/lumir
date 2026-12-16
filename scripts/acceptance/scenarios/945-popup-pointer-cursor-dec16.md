---
id: "945-popup-pointer-cursor-dec16"
item: 945
tier: full
title: 浮层列表只有一个游标：指针真实移动接管游标，Enter 作用于指针所在行；键盘移动后静止指针不夺游标（大纲浮层；change popup-nav-pointer-cursor-dec16）
fixtures: [toc-outline.md]
open: toc-outline.md
marker: "第一部分说明段落"
steps:
  - name: 就绪起点
    do: settle
    expect:
      - label: 编辑器已装载本 fixture
        editor: { has: "第一部分说明段落" }

  - name: ⌘⇧O 键盘打开大纲（游标初态 = 当前段「第一部分」）
    do: key
    key: "cmd+shift+o"
    expect:
      - label: 浮层已展开
        ax: { has: "⌃N⌃P 选择" }

  # 真实指针通道（do: hover = CGEvent mouseMoved；节点形态的 click 走 AXPress 不产生指针事件，不能用来测指针移动）。
  # 先 park 再移（README hover 条），所以这一步产生的是坐标真实变化的 mousemove。
  - name: 指针真实移动到「乙小节」条目上（浮层列表里的那一个，nth 1）
    do: hover
    target: { role: AXStaticText, name: "^乙小节$", nth: 1 }
    expect:
      - label: 浮层仍开着（指针移动不关闭、不跳转）
        ax: { has: "⌃N⌃P 选择" }
      - label: 编辑器正文不变（指针移动不碰文档）
        editor: { has: "第一部分说明段落" }
      - shot: 指针接管游标

  - name: Enter 作用于指针所在行（游标已被指针接管）——若游标仍在初态，会跳到「第一部分」
    do: key
    key: "return"
    expect:
      - label: 浮层已收起
        ax: { not: "⌃N⌃P 选择" }
      - label: 位置指示换成乙小节（Enter 执行的是指针所在行）
        ax: { has: "第一部分 › 乙小节" }

  - name: ⌘⇧O 再开（游标初态 = 当前段「乙小节」；指针静止在原处，不夺游标）
    do: key
    key: "cmd+shift+o"
    expect:
      - label: 浮层已展开
        ax: { has: "⌃N⌃P 选择" }

  - name: ↓ 键盘把游标移到下一条（指针没动）
    do: keys
    keys: ["Down"]

  - name: Enter 作用于键盘游标，静止指针不夺游标
    do: key
    key: "return"
    expect:
      - label: 浮层已收起
        ax: { not: "⌃N⌃P 选择" }
      - label: 位置指示是「乙小节」的下一条（乙小节细节），不是指针静止处的那一行
        ax: { has: "乙小节 › 乙小节细节" }

  - name: Esc 路径不变：再开再关
    do: key
    key: "cmd+shift+o"
    expect:
      - label: 浮层已展开
        ax: { has: "⌃N⌃P 选择" }

  - name: Esc 关闭
    do: key
    key: "escape"
    expect:
      - label: 浮层已收起
        ax: { not: "⌃N⌃P 选择" }
---

## 判据说明

统一导航合同「指针接管游标」条款的真机判据（真实 WKWebView 的指针事件链；合成矩阵见 tests/visual/scenes/popup-nav-matrix.spec.ts）：
指针真实移动把游标交给指针所在行，Enter 作用于它；键盘移动游标后静止指针不夺游标。覆盖面只取大纲浮层：
其余持焦列表类共用同一份 helper（src/popup-nav.ts），差异只在行映射，已由矩阵场景在 chromium 与 webkit 下逐个钉住。
未覆盖（不写「已验」）：滚动搬行到静止指针下的 WKWebView 同坐标补发（需要长列表 fixture）、筛选输入期间静止指针、vault 删除确认。

## 环境与副作用

- 不写 vault 文件、不发消息；合成 vault `/tmp/lumir-m102-acceptance`，真实 vault 与 `~/.config/lumir` 全程不读写；1420 不碰。
- hover 通道会移动真实光标，要求 Lumir 在前台（拿不到前台是环境项，整场 INVALID）。

## 本场景会真唤起系统应用吗

不会。本场景不打开外链、不调用系统默认应用。
