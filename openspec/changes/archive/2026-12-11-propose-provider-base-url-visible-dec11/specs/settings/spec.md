# settings 增量规格

> 起草注记（非规格正文）：本 change 把 Base URL 字段从默认折叠的高级区移到基础区（始终可见）。
> 校验逻辑不变：`generic` 预设已有 Key 或模型时 Base URL 仍必填，`kimi` / `deepseek` / `anthropic` 留空仍回落官方地址。
> 两处 MODIFIED 均整块替换（含全部场景），按 docs/process/openspec-workflow.md「MODIFIED 是整块替换」口径照抄现行正文再改。

## MODIFIED Requirements

### Requirement: 模型接入的编辑面

模型接入 SHALL 按 provider 呈现各自独立的表单。每个 provider 的基础区 SHALL 含 API Key、
模型清单与 Base URL；高级区 SHALL 含预设（只读）与 Wire 方言，默认折叠、可展开；危险区
SHALL 提供删除该 provider（规则见上一条）。

API Key 字段 SHALL 是掩码输入：已配置的值 MUST NOT 回显到输入框，MUST NOT 以可复制文本出现
在面板里；字段旁 SHALL 显示「已配置 · 末 4 位」或「未配置」，并提供「替换」与「清除」两个
动作。完整 API Key MUST NOT 经设置面快照返回前端；末 4 位是唯一允许的提示。字段下方 SHALL
常驻一句「明文存储在 config.json，任何能读该文件的人都能读到它」——该说明 MUST NOT 只放在
placeholder 里。

模型清单 SHALL 逐行编辑四个字段：`id`（文本）、`effort`（布尔）、`vision`（布尔）、`window`
（整数 tokens）；行 SHALL 可添加与删除。装载时未声明 `effort` / `vision` / `window` 的行 SHALL
在界面上标出「未声明」，并说明保存后按默认（`false` / `false` / 131072）显式写入——这是显式
归一化，MUST NOT 静默改写。装载期会被丢弃的坏行 SHALL 仍然可见并带原因，MUST NOT 从编辑面
消失（否则一次保存就会静默清掉文件里的坏项）。

基础区的 Base URL SHALL 支持空值（= 使用该预设的官方地址）；`generic` 预设的 Base URL
在条目已有 API Key 或模型清单时 SHALL 必填（为空时保存被拒）；完全空的 generic 条目是
「刚添加、还没填」的半成品，SHALL 允许保存。当值与官方地址不同（或 generic 有值时），字段旁
SHALL 常驻一句目的地警示：「带密钥的请求会发往这个地址」；generic 空 Key 时文案 SHALL 改为
「请求会发往这个地址」。Wire 方言 SHALL 是选择控件，选项 SHALL 由后端下发的能力矩阵决定；
当前预设不支持的档位（`deepseek` 的 `chat_completions`）SHALL 置灰并说明原因，MUST NOT 让
用户选一个会被装载期回落的档位。

Base URL、Wire 方言与四个自动化开关（见「自动化开关与命名目标」条）在键显式存在时 SHALL
提供逐项「恢复默认」，键缺席时 MUST NOT 显示该动作。API Key 的「清除」是另一条动作：已配置
或用户已输入替换值时可用，语义同为删除该键。恢复默认的语义 SHALL 是**删除该键**，MUST NOT
是把当前默认值写进文件。

面板 SHALL 提供页级「还原此页默认」：把设置面拥有的键（所有 provider 的 Key / 模型清单 /
Base URL / Wire 方言、当前使用项、四个自动化开关、两个命名目标的 `provider` 与 `model` 覆盖）
全部标记为删除。该动作 MUST NOT 删除
provider 条目本身（id 与预设是身份，不是设置值）；还原后的空条目是可保存状态。该动作 SHALL
只改草稿、MUST NOT 立即落盘；用户仍需「保存」才写入。放弃这次还原走关闭路径（「取消」/ `Escape` /
遮罩）：整份草稿被丢弃、文件不写，重新打开时草稿按已保存值重建。

#### Scenario: 首次接入完成

- **WHEN** 没有任何 provider，用户添加 `kimi-work`（Kimi 预设），填入一把合成 Key，添加一条
  `{id: "k3-256k", effort: true, vision: false, window: 262144}` 并保存
