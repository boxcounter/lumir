# harness 增量规格（change harness-message-clock-dec17）

> 起草注记：MODIFIED 块按当前 living spec 整块复制再改（archive 整块替换）。

## MODIFIED Requirements

### Requirement: 消息呈现

transcript 中的用户与 agent 消息 SHALL 在顶部带角色行（who 行，只含角色名）；时间读数 SHALL 位于消息底部操作行（见「消息底部操作行」条），不再与角色同行。角色行与时间读数均视觉上降档于消息正文（micro 字号；角色取二级文字色 `--text-2`，时间读数取三级文字色 `--text-3`）。用户消息 SHALL 以气泡呈现，与 agent 消息的平铺正文一眼可分：light / dark 档取内容底色一族、柔和边框、圆角的气泡面，eink 档取正文纸面 + 结构档 1px 描边（MUST NOT 铺大片灰实底——e-ink 的中间调靠抖动呈现，压在灰底上的正文发糊）；气泡正文 SHALL 取正文档（与 agent 正文同档），MUST NOT 为「降一档」而压暗正文——正文可读性由气泡面与描边承担区分，气泡正文与其承载面的对比度 SHALL ≥ 7:1（WCAG AAA 正文档），三主题各自成立；agent 消息 SHALL 平铺排版（无气泡）。读数 SHALL 为绝对时刻 `MM-DD HH:mm`（24 小时制、本地时区），与当前不同年的消息 SHALL 前缀年份 `YYYY-MM-DD HH:mm`；live（本轮上屏打戳）与 restored（快照恢复与会话恢复重放）两种来源 SHALL 同一形态，来源只记在消息 dataset 上、不影响读数（Alex 2026-12-17 裁决：相对读数改为绝对时刻）。快照 / 恢复重建的消息 SHALL 以后端时间戳（`PanelMessage.ts`）显示真实读数；**会话恢复的 ts SHALL 来自留存记录的信封**（wire 项自身不带时间戳，按项在记录序里的产出时刻归属，见 design §3）；无时间戳可归的消息 SHALL 不显示时间读数（who 行仍显示角色）、SHALL NOT 伪造读数。快照消息面 SHALL 保真：正文为空的 assistant 轮（模型只发工具调用、无正文）MUST NOT 落成面板记录——快照恢复 MUST NOT 出现只有角色 meta 行、正文为空的「空气泡」；工具记录（`role: tool`）SHALL 持久化摘要（`PanelMessage.summary`），成功为调用参数摘要、失败含细分状态与错误码，使 webview 重载后工具行仍有信息；成功侧的参数摘要是**单行**人话文本，`cli_run` 为「命令 + 参数」拼接且**命令本体恒在最前**（参数 JSON 原样截断时，排在命令之前的 `args` 会把它挤出可见头部，工具行只剩一串参数），含空白或引号的参数 SHALL 加引号使参数边界可辨。同一份摘要 SHALL 是 live 事件、面板持久化与恢复重建三条路径的同一份（MUST NOT 各算各的）；恢复路径读到旧快照的参数 JSON 时 SHALL 按同一形态人话化呈现。

#### Scenario: 新消息带 meta 行

- **WHEN** 发送一条提问并收到 agent 回答
- **THEN** 两条消息顶部都带角色行，底部操作行都带时间读数（用户消息气泡与 agent 平铺正文同档）；读数为 `MM-DD HH:mm` 绝对时刻

#### Scenario: 角色与时间的颜色分层

- **WHEN** 在 light / dark / eink 下读取任一用户或 agent 消息的角色行与底部操作行的时间节点
- **THEN** 角色节点消费 `--text-2`，时间节点消费 `--text-3`，二者均保持 10.5px；角色在实际面板背景上的
  对比度 ≥4.5:1，时间继续作为刻意退后的 meta，不改变其文本、数据时间戳或刷新行为

#### Scenario: 恢复消息按后端时间戳显示

- **WHEN** webview 重载或 pane 恢复后从快照重建 transcript，或从会话浮层恢复历史会话后重放 transcript
- **THEN** 携带 `ts` 的恢复消息按该戳显示时间读数（`MM-DD HH:mm`，跨年加年份）；缺 `ts` 的消息只显示角色、不显示时间读数（不伪造）

#### Scenario: 工具轮快照保真

- **WHEN** 模型某轮只返回工具调用、无正文文本，随后 webview 重载从快照恢复
- **THEN** transcript 不出现只有角色 meta 行、正文为空的 agent 消息；工具行仍显示调用参数摘要（调用失败时显示细分状态与错误码）

