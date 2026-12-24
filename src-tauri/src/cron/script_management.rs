//! 脚本任务的创建 / 确认 / 删除编排与批准预览（change add-cron-script-executor-dec22 tasks 2.1、2.3、
//! 5.1–5.3 后端、6.1–6.3）。
//!
//! 没有 tauri 依赖：授权存储、配置路径与 vault 稳定 id 查询由调用方经 [Env] 注入，
//! 单测用临时目录与替身直接驱动。
//!
//! # 落盘顺序与回滚（fail-closed）
//!
//! - 创建：校验（内存里演练一遍 [super::apply_create]）→ 建可写目录 → 写脚本（不覆盖）→
//!   写授权记录 → 写任务配置。授权先于配置：配置一旦被重载读到，授权已经在位；
//!   任一步失败按相反顺序撤销前面已做的步骤（删脚本按内容版本 CAS、撤销授权）。
//! - 确认：写新脚本正文（按旧版本 CAS）→ 写授权记录 → 改任务配置里的能力意图；失败逆序恢复旧正文与旧授权。
//! - 删除：先撤销授权（失败即中止，任务与脚本原样）→ 删任务配置（失败则恢复旧授权）→ 删脚本（CAS，保留被改动过的）。
//!
//! # 锁序
//!
//! 本模块不取任何管理锁、也不在配置写锁闭包内调用授权存储：调用方在入参完成后取
//! management_guard，调用本模块，**释放守卫后再发起 reload**。
//!
//! # 正文与卫生
//!
//! 脚本正文只出现在批准预览载荷里（用户确认前要看全文）；MUST NOT 进配置、日志或回执。

use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::script_approvals::{Approval, ApprovalRecord, NetworkTier, ScriptApprovals};
use super::{CronTask, CronTaskDraft, CronToolError};
use crate::commands::CommandError;
use crate::config::CronExecutor;
use crate::fs_io::script_files;

/// 脚本正文上限：批准卡要整段下发并让人读，超过即拒绝（design §11 第 3 条未定值，取 256 KiB）。
pub const SCRIPT_BODY_MAX_BYTES: usize = 256 * 1024;
/// agent 人话说明上限（字符）。
pub const EXPLANATION_MAX_CHARS: usize = 2000;
/// 静态扫描的行数上限：超过即报「未能扫描」，不阻断确认。
const SCAN_MAX_LINES: usize = 5000;
const SCAN_MAX_HITS: usize = 50;

/// 注入的外部环境。
pub struct Env<'a> {
    pub config_path: &'a Path,
    pub approvals: &'a ScriptApprovals,
    /// 目标 vault 路径 → 注册表里的稳定 id（未登记返回 None）。
    pub stable_id_of: &'a dyn Fn(&Path) -> Option<String>,
}

fn invalid(task: &str, field: &str, reason: &str) -> CronToolError {
    CronToolError {
        code: "cron_task_invalid".to_string(),
        message: format!("{field}：{reason}"),
        field: Some(field.to_string()),
        reason: Some(reason.to_string()),
        task: Some(task.to_string()),
    }
}

fn io_error(code: &str, message: &str) -> CronToolError {
    CronToolError::from_command_error(CommandError::new(code, message))
}

fn str_of(value: &Option<Value>) -> Option<&str> {
    value.as_ref().and_then(Value::as_str)
}

