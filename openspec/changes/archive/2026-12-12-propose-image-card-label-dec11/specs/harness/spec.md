# harness 增量规格

> 起草注记（非规格正文）：本 change 把图片卡片文字行里的内容寻址文件名换成编号文字 `Image N`，并把读屏名、
> 放大遮罩替代文本与 composer 卡 × 钮读屏名一并改准。两处 MODIFIED 均整块替换（含全部场景），按
> docs/process/openspec-workflow.md「MODIFIED 是整块替换」口径照抄现行正文再改，只动下列句子：
> 「图片摘录到对话」的场景「引用 JPEG 图片按格式表原样入库」里的卡片显示描述与 transcript 还原描述；
> 「harness 图片卡的放大查看」里的读屏名一句。
> 「SVG 引用的栅格化成功路径」等条目里的「卡片引用名 `pasted-<hash16>.webp`」指数据模型里的附件身份，
> 不是显示文本，本 change 不改。

## ADDED Requirements

### Requirement: 图片卡片的文字行与可访问名

图片卡片 SHALL 在缩略图右侧显示一行文字：`Image N · W×H`。卡片的 composer 态（输入区）与 transcript 态（消息历史）共用同一份渲染，两处文字行 MUST 同形。`N` 是该卡在其所属消息（composer 态为当前输入区）里的编号，来源与徽标同一处（见「区外图片附件编号与引用」）；`W×H` 是图片像素宽高。宽高缺席（从留存引用恢复、缩略图尚未读回）时 SHALL 只显示 `Image N`，读回得到自然尺寸后 SHALL 补记为 `Image N · W×H`，MUST NOT 出现 0 或 NaN。

`Image N` SHALL 是固定英文，不随界面语言变化，且 MUST 与 `@` 钮插入的引用文本、投递给模型的标签逐字一致（用户在模型回复里读到「Image 2」时，卡片上看到的就是同一个词）。内容寻址文件名 `pasted-<hash16>.<ext>` 是卡片的数据身份，MUST NOT 出现在任何可见文本、悬停提示或可访问名里。从 vault 引用进来的图片，缩略图悬停提示显示的是 vault 相对路径，不是内容寻址文件名，该行为不变。

编号变化（例如删除排在前面的图片卡）时，同一张卡的文字行、编号徽标与可访问名 SHALL 一起重算，MUST NOT 出现徽标已重编而文字行仍是旧编号。

可访问名 SHALL 与可见文字一致：缩略图按钮的读屏名与放大遮罩里图片的替代文本 SHALL 取 `Image N`；composer 单张图片卡的组名 SHALL 取整行文字（`Image N · W×H`，宽高缺席时为 `Image N`）；composer 里同一锚点上多张卡合并成一个组时，图片卡对该组名的贡献 SHALL 是其 `Image N`（与引用卡、消息摘录卡的贡献以「 / 」连接，既有口径不变）。以上同样固定英文，MUST NOT 含文件名。composer 图片卡的 `×` 钮读屏名 SHALL 为图片专用文案（中文「移除图片」，英文 "Remove image"，随界面语言），MUST NOT 复用引用卡片的「移除摘录」。

窄面板里文字行允许被省略号截断；截断 MUST NOT 影响缩略图、编号徽标与 `@` / `×` 钮的可见与可点。本条不要求窄面板完整显示文字行。

#### Scenario: composer 粘贴后文字行是编号加宽高

- **WHEN** 用户粘贴一张 480×320 的图片，输入区出现图片卡片
- **THEN** 卡片文字行为 `Image 1 · 480×320`；卡片内任何可见文字、悬停提示与读屏名都不含 `pasted-`

#### Scenario: transcript 与恢复态同形

- **WHEN** 发送含两张图片的消息，随后从留存恢复该消息（恢复时卡片没有宽高）
- **THEN** 两张卡文字行先显示 `Image 1` 与 `Image 2`，缩略图读回后补记为 `Image 1 · W×H` 与 `Image 2 · W×H`；与发送时 composer 里的文字行同形

#### Scenario: 删除重编同步文字行

- **WHEN** 输入区按块序有图片 A / B / C，用户删除 A
- **THEN** 剩余两张卡的文字行、徽标与读屏名同时变为 `Image 1` / `Image 2`（B、C 的宽高保持）；MUST NOT 出现文字行仍为 `Image 2` / `Image 3` 的状态

#### Scenario: 文字行固定英文且与插入文本一致

- **WHEN** 界面语言分别为 `zh` 与 `en`，对同一张图片卡点击 `@` 钮
- **THEN** 两种语言下卡片文字行的 `Image N` 逐字相同，并与 `@` 插入到输入区的文本逐字相同

#### Scenario: 读屏名与放大遮罩替代文本