#### Scenario: 语言切换重绘

- **WHEN** 界面语言切换（zh ↔ en）
- **THEN** 角色名与时间读数随 `onRelabel` 重绘为对应语言；时间读数数字形态与语言无关，重绘前后不变

#### Scenario: 会话恢复的消息带留存时间

- **WHEN** 从会话浮层选择一个历史会话恢复（源会话留存在盘上，可能已跨天）
- **THEN** 重放出的每条消息的 meta 行都带该消息在源会话里的时间读数（用户消息 = 它所属请求的发送时刻，助手回复 = 产出它的那次响应时刻）；跨天的消息同样显示绝对时刻而不是「昨天」；源记录缺 `ts` 时该消息不显示时间读数

### Requirement: Harness 次级动作的视觉与指针命中区

Harness 的次级图标动作 SHALL 遵守 `docs/specs/pointer-targets.md` 的次级图标动作指针命中区合同。
本条首批消费者是 transcript 的消息复制 / 撤回、composer 引用 / 消息摘录 / 图片卡片的移除 ×，以及图片卡片的 @。
实现 MUST 分离图标视觉尺寸、可见按钮底板与实际指针命中区：实际命中区 SHALL 默认至少为 28×28 CSS px，
受限候选的宽、高 MUST 各自不低于 24 CSS px；不得把图标或紧凑底板的尺寸当成命中尺寸，也不得把 28 写成 W3C 标准。
本 requirement MUST NOT 被实现为触屏式 44px 桌面按钮改造。

复制动作 SHALL 使用无依赖的内联 SVG，视觉视盒约为 14×14 CSS px，MUST NOT 继续依赖字符 `⧉` 的字体造型；
× SHALL 保持约 14px 的紧凑 glyph，@ SHALL 保留既有 mono 视觉层级。撤回 SHALL 保持既有 12px 撤销 SVG 与
20×20 CSS px 可见盒，只扩实际命中层，MUST NOT 恢复文字。复制 / 撤回的显隐 SHALL 按「消息底部操作行」条
（最新一轮常驻、更早消息 hover 或键盘焦点显形，隐藏预留高度）；图片 @ / × SHALL 继续恒显。可见底板保持轻量，
命中区扩大 MUST NOT 同步放大成视觉大按钮。消息复制 / 撤回的可见底板 SHALL 默认透明（只显示 `--text-3` 图标），仅在指针 hover 该按钮时显出 `--hover` 底板并把图标提到 `--text`（Alex 2026-12-17 裁决：常驻底板抢眼）。撤回的 pointer / focus 双激活源预览、tail notice 在场时整段不预览、
完整后果提示与既有后端拒绝语义 MUST NOT 因命中区扩大而改变。

所有相关状态下的实际命中区 MUST 满足：相邻动作的命中矩形无正面积交集；在元素完整可见的稳态下不被祖先裁切、
不越过容器形成不可达区域；不截获正文、摘录、出处或其他既有内容区域的指针操作。复制 success 文案变宽、语言切换、
撤回 disabled 与 focus 状态也属于同一几何合同，撤回动作层 SHALL 在需要时同步让位，且不得推挤消息 / 文档布局。
hover / focus / 显现 / 消退 MUST NOT 改变消息行高、文档文本、composer 精确 anchor、卡片块序、选区或 history。

嵌套在可点击引用 / 消息摘录卡片内的 ×，其整个命中区 SHALL 只执行一次移除并阻止父卡跳转；中心与透明边缘同权。
父卡自身的大面积 MUST NOT 计作 × 的命中区，命中区之外的父卡 SHALL 保持既有跳回行为。图片 @ / × 的整个命中区
SHALL 各自只执行一次插入引用 / 移除，不得互相串发或改变既有选区、编号反查与焦点语义。

全部动作 SHALL 保留既有 accessible name；icon-only 动作 MUST 有可访问名，inline SVG MUST NOT 另产独立读屏控件。
复制源、复制成功反馈与约 1.5s 消退、撤回可用性 / disabled 提示、@ 的 `Image N` 插入行为均保持不变。
复制 / 撤回的既有键盘路径不变；composer 卡片及其 @ / × SHALL 继续遵守既有 `tabIndex=-1` 与 CodeMirror 键盘模型，
MUST NOT 因本条款新增 Tab 停靠点或接管文本编辑按键。

#### Scenario: 消息动作的三层尺寸与状态几何

