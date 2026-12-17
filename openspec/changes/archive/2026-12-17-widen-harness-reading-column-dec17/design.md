# Design: widen-harness-reading-column-dec17

## 1. 布局模型

- transcript 内容区（既有 padding `16px 16px 12px` 不变）内放一根阅读栏：`inline-size: min(100%, var(--layout-harness-measure))`，
  `margin-inline: auto`。实现上把上限从 `.lumir-hp-msg` 挪到「阅读栏」语义：每条消息同宽同位即可，不要求新增 DOM 包裹层。
- agent 消息子块（段落、列表、工具行、批准卡、代码块、表格滚动容器）以消息为包含块，不再各自设上限；不做负 margin 伸出。
- 用户消息：消息盒仍为栏宽，盒内 `align-items: flex-end`，气泡 `max-inline-size: 100%` 按内容收缩；who 行右对齐。
- composer（裁决点 1 通过时）：`.lumir-hp-composer` 输入区 `inline-size: min(100%, var(--layout-harness-measure))` + 居中；外侧 padding 不变。

## 2. 栏宽来源

- 新 token `--layout-harness-measure`，由 `src/content-width.ts` 统一写在 documentElement：跟随态写编辑器当前值，单独态写配置值。
  编辑器栏宽施加函数在跟随态同时更新该 token（同一调用，不靠 CSS `var()` 互引，以免 token 层出现隐性依赖）。
- `--layout-review-measure` 删除；先 `grep` 全仓消费点一次性迁走（零外部消费者，直接切断）。
- Rust：`UiConfig.harness_content_width: Option<f64>`；validate 越界置 None + warning。`config_set_ui_value` 需接受 JSON `null`
  （若现通道拒绝 null，在同一命令内允许写 null，不新开命令）。

## 3. 入口

- 浮层与设置「阅读」节：编辑器 range 下方加 `<label><input type=checkbox>Agent 单独设置</label>`；勾选后渲染第二个 range 与读数。
- 手势合同复用 `createContentWidthGesture`（新建一份 deps 指向 Harness 值），复选框 `change` 直接一次写。
- 文案新增三条（复选框 label、Agent range label、读数），走 `src/copy.ts` 既有三语表。

## 4. 视觉保真

原型（git 外，会话期产物）：`.local/design/harness-wide/index.html?opt=E&align=center&user=right&bleed=none`。
验收按并排截图观感一致，不追逐像素。

| 表面 | 口径 |
|---|---|
| 阅读栏 | 宽 = min(内容区, 有效栏宽)；居中，左右余量差 ≤1px；窄 pane 占满内容区，与现状一致 |
| agent 消息 | 段落 / 列表 / 工具行 / 批准卡 / 代码块 / 表格左缘 = 栏左缘，右缘 ≤ 栏右缘；间距、字号、圆角、底色全部沿用现值 |
| 代码块 | 宽 = 栏宽，超宽行在块内横滚（既有细条滚动条档不变） |
| 表格 | 固有宽，左对齐于栏左缘；超栏宽时在自身滚动容器横滚 |
| 用户消息 | 气泡贴栏右缘、按内容收缩；padding 8/12、底色、边框、圆角不变；who 行（10.5px、下距 4px）右对齐 |
| composer | 左右缘 = 栏左右缘（裁决点 1）；高度、圆角、控制行排布不变 |
| 状态 | hover / 复制钮 / 引用浮钮位置随消息盒移动，相对消息的偏移不变；暗色与 eink 主题同口径 |

手感类（宽屏下居中栏的「稳不稳」、Agent 单独宽度的常用值）归 Alex 手感裁决，不进机器判据。
