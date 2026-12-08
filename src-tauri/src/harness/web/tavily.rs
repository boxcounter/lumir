//! Tavily Web 适配器（change add-harness-web-tavily-dec08）。
//!
//! 与 DeepSeek 适配器并列，共享 `provider.rs` 的同一 HTTP 驱动（重试 / 超时 / 预算 / 脱敏只有
//! 一份）；差异只在请求形状、响应解析与错误体形状。生产端点恒为官方常量
//! `https://api.tavily.com`，生产构造器不接受 endpoint / 能力参数。

use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::StatusCode;

use super::budget;
use super::output::{
    FetchProvenance, WebEnvelope, WebErrorCode, WebFetchMode, WebOperation, WebProviderIdentity,
    WebSource,
};
use super::preflight::PreflightError;
use super::provider::{
    execute_plan, fetch_source, optional_string, required_string, AttemptSpec, ParseFetchError,
    ProviderCore, ProviderFailure, ProviderPlan, WebBackoff, WebProviderRequest,
};

pub const TAVILY_ENDPOINT: &str = "https://api.tavily.com";

/// 生产 Tavily 的 Fetch 能力：Extract 原生支持按 query 选段（query + chunks_per_source）。
pub const TAVILY_FETCH_MODES: &[WebFetchMode] = &[WebFetchMode::Full, WebFetchMode::SelectedChunks];

/// 验收装配的合成 Key（只在测试 / acceptance-web 构建里可见；不是真实凭据）。
#[cfg(any(test, feature = "acceptance-web"))]
pub const TAVILY_ACCEPTANCE_API_KEY: &str = "acceptance-only-tavily-key";

const SEARCH_ATTEMPT_TIMEOUT: Duration = Duration::from_secs(30);
const FETCH_ATTEMPT_TIMEOUT: Duration = Duration::from_secs(45);
const SEARCH_TOTAL_TIMEOUT: Duration = Duration::from_secs(100);
const FETCH_TOTAL_TIMEOUT: Duration = Duration::from_secs(150);
/// Extract 的**服务端**超时（Tavily 的 timeout 字段）。比本地 attempt 超时（45s）小 5 秒：
/// 慢页面先由 Tavily 自己超时并回 failed_results（映射为 web_empty_content + provider message），
/// 而不是撞本地 deadline 得到不可重试的 web_timeout（P3-3）。
const EXTRACT_TIMEOUT_SECONDS: u8 = 40;
const CHUNKS_PER_SOURCE: u8 = 3;

pub struct TavilyWebProvider {
    core: ProviderCore,
    #[cfg(any(test, feature = "acceptance-web"))]
    resolve: Option<(String, std::net::SocketAddr)>,
}

impl TavilyWebProvider {
    /// 生产装配：官方端点 + 用户 Tavily Key；provider id 是固定后端标识。
    pub fn official(api_key: impl Into<String>) -> Self {
        Self {
            core: ProviderCore {
                display_name: "Tavily",
                identity: WebProviderIdentity {
                    provider: "tavily".to_string(),
                    provider_id: "tavily".to_string(),
                },
                endpoint: TAVILY_ENDPOINT.to_string(),
                api_key: api_key.into(),
            },
            #[cfg(any(test, feature = "acceptance-web"))]
            resolve: None,
        }
    }

    /// 验收装配：合成 endpoint（仅测试 / `acceptance-web` 构建有本构造器）。
    #[cfg(any(test, feature = "acceptance-web"))]
    pub fn with_endpoint_for_test(endpoint: &str) -> Self {
        Self {
            core: ProviderCore {
                display_name: "Tavily",
                identity: WebProviderIdentity {
                    provider: "tavily".to_string(),
                    provider_id: "tavily".to_string(),
                },
                endpoint: endpoint.trim_end_matches('/').to_string(),
                api_key: TAVILY_ACCEPTANCE_API_KEY.to_string(),
            },
            resolve: None,
        }
    }

    #[cfg(any(test, feature = "acceptance-web"))]
    pub fn with_resolved_endpoint_for_test(
        endpoint: &str,
        host: &str,
        addr: std::net::SocketAddr,
    ) -> Self {
        let mut provider = Self::with_endpoint_for_test(endpoint);
        provider.resolve = Some((host.to_string(), addr));
        provider
    }

    pub fn endpoint(&self) -> &str {
        &self.core.endpoint
    }

    pub fn identity(&self) -> WebProviderIdentity {
        self.core.identity.clone()
    }

    pub fn fetch_modes(&self) -> &[WebFetchMode] {
        TAVILY_FETCH_MODES
    }

    pub fn total_timeout(&self, operation: WebOperation) -> Duration {
        match operation {
            WebOperation::Search => SEARCH_TOTAL_TIMEOUT,
            WebOperation::Fetch => FETCH_TOTAL_TIMEOUT,
        }
    }

