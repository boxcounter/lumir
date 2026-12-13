---
# change fix-panel-bare-url-cjk-dec13：harness 面板里的裸 URL 在首个 CJK / 全角字符之前结束——锚文本与 href 不含紧随的中文，
# 中文是锚后的正文；非 CJK Unicode（café）与百分号编码留在锚里；方括号文本里、表格 cell 里的裸 URL 同口径；角括号自动链接与
# 标准链接目标不收窄。判据与编辑器同一份（src/preview/links.ts 的 urlNodeTarget）。编号按「相关既有场景 + 小写字母后缀」约定取 152c
# （item 取既有的 152；152b 是同面板的方括号文本场景）。输入分布（URL 形态 × 紧随字符类别 × 块 / 强调 / 方括号文本）由单测属性测试守
#（tests/unit/harness-bare-url-cjk.test.ts）；本场景只验真实 WKWebView 下的上屏形态。
#
# 断言形态沿用场景 152 / 152b 已验证的 AX 形态——可见文本取 AXStaticText 的值形态 `= "…"`（等号 + 空格 + 引号；值裁首尾空白），
# href 在 AXLink 上以 `URL: …` 属性给出（中文会被百分号编码）；title 映射的 `help="…"` 只在 title 与可访问名不同时才出现（文本 = href 的裸 URL 锚没有 help，首跑实测）。
id: "152c-harness-bare-url-cjk-dec13"
item: 152
tier: full
title: harness 面板：裸 URL 止于首个 CJK / 全角字符之前，紧随的中文是正文，非 CJK 路径与百分号编码留在锚里
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-bare-url-cjk.json"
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
    target: { role: AXTextArea, name: "问点什么|cjk152c" }
    text: "cjk152c"
    expect:
      - label: 提问落进 composer（注入落地的正观测）
        ax: { has: "cjk152c" }
  - name: 发送
    do: key
    key: enter

  - name: 等 mock 回答渲染完
    do: waitFor
    waitFor:
      has: ["对照"]
    timeoutMs: 30000

  - name: 裸 URL 止于中文之前；非 CJK 与百分号编码留在锚里；不收窄的对照
    do: settle
    expect:
      - label: 段落里的裸 URL：锚的可见文本止于 CJK 之前（修复前锚文本含「中文说明」，此值形态不存在）
        ax: { has: '/= "https:\/\/example\.invalid\/abc152c"/' }
      - label: 同一锚的目标（AXLink 的 URL 属性）止于 CJK 之前
        ax: { has: '/AXLink \(https:\/\/example\.invalid\/abc152c\) URL: https:\/\/example\.invalid\/abc152c @/' }
      - label: 反向：目标不含紧随的中文（修复前 URL 属性是 …abc152c%E4%B8%AD%E6%96%87…，AX 把 href 里的中文百分号编码）
        ax: { not: '/URL: https:\/\/example\.invalid\/abc152c%E4%B8%AD/' }
      - label: 紧随的中文是锚后的正文（独立的静态文本，值裁首尾空白）
        ax: { has: '/= "中文说明 尾152c。"/' }
      - label: 非 CJK Unicode 路径（café）留在锚里、中文被截（修复后锚文本含 café 而不含中文）
        ax: { has: '/= "https:\/\/example\.invalid\/café152c"/' }
      - label: 百分号编码留在锚里（ASCII），中文被截
        ax: { has: '/= "https:\/\/example\.invalid\/%E4%B8%AD152c"/' }
      - label: 紧贴 CJK 之前的尾随标点被剔除：锚文本止于 pun152c（只做 CJK 收窄不剔标点会是 …pun152c.，此整值形态不存在）
        ax: { has: '/= "https:\/\/example\.invalid\/pun152c"/' }
      - label: 被剔除的标点与中文同为锚后的正文（两个锚之间的静态文本，值裁首尾空白）
        ax: { has: '/= "\.中文 与"/' }
      - label: 反向：该锚的目标不含被剔除的标点与中文（URL 属性不是 …pun152c.%E4%B8%AD…）
        ax: { not: '/URL: https:\/\/example\.invalid\/pun152c\./' }
      - label: 配对括号不剔除：锚文本含 (b)，中文是锚后的正文
        ax: { has: '/= "https:\/\/example\.invalid\/par152c\(b\)"/' }
      - label: 配对括号那一处的紧随正文
        ax: { has: '/= "中文 收尾。"/' }
      - label: 方括号文本里的裸 URL 同口径：锚文本止于 CJK 之前
        ax: { has: '/= "https:\/\/example\.invalid\/brk152c"/' }
      - label: 方括号文本里的方括号仍是正文（在场锚点：修复前同样绿，不承担区分度）
        ax: { has: '/\[甲/' }
      - label: 表格 cell 里的裸 URL 同口径：锚文本止于 CJK 之前
        ax: { has: '/= "https:\/\/example\.invalid\/cell152c"/' }
      - label: 对照：角括号自动链接不收窄（锚文本含中文）
        ax: { has: '/= "https:\/\/example\.invalid\/ang152c中文"/' }
      - label: 对照：角括号自动链接的目标不收窄（URL 属性含百分号编码的中文）
        ax: { has: '/URL: https:\/\/example\.invalid\/ang152c%E4%B8%AD%E6%96%87/' }
      - label: 对照：标准链接的目标不收窄（help 含中文）
        ax: { has: '/help="https:\/\/example\.invalid\/std152c中文"/' }
      - shot: 01-bare-url-cjk
