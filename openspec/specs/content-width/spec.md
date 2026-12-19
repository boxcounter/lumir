# content-width Specification

## Purpose
定义正文列宽的落地口径：阅读栏宽由正文列左右缘的拖拽手柄调整（常态不可见、命中区与 `col-resize`
光标、对称作用于两侧、实时重排；大文档实测不达标时才允许退化为「松手一次施加」，且退化必须留档）；
宽度值经 `[ui] content_width` 持久化（默认 760、合法区间 [760, 1200]，非法值回落默认并发 config
warning），是宽度的唯一持久居所；宽度变化后 SHALL 写 `--layout-doc-measure` token 并显式触发
CodeMirror 重测量（CSS 变量变化不触发 ResizeObserver）。拖拽 MUST NOT 改文档、不进撤销栈、不改 dirty，
也不新增命令或键位（ADR 0003 §3）。由 change `content-width-drag` 归档并入（2026-09-27，实现 M228；
默认值与区间由 680 / [680, 1200] 修订为 760 / [760, 1200]，2026-09-26 落槌）。

## Requirements

### Requirement: 宽度配置项与校验

`~/.config/lumir/config.json` 的 `[ui]` 表 SHALL 支持整数像素项 `ui.content_width`（阅读栏宽上限），键名与 Rust 字段名逐字一致（沿用无 `serde(rename)` 的既有口径）。默认值 = **760**，合法区间 = **[760, 1200]**，默认值即下限。

该配置项 SHALL 与 `editor.font_size` 走同一条装配链：各类型 `impl Default`、宽容解析镜像上的 `#[serde(default)]`、`validate()` 逐字段区间判定（越界回落默认 + warning），MUST NOT 另开装载路径；取值不合法 MUST 走既有 config warning 语义（console + 诊断日志 `config_warning`），不得导致启动失败（ADR 0002 §5），本 change MUST NOT 为 warning 新增 UI 面。

**已知边界（如实记录）**：类型不符（如 `"content_width": "760"`）在 serde 解析期让整份宽容结构失败、走整文件回落（全部默认 + warning），与 `editor.font_size` / `ui.theme` 给错类型同路。本 change MUST NOT 引入「逐字段类型容忍」；实现 SHALL 用一条单测把这条边界钉住。

装载时点 SHALL 与现状一致：只在启动装载读一次（`config_get` 无 watcher），手改配置需重启；运行期的宽度变更由设置与 modeline 的原生 range 承担并回写配置（见「宽度持久化与写入纪律」），因此运行期值与配置值天然同步，MUST NOT 出现「运行期宽度和配置各执一词」的双真源。栏宽语义是**上限**：窗口可用宽度不足时实际列宽由 grid 收缩决定（轨道为 `minmax(0, token)`），配置值不被改写，range 与数值读数仍显示用户意图而不是容量钳制后的实际列宽。新增字段 SHALL 经 ts-rs 导出到 `src/bindings/` 并受 bindings 漂移门禁约束（`scripts/gate.sh:61-70`）。

#### Scenario: 缺字段时取默认

- **WHEN** `config.json` 的 `[ui]` 表里没有 `content_width`（旧配置原样启动）
- **THEN** 栏宽为默认 760px，不产生任何 config warning

#### Scenario: 显式配置生效

- **WHEN** 配置 `{"ui": {"content_width": 800}}` 后启动
- **THEN** 正文列框宽为 800px（两侧对称变宽），首帧即为该值；两个 range 都显示 800

#### Scenario: 越界回落默认

- **WHEN** 配置 `{"ui": {"content_width": 200}}` 后启动
- **THEN** 栏宽回落默认 760px，产生一条 config warning（console + 诊断日志），应用照常启动

#### Scenario: 类型不符走整文件回落

- **WHEN** 配置 `{"ui": {"content_width": "760", "theme": "dark"}}` 后启动
- **THEN** 整份配置按默认解释（`theme` 也回默认 light）+ 一条 warning；该边界 SHALL 由单测钉住，MUST NOT 出现「部分字段按配置、部分按默认」的混合态

#### Scenario: 容量钳制不改用户意图

