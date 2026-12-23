# settings Specification

## Purpose
应用内设置面板：provider 管理与自动化开关的可见编辑面。用户在单页两节里增删改 provider
（预设、Key、模型清单、Base URL、Wire 方言）、选择当前使用项、开关四个自动化能力，并在
会话命名与图片命名各自的行内就地编辑目标；写入经强类型 patch 在配置写锁内整笔原子完成。

## Requirements

### Requirement: provider 的增删改与稳定 id

模型接入 SHALL 支持添加、编辑与删除 provider。provider 的身份 SHALL 是 `config.json` 的
`harness.providers` 对象键（下称 provider id）：id SHALL 稳定、创建后不可改名；需要换 id 时
SHALL 新增一个 provider 再删除旧的，MUST NOT 提供重命名入口。

provider id SHALL 满足 `^[a-z0-9][a-z0-9_-]{0,31}$`（小写 ASCII 字母、数字、`-`、`_`；
MUST NOT 含点、空格、大写或非 ASCII 字符）。新增时 id 与既有条目（含装载期被忽略的条目）
重复、或为保留 id `mock` 时，保存 SHALL 被拒绝，错误 SHALL 回填到 id 输入框；后端 MUST 在
配置写锁内重新核对唯一性，MUST NOT 只信前端草稿。

每个 provider SHALL 有一个预设（`kimi` / `deepseek` / `anthropic` / `generic`；`mock` 保留），预设由添加时
选定、创建后不可修改。添加表单 SHALL 让用户选择预设并说明每个预设的官方 Base URL、缺省 wire
与是否要求 API Key；编辑表单 SHALL 把预设显示为只读并说明「换协议请新增 provider」。

添加 provider SHALL 是一次草稿动作：添加后右列进入该 provider 的编辑表单；点「保存」才写入
`config.json`。添加第一个 provider 时，同一笔保存 SHALL 把它设为 `harness.provider`（当前
使用），使新 provider 立即可用；添加后续 provider MUST NOT 改变当前使用项。

删除 provider SHALL 是草稿动作，点「保存」才落盘；删除保护与替代目标的规则见下一条。

provider 列表 SHALL 按稳定顺序展示：预设顺序 `kimi` → `deepseek` → `anthropic` → `generic`（同组内按 id
字典序），`mock` 不出现。每行 SHALL 显示 id、预设标签、可用状态（已配置 / 缺 Key / 缺模型 /
缺 Base URL / 装载期已忽略）与「当前」徽标（当它是 `harness.provider` 时）。

provider 列表每行可见的预设标签 SHALL 使用短标签（当前只有 `generic` 需要：「兼容端点」/「Compatible」，
文案 D1155）；该行的读屏名（由 id / 预设 / 状态拼成的 `aria-label`）与添加表单的预设选择、编辑表单头的
预设说明、只读预设字段 SHALL 使用完整标签（`generic`：「兼容端点（OpenAI / Anthropic）」/
「Compatible endpoint (OpenAI / Anthropic)」，文案 D725）。短标签 MUST NOT 把预设支持的能力说得更少：
它只压短措辞，能力的权威表述由完整标签与预设说明承担。

provider 集合 MAY 为空。空清单时面板 SHALL 显示「还没有 provider」空态与「添加第一个
provider」动作，MUST NOT 渲染空表单骨架或伪造条目。

#### Scenario: 添加第一个 provider

- **WHEN** 配置里没有任何 provider，点击「添加第一个 provider」，输入 id `kimi-work`、选择
  Kimi 预设并确认，填入合成 Key 与一个合法模型后保存
- **THEN** 保存成功；`config.json` 的 `harness.providers.kimi-work` 出现 `preset: "kimi"`、
  Key 与模型清单；`harness.provider` 被写为 `kimi-work`；列表出现该行并带「当前」徽标

#### Scenario: 添加 Anthropic 预设的 provider

- **WHEN** 配置里没有任何 provider，点击「添加第一个 provider」，输入 id `claude-main`、选择 Anthropic 预设并确认，填入合成 Key 与一个合法模型后保存
- **THEN** 保存成功；`config.json` 的 `harness.providers.claude-main` 出现 `preset: "anthropic"`、Key 与模型清单，不写 `wire_api` 与 `base_url`（跟随预设缺省）；添加表单对该预设说明的官方 Base URL 为 `https://api.anthropic.com`、缺省 wire 为 `anthropic_messages`、要求 API Key

#### Scenario: 添加第二个 provider 不改当前使用

- **WHEN** 当前使用 `kimi-work`，用户添加 `deepseek` 并保存
- **THEN** `harness.providers.deepseek` 出现；`harness.provider` 仍为 `kimi-work`；
  `deepseek` 行没有「当前」徽标

#### Scenario: 重复 id 被拒绝

- **WHEN** 列表已有 `kimi-work`，用户添加 id 为 `kimi-work` 的 provider 并保存
- **THEN** 保存被拒，id 输入框标 `aria-invalid` 并显示「id 已存在」；`config.json` 逐字节
  不变；改成 `kimi-personal` 后可保存

#### Scenario: 非法 id 被拒绝

- **WHEN** 用户输入 `Kimi Work`（含大写与空格）、`kimi.work`（含点）、空串或超过 32 字符的 id
- **THEN** 保存被拒并说明合法字符集；文件不变；MUST NOT 以规范化后的值静默保存

#### Scenario: 保留 id 不可新增

- **WHEN** 用户尝试添加 id 为 `mock` 的普通 provider
- **THEN** 保存被拒并说明 `mock` 是验收专用保留 id；面板列表里不出现 `mock`

#### Scenario: 编辑不覆盖其他 provider

- **WHEN** 修改 `kimi-work` 的模型清单并保存
- **THEN** 只有 `harness.providers.kimi-work.models` 变化；`deepseek` 与 `local-lab` 的条目
  逐字节不变（含未知子键）

#### Scenario: 预设创建后不可改

- **WHEN** 打开一个已存在 provider 的高级区
- **THEN** 预设显示为只读标签，没有可编辑的预设选择器；如果通过 patch 提交预设变更，后端
  拒绝并返回「预设不可修改」；文件不变

#### Scenario: 删到空清单

- **WHEN** 只有一个 provider，用户删除它并确认「删除后将没有 provider」，保存
- **THEN** `harness.providers` 为空、`harness.provider` 键被删除；面板显示空态；composer 的
  模型 chip 显示「未配置模型」；发送返回指向设置的 `harness_provider_missing`

#### Scenario: 装载期被忽略的条目仍可见

- **WHEN** `config.json` 里有一个 id 合法但 `preset` 非法的 provider 条目
- **THEN** 列表里出现该行并标「装载期已忽略」+ 原因；该行不可编辑为合法条目（预设不可改），
  用户只能删除它或去配置文件修正；未知字段不因其他 provider 的保存而丢失

#### Scenario: 列表行短标签与完整标签分工

- **WHEN** 配置里有一个 `preset: "generic"` 的 provider `local-lab`，打开设置面板并选中它
- **THEN** 列表行可见的预设标签是短标签（zh「兼容端点」/ en「Compatible」）；该行的读屏名含完整标签
  （zh「兼容端点（OpenAI / Anthropic）」/ en「Compatible endpoint (OpenAI / Anthropic)」）；添加表单的
  preset 按钮、编辑表单头与只读预设字段都显示完整标签，短标签 MUST NOT 把预设支持的能力说得更少

### Requirement: provider 删除的保护与替代目标

删除 provider SHALL 在**同一笔保存**里解决全部硬引用，MUST NOT 产生「删掉条目、留下悬空
引用」的中间状态。硬引用有四类：`harness.provider`（当前使用）、
`harness.session_naming.provider`、`harness.attachment_naming.provider`、
`harness.review.provider`（审查模型）。

删除确认 SHALL 在表单区域内就地呈现（MUST NOT 弹二级模态），并逐项列出命中的保护：

