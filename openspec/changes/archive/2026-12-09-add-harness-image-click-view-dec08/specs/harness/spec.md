# harness 增量规格（change add-harness-image-click-view-dec08）

> 起草注记（非规格正文）：本 change 只新增一条 requirement；遮罩本体与关闭语义复用 attachment-display 的既有「图片双击放大查看（lightbox）」条，不改其条款。视觉口径见 [design.md](../../design.md) 的「视觉保真」节。

## ADDED Requirements

### Requirement: harness 图片卡的放大查看

harness 面板里**已加载出可见缩略图**的图片卡 SHALL 支持打开既有图片放大遮罩（lightbox）：覆盖 transcript 用户消息图片卡与 composer 输入区图片卡两类表面。打开入口 SHALL 只在缩略图已挂上可用图像源（`<img>` 的 blob URL 在场）时存在；加载中 / 读回失败（`?` 占位）MUST NOT 有任何打开路径——这是结构性保证（没有可用 src 就没有监听），MUST NOT 用开关模拟。打开 SHALL 复用 `attachment-display` 的同一遮罩实现（`src/lightbox.ts`），MUST NOT 另建第二套遮罩、关闭路径或焦点管理。

打开手势 SHALL 为单击缩略图（不是整卡）：composer 卡上的 `@`（插入引用）与 `×`（移除）两个钮各自消费点击、MUST NOT 触发放大；transcript 卡无按钮，缩略图即唯一入口。单击 MUST NOT 改变 composer 的文本选区 / caret / 草稿，MUST NOT 触发卡片的任何既有动作。本版 MUST NOT 用双击：双击在编辑器图片上是既有放大手势，但 harness 图片卡上没有任何单击动作，单击更可发现且不与按钮冲突（裁决点见 proposal）。

放大图 SHALL 取该缩略图 `<img>` 的**同一 blob URL**（同一字节、已解码）；MUST NOT 为放大重新读取附件字节（`harness_read_image` 调用计数不变），MUST NOT 使用磁盘原件或发送期派生图的第二条读取路径。查看永远是附件原图的字节（同一 blob URL）。

遮罩 SHALL 保持既有模态语义：`role="dialog"` + `aria-modal="true"`、`Esc` / 点击遮罩 / 遮罩内再次双击图片三条关闭路径、关闭时交还焦点；`Tab` MUST NOT 把焦点送出遮罩。关闭后焦点 SHALL 回到触发它的缩略图；缩略图已被重建 / 移除（渲染整面重跑、消息被撤回、卡被删除）时 SHALL 回到 composer 输入区或面板的既有焦点回落点，MUST NOT 把焦点丢给 `<body>`、MUST NOT 回到编辑器正文。

缩略图 SHALL 可被键盘到达：已加载缩略图 SHALL 显式进入正向 `Tab` 序（`tabIndex=0`；加载中 / 读回失败不可聚焦）；`Enter` / `Space` 打开遮罩；composer 内 `Tab` 顺序可预期（缩略图之后是既有卡片动作区，`@` / `×` 的既有 `tabIndex=-1` 不变）。按键事件目标落在缩略图或 `@` / `×` 按钮上时 MUST NOT 触发 composer 的发送 / 编辑逻辑——按钮的原生激活先于 composer 的键盘处理。读屏名 SHALL 含 `Image N` 与文件名，与卡内既有可访问名同源；聚焦态 SHALL 用既有 focus-visible 口径（2px `--accent`，eink 按既有覆盖），MUST NOT 新增视觉 token。

本版 SHALL 每次只打开被点的那一张；MUST NOT 提供上一张 / 下一张导航、MUST NOT 引入跨消息的图像集合概念。assistant 消息里的 Markdown 图片 MUST NOT 进入本条：harness transcript 的 Markdown 渲染按既有隐私口径不加载模型给出的图片 URL（`Image` 节点按转义文本呈现），因此没有可放大的 `<img>`。

遮罩与缩略图 SHALL 沿用既有主题口径：遮罩用 `--scrim`（三主题各自取值），图片本体 MUST NOT 加滤镜 / 反色 / 边框 / 阴影；eink 下与既有 lightbox 完全同形。打开 / 关闭 MUST NOT 改变 transcript 文本、composer 内容、卡片编号或草稿，MUST NOT 写 JSONL。

#### Scenario: transcript 单击缩略图打开并归还焦点

- **WHEN** transcript 里一条用户消息带已加载的图片卡，用户单击其缩略图，随后按 `Esc`
- **THEN** 遮罩打开并显示同一张图；`Esc` 关闭后焦点回到该缩略图；transcript 文本、消息顺序与 JSONL 逐字节不变

#### Scenario: composer 按钮不误触发

- **WHEN** composer 图片卡已加载缩略图，用户分别单击缩略图、`@` 钮与 `×` 钮
- **THEN** 单击缩略图打开遮罩；单击 `@` 只插入 `Image N` 文本、单击 `×` 只移除该卡；两种按钮路径都不出现遮罩

#### Scenario: 加载中与失败没有打开路径

- **WHEN** 同一面板里分别存在加载中的缩略图、读回失败的 `?` 占位与一张已加载成功的图片，用户依次单击前两者；随后单击成功那张
- **THEN** 前两者不出现遮罩（正观测保证「不出现」不是恒真）；成功那张能打开——打开入口只存在于有可用 blob URL 的缩略图

#### Scenario: 键盘打开与焦点可见

- **WHEN** 用户用 `Tab` 把焦点移到图片缩略图，按 `Enter`；关闭后再按 `Space`
- **THEN** 两次都打开遮罩；缩略图在聚焦时显示既有 focus-visible 描边；遮罩内 `Tab` 不把焦点送出

#### Scenario: 放大不重读附件字节

- **WHEN** 打开一张已加载缩略图的遮罩，比对打开前后的 `harness_read_image` 调用计数与放大图 src
- **THEN** 调用计数不变；放大图与缩略图使用同一 blob URL 字符串（原分辨率）

#### Scenario: 多图只打开所点那一张

- **WHEN** 一条消息带三张已加载图片，用户依次单击第 2 张与第 3 张
- **THEN** 每次遮罩只显示被点的那一张；不出现上一张 / 下一张控件，也不改变卡片编号

#### Scenario: 三主题与 eink 同形

- **WHEN** 分别在 light / dark / eink 主题打开同一张图片
- **THEN** 遮罩底色取该主题 `--scrim`，图片本体无滤镜 / 反色 / 新边框；eink 下与既有编辑器 lightbox 的形态同形（结构断言 + 像素场景各判一次）
