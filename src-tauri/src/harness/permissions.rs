//! 权限判定流程（change replace-permission-modes-with-review-tiers-dec12，design §1，取代
//! add-harness-permission-modes 的五层管线与三档模式）：六层按序短路，**前五层与档位无关**。
//!
//! ```text
//! 1. cli_run 命中 vault 命令规则 forbid → Deny（回送命中的规则原文，不进批准闸）
//! 2. 路径策略（deny 路径 / cli_run 沙箱）→ 不在本函数里：vault 工具与沙箱在执行处按「不存在」形态拦截
//! 3. cli_run 分类为写 ∧ 写目标解析进 vault 内 → Redirect（固定标记 + 建议 vault 工具）
//! 4. permissions_update / cron_task_create / cron_task_remove → Ask（任何档都问人）
//! 5. 读类工具；vault_patch / vault_create / vault_move；不带 escalate 且不命中必审规则的 cli_run → Allow
//! 6. 越界动作（命中必审规则或带 escalate 的 cli_run、vault_delete）：
//!      ask_user: true → Ask（任何档）；full → Allow；ask → Ask；review → Review（交审查模型）
//! ```
//!
//! 第 6 层之外**没有**任何放行依据：旧的「危险黑名单任何档都问」「只读白名单放行」「allow 规则」「会话批准缓存」
//! 全部退役（沙箱已经兜住读写边界）。命令分类（[`classify_cli`]）只剩一个用途：识别「写 vault 内目标」以便
//! 重定向到 vault 工具；必审命令的匹配在 [`super::command_rules`]。
//!
//! 下半部分（`classify_cli` 及其辅助）是 cli_run **命令分类**：只服务 vault 内写重定向与解包的保守性，不是放行 / 问人的
//! 依据；其中「危险」「写」「只读」只描述命令形态（旧模式时代的「任何档都问 / full_access 免闸」措辞已退役）。
//!
//! Web 工具（`web_search` / `web_fetch`）不进这套流程，按 `web_access.approval` 与 `web_access.origin_deny`
//! 判定（[`decide_web`]）。
//!
//! 判定同时产出**判定依据**（[`DecisionReason`]，M459）：「这次为什么进闸 / 为什么被拒」的唯一产出点，
//! 批准卡依据行与 deny 回送文案都消费它。
//!
//! 规则语法（仅 web origin deny 在用）：`tool` 或 `tool(模式)`——模式对**主体串**做词边界前缀 + `*` 通配。
//! cli_run 分类表是**代码内的唯一真源**（REVIEW.md「同一语义两处真源」条）：保守默认一律归写。

use std::path::{Component, Path};

use serde::Serialize;
use ts_rs::TS;

use crate::policy::{CommandRule, Policy, SandboxMode, Tier};

use super::command_rules::{self, CommandVerdict};

/// 判定结果。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    Allow,
    Ask,
    /// 拒绝：命令规则 `forbid`（第 1 层）或 web origin deny。
    Deny,
    /// cli_run 写 vault 内目标：硬重定向（固定标记 + JSON 载荷）。
    Redirect(Redirect),
    /// `review` 档的越界动作：交审查模型（接线在 [`super::review_gate`]）。
    Review(Boundary),
}

/// 越界动作为什么越界（批准卡依据与审查输入「命中的规则」共用）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum BoundaryCause {
    /// 命中必审命令规则（vault 规则或内置默认清单）。
    Rule,
    /// 脚本无法可靠切段，整条按 review 处理。
    Unsegmentable,
    /// 带 `escalate` 的 cli_run（严格级别申请额外写路径）。
    Escalate,
    /// `vault_delete`。
    Delete,
}

/// 一次越界动作的成因：`rule` = 命中的规则原文（vault 模式 / 默认清单条目名）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Boundary {
    pub cause: BoundaryCause,
    pub rule: Option<String>,
}

/// 判定依据（M459）：这次调用**为什么**走到这个结论。批准卡「判定依据」行与 deny 回送文案的共同数据源——
/// 前端只按 `kind` 取文案，MUST NOT 自行推导层级。序列化形状是 internally tagged（`{"kind": …, …}`，
/// serde 与 ts-rs 共用同一份定义）。
///
/// 自动放行的层（直接执行 / vault 内写重定向 / 审查放行）**不产出依据**——它们没有「被拦下」的界面面。
/// 审查结论走工具卡的审查行（[`super::review_gate`]），不在这里。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum DecisionReason {
    /// web origin deny 命中（`rule` = 命中的规则原文）。只进回送模型的错误文案，不产批准卡。
    DenyRule { rule: String },
    /// vault 命令规则 `forbid` 命中（`rule` = 命中的模式原文）。只进回送文案，不产批准卡。
    CommandForbidden { rule: String },
    /// 档位为「逐个问我」：越界动作需人确认。
    TierAsk {
        cause: BoundaryCause,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        rule: Option<String>,
    },
    /// 审查模型超时 / 出错，交互会话转人工。`failure` = 失败大类（change harden-review-output-dec21），
    /// 批准卡据此区分超时 / 调用出错 / 输出不合格。
    ReviewUnavailable {
        cause: BoundaryCause,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        rule: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        failure: Option<super::review::ReviewFailureCategory>,
    },
    /// 模型带 `ask_user: true` 重发：直接进人的批准卡（任何档位）。
    UserRequested,
    /// 策略变更（`permissions_update`）：任何档位都需要用户确认（ADR 0011 第 3 节）。
    PolicyChange,
    /// 定时任务创建 / 删除：任何档位都需要用户确认。
    CronChange,
    /// 配置修改（`settings_update`）：任何档位都需要用户确认。
    SettingsChange,
    WebAccessPolicy {
        approval: super::web::config::WebApproval,
    },
}

/// 判定输出（M459）：结论 + 依据。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Verdict {
    pub decision: Decision,
    /// 判定依据：`None` = 自动放行 / 交审查的层。不变式：`decision == Decision::Ask` 时恒为 `Some`。
    pub reason: Option<DecisionReason>,
    /// 判定时读到的沙箱级别（只有 `cli_run` 的判定带它）：执行层据此只让**判定时已按越界处理**的 `escalate` 生效——
    /// 判定读到 permissive（忽略 escalate、免审放行）而执行时策略已被改成 strict，提权不得因此绕过审查
    /// （评审 review-c-r1 P3-5：两次读盘之间的窗口）。
    pub judged_sandbox: Option<SandboxMode>,
}

impl Verdict {
    fn auto(decision: Decision) -> Self {
        Self {
            decision,
            reason: None,
            judged_sandbox: None,
        }
    }

    fn ask(reason: DecisionReason) -> Self {
        Self {
            decision: Decision::Ask,
            reason: Some(reason),
            judged_sandbox: None,
        }
    }
}

/// 读类工具：直接放行（档位与沙箱级别都不影响）。
///
/// `vault_list`：目录 / 路径发现是读操作，无副作用。`cron_task_list` 读的是配置与去重状态、不是 vault——
/// 「读类默认放行」依赖的是「没有副作用」，不依赖被读对象的类型。
const READ_TOOLS: [&str; 8] = [
    "update_plan",
    "settings_read",
    "vault_read",
    "vault_search",
    "vault_list",
    "skill_load",
    "cron_task_list",
    // 落地位置回报（change add-cron-run-landing-dec22）：读文件算 revision 并回报，无副作用。
    super::tools::LANDING_TOOL_NAME,
];

/// 本次判定要读到的 vault 策略部分（每次判定读最新的策略文件）。
pub struct Judge<'a> {
    /// vault 根（重定向的 vault 内判定用）。
    pub root: &'a Path,
    /// cli_run 的 argv（command + args）；非 cli_run 传 `None`。
    pub argv: Option<Vec<String>>,
    pub tier: Tier,
    pub sandbox: SandboxMode,
    pub commands: &'a [CommandRule],
    /// 策略文件不可用（fail-closed）：执行处会以 `policy_invalid` 拒绝，判定层不再为它叫审查 / 问人。
    pub policy_invalid: bool,
    /// 调用带 `escalate`（入参是对象）。只有严格级别才算越界，其余级别忽略它。
    pub escalate: bool,
    /// 调用带 `ask_user: true`。
    pub ask_user: bool,
}

impl<'a> Judge<'a> {
    /// 由策略（读不出时传 `None`）与工具入参装配。
    pub fn new(
        root: &'a Path,
        policy: Option<&'a Policy>,
        tool: &str,
        args: &serde_json::Value,
    ) -> Self {
        static EMPTY: [CommandRule; 0] = [];
        Self {
            root,
            argv: (tool == "cli_run").then(|| super::tools::cli_argv(args)),
            tier: policy.map(Policy::tier).unwrap_or_default(),
            sandbox: policy
                .map(Policy::sandbox_mode)
                .unwrap_or(SandboxMode::Strict),
            commands: policy.map(Policy::commands).unwrap_or(&EMPTY),
            policy_invalid: policy.is_none(),
            escalate: args.get("escalate").is_some_and(|v| !v.is_null()),
            ask_user: args.get("ask_user").and_then(|v| v.as_bool()) == Some(true),
        }
    }
}

/// 判定一次工具调用（design §1 的六层）。`subject` 是主体串（cli 为拼接 argv，vault 工具为路径参数）。
pub fn decide(tool: &str, subject: &str, judge: &Judge) -> Verdict {
    let mut verdict = decide_layers(tool, subject, judge);
    if tool == "cli_run" {
        verdict.judged_sandbox = Some(judge.sandbox);
    }
    verdict
}

/// 机器字段：harness 在判定后写进 `cli_run` 参数、供执行层核对的「判定时沙箱级别」（模型自带的同名键一律被覆盖）。
pub const JUDGED_SANDBOX_FIELD: &str = "lumir_judged_sandbox";

/// 判定之后、执行之前对 `cli_run` 参数盖章（单一出口）：先抹掉模型自带的同名键，再写入本次判定读到的级别。
pub fn stamp_judged_sandbox(args: &mut serde_json::Value, verdict: &Verdict) {
    let Some(object) = args.as_object_mut() else {
        return;
    };
    object.remove(JUDGED_SANDBOX_FIELD);
    if let Some(sandbox) = verdict.judged_sandbox {
        object.insert(
            JUDGED_SANDBOX_FIELD.to_string(),
            serde_json::json!(sandbox.as_str()),
        );
    }
}

fn decide_layers(tool: &str, subject: &str, judge: &Judge) -> Verdict {
    let _ = subject; // 主体串只服务 web origin deny（[`decide_web`]）；vault 工具的 deny 在执行处按路径策略拦。
    let is_cli = tool == "cli_run";
    let verdict = if is_cli {
        judge
            .argv
            .as_deref()
            .map(|argv| command_rules::evaluate(argv, judge.commands))
    } else {
        None
    };

    // 第 1 层：命令规则 forbid（确定性拒绝，回送命中的规则原文）。
    if let Some(CommandVerdict::Forbid { rule }) = &verdict {
        return Verdict {
            decision: Decision::Deny,
            reason: Some(DecisionReason::CommandForbidden { rule: rule.clone() }),
            judged_sandbox: None,
        };
    }

    // 第 3 层：vault 内写硬重定向（任何档、任何沙箱级别；在第 4 层之前）。
    if is_cli {
        let argv = judge.argv.as_deref().unwrap_or(&[]);
        if classify_cli(argv) == CliClass::Write {
            if let Some(redirect) = redirect_for(judge.root, argv) {
                return Verdict::auto(Decision::Redirect(redirect));
            }
        }
    }

    // 第 4 层：必问人的工具（任何档位；allow 规则 / 审查模型 / 档位都放行不了它们）。
    match tool {
        t if t == super::tools::POLICY_TOOL_NAME => {
            return Verdict::ask(DecisionReason::PolicyChange)
        }
        "cron_task_create" | "cron_task_remove" | "cron_task_confirm_script" => {
            return Verdict::ask(DecisionReason::CronChange)
        }
        super::tools::SETTINGS_UPDATE_TOOL_NAME => {
            return Verdict::ask(DecisionReason::SettingsChange)
        }
        _ => {}
    }

    // 策略文件不可用：vault 工具与 cli_run 在执行处 fail-closed（`policy_invalid`），这里不再叫审查 / 问人。
    if judge.policy_invalid {
        return Verdict::auto(Decision::Allow);
    }

    // 第 5 层：免审直接执行。
    let boundary = match tool {
        t if READ_TOOLS.contains(&t) => return Verdict::auto(Decision::Allow),
        "vault_patch" | "vault_create" | "vault_move" => return Verdict::auto(Decision::Allow),
        "vault_delete" => Boundary {
            cause: BoundaryCause::Delete,
            rule: None,
        },
        "cli_run" => {
            // `escalate` 只在严格级别有意义；它不能被 vault 的 allow 规则免掉。
            if judge.escalate && judge.sandbox == SandboxMode::Strict {
                Boundary {
                    cause: BoundaryCause::Escalate,
                    rule: match &verdict {
                        Some(CommandVerdict::Review { rule, .. }) => rule.clone(),
                        _ => None,
                    },
                }
            } else {
                match verdict {
                    Some(CommandVerdict::Review {
                        rule,
                        unsegmentable,
                    }) => Boundary {
                        cause: if rule.is_none() && unsegmentable {
                            BoundaryCause::Unsegmentable
                        } else {
                            BoundaryCause::Rule
                        },
                        rule,
                    },
                    _ => return Verdict::auto(Decision::Allow),
                }
            }
        }
        // 清单外工具：调度层在判定之前已按 `tool_unknown` 短路，这里只兜底按越界处理。
        _ => Boundary {
            cause: BoundaryCause::Rule,
            rule: None,
        },
    };

    // 第 6 层：越界动作按档位分路。
    if judge.ask_user {
        return Verdict::ask(DecisionReason::UserRequested);
    }
    match judge.tier {
        Tier::Full => Verdict::auto(Decision::Allow),
        Tier::Ask => Verdict::ask(DecisionReason::TierAsk {
            cause: boundary.cause,
            rule: boundary.rule,
        }),
        Tier::Review => Verdict::auto(Decision::Review(boundary)),
    }
}

/// 按当前 vault 的策略文件判定（每次判定读最新内容；读不出按 `policy_invalid` 处理，执行处 fail-closed）。
/// 交互会话、无人值守槽位与子运行共用这一入口。
pub fn decide_for_vault(
    root: &Path,
    tool: &str,
    subject: &str,
    args: &serde_json::Value,
) -> Verdict {
    let policy = Policy::load(root).ok();
    let judge = Judge::new(root, policy.as_ref(), tool, args);
    decide(tool, subject, &judge)
}

/// Web 工具的判定：只看 `web_access.origin_deny` 与 `web_access.approval`（不进六层流程）。
pub fn decide_web(
    origin_deny: &[String],
    tool: &str,
    subject: &str,
    approval: super::web::config::WebApproval,
) -> Verdict {
    if let Some(rule) = matching_rule(origin_deny, tool, subject) {
        return Verdict {
            decision: Decision::Deny,
            reason: Some(DecisionReason::DenyRule {
                rule: rule.to_string(),
            }),
            judged_sandbox: None,
        };
    }
    match approval {
        super::web::config::WebApproval::AllowAll => Verdict::auto(Decision::Allow),
        super::web::config::WebApproval::Ask => {
            Verdict::ask(DecisionReason::WebAccessPolicy { approval })
        }
    }
}

// ---------------------------------------------------------------------------
// cli_run 命令分类（design §3）
// ---------------------------------------------------------------------------

/// cli_run 命令分类三态（design §3）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CliClass {
    ReadOnly,
    Write,
    Dangerous,
}

/// 只读白名单（design §3.1，裁决点 2 按初始表落地；change readonly-allowlist-tightening-oct23
/// 起是**能力断言**下的成员清单，不再等于「任意参数形态皆为纯读」）。
///
/// 成员名只决定「值得做形态判定」，结论由 [`whitelist_write_form`] 给出：出现写文件形态的
/// argv 降为写（design §2.2）。含条件形态的 `find` / `sed` / `git` 不在本表（各自走到
/// [`classify_cli_at`] 的分支）。
const READ_ONLY_COMMANDS: [&str; 28] = [
    "ls", "cat", "head", "tail", "wc", "file", "stat", "pwd", "which", "whereis", "echo", "printf",
    "date", "uname", "du", "df", "rg", "grep", "egrep", "fgrep", "tree", "less", "more", "jq",
    "xxd", "od", "hexdump", "base64",
];

/// 白名单成员的写文件形态（change readonly-allowlist-tightening-oct23 design §2.2）：命中即归「写」
/// （与 `cp` / `tee` 同类：写目标在 vault 内时被重定向；是否越界由沙箱与必审规则管，不由分类管）。
///
/// 判据是**参数形态**，不是命令名的常见用途——`base64` 在表内不等于 `base64 -o` 可放行。
/// 逐成员依据（本机实测 / man）见 design §3 处置表：`base64 -o`、`xxd` 的第二位置参数、
/// `file -C`、`tree -o`·`-R`、`less -o`·`-O`、`find -fprint` 系。
///
/// 短旗标簇按 design §2.2 末段处理：单 `-` 起首、非 `--`、写形态字母之前只出现该命令的
/// 无值旗标字母；一旦遇到字母表外字符（值粘连形态）即停——只会落到「没命中」，不会误判。
fn whitelist_write_form(name: &str, args: &[String]) -> bool {
    match name {
        // BSD base64：`-o file` 写出文件；无值旗标 `-d` / `-D` / `-h`，`-b` / `-i` 取值。
        "base64" => args.iter().any(|arg| {
            short_flag_cluster_hits(arg, "dDh", &['o'])
                || arg == "--output"
                || arg.starts_with("--output=")
        }),
        // xxd 的第二个位置参数是输出文件（普通 dump 与 `-r` 同形，实测）。
        "xxd" => xxd_positionals(args).len() >= 2,
        // file：`-C` 编译 magic 并在当前目录写 `magic.mgc`。
        "file" => args.iter().any(|arg| {
            short_flag_cluster_hits(arg, "bcdEhIiklLnNpPrsSvz0", &['C']) || arg == "--compile"
        }),
        // tree：`-o file` 写输出、`-R` 每层写 `00Tree.html`（tree(1) man；本机未安装）。
        "tree" => args
            .iter()
            .any(|arg| short_flag_cluster_hits(arg, "adDfFghilnNpqrsStuUvxCAJ", &['o', 'R'])),
        // less：`-o` / `-O` / `--log-file` 写日志（防御性——当前 spawn 非 tty，D3）。
        "less" => args.iter().any(|arg| {
            short_flag_cluster_hits(arg, "aABcCdDeEfFgGiIJKlLmMnNqQrRsSuUVvX", &['o', 'O'])
                || arg == "--log-file"
                || arg.starts_with("--log-file=")
        }),
        _ => false,
    }
}

/// 短旗标簇里是否出现写形态字母：单 `-` 起首、非 `--`，逐字符扫描，命中 `write_letters` 即真；
/// 遇到 `plain_flags`（该命令的无值旗标字母集）外字符即停——那是值粘连形态或未知字母，
/// 判为「不命中」，由调用方的保守默认兜底（未知命令落写，不会因此误放行）。
fn short_flag_cluster_hits(arg: &str, plain_flags: &str, write_letters: &[char]) -> bool {
    let Some(cluster) = arg.strip_prefix('-') else {
        return false;
    };
    if cluster.is_empty() || cluster.starts_with('-') {
        return false;
    }
    for ch in cluster.chars() {
        if write_letters.contains(&ch) {
            return true;
        }
        if !plain_flags.contains(ch) {
            return false;
        }
    }
    false
}

/// xxd 的位置参数（design §2.2）：取值旗标按 **token 首字母** 判定——`-s` / `-s0` / `-c 16` /
/// `-c16` 的 `-s` / `-c` 吞一个值；`-ps` 这类以非取值字母起首的簇是原子选项，不吞值。
///
/// MUST NOT 对簇做单字母展开：`xxd -ps a.txt out.hex` 若把 `a.txt` 读成 `-s` 的值，只剩一个
/// 位置参数而漏判（实测该形态确实写文件，fail-open）。`-` 单独成 token 计为位置参数。
fn xxd_positionals(args: &[String]) -> Vec<String> {
    // xxd 的取值旗标（-c cols / -g group / -l len / -n name / -o offset / -s seek）。
    const VALUE_FLAGS: [char; 6] = ['c', 'g', 'l', 'n', 'o', 's'];
    let mut positionals = Vec::new();
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if arg == "-" || !arg.starts_with('-') {
            positionals.push(arg.clone());
            index += 1;
            continue;
        }
        let mut chars = arg.chars().skip(1);
        if let Some(first) = chars.next() {
            // 首字母是取值旗标且后面没有粘连值 ⇒ 吞掉下一个 token。
            if VALUE_FLAGS.contains(&first) && chars.next().is_none() {
                index += 1;
            }
        }
        index += 1;
    }
    positionals
}

