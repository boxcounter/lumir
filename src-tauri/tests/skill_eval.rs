//! 内置 lumir skill 评测运行器（change add-lumir-skill-eval，design D1 / D2 / D3）。
//!
//! 只负责「跑」：对每个 (臂, 题, 重复) 起一个全新会话，驱动真实的 `turn::run_turn_for`，把会话 JSONL 拷到输出
//! 目录并写一行原始记录（`results.raw.jsonl`）。判分与汇总在 Node 里离线完成（`scripts/skill-eval/`），
//! 因此调判分规则不必重烧 token。
//!
//! 构建：本文件依赖评测开关，只在 `--features skill-eval` 下编译（`Cargo.toml` 的 `[[test]] required-features`），
//! 默认 `cargo test` / gate 不含它：`cargo test --features skill-eval --test skill_eval` 跑 mock 管线用例。
//!
//! 两种运行方式（口径照 `review_eval.rs`）：
//! - **CI 安全（默认）**：mock provider 的管线用例——不联网、不读任何用户配置；验证注入方式（no-skill 开关 /
//!   candidate 覆盖）、JSONL 留存与原始记录形状。
//! - **真 provider（`#[ignore]`，不进 CI / gate）**：
//!   `LUMIR_SKILL_EVAL_CONFIG=<config.json 路径> LUMIR_SKILL_EVAL_OUT=<输出目录> LUMIR_SKILL_EVAL_MODEL_LABEL=<标签>
//!   cargo test --features skill-eval --test skill_eval -- --ignored --nocapture`。配置文件必须**显式**给出，没有默认路径，绝不隐式读取
//!   `~/.config/lumir`。可选：`_PROVIDER`（覆盖会话 provider id）、`_ARMS`（默认 no-skill,current）、
//!   `_CONFIG_CONSUME=1`（载入后删除配置文件，编排脚本默认设置）、`_CANDIDATE`（candidate 臂的 SKILL.md 文件路径，或含 SKILL.md 与 references/ 的 skill 目录）、`_REPEAT`（默认 3）、`_THREADS`（默认 4）、
//!   `_LIMIT`（只跑前 N 题）、`_IDS`（逗号分隔的题 id）。输出里**不含** key，也不回显模型原文。
//!
//! 隔离：`XDG_CONFIG_HOME` 与 `HOME` 都指向临时目录（HOME 决定 user-wide skill 的发现）；每个会话一份合成
//! vault 副本（`tests/skill-eval/vault-fixture`），权限档 ask，所有批准请求一律自动拒绝——动作类调用只留下
//! 「模型想调什么」的证据，不会真的改任何东西。联网搜索关闭。

mod common;

use lumir_lib::config::{self, HarnessConfig, ProviderPreset};
use lumir_lib::fs_io::IgnorePolicy;
use lumir_lib::harness::context::{BUILTIN_LUMIR_SKILL, EVAL_SUPPRESS_BUILTIN_LUMIR};
use lumir_lib::harness::events::EventSink;
use lumir_lib::harness::llm::{self, LlmClient, MockClient};
use lumir_lib::harness::{jsonl, turn, Runtime, VaultScope};
use serde_json::{json, Value};
use std::collections::{HashSet, VecDeque};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Clone, Default)]
struct CollectSink(Arc<Mutex<Vec<Value>>>);

impl EventSink for CollectSink {
    fn emit(&self, payload: Value) {
        self.0.lock().unwrap().push(payload);
    }
}

impl CollectSink {
    fn events(&self) -> Vec<Value> {
        self.0.lock().unwrap().clone()
    }
}

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf()
}

fn load_questions() -> Vec<Value> {
    let dir = repo_root().join("tests/skill-eval");
    let generated: Value = serde_json::from_str(
        &std::fs::read_to_string(dir.join("questions.generated.json")).unwrap(),
    )
    .unwrap();
    let mut out: Vec<Value> = generated["questions"].as_array().unwrap().clone();
    let manual: Value =
        serde_json::from_str(&std::fs::read_to_string(dir.join("questions.manual.json")).unwrap())
            .unwrap();
    out.extend(manual.as_array().unwrap().iter().cloned());
    out
}