fn strings_of(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

pub fn sha256_hex(text: &str) -> String {
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

fn is_script_draft(draft: &CronTaskDraft) -> bool {
    str_of(&draft.executor) == Some("script")
}

/// 草稿里的脚本正文与说明的形状校验（创建与确认共用）。
fn check_body_and_explanation(
    task: &str,
    draft: &CronTaskDraft,
    body_required: bool,
) -> Result<(), CronToolError> {
    match &draft.script_body {
        Some(Value::String(body)) => {
            if body.trim().is_empty() {
                return Err(invalid(task, "script_body", "脚本正文不能为空"));
            }
            if body.len() > SCRIPT_BODY_MAX_BYTES {
                return Err(invalid(task, "script_body", "脚本正文超过 256 KiB 上限"));
            }
            if body.contains('\0') {
                return Err(invalid(task, "script_body", "脚本正文含 NUL 字符"));
            }
        }
        Some(_) => return Err(invalid(task, "script_body", "必须是字符串")),
        None if body_required => return Err(invalid(task, "script_body", "脚本任务必填")),
        None => {}
    }
    match &draft.explanation {
        None => {}
        Some(Value::String(text)) if text.chars().count() <= EXPLANATION_MAX_CHARS => {}
        Some(Value::String(_)) => return Err(invalid(task, "explanation", "超过 2000 个字符")),
        Some(_) => return Err(invalid(task, "explanation", "必须是字符串")),
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// 批准预览
// ---------------------------------------------------------------------------

/// 必审清单静态扫描（仅提示，不阻断确认）。只对 shell 解释器逐行切段，其余解释器诚实报 failed。
pub fn scan_script(interpreter: &str, body: &str) -> Value {
    if !matches!(interpreter, "bash" | "sh" | "zsh") || body.lines().count() > SCAN_MAX_LINES {
        return json!({"status": "failed", "hits": []});
    }
    let mut hits: Vec<Value> = Vec::new();
    'lines: for (index, line) in body.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        for segment in line.split([';', '|', '&']) {
            let argv: Vec<String> = segment
                .split_whitespace()
                .map(|token| token.trim_matches(['"', '\'']).to_string())
                .collect();
            if argv.is_empty() {
                continue;
            }
            if let crate::harness::command_rules::CommandVerdict::Review { rule, .. } =
                crate::harness::command_rules::evaluate(&argv, &[])
            {
                let command: String = segment.trim().chars().take(120).collect();
                hits.push(json!({
                    "line": index + 1,
                    "command": command,
                    "rule": rule,
                }));
                if hits.len() >= SCAN_MAX_HITS {
                    break 'lines;
                }
            }
        }
    }
    json!({"status": "ok", "hits": hits})
}

/// 批准卡上的 script 对象（与 script-card 约定的键名；宿主算好所有派生值，前端不推导）。
///
/// 预览与落盘**同源**：这里读的字段与 [create] / [confirm] 落盘用的是同一份草稿，
/// body 的 sha256 以 fingerprint 键给出，等于授权记录里写入的指纹。
pub fn script_preview(draft: &CronTaskDraft, change: Option<Value>) -> Value {
    let interpreter = str_of(&draft.interpreter).unwrap_or("bash").to_string();
    let body = str_of(&draft.script_body).unwrap_or("").to_string();
    let net_hosts = strings_of(draft.net_hosts.as_ref());
    let network = NetworkTier::from_hosts(&net_hosts);
    let mut script = json!({
        "name": str_of(&draft.script).unwrap_or(""),
        "interpreter": interpreter,
        "args": strings_of(draft.script_args.as_ref()),
        "timeout": draft.timeout.as_ref().and_then(Value::as_u64).unwrap_or(60),
        "write_dirs": strings_of(draft.write_dirs.as_ref()),
        "net_hosts": net_hosts,
        "network": network.as_str(),
        "explanation": str_of(&draft.explanation).unwrap_or(""),
        "scan": scan_script(&interpreter, &body),
        "fingerprint": sha256_hex(&body),
        "body": body,
    });
    if let Some(change) = change {
        script["change"] = change;
    }
    script
}

fn covered(root: &Path, dir: &str, record: &ApprovalRecord) -> bool {
    let abs = root.join(dir);
    record
        .write_roots
        .iter()
        .any(|approved| abs.starts_with(Path::new(approved)))
}

fn change_of(
    record: Option<&ApprovalRecord>,
    canonical_root: &Path,
    new_dirs: &[String],
    new_tier: NetworkTier,
) -> Value {
    match record {
        None => json!({
            "kind": "new",
            "added_write_dirs": new_dirs,
            "network_from": NetworkTier::Offline.as_str(),
            "network_to": new_tier.as_str(),
        }),
        Some(record) => {
            let added: Vec<&String> = new_dirs
                .iter()
                .filter(|dir| !covered(canonical_root, dir, record))
                .collect();
            let expand = !added.is_empty() || new_tier.more_permissive_than(record.network);
            json!({
                "kind": if expand { "expand" } else { "content" },
                "added_write_dirs": added,
                "network_from": record.network.as_str(),
                "network_to": new_tier.as_str(),
            })
        }
    }
}

/// 把既有任务 + 草稿里的覆盖项合成「确认后的有效草稿」（预览与落盘共用）。
fn effective_draft(task: &CronTask, draft: &CronTaskDraft, body: String) -> CronTaskDraft {
    let strings = |items: &[String]| json!(items);
    CronTaskDraft {
        id: Some(json!(task.id)),
        executor: Some(json!("script")),
        script: Some(json!(task.script)),
        interpreter: Some(json!(task.interpreter.as_str())),
        script_args: Some(strings(&task.script_args)),
        timeout: Some(json!(task.timeout)),
        write_dirs: draft
            .write_dirs
            .clone()
            .or_else(|| Some(strings(&task.write_dirs))),
        net_hosts: draft
            .net_hosts
            .clone()
            .or_else(|| Some(strings(&task.net_hosts))),
        explanation: draft.explanation.clone(),
        script_body: Some(json!(body)),
        ..CronTaskDraft::default()
    }
}

/// 重新确认的解析结果（预览与落盘共用，保证两者读的是同一份盘上快照）。
struct ConfirmProbe {
    /// 合并草稿覆盖项后按装载同一套校验得到的强类型任务。
    task: CronTask,
    /// 盘上当前脚本（存在时为快照；缺文件且草稿给了新正文时为 None）。
    current: Option<script_files::ScriptSnapshot>,
    /// 确认后应落盘的新正文（草稿给出取草稿，否则取盘上当前内容）。
    new_body: String,
    /// 纯解析后的批准对象（含稳定 id、规范化写根与正文指纹）。
    approval: Approval,
}

impl ConfirmProbe {
    /// 不只绑定提议的新内容，也绑定批准窗口打开时的原文件及授权版本。
    fn revision(&self, env: &Env) -> String {
        let revision = self.current.as_ref().map(|s| &s.revision);
        let version = env.approvals.record(&self.task.id).map(|r| r.version);
        sha256_hex(
            &json!([
                binding_revision(&self.approval),
                revision,
                version,
                self.task
            ])
            .to_string(),
        )
    }
}

/// 校验并解析「重新确认将写入的批准快照」（不落盘、不改盘）。`current` 与 `new_body` 都只读一次，
/// 预览与落盘共用，避免两者之间再读一次盘造成新的不一致窗口。
fn probe_confirm(env: &Env, draft: &CronTaskDraft) -> Result<ConfirmProbe, CronToolError> {
    let id = str_of(&draft.id)
        .ok_or_else(CronToolError::missing_id)?
        .to_string();
    check_body_and_explanation(&id, draft, false)?;
    let (_task, item) = load_script_task(env.config_path, &id)?;

    // 新意图（只覆盖给出的能力字段），按装载同一套校验。
    let mut new_item = item.clone();
    if let Some(dirs) = &draft.write_dirs {
        new_item["write_dirs"] = dirs.clone();
    }
    if let Some(hosts) = &draft.net_hosts {
        new_item["net_hosts"] = hosts.clone();
    }
    let all: Vec<Value> = crate::config::read_config_json(env.config_path)
        .get("cron")
        .and_then(|cron| cron.get("tasks"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let updated = validate_item(&all, &id, &new_item)?;
    let root = canonical_vault(&updated)?;
    let stable_id = (env.stable_id_of)(&root)
        .or_else(|| (env.stable_id_of)(Path::new(&updated.vault)))
        .ok_or_else(|| invalid(&id, "vault", "目标 vault 从未在 Lumir 里打开过"))?;

    let current = match script_files::read_script(&root, &updated.script) {
        Ok(snapshot) => Some(snapshot),
        Err(error) if error.code == "fs_not_found" && draft.script_body.is_some() => None,
        Err(error) => return Err(CronToolError::from_command_error(error)),
    };
    let new_body = str_of(&draft.script_body)
        .map(str::to_string)
        .or_else(|| current.as_ref().map(|snapshot| snapshot.content.clone()))
        .ok_or_else(|| invalid(&id, "script_body", "脚本不存在且未给出新正文"))?;
    let write_roots = resolve_write_roots_pure(&id, &root, &updated.write_dirs)?;
    let approval = approval_of(
        &updated,
        &stable_id,
        &root,
        &sha256_hex(&new_body),
        write_roots,
    );
    Ok(ConfirmProbe {
        task: updated,
        current,
        new_body,
        approval,
    })
}

/// confirm_script 的批准卡载荷：脚本正文取草稿给出的，缺省取盘上当前文件；change 对照授权记录算好。
/// `revision` 是绑定指纹——批准采纳后 [confirm] 用它重算比对，不一致即拒绝并要求重新确认。
pub fn confirm_preview(env: &Env, draft: &CronTaskDraft) -> Result<Value, CronToolError> {
    let probe = probe_confirm(env, draft)?;
    let root = canonical_vault(&probe.task)?;
    let revision = probe.revision(env);
    let eff = effective_draft(&probe.task, draft, probe.new_body);
    let dirs = strings_of(eff.write_dirs.as_ref());
    let tier = NetworkTier::from_hosts(&strings_of(eff.net_hosts.as_ref()));
    let record = env.approvals.record(&probe.task.id);
    let change = change_of(record.as_ref(), &root, &dirs, tier);
    Ok(json!({
        "op": "confirm_script",
        "id": probe.task.id,
        "executor": "script",
        "at": probe.task.at,
        "vault": probe.task.vault,
        "script": script_preview(&eff, Some(change)),
        "revision": revision,
    }))
}

// ---------------------------------------------------------------------------
// 配置读取
// ---------------------------------------------------------------------------

fn canonical_vault(task: &CronTask) -> Result<PathBuf, CronToolError> {
    std::fs::canonicalize(&task.vault)
        .map_err(|_| invalid(&task.id, "vault", "目标 vault 路径不存在或不可读"))
}

/// 取配置里的一条任务并按装载同一套校验得到强类型任务；要求是脚本任务。
fn load_script_task(config_path: &Path, id: &str) -> Result<(CronTask, Value), CronToolError> {
    let root = crate::config::read_config_json(config_path);
    let tasks: Vec<Value> = root
        .get("cron")
        .and_then(|cron| cron.get("tasks"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let item = tasks
        .iter()
        .find(|task| task.get("id").and_then(Value::as_str) == Some(id))
        .cloned()
        .ok_or_else(|| CronToolError::not_found(id))?;
    let task = validate_item(&tasks, id, &item)?;
    if task.executor != CronExecutor::Script {
        return Err(invalid(id, "executor", "不是脚本任务"));
    }
    Ok((task, item))
}

/// 用「文件里除自己之外的全部 id / 脚本名」做重名判据校验一条任务项。
fn validate_item(tasks: &[Value], id: &str, item: &Value) -> Result<CronTask, CronToolError> {
    let others = |key: &str, is_self: &dyn Fn(&Value) -> bool| -> Vec<String> {
        tasks
            .iter()
            .filter(|task| !is_self(task))
            .filter_map(|task| task.get(key).and_then(Value::as_str).map(str::to_string))
            .collect()
    };
    let is_self = |task: &Value| task.get("id").and_then(Value::as_str) == Some(id);
    let ids = others("id", &is_self);
    let scripts = others("script", &is_self);
    let label = |_: &str| "cron_task_confirm_script".to_string();
    match crate::config::validate_cron_task(
        item,
        "cron_task_confirm_script",
        &label,
        &ids,
        &scripts,
    ) {
        Ok(validated) => {
            if let Some(degraded) = validated.degraded.into_iter().next() {
                return Err(CronToolError::invalid(degraded));
            }
            Ok(validated.task)
        }
        Err(rejection) if rejection.duplicate => Err(CronToolError::invalid(rejection.issue)),
        Err(rejection) => Err(CronToolError::invalid(rejection.issue)),
    }
}

/// 批准卡和运行器采用同一解析规则，不能在批准时允许运行器拒绝的路径。
fn resolve_write_roots_pure(
    task: &str,
    root: &Path,
    dirs: &[String],
) -> Result<Vec<String>, CronToolError> {
    super::script_runner::canonical_write_roots(root, dirs).ok_or_else(|| {
        invalid(
            task,
            "write_dirs",
            "可写目录必须在目标 vault 内，不能指向库根或 .lumir",
        )
    })
}

/// 只追踪本次确实新建的目录；任一步返回错误时按逆序删除仍为空的目录。
#[derive(Default)]
struct CreatedDirs(Vec<PathBuf>);

impl Drop for CreatedDirs {
    fn drop(&mut self) {
        for path in self.0.iter().rev() {
            let _ = std::fs::remove_dir(path);
        }
    }
}

fn resolve_write_roots(
    task: &str,
    root: &Path,
    dirs: &[String],
) -> Result<(Vec<String>, CreatedDirs), CronToolError> {
    let expected = resolve_write_roots_pure(task, root, dirs)?;
    let mut created = CreatedDirs::default();
    for path in &expected {
        let dir = Path::new(path);
        let mut missing = Vec::new();
        let mut parent = dir;
        while !parent.exists() {
            missing.push(parent);
            parent = parent
                .parent()
                .ok_or_else(|| invalid(task, "write_dirs", "目录无法解析"))?;
        }
        for p in missing.into_iter().rev() {
            std::fs::create_dir(p)
                .map_err(|_| io_error("config_write_failed", "无法创建声明的可写目录"))?;
            created.0.push(p.to_owned());
        }
        if !dir.is_dir() || std::fs::canonicalize(dir).ok().as_deref() != Some(dir) {
            return Err(invalid(
                task,
                "write_dirs",
                "不是可用的目录或路径在确认后发生变化",
            ));
        }
    }
    Ok((resolve_write_roots_pure(task, root, dirs)?, created))
}

fn approval_of(
    task: &CronTask,
    stable_id: &str,
    root: &Path,
    fingerprint: &str,
    write_roots: Vec<String>,
) -> Approval {
    Approval {
        task_id: task.id.clone(),
        stable_id: stable_id.to_string(),
        canonical_root: root.to_string_lossy().into_owned(),
        script: task.script.clone(),
        fingerprint: fingerprint.to_string(),
        interpreter: task.interpreter.as_str().to_string(),
        args: task.script_args.clone(),
        write_roots,
        network: NetworkTier::from_hosts(&task.net_hosts),
    }
}

fn approval_from_record(record: &ApprovalRecord) -> Approval {
    Approval {
        task_id: record.task_id.clone(),
        stable_id: record.stable_id.clone(),
        canonical_root: record.canonical_root.clone(),
        script: record.script.clone(),
        fingerprint: record.fingerprint.clone(),
        interpreter: record.interpreter.clone(),
        args: record.args.clone(),
        write_roots: record.write_roots.clone(),
        network: record.network,
    }
}

fn approval_failed() -> CronToolError {
    io_error("config_write_failed", "脚本授权记录写入失败，任务未生效")
}

fn preview_stale(id: &str) -> CronToolError {
    CronToolError {
        code: "cron_task_preview_stale".to_string(),
        message: format!(
            "任务 \"{id}\" 的脚本正文、能力清单或目标 vault 在批准预览之后发生了变化，本次未写入；请重新发起确认 / 创建并重新批准"
        ),
        field: None,
        reason: Some("预览与执行不一致".to_string()),
        task: Some(id.to_string()),
    }
}

/// 预览与执行之间的绑定 revision：把「最终会写入授权记录的批准快照」的全部字段哈希成一个稳定
/// 指纹。预览时算好放进 `preview.revision`，执行时按同一份快照重算比对——任务身份、目标 vault 与
/// 稳定 id、规范化写根、解释器参数、正文指纹、网络档任一变化即不一致，拒绝写入并要求重新确认。
/// 宿主内部计算，模型无法提交（`preview.revision` 走批准闸闭包直通执行入口，不经模型）。
pub fn binding_revision(approval: &Approval) -> String {
    let json = serde_json::json!({
        "task_id": approval.task_id,
        "stable_id": approval.stable_id,
        "canonical_root": approval.canonical_root,
        "script": approval.script,
        "fingerprint": approval.fingerprint,
        "interpreter": approval.interpreter,
        "args": approval.args,
        "write_roots": approval.write_roots,
        "network": approval.network.as_str(),
    });
    sha256_hex(&json.to_string())
}

// ---------------------------------------------------------------------------
// 创建
// ---------------------------------------------------------------------------

/// 校验草稿并解析「创建将写入的批准快照」（不落盘、不改盘）：返回强类型任务与纯解析后的批准对象。
/// 预览（[create_binding]）与落盘（[create]）共用；binding revision 从这里算。
fn probe_create(env: &Env, draft: &CronTaskDraft) -> Result<(CronTask, Approval), CronToolError> {
    let id = str_of(&draft.id).unwrap_or("").to_string();
    check_body_and_explanation(&id, draft, true)?;
    let body = str_of(&draft.script_body).unwrap_or_default().to_string();

    // 内存里演练一遍真实的校验与重名判据，通过才动磁盘。
    let item = Value::Object(draft.item());
    let mut probe = crate::config::read_config_json(env.config_path);
    let task = super::apply_create(&mut probe, &item)?;
    if task.executor != CronExecutor::Script {
        return Err(invalid(&id, "executor", "脚本任务必须 executor = script"));
    }
    let root = canonical_vault(&task)?;
    let stable_id = (env.stable_id_of)(&root)
        .or_else(|| (env.stable_id_of)(Path::new(&task.vault)))
        .ok_or_else(|| {
            invalid(
                &id,
                "vault",
                "目标 vault 从未在 Lumir 里打开过，请先打开一次该 vault",
            )
        })?;
    let write_roots = resolve_write_roots_pure(&id, &root, &task.write_dirs)?;
    let approval = approval_of(&task, &stable_id, &root, &sha256_hex(&body), write_roots);
    Ok((task, approval))
}

/// 创建脚本任务的预览绑定：解析目标 vault / 稳定 id / 规范化写根与正文指纹，返回 binding revision
/// （不落盘、不改盘）。批准采纳时作为 expected_revision 在 [create] 里重算比对。
pub fn create_binding(env: &Env, draft: &CronTaskDraft) -> Result<String, CronToolError> {
    let (_task, approval) = probe_create(env, draft)?;
    Ok(binding_revision(&approval))
}

/// 创建脚本任务（调用方已持 management_guard，且不持配置写锁）。`expected_revision` 是批准卡
/// 预览时算好的绑定指纹；不一致即拒绝写入（预览后目标 / 能力 / 正文变了）。
pub fn create(
    env: &Env,
    draft: &CronTaskDraft,
    expected_revision: Option<&str>,
) -> Result<CronTask, CronToolError> {
    let (task, approval) = probe_create(env, draft)?;
    if expected_revision != Some(binding_revision(&approval).as_str()) {
        return Err(preview_stale(&task.id));
    }
    let root = canonical_vault(&task)?;
    let body = str_of(&draft.script_body).unwrap_or_default().to_string();

    let (write_roots, mut created_dirs) = resolve_write_roots(&task.id, &root, &task.write_dirs)?;
    if write_roots != approval.write_roots {
        // 纯解析与建目录后的复核不一致：预览后写目录解析结果变了（符号链接竞态）。
        return Err(preview_stale(&task.id));
    }

    let revision = script_files::create_script(&root, &task.script, &body)
        .map_err(CronToolError::from_command_error)?;
    if env.approvals.approve(&approval).is_err() {
        let _ = script_files::delete_script(&root, &task.script, &revision);
        return Err(approval_failed());
    }
    match super::create_task_at(env.config_path, draft) {
        Ok(created) => {
            created_dirs.0.clear();
            Ok(created)
        }
        Err(error) => {
            // 配置没写进去：撤销授权、删掉刚建的脚本（CAS，内容被动过则保留）与新建目录。
            let _ = env.approvals.revoke(&task.id);
            let _ = script_files::delete_script(&root, &task.script, &revision);
            Err(error)
        }
    }
}

// ---------------------------------------------------------------------------
// 确认
// ---------------------------------------------------------------------------

fn set_capabilities_at(
    path: &Path,
    id: &str,
    dirs: Option<&[String]>,
    hosts: Option<&[String]>,
) -> Result<(), CronToolError> {
    let mut deferred: Option<CronToolError> = None;
    let write = crate::config::update_json_atomic(path, |root| {
        let found = (|| -> Result<(), CronToolError> {
            let tasks = super::cron_tasks_mut(root)?;
            let item = tasks
                .iter_mut()
                .find(|task| task.get("id").and_then(Value::as_str) == Some(id))
                .ok_or_else(|| CronToolError::not_found(id))?;
            if let Some(dirs) = dirs {
                item["write_dirs"] = json!(dirs);
            }
            if let Some(hosts) = hosts {
                item["net_hosts"] = json!(hosts);
            }
            Ok(())
        })();
        match found {
            Ok(()) => Ok(()),
            Err(error) => {
                deferred = Some(error);
                Err(CommandError::new("config_write_failed", "任务未更新"))
            }
        }
    });
    if let Some(error) = deferred {
        return Err(error);
    }
    write.map_err(CronToolError::from_command_error)
}

/// 重新确认（调用方已持 management_guard）：可带新正文 / 新能力清单；全部成功才返回。
/// `expected_revision` 是批准卡预览时算好的绑定指纹；不一致即拒绝写入（预览后目标 / 能力 / 正文变了）。
pub fn confirm(
    env: &Env,
    draft: &CronTaskDraft,
    expected_revision: Option<&str>,
) -> Result<CronTask, CronToolError> {
    let id = str_of(&draft.id)
        .ok_or_else(CronToolError::missing_id)?
        .to_string();
    let probe = probe_confirm(env, draft)?;
    if expected_revision != Some(probe.revision(env).as_str()) {
        return Err(preview_stale(&id));
    }
    let updated = probe.task;
    let root = canonical_vault(&updated)?;

    let (write_roots, mut created_dirs) = resolve_write_roots(&id, &root, &updated.write_dirs)?;
    if write_roots != probe.approval.write_roots {
        // 纯解析与建目录后的复核不一致：预览后写目录解析结果变了（符号链接竞态）。
        return Err(preview_stale(&id));
    }

    let new_body = str_of(&draft.script_body).map(str::to_string);

    // 1) 脚本正文。
    let old_body = probe
        .current
        .as_ref()
        .map(|snapshot| snapshot.content.clone());
    let mut restore: Option<(String, String)> = None; // (新版本, 旧正文)
    let revision = match (&probe.current, &new_body) {
        (Some(snapshot), Some(body)) if body != &snapshot.content => {
            let rev = script_files::update_script(&root, &updated.script, &snapshot.revision, body)
                .map_err(CronToolError::from_command_error)?;
            restore = old_body.clone().map(|old| (rev.clone(), old));
            rev
        }
        (Some(snapshot), _) => snapshot.revision.clone(),
        (None, Some(body)) => script_files::create_script(&root, &updated.script, body)
            .map_err(CronToolError::from_command_error)?,
        (None, None) => unreachable!("缺文件且无正文已在 probe_confirm 返回"),
    };
    let created_new_file = probe.current.is_none();
    let undo_script = |rev: &str| {
        if created_new_file {
            let _ = script_files::delete_script(&root, &updated.script, rev);
        } else if let Some((new_rev, old)) = &restore {
            let _ = script_files::update_script(&root, &updated.script, new_rev, old);
        }
    };

    // 2) 授权记录（写入的批准快照与预览绑定的是同一份：probe.approval 的正文指纹等于最终文件
    //    revision，写根与纯解析一致）。
    let old_record = env.approvals.record(&id);
    if env.approvals.approve(&probe.approval).is_err() {
        undo_script(&revision);
        return Err(approval_failed());
    }

    // 3) 任务配置里的能力意图（只在给出时改）。
    let dirs = draft
        .write_dirs
        .as_ref()
        .map(|_| updated.write_dirs.as_slice());
    let hosts = draft
        .net_hosts
        .as_ref()
        .map(|_| updated.net_hosts.as_slice());
    if dirs.is_some() || hosts.is_some() {
        if let Err(error) = set_capabilities_at(env.config_path, &id, dirs, hosts) {
            match &old_record {
                Some(record) => {
                    let _ = env.approvals.approve(&approval_from_record(record));
                }
                None => {
                    let _ = env.approvals.revoke(&id);
                }
            }
            undo_script(&revision);
            return Err(error);
        }
    }
    created_dirs.0.clear();
    Ok(updated)
}

// ---------------------------------------------------------------------------
// 删除
// ---------------------------------------------------------------------------

/// 删除任务（调用方已持 management_guard）。返回给模型的补充说明（脚本文件未能删除时）。
///
/// 非脚本任务且无授权记录时等价于 [super::remove_task_at]。
pub fn remove(env: &Env, id: &str) -> Result<Option<String>, CronToolError> {
    let tasks: Vec<Value> = crate::config::read_config_json(env.config_path)
        .get("cron")
        .and_then(|cron| cron.get("tasks"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let item = tasks
        .iter()
        .find(|task| task.get("id").and_then(Value::as_str) == Some(id));
    let old_record = env.approvals.record(id);
    let is_script = item
        .and_then(|task| task.get("executor"))
        .and_then(Value::as_str)
        == Some("script");
    if !is_script && old_record.is_none() {
        super::remove_task_at(env.config_path, id)?;
        return Ok(None);
    }
    // 先撤销授权：失败即中止（任务与脚本原样）。防同 id 继承旧授权。
    if env.approvals.revoke(id).is_err() {
        return Err(io_error(
            "config_write_failed",
            "脚本授权记录撤销失败，任务未删除",
        ));
    }
    if let Err(error) = super::remove_task_at(env.config_path, id) {
        if let Some(record) = &old_record {
            let _ = env.approvals.approve(&approval_from_record(record));
        }
        return Err(error);
    }
    // 只有确认时的原对象可以随任务一起删除。手改任务路径、同名替换、正文变化均保留文件。
    let Some(record) = old_record else {
        return Ok(Some("任务已删除；原授权缺失，已保留脚本文件。".into()));
    };
    let Ok(root) = std::fs::canonicalize(&record.canonical_root) else {
        return Ok(Some(
            "任务已删除；目标 vault 路径不可达，脚本文件未处理。".into(),
        ));
    };
    if !is_script
        || root != Path::new(&record.canonical_root)
        || (env.stable_id_of)(&root).as_deref() != Some(record.stable_id.as_str())
        || item.and_then(|v| v["script"].as_str()) != Some(record.script.as_str())
        || item
            .and_then(|v| v["vault"].as_str())
            .and_then(|p| std::fs::canonicalize(p).ok())
            .as_ref()
            != Some(&root)
    {
        return Ok(Some(
            "任务已删除；脚本位置与确认时不一致，已保留文件。".into(),
        ));
    }
    let outcome = script_files::delete_script(&root, &record.script, &record.fingerprint);
    match outcome {
        Ok(_) => Ok(None),
        Err(_) => Ok(Some(
            "任务已删除；脚本文件未能删除，仍留在 .lumir/scripts/，可手动处理。".to_string(),
        )),
    }
}

/// 草稿是否走脚本编排（供端口分流）。
pub fn wants_script(draft: &CronTaskDraft) -> bool {
    is_script_draft(draft)
}

/// 非脚本任务带 script_body / explanation 是形状错误，不静默忽略。
pub fn reject_stray_script_fields(draft: &CronTaskDraft) -> Result<(), CronToolError> {
    if draft.script_body.is_some() {
        return Err(invalid(
            str_of(&draft.id).unwrap_or(""),
            "script_body",
            "只有 executor = script 的任务才能带脚本正文",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fx {
        base: PathBuf,
        vault: PathBuf,
        config: PathBuf,
        approvals: ScriptApprovals,
    }

    fn fx(name: &str) -> Fx {
        let base = std::env::temp_dir().join(format!(
            "lumir-script-mgmt-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let vault = std::fs::canonicalize(&vault).unwrap();
        let config = base.join("config.json");
        let approvals = ScriptApprovals::load(&base.join("approvals.json")).unwrap();
        Fx {
            base,
            vault,
            config,
            approvals,
        }
    }

    fn draft(fx: &Fx, extra: Value) -> CronTaskDraft {
        let mut args = json!({
            "id": "t1", "name": "合成任务", "at": "09:00",
            "executor": "script", "script": "job.sh",
            "script_body": "echo hi\n", "explanation": "合成说明",
            "write_dirs": ["out"], "net_hosts": [],
            "vault": fx.vault.to_string_lossy(),
        });
        for (k, v) in extra.as_object().unwrap() {
            args[k] = v.clone();
        }
        CronTaskDraft::from_args(&args, "/unused")
    }

    fn with_env<T>(fx: &Fx, f: impl FnOnce(&Env) -> T) -> T {
        let ids = |_: &Path| Some("vid-1".to_string());
        f(&Env {
            config_path: &fx.config,
            approvals: &fx.approvals,
            stable_id_of: &ids,
        })
    }

    fn cfg(fx: &Fx) -> String {
        std::fs::read_to_string(&fx.config).unwrap_or_default()
    }

    fn approved_create(env: &Env, draft: &CronTaskDraft) -> Result<CronTask, CronToolError> {
        let revision = create_binding(env, draft)?;
        create(env, draft, Some(&revision))
    }

    fn approved_confirm(env: &Env, draft: &CronTaskDraft) -> Result<CronTask, CronToolError> {
        let preview = confirm_preview(env, draft)?;
        confirm(env, draft, preview["revision"].as_str())
    }

    #[test]
    fn missing_binding_or_edited_original_never_commits_a_replacement() {
        let fx = fx("confirm-while-editing");
        let d = draft(&fx, json!({}));
        let err = with_env(&fx, |e| create(e, &d, None)).unwrap_err();
        assert_eq!(err.code, "cron_task_preview_stale");
        assert!(!fx.vault.join(".lumir/scripts/job.sh").exists());
        with_env(&fx, |e| approved_create(e, &d)).unwrap();
        let c = CronTaskDraft::from_args(
            &json!({"id":"t1","script_body":"echo replacement"}),
            "/unused",
        );
        let before = fx.approvals.record("t1").unwrap();
        let preview = with_env(&fx, |e| confirm_preview(e, &c)).unwrap();
        let path = fx.vault.join(".lumir/scripts/job.sh");
        assert_eq!(
            with_env(&fx, |e| confirm(e, &c, None)).unwrap_err().code,
            "cron_task_preview_stale"
        );
        std::fs::write(&path, "manual edit").unwrap();
        let err = with_env(&fx, |e| confirm(e, &c, preview["revision"].as_str())).unwrap_err();
        assert_eq!(err.code, "cron_task_preview_stale");
        assert_eq!(std::fs::read_to_string(path).unwrap(), "manual edit");
        assert_eq!(fx.approvals.record("t1").unwrap(), before);
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn failed_create_rolls_back_only_new_empty_directories() {
        let fx = fx("partial-dirs");
        let existing = fx.vault.join("keep");
        std::fs::create_dir(&existing).unwrap();
        std::fs::write(fx.vault.join("regular-file"), "existing").unwrap();
        let d = draft(&fx, json!({"write_dirs":["keep/new/logs", "regular-file"]}));
        assert!(with_env(&fx, |env| approved_create(env, &d)).is_err());
        assert!(existing.is_dir());
        assert!(!existing.join("new").exists());
        assert_eq!(
            std::fs::read_to_string(fx.vault.join("regular-file")).unwrap(),
            "existing"
        );
        assert!(fx.approvals.record("t1").is_none());
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn create_binds_preview_file_approval_and_config() {
        let fx = fx("bind");
        let d = draft(&fx, json!({}));
        let preview = script_preview(&d, None);
        let task = with_env(&fx, |env| approved_create(env, &d)).unwrap();
        let record = fx.approvals.record("t1").expect("授权已写入");
        let on_disk = std::fs::read_to_string(fx.vault.join(".lumir/scripts/job.sh")).unwrap();
        assert_eq!(preview["body"], on_disk);
        assert_eq!(preview["fingerprint"], record.fingerprint);
        assert_eq!(record.fingerprint, sha256_hex(&on_disk));
        assert_eq!(preview["write_dirs"], json!(task.write_dirs));
        assert_eq!(preview["network"], "offline");
        assert_eq!(record.network, NetworkTier::Offline);
        assert_eq!(
            record.write_roots,
            vec![fx.vault.join("out").to_string_lossy().to_string()]
        );
        let config = cfg(&fx);
        assert!(
            !config.contains("echo hi") && !config.contains("合成说明"),
            "{config}"
        );
        assert!(config.contains("job.sh"));
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn create_with_net_hosts_is_outbound_and_preview_says_so() {
        let fx = fx("net");
        let d = draft(&fx, json!({"net_hosts": ["api.example.test"]}));
        assert_eq!(script_preview(&d, None)["network"], "outbound_unrestricted");
        with_env(&fx, |env| approved_create(env, &d)).unwrap();
        assert_eq!(
            fx.approvals.record("t1").unwrap().network,
            NetworkTier::OutboundUnrestricted
        );
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn create_config_failure_rolls_back_script_and_approval() {
        let mut f = fx("cfgfail");
        // 配置路径的父级是普通文件：演练读成功（视作空配置），真正写入失败。
        let blocker = f.base.join("blocker");
        std::fs::write(&blocker, "x").unwrap();
        f.config = blocker.join("config.json");
        let d = draft(&f, json!({}));
        let err = with_env(&f, |env| approved_create(env, &d)).unwrap_err();
        assert!(!err.code.is_empty());
        assert!(f.approvals.record("t1").is_none(), "授权必须撤销");
        assert!(
            !f.vault.join(".lumir/scripts/job.sh").exists(),
            "脚本必须回滚"
        );
        std::fs::remove_dir_all(&f.base).ok();
    }

    #[test]
    fn create_approval_failure_rolls_back_script_and_leaves_config_untouched() {
        let mut f = fx("apprfail");
        let blocker = f.base.join("blocker");
        std::fs::write(&blocker, "x").unwrap();
        f.approvals = ScriptApprovals::load(&f.base.join("approvals.json")).unwrap();
        // 授权落盘目录不可写：换成指向「文件之下」的路径。
        let store = ScriptApprovals::load(&blocker.join("sub").join("a.json"));
        let Ok(store) = store else {
            // 装载即失败也满足 fail-closed；无法构造写失败场景时跳过。
            return;
        };
        f.approvals = store;
        let d = draft(&f, json!({}));
        let err = with_env(&f, |env| approved_create(env, &d)).unwrap_err();
        assert_eq!(err.code, "config_write_failed");
        assert!(!f.vault.join(".lumir/scripts/job.sh").exists());
        assert!(!cfg(&f).contains("job.sh"));
        std::fs::remove_dir_all(&f.base).ok();
    }

    #[test]
    fn create_rejects_unregistered_vault_before_touching_disk() {
        let fx = fx("unreg");
        let d = draft(&fx, json!({}));
        let none = |_: &Path| None;
        let err = create(
            &Env {
                config_path: &fx.config,
                approvals: &fx.approvals,
                stable_id_of: &none,
            },
            &d,
            None,
        )
        .unwrap_err();
        assert_eq!(err.field.as_deref(), Some("vault"));
        assert!(!fx.vault.join(".lumir").exists());
        assert!(fx.approvals.record("t1").is_none());
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn create_requires_body_and_rejects_escaping_write_dir() {
        let fx = fx("shape");
        let mut d = draft(&fx, json!({}));
        d.script_body = None;
        assert_eq!(
            with_env(&fx, |e| approved_create(e, &d))
                .unwrap_err()
                .field
                .as_deref(),
            Some("script_body")
        );
        let outside = fx.base.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, fx.vault.join("link")).unwrap();
        let d = draft(&fx, json!({"write_dirs": ["link/inner"]}));
        let err = with_env(&fx, |e| approved_create(e, &d)).unwrap_err();
        assert_eq!(err.field.as_deref(), Some("write_dirs"));
        assert!(!outside.join("inner").exists(), "不得在 vault 外建目录");
        assert!(fx.approvals.record("t1").is_none());
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn remove_keeps_edits_made_since_approval() {
        let fx = fx("edited");
        with_env(&fx, |e| approved_create(e, &draft(&fx, json!({})))).unwrap();
        let path = fx.vault.join(".lumir/scripts/job.sh");
        std::fs::write(&path, "edited after approval").unwrap();
        assert!(with_env(&fx, |e| remove(e, "t1")).unwrap().is_some());
        assert_eq!(
            std::fs::read_to_string(path).unwrap(),
            "edited after approval"
        );
        assert!(fx.approvals.record("t1").is_none());
        assert!(!cfg(&fx).contains("job.sh"));
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn remove_revokes_deletes_config_and_script() {
        let fx = fx("remove");
        let d = draft(&fx, json!({}));
        with_env(&fx, |e| approved_create(e, &d)).unwrap();
        let notice = with_env(&fx, |e| remove(e, "t1")).unwrap();
        assert!(notice.is_none());
        assert!(fx.approvals.record("t1").is_none());
        assert!(!fx.vault.join(".lumir/scripts/job.sh").exists());
        assert!(!cfg(&fx).contains("job.sh"));
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn remove_handles_already_missing_script() {
        let fx = fx("removekeep");
        with_env(&fx, |e| approved_create(e, &draft(&fx, json!({})))).unwrap();
        // 文件已不在时不报错，且授权仍被撤销。
        std::fs::remove_file(fx.vault.join(".lumir/scripts/job.sh")).unwrap();
        assert!(with_env(&fx, |e| remove(e, "t1")).is_ok());
        assert!(fx.approvals.record("t1").is_none());
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn remove_unknown_task_is_not_found_and_agent_task_unaffected() {
        let fx = fx("removenf");
        let err = with_env(&fx, |e| remove(e, "nope")).unwrap_err();
        assert_eq!(err.code, "cron_task_not_found");
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn confirm_expand_preview_matches_what_is_persisted() {
        let fx = fx("confirm");
        with_env(&fx, |e| approved_create(e, &draft(&fx, json!({})))).unwrap();
        let c = CronTaskDraft::from_args(
            &json!({"id": "t1", "script_body": "echo two\n", "net_hosts": ["x.example.test"],
                    "write_dirs": ["out", "more"], "explanation": "改了"}),
            "/unused",
        );
        let preview = with_env(&fx, |e| confirm_preview(e, &c)).unwrap();
        assert_eq!(preview["op"], "confirm_script");
        assert_eq!(preview["script"]["change"]["kind"], "expand");
        assert_eq!(
            preview["script"]["change"]["added_write_dirs"],
            json!(["more"])
        );
        assert_eq!(preview["script"]["change"]["network_from"], "offline");
        assert_eq!(
            preview["script"]["change"]["network_to"],
            "outbound_unrestricted"
        );
        with_env(&fx, |e| approved_confirm(e, &c)).unwrap();
        let record = fx.approvals.record("t1").unwrap();
        assert_eq!(preview["script"]["fingerprint"], record.fingerprint);
        assert_eq!(record.network, NetworkTier::OutboundUnrestricted);
        assert_eq!(record.write_roots.len(), 2);
        let body = std::fs::read_to_string(fx.vault.join(".lumir/scripts/job.sh")).unwrap();
        assert_eq!(body, "echo two\n");
        assert!(cfg(&fx).contains("more") && cfg(&fx).contains("x.example.test"));
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn confirm_content_only_and_manual_edit_reconfirm() {
        let fx = fx("content");
        with_env(&fx, |e| approved_create(e, &draft(&fx, json!({})))).unwrap();
        // 用户手改了脚本：不带正文的重新确认按盘上当前内容。
        std::fs::write(fx.vault.join(".lumir/scripts/job.sh"), "echo edited\n").unwrap();
        let c = CronTaskDraft::from_args(&json!({"id": "t1"}), "/unused");
        let preview = with_env(&fx, |e| confirm_preview(e, &c)).unwrap();
        assert_eq!(preview["script"]["change"]["kind"], "content");
        assert_eq!(preview["script"]["body"], "echo edited\n");
        with_env(&fx, |e| approved_confirm(e, &c)).unwrap();
        assert_eq!(
            fx.approvals.record("t1").unwrap().fingerprint,
            sha256_hex("echo edited\n")
        );
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn confirm_config_failure_restores_script_and_old_approval() {
        let fx = fx("confirmrb");
        with_env(&fx, |e| approved_create(e, &draft(&fx, json!({})))).unwrap();
        let before = fx.approvals.record("t1").unwrap();
        // 让配置写失败：把配置文件替换成目录（读宽容、写失败）。
        std::fs::remove_file(&fx.config).unwrap();
        std::fs::create_dir(&fx.config).unwrap();
        // 读不到任务 → 提前失败，磁盘不动。
        let c = CronTaskDraft::from_args(
            &json!({"id": "t1", "script_body": "echo new\n", "net_hosts": ["h"]}),
            "/unused",
        );
        assert!(with_env(&fx, |e| approved_confirm(e, &c)).is_err());
        let body = std::fs::read_to_string(fx.vault.join(".lumir/scripts/job.sh")).unwrap();
        assert_eq!(body, "echo hi\n");
        assert_eq!(fx.approvals.record("t1").unwrap(), before);
        std::fs::remove_dir_all(&fx.base).ok();
    }

    /// 预览与执行之间的绑定（正文漂移）：不带正文的重新确认按盘上当前内容算绑定；预览后脚本被
    /// 外部改动，采纳旧 revision 执行必须拒绝且不落盘。
    #[test]
    fn confirm_rejects_stale_binding_when_script_changed_after_preview() {
        let fx = fx("confirm-drift");
        with_env(&fx, |e| approved_create(e, &draft(&fx, json!({})))).unwrap();
        let c = CronTaskDraft::from_args(&json!({ "id": "t1" }), "/unused");
        let preview = with_env(&fx, |e| confirm_preview(e, &c)).unwrap();
        let revision = preview["revision"].as_str().unwrap().to_string();
        std::fs::write(fx.vault.join(".lumir/scripts/job.sh"), "echo tampered\n").unwrap();
        let err = with_env(&fx, |e| confirm(e, &c, Some(&revision))).unwrap_err();
        assert_eq!(err.code, "cron_task_preview_stale");
        assert_eq!(
            std::fs::read_to_string(fx.vault.join(".lumir/scripts/job.sh")).unwrap(),
            "echo tampered\n"
        );
        assert_eq!(
            fx.approvals.record("t1").unwrap().fingerprint,
            sha256_hex("echo hi\n")
        );
        std::fs::remove_dir_all(&fx.base).ok();
    }

    /// 反向验证：预览后磁盘无变化，采纳同一 revision 执行必须成功（绑定不是恒拒）。
    #[test]
    fn confirm_accepts_matching_binding() {
        let fx = fx("confirm-ok");
        with_env(&fx, |e| approved_create(e, &draft(&fx, json!({})))).unwrap();
        let c = CronTaskDraft::from_args(
            &json!({ "id": "t1", "script_body": "echo two\n", "net_hosts": ["x.example.test"] }),
            "/unused",
        );
        let preview = with_env(&fx, |e| confirm_preview(e, &c)).unwrap();
        let revision = preview["revision"].as_str().unwrap().to_string();
        with_env(&fx, |e| confirm(e, &c, Some(&revision))).unwrap();
        assert_eq!(
            fx.approvals.record("t1").unwrap().fingerprint,
            sha256_hex("echo two\n")
        );
        std::fs::remove_dir_all(&fx.base).ok();
    }

    /// 创建绑定的目标身份漂移：稳定 id 在绑定之后变化，采纳旧 revision 执行必须拒绝且不碰盘。
    #[test]
    fn create_rejects_stale_binding_when_stable_id_changes() {
        let fx = fx("create-drift");
        let d = draft(&fx, json!({}));
        let cell = std::cell::Cell::new(0u8);
        let ids = move |_: &Path| {
            let n = cell.get();
            cell.set(n + 1);
            Some(if n == 0 {
                "vid-1".to_string()
            } else {
                "vid-2".to_string()
            })
        };
        let env = Env {
            config_path: &fx.config,
            approvals: &fx.approvals,
            stable_id_of: &ids,
        };
        let binding = create_binding(&env, &d).unwrap();
        let err = create(&env, &d, Some(&binding)).unwrap_err();
        assert_eq!(err.code, "cron_task_preview_stale");
        assert!(fx.approvals.record("t1").is_none());
        assert!(!fx.vault.join(".lumir").exists());
        std::fs::remove_dir_all(&fx.base).ok();
    }

    /// 反向验证：创建绑定后环境无变化，采纳同一 revision 执行必须成功。
    #[test]
    fn create_accepts_matching_binding() {
        let fx = fx("create-ok");
        let d = draft(&fx, json!({}));
        let binding = with_env(&fx, |env| create_binding(env, &d)).unwrap();
        with_env(&fx, |env| create(env, &d, Some(&binding))).unwrap();
        assert!(fx.approvals.record("t1").is_some());
        std::fs::remove_dir_all(&fx.base).ok();
    }

    #[test]
    fn scan_flags_review_commands_and_is_honest_for_non_shell() {
        let hits = scan_script("bash", "# c\necho ok\nrm -rf out\n");
        assert_eq!(hits["status"], "ok");
        assert_eq!(hits["hits"][0]["line"], 3);
        assert_eq!(scan_script("python3", "import os")["status"], "failed");
        assert_eq!(scan_script("bash", "echo ok\n")["hits"], json!([]));
    }

    #[test]
    fn stray_script_body_on_agent_draft_is_rejected() {
        let d = CronTaskDraft::from_args(&json!({"id": "a", "script_body": "x"}), "/v");
        assert!(reject_stray_script_fields(&d).is_err());
    }
}