/// `rg` 的执行形态（change readonly-allowlist-tightening-oct23 proposal 第 3 条 +
/// change rg-zip-flags-dangerous-oct24）：`--pre` / `--pre-glob` / `--hostname-bin` 会执行指定
/// 程序，`-z` / `--search-zip` 的解压搜索会调起外部解压程序（实测 `gzip -d -c <file>`）——
/// 同族，归危险，任何档都逐个问（危险层先于 allow 规则与会话缓存）。
const RG_EXEC_FLAGS: [&str; 4] = ["--pre", "--pre-glob", "--hostname-bin", "--search-zip"];

/// `rg` 的取值短旗标（`rg --help` 的十四项）：短旗标簇里一旦出现，其后字符是它的粘连值，
/// 不再是旗标字母。`-z` 的簇内扫描靠它区分 `-zH`（zip + with-filename 两个 flag）与
/// `-ez`（pattern 是 `z`）。
const RG_VALUE_SHORT_FLAGS: [char; 14] = [
    'A', 'B', 'C', 'E', 'M', 'T', 'd', 'e', 'f', 'g', 'j', 'm', 'r', 't',
];

/// `-z`（`--search-zip` 的短名）在短旗标簇内是否出现：`rg -zH` 实测成立（ripgrep 15.2），
/// 只按整 token 匹配会漏掉捆绑形态。长形态无缩写（实测 `rg --search` 被拒），由
/// [`RG_EXEC_FLAGS`] 的整 flag / `=` 判据覆盖。簇内遇到取值旗标即停；未知字母按无值继续扫
/// ——错误方向是多问一次，不是漏判。
fn rg_search_zip_short_form(args: &[String]) -> bool {
    args.iter().any(|arg| {
        let Some(cluster) = arg.strip_prefix('-') else {
            return false;
        };
        if cluster.is_empty() || cluster.starts_with('-') {
            return false;
        }
        cluster
            .chars()
            .take_while(|ch| !RG_VALUE_SHORT_FLAGS.contains(ch))
            .any(|ch| ch == 'z')
    })
}

fn rg_exec_form(args: &[String]) -> bool {
    args.iter().any(|arg| {
        RG_EXEC_FLAGS.iter().any(|flag| {
            arg == flag
                || arg
                    .strip_prefix(flag)
                    .is_some_and(|rest| rest.starts_with('='))
        })
    }) || rg_search_zip_short_form(args)
}

/// find 的写原语（GNU find；BSD find 无 `-fls` 等，分类器是文本级、跨平台）。
/// 单一真源：`-exec` 递归路径与无 exec 的普通路径都从这里判（REVIEW.md 「同一语义两处真源」条）。
const FIND_WRITE_PRIMARIES: [&str; 4] = ["-fprint", "-fprint0", "-fprintf", "-fls"];

fn find_write_primitive(args: &[String]) -> bool {
    args.iter()
        .any(|arg| FIND_WRITE_PRIMARIES.contains(&arg.as_str()))
}

/// 已知写动词（design §3.2）：整 argv 落入写分类，走模式默认分层。原则是**拿不准就写**——
/// 这张表的意义是把「我们认得的写」写明白，落表外的未知命令同样归写（默认保守），
/// 因此它不是许可清单，退化时不会误放行。
const WRITE_COMMANDS: [&str; 24] = [
    "cp",
    "mv",
    "ln",
    "touch",
    "mkdir",
    "rmdir",
    "tee",
    "truncate",
    "install",
    "chmod",
    "chown",
    "curl",
    "wget",
    "scp",
    "rsync",
    "npm",
    "pnpm",
    "yarn",
    "cargo",
    "make",
    "tar",
    "ssh",
    "kill",
    "launchctl",
];

/// 解释器 / eval 形态（design §3.2）：`-c` / `-e` 或脚本文件参数可做任何事，一律写。
/// 逐个参数形态判定没有意义（`python3 script.py` 与 `python3 -c …` 同样不可静态验证），
/// 整命令名归写——与「语义单一，可经 allow / deny 规则精确加减」的 design 口径一致。
const INTERPRETERS: [&str; 5] = ["python", "python3", "node", "ruby", "perl"];

/// shell 包装器类（design §3.3，tower 已裁决归危险）：包装器的全部用途是组合任意命令，
/// 内部对分类表完全不可见（`bash -c "rm -rf …"` 的命令名是 `bash`）。归写会让它的（不可静态解析的）写目标
/// 被 vault 内写重定向误判，故归「危险」＝既不按只读、也不按写处理。必审匹配走 [`super::command_rules`] 的分段口径。
pub(super) const DANGEROUS_WRAPPERS: [&str; 13] = [
    "sh",
    "bash",
    "zsh",
    "dash",
    "fish",
    "csh",
    "ksh",
    "cmd",
    "powershell",
    "pwsh",
    "osascript",
    "eval",
    "exec",
];

/// 「危险」类的整命令成员（design §3.3；分类用途见模块头——不是放行 / 问人的依据）：删除类 `rm`（任何形态——Alex 点名的那类）、
/// 关机 / 重启类、裸写类 `dd`。
const DANGEROUS_COMMANDS: [&str; 6] = ["rm", "shutdown", "reboot", "halt", "poweroff", "dd"];

/// 「危险」类的磁盘成员（design §3.3）：`fdisk` / `parted` 整命令，`mkfs` 系按前缀判。
const DANGEROUS_DISK: [&str; 2] = ["fdisk", "parted"];

/// shell 元字符（design §3.2）：argv 直传下它们是**字面参数**（无害），仍保守按写处理——
/// 一是防未来出现 shell 化执行路径时分类表变成隐患，二是模型把复合命令塞进单参数本身
/// 就说明意图是复合写。
///
/// 受限解包形态（[`unpackable_script`] 命中）**不适用**本条：脚本里的 `;` `|` 由逐子命令
/// 判定取代（change harness-permission-rules-oct23 design §2.4 硬约束 2）。非解包形态下
/// 一字不动。
const SHELL_META: [&str; 10] = ["|", ";", "&&", "||", ">", ">>", "<", "`", "$(", "${"];

// ---------------------------------------------------------------------------
// shell 包装器受限解包（change harness-permission-rules-oct23 A2 / design §2）
// ---------------------------------------------------------------------------

/// 可解包的 wrapper 名单（design §2.1 第 1 条）：只收 `-c` 族语义稳定的四种。
/// `fish` / `csh` / `ksh` / `cmd` / `powershell` / `pwsh` / `osascript` / `eval` / `exec`
/// 的 flag 组合形态各异、收益小，一律不解包（维持危险）。
pub(super) const UNPACK_WRAPPERS: [&str; 4] = ["sh", "bash", "zsh", "dash"];

/// 嵌套解包深度上限（design §2.3 第 5 条）：`bash -lc "bash -lc \"ls\""` 是 2 层。
pub(super) const UNPACK_MAX_DEPTH: u32 = 2;

/// 单脚本的子命令数上限（design §2.3 第 3 条，解析成本上限，非安全语义）。
pub(super) const UNPACK_MAX_COMMANDS: usize = 16;

/// 单脚本字节数上限（同上）。
pub(super) const UNPACK_MAX_SCRIPT_BYTES: usize = 4096;

/// 无害重定向的整 token 字面量（design §2.2 / Q3 裁决）：只合并输出流或丢进 `/dev/null`，
/// 不碰文件系统。`>>` 与 `<` 刻意不在集内（前者写文件、后者可读任意文件外泄）。
const HARMLESS_REDIRECTS: [&str; 4] = ["2>/dev/null", "1>/dev/null", ">/dev/null", "2>&1"];

/// 可解包形态判据（design §2.1，全部满足才算）：wrapper 名 × 恰好 `-c` / `-lc` / `-cl` ×
/// 恰好一个脚本参数。返回脚本原文。`bash script.sh` / `bash -lc a b` / 裸 `bash` /
/// `-x` / `-e` / `--login` 等形态一律不是解包形态（维持危险）。
pub(super) fn unpackable_script<'a>(name: &str, args: &'a [String]) -> Option<&'a str> {
    if !UNPACK_WRAPPERS.contains(&name) {
        return None;
    }
    if args.len() != 2 {
        return None;
    }
    let flag = args[0].strip_prefix('-')?;
    if flag.is_empty() || flag.starts_with('-') {
        return None;
    }
    if !flag.chars().all(|ch| ch == 'l' || ch == 'c') || !flag.contains('c') {
        return None;
    }
    Some(&args[1])
}

/// 解包判定（design §2.4）：只有「整条脚本都是只读子命令」才降到 [`CliClass::ReadOnly`]；
/// 其余一律 [`CliClass::Dangerous`]——**MUST NOT** 降为写，否则脚本里不可静态解析的写目标会被 vault 内写
/// 重定向误判为可重定向目标（Q4 裁决）。
fn classify_unpacked_script(script: &str, depth: u32) -> CliClass {
    if depth >= UNPACK_MAX_DEPTH || script.len() > UNPACK_MAX_SCRIPT_BYTES {
        return CliClass::Dangerous;
    }
    let Some(commands) = split_linear_script(script) else {
        return CliClass::Dangerous;
    };
    if commands.is_empty() || commands.len() > UNPACK_MAX_COMMANDS {
        return CliClass::Dangerous;
    }
    // 子命令分类复用同一个 classify 入口（REVIEW.md 「同一语义两处真源」条）——
    // 未知命令 / `cd` / 解释器 / 写动词都会落非 ReadOnly，从而整条维持危险。
    if commands
        .iter()
        .all(|sub| classify_cli_at(sub, depth + 1) == CliClass::ReadOnly)
    {
        CliClass::ReadOnly
    } else {
        CliClass::Dangerous
    }
}

/// 线性脚本的词法切分（design §2.2 的保守子集）：产出「子命令 × argv」列表。
///
/// 只认 `;` `&&` `||` `|` 四种分隔与本表四个无害重定向；单 / 双引号内按字面、引号内不解析
/// 变量；其余任何 `$` 反引号括弧反斜杠换行 `&`（后台）`<` `>`（白名单外）都是**失败**
/// （`None`），整条调用随后按危险处理。任何产出都是保守侧：`#` / glob 按字面当参数，
/// 误判方向只会是多问一次。
pub(super) fn split_linear_script(script: &str) -> Option<Vec<Vec<String>>> {
    /// 收尾当前词（`''` 这种空引号参数也要保留：shell 里它是真实参数）。
    fn flush(word: &mut String, started: &mut bool, words: &mut Vec<String>) {
        if *started {
            words.push(std::mem::take(word));
            *started = false;
        }
    }
    /// 结束一个子命令：空子命令（`;;` / 首尾分隔符 / 只有重定向）一律失败。
    fn end_command(words: &mut Vec<String>, commands: &mut Vec<Vec<String>>) -> Option<()> {
        if words.is_empty() {
            return None;
        }
        commands.push(std::mem::take(words));
        Some(())
    }

    let mut commands: Vec<Vec<String>> = Vec::new();
    let mut words: Vec<String> = Vec::new();
    let mut word = String::new();
    let mut word_started = false;
    let mut expecting_command = true;
    let mut index = 0;

    while index < script.len() {
        let rest = &script[index..];
        let ch = rest.chars().next()?;

        // 重定向识别先于通用词法（design §2.2 补充口径）：只在词边界处整段匹配，
        // 命中即丢弃、不参与 argv——`2>&1` 里的 `&` 与 `2>` 里的 `>` 因此不会触发失败分支。
        // 匹配后紧跟的必须是词边界（空白 / 分隔符 / 结尾）：`>/dev/null2` 在 shell 里写的是
        // 另一个文件，不能让「白名单字面量 + 粘连尾巴」蒙混成无害形态（fail-closed）。
        if !word_started {
            if let Some(redirect) = HARMLESS_REDIRECTS
                .iter()
                .find(|literal| rest.starts_with(**literal))
            {
                let tail = &rest[redirect.len()..];
                let boundary = tail
                    .chars()
                    .next()
                    .is_none_or(|next| matches!(next, ' ' | '\t' | ';' | '&' | '|'));
                if !boundary {
                    return None;
                }
                index += redirect.len();
                continue;
            }
        }

        match ch {
            ' ' | '\t' => {
                flush(&mut word, &mut word_started, &mut words);
                index += 1;
            }
            // 多行脚本一律不解包：换行是最容易藏东西的地方。
            '\n' | '\r' => return None,
            ';' => {
                flush(&mut word, &mut word_started, &mut words);
                end_command(&mut words, &mut commands)?;
                expecting_command = true;
                index += 1;
            }
            '&' => {
                if !rest.starts_with("&&") {
                    // 后台执行（单 `&`）。
                    return None;
                }
                flush(&mut word, &mut word_started, &mut words);
                end_command(&mut words, &mut commands)?;
                expecting_command = true;
                index += 2;
            }
            '|' => {
                let width = if rest.starts_with("||") { 2 } else { 1 };
                flush(&mut word, &mut word_started, &mut words);
                end_command(&mut words, &mut commands)?;
                expecting_command = true;
                index += width;
            }
            '\'' => {
                let body = &rest[1..];
                let end = body.find('\'')?;
                word.push_str(&body[..end]);
                word_started = true;
                expecting_command = false;
                index += 1 + end + 1;
            }
            '"' => {
                let body = &rest[1..];
                let mut offset = 0;
                loop {
                    let inner = body[offset..].chars().next()?;
                    match inner {
                        '"' => break,
                        // 变量、命令替换、转义都超出保守子集。
                        '$' | '`' | '\\' => return None,
                        other => {
                            word.push(other);
                            offset += other.len_utf8();
                        }
                    }
                }
                word_started = true;
                expecting_command = false;
                index += 1 + offset + 1;
            }
            // 变量 / 命令替换 / 子 shell / 分组 / 转义 / 非白名单重定向：一律失败。
            '$' | '`' | '(' | ')' | '{' | '}' | '\\' | '<' | '>' => return None,
            _ => {
                word.push(ch);
                word_started = true;
                expecting_command = false;
                index += ch.len_utf8();
            }
        }
    }

    flush(&mut word, &mut word_started, &mut words);
    if !words.is_empty() {
        commands.push(words);
    }
    // 空脚本 / 尾随分隔符 / 只有重定向：没有可判定的子命令。
    if expecting_command {
        return None;
    }
    Some(commands)
}

/// argv → 三态分类（design §3）。输入是 argv 数组（command + args），比主体串拼接信息全。
///
/// 本分类只服务两件事：vault 内写重定向（只对「写」成立）与解包的保守性；**不再**是放行 / 问人的依据
/// （六层判定流程见模块头）。判序：危险（成员表，含包装器）→ 间接调用包装器递归（sudo / xargs / find -exec 系，
/// 取被包装命令再分类，取不出归危险）→ 保守降级（解释器 / 元字符 / 已知写动词）→ 只读白名单
/// → 未知归写。危险先判是因为危险表与白名单的交集按危险处理（更保守侧赢，design §3.3）。
pub fn classify_cli(argv: &[String]) -> CliClass {
    classify_cli_at(argv, 0)
}

/// 带递归预算的分类入口（change harness-permission-rules-oct23 design §2.4）：`depth` 是
/// 「已进入的包装层数」，公共入口传 0；sudo / xargs / find -exec 递归与 shell 解包共用。
fn classify_cli_at(argv: &[String], depth: u32) -> CliClass {
    let Some(command) = argv.first() else {
        return CliClass::Write;
    };
    // 小写化再查表：macOS 默认文件系统大小写不敏感（`BASH` 会解析到 `bash`），
    // 白名单成员被小写化只会掉进「未知 ⇒ 写」的保守侧，不会误放行。
    let name = command_basename(command);
    if name.is_empty() {
        return CliClass::Write;
    }
    let args = &argv[1..];

    // 受限解包（design §2.4）：形态命中即走解包判定，结论只有只读 / 危险两种。
    // 放在危险成员表之前——包装器本身在表里，先判表就永远解不开；非解包形态
    // （`bash script.sh` / 多重 flag / 裸包装器）落到下面的危险分支。
    if let Some(script) = unpackable_script(&name, args) {
        return classify_unpacked_script(script, depth);
    }
    if is_dangerous(&name, args) {
        return CliClass::Dangerous;
    }
    // 间接调用包装器（sudo / xargs / find -exec 系）：按命令名字面匹配会让 `sudo rm` 躲过危险判定
    // （backlog 2026-10-10 Alex 裁决「堵」）——先递归取被包装命令再进分类管线；取不出确定形态
    // 保守归危险。放在解释器 / 元字符检查之前：`sudo bash -c "a;b"` 的外层参数带元字符，
    // 先判元字符会落「写」。
    if let Some(class) = classify_wrapped(&name, args, depth) {
        return class;
    }
    if INTERPRETERS.contains(&name.as_str()) {
        return CliClass::Write;
    }
    if args
        .iter()
        .any(|arg| SHELL_META.iter().any(|meta| arg.contains(meta)))
    {
        return CliClass::Write;
    }
    if WRITE_COMMANDS.contains(&name.as_str()) {
        return CliClass::Write;
    }
    match name.as_str() {
        // find 的 `-exec` 可执行任意命令、`-delete` 直接删文件；`-execdir` / `-ok` / `-okdir`
        // 是同一能力（分别在不同目录执行 / 交互确认）。`-fprint` 系把输出写进文件
        // （change readonly-allowlist-tightening-oct23 design §2.2），一并按写处理。
        "find" => {
            if args.iter().any(|arg| {
                matches!(
                    arg.as_str(),
                    "-delete" | "-exec" | "-execdir" | "-ok" | "-okdir"
                )
            }) || find_write_primitive(args)
            {
                CliClass::Write
            } else {
                CliClass::ReadOnly
            }
        }
        // sed 的写 / 执行能力在脚本语言里：`w` / `W` / `s///w` 写文件、`e` / `s///e` 执行
        // 命令、`-f` 把脚本藏进文件（design §2.3）。执行形态已由危险层先判，这里只剩只读 / 写。
        "sed" => classify_sed(args),
        "git" => classify_git(args),
        // 白名单成员：能力断言（判只读 = 不写文件、不执行程序）——先查写形态表（design §2.2），
        // 命中即写；未命中才只读。
        other if READ_ONLY_COMMANDS.contains(&other) => {
            if whitelist_write_form(other, args) {
                CliClass::Write
            } else {
                CliClass::ReadOnly
            }
        }
        // 未知命令：保守归写（错误方向是多问一次，不是误放行）。
        _ => CliClass::Write,
    }
}

