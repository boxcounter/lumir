## MODIFIED Requirements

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
