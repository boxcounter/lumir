---
id: "946-harness-content-width-dec17"
item: 946
tier: full
title: Harness 阅读栏宽：modeline 浮层「Agent 单独设置」解绑写编辑器栏宽 / 键盘调宽 1100 / 重启两入口保持 / 取消勾选写 null 隐藏第二条 range
fixtures: [keys.md]
open: keys.md
marker: "键位场景"
config:
  contentWidth: 900
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: 起始态：文档打开、编辑器栏宽 900、config 无 harness_content_width（默认跟随）
    do: waitFor
    waitFor:
      has: ["键位场景", "/AXPopUpButton \\(栏宽：调整阅读内容区域宽度\\)/"]
    timeoutMs: 40000
    expect:
      - label: 起始配置有编辑器栏宽 900
        file: { path: "env:config.json", has: '"content_width": 900' }
      - label: 跟随态下 config.json 不含 harness_content_width 键
        file: { path: "env:config.json", not: "harness_content_width" }
      - shot: 01-起始态-跟随900

  - name: ⌘⇧A 打开 harness pane
    do: key
    key: "cmd+shift+a"
  - name: 等 harness pane 出现
    do: waitFor
    waitFor:
      has: ["分隔条", "/AXButton \\(发送\\)/"]
    timeoutMs: 20000

  - name: 点 composer 建立焦点
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 输入提问（为 transcript 留一条真实渲染的消息）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|hwidth946" }
    text: "hwidth946"
  - name: 发送
    do: key
    key: enter
  - name: 等 mock 回答（transcript 有内容）
    do: waitFor
    waitFor:
      has: ["验收回答：上下文已收到。"]
    timeoutMs: 30000
    expect:
      - label: 提问回声在 transcript 里
        ax: { has: "hwidth946" }
      - shot: 02-跟随900-有消息

  - name: 打开 modeline 栏宽浮层（AXPress 要等浮层真出现再读，避免点击当拍读到空态）
    do: clickInNode
    target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
  - name: 等栏宽浮层出现（默认单 range + 未勾选）
    do: waitFor
    waitFor:
      has: ["AXCheckBox (Agent 单独设置)", "拖动时实时预览；松手保存一次。文档内容不变。"]
    timeoutMs: 15000
    expect:
      - label: 编辑器 range 持焦且值 = 900
        ax: { focused: { role: "AXSlider", name: "内容区域宽度" } }
      - label: 编辑器 range 读数为 900
        ax: { has: "/AXSlider \\(内容区域宽度\\) Value: 900/" }
      - label: 复选框默认未勾选
        ax: { has: "/AXCheckBox \\(Agent 单独设置\\) Value: 0/" }
      - label: 默认没有第二条 range（Agent 阅读栏宽 不在 AX）
        ax: { not: "/AXSlider \\(Agent 阅读栏宽\\)/" }
      - label: 预览与松手保存说明仍在场
        ax: { has: "拖动时实时预览；松手保存一次。文档内容不变。" }
      - shot: 03-默认-单range

  - name: Tab 到「Agent 单独设置」复选框
    do: key
    key: tab
    expect:
      - label: 焦点落到「Agent 单独设置」复选框
        ax: { focused: { role: "AXCheckBox", name: "Agent 单独设置" } }

  - name: 空格勾选「Agent 单独设置」（原生 change 写一次当前编辑器栏宽 900）
    do: key
    key: space
  - name: 等勾选写入 config.json（harness_content_width = 编辑器栏宽 900）
    do: waitForFile
    waitForFile: { path: "env:config.json", has: '"harness_content_width": 900' }
    timeoutMs: 15000
    expect:
      - label: 复选框已勾选（Value 1）
        ax: { has: "/AXCheckBox \\(Agent 单独设置\\) Value: 1/" }
      - label: 第二条 range 出现，初值 = 勾选时编辑器栏宽 900
        ax: { has: "/AXSlider \\(Agent 阅读栏宽\\) Value: 900/" }
      - label: 读数显示 900 px
        ax: { has: "= \"900 px\"" }
      - label: 编辑器 range 仍为 900（第二条 range 不改编辑器栏宽）
        ax: { has: "/AXSlider \\(内容区域宽度\\) Value: 900/" }
      - label: 合并写保留 ui.content_width = 900
        file: { path: "env:config.json", has: '"content_width": 900' }
      - shot: 04-勾选-写入900

  - name: Tab 到「Agent 阅读栏宽」range
    do: key
    key: tab
    expect:
      - label: 焦点落到 Agent 阅读栏宽 range
        ax: { focused: { role: "AXSlider", name: "Agent 阅读栏宽" } }

  - name: Agent range 用键盘从 900 调到 1100（PageUp×4 → 1076，Right×24 → 1100；每个键抬起的 change 写盘）
    do: keys
    keys: [pageup, pageup, pageup, pageup, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right, right]
    gapMs: 120
  - name: 等 1100 写盘
    do: waitForFile
    waitForFile: { path: "env:config.json", has: '"harness_content_width": 1100' }
    timeoutMs: 15000
    expect:
      - label: Agent range 读数为 1100
        ax: { has: "/AXSlider \\(Agent 阅读栏宽\\) Value: 1100/" }
      - label: Agent range 读数文本为 1100 px
        ax: { has: "= \"1100 px\"" }
      - label: 编辑器 range 仍为 900（单独设置不改编辑器栏宽）
        ax: { has: "/AXSlider \\(内容区域宽度\\) Value: 900/" }
      - label: config.json 写入 ui.harness_content_width = 1100（配置持久化的真源）
        file: { path: "env:config.json", has: '"harness_content_width": 1100' }
      - label: config.json 的 content_width 仍为 900（合并写保留）
        file: { path: "env:config.json", has: '"content_width": 900' }
      - shot: 05-Agent-1100

  - name: Escape 关闭浮层，回到 modeline 入口（transcript 不重开）
    do: key
    key: escape
  - name: 等浮层收起
    do: waitFor
    waitFor:
      not: ["AXCheckBox (Agent 单独设置)"]
    timeoutMs: 10000
    expect:
      - label: 焦点回「栏宽」入口
        ax: { focused: { role: "AXPopUpButton", name: "栏宽：调整阅读内容区域宽度" } }
      - label: transcript 消息仍在（调宽只改布局，不丢会话）
        ax: { has: "验收回答：上下文已收到。" }
      - shot: 06-Agent1100-transcript

  - name: 重启 app
    do: restart
    expect:
      - label: 重启后 config.json 的 harness_content_width 仍为 1100
        file: { path: "env:config.json", has: '"harness_content_width": 1100' }
      - label: 重启后 config.json 的 content_width 仍为 900
        file: { path: "env:config.json", has: '"content_width": 900' }

  - name: 等重启后的界面就绪
    do: waitFor
    waitFor:
      has: ["键位场景", "/AXPopUpButton \\(栏宽：调整阅读内容区域宽度\\)/"]
    timeoutMs: 40000

  - name: 重启后打开 modeline 栏宽浮层（先等浮层带持久化终态出现）
    do: clickInNode
    target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
  - name: 等重启后的浮层终态出现
    do: waitFor
    waitFor:
      has: ["AXCheckBox (Agent 单独设置) Value: 1", "AXSlider (Agent 阅读栏宽) Value: 1100"]
    timeoutMs: 15000
    expect:
      - label: 重启后复选框仍勾选（Value 1）
        ax: { has: "/AXCheckBox \\(Agent 单独设置\\) Value: 1/" }
      - label: 重启后 Agent range 仍为 1100
        ax: { has: "/AXSlider \\(Agent 阅读栏宽\\) Value: 1100/" }
      - label: 重启后读数文本仍为 1100 px
        ax: { has: "= \"1100 px\"" }
      - label: 重启后编辑器 range 仍是 900
        ax: { has: "/AXSlider \\(内容区域宽度\\) Value: 900/" }
      - shot: 07-重启后-浮层勾选1100

  - name: Escape 关闭浮层
    do: key
    key: escape
  - name: ⌘, 打开设置（验证第二个入口读同一运行期状态）
    do: key
    key: "cmd+,"
  - name: 等设置面板落到可观测终态
    do: waitFor
    waitFor:
      has: ["没有未保存的修改"]
    timeoutMs: 20000
    expect:
      - label: 设置阅读节在场
        ax: { has: "阅读" }
      - label: 设置页复选框同样已勾选（两入口共享同一运行期状态）
        ax: { has: "/AXCheckBox \\(Agent 单独设置\\) Value: 1/" }
      - label: 设置页 Agent range 同样为 1100
        ax: { has: "/AXSlider \\(Agent 阅读栏宽\\) Value: 1100/" }
      - label: 设置页编辑器 range 仍是 900
        ax: { has: "/AXSlider \\(内容区域宽度\\) Value: 900/" }
      - label: 栏宽不是设置草稿（无未保存修改）
        ax: { has: "没有未保存的修改" }
      - shot: 08-设置-重启后勾选1100

  - name: 在设置页取消勾选「Agent 单独设置」→ 写 null 恢复跟随
    do: clickInNode
    target: { role: AXCheckBox, name: "Agent 单独设置" }
  - name: 等 null 写入 config.json
    do: waitForFile
    waitForFile: { path: "env:config.json", has: '"harness_content_width": null' }
    timeoutMs: 15000
    expect:
      - label: 设置页复选框回到未勾选（Value 0）
        ax: { has: "/AXCheckBox \\(Agent 单独设置\\) Value: 0/" }
      - label: 设置页第二条 range 隐藏（Agent 阅读栏宽 不在 AX）
        ax: { not: "/AXSlider \\(Agent 阅读栏宽\\)/" }
      - label: config.json 写入 ui.harness_content_width = null（恢复跟随）
        file: { path: "env:config.json", has: '"harness_content_width": null' }
      - label: content_width 仍为 900（合并写保留编辑器栏宽）
        file: { path: "env:config.json", has: '"content_width": 900' }
      - label: 设置仍没有未保存修改（栏宽不进 Draft / 脏判定）
        ax: { has: "没有未保存的修改" }
      - shot: 09-设置-取消勾选-null

  - name: Escape 关闭设置（干净关闭，无放弃确认）
    do: key
    key: escape
    expect:
      - label: 干净设置直接关闭，无放弃确认
        ax: { not: "放弃未保存的修改" }

  - name: 等设置面板关闭（设置状态行退场）
    do: waitFor
    waitFor:
      not: ["没有未保存的修改"]
    timeoutMs: 10000

  - name: 重开 modeline 浮层（先等取消勾选后的默认单 range 终态出现）
    do: clickInNode
    target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
  - name: 等恢复跟随后的浮层终态出现
    do: waitFor
    waitFor:
      has: ["AXCheckBox (Agent 单独设置) Value: 0"]
      not: ["AXSlider (Agent 阅读栏宽)"]
    timeoutMs: 15000
    expect:
      - label: 复选框仍为未勾选（Value 0，两入口同源）
        ax: { has: "/AXCheckBox \\(Agent 单独设置\\) Value: 0/" }
      - label: 第二条 range 保持隐藏
        ax: { not: "/AXSlider \\(Agent 阅读栏宽\\)/" }
      - label: 编辑器 range 仍为 900
        ax: { has: "/AXSlider \\(内容区域宽度\\) Value: 900/" }
      - shot: 10-恢复跟随-浮层无第二条
