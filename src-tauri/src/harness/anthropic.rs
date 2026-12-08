//! Anthropic Messages 方言（change add-harness-anthropic-messages-dec08，design D1–D12）。
//!
//! 会话存储形态仍是 canonical Responses item（design D5）：**items → messages 的翻译只发生在
//! [AnthropicMessagesClient::build_wire_body] 这一个构造点**，wire_body_bytes 与发送共用它，留存项不被改写。
//! 本模块的判定层（翻译、SSE 解析、usage 映射、错误改写）全是纯函数，用合成 fixture 单测钉死。
//!
//! 外部事实全部来自本轮抓取的官方文档（出处见 change 的 design.md §1，F1–F24）：
//! - 端点 {base}/v1/messages，头 x-api-key + anthropic-version（F1）；
//! - tool_result 必须在同一条 user 消息里、排在 text 之前（F9）；
//! - 思考块带 signature，回放必须原样、不得重排或漏掉中间项（F11）；
//! - usage 的 input_tokens 只含最后一个缓存断点之后的部分（F6）。

use std::io::BufRead;

use serde_json::{json, Value};

use crate::commands::CommandError;
use crate::config::PromptCache;

use super::events::StreamSink;
use super::llm::{
    apply_stream_end, client_error_kind, is_overflow, parse_request_id, pump_sse,
    request_id_from_headers, truncate_error_body, FailureKind, LlmClient, ProtocolPreset, Request,
    StreamEnd, ToolCall, TurnError, TurnOutput, Usage, WireDiagnostic,
};

/// anthropic-version 请求头的取值（design D3，单一写值处）。官方文档要求必须发送、推荐最新版（F1）。
pub const ANTHROPIC_VERSION: &str = "2026-10-21";

/// 前缀校验失败（思考块与当前 system / tools 不匹配）的稳定文案片段（F12）。
const PREFIX_MISMATCH_NEEDLE: &str = "bound to a different conversation";

/// 诊断 code（design D14）。
pub const DIAG_FOREIGN_REASONING: &str = "foreign_reasoning_dropped";
pub const DIAG_PREFIX_MISMATCH: &str = "thinking_prefix_mismatch_dropped";
const DIAG_DANGLING_TOOL_USE: &str = "dangling_tool_use";
const DIAG_INVALID_TOOL_ARGUMENTS: &str = "invalid_tool_arguments";
const DIAG_ORPHAN_OUTPUT: &str = "orphan_function_call_output";

// ---------------------------------------------------------------------------
// canonical reasoning 项的 anthropic 载荷（design D6）
// ---------------------------------------------------------------------------

/// reasoning 项里承载 Anthropic 思考块的键。
pub const ANTHROPIC_KEY: &str = "anthropic";

/// 发送边界剥除（design D6「跨方言」）：Responses / chat 方言发送前对 reasoning 项去掉 anthropic
/// 载荷；剥完既无 summary / content / encrypted_content 的 reasoning 项直接不发。
/// 对不带该键的项是恒等（既有 fixture 逐字节不变）。
pub fn strip_anthropic_payload(items: &mut Vec<Value>) {
    let carries = |item: &Value| {
        item.get("type").and_then(|t| t.as_str()) == Some("reasoning")
            && item.get(ANTHROPIC_KEY).is_some()
    };
    if !items.iter().any(carries) {
        return;
    }
    items.retain_mut(|item| {
        if !carries(item) {
            return true;
        }
        if let Some(map) = item.as_object_mut() {
            map.remove(ANTHROPIC_KEY);
        }
        let has = |key: &str| {
            item.get(key)
                .and_then(|v| v.as_array())
                .is_some_and(|parts| !parts.is_empty())
        };
        let encrypted = item
            .get("encrypted_content")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.is_empty());
        has("summary") || has("content") || encrypted
    });
}

/// 一个待回放的思考块（canonical 载荷里的一项，已按 at 定位）。
struct ThinkingBlock {
    at: usize,
    block: Value,
}

/// 从 reasoning 项取回放用思考块。无 anthropic 载荷 ⇒ None（外来 reasoning）；载荷在场但没有任何
/// 合法块 ⇒ Some(空表)。块只保留 API 字段（type / thinking+signature / data），去掉本地的 at。
fn thinking_blocks_of(item: &Value) -> Option<Vec<ThinkingBlock>> {
    let blocks = item.get(ANTHROPIC_KEY)?.get("blocks")?.as_array()?;
    let mut out = Vec::new();
    for block in blocks {
        let at = block.get("at").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        match block.get("type").and_then(|t| t.as_str()) {
            Some("thinking") => {
                let signature = block
                    .get("signature")
                    .and_then(|s| s.as_str())
                    .unwrap_or("");
                // 无签名的思考块回放必 400（design D6），载荷里本不该有，防御性跳过。
                if signature.is_empty() {
                    continue;
                }
                let thinking = block.get("thinking").and_then(|s| s.as_str()).unwrap_or("");
                out.push(ThinkingBlock {
                    at,
                    block: json!({"type": "thinking", "thinking": thinking, "signature": signature}),
                });
            }
            Some("redacted_thinking") => {
                if let Some(data) = block.get("data").and_then(|s| s.as_str()) {
                    out.push(ThinkingBlock {
                        at,
                        block: json!({"type": "redacted_thinking", "data": data}),
                    });
                }
            }
            _ => {}
        }
    }
    Some(out)
}

// ---------------------------------------------------------------------------
// items → messages（design D5 的唯一翻译点）
// ---------------------------------------------------------------------------

fn item_type(item: &Value) -> Option<&str> {
    item.get("type").and_then(|t| t.as_str())
}

fn string_field(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string()
}

fn content_text(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter_map(|part| part.get("text").and_then(|t| t.as_str()))
            .collect(),
        _ => String::new(),
    }
}

/// data URL → (media_type, base64 数据)。只接受 base64 形态（design 非目标：不做 URL 图片源）。
fn parse_data_url(url: &str) -> Option<(String, String)> {
    let rest = url.strip_prefix("data:")?;
    let (meta, data) = rest.split_once(',')?;
    let media = meta.strip_suffix(";base64")?;
    if media.is_empty() || data.is_empty() {
        return None;
    }
    Some((media.to_string(), data.to_string()))
}

/// user 消息内容 → Anthropic 内容块。空文本块丢弃（空文本会被拒）；input_image（展开后是 data URL）
/// 译为 base64 图片源；无法解析的图片 ⇒ Err（不静默缺图）。
fn user_blocks(content: &Value) -> Result<Vec<Value>, CommandError> {
    let mut blocks = Vec::new();
    match content {
        Value::String(text) => {
            if !text.is_empty() {
                blocks.push(json!({"type": "text", "text": text}));
            }
        }
        Value::Array(parts) => {
            for part in parts {
                if item_type(part) == Some("input_image") {
                    let url = part.get("image_url").and_then(|v| v.as_str()).unwrap_or("");
                    let Some((media_type, data)) = parse_data_url(url) else {
                        return Err(CommandError::new(
                            "harness_image_read_failed",
                            "图片附件不是可发送的 base64 data URL，已停止发送（不会静默丢图）",
                        )
                        .param("reason", "not a base64 data URL"));
                    };
                    blocks.push(json!({
                        "type": "image",
                        "source": {"type": "base64", "media_type": media_type, "data": data},
                    }));
                } else if let Some(text) = part.get("text").and_then(|t| t.as_str()) {
                    if !text.is_empty() {
                        blocks.push(json!({"type": "text", "text": text}));
                    }
                }
            }
        }
        _ => {}
    }
    Ok(blocks)
}

/// 把 [reasoning 项们 + 正文 + tool_use 们] 合成一条 assistant 消息的内容：思考块按 at 插回
/// [text?, tool_use…] 序列（at 超出序列长度 ⇒ 追加到末尾）。
fn assistant_content(thinking: Vec<ThinkingBlock>, body: Vec<Value>) -> Vec<Value> {
    let mut out = Vec::with_capacity(thinking.len() + body.len());
    let mut pending: Vec<ThinkingBlock> = thinking;
    for (position, block) in body.into_iter().enumerate() {
        let (now, later): (Vec<_>, Vec<_>) = pending.into_iter().partition(|t| t.at <= position);
        out.extend(now.into_iter().map(|t| t.block));
        pending = later;
        out.push(block);
    }
    out.extend(pending.into_iter().map(|t| t.block));
    out
}

/// 一条正在组装的消息。
struct Message {
    role: &'static str,
    blocks: Vec<Value>,
}

fn push_user_blocks(messages: &mut Vec<Message>, blocks: Vec<Value>) {
    if blocks.is_empty() {
        return;
    }
    // 相邻 user 消息显式合并（API 本就会合并，F10）：让「tool_result 在前」可由本地断言判定。
    if let Some(last) = messages.last_mut() {
        if last.role == "user" {
            last.blocks.extend(blocks);
            return;
        }
    }
    messages.push(Message {
        role: "user",
        blocks,
    });
}

