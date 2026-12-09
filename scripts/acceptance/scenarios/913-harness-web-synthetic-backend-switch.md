---
# change add-acceptance-web-build-dec09：Web Search / Fetch 成功链路在真实 WKWebView 的合成桩验收。
#
# 本场景在 `web: synthetic` 下由 runner 用 --features acceptance-web 起实例，并把
# LUMIR_ACCEPTANCE_WEB_ENDPOINTS 指向 scripts/acceptance/stubs/web-stub.mjs（DeepSeek / Tavily 两套
# 形状 + 预检目标站同进程分派）。mock LLM 只驱动确定的两轮工具调用，成功与否由桩的请求日志与
# harness 会话 JSONL 的 ok:true 判，不依赖任何真实 Key / 配额。
#
# 关键：验收装配（executor）只在「config 能解析出所选后端」之后才被使用——configuration_error
# 先跑 resolve_web_provider。因此 Tavily 阶段必须给非空 web_access.tavily.api_key（合成占位），
# DeepSeek 阶段必须有一条 preset=deepseek + 非空 key + official base_url 的 provider 条目
# （对应 web_acceptance.rs 的 set_tavily / test_provider(Deepseek)），否则在触达合成桩之前就
# web_provider_unconfigured。
#
# 分两段：① backend=tavily 下 Search + Fetch 各成功一次（桩记录 tavily-search / tavily-extract 各 1）；
# ② configWrite 把 backend 切到 deepseek 并重启，下一次 web_search 命中 DeepSeek 桩（deepseek-search 1），
# 且同一份累计桩日志里 Tavily 请求数不增（「零新增 Tavily」由 count 精确 =1 钉住）。
#
# harness pane 用 seed.sessions 的 harnessPane: true 预置为「启动即开、重启即开」（场景 910 同款），
# 不用 ⌘⇧A 切换——重启后 pane 若已恢复为开，⌘⇧A 会把它切关，导致 composer 不在 AX 树里。
id: "913-harness-web-synthetic-backend-switch"
item: 913
tier: full
web: synthetic
title: Web 合成桩成功链路：Tavily Search+Fetch 各一次，切 DeepSeek 后下一请求走 DeepSeek、Tavily 零新增
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-web-synthetic-tavily.json"
    web_access:
      backend: tavily
      tavily:
        api_key: "tvly-acceptance-dummy"
seed:
  registry:
    - { id: acc-web913, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-web913:
      panes:
        - { tabs: [harness-note.md], active: harness-note.md }
      ratio: 0.5
      harnessPane: true
steps:
  - name: 等 harness pane 按存储装配
    do: waitFor
    waitFor:
      has: ["分隔条", "/AXButton \\(发送\\)/", "问点什么"]
    timeoutMs: 40000
  - name: 抢前台
    do: focusWindow
    retries: 4
  - name: 发送 Tavily 搜索+抓取提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|webtav" }
    text: "webtav"
  - name: 发送
    do: key
    key: enter
  - name: 等 Tavily 循环收尾
    do: waitFor
    waitFor:
      has: ["WEB-TAVILY-DONE"]
    timeoutMs: 60000
  - name: Tavily 成功链路逐条落盘（含合成桩触达的正观测）
    expect:
      - label: web_search 成功 provider=tavily
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: web_search
            has:
              ok: true
              provider: tavily
      - label: web_fetch 成功 provider=tavily
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: web_fetch
            has:
              ok: true
              provider: tavily
      - label: 合成桩已收到 Tavily Search（acceptance-web 构建 + env 注入的正观测）
        file:
          path: "env:web-stub.log.jsonl"
          has: '"kind":"tavily-search"'
  - name: 切到 DeepSeek（configWrite 整表换 backend + 重启）
    do: configWrite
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
  - name: 等重启后 pane 重新装配（harnessPane 种子仍在位，重启后仍开）
    do: waitFor
    waitFor:
      has: ["分隔条", "/AXButton \\(发送\\)/"]
    timeoutMs: 60000
  - name: 抢前台
    do: focusWindow
    retries: 4
  - name: 点 composer 建立输入焦点（重启/恢复把焦点移回编辑器）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 发送 DeepSeek 搜索提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|webds" }
    text: "webds"
  - name: 发送
    do: key
    key: enter
  - name: 等 DeepSeek 循环收尾
    do: waitFor
    waitFor:
      has: ["WEB-DEEPSEEK-DONE"]
    timeoutMs: 60000
  - name: 桩日志计数：Tavily 各一次、DeepSeek 搜索一次、DeepSeek Fetch 零次（切换后 Tavily 零新增）
    expect:
      - label: Tavily Search 恰一次
        file:
          path: "env:web-stub.log.jsonl"
          count: { pattern: '"kind":"tavily-search"', exact: 1 }
      - label: Tavily Extract 恰一次
        file:
          path: "env:web-stub.log.jsonl"
          count: { pattern: '"kind":"tavily-extract"', exact: 1 }
      - label: DeepSeek Search 恰一次（切换后下一请求命中 DeepSeek 桩）
        file:
          path: "env:web-stub.log.jsonl"
          count: { pattern: '"kind":"deepseek-search"', exact: 1 }
      - label: DeepSeek Fetch 零次（本场景第二阶段只搜索）
        file:
          path: "env:web-stub.log.jsonl"
          count: { pattern: '"kind":"deepseek-fetch"', exact: 0 }
  - name: DeepSeek 成功链路落盘
    expect:
      - label: web_search 成功 provider=deepseek
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: web_search
            has:
              ok: true
              provider: deepseek
---

# 913 —— Web 合成桩成功链路与后端切换

判据落在「真实 socket 记录」上，不靠 mock fixture 声明的结果：桩的 JSONL 日志逐行记录
method / path / kind / body，场景按 `kind` 计数（Tavily `/search` 与 DeepSeek `/v1/tools/search`
都含子串 `/search`，按 path 计数会串，故桩给稳定判别字段 kind）。成功与否由 harness 会话 JSONL
的 `ok:true + provider` 判，后端路由由桩日志的 kind 计数判。

「切 DeepSeek 后零新增 Tavily」的机器判据：桩日志在场景开始前重置一次、configWrite 重启不重置，
故第二阶段结束后 `tavily-search` 与 `tavily-extract` 的 count 仍精确 =1——若有任何一次后端误回落
或误路由到 Tavily，计数会变 2 而判红。

「acceptance-web 构建 + env 注入确实生效」的正观测：第一阶段末尾断言桩日志已含 `tavily-search`。
若 runner 漏传 --features acceptance-web（或漏注入 env），Web 会走 production official 装配、
桩日志为空，该断言判红（而不是静默地只在结尾的 count 上含糊失败）。

真机跑批命令（lead）：`node scripts/acceptance/run.mjs 913`（runner 自动用 --features acceptance-web
起实例并注入端点；普通场景不受影响）。
