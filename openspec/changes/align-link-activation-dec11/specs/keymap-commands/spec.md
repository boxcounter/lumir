## MODIFIED Requirements

### Requirement: 鼠标路径的 ⌘ / ⌃ 拆分

`⌘`-Click SHALL 跟随光标处（点击位置）的**链接**——wikilink、外链、相对路径 md 与 vault 内资产都算——命中链接时阻止选区落点并激活链接；`⌃`-Click SHALL NOT 被当作链接激活——`⌃`-Click 在 macOS 是系统级次级点击（右键等价手势），MUST 让回系统；无修饰的普通点击 SHALL 执行该链接类别的主动作（应用内笔记与纯锚点跟随、外链与 vault 内资产弹出链接菜单，见本 capability 的「链接跟随——⌘⏎ 与 ⌘-Click 同一命令」与 `activatable-elements` 的「主动作与手势表」，ADR 0010）；`⇧` / `⌥` 的普通点击与拖拽 SHALL 不拦截，选区与原生手势照常（链接文本经这些路径与键盘落点编辑）。该拆分与 D1 的键盘拆分同源：`⌘` 系归 mac 惯例、`⌃` 系归 Emacs / 系统手势。

需要 vault 上下文的类别（wikilink 与 vault 内路径类链接——解析基准是当前文件）在没有打开中的 md 文件时 `⌘`-Click 不跟随；外链与纯锚点不需要 vault 上下文，`⌘`-Click 照常生效。

#### Scenario: ⌃-Click 不跳转、⌘-Click 跳转

- **WHEN** 在含 `[[target]]` 的文档里先 `⌃`-Click 该链接，再 `⌘`-Click 该链接
- **THEN** 第一次不跳转（仍在原文件、无提示，选区正常落点）；第二次跟随链接打开目标文件

#### Scenario: 无 vault 上下文时外链仍可开

- **WHEN** 没有打开中的 md 文件（无 vault 上下文），在文档里 `⌘`-Click 一条外链
- **THEN** 外链照常交给系统默认应用打开（外链打开不依赖 vault 上下文）

#### Scenario: ⌃-Click 外链既不打开也不弹菜单

- **WHEN** 在含 `[站点](https://example.invalid/a)` 的文档里 `⌃`-Click 该链接
- **THEN** 不产生 `open_external_url`、不出现链接菜单；`⌃`-Click 让回系统次级点击

### Requirement: 链接跟随——⌘⏎ 与 ⌘-Click 同一命令

系统 SHALL 提供一个链接跟随命令承担「激活光标/点击处的链接」，命令 id SHALL 为 `link.follow`，作用域 SHALL 为 `global`，默认绑定 SHALL 为 `⌘⏎`。该 id 取代 `wikilink.follow`（命令跟随的已经是**链接**这件事本身，不再只管 wikilink；旧 id 不再使用，`[keys]` 配置里引用旧 id 会按既有口径产生未知命令 warning 并忽略该条）。鼠标路径 SHALL 与键盘路径共用同一条命令实现：普通点击、⌘-点击与 ⌘⏎ 都落到同一份链接判定与打开链路，MUST NOT 衍生第二套跟随逻辑。

指针落点 SHALL 按手势区分（与文件树同一套口径，见 `multi-tabs` 的打开语义）：

- **普通点击**（无修饰主键）：应用内笔记（wikilink / 相对路径 md）落到**当前标签**；当前标签有未保存修改时退回新标签（复用文件树的 dirty 规则）。纯锚点与 ⌘-点击同结果（见下方第 5 条）。外链 / vault 内资产 SHALL 弹出链接菜单（`activatable-elements` 的「链接菜单」），MUST NOT 在普通点击上直接产生打开请求；普通点击对这些形态消费事件（不放光标、不显露源码）。手势分派依据 ADR 0010；打开许可只由下文的 Rust 侧校验判定，与手势无关。
- **⌘-点击**：应用内笔记落到**新标签**并激活；外链 / vault 内资产 / 纯锚点照旧激活。
- **⌘⏎**：与 ⌘-点击同落点（应用内笔记新标签），外链 / 资产 / 锚点的行为不变。
- **⌥⏎**（命令 `link.actions`）：光标处是外链或 vault 内资产时弹出同一个链接菜单；其余位置不消费（见「链接菜单命令——link.actions」）。

