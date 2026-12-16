//! 计划工具 `update_plan`（change harness-plan-progress-dec16）：模型每次全量替换条目列表。
//!
//! 计划是**会话内存态**：随快照（`harness_state.plan`）与 `plan` 事件交给面板；不落 JSONL、
//! 不跨重启（零读者：重启后的会话没有「进行中的步骤」，恢复出陈旧计划只会误导）。

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const PLAN_TOOL_NAME: &str = "update_plan";
pub const MAX_ITEMS: usize = 20;
pub const MAX_TEXT_CHARS: usize = 120;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum PlanStatus {
    Pending,
    InProgress,
    Completed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct PlanItem {
    /// 祈使句（「梳理笔记目录」）。
    pub content: String,
    /// 进行时文案（「正在梳理笔记目录」），折叠态进展条直接显示。
    pub active_form: String,
    pub status: PlanStatus,
}

/// 校验并规整 `update_plan` 的入参；违规返回可读错误（调用方回送模型，既有计划不变）。
pub fn parse(args: &serde_json::Value) -> Result<Vec<PlanItem>, String> {
    let raw = args
        .get("items")
        .ok_or_else(|| "缺少 items（条目数组；提交空数组 = 清空计划）".to_string())?;
    let items: Vec<PlanItem> = serde_json::from_value(raw.clone())
        .map_err(|e| format!("items 形状不合法（每项需 content / active_form / status）：{e}"))?;
    if items.len() > MAX_ITEMS {
        return Err(format!("条目过多：{} > {MAX_ITEMS}", items.len()));
    }
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let content = item.content.trim().to_string();
        let active_form = item.active_form.trim().to_string();
        if content.is_empty() || active_form.is_empty() {
            return Err("content 与 active_form 不得为空".to_string());
        }
        if content.chars().count() > MAX_TEXT_CHARS || active_form.chars().count() > MAX_TEXT_CHARS
        {
            return Err(format!("文案过长（上限 {MAX_TEXT_CHARS} 字）"));
        }
        out.push(PlanItem {
            content,
            active_form,
            status: item.status,
        });
    }
    if out
        .iter()
        .filter(|i| i.status == PlanStatus::InProgress)
        .count()
        > 1
    {
        return Err("同一时刻至多一项 in_progress".to_string());
    }
    Ok(out)
}

pub fn definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "name": PLAN_TOOL_NAME,
        "description": "维护本次任务的计划清单（只给用户看进度，不改任何文件）。每次调用**全量替换**整个清单。三步及以上的任务开始时先建计划；开始某步前把它标 in_progress（同一时刻至多一项）、完成后立刻标 completed；全部完成后可提交空数组清空。单步问答不要建计划。",
        "parameters": {
            "type": "object",
            "properties": {
                "items": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "content": {"type": "string", "description": "祈使句，如「梳理笔记目录」"},
                            "active_form": {"type": "string", "description": "进行时，如「正在梳理笔记目录」"},
                            "status": {"type": "string", "enum": ["pending", "in_progress", "completed"]}
                        },
                        "required": ["content", "active_form", "status"]
                    }
                }
            },
            "required": ["items"]
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn item(status: &str) -> serde_json::Value {
        json!({"content":"整理标签","active_form":"正在整理标签","status":status})
    }

    #[test]
    fn accepts_valid_and_empty() {
        let ok = parse(&json!({"items":[item("completed"),item("in_progress"),item("pending")]}));
        assert_eq!(ok.unwrap().len(), 3);
        assert!(parse(&json!({"items":[]})).unwrap().is_empty());
    }

    #[test]
    fn rejects_two_in_progress() {
        let err = parse(&json!({"items":[item("in_progress"),item("in_progress")]})).unwrap_err();
        assert!(err.contains("in_progress"), "{err}");
    }

    #[test]
    fn rejects_overflow_blank_and_bad_status() {
        let many: Vec<_> = (0..21).map(|_| item("pending")).collect();
        assert!(parse(&json!({"items":many})).is_err());
        let blank = json!({"items":[{"content":"  ","active_form":"x","status":"pending"}]});
        assert!(parse(&blank).is_err());
        assert!(parse(&json!({"items":[item("done")]})).is_err());
        assert!(parse(&json!({})).is_err());
    }
}