/// 翻译输入的「待定响应段」：reasoning 项 + 正文，等待后续的 function_call 组或收口。
#[derive(Default)]
struct Pending {
    thinking: Vec<ThinkingBlock>,
    text: Option<String>,
}

impl Pending {
    /// 无调用收口：思考块 + 正文合成一条 assistant 消息。只有思考块、没有正文 ⇒ 整条省略
    /// （思考块可以整体省略，design D5 / U12）。
    fn flush(&mut self, messages: &mut Vec<Message>) {
        let thinking = std::mem::take(&mut self.thinking);
        let text = self.text.take();
        let Some(text) = text else {
            return;
        };
        let body = vec![json!({"type": "text", "text": text})];
        messages.push(Message {
            role: "assistant",
            blocks: assistant_content(thinking, body),
        });
    }
}

/// items → messages（design D5）。输入是**展开图片引用之后**的 canonical item 数组；返回 messages 与
/// 翻译期诊断。`thinking_floor`：下标小于它的 reasoning 项不带思考块（design D10 的「思考下限」）。
///
/// `pub` 只为单测与跨方言恢复测试（纯函数、不起 HTTP）。
pub fn anthropic_messages(
    items: &[Value],
    thinking_floor: usize,
) -> Result<(Vec<Value>, Vec<WireDiagnostic>), CommandError> {
    let mut messages: Vec<Message> = Vec::new();
    let mut diagnostics: Vec<WireDiagnostic> = Vec::new();
    let mut pending = Pending::default();
    let mut foreign_reasoning = 0usize;
    let mut index = 0;
    while index < items.len() {
        let item = &items[index];
        match item_type(item) {
            Some("reasoning") => {
                if index >= thinking_floor {
                    match thinking_blocks_of(item) {
                        Some(blocks) => pending.thinking.extend(blocks),
                        None => foreign_reasoning += 1,
                    }
                }
                index += 1;
            }
            Some("function_call") => {
                // 一个响应段的 N 个调用是连续项（canonical：calls 组 → outputs 组）。
                let mut calls: Vec<(String, String, String)> = Vec::new();
                while index < items.len() && item_type(&items[index]) == Some("function_call") {
                    let call = &items[index];
                    calls.push((
                        string_field(call, "call_id"),
                        string_field(call, "name"),
                        string_field(call, "arguments"),
                    ));
                    index += 1;
                }
                let mut outputs: Vec<(String, String)> = Vec::new();
                while index < items.len()
                    && item_type(&items[index]) == Some("function_call_output")
                {
                    outputs.push((
                        string_field(&items[index], "call_id"),
                        string_field(&items[index], "output"),
                    ));
                    index += 1;
                }
                let mut tool_uses: Vec<Value> = Vec::new();
                let mut hosted: Vec<String> = Vec::new();
                for (call_id, name, arguments) in &calls {
                    if !outputs.iter().any(|(id, _)| id == call_id) {
                        diagnostics.push(WireDiagnostic {
                            code: DIAG_DANGLING_TOOL_USE,
                            call_id: call_id.clone(),
                            message: format!(
                                "历史里的 function_call（{name}）没有配对的 function_call_output，anthropic 方言翻译时已丢弃"
                            ),
                        });
                        continue;
                    }
                    let input = if arguments.trim().is_empty() {
                        json!({})
                    } else {
                        match serde_json::from_str::<Value>(arguments) {
                            Ok(value) if value.is_object() => value,
                            _ => {
                                diagnostics.push(WireDiagnostic {
                                    code: DIAG_INVALID_TOOL_ARGUMENTS,
                                    call_id: call_id.clone(),
                                    message: format!(
                                        "历史里 function_call（{name}）的 arguments 不是 JSON 对象，已按空对象发送"
                                    ),
                                });
                                json!({})
                            }
                        }
                    };
                    tool_uses.push(
                        json!({"type": "tool_use", "id": call_id, "name": name, "input": input}),
                    );
                    hosted.push(call_id.clone());
                }
                let thinking = std::mem::take(&mut pending.thinking);
                let text = pending.text.take();
                if tool_uses.is_empty() {
                    // 全部调用悬空：此前的正文仍是真实内容，按普通 assistant 消息收口。
                    pending.thinking = thinking;
                    pending.text = text;
                    pending.flush(&mut messages);
                    for (output_id, _) in &outputs {
                        diagnostics.push(orphan_output(output_id));
                    }
                    continue;
                }
                let mut body: Vec<Value> = Vec::new();
                if let Some(text) = text {
                    body.push(json!({"type": "text", "text": text}));
                }
                body.extend(tool_uses);
                messages.push(Message {
                    role: "assistant",
                    blocks: assistant_content(thinking, body),
                });
                // tool_result 按调用顺序、排在该 user 消息的最前（F9）。
                let mut results: Vec<Value> = Vec::new();
                for (call_id, _, _) in &calls {
                    if !hosted.contains(call_id) {
                        continue;
                    }
                    let output = outputs
                        .iter()
                        .find(|(id, _)| id == call_id)
                        .map(|(_, output)| output.as_str())
                        .unwrap_or("");
                    let mut result = json!({"type": "tool_result", "tool_use_id": call_id});
                    if !output.is_empty() {
                        result["content"] = Value::String(output.to_string());
                    }
                    results.push(result);
                }
                for (output_id, _) in &outputs {
                    if !hosted.contains(output_id) {
                        diagnostics.push(orphan_output(output_id));
                    }
                }
                push_user_blocks(&mut messages, results);
            }
            Some("function_call_output") => {
                // 没有前置调用组的孤立输出。
                pending.flush(&mut messages);
                diagnostics.push(orphan_output(&string_field(item, "call_id")));
                index += 1;
            }
            _ => {
                match item.get("role").and_then(|r| r.as_str()) {
                    Some("user") => {
                        pending.flush(&mut messages);
                        let blocks = user_blocks(item.get("content").unwrap_or(&Value::Null))?;
                        push_user_blocks(&mut messages, blocks);
                    }
                    Some("assistant") => {
                        let text = content_text(item.get("content").unwrap_or(&Value::Null));
                        if !text.is_empty() {
                            // 非 canonical 的连续 assistant 消息：前一条先收口，不丢内容。
                            if pending.text.is_some() {
                                pending.flush(&mut messages);
                            }
                            pending.text = Some(text);
                        }
                    }
                    Some("system") => {
                        // canonical 现不产生 mid-history system 项；防御性按 user 文本处理。
                        pending.flush(&mut messages);
                        let text = content_text(item.get("content").unwrap_or(&Value::Null));
                        if !text.is_empty() {
                            push_user_blocks(
                                &mut messages,
                                vec![json!({"type": "text", "text": text})],
                            );
                        }
                    }
                    _ => {}
                }
                index += 1;
            }
        }
    }
    pending.flush(&mut messages);
    if foreign_reasoning > 0 {
        diagnostics.push(WireDiagnostic {
            code: DIAG_FOREIGN_REASONING,
            call_id: String::new(),
            message: format!(
                "历史里有 {foreign_reasoning} 条非 Anthropic 来源的 reasoning 项（无 signature），anthropic 方言翻译时已丢弃；留存项未改写"
            ),
        });
    }
    let messages = messages
        .into_iter()
        .map(|m| json!({"role": m.role, "content": m.blocks}))
        .collect();
    Ok((messages, diagnostics))
}

fn orphan_output(call_id: &str) -> WireDiagnostic {
    WireDiagnostic {
        code: DIAG_ORPHAN_OUTPUT,
        call_id: call_id.to_string(),
        message: format!(
            "历史里的 function_call_output（{call_id}）没有配对的 function_call，anthropic 方言翻译时已丢弃"
        ),
    }
}

/// Responses 形态的工具定义 {type:"function", name, description, parameters} → Anthropic 形态
/// {name, description, input_schema}（design D4）。
fn anthropic_tool_definition(tool: &Value) -> Value {
    let mut out = json!({
        "name": tool.get("name").cloned().unwrap_or(Value::Null),
        "input_schema": tool
            .get("parameters")
            .cloned()
            .unwrap_or_else(|| json!({"type": "object", "properties": {}})),
    });
    if let Some(description) = tool.get("description").filter(|d| d.is_string()) {
        out["description"] = description.clone();
    }
    out
}

// ---------------------------------------------------------------------------
// 客户端
// ---------------------------------------------------------------------------