- **当前使用**：SHALL 要求选择替代 provider（可替代候选 = 其余合法、非 `mock`、非装载期被忽略
  的 provider）；删除最后一个可替代项时 SHALL 允许，即使映射里仍留有 `mock` 条目，也必须显示
  「删除后将没有 provider，发送消息会被挡下，直到你添加新的 provider」。`mock` 与装载期被忽略
  的条目 MUST NOT 作为替代候选。
- **命名引用**：每个显式指向它的命名目标 SHALL 要求选择「跟随当前 provider」或另一个
  可替代候选；重定向后对应的 `model` 覆盖 SHALL 被删除（它属于旧 provider 的模型清单）；
  如果删除的是当前使用项、而命名目标是「跟随当前」，面板 SHALL 明说目标会随当前 provider
  变化，并清除该目标的 `model` 覆盖。
- **审查引用**：`harness.review.provider` 显式指向它时 SHALL 要求选择「跟随当前 provider」或另一个
  可替代候选；重定向后 `harness.review.model` 覆盖 SHALL 被删除（它属于旧 provider 的模型清单）；
  审查目标是「跟随当前」时面板 SHALL 明说它会随当前 provider 变化，并清除 `harness.review.model` 覆盖。
- **草稿**：被删 provider 有未保存修改时，确认框 SHALL 多一行「该 provider 有未保存的修改，
  删除会一并丢弃」。

删除动作 SHALL 只改草稿；点「保存」才落盘。保存时后端 SHALL 在锁内按当前文件 + 本笔已应用
的添加 / 更新重新计算引用（MUST NOT 信前端草稿）：缺少必需替代目标、替代目标不存在、替代目标等于被删 id 时 SHALL
整笔拒绝，文件逐字节不变，错误 SHALL 指出具体键路径。删除成功后 MUST NOT 留下任何硬引用。

cron 任务与子代理定义里的 `model` 覆盖是软引用：删除 provider 时面板 MAY 提示「这些任务的
模型覆盖会在下次运行时按当前 provider 重新校验」，但 MUST NOT 因它们阻断删除（运行期已有
回落 + warning）。

#### Scenario: 删除当前使用的 provider

- **WHEN** 当前使用 `kimi-work`，用户删除它，选择替代目标 `deepseek` 并保存
- **THEN** `harness.providers.kimi-work` 被删除，`harness.provider` 被写为 `deepseek`；
  provider 列表的「当前」徽标移到 `deepseek`；文件里没有指向 `kimi-work` 的引用

#### Scenario: 确认删除后徽标已移到替代项（保存前文件不变）

- **WHEN** 当前使用 `kimi-work`，用户删除它并确认（尚未点「保存」）
- **THEN** 列表的「当前」徽标**立即**移到替代目标（删除只改草稿），`config.json` 逐字节不变；
  点「保存」后文件里的 `harness.provider` 才随这笔删除一起写成替代目标——「徽标已切、文件未切」
  是草稿态的正常表现，MUST NOT 让保存因此被删保护拒绝

#### Scenario: 同一笔里连续删除当前使用项与另一项

- **WHEN** 当前使用 `kimi-work`，列表里还有 `deepseek` 与 `local-lab`；用户先删除 `kimi-work`
  （替代目标 `deepseek`）、再删除 `deepseek`，然后保存
- **THEN** 保存成功；`harness.providers` 只剩 `local-lab`，`harness.provider` 为 `local-lab`——
  替代目标取**最终幸存项**，MUST NOT 指向本笔同样删除的 `deepseek`；文件里没有指向被删 id 的引用

#### Scenario: 删除当前使用项但未选替代目标

- **WHEN** 当前使用 `kimi-work` 且还有另一个 provider，用户删除它但没有选择替代目标
- **THEN** 保存被拒，错误指向 `harness.provider` 并给出可选替代；`config.json` 逐字节不变

#### Scenario: 删除被会话命名引用的 provider

- **WHEN** `session_naming.provider = "kimi-work"`、`session_naming.model` 已设置，用户删除
  `kimi-work` 并选择「跟随当前 provider」
- **THEN** `session_naming.provider` 与 `session_naming.model` 两个键都被删除；保存成功后
  自动化节会话命名行的两个选择器回到「跟随当前 provider」/「生效模型」，那一行说明显示当前
  provider 的生效模型

#### Scenario: 删除被图片命名引用的 provider 并指定替代

- **WHEN** `attachment_naming.provider = "kimi-work"`，用户删除它并选择 `local-lab`
- **THEN** `attachment_naming.provider` 被写为 `local-lab`；`attachment_naming.model` 被删除；
  自动化节显示 `local-lab` 的目标与 vision 资格（不合格时显示「会跳过」）

#### Scenario: 删除最后一个被命名引用的 provider

- **WHEN** 只有一个 provider，两个命名目标都显式指向它，用户删除它
- **THEN** 面板要求确认「删除后将没有命名目标」；保存后 provider 条目、`harness.provider`、
  两个命名目标的 `provider` 与 `model` 键都被删除；文件里没有悬空 id

#### Scenario: 映射里还有 mock 仍算「最后一个 provider」

- **WHEN** 映射里只剩一个普通 provider 与保留的 `mock` 条目，用户删除这个普通 provider
- **THEN** 面板按「最后一个 provider」处理：提示发送会被挡下，并要求命名目标改为跟随；
  保存成功，`harness.provider` 被删除；`mock` 条目原样保留；MUST NOT 把 `mock` 当作替代目标

#### Scenario: 被删 provider 有未保存修改

- **WHEN** 用户改了 `kimi-work` 的 Key 但没有保存，随后删除该 provider
- **THEN** 删除确认显示「该 provider 有未保存的修改，删除会一并丢弃」；确认后草稿里的修改
  一并丢弃；取消则保留草稿

#### Scenario: 软引用只提示不阻断

- **WHEN** 一个 cron 任务的 `model` 覆盖为 `k3-256k`，用户删除提供该模型的 provider
- **THEN** 删除可以完成；面板给一条提示「该任务的模型覆盖会在下次运行时按当前 provider 重新
  校验」；`config.json` 里该任务的条目不被改写

#### Scenario: 删除被审查模型引用的 provider

- **WHEN** `harness.review.provider = "kimi-work"`、`harness.review.model = "k3-256k"`，用户删除 `kimi-work` 并选择 `local-lab`
- **THEN** `harness.review.provider` 被写为 `local-lab`，`harness.review.model` 被删除；自动化节审查模型区显示 `local-lab` 的生效模型；`settings_update` 仍不能写这两个键

### Requirement: 模型接入的编辑面

模型接入 SHALL 按 provider 呈现各自独立的表单。每个 provider 的基础区 SHALL 含 API Key、
模型清单与 Base URL；高级区 SHALL 含预设（只读）与 Wire 方言，默认折叠、可展开；危险区
SHALL 提供删除该 provider（规则见上一条）。

API Key 字段 SHALL 是掩码输入：已配置的值 MUST NOT 回显到输入框，MUST NOT 以可复制文本出现
在面板里；字段旁 SHALL 显示「已配置 · 末 4 位」或「未配置」，并提供「替换」与「清除」两个
动作。完整 API Key MUST NOT 经设置面快照返回前端；末 4 位是唯一允许的提示。字段下方 SHALL
常驻一句「明文存储在 config.json，任何能读该文件的人都能读到它」——该说明 MUST NOT 只放在
placeholder 里。

模型清单 SHALL 逐行编辑五个字段：`id`（文本）、`effort`、`vision`、`json_object`（布尔）与 `window`
（整数 tokens）；行 SHALL 可添加与删除。装载时未声明 `effort` / `vision` / `window` 的行 SHALL
在界面上标出「未声明」，并说明保存后按默认（`false` / `false` / 131072）显式写入——这是显式
归一化，MUST NOT 静默改写。装载期会被丢弃的坏行 SHALL 仍然可见并带原因，MUST NOT 从编辑面
消失（否则一次保存就会静默清掉文件里的坏项）。

`json_object` 缺省不告警，非布尔值保留模型并提示。复选框默认不选中，不支持的协议禁用并解释原因。
能力声明与审查模型选择相互独立，修改复选框 MUST NOT 改写 `harness.review`。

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
  五项显式声明；`harness.provider` 指向 `kimi-work`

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

