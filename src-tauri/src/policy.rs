//! vault 权限策略文件（change add-vault-permission-policy-dec12，ADR 0011 第 3、6 节）。
//!
//! `<vault>/.lumir/permissions.json` 声明 harness 的权限策略；本环（第 1 环）只有一个字段
//! `deny`：相对 vault 根的路径或 glob，命中的路径对 **agent** 不可见（vault 工具、提示词装配、
//! skill、子代理定义、图片语义命名、编辑器上下文；用户自己的文件操作不经本模块）。
//!
//! ## 单一真源（REVIEW.md「同一语义两处真源」条）
//!
//! 匹配语义只在 [`Policy::matches`] 一处实现；路径折回 vault 相对串、符号链接与大小写处理
//! 只在本模块的 [`path_denied`] / [`effective_rel`] 一处实现。任何接入点（`fs_io` 的 agent 闸、
//! `harness::tools`、`context`、`agents`、`attachment_naming`、`turn`）MUST NOT 各自再造匹配。
//!
//! ## 失败口径
//!
//! - 文件不存在 ⇒ 空 deny。
//! - 文件存在但读不出 / JSON 非法 / 顶层非对象 / 未知键 / `deny` 非字符串数组 / 模式非法 ⇒
//!   [`PolicyError`]（fail-closed）：发起新回合处拒绝（`harness::start_turn`），工具执行处
//!   回 `policy_invalid`；[`path_denied`] 在读不出策略时按「命中」处理（宁可多挡）。
//! - 未知键也非法：`"deyn"` 这类拼写错误若被静默忽略，等于静默解除全部隐私边界。
//!
//! ## 匹配语义（design §2.3）
//!
//! 模式与目标路径都按 `/` 分段、折叠后比较（APFS 默认大小写折叠，口径见 [`fold`]）。`*` 匹配段内任意字符，`**`
//! 作为独立段匹配零段或多段；`**` 夹在段内按 `*` 处理。命中一个目录即覆盖整个子树；以 `/`
//! 结尾的模式只匹配目录；`X/**` 等价于 `X/`（连同目录自身一起覆盖——更私密的读法）。
//! 只支持 `*` 与 `**`，`?`、`[]`、`{}` 按字面字符。路径与模式比较前统一经 [`fold`]（NFD + Unicode 完整 case folding；NFC / NFD 形态与 `σ`/`ς`、`ß`/`ss` 这类 APFS 等价名互相命中）。
//!
//! 策略文件本身不受 deny 约束（design §4：「读取不受限，agent 可以读它来回答『你能访问哪些
//! 地方』」），[`Policy::matches`] 对它恒返回 false。

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use sha2::{Digest, Sha256};

/// 策略文件的 vault 相对路径（写工具自保护、批准卡、错误文案共用这一份）。
pub const POLICY_REL: &str = ".lumir/permissions.json";
/// 策略文件所在目录（vault 相对）。移动 / 删除它等于移动 / 删除策略文件，自保护一并覆盖。
pub const POLICY_DIR_REL: &str = ".lumir";
/// 宿主托管脚本目录（vault 相对，ADR 0016 第 2 节访问表）：它本身及其全部后代对 agent 写类
/// 工具一律 `policy_file_protected`；读不受限、不隐藏。写入只走宿主确认通道
/// （[`crate::fs_io::script_files`]）。`.lumir/agents/**` 不在此列（现状可写，ADR 0016 不改）。
pub const SCRIPTS_DIR_REL: &str = ".lumir/scripts";

/// 策略文件的不可用原因（fail-closed 的载荷）：`message` 只写第一处错误，不含文件路径
/// （路径由 [`POLICY_REL`] 单独承载，调用方分别入参数槽位）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PolicyError {
    pub message: String,
}

impl std::fmt::Display for PolicyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{POLICY_REL}：{}", self.message)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Pattern {
    /// 非空段（已折叠，见 [`fold`]）；`**` 段独立表示。
    segments: Vec<String>,
    /// 与 `segments` 同形、保留原文大小写（沙箱规则按真实路径写字面段用）。
    raw_segments: Vec<String>,
    /// 以 `/` 结尾（或 `X/**` 归一而来）：命中的必须是目录。
    dir_only: bool,
    /// 与 `segments` 同形，但按 [`fold_legacy`] 折叠（有意的第二路径，见 [`fold_legacy`]）。
    legacy_segments: Vec<String>,
}

/// 沙箱级别（change add-cli-run-sandbox-dec12 / replace-permission-modes-with-review-tiers-dec12）：
/// `strict`（本环起缺省）、`permissive`（第 2 环的缺省）、`off`（只能由人设置）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SandboxMode {
    Strict,
    Permissive,
    Off,
}

impl SandboxMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Strict => "strict",
            Self::Permissive => "permissive",
            Self::Off => "off",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "strict" => Some(Self::Strict),
            "permissive" => Some(Self::Permissive),
            "off" => Some(Self::Off),
            _ => None,
        }
    }
}

/// 审批档位（ADR 0011 第 5 节）：只决定越界动作由谁决定，与 [`SandboxMode`] 相互独立。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Tier {
    /// 审查代批（缺省）。
    #[default]
    Review,
    /// 逐个问我。
    Ask,
    /// 完全放开。
    Full,
}

impl Tier {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Review => "review",
            Self::Ask => "ask",
            Self::Full => "full",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "review" => Some(Self::Review),
            "ask" => Some(Self::Ask),
            "full" => Some(Self::Full),
            _ => None,
        }
    }
}

/// 授权访问级别：`read` 或 `write`（`write` 随严格沙箱级别加入，写授权同时包含读）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GrantAccess {
    Read,
    Write,
}

impl GrantAccess {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Write => "write",
        }
    }
}

/// 命令规则的结论（design §4）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CommandDecision {
    /// 确定性拒绝，不经审查也不问人。
    Forbid,
    /// 越界动作，按档位处理。
    Review,
    /// 免掉默认必审清单中的条目。
    Allow,
}

impl CommandDecision {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Forbid => "forbid",
            Self::Review => "review",
            Self::Allow => "allow",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "forbid" => Some(Self::Forbid),
            "review" => Some(Self::Review),
            "allow" => Some(Self::Allow),
            _ => None,
        }
    }
}

/// 一条 vault 命令规则：命令前缀模式 + 结论。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommandRule {
    pub pattern: String,
    pub decision: CommandDecision,
}

/// 命令规则模式的合法性：非空、无换行与 NUL。
pub fn validate_command_pattern(pattern: &str) -> Result<(), String> {
    if pattern.trim().is_empty() {
        return Err("pattern 为空".to_string());
    }
    if pattern.contains('\n') || pattern.contains('\r') || pattern.contains('\0') {
        return Err("pattern 不能含换行或 NUL".to_string());
    }
    Ok(())
}

/// 审查指引（白话句子，追加在审查模型默认策略之后；ADR 0011 第 3 节）。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ReviewGuidance {
    pub allow: Vec<String>,
    pub block: Vec<String>,
}

impl ReviewGuidance {
    pub fn is_empty(&self) -> bool {
        self.allow.is_empty() && self.block.is_empty()
    }
}

/// 一条授权（change add-cli-run-sandbox-dec12）：vault 外的绝对路径 + 访问级别。
/// `path` 保持文件里的原文；比较与匹配用 [`normalize_grant_path`] 的结果。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Grant {
    pub path: String,
    pub access: GrantAccess,
}

/// 授权路径的合法性：非空、绝对路径、不含 `..` 段、不含 NUL。返回人话原因（不含路径本身）。
pub fn validate_grant_path(path: &str) -> Result<(), String> {
    if path.is_empty() {
        return Err("path 为空串".to_string());
    }
    if path.contains('\0') {
        return Err("path 含 NUL 字符".to_string());
    }
    if !path.starts_with('/') {
        return Err("path 必须是绝对路径（以 / 开头）".to_string());
    }
    if path.split('/').any(|segment| segment == "..") {
        return Err("path 不能含 .. 段".to_string());
    }
    Ok(())
}

/// 授权路径的词法归一（折叠重复的 `/`、去掉 `.` 段与尾斜杠）：同一路径的不同写法判重 /
/// 按键移除时用它比较。不碰文件系统。
pub fn normalize_grant_path(path: &str) -> String {
    let parts: Vec<&str> = path
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .collect();
    format!("/{}", parts.join("/"))
}

/// 已解析的策略：`deny`（第 1 环）+ `grants` / `sandbox`（第 2 环）+ `tier` / `commands` /
/// `review_guidance`（第 3 环）。
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Policy {
    deny: Vec<String>,
    compiled: Vec<Pattern>,
    grants: Vec<Grant>,
    /// 文件里显式写了才有值（写回时原样保留；缺省按 `strict`）。
    sandbox: Option<SandboxMode>,
    /// 同上（缺省按 `review`）。
    tier: Option<Tier>,
    commands: Vec<CommandRule>,
    review_guidance: Option<ReviewGuidance>,
}

/// 编译后的一条 deny 模式的只读视图（沙箱规则生成用；模式语法只在本模块定义）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PatternView<'a> {
    /// 折叠后的非空段；`**` 段独立表示。
    pub segments: &'a [String],
    /// 与 `segments` 同形、保留原文大小写。
    pub raw_segments: &'a [String],
    /// 以 `/` 结尾（或 `X/**` 归一而来）：命中的必须是目录。
    pub dir_only: bool,
}

/// 一条模式的合法性（与 [`Policy::parse`]、`permissions_update` 入参校验共用）。
/// 返回人话原因；不含模式本身（调用方带上下文拼接）。
pub fn validate_pattern(pattern: &str) -> Result<(), String> {
    if pattern.is_empty() {
        return Err("模式为空串".to_string());
    }
    if pattern.starts_with('/') {
        return Err("模式不能以 / 开头（只允许相对 vault 根的路径）".to_string());
    }
    if pattern.split('/').any(|segment| segment == "..") {
        return Err("模式不能含 .. 段".to_string());
    }
    if compile(pattern).is_none() {
        return Err("模式里没有任何路径段".to_string());
    }
    Ok(())
}

/// 模式与路径比较前的统一折叠：**NFD 规范分解 + Unicode 完整 case folding，再收成 NFC**（canonical caseless matching，
/// 不用 NFKC：APFS 不把全角 `Ａ` 与 `A` 视同）。macOS 文件名可能是 NFD（HFS+ / 压缩包 / 部分应用），
/// 模式多半是 NFC；APFS 与 Seatbelt 都不区分规范化形式，匹配这一侧也必须不区分，否则 `**/café*` 对 NFD 的
/// `cafe\u{301}-x.md` 判「不命中」（评审 review-b-r1-delta1 N-P2-1）：vault 工具放行读取、沙箱的祖先链保护漏掉它。
///
/// 大小写口径与 APFS 逐点对齐（2026-12-16 实测，见 change `deny-unicode-casefold` 的 design）：`σ/ς`、`s/ſ`、
/// `μ/µ`、`ß/ss`、`ﬁ/fi` 在 APFS 上是同一个文件名，而 `str::to_lowercase` 不折叠它们，deny 因此可被绕过。
/// 标准库没有 case folding 接口，这里用「逐字符 大写→小写」近似完整折叠（`ß`→`SS`→`ss`、`ς`→`Σ`→`σ`、
/// `ſ`→`S`→`s`、`µ`→`Μ`→`μ`、`ﬁ`→`FI`→`fi`），迭代到不动点（`ẞ`→`ß`→`ss` 要两轮）。
/// 唯一例外是 `ı`（U+0131）：它的大写是 `I`，但 APFS 不把它与 `i` 视同，所以原样保留（逐字符处理也避免了
/// `to_lowercase` 对整串做的词尾 `ς` 上下文判定）。
fn fold(text: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    let mut current: String = text.nfd().collect();
    // 不动点迭代；已知最长链是 `ẞ` 的两轮，上限 4 轮留余量。
    for _ in 0..4 {
        let mut next = String::with_capacity(current.len());
        for ch in current.chars() {
            if ch == '\u{131}' {
                next.push(ch);
            } else {
                next.extend(ch.to_uppercase().flat_map(char::to_lowercase));
            }
        }
        let next: String = next.nfd().collect();
        if next == current {
            break;
        }
        current = next;
    }
    // 收尾回到 NFC：等价关系与 NFD 输出完全相同（两侧都过同一折叠），但 `*` / 前缀按「用户看到的字」切分。
    // 否则 `cafe*` 会因 NFD 的 cafe + U+0301 以 cafe 开头而误命中 café（见测试 nfc_and_nfd_spellings_match_each_other）。
    current.nfc().collect()
}