---

# 152c-harness-bare-url-cjk-dec13 —— 面板裸 URL 的文本边界（真机判据）

## 本场景在验什么

面板的 `appendLiteralUrl` 修复前直接取 GFM `URL` 节点整段原文作锚的文本与 href，紧跟的 CJK / 全角字符被一并吞进锚。
本场景判**真实 WKWebView 下的上屏形态**；输入分布级不变量（URL 形态 × 紧随字符类别 × 块 / 强调 / 方括号文本）由
`tests/unit/harness-bare-url-cjk.test.ts` 守，这里只留一轮 mock 回答里的代表形态。

## 断言口径

- 判据取**可见文本形态**与 AXLink 的 `URL: …` 属性，不取裸 URL 串子串（场景 152 的口径）。**`help="…"` 只在 title 与可访问名不同时出现**——文本即 href 的裸 URL 锚没有 `help`，所以对它写「help 止于 CJK 之前」是恒红、写「help 不含中文」是恒绿（首跑 oracle 缺陷，见下）；目标一律判 `URL:` 属性。标准链接 `[文字](…)` 的文本与目标不同，`help` 在场，保留作对照。
- 「锚文本止于 CJK 之前」用 `= "…"` 的**整值**判（值的尾引号紧贴 URL 末字符）：修复前锚文本是 `…abc152c中文说明`，整值形态不存在。
- 唯一后缀 `152c` 让每个 URL 串在 AX 里只可能来自本回答。合成域名 `example.invalid`。

## 覆盖边界

- 链接点击（菜单 / ⌘-点击）不在这里判：手势与目标交接归场景 152 / `activatable-link-menu-dec11`，本 change 不改手势。
- 全部紧随字符类别（假名 / 谚文 / 全角标点 / 全角字母）、尾随标点后缀（`? ! . , : * _ ~`、`)`、实体引用）与块上下文（列表 / 引用 / 标题 / 强调内）由单测属性测试守，真机只取 Han、café、百分号编码、`.` + 中文、配对括号 + 中文五类代表。

## 首跑 oracle 缺陷（2026-12-13，不计产品 FAIL）

首版把裸 URL 锚的目标写成 `help="…abc152c"`：真机 AX 里这类锚没有 `help`（title = 可访问名），断言恒红；配对的反向断言 `not help=…中文` 因此在修复前也恒绿。产品渲染读数正确（AXLink 文本与 `URL:` 都止于 `abc152c`）。已改为判 `URL:` 属性，并用修复前的面板重跑核对其区分度。

## 环境与副作用

- 合成 fixture（`harness-mock-bare-url-cjk.json`）与隔离 `XDG_CONFIG_HOME`；端口走 `LUMIR_ACCEPTANCE_PORT`（缺省 1430）。不写 vault（无工具调用）。