- **THEN** 保存成功；`config.json` 的对应 provider 节出现 `preset`、`api_key` 与 `models`
  四项显式声明；`harness.provider` 指向 `kimi-work`

#### Scenario: 已配置的 Key 不回显

- **WHEN** `kimi-work.api_key` 已配置，打开设置面板并选中它
- **THEN** Key 输入框为空、`type="password"`，placeholder 显示「已配置 · …末 4 位」；
  面板 DOM 与快照里都 MUST NOT 出现完整 Key 字符串

#### Scenario: 清除与恢复默认删键

- **WHEN** 对已配置的 Key 点「清除」并保存；或对一条显式写入的自定义 Base URL 点「恢复默认」
  并保存
- **THEN** 保存后 `config.json` 里该键被删除（不是写成空串 / 官方 URL）；重新装载后按默认
  （未配置 / 官方地址）生效

#### Scenario: 页级还原默认只改草稿

- **WHEN** 在已配置的面板点「还原此页默认」
- **THEN** 所有 provider 的 Key 与模型清单被清空、`harness.provider` 被标为删除、四个开关
  回到默认开，状态显示有未保存修改；保存前 `config.json` 逐字节不变；点「取消」并确认放弃后
  面板关闭（文件仍逐字节不变），重新打开时草稿按已保存值重建——即放弃整份草稿，而不是在面板里
  恢复出一份「已保存配置」

#### Scenario: 逐项恢复默认仅显式存在时出现

- **WHEN** Base URL 与 Wire 方言均为键缺席（跟随默认）
- **THEN** 两项都不显示「恢复默认」；填入自定义 Base URL 或选择非缺省 Wire 档后，对应按钮
  出现；点「恢复默认」后草稿回到缺省值、按钮消失；保存后文件里该键被删除

#### Scenario: 自定义 Base URL 显示目的地警示

- **WHEN** 在基础区把 Base URL 从空值改为 `https://example.invalid/v1`
- **THEN** 字段旁出现「带密钥的请求会发往这个地址」警示；值改回空值（恢复默认）时警示消失

#### Scenario: generic 已有 Key 或模型时必须填 Base URL

- **WHEN** 添加一个 `generic` 预设的 provider，不填 Base URL，填了 Key 与模型后保存
- **THEN** 保存被拒，错误指向 `harness.providers.<id>.base_url`，说明 generic 预设必须
  Base URL；文件不变

#### Scenario: 空 generic 条目可以先保存

- **WHEN** 添加一个 `generic` 预设的 provider，什么都不填就保存
- **THEN** 保存成功；该条目 `configured` 为 `false`，列表显示「缺 Base URL」；补上 Base URL
  与模型后再次保存才变为可用；MUST NOT 因为条目是半成品而拒绝整笔保存

#### Scenario: generic 允许空 Key

- **WHEN** 添加一个 `generic` 预设的 provider，Base URL 为 `http://127.0.0.1:8080/v1`，
  Key 留空，声明一个模型并保存
- **THEN** 保存成功；该 provider 的 `configured` 为 `true`；请求不发送 Authorization 头

#### Scenario: deepseek 的 chat 档不可选

- **WHEN** 选中一个 `deepseek` 预设的 provider 并展开高级区的 Wire 方言
- **THEN** `chat_completions` 选项为 disabled 并给出「v1 未实现」说明；`responses` 可选

### Requirement: 设置面板的形态、范围与阅读栏宽例外

应用 SHALL 提供一个模态设置面板，经命令 `app.settings-open` 打开。面板 SHALL 是打开后覆盖在既有内容之上、关闭即消失的浮层类弹出物，适用 `docs/specs/overlay-visibility.md` 的 O1–O5：打开即完整可见、完整落在视口内、不被祖先裁切、不先开后收。

面板 SHALL 只包含三节，顺序固定：**阅读**、**模型接入**与**自动化**。阅读节 SHALL 只含“内容区域宽度”原生 range、当前像素读数与说明；它读取并提交同一个 `ui.content_width`，与 modeline 入口交叉一致。模型接入 SHALL 含 provider 列表（可添加 / 选择 / 删除）与选中项的编辑表单；表单含基础区（API Key、模型清单与 Base URL）与默认折叠的高级区（预设与 Wire 方言），危险区提供删除该 provider。自动化 SHALL 含四个自动 LLM 开关、两个命名调用各自内联的目标选择与一行生效说明，另含独立的「网页访问」网络授权区。其余配置键（主题、语言、字号、折行、权限模式与规则、vault 忽略规则、键位、cron、日志等级、`editor.*`）MUST NOT 在本面板渲染、MUST NOT 在本面板写回。唯一例外是「网页访问」区展示与管理既有 `web_fetch(origin)` deny；其它权限模式与规则仍不得在本面板渲染或写回。

