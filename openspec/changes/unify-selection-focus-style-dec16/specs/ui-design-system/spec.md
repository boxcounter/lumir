## ADDED Requirements

### Requirement: 列表游标行的统一视觉与单一来源

所有列表浮层里表示键盘游标所在行的游标行 SHALL 由同一份共用样式来源给出同一种视觉：底色为 `var(--sel)`，原位内描边为 `box-shadow: inset 0 0 0 1px currentColor`。eink 主题下游标行的文本前景 SHALL 为该来源给出的 `var(--sel-text)`。共用来源 SHALL 覆盖下列游标面，各面 MUST NOT 再保留一份自己的游标底色、内描边或 eink 前景声明：大纲 `.lumir-toc-item.is-active`、快速打开 `.lumir-qo-item.is-active`、vault 切换 `.vault-row.is-active`、文件树菜单 `.ft-menu-item.is-active`、标签菜单 `.tab-menu-item.is-active`、wikilink 候选 `.lumir-link-suggest-item.is-active`、键位面板 `.lumir-bindings-row.is-active`、harness 会话浮层持焦行 `.lumir-hp-sesspop-history:focus`，以及同属「焦点即游标」持焦列表类的 harness 模型选择浮层与权限浮层的持焦项（`.lumir-hp-selpop-item:focus`、`.lumir-hp-permpop-item:focus`）。

同一行同时是常驻当前项（`.is-current`）与游标行时，游标行的底色与内描边 SHALL 生效，当前项既有的勾选 / 字重标记 SHALL 保留；`.is-current` 单独出现时的既有视觉 MUST NOT 被本条改写。破坏性菜单项的游标行（`.ft-menu-item.is-danger.is-active`）SHALL 保留既有 `--danger-tint` 底色例外，它的描边与 eink 前景仍取自同一来源、danger 前景色不变。游标行由底色与内描边表达位置，MUST NOT 再叠加「可聚焦控件的输入来源感知焦点框」条的默认焦点框。本条只定义游标行的视觉，悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖。

#### Scenario: 各游标面的计算样式同值

- **WHEN** 依次打开大纲、快速打开、vault 切换器、文件树菜单、标签菜单、wikilink 候选、键位面板与 harness 会话浮层（以及 harness 模型选择 / 权限浮层），并把键盘游标移到任一行上
- **THEN** 每个游标行的计算 `background-color` 等于 `var(--sel)` 的解析值（破坏性菜单项当前行按其 `--danger-tint` 底色例外），计算 `box-shadow` 等于 `inset 0 0 0 1px currentColor` 的解析值，逐面同值；eink 主题下游标行的计算 `color` 等于 `var(--sel-text)` 的解析值

#### Scenario: 键位面板与只有底色的面补上描边

- **WHEN** 键盘游标停在键位面板的一行上（改动前该面只有 `--sel` 底色、没有描边）
- **THEN** 该行同时有 `--sel` 底色与 `inset 0 0 0 1px currentColor` 内描边，与其余游标面同值

#### Scenario: 游标行不叠加默认焦点框

- **WHEN** 用键盘打开 harness 会话浮层，焦点落在游标行（`.lumir-hp-sesspop-history`）上
- **THEN** 该行只显示列表游标行的底色与内描边；计算 `outline-style` 为 `none`，没有额外的按钮焦点框

### Requirement: 可聚焦控件的输入来源感知焦点框

应用 SHALL 在根元素上记录最近一次输入来源：捕获阶段的 `keydown` 记为 `keyboard`（只按修饰键 Meta / Control / Alt / Shift 的 `keydown` 不改变来源），捕获阶段的 `pointerdown` 记为 `pointer`，写到 `:root` 的 `data-input-source` 属性；启动时尚未发生输入前 SHALL 视为 `pointer`。该记录 MUST NOT 改变焦点落点、选区或任何键盘命令的行为。`pointer` 来源下默认焦点框 MUST 由该输入来源决定，MUST NOT 依赖引擎的 `:focus-visible` 启发式来判定程序化聚焦（引擎可能把指针之后的程序化聚焦判成 `:focus-visible`）。

