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

/// 把 argv 展开成候选列表（argv 自己 + 透明前缀剥掉后的命令 + 包装器里的被包装命令 / 脚本各段）。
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
    // 段首是 shell 保留字 / 修饰词（`then` `do` `!` `noglob` `builtin` …）：真正的命令在它后面，名单匹配会落空
    // （评审 review-c-r1-delta1 N-P2-1）。整条按无法切段送审。
    if SHELL_SEGMENT_HEADS.contains(&command.as_str())
        || SHELL_SEGMENT_HEADS.contains(&name.as_str())
    {
        *unsegmentable = true;
        return;
    }
    if depth >= MAX_DEPTH {
        if UNPACK_WRAPPERS.contains(&name.as_str())
            || DANGEROUS_WRAPPERS.contains(&name.as_str())
            || is_transparent_prefix(command)
            || matches!(name.as_str(), "xargs" | "find")
        {
            *unsegmentable = true;
        }
        return;
    }
    // 透明前缀（`env` / `nohup` / `timeout` / 行首 `VAR=val` / …）：剥掉后按被包装命令继续匹配，
    // 否则加一个前缀就能绕过必审清单（评审 review-c-r1 P2-1）。原命令也留在候选里（`sudo` 条目靠它命中）。
    match strip_transparent_prefix(argv) {
        Strip::NotPrefix => {}
        Strip::Nothing => return,
        Strip::Opaque => {
            *unsegmentable = true;
            return;
        }
        Strip::Stripped(rest) => {
            expand(&rest, depth + 1, shell_depth, out, unsegmentable);
            return;
        }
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
        match split_review_script(script) {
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
        // fish / csh / ksh / cmd / powershell / pwsh / osascript / eval：不解包。
        *unsegmentable = true;
        return;
    }
    // 内联代码解释器（`python3 -c` / `node -e` / …）：代码在参数里，不可静态切段 ⇒ 整条送审。
    if inline_code_interpreter(&name, args) || interpreter_reads_stdin(&name, args) {
        *unsegmentable = true;
        return;
    }
    match name.as_str() {
        // xargs 的参数来自 stdin（`printf push | xargs git`）：被包装命令的参数在静态上不可知，按参数判定的条目
        // 都会落空——**任何形态**都送审（评审 review-c-r1-delta1 N-P2-1）。被包装命令仍展开，让 forbid 规则 /
        // 默认清单的条目名也能带出来。
        "xargs" => {
            *unsegmentable = true;
            if let Some(wrapped) = extract_wrapped_command(args, &XARGS_VALUE_FLAGS) {
                expand(&wrapped, depth + 1, shell_depth, out, unsegmentable);
            }
        }
        "find" => expand_find_exec(args, depth, shell_depth, out, unsegmentable),
        _ => {}
    }
}

/// 段首不是命令名的 shell 词：流程控制保留字、分组符、`!`，以及 zsh / bash 的前置修饰词。
/// 命中即整条按无法切段处理（真正的命令在后面，且可能带任意嵌套）。
const SHELL_SEGMENT_HEADS: [&str; 29] = [
    "if",
    "then",
    "elif",
    "else",
    "fi",
    "do",
    "done",
    "while",
    "until",
    "for",
    "case",
    "esac",
    "select",
    "function",
    "coproc",
    "!",
    "{",
    "}",
    "[[",
    "(",
    ")",
    "noglob",
    "nocorrect",
    "builtin",
    "-",
    "repeat",
    "foreach",
    "end",
    "always",
];

// ---------------------------------------------------------------------------
// 透明前缀（评审 review-c-r1 P2-1）
// ---------------------------------------------------------------------------

enum Strip {
    /// 不是前缀。
    NotPrefix,
    /// 是前缀，剥掉后的命令。
    Stripped(Vec<String>),
    /// 是前缀但后面没有被包装的命令（`env` 只打印环境、`nohup` 缺参数……）：没有可匹配的内容。
    Nothing,
    /// 是前缀但形态看不懂（`env -S`、未知选项……）：宁可整条送审。
    Opaque,
}

/// 行首 `NAME=value` 赋值词（POSIX 变量名）。
/// 会把配置 / 命令注入 git 的环境变量（`git` 的 `-c` 在环境里的等价物，以及能指定外部程序的几个）：出现在前缀赋值里
/// ⇒ 整条送审（评审 review-c-r1-delta1 N-P2-1）。
fn is_git_injection_assignment(word: &str) -> bool {
    let Some((name, _)) = word.split_once('=') else {
        return false;
    };
    name.starts_with("GIT_CONFIG")
        || matches!(
            name,
            "GIT_SSH" | "GIT_SSH_COMMAND" | "GIT_EXEC_PATH" | "GIT_ASKPASS" | "GIT_EXTERNAL_DIFF"
        )
}

fn is_assignment(word: &str) -> bool {
    let Some((name, _)) = word.split_once('=') else {
        return false;
    };
    let mut chars = name.chars();
    matches!(chars.next(), Some(c) if c == '_' || c.is_ascii_alphabetic())
        && chars.all(|c| c == '_' || c.is_ascii_alphanumeric())
}