/// 装配参数（`llm::network_client` 构造；不含 http client 之外的可变状态）。
pub struct AnthropicParams {
    pub http: reqwest::blocking::Client,
    pub endpoint: String,
    pub api_key: String,
    pub model: String,
    pub effort_supported: bool,
    /// anthropic 预设带 display:"summarized"；generic 不带（design D4）。
    pub display_summarized: bool,
    pub prompt_cache: PromptCache,
    pub max_tokens: u32,
    pub vault_id: String,
    pub preset: &'static ProtocolPreset,
    /// provider id（缓存拒绝文案点名配置键用，design D7）。
    pub provider: String,
    /// 缓存字段是否可由用户关闭（generic 为真，anthropic 预设为假）：决定拒绝文案是否改写。
    pub cache_switchable: bool,
}

pub struct AnthropicMessagesClient {
    p: AnthropicParams,
    thinking_floor: usize,
    diagnostics: Vec<WireDiagnostic>,
}

impl AnthropicMessagesClient {
    pub fn new(p: AnthropicParams) -> Self {
        Self {
            p,
            thinking_floor: 0,
            diagnostics: Vec::new(),
        }
    }

    /// 构造实际发送体（wire 展开 + items→messages 翻译 + 参数），发送与发送量计量**共用这一份**
    /// （单一真源）。`floor` 是本次使用的思考下限。
    fn build_wire_body(
        &self,
        request: &Request,
        floor: usize,
    ) -> Result<(Value, Vec<WireDiagnostic>), CommandError> {
        let input = super::attachments::expand_image_refs(&request.input, &self.p.vault_id)?;
        let (messages, diagnostics) = anthropic_messages(&input, floor)?;
        // 发往 provider 的最后一条消息必须是 user（4.6+ 型号拒绝预填，F10）：本地报错而不是发出。
        if messages
            .last()
            .and_then(|m| m.get("role"))
            .and_then(|r| r.as_str())
            != Some("user")
        {
            return Err(CommandError::new(
                "harness_internal_error",
                "翻译后的请求历史不是以 user 消息收尾，已停止发送（Anthropic 拒绝预填的 assistant 末条）",
            ));
        }
        let mut body = json!({
            "model": self.p.model,
            "max_tokens": self.p.max_tokens,
            "stream": true,
            "messages": messages,
        });
        if !request.system.is_empty() {
            body["system"] = Value::String(request.system.clone());
        }
        if !request.tools.is_empty() {
            body["tools"] = Value::Array(
                request
                    .tools
                    .iter()
                    .map(anthropic_tool_definition)
                    .collect(),
            );
        }
        // 思考（design D4）：只有模型声明 effort 能力才发；档位沿用既有 Low / High / Max 三档原名。
        if self.p.effort_supported {
            let mut thinking = json!({"type": "adaptive"});
            if self.p.display_summarized {
                thinking["display"] = json!("summarized");
            }
            body["thinking"] = thinking;
            body["output_config"] = json!({"effort": request.effort.as_str()});
        }
        // 缓存（design D7，Alex 2026-12-08）：顶层自动缓存字段；MUST NOT 有块级 cache_control。
        if self.p.prompt_cache == PromptCache::Auto {
            body["cache_control"] = json!({"type": "ephemeral"});
        }
        Ok((body, diagnostics))
    }

    fn send(&self, body: &Value) -> Result<reqwest::blocking::Response, CommandError> {
        let mut request = self
            .p
            .http
            .post(&self.p.endpoint)
            .header("anthropic-version", ANTHROPIC_VERSION);
        // 空 Key（generic，design Q9）⇒ 不发 x-api-key。
        if !self.p.api_key.trim().is_empty() {
            request = request.header("x-api-key", self.p.api_key.trim());
        }
        request.json(body).send().map_err(|e| {
            CommandError::new("harness_network_failed", format!("LLM 请求发送失败：{e}"))
                .param("reason", e.to_string())
        })
    }

    fn complete_inner(
        &mut self,
        request: &Request,
        sink: &dyn StreamSink,
    ) -> Result<TurnOutput, CommandError> {
        let (body, diagnostics) = self.build_wire_body(request, self.thinking_floor)?;
        self.diagnostics = diagnostics;
        let response = self.send(&body)?;
        let status = response.status();
        if status.is_success() {
            return Ok(parse_anthropic_sse(response, self.p.preset, sink));
        }
        let header_request_id = request_id_from_headers(response.headers());
        let text = response.text().unwrap_or_default();
        let error = self.http_error(status.as_u16(), header_request_id.clone(), &text);
        // 思考块前缀校验失败兜底（design D10）：丢弃全部思考块重发一次，不用 beta 头。
        if is_prefix_mismatch(&error) && request_has_thinking(&request.input, self.thinking_floor) {
            let floor = request.input.len();
            let (retry_body, retry_diagnostics) = self.build_wire_body(request, floor)?;
            self.thinking_floor = floor;
            self.diagnostics = retry_diagnostics;
            self.diagnostics.push(WireDiagnostic {
                code: DIAG_PREFIX_MISMATCH,
                call_id: String::new(),
                message: format!(
                    "端点以前缀校验失败拒绝了思考块（{}），已丢弃全部思考块重发一次",
                    error.message
                ),
            });
            let retry = self.send(&retry_body)?;
            let retry_status = retry.status();
            if retry_status.is_success() {
                return Ok(parse_anthropic_sse(retry, self.p.preset, sink));
            }
            let retry_request_id = request_id_from_headers(retry.headers());
            let retry_text = retry.text().unwrap_or_default();
            return Ok(TurnOutput {
                error: Some(self.http_error(retry_status.as_u16(), retry_request_id, &retry_text)),
                ..Default::default()
            });
        }
        Ok(TurnOutput {
            error: Some(error),
            ..Default::default()
        })
    }

    fn http_error(&self, status: u16, header_request_id: Option<String>, text: &str) -> TurnError {
        let rewrite = if self.p.cache_switchable && self.p.prompt_cache == PromptCache::Auto {
            Some(self.p.provider.as_str())
        } else {
            None
        };
        anthropic_http_error(
            self.p.preset,
            status,
            header_request_id,
            text,
            rewrite,
            &self.p.api_key,
        )
    }
}

impl LlmClient for AnthropicMessagesClient {
    fn model(&self) -> Option<&str> {
        Some(&self.p.model)
    }

    fn complete(&mut self, request: &Request, sink: &dyn StreamSink) -> TurnOutput {
        match self.complete_inner(request, sink) {
            Ok(output) => output,
            // 网络层失败 / 附件展开失败 / 本地不变量失败等没有 HTTP 面的错误。
            Err(e) => TurnOutput {
                error: Some(
                    TurnError::new(
                        e.code.clone(),
                        e.message.clone(),
                        is_overflow(self.p.preset, &e.code, &e.message),
                    )
                    .with_kind(client_error_kind(&e)),
                ),
                ..Default::default()
            },
        }
    }

    /// 发送量计量：与发送共用 [Self::build_wire_body]（同一份构造，MUST NOT 各拼一套）。
    fn wire_body_bytes(&self, request: &Request) -> Option<u64> {
        let (body, _) = self
            .build_wire_body(request, self.thinking_floor)
            .map_err(|e| eprintln!("lumir: harness 发送量计量跳过（构造失败）：{e}"))
            .ok()?;
        serde_json::to_vec(&body)
            .map_err(|e| eprintln!("lumir: harness 发送量计量跳过（序列化失败）：{e}"))
            .ok()
            .map(|bytes| bytes.len() as u64)
    }

    fn take_wire_diagnostics(&mut self) -> Vec<WireDiagnostic> {
        std::mem::take(&mut self.diagnostics)
    }

    fn set_thinking_floor(&mut self, floor: usize) {
        self.thinking_floor = floor;
    }
}

/// 请求历史里（下限之后）是否有 anthropic 思考块可丢——没有就不值得重发。
fn request_has_thinking(items: &[Value], floor: usize) -> bool {
    items.iter().enumerate().any(|(index, item)| {
        index >= floor
            && item_type(item) == Some("reasoning")
            && thinking_blocks_of(item).is_some_and(|blocks| !blocks.is_empty())
    })
}

fn is_prefix_mismatch(error: &TurnError) -> bool {
    error.http_status == Some(400)
        && (error.message.contains(PREFIX_MISMATCH_NEEDLE)
            || error
                .raw_body
                .as_deref()
                .is_some_and(|body| body.contains(PREFIX_MISMATCH_NEEDLE)))
}

