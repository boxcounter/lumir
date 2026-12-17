## ADDED Requirements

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
