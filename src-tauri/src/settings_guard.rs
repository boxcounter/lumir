//! 模型改配置的护栏表（change add-harness-self-knowledge，design §1）：**唯一真源**。
//!
//! 两张表：
//! - [PROTECTED]：受保护键（键模式 + 理由 + 手工修改入口）。`settings_update` 命中即整笔拒绝，
//!   回执携带理由与入口原文；`lumir` skill 正文的「受保护配置」节由生成脚本从同一张表产出
//!   （经入库的 `src-tauri/src/harness/skills/lumir/protected.json`，单测钉住它与本表逐字一致）。
//! - [WRITABLE]：首批开放键白名单，每项标 [Applies]（生效时机）。一个键同时命中两表时受保护优先，
//!   单测钉住「白名单样例与受保护表无交集」。
//!
//! 键模式按 `.` 分段：`*` = 恰好一段；末段 `**` = 其后的全部剩余文本作为**一个**对象键
//! （`keys` 的键位 token、`vault.ignore` 的名字里本来就可能含 `.`，如 `.git`）。
//! 永不开放（不在白名单即自然不可写）：`version`、`last_vault`、`cron.tasks`（已有专用工具）。

use serde::Serialize;

/// 一条受保护键。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ProtectedKey {
    pub pattern: &'static str,
    /// 为什么不让 AI 改（原样转达给用户的理由）。
    pub reason: &'static str,
    /// 用户手工修改的入口。
    pub manual_entry: &'static str,
}

/// 生效时机：需重启，或下一次相应动作即生效。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Applies {
    Immediate,
    Restart,
}

impl Applies {
    pub fn as_str(self) -> &'static str {
        match self {
            Applies::Immediate => "immediate",
            Applies::Restart => "restart",
        }
    }
}

/// 一条开放键。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct WritableKey {
    pub pattern: &'static str,
    pub applies: Applies,
}

const REVIEW_REASON: &str =
    "审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。";
const REVIEW_ENTRY: &str = "设置面板自动化节的审查模型区，或手编 config.json 的 harness.review.provider / harness.review.model";
const POLICY_REASON: &str = "这个开关约束的是 AI 自己，由 AI 来改它，等于 AI 给自己松绑。";
const KEY_REASON: &str = "密钥只由用户输入，不经过 AI。";
const PROVIDERS_REASON: &str = "provider 的增删牵涉密钥与服务地址，密钥只由用户输入，不经过 AI。";

pub const PROTECTED: &[ProtectedKey] = &[
    ProtectedKey {
        pattern: "harness.review",
        reason: REVIEW_REASON,
        manual_entry: REVIEW_ENTRY,
    },
    ProtectedKey {
        pattern: "harness.review.**",
        reason: REVIEW_REASON,
        manual_entry: REVIEW_ENTRY,
    },
    ProtectedKey {
        pattern: "harness.web_access.approval",
        reason: POLICY_REASON,
        manual_entry: "设置面板的网页访问分区，或手编 config.json 的 harness.web_access.approval",
    },
    ProtectedKey {
        pattern: "harness.subagents.enabled",
        reason: POLICY_REASON,
        manual_entry: "设置面板的自动化分区，或手编 config.json 的 harness.subagents.enabled",
    },
    ProtectedKey {
        pattern: "harness.providers.*.api_key",
        reason: KEY_REASON,
        manual_entry: "设置面板的模型分区，或手编 config.json 的 harness.providers.<id>.api_key",
    },
    ProtectedKey {
        pattern: "harness.web_access.tavily",
        reason: KEY_REASON,
        manual_entry:
            "设置面板的网页访问分区，或手编 config.json 的 harness.web_access.tavily.api_key",
    },
    ProtectedKey {
        pattern: "harness.web_access.tavily.**",
        reason: KEY_REASON,
        manual_entry:
            "设置面板的网页访问分区，或手编 config.json 的 harness.web_access.tavily.api_key",
    },
    ProtectedKey {
        pattern: "harness.providers",
        reason: PROVIDERS_REASON,
        manual_entry: "设置面板的模型分区，或手编 config.json 的 harness.providers",
    },
    ProtectedKey {
        pattern: "harness.providers.*",
        reason: PROVIDERS_REASON,
        manual_entry: "设置面板的模型分区，或手编 config.json 的 harness.providers",
    },
];