    pub fn execute(
        self: &Arc<Self>,
        request: WebProviderRequest,
        aborted: Arc<dyn Fn() -> bool + Send + Sync>,
        backoff: Arc<dyn WebBackoff>,
    ) -> WebEnvelope {
        let deadline = Instant::now() + self.total_timeout(request.operation());
        self.execute_until(request, aborted, backoff, deadline)
    }

    pub fn execute_until(
        self: &Arc<Self>,
        request: WebProviderRequest,
        aborted: Arc<dyn Fn() -> bool + Send + Sync>,
        backoff: Arc<dyn WebBackoff>,
        total_deadline: Instant,
    ) -> WebEnvelope {
        execute_plan(self.clone(), request, aborted, backoff, total_deadline)
    }
}

impl ProviderPlan for TavilyWebProvider {
    fn core(&self) -> &ProviderCore {
        &self.core
    }

    fn fetch_modes(&self) -> &[WebFetchMode] {
        TAVILY_FETCH_MODES
    }

    fn attempt_timeout(&self, operation: WebOperation) -> Duration {
        match operation {
            WebOperation::Search => SEARCH_ATTEMPT_TIMEOUT,
            WebOperation::Fetch => FETCH_ATTEMPT_TIMEOUT,
        }
    }

    fn total_timeout(&self, operation: WebOperation) -> Duration {
        TavilyWebProvider::total_timeout(self, operation)
    }

    fn attempt_spec(&self, request: &WebProviderRequest) -> AttemptSpec {
        match request {
            WebProviderRequest::Search {
                query,
                count,
                need_content,
            } => AttemptSpec {
                path: "/search",
                body: serde_json::json!({
                    "query": query,
                    "max_results": count,
                    "include_raw_content": if *need_content {
                        serde_json::Value::String("markdown".to_string())
                    } else {
                        serde_json::Value::Bool(false)
                    },
                    "search_depth": "basic",
                    "include_answer": false,
                    "include_images": false,
                    "include_published_date": true,
                }),
                // Tavily 的 Extract 请求体原生携带 query / chunks_per_source，不需要测试头。
                test_fetch: None,
            },
            WebProviderRequest::Fetch { url, mode, query } => {
                let mut body = serde_json::json!({
                    "urls": [url],
                    "format": "markdown",
                    "extract_depth": "basic",
                    "timeout": EXTRACT_TIMEOUT_SECONDS,
                });
                if *mode == WebFetchMode::SelectedChunks {
                    let object = body.as_object_mut().expect("上面刚构造的对象");
                    object.insert(
                        "query".to_string(),
                        serde_json::Value::String(query.clone().unwrap_or_default()),
                    );
                    object.insert(
                        "chunks_per_source".to_string(),
                        serde_json::Value::from(CHUNKS_PER_SOURCE),
                    );
                }
                AttemptSpec {
                    path: "/extract",
                    body,
                    test_fetch: None,
                }
            }
        }
    }

    fn success(
        &self,
        request: &WebProviderRequest,
        value: serde_json::Value,
        status: StatusCode,
        attempts: u32,
    ) -> Result<WebEnvelope, ProviderFailure> {
        match request {
            WebProviderRequest::Search {
                query,
                need_content,
                ..
            } => match parse_search(&value, *need_content) {
                Ok(results) => Ok(budget::search_success(
                    Some(self.core.identity.clone()),
                    attempts,
                    query.clone(),
                    results,
                )),
                Err(message) => Err(ProviderFailure::protocol(message)),
            },
            WebProviderRequest::Fetch { url, .. } => match parse_fetch(&value) {
                Ok(content) => Ok(budget::fetch_success(
                    Some(self.core.identity.clone()),
                    attempts,
                    fetch_source(url, String::new(), Some(content)),
                )),
                Err(ParseFetchError::Empty) => Err(ProviderFailure {
                    code: WebErrorCode::WebEmptyContent,
                    message: "Tavily Extract 没有返回正文".to_string(),
                    status: Some(status),
                    provider_message: failed_results_message(&value),
                }),
                Err(ParseFetchError::Protocol(message)) => Err(ProviderFailure::protocol(message)),
            },
        }
    }

    fn success_provenance(&self, request: &WebProviderRequest) -> Option<FetchProvenance> {
        match request {
            WebProviderRequest::Fetch {
                mode: WebFetchMode::SelectedChunks,
                ..
            } => Some(FetchProvenance::provider_selected_chunks()),
            WebProviderRequest::Fetch { .. } => Some(FetchProvenance::provider_full()),
            WebProviderRequest::Search { .. } => None,
        }
    }

