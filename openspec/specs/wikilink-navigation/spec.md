# wikilink-navigation Specification

## Purpose

定义 wikilink 的显示与激活口径：md 模式装饰层在视口内定位链接 span，并按 Rust 解析结果三态显示（正常 / 歧义 / 未创建）；激活链接打开目标文件并定位标题行，锚点缺失时提示「标题未找到」；未创建链接提供显式的一键创建入口。键位走统一键位表、chorded 且非 modal；解析语义一律取自 Rust，webview 层不复制。由 change `add-wikilink` 归档并入（2026-09-17）。

## Requirements

### Requirement: 链接 span 定位与三态显示

md 模式装饰层 SHALL 在视口内定位 wikilink span（词法范围识别，视口增量构建，沿用 live preview 装饰层纪律），并按 `link_graph_resolve` 返回的解析结果分三态显示（spec §4.1）：`resolved` 正常链接样式（显示 alias 或 target）；`ambiguous` 链接样式加歧义标识，悬停提示候选列表；`unresolved` 未创建链接样式。前端 MUST NOT 在 span 定位之外复制解析语义（架构复查 P1-4）。

普通 `[[…]]` 的编辑态 SHALL 复用 live preview 共享的 `touchesSource` 判据：光标或选区触及 span 时，三态 replace 装饰 MUST 撤下并显露完整源码；选区离开后 SHALL 恢复对应三态。进入后 SHALL 允许按字素逐位移动和编辑，MUST NOT 把整条 wikilink 作为原子步。无 resolver 与 pending 态的原文显示保持现状；pending 转为任一三态时，若选区仍触及 span，MUST NOT 重新隐藏正在编辑的源码。显露与装饰重建 MUST NOT 改写文档。

普通 wikilink widget 的指针手势 SHALL 与文件树、标准 Markdown 链接统一（change
unify-document-navigation-dec06）：**无修饰主键点击**（按下与抬起之间没有拖动）SHALL 跟随
链接——可编辑会话落到当前标签，当前标签有未保存修改时退回新标签；**Meta-点击** SHALL 新开
标签并激活。按压相位仍复用 `enterReplacedSource`：可编辑会话按下后编辑器持焦、完整源码显露，
空光标落在 target / alias 的源码区内（为原生拖选保留落点）；抬起若是点击则以导航收尾，MUST NOT
把「停在源码编辑态」当作点击的最终结果。Ctrl / Shift / Alt 主键 MUST 在调用 helper 前直接
让开，不得先 `preventDefault`、dispatch 选区、显露或聚焦：Ctrl 让回既有系统次级点击与 CM 原生
路径（不激活），Shift / Alt 保留既有原生手势与选区结果（Shift-click MUST NOT 被折叠为空光标）。
拖拽（指针位移超过点击抖动）SHALL 保留既有源码进入 / 空光标口径，不导航。按下之后才按下的
Shift / Alt / Ctrl / Meta、或按下之后前台会话 / 路径发生变化（键盘切标签、另一命令换文档）
同样 MUST 让本次手势作废；任何 mouseup（含落在编辑器外）SHALL 清理按压记录，过期记录 MUST NOT
参与下一次手势。`EditorState.readOnly` 会话的点击 MUST NOT 经该入口改变选区或进入编辑态；
vault 外只读文档没有 wikilink 解析基准，点击不产生跳转。

指针拖选 SHALL 采用两次手势：第一次无修饰 **drag** 只进入源码，drag 在 mouseup 后保持空光标，不得声称从 widget 直接拖出 alias，也不得触发导航；第二次在已显露源码上拖选 target / alias 时走 CM 原生文本选区，选区精确等于用户拖出的源码范围，定界符不得被隐式外扩；没有位移的第一次无修饰 click 按上段的链接跟随处理。`![[…]]`、unsupported / 附件渲染路径不在本段改动范围内。

#### Scenario: 未创建链接区分显示

- **WHEN** 文档含 `[[不存在的笔记]]` 且解析结果为 `unresolved`
- **THEN** 该链接以未创建样式显示（与正常链接视觉可区分），不显示为错误

#### Scenario: 歧义链接标识

- **WHEN** 文档含 `[[Beta]]` 且解析结果为 `ambiguous`
- **THEN** 链接带歧义标识，悬停可见候选列表

#### Scenario: 键盘进入后逐字素编辑

- **WHEN** 可编辑会话中，用户用 `→` / `⌃F` 从左侧进入 resolved、ambiguous 或 unresolved 的普通 wikilink，继续移动并键入，随后反向移出
- **THEN** 首个 span 内部落点即显露完整 `[[…]]` 源码，之后按字素逐位移动，键入只改变对应源码；移出后恢复对应三态，未编辑的移动路径文档逐字节不变

