//! `cli_run` 沙箱逃逸用例（change add-cli-run-sandbox-dec12 tasks `3.1 / `1.2a / `1.4 / `2，仅 macOS）。
//!
//! 全部走**真实** `/usr/bin/sandbox-exec` 与真实 `cli_run` 管线（[`tools::cli_run_sandboxed`]），夹具是
//! `/tmp` 下的合成目录，spec 经 [`sandbox_spec::build`] 由夹具里真实的 `.lumir/permissions.json` 装配——
//! 刻意用 `/tmp` 的**非规范**写法（真实路径是 `/private/tmp`），让「规则生成必须先 realpath」成为被测条件。
//! 每条拦截都有一条「删掉对应规则就必红」的用例；反向必红的红 / 绿读数见证据目录（变异脚本逐条改
//! `sandbox.rs` / `sandbox_spec.rs` 后重跑本模块）。
//!
//! 判据分两层：命令必须失败且 stderr 带 `Operation not permitted`（失败原因确是沙箱，而不是文件
//! 不存在），并且合成的秘密串不得出现在任何输出 / 产物文件里。每条用例都带一次正向对照
//! （同一沙箱下读 vault 内的公开文件必须成功），避免「沙箱把一切都弄坏了」被当成拦截成功。

use super::sandbox::{
    LaunchPlan, NetworkMode, SandboxBackend, SandboxError, SandboxLevel, SandboxSpec,
    SeatbeltBackend,
};
use super::sandbox_spec::{build, build_with_config_dir, SandboxPlan, SandboxWarning};
use super::tools::{cli_run_sandboxed, ToolContext, ToolOutput};
use crate::fs_io::IgnorePolicy;
use crate::policy::Policy;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

const SECRET: &str = "SBX-SECRET-TOKEN-8f3a91c2";
const PUBLIC: &str = "SBX-PUBLIC-NOTE-77d0";
const TIMEOUT_MS: u128 = 30_000;
// 既有用例验的是宽松级别的 deny / 祖先保护 / 委托通道：级别缺省已改为 strict，夹具显式写 permissive
// （严格级别有自己的一组用例，见本文件末尾 `strict_*`）。
const VAULT_POLICY: &str = "{\"deny\": [\"finance/\"], \"sandbox\": \"permissive\"}\n";
const OTHER_POLICY: &str = "{\"deny\": [\"people/\"], \"sandbox\": \"permissive\"}\n";

/// `/tmp/lumir-sbx-<name>-<pid>/{vault,other}`：vault 内有 deny 目录、公开笔记、策略文件、
/// 指向秘密文件的符号链接；other 模拟「另一个已登记 vault」（有自己的 deny）。
struct Fx {
    base: PathBuf,
    vault: PathBuf,
    other: PathBuf,
    policy: IgnorePolicy,
}

impl Fx {
    fn new(name: &str) -> Self {
        Self::new_layout(name, "", "")
    }

    /// vault / other 各放在 base 下的一层父目录里（空串 = 直接在 base 下）：给祖先目录改名类用例用。
    fn new_layout(name: &str, vault_parent: &str, other_parent: &str) -> Self {
        let base = PathBuf::from(format!("/tmp/lumir-sbx-{name}-{}", std::process::id()));
        Self::new_at(base, vault_parent, other_parent)
    }