    fn extract_error(&self, value: &serde_json::Value) -> (Option<String>, Option<String>) {
        // Tavily 错误体没有稳定的 code 字段；detail.error / error / message 三种形态都收。
        let detail = value.get("detail").unwrap_or(value);
        let message = detail
            .as_str()
            .map(str::to_string)
            .or_else(|| {
                detail
                    .get("error")
                    .and_then(serde_json::Value::as_str)
                    .map(str::to_string)
            })
            .or_else(|| {
                value
                    .get("message")
                    .and_then(serde_json::Value::as_str)
                    .map(str::to_string)
            });
        (None, message)
    }

    fn attempt_error_message(&self, error: &PreflightError) -> String {
        if error.code == WebErrorCode::WebTimeout {
            return "Tavily 请求超时".to_string();
        }
        error.message.clone()
    }

    fn resolved_addr(&self) -> Option<(String, std::net::SocketAddr)> {
        #[cfg(any(test, feature = "acceptance-web"))]
        if let Some((host, addr)) = &self.resolve {
            return Some((host.clone(), *addr));
        }
        None
    }
}

fn parse_search(value: &serde_json::Value, need_content: bool) -> Result<Vec<WebSource>, String> {
    let results = value
        .get("results")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| "Tavily Search 缺少 results 数组".to_string())?;
    results
        .iter()
        .map(|item| {
            let url = required_string(item, "url")?;
            let title = optional_string(item, "title").unwrap_or_default();
            let content = need_content
                .then(|| optional_string(item, "raw_content"))
                .flatten()
                .filter(|value| !value.is_empty());
            Ok(WebSource {
                site: super::provider::url_host(&url),
                url,
                title,
                snippet: optional_string(item, "content"),
                summary: None,
                content,
                content_format: None,
                date: optional_string(item, "published_date"),
                authority: None,
            })
        })
        .collect()
}

fn parse_fetch(value: &serde_json::Value) -> Result<String, ParseFetchError> {
    let results = value.get("results").and_then(serde_json::Value::as_array);
    let failed_results = value
        .get("failed_results")
        .and_then(serde_json::Value::as_array)
        .is_some_and(|items| !items.is_empty());
    let Some(results) = results else {
        // 只有 failed_results 也是「空正文」而不是协议错误（design §4.2）。
        if failed_results {
            return Err(ParseFetchError::Empty);
        }
        return Err(ParseFetchError::Protocol(
            "Tavily Extract 缺少 results 数组".to_string(),
        ));
    };
    for item in results {
        if let Some(content) = item.get("raw_content").and_then(serde_json::Value::as_str) {
            if !content.trim().is_empty() {
                return Ok(content.to_string());
            }
        }
    }
    Err(ParseFetchError::Empty)
}

