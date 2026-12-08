//! anthropic_messages 方言的端到端测试（change add-harness-anthropic-messages-dec08，tasks 6 / 7）：
//! 进程内起一个**合成**的 Anthropic 兼容桩端点（std::net，无外部依赖），用真实的 reqwest 客户端
//! 走完整的 请求构造 → 发送 → SSE 解析 → 错误映射 路径。桩按官方文档的规则校验请求
//! （tool_result 在前、思考块逐字节回带），不含任何真实 vault 内容或真实密钥。

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use lumir_lib::config::{test_harness, test_provider, PromptCache, ProviderPreset, WireApi};
use lumir_lib::harness::llm::{self, DiscardStreamSink, LlmClient, Request};
use lumir_lib::harness::thinking::ThinkingEffort;
use serde_json::{json, Value};

const SSE_TEXT: &str = include_str!("harness-fixtures/anthropic/text_only.sse");
const SSE_INTERLEAVED: &str =
    include_str!("harness-fixtures/anthropic/interleaved_parallel_tools.sse");

#[derive(Clone, Debug)]
struct Recorded {
    headers: Vec<(String, String)>,
    body: Value,
}

impl Recorded {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

/// 脚本化响应：(状态码, content-type, body)。按到达顺序逐个弹出；弹尽后回 500。
type Reply = (u16, &'static str, String);

fn serve(replies: Vec<Reply>) -> (String, Arc<Mutex<Vec<Recorded>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let log = recorded.clone();
    let replies = Arc::new(Mutex::new(
        replies
            .into_iter()
            .collect::<std::collections::VecDeque<_>>(),
    ));
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut request_line = String::new();
            if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
                continue;
            }
            let mut headers = Vec::new();
            let mut length = 0usize;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let line = line.trim_end().to_string();
                if line.is_empty() {
                    break;
                }
                if let Some((k, v)) = line.split_once(':') {
                    if k.eq_ignore_ascii_case("content-length") {
                        length = v.trim().parse().unwrap_or(0);
                    }
                    headers.push((k.trim().to_string(), v.trim().to_string()));
                }
            }
            let mut body = vec![0u8; length];
            reader.read_exact(&mut body).unwrap();
            let value: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            assert!(
                request_line.starts_with("POST /v1/messages "),
                "{request_line}"
            );
            log.lock().unwrap().push(Recorded {
                headers,
                body: value,
            });
            let (status, ctype, payload) = replies.lock().unwrap().pop_front().unwrap_or((
                500,
                "application/json",
                "{}".to_string(),
            ));
            let head = format!(
                "HTTP/1.1 {status} X\r\ncontent-type: {ctype}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                payload.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(payload.as_bytes());
        }
    });
    (format!("http://127.0.0.1:{port}"), recorded)
}

fn sse(body: &str) -> Reply {
    (200, "text/event-stream", body.to_string())
}

fn error_reply(status: u16, body: Value) -> Reply {
    (status, "application/json", body.to_string())
}

/// 装配 client：generic + anthropic_messages 指向桩；effort 声明按参数。
fn make_client(
    base: &str,
    api_key: &str,
    preset: ProviderPreset,
    cache: PromptCache,
) -> Box<dyn LlmClient> {
    let mut entry = test_provider(
        preset,
        api_key,
        &[("claude-synthetic", true, true, 1_000_000)],
    );
    entry.base_url = Some(base.to_string());
    entry.wire_api = WireApi::AnthropicMessages;
    entry.prompt_cache = cache;
    entry.recompute_configured();
    let config = test_harness("claude-main", entry);
    llm::client(&config, "stub-vault").expect("client")
}

fn user(text: &str) -> Value {
    json!({"role": "user", "content": [{"type": "input_text", "text": text}]})
}

fn request(input: Vec<Value>) -> Request {
    Request {
        system: "SYS".to_string(),
        input,
        tools: vec![
            json!({"type": "function", "name": "vault_read", "description": "读", "parameters": {"type": "object", "properties": {}}}),
        ],
        effort: ThinkingEffort::High,
    }
}

