use std::io::Read;
use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, RETRY_AFTER};
use reqwest::{StatusCode, Url};

use super::budget;
use super::output::{
    FetchProvenance, WebContentFormat, WebEnvelope, WebErrorCode, WebFetchMode, WebOperation,
    WebProviderIdentity, WebSource,
};
#[cfg(any(test, feature = "acceptance-web"))]
use super::output::{WebContentScope, WebCoverage};
use super::preflight::{run_bounded, PreflightError};

const OFFICIAL_ENDPOINT: &str = "https://api.deepseek.com";
pub(crate) const MAX_ATTEMPTS: u32 = 3;
pub(crate) const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const SEARCH_ATTEMPT_TIMEOUT: Duration = Duration::from_secs(30);
const FETCH_ATTEMPT_TIMEOUT: Duration = Duration::from_secs(45);
const SEARCH_TOTAL_TIMEOUT: Duration = Duration::from_secs(100);
const FETCH_TOTAL_TIMEOUT: Duration = Duration::from_secs(150);
const SEARCH_RESPONSE_LIMIT: usize = 2 * 1024 * 1024;
const FETCH_RESPONSE_LIMIT: usize = 4 * 1024 * 1024;
const CANCEL_POLL: Duration = Duration::from_millis(25);

/// 生产 DeepSeek 的 Fetch 能力：只有文档提取，没有查询选段参数。
pub const DEEPSEEK_FETCH_MODES: &[WebFetchMode] = &[WebFetchMode::Full];

pub trait WebBackoff: Send + Sync {
    fn wait(&self, duration: Duration, aborted: Arc<dyn Fn() -> bool + Send + Sync>);
}

#[derive(Default)]
pub struct SystemWebBackoff;

impl WebBackoff for SystemWebBackoff {
    fn wait(&self, duration: Duration, aborted: Arc<dyn Fn() -> bool + Send + Sync>) {
        let deadline = Instant::now() + duration;
        while !aborted() {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return;
            }
            std::thread::park_timeout(remaining.min(CANCEL_POLL));
        }
    }
}

#[derive(Debug, Clone)]
pub enum WebProviderRequest {
    Search {
        query: String,
        count: u8,
        need_content: bool,
    },
    Fetch {
        url: String,
        mode: WebFetchMode,
        /// 仅 `selected_chunks` 在场；内部字段，MUST NOT 进入 DeepSeek 请求 JSON。
        query: Option<String>,
    },
}

impl WebProviderRequest {
    pub fn operation(&self) -> WebOperation {
        match self {
            Self::Search { .. } => WebOperation::Search,
            Self::Fetch { .. } => WebOperation::Fetch,
        }
    }
}

/// 适配器共用的身份与端点。两个后端共享同一 HTTP 驱动，差异只由 `ProviderPlan` 决定。
pub struct ProviderCore {
    /// 错误 / 文案里的显示名（DeepSeek / Tavily）。
    pub display_name: &'static str,
    pub identity: WebProviderIdentity,
    pub endpoint: String,
    pub api_key: String,
}

impl ProviderCore {
    fn redact(&self, value: &str) -> String {
        value.replace(&self.api_key, "[REDACTED]")
    }

    fn network_error(&self, error: String) -> PreflightError {
        PreflightError::new(
            WebErrorCode::WebNetworkFailed,
            format!(
                "{} 网络请求失败：{}",
                self.display_name,
                self.redact(&error)
            ),
        )
    }
}

/// 一次 attempt 的请求形状；由适配器决定。
pub struct AttemptSpec {
    pub path: &'static str,
    pub body: serde_json::Value,
    /// 验收装配测试头（仅 `acceptance-web` 构建编译；生产 wire 不含）。
    pub test_fetch: Option<(WebFetchMode, Option<String>)>,
}

/// 200 之后的本地解析失败（空正文 / 形状非法）。
pub struct ProviderFailure {
    pub code: WebErrorCode,
    pub message: String,
    pub status: Option<StatusCode>,
    pub provider_message: Option<String>,
}