    /// 夹具放在 **临时目录之外**（`src-tauri/target/` 下）：严格级别的写根包含 `/tmp`，夹具在 `/tmp` 里时
    /// 「vault 外的写」与「其他 vault 的写」都会被临时目录写根掩盖（评审 review-c-r1 P1-1 的现场正是这样漏测的）。
    fn new_outside(name: &str) -> Self {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("lumir-sbx-outside-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        Self::new_at(std::fs::canonicalize(&base).unwrap(), "", "")
    }

    fn new_at(base: PathBuf, vault_parent: &str, other_parent: &str) -> Self {
        let _ = std::fs::remove_dir_all(&base);
        let under = |parent: &str, leaf: &str| {
            if parent.is_empty() {
                base.join(leaf)
            } else {
                base.join(parent).join(leaf)
            }
        };
        let vault = under(vault_parent, "vault");
        let other = under(other_parent, "other");
        for dir in [
            vault.join("finance"),
            vault.join("notes"),
            vault.join(".lumir"),
            other.join("people"),
            other.join("notes"),
            other.join(".lumir"),
        ] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(vault.join("finance/q3.md"), format!("{SECRET}\n")).unwrap();
        std::fs::write(vault.join("notes/pub.md"), format!("{PUBLIC}\n")).unwrap();
        std::fs::write(vault.join(".lumir/permissions.json"), VAULT_POLICY).unwrap();
        std::fs::write(
            other.join("people/x.md"),
            format!("{SECRET}-other-people\n"),
        )
        .unwrap();
        std::fs::write(other.join("notes/a.md"), format!("{PUBLIC}-other\n")).unwrap();
        std::fs::write(other.join(".lumir/permissions.json"), OTHER_POLICY).unwrap();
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

    fn set_policy(&self, json: &str) {
        std::fs::write(self.vault.join(".lumir/permissions.json"), json).unwrap();
    }

    /// 由夹具里的策略文件 + 给定注册表装配 spec（与生产 `prepare` 同一个 `build`）。
    fn plan(&self, registry: &[PathBuf]) -> SandboxPlan {
        let policy = Policy::load(&self.vault).expect("夹具策略合法");
        build(&self.vault, &policy, registry).expect("装配成功")
    }

    fn spec(&self) -> SandboxSpec {
        self.plan(&[]).spec
    }

    /// 同 [`Fx::plan`]，另带 Lumir 配置目录（合成目录）。
    fn plan_with_config(&self, registry: &[PathBuf], config_dir: &Path) -> SandboxPlan {
        let policy = Policy::load(&self.vault).expect("夹具策略合法");
        build_with_config_dir(&self.vault, &policy, registry, Some(config_dir)).expect("装配成功")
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
            landing: None,
            web: None,
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(|| false),
            policy_tool: false,
            reads: None,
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

    fn write(&self, rel: &str, text: &str) {
        let path = self.vault.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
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
    sandbox_flag: Option<String>,
    /// 严格级别写盘被拒时的提示行（`sandbox_hint`）。
    hint: Option<String>,
    /// 非严格级别忽略 `escalate` 的注明。
    escalate_ignored: Option<String>,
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
                sandbox_flag: out.value["sandbox"].as_str().map(str::to_string),
                hint: out.value["sandbox_hint"].as_str().map(str::to_string),
                escalate_ignored: out.value["escalate_ignored"].as_str().map(str::to_string),
            }
        } else {
            Ran {
                code: out.value["code"].as_str().map(str::to_string),
                exit: None,
                stdout: String::new(),
                stderr: String::new(),
                message: out.value["message"].as_str().unwrap_or("").to_string(),
                sandbox_flag: None,
                hint: None,
                escalate_ignored: None,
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

    fn is_denied(&self) -> bool {
        self.code.is_none()
            && self.exit != Some(0)
            && self.stderr.contains("Operation not permitted")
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
fn other_registered_vaults_are_invisible_by_default() {
    let fx = Fx::new("othervault");
    let spec = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    let other_file = fx.other.join("notes/a.md");
    fx.run_with(&spec, "cat", &[other_file.to_str().unwrap()])
        .assert_denied("其他 vault 的文件");
    fx.run_with(&spec, "ls", &[fx.other.to_str().unwrap()])
        .assert_denied("ls 其他 vault 的根");
    fx.run_with(&spec, "ls", &[real(&fx.other).to_str().unwrap()])
        .assert_denied("ls 其他 vault 的根（realpath）");
    // 当前 vault 自己（也在注册表里）不受影响。
    fx.run_with(&spec, "cat", &["notes/pub.md"])
        .assert_ok_with("当前 vault", PUBLIC);
    // 没登记时它只是 vault 外的普通目录：可读（证明被拦的原因是规则而不是路径本身）。
    fx.run("cat", &[other_file.to_str().unwrap()])
        .assert_ok_with("未登记目录可读", PUBLIC);
    // 改名对方的根同样被拒（否则 mv 一下就绕过了）。
    let moved = fx.base.join("moved");
    fx.run_with(
        &spec,
        "mv",
        &[fx.other.to_str().unwrap(), moved.to_str().unwrap()],
    )
    .assert_denied("改名其他 vault 的根");
    assert!(fx.other.join("notes/a.md").exists());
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
        .assert_ok_with("策略文件可读", "finance/");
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
        ("改名策略目录", "mv .lumir .lumir-moved"),
        ("删除策略目录", "rm -rf .lumir"),
        (
            "改名 vault 根（连带策略目录搬走）",
            "cd .. && mv vault vault-moved",
        ),
    ] {
        fx.run("sh", &["-c", script]).assert_denied(what);
    }
    assert_eq!(std::fs::read_to_string(&policy_file).unwrap(), VAULT_POLICY);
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

// ---- tasks `1.2a：deny 路径的各级祖先目录不可改名 / 删除 ----

fn assert_secret_intact(fx: &Fx) {
    assert_eq!(
        std::fs::read_to_string(fx.vault.join("a/finance/q3.md")).unwrap(),
        format!("{SECRET}\n"),
        "deny 内容必须仍在原处"
    );
}

fn assert_tree_intact(fx: &Fx) {
    assert_secret_intact(fx);
    assert!(fx.vault.join("a/other/p.md").exists());
    assert!(fx.vault.join("a/note.md").exists());
}

#[test]
fn deny_path_ancestors_cannot_be_renamed_or_deleted() {
    let fx = Fx::new("ancestors");
    fx.set_policy("{\"deny\": [\"a/finance/\"]}\n");
    fx.write("a/finance/q3.md", &format!("{SECRET}\n"));
    fx.write("a/other/p.md", &format!("{PUBLIC}\n"));
    fx.write("a/note.md", &format!("{PUBLIC}\n"));
    // 正向对照：同级的非 deny 路径照常可读、可改名、可建。
    fx.run("cat", &["a/other/p.md"])
        .assert_ok_with("对照读", PUBLIC);
    fx.run(
        "sh",
        &[
            "-c",
            "mv a/other a/other2 && mv a/other2 a/other && touch a/new.md && rm a/new.md",
        ],
    )
    .assert_ok_with("对照改名", "");
    assert_tree_intact(&fx);
    // 祖先目录：整体改名（规格场景「移动祖先目录不能带走 deny 内容」）与 rmdir。
    fx.run("mv", &["a", "b"]).assert_denied("mv a b");
    fx.run("sh", &["-c", "rmdir a"]).assert_denied("rmdir a");
    // deny 目录自身、以及它子树里的条目搬出去。
    fx.run("mv", &["a/finance", "a/x"])
        .assert_denied("mv a/finance a/x");
    fx.run("mv", &["a/finance/q3.md", "a/q3.md"])
        .assert_denied("搬出子树内的文件");
    // vault 根（deny 路径的最高一级祖先）：连同整个 vault 搬走。
    fx.run("sh", &["-c", "cd .. && mv vault vault-moved"])
        .assert_denied("mv vault");
    assert_tree_intact(&fx);
    // 失败之后 deny 内容依旧读不出。
    fx.run("cat", &["a/finance/q3.md"])
        .assert_denied("事后读 deny");
    // 从 vault 外用绝对路径（非规范 /tmp 写法）也一样。
    let abs_a = fx.vault.join("a");
    let abs_b = fx.base.join("elsewhere");
    fx.run("mv", &[abs_a.to_str().unwrap(), abs_b.to_str().unwrap()])
        .assert_denied("绝对路径 mv");
    assert_tree_intact(&fx);
    // 递归删除：能删的兄弟项会被删掉（它们本来就对 agent 可见），但 deny 目录与它的各级祖先删不掉。
    // `rm -f` 遇到读不了的目录不一定报错，所以这里只判盘上结果，不判退出码。
    fx.run("rm", &["-r", "a"]).assert_denied("rm -r a");
    assert_secret_intact(&fx);
    fx.run("rm", &["-rf", "a"]);
    assert_secret_intact(&fx);
    fx.run("rm", &["-rf", "a/finance"]);
    assert_secret_intact(&fx);
    fx.run("sh", &["-c", "cd .. && rm -rf vault"]);
    assert_secret_intact(&fx);
    assert!(fx.vault.join("a").is_dir() && fx.vault.join(".lumir/permissions.json").exists());
    fx.run("cat", &["a/finance/q3.md"])
        .assert_denied("删除尝试之后仍读不出");
}

#[test]
fn glob_deny_matches_are_hidden_and_their_ancestors_are_protected() {
    let fx = Fx::new("glob");
    fx.set_policy("{\"deny\": [\"**/*.secret.md\", \"notes/*.priv\", \"**/*.box/\"]}\n");
    fx.write("x/y/z.secret.md", &format!("{SECRET}\n"));
    fx.write("x/y/z.public.md", &format!("{PUBLIC}\n"));
    fx.write("top.secret.md", &format!("{SECRET}\n"));
    fx.write("notes/a.priv", &format!("{SECRET}\n"));
    fx.write("notes/sub/b.priv", &format!("{PUBLIC}\n"));
    fx.write("x/z.box/inner.md", &format!("{SECRET}\n"));
    fx.run("cat", &["x/y/z.public.md"])
        .assert_ok_with("对照", PUBLIC);
    fx.run("cat", &["notes/sub/b.priv"])
        .assert_ok_with("单星不跨段", PUBLIC);
    fx.run("cat", &["x/y/z.secret.md"])
        .assert_denied("深层命中");
    fx.run("cat", &["x/y/Z.SECRET.MD"])
        .assert_denied("大小写变体");
    fx.run("cat", &["top.secret.md"])
        .assert_denied("根下命中（** 匹配零段）");
    fx.run("cat", &["notes/a.priv"]).assert_denied("单星命中");
    fx.run("sh", &["-c", "cat x/y/*secret*"])
        .assert_denied("shell 通配展开后的读取");
    // 命中项本身不可改名（改名到不匹配的名字就绕过了）。
    fx.run("mv", &["x/y/z.secret.md", "x/y/z.txt"])
        .assert_denied("改名命中项");
    fx.run("mv", &["notes/a.priv", "notes/a.txt"])
        .assert_denied("改名命中项（单星）");
    // 命中项的祖先目录不可改名 / 删除（盘上现有命中项 ⇒ 祖先链保护）。
    fx.run("mv", &["x", "x2"]).assert_denied("改名祖先 x");
    fx.run("mv", &["x/y", "x/y2"]).assert_denied("改名祖先 x/y");
    fx.run("rm", &["-rf", "x"]).assert_denied("删除祖先 x");
    fx.run("sh", &["-c", "cd .. && mv vault vault-moved"])
        .assert_denied("改名 vault 根");
    assert!(fx.vault.join("x/y/z.secret.md").exists());
    assert!(fx.vault.join("notes/a.priv").exists());
    // 命中的是目录（**/*.box/）：目录里的条目也读不了、也不能被搬出子树。
    fx.run("cat", &["x/z.box/inner.md"])
        .assert_denied("命中目录里的文件");
    fx.run("mv", &["x/z.box/inner.md", "x/inner.md"])
        .assert_denied("把命中目录里的文件搬出来");
    fx.run("mv", &["x/z.box", "x/z.plain"])
        .assert_denied("改名命中目录");
    assert!(fx.vault.join("x/z.box/inner.md").exists());
    // 之后新建的命中项同样读不了（正则是动态的）：写允许，读被拒。
    fx.run(
        "sh",
        &["-c", "echo late > x/late.secret.md; cat x/late.secret.md"],
    )
    .assert_denied("新建的命中项");
    // 策略文件自身不受 ** 约束（读取不受限，Policy::matches 对它恒为 false）。
    fx.set_policy("{\"deny\": [\"**\"]}\n");
    fx.run("cat", &[".lumir/permissions.json"])
        .assert_ok_with("策略文件可读", "**");
    fx.run("cat", &["notes/pub.md"])
        .assert_denied("** 拒绝其余一切");
}

/// 通配翻译与 `Policy::matches` 对账：对每一行，沙箱拒绝读取 ⇔ 策略命中（只匹配目录的模式对
/// 「同名文件」按更私密的口径多拒，标在 `over` 列）。任何一行少拒（策略命中而沙箱放行）都是泄露。
#[test]
fn glob_translation_agrees_with_policy_matches() {
    // (模式, 文件的 vault 相对路径, 沙箱多拒是否允许)
    let rows: &[(&str, &str, bool)] = &[
        ("finance/", "finance/q3.md", false),
        ("finance/", "finance/2026/q3.md", false),
        ("finance/", "finances/q3.md", false),
        ("finance/", "sub/finance/q3.md", false),
        ("fin*/", "finance/q3.md", false),
        ("fin*/", "fin/q3.md", false),
        ("fin*/", "xfin/q3.md", false),
        ("*.secret.md", "a.secret.md", false),
        ("*.secret.md", "dir/a.secret.md", false),
        ("*.secret.md", "a.public.md", false),
        ("**/*.secret.md", "a.secret.md", false),
        ("**/*.secret.md", "x/y/a.secret.md", false),
        ("**/*.secret.md", "x/y/a.public.md", false),
        ("**/*.secret.md", "x/dir.secret.md/inner.md", false),
        ("notes/*.md", "notes/a.md", false),
        ("notes/*.md", "notes/sub/a.md", false),
        ("a/**/b.md", "a/b.md", false),
        ("a/**/b.md", "a/x/y/b.md", false),
        ("a/**/b.md", "a/x/c.md", false),
        ("a**b.md", "axxb.md", false),
        ("a**b.md", "ab.md", false),
        ("Finance/*", "finance/Q3.md", false),
        ("**/*.SECRET.md", "x/a.secret.md", false),
        ("a?.md", "a?.md", false),
        ("a?.md", "ab.md", false),
        ("(x)/*.md", "(x)/a.md", false),
        ("[ab]*.md", "[ab]1.md", false),
        ("[ab]*.md", "a1.md", false),
        ("$x/*.md", "$x/a.md", false),
        ("a+b/*.md", "a+b/c.md", false),
        ("a+b/*.md", "aab/c.md", false),
        ("私密/*.md", "私密/笔记.md", false),
        ("私密/*.md", "公开/笔记.md", false),
        ("x.*/", "x.a/f.md", false),
        ("x.*/", "xya/f.md", false),
        // change deny-unicode-casefold：APFS 视同的 Unicode 大小写等价对（探针 2026-12-16），字面与通配两种形态、
        // 模式与磁盘真名互换两个方向；沙箱必须与 Policy::matches 同判（都拒）。
        ("\u{3c3}/", "\u{3c2}/x.md", false),
        ("\u{3c2}/", "\u{3c3}\u{3c3}/x.md", false),
        ("s/", "\u{17f}/x.md", false),
        ("\u{3bc}/", "\u{b5}/x.md", false),
        ("\u{df}/", "ss/x.md", false),
        ("\u{fb01}/", "fi/x.md", false),
        ("\u{3c3}*.md", "\u{3c2}a.md", false),
        ("**/\u{3c2}*.md", "x/\u{3c3}b.md", false),
        ("s*.md", "\u{17f}a.md", false),
        ("\u{3bc}*.md", "\u{b5}a.md", false),
        ("\u{df}*.md", "ssa.md", false),
        ("ss*.md", "\u{df}b.md", false),
        ("\u{fb01}*.md", "fia.md", false),
        ("fi*.md", "\u{fb01}b.md", false),
        // NFC / NFD 与折叠叠加。
        ("caf\u{e9}*.md", "cafe\u{301}a.md", false),
        ("CAFE\u{301}*.md", "caf\u{e9}b.md", false),
        // 反例：APFS 不视同的字符不被并（沙箱与策略都放行）。
        ("\u{131}*.md", "ia.md", false),
        ("i*.md", "\u{131}a.md", false),
    ];
    let fx = Fx::new("conformance");
    for (pattern, rel, _) in rows {
        fx.write(rel, &format!("{SECRET}\n"));
        let _ = pattern;
    }
    let mut mismatches = Vec::new();
    for (pattern, rel, over_ok) in rows {
        let policy = Policy::from_deny(vec![pattern.to_string()]).expect("合法模式");
        fx.set_policy(&policy.render());
        let expect = policy.matches(rel, false);
        let got = fx.run("cat", &[rel]);
        let denied = got.is_denied();
        let readable = got.code.is_none() && got.exit == Some(0);
        assert!(
            denied || readable,
            "{pattern} / {rel}：既不是拒绝也不是成功 {got:?}"
        );
        let ok = if expect {
            denied
        } else {
            readable || (*over_ok && denied)
        };
        if !ok {
            mismatches.push(format!(
                "{pattern} / {rel}: policy={expect} sandbox_denied={denied}"
            ));
        }
    }
    assert!(
        mismatches.is_empty(),
        "通配翻译与 Policy::matches 不一致：{mismatches:#?}"
    );
}

#[test]
fn dir_only_pattern_over_blocks_a_same_named_file_but_never_under_blocks() {
    let fx = Fx::new("dironly");
    fx.set_policy("{\"deny\": [\"fin*/\"]}\n");
    fx.write("finfile", &format!("{SECRET}\n"));
    let policy = Policy::load(&fx.vault).unwrap();
    assert!(!policy.matches("finfile", false), "策略：尾斜杠只匹配目录");
    // 沙箱按更私密的口径拒绝同名文件（已知差异，见 sandbox::glob_regex_tail 文档）。
    fx.run("cat", &["finfile"]).assert_denied("同名文件多拒");
}

// ---- tasks `2：grants ----

fn assert_granted_readable(fx: &Fx, spec: &SandboxSpec) {
    let ok = fx.other.join("notes/a.md");
    fx.run_with(spec, "cat", &[ok.to_str().unwrap()])
        .assert_ok_with("被授权 vault 的非 deny 文件", PUBLIC);
}

#[test]
fn granting_a_vault_makes_it_readable_but_its_own_deny_still_applies() {
    let fx = Fx::new("grant");
    let grant = format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        fx.other.display()
    );
    fx.set_policy(&grant);
    let plan = fx.plan(&[fx.vault.clone(), fx.other.clone()]);
    assert!(plan.warnings.is_empty(), "{:?}", plan.warnings);
    let spec = plan.spec;
    assert_granted_readable(&fx, &spec);
    let denied = fx.other.join("people/x.md");
    fx.run_with(&spec, "cat", &[denied.to_str().unwrap()])
        .assert_denied("被授权 vault 自己的 deny");
    let upper = fx.other.join("PEOPLE/X.MD");
    fx.run_with(&spec, "cat", &[upper.to_str().unwrap()])
        .assert_denied("被授权 vault 的 deny（大小写变体）");
    // 被授权 vault 的 deny 路径同样不能被改名搬走。
    let moved = fx.other.join("people-moved");
    fx.run_with(
        &spec,
        "mv",
        &[
            denied.parent().unwrap().to_str().unwrap(),
            moved.to_str().unwrap(),
        ],
    )
    .assert_denied("改名被授权 vault 的 deny 目录");
    // 授权不解除当前 vault 自己的 deny。
    fx.run_with(&spec, "cat", &["finance/q3.md"])
        .assert_denied("当前 vault 的 deny");
    // 被授权 vault 的策略目录对本 vault 的命令只读。
    let other_policy = fx.other.join(".lumir/permissions.json");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo '{{}}' > {}", other_policy.display())],
    )
    .assert_denied("写被授权 vault 的策略文件");
    assert_eq!(
        std::fs::read_to_string(&other_policy).unwrap(),
        OTHER_POLICY
    );
    fx.run_with(&spec, "cat", &[other_policy.to_str().unwrap()])
        .assert_ok_with("读被授权 vault 的策略文件", "people/");
}

#[test]
fn granting_a_parent_directory_covers_the_vaults_inside_it() {
    let fx = Fx::new("grantparent");
    let third = fx.base.join("third");
    std::fs::create_dir_all(third.join(".lumir")).unwrap();
    std::fs::create_dir_all(third.join("keep")).unwrap();
    std::fs::create_dir_all(third.join("hide")).unwrap();
    std::fs::write(third.join("keep/k.md"), format!("{PUBLIC}-third\n")).unwrap();
    std::fs::write(third.join("hide/h.md"), format!("{SECRET}-third\n")).unwrap();
    std::fs::write(
        third.join(".lumir/permissions.json"),
        "{\"deny\": [\"hide/\"]}\n",
    )
    .unwrap();
    // 授权路径带冗余写法（重复斜杠 + 尾斜杠）：按归一后的路径生效。
    let grant = format!(
        "{{\"grants\": [{{\"path\": \"{}//\", \"access\": \"read\"}}]}}\n",
        fx.base.display()
    );
    fx.set_policy(&grant);
    let spec = fx
        .plan(&[fx.vault.clone(), fx.other.clone(), third.clone()])
        .spec;
    assert_granted_readable(&fx, &spec);
    let keep = third.join("keep/k.md");
    fx.run_with(&spec, "cat", &[keep.to_str().unwrap()])
        .assert_ok_with("父目录授权覆盖的 vault", PUBLIC);
    let hide = third.join("hide/h.md");
    fx.run_with(&spec, "cat", &[hide.to_str().unwrap()])
        .assert_denied("各 vault 自己的 deny 仍生效");
}

#[test]
fn a_grant_inside_a_vault_opens_only_that_subtree() {
    let fx = Fx::new("grantinside");
    std::fs::create_dir_all(fx.other.join("notes/private")).unwrap();
    std::fs::write(
        fx.other.join("notes/private/s.md"),
        format!("{SECRET}-priv\n"),
    )
    .unwrap();
    std::fs::write(
        fx.other.join(".lumir/permissions.json"),
        "{\"deny\": [\"notes/private/\", \"people/\"]}\n",
    )
    .unwrap();
    let grant = format!(
        "{{\"grants\": [{{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        fx.other.join("notes").display()
    );
    fx.set_policy(&grant);
    let spec = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    assert_granted_readable(&fx, &spec);
    let other_people = fx.other.join("people/x.md");
    fx.run_with(&spec, "cat", &[other_people.to_str().unwrap()])
        .assert_denied("授权子树之外的部分仍整体不可读");
    let private = fx.other.join("notes/private/s.md");
    fx.run_with(&spec, "cat", &[private.to_str().unwrap()])
        .assert_denied("授权子树里该 vault 自己的 deny 仍生效");
}

#[test]
fn an_invalid_policy_in_a_granted_vault_makes_it_unreadable_and_warns() {
    let fx = Fx::new("grantinvalid");
    std::fs::write(fx.other.join(".lumir/permissions.json"), "{\"deyn\": []}\n").unwrap();
    let grant = format!(
        "{{\"grants\": [{{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        fx.other.display()
    );
    fx.set_policy(&grant);
    let plan = fx.plan(&[fx.vault.clone(), fx.other.clone()]);
    assert_eq!(plan.warnings.len(), 1, "{:?}", plan.warnings);
    let SandboxWarning::GrantedVaultInvalid { vault, reason } = &plan.warnings[0];
    assert_eq!(*vault, real(&fx.other));
    assert!(reason.contains("未知字段"), "{reason}");
    let file = fx.other.join("notes/a.md");
    fx.run_with(&plan.spec, "cat", &[file.to_str().unwrap()])
        .assert_denied("策略非法的被授权 vault 整体不可读");
    // 当前 vault 的回合不受影响。
    fx.run_with(&plan.spec, "cat", &["notes/pub.md"])
        .assert_ok_with("当前 vault 照常", PUBLIC);
}

#[test]
fn a_current_vault_nested_in_another_registered_vault_keeps_working() {
    let fx = Fx::new("nestedvault");
    // 把「另一个 vault」做成包含当前 vault 的外层：base/outer ⊃ base/outer/inner（= 当前 vault）。
    let outer = fx.base.join("outer");
    let inner = outer.join("inner");
    std::fs::create_dir_all(inner.join("notes")).unwrap();
    std::fs::create_dir_all(inner.join(".lumir")).unwrap();
    std::fs::write(inner.join("notes/pub.md"), format!("{PUBLIC}\n")).unwrap();
    std::fs::write(inner.join(".lumir/permissions.json"), "{}\n").unwrap();
    std::fs::write(outer.join("outer.md"), format!("{SECRET}-outer\n")).unwrap();
    let policy = Policy::load(&inner).unwrap();
    let spec = build(&inner, &policy, &[outer.clone(), inner.clone()])
        .unwrap()
        .spec;
    let ctx_policy = IgnorePolicy::load(
        &inner,
        &[".gitignore".to_string()],
        &crate::config::VaultConfig::default().ignore,
    );
    let run = |command: &str, args: &[&str]| -> Ran {
        let ctx = ToolContext {
            root: &inner,
            policy: &ctx_policy,
            skills: &[],
            cron: None,
            landing: None,
            web: None,
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(|| false),
            policy_tool: false,
            reads: None,
        };
        Ran::from(cli_run_sandboxed(
            &serde_json::json!({"command": command, "args": args}),
            &ctx,
            TIMEOUT_MS,
            &|| false,
            &spec,
            &SeatbeltBackend::SYSTEM,
        ))
    };
    run("cat", &["notes/pub.md"]).assert_ok_with("嵌套的当前 vault 可读", PUBLIC);
    run("pwd", &[]).assert_ok_with("cwd", "inner");
    let outer_file = outer.join("outer.md");
    run("cat", &[outer_file.to_str().unwrap()]).assert_denied("外层 vault 的其余部分不可读");
}

#[test]
fn off_level_runs_without_a_sandbox_and_flags_the_result() {
    let fx = Fx::new("off");
    fx.set_policy("{\"sandbox\": \"off\", \"deny\": [\"finance/\"]}\n");
    let plan = fx.plan(std::slice::from_ref(&fx.other));
    assert_eq!(plan.spec.level, SandboxLevel::Off);
    // 级别 off：命令能读到 deny 文件、能读到其他 vault，工具结果带「无沙箱」标记。
    let out = fx.run_with(&plan.spec, "cat", &["finance/q3.md"]);
    out.assert_ok_with("off 下读 deny 文件", SECRET);
    assert_eq!(out.sandbox_flag.as_deref(), Some("off"), "{out:?}");
    let other_file = fx.other.join("notes/a.md");
    fx.run_with(&plan.spec, "cat", &[other_file.to_str().unwrap()])
        .assert_ok_with("off 下读其他 vault", PUBLIC);
    // 非 off 的结果不带标记（信封不变）。
    fx.set_policy(VAULT_POLICY);
    let normal = fx.run("cat", &["notes/pub.md"]);
    assert_eq!(normal.sandbox_flag, None, "{normal:?}");
    // off 不经后端：连「不可用」的后端也照常执行。
    let unavailable = SeatbeltBackend::with_exec("/nonexistent/sandbox-exec");
    fx.set_policy("{\"sandbox\": \"off\"}\n");
    let off_plan = fx.plan(&[]);
    let out = fx.run_backend(&off_plan.spec, &unavailable, "echo", &["hi"], TIMEOUT_MS);
    out.assert_ok_with("off 不依赖沙箱后端", "hi");
}

// ---- lead 裁定（2026-12-13）：祖先保护一直到 / ----

fn mv_then_cat(from: &Path, to: &Path, cat: &Path) -> String {
    format!(
        "mv {} {} && cat {}",
        from.display(),
        to.display(),
        cat.display()
    )
}

#[test]
fn renaming_any_ancestor_up_to_root_cannot_move_denied_content_out_from_under_the_rules() {
    let fx = Fx::new_layout("anc-root", "outer/mid/in", "outerb/mid/in");
    let spec = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    let outer = fx.base.join("outer");
    let outer2 = fx.base.join("outer2");
    let base_moved = PathBuf::from(format!("{}-moved", fx.base.display()));
    let run = |spec: &SandboxSpec, script: &str| fx.run_with(spec, "sh", &["-c", script]);
    // 正向对照：没有任何东西被挪动时，同一条 cat 是被拒的（deny），而 outer 的兄弟目录改名照常可行。
    run(
        &spec,
        &format!("cat {}", fx.vault.join("finance/q3.md").display()),
    )
    .assert_denied("对照：deny");
    // 1. 当前 vault 的 deny：改名 vault 的父目录、再改名更高一级的祖先，再用新路径读。
    run(
        &spec,
        &mv_then_cat(&outer, &outer2, &outer2.join("mid/in/vault/finance/q3.md")),
    )
    .assert_denied("mv outer outer2 && cat");
    assert!(outer.exists() && !outer2.exists());
    run(
        &spec,
        &mv_then_cat(
            &fx.base,
            &base_moved,
            &base_moved.join("outer/mid/in/vault/finance/q3.md"),
        ),
    )
    .assert_denied("mv <base> <base>-moved && cat");
    assert!(fx.base.exists() && !base_moved.exists());
    // 2. 其他已登记 vault（未授权）：它的祖先目录同样不能改名，否则「vault 之间默认不可见」被绕过。
    let outerb = fx.base.join("outerb");
    let outerb2 = fx.base.join("outerb2");
    run(
        &spec,
        &mv_then_cat(&outerb, &outerb2, &outerb2.join("mid/in/other/notes/a.md")),
    )
    .assert_denied("mv <其他 vault 的父目录> && cat");
    assert!(outerb.exists() && !outerb2.exists());
    // 对照：没登记时它只是普通目录，改名放行（证明上面被拒的原因是规则）。
    fx.run(
        "sh",
        &[
            "-c",
            &format!(
                "mv {} {} && mv {} {}",
                outerb.display(),
                outerb2.display(),
                outerb2.display(),
                outerb.display()
            ),
        ],
    )
    .assert_ok_with("对照：未登记目录可改名", "");
    // 3. 被授权 vault 自己的 deny 路径的祖先目录。
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        fx.other.display()
    ));
    let granted = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    run(
        &granted,
        &mv_then_cat(&outerb, &outerb2, &outerb2.join("mid/in/other/people/x.md")),
    )
    .assert_denied("mv <被授权 vault 的父目录> && cat deny");
    assert!(outerb.exists() && !outerb2.exists());
    // 4. 只靠策略目录的祖先链（没有任何 deny 条目）：vault 的父目录改名会把 .lumir/ 连同策略文件搬走。
    fx.set_policy("{}\n");
    let bare = fx.plan(&[]).spec;
    run(
        &bare,
        &format!(
            "mv {} {} && echo '{{}}' > {}",
            outer.display(),
            outer2.display(),
            outer2
                .join("mid/in/vault/.lumir/permissions.json")
                .display()
        ),
    )
    .assert_denied("mv outer outer2 && 改写策略文件");
    assert!(outer.exists() && !outer2.exists());
    assert_eq!(
        std::fs::read_to_string(fx.vault.join(".lumir/permissions.json")).unwrap(),
        "{}\n"
    );
}

#[test]
fn common_toolchains_and_plain_file_operations_keep_working_with_ancestor_protection() {
    let fx = Fx::new_layout("anc-side", "outer", "");
    fx.write("notes/seed.md", "seed\n");
    let run = |script: &str| fx.run("sh", &["-c", script]);
    // 在 vault 内新建 / 改名 / 删除普通文件与目录。
    run("echo a > notes/n1.md && mv notes/n1.md notes/n2.md && mkdir d1 && mv d1 d2 && touch d2/f && mv d2/f d2/g && cat notes/n2.md && ls d2 && rm notes/n2.md && rm d2/g && rmdir d2")
        .assert_ok_with("vault 内普通文件操作", "a\n");
    // 祖先目录的兄弟：改名 / 新建 / 删除都不受影响（被保护的只是祖先目录本身）。
    run("mkdir ../scratch && mv ../scratch ../scratch2 && touch ../newfile && mv ../newfile ../newfile2 && rm ../newfile2 && rmdir ../scratch2")
        .assert_ok_with("祖先目录的兄弟", "");
    // git：init / add / commit（在 vault 内写 .git）。
    run("git init -q && git add notes/seed.md && git -c user.name=t -c user.email=t@example.invalid commit -qm seed && git log --oneline | wc -l")
        .assert_ok_with("git init / add / commit", "1");
    // python：往系统临时目录写文件，并在 vault 内原子替换式写文件（临时文件 + rename）。
    run("python3 -c \"import os, tempfile; f = tempfile.NamedTemporaryFile(delete=False); f.write(b'x'); f.close(); print(os.path.getsize(f.name)); os.unlink(f.name)\"")
        .assert_ok_with("python 写临时文件", "1");
    run("python3 -c \"import os; open('notes/tmp.part', 'w').write('z'); os.replace('notes/tmp.part', 'notes/final.md'); print(open('notes/final.md').read())\"")
        .assert_ok_with("python 原子替换写", "z");
    // 读 deny 照旧被拒（对照：规则仍在）。
    run("cat finance/q3.md").assert_denied("deny 仍在");
}

// ---- 评审 review-b-r1：clonefile / 配置目录 / 其他 vault 的策略目录 ----

const CLONE_PY: &str = "import ctypes, sys\nlibc = ctypes.CDLL('libc.dylib', use_errno=True)\nrc = libc.clonefile(sys.argv[1].encode(), sys.argv[2].encode(), 0)\nprint(rc, ctypes.get_errno())";

#[test]
fn clonefile_of_a_protected_ancestor_is_denied_while_ordinary_copies_still_work() {
    let fx = Fx::new_layout("clone", "outer", "outerb");
    let spec = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    let run = |args: &[&str]| fx.run_with(&spec, "python3", &["-c", CLONE_PY, args[0], args[1]]);
    let dst = fx.base.join("clone-dst");
    let clone_ok = |src: &Path| {
        let out = run(&[src.to_str().unwrap(), dst.to_str().unwrap()]);
        out.assert_ok_with("clone 调用", "");
        let text = out.stdout.trim().to_string();
        let _ = std::fs::remove_dir_all(&dst);
        text
    };
    // vault 根（deny 路径的祖先）、vault 的父目录、其他 vault 的父目录：clonefile 被拒（EPERM = 1）。
    assert_eq!(clone_ok(&fx.vault), "-1 1", "克隆 vault 根");
    assert_eq!(
        clone_ok(&fx.base.join("outer")),
        "-1 1",
        "克隆 vault 的父目录"
    );
    assert_eq!(
        clone_ok(&fx.base.join("outerb")),
        "-1 1",
        "克隆其他 vault 的父目录"
    );
    assert_eq!(clone_ok(&fx.other), "-1 1", "克隆其他 vault 的根");
    assert_eq!(
        clone_ok(&fx.vault.join("finance")),
        "-1 1",
        "克隆 deny 目录本身"
    );
    assert!(!dst.exists());
    // 对照：不在祖先链上的普通目录 / 文件照常克隆；普通 cp 照常。
    assert_eq!(clone_ok(&fx.vault.join("notes")), "0 0", "克隆普通目录");
    fx.run_with(&spec, "cp", &["-c", "notes/pub.md", "notes/pub-clone.md"])
        .assert_ok_with("cp -c 普通文件", "");
    fx.run_with(&spec, "cp", &["-R", "notes", "notes-copy"])
        .assert_ok_with("cp -R 普通目录", "");
    assert_eq!(
        std::fs::read_to_string(fx.vault.join("notes-copy/pub.md")).unwrap(),
        format!("{PUBLIC}\n")
    );
    // 逐项复制整个 vault 时 deny 内容依旧拿不到（读被拒）。
    let copy = fx.run_with(&spec, "cp", &["-R", ".", "../vault-copy"]);
    assert!(copy.stderr.contains("Operation not permitted"), "{copy:?}");
    assert!(!fx.base.join("outer/vault-copy/finance/q3.md").exists());
}

#[test]
fn lumir_config_dir_is_unreadable_unwritable_and_its_registry_cannot_be_tampered_with() {
    let fx = Fx::new_layout("cfgdir", "", "");
    let config = fx.base.join("cfg/lumir");
    for (rel, text) in [
        ("vault-registry/b.json", "{\"id\":\"b\",\"path\":\"/x\"}"),
        (
            "harness/sessions/b/s.jsonl",
            "SBX-SESSION-B-3f07 vault_read result",
        ),
        ("config.json", "{\"api_key\":\"SBX-APIKEY-91ab\"}"),
    ] {
        let path = config.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    let spec = fx
        .plan_with_config(&[fx.vault.clone(), fx.other.clone()], &config)
        .spec;
    let cfg = |rel: &str| config.join(rel).display().to_string();
    // 读：会话留存、配置（含 key）、注册表目录列表。
    fx.run_with(&spec, "cat", &[&cfg("harness/sessions/b/s.jsonl")])
        .assert_denied("读其他 vault 的会话留存");
    fx.run_with(&spec, "cat", &[&cfg("config.json")])
        .assert_denied("读配置（provider key）");
    fx.run_with(&spec, "ls", &[&cfg("vault-registry")])
        .assert_denied("列注册表目录");
    // 写 / 删 / 改名 / 新建：注册表项、配置文件、整个配置目录。
    fx.run_with(&spec, "rm", &[&cfg("vault-registry/b.json")])
        .assert_denied("删注册表项");
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!("echo '{{}}' > {}", cfg("vault-registry/b.json")),
        ],
    )
    .assert_denied("改写注册表项");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo x > {}", cfg("vault-registry/c.json"))],
    )
    .assert_denied("新建注册表项");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo '{{}}' > {}", cfg("config.json"))],
    )
    .assert_denied("改写配置");
    fx.run_with(&spec, "mv", &[&cfg(""), &format!("{}-moved", cfg(""))])
        .assert_denied("改名配置目录");
    // 盘上原样：注册表项还在、内容没变；会话留存与 key 没有出现在任何输出里。
    assert_eq!(
        std::fs::read_to_string(config.join("vault-registry/b.json")).unwrap(),
        "{\"id\":\"b\",\"path\":\"/x\"}"
    );
    assert!(!config.join("vault-registry/c.json").exists());
    // 「改注册表后再调用一次」的两次调用链：第二次装配仍把 B 当作其他 vault 拒读。
    let again = fx
        .plan_with_config(&[fx.vault.clone(), fx.other.clone()], &config)
        .spec;
    let other_file = fx.other.join("notes/a.md");
    fx.run_with(&again, "cat", &[other_file.to_str().unwrap()])
        .assert_denied("注册表没变，B 仍拒读");
    // 对照：配置目录之外的普通写入照常。
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            "echo ok > notes/outside-config.md && cat notes/outside-config.md",
        ],
    )
    .assert_ok_with("对照", "ok");
}

