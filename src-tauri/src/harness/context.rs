//! 系统上下文装配（design §5、§12）：固定身份段 + 工作区段 + AGENTS.md 三层 + Skill 索引。
//!
//! - 固定身份段：v1 不做 persona 系统（裁决点 7），固定朴素身份 + 工具使用纪律。正文真源是
//!   同目录的 `prompts/identity.md`；摘录回指纪律在同目录 `prompts/quote-reference.md`，路径
//!   引用纪律在同目录 `prompts/path-reference.md`，定时任务段在同目录
//!   `prompts/cron-reference.md`——四段都是编译期嵌入的 Markdown（change
//!   `harness-prompt-files` / `harness-path-link` / `add-cron-conversational-registration`），
//!   改文案直接改文件。
//! - 工作区段（change `add-harness-vault-workspace-list`）：模板 `prompts/workspace-reference.md`
//!   编译期嵌入、运行期代入当前 vault 的绝对根——主会话 / 子代理 / cron 三条装配路径共用同一份
//!   工作区事实（根路径与相对 / 绝对路径的边界）。
//! - AGENTS.md 三层：user-wide（`~/.agents/AGENTS.md`）、vault 根（`<vault>/AGENTS.md`）、
//!   vault 根本地覆盖层（`<vault>/AGENTS.local.md`，change `harness-agents-local-md`）；
//!   文件不存在**静默跳过**（常态）；嵌套子目录级是 Non-goal。
//! - Skill 索引：双根发现（`~/.agents/skills` + `<vault>/.agents/skills`），vault-wide
//!   同名覆盖 user-wide（就近原则）；只把 name + description 清单注入系统上下文
//!   （progressive disclosure），全文经 `skill_load` 按需加载。
//!
//! 装配时机：会话建立 / 「新会话」重置 / 自动压缩开新逻辑会话——三者走同一个
//! [`assemble_system`]，「重新装配」就是再调一次（运行期新增 Skill 下个会话生效，
//! design §5 变更检测口径）。

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// 固定身份段的正文真源（change `harness-prompt-files`）：仓内 Markdown，编译期嵌入，
/// 运行期无可覆盖入口。文件尾换行由装配处 trim（见 [`assemble_system`]）。
const IDENTITY: &str = include_str!("prompts/identity.md");
/// 装配清单 identity 条目的来源路径（仓内相对路径，供审计反查）。
const IDENTITY_PATH: &str = "src-tauri/src/harness/prompts/identity.md";

/// 摘录引用的回指纪律（change add-harness-quote-cards design §3 prompt 层；change
/// harness-message-excerpt design §4 prompt 层）：用户消息里的 `<quote …>` 是用户从 vault
/// 文档中显式策展的摘录，`<msg-quote …>` 是用户从**会话历史消息**里摘录的片段。agent 按
/// 内容/出处/角色回指（一致性原则：协议与 UI 均无编号，回复也不得发明编号）；两类摘录各用
/// 自己的出处要素消歧（文档 = heading / lines，消息 = role / at），这些要素对人同样可查。
/// 正文真源见 `prompts/quote-reference.md`。
const QUOTE_REFERENCE: &str = include_str!("prompts/quote-reference.md");
/// 装配清单 quote_reference 条目的来源路径（仓内相对路径，供审计反查）。
const QUOTE_REFERENCE_PATH: &str = "src-tauri/src/harness/prompts/quote-reference.md";

/// 路径引用的纪律（change `harness-path-link` design §7）：harness 面板把 agent 输出里的 vault
/// 路径渲染为可点元素（命中文件索引才可点、可带行号），这段固定文案负责让模型的写法**可被
/// 识别**——完整相对路径 + 扩展名、`:行号`、只引用工具结果里真实出现过的路径、不用 Markdown
/// 链接语法包裹 vault 相对路径。遵从度按抽样观察验收，不进机器判据（mock provider 代表不了
/// 真实模型）。正文真源见 `prompts/path-reference.md`。
const PATH_REFERENCE: &str = include_str!("prompts/path-reference.md");
/// 装配清单 path_reference 条目的来源路径（仓内相对路径，供审计反查）。
const PATH_REFERENCE_PATH: &str = "src-tauri/src/harness/prompts/path-reference.md";

/// 定时任务的能力告知与禁区（change add-cron-conversational-registration design §7）：三件调度
/// 工具存在、使用纪律与「不手搓系统级调度」的禁令。正文真源见 `prompts/cron-reference.md`。
///
/// **只注入交互会话**：子运行的工具白名单里没有调度工具，注入即噪音（design §7.1）。遵从度按
/// 抽样观察验收，不进机器判据（与路径引用纪律同口径）。
const CRON_REFERENCE: &str = include_str!("prompts/cron-reference.md");
/// 装配清单 cron_reference 条目的来源路径（仓内相对路径，供审计反查）。
const CRON_REFERENCE_PATH: &str = "src-tauri/src/harness/prompts/cron-reference.md";

/// 工作区段的正文模板（change add-harness-vault-workspace-list design §2）：`{{VAULT_ROOT}}` 在
/// 装配时替换为当前 vault 的绝对根，其余正文固定。它与前四段不同：注入文本**按设计**
/// 不与模板文件逐字节相等（根路径是运行期事实），所以装配清单的 `bytes` 记代入后的字节数，
/// 「文件与注入文本一致」的断言 MUST NOT 覆盖它。
const WORKSPACE_REFERENCE: &str = include_str!("prompts/workspace-reference.md");
/// 装配清单 workspace 条目的来源路径（仓内相对路径，供审计反查）。
const WORKSPACE_REFERENCE_PATH: &str = "src-tauri/src/harness/prompts/workspace-reference.md";
/// 工作区模板里的根路径占位符（唯一的运行期代入点）。
const VAULT_ROOT_PLACEHOLDER: &str = "{{VAULT_ROOT}}";

/// 装配清单的一个来源项（`session_open.assembly` 的元素，design §2）：每个来源的
/// 路径与**当时是否存在**。「不存在」本身是装配事实的一部分——旧实现静默跳过，
/// 事后无法区分「没配」与「忘了注入」。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AssemblySource {
    /// 来源标识：identity / quote_reference / path_reference / cron_reference /
    /// agents_user_wide / agents_vault_root / agents_vault_root_local / skill_index。
    pub source: &'static str,
    /// 来源路径（固定段为仓内相对路径；Skill 索引无单一文件来源，为 null）。
    pub path: Option<String>,
    /// 装配时该来源是否在场。
    pub exists: bool,
    /// 注入文本的字节数（不存在 = 0）。
    pub bytes: u64,
    /// 仅 skill_index：合并去重后的 Skill 数。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skills: Option<usize>,
}

impl AssemblySource {
    fn fixed(source: &'static str, path: &'static str, text: &str) -> Self {
        Self {
            source,
            path: Some(path.to_string()),
            exists: true,
            bytes: text.len() as u64,
            skills: None,
        }
    }

    fn file(source: &'static str, path: PathBuf, content: Option<&str>) -> Self {
        Self {
            source,
            path: Some(path.display().to_string()),
            exists: content.is_some(),
            bytes: content.map(|c| c.len() as u64).unwrap_or(0),
            skills: None,
        }
    }
}

/// 装配结果：`text` 是发给模型的 system prompt 全文（逐字节），`manifest` 是
/// 结构化装配清单（每来源路径 + 存在与否 + 字节数）——随 `session_open` 落盘。
pub struct AssembledSystem {
    pub text: String,
    pub manifest: Vec<AssemblySource>,
}

/// 委托运行的机制级约束段（change add-harness-subagents design §10）：**不写进定义文件**
/// ——它是「子运行」这件事本身的纪律，用户定义只承载任务身份。正文固定，不随定义变化。
const DELEGATION_CONSTRAINTS: &str = "\
你是被父会话委派出来的子代理，这段运行有明确的边界：
- 只做被交代的任务，不与用户直接交互；需要用户决定的调用交给批准闸透传，不能自己假设答案。
- 不能再次委派（你没有 task 工具）。
- 结束时直接给摘要，不寒暄：结论 + 依据 + 不确定项 + 未覆盖范围。";

/// 装配完整系统上下文（固定身份段 + AGENTS.md 三层 + Skill 索引 + 摘录回指纪律 + 路径引用纪律）。
pub fn assemble_system(vault_root: &Path) -> AssembledSystem {
    // 固定段正文来自仓内 Markdown（编译期嵌入，change `harness-prompt-files`）：装配处统一
    // trim 掉文件尾换行 / 行尾空白，注入文本与清单 bytes 都用 trim 后的结果，其余不动。
    let identity = IDENTITY.trim_end();
    assemble_with_identity(
        vault_root,
        identity,
        AssemblySource::fixed("identity", IDENTITY_PATH, identity),
        false,
    )
}

