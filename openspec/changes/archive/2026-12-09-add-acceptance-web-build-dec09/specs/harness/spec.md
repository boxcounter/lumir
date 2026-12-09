# harness 增量规格（change add-acceptance-web-build-dec09）

> 起草注记（非规格正文）：MODIFIED 块按当前 living spec 整块复制再改，避免归档时整块替换造成
> 静默丢段（口径见 docs/process/openspec-workflow.md）。本 change 只扩「Web 真实 HTTP 验收装配边界」
> 一条：把真机 runner 的 `web: synthetic` opt-in、合成桩与后端切换场景写进该 requirement。

## MODIFIED Requirements

### Requirement: Web 真实 HTTP 验收装配边界

生产 Web provider SHALL 只有 official 装配：DeepSeek endpoint 与 Tavily endpoint 均来自各自官方常量（`https://api.deepseek.com`、`https://api.tavily.com`），生产配置 MUST NOT 提供 endpoint 参数、loopback 白名单、代理开关或跳过 URL / DNS 校验的路径。生产 transport / resolver SHALL 执行真实 HTTP 与系统 DNS，目标预检与所选后端的 client 均显式 `no_proxy`。

隔离测试与真机验收 SHALL 使用独立测试 provider / transport 装配，同时复用生产同款参数校验、DNS 全集检查、地址固定、redirect、预算、重试与错误分类。只有测试 provider 构造器可接收合成 DeepSeek / Tavily endpoint；生产构造器 MUST NOT 接收该参数。同一注入面 SHALL 能装配两种后端；`LUMIR_ACCEPTANCE_WEB_ENDPOINTS` 缺 `tavily` 端点而场景要求 `backend=tavily` 时 SHALL 显式失败，MUST NOT 回落 DeepSeek。合成 resolver SHALL 给 `target.test` 返回脚本化公网身份，测试 connector SHALL 再把已验证公网 IP + 原 host 映射到本地监听地址，不得为验收全局放行 loopback。HTTPS SHALL 使用只含 `target.test` 的测试 CA / 证书与隔离 trust store，不得关闭证书校验或挂载真实浏览器凭据。

注入 SHALL 只能由隔离验收专用 build / 装配显式激活；普通 `config.json`、环境变量、真实 vault、
生产 `pnpm tauri dev` 与发布构建 MUST NOT 有激活入口。验收 SHALL 记录真实 HTTP method / path / body /
状态序列 / 请求次数 / 读取字节数；LLM mock 只驱动确定的工具调用，MUST NOT 用 fixture 声明的错误
替代这些 Web HTTP 证据。

真机验收 runner SHALL 只对 front-matter 声明 `web: synthetic` 的场景用 `--features acceptance-web` 构建并启动 dev 实例，并把 `LUMIR_ACCEPTANCE_WEB_ENDPOINTS` 注入为指向套件内合成 Web 桩（`scripts/acceptance/stubs/web-stub.mjs`）的 JSON：`deepseek` 与 `tavily` 为同一桩端点的 URL，`targets` 把合成主机 `target.test` 映射到同一桩端口。缺省 dev 构建（无 `web: synthetic` 场景、以及同一跑批里所有非 `web: synthetic` 的场景）SHALL 逐字节不传该 feature、不设该变量——普通 dev 构建 MUST NOT 编译 acceptance-web 注入面。验收装配的 executor 只在 config 能解析出所选后端（`resolve_web_provider` 通过）之后才被使用；`web: synthetic` 场景的 config MUST 给所选后端配置合成 Key（Tavily 非空 `web_access.tavily.api_key`；DeepSeek 一条 `preset=deepseek` + 非空 `api_key` + official `base_url` 的 provider 条目），否则在触达合成桩之前即 `web_provider_unconfigured`。桩 SHALL 按 method + path 分派：DeepSeek 的 `/v1/tools/search` 与 `/v1/tools/fetch`、Tavily 的 `/search` 与 `/extract`、其余为 fetch 预检目标（HEAD / GET 回 `text/html`）；桩 SHALL 以逐行 JSONL 日志记录每次请求的稳定路由判别字段与请求形状，供场景按次数断言——Tavily 的 `/search` 与 DeepSeek 的 `/v1/tools/search` 都含子串 `/search`，计数 MUST 按稳定路由判别字段而非 path 子串。

验收装配 SHALL 能覆盖**当前活跃适配器**的 `fetch_modes`：生产 DeepSeek 恒声明 `[full]`、生产 Tavily 声明 `[full, selected_chunks]`，测试 provider SHALL 声明 `[full, selected_chunks]`，覆盖只存在于隔离验收装配，生产构造器 MUST NOT 接受能力参数。测试 provider SHALL 能按脚本返回 `content_scope` / `coverage`，至少覆盖 `full` + `unknown` 与 `selected_chunks` + `bounded` 两种形态。