const PREFIX_NAMES: [&str; 12] = [
    "xcrun",
    "script",
    "env",
    "nohup",
    "timeout",
    "nice",
    "time",
    "command",
    "exec",
    "stdbuf",
    "caffeinate",
    "arch",
];

fn is_transparent_prefix(command: &str) -> bool {
    is_assignment(command)
        || PREFIX_NAMES.contains(&command_basename(command).as_str())
        || command_basename(command) == "sudo"
}

/// 跳过选项，返回第一个非选项下标。`value_flags` 是**独立取值**的选项（值在下一个词）；`flags` 是无值选项；
/// 选项 `--x=value` / `-xVALUE`（以 `value_flags` 的短形态开头）按整词跳过。遇到未知选项返回 `None`。
fn skip_options(args: &[String], flags: &[&str], value_flags: &[&str]) -> Option<usize> {
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        if arg == "--" {
            return Some(index + 1);
        }
        if !arg.starts_with('-') || arg == "-" {
            return Some(index);
        }
        if flags.contains(&arg) {
            index += 1;
        } else if value_flags.contains(&arg) {
            index += 2;
        } else if arg.starts_with("--") && arg.contains('=') {
            index += 1;
        } else if value_flags
            .iter()
            .any(|flag| flag.len() == 2 && !flag.starts_with("--") && arg.starts_with(flag))
        {
            // `-sKILL` / `-n10` 这类取值紧贴短选项的写法。
            index += 1;
        } else {
            return None;
        }
    }
    Some(index)
}

fn strip_transparent_prefix(argv: &[String]) -> Strip {
    let Some(first) = argv.first() else {
        return Strip::Nothing;
    };
    let rest_from = |index: usize| -> Strip {
        if index >= argv.len() {
            Strip::Nothing
        } else {
            Strip::Stripped(argv[index..].to_vec())
        }
    };
    if is_assignment(first) {
        if is_git_injection_assignment(first) {
            return Strip::Opaque;
        }
        return rest_from(1);
    }
    let args = &argv[1..];
    match command_basename(first).as_str() {
        "env" => {
            let mut index = 0;
            // env 自己的选项。
            loop {
                let Some(arg) = args.get(index).map(String::as_str) else {
                    return Strip::Nothing;
                };
                match arg {
                    "--" => {
                        index += 1;
                        break;
                    }
                    "-i" | "-0" | "-v" | "--ignore-environment" | "--null" | "--debug" => {
                        index += 1
                    }
                    "-u" | "--unset" | "-C" | "--chdir" | "-P" => index += 2,
                    _ if arg.starts_with("--unset=") || arg.starts_with("--chdir=") => index += 1,
                    _ if arg.starts_with("-S")
                        || arg == "--split-string"
                        || arg.starts_with("--split-string=") =>
                    {
                        return Strip::Opaque
                    }
                    _ if arg.starts_with('-') && arg.len() > 1 => return Strip::Opaque,
                    _ => break,
                }
            }
            while args.get(index).is_some_and(|word| is_assignment(word)) {
                if is_git_injection_assignment(&args[index]) {
                    return Strip::Opaque;
                }
                index += 1;
            }
            rest_from(index + 1)
        }
        "nohup" => match skip_options(args, &[], &[]) {
            Some(index) => rest_from(index + 1),
            None => Strip::Opaque,
        },
        "timeout" => {
            let flags = ["--foreground", "--preserve-status", "-v", "--verbose"];
            let values = ["-s", "--signal", "-k", "--kill-after"];
            match skip_options(args, &flags, &values) {
                // 下一个词是时长，再下一个才是命令。
                Some(index) => rest_from(index + 2),
                None => Strip::Opaque,
            }
        }
        "nice" => {
            // `nice -n 10 cmd` / `nice -10 cmd` / `nice --adjustment=10 cmd`
            let mut index = 0;
            if let Some(arg) = args.first() {
                if arg == "-n" || arg == "--adjustment" {
                    index = 2;
                } else if arg.starts_with("-n")
                    || arg.starts_with("--adjustment=")
                    || (arg.len() > 1
                        && arg.starts_with('-')
                        && arg[1..].chars().all(|c| c.is_ascii_digit()))
                {
                    index = 1;
                }
            }
            rest_from(index + 1)
        }
        "time" => match skip_options(args, &["-p", "-l", "-h", "-a", "-v"], &["-o", "-f"]) {
            Some(index) => rest_from(index + 1),
            None => Strip::Opaque,
        },
        "command" => {
            if args
                .iter()
                .take_while(|a| a.starts_with('-'))
                .any(|a| a == "-v" || a == "-V")
            {
                return Strip::Nothing; // 只查命令，不执行。
            }
            match skip_options(args, &["-p"], &[]) {
                Some(index) => rest_from(index + 1),
                None => Strip::Opaque,
            }
        }
        "exec" => match skip_options(args, &["-c", "-l"], &["-a"]) {
            Some(index) => rest_from(index + 1),
            None => Strip::Opaque,
        },
        "sudo" => match extract_wrapped_command(args, &SUDO_VALUE_FLAGS) {
            Some(wrapped) => Strip::Stripped(wrapped),
            None => Strip::Nothing,
        },
        // xcrun [选项] 命令 …：`--find` / `--show-*` 这类只查路径不执行的形态没有被包装命令。
        "xcrun" => {
            if args
                .iter()
                .take_while(|a| a.starts_with('-'))
                .any(|a| a == "-f" || a == "--find" || a.starts_with("--show-"))
            {
                return Strip::Nothing;
            }
            match skip_options(
                args,
                &[
                    "-v",
                    "--verbose",
                    "-n",
                    "--no-cache",
                    "-k",
                    "--kill-cache",
                    "-r",
                    "--run",
                    "--log",
                ],
                &["--sdk", "-sdk", "--toolchain", "-toolchain"],
            ) {
                Some(index) => rest_from(index + 1),
                None => Strip::Opaque,
            }
        }
        // script（macOS：`script [-aeFkqr] [-t 秒] 文件 [命令 …]`；GNU：`-c 命令`）。
        "script" => {
            if args.iter().any(|a| a == "-c" || a.starts_with("--command")) {
                return Strip::Opaque; // 命令在一个字符串参数里。
            }
            match skip_options(
                args,
                &["-a", "-e", "-F", "-k", "-q", "-r", "-f", "--flush"],
                &["-t"],
            ) {
                // 第一个非选项词是记录文件，其后才是命令。
                Some(index) => rest_from(index + 2),
                None => Strip::Opaque,
            }
        }
        "stdbuf" => {
            match skip_options(
                args,
                &[],
                &["-i", "-o", "-e", "--input", "--output", "--error"],
            ) {
                Some(index) => rest_from(index + 1),
                None => Strip::Opaque,
            }
        }
        "caffeinate" => match skip_options(args, &["-d", "-i", "-m", "-s", "-u"], &["-t", "-w"]) {
            Some(index) => rest_from(index + 1),
            None => Strip::Opaque,
        },
        "arch" => match skip_options(
            args,
            &["-arm64", "-x86_64", "-i386", "-x86_64h", "-c"],
            &["-e"],
        ) {
            Some(index) => rest_from(index + 1),
            None => Strip::Opaque,
        },
        _ => Strip::NotPrefix,
    }
}