/// 命令名的查表形态：取末段（`/bin/rm` → `rm`）并小写。
pub(super) fn command_basename(command: &str) -> String {
    Path::new(command)
        .file_name()
        .map(|name| name.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// 「危险」成员表命中的类别（M459）：`is_dangerous` 与判定依据共用这一次判定——同一语义不许两处
/// 各判一半（REVIEW.md 「同一语义两处真源」条）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DangerousKind {
    /// shell 包装器类（`sh` / `bash` / `zsh` / … / `eval` / `exec`）。
    Wrapper,
    /// 其余危险成员（`rm` / 关机重启 / `dd` / `mkfs` 系 / 磁盘类 / `git clean`·`reset --hard`）。
    Command,
}

/// 「危险」成员表命中（design §3.3），命中时带出类别。
fn dangerous_kind(name: &str, args: &[String]) -> Option<DangerousKind> {
    if DANGEROUS_WRAPPERS.contains(&name) {
        return Some(DangerousKind::Wrapper);
    }
    if DANGEROUS_COMMANDS.contains(&name) {
        return Some(DangerousKind::Command);
    }
    // mkfs 系（mkfs / mkfs.ext4 / …）按前缀判。
    if name == "mkfs" || name.starts_with("mkfs.") {
        return Some(DangerousKind::Command);
    }
    if DANGEROUS_DISK.contains(&name) {
        return Some(DangerousKind::Command);
    }
    // diskutil 只在破坏形态（erase* / *Partition*）归「危险」；其余形态（list / info）落「未知 ⇒ 写」。
    if name == "diskutil" {
        return args
            .iter()
            .any(|arg| {
                let lower = arg.to_lowercase();
                lower.contains("erase") || lower.contains("partition")
            })
            .then_some(DangerousKind::Command);
    }
    if name == "git" {
        return match git_effective_subcommand(args).as_deref() {
            Some("clean") => Some(DangerousKind::Command),
            Some("reset") if args.iter().any(|arg| arg == "--hard") => Some(DangerousKind::Command),
            _ => None,
        };
    }
    // 白名单成员的执行形态（change readonly-allowlist-tightening-oct23 design §2.1 / §2.3）：
    // 归危险而不是写——「任意命令执行」与 shell 包装器同级（不按写处理、不触发 vault 内写重定向）。
    if name == "rg" && rg_exec_form(args) {
        return Some(DangerousKind::Command);
    }
    if name == "sed" && classify_sed(args) == CliClass::Dangerous {
        return Some(DangerousKind::Command);
    }
    None
}

fn is_dangerous(name: &str, args: &[String]) -> bool {
    dangerous_kind(name, args).is_some()
}

// ---------------------------------------------------------------------------
// 间接调用包装器递归（backlog 2026-10-10 Alex 裁决「堵」）
// ---------------------------------------------------------------------------

/// sudo 的取值 flag：flag 单独成参数时吞掉下一个参数，`-uVALUE` 粘连形态吞自己。
pub(super) const SUDO_VALUE_FLAGS: [&str; 9] =
    ["-u", "-g", "-h", "-p", "-C", "-T", "-D", "-r", "-t"];

/// xargs 的取值 flag（BSD/GNU 共有集）：同上两种形态。
pub(super) const XARGS_VALUE_FLAGS: [&str; 11] = [
    "-I", "-J", "-L", "-n", "-d", "-D", "-E", "-P", "-R", "-S", "-s",
];

/// 包装器名单内的命令：把被包装命令取出来递归分类。返回 None = 不是包装器（走正常路径）；
/// Some(class) = 整条调用的分类（被包装命令的分类，取不出时保守归危险）。递归只在名单内展开，
/// 不做通用 shell 语义解析。
fn classify_wrapped(name: &str, args: &[String], depth: u32) -> Option<CliClass> {
    match name {
        "sudo" => Some(match extract_wrapped_command(args, &SUDO_VALUE_FLAGS) {
            Some(argv) => classify_cli_at(&argv, depth + 1),
            // 取不出被包装命令（裸 sudo / 只有 flag）：保守归危险，不问形态不漏拦。
            None => CliClass::Dangerous,
        }),
        "xargs" => Some(match extract_wrapped_command(args, &XARGS_VALUE_FLAGS) {
            Some(argv) => classify_cli_at(&argv, depth + 1),
            None => CliClass::Dangerous,
        }),
        // find 只在带 -exec / -execdir / -ok / -okdir 时进递归；否则走既有分支。
        "find" => classify_find_exec(args, depth),
        _ => None,
    }
}

/// 从包装器参数里取被包装 argv：`--` 截断 flag 段；flag 跳过（取值 flag 吞掉下一个参数，
/// `-uVALUE` 粘连形态吞自己）；第一个非 flag token 是被包装命令，其后全部原样作为它的参数。
///
/// 收紧口径（M413 r1 P2-1）：取值 flag 表是**乐观名单**——拿不准的「带值形态」若照常跳过，
/// 值会被误当命令名（`sudo --user root rm` 的 `root`、`xargs --max-args 1 rm` 的 `1`），
/// 落「未知 ⇒ 写」（取错比取不出更糟）。故两类一律视为**取不出**（返回
/// None → 保守归危险）：未识别的 `--xxx` 长选项（表内全是短 flag，长选项带不带值
/// 静态不可分）、`KEY=value` 环境赋值形态（sudo 支持、xargs 不支持，包装器间语义不同）。
pub(super) fn extract_wrapped_command(
    args: &[String],
    value_flags: &[&str],
) -> Option<Vec<String>> {
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if arg == "--" {
            index += 1;
            break;
        }
        // 未识别的长选项：保守取不出（见上方 doc）。`--` 已在上支处理。
        if arg.starts_with("--") {
            return None;
        }
        // `-` 单独成参数不是 flag（虽然 edge，按命令 token 处理）；非 flag token 里
        // 的 KEY=value 环境赋值形态同样取不出（sudo 认、xargs 不认，包装器间语义不同）。
        if !arg.starts_with('-') || arg == "-" {
            if looks_like_env_assignment(arg) {
                return None;
            }
            break;
        }
        if looks_like_env_assignment(arg) {
            return None;
        }
        let takes_value = value_flags.contains(&arg.as_str())
            || value_flags
                .iter()
                .any(|flag| arg.starts_with(flag) && arg.len() > flag.len());
        index += if takes_value && value_flags.contains(&arg.as_str()) {
            2
        } else {
            1
        };
    }
    (index < args.len()).then(|| args[index..].to_vec())
}

/// `KEY=value` 环境赋值形态：`FOO=bar` 是（sudo 认），`-x=y` / `=x` / `9LIVES=x` 不是。
fn looks_like_env_assignment(arg: &str) -> bool {
    let Some(key) = arg.split_once('=').map(|(key, _)| key) else {
        return false;
    };
    let mut chars = key.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// find 的 `-exec` / `-execdir` / `-ok` / `-okdir` 子句：命令是该 flag 的下一 token，参数到
/// `;` / `\;` / `+` 终止符为止；整条 find 的分类 = 各子句分类的保守合并（危险 > 写 > 只读）。
/// 子句取不完整（flag 后没有命令、没有终止符）保守归危险。无 exec 系 flag 返回 None
/// （走既有分支：`-delete` 归写、纯查找到只读）。
fn classify_find_exec(args: &[String], depth: u32) -> Option<CliClass> {
    const EXEC_FLAGS: [&str; 4] = ["-exec", "-execdir", "-ok", "-okdir"];
    if !args.iter().any(|arg| EXEC_FLAGS.contains(&arg.as_str())) {
        return None;
    }
    let mut overall = CliClass::ReadOnly;
    let mut incomplete = false;
    let mut index = 0;
    while index < args.len() {
        if !EXEC_FLAGS.contains(&args[index].as_str()) {
            index += 1;
            continue;
        }
        let Some(command) = args.get(index + 1) else {
            incomplete = true;
            break;
        };
        let mut end = index + 2;
        while end < args.len() && !is_exec_terminator(&args[end]) {
            end += 1;
        }
        if end >= args.len() {
            // 没有终止符：find 语法非法，保守归危险。
            incomplete = true;
            break;
        }
        let mut argv = vec![command.clone()];
        argv.extend(args[index + 2..end].iter().cloned());
        overall = max_class(overall, classify_cli_at(&argv, depth + 1));
        index = end + 1;
    }
    // exec 子句之外的写形态折进 overall：`-delete` 直接删文件，`-fprint` 系把输出写进文件。
    // master 上这些形态仅经「-exec 存在 ⇒ 写」兜底；递归后若只看护 exec 子句，它们会被吞
    // （`find . -exec ls {} \; -delete` 曾因此归 ReadOnly 而被当成只读——M413 r1
    // P1-1 回归，修复即本段）。写原语表与普通路径共用 [`find_write_primitive`]：`-fprint0` /
    // `-fls` 在两条路径上必须同判（REVIEW.md 「同一语义两处真源」条）。
    if args.iter().any(|arg| arg == "-delete") || find_write_primitive(args) {
        overall = max_class(overall, CliClass::Write);
    }
    if incomplete {
        return Some(CliClass::Dangerous);
    }
    Some(overall)
}

/// find -exec 子句的终止符：argv 直传下 `;` 与 `\;` 两种形态都可能出现（`+` 是批量形态）。
pub(super) fn is_exec_terminator(arg: &str) -> bool {
    arg == ";" || arg == "\\;" || arg == "+"
}

/// 保守合并：危险 > 写 > 只读。
fn max_class(a: CliClass, b: CliClass) -> CliClass {
    use CliClass::*;
    match (a, b) {
        (Dangerous, _) | (_, Dangerous) => Dangerous,
        (Write, _) | (_, Write) => Write,
        _ => ReadOnly,
    }
}

// ---------------------------------------------------------------------------
// sed 保守脚本扫描（change readonly-allowlist-tightening-oct23 design §2.3）
// ---------------------------------------------------------------------------

/// 单脚本字符上限：超限按解析失败处理（归写，fail-closed）。
const SED_SCRIPT_MAX_CHARS: usize = 4096;

/// sed 的取值长选项（分写与等号两形态）：`--expression` 取脚本，`--file` 是不可见脚本，
/// `--line-length` 只是取值——不识别它会把值误当脚本正文，后面真正的脚本反而漏扫。
const SED_LONG_VALUE_FLAGS: [&str; 3] = ["--expression", "--file", "--line-length"];

/// sed 的无值长选项；表外的长选项一律按解析失败归写（保守侧）。
const SED_LONG_FLAGS: [&str; 12] = [
    "--posix",
    "--debug",
    "--sandbox",
    "--quiet",
    "--silent",
    "--regexp-extended",
    "--separate",
    "--unbuffered",
    "--null-data",
    "--follow-symlinks",
    "--binary",
    "--in-place",
];

/// sed 参数解析结果（design §2.3 第一步）。
struct SedInvocation<'a> {
    /// 脚本源：逐个 `-e` / `--expression`；无 `-e` / `-f` 时是第一个位置参数。
    scripts: Vec<&'a str>,
    /// `-f` / `--file`：脚本体在分类期不可见。
    file_script: bool,
    /// `-i` / `--in-place`（含短旗标簇形态，堵 GNU `-ni` / `-Ei` 绕过）。
    in_place: bool,
    /// 输入文件——就地写形态的重定向目标。
    files: Vec<&'a str>,
}

/// 解析 sed 的 flag 与脚本源。`None` = 形态不明确（未知 flag / 缺取值 / 没有脚本源）→ 归写。
fn parse_sed_args(args: &[String]) -> Option<SedInvocation<'_>> {
    let mut scripts: Vec<&str> = Vec::new();
    let mut file_script = false;
    let mut in_place = false;
    let mut operands: Vec<&str> = Vec::new();
    let mut index = 0;
    let mut options_ended = false;
    while index < args.len() {
        let arg = args[index].as_str();
        // `-` 单独成 token 是输入文件（stdin），不是 flag。
        if options_ended || arg == "-" || !arg.starts_with('-') {
            operands.push(arg);
            index += 1;
            continue;
        }
        if arg == "--" {
            options_ended = true;
            index += 1;
            continue;
        }
        if arg.starts_with("--") {
            let (flag, inline) = match arg.split_once('=') {
                Some((flag, value)) => (flag, Some(value)),
                None => (arg, None),
            };
            if SED_LONG_VALUE_FLAGS.contains(&flag) {
                let takes_separate_value = inline.is_none();
                match flag {
                    "--expression" => {
                        scripts.push(match inline {
                            Some(value) => value,
                            None => args.get(index + 1)?.as_str(),
                        });
                    }
                    "--file" => file_script = true,
                    _ => {}
                }
                if takes_separate_value {
                    index += 1;
                }
                index += 1;
                continue;
            }
            if SED_LONG_FLAGS.contains(&flag) && inline.is_none() {
                if flag == "--in-place" {
                    in_place = true;
                }
                index += 1;
                continue;
            }
            return None;
        }
        // 短旗标簇：`-ni` / `-Ei` 是 `-n -i`，`-ne 's/x/y/'` 是 `-n -e …`。
        let cluster = arg.as_bytes();
        let mut position = 1;
        while position < cluster.len() {
            match cluster[position] {
                b'n' | b'E' | b'r' | b's' | b'u' | b'z' => position += 1,
                b'e' => {
                    let rest = &arg[position + 1..];
                    if rest.is_empty() {
                        scripts.push(args.get(index + 1)?.as_str());
                        index += 1;
                    } else {
                        scripts.push(rest);
                    }
                    position = cluster.len();
                }
                b'f' => {
                    // 脚本体在分类期不可见：值（粘连或分写）已被吃掉，只记形态。
                    file_script = true;
                    if position + 1 == cluster.len() {
                        args.get(index + 1)?;
                        index += 1;
                    }
                    position = cluster.len();
                }
                b'i' => {
                    // `-i` / `-i.bak` / 簇内 `i`：余下是备份后缀。
                    in_place = true;
                    position = cluster.len();
                }
                b'l' => {
                    // `-l N`（GNU 行宽）取值：不识别会把它误当脚本源。
                    if position + 1 == cluster.len() {
                        args.get(index + 1)?;
                        index += 1;
                    }
                    position = cluster.len();
                }
                _ => return None,
            }
        }
        index += 1;
    }
    if file_script {
        return Some(SedInvocation {
            scripts,
            file_script,
            in_place,
            files: operands,
        });
    }
    if scripts.is_empty() {
        // 没有 -e / -f 时第一个位置参数是脚本源。
        let (script, rest) = operands.split_first()?;
        scripts.push(script);
        return Some(SedInvocation {
            scripts,
            file_script,
            in_place,
            files: rest.to_vec(),
        });
    }
    Some(SedInvocation {
        scripts,
        file_script,
        in_place,
        files: operands,
    })
}

/// sed 的三态分类（design §2.3）：`-f`（脚本不可见）与就地写归写；脚本里出现 `w` / `W` /
/// `s///w` 归写、`e` / `s///e` 归危险；只有**完整解析成功且无写 / 执行命令**的脚本才只读。
fn classify_sed(args: &[String]) -> CliClass {
    let Some(invocation) = parse_sed_args(args) else {
        return CliClass::Write;
    };
    let mut class = CliClass::ReadOnly;
    for script in &invocation.scripts {
        class = max_class(class, scan_sed_script(script));
    }
    if invocation.file_script || invocation.in_place {
        class = max_class(class, CliClass::Write);
    }
    class
}

/// sed 脚本静态扫描（design §2.3 第二步）：只在命令位识别命令字母，地址段（数字 / `$` /
/// `/…/` / `\c…c` / `~N` / `,` / `!`）先跳过——正则里的 `w` / `e` 不算命令。
///
/// 任何无法完整解析的形态（未闭合分隔符 / 未知字母 / 长度超限）归写：分类器无法证明它
/// 会执行程序，所以不是危险；但也不能放行。
fn scan_sed_script(script: &str) -> CliClass {
    let chars: Vec<char> = script.chars().collect();
    if chars.len() > SED_SCRIPT_MAX_CHARS {
        return CliClass::Write;
    }
    let mut index = 0;
    let mut class = CliClass::ReadOnly;
    while index < chars.len() {
        // 命令位：跳过分隔符与块尾。
        while index < chars.len() && matches!(chars[index], ' ' | '\t' | ';' | '\n' | '\r' | '}') {
            index += 1;
        }
        if index >= chars.len() {
            break;
        }
        if chars[index] == '#' {
            skip_sed_to_line_end(&chars, &mut index);
            continue;
        }
        if skip_sed_addresses(&chars, &mut index).is_err() {
            return max_class(class, CliClass::Write);
        }
        skip_sed_blanks(&chars, &mut index);
        while chars.get(index) == Some(&'!') {
            index += 1;
            skip_sed_blanks(&chars, &mut index);
        }
        let Some(&letter) = chars.get(index) else {
            // 只有地址没有命令：脚本非法，形态不可证。
            return max_class(class, CliClass::Write);
        };
        index += 1;
        match letter {
            '{' => {}
            's' | 'y' => match scan_sed_substitute(&chars, &mut index, letter) {
                Ok(found) => class = max_class(class, found),
                Err(()) => return max_class(class, CliClass::Write),
            },
            'w' | 'W' => {
                class = max_class(class, CliClass::Write);
                skip_sed_to_command_end(&chars, &mut index);
            }
            // GNU 的 `e` 把余下文本当 shell 命令执行。
            'e' => {
                class = max_class(class, CliClass::Dangerous);
                skip_sed_to_line_end(&chars, &mut index);
            }
            // `r` / `R` 读文件（只读外泄与 `cat` 同级，不在本不变量范围内）。
            'r' | 'R' => skip_sed_to_command_end(&chars, &mut index),
            // `a` / `i` / `c` 的文本可能含 `;` `}`：按「到未转义换行」跳过。
            'a' | 'i' | 'c' => skip_sed_text(&chars, &mut index),
            ':' | 'b' | 't' | 'T' => skip_sed_to_command_end(&chars, &mut index),
            'd' | 'D' | 'g' | 'G' | 'h' | 'H' | 'n' | 'N' | 'p' | 'P' | 'q' | 'Q' | 'x' | 'z'
            | 'l' | 'F' | '=' | 'v' => skip_sed_to_command_end(&chars, &mut index),
            // 未知字母：sed 语法非法或形态不可证。
            _ => return max_class(class, CliClass::Write),
        }
    }
    class
}

/// `s` / `y` 的字段与旗标：两个分隔字段后读旗标——`w` → 写，`e` → 危险（GNU `s///e`）。
fn scan_sed_substitute(chars: &[char], index: &mut usize, letter: char) -> Result<CliClass, ()> {
    let Some(&delim) = chars.get(*index) else {
        return Err(());
    };
    // 分隔符不能是换行；反斜杠作分隔符的读法与转义歧义太大，按不可解析处理。
    if delim == '\n' || delim == '\\' {
        return Err(());
    }
    // `s/regexp/replacement/flags`：首分隔符只出现一次，两个字段共用中间那个分隔符。
    *index += 1;
    skip_sed_field(chars, index, delim)?;
    *index += 1;
    skip_sed_field(chars, index, delim)?;
    *index += 1;
    if letter == 'y' {
        // `y` 没有旗标（POSIX / GNU 一致）。
        skip_sed_to_command_end(chars, index);
        return Ok(CliClass::ReadOnly);
    }
    let mut class = CliClass::ReadOnly;
    while let Some(&flag) = chars.get(*index) {
        match flag {
            ';' | '\n' | '}' => break,
            'w' => {
                class = max_class(class, CliClass::Write);
                skip_sed_to_command_end(chars, index);
                break;
            }
            'e' => {
                class = max_class(class, CliClass::Dangerous);
                skip_sed_to_line_end(chars, index);
                break;
            }
            'g' | 'p' | 'i' | 'I' | 'm' | 'M' | '0'..='9' | ' ' | '\t' => *index += 1,
            _ => return Err(()),
        }
    }
    Ok(class)
}

/// 跳过 `s` / `y` 的一个字段：从当前位置扫到下一个未转义分隔符（**不吞**终止分隔符）。
fn skip_sed_field(chars: &[char], index: &mut usize, delim: char) -> Result<(), ()> {
    while let Some(&ch) = chars.get(*index) {
        match ch {
            '\\' => *index += 2,
            '\n' => return Err(()),
            other if other == delim => return Ok(()),
            _ => *index += 1,
        }
    }
    Err(())
}

/// 跳过一个以 `delim` 包裹的字段（`\` 转义下一字符）；未闭合 / 遇换行即失败。
fn skip_sed_delimited(chars: &[char], index: &mut usize, delim: char) -> Result<(), ()> {
    if chars.get(*index) != Some(&delim) {
        return Err(());
    }
    *index += 1;
    while let Some(&ch) = chars.get(*index) {
        match ch {
            '\\' => *index += 2,
            '\n' => return Err(()),
            other if other == delim => {
                *index += 1;
                return Ok(());
            }
            _ => *index += 1,
        }
    }
    Err(())
}

/// 地址段（design §2.3）：数字（含 `first~step`）、`$`、`/re/`、`\cre c`、`+N` / `~N`，
/// 可用 `,` 连成范围。
fn skip_sed_addresses(chars: &[char], index: &mut usize) -> Result<(), ()> {
    if !skip_sed_address(chars, index)? {
        return Ok(());
    }
    if chars.get(*index) == Some(&',') {
        *index += 1;
        skip_sed_blanks(chars, index);
        if !skip_sed_address(chars, index)? {
            return Err(());
        }
    }
    Ok(())
}

