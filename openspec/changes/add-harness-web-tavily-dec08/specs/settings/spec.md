# settings 增量规格（change add-harness-web-tavily-dec08）

> 起草注记（非规格正文）：MODIFIED 块按当前 living spec 整块复制再改，避免归档时整块替换造成
> 静默丢段（口径见 docs/process/openspec-workflow.md）。Tavily 的 API 形状与计费事实来自本轮抓取的
> 官方文档，链接见「Web 后端选择与 Tavily 适配」条。

## MODIFIED Requirements

### Requirement: 网页访问设置

设置面板的自动化节 SHALL 另含独立的「网页访问」网络授权区，不改变四个自动 LLM 开关的数量、顺序或归属。该区 SHALL 提供 `harness.web_access.enabled`（缺省 `true`）、`harness.web_access.approval`（缺省 `allow_all`，可选 `ask`）、`harness.web_access.backend`（缺省 `deepseek`，可选 `tavily`）与选中 Tavily 时的 `harness.web_access.tavily.api_key`。默认 SHALL 注册并直接执行 `web_search` / `web_fetch`；显式 `enabled=false` 才不注册，`approval=ask` 才进入批准闸。设置快照 / patch / revision SHALL 覆盖这四个键，改动 SHALL 经既有 `settings_apply` 原子写通道在下一回合生效，provider 增删 / 切换不重置它们。恢复默认 = 删键，页级还原同样删键且不要求重启；页级还原 MUST NOT 顺带清空 origin deny。关闭只隐藏工具，MUST NOT 删除 provider、Tavily Key、deny 或历史。只有表 / 键缺失才使用上述默认值；整表错形状、enabled 非布尔、approval 非字符串 / 未知枚举、backend 非字符串 / 未知枚举 SHALL 显示 `web_access_config_invalid`，安全读数为 enabled=false / ask，不注册、零请求，provider、origin deny 与其它配置不变。用户以显式合法值修复前 MUST NOT 变成 enabled=true / allow_all。

网页访问区 SHALL 提供后端选择（DeepSeek / Tavily 两项，单选、带缺省徽标），并复用 Web provider 的同一解析口只读显示当前后端的解析状态：DeepSeek 下显示实际 provider id、官方 / 未配置 / 配置歧义 / 自定义 base URL；Tavily 下显示「Key 已配置 / 未配置」两态（Tavily 没有用户自定义 id 或 base URL，MUST NOT 伪造这些状态）。选中 DeepSeek 时 SHALL 提供「前往模型接入」动作并选中对应 provider 表单，未解析出条目时跳回模型接入的 DeepSeek 管理面；选中 Tavily 时该区 SHALL 就地提供 Tavily Key 的编辑（替换 / 清除），不得要求先建一个 LLM provider。该区 MUST NOT 回送或复制完整 API Key（Tavily 与 provider 同口径：只显示已设置 / 未设置 + 提示串）、MUST NOT 显示 endpoint、MUST NOT 复制 provider 配置；后端选择器 MUST NOT 被实现成第二个 LLM provider 条目（不写 `providers` 表、不要求 models / base_url）。

网页访问区 SHALL 列出既有 `harness.permissions.deny` 中规范的 `web_fetch(origin)`，默认空，
并支持新增封禁、单独移除 deny 与「全部清空」。这些操作 SHALL 统一走 `settings_apply` patch 的
`add_origin` / `remove_origin` / `clear_origins`，与 Web 两键共用 snapshot / revision 和同一写锁，
MUST NOT 另建 origin 表、复制规则到 `web_access` 或误改 allow / 其它 deny / 非规范规则。
清空只清规范 `web_fetch(origin)`；权限表错形状不得被静默重置为空。revision 冲突 SHALL 返回
`settings_revision_conflict` 且文件逐字节不变。移除 / 清空只影响 deny：在默认 `allow_all` 下恢复允许，
在 `ask` 下恢复 Ask，MUST NOT 暗中重置 approval 或重写会话历史。

origin 新增输入框的就地 `Enter` SHALL 经 `src/ime-keys.ts` 的共享 IME 准入（合同
`docs/specs/text-input-faces.md` 的 T4），MUST NOT 在设置面板里另写一份 `isComposing` 判断。
组合期与 IME 确认拍（`compositionend` 后确认窗内的无修饰 Enter）的 `Enter` MUST NOT 调用
`addOrigin`、MUST NOT 把草稿标记为脏、MUST NOT 被本层 `preventDefault`；输入串与面板状态 SHALL
保留。非组合期、确认窗外的无修饰 `Enter` SHALL 照常新增（与点击「添加」等价），并
`preventDefault`。

默认 Allow SHALL NOT 被表述为网页可以修改授权。该区与工具结果 SHALL 持续显示 query / URL、provider、所选后端的计费口径、Lumir 预检 + 所选后端双路外发与 untrusted 提示；只有 `approval=ask` 时才显示批准卡，其依据 SHALL 为独立 `WebAccessPolicy{approval:"ask"}`，不得复用 `ModeDefault` 或 full_access 档释义。Web 专用持久 allow / 免问动作 MUST NOT 作为本区状态生成，origin 例外只来自上述 deny 规则。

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

- **WHEN** 权限 deny 含两个 `web_fetch(origin)` 规则及其它工具规则，用户先移除一个 origin，
  随后清空剩余 origin
- **THEN** 两次都经既有权限写通道精确删除目标 deny，其它规则不变；默认 `allow_all` 下恢复允许，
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