/// 内联代码解释器：代码就在参数里（`python3 -c "…"` / `node -e` / `perl -e` / `ruby -e` / `deno eval` …）。
fn inline_code_interpreter(name: &str, args: &[String]) -> bool {
    let is_python = name == "python"
        || name == "pythonw"
        || (name.starts_with("python")
            && name[6..].chars().all(|c| c.is_ascii_digit() || c == '.'));
    // 扫描脚本名之前的选项：命中任一标记 ⇒ 内联。
    let scan = |inline: &dyn Fn(&str) -> Option<bool>| -> bool {
        let mut index = 0;
        while let Some(arg) = args.get(index) {
            if !arg.starts_with('-') || arg == "-" {
                return false; // 脚本名 / 模块名：到此为止。
            }
            match inline(arg) {
                Some(true) => return true,
                Some(false) => return false,
                None => {}
            }
            index += 1;
        }
        false
    };
    if is_python {
        return scan(&|arg| {
            if arg.starts_with("--") {
                return None;
            }
            for ch in arg[1..].chars() {
                match ch {
                    'c' => return Some(true),
                    'm' => return Some(false), // `-m module`：运行模块，不是内联代码。
                    _ => {}
                }
            }
            None
        });
    }
    match name {
        "node" | "nodejs" | "bun" => scan(&|arg| {
            if arg.starts_with("--") {
                return (arg == "--eval"
                    || arg.starts_with("--eval=")
                    || arg == "--print"
                    || arg.starts_with("--print="))
                .then_some(true);
            }
            arg[1..]
                .chars()
                .any(|c| c == 'e' || c == 'p')
                .then_some(true)
        }),
        "perl" => scan(&|arg| {
            if arg.starts_with("--") {
                return None;
            }
            arg[1..]
                .chars()
                .any(|c| c == 'e' || c == 'E')
                .then_some(true)
        }),
        "ruby" | "php" | "lua" | "osascript" => {
            let marker = match name {
                "php" => 'r',
                _ => 'e',
            };
            scan(&|arg| {
                if arg.starts_with("--") {
                    return None;
                }
                arg[1..].chars().any(|c| c == marker).then_some(true)
            })
        }
        "deno" => args
            .iter()
            .find(|a| !a.starts_with('-'))
            .is_some_and(|a| a == "eval"),
        _ => false,
    }
}