#### Scenario: 只为选中的模型声明 JSON 对象输出

- **WHEN** 用户勾选一个模型的 JSON 输出能力，保存并重新打开设置
- **THEN** 只有该模型选中，同名模型在其他 provider 下不受影响，审查目标没有变化

### Requirement: 设置写通道

设置面板 SHALL 使用窄接口读写，MUST NOT 复用「前端取整份配置 → 改 → 整份写回」的形态。

读 SHALL 为一份只含设置面的快照，至少区分：provider 条目（id / 预设 / 可用状态 / 引用面）、
键缺席（跟随默认）与键显式存在、raw 文件值与装载后的生效值（`wire_api` 的 raw SHALL 是文件里
的原 JSON 值，生效方言另给 `effective.wire_api`）、API Key 的「已配置」状态（不含完整值）、
当前使用项、两个命名目标的解析结果、审查目标的解析结果（raw 覆盖、provider 与 model 选项、解析后的 provider 与模型、是否跟随当前、悬空回落、该模型的 JSON 对象输出声明与当前协议是否支持）、`harness.web_access.enabled` / `.approval` 的 raw 与生效值、
Web Invalid 诊断及实际 provider 状态、`harness.web_access.origin_deny` 中规范 `web_fetch(origin)` 列表、
文件状态（缺失 / 可解析 / 不可解析）。快照 SHALL 在顶层携带 `revision`：所有非 Invalid 快照都有
（文件缺失把文件视为空对象、按同一 revision 算法计算，首次接入也能填 `base_revision`），
Invalid 时为空、保存禁用。快照 SHALL 同时下发前端需要的默认值与能力矩阵（预设的官方 Base URL /
支持的 Wire 档 / 是否要求 Key / 缺省 Wire、`window` 上下限、id 字符集与保留 id、Web approval 枚举），
前端 MUST NOT 复制这些常量或取值区间。

写 SHALL 为一次强类型 patch：字段类型在 IPC 边界由 Rust 结构定义，未知字段 SHALL 被拒绝；
patch SHALL 只携带本次改动的字段，MUST NOT 携带整份配置。patch SHALL 支持三类 provider 编辑：
添加（id + 预设）、更新（Key / 模型清单 / Base URL / Wire 方言）、删除（含替代目标与命名
目标重定向）；`harness.provider` SHALL 可作为同一笔 patch 的一部分设置或删除。patch SHALL 另
支持两个命名目标的 `provider` / `model` 覆盖键（写入或删键）：删 provider 键 = 跟随当前、
删 model 键 = 用目标 provider 的生效模型；写入的 provider SHALL 是合法、非 `mock`、未被装载期
忽略的条目，写入的 model SHALL 在目标 provider 的清单内；换 provider SHALL 清除该组 model
覆盖（同一笔里显式写入的 model 按新目标校验）。开关关闭 MUST NOT 使 patch 删除或清空这两个
键。patch SHALL 另支持审查目标的 `harness.review.provider` / `harness.review.model` 覆盖键（写入或删键），
口径与命名目标相同：删 provider 键 = 跟随当前、删 model 键 = 用目标 provider 的生效模型；写入的
provider SHALL 是合法、非 `mock`、未被装载期忽略的条目，写入的 model SHALL 在目标 provider 的清单内；
换 provider SHALL 清除 `harness.review.model` 覆盖（同一笔里显式写入的 model 按新目标校验）。审查目标
没有开关，任何 patch 都 MUST NOT 删除或清空这两个键。同一笔 patch 中，添加项的 id MUST NOT 等于本笔删除项的 id（id 复用 SHALL 拆成两次保存，
MUST NOT 依赖处理顺序）。patch SHALL 支持 `harness.web_access.enabled` 与 `.approval` 的写入 /
删键（删键分别回到 true / allow_all），并支持 `add_origin` / `remove_origin` / `clear_origins`
操作既有 `harness.web_access.origin_deny` 中规范 `web_fetch(origin)`；origin 操作 MUST NOT 改其它配置、
命令规则或未知 / 非规范规则，`web_access.origin_deny` 错形状 MUST NOT 被静默重置为空。`clear_origins=true` MUST NOT
与 `add_origin` / `remove_origin` 同 patch；同一规范 origin MUST NOT 同时 add / remove，是否相同 SHALL
在 origin 规范化后判定，仅大小写、默认 port、path 等字面差异不构成不同 origin。不同 origin 的 add /
remove 可以同 patch。两类冲突 SHALL 返回 `settings_patch_invalid`，文件逐字节不变且 revision 不推进，
MUST NOT 依赖 add / remove / clear 的处理顺序。校验 SHALL 以 Rust 的装载期校验为唯一来源；前端 MUST NOT
在 TypeScript 里复制窗口区间、枚举表、id 规则或互斥关系，只做输入整形（数字输入、trim、按能力矩阵
置灰选项）。

保存 SHALL 在配置写锁内完成「严格读文件 → 校验 revision → 应用 patch（添加 / 更新 / 删除 /
重定向 / active / 命名目标 / 开关 / Web 两键 / origin deny）→ 以装载同一路径重新解析并校验 →
原子写」这一整段，MUST NOT 出现 check-then-write 窗口。文件缺失按空对象处理；文件不是合法 JSON、
或结构解析在装载期会触发整文件回落时，保存 SHALL 被拒绝（面板只读并给出解析错误位置），
MUST NOT 在不可 round-trip 的文件上写入。Web 访问 writer SHALL 支持 origin deny 的新增、精确删除与定向清空；
`clear_origins` 只清规范 `web_fetch(origin)`，不得把整个 `origin_deny` 数组清空。

保存 SHALL 满足**非回归**判据：把 patch 合并到当前 raw JSON 后，以装载同一路径解析并校验；
**任何**与 patch 改动路径相交的阻断级诊断 SHALL 拒绝整笔保存（不看 baseline 是否已有同一条；
`window: 0 → 10000001` 这类「非法换另一种非法」同样拒绝），文件逐字节不变，错误回填到具体
字段。baseline 只豁免**未改路径**上的既有诊断：未改路径的坏值不阻塞本次改动。已有
`web_access_config_invalid` 时，显式写入合法 Web 值 SHALL 可作为修复保存；非法 Web patch SHALL
拒绝且文件不变。阻断级词表 SHALL 由 Rust 单一维护，MUST NOT 由前端判定。

patch SHALL 携带设置面 revision（覆盖 provider 条目、`harness.provider`、四个自动化开关与
两个命名目标的 provider / model 键、审查目标的 provider / model 键、`harness.web_access.enabled` / `.approval`，以及
`harness.web_access.origin_deny`；不覆盖由模型 chip 写回的 `providers.<id>.model`）；锁内现读的
revision 不一致时 SHALL 返回 `settings_revision_conflict`，文件逐字节不变，由用户选择重新载入或
以本页为准。以本页为准 SHALL 在当前文件上重新应用同一 patch，MUST NOT 用打开时的旧快照整份覆盖。

设置保存改变已有 provider 的有效 Base URL 或 Wire 方言时，MUST 清除该 provider 各模型的 JSON 输出声明，提示保存后重新核实并勾选。等价地址和无关编辑 MUST NOT 清除声明。

模型清单整表保存时，提交项 SHALL 按 `id` 与当前 raw 清单匹配，并保留该项上除
`id` / `effort` / `vision` / `json_object` / `window` 之外的未知子键；`id` 被重命名时 SHALL 视为新条目
（旧键不跟随）。provider 条目里不在 patch 路径上的未知键、以及文件里其他节的未知键 SHALL
原样保留。装载期被忽略的非法 provider 条目 MUST NOT 因其他条目的保存而被删除或改写。

保存成功 SHALL 返回最新快照；面板 SHALL 以返回值重建草稿基线，MUST NOT 以本地推测值充当
已保存状态。保存成功 MUST NOT 被表述为「已生效」：面板 SHALL 按每个字段的生效时机提示
（provider 条目 / 当前使用项 / 自动压缩 / 子代理 / Web 两键与 origin deny = 下一回合；
会话命名开关 = 下一次评估触发点，结果异步落盘；图片命名开关 = 关→开需重启、开→关立即；
两个命名目标 = 下一次评估触发点 / 下一次粘贴）。MUST NOT 写「每轮生成」或「下一轮必定生效」。