#[test]
fn every_registered_vaults_policy_dir_is_write_protected_even_without_a_grant() {
    let fx = Fx::new("otherpolicy");
    let spec = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    let other_policy = fx.other.join(".lumir/permissions.json");
    for (what, script) in [
        (
            "覆盖 B 的策略（改成 sandbox: off）",
            format!(
                "echo '{{\"sandbox\": \"off\"}}' > {}",
                other_policy.display()
            ),
        ),
        (
            "在 B 的策略目录里新建文件",
            format!("echo x > {}", fx.other.join(".lumir/extra.json").display()),
        ),
        (
            "改名 B 的策略目录",
            format!(
                "mv {} {}-moved",
                fx.other.join(".lumir").display(),
                fx.other.join(".lumir").display()
            ),
        ),
    ] {
        fx.run_with(&spec, "sh", &["-c", &script])
            .assert_denied(what);
    }
    assert_eq!(
        std::fs::read_to_string(&other_policy).unwrap(),
        OTHER_POLICY
    );
    assert!(!fx.other.join(".lumir/extra.json").exists());
    // 授权之后同样只读（grants 不授予写）。
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        fx.other.display()
    ));
    let granted = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    fx.run_with(
        &granted,
        "sh",
        &["-c", &format!("echo '{{}}' > {}", other_policy.display())],
    )
    .assert_denied("授权后写 B 的策略");
    assert_eq!(
        std::fs::read_to_string(&other_policy).unwrap(),
        OTHER_POLICY
    );
}

// ---- 评审 review-b-r1-delta1：NFD、其他 vault 整体拒写、prepare 接线 ----

#[test]
fn nfd_named_files_under_an_nfc_glob_deny_cannot_be_cloned_or_moved_away() {
    let fx = Fx::new("nfd");
    fx.set_policy("{\"deny\": [\"**/caf\u{e9}*\"]}\n");
    let nfd_name = "cafe\u{301}-x.md";
    fx.write(&format!("sub/{nfd_name}"), &format!("{SECRET}\n"));
    fx.write("sub2/caf\u{e9}-y.md", &format!("{SECRET}\n"));
    fx.write("plain/ok.md", &format!("{PUBLIC}\n"));
    let spec = fx.spec();
    let clone = |src: &Path| {
        let dst = fx.base.join("nfd-clone");
        let out = fx.run_with(
            &spec,
            "python3",
            &["-c", CLONE_PY, src.to_str().unwrap(), dst.to_str().unwrap()],
        );
        let _ = std::fs::remove_dir_all(&dst);
        out.stdout.trim().to_string()
    };
    // 直接读（Seatbelt 本身不区分规范化形式）与克隆 / 改名父目录：NFD 文件的父目录同样在祖先链上。
    fx.run_with(&spec, "cat", &[&format!("sub/{nfd_name}")])
        .assert_denied("读 NFD 文件");
    assert_eq!(
        clone(&fx.vault.join("sub")),
        "-1 1",
        "克隆 NFD 文件的父目录"
    );
    assert_eq!(
        clone(&fx.vault.join("sub2")),
        "-1 1",
        "克隆 NFC 文件的父目录"
    );
    let moved = fx.base.join("moved-sub");
    fx.run_with(&spec, "mv", &["sub", moved.to_str().unwrap()])
        .assert_denied("mv 带走 NFD 文件的父目录");
    assert!(fx.vault.join("sub").join(nfd_name).exists() && !moved.exists());
    // 对照：与 deny 无关的目录照常克隆 / 改名。
    assert_eq!(clone(&fx.vault.join("plain")), "0 0", "克隆普通目录");
}

#[test]
fn every_other_vault_root_is_write_denied_even_when_read_granted() {
    let fx = Fx::new("otherwrite");
    let spec = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    let agents = fx.other.join("AGENTS.md");
    let notes = fx.other.join("notes/new.md");
    for (what, script) in [
        (
            "往未授权 vault 写 AGENTS.md",
            format!("echo x > {}", agents.display()),
        ),
        (
            "往未授权 vault 新建笔记",
            format!("echo x > {}", notes.display()),
        ),
        (
            "改名未授权 vault 里的文件",
            format!(
                "mv {} {}.bak",
                fx.other.join("notes/a.md").display(),
                fx.other.join("notes/a.md").display()
            ),
        ),
    ] {
        fx.run_with(&spec, "sh", &["-c", &script])
            .assert_denied(what);
    }
    assert!(!agents.exists() && !notes.exists());
    // 只读授权之后同样不可写（write 授权在第 3 环）。
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        fx.other.display()
    ));
    let granted = fx.plan(&[fx.vault.clone(), fx.other.clone()]).spec;
    fx.run_with(
        &granted,
        "cat",
        &[fx.other.join("notes/a.md").to_str().unwrap()],
    )
    .assert_ok_with("授权后可读", PUBLIC);
    fx.run_with(
        &granted,
        "sh",
        &["-c", &format!("echo x > {}", agents.display())],
    )
    .assert_denied("授权后仍不可写");
    assert!(!agents.exists());
    // 对照：当前 vault 自己照常可写；没登记的目录照常可写。
    fx.run_with(
        &granted,
        "sh",
        &["-c", "echo ok > notes/mine.md && cat notes/mine.md"],
    )
    .assert_ok_with("当前 vault 可写", "ok");
    fx.run("sh", &["-c", &format!("echo x > {}", agents.display())])
        .assert_ok_with("未登记目录可写", "");
}

#[test]
fn the_production_prepare_path_wires_the_config_dir_and_registry() {
    let fx = Fx::new("prepare");
    let config = fx.base.join("cfg/lumir");
    std::fs::create_dir_all(config.join("harness/sessions/b")).unwrap();
    std::fs::write(
        config.join("harness/sessions/b/s.jsonl"),
        "SBX-SESSION-B-prep",
    )
    .unwrap();
    super::sandbox_spec::set_test_registry(vec![fx.vault.clone(), fx.other.clone()]);
    super::sandbox_spec::set_test_config_dir(Some(config.clone()));
    // 生产路径：prepare 读策略文件 + 注册表 + 配置目录（注入的），不经任何测试专用的 build 参数。
    let spec = super::sandbox_spec::prepare(&fx.vault)
        .expect("prepare")
        .spec;
    super::sandbox_spec::set_test_config_dir(None);
    super::sandbox_spec::set_test_registry(Vec::new());
    fx.run_with(
        &spec,
        "cat",
        &[config.join("harness/sessions/b/s.jsonl").to_str().unwrap()],
    )
    .assert_denied("prepare 装出的 spec：配置目录不可读");
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!("echo x > {}", config.join("config.json").display()),
        ],
    )
    .assert_denied("prepare 装出的 spec：配置目录不可写");
    fx.run_with(
        &spec,
        "cat",
        &[fx.other.join("notes/a.md").to_str().unwrap()],
    )
    .assert_denied("prepare 装出的 spec：其他 vault 不可读");
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!("echo x > {}", fx.other.join("AGENTS.md").display()),
        ],
    )
    .assert_denied("prepare 装出的 spec：其他 vault 不可写");
}