/// 解释器没有脚本参数（或脚本参数是 `-`）：代码从 stdin 来（`echo '…' | python3`、`… | node`），与内联代码同类
/// （评审 review-c-r1-delta1 N-P2-1）。`--version` / `--help` 这类只打印信息的形态、`python -m module` 不算。
fn interpreter_reads_stdin(name: &str, args: &[String]) -> bool {
    let is_python = name == "python"
        || name == "pythonw"
        || (name.starts_with("python")
            && name[6..].chars().all(|c| c.is_ascii_digit() || c == '.'));
    // (info 选项, 取下一个词作值的选项, 取模块 / 运行子命令的选项)
    let (info, value_opts, module_opts): (&[&str], &[&str], &[&str]) = if is_python {
        (
            &["-V", "--version", "-h", "--help"],
            &["-W", "-X", "-Q"],
            &["-m"],
        )
    } else {
        match name {
            "node" | "nodejs" => (
                &["-v", "--version", "-h", "--help", "--v8-options"],
                &[
                    "-r",
                    "--require",
                    "--import",
                    "--loader",
                    "--experimental-loader",
                    "-C",
                    "--conditions",
                ],
                &[],
            ),
            "perl" => (
                &["-v", "-V", "--version", "-h", "--help"],
                &["-I", "-M", "-m"],
                &[],
            ),
            "ruby" => (
                &["-v", "--version", "-h", "--help"],
                &["-I", "-r", "-C", "-E"],
                &[],
            ),
            "php" => (
                &["-v", "--version", "-h", "--help", "-i", "-m"],
                &["-d", "-c"],
                &[],
            ),
            "lua" | "luajit" => (&["-v", "--version", "-h", "--help"], &["-l"], &[]),
            "deno" => {
                // `deno repl` / `deno run -` 读 stdin；其余子命令（run script / test / …）不是。
                return args.first().is_some_and(|a| a == "repl") || args.iter().any(|a| a == "-");
            }
            _ => return false,
        }
    };
    let mut index = 0;
    while let Some(arg) = args.get(index) {
        let arg = arg.as_str();
        if arg == "-" {
            return true;
        }
        if arg == "--" {
            return args.get(index + 1).is_none_or(|next| next == "-");
        }
        if !arg.starts_with('-') {
            return false; // 脚本文件。
        }
        if info.contains(&arg) || module_opts.contains(&arg) {
            return false;
        }
        index += if value_opts.contains(&arg) { 2 } else { 1 };
    }
    true
}

/// 把 shell 脚本切成命令段（评审 review-c-r1 P3-1，对齐 spec「必审命令规则」）：先按**引号外的换行**切成行
///（引号内的换行、反斜杠续行、here-doc 都让整条无法切段），再对每行按 `;` `&&` `||` `|` 切段。
/// 空行与整行注释跳过。任何一行切不出 ⇒ `None`（整条按 review）。
fn split_review_script(script: &str) -> Option<Vec<Vec<String>>> {
    let mut lines: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    for ch in script.chars() {
        match (quote, ch) {
            (None, '\n') => lines.push(std::mem::take(&mut current)),
            (None, '\'' | '"') => {
                quote = Some(ch);
                current.push(ch);
            }
            (Some(q), c) if c == q => {
                quote = None;
                current.push(c);
            }
            (_, c) => current.push(c),
        }
    }
    if quote.is_some() {
        return None;
    }
    lines.push(current);
    let mut commands = Vec::new();
    for line in lines {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        commands.extend(split_linear_script(trimmed)?);
    }
    Some(commands)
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
        "rm" | "dd" | "shutdown" | "reboot" | "halt" | "poweroff" | "launchctl" | "crontab"
        | "unlink" => hit(&name),
        "find" => args
            .iter()
            .any(|arg| arg == "-delete")
            .then(|| "find -delete".to_string()),
        // sudo 按被包装命令判（`sudo rm` 命中 rm、`sudo ls` 不命中）；取不出被包装命令的裸 sudo 命中 sudo 条目本身
        // （spec「间接调用包装器递归」：宁多问勿漏拦）。
        // design §4：`sudo` 无条件必审（被包装命令另按各自规则匹配，两者取并）。
        "sudo" => hit("sudo"),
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
    // 全局 `-c name=value` / `--config-env` 能注入别名（`-c alias.p=push p`）与外部命令（`core.sshCommand`）：
    // 子命令之前出现即送审，不再逐个猜它会变成什么（评审 review-c-r1-delta1 N-P2-1）。
    let global_end = git_effective_subcommand_at(args)
        .map(|(index, _)| index)
        .unwrap_or(args.len());
    if args[..global_end]
        .iter()
        .any(|arg| arg == "-c" || arg == "--config-env" || arg.starts_with("--config-env="))
    {
        return Some("git -c（配置注入）".to_string());
    }
    let (index, sub) = git_effective_subcommand_at(args)?;
    let rest = &args[index + 1..];
    match sub.as_str() {
        "push" => Some("git push".to_string()),
        "clean" => Some("git clean".to_string()),
        "send-pack" => Some("git send-pack".to_string()),
        "reset" => rest
            .iter()
            .any(|arg| arg == "--hard")
            .then(|| "git reset --hard".to_string()),
        // 强删分支：`-D`、`--delete --force`、`-d -f`、`-df`（删除标志与强制标志同时在场）。
        "branch" => {
            let force = rest
                .iter()
                .any(|arg| arg == "--force" || cluster_has(arg, &['f', 'D']));
            let delete = rest
                .iter()
                .any(|arg| arg == "--delete" || cluster_has(arg, &['d', 'D']));
            (force && delete).then(|| "git branch -D".to_string())
        }
        "stash" => match rest.first().map(String::as_str) {
            Some("drop") => Some("git stash drop".to_string()),
            Some("clear") => Some("git stash clear".to_string()),
            _ => None,
        },
        _ => None,
    }
}