普通点击的激活判定（导航或弹出链接菜单）SHALL 在**抬起时**完成：按下只记录按压位置与命中的链接（MUST NOT `preventDefault`、MUST NOT 预导航），抬起时指针位移不超过点击抖动才算点击；拖拽 MUST 保留原生选段与「第一次 drag 只进入源码」的既有口径，不导航、不弹菜单。弹出链接菜单的点击抬起时 SHALL 把选区恢复为按下前的选区，按压期间的显露判据取按压快照，链接 MUST NOT 在这次点击里显露源码。**抬起时 SHALL 重新检查修饰键**：按下之后才按下的 Shift / Alt / Ctrl / Meta 任一键 MUST 让本次手势不导航（MUST NOT 只看按下那一刻的修饰状态）。**抬起时 SHALL 重新检查源会话身份**：按下之后前台会话或它的路径发生变化（键盘切标签、另一命令换文档）MUST 让本次手势作废。**任何 mouseup（含落在编辑器外的抬起）SHALL 清理按压记录**；过期记录 MUST NOT 参与下一次手势。双击的第二下 MUST NOT 再次导航。导航之后紧邻的 `click` SHALL 被吞掉，MUST NOT 落到新文档的同坐标链接上。普通点击同样 SHALL 落下 `link_open` 诊断事件（与 ⌘ 手势同一组字段，`outcome` 反映实际结果）；弹出链接菜单本身不是打开，不落该事件，执行菜单的打开项时才落。

跟随 SHALL 按键盘路径的当前选区（head）或鼠标路径的点击位置判定，按链接类别分流（分类口径见 `editor-live-preview` 的链接形态矩阵）：

1. **wikilink**：SHALL 走既有跳转链路（Rust `link_graph` 解析 → 打开目标文件 → 锚点定位），MUST NOT 新建第二套解析或打开路径。未解析（`unresolved`）时 SHALL 只给提示，MUST NOT 创建文件——自动创建是作者没做过的动作，提示里既有的「创建并打开」显式入口不变。
2. **外链**：SHALL 交给系统默认应用打开（见下）。
3. **应用内笔记**（相对路径 md）：SHALL 按**相对当前文件所在目录**的路径语义解析（`./` `..` 归一、以 `/` 开头按 vault 根相对、`#fragment` 忽略）后走与 wikilink 同一条「打开一篇笔记」链路（同一 `openFile`），MUST NOT 新建第二套打开路径。MUST NOT 复用 wikilink 的名称匹配语义（`[x](note.md)` 与 `[[note]]` 可能指向不同文件）。解析不到时 SHALL 只给「链接目标不存在」提示，MUST NOT 创建文件、MUST NOT 跳转。
4. **vault 内资产**（非 md 文件 / 目录）：SHALL 交给系统默认应用打开；目标 MUST 先经 vault 内路径校验（拒绝绝对路径、`..` 穿越与符号链接逃逸，且目标必须存在），校验不通过 SHALL 拒绝并给提示，MUST NOT 交给系统。
5. **纯锚点**：SHALL 给出「暂不支持锚点跳转」提示，MUST NOT 做文档内滚动跳转（当前没有锚点→行号的文档内链路，不做半个实现）。
6. **不可用形态**（白名单外 scheme）：SHALL 无操作——不产生任何打开请求、不移动选区、不给提示；该形态在渲染层就是原文，没有"看起来能开"的外观，因此无操作与外观自洽。光标不在链接上时同样无操作。

