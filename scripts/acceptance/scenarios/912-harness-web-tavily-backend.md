---
# change add-harness-web-tavily-dec08：Web 后端切到 Tavily 的设置面与 Ask 预览。
#
# **本场景不调用真实 Tavily API**：配置里只有合成占位 Key，走 approval=ask 后**拒绝**，
# 请求一次都不外发（能力检查 → 批准卡 → 拒绝，零 provider 请求）。
# 设置面 / Ask 预览 / 拒绝零外发在 dev 构建即可验。Search / Fetch 的成功路径与「把
# config.web_access.backend 切到 Tavily / DeepSeek 后请求改走对应后端」由
# `cargo test --features acceptance-web --test web_acceptance` 的
# `acceptance_assembly_follows_config_backend_in_both_directions` 覆盖（经 ConfiguredWebToolPort::new）。
# 真机成功路径归 lead 真机批：需要 `acceptance-web` 构建 + LUMIR_ACCEPTANCE_WEB_ENDPOINTS
# **同时给出 deepseek 与 tavily 两个合成端点**（验收装配按配置选后端；env.backend 若写了必须与
# 配置一致，否则响亮失败）。tasks 5.5 / 5.6 因此保持未勾。
#
# 原提案把场景号写成 909，但 909 已由 harness-steer-preempt-thinking-only 占用；本 change
# 顺延取 912（910 / 911 由同批图片 change 占用），行为不变。
id: "912-harness-web-tavily-backend"
item: 912
tier: full
title: Web 后端 Tavily：设置面就地 Key、无 DeepSeek 条目、Ask 预览按后端呈现、拒绝零外发
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-web-fetch.json"
    # 没有 DeepSeek provider 条目：Tavily 后端解析只要求自己的 Key，不读取 providers。
    web_access:
      backend: tavily
      approval: ask
      tavily:
        # 合成占位 Key（不是真实凭据）；拒绝路径不发请求，Key 不外发。
        api_key: "tvly-acceptance-dummy"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: pane 在位
        ax: { has: "分隔条" }
  - name: 抢前台
    do: focusWindow
    retries: 4
  - name: 发送 Web 抓取提问（mock LLM 触发 web_fetch）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|webtav" }
    text: "webtav"
  - name: 发送
    do: key
    key: enter
  - name: 等批准卡（approval=ask；能力检查通过才出卡）
    do: waitFor
    waitFor:
      has: ["要抓取这个网页吗？"]
    timeoutMs: 30000
    expect:
      - label: 后端名按实际解析值呈现——tavily，而不是 DeepSeek
        ax: { has: "tavily" }
      - label: 完整 URL
        ax: { has: "https://example.com/a" }
      - label: 计费按 Tavily 口径（Extract 每 5 个成功 URL 1 credit）
        ax: { has: "每 5 个成功 URL 1 credit" }
      - label: 外发文案写 Tavily，不写「发往 DeepSeek」
        ax: { has: "再把 URL 发往 Tavily 提取" }
      - label: 预览卡不出现 DeepSeek 外发说明
        ax: { not: "发往 DeepSeek 抓取" }
      - label: 仍然是网页批准卡，不是命令闸
        ax: { not: "要运行这条命令吗？" }
      - shot: 01-Tavily-Ask预览
  - name: 拒绝（零 provider 请求）
    do: click
    target: { role: AXButton, name: "^拒绝$" }
  - name: 等循环收尾
    do: waitFor
    waitFor:
      has: ["WEB-FETCH-DONE"]
    timeoutMs: 30000
    expect:
      - label: 终态是已拒绝
        ax: { has: "已拒绝" }
      - label: 拒绝调用不产生执行审计块
        ax: { not: "尝试次数" }
  - name: JSONL 记录只有 approval_rejected（证明没有外发）
    expect:
      - label: web_fetch 结果只有 approval_rejected
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: web_fetch
            has:
              ok: false
              code: approval_rejected
  - name: ⌘, 打开设置面板
    do: keys
    keys: ["cmd+,"]
  - name: 等设置面板可观测终态
    do: waitFor
    waitFor:
      has: ["Web 后端", "Tavily API Key"]
    timeoutMs: 20000
  - name: 设置面按后端显示 Tavily 状态与就地 Key 编辑
    expect:
      - label: 后端单选行在位（含缺省徽标语义）
        ax: { has: "Web 后端" }
      - label: Tavily Key 已配置（只回状态，不回完整 Key）
        ax: { has: "Tavily Key 已配置" }
      - label: Tavily 后端不出现「前往模型接入」
        ax: { not: "前往模型接入" }
      - label: 说明行显示 Tavily credits 计费（不是 DeepSeek 的 5 元 / 1000 次）
        ax: { has: "1,000 credits" }
      - label: Tavily 后端下不出现 DeepSeek 计价
        ax: { not: "每次成功请求 5 元 / 1000 次" }
      - shot: 02-Tavily设置面
  - name: 关闭设置面板
    do: key
    key: escape
---

# 912 —— Web 后端 Tavily 的设置面与 Ask 预览

判据边界：本场景只证明「无 DeepSeek 条目也能解析 Tavily」「预览按后端名与计费口径呈现」
「拒绝路径零外发」「设置面就地 Key 与状态」。成功路径（Search / Fetch 各一次、把 backend 切回
DeepSeek 后请求改走 DeepSeek）由 `web_acceptance` 的配置驱动双向测试在本地合成端点上覆盖；
真机复跑需要 acceptance-web 构建 + `LUMIR_ACCEPTANCE_WEB_ENDPOINTS` 同时给出两个合成端点，
归 lead 的真机批。