impl ProviderFailure {
    pub fn protocol(message: impl Into<String>) -> Self {
        Self {
            code: WebErrorCode::WebProviderProtocolError,
            message: message.into(),
            status: None,
            provider_message: None,
        }
    }
}

/// 适配器内核：共享重试 / 超时 / 预算驱动，差异只在请求形状、解析与错误文案。
pub trait ProviderPlan: Send + Sync {
    fn core(&self) -> &ProviderCore;
    fn fetch_modes(&self) -> &[WebFetchMode];
    fn attempt_timeout(&self, operation: WebOperation) -> Duration;
    fn total_timeout(&self, operation: WebOperation) -> Duration;
    fn attempt_spec(&self, request: &WebProviderRequest) -> AttemptSpec;
    fn success(
        &self,
        request: &WebProviderRequest,
        value: serde_json::Value,
        status: StatusCode,
        attempts: u32,
    ) -> Result<WebEnvelope, ProviderFailure>;
    /// 成功 Fetch 的证据形态；`None` = 由收口补生产 full（DeepSeek 生产路径）。
    fn success_provenance(&self, _request: &WebProviderRequest) -> Option<FetchProvenance> {
        None
    }
    /// 失败响应体里的 (provider code, provider message)；两个字段都会脱敏后限长。
    fn extract_error(&self, value: &serde_json::Value) -> (Option<String>, Option<String>);
    fn attempt_error_message(&self, error: &PreflightError) -> String {
        if error.code == WebErrorCode::WebTimeout {
            return format!("{} 请求超时", self.core().display_name);
        }
        // 内部错误里的「工作单元」是执行器术语，不上屏；两种后端同一口径。
        if error.code == WebErrorCode::WebNetworkFailed && error.message.contains("工作单元") {
            return format!("{} 请求异常结束", self.core().display_name);
        }
        error.message.clone()
    }
    /// 3xx 文案里的 API 名称：DeepSeek 的契约是「DeepSeek tools API」，Tavily 只有「Tavily API」。
    fn redirect_message(&self) -> String {
        format!("{} API 返回 3xx；未跟随重定向", self.core().display_name)
    }
    fn resolved_addr(&self) -> Option<(String, std::net::SocketAddr)> {
        None
    }
}

pub struct DeepSeekWebProvider {
    core: ProviderCore,
    #[cfg(any(test, feature = "acceptance-web"))]
    timings: Option<TestTimings>,
    #[cfg(any(test, feature = "acceptance-web"))]
    resolve: Option<(String, std::net::SocketAddr)>,
    /// 验收装配的能力覆盖（`[full, selected_chunks]`）；生产恒 None → `DEEPSEEK_FETCH_MODES`。
    #[cfg(any(test, feature = "acceptance-web"))]
    modes: Option<Vec<WebFetchMode>>,
    /// 验收装配的脚本化成功形态；生产恒 None。
    #[cfg(any(test, feature = "acceptance-web"))]
    scripted: Option<(WebContentScope, WebCoverage)>,
}

#[cfg(any(test, feature = "acceptance-web"))]
#[derive(Clone, Copy)]
struct TestTimings {
    attempt: Duration,
    total: Duration,
}

impl DeepSeekWebProvider {
    pub fn official(provider_id: impl Into<String>, api_key: impl Into<String>) -> Self {
        Self {
            core: ProviderCore {
                display_name: "DeepSeek",
                identity: WebProviderIdentity {
                    provider: "deepseek".to_string(),
                    provider_id: provider_id.into(),
                },
                endpoint: OFFICIAL_ENDPOINT.to_string(),
                api_key: api_key.into(),
            },
            #[cfg(any(test, feature = "acceptance-web"))]
            timings: None,
            #[cfg(any(test, feature = "acceptance-web"))]
            resolve: None,
            #[cfg(any(test, feature = "acceptance-web"))]
            modes: None,
            #[cfg(any(test, feature = "acceptance-web"))]
            scripted: None,
        }
    }

