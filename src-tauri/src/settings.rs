//! 设置面的读写通道（change add-model-automation-settings-oct24 tasks §3 / design §5–§9）。
//!
//! 两个入口：
//! - [`snapshot_at`]：只含设置面的读快照——raw 文件值与装载后的生效值分开、顶层 `revision`、
//!   Key 只回末 4 位、引用面布尔、命名目标的解析读数、文件状态与能力矩阵；
//! - [`apply_at`]：一次强类型 patch，在 [`config::update_json_atomic_strict`] 的**同一把锁**
//!   内完成「严格读 → 比对 revision → 应用 Add / Update / Delete / active / automation /
//!   naming → 严格复解析 → 非回归判据 → 引用完整性复核 → 原子写」。
//!
//! 校验的唯一来源是 [`config::validate_value`]（与装载期同一段解析 + 校验）；本模块不复制
//! 窗口区间、枚举表、id 规则或 `configured` 判据——能力矩阵从 [`config`] 的常量与
//! [`ProviderPreset`] 的方法派生（REVIEW.md『同一语义两处真源』条）。
//!
//! **未知字段**：patch 的所有结构都按白名单走一遍（[`parse_patch`]），出现未定义字段即整笔
//! 拒绝（`settings_unknown_field`）；`deny_unknown_fields` 只作为第二道防线（serde 对
//! 内部标签枚举的变体不执行它，白名单是真正生效的那一道）。
//!
//! **Blocked 时文件逐字节不变**：patch 只改 `value` 的克隆，只有全部校验通过才把候选值交回
//! [`config::update_json_atomic_strict`]；Blocked / Conflict 走 `Ok(None)`——「不写」是闭包的
//! 返回值，不靠抛内部错误来中止写。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::Path;
use ts_rs::TS;

use crate::commands::CommandError;
use crate::config::{
    self, provider_id_valid, AppConfig, ConfigDiagnostic, DiagnosticSeverity, HarnessConfig,
    HarnessModelSpec, HarnessProviderConfig, ProviderPreset, WireApi, FALLBACK_CONTEXT_WINDOW,
    MODEL_WINDOW_MAX, MODEL_WINDOW_MIN, RESERVED_PROVIDER_ID,
};
use crate::harness::web::config::{
    resolve_web_provider, WebAccessConfig, WebApproval, WebBackend, WebProviderStatus,
};
use crate::harness::web::url::{canonical_web_fetch_origins, Origin};

// ---------------------------------------------------------------------------
// 快照
// ---------------------------------------------------------------------------

/// 配置文件的读取状态（design §5）：`Missing` = 首次接入的主路径（按空对象算 revision）；
/// `Invalid` = JSON 不合法 / 顶层不是对象 / 结构解析会触发整文件回落——此时 `revision` 为
/// `None`、保存禁用，`providers` / `automation` 仍尽力从 raw JSON 读出供只读展示。
///
/// `code` 是装载失败类别的稳定标识（M866），取值与 [`config`] 的 `failed_snapshot` 同源
/// （`config_read_failed` / `config_invalid_json` / `config_invalid_structure`）：同一类失败
/// 在 console 诊断与设置横幅上是同一个 code，前端按它取文案表上屏。`message` 保留为诊断日志
/// 内容与未知 code 的兜底，code 已知时 MUST NOT 上屏（可能含 `os error` / parser 内部串）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum SettingsFileState {
    Missing,
    Valid,
    Invalid {
        code: String,
        message: String,
        line: Option<u32>,
        column: Option<u32>,
    },
}

/// 一个可选字段的 raw 状态（design §5「raw vs 生效」）：`Absent` = 键缺席（跟随默认），
/// `Present` = 文件里显式写了值。字段旁的「默认」徽标与「恢复默认」（删键）都靠它。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum FieldState<T> {
    Absent,
    Present(T),
}

/// 文件里的原 JSON 值（`wire_api` 的 raw 面，design §5）：只给前端显示与标注用，不参与任何
/// 解析。`text` 是字符串原值（非字符串时是 JSON 文本，截断到 200 字符）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct RawJsonValue {
    pub kind: RawJsonKind,
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum RawJsonKind {
    Null,
    Bool,
    Number,
    String,
    Array,
    Object,
}

/// API Key 的可见状态（design §5 / Q3）：完整 Key 永不回传，`Set` 至多带末 4 位。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum ApiKeyState {
    Unset,
    Set { hint: Option<String> },
}

/// provider 的可用状态（design §5 / §11.4 的徽标）。判定顺序固定：
/// `Invalid`（装载期被忽略）→ `MissingApiKey` → `MissingBaseUrl`（generic 无官方地址）→
/// `MissingModels` → `Ok`。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum ProviderStatus {
    Ok,
    MissingApiKey,
    MissingModels,
    MissingBaseUrl,
    Invalid,
}

/// 模型清单的一行 raw 草稿（design §5）：含会被装载期丢弃的坏项——坏项 MUST 在编辑面可见，
/// 否则一次保存就会静默清掉文件里的坏值。`valid = false` 只由「该行会被丢弃」的诊断给出，
/// 判定本身仍在 [`config`] 的校验里（这里只按 code 分类，不重做规则）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ModelDraft {
    pub id: String,
    pub effort: Option<bool>,
    pub vision: Option<bool>,
    pub window: Option<u64>,
    /// 该模型是否声明接受 JSON 输出模式（raw 面，与 `effort` / `vision` 同口径）：`None` =
    /// 键缺席或值不是布尔（装载期按默认关处理）。
    pub json_object: Option<bool>,
    /// false = 该行会被装载期丢弃（`diagnostics` 里有对应的丢弃级诊断）。
    pub valid: bool,
    /// 该行的装载期诊断文案（缺省字段的提示也在这里，如「未声明 effort」）。
    pub diagnostics: Vec<String>,
    /// 保存时按 `id` 原样保留的未知子键（design §6.5）。
    pub unknown_keys: Vec<String>,
}

/// 装载后的读数（design §5 的 `ProviderEffective`）：官方/生效 Base URL、生效方言与有效清单。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ProviderEffective {
    pub official_base_url: Option<String>,
    pub base_url: Option<String>,
    pub wire_api: WireApi,
    pub models: Vec<HarnessModelSpec>,
}

/// 删除保护的引用面（design §5 / §4.2）：三个布尔供删除确认渲染替代目标控件；后端在
/// [`apply_at`] 里**重新计算**，两者不互为真源。`active` 用**生效** active id（含缺省回退），
/// 命名两项只看显式覆盖（`provider` 键等于该 id）——「跟随当前」由删除 active 时的隐式
/// 重算处理，不需要替代目标控件。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ProviderReferences {
    pub active: bool,
    pub session_naming: bool,
    pub attachment_naming: bool,
    pub review: bool,
}

/// 设置面里一个 provider 的完整视图（design §5）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ProviderSettings {
    pub id: String,
    /// 条目预设：装载成功后取生效值；被忽略的条目取文件里能解析到的值。
    /// `None` = 预设非法 / 未知；`status = Invalid` 的条目仍可能带 `Some`（例如 `mock` 预设
    /// 写在非保留 id 上——预设本身合法，但与 id 规则冲突而被整条忽略）。
    pub preset: Option<ProviderPreset>,
    /// 文件里的预设原文（含非法值与缺席的空串），供「装载期已忽略」行显示。
    pub raw_preset: String,
    pub configured: bool,
    pub status: ProviderStatus,
    pub api_key: ApiKeyState,
    pub models: Vec<ModelDraft>,
    /// 生效模型（显式值 → 清单首项 → 空串，由装载期解析）。
    pub model: String,
    pub base_url: FieldState<String>,
    /// raw 原 JSON 值（含闭集合外的字符串）；生效方言在 `effective.wire_api`。
    pub wire_api: FieldState<RawJsonValue>,
    pub effective: ProviderEffective,
    pub references: ProviderReferences,
    /// 设置面不认识的键（保存时原样保留，design §6.5）。
    pub unknown_keys: Vec<String>,
}

/// 一个开关的读数（design §5）：`explicit = false` 表示键缺席、用默认，前端据此显示
/// 「默认」徽标与「恢复默认」。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct AutomationFlag {
    pub value: bool,
    pub explicit: bool,
}

/// 四个自动化开关（全局 `harness.*` 键，不属于任何 provider）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct AutomationSettings {
    pub auto_compact: AutomationFlag,
    pub session_naming: AutomationFlag,
    pub attachment_naming: AutomationFlag,
    pub subagents: AutomationFlag,
}

/// 命名目标 provider 选择器的一项（design §5）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct NamingProviderOption {
    pub id: String,
    pub is_active: bool,
    pub configured: bool,
}

/// 命名目标模型选择器的一项；`is_effective` = 它是该 provider 的生效模型（「生效模型
/// （默认：…）」选项的目标）。图片命名在前端按 `vision` 标资格。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct NamingModelOption {
    pub id: String,
    pub vision: bool,
    pub json_object: bool,
    pub is_effective: bool,
}

/// 解析后的命名目标（design §5 / §10.5 那一行生效说明的数据面）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ResolvedNamingTarget {
    pub provider: Option<String>,
    /// 解析后的模型（空 = 无可用模型 / mock 无模型维度）。
    pub model: String,
    /// 目标是否来自缺省（跟随当前）而非显式覆盖。
    pub follows_active: bool,
    /// raw 覆盖悬空（已回落当前 provider）。
    pub dangling: bool,
    /// 会话命名 = 模型非空；图片命名 = 模型声明 `vision`（mock 档按 fixture 驱动判定）。
    pub eligible: bool,
    /// 不合格的原因码（前端映射文案）：`no_target_provider` / `no_model` / `no_vision` /
    /// `mock_model_override`。
    pub reason: Option<String>,
}

/// 一组命名目标：两个可编辑的覆盖键 + 解析结果 + 两个选择器的选项（design §5 / §10.2）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct NamingTargetState {
    /// raw `harness.<kind>.provider`；`None` = 跟随当前。
    pub override_provider: Option<String>,
    /// raw `harness.<kind>.model`；`None` = 用目标 provider 的生效模型。
    pub override_model: Option<String>,
    pub provider_options: Vec<NamingProviderOption>,
    pub model_options: Vec<NamingModelOption>,
    pub resolved: ResolvedNamingTarget,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct NamingSettings {
    pub session: NamingTargetState,
    pub attachment: NamingTargetState,
}

/// 审查目标的解析结果（change add-reviewer-selector-dec22）：与命名目标同口径（provider 悬空
/// 回落、model 覆盖无效回落生效模型），只是审查没有 enabled 开关、也没有 vision 资格闸；
/// 多出 JSON 输出能力（模型声明 + 当前协议是否支持）两读数。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ResolvedReviewTarget {
    /// 解析后的 provider id；None = 没有目标 provider（无 active、覆盖也无效）。
    pub provider: Option<String>,
    /// 解析后的模型（空 = 无可用模型 / mock 无模型维度）。
    pub model: String,
    /// 目标是否来自缺省（跟随当前）而非显式覆盖。
    pub follows_active: bool,
    /// raw provider 覆盖悬空（已回落当前 provider）。
    pub dangling: bool,
    /// raw model 覆盖被回落（目标 provider 是 mock / 不在其清单）→ 用生效模型，raw 值保留。
    pub model_fallback: bool,
    /// 解析后模型条目的 JSON 对象输出声明值。
    pub json_object: bool,
    /// 目标 provider 生效 wire 是否支持 JSON 输出模式（WireApi::supports_json_object）。
    pub json_supported: bool,
    /// 不合格原因码：no_target_provider / no_model。
    pub reason: Option<String>,
}

/// 审查目标：两个可编辑的覆盖键 + 解析结果 + 两个选择器的选项（与命名目标同形，没有开关）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ReviewTargetState {
    /// raw harness.review.provider；None = 跟随当前。
    pub override_provider: Option<String>,
    /// raw harness.review.model；None = 用目标 provider 的生效模型。
    pub override_model: Option<String>,
    pub provider_options: Vec<NamingProviderOption>,
    pub model_options: Vec<NamingModelOption>,
    pub resolved: ResolvedReviewTarget,
}

/// 一个预设的能力（design §5「capabilities 由后端下发」）：官方 Base URL、支持的 wire、
/// 缺省 wire、是否要求 Key。前端 MUST NOT 复制这些常量。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct PresetCapability {
    pub preset: ProviderPreset,
    pub official_base_url: Option<String>,
    pub supported_wire_apis: Vec<WireApi>,
    pub default_wire_api: WireApi,
    pub requires_api_key: bool,
}

/// 设置面的能力矩阵：预设表、id 正则、保留 id、规范顺序、窗口区间。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SettingsCapabilities {
    pub presets: Vec<PresetCapability>,
    pub provider_id_pattern: String,
    pub reserved_provider_ids: Vec<String>,
    /// 列表展示与 revision 遍历共用的规范顺序（`mock` 在末位，但列表不呈现它）。
    pub provider_order: Vec<ProviderPreset>,
    pub model_window_min: u64,
    pub model_window_max: u64,
    pub web_approval_options: Vec<WebApproval>,
    pub web_backend_options: Vec<WebBackend>,
}

/// 设置面的默认值（键缺席时的生效值；前端显示「默认」与「生效模型（默认：…）」用它）。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SettingsDefaults {
    pub auto_compact: bool,
    pub session_naming_enabled: bool,
    pub attachment_naming_enabled: bool,
    pub subagents_enabled: bool,
    /// 未声明 `window` 时的保守回落值（tokens）。
    pub model_window: u64,
    pub web_access_enabled: bool,
    pub web_access_approval: WebApproval,
    pub web_access_backend: WebBackend,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct WebProviderSettings {
    pub provider: Option<String>,
    pub provider_id: Option<String>,
    pub status: WebProviderStatus,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct WebAccessSettings {
    pub enabled: FieldState<RawJsonValue>,
    pub approval: FieldState<RawJsonValue>,
    pub backend: FieldState<RawJsonValue>,
    /// Tavily Key 只回 set|unset + hint（与 provider Key 同口径，MUST NOT 回完整值）。
    pub tavily_key: ApiKeyState,
    pub effective: WebAccessConfig,
    pub invalid: Option<ConfigDiagnostic>,
    pub provider: WebProviderSettings,
    pub origins: Vec<String>,
}

/// 设置面快照（design §5）：只含设置面的键，不把整份 [`AppConfig`] 交给页面。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SettingsSnapshot {
    pub path: String,
    pub file: SettingsFileState,
    /// 非 Invalid 恒有：Missing 按空对象算；Invalid = None。
    pub revision: Option<String>,
    /// 规范顺序（预设顺序 → id 字典序），`mock` 不出现；装载期被忽略的条目以
    /// `status = Invalid` 出现在末尾。
    pub providers: Vec<ProviderSettings>,
    /// 生效 active id；`None` = 无 provider。
    pub active: Option<String>,
    /// `harness.provider` 键是否显式存在且指向有效条目。
    pub active_explicit: bool,
    pub automation: AutomationSettings,
    pub naming: NamingSettings,
    pub review: ReviewTargetState,
    pub capabilities: SettingsCapabilities,
    pub defaults: SettingsDefaults,
    pub diagnostics: Vec<ConfigDiagnostic>,
    pub web_access: WebAccessSettings,
}

// ---------------------------------------------------------------------------
// patch
// ---------------------------------------------------------------------------

/// 一次字段编辑：`Set` 写入；`Reset` **删键**（恢复默认，不是写入默认值）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum FieldEdit<T> {
    Set(T),
    Reset,
}

/// API Key 的编辑：`Replace` 写入新值（明文存储，Alex 已裁）；`Clear` 删键（回到未配置）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum ApiKeyEdit {
    Replace(String),
    Clear,
}

/// 删除 provider 时命名目标的重定向（design §4.2）：`FollowActive` = 删键跟随当前；
/// `Provider(id)` = 显式指向另一个可替代候选。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum NamingRetarget {
    FollowActive,
    Provider(String),
}

/// 模型清单的一次整表替换项（四项全显式；未知子键按 `id` 从当前 raw 清单保留）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ModelInput {
    pub id: String,
    pub effort: bool,
    pub vision: bool,
    pub window: u64,
    /// 该模型是否接受 JSON 输出模式。`#[serde(default)]`：旧前端 / 工具不传时按关。
    #[serde(default)]
    pub json_object: bool,
}

/// 一类 provider 编辑（design §6）。`preset` 只在 `Add` 出现——创建后不可改；`Update` 里
/// 出现 `preset` 会被拒（`settings_provider_preset_immutable`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "action", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum ProviderEdit {
    Add {
        id: String,
        preset: ProviderPreset,
    },
    Update {
        id: String,
        /// `None` = 不动该键。
        #[ts(optional)]
        api_key: Option<ApiKeyEdit>,
        /// `None` = 不动；`Some` = 整表替换（四项全显式）。
        #[ts(optional)]
        models: Option<Vec<ModelInput>>,
        #[ts(optional)]
        base_url: Option<FieldEdit<String>>,
        #[ts(optional)]
        wire_api: Option<FieldEdit<WireApi>>,
    },
    Delete {
        id: String,
        /// 删除的是当前使用项时必填（除非删后没有可替代候选）。
        #[ts(optional)]
        active_after: Option<String>,
        #[ts(optional)]
        session_naming_after: Option<NamingRetarget>,
        #[ts(optional)]
        attachment_naming_after: Option<NamingRetarget>,
        #[ts(optional)]
        review_after: Option<NamingRetarget>,
    },
}

/// 四个开关的 patch（每个键独立：`None` = 不动）。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct AutomationPatch {
    #[ts(optional)]
    pub auto_compact: Option<FieldEdit<bool>>,
    #[ts(optional)]
    pub session_naming: Option<FieldEdit<bool>>,
    #[ts(optional)]
    pub attachment_naming: Option<FieldEdit<bool>>,
    #[ts(optional)]
    pub subagents: Option<FieldEdit<bool>>,
}

/// 一组命名目标的覆盖键编辑（design §6 / §10.2）：provider 先应用（换目标清 model），
/// model 后应用（按新目标的清单校验）。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct NamingEdit {
    #[ts(optional)]
    pub provider: Option<FieldEdit<String>>,
    #[ts(optional)]
    pub model: Option<FieldEdit<String>>,
}

/// 两个命名目标；`None` = 本笔不动该组。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct NamingPatch {
    #[ts(optional)]
    pub session: Option<NamingEdit>,
    #[ts(optional)]
    pub attachment: Option<NamingEdit>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct WebAccessPatch {
    #[ts(optional)]
    pub enabled: Option<FieldEdit<bool>>,
    #[ts(optional)]
    pub approval: Option<FieldEdit<WebApproval>>,
    #[ts(optional)]
    pub backend: Option<FieldEdit<WebBackend>>,
    #[ts(optional)]
    pub tavily_api_key: Option<ApiKeyEdit>,
    #[ts(optional)]
    pub add_origin: Option<String>,
    #[ts(optional)]
    pub remove_origin: Option<String>,
    #[ts(optional)]
    pub clear_origins: Option<bool>,
}

/// 一次保存的完整 patch（design §6）：只携带本次改动的字段，MUST NOT 携带整份配置。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SettingsPatch {
    /// 设置面 revision（覆盖 provider 条目、active、四个开关、两个命名目标的 provider/model、
    /// `web_access.enabled` / `.approval` / `.backend` / `.tavily` 与
    /// `web_access.origin_deny`；**不含** `providers.<id>.model`）。
    pub base_revision: String,
    #[ts(optional)]
    pub active_provider: Option<FieldEdit<String>>,
    #[serde(default)]
    pub providers: Vec<ProviderEdit>,
    #[serde(default)]
    pub automation: AutomationPatch,
    #[ts(optional)]
    pub naming: Option<NamingPatch>,
    /// 审查目标的覆盖键编辑（与命名目标同形；没有开关，只有 provider / model 两键）。
    #[serde(default)]
    #[ts(optional)]
    pub review: Option<NamingEdit>,
    #[ts(optional)]
    pub web_access: Option<WebAccessPatch>,
    /// 通用键编辑（change add-harness-self-knowledge）：设置工具 `settings_update` 的写入形态，
    /// 覆盖设置面板之外的白名单键（editor / ui / vault / keys / log / 命名与子代理预算 …）。
    /// 设置面板的 patch 从不携带它；形状与准入由 [`KeyEdit`] / [`crate::settings_guard`] 判定，
    /// 不进 ts-rs 导出面（前端没有消费者）。
    #[serde(default)]
    #[ts(skip)]
    pub key_edits: Vec<KeyEdit>,
}

/// 一条通用键编辑：`key` 是点分键（与 [`crate::settings_guard`] 的白名单同形，准入在写入锁内**再判一次**）；
/// `remove` = 删键（恢复默认），否则写 `value`（JSON `null` 是合法取值，如 `keys` 的解绑）；
/// `expect` 是预览时读到的旧值（缺省的 `null` 与键缺席同义），锁内比对，不符即 Conflict——
/// 批准窗内被人手改过的键不会被静默覆盖。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct KeyEdit {
    pub key: String,
    #[serde(default)]
    pub value: Value,
    #[serde(default)]
    pub remove: bool,
    #[serde(default)]
    pub expect: Value,
}

// ---------------------------------------------------------------------------
// 结果
// ---------------------------------------------------------------------------

/// 一条字段级错误（design §6）：`path` 是键路径（patch 输入错误给 patch 相对路径，
/// 文件级为空串）；前端按它回填控件。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SettingsFieldError {
    pub path: String,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum SettingsApplyStatus {
    Applied,
    Blocked,
    Conflict,
    FileInvalid,
}

/// 一次保存的结果（design §6）：每次返回最新快照；保存成功 MUST NOT 被表述为「已生效」。
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SettingsApplyOutcome {
    pub status: SettingsApplyStatus,
    pub snapshot: SettingsSnapshot,
    pub errors: Vec<SettingsFieldError>,
    pub warnings: Vec<ConfigDiagnostic>,
}

// ---------------------------------------------------------------------------
// 内部类型
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NamingKind {
    Session,
    Attachment,
    Review,
}

impl NamingKind {
    fn table(self) -> &'static str {
        match self {
            NamingKind::Session => "session_naming",
            NamingKind::Attachment => "attachment_naming",
            NamingKind::Review => "review",
        }
    }

    fn label(self) -> &'static str {
        match self {
            NamingKind::Session => "会话命名",
            NamingKind::Attachment => "图片命名",
            NamingKind::Review => "审查模型",
        }
    }

    fn provider_path(self) -> String {
        format!("harness.{}.provider", self.table())
    }

    fn model_path(self) -> String {
        format!("harness.{}.model", self.table())
    }
}

/// 内部停机原因（不序列化）：Blocked = 本笔被拒；Conflict = revision 不符；FileInvalid =
/// 锁内读到的文件结构不可解析。
#[derive(Debug)]
enum ApplyStop {
    Blocked(Vec<SettingsFieldError>),
    Conflict,
    FileInvalid(String),
}

/// 本笔 patch 里一条删除项的三个引用参数（借用 patch；避免把四元组散在循环里）。
struct ProviderDeleteRef<'a> {
    /// patch 内的位置（错误路径回填用）。
    index: usize,
    id: &'a str,
    active_after: Option<&'a String>,
    session_naming_after: Option<&'a NamingRetarget>,
    attachment_naming_after: Option<&'a NamingRetarget>,
    review_after: Option<&'a NamingRetarget>,
}

/// 本笔 patch 改过的路径集合（design §6.3 的 `changed_paths`）。
#[derive(Debug, Default)]
struct AppliedChanges {
    changed_paths: Vec<String>,
    /// 被改过字段的条目根路径：只给「条目级」诊断（半配置 / generic 缺 base_url）判相交用——
    /// 它们描述的是字段之间的关系，单独按字段路径比较会漏判。
    touched_entries: Vec<String>,
}

impl AppliedChanges {
    /// 改了一个字段（或其整条路径）。
    fn field(&mut self, path: impl Into<String>) {
        self.changed_paths.push(path.into());
    }

    /// 整条 provider 条目被添加 / 删除（其全部后代都算改动）。
    fn entry(&mut self, path: impl Into<String>) {
        let path = path.into();
        self.changed_paths.push(path.clone());
        self.touched_entries.push(path);
    }

    /// 只登记条目根（供条目级诊断使用），不把整条条目算作改动。
    fn note_entry(&mut self, path: impl Into<String>) {
        self.touched_entries.push(path.into());
    }

    fn touched(&self, path: &str) -> bool {
        self.changed_paths
            .iter()
            .any(|changed| paths_intersect(changed, path))
    }

    /// 诊断路径是否与本笔改动相交（design §6.3）：相等 / 诊断在改动之下 / 诊断是改动的祖先；
    /// 两个条目级 code 另外按「同一条目」判相交。
    fn intersects(&self, diagnostic: &ConfigDiagnostic) -> bool {
        let Some(path) = diagnostic.path.as_deref() else {
            return false;
        };
        if self
            .changed_paths
            .iter()
            .any(|changed| paths_intersect(changed, path))
        {
            return true;
        }
        matches!(
            diagnostic.code.as_str(),
            "harness_models_empty_when_configured" | "harness_base_url_required"
        ) && self
            .touched_entries
            .iter()
            .any(|entry| path_is_under(path, entry))
    }
}

// ---------------------------------------------------------------------------
// 读：快照
// ---------------------------------------------------------------------------

/// `SettingsFileState::Invalid` 的唯一构造口（M866）：`code` 是稳定标识，`message` 是诊断
/// 日志内容与未知 code 的兜底。四个真实变体（读失败 / JSON 非法 / 顶层非对象 / 结构不符）
/// 共用这一个出口；`tests/unit/error-text.test.ts` 按 `invalid_file(` 的**第一个参数**扫描 code，
/// 新增构造点未登记文案即红。
fn invalid_file(
    code: &str,
    message: String,
    line: Option<u32>,
    column: Option<u32>,
) -> SettingsFileState {
    SettingsFileState::Invalid {
        code: code.to_string(),
        message,
        line,
        column,
    }
}

