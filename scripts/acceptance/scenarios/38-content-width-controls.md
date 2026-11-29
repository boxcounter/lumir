---
id: "38-content-width-controls"
item: 38
tier: full
title: 设置 + modeline 阅读栏宽：原生滑块合并写 config.json、文档零写盘、重启保持
fixtures: [keys.md]
open: keys.md
marker: "键位场景"
steps:
  - name: 记录文档与配置基线（调宽 MUST NOT 碰文档，只碰 config.json 的一个键）
    do: record
    as: 场景文件
    file: keys.md
    expect:
      - label: 基线文件存在且可读（读不到一律 FAIL，不允许在空值上比较）
        file: { path: keys.md, exists: true }
      - label: 配置基线可读（出厂口径下 config.json 没有 content_width 键）
        file: { path: "env:config.json", not: "content_width" }

  - name: 记录编辑器文本基线（调宽不是编辑，dirty 与文本都不许动）
    do: recordEditor
    as: 编辑器基线

  - name: 旧手柄读屏身份已退场，modeline 新入口在场
    do: settle
    expect:
      - label: 不再有旧「调整内容宽度」separator
        ax: { not: "/AXSplitter \\(调整内容宽度\\)/" }
      - label: modeline「栏宽」按钮有完整读屏名
        ax: { has: "/AXPopUpButton \\(栏宽：调整阅读内容区域宽度\\)/" }

  - name: 打开 modeline 栏宽浮层，原生 range 持焦
    do: clickInNode
    target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
    expect:
      - label: 原生滑块进入并持焦
        ax: { focused: { role: "AXSlider", name: "内容区域宽度" } }
      - label: 预览与松手保存说明在场
        ax: { has: "拖动时实时预览；松手保存一次。文档内容不变。" }

  - name: modeline 滑块向右 50pt：松手后合并写一次，文档不变
    do: drag
    target: { role: AXSlider, name: "内容区域宽度", dx0: 0 }
    dx: 50
    expect:
      - label: config.json 出现 ui.content_width ≈ 840（range 的可拖轨道约 220pt；允许真指针 ±8px）
        file: { path: "env:config.json", has: '/"content_width": 8(3[2-9]|4[0-8])/' }
      - label: 合并写不抹其他键：version / last_vault / editor.mode 仍在
        file: { path: "env:config.json", has: '"version": 1' }
      - label: editor.mode 仍在（合并写的相邻键存活证据）
        file: { path: "env:config.json", has: '"mode": "md"' }
      - label: 文档 sha256 与 mtime 未动
        file: { path: keys.md, unchangedSince: 场景文件, mtimeUnchangedSince: 场景文件 }
      - label: 编辑器文本逐字节未变
        editor: { unchangedSince: 编辑器基线 }
      - shot: modeline-栏宽已调整

  - name: Escape 关闭浮层并交还 modeline 入口
    do: keys
    keys: [escape]
    expect:
      - label: 焦点回「栏宽」入口
        ax: { focused: { role: "AXPopUpButton", name: "栏宽：调整阅读内容区域宽度" } }

  - name: 打开设置，阅读节的原生滑块与 modeline 读同一值
    do: keys
    keys: ["cmd+,"]
  - name: 等设置落到可观测终态（菜单跟踪期间不拿菜单树判面板）
    do: waitFor
    waitFor:
      has: ["没有未保存的修改"]
    timeoutMs: 20000
    expect:
      - label: 阅读节标题在场
        ax: { has: "阅读" }
      - label: 设置内内容区域宽度滑块在场
        ax: { has: "/AXSlider \\(内容区域宽度\\)/" }
      - label: 设置仍显示没有未保存的修改（栏宽不是草稿）
        ax: { has: "没有未保存的修改" }

  - name: 设置滑块用真实指针按下并松开建立焦点，随后真实拖到上限 1200
    do: drag
    target: { role: AXSlider, name: "内容区域宽度", dx0: 0.181818 }
    dx: 0
  - name: 设置滑块向最右拖到超出窗口，钳到上限 1200
    do: drag
    target: { role: AXSlider, name: "内容区域宽度", dx0: 0.181818 }
    dx: 1000
    allowOutOfBounds: true
    expect:
      - label: content_width = 1200（真实拖到最右，避免任意像素/重复键计数误差）
        file: { path: "env:config.json", has: '"content_width": 1200' }
      - label: 文档 sha256 与 mtime 未动
        file: { path: keys.md, unchangedSince: 场景文件, mtimeUnchangedSince: 场景文件 }
      - shot: 设置-栏宽已调整

  - name: 关闭设置并重启，栏宽保持
    do: keys
    keys: [escape]
    expect:
      - label: 干净设置直接关闭，无放弃确认
        ax: { not: "放弃未保存的修改" }
      - label: 设置关闭后编辑器文本逐字节未变（模态期间不可读，不在那时断言）
        editor: { unchangedSince: 编辑器基线 }

  - name: 重启后配置与文档恢复
    do: restart
    expect:
      - label: 重启后 config.json 的 content_width = 1200 仍在
        file: { path: "env:config.json", has: '"content_width": 1200' }
      - label: 重启后 vault 照常装载
        ax: { has: "/AXRadioButton \\(keys\\.md\\)/" }
      - label: 恢复出的正文可读
        editor: { has: "键位场景" }
      - shot: 重启后-栏宽保持
teardown:
  - label: 场景结束文档仍是基线（双入口全过程对 vault 零副作用）
    file: { path: keys.md, unchangedSince: 场景文件, mtimeUnchangedSince: 场景文件 }
---

## 已知边界

- **拖动中零写与恰好一次写由 Chromium 判定**：本套件的 `do: drag` 一次完成 down/move/up，
  不能在松手前插入文件断言。`tests/visual/scenes/content-width.spec.ts` 在松手前断言
  `__uiValueWrites=[]`，松手后断言恰好一项；设置交叉一致与 `settings_apply` 排除栏宽也在那里判定。
- **写盘失败路径（toast D121 + 不回滚）不在真机验**：套件没有只读配置目录通道；由 Chromium
  failures 注入与 Rust `config_set_ui_value` 单测覆盖。
- **range 的像素映射不在真机重复判**：modeline 按真实读数用 50pt 命中约 840；设置宽轨的
  指针落点非线性，多键注入又会重复计数，因此设置侧用真实 CGEvent 向最右拖出窗口，钳到上限 1200。
  目标是 modeline 约 840（±8px）与设置上限 1200，不放宽原判据。精确值、钳制、重开/重载和焦点由 Chromium 场景覆盖。
- **模态期间不可读编辑器**：设置打开时没有 AXTextArea 可读，`editor.unchangedSince` 只能在关闭后
  执行；文档 sha256/mtime 在模态期间仍可判，关闭后的逐字节断言不省略。
- **容量钳制不回写配置**：真机场景不另改窗口尺寸；双 pane 与 token/实际列宽分离由 Chromium 判定。