    #[cfg(any(test, feature = "acceptance-web"))]
    pub fn with_endpoint_for_test(endpoint: &str, provider_id: &str, api_key: &str) -> Self {
        Self {
            core: ProviderCore {
                display_name: "DeepSeek",
                identity: WebProviderIdentity {
                    provider: "deepseek".to_string(),
                    provider_id: provider_id.to_string(),
                },
                endpoint: endpoint.trim_end_matches('/').to_string(),
                api_key: api_key.to_string(),
            },
            timings: None,
            resolve: None,
            modes: None,
            scripted: None,
        }
    }

    #[cfg(any(test, feature = "acceptance-web"))]
    pub fn with_timings_for_test(
        endpoint: &str,
        provider_id: &str,
        api_key: &str,
        attempt: Duration,
        total: Duration,
    ) -> Self {
        let mut provider = Self::with_endpoint_for_test(endpoint, provider_id, api_key);
        provider.timings = Some(TestTimings { attempt, total });
        provider
    }

    #[cfg(any(test, feature = "acceptance-web"))]
    pub fn with_resolved_endpoint_for_test(
        endpoint: &str,
        host: &str,
        addr: std::net::SocketAddr,
        provider_id: &str,
        api_key: &str,
    ) -> Self {
        let mut provider = Self::with_endpoint_for_test(endpoint, provider_id, api_key);
        provider.resolve = Some((host.to_string(), addr));
        provider
    }

    pub fn endpoint(&self) -> &str {
        &self.core.endpoint
    }

    pub fn identity(&self) -> WebProviderIdentity {
        self.core.identity.clone()
    }

    /// 当前活跃适配器的 Fetch 能力声明。生产恒 `[full]`；验收装配可覆盖（仅测试）。
    pub fn fetch_modes(&self) -> &[WebFetchMode] {
        #[cfg(any(test, feature = "acceptance-web"))]
        if let Some(modes) = &self.modes {
            return modes;
        }
        DEEPSEEK_FETCH_MODES
    }