/// 读设置面快照（design §5）。只读、不取写锁；调用方传配置文件路径。
pub fn snapshot_at(path: &Path) -> SettingsSnapshot {
    let path_str = path.display().to_string();
    let mut file = SettingsFileState::Missing;
    let mut value = Value::Object(Map::new());
    let mut effective: Option<AppConfig> = None;
    let mut diagnostics: Vec<ConfigDiagnostic> = Vec::new();
    let mut revision: Option<String> = None;

    match std::fs::read_to_string(path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            // 文件不存在是 Valid 语义里的「空配置」：按空对象算 revision，首次接入也能保存。
            effective = Some(AppConfig::default());
            revision = Some(revision_of(&value));
        }
        Err(error) => {
            file = invalid_file(
                "config_read_failed",
                format!("无法读取配置文件：{error}"),
                None,
                None,
            );
        }
        Ok(text) => match serde_json::from_str::<Value>(&text) {
            Err(error) => {
                file = invalid_file(
                    "config_invalid_json",
                    format!("配置文件不是合法 JSON：{error}"),
                    Some(error.line() as u32),
                    Some(error.column() as u32),
                );
            }
            Ok(parsed) if !parsed.is_object() => {
                value = parsed;
                file = invalid_file(
                    "config_invalid_structure",
                    "配置文件顶层不是 JSON 对象".to_string(),
                    None,
                    None,
                );
            }
            Ok(parsed) => {
                value = parsed;
                match config::validate_value(&value) {
                    Ok((config, diags)) => {
                        effective = Some(config);
                        diagnostics = diags;
                        revision = Some(revision_of(&value));
                        file = SettingsFileState::Valid;
                    }
                    Err(message) => {
                        // 整文件回落（结构不符）：仍尽力从 harness 子树读出只读展示面。
                        let harness_only = serde_json::json!({
                            "harness": value.get("harness").cloned().unwrap_or(Value::Object(Map::new())),
                        });
                        if let Ok((config, diags)) = config::validate_value(&harness_only) {
                            effective = Some(config);
                            diagnostics = diags;
                        }
                        file = invalid_file("config_invalid_structure", message, None, None);
                    }
                }
            }
        },
    }

    let harness = effective.as_ref().map(|config| &config.harness);
    let raw = raw_harness(&value);
    let active = harness
        .and_then(|h| (!h.provider.is_empty()).then(|| h.provider.clone()))
        .or_else(|| raw_trimmed(raw, "provider"));
    let providers = build_providers(raw, harness, active.as_deref(), &diagnostics);
    let active_explicit = raw_trimmed(raw, "provider")
        .is_some_and(|id| harness.is_some_and(|h| h.providers.contains_key(&id)));
    let diagnostics: Vec<ConfigDiagnostic> = diagnostics
        .into_iter()
        .filter(|diagnostic| diagnostic.path.as_deref().is_none_or(in_settings_scope))
        .collect();
    let naming = NamingSettings {
        session: build_naming_target(NamingKind::Session, raw, harness, active.as_deref()),
        attachment: build_naming_target(NamingKind::Attachment, raw, harness, active.as_deref()),
    };
    let review = build_review_target(raw, harness, active.as_deref());

    SettingsSnapshot {
        path: path_str,
        file,
        revision,
        providers,
        active,
        active_explicit,
        web_access: build_web_access(raw, harness, &diagnostics),
        automation: build_automation(raw, harness),
        naming,
        review,
        capabilities: capabilities(),
        defaults: settings_defaults(),
        diagnostics,
    }
}

fn raw_harness(value: &Value) -> Option<&Map<String, Value>> {
    value.get("harness").and_then(Value::as_object)
}

fn raw_text(map: Option<&Map<String, Value>>, key: &str) -> Option<String> {
    map.and_then(|object| object.get(key))
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn raw_trimmed(map: Option<&Map<String, Value>>, key: &str) -> Option<String> {
    raw_text(map, key)
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

fn raw_naming_table(value: &Value, kind: NamingKind) -> Option<&Map<String, Value>> {
    raw_harness(value)
        .and_then(|harness| harness.get(kind.table()))
        .and_then(Value::as_object)
}

fn raw_naming_provider(value: &Value, kind: NamingKind) -> Option<String> {
    raw_trimmed(raw_naming_table(value, kind), "provider")
}

/// 设置面范围内的诊断：provider 条目 / active / 四个开关 / 两个命名表 + 文件级。
fn in_settings_scope(path: &str) -> bool {
    path == "harness.provider"
        || path == "harness.auto_compact"
        || under(path, "harness.providers")
        || under(path, "harness.session_naming")
        || under(path, "harness.attachment_naming")
        || path == "harness.subagents.enabled"
        || under(path, "harness.web_access")
}

fn build_providers(
    raw: Option<&Map<String, Value>>,
    harness: Option<&HarnessConfig>,
    active: Option<&str>,
    diagnostics: &[ConfigDiagnostic],
) -> Vec<ProviderSettings> {
    let Some(raw_providers) = raw
        .and_then(|object| object.get("providers"))
        .and_then(Value::as_object)
    else {
        return Vec::new();
    };
    let mut providers: Vec<ProviderSettings> = raw_providers
        .iter()
        .map(|(id, entry)| {
            build_provider(
                id,
                entry,
                raw,
                harness.and_then(|config| config.providers.get(id)),
                active,
                diagnostics,
            )
        })
        // 只过滤**保留 id `mock` 的验收档**（design §2.2：它不上面板、不可新增 / 删除）。
        // 别的 id 上写了 `preset: mock` 是装载期被忽略的坏条目——必须保留展示（status=Invalid），
        // 否则用户既看不见也删不掉（design §6.6 的「坏条目 MUST 可见」）。
        .filter(|provider| provider.id != RESERVED_PROVIDER_ID)
        .collect();
    providers.sort_by(|a, b| {
        (preset_rank(a.preset), a.id.as_str()).cmp(&(preset_rank(b.preset), b.id.as_str()))
    });
    providers
}

fn build_provider(
    id: &str,
    raw_entry: &Value,
    raw_harness: Option<&Map<String, Value>>,
    effective: Option<&HarnessProviderConfig>,
    active: Option<&str>,
    diagnostics: &[ConfigDiagnostic],
) -> ProviderSettings {
    let raw = raw_entry.as_object();
    let raw_preset = raw
        .and_then(|object| object.get("preset"))
        .map(|value| match value {
            Value::String(text) => text.clone(),
            other => other.to_string(),
        })
        .unwrap_or_default();
    let preset = effective
        .map(|entry| entry.preset)
        .or_else(|| ProviderPreset::parse(raw_preset.trim()));

    let raw_api_key = raw_text(raw, "api_key").unwrap_or_default();
    let api_key_text = effective
        .map(|entry| entry.api_key.clone())
        .unwrap_or(raw_api_key)
        .trim()
        .to_string();
    let api_key = if api_key_text.is_empty() {
        ApiKeyState::Unset
    } else {
        ApiKeyState::Set {
            hint: api_key_hint(&api_key_text),
        }
    };

    let models = model_drafts(id, raw, diagnostics);
    let model = effective
        .map(|entry| entry.model.clone())
        .or_else(|| raw_text(raw, "model"))
        .unwrap_or_default();
    let base_url = match raw.and_then(|object| object.get("base_url")) {
        None | Some(Value::Null) => FieldState::Absent,
        Some(Value::String(text)) => FieldState::Present(text.clone()),
        // 非字符串条目已在装载期整条忽略，raw 面不再伪装成字符串。
        Some(_) => FieldState::Absent,
    };
    let wire_api = match raw.and_then(|object| object.get("wire_api")) {
        None => FieldState::Absent,
        Some(value) => FieldState::Present(raw_json_value(value)),
    };

    let effective_wire_api = effective
        .map(|entry| entry.wire_api)
        .or_else(|| preset.map(ProviderPreset::default_wire_api))
        .unwrap_or_default();
    let status = provider_status(effective);
    let configured = effective.is_some_and(|entry| entry.configured);
    let active = active == Some(id);

    ProviderSettings {
        id: id.to_string(),
        preset,
        raw_preset,
        configured,
        status,
        api_key,
        models,
        model,
        base_url,
        wire_api,
        effective: ProviderEffective {
            official_base_url: preset
                .and_then(ProviderPreset::official_base_url)
                .map(str::to_string),
            base_url: effective.and_then(|entry| entry.base_url.clone()),
            wire_api: effective_wire_api,
            models: effective
                .map(|entry| entry.models.clone())
                .unwrap_or_default(),
        },
        references: ProviderReferences {
            active,
            session_naming: raw_naming_provider_from(raw_harness, "session_naming").as_deref()
                == Some(id),
            attachment_naming: raw_naming_provider_from(raw_harness, "attachment_naming")
                .as_deref()
                == Some(id),
            review: raw_naming_provider_from(raw_harness, "review").as_deref() == Some(id),
        },
        unknown_keys: raw.map(unknown_provider_keys).unwrap_or_default(),
    }
}

fn raw_naming_provider_from(raw: Option<&Map<String, Value>>, table: &str) -> Option<String> {
    raw_trimmed(
        raw.and_then(|object| object.get(table))
            .and_then(Value::as_object),
        "provider",
    )
}

/// Key 只回末 4 位（design §5 / Q3）：短于 5 个字符时连末 4 位都不给（否则等于回传整个 Key）。
fn api_key_hint(api_key: &str) -> Option<String> {
    let chars: Vec<char> = api_key.chars().collect();
    (chars.len() > 4).then(|| chars[chars.len() - 4..].iter().collect())
}

fn provider_status(effective: Option<&HarnessProviderConfig>) -> ProviderStatus {
    let Some(entry) = effective else {
        return ProviderStatus::Invalid;
    };
    if entry.preset.requires_api_key() && entry.api_key.trim().is_empty() {
        return ProviderStatus::MissingApiKey;
    }
    if entry.preset == ProviderPreset::Generic
        && entry
            .base_url
            .as_deref()
            .is_none_or(|url| url.trim().is_empty())
    {
        return ProviderStatus::MissingBaseUrl;
    }
    if entry.models.is_empty() {
        return ProviderStatus::MissingModels;
    }
    ProviderStatus::Ok
}

const KNOWN_PROVIDER_KEYS: [&str; 7] = [
    "preset", "api_key", "model", "models", "base_url", "wire_api", "fixture",
];

fn unknown_provider_keys(raw: &Map<String, Value>) -> Vec<String> {
    let mut keys: Vec<String> = raw
        .keys()
        .filter(|key| !KNOWN_PROVIDER_KEYS.contains(&key.as_str()))
        .cloned()
        .collect();
    keys.sort();
    keys
}

/// 模型行的「会被丢弃」诊断码（与 [`config`] 的 `validate_harness_model_specs` 的 `continue`
/// 分支一一对应）。只用于编辑面的展示分类，判定本身仍在校验里。
const MODEL_DROP_CODES: [&str; 6] = [
    "harness_model_invalid",
    "harness_model_id_empty",
    "harness_model_id_duplicate",
    "harness_model_effort_invalid",
    "harness_model_vision_invalid",
    "harness_model_window_invalid",
];

fn model_drafts(
    id: &str,
    raw: Option<&Map<String, Value>>,
    diagnostics: &[ConfigDiagnostic],
) -> Vec<ModelDraft> {
    let Some(items) = raw
        .and_then(|object| object.get("models"))
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };
    let prefix = format!("harness.providers.{id}.models[");
    items
        .iter()
        .enumerate()
        .map(|(index, item)| {
            let map = item.as_object();
            let item_prefix = format!("{prefix}{index}]");
            let mut problems = Vec::new();
            let mut valid = true;
            for diagnostic in diagnostics {
                let Some(path) = diagnostic.path.as_deref() else {
                    continue;
                };
                if path == item_prefix || path_is_under(path, &item_prefix) {
                    problems.push(diagnostic.message.clone());
                    if MODEL_DROP_CODES.contains(&diagnostic.code.as_str()) {
                        valid = false;
                    }
                }
            }
            ModelDraft {
                id: map
                    .and_then(|object| object.get("id"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                effort: map
                    .and_then(|object| object.get("effort"))
                    .and_then(Value::as_bool),
                vision: map
                    .and_then(|object| object.get("vision"))
                    .and_then(Value::as_bool),
                window: map
                    .and_then(|object| object.get("window"))
                    .and_then(Value::as_u64),
                json_object: map
                    .and_then(|object| object.get("json_object"))
                    .and_then(Value::as_bool),
                valid,
                diagnostics: problems,
                unknown_keys: map
                    .map(|object| {
                        let mut keys: Vec<String> = object
                            .keys()
                            .filter(|key| {
                                !matches!(
                                    key.as_str(),
                                    "id" | "effort" | "vision" | "window" | "json_object"
                                )
                            })
                            .cloned()
                            .collect();
                        keys.sort();
                        keys
                    })
                    .unwrap_or_default(),
            }
        })
        .collect()
}

fn raw_json_value(value: &Value) -> RawJsonValue {
    let kind = match value {
        Value::Null => RawJsonKind::Null,
        Value::Bool(_) => RawJsonKind::Bool,
        Value::Number(_) => RawJsonKind::Number,
        Value::String(_) => RawJsonKind::String,
        Value::Array(_) => RawJsonKind::Array,
        Value::Object(_) => RawJsonKind::Object,
    };
    let text = match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    };
    RawJsonValue {
        kind,
        text: text.chars().take(200).collect(),
    }
}

fn build_web_access(
    raw: Option<&Map<String, Value>>,
    harness: Option<&HarnessConfig>,
    diagnostics: &[ConfigDiagnostic],
) -> WebAccessSettings {
    let raw_web = raw.and_then(|object| object.get("web_access"));
    let raw_table = raw_web.and_then(Value::as_object);
    let effective = harness
        .map(|config| config.web_access.clone())
        .unwrap_or_else(|| crate::harness::web::config::validate_web_access(raw_web).0);
    let provider = match harness
        .filter(|_| effective.status == crate::harness::web::config::WebAccessConfigStatus::Valid)
    {
        Some(config) => match resolve_web_provider(config) {
            Ok(resolved) => WebProviderSettings {
                provider: Some(resolved.provider().to_string()),
                provider_id: Some(resolved.provider_id),
                status: WebProviderStatus::Ready,
            },
            Err(error) => WebProviderSettings {
                provider: None,
                provider_id: None,
                status: error.status(),
            },
        },
        None => WebProviderSettings {
            provider: None,
            provider_id: None,
            status: WebProviderStatus::NotEvaluated,
        },
    };
    // Tavily Key 与 provider Key 同口径：只回 set|unset + hint。raw 面优先（非法配置时
    // 也要能显示「已设置」），raw 缺键才回落到装载后的生效值。
    let raw_tavily_key = raw_table
        .and_then(|table| table.get("tavily"))
        .and_then(Value::as_object)
        .and_then(|table| table.get("api_key"))
        .and_then(Value::as_str);
    let tavily_key_text = raw_tavily_key
        .map(str::to_string)
        .unwrap_or_else(|| {
            harness
                .map(|config| config.web_access.tavily_api_key.clone())
                .unwrap_or_default()
        })
        .trim()
        .to_string();
    let tavily_key = if tavily_key_text.is_empty() {
        ApiKeyState::Unset
    } else {
        ApiKeyState::Set {
            hint: api_key_hint(&tavily_key_text),
        }
    };
    let origins = raw_table
        .and_then(|object| object.get("origin_deny"))
        .and_then(Value::as_array)
        .map(|rules| canonical_web_fetch_origins(rules))
        .unwrap_or_default();
    WebAccessSettings {
        enabled: raw_web_field(raw_table, "enabled"),
        approval: raw_web_field(raw_table, "approval"),
        backend: raw_web_field(raw_table, "backend"),
        tavily_key,
        effective,
        invalid: diagnostics
            .iter()
            .find(|diagnostic| diagnostic.code == "web_access_config_invalid")
            .cloned(),
        provider,
        origins,
    }
}

fn raw_web_field(table: Option<&Map<String, Value>>, key: &str) -> FieldState<RawJsonValue> {
    match table.and_then(|object| object.get(key)) {
        None => FieldState::Absent,
        Some(value) => FieldState::Present(raw_json_value(value)),
    }
}

fn build_automation(
    raw: Option<&Map<String, Value>>,
    harness: Option<&HarnessConfig>,
) -> AutomationSettings {
    let defaults = HarnessConfig::default();
    let harness = harness.unwrap_or(&defaults);
    AutomationSettings {
        auto_compact: automation_flag(
            raw.and_then(|object| object.get("auto_compact")),
            harness.auto_compact,
        ),
        session_naming: automation_flag(
            raw_naming_enabled(raw, "session_naming"),
            harness.session_naming.enabled,
        ),
        attachment_naming: automation_flag(
            raw_naming_enabled(raw, "attachment_naming"),
            harness.attachment_naming.enabled,
        ),
        subagents: automation_flag(
            raw.and_then(|object| object.get("subagents"))
                .and_then(Value::as_object)
                .and_then(|table| table.get("enabled")),
            harness.subagents.enabled,
        ),
    }
}

fn raw_naming_enabled<'a>(raw: Option<&'a Map<String, Value>>, table: &str) -> Option<&'a Value> {
    raw.and_then(|object| object.get(table))
        .and_then(Value::as_object)
        .and_then(|object| object.get("enabled"))
}

fn automation_flag(raw: Option<&Value>, effective: bool) -> AutomationFlag {
    AutomationFlag {
        value: raw.and_then(Value::as_bool).unwrap_or(effective),
        explicit: raw.is_some(),
    }
}

fn build_naming_target(
    kind: NamingKind,
    raw: Option<&Map<String, Value>>,
    harness: Option<&HarnessConfig>,
    active: Option<&str>,
) -> NamingTargetState {
    let table = raw
        .and_then(|object| object.get(kind.table()))
        .and_then(Value::as_object);
    let override_provider = raw_trimmed(table, "provider");
    let override_model = raw_trimmed(table, "model");

    let provider_options: Vec<NamingProviderOption> = match harness {
        Some(config) => canonical_provider_ids(&config.providers, false)
            .into_iter()
            .filter_map(|id| config.providers.get(&id).map(|entry| (id, entry)))
            .map(|(id, entry)| NamingProviderOption {
                is_active: active == Some(id.as_str()),
                configured: entry.configured,
                id,
            })
            .collect(),
        None => Vec::new(),
    };

    // 解析：覆盖是有效条目 id 就用它；否则（缺省 / 悬空）用当前 active。
    let target = override_provider
        .as_deref()
        .filter(|id| harness.is_some_and(|config| config.providers.contains_key(*id)))
        .map(str::to_string)
        .or_else(|| active.map(str::to_string));
    let dangling = override_provider.is_some() && target.as_deref() != override_provider.as_deref();
    let entry = target
        .as_deref()
        .and_then(|id| harness.and_then(|config| config.providers.get(id)));
    let target_is_mock = entry.is_some_and(|entry| entry.preset == ProviderPreset::Mock);
    let fallback_model = entry.map(|entry| entry.model.clone()).unwrap_or_default();
    // 会话命名：覆盖不在目标清单时由装载期回落生效模型（`session_naming.model` 已是回落后的
    // 值）；图片命名：覆盖值原样保留、由 vision 资格决定是否跳过（design §2.6 / §10.2）。
    let model = match kind {
        NamingKind::Session => harness
            .and_then(|config| config.session_naming.model.clone())
            .unwrap_or(fallback_model),
        NamingKind::Attachment => override_model.clone().unwrap_or(fallback_model),
        NamingKind::Review => unreachable!("build_naming_target 只处理命名目标"),
    };
    let model_options: Vec<NamingModelOption> = entry
        .map(|entry| {
            entry
                .models
                .iter()
                .map(|spec| NamingModelOption {
                    id: spec.id.clone(),
                    vision: spec.vision,
                    json_object: spec.json_object,
                    is_effective: spec.id == entry.model,
                })
                .collect()
        })
        .unwrap_or_default();

    let eligible = if target.is_none() {
        false
    } else if target_is_mock {
        override_model.is_none()
    } else if model.trim().is_empty() {
        false
    } else if kind == NamingKind::Attachment {
        harness.is_some_and(|config| {
            config.vision_supported(target.as_deref().unwrap_or_default(), &model)
        })
    } else {
        true
    };
    let reason = if eligible {
        None
    } else if target.is_none() {
        Some("no_target_provider".to_string())
    } else if target_is_mock {
        Some("mock_model_override".to_string())
    } else if model.trim().is_empty() {
        Some("no_model".to_string())
    } else {
        Some("no_vision".to_string())
    };

    NamingTargetState {
        override_provider,
        override_model,
        provider_options,
        model_options,
        resolved: ResolvedNamingTarget {
            provider: target,
            model,
            follows_active: table
                .is_none_or(|table| raw_trimmed(Some(table), "provider").is_none()),
            dangling,
            eligible,
            reason,
        },
    }
}

/// 审查目标的解析（change add-reviewer-selector-dec22）：与 build_naming_target 同口径，
/// 只读 harness.review 两键。区别：没有 enabled 开关、没有 vision 资格闸；解析结果改用
/// ResolvedReviewTarget（多 model_fallback / json_object / json_supported，少 eligible）。
fn build_review_target(
    raw: Option<&Map<String, Value>>,
    harness: Option<&HarnessConfig>,
    active: Option<&str>,
) -> ReviewTargetState {
    let table = raw
        .and_then(|object| object.get("review"))
        .and_then(Value::as_object);
    let override_provider = raw_trimmed(table, "provider");
    let override_model = raw_trimmed(table, "model");

    let provider_options: Vec<NamingProviderOption> = match harness {
        Some(config) => canonical_provider_ids(&config.providers, false)
            .into_iter()
            .filter_map(|id| config.providers.get(&id).map(|entry| (id, entry)))
            .map(|(id, entry)| NamingProviderOption {
                is_active: active == Some(id.as_str()),
                configured: entry.configured,
                id,
            })
            .collect(),
        None => Vec::new(),
    };

    // 解析：覆盖是有效条目 id 就用它；否则（缺省 / 悬空）用当前 active。
    let target = override_provider
        .as_deref()
        .filter(|id| harness.is_some_and(|config| config.providers.contains_key(*id)))
        .map(str::to_string)
        .or_else(|| active.map(str::to_string));
    let dangling = override_provider.is_some() && target.as_deref() != override_provider.as_deref();
    let entry = target
        .as_deref()
        .and_then(|id| harness.and_then(|config| config.providers.get(id)));
    let fallback_model = entry.map(|entry| entry.model.clone()).unwrap_or_default();
    // 审查没有资格闸：model 覆盖无效（mock / 不在清单 / 空串）时回落生效模型，raw 值保留——
    // 与 HarnessConfig::review_target + validate_review 同口径（覆盖值在校验期已回落 None）。
    let model_fallback =
        override_model.is_some() && harness.is_some_and(|config| config.review.model.is_none());
    let model = harness
        .and_then(|config| config.review.model.clone())
        .unwrap_or(fallback_model);
    let model_options: Vec<NamingModelOption> = entry
        .map(|entry| {
            entry
                .models
                .iter()
                .map(|spec| NamingModelOption {
                    id: spec.id.clone(),
                    vision: spec.vision,
                    json_object: spec.json_object,
                    is_effective: spec.id == entry.model,
                })
                .collect()
        })
        .unwrap_or_default();

    // JSON 输出能力的两个读数：模型声明值 + 目标 provider 生效 wire 是否支持。
    let json_object = entry
        .and_then(|entry| entry.models.iter().find(|spec| spec.id == model))
        .map(|spec| spec.json_object)
        .unwrap_or(false);
    let json_supported = entry
        .map(|entry| entry.wire_api.supports_json_object())
        .unwrap_or(false);

    // mock 是 fixture 驱动档：没有模型维度是正常状态，审查照常走 fixture，不判「没有可用模型」
    // （评审 r1 P3-1：否则说明行会写「审查调用会失败」，与 mock 实际能审查矛盾）。
    let target_is_mock =
        entry.is_some_and(|entry| entry.preset == crate::config::ProviderPreset::Mock);
    let reason = if target.is_none() {
        Some("no_target_provider".to_string())
    } else if model.trim().is_empty() && !target_is_mock {
        Some("no_model".to_string())
    } else {
        None
    };
    let follows_active = override_provider.is_none();

    ReviewTargetState {
        override_provider,
        override_model,
        provider_options,
        model_options,
        resolved: ResolvedReviewTarget {
            provider: target,
            model,
            follows_active,
            dangling,
            model_fallback,
            json_object,
            json_supported,
            reason,
        },
    }
}
fn preset_rank(preset: Option<ProviderPreset>) -> u8 {
    match preset {
        Some(ProviderPreset::Kimi) => 0,
        Some(ProviderPreset::Deepseek) => 1,
        Some(ProviderPreset::Anthropic) => 2,
        Some(ProviderPreset::Generic) => 3,
        Some(ProviderPreset::Mock) => 4,
        None => 5,
    }
}

fn canonical_provider_ids(
    providers: &BTreeMap<String, HarnessProviderConfig>,
    include_mock: bool,
) -> Vec<String> {
    let mut ids: Vec<&String> = providers
        .iter()
        .filter(|(_, entry)| include_mock || entry.preset != ProviderPreset::Mock)
        .map(|(id, _)| id)
        .collect();
    ids.sort_by(|a, b| {
        let left = (
            preset_rank(providers.get(*a).map(|entry| entry.preset)),
            a.as_str(),
        );
        let right = (
            preset_rank(providers.get(*b).map(|entry| entry.preset)),
            b.as_str(),
        );
        left.cmp(&right)
    });
    ids.into_iter().cloned().collect()
}

fn capabilities() -> SettingsCapabilities {
    let presets = [
        ProviderPreset::Kimi,
        ProviderPreset::Deepseek,
        ProviderPreset::Anthropic,
        ProviderPreset::Generic,
        ProviderPreset::Mock,
    ]
    .into_iter()
    .map(|preset| PresetCapability {
        preset,
        official_base_url: preset.official_base_url().map(str::to_string),
        supported_wire_apis: [
            WireApi::Responses,
            WireApi::ChatCompletions,
            WireApi::AnthropicMessages,
        ]
        .into_iter()
        .filter(|wire| preset.supports_wire_api(*wire))
        .collect(),
        default_wire_api: preset.default_wire_api(),
        requires_api_key: preset.requires_api_key(),
    })
    .collect();
    SettingsCapabilities {
        presets,
        provider_id_pattern: config::provider_id_pattern(),
        reserved_provider_ids: vec![RESERVED_PROVIDER_ID.to_string()],
        provider_order: vec![
            ProviderPreset::Kimi,
            ProviderPreset::Deepseek,
            ProviderPreset::Anthropic,
            ProviderPreset::Generic,
            ProviderPreset::Mock,
        ],
        model_window_min: MODEL_WINDOW_MIN,
        model_window_max: MODEL_WINDOW_MAX,
        web_approval_options: vec![WebApproval::AllowAll, WebApproval::Ask],
        web_backend_options: vec![WebBackend::Deepseek, WebBackend::Tavily],
    }
}

fn settings_defaults() -> SettingsDefaults {
    let harness = HarnessConfig::default();
    SettingsDefaults {
        auto_compact: harness.auto_compact,
        session_naming_enabled: harness.session_naming.enabled,
        attachment_naming_enabled: harness.attachment_naming.enabled,
        subagents_enabled: harness.subagents.enabled,
        model_window: FALLBACK_CONTEXT_WINDOW,
        web_access_enabled: true,
        web_access_approval: WebApproval::AllowAll,
        web_access_backend: WebBackend::Deepseek,
    }
}

// ---------------------------------------------------------------------------
// revision
// ---------------------------------------------------------------------------

/// provider 条目进入 revision 的键（design §6.2）：**不含** `providers.<id>.model`——它由
/// composer 的模型 chip 写回，纳进来会让「面板打开时切一次模型」变成无意义的冲突。
const PROVIDER_REVISION_KEYS: [&str; 6] = [
    "preset", "api_key", "models", "base_url", "wire_api", "fixture",
];