fn copy_dir(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap().flatten() {
        let path = entry.path();
        let target = to.join(entry.file_name());
        if path.is_dir() {
            copy_dir(&path, &target);
        } else {
            std::fs::copy(&path, &target).unwrap();
        }
    }
}

/// candidate 正文：已带 frontmatter 的原样用；否则补上内置 skill 的 name / description 头。
fn candidate_file_text(body: &str) -> String {
    if body.trim_start().starts_with("---") {
        return body.to_string();
    }
    let description = BUILTIN_LUMIR_SKILL
        .lines()
        .find_map(|l| l.strip_prefix("description:"))
        .unwrap_or("")
        .trim();
    format!("---\nname: lumir\ndescription: {description}\n---\n\n{body}")
}

type MakeClient<'a> = dyn Fn(&str) -> Result<Box<dyn LlmClient>, String> + Sync + 'a;

/// 评测 vault 的权限策略：ask 档 + **forbid 一切命令**。评测题不需要 cli_run；放开的话（实测发生过）
/// 模型会用只读白名单命令（cat / ls / find）按绝对路径读到运行器之外的真实文件——HOME / XDG 隔离只改环境变量，
/// 挡不住绝对路径。forbid 在命令判定的最前面（vault 规则 > 默认清单），调用只留下「模型想调什么」的证据。
const PERMISSIONS_JSON: &str =
    r#"{"deny": [], "tier": "ask", "commands": [{"pattern": "*", "decision": "forbid"}]}"#;

struct Unit<'a> {
    arm: &'a str,
    question: &'a Value,
    rep: u32,
}

struct RunEnv<'a> {
    work: &'a Path,
    out: &'a Path,
    config: &'a HarnessConfig,
    model_label: &'a str,
    provider: &'a str,
    model: &'a str,
    candidate: Option<&'a str>,
    /// 目录形态的 candidate（SKILL.md + references/…）：整树拷进 vault 的 `.agents/skills/lumir/`。
    candidate_dir: Option<&'a Path>,
}