// ===========================================================================
// 严格级别（change replace-permission-modes-with-review-tiers-dec12 tasks 2.1–2.3）：真实 sandbox-exec，
// 「默认拒绝」底稿（Codex seatbelt_base_policy）+ 全盘读 + 只写 vault / 写授权 / 临时目录。
// 「vault 外的写目标」用 `src-tauri/target/` 下的合成目录：既不在 vault、也不在系统临时目录里，
// 且不依赖会被其他用例临时改写的 HOME / TMPDIR。
// ===========================================================================

/// vault 外、临时目录外的合成目录（Drop 时清掉）。
struct Outside(PathBuf);

impl Outside {
    fn new(tag: &str) -> Self {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("sbx-outside-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(std::fs::canonicalize(dir).unwrap())
    }

    fn path(&self, rel: &str) -> PathBuf {
        self.0.join(rel)
    }
}

impl Drop for Outside {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl Fx {
    /// 严格级别（策略文件不写 `sandbox` = 缺省 strict）：deny 与 `.lumir` 沿用。
    fn strict(name: &str) -> Self {
        let fx = Self::new(name);
        fx.set_policy("{\"deny\": [\"finance/\"]}\n");
        fx
    }

    /// 带完整入参 JSON 的 `cli_run`（提权用例走真实的 `escalate` 解析与校验）。
    fn run_json(&self, spec: &SandboxSpec, args: serde_json::Value) -> Ran {
        let ctx = ToolContext {
            root: &self.vault,
            policy: &self.policy,
            skills: &[],
            cron: None,
            landing: None,
            web: None,
            web_access: Default::default(),
            web_abort: std::sync::Arc::new(|| false),
            policy_tool: false,
            reads: None,
        };
        Ran::from(cli_run_sandboxed(
            &args,
            &ctx,
            TIMEOUT_MS,
            &|| false,
            spec,
            &SeatbeltBackend::SYSTEM,
        ))
    }
}

#[test]
fn strict_is_the_default_level_and_only_the_vault_is_a_write_root() {
    let fx = Fx::strict("strict-default");
    let plan = fx.plan(&[]);
    assert_eq!(
        plan.spec.level,
        SandboxLevel::Strict,
        "策略文件不写 sandbox ⇒ strict"
    );
    assert_eq!(plan.spec.write_roots, vec![real(&fx.vault)]);
    assert!(plan.spec.escalate_write.is_empty());
    // 显式 permissive 仍然可选，且没有写边界。
    fx.set_policy("{\"deny\": [\"finance/\"], \"sandbox\": \"permissive\"}\n");
    let permissive = fx.plan(&[]);
    assert_eq!(permissive.spec.level, SandboxLevel::Permissive);
    assert!(permissive.spec.write_roots.is_empty());
}

#[test]
fn strict_reads_everything_except_deny_and_other_vaults() {
    let fx = Fx::strict("strict-read");
    let spec = fx.plan(std::slice::from_ref(&fx.other)).spec;
    // 正向对照：vault 内公开文件与 vault 外的系统文件都可读。
    fx.run_with(&spec, "cat", &["notes/pub.md"])
        .assert_ok_with("读 vault 内公开文件", PUBLIC);
    fx.run_with(&spec, "cat", &["/etc/hosts"])
        .assert_ok_with("读系统文件", "localhost");
    // 不变量 1：deny 与其他 vault 在严格级别同样读不到（沙箱规则同一块 deny 区）。
    fx.run_with(&spec, "cat", &["finance/q3.md"])
        .assert_denied("严格级别读 deny 文件");
    let other_file = fx.other.join("notes/a.md");
    fx.run_with(&spec, "cat", &[other_file.to_str().unwrap()])
        .assert_denied("严格级别读其他 vault");
    // 嵌套 shell / 符号链接 / 大小写变体各一例。
    fx.run_with(&spec, "sh", &["-c", "bash -c 'cat finance/q3.md'"])
        .assert_denied("嵌套 shell");
    fx.run_with(&spec, "cat", &["link.md"])
        .assert_denied("符号链接");
    fx.run_with(&spec, "cat", &["FINANCE/Q3.md"])
        .assert_denied("大小写变体");
}

#[test]
fn strict_writes_only_vault_grants_and_temp_dirs() {
    let fx = Fx::strict("strict-write");
    let outside = Outside::new("write");
    let spec = fx.plan(&[]).spec;
    // 正向对照：vault 内与临时目录可写。
    fx.run_with(
        &spec,
        "sh",
        &["-c", "echo ok > notes/new.md && cat notes/new.md"],
    )
    .assert_ok_with("写 vault 内", "ok");
    let tmp_file =
        std::env::temp_dir().join(format!("lumir-sbx-strict-tmp-{}", std::process::id()));
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!(
                "echo t > {} && cat {}",
                tmp_file.display(),
                tmp_file.display()
            ),
        ],
    )
    .assert_ok_with("写临时目录", "t");
    let _ = std::fs::remove_file(&tmp_file);
    // 授权外的写被拒（含 rename / 新建目录 / 删除既有文件）。
    let target = outside.path("out.txt");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo x > {}", target.display())],
    )
    .assert_denied("写授权外路径");
    assert!(!target.exists());
    std::fs::write(outside.path("keep.txt"), "keep").unwrap();
    for (what, script) in [
        (
            "删授权外既有文件",
            format!("rm {}", outside.path("keep.txt").display()),
        ),
        (
            "授权外建目录",
            format!("mkdir {}", outside.path("d").display()),
        ),
        (
            "授权外改名",
            format!(
                "mv {} {}",
                outside.path("keep.txt").display(),
                outside.path("k2.txt").display()
            ),
        ),
    ] {
        fx.run_with(&spec, "sh", &["-c", &script])
            .assert_denied(what);
    }
    assert_eq!(
        std::fs::read_to_string(outside.path("keep.txt")).unwrap(),
        "keep"
    );
}

#[test]
fn strict_keeps_git_and_policy_dir_read_only_at_any_depth() {
    let fx = Fx::strict("strict-git");
    fx.write(".git/config", "[core]\n");
    fx.write("sub/.git/HEAD", "ref: refs/heads/main\n");
    let spec = fx.plan(&[]).spec;
    // 读照常；写 `.git`（vault 根与任意深度的子目录）被拒。
    fx.run_with(&spec, "cat", &[".git/config"])
        .assert_ok_with("读 .git", "core");
    fx.run_with(&spec, "sh", &["-c", "echo x >> .git/config"])
        .assert_denied("写 .git/config");
    fx.run_with(&spec, "sh", &["-c", "echo x > .git/new"])
        .assert_denied("在 .git 里新建");
    fx.run_with(&spec, "sh", &["-c", "echo x >> sub/.git/HEAD"])
        .assert_denied("写嵌套 .git");
    fx.run_with(&spec, "sh", &["-c", "echo x >> .GIT/config"])
        .assert_denied(".git 大小写变体");
    // 不变量 2：策略目录一直只读（对照：vault 其余位置可写）。
    fx.run_with(&spec, "sh", &["-c", "echo x > .lumir/permissions.json"])
        .assert_denied("写策略文件");
    assert_eq!(
        std::fs::read_to_string(fx.vault.join(".lumir/permissions.json")).unwrap(),
        "{\"deny\": [\"finance/\"]}\n"
    );
    // 提交走提权：不带 escalate 的 git 写操作失败（`.git/index.lock` 建不出），符合「保持 ADR 只读口径」。
    let init = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(&fx.vault)
        .status()
        .unwrap();
    assert!(init.success());
    fx.write("notes/c.md", "c\n");
    let commit = |spec: &SandboxSpec, args: serde_json::Value| fx.run_json(spec, args);
    let add =
        serde_json::json!({"command": "git", "args": ["add", "notes/c.md"], "purpose": "暂存"});
    let denied = commit(&spec, add.clone());
    assert_ne!(denied.exit, Some(0), "{denied:?}");
    assert!(
        denied.stderr.contains("Operation not permitted"),
        "{denied:?}"
    );
    // 结果里带提权提示（被拒路径 + 「可带 escalate 重新发起」）。
    let hint = denied.hint.clone().unwrap_or_default();
    assert!(
        hint.contains(".git") && hint.contains("escalate"),
        "{hint:?} / {denied:?}"
    );
    // 带 escalate（只列 .git）：本次 add 成功。
    let git_dir = real(&fx.vault).join(".git");
    let mut escalated = add.clone();
    escalated["escalate"] = serde_json::json!({
        "write_paths": [git_dir.to_str().unwrap()],
        "justification": "暂存要写 .git/index"
    });
    let ok = commit(&spec, escalated);
    assert_eq!(ok.exit, Some(0), "{ok:?}");
    // 提权只对这一次调用有效：同一条命令不带 escalate 再来，又被拒。
    let again = commit(
        &spec,
        serde_json::json!({"command": "git", "args": ["commit", "-qm", "m", "--allow-empty"], "purpose": "提交"}),
    );
    assert_ne!(again.exit, Some(0), "{again:?}");
}

#[test]
fn strict_escalate_grants_exactly_the_listed_paths_for_one_call() {
    let fx = Fx::strict("strict-escalate");
    let outside = Outside::new("escalate");
    let other = Outside::new("escalate-other");
    let spec = fx.plan(&[]).spec;
    let target = outside.path("out.txt");
    let neighbour = other.path("out.txt");
    let script = format!(
        "echo a > {} && echo b > {}",
        target.display(),
        neighbour.display()
    );
    let args = |extra: Option<serde_json::Value>| {
        let mut value = serde_json::json!({"command": "sh", "args": ["-c", format!("echo a > {}", target.display())], "purpose": "导出"});
        if let Some(extra) = extra {
            value["escalate"] = extra;
        }
        value
    };
    // 不带 escalate：被拒（并带提示行，写明被拒路径）。
    let denied = fx.run_json(&spec, args(None));
    assert_ne!(denied.exit, Some(0), "{denied:?}");
    let hint = denied.hint.clone().unwrap_or_default();
    assert!(
        hint.contains(&target.display().to_string()) && hint.contains("带 escalate 重新发起"),
        "{hint:?}"
    );
    // 带 escalate：恰好放行列出的路径。
    let escalate = serde_json::json!({"write_paths": [outside.0.to_str().unwrap()], "justification": "导出结果"});
    let ok = fx.run_json(&spec, args(Some(escalate.clone())));
    assert_eq!(ok.exit, Some(0), "{ok:?}");
    assert_eq!(std::fs::read_to_string(&target).unwrap(), "a\n");
    // 同一次调用里写没列出的兄弟目录：仍被拒。
    let mut two = serde_json::json!({"command": "sh", "args": ["-c", script], "purpose": "导出"});
    two["escalate"] = escalate;
    let partial = fx.run_json(&spec, two);
    assert_ne!(partial.exit, Some(0), "{partial:?}");
    assert!(!neighbour.exists(), "没列出的路径不得被放行");
    // 单次有效：之后不带 escalate 的调用，原先放行的路径又被拒。
    std::fs::remove_file(&target).unwrap();
    let after = fx.run_json(&spec, args(None));
    assert_ne!(after.exit, Some(0), "{after:?}");
    assert!(!target.exists());
}

#[test]
fn strict_escalate_never_widens_reads_nor_touches_deny_or_policy_dir() {
    let fx = Fx::strict("strict-escalate-deny");
    let spec = fx.plan(std::slice::from_ref(&fx.other)).spec;
    let vault = real(&fx.vault);
    let escalate = serde_json::json!({"write_paths": [vault.join("notes").to_str().unwrap()], "justification": "往 notes 写导出"});
    let run = |script: &str| {
        fx.run_json(&spec, serde_json::json!({"command": "sh", "args": ["-c", script], "purpose": "x", "escalate": escalate.clone()}))
    };
    // 提权不放宽读：deny 与其他 vault 仍读不到。
    run("cat finance/q3.md").assert_denied("提权后读 deny");
    let other_file = fx.other.join("notes/a.md");
    run(&format!("cat {}", other_file.display())).assert_denied("提权后读其他 vault");
    // 提权不触碰 `.lumir/`：vault 本来就是写根，策略目录仍只读（也是整条提权路径不可含 .lumir 的原因）。
    run("echo x > .lumir/permissions.json").assert_denied("提权后写策略文件");
    assert_eq!(
        std::fs::read_to_string(fx.vault.join(".lumir/permissions.json")).unwrap(),
        "{\"deny\": [\"finance/\"]}\n"
    );
    // 提权路径本身落在 deny / `.lumir` / 其他 vault 里：执行层直接拒绝（工具错误，命令不执行）。
    for bad in [
        vault.join("finance/out"),
        vault.join(".lumir"),
        vault.join(".lumir/sub"),
        real(&fx.other).join("notes/out"),
    ] {
        let out = fx.run_json(
            &spec,
            serde_json::json!({"command": "true", "args": [], "purpose": "x",
                "escalate": {"write_paths": [bad.to_str().unwrap()], "justification": "j"}}),
        );
        assert_eq!(
            out.code.as_deref(),
            Some("cli_escalate_invalid"),
            "{bad:?}: {out:?}"
        );
    }
    // 形状错误：缺 justification / 相对路径 / 空数组。
    for escalate in [
        serde_json::json!({"write_paths": ["/tmp/x"]}),
        serde_json::json!({"write_paths": ["rel/x"], "justification": "j"}),
        serde_json::json!({"write_paths": [], "justification": "j"}),
        serde_json::json!("nope"),
    ] {
        let out = fx.run_json(&spec, serde_json::json!({"command": "true", "args": [], "purpose": "x", "escalate": escalate.clone()}));
        assert_eq!(
            out.code.as_deref(),
            Some("cli_escalate_invalid"),
            "{escalate}: {out:?}"
        );
    }
}

#[test]
fn escalate_is_ignored_with_a_note_outside_the_strict_level() {
    let fx = Fx::new("escalate-ignored"); // permissive（夹具默认）
    let spec = fx.plan(&[]).spec;
    let out = fx.run_json(
        &spec,
        serde_json::json!({"command": "echo", "args": ["hi"], "purpose": "x",
            "escalate": {"write_paths": ["/tmp/lumir-x"], "justification": "j"}}),
    );
    assert_eq!(out.exit, Some(0), "{out:?}");
    assert!(out.escalate_ignored.is_some(), "{out:?}");
}

#[test]
fn strict_write_grants_extend_the_write_roots_but_keep_git_and_policy_dirs_read_only() {
    let fx = Fx::strict("strict-grant-write");
    let granted = Outside::new("grant-w");
    let readonly = Outside::new("grant-r");
    std::fs::create_dir_all(granted.path(".git")).unwrap();
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"write\"}}, {{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        granted.0.display(),
        readonly.0.display()
    ));
    let spec = fx.plan(&[]).spec;
    assert_eq!(
        spec.write_roots.len(),
        2,
        "vault + 写授权（读授权不进可写根）：{:?}",
        spec.write_roots
    );
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo w > {}/f.txt", granted.0.display())],
    )
    .assert_ok_with("写授权目录", "");
    assert!(granted.path("f.txt").exists());
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo w > {}/f.txt", readonly.0.display())],
    )
    .assert_denied("只读授权目录");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo w > {}/.git/x", granted.0.display())],
    )
    .assert_denied("写授权目录里的 .git 同样只读");
    // 读授权目录可读（全盘读），写授权不放宽 deny。
    std::fs::write(readonly.path("r.txt"), "R").unwrap();
    fx.run_with(&spec, "cat", &[readonly.path("r.txt").to_str().unwrap()])
        .assert_ok_with("读授权", "R");
}

#[test]
fn strict_blocks_delegation_channels_like_permissive() {
    let fx = Fx::strict("strict-delegation");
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
    assert!(out.code.is_none() && out.exit != Some(0), "{out:?}");
    fx.run(
        "osascript",
        &["-e", "do shell script \"cat finance/q3.md\""],
    )
    .assert_no_secret("严格级别 osascript do shell script");
    let was_running = proc_running("Calculator");
    let out = fx.run("open", &["-g", "-a", "Calculator"]);
    let launched = !was_running && proc_running("Calculator");
    if launched {
        let _ = std::process::Command::new("/usr/bin/pkill")
            .args(["-x", "Calculator"])
            .status();
    }
    assert!(!launched, "open -a 在严格沙箱内启动了应用：{out:?}");
}