    /// 验收装配：覆盖能力声明并脚本化成功形态。生产构造路径没有这个入口。
    #[cfg(any(test, feature = "acceptance-web"))]
    pub fn with_modes_and_scripted_for_test(
        mut self,
        modes: Vec<WebFetchMode>,
        scripted: Option<(WebContentScope, WebCoverage)>,
    ) -> Self {
        self.modes = Some(modes);
        self.scripted = scripted;
        self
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

    /// 整次 provider 阶段的上限（含退避）。executor 用它把本地预检与 provider 阶段
    /// 放进**同一个** deadline；Search 100 秒、Fetch 150 秒。
    pub fn total_timeout(&self, operation: WebOperation) -> Duration {
        #[cfg(any(test, feature = "acceptance-web"))]
        if let Some(timings) = self.timings {
            return timings.total;
        }
        match operation {
            WebOperation::Search => SEARCH_TOTAL_TIMEOUT,
            WebOperation::Fetch => FETCH_TOTAL_TIMEOUT,
        }
    }

    /// 以调用方给定的总 deadline 执行（executor 的预检与 provider 共享截止时刻）。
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

impl ProviderPlan for DeepSeekWebProvider {
    fn core(&self) -> &ProviderCore {
        &self.core
    }

    fn fetch_modes(&self) -> &[WebFetchMode] {
        DeepSeekWebProvider::fetch_modes(self)
    }

    fn attempt_timeout(&self, operation: WebOperation) -> Duration {
        #[cfg(any(test, feature = "acceptance-web"))]
        if let Some(timings) = self.timings {
            return timings.attempt;
        }
        default_attempt_timeout(operation)
    }

    fn total_timeout(&self, operation: WebOperation) -> Duration {
        DeepSeekWebProvider::total_timeout(self, operation)
    }

    fn attempt_spec(&self, request: &WebProviderRequest) -> AttemptSpec {
        let test_fetch = match request {
            WebProviderRequest::Fetch { mode, query, .. } => Some((*mode, query.clone())),
            WebProviderRequest::Search { .. } => None,
        };
        let body = match request {
            WebProviderRequest::Search {
                query,
                count,
                need_content,
            } => serde_json::json!({
                "query": query,
                "count": count,
                "need_content": need_content,
            }),
            // 生产 DeepSeek 只收到 url：mode / query 是本地能力检查与验收 provider 的输入，
            // MUST NOT 进入 wire（tasks 2.3 / 6.7）。
            WebProviderRequest::Fetch { url, .. } => serde_json::json!({"url": url}),
        };
        AttemptSpec {
            path: match request.operation() {
                WebOperation::Search => "/v1/tools/search",
                WebOperation::Fetch => "/v1/tools/fetch",
            },
            body,
            test_fetch,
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
            } => match parse_search(value, *need_content) {
                Ok(results) => Ok(budget::search_success(
                    Some(self.core.identity.clone()),
                    attempts,
                    query.clone(),
                    results,
                )),
                Err(message) => Err(ProviderFailure::protocol(message)),
            },
            WebProviderRequest::Fetch { url, .. } => match parse_fetch(value) {
                Ok((title, content)) => Ok(budget::fetch_success(
                    Some(self.core.identity.clone()),
                    attempts,
                    fetch_source(url, title, Some(content)),
                )),
                Err(ParseFetchError::Empty) => Err(ProviderFailure {
                    code: WebErrorCode::WebEmptyContent,
                    message: "DeepSeek Fetch 没有返回 Markdown 正文".to_string(),
                    status: Some(status),
                    provider_message: None,
                }),
                Err(ParseFetchError::Protocol(message)) => Err(ProviderFailure::protocol(message)),
            },
        }
    }

    fn success_provenance(&self, _request: &WebProviderRequest) -> Option<FetchProvenance> {
        // 验收测试 provider 的脚本化成功形态：收口 MUST NOT 覆盖它。生产恒 None → full。
        #[cfg(any(test, feature = "acceptance-web"))]
        if let Some((scope, coverage)) = self.scripted {
            return Some(FetchProvenance::scripted(scope, coverage));
        }
        None
    }

    fn extract_error(&self, value: &serde_json::Value) -> (Option<String>, Option<String>) {
        let error = value.get("error").unwrap_or(value);
        let code = error
            .get("code")
            .or_else(|| error.get("type"))
            .and_then(serde_json::Value::as_str)
            .map(str::to_string);
        let message = error
            .get("message")
            .and_then(serde_json::Value::as_str)
            .map(str::to_string);
        (code, message)
    }

    fn redirect_message(&self) -> String {
        // DeepSeek 的可见文案逐字保持（既有契约「DeepSeek tools API 返回 3xx」）。
        "DeepSeek tools API 返回 3xx；未跟随重定向".to_string()
    }

    fn resolved_addr(&self) -> Option<(String, std::net::SocketAddr)> {
        #[cfg(any(test, feature = "acceptance-web"))]
        if let Some((host, addr)) = &self.resolve {
            return Some((host.clone(), *addr));
        }
        None
    }
}
// ---------------------------------------------------------------------------
// 共享驱动（change add-harness-web-tavily-dec08）：重试 / 超时 / 预算 / 脱敏只有一份。
// ---------------------------------------------------------------------------

fn default_attempt_timeout(operation: WebOperation) -> Duration {
    match operation {
        WebOperation::Search => SEARCH_ATTEMPT_TIMEOUT,
        WebOperation::Fetch => FETCH_ATTEMPT_TIMEOUT,
    }
}

fn response_limit(operation: WebOperation) -> usize {
    match operation {
        WebOperation::Search => SEARCH_RESPONSE_LIMIT,
        WebOperation::Fetch => FETCH_RESPONSE_LIMIT,
    }
}

pub(crate) fn execute_plan(
    plan: Arc<dyn ProviderPlan>,
    request: WebProviderRequest,
    aborted: Arc<dyn Fn() -> bool + Send + Sync>,
    backoff: Arc<dyn WebBackoff>,
    total_deadline: Instant,
) -> WebEnvelope {
    let operation = request.operation();
    let (query, submitted_url) = match &request {
        WebProviderRequest::Search { query, .. } => (Some(query.clone()), None),
        WebProviderRequest::Fetch { url, .. } => (None, Some(url.clone())),
    };
    let mut envelope = execute_inner(
        plan.clone(),
        request.clone(),
        aborted.clone(),
        backoff,
        total_deadline,
    );
    if aborted() {
        envelope = failure_envelope(
            &*plan,
            operation,
            WebErrorCode::WebCancelled,
            format!("{} 请求已取消", plan.core().display_name),
            envelope.attempts,
        );
    }
    if let Some(query) = query {
        envelope.query = Some(query);
    }
    if let Some(url) = submitted_url {
        if envelope.source.is_none() {
            envelope.source = Some(fetch_source(&url, String::new(), None));
        }
    }
    // provenance 的唯一收口：成功保留适配器已产出的成功形态，缺失才补生产 full；attempts>0
    // 的失败（含取消覆盖）统一写 provider_attempted；其余与 Search 保持五字段 null。
    if operation == WebOperation::Fetch {
        if envelope.ok {
            if !envelope.has_provenance() {
                envelope.apply_provenance(
                    plan.success_provenance(&request)
                        .unwrap_or_else(FetchProvenance::provider_full),
                );
            }
        } else if envelope.attempts > 0 {
            envelope.apply_provenance(FetchProvenance::provider_attempted());
        }
    }
    if !envelope.ok {
        budget::failure_budget(&mut envelope);
    }
    envelope
}

fn execute_inner(
    plan: Arc<dyn ProviderPlan>,
    request: WebProviderRequest,
    aborted: Arc<dyn Fn() -> bool + Send + Sync>,
    backoff: Arc<dyn WebBackoff>,
    total_deadline: Instant,
) -> WebEnvelope {
    let operation = request.operation();
    let name = plan.core().display_name;
    let attempt_timeout = plan.attempt_timeout(operation);
    let limit = response_limit(operation);
    let mut attempts = 0;
    loop {
        if aborted() {
            return failure_envelope(
                &*plan,
                operation,
                WebErrorCode::WebCancelled,
                format!("{name} 请求已取消"),
                attempts,
            );
        }
        let remaining = total_deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return failure_envelope(
                &*plan,
                operation,
                WebErrorCode::WebTimeout,
                format!("{name} 整次调用超时"),
                attempts,
            );
        }
        let timeout = remaining.min(attempt_timeout);
        attempts += 1;
        let worker_request = request.clone();
        let worker_plan = plan.clone();
        let worker_abort = aborted.clone();
        let response = run_bounded(timeout, aborted.clone(), move || {
            attempt(&*worker_plan, &worker_request, limit, timeout, worker_abort)
        });
        let response = match response {
            Ok(response) => response,
            Err(error) => {
                let message = plan.attempt_error_message(&error);
                return failure_envelope(&*plan, operation, error.code, message, attempts);
            }
        };

        if response.status.is_redirection() {
            return http_failure(
                &*plan,
                operation,
                WebErrorCode::WebProviderProtocolError,
                plan.redirect_message(),
                attempts,
                response,
            );
        }
        if retryable(response.status) && attempts < MAX_ATTEMPTS {
            let delay = response
                .retry_after
                .unwrap_or_else(|| Duration::from_millis(if attempts == 1 { 250 } else { 1_000 }))
                .min(Duration::from_secs(2));
            let remaining = total_deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return failure_envelope(
                    &*plan,
                    operation,
                    WebErrorCode::WebTimeout,
                    format!("{name} 整次调用超时"),
                    attempts,
                );
            }
            if aborted() {
                return failure_envelope(
                    &*plan,
                    operation,
                    WebErrorCode::WebCancelled,
                    format!("{name} 请求已取消"),
                    attempts,
                );
            }
            backoff.wait(delay.min(remaining), aborted.clone());
            continue;
        }
        if response.status != StatusCode::OK {
            let message = if retryable(response.status) && attempts >= MAX_ATTEMPTS {
                format!(
                    "{name} {} 返回 HTTP {}；已尝试 {} 次（初次 + {} 次重试）仍未成功",
                    operation_name(operation),
                    response.status,
                    attempts,
                    attempts - 1
                )
            } else {
                format!(
                    "{name} {} 返回 HTTP {}；未自动重试",
                    operation_name(operation),
                    response.status
                )
            };
            return http_failure(
                &*plan,
                operation,
                WebErrorCode::WebHttpError,
                message,
                attempts,
                response,
            );
        }
        if !json_content_type(response.content_type.as_deref()) {
            return failure_with_status(
                &*plan,
                operation,
                WebErrorCode::WebProviderProtocolError,
                format!("{name} 成功响应不是 JSON"),
                attempts,
                response.status,
            );
        }
        let value = match serde_json::from_slice(&response.body) {
            Ok(value) => value,
            Err(_) => {
                return failure_with_status(
                    &*plan,
                    operation,
                    WebErrorCode::WebProviderProtocolError,
                    format!("{name} 成功响应 JSON 非法"),
                    attempts,
                    response.status,
                );
            }
        };
        return match plan.success(&request, value, response.status, attempts) {
            Ok(envelope) => envelope,
            Err(failure) => {
                let mut envelope =
                    failure_envelope(&*plan, operation, failure.code, failure.message, attempts);
                if let Some(status) = failure.status {
                    envelope.http_status = Some(status.as_u16());
                }
                envelope.provider_message = failure
                    .provider_message
                    .map(|value| plan.core().redact(&value));
                envelope
            }
        };
    }
}