/// 设置面 revision（design §6.2）：sha256 over 规范化后的设置面键集合。覆盖 provider 条目、
/// active、四个开关、两个命名目标的 provider **与** model（面板可编辑、删除也会清它们）、
/// Web 两键与 `web_access.origin_deny`；`Missing` 按空对象算、`Invalid` 不给 revision（调用方不计算）。
fn revision_of(value: &Value) -> String {
    let harness = raw_harness(value);
    let mut canonical = Map::new();
    canonical.insert(
        "provider".to_string(),
        harness
            .and_then(|object| object.get("provider"))
            .cloned()
            .unwrap_or(Value::Null),
    );
    let mut providers = Map::new();
    if let Some(entries) = harness
        .and_then(|object| object.get("providers"))
        .and_then(Value::as_object)
    {
        for (id, entry) in entries {
            let mut normalized = Map::new();
            for key in PROVIDER_REVISION_KEYS {
                normalized.insert(
                    key.to_string(),
                    entry.get(key).cloned().unwrap_or(Value::Null),
                );
            }
            if let Some(object) = entry.as_object() {
                for (key, field) in object {
                    if key == "model" || PROVIDER_REVISION_KEYS.contains(&key.as_str()) {
                        continue;
                    }
                    normalized.insert(key.clone(), field.clone());
                }
            }
            providers.insert(id.clone(), Value::Object(normalized));
        }
    }
    canonical.insert("providers".to_string(), Value::Object(providers));
    canonical.insert(
        "auto_compact".to_string(),
        harness
            .and_then(|object| object.get("auto_compact"))
            .cloned()
            .unwrap_or(Value::Null),
    );
    for table in ["session_naming", "attachment_naming"] {
        canonical.insert(table.to_string(), revision_naming_section(harness, table));
    }
    canonical.insert("review".to_string(), revision_review_section(harness));
    canonical.insert("subagents".to_string(), revision_subagents_section(harness));
    canonical.insert(
        "web_access".to_string(),
        revision_web_access_section(harness),
    );
    let serialized =
        serde_json::to_string(&Value::Object(canonical)).expect("规范化 patch 一定可序列化");
    format!("{:x}", Sha256::digest(serialized.as_bytes()))
}

fn revision_naming_section(harness: Option<&Map<String, Value>>, table: &str) -> Value {
    let raw = harness
        .and_then(|object| object.get(table))
        .and_then(Value::as_object);
    let mut section = Map::new();
    for key in ["enabled", "provider", "model"] {
        section.insert(
            key.to_string(),
            raw.and_then(|object| object.get(key))
                .cloned()
                .unwrap_or(Value::Null),
        );
    }
    Value::Object(section)
}

fn revision_review_section(harness: Option<&Map<String, Value>>) -> Value {
    let raw = harness
        .and_then(|object| object.get("review"))
        .and_then(Value::as_object);
    let mut section = Map::new();
    for key in ["provider", "model"] {
        section.insert(
            key.to_string(),
            raw.and_then(|object| object.get(key))
                .cloned()
                .unwrap_or(Value::Null),
        );
    }
    Value::Object(section)
}

fn revision_web_access_section(harness: Option<&Map<String, Value>>) -> Value {
    let raw = harness
        .and_then(|object| object.get("web_access"))
        .and_then(Value::as_object);
    let mut section = Map::new();
    for key in ["enabled", "approval", "backend", "tavily", "origin_deny"] {
        section.insert(
            key.to_string(),
            raw.and_then(|object| object.get(key))
                .cloned()
                .unwrap_or(Value::Null),
        );
    }
    Value::Object(section)
}

fn revision_subagents_section(harness: Option<&Map<String, Value>>) -> Value {
    let raw = harness
        .and_then(|object| object.get("subagents"))
        .and_then(Value::as_object);
    let mut section = Map::new();
    section.insert(
        "enabled".to_string(),
        raw.and_then(|object| object.get("enabled"))
            .cloned()
            .unwrap_or(Value::Null),
    );
    Value::Object(section)
}

// ---------------------------------------------------------------------------
// 路径工具
// ---------------------------------------------------------------------------

/// 点分路径 → 段（`harness.providers.kimi.models[2].window` →
/// `["harness","providers","kimi","models","2","window"]`）：数组下标也是段，`models` 因此是
/// `models[2]` 的祖先（design §6.3 的相交判据）。
fn path_tokens(path: &str) -> Vec<&str> {
    path.split(['.', '[', ']'])
        .filter(|part| !part.is_empty())
        .collect()
}

fn paths_intersect(left: &str, right: &str) -> bool {
    let left = path_tokens(left);
    let right = path_tokens(right);
    let shared = left.len().min(right.len());
    left[..shared] == right[..shared]
}

fn path_is_under(path: &str, prefix: &str) -> bool {
    let path = path_tokens(path);
    let prefix = path_tokens(prefix);
    prefix.len() <= path.len() && path[..prefix.len()] == prefix[..]
}

fn under(path: &str, prefix: &str) -> bool {
    path_is_under(path, prefix)
}

fn field_error(
    path: impl Into<String>,
    code: impl Into<String>,
    message: impl Into<String>,
) -> SettingsFieldError {
    SettingsFieldError {
        path: path.into(),
        code: code.into(),
        message: message.into(),
    }
}

// ---------------------------------------------------------------------------
// patch 严格解析
// ---------------------------------------------------------------------------

/// 按白名单检查 patch 的每个对象（内部标签枚举的变体不执行 `deny_unknown_fields`，这一层
/// 才是真正生效的那道）。返回第一条到全部错误——前端按 `path` 逐条回填。
fn parse_patch(value: Value) -> Result<SettingsPatch, Vec<SettingsFieldError>> {
    let Some(object) = value.as_object() else {
        return Err(vec![field_error(
            "",
            "settings_patch_invalid",
            "patch 必须是 JSON 对象",
        )]);
    };
    let mut errors = Vec::new();
    unknown_keys(
        object,
        &[
            "base_revision",
            "active_provider",
            "providers",
            "automation",
            "naming",
            "review",
            "web_access",
            "key_edits",
        ],
        "",
        &mut errors,
    );
    if let Some(active) = object.get("active_provider") {
        check_field_edit(active, "active_provider", EditShape::Text, &mut errors);
    }
    match object.get("providers") {
        Some(Value::Array(items)) => {
            for (index, item) in items.iter().enumerate() {
                check_provider_edit(item, index, &mut errors);
            }
        }
        Some(_) => errors.push(field_error(
            "providers",
            "settings_patch_invalid",
            "providers 必须是数组",
        )),
        None => {}
    }
    if let Some(automation) = object.get("automation") {
        check_automation(automation, &mut errors);
    }
    if let Some(naming) = object.get("naming") {
        check_naming(naming, &mut errors);
    }
    if let Some(review) = object.get("review") {
        check_review(review, &mut errors);
    }
    if let Some(web_access) = object.get("web_access") {
        check_web_access(web_access, &mut errors);
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    serde_json::from_value(value).map_err(|error| {
        vec![field_error(
            "",
            "settings_patch_invalid",
            format!("patch 形状非法：{error}"),
        )]
    })
}

fn unknown_keys(
    object: &Map<String, Value>,
    allowed: &[&str],
    path: &str,
    errors: &mut Vec<SettingsFieldError>,
) {
    for key in object.keys() {
        if !allowed.contains(&key.as_str()) {
            let at = join_path(path, key);
            errors.push(field_error(
                at.clone(),
                "settings_unknown_field",
                format!("patch 里出现设置通道未定义的字段 {at}"),
            ));
        }
    }
}

fn join_path(path: &str, key: &str) -> String {
    if path.is_empty() {
        key.to_string()
    } else {
        format!("{path}.{key}")
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum EditShape {
    Text,
    Bool,
}

fn check_field_edit(
    value: &Value,
    path: &str,
    shape: EditShape,
    errors: &mut Vec<SettingsFieldError>,
) {
    let Some(object) = value.as_object() else {
        errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path} 必须是 {{kind, value}} 对象"),
        ));
        return;
    };
    match object.get("kind").and_then(Value::as_str) {
        Some("set") => {
            unknown_keys(object, &["kind", "value"], path, errors);
            match object.get("value") {
                None => errors.push(field_error(
                    path,
                    "settings_patch_invalid",
                    format!("{path} 的 set 缺少 value"),
                )),
                Some(Value::String(_)) if shape == EditShape::Text => {}
                Some(Value::Bool(_)) if shape == EditShape::Bool => {}
                Some(_) => errors.push(field_error(
                    path,
                    "settings_patch_invalid",
                    format!("{path}.value 类型不符"),
                )),
            }
        }
        Some("reset") => unknown_keys(object, &["kind"], path, errors),
        Some(other) => errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path}.kind 取值 \"{other}\" 非法（可选：set、reset）"),
        )),
        None => errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path} 缺少 kind"),
        )),
    }
}

fn check_provider_edit(item: &Value, index: usize, errors: &mut Vec<SettingsFieldError>) {
    let path = format!("providers[{index}]");
    let Some(object) = item.as_object() else {
        errors.push(field_error(
            path,
            "settings_patch_invalid",
            "provider 编辑项必须是对象",
        ));
        return;
    };
    match object.get("action").and_then(Value::as_str) {
        Some("add") => unknown_keys(object, &["action", "id", "preset"], &path, errors),
        Some("update") => {
            // `preset` 走专门的分支：它是「创建后不可改」的语义错误，不是拼写错误。
            unknown_keys(
                object,
                &[
                    "action", "id", "api_key", "models", "base_url", "wire_api", "preset",
                ],
                &path,
                errors,
            );
            if object.contains_key("preset") {
                errors.push(field_error(
                    format!("{path}.preset"),
                    "settings_provider_preset_immutable",
                    "预设创建后不可修改；换协议请新增一个 provider 再删除旧的",
                ));
            }
            if let Some(api_key) = object.get("api_key") {
                check_api_key_edit(api_key, &format!("{path}.api_key"), errors);
            }
            if let Some(models) = object.get("models") {
                check_models(models, &format!("{path}.models"), errors);
            }
            if let Some(base_url) = object.get("base_url") {
                check_field_edit(
                    base_url,
                    &format!("{path}.base_url"),
                    EditShape::Text,
                    errors,
                );
            }
            if let Some(wire_api) = object.get("wire_api") {
                check_field_edit(
                    wire_api,
                    &format!("{path}.wire_api"),
                    EditShape::Text,
                    errors,
                );
            }
        }
        Some("delete") => {
            unknown_keys(
                object,
                &[
                    "action",
                    "id",
                    "active_after",
                    "session_naming_after",
                    "attachment_naming_after",
                    "review_after",
                ],
                &path,
                errors,
            );
            for key in [
                "session_naming_after",
                "attachment_naming_after",
                "review_after",
            ] {
                if let Some(retarget) = object.get(key) {
                    check_retarget(retarget, &format!("{path}.{key}"), errors);
                }
            }
        }
        Some(other) => errors.push(field_error(
            format!("{path}.action"),
            "settings_patch_invalid",
            format!("未知的 provider 编辑动作 \"{other}\"（可选：add、update、delete）"),
        )),
        None => errors.push(field_error(
            format!("{path}.action"),
            "settings_patch_invalid",
            "provider 编辑项缺少 action",
        )),
    }
}

fn check_api_key_edit(value: &Value, path: &str, errors: &mut Vec<SettingsFieldError>) {
    let Some(object) = value.as_object() else {
        errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path} 必须是 {{kind, value}} 对象"),
        ));
        return;
    };
    match object.get("kind").and_then(Value::as_str) {
        Some("replace") => {
            unknown_keys(object, &["kind", "value"], path, errors);
            if !object.get("value").is_some_and(Value::is_string) {
                errors.push(field_error(
                    path,
                    "settings_patch_invalid",
                    format!("{path}.value 必须是字符串"),
                ));
            }
        }
        Some("clear") => unknown_keys(object, &["kind"], path, errors),
        Some(other) => errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path}.kind 取值 \"{other}\" 非法（可选：replace、clear）"),
        )),
        None => errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path} 缺少 kind"),
        )),
    }
}

fn check_retarget(value: &Value, path: &str, errors: &mut Vec<SettingsFieldError>) {
    let Some(object) = value.as_object() else {
        errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path} 必须是 {{kind, value}} 对象"),
        ));
        return;
    };
    match object.get("kind").and_then(Value::as_str) {
        Some("follow_active") => unknown_keys(object, &["kind"], path, errors),
        Some("provider") => {
            unknown_keys(object, &["kind", "value"], path, errors);
            if !object.get("value").is_some_and(Value::is_string) {
                errors.push(field_error(
                    path,
                    "settings_patch_invalid",
                    format!("{path}.value 必须是字符串"),
                ));
            }
        }
        Some(other) => errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path}.kind 取值 \"{other}\" 非法（可选：follow_active、provider）"),
        )),
        None => errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path} 缺少 kind"),
        )),
    }
}

fn check_models(value: &Value, path: &str, errors: &mut Vec<SettingsFieldError>) {
    let Some(items) = value.as_array() else {
        errors.push(field_error(
            path,
            "settings_patch_invalid",
            format!("{path} 必须是数组"),
        ));
        return;
    };
    for (index, item) in items.iter().enumerate() {
        let item_path = format!("{path}[{index}]");
        let Some(object) = item.as_object() else {
            errors.push(field_error(
                item_path,
                "settings_patch_invalid",
                "模型项必须是对象",
            ));
            continue;
        };
        unknown_keys(
            object,
            &["id", "effort", "vision", "window", "json_object"],
            &item_path,
            errors,
        );
    }
}

fn check_automation(value: &Value, errors: &mut Vec<SettingsFieldError>) {
    let Some(object) = value.as_object() else {
        errors.push(field_error(
            "automation",
            "settings_patch_invalid",
            "automation 必须是对象",
        ));
        return;
    };
    unknown_keys(
        object,
        &[
            "auto_compact",
            "session_naming",
            "attachment_naming",
            "subagents",
        ],
        "automation",
        errors,
    );
    for key in [
        "auto_compact",
        "session_naming",
        "attachment_naming",
        "subagents",
    ] {
        if let Some(edit) = object.get(key) {
            check_field_edit(edit, &format!("automation.{key}"), EditShape::Bool, errors);
        }
    }
}

fn check_web_access(value: &Value, errors: &mut Vec<SettingsFieldError>) {
    let Some(object) = value.as_object() else {
        errors.push(field_error(
            "web_access",
            "settings_patch_invalid",
            "web_access 必须是对象",
        ));
        return;
    };
    unknown_keys(
        object,
        &[
            "enabled",
            "approval",
            "backend",
            "tavily_api_key",
            "add_origin",
            "remove_origin",
            "clear_origins",
        ],
        "web_access",
        errors,
    );
    if let Some(edit) = object.get("enabled") {
        check_field_edit(edit, "web_access.enabled", EditShape::Bool, errors);
    }
    if let Some(edit) = object.get("approval") {
        check_field_edit(edit, "web_access.approval", EditShape::Text, errors);
    }
    if let Some(edit) = object.get("backend") {
        check_field_edit(edit, "web_access.backend", EditShape::Text, errors);
    }
    if let Some(edit) = object.get("tavily_api_key") {
        check_api_key_edit(edit, "web_access.tavily_api_key", errors);
    }
    for key in ["add_origin", "remove_origin"] {
        if object.get(key).is_some_and(|value| !value.is_string()) {
            errors.push(field_error(
                format!("web_access.{key}"),
                "settings_patch_invalid",
                format!("web_access.{key} 必须是字符串"),
            ));
        }
    }
    if object
        .get("clear_origins")
        .is_some_and(|value| value.as_bool() != Some(true))
    {
        errors.push(field_error(
            "web_access.clear_origins",
            "settings_patch_invalid",
            "web_access.clear_origins 只能为 true",
        ));
    }
}

/// 审查目标的 patch 形状（单个 NamingEdit 对象，没有 session/attachment 分组）。
fn check_review(value: &Value, errors: &mut Vec<SettingsFieldError>) {
    let Some(edit) = value.as_object() else {
        errors.push(field_error(
            "review",
            "settings_patch_invalid",
            "review 必须是对象",
        ));
        return;
    };
    unknown_keys(edit, &["provider", "model"], "review", errors);
    if let Some(provider) = edit.get("provider") {
        check_field_edit(provider, "review.provider", EditShape::Text, errors);
    }
    if let Some(model) = edit.get("model") {
        check_field_edit(model, "review.model", EditShape::Text, errors);
    }
}

fn check_naming(value: &Value, errors: &mut Vec<SettingsFieldError>) {
    let Some(object) = value.as_object() else {
        errors.push(field_error(
            "naming",
            "settings_patch_invalid",
            "naming 必须是对象",
        ));
        return;
    };
    unknown_keys(object, &["session", "attachment"], "naming", errors);
    for group in ["session", "attachment"] {
        let Some(edit) = object.get(group) else {
            continue;
        };
        let group_path = format!("naming.{group}");
        let Some(edit) = edit.as_object() else {
            errors.push(field_error(
                group_path,
                "settings_patch_invalid",
                "命名目标编辑必须是对象",
            ));
            continue;
        };
        unknown_keys(edit, &["provider", "model"], &group_path, errors);
        if let Some(provider) = edit.get("provider") {
            check_field_edit(
                provider,
                &format!("{group_path}.provider"),
                EditShape::Text,
                errors,
            );
        }
        if let Some(model) = edit.get("model") {
            check_field_edit(
                model,
                &format!("{group_path}.model"),
                EditShape::Text,
                errors,
            );
        }
    }
}

// ---------------------------------------------------------------------------
// 写：apply
// ---------------------------------------------------------------------------

/// 保存一笔 patch（design §6 / §6.1）。返回值里 `Err` 只用于真正的命令级失败（写盘失败等）；
/// Blocked / Conflict / FileInvalid 都是 `Ok(outcome)`，并附最新快照。
///
/// **不写是闭包的返回值**（`Ok(None)`）：Blocked / Conflict 靠「不返回候选值」保证文件逐字节
/// 不变，而不是靠抛一个内部错误来中止写（[`config::update_json_atomic_strict`] 的契约）。
pub fn apply_at(path: &Path, raw_patch: Value) -> Result<SettingsApplyOutcome, CommandError> {
    let patch = match parse_patch(raw_patch) {
        Ok(patch) => patch,
        Err(errors) => return Ok(outcome_at(path, SettingsApplyStatus::Blocked, errors)),
    };

    let mut stop: Option<ApplyStop> = None;
    let result =
        config::update_json_atomic_strict(path, |value| match plan_and_apply(value, &patch) {
            Ok(()) => Ok(Some(std::mem::take(value))),
            Err(reason) => {
                stop = Some(reason);
                Ok(None)
            }
        });

    match result {
        Ok(Some(_)) => Ok(outcome_at(path, SettingsApplyStatus::Applied, Vec::new())),
        Ok(None) => match stop {
            Some(ApplyStop::Blocked(errors)) => {
                Ok(outcome_at(path, SettingsApplyStatus::Blocked, errors))
            }
            Some(ApplyStop::Conflict) => Ok(outcome_at(
                path,
                SettingsApplyStatus::Conflict,
                vec![field_error(
                    "base_revision",
                    "settings_revision_conflict",
                    "配置文件已在外部修改：请重新载入后再保存，或以本页为准重新应用",
                )],
            )),
            Some(ApplyStop::FileInvalid(message)) => Ok(outcome_at(
                path,
                SettingsApplyStatus::FileInvalid,
                vec![field_error("", "config_parse_failed", message)],
            )),
            None => unreachable!("闭包返回 None 时必然写入了停机原因"),
        },
        Err(error) if error.code == "config_parse_failed" => Ok(outcome_at(
            path,
            SettingsApplyStatus::FileInvalid,
            vec![field_error("", error.code.clone(), error.message.clone())],
        )),
        // 写通道自身失败（建目录 / 写 tmp / rename）：原样上抛，没有可回填的字段。
        Err(error) => Err(error),
    }
}

fn outcome_at(
    path: &Path,
    status: SettingsApplyStatus,
    errors: Vec<SettingsFieldError>,
) -> SettingsApplyOutcome {
    let snapshot = snapshot_at(path);
    SettingsApplyOutcome {
        status,
        warnings: snapshot.diagnostics.clone(),
        snapshot,
        errors,
    }
}

fn plan_and_apply(value: &mut Value, patch: &SettingsPatch) -> Result<(), ApplyStop> {
    // 1–3. 严格读已在锁内完成；这里按装载同一路径解析（结构不符 = 整文件回落 → FileInvalid）。
    let (baseline_config, baseline_diagnostics) =
        config::validate_value(value).map_err(ApplyStop::FileInvalid)?;
    // 4–5. 锁内比对 revision（读、比、写同一把锁，没有 check-then-write 窗口）。
    if revision_of(value) != patch.base_revision {
        return Err(ApplyStop::Conflict);
    }

    let mut candidate = value.clone();
    let mut changes = AppliedChanges::default();
    apply_provider_edits(&mut candidate, patch, &mut changes)?;
    apply_active_provider(&mut candidate, patch, &mut changes)?;
    apply_automation(&mut candidate, patch, &mut changes)?;
    apply_web_access(&mut candidate, patch, &mut changes)?;
    apply_web_origins(&mut candidate, patch, &mut changes)?;
    apply_naming(&mut candidate, patch, &mut changes)?;
    apply_review(&mut candidate, patch, &mut changes)?;
    apply_key_edits(&mut candidate, &patch.key_edits, &mut changes)?;

    // 7–9. 严格复解析 + 非回归判据（candidate × changed paths；不看 baseline 是否已有同一条）。
    let (mut effective, mut diagnostics) =
        config::validate_value(&candidate).map_err(|message| {
            ApplyStop::Blocked(vec![field_error(
                "",
                "settings_patch_invalid",
                format!("保存后的配置无法解析：{message}"),
            )])
        })?;
    // 端点 / 协议实际变化 → 清掉旧的 json_object（design「变更有效端点或协议后，清除旧 JSON
    // 能力」）。清完重新解析一次，让下面的非回归判据与引用完整性复核看到清完后的终态。
    if clear_stale_json_object(&mut candidate, &baseline_config.harness, &effective.harness) {
        (effective, diagnostics) = config::validate_value(&candidate).map_err(|message| {
            ApplyStop::Blocked(vec![field_error(
                "",
                "settings_patch_invalid",
                format!("保存后的配置无法解析：{message}"),
            )])
        })?;
    }
    let violations: Vec<SettingsFieldError> = diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.severity == DiagnosticSeverity::RejectOnWrite)
        .filter(|diagnostic| changes.intersects(diagnostic))
        .map(|diagnostic| {
            field_error(
                diagnostic.path.clone().unwrap_or_default(),
                diagnostic.code.clone(),
                diagnostic.message.clone(),
            )
        })
        .collect();
    if !violations.is_empty() {
        return Err(ApplyStop::Blocked(violations));
    }
    // 通用键编辑的额外判据：本笔**新出现**的任何诊断（含 warning 级的「越界回落默认」）都整笔拒绝——
    // 否则 `editor.font_size = 99` 会被装载期静默回落 15 而文件里写着 99。校验仍只来自
    // `config::validate_value`，这里只做「候选 vs 基线」的集合差。
    if !patch.key_edits.is_empty() {
        let fresh: Vec<SettingsFieldError> = diagnostics
            .iter()
            .filter(|diagnostic| {
                !baseline_diagnostics.iter().any(|known| {
                    known.code == diagnostic.code
                        && known.path == diagnostic.path
                        && known.message == diagnostic.message
                })
            })
            .map(|diagnostic| {
                field_error(
                    diagnostic.path.clone().unwrap_or_default(),
                    diagnostic.code.clone(),
                    diagnostic.message.clone(),
                )
            })
            .collect();
        if !fresh.is_empty() {
            return Err(ApplyStop::Blocked(fresh));
        }
    }

    // 10. 引用完整性复核（只查本笔触碰的引用面：未改路径上的悬空是手改文件的兜底）。
    check_references(&candidate, &effective, &changes)?;

    // 11. 写回候选值；锁与原子写在 update_json_atomic_strict 里。
    *value = candidate;
    Ok(())
}

/// 端点 / 协议实际变化时，清掉该 provider 全部模型的 `json_object` 键（删键 = 恢复默认关）。
/// json_object 的「已核实可用」结论只在「当前端点 + 当前协议」上成立，端点（base_url）或
/// 协议（wire_api）一变，旧的 true 即失效——必须清掉，让用户保存后按新端点重新勾选
/// （design「变更有效端点或协议后，清除旧 JSON 能力」）。
///
/// 「实际变化」按**最终生效值**判，不按 patch 是否触碰该键：`base_url` 写同值、`wire_api`
/// reset（本就缺席）不构成变化，不清；只改别的键（无关保存）也不清。新增 provider 没有旧
/// 端点可比，恒不触发。只动 raw 的 `models` 数组，其余键一律不碰。返回是否真的删过键。
fn clear_stale_json_object(
    candidate: &mut Value,
    baseline: &HarnessConfig,
    after: &HarnessConfig,
) -> bool {
    let mut cleared = false;
    for (id, entry) in &after.providers {
        let endpoint_changed = baseline.providers.get(id).is_some_and(|before| {
            effective_endpoint(before) != effective_endpoint(entry)
                || before.wire_api != entry.wire_api
        });
        if !endpoint_changed {
            continue;
        }
        if clear_provider_json_object(candidate, id) {
            cleared = true;
        }
    }
    cleared
}

/// 请求实际发往的地址（与 `llm::aux_client` 同口径）：trim、去尾斜杠，空值取预设官方地址。
/// 等价写法（加尾斜杠、缺省与显式写官方地址）比较结果相同，不触发清除——与前端
/// `endpointOrProtocolChanged` 的判据一致（REVIEW.md「同一语义两处真源」条）。
fn effective_endpoint(entry: &crate::config::HarnessProviderConfig) -> Option<String> {
    entry
        .base_url
        .as_deref()
        .map(str::trim)
        .filter(|url| !url.is_empty())
        .or_else(|| entry.preset.official_base_url())
        .map(|url| url.trim_end_matches('/').to_string())
}

/// 删掉 `candidate` 里 `harness.providers.<id>.models` 全部项的 `json_object` 键；只在值为
/// `true` 时动（缺席 / false 已是默认关，无需清理）。返回是否真的删过键。
fn clear_provider_json_object(candidate: &mut Value, provider_id: &str) -> bool {
    let Some(models) = candidate
        .get_mut("harness")
        .and_then(|harness| harness.get_mut("providers"))
        .and_then(|providers| providers.get_mut(provider_id))
        .and_then(|entry| entry.get_mut("models"))
        .and_then(Value::as_array_mut)
    else {
        return false;
    };
    let mut cleared = false;
    for item in models.iter_mut() {
        if let Some(map) = item.as_object_mut() {
            if map.get("json_object") == Some(&Value::Bool(true)) {
                map.remove("json_object");
                cleared = true;
            }
        }
    }
    cleared
}

// ---------------------------------------------------------------------------
// 模型设置工具的入口（change add-harness-self-knowledge）：读 / 预览 / 写
// ---------------------------------------------------------------------------