保存请求进行中，面板 SHALL 禁用全部编辑控件（输入 / 选择 / 开关 / 命名目标选择 / 模型行增删 /
添加 provider / 删除 / 设为当前使用 / 逐项恢复默认 / 页级还原 / 底栏「取消」），MUST NOT 允许请求期间的编辑被返回
快照覆盖；保存完成（成功或进入需修正）后 SHALL 解锁。

#### Scenario: 矛盾的 origin 组合不依赖处理顺序

- **WHEN** 同一 patch 携带 `clear_origins=true` 与 `add_origin` 或 `remove_origin`，或同时 add / remove
  同一 origin（包括仅在 canonicalization 后才相同的非规范字面输入）
- **THEN** 保存返回「需要修正」与 `settings_patch_invalid`；`config.json` 逐字节不变，revision 不推进；
  MUST NOT 按 add / remove / clear 的某种私有顺序产生结果

#### Scenario: 不同 origin 可在同一 patch 添加与移除

- **WHEN** 同一 patch 以可规范化的非规范字面输入 add 一个 origin、remove 另一个 origin
- **THEN** 保存成功，add 按规范 origin 去重追加，remove 精确删除对应规范 origin deny；`origin_deny` 里的其它项与
  非规范规则保持原样，revision 正常推进

#### Scenario: 越界窗口被拒绝且文件不变

- **WHEN** 把某模型的 `window` 改为 `0`（或大于 10,000,000）并保存
- **THEN** 保存返回「需要修正」；`window` 控件标 `aria-invalid` 并显示原因；`config.json`
  逐字节不变；修正为合法值后保存成功

#### Scenario: 非法换另一种非法也被拒绝

- **WHEN** 文件里某项 `window` 已是 `0`，用户把同一项改为 `10000001` 并保存
- **THEN** 保存被拒、文件逐字节不变；MUST NOT 因为「baseline 已有同一条诊断」而放行

#### Scenario: 非法改合法可以保存

- **WHEN** 文件里某项 `window` 已是 `0`，用户把同一项改为 `262144` 并保存
- **THEN** 保存成功，该键被写为合法值

#### Scenario: 未改路径的既有非法项不阻塞无关开关

- **WHEN** provider A 已有一个越界 `window`，用户只切换 provider B 的某个自动化开关并保存
- **THEN** 保存成功；provider A 的坏值原样留在文件里（不被本次 patch 触碰）

#### Scenario: 文件缺失也能首次保存

- **WHEN** `config.json` 不存在，打开设置面板、添加一个 provider（合成 Key + 合法模型）并保存
- **THEN** 快照带一个按空对象计算的 revision；保存成功并创建文件；MUST NOT 因「没有 revision」
  而无法保存

#### Scenario: raw wire_api 与生效值分开

- **WHEN** 文件里某 provider 的 `wire_api` 是闭集合外的字符串（如 `"chat"`）
- **THEN** 快照的 raw 值仍是 `"chat"`，生效方言为该预设的缺省值并在面板上标注；保存该字段后
  文件被写为选中值

#### Scenario: 未知字段被拒绝

- **WHEN** patch 里出现设置面结构未定义的字段（模拟前端 bug）
- **THEN** 命令拒绝该 patch，文件不变；MUST NOT 静默忽略未知字段

#### Scenario: 外部修改触发冲突

- **WHEN** 面板打开后，用另一个编辑器改了 `providers.kimi-work.models`，再在面板里保存一个
  自动化开关
- **THEN** 保存返回冲突、文件不动；面板显示「配置文件已在外部修改」并给「重新载入」与
  「仍然保存」两个动作；选「重新载入」后显示外部值

#### Scenario: 未知子键不被旧版 UI 洗掉

- **WHEN** 文件里某模型项除四个已知字段外还有一个未知键，用户只改了同一项的 `window` 并保存
- **THEN** 保存后该未知键仍在原项上（按 `id` 匹配保留）；provider 条目上的未知键同样保留

#### Scenario: 添加、删除与重定向在同一笔里原子完成

- **WHEN** 用户删除当前使用的 `kimi-work`，同时添加 `kimi-personal` 并选择它作为替代目标，
  再把会话命名改为跟随当前，然后保存
- **THEN** 整笔保存成功：旧条目删除、新条目写入、`harness.provider` 指向新条目、
  `session_naming.provider` 键删除；中途任何一项校验失败时文件逐字节不变（不出现只删了旧
  条目或只切了 active 的半状态）

#### Scenario: 半配置被阻断

- **WHEN** 给某 provider 填入 Key、但模型清单为空，点保存
- **THEN** 保存被拒，错误指向该 provider 并给两条出路（添加至少一个模型 / 清除 Key）；
  文件不变

#### Scenario: 文件不可解析时只读

- **WHEN** `config.json` 含一个类型错误导致整文件回落（如 `"font_size": "15"`），打开设置面板
- **THEN** 面板显示解析错误与文件路径，保存禁用、字段只读；点击保存不会写入任何内容

#### Scenario: 并发保存只有一笔落地

- **WHEN** 两个保存请求以同一个 revision 并发到达
- **THEN** 只有一笔写入成功，另一笔返回冲突；文件不出现丢键或半合并

#### Scenario: 保存中编辑控件禁用

- **WHEN** 点击保存、请求尚未返回
- **THEN** 全部输入 / 选择 / 开关 / 命名目标选择 / 模型行增删 / 添加 / 删除 / 设为当前使用 /
  页级还原 / provider 切换均为禁用或只读，「取消」（关闭）也禁用；保存完成后解锁；MUST NOT 出现「请求期间的编辑被
  返回快照覆盖」或「仍有未落盘修改却显示已保存」

#### Scenario: Web 与 origin 并发 revision 冲突不覆盖

- **WHEN** 两个设置快照取同一 revision，A 修改 `web_access.approval`，B 新增 / 删除 / 清空 origin，
  两笔 `settings_apply` 以该 revision 并发到达
- **THEN** 只有一笔成功，另一笔返回 `settings_revision_conflict`；revision 已推进，失败方文件逐字节
  不变，不出现 approval 被旧快照覆盖、deny 半合并或清空非目标规则；以本页为准只在当前文件重应用 patch

#### Scenario: deny 单项删除与定向清空保留其它规则

- **WHEN** `web_access.origin_deny` 含两个规范 `web_fetch(origin)` 与未知 / 非规范项，
  用户先 `remove_origin` 再 `clear_origins`
第一次只删目标 origin，第二次只清剩余规范 Fetch origin；`origin_deny` 里的其它项与未知 / 非规范项
  原样保留，成功快照带新 revision

#### Scenario: 非法 Web 配置合法修复与非法 patch 拒绝

- **WHEN** 文件已有 `web_access_config_invalid` 及 provider / origin deny，用户先提交非法 approval，
  再改为合法 `ask` 保存
- **THEN** 非法 patch 被拒且文件不变；合法修复成功且只改 Web 键，provider 与 origin deny 保留，
  不得变成 enabled=true / allow_all 或清空 deny

#### Scenario: 地址改变不带走旧能力

- **WHEN** 原模型已经声明 JSON 输出能力，用户保存不同的有效服务地址或协议
- **THEN** 旧声明在同笔保存中失效，未识别字段保留；仅增加地址末尾斜杠则保留声明

#### Scenario: 审查目标写入与删键

- **WHEN** 用户在审查模型区把目标 provider 选为 `local-lab`、目标模型选为 `m1` 并保存；随后改回「跟随当前 provider」并保存
- **THEN** 第一次保存后 `harness.review.provider` 写为 `local-lab`、`harness.review.model` 写为 `m1`；第二次保存后两个键都被删除；`settings_update` 写这两个键仍整笔拒绝

### Requirement: 设置面的校验与警告呈现

