# Design: 设置项 + modeline 阅读内容区域宽度

## 1. 单源与事件合同

运行期当前值仍由编辑器闭包与 `documentElement` 的 `--layout-doc-measure` 表达，启动值仍来自 `config_get`。共享 range 控制器不保存“当前宽度”；它只按 range 保存一次手势的起点，并登记需要同步的原生控件。

- `input`：钳制到既有 `[760,1200]`，经既有广播 `setContentWidth` 写 token 并逐 pane `requestMeasure()`，随后同步两个 range、output 与 `aria-valuetext`；不调用 IPC。
- `change`：先施加最终值；仅当最终值不同于手势起点时调用一次既有 `config_set_ui_value("content_width", width)`。无变化不写，写失败沿用 toast + `config_warning` 且运行期不回滚。
- 键盘与辅助技术未经过 pointerdown 时，首次 `input` 前以当时运行期值补记起点；原生 `change` 后清除起点。设置与 modeline 共用同一控制器，不复制事件语义。

设置面板阅读节是独立即时控件，不进入 `Draft`、`draftIsDirty`、`buildPatch` 或页级还原。设置保存中该 range 与其他编辑控件一起禁用，避免异步快照返回期间继续交互；关闭设置不回滚已提交的栏宽。

## 2. modeline 与焦点

入口位于版本号退让段之后、行号/主题/语言按钮之前。宽窗显示 `↔ 栏宽`，窄于 760px 隐藏文字但保留 24×24 按钮和完整可访问名。按钮不占正文高度，不新增 modeline 常驻数值。

调节面使用原生 `popover="auto"`，挂 `document.body`，避免祖先裁切。打开后 range 持焦；Escape 通过既有 escape-router 的同一准入与层栈关闭并交还入口。轻点其他控件造成 light dismiss 时，若焦点已经落到新控件，不强制抢回入口。设置打开、Harness 的“去设置”和菜单/命令打开设置都先关闭该浮层，防止它留在 `#app inert` 之外。

## 3. 旧面切断与不变量

删除 `createContentWidthDrag`、手柄 DOM/CSS、`WIDTH_HANDLE_LABEL` 消费、装配显隐/重定位调用、旧视觉断言与场景 38 的手柄步骤。验收 runner 的 `textareaEdge` 只服务旧手柄，随场景一并删除；通用 CGEvent drag 保留给真实 range 和其他现有场景。

以下链路只换触发源，不改实现语义：

- Markdown grid 中列仍是 `minmax(0, token)`，可见外框受 pane 容量约束；容量值不回流到 range 或配置。
- code 分支继续满 pane，不消费 token；Markdown 全部 pane 继续共享阅读意图。
- Markdown nowrap 的 contentDOM 可见窗口、caret/selection 揭示，以及代码块/宽表局部横滚不变。
- range 调整只改 CSS token 与测量，不写 `EditorState.doc`，不进撤销，不改 dirty。

## 4. 机器判据与反向必红

- 纯逻辑：默认/上下限；input 零写；change 一次写；无变化零写；两个独立手势起点互不串值。
- 真实前端：range 原生属性与 label、双入口交叉一致、预览期 `__uiValueWrites=[]`、松手恰好一项、重开/重载保持、文档与 dirty 不变。
- 焦点/结构：Popover 进出焦点、Escape、light dismiss、设置模态 inert、旧手柄零节点、设置三节、保存中 range 禁用。
- 几何：1200/700/560、三主题、双 pane 的入口尺寸与 modeline 无横向溢出；实际列宽不超过 pane 容量；code 满 pane 与 Markdown 块级横滚目标场景不回退。
- 反向输入：实现前旧合同必须红；实现后分别注入“预览即写、重复写、不同步、错误焦点、入口尺寸不足/溢出”等故障，相关断言必须红，恢复后绿。红绿输出落主仓 `.local/reviews/settings-modeline-content-width-nov28/`。

## 5. 视觉保真

以 2026-11-27 B 原型为行为与节奏参照，验收对象是生产候选并排图，不追求独立 HTML 与产品逐像素相等。

- **布局节奏**：设置“阅读”位于模型接入之前，沿用既有 section/pane 的 16px 节距、12–14px pane 内边距与单列表单。range 与数值同行，说明在控件上方；不增加 TAB/侧栏。
- **modeline**：入口沿用行号/主题/语言 chip 的 micro 字、semibold、pill、1px 透明边框与 12px 左间距；最小 24×24，窄窗只隐藏文字，不改变 25px modeline 高度。
- **浮层**：宽不超过 320px、左右至少 14px 视口留白，贴 modeline 上方；沿用 `preview-bg`、`border`、`r10`、既有阴影，eink 无阴影并加强描边。range 保留原生语义和清晰 `:focus-visible`，不伪造滑块。
- **字层级**：节标题沿用 11px/650/大写间距，字段 label 11.5px，说明 11px，数值 12px tabular-nums；三主题只消费既有 token，不新增色值。
- **状态**：hover 使用既有 `--hover`，focus 使用 2px `--accent` outline 与 offset；eink 用黑白描边。减少动态效果偏好下不新增动画。
- **基线纪律**：宽/窄、三主题、双 pane、设置页候选只写主仓 `.local/reviews/settings-modeline-content-width-nov28/`。正式基线未经 Alex 后续过目不更新。

## 6. 被否决方案

- **宽度进入设置 Draft**：会形成第二份待保存状态，并让关闭/取消语义与已实时生效的正文冲突，违背 Alex 批准的例外。
- **保留手柄作为额外资势**：保留命中、键盘、AX 与测试死面，违背明确“不保留手柄”。
- **自绘 div 滑块或连续防抖写盘**：丢失原生键盘/读屏行为；连续写盘让配置 IO 跟随指针事件，违背一次手势一次写。
- **把容量钳制值同步到 range/config**：窗口或分栏变化会静默改写用户意图，破坏重开/重载与多 pane 一致性。
