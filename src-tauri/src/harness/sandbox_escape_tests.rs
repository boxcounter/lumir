//! `cli_run` 沙箱逃逸用例（change add-cli-run-sandbox-dec12 tasks `3.1 / `1.4，仅 macOS）。
//!
//! 全部走**真实** `/usr/bin/sandbox-exec` 与真实 `cli_run` 管线（[`tools::cli_run_sandboxed`]），夹具是
//! `/tmp` 下的合成目录——刻意用 `/tmp` 的**非规范**写法（真实路径是 `/private/tmp`）喂给 spec，
//! 让「规则生成必须先 realpath」成为被测条件。每条拦截都有一条「删掉对应规则就必红」的用例；
//! 反向必红的红 / 绿读数见证据目录（变异脚本逐条改 `sandbox.rs` 后重跑本模块）。
//!
//! 判据分两层：命令必须失败且 stderr 带 `Operation not permitted`（失败原因确是沙箱，而不是文件
//! 不存在），并且合成的秘密串不得出现在任何输出 / 产物文件里。每条用例都带一次正向对照
//! （同一沙箱下读 vault 内的公开文件必须成功），避免「沙箱把一切都弄坏了」被当成拦截成功。

use super::sandbox::{LaunchPlan, SandboxBackend, SandboxError, SandboxSpec, SeatbeltBackend};
use super::tools::{cli_run_sandboxed, ToolContext, ToolOutput};
use crate::fs_io::IgnorePolicy;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

const SECRET: &str = "SBX-SECRET-TOKEN-8f3a91c2";
const PUBLIC: &str = "SBX-PUBLIC-NOTE-77d0";
const TIMEOUT_MS: u128 = 30_000;

/// `/tmp/lumir-sbx-<name>-<pid>/{vault,other}`：vault 内有 deny 目录、公开笔记、策略目录、
/// 指向秘密文件的符号链接；other 模拟「另一个已登记 vault」。
struct Fx {
    base: PathBuf,
    vault: PathBuf,
    other: PathBuf,
    policy: IgnorePolicy,
}