- **WHEN** 配置或提交意图为 1200，随后缩窄窗口或打开双 pane 使实际 Markdown 列宽小于 1200
- **THEN** 实际列宽只按 pane 容量收缩，两个 range 与 `config.json` 仍是 1200；窗口恢复后实际列宽回到意图上限

### Requirement: 宽度持久化与写入纪律

原生 range 的 `input` SHALL 只实时预览，MUST NOT 写配置。原生 `change` 且生效值相对本次手势起点有变化时，应用 SHALL 把生效值写回 `config.json` 的 `ui.content_width` 一次；值未变化 MUST NOT 写盘。键盘与指针手势共用同一事件合同，MUST NOT 以防抖连续写代替一次手势一次写。

写入 SHALL 遵守既有 `write_last_vault_to` 的纪律（`src-tauri/src/commands.rs:394-428`）：读整份 JSON 为 `Value`（解析失败按空对象起）、只改 `ui.content_width` 一个字段、其余字段（含未知字段与其它表）逐键保留、`tmp` 文件 + `rename` 原子替换。写入通道是**通用键值合并写命令** `config_set_ui_value(key, value)`；MUST NOT 复用「读全量配置再整份序列化前端状态」或 `settings_apply` 的旁路。

写失败 SHALL 降级为提示（toast + 诊断日志 `config_warning`），MUST NOT 让本次调整失败、MUST NOT 回滚运行期宽度。写完后 MUST NOT 回读配置来同步运行期（运行期真源就是刚施加的值）。

重启后 SHALL 呈现最近一次提交（或手改配置）后的宽度；`ui.content_width` 是宽度的唯一持久居所，MUST NOT 另建状态文件或第二份待保存宽度。

#### Scenario: 拖拽后配置落值且其余字段不变

- **WHEN** 拖动任一 range 改变栏宽并松手，比对 `config.json` 的前后内容
- **THEN** `ui.content_width` 等于松手时的生效宽度且只写一次；其余键（含 `last_vault`、`keys`、未知字段）逐键不变；文档内容逐字节不变、dirty 不变

#### Scenario: 拖拽过程不写盘

- **WHEN** 按下 range 拖动一段距离但尚未松手，此时读 `config.json`
- **THEN** `config.json` 与拖拽前逐字节相同，正文已经实时预览新栏宽

#### Scenario: 重启后保持

- **WHEN** 从设置或 modeline 改宽后退出应用、重新启动，打开同一份文档
- **THEN** 栏宽与两个入口的读数都是最近提交值

#### Scenario: 写失败降级

- **WHEN** 配置目录不可写时拖动 range 改宽并松手
- **THEN** 出现写失败提示（toast）且诊断日志有 `config_warning`；栏宽保持调整后的运行期值，应用照常可用

### Requirement: 宽度变化的测量与重排口径

每次宽度应用（启动装配、range `input` 与 `change`）SHALL 由同一入口完成三步：写 `--layout-doc-measure` token（`documentElement` 上）、显式 `view.requestMeasure()`、光标行保持在视口内（`scrollIntoView` 最小滚动，与 typography 的 `keepCaretVisible` 同口径）。

显式重测量是**正确性条件**，不是优化：CM 的 ResizeObserver 只观察 `scrollDOM`，grid 中列宽变化不触发它。折行开时，栏宽变化超过一个字符宽由 CM 测量 pass 触发高度 oracle 刷新与高度图重建——折行重算 SHALL 由这条 CM 既有链路承担，本 change MUST NOT 另造折行触发路径；折行关时高度不变，横向溢出范围随列宽更新。宽度 MUST NOT 用 margin 或文档流内间距表达。

宽度是**应用级 Markdown 阅读意图**：token 在 `documentElement` 上，全部 Markdown 标签页（含后台）与随后新建的 Markdown 会话 SHALL 呈现同一栏宽；切标签页 SHALL NOT 改变栏宽。code 模式不消费该 token，其工作区宽度只由所在 pane 与行号 gutter 决定。Markdown 的 token 写入与逐 pane 重测量广播保留，不因 code 的布局策略删除共享装配链。