/// 工具侧的一条变更意图：`value = None` 表示删键（恢复默认）。
#[derive(Debug, Clone, PartialEq)]
pub struct KeyChange {
    pub key: String,
    pub value: Option<Value>,
}

/// 预览里的一行「键：旧值 → 新值」。`from` / `to` 是文件值（缺席 = `null`）；`reset` = 删键。
#[derive(Debug, Clone, PartialEq)]
pub struct PlannedChange {
    pub key: String,
    pub from: Value,
    /// 变更前的**生效值**（键缺席时就是出厂默认）：批准卡在文件值缺席时拿它显示旧值。
    pub from_effective: Value,
    pub to: Value,
    pub reset: bool,
    pub applies: crate::settings_guard::Applies,
}

/// 一次预览的结果：落盘所需的 revision 与带旧值断言的编辑清单。
#[derive(Debug, Clone, PartialEq)]
pub struct KeyPlan {
    pub revision: String,
    pub edits: Vec<KeyEdit>,
    pub rows: Vec<PlannedChange>,
}

/// 工具入口的失败形态（回执码由调用方映射）。
#[derive(Debug)]
pub enum KeyToolError {
    Protected(&'static crate::settings_guard::ProtectedKey, String),
    NotWritable(String),
    /// 配置文件本身不可用（JSON 非法 / 结构不符 / 读失败）。
    FileInvalid(String),
    Blocked(Vec<SettingsFieldError>),
    Conflict,
    Write(CommandError),
}

/// 预览（不落盘）：准入 → 读文件值作旧值 → 在克隆上跑同一条 `plan_and_apply`（校验同源）。
pub fn plan_key_changes_at(path: &Path, changes: &[KeyChange]) -> Result<KeyPlan, KeyToolError> {
    use crate::settings_guard::{admit, Admission};
    if changes.is_empty() {
        return Err(KeyToolError::Blocked(vec![field_error(
            "changes",
            "settings_patch_invalid",
            "changes 不能为空",
        )]));
    }
    let mut applies = Vec::new();
    for change in changes {
        match admit(&change.key) {
            Admission::Protected(entry) => {
                return Err(KeyToolError::Protected(entry, change.key.clone()))
            }
            Admission::NotWritable => return Err(KeyToolError::NotWritable(change.key.clone())),
            Admission::Writable { applies: a, .. } => applies.push(a),
        }
    }
    let snapshot = snapshot_at(path);
    let value = match &snapshot.file {
        SettingsFileState::Valid => read_file_value(path).map_err(KeyToolError::Write)?,
        SettingsFileState::Missing => Value::Object(Map::new()),
        SettingsFileState::Invalid { message, .. } => {
            return Err(KeyToolError::FileInvalid(message.clone()))
        }
    };
    let revision = snapshot.revision.clone().ok_or_else(|| {
        KeyToolError::FileInvalid("配置文件当前不可用，无法计算 revision".to_string())
    })?;
    let effective_before = config::validate_value(&value)
        .ok()
        .and_then(|(config, _)| serde_json::to_value(config).ok())
        .unwrap_or(Value::Null);
    let mut edits = Vec::new();
    let mut rows = Vec::new();
    for (change, applies) in changes.iter().zip(applies) {
        let Admission::Writable { tokens, .. } = admit(&change.key) else {
            unreachable!("上面已逐个判过准入");
        };
        let from = value_at(&value, &tokens).cloned().unwrap_or(Value::Null);
        edits.push(KeyEdit {
            key: change.key.clone(),
            value: change.value.clone().unwrap_or(Value::Null),
            remove: change.value.is_none(),
            expect: from.clone(),
        });
        rows.push(PlannedChange {
            key: change.key.clone(),
            from_effective: value_at(&effective_before, &tokens)
                .cloned()
                .unwrap_or(Value::Null),
            from,
            to: change.value.clone().unwrap_or(Value::Null),
            reset: change.value.is_none(),
            applies,
        });
    }
    let mut trial = value.clone();
    let patch = SettingsPatch {
        base_revision: revision.clone(),
        active_provider: None,
        providers: Vec::new(),
        automation: AutomationPatch::default(),
        naming: None,
        review: None,
        web_access: None,
        key_edits: edits.clone(),
    };
    match plan_and_apply(&mut trial, &patch) {
        Ok(()) => Ok(KeyPlan {
            revision,
            edits,
            rows,
        }),
        Err(ApplyStop::Blocked(errors)) => Err(KeyToolError::Blocked(errors)),
        Err(ApplyStop::Conflict) => Err(KeyToolError::Conflict),
        Err(ApplyStop::FileInvalid(message)) => Err(KeyToolError::FileInvalid(message)),
    }
}

/// 批准后落盘：走 [`apply_at`]（同一把锁、同一校验源）；旧值断言在锁内复核。
pub fn apply_key_plan_at(
    path: &Path,
    plan: &KeyPlan,
) -> Result<SettingsApplyOutcome, CommandError> {
    let raw = serde_json::json!({
        "base_revision": plan.revision,
        "key_edits": plan.edits,
    });
    apply_at(path, raw)
}

fn read_file_value(path: &Path) -> Result<Value, CommandError> {
    let text = std::fs::read_to_string(path).map_err(|error| {
        CommandError::new("config_read_failed", format!("无法读取配置文件：{error}"))
    })?;
    serde_json::from_str(&text).map_err(|error| {
        CommandError::new(
            "config_invalid_json",
            format!("配置文件不是合法 JSON：{error}"),
        )
    })
}

/// `settings_read` 的一行。
#[derive(Debug, Clone, PartialEq)]
pub struct KeyReading {
    pub key: String,
    pub effective: Value,
    pub file: Value,
    pub applies: Option<crate::settings_guard::Applies>,
    pub protected: bool,
}

/// 密钥只回末 4 位（沿用设置面 `api_key_hint` 的口径）。
fn is_secret_key(key: &str) -> bool {
    crate::settings_guard::pattern_matches("harness.providers.*.api_key", key)
        || key == "harness.web_access.tavily.api_key"
}

/// 密钥脱敏：叶子本身是密钥键，或对象里名为 `api_key` 的字符串，只留末 4 位（容器键如 `harness.providers`
/// 整表读取时同样安全）。
fn redact_secrets(value: Value, leaf_is_secret: bool) -> Value {
    match value {
        Value::String(text) if leaf_is_secret && !text.trim().is_empty() => {
            Value::String(api_key_hint(&text).unwrap_or_default())
        }
        Value::Object(map) => Value::Object(
            map.into_iter()
                .map(|(name, item)| {
                    let secret = name == "api_key";
                    (name, redact_secrets(item, secret))
                })
                .collect(),
        ),
        other => other,
    }
}

/// 读若干键的「生效值 + 文件值」。`keys = None` 时列出全部可读键（具体白名单键 + 受保护键 + 每个已配置
/// provider 的 model）。准入表之外的键（`last_vault` 等）MUST NOT 读：回 `NotWritable` 同形错误由调用方说明。
pub fn read_keys_at(path: &Path, keys: Option<&[String]>) -> Result<Vec<KeyReading>, KeyToolError> {
    use crate::settings_guard::{admit, Admission, PROTECTED, WRITABLE};
    let snapshot = snapshot_at(path);
    let file_value = match &snapshot.file {
        SettingsFileState::Valid => read_file_value(path).map_err(KeyToolError::Write)?,
        SettingsFileState::Missing => Value::Object(Map::new()),
        SettingsFileState::Invalid { message, .. } => {
            return Err(KeyToolError::FileInvalid(message.clone()))
        }
    };
    let effective = config::validate_value(&file_value)
        .map(|(config, _)| serde_json::to_value(config).unwrap_or(Value::Null))
        .map_err(KeyToolError::FileInvalid)?;
    let listed: Vec<String> = match keys {
        Some(keys) => keys.to_vec(),
        None => {
            let mut all: Vec<String> = WRITABLE
                .iter()
                .map(|entry| entry.pattern)
                .chain(PROTECTED.iter().map(|entry| entry.pattern))
                .filter(|pattern| !pattern.contains('*'))
                .filter(|pattern| !is_secret_key(pattern))
                .map(str::to_string)
                .collect();
            if let Some(providers) = file_value
                .get("harness")
                .and_then(|harness| harness.get("providers"))
                .and_then(Value::as_object)
            {
                all.extend(
                    providers
                        .keys()
                        .map(|id| format!("harness.providers.{id}.model")),
                );
            }
            all.sort();
            all.dedup();
            all
        }
    };
    let mut readings = Vec::new();
    for key in listed {
        let (tokens, applies, protected) = match admit(&key) {
            Admission::Writable { applies, tokens } => (tokens, Some(applies), false),
            Admission::Protected(_) => {
                // 受保护键可读（只读不改）；路径段按点分，密钥键下面单独打码。
                let tokens = key.split('.').map(str::to_string).collect();
                (tokens, None, true)
            }
            Admission::NotWritable => return Err(KeyToolError::NotWritable(key)),
        };
        let mask = |value: Value| -> Value { redact_secrets(value, is_secret_key(&key)) };
        readings.push(KeyReading {
            effective: mask(
                value_at(&effective, &tokens)
                    .cloned()
                    .unwrap_or(Value::Null),
            ),
            file: mask(
                value_at(&file_value, &tokens)
                    .cloned()
                    .unwrap_or(Value::Null),
            ),
            key,
            applies,
            protected,
        });
    }
    Ok(readings)
}

/// 应用通用键编辑到候选值（准入在这里再判一次：受保护 / 白名单外一律 Blocked）。
fn apply_key_edits(
    candidate: &mut Value,
    edits: &[KeyEdit],
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    use crate::settings_guard::{admit, Admission};
    for edit in edits {
        let tokens = match admit(&edit.key) {
            Admission::Writable { tokens, .. } => tokens,
            Admission::Protected(_) => {
                return Err(ApplyStop::Blocked(vec![field_error(
                    edit.key.clone(),
                    "settings_key_protected",
                    format!("{} 是受保护键，设置通道不接受", edit.key),
                )]))
            }
            Admission::NotWritable => {
                return Err(ApplyStop::Blocked(vec![field_error(
                    edit.key.clone(),
                    "settings_key_not_writable",
                    format!("{} 不在设置通道的开放键里", edit.key),
                )]))
            }
        };
        let current = value_at(candidate, &tokens).cloned().unwrap_or(Value::Null);
        if current != edit.expect {
            return Err(ApplyStop::Conflict);
        }
        // provider 生效模型切换：只要求 provider 已存在（不得借此新建 provider 结构）；模型 id 合法性交给装载校验。
        if tokens.len() == 4 && tokens[1] == "providers" && tokens[3] == "model" && !edit.remove {
            require_provider_exists(candidate, &tokens[2], &edit.key)?;
        }
        if edit.remove {
            remove_value_at(candidate, &tokens);
        } else {
            set_value_at(candidate, &tokens, edit.value.clone(), &edit.key)?;
        }
        changes.field(tokens.join("."));
    }
    Ok(())
}

/// provider 生效模型切换只改已存在的 provider：缺席时拒绝（`set_value_at` 会顺手建出缺失的上层，那等于经
/// 这条路径新增 provider 结构，而 provider 的增删属于受保护键）。模型 id 是否合法**不在这里判**——
/// 装载期的判据（`config::validate_value`：清单非空而不含该 id 时的 `harness_model_not_declared`）经
/// 「本笔新出现的诊断即拒」兜底，只有一个校验源。
fn require_provider_exists(candidate: &Value, provider: &str, key: &str) -> Result<(), ApplyStop> {
    let exists = candidate
        .get("harness")
        .and_then(|harness| harness.get("providers"))
        .and_then(|providers| providers.get(provider))
        .is_some_and(Value::is_object);
    if exists {
        Ok(())
    } else {
        Err(ApplyStop::Blocked(vec![field_error(
            key,
            "settings_provider_not_found",
            format!("provider {provider} 不存在，无法切换它的生效模型"),
        )]))
    }
}

fn value_at<'a>(value: &'a Value, tokens: &[String]) -> Option<&'a Value> {
    let mut cursor = value;
    for token in tokens {
        cursor = cursor.as_object()?.get(token)?;
    }
    Some(cursor)
}

fn set_value_at(
    value: &mut Value,
    tokens: &[String],
    new: Value,
    key: &str,
) -> Result<(), ApplyStop> {
    let mut cursor = value;
    let mut new = Some(new);
    for (index, token) in tokens.iter().enumerate() {
        let Some(object) = cursor.as_object_mut() else {
            return Err(ApplyStop::Blocked(vec![field_error(
                key,
                "settings_patch_invalid",
                format!("{key} 的上层不是对象，无法写入"),
            )]));
        };
        if index + 1 == tokens.len() {
            object.insert(token.clone(), new.take().expect("只在末段取一次"));
            return Ok(());
        }
        cursor = object
            .entry(token.clone())
            .or_insert_with(|| Value::Object(Map::new()));
        if cursor.is_null() {
            *cursor = Value::Object(Map::new());
        }
    }
    Ok(())
}

/// 删键：上层缺席时什么都不做（「恢复默认」= 保持没有这个键）。
fn remove_value_at(value: &mut Value, tokens: &[String]) {
    let Some((last, parents)) = tokens.split_last() else {
        return;
    };
    let mut cursor = value;
    for token in parents {
        match cursor
            .as_object_mut()
            .and_then(|object| object.get_mut(token))
        {
            Some(next) => cursor = next,
            None => return,
        }
    }
    if let Some(object) = cursor.as_object_mut() {
        object.remove(last);
    }
}

fn harness_object_mut(value: &mut Value) -> &mut Map<String, Value> {
    if !value.get("harness").is_some_and(Value::is_object) {
        value["harness"] = Value::Object(Map::new());
    }
    value["harness"]
        .as_object_mut()
        .expect("上面刚填过 harness 对象")
}

/// 已存在的表（只用于 `Reset` 删键）：表缺席时不创建空对象——「恢复默认」的语义是
/// 「保持没有这个键」，不是往文件里塞一句 `{}`。
fn existing_table_mut<'a>(
    value: &'a mut Value,
    table: Option<&str>,
) -> Option<&'a mut Map<String, Value>> {
    let harness = value.get_mut("harness").and_then(Value::as_object_mut)?;
    match table {
        None => Some(harness),
        Some(table) => harness.get_mut(table).and_then(Value::as_object_mut),
    }
}

fn providers_mut(value: &mut Value) -> Result<&mut Map<String, Value>, ApplyStop> {
    let harness = harness_object_mut(value);
    if !harness.get("providers").is_some_and(Value::is_object) {
        harness.insert("providers".to_string(), Value::Object(Map::new()));
    }
    harness
        .get_mut("providers")
        .and_then(Value::as_object_mut)
        .ok_or_else(|| {
            ApplyStop::Blocked(vec![field_error(
                "harness.providers",
                "settings_patch_invalid",
                "harness.providers 不是对象，无法应用 provider 编辑",
            )])
        })
}

fn effective_harness(value: &Value) -> Result<HarnessConfig, ApplyStop> {
    config::validate_value(value)
        .map(|(config, _)| config.harness)
        .map_err(|message| {
            ApplyStop::Blocked(vec![field_error(
                "",
                "settings_patch_invalid",
                format!("配置无法解析：{message}"),
            )])
        })
}

fn apply_provider_edits(
    value: &mut Value,
    patch: &SettingsPatch,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    let deleted_ids: Vec<&str> = patch
        .providers
        .iter()
        .filter_map(|edit| match edit {
            ProviderEdit::Delete { id, .. } => Some(id.as_str()),
            _ => None,
        })
        .collect();

    // 6.1 Add（先于 Update / Delete）：id 规则、保留 id、已存在（**含本笔要删的条目**）。
    for (index, edit) in patch.providers.iter().enumerate() {
        let ProviderEdit::Add { id, preset } = edit else {
            continue;
        };
        if !provider_id_valid(id) {
            return Err(ApplyStop::Blocked(vec![field_error(
                format!("providers[{index}].id"),
                "settings_provider_id_invalid",
                format!(
                    "provider id \"{id}\" 非法：只能用小写字母 / 数字 / - / _，首字符必须是字母或数字，至多 32 字符、不含点"
                ),
            )]));
        }
        if id == RESERVED_PROVIDER_ID {
            return Err(ApplyStop::Blocked(vec![field_error(
                format!("providers[{index}].id"),
                "settings_provider_reserved_id",
                format!("{RESERVED_PROVIDER_ID} 是验收专用的保留 id，不能新增"),
            )]));
        }
        let exists = providers_mut(value)?.contains_key(id);
        if exists || deleted_ids.contains(&id.as_str()) {
            return Err(ApplyStop::Blocked(vec![field_error(
                format!("providers[{index}].id"),
                "settings_provider_id_duplicate",
                format!(
                    "provider id \"{id}\" 已存在（或被本笔删除）：新增 MUST NOT 复用同一笔里删掉的 id，请拆成两次保存"
                ),
            )]));
        }
        let mut entry = Map::new();
        entry.insert(
            "preset".to_string(),
            Value::String(preset.as_str().to_string()),
        );
        providers_mut(value)?.insert(id.clone(), Value::Object(entry));
        changes.entry(format!("harness.providers.{id}"));
    }

    // 6.2 Update：id 必须仍是**有效条目**（装载期被忽略的条目不可经设置面编辑）。
    for edit in &patch.providers {
        let ProviderEdit::Update {
            id,
            api_key,
            models,
            base_url,
            wire_api,
        } = edit
        else {
            continue;
        };
        let effective = effective_harness(value)?;
        if !effective.providers.contains_key(id) {
            return Err(ApplyStop::Blocked(vec![field_error(
                format!("harness.providers.{id}"),
                "settings_provider_not_found",
                format!("provider \"{id}\" 不存在或已被装载期忽略，无法编辑"),
            )]));
        }
        let entry = providers_mut(value)?
            .get_mut(id)
            .and_then(Value::as_object_mut)
            .ok_or_else(|| {
                ApplyStop::Blocked(vec![field_error(
                    format!("harness.providers.{id}"),
                    "settings_provider_not_found",
                    format!("provider \"{id}\" 不是对象，无法编辑"),
                )])
            })?;
        let mut touched = false;
        if let Some(edit) = api_key {
            match edit {
                ApiKeyEdit::Replace(api_key) => {
                    entry.insert("api_key".to_string(), Value::String(api_key.clone()));
                }
                ApiKeyEdit::Clear => {
                    entry.remove("api_key");
                }
            }
            changes.field(format!("harness.providers.{id}.api_key"));
            touched = true;
        }
        if let Some(models) = models {
            let current = entry
                .get("models")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            entry.insert(
                "models".to_string(),
                Value::Array(merge_model_inputs(models, &current)),
            );
            changes.field(format!("harness.providers.{id}.models"));
            touched = true;
        }
        if let Some(edit) = base_url {
            match edit {
                FieldEdit::Set(base_url) => {
                    entry.insert("base_url".to_string(), Value::String(base_url.clone()));
                }
                FieldEdit::Reset => {
                    entry.remove("base_url");
                }
            }
            changes.field(format!("harness.providers.{id}.base_url"));
            touched = true;
        }
        if let Some(edit) = wire_api {
            match edit {
                FieldEdit::Set(wire_api) => {
                    entry.insert(
                        "wire_api".to_string(),
                        Value::String(wire_api.as_str().to_string()),
                    );
                }
                FieldEdit::Reset => {
                    entry.remove("wire_api");
                }
            }
            changes.field(format!("harness.providers.{id}.wire_api"));
            touched = true;
        }
        if touched {
            changes.note_entry(format!("harness.providers.{id}"));
        }
    }

    // 6.3 Delete：按锁内构造的 candidate 计算引用与替代目标（不信前端草稿）。
    let deletes: Vec<ProviderDeleteRef<'_>> = patch
        .providers
        .iter()
        .enumerate()
        .filter_map(|(index, edit)| match edit {
            ProviderEdit::Delete {
                id,
                active_after,
                session_naming_after,
                attachment_naming_after,
                review_after,
            } => Some(ProviderDeleteRef {
                index,
                id: id.as_str(),
                active_after: active_after.as_ref(),
                session_naming_after: session_naming_after.as_ref(),
                attachment_naming_after: attachment_naming_after.as_ref(),
                review_after: review_after.as_ref(),
            }),
            _ => None,
        })
        .collect();
    for ProviderDeleteRef {
        index,
        id,
        active_after,
        session_naming_after: session_after,
        attachment_naming_after: attachment_after,
        review_after,
    } in deletes
    {
        // mock 是验收专用的保留 id：设置面不呈现、不可新增、也不可删除（design §2.2/§2.3，
        // settings spec「mock 不可经面板新增或删除」）。与 Add 分支用同一条 code。
        if id == RESERVED_PROVIDER_ID {
            return Err(ApplyStop::Blocked(vec![field_error(
                format!("providers[{index}].id"),
                "settings_provider_reserved_id",
                format!("{RESERVED_PROVIDER_ID} 是验收专用的保留 id，不能删除"),
            )]));
        }
        let effective = effective_harness(value)?;
        // 删除的对象是**文件里的条目**，不是「有效条目」：装载期被忽略的坏条目也必须能删
        // （设置面只能删它或去配置文件修，design §6.6）。Update 相反，只接受有效条目。
        let exists = raw_harness(value)
            .and_then(|harness| harness.get("providers"))
            .and_then(Value::as_object)
            .is_some_and(|providers| providers.contains_key(id));
        if !exists {
            return Err(ApplyStop::Blocked(vec![field_error(
                format!("harness.providers.{id}"),
                "settings_provider_not_found",
                format!("provider \"{id}\" 不存在，无法删除"),
            )]));
        }
        // 可替代候选 = 其余合法条目，排除 mock 与装载期被忽略的条目，也排除本笔要删的其它 id。
        let candidates: Vec<String> = effective
            .providers
            .iter()
            .filter(|(other, entry)| {
                other.as_str() != id
                    && !deleted_ids.contains(&other.as_str())
                    && entry.preset != ProviderPreset::Mock
            })
            .map(|(other, _)| other.clone())
            .collect();
        let deleting_active = effective.provider == id;
        // raw `harness.provider` 也参与判断：它可能指向一个被装载期忽略的条目（此时 effective
        // active 已回退到别的 provider）。删除该条目时不清 raw 值就会留下悬空硬引用
        // （design §4.1「删除后 MUST NOT 留下任何硬引用」）。
        let deleting_raw_active =
            raw_trimmed(raw_harness(value), "provider").as_deref() == Some(id);

        if let Some(after) = active_after {
            if !candidates.contains(after) {
                return Err(ApplyStop::Blocked(vec![field_error(
                    "harness.provider",
                    "settings_active_provider_missing",
                    format!("替代的当前使用项 \"{after}\" 不是可用的 provider"),
                )]));
            }
        }
        // 命名目标「跟随当前」是否**实际换目标**，只看本笔删除后生效 active 是否变化（design
        // §4.1）：它与「被删 id 是否等于删除前的生效 active」不是同一件事——raw active 悬空时
        // 用 `active_after` 重定向会把生效 active 从回退项改到另一个 provider，跟随目标的 model
        // 覆盖同样属于旧 provider 的清单，必须清除；而只清除 raw active（不带替代目标）时生效
        // active 不变，MUST NOT 多清。
        let previous_active = effective.provider.clone();
        let mut next_active = previous_active.clone();
        if deleting_active {
            match active_after {
                Some(after) => {
                    harness_object_mut(value)
                        .insert("provider".to_string(), Value::String(after.clone()));
                    next_active = after.clone();
                    changes.field("harness.provider");
                }
                None if candidates.is_empty() => {
                    harness_object_mut(value).remove("provider");
                    next_active.clear();
                    changes.field("harness.provider");
                }
                None => {
                    return Err(ApplyStop::Blocked(vec![field_error(
                        "harness.provider",
                        "settings_provider_delete_active_requires_target",
                        format!(
                            "provider \"{id}\" 是当前使用项：删除前必须选择替代 provider（可选：{}）",
                            candidates.join("、")
                        ),
                    )]));
                }
            }
        } else if deleting_raw_active {
            // raw active 指向被删条目、但它已不是生效 active（装载期把悬空值回退了）：必须清除
            // 或重定向这个 raw 值，否则 Applied 之后 `harness.provider` 仍指向刚删掉的 id。
            match active_after {
                Some(after) => {
                    harness_object_mut(value)
                        .insert("provider".to_string(), Value::String(after.clone()));
                    next_active = after.clone();
                }
                None => {
                    harness_object_mut(value).remove("provider");
                }
            }
            changes.field("harness.provider");
        } else if let Some(after) = active_after {
            // 非当前使用项的删除不必带替代目标；带了就按显式意图切换 active。
            harness_object_mut(value).insert("provider".to_string(), Value::String(after.clone()));
            next_active = after.clone();
            changes.field("harness.provider");
        }
        let active_target_changed = next_active != previous_active;

        for (kind, after) in [
            (NamingKind::Session, session_after),
            (NamingKind::Attachment, attachment_after),
            (NamingKind::Review, review_after),
        ] {
            apply_naming_delete(
                value,
                kind,
                id,
                after,
                &candidates,
                active_target_changed,
                changes,
            )?;
        }

        providers_mut(value)?.remove(id);
        changes.entry(format!("harness.providers.{id}"));
    }

    Ok(())
}

fn apply_naming_delete(
    value: &mut Value,
    kind: NamingKind,
    deleted_id: &str,
    after: Option<&NamingRetarget>,
    candidates: &[String],
    active_target_changed: bool,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    // 替代目标本身的合法性先于「当前是否引用」判定：给了一个不存在的 / 等于被删 id / mock 的
    // 目标属于无效输入，MUST NOT 因为该组当前恰好没有显式引用就被静默吞掉（design §4.2）。
    if let Some(NamingRetarget::Provider(target)) = after {
        if target == deleted_id || !candidates.contains(target) {
            return Err(ApplyStop::Blocked(vec![field_error(
                kind.provider_path(),
                "settings_naming_target_missing",
                format!(
                    "{}的新目标 \"{target}\" 不是可用的 provider（可选：{}）",
                    kind.label(),
                    candidates.join("、")
                ),
            )]));
        }
    }
    let current = raw_naming_provider(value, kind);
    if current.as_deref() == Some(deleted_id) {
        match after {
            Some(NamingRetarget::FollowActive) => {
                let table = naming_table_mut(value, kind)?;
                table.remove("provider");
                table.remove("model");
                changes.field(kind.provider_path());
                changes.field(kind.model_path());
            }
            Some(NamingRetarget::Provider(target)) => {
                let table = naming_table_mut(value, kind)?;
                table.insert("provider".to_string(), Value::String(target.clone()));
                // model 覆盖属于旧 provider 的清单：目标变化即清除（design §4.1）。
                table.remove("model");
                changes.field(kind.provider_path());
                changes.field(kind.model_path());
            }
            None => {
                return Err(ApplyStop::Blocked(vec![field_error(
                    kind.provider_path(),
                    "settings_provider_delete_referenced",
                    format!(
                        "provider \"{deleted_id}\" 正被{}使用：删除前必须选择「跟随当前 provider」或另一个替代目标",
                        kind.label()
                    ),
                )]));
            }
        }
    } else if active_target_changed && current.is_none() {
        // 目标是「跟随当前」且本笔删除**实际改变了生效 active**（含删 active、以及 raw active
        // 悬空时用 active_after 重定向）：目标隐式变化，清除属于旧 provider 的 model 覆盖。
        // 只在该键确实存在时动表——否则会往一份没有命名节的文件里塞一句空对象。
        let has_model =
            raw_naming_table(value, kind).is_some_and(|table| table.contains_key("model"));
        if has_model {
            if let Some(table) = existing_table_mut(value, Some(kind.table())) {
                table.remove("model");
            }
            changes.field(kind.model_path());
        }
    }
    Ok(())
}