/// 非 2xx 响应 → [TurnError]（design D9）：错误体按 Anthropic 形状解析（error.type 作 code），
/// request id 取头 request-id、体内顶层 request_id 兜底（F14）。`cache_rewrite` 为 Some(provider id)
/// 时，4xx 且错误指向 cache_control ⇒ 改写为点名配置键的人话文案（design D7；不自动重试）。
pub(super) fn anthropic_http_error(
    preset: &ProtocolPreset,
    status: u16,
    header_request_id: Option<String>,
    text: &str,
    cache_rewrite: Option<&str>,
    api_key: &str,
) -> TurnError {
    let (raw_body, body_truncated) = truncate_error_body(text);
    let parsed = serde_json::from_str::<Value>(text).ok().and_then(|value| {
        let error = value.get("error")?;
        let code = error
            .get("type")
            .and_then(|t| t.as_str())
            .unwrap_or("harness_http_error");
        let message = error
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("未知错误");
        Some((code.to_string(), message.to_string()))
    });
    let (code, message) = parsed.unwrap_or_else(|| {
        let ellipsis = if body_truncated { "…" } else { "" };
        (
            "harness_http_error".to_string(),
            format!("HTTP {status}: {raw_body}{ellipsis}"),
        )
    });
    let context_overflow = is_overflow(preset, &code, &message);
    // 缓存拒绝兜底（design D7）：用 `TurnError::new` 的**字面量 code** 构造——error-text 门禁据此
    // 识别构造点，ERROR_COPY（D1144）才有对应条目（en 界面不回落中文）。message 保留含 provider id
    // 与端点原文的完整人话（日志 / 留存读它）；面板上屏取 ERROR_COPY 的固定文案（事件载荷没有
    // params 通道，因此固定文案写 <provider id> 占位说明而不是具体 id）。
    let rewritten = cache_rewrite.filter(|_| {
        (400..500).contains(&status)
            && (message.to_lowercase().contains("cache_control")
                || raw_body.to_lowercase().contains("cache_control"))
    });
    let (code, message, context_overflow, params) = match rewritten {
        Some(provider) => {
            // 端点原文：限长 + 抹掉 Key 原文（端点回显请求内容时可能带出它）。
            let detail = cap_and_redact(&message, api_key, CACHE_DETAIL_MAX_CHARS);
            let error = TurnError::new(
                "harness_cache_control_rejected",
                format!(
                    "端点拒绝了请求里的缓存字段（cache_control）。请在 config.json 里把 harness.providers.{provider}.prompt_cache 设为 \"off\" 后重试（缺省为 auto）。端点原始错误：{detail}"
                ),
                false,
            )
            // 上屏文案（ERROR_COPY D1144）的两个占位：具体 provider id 与端点原文（评审 r2 P2-2）。
            .with_params([("provider", provider.to_string()), ("detail", detail)]);
            (error.code, error.message, false, error.params)
        }
        None => (code, message, context_overflow, Default::default()),
    };
    TurnError {
        context_overflow,
        code,
        message,
        kind: FailureKind::HttpNon2xx(status),
        http_status: Some(status),
        raw_body: Some(raw_body),
        body_truncated,
        request_id: header_request_id.or_else(|| parse_request_id(text)),
        params,
    }
}

/// 缓存拒绝文案里端点原文的长度上限（字符；超出截断并加省略号）。
const CACHE_DETAIL_MAX_CHARS: usize = 300;

/// 把端点原文压成可上屏的一行：抹掉 API Key 原文（≥8 字符才抹，避免误伤短串）、折叠空白与
/// 控制字符、按字符数截断。纯函数，单测钉死。
fn cap_and_redact(text: &str, api_key: &str, max_chars: usize) -> String {
    let mut out = text.to_string();
    let key = api_key.trim();
    if key.len() >= 8 {
        out = out.replace(key, "<redacted-key>");
    }
    let flat: String = out
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let flat = flat.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() > max_chars {
        let head: String = flat.chars().take(max_chars).collect();
        format!("{head}…")
    } else {
        flat
    }
}

// ---------------------------------------------------------------------------
// SSE 解析（F3 / F4 / F5）
// ---------------------------------------------------------------------------

enum Block {
    Text,
    Thinking {
        text: String,
        signature: String,
        text_before: bool,
        calls_before: usize,
    },
    ToolUse {
        id: String,
        name: String,
        json: String,
        start_input: Option<Value>,
    },
    /// 本方言不消费的块（server tool 等；v1 不启用）。
    Skip,
}

struct ThinkingRecord {
    block: Value,
    text_before: bool,
    calls_before: usize,
}

#[derive(Default)]
struct UsageAcc {
    seen: bool,
    input: u64,
    cache_read: u64,
    cache_creation: u64,
    output: u64,
}

impl UsageAcc {
    /// 逐字段取**最新非空**覆盖（message_delta 的计数是累计值，F5；缺键保留旧值）。
    fn merge(&mut self, usage: &Value) {
        let take = |key: &str, slot: &mut u64| {
            if let Some(value) = usage.get(key).and_then(|v| v.as_u64()) {
                *slot = value;
                true
            } else {
                false
            }
        };
        let mut any = false;
        any |= take("input_tokens", &mut self.input);
        any |= take("cache_read_input_tokens", &mut self.cache_read);
        any |= take("cache_creation_input_tokens", &mut self.cache_creation);
        any |= take("output_tokens", &mut self.output);
        self.seen |= any;
    }

    /// design D8：input_tokens 加回两项缓存读数，与既有两方言「含缓存命中的总输入」口径对齐。
    fn into_usage(self) -> Option<Usage> {
        self.seen.then_some(Usage {
            input_tokens: self.input + self.cache_read + self.cache_creation,
            cached_tokens: self.cache_read,
            output_tokens: self.output,
            cache_write_tokens: self.cache_creation,
        })
    }
}

#[derive(Default)]
struct StreamState {
    blocks: std::collections::BTreeMap<u64, Block>,
    text: String,
    reasoning_deltas: Vec<String>,
    thinking: Vec<ThinkingRecord>,
    calls: Vec<ToolCall>,
    tool_started: usize,
    usage: UsageAcc,
    stop_reason: Option<String>,
    stop_category: Option<String>,
    error: Option<TurnError>,
    terminal_seen: bool,
}

/// 流内 error 事件的稳定类别归一（design D9）：overloaded / api / timeout ⇒ transient；
/// rate_limit_error 无 details.error_code ⇒ transient、带 error_code（额度上限）⇒ permanent；
/// 其余 ⇒ permanent。provider 原始 type 只在这里出现一次。
fn anthropic_failure_kind(error: &Value) -> FailureKind {
    match error.get("type").and_then(|t| t.as_str()) {
        Some("overloaded_error") | Some("api_error") | Some("timeout_error") => {
            FailureKind::StreamReportedTransient
        }
        Some("rate_limit_error") => {
            let capped = error
                .get("details")
                .and_then(|d| d.get("error_code"))
                .is_some_and(|c| !c.is_null());
            if capped {
                FailureKind::StreamReportedPermanent
            } else {
                FailureKind::StreamReportedTransient
            }
        }
        _ => FailureKind::StreamReportedPermanent,
    }
}

impl StreamState {
    /// 处理一帧；返回 true 表示终态（不再读流）。
    fn handle(
        &mut self,
        event: &str,
        data: &str,
        preset: &ProtocolPreset,
        sink: &dyn StreamSink,
    ) -> bool {
        let data = data.trim();
        if data.is_empty() {
            return false;
        }
        let Ok(value) = serde_json::from_str::<Value>(data) else {
            return false; // keep-alive / 非 JSON 帧
        };
        let kind = value.get("type").and_then(|t| t.as_str()).unwrap_or(event);
        match kind {
            "message_start" => {
                if let Some(usage) = value.get("message").and_then(|m| m.get("usage")) {
                    self.usage.merge(usage);
                }
            }
            "content_block_start" => self.block_start(&value, sink),
            "content_block_delta" => self.block_delta(&value, sink),
            "content_block_stop" => self.block_stop(&value),
            "message_delta" => {
                if let Some(delta) = value.get("delta") {
                    if let Some(reason) = delta.get("stop_reason").and_then(|r| r.as_str()) {
                        self.stop_reason = Some(reason.to_string());
                    }
                    if let Some(category) = delta
                        .get("stop_details")
                        .and_then(|d| d.get("category"))
                        .and_then(|c| c.as_str())
                    {
                        self.stop_category = Some(category.to_string());
                    }
                }
                if let Some(usage) = value.get("usage") {
                    self.usage.merge(usage);
                }
            }
            "message_stop" => {
                self.terminal_seen = true;
                return true;
            }
            "error" => {
                let error = value
                    .get("error")
                    .filter(|e| !e.is_null())
                    .unwrap_or(&value);
                let code = error
                    .get("type")
                    .and_then(|t| t.as_str())
                    .unwrap_or("harness_stream_error");
                let message = error
                    .get("message")
                    .and_then(|m| m.as_str())
                    .unwrap_or("流式错误");
                self.error = Some(
                    TurnError::new(code, message, is_overflow(preset, code, message))
                        .with_kind(anthropic_failure_kind(error)),
                );
                self.terminal_seen = true;
                return true;
            }
            // ping 与未知事件类型：容忍（F3）。
            _ => {}
        }
        false
    }