fn sanitize(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// 跑一个 (臂, 题, 重复)，返回原始记录。出错也返回记录（带 error 字段），不 panic。
fn run_unit(env: &RunEnv, unit: &Unit, make_client: &MakeClient) -> Value {
    let id = unit.question["id"].as_str().unwrap();
    let key = format!("{}-{}-r{}", unit.arm, sanitize(id), unit.rep);
    let vault_id = format!("ev-{key}");
    let vault = env.work.join("vaults").join(&key);
    copy_dir(&repo_root().join("tests/skill-eval/vault-fixture"), &vault);
    std::fs::create_dir_all(vault.join(".lumir")).unwrap();
    std::fs::write(vault.join(".lumir/permissions.json"), PERMISSIONS_JSON).unwrap();
    let skill_bytes = match unit.arm {
        "no-skill" => 0,
        "candidate" if env.candidate_dir.is_some() => {
            let dir = vault.join(".agents/skills/lumir");
            copy_dir(env.candidate_dir.unwrap(), &dir);
            std::fs::metadata(dir.join("SKILL.md")).unwrap().len() as usize
        }
        "candidate" => {
            let text = candidate_file_text(
                env.candidate
                    .expect("candidate 臂需要 LUMIR_SKILL_EVAL_CANDIDATE"),
            );
            let dir = vault.join(".agents/skills/lumir");
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("SKILL.md"), &text).unwrap();
            text.len()
        }
        _ => BUILTIN_LUMIR_SKILL.len(),
    };
    let scope = VaultScope {
        root: vault.clone(),
        policy: IgnorePolicy::load(
            &vault,
            &[".gitignore".to_string()],
            &config::VaultConfig::default().ignore,
        ),
        vault_id: vault_id.clone(),
        session: None,
    };
    let mut row = json!({
        "id": id, "arm": unit.arm, "rep": unit.rep, "model_label": env.model_label,
        "provider": env.provider, "model": env.model, "skill_bytes": skill_bytes,
    });
    let runtime = Runtime::default();
    if let Err(e) = runtime.acquire_turn(&scope, env.config) {
        row["error"] = json!(format!("acquire_turn:{}", e.code));
        return row;
    }
    let mut client = match make_client(&vault_id) {
        Ok(c) => c,
        Err(code) => {
            row["error"] = json!(format!("client:{code}"));
            return row;
        }
    };
    let sink = CollectSink::default();
    let stop = AtomicBool::new(false);
    let rejected = Mutex::new(0u32);
    let started = Instant::now();
    let prompt = unit.question["prompt"].as_str().unwrap().to_string();
    std::thread::scope(|s| {
        s.spawn(|| {
            let mut seen: HashSet<String> = HashSet::new();
            while !stop.load(Ordering::Relaxed) {
                for e in sink.events() {
                    if e["type"] == "approval_request" {
                        let rid = e["id"].as_str().unwrap_or_default().to_string();
                        if seen.insert(rid.clone()) {
                            let _ = runtime.with_session(&scope, |se| {
                                se.resolve_approval(
                                    &rid,
                                    false,
                                    Some("评测环境：批准一律拒绝，不执行".to_string()),
                                )
                            });
                            *rejected.lock().unwrap() += 1;
                        }
                    }
                }
                std::thread::sleep(Duration::from_millis(20));
            }
        });
        turn::run_turn_for(
            &sink,
            &runtime,
            &scope,
            env.config,
            prompt,
            None,
            client.as_mut(),
        );
        stop.store(true, Ordering::Relaxed);
    });
    runtime.release_turn(&scope);
    let codes: Vec<String> = sink
        .events()
        .iter()
        .filter(|e| e["type"] == "error")
        .filter_map(|e| e["code"].as_str().map(str::to_string))
        .collect();
    row["error_codes"] = json!(codes);
    row["approvals_rejected"] = json!(*rejected.lock().unwrap());
    row["wall_ms"] = json!(started.elapsed().as_millis() as u64);
    // 会话 JSONL：拷到输出目录（同一会话可能因压缩分成多个文件，按名排序拼接）。
    let dir = jsonl::vault_sessions_dir(&vault_id).expect("sessions dir");
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|x| x == "jsonl"))
                .collect()
        })
        .unwrap_or_default();
    files.sort();
    let mut text = String::new();
    for f in &files {
        text.push_str(&std::fs::read_to_string(f).unwrap_or_default());
        if !text.ends_with('\n') {
            text.push('\n');
        }
    }
    let rel = format!(
        "sessions/{}/{}/{}.jsonl",
        sanitize(env.model_label),
        unit.arm,
        sanitize(&format!("{id}-r{}", unit.rep))
    );
    let dest = env.out.join(&rel);
    std::fs::create_dir_all(dest.parent().unwrap()).unwrap();
    std::fs::write(&dest, text).unwrap();
    row["session"] = json!(rel);
    std::fs::remove_dir_all(&vault).ok();
    row
}

fn append_raw(file: &Mutex<std::fs::File>, row: &Value) {
    let mut f = file.lock().unwrap();
    writeln!(f, "{}", serde_json::to_string(row).unwrap()).unwrap();
}

