# settings 增量规格

> 起草注记（非规格正文）：本 change 把 `generic` 预设的用户可见标签改名后，在两个展示面之间分了口径——
> 列表行可见标签用短标签 D1155，行 `aria-label` 与添加 / 编辑 / 只读面用完整标签 D725（Alex 2026-12-09
> 追加裁定「1」）。design.md D1 是决策记录，本条是**现行规格**：整块复制 living spec 的「provider 的增删改
> 与稳定 id」再改（openspec-workflow「MODIFIED 是整块替换」条）。

## MODIFIED Requirements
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
