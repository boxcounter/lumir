## MODIFIED Requirements

### Requirement: 设置面板的形态、范围与阅读栏宽例外

应用 SHALL 提供一个模态设置面板，经命令 `app.settings-open` 打开。面板 SHALL 是打开后覆盖在既有内容之上、关闭即消失的浮层类弹出物，适用 `docs/specs/overlay-visibility.md` 的 O1–O5：打开即完整可见、完整落在视口内、不被祖先裁切、不先开后收。

面板 SHALL 只包含三节，顺序固定：**阅读**、**模型接入**与**自动化**。阅读节 SHALL 含“内容区域宽度”原生 range、当前像素读数与说明（它读取并提交同一个 `ui.content_width`，与 modeline 入口交叉一致），`content-width` 的「Harness 栏宽的入口与持久化」规定的 Harness 栏宽控件，以及与本面板既有设置项同族的「界面语言」设置项（`zh` / `en` 两档，即时生效并写回 `ui.language`，入口口径见 `ui-language` 的「语言切换入口与指示钮」；该设置项的下拉框 SHALL 按内容宽度显示、MUST NOT 占满整行，Alex 2026-12-19 裁决）。模型接入 SHALL 含 provider 列表（可添加 / 选择 / 删除）与选中项的编辑表单；表单含基础区（API Key、模型清单与 Base URL）与默认折叠的高级区（预设与 Wire 方言），危险区提供删除该 provider。自动化 SHALL 含四个自动 LLM 开关、两个命名调用各自内联的目标选择与一行生效说明，另含独立的「网页访问」网络授权区。其余配置项（主题、字号、折行、各 vault 的权限策略（档位、沙箱级别、`deny`、`grants`、命令规则、审查指引）、vault 忽略规则、键位、cron、日志等级、`editor.*`）MUST NOT 在本面板渲染、MUST NOT 在本面板写回。唯一的口径例外是本条前述的界面语言设置项与「网页访问」区展示与管理 `web_access.origin_deny`；其它权限策略仍不得在本面板渲染或写回。

面板 SHALL 是**单页三节**：三节自上而下排布，MUST NOT 引入 TAB、分段导航或侧边栏；MUST NOT 渲染编辑器 / 权限设置页，也 MUST NOT 为未做的设置留空壳入口。

阅读栏宽走“即时预览、松手提交”：range `input` SHALL 实时预览且零配置写入，原生 `change` 且相对手势起点变化时才经既有 `config_set_ui_value` 合并写一次。界面语言设置项走即时切换（选择即切换并写回，口径见 `ui-language` 的「语言切换入口与指示钮」）。两者 MUST NOT 进入设置 Draft、脏判定、关闭放弃确认、页级还原或 `settings_apply`，MUST NOT 产生第二份待保存值。设置保存请求进行中，该 range 与界面语言设置项 SHALL 与其他编辑控件一起禁用；关闭面板不回滚已提交宽度或已切换语言。窗口/pane 容量钳制只影响实际可见列宽，MUST NOT 回写 range 或配置。

模型接入里的 provider 列表 SHALL 同时是**管理面**与**编辑面选择器**：选择一行决定右列显示哪张表单；列表 SHALL 提供「+ 添加 provider」与每个 provider 的删除入口。列表 MAY 提供「设为当前使用」（见 `harness` 的「模型选择」条）；该动作与 composer 的模型 chip 是同一语义（写 `harness.provider`），MUST NOT 被理解为只切换编辑面。

provider 集合 SHALL 是动态集合：用户可以添加任意数量的合法 id（`mock` 除外），每个条目的预设 SHALL 决定协议行为。面板 MUST NOT 假设或呈现固定数量。`mock` 是验收专用档、保留 id，MUST NOT 出现在列表里、MUST NOT 可经面板新增或删除。

模型清单 SHALL 只来自 `config.json` 的 `harness.providers.<id>.models`；系统 MUST NOT 内置任何模型 id、能力或窗口表，面板 MUST NOT 提供「可用模型目录 / 模型市场 / 推荐模型」这类第二来源。面板 SHALL 明说这条来源。

自动化 SHALL 是**全局**节：四个开关是 `harness.*` 下的全局键，不属于任何 provider；provider 的添加 / 删除 / 切换 MUST NOT 复制、重排、改变归属或重置这四个开关，MUST NOT 为每个 provider 各渲染一份。

面板 SHALL 固定显示配置文件路径，并在面板内明说 API Key 以明文存储在该文件中。

面板打开期间 SHALL 接管焦点：背景内容 SHALL 置为 `inert`（键盘、指针与辅助技术三者都不可达）；`Escape`、点击遮罩、再次触发 `app.settings-open`、点击底栏「取消」四条路径 SHALL 均可关闭；关闭后焦点 SHALL 交还打开前的元素。面板有未保存修改时，关闭动作 SHALL 先转为「放弃未保存的修改？」的两步确认，MUST NOT 静默丢弃草稿。只调整已提交的阅读栏宽或只切换界面语言 SHALL NOT 使面板变脏或触发该确认。