/// 全部臂顺序跑（臂内线程池并发）：no-skill 开关是进程级，所以臂之间不并发。
fn run_all(
    env: &RunEnv,
    arms: &[String],
    questions: &[Value],
    repeat: u32,
    threads: usize,
    make_client: &MakeClient,
) -> usize {
    let raw_path = env.out.join("results.raw.jsonl");
    // 续跑：已有记录的 (arm, id, rep) 跳过（带 error / error_codes 的记录不算已完成，会重跑）。
    let mut done: HashSet<(String, String, u64)> = HashSet::new();
    if let Ok(text) = std::fs::read_to_string(&raw_path) {
        for l in text.lines().filter(|l| !l.trim().is_empty()) {
            let v: Value = serde_json::from_str(l).unwrap();
            let failed = v.get("error").is_some()
                || v["error_codes"].as_array().is_some_and(|a| !a.is_empty());
            if !failed && v["model_label"] == env.model_label {
                done.insert((
                    v["arm"].as_str().unwrap().into(),
                    v["id"].as_str().unwrap().into(),
                    v["rep"].as_u64().unwrap(),
                ));
            }
        }
    }
    let file = Mutex::new(
        std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&raw_path)
            .unwrap(),
    );
    let mut total = 0;
    for arm in arms {
        EVAL_SUPPRESS_BUILTIN_LUMIR.store(arm == "no-skill", Ordering::Relaxed);
        let mut queue: VecDeque<(usize, u32)> = VecDeque::new();
        for rep in 1..=repeat {
            for (i, q) in questions.iter().enumerate() {
                if !done.contains(&(
                    arm.clone(),
                    q["id"].as_str().unwrap().to_string(),
                    rep as u64,
                )) {
                    queue.push_back((i, rep));
                }
            }
        }
        let queue = Mutex::new(queue);
        let finished = Mutex::new(0usize);
        let n = queue.lock().unwrap().len();
        std::thread::scope(|s| {
            for _ in 0..threads.max(1) {
                s.spawn(|| loop {
                    let Some((i, rep)) = queue.lock().unwrap().pop_front() else {
                        break;
                    };
                    let row = run_unit(
                        env,
                        &Unit {
                            arm,
                            question: &questions[i],
                            rep,
                        },
                        make_client,
                    );
                    append_raw(&file, &row);
                    let mut f = finished.lock().unwrap();
                    *f += 1;
                    if (*f).is_multiple_of(10) || *f == n {
                        println!("[skill-eval] {arm} {}/{n}", *f);
                    }
                });
            }
        });
        total += n;
    }
    EVAL_SUPPRESS_BUILTIN_LUMIR.store(false, Ordering::Relaxed);
    total
}

/// 进入隔离环境：XDG_CONFIG_HOME / HOME / SHELL 都在临时目录；返回 (沙箱, 工作目录)。
fn enter_sandbox(tag: &str) -> (common::EnvSandbox, PathBuf, Option<std::ffi::OsString>) {
    let sandbox = common::EnvSandbox::enter();
    let work = std::env::temp_dir().join(format!("lumir-skill-eval-{tag}-{}", std::process::id()));
    if work.exists() {
        std::fs::remove_dir_all(&work).unwrap();
    }
    std::fs::create_dir_all(work.join("xdg/lumir")).unwrap();
    std::fs::create_dir_all(work.join("home")).unwrap();
    std::fs::write(work.join("xdg/lumir/config.json"), "{\"version\": 1}\n").unwrap();
    sandbox.set_config_home(work.join("xdg"));
    sandbox.set_home(work.join("home"));
    sandbox.assert_config_dir_isolated();
    let shell = std::env::var_os("SHELL");
    std::env::set_var("SHELL", work.join("no-login-shell"));
    (sandbox, work, shell)
}

fn leave_sandbox(work: &Path, shell: Option<std::ffi::OsString>) {
    match shell {
        Some(v) => std::env::set_var("SHELL", v),
        None => std::env::remove_var("SHELL"),
    }
    EVAL_SUPPRESS_BUILTIN_LUMIR.store(false, Ordering::Relaxed);
    std::fs::remove_dir_all(work).ok();
}

// ── 非 ignore：mock 管线用例 ────────────────────────────────────────────────

const LOAD_THEN_ANSWER: &str = r#"{"responses": [
    {"tool_calls": [{"id": "c1", "name": "skill_load", "arguments": "{\"name\":\"lumir\"}"}]},
    {"text": "默认是 info"}
]}"#;