---

# 946-harness-content-width-dec17 —— Harness 阅读栏宽的入口、解绑、调宽、重启与恢复跟随（tasks 4.4）

## 本场景在验什么

change `widen-harness-reading-column-dec17` 的 content-width delta「Harness 栏宽的入口与持久化」 /
「Harness 栏宽配置项与跟随语义」在真实 WKWebView 下的用户行为：

1. **默认跟随**：modeline「栏宽」浮层只有编辑器 range 与未勾选的「Agent 单独设置」，没有第二条 range。
2. **解绑**：空格勾选「Agent 单独设置」后出现第二条 range（初值 = 勾选时刻的编辑器栏宽 900），
   `config.json` 的 `ui.harness_content_width` 写 900；编辑器栏宽 900 不受影响。
3. **调宽**：Agent range 用键盘调到 1100，`config.json` 的 `harness_content_width` 为 1100，
   `content_width` 仍为 900；transcript 仍保留当前会话消息。
4. **重启持久化**：`do: restart` 后 `config.json` 仍是 1100；modeline 浮层与设置「阅读」节两处入口
   都显示已勾选与 1100（共享同一运行期状态）。
5. **恢复跟随**：在设置页取消勾选 → `config.json` 写 `"harness_content_width": null`、第二条 range 隐藏、
   设置仍是「没有未保存的修改」；重开 modeline 浮层也回到默认单 range。

