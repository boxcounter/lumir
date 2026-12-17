## MODIFIED Requirements

### Requirement: Harness 阅读密度、消息节奏与阅读宽

harness transcript SHALL 以 `calc(var(--fs-body) * var(--lumir-hp-scale, 1))` 与 `var(--lh-chat)` 呈现正文，
默认缩放档计算值为 15px/1.58（行高 23.7px）；外侧 padding SHALL 为 `16px 16px 12px`，消息间距 SHALL 为
16px。composer 外侧 padding SHALL 为 `12px 16px 16px`。字号 SHALL 继续受编辑器与 Harness 共享缩放比控制，
MUST NOT 另立 Harness 字号状态。

assistant 正文里的段落、普通列表、代码、引用、表格与块级 slot SHALL 以 8px 纵向间距分隔，首末块相应外边距
归零；`slot > codeblock/table-scroll/table` 的嵌套 margin 链路 SHALL 同步归零，MUST NOT 叠出双倍间距。
列表缩进 SHALL 为 24px，相邻列表项上距 2px，项内段落间距 4px。正文 SHALL 使用
`overflow-wrap:anywhere; word-break:normal`，长 URL MUST NOT 撑宽 transcript；表格内 URL 仍由固有宽与
局部横滚合同承担。

用户气泡 padding SHALL 为 8/12px；底色、边框、圆角与正文档配色不变。角色 meta 行 SHALL 保持 10.5px，
下距 SHALL 为 4px。角色与时间的颜色分层按「消息呈现」执行。

transcript 的消息 SHALL 排在一根**阅读栏**里，栏宽取 Harness 有效栏宽 token `--layout-harness-measure`：
`ui.harness_content_width` 缺省时跟随编辑器栏宽 `ui.content_width`（默认 760px），单独设置时取该值（见 content-width
「Harness 栏宽配置项与跟随语义」）。该值是**上限而非固定宽**：transcript 内容区不足栏宽时阅读栏占满内容区；
超出时阅读栏 SHALL 在内容区水平居中，左右余量差 ≤1px。agent 消息、工具行、批准卡、代码块与表格 SHALL 以阅读栏
为包含块，MUST NOT 伸出阅读栏；超出栏宽的代码与表格继续由各自既有局部横滚承担。用户消息 SHALL 贴阅读栏右缘：
气泡按内容收缩、不超过栏宽，其角色 meta 行同样右对齐。该上限 MUST NOT 作用于 pane 或 Harness 容器；
`--layout-review-measure` token SHALL 退役，MUST NOT 另立第二份 Harness 栏宽真源。

#### Scenario: 默认缩放档的阅读节奏

- **WHEN** 以默认 `--lumir-hp-scale=1` 打开含多段回答、三级列表与用户消息的 Harness
- **THEN** transcript 的计算样式为 15px/23.7px、padding `16px 16px 12px`、gap 16px；普通块间距为 8px
  且首末归零，列表缩进 / 项距 / 项内段落分别为 24px / 2px / 4px；用户气泡 padding 为 8px 12px，
  who 下距为 4px

#### Scenario: 三宽度下的消息上限与左缘

- **WHEN** 同一合成消息（含用户消息、agent 段落、超宽代码块与宽表）在默认跟随、编辑器栏宽 760 下，分别于
  1200×800、1800×900、2400×1000 视口的默认 1:1 Harness pane 中呈现
- **THEN** 1200 与 1800 组内容区不足栏宽，阅读栏占满 transcript 内容区（约 448.5px、748.5px，容差 1px）；2400 组
  阅读栏为 760px（容差 1px）且左右余量差 ≤1px；三组中代码块与表格滚动容器的左右缘都不越出阅读栏（±1px），超宽代码 `scrollWidth > clientWidth`；
  用户气泡右缘与阅读栏右缘一致（±1px）且其 who 行右对齐；pane 宽不随之改变

#### Scenario: 共享缩放比仍然生效

- **WHEN** 通过既有字号命令把编辑器与 Harness 同步调到非默认缩放档，再按 ⌘0
- **THEN** transcript 与 composer 字号随 `--lumir-hp-scale` 同步变化且行高比仍为 1.58；间距、控件最小尺寸
  和阅读栏宽上限不二次缩放；⌘0 后两个内容面回各自基线，全程不新增 Harness 独立字号状态

#### Scenario: 长正文不撑宽 transcript

- **WHEN** 三主题 × 三宽度九组中均放入长 URL、长段落与三级嵌套列表
- **THEN** 每组 `.lumir-hp-transcript` 均满足 `scrollWidth === clientWidth`，正文链接文本完整可见，
  列表续行不越出消息；设置 transcript 纵滚到底后 `scrollTop > 0`

### Requirement: Harness composer、空态与运行提示排版