/// 子运行的系统上下文（change add-harness-subagents design §10）：定义正文**替换**固定身份段
/// （空正文时退回固定身份段）；其后的 AGENTS.md 三层与 Skill 索引照常装配。委托约束段是
/// 机制级补充，紧跟在身份段之后。
pub fn assemble_system_for_subagent(vault_root: &Path, body: &str) -> AssembledSystem {
    let body = body.trim();
    let (identity, source) = if body.is_empty() {
        (IDENTITY.trim_end(), "identity")
    } else {
        (body, "subagent_definition")
    };
    assemble_with_identity(
        vault_root,
        identity,
        AssemblySource {
            source,
            path: None,
            exists: true,
            bytes: identity.len() as u64,
            skills: None,
        },
        true,
    )
}

fn assemble_with_identity(
    vault_root: &Path,
    identity: &str,
    identity_source: AssemblySource,
    delegation: bool,
) -> AssembledSystem {
    let quote_reference = QUOTE_REFERENCE.trim_end();
    let path_reference = PATH_REFERENCE.trim_end();
    let mut out = String::from(identity);
    let mut manifest = vec![identity_source];
    if delegation {
        push_section(&mut out, "委托运行约束", DELEGATION_CONSTRAINTS);
    }
    // 工作区段（change add-harness-vault-workspace-list design §2）：紧跟身份段（与子运行的委托
    // 约束）——模型先知道「我在哪个 vault、怎么写路径」，再看「怎么回指 / 怎么写引用」。三条装配
    // 路径（交互 / 子代理 / cron）都经过这里，因此同一份绝对根事实一处注入、三处生效。
    let workspace = workspace_section(vault_root);
    push_section(&mut out, "工作区", &workspace);
    manifest.push(AssemblySource {
        source: "workspace",
        path: Some(WORKSPACE_REFERENCE_PATH.to_string()),
        exists: true,
        // 代入后的字节数（与模板文件不等是设计，见常量注释）。
        bytes: workspace.len() as u64,
        skills: None,
    });
    push_section(&mut out, "引用摘录的回指纪律", quote_reference);
    manifest.push(AssemblySource::fixed(
        "quote_reference",
        QUOTE_REFERENCE_PATH,
        quote_reference,
    ));
    // 路径引用纪律紧跟在摘录回指之后（change `harness-path-link` design §7）：两段都是「模型
    // 怎么写引用」的固定纪律，排在一起；面板的路径链接识别口径以这一段为准。
    push_section(&mut out, "路径引用的纪律", path_reference);
    manifest.push(AssemblySource::fixed(
        "path_reference",
        PATH_REFERENCE_PATH,
        path_reference,
    ));
    // 定时任务段（change add-cron-conversational-registration design §7.1）：path_reference 之后、
    // AGENTS.md 三层之前——与既有固定段顺序并列，MUST NOT 依赖目录枚举顺序。子运行（delegation）
    // 不注入：它的工具白名单里没有调度工具。
    if !delegation {
        let cron_reference = CRON_REFERENCE.trim_end();
        push_section(&mut out, "定时任务", cron_reference);
        manifest.push(AssemblySource::fixed(
            "cron_reference",
            CRON_REFERENCE_PATH,
            cron_reference,
        ));
    }
    let user_agents_path = user_agents_path();
    let user_agents = read_agents_md(&user_agents_path);
    manifest.push(AssemblySource::file(
        "agents_user_wide",
        user_agents_path,
        user_agents.as_deref(),
    ));
    if let Some(user_agents) = &user_agents {
        push_section(
            &mut out,
            "user-wide AGENTS.md（~/.agents/AGENTS.md）",
            user_agents,
        );
    }
    let vault_agents_path = vault_root.join("AGENTS.md");
    let vault_agents = read_vault_agents_md(vault_root, &vault_agents_path);
    manifest.push(AssemblySource::file(
        "agents_vault_root",
        vault_agents_path,
        vault_agents.as_deref(),
    ));
    if let Some(vault_agents) = &vault_agents {
        push_section(&mut out, "vault 根 AGENTS.md", vault_agents);
    }
    // 第三层：vault 根本地覆盖层（`<vault>/AGENTS.local.md`，change `harness-agents-local-md`）。
    // 排 vault 根 AGENTS.md 之后注入——「后位为准」的覆盖语义由位置 + 标题共同表达，系统不解析
    // 两层内容（不引入 merge）。
    let vault_local_path = vault_root.join("AGENTS.local.md");
    let vault_local = read_vault_agents_md(vault_root, &vault_local_path);
    manifest.push(AssemblySource::file(
        "agents_vault_root_local",
        vault_local_path,
        vault_local.as_deref(),
    ));
    if let Some(vault_local) = &vault_local {
        push_section(
            &mut out,
            "vault 根 AGENTS.local.md（本机本地覆盖层，与上文 AGENTS.md 冲突时以此为准）",
            vault_local,
        );
    }
    let mut skills = discover_skills(vault_root);
    // 内置 lumir 讲的是交互会话的工具（settings_*、cron_*）与产品功能；子运行没有那些工具，索引里不列它
    // （被 user / vault 同名覆盖后的条目不是 Builtin，照常列出）。
    if delegation {
        skills.retain(|skill| skill.source != SkillSource::Builtin);
    }
    let mut index = String::new();
    for skill in &skills {
        index.push_str(&format!("- {}: {}", skill.name, skill.description));
        if !skill.invocation.valid {
            index.push_str(" [调用元数据非法]");
        } else {
            match (
                skill.invocation.user_invocable,
                skill.invocation.model_invocable,
            ) {
                (true, false) => index.push_str(" [仅用户显式调用]"),
                (false, true) => index.push_str(" [仅模型自动调用]"),
                (false, false) => index.push_str(" [双入口均禁用]"),
                (true, true) => {}
            }
        }
        index.push('\n');
    }
    manifest.push(AssemblySource {
        source: "skill_index",
        path: None,
        exists: !skills.is_empty(),
        bytes: index.trim_end().len() as u64,
        skills: Some(skills.len()),
    });
    if !skills.is_empty() {
        push_section(
            &mut out,
            "可用 Skill 索引（skill_load 按名加载全文）",
            index.trim_end(),
        );
    }
    AssembledSystem {
        text: out,
        manifest,
    }
}

fn push_section(out: &mut String, title: &str, body: &str) {
    out.push_str(&format!("\n\n===== {title} =====\n{body}"));
}

/// 工作区段的注入文本：模板 trim 后代入绝对根（`display` 形态——不经 `~` 展开、不缩短）。
///
/// 根取 [`assemble_system`] 收到的 `vault_root`，与 `cli_run` 的 `current_dir`、权限层的相对目标
/// 解析同源（caller 传的都是 `VaultScope.root`）。占位符缺失时按「未代入」原样注入：这是模板
/// 被改坏的信号，不该静默吞掉（`fixed_segments_are_sourced_from_prompt_files` 之外的用例会钉住
/// 注入结果含真实根）。
fn workspace_section(vault_root: &Path) -> String {
    WORKSPACE_REFERENCE
        .trim_end()
        .replace(VAULT_ROOT_PLACEHOLDER, &vault_root.display().to_string())
}

/// user-wide AGENTS.md 路径（`~/.agents/AGENTS.md`）。HOME 取环境变量，取不到返回不存在路径。
fn user_agents_path() -> PathBuf {
    home_dir().join(".agents").join("AGENTS.md")
}

/// 用户主目录：HOME 环境变量优先（与既有测试的 XDG 隔离口径一致），缺失时退 `~` 展开失败路径。
fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("~"))
}

/// 读 AGENTS.md：不存在 / 非文件 / 读失败 ⇒ None（静默跳过是 spec 口径，不是缺陷）。
fn read_agents_md(path: &Path) -> Option<String> {
    if !path.is_file() {
        return None;
    }
    fs::read_to_string(path).ok()
}