/// 单个地址；`Ok(false)` = 当前位置不是地址（命令位），`Err` = 形态不可解析。
fn skip_sed_address(chars: &[char], index: &mut usize) -> Result<bool, ()> {
    let Some(&ch) = chars.get(*index) else {
        return Ok(false);
    };
    match ch {
        '0'..='9' => {
            while chars.get(*index).is_some_and(|c| c.is_ascii_digit()) {
                *index += 1;
            }
            if chars.get(*index) == Some(&'~') {
                *index += 1;
                let start = *index;
                while chars.get(*index).is_some_and(|c| c.is_ascii_digit()) {
                    *index += 1;
                }
                if *index == start {
                    return Err(());
                }
            }
            Ok(true)
        }
        '$' => {
            *index += 1;
            Ok(true)
        }
        // `,+N` / `,~N`（GNU 相对地址形态）。
        '+' | '~' => {
            *index += 1;
            let start = *index;
            while chars.get(*index).is_some_and(|c| c.is_ascii_digit()) {
                *index += 1;
            }
            if *index == start {
                return Err(());
            }
            Ok(true)
        }
        '/' => {
            skip_sed_delimited(chars, index, '/')?;
            Ok(true)
        }
        // `\c regex c`：任意非字母、非换行的分隔符。
        '\\' => {
            let Some(&delim) = chars.get(*index + 1) else {
                return Err(());
            };
            if delim == '\n' || delim.is_alphanumeric() {
                return Err(());
            }
            *index += 1;
            skip_sed_delimited(chars, index, delim)?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// 跳过一个命令的参数（`;` / 换行 / 块尾 `}` 三种终止符）。
fn skip_sed_to_command_end(chars: &[char], index: &mut usize) {
    while let Some(&ch) = chars.get(*index) {
        if matches!(ch, ';' | '\n' | '}') {
            return;
        }
        *index += 1;
    }
}

/// 跳到行尾（`e` 的命令文本与注释可含 `;`）。
fn skip_sed_to_line_end(chars: &[char], index: &mut usize) {
    while let Some(&ch) = chars.get(*index) {
        if ch == '\n' {
            return;
        }
        *index += 1;
    }
}

/// `a` / `i` / `c` 的文本：按「到未转义换行」跳过，`\` 转义下一字符（`\` + 换行是续行）。
fn skip_sed_text(chars: &[char], index: &mut usize) {
    while let Some(&ch) = chars.get(*index) {
        match ch {
            '\\' => *index += 2,
            '\n' => {
                *index += 1;
                return;
            }
            _ => *index += 1,
        }
    }
}

fn skip_sed_blanks(chars: &[char], index: &mut usize) {
    while chars.get(*index).is_some_and(|ch| matches!(ch, ' ' | '\t')) {
        *index += 1;
    }
}

/// git 全局 flag 白名单（design §2.4，Q1 2026-10-24 裁决）：只有这几枚可以出现在子命令之前；
/// 表外全局 flag 一律归写——`-c` 在 argv 里直接注入配置，`--git-dir` / `--work-tree` / `-C`
/// 把 git 指向信任范围之外（vault 之外）的仓库配置。
const GIT_GLOBAL_PASSTHROUGH: [&str; 4] = [
    "-P",
    "--no-pager",
    "--no-optional-locks",
    "--no-replace-objects",
];

/// 跳过白名单全局 flag 后的子命令下标；表外全局 flag / 裸 git（没有子命令）都返回 `None`。
fn git_subcommand_index(args: &[String]) -> Option<usize> {
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if !arg.starts_with('-') {
            return Some(index);
        }
        if GIT_GLOBAL_PASSTHROUGH.contains(&arg.as_str()) {
            index += 1;
            continue;
        }
        return None;
    }
    None
}

/// 危险判定用的有效子命令：跳过全局 flag **及其分写取值**（`-C <path>` / `--git-dir <path>` …）。
/// 与分类侧的全局 flag 白名单目的不同——这里要认出「`-C` 指向的仓库里跑的是 `clean`」，
/// 不能因为子命令前面有表外全局 flag 就让 `git -C /tmp/x clean -fd` 躲过必审清单 / 危险判定。
fn git_effective_subcommand(args: &[String]) -> Option<String> {
    git_effective_subcommand_at(args).map(|(_, sub)| sub)
}

/// [`git_effective_subcommand`] 的带下标形态（必审清单要看子命令之后的参数）。
pub(super) fn git_effective_subcommand_at(args: &[String]) -> Option<(usize, String)> {
    const VALUE_FLAGS: [&str; 8] = [
        "-C",
        "-c",
        "--git-dir",
        "--work-tree",
        "--namespace",
        "--config-env",
        "--exec-path",
        "--super-prefix",
    ];
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if !arg.starts_with('-') {
            return Some((index, arg.to_lowercase()));
        }
        index += if VALUE_FLAGS.contains(&arg.as_str()) {
            2
        } else {
            1
        };
    }
    None
}

/// git 只读子命令族（design §2.4）：`status` / `diff` / `log` / `show` / `blame` 与既有保留族。
/// 其余子命令（`add` / `commit` / `push` / `checkout` / `reset` / `clean` …）→ 写。
fn git_read_only_subcommand(sub: &str, rest: &[String]) -> bool {
    match sub {
        "status" | "diff" | "log" | "show" | "blame" | "rev-parse" | "ls-files" | "describe"
        | "shortlog" => true,
        // `branch` / `tag` 只认纯列表形态。
        "branch" => rest
            .iter()
            .all(|arg| GIT_BRANCH_LIST_FLAGS.contains(&arg.as_str())),
        "tag" => rest
            .iter()
            .all(|arg| GIT_TAG_LIST_FLAGS.contains(&arg.as_str()) || arg.starts_with("--sort=")),
        "stash" => rest.first().map(String::as_str) == Some("list"),
        "remote" => {
            !rest.is_empty()
                && rest
                    .iter()
                    .all(|arg| matches!(arg.as_str(), "-v" | "--verbose"))
        }
        _ => false,
    }
}

/// 只读子命令是否出现 `--output` / `--output=<file>` 形态（design §2.4）——**出现即写**，
/// 不要求后面确实跟值（`--` 之后的同名 pathspec 也保守判写；孤立 `--output` 由 git 自己报错）。
fn git_output_form(args: &[String]) -> bool {
    args.iter()
        .any(|arg| arg == "--output" || arg.starts_with("--output="))
}

/// 只读子命令的 `--output` 写目标（空格与等号两形态；`write_targets` 用）。
fn git_output_target(args: &[String]) -> Option<String> {
    option_values(args, &["--output"]).into_iter().next()
}

/// git 分类（design §2.4）：全局 flag 白名单 → 只读子命令族 → `--output` 写形态。
fn classify_git(args: &[String]) -> CliClass {
    // `git --version` 无子命令，是纯读形态（单列一条，不与「裸 git」混判）。
    if args.iter().any(|arg| arg == "--version") {
        return CliClass::ReadOnly;
    }
    let Some(index) = git_subcommand_index(args) else {
        // 裸 `git`（无子命令）/ 表外全局 flag：拿不准就写（保守默认）。
        return CliClass::Write;
    };
    let sub = args[index].to_lowercase();
    let rest = &args[index + 1..];
    if !git_read_only_subcommand(&sub, rest) {
        return CliClass::Write;
    }
    if git_output_form(rest) {
        return CliClass::Write;
    }
    CliClass::ReadOnly
}

/// `git branch` 的纯列表 flag；出现其余参数（名字 / `-d` / `-m` / `-c` …）即写形态。
const GIT_BRANCH_LIST_FLAGS: [&str; 14] = [
    "-a",
    "--all",
    "-r",
    "--remotes",
    "-l",
    "--list",
    "-v",
    "-vv",
    "--verbose",
    "--show-current",
    "-i",
    "--ignore-case",
    "--merged",
    "--no-merged",
];

/// `git tag` 的纯列表 flag；出现其余参数（tag 名 / `-d` / `-a` / `-m` …）即写形态。
/// `--sort=<key>` 与 `--contains=<rev>` 形态按前缀另判（见 [`classify_git`]）。
const GIT_TAG_LIST_FLAGS: [&str; 9] = [
    "-l",
    "--list",
    "-n",
    "--ignore-case",
    "-i",
    "--contains",
    "--no-contains",
    "--points-at",
    "--merged",
];

// ---------------------------------------------------------------------------
// vault 内写重定向（design §4）
// ---------------------------------------------------------------------------

/// 重定向错误码（design §4.2，常量唯一真源）。
pub const REDIRECT_ERROR_CODE: &str = "cli_redirected_to_vault_tool";
/// 载荷固定标记（DeepSeek 式；模型按标记文本识别并改道，design §4.2）。
pub const REDIRECT_MARKER_OPEN: &str = "<<<LUMIR_REDIRECT_VAULT_TOOL>>>";
pub const REDIRECT_MARKER_CLOSE: &str = "<<<END_LUMIR_REDIRECT_VAULT_TOOL>>>";

/// 一次重定向的载荷：写目标（vault 相对路径）+ 建议工具（给不出明确对应则缺省）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Redirect {
    pub targets: Vec<String>,
    pub suggested_tool: Option<&'static str>,
}

impl Redirect {
    /// 载荷 JSON（字段序固定 `reason` / `targets` / `suggested_tool`——单测逐字节钉死，
    /// 手写拼装而不是走 serde_json 的 map，避免 map 实现变化改掉字节序）。
    pub fn payload(&self) -> String {
        let targets = self
            .targets
            .iter()
            .map(|target| serde_json::to_string(target).unwrap_or_else(|_| format!("\"{target}\"")))
            .collect::<Vec<_>>()
            .join(",");
        let mut payload = format!("{{\"reason\":\"write_target_in_vault\",\"targets\":[{targets}]");
        if let Some(tool) = self.suggested_tool {
            payload.push_str(&format!(",\"suggested_tool\":\"{tool}\""));
        }
        payload.push('}');
        payload
    }

    /// 回送模型的人话说明 + 固定标记包裹的结构化载荷（design §4.2）。
    pub fn message(&self) -> String {
        let suggested = match self.suggested_tool {
            Some(tool) => format!("建议改用 {tool}。"),
            None => String::new(),
        };
        format!(
            "写目标在 vault 内（{}），已被闸门改道：请改用 vault 工具完成 vault 内写操作，\
             不要经 cli_run 写 vault。可用工具：vault_patch（局部替换）/ vault_create（新建，\
             自动建父目录）/ vault_move（移动 / 重命名）/ vault_delete（删除）。{suggested}\n\
             {REDIRECT_MARKER_OPEN}\n{}\n{REDIRECT_MARKER_CLOSE}",
            self.targets.join("、"),
            self.payload()
        )
    }
}

/// 分类为写的 cli_run → 判定写目标是否进 vault（design §4.1）。有进 vault 的目标才重定向；
/// 判定不确定时返回 `None`（落回正常写分类）——**宁漏勿错**。
fn redirect_for(root: &Path, argv: &[String]) -> Option<Redirect> {
    let targets: Vec<String> = write_targets(argv)
        .into_iter()
        .filter_map(|target| vault_relative(root, &target))
        .collect();
    if targets.is_empty() {
        return None;
    }
    let suggested_tool = suggested_tool(argv, root, &targets);
    Some(Redirect {
        targets,
        suggested_tool,
    })
}

/// 写目标提取（design §4.1，按命令族的参数形态取「被写的一侧」；change
/// readonly-allowlist-tightening-oct23 design §5 补新增写形态的目标）。
fn write_targets(argv: &[String]) -> Vec<String> {
    let Some(command) = argv.first() else {
        return Vec::new();
    };
    let name = command_basename(command);
    let args = &argv[1..];
    let mut targets: Vec<String> = Vec::new();
    match name.as_str() {
        // cp / mv / ln：全部路径参数（源在 vault 内同样是 vault 资产）。
        "cp" | "mv" | "ln" => targets.extend(non_flag_args(args)),
        // sed 仅就地形态（带 -i，含 `-ni` 簇）才写；脚本源与输入文件由同一个解析器给出
        // （`-e` 形态下没有位置参数脚本，MUST NOT 再用「跳过第一个非 flag 参数」的旧读法）。
        "sed" => {
            if let Some(invocation) = parse_sed_args(args) {
                if invocation.in_place {
                    targets.extend(invocation.files.iter().map(|file| file.to_string()));
                }
            }
        }
        "tee" | "truncate" | "touch" | "mkdir" => targets.extend(non_flag_args(args)),
        // dd 的写侧是 of= 值（if= 是读侧，不入写目标）。
        "dd" => targets.extend(
            args.iter()
                .filter_map(|arg| arg.strip_prefix("of="))
                .filter(|value| !value.is_empty())
                .map(str::to_string),
        ),
        // curl -o / --output（含 --output=path 形态）；wget -O / --output-document。
        "curl" => targets.extend(option_values(args, &["-o", "--output"])),
        "wget" => targets.extend(option_values(args, &["-O", "--output-document"])),
        // base64：`-o` / `--output` 的取值（两种形态，复用 option_values）。
        "base64" => targets.extend(option_values(args, &["-o", "--output"])),
        // tree：`-o` 的取值；`-R` 写到每层的固定名 `00Tree.html`，无可提取目标。
        "tree" => targets.extend(option_values(args, &["-o"])),
        // xxd：第二个位置参数（不限于 `-r`；第一个是输入）。
        "xxd" => {
            if let Some(output) = xxd_positionals(args).get(1) {
                targets.push(output.clone());
            }
        }
        // find：写原语的下一个参数是目标文件。
        "find" => {
            for (index, arg) in args.iter().enumerate() {
                if FIND_WRITE_PRIMARIES.contains(&arg.as_str()) {
                    if let Some(value) = args.get(index + 1) {
                        targets.push(value.clone());
                    }
                }
            }
        }
        // git：只在只读子命令族出现 `--output` 时才有可重定向目标（写子命令的
        // `--output` 不是它被归写的理由，避免误改道）。
        "git" => {
            if let Some(index) = git_subcommand_index(args) {
                let sub = args[index].to_lowercase();
                let rest = &args[index + 1..];
                if git_read_only_subcommand(&sub, rest) {
                    targets.extend(git_output_target(rest));
                }
            }
        }
        _ => {}
    }
    // 字面重定向 token（`>` / `>>`）：argv 直传下它们是普通参数，但形态上就是写目标。
    targets.extend(redirect_targets(args));
    targets
}

/// 非 flag 参数（不以 `-` 起首）。
fn non_flag_args(args: &[String]) -> impl Iterator<Item = String> + '_ {
    args.iter()
        .filter(|arg| !arg.starts_with('-') && !arg.is_empty())
        .cloned()
}

/// `-o path` / `--output=path` 两种形态的取值。
fn option_values(args: &[String], flags: &[&str]) -> Vec<String> {
    let mut values = Vec::new();
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if flags.contains(&arg.as_str()) {
            if let Some(value) = args.get(index + 1).filter(|value| !value.starts_with('-')) {
                values.push(value.clone());
            }
            index += 2;
            continue;
        }
        if let Some((flag, value)) = arg.split_once('=') {
            if flags.contains(&flag) && !value.is_empty() {
                values.push(value.to_string());
            }
        }
        index += 1;
    }
    values
}

/// 字面重定向 token 后的参数：`[">", "a.md"]` 与 `[">a.md"]` 两种形态都取。
fn redirect_targets(args: &[String]) -> Vec<String> {
    let mut targets = Vec::new();
    for (index, arg) in args.iter().enumerate() {
        if arg == ">" || arg == ">>" {
            if let Some(next) = args.get(index + 1) {
                targets.push(next.clone());
            }
        } else if let Some(rest) = arg.strip_prefix(">>").or_else(|| arg.strip_prefix('>')) {
            if !rest.is_empty() {
                targets.push(rest.to_string());
            }
        }
    }
    targets
}

/// 建议的 vault 工具（design §4.2 的映射，含 M405 修订的 mkdir→vault_create）。
///
/// 新增写形态（`base64 -o` / `tree -o` / `xxd` 输出 / `find -fprint` / `git --output`）没有
/// 固定的新建 / 覆盖语义：按目标在 vault 内是否存在分流——已存在 ⇒ `vault_patch`（覆盖），
/// 否则 `vault_create`（design §5）。`targets` 是已经过 vault 内判定的相对路径。
fn suggested_tool(argv: &[String], root: &Path, targets: &[String]) -> Option<&'static str> {
    let name = argv.first().map(|command| command_basename(command))?;
    match name.as_str() {
        "mv" | "cp" | "ln" => Some("vault_move"),
        "rm" | "rmdir" => Some("vault_delete"),
        "sed" | "tee" | "truncate" | "dd" | "curl" | "wget" => Some("vault_patch"),
        "touch" | "mkdir" => Some("vault_create"),
        "base64" | "tree" | "xxd" | "find" | "git" => Some(overwrite_or_create(root, targets)),
        _ => {
            let args = &argv[1..];
            if args
                .iter()
                .any(|arg| arg == ">" || arg == ">>" || arg.starts_with('>'))
            {
                Some("vault_patch")
            } else {
                None
            }
        }
    }
}

/// 写目标的建议工具：只要有一个目标已存在（覆盖语义成立）就建议 `vault_patch`，否则新建
/// 产物建议 `vault_create`。目标存在性只看词法路径（`vault_relative` 已挡逃逸）。
fn overwrite_or_create(root: &Path, targets: &[String]) -> &'static str {
    if targets
        .iter()
        .any(|target| root.join(target).symlink_metadata().is_ok())
    {
        "vault_patch"
    } else {
        "vault_create"
    }
}

/// 单个写目标 → vault 相对路径（design §4.1 的 out-of-vault / in-vault 判定；change
/// `add-harness-vault-workspace-list` design §4 改为「词法规则 + symlink 否决」）。
///
/// - `..` 逃逸一律不重定向（词法阶段就拒）。
/// - 绝对路径：必须解析到 vault 根之下（已存在的祖先 canonicalize 后比较，拼回尚不存在的尾段）。
/// - 相对路径：**无条件**视为 vault 内目标。`cli_run` 子进程的工作目录就是当前 vault
///   （`tools.rs` 每次 spawn 设 `current_dir`），所以「不含 `..` 的相对路径」与「vault 内路径」
///   是同一件事——**包括根目录下尚不存在的新文件**。MUST NOT 再以「目标 / 父目录是否存在」作为
///   归属佐证：cwd 不再是主进程目录，存在性不再携带归属信息（旧实现靠它猜 cwd）。
/// - symlink 否决：目标自身（不存在时取最近的已存在祖先）canonicalize 后必须仍在根内，否则
///   不重定向（真实落点在 vault 外，按绝对路径逃逸同档处理）。
fn vault_relative(root: &Path, target: &str) -> Option<String> {
    let target = target.trim();
    if target.is_empty() {
        return None;
    }
    let path = Path::new(target);
    if path
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return None;
    }
    let root_canon = root.canonicalize().ok()?;
    let normalized = normalize(path);
    if normalized.as_os_str().is_empty() {
        return None;
    }
    let absolute = if path.is_absolute() {
        normalized.clone()
    } else {
        root.join(&normalized)
    };
    // 逃逸 / symlink 否决的单一判定：解析结果的根内相对段（None ⇒ 不在 vault 内）。
    let inside = resolve_inside(&root_canon, &absolute)?;
    if path.is_absolute() {
        let rel = inside.to_string_lossy().replace('\\', "/");
        return (!rel.is_empty()).then_some(rel);
    }
    let rel = normalized.to_string_lossy().replace('\\', "/");
    (!rel.is_empty()).then_some(rel)
}

/// `target` 解析到 `root_canon` 之下时的根内相对路径：把**最近的已存在祖先** canonicalize，
/// 再把尚不存在的尾段拼回去。目标自身存在时就是它的 canonicalize 结果——因此指向根外的
/// 符号链接（目标自身或路径上的祖先）在这里落 `None`，与绝对路径逃逸同一处理。
fn resolve_inside(root_canon: &Path, target: &Path) -> Option<std::path::PathBuf> {
    let mut suffix: Vec<std::ffi::OsString> = Vec::new();
    let mut probe = target.to_path_buf();
    loop {
        if let Ok(canon) = probe.canonicalize() {
            let mut full = canon;
            for segment in suffix.iter().rev() {
                full.push(segment);
            }
            return full.strip_prefix(root_canon).ok().map(Path::to_path_buf);
        }
        let name = probe.file_name()?.to_os_string();
        suffix.push(name);
        probe = probe.parent()?.to_path_buf();
    }
}