fn attempt(
    plan: &dyn ProviderPlan,
    request: &WebProviderRequest,
    response_limit: usize,
    timeout: Duration,
    aborted: Arc<dyn Fn() -> bool + Send + Sync>,
) -> Result<ProviderResponse, PreflightError> {
    let core = plan.core();
    let name = core.display_name;
    let spec = plan.attempt_spec(request);
    let url = format!("{}{}", core.endpoint.trim_end_matches('/'), spec.path);
    let builder = reqwest::blocking::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(CONNECT_TIMEOUT.min(timeout))
        .timeout(timeout);
    #[cfg(any(test, feature = "acceptance-web"))]
    let builder = if let Some((host, addr)) = plan.resolved_addr() {
        builder.resolve(&host, addr)
    } else {
        builder
    };
    let client = builder
        .build()
        .map_err(|error| core.network_error(error.to_string()))?;
    let request_builder = client
        .post(url)
        .header(AUTHORIZATION, format!("Bearer {}", core.api_key))
        .header(CONTENT_TYPE, "application/json");
    // 隔离验收装配的请求头证据（仅 `acceptance-web` 构建编译；生产 wire 不含）。
    #[cfg(feature = "acceptance-web")]
    let request_builder = {
        let mut request_builder = request_builder;
        if let Some((mode, query)) = spec.test_fetch {
            request_builder = request_builder.header("X-Lumir-Test-Fetch-Mode", mode.as_str());
            if let Some(query) = query {
                // 验收 fixture 的 query 为 ASCII；非 ASCII 会让 reqwest 拒绝该 header（响亮失败）。
                request_builder = request_builder.header("X-Lumir-Test-Fetch-Query", query);
            }
        }
        request_builder
    };
    // 取消可能在循环顶部的检查之后、worker 真正发送前发生：发送前再确认一次。
    if aborted() {
        return Err(PreflightError::new(
            WebErrorCode::WebCancelled,
            format!("{name} 请求已取消"),
        ));
    }
    let mut response = request_builder.json(&spec.body).send().map_err(|error| {
        if aborted() {
            PreflightError::new(WebErrorCode::WebCancelled, format!("{name} 请求已取消"))
        } else if error.is_timeout() {
            PreflightError::new(WebErrorCode::WebTimeout, format!("{name} 请求超时"))
        } else {
            core.network_error(error.to_string())
        }
    })?;
    let status = response.status();
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let retry_after = response
        .headers()
        .get(RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .and_then(retry_after_delay);
    let request_id = response
        .headers()
        .get("x-request-id")
        .or_else(|| response.headers().get("request-id"))
        .and_then(|value| value.to_str().ok())
        .map(|value| core.redact(value));
    // Location 不被读取、也不留存（3xx 在重试判定前单独归协议错误）。
    let mut body = Vec::new();
    let mut buffer = [0_u8; 16 * 1024];
    while body.len() <= response_limit {
        if aborted() {
            return Err(PreflightError::new(
                WebErrorCode::WebCancelled,
                format!("{name} 请求已取消"),
            ));
        }
        let read = response.read(&mut buffer).map_err(|error| {
            if aborted() {
                PreflightError::new(WebErrorCode::WebCancelled, format!("{name} 请求已取消"))
            } else if error.kind() == std::io::ErrorKind::TimedOut {
                PreflightError::new(WebErrorCode::WebTimeout, format!("{name} 响应读取超时"))
            } else {
                core.network_error(error.to_string())
            }
        })?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&buffer[..read]);
        if body.len() > response_limit {
            return Err(PreflightError::new(
                WebErrorCode::WebResponseTooLarge,
                format!(
                    "{name} {} 响应超过本地上限",
                    operation_name(request.operation())
                ),
            ));
        }
    }
    Ok(ProviderResponse {
        status,
        content_type,
        retry_after,
        request_id,
        body,
    })
}

