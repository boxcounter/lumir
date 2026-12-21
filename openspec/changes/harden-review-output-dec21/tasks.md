# Tasks: harden-review-output-dec21

> 节点 1 待 Alex 裁决。

## 1. 后端

- [ ] 1.1 `Request` 增加可选 JSON 输出标记；Responses / Chat Completions 适配器按方言写参数；只对 DeepSeek 预设开启，其余预设不发
- [ ] 1.2 `ReviewOutcome::Error` 携带失败类别（超时 / 调用出错 / 输入超限 / 四种解析错误）；超时与其他调用失败按 client 错误类别区分
- [ ] 1.3 `review_gate::record_payload` 出错时写 `failure` 字段；不写模型原文
- [ ] 1.4 `DecisionReason::ReviewUnavailable` 增加失败大类字段，ts-rs 重导出 `src/bindings/**`
- [ ] 1.5 单测：DeepSeek 审查请求带 JSON 格式参数、其他预设不带；各失败类别落进记录；记录不含原文

## 2. 前端与文案

- [ ] 2.1 D1286 拆为超时 / 调用出错 / 输出不合格三条（`src/copy-data.ts`、`文案-Copy.md`）；判定依据按大类取文案；缺字段（旧载荷）退回原 D1286
- [ ] 2.2 前端单测覆盖三类文案与中英切换

## 3. 验收

- [ ] 3.1 `scripts/gate.sh quick` 与 `visual` 全绿
- [ ] 3.2 真机：用 mock `reviews` 队列注入非 JSON 输出，批准卡显示「输出不合格」文案、会话记录含 `failure`；新增或更新验收场景
- [ ] 3.3 AI 入口：豁免（审查链为 harness 内部机制）