底栏按钮的名称 SHALL 是「取消」（Cancel），语义只有关闭：干净草稿直接关闭，脏草稿先走上面的两步确认，保存请求进行中 SHALL 禁用。MUST NOT 有「把草稿恢复成已保存内容」的第三条语义——放弃修改一律走关闭路径，重新打开时草稿按已保存值重建；面板 MUST NOT 另有「恢复已保存配置」的按钮或兼容入口。

#### Scenario: 打开只看到三节

- **WHEN** 按 `⌘,` 打开设置面板
- **THEN** 面板内依次只有「阅读」「模型接入」「自动化」三节；阅读节有“内容区域宽度”原生 range、Harness 栏宽控件与「界面语言」设置项（`zh` / `en` 两档），模型接入里能看到 provider 列表与选中项的编辑表单，自动化节能看到四个自动 LLM 开关、其内联目标选择与独立的「网页访问」区；主题、字号、折行、档位与沙箱级别、权限策略、忽略规则、键位、cron 等配置 MUST NOT 出现在面板里，除 `web_access.origin_deny` 外不渲染权限策略；面板没有 TAB / 侧边导航，也没有编辑器 / 权限策略设置页或点不开的空壳入口

#### Scenario: 阅读栏宽即时预览、松手提交且不变脏

- **WHEN** 在设置阅读节拖动 range 但尚未松手，随后松手；未改其他设置便关闭面板
- **THEN** 拖动中正文实时变化且 `config.json` 不写，松手且值变化时 `ui.content_width` 只合并写一次；面板状态仍是没有未保存的修改，关闭直接完成且不要求放弃确认，重开与重载保留提交值，文档逐字不变

#### Scenario: 栏宽不进入其他设置的保存与还原

- **WHEN** 调整栏宽后修改一个自动化开关并保存，或执行页级还原
- **THEN** `settings_apply` patch 不含 `ui.content_width`，栏宽仍走自己的单次合并写；页级还原不把栏宽标为删键，也不产生第二份待保存宽度；保存请求中 range 禁用

#### Scenario: provider 列表与表单联动

- **WHEN** 列表里有 `kimi-work` / `deepseek` / `local-lab` 三项，点击 `local-lab`
- **THEN** 右列表单显示 `local-lab` 的 Key / 模型清单 / Base URL / 高级区；其他 provider 的草稿不被覆盖；`harness.provider` 不变（除非点击「设为当前使用」）

#### Scenario: 自动化区不随 provider 变化重复或改归属

- **WHEN** 在设置面板里依次切换 provider、添加一个 provider、删除一个 provider
- **THEN** 自动化节仍是**同一组**四个开关（同一 DOM、同一顺序、同一开关值与默认 / 显式状态）；MUST NOT 出现第二组按 provider 命名的复本，MUST NOT 改变这四个开关的归属

#### Scenario: 模型清单来源写明与配置一致

- **WHEN** 打开模型接入节
- **THEN** 面板明说模型清单只来自 `config.json` 的 `harness.providers.<id>.models`，不提供「可用模型目录 / 推荐模型」入口；改动清单只改该配置项

#### Scenario: 背景不可交互

- **WHEN** 设置面板打开
- **THEN** 编辑器、文件树、composer 与 modeline 均不可聚焦、不可点击（背景 `inert`）；`Tab` / `⇧Tab` 只在面板内移动

#### Scenario: 四条关闭路径与焦点交还

- **WHEN** 打开设置面板时分别按 `Escape`、点击遮罩空白处、再按一次 `⌘,`、点击底栏「取消」
- **THEN** 四种操作都关闭面板；关闭后焦点回到打开前的元素（编辑器 / 触发按钮）

#### Scenario: 脏面板关闭需确认

- **WHEN** 修改了自动压缩开关后按 `Escape`
- **THEN** 面板不关闭，出现「放弃未保存的修改？」的两步确认；选「继续编辑」保留草稿，选「放弃」关闭面板且 `config.json` 逐字节不变

#### Scenario: 取消等于关闭（脏草稿先确认）

- **WHEN** 把自动压缩开关关掉（草稿变脏）后点底栏「取消」
- **THEN** 面板不关闭、不写盘，出现与 `Escape` 相同的「放弃未保存的修改？」两步确认；选「继续编辑」保留草稿（开关仍是关、状态仍是「有未保存的修改」）；再点「取消」并选「放弃修改」后面板关闭，`config.json` 逐字节不变，重新打开时开关按已保存值显示为开；面板干净时点「取消」直接关闭、不出现确认；保存请求进行中「取消」禁用

#### Scenario: 界面语言设置项即时生效、不入草稿

- **WHEN** 打开设置面板，在阅读节的界面语言设置项里选择另一档语言
- **THEN** 界面语言立即切换并写回 `config.json` 的 `[ui] language`（经通用键值通道，不新增专用写命令）；
  面板没有未保存的修改，关闭不要求放弃确认，重开与重载保留新语言；`settings_apply` 的 patch 不含 `ui.language`；
  保存请求进行中该设置项与其他编辑控件一起禁用；下拉框按内容宽度显示（不占满整行）

#### Scenario: 设置页内切换语言即时重取

- **WHEN** 设置面板打开时切换界面语言
- **THEN** 面板标题、三节标题与各控件标签、界面语言设置项自身文案立即按新语言重取；设置项显示新值，
  焦点保持在该设置项上；面板不关闭，未保存草稿不丢