fn naming_table_mut(
    value: &mut Value,
    kind: NamingKind,
) -> Result<&mut Map<String, Value>, ApplyStop> {
    let harness = harness_object_mut(value);
    let key = kind.table();
    if !harness.get(key).is_some_and(Value::is_object) {
        // 两张命名表是结构化字段：非对象在装载期就是整文件回落，这里只会是缺席。
        harness.insert(key.to_string(), Value::Object(Map::new()));
    }
    harness
        .get_mut(key)
        .and_then(Value::as_object_mut)
        .ok_or_else(|| {
            ApplyStop::Blocked(vec![field_error(
                format!("harness.{key}"),
                "settings_patch_invalid",
                format!("harness.{key} 不是对象，无法编辑命名目标"),
            )])
        })
}

fn merge_model_inputs(inputs: &[ModelInput], current: &[Value]) -> Vec<Value> {
    inputs
        .iter()
        .map(|input| {
            let mut merged = Map::new();
            merged.insert("id".to_string(), Value::String(input.id.clone()));
            merged.insert("effort".to_string(), Value::Bool(input.effort));
            merged.insert("vision".to_string(), Value::Bool(input.vision));
            merged.insert("window".to_string(), Value::Number(input.window.into()));
            merged.insert("json_object".to_string(), Value::Bool(input.json_object));
            // 未知子键：按 id 在**当前 raw 清单**里找第一条全等项，把已知字段之外的键
            // 原样并入（design §6.5）；新增 id / 重命名 = 新条目，不复制旧键。
            if let Some(previous) = current.iter().find_map(|item| {
                let object = item.as_object()?;
                (object.get("id").and_then(Value::as_str) == Some(input.id.as_str()))
                    .then_some(object)
            }) {
                for (key, field) in previous {
                    if matches!(
                        key.as_str(),
                        "id" | "effort" | "vision" | "window" | "json_object"
                    ) {
                        continue;
                    }
                    merged.insert(key.clone(), field.clone());
                }
            }
            Value::Object(merged)
        })
        .collect()
}

fn apply_active_provider(
    value: &mut Value,
    patch: &SettingsPatch,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    let Some(edit) = &patch.active_provider else {
        return Ok(());
    };
    match edit {
        FieldEdit::Set(id) => {
            let effective = effective_harness(value)?;
            if !effective.providers.contains_key(id) {
                return Err(ApplyStop::Blocked(vec![field_error(
                    "harness.provider",
                    "settings_active_provider_missing",
                    format!("provider \"{id}\" 不是有效条目，不能设为当前使用"),
                )]));
            }
            harness_object_mut(value).insert("provider".to_string(), Value::String(id.clone()));
        }
        FieldEdit::Reset => {
            if let Some(harness) = value.get_mut("harness").and_then(Value::as_object_mut) {
                harness.remove("provider");
            }
        }
    }
    changes.field("harness.provider");
    Ok(())
}

fn apply_automation(
    value: &mut Value,
    patch: &SettingsPatch,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    let automation = &patch.automation;
    if let Some(edit) = &automation.auto_compact {
        apply_harness_flag(value, None, "auto_compact", edit)?;
        changes.field("harness.auto_compact");
    }
    for (table, edit) in [
        ("session_naming", &automation.session_naming),
        ("attachment_naming", &automation.attachment_naming),
    ] {
        if let Some(edit) = edit {
            apply_harness_flag(value, Some(table), "enabled", edit)?;
            changes.field(format!("harness.{table}.enabled"));
        }
    }
    if let Some(edit) = &automation.subagents {
        let harness = harness_object_mut(value);
        match edit {
            FieldEdit::Set(enabled) => {
                if !harness.get("subagents").is_some_and(Value::is_object) {
                    if harness.contains_key("subagents") {
                        // 错形状的整节：不静默覆盖用户的（坏）数据，让用户先去文件里修。
                        return Err(ApplyStop::Blocked(vec![field_error(
                            "harness.subagents",
                            "settings_patch_invalid",
                            "harness.subagents 不是对象，无法只改 enabled；请先在配置文件中修正该节",
                        )]));
                    }
                    harness.insert("subagents".to_string(), Value::Object(Map::new()));
                }
                harness
                    .get_mut("subagents")
                    .and_then(Value::as_object_mut)
                    .expect("上面刚填过")
                    .insert("enabled".to_string(), Value::Bool(*enabled));
            }
            FieldEdit::Reset => {
                if let Some(table) = harness.get_mut("subagents").and_then(Value::as_object_mut) {
                    table.remove("enabled");
                }
            }
        }
        changes.field("harness.subagents.enabled");
    }
    Ok(())
}

fn apply_harness_flag(
    value: &mut Value,
    table: Option<&str>,
    key: &str,
    edit: &FieldEdit<bool>,
) -> Result<(), ApplyStop> {
    match edit {
        FieldEdit::Set(enabled) => {
            let harness = harness_object_mut(value);
            let target = match table {
                None => harness,
                Some(table) => {
                    if !harness.get(table).is_some_and(Value::is_object) {
                        harness.insert(table.to_string(), Value::Object(Map::new()));
                    }
                    harness
                        .get_mut(table)
                        .and_then(Value::as_object_mut)
                        .expect("上面刚填过")
                }
            };
            target.insert(key.to_string(), Value::Bool(*enabled));
        }
        FieldEdit::Reset => {
            if let Some(target) = existing_table_mut(value, table) {
                target.remove(key);
            }
        }
    }
    Ok(())
}

fn apply_web_access(
    value: &mut Value,
    patch: &SettingsPatch,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    let Some(patch) = &patch.web_access else {
        return Ok(());
    };
    if let Some(edit) = &patch.enabled {
        match edit {
            FieldEdit::Set(enabled) => {
                web_table_for_set(value).insert("enabled".to_string(), Value::Bool(*enabled));
            }
            FieldEdit::Reset => {
                if let Some(table) = existing_table_mut(value, Some("web_access")) {
                    table.remove("enabled");
                }
            }
        }
        changes.field("harness.web_access.enabled");
    }
    if let Some(edit) = &patch.approval {
        match edit {
            FieldEdit::Set(approval) => {
                let raw = match approval {
                    WebApproval::AllowAll => "allow_all",
                    WebApproval::Ask => "ask",
                };
                web_table_for_set(value)
                    .insert("approval".to_string(), Value::String(raw.to_string()));
            }
            FieldEdit::Reset => {
                if let Some(table) = existing_table_mut(value, Some("web_access")) {
                    table.remove("approval");
                }
            }
        }
        changes.field("harness.web_access.approval");
    }
    if let Some(edit) = &patch.backend {
        match edit {
            FieldEdit::Set(backend) => {
                web_table_for_set(value).insert(
                    "backend".to_string(),
                    Value::String(backend.as_str().to_string()),
                );
            }
            FieldEdit::Reset => {
                if let Some(table) = existing_table_mut(value, Some("web_access")) {
                    table.remove("backend");
                }
            }
        }
        changes.field("harness.web_access.backend");
    }
    if let Some(edit) = &patch.tavily_api_key {
        match edit {
            ApiKeyEdit::Replace(api_key) => {
                let table = web_table_for_set(value);
                if !table.get("tavily").is_some_and(Value::is_object) {
                    table.insert("tavily".to_string(), Value::Object(Map::new()));
                }
                table
                    .get_mut("tavily")
                    .and_then(Value::as_object_mut)
                    .expect("上面刚填过 tavily 对象")
                    .insert("api_key".to_string(), Value::String(api_key.clone()));
            }
            ApiKeyEdit::Clear => {
                if let Some(tavily) = existing_table_mut(value, Some("web_access"))
                    .and_then(|table| table.get_mut("tavily"))
                    .and_then(Value::as_object_mut)
                {
                    tavily.remove("api_key");
                }
            }
        }
        // 明文存储（配置即数据）；写通道只动这一个键，不改另一后端与其它配置。
        changes.field("harness.web_access.tavily.api_key");
    }
    Ok(())
}

fn web_table_for_set(value: &mut Value) -> &mut Map<String, Value> {
    let harness = harness_object_mut(value);
    if !harness.get("web_access").is_some_and(Value::is_object) {
        harness.insert("web_access".to_string(), Value::Object(Map::new()));
    }
    harness
        .get_mut("web_access")
        .and_then(Value::as_object_mut)
        .expect("上面刚填过 web_access 对象")
}

fn apply_web_origins(
    value: &mut Value,
    patch: &SettingsPatch,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    let Some(patch) = &patch.web_access else {
        return Ok(());
    };
    let clear = patch.clear_origins == Some(true);
    if clear && (patch.add_origin.is_some() || patch.remove_origin.is_some()) {
        return Err(ApplyStop::Blocked(vec![field_error(
            "web_access.clear_origins",
            "settings_patch_invalid",
            "clear_origins 不得与 add_origin / remove_origin 同 patch；请拆成两次保存",
        )]));
    }
    let add = patch
        .add_origin
        .as_deref()
        .map(|raw| {
            Origin::from_url(raw).map_err(|reason| {
                ApplyStop::Blocked(vec![field_error(
                    "web_access.add_origin",
                    "settings_web_origin_invalid",
                    format!("origin 非法：{reason}"),
                )])
            })
        })
        .transpose()?;
    let remove = patch
        .remove_origin
        .as_deref()
        .map(|raw| {
            Origin::from_url(raw).map_err(|reason| {
                ApplyStop::Blocked(vec![field_error(
                    "web_access.remove_origin",
                    "settings_web_origin_invalid",
                    format!("origin 非法：{reason}"),
                )])
            })
        })
        .transpose()?;
    if add
        .as_ref()
        .zip(remove.as_ref())
        .is_some_and(|(add, remove)| add == remove)
    {
        return Err(ApplyStop::Blocked(vec![field_error(
            "web_access.remove_origin",
            "settings_patch_invalid",
            "同一规范 origin 不得同时 add_origin / remove_origin；请拆成两次保存",
        )]));
    }
    if add.is_none() && remove.is_none() && !clear {
        return Ok(());
    }

    // 存放位置：`harness.web_access.origin_deny`（change replace-permission-modes-with-review-tiers-dec12 裁决点 1：
    // Web 访问是全局设置，不进 vault 策略）。旧位置 `harness.permissions.deny` 随该键退役，不再读写、不迁移。
    let malformed = || {
        ApplyStop::Blocked(vec![field_error(
            "harness.web_access.origin_deny",
            "settings_patch_invalid",
            "harness.web_access / origin_deny 形状非法；不会重置或覆盖原值",
        )])
    };
    if value
        .get("harness")
        .is_some_and(|harness| !harness.is_object())
    {
        return Err(malformed());
    }
    if value
        .get("harness")
        .and_then(|harness| harness.get("web_access"))
        .is_some_and(|web| !web.is_object())
    {
        return Err(malformed());
    }
    if value
        .get("harness")
        .and_then(|harness| harness.get("web_access"))
        .and_then(|web| web.get("origin_deny"))
        .is_some_and(|deny| !deny.is_array())
    {
        return Err(malformed());
    }

    if let Some(origin) = add {
        let rule = origin.deny_rule();
        let web = web_table_for_set(value);
        if !web.get("origin_deny").is_some_and(Value::is_array) {
            web.insert("origin_deny".to_string(), Value::Array(Vec::new()));
        }
        let deny = web
            .get_mut("origin_deny")
            .and_then(Value::as_array_mut)
            .expect("上面刚填过 origin_deny 数组");
        if !deny.iter().any(|entry| entry.as_str() == Some(&rule)) {
            deny.push(Value::String(rule));
        }
    }
    if let Some(origin) = remove {
        if let Some(deny) = value
            .get_mut("harness")
            .and_then(|harness| harness.get_mut("web_access"))
            .and_then(|web| web.get_mut("origin_deny"))
            .and_then(Value::as_array_mut)
        {
            let rule = origin.deny_rule();
            deny.retain(|entry| entry.as_str() != Some(&rule));
        }
    }
    if clear {
        if let Some(deny) = value
            .get_mut("harness")
            .and_then(|harness| harness.get_mut("web_access"))
            .and_then(|web| web.get_mut("origin_deny"))
            .and_then(Value::as_array_mut)
        {
            deny.retain(|entry| {
                entry
                    .as_str()
                    .and_then(Origin::from_canonical_deny_rule)
                    .is_none()
            });
        }
    }
    changes.field("harness.web_access.origin_deny");
    Ok(())
}

/// 审查目标的 patch 应用：复用 apply_naming_edit（同一套 provider 先 / model 后、换 provider
/// 清 model、model 按新目标清单校验的规则），只是表名是 review、没有 enabled 开关。
fn apply_review(
    value: &mut Value,
    patch: &SettingsPatch,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    let Some(edit) = &patch.review else {
        return Ok(());
    };
    apply_naming_edit(value, NamingKind::Review, edit, changes)
}

fn apply_naming(
    value: &mut Value,
    patch: &SettingsPatch,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    let Some(naming) = &patch.naming else {
        return Ok(());
    };
    if let Some(edit) = &naming.session {
        apply_naming_edit(value, NamingKind::Session, edit, changes)?;
    }
    if let Some(edit) = &naming.attachment {
        apply_naming_edit(value, NamingKind::Attachment, edit, changes)?;
    }
    Ok(())
}

fn apply_naming_edit(
    value: &mut Value,
    kind: NamingKind,
    edit: &NamingEdit,
    changes: &mut AppliedChanges,
) -> Result<(), ApplyStop> {
    // provider 先：换目标会清除旧的 model 覆盖。
    if let Some(provider_edit) = &edit.provider {
        match provider_edit {
            FieldEdit::Set(id) => {
                let effective = effective_harness(value)?;
                let Some(entry) = effective.providers.get(id) else {
                    return Err(ApplyStop::Blocked(vec![field_error(
                        kind.provider_path(),
                        "settings_naming_target_missing",
                        format!("{}的目标 provider \"{id}\" 不是有效条目", kind.label()),
                    )]));
                };
                if entry.preset == ProviderPreset::Mock {
                    return Err(ApplyStop::Blocked(vec![field_error(
                        kind.provider_path(),
                        "settings_naming_target_missing",
                        format!("{}的目标不能是 mock（验收专用保留 id）", kind.label()),
                    )]));
                }
                let changed_target =
                    raw_naming_provider(value, kind).as_deref() != Some(id.as_str());
                let table = naming_table_mut(value, kind)?;
                table.insert("provider".to_string(), Value::String(id.clone()));
                if changed_target {
                    table.remove("model");
                    changes.field(kind.model_path());
                }
                changes.field(kind.provider_path());
            }
            FieldEdit::Reset => {
                if let Some(table) = existing_table_mut(value, Some(kind.table())) {
                    table.remove("provider");
                    table.remove("model");
                }
                changes.field(kind.provider_path());
                changes.field(kind.model_path());
            }
        }
    }
    // model 后：按**应用后的**目标 provider 的清单校验。
    if let Some(model_edit) = &edit.model {
        match model_edit {
            FieldEdit::Set(model) => {
                let effective = effective_harness(value)?;
                let target = raw_naming_provider(value, kind).or_else(|| {
                    (!effective.provider.is_empty()).then(|| effective.provider.clone())
                });
                let Some(target) = target else {
                    return Err(ApplyStop::Blocked(vec![field_error(
                        kind.model_path(),
                        "settings_naming_model_missing",
                        format!(
                            "{}没有目标 provider（当前没有可用的 provider），无法指定模型",
                            kind.label()
                        ),
                    )]));
                };
                let Some(entry) = effective.providers.get(&target) else {
                    return Err(ApplyStop::Blocked(vec![field_error(
                        kind.model_path(),
                        "settings_naming_target_missing",
                        format!("{}的目标 provider \"{target}\" 不是有效条目", kind.label()),
                    )]));
                };
                if entry.preset == ProviderPreset::Mock
                    || !entry.models.iter().any(|spec| spec.id == *model)
                {
                    return Err(ApplyStop::Blocked(vec![field_error(
                        kind.model_path(),
                        "settings_naming_model_missing",
                        format!(
                            "模型 \"{model}\" 不在 provider \"{target}\" 的 models 清单内；请先在该 provider 的清单里声明它"
                        ),
                    )]));
                }
                naming_table_mut(value, kind)?
                    .insert("model".to_string(), Value::String(model.clone()));
                changes.field(kind.model_path());
            }
            FieldEdit::Reset => {
                if let Some(table) = existing_table_mut(value, Some(kind.table())) {
                    table.remove("model");
                }
                changes.field(kind.model_path());
            }
        }
    }
    Ok(())
}

