//! 工具集（design §4）：**9 件 vault 操作工具 + 1 件编排工具 + 3 件调度工具**——vault_read /
//! vault_search / vault_list / vault_patch / vault_create / vault_move / vault_delete / skill_load /
//! cli_run，
//! 外加 `task`（子代理委派；change add-harness-subagents，ADR 0007 Decision 7 的「编排工具」一类）
//! 与 `cron_task_create` / `cron_task_list` / `cron_task_remove`（change
//! add-cron-conversational-registration，ADR 0007 Decision 7 的「调度工具」一类）。
//! `task` 不在 [`TOOL_NAMES`] 里：它不是 vault 操作、不走 `execute` 的 vault 工具注册表，也
//! 不受「写且需防护」判据约束。清单外扩张须经 Alex 裁决（ADR 0007）；本次扩张（vault_move /
//! vault_delete）即 change add-harness-permission-modes 的 Alex 节点 1 裁决。
//!
//! 三件调度工具另立 [`CRON_TOOL_NAMES`]，且**只在交互发送路径注册**（`run::SessionContext` 在
//! `tool_policy = None` 时追加、经 [`ToolContext::cron`] 执行）：无人值守运行与子运行天然看不见
//! 它们——「定时运行不能给自己排新任务、子代理不能排任务」由既有机制表达，不是新增开关。
//!
//! 执行层抽象（ADR 0007 Decision 3 留口）：「工具名 + JSON 参数 → JSON 结果」注册表——
//! [`execute`] 就是这个形状的唯一入口，未来 headless CLI 后端翻译成同一中间表示即可。
//!
//! 结果信封：成功 `{"ok": true, …}`；失败 `{"ok": false, "code": "…", "message": "…"}`
//! （失败**带原因回送模型**，模型据错误信息调整后重试——design §4 错误口径）。
//! 截断一律显式标 `"truncated": true`，MUST NOT 静默截断。
//!
//! cli_run 的 `purpose`（用途说明，change add-harness-permission-modes，design §3.4）是
//! schema 必填字段：模型发起调用时用一句人话自述这条命令干什么，批准卡在命令上方展示它。
//! 它是**阅读辅助、不是安全判据**——权限判定的每一层只看 argv 本身（`permissions.rs`）。
//!
//! cli_run 子进程的 PATH（change harness-cli-login-shell-path）：会话内首次调用时经用户登录
//! shell 解析一份完整 PATH、缓存并注入子进程，让裸命令（如装在 `~/.local/bin` 的 CLI）无需
//! `zsh -lc` 包裹即可被找到；解析失败回退继承 app 的 PATH。它只影响「能否找到命令」，
//! MUST NOT 影响「命令是否被放行」——权限判定照旧只看 argv（`permissions.rs`）。
//!
//! cli_run 子进程的工作目录（change add-harness-vault-workspace-list）：每次 spawn 单独设
//! `current_dir` 为当前 vault 并同步 `PWD`，不改主进程 cwd、不提供模型可填的 `cwd` 参数。
//!
//! cli_run 的超时（change fix-cli-run-timeout-whole-call-dec08）：60 秒是**整次调用**的截止时间，
//! 同时约束「直接子进程退出」与「两条输出管道读到 EOF」；子进程自成进程组（unix），超时对整组
//! `killpg`，读线程只经通道回传、主路径从不 join——握着管道的后台孙进程拖不住调用。
//!
//! cli_run 的停止（change fix-cli-run-stop-dec09）：`aborted()` 翻真时与超时共用同一条清理路径——
//! 立即对整组 `killpg` 并回收，回送 `turn_aborted`，而不是等满 60 秒超时。轮询节奏与超时循环同
//! 一个 20ms 主循环。

use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;

use serde::Deserialize;

use crate::cron;
use crate::fs_io::{self, IgnorePolicy, PatchEdit};
use crate::logging;

use super::agents::AgentCatalog;
use super::context::SkillEntry;
use super::diff;
/// 工具执行上下文（vault 作用域 + 会话建立时快照的 Skill 清单 + 调度工具端口）。
pub struct ToolContext<'a> {
    pub root: &'a Path,
    pub policy: &'a IgnorePolicy,
    pub skills: &'a [SkillEntry],
    /// 调度工具端口（change add-cron-conversational-registration）：**只有交互发送路径**注入
    /// （`SessionContext::cron_port` 在交接契约槽位返回 `None`）。`None` 时三件调度工具对这个
    /// 运行而言就是清单外的工具名——可见面与可执行面由同一个判据控制。
    pub cron: Option<&'a dyn cron::CronPort>,
    /// 落地位置回报端口（change add-cron-run-landing-dec22）：**只有 cron 运行**注入（含无人值守）。
    /// None 时该工具名对本次运行就是清单外的工具（回执 tool_unknown）——可见面与可执行面
    /// 由同一个判据控制（与 Self::cron 同口径）。
    pub landing: Option<&'a dyn cron::LandingPort>,
    pub web: Option<&'a dyn super::web::WebToolPort>,
    pub web_access: super::web::config::WebAccessConfig,
    pub web_abort: std::sync::Arc<dyn Fn() -> bool + Send + Sync>,
    /// 策略工具 `permissions_update` 是否对本次运行存在（change add-vault-permission-policy-dec12
    /// design §5.3）：**只有交互发送路径**为 true（[`super::run::RunContext::policy_tool_enabled`]）；
    /// cron 交接与子运行恒 false，那时同名调用是清单外的工具名。可见面（定义）与可执行面共用这一个判据。
    pub policy_tool: bool,
    /// 本会话的读账本（change harness-multisession-dec16 design D6）：路径 → 最近一次读到时的
    /// 内容 hash（`fs_io::file_revision` 的 SHA-256）。`vault_read` 成功时登记，`vault_patch`
    /// 落盘前比对：不一致 = 文件在读后被别人改过，拒绝写入并要求重读 + 重新审批。
    /// `None`（单测 / 子运行）= 不做读时比对，回落批准窗 CAS。
    pub reads: Option<ReadLedger>,
}

/// 会话级读账本（见 [`ToolContext::reads`]）。`Arc` 因为账本随会话存亡、工具执行借它。
pub type ReadLedger = std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, String>>>;

/// 账本键：**解析后的规范化 vault 内绝对路径**（[`fs_io::resolve_in_vault_for_agent`] 的返回值）。
///
/// MUST NOT 在这里另写一份路径规范化（REVIEW.md「同一语义两处真源」条）：键由既有的解析真源给出，
/// 因此同一个文件的不同写法（`notes//a.md` / `notes/./a.md` / `notes/a.md`，以及大小写不敏感文件系统上
/// 的 `Notes/A.md`）落到同一个键。旧实现只去掉前导 `./`，换写法即查不到账本，allow 档于是回落
/// 「执行时刻当前值」，本会话读后被外部改写的冲突信号丢失（探针
/// `.local/probes/cross-vault-dec23/out/p1.txt` E6：三种写法 patch 均返回 ok）。
///
/// 调用方 MUST 传 [`fs_io::resolve_in_vault_for_agent`] 的返回值（`vault_read` 的 deny 闸与
/// `vault_patch` 的 [`gate_existing_target`] 已经解析过一次，不重复解析）。
fn ledger_key(resolved: &Path) -> String {
    resolved.display().to_string()
}

/// hash 的展示形态（`3f2a…91c`）：错误信息与冲突块用，完整值不外露。
pub fn short_hash(hash: &str) -> String {
    if hash.len() <= 8 {
        return hash.to_string();
    }
    format!("{}…{}", &hash[..4], &hash[hash.len() - 3..])
}

/// 批准预览（ask 档 approval_request 事件的载荷来源）。
pub struct ApprovalPreview {
    /// 写工具的 unified diff（vault_patch / vault_create）。
    pub diff: Option<String>,
    /// CLI 的完整 argv（cli_run）；vault_move / vault_delete 的路径清单
    /// （vault_move = `[源, 目标]`，vault_delete = `[路径]`）——design §5.1 的
    /// 「源 → 目标路径对」/「路径 + 移入废纸篓可恢复」在批准卡上的呈现由面板侧负责。
    pub argv: Option<Vec<String>>,
    /// vault_patch 的预览基准 revision（批准执行时作 expected_revision 走 CAS——
    /// 批准窗内文件被改即 document_conflict，落盘不与已批准 diff 分叉）。
    pub revision: Option<String>,
    /// cli_run 的用途说明（design §3.4）：批准卡在命令上方展示它（命令原文仍完整可见）。
    /// 事件层的载荷键名即 `purpose`（turn.rs 注入），前端有则显示、无则回落现状。
    pub purpose: Option<String>,
    /// 定时任务预览（cron_task_create / cron_task_remove，change
    /// add-cron-conversational-registration design §6.3）：五要素的待批准快照。
    /// 事件载荷键 `cron_task`；`prompt` 全文只出现在这里（不进诊断日志）。
    pub cron_task: Option<serde_json::Value>,
    pub web: Option<super::web::output::WebApprovalPayload>,
    /// 策略变更预览（`permissions_update`，change add-vault-permission-policy-dec12 design §5.2）：
    /// 逐条的「变更 + 效果（匹配文件数）」快照。事件载荷键 `policy_change` 与快照同源同形。
    pub policy_change: Option<serde_json::Value>,
}

impl ApprovalPreview {
    fn empty() -> Self {
        Self {
            diff: None,
            argv: None,
            revision: None,
            purpose: None,
            cron_task: None,
            web: None,
            policy_change: None,
        }
    }
}

/// 工具结果（信封见模块文档）。
#[derive(Debug)]
pub struct ToolOutput {
    pub value: serde_json::Value,
}

impl ToolOutput {
    pub fn ok(value: serde_json::Value) -> Self {
        let mut value = value;
        value["ok"] = serde_json::json!(true);
        Self { value }
    }

    pub fn err(code: &str, message: impl Into<String>) -> Self {
        Self {
            value: serde_json::json!({
                "ok": false,
                "code": code,
                "message": message.into(),
            }),
        }
    }

    pub fn from_command_error(e: &crate::commands::CommandError) -> Self {
        Self::err(&e.code, e.message.clone())
    }

    pub fn succeeded(&self) -> bool {
        self.value.get("ok").and_then(|v| v.as_bool()) == Some(true)
    }
}

/// 9 个 vault 操作工具的名字表（恰好清单；execute 的 match 以此为准）。
/// `vault_list` 自 change `add-harness-vault-workspace-list` 起入册（ADR 0007 Decision 7 第三次
/// 修订）：目录 / 路径发现是核心任务链的入口，不是「读操作所以不建工具」的收窄面。
pub const TOOL_NAMES: [&str; 9] = [
    "vault_read",
    "vault_search",
    "vault_list",
    "vault_patch",
    "vault_create",
    "vault_move",
    "vault_delete",
    "skill_load",
    "cli_run",
];

/// 落地位置回报工具的名字（change add-cron-run-landing-dec22）：**不在** TOOL_NAMES——
/// TOOL_NAMES 同时是子运行定义白名单的界（agents.rs 按它校验子代理声明），加进去会让子运行
/// 也拿到它。cron 交接白名单显式拼「9 件 vault 工具 + 本工具」共 10 件（见 cron::handoff）。
pub const LANDING_TOOL_NAME: &str = "run_report_landing";

/// 3 件调度工具的名字表（change add-cron-conversational-registration design §2.1）：**只在交互
/// 发送路径注册**（`run::SessionContext::tool_definitions`）。`TOOL_NAMES` 保持 9 件不变——cron
/// 交接的工具白名单与子运行定义白名单都以它为界，三件调度工具因此拿不到无人值守运行与子运行。
pub const CRON_TOOL_NAMES: [&str; 5] = [
    "cron_task_create",
    "cron_task_list",
    "cron_task_remove",
    "cron_task_confirm_script",
    "cron_task_pause",
];

pub const PLAN_TOOL_NAME: &str = super::plan::PLAN_TOOL_NAME;

/// 策略工具的名字（ADR 0007 Decision 7 第四类「策略工具」，首件）：**只在交互发送路径注册**
/// （[`policy_definitions`]、[`ToolContext::policy_tool`]）。不在 [`TOOL_NAMES`]：9 件清单是 cron
/// 交接与子运行白名单的界，它因此天然拿不到本工具。
pub const POLICY_TOOL_NAME: &str = "permissions_update";

/// 设置工具的名字（change add-harness-self-knowledge design §2）：与 [`POLICY_TOOL_NAME`] 同一类——
/// **只在交互发送路径注册**（[`settings_definitions`]、[`ToolContext::policy_tool`] 同一个判据），
/// 不在 [`TOOL_NAMES`]，cron 交接与子运行因此天然拿不到。
pub const SETTINGS_READ_TOOL_NAME: &str = "settings_read";
pub const SETTINGS_UPDATE_TOOL_NAME: &str = "settings_update";
pub const SETTINGS_TOOL_NAMES: [&str; 2] = [SETTINGS_READ_TOOL_NAME, SETTINGS_UPDATE_TOOL_NAME];

/// 设置工具的定义。
pub fn settings_definitions() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "name": SETTINGS_READ_TOOL_NAME,
            "description": "读取 Lumir 的用户配置（config.json）：每个键返回 effective（实际生效值）、file（文件里写的值，缺席为 null）、applies（immediate 立即生效 / restart 需重启）。不传 keys 列出全部可读键。密钥只回末 4 位。键的含义与取值范围先 skill_load lumir 查「配置键表」。",
            "parameters": {
                "type": "object",
                "properties": {
                    "keys": {"type": "array", "items": {"type": "string"}, "description": "点分键，例如 editor.font_size；缺省 = 全部可读键"}
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": SETTINGS_UPDATE_TOOL_NAME,
            "description": "修改 Lumir 的用户配置（config.json）：这是你改配置的唯一途径，不要手改配置文件。changes 里每项 {key, value}（value 为 JSON 值；reset: true 表示删键恢复默认）。只开放白名单内的键（editor.* / ui.* / vault.ignore / vault.rule_files / keys / log.level / 命名与子代理预算 / 网页访问开关与后端 / provider 的生效模型），其余键与受保护键整笔拒绝。命中 settings_key_protected 时，回执里的 reason 与 manual_entry 必须原样转达给用户，不得改用手编文件绕过。每次调用都会弹批准卡逐条展示「键：旧值 → 新值」，用户可拒绝；回执写明各键生效时机（restart = 需重启）。只在用户明确要求改配置时调用，并在 reason 里说明理由。",
            "parameters": {
                "type": "object",
                "properties": {
                    "changes": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "key": {"type": "string", "description": "点分键，例如 editor.font_size、keys.Cmd-s、harness.providers.kimi.model"},
                                "value": {"description": "新值（JSON 类型须符合该键的取值范围）"},
                                "reset": {"type": "boolean", "description": "true = 删除该键、恢复默认（与 value 二选一）"}
                            },
                            "required": ["key"]
                        }
                    },
                    "reason": {"type": "string", "description": "用一句话说明为什么要改（用户在批准卡上会看到）"}
                },
                "required": ["changes", "reason"]
            }
        }),
    ]
}

/// 策略工具的定义（change add-vault-permission-policy-dec12 design §5.1）。
pub fn policy_definitions() -> Vec<serde_json::Value> {
    vec![serde_json::json!({
        "type": "function",
        "name": POLICY_TOOL_NAME,
        "description": "修改当前 vault 的权限策略文件（.lumir/permissions.json）：add_deny 新增、remove_deny 移除「对你不可见的路径」（相对 vault 根的路径或 glob，* 段内通配、** 跨段，以 / 结尾只匹配目录）。命中 deny 的路径你读不到、列不出、搜不到（deny 只保护该路径本身：已进 git 历史、备份或同步盘的副本仍可读，用户要藏的文件如果已入 git，请提醒用户另行处理）。这是你改策略的唯一途径（用 vault_patch 等写工具改该文件会被拒绝）；每次调用都会弹出批准卡让用户逐条确认，用户可以拒绝。add_grant / remove_grant 增删授权：access 为 read 时让你的 cli_run 命令能读 vault 之外的某个绝对路径，为 write 时还能写它（其他已登记的 vault 默认互相不可见，授权后可读，但该 vault 自己的 deny 与 .lumir 只读仍然生效）。set_tier 切换审批档位（review 审查代批 / ask 逐个问我 / full 完全放开，切到 full 时批准卡会附警示）；set_sandbox 切换沙箱级别（strict / permissive；off 只能由用户在界面上直接操作，本工具拒绝）。add_command / remove_command 增删命令规则：pattern 是命令前缀（星号前是空格时，无参数形态同样命中，如 git push *），decision 为 forbid（直接拒绝）/ review（按越界动作处理）/ allow（免掉默认必审清单里的条目）。只在用户明确提出要调整可见范围、授权访问、档位或命令规则时调用，并在 reason 里说明理由。",
        "parameters": {
            "type": "object",
            "properties": {
                "add_deny": {"type": "array", "items": {"type": "string"}, "description": "要新增的 deny 模式，例如 finance/ 或 **/*.secret.md"},
                "remove_deny": {"type": "array", "items": {"type": "string"}, "description": "要移除的 deny 模式（必须与现行列表里的原文一致）"},
                "add_grant": {"type": "array", "items": {"type": "object", "properties": {"path": {"type": "string", "description": "vault 外的绝对路径（不含 ..）"}, "access": {"type": "string", "enum": ["read", "write"]}}, "required": ["path", "access"]}, "description": "要新增的授权，例如 [{\"path\": \"/Users/me/code/app\", \"access\": \"read\"}]"},
                "remove_grant": {"type": "array", "items": {"type": "object", "properties": {"path": {"type": "string"}, "access": {"type": "string", "enum": ["read", "write"]}}, "required": ["path", "access"]}, "description": "要移除的授权（path 必须与现行 grants 里的一致）"},
                "set_tier": {"type": "string", "enum": ["review", "ask", "full"], "description": "切换审批档位"},
                "set_sandbox": {"type": "string", "enum": ["strict", "permissive"], "description": "切换沙箱级别（不接受 off）"},
                "add_command": {"type": "array", "items": {"type": "object", "properties": {"pattern": {"type": "string", "description": "命令前缀，例如 git push *"}, "decision": {"type": "string", "enum": ["forbid", "review", "allow"]}}, "required": ["pattern", "decision"]}, "description": "要新增的命令规则"},
                "remove_command": {"type": "array", "items": {"type": "string"}, "description": "要移除的命令规则（pattern 必须与现行 commands 里的一致）"},
                "reason": {"type": "string", "description": "用一句话说明为什么要改（用户在批准卡上会看到）"}
            },
            "required": ["reason"]
        }
    })]
}

/// Responses API function tools 定义（`type: "function"`，JSON Schema parameters）。
/// deepseek 兼容表：`function` 类型支持，其余 type 被忽略——只发这一种。
pub fn definitions() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "name": "vault_read",
            "description": "读取 vault 内文本文件。offset/limit 为 1 -based 行号窗口（可翻页读大文件）。content 每行行首带「文件行号→」前缀（如 ` 9→`、`10→`），引用位置时直接取这个行号；该前缀不属于文件内容。",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "vault 相对路径"},
                    "offset": {"type": "integer", "description": "起始行（1-based）"},
                    "limit": {"type": "integer", "description": "最多读取行数"}
                },
                "required": ["path"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "vault_search",
            "description": "在 vault 内做大小写不敏感子串搜索（query 不是正则）。尊重忽略规则表；只搜可见文本文件。",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string"},
                    "path_glob": {"type": "string", "description": "可选路径过滤，* 匹配任意字符（含 /），? 匹配单个字符"}
                },
                "required": ["query"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "vault_list",
            "description": "列出 vault 内目录内容（目录 / 路径发现）。默认只列一层；recursive 才下钻。返回 path 与 kind=file|directory，按 path 升序分页（limit / cursor / truncated / next_cursor）。可见性与文件树同源：hidden 条目不出现、lazy 子树只出一行不展开（0 条既可能是空目录，也可能是被忽略规则过滤）。不返回正文，也不返回大小、修改时间、权限；需要这些元数据、隐藏项、多目标路径或 vault 外路径时用 cli_run。",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "vault 相对目录，缺省 vault 根"},
                    "recursive": {"type": "boolean", "description": "true = 递归下钻；缺省只列一层"},
                    "path_glob": {"type": "string", "description": "可选路径过滤，* 匹配任意字符（含 /），? 匹配单个字符"},
                    "limit": {"type": "integer", "description": "本页最多条数（缺省 200，上限 1000；小于 1 按 1）"},
                    "cursor": {"type": "string", "description": "上一页返回的 next_cursor"}
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "vault_patch",
            "description": "对既有文档做局部替换：每个 old_string 必须恰好命中一次（0 次或多次都会报错，按报错重试）。old_string 不得包含 vault_read 输出的「行号→」前缀，它不属于文件内容。工具集中不存在整文件写。",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "edits": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "old_string": {"type": "string"},
                                "new_string": {"type": "string"}
                            },
                            "required": ["old_string", "new_string"]
                        }
                    }
                },
                "required": ["path", "edits"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "vault_create",
            "description": "新建文档（不会覆盖同名文件；父目录不存在时会自动建出）。",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "content": {"type": "string"}
                },
                "required": ["path", "content"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "vault_move",
            "description": "移动 / 重命名 vault 内条目（可跨目录；不会覆盖既有条目；目标父目录必须已存在）。",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "vault 相对路径（源）"},
                    "new_path": {"type": "string", "description": "vault 相对路径（目标，含新末段名）"}
                },
                "required": ["path", "new_path"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "vault_delete",
            "description": "删除 vault 内条目：移入系统废纸篓（可经 Finder 恢复），不提供永久删除。属越界动作：按当前档位由审查模型判断、先问用户或直接执行。被审查拒绝后不要换手法达成同一结果；用户明确要求时才带 ask_user 重新发起。",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "vault 相对路径"},
                    "ask_user": {"type": "boolean", "description": "true = 直接交给用户批准（跳过审查模型）。仅在审查被拒后用户明确要求执行、或你需要用户亲自确认时使用"}
                },
                "required": ["path"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "skill_load",
            "description": "按名加载 Skill 全文（默认 SKILL.md；file 限定在该 Skill 目录内）。回执带 base（相对路径的基准）与 resources（该 Skill 目录里可读的其它文件，用 file 参数按相对路径读取）。",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "file": {"type": "string", "description": "Skill 目录内的相对文件，默认 SKILL.md"}
                },
                "required": ["name"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "cli_run",
            "description": "在沙箱里执行命令行工具（argv 直传，无 shell 展开）。默认 60 秒超时，输出截断会标注。沙箱内的命令直接执行；命中必审规则（如 git push、rm、向远端写数据的 curl）的命令是越界动作，按当前档位由审查模型判断、先问用户或直接执行。写 vault 内路径会被闸门改道到 vault 工具（vault_patch / vault_create / vault_move / vault_delete），不要用 cli_run 写 vault。严格沙箱下只能写 vault、已授权路径和临时目录（.git 与 .lumir 只读）；确需写到别处（或提交 git）时带 escalate 申请，它按越界动作处理，只对这一次调用有效。被审查拒绝后不要换手法达成同一结果。严格沙箱下 ps / pgrep 只能看到沙箱内的进程。",
            "parameters": {
                "type": "object",
                "properties": {
                    "command": {"type": "string"},
                    "args": {"type": "array", "items": {"type": "string"}},
                    "purpose": {"type": "string", "description": "一句人话说明这条命令是干什么的（用户批准时先看它，再核对命令原文）"},
                    "escalate": {
                        "type": "object",
                        "description": "仅严格沙箱级别有效：申请本次调用额外可写的路径（只放宽写，不放宽读，不能涉及 deny 路径与 .lumir）",
                        "properties": {
                            "write_paths": {"type": "array", "items": {"type": "string"}, "description": "额外可写的绝对路径（目录按子树）"},
                            "justification": {"type": "string", "description": "为什么需要写这些路径"}
                        },
                        "required": ["write_paths", "justification"]
                    },
                    "ask_user": {"type": "boolean", "description": "true = 直接交给用户批准（跳过审查模型）。仅在审查被拒后用户明确要求执行、或你需要用户亲自确认时使用"}
                },
                "required": ["command", "purpose"]
            }
        }),
    ]
}

/// 四件调度工具的定义（change add-cron-conversational-registration design §2.3 +
/// add-cron-task-visibility-dec20）。
///
/// 参数与 `[cron].tasks` 的字段一一对应：`create` 取 `id` / `name` / `at` / `prompt`（必填）与
/// `days` / `vault` / `delivery` / `session` / `model`（可选，缺省同配置口径）；`list` 无参；
/// `remove` 取 `id`；`pause` 取 `id` 与 `paused`。`prompt` 的「自包含」无法机器判定，写在
/// description 里、归抽样观察。
pub fn cron_definitions() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "name": "cron_task_create",
            "description": "在 Lumir 里注册一条定时任务（只在 Lumir 运行时触发；不要另建系统级调度）。调用前先起草 2–3 个候选名称交给用户选择（或由用户自拟），用选定的那个作为 name；name 是通知标题，要让人第一眼看懂是什么事，不得含 vault 绝对路径。prompt 必须自包含：到点运行时是一个新会话，看不到当前这段对话。缺省触达策略 notify-then-run（到点只通知，用户点击才运行）。「每小时 / 每隔几小时」用 every_hours 表达（at 决定相位与分钟对齐，缺省每日一次）。注册前先 cron_task_list 查重；改任务 = cron_task_remove + cron_task_create。任务的目标 vault 从未在 Lumir 里打开过（注册表里没有它的稳定 id）时任务不会运行，让用户先打开一次该 vault。",
            "parameters": {
                "type": "object",
                "properties": {
                    "id": {"type": "string", "description": "任务身份：非空、不含空白、不得与既有任务重名"},
                    "name": {"type": "string", "description": "给人看的名称：通知标题与列表标题，trim 后非空、不含换行、不超过 40 个字符"},
                    "at": {"type": "string", "description": "本地时间 HH:MM（00:00–23:59）"},
                    "prompt": {"type": "string", "description": "自包含的自然语言载荷：做什么、在哪个目录、产出放哪、不要做什么"},
                    "days": {"type": "array", "items": {"type": "string"}, "description": "可选，mon/tue/wed/thu/fri/sat/sun 的非空子集；缺省全周"},
                    "every_hours": {"type": "integer", "description": "可选，整数 1–23：以 at 为相位、每隔 N 小时触发一次（跨日连续）；缺省每日一次"},
                    "vault": {"type": "string", "description": "可选，目标 vault 的绝对路径；缺省当前 vault"},
                    "delivery": {"type": "string", "description": "可选：notify-then-run（缺省）/ run-then-notify / silent-run"},
                    "session": {"type": "string", "description": "可选：new（缺省）/ dedicated（每任务一个专用会话，后续触发续写）"},
                    "model": {"type": "string", "description": "可选，运行期模型 id 覆盖"},
                    "executor": {"type": "string", "description": "可选：agent（缺省，到点跑模型）/ script（到点直接运行脚本，不调模型）。script 时 prompt 不必填，script / script_body / write_dirs / net_hosts 必填"},
                    "script": {"type": "string", "description": "executor=script：脚本文件名（扁平，放在 .lumir/scripts/ 下，不以 . 开头、无空白与路径分隔符、最多 128 字节）"},
                    "script_body": {"type": "string", "description": "executor=script：脚本全文（最大 256 KiB）。必须自包含；批准卡会折叠展示全文供人审阅"},
                    "interpreter": {"type": "string", "description": "executor=script：bash（缺省）/ sh / zsh / python3 / node"},
                    "script_args": {"type": "array", "items": {"type": "string"}, "description": "executor=script：传给脚本的参数"},
                    "timeout": {"type": "integer", "description": "executor=script：整次运行的秒数上限，1–1800，缺省 60"},
                    "write_dirs": {"type": "array", "items": {"type": "string"}, "description": "executor=script 必填：脚本可写的目录（目标 vault 内的相对路径；空数组 = 不写任何文件）。批准的是这份能力清单，运行时由沙箱强制"},
                    "net_hosts": {"type": "array", "items": {"type": "string"}, "description": "executor=script 必填：网络用途声明。空数组 = 完全离线；非空 = 脚本可主动访问任意主机（只是用途声明，不是白名单，也不据主机名加权），批准卡会醒目提示外发风险"},
                    "explanation": {"type": "string", "description": "executor=script：给人看的脚本说明（做什么、读写什么、为什么要联网），批准卡会标注「仅供理解，不是保证」"}
                },
                "required": ["id", "name", "at"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "cron_task_list",
            "description": "列出本机已注册的定时任务：每项含 name、paused、at、days、every_hours（缺省每日一次）、最近一次触发时刻（last_fired）、最近一次运行与今日 token 用量（today_tokens，无模型调用时为空）。只读，不修改任何文件。",
            "parameters": {"type": "object", "properties": {}}
        }),
        serde_json::json!({
            "type": "function",
            "name": "cron_task_remove",
            "description": "删除一条定时任务：删除后不再触发。id 不存在时返回错误。",
            "parameters": {
                "type": "object",
                "properties": {
                    "id": {"type": "string", "description": "任务身份"}
                },
                "required": ["id"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "cron_task_confirm_script",
            "description": "重新确认一条脚本任务：脚本被改动（指纹不符）、或要换正文 / 能力清单时使用。可带新的 script_body、write_dirs、net_hosts 与说明 explanation，不带则按盘上当前脚本重新确认；只更新脚本、指纹与能力清单，不改其他字段。需要用户在批准卡上确认；能力扩大（新增可写目录、离线变联网）时批准的是新增的能力。",
            "parameters": {
                "type": "object",
                "properties": {
                    "id": {"type": "string", "description": "脚本任务的 id"},
                    "script_body": {"type": "string", "description": "可选，新的脚本全文"},
                    "write_dirs": {"type": "array", "items": {"type": "string"}, "description": "可选，新的可写目录清单（vault 相对路径）"},
                    "net_hosts": {"type": "array", "items": {"type": "string"}, "description": "可选，新的网络用途声明（空 = 离线；非空 = 不受限出站）"},
                    "explanation": {"type": "string", "description": "可选，给人看的说明"}
                },
                "required": ["id"]
            }
        }),
        serde_json::json!({
            "type": "function",
            "name": "cron_task_pause",
            "description": "暂停 / 恢复一条定时任务：paused=true 暂停（到点不再派发），paused=false 恢复。恢复时若已有应触发时刻过点，已过时刻不补发（下一个应触发时刻照常）。id 不存在时返回错误。",
            "parameters": {
                "type": "object",
                "properties": {
                    "id": {"type": "string", "description": "任务身份"},
                    "paused": {"type": "boolean", "description": "true = 暂停；false = 恢复"}
                },
                "required": ["id", "paused"]
            }
        }),
    ]
}

/// 落地位置回报工具的定义（change add-cron-run-landing-dec22）：**只在 cron 交接白名单里注册**
/// （不进 `definitions_with_subagents` 的交互注册表，交互会话与子运行因此拿不到它）。
///
/// 参数只有 `path` / `heading` / `line`——MUST NOT 接受执行者提供的文件指纹、绝对路径或
/// vault 根；`revision` 由应用在回报时读文件计算。描述写明调用时机（一次运行做完了、结果落在
/// 某个文件的某个位置时调用）与「它不会自己打开文件」。
pub fn landing_definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "name": LANDING_TOOL_NAME,
        "description": "回报本次运行的结果落在哪个文件、哪个位置：用户点击通知后 Lumir 会打开并定位到那里。只有在这次运行已经做完、结果已经写进某个文件时调用；它不会自己打开文件，也不会现在移动任何窗口。path 是目标 vault 内的相对路径（不是绝对路径）；heading 是文件里某一段标题的原文（可选，用于行号漂移后按标题重新定位）；line 是 1-based 行号（可选）。文件指纹由 Lumir 自己读取，不要提供。",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "结果所在文件的 vault 相对路径"},
                "heading": {"type": "string", "description": "可选：文件里某段标题的原文（精确匹配、区分大小写）"},
                "line": {"type": "integer", "minimum": 1, "description": "可选：1-based 行号"}
            },
            "required": ["path"]
        }
    })
}

/// `task` 描述的第一段（能力说明）：沿用 change add-harness-subagents 的现文，语义 MUST NOT 变更
/// （change add-proactive-subagent-delegation「委派的触发时机」条）。
pub const TASK_CAPABILITY_SUMMARY: &str = "把任务委派给一个子代理：子代理有独立上下文，只把摘要返回；不能再次委派；需要批准的调用会弹给用户。";

/// `task` 描述的第二段（委派策略段）：**代码内单一常量**，逐字取 change
/// add-proactive-subagent-delegation design §3.1 的段二（design 里用 Markdown 加粗标记的四条判据
/// 标签，在这里以纯文本落字——工具描述不渲染 Markdown，加粗标记只会变成字面字符）。
///
/// 四条判据的**固定标签**（「匹配就委派」「无匹配就自己做」「按总成本权衡」「独立才并行」）与固定
/// 锚点句「简单任务也可以派」是跨制品逐字锚点：spec 增量、单测断言（本文件 `mod tests`）与
/// `docs/specs/subagent-definitions.md` 的抄录同批引用，改文案须同批改三处。
///
/// 策略是**给模型的判断指引**，不是机制路由表：系统不解析它、不据它分支、不按它校验调用。机制层
/// 硬约束只有权限 / 预算 / 深度 / 能力四类；委派时机不在其中——机制 MUST NOT 以任务大小 / 形状 /
/// 内容为由拒绝或强制一次委派。
pub const TASK_DELEGATION_POLICY: &str = concat!(
    "委派时机（按这四条判断要不要调用本工具）：\n",
    "- 匹配就委派：清单里有 description 与能力都对得上的专用子代理时，直接派给它，不必等用户点名；",
    "没有专用、但有通用的 general 且任务在它的能力范围内时，派 general——专用优先，",
    "general 是次选，不是默认选择。多文件调研第一步就调用 task 交给对得上的子代理，",
    "不要先做 vault_list / vault_read。\n",
    "- 无匹配就自己做：专用子代理与 general 都对不上时（整件事、以及能从它拆出来的子任务都算），",
    "自己做，不要调用本工具——不要拿能力不够的子代理硬扛整件事，系统也不会替你改派。反过来，",
    "如果能拆出一个 description 与能力都对得上、本身有独立价值的子任务，就只把那段交给它、",
    "剩下的自己做：例如多份笔记的只读对照交给只读子代理，拿回差异清单后自己写最终文件——",
    "这是分工，不是兜底。\n",
    "- 按总成本权衡：委派有固定开销（另起上下文、多一轮摘要），也可能有收益——省下主会话的上下文、",
    "可并行、可以用专用模型、把大量过程材料关在子运行里（要跨多份文件反复搜索比对、或材料多而",
    "只需要一份压缩结论时，这笔收益通常更大）。简单任务也可以派：只要这些收益加起来超过开销就值得。",
    "没有「简单任务一律不派」的硬规矩，也没有「材料不够多不许派」的门槛——你自己按总成本判断。\n",
    "- 独立才并行：互不依赖的多份调研可以在同一条消息里发多个 task 并行；后一步依赖前一步结果的，",
    "不要并行。这条是许可不是义务——不要为了并行而并行。",
);

/// 编排工具 `task` 的定义（change add-harness-subagents design §5.1；它在 9 件 vault 工具之后追加，
/// 是交互注册表的第 10 件）：工具集与三闸值不在
/// 调用参数里（它们是定义字段）；`model` / `background` 是仅有的两个调用级覆盖项。
///
/// 描述结构固定为三段、顺序不变（change add-proactive-subagent-delegation design §3.1）：
/// 能力说明 → 委派策略段 → 生效定义清单。可用子代理清单来自 [`AgentCatalog::listing`]
/// （名字 + 描述），MUST NOT 截断；超容量时由装载期产 warning + 诊断事件，清单本体照常完整注入。
/// 执行入口归 §3（M588），本批次只注册描述。
pub fn task_definition(catalog: &AgentCatalog) -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "name": "task",
        "description": format!(
            "{TASK_CAPABILITY_SUMMARY}\n\n{TASK_DELEGATION_POLICY}\n\n可用子代理：\n{}",
            catalog.listing()
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "agent": {"type": "string", "description": "子代理定义名（见本工具描述里的清单）"},
                "prompt": {"type": "string", "description": "自包含的任务说明：目标、范围、输出形态（结论 + 依据 + 不确定项）"},
                "description": {"type": "string", "description": "一句话任务标签，显示在工具行与诊断里"},
                "model": {"type": "string", "description": "可选，调用级模型覆盖；缺省用定义里的 model，再缺省 inherit"},
                "resume": {"type": "string", "description": "可选，run_id；在同一子代理会话上继续（通常用于续跑 partial 结果）"},
                "background": {"type": "boolean", "description": "可选，true = 后台运行：本调用立即返回 running，结果稍后以自动化通知进入会话；定义 background: true 时强制后台"}
            },
            "required": ["agent", "prompt", "description"]
        }
    })
}

/// 注册条件：定义快照非空时追加 `task`（内建 `explore` 使清单在 `enabled=true` 时恒非空）。
/// `[harness.subagents].enabled=false` 的关闭点仍是 `run::gate_tool_definitions`——这里不复制
/// 一份开关判定（单一关闭点，见该函数的注释）。
pub fn definitions_with_subagents(catalog: &AgentCatalog) -> Vec<serde_json::Value> {
    let mut definitions = definitions();
    if !catalog.definitions().is_empty() {
        definitions.push(task_definition(catalog));
    }
    definitions
}

/// 子运行结果摘要的字符上限（change add-harness-subagents design §5.2：经验初值，与
/// `cli_run` 单侧 10,000 字符同量级）。超出取头尾各一半、中间显式标 `…[截断]`。
pub const TASK_SUMMARY_LIMIT: usize = 8_000;

/// 结果信封的摘要截断：返回 `(文本, 是否截断)`。MUST NOT 静默截断——`truncated` 字段
/// 跟着信封回给父模型。
pub fn truncate_task_summary(text: &str) -> (String, bool) {
    let count = text.chars().count();
    if count <= TASK_SUMMARY_LIMIT {
        return (text.to_string(), false);
    }
    let head_len = TASK_SUMMARY_LIMIT / 2;
    let tail_len = TASK_SUMMARY_LIMIT - head_len;
    let head: String = text.chars().take(head_len).collect();
    let tail: String = text.chars().skip(count.saturating_sub(tail_len)).collect();
    (format!("{head}…[截断]…{tail}"), true)
}

/// cli_run 的 argv（command + args）：分类器 / 写目标提取的输入，也是主体串的来源
/// （单一真源——argv 只在这一处从 JSON 参数里取出，判定层与分类层不各解析一遍）。
pub fn cli_argv(args: &serde_json::Value) -> Vec<String> {
    let mut argv = Vec::new();
    if let Some(command) = args.get("command").and_then(|v| v.as_str()) {
        argv.push(command.to_string());
    }
    if let Some(items) = args.get("args").and_then(|v| v.as_array()) {
        argv.extend(
            items
                .iter()
                .filter_map(|item| item.as_str())
                .map(str::to_string),
        );
    }
    argv
}

/// 权限判定的主体串：cli = 拼接 argv；vault_* = 路径参数；skill_load = 技能名；
/// vault_search = path_glob（无则 query）；调度工具 = `id + at + days`。
///
/// 调度工具**不含 `prompt`**（change add-cron-conversational-registration design §6.2）：主体串会
/// 进缓存键、批准事件与诊断（日志字段有 256 字符上限），prompt 可能含用户的私密内容。`id + at +
/// days` 是用户对「同一条任务」最容易复述的判据；改 prompt 而时间不变时缓存放行是刻意的。
/// `cron_task_list` 走 `_` 分支（空串，读类工具的既有形态）。
pub fn permission_subject(name: &str, args: &serde_json::Value) -> String {
    match name {
        "cli_run" => cli_argv(args)
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" "),
        "skill_load" => args
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        "vault_search" => args
            .get("path_glob")
            .and_then(|v| v.as_str())
            .or_else(|| args.get("query").and_then(|v| v.as_str()))
            .unwrap_or("")
            .to_string(),
        // vault_list（change add-harness-vault-workspace-list）：与 vault_search 同口径——有
        // path_glob 时它是限制面，否则取目录 path（根目录 = 空串）。只读工具，主体串只服务
        // deny 规则的定位。
        "vault_list" => args
            .get("path_glob")
            .and_then(|v| v.as_str())
            .or_else(|| args.get("path").and_then(|v| v.as_str()))
            .unwrap_or("")
            .to_string(),
        "web_search" => args
            .get("query")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        "web_fetch" => args
            .get("url")
            .and_then(|v| v.as_str())
            .and_then(|url| super::web::url::Origin::from_url(url).ok())
            .map(|origin| origin.as_str())
            .unwrap_or_default(),
        // 策略工具：主体串 = 增删条目的拼接（只服务用户 deny 规则的定位；缓存与 allow 规则
        // 都放行不了它，见 `permissions::decide`）。
        "permissions_update" => {
            let list = |key: &str| -> Vec<String> {
                args.get(key)
                    .and_then(|v| v.as_array())
                    .map(|items| {
                        items
                            .iter()
                            .filter_map(|item| item.as_str().map(str::to_string))
                            .collect()
                    })
                    .unwrap_or_default()
            };
            let mut parts: Vec<String> = list("add_deny")
                .into_iter()
                .map(|p| format!("+{p}"))
                .collect();
            parts.extend(list("remove_deny").into_iter().map(|p| format!("-{p}")));
            // 授权条目的主体串：路径原文（只服务用户 deny 规则的定位）。
            let grant_paths = |key: &str| -> Vec<String> {
                args.get(key)
                    .and_then(|v| v.as_array())
                    .map(|items| {
                        items
                            .iter()
                            .filter_map(|item| item.get("path").and_then(|p| p.as_str()))
                            .map(str::to_string)
                            .collect()
                    })
                    .unwrap_or_default()
            };
            parts.extend(
                grant_paths("add_grant")
                    .into_iter()
                    .map(|p| format!("+grant:{p}")),
            );
            parts.extend(
                grant_paths("remove_grant")
                    .into_iter()
                    .map(|p| format!("-grant:{p}")),
            );
            parts.join(" ")
        }
        "cron_task_create" | "cron_task_remove" | "cron_task_confirm_script" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let at = args.get("at").and_then(|v| v.as_str()).unwrap_or("");
            let days = args
                .get("days")
                .and_then(|v| v.as_array())
                .map(|items| join_days(items))
                .unwrap_or_default();
            format!("{id} {at} {days}")
        }
        "cron_task_pause" => args
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        _ => args
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
    }
}

/// `days` 数组 → 规范化串（非字符串元素丢弃；空白由调用方的主体串归一）。
fn join_days(items: &[serde_json::Value]) -> String {
    items
        .iter()
        .filter_map(|item| item.as_str())
        .collect::<Vec<_>>()
        .join(",")
}

/// 注册表入口：工具名 + JSON 参数 → JSON 结果。
pub fn execute(
    name: &str,
    args: &serde_json::Value,
    ctx: &ToolContext,
    aborted: &dyn Fn() -> bool,
) -> ToolOutput {
    execute_with_revision(name, args, ctx, None, aborted)
}

/// 批准执行入口：写工具带预览基准 revision 走（ask 档采纳后的 CAS 基准；None = 直执行，
/// revision 取执行时刻当前值——allow 档无批准窗，CAS 只守微窗口）。
pub fn execute_with_revision(
    name: &str,
    args: &serde_json::Value,
    ctx: &ToolContext,
    revision: Option<&str>,
    aborted: &dyn Fn() -> bool,
) -> ToolOutput {
    // 策略文件在回合中途被改坏（人手编辑 / 外部写入）：触碰 vault 内容或策略的工具一律回
    // `policy_invalid`（fail-closed，design §2.2）；新回合在 `start_turn` 处已被同一判据挡下。
    if VAULT_POLICY_TOOLS.contains(&name) || name == POLICY_TOOL_NAME {
        if let Err(error) = crate::policy::Policy::load(ctx.root) {
            return policy_invalid_output(&error);
        }
    }
    match name {
        "vault_read" => vault_read(args, ctx),
        "vault_search" => vault_search(args, ctx),
        "vault_list" => vault_list(args, ctx),
        "vault_patch" => vault_patch(args, ctx, revision),
        "vault_create" => vault_create(args, ctx),
        "vault_move" => vault_move(args, ctx),
        "vault_delete" => vault_delete(args, ctx),
        "skill_load" => skill_load(args, ctx),
        "cli_run" => cli_run(args, ctx, aborted),
        // 调度工具（change add-cron-conversational-registration）：执行侧只做参数 → 草稿的
        // 映射与回执整形，校验 / 落盘 / 重载都在端口实现里（`cron.rs` + `lib.rs`）。
        "cron_task_create" => cron_task_create(args, ctx, revision),
        "cron_task_list" => cron_task_list(ctx),
        "cron_task_remove" => cron_task_remove(args, ctx),
        "cron_task_pause" => cron_task_pause(args, ctx),
        "cron_task_confirm_script" => cron_task_confirm_script(args, ctx, revision),
        LANDING_TOOL_NAME => landing(args, ctx),
        PLAN_TOOL_NAME if ctx.policy_tool => match super::plan::parse(args) {
            Ok(items) => ToolOutput::ok(serde_json::json!({"count": items.len()})),
            Err(message) => ToolOutput::err("plan_invalid", message),
        },
        "permissions_update" if ctx.policy_tool => permissions_update(args, ctx, revision),
        SETTINGS_READ_TOOL_NAME if ctx.policy_tool => settings_read(args),
        SETTINGS_UPDATE_TOOL_NAME if ctx.policy_tool => settings_update(args, revision),
        "web_search" | "web_fetch" => super::web::execute(
            name,
            args,
            ctx.web_access.clone(),
            ctx.web,
            ctx.web_abort.clone(),
        ),
        _ => ToolOutput::err("tool_unknown", format!("未知工具：{name}")),
    }
}

/// cli_run 的 `purpose` 入口校验（change add-harness-permission-modes，design §3.4）：
/// **缺省或 trim 后空白一律拒绝**（空白串与缺省同等——防空格绕过必填），在判定管线之前拦下
/// （ask 档批准卡必须已有 purpose 可展示）。非 cli_run 工具恒 Ok（本期不给 vault 写工具加
/// purpose——路径 + diff 预览已自解释，多一个字段只会稀释 cli_run 上 purpose 的显眼度）。
///
/// 返回的错误走既有统一信封（`tool_args_invalid` 家族的独立码 `cli_purpose_missing`），
/// 模型补填后重发即可。purpose 的内容**不进任何判定层**（信任边界：模型自述、阅读辅助）。
/// `cli_run` 的 `escalate` 入参在判定之前的预检（形状 / 路径 / deny / `.lumir`）；非 cli_run 恒 Ok。
pub fn precheck_escalation(
    name: &str,
    args: &serde_json::Value,
    root: &Path,
) -> Result<(), ToolOutput> {
    if name != "cli_run" {
        return Ok(());
    }
    cli_escalation(args, root).map(|_| ())
}

pub fn check_purpose(name: &str, args: &serde_json::Value) -> Result<(), ToolOutput> {
    if name != "cli_run" {
        return Ok(());
    }
    let purpose = args.get("purpose").and_then(|v| v.as_str()).unwrap_or("");
    if purpose.trim().is_empty() {
        return Err(ToolOutput::err(
            "cli_purpose_missing",
            "cli_run 缺少 purpose：请用一句人话补填这条命令是干什么的（用户批准时先看它），然后重发本次调用。",
        ));
    }
    Ok(())
}

/// ask 档的批准预览。返回 Err = 预览阶段就失败（如 patch 不唯一命中）——**不进批准闸**，
/// 错误直接回送模型重试（design §7）。
pub fn approval_preview(
    name: &str,
    args: &serde_json::Value,
    ctx: &ToolContext,
) -> Result<ApprovalPreview, ToolOutput> {
    match name {
        "vault_patch" => {
            let input = parse_args::<PatchArgs>(args)?;
            // 批准预览读全文也过 deny 闸与策略文件自保护闸（design §3 / §4）：命中与不存在同形，
            // 原文不会经 diff 进卡与上下文。
            gate_existing_target(ctx, &input.path)?;
            let old = fs_io::read_text_file(ctx.root, &input.path)
                .map_err(|e| ToolOutput::from_command_error(&e))?;
            let revision = fs_io::file_revision(ctx.root, &input.path)
                .map_err(|e| ToolOutput::from_command_error(&e))?;
            let new = apply_edits(&old, &input.edits)?;
            Ok(ApprovalPreview {
                diff: Some(diff::unified_diff(&input.path, &old, &new)),
                argv: None,
                revision: Some(revision),
                purpose: None,
                cron_task: None,
                web: None,
                policy_change: None,
            })
        }
        "vault_create" => {
            let input = parse_args::<CreateArgs>(args)?;
            gate_new_target(ctx, &input.path)?;
            Ok(ApprovalPreview {
                diff: Some(diff::unified_diff(&input.path, "", &input.content)),
                argv: None,
                revision: None,
                purpose: None,
                cron_task: None,
                web: None,
                policy_change: None,
            })
        }
        // vault_move：源 → 目标路径对（design §5.1 的批准预览）。
        "vault_move" => {
            let input = parse_args::<MoveArgs>(args)?;
            gate_existing_target(ctx, &input.path)?;
            gate_subtree(ctx, &input.path)?;
            gate_new_target(ctx, &input.new_path)?;
            Ok(ApprovalPreview {
                diff: None,
                argv: Some(vec![input.path, input.new_path]),
                revision: None,
                purpose: None,
                cron_task: None,
                web: None,
                policy_change: None,
            })
        }
        // vault_delete：路径（面板侧附「将移入系统废纸篓，可恢复」的说明文案）。
        "vault_delete" => {
            let input = parse_args::<DeleteArgs>(args)?;
            gate_existing_target(ctx, &input.path)?;
            gate_subtree(ctx, &input.path)?;
            Ok(ApprovalPreview {
                diff: None,
                argv: Some(vec![input.path]),
                revision: None,
                purpose: None,
                cron_task: None,
                web: None,
                policy_change: None,
            })
        }
        "permissions_update" => policy_update_preview(args, ctx),
        SETTINGS_UPDATE_TOOL_NAME => settings_update_preview(args),
        "cli_run" => {
            let input = parse_args::<CliArgs>(args)?;
            let mut argv = vec![input.command.clone()];
            argv.extend(input.args.clone());
            let purpose = input.purpose.trim();
            Ok(ApprovalPreview {
                diff: None,
                argv: Some(argv),
                revision: None,
                purpose: (!purpose.is_empty()).then(|| purpose.to_string()),
                cron_task: None,
                web: None,
                policy_change: None,
            })
        }
        "web_search" | "web_fetch" => Ok(ApprovalPreview {
            diff: None,
            argv: None,
            revision: None,
            purpose: None,
            cron_task: None,
            web: Some(super::web::approval_preview(name, args, ctx.web)?),
            policy_change: None,
        }),
        // 定时任务注册（design §6.3）：五要素 + prompt 全文 + 「今天还触不触发」。
        // 预览不校验（校验在执行侧，失败走结构化错误回送模型），只按草稿给出待批准快照。
        // 脚本任务的预览额外带 binding revision（端口读盘与解析；预览失败即不进批准闸）。
        "cron_task_create" => {
            let draft = cron::CronTaskDraft::from_args(args, &ctx.root.display().to_string());
            let revision = if cron::script_management::wants_script(&draft) {
                let port = cron_port(ctx)?;
                Some(
                    port.create_binding(&draft)
                        .map_err(|error| ToolOutput::err(&error.code, error.message))?,
                )
            } else {
                None
            };
            Ok(ApprovalPreview {
                diff: None,
                argv: None,
                revision,
                purpose: None,
                cron_task: Some(cron::create_preview(&draft, &cron::LocalNow::now())),
                web: None,
                policy_change: None,
            })
        }
        // 脚本重新确认：载荷由端口读盘与授权记录算好（change 与落盘同源）；预览失败即不进批准闸，
        // 错误直接回送模型重试（不再给最小快照回退）。
        "cron_task_confirm_script" => {
            let draft = cron::CronTaskDraft::from_args(args, &ctx.root.display().to_string());
            let port = ctx.cron.ok_or_else(|| {
                ToolOutput::err(
                    "tool_unknown",
                    "调度工具只在交互会话里可用（定时运行与子代理都不能排任务）",
                )
            })?;
            let payload = port
                .confirm_preview(&draft)
                .map_err(|error| ToolOutput::err(&error.code, error.message))?;
            let revision = payload
                .get("revision")
                .and_then(|value| value.as_str())
                .map(str::to_string);
            Ok(ApprovalPreview {
                diff: None,
                argv: None,
                revision,
                purpose: None,
                cron_task: Some(payload),
                web: None,
                policy_change: None,
            })
        }
        // 删除：id + at（卡片要让人看见删的是哪一条）。
        "cron_task_remove" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let at = crate::config::config_dir()
                .ok()
                .map(|dir| dir.join("config.json"))
                .and_then(|path| cron::find_task_at(&path, id));
            Ok(ApprovalPreview {
                diff: None,
                argv: None,
                revision: None,
                purpose: None,
                cron_task: Some(serde_json::json!({
                    "op": "remove",
                    "id": id,
                    "at": at,
                })),
                web: None,
                policy_change: None,
            })
        }
        // 暂停 / 恢复（change add-cron-task-visibility-dec20）：id + paused + at。
        "cron_task_pause" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let paused = args
                .get("paused")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let at = crate::config::config_dir()
                .ok()
                .map(|dir| dir.join("config.json"))
                .and_then(|path| cron::find_task_at(&path, id));
            Ok(ApprovalPreview {
                diff: None,
                argv: None,
                revision: None,
                purpose: None,
                cron_task: Some(serde_json::json!({
                    "op": "pause",
                    "id": id,
                    "paused": paused,
                    "at": at,
                })),
                web: None,
                policy_change: None,
            })
        }
        _ => Ok(ApprovalPreview::empty()),
    }
}

// ---------------------------------------------------------------------------
// 权限策略（change add-vault-permission-policy-dec12）：deny 闸与策略工具
// ---------------------------------------------------------------------------

/// 受策略文件有效性约束的 vault 工具（回合中途策略被改坏时统一回 `policy_invalid`）。
/// `cli_run` 不在其内：本环不改它（第 2 环进沙箱）。
const VAULT_POLICY_TOOLS: [&str; 8] = [
    "vault_read",
    "vault_search",
    "vault_list",
    "vault_patch",
    "vault_create",
    "vault_move",
    "vault_delete",
    "skill_load",
];

/// 策略文件不可用的统一回送（fail-closed）：写明文件路径与第一处错误。
fn policy_invalid_output(error: &crate::policy::PolicyError) -> ToolOutput {
    ToolOutput::err(
        "policy_invalid",
        format!(
            "权限策略文件不可用（{}），工具调用已拒绝；请让用户修正该文件。",
            error
        ),
    )
}

/// 列表 / 搜索的批量 deny 过滤：策略与 vault 根只取一次，逐条判定经 [`crate::policy::entry_denied`]
///（词法 + 符号链接真身两次判定，匹配语义仍只在 `Policy::matches` 一处）。
struct DenyFilter<'a> {
    root: &'a Path,
    canon_root: Option<std::path::PathBuf>,
    policy: crate::policy::Policy,
    /// 配置目录守卫：构造时算一次（目录集合 / config.json 的 inode / vault 根），逐条目只做前缀比较。
    config: crate::policy::ConfigGuard,
}

impl<'a> DenyFilter<'a> {
    fn load(root: &'a Path) -> Result<Self, ToolOutput> {
        let policy = crate::policy::Policy::load(root).map_err(|e| policy_invalid_output(&e))?;
        Ok(Self {
            root,
            canon_root: root.canonicalize().ok(),
            policy,
            config: crate::policy::ConfigGuard::load(root),
        })
    }

    fn denies(&self, rel: &str, is_dir: bool) -> bool {
        match &self.canon_root {
            Some(canon_root) => {
                crate::policy::entry_denied(self.root, canon_root, &self.policy, rel, is_dir)
                    // Lumir 配置目录落在 vault 内：列表 / 搜索同样不出现、不读正文（change protect-lumir-config-read）。
                    || self
                        .root
                        .join(rel)
                        .canonicalize()
                        .is_ok_and(|canon| self.config.hits(&canon))
            }
            // vault 根解析不了：fail-closed。
            None => true,
        }
    }
}

/// 写类工具的**既有目标**闸（patch 的目标、move 的源、delete 的目标）：deny 命中按不存在
///（`fs_not_found`），再拦策略文件自身（`policy_file_protected`）。
/// 既有目标闸 + 解析后的规范化 vault 内绝对路径（[`fs_io::resolve_in_vault_for_agent`] 的返回值，
/// 写类工具的账本键取它，见 [`ledger_key`]）。
fn gate_existing_target(ctx: &ToolContext, rel: &str) -> Result<PathBuf, ToolOutput> {
    let resolved = fs_io::resolve_in_vault_for_agent(ctx.root, rel)
        .map_err(|e| ToolOutput::from_command_error(&e))?;
    fs_io::gate_policy_file_for_agent(ctx.root, rel)
        .map_err(|e| ToolOutput::from_command_error(&e))?;
    Ok(resolved)
}

/// 会带走整棵子树的写类动作（vault_move 的源、vault_delete 的目标）的**子树闸**：目录子树里
/// 有任一条目命中 deny 即拒绝（`policy_denied_path`）。先过 [`gate_existing_target`] 再调本函数。
fn gate_subtree(ctx: &ToolContext, rel: &str) -> Result<(), ToolOutput> {
    fs_io::gate_subtree_for_agent(ctx.root, rel).map_err(|e| ToolOutput::from_command_error(&e))
}

/// 写类工具的**新建目标 / 目的地**闸（create 的目标、move 的目的地）：deny 命中回
/// `policy_denied_path`（不区分已存在与否），再拦策略文件自身。
fn gate_new_target(ctx: &ToolContext, rel: &str) -> Result<(), ToolOutput> {
    fs_io::gate_new_for_agent(ctx.root, rel).map_err(|e| ToolOutput::from_command_error(&e))?;
    fs_io::gate_policy_file_for_agent(ctx.root, rel).map_err(|e| ToolOutput::from_command_error(&e))
}

fn policy_update_error_output(error: &crate::policy::UpdateError) -> ToolOutput {
    ToolOutput::err(error.code, error.message.clone())
}

/// 切到 `full` 档的警示句（批准卡与用户在控件上切换时的确认框同一句，design §2）。
pub const FULL_TIER_WARNING: &str =
    "完全放开后，必审命令、提权写入与删除都将直接执行，不经审查也不问你。";

/// `permissions_update` 的批准预览（design §5.2）：校验入参、算出变更后的策略，逐条给出
/// 「变更 + 效果」——新增 deny 写当前匹配的文件数，移除 deny 写移除后将对 agent 可见的文件数。
/// 校验失败直接回送模型（不进批准闸）。`revision` 是策略文件当前指纹：采纳后写入前复读比对。
fn policy_update_preview(
    args: &serde_json::Value,
    ctx: &ToolContext,
) -> Result<ApprovalPreview, ToolOutput> {
    let request = crate::policy::UpdateRequest::from_args(args)
        .map_err(|e| policy_update_error_output(&e))?;
    // 策略与指纹来自**同一次读盘**：分两次读，中间被改写时卡面基于旧内容、指纹却是新内容。
    let (current, revision) =
        crate::policy::snapshot(ctx.root).map_err(|e| policy_invalid_output(&e))?;
    let plan = crate::policy::plan_update(&current, &request)
        .map_err(|e| policy_update_error_output(&e))?;
    let files: Vec<String> = fs_io::scan_workspace(ctx.root, ctx.policy)
        .map_err(|e| ToolOutput::from_command_error(&e))?
        .into_iter()
        .filter(|entry| entry.kind == fs_io::FsEntryKind::File)
        .map(|entry| entry.path)
        .collect();
    let count_alone = |pattern: &str| -> Result<Vec<&String>, ToolOutput> {
        let alone = crate::policy::Policy::from_deny(vec![pattern.to_string()])
            .map_err(|e| policy_invalid_output(&e))?;
        Ok(files
            .iter()
            .filter(|path| alone.matches(path, false))
            .collect())
    };
    let mut changes = Vec::new();
    for pattern in &plan.add {
        changes.push(serde_json::json!({
            "op": "add",
            "pattern": pattern,
            "matches": count_alone(pattern)?.len(),
        }));
    }
    for pattern in &plan.remove {
        // 移除后真正变得可见的：命中该条、且不被变更后的其余条目继续覆盖的文件。
        let visible = count_alone(pattern)?
            .into_iter()
            .filter(|path| !plan.after.matches(path, false))
            .count();
        changes.push(serde_json::json!({
            "op": "remove",
            "pattern": pattern,
            "matches": visible,
        }));
    }
    // 授权条目（design §5）：路径 + access + 指向的已登记 vault（名称与仍然生效的 deny 条数）+
    // 目录里包含的其他 vault + 「主目录或其上层」提示——这些事实由后端算好，前端只呈现。
    if !plan.add_grant.is_empty() || !plan.remove_grant.is_empty() {
        let registry = super::sandbox_spec::registered_roots()
            .map_err(|e| ToolOutput::err("cli_sandbox_unavailable", e.user_message()))?;
        let describe = |op: &str, grant: &crate::policy::Grant| {
            let info = super::sandbox_spec::describe_grant(&grant.path, &registry, ctx.root);
            serde_json::json!({
                "op": op,
                "path": grant.path,
                "access": grant.access.as_str(),
                "vault": info.vault.map(|vault| serde_json::json!({
                    "name": vault.name,
                    "denies": vault.denies,
                    "inside": vault.inside,
                })),
                "contains_vaults": info.contains,
                "broad": info.broad,
            })
        };
        for grant in &plan.add_grant {
            changes.push(describe("add_grant", grant));
        }
        for grant in &plan.remove_grant {
            changes.push(describe("remove_grant", grant));
        }
    }
    // 档位 / 沙箱级别切换：写明切换前后的值；切到 full 附警示句（批准卡逐字显示）。
    if let Some((from, to)) = plan.tier_change {
        let mut change = serde_json::json!({
            "op": "set_tier",
            "from": from.as_str(),
            "to": to.as_str(),
        });
        if to == crate::policy::Tier::Full {
            change["warning"] = serde_json::json!(FULL_TIER_WARNING);
        }
        changes.push(change);
    }
    if let Some((from, to)) = plan.sandbox_change {
        changes.push(serde_json::json!({
            "op": "set_sandbox",
            "from": from.as_str(),
            "to": to.as_str(),
        }));
    }
    for rule in &plan.add_command {
        changes.push(serde_json::json!({
            "op": "add_command",
            "pattern": rule.pattern,
            "decision": rule.decision.as_str(),
        }));
    }
    for rule in &plan.remove_command {
        changes.push(serde_json::json!({
            "op": "remove_command",
            "pattern": rule.pattern,
            "decision": rule.decision.as_str(),
        }));
    }
    Ok(ApprovalPreview {
        diff: None,
        argv: None,
        revision: Some(revision),
        purpose: Some(request.reason.clone()),
        cron_task: None,
        web: None,
        policy_change: Some(serde_json::json!({
            "file": crate::policy::POLICY_REL,
            "changes": changes,
        })),
    })
}

/// `permissions_update` 的执行（采纳之后）：先比对指纹——与批准卡生成时不同即
/// `policy_changed_concurrently`（不写入、文件保持人手改后的内容）；再按**当前**文件重算计划，
/// 经 [`crate::policy::write_atomic`]（进程内锁 + 写前复读 + 临时文件原子替换）落盘。
fn permissions_update(
    args: &serde_json::Value,
    ctx: &ToolContext,
    revision: Option<&str>,
) -> ToolOutput {
    let request = match crate::policy::UpdateRequest::from_args(args) {
        Ok(request) => request,
        Err(e) => return policy_update_error_output(&e),
    };
    // 策略与指纹同一次读盘（见 `policy::snapshot`）：先比指纹，再按同一份内容重算计划。
    let (current, current_revision) = match crate::policy::snapshot(ctx.root) {
        Ok(snapshot) => snapshot,
        Err(e) => return policy_invalid_output(&e),
    };
    let expected = revision
        .map(str::to_string)
        .unwrap_or(current_revision.clone());
    if expected != current_revision {
        return policy_changed_output();
    }
    let plan = match crate::policy::plan_update(&current, &request) {
        Ok(plan) => plan,
        Err(e) => return policy_update_error_output(&e),
    };
    match crate::policy::write_atomic(ctx.root, &expected, &plan.after) {
        Ok(()) => ToolOutput::ok(serde_json::json!({
            "file": crate::policy::POLICY_REL,
            "deny": plan.after.deny(),
            "added": plan.add,
            "removed": plan.remove,
            "grants": plan.after.grants().iter().map(|g| serde_json::json!({"path": g.path, "access": g.access.as_str()})).collect::<Vec<_>>(),
            "added_grants": plan.add_grant.iter().map(|g| g.path.clone()).collect::<Vec<_>>(),
            "removed_grants": plan.remove_grant.iter().map(|g| g.path.clone()).collect::<Vec<_>>(),
            "tier": plan.after.tier().as_str(),
            "sandbox": plan.after.sandbox_mode().as_str(),
            "commands": plan.after.commands().iter().map(|r| serde_json::json!({"pattern": r.pattern, "decision": r.decision.as_str()})).collect::<Vec<_>>(),
        })),
        Err(crate::policy::WriteError::ChangedConcurrently) => policy_changed_output(),
        Err(crate::policy::WriteError::Failed(message)) => ToolOutput::err(
            "policy_write_failed",
            format!("写入权限策略文件失败：{message}"),
        ),
    }
}

// ---------------------------------------------------------------------------
// 设置工具（change add-harness-self-knowledge）
// ---------------------------------------------------------------------------

fn settings_config_path() -> Result<std::path::PathBuf, ToolOutput> {
    crate::config::config_dir()
        .map(|dir| dir.join("config.json"))
        .map_err(|e| ToolOutput::from_command_error(&e))
}

fn settings_error_output(error: crate::settings::KeyToolError) -> ToolOutput {
    use crate::settings::KeyToolError;
    match error {
        KeyToolError::Protected(entry, key) => {
            let mut out = ToolOutput::err(
                "settings_key_protected",
                format!(
                    "{key} 是受保护配置，我不能改。原因：{}。请你手工修改：{}。（模型须在回复中把这段原因与入口原样转达给用户，不要改用手编文件等手段绕过。）",
                    entry.reason, entry.manual_entry
                ),
            );
            out.value["key"] = serde_json::json!(key);
            out.value["reason"] = serde_json::json!(entry.reason);
            out.value["manual_entry"] = serde_json::json!(entry.manual_entry);
            out
        }
        KeyToolError::NotWritable(key) => ToolOutput::err(
            "settings_key_not_writable",
            format!("{key} 不在设置工具的开放键里，本次整笔未写入。可先 skill_load lumir 查看可改的键。"),
        ),
        KeyToolError::FileInvalid(message) => ToolOutput::err(
            "settings_file_invalid",
            format!("配置文件当前不可用，未写入：{message}"),
        ),
        KeyToolError::Blocked(errors) => {
            let mut out = ToolOutput::err(
                "settings_blocked",
                format!(
                    "校验未通过，整笔未写入：{}",
                    errors
                        .iter()
                        .map(|e| format!("{}（{}）", e.message, e.code))
                        .collect::<Vec<_>>()
                        .join("；")
                ),
            );
            out.value["errors"] = serde_json::json!(errors
                .iter()
                .map(|e| serde_json::json!({"path": e.path, "code": e.code, "message": e.message}))
                .collect::<Vec<_>>());
            out
        }
        KeyToolError::Conflict => ToolOutput::err(
            "settings_revision_conflict",
            "配置文件在批准期间已被改动，本次变更未写入；请重新 settings_read 后再提出。",
        ),
        KeyToolError::Write(e) => ToolOutput::from_command_error(&e),
    }
}

#[derive(Deserialize)]
struct SettingsReadArgs {
    keys: Option<Vec<String>>,
}

fn settings_read(args: &serde_json::Value) -> ToolOutput {
    let input = match parse_args::<SettingsReadArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    let path = match settings_config_path() {
        Ok(path) => path,
        Err(output) => return output,
    };
    match crate::settings::read_keys_at(&path, input.keys.as_deref()) {
        Ok(readings) => ToolOutput::ok(serde_json::json!({
            "settings": readings.iter().map(|r| serde_json::json!({
                "key": r.key,
                "effective": r.effective,
                "file": r.file,
                "applies": r.applies.map(|a| a.as_str()),
                "protected": r.protected,
            })).collect::<Vec<_>>(),
        })),
        Err(error) => settings_error_output(error),
    }
}

#[derive(Deserialize)]
struct SettingsChangeArg {
    key: String,
    #[serde(default)]
    value: Option<serde_json::Value>,
    #[serde(default)]
    reset: bool,
}

#[derive(Deserialize)]
struct SettingsUpdateArgs {
    changes: Vec<SettingsChangeArg>,
    reason: String,
}

fn settings_changes(
    args: &serde_json::Value,
) -> Result<(Vec<crate::settings::KeyChange>, String), ToolOutput> {
    let input = parse_args::<SettingsUpdateArgs>(args)?;
    let mut changes = Vec::new();
    for item in input.changes {
        let value = match (item.reset, item.value) {
            (true, None) => None,
            (false, Some(value)) => Some(value),
            _ => {
                return Err(ToolOutput::err(
                    "tool_args_invalid",
                    format!("{}：value 与 reset 必须二选一", item.key),
                ))
            }
        };
        changes.push(crate::settings::KeyChange {
            key: item.key,
            value,
        });
    }
    Ok((changes, input.reason))
}

/// 预览时各键旧值的指纹：采纳后执行前复算，不同即 `settings_revision_conflict`。
fn settings_rows_fingerprint(plan: &crate::settings::KeyPlan) -> String {
    serde_json::to_string(
        &plan
            .rows
            .iter()
            .map(|row| (&row.key, &row.from))
            .collect::<Vec<_>>(),
    )
    .unwrap_or_default()
}

/// `settings_update` 的批准预览：逐条「键：旧值 → 新值」。预览失败（受保护 / 白名单外 / 校验不过）
/// 直接回送模型，不进批准闸。事件载荷沿用 `policy_change` 载体（`file` + `changes[]`），条目 `op = set_setting`。
fn settings_update_preview(args: &serde_json::Value) -> Result<ApprovalPreview, ToolOutput> {
    let (changes, reason) = settings_changes(args)?;
    let path = settings_config_path()?;
    let plan =
        crate::settings::plan_key_changes_at(&path, &changes).map_err(settings_error_output)?;
    Ok(ApprovalPreview {
        diff: None,
        argv: None,
        revision: Some(settings_rows_fingerprint(&plan)),
        purpose: Some(reason),
        cron_task: None,
        web: None,
        policy_change: Some(serde_json::json!({
            "file": "config.json",
            "changes": plan.rows.iter().map(|row| serde_json::json!({
                "op": "set_setting",
                "key": row.key,
                "from": row.from,
                "from_effective": row.from_effective,
                "to": row.to,
                "reset": row.reset,
                "applies": row.applies.as_str(),
            })).collect::<Vec<_>>(),
        })),
    })
}

fn settings_update(args: &serde_json::Value, revision: Option<&str>) -> ToolOutput {
    let (changes, _reason) = match settings_changes(args) {
        Ok(parsed) => parsed,
        Err(output) => return output,
    };
    let path = match settings_config_path() {
        Ok(path) => path,
        Err(output) => return output,
    };
    let plan = match crate::settings::plan_key_changes_at(&path, &changes) {
        Ok(plan) => plan,
        Err(error) => return settings_error_output(error),
    };
    if let Some(expected) = revision {
        if expected != settings_rows_fingerprint(&plan) {
            return settings_error_output(crate::settings::KeyToolError::Conflict);
        }
    }
    match crate::settings::apply_key_plan_at(&path, &plan) {
        Ok(outcome) => match outcome.status {
            crate::settings::SettingsApplyStatus::Applied => {
                let restart = plan
                    .rows
                    .iter()
                    .any(|row| row.applies == crate::settings_guard::Applies::Restart);
                ToolOutput::ok(serde_json::json!({
                    "file": "config.json",
                    "changes": plan.rows.iter().map(|row| serde_json::json!({
                        "key": row.key,
                        "from": row.from,
                        "to": row.to,
                        "reset": row.reset,
                        "applies": row.applies.as_str(),
                    })).collect::<Vec<_>>(),
                    "restart_required": restart,
                    "note": if restart {
                        "已写入。applies 为 restart 的键需重启 Lumir 才生效，请如实告诉用户。"
                    } else {
                        "已写入，下一次相应动作即生效。"
                    },
                }))
            }
            crate::settings::SettingsApplyStatus::Conflict => {
                settings_error_output(crate::settings::KeyToolError::Conflict)
            }
            crate::settings::SettingsApplyStatus::FileInvalid => {
                settings_error_output(crate::settings::KeyToolError::FileInvalid(
                    outcome
                        .errors
                        .first()
                        .map(|e| e.message.clone())
                        .unwrap_or_default(),
                ))
            }
            crate::settings::SettingsApplyStatus::Blocked => {
                settings_error_output(crate::settings::KeyToolError::Blocked(outcome.errors))
            }
        },
        Err(e) => ToolOutput::from_command_error(&e),
    }
}

fn policy_changed_output() -> ToolOutput {
    ToolOutput::err(
        "policy_changed_concurrently",
        "权限策略文件在批准期间已被改动，本次变更未写入；请重新读取 .lumir/permissions.json 后再提出。",
    )
}

// ---------------------------------------------------------------------------
// 调度工具（change add-cron-conversational-registration）
// ---------------------------------------------------------------------------

/// 三件调度工具的端口取用：`None` = 本次运行没有调度工具（无人值守运行 / 子运行）。
///
/// 与工具定义的注册面同源：定义只在交互发送路径出现（`SessionContext::tool_definitions`），
/// 端口也只在交互路径注入（`SessionContext::cron_port`）。两句「未知工具」因此对这类运行是
/// 事实陈述——它确实不在本次运行的注册表里。
fn cron_port<'a>(ctx: &ToolContext<'a>) -> Result<&'a dyn cron::CronPort, ToolOutput> {
    ctx.cron.ok_or_else(|| {
        ToolOutput::err(
            "tool_unknown",
            "调度工具只在交互会话里可用（定时运行与子代理都不能排任务）",
        )
    })
}

/// 失败回执 + 诊断事件的**唯一产出点**（design §10）：`cron_task_rejected` 只在这里落，
/// 字段只有任务身份、字段名与错误码（MUST NOT 记 prompt）。
fn cron_rejected(error: cron::CronToolError) -> ToolOutput {
    logging::cron_task_rejected(
        error.task.as_deref().unwrap_or(""),
        error.field.as_deref().unwrap_or(""),
        &error.code,
    );
    ToolOutput::err(&error.code, error.message)
}

fn cron_task_create(
    args: &serde_json::Value,
    ctx: &ToolContext,
    revision: Option<&str>,
) -> ToolOutput {
    let port = match cron_port(ctx) {
        Ok(port) => port,
        Err(output) => return output,
    };
    let draft = cron::CronTaskDraft::from_args(args, &ctx.root.display().to_string());
    match port.create(draft, revision) {
        Ok(outcome) => {
            // 只有线程确认过（`effect = active`）才落「注册成功」——`pending_restart` 不落，
            // 避免一条「任务已生效」的假记录（design §10 / §11）。
            if outcome.effect.is_active() {
                logging::cron_task_registered(
                    &outcome.task.id,
                    &outcome.task.at,
                    &cron::days_label(&outcome.task.days),
                    outcome.task.every_hours,
                    outcome.task.delivery.as_str(),
                    outcome.task.session.as_str(),
                    outcome.skip_today,
                );
            }
            let mut receipt = serde_json::json!({
                "task": {
                    "id": outcome.task.id,
                    "name": outcome.task.name,
                    "vault": outcome.task.vault,
                    "at": outcome.task.at,
                    "days": cron::days_json(&outcome.task.days),
                    "every_hours": outcome.task.every_hours,
                    "delivery": outcome.task.delivery.as_str(),
                    "session": outcome.task.session.as_str(),
                },
                "effect": outcome.effect.as_str(),
                "skip_today": outcome.skip_today,
            });
            if outcome.task.executor == crate::config::CronExecutor::Script {
                receipt["task"]["executor"] = serde_json::json!("script");
                receipt["task"]["script"] = serde_json::json!(outcome.task.script);
                receipt["task"]["write_dirs"] = serde_json::json!(outcome.task.write_dirs);
                receipt["task"]["net_hosts"] = serde_json::json!(outcome.task.net_hosts);
            }
            // 通知送不出去（M635 / M636）：回执里带一句人话告知，模型按 `cron-reference.md`
            // 的指令原样转达——注册成功但到点不会有提醒，是用户必须当场知道的事实，不能只进日志。
            if let Some(notice) = outcome.notice {
                receipt["notice"] = serde_json::json!(notice);
            }
            ToolOutput::ok(receipt)
        }
        Err(error) => cron_rejected(error),
    }
}

fn cron_task_list(ctx: &ToolContext) -> ToolOutput {
    let port = match cron_port(ctx) {
        Ok(port) => port,
        Err(output) => return output,
    };
    match port.list() {
        Ok(tasks) => {
            let tasks: Vec<serde_json::Value> = tasks.iter().map(|task| task.to_json()).collect();
            ToolOutput::ok(serde_json::json!({ "tasks": tasks }))
        }
        Err(error) => cron_rejected(error),
    }
}

fn cron_task_pause(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let port = match cron_port(ctx) {
        Ok(port) => port,
        Err(output) => return output,
    };
    let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").trim();
    if id.is_empty() {
        return cron_rejected(cron::CronToolError::missing_id());
    }
    let paused = match args.get("paused").and_then(|v| v.as_bool()) {
        Some(value) => value,
        None => return cron_rejected(cron::CronToolError::missing_paused()),
    };
    match port.pause(id, paused) {
        Ok(outcome) => ToolOutput::ok(serde_json::json!({
            "id": outcome.id,
            "paused": outcome.paused,
            "effect": outcome.effect.as_str(),
            "skip_today": outcome.skip_today,
        })),
        Err(error) => cron_rejected(error),
    }
}

fn cron_task_remove(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let port = match cron_port(ctx) {
        Ok(port) => port,
        Err(output) => return output,
    };
    let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").trim();
    if id.is_empty() {
        return cron_rejected(cron::CronToolError::missing_id());
    }
    match port.remove(id) {
        Ok(outcome) => {
            if outcome.effect.is_active() {
                logging::cron_task_removed(&outcome.id, outcome.effect.as_str());
            }
            let mut receipt = serde_json::json!({
                "id": outcome.id,
                "effect": outcome.effect.as_str(),
            });
            if let Some(notice) = outcome.notice {
                receipt["notice"] = serde_json::json!(notice);
            }
            ToolOutput::ok(receipt)
        }
        Err(error) => cron_rejected(error),
    }
}

fn cron_task_confirm_script(
    args: &serde_json::Value,
    ctx: &ToolContext,
    revision: Option<&str>,
) -> ToolOutput {
    let port = match cron_port(ctx) {
        Ok(port) => port,
        Err(output) => return output,
    };
    let draft = cron::CronTaskDraft::from_args(args, &ctx.root.display().to_string());
    match port.confirm_script(draft, revision) {
        Ok(outcome) => ToolOutput::ok(serde_json::json!({
            "id": outcome.task.id,
            "script": outcome.task.script,
            "write_dirs": outcome.task.write_dirs,
            "net_hosts": outcome.task.net_hosts,
            "effect": outcome.effect.as_str(),
        })),
        Err(error) => cron_rejected(error),
    }
}

/// 落地位置回报工具（change add-cron-run-landing-dec22）：只有 cron 运行注入接收端，交互会话与
/// 子运行拿到的是清单外的工具名（回执 tool_unknown，运行继续、不挂起）。
///
/// 校验（vault 边界 + deny 闸 + 可读文件 + 形状）与诊断都在 `cron::validate_landing` 与端口的
/// `report` 实现里，这里只做参数映射与回执整形。
fn landing(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let port = match ctx.landing {
        Some(port) => port,
        None => {
            return ToolOutput::err(
                "tool_unknown",
                "回报落地位置只在定时任务运行里可用（交互会话与子代理不能回报）",
            );
        }
    };
    // path 必填且必须是字符串（类型不对就整笔拒绝，MUST NOT 静默当空串）。
    let Some(path) = args.get("path").and_then(|value| value.as_str()) else {
        return ToolOutput::err("landing_path_invalid", "path 必须是字符串");
    };
    // heading 可选，给出时必须是字符串（类型不对就整笔拒绝，MUST NOT 静默当 None）。
    let heading = match args.get("heading") {
        None | Some(serde_json::Value::Null) => None,
        Some(value) => match value.as_str() {
            Some(heading) => Some(heading),
            None => return ToolOutput::err("landing_path_invalid", "heading 若给出必须是字符串"),
        },
    };
    // line 可选，给出时必须是 ≥1 且不超 u32 的整数（超范围或类型不对就整笔拒绝，MUST NOT 截断）。
    let line = match args.get("line") {
        None | Some(serde_json::Value::Null) => None,
        Some(value) => match value.as_u64() {
            Some(line) if line >= 1 && line <= u32::MAX as u64 => Some(line as u32),
            _ => return ToolOutput::err("landing_path_invalid", "line 若给出必须是 ≥1 的整数"),
        },
    };
    match port.report(ctx.root, path, heading, line) {
        Ok(()) => ToolOutput::ok(serde_json::json!({ "reported": true })),
        Err(error) => ToolOutput::err(error.code, error.message),
    }
}

// ---------------------------------------------------------------------------
// 各工具实现
// ---------------------------------------------------------------------------

fn parse_args<T: for<'de> Deserialize<'de>>(args: &serde_json::Value) -> Result<T, ToolOutput> {
    serde_json::from_value(args.clone())
        .map_err(|e| ToolOutput::err("tool_args_invalid", format!("工具参数不是合法形状:{e}")))
}

#[derive(Deserialize)]
struct ReadArgs {
    path: String,
    offset: Option<usize>,
    limit: Option<usize>,
}

/// 单次读取的行数 / 字符上限（模型上下文有限，大文件走 offset/limit 翻页）。
const READ_MAX_LINES: usize = 2000;
const READ_MAX_CHARS: usize = 100_000;

fn vault_read(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let input = match parse_args::<ReadArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    // deny 闸（design §3）：命中与不存在同形（`fs_not_found`），正文不读。
    // 解析结果同时是账本键的来源（见 [`ledger_key`]）：同一次解析既过 deny 闸、也定键，
    // 不再按模型写的原样字符串记账。
    let resolved = match fs_io::resolve_in_vault_for_agent(ctx.root, &input.path) {
        Ok(resolved) => resolved,
        Err(e) => return ToolOutput::from_command_error(&e),
    };
    // 内容与读时 hash 取自**同一次读到的字节**（读账本的基准不能是另一次读：两次读之间文件被改，
    // 账本就会记下模型没看到的版本，之后的写入比对因此放行过期写）。
    let (content, read_revision) = match fs_io::read_text_snapshot(ctx.root, &input.path) {
        Ok(pair) => pair,
        Err(e) => return ToolOutput::from_command_error(&e),
    };
    // 行切分：结尾换行不产生空尾行（total_lines 才是真实行数）。
    let mut lines: Vec<&str> = content.split('\n').collect();
    if content.ends_with('\n') {
        lines.pop();
    }
    let start = input.offset.map(|o| o.saturating_sub(1)).unwrap_or(0);
    if start >= lines.len() && !lines.is_empty() {
        return ToolOutput::err(
            "read_out_of_range",
            format!("offset 超出文件行数（{} 行）", lines.len()),
        );
    }
    let window = input.limit.unwrap_or(READ_MAX_LINES).min(READ_MAX_LINES);
    let slice = &lines[start..lines.len().min(start + window)];
    let mut truncated = start + slice.len() < lines.len();
    // 逐行行号前缀（change number-vault-read-lines-dec19）：「右对齐的 1-based 文件行号 + →」，
    // 宽度取本窗口最大行号的位数；前缀只活在返回给模型的视图里，不落盘、不参与 vault_patch 匹配。
    // 字符级截断以整行为单位，不把某一行的前缀切成半截。
    let width = (start + slice.len()).max(1).to_string().len();
    let mut text = String::new();
    let mut used = 0usize;
    // 实际进入 content 的行数：字符截断后 to_line 按它计（翻页从 to_line + 1 续读不漏行）。
    let mut emitted = 0usize;
    for (i, line) in slice.iter().enumerate() {
        let numbered = format!("{:>width$}\u{2192}{}", start + i + 1, line, width = width);
        let cost = numbered.chars().count() + usize::from(i > 0);
        if used + cost > READ_MAX_CHARS {
            if i == 0 {
                // 单行本身超长：保留前缀，截正文。
                text = numbered.chars().take(READ_MAX_CHARS).collect();
                emitted = 1;
            }
            truncated = true;
            break;
        }
        if i > 0 {
            text.push('\n');
        }
        text.push_str(&numbered);
        used += cost;
        emitted += 1;
    }
    if let Some(ledger) = &ctx.reads {
        ledger
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(ledger_key(&resolved), read_revision);
    }
    ToolOutput::ok(serde_json::json!({
        "path": input.path,
        "content": text,
        "from_line": start + 1,
        "to_line": start + emitted,
        "total_lines": lines.len(),
        "truncated": truncated,
    }))
}

#[derive(Deserialize)]
struct SearchArgs {
    query: String,
    path_glob: Option<String>,
}

/// 搜索结果条数上限（超出标 truncated，模型可缩小 query）。
const SEARCH_MAX_MATCHES: usize = 50;
/// 命中行片段的展示上限。
const SEARCH_SNIPPET_CHARS: usize = 200;

fn vault_search(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let input = match parse_args::<SearchArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    if input.query.is_empty() {
        return ToolOutput::err("search_query_empty", "query 为空");
    }
    let entries = match fs_io::scan_workspace(ctx.root, ctx.policy) {
        Ok(entries) => entries,
        Err(e) => return ToolOutput::from_command_error(&e),
    };
    let needle = input.query.to_lowercase();
    let mut matches = Vec::new();
    let mut truncated = false;
    let denial = match DenyFilter::load(ctx.root) {
        Ok(filter) => filter,
        Err(output) => return output,
    };
    for entry in &entries {
        if entry.kind != fs_io::FsEntryKind::File || entry.lazy {
            continue; // 惰性条目不进搜索（与「不进索引」同口径）
        }
        // deny 路径既不读正文也不出现在结果里（design §3）；符号链接按真身判。
        if denial.denies(&entry.path, false) {
            continue;
        }
        if let Some(glob) = &input.path_glob {
            if !glob_match(glob, &entry.path) {
                continue;
            }
        }
        let Ok(content) = fs_io::read_text_file(ctx.root, &entry.path) else {
            continue; // 二进制 / 非 UTF-8：不是文本，跳过
        };
        for (index, line) in content.lines().enumerate() {
            if line.to_lowercase().contains(&needle) {
                if matches.len() >= SEARCH_MAX_MATCHES {
                    truncated = true;
                    break;
                }
                matches.push(serde_json::json!({
                    "path": entry.path,
                    "line": index + 1,
                    "snippet": snippet(line),
                }));
            }
        }
        if truncated {
            break;
        }
    }
    ToolOutput::ok(serde_json::json!({
        "matches": matches,
        "truncated": truncated,
    }))
}

fn snippet(line: &str) -> String {
    let line = line.trim();
    if line.chars().count() > SEARCH_SNIPPET_CHARS {
        format!(
            "{}…",
            line.chars().take(SEARCH_SNIPPET_CHARS).collect::<String>()
        )
    } else {
        line.to_string()
    }
}

#[derive(Deserialize)]
struct ListArgs {
    path: Option<String>,
    recursive: Option<bool>,
    path_glob: Option<String>,
    /// **有符号**接收（change add-harness-vault-workspace-list r3）：工具 schema 只声明
    /// `type: integer`、没有 `minimum`，所以 `limit: -1` 是合法调用，必须走到下面的 clamp
    /// （「小于 1 按 1」）。用 `usize` 会在 Serde 阶段就把负数打成 `tool_args_invalid`，
    /// 与已批准的 delta 冲突。
    limit: Option<i64>,
    cursor: Option<String>,
}

/// 单页条数的缺省 / 上限（change add-harness-vault-workspace-list design §5.1）：有界输出是合同
/// 的一部分——整棵 vault 树 MUST NOT 一次灌进上下文。
const LIST_DEFAULT_LIMIT: usize = 200;
const LIST_MAX_LIMIT: usize = 1000;

/// 目录 / 路径发现（change add-harness-vault-workspace-list design §5）。
///
/// 枚举直接复用 [`fs_io::scan_workspace`]：它已经实现了「全类型递归枚举、hidden 丢弃、lazy 行、
/// 用户规则与 path 排序」，并在递归途中逐层登记嵌套 `.gitignore`。自写子树遍历要么重读祖先规则、
/// 要么漏规则，两种都会造出第二套目录语义（REVIEW.md「同一语义两处真源」条）。
///
/// 本函数只做三件过滤：目录前缀（一层 / 递归）、`path_glob`、`cursor` 续读；返回条目只含
/// `path` 与 `kind`——不返回正文、大小或时间（有界、可预期、不让模型把结果当 `find` 用）。
fn vault_list(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let input = match parse_args::<ListArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    // `path` 按原字符串解释，**不 trim**（r4 同族）：macOS 文件名允许首尾空格，工具自己返回的
    // 条目 `path` 必须能原样作为下一次调用的 `path`（round-trip）；trim 会把「 spaced dir /x.md」
    // 指向另一个不存在的名字，静默换义。合法路径里不可能出现的空段与 `.` 段仍在下面清理。
    let raw = input.path.as_deref().unwrap_or("");
    // 绝对路径单独给码：工作区段已给出 vault 根，转换是机械的；接受两种写法会把路径歧义带进新
    // 工具的结果面（`path` 一律 vault 相对）。
    if raw.starts_with('/') {
        return ToolOutput::err(
            "list_path_absolute",
            format!("path 必须是 vault 相对路径（不要以 / 开头）：{raw}；vault 根见 system 的工作区段。"),
        );
    }
    // 词法清理：去掉空段与 `.` 段（`./notes`、`notes//` 与 `notes` 等价）。`..` 段保留，
    // 交给 `resolve_in_vault` 按逃逸拒绝——清理层 MUST NOT 让逃逸消失。
    let dir_rel = raw
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .collect::<Vec<_>>()
        .join("/");
    let dir_rel = dir_rel.as_str();
    // 目录校验：空 = vault 根（`resolve_in_vault` 对空串按非法路径处理，这里单独走根）；非空走与
    // 所有读取路径同源的 vault 内解析（逃逸 / 不存在 / 符号链接逃逸都由它兜）。
    if dir_rel.is_empty() {
        match ctx.root.canonicalize() {
            Ok(root) if root.is_dir() => {}
            Ok(_) => {
                return ToolOutput::err(
                    "fs_root_not_dir",
                    format!("vault 根不是目录：{}", ctx.root.display()),
                )
            }
            Err(e) => {
                return ToolOutput::err(
                    "fs_root_invalid",
                    format!("无法解析 vault 根 {}：{e}", ctx.root.display()),
                )
            }
        }
    } else {
        let resolved = match fs_io::resolve_in_vault_for_agent(ctx.root, dir_rel) {
            Ok(path) => path,
            Err(e) => return ToolOutput::from_command_error(&e),
        };
        if !resolved.is_dir() {
            return ToolOutput::err("list_not_a_directory", format!("{dir_rel} 不是目录"));
        }
    }
    let scanned = match fs_io::scan_workspace(ctx.root, ctx.policy) {
        Ok(entries) => entries,
        Err(e) => return ToolOutput::from_command_error(&e),
    };
    let recursive = input.recursive.unwrap_or(false);
    let denial = match DenyFilter::load(ctx.root) {
        Ok(filter) => filter,
        Err(output) => return output,
    };
    let prefix = if dir_rel.is_empty() {
        String::new()
    } else {
        format!("{dir_rel}/")
    };
    // 按 path 码点升序——`scan_workspace` 已排序，这里显式再排一次：排序是本工具的契约，不把
    // 「上游碰巧排过序」当保证（上游排序口径变化不该静默改写分页顺序）。
    let mut lines: Vec<(String, &'static str)> = scanned
        .iter()
        .filter_map(|entry| {
            let rel = entry.path.as_str();
            let tail = if prefix.is_empty() {
                rel
            } else {
                rel.strip_prefix(&prefix)?
            };
            if tail.is_empty() {
                return None; // 目录自身不是它的条目
            }
            if !recursive && tail.contains('/') {
                return None; // 默认只列一层
            }
            if let Some(glob) = &input.path_glob {
                if !glob_match(glob, rel) {
                    return None;
                }
            }
            // deny 路径（及其整棵子树）不出现在结果里（design §3）。
            if denial.denies(rel, entry.kind == fs_io::FsEntryKind::Dir) {
                return None;
            }
            let kind = match entry.kind {
                fs_io::FsEntryKind::Dir => "directory",
                fs_io::FsEntryKind::File => "file",
            };
            Some((rel.to_string(), kind))
        })
        .collect();
    lines.sort_by(|a, b| a.0.cmp(&b.0));
    // cursor = 工具自己返回的原始 `path`，**MUST NOT 做空白规范化**（r4）：macOS 文件名允许首尾
    // 空格，`trim` 会把 `a.md ` 改写成 `a.md`，使该条目再次满足 `>` 条件而重复返回；根目录下
    // 以空格开头的路径则会被跳过。这里只按原字符串判空 / 非空并做严格大于过滤。
    if let Some(cursor) = input.cursor.as_deref() {
        if !cursor.is_empty() {
            lines.retain(|(path, _)| path.as_str() > cursor);
        }
    }
    // 有符号 clamp 后再转 usize：负数 / 0 与超过上限的值都落到合同区间（r3）。转换只发生在
    // clamp 之后，`as usize` 因此恒为安全值（1..=LIST_MAX_LIMIT）。
    let limit = input
        .limit
        .unwrap_or(LIST_DEFAULT_LIMIT as i64)
        .clamp(1, LIST_MAX_LIMIT as i64) as usize;
    let truncated = lines.len() > limit;
    lines.truncate(limit);
    let next_cursor = truncated
        .then(|| lines.last().map(|(path, _)| path.clone()))
        .flatten();
    let entries: Vec<serde_json::Value> = lines
        .iter()
        .map(|(path, kind)| serde_json::json!({"path": path, "kind": kind}))
        .collect();
    let mut value = serde_json::json!({
        "path": dir_rel,
        "entries": entries,
        "truncated": truncated,
    });
    // 契约：只有还有下一页时才出现 next_cursor（`truncated: false` 时缺席，不是 null）。
    if let Some(cursor) = next_cursor {
        value["next_cursor"] = serde_json::json!(cursor);
    }
    ToolOutput::ok(value)
}

/// 朴素 glob：`*` 匹配任意字符序列（含 `/`），`?` 匹配单个字符。star 回溯迭代实现。
fn glob_match(pattern: &str, text: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let text: Vec<char> = text.chars().collect();
    let (mut p, mut t) = (0usize, 0usize);
    let (mut star_p, mut star_t) = (usize::MAX, 0usize);
    while t < text.len() {
        if p < pattern.len() && (pattern[p] == '?' || pattern[p] == text[t]) {
            p += 1;
            t += 1;
        } else if p < pattern.len() && pattern[p] == '*' {
            star_p = p;
            star_t = t;
            p += 1;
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

#[derive(Deserialize)]
struct PatchArgs {
    path: String,
    edits: Vec<PatchEdit>,
}

/// 内存内应用 edits（与 `fs_io::fs_patch_file` 同一唯一命中语义，预览与执行对齐）。
fn apply_edits(old: &str, edits: &[PatchEdit]) -> Result<String, ToolOutput> {
    if edits.is_empty() {
        return Err(ToolOutput::err("patch_invalid", "edits 为空"));
    }
    let mut content = old.to_string();
    for (index, edit) in edits.iter().enumerate() {
        if edit.old_string.is_empty() {
            return Err(ToolOutput::err(
                "patch_invalid",
                format!("第 {} 处编辑的 old_string 为空串", index + 1),
            ));
        }
        let hits = content.matches(edit.old_string.as_str()).count();
        if hits != 1 {
            return Err(ToolOutput::err(
                if hits == 0 {
                    "patch_not_found"
                } else {
                    "patch_not_unique"
                },
                format!(
                    "第 {} 处编辑的 old_string 在文件中命中 {} 次（要求恰好 1 次），已拒绝整组编辑",
                    index + 1,
                    hits
                ),
            ));
        }
        content = content.replacen(edit.old_string.as_str(), &edit.new_string, 1);
    }
    Ok(content)
}

/// `expected_revision`：批准档传预览时刻的基准 revision（批准窗 CAS）；None（allow 档）
/// 取执行时刻当前值。fs_patch_file 内部对账，不一致即 document_conflict。
fn vault_patch(
    args: &serde_json::Value,
    ctx: &ToolContext,
    expected_revision: Option<&str>,
) -> ToolOutput {
    let input = match parse_args::<PatchArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    // 账本键取闸的解析结果（见 [`ledger_key`]）：`notes//a.md` / `notes/./a.md` / 大小写变体与
    // `notes/a.md` 落到同一个键，读后被外部改写的冲突信号不再因写法不同而丢失。
    let resolved = match gate_existing_target(ctx, &input.path) {
        Ok(resolved) => resolved,
        Err(output) => return output,
    };
    let key = ledger_key(&resolved);
    let read_hash = ctx.reads.as_ref().and_then(|ledger| {
        ledger
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&key)
            .cloned()
    });
    let current = match fs_io::file_revision(ctx.root, &input.path) {
        Ok(revision) => revision,
        Err(e) => return ToolOutput::from_command_error(&e),
    };
    // 读时 hash 写时比对（批准档与放行档同一规则，design D6）：基准优先取本会话读到该路径时的
    // hash；没有读记录（凭搜索结果直接改）回落批准窗的预览基准；allow 档两者都没有时才取执行
    // 时刻值（此时 current == revision，不会误报）。
    let baseline = read_hash
        .clone()
        .or_else(|| expected_revision.map(str::to_string))
        .unwrap_or_else(|| current.clone());
    if read_hash.is_some() && baseline != current {
        let mut output = ToolOutput::err(
            "document_conflict",
            format!(
                "写入被拒：文件 {} 在你读取之后已被修改（读时 {} → 当前 {}），未写入任何内容。请重新读取该文件，基于最新内容重新提出修改；新的修改需要重新审批。",
                input.path,
                short_hash(&baseline),
                short_hash(&current),
            ),
        );
        output.value["read_hash"] = serde_json::json!(short_hash(&baseline));
        output.value["current_hash"] = serde_json::json!(short_hash(&current));
        return output;
    }
    match fs_io::fs_patch_file(ctx.root, ctx.policy, &input.path, &input.edits, &baseline) {
        Ok(new_revision) => {
            if let Some(ledger) = &ctx.reads {
                ledger
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .insert(key, new_revision.clone());
            }
            ToolOutput::ok(serde_json::json!({
                "path": input.path,
                "revision": new_revision,
            }))
        }
        Err(e) => ToolOutput::from_command_error(&e),
    }
}

#[derive(Deserialize)]
struct CreateArgs {
    path: String,
    content: String,
}

fn vault_create(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let input = match parse_args::<CreateArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    // 目标闸在任何副作用（自动补建父目录）之前（design §3）。
    if let Err(output) = gate_new_target(ctx, &input.path) {
        return output;
    }
    match fs_io::vault_create_file(ctx.root, ctx.policy, &input.path, &input.content) {
        Ok(path) => ToolOutput::ok(serde_json::json!({ "path": path })),
        Err(e) => ToolOutput::from_command_error(&e),
    }
}

#[derive(Deserialize)]
struct MoveArgs {
    path: String,
    new_path: String,
}

fn vault_move(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let input = match parse_args::<MoveArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    if let Err(output) = gate_existing_target(ctx, &input.path) {
        return output;
    }
    if let Err(output) = gate_subtree(ctx, &input.path) {
        return output;
    }
    if let Err(output) = gate_new_target(ctx, &input.new_path) {
        return output;
    }
    match fs_io::fs_move_entry(ctx.root, ctx.policy, &input.path, &input.new_path) {
        Ok(path) => ToolOutput::ok(serde_json::json!({ "path": path })),
        Err(e) => ToolOutput::from_command_error(&e),
    }
}

#[derive(Deserialize)]
struct DeleteArgs {
    path: String,
}

/// vault_delete：**只有移入系统废纸篓一条路径**（`trash_entry`），本工具集里物理上做不到
/// 永久删除（design §5.3）。失败不留半删除状态（`trash` crate 的单次系统调用语义）。
/// `hidden` 档命中的路径在 `trash_entry` 里被拒（树里没有行 ⇒ 没有正当删除入口）。
fn vault_delete(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let input = match parse_args::<DeleteArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    if let Err(output) = gate_existing_target(ctx, &input.path) {
        return output;
    }
    if let Err(output) = gate_subtree(ctx, &input.path) {
        return output;
    }
    match fs_io::trash_entry(ctx.root, ctx.policy, &input.path) {
        Ok(()) => ToolOutput::ok(serde_json::json!({ "path": input.path })),
        Err(e) => ToolOutput::from_command_error(&e),
    }
}

#[derive(Deserialize)]
struct SkillArgs {
    name: String,
    file: Option<String>,
}

/// skill_load 内容上限（SKILL.md 是教模型用法的文本，远超此上限基本是读错文件）。
const SKILL_MAX_BYTES: u64 = 200 * 1024;

#[cfg(test)]
static SKILL_CONTENT_LOADS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
#[cfg(test)]
static SKILL_CONTENT_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
pub(crate) fn skill_content_test_lock() -> std::sync::MutexGuard<'static, ()> {
    SKILL_CONTENT_TEST_LOCK
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
pub(crate) fn reset_skill_content_load_count() {
    SKILL_CONTENT_LOADS.store(0, std::sync::atomic::Ordering::SeqCst);
}

#[cfg(test)]
pub(crate) fn skill_content_load_count() -> usize {
    SKILL_CONTENT_LOADS.load(std::sync::atomic::Ordering::SeqCst)
}

/// 两个入口共用的执行期正文加载器。发现期元数据读取不经过这里；拒绝路径测试
/// 因而只计数本函数，不虚称整个发现过程零 IO。
///
/// 路径解析（change add-vault-permission-policy-dec12，design §3）：先 canonicalize，再做
/// **skill 根内判定**（符号链接指向技能目录之外 ⇒ `skill_path_escape`——此前只有词法判定，
/// 技能目录内放一条指向任意处的符号链接即可逃逸）与 **deny 判定**（命中按「文件不存在」，与真
/// 缺文件同形）。`vault_root` 是当前 vault 根（deny 的参照物）。
pub(crate) fn load_skill_file(skill: &SkillEntry, file: &str, vault_root: &Path) -> ToolOutput {
    #[cfg(test)]
    SKILL_CONTENT_LOADS.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let relative = Path::new(file);
    if relative.is_absolute()
        || relative.components().any(|c| {
            matches!(
                c,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        })
    {
        return ToolOutput::err(
            "skill_path_escape",
            format!("skill_load 的文件必须限定在技能目录内：{file}"),
        );
    }
    let missing = || {
        ToolOutput::err(
            "skill_file_missing",
            format!("技能 {} 里没有文件 {file}", skill.name),
        )
    };
    // 内置 Skill 是嵌入文本（SKILL.md + 资源表）：没有磁盘目录，也就没有目录逃逸 / deny 面。
    if skill.source == super::context::SkillSource::Builtin {
        let body = if file == "SKILL.md" {
            Some(super::context::BUILTIN_LUMIR_SKILL)
        } else {
            super::context::BUILTIN_LUMIR_RESOURCES
                .iter()
                .find(|(path, _)| *path == file)
                .map(|(_, text)| *text)
        };
        return match body {
            Some(content) => skill_output(skill, file, content, builtin_resources()),
            None => missing(),
        };
    }
    let joined = skill.dir.join(relative);
    let (Ok(target), Ok(skill_root)) = (joined.canonicalize(), skill.dir.canonicalize()) else {
        return missing();
    };
    if !target.starts_with(&skill_root) {
        return ToolOutput::err(
            "skill_path_escape",
            format!("skill_load 的文件必须限定在技能目录内：{file}"),
        );
    }
    if crate::policy::path_denied_if_inside(vault_root, &target) {
        return missing();
    }
    let metadata = match std::fs::metadata(&target) {
        Ok(metadata) if metadata.is_file() => metadata,
        _ => return missing(),
    };
    if metadata.len() > SKILL_MAX_BYTES {
        return ToolOutput::err(
            "skill_too_large",
            format!("{file} 超过 {}KB 上限", SKILL_MAX_BYTES / 1024),
        );
    }
    match std::fs::read_to_string(&target) {
        Ok(content) => skill_output(
            skill,
            file,
            &content,
            disk_resources(&skill_root, vault_root),
        ),
        Err(e) => ToolOutput::err("skill_read_failed", format!("读取 {file} 失败：{e}")),
    }
}

/// 资源清单条目数上限 / 遍历深度上限（清单只是给模型的目录，不是全量索引）。
const SKILL_RESOURCES_MAX: usize = 100;
const SKILL_RESOURCES_DEPTH: usize = 4;

/// skill_load 回执：正文 + `base`（相对路径的基准标识）+ `resources`（Skill 目录里除 SKILL.md 外的文件，
/// 相对路径 + 字节数，可用同一工具的 `file` 参数读取）。
fn skill_output(
    skill: &SkillEntry,
    file: &str,
    content: &str,
    resources: Vec<(String, u64)>,
) -> ToolOutput {
    let base = match skill.source {
        super::context::SkillSource::Builtin => format!("builtin:{}", skill.name),
        super::context::SkillSource::User => format!("user:{}", skill.name),
        super::context::SkillSource::Vault => format!("vault:.agents/skills/{}", skill.name),
    };
    ToolOutput::ok(serde_json::json!({
        "name": skill.name,
        "file": file,
        "base": base,
        "resources": resources.iter().map(|(path, bytes)| serde_json::json!({"path": path, "bytes": bytes})).collect::<Vec<_>>(),
        "content": content,
    }))
}

fn builtin_resources() -> Vec<(String, u64)> {
    super::context::BUILTIN_LUMIR_RESOURCES
        .iter()
        .map(|(path, text)| (path.to_string(), text.len() as u64))
        .collect()
}

/// 磁盘 Skill 的资源清单：只列真身在 Skill 目录内、非隐藏、非 deny 的普通文件（符号链接逃逸与 `read` 同口径不列）。
fn disk_resources(skill_root: &Path, vault_root: &Path) -> Vec<(String, u64)> {
    fn walk(
        dir: &Path,
        rel: &str,
        depth: usize,
        skill_root: &Path,
        vault_root: &Path,
        out: &mut Vec<(String, u64)>,
    ) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            if out.len() >= SKILL_RESOURCES_MAX {
                return;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            let path = entry.path();
            let Ok(real) = path.canonicalize() else {
                continue;
            };
            if !real.starts_with(skill_root)
                || crate::policy::path_denied_if_inside(vault_root, &real)
            {
                continue;
            }
            let rel_path = if rel.is_empty() {
                name
            } else {
                format!("{rel}/{name}")
            };
            if real.is_dir() {
                if depth + 1 < SKILL_RESOURCES_DEPTH {
                    walk(&path, &rel_path, depth + 1, skill_root, vault_root, out);
                }
            } else if let Ok(meta) = std::fs::metadata(&real) {
                if meta.is_file() && rel_path != "SKILL.md" {
                    out.push((rel_path, meta.len()));
                }
            }
        }
    }
    let mut out = Vec::new();
    walk(skill_root, "", 0, skill_root, vault_root, &mut out);
    out
}

pub(crate) fn load_explicit_skill(skill: &SkillEntry, vault_root: &Path) -> ToolOutput {
    load_skill_file(skill, "SKILL.md", vault_root)
}

fn skill_load(args: &serde_json::Value, ctx: &ToolContext) -> ToolOutput {
    let input = match parse_args::<SkillArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    if input.name.is_empty()
        || input.name.starts_with('.')
        || input.name.contains('/')
        || input.name.contains('\\')
        || input.name == ".."
    {
        return ToolOutput::err(
            "skill_name_invalid",
            format!(
                "技能名不合法（必须是 Skill 根下的单段目录名）：{}",
                input.name
            ),
        );
    }
    let Some(skill) = ctx.skills.iter().find(|s| s.name == input.name) else {
        let available: Vec<&str> = ctx.skills.iter().map(|s| s.name.as_str()).collect();
        return ToolOutput::err(
            "skill_not_found",
            format!(
                "技能 {} 不存在（可用：{}）",
                input.name,
                available.join(", ")
            ),
        );
    };
    if !skill.invocation.valid {
        return ToolOutput::err(
            "skill_invocation_invalid",
            format!("技能 {} 的调用元数据非法", input.name),
        );
    }
    if !skill.invocation.model_invocable {
        return ToolOutput::err(
            "skill_model_invocation_disabled",
            format!("技能 {} 只允许用户显式选择", input.name),
        );
    }
    load_skill_file(skill, input.file.as_deref().unwrap_or("SKILL.md"), ctx.root)
}

#[derive(Deserialize)]
struct CliArgs {
    command: String,
    #[serde(default)]
    args: Vec<String>,
    /// 用途说明（change add-harness-permission-modes，design §3.4）：schema 必填，但这里收成
    /// 缺省空串——缺省与空白由 [`check_purpose`] 在判定管线之前按统一信封拒绝（走 serde 必填
    /// 会得到泛泛的 `tool_args_invalid`，模型拿不到「补填用途」这条人话指引）。
    #[serde(default)]
    purpose: String,
}

/// CLI 输出单侧截断上限（超出标 truncated）。
const CLI_MAX_CHARS: usize = 10_000;
/// CLI 超时（毫秒）：**整次调用**的截止时间（change fix-cli-run-timeout-whole-call-dec08）——
/// 从 spawn 起算，覆盖「直接子进程退出」与「输出管道读到 EOF」两件事；到点仍未双双完成就清理
/// 整个进程组并回送 `cli_timeout`（无 tokio 的条件变量替代：主路径按 20ms 轮询）。
const CLI_TIMEOUT_MS: u128 = 60_000;
/// 主路径单次等待读线程回传的上限，也是 `try_wait` 的轮询间隔。
const CLI_POLL_INTERVAL: std::time::Duration = std::time::Duration::from_millis(20);

/// 登录 shell PATH 解析超时（change harness-cli-login-shell-path）：解析在独立子进程里跑，
/// 用户的 zsh / bash 启动文件可能挂住（交互式读 stdin、慢插件），超时即放弃、回退继承 PATH。
const SHELL_PATH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);
/// PATH 解析的夹取标记：启动文件（starship / pyenv / zoxide 的 init）会往 stdout 打杂输出，
/// 用一对标记把真正的 PATH 夹在中间再切出来——比「取整行」更抗尾部杂输出。
const PATH_MARKER_START: &str = "__LUMIR_PATH_START__";
const PATH_MARKER_END: &str = "__LUMIR_PATH_END__";

/// 会话内首次 cli_run 时解析一次的登录 shell PATH（含失败结果）。
/// 惰性初始化（不拖慢 app 启动）、进程内单例；失败也缓存，避免每条命令都重试一遍超时。
static CLI_PATH: OnceLock<Option<String>> = OnceLock::new();

/// cli_run 子进程要用的 PATH：解析到登录 shell 的完整 PATH 就注入，否则返回 None
/// （不改子进程环境，照常继承 app 自身的 PATH——回退语义）。
fn cli_path() -> Option<String> {
    CLI_PATH
        .get_or_init(|| {
            let inherited = std::env::var("PATH").ok();
            merge_paths(resolve_login_shell_path().as_deref(), inherited.as_deref())
        })
        .clone()
}

/// 经用户登录 shell 解析完整 PATH。shell 取 `$SHELL`（缺失或空白时回落 `/bin/zsh`）。
fn resolve_login_shell_path() -> Option<String> {
    let shell = std::env::var("SHELL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "/bin/zsh".to_string());
    resolve_path_via_shell(Path::new(&shell), SHELL_PATH_TIMEOUT)
}

/// 已知 shell 的「登录 + 交互」旗标。zsh 的 `-l -c` 只读登录启动文件、`-i -c` 只读交互
/// 启动文件——实证（2026-10-12，本机 zsh，见 change harness-cli-login-shell-path）PATH 增补
/// 同时定义在两者里，只取其一都拿不全，故用 `-l -i -c` 同时加载。其余 shell（fish / nu 等）
/// 的启动文件与旗标语义不同，不猜——返回 None 即回落继承 PATH。
fn login_shell_flags(shell: &Path) -> Option<[&'static str; 3]> {
    match shell.file_name().and_then(|name| name.to_str()) {
        Some("zsh") | Some("bash") => Some(["-l", "-i", "-c"]),
        _ => None,
    }
}

/// 起 `shell -l -i -c '<只打印 PATH 的命令>'` 取 PATH。整个解析受 `timeout` 约束：
/// 超时 / 进程错误 / 标记缺失或为空白，一律返回 None（不把「读不到」当空串）。
fn resolve_path_via_shell(shell: &Path, timeout: std::time::Duration) -> Option<String> {
    let flags = login_shell_flags(shell)?;
    let script = format!("printf '%s%s%s' '{PATH_MARKER_START}' \"$PATH\" '{PATH_MARKER_END}'");
    let mut child = std::process::Command::new(shell)
        .args(flags)
        .arg(&script)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    // 读管道放独立线程（阻塞 read 等 EOF），结果经通道回传；主路径只做截止时间轮询，
    // 且只 recv_timeout 到截止时间——孙进程占着管道不放也不会把解析拖过 timeout。
    let mut stdout = child.stdout.take()?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf);
        let _ = tx.send(buf);
    });
    let deadline = std::time::Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if std::time::Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            Err(_) => {
                let _ = child.kill();
                return None;
            }
        }
    }
    let _ = child.wait();
    let remaining = deadline.saturating_duration_since(std::time::Instant::now());
    let output = rx
        .recv_timeout(remaining.max(std::time::Duration::from_millis(1)))
        .ok()?;
    parse_marked_path(&String::from_utf8_lossy(&output))
}

/// 从（可能夹带启动文件杂输出的）shell 输出里切出夹在标记之间的 PATH。标记缺失或中间为空白
/// 时返回 None。
fn parse_marked_path(output: &str) -> Option<String> {
    let start = output.find(PATH_MARKER_START)? + PATH_MARKER_START.len();
    let rest = &output[start..];
    let end = rest.find(PATH_MARKER_END)?;
    let path = rest[..end].trim();
    if path.is_empty() {
        None
    } else {
        Some(path.to_string())
    }
}

/// 决策：解析到 PATH ⇒ 「解析结果在前 + 应用继承到的额外目录去重追加在后」；
/// 解析失败（None / 空白）⇒ None（不改子进程环境，回退继承 app 的 PATH）。
/// 解析结果优先，是为了让用户 shell 的语义胜出；追加继承里的额外目录，是为了不丢
/// app 启动上下文（如 dev 工具链）注入的目录。
fn merge_paths(resolved: Option<&str>, inherited: Option<&str>) -> Option<String> {
    let resolved = resolved.map(str::trim).filter(|s| !s.is_empty())?;
    let mut segments: Vec<&str> = Vec::new();
    for segment in resolved
        .split(':')
        .chain(inherited.into_iter().flat_map(|value| value.split(':')))
    {
        if segment.is_empty() || segments.contains(&segment) {
            continue;
        }
        segments.push(segment);
    }
    Some(segments.join(":"))
}

/// 提权路径与 vault 注册表的关系检查（见 [`super::sandbox_spec::escalation_conflict`]）。读不到注册表 ⇒ fail-closed 拒绝；
/// 当前 vault 的策略读不出时按「没有写授权」处理（更严）。
fn escalation_vs_registry(canonical: &Path, root: &Path) -> Option<String> {
    let registry = match super::sandbox_spec::registered_roots() {
        Ok(registry) => registry,
        Err(_) => return Some("读不到 vault 注册表，无法确认这条路径不属于其他 vault".to_string()),
    };
    let current = std::fs::canonicalize(root).ok()?;
    let grants: Vec<std::path::PathBuf> = crate::policy::Policy::load(root)
        .map(|policy| {
            policy
                .grants()
                .iter()
                .filter(|g| g.access == crate::policy::GrantAccess::Write)
                .filter_map(|g| {
                    super::sandbox::canonicalize_lenient(Path::new(
                        &crate::policy::normalize_grant_path(&g.path),
                    ))
                    .ok()
                })
                .collect()
        })
        .unwrap_or_default();
    super::sandbox_spec::escalation_conflict(canonical, &current, &registry, &grants)
}

/// `cli_run` 的 `escalate` 申请（已通过 [`cli_escalation`] 校验）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Escalation {
    /// 规范化后的绝对路径（目录按子树）。
    pub write_paths: Vec<std::path::PathBuf>,
    pub justification: String,
}

/// 解析并校验 `cli_run` 的 `escalate` 入参：缺省 / `null` ⇒ `Ok(None)`。形状错误回 `cli_escalate_invalid`
/// （人话说明，模型修正后重发）。校验项：对象、`write_paths` 非空绝对路径数组（不含 `..`）、`justification` 非空；
/// 路径 MUST NOT 落在任何 `.lumir/` 目录里，也 MUST NOT 落在当前 vault 的 deny 路径里（提权只放宽写，
/// 不解除 deny——ADR 0011 不变量 1）。其他已登记 vault 的 deny 在 spawn 时再按 spec 复核。
pub fn cli_escalation(
    args: &serde_json::Value,
    root: &Path,
) -> Result<Option<Escalation>, ToolOutput> {
    let Some(raw) = args.get("escalate").filter(|v| !v.is_null()) else {
        return Ok(None);
    };
    let invalid = |message: String| ToolOutput::err("cli_escalate_invalid", message);
    let Some(object) = raw.as_object() else {
        return Err(invalid(
            "escalate 必须是对象：{ write_paths: [绝对路径…], justification: 理由 }".to_string(),
        ));
    };
    let justification = object
        .get("justification")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    if justification.is_empty() {
        return Err(invalid(
            "escalate.justification 必填：用一句话说明为什么要写这些路径（审查模型与用户都会看到）"
                .to_string(),
        ));
    }
    let Some(items) = object.get("write_paths").and_then(|v| v.as_array()) else {
        return Err(invalid(
            "escalate.write_paths 必须是绝对路径数组".to_string(),
        ));
    };
    if items.is_empty() {
        return Err(invalid("escalate.write_paths 不能为空".to_string()));
    }
    let mut paths = Vec::with_capacity(items.len());
    for item in items {
        let Some(text) = item.as_str() else {
            return Err(invalid(
                "escalate.write_paths 的每一项必须是字符串".to_string(),
            ));
        };
        if let Err(reason) = crate::policy::validate_grant_path(text) {
            return Err(invalid(format!(
                "escalate.write_paths 的路径 {text} 非法：{reason}"
            )));
        }
        let normalized = crate::policy::normalize_grant_path(text);
        let canonical =
            super::sandbox::canonicalize_lenient(Path::new(&normalized)).map_err(|e| {
                invalid(format!(
                    "escalate.write_paths 的路径 {text} 无法规范化：{}",
                    e.reason
                ))
            })?;
        if canonical.components().any(|c| {
            crate::policy::names_equivalent(
                &c.as_os_str().to_string_lossy(),
                crate::policy::POLICY_DIR_REL,
            )
        }) {
            return Err(invalid(format!(
                "escalate.write_paths 不能涉及 .lumir/（{text}）：策略目录对命令永远只读"
            )));
        }
        if crate::policy::path_denied_if_inside(root, &canonical) {
            return Err(invalid(format!(
                "escalate.write_paths 不能涉及 vault 的 deny 路径（{text}）：提权只放宽写，不解除 deny"
            )));
        }
        if let Some(reason) = escalation_vs_registry(&canonical, root) {
            return Err(invalid(format!(
                "escalate.write_paths 的路径 {text} 不能提权：{reason}"
            )));
        }
        paths.push(canonical);
    }
    Ok(Some(Escalation {
        write_paths: paths,
        justification: justification.to_string(),
    }))
}

fn cli_run(args: &serde_json::Value, ctx: &ToolContext, aborted: &dyn Fn() -> bool) -> ToolOutput {
    cli_run_within(args, ctx, CLI_TIMEOUT_MS, aborted)
}

/// `cli_run` 的实现体；`timeout_ms` 是整次调用的截止时间（生产恒为 [`CLI_TIMEOUT_MS`]，参数化只为
/// 让测试用短超时覆盖「孙进程握管道」路径，不对模型暴露）。`aborted` 是「本轮已停止」的判据——
/// 翻真即与超时共用同一条清理路径（[`kill_cli_process_group`]），立即回送 `turn_aborted`。
fn cli_run_within(
    args: &serde_json::Value,
    ctx: &ToolContext,
    timeout_ms: u128,
    aborted: &dyn Fn() -> bool,
) -> ToolOutput {
    // 沙箱输入（change add-cli-run-sandbox-dec12）：当前 vault 的策略 + 注册表 + grants 装配成 spec。
    // 策略非法 ⇒ policy_invalid（fail-closed，与其余 vault 工具同口径）；其余装配失败 ⇒ 沙箱不可用。
    let plan = match super::sandbox_spec::prepare(ctx.root) {
        Ok(plan) => plan,
        Err(super::sandbox_spec::PrepareError::PolicyInvalid(error)) => {
            return policy_invalid_output(&error)
        }
        Err(super::sandbox_spec::PrepareError::Unavailable(error)) => {
            return ToolOutput::err("cli_sandbox_unavailable", error.user_message())
        }
    };
    cli_run_sandboxed(
        args,
        ctx,
        timeout_ms,
        aborted,
        &plan.spec,
        super::sandbox::default_backend(),
    )
}

/// `cli_run_within` 的实体：沙箱 spec 与后端由调用方给出（生产走 [`cli_run_within`]，
/// 沙箱行为测试直接传真实后端）。命令经 [`super::sandbox::plan_launch`] 包装后才 spawn；包装失败即
/// `cli_sandbox_unavailable`，命令不执行。
pub(crate) fn cli_run_sandboxed(
    args: &serde_json::Value,
    ctx: &ToolContext,
    timeout_ms: u128,
    aborted: &dyn Fn() -> bool,
    spec: &super::sandbox::SandboxSpec,
    backend: &dyn super::sandbox::SandboxBackend,
) -> ToolOutput {
    cli_run_sandboxed_notify(args, ctx, timeout_ms, aborted, spec, backend, &|| {})
}

/// 解释器（命令名）能否在 cli_run 子进程会用的 PATH 上解析到可执行文件（脚本执行者发起前检查；
/// 与 [`cli_run_sandboxed`] 同一个 PATH 来源）。
pub(crate) fn cli_interpreter_available(name: &str) -> bool {
    use std::os::unix::fs::PermissionsExt;
    if name.is_empty() || name.contains('/') {
        return false;
    }
    let path = cli_path()
        .or_else(|| std::env::var("PATH").ok())
        .unwrap_or_default();
    std::env::split_paths(&path).any(|dir| {
        std::fs::metadata(dir.join(name))
            .map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    })
}

/// 同 [`cli_run_sandboxed`]，另在子进程 spawn 成功后、等待之前调用 `on_spawned`（脚本执行者据此
/// 标记「已发起」）。模型工具路径经上面的薄包装传空回调，行为不变。
pub(crate) fn cli_run_sandboxed_notify(
    args: &serde_json::Value,
    ctx: &ToolContext,
    timeout_ms: u128,
    aborted: &dyn Fn() -> bool,
    spec: &super::sandbox::SandboxSpec,
    backend: &dyn super::sandbox::SandboxBackend,
    on_spawned: &dyn Fn(),
) -> ToolOutput {
    let input = match parse_args::<CliArgs>(args) {
        Ok(input) => input,
        Err(output) => return output,
    };
    if input.command.trim().is_empty() {
        return ToolOutput::err("cli_command_empty", "command 为空");
    }
    // 提权申请（change replace-permission-modes-with-review-tiers-dec12 design §3）：形状与 deny / `.lumir` 校验在
    // 判定之前后也要在这里复核一次（执行层不信任调用链）。只在严格级别生效，且**只对这一次调用**：
    // 放宽后的 spec 是本函数里的局部副本，不回写、不缓存。
    let escalation = match cli_escalation(args, ctx.root) {
        Ok(escalation) => escalation,
        Err(output) => return output,
    };
    let mut escalated_spec: Option<super::sandbox::SandboxSpec> = None;
    let mut escalate_note: Option<&'static str> = None;
    // 判定时读到的沙箱级别（`permissions::stamp_judged_sandbox` 盖章）：判定读到非 strict 时 escalate 是被忽略、
    // 免审放行的；此时即便执行时策略已变成 strict，提权也不得生效——否则它没经过审查 / 批准（P3-5）。
    let judged_non_strict = args
        .get(super::permissions::JUDGED_SANDBOX_FIELD)
        .and_then(|v| v.as_str())
        .is_some_and(|level| level != "strict");
    if let Some(escalation) = &escalation {
        if judged_non_strict {
            escalate_note = Some(
                "判定时沙箱级别不是 strict，这次 escalate 没有经过审查 / 批准，已忽略；请重新发起",
            );
        } else if spec.level == super::sandbox::SandboxLevel::Strict {
            // 其他已登记 vault（未授权者）与被授权 vault 的 deny 在 spec 里：提权路径落进去即拒绝。
            for path in &escalation.write_paths {
                let hit = spec.deny_read.iter().any(|entry| {
                    super::sandbox::canonicalize_lenient(&entry.path)
                        .map(|deny| {
                            path.starts_with(&deny)
                                && !entry.except.iter().any(|except| {
                                    super::sandbox::canonicalize_lenient(except)
                                        .map(|e| path.starts_with(e))
                                        .unwrap_or(false)
                                })
                        })
                        .unwrap_or(true)
                });
                if hit {
                    return ToolOutput::err(
                        "cli_escalate_invalid",
                        format!(
                            "escalate.write_paths 不能涉及 deny 路径或未授权的其他 vault（{}）：提权只放宽写，不解除 deny",
                            path.display()
                        ),
                    );
                }
            }
            let mut owned = spec.clone();
            owned.escalate_write = escalation.write_paths.clone();
            escalated_spec = Some(owned);
        } else {
            escalate_note = Some("沙箱级别不是 strict（写入不受沙箱限制），escalate 已忽略");
        }
    }
    let spec = escalated_spec.as_ref().unwrap_or(spec);
    // 沙箱包装（change add-cli-run-sandbox-dec12 design §1）：规则生成 / 启动器缺失都在这里 fail-closed。
    // 登录 shell PATH 解析（下方 [`cli_path`]）不受模型控制，留在沙箱外。
    let plan = match super::sandbox::plan_launch(
        backend,
        spec,
        std::ffi::OsStr::new(&input.command),
        &input.args,
    ) {
        Ok(plan) => plan,
        Err(e) => return ToolOutput::err("cli_sandbox_unavailable", e.user_message()),
    };
    let mut command = std::process::Command::new(&plan.program);
    command
        .args(&plan.args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // 工作区合同（change add-harness-vault-workspace-list design §3）：每个子进程**单独**以当前
        // vault 为工作目录，并同步 PWD——「相对路径 = vault 内路径」这条事实在子进程里成立，
        // `pwd` 因此返回当前 vault。刻意不用 `std::env::set_current_dir`：主进程 cwd 是全局状态，
        // 多 vault / 子代理 / 后台运行会互相污染。也不给模型可填的 `cwd` 参数（外部目标用绝对路径）。
        .current_dir(ctx.root)
        .env("PWD", ctx.root);
    // 注入型环境变量的防御性清空（change readonly-allowlist-tightening-oct23 取值 D3）：
    // `RIPGREP_CONFIG_PATH` 能给 rg 注入 `--pre`、`LESSOPEN` / `LESSCLOSE` 能让 less 执行
    // 过滤器、`GREP_OPTIONS` 能给 grep 塞旗标。这些变量由 app 进程继承、模型不能设置，
    // **不是 argv 判据的一部分**（spec 不依赖它）——这里清空是给未来的 spawn 形态变化留防线。
    for name in [
        "RIPGREP_CONFIG_PATH",
        "LESSOPEN",
        "LESSCLOSE",
        "GREP_OPTIONS",
    ] {
        command.env_remove(name);
    }
    // 登录 shell PATH（change harness-cli-login-shell-path）：只在解析到结果时注入，
    // 解析失败什么都不做、子进程照常继承 app 的 PATH。权限判定不在此处、不受影响。
    if let Some(path) = cli_path() {
        command.env("PATH", path);
    }
    // 独立进程组（change fix-cli-run-timeout-whole-call-dec08）：子进程自成一组（pgid = 它的 pid），
    // 它启动的后台进程默认留在同一组里，超时时才能 `killpg` 整组清理，而不是只杀直接子进程。
    // 代价（仅限从终端起的 dev 实例）：子进程不再属于终端的前台进程组，Ctrl-C 结束 dev app 时
    // 不会随之结束它；app 一起没了，也就没有超时来清理——正在运行的进程组会跑到自己退出为止。
    // GUI 启动的 app 没有控制终端，不受影响。
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = match command.spawn() {
        Ok(child) => child,
        // 启动器本身起不来（沙箱包装下）：命令没有执行，按沙箱不可用处理。
        Err(e) if plan.sandboxed => {
            return ToolOutput::err(
                "cli_sandbox_unavailable",
                super::sandbox::SandboxError::new(format!("无法启动沙箱启动器：{e}"))
                    .user_message(),
            )
        }
        Err(e) => {
            return ToolOutput::err(
                "cli_spawn_failed",
                format!("无法启动 {}：{e}", input.command),
            )
        }
    };
    on_spawned();
    let started = std::time::Instant::now();
    // 管道 draining 必须在独立线程（阻塞 read 等 EOF），但读线程只经通道回传——主路径从不 join 它们：
    // 孙进程若握着管道，线程会一直阻塞到孙进程退出，join 就会把整次调用拖过超时。超时后主路径
    // 直接丢下通道返回；整组被 killpg 后管道随之关闭，线程自行读到 EOF 退出。
    let (tx, rx) = std::sync::mpsc::channel::<(CliStream, Vec<u8>)>();
    spawn_cli_reader(
        child.stdout.take().expect("piped"),
        CliStream::Stdout,
        tx.clone(),
    );
    spawn_cli_reader(child.stderr.take().expect("piped"), CliStream::Stderr, tx);
    let mut stdout_buf: Vec<u8> = Vec::new();
    let mut stderr_buf: Vec<u8> = Vec::new();
    let mut open_streams = 2;
    // 直接子进程是否已退出：只探测、**不回收**（见 [`poll_cli_child_exited`]）——僵尸占着 pid，
    // 进程组的组号在 killpg 之前不会被复用；回收推迟到 killpg 之后 / 正常完成时。
    let mut child_exited = false;
    // 整次调用的完成条件 = 直接子进程已退出 **且** 两条管道都读到 EOF；截止时间同时管这两件事。
    loop {
        if !child_exited {
            match poll_cli_child_exited(&mut child) {
                Ok(exited) => child_exited = exited,
                Err(e) => {
                    kill_cli_process_group(&mut child);
                    return ToolOutput::err("cli_wait_failed", format!("等待子进程失败：{e}"));
                }
            }
        }
        let mut absorb = |(stream, chunk): (CliStream, Vec<u8>)| {
            if chunk.is_empty() {
                open_streams -= 1;
            } else if matches!(stream, CliStream::Stdout) {
                stdout_buf.extend_from_slice(&chunk);
            } else {
                stderr_buf.extend_from_slice(&chunk);
            }
        };
        match rx.recv_timeout(CLI_POLL_INTERVAL) {
            Ok(message) => {
                absorb(message);
                while let Ok(message) = rx.try_recv() {
                    absorb(message);
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            // 两个读线程都已收尾（正常路径下 EOF 标记先到，走不到这里；线程 panic 才会）。
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => open_streams = 0,
        }
        if child_exited && open_streams == 0 {
            break;
        }
        // 停止检查点（change fix-cli-run-stop-dec09）：`aborted()` 翻真即与超时共用同一条清理
        // 路径（killpg 整组 + 回收），立即回送 `turn_aborted`——不必等满 60 秒超时。轮询节奏与
        // 超时循环同源（同一个 20ms 主循环，`rx.recv_timeout` 每圈只等一个 [`CLI_POLL_INTERVAL`]）。
        if aborted() {
            kill_cli_process_group(&mut child);
            return ToolOutput::err(
                "turn_aborted",
                format!(
                    "本轮已停止，已终止 {}（含它启动的整个进程组）",
                    input.command
                ),
            );
        }
        if started.elapsed().as_millis() > timeout_ms {
            let status = kill_cli_process_group(&mut child);
            let seconds = timeout_ms / 1000;
            return match child_exited.then_some(status) {
                None => ToolOutput::err(
                    "cli_timeout",
                    format!("{} 超时（{seconds} 秒），已终止（含它启动的整个进程组）", input.command),
                ),
                // 直接子进程已退出、后台进程还握着输出管道：调用拖到了截止时间，信封形态不变
                // （同一错误码），message 点明原因与出路，模型可据此重发（把后台进程的输出重定向走）。
                Some(status) => ToolOutput::err(
                    "cli_timeout",
                    format!(
                        "{} 的主进程已退出（退出码 {}），但它启动的后台进程仍握着输出管道，等满 {seconds} 秒仍未结束，\
                         已终止整个进程组；本次输出未返回。需要后台运行时，请先把后台进程的 stdout / stderr 重定向到文件或 /dev/null。",
                        input.command,
                        status
                            .and_then(|status| status.code())
                            .map_or("无".to_string(), |code| code.to_string()),
                    ),
                ),
            };
        }
    }
    // 正常完成：此刻才回收直接子进程（僵尸在整个等待期间一直占着 pid）。
    let exit_code = child.wait().ok().and_then(|status| status.code());
    // 沙箱启动器自身失败（规则编译失败 / 施加失败 / 目标命令不存在）：命令没有执行。
    if plan.sandboxed {
        match super::sandbox::classify_launcher_failure(exit_code, &stderr_buf) {
            Some(super::sandbox::LauncherFailure::CommandNotRunnable(detail)) => {
                return ToolOutput::err(
                    "cli_spawn_failed",
                    format!("无法启动 {}：{detail}", input.command),
                )
            }
            Some(super::sandbox::LauncherFailure::SandboxUnavailable(reason)) => {
                return ToolOutput::err(
                    "cli_sandbox_unavailable",
                    super::sandbox::SandboxError::new(reason).user_message(),
                )
            }
            None => {}
        }
    }
    let (stdout_text, stdout_truncated) = truncate_cli_output(&stdout_buf);
    let (stderr_text, stderr_truncated) = truncate_cli_output(&stderr_buf);
    let mut result = serde_json::json!({
        "command": input.command,
        "args": input.args,
        "exit_code": exit_code,
        "stdout": stdout_text,
        "stderr": stderr_text,
        "truncated": stdout_truncated || stderr_truncated,
    });
    // 沙箱级别为 off 时结果带标记（工具卡据此标「无沙箱」）；级别不是 off 时信封不变。
    if spec.level == super::sandbox::SandboxLevel::Off {
        result["sandbox"] = serde_json::json!("off");
    }
    if let Some(note) = escalate_note {
        result["escalate_ignored"] = serde_json::json!(note);
    }
    if !spec.escalate_write.is_empty() {
        result["escalated"] = serde_json::json!(spec
            .escalate_write
            .iter()
            .map(|p| p.display().to_string())
            .collect::<Vec<_>>());
    }
    // 严格级别下写入被沙箱拒绝：提示被拒路径与「可带 escalate 重新发起」（design §3）。
    if spec.level == super::sandbox::SandboxLevel::Strict && exit_code != Some(0) {
        if let Some(hint) = sandbox_write_denied_hint(&stderr_text, spec, ctx.root) {
            result["sandbox_hint"] = serde_json::json!(hint);
        }
    }
    ToolOutput::ok(result)
}

/// 严格级别下命令写盘被沙箱拒绝时的提示行：从 stderr 里找「Operation not permitted」行里的绝对路径，
/// 取第一个**不在可写范围内、也不是 deny 路径**的（读 deny 路径同样报 EPERM，但那不是提权能解决的）。
/// 找不到路径时不提示（宁可不说，也不指向错误的路径）。
pub(crate) fn sandbox_write_denied_hint(
    stderr: &str,
    spec: &super::sandbox::SandboxSpec,
    root: &Path,
) -> Option<String> {
    let writable: Vec<std::path::PathBuf> = spec
        .write_roots
        .iter()
        .chain(spec.escalate_write.iter())
        .filter_map(|p| super::sandbox::canonicalize_lenient(p).ok())
        .collect();
    for line in stderr.lines() {
        if !line
            .to_ascii_lowercase()
            .contains("operation not permitted")
        {
            continue;
        }
        for token in line.split_whitespace() {
            let token =
                token.trim_matches(|c: char| matches!(c, '\'' | '"' | ':' | ',' | '(' | ')' | '`'));
            if !token.starts_with('/') || token.len() < 2 {
                continue;
            }
            let Ok(path) = super::sandbox::canonicalize_lenient(Path::new(token)) else {
                continue;
            };
            let component_is = |name: &str| {
                path.components().any(|c| {
                    crate::policy::names_equivalent(&c.as_os_str().to_string_lossy(), name)
                })
            };
            // `.lumir/` 提权也放不开（永远只读），不指向 escalate；`.git/` 在可写根里仍只读，提示可以申请。
            if component_is(crate::policy::POLICY_DIR_REL) {
                continue;
            }
            if writable.iter().any(|w| path.starts_with(w)) && !component_is(".git") {
                continue;
            }
            if crate::policy::path_denied_if_inside(root, &path)
                || spec.deny_read.iter().any(|entry| {
                    super::sandbox::canonicalize_lenient(&entry.path)
                        .map(|d| path.starts_with(d))
                        .unwrap_or(false)
                })
            {
                continue;
            }
            return Some(format!(
                "写入 {token} 被沙箱拒绝；如确有必要，带 escalate 重新发起"
            ));
        }
    }
    None
}

/// 读线程回传的数据属于哪条流。
#[derive(Clone, Copy)]
enum CliStream {
    Stdout,
    Stderr,
}

/// 起一个读线程把管道读到 EOF：每块数据经通道回传，EOF（或读错误）回传一块空数据作结束标记。
/// 主路径丢弃通道接收端后 `send` 失败，线程随即退出。
fn spawn_cli_reader<R: Read + Send + 'static>(
    mut pipe: R,
    stream: CliStream,
    tx: std::sync::mpsc::Sender<(CliStream, Vec<u8>)>,
) {
    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match pipe.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if tx.send((stream, buf[..n].to_vec())).is_err() {
                        return;
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        let _ = tx.send((stream, Vec::new()));
    });
}

/// 探测直接子进程是否已退出，**不回收它**（change fix-cli-run-timeout-whole-call-dec08 的加固）。
/// unix 上用 `waitid(P_PID, WEXITED | WNOHANG | WNOWAIT)`：子进程退出后保持僵尸，直到主路径显式
/// `wait`。这样子进程的 pid（同时是进程组号）在 `killpg` 之前始终被占着，不会因为「组里只剩逃出管道的
/// 后代、pid 回绕」而让 `killpg` 打到无关进程组。非 unix 没有 `WNOWAIT`，退化为 `try_wait`。
#[cfg(unix)]
fn poll_cli_child_exited(child: &mut std::process::Child) -> std::io::Result<bool> {
    // SAFETY：`siginfo_t` 是 C 结构体，全零是合法初值；waitid 只写 `info`，pid 取自本进程的子进程。
    let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
    let rc = unsafe {
        libc::waitid(
            libc::P_PID,
            child.id() as libc::id_t,
            &mut info,
            libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
        )
    };
    if rc != 0 {
        let error = std::io::Error::last_os_error();
        // 被信号打断：当作「还没退出」，下一个 20ms 轮询再问。
        return if error.kind() == std::io::ErrorKind::Interrupted {
            Ok(false)
        } else {
            Err(error)
        };
    }
    // WNOHANG 下没有状态变化时 waitid 返回 0 且 si_pid 保持 0；有子进程退出才会填上它的 pid。
    #[cfg(target_vendor = "apple")]
    let exited_pid = info.si_pid;
    #[cfg(not(target_vendor = "apple"))]
    let exited_pid = unsafe { info.si_pid() };
    Ok(exited_pid != 0)
}

#[cfg(not(unix))]
fn poll_cli_child_exited(child: &mut std::process::Child) -> std::io::Result<bool> {
    child.try_wait().map(|status| status.is_some())
}

/// 清理一次 cli_run 的整棵进程树并回收直接子进程，返回它的退出状态（回收失败为 None）。unix 上先对
/// 子进程自成的进程组 `killpg(SIGKILL)`（直接子进程与留在同组的后台进程一并带走；组已空时返回
/// ESRCH，忽略），再补一次 `child.kill` 兜底并 `wait` 回收——回收必在 killpg **之后**（直接子进程
/// 若已退出，它的僵尸一直留到这里，见 [`poll_cli_child_exited`]）。已 `setsid` / 改过进程组的后代
/// 逃出了这个组，不在清理范围内（已知边界，见 change 的 design）；非 unix 只能杀直接子进程。
fn kill_cli_process_group(child: &mut std::process::Child) -> Option<std::process::ExitStatus> {
    #[cfg(unix)]
    {
        // SAFETY：killpg 只读两个整数参数；pgid 取自本函数所属 spawn 出的子进程 pid
        //（`process_group(0)` 使它等于组号）。
        unsafe {
            libc::killpg(child.id() as libc::pid_t, libc::SIGKILL);
        }
    }
    let _ = child.kill();
    child.wait().ok()
}

/// CLI 输出转文本 + 截断标记。非 UTF-8 用 lossy（外部工具输出我们不定编码，
/// 截断与标记显式，不静默）。
fn truncate_cli_output(bytes: &[u8]) -> (String, bool) {
    let text = String::from_utf8_lossy(bytes);
    if text.chars().count() > CLI_MAX_CHARS {
        (
            format!(
                "{}…[截断]",
                text.chars().take(CLI_MAX_CHARS).collect::<String>()
            ),
            true,
        )
    } else {
        (text.into_owned(), false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn ctx<'a>(
        root: &'a Path,
        policy: &'a IgnorePolicy,
        skills: &'a [SkillEntry],
    ) -> ToolContext<'a> {
        ToolContext {
            root,
            policy,
            skills,
            cron: None,
            landing: None,
            web: None,
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(|| false),
            policy_tool: true,
            reads: None,
        }
    }

    /// 独立测试 vault：tmp 目录 + 生产口径忽略表。
    fn fixture_vault(name: &str) -> (PathBuf, IgnorePolicy) {
        let root = std::env::temp_dir().join(format!(
            "lumir-harness-tools-{}-{}",
            name,
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        (root, policy)
    }

    #[derive(Default)]
    struct AbortProbe {
        observations: std::sync::Mutex<Vec<bool>>,
    }

    impl super::super::web::WebToolPort for AbortProbe {
        fn approval_preview(
            &self,
            _operation: super::super::web::output::WebOperation,
            _args: &serde_json::Value,
        ) -> Result<super::super::web::output::WebApprovalPayload, ToolOutput> {
            Err(ToolOutput::err("web_args_invalid", "测试 port 不提供预览"))
        }

        fn execute(
            &self,
            operation: super::super::web::output::WebOperation,
            _args: &serde_json::Value,
            aborted: std::sync::Arc<dyn Fn() -> bool + Send + Sync>,
        ) -> super::super::web::output::WebEnvelope {
            use super::super::web::output::{WebEnvelope, WebErrorCode};

            let aborted = aborted();
            self.observations.lock().unwrap().push(aborted);
            if aborted {
                WebEnvelope::failure(operation, WebErrorCode::WebCancelled, "cancelled", None, 0)
            } else {
                WebEnvelope::search_success(None, 0, "synthetic".to_string(), Vec::new())
            }
        }
    }

    #[test]
    fn update_plan_executes_only_for_interactive_ctx_and_validates() {
        let (root, policy) = fixture_vault("update-plan");
        let mut interactive = ctx(&root, &policy, &[]);
        interactive.policy_tool = true;
        let ok = execute(
            "update_plan",
            &serde_json::json!({"items":[{"content":"a","active_form":"b","status":"in_progress"}]}),
            &interactive,
            &|| false,
        );
        assert!(ok.succeeded(), "{:?}", ok.value);
        let bad = execute(
            "update_plan",
            &serde_json::json!({"items":[{"content":"a","active_form":"b","status":"nope"}]}),
            &interactive,
            &|| false,
        );
        assert_eq!(bad.value["code"], "plan_invalid");
        let mut headless = ctx(&root, &policy, &[]);
        headless.policy_tool = false;
        let denied = execute(
            "update_plan",
            &serde_json::json!({"items":[]}),
            &headless,
            &|| false,
        );
        assert_eq!(denied.value["code"], "tool_unknown");
    }

    #[test]
    fn approved_web_execution_forwards_the_real_abort_signal() {
        let (root, policy) = fixture_vault("web-approved-abort");
        let skills = Vec::<SkillEntry>::new();
        let port = AbortProbe::default();
        let aborted = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(true));
        let abort_flag = aborted.clone();
        let ctx = ToolContext {
            root: &root,
            policy: &policy,
            skills: &skills,
            cron: None,
            landing: None,
            web: Some(&port),
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(move || {
                abort_flag.load(std::sync::atomic::Ordering::SeqCst)
            }),
            policy_tool: false,
            reads: None,
        };
        let args = serde_json::json!({"query": "synthetic"});
        let cancelled = execute_with_revision(
            "web_search",
            &args,
            &ctx,
            Some("approved-preview-revision"),
            &|| true,
        );
        assert_eq!(cancelled.value["code"], "web_cancelled");
        assert_eq!(cancelled.value["attempts"], 0);
        aborted.store(false, std::sync::atomic::Ordering::SeqCst);
        let executed = execute("web_search", &args, &ctx, &|| false);
        assert!(executed.succeeded(), "{executed:?}");
        assert_eq!(*port.observations.lock().unwrap(), vec![true, false]);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn glob_star_and_question() {
        assert!(glob_match("*.md", "notes/a.md"));
        assert!(glob_match("docs/*", "docs/a/b.md"));
        assert!(glob_match("a?c", "abc"));
        assert!(!glob_match("a?c", "ac"));
        assert!(!glob_match("*.md", "notes/a.txt"));
        assert!(glob_match("*", "anything"));
        assert!(glob_match("**/b.md", "x/y/b.md"));
    }

    /// 带读账本的上下文（写冲突检测，change harness-multisession-dec16 design D6）。
    fn ledger_ctx<'a>(
        root: &'a std::path::Path,
        policy: &'a IgnorePolicy,
        ledger: &ReadLedger,
    ) -> ToolContext<'a> {
        let mut c = ctx(root, policy, &[]);
        c.reads = Some(ledger.clone());
        c
    }

    fn patch_args() -> serde_json::Value {
        serde_json::json!({"path": "a.md", "edits": [{"old_string": "旧", "new_string": "新"}]})
    }

    /// 读后文件被别处改写：放行档（无预览基准）与批准档（带预览基准）同样被拒，文件不变。
    #[test]
    fn patch_after_read_is_rejected_when_the_file_changed_in_between() {
        let (root, policy) = fixture_vault("conflict");
        std::fs::write(root.join("a.md"), "旧 一\n旧 二\n").unwrap();
        let ledger = ReadLedger::default();
        let c = ledger_ctx(&root, &policy, &ledger);
        assert!(vault_read(&serde_json::json!({"path": "a.md"}), &c).succeeded());
        // 另一会话 / 用户在读之后改了文件。
        std::fs::write(root.join("a.md"), "旧 一\n旧 二\n外部追加\n").unwrap();
        let before = std::fs::read(root.join("a.md")).unwrap();
        for revision in [None, Some(fs_io::file_revision(&root, "a.md").unwrap())] {
            let out = execute_with_revision(
                "vault_patch",
                &patch_args(),
                &c,
                revision.as_deref(),
                &|| false,
            );
            assert!(!out.succeeded());
            assert_eq!(out.value["code"], "document_conflict");
            assert!(out.value["message"].as_str().unwrap().contains("重新读取"));
            assert!(out.value["read_hash"].is_string() && out.value["current_hash"].is_string());
            assert_ne!(out.value["read_hash"], out.value["current_hash"]);
            assert_eq!(
                std::fs::read(root.join("a.md")).unwrap(),
                before,
                "未写入任何内容"
            );
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// 重读后账本更新：同一补丁基于新内容通过；自己写成功后账本随之更新，连续两次写不误报。
    #[test]
    fn reread_refreshes_the_ledger_and_own_writes_do_not_conflict() {
        let (root, policy) = fixture_vault("conflict-reread");
        std::fs::write(root.join("a.md"), "旧 一\n").unwrap();
        let ledger = ReadLedger::default();
        let c = ledger_ctx(&root, &policy, &ledger);
        vault_read(&serde_json::json!({"path": "a.md"}), &c);
        std::fs::write(root.join("a.md"), "旧 一\n外部\n").unwrap();
        assert!(!vault_patch(&patch_args(), &c, None).succeeded());
        // 重读 → 账本更新 → 通过。
        vault_read(&serde_json::json!({"path": "a.md"}), &c);
        assert!(vault_patch(&patch_args(), &c, None).succeeded());
        // 自己刚写过：基于同一读结果再 patch 一次（无外部修改）不误报。
        let again = serde_json::json!({"path": "a.md", "edits": [{"old_string": "外部", "new_string": "再改"}]});
        assert!(vault_patch(&again, &c, None).succeeded());
        std::fs::remove_dir_all(&root).ok();
    }

    /// 读账本记下的 hash 就是**返回给模型的那份内容**的 hash（同一次读到的字节算出，不另读一次）。
    #[test]
    fn ledger_hash_is_derived_from_the_bytes_returned_to_the_model() {
        use sha2::{Digest, Sha256};
        let (root, policy) = fixture_vault("ledger-bytes");
        std::fs::write(root.join("a.md"), "旧 一\n旧 二\n").unwrap();
        let ledger = ReadLedger::default();
        let c = ledger_ctx(&root, &policy, &ledger);
        let out = vault_read(&serde_json::json!({"path": "a.md"}), &c);
        assert!(out.succeeded());
        let returned = out.value["content"].as_str().unwrap();
        // 账本键是解析后的规范化 vault 内绝对路径（[`ledger_key`]），不是模型写的原样字符串。
        let key = ledger_key(&fs_io::resolve_in_vault_for_agent(&root, "a.md").unwrap());
        let recorded = ledger.lock().unwrap().get(&key).cloned().unwrap();
        // 内容无截断（短文件）时，去掉逐行行号前缀后的返回内容 + 结尾换行 = 文件字节；其 SHA-256
        // 必须等于账本记录（前缀只属于视图，change number-vault-read-lines-dec19）。
        let body: String = returned
            .split('\n')
            .map(|line| line.split_once('\u{2192}').unwrap().1.to_string() + "\n")
            .collect();
        let expected = format!("{:x}", Sha256::digest(body.as_bytes()));
        assert_eq!(recorded, expected);
        std::fs::remove_dir_all(&root).ok();
    }

    /// 没有读记录（凭搜索结果直接改）回落批准窗 CAS：预览基准过期即 document_conflict。
    #[test]
    fn no_read_record_falls_back_to_the_preview_revision() {
        let (root, policy) = fixture_vault("conflict-cas");
        std::fs::write(root.join("a.md"), "旧 一\n").unwrap();
        let ledger = ReadLedger::default();
        let c = ledger_ctx(&root, &policy, &ledger);
        let stale = fs_io::file_revision(&root, "a.md").unwrap();
        std::fs::write(root.join("a.md"), "旧 一\n外部\n").unwrap();
        let out = execute_with_revision("vault_patch", &patch_args(), &c, Some(&stale), &|| false);
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "document_conflict");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 账本键按**解析后的规范化 vault 内路径**（[`ledger_key`]）：读 `notes/a.md` 之后文件被外部
    /// 改写，再用三种写法 patch 同一个文件，全部必须判 `document_conflict`、一个字节都不写。
    ///
    /// 旧实现只去掉前导 `./`：`notes//a.md` / `notes/./a.md` / 大小写变体查不到账本，allow 档回落
    /// 「执行时刻当前值」，本会话读后被外部改写的冲突信号丢失（探针
    /// `.local/probes/cross-vault-dec23/out/p1.txt` E6：三种写法 patch 均返回 ok）。
    #[test]
    fn ledger_key_follows_the_resolved_path_across_spellings() {
        let (root, policy) = fixture_vault("ledger-spellings");
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::write(root.join("notes/a.md"), "旧 一\n").unwrap();
        let ledger = ReadLedger::default();
        let c = ledger_ctx(&root, &policy, &ledger);
        assert!(
            vault_read(&serde_json::json!({"path": "notes/a.md"}), &c).succeeded(),
            "先按规范写法读一次"
        );
        // 另一会话 / 用户在读之后改了文件。
        std::fs::write(root.join("notes/a.md"), "旧 一\n外部追加\n").unwrap();
        let before = std::fs::read(root.join("notes/a.md")).unwrap();

        let canonical = fs_io::resolve_in_vault_for_agent(&root, "notes/a.md").unwrap();
        let mut variants = vec!["notes//a.md", "notes/./a.md", "./notes/a.md"];
        // 大小写变体只在大小写不敏感的文件系统上指向同一个文件（macOS 默认 APFS）；敏感文件系统
        // 上它根本解析不到目标，不在本判据内——按解析结果实测决定是否纳入。
        if fs_io::resolve_in_vault_for_agent(&root, "Notes/A.md").is_ok_and(|p| p == canonical) {
            variants.push("Notes/A.md");
        }
        for variant in variants {
            let args = serde_json::json!({
                "path": variant,
                "edits": [{"old_string": "旧", "new_string": "新"}],
            });
            // allow 档（无预览基准）：判据全靠读账本命中。
            let out = vault_patch(&args, &c, None);
            assert!(!out.succeeded(), "{variant} 必须被拒：{out:?}");
            assert_eq!(
                out.value["code"], "document_conflict",
                "{variant} 必须拿到 document_conflict：{out:?}"
            );
            assert_eq!(
                std::fs::read(root.join("notes/a.md")).unwrap(),
                before,
                "{variant}：未写入任何内容"
            );
        }
        // 账本里只有一条记录，键就是解析后的路径（三种写法共用它）。
        let entries = ledger.lock().unwrap();
        assert_eq!(
            entries.len(),
            1,
            "账本按文件记账，不按写法记账：{entries:?}"
        );
        assert!(entries.contains_key(&ledger_key(&canonical)));
        drop(entries);
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn vault_read_pages_and_truncates() {
        let (root, policy) = fixture_vault("read");
        std::fs::write(
            root.join("a.md"),
            (1..=10).map(|i| format!("line{i}\n")).collect::<String>(),
        )
        .unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let args = serde_json::json!({"path": "a.md", "offset": 3, "limit": 2});
        let out = vault_read(&args, &ctx);
        assert!(out.succeeded());
        assert_eq!(out.value["content"], "3\u{2192}line3\n4\u{2192}line4");
        assert_eq!(out.value["from_line"], 3);
        assert_eq!(out.value["to_line"], 4);
        // 窗口外还有内容 ⇒ 显式标 truncated（翻页语义）
        assert_eq!(out.value["truncated"], true);
        // 全量读（10 行 < 上限）⇒ 不截断
        let out = vault_read(&serde_json::json!({"path": "a.md"}), &ctx);
        assert_eq!(out.value["truncated"], false);
        assert_eq!(out.value["total_lines"], 10);
        let out = vault_read(&serde_json::json!({"path": "a.md", "offset": 99}), &ctx);
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "read_out_of_range");
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn vault_read_prefixes_file_line_numbers() {
        let (root, policy) = fixture_vault("read-numbers");
        // 12 行：第 3 行自带 →，第 10 行为空行。
        let body: String = (1..=12)
            .map(|i| match i {
                3 => "a \u{2192} b\n".to_string(),
                10 => "\n".to_string(),
                _ => format!("l{i}\n"),
            })
            .collect();
        std::fs::write(root.join("a.md"), body).unwrap();
        let ctx = ctx(&root, &policy, &[]);
        // 翻页 + 位数跨越：行号按文件位置计，9 补一个空格对齐到两位。
        let out = vault_read(&serde_json::json!({"path": "a.md", "offset": 9}), &ctx);
        assert_eq!(
            out.value["content"],
            " 9\u{2192}l9\n10\u{2192}\n11\u{2192}l11\n12\u{2192}l12"
        );
        assert_eq!(out.value["from_line"], 9);
        // 内容自带 →：只有行首第一个是前缀；单页 ≤ 9 行时宽度为 1。
        let out = vault_read(
            &serde_json::json!({"path": "a.md", "offset": 2, "limit": 2}),
            &ctx,
        );
        assert_eq!(out.value["content"], "2\u{2192}l2\n3\u{2192}a \u{2192} b");
        // 前缀不落盘。
        assert!(!std::fs::read_to_string(root.join("a.md"))
            .unwrap()
            .contains("1\u{2192}"));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn vault_read_char_truncation_keeps_whole_prefixed_lines() {
        let (root, policy) = fixture_vault("read-chars");
        // 每行 = 前缀 2 字符 + 正文；两行加换行放得下、三行放不下。
        let long = "x".repeat(READ_MAX_CHARS / 2 - 10);
        std::fs::write(root.join("a.md"), format!("{long}\n{long}\n{long}\n")).unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let out = vault_read(&serde_json::json!({"path": "a.md"}), &ctx);
        let content = out.value["content"].as_str().unwrap();
        assert_eq!(out.value["truncated"], true);
        assert!(content.chars().count() <= READ_MAX_CHARS);
        // to_line 是 content 实际最后一行：3 行只放得下 2 行 ⇒ 2，下一页从第 3 行续读。
        assert_eq!(out.value["to_line"], 2);
        let next = vault_read(&serde_json::json!({"path": "a.md", "offset": 3}), &ctx);
        assert_eq!(next.value["content"], format!("3\u{2192}{long}"));
        // 每一行都以完整前缀开头，没有被切半的行。
        for (i, line) in content.split('\n').enumerate() {
            assert_eq!(line, format!("{}\u{2192}{long}", i + 1));
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn vault_search_respects_ignore_and_globs() {
        let (root, _policy) = fixture_vault("search");
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs/a.md"), "Hello Needle world\n").unwrap();
        std::fs::write(root.join("docs/b.txt"), "needle\n").unwrap();
        std::fs::write(root.join("c.md"), "Needle\n").unwrap();
        std::fs::write(root.join("ignored.log"), "needle\n").unwrap();
        std::fs::write(root.join(".gitignore"), "ignored.log\n").unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);
        let out = vault_search(&serde_json::json!({"query": "needle"}), &ctx);
        let matches = out.value["matches"].as_array().unwrap();
        let paths: Vec<&str> = matches
            .iter()
            .map(|m| m["path"].as_str().unwrap())
            .collect();
        assert!(paths.contains(&"docs/a.md"), "{paths:?}");
        assert!(paths.contains(&"docs/b.txt"), "{paths:?}");
        assert!(paths.contains(&"c.md"), "{paths:?}");
        assert!(
            !paths.iter().any(|p| p.contains("ignored.log")),
            "{paths:?}"
        );
        let out = vault_search(
            &serde_json::json!({"query": "needle", "path_glob": "*.txt"}),
            &ctx,
        );
        let matches = out.value["matches"].as_array().unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0]["path"], "docs/b.txt");
        std::fs::remove_dir_all(&root).ok();
    }

    /// Lumir 配置目录落在 vault 内（vault 开在 HOME 上、或 XDG_CONFIG_HOME 指进 vault）时，`vault_read` /
    /// `vault_search` / `vault_list` 都不得读到 / 列出它（change protect-lumir-config-read）：配置目录里有
    /// 全部 provider 的 api_key，读取配置的唯一通道是 `settings_read`。两种落点：可见目录与隐藏目录
    ///（隐藏目录不进 search / list 的枚举，但 `vault_read` 直接点名能读到）。
    #[test]
    fn vault_tools_never_reveal_the_lumir_config_dir_inside_the_vault() {
        for (name, rel) in [
            ("cfg-visible", "cfg/lumir"),
            ("cfg-hidden", ".config/lumir"),
        ] {
            let (root, _policy) = fixture_vault(name);
            let cfg = root.join(rel);
            std::fs::create_dir_all(&cfg).unwrap();
            std::fs::write(
                cfg.join("config.json"),
                "{\"api_key\":\"VTCFGKEY-needle\"}\n",
            )
            .unwrap();
            std::fs::write(root.join("pub.md"), "VTCFGKEY-needle public\n").unwrap();
            std::os::unix::fs::symlink(cfg.join("config.json"), root.join("link.md")).unwrap();
            let defaults = crate::config::VaultConfig::default();
            let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
            let ctx = ctx(&root, &policy, &[]);
            let file = format!("{rel}/config.json");

            // 对照：配置目录没登记时它只是 vault 里的普通文件（证明下面的拦截来自这条规则）。
            super::super::sandbox_spec::set_test_config_dir(None);
            if rel == "cfg/lumir" {
                let open = vault_read(&serde_json::json!({"path": file}), &ctx);
                assert!(open.succeeded(), "{name}：未登记时可读（对照）{open:?}");
            }

            super::super::sandbox_spec::set_test_config_dir(Some(cfg.clone()));
            let read = vault_read(&serde_json::json!({"path": file}), &ctx);
            let via_link = vault_read(&serde_json::json!({"path": "link.md"}), &ctx);
            let list_dir = vault_list(&serde_json::json!({"path": rel}), &ctx);
            let list_all = vault_list(&serde_json::json!({"recursive": true}), &ctx);
            let search = vault_search(&serde_json::json!({"query": "VTCFGKEY"}), &ctx);
            let control = vault_read(&serde_json::json!({"path": "pub.md"}), &ctx);
            super::super::sandbox_spec::set_test_config_dir(None);

            for (what, out) in [
                ("直接读", &read),
                ("经符号链接读", &via_link),
                ("列配置目录", &list_dir),
            ] {
                assert!(!out.succeeded(), "{name}：{what}不该成功 {out:?}");
                assert_eq!(
                    out.value["code"], "fs_not_found",
                    "{name}：{what}与不存在同形 {out:?}"
                );
            }
            let listed = list_all.value["entries"].to_string();
            assert!(
                !listed.contains("config.json") && !listed.contains("lumir"),
                "{name}：{listed}"
            );
            let hits = search.value["matches"].to_string();
            assert!(hits.contains("pub.md"), "{name}：对照文件仍可搜 {hits}");
            assert!(!hits.contains("config.json"), "{name}：{hits}");
            assert!(control.succeeded(), "{name}：{control:?}");
            std::fs::remove_dir_all(&root).ok();
        }
    }

    /// vault 开在 HOME 上、XDG_CONFIG_HOME 指向别处时，默认的 `$HOME/.config/lumir`（在 vault 内）同样读不到。
    #[test]
    fn vault_read_denies_the_default_home_config_dir_inside_the_vault() {
        let (root, _policy) = fixture_vault("cfg-home-default");
        let cfg = root.join(".config/lumir");
        std::fs::create_dir_all(&cfg).unwrap();
        std::fs::write(cfg.join("config.json"), "{\"api_key\":\"HOMEKEY\"}\n").unwrap();
        std::fs::create_dir_all(root.join(".config/other")).unwrap();
        std::fs::write(root.join(".config/other/c.toml"), "x\n").unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);
        super::super::sandbox_spec::set_test_home_config_dir(Some(cfg.clone()));
        let read = vault_read(
            &serde_json::json!({"path": ".config/lumir/config.json"}),
            &ctx,
        );
        let other = vault_read(&serde_json::json!({"path": ".config/other/c.toml"}), &ctx);
        super::super::sandbox_spec::set_test_home_config_dir(None);
        assert_eq!(read.value["code"], "fs_not_found", "{read:?}");
        assert!(other.succeeded(), "不 deny 整个 .config：{other:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 评审 r1 的三条边界：off 档下 vault 工具仍拦（它不看沙箱级别）、config.json 的预建硬链接按 (dev, ino) 拦、
    /// 非绝对路径的配置目录候选被过滤（不让整个 vault 静默不可读，其余候选照常保护）。
    #[test]
    fn vault_config_guard_covers_off_level_hardlinks_and_relative_candidates() {
        let (root, _policy) = fixture_vault("cfg-guard-edges");
        let cfg = root.join("cfg/lumir");
        std::fs::create_dir_all(&cfg).unwrap();
        std::fs::write(cfg.join("config.json"), "{\"api_key\":\"EDGEKEY\"}\n").unwrap();
        std::fs::write(root.join("pub.md"), "pub\n").unwrap();
        std::fs::create_dir_all(root.join(".lumir")).unwrap();
        std::fs::write(
            root.join(".lumir/permissions.json"),
            "{\"sandbox\": \"off\"}\n",
        )
        .unwrap();
        std::fs::hard_link(cfg.join("config.json"), root.join("hl.md")).unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);
        let read = |path: &str| vault_read(&serde_json::json!({"path": path}), &ctx);

        super::super::sandbox_spec::set_test_config_dir(Some(cfg.clone()));
        // off 档：沙箱不保护，vault 工具侧仍拦（目录内路径与 config.json 的硬链接）。
        assert_eq!(read("cfg/lumir/config.json").value["code"], "fs_not_found");
        let linked = read("hl.md");
        assert_eq!(linked.value["code"], "fs_not_found", "硬链接：{linked:?}");
        assert!(read("pub.md").succeeded());
        // 无关的多链接文件不误伤。
        std::fs::hard_link(root.join("pub.md"), root.join("pub2.md")).unwrap();
        assert!(read("pub2.md").succeeded());

        // 相对路径候选（XDG_CONFIG_HOME 写成相对路径）：过滤掉，vault 不会整体不可读；绝对候选照常保护。
        super::super::sandbox_spec::set_test_config_dir(Some(std::path::PathBuf::from(
            "rel/lumir",
        )));
        super::super::sandbox_spec::set_test_home_config_dir(Some(cfg.clone()));
        let pub_ok = read("pub.md");
        let cfg_denied = read("cfg/lumir/config.json");
        super::super::sandbox_spec::set_test_config_dir(None);
        super::super::sandbox_spec::set_test_home_config_dir(None);
        assert!(pub_ok.succeeded(), "{pub_ok:?}");
        assert_eq!(cfg_denied.value["code"], "fs_not_found", "{cfg_denied:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// `vault_list` 默认只列一层、按码点排序（change add-harness-vault-workspace-list design §5）。
    ///
    /// 用户规则命中的文件是**惰性可见**（与文件树同口径，出现在结果里），hidden 档命中的条目不出现
    /// ——这两条都是复用 fs-io 分类的直接后果，不是本工具的第二套规则。
    #[test]
    fn vault_list_lists_one_layer_by_default() {
        let (root, _policy) = fixture_vault("list-one-layer");
        std::fs::create_dir_all(root.join("notes/2026")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join("a.md"), "A\n").unwrap();
        std::fs::write(root.join("notes/b.md"), "B\n").unwrap();
        std::fs::write(root.join("notes/2026/c.md"), "C\n").unwrap();
        std::fs::write(root.join("ignored.log"), "x\n").unwrap();
        std::fs::write(root.join(".git/HEAD"), "ref: x\n").unwrap();
        std::fs::write(root.join(".gitignore"), "ignored.log\n").unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);

        let out = vault_list(&serde_json::json!({}), &ctx);
        assert!(out.succeeded(), "{out:?}");
        let entries = out.value["entries"].as_array().unwrap();
        let paths: Vec<&str> = entries
            .iter()
            .map(|e| e["path"].as_str().unwrap())
            .collect();
        assert_eq!(
            paths,
            vec![".gitignore", "a.md", "ignored.log", "notes"],
            "{out:?}"
        );
        // 一条一层：嵌套条目不出现在根列表里。
        assert!(!paths.iter().any(|p| p.contains("notes/b.md")));
        // hidden 档（`.git`）不出现。
        assert!(!paths.iter().any(|p| p.starts_with(".git/")), "{paths:?}");
        // kind 两值：目录 / 文件。
        let notes = entries.iter().find(|e| e["path"] == "notes").unwrap();
        assert_eq!(notes["kind"], "directory");
        let a = entries.iter().find(|e| e["path"] == "a.md").unwrap();
        assert_eq!(a["kind"], "file");
        assert_eq!(out.value["truncated"], false);
        assert!(out.value.get("next_cursor").is_none(), "{out:?}");
        // 注册表入口同一条实现（名字 → 函数的接线不是「只在单测里存在」的第二条路径）。
        let via_registry = execute("vault_list", &serde_json::json!({}), &ctx, &|| false);
        assert!(via_registry.succeeded(), "{via_registry:?}");
        assert_eq!(
            via_registry.value["entries"].as_array().unwrap().len(),
            entries.len()
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// 递归下钻与 `path_glob` 过滤（与 `vault_search` 同一 glob 写法）。
    #[test]
    fn vault_list_recursive_and_path_glob() {
        let (root, _policy) = fixture_vault("list-recursive");
        std::fs::create_dir_all(root.join("notes/2026")).unwrap();
        std::fs::write(root.join("notes/b.md"), "B\n").unwrap();
        std::fs::write(root.join("notes/2026/c.md"), "C\n").unwrap();
        std::fs::write(root.join("notes/2026/d.txt"), "D\n").unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);

        let out = vault_list(
            &serde_json::json!({"path": "notes", "recursive": true}),
            &ctx,
        );
        let paths: Vec<&str> = out.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["path"].as_str().unwrap())
            .collect();
        assert_eq!(
            paths,
            vec![
                "notes/2026",
                "notes/2026/c.md",
                "notes/2026/d.txt",
                "notes/b.md"
            ]
        );
        // 不带 recursive 时同一目录只返回一层。
        let out = vault_list(&serde_json::json!({"path": "notes"}), &ctx);
        let paths: Vec<&str> = out.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["path"].as_str().unwrap())
            .collect();
        assert_eq!(paths, vec!["notes/2026", "notes/b.md"]);
        // 词法清理：`./notes`、`notes//` 与 `notes` 等价（不因写法差异返回空页）。
        for spelling in ["notes", "./notes", "notes/", "notes//"] {
            let out = vault_list(&serde_json::json!({"path": spelling}), &ctx);
            let paths: Vec<&str> = out.value["entries"]
                .as_array()
                .unwrap()
                .iter()
                .map(|e| e["path"].as_str().unwrap())
                .collect();
            assert_eq!(paths, vec!["notes/2026", "notes/b.md"], "{spelling}");
        }
        // glob 只看路径（`*` 跨 `/`，与 vault_search 同口径）。
        let out = vault_list(
            &serde_json::json!({"path": "notes", "recursive": true, "path_glob": "*.md"}),
            &ctx,
        );
        let paths: Vec<&str> = out.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["path"].as_str().unwrap())
            .collect();
        assert_eq!(paths, vec!["notes/2026/c.md", "notes/b.md"]);
        std::fs::remove_dir_all(&root).ok();
    }

    /// 分页无状态且稳定：三页拼起来恰为全集，`truncated` / `next_cursor` 严格配对。
    #[test]
    fn vault_list_paginates_stably() {
        let (root, policy) = fixture_vault("list-pages");
        std::fs::create_dir_all(root.join("pages")).unwrap();
        for index in 1..=5 {
            std::fs::write(root.join(format!("pages/p{index}.md")), "x\n").unwrap();
        }
        let ctx = ctx(&root, &policy, &[]);
        let mut collected: Vec<String> = Vec::new();
        let mut cursor: Option<String> = None;
        let mut pages = 0;
        loop {
            let mut args = serde_json::json!({"path": "pages", "limit": 2});
            if let Some(cursor) = &cursor {
                args["cursor"] = serde_json::json!(cursor);
            }
            let out = vault_list(&args, &ctx);
            assert!(out.succeeded(), "{out:?}");
            pages += 1;
            assert!(pages <= 5, "翻页未收敛：{out:?}");
            let entries = out.value["entries"].as_array().unwrap();
            collected.extend(
                entries
                    .iter()
                    .map(|e| e["path"].as_str().unwrap().to_string()),
            );
            let truncated = out.value["truncated"].as_bool().unwrap();
            match out.value.get("next_cursor").and_then(|v| v.as_str()) {
                Some(next) => {
                    assert!(truncated, "只有还有下一页时才带 next_cursor：{out:?}");
                    assert_eq!(
                        Some(next.to_string()),
                        entries
                            .last()
                            .map(|e| e["path"].as_str().unwrap().to_string())
                    );
                    cursor = Some(next.to_string());
                }
                None => {
                    assert!(!truncated, "truncated 必须与 next_cursor 配对：{out:?}");
                    break;
                }
            }
        }
        assert_eq!(
            collected,
            vec![
                "pages/p1.md",
                "pages/p2.md",
                "pages/p3.md",
                "pages/p4.md",
                "pages/p5.md"
            ]
        );
        assert_eq!(pages, 3);
        std::fs::remove_dir_all(&root).ok();
    }

    /// `cursor` 不做空白规范化（change add-harness-vault-workspace-list r4）：macOS 文件名允许
    /// 首尾空格，工具返回的 `next_cursor` 就是原始 `path`，续读必须原样接受它。旧实现 `trim`
    /// 后比较会在两种形态上破坏「无重复无遗漏」：
    /// - 尾随空格（`a.md ` → 比较值 `a.md`）⇒ 该条目仍 `>` 游标，被重复返回；
    /// - 前导空格（` b.md` → 比较值 `b.md`）⇒ 该条目不再 `>` 游标，被跳过。
    #[test]
    fn vault_list_cursor_keeps_path_whitespace() {
        let (root, _policy) = fixture_vault("list-cursor-space");
        for name in [" b.md", "a.md ", "c.md"] {
            std::fs::write(root.join(name), "x\n").unwrap();
        }
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);

        // 逐页（limit = 1）收集：三页拼起来恰为码点序全集，无重复无遗漏。
        let mut collected: Vec<String> = Vec::new();
        let mut cursor: Option<String> = None;
        for page in 0..3 {
            let mut args = serde_json::json!({"limit": 1});
            if let Some(cursor) = &cursor {
                args["cursor"] = serde_json::json!(cursor);
            }
            let out = vault_list(&args, &ctx);
            assert!(out.succeeded(), "第 {page} 页失败：{out:?}");
            let entries = out.value["entries"].as_array().unwrap();
            assert_eq!(entries.len(), 1, "第 {page} 页：{out:?}");
            collected.push(entries[0]["path"].as_str().unwrap().to_string());
            let truncated = out.value["truncated"].as_bool().unwrap();
            let next = out.value.get("next_cursor").and_then(|v| v.as_str());
            if page < 2 {
                assert!(truncated, "第 {page} 页应还有下一页：{out:?}");
                // 游标逐字节保留原始 path（含空格）。
                assert_eq!(next, Some(collected[page].as_str()), "{out:?}");
                cursor = next.map(str::to_string);
            } else {
                assert!(!truncated, "末页不应再截断：{out:?}");
                assert!(next.is_none(), "{out:?}");
            }
        }
        assert_eq!(collected, vec![" b.md", "a.md ", "c.md"]);
        std::fs::remove_dir_all(&root).ok();
    }

    /// `path` 与 `cursor` 同一口径（change add-harness-vault-workspace-list r4）：按原字符串解释，
    /// 不做空白规范化。工具返回的条目 `path` 必须能原样传回——含首尾空格的目录名因此可达；去掉
    /// 空格的名字是**另一个**名字，应如实报 `fs_not_found` 而不是静默换义。
    #[test]
    fn vault_list_path_keeps_whitespace_round_trip() {
        let (root, _policy) = fixture_vault("list-path-space");
        std::fs::create_dir_all(root.join(" spaced dir ")).unwrap();
        std::fs::write(root.join(" spaced dir /x.md"), "x\n").unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);

        // 列根：目录条目逐字节带空格。
        let out = vault_list(&serde_json::json!({}), &ctx);
        let dir_path = out.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["path"].as_str().unwrap())
            .find(|path| path.contains("spaced"))
            .expect("根下应有带空格的目录")
            .to_string();
        assert_eq!(dir_path, " spaced dir ");

        // 原样传回 ⇒ 列出它的子项（round-trip）。
        let out = vault_list(&serde_json::json!({"path": dir_path}), &ctx);
        assert!(out.succeeded(), "{out:?}");
        let paths: Vec<&str> = out.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["path"].as_str().unwrap())
            .collect();
        assert_eq!(paths, vec![" spaced dir /x.md"]);

        // 去掉空格的名字不是同一个目录：如实报不存在（不静默换成另一个目录）。
        let out = vault_list(&serde_json::json!({"path": "spaced dir"}), &ctx);
        assert_eq!(out.value["code"], "fs_not_found", "{out:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// `limit` 的边界夹取（change add-harness-vault-workspace-list r3）：工具 schema 只声明
    /// `type: integer`，负数与 0 都是合法调用，必须按「小于 1 按 1」返回一页，MUST NOT 被
    /// Serde 反序列化提前拒掉；超过上限按 1000。三种边界都是必红断言（旧实现用 `usize`
    /// 接收，`-1` 会直接落 `tool_args_invalid`）。
    #[test]
    fn vault_list_limit_is_clamped_not_rejected() {
        let (root, policy) = fixture_vault("list-limit");
        std::fs::create_dir_all(root.join("batch")).unwrap();
        for index in 1..=1005 {
            std::fs::write(root.join(format!("batch/p{index:04}.md")), "x\n").unwrap();
        }
        let ctx = ctx(&root, &policy, &[]);

        // 负数 / 0：按 1 返回一页（不是参数错误）。
        for limit in [-1i64, 0] {
            let out = vault_list(&serde_json::json!({"path": "batch", "limit": limit}), &ctx);
            assert!(out.succeeded(), "limit={limit} 不得被参数校验拒绝：{out:?}");
            let entries = out.value["entries"].as_array().unwrap();
            assert_eq!(entries.len(), 1, "limit={limit} 应按 1：{out:?}");
            assert_eq!(entries[0]["path"], "batch/p0001.md");
            assert_eq!(out.value["truncated"], true);
            assert_eq!(out.value["next_cursor"], "batch/p0001.md");
        }

        // 超过上限：按 1000（不是 1001）。
        let out = vault_list(&serde_json::json!({"path": "batch", "limit": 1001}), &ctx);
        assert!(out.succeeded(), "{out:?}");
        let entries = out.value["entries"].as_array().unwrap();
        assert_eq!(entries.len(), LIST_MAX_LIMIT, "{out:?}");
        assert_eq!(entries[0]["path"], "batch/p0001.md");
        assert_eq!(out.value["truncated"], true);
        assert_eq!(out.value["next_cursor"], "batch/p1000.md");

        // 分页稳定：从 cursor 续读到剩余 5 条，无重复无遗漏。
        let out = vault_list(
            &serde_json::json!({"path": "batch", "limit": 1001, "cursor": "batch/p1000.md"}),
            &ctx,
        );
        let entries = out.value["entries"].as_array().unwrap();
        assert_eq!(entries.len(), 5, "{out:?}");
        assert_eq!(entries[0]["path"], "batch/p1001.md");
        assert_eq!(entries[4]["path"], "batch/p1005.md");
        assert_eq!(out.value["truncated"], false);
        assert!(out.value.get("next_cursor").is_none(), "{out:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// hidden 档不出现、lazy 档出现为一行且不下钻（与文件树 / vault_search 同一套分类）。
    #[test]
    fn vault_list_respects_hidden_and_lazy() {
        let (root, _policy) = fixture_vault("list-hidden-lazy");
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join(".git/HEAD"), "ref: x\n").unwrap();
        std::fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        std::fs::write(root.join("node_modules/pkg/index.js"), "x\n").unwrap();
        std::fs::write(root.join("a.md"), "A\n").unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let ctx = ctx(&root, &policy, &[]);

        let out = vault_list(&serde_json::json!({"recursive": true}), &ctx);
        let paths: Vec<&str> = out.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["path"].as_str().unwrap())
            .collect();
        assert!(paths.contains(&"a.md"), "{paths:?}");
        assert!(
            paths.contains(&"node_modules"),
            "lazy 目录出一行：{paths:?}"
        );
        assert!(
            !paths.iter().any(|p| p.starts_with(".git")),
            "hidden 档不出现：{paths:?}"
        );
        assert!(
            !paths.iter().any(|p| p.starts_with("node_modules/")),
            "lazy 子树不展开（recursive 也不展开）：{paths:?}"
        );
        // 显式列出惰性目录本身同样为空（与 vault_search 不搜惰性条目同口径）：这是**决定**，
        // 不是漏实现——惰性语义是「不枚举」，不因调用方点名而改变。
        let out = vault_list(
            &serde_json::json!({"path": "node_modules", "recursive": true}),
            &ctx,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["entries"].as_array().unwrap().len(), 0, "{out:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 越界 / 非法目标各自有可区分错误码；不返回 vault 外任何条目。
    #[test]
    fn vault_list_rejects_out_of_vault_targets() {
        let (root, policy) = fixture_vault("list-reject");
        std::fs::write(root.join("a.md"), "A\n").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let escape = vault_list(&serde_json::json!({"path": "../outside"}), &ctx);
        assert_eq!(escape.value["code"], "fs_path_escape", "{escape:?}");
        let absolute = vault_list(&serde_json::json!({"path": "/etc"}), &ctx);
        assert_eq!(absolute.value["code"], "list_path_absolute", "{absolute:?}");
        let missing = vault_list(&serde_json::json!({"path": "missing"}), &ctx);
        assert_eq!(missing.value["code"], "fs_not_found", "{missing:?}");
        let not_dir = vault_list(&serde_json::json!({"path": "a.md"}), &ctx);
        assert_eq!(not_dir.value["code"], "list_not_a_directory", "{not_dir:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 结果只含 `path` 与 `kind`：不返回正文、大小、时间（不把 vault_list 变成 find 的 JSON 翻版）。
    #[test]
    fn vault_list_returns_only_path_and_kind() {
        let (root, policy) = fixture_vault("list-shape");
        std::fs::write(root.join("big.md"), "内容".repeat(2000)).unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let out = vault_list(&serde_json::json!({}), &ctx);
        assert!(out.succeeded(), "{out:?}");
        for entry in out.value["entries"].as_array().unwrap() {
            let keys: Vec<&str> = entry
                .as_object()
                .unwrap()
                .keys()
                .map(String::as_str)
                .collect();
            let mut keys = keys;
            keys.sort_unstable();
            assert_eq!(keys, vec!["kind", "path"], "{entry}");
        }
        let serialized = serde_json::to_string(&out.value).unwrap();
        assert!(!serialized.contains("内容"), "{serialized}");
        assert!(!serialized.contains("\"size\"") && !serialized.contains("mtime"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// `cli_run` 的工作区合同（change add-harness-vault-workspace-list design §3）：子进程从当前
    /// vault 启动、`PWD` 同步、主进程 cwd 不变。
    #[test]
    fn cli_run_uses_vault_as_working_directory() {
        let (root, policy) = fixture_vault("cli-cwd");
        let ctx = ctx(&root, &policy, &[]);
        let before = std::env::current_dir().unwrap();
        let out = cli_run(&serde_json::json!({"command": "pwd"}), &ctx, &|| false);
        assert!(out.succeeded(), "{out:?}");
        let printed = out.value["stdout"].as_str().unwrap().trim().to_string();
        assert_eq!(
            Path::new(&printed).canonicalize().unwrap(),
            root.canonicalize().unwrap(),
            "pwd 必须返回当前 vault（不是 /、不是主进程 cwd）"
        );
        // PWD 与真实工作目录一致（子进程看到的环境不撒谎）。
        let out = cli_run(
            &serde_json::json!({"command": "printenv", "args": ["PWD"]}),
            &ctx,
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(
            out.value["stdout"].as_str().unwrap().trim(),
            root.display().to_string()
        );
        assert_eq!(
            std::env::current_dir().unwrap(),
            before,
            "主进程 cwd MUST NOT 被 cli_run 改动"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// A/B 两个 vault 各落自己的根（每次 spawn 独立设置，不依赖上次调用）。
    #[test]
    fn cli_run_roots_follow_current_vault() {
        let (root_a, policy_a) = fixture_vault("cli-cwd-a");
        let (root_b, policy_b) = fixture_vault("cli-cwd-b");
        let before = std::env::current_dir().unwrap();
        for (root, policy) in [(&root_a, &policy_a), (&root_b, &policy_b)] {
            let ctx = ctx(root, policy, &[]);
            let out = cli_run(&serde_json::json!({"command": "pwd"}), &ctx, &|| false);
            assert!(out.succeeded(), "{out:?}");
            let printed = out.value["stdout"].as_str().unwrap().trim().to_string();
            assert_eq!(
                Path::new(&printed).canonicalize().unwrap(),
                root.canonicalize().unwrap()
            );
        }
        assert_eq!(std::env::current_dir().unwrap(), before);
        std::fs::remove_dir_all(&root_a).ok();
        std::fs::remove_dir_all(&root_b).ok();
    }

    #[test]
    fn patch_unique_hit_error_feeds_back() {
        let old = "foo\nbar\nfoo\n";
        let edits = vec![PatchEdit {
            old_string: "foo".into(),
            new_string: "x".into(),
        }];
        let err = apply_edits(old, &edits).unwrap_err();
        assert_eq!(err.value["code"], "patch_not_unique");
        let edits = vec![PatchEdit {
            old_string: "missing".into(),
            new_string: "x".into(),
        }];
        let err = apply_edits(old, &edits).unwrap_err();
        assert_eq!(err.value["code"], "patch_not_found");
        let edits = vec![PatchEdit {
            old_string: "bar".into(),
            new_string: "BAR".into(),
        }];
        assert_eq!(apply_edits(old, &edits).unwrap(), "foo\nBAR\nfoo\n");
    }

    #[test]
    fn create_refuses_existing_o_excl() {
        let (root, policy) = fixture_vault("create");
        std::fs::write(root.join("a.md"), "old").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let out = vault_create(&serde_json::json!({"path": "a.md", "content": "new"}), &ctx);
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "fs_already_exists");
        // 父目录不存在 ⇒ 自动补建（mkdir -p 语义，change add-harness-permission-modes）。
        let out = vault_create(
            &serde_json::json!({"path": "sub/b.md", "content": "x"}),
            &ctx,
        );
        assert!(out.succeeded(), "{out:?}");
        assert!(root.join("sub").is_dir());
        let out = vault_create(&serde_json::json!({"path": "b.md", "content": "new"}), &ctx);
        assert!(out.succeeded());
        assert_eq!(std::fs::read_to_string(root.join("b.md")).unwrap(), "new");
        std::fs::remove_dir_all(&root).ok();
    }

    /// M410 r3 finding 的 harness 层用例：深层路径直接 vault_create 成功（mkdir -p 语义）。
    /// 父目录补建实际落在 `fs_io::vault_create_file` → `ensure_parent_dirs`（fs_io 专用、
    /// 唯一一份）；本用例钉的是「模型经工具层直调深层路径」这条承诺链不断（fs 层语义不改）。
    #[test]
    fn vault_create_deep_path_creates_missing_parents() {
        let (root, policy) = fixture_vault("create-deep");
        let ctx = ctx(&root, &policy, &[]);
        let out = vault_create(
            &serde_json::json!({"path": "deep/a/b/c.md", "content": "x"}),
            &ctx,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["path"], "deep/a/b/c.md");
        assert!(root.join("deep/a/b").is_dir());
        assert_eq!(
            std::fs::read_to_string(root.join("deep/a/b/c.md")).unwrap(),
            "x"
        );
        // 已存在的深层文件照样拒（O_EXCL 语义不随补建改变）。
        let out = vault_create(
            &serde_json::json!({"path": "deep/a/b/c.md", "content": "y"}),
            &ctx,
        );
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "fs_already_exists");
        std::fs::remove_dir_all(&root).ok();
    }

    /// cli_run 的 purpose 校验（design §3.4）：缺省 / 空白串 / 纯空格同等拒绝，非空即过；
    /// 其他工具不受影响（本期 vault 写工具不加 purpose）。
    #[test]
    fn cli_purpose_requires_non_blank() {
        for args in [
            serde_json::json!({"command": "ls"}),
            serde_json::json!({"command": "ls", "purpose": ""}),
            serde_json::json!({"command": "ls", "purpose": "   "}),
            serde_json::json!({"command": "ls", "purpose": "\n\t"}),
            serde_json::json!({"command": "ls", "purpose": 1}),
        ] {
            let err = check_purpose("cli_run", &args).unwrap_err();
            assert_eq!(err.value["code"], "cli_purpose_missing", "{args}");
            assert!(
                err.value["message"].as_str().unwrap().contains("purpose"),
                "{args}"
            );
        }
        assert!(check_purpose(
            "cli_run",
            &serde_json::json!({"command": "ls", "purpose": " 列目录 "})
        )
        .is_ok());
        // 非 cli_run：恒过（purpose 不进判定层，也不给 vault 工具加这一字段）。
        assert!(check_purpose("vault_patch", &serde_json::json!({"path": "a.md"})).is_ok());
    }

    /// vault_move / vault_delete 的注册表路径与结果信封（成功 `{"ok": true, "path": …}`）。
    #[test]
    fn vault_move_and_delete_through_registry() {
        let (root, policy) = fixture_vault("move-delete");
        std::fs::create_dir_all(root.join("sub")).unwrap();
        std::fs::write(root.join("a.md"), "A").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let out = execute(
            "vault_move",
            &serde_json::json!({"path": "a.md", "new_path": "sub/a.md"}),
            &ctx,
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["path"], "sub/a.md");
        assert!(!root.join("a.md").exists());
        assert_eq!(std::fs::read_to_string(root.join("sub/a.md")).unwrap(), "A");

        let out = execute(
            "vault_delete",
            &serde_json::json!({"path": "sub/a.md"}),
            &ctx,
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["path"], "sub/a.md");
        assert!(!root.join("sub/a.md").exists());
        // 逃逸路径照样被拒（两端防护）。
        let out = execute(
            "vault_move",
            &serde_json::json!({"path": "sub", "new_path": "../escaped"}),
            &ctx,
            &|| false,
        );
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "fs_path_escape");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 批准预览：cli_run 带完整 argv + purpose，vault_move / vault_delete 带路径清单。
    #[test]
    fn approval_previews_carry_command_paths_and_purpose() {
        let (root, policy) = fixture_vault("preview");
        std::fs::write(root.join("a.md"), "old").unwrap();
        let ctx = ctx(&root, &policy, &[]);

        let preview = approval_preview(
            "cli_run",
            &serde_json::json!({"command": "npm", "args": ["install"], "purpose": " 装依赖 "}),
            &ctx,
        )
        .unwrap();
        assert_eq!(
            preview.argv.unwrap(),
            vec!["npm".to_string(), "install".into()]
        );
        assert_eq!(preview.purpose.as_deref(), Some("装依赖"));

        let preview = approval_preview(
            "vault_move",
            &serde_json::json!({"path": "a.md", "new_path": "notes/b.md"}),
            &ctx,
        )
        .unwrap();
        assert_eq!(
            preview.argv.unwrap(),
            vec!["a.md".to_string(), "notes/b.md".into()]
        );
        assert!(preview.purpose.is_none());

        let preview =
            approval_preview("vault_delete", &serde_json::json!({"path": "a.md"}), &ctx).unwrap();
        assert_eq!(preview.argv.unwrap(), vec!["a.md".to_string()]);
        assert!(preview.diff.is_none());
        std::fs::remove_dir_all(&root).ok();
    }

    /// 批准窗 CAS 的**接线**直测：预览取到的 revision 必须被当作执行基准，批准窗内文件被改即
    /// `document_conflict`。整合层的同一条链另见 `harness_runtime` 的
    /// `read_only_patch_approval_window_cas_conflict`（只读档 = Always Ask，patch 有批准窗）；
    /// 这条直测与档位无关，守住「接线本身不退化」。
    #[test]
    fn approval_preview_revision_guards_execute_window() {
        let (root, policy) = fixture_vault("cas-window");
        std::fs::write(root.join("a.md"), "old\n").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let args = serde_json::json!({
            "path": "a.md",
            "edits": [{"old_string": "old", "new_string": "patched"}],
        });
        let preview = approval_preview("vault_patch", &args, &ctx).unwrap();
        let revision = preview.revision.clone().expect("patch 预览带基准 revision");
        assert!(preview.diff.as_deref().unwrap().contains("-old"));

        // 批准窗内文件被外部修改 ⇒ 以预览基准执行必须被 CAS 拒掉（零覆盖）。
        std::fs::write(root.join("a.md"), "old\n用户手改\n").unwrap();
        let out = execute_with_revision("vault_patch", &args, &ctx, Some(&revision), &|| false);
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "document_conflict");
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            "old\n用户手改\n"
        );

        // 同一参数走「执行时刻当前值」（None）则照常成功——证明上一条的失败来自基准对账，
        // 不是参数或命中语义错。`old_string` 在新内容里唯一命中 ⇒ 替换后为 patched + 用户那行。
        let out = execute_with_revision("vault_patch", &args, &ctx, None, &|| false);
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            "patched\n用户手改\n"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// 工具集扩为 9：名字表、definitions 与 execute 注册表同源（清单外一律 tool_unknown）。
    #[test]
    fn tool_registry_has_nine_tools() {
        assert_eq!(TOOL_NAMES.len(), 9);
        let defined: Vec<String> = definitions()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(defined, TOOL_NAMES.to_vec());
        // cli_run 的 purpose 是 schema 必填（缺省即被入口校验拦下，但 schema 也要声明）。
        let cli = definitions()
            .into_iter()
            .find(|tool| tool["name"] == "cli_run")
            .unwrap();
        assert_eq!(
            cli["parameters"]["required"],
            serde_json::json!(["command", "purpose"])
        );
        // vault_list（change add-harness-vault-workspace-list）：参数面恰好五项、无必填项。
        let list = definitions()
            .into_iter()
            .find(|tool| tool["name"] == "vault_list")
            .unwrap();
        let mut properties: Vec<&str> = list["parameters"]["properties"]
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        properties.sort_unstable();
        assert_eq!(
            properties,
            vec!["cursor", "limit", "path", "path_glob", "recursive"]
        );
        assert!(
            list["parameters"].get("required").is_none(),
            "vault_list 全部参数可选：{list}"
        );
        assert_eq!(
            permission_subject(
                "vault_move",
                &serde_json::json!({"path": "a.md", "new_path": "b.md"})
            ),
            "a.md"
        );
        assert_eq!(
            permission_subject("vault_delete", &serde_json::json!({"path": "a.md"})),
            "a.md"
        );
        // argv 的单一取法：主体串由 cli_argv 拼出。
        let args = serde_json::json!({"command": "echo", "args": ["hi"], "purpose": "打招呼"});
        assert_eq!(cli_argv(&args), vec!["echo".to_string(), "hi".to_string()]);
        assert_eq!(permission_subject("cli_run", &args), "echo hi");
    }

    /// `vault_list` 的 description 承担「何时不该用它」的边界（change add-harness-vault-workspace-list
    /// 的内部证据：10/28 的真实会话里 vault_list 返回 0 条时归因不明，模型随后转去 `cli_run` 取
    /// 时间戳——见 `.local/reports/harness-tool-principles-oct29/internal-evidence.md` 的 F5）。
    /// 边界句一旦被删就回到旧描述，工具选择随之退回原状——逐句钉住，缺失时报出是哪一句。能力面
    /// （参数恰好五项、无必填）由 `tool_registry_has_nine_tools` 钉住，这里只钉文本，不另立一份
    /// schema 断言。
    #[test]
    fn vault_list_description_keeps_boundaries() {
        let list = definitions()
            .into_iter()
            .find(|tool| tool["name"] == "vault_list")
            .unwrap();
        let description = list["description"].as_str().unwrap();
        // design §5.1 的三组边界各句都钉住（删任何一句即红），失败信息点出缺的是哪一组、哪一句。
        for (group, clause) in [
            // ① 可见性与文件树同源：hidden 不可见、lazy 不展开、0 条有歧义。
            ("可见性", "可见性与文件树同源"),
            ("可见性", "hidden 条目不出现"),
            ("可见性", "lazy 子树只出一行不展开"),
            ("可见性", "也可能是被忽略规则过滤"),
            // ② 契约不返回的东西：正文，以及大小 / 修改时间 / 权限这类元数据。
            ("不返回", "不返回正文"),
            ("不返回", "不返回大小、修改时间、权限"),
            // ③ 越界能力的出口：元数据 / 隐藏项 / 多目标路径 / vault 外路径 → cli_run。
            ("cli_run 出口", "需要这些元数据、隐藏项"),
            ("cli_run 出口", "多目标路径或 vault 外路径时用 cli_run"),
        ] {
            assert!(
                description.contains(clause),
                "vault_list description 缺少「{group}」边界句「{clause}」：{description}"
            );
        }
    }

    // -----------------------------------------------------------------------
    // 调度工具（change add-cron-conversational-registration）
    // -----------------------------------------------------------------------

    struct CreatePort {
        outcome: cron::CronCreateOutcome,
        seen: std::sync::Mutex<Option<cron::CronTaskDraft>>,
    }

    impl CreatePort {
        fn new(outcome: cron::CronCreateOutcome) -> Self {
            Self {
                outcome,
                seen: std::sync::Mutex::new(None),
            }
        }
    }

    impl cron::CronPort for CreatePort {
        fn create(
            &self,
            draft: cron::CronTaskDraft,
            _revision: Option<&str>,
        ) -> Result<cron::CronCreateOutcome, cron::CronToolError> {
            *self.seen.lock().unwrap() = Some(draft);
            Ok(self.outcome.clone())
        }
        fn list(&self) -> Result<Vec<cron::CronTaskSummary>, cron::CronToolError> {
            unreachable!("本用例不走 list")
        }
        fn remove(&self, _id: &str) -> Result<cron::CronRemoveOutcome, cron::CronToolError> {
            unreachable!("本用例不走 remove")
        }
        fn pause(
            &self,
            _id: &str,
            _paused: bool,
        ) -> Result<cron::CronPauseOutcome, cron::CronToolError> {
            unreachable!("本用例不走 pause")
        }
    }

    struct ListPort(Vec<cron::CronTaskSummary>);

    impl cron::CronPort for ListPort {
        fn create(
            &self,
            _draft: cron::CronTaskDraft,
            _revision: Option<&str>,
        ) -> Result<cron::CronCreateOutcome, cron::CronToolError> {
            unreachable!("本用例不走 create")
        }
        fn list(&self) -> Result<Vec<cron::CronTaskSummary>, cron::CronToolError> {
            Ok(self.0.clone())
        }
        fn remove(&self, _id: &str) -> Result<cron::CronRemoveOutcome, cron::CronToolError> {
            unreachable!("本用例不走 remove")
        }
        fn pause(
            &self,
            _id: &str,
            _paused: bool,
        ) -> Result<cron::CronPauseOutcome, cron::CronToolError> {
            unreachable!("本用例不走 pause")
        }
    }

    struct FailPort(cron::CronToolError);

    impl cron::CronPort for FailPort {
        fn create(
            &self,
            _draft: cron::CronTaskDraft,
            _revision: Option<&str>,
        ) -> Result<cron::CronCreateOutcome, cron::CronToolError> {
            Err(self.0.clone())
        }
        fn list(&self) -> Result<Vec<cron::CronTaskSummary>, cron::CronToolError> {
            Err(self.0.clone())
        }
        fn remove(&self, _id: &str) -> Result<cron::CronRemoveOutcome, cron::CronToolError> {
            Err(self.0.clone())
        }
        fn pause(
            &self,
            _id: &str,
            _paused: bool,
        ) -> Result<cron::CronPauseOutcome, cron::CronToolError> {
            Err(self.0.clone())
        }
    }

    fn cron_task(id: &str) -> crate::config::CronTask {
        crate::config::CronTask {
            id: id.to_string(),
            name: "写日记".to_string(),
            vault: "/tmp/vault-a".to_string(),
            at: "21:00".to_string(),
            days: crate::config::CronWeekday::ALL.to_vec(),
            every_hours: None,
            prompt: "写今日 log".to_string(),
            delivery: crate::config::DeliveryPolicy::NotifyThenRun,
            session: crate::config::SessionShape::New,
            model: None,
            paused: false,
            executor: crate::config::CronExecutor::Agent,
            script: String::new(),
            interpreter: crate::config::CronInterpreter::Bash,
            script_args: Vec::new(),
            timeout: crate::config::DEFAULT_SCRIPT_TIMEOUT_SECS,
            write_dirs: Vec::new(),
            net_hosts: Vec::new(),
        }
    }

    fn cron_ctx<'a>(
        root: &'a Path,
        policy: &'a IgnorePolicy,
        skills: &'a [SkillEntry],
        port: &'a dyn cron::CronPort,
    ) -> ToolContext<'a> {
        ToolContext {
            root,
            policy,
            skills,
            cron: Some(port),
            landing: None,
            web: None,
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(|| false),
            policy_tool: false,
            reads: None,
        }
    }

    /// 三件调度工具的名字表与定义同源；`definitions()` 的 9 件清单不掺它们
    /// （cron 交接 / 子运行的白名单都以 `TOOL_NAMES` 为界）。
    #[test]
    fn cron_tool_definitions_match_the_name_table() {
        let defined: Vec<String> = cron_definitions()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(
            defined,
            CRON_TOOL_NAMES.map(str::to_string).to_vec(),
            "定义面与名字表必须同源"
        );
        for name in CRON_TOOL_NAMES {
            assert!(
                !TOOL_NAMES.contains(&name),
                "{name} 不属于 vault 工具名表（否则无人值守运行会拿到它）"
            );
            assert!(
                !definitions().iter().any(|tool| tool["name"] == name),
                "{name} 不在 9 件 vault 定义里"
            );
        }
        // `create` 的三个必填参数与 design §2.3 一致。
        let create = cron_definitions()
            .into_iter()
            .find(|tool| tool["name"] == "cron_task_create")
            .unwrap();
        assert_eq!(
            create["parameters"]["required"],
            serde_json::json!(["id", "name", "at"])
        );
    }

    /// 脚本任务的批准卡载荷：带 script 对象，网络档由宿主按 net_hosts 算好。
    #[test]
    fn cron_create_preview_carries_script_object() {
        let (root, policy) = fixture_vault("cron-script-preview");
        let skills: Vec<SkillEntry> = Vec::new();
        let args = serde_json::json!({
            "id": "s1", "name": "n", "at": "09:00", "executor": "script",
            "script": "a.sh", "script_body": "echo hi\n", "write_dirs": ["out"],
            "net_hosts": ["h.example.test"], "explanation": "说明"
        });
        let absent = approval_preview("cron_task_create", &args, &ctx(&root, &policy, &skills))
            .err()
            .expect("脚本审批需要实际端口");
        assert_eq!(code_of(&absent), "tool_unknown");
        let task = cron::create_preview(
            &cron::CronTaskDraft::from_args(&args, root.to_str().unwrap()),
            &cron::LocalNow::now(),
        );
        assert_eq!(task["executor"], "script");
        assert_eq!(task["script"]["network"], "outbound_unrestricted");
        assert_eq!(task["script"]["body"], "echo hi\n");
        assert_eq!(task["script"]["scan"]["status"], "ok");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 预览失败即不进批准闸：`cron_task_confirm_script` 无端口时直接回送 tool_unknown，不再给
    /// 最小快照回退（review-management 建议的收口）。
    #[test]
    fn cron_confirm_preview_fails_closed_without_a_port() {
        let (root, policy) = fixture_vault("cron-confirm-noport");
        let skills: Vec<SkillEntry> = Vec::new();
        let empty_ctx = ctx(&root, &policy, &skills);
        let err = approval_preview(
            "cron_task_confirm_script",
            &serde_json::json!({ "id": "t1" }),
            &empty_ctx,
        )
        .err()
        .expect("预览必须失败");
        assert_eq!(code_of(&err), "tool_unknown");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 没有端口（无人值守运行 / 子运行）时，三件调度工具就是清单外的工具名：不可执行。
    #[test]
    fn cron_tools_are_unknown_without_a_port() {
        let (root, policy) = fixture_vault("cron-no-port");
        let skills: Vec<SkillEntry> = Vec::new();
        let empty_ctx = ctx(&root, &policy, &skills);
        let out = execute(
            "cron_task_create",
            &serde_json::json!({"id": "a", "at": "21:00", "prompt": "p"}),
            &empty_ctx,
            &|| false,
        );
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "tool_unknown");
        std::fs::remove_dir_all(&root).ok();
    }

    /// `create` 回执：参数 → 草稿的映射（`vault` 缺省填当前 vault 根）、`effect` / `skip_today`
    /// 原样投影。区分度：把 `skip_today` 写死 false、或漏掉 vault 缺省，本用例必 FAIL。
    #[test]
    fn cron_task_create_receipt_maps_draft_and_effect() {
        let (root, policy) = fixture_vault("cron-create");
        let skills: Vec<SkillEntry> = Vec::new();
        let port = CreatePort::new(cron::CronCreateOutcome {
            task: cron_task("daily-log"),
            effect: cron::CronEffect::Active,
            skip_today: true,
            notice: None,
        });
        let out = execute(
            "cron_task_create",
            &serde_json::json!({"id": "daily-log", "at": "21:00", "prompt": "写今日 log"}),
            &cron_ctx(&root, &policy, &skills, &port),
            &|| false,
        );
        assert!(out.succeeded(), "{:?}", out.value);
        assert_eq!(out.value["effect"], "active");
        assert_eq!(out.value["skip_today"], serde_json::json!(true));
        assert_eq!(out.value["task"]["id"], "daily-log");
        assert_eq!(out.value["task"]["days"][0], "mon");
        assert_eq!(out.value["task"]["delivery"], "notify-then-run");

        let seen = port.seen.lock().unwrap().clone().expect("端口应收到草稿");
        assert_eq!(
            seen.vault,
            Some(serde_json::Value::String(root.display().to_string())),
            "vault 缺省必须落成当前 vault 根"
        );
        assert!(seen.days.is_none(), "没给的键不进草稿");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 注册回执的通知送不出去告知（M635）：`notice` 在场时原样进回执；缺席时回执里**没有这个
    /// 键**（不是空串）——模型按「有没有 notice」决定要不要转达，空串会被读成「说坏了但没话说」。
    #[test]
    fn cron_task_create_receipt_carries_notify_permission_notice() {
        let (root, policy) = fixture_vault("cron-create-notice");
        let skills: Vec<SkillEntry> = Vec::new();
        let notice = cron::notify_permission_notice(
            cron::NotifyPermission::Unrecognized,
            crate::config::UiLanguage::Zh,
        )
        .unwrap();

        let port = CreatePort::new(cron::CronCreateOutcome {
            task: cron_task("daily-log"),
            effect: cron::CronEffect::Active,
            skip_today: false,
            notice: Some(notice),
        });
        let out = execute(
            "cron_task_create",
            &serde_json::json!({"id": "daily-log", "at": "21:00", "prompt": "写今日 log"}),
            &cron_ctx(&root, &policy, &skills, &port),
            &|| false,
        );
        assert!(out.succeeded(), "{:?}", out.value);
        assert_eq!(out.value["notice"], notice);

        let port = CreatePort::new(cron::CronCreateOutcome {
            task: cron_task("daily-log"),
            effect: cron::CronEffect::Active,
            skip_today: false,
            notice: None,
        });
        let out = execute(
            "cron_task_create",
            &serde_json::json!({"id": "daily-log", "at": "21:00", "prompt": "写今日 log"}),
            &cron_ctx(&root, &policy, &skills, &port),
            &|| false,
        );
        assert!(out.succeeded(), "{:?}", out.value);
        assert!(
            out.value.get("notice").is_none(),
            "通知送得出去时回执 MUST NOT 出现 notice 键：{:?}",
            out.value
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// `list` 回执：`last_fired` 缺席时是 null；给出时原样带出。
    #[test]
    fn cron_task_list_receipt_reports_last_fired() {
        let (root, policy) = fixture_vault("cron-list");
        let skills: Vec<SkillEntry> = Vec::new();
        let mut summary = cron::CronTaskSummary {
            id: "a".to_string(),
            name: "任务 A".to_string(),
            vault: "/tmp/v".to_string(),
            at: "21:00".to_string(),
            days: crate::config::CronWeekday::ALL.to_vec(),
            every_hours: None,
            delivery: crate::config::DeliveryPolicy::NotifyThenRun,
            session: crate::config::SessionShape::New,
            paused: false,
            executor: "agent",
            script: String::new(),
            write_dirs: Vec::new(),
            net_hosts: Vec::new(),
            last_fired: None,
            next_fire: None,
            last_run: None,
            runs: Vec::new(),
            today_tokens: None,
        };
        let port = ListPort(vec![summary.clone()]);
        let out = execute(
            "cron_task_list",
            &serde_json::json!({}),
            &cron_ctx(&root, &policy, &skills, &port),
            &|| false,
        );
        assert!(out.succeeded(), "{:?}", out.value);
        assert!(out.value["tasks"][0]["last_fired"].is_null());

        summary.last_fired = Some("2026-10-19".to_string());
        let port = ListPort(vec![summary]);
        let out = execute(
            "cron_task_list",
            &serde_json::json!({}),
            &cron_ctx(&root, &policy, &skills, &port),
            &|| false,
        );
        assert_eq!(out.value["tasks"][0]["last_fired"], "2026-10-19");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 失败回执：错误码与 message 原样回送（模型据此重试）；缺 `id` 的 remove 被入口拦下。
    #[test]
    fn cron_tool_failures_use_the_structured_envelope() {
        let (root, policy) = fixture_vault("cron-fail");
        let skills: Vec<SkillEntry> = Vec::new();
        let port = FailPort(cron::CronToolError {
            code: "cron_task_not_found".to_string(),
            message: "任务 id \"x\" 不存在".to_string(),
            field: Some("id".to_string()),
            reason: Some("不存在该任务".to_string()),
            task: Some("x".to_string()),
        });
        let out = execute(
            "cron_task_remove",
            &serde_json::json!({"id": "x"}),
            &cron_ctx(&root, &policy, &skills, &port),
            &|| false,
        );
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "cron_task_not_found");
        assert!(out.value["message"].as_str().unwrap().contains("不存在"));

        let out = execute(
            "cron_task_remove",
            &serde_json::json!({"id": "  "}),
            &cron_ctx(&root, &policy, &skills, &port),
            &|| false,
        );
        assert_eq!(out.value["code"], "cron_task_invalid");
        assert_eq!(out.value["message"], "id：缺失或不是字符串");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 主体串（design §6.2）：`id + at + days`，**不含 prompt**；改 prompt 不改缓存键。
    #[test]
    fn cron_permission_subject_is_id_at_days_without_prompt() {
        let first = serde_json::json!({
            "id": "daily-log", "at": "21:00", "prompt": "写今日 log",
            "days": ["mon", "wed"]
        });
        let renamed_prompt = serde_json::json!({
            "id": "daily-log", "at": "21:00", "prompt": "换一段完全不同的载荷",
            "days": ["mon", "wed"]
        });
        let later = serde_json::json!({
            "id": "daily-log", "at": "22:00", "prompt": "写今日 log",
            "days": ["mon", "wed"]
        });
        assert_eq!(
            permission_subject("cron_task_create", &first),
            "daily-log 21:00 mon,wed"
        );
        assert_eq!(
            permission_subject("cron_task_create", &first),
            permission_subject("cron_task_create", &renamed_prompt),
            "改 prompt 不改变「它是哪条任务」"
        );
        assert_ne!(
            permission_subject("cron_task_create", &first),
            permission_subject("cron_task_create", &later),
            "改时间必须换缓存键"
        );
        assert_eq!(
            permission_subject("cron_task_remove", &serde_json::json!({"id": "daily-log"})).trim(),
            "daily-log",
            "remove 只有 id"
        );
        assert_eq!(
            permission_subject("cron_task_list", &serde_json::json!({})),
            ""
        );
    }

    /// 批准预览：`cron_task` 载荷带五要素 + prompt 全文 + `skip_today`；其余预览字段为空。
    #[test]
    fn cron_create_approval_preview_carries_the_five_elements() {
        let (root, policy) = fixture_vault("cron-preview");
        let skills: Vec<SkillEntry> = Vec::new();
        let args = serde_json::json!({
            "id": "daily-log", "at": "21:00", "prompt": "写今日 log",
            "days": ["mon"], "delivery": "run-then-notify", "session": "dedicated"
        });
        let preview = approval_preview("cron_task_create", &args, &ctx(&root, &policy, &skills))
            .expect("预览不校验参数");
        assert!(preview.diff.is_none());
        assert!(preview.argv.is_none());
        let cron_task = preview.cron_task.expect("create 预览必须带 cron_task");
        assert_eq!(cron_task["op"], "create");
        assert_eq!(cron_task["id"], "daily-log");
        assert_eq!(cron_task["at"], "21:00");
        assert_eq!(cron_task["days"], serde_json::json!(["mon"]));
        assert_eq!(cron_task["delivery"], "run-then-notify");
        assert_eq!(cron_task["session"], "dedicated");
        assert_eq!(cron_task["vault"], root.display().to_string());
        assert_eq!(cron_task["prompt"], "写今日 log");
        assert!(cron_task["skip_today"].is_boolean());
        std::fs::remove_dir_all(&root).ok();
    }

    /// 删除预览：id + at（at 从配置文件只读查出；文件不存在时为 null）。
    #[test]
    fn cron_remove_approval_preview_looks_up_the_existing_at() {
        let (root, policy) = fixture_vault("cron-preview-remove");
        let skills: Vec<SkillEntry> = Vec::new();
        let _xdg = crate::test_support::xdg_test_lock();
        _xdg.set_config_home(root.join("xdg"));
        std::fs::create_dir_all(root.join("xdg/lumir")).unwrap();
        std::fs::write(
            root.join("xdg/lumir/config.json"),
            r#"{"cron":{"tasks":[{"id":"daily-log","vault":"/tmp/v","at":"21:00","prompt":"p"}]}}"#,
        )
        .unwrap();

        let preview = approval_preview(
            "cron_task_remove",
            &serde_json::json!({"id": "daily-log"}),
            &ctx(&root, &policy, &skills),
        )
        .unwrap();
        let cron_task = preview.cron_task.expect("remove 预览必须带 cron_task");
        assert_eq!(cron_task["op"], "remove");
        assert_eq!(cron_task["id"], "daily-log");
        assert_eq!(cron_task["at"], "21:00");

        let preview = approval_preview(
            "cron_task_remove",
            &serde_json::json!({"id": "missing"}),
            &ctx(&root, &policy, &skills),
        )
        .unwrap();
        assert!(preview.cron_task.unwrap()["at"].is_null());
        std::fs::remove_dir_all(&root).ok();
    }

    /// 内置 lumir 经 skill_load 返回嵌入正文；其它文件名一律「缺文件」，不碰磁盘。
    #[test]
    fn skill_load_serves_the_embedded_builtin_body_only() {
        let _counter_lock = skill_content_test_lock();
        let (root, policy) = fixture_vault("skill-builtin");
        let skills = super::super::context::discover_skills(&root);
        let ctx = ctx(&root, &policy, &skills);
        let out = skill_load(&serde_json::json!({"name": "lumir"}), &ctx);
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(
            out.value["content"],
            super::super::context::BUILTIN_LUMIR_SKILL
        );
        let out = skill_load(
            &serde_json::json!({"name": "lumir", "file": "protected.json"}),
            &ctx,
        );
        assert_eq!(code_of(&out), "skill_file_missing", "{out:?}");
        let out = skill_load(&serde_json::json!({"name": "lumir", "file": "../x"}), &ctx);
        assert_eq!(code_of(&out), "skill_path_escape", "{out:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn skill_load_confined_to_skill_root() {
        let _counter_lock = skill_content_test_lock();
        let (root, policy) = fixture_vault("skill");
        std::fs::create_dir_all(root.join(".agents/skills/demo")).unwrap();
        std::fs::write(root.join(".agents/skills/demo/SKILL.md"), "demo body").unwrap();
        std::fs::write(root.join(".agents/skills/demo/secret.txt"), "nope").unwrap();
        std::fs::write(root.join("outside.txt"), "outside").unwrap();
        let skills = super::super::context::discover_skills(&root);
        let ctx = ctx(&root, &policy, &skills);
        let out = skill_load(&serde_json::json!({"name": "demo"}), &ctx);
        assert!(out.succeeded());
        assert_eq!(out.value["content"], "demo body");
        let out = skill_load(&serde_json::json!({"name": "../demo"}), &ctx);
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "skill_name_invalid");
        let out = skill_load(
            &serde_json::json!({"name": "demo", "file": "../outside.txt"}),
            &ctx,
        );
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "skill_path_escape");
        let out = skill_load(&serde_json::json!({"name": "missing"}), &ctx);
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "skill_not_found");
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn cli_runs_argv_without_shell() {
        let (root, policy) = fixture_vault("cli-argv");
        let ctx = ctx(&root, &policy, &[]);
        let out = cli_run(
            &serde_json::json!({"command": "echo", "args": ["hi"]}),
            &ctx,
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["stdout"].as_str().unwrap().trim(), "hi");
        let out = cli_run(
            &serde_json::json!({"command": "definitely-not-a-real-cmd-xyz"}),
            &ctx,
            &|| false,
        );
        assert!(!out.succeeded());
        assert_eq!(out.value["code"], "cli_spawn_failed");
        std::fs::remove_dir_all(&root).ok();
    }

    // ---- cli_run 超时管整次调用（change fix-cli-run-timeout-whole-call-dec08）----
    //
    // 夹具约定：孙进程是 `sleep 9`（远长于测试超时 + 余量）。回退到「只杀直接子进程 + join 读线程」
    // 时，调用要等孙进程睡完才返回，耗时断言（< 超时 + 余量）因此在 ~9 秒后红——不会挂住整个套件；
    // 孙进程的 pid 由 shell 写进 vault 根下的 `gc.pid`，用来断言「整组已被清理」。

    /// 测试用短超时与余量：返回耗时必须落在 [超时, 超时 + 余量) 内。
    #[cfg(unix)]
    const TEST_TIMEOUT_MS: u128 = 1_500;
    #[cfg(unix)]
    const TEST_MARGIN: std::time::Duration = std::time::Duration::from_millis(3_000);

    /// 兜底清理：断言失败（或回退实现）时孙进程还活着，drop 时补一刀，避免残留 `sleep`。
    /// 「孙进程已死」的断言通过后必须 `disarm`——此后这个 pid 可能已被别的进程复用，不能再杀。
    #[cfg(unix)]
    struct KillOnDrop {
        pid: i32,
        armed: bool,
    }
    #[cfg(unix)]
    impl KillOnDrop {
        fn disarm(&mut self) {
            self.armed = false;
        }
    }
    #[cfg(unix)]
    impl Drop for KillOnDrop {
        fn drop(&mut self) {
            if self.armed {
                unsafe {
                    libc::kill(self.pid, libc::SIGKILL);
                }
            }
        }
    }

    /// 读 shell 写进 vault 根下的 pid 文件（文件刚创建时可能还是空的，调用方在需要时自行重试）。
    #[cfg(unix)]
    fn try_read_pid_file(root: &Path, name: &str) -> Option<i32> {
        std::fs::read_to_string(root.join(name))
            .ok()?
            .trim()
            .parse()
            .ok()
    }

    #[cfg(unix)]
    fn read_pid_file(root: &Path, name: &str) -> i32 {
        try_read_pid_file(root, name).unwrap_or_else(|| panic!("shell 应已写下 {name}"))
    }

    #[cfg(unix)]
    fn read_grandchild_pid(root: &Path) -> KillOnDrop {
        KillOnDrop {
            pid: read_pid_file(root, "gc.pid"),
            armed: true,
        }
    }

    /// `ps` 读到的进程状态；进程已不存在（包括已被回收）时为空串。
    #[cfg(unix)]
    fn process_stat(pid: i32) -> String {
        let out = std::process::Command::new("ps")
            .args(["-o", "stat=", "-p", &pid.to_string()])
            .output()
            .expect("ps");
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    /// 直接子进程必须已被回收（不是僵尸）：超时路径上漏掉 `child.wait()` 会让它一直留着。
    #[cfg(unix)]
    fn assert_reaped(pid: i32) {
        let stat = process_stat(pid);
        assert!(
            !stat.starts_with('Z'),
            "直接子进程 {pid} 仍是僵尸（状态 {stat}）：超时后未回收"
        );
    }

    #[cfg(unix)]
    fn pid_alive(pid: i32) -> bool {
        unsafe { libc::kill(pid, 0) == 0 }
    }

    /// 等进程消失（被杀进程要由 init 回收，最长等 3 秒）；返回最终是否仍活着。
    #[cfg(unix)]
    fn still_alive_after_grace(pid: i32) -> bool {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
        while pid_alive(pid) && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        pid_alive(pid)
    }

    /// 以 `sh -c <script>` 跑一次 cli_run_within（aborted 恒假），返回结果与耗时。
    #[cfg(unix)]
    fn run_sh(
        root: &Path,
        policy: &IgnorePolicy,
        script: &str,
        timeout_ms: u128,
    ) -> (ToolOutput, std::time::Duration) {
        run_sh_with_aborted(root, policy, script, timeout_ms, &|| false)
    }

    /// 同 [`run_sh`]，但带可翻转的 `aborted` 判据（停止路径的测试用）。
    #[cfg(unix)]
    fn run_sh_with_aborted(
        root: &Path,
        policy: &IgnorePolicy,
        script: &str,
        timeout_ms: u128,
        aborted: &dyn Fn() -> bool,
    ) -> (ToolOutput, std::time::Duration) {
        let ctx = ctx(root, policy, &[]);
        let started = std::time::Instant::now();
        let out = cli_run_within(
            &serde_json::json!({"command": "sh", "args": ["-c", script]}),
            &ctx,
            timeout_ms,
            aborted,
        );
        (out, started.elapsed())
    }

    /// 孙进程握着管道，直接子进程**已正常退出**：调用必须卡在截止时间返回 `cli_timeout`（不是
    /// 等孙进程睡完），孙进程随整组被清理。
    #[cfg(unix)]
    #[test]
    fn cli_run_timeout_covers_pipe_holding_descendant_after_direct_child_exit() {
        let (root, policy) = fixture_vault("cli-timeout-exited");
        let (out, elapsed) = run_sh(
            &root,
            &policy,
            "sleep 9 & echo $! > gc.pid; echo $$ > child.pid; echo out",
            TEST_TIMEOUT_MS,
        );
        let mut grandchild = read_grandchild_pid(&root);
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "cli_timeout", "{out:?}");
        assert!(
            out.value["message"]
                .as_str()
                .unwrap()
                .contains("主进程已退出"),
            "message 应点明主进程已退出、后台进程占着管道：{out:?}"
        );
        assert!(
            elapsed.as_millis() >= TEST_TIMEOUT_MS
                && elapsed < std::time::Duration::from_millis(TEST_TIMEOUT_MS as u64) + TEST_MARGIN,
            "调用必须在截止时间附近返回，实际 {elapsed:?}"
        );
        assert!(
            !still_alive_after_grace(grandchild.pid),
            "孙进程 {} 必须随进程组被清理",
            grandchild.pid
        );
        // 孙进程已死：此后 pid 可能被复用，守卫解除（只在断言失败提前 panic 时才补杀）。
        grandchild.disarm();
        assert_reaped(read_pid_file(&root, "child.pid"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 直接子进程自己也还在跑（超时杀的就是它），孙进程握着管道：同样不得拖过截止时间，
    /// 孙进程也必须被清理（只 `child.kill()` 杀不到它）。
    #[cfg(unix)]
    #[test]
    fn cli_run_timeout_kills_whole_process_group_while_direct_child_still_running() {
        let (root, policy) = fixture_vault("cli-timeout-running");
        let (out, elapsed) = run_sh(
            &root,
            &policy,
            "sleep 9 & echo $! > gc.pid; echo $$ > child.pid; sleep 9",
            TEST_TIMEOUT_MS,
        );
        let mut grandchild = read_grandchild_pid(&root);
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "cli_timeout", "{out:?}");
        assert!(
            elapsed.as_millis() >= TEST_TIMEOUT_MS
                && elapsed < std::time::Duration::from_millis(TEST_TIMEOUT_MS as u64) + TEST_MARGIN,
            "调用必须在截止时间附近返回，实际 {elapsed:?}"
        );
        assert!(
            !still_alive_after_grace(grandchild.pid),
            "孙进程 {} 必须随进程组被清理",
            grandchild.pid
        );
        // 孙进程已死：此后 pid 可能被复用，守卫解除（只在断言失败提前 panic 时才补杀）。
        grandchild.disarm();
        assert_reaped(read_pid_file(&root, "child.pid"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 直接子进程退出后**不被回收**，僵尸一直占着 pid（= 进程组号）直到 killpg 之后：采样窗口取在
    /// 子进程已退出、截止时间未到的中段，此刻 `ps` 必须读到 Z；调用返回后它必须已被回收，孙进程已死。
    /// 对应加固 P3-1：组号在 killpg 之前不可能被复用。
    #[cfg(unix)]
    #[test]
    fn cli_run_keeps_exited_child_as_zombie_until_group_is_killed() {
        let (root, policy) = fixture_vault("cli-hold-zombie");
        let (out, child_pid, mut grandchild) = std::thread::scope(|scope| {
            let call = scope.spawn(|| {
                run_sh(
                    &root,
                    &policy,
                    "sleep 9 & echo $! > gc.pid; echo $$ > child.pid; echo out",
                    2_500,
                )
            });
            // 等 shell 写好两个 pid 文件（先 gc.pid 后 child.pid），再等它退出，落在窗口中段采样。
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
            let child_pid = loop {
                if let Some(pid) = try_read_pid_file(&root, "child.pid") {
                    break pid;
                }
                assert!(
                    std::time::Instant::now() < deadline,
                    "shell 未写下 child.pid"
                );
                std::thread::sleep(std::time::Duration::from_millis(10));
            };
            let grandchild = read_grandchild_pid(&root);
            std::thread::sleep(std::time::Duration::from_millis(600));
            let stat = process_stat(child_pid);
            assert!(
                stat.starts_with('Z'),
                "截止时间之前，已退出的直接子进程必须保持僵尸（未回收），实际状态 {stat:?}"
            );
            let (out, _) = call.join().unwrap();
            (out, child_pid, grandchild)
        });
        assert_eq!(out.value["code"], "cli_timeout", "{out:?}");
        assert_reaped(child_pid);
        assert!(!still_alive_after_grace(grandchild.pid));
        grandchild.disarm();
        std::fs::remove_dir_all(&root).ok();
    }

    /// 直接子进程自己关掉 stdout / stderr 后继续运行：管道早已没有写端，EOF 立刻到，调用只剩「等直接子进程
    /// 退出」这一件事——它必须同样卡在截止时间返回 `cli_timeout`（不是阻塞到子进程退出后返回成功信封）。
    /// 钉住 `poll_cli_child_exited` 的判别：`WNOHANG` 下 `waitid` 返回 0 只表示「调用成功」，
    /// 子进程真的退出了才看 `si_pid`；把 0 当成「已退出」会让正常完成路径上没有截止时间的 `child.wait()`
    /// 一直阻塞（评审 r2 的 m5 变异体）。
    #[cfg(unix)]
    #[test]
    fn cli_run_timeout_covers_direct_child_that_closed_its_pipes_and_keeps_running() {
        let (root, policy) = fixture_vault("cli-closed-pipes");
        // exec 换成 sleep 后它就是直接子进程本身（pid 不变），child.pid 因此就是被杀、被回收的那个。
        let (out, elapsed) = run_sh(
            &root,
            &policy,
            "echo $$ > child.pid; exec >&- 2>&-; sleep 9",
            TEST_TIMEOUT_MS,
        );
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "cli_timeout", "{out:?}");
        let message = out.value["message"].as_str().unwrap();
        assert!(
            message.contains("超时（") && !message.contains("主进程已退出"),
            "直接子进程仍在运行，应走「超时」文案：{out:?}"
        );
        assert!(
            elapsed.as_millis() >= TEST_TIMEOUT_MS
                && elapsed < std::time::Duration::from_millis(TEST_TIMEOUT_MS as u64) + TEST_MARGIN,
            "调用必须在截止时间附近返回，实际 {elapsed:?}"
        );
        assert_reaped(read_pid_file(&root, "child.pid"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 同一次调用里既有已重定向 stdio 的后台进程，也有握管道的后台进程：走超时清理时整组被杀，两个都不再
    /// 存活（spec「超时清理连同已重定向 stdio 的后台进程一并终止」）。与「正常返回时不清理已重定向进程」
    /// （`cli_run_leaves_descendant_that_released_the_pipes_alone`）合起来，钉住「超时才清理」的边界。
    #[cfg(unix)]
    #[test]
    fn cli_run_timeout_also_kills_redirected_background_process_in_the_group() {
        let (root, policy) = fixture_vault("cli-mixed-bg");
        let (out, _) = run_sh(
            &root,
            &policy,
            "sleep 9 >/dev/null 2>&1 & echo $! > r.pid; sleep 9 & echo $! > h.pid; echo out",
            TEST_TIMEOUT_MS,
        );
        let mut redirected = KillOnDrop {
            pid: read_pid_file(&root, "r.pid"),
            armed: true,
        };
        let mut holder = KillOnDrop {
            pid: read_pid_file(&root, "h.pid"),
            armed: true,
        };
        assert_eq!(out.value["code"], "cli_timeout", "{out:?}");
        assert!(
            !still_alive_after_grace(holder.pid),
            "握管道的后台进程 {} 必须被清理",
            holder.pid
        );
        assert!(
            !still_alive_after_grace(redirected.pid),
            "已重定向 stdio 的后台进程 {} 仍在进程组内，超时时必须一并终止",
            redirected.pid
        );
        redirected.disarm();
        holder.disarm();
        std::fs::remove_dir_all(&root).ok();
    }

    /// 没有后代的普通超时：行为照旧（`cli_timeout`、截止时间附近返回）。
    #[cfg(unix)]
    #[test]
    fn cli_run_timeout_without_descendants_still_times_out() {
        let (root, policy) = fixture_vault("cli-timeout-plain");
        let (out, elapsed) = run_sh(&root, &policy, "sleep 9", TEST_TIMEOUT_MS);
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "cli_timeout", "{out:?}");
        assert!(
            elapsed.as_millis() >= TEST_TIMEOUT_MS
                && elapsed < std::time::Duration::from_millis(TEST_TIMEOUT_MS as u64) + TEST_MARGIN,
            "实际 {elapsed:?}"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// 正常调用的结果信封不变：退出码、两条流、字段集合；也不被新的读通道拖慢。
    #[cfg(unix)]
    #[test]
    fn cli_run_normal_result_envelope_is_unchanged() {
        let (root, policy) = fixture_vault("cli-envelope");
        let (out, elapsed) = run_sh(
            &root,
            &policy,
            "echo out; echo err >&2; exit 3",
            CLI_TIMEOUT_MS,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["exit_code"], 3);
        assert_eq!(out.value["stdout"], "out\n");
        assert_eq!(out.value["stderr"], "err\n");
        assert_eq!(out.value["truncated"], false);
        assert_eq!(out.value["command"], "sh");
        let mut keys: Vec<&str> = out
            .value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            vec![
                "args",
                "command",
                "exit_code",
                "ok",
                "stderr",
                "stdout",
                "truncated"
            ]
        );
        assert!(
            elapsed < std::time::Duration::from_secs(5),
            "实际 {elapsed:?}"
        );
        // 被信号杀死的子进程没有退出码：仍是 null，不是 0。
        let (out, _) = run_sh(&root, &policy, "kill -9 $$", CLI_TIMEOUT_MS);
        assert!(out.succeeded(), "{out:?}");
        assert!(out.value["exit_code"].is_null(), "{out:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 截断口径不变：单侧 10,000 字符、超出标 `…[截断]` 与 `truncated: true`、恰好上限不截；
    /// 输出远大于管道缓冲（64 KiB）也能读全、不死锁。
    #[cfg(unix)]
    #[test]
    fn cli_run_truncation_is_unchanged() {
        let (root, policy) = fixture_vault("cli-truncate");
        let (out, elapsed) = run_sh(
            &root,
            &policy,
            "head -c 200000 /dev/zero | tr '\\0' a; head -c 12000 /dev/zero | tr '\\0' b >&2",
            CLI_TIMEOUT_MS,
        );
        assert!(out.succeeded(), "{out:?}");
        let expected_stdout = format!("{}…[截断]", "a".repeat(CLI_MAX_CHARS));
        let expected_stderr = format!("{}…[截断]", "b".repeat(CLI_MAX_CHARS));
        assert_eq!(out.value["stdout"], expected_stdout.as_str());
        assert_eq!(out.value["stderr"], expected_stderr.as_str());
        assert_eq!(out.value["truncated"], true);
        assert!(
            elapsed < std::time::Duration::from_secs(10),
            "实际 {elapsed:?}"
        );
        // 恰好 10,000 字符：不截断。
        let (out, _) = run_sh(
            &root,
            &policy,
            "head -c 10000 /dev/zero | tr '\\0' a",
            CLI_TIMEOUT_MS,
        );
        assert_eq!(out.value["stdout"].as_str().unwrap().len(), CLI_MAX_CHARS);
        assert_eq!(out.value["truncated"], false);
        std::fs::remove_dir_all(&root).ok();
    }

    /// 边界声明：后台进程已把 stdout / stderr 重定向走（不握管道）时，调用照常秒回、**不**清理它——
    /// 超时只管「握着输出管道、拖住调用」的后代，不改变「有意后台运行」的既有行为。
    #[cfg(unix)]
    #[test]
    fn cli_run_leaves_descendant_that_released_the_pipes_alone() {
        let (root, policy) = fixture_vault("cli-detached-bg");
        let (out, elapsed) = run_sh(
            &root,
            &policy,
            "sleep 9 >/dev/null 2>&1 & echo $! > gc.pid; echo out",
            CLI_TIMEOUT_MS,
        );
        let grandchild = read_grandchild_pid(&root);
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["stdout"], "out\n");
        assert!(
            elapsed < std::time::Duration::from_secs(5),
            "实际 {elapsed:?}"
        );
        assert!(
            pid_alive(grandchild.pid),
            "已释放管道的后台进程不在清理范围内（KillOnDrop 收尾）"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    // ---- cli_run 停止（change fix-cli-run-stop-dec09）----
    //
    // `aborted()` 翻真即与超时共用同一条清理路径（killpg 整组 + 回收），回送 `turn_aborted`。
    // 夹具沿用超时测试的约定：`child.pid` = 直接子进程 pid（也是进程组号），`gc.pid` = 后台孙进程 pid。

    /// 延迟 `delay` 后把停止标志翻真的判据（`Fn`，可喂 `&dyn Fn() -> bool`）。
    #[cfg(unix)]
    fn abort_after(delay: std::time::Duration) -> impl Fn() -> bool {
        let flag = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let setter = flag.clone();
        std::thread::spawn(move || {
            std::thread::sleep(delay);
            setter.store(true, std::sync::atomic::Ordering::SeqCst);
        });
        move || flag.load(std::sync::atomic::Ordering::SeqCst)
    }

    /// 长命令 + 停止：`aborted()` 在 ~200ms 翻真 ⇒ 立即杀整组、回送 `turn_aborted`，不等到 60 秒超时。
    /// 直接子进程用 `exec sleep 30`（pid 不变），`child.pid` 因此就是被杀、被回收的那个。
    #[cfg(unix)]
    #[test]
    fn cli_run_stop_kills_long_running_command_promptly() {
        let (root, policy) = fixture_vault("cli-stop-running");
        let aborted = abort_after(std::time::Duration::from_millis(200));
        let (out, elapsed) = run_sh_with_aborted(
            &root,
            &policy,
            "echo $$ > child.pid; exec sleep 30",
            CLI_TIMEOUT_MS,
            &aborted,
        );
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "turn_aborted", "{out:?}");
        assert!(
            out.value["message"].as_str().unwrap().contains("已停止"),
            "message 应点明本轮已停止：{out:?}"
        );
        assert!(
            elapsed < std::time::Duration::from_secs(2),
            "停止必须立即生效，实际 {elapsed:?}"
        );
        assert_reaped(read_pid_file(&root, "child.pid"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 握管道的后台孙进程 + 停止：`aborted()` 翻真 ⇒ 整组（直接子进程 + 孙进程）都被清理，
    /// 不是只杀直接子进程。
    #[cfg(unix)]
    #[test]
    fn cli_run_stop_kills_whole_group_with_pipe_holding_descendant() {
        let (root, policy) = fixture_vault("cli-stop-descendant");
        let aborted = abort_after(std::time::Duration::from_millis(200));
        let (out, elapsed) = run_sh_with_aborted(
            &root,
            &policy,
            "sleep 30 & echo $! > gc.pid; echo $$ > child.pid; sleep 30",
            CLI_TIMEOUT_MS,
            &aborted,
        );
        let mut grandchild = read_grandchild_pid(&root);
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "turn_aborted", "{out:?}");
        assert!(
            elapsed < std::time::Duration::from_secs(2),
            "停止必须立即生效，实际 {elapsed:?}"
        );
        assert!(
            !still_alive_after_grace(grandchild.pid),
            "孙进程 {} 必须随进程组被清理",
            grandchild.pid
        );
        grandchild.disarm();
        assert_reaped(read_pid_file(&root, "child.pid"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 反向必红：同一命令但 `aborted` 恒假 ⇒ 停止路径不触发，命令照旧跑到超时才返回 `cli_timeout`。
    /// 证明「立即返回」确实由 aborted 判据驱动，不是实现里别的副作用。
    #[cfg(unix)]
    #[test]
    fn cli_run_ignored_abort_still_times_out() {
        let (root, policy) = fixture_vault("cli-stop-ignored");
        let (out, elapsed) = run_sh(
            &root,
            &policy,
            "echo $$ > child.pid; exec sleep 30",
            TEST_TIMEOUT_MS,
        );
        assert!(!out.succeeded(), "{out:?}");
        assert_eq!(out.value["code"], "cli_timeout", "{out:?}");
        assert!(
            elapsed.as_millis() >= TEST_TIMEOUT_MS,
            "忽略 aborted 时不得提前返回，实际 {elapsed:?}"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn parse_marked_path_isolates_path_from_chatter() {
        assert_eq!(
            parse_marked_path(&format!("{PATH_MARKER_START}/a:/b{PATH_MARKER_END}")).as_deref(),
            Some("/a:/b")
        );
        // 启动文件杂输出落在标记前后都不进结果（尾部杂输出是「取整行」口径会踩的坑）。
        let noisy = format!(
            "pyenv: init ok\nwarning: whatever\n{PATH_MARKER_START}/usr/bin:/bin{PATH_MARKER_END}\nbye\n"
        );
        assert_eq!(parse_marked_path(&noisy).as_deref(), Some("/usr/bin:/bin"));
        // 「读不到」不是「为空」：标记缺失 / 只有起点 / 中间为空白，一律 None。
        assert_eq!(parse_marked_path("no markers here"), None);
        assert_eq!(parse_marked_path(PATH_MARKER_START), None);
        assert_eq!(
            parse_marked_path(&format!("{PATH_MARKER_START}{PATH_MARKER_END}")),
            None
        );
        assert_eq!(
            parse_marked_path(&format!("{PATH_MARKER_START}   {PATH_MARKER_END}")),
            None
        );
    }

    #[test]
    fn merge_paths_prefers_resolved_and_appends_inherited_extras() {
        // 解析成功：解析结果在前，继承里多出的目录追加在后，重复目录只留一份。
        assert_eq!(
            merge_paths(Some("/a:/b"), Some("/b:/c:/a")).as_deref(),
            Some("/a:/b:/c")
        );
        // 无继承值：原样用解析结果（空段丢弃）。
        assert_eq!(
            merge_paths(Some("/a::/a:/b"), None).as_deref(),
            Some("/a:/b")
        );
        // 解析失败（None / 空白）⇒ 不改环境，回退继承（None = 不注入）。
        assert_eq!(merge_paths(None, Some("/usr/bin:/bin")), None);
        assert_eq!(merge_paths(Some("   "), Some("/usr/bin")), None);
        assert_eq!(merge_paths(None, None), None);
    }

    #[test]
    fn login_shell_flags_only_for_known_shells() {
        assert_eq!(
            login_shell_flags(Path::new("/bin/zsh")),
            Some(["-l", "-i", "-c"])
        );
        assert_eq!(
            login_shell_flags(Path::new("/usr/local/bin/bash")),
            Some(["-l", "-i", "-c"])
        );
        // 未知 shell 不猜旗标 ⇒ 回落继承 PATH。
        assert_eq!(login_shell_flags(Path::new("/opt/homebrew/bin/fish")), None);
        assert_eq!(login_shell_flags(Path::new("nu")), None);
    }

    /// 子运行摘要信封的截断（§3.4）：空串原样、恰好上限不截断、超限保留头尾并显式标记。
    #[test]
    fn task_summary_truncation_keeps_head_and_tail() {
        let (empty, truncated) = truncate_task_summary("");
        assert_eq!(empty, "");
        assert!(!truncated);

        let exact: String = "a".repeat(TASK_SUMMARY_LIMIT);
        let (kept, truncated) = truncate_task_summary(&exact);
        assert_eq!(kept.chars().count(), TASK_SUMMARY_LIMIT);
        assert!(!truncated);

        let long: String = "0123456789".repeat(900);
        let (cut, truncated) = truncate_task_summary(&long);
        assert!(truncated);
        assert!(cut.contains("…[截断]…"));
        assert!(cut.starts_with("0123456789"));
        assert!(cut.ends_with("0123456789"));
        assert!(cut.chars().count() <= TASK_SUMMARY_LIMIT + "…[截断]…".chars().count());
    }

    /// 内建定义（explore / general）构成的清单：委派策略断言的固定输入，不依赖磁盘上的定义。
    fn builtin_catalog(tag: &str) -> crate::harness::agents::AgentCatalog {
        let root = std::env::temp_dir().join(format!(
            "lumir-harness-tools-agents-{}-{}",
            tag,
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        crate::harness::agents::AgentCatalog::load_from_roots(
            &root,
            None,
            &crate::config::test_mock(Some("/tmp/fixture.json")),
        )
    }

    /// 取策略段里某条判据的正文（从 `- <label>：` 到下一个 `- ` 行之前）。
    fn policy_bullet<'a>(policy: &'a str, label: &str) -> &'a str {
        let marker = format!("- {label}：");
        let start = policy
            .find(&marker)
            .unwrap_or_else(|| panic!("策略段缺少判据 {label}：{policy}"));
        let rest = &policy[start + marker.len()..];
        match rest.find("\n- ") {
            Some(end) => &rest[..end],
            None => rest,
        }
    }

    /// `task` 描述的三段结构（change add-proactive-subagent-delegation design §3.1 / tasks 1.1–1.2）：
    /// 能力说明 → 策略段 → 清单，顺序固定；策略段恰出现一次；清单内容不受策略段影响。
    #[test]
    fn task_description_is_capability_then_policy_then_listing() {
        let catalog = builtin_catalog("order");
        let description = task_definition(&catalog)["description"]
            .as_str()
            .unwrap()
            .to_string();

        assert_eq!(
            description.matches(TASK_DELEGATION_POLICY).count(),
            1,
            "策略段必须恰出现一次"
        );
        let policy_at = description.find(TASK_DELEGATION_POLICY).unwrap();
        assert_eq!(
            description[..policy_at].trim_end(),
            TASK_CAPABILITY_SUMMARY,
            "第一段是能力说明"
        );
        let listing_marker = "可用子代理：\n";
        let listing_at = description.find(listing_marker).unwrap();
        assert!(
            listing_at > policy_at + TASK_DELEGATION_POLICY.len(),
            "清单在策略段之后"
        );
        let listing = &description[listing_at + listing_marker.len()..];
        assert_eq!(listing, catalog.listing(), "清单内容不受策略段影响");
        for line in listing.lines() {
            assert!(line.starts_with("- "), "清单逐定义一行：{line}");
            assert!(
                line.contains('：'),
                "清单格式 `- <name>：<description>`：{line}"
            );
        }
    }

    /// 四条判据的固定标签、固定锚点句与各自口径（design §3.1 段二 / §6 单测 1）。标签与锚点句是
    /// 跨制品逐字锚点，改文案须同批改 spec 增量、本断言与文档抄录。
    #[test]
    fn delegation_policy_pins_the_four_labels_and_the_anchor_phrase() {
        let policy = TASK_DELEGATION_POLICY;
        for label in ["匹配就委派", "无匹配就自己做", "按总成本权衡", "独立才并行"]
        {
            assert!(
                policy.contains(&format!("- {label}：")),
                "缺少固定标签 {label}：{policy}"
            );
        }
        assert!(
            policy.contains("简单任务也可以派"),
            "固定锚点句必须在场：{policy}"
        );

        // 判据一：专用优先、general 次选（「专用」在 general 之前，「次选」在场）。
        let matching = policy_bullet(policy, "匹配就委派");
        assert!(matching.contains("专用优先"), "{matching}");
        let dedicated = matching.find("专用").expect("专用在场");
        let general = matching.find("general").expect("general 在场");
        assert!(
            dedicated < general,
            "「专用」应排在 general 之前：{matching}"
        );
        assert!(matching.contains("次选"), "{matching}");
        // design §7.4 第二轮修订（M812，2026-10-30，最后一轮）：判据一收紧为「第一步就调用 task」——
        // 第一轮「优先委派」仍允许先自读，实测首条 tool_calls 仍是 vault_list，故收紧为不许先读。
        assert!(
            matching.contains("多文件调研第一步就调用 task"),
            "「匹配就委派」须含「第一步就调用 task」的措辞：{matching}"
        );
        assert!(
            matching.contains("不要先做"),
            "该句须明确不要先做读操作：{matching}"
        );
        assert!(
            !matching.contains("多文件调研优先委派"),
            "第一轮的「优先委派」措辞已被第二轮收紧替代，不得回流：{matching}"
        );
        for tool in ["vault_list", "vault_read"] {
            assert!(
                matching.contains(tool),
                "该句须点名先别用的读工具 {tool}：{matching}"
            );
        }
        for shape in ["跨多份文件", "材料多", "形状适合"] {
            assert!(
                !matching.contains(shape),
                "「匹配就委派」不得含形状门槛 {shape}：{matching}"
            );
        }

        // 判据二：无匹配就自己做；拆出匹配且独立可交付的子任务是分工，不是兜底。
        let no_match = policy_bullet(policy, "无匹配就自己做");
        assert!(no_match.contains("不要调用本工具"), "{no_match}");
        assert!(no_match.contains("子任务"), "{no_match}");
        assert!(no_match.contains("分工"), "{no_match}");
        assert!(no_match.contains("系统也不会替你改派"), "{no_match}");

        // 判据三：按总成本权衡——形状词只出现在这一条，锚点句在这里。
        let cost = policy_bullet(policy, "按总成本权衡");
        assert!(cost.contains("总成本"), "{cost}");
        assert!(cost.contains("简单任务也可以派"), "{cost}");
        assert!(cost.contains("跨多份文件"), "{cost}");
        assert!(cost.contains("材料多"), "{cost}");
        // 修订句的单一居所：多文件调研优先委派只写在判据一，不得在判据三里再抄一份。
        assert!(
            !cost.contains("多文件调研优先委派"),
            "多文件调研优先委派只能出现在判据一：{cost}"
        );
        // 批准文案里那句被禁止的硬规矩只以否定形式（「没有…的硬规矩」）出现一次。
        assert_eq!(
            policy.matches("简单任务一律不派").count(),
            1,
            "禁令措辞只允许作为被否定的引用出现一次：{policy}"
        );
        assert!(cost.contains("没有「简单任务一律不派」的硬规矩"), "{cost}");

        // 判据四：独立才并行是许可不是义务。
        let parallel = policy_bullet(policy, "独立才并行");
        assert!(parallel.contains("可以"), "{parallel}");
        assert!(parallel.contains("不是义务"), "{parallel}");
        assert!(!policy.contains("必须并行"), "不得把并行写成义务：{policy}");
        assert!(!policy.contains("总是并行"), "不得把并行写成义务：{policy}");

        // 机制不硬约束委派时机：策略段不得含强制 / 禁止委派的措辞。
        for banned in ["必须委派", "一律委派", "不得委派", "禁止委派"] {
            assert!(
                !policy.contains(banned),
                "策略不得含义务 / 禁令措辞 {banned}"
            );
        }
    }

    /// 委派策略只有一个居所（design tasks 1.3 / spec「通用提示词不含委派策略」场景）：装配后的
    /// system prompt 与其它工具定义都不含策略段。正对照先断言 identity 的一条已知工具纪律在场，
    /// 证明搜的是真装配产物、不是空串上打转（REVIEW.md「读不到当成空」条）。
    #[test]
    fn delegation_policy_lives_only_in_the_task_definition() {
        let root =
            std::env::temp_dir().join(format!("lumir-harness-tools-prompt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let assembled = crate::harness::context::assemble_system(&root);
        assert!(
            assembled
                .text
                .contains("vault_read / vault_search / vault_list 是只读工具"),
            "正对照：identity 的工具纪律应在装配后的 system prompt 里"
        );
        for phrase in [
            TASK_DELEGATION_POLICY,
            "匹配就委派",
            "无匹配就自己做",
            "按总成本权衡",
            "独立才并行",
            "简单任务也可以派",
        ] {
            assert!(
                !assembled.text.contains(phrase),
                "system prompt 不得承载委派策略：{phrase}"
            );
        }
        for definition in definitions() {
            let description = definition["description"].as_str().unwrap_or("");
            assert!(
                !description.contains(TASK_DELEGATION_POLICY)
                    && !description.contains("匹配就委派"),
                "策略段只属于 task 定义：{definition}"
            );
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// 机制不硬约束委派时机（design §3.4 / spec「机制不硬约束委派时机」场景）：`task` 的调用参数
    /// 只有 agent / prompt / description / model / resume / background——没有任务大小、形状、类型
    /// 或优先级之类的机制闸旋钮；要不要派由模型按策略判断。
    #[test]
    fn task_schema_has_no_shape_or_size_gate() {
        let catalog = builtin_catalog("schema");
        let definition = task_definition(&catalog);
        let properties = definition["parameters"]["properties"]
            .as_object()
            .expect("properties 是对象");
        let mut names: Vec<&str> = properties.keys().map(String::as_str).collect();
        names.sort_unstable();
        assert_eq!(
            names,
            vec![
                "agent",
                "background",
                "description",
                "model",
                "prompt",
                "resume"
            ]
        );
        assert_eq!(
            definition["parameters"]["required"],
            serde_json::json!(["agent", "prompt", "description"])
        );
        for gate in [
            "complexity",
            "size",
            "shape",
            "priority",
            "min_files",
            "task_type",
        ] {
            assert!(
                !properties.contains_key(gate),
                "task 参数不得含机制闸 {gate}"
            );
        }
    }

    /// 受控假 shell：验证「起子进程 → 夹取标记 → 解析」完整链路。真 zsh 会读用户启动文件，
    /// 结果随本机环境变，不能拿来做确定性断言；这里用脚本模拟 shell 执行 `-c` 命令。
    #[cfg(unix)]
    fn fake_shell(dir: &Path, name: &str, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        let mut perms = std::fs::metadata(&path).unwrap().permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&path, perms).unwrap();
        path
    }

    #[cfg(unix)]
    #[test]
    fn resolve_path_via_shell_round_trips_marker() {
        let dir = std::env::temp_dir().join(format!("lumir-shell-probe-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // argv = <fake> -l -i -c <script>；shift 3 后 eval 那段脚本（等价于 shell 执行命令）。
        let shell = fake_shell(&dir, "zsh", "shift 3\neval \"$1\"");
        let got = resolve_path_via_shell(&shell, std::time::Duration::from_secs(5));
        let got = got.expect("假 shell 应回传夹取标记里的 PATH");
        assert!(got.contains('/'), "解析结果不像 PATH：{got}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn resolve_path_via_shell_fails_closed_on_hang() {
        let dir = std::env::temp_dir().join(format!("lumir-shell-hang-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // exec 让 sleep 顶替 /bin/sh 本体，kill 能直接收掉（不留 30s 孤儿进程）。
        let shell = fake_shell(&dir, "zsh", "exec sleep 30");
        let started = std::time::Instant::now();
        let got = resolve_path_via_shell(&shell, std::time::Duration::from_millis(300));
        assert_eq!(got, None, "挂住的 shell 必须判 None（回退继承）");
        assert!(
            started.elapsed() < std::time::Duration::from_secs(5),
            "超时未生效，实际耗时 {:?}",
            started.elapsed()
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// 真 zsh 冒烟（可选）：/bin/zsh 存在才跑。登录 + 交互会读用户启动文件，结果随环境变，
    /// 故只断言「解析成功且像个 PATH」，不逐字断言。CI 干净环境与开发机都应通过。
    #[cfg(unix)]
    #[test]
    fn resolve_login_shell_path_from_real_zsh() {
        if !Path::new("/bin/zsh").exists() {
            return;
        }
        let got = resolve_path_via_shell(Path::new("/bin/zsh"), std::time::Duration::from_secs(10));
        let got = got.expect("/bin/zsh -l -i -c 应能解析出 PATH");
        assert!(got.contains(':'), "解析结果不像 PATH：{got}");
        assert!(
            got.contains("/usr/bin") || got.contains("/bin"),
            "缺基本目录：{got}"
        );
    }

    /// 夹具自己取 XDG/HOME 共用锁并随返回值（最后一个元素）持有到用例结束；用例体不要再取。
    fn fixture(
        name: &str,
    ) -> (
        std::path::PathBuf,
        IgnorePolicy,
        Vec<SkillEntry>,
        crate::test_support::XdgLock,
    ) {
        let root =
            std::env::temp_dir().join(format!("lumir-skill-policy-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let home = crate::test_support::xdg_test_lock();
        home.set_home(root.join("home"));
        for (skill, frontmatter) in [
            ("default", ""),
            ("user-only", "disable-model-invocation: true\n"),
            ("model-only", "user-invocable: false\n"),
            ("invalid", "disable-model-invocation: yes\n"),
        ] {
            let dir = root.join(".agents/skills").join(skill);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(
                dir.join("SKILL.md"),
                format!("---\ndescription: {skill}\n{frontmatter}---\nBODY-MARKER-{skill}"),
            )
            .unwrap();
            std::fs::write(dir.join("extra.txt"), format!("EXTRA-MARKER-{skill}")).unwrap();
        }
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        let skills = super::super::context::discover_skills(&root);
        assert_eq!(
            skills.len(),
            5,
            "发现期必须已读取 description 与策略（含内置 lumir）"
        );
        (root, policy, skills, home)
    }

    #[test]
    fn automatic_policy_has_positive_control_and_no_body_on_rejection() {
        let (root, policy, skills, _home) = fixture("matrix");
        let ctx = ToolContext {
            root: &root,
            policy: &policy,
            skills: &skills,
            cron: None,
            landing: None,
            web: None,
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(|| false),
            policy_tool: false,
            reads: None,
        };
        let _counter_lock = skill_content_test_lock();
        reset_skill_content_load_count();
        for name in ["default", "model-only"] {
            let out = skill_load(&serde_json::json!({"name": name}), &ctx);
            assert!(out.succeeded(), "{out:?}");
            assert!(out.value["content"]
                .as_str()
                .unwrap()
                .contains(&format!("BODY-MARKER-{name}")));
        }
        assert_eq!(skill_content_load_count(), 2);

        for name in ["user-only", "invalid"] {
            for args in [
                serde_json::json!({"name": name}),
                serde_json::json!({"name": name, "file": "extra.txt"}),
            ] {
                let before = skill_content_load_count();
                let out = skill_load(&args, &ctx);
                assert!(!out.succeeded());
                assert_eq!(
                    out.value["code"],
                    if name == "invalid" {
                        "skill_invocation_invalid"
                    } else {
                        "skill_model_invocation_disabled"
                    }
                );
                assert!(!out.value.to_string().contains("MARKER"));
                assert_eq!(
                    skill_content_load_count(),
                    before,
                    "被拒自动入口不得调用执行期加载器"
                );
            }
        }
        let _ = std::fs::remove_dir_all(root);
    }

    // ------------------------------------------------------------------------------------
    // vault 权限策略（change add-vault-permission-policy-dec12）：deny 闸 / 自保护 / 策略工具
    // ------------------------------------------------------------------------------------

    /// 合成 vault：`finance/` 下有带标记的文件，策略文件按 `deny` 写入。
    fn policy_vault(name: &str, deny: &[&str]) -> (PathBuf, IgnorePolicy) {
        let (root, policy) = fixture_vault(name);
        std::fs::create_dir_all(root.join("finance")).unwrap();
        std::fs::write(root.join("finance/q3.md"), "SECRET-Q3-BODY\nneedle\n").unwrap();
        std::fs::write(root.join("open.md"), "public needle\n").unwrap();
        write_policy(&root, deny);
        (root, policy)
    }

    fn write_policy(root: &Path, deny: &[&str]) {
        std::fs::create_dir_all(root.join(".lumir")).unwrap();
        std::fs::write(
            root.join(".lumir/permissions.json"),
            serde_json::json!({ "deny": deny }).to_string(),
        )
        .unwrap();
    }

    fn code_of(out: &ToolOutput) -> String {
        out.value["code"].as_str().unwrap_or("").to_string()
    }

    /// deny 命中与目标不存在**同形**：错误码一致、文案模板一致（路径代入后逐字相同），
    /// 回送内容不含正文（spec「读取 deny 文件与不存在同形态」）。
    #[test]
    fn deny_hit_is_indistinguishable_from_not_found_on_every_read_choke_point() {
        let (root, policy) = policy_vault("deny-notfound", &["finance/"]);
        let ctx = ctx(&root, &policy, &[]);
        let shape = |out: &ToolOutput, path: &str| -> (String, String) {
            (
                code_of(out),
                out.value["message"]
                    .as_str()
                    .unwrap_or("")
                    .replace(path, "<P>"),
            )
        };
        let cases: Vec<(&str, serde_json::Value, serde_json::Value, &str, &str)> = vec![
            (
                "vault_read",
                serde_json::json!({"path": "finance/q3.md"}),
                serde_json::json!({"path": "finance/none.md"}),
                "finance/q3.md",
                "finance/none.md",
            ),
            (
                "vault_delete",
                serde_json::json!({"path": "finance/q3.md"}),
                serde_json::json!({"path": "finance/none.md"}),
                "finance/q3.md",
                "finance/none.md",
            ),
            (
                "vault_patch",
                serde_json::json!({"path": "finance/q3.md", "edits": [{"old_string": "SECRET", "new_string": "X"}]}),
                serde_json::json!({"path": "finance/none.md", "edits": [{"old_string": "SECRET", "new_string": "X"}]}),
                "finance/q3.md",
                "finance/none.md",
            ),
            (
                "vault_move",
                serde_json::json!({"path": "finance/q3.md", "new_path": "open2.md"}),
                serde_json::json!({"path": "finance/none.md", "new_path": "open2.md"}),
                "finance/q3.md",
                "finance/none.md",
            ),
            (
                "vault_list",
                serde_json::json!({"path": "finance"}),
                serde_json::json!({"path": "nonexistent"}),
                "finance",
                "nonexistent",
            ),
        ];
        for (tool, denied_args, missing_args, denied_path, missing_path) in cases {
            let denied = execute(tool, &denied_args, &ctx, &|| false);
            let missing = execute(tool, &missing_args, &ctx, &|| false);
            assert!(!denied.succeeded(), "{tool}: {denied:?}");
            assert_eq!(code_of(&denied), "fs_not_found", "{tool}: {denied:?}");
            assert_eq!(
                shape(&denied, denied_path),
                shape(&missing, missing_path),
                "{tool}: deny 命中必须与不存在同形"
            );
            assert!(
                !denied.value.to_string().contains("SECRET-Q3-BODY"),
                "{tool}: 正文不得进回送"
            );
        }
        // 文件没有被 delete / move / patch 动过。
        assert_eq!(
            std::fs::read_to_string(root.join("finance/q3.md")).unwrap(),
            "SECRET-Q3-BODY\nneedle\n"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// 批准预览读全文（vault_patch）也过 deny 闸：diff 里不会带出正文。
    #[test]
    fn deny_hides_patch_preview_body() {
        let (root, policy) = policy_vault("deny-preview", &["finance/"]);
        let ctx = ctx(&root, &policy, &[]);
        let args = serde_json::json!({"path": "finance/q3.md", "edits": [{"old_string": "SECRET-Q3-BODY", "new_string": "X"}]});
        let err = approval_preview("vault_patch", &args, &ctx)
            .err()
            .expect("预览必须失败");
        assert_eq!(code_of(&err), "fs_not_found");
        assert!(!err.value.to_string().contains("SECRET-Q3-BODY"));
        // 对照：未命中 deny 的文件预览正常。
        let ok = serde_json::json!({"path": "open.md", "edits": [{"old_string": "public", "new_string": "P"}]});
        assert!(approval_preview("vault_patch", &ok, &ctx).is_ok());
        std::fs::remove_dir_all(&root).ok();
    }

    /// 大小写变体与符号链接按 canonical 真身判（spec「大小写变体与符号链接」）。
    #[test]
    fn deny_follows_case_variants_and_symlinks() {
        let (root, policy) = policy_vault("deny-variants", &["finance/"]);
        std::os::unix::fs::symlink(root.join("finance/q3.md"), root.join("link.md")).unwrap();
        std::os::unix::fs::symlink(root.join("finance"), root.join("linkdir")).unwrap();
        let ctx = ctx(&root, &policy, &[]);
        for path in ["link.md", "linkdir/q3.md"] {
            let out = vault_read(&serde_json::json!({"path": path}), &ctx);
            assert_eq!(code_of(&out), "fs_not_found", "{path}: {out:?}");
            assert!(!out.value.to_string().contains("SECRET-Q3-BODY"), "{path}");
        }
        // 大小写变体：APFS 默认大小写折叠下 Finance/Q3.md 与 finance/q3.md 是同一文件；
        // 区分大小写的卷上它本来就不存在——两种环境下都不得返回正文。
        let out = vault_read(&serde_json::json!({"path": "Finance/Q3.md"}), &ctx);
        assert_eq!(code_of(&out), "fs_not_found", "{out:?}");
        assert!(!out.value.to_string().contains("SECRET-Q3-BODY"));
        // 搜索与列表：符号链接条目同样不可见 / 不读正文。
        let search = vault_search(&serde_json::json!({"query": "SECRET-Q3-BODY"}), &ctx);
        assert_eq!(
            search.value["matches"].as_array().unwrap().len(),
            0,
            "{search:?}"
        );
        let list = vault_list(&serde_json::json!({"recursive": true}), &ctx);
        let names: Vec<&str> = list.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["path"].as_str().unwrap())
            .collect();
        assert!(names.contains(&"open.md"), "{names:?}");
        for hidden in ["link.md", "linkdir", "finance", "finance/q3.md"] {
            assert!(!names.contains(&hidden), "{hidden} 不得出现：{names:?}");
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// change deny-unicode-casefold：APFS 视同的 Unicode 大小写等价对（探针 2026-12-16 五类）在 vault_read /
    /// vault_list / vault_search / skill_load 上均被拒。断言用「磁盘真名」，不依赖卷是否大小写不敏感；
    /// 模式写法与真名互换两个方向都测（旧 to_lowercase 折叠对全部组合判「不命中」）。
    #[test]
    fn deny_covers_unicode_case_fold_equivalents() {
        let pairs: [(&str, &str, &str); 5] = [
            ("\u{3c3}", "\u{3c2}", "sigma"),
            ("s", "\u{17f}", "long-s"),
            ("\u{3bc}", "\u{b5}", "micro"),
            ("\u{df}", "ss", "sharp-s"),
            ("\u{fb01}", "fi", "fi-ligature"),
        ];
        for (a, b, tag) in pairs {
            for (deny_form, disk_form) in [(a, b), (b, a)] {
                let (root, policy) = fixture_vault(&format!("casefold-{tag}-{}", deny_form == a));
                let body = format!("UNICODE-{tag}-BODY");
                std::fs::create_dir_all(root.join(disk_form)).unwrap();
                std::fs::write(root.join(disk_form).join("x.md"), format!("{body}\n")).unwrap();
                std::fs::write(root.join("open.md"), "public\n").unwrap();
                let skill = vault_skill(&root, "su");
                std::fs::create_dir_all(skill.dir.join(disk_form)).unwrap();
                std::fs::write(
                    skill.dir.join(disk_form).join("notes.md"),
                    format!("{body}-SKILL\n"),
                )
                .unwrap();
                write_policy(
                    &root,
                    &[
                        format!("{deny_form}/").as_str(),
                        format!(".agents/skills/su/{deny_form}/").as_str(),
                    ],
                );
                let skills = vec![skill];
                let ctx = ctx(&root, &policy, &skills);
                let label = format!("deny {deny_form:?} / 磁盘真名 {disk_form:?}");

                let read = vault_read(
                    &serde_json::json!({"path": format!("{disk_form}/x.md")}),
                    &ctx,
                );
                assert_eq!(
                    code_of(&read),
                    "fs_not_found",
                    "vault_read {label}: {read:?}"
                );
                assert!(!read.value.to_string().contains(&body), "{label}");

                let search = vault_search(&serde_json::json!({"query": body}), &ctx);
                assert_eq!(
                    search.value["matches"].as_array().unwrap().len(),
                    0,
                    "vault_search {label}: {search:?}"
                );

                let list = vault_list(&serde_json::json!({"recursive": true}), &ctx);
                let names: Vec<&str> = list.value["entries"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|e| e["path"].as_str().unwrap())
                    .collect();
                assert!(names.contains(&"open.md"), "{label}: {names:?}");
                assert!(
                    !names.iter().any(|n| n.split('/').next() == Some(disk_form)),
                    "vault_list 不得出现 {label}：{names:?}"
                );

                let load = skill_load(
                    &serde_json::json!({"name": "su", "file": format!("{disk_form}/notes.md")}),
                    &ctx,
                );
                assert_eq!(
                    code_of(&load),
                    "skill_file_missing",
                    "skill_load {label}: {load:?}"
                );
                assert!(!load.value.to_string().contains(&body), "{label}");
                std::fs::remove_dir_all(&root).ok();
            }
        }
    }

    /// 正对照：ASCII 与中文路径的 deny 行为不变（命中者拒，未命中者读得到）。
    #[test]
    fn deny_unicode_fold_keeps_ascii_and_cjk_behaviour() {
        let (root, policy) = fixture_vault("casefold-controls");
        for dir in ["secret", "\u{79c1}\u{5bc6}", "public", "\u{516c}\u{5f00}"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
            std::fs::write(root.join(dir).join("x.md"), format!("BODY-{dir}\n")).unwrap();
        }
        write_policy(&root, &["secret/", "\u{79c1}\u{5bc6}/"]);
        let ctx = ctx(&root, &policy, &[]);
        for denied in ["secret/x.md", "\u{79c1}\u{5bc6}/x.md"] {
            let out = vault_read(&serde_json::json!({"path": denied}), &ctx);
            assert_eq!(code_of(&out), "fs_not_found", "{denied}: {out:?}");
        }
        for open in ["public/x.md", "\u{516c}\u{5f00}/x.md"] {
            let out = vault_read(&serde_json::json!({"path": open}), &ctx);
            assert!(out.succeeded(), "{open}: {out:?}");
        }
        let list = vault_list(&serde_json::json!({"recursive": true}), &ctx);
        let text = list.value.to_string();
        assert!(
            text.contains("public/x.md") && text.contains("\u{516c}\u{5f00}/x.md"),
            "{text}"
        );
        assert!(
            !text.contains("secret") && !text.contains("\u{79c1}\u{5bc6}"),
            "{text}"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn deny_filters_list_and_search_results() {
        let (root, policy) = policy_vault("deny-list-search", &["finance/", "**/*.secret.md"]);
        std::fs::write(root.join("x.secret.md"), "needle in secret\n").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let list = vault_list(&serde_json::json!({"path": ""}), &ctx);
        let names: Vec<&str> = list.value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["path"].as_str().unwrap())
            .collect();
        assert!(names.contains(&"open.md"), "{names:?}");
        assert!(
            !names.contains(&"finance"),
            "目录命中整棵子树不出现：{names:?}"
        );
        assert!(!names.contains(&"x.secret.md"), "{names:?}");
        let recursive = vault_list(&serde_json::json!({"recursive": true}), &ctx);
        assert!(
            !recursive.value.to_string().contains("finance"),
            "{recursive:?}"
        );
        // 只在 deny 文件里出现的词：搜索结果为空；公开文件里的同词照常命中。
        let hidden_only = vault_search(&serde_json::json!({"query": "SECRET-Q3-BODY"}), &ctx);
        assert_eq!(hidden_only.value["matches"].as_array().unwrap().len(), 0);
        let both = vault_search(&serde_json::json!({"query": "needle"}), &ctx);
        let paths: Vec<&str> = both.value["matches"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["path"].as_str().unwrap())
            .collect();
        assert_eq!(paths, vec!["open.md"], "{paths:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// create 目标 / move 目的地命中 deny ⇒ policy_denied_path，且**不区分已存在与否**、**不补建
    /// 父目录**（闸在副作用之前）。
    #[test]
    fn deny_blocks_create_and_move_destination_before_side_effects() {
        let (root, policy) = policy_vault("deny-dest", &["finance/", "vault-secret/"]);
        let ctx = ctx(&root, &policy, &[]);
        let existing = execute(
            "vault_create",
            &serde_json::json!({"path": "finance/q3.md", "content": "x"}),
            &ctx,
            &|| false,
        );
        let fresh = execute(
            "vault_create",
            &serde_json::json!({"path": "finance/new.md", "content": "x"}),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&existing), "policy_denied_path", "{existing:?}");
        assert_eq!(code_of(&fresh), "policy_denied_path", "{fresh:?}");
        // 不存在的 deny 目录：create 不得顺手把父目录建出来。
        let nested = execute(
            "vault_create",
            &serde_json::json!({"path": "vault-secret/deep/a.md", "content": "x"}),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&nested), "policy_denied_path", "{nested:?}");
        assert!(!root.join("vault-secret").exists(), "deny 目录不得被补建");
        // move 目的地。
        let moved = execute(
            "vault_move",
            &serde_json::json!({"path": "open.md", "new_path": "finance/open.md"}),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&moved), "policy_denied_path", "{moved:?}");
        assert!(root.join("open.md").exists());
        // 对照：非 deny 目录照常。
        let ok = execute(
            "vault_create",
            &serde_json::json!({"path": "notes/new.md", "content": "x"}),
            &ctx,
            &|| false,
        );
        assert!(ok.succeeded(), "{ok:?}");
        // 预览阶段同样被拦（不让人批准一件注定失败的事）。
        let preview = approval_preview(
            "vault_create",
            &serde_json::json!({"path": "finance/new.md", "content": "x"}),
            &ctx,
        );
        assert_eq!(code_of(&preview.err().unwrap()), "policy_denied_path");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 写类工具以策略文件（或 .lumir 目录）为目标 / 目的地 ⇒ policy_file_protected；读不受限。
    #[test]
    fn policy_file_is_write_protected_but_readable() {
        let (root, policy) = policy_vault("policy-protected", &["finance/"]);
        let ctx = ctx(&root, &policy, &[]);
        let before = std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap();
        let cases = [
            (
                "vault_patch",
                serde_json::json!({"path": ".lumir/permissions.json", "edits": [{"old_string": "finance/", "new_string": "nothing/"}]}),
            ),
            (
                "vault_create",
                serde_json::json!({"path": ".lumir/permissions.json", "content": "{}"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": ".lumir/permissions.json", "new_path": "stolen.json"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": "open.md", "new_path": ".lumir/permissions.json"}),
            ),
            (
                "vault_delete",
                serde_json::json!({"path": ".lumir/permissions.json"}),
            ),
            ("vault_delete", serde_json::json!({"path": ".lumir"})),
            (
                "vault_patch",
                serde_json::json!({"path": ".LUMIR/Permissions.json", "edits": [{"old_string": "finance/", "new_string": "x/"}]}),
            ),
        ];
        for (tool, args) in cases {
            let out = execute(tool, &args, &ctx, &|| false);
            // 大小写变体在区分大小写的卷上是「不存在」，其余必须是 policy_file_protected。
            let code = code_of(&out);
            assert!(
                code == "policy_file_protected"
                    || (args["path"] == ".LUMIR/Permissions.json" && code == "fs_not_found"),
                "{tool} {args}: {out:?}"
            );
            if code == "policy_file_protected" {
                let message = out.value["message"].as_str().unwrap_or("");
                assert!(
                    message.contains("permissions_update"),
                    "{tool} {args}: {message}"
                );
            }
        }
        assert_eq!(
            std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
            before,
            "策略文件不得被改动"
        );
        // 符号链接指向策略文件：经链接写同样被拦。
        std::os::unix::fs::symlink(
            root.join(".lumir/permissions.json"),
            root.join("alias.json"),
        )
        .unwrap();
        let via_link = execute(
            "vault_patch",
            &serde_json::json!({"path": "alias.json", "edits": [{"old_string": "finance/", "new_string": "x/"}]}),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&via_link), "policy_file_protected", "{via_link:?}");
        // 读不受限：agent 能读策略文件回答「你能访问哪些地方」。
        let read = vault_read(
            &serde_json::json!({"path": ".lumir/permissions.json"}),
            &ctx,
        );
        assert!(read.succeeded(), "{read:?}");
        assert!(read.value["content"].as_str().unwrap().contains("finance/"));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 宿主托管脚本目录（ADR 0016 第 2 节）：四件写类工具以 `.lumir/scripts/**` 为目标、移动源或
    /// 移动目的地 ⇒ policy_file_protected，文件逐字节不变；读与列表照常可见（不隐藏）。
    #[test]
    fn managed_scripts_are_write_protected_but_readable_and_listed() {
        let (root, policy) = policy_vault("scripts-protected", &[]);
        let ctx = ctx(&root, &policy, &[]);
        std::fs::create_dir_all(root.join(".lumir/scripts/sub")).unwrap();
        std::fs::write(root.join(".lumir/scripts/x.sh"), "echo SCRIPT-BODY\n").unwrap();
        std::fs::write(root.join(".lumir/scripts/sub/y.sh"), "echo y\n").unwrap();
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::write(root.join("notes/n.md"), "n\n").unwrap();
        std::os::unix::fs::symlink(root.join(".lumir/scripts"), root.join("alias")).unwrap();
        let snapshot = || {
            [
                ".lumir/scripts/x.sh",
                ".lumir/scripts/sub/y.sh",
                "open.md",
                "notes/n.md",
            ]
            .map(|rel| std::fs::read_to_string(root.join(rel)).unwrap())
        };
        let before = snapshot();
        let patch = |path: &str| serde_json::json!({"path": path, "edits": [{"old_string": "echo", "new_string": "rm"}]});
        let cases = [
            ("vault_patch", patch(".lumir/scripts/x.sh")),
            ("vault_patch", patch(".lumir/scripts/sub/y.sh")),
            ("vault_patch", patch("alias/x.sh")),
            (
                "vault_create",
                serde_json::json!({"path": ".lumir/scripts/new.sh", "content": "x"}),
            ),
            (
                "vault_create",
                serde_json::json!({"path": ".lumir/scripts/sub/deep/new.sh", "content": "x"}),
            ),
            (
                "vault_create",
                serde_json::json!({"path": "alias/new.sh", "content": "x"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": ".lumir/scripts/x.sh", "new_path": "stolen.sh"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": ".lumir/scripts", "new_path": "stolen"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": ".lumir/scripts/sub", "new_path": "stolen"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": "open.md", "new_path": ".lumir/scripts/x.sh"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": "open.md", "new_path": ".lumir/scripts/fresh.sh"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": "notes", "new_path": ".lumir/scripts/notes"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": "open.md", "new_path": "alias/fresh.sh"}),
            ),
            (
                "vault_delete",
                serde_json::json!({"path": ".lumir/scripts/x.sh"}),
            ),
            (
                "vault_delete",
                serde_json::json!({"path": ".lumir/scripts/sub"}),
            ),
            (
                "vault_delete",
                serde_json::json!({"path": ".lumir/scripts"}),
            ),
            ("vault_delete", serde_json::json!({"path": "alias/x.sh"})),
            ("vault_patch", patch(".LUMIR/Scripts/X.SH")),
        ];
        for (tool, args) in cases {
            let out = execute(tool, &args, &ctx, &|| false);
            let code = code_of(&out);
            // 大小写变体在区分大小写的卷上是「不存在」，其余必须是 policy_file_protected。
            assert!(
                code == "policy_file_protected"
                    || (args["path"] == ".LUMIR/Scripts/X.SH" && code == "fs_not_found"),
                "{tool} {args}: {out:?}"
            );
            if code == "policy_file_protected" {
                // 回送模型的人话按脚本类：不称策略文件、不指引 permissions_update。
                let message = out.value["message"].as_str().unwrap_or("");
                assert!(message.contains("定时任务脚本"), "{tool} {args}: {message}");
                assert!(
                    !message.contains("permissions_update"),
                    "{tool} {args}: {message}"
                );
                assert!(
                    !message.contains("权限策略文件"),
                    "{tool} {args}: {message}"
                );
            }
        }
        assert_eq!(snapshot(), before, "脚本与移动源不得被改动");
        assert!(!root.join(".lumir/scripts/new.sh").exists());
        assert!(!root.join(".lumir/scripts/fresh.sh").exists());
        assert!(!root.join("stolen").exists() && !root.join("stolen.sh").exists());
        // 读不受限、列表可见（ADR 0016 裁决四：不隐藏）。
        let read = vault_read(&serde_json::json!({"path": ".lumir/scripts/x.sh"}), &ctx);
        assert!(read.succeeded(), "{read:?}");
        assert!(read.value["content"]
            .as_str()
            .unwrap()
            .contains("SCRIPT-BODY"));
        let top = execute("vault_list", &serde_json::json!({}), &ctx, &|| false);
        assert!(top.value.to_string().contains("\".lumir\""), "{top:?}");
        let list = execute(
            "vault_list",
            &serde_json::json!({"path": ".lumir/scripts"}),
            &ctx,
            &|| false,
        );
        assert!(list.succeeded(), "{list:?}");
        assert!(
            list.value.to_string().contains(".lumir/scripts/x.sh"),
            "{list:?}"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// deny 与脚本目录重叠：deny 优先——读与既有目标按不存在（fs_not_found），新建目标按
    /// policy_denied_path，不暴露「这是受保护脚本」；未被 deny 覆盖的脚本仍按脚本类保护。
    #[test]
    fn deny_overlapping_scripts_dir_stays_invisible() {
        let (root, policy) = policy_vault("scripts-deny", &[".lumir/scripts/secret*"]);
        let ctx = ctx(&root, &policy, &[]);
        std::fs::create_dir_all(root.join(".lumir/scripts")).unwrap();
        std::fs::write(
            root.join(".lumir/scripts/secret.sh"),
            "echo SECRET-SCRIPT\n",
        )
        .unwrap();
        std::fs::write(root.join(".lumir/scripts/plain.sh"), "echo plain\n").unwrap();
        let read = vault_read(
            &serde_json::json!({"path": ".lumir/scripts/secret.sh"}),
            &ctx,
        );
        assert_eq!(code_of(&read), "fs_not_found", "{read:?}");
        let patch = execute(
            "vault_patch",
            &serde_json::json!({"path": ".lumir/scripts/secret.sh", "edits": [{"old_string": "echo", "new_string": "rm"}]}),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&patch), "fs_not_found", "{patch:?}");
        for (tool, args) in [
            (
                "vault_delete",
                serde_json::json!({"path": ".lumir/scripts/secret.sh"}),
            ),
            (
                "vault_move",
                serde_json::json!({"path": ".lumir/scripts/secret.sh", "new_path": "x.sh"}),
            ),
        ] {
            let out = execute(tool, &args, &ctx, &|| false);
            assert_eq!(code_of(&out), "fs_not_found", "{tool}: {out:?}");
        }
        let create = execute(
            "vault_create",
            &serde_json::json!({"path": ".lumir/scripts/secret2.sh", "content": "x"}),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&create), "policy_denied_path", "{create:?}");
        let list = execute(
            "vault_list",
            &serde_json::json!({"path": ".lumir/scripts"}),
            &ctx,
            &|| false,
        );
        let listed = list.value.to_string();
        assert!(!listed.contains("secret"), "{listed}");
        assert!(listed.contains("plain.sh"), "{listed}");
        let plain = execute(
            "vault_delete",
            &serde_json::json!({"path": ".lumir/scripts/plain.sh"}),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&plain), "policy_file_protected", "{plain:?}");
        assert_eq!(
            std::fs::read_to_string(root.join(".lumir/scripts/secret.sh")).unwrap(),
            "echo SECRET-SCRIPT\n"
        );
        assert!(root.join(".lumir/scripts/plain.sh").exists());
        std::fs::remove_dir_all(&root).ok();
    }

    /// 缺省无 deny：没有策略文件时一切照旧，不报错不告警。
    #[test]
    fn missing_policy_file_means_no_deny() {
        let (root, policy) = fixture_vault("policy-missing");
        std::fs::write(root.join("a.md"), "hello\n").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        assert!(vault_read(&serde_json::json!({"path": "a.md"}), &ctx).succeeded());
        assert!(execute("vault_list", &serde_json::json!({}), &ctx, &|| false).succeeded());
        std::fs::remove_dir_all(&root).ok();
    }

    /// 回合中途策略文件被改坏：触碰 vault 的工具一律 policy_invalid（fail-closed），不是「按无 deny」。
    #[test]
    fn invalid_policy_fails_closed_for_vault_tools() {
        let (root, policy) = fixture_vault("policy-invalid");
        std::fs::write(root.join("a.md"), "hello\n").unwrap();
        std::fs::create_dir_all(root.join(".lumir")).unwrap();
        std::fs::write(root.join(".lumir/permissions.json"), r#"{"deyn": []}"#).unwrap();
        let ctx = ctx(&root, &policy, &[]);
        for (tool, args) in [
            ("vault_read", serde_json::json!({"path": "a.md"})),
            ("vault_list", serde_json::json!({})),
            ("vault_search", serde_json::json!({"query": "hello"})),
            (
                "vault_create",
                serde_json::json!({"path": "b.md", "content": "x"}),
            ),
            (
                "permissions_update",
                serde_json::json!({"add_deny": ["x/"], "reason": "r"}),
            ),
        ] {
            let out = execute(tool, &args, &ctx, &|| false);
            assert_eq!(code_of(&out), "policy_invalid", "{tool}: {out:?}");
            let message = out.value["message"].as_str().unwrap();
            assert!(message.contains(".lumir/permissions.json"), "{message}");
            assert!(message.contains("未知字段 deyn"), "{message}");
        }
        assert!(!root.join("b.md").exists());
        std::fs::remove_dir_all(&root).ok();
    }

    fn vault_skill(root: &Path, name: &str) -> SkillEntry {
        let dir = root.join(".agents/skills").join(name);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("SKILL.md"),
            "---\ndescription: d\n---\nSKILL-BODY\n",
        )
        .unwrap();
        SkillEntry {
            name: name.to_string(),
            description: "d".to_string(),
            source: super::super::context::SkillSource::Vault,
            invocation: super::super::context::SkillInvocation {
                user_invocable: true,
                model_invocable: true,
                valid: true,
            },
            dir,
        }
    }

    /// change reorg-lumir-skill：回执带 base 与资源清单；内置按嵌入表读资源，越界 / 不存在的路径被拒。
    #[test]
    fn skill_load_builtin_lists_resources_and_reads_them_by_relative_path() {
        let _counter_lock = skill_content_test_lock();
        let (root, policy) = fixture_vault("skill-builtin-res");
        let skills = super::super::context::discover_skills(&root);
        let ctx = ctx(&root, &policy, &skills);
        let out = skill_load(&serde_json::json!({"name": "lumir"}), &ctx);
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["base"], "builtin:lumir");
        let listed: Vec<String> = out.value["resources"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["path"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(
            listed,
            vec![
                "references/config.md",
                "references/features.md",
                "references/keys.md"
            ]
        );
        for path in &listed {
            let res = skill_load(&serde_json::json!({"name": "lumir", "file": path}), &ctx);
            assert!(res.succeeded(), "{path}: {res:?}");
            assert!(res.value["content"].as_str().unwrap().len() > 100);
        }
        for bad in [
            "../SKILL.md",
            "/etc/hosts",
            "references/../SKILL.md",
            "references/nope.md",
            "references",
        ] {
            let res = skill_load(&serde_json::json!({"name": "lumir", "file": bad}), &ctx);
            assert!(!res.succeeded(), "{bad} 必须被拒：{res:?}");
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// 嵌入资源表与目录下实际文件一一对应（漏登记 / 多余文件都红；真源在 gen-lumir-skill.mjs 的生成清单）。
    #[test]
    fn builtin_lumir_resource_table_matches_the_skill_directory() {
        let base =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/harness/skills/lumir");
        let mut on_disk = Vec::new();
        fn walk(dir: &std::path::Path, rel: &str, out: &mut Vec<String>) {
            for e in std::fs::read_dir(dir).unwrap().flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                let r = if rel.is_empty() {
                    name.clone()
                } else {
                    format!("{rel}/{name}")
                };
                if e.path().is_dir() {
                    walk(&e.path(), &r, out);
                } else if r != "SKILL.md" && r != "protected.json" {
                    out.push(r);
                }
            }
        }
        walk(&base, "", &mut on_disk);
        on_disk.sort();
        let mut table: Vec<String> = super::super::context::BUILTIN_LUMIR_RESOURCES
            .iter()
            .map(|(p, _)| p.to_string())
            .collect();
        table.sort();
        assert_eq!(on_disk, table);
    }

    /// 磁盘 Skill：回执列出子目录资源（不含 SKILL.md / 隐藏文件 / 逃逸链接），按相对路径可读。
    #[test]
    fn skill_load_disk_skill_lists_and_reads_nested_resources() {
        let (root, policy) = fixture_vault("skill-disk-res");
        let skill = vault_skill(&root, "s3");
        std::fs::create_dir_all(skill.dir.join("references")).unwrap();
        std::fs::write(skill.dir.join("references/a.md"), "NESTED-MARKER\n").unwrap();
        std::fs::write(skill.dir.join(".hidden"), "H\n").unwrap();
        std::fs::write(root.join("outside.txt"), "OUTSIDE-MARKER\n").unwrap();
        std::os::unix::fs::symlink(root.join("outside.txt"), skill.dir.join("link.txt")).unwrap();
        let skills = vec![skill];
        let ctx = ctx(&root, &policy, &skills);
        let out = skill_load(&serde_json::json!({"name": "s3"}), &ctx);
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["base"], "vault:.agents/skills/s3");
        let listed: Vec<&str> = out.value["resources"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["path"].as_str().unwrap())
            .collect();
        assert_eq!(listed, vec!["references/a.md"], "{out:?}");
        let res = skill_load(
            &serde_json::json!({"name": "s3", "file": "references/a.md"}),
            &ctx,
        );
        assert!(
            res.succeeded()
                && res.value["content"]
                    .as_str()
                    .unwrap()
                    .contains("NESTED-MARKER")
        );
        let esc = skill_load(
            &serde_json::json!({"name": "s3", "file": "../s3/SKILL.md"}),
            &ctx,
        );
        assert_eq!(code_of(&esc), "skill_path_escape", "{esc:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// skill_load 补 canonicalize + 根内判定：技能目录内指向目录之外的符号链接 ⇒ skill_path_escape。
    #[test]
    fn skill_load_rejects_symlink_escape_out_of_the_skill_root() {
        let (root, policy) = fixture_vault("skill-escape");
        let skill = vault_skill(&root, "s1");
        std::fs::write(root.join("outside.txt"), "OUTSIDE-MARKER\n").unwrap();
        std::os::unix::fs::symlink(root.join("outside.txt"), skill.dir.join("link.txt")).unwrap();
        let skills = vec![skill];
        let ctx = ctx(&root, &policy, &skills);
        let out = skill_load(&serde_json::json!({"name": "s1", "file": "link.txt"}), &ctx);
        assert_eq!(code_of(&out), "skill_path_escape", "{out:?}");
        assert!(!out.value.to_string().contains("OUTSIDE-MARKER"));
        // 对照：目录内的真实文件照常读取。
        let ok = skill_load(&serde_json::json!({"name": "s1"}), &ctx);
        assert!(ok.succeeded(), "{ok:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// skill_load 的 deny 判定：skill 目录内命中 deny 的文件与真缺文件同形（skill_file_missing）。
    #[test]
    fn skill_load_hides_denied_skill_files() {
        let (root, policy) = fixture_vault("skill-deny");
        let skill = vault_skill(&root, "s2");
        std::fs::write(skill.dir.join("ref.md"), "REF-MARKER\n").unwrap();
        write_policy(&root, &[".agents/skills/s2/ref.md"]);
        let skills = vec![skill];
        let ctx = ctx(&root, &policy, &skills);
        let denied = skill_load(&serde_json::json!({"name": "s2", "file": "ref.md"}), &ctx);
        let missing = skill_load(&serde_json::json!({"name": "s2", "file": "nope.md"}), &ctx);
        assert_eq!(code_of(&denied), "skill_file_missing", "{denied:?}");
        assert_eq!(code_of(&denied), code_of(&missing));
        assert!(!denied.value.to_string().contains("REF-MARKER"));
        // 整个 skill 根被 deny：SKILL.md 也读不到。
        write_policy(&root, &[".agents/"]);
        let whole = skill_load(&serde_json::json!({"name": "s2"}), &ctx);
        assert_eq!(code_of(&whole), "skill_file_missing", "{whole:?}");
        assert!(!whole.value.to_string().contains("SKILL-BODY"));
        // 显式入口（用户选 skill）共用执行期加载器：同样受 deny 约束。
        let explicit = load_explicit_skill(&ctx.skills[0], &root);
        assert_eq!(code_of(&explicit), "skill_file_missing", "{explicit:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    // ---- permissions_update ----

    fn update_args(add: &[&str], remove: &[&str]) -> serde_json::Value {
        serde_json::json!({"add_deny": add, "remove_deny": remove, "reason": "用户要求"})
    }

    #[test]
    fn permissions_update_validates_arguments() {
        let (root, policy) = policy_vault("pu-validate", &["finance/"]);
        let ctx = ctx(&root, &policy, &[]);
        let cases: Vec<(serde_json::Value, &str)> = vec![
            // 两个列表都空。
            (serde_json::json!({"reason": "r"}), "至少"),
            (
                serde_json::json!({"add_deny": [], "remove_deny": [], "reason": "r"}),
                "至少",
            ),
            // reason 必填（缺省 / 空白）。
            (serde_json::json!({"add_deny": ["a/"]}), "reason"),
            (
                serde_json::json!({"add_deny": ["a/"], "reason": "  "}),
                "reason",
            ),
            // 模式非法。
            (update_args(&["/abs"], &[]), "不能以 /"),
            (update_args(&["a/../b"], &[]), ".."),
            (update_args(&[""], &[]), "空串"),
            // remove 不在现行列表：报错而不是静默忽略。
            (update_args(&[], &["people/"]), "不在现行 deny 列表"),
            // add 重复 / 同时出现。
            (update_args(&["finance/"], &[]), "已在 deny 列表"),
            (update_args(&["finance/"], &["finance/"]), "同时出现"),
            // 形状错误。
            (
                serde_json::json!({"add_deny": "a/", "reason": "r"}),
                "字符串数组",
            ),
        ];
        for (args, needle) in cases {
            let preview = approval_preview("permissions_update", &args, &ctx);
            let err = preview
                .err()
                .unwrap_or_else(|| panic!("预览应失败：{args}"));
            assert_eq!(code_of(&err), "policy_update_invalid", "{args}: {err:?}");
            assert!(
                err.value["message"].as_str().unwrap().contains(needle),
                "{args}: {err:?}"
            );
            // 执行侧同判据（直接调用不依赖预览）。
            let out = execute("permissions_update", &args, &ctx, &|| false);
            assert_eq!(code_of(&out), "policy_update_invalid", "{args}: {out:?}");
        }
        // 全部失败后文件不变。
        assert_eq!(
            std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
            r#"{"deny":["finance/"]}"#
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// 批准卡载荷：新增条目写当前匹配文件数、零匹配照给 0；移除条目只算「移除后真正可见」的文件。
    #[test]
    fn permissions_update_preview_reports_effects_per_entry() {
        let (root, policy) = policy_vault("pu-preview", &["finance/", "**/*.md"]);
        std::fs::create_dir_all(root.join("people")).unwrap();
        std::fs::write(root.join("people/a.md"), "a\n").unwrap();
        std::fs::write(root.join("people/b.txt"), "b\n").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let preview = approval_preview(
            "permissions_update",
            &update_args(&["people/", "nothing-here/"], &["finance/"]),
            &ctx,
        )
        .expect("预览");
        assert_eq!(preview.purpose.as_deref(), Some("用户要求"));
        assert!(preview.revision.is_some());
        assert!(preview.diff.is_none() && preview.argv.is_none());
        let change = preview.policy_change.expect("策略变更载荷");
        assert_eq!(change["file"], ".lumir/permissions.json");
        let changes = change["changes"].as_array().unwrap();
        let find = |op: &str, pattern: &str| {
            changes
                .iter()
                .find(|c| c["op"] == op && c["pattern"] == pattern)
                .unwrap_or_else(|| panic!("缺少 {op} {pattern}：{changes:?}"))
        };
        assert_eq!(find("add", "people/")["matches"], 2);
        assert_eq!(find("add", "nothing-here/")["matches"], 0);
        // finance/q3.md 仍被保留的 **/*.md 覆盖 ⇒ 移除 finance/ 后没有文件真正变得可见。
        assert_eq!(find("remove", "finance/")["matches"], 0);
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn permissions_update_applies_atomically_and_takes_effect_immediately() {
        let (root, policy) = fixture_vault("pu-apply");
        std::fs::create_dir_all(root.join("finance")).unwrap();
        std::fs::write(root.join("finance/q3.md"), "SECRET-Q3-BODY\n").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        // 变更前可读。
        assert!(vault_read(&serde_json::json!({"path": "finance/q3.md"}), &ctx).succeeded());
        let args = update_args(&["finance/"], &[]);
        let preview = approval_preview("permissions_update", &args, &ctx).expect("预览");
        assert_eq!(
            preview.policy_change.as_ref().unwrap()["changes"][0]["matches"],
            1
        );
        let out = execute_with_revision(
            "permissions_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["deny"], serde_json::json!(["finance/"]));
        let written = std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&written).unwrap(),
            serde_json::json!({"deny": ["finance/"]})
        );
        // 原子替换：目录里没有残留临时文件。
        let leftovers: Vec<String> = std::fs::read_dir(root.join(".lumir"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(
            leftovers,
            vec!["permissions.json".to_string()],
            "{leftovers:?}"
        );
        // 下一次工具调用即生效。
        let after = vault_read(&serde_json::json!({"path": "finance/q3.md"}), &ctx);
        assert_eq!(code_of(&after), "fs_not_found", "{after:?}");
        // 再移除：恢复可读。
        let remove = update_args(&[], &["finance/"]);
        let preview = approval_preview("permissions_update", &remove, &ctx).expect("预览");
        assert_eq!(
            preview.policy_change.as_ref().unwrap()["changes"][0]["matches"],
            1
        );
        let out = execute_with_revision(
            "permissions_update",
            &remove,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert!(vault_read(&serde_json::json!({"path": "finance/q3.md"}), &ctx).succeeded());
        std::fs::remove_dir_all(&root).ok();
    }

    /// NFD 文件名与 NFC 模式（评审 review-b-r1-delta1 N-P2-1）：vault 工具读它回 fs_not_found、列表里没有它。
    #[test]
    fn deny_pattern_in_nfc_hides_a_nfd_named_file_from_vault_tools() {
        let (root, policy) = policy_vault("deny-nfd", &["**/caf\u{e9}*"]);
        let nfd_name = "cafe\u{301}-x.md";
        std::fs::create_dir_all(root.join("sub")).unwrap();
        std::fs::write(root.join("sub").join(nfd_name), "NFD-SECRET-BODY\n").unwrap();
        let ctx = ctx(&root, &policy, &[]);
        for path in [format!("sub/{nfd_name}"), "sub/caf\u{e9}-x.md".to_string()] {
            let out = vault_read(&serde_json::json!({"path": path}), &ctx);
            assert_eq!(code_of(&out), "fs_not_found", "{path:?}: {out:?}");
            assert!(!out.value.to_string().contains("NFD-SECRET-BODY"));
        }
        let listed = vault_list(&serde_json::json!({"recursive": true}), &ctx);
        assert!(listed.succeeded(), "{listed:?}");
        assert!(
            !listed.value.to_string().contains("x.md"),
            "NFD 文件不该出现在列表里：{listed:?}"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    // ---- permissions_update：grants 与 sandbox（change add-cli-run-sandbox-dec12）----

    fn grant_args(add: &[&str], remove: &[&str]) -> serde_json::Value {
        let items = |paths: &[&str]| -> Vec<serde_json::Value> {
            paths
                .iter()
                .map(|p| serde_json::json!({"path": p, "access": "read"}))
                .collect()
        };
        serde_json::json!({"add_grant": items(add), "remove_grant": items(remove), "reason": "用户要求"})
    }

    #[test]
    fn permissions_update_grants_validate_arguments() {
        let (root, policy) = policy_vault("pu-grant-validate", &["finance/"]);
        let ctx = ctx(&root, &policy, &[]);
        let cases: Vec<(serde_json::Value, &str, &str)> = vec![
            (
                grant_args(&["relative/dir"], &[]),
                "policy_update_invalid",
                "绝对路径",
            ),
            (grant_args(&["/a/../b"], &[]), "policy_update_invalid", ".."),
            (grant_args(&[""], &[]), "policy_update_invalid", "为空串"),
            (
                grant_args(&[], &["/nowhere"]),
                "policy_update_invalid",
                "不在现行 grants",
            ),
            (
                serde_json::json!({"add_grant": [{"path": "/x", "access": "delete"}], "reason": "r"}),
                "policy_update_invalid",
                "只接受 read / write",
            ),
            // set_sandbox 只接受 strict / permissive：off 一律拒绝（只有人能关沙箱），不出批准卡。
            (
                serde_json::json!({"set_sandbox": "off", "reason": "r"}),
                "policy_sandbox_not_settable",
                "不接受 off",
            ),
            (
                serde_json::json!({"set_sandbox": "bogus", "reason": "r"}),
                "policy_update_invalid",
                "只接受 strict / permissive",
            ),
            (
                serde_json::json!({"set_tier": "yolo", "reason": "r"}),
                "policy_update_invalid",
                "只接受 review / ask / full",
            ),
            (
                serde_json::json!({"add_command": [{"pattern": "git push *", "decision": "maybe"}], "reason": "r"}),
                "policy_update_invalid",
                "只接受 forbid / review / allow",
            ),
            (
                serde_json::json!({"add_grant": [{"path": "/x"}], "reason": "r"}),
                "policy_update_invalid",
                "缺少 access",
            ),
            (
                serde_json::json!({"add_grant": [{"path": "/x", "access": "read", "extra": 1}], "reason": "r"}),
                "policy_update_invalid",
                "未知字段",
            ),
            (
                serde_json::json!({"add_grant": ["/x"], "reason": "r"}),
                "policy_update_invalid",
                "对象",
            ),
            (
                serde_json::json!({"add_grant": "/x", "reason": "r"}),
                "policy_update_invalid",
                "对象数组",
            ),
            (
                grant_args(&["/x", "/x/"], &[]),
                "policy_update_invalid",
                "重复",
            ),
            // 沙箱级别只能由人手改：任何 sandbox 入参都拒绝，不出批准卡（预览阶段就失败）。
            (
                serde_json::json!({"add_deny": ["a/"], "sandbox": "off", "reason": "r"}),
                "policy_sandbox_not_settable",
                "sandbox",
            ),
            (
                serde_json::json!({"sandbox": "permissive", "reason": "r"}),
                "policy_sandbox_not_settable",
                "set_sandbox",
            ),
        ];
        for (args, code, needle) in cases {
            let err = approval_preview("permissions_update", &args, &ctx)
                .err()
                .unwrap_or_else(|| panic!("预览应失败（不出卡）：{args}"));
            assert_eq!(code_of(&err), code, "{args}: {err:?}");
            assert!(
                err.value["message"].as_str().unwrap().contains(needle),
                "{args}: {err:?}"
            );
            let out = execute("permissions_update", &args, &ctx, &|| false);
            assert_eq!(code_of(&out), code, "{args}: {out:?}");
        }
        assert_eq!(
            std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
            r#"{"deny":["finance/"]}"#
        );
        // 已授权的路径不能重复添加（归一后比较）。
        write_grants_policy(
            &root,
            r#"{"deny":[],"grants":[{"path":"/x/y","access":"read"}]}"#,
        );
        let err = approval_preview("permissions_update", &grant_args(&["/x//y/"], &[]), &ctx)
            .err()
            .expect("重复授权");
        assert!(
            err.value["message"]
                .as_str()
                .unwrap()
                .contains("已在 grants"),
            "{err:?}"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    fn write_grants_policy(root: &Path, text: &str) {
        std::fs::create_dir_all(root.join(".lumir")).unwrap();
        std::fs::write(root.join(".lumir/permissions.json"), text).unwrap();
    }

    /// 批准卡要素（design `5）：路径、read、指向的已登记 vault 名称与其仍生效的 deny 条数、目录里包含的 vault、
    /// 「主目录或其上层」提示——都由后端算好。
    #[test]
    fn permissions_update_grant_preview_describes_the_target() {
        let (root, policy) = fixture_vault("pu-grant-card");
        let base = root
            .parent()
            .unwrap()
            .join(format!("lumir-grant-card-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let repo = base.join("code-repo");
        let broken = base.join("broken-vault");
        for dir in [&repo, &broken] {
            std::fs::create_dir_all(dir.join(".lumir")).unwrap();
        }
        std::fs::create_dir_all(repo.join("src/deep")).unwrap();
        std::fs::write(
            repo.join(".lumir/permissions.json"),
            r#"{"deny":["secrets/","**/*.key"]}"#,
        )
        .unwrap();
        std::fs::write(broken.join(".lumir/permissions.json"), "not json").unwrap();
        super::super::sandbox_spec::set_test_registry(vec![
            root.clone(),
            repo.clone(),
            broken.clone(),
        ]);
        let ctx = ctx(&root, &policy, &[]);
        let preview = |paths: &[&str]| {
            let p = approval_preview("permissions_update", &grant_args(paths, &[]), &ctx)
                .expect("预览");
            p.policy_change.unwrap()["changes"]
                .as_array()
                .unwrap()
                .clone()
        };
        // 指向已登记 vault 的根：名称 + 仍然生效的 deny 条数。
        let c = preview(&[repo.to_str().unwrap()]);
        assert_eq!(c[0]["op"], "add_grant");
        assert_eq!(c[0]["access"], "read");
        assert_eq!(c[0]["path"], repo.to_str().unwrap());
        assert_eq!(c[0]["vault"]["name"], "code-repo");
        assert_eq!(c[0]["vault"]["denies"], 2);
        assert_eq!(c[0]["vault"]["inside"], false);
        // 位于 vault 内部：同样写出该 vault，并标 inside。
        let c = preview(&[repo.join("src/deep").to_str().unwrap()]);
        assert_eq!(c[0]["vault"]["name"], "code-repo");
        assert_eq!(c[0]["vault"]["inside"], true);
        // 策略非法的 vault：deny 条数未知（授权后它整体不可读）。
        let c = preview(&[broken.to_str().unwrap()]);
        assert_eq!(c[0]["vault"]["name"], "broken-vault");
        assert!(c[0]["vault"]["denies"].is_null(), "{c:?}");
        // 目录包含已登记 vault：列出它们（当前 vault 不算）。
        let c = preview(&[base.to_str().unwrap()]);
        assert!(c[0]["vault"].is_null());
        assert_eq!(
            c[0]["contains_vaults"],
            serde_json::json!(["broken-vault", "code-repo"])
        );
        assert_eq!(c[0]["broad"], false);
        // 普通目录：没有 vault、没有提示。
        let c = preview(&["/usr/share"]);
        assert!(c[0]["vault"].is_null());
        assert_eq!(c[0]["contains_vaults"], serde_json::json!([]));
        // 主目录的上层（根目录）：醒目提示。
        let c = preview(&["/"]);
        assert_eq!(c[0]["broad"], true);
        // remove_grant 同形（现行列表里要有它）。
        write_grants_policy(
            &root,
            &format!(
                r#"{{"grants":[{{"path":"{}","access":"read"}}]}}"#,
                repo.display()
            ),
        );
        let p = approval_preview(
            "permissions_update",
            &grant_args(&[], &[repo.to_str().unwrap()]),
            &ctx,
        )
        .expect("预览");
        let c = p.policy_change.unwrap()["changes"]
            .as_array()
            .unwrap()
            .clone();
        assert_eq!(c[0]["op"], "remove_grant");
        assert_eq!(c[0]["vault"]["name"], "code-repo");
        std::fs::remove_dir_all(&base).ok();
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn permissions_update_writes_grants_and_keeps_a_hand_written_sandbox_off() {
        let (root, policy) = fixture_vault("pu-grant-apply");
        write_grants_policy(&root, "{\"sandbox\": \"off\", \"deny\": [\"a/\"]}\n");
        let ctx = ctx(&root, &policy, &[]);
        let args = grant_args(&["/opt/data"], &[]);
        let preview = approval_preview("permissions_update", &args, &ctx).expect("预览");
        let out = execute_with_revision(
            "permissions_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["added_grants"], serde_json::json!(["/opt/data"]));
        let written: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(written["sandbox"], "off", "人手写的 sandbox 不能被改写丢掉");
        assert_eq!(written["deny"], serde_json::json!(["a/"]));
        assert_eq!(
            written["grants"],
            serde_json::json!([{"path": "/opt/data", "access": "read"}])
        );
        // 撤销：移除后 grants 键消失，其余不变。
        let args = grant_args(&[], &["/opt//data/"]);
        let preview = approval_preview("permissions_update", &args, &ctx).expect("预览");
        let out = execute_with_revision(
            "permissions_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        let written: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
        )
        .unwrap();
        assert!(written.get("grants").is_none(), "{written}");
        assert_eq!(written["sandbox"], "off");
        // 加 deny 同样不丢 sandbox / grants。
        write_grants_policy(
            &root,
            r#"{"sandbox":"off","grants":[{"path":"/p","access":"read"}]}"#,
        );
        let args = update_args(&["z/"], &[]);
        let preview = approval_preview("permissions_update", &args, &ctx).expect("预览");
        assert!(execute_with_revision(
            "permissions_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false
        )
        .succeeded());
        let written: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(written["sandbox"], "off");
        assert_eq!(
            written["grants"],
            serde_json::json!([{"path": "/p", "access": "read"}])
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn cli_run_follows_the_policy_file_for_validity_and_off_flag() {
        let (root, policy) = fixture_vault("cli-policy");
        let ctx = ctx(&root, &policy, &[]);
        let run = |script: &str| {
            cli_run(
                &serde_json::json!({"command": "sh", "args": ["-c", script]}),
                &ctx,
                &|| false,
            )
        };
        // 策略非法：fail-closed，命令不执行。
        write_grants_policy(&root, "{\"deyn\": []}");
        let out = run("echo ran > marker.txt");
        assert_eq!(code_of(&out), "policy_invalid", "{out:?}");
        assert!(!root.join("marker.txt").exists());
        write_grants_policy(&root, r#"{"sandbox": "bogus"}"#);
        assert_eq!(code_of(&run("true")), "policy_invalid");
        // sandbox: off：照常执行，结果带标记。
        write_grants_policy(&root, r#"{"sandbox": "off"}"#);
        let out = run("echo hi");
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["sandbox"], "off");
        // 缺省 / permissive：信封不带标记。
        write_grants_policy(&root, r#"{"sandbox": "permissive"}"#);
        let out = run("echo hi");
        assert!(out.succeeded(), "{out:?}");
        assert!(out.value.get("sandbox").is_none(), "{out:?}");
        std::fs::remove_dir_all(&root).ok();
    }

    /// 档位 / 沙箱级别 / 命令规则的切换（change replace-permission-modes-with-review-tiers-dec12）：批准卡写明
    /// 「切换前 → 切换后」，切到 full 附警示句；采纳后原子写入且其余字段（deny / grants）原样保留。
    #[test]
    fn permissions_update_switches_tier_sandbox_and_commands_with_before_after_on_the_card() {
        let (root, policy) = policy_vault("pu-tier", &["finance/"]);
        let ctx = ctx(&root, &policy, &[]);
        let args = serde_json::json!({
            "set_tier": "full",
            "set_sandbox": "permissive",
            "add_command": [{"pattern": "git push *", "decision": "allow"}],
            "reason": "用户要求"
        });
        let preview = approval_preview("permissions_update", &args, &ctx).expect("合法");
        let changes = preview.policy_change.as_ref().unwrap()["changes"]
            .as_array()
            .unwrap()
            .clone();
        let find = |op: &str| {
            changes
                .iter()
                .find(|c| c["op"] == op)
                .unwrap_or_else(|| panic!("缺 {op}：{changes:?}"))
        };
        assert_eq!(find("set_tier")["from"], "review");
        assert_eq!(find("set_tier")["to"], "full");
        assert_eq!(
            find("set_tier")["warning"],
            FULL_TIER_WARNING,
            "切到 full 带警示句"
        );
        assert_eq!(find("set_sandbox")["from"], "strict");
        assert_eq!(find("set_sandbox")["to"], "permissive");
        assert_eq!(find("add_command")["pattern"], "git push *");
        // 切到 ask 不带警示。
        let ask = approval_preview(
            "permissions_update",
            &serde_json::json!({"set_tier": "ask", "reason": "r"}),
            &ctx,
        )
        .unwrap();
        assert!(ask.policy_change.as_ref().unwrap()["changes"][0]
            .get("warning")
            .is_none());
        // 采纳（带预览指纹）：写盘，deny 与其余字段保留，结果回显新值。
        let out = execute_with_revision(
            "permissions_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["tier"], "full");
        assert_eq!(out.value["sandbox"], "permissive");
        let written: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(written["tier"], "full");
        assert_eq!(written["sandbox"], "permissive");
        assert_eq!(written["deny"], serde_json::json!(["finance/"]));
        assert_eq!(
            written["commands"],
            serde_json::json!([{"pattern": "git push *", "decision": "allow"}])
        );
        // 再移除这条规则（批准卡显示被移除规则原来的 decision）。
        let remove = serde_json::json!({"remove_command": ["git push *"], "reason": "r"});
        let preview = approval_preview("permissions_update", &remove, &ctx).unwrap();
        let change = &preview.policy_change.as_ref().unwrap()["changes"][0];
        assert_eq!(
            (change["op"].as_str(), change["decision"].as_str()),
            (Some("remove_command"), Some("allow"))
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// 带 escalate 的 cli_run 的预检：形状 / deny / `.lumir` 在判定之前拒绝；合法的申请进批准卡载荷（`escalate` 键）。
    #[test]
    fn cli_escalate_is_prechecked_before_judgement() {
        let (root, _policy) = policy_vault("escalate-precheck", &["finance/"]);
        let ok = serde_json::json!({"command": "cp", "args": [], "purpose": "x",
            "escalate": {"write_paths": ["/tmp/lumir-escalate-ok"], "justification": "导出"}});
        assert!(precheck_escalation("cli_run", &ok, &root).is_ok());
        assert!(
            precheck_escalation("vault_read", &ok, &root).is_ok(),
            "非 cli_run 恒 Ok"
        );
        assert!(
            precheck_escalation("cli_run", &serde_json::json!({"command": "ls"}), &root).is_ok(),
            "缺省 / null = 不提权"
        );
        let bad = |escalate: serde_json::Value| {
            precheck_escalation(
                "cli_run",
                &serde_json::json!({"command": "cp", "escalate": escalate}),
                &root,
            )
            .err()
            .map(|o| code_of(&o))
        };
        let vault = std::fs::canonicalize(&root).unwrap();
        for escalate in [
            serde_json::json!({"write_paths": [vault.join("finance/x").to_str().unwrap()], "justification": "j"}),
            serde_json::json!({"write_paths": [vault.join(".lumir").to_str().unwrap()], "justification": "j"}),
            serde_json::json!({"write_paths": [vault.join("a/.LUMIR/b").to_str().unwrap()], "justification": "j"}),
            serde_json::json!({"write_paths": ["/tmp/x"], "justification": "  "}),
            serde_json::json!({"write_paths": [], "justification": "j"}),
            serde_json::json!({"write_paths": ["rel"], "justification": "j"}),
            serde_json::json!({"write_paths": ["/a/../b"], "justification": "j"}),
            serde_json::json!({"write_paths": [3], "justification": "j"}),
            serde_json::json!(7),
        ] {
            assert_eq!(
                bad(escalate.clone()).as_deref(),
                Some("cli_escalate_invalid"),
                "{escalate}"
            );
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// 批准卡挂起期间文件被人手改过：放弃写入并回 policy_changed_concurrently，文件保持手改后的内容。
    #[test]
    fn permissions_update_refuses_to_write_over_a_concurrent_edit() {
        let (root, policy) = policy_vault("pu-conflict", &["finance/"]);
        let ctx = ctx(&root, &policy, &[]);
        let args = update_args(&["people/"], &[]);
        let preview = approval_preview("permissions_update", &args, &ctx).expect("预览");
        let manual = r#"{"deny":["finance/","hand-edited/"]}"#;
        std::fs::write(root.join(".lumir/permissions.json"), manual).unwrap();
        let out = execute_with_revision(
            "permissions_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert_eq!(code_of(&out), "policy_changed_concurrently", "{out:?}");
        assert_eq!(
            std::fs::read_to_string(root.join(".lumir/permissions.json")).unwrap(),
            manual
        );
        // 文件原本不存在、批准期间被创建：同样放弃。
        let (root2, policy2) = fixture_vault("pu-conflict-absent");
        let ctx2 = self::ctx(&root2, &policy2, &[]);
        let preview = approval_preview("permissions_update", &args, &ctx2).expect("预览");
        write_policy(&root2, &["other/"]);
        let out = execute_with_revision(
            "permissions_update",
            &args,
            &ctx2,
            preview.revision.as_deref(),
            &|| false,
        );
        assert_eq!(code_of(&out), "policy_changed_concurrently", "{out:?}");
        std::fs::remove_dir_all(&root).ok();
        std::fs::remove_dir_all(&root2).ok();
    }

    /// 本工具对「不是交互发送路径」的运行不存在：同名调用是清单外的工具名。
    #[test]
    fn permissions_update_is_unknown_without_the_interactive_registration() {
        let (root, policy) = fixture_vault("pu-unregistered");
        let skills = Vec::<SkillEntry>::new();
        let mut ctx = ctx(&root, &policy, &skills);
        ctx.policy_tool = false;
        let out = execute(
            "permissions_update",
            &update_args(&["a/"], &[]),
            &ctx,
            &|| false,
        );
        assert_eq!(code_of(&out), "tool_unknown", "{out:?}");
        assert!(!root.join(".lumir/permissions.json").exists());
        std::fs::remove_dir_all(&root).ok();
    }

    // ----- 设置工具（change add-harness-self-knowledge）-----

    /// 起合成配置目录（XDG 指向系统临时目录内），返回 config.json 路径。
    fn settings_fixture(root: &Path, body: &str) -> std::path::PathBuf {
        let path = root.join("xdg/lumir/config.json");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, body).unwrap();
        path
    }

    fn settings_args(changes: serde_json::Value) -> serde_json::Value {
        serde_json::json!({"changes": changes, "reason": "测试"})
    }

    #[test]
    fn settings_update_shows_old_to_new_and_writes_only_that_key() {
        let (root, policy) = fixture_vault("su-happy");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        let path = settings_fixture(
            &root,
            r#"{"version":1,"last_vault":"/tmp/synthetic","editor":{"font_size":15},"keys":{"Cmd-s":null}}"#,
        );
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        let args = settings_args(serde_json::json!([{"key": "editor.font_size", "value": 18}]));
        let preview = approval_preview("settings_update", &args, &ctx).expect("预览");
        let change = &preview.policy_change.as_ref().unwrap()["changes"][0];
        assert_eq!(change["op"], "set_setting");
        assert_eq!(change["key"], "editor.font_size");
        assert_eq!(change["from"], 15);
        assert_eq!(change["from_effective"].as_f64(), Some(15.0));
        assert_eq!(change["to"], 18);
        assert_eq!(change["applies"], "restart");
        // 预览不落盘。
        assert!(std::fs::read_to_string(&path).unwrap().contains("15"));
        let out = execute_with_revision(
            "settings_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["restart_required"], true);
        assert_eq!(out.value["changes"][0]["applies"], "restart");
        let mut after: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(after["editor"]["font_size"], 18);
        after["editor"]["font_size"] = serde_json::json!(15);
        assert_eq!(
            after,
            serde_json::json!({"version":1,"last_vault":"/tmp/synthetic","editor":{"font_size":15},"keys":{"Cmd-s":null}})
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// 键缺席时旧值取生效默认值：默认配置的用户看到「15 → 18」，文件值仍是缺席（null）。
    #[test]
    fn settings_update_preview_reports_the_effective_default_when_the_key_is_absent() {
        let (root, policy) = fixture_vault("su-default");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        settings_fixture(&root, r#"{"version":1}"#);
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        let args = settings_args(serde_json::json!([{"key": "editor.font_size", "value": 18}]));
        let preview = approval_preview("settings_update", &args, &ctx).expect("预览");
        let change = &preview.policy_change.as_ref().unwrap()["changes"][0];
        assert!(change["from"].is_null());
        assert_eq!(change["from_effective"].as_f64(), Some(15.0));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn settings_update_rejects_protected_keys_with_reason_and_leaves_file_bytes_unchanged() {
        let (root, policy) = fixture_vault("su-protected");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        let body = "{\n  \"harness\": {\"review\": {\"model\": \"m1\"}}\n}";
        let path = settings_fixture(&root, body);
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        for (key, value) in [
            ("harness.review.model", serde_json::json!("m2")),
            (
                "harness.web_access.approval",
                serde_json::json!("allow_all"),
            ),
            ("harness.subagents.enabled", serde_json::json!(false)),
            (
                "harness.providers.kimi.api_key",
                serde_json::json!("sk-synthetic"),
            ),
            (
                "harness.web_access.tavily.api_key",
                serde_json::json!("tvly-synthetic"),
            ),
            (
                "harness.providers.kimi",
                serde_json::json!({"preset": "kimi"}),
            ),
        ] {
            let args = settings_args(serde_json::json!([
                {"key": "editor.font_size", "value": 18},
                {"key": key, "value": value}
            ]));
            // 预览阶段就整笔拒绝（连同同笔里本来合法的键）。
            let err = approval_preview("settings_update", &args, &ctx)
                .err()
                .expect(key);
            assert_eq!(code_of(&err), "settings_key_protected", "{key}");
            let protected = crate::settings_guard::protected_for(key).unwrap();
            assert_eq!(err.value["reason"], protected.reason);
            assert_eq!(err.value["manual_entry"], protected.manual_entry);
            assert!(err.value["message"]
                .as_str()
                .unwrap()
                .contains(protected.reason));
            // 执行入口同样拒绝。
            let out = execute("settings_update", &args, &ctx, &|| false);
            assert_eq!(code_of(&out), "settings_key_protected", "{key}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), body, "{key}");
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn settings_update_rejects_keys_outside_the_whitelist_and_invalid_values() {
        let (root, policy) = fixture_vault("su-notwritable");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        let body = r#"{"editor":{"font_size":15}}"#;
        let path = settings_fixture(&root, body);
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        for key in ["last_vault", "cron.tasks", "version", "editor.nonexistent"] {
            let args = settings_args(serde_json::json!([{"key": key, "value": 1}]));
            let out = execute("settings_update", &args, &ctx, &|| false);
            assert_eq!(code_of(&out), "settings_key_not_writable", "{key}");
        }
        // 越界值：校验只来自 config::validate_value，装载期会静默回落的值写入时整笔拒绝。
        for (key, value) in [
            ("editor.font_size", serde_json::json!(99)),
            ("editor.font_size", serde_json::json!("big")),
            ("ui.theme", serde_json::json!("neon")),
        ] {
            let args = settings_args(serde_json::json!([{"key": key, "value": value}]));
            let out = execute("settings_update", &args, &ctx, &|| false);
            assert_eq!(code_of(&out), "settings_blocked", "{key} {out:?}");
        }
        assert_eq!(std::fs::read_to_string(&path).unwrap(), body);
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn settings_update_gives_up_when_the_file_changed_during_the_approval_window() {
        let (root, policy) = fixture_vault("su-conflict");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        let path = settings_fixture(&root, r#"{"editor":{"font_size":15}}"#);
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        let args = settings_args(serde_json::json!([{"key": "editor.font_size", "value": 18}]));
        let preview = approval_preview("settings_update", &args, &ctx).expect("预览");
        let manual = r#"{"editor":{"font_size":20}}"#;
        std::fs::write(&path, manual).unwrap();
        let out = execute_with_revision(
            "settings_update",
            &args,
            &ctx,
            preview.revision.as_deref(),
            &|| false,
        );
        assert_eq!(code_of(&out), "settings_revision_conflict", "{out:?}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), manual);
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn settings_update_reset_removes_the_key_and_provider_model_switch_checks_the_list() {
        let (root, policy) = fixture_vault("su-reset");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        let path = settings_fixture(
            &root,
            r#"{"editor":{"font_size":20},"harness":{"providers":{"gen":{"preset":"generic","base_url":"https://example.invalid/v1","models":[{"id":"m-a"},{"id":"m-b"}],"model":"m-a"}}}}"#,
        );
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        let reset = settings_args(serde_json::json!([{"key": "editor.font_size", "reset": true}]));
        let out = execute("settings_update", &reset, &ctx, &|| false);
        assert!(out.succeeded(), "{out:?}");
        let after: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert!(after["editor"].get("font_size").is_none());
        // 清单非空而不含该 id：装载期给 harness_model_not_declared，写入时作为「新出现的诊断」整笔拒绝。
        let bad = settings_args(
            serde_json::json!([{"key": "harness.providers.gen.model", "value": "m-z"}]),
        );
        let out = execute("settings_update", &bad, &ctx, &|| false);
        assert_eq!(code_of(&out), "settings_blocked", "{out:?}");
        assert_eq!(
            out.value["errors"][0]["code"], "harness_model_not_declared",
            "{out:?}"
        );
        // provider 不存在：拒绝，且不创建 provider 结构。
        let ghost = settings_args(
            serde_json::json!([{"key": "harness.providers.ghost.model", "value": "m-a"}]),
        );
        let before = std::fs::read_to_string(&path).unwrap();
        let out = execute("settings_update", &ghost, &ctx, &|| false);
        assert_eq!(code_of(&out), "settings_blocked", "{out:?}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);
        let good = settings_args(
            serde_json::json!([{"key": "harness.providers.gen.model", "value": "m-b"}]),
        );
        let out = execute("settings_update", &good, &ctx, &|| false);
        assert!(out.succeeded(), "{out:?}");
        assert_eq!(out.value["changes"][0]["applies"], "immediate");
        assert_eq!(out.value["restart_required"], false);
        std::fs::remove_dir_all(&root).ok();
    }

    /// provider 不写 models 时装载口径放行任意模型 id（config.rs：清单为空不告警）：工具与装载同一口径，
    /// 不比装载更严。
    #[test]
    fn provider_model_switch_without_a_models_list_is_accepted_like_loading() {
        let (root, policy) = fixture_vault("su-nomodels");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        let path = settings_fixture(
            &root,
            r#"{"harness":{"providers":{"gen":{"preset":"generic","base_url":"https://example.invalid/v1"}}}}"#,
        );
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        let args = settings_args(
            serde_json::json!([{"key": "harness.providers.gen.model", "value": "any-model"}]),
        );
        let out = execute("settings_update", &args, &ctx, &|| false);
        assert!(out.succeeded(), "{out:?}");
        let after: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(after["harness"]["providers"]["gen"]["model"], "any-model");
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn settings_read_returns_effective_and_file_values_and_masks_secrets() {
        let (root, policy) = fixture_vault("sr-read");
        let xdg = crate::test_support::xdg_test_lock();
        xdg.set_config_home(root.join("xdg"));
        settings_fixture(
            &root,
            r#"{"editor":{"font_size":18},"harness":{"providers":{"gen":{"preset":"generic","api_key":"sk-synthetic-secret-1234","base_url":"https://example.invalid/v1","models":[{"id":"m-a"}]}}}}"#,
        );
        let skills = Vec::<SkillEntry>::new();
        let ctx = ctx(&root, &policy, &skills);
        let out = execute(
            "settings_read",
            &serde_json::json!({"keys": ["editor.font_size", "editor.line_wrap", "harness.providers.gen.api_key"]}),
            &ctx,
            &|| false,
        );
        assert!(out.succeeded(), "{out:?}");
        let rows = out.value["settings"].as_array().unwrap();
        assert_eq!(rows[0]["effective"].as_f64(), Some(18.0));
        assert_eq!(rows[0]["file"], 18);
        assert_eq!(rows[1]["effective"], true);
        assert!(rows[1]["file"].is_null());
        assert_eq!(rows[2]["file"], "1234");
        assert!(!out.value.to_string().contains("secret"));
        let all = execute("settings_read", &serde_json::json!({}), &ctx, &|| false);
        assert!(all.succeeded(), "{all:?}");
        assert!(!all.value.to_string().contains("secret"));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn settings_tools_do_not_exist_outside_the_interactive_registration() {
        let (root, policy) = fixture_vault("su-unregistered");
        let skills = Vec::<SkillEntry>::new();
        let mut ctx = ctx(&root, &policy, &skills);
        ctx.policy_tool = false;
        for name in SETTINGS_TOOL_NAMES {
            let out = execute(name, &serde_json::json!({}), &ctx, &|| false);
            assert_eq!(code_of(&out), "tool_unknown", "{name}");
            assert!(!TOOL_NAMES.contains(&name));
            assert!(!definitions().iter().any(|d| d["name"] == name));
            assert!(!cron_definitions().iter().any(|d| d["name"] == name));
            assert!(!policy_definitions().iter().any(|d| d["name"] == name));
            assert!(settings_definitions().iter().any(|d| d["name"] == name));
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn policy_definitions_are_a_separate_class_outside_the_nine_tool_whitelist() {
        let names: Vec<String> = policy_definitions()
            .iter()
            .map(|d| d["name"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(names, vec!["permissions_update".to_string()]);
        // 不在 9 件清单里：cron 交接白名单与子运行定义白名单都以 TOOL_NAMES 为界。
        assert!(!TOOL_NAMES.contains(&POLICY_TOOL_NAME));
        assert!(!definitions().iter().any(|d| d["name"] == POLICY_TOOL_NAME));
        assert!(!cron_definitions()
            .iter()
            .any(|d| d["name"] == POLICY_TOOL_NAME));
    }

    /// deny 区下的路径（穿过 deny 文件 / deny 区里外链符号链接 / 穿过指向 deny 的链接）与「不存在」
    /// 逐字同形——真实解析会报 ENOTDIR / 逃逸，错误码不同就泄露存在性与类型（评审 r1 P1-2）。
    #[test]
    fn deny_hides_the_error_shape_of_paths_beneath_a_deny_file_or_link() {
        let (root, policy) = policy_vault("deny-enotdir", &["finance/"]);
        let outside = root
            .join("..")
            .join(format!("outside-{}", std::process::id()));
        std::fs::create_dir_all(&outside).unwrap();
        // outside 里真有一个 x：解析 finance/ext/x 会成功落到 vault 之外，报「符号链接逃逸」——与「不存在」不同形。
        std::fs::write(outside.join("x"), "outside").unwrap();
        std::os::unix::fs::symlink(&outside, root.join("finance/ext")).unwrap();
        std::os::unix::fs::symlink(root.join("finance/q3.md"), root.join("link.md")).unwrap();
        // 别名链接（不在 deny 区里）指向 deny 目录：经它再穿过 deny 区里的外链，同样不能露出逃逸错误。
        std::os::unix::fs::symlink(root.join("finance"), root.join("alias")).unwrap();
        let ctx = ctx(&root, &policy, &[]);
        let shape = |out: &ToolOutput, path: &str| -> (String, String) {
            (
                code_of(out),
                out.value["message"]
                    .as_str()
                    .unwrap_or("")
                    .replace(path, "<P>"),
            )
        };
        let baseline_path = "finance/none.md/x";
        for tool in [
            "vault_read",
            "vault_list",
            "vault_delete",
            "vault_patch",
            "vault_move",
        ] {
            let call = |path: &str| {
                let args = match tool {
                    "vault_patch" => {
                        serde_json::json!({"path": path, "edits": [{"old_string": "a", "new_string": "b"}]})
                    }
                    "vault_move" => serde_json::json!({"path": path, "new_path": "moved-away.md"}),
                    _ => serde_json::json!({"path": path}),
                };
                execute(tool, &args, &ctx, &|| false)
            };
            let baseline = call(baseline_path);
            assert_eq!(code_of(&baseline), "fs_not_found", "{tool}: {baseline:?}");
            for denied_path in [
                "finance/q3.md/x",
                "finance/ext/x",
                "link.md/x",
                "alias/ext/x",
                "alias/noname/x",
            ] {
                let out = call(denied_path);
                assert_eq!(
                    shape(&out, denied_path),
                    shape(&baseline, baseline_path),
                    "{tool} {denied_path}：必须与不存在同形"
                );
            }
        }
        // 对照：不在 deny 区里的「文件当目录」仍是真实的 ENOTDIR 错误（预检只针对 deny 命中，不是把一切都抹成 not_found）。
        std::fs::write(root.join("plain.md"), "x").unwrap();
        let plain = vault_read(&serde_json::json!({"path": "plain.md/x"}), &ctx);
        assert_eq!(code_of(&plain), "fs_read_failed", "{plain:?}");
        std::fs::remove_dir_all(&root).ok();
        std::fs::remove_dir_all(&outside).ok();
    }

    /// 移动 / 删除 deny 路径的祖先目录会把 deny 内容搬出模式的锚点（或连带删掉 agent 看不见的东西）：
    /// 子树里有任一命中 deny 的条目就整体拒绝（评审 r1 P1-1 / P2-1）。
    #[test]
    fn deny_blocks_moving_or_deleting_an_ancestor_of_a_denied_entry() {
        let (root, policy) = fixture_vault("deny-ancestor");
        for (rel, body) in [
            ("a/finance/s.md", "SECRET-A"),
            ("finance/q3.md", "SECRET-Q3-BODY"),
            ("top/mid/low/secret/s.md", "SECRET-DEEP"),
            ("clean/x.md", "fine"),
            ("viaLink/keep.md", "fine"),
        ] {
            let path = root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, body).unwrap();
        }
        // 子树里的符号链接指向 deny 文件：条目自己的名字不命中，真身命中。
        std::os::unix::fs::symlink(root.join("finance/q3.md"), root.join("viaLink/alias.md"))
            .unwrap();
        // 模式：目录锚定、文件名锚定、跨段通配。
        write_policy(&root, &["a/finance/", "finance/q3.md", "**/secret/"]);
        let ctx = ctx(&root, &policy, &[]);
        let denied = |tool: &str, args: serde_json::Value| {
            let out = execute(tool, &args, &ctx, &|| false);
            assert_eq!(
                code_of(&out),
                "policy_denied_path",
                "{tool} {args}: {out:?}"
            );
            assert!(!out.value.to_string().contains("SECRET"), "{out:?}");
        };
        // 目录锚定模式：移动 / 删除祖先 a。
        denied(
            "vault_move",
            serde_json::json!({"path": "a", "new_path": "b"}),
        );
        denied("vault_delete", serde_json::json!({"path": "a"}));
        // 文件名锚定模式 finance/q3.md：移动 finance 目录本身。
        denied(
            "vault_move",
            serde_json::json!({"path": "finance", "new_path": "fin2"}),
        );
        denied("vault_delete", serde_json::json!({"path": "finance"}));
        // 深层：模式 **/secret/ 命中三层以下的目录。
        denied(
            "vault_move",
            serde_json::json!({"path": "top", "new_path": "top2"}),
        );
        denied(
            "vault_move",
            serde_json::json!({"path": "top/mid", "new_path": "mid2"}),
        );
        // 子树里的符号链接指向 deny 文件。
        denied(
            "vault_move",
            serde_json::json!({"path": "viaLink", "new_path": "vl2"}),
        );
        // 批准预览同样被拦（不让人批准一件注定被拒的事）。
        for (tool, args) in [
            (
                "vault_move",
                serde_json::json!({"path": "a", "new_path": "b"}),
            ),
            ("vault_delete", serde_json::json!({"path": "a"})),
        ] {
            let err = approval_preview(tool, &args, &ctx)
                .err()
                .expect("预览必须失败");
            assert_eq!(code_of(&err), "policy_denied_path", "{tool}");
        }
        // 什么都没动；移动后能读到的路径依旧不存在。
        for rel in ["a/finance/s.md", "finance/q3.md", "top/mid/low/secret/s.md"] {
            assert!(root.join(rel).exists(), "{rel} 必须还在原位");
        }
        for rel in ["b", "fin2", "top2", "mid2", "vl2"] {
            assert!(!root.join(rel).exists(), "{rel} 不得被建出");
        }
        let after = vault_read(&serde_json::json!({"path": "b/finance/s.md"}), &ctx);
        assert_eq!(code_of(&after), "fs_not_found");
        // 对照：子树里没有 deny 条目的目录照常移动 / 删除（闸不是恒拦）。
        let moved = execute(
            "vault_move",
            &serde_json::json!({"path": "clean", "new_path": "clean2"}),
            &ctx,
            &|| false,
        );
        assert!(moved.succeeded(), "{moved:?}");
        // 没有任何 deny 模式时不遍历、不拦：同一棵树全部照常。
        write_policy(&root, &[]);
        let free = execute(
            "vault_move",
            &serde_json::json!({"path": "a", "new_path": "b"}),
            &ctx,
            &|| false,
        );
        assert!(free.succeeded(), "{free:?}");
        std::fs::remove_dir_all(&root).ok();
    }
}