#[test]
fn sends_documented_headers_and_body_and_parses_the_stream() {
    let (base, recorded) = serve(vec![sse(SSE_TEXT)]);
    let mut client = make_client(
        &base,
        "synthetic-key",
        ProviderPreset::Anthropic,
        PromptCache::Auto,
    );
    let out = client.complete(&request(vec![user("你好")]), &DiscardStreamSink);
    assert_eq!(out.text, "你好，世界");
    assert!(out.error.is_none());
    let seen = recorded.lock().unwrap();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].header("x-api-key"), Some("synthetic-key"));
    assert_eq!(
        seen[0].header("anthropic-version"),
        Some(lumir_lib::harness::anthropic::ANTHROPIC_VERSION)
    );
    assert!(
        seen[0].header("authorization").is_none(),
        "不发 Authorization"
    );
    assert_eq!(seen[0].body["model"], "claude-synthetic");
    assert_eq!(seen[0].body["cache_control"], json!({"type": "ephemeral"}));
    assert_eq!(seen[0].body["thinking"]["display"], "summarized");
    assert_eq!(seen[0].body["messages"][0]["role"], "user");
}

#[test]
fn generic_with_empty_key_sends_no_key_header() {
    let (base, recorded) = serve(vec![sse(SSE_TEXT)]);
    let mut client = make_client(&base, "", ProviderPreset::Generic, PromptCache::Off);
    let out = client.complete(&request(vec![user("你好")]), &DiscardStreamSink);
    assert!(out.error.is_none());
    let seen = recorded.lock().unwrap();
    assert!(seen[0].header("x-api-key").is_none());
    assert!(seen[0].header("authorization").is_none());
    assert!(
        seen[0].body.get("cache_control").is_none(),
        "prompt_cache = off 不发缓存字段"
    );
    assert_eq!(seen[0].body["thinking"], json!({"type": "adaptive"}));
}

/// 两轮：第一轮带思考块 + 并行工具调用，第二轮请求必须逐字节回带思考块（桩侧断言）。
#[test]
fn thinking_signatures_are_echoed_back_unchanged_on_the_next_request() {
    let (base, recorded) = serve(vec![sse(SSE_INTERLEAVED), sse(SSE_TEXT)]);
    let mut client = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let first = client.complete(&request(vec![user("读 a 与 b")]), &DiscardStreamSink);
    assert_eq!(first.calls.len(), 2);
    // 与 turn 入队同一条归一路径：reasoning 项 → assistant 消息 → 调用组 → 输出组。
    let reasoning = llm::normalize_reasoning_item(first.reasoning.as_ref().unwrap());
    let input = vec![
        user("读 a 与 b"),
        reasoning,
        json!({"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": first.text}]}),
        json!({"type": "function_call", "call_id": first.calls[0].call_id, "name": "vault_read", "arguments": first.calls[0].arguments}),
        json!({"type": "function_call", "call_id": first.calls[1].call_id, "name": "vault_read", "arguments": first.calls[1].arguments}),
        json!({"type": "function_call_output", "call_id": first.calls[0].call_id, "output": "内容 A"}),
        json!({"type": "function_call_output", "call_id": first.calls[1].call_id, "output": "内容 B"}),
    ];
    let second = client.complete(&request(input), &DiscardStreamSink);
    assert!(second.error.is_none());
    let seen = recorded.lock().unwrap();
    let messages = seen[1].body["messages"].as_array().unwrap();
    let assistant = messages[1]["content"].as_array().unwrap();
    let signatures: Vec<&str> = assistant
        .iter()
        .filter(|b| b["type"] == "thinking")
        .map(|b| b["signature"].as_str().unwrap())
        .collect();
    assert_eq!(signatures, vec!["SIG-A-0004==", "SIG-B-0005=="]);
    // F9：并行结果同一条 user 消息，tool_result 在前。
    let results = messages[2]["content"].as_array().unwrap();
    assert!(results.iter().all(|b| b["type"] == "tool_result"));
    assert_eq!(results.len(), 2);
}

