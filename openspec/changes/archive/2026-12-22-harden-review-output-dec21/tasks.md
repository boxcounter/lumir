# Tasks: harden-review-output-dec21

> 节点 1 已通过（Alex 2026-12-21「立项修。」「两件事都做。」「采纳 B」「提示词不改」）。独立评审指出预设白名单与模型清单规格冲突后，Alex 2026-12-21 裁决「使用方案2」：逐 provider / 逐模型声明。

## 1. 后端

- [x] 1.1 `HarnessModelSpec.json_object`：缺键 `false` 不告警，非布尔 `false` + `harness_model_json_object_invalid` 并保留模型；`HarnessConfig::json_object_supported(provider, model)` 精确匹配
- [x] 1.2 `WireApi::supports_json_object`：只有 Responses / Chat Completions；审查调用发送闸 = 审查调用 && wire 支持 && 目标模型声明；删除 `json_output_supported(preset)` 白名单
- [x] 1.3 `ReviewOutcome::Error` 携带失败类别；超时只认传输层类型化信号
- [x] 1.4 `review_gate::record_payload` 出错时写 `failure` 与 `code`；不写模型原文
- [x] 1.5 `DecisionReason::ReviewUnavailable` 增加失败大类字段
- [x] 1.6 settings：`ModelDraft.json_object` / `ModelInput.json_object`，已知键白名单收编，生效 Base URL 或 wire 实际变化时同笔清除该 provider 全部声明
- [x] 1.7 ts-rs 重导出 `src/bindings/**`；受保护键入口文案改为手编 `harness.review.provider` / `harness.review.model`，重写 `protected.json`
- [x] 1.8 测试：两种方言各写各的参数、Anthropic Messages 不发、同名模型跨 provider 隔离、同预设多模型逐模型、非审查调用不发；设置保存往返、端点或协议变化清除、写同值不清

## 2. 前端与文案

- [x] 2.1 D1446–D1448：批准卡失败原因三类，缺字段退回 D1286
- [x] 2.2 D1449–D1451：模型表列头「JSON」（短标签）、协议不支持、端点已变；行读屏名 D1453
- [x] 2.3 设置面模型表新增复选框列；协议不支持或端点已变时禁用并说明
- [x] 2.4 前端单测覆盖文案、草稿往返、逐模型隔离与禁用三态

## 3. 文档

- [x] 3.1 `docs/specs/config-reference.md` 补 `models[].json_object` 与换审查模型的入口；重新生成内置 `lumir` skill

## 4. 验收

- [x] 4.1 `scripts/gate.sh quick`（18/18）与 `visual`（20/20）全绿，均在合并 master 后的提交上
- [x] 4.2 真机（场景 `1323-review-output-invalid-dec21`，后台跑道）：mock `reviews` 注入非 JSON 输出，批准卡显示「输出不合格」、记录含 `failure`、不含原文；最终提交上重跑 PASS
- [x] 4.3 本机配置：给当前审查目标 `deepseek` / `deepseek-flash` 的模型条目加 `json_object: true`（只加这一行；审查目标未改；原文件备份为 `config.json.bak-20261222`）
- [x] 4.4 AI 入口：豁免（审查链为 harness 内部机制）