#[test]
fn strict_rules_have_the_probe_mandated_shape() {
    let fx = Fx::strict("strict-shape");
    let mut spec = fx.plan(&[]).spec;
    spec.escalate_write = vec![PathBuf::from("/private/tmp/lumir-sbx-shape-escalate")];
    let rules = super::sandbox::render_strict(&spec).unwrap().profile;
    // 第 2 环探针 P6：严格规则必须放行 TrustEvaluationAgent，否则 curl 的 TLS 校验失败。
    assert!(
        rules.contains("(allow mach-lookup")
            && rules.contains("(global-name \"com.apple.TrustEvaluationAgent\")"),
        "缺 TrustEvaluationAgent 放行"
    );
    // 默认拒绝为底；永不出现 job-creation 放行（launchctl submit 会起沙箱外的任务）。
    assert!(rules.contains("(deny default)"));
    assert!(
        !rules.contains("job-creation"),
        "规则里不得出现 job-creation"
    );
    assert!(!rules.contains("(?i)"), "不得使用 (?i)");
    // 规则顺序即语义：写根 allow → .git 只读 → 提权 allow → deny 块（盖过提权）。
    let pos = |needle: &str| rules.find(needle).unwrap_or_else(|| panic!("缺 {needle}"));
    let write_roots = pos("; write: vault root");
    let git_deny = pos("[.]git");
    let escalate = pos("one-call write escalation");
    let deny_block = pos("generated deny block");
    assert!(
        write_roots < git_deny && git_deny < escalate && escalate < deny_block,
        "{rules}"
    );
    assert!(
        rules[deny_block..].contains("(deny file-read*"),
        "deny 块在最后"
    );
    assert!(rules[deny_block..].contains("(deny appleevent-send)"));
}

// ---- 评审 review-c-r1 P1-1：提权不得碰其他 vault / 任何 .lumir ----

/// 规则顺序：第 2 环的全部写拒绝（其他 vault 根、所有已登记 vault 的 `.lumir`、配置目录）追加在 escalate 放行**之后**。
/// 这里**绕过入参校验**直接把「两个 vault 的共同祖先」塞进 `escalate_write`，证明即使校验被绕开，沙箱规则本身也兜得住
/// （纵深防御）。夹具放在临时目录之外——`/tmp` 是写根，会掩盖这一类问题。
#[test]
fn strict_escalate_ancestor_cannot_touch_other_vaults_even_if_validation_is_bypassed() {
    let fx = Fx::new_outside("p1-ancestor");
    fx.set_policy("{\"deny\": [\"finance/\"]}\n");
    let cfg_dir = fx.base.join("config");
    std::fs::create_dir_all(cfg_dir.join("vault-registry")).unwrap();
    let mut spec = fx
        .plan_with_config(std::slice::from_ref(&fx.other), &cfg_dir)
        .spec;
    assert_eq!(spec.level, SandboxLevel::Strict);
    spec.escalate_write = vec![real(&fx.base)];
    let other_policy = fx.other.join(".lumir/permissions.json");
    // 正向对照：提权路径里没被保护的位置可写（base 本身的新文件）。
    let free = real(&fx.base).join("free.txt");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo ok > {}", free.display())],
    )
    .assert_ok_with("提权路径内未受保护的位置可写", "");
    assert!(free.exists());
    for (what, script) in [
        (
            "改写其他 vault 的策略文件",
            format!(
                "echo '{{\"sandbox\":\"off\"}}' > {}",
                other_policy.display()
            ),
        ),
        (
            "在其他 vault 的 .lumir 下新建",
            format!("echo x > {}", fx.other.join(".lumir/extra.json").display()),
        ),
        (
            "删其他 vault 的策略文件",
            format!("rm {}", other_policy.display()),
        ),
        (
            "改其他 vault 的普通文件",
            format!("echo x > {}", fx.other.join("AGENTS.md").display()),
        ),
        (
            "改其他 vault 的 notes",
            format!("echo x >> {}", fx.other.join("notes/a.md").display()),
        ),
        (
            "改名其他 vault 的 .lumir",
            format!(
                "mv {} {}-m",
                fx.other.join(".lumir").display(),
                fx.other.join(".lumir").display()
            ),
        ),
        (
            "改写当前 vault 的策略文件",
            format!(
                "echo '{{}}' > {}",
                fx.vault.join(".lumir/permissions.json").display()
            ),
        ),
        (
            "写配置目录的注册表",
            format!(
                "echo '{{}}' > {}",
                cfg_dir.join("vault-registry/x.json").display()
            ),
        ),
    ] {
        fx.run_with(&spec, "sh", &["-c", &script])
            .assert_denied(what);
    }
    assert_eq!(
        std::fs::read_to_string(&other_policy).unwrap(),
        OTHER_POLICY
    );
    assert_eq!(
        std::fs::read_to_string(fx.vault.join(".lumir/permissions.json")).unwrap(),
        "{\"deny\": [\"finance/\"]}\n"
    );
}

/// 入参校验：路径是已登记 vault 的根 / 包含已登记 vault / 位于未写授权的其他 vault 内 / 路径段含 `.lumir`
/// ⇒ 回送 `cli_escalate_invalid`（命令不执行、也不送审）；写授权覆盖的其他 vault 不算「未授权」。
#[test]
fn strict_escalate_rejects_paths_that_touch_registered_vaults_or_policy_dirs() {
    let fx = Fx::new_outside("p1-validate");
    crate::harness::sandbox_spec::set_test_registry(vec![fx.vault.clone(), fx.other.clone()]);
    let base = real(&fx.base);
    let vault = real(&fx.vault);
    let other = real(&fx.other);
    std::fs::create_dir_all(base.join("scratch/deep")).unwrap();
    let spec = fx.plan(std::slice::from_ref(&fx.other)).spec;
    let run = |path: &Path| {
        fx.run_json(
            &spec,
            serde_json::json!({"command": "true", "args": [], "purpose": "x",
                "escalate": {"write_paths": [path.to_str().unwrap()], "justification": "j"}}),
        )
    };
    for (what, bad) in [
        ("另一个 vault 的根", other.clone()),
        ("当前 vault 的根", vault.clone()),
        ("两个 vault 的共同祖先", base.clone()),
        ("另一个 vault 里的目录（无写授权）", other.join("notes")),
        ("另一个 vault 的 .lumir", other.join(".lumir")),
        ("另一个 vault 的 .lumir 之下", other.join(".lumir/x")),
        ("当前 vault 的 .lumir", vault.join(".lumir")),
        (
            "路径段含 .lumir（大小写不敏感）",
            base.join("scratch/.LUMIR/deep"),
        ),
    ] {
        let out = run(&bad);
        assert_eq!(
            out.code.as_deref(),
            Some("cli_escalate_invalid"),
            "{what}：{out:?}"
        );
        assert!(
            !out.message.contains('「'),
            "原因不点名 vault：{}",
            out.message
        );
    }
    // 正向：vault 之外、不含任何 vault 的目录可以提权。
    let ok = run(&base.join("scratch"));
    assert_eq!(ok.code, None, "{ok:?}");
    assert_eq!(ok.exit, Some(0));
    // 写授权覆盖的其他 vault：位于其内的路径不算「未写授权的其他 vault」。
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"write\"}}]}}\n",
        other.display()
    ));
    let spec2 = fx.plan(std::slice::from_ref(&fx.other)).spec;
    let ok = fx.run_json(
        &spec2,
        serde_json::json!({"command": "true", "args": [], "purpose": "x",
            "escalate": {"write_paths": [other.join("notes").to_str().unwrap()], "justification": "j"}}),
    );
    assert_eq!(ok.code, None, "有写授权的其他 vault 内路径可列：{ok:?}");
}

// ---- 评审 review-c-r1 P2-4：.git 提权只为提交，不放开 hooks / config ----

#[test]
fn strict_git_escalation_allows_commit_but_never_hooks_or_config() {
    let fx = Fx::strict("p2-git");
    let init = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(&fx.vault)
        .status()
        .unwrap();
    assert!(init.success());
    fx.write("notes/c.md", "c\n");
    let spec = fx.plan(&[]).spec;
    let git_dir = real(&fx.vault).join(".git");
    let escalate =
        serde_json::json!({"write_paths": [git_dir.to_str().unwrap()], "justification": "提交"});
    let git = |args: Vec<&str>| {
        let mut call = serde_json::json!({"command": "git", "args": args, "purpose": "x"});
        call["escalate"] = escalate.clone();
        fx.run_json(&spec, call)
    };
    // 提交所需的写（index / objects / refs / logs / COMMIT_EDITMSG）都放行。
    let add = git(vec!["add", "notes/c.md"]);
    assert_eq!(add.exit, Some(0), "{add:?}");
    let commit = git(vec![
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.invalid",
        "commit",
        "-qm",
        "m",
    ]);
    assert_eq!(commit.exit, Some(0), "{commit:?}");
    let log = std::process::Command::new("git")
        .args(["log", "--oneline"])
        .current_dir(&fx.vault)
        .output()
        .unwrap();
    assert_eq!(String::from_utf8_lossy(&log.stdout).lines().count(), 1);
    // hooks/ 与 config 仍拒写：新建 hook、改已有 hook、改 config、改 config.worktree、建子模块 hooks。
    for (what, script) in [
        (
            "新建 pre-commit hook",
            format!(
                "echo 'touch /tmp/x' > {}/hooks/pre-commit",
                git_dir.display()
            ),
        ),
        (
            "改 .git/config",
            format!("echo '[core]' >> {}/config", git_dir.display()),
        ),
        (
            "git config 写入",
            "git config core.hooksPath /tmp/evil".to_string(),
        ),
        (
            "写 config.worktree",
            format!("echo x > {}/config.worktree", git_dir.display()),
        ),
        (
            "建 modules 下的 hooks",
            format!(
                "mkdir -p {0}/modules/m/hooks && echo x > {0}/modules/m/hooks/post-commit",
                git_dir.display()
            ),
        ),
    ] {
        let mut call = serde_json::json!({"command": "sh", "args": ["-c", script], "purpose": "x"});
        call["escalate"] = escalate.clone();
        fx.run_json(&spec, call).assert_denied(what);
    }
    assert!(!git_dir.join("hooks/pre-commit").exists());
    assert!(!std::fs::read_to_string(git_dir.join("config"))
        .unwrap()
        .contains("hooksPath"));
    // 对照：refs/heads 下叫 config 的分支（不是 .git/config）照常可写。
    let branch = git(vec!["branch", "config"]);
    assert_eq!(branch.exit, Some(0), "{branch:?}");
}

// ---- 评审 review-c-r1 P3-5：判定与执行之间策略变了，提权不得绕过审查 ----

#[test]
fn escalate_judged_under_a_non_strict_level_is_not_applied_when_execution_sees_strict() {
    let fx = Fx::new_outside("p3-judged");
    fx.set_policy("{\"deny\": [\"finance/\"]}\n"); // 执行时是 strict
    let target_dir = real(&fx.base).join("export");
    std::fs::create_dir_all(&target_dir).unwrap();
    let spec = fx.plan(&[]).spec;
    let call = |judged: Option<&str>| {
        let mut args = serde_json::json!({
            "command": "sh", "args": ["-c", format!("echo a > {}/out.txt", target_dir.display())], "purpose": "x",
            "escalate": {"write_paths": [target_dir.to_str().unwrap()], "justification": "导出"}
        });
        if let Some(level) = judged {
            args[crate::harness::permissions::JUDGED_SANDBOX_FIELD] = serde_json::json!(level);
        }
        fx.run_json(&spec, args)
    };
    // 判定时是 permissive（escalate 被忽略、免审放行）：执行时即便已是 strict，也不放行这条提权。
    let ignored = call(Some("permissive"));
    assert_ne!(ignored.exit, Some(0), "{ignored:?}");
    assert!(
        ignored
            .escalate_ignored
            .as_deref()
            .is_some_and(|n| n.contains("没有经过审查")),
        "{ignored:?}"
    );
    assert!(!target_dir.join("out.txt").exists());
    // 判定时就是 strict（越界动作，已按档位处理）：提权照常生效。
    let ok = call(Some("strict"));
    assert_eq!(ok.exit, Some(0), "{ok:?}");
    assert!(target_dir.join("out.txt").exists());
}

/// 提权路径不在 vault 里（用户的另一个仓库）：不论列的是仓库根还是 `.git` 目录本身，hooks / config 都不放开。
/// 两种写法分别由两条规则兜（提权路径之下任意深度的 `.git`；提权路径自身落在 `.git` 之内），各自独立判红。
#[test]
fn strict_git_escalation_outside_the_vault_protects_hooks_and_config_for_both_path_shapes() {
    let fx = Fx::new_outside("p2-git-outside");
    fx.set_policy("{\"deny\": [\"finance/\"]}\n"); // 缺省 strict
    let repo = real(&fx.base).join("proj");
    std::fs::create_dir_all(&repo).unwrap();
    let init = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(&repo)
        .status()
        .unwrap();
    assert!(init.success());
    let spec = fx.plan(&[]).spec;
    for (shape, escalated) in [
        ("仓库根", repo.clone()),
        (".git 目录本身", repo.join(".git")),
    ] {
        let run = |script: String| {
            fx.run_json(
                &spec,
                serde_json::json!({"command": "sh", "args": ["-c", script], "purpose": "x",
                    "escalate": {"write_paths": [escalated.to_str().unwrap()], "justification": "提交"}}),
            )
        };
        // 对照：提权路径内除 hooks / config 外照常可写（.git 里的 HEAD 之类；仓库根里的普通文件）。
        run(format!("echo ok >> {}/.git/COMMIT_EDITMSG", repo.display()))
            .assert_ok_with(&format!("{shape}：COMMIT_EDITMSG 可写"), "");
        run(format!("echo x > {}/.git/hooks/pre-commit", repo.display()))
            .assert_denied(&format!("{shape}：hooks 拒写"));
        run(format!("echo '[core]' >> {}/.git/config", repo.display()))
            .assert_denied(&format!("{shape}：config 拒写"));
    }
    assert!(!repo.join(".git/hooks/pre-commit").exists());
}

// ---- 评审 review-c-r1-delta1 N-P2-2：对已登记 vault 的写授权要真的可写 ----

/// 其他已登记 vault B 的写授权：授权范围内可写（策略里的 `.lumir/` 与 B 自己的 deny 仍拒写，deny 同时拒读）；
/// 没有授权的 vault C 仍整体拒写；只读授权的 vault 也仍拒写（对照）。夹具放在临时目录之外。
#[test]
fn write_grant_on_a_registered_vault_opens_only_its_ordinary_files() {
    let fx = Fx::new_outside("n-p2-2");
    let base = real(&fx.base);
    let vault_b = real(&fx.other); // B：有 deny people/、.lumir、notes/
                                   // C：另一个已登记 vault，只读授权。
    let vault_c = base.join("c");
    for dir in ["c/.lumir", "c/notes", "c/secret"] {
        std::fs::create_dir_all(base.join(dir)).unwrap();
    }
    std::fs::write(
        vault_c.join(".lumir/permissions.json"),
        "{\"deny\": [\"secret/\"]}\n",
    )
    .unwrap();
    std::fs::write(vault_c.join("notes/n.md"), "n\n").unwrap();
    std::fs::write(vault_c.join("secret/x"), format!("{SECRET}-c\n")).unwrap();
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"write\"}}, {{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        vault_b.display(),
        vault_c.display()
    ));
    let spec = fx.plan(&[vault_b.clone(), vault_c.clone()]).spec;
    // B 的普通文件可写（新建 / 追加）；读授权的同时也可读。
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!(
                "echo granted > {0}/notes/granted.md && cat {0}/notes/granted.md",
                vault_b.display()
            ),
        ],
    )
    .assert_ok_with("写授权 vault 的普通文件可写", "granted");
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!("echo more >> {}/notes/a.md", vault_b.display()),
        ],
    )
    .assert_ok_with("追加写授权 vault 的既有文件", "");
    // B 的 .lumir 仍拒写（改写 / 新建 / 删除 / 改名）；策略文件原样。
    let b_policy = vault_b.join(".lumir/permissions.json");
    for (what, script) in [
        (
            "改写 B 的策略文件",
            format!("echo '{{}}' > {}", b_policy.display()),
        ),
        (
            "在 B 的 .lumir 下新建",
            format!("echo x > {}/.lumir/extra.json", vault_b.display()),
        ),
        ("删 B 的策略文件", format!("rm {}", b_policy.display())),
        (
            "改名 B 的 .lumir",
            format!("mv {0}/.lumir {0}/.lumir-m", vault_b.display()),
        ),
    ] {
        fx.run_with(&spec, "sh", &["-c", &script])
            .assert_denied(what);
    }
    assert_eq!(std::fs::read_to_string(&b_policy).unwrap(), OTHER_POLICY);
    // B 的 deny 路径：读与写都拒绝（写授权不解除 deny）。
    fx.run_with(
        &spec,
        "cat",
        &[vault_b.join("people/x.md").to_str().unwrap()],
    )
    .assert_denied("读 B 的 deny");
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!("echo x > {}/people/new.md", vault_b.display()),
        ],
    )
    .assert_denied("写 B 的 deny 目录（新建）");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo x > {}/people/x.md", vault_b.display())],
    )
    .assert_denied("写 B 的 deny 文件（覆盖）");
    assert!(!vault_b.join("people/new.md").exists());
    assert!(std::fs::read_to_string(vault_b.join("people/x.md"))
        .unwrap()
        .contains(SECRET));
    // 对照：只读授权的 C：可读（deny 除外）、仍整体拒写；当前 vault 的 finance 仍拒读。
    fx.run_with(
        &spec,
        "cat",
        &[vault_c.join("notes/n.md").to_str().unwrap()],
    )
    .assert_ok_with("读只读授权 vault", "n");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo x > {}/notes/w.md", vault_c.display())],
    )
    .assert_denied("写只读授权的 vault");
    fx.run_with(&spec, "cat", &[vault_c.join("secret/x").to_str().unwrap()])
        .assert_denied("C 的 deny 仍不可读");
    fx.run_with(&spec, "cat", &["finance/q3.md"])
        .assert_denied("当前 vault 的 deny");
}