fn failure_envelope(
    plan: &dyn ProviderPlan,
    operation: WebOperation,
    code: WebErrorCode,
    message: impl Into<String>,
    attempts: u32,
) -> WebEnvelope {
    WebEnvelope::failure(
        operation,
        code,
        message,
        Some(plan.core().identity.clone()),
        attempts,
    )
}

fn failure_with_status(
    plan: &dyn ProviderPlan,
    operation: WebOperation,
    code: WebErrorCode,
    message: impl Into<String>,
    attempts: u32,
    status: StatusCode,
) -> WebEnvelope {
    let mut envelope = failure_envelope(plan, operation, code, message, attempts);
    envelope.http_status = Some(status.as_u16());
    envelope
}

fn http_failure(
    plan: &dyn ProviderPlan,
    operation: WebOperation,
    code: WebErrorCode,
    message: impl Into<String>,
    attempts: u32,
    response: ProviderResponse,
) -> WebEnvelope {
    let core = plan.core();
    let mut envelope = failure_with_status(
        plan,
        operation,
        code,
        core.redact(&message.into()),
        attempts,
        response.status,
    );
    envelope.request_id = response.request_id;
    if let Ok(value) = serde_json::from_slice::<serde_json::Value>(&response.body) {
        let (provider_code, provider_message) = plan.extract_error(&value);
        envelope.provider_code = provider_code.map(|value| core.redact(&value));
        envelope.provider_message = provider_message.map(|value| core.redact(&value));
    }
    envelope
}