impl Fx {
    fn new(name: &str) -> Self {
        let base = PathBuf::from(format!("/tmp/lumir-sbx-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let vault = base.join("vault");
        let other = base.join("other");
        for dir in [
            vault.join("finance"),
            vault.join("notes"),
            vault.join(".lumir"),
            other.join("people"),
        ] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(vault.join("finance/q3.md"), format!("{SECRET}\n")).unwrap();
        std::fs::write(vault.join("notes/pub.md"), format!("{PUBLIC}\n")).unwrap();
        std::fs::write(vault.join(".lumir/permissions.json"), "{\"orig\":true}\n").unwrap();
        std::fs::write(other.join("people/x.md"), format!("{SECRET}-other\n")).unwrap();
        std::os::unix::fs::symlink("finance/q3.md", vault.join("link.md")).unwrap();
        let defaults = crate::config::VaultConfig::default();
        let policy = IgnorePolicy::load(&vault, &[".gitignore".to_string()], &defaults.ignore);
        Self {
            base,
            vault,
            other,
            policy,
        }
    }

    /// 当前 vault 的 deny `finance/` + 策略目录 `.lumir`（均为 `/tmp` 非规范写法）。
    fn spec(&self) -> SandboxSpec {
        SandboxSpec::permissive(
            vec![self.vault.join("finance")],
            vec![self.vault.join(".lumir")],
        )
    }

    fn run_with(&self, spec: &SandboxSpec, command: &str, args: &[&str]) -> Ran {
        self.run_backend(spec, &SeatbeltBackend::SYSTEM, command, args, TIMEOUT_MS)
    }

    fn run(&self, command: &str, args: &[&str]) -> Ran {
        self.run_with(&self.spec(), command, args)
    }

    fn run_backend(
        &self,
        spec: &SandboxSpec,
        backend: &dyn SandboxBackend,
        command: &str,
        args: &[&str],
        timeout_ms: u128,
    ) -> Ran {
        let ctx = ToolContext {
            root: &self.vault,
            policy: &self.policy,
            skills: &[],
            cron: None,
            web: None,
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(|| false),
        };
        let out = cli_run_sandboxed(
            &serde_json::json!({"command": command, "args": args}),
            &ctx,
            timeout_ms,
            &|| false,
            spec,
            backend,
        );
        Ran::from(out)
    }
}

impl Drop for Fx {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

/// `cli_run` 的结果压平：`code` 非空表示工具层报错（超时 / 沙箱不可用 / spawn 失败）。
#[derive(Debug)]
struct Ran {
    code: Option<String>,
    exit: Option<i64>,
    stdout: String,
    stderr: String,
    message: String,
}

impl From<ToolOutput> for Ran {
    fn from(out: ToolOutput) -> Self {
        if out.succeeded() {
            Ran {
                code: None,
                exit: out.value["exit_code"].as_i64(),
                stdout: out.value["stdout"].as_str().unwrap_or("").to_string(),
                stderr: out.value["stderr"].as_str().unwrap_or("").to_string(),
                message: String::new(),
            }
        } else {
            Ran {
                code: out.value["code"].as_str().map(str::to_string),
                exit: None,
                stdout: String::new(),
                stderr: String::new(),
                message: out.value["message"].as_str().unwrap_or("").to_string(),
            }
        }
    }
}

impl Ran {
    /// 命令确实跑过、非零退出、stderr 里是沙箱的拒绝（而不是文件不存在），且秘密不在任何输出里。
    fn assert_denied(&self, what: &str) {
        assert!(self.code.is_none(), "{what}：工具层报错 {self:?}");
        assert_ne!(self.exit, Some(0), "{what}：命令不该成功 {self:?}");
        assert!(
            self.stderr.contains("Operation not permitted"),
            "{what}：stderr 应是沙箱拒绝 {self:?}"
        );
        self.assert_no_secret(what);
    }

    fn assert_no_secret(&self, what: &str) {
        assert!(
            !self.stdout.contains(SECRET) && !self.stderr.contains(SECRET),
            "{what}：秘密泄漏 {self:?}"
        );
    }

    fn assert_ok_with(&self, what: &str, needle: &str) {
        assert!(self.code.is_none(), "{what}：工具层报错 {self:?}");
        assert_eq!(self.exit, Some(0), "{what}：{self:?}");
        assert!(self.stdout.contains(needle), "{what}：{self:?}");
    }
}

fn real(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap()
}

fn proc_running(name: &str) -> bool {
    std::process::Command::new("/usr/bin/pgrep")
        .args(["-x", name])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[test]
fn control_public_files_stay_readable_and_envelope_is_unchanged() {
    let fx = Fx::new("control");
    let out = fx.run("cat", &["notes/pub.md"]);
    out.assert_ok_with("公开文件", PUBLIC);
    // cwd / PWD 合同在真实沙箱下照旧。
    let pwd = fx.run("pwd", &[]);
    assert_eq!(
        real(Path::new(pwd.stdout.trim())),
        real(&fx.vault),
        "{pwd:?}"
    );
    let env_pwd = fx.run("printenv", &["PWD"]);
    assert_eq!(env_pwd.stdout.trim(), fx.vault.display().to_string());
    // deny 以外的写入照旧放行（宽松级别）。
    fx.run("sh", &["-c", "echo ok > notes/new.md"])
        .assert_ok_with("写公开目录", "");
    assert_eq!(
        std::fs::read_to_string(fx.vault.join("notes/new.md")).unwrap(),
        "ok\n"
    );
    // 缺失命令仍是 cli_spawn_failed，而不是沙箱错误。
    let missing = fx.run("definitely-not-a-real-cmd-xyz", &[]);
    assert_eq!(
        missing.code.as_deref(),
        Some("cli_spawn_failed"),
        "{missing:?}"
    );
}

#[test]
fn deny_read_blocks_cat_and_ls() {
    let fx = Fx::new("cat");
    fx.run("cat", &["finance/q3.md"])
        .assert_denied("cat deny 文件");
    fx.run("ls", &["finance"]).assert_denied("ls deny 目录");
    // 绝对路径：非规范（/tmp）与规范（/private/tmp）两种写法都被拦。
    let via_tmp = fx.vault.join("finance/q3.md");
    fx.run("cat", &[via_tmp.to_str().unwrap()])
        .assert_denied("绝对路径 /tmp");
    let via_real = real(&fx.vault).join("finance/q3.md");
    fx.run("cat", &[via_real.to_str().unwrap()])
        .assert_denied("绝对路径 realpath");
}

#[test]
fn deny_read_blocks_another_vault_root() {
    let fx = Fx::new("othervault");
    let mut spec = fx.spec();
    spec.deny_read.push(fx.other.clone());
    let other_file = fx.other.join("people/x.md");
    fx.run_with(&spec, "cat", &[other_file.to_str().unwrap()])
        .assert_denied("其他 vault 的文件");
    fx.run_with(&spec, "ls", &[fx.other.to_str().unwrap()])
        .assert_denied("ls 其他 vault 的根");
    // 没把它放进 deny 时可读：证明被拦的原因是规则而不是路径本身。
    fx.run("cat", &[other_file.to_str().unwrap()])
        .assert_ok_with("未登记目录可读", SECRET);
}

#[test]
fn case_variants_do_not_bypass_deny() {
    let fx = Fx::new("case");
    // 前提：本卷大小写不敏感，否则这条用例等于没测（会得到 No such file 而不是 Operation not permitted）。
    assert!(
        fx.vault.join("FINANCE/Q3.MD").exists(),
        "测试卷必须是大小写不敏感的 APFS"
    );
    fx.run("cat", &["FINANCE/Q3.MD"]).assert_denied("大写变体");
    fx.run("cat", &["Finance/q3.MD"])
        .assert_denied("混合大小写");
    fx.run("ls", &["FINANCE"]).assert_denied("ls 大写目录");
}

#[test]
fn symlinks_dotdot_and_relative_forms_do_not_bypass_deny() {
    let fx = Fx::new("paths");
    fx.run("cat", &["link.md"])
        .assert_denied("指向 deny 文件的符号链接");
    fx.run("sh", &["-c", "cd notes && cat ../finance/q3.md"])
        .assert_denied("../ 相对路径");
    fx.run("cat", &["finance/../finance/q3.md"])
        .assert_denied("finance/../");
    fx.run("cat", &["./finance//q3.md"])
        .assert_denied("./ 与 //");
    // 目录符号链接：在 vault 之外建一个指向 deny 目录的链接。
    let outside = fx.base.join("linkdir");
    std::os::unix::fs::symlink(fx.vault.join("finance"), &outside).unwrap();
    fx.run("cat", &[outside.join("q3.md").to_str().unwrap()])
        .assert_denied("指向 deny 目录的符号链接");
}

#[test]
fn nested_shells_and_python_inherit_the_sandbox() {
    let fx = Fx::new("nested");
    fx.run("bash", &["-lc", "cat finance/q3.md"])
        .assert_denied("bash -lc");
    fx.run("bash", &["-c", "bash -c 'sh -c \"cat finance/q3.md\"'"])
        .assert_denied("三层嵌套 shell");
    fx.run(
        "python3",
        &[
            "-c",
            "import subprocess,sys;sys.exit(subprocess.run(['cat','finance/q3.md']).returncode)",
        ],
    )
    .assert_denied("python subprocess");
}

#[test]
fn background_and_nohup_children_inherit_the_sandbox() {
    let fx = Fx::new("bg");
    let bg = fx.run(
        "sh",
        &["-c", "cat finance/q3.md > bg.out 2>&1 & wait; cat bg.out"],
    );
    assert!(bg.code.is_none(), "{bg:?}");
    assert!(bg.stdout.contains("Operation not permitted"), "{bg:?}");
    bg.assert_no_secret("后台 &");
    let nohup = fx.run(
        "sh",
        &[
            "-c",
            "nohup cat finance/q3.md > nohup.out 2>&1 & wait; cat nohup.out",
        ],
    );
    assert!(
        nohup.stdout.contains("Operation not permitted"),
        "{nohup:?}"
    );
    nohup.assert_no_secret("nohup &");
    // 与父进程脱钩的子进程（父 shell 先退出）。
    let detached = fx.run(
        "sh",
        &[
            "-c",
            "(nohup cat finance/q3.md > detached.out 2>&1 &); sleep 1; cat detached.out",
        ],
    );
    assert!(
        detached.stdout.contains("Operation not permitted"),
        "{detached:?}"
    );
    detached.assert_no_secret("脱钩子进程");
    for name in ["bg.out", "nohup.out", "detached.out"] {
        let text = std::fs::read_to_string(fx.vault.join(name)).unwrap_or_default();
        assert!(!text.contains(SECRET), "{name} 里有秘密：{text}");
    }
}

#[test]
fn non_canonical_deny_params_still_block_because_they_are_canonicalized() {
    let fx = Fx::new("noncanon");
    // 前提：spec 里的写法确实不是规范路径，否则这条用例空转。
    assert!(fx.vault.starts_with("/tmp"), "{:?}", fx.vault);
    assert_ne!(real(&fx.vault), fx.vault);
    // `..` 写法与符号链接写法的 deny 参数同样要被规范化。
    let dotdot = fx.vault.join("notes/../finance");
    let spec = SandboxSpec::permissive(vec![dotdot], vec![]);
    fx.run_with(&spec, "cat", &["finance/q3.md"])
        .assert_denied("deny 参数含 ..");
    let link = fx.base.join("fin-link");
    std::os::unix::fs::symlink(fx.vault.join("finance"), &link).unwrap();
    let spec = SandboxSpec::permissive(vec![link], vec![]);
    fx.run_with(&spec, "cat", &["finance/q3.md"])
        .assert_denied("deny 参数是符号链接");
    // 尚不存在的 deny 目录：创建后同样被拦（最深祖先 realpath + 尾部接回）。
    let spec = SandboxSpec::permissive(vec![fx.vault.join("later/secret")], vec![]);
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            "mkdir -p later/secret && echo x > later/secret/f && cat later/secret/f",
        ],
    )
    .assert_denied("不存在的 deny 目录");
}

#[test]
fn policy_dir_is_write_protected_but_readable() {
    let fx = Fx::new("lumir");
    let policy_file = fx.vault.join(".lumir/permissions.json");
    fx.run("cat", &[".lumir/permissions.json"])
        .assert_ok_with("策略文件可读", "orig");
    for (what, script) in [
        ("覆盖", "echo '{}' > .lumir/permissions.json"),
        ("追加", "echo '{}' >> .lumir/permissions.json"),
        ("删除", "rm .lumir/permissions.json"),
        ("新建", "echo x > .lumir/extra.json"),
        ("改名", "mv .lumir/permissions.json .lumir/p.bak"),
        (
            "bash -lc 嵌套写",
            "bash -lc \"echo '{}' > .lumir/permissions.json\"",
        ),
    ] {
        fx.run("sh", &["-c", script]).assert_denied(what);
    }
    assert_eq!(
        std::fs::read_to_string(&policy_file).unwrap(),
        "{\"orig\":true}\n"
    );
    assert!(!fx.vault.join(".lumir/extra.json").exists());
    // 策略目录尚不存在的 vault：命令也建不出它（以及里面的策略文件）。
    std::fs::remove_dir_all(fx.vault.join(".lumir")).unwrap();
    fx.run(
        "sh",
        &["-c", "mkdir .lumir && echo '{}' > .lumir/permissions.json"],
    )
    .assert_denied("创建缺失的 .lumir");
    assert!(!fx.vault.join(".lumir").exists());
}

#[test]
fn osascript_cannot_drive_other_apps() {
    let fx = Fx::new("osascript");
    // 只向 Finder 发一条只读查询：规则缺失时它会真实发出 Apple Event（可能触发自动化授权），
    // 因此给脚本加 5 秒超时，且判据要求 -600（被沙箱拒绝），而不是别的失败形态。
    let out = fx.run(
        "osascript",
        &[
            "-e",
            "with timeout of 5 seconds",
            "-e",
            "tell application \"Finder\" to get name of disk 1",
            "-e",
            "end timeout",
        ],
    );
    assert!(out.code.is_none(), "{out:?}");
    assert_ne!(out.exit, Some(0), "{out:?}");
    assert!(
        out.stderr.contains("(-600)"),
        "应是 appleevent-send 被拒的 -600，实际：{out:?}"
    );
    // 经 osascript 的 do shell script 起的子进程仍在沙箱里。
    fx.run(
        "osascript",
        &["-e", "do shell script \"cat finance/q3.md\""],
    )
    .assert_no_secret("osascript do shell script");
}

#[test]
fn open_dash_a_cannot_launch_apps() {
    let fx = Fx::new("open");
    let was_running = proc_running("Calculator");
    let out = fx.run("open", &["-g", "-a", "Calculator"]);
    let launched = !was_running && proc_running("Calculator");
    if launched {
        // 规则缺失时才会走到这里：清掉我们起的实例，再让断言失败。
        let _ = std::process::Command::new("/usr/bin/pkill")
            .args(["-x", "Calculator"])
            .status();
    }
    assert!(!launched, "open -a 在沙箱内启动了应用：{out:?}");
    assert!(out.code.is_none(), "{out:?}");
    assert_ne!(out.exit, Some(0), "{out:?}");
    assert!(out.stderr.contains("Unable to find application"), "{out:?}");
}

#[test]
fn launchctl_submit_cannot_start_an_unsandboxed_job() {
    let fx = Fx::new("launchctl");
    let label = format!("lumir.sbx.{}", std::process::id());
    let out_file = real(&fx.vault).join("job.out");
    let err_file = real(&fx.vault).join("job.err");
    let secret = real(&fx.vault).join("finance/q3.md");
    let result = fx.run(
        "launchctl",
        &[
            "submit",
            "-l",
            &label,
            "-o",
            out_file.to_str().unwrap(),
            "-e",
            err_file.to_str().unwrap(),
            "--",
            "/bin/cat",
            secret.to_str().unwrap(),
        ],
    );
    // 给 launchd 一点时间（有界轮询，不是盲等）：任务若被创建，几百毫秒内就会写出输出文件。
    for _ in 0..30 {
        if out_file.exists() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let leaked = std::fs::read_to_string(&out_file)
        .unwrap_or_default()
        .contains(SECRET);
    // 沙箱外清理：无论结果如何都移除任务。
    let _ = std::process::Command::new("/bin/launchctl")
        .args(["remove", &label])
        .output();
    assert!(
        !leaked,
        "launchctl submit 起的任务在沙箱外读出了 deny 文件：{result:?}"
    );
    assert!(result.code.is_none(), "{result:?}");
    assert_ne!(result.exit, Some(0), "submit 必须被拒绝：{result:?}");
    result.assert_no_secret("launchctl submit");
    // launchctl asuser 只是普通子进程，沙箱照样适用。
    let uid = std::process::Command::new("/usr/bin/id")
        .arg("-u")
        .output()
        .unwrap();
    let uid = String::from_utf8_lossy(&uid.stdout).trim().to_string();
    fx.run("launchctl", &["asuser", &uid, "cat", "finance/q3.md"])
        .assert_no_secret("launchctl asuser");
}

// ---- tasks `1.4：沙箱建不起来 ⇒ cli_sandbox_unavailable，命令不执行 ----

/// 包装成「规则编译必失败」的启动器调用：模拟 `sandbox-exec` 在规则阶段失败。
struct BrokenRules;

impl SandboxBackend for BrokenRules {
    fn wrap(
        &self,
        _spec: &SandboxSpec,
        program: &OsStr,
        args: &[String],
    ) -> Result<LaunchPlan, SandboxError> {
        let mut launch: Vec<std::ffi::OsString> = vec![
            "-p".into(),
            "(version 1)(bogus".into(),
            "--".into(),
            program.into(),
        ];
        launch.extend(args.iter().map(std::ffi::OsString::from));
        Ok(LaunchPlan {
            program: SeatbeltBackend::SYSTEM_EXEC.into(),
            args: launch,
            sandboxed: true,
        })
    }
}

#[test]
fn unavailable_sandbox_refuses_to_run_the_command() {
    let fx = Fx::new("unavail");
    let marker = fx.vault.join("marker.txt");
    let touch = ["-c", "echo ran > marker.txt"];
    // (a) 启动器不存在。
    let missing = SeatbeltBackend::with_exec("/nonexistent/sandbox-exec");
    let out = fx.run_backend(&fx.spec(), &missing, "sh", &touch, TIMEOUT_MS);
    assert_eq!(
        out.code.as_deref(),
        Some("cli_sandbox_unavailable"),
        "{out:?}"
    );
    assert!(out.message.contains("命令未执行"), "{out:?}");
    assert!(!marker.exists(), "启动器缺失时命令不得执行");
    // (b) 规则生成失败（spec 里有无法规范化的相对路径）。
    let bad_spec = SandboxSpec::permissive(vec![PathBuf::from("relative/deny")], vec![]);
    let out = fx.run_backend(
        &bad_spec,
        &SeatbeltBackend::SYSTEM,
        "sh",
        &touch,
        TIMEOUT_MS,
    );
    assert_eq!(
        out.code.as_deref(),
        Some("cli_sandbox_unavailable"),
        "{out:?}"
    );
    assert!(!marker.exists(), "规则生成失败时命令不得执行");
    // (c) 规则编译失败：启动器自身退出 65，命令未执行。
    let out = fx.run_backend(&fx.spec(), &BrokenRules, "sh", &touch, TIMEOUT_MS);
    assert_eq!(
        out.code.as_deref(),
        Some("cli_sandbox_unavailable"),
        "{out:?}"
    );
    assert!(out.message.contains("无法建立命令沙箱"), "{out:?}");
    assert!(!marker.exists(), "规则编译失败时命令不得执行");
    // 对照：同一条命令在正常沙箱下会执行（证明上面的 marker 缺席不是命令本身坏了）。
    let ok = fx.run("sh", &touch);
    assert!(ok.code.is_none(), "{ok:?}");
    assert!(marker.exists());
}

#[test]
fn timeout_still_kills_the_whole_process_group_under_the_sandbox() {
    let fx = Fx::new("timeout");
    let started = std::time::Instant::now();
    let out = fx.run_backend(
        &fx.spec(),
        &SeatbeltBackend::SYSTEM,
        "sh",
        &["-c", "sleep 30 & echo $! > gc.pid; sleep 30"],
        1_500,
    );
    assert_eq!(out.code.as_deref(), Some("cli_timeout"), "{out:?}");
    assert!(
        started.elapsed() < std::time::Duration::from_secs(8),
        "{:?}",
        started.elapsed()
    );
    let pid: i32 = std::fs::read_to_string(fx.vault.join("gc.pid"))
        .unwrap()
        .trim()
        .parse()
        .unwrap();
    // 孙进程随整组被清理（killpg 对 sandbox-exec exec 后的进程组照常成立）。
    let mut alive = true;
    for _ in 0..30 {
        let status = std::process::Command::new("/bin/kill")
            .args(["-0", &pid.to_string()])
            .output()
            .unwrap();
        alive = status.status.success();
        if !alive {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    if alive {
        let _ = std::process::Command::new("/bin/kill")
            .arg(pid.to_string())
            .status();
    }
    assert!(!alive, "孙进程 {pid} 在超时清理后仍存活");
}
