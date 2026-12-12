---
id: "264e-settings-blocked-summary-jump"
item: 264
tier: full
title: 设置面板保存被挡：汇总横幅列出错误、底栏「转到第一处」把焦点送回错误输入框，文件不变（eink 主题）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  # 只有 mock 条目（列表为空），与 250 同一起点；eink 主题 = 本 change 的主现场（严格单色）。
  theme: eink
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: ⌘, 打开设置面板
    do: keys
    keys: ["cmd+,"]
  - name: 等面板落到可观测终态
    do: waitFor
    waitFor:
      has: ["阅读、模型接入与自动化 · 配置文件", "还没有 provider"]
    timeoutMs: 20000
  - name: 打开添加表单
    do: click
    target: { name: "^\\+ 添加 provider$" }
    expect:
      - label: 添加表单就地展开
        ax: { has: "AXTextField (provider id)" }
  - name: 填一个含大写字母与空格的 id（后端校验拒绝；前端不另做校验）
    do: typeInNode
    target: { role: "AXTextField", name: "provider id|Kimi Work" }
    text: "Kimi Work"
  - name: 确认添加（草稿动作）
    do: click
    target: { name: "^添加$" }
  - name: 记下保存前的 config.json 基线
    do: record
    as: 保存前配置基线
    file: "env:config.json"
  - name: 保存（被后端拒绝）
    do: click
    target: { name: "^保存$" }
  - name: 等被挡的终态（汇总横幅 + 底栏错误态）
    do: waitFor
    waitFor:
      has: ["保存未生效：需要修正 1 处", "需要修正（1 项）"]
    timeoutMs: 15000
    expect:
      - label: 汇总横幅标题带计数，与底栏计数相同（同源）
        ax: { has: "保存未生效：需要修正 1 处" }
      - label: 底栏错误态在位
        ax: { has: "需要修正（1 项）" }
      - label: 汇总条目的字段名是可点按钮（provider id）
        node: { role: AXButton, name: "^provider id$", present: true }
      - label: 底栏「转到第一处」在位
        node: { role: AXButton, name: "^转到第一处$", present: true }
      - label: 字形是生成内容，不进可读文本（AX 里不出现 ✕ 前缀的状态文字）
        ax: { not: "✕需要修正" }
      - shot: 01-保存被挡-eink
  - name: 把焦点挪开（点底栏「取消」旁的空白不可靠，改为 Tab 到保存钮）
    do: keys
    keys: ["shift+tab"]
  - name: 点底栏「转到第一处」
    do: click
    target: { role: AXButton, name: "^转到第一处$" }
    expect:
      - label: 焦点回到被拒的那条 id 输入框（解析形态，不用跨节点正则）
        ax: { focused: "AXTextField" }
      - shot: 02-转到第一处
  - name: 拒绝后核对磁盘（1500ms 缺席窗口）
    do: sleep
    ms: 1500
    expect:
      - label: config.json 字节与 mtime 均不变
        file: { path: "env:config.json", unchangedSince: 保存前配置基线, mtimeUnchangedSince: 保存前配置基线 }
---

# 264e-settings-blocked-summary-jump —— 保存被挡时的汇总横幅与「转到第一处」（change add-eink-error-markers-dec11）

## 本场景在验什么

Alex 2026-12-11 在 eink 主题下的现场：provider 名称含大写字母或空格时，错误句看起来和普通提示一样，
用户只知道保存不了，找不到原因。本 change 给错误加了非色彩标记（✕ 前缀、半粗、左条、2px 错态边线），
并在保存被挡时给出汇总横幅（逐条列出字段名 + 原因，可点跳转）与底栏「转到第一处」。本场景在
**真机 WKWebView** 里造一次后端拒绝，断言汇总与跳转链路，并留 eink 截图供 Alex 抽审标记的观感。

## 断言口径

- **计数同源**：横幅标题的 `{count}` 与底栏「需要修正（N 项）」都取 `fieldErrorEntries`，本场景只有一处
  错误，两处都应是 1；任一处写错（例如横幅漏列）会让 `waitFor` 超时判红。
- **跳转判据用 `ax: { focused: "AXTextField" }` 解析形态**：要求 AX 里恰有一个 focused 节点且 role 命中；
  点钮前先 `shift+tab` 把焦点挪离输入框，否则「本来就在输入框上」会让判据恒真（反向性）。
- **标记的像素观感不下沉**（手感 / 审美归 Alex）：截图 01 / 02 只作证据。计算样式层由
  `tests/visual/scenes/m734-settings-panel.spec.ts` 末尾的三主题断言判。
- **反向性（写在这里，实跑时由执行方实测）**：把汇总横幅的渲染删掉（或底栏跳转钮隐藏），本场景的
  `waitFor` / `node` 断言必须判红；恢复后判绿。本场景写于无真机时段（只写不跑）。

## 已知边界（如实登记）

- **本场景写于无真机时段，未在真机执行**（只写不跑）。被拒原因的中文措辞、`AXButton` 名字与
  `shift+tab` 的焦点去向按 DOM 推得，首次真机复验若不符按实测改。
- **写盘失败（保存调用抛错）的指引不在本场景**：真机上没有不改代码就能稳定造出写盘失败的通道
  （需要让 `settings_apply` 抛错），由 chromium 场景判（m734 末尾「写盘失败」用例）。
- **error 提示条的 8 秒停留 / 关闭钮** 由 `tests/visual/scenes/eink-error-markers-dec11.spec.ts`（假时钟）判；
  真机上 8 秒窗口与 AX 读取节奏的配合未验证。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；被拒的保存不写盘。1420 全程不碰
  （实例走 `LUMIR_ACCEPTANCE_PORT=1430`）。