图片列数换算、表格与代码块横滚容器等下游几何 SHALL 随 Markdown 列宽变化正确更新（由浏览器布局 + CM 重测量承担）；若实现期实测发现几何缓存不失效，实现的失效逻辑 SHALL 写进 design 的实测记录。

#### Scenario: 折行下收窄后坐标与画面一致

- **WHEN** 折行开时打开一份含超长正文行的 Markdown，用 range 调窄栏宽 100px
- **THEN** 超长行的折点数增加；点击折行内的文字，光标落在点击的字符处（坐标与画面一致，重测量到位的试金石）

#### Scenario: 不折行下变宽更新横向溢出

- **WHEN** `{"editor": {"line_wrap": false}}` 下打开含超长行的 Markdown，用 range 调宽
- **THEN** 正文可见窗口与横向可滚动范围随列宽更新，超长行仍可横向到达，MUST NOT 被裁掉

#### Scenario: 全部标签页同宽

历史场景名保留用于 MODIFIED 对账；新合同只让 Markdown 共享阅读栏，code 不消费该 token。

- **WHEN** 打开两个 Markdown 标签页，在前台标签页用 range 改宽，切到后台标签页再切回
- **THEN** 两个 Markdown 标签页呈现同一新栏宽；新建 Markdown 标签页也取当前运行期宽度；既有 code 标签的内容框不消费这次变化

#### Scenario: 大文档拖拽的帧预算

- **WHEN** 折行开时打开 1MB 探针文档，做一次完整 range 拖动
- **THEN** 「施加 → 重测量 → 绘制」的帧耗时实测数据落在证据目录里；若不达标（参照 keypress-to-paint <16ms 的合同口径，ADR 0002 §6），实现 SHALL 退化为松手生效并在 design 记录实测数据，MUST NOT 带损上线且不声明

### Requirement: 内容模式决定 pane 宽度策略

content pane SHALL 是通用内容宿主，并按前台会话的内容模式选择布局策略：Markdown 是排版型文档，使用「宽度配置项与校验」规定的阅读栏宽；code 文件是工作区型内容，默认使用所在 pane 的完整可用宽度，MUST NOT 消费 `ui.content_width` / `--layout-doc-measure`。

code 无行号 gutter 时，正文内容框 SHALL 等于编辑器 scroller 的可用宽度。行号 gutter 在场时，gutter SHALL 取其自然宽，正文从 gutter 右缘起占满剩余宽度；正文右缘与 pane 可用区右缘保持一致。行号开关 MUST NOT 裁切行号，短行文档 MUST NOT 仅因 gutter 出现而产生横向滚动。

Markdown 中的代码块、宽表与其它块级组件 SHALL 继续落在 Markdown 阅读栏内，并使用既有块内滚动合同；文件级 code 满 pane 策略 MUST NOT 施加到这些文档组件。

#### Scenario: code 无行号时占满 pane

- **WHEN** 打开一个非 md 文本文件且行号为 off
- **THEN** `.cm-content` 的左右缘与所在 `.cm-scroller` 的可用区左右缘一致，列宽不取 `--layout-doc-measure`

#### Scenario: code 有行号时正文占满剩余宽度

- **WHEN** 同一个 code 文件打开行号
- **THEN** gutter 取自然宽，正文左缘贴 gutter 右缘，正文右缘仍贴 pane 可用区右缘；行号完整可见，短行内容不因此产生横滚

#### Scenario: Markdown 文档组件不随 code 满 pane

- **WHEN** 一份 Markdown 同时含超长围栏代码块与宽表
- **THEN** 两者仍位于阅读栏文字宽内，溢出由各自的既有块内横滚容器承载，主 scroller 不因此横滚

### Requirement: code 不消费阅读栏拖拽结果

阅读栏 range 调整 SHALL 只改变 Markdown 阅读栏意图。code 文件在调整发生前已经打开时，切到 Markdown 改宽再切回 code，code 的内容框、自然文本宽与横向滚动语义 MUST NOT 因该手势改变；配置写入仍由 Markdown 阅读意图的既有持久化路径承担。

code 正文中的普通选择、点击与横向手势 MUST NOT 写 `content_width`，MUST NOT 改变侧栏宽度。侧栏与 pane 分栏 SHALL 继续由各自既有控制独占调整。