字段级错误 SHALL 回填到具体控件：控件 SHALL 标 `aria-invalid="true"`，并通过
`aria-errormessage`（或等价的 `aria-describedby`）关联错误文本；保存失败后焦点 SHALL 落到
第一个错误控件。错误文本 SHALL 来自后端诊断，MUST NOT 由前端按控件自行编造；其上屏文本 SHALL
由前端按后端 `code` 从文案表渲染（`ERROR_COPY`，字段错误面经 `FIELD_ERROR_COPY` 改道），
MUST NOT 直出后端格式化的人话 message。

面板 SHALL 展示**设置面范围内**的配置诊断（provider 条目非法、模型清单为空、当前模型不在
清单、命名目标失效、Wire 档回落等），每条 SHALL 以可读形式同时展示**键路径**（如
`harness.providers.kimi-work.model`）与消息；范围外的 warning（主题、编辑器、vault 等）
MUST NOT 倒进本面板。命名目标失效的两类后果 MUST NOT 混写：会话命名回落该 provider 的生效
模型并给 warning；图片命名跳过、保留暂存名、不换模型。整文件回落或文件不可解析时，面板顶部
SHALL 显示横幅并给出文件路径与解析错误位置；该横幅优先级高于字段级提示。横幅的**上屏文本**
SHALL 按 `SettingsFileState::Invalid.code` 从文案表渲染（与诊断同口径，取值口仍是
`ERROR_COPY` + `errorText`）：`message` 是诊断日志内容与未知 `code` 的兜底，MUST NOT 在
`code` 已知时上屏；行号 SHALL 作为结构化读数给出，MUST NOT 内插 os / parser 内部错误串。
`code` 的取值与装载期诊断同源（`config_read_failed` / `config_invalid_json` /
`config_invalid_structure`）；顶层非对象与字段类型不符同归 `config_invalid_structure`。

诊断的**上屏文本** SHALL 与字段错误同口径：由前端按 `ConfigDiagnostic.code` 从文案表渲染，
MUST NOT 直出后端 message；键路径 SHALL 与文案分列呈现（诊断行上路径独立，文案不内插路径、
配置值与内部错误串）。模型行的装载期 notes SHALL 以同一键路径
（`harness.providers.<id>.models[<i>]` 及其后代）从设置快照的诊断里取回 `code` 后渲染；
取不齐（条数对不上）或未知 `code` 时 SHALL 回落后端 message（MUST NOT 显示空白、裸 code 或
把别的行的诊断串进来）。诊断信封不携带参数通道，其模板 MUST NOT 带占位。

保存状态（没有未保存的修改 / 有未保存的修改 / 保存中 / 已保存 / 需要修正 / 外部冲突）
SHALL 以可见文本呈现，并进入 `role="status"` 的 polite live region 供辅助技术宣告；
MUST NOT 只用颜色或图标表达。

#### Scenario: 重复模型 id 回填到行

- **WHEN** 某个 provider 的模型清单里两行使用同一个 `id` 并保存
- **THEN** **两行**的 id 控件都标 `aria-invalid="true"` 并各带重复原因，焦点落到第一行；
  状态行显示「需要修正」，文件不变

#### Scenario: provider 条目诊断挂在条目上

- **WHEN** 文件里某 provider 的 `preset` 非法而被装载期忽略
- **THEN** 列表中该行显示「装载期已忽略」与键路径 + 原因（原因为文案表里该 `code` 的措辞，
  不是后端中文 message）；其他 provider 的诊断不串到这一行；面板不显示主题 / 编辑器等范围外
  warning

#### Scenario: 诊断与模型行 notes 按 code 上屏

- **WHEN** 在 `en` 界面下打开设置面板，快照里带有 provider 级诊断与模型行的装载期 notes
- **THEN** 诊断行与模型行 notes 都是英文（取对应 `code` 的 English 列），MUST NOT 出现后端
  中文 message；`zh` 界面下同一现场取中文列，两档是两份文案

#### Scenario: 未知诊断 code 安全回落

- **WHEN** 快照里的诊断带有本版本文案表未登记的 `code`
- **THEN** 该行回落显示后端 message（MUST NOT 显示空白、裸 code 或别的 code 的文案），
  同屏其它诊断照常本地化

#### Scenario: 配置文件状态横幅按 code 上屏

- **WHEN** 在 `en` 界面下打开设置面板，快照的 `file` 是 `invalid`（读取失败 / JSON 非法 /
  顶层非对象或结构不符），`message` 带 os / parser 内部串
- **THEN** 横幅标题与正文都取对应 `code` 的 English 列（`zh` 取中文列），MUST NOT 出现后端
  中文 message 或内部错误串；JSON 非法时行号仍以结构化读数给出；读取失败与结构不符不给行号

#### Scenario: 未知文件状态 code 安全回落

- **WHEN** 快照的 `file` 带有本版本文案表未登记的 `code`
- **THEN** 横幅正文回落显示后端 message（MUST NOT 显示空白、裸 code 或别的 code 的文案），
  标题、路径与只读态照常

#### Scenario: 保存状态可被辅助技术读到

- **WHEN** 保存成功
- **THEN** 状态行文本变为「已保存」，且该文本位于 `role="status"` 的 polite live region 内

### Requirement: 自动化开关与命名目标

设置面板 SHALL 提供四个自动化开关，逐项显示：名称、一句行为说明、生效时机、敏感性（费用 /
内容出域），以及当前值是否来自默认（键缺席）还是显式设置。默认值 SHALL 为开。

四个开关 SHALL 属于**全局** `harness` 配置域，不属于任何 provider；面板 MUST NOT 按 provider
分组或复制这些开关，provider 的添加 / 删除 / 切换 MUST NOT 改变它们的值、顺序或归属。

| 开关 | 配置键 | 生效时机 | 敏感性 |
|---|---|---|---|
| 自动压缩 | `harness.auto_compact` | 下一回合 | 费用（多一次压缩调用） |
| 会话命名 | `harness.session_naming.enabled` | 下一次评估触发点；在途结果在落盘前复核开关，关掉即丢弃 | 内容出域 + 费用（一次便宜档调用） |
| 图片命名 | `harness.attachment_naming.enabled` | 关→开需重启；开→关立即 | 图片与前后文出域 + 费用（一次视觉调用） |
| 子代理 | `harness.subagents.enabled` | 下一回合 | 费用（子代理调用独立计费） |

面板 SHALL 显示两个命名调用的**解析后目标**：provider id + 模型 id、目标是否来自「跟随当前
provider」还是显式覆盖、以及是否可执行（会话命名 = 模型非空；图片命名 = 模型声明
`vision: true`）。目标 SHALL 在 provider 增删 / 切换后重算。目标解析规则 SHALL 与
`harness` 的「配置节 [harness]」条一致；本面板 MUST NOT 另立一套解析或在前端重算模型清单。

**命名调用的目标 SHALL 内联在各自的开关行里，并且可编辑。** 每个命名开关行 SHALL 提供两个
选择控件：目标 provider 与目标模型；默认分别是「跟随当前 provider」与「目标 provider 的生效
模型」。默认值 SHALL 以**删键**表达（`harness.session_naming.provider` / `.model` 与
`harness.attachment_naming.provider` / `.model` 缺省），MUST NOT 把当前 provider 的 id 快照
进配置。

- provider 选择的选项 SHALL 是合法、非 `mock`、未被装载期忽略的 provider（规范顺序，当前使用
  项带标记）；当前值悬空（文件里指向不存在的 id）时 SHALL 保留该原始值并标注「不存在，已
  回落」，MUST NOT 静默改写。
- 模型选择的选项 SHALL 只来自目标 provider 的 `models` 清单；图片命名的每个选项 SHALL 标出
  `vision` 资格（声明 `vision: true` / 未声明）。MUST NOT 提供清单外的模型作为可选值，也
  MUST NOT 另建「命名可用模型」清单。
- 文件里已有、但不在目标清单的覆盖模型：会话命名 SHALL **回落**目标 provider 的生效模型并在
  那一行写明回落；图片命名 SHALL 原样保留该值、按 `vision` 资格跳过。两类后果 MUST NOT 混写，
  会话命名 MUST NOT 显示成「无模型 / 会跳过」。
