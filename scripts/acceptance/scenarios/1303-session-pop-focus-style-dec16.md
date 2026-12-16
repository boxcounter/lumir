---
id: "1303-session-pop-focus-style-dec16"
item: 1303
tier: full
title: 会话浮层游标行与输入来源焦点框：鼠标关闭无框、键盘 Esc 关闭 1px currentColor、游标行 --sel + 内描边
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 空态 tips 第三条在场（change add-harness-session-picker-key-dec15）
        ax: { has: "选择并切换。" }

  - name: 输入提问（产生一个会话）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|hfocusalpha" }
    text: "hfocusalpha"
  - name: 发送
    do: key
    key: enter
  - name: 等回答到达且回合收口
    do: waitFor
    waitFor:
      has: ["验收回答：上下文已收到。"]
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 30000

  - name: 点「＋新会话」把源会话切成历史会话
    do: click
    target: { role: AXButton, name: "^新会话$" }
  - name: 等新会话空态
    do: waitFor
    waitFor:
      has: ["选择并切换。"]
    timeoutMs: 15000

  - name: 鼠标点开会话浮层
    do: click
    target: { role: AXPopUpButton, name: "^新会话" }
  - name: 等历史会话行出现
    do: waitFor
    waitFor:
      has: ["hfocusalpha"]
    timeoutMs: 15000
  - name: 鼠标再点会话名钮收起浮层
    do: click
    target: { role: AXPopUpButton, name: "^新会话" }
    settleMs: 400
  - name: 鼠标关闭后：来源 pointer，焦点元素（若有）无焦点框
    do: styleProbe
    style: { inputSource: pointer, outline: none }
    expect:
      - shot: 01-鼠标关闭后

  - name: ⌘⇧H 键盘展开会话浮层（焦点进游标行）
    do: keys
    keys: ["cmd+shift+h"]
  - name: 等历史会话行出现（键盘）
    do: waitFor
    waitFor:
      has: ["hfocusalpha"]
    timeoutMs: 15000
  - name: 游标行 = --sel 底 + inset 1px currentColor，不叠默认焦点框
    do: styleProbe
    style: { inputSource: keyboard, focusedClass: lumir-hp-sesspop-history, cursorRow: true }
    expect:
      - shot: 02-键盘游标行
  - name: Esc 关闭，焦点交还会话名钮
    do: key
    key: escape
  - name: 键盘关闭后：会话名钮 1px solid currentColor、offset 1px
    do: styleProbe
    style: { inputSource: keyboard, focusedClass: lumir-hp-session, outline: thin-currentColor }
    expect:
      - shot: 03-键盘关闭后
---

# 1303-session-pop-focus-style-dec16 —— 会话浮层的游标行与输入来源焦点框（真实 WKWebView）

## 本场景在验什么

change unify-selection-focus-style-dec16 的真机半边。缺陷现场是 WKWebView 把程序化交还焦点判成
`:focus-visible`（鼠标操作后会话名钮残留蓝框）；视觉场景
`tests/visual/scenes/selection-focus-style-dec16.spec.ts` 在 chromium / webkit-realua 上已判计算值，
本场景在真实 WKWebView 里各读一次：

- 鼠标点开再鼠标收起：`:root[data-input-source]` 为 pointer，焦点元素（若有）`outline-style: none`；
- 键盘 ⌘⇧H 展开：焦点在游标行，底色 = `--sel`、`box-shadow` = `inset 0 0 0 1px currentColor`，无 outline；
- `Esc` 关闭：焦点回会话名钮，`outline: 1px solid currentColor`、`outline-offset: 1px`。

## 断言口径

- 计算样式由只读 dev-only 探针 `do=styleProbe` 读（`scripts/acceptance/driver/style-probe-driver.mjs`，
  判据 `scripts/acceptance/lib/style-probe.mjs` 的 `judgeStyleProbe`，单测含反向必红）；期望值由页面内
  探针元素现场解析 token，不写死色值。
- 鼠标收起走 `setSessPop(false)`（不程序化交还焦点）；WKWebView 点按钮不聚焦它，焦点可能落在 body——
  此时「无元素可画框」即成立，所以该步只判来源与「焦点元素若有则无框」。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；mock 只回文案；dev flavour 才有探针端点。