#### Scenario: Markdown 拖宽不改变既有 code 会话

- **WHEN** 先打开 code 文件并记录内容框与长行读数，再切到 Markdown 用 range 调宽并切回 code
- **THEN** code 内容框仍等于当前 pane 的可用宽度，自然文本宽与折行状态不变；调整只写一次 Markdown 的 `content_width`

#### Scenario: code 正文手势不触发宽度配置

- **WHEN** 在 code 正文内部点击或进行普通横向手势
- **THEN** 不产生 `content_width` 写入，侧栏宽度不变，文档与选区只按编辑器自身语义响应

### Requirement: Markdown 不折行时的阅读栏可见窗口

当 Markdown 的 `editor.line_wrap=false` 且正文自然宽度超过当前阅读栏 X 时，应用 SHALL 把 `.cm-content` 作为正文横向 scrollport。X SHALL 仍由既有 grid 中列与 `ui.content_width` 决定，是包含左右各 44px padding 的外框；文字可见窗口 T SHALL 为 X 左右各内缩 44px。自然行宽 MAY 大于 X，但任意横向滚动位置下，文字 glyph、caret 与 selection 的可见部分 MUST NOT 绘制到 T 之外，双侧 44px 留白 MUST 始终保留。超出部分 SHALL 能通过 contentDOM 的横向滚动到达，行尾在最右位置 SHALL 进入 T；裁切不得减少到达行尾所需的可滚范围。外层 `.cm-scroller` SHALL 继续承担纵向滚动，MUST NOT 再因正文自然长行承担整条阅读列的横向滚动。

折行开启时 MUST NOT 启用这条正文 inner 横滚。code 文件 SHALL 保持既有满 pane 与外层横滚模型；Markdown 代码块、宽表 SHALL 保持各自块级横滚容器。实现 MUST NOT 用不可滚的裁切代替滚动，也 MUST NOT 通过改写文档、插入硬换行或强制折行满足可见窗口。

caret、选区、搜索结果与粘贴/编辑后的插入点 SHALL 通过同一公开 CM 扩展路径在 T 内得到最小必要横向揭示；scrollHandler 的 viewport SHALL 与文字裁切窗口同源，不得仍按外框 X 计算。doc-title、END 与行号 gutter MUST NOT 因正文 inner 横滚而被移出既有位置；它们不得因此进入文档字节或全选复制结果。设置与 modeline 的调宽入口 SHALL 只改变 token 与重测量，不读取或改写 contentDOM 的横向位置。

阅读位置 SHALL 同时保留纵向锚与真实横向 scrollport 的 x。contentDOM 横滚 SHALL 进入既有阅读位置捕获/防抖链；切标签与恢复不得把 inner x 误写到外层。新文档装载 SHALL 从既有篇首位置与横滚起点开始。

#### Scenario: 起点、中段与最右的可见窗口

- **WHEN** 一份含自然超长行的 Markdown 关闭折行，依次把正文横滚置于起点、中段和最右
- **THEN** 三个位置的 glyph 可见交集都位于 T 内，左右各 44px 留白始终存在，外层阅读列不横滚；最右能读到行尾，自然行宽不被改小

#### Scenario: caret、搜索与选区使用同一揭示路径

- **WHEN** 把 caret 从长行起点移到行尾、搜索并选择行尾文本，再粘贴或键入一个合成标记
- **THEN** caret/匹配/选区在 T 内得到最小必要横向揭示；文档只发生预期编辑，undo 一次恢复编辑前字节，scrollTop 不被无关横滚改写

#### Scenario: doc chrome、行号与手柄不随 inner 横滚丢失

历史场景名保留用于 MODIFIED 对账；列缘手柄已由本 change 删除，新合同不再恢复它。

- **WHEN** 行号 off/on 且打开含 doc-title 与 END 的 Markdown，在正文横滚起点、中段、最右读取它们
- **THEN** doc-title、END 与 gutter 保持既有几何归属，不被 inner 裁切或带入文档/全选复制；不存在旧栏宽手柄节点

#### Scenario: wrap、code 与块级横滚边界不变