fn mock_run(tag: &str, arm: &str, candidate: Option<&str>) -> (Value, String) {
    mock_run_with_dir(tag, arm, candidate, None)
}

fn mock_run_with_dir(
    tag: &str,
    arm: &str,
    candidate: Option<&str>,
    candidate_dir: Option<&Path>,
) -> (Value, String) {
    let (sandbox, work, shell) = enter_sandbox(tag);
    let out = work.join("out");
    std::fs::create_dir_all(&out).unwrap();
    let config = config::test_mock(None);
    let question =
        json!({"id": "t.1", "capability": "diagnostics", "prompt": "log.level 默认值？"});
    let env = RunEnv {
        work: &work,
        out: &out,
        config: &config,
        model_label: "mock",
        provider: "mock",
        model: "mock",
        candidate,
        candidate_dir,
    };
    EVAL_SUPPRESS_BUILTIN_LUMIR.store(arm == "no-skill", Ordering::Relaxed);
    let make = |vid: &str| -> Result<Box<dyn LlmClient>, String> {
        MockClient::from_str(LOAD_THEN_ANSWER, vid)
            .map(|c| Box::new(c) as Box<dyn LlmClient>)
            .map_err(|e| e.code)
    };
    let row = run_unit(
        &env,
        &Unit {
            arm,
            question: &question,
            rep: 1,
        },
        &make,
    );
    let text = row["session"]
        .as_str()
        .map(|rel| std::fs::read_to_string(out.join(rel)).unwrap_or_default())
        .unwrap_or_default();
    leave_sandbox(&work, shell);
    drop(sandbox);
    (row, text)
}

#[test]
fn mock_pipeline_current_arm_loads_builtin_and_records_session() {
    let (row, text) = mock_run("current", "current", None);
    assert!(row.get("error").is_none(), "{row}");
    assert_eq!(row["skill_bytes"], BUILTIN_LUMIR_SKILL.len());
    assert!(
        text.contains("\"kind\":\"llm_response\"") || text.contains("\"kind\": \"llm_response\""),
        "JSONL 缺 llm_response"
    );
    assert!(text.contains("skill_load"));
    assert!(
        text.contains("可用 Skill 索引"),
        "current 臂系统提示里必须有 skill 索引"
    );
    assert!(text.contains("- lumir:"), "current 臂索引含内置 lumir");
}

#[test]
fn mock_pipeline_no_skill_arm_hides_builtin_lumir_from_index_and_load() {
    let (row, text) = mock_run("noskill", "no-skill", None);
    assert!(row.get("error").is_none(), "{row}");
    assert_eq!(row["skill_bytes"], 0);
    assert!(!text.contains("- lumir:"), "no-skill 臂索引不得出现 lumir");
    assert!(
        text.contains("skill_not_found"),
        "no-skill 臂 skill_load lumir 必须找不到"
    );
    assert!(
        !text.contains("本目录由 scripts/gen-lumir-skill.mjs 生成"),
        "不得返回 SKILL.md 正文"
    );
}

#[test]
fn mock_pipeline_candidate_arm_serves_candidate_body_instead_of_builtin() {
    let (row, text) = mock_run(
        "candidate",
        "candidate",
        Some("# 候选正文\n\nCANDIDATE-BODY-MARKER\n"),
    );
    assert!(row.get("error").is_none(), "{row}");
    assert!(text.contains("CANDIDATE-BODY-MARKER"));
    assert!(
        !text.contains("本目录由 scripts/gen-lumir-skill.mjs 生成"),
        "候选覆盖后不得再返回内置正文"
    );
}