/// **旧折叠（NFC + 简单小写），有意保留的第二路径**。
///
/// 新 [`fold`] 收尾用 NFC：`ß`/`ſ`/`ﬁ` 展开后的末字母会与后随的组合符重组（`ß\u{307}` → `sṡ`），
/// 使 `ß*` 这类 glob 对「展开字符 + 组合符」的名字比旧实现更松（评审 r1 P1-1，四组反例见
/// `legacy_fold_union_never_loosens_glob_denials`）。为保证「纯收紧」成立，所有 deny / 受保护判定取
/// **旧折叠命中 ∨ 新折叠命中**。这是对「同一语义两处真源」的有意例外，两条路径都只在本模块。
/// 消费者：`Policy::matches`、`is_policy_file_or_ancestor`、`names_equivalent`。
/// 可删除条件：能证明新折叠在 glob 下 ⊇ 旧折叠（例如新折叠改为按分解形态做前缀判定且对拍零放宽）。
fn fold_legacy(text: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    text.nfc().collect::<String>().to_lowercase()
}

/// 路径 / 名字的折叠形态（同 [`fold`]）：供「先折叠、再用大小写敏感匹配器比较」的写入口闸共用同一口径。
pub fn fold_name(text: &str) -> String {
    fold(text)
}

/// 两段文本在 deny 口径下是否同名（经 [`fold`]）。供路径段比较点（如 `.lumir` 目录名判定）与 deny 匹配共用同一折叠。
pub fn names_equivalent(a: &str, b: &str) -> bool {
    fold(a) == fold(b) || fold_legacy(a) == fold_legacy(b)
}

fn split_segments(lowered: &str) -> Vec<String> {
    lowered
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .map(str::to_string)
        .collect()
}

fn compile(pattern: &str) -> Option<Pattern> {
    let lowered = fold(pattern);
    let mut dir_only = lowered.ends_with('/');
    let mut segments: Vec<String> = split_segments(&lowered);
    let mut legacy_segments: Vec<String> = split_segments(&fold_legacy(pattern));
    let mut raw_segments: Vec<String> = pattern
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .map(str::to_string)
        .collect();
    // `X/**` ≡ `X/`：连目录自身一起覆盖（见模块文档）。
    if segments.len() > 1 && segments.last().map(String::as_str) == Some("**") {
        segments.pop();
        raw_segments.pop();
        dir_only = true;
    }
    if legacy_segments.len() > 1 && legacy_segments.last().map(String::as_str) == Some("**") {
        legacy_segments.pop();
    }
    if segments.is_empty() {
        return None;
    }
    Some(Pattern {
        segments,
        raw_segments,
        dir_only,
        legacy_segments,
    })
}

impl Policy {
    /// 空策略（文件不存在）。
    pub fn empty() -> Self {
        Self::default()
    }

    /// 由 deny 列表构造（`permissions_update` 的计划结果与单测用）；逐条过 [`validate_pattern`]。
    pub fn from_deny(deny: Vec<String>) -> Result<Self, PolicyError> {
        let mut compiled = Vec::with_capacity(deny.len());
        for (index, pattern) in deny.iter().enumerate() {
            validate_pattern(pattern).map_err(|reason| PolicyError {
                message: format!("deny[{index}]（{pattern}）非法：{reason}"),
            })?;
            compiled.extend(compile(pattern));
        }
        Ok(Self {
            deny,
            compiled,
            ..Self::default()
        })
    }

    /// 在保留其余字段的前提下换 deny / grants（`permissions_update` 的变更结果）。
    pub fn with_lists(&self, deny: Vec<String>, grants: Vec<Grant>) -> Result<Self, PolicyError> {
        let mut next = Self::from_deny(deny)?;
        next.grants = grants;
        next.sandbox = self.sandbox;
        next.tier = self.tier;
        next.commands = self.commands.clone();
        next.review_guidance = self.review_guidance.clone();
        Ok(next)
    }

    /// 解析文件文本（第一处错误即返回；字段按字典序检查，结果确定）。
    pub fn parse(text: &str) -> Result<Self, PolicyError> {
        let value: serde_json::Value = serde_json::from_str(text).map_err(|e| PolicyError {
            message: format!("不是合法 JSON：{e}"),
        })?;
        let Some(object) = value.as_object() else {
            return Err(PolicyError {
                message: "顶层必须是对象".to_string(),
            });
        };
        let mut keys: Vec<&String> = object.keys().collect();
        keys.sort();
        for key in keys {
            if !matches!(
                key.as_str(),
                "deny" | "grants" | "sandbox" | "tier" | "commands" | "review_guidance"
            ) {
                return Err(PolicyError {
                    message: format!("未知字段 {key}"),
                });
            }
        }
        let mut deny = Vec::new();
        if let Some(raw) = object.get("deny") {
            let Some(items) = raw.as_array() else {
                return Err(PolicyError {
                    message: "deny 必须是字符串数组".to_string(),
                });
            };
            for (index, item) in items.iter().enumerate() {
                let Some(pattern) = item.as_str() else {
                    return Err(PolicyError {
                        message: format!("deny[{index}] 不是字符串"),
                    });
                };
                deny.push(pattern.to_string());
            }
        }
        let mut grants = Vec::new();
        if let Some(raw) = object.get("grants") {
            let Some(items) = raw.as_array() else {
                return Err(PolicyError {
                    message: "grants 必须是对象数组".to_string(),
                });
            };
            for (index, item) in items.iter().enumerate() {
                grants.push(parse_grant(index, item)?);
            }
        }
        let sandbox = match object.get("sandbox") {
            None => None,
            Some(serde_json::Value::String(mode)) => match SandboxMode::parse(mode) {
                Some(mode) => Some(mode),
                None => {
                    return Err(PolicyError {
                        message: format!(
                            "sandbox 取值 {mode} 非法（只接受 strict / permissive / off）"
                        ),
                    })
                }
            },
            Some(_) => {
                return Err(PolicyError {
                    message: "sandbox 必须是字符串（strict / permissive / off）".to_string(),
                })
            }
        };
        let tier = match object.get("tier") {
            None => None,
            Some(serde_json::Value::String(text)) => match Tier::parse(text) {
                Some(tier) => Some(tier),
                None => {
                    return Err(PolicyError {
                        message: format!("tier 取值 {text} 非法（只接受 review / ask / full）"),
                    })
                }
            },
            Some(_) => {
                return Err(PolicyError {
                    message: "tier 必须是字符串（review / ask / full）".to_string(),
                })
            }
        };
        let commands = match object.get("commands") {
            None => Vec::new(),
            Some(serde_json::Value::Array(items)) => {
                let mut rules = Vec::with_capacity(items.len());
                for (index, item) in items.iter().enumerate() {
                    rules.push(parse_command_rule(index, item)?);
                }
                rules
            }
            Some(_) => {
                return Err(PolicyError {
                    message: "commands 必须是对象数组".to_string(),
                })
            }
        };
        let review_guidance = match object.get("review_guidance") {
            None => None,
            Some(value) => Some(parse_review_guidance(value)?),
        };
        let mut policy = Self::from_deny(deny)?;
        policy.grants = grants;
        policy.sandbox = sandbox;
        policy.tier = tier;
        policy.commands = commands;
        policy.review_guidance = review_guidance;
        Ok(policy)
    }

    /// 读取并解析 `<root>/.lumir/permissions.json`（每次判定都读最新内容，design §2.2）。
    pub fn load(root: &Path) -> Result<Self, PolicyError> {
        match read_raw(root)? {
            Some(text) => Self::parse(&text),
            None => Ok(Self::empty()),
        }
    }

    /// 现行 deny 列表（文件里的原文，顺序保持）。
    pub fn deny(&self) -> &[String] {
        &self.deny
    }

    /// **匹配的唯一实现**：`rel` 是 vault 相对路径（`/` 分隔；canonicalize 过的调用方给真身
    /// 路径，其余调用方给词法路径并自负后果），`is_dir` 供「以 `/` 结尾只匹配目录」判定。
    /// 策略文件自身恒不命中（读取不受限）。
    pub fn matches(&self, rel: &str, is_dir: bool) -> bool {
        if self.compiled.is_empty() {
            return false;
        }
        let lowered = fold(rel);
        let legacy = fold_legacy(rel);
        let path: Vec<&str> = lowered
            .split('/')
            .filter(|segment| !segment.is_empty() && *segment != ".")
            .collect();
        let legacy_path: Vec<&str> = legacy
            .split('/')
            .filter(|segment| !segment.is_empty() && *segment != ".")
            .collect();
        if path.is_empty() {
            return false;
        }
        // 策略文件自豁免只按旧折叠判：豁免是放行方向，新折叠多认的写法（`permiſſions.json`）不扩大豁免。
        if legacy_path.join("/") == POLICY_REL {
            return false;
        }
        let hit = |segments_of: &dyn Fn(&Pattern) -> &Vec<String>, path: &[&str]| {
            self.compiled.iter().any(|pattern| {
                (1..=path.len()).any(|take| {
                    // 前缀是目录（`take < len`）天然成立；整条路径本身要看 `is_dir`。
                    let prefix_is_dir = take < path.len() || is_dir;
                    if pattern.dir_only && !prefix_is_dir {
                        return false;
                    }
                    segments_match(segments_of(pattern), &path[..take])
                })
            })
        };
        // 新折叠命中 ∨ 旧折叠命中（见 [`fold_legacy`]）。
        hit(&|p| &p.segments, &path) || hit(&|p| &p.legacy_segments, &legacy_path)
    }

    /// 现行授权列表（文件里的原文，顺序保持）。
    pub fn grants(&self) -> &[Grant] {
        &self.grants
    }

    /// 生效的沙箱级别（文件里没写 ⇒ `strict`）。
    pub fn sandbox_mode(&self) -> SandboxMode {
        self.sandbox.unwrap_or(SandboxMode::Strict)
    }

    /// 生效的审批档位（文件里没写 ⇒ `review`）。
    pub fn tier(&self) -> Tier {
        self.tier.unwrap_or_default()
    }

    /// vault 命令规则（文件序）。
    pub fn commands(&self) -> &[CommandRule] {
        &self.commands
    }

    /// vault 审查指引（没写 ⇒ 空）。
    pub fn review_guidance(&self) -> ReviewGuidance {
        self.review_guidance.clone().unwrap_or_default()
    }

    /// 编译后的 deny 模式（沙箱规则生成用）。
    pub fn patterns(&self) -> impl Iterator<Item = PatternView<'_>> {
        self.compiled.iter().map(|pattern| PatternView {
            segments: &pattern.segments,
            raw_segments: &pattern.raw_segments,
            dir_only: pattern.dir_only,
        })
    }

    /// 序列化为落盘形态（缩进 2 空格 + 末尾换行）。`grants` 为空且 `sandbox` 未显式写过时
    /// 与第 1 环的形态逐字节相同；写回时不丢任何已有字段（尤其是人手写的 `sandbox: off`）。
    pub fn render(&self) -> String {
        let mut value = serde_json::json!({ "deny": self.deny });
        if !self.grants.is_empty() {
            value["grants"] = serde_json::Value::Array(
                self.grants
                    .iter()
                    .map(|grant| {
                        serde_json::json!({
                            "path": grant.path,
                            "access": grant.access.as_str(),
                        })
                    })
                    .collect(),
            );
        }
        if let Some(mode) = self.sandbox {
            value["sandbox"] = serde_json::json!(mode.as_str());
        }
        if let Some(tier) = self.tier {
            value["tier"] = serde_json::json!(tier.as_str());
        }
        if !self.commands.is_empty() {
            value["commands"] = serde_json::Value::Array(
                self.commands
                    .iter()
                    .map(|rule| {
                        serde_json::json!({
                            "pattern": rule.pattern,
                            "decision": rule.decision.as_str(),
                        })
                    })
                    .collect(),
            );
        }
        if let Some(guidance) = &self.review_guidance {
            value["review_guidance"] =
                serde_json::json!({ "allow": guidance.allow, "block": guidance.block });
        }
        let mut text = serde_json::to_string_pretty(&value).unwrap_or_else(|_| "{}".to_string());
        text.push('\n');
        text
    }
}

/// 解析一条命令规则：只认 `pattern` 与 `decision`。
fn parse_command_rule(index: usize, item: &serde_json::Value) -> Result<CommandRule, PolicyError> {
    let Some(object) = item.as_object() else {
        return Err(PolicyError {
            message: format!("commands[{index}] 不是对象"),
        });
    };
    let mut keys: Vec<&String> = object.keys().collect();
    keys.sort();
    for key in keys {
        if !matches!(key.as_str(), "pattern" | "decision") {
            return Err(PolicyError {
                message: format!("commands[{index}] 含未知字段 {key}"),
            });
        }
    }
    let Some(pattern) = object.get("pattern").and_then(|v| v.as_str()) else {
        return Err(PolicyError {
            message: format!("commands[{index}].pattern 必须是字符串"),
        });
    };
    validate_command_pattern(pattern).map_err(|reason| PolicyError {
        message: format!("commands[{index}]（{pattern}）非法：{reason}"),
    })?;
    let decision = match object.get("decision").and_then(|v| v.as_str()) {
        Some(text) => CommandDecision::parse(text).ok_or_else(|| PolicyError {
            message: format!(
                "commands[{index}].decision 取值 {text} 非法（只接受 forbid / review / allow）"
            ),
        })?,
        None => {
            return Err(PolicyError {
                message: format!(
                    "commands[{index}].decision 必须是字符串（forbid / review / allow）"
                ),
            })
        }
    };
    Ok(CommandRule {
        pattern: pattern.to_string(),
        decision,
    })
}