- **WHEN** 读取 composer 与 transcript 里图片卡的缩略图按钮读屏名，并打开该图的放大遮罩读取图片替代文本
- **THEN** 三者都是 `Image N`，不含文件名；composer 卡的 `×` 钮读屏名是「移除图片」（`zh`）或 "Remove image"（`en`），不是「移除摘录」

#### Scenario: 窄面板截断不影响操作

- **WHEN** 面板被拖窄到文字行被省略号截断
- **THEN** 缩略图、编号徽标、`@` 与 `×` 钮仍可见可点；文字行是否完整不作要求

## MODIFIED Requirements

### Requirement: 图片摘录到对话

图片 SHALL 与文本一样能作为摘录来源进入对话输入区，且**一个来源、同一协议**：由本能力插入的图片附件与
粘贴进来的图片卡片 SHALL 走完全相同的附件数据模型与投递协议（参与 `Image N` 编号、可 `@` 引用、可经移除钮删除、
投递时携带结构化标签、transcript 同构沉淀、快照恢复同一 round-trip）——MUST NOT 为摘录来源另立附件类型、编号
规则或投递字段。

**入口一：图片上的引用钮**。文档内**终态渲染出的**图片（已产出 `<img>` 的引用）SHALL 在悬停其可视盒时
浮现「Quote to chat」浮钮（与文本选区摘录钮同一文案、同一形态家族与同一钳制口径：钮整体 MUST 落在触发
它的 pane 可视区内，见既有「浮动操作钮钳制」口径）。点击 SHALL 把该图片作为图片附件插入对话输入区；面板
未打开时 SHALL 先打开面板再插入（与文本摘录同一条路径）。**加载中 / 读取失败 / 终态不可见**三类占位
没有 `<img>`，因此 MUST NOT 出现引用钮——「占位不可引用」是结构性事实，MUST NOT 靠一条需要维护的开关。

**入口二：跨图片的选区**。在编辑器 pane 中选中一段内容、且选区内含已渲染图片时，一次文本摘录手势
SHALL 产出「文本引用卡片 + 按文档序的图片附件」：卡片在前（保持既有卡片数据与语义不变），图片附件紧随其后、
按图片在选区内的出现顺序排列。整次插入 SHALL 是**一个**结构编辑步（一次撤销即撤掉整次引用）。选区内
**只有图片、没有文字**时 MUST NOT 生成文本引用卡片（`lines` / 摘录原文必填且空文本卡片在失锚链上无
意义），只插入图片附件。选区内解析不到 / 不存在的图片 SHALL 被跳过且 MUST NOT 阻断同一次引用的其余部分。
同一选区内同一路径的图片 MUST NOT 重复插入。

**来源与隐私**：引用 SHALL 只**读取** vault 内源文件，MUST NOT 改写源文件、MUST NOT 在 vault 内产生
任何新条目；字节 SHALL 落 harness 侧存储（内容寻址、去重即同文件）。人侧 SHALL 能看见图片来自哪个文件
（卡片缩略图的悬停提示含来源的 vault 相对路径）；投递给模型的内容 MUST NOT 因本能力新增来源字段或路径
文本——模型侧看到的仍是图片与 `Image N` 标签，与粘贴图片一致。

**格式与失败**：可引用的来源格式 SHALL 以 harness 侧图片写入的格式表（下称「可引用格式表」）为唯一
判定面——表内子类型按该表既有的转换规则入库（`png` 无损转 WebP、`jpeg` / `webp` 原样），表外子类型
拒绝。不支持的格式（可引用格式表之外的子类型）、超过 50MB 上限、读取或写入失败 SHALL 给人话 toast
说明原因，MUST NOT 插入卡片后留破图、MUST NOT 静默失败。一次引用含多张图时，单张失败 MUST NOT 回滚
其余已成功的插入（失败张数与原因由 toast 说明）。

图片是发送期能力：模型未声明视觉能力时，含图片的消息 SHALL 按既有「模型图片能力声明」条款拒绝发送，
不被本能力放宽。

#### Scenario: 悬停图片出现引用钮并插入图片块

- **WHEN** 文档里一张已渲染的图片被指针悬停，用户点击浮现的「Quote to chat」钮
- **THEN** 对话输入区出现该图片的图片卡片（可见缩略图、编号 `Image 1`）；vault 目录零新增或修改；
  输入区可直接继续输入问题

#### Scenario: 选区跨文字与图片时卡片与图片一起进入

- **WHEN** 用户选中一段文字、其中间含一张已渲染图片，点击文本摘录钮
- **THEN** 输入区依次出现「引用卡片（含该段文字与行范围）」与「该图片的图片附件」；附件顺序按文档序；
  一次 ⌘Z 同时撤掉卡片与图片

#### Scenario: 选区只有图片时不造空卡片