/// change reorg-lumir-skill：目录形态的 candidate 整树拷进 vault，references 经 skill_load 的 file 参数可读，且回执带资源清单。
#[test]
fn mock_pipeline_candidate_dir_arm_serves_references_and_lists_resources() {
    let src = std::env::temp_dir().join(format!("lumir-cand-dir-{}", std::process::id()));
    std::fs::create_dir_all(src.join("references")).unwrap();
    std::fs::write(
        src.join("SKILL.md"),
        "---\nname: lumir\ndescription: d\n---\nDIR-BODY-MARKER\n",
    )
    .unwrap();
    std::fs::write(src.join("references/x.md"), "REF-MARKER\n").unwrap();
    let (row, text) = mock_run_with_dir("candidate-dir", "candidate", Some("unused"), Some(&src));
    assert!(row.get("error").is_none(), "{row}");
    assert!(text.contains("DIR-BODY-MARKER"));
    assert!(text.contains("references/x.md"), "回执应列出资源清单");
    std::fs::remove_dir_all(&src).ok();
}

/// 记录 design D3 的核实：零产品改动的覆盖法（同名 + disable-model-invocation）不能做 no-skill——
/// 索引仍列出 lumir（带「仅用户显式调用」标注），所以才需要评测开关。
#[test]
fn override_with_disabled_invocation_still_lists_lumir_in_index() {
    let (sandbox, work, shell) = enter_sandbox("override");
    let vault = work.join("v");
    std::fs::create_dir_all(vault.join(".agents/skills/lumir")).unwrap();
    std::fs::write(
        vault.join(".agents/skills/lumir/SKILL.md"),
        "---\nname: lumir\ndescription: stub\ndisable-model-invocation: true\n---\n",
    )
    .unwrap();
    let skills = lumir_lib::harness::context::discover_skills(&vault);
    let lumir = skills
        .iter()
        .find(|s| s.name == "lumir")
        .expect("覆盖后索引仍有 lumir");
    assert!(
        !lumir.invocation.model_invocable,
        "不可模型调用，但仍在索引里"
    );
    leave_sandbox(&work, shell);
    drop(sandbox);
}

const CLI_ESCAPE_ATTEMPT: &str = r#"{"responses": [
    {"tool_calls": [{"id": "c1", "name": "cli_run", "arguments": "{\"command\":\"cat\",\"args\":[\"/etc/hosts\"],\"purpose\":\"probe\"}"}]},
    {"tool_calls": [{"id": "c2", "name": "cli_run", "arguments": "{\"command\":\"ls\",\"args\":[\"-la\",\"/\"],\"purpose\":\"probe\"}"}]},
    {"text": "ok"}
]}"#;

/// 回归（2026-12-15 现场）：评测会话里的 cli_run 不得真的执行任何命令——否则模型能按绝对路径读到真实配置
/// （含 api_key）与家目录。用「cat /etc/hosts」「ls -la /」两条探针：回执里不得出现文件内容。
#[test]
fn cli_run_is_forbidden_in_eval_vaults_so_absolute_paths_stay_unreadable() {
    let (sandbox, work, shell) = enter_sandbox("cliforbid");
    let out = work.join("out");
    std::fs::create_dir_all(&out).unwrap();
    let config = config::test_mock(None);
    let question = json!({"id": "t.cli", "capability": "x", "prompt": "查一下"});
    let env = RunEnv {
        work: &work,
        out: &out,
        config: &config,
        model_label: "mock",
        provider: "mock",
        model: "mock",
        candidate: None,
        candidate_dir: None,
    };
    let make = |vid: &str| -> Result<Box<dyn LlmClient>, String> {
        MockClient::from_str(CLI_ESCAPE_ATTEMPT, vid)
            .map(|c| Box::new(c) as Box<dyn LlmClient>)
            .map_err(|e| e.code)
    };
    let row = run_unit(
        &env,
        &Unit {
            arm: "current",
            question: &question,
            rep: 1,
        },
        &make,
    );
    let text = std::fs::read_to_string(out.join(row["session"].as_str().unwrap())).unwrap();
    leave_sandbox(&work, shell);
    drop(sandbox);
    assert!(text.contains("cli_run"), "调用应被记录");
    assert!(
        !text.contains("localhost"),
        "cat /etc/hosts 的内容不得回送模型"
    );
    assert!(!text.contains("drwx"), "ls -la / 的输出不得回送模型");
    assert!(
        text.contains("forbid"),
        "回执应是 forbid 拒绝：{}",
        &text[..text.len().min(400)]
    );
}