#### Scenario: 无修饰点击 widget 中部进入源码

- **WHEN** 可编辑会话中，用户用无修饰主键点击普通 wikilink widget 的中部（按下与抬起之间没有拖动）
- **THEN** 按压相位编辑器持焦、完整源码显露，空光标位于 target / alias 源码区内而不是链接前后
  边界；抬起后作为一次点击跟随链接——当前标签打开目标文档（dirty 时退回新标签），MUST NOT 停在
  源码编辑态；仅点击时源文档逐字节不变

#### Scenario: Meta / Ctrl 不先经过编辑入口

- **WHEN** 分别对 resolved、ambiguous、unresolved widget 执行 Meta-Click 与 Ctrl-Click，并记录原视图选区、widget 与焦点
- **THEN** 两种手势都不会先产生编辑入口的选区 dispatch、源码显露或聚焦；Meta 按既有规则打开 resolved / ambiguous 目标或对 unresolved 给 toast，其中 unresolved 的选区、焦点和 widget 保持不变；Ctrl 三态均不激活链接、无新 toast，选区与焦点只呈现既有系统 / CM 原生结果

#### Scenario: Shift / Alt 不进入且保留原选区

- **GIVEN** 普通 wikilink 正以 replace widget 渲染，编辑器已有位于 span 外的正向或反向非空选区
- **WHEN** 用户分别执行 Shift-Click 与 Alt-Click 点击该 widget
- **THEN** 两种手势都不经过编辑入口，不 `preventDefault`、不 collapse 选区、不显露、不聚焦；`EditorState.selection` 的 anchor / head 与原选区逐值相同，widget、文档与既有跳转 / toast 状态不变

#### Scenario: 第一次 drag 只进入，第二次拖选精确不外扩

- **WHEN** 用户先在渲染 widget 的 alias 上执行一次无修饰 drag，再在已显露源码上执行第二次部分 / 完整 alias 或 target-only 的正向 / 反向拖选
- **THEN** 第一次 drag 只显露源码并在 mouseup 后保持空光标；第二次拖选由真实鼠标路径产生，选区精确等于拖出的源码字符，`[[` / `]]` 不被隐式并入，文档逐字节不变

#### Scenario: pending 完成不遮回编辑面

- **WHEN** 用户正在编辑 pending 的普通 wikilink，解析随后完成为 resolved、ambiguous 或 unresolved，且选区仍触及 span
- **THEN** 完整源码持续可见且可编辑，三态只在选区离开后恢复

#### Scenario: 按下后中途修饰 / 切会话不导航

- **WHEN** 在普通 wikilink widget 上按下主键，保持按住后按下 Shift（或 Alt / Ctrl / Meta），
  随后抬起；另一轮在按下后用键盘切到另一个标签再抬起
- **THEN** 两种手势都不导航、不新开标签、不改文档；前者的原生选区结果保留，后者切到的标签
  内容不变

#### Scenario: 只读会话不进入编辑态

- **WHEN** `EditorState.readOnly` 会话中用户用无修饰主键点击普通 wikilink widget
- **THEN** 不通过编辑入口改变选区或焦点，不显露可编辑源码，文档逐字节不变；有 wikilink 解析
  基准时按链接跟随处理（不进入编辑态），vault 外只读文档没有解析基准，点击不产生跳转

### Requirement: 跳转与标题定位

用户激活链接（点击或键位）时，系统 SHALL 打开目标文件；带 heading path 且锚点找到时滚动定位到该标题行；锚点缺失时 SHALL 打开文件并提示"标题未找到"，MUST NOT 静默停在文件顶部。`ambiguous` 链接的跳转目标为 `chosen`。跳转键位 SHALL 走 keys.ts Keymap 注册，chorded 且非 modal（ADR 0001 §4），MUST NOT 引入 mode 状态机。

#### Scenario: 标题跳转

- **WHEN** 激活 `[[Gamma#设计]]` 且锚点命中
- **THEN** 打开 `folder/Gamma.md` 并定位到"设计"标题行

#### Scenario: 锚点缺失提示

- **WHEN** 激活 `[[Gamma#不存在的标题]]`
- **THEN** 打开目标文件并提示"标题未找到"

### Requirement: 未创建链接一键创建入口

`unresolved` 链接 SHALL 提供一键创建入口，触发 `wikilink_create`（位置与铁律约束见 wikilink-resolution「未创建目标一键创建」）；创建成功后该链接 SHALL 转为正常链接态。

#### Scenario: 一键创建

- **WHEN** 用户对未创建链接 `[[不存在的笔记]]` 触发一键创建
- **THEN** 目标文件创建成功，链接转为正常态，可立即跳转