composer 输入 SHALL 以 `calc(var(--fs-body) * var(--lumir-hp-scale, 1))` 与 `var(--lh-chat)` 呈现，默认
计算值为 15px/1.58；min-height SHALL 为 48px，padding SHALL 为 10/12/4px。placeholder SHALL 取
`--text-2`，top / left 分别为 10/12px，与首行输入位置一致。既有 max-height、纵滚、控制行、焦点、CodeMirror
文本 / 选区 / IME 与发送行为 MUST NOT 改变。composer 外侧 padding 不变；composer 输入区 SHALL 与 transcript 阅读栏同宽同位（左右缘各 ±1px），内容区不足栏宽时
随 pane 可用宽伸缩。

空态容器 SHALL 为 13px/1.58、`--text-2`、24px padding；现有居中方式与容器几何不变。空态内容 SHALL
是紧凑的动作 tips（至少 ⌘⇧A 展开 / 收起 Harness 面板与 Quote to chat 两条），MUST NOT 引入大卡片、
按钮、输入框或新的视觉层；tips 内部字号可小于容器字号，但 MUST 沿用既有 token。MUST NOT 重做空态
容器的几何与排版基线。运行阶段提示 `.lumir-hp-stage` SHALL 取 `--text-2`；其位置、既有不定态进度、
动画与交互不变，进度区移动明确不属于本 requirement。

有序承接 SHALL 固定为 `fix-harness-approval-visibility-nov23` → 本 change →
`move-harness-progress-to-output-tail-nov23`。前置审批可见性 change 未归档且 `--archived` 审计未 PASS 时，
本 change MUST NOT 施工；前置阶段色 `--text-3` 由本 change 改为 `--text-2`。本 change 未归档、审计未 PASS
且新 idle 基线未经 Alex 批准落盘时，后续尾行 change MUST NOT 施工。后续 change SHALL 继承本 change 的
阶段 `--text-2`、16px gap、`16px 16px 12px` transcript padding 与空态排版，不得恢复旧值。

后续尾行 change 若仍取 2px 净间距，SHALL 把旧 `calc(var(--sp-2) - var(--sp-4))` 重算为
`calc(var(--sp-2) - var(--sp-8))`；仅在后续 change 把空态改为绝对定位时，四边 SHALL 按新 transcript
padding 取 `top/right/left:var(--sp-8); bottom:var(--sp-6)`，并继承 13px/1.58、`--text-2`、24px padding。
其“idle 零漂移”SHALL 只相对本 change 后的新 idle 基线判定。

#### Scenario: composer 默认计算值与 placeholder 对齐

- **WHEN** composer 为空并随后输入首行文字
- **THEN** 输入计算字号 / 行高为 15px / 23.7px、min-height 为 48px、padding 为 10px 12px 4px；
  placeholder top/left 为 10px/12px、颜色为 `--text-2`，与首行行位一致；输入后 placeholder 退场，
  空态与首行输入态不出现异常高度跳变

#### Scenario: composer 不被 720px 封顶

- **WHEN** 分别在 1200×800、1800×900、2400×1000 视口打开 Harness（默认跟随，编辑器栏宽 760），再把编辑器栏宽
  调到 1000
- **THEN** composer 外侧 padding 为 12px 16px 16px；1200 组 composer 随 pane 可用宽伸缩，宽 / 超宽组 composer 输入区
  左右缘与阅读栏左右缘一致（±1px），栏宽 1000 时同步变为 1000px；输入、模型 chip、ctx 读数与发送钮均在 composer
  内，无横向控制行溢出或遮挡

#### Scenario: 空态与运行提示只改指定排版

- **WHEN** 分别查看空会话与工具循环进行中的 Harness
- **THEN** 空态容器为 13px/20.54px、`--text-2`、24px padding，现有居中方式不变；容器内是紧凑
  tips（无按钮 / 输入框），旧长提示文字不在场；阶段提示为 `--text-2`，不定态进度与阶段位置、
  动画和运行行为保持原样

#### Scenario: 后续尾行 change 按本 change 的新几何承接

- **WHEN** 前置审批可见性 change 和本 change 已依次归档且审计 PASS，本 change 的新 idle 基线已获 Alex
  批准并落盘，随后 `move-harness-progress-to-output-tail-nov23` 开始施工
- **THEN** 尾行阶段提示继承 `--text-2`，不恢复 `--text-3`；2px 净间距按 16px gap 使用
  `calc(var(--sp-2) - var(--sp-8))`；空态绝对定位四边使用 `sp-8/sp-8/sp-6/sp-8`，并继承本 change 的
  13px/1.58、`--text-2`、24px padding；其 idle 对拍使用本 change 后的新基线，不使用旧 8px gap、
  `8/8/4px` transcript padding 或旧空态配方