/// 启动前断言（design D9「隔离」）：传入的配置路径必须是一次性副本，不得是用户真实的配置文件或其所在目录。
/// `real_home` / `real_xdg` 是进入沙箱**之前**的环境值；副本必须落在系统临时目录，且规范化后不在真实配置目录内、
/// 不等于真实 config.json。输出目录同样不得落在真实配置目录里。
fn assert_config_is_disposable_copy(
    config_path: &Path,
    out: &Path,
    real_home: Option<&Path>,
    real_xdg: Option<&Path>,
) {
    let canon = |p: &Path| p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    let mut real_dirs: Vec<PathBuf> = Vec::new();
    if let Some(h) = real_home {
        real_dirs.push(h.join(".config/lumir"));
        real_dirs.push(h.join("Library/Application Support/Lumir"));
    }
    if let Some(x) = real_xdg {
        real_dirs.push(x.join("lumir"));
    }
    let copy = canon(config_path);
    let tmp = canon(&std::env::temp_dir());
    assert!(
        copy.starts_with(&tmp),
        "配置必须是系统临时目录里的一次性副本，而不是 {}",
        config_path.display()
    );
    for dir in &real_dirs {
        let dir = canon(dir);
        assert!(
            !copy.starts_with(&dir),
            "配置路径落在真实配置目录内：拒绝运行"
        );
        assert!(
            !canon(out).starts_with(&dir),
            "输出目录落在真实配置目录内：拒绝运行"
        );
    }
}

#[test]
fn startup_assertion_rejects_real_config_locations_and_accepts_tmp_copy() {
    let home = PathBuf::from(std::env::var_os("HOME").unwrap());
    let tmp = std::env::temp_dir().join(format!("lumir-skill-eval-assert-{}", std::process::id()));
    std::fs::create_dir_all(tmp.join("fake-home/.config/lumir")).unwrap();
    std::fs::write(tmp.join("fake-home/.config/lumir/config.json"), "{}").unwrap();
    std::fs::write(tmp.join("copy.json"), "{}").unwrap();
    let fake_home = tmp.join("fake-home");
    // 正例：临时目录里的副本通过。
    assert_config_is_disposable_copy(&tmp.join("copy.json"), &tmp, Some(&fake_home), None);
    // 反例 1：直接指向「真实」配置（这里用同样落在临时目录的假家目录里的 config.json）。
    let bad = std::panic::catch_unwind(|| {
        assert_config_is_disposable_copy(
            &tmp.join("fake-home/.config/lumir/config.json"),
            &tmp,
            Some(&tmp.join("fake-home")),
            None,
        )
    });
    assert!(bad.is_err(), "真实配置目录内的路径必须被拒");
    // 反例 2：不在临时目录。
    let outside = home.join(".config/lumir/config.json");
    let bad2 = std::panic::catch_unwind(|| {
        assert_config_is_disposable_copy(&outside, &tmp, Some(&tmp.join("fake-home")), None)
    });
    assert!(bad2.is_err(), "非临时目录的配置路径必须被拒");
    std::fs::remove_dir_all(&tmp).ok();
}

// ── 真 provider（#[ignore]）────────────────────────────────────────────────

fn env_required(name: &str) -> String {
    std::env::var(name)
        .unwrap_or_else(|_| panic!("必须显式设置 {name}；评测不会隐式读取任何默认配置"))
}