对可聚焦按钮类控件（不含 `input`、`textarea`、`select`、`[contenteditable]` 与编辑器正文）：`data-input-source` 为 `keyboard` 时，组件自定的 `:focus-visible` 样式（例如 2px `--accent` 描边）SHALL 原样生效，未自定的控件 SHALL 由低特异性 `:where(...)` 选择器兜底显示 `outline: 1px solid currentColor`、`outline-offset: 1px`——该兜底只作用于按钮类交互控件（`button`、`a[href]`、`summary`、交互 role、非 `-1` 的 `tabindex`）的 `:focus-visible`；`tabindex="-1"` 的非交互持焦容器（程序化焦点目标、面板根）在两种来源下都 MUST NOT 显示默认焦点框；`data-input-source` 为 `pointer` 时，所有可聚焦按钮类控件——包括已有组件自定 `:focus-visible` 样式的控件，以及浮层经鼠标关闭后由程序化把焦点交还的触发钮——MUST NOT 显示任何焦点框（`outline: none`），既有自定焦点框 MUST 被压掉。pointer 来源的压制 SHALL 由一条特异性高于既有组件 `.x:focus-visible` 规则的全局规则完成（不逐条改写那些声明），且只在 pointer 来源下生效；`keyboard` 来源下既有自定样式 MUST 保持原值。仅用于显形 / 提色、不声明 `outline` 的非轮廓 `:focus-visible` 声明不属本条的压制对象。文本输入类控件与编辑器正文的焦点样式 MUST NOT 被本条改变。

#### Scenario: 鼠标关闭会话浮层后触发钮无焦点框

- **WHEN** 用鼠标点击会话名钮打开 harness 会话浮层，再用鼠标关闭它（再点会话名钮、点击浮层外或选中一项）
- **THEN** 无论焦点留在会话名钮（`.lumir-hp-session`）上、随后被程序化交还到会话名钮、还是不在任何元素上，会话名钮都不显示焦点框（在其上时计算 `outline-style` 为 `none`）

#### Scenario: 键盘关闭会话浮层后触发钮为 1px currentColor 细描边

- **WHEN** 用键盘打开 harness 会话浮层（焦点进入浮层并落在游标行），按 `Esc` 关闭，焦点交还会话名钮
- **THEN** 焦点在会话名钮上；其计算 `outline-style` 为 `solid`、`outline-width` 为 `1px`、`outline-color` 等于该钮的计算 `color`（currentColor）、`outline-offset` 为 `1px`

#### Scenario: pointer 来源下既有自定焦点样式也被压掉

- **WHEN** 在指针操作之后，把焦点放到原本有自定 `:focus-visible` 样式的按钮上（如 `.lumir-hp-link`，键盘态为 2px `--accent` 描边），且引擎让 `:focus-visible` 命中
- **THEN** 该按钮的计算 `outline-style` 为 `none`，自定 2px 描边不生效；同一次指针操作后的未自定按钮也无焦点框

#### Scenario: keyboard 来源下既有自定样式保持原值

- **WHEN** 用键盘把焦点移到有自定 `:focus-visible` 样式的控件（如 `.lumir-hp-link`）与未自定样式的按钮上
- **THEN** 前者的焦点框保持其自定原值（如 `2px solid var(--accent)`），后者的焦点框为 `1px solid currentColor`、`outline-offset: 1px`

#### Scenario: 输入来源切换即时改变焦点框

- **WHEN** 同一个未自定焦点样式的可聚焦按钮先经键盘聚焦、再被 `pointerdown` 操作、随后按 `Tab` 重新以键盘聚焦
- **THEN** 第一次有 `1px solid currentColor` 焦点框；`pointerdown` 后焦点框消失（`outline-style` 为 `none`）；再次键盘聚焦时恢复 `1px solid currentColor`；`:root` 的 `data-input-source` 相应为 `keyboard` / `pointer`

#### Scenario: 非交互持焦容器不画默认焦点框

- **WHEN** 键盘操作之后，焦点被程序化放到一个 `tabindex="-1"` 的非交互容器（如空态 tips 区、面板根）上
- **THEN** 该容器的计算 `outline-style` 为 `none`；指针操作之后同样为 `none`

#### Scenario: 只按修饰键不切换输入来源

- **WHEN** 指针操作之后只按下修饰键（Meta / Control / Alt / Shift）
- **THEN** `:root` 的 `data-input-source` 仍为 `pointer`，已持焦按钮不出现焦点框；随后按下普通键（含带修饰的组合，如 ⇧Tab）则记为 `keyboard`

#### Scenario: 启动初始态不画焦点框

- **WHEN** 应用启动后尚未发生任何键盘或指针输入，由程序把焦点放到一个可聚焦按钮上
- **THEN** 该钮的计算 `outline-style` 为 `none`；`:root` 的 `data-input-source` 初始为 `pointer`

#### Scenario: 文本输入与编辑器正文不受兜底与压制改写

- **WHEN** 分别以键盘与指针聚焦任一文本输入控件（`input` / `textarea` / `select` / `contenteditable`）或编辑器正文
- **THEN** 它们的焦点样式与该 change 生效前相同：既不被改成 `1px currentColor` 描边，也不被 pointer 全局压制改成 `outline: none`；既有的自定 `:focus-visible` 样式（如 `.cm-lp-block-scroll`、`.lumir-set-input` 的 2px `--accent`）保持原值