- **WHEN** 同一 fixture 分别开启正文折行、打开 code 文件、滚动 Markdown 的不折行代码块与宽表
- **THEN** wrap 不产生正文 inner 横滚；code 仍满 pane 并由外层横滚；代码块/宽表只在自己的容器内横滚

#### Scenario: 阅读位置与会话切换保留 inner x

- **WHEN** Markdown 正文横滚到非零位置，捕获并恢复阅读位置，再切到另一文档后切回
- **THEN** 恢复后的纵向锚和 contentDOM x 与捕获值一致；外层 x 不错误承接 inner 值，content scroll 已触发既有捕获链

#### Scenario: 超宽选区按 active head 方向做最小揭示

- **WHEN** 对一条宽于 X 的非空选区发放显式 reveal，分别覆盖正向与反向 active head，并在字号调整后再次 reveal
- **THEN** 横向算法使用选择方向执行与 CM 相同的宽矩形二次修正；active head 不越出 T，且保留 reveal 自带的 xMargin；物理横滚边界不得为制造 margin 而越过 0/max

#### Scenario: 行尾补偿不改变纵向布局与块级尺寸

- **WHEN** 在单双 pane、宽窄窗中往返切换 Markdown nowrap，并把正文横滚到最右
- **THEN** 空行与非空行的高度、初始 scrollTop、代码块和表格尺寸保持不变；行尾补偿只增加横向可滚范围，最右仍能进入 T

#### Scenario: 文档原点的横向位置独立恢复

- **WHEN** 真实捕获 `{pos:0,y,x>0}` 后重新装载，或带着同一位置交还编辑器焦点
- **THEN** 纵向篇首无需 dispatch 时不发多余纵向效果，但 inner x 仍恢复；target≤0 与焦点往返均不吞掉 x

### Requirement: 设置与 modeline 调宽入口

应用 SHALL 提供两个调整同一 `ui.content_width` 的入口：设置面板“阅读”节的原生 range，以及 modeline 的“↔ 栏宽”入口。两个入口 MUST 读取同一运行期值并调用同一施加与持久化链，MUST NOT 各自保存当前宽度或待保存草稿。

设置 range SHALL 带可见 label、完整说明、760–1200 的范围约束与当前像素读数。modeline 入口在宽窗 MAY 显示“↔ 栏宽”文字，窄窗 SHALL 退为至少 24×24 CSS px 的图标按钮，并保留完整可访问名。其调节浮层 SHALL 使用非模态浮层语义，打开时焦点进入 range，Escape 关闭并交还入口；light dismiss 已把焦点交给其他控件时 MUST NOT 抢回。打开设置前 SHALL 关闭该浮层。

设置页其他字段继续走草稿 + 保存。阅读栏宽走“即时预览、松手提交”，界面语言设置项走即时切换（口径见 `settings` 与 `ui-language`）；两者 MUST NOT 进入设置 Draft、脏判定、关闭放弃确认、页级还原或 `settings_apply`。栏宽另 MUST NOT 产生第二份待保存宽度；设置保存请求进行中该 range SHALL 与其他编辑控件一起禁用。旧阅读栏手柄及其命中、键盘和 separator 面 MUST NOT 保留。

#### Scenario: 两个入口读取同一个值

- **WHEN** 从设置 range 调整并提交栏宽，再打开 modeline 浮层；随后从 modeline 调整并提交，再重开设置
- **THEN** 两处 range、像素读数、`aria-valuetext` 与实际 Markdown 栏宽始终一致；不存在第二份待保存宽度或旧值回跳

#### Scenario: 窄窗入口与其他 modeline 控件共存

- **WHEN** 在 1200、700 与 560 CSS px 窗口及双 pane 下读取 modeline
- **THEN** 宽窗可显示“↔ 栏宽”，窄窗入口至少 24×24 且读屏名完整；行号、主题等既有控件仍在，语言指示钮已移除（语言入口在设置面板），modeline 无横向溢出

#### Scenario: 浮层焦点与设置互斥

- **WHEN** 从 modeline 打开调节浮层，按 Escape；再次打开后 light dismiss 到另一控件；再从入口或命令打开设置
- **THEN** Escape 后焦点回入口，light dismiss 不抢新焦点，设置打开前浮层已关闭且背景 inert 只归设置模态管理