面板 SHALL 是**单页三节**：三节自上而下排布，MUST NOT 引入 TAB、分段导航或侧边栏；MUST NOT 渲染编辑器 / 权限设置页，也 MUST NOT 为未做的设置留空壳入口。

阅读栏宽是设置页“即时预览、松手提交”的唯一例外：range `input` SHALL 实时预览且零配置写入，原生 `change` 且相对手势起点变化时才经既有 `config_set_ui_value` 合并写一次。它 MUST NOT 进入设置 Draft、脏判定、关闭放弃确认、页级还原或 `settings_apply`，MUST NOT 产生第二份待保存宽度。设置保存请求进行中，该 range SHALL 与其他编辑控件一起禁用；关闭面板不回滚已提交宽度。窗口/pane 容量钳制只影响实际可见列宽，MUST NOT 回写 range 或配置。

模型接入里的 provider 列表 SHALL 同时是**管理面**与**编辑面选择器**：选择一行决定右列显示哪张表单；列表 SHALL 提供「+ 添加 provider」与每个 provider 的删除入口。列表 MAY 提供「设为当前使用」（见 `harness` 的「模型选择」条）；该动作与 composer 的模型 chip 是同一语义（写 `harness.provider`），MUST NOT 被理解为只切换编辑面。

provider 集合 SHALL 是动态集合：用户可以添加任意数量的合法 id（`mock` 除外），每个条目的预设 SHALL 决定协议行为。面板 MUST NOT 假设或呈现固定数量。`mock` 是验收专用档、保留 id，MUST NOT 出现在列表里、MUST NOT 可经面板新增或删除。

模型清单 SHALL 只来自 `config.json` 的 `harness.providers.<id>.models`；系统 MUST NOT 内置任何模型 id、能力或窗口表，面板 MUST NOT 提供「可用模型目录 / 模型市场 / 推荐模型」这类第二来源。面板 SHALL 明说这条来源。

自动化 SHALL 是**全局**节：四个开关是 `harness.*` 下的全局键，不属于任何 provider；provider 的添加 / 删除 / 切换 MUST NOT 复制、重排、改变归属或重置这四个开关，MUST NOT 为每个 provider 各渲染一份。

面板 SHALL 固定显示配置文件路径，并在面板内明说 API Key 以明文存储在该文件中。

面板打开期间 SHALL 接管焦点：背景内容 SHALL 置为 `inert`（键盘、指针与辅助技术三者都不可达）；`Escape`、点击遮罩、再次触发 `app.settings-open`、点击底栏「取消」四条路径 SHALL 均可关闭；关闭后焦点 SHALL 交还打开前的元素。面板有未保存修改时，关闭动作 SHALL 先转为「放弃未保存的修改？」的两步确认，MUST NOT 静默丢弃草稿。只调整已提交的阅读栏宽 SHALL NOT 使面板变脏或触发该确认。

底栏按钮的名称 SHALL 是「取消」（Cancel），语义只有关闭：干净草稿直接关闭，脏草稿先走上面的两步确认，保存请求进行中 SHALL 禁用。MUST NOT 有「把草稿恢复成已保存内容」的第三条语义——放弃修改一律走关闭路径，重新打开时草稿按已保存值重建；面板 MUST NOT 另有「恢复已保存配置」的按钮或兼容入口。

#### Scenario: 打开只看到三节

- **WHEN** 按 `⌘,` 打开设置面板
- **THEN** 面板内依次只有「阅读」「模型接入」「自动化」三节；阅读节有“内容区域宽度”原生 range，模型接入里能看到 provider 列表与选中项的编辑表单，自动化节能看到四个自动 LLM 开关、其内联目标选择与独立的「网页访问」区；主题、语言、字号、折行、权限、忽略规则、键位、cron 等配置 MUST NOT 出现在面板里，除 `web_fetch(origin)` deny 外不渲染权限规则；面板没有 TAB / 侧边导航，也没有编辑器 / 权限设置页或点不开的空壳入口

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