fn failed_results_message(value: &serde_json::Value) -> Option<String> {
    value
        .get("failed_results")
        .and_then(serde_json::Value::as_array)
        .and_then(|items| items.first())
        .and_then(|item| item.get("error"))
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn provider() -> Arc<TavilyWebProvider> {
        Arc::new(TavilyWebProvider::official("tvly-canary-key"))
    }

    #[test]
    fn production_endpoint_identity_and_capability_are_official_constants() {
        let provider = provider();
        assert_eq!(provider.endpoint(), "https://api.tavily.com");
        assert_eq!(provider.identity().provider, "tavily");
        assert_eq!(provider.identity().provider_id, "tavily");
        assert_eq!(
            provider.fetch_modes(),
            &[WebFetchMode::Full, WebFetchMode::SelectedChunks]
        );
    }

    #[test]
    fn search_body_maps_count_and_content_intent() {
        let provider = provider();
        let with_content = provider.attempt_spec(&WebProviderRequest::Search {
            query: "rig query".to_string(),
            count: 7,
            need_content: true,
        });
        assert_eq!(with_content.path, "/search");
        assert_eq!(
            with_content.body,
            serde_json::json!({
                "query": "rig query",
                "max_results": 7,
                "include_raw_content": "markdown",
                "search_depth": "basic",
                "include_answer": false,
                "include_images": false,
                "include_published_date": true,
            })
        );
        let without = provider.attempt_spec(&WebProviderRequest::Search {
            query: "rig query".to_string(),
            count: 5,
            need_content: false,
        });
        assert_eq!(
            without.body["include_raw_content"],
            serde_json::json!(false)
        );
        assert!(with_content.test_fetch.is_none(), "Tavily 不携带验收测试头");
    }

    #[test]
    fn fetch_body_only_carries_query_and_chunk_count_for_selected_chunks() {
        let provider = provider();
        let full = provider.attempt_spec(&WebProviderRequest::Fetch {
            url: "https://target.test/page".to_string(),
            mode: WebFetchMode::Full,
            query: None,
        });
        assert_eq!(full.path, "/extract");
        assert_eq!(
            full.body,
            serde_json::json!({
                "urls": ["https://target.test/page"],
                "format": "markdown",
                "extract_depth": "basic",
                "timeout": 40,
            })
        );
        let chunks = provider.attempt_spec(&WebProviderRequest::Fetch {
            url: "https://target.test/page".to_string(),
            mode: WebFetchMode::SelectedChunks,
            query: Some("selection".to_string()),
        });
        assert_eq!(chunks.body["query"], serde_json::json!("selection"));
        assert_eq!(chunks.body["chunks_per_source"], serde_json::json!(3));
    }

    #[test]
    fn search_response_maps_to_web_source_and_keeps_provider_date() {
        let value = serde_json::json!({
            "results": [
                {
                    "title": "Synthetic A",
                    "url": "https://example.com/a",
                    "content": "snippet-a",
                    "raw_content": "body-a",
                    "published_date": "2026-12-01",
                    "score": 0.9,
                },
                {
                    "title": "Synthetic B",
                    "url": "https://example.org/b",
                    "content": "snippet-b",
                },
            ],
        });
        let results = parse_search(&value, true).expect("合法响应");
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].title, "Synthetic A");
        assert_eq!(results[0].snippet.as_deref(), Some("snippet-a"));
        assert_eq!(results[0].content.as_deref(), Some("body-a"));
        assert_eq!(results[0].date.as_deref(), Some("2026-12-01"));
        assert_eq!(results[0].site.as_deref(), Some("example.com"));
        assert!(results[0].summary.is_none() && results[0].authority.is_none());
        assert!(results[1].date.is_none(), "缺日期字段落 null，不伪造");

        let without_content = parse_search(&value, false).expect("合法响应");
        assert!(
            without_content[0].content.is_none(),
            "need_content=false 不取正文"
        );

        let empty = parse_search(&serde_json::json!({"results": []}), false).expect("空结果合法");
        assert!(empty.is_empty());
    }

    #[test]
    fn search_without_results_array_or_url_is_protocol_error() {
        assert!(parse_search(&serde_json::json!({}), false).is_err());
        assert!(parse_search(
            &serde_json::json!({"results": [{"title": "no url"}]}),
            false
        )
        .is_err());
    }

    #[test]
    fn fetch_reads_first_raw_content_and_empty_is_distinct() {
        let value = serde_json::json!({
            "results": [{"url": "https://example.com/a", "raw_content": "  "}],
            "failed_results": [{"url": "https://example.com/a", "error": "blocked target"}],
        });
        assert!(matches!(parse_fetch(&value), Err(ParseFetchError::Empty)));

        let ok = serde_json::json!({
            "results": [{"url": "https://example.com/a", "raw_content": "# Body"}],
        });
        assert_eq!(parse_fetch(&ok).expect("正文"), "# Body");

        // 只有 failed_results（没有 results 数组）：空正文，不是协议错误。
        assert!(matches!(
            parse_fetch(&serde_json::json!({
                "failed_results": [{"url": "https://example.com/a", "error": "blocked"}],
            })),
            Err(ParseFetchError::Empty)
        ));
        assert!(matches!(
            parse_fetch(&serde_json::json!({"failed_results": []})),
            Err(ParseFetchError::Protocol(_))
        ));
    }

    #[test]
    fn fetch_provenance_follows_mode_and_is_unknown_coverage() {
        let provider = provider();
        let full = provider
            .success_provenance(&WebProviderRequest::Fetch {
                url: "https://example.com/a".to_string(),
                mode: WebFetchMode::Full,
                query: None,
            })
            .expect("full 有生产形态");
        let chunks = provider
            .success_provenance(&WebProviderRequest::Fetch {
                url: "https://example.com/a".to_string(),
                mode: WebFetchMode::SelectedChunks,
                query: Some("q".to_string()),
            })
            .expect("selected_chunks 有生产形态");
        assert_eq!(full, FetchProvenance::provider_full());
        assert_eq!(chunks, FetchProvenance::provider_selected_chunks());
    }

    #[test]
    fn error_body_shapes_are_defensively_extracted() {
        let provider = provider();
        assert_eq!(
            provider.extract_error(&serde_json::json!({"detail": {"error": "rate limited"}})),
            (None, Some("rate limited".to_string()))
        );
        assert_eq!(
            provider.extract_error(&serde_json::json!({"error": "bad key"})),
            (None, Some("bad key".to_string()))
        );
        assert_eq!(
            provider.extract_error(&serde_json::json!({"message": "plan limit"})),
            (None, Some("plan limit".to_string()))
        );
        assert_eq!(provider.extract_error(&serde_json::json!({})), (None, None));
    }
}