/// 解析 `review_guidance`：对象，只认 `allow` / `block` 两个字符串数组（都可省）。
fn parse_review_guidance(value: &serde_json::Value) -> Result<ReviewGuidance, PolicyError> {
    let Some(object) = value.as_object() else {
        return Err(PolicyError {
            message: "review_guidance 必须是对象".to_string(),
        });
    };
    let mut keys: Vec<&String> = object.keys().collect();
    keys.sort();
    for key in keys {
        if !matches!(key.as_str(), "allow" | "block") {
            return Err(PolicyError {
                message: format!("review_guidance 含未知字段 {key}"),
            });
        }
    }
    let list = |key: &str| -> Result<Vec<String>, PolicyError> {
        match object.get(key) {
            None => Ok(Vec::new()),
            Some(serde_json::Value::Array(items)) => items
                .iter()
                .enumerate()
                .map(|(index, item)| {
                    item.as_str()
                        .map(str::to_string)
                        .ok_or_else(|| PolicyError {
                            message: format!("review_guidance.{key}[{index}] 不是字符串"),
                        })
                })
                .collect(),
            Some(_) => Err(PolicyError {
                message: format!("review_guidance.{key} 必须是字符串数组"),
            }),
        }
    };
    Ok(ReviewGuidance {
        allow: list("allow")?,
        block: list("block")?,
    })
}

/// 解析一条授权：只认 `path` 与 `access` 两个键，`access` 取 `read` / `write`。
fn parse_grant(index: usize, item: &serde_json::Value) -> Result<Grant, PolicyError> {
    let Some(object) = item.as_object() else {
        return Err(PolicyError {
            message: format!("grants[{index}] 不是对象"),
        });
    };
    let mut keys: Vec<&String> = object.keys().collect();
    keys.sort();
    for key in keys {
        if !matches!(key.as_str(), "path" | "access") {
            return Err(PolicyError {
                message: format!("grants[{index}] 含未知字段 {key}"),
            });
        }
    }
    let Some(path) = object.get("path").and_then(|v| v.as_str()) else {
        return Err(PolicyError {
            message: format!("grants[{index}].path 必须是字符串"),
        });
    };
    validate_grant_path(path).map_err(|reason| PolicyError {
        message: format!("grants[{index}]（{path}）非法：{reason}"),
    })?;
    let access = match object.get("access").and_then(|v| v.as_str()) {
        Some("read") => GrantAccess::Read,
        Some("write") => GrantAccess::Write,
        Some(other) => {
            return Err(PolicyError {
                message: format!("grants[{index}].access 取值 {other} 非法（只接受 read / write）"),
            })
        }
        None => {
            return Err(PolicyError {
                message: format!("grants[{index}].access 必须是字符串（read / write）"),
            })
        }
    };
    Ok(Grant {
        path: path.to_string(),
        access,
    })
}

fn segments_match(pattern: &[String], path: &[&str]) -> bool {
    match pattern.split_first() {
        None => path.is_empty(),
        Some((head, rest)) if head == "**" => {
            (0..=path.len()).any(|skip| segments_match(rest, &path[skip..]))
        }
        Some((head, rest)) => match path.split_first() {
            Some((first, tail)) => segment_glob(head, first) && segments_match(rest, tail),
            None => false,
        },
    }
}

/// 段内通配：`*`（含夹在段内的 `**`）匹配任意字符序列（不跨段——调用方已按 `/` 分段）。
fn segment_glob(pattern: &str, text: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let text: Vec<char> = text.chars().collect();
    let (mut p, mut t) = (0usize, 0usize);
    let (mut star_p, mut star_t) = (usize::MAX, 0usize);
    while t < text.len() {
        if p < pattern.len() && pattern[p] == '*' {
            star_p = p;
            star_t = t;
            p += 1;
        } else if p < pattern.len() && pattern[p] == text[t] {
            p += 1;
            t += 1;
        } else if star_p != usize::MAX {
            p = star_p + 1;
            star_t += 1;
            t = star_t;
        } else {
            return false;
        }
    }
    while p < pattern.len() && pattern[p] == '*' {
        p += 1;
    }
    p == pattern.len()
}

/// 策略文件的磁盘路径。
pub fn policy_path(root: &Path) -> PathBuf {
    root.join(POLICY_DIR_REL).join("permissions.json")
}

/// 读策略文件原文：不存在 ⇒ `None`；其余读失败（权限 / 是目录 / 非 UTF-8）⇒ fail-closed。
fn read_raw(root: &Path) -> Result<Option<String>, PolicyError> {
    let path = policy_path(root);
    match std::fs::read(&path) {
        Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|_| PolicyError {
            message: "文件不是合法 UTF-8".to_string(),
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(PolicyError {
            message: format!("无法读取：{e}"),
        }),
    }
}

/// 策略文件当前内容的指纹（`permissions_update` 的并发写判据：批准卡生成时取一次，采纳后
/// 写入前再取一次，不同即放弃）。文件不存在是一个独立取值。
pub fn revision(root: &Path) -> Result<String, PolicyError> {
    Ok(match read_raw(root)? {
        Some(text) => format!("{:x}", Sha256::digest(text.as_bytes())),
        None => "absent".to_string(),
    })
}

/// 一次读盘同时得到解析结果与指纹（批准卡的计划与指纹必须来自同一份字节：分两次读，中间被改写
/// 时卡面基于旧内容、指纹却是新内容）。
pub fn snapshot(root: &Path) -> Result<(Policy, String), PolicyError> {
    match read_raw(root)? {
        Some(text) => {
            let fingerprint = format!("{:x}", Sha256::digest(text.as_bytes()));
            Ok((Policy::parse(&text)?, fingerprint))
        }
        None => Ok((Policy::empty(), "absent".to_string())),
    }
}

/// vault 内路径折回相对串：`canon` 必须在 `canon_root` 之内。
pub fn rel_of(canon_root: &Path, canon: &Path) -> Option<String> {
    let rel = canon.strip_prefix(canon_root).ok()?;
    let parts: Vec<&str> = rel
        .components()
        .filter_map(|c| match c {
            std::path::Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect();
    Some(parts.join("/"))
}

/// 已 canonicalize 的绝对路径是否命中 deny（**所有读类接入点的汇聚函数**，design §2.3）。
///
/// fail-closed：vault 根解析不了、路径不在根内、策略读不出来，一律按「命中」处理。
/// 每次调用读一次策略文件；批量判定（列表 / 搜索）改用 [`Policy`] + [`entry_denied`]。
pub fn path_denied(root: &Path, canon: &Path) -> bool {
    let Ok(canon_root) = root.canonicalize() else {
        return true;
    };
    let Some(rel) = rel_of(&canon_root, canon) else {
        return true;
    };
    match Policy::load(root) {
        Ok(policy) => policy.matches(&rel, canon.is_dir()),
        Err(_) => true,
    }
}

/// Lumir 配置目录守卫（change protect-lumir-config-read）：vault 类工具用它判断一个已 canonicalize 的路径是否落在
/// 配置目录里。目录集合取自 `harness::sandbox_spec::sandbox_config_dirs`（`config::config_dir` 的解析结果，含
/// `XDG_CONFIG_HOME` 分支，加上默认的 `$HOME/.config/lumir`），沙箱与本守卫共用这一个集合；里面有全部 provider 的
/// api_key，读取配置的唯一通道是 `settings_read`（密钥只回末 4 位），vault 类工具 MUST NOT 绕过它。
///
/// 构造时算一次（目录集合、各目录下 `config.json` 的 (dev, ino)、vault 根），列表 / 搜索逐条目判定只做前缀比较。
/// 当前 vault 恰在某配置目录里（只有合成环境才会）时跳过该目录——否则整个 vault 都不可读，与沙箱「挖掉当前 vault」同口径。
/// 非绝对路径的候选（例如 `XDG_CONFIG_HOME` 写成相对路径）无法可靠规范化：过滤掉并打一条诊断，不让整个 vault 静默不可读
///（沙箱侧对同一输入装配失败，`cli_run` 报 `cli_sandbox_unavailable`，仍是 fail-closed）。
/// 硬链接：只对含密钥的 `config.json` 做 (dev, ino) 比对（`nlink > 1` 的文件才查）；其余文件的预建硬链接不在保护范围。
pub struct ConfigGuard {
    dirs: Vec<PathBuf>,
    #[cfg(unix)]
    config_files: Vec<(u64, u64)>,
}

impl ConfigGuard {
    pub fn load(root: &Path) -> Self {
        let canon_root = root.canonicalize().ok();
        let mut dirs = Vec::new();
        #[cfg(unix)]
        let mut config_files = Vec::new();
        for dir in crate::harness::sandbox_spec::sandbox_config_dirs() {
            let Ok(config) = crate::harness::sandbox::canonicalize_lenient(&dir) else {
                eprintln!(
                    "lumir: 配置目录无法规范化，vault 工具闸忽略它：{}",
                    dir.display()
                );
                continue;
            };
            if canon_root.as_ref().is_some_and(|r| r.starts_with(&config)) {
                continue;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if let Ok(meta) = std::fs::metadata(config.join("config.json")) {
                    config_files.push((meta.dev(), meta.ino()));
                }
            }
            dirs.push(config);
        }
        Self {
            dirs,
            #[cfg(unix)]
            config_files,
        }
    }

    /// 已 canonicalize 的 `canon` 是否在配置目录里，或是 `config.json` 的硬链接。
    pub fn hits(&self, canon: &Path) -> bool {
        if self.dirs.iter().any(|dir| canon.starts_with(dir)) {
            return true;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if !self.config_files.is_empty() {
                if let Ok(meta) = std::fs::metadata(canon) {
                    return meta.is_file()
                        && meta.nlink() > 1
                        && self.config_files.contains(&(meta.dev(), meta.ino()));
                }
            }
        }
        false
    }
}

/// 单次判定的便捷入口（读取 / 目标闸用）；批量判定（列表 / 搜索）持有一个 [`ConfigGuard`]。
pub fn in_lumir_config_dir(root: &Path, canon: &Path) -> bool {
    ConfigGuard::load(root).hits(canon)
}

/// 与 [`path_denied`] 同判据，但**vault 之外的路径视为不受 deny 约束**（返回 `false`）——skill 目录
/// 可能是指向 vault 外的符号链接，user-wide skill 本来就在 vault 外（deny 只描述 vault 内路径，
/// design §3）。策略读不出来仍 fail-closed 返回 `true`。
pub fn path_denied_if_inside(root: &Path, canon: &Path) -> bool {
    let policy = match Policy::load(root) {
        Ok(policy) => policy,
        Err(_) => return true,
    };
    let Ok(canon_root) = root.canonicalize() else {
        return true;
    };
    match rel_of(&canon_root, canon) {
        Some(rel) => policy.matches(&rel, canon.is_dir()),
        None => false,
    }
}

/// `rel`（用户 / 模型给的 vault 相对路径，目标可能不存在）是否命中 deny：已存在的前缀按
/// canonical 真身判（符号链接、大小写都在这一步折平），不存在的尾段按词法拼接。用于「写类
/// 目标 / 目的地」「图片命名的来源文件」这类可能还不存在的路径。路径逃逸 vault 的形态返回
/// `false`（交给既有的逃逸校验拒绝，不在这里重复判定）；策略读不出来返回 `true`。
pub fn rel_denied(root: &Path, rel: &str) -> bool {
    let policy = match Policy::load(root) {
        Ok(policy) => policy,
        Err(_) => return true,
    };
    // 先做**词法**判定：路径的某个前缀命中 deny，整条路径就命中——包括穿过 deny 文件的
    // 形态（`finance/q3.md/x`，真实读取会报 ENOTDIR，与「不存在」的错误码不同，泄露存在性与类型）
    // 和穿过 deny 区里指向 vault 外的符号链接的形态（`effective_rel` 对它返回 `None`）。
    // 绝对路径不是 vault 相对路径，留给既有的逃逸校验。
    if !Path::new(rel).is_absolute() && policy.matches(rel, false) {
        return true;
    }
    match effective_rel(root, rel) {
        Some((effective, is_dir)) => policy.matches(&effective, is_dir),
        None => false,
    }
}

/// `rel` 的**有效 vault 相对路径**与「是否目录」：最长的已存在前缀 canonicalize（折平符号链接
/// 与大小写），其后的不存在段原样拼接。含 `..`、绝对路径、折回后逃出 vault ⇒ `None`。
pub fn effective_rel(root: &Path, rel: &str) -> Option<(String, bool)> {
    let canon_root = root.canonicalize().ok()?;
    if Path::new(rel).is_absolute() {
        return None;
    }
    let segments: Vec<&str> = rel
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .collect();
    if segments.contains(&"..") {
        return None;
    }
    let mut current = canon_root.clone();
    let mut consumed = 0usize;
    for segment in &segments {
        match current.join(segment).canonicalize() {
            // 下一段的真身落到 vault 之外（指向 vault 外的符号链接）：停在最后一个仍在 vault 内的
            // 真实前缀，把这一段及其后的段按词法拼接。例：别名链接 `alias → finance` 之下的
            // `alias/ext/x`（`finance/ext` 是外链）折平成 `finance/ext/x`，才会命中 `finance/`——
            // 否则这条路径与 `alias/noname/x` 的解析错误不同形（逃逸 vs 不存在）。
            Ok(next) if rel_of(&canon_root, &next).is_none() => break,
            Ok(next) => {
                current = next;
                consumed += 1;
            }
            Err(_) => break,
        }
    }
    let base = rel_of(&canon_root, &current)?;
    let mut parts: Vec<&str> = if base.is_empty() {
        Vec::new()
    } else {
        base.split('/').collect()
    };
    parts.extend(&segments[consumed..]);
    let is_dir = consumed == segments.len() && current.is_dir();
    Some((parts.join("/"), is_dir))
}

/// 目录 `canon_dir`（已 canonicalize、在 vault 内）的**子树里是否有任一条目当前命中 deny**。
/// 移动 / 删除一个目录会带走整棵子树：子树里有 deny 条目时，移动会把它从 deny 的路径锚点下搬走
/// （`a/finance/s.md` 随 `a` 搬到 `b/finance/s.md`，模式 `a/finance/` 不再覆盖它，agent 随后即可读到），
/// 删除则会把 agent 看不见的内容一并移入废纸篓。所以任一条目命中就整体拒绝，不区分是哪一条。
///
/// 逐条判定与列表 / 搜索同一个 [`entry_denied`]（词法 + 符号链接真身）；不跟随符号链接目录；
/// 读不出目录或策略一律 fail-closed（按「有」处理）。没有任何 deny 模式时不遍历。
pub fn subtree_has_denied(root: &Path, canon_dir: &Path) -> bool {
    let policy = match Policy::load(root) {
        Ok(policy) => policy,
        Err(_) => return true,
    };
    if policy.deny().is_empty() {
        return false;
    }
    let Ok(canon_root) = root.canonicalize() else {
        return true;
    };
    let Some(base) = rel_of(&canon_root, canon_dir) else {
        return true;
    };
    let mut stack = vec![(canon_dir.to_path_buf(), base)];
    while let Some((dir, dir_rel)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            return true;
        };
        for entry in entries {
            let Ok(entry) = entry else {
                return true;
            };
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                return true;
            };
            let rel = if dir_rel.is_empty() {
                name.to_string()
            } else {
                format!("{dir_rel}/{name}")
            };
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
                return true;
            };
            let is_dir = meta.is_dir();
            if entry_denied(root, &canon_root, &policy, &rel, is_dir) {
                return true;
            }
            if is_dir {
                stack.push((entry.path(), rel));
            }
        }
    }
    false
}