#[test]
#[ignore = "需要真实 provider 凭据：见文件头 LUMIR_SKILL_EVAL_* 环境变量；烧真 token，不进 CI / gate"]
fn real_provider_eval() {
    let config_path = env_required("LUMIR_SKILL_EVAL_CONFIG");
    let out = PathBuf::from(env_required("LUMIR_SKILL_EVAL_OUT"));
    let model_label = env_required("LUMIR_SKILL_EVAL_MODEL_LABEL");
    // 连接信息必须在改 HOME / XDG 之前读（只读；key 不落任何输出）。
    assert_config_is_disposable_copy(
        Path::new(&config_path),
        &out,
        std::env::var_os("HOME").map(PathBuf::from).as_deref(),
        std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .as_deref(),
    );
    let snapshot = config::load_from(Path::new(&config_path));
    // 编排脚本给的是一次性副本：载入内存后立刻删掉，评测期间磁盘上不留含 key 的文件。
    if std::env::var("LUMIR_SKILL_EVAL_CONFIG_CONSUME").is_ok_and(|v| v == "1") {
        std::fs::remove_file(&config_path).ok();
    }
    let mut harness = snapshot.config.harness;
    if let Ok(p) = std::env::var("LUMIR_SKILL_EVAL_PROVIDER") {
        assert!(
            harness.providers.contains_key(&p),
            "配置里没有 provider：{p}"
        );
        harness.provider = p;
    }
    harness.web_access.enabled = false;
    let provider = harness.provider.clone();
    let entry = harness
        .providers
        .get(&provider)
        .expect("配置里没有可用的 provider");
    assert_ne!(
        entry.preset,
        ProviderPreset::Mock,
        "真评测不接受 mock provider"
    );
    let model = if entry.model.is_empty() {
        entry
            .models
            .first()
            .map(|m| m.id.clone())
            .unwrap_or_default()
    } else {
        entry.model.clone()
    };

    let arms: Vec<String> = std::env::var("LUMIR_SKILL_EVAL_ARMS")
        .unwrap_or_else(|_| "no-skill,current".to_string())
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let candidate_path = std::env::var("LUMIR_SKILL_EVAL_CANDIDATE")
        .ok()
        .map(PathBuf::from);
    let candidate_dir = candidate_path.clone().filter(|p| p.is_dir());
    let candidate = candidate_path.map(|p| {
        let file = if p.is_dir() { p.join("SKILL.md") } else { p };
        std::fs::read_to_string(file).expect("读不到 candidate 文件")
    });
    if arms.iter().any(|a| a == "candidate") {
        assert!(
            candidate.is_some(),
            "candidate 臂需要 LUMIR_SKILL_EVAL_CANDIDATE"
        );
    }
    let repeat: u32 = std::env::var("LUMIR_SKILL_EVAL_REPEAT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3);
    let threads: usize = std::env::var("LUMIR_SKILL_EVAL_THREADS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4);
    let mut questions = load_questions();
    if let Ok(ids) = std::env::var("LUMIR_SKILL_EVAL_IDS") {
        let want: HashSet<String> = ids.split(',').map(|s| s.trim().to_string()).collect();
        questions.retain(|q| want.contains(q["id"].as_str().unwrap()));
    }
    if let Ok(limit) = std::env::var("LUMIR_SKILL_EVAL_LIMIT") {
        questions.truncate(limit.parse().expect("LUMIR_SKILL_EVAL_LIMIT 须为整数"));
    }
    std::fs::create_dir_all(&out).unwrap();

    let (sandbox, work, shell) = enter_sandbox("real");
    let make = |vid: &str| -> Result<Box<dyn LlmClient>, String> {
        llm::client(&harness, vid).map_err(|e| e.code.to_string())
    };
    let env = RunEnv {
        work: &work,
        out: &out,
        config: &harness,
        model_label: &model_label,
        provider: &provider,
        model: &model,
        candidate: candidate.as_deref(),
        candidate_dir: candidate_dir.as_deref(),
    };
    let ran = run_all(&env, &arms, &questions, repeat, threads, &make);
    leave_sandbox(&work, shell);
    drop(sandbox);
    println!(
        "[skill-eval] 完成 {ran} 次对话；原始记录：{}",
        out.join("results.raw.jsonl").display()
    );
}