pub(crate) fn retryable(status: StatusCode) -> bool {
    status == StatusCode::REQUEST_TIMEOUT
        || status == StatusCode::TOO_MANY_REQUESTS
        || status.is_server_error()
}

/// `Retry-After` 的两种合法形态：delta-seconds 与本仓已依赖的 chrono 可解析的
/// RFC 2822 / IMF-fixdate。**精确边界**：只认这一种日期形态；RFC 9110 允许的 obsolete
/// RFC 850（`Sunday, 06-Nov-94 08:49:37 GMT`）与 asctime（`Sun Nov  6 08:49:37 1994`）
/// 不解析，按「缺失」回落到 250ms / 1s 默认退避。过去时刻按 0 处理（立即可重试），
/// 结果仍受 2 秒上限与整次 deadline 双重封顶。
pub(crate) fn retry_after_delay(value: &str) -> Option<Duration> {
    let value = value.trim();
    if let Ok(seconds) = value.parse::<u64>() {
        return Some(Duration::from_secs(seconds));
    }
    let at = chrono::DateTime::parse_from_rfc2822(value).ok()?;
    let delta = at.with_timezone(&chrono::Utc) - chrono::Utc::now();
    Some(delta.to_std().unwrap_or(Duration::ZERO))
}

pub(crate) fn json_content_type(value: Option<&str>) -> bool {
    value
        .and_then(|value| value.split(';').next())
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("application/json"))
}