/// curl：带请求体 / 上传的形态，或请求方法为写方法。短选项簇逐字符读（`-sX DELETE`、`-XPOST`、`-sd x`）：
/// 遇到取值的短选项（`-o` `-H` `-u` …）后簇里剩下的字符是它的值，不再当选项读。
fn curl_hit(args: &[String]) -> Option<String> {
    const VALUE_SHORT: [char; 21] = [
        'o', 'H', 'u', 'A', 'e', 'm', 'K', 'w', 'x', 'y', 'Y', 'z', 'E', 'c', 'b', 'C', 'D', 't',
        'r', 'Q', 'U',
    ];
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
        if let Some(long) = arg.strip_prefix("--") {
            if long.starts_with("data")
                || long.starts_with("form")
                || long == "upload-file"
                || long.starts_with("upload-file=")
                || long == "json"
                || long.starts_with("json=")
                || long == "config"
                || long.starts_with("config=")
            {
                // `--config` 读配置文件：文件里可以带 `data` / `request` / `url`，静态上不可知。
                return label();
            }
            if long == "request" {
                if args.get(index + 1).is_some_and(|m| write_method(m)) {
                    return label();
                }
            } else if let Some(method) = long.strip_prefix("request=") {
                if write_method(method) {
                    return label();
                }
            }
        } else if let Some(cluster) = arg.strip_prefix('-').filter(|c| !c.is_empty()) {
            let chars: Vec<char> = cluster.chars().collect();
            for (position, ch) in chars.iter().enumerate() {
                match ch {
                    'd' | 'F' | 'T' | 'K' => return label(),
                    'X' => {
                        let attached: String = chars[position + 1..].iter().collect();
                        let method = if attached.is_empty() {
                            args.get(index + 1).map(String::as_str).unwrap_or("")
                        } else {
                            attached.as_str()
                        };
                        if write_method(method) {
                            return label();
                        }
                        break;
                    }
                    c if VALUE_SHORT.contains(c) => break,
                    _ => {}
                }
            }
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
            &["sudo", "ls", "-la"],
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
        // `sudo` 无条件必审（design §4）：被包装命令只读也一样；find -exec 按被包装命令判；
        // xargs 的参数来自 stdin，任何形态都送审（下面单独的用例）。
        assert!(reviewed(&["sudo", "ls", "-la"]));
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
        // sudo 条目自己无条件命中：被包装命令（git push）被 allow 免掉，整条仍因 sudo 必审，且规则名是 sudo。
        assert_eq!(
            evaluate(&argv(&["sudo", "git", "push"]), &rules),
            CommandVerdict::Review {
                rule: Some("sudo".into()),
                unsegmentable: false
            }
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

    // ---- 评审 review-c-r1 P2-1 / P3-1 / P3-3 ----

    #[test]
    fn transparent_prefixes_do_not_hide_review_entries() {
        for case in [
            &["env", "git", "push"][..],
            &["env", "-i", "FOO=1", "BAR=2", "git", "push", "origin"],
            &["env", "-u", "HOME", "git", "push"],
            &["env", "--", "git", "push"],
            &["FOO=1", "git", "push"],
            &["GIT_TRACE=0", "FOO=bar", "rm", "-rf", "x"],
            &["nohup", "git", "push"],
            &["timeout", "30", "git", "push"],
            &["timeout", "-s", "KILL", "-k", "5", "30", "git", "push"],
            &["timeout", "--signal=KILL", "30s", "rm", "x"],
            &["nice", "git", "push"],
            &["nice", "-n", "10", "git", "push"],
            &["nice", "-10", "git", "push"],
            &["time", "git", "push"],
            &["time", "-p", "git", "push"],
            &["command", "git", "push"],
            &["exec", "git", "push"],
            &["exec", "-a", "x", "git", "push"],
            &["stdbuf", "-oL", "git", "push"],
            &["stdbuf", "-o", "L", "git", "push"],
            &["caffeinate", "-i", "git", "push"],
            &["caffeinate", "-t", "60", "git", "push"],
            &["arch", "-arm64", "git", "push"],
            &[
                "env", "nohup", "timeout", "5", "nice", "-n", "5", "git", "push",
            ],
            &["sudo", "-u", "me", "env", "FOO=1", "git", "push"],
            &["bash", "-lc", "GIT_TRACE=0 git push origin main"],
            &["bash", "-lc", "env FOO=1 git push"],
            &["bash", "-lc", "ls && nohup rm -rf /tmp/x"],
            &["xargs", "env", "git", "push"],
            &["find", ".", "-exec", "env", "rm", "{}", ";"],
        ] {
            assert!(reviewed(case), "{case:?} 应命中（前缀不得绕过必审清单）");
        }
        // 对照：前缀后面是只读命令 ⇒ 不命中；`env` 只打印环境 / `command -v` 只查命令 ⇒ 没有被包装命令。
        for case in [
            &["env", "FOO=1", "ls"][..],
            &["nohup", "ls"],
            &["timeout", "30", "ls", "-la"],
            &["nice", "-n", "5", "ls"],
            &["time", "ls"],
            &["command", "ls"],
            &["FOO=1", "ls"],
            &["env"],
            &["env", "FOO=1"],
            &["command", "-v", "git"],
            &["nohup"],
        ] {
            assert_eq!(evaluate(&argv(case), &[]), CommandVerdict::None, "{case:?}");
        }
        // 形态看不懂的前缀（`env -S`、未知选项）⇒ 整条送审，不是放行。
        for case in [
            &["env", "-S", "git push"][..],
            &["env", "--bogus", "git", "push"],
            &["timeout", "--bogus", "5", "ls"],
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
        // vault 的 forbid 规则同样看得穿前缀。
        let forbid = [rule("npm run deploy*", CommandDecision::Forbid)];
        for case in [
            &["env", "CI=1", "npm", "run", "deploy"][..],
            &["nohup", "npm", "run", "deploy:prod"],
            &["bash", "-lc", "CI=1 npm run deploy"],
        ] {
            assert!(
                matches!(
                    evaluate(&argv(case), &forbid),
                    CommandVerdict::Forbid { .. }
                ),
                "{case:?}"
            );
        }
    }

    #[test]
    fn inline_code_interpreters_are_unsegmentable() {
        for case in [
            &["python3", "-c", "import os; os.system('git push')"][..],
            &["python", "-c", "print(1)"],
            &["python3.12", "-c", "print(1)"],
            &["python3", "-Bc", "print(1)"],
            &[
                "node",
                "-e",
                "require('child_process').execSync('git push')",
            ],
            &["node", "--eval", "1"],
            &["node", "-p", "1"],
            &["node", "-pe", "1"],
            &["perl", "-e", "system('git push')"],
            &["perl", "-pe", "s/a/b/"],
            &["perl", "-E", "say 1"],
            &["ruby", "-e", "system('git push')"],
            &["osascript", "-e", "tell application \"Finder\" to quit"],
            &["deno", "eval", "Deno.exit()"],
            &["php", "-r", "echo 1;"],
            &["lua", "-e", "print(1)"],
            &["env", "FOO=1", "python3", "-c", "1"],
            &["bash", "-lc", "python3 -c 'print(1)'"],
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
        // 对照：跑脚本文件 / 模块 / 无参不是内联代码。
        for case in [
            &["python3", "script.py"][..],
            &["python3", "-m", "http.server"],
            &["python3", "--version"],
            &["node", "build.js", "-e", "x"],
            &["node", "--version"],
            &["perl", "script.pl"],
            &["ruby", "script.rb"],
            &["deno", "run", "main.ts"],
        ] {
            assert_eq!(evaluate(&argv(case), &[]), CommandVerdict::None, "{case:?}");
        }
        // vault 的 allow 免不掉「不可切段」。
        let allow = [rule("python3 *", CommandDecision::Allow)];
        assert!(matches!(
            evaluate(&argv(&["python3", "-c", "1"]), &allow),
            CommandVerdict::Review {
                unsegmentable: true,
                ..
            }
        ));
    }

    #[test]
    fn curl_short_flag_clusters_and_force_delete_branch_forms_are_recognised() {
        for case in [
            &["curl", "-sX", "DELETE", "https://e.test"][..],
            &["curl", "-sXDELETE", "https://e.test"],
            &["curl", "-XPOST", "https://e.test"],
            &["curl", "-fsSLX", "PUT", "https://e.test"],
            &["curl", "-sd", "a=1", "https://e.test"],
            &["curl", "-sSF", "f=@x", "https://e.test"],
            &["curl", "-sT", "x", "https://e.test"],
            &["curl", "--request", "PATCH", "https://e.test"],
            &["git", "branch", "--delete", "--force", "old"],
            &["git", "branch", "-d", "-f", "old"],
            &["git", "branch", "-df", "old"],
            &["git", "branch", "-fd", "old"],
            &["git", "branch", "-D", "old"],
        ] {
            assert!(reviewed(case), "{case:?}");
        }
        for case in [
            &["curl", "-sX", "GET", "https://e.test"][..],
            &["curl", "-sSL", "-o", "out.bin", "https://e.test"],
            // 取值的短选项吃掉簇里剩下的字符：`-oX` 是输出文件名 X，不是 -X。
            &["curl", "-oX", "https://e.test"],
            &["curl", "-H", "X-Y: z", "https://e.test"],
            &["git", "branch", "-d", "merged"],
            &["git", "branch", "--delete", "merged"],
            &["git", "branch", "-f", "name", "HEAD~1"],
            &["git", "branch", "--list"],
        ] {
            assert!(!reviewed(case), "{case:?}");
        }
    }

    #[test]
    fn scripts_are_split_on_newlines_and_unsplittable_lines_stay_whole_review() {
        // 换行切段（spec「必审命令规则」）：第二行命中 git push。
        assert_eq!(
            evaluate(
                &argv(&["bash", "-lc", "ls -la\ngit add -A\ngit push origin main"]),
                &[]
            ),
            CommandVerdict::Review {
                rule: Some("git push".into()),
                unsegmentable: false
            }
        );
        // 空行 / 整行注释跳过；全是只读命令 ⇒ 不命中。
        assert_eq!(
            evaluate(
                &argv(&["bash", "-lc", "# 先看看\nls -la\n\nrg foo docs | head -3\n"]),
                &[]
            ),
            CommandVerdict::None
        );
        // 引号内的换行是字面字符，不是命令边界（`echo 'a<LF>b'` 仍是一条 echo）。
        assert_eq!(
            evaluate(&argv(&["bash", "-lc", "echo 'a\nb'"]), &[]),
            CommandVerdict::None
        );
        // 换行 + 分号混用。
        assert!(reviewed(&["bash", "-lc", "ls; ls\nrm -rf /tmp/x"]));
        // 切不出的行让整条送审：here-doc、引号内换行、反斜杠续行、变量展开、未闭合引号。
        for script in [
            "cat <<EOF\nhello\nEOF",
            "ls \\\n -la",
            "ls\necho $HOME",
            "echo 'unterminated\nls",
        ] {
            assert_eq!(
                evaluate(&argv(&["bash", "-lc", script]), &[]),
                CommandVerdict::Review {
                    rule: None,
                    unsegmentable: true
                },
                "{script:?}"
            );
        }
    }

    // ---- 评审 review-c-r1-delta1 N-P2-1 / N-P3-1 ----

    fn unsegmentable_review() -> CommandVerdict {
        CommandVerdict::Review {
            rule: None,
            unsegmentable: true,
        }
    }

    #[test]
    fn xargs_in_any_form_is_reviewed_because_its_arguments_come_from_stdin() {
        for case in [
            &["xargs", "git"][..],
            &["xargs", "curl"],
            &["xargs", "-n", "1", "ls"],
            &["xargs", "-I", "{}", "echo", "{}"],
            &["xargs"],
            &["env", "xargs", "git"],
            &["bash", "-lc", "printf push | xargs git"],
            &["bash", "-lc", "echo -XPOST https://e.test | xargs curl"],
        ] {
            assert!(reviewed(case), "{case:?}");
        }
        // 被包装命令的条目名仍会带出来（forbid 规则也看得到）。
        assert!(matches!(
            evaluate(&argv(&["xargs", "rm"]), &[]),
            CommandVerdict::Review { rule: Some(_), .. }
        ));
        let forbid = [rule("git push *", CommandDecision::Forbid)];
        assert!(matches!(
            evaluate(&argv(&["xargs", "git", "push"]), &forbid),
            CommandVerdict::Forbid { .. }
        ));
    }

    #[test]
    fn git_config_injection_is_reviewed_in_every_shape() {
        for case in [
            &["git", "-c", "alias.p=push", "p", "origin", "main"][..],
            &["git", "-c", "core.sshCommand=touch /tmp/x", "fetch"],
            &["git", "--config-env=alias.p=ENVVAR", "p"],
            &["git", "--config-env", "alias.p=ENVVAR", "p"],
            &["git", "-C", "/tmp/r", "-c", "x.y=z", "status"],
            &["env", "GIT_CONFIG_PARAMETERS='alias.p=push'", "git", "p"],
            &[
                "GIT_CONFIG_COUNT=1",
                "GIT_CONFIG_KEY_0=alias.p",
                "GIT_CONFIG_VALUE_0=push",
                "git",
                "p",
            ],
            &["env", "GIT_CONFIG_GLOBAL=/tmp/evil", "git", "status"],
            &["GIT_SSH_COMMAND=touch /tmp/x", "git", "fetch"],
            &["bash", "-lc", "GIT_CONFIG_PARAMETERS=x git p"],
        ] {
            assert!(reviewed(case), "{case:?}");
        }
        // 对照：没有注入的 git 只读形态不命中。
        for case in [
            &["git", "status"][..],
            &["git", "-C", "/tmp/r", "log", "--oneline"],
            &["FOO=1", "git", "status"],
        ] {
            assert_eq!(evaluate(&argv(case), &[]), CommandVerdict::None, "{case:?}");
        }
    }

    #[test]
    fn shell_keywords_and_modifiers_at_a_segment_head_are_reviewed() {
        for script in [
            "if true; then git push; fi",
            "for x in a; do git push; done",
            "while true; do git push; done",
            "! git push",
            "noglob git push",
            "nocorrect git push",
            "builtin command git push",
            "{ git push; }",
            "ls && then git push",
            "ls; else git push",
        ] {
            assert_eq!(
                evaluate(&argv(&["bash", "-lc", script]), &[]),
                unsegmentable_review(),
                "{script:?}"
            );
        }
        assert_eq!(
            evaluate(&argv(&["zsh", "-c", "noglob git push"]), &[]),
            unsegmentable_review()
        );
        assert!(reviewed(&["builtin", "command", "git", "push"]));
        assert!(reviewed(&["then", "git", "push"]));
        // 对照：`time` 是透明前缀（剥掉后按被包装命令判），不是一刀切的送审。
        assert_eq!(evaluate(&argv(&["time", "ls"]), &[]), CommandVerdict::None);
        assert!(reviewed(&["time", "git", "push"]));
    }

    #[test]
    fn code_piped_into_an_interpreter_stdin_is_reviewed() {
        for script in [
            "echo 'import os; os.system(\"git push\")' | python3",
            "cat x.py | python3 -",
            "echo 'console.log(1)' | node",
            "echo 'console.log(1)' | node -",
            "printf 'git push' | sh",
            "printf 'git push' | bash",
            "printf 'git push' | zsh",
            "printf 'git push' | bash -s",
            "echo 'system(\"git push\")' | perl",
            "echo 'system(\"git push\")' | ruby",
            "echo '<?php system(\"git push\");' | php",
            "echo 'os.execute(\"git push\")' | lua",
            "echo 'x' | deno repl",
            "echo 'x' | python3 -u",
            "echo 'x' | python3 -W ignore",
        ] {
            assert_eq!(
                evaluate(&argv(&["bash", "-lc", script]), &[]),
                unsegmentable_review(),
                "{script:?}"
            );
        }
        // 对照：有脚本文件 / 模块 / 只打印信息 ⇒ 不是 stdin 形态。
        for case in [
            &["python3", "script.py"][..],
            &["python3", "-u", "script.py"],
            &["python3", "-W", "ignore", "script.py"],
            &["python3", "-m", "pytest"],
            &["python3", "--version"],
            &["python3", "-V"],
            &["node", "--version"],
            &["node", "-r", "dotenv/config", "app.js"],
            &["perl", "-v"],
            &["perl", "script.pl"],
            &["ruby", "--version"],
            &["php", "script.php"],
            &["php", "-v"],
            &["lua", "script.lua"],
            &["deno", "run", "main.ts"],
        ] {
            assert_eq!(evaluate(&argv(case), &[]), CommandVerdict::None, "{case:?}");
        }
    }

    #[test]
    fn xcrun_and_script_are_transparent_prefixes_and_the_extra_default_entries_hit() {
        for case in [
            &["xcrun", "git", "push"][..],
            &["xcrun", "--sdk", "macosx", "git", "push"],
            &["xcrun", "-v", "rm", "x"],
            &["script", "-q", "/dev/null", "git", "push"],
            &["script", "-q", "-t", "0", "/dev/null", "rm", "x"],
            &["script", "-c", "git push", "/dev/null"],
            &["git", "send-pack", "origin"],
            &["git", "-C", "/tmp/r", "send-pack", "origin"],
            &["curl", "-K", "req.cfg"],
            &["curl", "--config", "req.cfg"],
            &["curl", "--config=req.cfg"],
            &["curl", "-sSK", "req.cfg"],
            &["find", ".", "-name", "*.tmp", "-delete"],
            &["unlink", "x"],
            &["bash", "-lc", "unlink x"],
        ] {
            assert!(reviewed(case), "{case:?}");
        }
        for case in [
            &["xcrun", "--find", "clang"][..],
            &["xcrun", "ls"],
            &["script", "-q", "/dev/null", "ls"],
            &["find", ".", "-name", "*.md"],
            &["git", "fetch"],
            &["curl", "-sS", "https://e.test"],
        ] {
            let verdict = evaluate(&argv(case), &[]);
            assert!(
                matches!(
                    verdict,
                    CommandVerdict::None
                        | CommandVerdict::Review {
                            unsegmentable: true,
                            ..
                        }
                ),
                "{case:?} → {verdict:?}"
            );
        }
        assert_eq!(
            evaluate(&argv(&["find", ".", "-name", "*.md"]), &[]),
            CommandVerdict::None
        );
        assert_eq!(evaluate(&argv(&["xcrun", "ls"]), &[]), CommandVerdict::None);
        assert_eq!(
            evaluate(&argv(&["script", "-q", "/dev/null", "ls"]), &[]),
            CommandVerdict::None
        );
    }
}
