# Tasks: harden-review-output-dec21

> 节点 1 已通过（Alex 2026-12-21「立项修。」「两件事都做。」「采纳 B」「提示词不改」）。

## 1. 后端

- [x] 1.1 审查调用经 client 装配请求 JSON 输出模式：Responses 写 `text.format = {type: json_object}`、Chat Completions 写 `response_format`；只对 DeepSeek 发（`json_output_supported`）。DeepSeek 当前仅允许 Responses，另一方言只测适配器。
- [x] 1.2 `ReviewOutcome::Error` 携带失败类别（超时 / 调用出错 / 输入超限 / 四种解析错误）；超时与其他调用失败按 client 错误类别区分
- [x] 1.3 `review_gate::record_payload` 出错时写 `failure` 字段；不写模型原文
- [x] 1.4 `DecisionReason::ReviewUnavailable` 增加失败大类字段，ts-rs 重导出 `src/bindings/**`
- [x] 1.5 单测：DeepSeek 审查请求带 json_object 参数、其他预设不带；各失败类别落进记录；记录不含原文

## 2. 前端与文案

- [x] 2.1 新增 D1374–D1376 三条（超时 / 调用出错 / 输出不合格）（`src/copy-data.ts`、`文案-Copy.md`）；判定依据按大类取文案；缺字段（旧载荷）退回原 D1286
- [x] 2.2 前端单测覆盖三类文案与中英切换

## 3. 验收

- [x] 3.1 `scripts/gate.sh quick` 与 `visual` 全绿
- [x] 3.2 真机：用 mock `reviews` 队列注入非 JSON 输出，批准卡显示「输出不合格」文案、会话记录含 `failure`；新增或更新验收场景
- [x] 3.3 AI 入口：豁免（审查链为 harness 内部机制）
