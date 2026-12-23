## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: 受保护配置的拒绝与说明

系统 SHALL 维护唯一一张受保护配置表（键模式、理由、手工修改入口），首批包含 `harness.review.*`、`harness.web_access.approval`、`harness.subagents.enabled`、各 provider 的 `api_key`、`harness.web_access.tavily.api_key` 与 providers 结构增删。`settings_update` 命中任一键 MUST 整笔拒绝并返回 `settings_key_protected`，回执携带理由与入口原文；模型 MUST 在回复中原样转达，MUST NOT 改用手编文件等手段绕过。`lumir` skill 的受保护配置节 SHALL 由同一张表生成。设置面板的强类型审查目标字段不属于 `settings_update` 的写入形态；面板写入 MUST NOT 使 `settings_update` 获得写 `harness.review.*` 的能力。

#### Scenario: 请求换审查模型

- **WHEN** 用户请求把审查模型换成另一个模型
- **THEN** `settings_update` 返回 `settings_key_protected`，模型原样转达理由「审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。」和入口「设置面板自动化节的审查模型区，或手编 config.json 的 harness.review.provider / harness.review.model」，配置文件不变
