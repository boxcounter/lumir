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
当前使用项、两个命名目标的解析结果、`harness.web_access.enabled` / `.approval` 的 raw 与生效值、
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
键。同一笔 patch 中，添加项的 id MUST NOT 等于本笔删除项的 id（id 复用 SHALL 拆成两次保存，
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
两个命名目标的 provider / model 键、`harness.web_access.enabled` / `.approval`，以及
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

### Requirement: 受保护配置的拒绝与说明

系统 SHALL 维护唯一一张受保护配置表（键模式、理由、手工修改入口），首批包含 `harness.review.*`、`harness.web_access.approval`、`harness.subagents.enabled`、各 provider 的 `api_key`、`harness.web_access.tavily.api_key` 与 providers 结构增删。`settings_update` 命中任一键 MUST 整笔拒绝并返回 `settings_key_protected`，回执携带理由与入口原文；模型 MUST 在回复中原样转达，MUST NOT 改用手编文件等手段绕过。`lumir` skill 的受保护配置节 SHALL 由同一张表生成。

#### Scenario: 请求换审查模型

- **WHEN** 用户请求把审查模型换成另一个模型
- **THEN** `settings_update` 返回 `settings_key_protected`，模型原样转达理由「审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。」和入口「手编 config.json 的 harness.review.provider / harness.review.model」，配置文件不变