pub const WRITABLE: &[WritableKey] = &[
    WritableKey {
        pattern: "editor.mode",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "editor.line_wrap",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "editor.code_block_wrap",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "editor.code_mode_line_wrap",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "editor.auto_indent",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "editor.font_family",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "editor.mono_font_family",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "editor.font_size",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "ui.theme",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "ui.content_width",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "ui.sidebar_width",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "ui.line_numbers",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "ui.language",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "vault.rule_files",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "vault.ignore",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "vault.ignore.**",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "keys",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "keys.**",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "log.level",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "harness.attachment_naming.enabled",
        applies: Applies::Restart,
    },
    WritableKey {
        pattern: "harness.attachment_naming.provider",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.attachment_naming.model",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.session_naming.enabled",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.session_naming.provider",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.session_naming.model",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.subagents.max_turns",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.subagents.max_tokens",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.subagents.timeout_secs",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.subagents.max_subruns_per_turn",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.subagents.max_concurrent",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.web_access.enabled",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.web_access.backend",
        applies: Applies::Immediate,
    },
    WritableKey {
        pattern: "harness.providers.*.model",
        applies: Applies::Immediate,
    },
];

/// 键是否命中模式（分段规则见模块文档）。
pub fn pattern_matches(pattern: &str, key: &str) -> bool {
    match_tokens(pattern, key).is_some()
}

/// 命中时返回该键在 JSON 里的路径段（`**` 段把剩余文本当一个对象键）。
fn match_tokens(pattern: &str, key: &str) -> Option<Vec<String>> {
    if key.is_empty() {
        return None;
    }
    let pattern_segments: Vec<&str> = pattern.split('.').collect();
    let mut tokens = Vec::new();
    let mut rest = key;
    for (index, segment) in pattern_segments.iter().enumerate() {
        let last = index + 1 == pattern_segments.len();
        if *segment == "**" {
            if !last || rest.is_empty() {
                return None;
            }
            tokens.push(rest.to_string());
            return Some(tokens);
        }
        let (head, tail) = match rest.split_once('.') {
            Some((head, tail)) => (head, Some(tail)),
            None => (rest, None),
        };
        if head.is_empty() || (*segment != "*" && *segment != head) {
            return None;
        }
        tokens.push(head.to_string());
        match (tail, last) {
            (None, true) => return Some(tokens),
            (Some(tail), false) => rest = tail,
            _ => return None,
        }
    }
    None
}

/// 命中的受保护项（受保护优先于白名单）。
pub fn protected_for(key: &str) -> Option<&'static ProtectedKey> {
    PROTECTED
        .iter()
        .find(|entry| pattern_matches(entry.pattern, key))
}

/// 命中的开放项与它的 JSON 路径段。
pub fn writable_for(key: &str) -> Option<(&'static WritableKey, Vec<String>)> {
    WRITABLE
        .iter()
        .find_map(|entry| match_tokens(entry.pattern, key).map(|tokens| (entry, tokens)))
}

/// 一个键的准入结论。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Admission {
    Writable {
        applies: Applies,
        tokens: Vec<String>,
    },
    Protected(&'static ProtectedKey),
    NotWritable,
}

/// 受保护 → 白名单 → 其余（按序）。
pub fn admit(key: &str) -> Admission {
    if let Some(entry) = protected_for(key) {
        return Admission::Protected(entry);
    }
    match writable_for(key) {
        Some((entry, tokens)) => Admission::Writable {
            applies: entry.applies,
            tokens,
        },
        None => Admission::NotWritable,
    }
}

