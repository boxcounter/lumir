---
id: "1309-slim-chrome-tips-modeline-dec19"
item: 1309
tier: full
title: 精简 chrome：tips 四条含查看快捷键 / modeline 只留总行数与图片读数 / 设置页界面语言 / 上下文标签去前缀与功能说明
fixtures: [harness-note.md, image-tab-preview.png]
open: harness-note.md
marker: "HNL-ALPHA"
# change slim-chrome-tips-modeline-dec19（Alex 2026-12-19 节点 1 批准）的真机场景。
# 四组行为：(a) content pane 共享 tips 四条（第 4 条查看快捷键 ⌘ /，旧三条退场）；(b) modeline 去语法 / 编码 / 语言钮，
# 保留总行数与图片读数，vault 外只读后缀退场；(c) 设置页阅读节界面语言设置项即时生效并写回 [ui] language；
# (d) Harness 上下文标签可见文本去前缀，hover / 读屏名改功能说明。结构 / 计算属性的完整判据在
# tests/visual/scenes/slim-chrome-tips-modeline-dec19.spec.ts。真机本轮未运行（Alex 正在用电脑），只过静态校验。
config:
  language: zh
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: 起始：文本文档的 modeline 只显示总行数，无语法 / 编码 / 语言指示钮
    do: waitFor
    waitFor:
      has: ["HNL-ALPHA", "/AXStaticText = \"\\d+ 行\"/"]
    timeoutMs: 40000
    expect:
      - label: modeline 右段仍有总行数（D208 原地改写为只含行数）
        ax: { has: "/AXStaticText = \"\\d+ 行\"/" }
      - label: 反向：语法名（Markdown）不在 modeline
        ax: { not: "Markdown ·" }
      - label: 反向：编码（UTF-8）不在 modeline
        ax: { not: "UTF-8" }
      - label: 反向：modeline 语言指示钮已删除（旧「语言：zh（点击切换）」）
        ax: { not: "/AXButton \\(语言：zh（点击切换）\\)/" }
      - shot: 01-modeline-总行数

  - name: 图片标签：D546 / D547 的图片读数仍保留
    do: click
    target: { role: AXButton, name: "^image-tab-preview\\.png$" }
    expect:
      - label: modeline 图片读数仍为「图片 · 宽×高 · 文件大小」
        ax: { has: "图片 · 48×24" }
      - label: 反向：图片态也没有语言指示钮
        ax: { not: "/AXButton \\(语言：zh（点击切换）\\)/" }
      - shot: 02-modeline-图片读数

  - name: 回到文档并打开 harness pane
    do: click
    target: { role: AXButton, name: "^harness-note\\.md$" }
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
  - name: 等 harness pane 与上下文标签就位
    do: waitFor
    waitFor:
      has: ["/AXButton \\(发送\\)/", "harness-note.md · 视口"]
    timeoutMs: 20000
    expect:
      - label: 上下文标签可见文本为「路径 · 视口 行范围」，不带「上下文：」前缀
        ax: { has: "/harness-note\\.md · 视口 \\d+–\\d+ 行/" }
      - label: 反向：「上下文：」前缀不再上屏
        ax: { not: "上下文：harness-note.md" }
      - label: hover / 读屏名的功能说明含「只发送路径与行号，不发送文件内容」
        ax: { has: "/只发送路径与行号，不发送文件内容；模型需要时会自行读取。/" }
      - shot: 03-上下文标签-无前缀

  - name: 关掉当前 harness-note 标签（点文件树是从图片标签另开的新标签）
    do: key
    key: "cmd+w"
  - name: 等图片标签重新成为前台
    do: waitFor
    waitFor:
      has: ["/AXRadioButton \\(image-tab-preview\\.png\\) Value: true/"]
    timeoutMs: 10000
  - name: 关掉最后一个图片标签回到共享空工作区（四条 tips）
    do: key
    key: "cmd+w"
  - name: 等空工作区四条 tips 出现
    do: waitFor
    waitFor:
      has: ["使用小贴士", "查看快捷键"]
    timeoutMs: 10000
    expect:
      - label: 标题在场
        ax: { has: "使用小贴士" }
      - label: 第 4 条「查看快捷键」标题在场
        ax: { has: "查看快捷键" }
      - label: 第 4 条说明在场（D1367）
        ax: { has: "打开键位速查，查看全部快捷键。" }
      - label: 第 4 条右侧键位 ⌘ / 在场
        ax: { has: "⌘ /" }
      - label: 第 3 条「文件树」及其说明仍在
        ax: { has: "收起或展开左侧文件树。" }
      - label: 旧第 3 条「知识链接」不再出现
        ax: { not: "知识链接" }
      - label: 旧第 4 条「拆分窗格」不再出现
        ax: { not: "拆分窗格" }
      - label: 旧第 5 条「关闭窗格」不再出现
        ax: { not: "关闭窗格" }
      - shot: 04-tips-四条

  - name: ⌘, 打开设置面板（阅读节的界面语言设置项）
    do: key
    key: "cmd+,"
  - name: 等设置面板读取完成并可读到界面语言设置项
    do: waitFor
    waitFor:
      has: ["界面语言", "切换后立即生效，并写回配置文件。", "/AXPopUpButton \\(界面语言\\) Value: 中文/"]
    timeoutMs: 15000
    expect:
      - label: 界面语言设置项在场（原生 select，当前值 zh）
        node: { role: AXPopUpButton, name: "界面语言", present: true }
      - label: 设置项当前值为 zh（AX 的 Value 是 endonym 选项文本「中文」，不是内部码 zh）
        ax: { has: "/AXPopUpButton \\(界面语言\\) Value: 中文/" }
      - label: 设置项说明在场（D1369）
        ax: { has: "切换后立即生效，并写回配置文件。" }
      - shot: 05-设置-界面语言-zh

  - name: 选择 English → 立即生效、写回 [ui] language、面板文案即时重取
    do: click
    target: { role: AXPopUpButton, name: "界面语言" }
  - name: 选中「English」
    do: click
    target: { role: AXMenuItem, name: "English" }
  - name: 等 English 选择落地并完成面板重取（原生菜单的 change 在下一拍；弹窗期间背景 inert 不进 AX）
    do: waitFor
    waitFor:
      has: ["Interface language", "Value: English"]
    timeoutMs: 15000
    expect:
      - label: 界面立即切到英文（设置面板标题即时重取为 Settings）
        ax: { has: "/AXHeading \\(Settings\\)/" }
      - label: 反向：中文设置面板标题退场
        ax: { not: "/AXHeading \\(设置\\)/" }
      - label: 面板文案即时重取为英文（设置项标签）
        ax: { has: "Interface language" }
      - label: 面板文案即时重取为英文（反向：中文标签退场）
        ax: { not: "界面语言" }
      - shot: 06-设置-界面语言-en

  - name: 写回延时（前端不等写回结果，写是异步的）
    do: sleep
    ms: 600
    expect:
      - label: config.json 的 [ui] language 已写回 en
        file: { path: "env:config.json", has: '"language": "en"' }
      - label: 反向：zh 已被覆盖
        file: { path: "env:config.json", not: '"language": "zh"' }

  - name: Escape 关闭设置（只切语言不入草稿：不弹放弃确认）
    do: key
    key: escape
    expect:
      - label: 设置面板已关闭
        ax: { not: "Interface language" }
      - label: 没有放弃未保存修改的确认框
        ax: { not: "放弃未保存的修改？" }
      - label: 关闭面板不回滚已切换的语言（树头部英文仍在场）
        ax: { has: "/Vaults: .+\\(click to see all vaults\\)/" }

  - name: 收尾：回到 zh 配置并重启，确认首帧配置语言与文案（给后续场景留干净起点）
    do: configWrite
    language: zh
    expect:
      - label: 配置回到 zh
        file: { path: "env:config.json", has: '"language": "zh"' }
      - label: 重启后中文树头部提示在场
        ax: { has: "/vault：.+（点击查看全部 vault）/" }
      - shot: 07-收尾-zh
---

# 1309-slim-chrome-tips-modeline-dec19

## 未覆盖（如实）

本场景在 2026-12-19 首次真机跑（lead 执行）作 FAIL：已按「失败与 finding 归类」逐条定性并修正 oracle——
① cmd+w 只关了当前 harness-note 标签，先前图片标签仍在（点文件树另开新标签）→ 改为关两个标签并等 tips；
② select 的 AX Value 是选项文本「中文」/「English」，不是内部码 zh/en；
③ 设置弹窗打开期间背景 inert 不进 AX，不能断言树头部提示——改为断言面板标题即时重取；
④ 原生 select 菜单的 change 在下一拍落地，菜单项 click 后需 waitFor 再断言文案。
产品侧另修一处真机 55 暴露的 doc-title/doc-meta 语言不重建（已随本 change 提交并加断言）。
修正后仅过了静态校验（`node scripts/acceptance/run.mjs --check`）；真机复跑待 lead 排期。