/// 目标是否为 agent 写保护名单内的路径：策略文件、它的祖先目录 `.lumir`（移动 / 删除 / 覆盖
/// `.lumir` 等于动策略文件），以及宿主托管脚本目录 [`SCRIPTS_DIR_REL`] 本身与其任意深度的后代
/// （ADR 0016 第 2 节）。大小写不敏感，符号链接折平（经 [`effective_rel`]）——经别名链接指向
/// 脚本目录的路径同样命中。只判路径，不判存在性：尚不存在的目的地照样拦。
pub fn is_policy_file_or_ancestor(root: &Path, rel: &str) -> bool {
    protected_kind(root, rel).is_some()
}

/// 写保护命中的类别：决定 `policy_file_protected` 的人话与 `protected_kind` 参数。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProtectedKind {
    /// 策略文件或它的祖先目录 `.lumir`：经 `permissions_update` 变更。
    Policy,
    /// 宿主托管脚本目录及其后代：经定时任务的脚本确认入口变更。
    Script,
}

impl ProtectedKind {
    /// 给前端判别用的稳定参数值（不含任何路径）。
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Policy => "policy",
            Self::Script => "script",
        }
    }
}

/// 与 [`is_policy_file_or_ancestor`] 同一份判定（同一个 [`effective_rel`] 与 fold 结果），
/// 只多回答「命中的是哪一类」。分类只在折平后的有效路径上做，别名链接 / 大小写变体不会
/// 因字符串形态不同而落进另一类。策略类优先于脚本类（两者不可能同时命中，排序只作兜底）。
pub fn protected_kind(root: &Path, rel: &str) -> Option<ProtectedKind> {
    let (effective, _) = effective_rel(root, rel)?;
    let folded = [fold(&effective), fold_legacy(&effective)];
    if folded
        .iter()
        .any(|lowered| lowered == POLICY_REL || lowered == POLICY_DIR_REL)
    {
        return Some(ProtectedKind::Policy);
    }
    if folded
        .iter()
        .any(|lowered| is_scripts_dir_or_descendant(lowered))
    {
        return Some(ProtectedKind::Script);
    }
    None
}

/// 已折叠（小写化）的有效相对路径是否为 [`SCRIPTS_DIR_REL`] 本身或其后代。
fn is_scripts_dir_or_descendant(lowered: &str) -> bool {
    lowered == SCRIPTS_DIR_REL
        || lowered
            .strip_prefix(SCRIPTS_DIR_REL)
            .is_some_and(|rest| rest.starts_with('/'))
}

/// 列表 / 搜索用的逐条判定：词法路径先判；再把条目折成 canonical 真身判一次（符号链接指向
/// deny 目标的条目同样不可见）。`canon_root` 由调用方算一次。
pub fn entry_denied(
    root: &Path,
    canon_root: &Path,
    policy: &Policy,
    rel: &str,
    is_dir: bool,
) -> bool {
    if policy.matches(rel, is_dir) {
        return true;
    }
    match root.join(rel).canonicalize() {
        Ok(canon) => match rel_of(canon_root, &canon) {
            Some(real) => real != rel && policy.matches(&real, canon.is_dir()),
            None => false,
        },
        Err(_) => false,
    }
}

// ---------------------------------------------------------------------------
// permissions_update：计划与落盘
// ---------------------------------------------------------------------------

/// `permissions_update` 入参（design §5.1）。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UpdateRequest {
    pub add_deny: Vec<String>,
    pub remove_deny: Vec<String>,
    /// 授权增删（change add-cli-run-sandbox-dec12）：每项 `{path, access}`。
    pub add_grant: Vec<Grant>,
    pub remove_grant: Vec<Grant>,
    /// 档位切换（change replace-permission-modes-with-review-tiers-dec12）。
    pub set_tier: Option<Tier>,
    /// 沙箱级别切换：只接受 `strict` / `permissive`，`off` 在解析处就被拒绝。
    pub set_sandbox: Option<SandboxMode>,
    /// 命令规则增删：新增整条规则，移除按模式原文。
    pub add_command: Vec<CommandRule>,
    pub remove_command: Vec<String>,
    pub reason: String,
}

/// 入参校验失败：`code` 回送模型的错误码，`message` 人话。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdateError {
    pub code: &'static str,
    pub message: String,
}

impl UpdateError {
    fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: "policy_update_invalid",
            message: message.into(),
        }
    }
}

impl UpdateRequest {
    /// 从工具参数 JSON 解析（形状错误 ⇒ `policy_update_invalid`）。
    pub fn from_args(args: &serde_json::Value) -> Result<Self, UpdateError> {
        let list = |key: &str| -> Result<Vec<String>, UpdateError> {
            match args.get(key) {
                None | Some(serde_json::Value::Null) => Ok(Vec::new()),
                Some(serde_json::Value::Array(items)) => items
                    .iter()
                    .map(|item| {
                        item.as_str()
                            .map(str::to_string)
                            .ok_or_else(|| UpdateError::invalid(format!("{key} 必须是字符串数组")))
                    })
                    .collect(),
                Some(_) => Err(UpdateError::invalid(format!("{key} 必须是字符串数组"))),
            }
        };
        let grants = |key: &str| -> Result<Vec<Grant>, UpdateError> {
            match args.get(key) {
                None | Some(serde_json::Value::Null) => Ok(Vec::new()),
                Some(serde_json::Value::Array(items)) => items
                    .iter()
                    .map(|item| parse_update_grant(key, item))
                    .collect(),
                Some(_) => Err(UpdateError::invalid(format!(
                    "{key} 必须是 {{path, access}} 对象数组"
                ))),
            }
        };
        // 沙箱级别 off 只能由人直接设置（ADR 0011 第 4 节）：旧形态的 sandbox 入参一律拒绝；
        // `set_sandbox` 只接受 strict / permissive。拒绝都发生在批准卡之前。
        if args.get("sandbox").is_some() {
            return Err(UpdateError {
                code: "policy_sandbox_not_settable",
                message: "permissions_update 没有 sandbox 参数：切换沙箱级别用 set_sandbox（strict / permissive）；关闭沙箱只能由用户在界面上直接操作"
                    .to_string(),
            });
        }
        let set_sandbox = match args.get("set_sandbox") {
            None | Some(serde_json::Value::Null) => None,
            Some(serde_json::Value::String(text)) => match SandboxMode::parse(text) {
                Some(SandboxMode::Off) => {
                    return Err(UpdateError {
                        code: "policy_sandbox_not_settable",
                        message: "set_sandbox 不接受 off：关闭沙箱只能由用户在界面上直接操作，或手改 .lumir/permissions.json"
                            .to_string(),
                    })
                }
                Some(mode) => Some(mode),
                None => {
                    return Err(UpdateError::invalid(format!(
                        "set_sandbox 取值 {text} 非法（只接受 strict / permissive）"
                    )))
                }
            },
            Some(_) => {
                return Err(UpdateError::invalid(
                    "set_sandbox 必须是字符串（strict / permissive）",
                ))
            }
        };
        let set_tier = match args.get("set_tier") {
            None | Some(serde_json::Value::Null) => None,
            Some(serde_json::Value::String(text)) => match Tier::parse(text) {
                Some(tier) => Some(tier),
                None => {
                    return Err(UpdateError::invalid(format!(
                        "set_tier 取值 {text} 非法（只接受 review / ask / full）"
                    )))
                }
            },
            Some(_) => {
                return Err(UpdateError::invalid(
                    "set_tier 必须是字符串（review / ask / full）",
                ))
            }
        };
        let add_command = match args.get("add_command") {
            None | Some(serde_json::Value::Null) => Vec::new(),
            Some(serde_json::Value::Array(items)) => items
                .iter()
                .map(parse_update_command)
                .collect::<Result<Vec<_>, _>>()?,
            Some(_) => {
                return Err(UpdateError::invalid(
                    "add_command 必须是 {pattern, decision} 对象数组",
                ))
            }
        };
        let reason = match args.get("reason") {
            Some(serde_json::Value::String(text)) => text.trim().to_string(),
            _ => String::new(),
        };
        Ok(Self {
            add_deny: list("add_deny")?,
            remove_deny: list("remove_deny")?,
            add_grant: grants("add_grant")?,
            remove_grant: grants("remove_grant")?,
            set_tier,
            set_sandbox,
            add_command,
            remove_command: list("remove_command")?,
            reason,
        })
    }
}

/// 解析 `add_command` 的一项：只认 `pattern` 与 `decision`。
fn parse_update_command(item: &serde_json::Value) -> Result<CommandRule, UpdateError> {
    let Some(object) = item.as_object() else {
        return Err(UpdateError::invalid(
            "add_command 的每一项必须是 {pattern, decision} 对象",
        ));
    };
    if let Some(unknown) = object
        .keys()
        .find(|k| !matches!(k.as_str(), "pattern" | "decision"))
    {
        return Err(UpdateError::invalid(format!(
            "add_command 的项含未知字段 {unknown}（只有 pattern 与 decision）"
        )));
    }
    let Some(pattern) = object.get("pattern").and_then(|v| v.as_str()) else {
        return Err(UpdateError::invalid("add_command 的项缺少字符串 pattern"));
    };
    validate_command_pattern(pattern).map_err(|reason| {
        UpdateError::invalid(format!("add_command 的模式 {pattern} 非法：{reason}"))
    })?;
    let decision = match object.get("decision").and_then(|v| v.as_str()) {
        Some(text) => CommandDecision::parse(text).ok_or_else(|| {
            UpdateError::invalid(format!(
                "add_command 的 decision {text} 非法（只接受 forbid / review / allow）"
            ))
        })?,
        None => {
            return Err(UpdateError::invalid(
                "add_command 的项缺少 decision（forbid / review / allow）",
            ))
        }
    };
    Ok(CommandRule {
        pattern: pattern.to_string(),
        decision,
    })
}