外链打开的 scheme 白名单（`http` / `https` / `mailto`，大小写不敏感）SHALL 在 Rust 侧校验并作为**打开许可**的唯一权威判定：前端可以按同一白名单决定"是否渲染成外链、是否发起打开请求"这类呈现层判断，但 MUST NOT 以自身判断代替校验；scheme 不在白名单内、或目标还原后含空白 / 控制字符时，后端 SHALL 拒绝并返回 `open_url_rejected` 错误信封（前端按人话 toast 展示），MUST NOT 交给系统打开。

vault 内资产的路径校验同理 MUST 在 Rust 侧（`link_open_path`）：前端只把「在哪个文件里、目标原文是什么」递过去，MUST NOT 自行拼绝对路径，也 MUST NOT 以自身判断代替校验。

打开链路 SHALL 只有一条：webview MUST NOT 被授予 `opener` 插件的任何直接调用权限（capabilities MUST NOT 新增 `opener:*` 条目），唯一入口是本仓的 `open_external_url`（外链）与 `link_open_path`（vault 内资产）两个 command；插件自身注入的「点击 `<a target=_blank>` 直接开浏览器」脚本 SHALL 关闭——那是绕开校验的第二条打开路径。

链接激活 SHALL 落下 `link_open` 诊断事件（`LogEventName` 成员），字段 SHALL 只有 `category`（链接类别：`external` / `internal-md` / `asset` / `anchor` / `blocked-scheme`）、`outcome`（`opened` / `unresolved` / `unsupported` / `rejected` / `failed`）与 `scheme`（可选，仅外链路径上有值：归一后的协议名，白名单外与无 scheme 归 `other`）。系统打开类（`external` / `asset`）由 Rust 侧记录（判定与调用都在那一侧），其余类别由前端记录（分类只在前端）。URL / 目标原文与文档内容 MUST NOT 写入日志——那是文档内容，`logging` 的隐私边界（负载里没有文档正文与键入内容）优先于排查便利。

#### Scenario: ⌘⏎ 打开光标处的外链

- **WHEN** 光标落在 `[示例站点](https://example.invalid/site)` 的显示文本内，按下 `⌘⏎`
- **THEN** 系统默认应用打开 `https://example.invalid/site`；诊断日志出现 `link_open`（`category=external`、`scheme=https`、`outcome=opened`），日志中没有该 URL 原文

#### Scenario: ⌘-Click 与 ⌘⏎ 同一路径

- **WHEN** 在 `[写邮件](mailto:someone@example.invalid)` 上 `⌘-Click`，随后在 `[包裹形式](<https://example.invalid/wrapped>)` 上把光标移入并按下 `⌘⏎`
- **THEN** 两次打开的目标分别是 `mailto:someone@example.invalid` 与 `https://example.invalid/wrapped`（尖括号包裹形式开的是里面的目标），走的是同一条命令实现

#### Scenario: 相对路径 md 跳进 vault 内的笔记

- **WHEN** 在 `notes/index.md` 里对 `[指南](../docs/guide.md)` 按下 `⌘⏎`，且 vault 里有 `docs/guide.md`
- **THEN** 编辑器切到 `docs/guide.md` 的内容（与 wikilink 跳转同一条打开链路）；诊断日志出现 `link_open`（`category=internal-md`、`outcome=opened`）

#### Scenario: 相对路径 md 解析不到

- **WHEN** 在 `[不存在的笔记](missing.md)` 上按下 `⌘⏎`，且 vault 里没有 `missing.md`
- **THEN** 弹出「链接目标不存在：missing.md」提示，跳到 `missing.md` 的动作 MUST NOT 发生，vault 里 MUST NOT 出现新文件（一键创建是 wikilink 的显式动作）；诊断日志出现 `category=internal-md`、`outcome=unresolved`

#### Scenario: vault 内非 md 资产交系统默认应用

