# Proposal: 审查模型输出加固——JSON 输出模式与失败可诊断

- Change ID: harden-review-output-dec21
- 日期: 2026-12-21
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0011](../../../docs/adr/) 第 7 节（审查模型）

## 先看这里

2026-12-21 Alex 第一次在「审查代批」档遇到批准卡，卡上写「审查模型超时或出错，转交你确认」。排查结论：审查调用 2.9 秒正常返回（超时是 30 秒），但输出没通过严格格式校验（记录码 `harness_review_invalid`），按设计转人工。降级行为正确，暴露的是两个缺口：

- **失败率可以降**：审查请求只靠提示词要求模型输出 JSON，没有启用 provider 的 JSON 输出模式。低推理档模型偶尔加代码块或多说一句，就整次作废。
- **失败无法诊断**：具体是哪种格式错误只打在 app 的 stderr 上，会话记录里只有笼统的 `invalid`；卡片文案也把超时、调用出错、输出不合格混成一句「超时或出错」。这次的真实输出因此已无从查证。

## Why

审查失败会把本该自动放行的动作推给人，直接抵消「审查代批」档的价值。失败又查不出原因，就无法判断该换模型、改提示词还是修解析。

## What Changes

逐条对应 `specs/harness/spec.md` 对「审查模型」requirement 的 MODIFIED：

1. **JSON 输出模式**：审查请求对已核实的 provider 带上 JSON 输出参数（Responses：`text.format = {type: "json_object"}`；Chat Completions：`response_format = {type: "json_object"}`）。本次只对 DeepSeek 开启（[DeepSeek Responses 兼容表](https://api-docs.deepseek.com/guides/responses_api/)）；其余 provider 不发。严格解析保留不放宽。推理档与「无工具」契约不变，提示词不改。
2. **失败分类留痕**：会话 JSONL 的 `review` 记录在出错时增加 `failure` 字段，取值 `timeout` / `call_failed` / `input_too_large` / `not_json_object` / `wrong_shape` / `bad_decision` / `empty_rationale`。只记类别，MUST NOT 记模型原文（原有「不回显动作内容」的约束不变）。
3. **卡片文案按类别区分**：判定依据 `review_unavailable` 带上失败大类（超时 / 调用出错 / 输出不合格），批准卡分别显示，不再统一写「超时或出错」。

## 不做什么

- 不放宽解析（不从代码块里捞 JSON）：防注入的严格契约是原设计的有意选择。
- 不加审查重试：重试会叠加延迟与配额，先用 JSON 模式与留痕看真实失败率再说。
- 不改降级行为：交互会话转人工、无人值守按拒绝，保持不变。
- 不记录审查模型原文输出。

## 实测依据（2026-12-21，deepseek-flash，敌对提示词诱导代码块与错字段，每种 5 次）

| 机制 | 通过严格解析 | 现象 |
|---|---|---|
| `json_schema` strict + 低推理档 | 0/5 | 参数被接受但不生效，仍输出说明 + 代码块 |
| `json_object` + 低推理档 | 0/5 | 说明与代码块被去掉，字段随提示词错 |
| 强制工具调用 + 关闭思考 | 4/5 | 形状最强，但须关闭思考 |

结论：DeepSeek 上没有能保证形状的机制。`json_object` 消除最可能的真实失败形态（说明文字 + 代码块），保留思考；字段形状错误靠严格解析兜底，由留痕观察频率。

## 裁决记录

- 2026-12-21 Alex：「立项修。」「两件事都做。」探针推翻协议层根治后，Alex 裁决「采纳 B」「提示词不改」：JSON 输出模式 + 失败留痕 + 文案拆分。
- 不加自动重试；只开 DeepSeek，其余 provider 核实后另开，generic 永不默认开。

## 影响面

- 后端：`src-tauri/src/harness/{review.rs, review_gate.rs, llm.rs, turn.rs, permissions.rs}`；`DecisionReason` 改形，重导出 `src/bindings/**`。
- 前端：`src/harness-panel.ts` 判定依据文案；`src/copy-data.ts` 与 `文案-Copy.md` 拆分 D1286 为三条。
- AI 入口：豁免，理由是审查链是 harness 内部机制，模型不直接使用该功能。