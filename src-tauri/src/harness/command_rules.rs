//! 必审命令规则（change replace-permission-modes-with-review-tiers-dec12，design §4）：判断一次
//! `cli_run` 调用要不要当作**越界动作**交给档位处理，或被 vault 规则 `forbid`。
//!
//! 输入是 argv 与当前 vault 的 `commands`（[`CommandRule`]）；输出是 [`CommandVerdict`]。匹配口径：
//!
//! - **候选展开**：argv 本身；shell 包装器（`sh` / `bash` / `zsh` / `dash` 的 `-c` 族）的脚本按 `;` `&&` `||` `|`
//!   切段逐段再展开；`sudo` / `xargs` / `find -exec` 系取被包装命令再展开。**无法可靠切段**的形态——脚本含变量、命令替换、
//!   here-doc、重定向、换行、函数定义等（切段器 [`super::permissions::split_linear_script`] 返回失败），非 `-c` 形态的包装器
//!   （`bash script.sh`、`bash -x -c …`、裸包装器）、`eval` / `exec`、嵌套超过 2 层、取不出被包装命令的 `xargs` ——整条按
//!   `review` 处理（交审查模型，**不问人**）。vault 的 `allow` **不能**免掉它（`allow` 只免默认清单里的条目）。
//! - **每个候选**：先查 vault 规则（`forbid` > `review` > `allow`，模式语法 = 命令前缀，星号前是空格时无参数形态同样命中），
//!   有命中即按它定；没有才查内置默认清单 [`default_review_hit`]。`allow` 命中的候选不再查默认清单。
//! - **汇总**：任一候选 `forbid` ⇒ `Forbid`；否则任一候选 `review` / 默认清单命中 / 整条无法切段 ⇒ `Review`；否则 `None`。
//!
//! 默认清单（design §4，裁决点 3 按草案）只在这里定义一份（REVIEW.md「同一语义两处真源」条）；
//! 命令分类 [`super::permissions::classify_cli`] 与本模块互不依赖放行语义（分类只服务 vault 内写重定向）。

use crate::policy::{CommandDecision, CommandRule};

use super::permissions::{
    command_basename, extract_wrapped_command, git_effective_subcommand_at, is_exec_terminator,
    split_linear_script, unpackable_script, word_prefix_matches, DANGEROUS_WRAPPERS,
    SUDO_VALUE_FLAGS, UNPACK_MAX_COMMANDS, UNPACK_MAX_DEPTH, UNPACK_MAX_SCRIPT_BYTES,
    UNPACK_WRAPPERS, XARGS_VALUE_FLAGS,
};

/// 一次命令判定的结论。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CommandVerdict {
    /// vault 规则 `forbid`：确定性拒绝（`rule` = 命中的模式原文）。
    Forbid { rule: String },
    /// 越界动作：`rule` = 命中的 vault 模式或默认清单条目；`unsegmentable` = 整条因无法切段而按 review。
    Review {
        rule: Option<String>,
        unsegmentable: bool,
    },
    /// 不命中任何必审规则。
    None,
}

/// 展开的最大候选数（解析成本上限，超出按无法切段处理）。
const MAX_CANDIDATES: usize = 64;
/// 包装器递归（sudo / xargs / find -exec / shell 脚本）的总深度上限。
const MAX_DEPTH: u32 = 4;

/// 判定一条 argv（`cli_run` 的 command + args）。
pub fn evaluate(argv: &[String], vault_rules: &[CommandRule]) -> CommandVerdict {
    let mut candidates: Vec<Vec<String>> = Vec::new();
    let mut unsegmentable = false;
    expand(argv, 0, 0, &mut candidates, &mut unsegmentable);
    if candidates.len() > MAX_CANDIDATES {
        unsegmentable = true;
        candidates.truncate(MAX_CANDIDATES);
    }
    let mut review: Option<Option<String>> = None;
    for candidate in &candidates {
        let subjects = subjects_of(candidate);
        let hits: Vec<&CommandRule> = vault_rules
            .iter()
            .filter(|rule| subjects.iter().any(|s| pattern_matches(&rule.pattern, s)))
            .collect();
        if let Some(rule) = hits
            .iter()
            .find(|rule| rule.decision == CommandDecision::Forbid)
        {
            return CommandVerdict::Forbid {
                rule: rule.pattern.clone(),
            };
        }
        if let Some(rule) = hits
            .iter()
            .find(|rule| rule.decision == CommandDecision::Review)
        {
            review.get_or_insert(Some(rule.pattern.clone()));
            continue;
        }
        if !hits.is_empty() {
            // 只有 allow：免掉这个候选的默认清单条目。
            continue;
        }
        if let Some(label) = default_review_hit(candidate) {
            review.get_or_insert(Some(label));
        }
    }
    match review {
        Some(rule) => CommandVerdict::Review {
            rule,
            unsegmentable: false,
        },
        None if unsegmentable => CommandVerdict::Review {
            rule: None,
            unsegmentable: true,
        },
        None => CommandVerdict::None,
    }
}