/// 受保护表的 JSON 投影（skill 生成脚本的输入；与入库的 `protected.json` 逐字一致由单测钉住）。
pub fn protected_json() -> String {
    let mut text = serde_json::to_string_pretty(PROTECTED).expect("受保护表可序列化");
    text.push('\n');
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 白名单样例（把 `*` / `**` 代入具体段）与受保护表无交集。
    #[test]
    fn writable_samples_do_not_intersect_protected() {
        for entry in WRITABLE {
            let sample = entry.pattern.replace("**", "sample").replace('*', "sample");
            assert!(
                protected_for(&sample).is_none(),
                "白名单键 {} 与受保护表相交",
                entry.pattern
            );
            assert!(
                matches!(admit(&sample), Admission::Writable { .. }),
                "{sample}"
            );
        }
    }

    #[test]
    fn protected_first_batch_is_rejected_even_when_parent_looks_writable() {
        for key in [
            "harness.review.provider",
            "harness.review.model",
            "harness.review",
            "harness.web_access.approval",
            "harness.subagents.enabled",
            "harness.providers.kimi.api_key",
            "harness.web_access.tavily.api_key",
            "harness.providers.kimi",
            "harness.providers",
        ] {
            assert!(matches!(admit(key), Admission::Protected(_)), "{key}");
        }
    }

    #[test]
    fn provider_model_switch_is_writable_but_structure_is_not() {
        assert!(matches!(
            admit("harness.providers.kimi.model"),
            Admission::Writable {
                applies: Applies::Immediate,
                ..
            }
        ));
        assert!(matches!(
            admit("harness.providers.kimi.base_url"),
            Admission::NotWritable
        ));
    }

    #[test]
    fn never_open_keys_are_not_writable() {
        for key in [
            "version",
            "last_vault",
            "cron.tasks",
            "cron",
            "harness",
            "editor",
            "",
        ] {
            assert!(matches!(admit(key), Admission::NotWritable), "{key:?}");
        }
    }

    #[test]
    fn double_star_takes_the_rest_as_one_object_key() {
        let Admission::Writable { tokens, .. } = admit("vault.ignore..git") else {
            panic!("vault.ignore..git 应可写");
        };
        assert_eq!(tokens, vec!["vault", "ignore", ".git"]);
        let Admission::Writable { tokens, .. } = admit("keys.Cmd-.") else {
            panic!("keys.Cmd-. 应可写");
        };
        assert_eq!(tokens, vec!["keys", "Cmd-."]);
        assert!(matches!(admit("keys."), Admission::NotWritable));
    }

    /// 生效时机与 config-reference 的「生效时机」列比对（防漂移，change add-harness-self-knowledge 1.4）：
    /// 文档里该键的行含「启动装载 / 启动时 / 需重启 / 装载时」即 restart，否则 immediate。
    #[test]
    fn applies_matches_the_config_reference_timing_column() {
        let doc = std::fs::read_to_string(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../docs/specs/config-reference.md"),
        )
        .expect("config-reference.md");
        let restart_markers = ["启动装载", "启动时", "需重启", "装载时", "改配置需重启"];
        let mut compared = 0;
        let mut last_timing = String::new();
        for entry in WRITABLE.iter().filter(|e| !e.pattern.contains('*')) {
            let needle = format!("| `{}` |", entry.pattern);
            let Some(row) = doc.lines().find(|line| line.starts_with(&needle)) else {
                // vault.ignore 等无独立键表行的键由 §1.4 的行覆盖；找不到的键必须显式豁免。
                panic!("config-reference 里没有键 {} 的表行", entry.pattern);
            };
            let cells: Vec<&str> = row.split('|').collect();
            // 取值范围列里的 `\|` 会把行切碎，所以从尾部数：…| 生效时机 | 真源 |（末尾还有一个空段）。
            let timing = cells
                .len()
                .checked_sub(3)
                .and_then(|i| cells.get(i))
                .copied()
                .unwrap_or("");
            let timing = if timing.trim() == "同上" {
                last_timing.clone()
            } else {
                last_timing = timing.to_string();
                timing.to_string()
            };
            let doc_restart = restart_markers.iter().any(|m| timing.contains(m));
            assert_eq!(
                doc_restart,
                entry.applies == Applies::Restart,
                "{}：文档生效时机 {:?} 与表内 {:?} 不一致",
                entry.pattern,
                timing,
                entry.applies
            );
            compared += 1;
        }
        assert!(compared >= 25, "比对到的键过少：{compared}");
    }

    /// 入库的 JSON 投影与表逐字一致；`UPDATE_GUARD_JSON=1` 时重写（生成脚本读它）。
    #[test]
    fn protected_json_file_matches_the_table() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("src/harness/skills/lumir/protected.json");
        let expected = protected_json();
        if std::env::var_os("UPDATE_GUARD_JSON").is_some() {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, &expected).unwrap();
        }
        let actual = std::fs::read_to_string(&path).unwrap_or_default();
        assert_eq!(
            actual, expected,
            "protected.json 与受保护表不一致：UPDATE_GUARD_JSON=1 cargo test settings_guard 重写后重新生成 skill 正文"
        );
    }
}