- **WHEN** 在最后一条用户消息与一条 agent 消息上分别检查复制 / 撤回的正常、hover、focus-visible、disabled、success
  与 zh / en 状态，并读取真实矩形和命中结果
- **THEN** 实际命中区默认达到 28×28 CSS px（含 success 完整文案的复制动作可更宽），任何方向不小于 24；复制 SVG 保持小巧，
  可见底板不变为触屏式大按钮；复制 / 撤回的显隐按「消息底部操作行」条，显现 / 隐藏不改变消息行高与正文布局
- **AND** 复制 success 显示完整既有文案期间，撤回命中区同步让位，两者无交集；反馈约 1.5s 消退后几何恢复，
  disabled 撤回不执行动作

#### Scenario: composer 动作槽不重叠且不遮内容

- **WHEN** composer 分别含引用 / 消息摘录卡与带 @ + × 的图片卡，在默认 / 窄 pane 和相关缩放档读取动作与内容几何
- **THEN** 每个 × 与 @ 的实际命中区默认达到 28×28 CSS px，@ / × 之间无正面积交集；动作区不被祖先裁切，
  不与可见摘录、出处、正文或其他既有内容矩形相交，卡片块序与 composer 文档 / 选区 / history 不变

#### Scenario: 引用卡 × 的中心与透明边缘不触发父卡

- **WHEN** 用真实指针分别点击引用 / 消息摘录卡 × 的中心、四边内侧与近角透明扩展，再点击紧邻命中区之外的父卡
- **THEN** 每次点击 × 只移除对应卡片一次，父卡跳回处理器零调用；点击命中区之外的父卡才执行既有跳回原文 / 来源消息，
  不把父卡面积当作 × 的命中区

#### Scenario: 图片 @ 与 × 的真实命中互不串发

- **WHEN** 用真实指针点击图片 @ 与 × 的中心及相邻透明边缘
- **THEN** @ 只在当前文本选区插入一次正确的 `Image N`，× 只移除对应图片一次；两者不互相触发，
  既有选区、编号反查与焦点语义不变

#### Scenario: 可访问名与 composer 键盘模型保持

- **WHEN** 读屏读取复制、撤回、@、× 与 composer 子树，并用键盘经过复制 / 撤回和 composer
- **THEN** 全部动作保留既有 accessible name，复制内联 SVG 不另产读屏控件；复制 / 撤回有既有 focus-visible 路径，
  composer 卡片及 @ / × 仍为 `tabIndex=-1`，Enter、IME、Backspace / Delete、⌘A、⌘C 与 history 行为不变

#### Scenario: 机器判据验证真实几何与命中

- **WHEN** 为本条新增或修改自动化断言
- **THEN** 断言使用真实矩形与 `document.elementFromPoint()` 或等效方法检查中心、边缘、相邻隔离、裁切与内容保护，
  并通过真实指针事件核对动作 / 父卡副作用；只读取 CSS 声明 MUST NOT 被判为命中 PASS
- **AND** 每条断言分别以尺寸回退、相邻重叠、祖先裁切、正文覆盖或事件隔离失效等必红输入实测 FAIL，
  恢复后实测 PASS，红 / 绿证据分别留存

### Requirement: 消息底部操作行

消息的操作行 SHALL 位于消息底部（正文、思考块与工具块之后），MUST NOT 再放在消息右上角；顶部的 `who` 行
SHALL 只保留角色名，时间读数 SHALL 从 who 行移到操作行。操作行的内容 SHALL 按消息类型为：assistant 消息 =
时间读数 + 复制钮；最后一条用户消息 = 时间读数 + 复制钮 + 撤回钮；其它用户消息 = 时间读数 + 复制钮。
时间读数 SHALL 沿用「消息呈现」条的绝对时刻形态（`MM-DD HH:mm`，跨年加年份）与数据时间戳；
无时间戳可归的消息 MUST NOT 伪造时间读数（也无 when 节点）。复制钮与撤回钮 SHALL 沿用「Harness 次级动作的
视觉与指针命中区」条的视觉 / 命中区口径（实际命中区 28×28 CSS px、既有图标与可访问名）与既有复制 / 撤回
语义；只调工具没有正文的 assistant 消息 MUST NOT 渲染复制钮（无源可复制），但 SHALL 保留时间读数。