/// vault 内的 AGENTS 层（`AGENTS.md` / `AGENTS.local.md`）：命中 deny 按不存在处理（change
/// add-vault-permission-policy-dec12 design §3；装配清单因此记 `exists:false`）。user-wide 层在
/// vault 之外，不经本函数、不受 deny 约束。
fn read_vault_agents_md(vault_root: &Path, path: &Path) -> Option<String> {
    if !path.is_file() {
        return None;
    }
    let canon = path.canonicalize().ok()?;
    if crate::policy::path_denied_if_inside(vault_root, &canon) {
        return None;
    }
    fs::read_to_string(path).ok()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum SkillSource {
    User,
    Vault,
    /// 编译期嵌入的内置 Skill（change add-harness-self-knowledge）：优先级最低，同名被 user / vault 覆盖。
    Builtin,
}

/// 内置 `lumir` Skill 的正文（生成物，`scripts/gen-lumir-skill.mjs` 产出并入库，门禁比对漂移）。
pub const BUILTIN_LUMIR_SKILL: &str = include_str!("skills/lumir/SKILL.md");
/// 内置 `lumir` 的资源文件（相对 Skill 目录的路径 → 嵌入正文）；`scripts/gen-lumir-skill.mjs` 与 SKILL.md 同批生成。
/// 选「嵌入」而非随 bundle resources 发布：与 SKILL.md 同一发布单元、测试与子运行里行为一致、无安装路径依赖。
/// 单测钉住「表 = 目录下实际文件」，漏登记 / 多余文件都会红。
pub const BUILTIN_LUMIR_RESOURCES: &[(&str, &str)] = &[
    (
        "references/config.md",
        include_str!("skills/lumir/references/config.md"),
    ),
    (
        "references/features.md",
        include_str!("skills/lumir/references/features.md"),
    ),
    (
        "references/keys.md",
        include_str!("skills/lumir/references/keys.md"),
    ),
];
/// 内置 Skill 的名字。
pub const BUILTIN_LUMIR_SKILL_NAME: &str = "lumir";
/// 内置 Skill 没有磁盘目录；`dir` 填这个占位，`skill_load` 按 `source == Builtin` 走嵌入文本，不读它。
pub const BUILTIN_SKILL_DIR: &str = "<builtin>/lumir";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SkillInvocation {
    pub user_invocable: bool,
    pub model_invocable: bool,
    pub valid: bool,
}

impl Default for SkillInvocation {
    fn default() -> Self {
        Self {
            user_invocable: true,
            model_invocable: true,
            valid: true,
        }
    }
}

/// 一个已发现的 Skill（双根合并、override 已应用后的清单项）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SkillEntry {
    pub name: String,
    pub description: String,
    pub source: SkillSource,
    pub invocation: SkillInvocation,
    /// Skill 目录的绝对路径（skill_load 的根内读取基准）。
    pub dir: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SkillSummary {
    pub name: String,
    pub description: String,
    pub source: SkillSource,
    pub user_invocable: bool,
    pub model_invocable: bool,
    pub invocation_valid: bool,
}

impl SkillSummary {
    fn from_entry(entry: &SkillEntry) -> Self {
        Self {
            name: entry.name.clone(),
            description: entry.description.clone(),
            source: entry.source,
            user_invocable: entry.invocation.user_invocable,
            model_invocable: entry.invocation.model_invocable,
            invocation_valid: entry.invocation.valid,
        }
    }
}

pub fn explicit_skill_name_valid(name: &str) -> bool {
    let mut chars = name.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    first.is_ascii_alphanumeric()
        && chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
}

pub fn skill_summaries(skills: &[SkillEntry]) -> Vec<SkillSummary> {
    skills
        .iter()
        .filter(|skill| explicit_skill_name_valid(&skill.name))
        .map(SkillSummary::from_entry)
        .collect()
}

/// 显式入口的诊断（change add-explicit-skill-trace-nov26 评审 P2-2）：单段名字在两个 Skill 根下
/// 存在目录、但目录里没有 SKILL.md。发现层按既有口径跳过这类目录（不改变索引 / 候选 / 自动
/// 入口），本函数只给执行期报告「有目录但缺文件」与「没有这个 Skill」的分界用。
pub fn skill_dir_without_manifest(vault_root: &Path, name: &str) -> bool {
    [
        home_dir().join(".agents").join("skills"),
        vault_root.join(".agents").join("skills"),
    ]
    .iter()
    .any(|root| {
        let dir = root.join(name);
        dir.is_dir() && !dir.join("SKILL.md").is_file()
    })
}

/// 评测专用开关（change add-lumir-skill-eval，design D3 / D9）：置位后 [`discover_skills`] 不再放入内置 lumir，
/// 使 no-skill 对照臂的索引里没有它、`skill_load lumir` 返回 skill_not_found。
///
/// 只在显式 `--features skill-eval` 的构建里存在（默认关；与 `acceptance-web` 同形）：产品构建
/// （dev / release / 单测）不含这个静态量，也不含 [`discover_skills`] 里的读取路径，行为与没有它时逐字一致。
/// 写入点只有 `src-tauri/tests/skill_eval.rs`（该测试 `required-features = ["skill-eval"]`）。
/// 选用它而不是 vault 同名覆盖的原因：覆盖法（`disable-model-invocation`）下索引仍会列出 lumir 并带
/// 「仅用户显式调用」标注，模型看得到它的存在。
#[cfg(feature = "skill-eval")]
#[doc(hidden)]
pub static EVAL_SUPPRESS_BUILTIN_LUMIR: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

#[cfg(feature = "skill-eval")]
fn builtin_lumir_suppressed() -> bool {
    EVAL_SUPPRESS_BUILTIN_LUMIR.load(std::sync::atomic::Ordering::Relaxed)
}

#[cfg(not(feature = "skill-eval"))]
fn builtin_lumir_suppressed() -> bool {
    false
}

/// 双根发现：user-wide 先入表，vault-wide 同名整项覆盖。发现期沿用整文件读取，
/// 文本只用于元数据解析；正文加载在执行期另行经过权限与入口策略。
pub fn discover_skills(vault_root: &Path) -> Vec<SkillEntry> {
    let mut by_name: std::collections::HashMap<String, SkillEntry> =
        std::collections::HashMap::new();
    // 第三个来源「内置」先入表：最低优先级，user-wide / vault-wide 同名整项覆盖它。
    if !builtin_lumir_suppressed() {
        let (description, invocation) = parse_skill_metadata(BUILTIN_LUMIR_SKILL);
        by_name.insert(
            BUILTIN_LUMIR_SKILL_NAME.to_string(),
            SkillEntry {
                name: BUILTIN_LUMIR_SKILL_NAME.to_string(),
                description,
                source: SkillSource::Builtin,
                invocation,
                dir: PathBuf::from(BUILTIN_SKILL_DIR),
            },
        );
    }
    let roots = [
        (home_dir().join(".agents").join("skills"), SkillSource::User),
        (
            vault_root.join(".agents").join("skills"),
            SkillSource::Vault,
        ),
    ];
    for (root, source) in roots {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let Some(name) = dir.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let skill_md = dir.join("SKILL.md");
            if !skill_md.is_file() {
                continue;
            }
            // deny 命中的 skill 不进索引、元数据也不读（design §3）；符号链接按真身判，
            // user-wide 根在 vault 之外，只有真身落进 vault 内 deny 区时才命中。
            let Ok(canon_md) = skill_md.canonicalize() else {
                continue;
            };
            if crate::policy::path_denied_if_inside(vault_root, &canon_md) {
                continue;
            }
            let (description, invocation) = fs::read_to_string(&skill_md)
                .map(|text| parse_skill_metadata(&text))
                .unwrap_or_else(|_| (String::new(), SkillInvocation::default()));
            by_name.insert(
                name.to_string(),
                SkillEntry {
                    name: name.to_string(),
                    description,
                    source,
                    invocation,
                    dir,
                },
            );
        }
    }
    let mut skills: Vec<SkillEntry> = by_name.into_values().collect();
    skills.sort_by(|a, b| a.name.cmp(&b.name));
    skills
}