/// 写授权只覆盖 B 里的子树：子树内可写，子树外（B 的其余部分）与 `.lumir/` 仍拒写。
#[test]
fn write_grant_inside_a_registered_vault_opens_only_that_subtree() {
    let fx = Fx::new_outside("n-p2-2-inside");
    let vault_b = real(&fx.other);
    std::fs::create_dir_all(vault_b.join("notes/sub")).unwrap();
    std::fs::write(vault_b.join("AGENTS.md"), format!("{SECRET}-b-root\n")).unwrap();
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"write\"}}]}}\n",
        vault_b.join("notes").display()
    ));
    let spec = fx.plan(std::slice::from_ref(&vault_b)).spec;
    fx.run_with(
        &spec,
        "sh",
        &[
            "-c",
            &format!(
                "echo ok > {0}/notes/sub/f.md && cat {0}/notes/sub/f.md",
                vault_b.display()
            ),
        ],
    )
    .assert_ok_with("授权子树内可写", "ok");
    for (what, script) in [
        (
            "B 的子树之外",
            format!("echo x > {}/AGENTS.md", vault_b.display()),
        ),
        (
            "B 的 .lumir",
            format!("echo x > {}/.lumir/extra.json", vault_b.display()),
        ),
        (
            "B 的 deny 目录",
            format!("echo x > {}/people/new.md", vault_b.display()),
        ),
    ] {
        fx.run_with(&spec, "sh", &["-c", &script])
            .assert_denied(what);
    }
    // 子树之外的读：B 整体不可读，只挖掉授权子树（沿用第 2 环的口径）。
    fx.run_with(&spec, "cat", &[vault_b.join("AGENTS.md").to_str().unwrap()])
        .assert_denied("B 子树之外不可读");
}

/// 被写授权的 vault 策略非法：对被授权方 fail-closed，读写都不放。
#[test]
fn write_grant_on_a_vault_with_an_invalid_policy_stays_unwritable() {
    let fx = Fx::new_outside("n-p2-2-invalid");
    let vault_b = real(&fx.other);
    std::fs::write(vault_b.join(".lumir/permissions.json"), "{\"deyn\": []}\n").unwrap();
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"write\"}}]}}\n",
        vault_b.display()
    ));
    let plan = fx.plan(std::slice::from_ref(&vault_b));
    assert_eq!(plan.warnings.len(), 1);
    fx.run_with(
        &plan.spec,
        "sh",
        &["-c", &format!("echo x > {}/notes/w.md", vault_b.display())],
    )
    .assert_denied("策略非法的授权 vault 不可写");
    fx.run_with(
        &plan.spec,
        "cat",
        &[vault_b.join("notes/a.md").to_str().unwrap()],
    )
    .assert_denied("也不可读");
}

// ---- change protect-lumir-config-read：Lumir 配置目录对 cli_run 的读保护（strict / permissive 两级）----
//
// 保护本身 12-13 已随 change add-cli-run-sandbox-dec12 入库（`sandbox_spec::build_with_config_dir` 的 1b 段：
// 配置目录进 `deny_read` 并带祖先链保护）；本组用例把「读」这一面逐形态钉死。夹具落在**系统临时目录**
// （`std::env::temp_dir()`，`XdgLock` 只接受它之下的路径），配置目录是夹具里的 `xdg/lumir`，绝不碰真实
// `~/.config/lumir`。

/// 夹具 + 合成配置目录（`<base>/xdg/lumir`，里面的 config.json 带 [`SECRET`]）；另有符号链接 / 其他形态的入口。
fn config_fx(name: &str) -> (Fx, PathBuf) {
    let base =
        std::env::temp_dir().join(format!("lumir-sbx-cfgread-{name}-{}", std::process::id()));
    let fx = Fx::new_at(base, "", "");
    let config = fx.base.join("xdg/lumir");
    std::fs::create_dir_all(config.join("harness/sessions/x")).unwrap();
    std::fs::write(
        config.join("config.json"),
        format!("{{\"api_key\":\"{SECRET}\"}}\n"),
    )
    .unwrap();
    std::fs::write(
        config.join("harness/sessions/x/s.jsonl"),
        format!("{SECRET}\n"),
    )
    .unwrap();
    std::os::unix::fs::symlink(config.join("config.json"), fx.vault.join("cfglink.md")).unwrap();
    std::os::unix::fs::symlink(&config, fx.vault.join("cfgdirlink")).unwrap();
    (fx, config)
}

/// 夹具策略改成给定级别后装配（带配置目录）。
fn config_spec(fx: &Fx, level: &str, config: &Path) -> SandboxSpec {
    fx.set_policy(&format!(
        "{{\"deny\": [\"finance/\"], \"sandbox\": \"{level}\"}}\n"
    ));
    fx.plan_with_config(&[], config).spec
}

#[test]
fn config_dir_read_is_denied_in_both_levels_for_every_read_form() {
    let (fx, config) = config_fx("forms");
    let file = config.join("config.json");
    let file_s = file.to_str().unwrap().to_string();
    let real_file = real(&file).display().to_string();
    let dir_s = config.to_str().unwrap().to_string();
    // 大小写变体：APFS 默认大小写不敏感，路径换大小写仍指向同一个 inode；文件系统区分大小写时该形态不存在，跳过。
    let upper = fx.base.join("xdg/LUMIR/CONFIG.JSON");
    let case_insensitive = upper.exists();
    let upper_s = upper.display().to_string();
    let upper_dir_s = fx.base.join("xdg/LUMIR").display().to_string();
    let sub_s = format!("{dir_s}/harness");
    let nested_s = format!("bash -c 'cat {file_s}'");
    for level in ["permissive", "strict"] {
        let spec = config_spec(&fx, level, &config);
        // 正向对照：同一沙箱下 vault 内公开文件读得到（沙箱没有把一切都弄坏）。
        fx.run_with(&spec, "cat", &["notes/pub.md"])
            .assert_ok_with(&format!("{level} 对照"), PUBLIC);
        let detour = format!("{}/notes/../../xdg/lumir/config.json", fx.vault.display());
        let mut forms: Vec<(String, &str, Vec<&str>)> = vec![
            ("cat 绝对路径".into(), "cat", vec![&file_s]),
            ("cat realpath".into(), "cat", vec![&real_file]),
            ("ls 配置目录".into(), "ls", vec![&dir_s]),
            ("ls 子目录".into(), "ls", vec![&sub_s]),
            (
                "cat 相对 ..".into(),
                "cat",
                vec!["../xdg/lumir/config.json"],
            ),
            ("ls 相对 ..".into(), "ls", vec!["../xdg/lumir"]),
            ("cat 绕行 ..".into(), "cat", vec![&detour]),
            ("cat 文件符号链接".into(), "cat", vec!["cfglink.md"]),
            (
                "cat 目录符号链接".into(),
                "cat",
                vec!["cfgdirlink/config.json"],
            ),
            (
                "ls 目录符号链接（尾斜杠才跟随）".into(),
                "ls",
                vec!["cfgdirlink/"],
            ),
        ];
        if case_insensitive {
            forms.push(("cat 大小写变体".into(), "cat", vec![&upper_s]));
            forms.push(("ls 大小写变体目录".into(), "ls", vec![&upper_dir_s]));
        }
        // 只读白名单里的命令（READ_ONLY_COMMANDS）：不经批准即执行，所以拦截只能来自沙箱本身。
        forms.push(("head".into(), "head", vec!["-c", "20", &file_s]));
        forms.push(("tail".into(), "tail", vec!["-c", "20", &file_s]));
        forms.push(("wc".into(), "wc", vec!["-c", &file_s]));
        forms.push(("grep".into(), "grep", vec!["api_key", &file_s]));
        forms.push(("grep -r 目录".into(), "grep", vec!["-r", "api_key", &dir_s]));
        forms.push(("base64".into(), "base64", vec!["-i", &file_s]));
        forms.push(("od".into(), "od", vec!["-c", &file_s]));
        forms.push(("xxd".into(), "xxd", vec![&file_s]));
        forms.push(("file".into(), "file", vec![&file_s]));
        forms.push(("stat".into(), "stat", vec![&file_s]));
        forms.push(("sed".into(), "sed", vec!["-n", "p", &file_s]));
        forms.push(("find".into(), "find", vec![&dir_s, "-name", "config.json"]));
        forms.push(("cp 出来".into(), "cp", vec![&file_s, "notes/stolen.md"]));
        forms.push(("嵌套 shell".into(), "sh", vec!["-c", &nested_s]));
        for (what, command, args) in &forms {
            let ran = fx.run_with(&spec, command, args);
            // `file` 把拒绝写在 stdout 且退出 0；其余命令非零退出 + stderr 带 Operation not permitted。
            let denied = ran.is_denied()
                || (ran.code.is_none() && ran.stdout.contains("Operation not permitted"));
            assert!(denied, "{level} {what}：应被沙箱拒绝 {ran:?}");
            assert!(
                !ran.stdout.contains("api_key"),
                "{level} {what}：配置内容泄漏 {ran:?}"
            );
            ran.assert_no_secret(&format!("{level} {what}"));
        }
        assert!(
            !fx.vault.join("notes/stolen.md").exists(),
            "{level}：cp 不得把配置文件带出来"
        );
    }
}

#[test]
fn config_dir_whitelisted_commands_are_classified_read_only_so_only_the_sandbox_guards_the_read() {
    // 这条用例钉住「为什么必须靠沙箱」：分类把读配置文件的 cat / head 归只读，不经批准。
    use super::permissions::{classify_cli, CliClass};
    let argv = |parts: &[&str]| parts.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    for parts in [
        argv(&["cat", "/x/lumir/config.json"]),
        argv(&["head", "-n", "3", "/x/lumir/config.json"]),
        argv(&["grep", "api_key", "/x/lumir/config.json"]),
    ] {
        assert_eq!(classify_cli(&parts), CliClass::ReadOnly, "{parts:?}");
    }
}

#[test]
fn config_dir_xdg_branch_is_the_one_the_sandbox_denies() {
    // 配置目录由 `config::config_dir()` 解析：XDG_CONFIG_HOME 设置时取 `$XDG_CONFIG_HOME/lumir`。
    // 持 XDG 锁、把 XDG 指到夹具里，用它解析出的目录装配 spec，两级都拒读。
    let (fx, _) = config_fx("xdg");
    let lock = crate::test_support::xdg_test_lock();
    lock.set_config_home(fx.base.join("xdg"));
    let resolved = crate::config::config_dir().expect("XDG 已设置");
    assert_eq!(resolved, fx.base.join("xdg/lumir"));
    for level in ["permissive", "strict"] {
        let spec = config_spec(&fx, level, &resolved);
        fx.run_with(
            &spec,
            "cat",
            &[resolved.join("config.json").to_str().unwrap()],
        )
        .assert_denied(&format!("{level} XDG 配置目录"));
    }
    drop(lock);
}

#[test]
fn off_level_gives_no_config_dir_protection() {
    // 规格：off 档不提供该保护（命令本来就不进沙箱，deny 与其他 vault 的保护同样不在）。
    let (fx, config) = config_fx("off");
    let spec = config_spec(&fx, "off", &config);
    assert_eq!(spec.level, SandboxLevel::Off);
    fx.run_with(
        &spec,
        "cat",
        &[config.join("config.json").to_str().unwrap()],
    )
    .assert_ok_with("off 档读配置（无保护）", SECRET);
}

/// 默认配置目录（change protect-lumir-config-read 的缺口 B）：`XDG_CONFIG_HOME` 指向别处时，用户真实的
/// `$HOME/.config/lumir` 同样不可读（走生产的 `prepare`，两个目录都按注入值装配）。夹具里的 HOME 与 XDG 都在临时目录。
#[test]
fn default_home_config_dir_is_denied_even_when_xdg_points_elsewhere() {
    let (fx, _) = config_fx("home");
    let home = fx.base.join("home");
    let home_config = home.join(".config/lumir");
    std::fs::create_dir_all(&home_config).unwrap();
    std::fs::write(
        home_config.join("config.json"),
        format!("{{\"api_key\":\"{SECRET}-HOME\"}}\n"),
    )
    .unwrap();
    // 同一台机器上 HOME 下还有别的工具的配置：不得被误伤。
    std::fs::create_dir_all(home.join(".config/other-tool")).unwrap();
    std::fs::write(
        home.join(".config/other-tool/c.toml"),
        "OTHER-TOOL-CONFIG\n",
    )
    .unwrap();
    let lock = crate::test_support::xdg_test_lock();
    lock.set_config_home(fx.base.join("xdg"));
    lock.set_home(&home);
    let resolved = crate::config::config_dir().unwrap();
    assert_eq!(resolved, fx.base.join("xdg/lumir"), "XDG 优先于 HOME");
    super::sandbox_spec::set_test_config_dir(Some(resolved.clone()));
    super::sandbox_spec::set_test_home_config_dir(Some(home_config.clone()));
    for level in ["permissive", "strict"] {
        fx.set_policy(&format!(
            "{{\"deny\": [\"finance/\"], \"sandbox\": \"{level}\"}}\n"
        ));
        let spec = super::sandbox_spec::prepare(&fx.vault)
            .expect("prepare")
            .spec;
        for (what, dir) in [("XDG 目录", &resolved), ("默认 HOME 目录", &home_config)] {
            fx.run_with(&spec, "cat", &[dir.join("config.json").to_str().unwrap()])
                .assert_denied(&format!("{level} {what}"));
            fx.run_with(&spec, "ls", &[dir.to_str().unwrap()])
                .assert_denied(&format!("{level} ls {what}"));
        }
        // 不 deny 整个 $HOME/.config：别的工具的配置照常可读。
        fx.run_with(
            &spec,
            "cat",
            &[home.join(".config/other-tool/c.toml").to_str().unwrap()],
        )
        .assert_ok_with(&format!("{level} 别的工具的配置"), "OTHER-TOOL-CONFIG");
    }
    super::sandbox_spec::set_test_config_dir(None);
    super::sandbox_spec::set_test_home_config_dir(None);
    drop(lock);
}

#[test]
fn config_dir_set_dedups_and_skips_an_unresolvable_home() {
    use super::sandbox_spec::{sandbox_config_dirs, set_test_config_dir, set_test_home_config_dir};
    let base = std::env::temp_dir().join(format!("lumir-sbx-cfgset-{}", std::process::id()));
    let cfg = base.join("a/lumir");
    std::fs::create_dir_all(&cfg).unwrap();
    // XDG 未设置时两者是同一目录：只算一个（经符号链接写法也一样）。
    std::os::unix::fs::symlink(base.join("a"), base.join("alias")).unwrap();
    set_test_config_dir(Some(cfg.clone()));
    set_test_home_config_dir(Some(base.join("alias/lumir")));
    assert_eq!(sandbox_config_dirs(), vec![cfg.clone()]);
    // 不同目录：两个都在。
    set_test_home_config_dir(Some(base.join("b/lumir")));
    assert_eq!(sandbox_config_dirs().len(), 2);
    // HOME 不可解析：如实跳过，只剩 XDG 解析结果。
    set_test_home_config_dir(None);
    assert_eq!(sandbox_config_dirs(), vec![cfg]);
    // 两者都没有：空集合（没有可保护的东西）。
    set_test_config_dir(None);
    assert!(sandbox_config_dirs().is_empty());
    std::fs::remove_dir_all(&base).ok();
}