#[test]
fn prefix_mismatch_400_drops_thinking_once_and_keeps_dropping() {
    let mismatch = error_reply(
        400,
        json!({"type": "error", "error": {"type": "invalid_request_error", "message": "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block."}}),
    );
    let (base, recorded) = serve(vec![
        sse(SSE_INTERLEAVED),
        mismatch,
        sse(SSE_TEXT),
        sse(SSE_TEXT),
    ]);
    let mut client = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let first = client.complete(&request(vec![user("读")]), &DiscardStreamSink);
    let reasoning = llm::normalize_reasoning_item(first.reasoning.as_ref().unwrap());
    let history = |tail: Value| {
        vec![
            user("读"),
            reasoning.clone(),
            json!({"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "我先读这两个文件。"}]}),
            json!({"type": "function_call", "call_id": "toolu_synth_01", "name": "vault_read", "arguments": "{}"}),
            json!({"type": "function_call_output", "call_id": "toolu_synth_01", "output": "x"}),
            tail,
        ]
    };
    let second = client.complete(&request(history(user("继续"))), &DiscardStreamSink);
    assert!(second.error.is_none(), "兜底重发成功：{:?}", second.error);
    let diagnostics = client.take_wire_diagnostics();
    assert!(diagnostics
        .iter()
        .any(|d| d.code == "thinking_prefix_mismatch_dropped"));
    {
        let seen = recorded.lock().unwrap();
        assert_eq!(seen.len(), 3, "原请求 + 被拒 + 重发");
        assert!(serde_json::to_string(&seen[1].body)
            .unwrap()
            .contains("SIG-A-0004"));
        let resent = serde_json::to_string(&seen[2].body).unwrap();
        let has_thinking_block = seen[2].body["messages"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| {
                m["content"].as_array().is_some_and(|blocks| {
                    blocks
                        .iter()
                        .any(|b| b["type"] == "thinking" || b["type"] == "redacted_thinking")
                })
            });
        assert!(
            !has_thinking_block && !resent.contains("SIG-"),
            "重发体不含任何思考块"
        );
        assert!(
            resent.contains("我先读这两个文件。") && resent.contains("tool_use"),
            "正文与调用保留"
        );
    }
    // 下限已记在 client 上：下一次请求直接不带旧思考块，不再先 400 一次。
    let third = client.complete(&request(history(user("再继续"))), &DiscardStreamSink);
    assert!(third.error.is_none());
    let seen = recorded.lock().unwrap();
    assert_eq!(seen.len(), 4);
    assert!(!serde_json::to_string(&seen[3].body)
        .unwrap()
        .contains("SIG-"));
}

#[test]
fn cache_control_rejection_is_user_actionable_and_not_retried() {
    let rejection = error_reply(
        400,
        json!({"type": "error", "error": {"type": "invalid_request_error", "message": "cache_control: Extra inputs are not permitted"}}),
    );
    let (base, recorded) = serve(vec![rejection]);
    let mut client = make_client(&base, "k", ProviderPreset::Generic, PromptCache::Auto);
    let out = client.complete(&request(vec![user("你好")]), &DiscardStreamSink);
    let error = out.error.expect("应报错");
    assert_eq!(error.code, "harness_cache_control_rejected");
    assert!(error
        .message
        .contains("harness.providers.claude-main.prompt_cache"));
    assert!(error.message.contains("\"off\""));
    assert!(!llm::error_retryable(&error));
    assert_eq!(
        recorded.lock().unwrap().len(),
        1,
        "不自动重试、不自动关闭缓存"
    );
}

#[test]
fn official_preset_cache_rejection_is_passed_through_unchanged() {
    let rejection = error_reply(
        400,
        json!({"type": "error", "error": {"type": "invalid_request_error", "message": "cache_control: bad"}}),
    );
    let (base, _) = serve(vec![rejection]);
    let mut client = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let error = client
        .complete(&request(vec![user("x")]), &DiscardStreamSink)
        .error
        .unwrap();
    assert_eq!(
        error.code, "invalid_request_error",
        "anthropic 预设没有 off 可选，原错误原样上屏"
    );
}

#[test]
fn overloaded_and_context_overflow_are_mapped() {
    let overloaded = error_reply(
        529,
        json!({"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}, "request_id": "req_synth_1"}),
    );
    let overflow = error_reply(
        400,
        json!({"type": "error", "error": {"type": "invalid_request_error", "message": "prompt is too long: 1000001 tokens > 1000000 maximum"}}),
    );
    let (base, _) = serve(vec![overloaded, overflow]);
    let mut client = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let error = client
        .complete(&request(vec![user("x")]), &DiscardStreamSink)
        .error
        .unwrap();
    assert_eq!(error.http_status, Some(529));
    assert!(llm::error_retryable(&error));
    assert_eq!(error.request_id.as_deref(), Some("req_synth_1"));
    let error = client
        .complete(&request(vec![user("x")]), &DiscardStreamSink)
        .error
        .unwrap();
    assert!(
        error.context_overflow,
        "prompt is too long 触发自动压缩兜底"
    );
}

#[test]
fn stream_without_message_stop_is_reported_as_incomplete() {
    let truncated = "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":3,\"output_tokens\":1}}}\n\n";
    let (base, _) = serve(vec![sse(truncated)]);
    let mut client = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let error = client
        .complete(&request(vec![user("x")]), &DiscardStreamSink)
        .error
        .unwrap();
    assert_eq!(error.code, "harness_stream_incomplete");
}

/// 与 scripts/acceptance/stubs/anthropic-stub.mjs（验收桩，按官方文档规则校验请求）的交叉验证：真实 Rust
/// 客户端 ↔ node 桩。默认忽略（需要先起桩）：`node scripts/acceptance/stubs/anthropic-stub.mjs --port 4519`，
/// 再 `LUMIR_ANTHROPIC_STUB=http://127.0.0.1:4519 cargo test --test anthropic_stub -- --ignored`。
#[test]
#[ignore = "需要先起 node 桩（见注释）"]
fn client_satisfies_the_node_acceptance_stub_rules() {
    let base = std::env::var("LUMIR_ANTHROPIC_STUB").expect("LUMIR_ANTHROPIC_STUB");
    // 1) 思考块 + 并行工具往返：桩校验 tool_result 在前、思考块逐字节回带、无本地字段泄漏。
    let mut client = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let first = client.complete(
        &request(vec![user("STUB-TOOLS 列目录")]),
        &DiscardStreamSink,
    );
    assert!(first.error.is_none(), "{:?}", first.error);
    assert_eq!(first.calls.len(), 2);
    let reasoning = llm::normalize_reasoning_item(first.reasoning.as_ref().unwrap());
    let history = |tail: &str| {
        vec![
            user("STUB-TOOLS 列目录"),
            reasoning.clone(),
            json!({"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": first.text}]}),
            json!({"type": "function_call", "call_id": first.calls[0].call_id, "name": "vault_list", "arguments": first.calls[0].arguments}),
            json!({"type": "function_call", "call_id": first.calls[1].call_id, "name": "vault_list", "arguments": first.calls[1].arguments}),
            json!({"type": "function_call_output", "call_id": first.calls[0].call_id, "output": "a.md"}),
            json!({"type": "function_call_output", "call_id": first.calls[1].call_id, "output": "b.md"}),
            user(tail),
        ]
    };
    let second = client.complete(&request(history("改做别的")), &DiscardStreamSink);
    assert!(
        second.error.is_none(),
        "桩判定客户端请求违规：{:?}",
        second.error
    );
    assert!(second.text.contains("STUB-FINAL"));
    // 2) 前缀校验兜底：桩见思考块就回 F12 的 400，客户端丢弃思考块重发一次后成功。
    let third = client.complete(&request(history("STUB-MISMATCH")), &DiscardStreamSink);
    assert!(third.error.is_none(), "{:?}", third.error);
    assert!(client
        .take_wire_diagnostics()
        .iter()
        .any(|d| d.code == "thinking_prefix_mismatch_dropped"));
    // 3) 过载：第一次 529，显式重试（同文本再来一次）成功。
    let mut c2 = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let overloaded = c2.complete(&request(vec![user("STUB-OVERLOAD")]), &DiscardStreamSink);
    assert_eq!(
        overloaded.error.as_ref().and_then(|e| e.http_status),
        Some(529)
    );
    assert!(c2
        .complete(&request(vec![user("STUB-OVERLOAD")]), &DiscardStreamSink)
        .error
        .is_none());
    // 4) generic 缓存拒绝：桩对带顶层 cache_control 的请求回 400 ⇒ 点名配置键；prompt_cache=off 后正常。
    let mut c3 = make_client(&base, "k", ProviderPreset::Generic, PromptCache::Auto);
    let rejected = c3.complete(
        &request(vec![user("STUB-CACHE-REJECT")]),
        &DiscardStreamSink,
    );
    assert_eq!(
        rejected.error.unwrap().code,
        "harness_cache_control_rejected"
    );
    let mut c4 = make_client(&base, "k", ProviderPreset::Generic, PromptCache::Off);
    assert!(c4
        .complete(
            &request(vec![user("STUB-CACHE-REJECT")]),
            &DiscardStreamSink
        )
        .error
        .is_none());
    // 5) 缓存 usage 映射：带顶层字段，同前缀第二次读缓存；input 把缓存读 / 写加回。
    let mut c5 = make_client(&base, "k", ProviderPreset::Anthropic, PromptCache::Auto);
    let a = c5
        .complete(&request(vec![user("缓存探测")]), &DiscardStreamSink)
        .usage
        .unwrap();
    let b = c5
        .complete(&request(vec![user("缓存探测")]), &DiscardStreamSink)
        .usage
        .unwrap();
    // 桩的缓存状态是进程级的（前面的请求已写过），所以只断言映射口径：input = 普通 + 读 + 写。
    assert!(a.input_tokens >= a.cached_tokens + a.cache_write_tokens);
    assert!(b.cached_tokens > 0, "同前缀第二次读缓存");
    assert!(b.input_tokens >= b.cached_tokens + b.cache_write_tokens);
}