显隐 SHALL 只让**最新一轮**常驻：最新一轮 = 最后一条用户消息及其后的 assistant 消息；该轮内每条消息的
操作行 SHALL 常驻显示。更早消息的操作行 SHALL 默认隐藏，仅在该消息被指针 hover 或消息内获得键盘焦点时
显示；进入新一轮后上一轮 SHALL 回到默认隐藏态。隐藏 SHALL 用 opacity（MUST NOT 用 display:none）并始终
预留操作行高度——显示 / 隐藏 MUST NOT 改变消息行高，也 MUST NOT 位移正文或相邻消息。隐藏态的操作行 MUST
NOT 截获指针命中（pointer-events: none），但其按钮 MUST 仍保留在 Tab 序内：键盘 Tab 聚焦其按钮时该消息的
操作行 SHALL 显示（MUST NOT 用 visibility: hidden 把按钮移出 Tab 序而使键盘无法到达）。最新一轮、hover 与
键盘焦点三者任一成立时，该消息的操作行 SHALL 以 opacity: 1 显示并恢复可命中的指针命中区。

流式输出中 MUST NOT 渲染该轮 assistant 消息的操作行：assistant 消息在生成中 / 等待批准 / 停止中 SHALL NOT
渲染操作行；该轮 assistant 消息的操作行 SHALL 仅在该轮终态出现——完成、用户停止、出错三者之一。因此该轮
assistant 消息的操作行出现即表示该轮已结束。在途期间最后一条用户消息的操作行仍常驻，撤回钮 disabled、以
0.45 不透明度显示，title 提示先停止本轮（编排方 2026-12-16 裁决）。停止 /
出错 / 转向的既有终态标注（「已停止」「未完成」「已按你的消息转向」）SHALL 并入该操作行内与时间读数同行
显示，MUST NOT 另起一行或挂在正文末尾；既有标注文案与判定语义不变。终态结束的该轮 assistant 消息若没有
任何正文，SHALL 仍渲染带时间读数的操作行。

#### Scenario: 操作行内容按消息类型

- **WHEN** 发送一轮对话并收到回答（最后一条用户消息及其后的 assistant 消息各有操作行）
- **THEN** 两条消息顶部都只有角色行（无时间读数）；消息底部操作行为：assistant 消息 = 时间读数 + 复制钮，
  最后一条用户消息 = 时间读数 + 复制钮 + 撤回钮；其它更早用户消息 = 时间读数 + 复制钮（无撤回钮）

#### Scenario: 最新一轮常驻、更早消息 hover 或键盘聚焦才显示

- **WHEN** 已有两轮对话；分别读取最新一轮消息、更早消息（未 hover / 未聚焦）、再把指针移到更早消息上、
  再用 Tab 把焦点移到该消息操作行内的按钮上
- **THEN** 最新一轮消息的操作行为 opacity 1 且可命中；更早消息的操作行在未 hover / 未聚焦时 opacity 0
  且 pointer-events: none（仍占原高度，消息行高与正文 / 相邻消息几何不变）；hover 或键盘焦点落在该消息内
  时其操作行 opacity 1 并可命中；显示 / 隐藏前后消息几何逐值不变

#### Scenario: 流式期间无操作行、终态才出现

- **WHEN** 一轮回答正在流式输出（已有思考 / 正文 / 工具调用），随后分别以 done / aborted / error 收口
- **THEN** 流式期间该轮 assistant 消息没有操作行；任一终态收口后操作行才出现（该轮行为结束信号）

#### Scenario: 停止 / 出错 / 转向标注并入操作行

- **WHEN** 一轮被用户停止、以出错结束，或被 steer 转向；观察对应 assistant 消息的终态标注
- **THEN** 「已停止」/「未完成」/「已按你的消息转向」与时间读数、复制钮同处底部操作行同一行内，
  MUST NOT 另起一行挂在正文末尾；标注文案与判定语义不变

#### Scenario: 只调工具没有正文仍保留时间

- **WHEN** 一轮只发生工具调用、没有任何正文（live 终态收口）
- **THEN** 该轮 assistant 消息底部操作行仍显示时间读数；无正文可复制时不渲染复制钮

#### Scenario: 键盘可达与既有命中区口径

- **WHEN** 用键盘 Tab 进入更早消息的操作行、聚焦并激活复制钮；读取复制 / 撤回的真实矩形与命中点
- **THEN** 更早消息的操作行随键盘焦点显示、按钮可 Tab 聚焦；复制 / 撤回实际命中区保持 28×28 CSS px、
  相邻间隔 ≥ 2px、不覆盖正文文本，可访问名保持既有文案