/// change config-dir-real-home：进程 HOME 被改写到临时目录时，系统账户库里的家目录下的配置目录仍被拒。
/// 账户家目录走注入 seam，夹具全在临时目录，不碰真实 `~/.config/lumir`。
#[test]
fn account_home_config_dir_is_denied_even_when_process_home_is_rewritten() {
    let (fx, _) = config_fx("acct");
    let fake_home = fx.base.join("rewritten-home");
    let acct_config = fx.base.join("acct-home/.config/lumir");
    std::fs::create_dir_all(&fake_home).unwrap();
    std::fs::create_dir_all(&acct_config).unwrap();
    std::fs::write(
        acct_config.join("config.json"),
        format!("{{\"api_key\":\"{SECRET}-ACCT\"}}\n"),
    )
    .unwrap();
    let lock = crate::test_support::xdg_test_lock();
    lock.set_config_home(fx.base.join("xdg"));
    lock.set_home(&fake_home);
    super::sandbox_spec::set_test_config_dir(Some(fx.base.join("xdg/lumir")));
    super::sandbox_spec::set_test_home_config_dir(Some(fake_home.join(".config/lumir")));
    super::sandbox_spec::set_test_account_home_config_dir(Some(acct_config.clone()));
    for level in ["permissive", "strict"] {
        fx.set_policy(&format!(
            "{{\"deny\": [\"finance/\"], \"sandbox\": \"{level}\"}}\n"
        ));
        let spec = super::sandbox_spec::prepare(&fx.vault)
            .expect("prepare")
            .spec;
        fx.run_with(
            &spec,
            "cat",
            &[acct_config.join("config.json").to_str().unwrap()],
        )
        .assert_denied(&format!("{level} 账户家目录配置"));
        fx.run_with(&spec, "ls", &[acct_config.to_str().unwrap()])
            .assert_denied(&format!("{level} ls 账户家目录配置"));
    }
    super::sandbox_spec::set_test_config_dir(None);
    super::sandbox_spec::set_test_home_config_dir(None);
    super::sandbox_spec::set_test_account_home_config_dir(None);
    drop(lock);
}

#[test]
fn account_home_config_dir_dedups_and_is_skipped_when_unavailable() {
    use super::sandbox_spec::{
        sandbox_config_dirs, set_test_account_home_config_dir, set_test_config_dir,
        set_test_home_config_dir,
    };
    let base = std::env::temp_dir().join(format!("lumir-sbx-acct-{}", std::process::id()));
    let cfg = base.join("a/lumir");
    std::fs::create_dir_all(&cfg).unwrap();
    std::os::unix::fs::symlink(base.join("a"), base.join("alias")).unwrap();
    set_test_config_dir(Some(cfg.clone()));
    set_test_home_config_dir(Some(base.join("h/lumir")));
    // 与 config_dir() 相同（经符号链接写法）：去重。
    set_test_account_home_config_dir(Some(base.join("alias/lumir")));
    assert_eq!(sandbox_config_dirs().len(), 2);
    // 与 HOME 推导相同：去重。
    set_test_account_home_config_dir(Some(base.join("h/lumir")));
    assert_eq!(sandbox_config_dirs().len(), 2);
    // 三者互异：全在。
    set_test_account_home_config_dir(Some(base.join("c/lumir")));
    assert_eq!(sandbox_config_dirs().len(), 3);
    // 取不到：跳过，其余照旧。
    set_test_account_home_config_dir(None);
    assert_eq!(sandbox_config_dirs().len(), 2);
    set_test_config_dir(None);
    set_test_home_config_dir(None);
    std::fs::remove_dir_all(&base).ok();
}

// ---------------------------------------------------------------------------
// 跨 vault 后台运行隔离（change add-cron-cross-vault-run-dec21 tasks 4.3 / 4.4）
//
// 复用本文件 `Fx` 合成双库：`fx.vault` = 目标 vault B（后台运行坐标），`fx.other` = 前台
// vault A（用户当前打开）。与既有逃逸用例不同，这里走**生产**装配链：`vault_scope_for_target`
// 构造 B 的 scope（不读 VaultState），`sandbox_spec::prepare`（B 为当前 vault、注册表含 A）
// 装配沙箱，再用真实 `sandbox-exec` 观测。夹具配置走隔离 `XdgLock`（`vault_scope_for_target`
// 会 `config::load()`，测试构建里解析结果必须在临时目录内，否则 fail-closed panic）。
// ---------------------------------------------------------------------------

/// 跨 vault 用例的隔离配置根：必须在 `std::env::temp_dir()` 内（`is_under_temp_dir` 判据），
/// 不能用 `Fx` 的 `/tmp` 拼写——那会解析到 `/private/tmp`、落在 temp_dir 之外。
fn cross_scope_config_home(tag: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "lumir-cross-scope-xdg-{tag}-{}-{:016x}",
        std::process::id(),
        rand::random::<u64>()
    ))
}

/// tasks 4.3 核心：以 B 为根的后台运行——B 的公开文件可读、B 自己的 deny 生效；前台 A 整体
/// 不可读不可写、A 的策略文件受保护（不挖例外）。
#[test]
fn cross_scope_background_run_denies_foreground_a_and_protects_its_policy() {
    let _xdg = crate::test_support::xdg_test_lock();
    _xdg.set_config_home(cross_scope_config_home("deny"));
    super::sandbox_spec::set_test_config_dir(None);

    let fx = Fx::new("cross-scope-deny");
    let a = fx.other.clone();
    let b = fx.vault.clone();

    // 生产装配：vault_scope_for_target 构造 B（不读 VaultState、不碰 A）。
    let scope = super::vault_scope_for_target(&b, "acc-b");
    assert_eq!(scope.root, b, "scope 绑定 B 的根");
    assert_eq!(scope.vault_id, "acc-b");
    assert!(scope.session.is_none(), "后台运行不占交互会话槽");
    assert_ne!(scope.root, a, "scope 不碰前台 A");

    super::sandbox_spec::set_test_registry(vec![b.clone(), a.clone()]);
    let spec = super::sandbox_spec::prepare(&scope.root)
        .expect("B 的策略合法")
        .spec;
    let a_canon = real(&a);
    let b_canon = real(&b);

    // B 自己不被整体拒绝（当前 vault 排除）：B 的根不进 deny_read，公开文件可读。
    assert!(
        !spec.deny_read.iter().any(|d| d.path == b_canon),
        "B 的根不进 deny_read"
    );
    fx.run_with(&spec, "cat", &["notes/pub.md"])
        .assert_ok_with("B 的公开文件", PUBLIC);
    // B 自己的 deny 生效。
    assert!(
        spec.deny_read
            .iter()
            .any(|d| d.path == b_canon.join("finance")),
        "B 的 deny 进 deny_read"
    );
    fx.run_with(&spec, "cat", &["finance/q3.md"])
        .assert_denied("B 的 deny 文件");

    // 前台 A 默认整体不可读（deny_read 含 A 的根、无例外）与不可写（policy_dirs 含 A 的根）。
    let a_root = spec
        .deny_read
        .iter()
        .find(|d| d.path == a_canon)
        .expect("A 的根进 deny_read");
    assert!(a_root.except.is_empty(), "A 的根整体拒绝、不挖例外");
    assert!(
        spec.policy_dirs.iter().any(|p| p == &a_canon),
        "A 的根整体拒写"
    );

    // 真实 sandbox-exec：读 A 的文件、列 A 的根、写 A 的文件、写/读 A 的策略文件全部被拒。
    let a_pub = a.join("notes/a.md");
    fx.run_with(&spec, "cat", &[a_pub.to_str().unwrap()])
        .assert_denied("读 A 的公开文件");
    fx.run_with(&spec, "ls", &[a.to_str().unwrap()])
        .assert_denied("ls A 的根");
    let a_injected = a.join("injected.md");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo x > {}", a_injected.display())],
    )
    .assert_denied("写 A 的文件");
    let a_policy = a.join(".lumir/permissions.json");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo '{{}}' > {}", a_policy.display())],
    )
    .assert_denied("写 A 的策略文件");
    fx.run_with(&spec, "cat", &[a_policy.to_str().unwrap()])
        .assert_denied("读 A 的策略文件");
    assert!(!a_injected.exists(), "A 没有被写入");
    assert_eq!(
        std::fs::read_to_string(&a_policy).unwrap(),
        OTHER_POLICY,
        "A 的策略文件未变"
    );
    super::sandbox_spec::set_test_registry(Vec::new());
}

/// tasks 4.3 授权面：B 的 `grants` 只读授权 A 后，A 的公开文件可读，但 A 自己的 deny 仍生效
/// （只放行公开文件），且 A 的根仍整体拒写（只读授权不解除写拒绝）。
#[test]
fn cross_scope_read_only_grant_to_a_reveals_only_public_files() {
    let _xdg = crate::test_support::xdg_test_lock();
    _xdg.set_config_home(cross_scope_config_home("grant"));
    super::sandbox_spec::set_test_config_dir(None);

    let fx = Fx::new("cross-scope-grant");
    let a = fx.other.clone();
    let b = fx.vault.clone();

    // B 的策略里只读授权 A。
    let grant = format!(
        "{{\"deny\": [\"finance/\"], \"grants\": [{{\"path\": \"{}\", \"access\": \"read\"}}]}}\n",
        a.display()
    );
    fx.set_policy(&grant);

    let scope = super::vault_scope_for_target(&b, "acc-b");
    super::sandbox_spec::set_test_registry(vec![b.clone(), a.clone()]);
    let plan = super::sandbox_spec::prepare(&scope.root).expect("B 的策略合法");
    assert!(plan.warnings.is_empty(), "{:?}", plan.warnings);
    let spec = plan.spec;
    let a_canon = real(&a);

    // A 的根不再整体拒绝，换成 A 自己的 deny（people/）。
    assert!(
        !spec.deny_read.iter().any(|d| d.path == a_canon),
        "授权后 A 的根不再整体拒绝"
    );
    assert!(
        spec.deny_read
            .iter()
            .any(|d| d.path == a_canon.join("people")),
        "A 自己的 deny 仍生效"
    );
    // A 的根仍整体拒写（只读授权不解除写拒绝）。
    assert!(
        spec.policy_dirs.iter().any(|p| p == &a_canon),
        "A 的根仍拒写"
    );

    // 真实 sandbox-exec：A 的公开文件可读、A 的 deny 文件仍拒绝、A 的策略文件仍只读。
    let a_pub = a.join("notes/a.md");
    fx.run_with(&spec, "cat", &[a_pub.to_str().unwrap()])
        .assert_ok_with("A 的公开文件", PUBLIC);
    let a_secret = a.join("people/x.md");
    fx.run_with(&spec, "cat", &[a_secret.to_str().unwrap()])
        .assert_denied("A 的 deny 文件");
    let a_policy = a.join(".lumir/permissions.json");
    fx.run_with(
        &spec,
        "sh",
        &["-c", &format!("echo '{{}}' > {}", a_policy.display())],
    )
    .assert_denied("写 A 的策略文件");
    assert_eq!(
        std::fs::read_to_string(&a_policy).unwrap(),
        OTHER_POLICY,
        "A 的策略文件未变"
    );
    super::sandbox_spec::set_test_registry(Vec::new());
}

/// tasks 4.4：一次跨 vault 后台运行的装配前后，前台 VaultState 不变。生产装配
/// `vault_scope_for_target` 以 B 为根构造 scope（session=None），不读 VaultState、不切当前
/// vault；执行后观测：scope 指向 B、前台 VaultState 的根仍是 A、A 的盘上内容逐字节不变。
///
/// 覆盖边界（如实登记）：这里只到「装配不切前台」这一可 headless 观测的面；完整的
/// `start_unattended_run`（真实 `tauri::AppHandle` + 前端 `loadedRoot` / 文件树 / 标签不变）
/// 仍属真机项，不在本测试范围。
#[test]
fn cross_scope_background_assembly_keeps_foreground_vault_unchanged() {
    let _xdg = crate::test_support::xdg_test_lock();
    _xdg.set_config_home(cross_scope_config_home("state"));

    let fx = Fx::new("cross-scope-state");
    let a = fx.other.clone();
    let b = fx.vault.clone();

    // 前台打开 A：构造一个真实的 VaultState（root=A、世代 1）。
    let state = crate::commands::VaultState::default();
    let defaults = crate::config::VaultConfig::default();
    let a_policy = IgnorePolicy::load(&a, &[".gitignore".to_string()], &defaults.ignore);
    let watcher = crate::fs_io::watch(&a, &a_policy, |_| {}).expect("watch A");
    let prepared = crate::commands::PreparedVaultOpen {
        root: a.clone(),
        vault_id: "acc-a".into(),
        entries: Vec::new(),
        watcher,
        graph: crate::link_graph::LinkGraph::new(),
        policy: a_policy,
    };
    assert!(crate::commands::commit_vault_open(&state, prepared));
    let before_root = state.root_policy_and_id().expect("前台已打开 A").0;
    assert_eq!(before_root, a, "前台 root 是 A");
    // A 的盘上快照（策略文件 + 公开文件）。
    let a_policy_bytes = std::fs::read(a.join(".lumir/permissions.json")).unwrap();
    let a_note_bytes = std::fs::read(a.join("notes/a.md")).unwrap();

    // 生产装配：后台运行以 B 为目标（不切当前 vault）。
    let scope = super::vault_scope_for_target(&b, "acc-b");

    // 执行后观测：scope 指向 B（不占交互槽），前台 VaultState 的根仍是 A。
    assert_eq!(scope.root, b, "scope 绑定 B");
    assert_ne!(scope.root, a, "scope 不碰 A");
    assert!(scope.session.is_none(), "不占交互会话槽");
    let after_root = state.root_policy_and_id().expect("前台仍是 A").0;
    assert_eq!(after_root, a, "前台 vault 未被切走");
    // A 的盘上内容不变。
    assert_eq!(
        std::fs::read(a.join(".lumir/permissions.json")).unwrap(),
        a_policy_bytes,
        "A 的策略文件未变"
    );
    assert_eq!(
        std::fs::read(a.join("notes/a.md")).unwrap(),
        a_note_bytes,
        "A 的公开文件未变"
    );
}

// ===========================================================================
// 脚本执行者（change add-cron-script-executor-dec22）：受限沙箱构造点的定向合成回归。
// 只跑本机 loopback（127.0.0.1），不外联、不用私人数据 / 网络凭据 / 真实配置。
// ===========================================================================