- 改变目标 provider 时，该组的 `model` 覆盖 SHALL 被清除（它属于旧 provider 的清单）；同一笔
  保存里显式选择的模型 SHALL 按新目标的清单校验。
- 面板 SHALL 在选择旁只显示**一行**实际生效说明：解析后的 provider / 模型、跟随当前还是指定
  目标（含悬空回落）、生效时机；图片命名另含 vision 资格与跳过后果。该行的每一条分支（含
  跳过 / 回落）MUST 同时含来源与生效时机。MUST NOT 再渲染独立的
  命名目标摘要框、表格或第二块读数——同一读数只允许一处。
- 目标改变 SHALL 只改草稿，点「保存」才写入；生效时机 = 下一次评估触发点（会话命名）/
  下一次粘贴（图片命名）。

**关闭功能时 SHALL 禁用目标控件，但保留选择与配置**：两个选择控件置灰、不可编辑，当前值与
草稿 MUST NOT 被清空或改成「跟随」，`config.json` 里的两个键 MUST NOT 被删除；那一行说明
SHALL 写明「已关闭：不发起命名调用；选择保留，重新开启后按此目标执行」。重新开启后 SHALL
仍是原目标。

每次触发 SHALL 只向解析出的**一个**目标发起**一次**调用，MUST NOT 对每个 provider 各调用
一次，MUST NOT 按 provider 复制命名结果。每组目标 SHALL 只有一份全局键；provider 的增删 /
切换 MUST NOT 复制目标控件或生成按 provider 命名的复本，只 SHALL 刷新选项与该行说明。

**会话命名的节奏文案** SHALL 与 change `add-session-auto-naming` 的「会话自动命名」条一致
（本条只约束呈现，不重新定义行为），至少写出：首轮正常完成后生成；此后每 5 轮重估；话题漂移
可提前但任两次评估至少间隔 3 轮；初始生成失败后在满足 3 轮间隔的下一个正常完成轮重试（已有
标题时失败不立即重试，按自然节奏再来）；同一逻辑会话同时最多一个调用在途（触发点跳过、
不排队）；结果在后台异步计算、会话仅在空闲时落盘。MUST NOT 写成「每轮生成」，MUST NOT 承诺
「下一轮必定生效」。

**图片命名的资格与触发** SHALL 与 change `add-semantic-image-naming` 的「图片语义命名与异步
重命名」条一致：每次粘贴新图异步触发一次（串行队列，同一文件至多一个任务）；目标模型必须在
目标 provider 的 `models` 清单内且声明 `vision: true`；不满足时 SHALL 跳过命名、保留暂存名、
不发起请求、不弹失败 toast，MUST NOT 换用清单里的其它模型。面板 SHALL 在模型选项与那一行
说明里写出资格与「跳过」后果，MUST NOT 表述为「一定改名」。

图片命名开关的方向不对称 SHALL 在行内写明（「关闭立即生效；重新开启需重启应用」），
MUST NOT 只给一个笼统的「需重启」标记。两个命名目标的失效诊断 SHALL 在自动化节内可见并带
键路径。两类失效的后果 MUST NOT 混写：会话命名回落该 provider 的生效模型（并 warning），
图片命名跳过、保留暂存名（不换模型）。

每个开关 SHALL 在键显式存在时提供「恢复默认」（删键），MUST NOT 在键缺席时显示该动作；
键缺席时 SHALL 显示「默认」徽标。命名目标选择器的默认值由「跟随当前 provider」/「生效模型」
两个选项表达（选中即删键），MUST NOT 另设「恢复默认」按钮。

#### Scenario: 关闭自动压缩立即落盘

- **WHEN** 关闭「自动压缩」并保存
- **THEN** `config.json` 的 `harness.auto_compact` 被写为 `false`；下一回合起不再自动压缩；
  再点「恢复默认」保存后该键被删除

#### Scenario: 图片命名的重启不对称

- **WHEN** 把「图片命名」从关切到开并保存
- **THEN** 状态行提示「重启后生效」；把同一开关从开切到关并保存时提示立即生效、不要求重启

#### Scenario: 会话命名的节奏文案不承诺每轮

- **WHEN** 打开自动化节
- **THEN** 会话命名行说明首轮生成、5 轮周期、漂移提前与最少 3 轮间隔、失败重试、单飞行与
  异步落盘；文案 MUST NOT 出现「每轮生成」或「下一轮必定生效」这类承诺

#### Scenario: 命名目标内联跟随当前 provider

- **WHEN** 当前使用 `kimi-work`，两个命名目标都没有显式覆盖
- **THEN** 会话命名与图片命名两行各自显示两个选择（provider =「跟随当前 provider（默认）」、
  模型 =「生效模型（默认：<模型>）」）与一行「实际：kimi-work / <模型> · 跟随当前 provider ·
  <时机>」；页面其他地方没有第二块目标说明；说明一次触发只发一次调用，`deepseek` 不会被
  同时调用

#### Scenario: 命名目标内联可编辑并显示资格

- **WHEN** 在图片命名行把目标 provider 选为 `local-lab`，再选一个未声明 `vision: true` 的模型
- **THEN** 模型选项只列 `local-lab` 的模型、每项标明 vision 资格；那一行说明写
  「实际：local-lab / <模型> · 指定目标 · 未声明 vision → 粘贴图片不会改名，保留暂存名 ·
  下一次粘贴生效」；保存后
  `harness.attachment_naming.provider` 写为 `local-lab`；MUST NOT 改选清单里的其它模型

#### Scenario: 切换目标 provider 清除旧模型覆盖

- **WHEN** `session_naming.provider = "kimi-work"`、`session_naming.model = "k3-128k"`，用户把
  该行 provider 改为 `deepseek`
- **THEN** 模型选择重置为「生效模型（默认：ds-chat）」；保存后 `session_naming.provider` 为
  `deepseek`、`session_naming.model` 键被删除；同一笔里再显式选 `ds-chat` 时按 `deepseek` 的
  清单校验（选 `k3-128k` 被拒）

#### Scenario: 会话命名的覆盖模型不在目标清单时回落

- **WHEN** `session_naming.provider = "deepseek"`、`session_naming.model = "k3-256k"`（该模型只
  属于另一个 provider）
- **THEN** 行内说明显示 `deepseek` 与它的生效模型 `ds-chat`，并写「覆盖模型 k3-256k 不在清单，
  已回落生效模型 · 下一次评估触发点生效」；模型选择器保留原值并标「不在清单，已回落生效
  模型」；MUST NOT 显示「会跳过」或「无模型」

#### Scenario: 关闭命名只禁用、不清空

- **WHEN** 会话命名的目标设为 `deepseek` / `ds-chat`，用户关闭会话命名开关
- **THEN** 两个选择控件变为禁用，值仍是 `deepseek` / `ds-chat`；那一行说明写「已关闭：不发起
  命名调用；选择保留…」；保存后 `config.json` 里两个键均未被删除；重新开启后选择不变

#### Scenario: provider 增删后目标重算

- **WHEN** 删除命名目标显式指向的 provider 并按删除保护改为「跟随当前」
- **THEN** 自动化节两行的目标与说明立即改为当前 provider 的目标；选择器不再显示旧 id；不出
  现第二组按 provider 命名的复本

#### Scenario: 默认与显式可区分

- **WHEN** `harness.subagents.enabled` 键缺席（默认开），打开自动化节
- **THEN** 该行开关为开，显示「默认」徽标，且 MUST NOT 显示「恢复默认」；用户显式关掉后
  「恢复默认」出现、徽标消失；保存后仍是显式设置；再点「恢复默认」并保存后键被删除、
  徽标重新出现、「恢复默认」再次消失

### Requirement: 网页访问设置