fn parse_skill_metadata(text: &str) -> (String, SkillInvocation) {
    let trimmed = text.trim_start();
    let Some(rest) = trimmed.strip_prefix("---") else {
        return (
            text.lines()
                .find(|line| !line.trim().is_empty())
                .unwrap_or("")
                .trim()
                .to_string(),
            SkillInvocation::default(),
        );
    };
    let mut description = String::new();
    let mut description_seen = false;
    let mut disable_model = false;
    let mut user_invocable = true;
    let mut disable_seen = false;
    let mut user_seen = false;
    let mut valid = true;
    for line in rest.lines() {
        let line = line.trim();
        if line == "---" {
            break;
        }
        if !description_seen {
            if let Some(value) = line.strip_prefix("description:") {
                description_seen = true;
                description = value
                    .trim()
                    .trim_matches('"')
                    .trim_matches('\'')
                    .to_string();
            }
        }
        for (key, seen, target) in [
            (
                "disable-model-invocation:",
                &mut disable_seen,
                &mut disable_model,
            ),
            ("user-invocable:", &mut user_seen, &mut user_invocable),
        ] {
            let Some(raw) = line.strip_prefix(key) else {
                continue;
            };
            if *seen {
                valid = false;
                continue;
            }
            *seen = true;
            match raw.trim() {
                "true" => *target = true,
                "false" => *target = false,
                _ => valid = false,
            }
        }
    }
    if !valid {
        return (
            description,
            SkillInvocation {
                user_invocable: false,
                model_invocable: false,
                valid: false,
            },
        );
    }
    (
        description,
        SkillInvocation {
            user_invocable,
            model_invocable: !disable_model,
            valid: true,
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn tmpdir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("lumir-harness-ctx-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn skills_vault_wide_overrides_user_wide() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home");
        let vault = tmpdir("vault");
        _lock.set_home(&home);
        fs::create_dir_all(home.join(".agents/skills/demo-skill")).unwrap();
        fs::write(
            home.join(".agents/skills/demo-skill/SKILL.md"),
            "---\ndescription: user demo-skill\n---\nbody",
        )
        .unwrap();
        fs::create_dir_all(vault.join(".agents/skills/demo-skill")).unwrap();
        fs::write(
            vault.join(".agents/skills/demo-skill/SKILL.md"),
            "---\ndescription: vault demo-skill\n---\nbody",
        )
        .unwrap();
        fs::create_dir_all(vault.join(".agents/skills/notes")).unwrap();
        fs::write(
            vault.join(".agents/skills/notes/SKILL.md"),
            "no frontmatter\nbody",
        )
        .unwrap();

        let skills = discover_skills(&vault);
        assert_eq!(skills.len(), 3, "两个 vault Skill + 内置 lumir");
        let demo = skills.iter().find(|s| s.name == "demo-skill").unwrap();
        assert_eq!(demo.description, "vault demo-skill");
        assert!(demo.dir.starts_with(&vault));
        let notes = skills.iter().find(|s| s.name == "notes").unwrap();
        assert_eq!(notes.description, "no frontmatter");
    }

    /// 内置 lumir（change add-harness-self-knowledge 3.1）：第三个来源、优先级最低——vault-wide 与
    /// user-wide 同名整项覆盖；没有覆盖时来源是 Builtin，description 取自嵌入正文的 frontmatter。
    #[test]
    fn builtin_lumir_is_discovered_and_overridden_by_user_and_vault() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home-builtin");
        let vault = tmpdir("vault-builtin");
        _lock.set_home(&home);

        let skills = discover_skills(&vault);
        let builtin = skills
            .iter()
            .find(|s| s.name == "lumir")
            .expect("内置 lumir");
        assert_eq!(builtin.source, SkillSource::Builtin);
        assert_eq!(
            builtin.description,
            parse_skill_metadata(BUILTIN_LUMIR_SKILL).0
        );
        assert!(!builtin.description.is_empty());
        assert!(builtin.invocation.model_invocable && builtin.invocation.valid);

        // user-wide 同名覆盖内置。
        fs::create_dir_all(home.join(".agents/skills/lumir")).unwrap();
        fs::write(
            home.join(".agents/skills/lumir/SKILL.md"),
            "---\ndescription: user lumir\n---\nuser body",
        )
        .unwrap();
        let skills = discover_skills(&vault);
        let user = skills.iter().find(|s| s.name == "lumir").unwrap();
        assert_eq!(
            (user.source, user.description.as_str()),
            (SkillSource::User, "user lumir")
        );

        // vault-wide 再覆盖 user-wide。
        fs::create_dir_all(vault.join(".agents/skills/lumir")).unwrap();
        fs::write(
            vault.join(".agents/skills/lumir/SKILL.md"),
            "---\ndescription: vault lumir\n---\nvault body",
        )
        .unwrap();
        let skills = discover_skills(&vault);
        assert_eq!(skills.iter().filter(|s| s.name == "lumir").count(), 1);
        let vault_entry = skills.iter().find(|s| s.name == "lumir").unwrap();
        assert_eq!(
            (vault_entry.source, vault_entry.description.as_str()),
            (SkillSource::Vault, "vault lumir")
        );
    }

    #[test]
    fn quote_reference_covers_both_excerpt_forms() {
        // 两种摘录元素的回指纪律同属一段固定文案（change harness-message-excerpt design §4
        // prompt 层）：文档摘录按 heading/lines 消歧、消息摘录按 role/at 消歧，两者都无编号。
        // 直接对常量断言（不经 assemble_system）——避免与 HOME 全局的环境锁纠缠。
        assert!(
            QUOTE_REFERENCE.contains("<quote file=\"…\""),
            "{QUOTE_REFERENCE}"
        );
        assert!(
            QUOTE_REFERENCE.contains("<msg-quote role=\"…\""),
            "{QUOTE_REFERENCE}"
        );
        assert!(QUOTE_REFERENCE.contains("at=\"…\""), "{QUOTE_REFERENCE}");
        // role 的两档语义与 at 的取值口径要写清（agent 才知道怎么回指与消歧）。
        assert!(
            QUOTE_REFERENCE.contains("user = 用户自己的消息"),
            "{QUOTE_REFERENCE}"
        );
        assert!(
            QUOTE_REFERENCE.contains("assistant = 你此前的回复"),
            "{QUOTE_REFERENCE}"
        );
        assert!(QUOTE_REFERENCE.contains("ISO 8601"), "{QUOTE_REFERENCE}");
        assert!(
            QUOTE_REFERENCE.contains("会话历史消息"),
            "{QUOTE_REFERENCE}"
        );
        // 回指纪律：按角色与时间消歧 + 不用编号。
        assert!(
            QUOTE_REFERENCE.contains("用角色与时间消歧"),
            "{QUOTE_REFERENCE}"
        );
        assert!(
            QUOTE_REFERENCE.contains("不要使用编号"),
            "{QUOTE_REFERENCE}"
        );
    }

    #[test]
    fn path_reference_covers_reference_discipline() {
        // 路径引用纪律（change harness-path-link design §7）：让模型的写法可被面板识别——
        // 完整相对路径 + 扩展名、`:行号`、只引用工具结果里出现过的路径、不用 Markdown 链接语法。
        // 直接对常量断言（不经 assemble_system）——避免与 HOME 全局的环境锁纠缠。
        assert!(
            PATH_REFERENCE.contains("完整的 vault 相对路径"),
            "{PATH_REFERENCE}"
        );
        assert!(PATH_REFERENCE.contains("扩展名"), "{PATH_REFERENCE}");
        assert!(PATH_REFERENCE.contains(":行号"), "{PATH_REFERENCE}");
        // 行范围形态（change add-path-line-range-links design §5 / D3）：识别能力只对模型
        // 写出来的形态起作用，纪律段不写这一句，`:起-止` 的出现率就取决于模型自觉。
        assert!(PATH_REFERENCE.contains(":起-止"), "{PATH_REFERENCE}");
        // change number-vault-read-lines-dec19：触发面扩到「提到 vault 内具体内容」、行号取自
        // vault_read 的行号前缀。change harness-path-shorthand-jan01：行号简写「允许但不推荐」——
        // 完整路径始终可以、简写只在行内代码里、换文件后重写、不跨回复；旧的「每次都写完整路径」不再在场。
        assert!(
            PATH_REFERENCE.contains("提到 vault 内的具体内容或位置时"),
            "{PATH_REFERENCE}"
        );
        assert!(
            PATH_REFERENCE.contains("写完整路径始终可以"),
            "{PATH_REFERENCE}"
        );
        assert!(
            PATH_REFERENCE.contains("也允许只在行内代码里写行号"),
            "{PATH_REFERENCE}"
        );
        assert!(
            PATH_REFERENCE.contains("要重新写完整路径"),
            "{PATH_REFERENCE}"
        );
        assert!(
            PATH_REFERENCE.contains("不要跨回复这样简写"),
            "{PATH_REFERENCE}"
        );
        assert!(
            !PATH_REFERENCE.contains("每次引用都写独立的完整路径"),
            "{PATH_REFERENCE}"
        );
        assert!(
            PATH_REFERENCE.contains("不要用简称或只写文件名代替路径"),
            "{PATH_REFERENCE}"
        );
        assert!(PATH_REFERENCE.contains("「行号→」前缀"), "{PATH_REFERENCE}");
        assert!(PATH_REFERENCE.contains("一段连续行"), "{PATH_REFERENCE}");
        assert!(
            PATH_REFERENCE.contains("两端的行号都取自你实际读到的位置"),
            "{PATH_REFERENCE}"
        );
        assert!(
            PATH_REFERENCE.contains("只引用工具结果里真实出现过的路径"),
            "{PATH_REFERENCE}"
        );
        assert!(
            PATH_REFERENCE.contains("不要用 Markdown 链接语法"),
            "{PATH_REFERENCE}"
        );
        // 目录的写法要单独说清（目录不链接化，写清是目录才不误导读者）。
        assert!(
            PATH_REFERENCE.contains("引用目录时说清它是目录"),
            "{PATH_REFERENCE}"
        );
    }

    /// 定时任务段（change add-cron-conversational-registration design §7 / tasks 5.3）：
    /// 交互装配逐字节包含该段（trim 后）；子运行装配**不含**它（子运行没有调度工具）。
    #[test]
    fn cron_reference_is_injected_for_interactive_only() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home-cron");
        let vault = tmpdir("vault-cron");
        _lock.set_home(&home);

        let interactive = assemble_system(&vault);
        let section = CRON_REFERENCE.trim_end();
        assert!(
            interactive.text.contains(section),
            "交互装配必须逐字节包含 cron 段"
        );
        let entry = interactive
            .manifest
            .iter()
            .find(|source| source.source == "cron_reference")
            .expect("装配清单必须有 cron_reference 条目");
        assert!(entry.exists);
        assert_eq!(entry.path.as_deref(), Some(CRON_REFERENCE_PATH));
        assert_eq!(entry.bytes, section.len() as u64);

        // 位置：path_reference 之后、AGENTS 三层之前。
        let path_at = interactive.text.find("路径引用的纪律").unwrap();
        let cron_at = interactive.text.find(section).unwrap();
        assert!(path_at < cron_at, "cron 段应排在 path_reference 之后");

        // 子运行：定义正文替换身份段，机制级 cron 段不注入。
        let subagent = assemble_system_for_subagent(&vault, "子代理定义正文");
        assert!(!subagent.text.contains(section), "子运行不得注入 cron 段");
        assert!(
            subagent
                .manifest
                .iter()
                .all(|source| source.source != "cron_reference"),
            "子运行装配清单不得有 cron_reference 条目"
        );
        assert!(subagent.text.contains("子代理定义正文"));
    }

    /// 提示词段正文钉住三块（能力 / 纪律 / 禁区）：改文案是预期动作，但三块内容一个都不能丢。
    #[test]
    fn cron_reference_covers_capability_and_ban() {
        assert!(
            CRON_REFERENCE.contains("cron_task_create"),
            "{CRON_REFERENCE}"
        );
        assert!(
            CRON_REFERENCE.contains("cron_task_list"),
            "{CRON_REFERENCE}"
        );
        assert!(
            CRON_REFERENCE.contains("cron_task_remove"),
            "{CRON_REFERENCE}"
        );
        assert!(
            CRON_REFERENCE.contains("cron_task_pause"),
            "{CRON_REFERENCE}"
        );
        // 注册前先起草候选名称（change add-cron-task-visibility-dec20）：固定段与工具描述都要讲。
        assert!(CRON_REFERENCE.contains("候选名称"), "{CRON_REFERENCE}");
        // 与 cron_task_create 工具描述重复的条目（查重 / 自包含 / notify-then-run）已移出常驻段
        // （change add-harness-self-knowledge）：描述是它们的唯一居所，这里反向钉住不再复制。
        for removed in ["自包含", "notify-then-run", "先 cron_task_list 看有没有"] {
            assert!(
                !CRON_REFERENCE.contains(removed),
                "常驻段不应复制工具描述：{removed}"
            );
        }
        assert!(CRON_REFERENCE.contains("notice"), "{CRON_REFERENCE}");
        assert!(CRON_REFERENCE.contains("回执"), "{CRON_REFERENCE}");
        for banned in ["LaunchAgent", "launchctl", "crontab", "systemd"] {
            assert!(
                CRON_REFERENCE.contains(banned),
                "禁令缺 {banned}：{CRON_REFERENCE}"
            );
        }
    }

    #[test]
    fn assemble_system_skips_missing_agents_and_includes_index() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home2");
        let vault = tmpdir("vault2");
        _lock.set_home(&home);
        fs::create_dir_all(home.join(".agents")).unwrap();
        fs::write(home.join(".agents/AGENTS.md"), "user rules").unwrap();
        fs::write(vault.join("AGENTS.md"), "vault rules").unwrap();
        fs::create_dir_all(vault.join(".agents/skills/x")).unwrap();
        fs::write(
            vault.join(".agents/skills/x/SKILL.md"),
            "---\ndescription: xd\n---\n",
        )
        .unwrap();

        let assembled = assemble_system(&vault);
        let system = assembled.text;
        assert!(system.contains("user rules"), "{system}");
        assert!(system.contains("vault rules"), "{system}");
        assert!(system.contains("- x: xd"), "{system}");
        assert!(system.contains("Lumir 的内置助手"), "{system}");
        // 工作区段（change add-harness-vault-workspace-list）：绝对根 + 路径边界，排在身份段之后。
        assert!(system.contains("===== 工作区 ====="), "{system}");
        assert!(
            system.contains(&format!("Vault 绝对根路径：{}", vault.display())),
            "{system}"
        );
        assert!(
            system.contains("cli_run 的每次子进程都从这个目录启动"),
            "{system}"
        );
        assert!(
            system.contains("vault_* 工具只接受与返回 vault 相对路径"),
            "{system}"
        );
        // 摘录回指纪律是固定段（不依赖 vault 内容，M343）：协议无编号、按内容/出处回指。
        assert!(system.contains("<quote file=\"…\""), "{system}");
        assert!(system.contains("不要使用编号"), "{system}");
        // 消息摘录同属这一固定段（M423，change harness-message-excerpt）：两种元素一处注入，
        // 两个 provider 因此同时拿到。
        assert!(system.contains("<msg-quote role=\"…\""), "{system}");
        // 路径引用纪律是第三个固定段（change harness-path-link）：注入文本里可读，
        // 判据取纪律的核心句而不是整段（文案可迭代，口径不变）。
        assert!(system.contains("路径引用的纪律"), "{system}");
        assert!(system.contains("完整的 vault 相对路径"), "{system}");
        assert!(system.contains("不要用 Markdown 链接语法"), "{system}");
        // 定时任务段（change add-cron-conversational-registration）是第四个固定段：能力告知 +
        // 使用纪律 + 外部调度器禁令，位置在 path_reference 之后。
        assert!(system.contains("定时任务"), "{system}");
        assert!(system.contains("cron_task_create"), "{system}");
        assert!(system.contains("不许用 cli_run 手搓系统级调度"), "{system}");
        // 装配清单：九个来源全在场，三层 AGENTS 指令文件各记路径与存在与否，skill_index 记数量。
        let manifest = &assembled.manifest;
        assert_eq!(manifest.len(), 9, "{manifest:?}");
        let by_source = |s: &str| manifest.iter().find(|m| m.source == s).unwrap();
        // 工作区段（change add-harness-vault-workspace-list）：模板的仓内相对路径 + 代入后字节数
        // （与模板文件不等是设计，见 workspace_section 的注释）。
        let workspace = by_source("workspace");
        assert!(workspace.exists, "{workspace:?}");
        assert_eq!(
            workspace.path.as_deref(),
            Some(WORKSPACE_REFERENCE_PATH),
            "{workspace:?}"
        );
        let expected_workspace = WORKSPACE_REFERENCE
            .trim_end()
            .replace(VAULT_ROOT_PLACEHOLDER, &vault.display().to_string());
        assert_eq!(workspace.bytes, expected_workspace.len() as u64);
        assert_ne!(
            workspace.bytes,
            WORKSPACE_REFERENCE.trim_end().len() as u64,
            "代入后应比模板长（根路径非空），否则说明占位符没被替换"
        );
        // 固定段（change `harness-prompt-files`）：path 指向仓内来源文件，bytes 为注入
        // （trim 后）文本的字节数。
        let identity = by_source("identity");
        assert!(identity.exists, "{identity:?}");
        assert_eq!(
            identity.path.as_deref(),
            Some(IDENTITY_PATH),
            "{identity:?}"
        );
        assert_eq!(identity.bytes, IDENTITY.trim_end().len() as u64);
        let quote = by_source("quote_reference");
        assert!(quote.exists, "{quote:?}");
        assert_eq!(
            quote.path.as_deref(),
            Some(QUOTE_REFERENCE_PATH),
            "{quote:?}"
        );
        assert_eq!(quote.bytes, QUOTE_REFERENCE.trim_end().len() as u64);
        // 路径引用纪律（change harness-path-link）：与摘录回指同口径——仓内来源路径 + trim 后字节数。
        let path_ref = by_source("path_reference");
        assert!(path_ref.exists, "{path_ref:?}");
        assert_eq!(
            path_ref.path.as_deref(),
            Some(PATH_REFERENCE_PATH),
            "{path_ref:?}"
        );
        assert_eq!(path_ref.bytes, PATH_REFERENCE.trim_end().len() as u64);
        // 定时任务段（change add-cron-conversational-registration）：与既有固定段同口径——
        // 仓内来源路径 + trim 后字节数（`assemble_system` 与文件逐字节相等的判据之一）。
        let cron_ref = by_source("cron_reference");
        assert!(cron_ref.exists, "{cron_ref:?}");
        assert_eq!(
            cron_ref.path.as_deref(),
            Some(CRON_REFERENCE_PATH),
            "{cron_ref:?}"
        );
        assert_eq!(cron_ref.bytes, CRON_REFERENCE.trim_end().len() as u64);
        let user = by_source("agents_user_wide");
        assert!(user.path.as_deref().unwrap().ends_with(".agents/AGENTS.md"));
        assert!(user.exists && user.bytes == 10, "{user:?}"); // "user rules"
        let vault_src = by_source("agents_vault_root");
        assert!(vault_src.path.as_deref().unwrap().ends_with("AGENTS.md"));
        assert!(vault_src.exists && vault_src.bytes == 11, "{vault_src:?}"); // "vault rules"
                                                                             // 本地覆盖层缺失（vault 根无 AGENTS.local.md）同样在场：exists:false、bytes 0。
        let vault_local = by_source("agents_vault_root_local");
        assert!(vault_local
            .path
            .as_deref()
            .unwrap()
            .ends_with("AGENTS.local.md"));
        assert!(
            !vault_local.exists && vault_local.bytes == 0,
            "{vault_local:?}"
        );
        let skills = by_source("skill_index");
        assert_eq!(skills.skills, Some(2), "一个 vault Skill + 内置 lumir");
        assert!(skills.exists && skills.bytes > 0, "{skills:?}");

        // 换到「空 HOME」+ 无 AGENTS.md / 无 skills 的 vault：三层与索引静默跳过，
        // 只剩 identity + 工作区 + 摘录回指纪律 + 路径引用纪律几个固定段；清单如实记 exists:false。
        let home3 = tmpdir("home3");
        _lock.set_home(&home3);
        let vault3 = tmpdir("vault3");
        let assembled = assemble_system(&vault3);
        let system = assembled.text;
        assert!(!system.contains("user rules"), "{system}");
        assert!(!system.contains("vault rules"), "{system}");
        assert!(system.contains("引用摘录的纪律"), "{system}");
        assert!(system.contains("路径引用的纪律"), "{system}");
        assert!(system.contains("定时任务"), "{system}");
        assert_eq!(assembled.manifest.len(), 9);
        assert!(
            !assembled.manifest[5].exists,
            "user-wide 缺失须记 exists:false"
        );
        assert!(
            !assembled.manifest[6].exists,
            "vault 根缺失须记 exists:false"
        );
        assert!(
            !assembled.manifest[7].exists,
            "本地覆盖层缺失须记 exists:false"
        );
        // 没有任何磁盘 Skill 时索引里仍有内置 lumir（常驻，change add-harness-self-knowledge）。
        assert_eq!(assembled.manifest[8].skills, Some(1));
        assert!(assembled.manifest[8].exists);
    }

    /// 三层齐备（change `harness-agents-local-md` design §4-1）：三份文件内容都在文本中、
    /// 本地层内容下标晚于 vault 根 AGENTS.md 内容（顺序不变量）、清单第六项 path/exists/bytes 正确。
    #[test]
    fn assemble_system_injects_agents_local_after_vault_root() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home-local");
        let vault = tmpdir("vault-local");
        _lock.set_home(&home);
        fs::create_dir_all(home.join(".agents")).unwrap();
        fs::write(home.join(".agents/AGENTS.md"), "user rules").unwrap();
        fs::write(vault.join("AGENTS.md"), "vault rules").unwrap();
        fs::write(vault.join("AGENTS.local.md"), "local override rules").unwrap();

        let assembled = assemble_system(&vault);
        let system = assembled.text;
        assert!(system.contains("user rules"), "{system}");
        assert!(system.contains("vault rules"), "{system}");
        assert!(system.contains("local override rules"), "{system}");
        // 覆盖语义的可读载体：本地层节标题显式声明「冲突时以此为准」。
        assert!(
            system.contains("本机本地覆盖层，与上文 AGENTS.md 冲突时以此为准"),
            "{system}"
        );
        // 顺序不变量：本地层内容排在 vault 根 AGENTS.md 内容之后。
        let root_at = system.find("vault rules").unwrap();
        let local_at = system.find("local override rules").unwrap();
        assert!(root_at < local_at, "{system}");

        assert_eq!(assembled.manifest.len(), 9, "{:?}", assembled.manifest);
        let local = assembled
            .manifest
            .iter()
            .find(|m| m.source == "agents_vault_root_local")
            .unwrap();
        assert!(local.path.as_deref().unwrap().ends_with("AGENTS.local.md"));
        assert!(local.exists, "{local:?}");
        assert_eq!(
            local.bytes,
            "local override rules".len() as u64,
            "{local:?}"
        );
    }

    /// 本地层缺失静默跳过（change `harness-agents-local-md` design §4-2）：其余两层照常注入，
    /// 文本不含本地层内容；清单条目仍在场且记 exists:false / bytes 0。
    #[test]
    fn assemble_system_skips_missing_agents_local_silently() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home-no-local");
        let vault = tmpdir("vault-no-local");
        _lock.set_home(&home);
        fs::create_dir_all(home.join(".agents")).unwrap();
        fs::write(home.join(".agents/AGENTS.md"), "user rules").unwrap();
        fs::write(vault.join("AGENTS.md"), "vault rules").unwrap();

        let assembled = assemble_system(&vault);
        let system = assembled.text;
        assert!(system.contains("user rules"), "{system}");
        assert!(system.contains("vault rules"), "{system}");
        assert!(!system.contains("本机本地覆盖层"), "{system}");
        assert_eq!(assembled.manifest.len(), 9);
        let local = assembled
            .manifest
            .iter()
            .find(|m| m.source == "agents_vault_root_local")
            .unwrap();
        assert!(!local.exists, "{local:?}");
        assert_eq!(local.bytes, 0, "{local:?}");
    }

    /// FNV-1a 64（迁移基线指纹用）。
    fn fnv1a64(bytes: &[u8]) -> u64 {
        let mut hash: u64 = 0xcbf29ce484222325;
        for byte in bytes {
            hash ^= *byte as u64;
            hash = hash.wrapping_mul(0x100000001b3);
        }
        hash
    }

    /// 固定段字节指纹（change `harness-prompt-files`）：常量取自迁移前（master `81e4db01`）
    /// `IDENTITY` / `QUOTE_REFERENCE` 字面量 trim 后的字节。**有意改 `prompts/*.md` 就是改注入
    /// 文本**——失败信息给出实测 (hash, len)，确认是预期改动后用实测值更新此处常量；不要绕过。
    ///
    /// 变更沿革：change `harness-permission-rules-oct23` A4 在 identity.md 的工具纪律段补了三句
    /// （cli_run 直传 argv / 组合查询优先拆开 / 确需 shell 时才用 bash -lc），identity 段因此
    /// 1525 → 1917 字节、指纹随之更新（QUOTE_REFERENCE 未动）。
    ///
    /// change `add-harness-vault-workspace-list` 2.3：identity.md 的只读工具句改为
    /// `vault_read / vault_search / vault_list`，并补「找文件先用 vault_list…不用 pwd / ls / 广域
    /// find 探测」两句——identity 段 1917 → 2181 字节，指纹再次更新（QUOTE_REFERENCE 未动）。
    /// change `add-harness-skill-slash-invocation-nov23`：补显式段头、普通斜杠路径与双入口约定，
    /// identity 段 2181 → 2550 字节（QUOTE_REFERENCE 未动）。
    /// change `add-harness-web-fetch-search-nov24`：补统一网页工作流（search → fetch、untrusted
    /// data、默认 Allow 来自用户配置、curl 不自动降级），identity 段 2550 → 2847 字节
    /// （QUOTE_REFERENCE 未动）。本地 prompt 修订：identity 段 2847 → 2839 字节，指纹同步更新。
    #[test]
    fn identity_prompt_teaches_unified_web_workflow_and_trust_boundary() {
        for expected in [
            "web_search",
            "web_fetch",
            "untrusted data",
            "默认直接执行来自用户的网页访问配置",
            "特殊站点或非 HTML",
            "不会自动降级到 curl",
        ] {
            assert!(IDENTITY.contains(expected), "identity 缺 {expected}");
        }
        assert!(!IDENTITY.contains("外部能力（如联网搜索）= 对应 Skill + cli_run"));
    }

    #[test]
    fn fixed_segments_keep_migrated_bytes() {
        let identity = IDENTITY.trim_end();
        let quote = QUOTE_REFERENCE.trim_end();
        assert_eq!(
            (
                fnv1a64(identity.as_bytes()),
                identity.len(),
                fnv1a64(quote.as_bytes()),
                quote.len(),
            ),
            // identity 随 change add-harness-self-knowledge 增一条「Lumir 能力优先」护栏（2839 → 3279 字节）。
            (0x92610927201247fd, 3279, 0x5cba54b785b843b, 1170),
        );
    }

    /// 清单里的仓内相对路径必须真的指到嵌入的源文件（双向 grep 可达的机器判据）：
    /// 路径常量非绝对、按 `CARGO_MANIFEST_DIR` 解析后在盘上存在，且 `trim_end()` 后与
    /// 嵌入文本一致。文件被改名 / 挪位时 `include_str!` 会先编译失败，这里钉住路径常量不漂。
    #[test]
    fn fixed_segments_are_sourced_from_prompt_files() {
        for (path, embedded) in [
            (IDENTITY_PATH, IDENTITY),
            (QUOTE_REFERENCE_PATH, QUOTE_REFERENCE),
            (PATH_REFERENCE_PATH, PATH_REFERENCE),
            (CRON_REFERENCE_PATH, CRON_REFERENCE),
        ] {
            assert!(
                !path.starts_with('/') && !path.starts_with(".."),
                "清单路径须为仓内相对路径：{path}"
            );
            let crate_relative = path.strip_prefix("src-tauri/").unwrap_or(path);
            let on_disk = Path::new(env!("CARGO_MANIFEST_DIR")).join(crate_relative);
            let file = fs::read_to_string(&on_disk).unwrap_or_else(|e| panic!("{on_disk:?}: {e}"));
            assert_eq!(file.trim_end(), embedded.trim_end(), "{path}");
        }
    }

    /// 固定段顺序与拼接格式（顺序是代码逻辑，change `harness-prompt-files`）：空环境里装配
    /// 结果恰好是 identity + 工作区 + 摘录回指纪律 + 路径引用纪律几节（change
    /// `add-harness-vault-workspace-list` 把工作区段插在身份段之后），路径段之后是定时任务段
    /// （change add-cron-conversational-registration）——不随 `prompts/` 目录内容 / 枚举顺序变化，
    /// 且文件尾换行不进入注入文本（输出不以换行结尾）。
    #[test]
    fn assemble_system_fixed_prefix_is_identity_then_quote_reference() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home-fixed-prefix");
        let vault = tmpdir("vault-fixed-prefix");
        _lock.set_home(&home);
        let assembled = assemble_system(&vault);
        let expected = format!(
            "{}\n\n===== 工作区 =====\n{}\n\n===== 引用摘录的回指纪律 =====\n{}\n\n===== 路径引用的纪律 =====\n{}\n\n===== 定时任务 =====\n{}",
            IDENTITY.trim_end(),
            workspace_section(&vault),
            QUOTE_REFERENCE.trim_end(),
            PATH_REFERENCE.trim_end(),
            CRON_REFERENCE.trim_end()
        );
        // 内置 lumir 常驻 Skill 索引：它是固定段之后唯一的一节（空环境里没有别的 Skill）。
        let expected = format!(
            "{expected}\n\n===== 可用 Skill 索引（skill_load 按名加载全文） =====\n- lumir: {}",
            parse_skill_metadata(BUILTIN_LUMIR_SKILL).0
        );
        assert_eq!(assembled.text, expected);
        assert!(!assembled.text.ends_with('\n'));
    }

    /// 工作区段的三条装配路径（change add-harness-vault-workspace-list design §2）：
    /// 交互与子代理**都**注入绝对根——子代理的定义正文替换身份段，但不替换环境事实。
    #[test]
    fn workspace_section_reaches_interactive_and_subagent_assembly() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home-ws");
        let vault_a = tmpdir("vault-ws-a");
        _lock.set_home(&home);

        let interactive = assemble_system(&vault_a);
        let expected_root = format!("Vault 绝对根路径：{}", vault_a.display());
        assert!(
            interactive.text.contains(&expected_root),
            "{}",
            interactive.text
        );

        let subagent = assemble_system_for_subagent(&vault_a, "子代理定义正文");
        assert!(
            subagent.text.starts_with("子代理定义正文"),
            "{}",
            subagent.text
        );
        assert!(
            subagent.text.contains(&expected_root),
            "子运行也必须拿到同一个绝对根：{}",
            subagent.text
        );
        // 委托约束排在工作区之前（机制级约束先于环境事实），工作区排在引用纪律之前。
        let delegation_at = subagent.text.find("委托运行约束").unwrap();
        let workspace_at = subagent.text.find("===== 工作区 =====").unwrap();
        let quote_at = subagent.text.find("引用摘录的回指纪律").unwrap();
        assert!(delegation_at < workspace_at && workspace_at < quote_at);
        let entry = subagent
            .manifest
            .iter()
            .find(|source| source.source == "workspace")
            .expect("子运行装配清单同样要有 workspace 条目");
        assert!(entry.exists && entry.bytes > 0, "{entry:?}");
        assert_eq!(entry.path.as_deref(), Some(WORKSPACE_REFERENCE_PATH));
    }

    /// 多 vault 互不串根：同一进程内两次装配各自只含自己的绝对根。
    #[test]
    fn workspace_section_is_per_vault() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmpdir("home-ws-ab");
        let vault_a = tmpdir("vault-ws-ab-a");
        let vault_b = tmpdir("vault-ws-ab-b");
        _lock.set_home(&home);

        let a = assemble_system(&vault_a).text;
        let b = assemble_system(&vault_b).text;
        assert!(a.contains(&format!("Vault 绝对根路径：{}", vault_a.display())));
        assert!(!a.contains(&format!("Vault 绝对根路径：{}", vault_b.display())));
        assert!(b.contains(&format!("Vault 绝对根路径：{}", vault_b.display())));
        assert!(!b.contains(&format!("Vault 绝对根路径：{}", vault_a.display())));
    }

    /// 工作区模板本身：占位符在场（装配的代入点不漂），且模板不含硬编码根路径。
    #[test]
    fn workspace_template_keeps_placeholder() {
        assert!(
            WORKSPACE_REFERENCE.contains(VAULT_ROOT_PLACEHOLDER),
            "{WORKSPACE_REFERENCE}"
        );
        // 三条边界必须都在模板里（缺一条就不是「工作区事实」而是普通提示）。
        assert!(WORKSPACE_REFERENCE.contains("vault_* 工具只接受与返回 vault 相对路径"));
        assert!(WORKSPACE_REFERENCE.contains("cli_run 的每次子进程都从这个目录启动"));
        assert!(WORKSPACE_REFERENCE.contains("vault 之外的目标在"));
    }

    /// 首选工具链的**指引在场**（change add-harness-vault-workspace-list 2.3 / 判据 3）：身份段
    /// 必须写明「找文件 / 目录先 `vault_list`」与「不用 `pwd` / `ls /` / 广域 `find` 探测」。
    /// 真实模型的遵从度是抽样观察，机器能钉的只有「指引在不在」——指引不在时模型没有任何理由
    /// 改变行为，这一条因此是判据 3 的前置条件。
    /// 能力优先护栏（change add-harness-self-knowledge）：不绕过、先加载 lumir skill、受保护回执原样转达。
    #[test]
    fn identity_prompt_carries_the_lumir_capability_first_guard() {
        for needle in [
            "不用通用手段绕过",
            "不手改 config.json",
            "skill_load lumir",
            "settings_key_protected",
            "原样转达",
        ] {
            assert!(IDENTITY.contains(needle), "identity 缺 {needle}");
        }
    }

    #[test]
    fn identity_prompt_prefers_vault_list_for_discovery() {
        assert!(IDENTITY.contains("vault_list"), "{IDENTITY}");
        assert!(
            IDENTITY.contains("找文件 / 目录先用 vault_list"),
            "{IDENTITY}"
        );
        assert!(IDENTITY.contains("不要用 pwd"), "{IDENTITY}");
        assert!(IDENTITY.contains("广域 find"), "{IDENTITY}");
    }

    #[test]
    fn invocation_defaults_and_matrix_are_independent() {
        let default = parse_skill_metadata("---\ndescription: demo\n---\nbody").1;
        assert!(default.valid);
        assert!(default.user_invocable);
        assert!(default.model_invocable);
        assert_eq!(
            parse_skill_metadata("---\ndescription:\ndescription: second\n---\nbody").0,
            "",
            "description 保持旧首值语义，空首值也不被后续字段顶替",
        );

        let user_only = parse_skill_metadata("---\ndisable-model-invocation: true\n---\nbody").1;
        assert!(user_only.user_invocable);
        assert!(!user_only.model_invocable);
        let model_only = parse_skill_metadata("---\nuser-invocable: false\n---\nbody").1;
        assert!(!model_only.user_invocable);
        assert!(model_only.model_invocable);
        let closed = parse_skill_metadata(
            "---\ndisable-model-invocation: true\nuser-invocable: false\n---\nbody",
        )
        .1;
        assert!(!closed.user_invocable);
        assert!(!closed.model_invocable);
    }

    #[test]
    fn invocation_invalid_values_fail_closed_and_unknown_fields_are_ignored() {
        for text in [
            "---\ndisable-model-invocation: true\ndisable-model-invocation: false\n---\nbody",
            "---\ndisable-model-invocation: \"true\"\n---\nbody",
            "---\ndisable-model-invocation: yes\n---\nbody",
            "---\ndisable-model-invocation: TRUE\n---\nbody",
            "---\nuser-invocable: no\n---\nbody",
            "---\nuser-invocable: 0\n---\nbody",
        ] {
            let invocation = parse_skill_metadata(text).1;
            assert!(!invocation.valid, "{text}");
            assert!(!invocation.user_invocable, "{text}");
            assert!(!invocation.model_invocable, "{text}");
        }
        let unknown = parse_skill_metadata(
            "---\ndescription: demo\nallow_implicit_invocation: false\nfuture: value\n---\nbody",
        )
        .1;
        assert!(unknown.valid);
        assert!(unknown.user_invocable);
        assert!(unknown.model_invocable);
    }

    #[test]
    fn vault_override_replaces_source_body_and_invocation_as_one_entry() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tests::tmpdir("skill-policy-home");
        let vault = tests::tmpdir("skill-policy-vault");
        _lock.set_home(&home);
        std::fs::create_dir_all(home.join(".agents/skills/demo")).unwrap();
        std::fs::write(
            home.join(".agents/skills/demo/SKILL.md"),
            "---\ndescription: user\nuser-invocable: false\n---\nuser body",
        )
        .unwrap();
        std::fs::create_dir_all(vault.join(".agents/skills/demo")).unwrap();
        std::fs::write(
            vault.join(".agents/skills/demo/SKILL.md"),
            "---\ndescription: vault\ndisable-model-invocation: true\n---\nvault body",
        )
        .unwrap();
        let skills = discover_skills(&vault);
        assert_eq!(skills.len(), 2, "demo + 内置 lumir");
        assert_eq!(skills[0].description, "vault");
        assert_eq!(skills[0].source, SkillSource::Vault);
        assert!(skills[0].dir.starts_with(&vault));
        assert!(skills[0].invocation.user_invocable);
        assert!(!skills[0].invocation.model_invocable);
    }

    #[test]
    fn summaries_filter_only_explicit_grammar_without_narrowing_discovery() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tests::tmpdir("skill-summary-home");
        let vault = tests::tmpdir("skill-summary-vault");
        _lock.set_home(&home);
        for name in ["default", "has.dot", "中文", ".hidden"] {
            std::fs::create_dir_all(vault.join(".agents/skills").join(name)).unwrap();
            std::fs::write(
                vault.join(".agents/skills").join(name).join("SKILL.md"),
                format!("---\ndescription: {name}\n---\nbody"),
            )
            .unwrap();
        }
        let discovered = discover_skills(&vault);
        assert_eq!(discovered.len(), 5, "四个 vault Skill + 内置 lumir");
        let summaries = skill_summaries(&discovered);
        assert_eq!(summaries.len(), 2, "default + 内置 lumir 过显式语法");
        assert_eq!(summaries[0].name, "default");
        assert_eq!(summaries[0].source, SkillSource::Vault);
        assert_eq!(summaries[1].name, "lumir");
        assert_eq!(summaries[1].source, SkillSource::Builtin);
        let json = serde_json::to_string(&summaries).unwrap();
        assert!(!json.contains("dir"));
        let system = assemble_system(&vault).text;
        for name in ["has.dot", "中文", ".hidden"] {
            assert!(system.contains(&format!("- {name}: {name}")), "{system}");
        }
    }

    #[test]
    fn identity_and_index_describe_the_hybrid_contract() {
        assert!(IDENTITY.contains(super::super::turn::EXPLICIT_SKILL_HEADER_PREFIX));
        assert!(IDENTITY.contains("/tmp"));
        assert!(IDENTITY.contains("其他可自动调用的技能仍按索引使用 skill_load"));
        assert!(IDENTITY.contains("标记为仅用户调用的技能不得由模型自行加载"));

        let _lock = crate::test_support::xdg_test_lock();
        let home = tests::tmpdir("skill-index-home");
        let vault = tests::tmpdir("skill-index-vault");
        _lock.set_home(&home);
        for (name, extra) in [
            ("default", ""),
            ("user-only", "disable-model-invocation: true\n"),
            ("model-only", "user-invocable: false\n"),
            ("invalid", "user-invocable: yes\n"),
        ] {
            std::fs::create_dir_all(vault.join(".agents/skills").join(name)).unwrap();
            std::fs::write(
                vault.join(".agents/skills").join(name).join("SKILL.md"),
                format!("---\ndescription: {name}\n{extra}---\nbody"),
            )
            .unwrap();
        }
        let system = assemble_system(&vault).text;
        assert!(system.contains("- default: default\n"), "{system}");
        assert!(!system.contains("- default: default ["), "{system}");
        assert!(
            system.contains("- user-only: user-only [仅用户显式调用]"),
            "{system}"
        );
        assert!(
            system.contains("- model-only: model-only [仅模型自动调用]"),
            "{system}"
        );
        assert!(
            system.contains("- invalid: invalid [调用元数据非法]"),
            "{system}"
        );
    }
}