## 断言口径

- **编辑器栏宽 900 是构造出来的，不是默认值**：front-matter `config.contentWidth: 900` 写进启动配置，
  这样「勾选写编辑器栏宽」才能与「硬编码 760」区分开；断言 `content_width: 900` 与
  `harness_content_width: 900` 同时在场。
- **复选框 / range 是原生 input**：AX 里 `AXCheckBox (Agent 单独设置) Value: 0|1`、
  `AXSlider (Agent 阅读栏宽) Value: N`；`ax.focused` 判 Tab 焦点依次落在编辑器 range → 复选框 →
  Agent range（键盘通道的真实落点，读不到即 FAIL）。
- **调宽到 1100 的键盘轨迹确定**：WebKit 原生 range 的 PageUp 大格 = (max-min)/10 = 44（760 → 804 实测），
  900 + 4×44 = 1076，再 Right×24 = 1100；每个键抬起触发原生 change（写盘），最终 `waitForFile` 等 1100 落盘。
- **AX 读数文本**：`AXStaticText = "1100 px"` 与 `AXSlider Value: 1100` 并存，证明界面上显示的读数与
  range 值一致。
- **两入口同源**：重启后 modeline 浮层与设置页都断言 `Value: 1` / `1100`；设置页取消勾选后重开
  modeline 浮层再次断言未勾选与无第二条 range。

