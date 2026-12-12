---
# change fix-harness-bracket-link-dec12：harness 面板里的方括号文本不是链接——方括号按正文可见，里面的裸 URL 是只含 URL 的锚；
# 标签是 URL 的标准链接显示该 URL 文字、href 取 `(` 之后的目标；无 `(target)` 的 `![…]` 不是图片。编号按「相关既有场景 + 小写字母后缀」
# 约定取 152b（item 取既有的 152）。输入分布（内容 × 后缀 × 外层强调 × 块上下文）由单测属性测试守
#（tests/unit/harness-bracket-link.test.ts）；本场景只验真实 WKWebView 下的上屏形态。
#
# 断言形态沿用场景 152 已验证的 AX 形态——可见文本取 AXStaticText 的值形态 `= "…"`（等号 + 空格 + 引号；值裁首尾空白），
# href 经 `title` 映射为 `help="…"` 属性。
id: "152b-harness-bracket-link-dec12"
item: 152
tier: full
title: harness 面板：方括号文本按正文可见、里面的裸 URL 是只含 URL 的锚；标签是 URL 的标准链接取 `(` 之后的目标
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-bracket-link.json"
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板以旁侧 pane 出现（发送钮在场是 AX 读取活着的正观测）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 点 composer 聚焦并输入提问
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|brk152b" }
    text: "brk152b"
    expect:
      - label: 提问落进 composer（注入落地的正观测）
        ax: { has: "brk152b" }
  - name: 发送
    do: key
    key: enter

  - name: 等 mock 回答渲染完
    do: waitFor
    waitFor:
      has: ["方括号一"]
    timeoutMs: 30000

  - name: 方括号文本：方括号可见、URL 是只含 URL 的锚；标准链接取 `(` 之后的目标
    do: settle
    expect:
      - label: 两侧有正文的方括号文本：`[甲` 在场（修复前方括号被隐藏，只剩锚文本 `甲  乙`；AX 值裁首尾空白，故不带尾随空格）
        ax: { has: '/= "方括号一 \[甲"/' }
      - label: 同一处的 `乙]` 在场（方括号闭合处同样可见；值首的空格同样被裁）
        ax: { has: '/= "乙\] 收尾。"/' }
      - label: 方括号里的 URL 以自己的文字上屏为锚（AXStaticText 值形态；修复前 URL 从可见文本里丢失）
        ax: { has: '/= "https:\/\/example\.invalid\/mid152b"/' }
      - label: 只有 URL 的方括号：URL 文字在场（修复前锚文本是空串）
        ax: { has: '/= "https:\/\/example\.invalid\/only152b"/' }
      - label: 引用点标签里的 URL：URL 文字在场
        ax: { has: '/= "https:\/\/example\.invalid\/ref152b"/' }
      - label: 引用点的 `[r]` 后缀作为正文可见（在场锚点：修复前同样绿，不承担区分度）
        ax: { has: "/\\[r\\]/" }
      - label: 无 `(target)` 的 `![…]`：`![` 在场（在场锚点：修复前同样绿，不承担区分度；URL 成锚由下一条判）
        ax: { has: "/!\\[/" }
      - label: 无 `(target)` 的 `![…]` 里的 URL 文字在场
        ax: { has: '/= "https:\/\/example\.invalid\/img152b"/' }
      - label: 表格 cell 里的方括号文本同样：URL 文字在场
        ax: { has: '/= "https:\/\/example\.invalid\/cell152b"/' }
      - label: 对照：标签是 URL 的标准链接显示标签文字
        ax: { has: '/= "https:\/\/example\.invalid\/lab152b"/' }
      - label: 对照：该链接的目标是 `(` 之后的那个（title 映射成 help 属性）
        ax: { has: '/help="https:\/\/example\.invalid\/tgt152b"/' }
      - label: 反向：标签里的 URL 不是该链接的目标（修复前 href / help 取到标签里的 URL）
        ax: { not: '/help="https:\/\/example\.invalid\/lab152b"/' }
      - shot: 01-bracket-text
---

# 152b-harness-bracket-link-dec12 —— 面板方括号文本不是链接（真机判据）

## 本场景在验什么

面板 Markdown 渲染的 `Link` 分支修复前只看 `getChild("URL")`：方括号文本里的裸 URL 被渲染成一个吞掉方括号的锚，
`[https://a](https://b)` 的 href 取到标签里的 a。本场景判**真实 WKWebView 下的上屏形态**；输入分布级不变量
（内容 × 后缀 × 外层强调 × 块上下文）由 `tests/unit/harness-bracket-link.test.ts` 守，这里只留一轮 mock 回答里的代表形态。

## 断言口径

- 判据取**可见文本形态**，不取裸 URL 串：锚的 `title` 会映射成 `help="…"` 属性，裸串子串匹配会被属性值误命中（见场景 152「`not` 判据限定到可见文本形态」）。
  因此 URL 文字在场用 AXStaticText 值形态 `= "…"` 判；目标用 `help="…"` 判。
- 方括号可见用 `[甲` / `乙]` 判：修复前方括号被 `LinkMark` 跳过，整段是一个锚、可见文本 `甲  乙`。AX 的静态文本值裁掉首尾空白（首跑实测：
  `= "方括号一 [甲"` / `= "乙] 收尾。"`），断言不得依赖首尾空格。
- 合成域名 `example.invalid`；唯一后缀 `152b` 让每个 URL 串在 AX 里只可能来自本回答。

## 覆盖边界

- 链接点击（菜单 / ⌘-点击）不在这里判：手势与目标交接归场景 152 / `activatable-link-menu-dec11`，本 change 不改手势。
- 路径候选在方括号文本里的同口径由单测守（需要文件索引，真机场景造不出合成 vault 外的路径）。
- 2026-12-12 真机首跑：settle 步 2 条断言 FAIL、其余 PASS——两条 FAIL 是测试 oracle 缺陷（AX 值裁首尾空白，断言带了空格），产品渲染读数正确；修 oracle 后复跑见 change tasks 4.5。

## 环境与副作用

- 合成 fixture（`harness-mock-bracket-link.json`）与隔离 `XDG_CONFIG_HOME`；端口走 `LUMIR_ACCEPTANCE_PORT`（缺省 1430）。不写 vault（无工具调用）。