/// 词法规范化：去掉 `.` 段与重复分隔符（**不**解析 `..`——它在判定入口就被拒）。
fn normalize(path: &Path) -> std::path::PathBuf {
    let mut out = std::path::PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                out.push(component.as_os_str())
            }
            Component::Normal(segment) => out.push(segment),
        }
    }
    out
}

// ---------------------------------------------------------------------------
// 规则表匹配（既有语义，未改）
// ---------------------------------------------------------------------------

/// 首个命中的规则原文（无命中为 `None`）——M459 起 `decide` 用它的带值形态（deny 规则原文要
/// 随依据回送）；匹配语义完全共用 [`rule_matches`]，不存在第二份匹配实现（REVIEW.md 「同一语义两处真源」条）。
pub(crate) fn matching_rule<'a>(rules: &'a [String], tool: &str, subject: &str) -> Option<&'a str> {
    rules
        .iter()
        .find(|rule| rule_matches(rule, tool, subject))
        .map(String::as_str)
}

/// 单条规则匹配：tool 级等值，或 `tool(模式)` 的 subject 前缀 / 等值匹配。
fn rule_matches(rule: &str, tool: &str, subject: &str) -> bool {
    match parse_rule(rule) {
        ParsedRule::Tool(name) => canonical_tool(name) == tool,
        ParsedRule::Pattern {
            tool: name,
            pattern,
        } => {
            if canonical_tool(name) != tool {
                return false;
            }
            match pattern.strip_suffix('*') {
                Some(prefix) => word_prefix_matches(prefix, subject),
                None => subject == pattern,
            }
        }
        ParsedRule::Unparsable => false,
    }
}

/// 词边界前缀匹配（change harness-permission-rules-oct23 Q2 / design §3.3）：
/// 主体串以 `prefix` 开头，或——仅当 `prefix` 以空格结尾（星号前是空格，生成规则的标准
/// 形态）——与去掉该尾随空格后的串**逐字相等**。等值容差只到「完全相等」为止，词边界
/// 不放宽：`git pushx` 既不以 `"git push "` 开头、也不等于 `"git push"`。
///
/// 单一实现：web origin deny 与 vault 命令规则的前缀匹配共用它（REVIEW.md「同一语义两处真源」条）。
pub(crate) fn word_prefix_matches(prefix: &str, subject: &str) -> bool {
    subject.starts_with(prefix) || (prefix.ends_with(' ') && subject == prefix.trim_end())
}

/// 规则语法里的工具名 → 实际工具名。design §6 的规则示例用 `cli(demo *)` 这种
/// 写法——规则层的工具名是 `cli`，实际工具是 `cli_run`。只收这一个文档化别名，
/// 不发明一般性的前缀匹配（那会让 `vault` 意外命中 `vault_patch` 与 `vault_read`）。
fn canonical_tool(name: &str) -> &str {
    if name == "cli" {
        "cli_run"
    } else {
        name
    }
}

enum ParsedRule<'a> {
    Tool(&'a str),
    Pattern { tool: &'a str, pattern: &'a str },
    Unparsable,
}