隔离验收装配 SHALL 以**测试专用请求头**（仅 `acceptance-web` 构建编译，如
`X-Lumir-Test-Fetch-Mode` / `X-Lumir-Test-Fetch-Query`）把 `mode` 与选取 `query` 交给测试 provider；
真实 socket 记录 SHALL 断言这些请求头与 body，并证明生产 DeepSeek 的请求体仍只有 `url`、wire 上
MUST NOT 出现任何测试头或新的 body 字段。新增注入面与
`fetched_by` / `binding` / `final_url` 的赋值点 MUST 被 `web-production-check.sh` 的源码层与产物层
判据覆盖：赋值点仅允许出现在白名单文件（`output.rs` 字段声明、`provider.rs` 构造漏斗），白名单外
出现即红。

#### Scenario: 合成公网身份映射本地服务

- **WHEN** 隔离验收以 `target.test` 跑 search → fetch、redirect / DNS 与超时取消
- **THEN** 生产同款全集校验与地址固定先执行，测试 connector 才把已验证公网身份映射到本地监听；
  记录包含真实 HTTP 请求形状与次数，不是仅断言 mock fixture 被调用

#### Scenario: HTTPS 保留 Host / SNI 与证书校验

- **WHEN** 隔离验收以 HTTPS 访问 `target.test`
- **THEN** 仅信任测试 CA / 证书与隔离 trust store，原 Host / SNI 与证书链均被验证；不得关闭证书
  校验或以 HTTP 用例冒充 SNI 证据

#### Scenario: 生产不能激活测试旁路

- **WHEN** 普通配置 / 环境变量 / 真实 vault / 生产构建尝试提供合成 endpoint 或 loopback 映射
- **THEN** 没有激活入口，生产仍只使用官方 DeepSeek / Tavily endpoint，URL / DNS 拒绝规则不变；
  测试装配不出现在发布构建里

#### Scenario: 多模式测试 provider 的请求与结果记录

- **WHEN** 隔离验收以测试 provider 分别执行 `full` 与 `selected_chunks`（后者带 query）的 Fetch
- **THEN** 真实 socket 记录显示两次请求都到达测试 provider；`selected_chunks` 的请求带
  `X-Lumir-Test-Fetch-Mode: selected_chunks` 与携带选取 query 的测试头，body 仍只有 `url`；
  前者产出 `full` + `unknown`，后者产出 `selected_chunks` + `bounded`，两者 `fetched_by=provider` /
  `binding=url_submitted`；记录不是仅断言 mock fixture 被调用

#### Scenario: 生产请求体不因模式扩字段

- **WHEN** 生产装配对 DeepSeek 执行 `mode=full` 的 Fetch
- **THEN** 请求体仍只有 `{"url": …}`；`mode` / `query` 只存在于本地参数与能力检查，MUST NOT 进入
  DeepSeek 请求 JSON

#### Scenario: Tavily 生产装配只有 official endpoint

- **WHEN** 生产装配在 `backend=tavily` 执行 Search / Extract
- **THEN** 请求只发往 `https://api.tavily.com/search` 与 `/extract`；`config.json` / 环境变量 / 真实 vault / `pnpm tauri dev` / 发布构建都不存在改写该常量的入口

#### Scenario: Tavily 请求体按模式携带 query

- **WHEN** 生产 Tavily 装配分别执行 `mode=full` 与 `mode=selected_chunks`（后者带 query）的 Fetch
- **THEN** 前者 body 为 `{"urls":[url],"format":"markdown","extract_depth":"basic","timeout":45}` 且不含 `query` / `chunks_per_source`；后者追加 `query` 与 `chunks_per_source:3`；两者都没有测试头

#### Scenario: 合成桩成功链路与后端切换

- **WHEN** 真机场景以 `web: synthetic` 起实例，`backend=tavily` 下 mock LLM 依次驱动 `web_search` 与 `web_fetch`，随后 `configWrite` 把 `backend` 切到 `deepseek` 并重启、再驱动一次 `web_search`
- **THEN** 桩日志里 Tavily Search 与 Extract 各恰一次、DeepSeek Search 恰一次；切到 DeepSeek 后 Tavily 请求计数不增长（MUST NOT 误回落或误路由）；成功结果 `ok:true` 且 `provider` 分别为 `tavily` / `deepseek`

#### Scenario: 缺省 dev 构建不注入合成装配

- **WHEN** 没有 `web: synthetic` 场景、或同一跑批里的普通场景起 dev 实例
- **THEN** runner 不传 `--features acceptance-web`、不设 `LUMIR_ACCEPTANCE_WEB_ENDPOINTS`，普通 dev 构建仍只走生产 official 装配，行为与分层前逐字相同