- **WHEN** 用户选中恰好覆盖一张图片的范围（无文字），点击摘录钮
- **THEN** 输入区只出现图片附件，MUST NOT 出现空文本的引用卡片

#### Scenario: 占位不可引用

- **WHEN** 文档里的图片引用处于加载中、读取失败或终态不可见（占位块）状态，指针悬停其上
- **THEN** MUST NOT 出现引用钮；该引用在选区摘录里也不产生图片附件

#### Scenario: 不支持的格式与部分失败

- **WHEN** 用户引用一张可引用格式表之外的图片（如 `gif`），或一次选区引用中含 2 张图而其中 1 张超过
  50MB
- **THEN** 不支持的格式给一次人话 toast 且不插卡片；部分失败时其余图片照常插入，toast 说明失败张数与
  原因，输入区不出现破图卡片

#### Scenario: 引用不改 vault、模型侧看不到来源路径

- **WHEN** 引用一张 vault 内图片并发送
- **THEN** vault 内文件逐字节不变、无新增条目；harness 侧存储出现该图的内容寻址文件；发送的
  content parts 里该图只带 `Image N` 标签与图片内容，MUST NOT 出现 vault 路径文本

#### Scenario: 引用 JPEG 图片按格式表原样入库

- **WHEN** 用户引用一张 `jpeg` 图片（可引用格式表内的子类型）
- **THEN** 内容寻址文件按 `.jpg` 落盘（`pasted-<hash16>.jpg`，字节原样、MUST NOT 二次有损编码），
  composer 图片卡片的文字行显示该图的真实宽高（`Image N · W×H`，不含文件名）；发送后留存里是
  `lumir-attachment://pasted-<hash16>.jpg` 引用、JSONL 无 base64，transcript 按 `Image N` 还原

### Requirement: harness 图片卡的放大查看

harness 面板里**已加载出可见缩略图**的图片卡 SHALL 支持打开既有图片放大遮罩（lightbox）：覆盖 transcript 用户消息图片卡与 composer 输入区图片卡两类表面。打开入口 SHALL 只在缩略图已挂上可用图像源（`<img>` 的 blob URL 在场）时存在；加载中 / 读回失败（`?` 占位）MUST NOT 有任何打开路径——这是结构性保证（没有可用 src 就没有监听），MUST NOT 用开关模拟。打开 SHALL 复用 `attachment-display` 的同一遮罩实现（`src/lightbox.ts`），MUST NOT 另建第二套遮罩、关闭路径或焦点管理。

打开手势 SHALL 为单击缩略图（不是整卡）：composer 卡上的 `@`（插入引用）与 `×`（移除）两个钮各自消费点击、MUST NOT 触发放大；transcript 卡无按钮，缩略图即唯一入口。单击 MUST NOT 改变 composer 的文本选区 / caret / 草稿，MUST NOT 触发卡片的任何既有动作。本版 MUST NOT 用双击：双击在编辑器图片上是既有放大手势，但 harness 图片卡上没有任何单击动作，单击更可发现且不与按钮冲突（裁决点见 proposal）。

放大图 SHALL 取该缩略图 `<img>` 的**同一 blob URL**（同一字节、已解码）；MUST NOT 为放大重新读取附件字节（`harness_read_image` 调用计数不变），MUST NOT 使用磁盘原件或发送期派生图的第二条读取路径。查看永远是附件原图的字节（同一 blob URL）。

遮罩 SHALL 保持既有模态语义：`role="dialog"` + `aria-modal="true"`、`Esc` / 点击遮罩 / 遮罩内再次双击图片三条关闭路径、关闭时交还焦点；`Tab` MUST NOT 把焦点送出遮罩。关闭后焦点 SHALL 回到触发它的缩略图；缩略图已被重建 / 移除（渲染整面重跑、消息被撤回、卡被删除）时 SHALL 回到 composer 输入区或面板的既有焦点回落点，MUST NOT 把焦点丢给 `<body>`、MUST NOT 回到编辑器正文。

缩略图 SHALL 可被键盘到达：已加载缩略图 SHALL 显式进入正向 `Tab` 序（`tabIndex=0`；加载中 / 读回失败不可聚焦）；`Enter` / `Space` 打开遮罩；composer 内 `Tab` 顺序可预期（缩略图之后是既有卡片动作区，`@` / `×` 的既有 `tabIndex=-1` 不变）。按键事件目标落在缩略图或 `@` / `×` 按钮上时 MUST NOT 触发 composer 的发送 / 编辑逻辑——按钮的原生激活先于 composer 的键盘处理。读屏名 SHALL 为 `Image N`（固定英文，MUST NOT 含文件名），与卡内文字行的 `Image N` 同源（见「图片卡片的文字行与可访问名」）；聚焦态 SHALL 用既有 focus-visible 口径（2px `--accent`，eink 按既有覆盖），MUST NOT 新增视觉 token。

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