设置面板的自动化节 SHALL 另含独立的「网页访问」网络授权区，不改变四个自动 LLM 开关的数量、顺序或归属。该区 SHALL 提供 `harness.web_access.enabled`（缺省 `true`）、`harness.web_access.approval`（缺省 `allow_all`，可选 `ask`）、`harness.web_access.backend`（缺省 `deepseek`，可选 `tavily`）与选中 Tavily 时的 `harness.web_access.tavily.api_key`。默认 SHALL 注册并直接执行 `web_search` / `web_fetch`；显式 `enabled=false` 才不注册，`approval=ask` 才进入批准闸。设置快照 / patch / revision SHALL 覆盖这四个键，改动 SHALL 经既有 `settings_apply` 原子写通道在下一回合生效，provider 增删 / 切换不重置它们。恢复默认 = 删键，页级还原同样删键且不要求重启；页级还原 MUST NOT 顺带清空 origin deny。关闭只隐藏工具，MUST NOT 删除 provider、Tavily Key、deny 或历史。只有表 / 键缺失才使用上述默认值；整表错形状、enabled 非布尔、approval 非字符串 / 未知枚举、backend 非字符串 / 未知枚举 SHALL 显示 `web_access_config_invalid`，安全读数为 enabled=false / ask，不注册、零请求，provider、origin deny 与其它配置不变。用户以显式合法值修复前 MUST NOT 变成 enabled=true / allow_all。

网页访问区 SHALL 提供后端选择（DeepSeek / Tavily 两项，单选、带缺省徽标），并复用 Web provider 的同一解析口只读显示当前后端的解析状态：DeepSeek 下显示实际 provider id、官方 / 未配置 / 配置歧义 / 自定义 base URL；Tavily 下显示「Key 已配置 / 未配置」两态（Tavily 没有用户自定义 id 或 base URL，MUST NOT 伪造这些状态）。选中 DeepSeek 时 SHALL 提供「前往模型接入」动作并选中对应 provider 表单，未解析出条目时跳回模型接入的 DeepSeek 管理面；选中 Tavily 时该区 SHALL 就地提供 Tavily Key 的编辑（替换 / 清除），不得要求先建一个 LLM provider。该区 MUST NOT 回送或复制完整 API Key（Tavily 与 provider 同口径：只显示已设置 / 未设置 + 提示串）、MUST NOT 显示 endpoint、MUST NOT 复制 provider 配置；后端选择器 MUST NOT 被实现成第二个 LLM provider 条目（不写 `providers` 表、不要求 models / base_url）。

网页访问区 SHALL 列出既有 `harness.web_access.origin_deny` 中规范的 `web_fetch(origin)`，默认空，
并支持新增封禁、单独移除 deny 与「全部清空」。这些操作 SHALL 统一走 `settings_apply` patch 的
`add_origin` / `remove_origin` / `clear_origins`，与 Web 两键共用 snapshot / revision 和同一写锁，
MUST NOT 另建 origin 表、MUST NOT 把 origin 规则复制进 vault 权限策略文件，或误改其它配置 / 非规范项。
清空只清规范 `web_fetch(origin)`；`web_access.origin_deny` 错形状不得被静默重置为空。revision 冲突 SHALL 返回
`settings_revision_conflict` 且文件逐字节不变。移除 / 清空只影响 deny：在默认 `allow_all` 下恢复允许，
在 `ask` 下恢复 Ask，MUST NOT 暗中重置 approval 或重写会话历史。

origin 新增输入框的就地 `Enter` SHALL 经 `src/ime-keys.ts` 的共享 IME 准入（合同
`docs/specs/text-input-faces.md` 的 T4），MUST NOT 在设置面板里另写一份 `isComposing` 判断。
组合期与 IME 确认拍（`compositionend` 后确认窗内的无修饰 Enter）的 `Enter` MUST NOT 调用
`addOrigin`、MUST NOT 把草稿标记为脏、MUST NOT 被本层 `preventDefault`；输入串与面板状态 SHALL
保留。非组合期、确认窗外的无修饰 `Enter` SHALL 照常新增（与点击「添加」等价），并
`preventDefault`。

默认 Allow SHALL NOT 被表述为网页可以修改授权。该区与工具结果 SHALL 持续显示 query / URL、provider、所选后端的计费口径、Lumir 预检 + 所选后端双路外发与 untrusted 提示；只有 `approval=ask` 时才显示批准卡，其依据 SHALL 为独立 `WebAccessPolicy{approval:"ask"}`，不得复用档位或审查依据。Web 专用持久 allow / 免问动作 MUST NOT 作为本区状态生成，origin 例外只来自上述 `web_access.origin_deny` 规则。

#### Scenario: 默认启用与全局关闭

- **WHEN** `harness.web_access.enabled` 与 `.approval` 均缺省，随后用户显式关闭 Web
- **THEN** 缺省为 `enabled=true, approval=allow_all`，两件工具注册并直接执行；关闭后的下一回合
  不注册、幻觉调用 `tool_unknown` 且零网络请求，provider / origin deny / 历史保持不动

#### Scenario: 切换 Ask 不改变硬边界

- **WHEN** 用户把 approval 从缺省 `allow_all` 改为 `ask`，随后再恢复默认
- **THEN** Ask 时批准预览显示完整 query / URL、provider、双路外发与费用；恢复默认删除该键并回到
  直接执行。两种策略都继续执行 no_proxy、URL / DNS / redirect、预算、密钥与重试校验

#### Scenario: 非法配置可见且 fail closed

- **WHEN** 文件已有 provider 与 origin deny，随后出现 `enabled:"yes"`、`approval:"always"` 或整表为字符串
- **THEN** 网页访问区显示 `web_access_config_invalid`，安全读数为 enabled=false / ask，不注册、零请求；
  provider 与 deny 不变，不得静默改为 enabled=true / allow_all；显式合法值修复后才恢复注册

#### Scenario: provider 只读显示并跳回模型接入

- **WHEN** `backend=deepseek` 解析出实际 provider id，用户点击「前往模型接入」
- **THEN** 模型接入选中同一条目，网页访问区不显示或复制 Key / endpoint；解析状态与工具执行使用同一结果

#### Scenario: origin deny 单独移除与全部清空

- **WHEN** `web_access.origin_deny` 含两个 `web_fetch(origin)` 规则，用户先移除一个 origin，
  随后清空剩余 origin
- **THEN** 两次都经设置写通道精确删除目标 origin deny，其它项不变；默认 `allow_all` 下恢复允许，
  `ask` 下恢复 Ask，approval 不被暗改，且不产生第二份 origin 状态

#### Scenario: 默认无批准卡但审计完整

- **WHEN** approval 缺省为 `allow_all`，模型连续搜索并抓取多个 origin
- **THEN** 不出现逐次批准卡，跨 origin 经完整硬校验与 deny 判定后直接执行；工具行 / 结果仍保留
  完整 query / URL、provider、费用与 `trust:"untrusted"`，设置区不会把该行为描述为网页可改授权

#### Scenario: 组合期与确认拍 Enter 不新增 origin

- **WHEN** origin 输入框处于输入法组合期，或在 `compositionend` 后的确认窗内送达无修饰 Enter
- **THEN** 草稿不新增 origin、不被标记为脏、不产生 `settings_apply`；输入串逐字保留、
  `defaultPrevented` 为 `false`

#### Scenario: 普通 Enter 仍新增 origin

- **WHEN** 没有组合、也不在确认窗内，用户在 origin 输入框按 Enter
- **THEN** 草稿新增该 origin 并标记为脏，与点击「添加」等价；该 keydown 的 `defaultPrevented`
  为 `true`

#### Scenario: 切到 Tavily 只要求 Tavily Key

- **WHEN** 用户在网页访问区把后端从 DeepSeek 切到 Tavily，填入 Tavily Key 并保存；配置里没有任何 DeepSeek 条目
- **THEN** 下一回合 `web_search` / `web_fetch` 可用且只向 Tavily 发请求；网页访问区显示 Tavily「Key 已配置」，不出现「前往模型接入」要求，也不产生新的 LLM provider 条目；清除 Key 后显示未配置、工具调用返回 `web_provider_unconfigured` 且零请求

#### Scenario: 后端选择不进 provider 表、不重置既有键