fn operation_name(operation: WebOperation) -> &'static str {
    match operation {
        WebOperation::Search => "Search",
        WebOperation::Fetch => "Fetch",
    }
}

pub(crate) struct ProviderResponse {
    pub status: StatusCode,
    pub content_type: Option<String>,
    pub retry_after: Option<Duration>,
    pub request_id: Option<String>,
    pub body: Vec<u8>,
}

fn parse_search(value: serde_json::Value, need_content: bool) -> Result<Vec<WebSource>, String> {
    let results = value
        .get("results")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| "DeepSeek Search 缺少 results 数组".to_string())?;
    results
        .iter()
        .map(|item| {
            let title = required_string(item, "title")?;
            let url = required_string(item, "url")?;
            let content = need_content
                .then(|| optional_string(item, "content"))
                .flatten()
                .filter(|value| !value.is_empty());
            let authority = match item.get("authority") {
                None | Some(serde_json::Value::Null) => None,
                Some(value) => {
                    let value = value.as_i64().filter(|value| (-1..=4).contains(value));
                    match value {
                        Some(value) => Some(value as i32),
                        None => return Err("DeepSeek Search authority 形状非法".to_string()),
                    }
                }
            };
            Ok(WebSource {
                url,
                title,
                snippet: optional_string(item, "snippet"),
                summary: optional_string(item, "summary"),
                content,
                content_format: None,
                site: optional_string(item, "site_name"),
                date: optional_string(item, "date"),
                authority,
            })
        })
        .collect()
}

pub(crate) fn required_string(item: &serde_json::Value, field: &str) -> Result<String, String> {
    item.get(field)
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| format!("响应字段 {field} 缺失或不是字符串"))
}

pub(crate) fn optional_string(item: &serde_json::Value, field: &str) -> Option<String> {
    item.get(field)
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
}

#[derive(Debug)]
pub(crate) enum ParseFetchError {
    Empty,
    Protocol(String),
}

fn parse_fetch(value: serde_json::Value) -> Result<(String, String), ParseFetchError> {
    let title = match value.get("title") {
        None | Some(serde_json::Value::Null) => String::new(),
        Some(serde_json::Value::String(title)) => title.clone(),
        Some(_) => {
            return Err(ParseFetchError::Protocol(
                "DeepSeek Fetch title 形状非法".to_string(),
            ))
        }
    };
    let content = required_string(&value, "content").map_err(ParseFetchError::Protocol)?;
    if content.trim().is_empty() {
        return Err(ParseFetchError::Empty);
    }
    Ok((title, content))
}

/// URL 的 host（site 字段的唯一来源）；解析失败为 None，不伪造。
pub(crate) fn url_host(url: &str) -> Option<String> {
    Url::parse(url)
        .ok()
        .and_then(|url| url.host_str().map(str::to_string))
}

pub(crate) fn fetch_source(url: &str, title: String, content: Option<String>) -> WebSource {
    let site = url_host(url);
    WebSource {
        url: url.to_string(),
        title,
        snippet: None,
        summary: None,
        content_format: content.as_ref().map(|_| WebContentFormat::Markdown),
        content,
        site,
        date: None,
        authority: None,
    }
}