    fn block_start(&mut self, value: &Value, sink: &dyn StreamSink) {
        let Some(index) = value.get("index").and_then(|i| i.as_u64()) else {
            return;
        };
        let Some(block) = value.get("content_block") else {
            return;
        };
        let started = match block.get("type").and_then(|t| t.as_str()) {
            Some("text") => {
                if let Some(text) = block.get("text").and_then(|t| t.as_str()) {
                    if !text.is_empty() {
                        self.text.push_str(text);
                        sink.text_delta(text);
                    }
                }
                Block::Text
            }
            Some("thinking") => Block::Thinking {
                text: block
                    .get("thinking")
                    .and_then(|t| t.as_str())
                    .unwrap_or("")
                    .to_string(),
                signature: block
                    .get("signature")
                    .and_then(|t| t.as_str())
                    .unwrap_or("")
                    .to_string(),
                text_before: !self.text.is_empty(),
                calls_before: self.tool_started,
            },
            Some("redacted_thinking") => {
                // 整块到达、无 delta（F4）：立即成块。
                let data = block.get("data").and_then(|d| d.as_str()).unwrap_or("");
                self.thinking.push(ThinkingRecord {
                    block: json!({"type": "redacted_thinking", "data": data}),
                    text_before: !self.text.is_empty(),
                    calls_before: self.tool_started,
                });
                Block::Skip
            }
            Some("tool_use") => {
                self.tool_started += 1;
                Block::ToolUse {
                    id: block
                        .get("id")
                        .and_then(|t| t.as_str())
                        .unwrap_or("")
                        .to_string(),
                    name: block
                        .get("name")
                        .and_then(|t| t.as_str())
                        .unwrap_or("")
                        .to_string(),
                    json: String::new(),
                    start_input: block
                        .get("input")
                        .filter(|v| v.as_object().is_some_and(|o| !o.is_empty()))
                        .cloned(),
                }
            }
            _ => Block::Skip,
        };
        self.blocks.insert(index, started);
    }

    fn block_delta(&mut self, value: &Value, sink: &dyn StreamSink) {
        let Some(index) = value.get("index").and_then(|i| i.as_u64()) else {
            return;
        };
        let Some(delta) = value.get("delta") else {
            return;
        };
        let Some(block) = self.blocks.get_mut(&index) else {
            return;
        };
        match (delta.get("type").and_then(|t| t.as_str()), block) {
            (Some("text_delta"), Block::Text) => {
                if let Some(text) = delta.get("text").and_then(|t| t.as_str()) {
                    if !text.is_empty() {
                        self.text.push_str(text);
                        sink.text_delta(text);
                    }
                }
            }
            (Some("thinking_delta"), Block::Thinking { text, .. }) => {
                if let Some(piece) = delta.get("thinking").and_then(|t| t.as_str()) {
                    if !piece.is_empty() {
                        text.push_str(piece);
                        self.reasoning_deltas.push(piece.to_string());
                        sink.reasoning_delta(piece);
                    }
                }
            }
            (Some("signature_delta"), Block::Thinking { signature, .. }) => {
                if let Some(piece) = delta.get("signature").and_then(|t| t.as_str()) {
                    signature.push_str(piece);
                }
            }
            (Some("input_json_delta"), Block::ToolUse { json, .. }) => {
                if let Some(piece) = delta.get("partial_json").and_then(|t| t.as_str()) {
                    json.push_str(piece);
                }
            }
            _ => {}
        }
    }

    fn block_stop(&mut self, value: &Value) {
        let Some(index) = value.get("index").and_then(|i| i.as_u64()) else {
            return;
        };
        match self.blocks.remove(&index) {
            Some(Block::Thinking {
                text,
                signature,
                text_before,
                calls_before,
            }) => {
                // 没有 signature 的思考块（在途停止切断等）不回放（design D6）。
                if !signature.is_empty() {
                    self.thinking.push(ThinkingRecord {
                        block: json!({"type": "thinking", "thinking": text, "signature": signature}),
                        text_before,
                        calls_before,
                    });
                }
            }
            Some(Block::ToolUse {
                id,
                name,
                json,
                start_input,
            }) => {
                let arguments = if !json.trim().is_empty() {
                    json
                } else if let Some(input) = start_input {
                    input.to_string()
                } else {
                    "{}".to_string()
                };
                self.calls.push(ToolCall {
                    call_id: id,
                    name,
                    arguments,
                });
            }
            _ => {}
        }
    }

    fn finish(mut self) -> TurnOutput {
        // 思考块 → canonical reasoning 项（design D6）：at = 其前的 canonical 非思考块个数。
        let has_text = !self.text.is_empty();
        let mut summary = String::new();
        let blocks: Vec<Value> = self
            .thinking
            .iter()
            .map(|rec| {
                let at = usize::from(has_text && rec.text_before) + rec.calls_before;
                let mut block = rec.block.clone();
                if let Some(text) = block.get("thinking").and_then(|t| t.as_str()) {
                    summary.push_str(text);
                }
                block["at"] = json!(at);
                block
            })
            .collect();
        let reasoning = if blocks.is_empty() {
            None
        } else {
            let mut item = json!({"type": "reasoning"});
            if !summary.is_empty() {
                item["summary"] = json!([{"type": "summary_text", "text": summary}]);
            }
            item[ANTHROPIC_KEY] = json!({"blocks": blocks});
            Some(item)
        };
        // stop_reason 映射（design D9）：refusal / pause_turn 是错误，其余按正常完成。
        if self.error.is_none() {
            match self.stop_reason.as_deref() {
                Some("refusal") => {
                    let detail = self
                        .stop_category
                        .as_deref()
                        .map(|c| format!("（类别：{c}）"))
                        .unwrap_or_default();
                    self.error = Some(
                        TurnError::new(
                            "harness_refusal",
                            format!("模型拒绝了该请求{detail}"),
                            false,
                        )
                        .with_kind(FailureKind::StreamReportedPermanent),
                    );
                }
                Some("pause_turn") => {
                    self.error = Some(
                        TurnError::new(
                            "harness_pause_turn_unsupported",
                            "端点返回了 pause_turn（只有服务端工具会产生），本版本不启用服务端工具",
                            false,
                        )
                        .with_kind(FailureKind::Protocol),
                    );
                }
                _ => {}
            }
        }
        TurnOutput {
            text: self.text,
            reasoning,
            reasoning_deltas: self.reasoning_deltas,
            calls: self.calls,
            usage: self.usage.into_usage(),
            error: self.error,
            stop_reason: self.stop_reason,
        }
    }
}

fn parse_anthropic_sse(
    response: reqwest::blocking::Response,
    preset: &ProtocolPreset,
    sink: &dyn StreamSink,
) -> TurnOutput {
    parse_anthropic_sse_reader(std::io::BufReader::new(response), preset, sink)
}