fn check_references(
    value: &Value,
    effective: &AppConfig,
    changes: &AppliedChanges,
) -> Result<(), ApplyStop> {
    if changes.touched("harness.provider") {
        if let Some(active) = raw_trimmed(raw_harness(value), "provider") {
            if !effective.harness.providers.contains_key(&active) {
                return Err(ApplyStop::Blocked(vec![field_error(
                    "harness.provider",
                    "settings_active_provider_missing",
                    format!("harness.provider 指向的 \"{active}\" 不是有效条目"),
                )]));
            }
        }
    }
    for kind in [
        NamingKind::Session,
        NamingKind::Attachment,
        NamingKind::Review,
    ] {
        if !changes.touched(&kind.provider_path()) {
            continue;
        }
        if let Some(target) = raw_naming_provider(value, kind) {
            if !effective.harness.providers.contains_key(&target) {
                return Err(ApplyStop::Blocked(vec![field_error(
                    kind.provider_path(),
                    "settings_naming_target_missing",
                    format!("{}的目标 \"{target}\" 不是有效条目", kind.label()),
                )]));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::{AtomicU32, Ordering};

    static SEQ: AtomicU32 = AtomicU32::new(0);

    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let dir = base.join(format!(
                    "lumir-settings-{tag}-{}-{}-{:016x}",
                    std::process::id(),
                    SEQ.fetch_add(1, Ordering::Relaxed),
                    rand::random::<u64>(),
                ));
                match std::fs::create_dir(&dir) {
                    Ok(()) => return Self(dir),
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("create temp dir {}: {error}", dir.display()),
                }
            }
            panic!("create temp dir: 16 次随机目录名全部撞名");
        }

        fn path(&self) -> std::path::PathBuf {
            self.0.join("config.json")
        }

        fn write(&self, body: &str) {
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .open(self.path())
                .expect("open config");
            file.write_all(body.as_bytes()).expect("write config");
        }

        fn read(&self) -> String {
            std::fs::read_to_string(self.path()).expect("read config")
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn snapshot(dir: &TempDir) -> SettingsSnapshot {
        snapshot_at(&dir.path())
    }

    fn apply(dir: &TempDir, patch: Value) -> SettingsApplyOutcome {
        apply_at(&dir.path(), patch).expect("apply 不应返回命令级错误")
    }

    fn revision(dir: &TempDir) -> String {
        snapshot(dir).revision.expect("有效快照必有 revision")
    }

    fn patch_with(dir: &TempDir, mut body: Value) -> Value {
        let object = body.as_object_mut().expect("patch 是对象");
        object.insert("base_revision".to_string(), Value::String(revision(dir)));
        body
    }

    fn provider_ids(snapshot: &SettingsSnapshot) -> Vec<String> {
        snapshot.providers.iter().map(|p| p.id.clone()).collect()
    }

    fn only_provider<'a>(snapshot: &'a SettingsSnapshot, id: &str) -> &'a ProviderSettings {
        snapshot
            .providers
            .iter()
            .find(|provider| provider.id == id)
            .unwrap_or_else(|| panic!("缺少 provider {id}"))
    }

    fn file_json(dir: &TempDir) -> Value {
        serde_json::from_str(&dir.read()).expect("落盘内容是合法 JSON")
    }

    const BASE: &str = r#"{
        "harness": {
            "provider": "kimi-work",
            "providers": {
                "kimi-work": {
                    "preset": "kimi",
                    "api_key": "test-key-1111",
                    "models": [{"id": "k3-256k", "effort": true, "vision": true, "window": 262144}]
                },
                "deepseek": {
                    "preset": "deepseek",
                    "api_key": "test-key-2222",
                    "models": [{"id": "ds-chat", "effort": true, "vision": false, "window": 131072}]
                },
                "local-lab": {
                    "preset": "generic",
                    "base_url": "http://127.0.0.1:8080/v1",
                    "models": [{"id": "local-chat", "effort": false, "vision": false, "window": 32768}]
                },
                "mock": {"preset": "mock", "fixture": "/tmp/fixture.json"}
            },
            "session_naming": {"enabled": true},
            "attachment_naming": {"enabled": true},
            "auto_compact": true,
            "subagents": {"enabled": true}
        }
    }"#;

    // -----------------------------------------------------------------
    // 快照
    // -----------------------------------------------------------------

    #[test]
    fn missing_file_has_empty_object_revision_and_defaults() {
        let dir = TempDir::new("missing");
        let snapshot = snapshot(&dir);
        assert_eq!(snapshot.file, SettingsFileState::Missing);
        assert!(snapshot.revision.is_some(), "首次接入也必须能拿到 revision");
        assert!(snapshot.providers.is_empty());
        assert_eq!(snapshot.active, None);
        assert!(snapshot.automation.auto_compact.value);
        assert!(!snapshot.automation.auto_compact.explicit);
        assert!(snapshot.diagnostics.is_empty());
        // 空对象的 revision 与「文件里只有 {}」一致。
        dir.write("{}");
        assert_eq!(snapshot_at(&dir.path()).revision, snapshot.revision);
    }

    #[test]
    fn invalid_json_has_no_revision_and_reports_position() {
        let dir = TempDir::new("invalid");
        dir.write("{not json");
        let snapshot = snapshot(&dir);
        match snapshot.file {
            SettingsFileState::Invalid {
                code,
                message,
                line,
                column,
            } => {
                assert_eq!(code, "config_invalid_json");
                assert!(!message.trim().is_empty(), "解析错误不能被吞掉");
                assert!(line.is_some(), "JSON 语法错误要带上行号");
                assert!(column.is_some());
            }
            other => panic!("期望 Invalid，实际 {other:?}"),
        }
        assert_eq!(snapshot.revision, None);
        assert!(snapshot.providers.is_empty());
    }

    #[test]
    fn top_level_non_object_reports_structure_code() {
        let dir = TempDir::new("non-object");
        dir.write("[1, 2, 3]");
        let snapshot = snapshot(&dir);
        match snapshot.file {
            SettingsFileState::Invalid {
                code,
                message,
                line,
                column,
            } => {
                assert_eq!(code, "config_invalid_structure");
                assert!(message.contains("顶层不是 JSON 对象"));
                assert_eq!(line, None);
                assert_eq!(column, None);
            }
            other => panic!("期望 Invalid，实际 {other:?}"),
        }
        assert_eq!(snapshot.revision, None);
    }

    #[test]
    fn unreadable_file_reports_read_failure_code() {
        let dir = TempDir::new("unreadable");
        // 把 config.json 建成目录：`read_to_string` 必然失败且不是 NotFound，
        // 与权限拒绝走同一条分支（`os error` 文案只留在 message 里）。
        std::fs::create_dir(dir.path()).expect("把 config.json 建成目录");
        let snapshot = snapshot(&dir);
        match snapshot.file {
            SettingsFileState::Invalid {
                code,
                message,
                line,
                column,
            } => {
                assert_eq!(code, "config_read_failed");
                assert!(
                    message.contains("无法读取配置文件"),
                    "读取失败不能被吞掉：{message}"
                );
                assert!(!message.contains("不是合法 JSON"), "不能误报成解析失败");
                assert_eq!(line, None);
                assert_eq!(column, None);
            }
            other => panic!("期望 Invalid，实际 {other:?}"),
        }
        assert_eq!(snapshot.revision, None);
    }

    #[test]
    fn structural_invalid_file_is_readonly_but_shows_harness_best_effort() {
        let dir = TempDir::new("structural");
        dir.write(
            r#"{"editor":{"font_size":"15"},"harness":{"provider":"kimi-work","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144}]}}}}"#,
        );
        let snapshot = snapshot(&dir);
        match &snapshot.file {
            SettingsFileState::Invalid { code, message, .. } => {
                assert_eq!(code, "config_invalid_structure");
                assert!(!message.trim().is_empty(), "结构错误不能被吞掉");
            }
            other => panic!("期望 Invalid，实际 {other:?}"),
        }
        assert_eq!(snapshot.revision, None);
        assert_eq!(provider_ids(&snapshot), vec!["kimi-work".to_string()]);
        assert_eq!(snapshot.active.as_deref(), Some("kimi-work"));
    }

    #[test]
    fn snapshot_separates_raw_and_effective_wire_api() {
        let dir = TempDir::new("wire");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144}],"wire_api":"chat"}}}}"#,
        );
        let snapshot = snapshot(&dir);
        let provider = only_provider(&snapshot, "kimi-work");
        match &provider.wire_api {
            FieldState::Present(raw) => {
                assert_eq!(raw.kind, RawJsonKind::String);
                assert_eq!(raw.text, "chat");
            }
            other => panic!("raw wire_api 应保留原值，实际 {other:?}"),
        }
        assert_eq!(provider.effective.wire_api, WireApi::Responses);
    }

    #[test]
    fn snapshot_returns_only_key_hint_and_absent_vs_explicit() {
        let dir = TempDir::new("keys");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1234","base_url":"https://example.invalid/v1","models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144}]},"deepseek":{"preset":"deepseek","models":[{"id":"ds-chat","effort":false,"vision":false,"window":131072}]}}}}"#,
        );
        let snapshot = snapshot(&dir);
        let kimi = only_provider(&snapshot, "kimi-work");
        assert_eq!(
            kimi.api_key,
            ApiKeyState::Set {
                hint: Some("1234".to_string())
            }
        );
        assert_eq!(
            kimi.base_url,
            FieldState::Present("https://example.invalid/v1".to_string())
        );
        let deepseek = only_provider(&snapshot, "deepseek");
        assert_eq!(deepseek.api_key, ApiKeyState::Unset);
        assert_eq!(deepseek.base_url, FieldState::Absent);
        assert_eq!(deepseek.wire_api, FieldState::Absent);
        assert_eq!(deepseek.status, ProviderStatus::MissingApiKey);
    }

    #[test]
    fn snapshot_keeps_ignored_entries_visible_and_sorts_canonically() {
        let dir = TempDir::new("ignored");
        dir.write(
            r#"{"harness":{"providers":{
                "zeta":{"preset":"generic","base_url":"http://127.0.0.1:1/v1","models":[{"id":"m","effort":false,"vision":false,"window":1024}]},
                "alpha":{"preset":"kimi","api_key":"test-key-3333","models":[{"id":"k3-256k","effort":false,"vision":false,"window":1024}]},
                "broken":{"preset":"nope"},
                "mock":{"preset":"mock","fixture":"/tmp/f"}
            }}}"#,
        );
        let snapshot = snapshot(&dir);
        assert_eq!(
            provider_ids(&snapshot),
            vec![
                "alpha".to_string(),
                "zeta".to_string(),
                "broken".to_string()
            ]
        );
        let broken = only_provider(&snapshot, "broken");
        assert_eq!(broken.status, ProviderStatus::Invalid);
        assert_eq!(broken.preset, None);
        assert_eq!(broken.raw_preset, "nope");
        assert!(snapshot.diagnostics.iter().any(|diagnostic| diagnostic.code
            == "harness_provider_preset_invalid"
            && diagnostic.path.as_deref() == Some("harness.providers.broken.preset")));
    }

    #[test]
    fn snapshot_shows_mock_preset_on_other_ids_as_invalid_and_deletable() {
        let dir = TempDir::new("mock-wrong-id");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":false,"vision":false,"window":1024}]},
                "broken":{"preset":"mock"},
                "mock":{"preset":"mock","fixture":"/tmp/fixture.json"}
            }}}"#,
        );
        let snapshot = snapshot(&dir);
        assert!(
            snapshot
                .providers
                .iter()
                .all(|provider| provider.id != "mock"),
            "保留 id mock 的验收档不上面板"
        );
        let broken = only_provider(&snapshot, "broken");
        assert_eq!(broken.status, ProviderStatus::Invalid);
        assert_eq!(broken.raw_preset, "mock");
        assert_eq!(broken.preset, Some(ProviderPreset::Mock));

        // 坏条目必须可删除（用户只能删它或去配置文件修）。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "broken"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["providers"].get("broken").is_none());
        assert!(
            value["harness"]["providers"]["mock"].is_object(),
            "删别的坏条目 MUST NOT 动保留 mock 档"
        );
    }

    #[test]
    fn snapshot_references_follow_effective_active_and_raw_overrides() {
        let dir = TempDir::new("refs");
        dir.write(
            r#"{"harness":{"provider":"deepseek","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":false,"vision":false,"window":1024}]},"deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}},"session_naming":{"provider":"kimi-work"},"attachment_naming":{"provider":"deepseek"}}}"#,
        );
        let snapshot = snapshot(&dir);
        let kimi = only_provider(&snapshot, "kimi-work");
        assert!(!kimi.references.active);
        assert!(kimi.references.session_naming);
        assert!(!kimi.references.attachment_naming);
        let deepseek = only_provider(&snapshot, "deepseek");
        assert!(deepseek.references.active);
        assert!(deepseek.references.attachment_naming);
    }

    #[test]
    fn snapshot_naming_target_states_resolve_follow_dangle_and_vision() {
        let dir = TempDir::new("naming-state");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144}]},
                "local-lab":{"preset":"generic","base_url":"http://127.0.0.1:8080/v1","models":[{"id":"local-chat","effort":false,"vision":false,"window":32768}]}
            },"attachment_naming":{"provider":"local-lab","model":"local-chat"}}}"#,
        );
        let snapshot = snapshot(&dir);
        let session = &snapshot.naming.session;
        assert!(session.override_provider.is_none());
        assert_eq!(session.resolved.provider.as_deref(), Some("kimi-work"));
        assert_eq!(session.resolved.model, "k3-256k");
        assert!(session.resolved.follows_active);
        assert!(session.resolved.eligible);
        assert_eq!(
            session
                .model_options
                .iter()
                .find(|option| option.is_effective)
                .map(|option| option.id.as_str()),
            Some("k3-256k")
        );
        let attachment = &snapshot.naming.attachment;
        assert_eq!(attachment.override_provider.as_deref(), Some("local-lab"));
        assert_eq!(attachment.override_model.as_deref(), Some("local-chat"));
        assert_eq!(attachment.resolved.model, "local-chat");
        assert!(!attachment.resolved.eligible, "未声明 vision 的模型不可用");
        assert_eq!(attachment.resolved.reason.as_deref(), Some("no_vision"));
        assert!(!attachment.resolved.follows_active);
    }

    #[test]
    fn snapshot_dangling_naming_override_falls_back_to_active() {
        let dir = TempDir::new("naming-dangle");
        dir.write(
            r#"{"harness":{"provider":"deepseek","providers":{"deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}},"session_naming":{"provider":"gone"}}}"#,
        );
        let snapshot = snapshot(&dir);
        let session = &snapshot.naming.session;
        assert_eq!(session.override_provider.as_deref(), Some("gone"));
        assert_eq!(session.resolved.provider.as_deref(), Some("deepseek"));
        assert!(session.resolved.dangling);
        assert!(!session.resolved.follows_active);
    }

    #[test]
    fn snapshot_capabilities_come_from_config_constants() {
        let dir = TempDir::new("caps");
        let snapshot = snapshot(&dir);
        assert_eq!(
            snapshot.capabilities.provider_id_pattern,
            "^[a-z0-9][a-z0-9_-]{0,31}$"
        );
        assert_eq!(
            snapshot.capabilities.reserved_provider_ids,
            vec![RESERVED_PROVIDER_ID.to_string()]
        );
        assert_eq!(snapshot.capabilities.model_window_min, 1);
        assert_eq!(snapshot.capabilities.model_window_max, 10_000_000);
        let deepseek = snapshot
            .capabilities
            .presets
            .iter()
            .find(|preset| preset.preset == ProviderPreset::Deepseek)
            .expect("deepseek 预设");
        assert_eq!(deepseek.supported_wire_apis, vec![WireApi::Responses]);
        let generic = snapshot
            .capabilities
            .presets
            .iter()
            .find(|preset| preset.preset == ProviderPreset::Generic)
            .expect("generic 预设");
        assert_eq!(generic.default_wire_api, WireApi::ChatCompletions);
        assert!(!generic.requires_api_key);
    }

    // -----------------------------------------------------------------
    // revision
    // -----------------------------------------------------------------

    #[test]
    fn revision_ignores_chip_written_model_but_covers_naming_models() {
        let dir = TempDir::new("revision");
        dir.write(BASE);
        let before = revision(&dir);

        // chip 写回 providers.<id>.model → 不算冲突。
        let mut value = file_json(&dir);
        value["harness"]["providers"]["kimi-work"]["model"] = Value::String("k3-256k".into());
        dir.write(&value.to_string());
        assert_eq!(revision(&dir), before);

        // 外部改 session_naming.model → 必须触发冲突。
        let mut value = file_json(&dir);
        value["harness"]["session_naming"]["model"] = Value::String("ds-chat".into());
        dir.write(&value.to_string());
        assert_ne!(revision(&dir), before);
    }

    #[test]
    fn external_change_of_naming_model_makes_delete_conflict() {
        let dir = TempDir::new("conflict");
        dir.write(BASE);
        let patch = patch_with(
            &dir,
            serde_json::json!({
                "providers": [
                    {"action": "delete", "id": "kimi-work", "active_after": "deepseek",
                     "session_naming_after": {"kind": "follow_active"},
                     "attachment_naming_after": {"kind": "follow_active"}}
                ]
            }),
        );
        // 面板打开后外部改了 session_naming.model。
        let mut value = file_json(&dir);
        value["harness"]["session_naming"]["model"] = Value::String("ds-chat".into());
        dir.write(&serde_json::to_string_pretty(&value).unwrap());

        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Conflict);
        assert_eq!(outcome.errors[0].code, "settings_revision_conflict");
        // 文件未动（仍是外部改过的那份）。
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["session_naming"]["model"],
            Value::String("ds-chat".into())
        );
        assert!(value["harness"]["providers"]["kimi-work"].is_object());
    }

    // -----------------------------------------------------------------
    // Add / Update / Delete
    // -----------------------------------------------------------------

    #[test]
    fn add_first_provider_and_set_active_in_one_patch() {
        let dir = TempDir::new("add-first");
        let patch = patch_with(
            &dir,
            serde_json::json!({
                "active_provider": {"kind": "set", "value": "kimi-work"},
                "providers": [{"action": "add", "id": "kimi-work", "preset": "kimi"}]
            }),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["providers"]["kimi-work"],
            serde_json::json!({"preset": "kimi"})
        );
        assert_eq!(
            value["harness"]["provider"],
            Value::String("kimi-work".into())
        );
        assert_eq!(outcome.snapshot.active.as_deref(), Some("kimi-work"));
        assert_eq!(
            only_provider(&outcome.snapshot, "kimi-work").status,
            ProviderStatus::MissingApiKey
        );
    }

    #[test]
    fn add_rejects_duplicate_invalid_reserved_and_same_patch_reuse() {
        let dir = TempDir::new("add-reject");
        dir.write(BASE);

        for (body, code) in [
            (
                serde_json::json!({"providers": [{"action": "add", "id": "deepseek", "preset": "kimi"}]}),
                "settings_provider_id_duplicate",
            ),
            (
                serde_json::json!({"providers": [{"action": "add", "id": "Kimi Work", "preset": "kimi"}]}),
                "settings_provider_id_invalid",
            ),
            (
                serde_json::json!({"providers": [{"action": "add", "id": "mock", "preset": "generic"}]}),
                "settings_provider_reserved_id",
            ),
            (
                serde_json::json!({"providers": [
                    {"action": "delete", "id": "kimi-work", "active_after": "deepseek",
                     "session_naming_after": {"kind": "follow_active"},
                     "attachment_naming_after": {"kind": "follow_active"}},
                    {"action": "add", "id": "kimi-work", "preset": "generic"}
                ]}),
                "settings_provider_id_duplicate",
            ),
        ] {
            let before = dir.read();
            let outcome = apply(&dir, patch_with(&dir, body));
            assert_eq!(outcome.status, SettingsApplyStatus::Blocked, "{code}");
            assert_eq!(outcome.errors[0].code, code);
            assert_eq!(dir.read(), before, "Blocked 时文件逐字节不变");
        }
    }

    #[test]
    fn update_touches_only_submitted_fields_and_keeps_unknown_subkeys() {
        let dir = TempDir::new("update");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{
                "preset":"kimi","api_key":"test-key-1111","future_flag":{"keep":true},
                "models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144,"note":"keep me"}]
            }}},"theme":{"mode":"dark"}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({
                "providers": [{"action": "update", "id": "kimi-work",
                    "models": [{"id": "k3-256k", "effort": true, "vision": false, "window": 262144}],
                    "base_url": {"kind": "reset"}}]
            }),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        let entry = &value["harness"]["providers"]["kimi-work"];
        assert_eq!(entry["api_key"], Value::String("test-key-1111".into()));
        assert_eq!(entry["future_flag"], serde_json::json!({"keep": true}));
        assert_eq!(entry["models"][0]["note"], Value::String("keep me".into()));
        assert_eq!(entry["models"][0]["vision"], Value::Bool(false));
        assert!(entry.get("base_url").is_none());
        assert_eq!(
            value["theme"]["mode"],
            Value::String("dark".into()),
            "其它节不受影响"
        );
    }

    /// anthropic 预设（change add-harness-anthropic-messages-dec08）：能力矩阵、规范顺序、添加后的
    /// 条目形态；prompt_cache / max_tokens 是设置面不拥有的键，更新 patch 不碰它们。
    #[test]
    fn anthropic_preset_in_capabilities_and_optional_keys_survive_updates() {
        let dir = TempDir::new("anthropic");
        dir.write(
            r#"{"harness":{"providers":{"claude-main":{
                "preset":"anthropic","api_key":"test-key-1111",
                "models":[{"id":"claude-opus-5-5","effort":true,"vision":true,"window":1000000}]
            },"minimax":{
                "preset":"generic","base_url":"https://x.invalid/anthropic","wire_api":"anthropic_messages",
                "prompt_cache":"off","max_tokens":16000,
                "models":[{"id":"MiniMax-M4","effort":true,"vision":true,"window":1000000}]
            }}}}"#,
        );
        let snapshot = snapshot(&dir);
        let caps = &snapshot.capabilities;
        let anthropic = caps
            .presets
            .iter()
            .find(|preset| preset.preset == ProviderPreset::Anthropic)
            .expect("anthropic 预设");
        assert_eq!(
            anthropic.official_base_url.as_deref(),
            Some("https://api.anthropic.com")
        );
        assert_eq!(
            anthropic.supported_wire_apis,
            vec![WireApi::AnthropicMessages]
        );
        assert_eq!(anthropic.default_wire_api, WireApi::AnthropicMessages);
        assert!(anthropic.requires_api_key);
        let generic = caps
            .presets
            .iter()
            .find(|p| p.preset == ProviderPreset::Generic)
            .unwrap();
        assert_eq!(
            generic.supported_wire_apis,
            vec![
                WireApi::Responses,
                WireApi::ChatCompletions,
                WireApi::AnthropicMessages
            ]
        );
        for preset in [ProviderPreset::Kimi, ProviderPreset::Deepseek] {
            let row = caps.presets.iter().find(|p| p.preset == preset).unwrap();
            assert!(
                !row.supported_wire_apis
                    .contains(&WireApi::AnthropicMessages),
                "{preset:?}"
            );
        }
        assert_eq!(
            caps.provider_order,
            vec![
                ProviderPreset::Kimi,
                ProviderPreset::Deepseek,
                ProviderPreset::Anthropic,
                ProviderPreset::Generic,
                ProviderPreset::Mock
            ]
        );
        // 更新 patch 只动提交的字段，prompt_cache / max_tokens 原样保留。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "minimax",
                    "base_url": {"kind": "set", "value": "https://y.invalid/anthropic"}}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let entry = &file_json(&dir)["harness"]["providers"]["minimax"];
        assert_eq!(entry["prompt_cache"], Value::String("off".into()));
        assert_eq!(entry["max_tokens"], serde_json::json!(16000));
        assert_eq!(
            entry["wire_api"],
            Value::String("anthropic_messages".into())
        );
    }

    #[test]
    fn update_clear_and_reset_delete_keys() {
        let dir = TempDir::new("clear");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","base_url":"https://x.invalid/v1","wire_api":"chat_completions","models":[{"id":"k3-256k","effort":true,"vision":false,"window":1024}]}}}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({
                "providers": [{"action": "update", "id": "kimi-work",
                    "api_key": {"kind": "clear"},
                    "base_url": {"kind": "reset"},
                    "wire_api": {"kind": "reset"}}]
            }),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let entry = &file_json(&dir)["harness"]["providers"]["kimi-work"];
        for key in ["api_key", "base_url", "wire_api"] {
            assert!(entry.get(key).is_none(), "{key} 应被删键");
        }
        assert_eq!(
            entry["models"][0]["id"],
            Value::String("k3-256k".into()),
            "models 不在 patch 路径上，原样保留"
        );
    }

    #[test]
    fn update_rejects_ignored_provider_and_immutable_preset() {
        let dir = TempDir::new("update-reject");
        dir.write(r#"{"harness":{"providers":{"broken":{"preset":"nope"}}}}"#);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "broken", "api_key": {"kind": "clear"}}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].code, "settings_provider_not_found");
        assert_eq!(dir.read(), before);

        let dir = TempDir::new("update-preset");
        dir.write(BASE);
        let before_preset = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "kimi-work", "preset": "generic"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].code, "settings_provider_preset_immutable");
        assert_eq!(dir.read(), before_preset);
    }

    #[test]
    fn unknown_patch_fields_are_rejected_without_touching_the_file() {
        let dir = TempDir::new("unknown");
        dir.write(BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "add", "id": "x", "preset": "kimi", "oops": 1}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].code, "settings_unknown_field");
        assert_eq!(dir.read(), before);

        let outcome = apply(
            &dir,
            patch_with(&dir, serde_json::json!({"unknown_top": true})),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].path, "unknown_top");
        assert_eq!(dir.read(), before);
    }

    // -----------------------------------------------------------------
    // 删除保护
    // -----------------------------------------------------------------

    #[test]
    fn deleting_active_requires_replacement_target() {
        let dir = TempDir::new("delete-active");
        dir.write(BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(
            outcome.errors[0].code,
            "settings_provider_delete_active_requires_target"
        );
        assert_eq!(outcome.errors[0].path, "harness.provider");
        assert_eq!(dir.read(), before, "缺替代目标时文件逐字节不变");
    }

    #[test]
    fn deleting_active_with_target_rewrites_active_and_clears_following_model() {
        let dir = TempDir::new("delete-active-ok");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":false,"vision":false,"window":1024}]},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}
            },"session_naming":{"enabled":true,"model":"k3-256k"},"attachment_naming":{"enabled":true,"model":"k3-256k"}}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work", "active_after": "deepseek"}]}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["provider"],
            Value::String("deepseek".into())
        );
        assert!(value["harness"]["providers"].get("kimi-work").is_none());
        // 跟随当前的两组目标隐性变化：model 覆盖必须被清除。
        assert!(value["harness"]["session_naming"].get("model").is_none());
        assert!(value["harness"]["attachment_naming"].get("model").is_none());
    }

    /// 设置面的真实保存形状（M811）：同一笔里 delete 编辑带 `active_after`，另有与之等值的
    /// `active_provider` 写入。provider 编辑先于 active 应用，两条落的终态必须一致。
    #[test]
    fn deleting_active_with_target_and_parallel_active_edit_applies() {
        let dir = TempDir::new("delete-active-parallel");
        dir.write(BASE);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({
                    "providers": [{"action": "delete", "id": "kimi-work", "active_after": "deepseek"}],
                    "active_provider": {"kind": "set", "value": "deepseek"}
                }),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["provider"],
            Value::String("deepseek".into())
        );
        assert!(value["harness"]["providers"].get("kimi-work").is_none());
        assert!(outcome
            .snapshot
            .providers
            .iter()
            .all(|p| p.id != "kimi-work"));
        // 没有残留诊断（悬空引用会在这里冒出来）。
        assert!(outcome
            .snapshot
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.code != "harness_provider_unknown"));
    }

    /// M811 的现场回归：只有 `active_provider` 的切换**不能满足**删除保护——provider 编辑先于
    /// active 应用，删除时文件里的 `harness.provider` 仍是被删 id。前端必须把替代目标写进
    /// delete 编辑自己的 `active_after`（判据方向由 `src/settings-panel.ts` 的 `providerDelete` 守）。
    #[test]
    fn active_switch_alone_does_not_satisfy_delete_active_guard() {
        let dir = TempDir::new("delete-active-order");
        dir.write(BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({
                    "providers": [{"action": "delete", "id": "kimi-work"}],
                    "active_provider": {"kind": "set", "value": "deepseek"}
                }),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(
            outcome.errors[0].code,
            "settings_provider_delete_active_requires_target"
        );
        assert_eq!(outcome.errors[0].path, "harness.provider");
        assert_eq!(dir.read(), before, "整笔拒绝，文件逐字节不变");
    }

    /// 连续删除（一笔保存）：当前使用项的替代目标只能是**最终幸存项**——本笔同样要删掉的中间项
    /// 不在候选里（`deleted_ids` 排除），后端会判 `settings_active_provider_missing`。
    #[test]
    fn consecutive_deletes_in_one_patch_target_the_final_survivor() {
        let dir = TempDir::new("delete-chain");
        dir.write(BASE);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({
                    "providers": [
                        {"action": "delete", "id": "kimi-work", "active_after": "local-lab"},
                        {"action": "delete", "id": "deepseek"}
                    ],
                    "active_provider": {"kind": "set", "value": "local-lab"}
                }),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["provider"],
            Value::String("local-lab".into())
        );
        let providers = value["harness"]["providers"]
            .as_object()
            .expect("providers 是对象");
        assert!(providers.get("kimi-work").is_none());
        assert!(providers.get("deepseek").is_none());
        assert!(providers.get("local-lab").is_some());
    }

    /// raw active 悬空（指向装载期被忽略的条目）+ 同一笔的 active Reset：两处清理必须并存——
    /// delete 分支清 raw 键，active 分支的 Reset 不得把它写回来（M811 的「还原此页默认 + 删除」
    /// 形状）。
    #[test]
    fn deleting_raw_active_ignored_entry_with_active_reset_leaves_no_dangling() {
        let dir = TempDir::new("delete-raw-active-reset");
        dir.write(
            r#"{"harness":{"provider":"broken","providers":{
                "broken":{"preset":"nope"},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}
            }}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({
                    "providers": [{"action": "delete", "id": "broken"}],
                    "active_provider": {"kind": "reset"}
                }),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["providers"].get("broken").is_none());
        assert!(
            value["harness"].get("provider").is_none(),
            "raw active 指向被删条目时必须清除"
        );
        assert!(outcome
            .snapshot
            .diagnostics
            .iter()
            .all(|diagnostic| { diagnostic.code != "harness_provider_unknown" }));
    }

    #[test]
    fn deleting_naming_referenced_provider_requires_retarget() {
        let dir = TempDir::new("delete-naming");
        dir.write(
            r#"{"harness":{"provider":"deepseek","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":false,"vision":false,"window":1024}]},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}
            },"session_naming":{"provider":"kimi-work","model":"k3-256k"},
               "attachment_naming":{"provider":"kimi-work","model":"k3-256k"}}}"#,
        );
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        let codes: Vec<&str> = outcome
            .errors
            .iter()
            .map(|error| error.code.as_str())
            .collect();
        assert!(codes.contains(&"settings_provider_delete_referenced"));
        assert_eq!(dir.read(), before);

        // 指定另一个 provider：改写 provider 键、清除 model 覆盖。
        let patch = patch_with(
            &dir,
            serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work",
                "session_naming_after": {"kind": "provider", "value": "deepseek"},
                "attachment_naming_after": {"kind": "follow_active"}}]}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["session_naming"]["provider"],
            Value::String("deepseek".into())
        );
        assert!(value["harness"]["session_naming"].get("model").is_none());
        assert!(value["harness"]["attachment_naming"]
            .get("provider")
            .is_none());
        assert!(value["harness"]["attachment_naming"].get("model").is_none());
    }

    #[test]
    fn delete_retarget_must_be_a_valid_non_mock_candidate() {
        let dir = TempDir::new("delete-retarget-bad");
        dir.write(BASE);
        for retarget in [
            serde_json::json!({"kind": "provider", "value": "mock"}),
            serde_json::json!({"kind": "provider", "value": "kimi-work"}),
            serde_json::json!({"kind": "provider", "value": "gone"}),
        ] {
            let before = dir.read();
            let outcome = apply(
                &dir,
                patch_with(
                    &dir,
                    serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work",
                        "active_after": "deepseek",
                        "session_naming_after": retarget}]}),
                ),
            );
            assert_eq!(outcome.status, SettingsApplyStatus::Blocked, "{outcome:?}");
            assert_eq!(outcome.errors[0].code, "settings_naming_target_missing");
            assert_eq!(dir.read(), before);
        }
    }

    #[test]
    fn deleting_last_provider_removes_active_and_naming_keys_but_keeps_mock() {
        let dir = TempDir::new("delete-last");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":false,"vision":false,"window":1024}]},
                "mock":{"preset":"mock","fixture":"/tmp/fixture.json"}
            },"session_naming":{"provider":"kimi-work","model":"k3-256k"},
               "attachment_naming":{"provider":"kimi-work","model":"k3-256k"}}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work",
                "session_naming_after": {"kind": "follow_active"},
                "attachment_naming_after": {"kind": "follow_active"}}]}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"].get("provider").is_none());
        assert!(value["harness"]["providers"].get("kimi-work").is_none());
        assert!(
            value["harness"]["providers"]["mock"].is_object(),
            "mock 原样保留"
        );
        assert!(value["harness"]["session_naming"].get("provider").is_none());
        assert!(value["harness"]["session_naming"].get("model").is_none());
        assert_eq!(outcome.snapshot.active, None);
        assert!(outcome.snapshot.providers.is_empty(), "mock 不上面板");
    }

    #[test]
    fn deleting_an_ignored_entry_is_allowed() {
        let dir = TempDir::new("delete-ignored");
        dir.write(
            r#"{"harness":{"provider":"deepseek","providers":{
                "broken":{"preset":"nope","future":"keep"},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}
            }}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({"providers": [{"action": "delete", "id": "broken"}]}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["providers"].get("broken").is_none());
        assert_eq!(
            value["harness"]["providers"]["deepseek"]["preset"],
            Value::String("deepseek".into())
        );
        assert_eq!(outcome.snapshot.providers.len(), 1);
    }

    #[test]
    fn ignored_entries_are_not_rewritten_by_other_saves() {
        let dir = TempDir::new("ignored-untouched");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":false,"window":1024}]},
                "broken":{"preset":"nope","future":{"keep":true}}
            },"auto_compact":true}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"automation": {"auto_compact": {"kind": "set", "value": false}}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["providers"]["broken"],
            serde_json::json!({"preset": "nope", "future": {"keep": true}}),
            "装载期被忽略的条目只存在于 raw，保存其它路径 MUST NOT 改写它"
        );
    }

    #[test]
    fn add_delete_and_retarget_land_in_one_atomic_patch() {
        let dir = TempDir::new("atomic");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":false,"window":1024}]}
            },"session_naming":{"provider":"kimi-work","model":"k3-256k"}}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({
                "providers": [
                    {"action": "add", "id": "kimi-personal", "preset": "kimi"},
                    {"action": "update", "id": "kimi-personal",
                     "api_key": {"kind": "replace", "value": "test-key-7777"},
                     "models": [{"id": "k3-256k", "effort": true, "vision": false, "window": 1024}]},
                    {"action": "delete", "id": "kimi-work",
                     "active_after": "kimi-personal",
                     "session_naming_after": {"kind": "follow_active"}}
                ]
            }),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["providers"].get("kimi-work").is_none());
        assert_eq!(
            value["harness"]["providers"]["kimi-personal"]["api_key"],
            Value::String("test-key-7777".into())
        );
        assert_eq!(
            value["harness"]["provider"],
            Value::String("kimi-personal".into())
        );
        assert!(value["harness"]["session_naming"].get("provider").is_none());
        assert!(value["harness"]["session_naming"].get("model").is_none());
    }

    #[test]
    fn deleting_the_reserved_mock_provider_is_rejected() {
        let dir = TempDir::new("delete-mock");
        dir.write(BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "mock"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].code, "settings_provider_reserved_id");
        assert_eq!(outcome.errors[0].path, "providers[0].id");
        assert_eq!(dir.read(), before, "Blocked 时文件逐字节不变");
        // 保留条目仍在，且快照里不呈现 mock。
        assert!(file_json(&dir)["harness"]["providers"]["mock"].is_object());
        assert!(outcome.snapshot.providers.iter().all(|p| p.id != "mock"));
    }

    #[test]
    fn deleting_raw_active_ignored_entry_leaves_no_dangling_reference() {
        let dir = TempDir::new("delete-raw-active");
        dir.write(
            r#"{"harness":{"provider":"broken","providers":{
                "broken":{"preset":"nope"},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}
            }}}"#,
        );
        // 前置：raw active 悬空，生效 active 已回退到 deepseek。
        let before = snapshot(&dir);
        assert_eq!(before.active.as_deref(), Some("deepseek"));

        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "broken"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["providers"].get("broken").is_none());
        assert!(
            value["harness"].get("provider").is_none(),
            "raw active 指向被删条目时必须清除，MUST NOT 留下悬空硬引用"
        );
        assert_eq!(outcome.snapshot.active.as_deref(), Some("deepseek"));
        assert!(outcome
            .snapshot
            .diagnostics
            .iter()
            .all(|diagnostic| { diagnostic.code != "harness_provider_unknown" }));
    }

    #[test]
    fn deleting_raw_active_ignored_entry_can_redirect_instead_of_clearing() {
        let dir = TempDir::new("delete-raw-active-redirect");
        dir.write(
            r#"{"harness":{"provider":"broken","providers":{
                "broken":{"preset":"nope"},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}
            }}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "broken",
                    "active_after": "deepseek"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["providers"].get("broken").is_none());
        assert_eq!(
            value["harness"]["provider"],
            Value::String("deepseek".into())
        );
    }

    /// raw active 悬空（broken 被装载忽略）+ 两个命名目标「跟随当前」且各带 model 覆盖；
    /// 生效 active 回退到 `deepseek`（`ds-chat` 属于它的清单），另一个候选是 `local-lab`。
    fn write_raw_active_naming_fixture(dir: &TempDir) {
        dir.write(
            r#"{"harness":{"provider":"broken","providers":{
                "broken":{"preset":"nope"},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]},
                "local-lab":{"preset":"generic","base_url":"http://127.0.0.1:8080/v1","models":[{"id":"local-chat","effort":false,"vision":false,"window":32768}]}
            },"session_naming":{"enabled":true,"model":"ds-chat"},
               "attachment_naming":{"enabled":true,"model":"ds-chat"}}}"#,
        );
    }

    #[test]
    fn redirecting_raw_active_clears_following_naming_model_overrides() {
        let dir = TempDir::new("raw-active-redirect-models");
        write_raw_active_naming_fixture(&dir);
        assert_eq!(snapshot(&dir).active.as_deref(), Some("deepseek"));

        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "broken",
                    "active_after": "local-lab"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["provider"],
            Value::String("local-lab".into()),
            "重定向把生效 active 从回退项 deepseek 改到 local-lab"
        );
        assert!(
            value["harness"]["session_naming"].get("model").is_none(),
            "跟随当前的目标实际变化 → 会话命名的 model 覆盖必须清除"
        );
        assert!(
            value["harness"]["attachment_naming"].get("model").is_none(),
            "跟随当前的目标实际变化 → 图片命名的 model 覆盖必须清除"
        );
    }

    #[test]
    fn clearing_raw_active_without_changing_effective_active_keeps_naming_models() {
        // 不带替代目标：只清 raw 键，生效 active 仍是回退项 deepseek（`ds-chat` 属于它）。
        let dir = TempDir::new("raw-active-clear-models");
        write_raw_active_naming_fixture(&dir);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "broken"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"].get("provider").is_none());
        assert_eq!(
            value["harness"]["session_naming"]["model"],
            Value::String("ds-chat".into()),
            "生效 active 未变：MUST NOT 额外清 model 覆盖"
        );
        assert_eq!(
            value["harness"]["attachment_naming"]["model"],
            Value::String("ds-chat".into())
        );

        // 替代目标恰好等于原回退项：raw 值被改写，但生效 active 没变 → 同样不清。
        let dir = TempDir::new("raw-active-same-target");
        write_raw_active_naming_fixture(&dir);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "broken",
                    "active_after": "deepseek"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["provider"],
            Value::String("deepseek".into())
        );
        assert_eq!(
            value["harness"]["session_naming"]["model"],
            Value::String("ds-chat".into())
        );
        assert_eq!(
            value["harness"]["attachment_naming"]["model"],
            Value::String("ds-chat".into())
        );
    }

    // -----------------------------------------------------------------
    // 命名目标编辑
    // -----------------------------------------------------------------

    #[test]
    fn naming_provider_change_clears_model_and_accepts_same_patch_model() {
        let dir = TempDir::new("naming-edit");
        dir.write(BASE);
        // 换 provider 且同一笔选新目标的模型：合法。
        let patch = patch_with(
            &dir,
            serde_json::json!({"naming": {"session": {
                "provider": {"kind": "set", "value": "deepseek"},
                "model": {"kind": "set", "value": "ds-chat"}
            }}}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["session_naming"]["provider"],
            Value::String("deepseek".into())
        );
        assert_eq!(
            value["harness"]["session_naming"]["model"],
            Value::String("ds-chat".into())
        );

        // 换 provider 不带 model → 清除 model 覆盖。
        let patch = patch_with(
            &dir,
            serde_json::json!({"naming": {"session": {"provider": {"kind": "set", "value": "kimi-work"}}}}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        assert!(file_json(&dir)["harness"]["session_naming"]
            .get("model")
            .is_none());
    }

    #[test]
    fn naming_model_must_be_in_target_list_and_reset_deletes_keys() {
        let dir = TempDir::new("naming-model");
        dir.write(BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"naming": {"session": {
                    "provider": {"kind": "set", "value": "deepseek"},
                    "model": {"kind": "set", "value": "k3-256k"}
                }}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].code, "settings_naming_model_missing");
        assert_eq!(dir.read(), before);

        let patch = patch_with(
            &dir,
            serde_json::json!({"naming": {"attachment": {
                "provider": {"kind": "reset"},
                "model": {"kind": "reset"}
            }}}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["attachment_naming"]
            .get("provider")
            .is_none());
        assert!(value["harness"]["attachment_naming"].get("model").is_none());
    }

    #[test]
    fn switching_off_naming_keeps_the_target_keys() {
        let dir = TempDir::new("naming-off");
        dir.write(
            r#"{"harness":{"provider":"deepseek","providers":{"deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}},"session_naming":{"enabled":true,"provider":"deepseek","model":"ds-chat"}}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({"automation": {"session_naming": {"kind": "set", "value": false}}}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let naming = &file_json(&dir)["harness"]["session_naming"];
        assert_eq!(naming["enabled"], Value::Bool(false));
        assert_eq!(naming["provider"], Value::String("deepseek".into()));
        assert_eq!(naming["model"], Value::String("ds-chat".into()));
        assert!(!outcome.snapshot.automation.session_naming.value);
        assert!(outcome.snapshot.automation.session_naming.explicit);
        // 快照仍然回传选择与选项（关闭只禁用控件，不抹值）。
        let session = &outcome.snapshot.naming.session;
        assert_eq!(session.override_provider.as_deref(), Some("deepseek"));
        assert_eq!(session.override_model.as_deref(), Some("ds-chat"));
        assert!(!session.provider_options.is_empty());
    }

    #[test]
    fn resets_do_not_create_empty_tables() {
        let dir = TempDir::new("reset-no-empty");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":false,"window":1024}]}}}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({
                "active_provider": {"kind": "reset"},
                "automation": {
                    "session_naming": {"kind": "reset"},
                    "attachment_naming": {"kind": "reset"},
                    "subagents": {"kind": "reset"}
                },
                "naming": {
                    "session": {"provider": {"kind": "reset"}, "model": {"kind": "reset"}},
                    "attachment": {"provider": {"kind": "reset"}, "model": {"kind": "reset"}}
                }
            }),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"].get("provider").is_none());
        for table in ["session_naming", "attachment_naming"] {
            assert!(
                value["harness"].get(table).is_none(),
                "Reset 不应凭空造出 {table} 空表"
            );
        }
    }

    #[test]
    fn active_provider_set_requires_an_effective_entry() {
        let dir = TempDir::new("active-set");
        dir.write(BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"active_provider": {"kind": "set", "value": "gone"}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].code, "settings_active_provider_missing");
        assert_eq!(dir.read(), before);

        // 显式切到另一个有效条目。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"active_provider": {"kind": "set", "value": "local-lab"}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let snapshot = outcome.snapshot;
        assert_eq!(snapshot.active.as_deref(), Some("local-lab"));
        assert!(snapshot.active_explicit);
    }

    #[test]
    fn snapshot_active_explicit_is_false_when_key_absent() {
        let dir = TempDir::new("active-explicit");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":false,"window":1024}]}}}}"#,
        );
        let snapshot = snapshot(&dir);
        assert_eq!(snapshot.active.as_deref(), Some("kimi-work"), "缺省回退");
        assert!(!snapshot.active_explicit);
    }

    #[test]
    fn naming_target_rejects_mock_and_unknown_provider() {
        let dir = TempDir::new("naming-mock");
        dir.write(BASE);
        for target in ["mock", "gone"] {
            let before = dir.read();
            let outcome = apply(
                &dir,
                patch_with(
                    &dir,
                    serde_json::json!({"naming": {"session": {
                        "provider": {"kind": "set", "value": target}
                    }}}),
                ),
            );
            assert_eq!(outcome.status, SettingsApplyStatus::Blocked, "{target}");
            assert_eq!(outcome.errors[0].code, "settings_naming_target_missing");
            assert_eq!(dir.read(), before);
        }
    }

    #[test]
    fn renamed_model_does_not_inherit_unknown_subkeys() {
        let dir = TempDir::new("model-rename");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"old","effort":true,"vision":true,"window":1024,"note":"keep"}]}}}}"#,
        );
        let patch = patch_with(
            &dir,
            serde_json::json!({"providers": [{"action": "update", "id": "kimi-work",
                "models": [{"id": "new", "effort": true, "vision": true, "window": 1024}]}]}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let model = &file_json(&dir)["harness"]["providers"]["kimi-work"]["models"][0];
        assert_eq!(model["id"], Value::String("new".into()));
        assert!(model.get("note").is_none(), "重命名 = 新条目，不复制旧键");
    }

    // -----------------------------------------------------------------
    // 审查目标（change add-reviewer-selector-dec22）
    // -----------------------------------------------------------------

    #[test]
    fn review_defaults_follow_active_and_exposes_json_readings() {
        let dir = TempDir::new("review-default");
        dir.write(BASE);
        let snapshot = snapshot(&dir);
        let review = &snapshot.review;
        assert!(review.override_provider.is_none());
        assert!(review.override_model.is_none());
        assert_eq!(review.resolved.provider.as_deref(), Some("kimi-work"));
        assert_eq!(review.resolved.model, "k3-256k");
        assert!(review.resolved.follows_active);
        assert!(!review.resolved.dangling);
        assert!(!review.resolved.model_fallback);
        assert_eq!(review.resolved.reason, None);
        // kimi 生效模型未声明 json_object，但 kimi 生效 wire 是 Responses（支持 JSON）。
        assert!(!review.resolved.json_object);
        assert!(review.resolved.json_supported);
        // provider 选项与命名目标同口径：合法、非 mock、规范顺序。
        assert_eq!(
            review
                .provider_options
                .iter()
                .map(|o| o.id.as_str())
                .collect::<Vec<_>>(),
            vec!["kimi-work", "deepseek", "local-lab"]
        );
    }

    #[test]
    fn review_exposes_model_json_object_declaration_on_options_and_resolved() {
        let dir = TempDir::new("review-json");
        dir.write(r#"{"harness":{"provider":"kimi-work","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144,"json_object":true}]}},"review":{"provider":"kimi-work","model":"k3-256k"}}}"#);
        let snapshot = snapshot(&dir);
        let review = &snapshot.review;
        assert!(review.resolved.json_object);
        assert!(review.resolved.json_supported);
        let review_option = review
            .model_options
            .iter()
            .find(|o| o.id == "k3-256k")
            .unwrap();
        assert!(review_option.json_object);
        // 命名快照的模型选项同源带上 json_object（ts-rs 导出面）。
        let naming_option = snapshot
            .naming
            .session
            .model_options
            .iter()
            .find(|o| o.id == "k3-256k")
            .unwrap();
        assert!(naming_option.json_object);
    }

    #[test]
    fn review_round_trip_sets_and_resets_keys() {
        let dir = TempDir::new("review-roundtrip");
        dir.write(BASE);
        let patch = patch_with(
            &dir,
            serde_json::json!({"review": {
                "provider": {"kind": "set", "value": "local-lab"},
                "model": {"kind": "set", "value": "local-chat"}
            }}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["review"]["provider"],
            Value::String("local-lab".into())
        );
        assert_eq!(
            value["harness"]["review"]["model"],
            Value::String("local-chat".into())
        );
        let review = &outcome.snapshot.review;
        assert_eq!(review.override_provider.as_deref(), Some("local-lab"));
        assert_eq!(review.resolved.provider.as_deref(), Some("local-lab"));
        assert_eq!(review.resolved.model, "local-chat");
        assert!(!review.resolved.follows_active);

        // 改回「跟随当前 provider」= 删键。
        let patch = patch_with(
            &dir,
            serde_json::json!({"review": {"provider": {"kind": "reset"}}}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert!(value["harness"]["review"].get("provider").is_none());
        assert!(value["harness"]["review"].get("model").is_none());
    }

    #[test]
    fn review_dangling_provider_falls_back_and_preserves_raw() {
        let dir = TempDir::new("review-dangle");
        dir.write(r#"{"harness":{"provider":"deepseek","providers":{"deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}},"review":{"provider":"gone","model":"ds-chat"}}}"#);
        let snapshot = snapshot(&dir);
        let review = &snapshot.review;
        assert_eq!(review.override_provider.as_deref(), Some("gone"));
        assert_eq!(review.resolved.provider.as_deref(), Some("deepseek"));
        assert!(review.resolved.dangling);
        assert!(!review.resolved.follows_active);
        // 覆盖模型在回落目标 deepseek 的清单内 → 保留，不回落。
        assert_eq!(review.resolved.model, "ds-chat");
        assert!(!review.resolved.model_fallback);
    }

    #[test]
    fn review_model_not_in_target_list_falls_back_with_flag() {
        let dir = TempDir::new("review-model-fallback");
        dir.write(r#"{"harness":{"provider":"kimi-work","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144}]},"deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}},"review":{"provider":"deepseek","model":"k3-256k"}}}"#);
        let snapshot = snapshot(&dir);
        let review = &snapshot.review;
        assert_eq!(review.override_provider.as_deref(), Some("deepseek"));
        assert_eq!(review.override_model.as_deref(), Some("k3-256k"));
        assert_eq!(review.resolved.provider.as_deref(), Some("deepseek"));
        assert_eq!(review.resolved.model, "ds-chat");
        assert!(
            review.resolved.model_fallback,
            "覆盖模型不在清单应回落生效模型"
        );
    }

    #[test]
    fn review_without_any_provider_reports_no_target_provider() {
        let dir = TempDir::new("review-empty");
        dir.write(r#"{"harness":{"review":{"provider":"gone"}}}"#);
        let snapshot = snapshot(&dir);
        let review = &snapshot.review;
        assert_eq!(review.override_provider.as_deref(), Some("gone"));
        assert_eq!(review.resolved.provider, None);
        assert!(review.resolved.dangling);
        assert_eq!(
            review.resolved.reason.as_deref(),
            Some("no_target_provider")
        );
        assert_eq!(review.resolved.model, "");
    }

    /// 评审 r1 P3-1：目标是 mock 时模型维度为空是正常状态（fixture 驱动），不判「没有可用模型」。
    #[test]
    fn review_target_on_mock_has_no_failure_reason() {
        let dir = TempDir::new("review-mock");
        dir.write(
            r#"{"harness":{"provider":"mock","providers":{"mock":{"preset":"mock","fixture":"/tmp/lumir-review-mock-fixture.json"}}}}"#,
        );
        let snapshot = snapshot(&dir);
        let review = &snapshot.review;
        assert_eq!(review.resolved.provider.as_deref(), Some("mock"));
        assert_eq!(review.resolved.model, "");
        assert_eq!(
            review.resolved.reason, None,
            "mock 没有模型维度是正常状态，不判失败"
        );
    }

    #[test]
    fn review_model_must_be_in_target_list_and_reset_deletes_keys() {
        let dir = TempDir::new("review-model");
        dir.write(BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"review": {
                    "provider": {"kind": "set", "value": "deepseek"},
                    "model": {"kind": "set", "value": "k3-256k"}
                }}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(outcome.errors[0].code, "settings_naming_model_missing");
        assert_eq!(outcome.errors[0].path, "harness.review.model");
        assert_eq!(dir.read(), before);
    }

    #[test]
    fn review_provider_change_clears_model_override() {
        let dir = TempDir::new("review-provider");
        dir.write(BASE);
        let patch = patch_with(
            &dir,
            serde_json::json!({"review": {
                "provider": {"kind": "set", "value": "kimi-work"},
                "model": {"kind": "set", "value": "k3-256k"}
            }}),
        );
        assert_eq!(apply(&dir, patch).status, SettingsApplyStatus::Applied);
        // 换 provider 不带 model → 清除 model 覆盖。
        let patch = patch_with(
            &dir,
            serde_json::json!({"review": {"provider": {"kind": "set", "value": "deepseek"}}}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["review"]["provider"],
            Value::String("deepseek".into())
        );
        assert!(value["harness"]["review"].get("model").is_none());
    }

    #[test]
    fn deleting_review_referenced_provider_requires_retarget() {
        let dir = TempDir::new("delete-review");
        dir.write(r#"{"harness":{"provider":"deepseek","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":false,"vision":false,"window":1024}]},"deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}},"review":{"provider":"kimi-work","model":"k3-256k"}}}"#);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(
            outcome.errors[0].code,
            "settings_provider_delete_referenced"
        );
        assert_eq!(outcome.errors[0].path, "harness.review.provider");
        assert_eq!(dir.read(), before);

        // 指定替代目标：改写 review.provider、清除 review.model。
        let patch = patch_with(
            &dir,
            serde_json::json!({"providers": [{"action": "delete", "id": "kimi-work",
                "review_after": {"kind": "provider", "value": "deepseek"}}]}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["review"]["provider"],
            Value::String("deepseek".into())
        );
        assert!(value["harness"]["review"].get("model").is_none());
        // 删除保护引用面：review 布尔只反映显式覆盖。
        assert!(
            only_provider(&outcome.snapshot, "deepseek")
                .references
                .review
        );
    }

    #[test]
    fn external_change_of_review_key_makes_conflict() {
        let dir = TempDir::new("review-conflict");
        dir.write(BASE);
        let patch = patch_with(
            &dir,
            serde_json::json!({"review": {"provider": {"kind": "set", "value": "deepseek"}}}),
        );
        let mut value = file_json(&dir);
        value["harness"]["review"] = serde_json::json!({"provider": "local-lab"});
        dir.write(&serde_json::to_string_pretty(&value).unwrap());

        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Conflict);
        assert_eq!(outcome.errors[0].code, "settings_revision_conflict");
        assert_eq!(
            file_json(&dir)["harness"]["review"]["provider"],
            Value::String("local-lab".into())
        );
    }

    #[test]
    fn settings_update_writing_review_is_rejected() {
        let dir = TempDir::new("review-protected");
        dir.write(BASE);
        let result = plan_key_changes_at(
            &dir.path(),
            &[KeyChange {
                key: "harness.review.provider".to_string(),
                value: Some(Value::String("deepseek".into())),
            }],
        );
        match result {
            Err(KeyToolError::Protected(entry, key)) => {
                assert_eq!(key, "harness.review.provider");
                assert!(entry.manual_entry.contains("审查模型区"));
            }
            other => panic!("期望 Protected，实际 {other:?}"),
        }
    }

    #[test]
    fn review_unknown_keys_are_preserved() {
        let dir = TempDir::new("review-unknown");
        dir.write(r#"{"harness":{"provider":"kimi-work","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":true,"window":262144}]}},"review":{"provider":"kimi-work","custom_note":"keep"}}}"#);
        let patch = patch_with(
            &dir,
            serde_json::json!({"review": {"model": {"kind": "set", "value": "k3-256k"}}}),
        );
        let outcome = apply(&dir, patch);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["review"]["custom_note"],
            Value::String("keep".into())
        );
        assert_eq!(
            value["harness"]["review"]["provider"],
            Value::String("kimi-work".into())
        );
        assert_eq!(
            value["harness"]["review"]["model"],
            Value::String("k3-256k".into())
        );
    }

    // -----------------------------------------------------------------
    // 非回归
    // -----------------------------------------------------------------

    #[test]
    fn non_regression_blocks_illegal_to_illegal_and_allows_unrelated_fix() {
        let dir = TempDir::new("non-regression");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":false,"window":0}]}}}}"#,
        );
        // 0 → 10000001：同一诊断码 / 路径 / 文案，但仍在改动路径上 → 必须拒绝。
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "kimi-work",
                    "models": [{"id": "k3-256k", "effort": true, "vision": false, "window": 10_000_001}]}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert!(outcome
            .errors
            .iter()
            .any(|error| error.code == "harness_model_window_invalid"));
        assert_eq!(dir.read(), before);

        // 0 → 262144：合法化 → 允许。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "kimi-work",
                    "models": [{"id": "k3-256k", "effort": true, "vision": false, "window": 262144}]}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
    }

    #[test]
    fn unrelated_invalid_entry_does_not_block_other_paths() {
        let dir = TempDir::new("non-regression-unrelated");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{
                "kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":false,"window":0}]},
                "deepseek":{"preset":"deepseek","api_key":"test-key-2222","models":[{"id":"ds-chat","effort":false,"vision":false,"window":1024}]}
            },"auto_compact":true}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"automation": {"auto_compact": {"kind": "set", "value": false}}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["providers"]["kimi-work"]["models"][0]["window"],
            0
        );
        assert_eq!(value["harness"]["auto_compact"], Value::Bool(false));
    }

    #[test]
    fn half_configured_and_generic_missing_base_url_are_blocked() {
        let dir = TempDir::new("half-config");
        let patch = patch_with(
            &dir,
            serde_json::json!({"providers": [{"action": "add", "id": "kimi-work", "preset": "kimi"},
            ]}),
        );
        assert_eq!(apply(&dir, patch).status, SettingsApplyStatus::Applied);

        // Key 非空 + models 空 → Blocked。
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "kimi-work",
                    "api_key": {"kind": "replace", "value": "test-key-9999"}}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert!(outcome
            .errors
            .iter()
            .any(|error| error.code == "harness_models_empty_when_configured"));
        assert_eq!(dir.read(), before);

        // generic 有 Key 或模型但缺 base_url → Blocked（哪怕诊断路径是 base_url）。
        let dir = TempDir::new("generic-base");
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [
                    {"action": "add", "id": "local-lab", "preset": "generic"},
                    {"action": "add", "id": "unused", "preset": "kimi"}
                ]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "local-lab",
                    "api_key": {"kind": "replace", "value": "test-key-8888"}}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert!(outcome
            .errors
            .iter()
            .any(|error| error.code == "harness_base_url_required"));
        assert_eq!(dir.read(), before);
    }

    #[test]
    fn empty_generic_entry_can_be_saved() {
        let dir = TempDir::new("empty-generic");
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "add", "id": "local-lab", "preset": "generic"}]}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let provider = only_provider(&outcome.snapshot, "local-lab");
        assert!(!provider.configured);
        assert_eq!(provider.status, ProviderStatus::MissingBaseUrl);
    }

    #[test]
    fn file_invalid_blocks_saving_and_reports_reason() {
        let dir = TempDir::new("file-invalid");
        dir.write(r#"{"editor":{"font_size":"15"}}"#);
        let before = dir.read();
        let outcome = apply(
            &dir,
            serde_json::json!({"base_revision": "whatever",
                "providers": [{"action": "add", "id": "x", "preset": "kimi"}]}),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::FileInvalid);
        assert_eq!(dir.read(), before);
        assert!(matches!(
            outcome.snapshot.file,
            SettingsFileState::Invalid { .. }
        ));
        assert_eq!(outcome.snapshot.revision, None);
    }

    #[test]
    fn concurrent_saves_with_same_revision_have_one_winner() {
        let dir = TempDir::new("concurrent");
        dir.write(BASE);
        let revision = revision(&dir);
        let first = serde_json::json!({
            "base_revision": revision,
            "automation": {"auto_compact": {"kind": "set", "value": false}}
        });
        let second = serde_json::json!({
            "base_revision": revision,
            "automation": {"auto_compact": {"kind": "set", "value": true}}
        });
        let outcome = apply(&dir, first);
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let outcome = apply(&dir, second);
        assert_eq!(outcome.status, SettingsApplyStatus::Conflict);
        assert_eq!(
            file_json(&dir)["harness"]["auto_compact"],
            Value::Bool(false)
        );
    }

    #[test]
    fn apply_result_returns_fresh_snapshot_and_warnings() {
        let dir = TempDir::new("fresh");
        dir.write(
            r#"{"harness":{"provider":"kimi-work","providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"k3-256k","effort":true,"vision":false,"window":1024}]}},"auto_compact":true}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"automation": {"auto_compact": {"kind": "reset"}}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        assert!(outcome.snapshot.automation.auto_compact.value);
        assert!(!outcome.snapshot.automation.auto_compact.explicit);
        assert_eq!(outcome.warnings, outcome.snapshot.diagnostics);
    }

    const WEB_BASE: &str = r#"{
        "harness": {
            "provider": "deepseek-work",
            "providers": {"deepseek-work": {
                "preset": "deepseek", "api_key": "stage1-secret", "models": []
            }},
            "web_access": {
                "enabled": true,
                "approval": "ask",
                "future_web_key": "keep",
                "origin_deny": [
                    "web_fetch(https://example.com)",
                    "web_fetch(https://example.org:8443)",
                    "cli(rm *)",
                    "web_fetch(HTTPS://EXAMPLE.COM)",
                    "web_fetch(https://example.com:443)",
                    "web_fetch(https://example.com/path)",
                    17,
                    "unknown_rule"
                ]
            }
        },
        "future_top_key": {"keep": true}
    }"#;

    /// WEB_BASE 的变体：解析成 JSON、改一处、再序列化（origin_deny 在 web_access 表里，字符串替换不再够用）。
    fn web_base_with(edit: impl FnOnce(&mut Value)) -> String {
        let mut value: Value = serde_json::from_str(WEB_BASE).unwrap();
        edit(&mut value);
        serde_json::to_string(&value).unwrap()
    }

    #[test]
    fn web_snapshot_has_raw_effective_provider_and_canonical_origins_without_key() {
        let dir = TempDir::new("web-snapshot");
        dir.write(WEB_BASE);
        let snapshot = snapshot(&dir);
        assert!(snapshot.web_access.effective.enabled);
        assert_eq!(
            snapshot.web_access.effective.approval,
            crate::harness::web::config::WebApproval::Ask
        );
        assert_eq!(
            snapshot.web_access.enabled,
            FieldState::Present(RawJsonValue {
                kind: RawJsonKind::Bool,
                text: "true".to_string()
            })
        );
        assert_eq!(
            snapshot.web_access.approval,
            FieldState::Present(RawJsonValue {
                kind: RawJsonKind::String,
                text: "ask".to_string()
            })
        );
        assert!(snapshot.web_access.invalid.is_none());
        assert_eq!(
            snapshot.web_access.provider.status,
            crate::harness::web::config::WebProviderStatus::Ready
        );
        assert_eq!(
            snapshot.web_access.provider.provider_id.as_deref(),
            Some("deepseek-work")
        );
        assert_eq!(
            snapshot.web_access.origins,
            vec![
                "https://example.com".to_string(),
                "https://example.org:8443".to_string()
            ]
        );
        let serialized = serde_json::to_string(&snapshot).unwrap();
        assert!(!serialized.contains("stage1-secret"));
        assert_eq!(
            snapshot.capabilities.web_approval_options,
            vec![
                crate::harness::web::config::WebApproval::AllowAll,
                crate::harness::web::config::WebApproval::Ask
            ]
        );
    }

    #[test]
    fn web_invalid_snapshot_does_not_resolve_provider_and_keeps_deny() {
        let dir = TempDir::new("web-invalid-snapshot");
        dir.write(&web_base_with(|value| {
            value["harness"]["web_access"]["enabled"] = serde_json::json!("yes");
        }));
        let snapshot = snapshot(&dir);
        assert!(!snapshot.web_access.effective.enabled);
        assert_eq!(
            snapshot.web_access.effective.approval,
            crate::harness::web::config::WebApproval::Ask
        );
        assert_eq!(
            snapshot
                .web_access
                .invalid
                .as_ref()
                .map(|item| item.code.as_str()),
            Some("web_access_config_invalid")
        );
        assert_eq!(
            snapshot.web_access.provider.status,
            crate::harness::web::config::WebProviderStatus::NotEvaluated
        );
        assert_eq!(snapshot.web_access.provider.provider_id, None);
        assert_eq!(snapshot.web_access.origins.len(), 2);
        assert_eq!(
            file_json(&dir)["harness"]["web_access"]["origin_deny"],
            serde_json::from_str::<Value>(
                &serde_json::from_str::<Value>(WEB_BASE).unwrap()["harness"]["web_access"]
                    ["origin_deny"]
                    .to_string()
            )
            .unwrap()
        );
    }

    #[test]
    fn web_patch_add_remove_clear_preserve_noncanonical_rules_and_unknown_keys() {
        let dir = TempDir::new("web-origin-patch");
        dir.write(WEB_BASE);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "add_origin": "HTTPS://EXAMPLE.NET:443/a?q=1"
                }}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let deny = file_json(&dir)["harness"]["web_access"]["origin_deny"]
            .as_array()
            .unwrap()
            .clone();
        assert_eq!(
            deny.last(),
            Some(&Value::String("web_fetch(https://example.net)".to_string()))
        );

        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {"remove_origin": "https://example.com/a"}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {"clear_origins": true}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["web_access"]["origin_deny"],
            serde_json::json!([
                "cli(rm *)",
                "web_fetch(HTTPS://EXAMPLE.COM)",
                "web_fetch(https://example.com:443)",
                "web_fetch(https://example.com/path)",
                17,
                "unknown_rule"
            ])
        );
        assert_eq!(
            value["harness"].get("permissions"),
            None,
            "旧键 harness.permissions 不再被读写、也不凭空出现"
        );
        assert_eq!(
            value["harness"]["web_access"]["future_web_key"],
            serde_json::json!("keep")
        );
        assert_eq!(
            value["harness"]["web_access"]["approval"],
            serde_json::json!("ask"),
            "origin 操作不得暗改 approval"
        );
        assert_eq!(value["future_top_key"], serde_json::json!({"keep": true}));
        assert!(outcome.snapshot.web_access.origins.is_empty());
    }

    #[test]
    fn web_patch_rejects_origin_operation_conflicts_without_mutation() {
        let cases = [
            (
                "add_and_clear",
                serde_json::json!({
                    "add_origin": "HTTPS://EXAMPLE.NET:443/a?q=1",
                    "clear_origins": true
                }),
            ),
            (
                "remove_and_clear",
                serde_json::json!({
                    "remove_origin": "https://example.com/a",
                    "clear_origins": true
                }),
            ),
            (
                "same_origin",
                serde_json::json!({
                    "add_origin": "https://example.net",
                    "remove_origin": "https://example.net"
                }),
            ),
            (
                "same_origin_after_canonicalization",
                serde_json::json!({
                    "add_origin": "HTTPS://EXAMPLE.NET:443/a?q=1",
                    "remove_origin": "https://example.net/another"
                }),
            ),
        ];
        for (name, web_access) in cases {
            let dir = TempDir::new("web-origin-conflict");
            dir.write(WEB_BASE);
            let before = dir.read();
            let before_revision = revision(&dir);
            let outcome = apply(
                &dir,
                patch_with(&dir, serde_json::json!({ "web_access": web_access })),
            );
            assert_eq!(outcome.status, SettingsApplyStatus::Blocked, "{name}");
            assert_eq!(
                outcome
                    .errors
                    .iter()
                    .map(|error| error.code.as_str())
                    .collect::<Vec<_>>(),
                vec!["settings_patch_invalid"],
                "{name}"
            );
            assert_eq!(dir.read(), before, "{name}");
            assert_eq!(revision(&dir), before_revision, "{name}");
        }
    }

    #[test]
    fn web_patch_allows_noncanonical_add_and_remove_for_different_origins() {
        let dir = TempDir::new("web-origin-distinct");
        dir.write(WEB_BASE);
        let before_revision = revision(&dir);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "add_origin": "HTTPS://EXAMPLE.NET:443/a?q=1",
                    "remove_origin": "https://example.com/a"
                }}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        assert_ne!(revision(&dir), before_revision);
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["web_access"]["origin_deny"],
            serde_json::json!([
                "web_fetch(https://example.org:8443)",
                "cli(rm *)",
                "web_fetch(HTTPS://EXAMPLE.COM)",
                "web_fetch(https://example.com:443)",
                "web_fetch(https://example.com/path)",
                17,
                "unknown_rule",
                "web_fetch(https://example.net)"
            ])
        );
        assert_eq!(
            outcome.snapshot.web_access.origins,
            vec![
                "https://example.org:8443".to_string(),
                "https://example.net".to_string()
            ]
        );
    }

    #[test]
    fn web_patch_set_reset_and_invalid_values_follow_byte_preservation() {
        let dir = TempDir::new("web-two-key-patch");
        dir.write(WEB_BASE);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "enabled": {"kind": "set", "value": false},
                    "approval": {"kind": "set", "value": "allow_all"}
                }}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        assert!(!outcome.snapshot.web_access.effective.enabled);
        assert_eq!(
            outcome.snapshot.web_access.provider.status,
            crate::harness::web::config::WebProviderStatus::Ready
        );
        assert_eq!(
            outcome.snapshot.web_access.provider.provider_id.as_deref(),
            Some("deepseek-work"),
            "disabled 只关闭执行；设置读面仍显示实际 provider"
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "enabled": {"kind": "reset"},
                    "approval": {"kind": "reset"}
                }}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Applied);
        let web = &file_json(&dir)["harness"]["web_access"];
        assert!(web.get("enabled").is_none());
        assert!(web.get("approval").is_none());
        assert_eq!(web["future_web_key"], serde_json::json!("keep"));

        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "approval": {"kind": "set", "value": "always"}
                }}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(dir.read(), before);
    }

    #[test]
    fn web_invalid_config_can_be_repaired_without_touching_provider_or_deny() {
        let dir = TempDir::new("web-repair");
        // 整表错形状（`"on"`）：origin_deny 本来就不在里面；修复写之后 web_access 只剩被写的两键。
        dir.write(&web_base_with(|value| {
            value["harness"]["web_access"] = serde_json::json!("on");
        }));
        let before = file_json(&dir);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "enabled": {"kind": "set", "value": true},
                    "approval": {"kind": "set", "value": "ask"}
                }}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let after = file_json(&dir);
        assert_eq!(
            after["harness"]["providers"],
            before["harness"]["providers"]
        );
        assert_eq!(
            after["harness"]["web_access"],
            serde_json::json!({"enabled": true, "approval": "ask"})
        );
    }

    /// 局部非法（`enabled` 类型不符）时的修复写：只改被写的两键，**origin_deny 与未知键原样保留**（不得顺手清空 deny）。
    #[test]
    fn web_invalid_enabled_repair_keeps_origin_deny_and_unknown_keys() {
        let dir = TempDir::new("web-repair-keeps-deny");
        dir.write(&web_base_with(|value| {
            value["harness"]["web_access"]["enabled"] = serde_json::json!("yes");
        }));
        let before = file_json(&dir);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "enabled": {"kind": "set", "value": true},
                    "approval": {"kind": "set", "value": "ask"}
                }}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let after = file_json(&dir);
        assert_eq!(after["harness"]["web_access"]["enabled"], true);
        assert_eq!(
            after["harness"]["web_access"]["origin_deny"],
            before["harness"]["web_access"]["origin_deny"]
        );
        assert_eq!(after["harness"]["web_access"]["future_web_key"], "keep");
    }

    #[test]
    fn web_malformed_origin_deny_is_not_reset() {
        let dir = TempDir::new("web-malformed-origin-deny");
        dir.write(r#"{"harness":{"web_access":{"origin_deny":"bad"}}}"#);
        let before = dir.read();
        let base_revision = revision(&dir);
        let outcome = apply(
            &dir,
            serde_json::json!({"base_revision": base_revision, "web_access": {"clear_origins": true}}),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Blocked,
            "{:?}",
            outcome.errors
        );
        assert_eq!(dir.read(), before, "错形状的 origin_deny 不得被重置或覆盖");
    }

    #[test]
    fn web_revision_covers_origin_deny_changes() {
        {
            let key = "origin_deny";
            let dir = TempDir::new("web-revision-permissions");
            dir.write(WEB_BASE);
            let base_revision = revision(&dir);
            let mut changed = file_json(&dir);
            changed["harness"]["web_access"][key]
                .as_array_mut()
                .unwrap()
                .push(Value::String(
                    "web_fetch(https://external-change.test)".to_string(),
                ));
            dir.write(&serde_json::to_string(&changed).unwrap());
            let before = dir.read();
            let outcome = apply(
                &dir,
                serde_json::json!({
                    "base_revision": base_revision,
                    "web_access": {"approval": {"kind": "set", "value": "allow_all"}}
                }),
            );
            assert_eq!(outcome.status, SettingsApplyStatus::Conflict, "{key}");
            assert_eq!(dir.read(), before, "{key}");
        }
    }

    #[test]
    fn web_revision_covers_direct_enabled_and_approval_changes() {
        for (key, value) in [
            ("enabled", Value::Bool(false)),
            ("approval", Value::String("allow_all".to_string())),
        ] {
            let dir = TempDir::new("web-revision-two-keys");
            dir.write(WEB_BASE);
            let base_revision = revision(&dir);
            let mut changed = file_json(&dir);
            changed["harness"]["web_access"][key] = value;
            dir.write(&serde_json::to_string(&changed).unwrap());
            assert_ne!(revision(&dir), base_revision, "{key}");
            let before = dir.read();
            let outcome = apply(
                &dir,
                serde_json::json!({
                    "base_revision": base_revision,
                    "web_access": {"add_origin": "https://example.net"}
                }),
            );
            assert_eq!(outcome.status, SettingsApplyStatus::Conflict, "{key}");
            assert_eq!(dir.read(), before, "{key}");
        }
    }

    #[test]
    fn web_revision_concurrent_approval_and_origin_have_exactly_one_winner() {
        let dir = TempDir::new("web-revision-race");
        dir.write(WEB_BASE);
        let base_revision = revision(&dir);
        let approval = serde_json::json!({
            "base_revision": base_revision,
            "web_access": {"approval": {"kind": "set", "value": "allow_all"}}
        });
        let origin = serde_json::json!({
            "base_revision": revision(&dir),
            "web_access": {"add_origin": "https://example.net"}
        });
        let path_a = dir.path();
        let path_b = dir.path();
        let (left, right) = std::thread::scope(|scope| {
            let left = scope.spawn(|| apply_at(&path_a, approval).unwrap());
            let right = scope.spawn(|| apply_at(&path_b, origin).unwrap());
            (left.join().unwrap(), right.join().unwrap())
        });
        let statuses = [left.status, right.status];
        assert_eq!(
            statuses
                .iter()
                .filter(|status| **status == SettingsApplyStatus::Applied)
                .count(),
            1
        );
        assert_eq!(
            statuses
                .iter()
                .filter(|status| **status == SettingsApplyStatus::Conflict)
                .count(),
            1
        );
        assert_ne!(revision(&dir), base_revision);
        let value = file_json(&dir);
        let approval_won = left.status == SettingsApplyStatus::Applied;
        assert_eq!(
            value["harness"]["web_access"]["approval"],
            serde_json::json!(if approval_won { "allow_all" } else { "ask" })
        );
        assert_eq!(
            value["harness"]["web_access"]["origin_deny"]
                .as_array()
                .unwrap()
                .contains(&Value::String("web_fetch(https://example.net)".to_string())),
            !approval_won
        );
    }

    #[test]
    fn web_backend_and_tavily_key_are_snapshot_and_patch_covered() {
        let dir = TempDir::new("web-tavily-backend");
        dir.write(WEB_BASE);
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "backend": {"kind": "set", "value": "tavily"},
                    "tavily_api_key": {"kind": "replace", "value": "tvly-canary-9999"}
                }}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["web_access"]["backend"],
            serde_json::json!("tavily")
        );
        assert_eq!(
            value["harness"]["web_access"]["tavily"]["api_key"],
            serde_json::json!("tvly-canary-9999")
        );
        // 另一后端与 origin_deny 逐字保留。
        assert_eq!(
            value["harness"]["providers"]["deepseek-work"]["api_key"],
            serde_json::json!("stage1-secret")
        );
        assert_eq!(
            value["harness"]["web_access"]["origin_deny"],
            serde_json::from_str::<Value>(WEB_BASE).unwrap()["harness"]["web_access"]
                ["origin_deny"]
        );
        let snapshot = &outcome.snapshot;
        assert_eq!(snapshot.web_access.effective.backend, WebBackend::Tavily);
        assert!(matches!(
            snapshot.web_access.tavily_key,
            ApiKeyState::Set { .. }
        ));
        assert_eq!(
            snapshot.web_access.provider.status,
            WebProviderStatus::Ready
        );
        assert_eq!(
            snapshot.web_access.provider.provider.as_deref(),
            Some("tavily")
        );
        assert_eq!(
            snapshot.web_access.provider.provider_id.as_deref(),
            Some("tavily")
        );
        assert_eq!(
            snapshot.web_access.backend,
            FieldState::Present(RawJsonValue {
                kind: RawJsonKind::String,
                text: "tavily".to_string()
            })
        );
        let serialized = serde_json::to_string(snapshot).unwrap();
        assert!(
            !serialized.contains("tvly-canary-9999"),
            "snapshot 不得回完整 Tavily Key"
        );

        // 清除 Key：只删 api_key，backend 不回落其他后端；状态变 MissingKey。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {"tavily_api_key": {"kind": "clear"}}}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["web_access"]["backend"],
            serde_json::json!("tavily")
        );
        assert!(value["harness"]["web_access"]["tavily"]
            .get("api_key")
            .is_none());
        assert_eq!(
            outcome.snapshot.web_access.provider.status,
            WebProviderStatus::MissingKey
        );
        assert!(matches!(
            outcome.snapshot.web_access.tavily_key,
            ApiKeyState::Unset
        ));
    }

    #[test]
    fn web_page_restore_deletes_backend_key_and_tavily_key_together() {
        let dir = TempDir::new("web-tavily-restore");
        dir.write(
            r#"{"harness": {"web_access": {
            "enabled": true,
            "approval": "ask",
            "backend": "tavily",
            "tavily": {"api_key": "tvly-canary-8888"}
        }}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {
                    "backend": {"kind": "reset"},
                    "tavily_api_key": {"kind": "clear"}
                }}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert!(value["harness"]["web_access"].get("backend").is_none());
        assert!(value["harness"]["web_access"]["tavily"]
            .get("api_key")
            .is_none());
        assert_eq!(
            outcome.snapshot.web_access.effective.backend,
            WebBackend::Deepseek
        );
    }

    #[test]
    fn web_backend_patch_rejects_unknown_enum_without_mutation() {
        let dir = TempDir::new("web-backend-invalid-patch");
        dir.write(WEB_BASE);
        let before = dir.read();
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"web_access": {"backend": {"kind": "set", "value": "browser"}}}),
            ),
        );
        assert_eq!(outcome.status, SettingsApplyStatus::Blocked);
        assert_eq!(dir.read(), before);
        assert!(outcome
            .errors
            .iter()
            .any(|error| error.path.starts_with("web_access.backend")
                || error.code == "settings_patch_invalid"));
    }

    #[test]
    fn web_backend_invalid_in_file_fails_closed_and_keeps_snapshot_readable() {
        let dir = TempDir::new("web-backend-invalid-file");
        dir.write(&web_base_with(|value| {
            value["harness"]["web_access"]["backend"] = serde_json::json!("browser");
        }));
        let snapshot = snapshot(&dir);
        assert_eq!(
            snapshot
                .web_access
                .invalid
                .as_ref()
                .map(|item| item.code.as_str()),
            Some("web_access_config_invalid")
        );
        assert!(!snapshot.web_access.effective.enabled);
        assert_eq!(
            snapshot.web_access.provider.status,
            WebProviderStatus::NotEvaluated
        );
    }

    #[test]
    fn web_revision_covers_backend_and_tavily_key_changes() {
        for (name, mutate) in [
            (
                "backend",
                (|value: &mut Value| {
                    value["harness"]["web_access"]["backend"] = serde_json::json!("tavily");
                }) as fn(&mut Value),
            ),
            ("tavily_key", |value: &mut Value| {
                value["harness"]["web_access"]["tavily"] =
                    serde_json::json!({"api_key": "tvly-external-0000"});
            }),
        ] {
            let dir = TempDir::new("web-revision-tavily");
            dir.write(WEB_BASE);
            let base_revision = revision(&dir);
            let mut changed = file_json(&dir);
            mutate(&mut changed);
            dir.write(&serde_json::to_string(&changed).unwrap());
            assert_ne!(revision(&dir), base_revision, "{name}");
            let before = dir.read();
            let outcome = apply(
                &dir,
                serde_json::json!({
                    "base_revision": base_revision,
                    "web_access": {"approval": {"kind": "set", "value": "allow_all"}}
                }),
            );
            assert_eq!(outcome.status, SettingsApplyStatus::Conflict, "{name}");
            assert_eq!(dir.read(), before, "{name}");
        }
    }

    // -----------------------------------------------------------------
    // json_object（逐模型 JSON 输出能力，harden-review-output 待裁决段的落地）
    // -----------------------------------------------------------------

    #[test]
    fn snapshot_exposes_raw_json_object_on_model_drafts() {
        let dir = TempDir::new("json-draft");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[
                {"id":"a","effort":true,"vision":false,"window":1024,"json_object":true},
                {"id":"b","effort":true,"vision":false,"window":1024,"json_object":false},
                {"id":"c","effort":true,"vision":false,"window":1024}
            ]}}}}"#,
        );
        let snapshot = snapshot(&dir);
        let drafts = &only_provider(&snapshot, "kimi-work").models;
        assert_eq!(drafts[0].json_object, Some(true));
        assert_eq!(drafts[1].json_object, Some(false));
        assert_eq!(drafts[2].json_object, None, "缺键按默认关（raw 面为 None）");
        assert!(drafts[0]
            .unknown_keys
            .iter()
            .all(|key| key != "json_object"));
    }

    #[test]
    fn invalid_json_object_type_is_kept_as_row_with_none_raw() {
        let dir = TempDir::new("json-invalid-type");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"a","effort":true,"vision":false,"window":1024,"json_object":"yes"}]}}}}"#,
        );
        let snapshot = snapshot(&dir);
        let draft = &only_provider(&snapshot, "kimi-work").models[0];
        assert_eq!(draft.json_object, None, "非布尔值在 raw 面按默认关（None）");
        assert!(
            draft.valid,
            "json_object 类型非法按 false + warning，保留模型行"
        );
    }

    #[test]
    fn model_patch_writes_json_object_and_defaults_to_off() {
        let dir = TempDir::new("json-patch");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"a","effort":true,"vision":false,"window":1024}]}}}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "kimi-work",
                    "models": [{"id": "a", "effort": true, "vision": false, "window": 1024, "json_object": true}]}]}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["providers"]["kimi-work"]["models"][0]["json_object"],
            Value::Bool(true)
        );

        // 不传 json_object → 按 false 落盘（缺键按关，旧 true 不通过 unknown 复活）。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "kimi-work",
                    "models": [{"id": "a", "effort": true, "vision": false, "window": 2048}]}]}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["providers"]["kimi-work"]["models"][0]["json_object"],
            Value::Bool(false)
        );
    }

    #[test]
    fn json_object_survives_unrelated_save_and_reopen() {
        let dir = TempDir::new("json-survive");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"a","effort":true,"vision":false,"window":1024,"json_object":true}]}},"auto_compact":true}}"#,
        );
        // 只改无关键：端点 / 协议都没动，json_object 必须原样保留（支持不动其他键）。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"automation": {"auto_compact": {"kind": "set", "value": false}}}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["providers"]["kimi-work"]["models"][0]["json_object"],
            Value::Bool(true),
            "无关保存不得清 json_object"
        );
        // 重开快照仍读回 true。
        let snapshot = snapshot(&dir);
        assert_eq!(
            only_provider(&snapshot, "kimi-work").models[0].json_object,
            Some(true)
        );
    }

    #[test]
    fn changing_base_url_clears_json_object() {
        let dir = TempDir::new("json-base-url");
        dir.write(
            r#"{"harness":{"providers":{"local-lab":{"preset":"generic","base_url":"http://127.0.0.1:8080/v1","models":[{"id":"m","effort":false,"vision":false,"window":1024,"json_object":true}]}}}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "local-lab",
                    "base_url": {"kind": "set", "value": "http://127.0.0.1:9090/v1"}}]}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert!(
            value["harness"]["providers"]["local-lab"]["models"][0]
                .get("json_object")
                .is_none(),
            "端点变化后 json_object 必须清掉"
        );
    }

    #[test]
    fn changing_wire_clears_json_object() {
        let dir = TempDir::new("json-wire");
        dir.write(
            r#"{"harness":{"providers":{"local-lab":{"preset":"generic","base_url":"http://127.0.0.1:8080/v1","wire_api":"chat_completions","models":[{"id":"m","effort":false,"vision":false,"window":1024,"json_object":true}]}}}}"#,
        );
        // chat_completions → responses：协议变了，旧的 true 失效 → 清（即便两档都支持）。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "local-lab",
                    "wire_api": {"kind": "set", "value": "responses"}}]}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert!(
            value["harness"]["providers"]["local-lab"]["models"][0]
                .get("json_object")
                .is_none(),
            "协议变化后 json_object 必须清掉"
        );
    }

    #[test]
    fn changing_wire_to_unsupported_clears_json_object() {
        let dir = TempDir::new("json-wire-unsupported");
        dir.write(
            r#"{"harness":{"providers":{"local-lab":{"preset":"generic","base_url":"http://127.0.0.1:8080/v1","wire_api":"responses","models":[{"id":"m","effort":false,"vision":false,"window":1024,"json_object":true}]}}}}"#,
        );
        // responses → anthropic_messages（不支持 json_object）：协议变了 → 清掉，不得保存 true。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "local-lab",
                    "wire_api": {"kind": "set", "value": "anthropic_messages"}}]}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert!(
            value["harness"]["providers"]["local-lab"]["models"][0]
                .get("json_object")
                .is_none(),
            "换成不支持 json_object 的协议后必须清掉"
        );
    }

    /// 等价地址不算端点变化（settings delta：「仅增加地址末尾斜杠则保留声明」）。
    #[test]
    fn equivalent_base_url_keeps_json_object() {
        for (initial, next) in [
            (
                r#""base_url":"http://127.0.0.1:8080/v1","#,
                "http://127.0.0.1:8080/v1/",
            ),
            ("", "https://api.deepseek.com"),
        ] {
            let preset = if initial.is_empty() {
                "deepseek"
            } else {
                "generic"
            };
            let key = if initial.is_empty() {
                r#""api_key":"test-key-1111","#
            } else {
                ""
            };
            let dir = TempDir::new("json-equivalent-base-url");
            dir.write(&format!(
                r#"{{"harness":{{"providers":{{"p":{{"preset":"{preset}",{key}{initial}"models":[{{"id":"m","effort":false,"vision":false,"window":1024,"json_object":true}}]}}}}}}}}"#
            ));
            let outcome = apply(
                &dir,
                patch_with(
                    &dir,
                    serde_json::json!({"providers": [{"action": "update", "id": "p",
                        "base_url": {"kind": "set", "value": next}}]}),
                ),
            );
            assert_eq!(
                outcome.status,
                SettingsApplyStatus::Applied,
                "{:?}",
                outcome.errors
            );
            let value: Value = serde_json::from_str(&dir.read()).unwrap();
            assert_eq!(
                value["harness"]["providers"]["p"]["models"][0]["json_object"],
                Value::Bool(true),
                "{preset} {next}：等价地址不得清 json_object"
            );
        }
    }

    #[test]
    fn writing_same_base_url_does_not_clear_json_object() {
        let dir = TempDir::new("json-same-base-url");
        dir.write(
            r#"{"harness":{"providers":{"local-lab":{"preset":"generic","base_url":"http://127.0.0.1:8080/v1","models":[{"id":"m","effort":false,"vision":false,"window":1024,"json_object":true}]}}}}"#,
        );
        // 写同值：生效端点实际没变 → 不清（「实际变化」按最终生效值判）。
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "local-lab",
                    "base_url": {"kind": "set", "value": "http://127.0.0.1:8080/v1"}}]}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        assert_eq!(
            value["harness"]["providers"]["local-lab"]["models"][0]["json_object"],
            Value::Bool(true),
            "端点实际没变不得清 json_object"
        );
    }

    #[test]
    fn model_update_keeps_unknown_subkeys_and_treats_json_object_as_known() {
        let dir = TempDir::new("json-unknown");
        dir.write(
            r#"{"harness":{"providers":{"kimi-work":{"preset":"kimi","api_key":"test-key-1111","models":[{"id":"a","effort":true,"vision":false,"window":1024,"json_object":true,"note":"keep"}]}}}}"#,
        );
        let outcome = apply(
            &dir,
            patch_with(
                &dir,
                serde_json::json!({"providers": [{"action": "update", "id": "kimi-work",
                    "models": [{"id": "a", "effort": true, "vision": false, "window": 2048, "json_object": true}]}]}),
            ),
        );
        assert_eq!(
            outcome.status,
            SettingsApplyStatus::Applied,
            "{:?}",
            outcome.errors
        );
        let value = file_json(&dir);
        let model = &value["harness"]["providers"]["kimi-work"]["models"][0];
        assert_eq!(model["json_object"], Value::Bool(true));
        assert_eq!(
            model["note"],
            Value::String("keep".into()),
            "真未知子键仍按 id 保留"
        );
    }
}
