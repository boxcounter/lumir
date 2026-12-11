---
# change align-link-activation-dec11：链接菜单四条关闭路径都不改变编辑器滚动位置（scrollTop 漂移 ≤1px）。
# 覆盖 fix 7f865001 的「点链接 / 复制链接 / 再点后视口跳段」：用 .cm-lp-link 的 rect（title=目标 URL）
# 换算点击点，脱离 clickEditor 的 AXTextArea bbox（滚动态下 bbox 不随滚动折算，落点会错）。
id: "12v-link-menu-viewport"
item: 12
tier: full
title: 链接菜单四条关闭路径不改变滚动位置（.cm-scroller scrollTop 漂移 ≤1px）
fixtures: [12v-link-viewport.md]
open: 12v-link-viewport.md
marker: "# 链接视口场景"
steps:
  - name: 滚轮滚到文档后部（caret 仍在文档开头）
    do: scroll
    target: { x: 600, y: 400 }
    dy: -75
    wheel: true
  - name: 等滚轮惯性停下
    do: sleep
    ms: 900

  - name: 路径 1：记录滚动基线
    do: scrollProbe
    as: before1
  - name: 路径 1：点击外链弹菜单
    do: scrollProbe
    link: "https://example.invalid/back"
    expect:
      - label: 菜单出现
        ax: { has: "链接操作" }
  - name: 路径 1：关闭（复制链接）
    do: click
    target: { name: "^复制链接$" }
    expect:
      - label: 菜单关闭
        ax: { not: "链接操作" }
  - name: 路径 1：断言滚动未漂移
    do: scrollProbe
    driftFrom: before1
    maxDrift: 1

  - name: 路径 2：记录滚动基线
    do: scrollProbe
    as: before2
  - name: 路径 2：点击外链弹菜单
    do: scrollProbe
    link: "https://example.invalid/back"
    expect:
      - label: 菜单出现
        ax: { has: "链接操作" }
  - name: 路径 2：关闭（Esc）
    do: key
    key: "escape"
    expect:
      - label: 菜单关闭
        ax: { not: "链接操作" }
  - name: 路径 2：断言滚动未漂移
    do: scrollProbe
    driftFrom: before2
    maxDrift: 1

  - name: 路径 3：记录滚动基线
    do: scrollProbe
    as: before3
  - name: 路径 3：点击外链弹菜单
    do: scrollProbe
    link: "https://example.invalid/back"
    expect:
      - label: 菜单出现
        ax: { has: "链接操作" }
  - name: 路径 3：关闭（再点一次链接）
    do: scrollProbe
    link: "https://example.invalid/back"
    expect:
      - label: 菜单关闭
        ax: { not: "链接操作" }
  - name: 路径 3：断言滚动未漂移
    do: scrollProbe
    driftFrom: before3
    maxDrift: 1

  - name: 路径 4：记录滚动基线
    do: scrollProbe
    as: before4
  - name: 路径 4：点击外链弹菜单
    do: scrollProbe
    link: "https://example.invalid/back"
    expect:
      - label: 菜单出现
        ax: { has: "链接操作" }
  - name: 路径 4：关闭（点别处）
    do: scrollProbe
    point: [400, 40]
    expect:
      - label: 菜单关闭
        ax: { not: "链接操作" }
  - name: 路径 4：断言滚动未漂移
    do: scrollProbe
    driftFrom: before4
    maxDrift: 1
---

# 12v 链接菜单视口稳定（change align-link-activation-dec11）
#
# 状态：未跑通——点击弹菜单 + 复制链接/Esc/点别处 三条关闭路径 + 漂移断言已跑通；
# 「再点一次链接」关闭路径不关菜单（点链接会重新弹菜单），待 lead 判定是产品行为还是落点问题。

真机（WKWebView）：长文档滚到后部外链，点外链弹菜单，四条关闭路径（复制链接 / Esc / 再点一次链接 /
点别处）都不让 .cm-scroller 的 scrollTop 跳段——关闭后与弹菜单前相差 ≤1px。

## 判据口径

- 滚动读数走 dev-only 探针 /__lumir-scroll-probe（`do: scrollProbe`），sample.elements.cmScroller.scrollTop；
  记录给 `as`，断言给 `driftFrom`+`maxDrift`。
- 点击外链走 `do: scrollProbe link: <url>`：按 title=目标 URL 选中 .cm-lp-link，用其 getBoundingClientRect
  中心（页面视口坐标=窗口点）换算屏幕落点，swift+CGEvent mode 1 真实左键单击。编辑器正文链接没有 AX
  节点，这是唯一能点中滚动态外链的坐标来源。
- 反向性：修前（55f1fd35）菜单路径跳段，漂移断言判红；修后（7f865001）漂移 ≤1px 判绿。

