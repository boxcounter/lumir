---
# change align-link-activation-dec11 的 P4（probes/link-activation.md）：harness 外链 Tab 可达。
# 判的是「系统 Tab 到链接」设置关闭时，焦点 Tab 真能落到 transcript 里外链锚（tabindex=0）上；
# 随后 Enter 弹链接菜单、Esc 归还焦点到该链接。真机外链锚的可聚焦性机器侧已钉（视觉场景 harness 一条），
# 本场景补真机 WKWebView 的 AX focused 读数（光标/手形仍归 Alex 手感，见 probes）。
id: "152t-harness-link-tab"
item: 152
tier: full
title: harness 外链 Tab 可达：合成回复里的外链可被 Tab 聚焦、Enter 弹链接菜单、Esc 归还焦点到该链接
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-link-time.json"
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板以旁侧 pane 出现（发送钮在场）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 点 composer 聚焦并输入提问
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|tablink" }
    text: "tablink"
    expect:
      - label: 提问落进 composer
        ax: { has: "tablink" }
  - name: 发送
    do: key
    key: enter

  - name: 等 mock 回答渲染完
    do: waitFor
    waitFor:
      has: ["段落里的裸链接"]
    timeoutMs: 30000
    expect:
      - label: 回复含标准外链「示例站点」（AXLink 在场，Tab 目标存在）
        ax: { has: "/AXLink \\(示例站点\\)/" }
      - shot: 01-reply-含外链

  - name: 焦点回到 composer（发送后焦点不定，点回 composer 建立确定性 Tab 起点）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
    expect:
      - label: 焦点在 composer（AXTextArea 名称含「问点什么」）
        ax: { focused: { role: "AXTextArea", name: "问点什么" } }

  - name: ⇧Tab × 2 从 composer 回到标准外链「示例站点」（transcript 在 composer 之前，DOM 序：示例站点 → 复制消息 → composer）
    do: keys
    keys: ["shift+tab", "shift+tab"]
    expect:
      - label: 焦点落在「示例站点」外链上（AXLink 名称）
        ax: { focused: { role: "AXLink", name: "https://example.com/std/z" } }

  - name: Enter 弹链接菜单
    do: key
    key: enter
    expect:
      - shot: 02-链接菜单
      - label: 菜单出现（「链接操作」读屏名）
        ax: { has: "链接操作" }
      - label: 打开项在场
        ax: { has: "在浏览器打开" }
      - label: 只读面无编辑项
        ax: { not: "编辑链接" }

  - name: Esc 关闭菜单、焦点回到该链接
    do: key
    key: "escape"
    expect:
      - label: 菜单已关闭
        ax: { not: "链接操作" }
      - label: 焦点回到「示例站点」外链
        ax: { focused: { role: "AXLink", name: "https://example.com/std/z" } }

---

# 152t harness 外链 Tab 可达（change align-link-activation-dec11 的 P4）

真机（WKWebView）层的行为验收：transcript 里外链锚 `tabindex="0"`，系统「Tab 到链接」设置关闭时，
焦点 Tab 仍能落到锚上；Enter 触发链接菜单（只读面，无「编辑链接」项）；Esc 关闭并把焦点归还给该链接。

## 断言口径

- 焦点判据走 `ax.focused` 的 `{ role, name }` 形态（`focusedRoleReading`，M678）：AX 里恰有一个 focused
  节点，且角色是 `AXLink`、名称是该链接的 URL（`https://example.com/std/z`）——`ax.focused` 的 name 取
  nodeName（title > label > value），标准外链的 title 是 URL，不是链接文本「示例站点」。harness 面板的外链锚在真机 AX
  里渲染成 `AXLink (示例站点) URL: … actions=[AXPress]`（见 152 场景 AX dump）。
- 菜单判据沿用 12m 的键盘路径口径：读屏名「链接操作」+「在浏览器打开」项；只读面无「编辑链接」。
- Tab 次数是 DOM 顺序的标定值：transcript 在 composer 之前，DOM 序为「示例站点」→ 复制消息钮 → composer，故从 composer 起按 ⇧Tab × 2 落到该外链。
  该标定以真机 AX 的 focused 读数为准，若产品 DOM 增删可聚焦元素会漂——`focused: { role, name }` 会把
  漂移判红而不是静默假绿。