- **WHEN** 用户把后端切到 Tavily、再切回 DeepSeek，期间已有 origin deny 与 `approval=ask`
- **THEN** `providers` 表字节不变；origin deny、`enabled`、`approval` 与两侧 Key 均保留；两次切换都不要求重启，下一回合按新后端解析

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

### Requirement: 保存被挡与保存失败的指引

保存被后端拒绝（需要修正）时，面板 SHALL 在正文区顶部显示**汇总横幅**，逐条列出本次所有错误：每条 SHALL 含字段显示名与原因文本（原因取文案表，不直出后端 message）；点击某条 SHALL 把对应控件滚入视野并聚焦。汇总横幅 SHALL 在正文滚动容器内粘顶（`position: sticky; top: 0`），用户滚动时保持可见。底栏状态 SHALL 为错误态（`data-tone="error"`，文本「需要修正（N 项）」），并 SHALL 提供「转到第一处」动作，点击后把第一处错误控件滚入视野并聚焦。N SHALL 等于汇总横幅的条目数。

保存因调用失败而未写入（写盘失败、通道错误；区别于后端「需要修正」）时，面板 SHALL 在正文区顶部显示说明横幅（粘顶）、底栏状态 SHALL 转为错误态并显示「保存失败」文案（MUST NOT 仍显示「有未保存的修改」），并 SHALL 提供「转到说明」动作。草稿 SHALL 保持不变，文件 SHALL 逐字节不变。

底栏动作与汇总横幅 SHALL 对键盘可达，焦点顺序与视觉顺序一致。

#### Scenario: 被挡时汇总每一处错误并可跳转

- **WHEN** 保存被后端拒绝，错误涉及两个字段，其中一个在当前视野之外
- **THEN** 顶部汇总横幅列出两条（字段显示名加原因），底栏显示「需要修正（2 项）」；点击视野之外那一条后，对应控件滚入视野并获得焦点

#### Scenario: 底栏给出「转到第一处」

- **WHEN** 保存被挡后，用户把正文滚到最下方并点击底栏的「转到第一处」
- **THEN** 第一个错误控件滚入视野并获得焦点

#### Scenario: 写盘失败在视野内可见

- **WHEN** 用户把正文滚到页面下半部后保存，保存调用抛错
- **THEN** 底栏状态为错误态「保存失败」且带「转到说明」动作；说明横幅粘在正文区顶部，不因滚动而移出视野；草稿未丢，`config.json` 逐字节不变

### Requirement: 模型的设置工具

系统 SHALL 提供 `settings_read` 与 `settings_update` 两件工具，只在交互发送路径注册，cron 运行与子代理 MUST NOT 获得。`settings_read` 返回生效值与文件值，密钥只回末 4 位。`settings_update` SHALL 复用设置写通道（同一把锁、同一校验源），每次调用弹批准卡逐条展示「键：旧值 → 新值」，用户拒绝则文件逐字节不变；只接受白名单内的键；成功回执 SHALL 写明各键的生效时机（需重启的写明需重启）。

#### Scenario: 调字号经批准生效

- **WHEN** 用户请求把字号调到 18
- **THEN** 模型调用 `settings_update` 写 `editor.font_size = 18`，批准卡显示 `15 → 18`，批准后文件只改该键，回执说明生效时机

#### Scenario: 白名单外的键被拒

- **WHEN** `settings_update` 收到 `last_vault` 或 `cron.tasks`
- **THEN** 整笔拒绝，文件不变

### Requirement: 受保护配置的拒绝与说明

系统 SHALL 维护唯一一张受保护配置表（键模式、理由、手工修改入口），首批包含 `harness.review.*`、`harness.web_access.approval`、`harness.subagents.enabled`、各 provider 的 `api_key`、`harness.web_access.tavily.api_key` 与 providers 结构增删。`settings_update` 命中任一键 MUST 整笔拒绝并返回 `settings_key_protected`，回执携带理由与入口原文；模型 MUST 在回复中原样转达，MUST NOT 改用手编文件等手段绕过。`lumir` skill 的受保护配置节 SHALL 由同一张表生成。设置面板的强类型审查目标字段不属于 `settings_update` 的写入形态；面板写入 MUST NOT 使 `settings_update` 获得写 `harness.review.*` 的能力。

#### Scenario: 请求换审查模型

- **WHEN** 用户请求把审查模型换成另一个模型
- **THEN** `settings_update` 返回 `settings_key_protected`，模型原样转达理由「审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。」和入口「设置面板自动化节的审查模型区，或手编 config.json 的 harness.review.provider / harness.review.model」，配置文件不变

### Requirement: 审查模型的选择区

设置面板的自动化节 SHALL 另含独立的「审查模型」区，位于两个命名目标之后、网页访问之前；它不改变四个自动化开关的数量、顺序与归属，MUST NOT 新增顶层分区（面板保持单页三节）。

该区 SHALL 提供两个可编辑的选择控件：目标 provider 与目标模型。默认分别是「跟随当前 provider」与「目标 provider 的生效模型」，默认值 SHALL 以删键表达（`harness.review.provider` / `harness.review.model` 缺省），MUST NOT 把当前 provider 的 id 快照进配置。

- provider 选项 SHALL 是合法、非 `mock`、未被装载期忽略的 provider（规范顺序，当前使用项带标记）；当前值悬空时 SHALL 保留原始值并标注「不存在，已回落」，MUST NOT 静默改写。
- 模型选项 SHALL 只来自目标 provider 的 `models` 清单，每项 SHALL 标出该模型的 JSON 对象输出声明；MUST NOT 提供清单外的模型，也 MUST NOT 另建可用模型表。
- 文件里已有、但不在目标清单的覆盖模型 SHALL 原样保留并标注「不在清单，已回落生效模型」，与命名目标同口径。
- 改变目标 provider 时，`harness.review.model` 覆盖 SHALL 在草稿里被清除。

该区 SHALL 在选择旁只显示一行实际生效说明：解析后的 provider 与模型、跟随当前还是指定目标（含悬空回落）、该模型是否声明 JSON 对象输出以及当前协议是否支持、生效时机（下一次审查）。该行 SHALL 写明「AI 不能修改审查模型」。MUST NOT 再渲染独立的审查目标摘要框或第二块读数。

目标改变 SHALL 只改草稿，点「保存」才写入。设置面快照与 patch 的口径见「设置写通道」条；删除被审查目标引用的 provider 的保护见「provider 删除的保护与替代目标」条；`settings_update` 对 `harness.review.*` 的拒绝见「受保护配置的拒绝与说明」条。

#### Scenario: 默认跟随当前 provider

- **WHEN** `harness.review` 两键缺省，当前使用 `kimi-work`
- **THEN** 审查模型区显示 provider =「跟随当前 provider（默认）」、模型 =「生效模型（默认：<模型>）」，一行说明写「实际：kimi-work / <模型> · 跟随当前 provider · <JSON 能力读数> · 下一次审查生效 · AI 不能修改审查模型」

#### Scenario: 指定目标并标出 JSON 能力

- **WHEN** 用户把目标 provider 选为 `local-lab`，再选一个未声明 `json_object` 的模型
- **THEN** 模型选项只列 `local-lab` 的模型并标出各自的 JSON 对象输出声明；说明行写「实际：local-lab / <模型> · 指定目标 · 未声明 JSON 对象输出 · 下一次审查生效」；保存后 `harness.review.provider` 写为 `local-lab`

#### Scenario: 切换目标 provider 清除旧模型覆盖

- **WHEN** `harness.review.provider = "kimi-work"`、`harness.review.model = "k3-128k"`，用户把 provider 改为 `deepseek`
- **THEN** 模型选择重置为「生效模型（默认：<模型>）」；保存后 `harness.review.model` 键被删除

#### Scenario: 悬空目标保留并标注

- **WHEN** `harness.review.provider` 指向一个已不存在的 provider id
- **THEN** provider 选择器保留该原始值并标注「不存在，已回落」；说明行写实际回落的会话当前 provider 与其生效模型；保存其它键 MUST NOT 静默改写这两个键
