# Design: add-acceptance-web-build-dec09

## 1. 现状与边界

产品侧的验收注入面已在 change add-harness-web-fetch-search-nov24（阶段5）与 add-harness-web-tavily-dec08 落地：

- src-tauri/src/harness/web/acceptance.rs 只在 --features acceptance-web 下编译，from_env 读 LUMIR_ACCEPTANCE_WEB_ENDPOINTS（JSON：deepseek / tavily 合成 endpoint + targets 映射 + 可选 provider_id / api_key / ca_pem / fetch_modes / scripted）。
- 后端选择只由 config.web_access.backend 决定，env 只提供合成端点；缺所选后端的端点时响亮失败，不回落另一后端。
- ConfiguredWebToolPort::new 在 feature 构建里先试 from_env，命中即用测试装配；普通 dev / release 构建没有这段读取代码（web-production-check.sh 的源码层 + 产物层判据已守）。

缺的只是 runner 侧的两件事：① 按场景加 --features acceptance-web 起 pnpm tauri dev；② 把一个套件内合成 Web 服务写进 env。两者都只动 scripts/acceptance/，不碰 src-tauri/。

## 2. opt-in 字段：web: synthetic

选 web: synthetic 而不复用 requires: bundle，因为二者语义不同：requires: bundle 是「dev 下物理验不到 ⇒ 判 INVALID」的通知点击通道，且与 tier: bundle 一一对应；web: synthetic 是「runner 自己按需构建 + 注入」，场景仍在各自 tier（913 是 full），没有 INVALID 语义、也不新增 tier。写错值由 checkScenario 按闭集合挡（web ∈ { undefined, "synthetic" }）。

launchApp 新增 features = []：非空时在 pnpm tauri dev 的 args 里插 --features <…>（tauri CLI 的 -f/--features 原样转 cargo）。缺省空数组 ⇒ 命令与之前逐字节相同——「缺省 dev 构建 byte-identical」就是这条空数组保证的，web-production-check.sh 的产物层反向断言继续守「普通 lib 不含注入面」。

## 3. 合成桩：scripts/acceptance/stubs/web-stub.mjs

一个 Node http server 同时扮演三个角色，按 method + path 分派：

| 路由 | 响应形状（按 provider 的 parse 合同） |
|---|---|
| POST /v1/tools/search | DeepSeek Search：results[{title,url,snippet,summary}] |
| POST /v1/tools/fetch | DeepSeek Fetch：{title, content}（content 非空） |
| POST /search | Tavily Search：results[{url,title,content,raw_content,published_date}] |
| POST /extract | Tavily Extract：results[{url,raw_content}]（raw_content 非空） |
| 其余（HEAD / GET） | 预检目标站：200 text/html，HEAD 不回正文、GET 回正文 |

请求日志逐行 JSONL，每行 {kind, method, path, authorization, body}。kind 是稳定判别字段：Tavily 的 /search 与 DeepSeek 的 /v1/tools/search 都含子串 /search，按 path 子串计数会互相串，故场景一律按 "kind":"tavily-search" 这类字面量计数（file.count.pattern 子串匹配）。authorization 只记 <present> / null，不落 Key 原文（与产品「Key 不进日志」同口径）。

startStub({ port = 0, log }) 返回 { server, port, requests, reset, close }；reset 清空内存请求并截断日志文件。自测 web-stub.test.mjs 覆盖四个 provider 形状、target HEAD/GET 与 kind 判别——「/search 与 /v1/tools/search 不串」这条就是场景计数断言的反向必红依据。

## 4. runner 生命周期

- 整批一份桩：main() 起跑时若 selected.some(s => s.web === "synthetic") 则 startStub({ log: env:web-stub.log.jsonl })；普通跑批（无 web: synthetic）一行都不执行。
- 每场景：web: synthetic 场景先 webStub.reset()（清日志），再设 LUMIR_ACCEPTANCE_WEB_ENDPOINTS = { deepseek, tavily, targets: { "target.test": port } }（三者同端口），并给首启 / restartApp 都传 features: ["acceptance-web"]；非 web 场景 delete 该变量、features 空。
- 收尾：finally 里 webStub.close()，不残留监听端口。