/// 规则语法解析：`tool` 或 `tool(模式)`；括号须配对且模式非空，否则 Unparsable。
fn parse_rule(rule: &str) -> ParsedRule<'_> {
    let rule = rule.trim();
    if let Some(open) = rule.find('(') {
        if !rule.ends_with(')') || open == 0 {
            return ParsedRule::Unparsable;
        }
        let pattern = &rule[open + 1..rule.len() - 1];
        if pattern.trim().is_empty() {
            return ParsedRule::Unparsable;
        }
        ParsedRule::Pattern {
            tool: rule[..open].trim(),
            pattern,
        }
    } else if rule.is_empty() {
        ParsedRule::Unparsable
    } else {
        ParsedRule::Tool(rule)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::policy::{CommandDecision, CommandRule};
    use std::path::PathBuf;

    /// 默认策略下的判定输入（`review` 档 / `strict` 沙箱 / 无 vault 命令规则）。
    fn judge(root: &Path, argv: Option<Vec<String>>) -> Judge<'_> {
        Judge {
            root,
            argv,
            tier: Tier::Review,
            sandbox: SandboxMode::Strict,
            commands: &[],
            policy_invalid: false,
            escalate: false,
            ask_user: false,
        }
    }

    /// 分类 / 重定向类测试的垫片：只取结论。第一个参数是旧测试里的规则表占位（已无规则表），保持调用形状。
    fn decide(_unused: &(), tool: &str, subject: &str, judge: &Judge) -> Decision {
        super::decide(tool, subject, judge).decision
    }

    fn argv(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    /// 独立测试 vault 根（重定向判定读真实文件系统上是否存在）。
    fn fixture_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "lumir-harness-perms-{}-{}",
            name,
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::write(root.join("notes/a.md"), "x\n").unwrap();
        root
    }

    // -----------------------------------------------------------------------
    // 既有规则语义（回归：五层重构不得改动 deny > allow 的优先序与匹配语法）
    // -----------------------------------------------------------------------

    // -----------------------------------------------------------------------
    // 三档语义表（design §2 逐格）
    // -----------------------------------------------------------------------

    // -----------------------------------------------------------------------
    // 分类器（design §3 三张表）
    // -----------------------------------------------------------------------

    #[test]
    fn read_only_whitelist_members() {
        for items in [
            vec!["ls", "-la"],
            vec!["cat", "a.md"],
            vec!["head", "-n", "5", "a.md"],
            vec!["tail", "-f", "a.md"],
            vec!["wc", "-l", "a.md"],
            vec!["file", "a.md"],
            vec!["stat", "a.md"],
            vec!["pwd"],
            vec!["which", "rg"],
            vec!["whereis", "sed"],
            vec!["echo", "hi"],
            vec!["printf", "%s", "hi"],
            vec!["date"],
            vec!["uname", "-a"],
            vec!["du", "-sh", "."],
            vec!["df", "-h"],
            vec!["rg", "needle"],
            vec!["grep", "-n", "needle", "a.md"],
            vec!["egrep", "x"],
            vec!["fgrep", "x"],
            vec!["tree", "-L", "2"],
            vec!["less", "a.md"],
            vec!["more", "a.md"],
            vec!["jq", ".x", "a.json"],
            vec!["xxd", "a.md"],
            vec!["od", "-c", "a.md"],
            vec!["hexdump", "a.md"],
            vec!["base64", "-d", "a.txt"],
            vec!["find", ".", "-name", "*.md"],
            vec!["sed", "s/a/b/", "a.md"],
            vec!["git", "status"],
            vec!["git", "diff", "HEAD"],
            vec!["git", "log", "--oneline"],
            vec!["git", "show", "HEAD"],
            vec!["git", "branch", "-a"],
            vec!["git", "tag", "-l"],
            vec!["git", "ls-files"],
            vec!["git", "rev-parse", "HEAD"],
            vec!["git", "blame", "a.md"],
            vec!["git", "describe", "--tags"],
            vec!["git", "shortlog", "-sn"],
            vec!["git", "stash", "list"],
            vec!["git", "remote", "-v"],
            vec!["git", "--version"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::ReadOnly, "{argv:?}");
        }
    }

    #[test]
    fn conservative_downgrade_falls_to_write() {
        for items in [
            // 解释器 eval 形态
            vec!["python3", "-c", "print(1)"],
            vec!["python", "script.py"],
            vec!["node", "-e", "1"],
            vec!["ruby", "-e", "1"],
            vec!["perl", "-e", "1"],
            // 参数含 shell 元字符（argv 直传下是字面参数，仍保守按写）
            vec!["echo", "a; b"],
            vec!["cat", "a.md", "&&", "rm", "b"],
            vec!["ls", "|", "wc"],
            vec!["tee", "a.md", ">", "/dev/null"],
            // 已知写动词
            vec!["cp", "a.md", "b.md"],
            vec!["mv", "a.md", "b.md"],
            vec!["mkdir", "notes"],
            vec!["touch", "a.md"],
            vec!["cargo", "build"],
            vec!["git", "push"],
            vec!["git", "add", "."],
            vec!["git", "checkout", "master"],
            vec!["git", "branch", "new-branch"],
            vec!["git", "tag", "v1"],
            vec!["git", "stash", "push"],
            vec!["git", "remote"],
            vec!["sed", "-i", "s/a/b/", "a.md"],
            vec!["sed", "-i.bak", "s/a/b/", "a.md"],
            vec!["find", ".", "-name", "x", "-delete"],
            // 注意：`find . -exec rm {} ;` 自 M413 起归危险（被包装命令递归分类）——
            // 用例在 wrapper_recursion_classifies_wrapped_command，不再属于本条。
            // 未知命令（保守默认）
            vec!["definitely-not-a-real-cmd-xyz"],
            vec!["awk", "{print}"],
            vec![],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Write, "{argv:?}");
        }
    }

    #[test]
    fn dangerous_blacklist_hits_all_wrapper_forms() {
        for items in [
            vec!["rm", "-rf", "/"],
            vec!["rm", "notes/a.md"],
            vec!["/bin/rm", "-rf", "x"],
            vec!["bash", "-c", "rm -rf /"],
            // 解包形态但脚本不满足安全集（变量 / 非白名单重定向 / 非只读子命令）——失败即危险。
            // 解包成功且全只读的形态不在此表（见 unpack_* 用例）。
            vec!["sh", "-c", "echo $HOME"],
            vec!["bash", "script.sh"],
            vec!["bash", "-x", "-c", "ls"],
            vec!["zsh", "-lc", "rm -rf /tmp/x"],
            vec!["zsh"],
            vec!["dash"],
            vec!["fish"],
            vec!["csh"],
            vec!["ksh"],
            vec!["cmd"],
            vec!["powershell"],
            vec!["pwsh"],
            vec!["osascript", "-e", "1"],
            vec!["eval", "x"],
            vec!["exec", "x"],
            vec!["shutdown", "-h", "now"],
            vec!["reboot"],
            vec!["halt"],
            vec!["poweroff"],
            vec!["mkfs"],
            vec!["mkfs.ext4", "/dev/disk2"],
            vec!["fdisk", "-l"],
            vec!["parted", "-l"],
            vec!["diskutil", "eraseDisk"],
            vec!["diskutil", "partitionDisk"],
            vec!["dd", "if=/dev/zero", "of=/tmp/x"],
            vec!["git", "reset", "--hard"],
            vec!["git", "clean", "-fd"],
            // 交集侧赢：白名单形态 + 危险参数（"BASH" 在大小写不敏感文件系统上解析到 bash）
            vec!["BASH", "-c", "x"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{argv:?}");
        }
        // `git reset`（非 --hard）/ `git clean` 的区分：前者不是「危险」成员。
        let soft_reset = argv(&["git", "reset", "--soft", "HEAD~1"]);
        assert_eq!(classify_cli(&soft_reset), CliClass::Write);
        // diskutil 的非破坏形态落「未知 ⇒ 写」（不在「危险」成员表）。
        let diskutil_list = argv(&["diskutil", "list"]);
        assert_eq!(classify_cli(&diskutil_list), CliClass::Write);
    }

    /// 反向验证（REVIEW.md 「断言等价于子串」条）：把一条白名单形态的期望改坏，分类结果必须不同——
    /// 确认断言有区分度（`git branch` 列表形态 vs 写形态、`sed` 有无 -i）。
    #[test]
    fn classification_assertions_have_discrimination() {
        assert_ne!(
            classify_cli(&argv(&["git", "branch", "-a"])),
            CliClass::Write,
            "列表形态必须与写形态可分"
        );
        assert_eq!(
            classify_cli(&argv(&["git", "branch", "-D", "x"])),
            CliClass::Write
        );
        assert_ne!(
            classify_cli(&argv(&["sed", "s/a/b/", "a.md"])),
            classify_cli(&argv(&["sed", "-i", "s/a/b/", "a.md"]))
        );
        assert_ne!(
            classify_cli(&argv(&["find", ".", "-name", "x"])),
            classify_cli(&argv(&["find", ".", "-name", "x", "-delete"]))
        );
        // change readonly-allowlist-tightening-oct23 design §6.2 的拒判反向验证：每条拒判
        // 配一条只差一个 token 的正例，确认断言真的在判形态而不是判命令名。
        for (positive, negative) in [
            (
                vec!["base64", "-d", "a.txt"],
                vec!["base64", "-o", "/tmp/out.b64", "a.txt"],
            ),
            (vec!["xxd", "a.bin"], vec!["xxd", "a.bin", "/tmp/out.hex"]),
            (vec!["file", "a.md"], vec!["file", "-C", "-m", "magic"]),
            (
                vec!["tree", "-L", "2", "."],
                vec!["tree", "-o", "/tmp/x", "."],
            ),
            (vec!["less", "a.md"], vec!["less", "-o", "/tmp/log", "a.md"]),
            (
                vec!["find", ".", "-name", "*.md"],
                vec!["find", ".", "-name", "*.md", "-fprint", "/tmp/x"],
            ),
            (
                vec!["sed", "s/a/b/", "a.md"],
                vec!["sed", "w /tmp/x", "a.md"],
            ),
            (
                vec!["rg", "needle", "."],
                vec!["rg", "--pre", "/tmp/x", "needle", "."],
            ),
            (
                vec!["git", "status"],
                vec!["git", "-C", "/tmp/other", "status"],
            ),
            (vec!["git", "log"], vec!["git", "log", "--output=/tmp/x"]),
        ] {
            let positive = argv(&positive);
            let negative = argv(&negative);
            assert_eq!(classify_cli(&positive), CliClass::ReadOnly, "{positive:?}");
            assert_ne!(
                classify_cli(&negative),
                CliClass::ReadOnly,
                "拒判必须有区分度：{negative:?}"
            );
        }
    }

    // -----------------------------------------------------------------------
    // 只读白名单的能力断言（change readonly-allowlist-tightening-oct23）
    // -----------------------------------------------------------------------

    /// 每个白名单成员的写形态 → 写（design §2.2 逐成员，含 `--flag=value`、短旗标簇与
    /// 位置参数计数形态）。每条都在对应正例里有一条只差一个 token 的只读对照。
    #[test]
    fn whitelist_write_forms_downgrade_to_write() {
        for items in [
            // base64：`-o` / `--output`（实测写出文件；`-o -` 也保守拒判）。
            vec!["base64", "-i", "a.txt", "-o", "/tmp/out.b64"],
            vec!["base64", "-o", "/tmp/out.b64", "a.txt"],
            vec!["base64", "--output", "/tmp/out.b64", "a.txt"],
            vec!["base64", "--output=/tmp/out.b64", "a.txt"],
            vec!["base64", "-do", "/tmp/out.b64", "a.txt"],
            // xxd：第二个位置参数是输出文件（普通 dump 与 `-r` 同形）。
            vec!["xxd", "in.bin", "out.hex"],
            vec!["xxd", "-ps", "in.bin", "out.hex"],
            vec!["xxd", "-r", "in.hex", "out.bin"],
            vec!["xxd", "-", "out.hex"],
            vec!["xxd", "-c", "16", "in.bin", "out.hex"],
            vec!["xxd", "-c16", "in.bin", "out.hex"],
            // file：`-C` 编译 magic 并写 `magic.mgc`。
            vec!["file", "-C", "-m", "magic"],
            vec!["file", "--compile", "-m", "magic"],
            vec!["file", "-bC", "-m", "magic"],
            // tree：`-o` 写输出、`-R` 每层写 `00Tree.html`。
            vec!["tree", "-o", "out.txt", "."],
            vec!["tree", "-R", "."],
            vec!["tree", "-aR", "."],
            // less：`-o` / `-O` / `--log-file`（防御性，当前 spawn 不可达）。
            vec!["less", "-o", "log", "a.md"],
            vec!["less", "-O", "log", "a.md"],
            vec!["less", "--log-file", "log", "a.md"],
            vec!["less", "--log-file=log", "a.md"],
            // find：GNU 的四个写原语。
            vec!["find", ".", "-name", "*.md", "-fprint", "/tmp/list.txt"],
            vec!["find", ".", "-fprint0", "/tmp/list.txt"],
            vec!["find", ".", "-fprintf", "/tmp/list.txt", "%p\n"],
            vec!["find", ".", "-fls", "/tmp/list.txt"],
            // exec 递归路径与普通路径必须同判（REVIEW.md「同一语义两处真源」条）。
            vec![
                "find",
                ".",
                "-exec",
                "ls",
                "{}",
                ";",
                "-fprint0",
                "/tmp/list.txt",
            ],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Write, "{argv:?}");
        }
    }

    /// 写形态的**对照正例**：只差一个 token / 一个字符，仍须只读（design §6.2 反向验证）。
    #[test]
    fn whitelist_non_write_forms_stay_read_only() {
        for items in [
            vec!["base64", "-d", "a.txt"],
            vec!["base64", "-i", "a.txt"],
            vec!["xxd", "a.bin"],
            vec!["xxd", "-ps", "a.bin"],
            vec!["xxd", "-c", "16", "a.bin"],
            vec!["xxd", "-c16", "a.bin"],
            vec!["xxd", "-l", "16", "a.bin"],
            vec!["xxd", "-s", "0", "a.bin"],
            vec!["xxd", "-o", "16", "a.bin"],
            vec!["file", "a.md"],
            vec!["file", "-m", "magic", "a.md"],
            vec!["tree", "-L", "2", "."],
            vec!["less", "a.md"],
            vec!["find", ".", "-name", "*.md"],
            vec!["rg", "needle", "."],
            // `--pretty` 以 `--pre` 起首——前缀匹配会把只读查询误判危险，必须按完整 flag 判。
            vec!["rg", "--pretty", "needle", "."],
            // `--no-search-zip` 是 `--search-zip` 的否定形态：关掉解压，不执行任何程序。
            vec!["rg", "--no-search-zip", "needle", "."],
            // `-ez` 的 `z` 是 `-e` 的粘连值（pattern 为 `z`），不是 `--search-zip` 的短旗标。
            vec!["rg", "-ez", "needle", "."],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::ReadOnly, "{argv:?}");
        }
    }

    /// xxd 的位置参数计数专项（design §2.2 的取值旗标口径，tasks 1.9 点名项）：
    /// `-ps` 是原子簇、不吞值；`-c` / `-s` 等取值旗标吞一个值（分写与粘连两形态）。
    #[test]
    fn xxd_positional_counting() {
        assert_eq!(
            classify_cli(&argv(&["xxd", "-ps", "in.bin", "out.hex"])),
            CliClass::Write,
            "原子簇 + 两个位置参数必须命中写形态"
        );
        assert_eq!(
            classify_cli(&argv(&["xxd", "-ps", "in.bin"])),
            CliClass::ReadOnly
        );
        assert_eq!(
            classify_cli(&argv(&["xxd", "-c16", "in.bin"])),
            CliClass::ReadOnly
        );
        assert_eq!(
            classify_cli(&argv(&["xxd", "-c", "16", "in.bin"])),
            CliClass::ReadOnly
        );
        // 反向：位置参数计数被改坏（少一个 token）时结论必须翻转。
        let mut fewer = argv(&["xxd", "-ps", "in.bin", "out.hex"]);
        fewer.pop();
        assert_eq!(classify_cli(&fewer), CliClass::ReadOnly);
        assert_eq!(
            xxd_positionals(&argv(&["-ps", "in.bin", "out.hex"])),
            vec!["in.bin", "out.hex"]
        );
    }

    /// 执行形态 → 危险（design §2.1 / §2.3）：rg 的 `--pre` 系 / `-z`·`--search-zip` 与
    /// sed 脚本的 `e` / `s///e`。
    #[test]
    fn exec_forms_are_dangerous() {
        for items in [
            vec!["rg", "--pre", "/tmp/pre.sh", "needle", "."],
            vec!["rg", "--pre=/tmp/pre.sh", "needle", "."],
            vec!["rg", "--pre-glob", "*.md", "needle", "."],
            vec!["rg", "--hostname-bin", "/tmp/bin", "needle", "."],
            vec!["rg", "--hostname-bin=/tmp/bin", "needle", "."],
            // `-z` / `--search-zip` 调起外部解压程序（gzip -d 等）。
            vec!["rg", "-z", "needle", "a.txt.gz"],
            vec!["rg", "--search-zip", "needle", "a.txt.gz"],
            // 短旗标簇里的 `-z`（实测 ripgrep 15.2 接受 `-zH` / `-zn` 捆绑）。
            vec!["rg", "-zH", "needle", "a.txt.gz"],
            vec!["rg", "-nz", "needle", "a.txt.gz"],
            vec!["sed", "-n", "e ls", "a.md"],
            vec!["sed", "s/a/b/e", "a.md"],
            vec!["sed", "1e date", "a.md"],
            vec!["sed", "/x/!e date", "a.md"],
            vec!["sed", "-e", "s/a/b/", "-e", "e date", "a.md"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{argv:?}");
        }
    }

    /// sed 保守脚本扫描（design §2.3）：写命令 / 脚本文件 / 就地簇 / 解析失败。
    #[test]
    fn sed_script_scanner_cases() {
        for items in [
            // 脚本里的写命令。
            vec!["sed", "-n", "w out.txt", "a.md"],
            vec!["sed", "-n", "W out.txt", "a.md"],
            vec!["sed", "s/a/b/w out.txt", "a.md"],
            vec!["sed", "1w out.txt", "a.md"],
            vec!["sed", "$w out.txt", "a.md"],
            // 脚本文件：脚本体在分类期不可见（四种形态）。
            vec!["sed", "-f", "script.sed", "a.md"],
            vec!["sed", "-fscript.sed", "a.md"],
            vec!["sed", "--file", "script.sed", "a.md"],
            vec!["sed", "--file=script.sed", "a.md"],
            vec!["sed", "-nf", "script.sed", "a.md"],
            // 就地写的短旗标簇（GNU `-ni` / `-Ei` 绕过与 `-i.bak` 后缀）。
            vec!["sed", "-ni", "s/a/b/", "a.md"],
            vec!["sed", "-Ei", "s/a/b/", "a.md"],
            vec!["sed", "-i.bak", "s/a/b/", "a.md"],
            vec!["sed", "--in-place=.bak", "s/a/b/", "a.md"],
            vec!["sed", "--in-place", "s/a/b/", "a.md"],
            // `-l` 取值不能被当成脚本源（否则真脚本 `w /tmp/x` 漏扫）。
            vec!["sed", "-l", "100", "w /tmp/x", "a.md"],
            // 解析失败 → 写（不是危险：无法证明它会执行程序）。
            vec!["sed", "s/a/b", "a.md"],
            vec!["sed", "/unclosed", "a.md"],
            vec!["sed", "o", "a.md"],
            vec!["sed", "s/a/b/unknown-flag", "a.md"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Write, "{argv:?}");
        }
        // 对照正例：地址 / 正则里的同名次字母不算命令。
        for items in [
            vec!["sed", "s/a/b/", "a.md"],
            vec!["sed", "/w/ p", "a.md"],
            vec!["sed", "s/e/x/", "a.md"],
            vec!["sed", "y/ab/cd/", "a.md"],
            vec!["sed", "2d", "a.md"],
            vec!["sed", "1,5d", "a.md"],
            vec!["sed", "/a\\/b/p", "a.md"],
            vec!["sed", "\\,foo,p", "a.md"],
            vec!["sed", "1!d", "a.md"],
            vec!["sed", "a text", "a.md"],
            // 多行脚本（换行是分隔符，不触发 shell 元字符层）。
            vec!["sed", "s/a/b/g\np", "a.md"],
            vec!["sed", "-e", "s/a/b/", "-e", "p", "a.md"],
            vec!["sed", "--expression=s/a/b/", "a.md"],
            vec!["sed", "-ne", "s/a/b/", "a.md"],
            vec!["sed", "-l", "100", "s/a/b/", "a.md"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::ReadOnly, "{argv:?}");
        }
        // 扫描器专项：含 `;` 的多命令脚本在 argv 层会先落 shell 元字符的写分类，
        // 扫描结论只能直接对它断言（design §6.6）。
        for (script, expected) in [
            ("s/a/b/g;p", CliClass::ReadOnly),
            ("{p;}", CliClass::ReadOnly),
            ("/w/ p; s/e/x/", CliClass::ReadOnly),
            ("s/a/b/; w out", CliClass::Write),
            ("w out; p", CliClass::Write),
            ("s/a/b/g\ne date", CliClass::Dangerous),
            ("e ls", CliClass::Dangerous),
            ("1e date", CliClass::Dangerous),
            // 反向验证：删掉一个字符后结论必须翻转（区分度）。
            ("s/a/b", CliClass::Write),
        ] {
            assert_eq!(scan_sed_script(script), expected, "{script:?}");
        }
    }

    /// git（Q1 2026-10-24 裁决）：常用只读子命令族保持只读、三档免闸；全局 flag 白名单，
    /// 表外归写；只读子命令的 `--output` 归写。
    #[test]
    fn git_read_only_family_and_global_flag_whitelist() {
        for items in [
            vec!["git", "status"],
            vec!["git", "diff"],
            vec!["git", "log", "-1"],
            vec!["git", "show", "HEAD"],
            vec!["git", "blame", "a.md"],
            vec!["git", "rev-parse", "HEAD"],
            vec!["git", "ls-files"],
            vec!["git", "describe", "--tags"],
            vec!["git", "shortlog", "-sn"],
            vec!["git", "stash", "list"],
            vec!["git", "branch", "-a"],
            vec!["git", "tag", "-l"],
            vec!["git", "remote", "-v"],
            vec!["git", "--version"],
            // 白名单全局 flag：不改变只读结论。
            vec!["git", "--no-pager", "status"],
            vec!["git", "-P", "rev-parse", "HEAD"],
            vec!["git", "--no-optional-locks", "status"],
            vec!["git", "--no-replace-objects", "log", "-1"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::ReadOnly, "{argv:?}");
        }
        for items in [
            // 表外全局 flag：配置注入或指向 vault 之外的仓库。
            vec!["git", "-C", "/tmp/other", "status"],
            vec!["git", "--git-dir=/tmp/x/.git", "diff"],
            vec!["git", "--git-dir", "/tmp/x/.git", "diff"],
            vec!["git", "--work-tree=/tmp/x", "status"],
            vec!["git", "-c", "diff.external=/tmp/x", "diff"],
            vec!["git", "-cdiff.external=/tmp/x", "diff"],
            vec!["git", "--config-env=diff.external=ENV", "diff"],
            vec!["git", "--exec-path=/tmp/x", "status"],
            vec!["git", "--bare", "status"],
            vec!["git", "--namespace=foo", "log"],
            // `-p` / `--paginate` 刻意不在白名单：分页器是 `core.pager` 指定的程序。
            vec!["git", "-p", "status"],
            vec!["git"],
            // 只读子命令的 argv 级写形态。
            vec!["git", "log", "--output=/tmp/x"],
            vec!["git", "log", "--output", "/tmp/x"],
            vec!["git", "diff", "--output=/tmp/v"],
            vec!["git", "show", "--output=/tmp/x", "HEAD"],
            vec!["git", "shortlog", "--output=/tmp/x", "-sn"],
            vec!["git", "blame", "--output=/tmp/x", "a.md"],
            // `--` 之后的同名参数（pathspec）也保守判写（design §2.4）。
            vec!["git", "log", "--", "--output"],
            // 写子命令仍按写分类。
            vec!["git", "commit", "-m", "x"],
            vec!["git", "push"],
            vec!["git", "add", "."],
            vec!["git", "checkout", "master"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Write, "{argv:?}");
        }
    }

    /// 「危险」成员的子命令识别必须穿透全局 flag：`git -C /tmp/x clean -fd` 不能因为一个全局 flag 就
    /// 从「危险」降成「写」。
    #[test]
    fn git_dangerous_hits_survive_global_flags() {
        for items in [
            vec!["git", "-C", "/tmp/x", "clean", "-fd"],
            vec!["git", "--git-dir=/tmp/x/.git", "clean", "-fd"],
            vec!["git", "-c", "x=y", "reset", "--hard"],
            vec!["git", "-P", "clean", "-n"],
            vec!["git", "reset", "--hard"],
            vec!["git", "clean", "-fd"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{argv:?}");
        }
    }

    /// 包装器继承（design §6.5）：sudo / xargs / 受限解包复用同一个 `classify_cli`，
    /// 被包装命令的写 / 执行形态自动继承。
    #[test]
    fn wrapper_recursion_inherits_new_forms() {
        for items in [
            vec!["sudo", "base64", "-o", "/tmp/x", "a.txt"],
            vec!["sudo", "sed", "-n", "w /tmp/x", "a.md"],
            vec!["xargs", "xxd", "in.bin", "out.hex"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Write, "{argv:?}");
        }
        for items in [
            vec!["xargs", "rg", "--pre", "/tmp/x", "needle"],
            vec!["bash", "-lc", "rg --pre /tmp/x needle ."],
            // `-z` 与只读子命令组合：整条仍须危险（不是写，更不是只读）。
            vec!["bash", "-lc", "rg -z needle a.txt.gz"],
            vec!["xargs", "rg", "--search-zip", "needle"],
            vec!["sudo", "sed", "s/a/b/e", "a.md"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{argv:?}");
        }
        // 对照正例：包装器内的只读成员不得误伤。
        assert_eq!(
            classify_cli(&argv(&["sudo", "base64", "-d", "a.txt"])),
            CliClass::ReadOnly
        );
        assert_eq!(
            classify_cli(&argv(&["bash", "-lc", "rg --no-search-zip needle ."])),
            CliClass::ReadOnly,
            "否定形态没有执行面，解包仍应放行"
        );
    }

    // -----------------------------------------------------------------------
    // 重定向（design §4）
    // -----------------------------------------------------------------------

    #[test]
    fn write_target_extraction_per_command_family() {
        assert_eq!(
            write_targets(&argv(&["cp", "a.md", "notes/b.md"])),
            vec!["a.md", "notes/b.md"]
        );
        assert_eq!(
            write_targets(&argv(&["mv", "-f", "a.md", "notes/b.md"])),
            vec!["a.md", "notes/b.md"]
        );
        assert_eq!(
            write_targets(&argv(&["ln", "a.md", "b.md"])),
            vec!["a.md", "b.md"]
        );
        assert_eq!(
            write_targets(&argv(&["sed", "s/a/b/", "x.md"])),
            Vec::<String>::new()
        );
        assert_eq!(
            write_targets(&argv(&["sed", "-i", "s/a/b/", "x.md"])),
            vec!["x.md"]
        );
        assert_eq!(write_targets(&argv(&["tee", "a.md"])), vec!["a.md"]);
        assert_eq!(write_targets(&argv(&["touch", "a.md"])), vec!["a.md"]);
        assert_eq!(
            write_targets(&argv(&["mkdir", "-p", "notes/x"])),
            vec!["notes/x"]
        );
        assert_eq!(
            write_targets(&argv(&["dd", "if=/dev/zero", "of=notes/a.bin"])),
            vec!["notes/a.bin"]
        );
        assert_eq!(
            write_targets(&argv(&["curl", "-o", "notes/a.md", "https://x"])),
            vec!["notes/a.md"]
        );
        assert_eq!(
            write_targets(&argv(&["curl", "--output=notes/a.md", "https://x"])),
            vec!["notes/a.md"]
        );
        assert_eq!(
            write_targets(&argv(&["wget", "-O", "notes/a.md", "https://x"])),
            vec!["notes/a.md"]
        );
        assert_eq!(
            write_targets(&argv(&["echo", "hi", ">", "notes/a.md"])),
            vec!["notes/a.md"]
        );
        assert_eq!(
            write_targets(&argv(&["echo", "hi", ">>notes/a.md"])),
            vec!["notes/a.md"]
        );
    }

    /// 新增写形态的目标提取（change readonly-allowlist-tightening-oct23 design §5）：
    /// vault 内写仍走重定向，而不是掉成普通写。
    #[test]
    fn write_target_extraction_for_new_forms() {
        assert_eq!(
            write_targets(&argv(&["base64", "-o", "notes/a.b64", "a.txt"])),
            vec!["notes/a.b64"]
        );
        assert_eq!(
            write_targets(&argv(&["base64", "--output=notes/a.b64", "a.txt"])),
            vec!["notes/a.b64"]
        );
        assert_eq!(
            write_targets(&argv(&["tree", "-o", "notes/tree.txt", "."])),
            vec!["notes/tree.txt"]
        );
        assert_eq!(
            write_targets(&argv(&["xxd", "in.bin", "notes/out.hex"])),
            vec!["notes/out.hex"]
        );
        assert_eq!(
            write_targets(&argv(&["xxd", "-r", "in.hex", "notes/out.bin"])),
            vec!["notes/out.bin"]
        );
        assert_eq!(
            write_targets(&argv(&["find", ".", "-fprint", "notes/list.txt"])),
            vec!["notes/list.txt"]
        );
        assert_eq!(
            write_targets(&argv(&["find", ".", "-fprintf", "notes/list.txt", "%p\\n"])),
            vec!["notes/list.txt"]
        );
        assert_eq!(
            write_targets(&argv(&["find", ".", "-fls", "notes/list.txt"])),
            vec!["notes/list.txt"]
        );
        assert_eq!(
            write_targets(&argv(&["git", "log", "--output=notes/out.txt"])),
            vec!["notes/out.txt"]
        );
        assert_eq!(
            write_targets(&argv(&["git", "diff", "--output", "notes/out.txt"])),
            vec!["notes/out.txt"]
        );
        // 就地写的短旗标簇与 `-e` 形态（旧读法在 `-e` 下会漏掉输入文件）。
        assert_eq!(
            write_targets(&argv(&["sed", "-ni", "s/a/b/", "notes/a.md"])),
            vec!["notes/a.md"]
        );
        assert_eq!(
            write_targets(&argv(&["sed", "-i", "-e", "s/a/b/", "notes/a.md"])),
            vec!["notes/a.md"]
        );
        // 反向：不含写形态时没有目标（不掉进重定向）。
        for items in [
            vec!["base64", "-d", "a.txt"],
            vec!["xxd", "in.bin"],
            vec!["tree", "-R", "."],
            vec!["find", ".", "-name", "*.md"],
            vec!["git", "commit", "--output=x"],
        ] {
            assert!(
                write_targets(&argv(&items)).is_empty(),
                "{items:?} 不应有写目标"
            );
        }
    }

    #[test]
    fn redirect_fires_for_vault_targets_only() {
        let root = fixture_root("redirect");
        let p = ();
        // 既有 vault 内文件 + 写形态 ⇒ 重定向（vault_write 档，写命令本来会 ask）。
        let cli = argv(&["mv", "notes/a.md", "notes/b.md"]);
        let decision = decide(
            &p,
            "cli_run",
            "mv notes/a.md notes/b.md",
            &judge(&root, Some(cli.clone())),
        );
        match decision {
            Decision::Redirect(redirect) => {
                assert_eq!(redirect.targets, vec!["notes/a.md", "notes/b.md"]);
                assert_eq!(redirect.suggested_tool, Some("vault_move"));
            }
            other => panic!("应重定向，得到 {other:?}"),
        }
        // vault 外目标（绝对路径）⇒ 不重定向，落正常写分类；写边界由沙箱管、不命中必审规则 ⇒ 直接执行。
        let cli = argv(&["tee", "/tmp/lumir-outside.md"]);
        assert_eq!(
            decide(
                &p,
                "cli_run",
                "tee /tmp/lumir-outside.md",
                &judge(&root, Some(cli.clone()))
            ),
            Decision::Allow
        );
        // 相对路径、vault 内不存在、父目录也不存在 ⇒ **仍重定向**（change
        // add-harness-vault-workspace-list）：`cli_run` 的 cwd 就是 vault，根目录下的相对路径
        // 与 vault 内路径是同一件事，不再靠「父目录是否存在」猜归属。根下新文件 ⇒ `vault_create`。
        let cli = argv(&["touch", "build.sh"]);
        match decide(
            &p,
            "cli_run",
            "touch build.sh",
            &judge(&root, Some(cli.clone())),
        ) {
            Decision::Redirect(redirect) => {
                assert_eq!(redirect.targets, vec!["build.sh"]);
                assert_eq!(redirect.suggested_tool, Some("vault_create"));
            }
            other => panic!("根目录相对新文件应重定向，得到 {other:?}"),
        }
        // 相对路径指向 vault 内已存在目录下的新文件 ⇒ 重定向。
        let cli = argv(&["touch", "notes/new.md"]);
        match decide(
            &p,
            "cli_run",
            "touch notes/new.md",
            &judge(&root, Some(cli.clone())),
        ) {
            Decision::Redirect(redirect) => {
                assert_eq!(redirect.targets, vec!["notes/new.md"]);
                assert_eq!(redirect.suggested_tool, Some("vault_create"));
            }
            other => panic!("应重定向，得到 {other:?}"),
        }
        // `..` 逃逸的**目标**不进载荷，但同一 argv 里的 vault 内**源**照旧触发重定向
        // （design §4.1：cp/mv/ln 的源与目标都提取——源在 vault 内同样是 vault 资产）。
        let cli = argv(&["cp", "notes/a.md", "../escape.md"]);
        match decide(
            &p,
            "cli_run",
            "cp notes/a.md ../escape.md",
            &judge(&root, Some(cli.clone())),
        ) {
            Decision::Redirect(redirect) => {
                assert_eq!(redirect.targets, vec!["notes/a.md"], "逃逸目标被丢弃");
            }
            other => panic!("源在 vault 内 ⇒ 应重定向，得到 {other:?}"),
        }
        // 整条 argv 的写目标都不在 vault 内（`..` 逃逸）⇒ 不重定向，落正常写分类（沙箱管写边界 ⇒ 直接执行）。
        let cli = argv(&["tee", "../escape.md"]);
        assert_eq!(
            decide(
                &p,
                "cli_run",
                "tee ../escape.md",
                &judge(&root, Some(cli.clone()))
            ),
            Decision::Allow
        );
        // 危险命令不进重定向：`rm` 命中默认必审清单 ⇒ review 档交审查模型。
        let cli = argv(&["rm", "notes/a.md"]);
        assert!(matches!(
            decide(
                &p,
                "cli_run",
                "rm notes/a.md",
                &judge(&root, Some(cli.clone()))
            ),
            Decision::Review(_)
        ));
        std::fs::remove_dir_all(&root).ok();
    }

    /// 相对写目标的归属判定（change add-harness-vault-workspace-list design §4）：词法规则无条件
    /// 成立（相对且不含 `..` ⇒ vault 内，含根下新文件），symlink 否决只做安全收口。
    #[test]
    fn vault_relative_uses_lexical_rule_with_symlink_veto() {
        let root = fixture_root("vault-relative");
        // 相对：不存在也算 vault 内（根下新文件是旧实现漏掉的那一格）。
        assert_eq!(vault_relative(&root, "a.md"), Some("a.md".to_string()));
        assert_eq!(
            vault_relative(&root, "notes/new.md"),
            Some("notes/new.md".to_string())
        );
        assert_eq!(
            vault_relative(&root, "notes/a.md"),
            Some("notes/a.md".to_string())
        );
        // `..` 逃逸与根外绝对路径：不重定向。
        assert_eq!(vault_relative(&root, "../escape.md"), None);
        assert_eq!(vault_relative(&root, "notes/../../escape.md"), None);
        assert_eq!(vault_relative(&root, "/etc/hosts"), None);
        // 根自身 / 空路径：不是写目标。
        assert_eq!(vault_relative(&root, "."), None);
        assert_eq!(vault_relative(&root, "  "), None);
        // 根内绝对路径（含尚不存在的尾段）⇒ 相对载荷。
        let absolute = root.join("notes/a.md");
        assert_eq!(
            vault_relative(&root, &absolute.display().to_string()),
            Some("notes/a.md".to_string())
        );
        let absolute_new = root.join("newdir/x.md");
        assert_eq!(
            vault_relative(&root, &absolute_new.display().to_string()),
            Some("newdir/x.md".to_string())
        );
        // symlink 否决：目标自身指向根外、以及路径上的祖先指向根外，都不重定向。
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/etc/hosts", root.join("outside-link.md")).unwrap();
            assert_eq!(vault_relative(&root, "outside-link.md"), None);
            std::os::unix::fs::symlink("/tmp", root.join("outside-dir")).unwrap();
            assert_eq!(vault_relative(&root, "outside-dir/new.md"), None);
            // 指向**根内**的符号链接不算逃逸：归属仍成立。
            std::os::unix::fs::symlink(root.join("notes"), root.join("inner-dir")).unwrap();
            assert_eq!(
                vault_relative(&root, "inner-dir/new.md"),
                Some("inner-dir/new.md".to_string())
            );
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// 新增写形态的重定向（change readonly-allowlist-tightening-oct23 §5）：vault 内目标仍按
    /// 既有「写目标在 vault 内改道」条款处理，绝不掉成普通写；vault 外 / 无可提取目标落普通写。
    #[test]
    fn redirect_covers_new_write_forms() {
        let root = fixture_root("redirect-new-forms");
        let p = ();
        // (argv, 期望 targets, 期望 suggested_tool)。
        let cases: Vec<(Vec<&str>, Vec<&str>, Option<&str>)> = vec![
            (
                vec!["base64", "-o", "notes/new.b64", "a.txt"],
                vec!["notes/new.b64"],
                Some("vault_create"),
            ),
            (
                vec!["base64", "--output=notes/a.md", "a.txt"],
                vec!["notes/a.md"],
                Some("vault_patch"),
            ),
            (
                vec!["tree", "-o", "notes/tree.txt", "."],
                vec!["notes/tree.txt"],
                Some("vault_create"),
            ),
            (
                vec!["xxd", "in.bin", "notes/out.hex"],
                vec!["notes/out.hex"],
                Some("vault_create"),
            ),
            (
                vec!["xxd", "-r", "in.hex", "notes/a.md"],
                vec!["notes/a.md"],
                Some("vault_patch"),
            ),
            (
                vec!["find", ".", "-name", "*.md", "-fprint", "notes/list.txt"],
                vec!["notes/list.txt"],
                Some("vault_create"),
            ),
            (
                vec!["git", "log", "--output=notes/out.txt"],
                vec!["notes/out.txt"],
                Some("vault_create"),
            ),
            (
                vec!["git", "diff", "--output", "notes/a.md"],
                vec!["notes/a.md"],
                Some("vault_patch"),
            ),
            (
                vec!["sed", "-ni", "s/a/b/", "notes/a.md"],
                vec!["notes/a.md"],
                Some("vault_patch"),
            ),
        ];
        for (items, expected_targets, expected_tool) in cases {
            let cli = argv(&items);
            match decide(&p, "cli_run", "x", &judge(&root, Some(cli))) {
                Decision::Redirect(redirect) => {
                    assert_eq!(redirect.targets, expected_targets, "{items:?}");
                    assert_eq!(redirect.suggested_tool, expected_tool, "{items:?}");
                }
                other => panic!("{items:?} 应重定向，得到 {other:?}"),
            }
        }
        // vault 外目标 ⇒ 不重定向，落正常写分类（写边界由沙箱管，不命中必审规则 ⇒ 直接执行）。
        for items in [
            vec!["base64", "-o", "/tmp/lumir-outside.b64", "a.txt"],
            vec!["xxd", "in.bin", "/tmp/lumir-outside.hex"],
            vec!["git", "log", "--output=/tmp/lumir-outside.txt"],
            // tree -R 无可提取目标（每层固定名 00Tree.html）⇒ 普通写。
            vec!["tree", "-R", "."],
            // file -C 写到 cwd 的固定名 magic.mgc ⇒ 普通写。
            vec!["file", "-C", "-m", "magic"],
        ] {
            let cli = argv(&items);
            assert_eq!(
                decide(&p, "cli_run", "x", &judge(&root, Some(cli))),
                Decision::Allow,
                "{items:?}"
            );
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// 载荷与说明逐字节钉死（含固定标记）；并做一次反向验证——改一个字符断言必红
    /// （REVIEW.md 「断言等价于子串」条：先造一个必须 FAIL 的输入）。
    #[test]
    fn redirect_payload_and_message_are_byte_exact() {
        let redirect = Redirect {
            targets: vec!["notes/a.md".to_string()],
            suggested_tool: Some("vault_move"),
        };
        assert_eq!(
            redirect.payload(),
            r#"{"reason":"write_target_in_vault","targets":["notes/a.md"],"suggested_tool":"vault_move"}"#
        );
        // 给不出建议工具时缺省该键（design §4.2）。
        let no_hint = Redirect {
            targets: vec!["notes/a.md".to_string()],
            suggested_tool: None,
        };
        assert_eq!(
            no_hint.payload(),
            r#"{"reason":"write_target_in_vault","targets":["notes/a.md"]}"#
        );
        // JSON 转义：目标串里的引号必须转义，不许拼出坏 JSON。
        let escaped = Redirect {
            targets: vec!["no\"tes/a.md".to_string()],
            suggested_tool: None,
        };
        assert_eq!(
            escaped.payload(),
            r#"{"reason":"write_target_in_vault","targets":["no\"tes/a.md"]}"#
        );
        let message = redirect.message();
        assert!(message.contains(REDIRECT_MARKER_OPEN), "{message}");
        assert!(message.contains(REDIRECT_MARKER_CLOSE), "{message}");
        assert!(
            message.contains("写目标在 vault 内（notes/a.md）"),
            "{message}"
        );
        assert!(message.contains("建议改用 vault_move"), "{message}");
        assert!(message.contains(&redirect.payload()), "{message}");
        assert_eq!(REDIRECT_ERROR_CODE, "cli_redirected_to_vault_tool");

        // 反向验证：把期望的标记串改一个字符，比对必须失败。
        let mutated = message.replace(REDIRECT_MARKER_OPEN, "<<<LUMIR_REDIRECT_VAULT_TOOOOL>>>");
        assert!(
            !mutated.contains(REDIRECT_MARKER_OPEN),
            "反向验证输入必须真的不同"
        );
        let mutated = redirect
            .payload()
            .replace("\"vault_move\"", "\"vault_movex\"");
        assert_ne!(mutated, redirect.payload());
    }

    #[test]
    fn redirect_suggested_tool_mapping() {
        let root = fixture_root("suggested");
        let no_targets: Vec<String> = Vec::new();
        let suggest = |items: &[&str]| suggested_tool(&argv(items), &root, &no_targets);
        assert_eq!(suggest(&["mv", "a", "b"]), Some("vault_move"));
        assert_eq!(suggest(&["cp", "a", "b"]), Some("vault_move"));
        assert_eq!(suggest(&["rm", "a"]), Some("vault_delete"));
        assert_eq!(suggest(&["rmdir", "a"]), Some("vault_delete"));
        assert_eq!(
            suggest(&["sed", "-i", "s/a/b/", "a.md"]),
            Some("vault_patch")
        );
        assert_eq!(suggest(&["touch", "notes/a.md"]), Some("vault_create"));
        // mkdir 重定向到 vault_create（M405 修订：vault_create 自动建父目录，不再有 mkdir 缺口）。
        assert_eq!(suggest(&["mkdir", "notes/x"]), Some("vault_create"));
        assert_eq!(suggest(&["tee", "a.md"]), Some("vault_patch"));
        assert_eq!(suggest(&["echo", "x", ">", "a.md"]), Some("vault_patch"));
        assert_eq!(suggest(&["cargo", "build"]), None);
        // 新增写形态（design §5）：目标已存在 ⇒ vault_patch，否则 vault_create。
        let existing = vec!["notes/a.md".to_string()];
        let fresh = vec!["notes/new.b64".to_string()];
        assert_eq!(
            suggested_tool(&argv(&["base64", "-o", "notes/a.md"]), &root, &existing),
            Some("vault_patch")
        );
        assert_eq!(
            suggested_tool(&argv(&["base64", "-o", "notes/new.b64"]), &root, &fresh),
            Some("vault_create")
        );
        assert_eq!(
            suggested_tool(
                &argv(&["git", "log", "--output=notes/a.md"]),
                &root,
                &existing
            ),
            Some("vault_patch")
        );
        assert_eq!(
            suggested_tool(
                &argv(&["find", ".", "-fprint", "notes/new.txt"]),
                &root,
                &fresh
            ),
            Some("vault_create")
        );
        std::fs::remove_dir_all(&root).ok();
    }

    // -----------------------------------------------------------------------
    // 间接调用包装器递归（backlog 2026-10-10 Alex 裁决「堵」：sudo / xargs / find -exec
    // 不得让被包装的危险命令降级为「写」）
    // -----------------------------------------------------------------------

    #[test]
    fn wrapper_recursion_classifies_wrapped_command() {
        // 被包装命令是「危险」成员 ⇒ 整条 Dangerous。
        for items in [
            vec!["sudo", "rm", "-rf", "/tmp/x"],
            vec!["sudo", "-u", "root", "rm", "-rf", "/tmp/x"],
            vec!["sudo", "-uroot", "rm", "-rf", "/tmp/x"],
            vec!["sudo", "--", "rm", "-rf", "/tmp/x"],
            vec!["sudo", "bash", "-c", "rm -rf /"],
            // 外层参数带 shell 元字符：包装器递归先于元字符检查，仍按被包装命令判危险。
            vec!["sudo", "bash", "-c", "rm a; rm b"],
            vec!["xargs", "rm"],
            vec!["xargs", "-0", "-n", "1", "rm"],
            vec!["xargs", "-I{}", "rm", "{}"],
            vec!["find", ".", "-exec", "rm", "{}", ";"],
            vec!["find", ".", "-name", "x", "-exec", "rm", "{}", "\\;"],
            vec!["find", ".", "-execdir", "rm", "{}", "+"],
            vec!["find", ".", "-ok", "rm", "{}", ";"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{argv:?}");
        }
        // 被包装命令是写动词 ⇒ 整条 Write（「危险」表只管表内成员）。
        for items in [
            vec!["sudo", "make"],
            vec!["xargs", "npm", "install"],
            vec!["find", ".", "-exec", "sed", "-i", "s/a/b/", "{}", ";"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Write, "{argv:?}");
        }
        // 被包装命令是只读白名单 ⇒ 整条 ReadOnly（sudo ls 不误伤）。
        for items in [
            vec!["sudo", "ls", "-la"],
            vec!["sudo", "-u", "deploy", "ls"],
            vec!["xargs", "ls"],
            vec!["xargs", "-I{}", "cat", "{}"],
            vec!["find", ".", "-exec", "ls", "{}", ";"],
            vec!["find", ".", "-name", "*.md"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::ReadOnly, "{argv:?}");
        }
        // 取不出确定形态 ⇒ 保守归危险（宁多问勿漏拦）。
        for items in [
            vec!["sudo"],
            vec!["sudo", "-l"],
            vec!["xargs"],
            vec!["xargs", "-0"],
            vec!["find", ".", "-exec"],
            vec!["find", ".", "-exec", "rm", "{}"],
            // 收紧口径（r1 P2-1）：乐观 flag 表拿不准的「带值形态」取错比取不出更糟——
            // 未识别长选项 / 环境赋值一律视为取不出，值不得被误当命令名。
            vec!["sudo", "--user", "root", "rm", "-rf", "/tmp/x"],
            vec!["sudo", "--user=root", "rm", "-rf", "/tmp/x"],
            vec!["sudo", "FOO=bar", "rm", "-rf", "/tmp/x"],
            vec!["xargs", "--max-args", "1", "rm"],
            vec!["xargs", "--verbose", "ls"],
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{argv:?}");
        }
        // find 既有形态不受影响：-delete 归写、纯查找归只读。
        assert_eq!(
            classify_cli(&argv(&["find", ".", "-name", "x", "-delete"])),
            CliClass::Write
        );
        // r1 P1-1 回归反例：exec 子句之外的写形态不得被递归吞掉——
        // `find . -exec ls {} \; -delete` 必须仍归写（不能被当成只读）；
        // `-fprint` / `-fprintf` 同族（输出写文件）一并折进。
        assert_eq!(
            classify_cli(&argv(&["find", ".", "-exec", "ls", "{}", "\\;", "-delete"])),
            CliClass::Write
        );
        assert_eq!(
            classify_cli(&argv(&[
                "find", ".", "-exec", "ls", "{}", ";", "-fprint", "out.txt"
            ])),
            CliClass::Write
        );
        assert_eq!(
            classify_cli(&argv(&[
                "find", ".", "-exec", "ls", "{}", ";", "-fprintf", "%s", "out.txt"
            ])),
            CliClass::Write
        );
        // 反向区分（REVIEW.md 「断言等价于子串」条）：修复前 `find . -exec ls {} \; -delete` 归 ReadOnly，
        // 本断言对修复前代码必红。
        assert_ne!(
            classify_cli(&argv(&["find", ".", "-exec", "ls", "{}", "\\;", "-delete"])),
            CliClass::ReadOnly
        );
        // 短 flag 取值路径不被收紧误伤：`sudo -u root ls` 照旧只读。
        assert_eq!(
            classify_cli(&argv(&["sudo", "-u", "root", "ls"])),
            CliClass::ReadOnly
        );
        // 区分度自证（REVIEW.md 「断言等价于子串」条）：旧实现（sudo/xargs 落「未知 ⇒ 写」）在本表上
        // 第一组全部判 Write 而非 Dangerous——本断言对旧实现必红。
        assert_ne!(
            classify_cli(&argv(&["sudo", "rm", "-rf", "/tmp/x"])),
            CliClass::Write
        );
    }

    // -----------------------------------------------------------------------
    // 会话内批准缓存（design §6：只短路第 5 层）
    // -----------------------------------------------------------------------

    // -----------------------------------------------------------------------
    // 判定依据（M459，change add-approval-decision-reason）
    // -----------------------------------------------------------------------

    /// 危险类别真值表（M459 把 `is_dangerous` 改成 `dangerous_kind().is_some()` 的伴随断言）：
    /// 包装器与其余成员分得开，且 `is_dangerous` 的既有语义逐格不变。
    #[test]
    fn dangerous_kind_separates_wrappers_from_other_members() {
        let kind = |name: &str, args: &[&str]| dangerous_kind(name, &argv(args));
        for name in [
            "sh",
            "bash",
            "zsh",
            "dash",
            "fish",
            "csh",
            "ksh",
            "pwsh",
            "osascript",
            "eval",
        ] {
            assert_eq!(
                kind(name, &["-c", "x"]),
                Some(DangerousKind::Wrapper),
                "{name}"
            );
        }
        assert_eq!(kind("rm", &["-rf", "/tmp/x"]), Some(DangerousKind::Command));
        assert_eq!(kind("shutdown", &[]), Some(DangerousKind::Command));
        assert_eq!(kind("dd", &["if=x"]), Some(DangerousKind::Command));
        assert_eq!(kind("mkfs", &["/dev/x"]), Some(DangerousKind::Command));
        assert_eq!(kind("mkfs.ext4", &["/dev/x"]), Some(DangerousKind::Command));
        assert_eq!(kind("fdisk", &[]), Some(DangerousKind::Command));
        assert_eq!(
            kind("diskutil", &["eraseDisk"]),
            Some(DangerousKind::Command)
        );
        assert_eq!(
            kind("git", &["clean", "-fdx"]),
            Some(DangerousKind::Command)
        );
        assert_eq!(
            kind("git", &["reset", "--hard"]),
            Some(DangerousKind::Command)
        );
        // 非「危险」形态：破坏性形态之外的 diskutil / git 与普通命令都不入表。
        assert_eq!(kind("diskutil", &["list"]), None);
        assert_eq!(kind("git", &["reset", "--soft"]), None);
        assert_eq!(kind("git", &["status"]), None);
        assert_eq!(kind("ls", &["-la"]), None);
        // 单一真源（REVIEW.md 「同一语义两处真源」条）：`is_dangerous` 与类别判定同源。
        assert!(is_dangerous("zsh", &argv(&["-lc", "pwd"])));
        assert!(is_dangerous("git", &argv(&["reset", "--hard"])));
        assert!(!is_dangerous("git", &argv(&["reset", "--soft"])));
        assert!(!is_dangerous("ls", &argv(&["-la"])));
    }

    // -----------------------------------------------------------------------
    // shell 包装器受限解包（change harness-permission-rules-oct23 A2 / design §2.6）
    // -----------------------------------------------------------------------

    /// 正例表（design §2.6 第一张表逐行）：全部子命令只读 + 安全分隔符 / 重定向 ⇒ 只读。
    #[test]
    fn unpacked_read_only_scripts_are_read_only() {
        for script in [
            // Alex 的原现场：分号 + /dev/null 丢弃 + 管道。
            "ls -la 2>/dev/null; echo ---; ls docs | tail -5",
            "cat a.md >/dev/null",
            "rg foo notes | head -20 2>&1",
            "git status",
            "git diff --stat",
            // 嵌套恰好 2 层。
            "bash -c \"ls\"",
            // 双引号内的空格按字面并入同一词。
            "echo \"hello world\"",
            // `&&` / `||` 与四种白名单重定向。
            "ls && echo ok || echo fail",
            "ls 1>/dev/null",
            "ls 2>&1 | tail -1",
        ] {
            let argv = argv(&["bash", "-lc", script]);
            assert_eq!(classify_cli(&argv), CliClass::ReadOnly, "{script}");
        }
        // 四种 wrapper 名 × 三种 flag 形态（`-c` / `-lc` / `-cl`）。
        for wrapper in ["sh", "bash", "zsh", "dash"] {
            for flag in ["-c", "-lc", "-cl"] {
                let argv = argv(&[wrapper, flag, "ls -la"]);
                assert_eq!(classify_cli(&argv), CliClass::ReadOnly, "{wrapper} {flag}");
            }
        }
    }

    /// 反例表（design §2.6 第二张表逐行）：任何一条失败判据都维持**危险**（不是写）。
    #[test]
    fn unpack_failures_stay_dangerous() {
        // 形态判据不满足：脚本文件 / 多重 flag / 多余参数 / 裸包装器 / 非名单包装器。
        for items in [
            vec!["bash", "script.sh"],
            vec!["bash", "-x", "-c", "ls"],
            vec!["bash", "-lc", "ls", "extra"],
            vec!["bash"],
            vec!["bash", "-c"],
            vec!["fish", "-c", "ls"],
            vec!["pwsh", "-c", "ls"],
            vec!["osascript", "-e", "ls"],
            vec!["bash", "-lc", "ls", "-la"], // 两个脚本参数：argc 不合约
        ] {
            let argv: Vec<String> = items.iter().map(|s| s.to_string()).collect();
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{argv:?}");
        }
        // 脚本词法 / 子命令判定失败。
        for script in [
            "ls; rm -rf /tmp/x",
            "mkdir x",
            "ls > notes/a.md",
            "ls >> notes/a.md",
            "cat < /etc/passwd",
            "ls $(rm -rf /)",
            "echo $HOME",
            "echo `id`",
            "ls & rm x",
            "ls\nrm -rf /",
        ] {
            let argv = argv(&["sh", "-c", script]);
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{script}");
        }
        // 反向对照：合法多命令脚本仍是只读（防止本表退化成「见到 `;` 就危险」）。
        assert_eq!(
            classify_cli(&argv(&["sh", "-c", "ls; ls"])),
            CliClass::ReadOnly
        );
        for script in [
            "cd docs && ls",
            "ls | xargs rm",
            "bash -c \"bash -c 'ls'\"",
            "ls 2>/dev/null2",
            "ls >/dev/null2",
            "ls 2>&1&",
            "()",
            "{}",
            "ls \\; rm x",
            "",
            ";",
            "ls;",
            ">/dev/null",
        ] {
            let argv = argv(&["bash", "-lc", script]);
            assert_eq!(classify_cli(&argv), CliClass::Dangerous, "{script}");
        }
        // 子命令数 > 16 / 脚本 > 4096 字节。
        let many = vec!["ls"; 17].join("; ");
        assert_eq!(
            classify_cli(&argv(&["bash", "-lc", &many])),
            CliClass::Dangerous,
            "子命令数超上限"
        );
        let huge = format!("echo {}", "a".repeat(5000));
        assert_eq!(
            classify_cli(&argv(&["bash", "-lc", &huge])),
            CliClass::Dangerous,
            "脚本超字节上限"
        );
    }

    /// 反向验证（REVIEW.md「断言等价于子串」条）：每条放宽只差一个字符就必须变红——
    /// 证明只读结论不是靠子串巧合。
    #[test]
    fn unpack_relaxation_is_character_sensitive() {
        let positives = [
            "ls -la 2>/dev/null; echo ---; ls docs | tail -5",
            "rg foo notes | head -20 2>&1",
            "cat a.md >/dev/null",
        ];
        for script in positives {
            assert_eq!(
                classify_cli(&argv(&["bash", "-lc", script])),
                CliClass::ReadOnly,
                "{script}"
            );
        }
        // 把 `;` 改 `&`（后台）、`|` 改 `&`、白名单重定向改非法重定向、只读命令名改未知命令。
        for script in [
            "ls -la 2>/dev/null & echo ---; ls docs | tail -5",
            "rg foo notes & head -20 2>&1",
            "cat a.md >>/dev/null",
            "cat a.md >/dev/nullx",
            "ls2 -la 2>/dev/null; echo ---; ls docs | tail -5",
        ] {
            assert_eq!(
                classify_cli(&argv(&["bash", "-lc", script])),
                CliClass::Dangerous,
                "{script}"
            );
        }
    }

    // -----------------------------------------------------------------------
    // 前缀生成器与规则等值容差（change harness-permission-rules-oct23 A1 / A3）
    // -----------------------------------------------------------------------

    #[test]
    fn web_permission_subject_preserves_query_and_canonicalizes_origin() {
        let query = "  synthetic query with spaces  ";
        assert_eq!(
            super::super::tools::permission_subject(
                "web_search",
                &serde_json::json!({"query": query})
            ),
            query
        );
        assert_eq!(
            super::super::tools::permission_subject(
                "web_fetch",
                &serde_json::json!({"url": "HTTPS://EXAMPLE.COM:443/a?q=1#fragment"})
            ),
            "https://example.com"
        );
        assert_eq!(
            super::super::tools::permission_subject(
                "web_fetch",
                &serde_json::json!({"url": "http://Example.Org:8080/a"})
            ),
            "http://example.org:8080"
        );
    }
    // -----------------------------------------------------------------------
    // 判定矩阵（change replace-permission-modes-with-review-tiers-dec12 task 1.0）：
    // 三档 × 三个沙箱级别，逐层核验。交互 / 无人值守 / 子运行三种上下文的**后续去向**
    // （问人 / 按拒绝回送 / 透传父会话）不在纯函数里，由 turn.rs 与 subagents.rs 的用例分别钉住。
    // -----------------------------------------------------------------------

    const TIERS: [Tier; 3] = [Tier::Review, Tier::Ask, Tier::Full];
    const SANDBOXES: [SandboxMode; 3] = [
        SandboxMode::Strict,
        SandboxMode::Permissive,
        SandboxMode::Off,
    ];

    fn call(
        root: &Path,
        tier: Tier,
        sandbox: SandboxMode,
        commands: &[CommandRule],
        tool: &str,
        args: serde_json::Value,
    ) -> Verdict {
        let policy_commands: Vec<CommandRule> = commands.to_vec();
        let judge = Judge {
            root,
            argv: (tool == "cli_run").then(|| crate::harness::tools::cli_argv(&args)),
            tier,
            sandbox,
            commands: &policy_commands,
            policy_invalid: false,
            escalate: args.get("escalate").is_some_and(|v| !v.is_null()),
            ask_user: args.get("ask_user").and_then(|v| v.as_bool()) == Some(true),
        };
        let subject = crate::harness::tools::permission_subject(tool, &args);
        super::decide(tool, &subject, &judge)
    }

    fn cli(command: &str, args: &[&str]) -> serde_json::Value {
        serde_json::json!({"command": command, "args": args, "purpose": "测试"})
    }

    fn rule(pattern: &str, decision: CommandDecision) -> CommandRule {
        CommandRule {
            pattern: pattern.to_string(),
            decision,
        }
    }

    #[test]
    fn matrix_layers_one_to_five_do_not_depend_on_tier_or_sandbox() {
        let root = fixture_root("matrix-fixed");
        let forbid = [rule("npm run deploy*", CommandDecision::Forbid)];
        for tier in TIERS {
            for sandbox in SANDBOXES {
                let at = format!("{tier:?}/{sandbox:?}");
                // 层 1：forbid ⇒ 拒绝，依据带命中的规则原文（不产批准卡）。
                let v = call(
                    &root,
                    tier,
                    sandbox,
                    &forbid,
                    "cli_run",
                    cli("npm", &["run", "deploy:prod"]),
                );
                assert_eq!(v.decision, Decision::Deny, "{at}");
                assert_eq!(
                    v.reason,
                    Some(DecisionReason::CommandForbidden {
                        rule: "npm run deploy*".into()
                    }),
                    "{at}"
                );
                // 层 1 压过 ask_user（确定性拒绝不能被「问人」绕开）。
                let mut with_ask = cli("npm", &["run", "deploy"]);
                with_ask["ask_user"] = serde_json::json!(true);
                assert_eq!(
                    call(&root, tier, sandbox, &forbid, "cli_run", with_ask).decision,
                    Decision::Deny,
                    "{at}"
                );
                // 层 3：写 vault 内目标 ⇒ 重定向（任何档、任何级别，full 也一样）。
                let v = call(
                    &root,
                    tier,
                    sandbox,
                    &[],
                    "cli_run",
                    cli("mv", &["notes/a.md", "notes/b.md"]),
                );
                assert!(matches!(v.decision, Decision::Redirect(_)), "{at}: {v:?}");
                // 层 4：必问人的工具——三档都问，依据各自固定；full 档也不例外。
                for (tool, reason) in [
                    ("permissions_update", DecisionReason::PolicyChange),
                    ("settings_update", DecisionReason::SettingsChange),
                    ("cron_task_create", DecisionReason::CronChange),
                    ("cron_task_remove", DecisionReason::CronChange),
                    ("cron_task_confirm_script", DecisionReason::CronChange),
                ] {
                    let v = call(
                        &root,
                        tier,
                        sandbox,
                        &[],
                        tool,
                        serde_json::json!({"id": "x", "at": "21:00"}),
                    );
                    assert_eq!(v.decision, Decision::Ask, "{at} {tool}");
                    assert_eq!(v.reason, Some(reason), "{at} {tool}");
                }
                // 层 5：读类 / vault 写三件套 / 沙箱内不命中必审规则的 cli_run（含包装器形态）⇒ 直接执行。
                for (tool, args) in [
                    ("vault_read", serde_json::json!({"path": "a.md"})),
                    ("vault_search", serde_json::json!({"query": "x"})),
                    ("vault_list", serde_json::json!({})),
                    ("skill_load", serde_json::json!({"name": "s"})),
                    ("cron_task_list", serde_json::json!({})),
                    (
                        "vault_patch",
                        serde_json::json!({"path": "a.md", "edits": []}),
                    ),
                    (
                        "vault_create",
                        serde_json::json!({"path": "n.md", "content": ""}),
                    ),
                    (
                        "vault_move",
                        serde_json::json!({"path": "a.md", "new_path": "b.md"}),
                    ),
                    ("cli_run", cli("ls", &["-la"])),
                    ("cli_run", cli("tee", &["/tmp/lumir-outside.md"])),
                    (
                        "cli_run",
                        cli("bash", &["-lc", "warehouse-cli query 'select 1' | jq ."]),
                    ),
                    (
                        "cli_run",
                        cli(
                            "bash",
                            &["-lc", "ls -la 2>/dev/null; echo ---; ls docs | tail -5"],
                        ),
                    ),
                ] {
                    let v = call(&root, tier, sandbox, &[], tool, args.clone());
                    assert_eq!(v.decision, Decision::Allow, "{at} {tool} {args}");
                    assert!(v.reason.is_none(), "{at} {tool}");
                }
            }
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn matrix_layer_six_follows_the_tier_for_every_boundary_form() {
        let root = fixture_root("matrix-six");
        let boundary: Vec<(&str, serde_json::Value, BoundaryCause, Option<&str>)> = vec![
            (
                "cli_run",
                cli("git", &["push", "origin", "main"]),
                BoundaryCause::Rule,
                Some("git push"),
            ),
            (
                "cli_run",
                cli("bash", &["-lc", "git add -A && git push"]),
                BoundaryCause::Rule,
                Some("git push"),
            ),
            (
                "cli_run",
                cli("sudo", &["rm", "-rf", "/tmp/x"]),
                BoundaryCause::Rule,
                Some("sudo"),
            ),
            (
                "cli_run",
                cli("sudo", &["ls", "-la"]),
                BoundaryCause::Rule,
                Some("sudo"),
            ),
            (
                "cli_run",
                cli("env", &["FOO=1", "git", "push"]),
                BoundaryCause::Rule,
                Some("git push"),
            ),
            (
                "cli_run",
                cli("python3", &["-c", "import os"]),
                BoundaryCause::Unsegmentable,
                None,
            ),
            (
                "cli_run",
                cli("bash", &["-lc", "printf push | xargs git"]),
                BoundaryCause::Unsegmentable,
                None,
            ),
            (
                "cli_run",
                cli("git", &["-c", "alias.p=push", "p"]),
                BoundaryCause::Rule,
                Some("git -c（配置注入）"),
            ),
            (
                "cli_run",
                cli("bash", &["-lc", "echo x | python3"]),
                BoundaryCause::Unsegmentable,
                None,
            ),
            (
                "cli_run",
                cli("bash", &["-lc", "if true; then git push; fi"]),
                BoundaryCause::Unsegmentable,
                None,
            ),
            (
                "cli_run",
                cli("bash", &["-lc", "echo $HOME"]),
                BoundaryCause::Unsegmentable,
                None,
            ),
            (
                "cli_run",
                cli("bash", &["script.sh"]),
                BoundaryCause::Unsegmentable,
                None,
            ),
            (
                "vault_delete",
                serde_json::json!({"path": "a.md"}),
                BoundaryCause::Delete,
                None,
            ),
        ];
        for sandbox in SANDBOXES {
            for (tool, args, cause, rule) in &boundary {
                let at = format!("{sandbox:?} {tool} {args}");
                // review：交审查模型（依据由审查结果决定，这里没有 reason）。
                let v = call(&root, Tier::Review, sandbox, &[], tool, args.clone());
                assert_eq!(
                    v.decision,
                    Decision::Review(Boundary {
                        cause: *cause,
                        rule: rule.map(str::to_string)
                    }),
                    "{at}"
                );
                assert!(v.reason.is_none(), "{at}");
                // ask：进人的批准闸，依据 tier_ask 带成因与规则原文。
                let v = call(&root, Tier::Ask, sandbox, &[], tool, args.clone());
                assert_eq!(v.decision, Decision::Ask, "{at}");
                assert_eq!(
                    v.reason,
                    Some(DecisionReason::TierAsk {
                        cause: *cause,
                        rule: rule.map(str::to_string)
                    }),
                    "{at}"
                );
                // full：直接执行，不审不问。
                let v = call(&root, Tier::Full, sandbox, &[], tool, args.clone());
                assert_eq!(v.decision, Decision::Allow, "{at}");
                // ask_user：任何档位都直接进人的批准闸（full 也问）。
                let mut with_ask = args.clone();
                with_ask["ask_user"] = serde_json::json!(true);
                for tier in TIERS {
                    let v = call(&root, tier, sandbox, &[], tool, with_ask.clone());
                    assert_eq!(v.decision, Decision::Ask, "{at} {tier:?}");
                    assert_eq!(
                        v.reason,
                        Some(DecisionReason::UserRequested),
                        "{at} {tier:?}"
                    );
                }
            }
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn matrix_escalate_is_a_boundary_action_only_under_the_strict_level() {
        let root = fixture_root("matrix-escalate");
        // 注意：`cp out.csv /Users/me/Downloads/` 的源 `out.csv` 在 vault 内，会先被 vault 内写重定向拦下（既有口径）；
        // 这里用只写 vault 外目标的 tee。
        let mut args = cli("tee", &["/Users/me/Downloads/out.csv"]);
        args["escalate"] =
            serde_json::json!({"write_paths": ["/Users/me/Downloads"], "justification": "导出"});
        for tier in TIERS {
            // 严格级别：越界动作，按档位处理。
            let v = call(
                &root,
                tier,
                SandboxMode::Strict,
                &[],
                "cli_run",
                args.clone(),
            );
            match tier {
                Tier::Review => assert_eq!(
                    v.decision,
                    Decision::Review(Boundary {
                        cause: BoundaryCause::Escalate,
                        rule: None
                    })
                ),
                Tier::Ask => assert_eq!(
                    v.reason,
                    Some(DecisionReason::TierAsk {
                        cause: BoundaryCause::Escalate,
                        rule: None
                    })
                ),
                Tier::Full => assert_eq!(v.decision, Decision::Allow),
            }
            // 其他级别没有写边界：escalate 被忽略，直接执行（不叫审查、不问人）。
            for sandbox in [SandboxMode::Permissive, SandboxMode::Off] {
                let v = call(&root, tier, sandbox, &[], "cli_run", args.clone());
                assert_eq!(v.decision, Decision::Allow, "{tier:?}/{sandbox:?}");
            }
        }
        // vault 的 allow 规则免不掉 escalate（只能免默认清单的条目）；规则命中时一并带出命中的规则。
        let allow_all = [rule("tee *", CommandDecision::Allow)];
        let v = call(
            &root,
            Tier::Ask,
            SandboxMode::Strict,
            &allow_all,
            "cli_run",
            args.clone(),
        );
        assert_eq!(v.decision, Decision::Ask, "allow 免不掉 escalate");
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn matrix_vault_rules_waive_default_entries_but_not_the_ask_user_override() {
        let root = fixture_root("matrix-rules");
        let allow = [rule("git push *", CommandDecision::Allow)];
        let review = [rule("warehouse-cli write *", CommandDecision::Review)];
        for tier in TIERS {
            for sandbox in SANDBOXES {
                // allow 免掉默认清单条目：任何档都直接执行，不叫审查。
                let v = call(
                    &root,
                    tier,
                    sandbox,
                    &allow,
                    "cli_run",
                    cli("git", &["push"]),
                );
                assert_eq!(v.decision, Decision::Allow, "{tier:?}/{sandbox:?}");
                // 但免不掉 ask_user（那是模型主动要求问人）——仅当它本来是越界动作时才有意义：被 allow 的命令不是越界，
                // 带 ask_user 也照常执行。
                let mut with_ask = cli("git", &["push"]);
                with_ask["ask_user"] = serde_json::json!(true);
                assert_eq!(
                    call(&root, tier, sandbox, &allow, "cli_run", with_ask).decision,
                    Decision::Allow
                );
                // vault 自己的 review 规则：与默认清单同路，按档位处理，依据带规则原文。
                let v = call(
                    &root,
                    tier,
                    sandbox,
                    &review,
                    "cli_run",
                    cli("warehouse-cli", &["write", "t"]),
                );
                match tier {
                    Tier::Review => assert_eq!(
                        v.decision,
                        Decision::Review(Boundary {
                            cause: BoundaryCause::Rule,
                            rule: Some("warehouse-cli write *".into())
                        })
                    ),
                    Tier::Ask => assert_eq!(
                        v.reason,
                        Some(DecisionReason::TierAsk {
                            cause: BoundaryCause::Rule,
                            rule: Some("warehouse-cli write *".into())
                        })
                    ),
                    Tier::Full => assert_eq!(v.decision, Decision::Allow),
                }
            }
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn matrix_invalid_policy_defers_to_the_fail_closed_executors_but_still_asks_for_policy_tools() {
        let root = fixture_root("matrix-invalid");
        let judge_invalid = |tool: &str, args: &serde_json::Value| {
            let judge = Judge {
                root: &root,
                argv: (tool == "cli_run").then(|| crate::harness::tools::cli_argv(args)),
                tier: Tier::Review,
                sandbox: SandboxMode::Strict,
                commands: &[],
                policy_invalid: true,
                escalate: false,
                ask_user: false,
            };
            super::decide(tool, "", &judge)
        };
        // 执行处会以 policy_invalid 拒绝：判定层不叫审查模型、不问人。
        for (tool, args) in [
            ("vault_delete", serde_json::json!({"path": "a.md"})),
            ("cli_run", cli("git", &["push"])),
        ] {
            assert_eq!(
                judge_invalid(tool, &args).decision,
                Decision::Allow,
                "{tool}"
            );
        }
        // 必问人的工具不因策略文件坏掉而降级。
        assert_eq!(
            judge_invalid("permissions_update", &serde_json::json!({})).decision,
            Decision::Ask
        );
        assert_eq!(
            judge_invalid("cron_task_create", &serde_json::json!({})).decision,
            Decision::Ask
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn web_decision_uses_only_origin_deny_and_web_approval() {
        use crate::harness::web::config::WebApproval;
        let deny = vec!["web_fetch(https://example.com)".to_string()];
        // origin deny 命中 ⇒ 拒绝（依据带规则原文），无论 approval。
        for approval in [WebApproval::AllowAll, WebApproval::Ask] {
            let v = decide_web(&deny, "web_fetch", "https://example.com", approval);
            assert_eq!(v.decision, Decision::Deny);
            assert_eq!(
                v.reason,
                Some(DecisionReason::DenyRule {
                    rule: "web_fetch(https://example.com)".into()
                })
            );
        }
        // 未命中：allow_all 直接执行；ask 进批准闸，依据是 Web 策略（不是档位）。
        assert_eq!(
            decide_web(
                &deny,
                "web_fetch",
                "https://other.test",
                WebApproval::AllowAll
            )
            .decision,
            Decision::Allow
        );
        let v = decide_web(&[], "web_search", "q", WebApproval::Ask);
        assert_eq!(v.decision, Decision::Ask);
        assert_eq!(
            v.reason,
            Some(DecisionReason::WebAccessPolicy {
                approval: WebApproval::Ask
            })
        );
    }

    #[test]
    fn decision_reason_serializes_with_snake_case_kind_tag() {
        let cases = [
            (
                DecisionReason::DenyRule { rule: "r".into() },
                serde_json::json!({"kind": "deny_rule", "rule": "r"}),
            ),
            (
                DecisionReason::CommandForbidden { rule: "r".into() },
                serde_json::json!({"kind": "command_forbidden", "rule": "r"}),
            ),
            (
                DecisionReason::TierAsk {
                    cause: BoundaryCause::Escalate,
                    rule: None,
                },
                serde_json::json!({"kind": "tier_ask", "cause": "escalate"}),
            ),
            (
                DecisionReason::ReviewUnavailable {
                    cause: BoundaryCause::Unsegmentable,
                    rule: Some("x".into()),
                    failure: None,
                },
                serde_json::json!({"kind": "review_unavailable", "cause": "unsegmentable", "rule": "x"}),
            ),
            (
                DecisionReason::ReviewUnavailable {
                    cause: BoundaryCause::Delete,
                    rule: None,
                    failure: Some(crate::harness::review::ReviewFailureCategory::InvalidOutput),
                },
                serde_json::json!({"kind": "review_unavailable", "cause": "delete", "failure": "invalid_output"}),
            ),
            (
                DecisionReason::UserRequested,
                serde_json::json!({"kind": "user_requested"}),
            ),
            (
                DecisionReason::PolicyChange,
                serde_json::json!({"kind": "policy_change"}),
            ),
            (
                DecisionReason::CronChange,
                serde_json::json!({"kind": "cron_change"}),
            ),
            (
                DecisionReason::SettingsChange,
                serde_json::json!({"kind": "settings_change"}),
            ),
        ];
        for (reason, expected) in cases {
            assert_eq!(serde_json::to_value(&reason).unwrap(), expected);
        }
    }

    #[test]
    fn judged_sandbox_is_stamped_over_whatever_the_model_sent() {
        let root = fixture_root("stamp");
        let mut args = cli("cp", &["a", "b"]);
        // 模型自带「strict」的同名键：必须被判定读到的级别覆盖。
        args[JUDGED_SANDBOX_FIELD] = serde_json::json!("strict");
        let verdict = call(
            &root,
            Tier::Full,
            SandboxMode::Permissive,
            &[],
            "cli_run",
            args.clone(),
        );
        assert_eq!(verdict.judged_sandbox, Some(SandboxMode::Permissive));
        stamp_judged_sandbox(&mut args, &verdict);
        assert_eq!(args[JUDGED_SANDBOX_FIELD], "permissive");
        // 非 cli_run 的判定不带级别，盖章只抹掉模型自带的键。
        let verdict = call(
            &root,
            Tier::Full,
            SandboxMode::Strict,
            &[],
            "vault_read",
            serde_json::json!({"path": "a.md"}),
        );
        assert_eq!(verdict.judged_sandbox, None);
        let mut other = serde_json::json!({"path": "a.md", JUDGED_SANDBOX_FIELD: "strict"});
        stamp_judged_sandbox(&mut other, &verdict);
        assert!(other.get(JUDGED_SANDBOX_FIELD).is_none());
        std::fs::remove_dir_all(&root).ok();
    }
}