/// 解析 `add_grant` / `remove_grant` 的一项：只认 `path` 与 `access`，`access` 取 `read` / `write`。
fn parse_update_grant(key: &str, item: &serde_json::Value) -> Result<Grant, UpdateError> {
    let Some(object) = item.as_object() else {
        return Err(UpdateError::invalid(format!(
            "{key} 的每一项必须是 {{path, access}} 对象"
        )));
    };
    if let Some(unknown) = object
        .keys()
        .find(|k| !matches!(k.as_str(), "path" | "access"))
    {
        return Err(UpdateError::invalid(format!(
            "{key} 的项含未知字段 {unknown}（只有 path 与 access）"
        )));
    }
    let Some(path) = object.get("path").and_then(|v| v.as_str()) else {
        return Err(UpdateError::invalid(format!("{key} 的项缺少字符串 path")));
    };
    validate_grant_path(path)
        .map_err(|reason| UpdateError::invalid(format!("{key} 的路径 {path} 非法：{reason}")))?;
    match object.get("access").and_then(|v| v.as_str()) {
        Some("read") => Ok(Grant {
            path: path.to_string(),
            access: GrantAccess::Read,
        }),
        Some("write") => Ok(Grant {
            path: path.to_string(),
            access: GrantAccess::Write,
        }),
        Some(other) => Err(UpdateError::invalid(format!(
            "{key} 的 access {other} 非法（只接受 read / write）"
        ))),
        None => Err(UpdateError::invalid(format!(
            "{key} 的项缺少 access（read / write）"
        ))),
    }
}

/// 一次变更的计划：变更前后的策略（批准卡逐条对照）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdatePlan {
    pub before: Policy,
    pub after: Policy,
    pub add: Vec<String>,
    pub remove: Vec<String>,
    pub add_grant: Vec<Grant>,
    pub remove_grant: Vec<Grant>,
    /// 档位 / 沙箱级别切换的「前 → 后」（都是生效值，缺省已折算）；未切换为 `None`。
    pub tier_change: Option<(Tier, Tier)>,
    pub sandbox_change: Option<(SandboxMode, SandboxMode)>,
    pub add_command: Vec<CommandRule>,
    /// 被移除的命令规则（取现行文件里的原规则，批准卡显示其 decision）。
    pub remove_command: Vec<CommandRule>,
}

/// 校验并计划（不落盘）：至少一项非空、`reason` 必填、模式合法、`remove_deny` 里的条目必须在
/// 现行列表中（不静默忽略）、`add_deny` 不得与现行列表重复，也不得与 `remove_deny` 同时出现。
pub fn plan_update(current: &Policy, request: &UpdateRequest) -> Result<UpdatePlan, UpdateError> {
    if request.reason.is_empty() {
        return Err(UpdateError::invalid(
            "缺少 reason：请用一句话说明为什么要改权限策略（用户在批准卡上会看到它）",
        ));
    }
    if request.add_deny.is_empty()
        && request.remove_deny.is_empty()
        && request.add_grant.is_empty()
        && request.remove_grant.is_empty()
        && request.set_tier.is_none()
        && request.set_sandbox.is_none()
        && request.add_command.is_empty()
        && request.remove_command.is_empty()
    {
        return Err(UpdateError::invalid(
            "add_deny / remove_deny / add_grant / remove_grant / set_tier / set_sandbox / add_command / remove_command 至少要有一项非空",
        ));
    }
    for pattern in request.add_deny.iter().chain(request.remove_deny.iter()) {
        validate_pattern(pattern)
            .map_err(|reason| UpdateError::invalid(format!("模式 {pattern} 非法：{reason}")))?;
    }
    for pattern in &request.remove_deny {
        if !current.deny.contains(pattern) {
            return Err(UpdateError::invalid(format!(
                "remove_deny 里的 {pattern} 不在现行 deny 列表中（现行：{}）",
                if current.deny.is_empty() {
                    "空".to_string()
                } else {
                    current.deny.join("、")
                }
            )));
        }
    }
    for pattern in &request.add_deny {
        if request.remove_deny.contains(pattern) {
            return Err(UpdateError::invalid(format!(
                "{pattern} 同时出现在 add_deny 与 remove_deny 里"
            )));
        }
        if current.deny.contains(pattern) {
            return Err(UpdateError::invalid(format!(
                "add_deny 里的 {pattern} 已在 deny 列表中"
            )));
        }
    }
    let mut deny: Vec<String> = current
        .deny
        .iter()
        .filter(|pattern| !request.remove_deny.contains(pattern))
        .cloned()
        .collect();
    for pattern in &request.add_deny {
        if !deny.contains(pattern) {
            deny.push(pattern.clone());
        }
    }
    // 授权：按归一路径比较（同一路径的不同写法算同一条）。
    let key = |grant: &Grant| normalize_grant_path(&grant.path);
    for grant in &request.remove_grant {
        if !current.grants.iter().any(|g| key(g) == key(grant)) {
            return Err(UpdateError::invalid(format!(
                "remove_grant 里的 {} 不在现行 grants 列表中（现行：{}）",
                grant.path,
                if current.grants.is_empty() {
                    "空".to_string()
                } else {
                    current
                        .grants
                        .iter()
                        .map(|g| g.path.as_str())
                        .collect::<Vec<_>>()
                        .join("、")
                }
            )));
        }
    }
    for (index, grant) in request.add_grant.iter().enumerate() {
        if request.remove_grant.iter().any(|g| key(g) == key(grant)) {
            return Err(UpdateError::invalid(format!(
                "{} 同时出现在 add_grant 与 remove_grant 里",
                grant.path
            )));
        }
        if current.grants.iter().any(|g| key(g) == key(grant)) {
            return Err(UpdateError::invalid(format!(
                "add_grant 里的 {} 已在 grants 列表中",
                grant.path
            )));
        }
        if request.add_grant[..index]
            .iter()
            .any(|g| key(g) == key(grant))
        {
            return Err(UpdateError::invalid(format!(
                "add_grant 里的 {} 重复出现",
                grant.path
            )));
        }
    }
    let mut grants: Vec<Grant> = current
        .grants
        .iter()
        .filter(|g| !request.remove_grant.iter().any(|r| key(r) == key(g)))
        .cloned()
        .collect();
    grants.extend(request.add_grant.iter().cloned());
    let mut after = current
        .with_lists(deny, grants)
        .map_err(|e| UpdateError::invalid(e.message))?;
    // 档位与沙箱级别：切到当前生效值属于空操作，直接指出（不出批准卡）。
    let tier_change = match request.set_tier {
        Some(tier) if tier == current.tier() => {
            return Err(UpdateError::invalid(format!(
                "set_tier：当前档位已经是 {}",
                tier.as_str()
            )))
        }
        Some(tier) => {
            after.tier = Some(tier);
            Some((current.tier(), tier))
        }
        None => None,
    };
    let sandbox_change = match request.set_sandbox {
        Some(mode) if mode == current.sandbox_mode() => {
            return Err(UpdateError::invalid(format!(
                "set_sandbox：当前沙箱级别已经是 {}",
                mode.as_str()
            )))
        }
        Some(mode) => {
            after.sandbox = Some(mode);
            Some((current.sandbox_mode(), mode))
        }
        None => None,
    };
    // 命令规则：按模式原文判重 / 判存在（同一模式的结论要改就先移除再新增，分两次调用）。
    let mut removed_rules = Vec::new();
    for pattern in &request.remove_command {
        match current
            .commands
            .iter()
            .find(|rule| &rule.pattern == pattern)
        {
            Some(rule) => removed_rules.push(rule.clone()),
            None => {
                return Err(UpdateError::invalid(format!(
                    "remove_command 里的 {pattern} 不在现行 commands 列表中（现行：{}）",
                    if current.commands.is_empty() {
                        "空".to_string()
                    } else {
                        current
                            .commands
                            .iter()
                            .map(|rule| rule.pattern.as_str())
                            .collect::<Vec<_>>()
                            .join("、")
                    }
                )))
            }
        }
    }
    for (index, rule) in request.add_command.iter().enumerate() {
        if request.remove_command.contains(&rule.pattern) {
            return Err(UpdateError::invalid(format!(
                "{} 同时出现在 add_command 与 remove_command 里",
                rule.pattern
            )));
        }
        if current.commands.iter().any(|r| r.pattern == rule.pattern) {
            return Err(UpdateError::invalid(format!(
                "add_command 里的 {} 已在 commands 列表中",
                rule.pattern
            )));
        }
        if request.add_command[..index]
            .iter()
            .any(|r| r.pattern == rule.pattern)
        {
            return Err(UpdateError::invalid(format!(
                "add_command 里的 {} 重复出现",
                rule.pattern
            )));
        }
    }
    let mut commands: Vec<CommandRule> = current
        .commands
        .iter()
        .filter(|rule| !request.remove_command.contains(&rule.pattern))
        .cloned()
        .collect();
    commands.extend(request.add_command.iter().cloned());
    after.commands = commands;
    Ok(UpdatePlan {
        before: current.clone(),
        after,
        add: request.add_deny.clone(),
        remove: request.remove_deny.clone(),
        add_grant: request.add_grant.clone(),
        remove_grant: request.remove_grant.clone(),
        tier_change,
        sandbox_change,
        add_command: request.add_command.clone(),
        remove_command: removed_rules,
    })
}

/// 用户本人在控件上的切换（design §2）：由 Lumir 进程直接写策略文件，不出批准卡。文件不存在时新建
/// （只带用到的字段）；文件非法时拒绝（不覆盖人手写坏的内容）。其余字段原样保留。
/// `sandbox` 可取 `off`（只有人能设置；`permissions_update` 通道不接受）。
pub fn write_user_setting(
    root: &Path,
    tier: Option<Tier>,
    sandbox: Option<SandboxMode>,
) -> Result<(), WriteError> {
    let (mut current, revision) = snapshot(root).map_err(|e| WriteError::Failed(e.to_string()))?;
    if let Some(tier) = tier {
        current.tier = Some(tier);
    }
    if let Some(mode) = sandbox {
        current.sandbox = Some(mode);
    }
    write_atomic(root, &revision, &current)
}

/// 单进程内串行化策略文件写入（读—改—写窗口的进程内部分；跨进程靠指纹复读）。
static WRITE_LOCK: Mutex<()> = Mutex::new(());
static TMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// 落盘失败的分类。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WriteError {
    /// 写入前复读发现文件已不是批准卡生成时的内容（人手改过 / 别的写入者）：放弃写入。
    ChangedConcurrently,
    /// 其余失败（策略文件不可读、建目录 / 写临时文件 / 改名失败）。
    Failed(String),
}