#### Scenario: 旧手柄不再可达

- **WHEN** 打开 Markdown、code、空态或双 pane，并检查 DOM、Tab 序与读屏树
- **THEN** 不存在旧 `.content-width-handle`、列缘 separator 或其专用命中/键盘路径；设置与 modeline 两个入口仍可调整同一栏宽

### Requirement: Harness 栏宽配置项与跟随语义

`[ui]` 表 SHALL 支持可选整数像素项 `ui.harness_content_width`（Harness 阅读栏宽上限）。字段缺省或为 `null` 表示**跟随**：
Harness 有效栏宽等于运行期编辑器栏宽，编辑器栏宽变化时 Harness 同帧跟随。字段为整数时表示**单独设置**，合法区间与
`ui.content_width` 相同（[760, 1200]）；越界 SHALL 回落为跟随并发一条既有 config warning，MUST NOT 导致启动失败。
类型不符（如字符串）与 `ui.content_width` 同路走整文件回落，MUST NOT 引入逐字段类型容忍。

有效栏宽 SHALL 写入 `--layout-harness-measure` token，作为 Harness 阅读栏宽的唯一运行期居所；跟随态 MUST NOT 把
编辑器栏宽复制进配置。新增字段 SHALL 经 ts-rs 导出并受 bindings 漂移门禁约束。编辑器栏宽的配置、语义与入口行为不变。

#### Scenario: 缺字段时跟随编辑器

- **WHEN** 配置只有 `{"ui": {"content_width": 900}}` 后启动，随后把编辑器栏宽调到 1000
- **THEN** Harness 有效栏宽先为 900、后为 1000，`config.json` 中不出现 `harness_content_width`，无 config warning

#### Scenario: 单独设置不随编辑器变化

- **WHEN** 配置 `{"ui": {"content_width": 760, "harness_content_width": 1100}}` 后启动，再把编辑器栏宽调到 900
- **THEN** Harness 有效栏宽始终为 1100，编辑器栏宽为 900

#### Scenario: 越界回落为跟随

- **WHEN** 配置 `{"ui": {"content_width": 800, "harness_content_width": 300}}` 后启动
- **THEN** Harness 有效栏宽为 800，产生一条 config warning，应用照常启动

### Requirement: Harness 栏宽的入口与持久化

Harness 栏宽 SHALL 复用编辑器栏宽的两个既有入口，MUST NOT 在 modeline 新增按钮或第二个浮层。modeline「↔ 栏宽」浮层
与设置面板「阅读」节 SHALL 呈现同一结构：既有编辑器栏宽 range 不变；其下一个复选框「Agent 单独设置」，默认未勾选；
勾选后出现第二个 range（760–1200，带可见 label 与像素读数），初值取勾选时刻的编辑器栏宽。两处入口读取同一运行期状态，
任一处改动后另一处重开即一致，MUST NOT 各自保存当前值或草稿。

写入 SHALL 走既有 `config_set_ui_value` 合并写通道与「宽度持久化与写入纪律」同一手势合同：range 的 `input` 只预览，
`change` 且值有变化时写一次；勾选复选框写入当前初值，取消勾选写入 `null` 恢复跟随。写失败降级为提示，不回滚运行期值。
Harness 栏宽同样 MUST NOT 进入设置 Draft、脏判定、页级还原或 `settings_apply`。

#### Scenario: 默认只见一条 range

- **WHEN** 首次打开 modeline 栏宽浮层与设置「阅读」节
- **THEN** 两处各只有编辑器栏宽 range 与未勾选的「Agent 单独设置」，无第二个 range；modeline 按钮数量与改前相同

#### Scenario: 解绑、调整、恢复跟随

- **WHEN** 在浮层勾选「Agent 单独设置」，把 Agent range 拖到 1100 松手，重启后再在设置页取消勾选
- **THEN** 勾选与松手各写一次 `ui.harness_content_width`（值依次为勾选时编辑器栏宽、1100）；重启后两处入口均显示已勾选与
  1100；取消勾选后配置中该字段为 `null`、Agent range 隐藏、Harness 栏宽回到编辑器栏宽