关键点：桩日志在场景开始前重置一次，场景内部的 configWrite 重启不重置——「切 DeepSeek 后零新增 Tavily」靠同一份累计日志的 count 精确 =1 钉住（若有任何一次误回落 / 误路由，计数会变 2 而判红）。

## 5. 合成 Key 与后端切换（configuration_error 先于验收 executor）

验收装配的 executor 只在 `execute()` 里被使用；而在它之前，`configuration_error()` 先跑
`resolve_web_provider`——backend 选中的后端在 config 里解析不出来时，直接 `web_provider_unconfigured`，
合成桩连一个请求都收不到（2026-12-09 首跑现场）。因此场景 config MUST 让所选后端可解析：

- Tavily：`web_access.tavily.api_key` 非空（合成占位，如 tvly-acceptance-dummy；验收 executor 内部
  用自己的 TAVILY_ACCEPTANCE_API_KEY，config 的 key 只用于通过 resolve_tavily 的非空检查）。
- DeepSeek：`providers` 里恰好一条 preset=deepseek + 非空 api_key + official base_url
  （对应 web_acceptance.rs 的 test_provider(Deepseek)）。approval 缺省 allow_all，不产 Ask 卡。

切后端用 configWrite 的 harness 整表透传（与 front-matter config.harness 同形状、同一个 writeConfig 装配）：

```yaml
- do: configWrite
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-web-synthetic-deepseek.json"
    rawProviders:
      deepseek:
        preset: deepseek
        api_key: "acceptance-dummy"
        base_url: "https://api.deepseek.com"
    web_access:
      backend: deepseek
```

$fixtures 在 loadScenario 已替换为绝对路径；writeConfig 的 harness 装配把 provider: mock + fixture 落成 providers.mock、rawProviders.deepseek 并进 providers、web_access 整表直落。缺省不写 harness = 本步不动 harness（既有 configWrite 行为一字不变）。

## 6. 场景 913 的判据

mock LLM 分两段脚本（两个 fixture）驱动：

- 阶段一（backend=tavily）：web_search → web_fetch → WEB-TAVILY-DONE。断言 harness 会话 JSONL 的 jsonlOutput：web_search / web_fetch 各 ok:true + provider:tavily。
- 阶段二（configWrite 切 deepseek + 重启）：web_search → WEB-DEEPSEEK-DONE。断言 JSONL 的 web_search ok:true + provider:deepseek。
- 桩日志（场景末统一断言）：tavily-search 恰 1、tavily-extract 恰 1、deepseek-search 恰 1、deepseek-fetch 恰 0。前两条计数在阶段二结束后仍 =1，即「零新增 Tavily」的机器判据。

成功与否由 JSONL 的 ok:true + provider 判（不被「mock 剧本收尾 marker」冒充）；后端路由由桩日志的 kind 计数判（不靠 mock fixture 声明）。两层互补：前者证成功，后者证「打到了哪个后端、且切后端后没打错」。

「feature 确实生效」的正观测：第一阶段末尾断言桩日志已含 tavily-search（漏传 --features 或漏注入 env 时 Web 走 production official、桩日志为空、该断言判红），runner 同时在 run.log 落一条 WEB-ACCEPTANCE features=acceptance-web endpoint=… 供复盘。

harness pane 用 seed.sessions 的 harnessPane: true 预置为「启动即开、重启即开」（场景 910 同款），不用 ⌘⇧A 切换——重启后 pane 若已恢复为开，⌘⇧A 会把它切关、composer 从 AX 树消失。重启后先 waitFor 分隔条，再 clickInNode composer 建立焦点（恢复把焦点移回编辑器）。