/// 原子写入：持进程内锁 → 复读指纹（与 `expected_revision` 不同即放弃）→ 写同目录临时文件 →
/// `rename` 替换。临时文件与目标同目录，保证同卷原子替换。
pub fn write_atomic(
    root: &Path,
    expected_revision: &str,
    policy: &Policy,
) -> Result<(), WriteError> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let current = revision(root).map_err(|e| WriteError::Failed(e.to_string()))?;
    if current != expected_revision {
        return Err(WriteError::ChangedConcurrently);
    }
    let path = policy_path(root);
    let dir = path
        .parent()
        .ok_or_else(|| WriteError::Failed("策略文件没有父目录".to_string()))?;
    std::fs::create_dir_all(dir)
        .map_err(|e| WriteError::Failed(format!("无法创建 {POLICY_DIR_REL}：{e}")))?;
    let tmp = dir.join(format!(
        "permissions.json.tmp-{}-{}",
        std::process::id(),
        TMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    std::fs::write(&tmp, policy.render())
        .map_err(|e| WriteError::Failed(format!("无法写入临时文件：{e}")))?;
    if let Err(e) = std::fs::rename(&tmp, &path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(WriteError::Failed(format!("无法替换策略文件：{e}")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn policy(deny: &[&str]) -> Policy {
        Policy::from_deny(deny.iter().map(|s| s.to_string()).collect()).expect("合法模式")
    }

    /// 匹配表（design §6 第一条）：每行 (模式, 路径, 是否目录, 期望)。
    #[test]
    fn matching_table() {
        let table: &[(&str, &str, bool, bool)] = &[
            // 子树：目录模式（尾斜杠）覆盖目录自身与子孙。
            ("finance/", "finance", true, true),
            ("finance/", "finance/q3.md", false, true),
            ("finance/", "finance/2026/q3.md", false, true),
            // 尾斜杠只匹配目录：同名文件不命中。
            ("finance/", "finance", false, false),
            // 无通配无尾斜杠：文件自身或目录子树。
            ("secrets.md", "secrets.md", false, true),
            ("secrets.md", "sub/secrets.md", false, false),
            ("people", "people/a.md", false, true),
            // `X/**` ≡ `X/`。
            ("finance/**", "finance/q3.md", false, true),
            ("finance/**", "finance", true, true),
            ("finance/**", "finances/q3.md", false, false),
            // `*` 不跨段。
            ("notes/*.md", "notes/a.md", false, true),
            ("notes/*.md", "notes/sub/a.md", false, false),
            ("*.secret.md", "a.secret.md", false, true),
            ("*.secret.md", "dir/a.secret.md", false, false),
            // `**` 跨段（零段或多段）。
            ("**/*.secret.md", "a.secret.md", false, true),
            ("**/*.secret.md", "x/y/a.secret.md", false, true),
            ("**/*.secret.md", "x/y/a.public.md", false, false),
            ("a/**/b.md", "a/b.md", false, true),
            ("a/**/b.md", "a/x/y/b.md", false, true),
            ("a/**/b.md", "a/x/c.md", false, false),
            // 目录名命中通配：其子树整体命中。
            ("**/*.secret.md", "x/dir.secret.md/inner.md", false, true),
            // 大小写不敏感。
            ("finance/", "Finance/Q3.md", false, true),
            ("Finance/", "finance/q3.md", false, true),
            ("**/*.SECRET.md", "x/a.secret.md", false, true),
            // 段内 `**` 按 `*`。
            ("a**b.md", "axxb.md", false, true),
            // 非通配字符按字面（`?` / `[` 不是通配）。
            ("a?.md", "ab.md", false, false),
            ("a?.md", "a?.md", false, true),
            // 前缀相似但不同的名字不命中。
            ("fin/", "finance/q3.md", false, false),
            // 空路径不命中。
            ("finance/", "", true, false),
            // 策略文件自身恒不命中（读取不受限）。
            ("**", ".lumir/permissions.json", false, false),
            (".lumir/", ".lumir/permissions.json", false, false),
            (".lumir/", ".lumir/agents/a.md", false, true),
        ];
        for (pattern, path, is_dir, expected) in table {
            assert_eq!(
                policy(&[pattern]).matches(path, *is_dir),
                *expected,
                "pattern={pattern:?} path={path:?} is_dir={is_dir}"
            );
        }
    }

    #[test]
    fn empty_policy_matches_nothing() {
        assert!(!Policy::empty().matches("finance/q3.md", false));
    }

    #[test]
    fn multiple_patterns_any_hit() {
        let p = policy(&["finance/", "people/"]);
        assert!(p.matches("people/a.md", false));
        assert!(p.matches("finance/a.md", false));
        assert!(!p.matches("other/a.md", false));
    }

    #[test]
    fn parse_accepts_missing_deny_and_empty_object() {
        assert_eq!(Policy::parse("{}").unwrap().deny().len(), 0);
        assert_eq!(Policy::parse(r#"{"deny": []}"#).unwrap().deny().len(), 0);
        assert_eq!(
            Policy::parse(r#"{"deny": ["a/", "b/**"]}"#).unwrap().deny(),
            ["a/", "b/**"]
        );
    }

    /// design §2.2 的每一种非法形态都 fail-closed，且错误里点名第一处问题。
    #[test]
    fn parse_rejects_every_invalid_shape() {
        let cases: &[(&str, &str)] = &[
            ("{not json", "不是合法 JSON"),
            ("[]", "顶层必须是对象"),
            ("\"x\"", "顶层必须是对象"),
            (r#"{"deyn": []}"#, "未知字段 deyn"),
            (r#"{"deny": [], "tier": "x"}"#, "tier 取值 x 非法"),
            (r#"{"tier": 1}"#, "tier 必须是字符串"),
            (r#"{"tier": "Review"}"#, "tier 取值 Review 非法"),
            (r#"{"commands": {}}"#, "commands 必须是对象数组"),
            (r#"{"commands": ["git push"]}"#, "commands[0] 不是对象"),
            (
                r#"{"commands": [{"pattern": "git push *"}]}"#,
                "decision 必须是字符串",
            ),
            (
                r#"{"commands": [{"pattern": "git push *", "decision": "ask"}]}"#,
                "decision 取值 ask 非法",
            ),
            (
                r#"{"commands": [{"pattern": "", "decision": "review"}]}"#,
                "pattern 为空",
            ),
            (
                r#"{"commands": [{"pattern": "a\nb", "decision": "review"}]}"#,
                "不能含换行",
            ),
            (
                r#"{"commands": [{"pattern": "x", "decision": "review", "why": 1}]}"#,
                "未知字段 why",
            ),
            (r#"{"review_guidance": []}"#, "review_guidance 必须是对象"),
            (r#"{"review_guidance": {"warn": []}}"#, "未知字段 warn"),
            (
                r#"{"review_guidance": {"allow": "x"}}"#,
                "allow 必须是字符串数组",
            ),
            (
                r#"{"review_guidance": {"block": [1]}}"#,
                "block[0] 不是字符串",
            ),
            (r#"{"deny": "finance/"}"#, "deny 必须是字符串数组"),
            (r#"{"deny": {"a": 1}}"#, "deny 必须是字符串数组"),
            (r#"{"deny": [1]}"#, "deny[0] 不是字符串"),
            (r#"{"deny": [""]}"#, "模式为空串"),
            (r#"{"deny": ["/abs"]}"#, "不能以 / 开头"),
            (r#"{"deny": ["a/../b"]}"#, "不能含 .. 段"),
            (r#"{"deny": [".."]}"#, "不能含 .. 段"),
            (r#"{"deny": ["./"]}"#, "没有任何路径段"),
        ];
        for (text, needle) in cases {
            let err = Policy::parse(text).expect_err(text);
            assert!(err.message.contains(needle), "{text} → {}", err.message);
        }
    }

    #[test]
    fn display_names_the_file() {
        let err = Policy::parse(r#"{"deyn": []}"#).unwrap_err();
        let shown = err.to_string();
        assert!(shown.contains(".lumir/permissions.json"), "{shown}");
        assert!(shown.contains("未知字段 deyn"), "{shown}");
    }

    // ---- 文件系统形态 ----

    fn vault(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "lumir-policy-{tag}-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        std::fs::create_dir_all(dir.join("finance")).unwrap();
        std::fs::write(dir.join("finance/q3.md"), "x").unwrap();
        std::fs::write(dir.join("open.md"), "x").unwrap();
        dir
    }

    fn set(root: &Path, text: &str) {
        std::fs::create_dir_all(root.join(".lumir")).unwrap();
        std::fs::write(root.join(".lumir/permissions.json"), text).unwrap();
    }

    #[test]
    fn rel_denied_covers_missing_targets_symlinks_and_case() {
        let root = vault("rel");
        set(&root, r#"{"deny": ["finance/"]}"#);
        // 不存在的目标：已存在的父段折平后按词法拼接。
        assert!(rel_denied(&root, "finance/new/deep.md"));
        assert!(rel_denied(&root, "Finance/NEW.md"));
        assert!(!rel_denied(&root, "notes/new.md"));
        // 符号链接（文件 / 目录）按真身。
        std::os::unix::fs::symlink(root.join("finance/q3.md"), root.join("link.md")).unwrap();
        std::os::unix::fs::symlink(root.join("finance"), root.join("linkdir")).unwrap();
        assert!(rel_denied(&root, "link.md"));
        assert!(rel_denied(&root, "linkdir/anything.md"));
        assert!(!rel_denied(&root, "open.md"));
        // 逃逸形态交给既有逃逸校验：本函数不判命中（返回 false）。
        assert!(!rel_denied(&root, "../outside.md"));
        assert!(!rel_denied(&root, "/etc/passwd"));
        // path_denied（已 canonicalize 的绝对路径）与 effective_rel 同一判据。
        let canon = root.join("finance/q3.md").canonicalize().unwrap();
        assert!(path_denied(&root, &canon));
        assert!(!path_denied(
            &root,
            &root.join("open.md").canonicalize().unwrap()
        ));
        // 不在 vault 之内的绝对路径：fail-closed；*_if_inside 则视为不受约束（skill / user-wide 用）。
        let outside = std::env::temp_dir().canonicalize().unwrap();
        assert!(path_denied(&root, &outside));
        assert!(!path_denied_if_inside(&root, &outside));
        assert!(path_denied_if_inside(&root, &canon));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 策略文件非法时所有判定点 fail-closed：能读的路径也按命中处理。
    #[test]
    fn invalid_policy_denies_everything_at_the_choke_points() {
        let root = vault("invalid");
        set(&root, r#"{"deyn": []}"#);
        let canon = root.join("open.md").canonicalize().unwrap();
        assert!(path_denied(&root, &canon));
        assert!(rel_denied(&root, "open.md"));
        assert!(path_denied_if_inside(&root, &canon));
        let err = Policy::load(&root).unwrap_err();
        assert!(err.message.contains("未知字段 deyn"), "{err}");
        // 修好之后恢复（读最新内容，不缓存）。
        set(&root, r#"{"deny": []}"#);
        assert!(!path_denied(&root, &canon));
        assert!(Policy::load(&root).is_ok());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn missing_file_is_empty_policy_and_unreadable_file_is_invalid() {
        let root = vault("missing");
        assert_eq!(Policy::load(&root).unwrap(), Policy::empty());
        assert!(!rel_denied(&root, "finance/q3.md"));
        // 策略路径是目录（读不出内容）：fail-closed，而不是当作「不存在」。
        std::fs::create_dir_all(root.join(".lumir/permissions.json")).unwrap();
        assert!(Policy::load(&root).is_err());
        assert!(rel_denied(&root, "open.md"));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn policy_file_and_its_directory_are_recognised_for_self_protection() {
        let root = vault("self");
        set(&root, r#"{"deny": []}"#);
        for rel in [
            ".lumir/permissions.json",
            ".LUMIR/PERMISSIONS.JSON",
            ".lumir",
            "./.lumir/",
        ] {
            assert!(is_policy_file_or_ancestor(&root, rel), "{rel}");
        }
        for rel in [".lumir/agents/a.md", "open.md", "finance"] {
            assert!(!is_policy_file_or_ancestor(&root, rel), "{rel}");
        }
        std::os::unix::fs::symlink(root.join(".lumir"), root.join("lnk")).unwrap();
        assert!(is_policy_file_or_ancestor(&root, "lnk/permissions.json"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 脚本目录及其后代进入写保护名单（ADR 0016 第 2 节）；相邻但不同名的路径与
    /// `.lumir/agents/**` 不受影响；别名链接与大小写变体同样命中。
    #[test]
    fn scripts_dir_and_descendants_are_write_protected() {
        let root = vault("scripts-protect");
        set(&root, r#"{"deny": []}"#);
        std::fs::create_dir_all(root.join(".lumir/scripts/sub")).unwrap();
        std::fs::write(root.join(".lumir/scripts/x.sh"), "echo hi\n").unwrap();
        for rel in [
            ".lumir/scripts",
            ".lumir/scripts/",
            ".lumir/scripts/x.sh",
            ".lumir/scripts/new.py",
            ".lumir/scripts/sub/deep/n.sh",
            "./.lumir/scripts/x.sh",
            ".LUMIR/Scripts/X.SH",
        ] {
            assert!(is_policy_file_or_ancestor(&root, rel), "{rel}");
        }
        for rel in [
            ".lumir/scripts-old/x.sh",
            ".lumir/scriptsx",
            ".lumir/agents/a.md",
            "scripts/x.sh",
            "notes/.lumir/scripts/x.sh",
        ] {
            assert!(!is_policy_file_or_ancestor(&root, rel), "{rel}");
        }
        std::os::unix::fs::symlink(root.join(".lumir/scripts"), root.join("alias")).unwrap();
        assert!(is_policy_file_or_ancestor(&root, "alias"));
        assert!(is_policy_file_or_ancestor(&root, "alias/x.sh"));
        assert!(is_policy_file_or_ancestor(&root, "alias/fresh.sh"));
        std::os::unix::fs::symlink(root.join(".lumir/scripts/x.sh"), root.join("f.sh")).unwrap();
        assert!(is_policy_file_or_ancestor(&root, "f.sh"));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn plan_update_computes_the_resulting_list() {
        let current = policy(&["a/", "b/"]);
        let request = UpdateRequest {
            add_deny: vec!["c/".into()],
            remove_deny: vec!["a/".into()],
            reason: "r".into(),
            ..Default::default()
        };
        let plan = plan_update(&current, &request).unwrap();
        assert_eq!(plan.after.deny(), ["b/", "c/"]);
        assert_eq!(plan.before.deny(), ["a/", "b/"]);
        // 从 JSON 参数解析：缺省的两个列表按空处理，reason 去空白。
        let parsed =
            UpdateRequest::from_args(&serde_json::json!({"add_deny": ["x/"], "reason": " 理由 "}))
                .unwrap();
        assert_eq!(parsed.add_deny, vec!["x/"]);
        assert!(parsed.remove_deny.is_empty());
        assert_eq!(parsed.reason, "理由");
        assert!(UpdateRequest::from_args(&serde_json::json!({"add_deny": [1]})).is_err());
    }

    #[test]
    fn write_atomic_replaces_via_temp_file_and_checks_the_fingerprint() {
        let root = vault("atomic");
        let before = revision(&root).unwrap();
        assert_eq!(before, "absent");
        write_atomic(&root, &before, &policy(&["finance/"])).unwrap();
        let after = revision(&root).unwrap();
        assert_ne!(after, before);
        assert_eq!(Policy::load(&root).unwrap().deny(), ["finance/"]);
        // 指纹过期：不写入。
        assert_eq!(
            write_atomic(&root, &before, &policy(&["other/"])),
            Err(WriteError::ChangedConcurrently)
        );
        assert_eq!(Policy::load(&root).unwrap().deny(), ["finance/"]);
        // 同指纹：成功，且目录里没有临时文件残留。
        write_atomic(&root, &after, &policy(&["finance/", "people/"])).unwrap();
        let names: Vec<String> = std::fs::read_dir(root.join(".lumir"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, vec!["permissions.json".to_string()]);
        // 往返：render 的产物能被 parse 读回。
        assert_eq!(
            Policy::parse(&policy(&["a/", "**/*.x"]).render())
                .unwrap()
                .deny(),
            ["a/", "**/*.x"]
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rel_denied_is_lexical_first_so_paths_beneath_a_deny_file_match() {
        let root = vault("lexical");
        set(&root, r#"{"deny": ["finance/"]}"#);
        // 穿过 deny 文件 / 不存在的 deny 区文件：真实解析的错误形态各异，判定前缀即命中。
        assert!(rel_denied(&root, "finance/q3.md/x"));
        assert!(rel_denied(&root, "finance/none.md/x"));
        // 外链符号链接：effective_rel 对它返回 None，词法判定仍命中。
        let outside = std::env::temp_dir().join(format!("lumir-policy-out-{}", std::process::id()));
        std::fs::create_dir_all(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("finance/ext")).unwrap();
        assert!(rel_denied(&root, "finance/ext/x"));
        // 穿过指向 deny 文件的链接（链接本身不在 deny 区里）：折平后命中。
        std::os::unix::fs::symlink(root.join("finance/q3.md"), root.join("link.md")).unwrap();
        assert!(rel_denied(&root, "link.md/x"));
        // 别名链接（vault 内、不在 deny 区里）指向 deny 目录：穿过它再穿过 deny 区里的外链，
        // 折平时停在最后一个仍在 vault 内的真身前缀（finance），其后按词法拼接——命中。
        std::os::unix::fs::symlink(root.join("finance"), root.join("alias")).unwrap();
        assert!(rel_denied(&root, "alias/ext/x"));
        assert!(rel_denied(&root, "alias/noname/x"));
        // 对照：别名之外、指向 vault 外的普通链接不因此被判命中。
        std::os::unix::fs::symlink(&outside, root.join("plain-out")).unwrap();
        assert!(!rel_denied(&root, "plain-out/x"));
        // 对照：普通路径、绝对路径（留给逃逸校验）不命中。
        assert!(!rel_denied(&root, "open.md/x"));
        assert!(!rel_denied(&root, "/finance/q3.md"));
        std::fs::remove_dir_all(&root).ok();
        std::fs::remove_dir_all(&outside).ok();
    }

    #[test]
    fn subtree_has_denied_finds_entries_at_any_depth_and_through_links() {
        let root = vault("subtree");
        std::fs::create_dir_all(root.join("a/b/c")).unwrap();
        std::fs::write(root.join("a/b/c/secret.md"), "x").unwrap();
        std::fs::create_dir_all(root.join("clean/sub")).unwrap();
        std::fs::write(root.join("clean/sub/f.md"), "x").unwrap();
        let canon = |rel: &str| root.join(rel).canonicalize().unwrap();
        // 没有 deny 模式：不遍历、不命中。
        set(&root, r#"{"deny": []}"#);
        assert!(!subtree_has_denied(&root, &canon("a")));
        // 文件名锚定（深层）。
        set(&root, r#"{"deny": ["a/b/c/secret.md"]}"#);
        assert!(subtree_has_denied(&root, &canon("a")));
        assert!(subtree_has_denied(&root, &canon("a/b")));
        assert!(!subtree_has_denied(&root, &canon("clean")));
        // 子树里的符号链接指向 deny 文件：真身命中。
        set(&root, r#"{"deny": ["finance/"]}"#);
        std::os::unix::fs::symlink(root.join("finance/q3.md"), root.join("clean/sub/alias.md"))
            .unwrap();
        assert!(subtree_has_denied(&root, &canon("clean")));
        // 策略非法：fail-closed。
        set(&root, r#"{"deyn": []}"#);
        assert!(subtree_has_denied(&root, &canon("a")));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn snapshot_returns_policy_and_fingerprint_from_one_read() {
        let root = vault("snapshot");
        assert_eq!(
            snapshot(&root).unwrap(),
            (Policy::empty(), "absent".to_string())
        );
        set(&root, r#"{"deny": ["finance/"]}"#);
        let (policy, fingerprint) = snapshot(&root).unwrap();
        assert_eq!(policy.deny(), ["finance/"]);
        assert_eq!(
            fingerprint,
            revision(&root).unwrap(),
            "与独立读取的指纹同口径"
        );
        set(&root, r#"{"deyn": []}"#);
        assert!(snapshot(&root).is_err());
        std::fs::remove_dir_all(&root).ok();
    }

    // ---- change add-cli-run-sandbox-dec12：sandbox / grants 字段 ----

    #[test]
    fn sandbox_and_grants_parse_validate_and_round_trip() {
        let text = r#"{"deny": ["a/"], "grants": [{"path": "/opt/x", "access": "read"}], "sandbox": "off"}"#;
        let policy = Policy::parse(text).expect("合法");
        assert_eq!(policy.sandbox_mode(), SandboxMode::Off);
        assert_eq!(policy.grants().len(), 1);
        assert_eq!(policy.grants()[0].path, "/opt/x");
        // 写回不丢字段，且再解析一致。
        assert_eq!(Policy::parse(&policy.render()).unwrap(), policy);
        // 缺省 = strict（第 3 环起）、档位缺省 = review；没写 sandbox / tier 时写回也不凭空加。
        let plain = Policy::parse("{}").unwrap();
        assert_eq!(plain.sandbox_mode(), SandboxMode::Strict);
        assert_eq!(plain.tier(), Tier::Review);
        assert_eq!(plain.render(), "{\n  \"deny\": []\n}\n");
        // 显式 permissive / strict 都保留。
        let explicit = Policy::parse(r#"{"sandbox": "permissive"}"#).unwrap();
        assert_eq!(explicit.sandbox_mode(), SandboxMode::Permissive);
        assert!(explicit.render().contains("\"sandbox\": \"permissive\""));
        let strict = Policy::parse(r#"{"sandbox": "strict"}"#).unwrap();
        assert!(strict.render().contains("\"sandbox\": \"strict\""));
        // 第 1 环形态逐字节不变（只有 deny 的文件）。
        assert_eq!(
            policy_of(&["a/"]).render(),
            "{\n  \"deny\": [\n    \"a/\"\n  ]\n}\n"
        );
    }

    fn policy_of(deny: &[&str]) -> Policy {
        Policy::from_deny(deny.iter().map(|s| s.to_string()).collect()).unwrap()
    }

    #[test]
    fn invalid_sandbox_and_grants_are_fail_closed() {
        let cases: &[(&str, &str)] = &[
            (r#"{"sandbox": "Strict"}"#, "sandbox 取值 Strict 非法"),
            (r#"{"sandbox": "OFF"}"#, "sandbox 取值 OFF 非法"),
            (r#"{"sandbox": true}"#, "sandbox 必须是字符串"),
            (r#"{"grants": "/x"}"#, "grants 必须是对象数组"),
            (r#"{"grants": ["/x"]}"#, "grants[0] 不是对象"),
            (r#"{"grants": [{"path": "/x"}]}"#, "access 必须是字符串"),
            (
                r#"{"grants": [{"path": "/x", "access": "rw"}]}"#,
                "access 取值 rw 非法",
            ),
            (
                r#"{"grants": [{"path": "rel", "access": "read"}]}"#,
                "绝对路径",
            ),
            (
                r#"{"grants": [{"path": "/a/../b", "access": "read"}]}"#,
                "..",
            ),
            (r#"{"grants": [{"path": "", "access": "read"}]}"#, "为空串"),
            (
                r#"{"grants": [{"path": 3, "access": "read"}]}"#,
                "path 必须是字符串",
            ),
            (
                r#"{"grants": [{"path": "/x", "access": "read", "note": 1}]}"#,
                "未知字段 note",
            ),
            (r#"{"grant": []}"#, "未知字段 grant"),
        ];
        for (text, needle) in cases {
            let err = Policy::parse(text).expect_err(text);
            assert!(err.message.contains(needle), "{text}: {err}");
        }
    }

    #[test]
    fn tier_commands_guidance_and_write_grants_parse_and_round_trip() {
        let text = r#"{
          "deny": ["a/"],
          "tier": "ask",
          "sandbox": "strict",
          "grants": [{"path": "/w", "access": "write"}, {"path": "/r", "access": "read"}],
          "commands": [
            {"pattern": "git push *", "decision": "allow"},
            {"pattern": "npm run deploy*", "decision": "forbid"},
            {"pattern": "warehouse-cli write *", "decision": "review"}
          ],
          "review_guidance": {"allow": ["可以读 ~/code"], "block": ["不要碰生产库"]}
        }"#;
        let policy = Policy::parse(text).expect("合法");
        assert_eq!(policy.tier(), Tier::Ask);
        assert_eq!(policy.sandbox_mode(), SandboxMode::Strict);
        assert_eq!(policy.grants()[0].access, GrantAccess::Write);
        assert_eq!(policy.grants()[1].access, GrantAccess::Read);
        assert_eq!(policy.commands().len(), 3);
        assert_eq!(policy.commands()[1].decision, CommandDecision::Forbid);
        assert_eq!(
            policy.review_guidance(),
            ReviewGuidance {
                allow: vec!["可以读 ~/code".into()],
                block: vec!["不要碰生产库".into()]
            }
        );
        // 写回不丢任何字段，且再解析一致。
        let rendered = policy.render();
        assert_eq!(Policy::parse(&rendered).unwrap(), policy);
        assert!(rendered.contains("\"access\": \"write\""), "{rendered}");
    }

    #[test]
    fn plan_update_switches_tier_and_sandbox_and_edits_commands() {
        let current = Policy::parse(
            r#"{"tier": "ask", "commands": [{"pattern": "git push *", "decision": "allow"}]}"#,
        )
        .unwrap();
        let rule = |p: &str, d: CommandDecision| CommandRule {
            pattern: p.to_string(),
            decision: d,
        };
        let request = UpdateRequest {
            set_tier: Some(Tier::Full),
            set_sandbox: Some(SandboxMode::Permissive),
            add_command: vec![rule("wh write *", CommandDecision::Review)],
            remove_command: vec!["git push *".to_string()],
            reason: "r".into(),
            ..Default::default()
        };
        let plan = plan_update(&current, &request).expect("合法");
        assert_eq!(plan.tier_change, Some((Tier::Ask, Tier::Full)));
        assert_eq!(
            plan.sandbox_change,
            Some((SandboxMode::Strict, SandboxMode::Permissive))
        );
        assert_eq!(plan.after.tier(), Tier::Full);
        assert_eq!(plan.after.sandbox_mode(), SandboxMode::Permissive);
        assert_eq!(
            plan.after.commands(),
            &[rule("wh write *", CommandDecision::Review)]
        );
        assert_eq!(
            plan.remove_command,
            vec![rule("git push *", CommandDecision::Allow)],
            "批准卡要显示被移除规则原来的 decision"
        );
        // 空操作与冲突一律拒绝（不出批准卡）。
        let noop_tier = UpdateRequest {
            set_tier: Some(Tier::Ask),
            reason: "r".into(),
            ..Default::default()
        };
        assert!(plan_update(&current, &noop_tier)
            .unwrap_err()
            .message
            .contains("已经是 ask"));
        let noop_sandbox = UpdateRequest {
            set_sandbox: Some(SandboxMode::Strict),
            reason: "r".into(),
            ..Default::default()
        };
        assert!(
            plan_update(&current, &noop_sandbox).is_err(),
            "缺省已是 strict"
        );
        for request in [
            UpdateRequest {
                remove_command: vec!["nope *".into()],
                reason: "r".into(),
                ..Default::default()
            },
            UpdateRequest {
                add_command: vec![rule("git push *", CommandDecision::Review)],
                reason: "r".into(),
                ..Default::default()
            },
            UpdateRequest {
                add_command: vec![
                    rule("x *", CommandDecision::Review),
                    rule("x *", CommandDecision::Forbid),
                ],
                reason: "r".into(),
                ..Default::default()
            },
        ] {
            assert!(plan_update(&current, &request).is_err(), "{request:?}");
        }
    }

    /// 只改 deny / grants 的变更不得丢掉 tier / commands / review_guidance / sandbox（`with_lists` 的保留面）。
    #[test]
    fn plan_update_on_deny_only_keeps_tier_commands_guidance_and_sandbox() {
        let current = Policy::parse(
            r#"{"tier": "ask", "sandbox": "permissive",
                "commands": [{"pattern": "git push *", "decision": "allow"}],
                "review_guidance": {"allow": ["a"], "block": ["b"]}}"#,
        )
        .unwrap();
        let request = UpdateRequest {
            add_deny: vec!["finance/".to_string()],
            reason: "r".into(),
            ..Default::default()
        };
        let after = plan_update(&current, &request).unwrap().after;
        assert_eq!(after.deny(), ["finance/"]);
        assert_eq!(after.tier(), Tier::Ask);
        assert_eq!(after.sandbox_mode(), SandboxMode::Permissive);
        assert_eq!(after.commands(), current.commands());
        assert_eq!(after.review_guidance(), current.review_guidance());
        assert_eq!(
            Policy::parse(&after.render()).unwrap(),
            after,
            "落盘往返一致"
        );
    }

    #[test]
    fn write_user_setting_creates_updates_and_refuses_invalid_files() {
        let root = vault("user-setting");
        // 文件不存在：新建，只带用到的字段。
        write_user_setting(&root, Some(Tier::Ask), None).unwrap();
        let created = Policy::load(&root).unwrap();
        assert_eq!(created.tier(), Tier::Ask);
        assert_eq!(created.sandbox_mode(), SandboxMode::Strict, "没动沙箱级别");
        // 沙箱 off 只能经这条用户通道设置；其余字段原样保留。
        set(
            &root,
            r#"{"deny": ["f/"], "commands": [{"pattern": "x", "decision": "review"}]}"#,
        );
        write_user_setting(&root, None, Some(SandboxMode::Off)).unwrap();
        let updated = Policy::load(&root).unwrap();
        assert_eq!(updated.sandbox_mode(), SandboxMode::Off);
        assert_eq!(updated.deny(), ["f/"]);
        assert_eq!(updated.commands().len(), 1);
        // 非法文件：拒绝覆盖，内容原样。
        set(&root, r#"{"deyn": []}"#);
        assert!(write_user_setting(&root, Some(Tier::Full), None).is_err());
        assert_eq!(
            std::fs::read_to_string(policy_path(&root)).unwrap(),
            r#"{"deyn": []}"#
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn grant_paths_normalize_lexically() {
        assert_eq!(normalize_grant_path("/a//b/./c/"), "/a/b/c");
        assert_eq!(normalize_grant_path("/"), "/");
    }

    #[test]
    fn plan_update_handles_grants_and_keeps_other_fields() {
        let current = Policy::parse(
            r#"{"deny": ["a/"], "sandbox": "off", "grants": [{"path": "/old", "access": "read"}]}"#,
        )
        .unwrap();
        let grant = |p: &str| Grant {
            path: p.to_string(),
            access: GrantAccess::Read,
        };
        let request = UpdateRequest {
            add_grant: vec![grant("/new")],
            remove_grant: vec![grant("/old/")],
            reason: "r".into(),
            ..Default::default()
        };
        let plan = plan_update(&current, &request).unwrap();
        assert_eq!(plan.after.grants(), [grant("/new")]);
        assert_eq!(plan.after.deny(), ["a/"]);
        assert_eq!(
            plan.after.sandbox_mode(),
            SandboxMode::Off,
            "sandbox 原样保留"
        );
        // 单独的授权变更满足「至少一项非空」。
        let only_remove = UpdateRequest {
            remove_grant: vec![grant("/old")],
            reason: "r".into(),
            ..Default::default()
        };
        assert!(plan_update(&current, &only_remove).is_ok());
        // 四个列表都空 ⇒ 拒绝。
        let empty = UpdateRequest {
            reason: "r".into(),
            ..Default::default()
        };
        assert!(plan_update(&current, &empty)
            .unwrap_err()
            .message
            .contains("至少"));
    }

    #[test]
    fn update_args_reject_any_sandbox_parameter() {
        for value in [
            serde_json::json!("off"),
            serde_json::json!("permissive"),
            serde_json::json!(null),
            serde_json::json!(false),
        ] {
            let err = UpdateRequest::from_args(
                &serde_json::json!({"add_deny": ["a/"], "sandbox": value, "reason": "r"}),
            )
            .unwrap_err();
            assert_eq!(err.code, "policy_sandbox_not_settable");
        }
    }

    #[test]
    fn pattern_views_expose_raw_and_lowered_segments() {
        let policy = policy_of(&["Finance/**", "A/*.Secret"]);
        let views: Vec<_> = policy.patterns().collect();
        assert_eq!(views[0].segments, ["finance"]);
        assert_eq!(views[0].raw_segments, ["Finance"]);
        assert!(views[0].dir_only);
        assert_eq!(views[1].segments, ["a", "*.secret"]);
        assert_eq!(views[1].raw_segments, ["A", "*.Secret"]);
    }

    /// NFC / NFD 同名路径互相命中（评审 review-b-r1-delta1 N-P2-1）：模式与路径比较前统一 NFC 再小写。
    #[test]
    fn nfc_and_nfd_spellings_match_each_other() {
        let nfc = "caf\u{e9}";
        let nfd = "cafe\u{301}";
        assert_ne!(nfc, nfd, "夹具必须真的是两种字节形态");
        for (pattern, path) in [
            (format!("**/{nfc}*"), format!("sub/{nfd}-x.md")),
            (format!("**/{nfd}*"), format!("sub/{nfc}-y.md")),
            (format!("{nfc}/"), format!("{nfd}/z.md")),
            (format!("{nfd}/"), format!("{nfc}/z.md")),
            ("Caf\u{c9}/".to_string(), format!("{nfd}/z.md")),
        ] {
            let policy = policy(&[pattern.as_str()]);
            assert!(policy.matches(&path, false), "{pattern:?} 应命中 {path:?}");
        }
        // 区分度：不同的字不会因归一化而误命中。
        assert!(
            !policy(&["**/cafe*"]).matches(&format!("sub/{nfd}-x.md"), false),
            "无重音的 cafe* 不应命中带重音的 café（NFC 之后是不同的字）"
        );
        assert!(!policy(&["**/cafx*"]).matches(&format!("sub/{nfd}-x.md"), false));
    }
    /// change deny-unicode-casefold：APFS 视同的 Unicode 大小写等价对，模式一侧与路径一侧任意写法都互相命中
    /// （探针 2026-12-16：旧 `to_lowercase()` 折叠对这五类全部判「不命中」）。
    #[test]
    fn unicode_case_fold_pairs_match_in_both_directions() {
        let pairs: [(&str, &str); 7] = [
            ("\u{3c3}", "\u{3c2}"), // σ / ς
            ("s", "\u{17f}"),       // s / ſ
            ("\u{3bc}", "\u{b5}"),  // μ / µ
            ("\u{df}", "ss"),       // ß / ss
            ("\u{fb01}", "fi"),     // ﬁ / fi
            ("\u{1e9e}", "ss"),     // ẞ / ss（要两轮折叠）
            ("\u{3a3}", "\u{3c2}"), // Σ / ς
        ];
        for (a, b) in pairs {
            for (deny, disk) in [(a, b), (b, a)] {
                let dir = policy(&[format!("{deny}/").as_str()]);
                assert!(
                    dir.matches(&format!("{disk}/x.md"), false),
                    "deny {deny:?} 应命中 {disk:?}/x.md"
                );
                assert!(dir.matches(disk, true), "deny {deny:?} 应命中目录 {disk:?}");
                let glob = policy(&[format!("**/{deny}*.md").as_str()]);
                assert!(
                    glob.matches(&format!("sub/{disk}a.md"), false),
                    "glob {deny:?}*.md 应命中 {disk:?}a.md"
                );
                let word = policy(&[format!("a{deny}b/").as_str()]);
                assert!(
                    word.matches(&format!("A{disk}B/x.md"), false),
                    "词内 {deny:?} 应命中 {disk:?}"
                );
            }
        }
        // 与 NFD 组合：带重音的字母 + 完整折叠。
        assert!(policy(&["\u{df}\u{e9}/"]).matches("sse\u{301}/x.md", false));
    }

    /// 区分度（正对照 + 反例）：ASCII 与中文行为不变；APFS 不视同的字符不得被并（不用 NFKC、`ı` 不并 `i`）。
    #[test]
    fn unicode_case_fold_keeps_ascii_cjk_and_does_not_overmerge() {
        // 正对照：ASCII / 中文既有行为。
        assert!(policy(&["secret/"]).matches("SECRET/X.MD", false));
        assert!(policy(&["Secret/"]).matches("secret/x.md", false));
        assert!(
            policy(&["\u{79c1}\u{5bc6}/"]).matches("\u{79c1}\u{5bc6}/\u{7b14}\u{8bb0}.md", false)
        );
        assert!(
            !policy(&["\u{79c1}\u{5bc6}/"]).matches("\u{516c}\u{5f00}/\u{7b14}\u{8bb0}.md", false)
        );
        assert!(!policy(&["secret/"]).matches("secrets/x.md", false));
        // 反例：全角 Ａ 与 A、ı（U+0131）与 i、s 与 z 在 APFS 上都不同名。
        assert!(!policy(&["\u{ff21}/"]).matches("a/x.md", false));
        assert!(!policy(&["a/"]).matches("\u{ff21}/x.md", false));
        assert!(!policy(&["\u{131}/"]).matches("i/x.md", false));
        assert!(!policy(&["i/"]).matches("\u{131}/x.md", false));
        assert!(!policy(&["s/"]).matches("z/x.md", false));
    }

    /// 评审 r1 P1-1 的四组反例：新折叠单独看会放宽（展开字符后紧跟组合符，NFC 重组），并集必须仍拒。
    #[test]
    fn legacy_fold_union_never_loosens_glob_denials() {
        for (pattern, path) in [
            ("\u{df}*", "\u{df}\u{307}q.md"),
            ("\u{17f}*", "\u{17f}\u{301}x.md"),
            ("\u{fb01}*", "\u{fb01}\u{301}.md"),
            ("**/\u{df}*.md", "a/\u{df}\u{301}.md"),
        ] {
            let p = policy(&[pattern]);
            // 反向必红的判据：新折叠单独不命中、旧折叠单独命中（否则这条用例没有区分度）。
            let c = &p.compiled[0];
            let new_path: Vec<String> = fold(path).split('/').map(str::to_string).collect();
            let new_refs: Vec<&str> = new_path.iter().map(String::as_str).collect();
            let new_only =
                (1..=new_refs.len()).any(|t| segments_match(&c.segments, &new_refs[..t]));
            assert!(
                !new_only,
                "{pattern:?} / {path:?}：新折叠单独应已放宽（用例才有区分度）"
            );
            assert!(p.matches(path, false), "{pattern:?} 必须仍命中 {path:?}");
        }
    }

    /// 固定种子随机对拍：并集实现对旧实现零放宽（旧折叠命中的 (模式, 路径) 并集必须命中）。
    #[test]
    fn union_matches_never_loosen_versus_legacy_fold() {
        let atoms = [
            "a",
            "s",
            "ss",
            "k",
            "\u{df}",
            "\u{1e9e}",
            "\u{17f}",
            "\u{fb01}",
            "fi",
            "\u{3c3}",
            "\u{3c2}",
            "\u{3a3}",
            "\u{b5}",
            "\u{3bc}",
            "\u{131}",
            "\u{130}",
            "\u{e9}",
            "e",
            "\u{301}",
            "\u{307}",
            "\u{323}",
            "\u{1f80}",
            "\u{3b1}\u{3b9}",
            "X",
            "x",
            "\u{4e2d}",
            "-",
            ".",
        ];
        let mut seed: u64 = 0x5eed_c0de_1234_5678;
        let mut next = move || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        let mut gen = |n: usize, star: bool| {
            let mut s = String::new();
            for _ in 0..(1 + (next() as usize % n)) {
                if star && next() % 5 == 0 {
                    s.push('*');
                } else {
                    s.push_str(atoms[next() as usize % atoms.len()]);
                }
            }
            s
        };
        let mut checked = 0;
        for _ in 0..6000 {
            let pat = gen(4, true);
            let path = gen(6, false);
            let Ok(p) = Policy::from_deny(vec![pat.clone()]) else {
                continue;
            };
            let legacy_hit = {
                let lp = fold_legacy(&pat);
                let lpath = fold_legacy(&path);
                let segs: Vec<String> = lp
                    .split('/')
                    .filter(|s| !s.is_empty() && *s != ".")
                    .map(str::to_string)
                    .collect();
                let parts: Vec<&str> = lpath
                    .split('/')
                    .filter(|s| !s.is_empty() && *s != ".")
                    .collect();
                !segs.is_empty() && !parts.is_empty() && segments_match(&segs, &parts)
            };
            if legacy_hit && lpath_not_policy(&path) {
                assert!(p.matches(&path, false), "放宽：{pat:?} / {path:?}");
                checked += 1;
            }
        }
        assert!(checked > 100, "对拍样本太少：{checked}");
    }

    fn lpath_not_policy(path: &str) -> bool {
        fold_legacy(path) != POLICY_REL
    }

    #[test]
    fn names_equivalent_uses_the_deny_fold() {
        assert!(names_equivalent(".LuMiR", POLICY_DIR_REL));
        assert!(names_equivalent("Stra\u{df}e", "STRASSE"));
        assert!(!names_equivalent(".lumi", POLICY_DIR_REL));
    }
}