/// Anthropic SSE 的读循环（与 transport 解耦，单测传合成字节流）。终态只由 message_stop /
/// error 事件置位；无终态 EOF 归 StreamMissingTerminal、读错误归 StreamTransport（既有归一）。
pub fn parse_anthropic_sse_reader<R: BufRead + Send + 'static>(
    reader: R,
    preset: &ProtocolPreset,
    sink: &dyn StreamSink,
) -> TurnOutput {
    let mut state = StreamState::default();
    let end: StreamEnd = pump_sse(reader, sink, |event, data| {
        state.handle(event, data, preset, sink)
    });
    let terminal_seen = state.terminal_seen;
    let mut output = state.finish();
    apply_stream_end(&mut output, end, terminal_seen);
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ProviderPreset;
    use crate::harness::llm::{chat_messages, normalize_reasoning_item, protocol_preset};
    use crate::harness::thinking::ThinkingEffort;
    use std::sync::Mutex;

    #[derive(Default)]
    struct TestSink {
        text: Mutex<Vec<String>>,
        reasoning: Mutex<Vec<String>>,
    }

    impl StreamSink for TestSink {
        fn text_delta(&self, delta: &str) {
            self.text.lock().unwrap().push(delta.to_string());
        }
        fn reasoning_delta(&self, delta: &str) {
            self.reasoning.lock().unwrap().push(delta.to_string());
        }
        fn aborted(&self) -> bool {
            false
        }
    }

    macro_rules! fixture {
        ($name:expr) => {
            include_str!(concat!("../../tests/harness-fixtures/anthropic/", $name))
        };
    }

    fn parse(text: &str) -> (TurnOutput, TestSink) {
        let sink = TestSink::default();
        let output = parse_anthropic_sse_reader(
            std::io::Cursor::new(text.as_bytes().to_vec()),
            protocol_preset(ProviderPreset::Anthropic),
            &sink,
        );
        (output, sink)
    }

    fn blocks(output: &TurnOutput) -> Vec<Value> {
        output.reasoning.as_ref().unwrap()[ANTHROPIC_KEY]["blocks"]
            .as_array()
            .unwrap()
            .clone()
    }

    // ---- SSE 解析 ----

    #[test]
    fn text_only_stream_streams_text_and_maps_usage() {
        let (out, sink) = parse(fixture!("text_only.sse"));
        assert_eq!(out.text, "你好，世界");
        assert_eq!(*sink.text.lock().unwrap(), vec!["你好", "，世界"]);
        assert!(out.error.is_none() && out.calls.is_empty() && out.reasoning.is_none());
        assert_eq!(out.stop_reason.as_deref(), Some("end_turn"));
        // message_delta 的累计 output_tokens 覆盖 message_start 的初值（F5）。
        let usage = out.usage.unwrap();
        assert_eq!(
            (usage.input_tokens, usage.cached_tokens, usage.output_tokens),
            (25, 0, 15)
        );
    }

    #[test]
    fn thinking_block_keeps_signature_and_usage_adds_cache_back() {
        let (out, sink) = parse(fixture!("thinking_signature.sse"));
        let b = blocks(&out);
        assert_eq!(b.len(), 1);
        assert_eq!(
            b[0],
            json!({"type": "thinking", "thinking": "先算 1071 与 462 的最大公约数。", "signature": "SIG-SYNTH-0001==", "at": 0})
        );
        assert_eq!(
            sink.reasoning.lock().unwrap().join(""),
            "先算 1071 与 462 的最大公约数。"
        );
        assert_eq!(
            out.reasoning_deltas.join(""),
            "先算 1071 与 462 的最大公约数。"
        );
        assert_eq!(
            out.reasoning.as_ref().unwrap()["summary"][0]["text"],
            "先算 1071 与 462 的最大公约数。"
        );
        // design D8：input = 100 + 900(read) + 50(creation)；cached = read；write = creation。
        let usage = out.usage.unwrap();
        assert_eq!(usage.input_tokens, 1050);
        assert_eq!(usage.cached_tokens, 900);
        assert_eq!(usage.cache_write_tokens, 50);
        assert_eq!(usage.output_tokens, 40);
    }

    #[test]
    fn omitted_display_block_is_kept_with_empty_text() {
        let (out, sink) = parse(fixture!("thinking_omitted.sse"));
        let b = blocks(&out);
        assert_eq!(b[0]["thinking"], "");
        assert_eq!(b[0]["signature"], "SIG-OMITTED-0002==");
        assert!(sink.reasoning.lock().unwrap().is_empty());
        assert!(out.reasoning.as_ref().unwrap().get("summary").is_none());
    }

    #[test]
    fn redacted_thinking_arrives_whole() {
        let (out, _) = parse(fixture!("redacted_thinking.sse"));
        assert_eq!(
            blocks(&out)[0],
            json!({"type": "redacted_thinking", "data": "REDACTED-SYNTH-0003==", "at": 0})
        );
        assert_eq!(out.text, "继续。");
    }

    #[test]
    fn interleaved_thinking_and_parallel_tools_keep_positions() {
        let (out, _) = parse(fixture!("interleaved_parallel_tools.sse"));
        assert_eq!(out.text, "我先读这两个文件。");
        assert_eq!(out.calls.len(), 2);
        assert_eq!(out.calls[0].call_id, "toolu_synth_01");
        assert_eq!(out.calls[0].arguments, "{\"path\":\"a.md\"}");
        assert_eq!(out.calls[1].arguments, "{\"path\":\"b.md\"}");
        let b = blocks(&out);
        // canonical 序列 [text, tool_use1, tool_use2]：A 在最前（at 0），B 在 tool_use1 与 tool_use2 之间（at 2）。
        assert_eq!(
            (b[0]["at"].as_u64(), b[1]["at"].as_u64()),
            (Some(0), Some(2))
        );
        assert_eq!(out.stop_reason.as_deref(), Some("tool_use"));
        assert_eq!(out.usage.unwrap().input_tokens, 200 + 1800);
    }

    #[test]
    fn tool_without_arguments_gets_empty_object() {
        let (out, _) = parse(fixture!("noargs_tool.sse"));
        assert_eq!(out.calls[0].arguments, "{}");
    }

    #[test]
    fn stream_error_event_is_classified() {
        let (out, _) = parse(fixture!("error_overloaded.sse"));
        assert_eq!(out.text, "半截");
        let error = out.error.unwrap();
        assert_eq!(error.code, "overloaded_error");
        assert_eq!(error.kind, FailureKind::StreamReportedTransient);
        let (out, _) = parse(fixture!("error_rate_limit_capped.sse"));
        assert_eq!(
            out.error.unwrap().kind,
            FailureKind::StreamReportedPermanent
        );
    }

    #[test]
    fn refusal_and_max_tokens_stop_reasons() {
        let (out, _) = parse(fixture!("refusal.sse"));
        let error = out.error.unwrap();
        assert_eq!(error.code, "harness_refusal");
        assert!(error.message.contains("synthetic_policy"));
        assert_eq!(out.text, "无法协助。");
        let (out, _) = parse(fixture!("max_tokens.sse"));
        assert!(out.error.is_none());
        assert_eq!(out.stop_reason.as_deref(), Some("max_tokens"));
    }

    #[test]
    fn cut_thinking_block_without_signature_is_not_replayed() {
        let (out, _) = parse(fixture!("cut_in_thinking.sse"));
        assert!(out.reasoning.is_none(), "无签名思考块不得进入回放项");
        assert_eq!(out.reasoning_deltas, vec!["想到一半"]);
        assert_eq!(out.error.unwrap().kind, FailureKind::StreamMissingTerminal);
    }

    // ---- items → messages ----

    fn user(text: &str) -> Value {
        json!({"role": "user", "content": [{"type": "input_text", "text": text}]})
    }

    fn assistant(text: &str) -> Value {
        json!({"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": text}]})
    }

    fn call(id: &str, name: &str, args: &str) -> Value {
        json!({"type": "function_call", "call_id": id, "name": name, "arguments": args})
    }

    fn output(id: &str, out: &str) -> Value {
        json!({"type": "function_call_output", "call_id": id, "output": out})
    }

    /// 取解析 fixture 产出的 reasoning 项（经与入队同一条归一）。
    fn canonical_reasoning(name_fixture: &str) -> Value {
        let (out, _) = parse(name_fixture);
        normalize_reasoning_item(&out.reasoning.unwrap())
    }

    fn api_blocks(message: &Value) -> Vec<Value> {
        message["content"].as_array().unwrap().clone()
    }

    #[test]
    fn signature_round_trips_byte_for_byte_through_translation() {
        let reasoning = canonical_reasoning(fixture!("interleaved_parallel_tools.sse"));
        let items = vec![
            user("读 a 与 b"),
            reasoning,
            assistant("我先读这两个文件。"),
            call("toolu_synth_01", "vault_read", "{\"path\":\"a.md\"}"),
            call("toolu_synth_02", "vault_read", "{\"path\":\"b.md\"}"),
            output("toolu_synth_01", "内容 A"),
            output("toolu_synth_02", "内容 B"),
        ];
        let (messages, diagnostics) = anthropic_messages(&items, 0).unwrap();
        assert!(diagnostics.is_empty());
        assert_eq!(messages.len(), 3);
        let a = api_blocks(&messages[1]);
        // 思考块原位回放，且只含 API 字段（at 是本地定位字段，不发给 provider）。
        assert_eq!(
            a[0],
            json!({"type": "thinking", "thinking": "需要读两个文件。", "signature": "SIG-A-0004=="})
        );
        assert_eq!(a[1]["type"], "text");
        assert_eq!(a[2]["type"], "tool_use");
        assert_eq!(a[2]["id"], "toolu_synth_01");
        assert_eq!(
            a[3],
            json!({"type": "thinking", "thinking": "第二个文件。", "signature": "SIG-B-0005=="})
        );
        assert_eq!(a[4]["input"], json!({"path": "b.md"}));
        // 并行结果同一条 user 消息、tool_result 依序（F9）。
        let r = api_blocks(&messages[2]);
        assert_eq!(messages[2]["role"], "user");
        assert_eq!(
            r[0],
            json!({"type": "tool_result", "tool_use_id": "toolu_synth_01", "content": "内容 A"})
        );
        assert_eq!(r[1]["tool_use_id"], "toolu_synth_02");
    }

    #[test]
    fn steer_text_merges_after_tool_results_and_last_message_is_user() {
        let items = vec![
            user("开始"),
            call("c1", "vault_read", "{}"),
            output("c1", "未执行"),
            user("改做别的"),
        ];
        let (messages, _) = anthropic_messages(&items, 0).unwrap();
        assert_eq!(messages.len(), 3);
        let last = api_blocks(&messages[2]);
        assert_eq!(last[0]["type"], "tool_result");
        assert_eq!(last[1], json!({"type": "text", "text": "改做别的"}));
        assert_eq!(messages[2]["role"], "user");
    }

    #[test]
    fn dangling_and_orphan_items_are_dropped_with_diagnostics() {
        let items = vec![
            user("q"),
            assistant("先说一句"),
            call("c1", "vault_read", "{}"),
            user("继续"),
            output("zzz", "孤立输出"),
        ];
        let (messages, diagnostics) = anthropic_messages(&items, 0).unwrap();
        let codes: Vec<&str> = diagnostics.iter().map(|d| d.code).collect();
        assert!(codes.contains(&"dangling_tool_use"));
        assert!(codes.contains(&"orphan_function_call_output"));
        // 悬空调用丢弃后，此前的正文仍作为普通 assistant 消息保留。
        assert_eq!(messages[1]["role"], "assistant");
        assert_eq!(api_blocks(&messages[1])[0]["text"], "先说一句");
        assert!(!serde_json::to_string(&messages)
            .unwrap()
            .contains("tool_use"));
    }

    #[test]
    fn foreign_reasoning_is_dropped_once_and_floor_skips_old_thinking() {
        let foreign = json!({"type": "reasoning", "summary": [{"type": "summary_text", "text": "kimi 思考"}], "encrypted_content": "xx"});
        let own = canonical_reasoning(fixture!("thinking_signature.sse"));
        let items = vec![
            user("a"),
            foreign.clone(),
            assistant("r1"),
            user("b"),
            own.clone(),
            assistant("r2"),
            user("c"),
        ];
        let (messages, diagnostics) = anthropic_messages(&items, 0).unwrap();
        assert_eq!(
            diagnostics
                .iter()
                .filter(|d| d.code == "foreign_reasoning_dropped")
                .count(),
            1
        );
        assert!(!serde_json::to_string(&messages)
            .unwrap()
            .contains("kimi 思考"));
        assert_eq!(api_blocks(&messages[3])[0]["signature"], "SIG-SYNTH-0001==");
        // 思考下限在 own 之后：own 的思考块不再带（design D10）。
        let (floored, _) = anthropic_messages(&items, 5).unwrap();
        assert_eq!(api_blocks(&floored[3]).len(), 1);
        assert_eq!(api_blocks(&floored[3])[0]["type"], "text");
    }

    #[test]
    fn thinking_only_assistant_message_is_omitted() {
        let own = canonical_reasoning(fixture!("thinking_omitted.sse"));
        let items = vec![user("a"), own, user("b")];
        let (messages, _) = anthropic_messages(&items, 0).unwrap();
        // 相邻 user 合并，整条只含思考块的 assistant 消息省略（design D5 / U12）。
        assert_eq!(messages.len(), 1);
        assert_eq!(api_blocks(&messages[0]).len(), 2);
    }

    #[test]
    fn tool_arguments_and_results_edge_cases() {
        let items = vec![
            user("q"),
            call("c1", "vault_list", ""),
            call("c2", "vault_read", "not json"),
            output("c1", ""),
            output("c2", "x"),
        ];
        let (messages, diagnostics) = anthropic_messages(&items, 0).unwrap();
        let uses = api_blocks(&messages[1]);
        assert_eq!(uses[0]["input"], json!({}));
        assert_eq!(uses[1]["input"], json!({}));
        assert!(diagnostics
            .iter()
            .any(|d| d.code == "invalid_tool_arguments" && d.call_id == "c2"));
        let results = api_blocks(&messages[2]);
        assert!(
            results[0].get("content").is_none(),
            "空输出省略 content（可选字段，F9）"
        );
        assert_eq!(results[1]["content"], "x");
    }

    #[test]
    fn images_become_base64_blocks_and_bad_images_fail_loudly() {
        let ok = json!({"role": "user", "content": [
            {"type": "input_text", "text": "看图"},
            {"type": "input_image", "image_url": "data:image/png;base64,QUJD"},
        ]});
        let (messages, _) = anthropic_messages(&[ok], 0).unwrap();
        let b = api_blocks(&messages[0]);
        assert_eq!(
            b[1],
            json!({"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "QUJD"}})
        );
        let bad = json!({"role": "user", "content": [{"type": "input_image", "image_url": "https://example.invalid/x.png"}]});
        let err = anthropic_messages(&[bad], 0).unwrap_err();
        assert_eq!(err.code, "harness_image_read_failed");
    }

    // ---- 跨方言剥除 ----

    #[test]
    fn strip_removes_payload_but_is_identity_without_it() {
        let own = canonical_reasoning(fixture!("thinking_signature.sse"));
        let omitted = canonical_reasoning(fixture!("thinking_omitted.sse"));
        let plain =
            json!({"type": "reasoning", "summary": [{"type": "summary_text", "text": "s"}]});
        let mut items = vec![user("q"), own, omitted, plain.clone(), assistant("a")];
        strip_anthropic_payload(&mut items);
        // 带摘要的保留 summary、去掉 anthropic；只有签名无摘要的整项不发；无该键的原样。
        assert_eq!(items.len(), 4);
        assert!(items.iter().all(|i| i.get(ANTHROPIC_KEY).is_none()));
        assert_eq!(
            items[1]["summary"][0]["text"],
            "先算 1071 与 462 的最大公约数。"
        );
        assert_eq!(items[2], plain);
        let before = vec![user("q"), plain, assistant("a")];
        let mut same = before.clone();
        strip_anthropic_payload(&mut same);
        assert_eq!(same, before);
    }

    #[test]
    fn chat_dialect_only_reads_summary_text_of_anthropic_reasoning() {
        let own = canonical_reasoning(fixture!("thinking_signature.sse"));
        let items = vec![user("q"), own, assistant("答案")];
        let (messages, _) = chat_messages("sys", &items);
        let text = serde_json::to_string(&messages).unwrap();
        assert!(
            text.contains("先算 1071"),
            "summary 文本折成 reasoning_content"
        );
        assert!(!text.contains("SIG-SYNTH") && !text.contains(ANTHROPIC_KEY));
    }

    #[test]
    fn normalize_keeps_anthropic_payload_verbatim() {
        let own = canonical_reasoning(fixture!("interleaved_parallel_tools.sse"));
        assert_eq!(normalize_reasoning_item(&own), own, "归一幂等且不剥签名");
        assert_eq!(own[ANTHROPIC_KEY]["blocks"][1]["signature"], "SIG-B-0005==");
    }

    // ---- 工具名与 schema（tasks 2.9）----

    /// 全部注册工具（读写 / 定时 / Web / task）的名字匹配 Anthropic 的 ^[a-zA-Z0-9_-]{1,128}$（F9），
    /// 且都能译成 {name, input_schema}。不匹配者在这里（注册期）暴露，而不是发送期 400。
    #[test]
    fn every_registered_tool_name_is_valid_for_anthropic() {
        let valid = |name: &str| {
            (1..=128).contains(&name.len())
                && name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        };
        let mut all = crate::harness::tools::definitions();
        all.extend(crate::harness::tools::cron_definitions());
        all.extend(crate::harness::web::definitions());
        assert!(all.len() >= 10, "注册表应非空：{}", all.len());
        for tool in &all {
            let name = tool["name"].as_str().expect("工具必有名字");
            assert!(
                valid(name),
                "工具名 {name} 不符合 Anthropic 的 ^[a-zA-Z0-9_-]{{1,128}}$"
            );
            let converted = anthropic_tool_definition(tool);
            assert_eq!(converted["name"], tool["name"]);
            assert!(converted["input_schema"].is_object(), "{name}");
            assert!(converted.get("parameters").is_none() && converted.get("type").is_none());
        }
        assert!(valid("task"), "子代理委派工具 task");
    }

    // ---- 请求体 ----

    fn client(preset: ProviderPreset, effort: bool, cache: PromptCache) -> AnthropicMessagesClient {
        AnthropicMessagesClient::new(AnthropicParams {
            http: reqwest::blocking::Client::new(),
            endpoint: "http://127.0.0.1:1/v1/messages".to_string(),
            api_key: "k".to_string(),
            model: "claude-synthetic".to_string(),
            effort_supported: effort,
            display_summarized: preset == ProviderPreset::Anthropic,
            prompt_cache: cache,
            max_tokens: 32_000,
            vault_id: "v".to_string(),
            preset: protocol_preset(preset),
            provider: "claude-main".to_string(),
            cache_switchable: preset != ProviderPreset::Anthropic,
        })
    }

    fn request(tools: Vec<Value>) -> Request {
        Request {
            system: "SYS".to_string(),
            input: vec![user("你好")],
            tools,
            effort: ThinkingEffort::High,
        }
    }

    fn tool() -> Value {
        json!({"type": "function", "name": "vault_read", "description": "读", "parameters": {"type": "object", "properties": {}}})
    }

    #[test]
    fn official_body_shape_has_cache_thinking_and_no_forbidden_fields() {
        let c = client(ProviderPreset::Anthropic, true, PromptCache::Auto);
        let (body, _) = c.build_wire_body(&request(vec![tool()]), 0).unwrap();
        assert_eq!(body["max_tokens"], 32_000);
        assert_eq!(body["stream"], true);
        assert_eq!(body["system"], "SYS");
        assert_eq!(
            body["thinking"],
            json!({"type": "adaptive", "display": "summarized"})
        );
        assert_eq!(body["output_config"], json!({"effort": "high"}));
        assert_eq!(body["cache_control"], json!({"type": "ephemeral"}));
        assert_eq!(
            body["tools"][0],
            json!({"name": "vault_read", "description": "读", "input_schema": {"type": "object", "properties": {}}})
        );
        for forbidden in [
            "tool_choice",
            "temperature",
            "top_p",
            "top_k",
            "stop_sequences",
            "metadata",
        ] {
            assert!(body.get(forbidden).is_none(), "{forbidden}");
        }
        // 块级 cache_control 一律没有（Alex 2026-12-08 裁决第 3 条）：只顶层一处。
        let text = serde_json::to_string(&body).unwrap();
        assert_eq!(text.matches("cache_control").count(), 1);
    }

    #[test]
    fn generic_body_omits_display_and_follows_prompt_cache() {
        let on = client(ProviderPreset::Generic, true, PromptCache::Auto);
        let (body, _) = on.build_wire_body(&request(vec![]), 0).unwrap();
        assert_eq!(body["thinking"], json!({"type": "adaptive"}));
        assert_eq!(body["cache_control"], json!({"type": "ephemeral"}));
        assert!(
            body.get("tools").is_none(),
            "空工具集省略 tools（压缩与命名调用）"
        );
        let off = client(ProviderPreset::Generic, false, PromptCache::Off);
        let (body, _) = off.build_wire_body(&request(vec![]), 0).unwrap();
        assert!(body.get("cache_control").is_none());
        assert!(body.get("thinking").is_none() && body.get("output_config").is_none());
    }

    #[test]
    fn history_must_end_with_user() {
        let c = client(ProviderPreset::Generic, false, PromptCache::Off);
        let mut r = request(vec![]);
        r.input = vec![user("q"), assistant("a")];
        let err = c.build_wire_body(&r, 0).unwrap_err();
        assert_eq!(err.code, "harness_internal_error");
    }

    // ---- 错误映射 ----

    #[test]
    fn http_errors_follow_anthropic_shape() {
        let preset = protocol_preset(ProviderPreset::Anthropic);
        let overflow = r#"{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 1000001 tokens > 1000000 maximum"},"request_id":"req_body_1"}"#;
        let e = anthropic_http_error(preset, 400, Some("req_header_1".into()), overflow, None, "");
        assert!(e.context_overflow);
        assert_eq!(e.code, "invalid_request_error");
        assert_eq!(e.request_id.as_deref(), Some("req_header_1"), "头优先");
        let e = anthropic_http_error(preset, 400, None, overflow, None, "");
        assert_eq!(e.request_id.as_deref(), Some("req_body_1"), "体内兜底");
        let overloaded =
            r#"{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#;
        let e = anthropic_http_error(preset, 529, None, overloaded, None, "");
        assert_eq!(e.kind, FailureKind::HttpNon2xx(529));
        assert!(crate::harness::llm::error_retryable(&e));
        let too_large = r#"{"type":"error","error":{"type":"request_too_large","message":"Request exceeds the maximum allowed number of bytes."}}"#;
        assert!(anthropic_http_error(preset, 413, None, too_large, None, "").context_overflow);
        let e = anthropic_http_error(preset, 502, None, "<html>bad gateway</html>", None, "");
        assert_eq!(e.code, "harness_http_error");
    }

    #[test]
    fn cache_control_rejection_names_the_config_key_without_retry_semantics() {
        let preset = protocol_preset(ProviderPreset::Generic);
        let body = r#"{"type":"error","error":{"type":"invalid_request_error","message":"Unknown field: cache_control"}}"#;
        let e = anthropic_http_error(preset, 400, None, body, Some("minimax-m4"), "");
        assert_eq!(e.code, "harness_cache_control_rejected");
        assert!(e
            .message
            .contains("harness.providers.minimax-m4.prompt_cache"));
        assert!(e.message.contains("\"off\""));
        assert!(
            e.message.contains("Unknown field: cache_control"),
            "附端点原文"
        );
        assert!(!crate::harness::llm::error_retryable(&e), "不自动重试");
        // body 里提到而 message 没提到也算；与 cache_control 无关的 400 不改写；预设（None）不改写。
        let only_body = r#"{"type":"error","error":{"type":"invalid_request_error","message":"bad request"},"detail":"cache_control not allowed"}"#;
        assert_eq!(
            anthropic_http_error(preset, 400, None, only_body, Some("p"), "").code,
            "harness_cache_control_rejected"
        );
        let unrelated = r#"{"type":"error","error":{"type":"invalid_request_error","message":"max_tokens too big"}}"#;
        assert_eq!(
            anthropic_http_error(preset, 400, None, unrelated, Some("p"), "").code,
            "invalid_request_error"
        );
        assert_eq!(
            anthropic_http_error(preset, 400, None, body, None, "").code,
            "invalid_request_error"
        );
        assert_eq!(
            anthropic_http_error(preset, 500, None, body, Some("p"), "").code,
            "invalid_request_error",
            "5xx 不改写"
        );
    }

    /// 评审 r2 P2-2：缓存拒绝错误带 {provider, detail} 两个文案参数（前端 D1144 的占位），
    /// detail 是端点原文——限长、抹掉 Key；其它 code 恒无 params（事件形态不变）。
    #[test]
    fn cache_control_rejection_carries_provider_and_detail_params() {
        let preset = protocol_preset(ProviderPreset::Generic);
        let body = r#"{"type":"error","error":{"type":"invalid_request_error","message":"cache_control: Extra inputs are not permitted"}}"#;
        let e = anthropic_http_error(preset, 400, None, body, Some("minimax-m4"), "");
        assert_eq!(
            e.params.get("provider").map(String::as_str),
            Some("minimax-m4")
        );
        assert_eq!(
            e.params.get("detail").map(String::as_str),
            Some("cache_control: Extra inputs are not permitted"),
            "detail = 端点原文"
        );
        assert_eq!(e.params.len(), 2, "只有这两个参数");
        // Key 原文被抹掉（端点回显请求内容时可能带出它），长度被截断。
        let echo = r#"{"type":"error","error":{"type":"invalid_request_error","message":"bad cache_control near synthetic-secret-key-12345 end"}}"#;
        let e = anthropic_http_error(
            preset,
            400,
            None,
            echo,
            Some("p"),
            "synthetic-secret-key-12345",
        );
        assert!(!e.params["detail"].contains("synthetic-secret-key-12345"));
        assert!(e.params["detail"].contains("<redacted-key>"));
        assert!(!e.message.contains("synthetic-secret-key-12345"));
        let long = format!(
            r#"{{"type":"error","error":{{"type":"invalid_request_error","message":"cache_control {}"}}}}"#,
            "x".repeat(2000)
        );
        let e = anthropic_http_error(preset, 400, None, &long, Some("p"), "");
        assert_eq!(
            e.params["detail"].chars().count(),
            CACHE_DETAIL_MAX_CHARS + 1,
            "截断到上限加省略号"
        );
        assert!(e.params["detail"].ends_with('…'));
        // 换行 / 控制字符折成一行。
        assert_eq!(cap_and_redact("a\nb\t c", "", 50), "a b c");
        // 非改写路径：params 恒空；预设（rewrite = None）亦然。
        let plain = anthropic_http_error(preset, 400, None, body, None, "");
        assert!(plain.params.is_empty());
        let other = anthropic_http_error(
            preset,
            529,
            None,
            r#"{"error":{"type":"overloaded_error","message":"Overloaded"}}"#,
            Some("p"),
            "",
        );
        assert!(other.params.is_empty());
        // 事件形态：带 params 的错误在 error 事件里多一个 params 键；不带的逐字节不变。
        let event = crate::harness::events::error_for_turn(&e, Some(3));
        assert_eq!(event["params"]["provider"], "p");
        assert_eq!(event["code"], "harness_cache_control_rejected");
        let plain_event = crate::harness::events::error_for_turn(&plain, None);
        assert!(plain_event.get("params").is_none());
        assert_eq!(
            plain_event,
            crate::harness::events::error(&plain.code, &plain.message),
            "无参数的 code 事件形态与改动前逐字节相同"
        );
    }

    #[test]
    fn prefix_mismatch_is_recognized_by_stable_fragment() {
        let preset = protocol_preset(ProviderPreset::Anthropic);
        let body = r#"{"type":"error","error":{"type":"invalid_request_error","message":"messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to \"drop_block\"."}}"#;
        let e = anthropic_http_error(preset, 400, None, body, None, "");
        assert!(is_prefix_mismatch(&e));
        let other = anthropic_http_error(preset, 400, None, overflow_text(), None, "");
        assert!(!is_prefix_mismatch(&other));
    }

    fn overflow_text() -> &'static str {
        r#"{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long"}}"#
    }
}