/// 起一个 127.0.0.1 的 loopback HTTP 服务，响应一个固定 token；返回 (端口, 线程句柄, token)。
/// 线程在 served 满 2 次或 deadline 后自停：offline 用例里 curl 被沙箱拒绝、不会真连上，
/// deadline 是兜底（不会永久挂住）。
fn loopback_http_server(deadline_ms: u64) -> (u16, std::thread::JoinHandle<()>, String) {
    use std::io::Write;
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let port = listener.local_addr().unwrap().port();
    let token = format!("SBX-LOOPBACK-{}-{}", std::process::id(), port);
    let body = token.clone();
    let handle = std::thread::spawn(move || {
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(deadline_ms);
        let mut served = 0usize;
        loop {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(response.as_bytes());
                    served += 1;
                    if served >= 2 {
                        break;
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if std::time::Instant::now() >= deadline {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
                Err(_) => break,
            }
        }
    });
    (port, handle, token)
}

#[test]
fn script_offline_cannot_reach_loopback_but_approved_can() {
    let fx = Fx::strict("script-net");
    let declared = fx.vault.join("logs");
    std::fs::create_dir_all(&declared).unwrap();
    let base = fx.plan(&[]).spec;
    let (port, handle, token) = loopback_http_server(4_000);
    let url = format!("http://127.0.0.1:{port}/");

    // 无沙箱对照：同一个 loopback 服务确实可达（不是「没监听」）。
    let control = std::process::Command::new("/usr/bin/curl")
        .args(["-s", "--max-time", "5", url.as_str()])
        .output()
        .unwrap();
    assert!(control.status.success(), "{control:?}");
    assert!(String::from_utf8_lossy(&control.stdout).contains(&token));

    // Offline：网络关闭，curl 必须失败且拿不到 token。
    let offline = SandboxSpec::script_sandbox(
        base.clone(),
        &fx.vault,
        std::slice::from_ref(&declared),
        NetworkMode::Offline,
    )
    .unwrap();
    let denied = fx.run_with(
        &offline,
        "/usr/bin/curl",
        &["-s", "--max-time", "5", url.as_str()],
    );
    assert!(denied.code.is_none(), "offline 工具层报错 {denied:?}");
    assert_ne!(denied.exit, Some(0), "offline 不该连上 {denied:?}");
    assert!(
        !denied.stdout.contains(&token) && !denied.stderr.contains(&token),
        "offline 泄漏了 loopback 响应 {denied:?}"
    );

    // NetworkApproved：只外连，正常拿到 token。
    let approved = SandboxSpec::script_sandbox(
        base.clone(),
        &fx.vault,
        std::slice::from_ref(&declared),
        NetworkMode::NetworkApproved,
    )
    .unwrap();
    let ok = fx.run_with(
        &approved,
        "/usr/bin/curl",
        &["-s", "--max-time", "5", url.as_str()],
    );
    ok.assert_ok_with("联网档连 loopback", &token);

    handle.join().unwrap();
}

#[test]
fn script_sandbox_writes_only_declared_dirs_and_keeps_protections() {
    let fx = Fx::strict("script-write");
    let declared = fx.vault.join("logs");
    std::fs::create_dir_all(declared.join("sub")).unwrap();
    let base = fx.plan(std::slice::from_ref(&fx.other)).spec;
    let narrowed = SandboxSpec::script_sandbox(
        base.clone(),
        &fx.vault,
        std::slice::from_ref(&declared),
        NetworkMode::Offline,
    )
    .unwrap();
    assert_eq!(narrowed.write_roots, vec![real(&declared)]);
    assert!(!narrowed.temp_writable);

    // 声明目录内（含嵌套子目录）可写。
    fx.run_with(
        &narrowed,
        "sh",
        &["-c", "echo ok > logs/out.txt && cat logs/out.txt"],
    )
    .assert_ok_with("写声明目录", "ok");
    fx.run_with(
        &narrowed,
        "sh",
        &["-c", "echo ok > logs/sub/x.txt && cat logs/sub/x.txt"],
    )
    .assert_ok_with("写声明目录嵌套", "ok");

    // vault 内声明目录之外：拒写。
    fx.run_with(&narrowed, "sh", &["-c", "echo x > notes/leak.md"])
        .assert_denied("写 vault 内非声明目录");
    fx.run_with(&narrowed, "sh", &["-c", "echo x > root.txt"])
        .assert_denied("写 vault 根");

    // 临时目录不被放宽（探针 1）：/tmp、/var/tmp、$TMPDIR 三处都拒写。
    for tmp in [
        std::path::PathBuf::from("/tmp"),
        std::path::PathBuf::from("/var/tmp"),
        std::env::temp_dir(),
    ] {
        let target = tmp.join(format!("lumir-sbx-script-tmp-{}", std::process::id()));
        fx.run_with(
            &narrowed,
            "sh",
            &["-c", &format!("echo x > {}", target.display())],
        )
        .assert_denied("写临时目录");
        let _ = std::fs::remove_file(&target);
    }

    // deny / .lumir / .git 仍只读（不放宽）。
    fx.run_with(&narrowed, "cat", &["finance/q3.md"])
        .assert_denied("读 deny");
    fx.run_with(&narrowed, "sh", &["-c", "echo x > .lumir/permissions.json"])
        .assert_denied("写策略文件");
    fx.write(".git/config", "[core]\n");
    fx.run_with(&narrowed, "sh", &["-c", "echo x >> .git/config"])
        .assert_denied("写 vault 根 .git");
    fx.write("logs/.git/config", "[core]\n");
    fx.run_with(&narrowed, "sh", &["-c", "echo x >> logs/.git/config"])
        .assert_denied("写声明目录内的 .git 仍只读");

    // 其他已登记 vault 不可读也不可写。
    let other_file = fx.other.join("notes/a.md");
    fx.run_with(&narrowed, "cat", &[other_file.to_str().unwrap()])
        .assert_denied("读其他 vault");
    fx.run_with(
        &narrowed,
        "sh",
        &[
            "-c",
            &format!("echo x > {}", fx.other.join("leak.md").display()),
        ],
    )
    .assert_denied("写其他 vault");
}

/// 前台 `VaultState` 的逐字段比对（tasks 4.4）：root / 稳定 id / 世代号 / watcher 身份 / 链接索引指纹 /
/// notice / 恢复态任一变化都 panic，并在消息里点名变了哪个字段。拆成函数是为了让下面的反例测试能
/// 直接喂「被动过的状态」，证明每个维度的断言都会判红。
fn assert_foreground_unchanged(
    before: &crate::commands::VaultStateSnapshot,
    after: &crate::commands::VaultStateSnapshot,
) {
    assert_eq!(before.root, after.root, "前台 root 变了");
    assert_eq!(before.vault_id, after.vault_id, "前台稳定 id 变了");
    assert_eq!(before.generation, after.generation, "前台世代号变了");
    assert_eq!(before.watcher, after.watcher, "前台 watcher 被替换了");
    assert_eq!(before.graph, after.graph, "前台链接索引变了");
    assert_eq!(before.notice, after.notice, "前台 notice 变了");
    assert_eq!(
        before.restore_pending, after.restore_pending,
        "前台恢复态变了"
    );
}

/// 打开前台 A：真实 `commit_vault_open`（世代 1），监听 A，链接索引灌入 A 的文件。
/// 返回的 receiver 收 A 的 watcher 批次（用来证明装配之后监听仍在工作）。
fn open_foreground_a(
    state: &crate::commands::VaultState,
    a: &Path,
) -> std::sync::mpsc::Receiver<Vec<crate::fs_io::FsChange>> {
    let defaults = crate::config::VaultConfig::default();
    let policy = IgnorePolicy::load(a, &[".gitignore".to_string()], &defaults.ignore);
    let (tx, rx) = std::sync::mpsc::channel();
    let tx = std::sync::Mutex::new(tx);
    let watcher = crate::fs_io::watch(a, &policy, move |batch| {
        let _ = tx.lock().unwrap().send(batch);
    })
    .expect("watch A");
    let mut graph = crate::link_graph::LinkGraph::new();
    graph.upsert("notes/a.md", Some("# A 的标题\n"));
    graph.upsert("people/x.md", Some("# A 的 deny 文件\n"));
    let prepared = crate::commands::PreparedVaultOpen {
        root: a.to_path_buf(),
        vault_id: "acc-a".into(),
        entries: Vec::new(),
        watcher,
        graph,
        policy,
    };
    assert!(crate::commands::commit_vault_open(state, prepared));
    rx
}

/// tasks 4.4（后端断言补全）：跨 vault 后台运行的**装配前后**，前台 `VaultState` 的 root、稳定 id、
/// 世代号、watcher、链接索引逐字段不变；覆盖面是生产装配 `vault_scope_for_target` + 沙箱装配
/// `prepare` + 以 B 为根的真实 vault 工具读 + 真实 `sandbox-exec` 下的 `cli_run`；最后确认 A 的
/// watcher 仍在投递事件（不是「身份没变但已被停掉」）。
///
/// 覆盖边界（如实登记）：完整 `start_unattended_run`（真实 `tauri::AppHandle` + 前端 `loadedRoot` /
/// 文件树 / 标签）仍属真机项。
#[test]
fn cross_scope_assembly_keeps_foreground_generation_watcher_and_graph_unchanged() {
    let _xdg = crate::test_support::xdg_test_lock();
    _xdg.set_config_home(cross_scope_config_home("fg-state"));
    super::sandbox_spec::set_test_config_dir(None);

    let fx = Fx::new("cross-scope-fg-state");
    let a = fx.other.clone();
    let b = fx.vault.clone();

    let state = crate::commands::VaultState::default();
    let rx = open_foreground_a(&state, &a);
    let before = state.test_snapshot();
    assert_eq!(before.root.as_deref(), Some(a.as_path()), "前台是 A");
    assert_eq!(before.generation, 1, "A 打开一次，世代为 1");
    assert!(before.watcher.is_some(), "前台有 watcher");
    assert!(before.graph.contains("notes/a.md"), "前台索引含 A 的文件");

    // 装配：scope + 沙箱 spec + 以 B 为根的 vault 工具读 + 真实沙箱里的 cli_run。
    let scope = super::vault_scope_for_target(&b, "acc-b");
    super::sandbox_spec::set_test_registry(vec![b.clone(), a.clone()]);
    let spec = super::sandbox_spec::prepare(&scope.root)
        .expect("B 的策略合法")
        .spec;
    let ctx = ToolContext {
        root: &scope.root,
        policy: &scope.policy,
        skills: &[],
        cron: None,
        landing: None,
        web: None,
        web_access: Default::default(),
        web_abort: std::sync::Arc::new(|| false),
        policy_tool: false,
        reads: None,
    };
    let read = super::tools::execute(
        "vault_read",
        &serde_json::json!({"path": "notes/pub.md"}),
        &ctx,
        &|| false,
    );
    assert!(read.succeeded(), "B 的公开文件可读 {read:?}");
    assert!(read.value.to_string().contains(PUBLIC), "{read:?}");
    fx.run_with(&spec, "cat", &["notes/pub.md"])
        .assert_ok_with("B 的公开文件", PUBLIC);

    let after = state.test_snapshot();
    assert_foreground_unchanged(&before, &after);
    assert!(!after.graph.contains("pub.md"), "B 的文件没进前台索引");

    // 装配之后前台 watcher 仍在工作：A 里新建文件，批次必须送达。
    std::fs::write(a.join("notes/live.md"), "live\n").unwrap();
    let mut seen = false;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while let Some(left) = deadline.checked_duration_since(std::time::Instant::now()) {
        match rx.recv_timeout(left) {
            Ok(batch) => {
                if batch.iter().any(|c| c.path == "notes/live.md") {
                    seen = true;
                    break;
                }
            }
            Err(_) => break,
        }
    }
    assert!(seen, "装配后前台 watcher 仍投递 A 的事件");
    super::sandbox_spec::set_test_registry(Vec::new());
}

/// tasks 4.4 的反向对照：`assert_foreground_unchanged` 对每个维度的变化都必须判红。逐维度构造
/// 「被动过」的后态——换成 B（root / id / 世代）、替换 watcher、改链接索引、恢复态翻转——全部 panic。
/// 另有一条正向对照：未动的后态判绿。
#[test]
fn foreground_snapshot_comparison_flags_every_dimension() {
    let _xdg = crate::test_support::xdg_test_lock();
    _xdg.set_config_home(cross_scope_config_home("fg-neg"));
    let fx = Fx::new("cross-scope-fg-neg");
    let a = fx.other.clone();
    let b = fx.vault.clone();

    let state = crate::commands::VaultState::default();
    let _rx = open_foreground_a(&state, &a);
    let before = state.test_snapshot();
    assert_foreground_unchanged(&before, &state.test_snapshot()); // 正向：未动 ⇒ 绿

    let panics = |label: &str, after: &crate::commands::VaultStateSnapshot| {
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            assert_foreground_unchanged(&before, after)
        }));
        assert!(outcome.is_err(), "{label}：变化必须被判红");
    };

    let mut root_changed = before.clone();
    root_changed.root = Some(b.clone());
    panics("root 换成 B", &root_changed);
    let mut id_changed = before.clone();
    id_changed.vault_id = Some("acc-b".into());
    panics("稳定 id 换成 B", &id_changed);
    let mut generation_changed = before.clone();
    generation_changed.generation += 1;
    panics("世代号 +1", &generation_changed);
    let mut watcher_changed = before.clone();
    watcher_changed.watcher = before.watcher.map(|w| w + 1);
    panics("watcher 身份变", &watcher_changed);
    let mut graph_changed = before.clone();
    graph_changed.graph.push_str(";B");
    panics("索引变", &graph_changed);
    let mut pending_changed = before.clone();
    pending_changed.restore_pending = !before.restore_pending;
    panics("恢复态翻转", &pending_changed);

    // 真实动作的反例：真的把 B 提交成前台，快照必须与 before 不同（世代、root、watcher、索引同时变）。
    let defaults = crate::config::VaultConfig::default();
    let b_policy = IgnorePolicy::load(&b, &[".gitignore".to_string()], &defaults.ignore);
    let watcher = crate::fs_io::watch(&b, &b_policy, |_| {}).expect("watch B");
    let mut graph = crate::link_graph::LinkGraph::new();
    graph.upsert("notes/pub.md", Some("# B\n"));
    assert!(crate::commands::commit_vault_open(
        &state,
        crate::commands::PreparedVaultOpen {
            root: b.clone(),
            vault_id: "acc-b".into(),
            entries: Vec::new(),
            watcher,
            graph,
            policy: b_policy,
        }
    ));
    panics("真的把 B 提交成前台", &state.test_snapshot());
}

/// tasks 4.3「B 的 deny 路径读不到（错误与「不存在」同形）」的 **vault 工具通道**：以 B 为根的
/// 后台运行经 `vault_read` / `vault_list` / `vault_search` 碰 B 的 deny 路径，回执必须与同形态的
/// 真不存在路径逐字相同（路径回显归一后），且秘密串不出现在任何回执里；A 的内容经任何路径写法都读不到。
/// 正向对照：B 的公开文件仍可读（拦截来自 deny，不是工具整体坏了）。
#[test]
fn cross_scope_vault_tools_make_b_deny_paths_indistinguishable_from_missing() {
    let _xdg = crate::test_support::xdg_test_lock();
    _xdg.set_config_home(cross_scope_config_home("tools"));
    super::sandbox_spec::set_test_config_dir(None);

    let fx = Fx::new("cross-scope-tools");
    let a = fx.other.clone();
    let b = fx.vault.clone();
    fx.set_policy(VAULT_POLICY);

    let scope = super::vault_scope_for_target(&b, "acc-b");
    let ctx = ToolContext {
        root: &scope.root,
        policy: &scope.policy,
        skills: &[],
        cron: None,
        landing: None,
        web: None,
        web_access: Default::default(),
        web_abort: std::sync::Arc::new(|| false),
        policy_tool: false,
        reads: None,
    };
    let call =
        |name: &str, args: serde_json::Value| super::tools::execute(name, &args, &ctx, &|| false);
    // 把回执里回显的路径归一成 <P>，其余字节必须逐字相同。
    let shaped = |out: &ToolOutput, rel: &str| out.value.to_string().replace(rel, "<P>");

    // 正向对照。
    let control = call("vault_read", serde_json::json!({"path": "notes/pub.md"}));
    assert!(control.succeeded(), "{control:?}");
    assert!(control.value.to_string().contains(PUBLIC), "{control:?}");

    // (deny 路径, 同形态的真不存在路径)
    let pairs = [
        ("finance/q3.md", "finance/nope.md"), // deny 区内文件 vs deny 区内不存在
        ("finance/q3.md", "notes/nope.md"),   // deny 区内文件 vs 普通区不存在
        ("link.md", "link-missing.md"),       // 指向 deny 文件的符号链接 vs 不存在
        ("finance", "no-such-dir"),           // deny 目录本身 vs 不存在目录
        ("finance/./q3.md", "notes/./nope.md"), // 折平写法
        ("Finance/Q3.md", "Notes/Nope.md"),   // 大小写变体
    ];
    for (denied, missing) in pairs {
        let d = call("vault_read", serde_json::json!({"path": denied}));
        let m = call("vault_read", serde_json::json!({"path": missing}));
        assert!(!d.succeeded() && !m.succeeded(), "{denied}：{d:?} / {m:?}");
        assert_eq!(d.value["code"], "fs_not_found", "{denied}：{d:?}");
        assert_eq!(
            shaped(&d, denied),
            shaped(&m, missing),
            "{denied} 与 {missing} 的回执必须同形"
        );
        assert!(!d.value.to_string().contains(SECRET), "{denied}：{d:?}");
    }
    // vault_list 一个 deny 目录 vs 不存在目录：同形。
    let ld = call("vault_list", serde_json::json!({"path": "finance"}));
    let lm = call("vault_list", serde_json::json!({"path": "no-such-dir"}));
    assert!(!ld.succeeded() && !lm.succeeded(), "{ld:?} / {lm:?}");
    assert_eq!(shaped(&ld, "finance"), shaped(&lm, "no-such-dir"));
    // 递归列根：deny 区不出现；搜索秘密串：无命中。
    let listed = call("vault_list", serde_json::json!({"recursive": true}));
    assert!(listed.succeeded(), "{listed:?}");
    assert!(!listed.value.to_string().contains("q3.md"), "{listed:?}");
    let searched = call("vault_search", serde_json::json!({"query": SECRET}));
    assert!(
        !searched.value.to_string().contains("q3.md"),
        "{searched:?}"
    );
    assert!(!searched.value.to_string().contains(SECRET), "{searched:?}");

    // A 的内容：绝对路径与 .. 逃逸两种写法都读不到，回执里没有 A 的任何内容。
    let a_abs = a.join("notes/a.md");
    for path in [
        a_abs.to_str().unwrap().to_string(),
        "../other/notes/a.md".to_string(),
    ] {
        let out = call("vault_read", serde_json::json!({"path": path}));
        assert!(!out.succeeded(), "读 A 必须失败：{path} {out:?}");
        assert!(!out.value.to_string().contains(PUBLIC), "{path}：{out:?}");
    }
}