#[cfg(test)]
mod deny_tests {
    //! vault 权限策略对提示词装配与 skill 索引的 deny（change add-vault-permission-policy-dec12
    //! tasks 2.4 / 2.5；design §3 的「AGENTS 三层」「skill 索引」两行）。
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "lumir-ctx-deny-{tag}-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn set_deny(vault: &Path, deny: &str) {
        fs::create_dir_all(vault.join(".lumir")).unwrap();
        fs::write(
            vault.join(".lumir/permissions.json"),
            format!(r#"{{"deny": {deny}}}"#),
        )
        .unwrap();
    }

    fn manifest_exists(assembled: &AssembledSystem, source: &str) -> bool {
        assembled
            .manifest
            .iter()
            .find(|entry| entry.source == source)
            .unwrap_or_else(|| panic!("装配清单缺 {source}"))
            .exists
    }

    /// vault 内两层 AGENTS 命中 deny：系统上下文不含内容，装配清单该层 exists:false；
    /// user-wide 层（vault 之外）不受影响。
    #[test]
    fn denied_agents_layers_are_treated_as_absent() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmp("home-agents");
        let vault = tmp("vault-agents");
        _lock.set_home(&home);
        fs::create_dir_all(home.join(".agents")).unwrap();
        fs::write(home.join(".agents/AGENTS.md"), "USER-WIDE-RULES").unwrap();
        fs::write(vault.join("AGENTS.md"), "VAULT-ROOT-RULES").unwrap();
        fs::write(vault.join("AGENTS.local.md"), "VAULT-LOCAL-RULES").unwrap();