- **WHEN** 对 `[说明书](docs/manual.pdf)` 按下 `⌘⏎`，且 vault 里有 `docs/manual.pdf`
- **THEN** 系统默认应用打开该文件；诊断日志出现 `category=asset`、`outcome=opened`

#### Scenario: 资产目标越出 vault 被拒

- **WHEN** 对 `[越界](../outside.pdf)` 按下 `⌘⏎`（归一后越出 vault 根）
- **THEN** 后端拒绝并返回 `link_path_rejected` 错误信封（带 `params.target`），前端 toast 展示「打不开这个目标：../outside.pdf」（成因措辞只在日志 `message` 里，不上屏）；MUST NOT 有任何文件被系统打开

#### Scenario: 纯锚点只给提示

- **WHEN** 对 `[去标题](#小节)` 按下 `⌘⏎`
- **THEN** 弹出「暂不支持锚点跳转」提示；文档不做滚动跳转、选区与文档内容都不变

#### Scenario: wikilink 两态

- **WHEN** 光标落在一条已解析的 `[[note]]` 上按下 `⌘⏎`；随后落在一条未创建的 `[[missing]]` 上按下 `⌘⏎`
- **THEN** 前者打开 `note.md` 并按锚点定位（既有链路，行为不变）；后者只弹出未创建提示，vault 里 MUST NOT 出现新文件——除非作者在提示里点了「创建并打开」

#### Scenario: 非白名单 scheme 被拒

- **WHEN** 光标落在 `[别开我](javascript:alert(1))` 上按下 `⌘⏎`
- **THEN** 不产生任何打开请求、不弹提示（该形态在渲染层就是原文，跟随命令判定为"不可用形态"）；即使前端判断失误把非法目标递到后端，`open_external_url` 也 SHALL 独立拒绝并返回 `open_url_rejected`

#### Scenario: 光标不在链接上无操作

- **WHEN** 光标停在普通正文里按下 `⌘⏎`
- **THEN** 不打开任何 URL、不弹提示、文档与选区都不变

#### Scenario: 普通点击外链弹菜单、不打开

- **WHEN** 在 `[示例站点](https://example.invalid/site)` 上普通点击（无位移、无修饰）
- **THEN** 出现链接菜单；`open_external_url` 调用 0 次、无 `link_open` 事件；选区与点击前相同，链接保持渲染态

#### Scenario: 普通点击纯锚点给提示

- **WHEN** 在 `[去标题](#小节)` 上普通点击
- **THEN** 弹出「暂不支持锚点跳转」提示（与 `⌘⏎` 同一结果）；文档与选区不变

## ADDED Requirements

### Requirement: 链接菜单命令——link.actions

系统 SHALL 提供命令 `link.actions`，作用域 SHALL 为 `global`，默认绑定 SHALL 为 `⌥⏎`（键位表 token `Alt-Enter`），承担「对光标处或焦点所在的 `↗︎` 类链接弹出链接菜单」（菜单本体见 `activatable-elements` 的「链接菜单」）。命中条件 SHALL 为下列之一：编辑器光标（选区 head）落在外链或 vault 内资产上；焦点在只读面的外链元素上。命中条件不满足时命令 MUST NOT 消费事件（事件原样留给原生路径与其他绑定）。链接判定 SHALL 复用 `link.follow` 的同一份判定（`linkTargetAt` 一类的单一实现），MUST NOT 另写分类。命令的可读名与键位面板来由 SHALL 走文案表。

#### Scenario: ⌥⏎ 在外链上弹菜单

- **WHEN** 光标落在 `[示例站点](https://example.invalid/site)` 的显示文本内按 `⌥⏎`
- **THEN** 出现链接菜单且焦点在打开项；不产生打开请求

#### Scenario: ⌥⏎ 不在 ↗︎ 类链接上时不消费

- **WHEN** 光标停在普通正文或一条 `[[wikilink]]` 上按 `⌥⏎`
- **THEN** 不出现菜单，事件 `defaultPrevented` 为假，文档与选区不变