## 已知边界（如实登记）

- **transcript 消息宽度的 DOM 读数没有套件通道**：真机套件没有可用的「transcript 阅读栏宽度」DOM 度量
  动作（`styleProbe` 只读焦点元素的计算样式，`geom` 只对 AX 有 bbox 的节点生效，而 transcript 静态文本
  在 WKWebView AX 里无 bbox）。本场景因此以 `config.json` + 两入口 UI 状态（range 值 / 读数 / 勾选态）
  与截图证据（`05-Agent-1100`、`06-Agent1100-transcript`）判定「设置生效」；阅读栏的实际像素几何
  （居中、宽度、不伸出、composer 对齐）由 `tests/visual/scenes/` 的 harness 场景与整页基线判定。
- **窗口 1200×800 下 900 与 1100 的阅读栏都会被 pane 可用宽钳到 100%**：截图只证明浮层读数与状态，
  不作为「像素上变宽 200px」的判据；真宽屏观感归视觉基线与 Alex 手感抽审。
- **键盘逐键 change 会写多次**：原生 range 在键盘输入下每个 keyup 都触发一次 change；本场景只断言
  最终值与末次落盘，不把「恰好一次写」当作键盘通道的判据（指针手势的「松手写一次」由
  `38-content-width-controls` 与 `tests/visual/scenes/content-width.spec.ts` 覆盖）。
- **反向必红实测**：把「重启后 Agent range 仍为 1100」的期望故意改成 1101 跑一次 → FAIL
  （`steps.md` 里恰好这一条断言判红，`status.txt = FAIL`）；恢复 1100 后重跑 → PASS。两次读数保存在
  `.local/acceptance/` 下的场景证据目录（PASS 与 reverse-fail 各一份）。
- **合成数据**：fixture `keys.md` 与 `harness-mock-basic.json` 均为套件既有合成 fixture；
  隔离配置目录 + 合成验收 vault，不读写真实 `~/.config/lumir` 与真实 vault。