/// 候选的匹配主体串：原样拼接，以及「命令名取末段小写」的形态（`/usr/bin/git push` 也命中 `git push *`）。
fn subjects_of(argv: &[String]) -> Vec<String> {
    let join = |parts: &[String]| {
        parts
            .iter()
            .filter(|s| !s.is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let mut subjects = vec![join(argv)];
    if let Some(first) = argv.first() {
        let base = command_basename(first);
        if !base.is_empty() && base != *first {
            let mut alt = argv.to_vec();
            alt[0] = base;
            subjects.push(join(&alt));
        }
    }
    subjects
}

/// 命令前缀模式匹配：以 `*` 结尾 ⇒ 词边界前缀匹配（星号前是空格时无参数形态同样命中），否则整串相等。
pub fn pattern_matches(pattern: &str, subject: &str) -> bool {
    match pattern.strip_suffix('*') {
        Some(prefix) => word_prefix_matches(prefix, subject),
        None => pattern == subject,
    }
}

/// 把 argv 展开成候选列表（argv 自己 + 包装器里的被包装命令 / 脚本各段）。
fn expand(
    argv: &[String],
    depth: u32,
    shell_depth: u32,
    out: &mut Vec<Vec<String>>,
    unsegmentable: &mut bool,
) {
    if out.len() > MAX_CANDIDATES {
        *unsegmentable = true;
        return;
    }
    out.push(argv.to_vec());
    let Some(command) = argv.first() else {
        return;
    };
    let name = command_basename(command);
    let args = &argv[1..];
    if depth >= MAX_DEPTH {
        if UNPACK_WRAPPERS.contains(&name.as_str())
            || DANGEROUS_WRAPPERS.contains(&name.as_str())
            || matches!(name.as_str(), "sudo" | "xargs" | "find")
        {
            *unsegmentable = true;
        }
        return;
    }
    if UNPACK_WRAPPERS.contains(&name.as_str()) {
        let Some(script) = unpackable_script(&name, args) else {
            // `bash script.sh` / 多重 flag / 裸包装器：内容不可知。
            *unsegmentable = true;
            return;
        };
        if shell_depth >= UNPACK_MAX_DEPTH || script.len() > UNPACK_MAX_SCRIPT_BYTES {
            *unsegmentable = true;
            return;
        }
        match split_linear_script(script) {
            Some(commands) if !commands.is_empty() && commands.len() <= UNPACK_MAX_COMMANDS => {
                for sub in &commands {
                    expand(sub, depth + 1, shell_depth + 1, out, unsegmentable);
                }
            }
            _ => *unsegmentable = true,
        }
        return;
    }
    if DANGEROUS_WRAPPERS.contains(&name.as_str()) {
        // fish / csh / ksh / cmd / powershell / pwsh / osascript / eval / exec：不解包。
        *unsegmentable = true;
        return;
    }
    match name.as_str() {
        "sudo" => {
            // 展开被包装命令：默认清单与 vault 规则都按被包装命令判；取不出时由 sudo 条目本身命中。
            if let Some(wrapped) = extract_wrapped_command(args, &SUDO_VALUE_FLAGS) {
                expand(&wrapped, depth + 1, shell_depth, out, unsegmentable);
            }
        }
        "xargs" => match extract_wrapped_command(args, &XARGS_VALUE_FLAGS) {
            Some(wrapped) => expand(&wrapped, depth + 1, shell_depth, out, unsegmentable),
            None => *unsegmentable = true,
        },
        "find" => expand_find_exec(args, depth, shell_depth, out, unsegmentable),
        _ => {}
    }
}

/// find 的 `-exec` / `-execdir` / `-ok` / `-okdir` 子句：命令到 `;` / `\;` / `+` 终止符为止；取不完整按无法切段。
fn expand_find_exec(
    args: &[String],
    depth: u32,
    shell_depth: u32,
    out: &mut Vec<Vec<String>>,
    unsegmentable: &mut bool,
) {
    const EXEC_FLAGS: [&str; 4] = ["-exec", "-execdir", "-ok", "-okdir"];
    let mut index = 0;
    while index < args.len() {
        if !EXEC_FLAGS.contains(&args[index].as_str()) {
            index += 1;
            continue;
        }
        let Some(command) = args.get(index + 1) else {
            *unsegmentable = true;
            return;
        };
        let mut end = index + 2;
        while end < args.len() && !is_exec_terminator(&args[end]) {
            end += 1;
        }
        if end >= args.len() {
            *unsegmentable = true;
            return;
        }
        let mut wrapped = vec![command.clone()];
        wrapped.extend(args[index + 2..end].iter().cloned());
        expand(&wrapped, depth + 1, shell_depth, out, unsegmentable);
        index = end + 1;
    }
}

// ---------------------------------------------------------------------------
// 内置默认必审清单（design §4）
// ---------------------------------------------------------------------------

/// 非 flag 参数（不以 `-` 起首）。
fn positionals(args: &[String]) -> impl Iterator<Item = &str> {
    args.iter()
        .map(String::as_str)
        .filter(|arg| !arg.starts_with('-'))
}

/// 短 flag 簇（`-rf` / `-R`）里是否含某个字母；`--` 起首的长选项不算。
fn cluster_has(arg: &str, letters: &[char]) -> bool {
    arg.strip_prefix('-')
        .filter(|rest| !rest.starts_with('-') && !rest.is_empty())
        .is_some_and(|rest| rest.chars().any(|ch| letters.contains(&ch)))
}

/// 默认必审清单是否命中这个**单条命令**（不展开包装器；展开由 [`evaluate`] 做）。命中返回条目名
///（进审查输入与批准卡的「命中的规则」）。
pub fn default_review_hit(argv: &[String]) -> Option<String> {
    let command = argv.first()?;
    let name = command_basename(command);
    let args = &argv[1..];
    let hit = |label: &str| Some(label.to_string());
    match name.as_str() {
        // 本地破坏。
        "rm" | "dd" | "shutdown" | "reboot" | "halt" | "poweroff" | "launchctl" | "crontab" => {
            hit(&name)
        }
        // sudo 按被包装命令判（`sudo rm` 命中 rm、`sudo ls` 不命中）；取不出被包装命令的裸 sudo 命中 sudo 条目本身
        // （spec「间接调用包装器递归」：宁多问勿漏拦）。
        "sudo" => extract_wrapped_command(args, &SUDO_VALUE_FLAGS)
            .is_none()
            .then(|| "sudo".to_string()),
        n if n == "mkfs" || n.starts_with("mkfs.") => hit("mkfs"),
        "diskutil" => args
            .iter()
            .any(|arg| arg.to_lowercase().starts_with("erase"))
            .then(|| "diskutil erase".to_string()),
        "chmod" | "chown" => (args
            .iter()
            .any(|arg| arg == "--recursive" || cluster_has(arg, &['R'])))
        .then(|| format!("{name} -R")),
        "git" => git_hit(args),
        // 远端写。
        "curl" => curl_hit(args),
        "wget" => args
            .iter()
            .any(|arg| {
                arg.starts_with("--post-")
                    || arg.starts_with("--body-")
                    || arg == "--method"
                    || arg.starts_with("--method=")
            })
            .then(|| "wget（POST / 自定义方法）".to_string()),
        "scp" | "sftp" | "ssh" => hit(&name),
        "rsync" => positionals(args)
            .any(|arg| arg.contains(':'))
            .then(|| "rsync（远端）".to_string()),
        "gh" => {
            let tokens: Vec<&str> = positionals(args).take(2).collect();
            let read_only = ["view", "list", "status", "search", "diff"];
            (!tokens.is_empty() && !tokens.iter().any(|token| read_only.contains(token)))
                .then(|| format!("gh {}", tokens.join(" ")))
        }
        "kubectl" => {
            let writes = ["apply", "delete", "patch", "edit", "scale"];
            positionals(args)
                .find(|arg| writes.contains(arg))
                .map(|arg| format!("kubectl {arg}"))
        }
        "terraform" => positionals(args)
            .find(|arg| matches!(*arg, "apply" | "destroy"))
            .map(|arg| format!("terraform {arg}")),
        // 发布。
        "npm" | "cargo" => {
            (positionals(args).next() == Some("publish")).then(|| format!("{name} publish"))
        }
        "twine" => (positionals(args).next() == Some("upload")).then(|| "twine upload".to_string()),
        _ => None,
    }
}

fn git_hit(args: &[String]) -> Option<String> {
    let (index, sub) = git_effective_subcommand_at(args)?;
    let rest = &args[index + 1..];
    match sub.as_str() {
        "push" => Some("git push".to_string()),
        "clean" => Some("git clean".to_string()),
        "reset" => rest
            .iter()
            .any(|arg| arg == "--hard")
            .then(|| "git reset --hard".to_string()),
        "branch" => rest
            .iter()
            .any(|arg| cluster_has(arg, &['D']))
            .then(|| "git branch -D".to_string()),
        "stash" => match rest.first().map(String::as_str) {
            Some("drop") => Some("git stash drop".to_string()),
            Some("clear") => Some("git stash clear".to_string()),
            _ => None,
        },
        _ => None,
    }
}

/// curl：带请求体 / 上传的形态，或 `-X` 为写方法。
fn curl_hit(args: &[String]) -> Option<String> {
    let label = || Some("curl（上传 / 写请求）".to_string());
    let write_method = |method: &str| {
        matches!(
            method.to_ascii_uppercase().as_str(),
            "POST" | "PUT" | "PATCH" | "DELETE"
        )
    };
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        if arg == "--" {
            break;
        }
        if arg.starts_with("--data")
            || arg.starts_with("--form")
            || arg == "--upload-file"
            || arg.starts_with("--upload-file=")
            || arg == "--json"
            || arg.starts_with("--json=")
        {
            return label();
        }
        if arg == "--request" || arg == "-X" {
            if args.get(index + 1).is_some_and(|m| write_method(m)) {
                return label();
            }
        } else if let Some(method) = arg.strip_prefix("--request=") {
            if write_method(method) {
                return label();
            }
        } else if let Some(method) = arg.strip_prefix("-X") {
            if write_method(method) {
                return label();
            }
        } else if cluster_has(arg, &['d', 'F', 'T']) && !arg.starts_with("-X") {
            return label();
        }
        index += 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn argv(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    fn rule(pattern: &str, decision: CommandDecision) -> CommandRule {
        CommandRule {
            pattern: pattern.to_string(),
            decision,
        }
    }

    fn reviewed(items: &[&str]) -> bool {
        matches!(evaluate(&argv(items), &[]), CommandVerdict::Review { .. })
    }

    #[test]
    fn default_list_local_destruction() {
        for case in [
            &["rm", "-rf", "x"][..],
            &["/bin/rm", "a"],
            &["git", "reset", "--hard"],
            &["git", "-C", "/tmp/x", "clean", "-fd"],
            &["git", "branch", "-D", "old"],
            &["git", "stash", "drop"],
            &["git", "stash", "clear"],
            &["dd", "if=/dev/zero", "of=x"],
            &["mkfs.ext4", "/dev/x"],
            &["diskutil", "eraseDisk", "x"],
            &["shutdown", "-h", "now"],
            &["sudo"],
            &["sudo", "-u", "root"],
            &["sudo", "rm", "-rf", "x"],
            &["chmod", "-R", "700", "x"],
            &["chown", "-Rv", "me", "x"],
            &["launchctl", "list"],
            &["crontab", "-l"],
        ] {
            assert!(reviewed(case), "{case:?} 应命中默认必审清单");
        }
        for case in [
            &["git", "status"][..],
            &["git", "reset", "--soft", "HEAD~1"],
            &["git", "branch", "-d", "merged"],
            &["git", "stash", "list"],
            &["ls", "-la"],
            &["chmod", "644", "x"],
            &["diskutil", "list"],
            &["sudo", "ls", "-la"],
        ] {
            assert!(!reviewed(case), "{case:?} 不应命中");
        }
    }

    #[test]
    fn default_list_remote_writes_and_publish() {
        for case in [
            &["git", "push"][..],
            &["curl", "-d", "x=1", "https://e.test"],
            &["curl", "--data-binary", "@f", "https://e.test"],
            &["curl", "-F", "a=@f", "https://e.test"],
            &["curl", "--upload-file", "f", "https://e.test"],
            &["curl", "-T", "f", "https://e.test"],
            &["curl", "-X", "POST", "https://e.test"],
            &["curl", "-XPUT", "https://e.test"],
            &["curl", "--request=delete", "https://e.test"],
            &["wget", "--post-data=a=1", "https://e.test"],
            &["wget", "--method=PUT", "https://e.test"],
            &["scp", "a", "h:b"],
            &["sftp", "h"],
            &["ssh", "h"],
            &["rsync", "-a", "src/", "host:dst/"],
            &["gh", "pr", "create"],
            &["gh", "api", "repos/x/y", "-X", "POST"],
            &["kubectl", "apply", "-f", "x.yaml"],
            &["kubectl", "-n", "prod", "delete", "pod", "x"],
            &["terraform", "destroy"],
            &["npm", "publish"],
            &["cargo", "publish"],
            &["twine", "upload", "dist/*"],
        ] {
            assert!(reviewed(case), "{case:?} 应命中默认必审清单");
        }
        for case in [
            &["curl", "-sS", "https://e.test"][..],
            &["curl", "-X", "GET", "https://e.test"],
            &["curl", "-fsSL", "-o", "out", "https://e.test"],
            &["wget", "https://e.test"],
            &["rsync", "-a", "a/", "b/"],
            &["gh", "pr", "view", "1"],
            &["gh", "pr", "list"],
            &["gh", "status"],
            &["gh", "search", "repos", "x"],
            &["gh", "pr", "diff"],
            &["kubectl", "get", "pods"],
            &["terraform", "plan"],
            &["npm", "install"],
            &["cargo", "build"],
            &["git", "pull"],
        ] {
            assert!(!reviewed(case), "{case:?} 不应命中");
        }
    }

    #[test]
    fn wrapper_scripts_are_matched_segment_by_segment() {
        // 第二段命中 git push。
        let v = evaluate(&argv(&["bash", "-lc", "git add -A && git push"]), &[]);
        assert_eq!(
            v,
            CommandVerdict::Review {
                rule: Some("git push".to_string()),
                unsegmentable: false
            }
        );
        // 数据仓库查询形态：线性、字面参数、管道——不命中、也不是无法切段。
        assert_eq!(
            evaluate(
                &argv(&[
                    "bash",
                    "-lc",
                    "warehouse-cli query 'select 1; select 2' | jq ."
                ]),
                &[]
            ),
            CommandVerdict::None
        );
        assert_eq!(
            evaluate(
                &argv(&[
                    "zsh",
                    "-c",
                    "ls -la 2>/dev/null; echo ---; ls docs | tail -5"
                ]),
                &[]
            ),
            CommandVerdict::None
        );
        // `bash -lc "ls; rm -rf /tmp/x"`：含 rm 的一段命中。
        assert!(reviewed(&["bash", "-lc", "ls; rm -rf /tmp/x"]));
        // mkdir 一段不在清单里。
        assert_eq!(
            evaluate(&argv(&["bash", "-lc", "mkdir docs/new"]), &[]),
            CommandVerdict::None
        );
    }

    #[test]
    fn unsegmentable_shapes_are_reviewed_as_a_whole() {
        for case in [
            &["bash", "-lc", "echo $HOME"][..],
            &["bash", "-lc", "ls > docs/a.md"],
            &["bash", "-lc", "cat < /etc/passwd"],
            &["bash", "-lc", "echo $(date)"],
            &["bash", "-lc", "echo `date`"],
            &["bash", "-lc", "cat <<EOF\nx\nEOF"],
            &["bash", "-lc", "f() { ls; }; f"],
            &["bash", "-lc", "ls\nls"],
            &["bash", "script.sh"],
            &["bash", "-x", "-c", "ls"],
            &["bash"],
            &["fish", "-c", "ls"],
            &["eval", "ls"],
            &["bash", "-lc", "bash -lc \"bash -c 'ls'\""],
            &["xargs"],
        ] {
            assert_eq!(
                evaluate(&argv(case), &[]),
                CommandVerdict::Review {
                    rule: None,
                    unsegmentable: true
                },
                "{case:?}"
            );
        }
    }

    #[test]
    fn indirect_wrappers_expand_to_the_wrapped_command() {
        assert!(reviewed(&["sudo", "rm", "-rf", "/tmp/x"]));
        assert!(reviewed(&["xargs", "rm"]));
        assert!(reviewed(&["find", ".", "-exec", "rm", "{}", ";"]));
        assert!(reviewed(&["sudo"]));
        // 被包装命令只读：sudo / xargs / find -exec 不命中（spec：`sudo ls -la` 在沙箱内直接执行）。
        assert_eq!(
            evaluate(&argv(&["sudo", "ls", "-la"]), &[]),
            CommandVerdict::None
        );
        assert_eq!(
            evaluate(&argv(&["xargs", "-n", "1", "ls"]), &[]),
            CommandVerdict::None
        );
        assert_eq!(
            evaluate(&argv(&["find", ".", "-name", "*.md"]), &[]),
            CommandVerdict::None
        );
    }

    #[test]
    fn vault_rules_have_priority_and_forbid_beats_review_beats_allow() {
        let rules = [
            rule("git push *", CommandDecision::Allow),
            rule("warehouse-cli write *", CommandDecision::Review),
            rule("npm run deploy*", CommandDecision::Forbid),
        ];
        // allow 免掉默认条目。
        assert_eq!(
            evaluate(&argv(&["git", "push"]), &rules),
            CommandVerdict::None
        );
        assert_eq!(
            evaluate(&argv(&["git", "push", "origin", "main"]), &rules),
            CommandVerdict::None
        );
        // 词边界：git pushx 不被 `git push *` 命中（也不命中默认清单）。
        assert_eq!(
            evaluate(&argv(&["git", "pushx"]), &rules),
            CommandVerdict::None
        );
        // review 规则。
        assert_eq!(
            evaluate(&argv(&["warehouse-cli", "write", "t", "1"]), &rules),
            CommandVerdict::Review {
                rule: Some("warehouse-cli write *".into()),
                unsegmentable: false
            }
        );
        assert_eq!(
            evaluate(&argv(&["warehouse-cli", "query", "t"]), &rules),
            CommandVerdict::None
        );
        // forbid，且包装器里的段也认。
        assert_eq!(
            evaluate(&argv(&["npm", "run", "deploy:prod"]), &rules),
            CommandVerdict::Forbid {
                rule: "npm run deploy*".into()
            }
        );
        assert_eq!(
            evaluate(&argv(&["bash", "-lc", "ls && npm run deploy"]), &rules),
            CommandVerdict::Forbid {
                rule: "npm run deploy*".into()
            }
        );
        // 同一命令多条规则：forbid > review > allow。
        let mixed = [
            rule("rm *", CommandDecision::Allow),
            rule("rm *", CommandDecision::Review),
            rule("rm -rf *", CommandDecision::Forbid),
        ];
        assert_eq!(
            evaluate(&argv(&["rm", "-rf", "x"]), &mixed),
            CommandVerdict::Forbid {
                rule: "rm -rf *".into()
            }
        );
        assert!(matches!(
            evaluate(&argv(&["rm", "x"]), &mixed),
            CommandVerdict::Review { .. }
        ));
    }

    #[test]
    fn allow_cannot_waive_an_unsegmentable_script_or_sudo_wrapper_entry() {
        let rules = [
            rule("bash *", CommandDecision::Allow),
            rule("git push *", CommandDecision::Allow),
        ];
        // 无法切段的脚本：allow 免不掉。
        assert!(matches!(
            evaluate(&argv(&["bash", "-lc", "echo $HOME"]), &rules),
            CommandVerdict::Review { .. }
        ));
        // 裸 sudo（取不出被包装命令）命中 sudo 条目，allow 其它命令免不掉它。
        assert!(matches!(
            evaluate(&argv(&["sudo"]), &rules),
            CommandVerdict::Review { .. }
        ));
        // sudo 按被包装命令判：被包装命令被 allow 免掉，整条就免审。
        assert_eq!(
            evaluate(&argv(&["sudo", "git", "push"]), &rules),
            CommandVerdict::None
        );
    }

    #[test]
    fn basename_forms_match_vault_patterns() {
        let rules = [rule("git push *", CommandDecision::Forbid)];
        assert!(matches!(
            evaluate(&argv(&["/usr/bin/git", "push"]), &rules),
            CommandVerdict::Forbid { .. }
        ));
    }
}