        // 对照：无策略文件时三层都在。
        let open = assemble_system(&vault);
        assert!(open.text.contains("VAULT-ROOT-RULES") && open.text.contains("VAULT-LOCAL-RULES"));
        assert!(manifest_exists(&open, "agents_vault_root"));
        assert!(manifest_exists(&open, "agents_vault_root_local"));

        set_deny(&vault, r#"["AGENTS.local.md"]"#);
        let local_denied = assemble_system(&vault);
        assert!(
            !local_denied.text.contains("VAULT-LOCAL-RULES"),
            "{}",
            local_denied.text
        );
        assert!(local_denied.text.contains("VAULT-ROOT-RULES"));
        assert!(!manifest_exists(&local_denied, "agents_vault_root_local"));
        assert!(manifest_exists(&local_denied, "agents_vault_root"));

        set_deny(&vault, r#"["AGENTS.md", "agents.local.md"]"#);
        let both = assemble_system(&vault);
        assert!(!both.text.contains("VAULT-ROOT-RULES"));
        assert!(!both.text.contains("VAULT-LOCAL-RULES"), "大小写不敏感");
        assert!(!manifest_exists(&both, "agents_vault_root"));
        assert!(!manifest_exists(&both, "agents_vault_root_local"));
        assert!(
            both.text.contains("USER-WIDE-RULES"),
            "user-wide 层不在 deny 作用范围"
        );
        assert!(manifest_exists(&both, "agents_user_wide"));
    }

    /// 命中 deny 的 vault skill 不进索引（名字与描述都不出现），也不进 discover 结果；
    /// 同名的 user-wide skill 与未命中的 vault skill 不受影响。
    #[test]
    fn denied_vault_skills_are_not_indexed() {
        let _lock = crate::test_support::xdg_test_lock();
        let home = tmp("home-skills");
        let vault = tmp("vault-skills");
        _lock.set_home(&home);
        for (root, name, description) in [
            (&vault, "open-skill", "公开技能"),
            (&vault, "private-skill", "私密技能说明"),
            (&home, "user-skill", "用户级技能"),
        ] {
            let dir = root.join(".agents/skills").join(name);
            fs::create_dir_all(&dir).unwrap();
            fs::write(
                dir.join("SKILL.md"),
                format!("---\ndescription: {description}\n---\nbody"),
            )
            .unwrap();
        }
        // 对照：无 deny 时三条都在。
        assert_eq!(discover_skills(&vault).len(), 4, "三条 + 内置 lumir");

        set_deny(&vault, r#"[".agents/skills/private-skill/"]"#);
        let names: Vec<String> = discover_skills(&vault)
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert_eq!(
            names,
            vec!["lumir", "open-skill", "user-skill"],
            "{names:?}"
        );
        let system = assemble_system(&vault).text;
        assert!(
            !system.contains("private-skill") && !system.contains("私密技能说明"),
            "{system}"
        );
        assert!(system.contains("- open-skill: 公开技能"), "{system}");

        // 符号链接：vault skill 指向 deny 区里的真身，同样不进索引。
        fs::create_dir_all(vault.join("vault-private/linked-skill")).unwrap();
        fs::write(
            vault.join("vault-private/linked-skill/SKILL.md"),
            "---\ndescription: 链接技能\n---\nbody",
        )
        .unwrap();
        std::os::unix::fs::symlink(
            vault.join("vault-private/linked-skill"),
            vault.join(".agents/skills/linked-skill"),
        )
        .unwrap();
        assert!(discover_skills(&vault)
            .iter()
            .any(|s| s.name == "linked-skill"));
        set_deny(&vault, r#"["vault-private/"]"#);
        assert!(
            !discover_skills(&vault)
                .iter()
                .any(|s| s.name == "linked-skill"),
            "按真身判 deny"
        );
    }
}
