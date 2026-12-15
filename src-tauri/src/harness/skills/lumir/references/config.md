# Lumir 配置键表

config.json 的全部键（真源：config-reference §1）。点开头的键（如 .preset）属于上一行的 provider 条目。「AI 可改」列：settings_update 是否接受（受保护 / 仅手工的键必须由用户在设置面板或 config.json 里改）。当前生效值以 settings_read 为准，不要凭下表的默认值断言用户的配置。

| 键 | 类型 | 默认 | 取值范围 | 生效时机 | AI 可改 |
|---|---|---|---|---|---|
| `version` | number | `1` | 当前 schema 版本 `1`；更高值 → 一条 warning + 按 v1 解释 | 启动装载读一次；写回时按写入纪律补齐 | 仅手工 |
| `last_vault` | string \| null | `null` | vault 绝对路径 | 启动时由 `restore_last_vault` 恢复；每次打开 vault 成功后回写 | 仅手工 |
| `keys` | 对象：键位 → 命令 id（字符串）\| `null`（解绑） | `{}` | 键位非空且不含空白（含空白即多段 chord，本版不支持）；命令 id 非空字符串 | 启动装载读一次，覆盖到位后重挂键位分发器 | AI 可改 |
| `log.level` | string 枚举 | `"info"` | `"info"` \| `"off"` | 启动装载读一次 | AI 可改 |
| `editor.mode` | string 枚举 | `"md"` | `"md"` \| `"code"` | 启动装载读一次；只对没有文件上下文的文档（空态 / 新建）生效——打开文件一律按扩展名裁决 | AI 可改 |
| `editor.line_wrap` | boolean | `true` | `true` / `false` | 启动装载读一次（改配置需重启）；运行期由 `view.toggle-line-wrap`（前台是 md 会话时）瞬态翻转，不回写 | AI 可改 |
| `editor.code_block_wrap` | boolean | `false` | `true` / `false` | 启动装载读一次（改配置需重启）；运行期由 `view.toggle-code-block-wrap` 瞬态翻转，不回写 | AI 可改 |
| `editor.code_mode_line_wrap` | boolean | `false` | `true` / `false` | 启动装载读一次（改配置需重启）；运行期由 `view.toggle-line-wrap`（前台是 code 会话时）瞬态翻转，不回写 | AI 可改 |
| `editor.auto_indent` | boolean | `true` | `true` / `false` | 启动装载读一次（改配置需重启）；无运行期开关 | AI 可改 |
| `editor.font_family` | string \| null | `null`（沿用基线 `--font-sans`） | 任意 CSS `font-family` 值；空串 / 纯空白判为笔误 → 回落 `null` + warning | 启动装载读一次（本能力不做热重载，改字体需重启） | AI 可改 |
| `editor.mono_font_family` | string \| null | `null`（沿用基线 `--font-mono`） | 同 `font_family` | 同上 | AI 可改 |
| `editor.font_size` | number | `15` | 闭区间 `[12, 32]`，区间外回落 `15` + warning | 启动装载读一次；运行期由三条 `view.text-scale-*` 命令步进，不回写 | AI 可改 |
| `ui.theme` | string 枚举 | `"light"` | `"light"` \| `"dark"` \| `"eink"` | 启动装载施加一次（写 `documentElement.dataset.theme`）；运行期由 `view.theme-cycle` / modeline 主题钮切换，切换即回写本键 | AI 可改 |
| `ui.content_width` | number | `760` | 闭区间 `[760, 1200]`，区间外回落 `760` + warning | 启动时装配一次；运行期由设置“阅读”或 modeline“栏宽”原生滑块实时预览，松手回写本键一次；pane 容量钳制不回写 | AI 可改 |
| `ui.sidebar_width` | number | `236` | 闭区间 `[180, 480]`，区间外回落 `236` + warning | 启动时装配一次；运行期由左栏分隔条拖拽推进，松手回写本键；窗口过窄时的「按窗口四成再钳」是显示口径（前端做、不落盘） | AI 可改 |
| `ui.line_numbers` | string 枚举 | `"off"` | `"on"` \| `"off"`，档外回落 `"off"` + warning | 启动装载施加一次（写 `documentElement.dataset.lineNumbers`，md 与只读 code 共用）；运行期由 `view.toggle-line-numbers`（⌘⇧N）/ modeline 行号钮切换，切换即回写本键 | AI 可改 |
| `ui.language` | string 枚举 | `"en"` | `"en"` \| `"zh"`，档外回落 `"en"` + warning | 启动装载施加一次（写 `documentElement.lang`，文档与预览装饰按它取值）；运行期由 `view.language-cycle` / modeline 语言钮切换，切换即回写本键 | AI 可改 |
| `vault.rule_files` | string 数组 | `[".gitignore", ".git/info/exclude"]` | 每项是vault 相对路径（非空、非绝对路径、不含 `..`）；文件不存在静默跳过 | vault 装载时读一次；改动下次装载生效 | AI 可改 |
| `vault.ignore` | 对象：名字 → `"hidden"` \| `"lazy"` | 14 名（见下） | 键是单个名字：不含 `/`、不是 `.` / `..`、不含 `* ? [ ] ! # \`、首尾无空白；值是闭集合 `"hidden"` / `"lazy"` | vault 装载时读一次；改动下次装载生效 | AI 可改 |
| `providers.<id>` | 对象 | 无（映射项本身可选） | `<id>` 须匹配 `^[a-z0-9][a-z0-9_-]{0,31}$`；`mock` 是验收专用保留 id | `config.rs` 的 `provider_id_valid` / `RESERVED_PROVIDER_ID` | 仅手工 |
| `.preset` | string 枚举 | 缺键按 `generic` 处理 + warning | `kimi` \| `deepseek` \| `anthropic` \| `generic` \| `mock`；闭集合外 / 非字符串 ⇒ 丢该条目 + warning；`mock` 预设只允许 id 为 `mock` | — | — |
| `.api_key` | string | `""` | `kimi` / `deepseek` / `anthropic` 空白 = 未配置；`generic` 可空（不发 `Authorization` / `x-api-key` 头）；mock 不经过 HTTP | — | — |
| `.models` | 数组 | `[]` | 逐项模型声明，元素 schema 见 harness spec 的「模型清单声明」条；坏项只丢自己，非数组 ⇒ 丢该条目 + warning | — | — |
| `.model` | string | 缺省 = 清单首项 | 生效模型。不在 `.models` 内时保留该值、窗口按 131072 保守估算、effort / vision 按不支持 + warning；空串按缺省处理 | `model_specs` / `context_window` | — |
| `.base_url` | string | 预设官方地址 | 覆盖预设地址；`generic` 没有官方地址，填了 Key 或模型却没写它 ⇒ 装载 warning、`configured = false` | — | — |
| `.wire_api` | string 枚举 | 随预设（见下表） | `responses` \| `chat_completions` \| `anthropic_messages`；该预设不支持的档位回落缺省 + warning | — | — |
| `.prompt_cache` | string 枚举 | `auto`（可选键，不写即缺省；只在 `config.json` 手写，设置面板不提供控件，保存时原样保留） | `auto` \| `off`；仅 `anthropic_messages` 方言消费。`auto` = 请求带顶层 `cache_control:{"type":"ephemeral"}`，`off` = 不带。`anthropic` 预设恒 `auto`（写 `off` 回落 + warning）；非该方言写它 ⇒… | — | — |
| `.max_tokens` | 整数 | `32000`（可选键，同上只手写） | `1..=128000`；仅 `anthropic_messages` 方言消费（该协议每个请求必带 `max_tokens`，思考 tokens 计入它）。越界 / 非整数 ⇒ 缺省 + warning；非该方言写它 ⇒ 忽略 + warning | — | — |
| `.fixture` | string | 无 | 仅 `mock` 预设消费（fixture 脚本路径）；其余预设该键无效 | — | — |
| `kimi` | `https://api.moonshot.cn/v1` | 是 | `responses` | 两档（`responses` / `chat_completions`） | 仅手工 |
| `deepseek` | `https://api.deepseek.com` | 是 | `responses` | 仅 `responses`（chat 档 v1 未实现） | 仅手工 |
| `anthropic` | `https://api.anthropic.com`（端点 `{base_url}/v1/messages`，Base URL 不含 `/v1`） | 是 | `anthropic_messages` | 仅 `anthropic_messages` | 仅手工 |
| `generic` | 无（须自填 `base_url`） | 否 | `chat_completions` | 三档（含 `anthropic_messages`，如 MiniMax 的 Anthropic 兼容端点） | 仅手工 |
| `mock` | 无 | 否 | `responses`（不消费 wire） | 仅 `responses` | 仅手工 |
| `harness.attachment_naming.enabled` | boolean | `true` | `true` / `false` | 关 → 开：需重启（前端投递闸取启动装载值，关着时前端根本不投递任务）；开 → 关：立即生效（后端命令每次调用现场 `config::load`，读到 `false` 即跳过）。方向不对称是隐私面的有意取舍——关是更严的方向 | AI 可改 |
| `harness.attachment_naming.provider` | string \| null | `null` | `providers` 表内的任意 provider id（须非 `mock`）；`null` = 会话当前 provider | 后端每次命名现场读一次 ⇒ 改动下一次粘贴即生效；id 不在映射内（含条目被装载期忽略）⇒ 装载期回落 `null` + 人话 warning | AI 可改 |
| `harness.attachment_naming.model` | string \| null | `null` | 非空字符串，且必须是选定 provider 的 `harness.providers.<id>.models` 清单内声明 `vision: true` 的 id；`null` = 该 provider 的生效模型 | 同上（下一次粘贴生效）；运行期切 provider 后，发起命名时按当时选定的 provider 重新核对 | AI 可改 |
| `harness.session_naming.enabled` | boolean | `true` | `true` / `false` | 每次轮完成点触发判定时读一次；结果落盘前重读，在途期间关掉即丢弃（不写记录、不改标题） | AI 可改 |
| `harness.session_naming.provider` | string \| null | `null` | `providers` 表内的任意 provider id（须非 `mock`）；`null` = 会话当前 provider | 每次评估取配置快照 ⇒ 改动下一次评估生效；id 不在映射内（含条目被装载期忽略）⇒ 装载期回落 `null` + 人话 warning | AI 可改 |
| `harness.session_naming.model` | string \| null | `null` | 非空字符串，且须在选定 provider 的 `harness.providers.<id>.models` 清单内声明；`null` = 该 provider 的生效模型 | 同上 | AI 可改 |
| `cron.tasks` | 数组（每项为对象） | `[]` | 见下表；`[]` = 守护空转、零报错 | 启动装载读一次；运行期只经显式注册通道重载（agent 工具写完配置后投工作项，见 §1.8.1）；不监听文件——手改本文件不单独触发重读，其内容最迟在下一次启动或下一次注册通道重载时被吸收 | 仅手工 |
| `id` | string | 必填 | 非空、不含空白 | 丢该项 + warning；重复 id 保留首项、丢后项 + warning | 仅手工 |
| `vault` | string | 必填 | 绝对路径 | 丢该项 + warning（路径是否存在不在装载期判定：装载期 stat 会拖慢启动，且外置盘可能后挂载） | 仅手工 |
| `at` | string | 必填 | `HH:MM`（`00:00`–`23:59`，两位时分） | 丢该项 + warning | 仅手工 |
| `days` | string 数组 | 全周（七项） | `mon` / `tue` / `wed` / `thu` / `fri` / `sat` / `sun` 的非空数组 | 含非法值 / 空数组 / 非数组 → 丢该项 + warning | 仅手工 |
| `prompt` | string | 必填 | trim 后非空 | 缺失 / 空白 / 非字符串 → 丢该项 + warning（没有载荷的任务无从运行） | 仅手工 |
| `delivery` | string 枚举 | `"notify-then-run"` | `"notify-then-run"` \| `"run-then-notify"` \| `"silent-run"` | 闭集合外取值 → 保留任务、回落缺省 + warning（向「不花 token」的保守方向回落） | 仅手工 |
| `session` | string 枚举 | `"new"` | `"new"` \| `"dedicated"` | 闭集合外取值 → 保留任务、回落 `new` + warning | 仅手工 |
| `model` | string | 缺席 | 非空字符串 | 形状非法 → 只丢该键、保留任务 + warning；运行期未在 `[harness].providers.<provider>.models` 声明 → 本次回落 provider 默认模型 + `config_warning`，任务不丢 | 仅手工 |
| `harness.subagents.enabled` | boolean | `true` | `true` / `false` | 每次发送时由命令入口重读配置（中枢每回合同步）⇒ 改动下一个回合生效，不需要重启：`false` 时 `task` 工具不注册、面板任务区不出现，定义与内建 `explore` 保留（关掉可随时打开，不需要删定义） | 受保护（只能手工改） |
| `harness.subagents.max_turns` | number | `20` | 闭区间 `[1, 64]` | 同上；既是定义未写 `max_turns` 时的缺省预算，也是定义值的上限（冲突取小） | AI 可改 |
| `harness.subagents.max_tokens` | number | `200000` | 闭区间 `[1, 10000000]` | 同上（token 闸） | AI 可改 |
| `harness.subagents.timeout_secs` | number | `300` | 闭区间 `[1, 3600]` | 同上（时间闸；批准等待顺延，不计入） | AI 可改 |
| `harness.subagents.max_subruns_per_turn` | number | `8` | 闭区间 `[1, 64]` | 同上；父回合委派段数上限（前台 + 后台；只计实际执行的段，被拒调用不占额度） | AI 可改 |
| `harness.subagents.max_concurrent` | number | `4` | 闭区间 `[1, 16]` | 同上；会话级同时运行的子运行数上限，也是 provider 请求闸的许可数（`+1` 给父往返）——并发不是预算，不参与任何定义夹取 | AI 可改 |
| `harness.web_access.enabled` | boolean | `true` | `true` / `false` | 每次发送时由命令入口重读配置 ⇒ 改动下一个回合生效；`false` 时 `web_search` / `web_fetch` 不注册（模型幻觉调用回送 `tool_unknown`），不删除 provider、origin deny 或会话历史 | AI 可改 |
| `harness.web_access.approval` | string 枚举 | `"allow_all"` | `"allow_all"` \| `"ask"` | 同上；`allow_all` 默认直接执行，`ask` 才进入批准闸。判定顺序恒为 deny > 既有硬层 > 本键，deny 永远优先；本键不参与 allow 规则或会话缓存授权 | 受保护（只能手工改） |
| `harness.web_access.backend` | string 枚举 | `"deepseek"` | `"deepseek"` \| `"tavily"` | 同上；键缺席 = `deepseek`（现行为，不告警）。`deepseek` 只从 `providers` 的 DeepSeek 条目解析，Tavily Key 不参与；`tavily` 只要求非空 `tavily.api_key`，不读取任何 DeepSeek 条目，缺 Key 时 `web_provider_un… | AI 可改 |
| `harness.web_access.tavily.api_key` | string | 空串 = 未配置 | 任意字符串 | 同上；明文存储（配置即数据）。只进入 `Authorization: Bearer`，不进 URL / body / 日志 / panel / JSONL / wire / 错误；设置面只回 `set\|unset + hint` | 受保护（只能手工改） |
| `harness.review.provider` | string \| null | `null` | `providers` 表内的任意 provider id；`null` = 会话当前 provider | 每次审查取配置快照 ⇒ 改动下一次审查生效；id 不在映射内（含条目被装载期忽略）⇒ 装载期回落 `null` + 人话 warning | 受保护（只能手工改） |
| `harness.review.model` | string \| null | `null` | 非空字符串，且须在选定 provider 的 `harness.providers.<id>.models` 清单内声明；`null` = 该 provider 的生效模型 | 同上 | 受保护（只能手工改） |

## 受保护配置

下列键不让 AI 修改：settings_update 命中即整笔拒绝，回执携带理由与入口。用户要求改它们时，把理由和手工入口原样告诉用户。

- `harness.review`：审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。 入口：设置面板的审查分区，或手编 config.json 的 harness.review。
- `harness.review.**`：审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。 入口：设置面板的审查分区，或手编 config.json 的 harness.review。
- `harness.web_access.approval`：这个开关约束的是 AI 自己，由 AI 来改它，等于 AI 给自己松绑。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.approval。
- `harness.subagents.enabled`：这个开关约束的是 AI 自己，由 AI 来改它，等于 AI 给自己松绑。 入口：设置面板的自动化分区，或手编 config.json 的 harness.subagents.enabled。
- `harness.providers.*.api_key`：密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers.<id>.api_key。
- `harness.web_access.tavily`：密钥只由用户输入，不经过 AI。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.tavily.api_key。
- `harness.web_access.tavily.**`：密钥只由用户输入，不经过 AI。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.tavily.api_key。
- `harness.providers`：provider 的增删牵涉密钥与服务地址，密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers。
- `harness.providers.*`：provider 的增删牵涉密钥与服务地址，密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers。
