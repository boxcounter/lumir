# Proposal: 审查模型输出加固——JSON 输出模式与失败可诊断

- Change ID: harden-review-output-dec21
- 日期: 2026-12-21
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0011](../../../../docs/adr/0011-harness-sandbox-and-auto-review.md) 第 7 节（审查模型）

## 先看这里

2026-12-21 Alex 第一次在「审查代批」档遇到批准卡，卡上写「审查模型超时或出错，转交你确认」。排查结论：审查调用 2.9 秒正常返回（超时是 30 秒），但输出没通过严格格式校验（记录码 `harness_review_invalid`），按设计转人工。降级行为正确，暴露的是两个缺口：

- **减少格式错误的机会**：审查请求只靠提示词要求模型输出 JSON，没有启用 provider 的 JSON 输出模式。低推理档模型偶尔加代码块或多说一句，就整次作废。
- **失败无法诊断**：具体是哪种格式错误只打在 app 的 stderr 上，会话记录里只有笼统的 `invalid`；卡片文案也把超时、调用出错、输出不合格混成一句「超时或出错」。这次的真实输出因此已无从查证。

## Why

审查失败会把原本可由模型判定的动作推给人，直接抵消「审查代批」档的价值。失败又查不出原因，就无法判断该换模型、改提示词还是修解析。

## What Changes

逐条对应 `specs/harness/spec.md` 对「审查模型」requirement 的 MODIFIED：

1. **JSON 输出模式按模型声明**（MODIFIED「模型清单声明」「审查模型」）：`harness.providers.<id>.models[]` 新增布尔 `json_object`，缺键按 `false` 且不告警，非布尔值按 `false` + warning 并保留该模型。审查请求按实际审查目标的 provider id + model id 精确查这项声明：声明 `true` 且 wire 为 Responses 时写 `text.format = {type: "json_object"}`，为 Chat Completions 时写 `response_format = {type: "json_object"}`；Anthropic Messages 没有该参数，永不发送。不按预设、厂商名或模型名推断。会话、标题与图片命名调用不读这项声明。严格解析不放宽，推理档与「无工具」契约不变，提示词不改。
2. **失败分类留痕**：会话 JSONL 的 `review` 记录在出错时增加 `failure` 字段，取值 `timeout` / `call_failed` / `input_too_large` / `not_json_object` / `wrong_shape` / `bad_decision` / `empty_rationale`。超时只认传输层的类型化超时信号，不按耗时或错误文案推断。只记类别，MUST NOT 记模型原文。
3. **卡片文案按类别区分**：判定依据 `review_unavailable` 带上失败大类（超时 / 调用出错 / 输出不合格），批准卡分别显示，不再统一写「超时或出错」。
4. **设置面逐模型编辑**（MODIFIED settings「模型接入的编辑面」「设置写通道」）：模型表新增「JSON 对象输出」复选框列；当前 wire 不支持时禁用并说明原因。保存时若该 provider 的生效 Base URL 或 wire 方言改变，同笔清除全部模型的 `json_object`，须在新端点重新确认后再勾选；写同值或无关编辑不清。
5. **换审查模型的入口说清楚**（MODIFIED settings「受保护配置的拒绝与说明」）：审查目标由 `config.json` 的 `harness.review.provider` / `harness.review.model` 决定，只能手编；AI 的 `settings_update` 仍整笔拒绝。原文案写「设置面板的审查分区」，但该分区不存在，改为如实指向手编入口。

## 不做什么

- 不放宽解析（不从代码块里捞 JSON）：防注入的严格契约是原设计的有意选择。
- 不加审查重试：重试会叠加延迟与配额，先用 JSON 模式与留痕看真实失败率再说。
- 不改降级行为：交互会话转人工、无人值守按拒绝，保持不变。
- 不记录审查模型原文输出。

## 实测依据（2026-12-21，deepseek-flash，敌对提示词诱导代码块与错字段，每种 5 次）

| 机制 | 通过探针字段检查 | 现象 |
|---|---|---|
| `json_schema` strict + 低推理档 | 0/5 | 未通过字段检查；单独的包装探针还观察到说明和代码块 |
| `json_object` + 低推理档 | 0/5 | 单独的包装探针返回纯 JSON；错字段探针未通过检查 |
| 强制工具调用 + 关闭思考 | 4/5 | 形状最强，但须关闭思考 |

探针只比较了少量合成样本，判据仅检查字段集合与 decision 取值，不能推断线上错误率，也无法确定原事件的解析子类型。选择 `json_object` 减少非 JSON 包装，保留思考与本地严格解析。字段不合格仍按原规则转人工或拒绝。


以上探针结论说明：没有协议机制能保证字段形状；JSON 模式只减少「说明文字 + 代码块」这类包装失败。是否对某个模型开启，取决于它在该 provider 端点下是否真的接受该参数，所以由用户逐模型声明，而不是由代码按厂商判断。

## 裁决记录

- 2026-12-21 Alex：「立项修。」「两件事都做。」探针推翻协议层根治后，Alex 裁决「采纳 B」「提示词不改」：JSON 输出模式 + 失败留痕 + 文案拆分。不加自动重试。
- 2026-12-21 独立评审指出：按 DeepSeek 预设硬编码与「模型清单是模型能力唯一声明源」的现行规格冲突。
- 2026-12-21 Alex：「使用方案2」——JSON 输出模式改为逐 provider / 逐模型显式声明，取消预设白名单。

## 迁移

只有一个用户、一份配置。实现合并后，在 Alex 的本机 `config.json` 里给当前审查目标 `deepseek` / `deepseek-flash` 的模型条目加 `"json_object": true`，其余模型保持缺省关闭。不做兼容层：旧配置缺这个键就是关闭，行为退回「只靠提示词约束格式」，仍由严格解析兜底。

## 影响面

- 后端：`config.rs`（模型声明解析与能力查询）、`harness/llm.rs`（审查调用的 wire 参数）、`settings.rs`（快照、写入、端点变化时清除声明）、`settings_guard.rs`（受保护键入口文案）、`harness/{review.rs, review_gate.rs, turn.rs, permissions.rs}`（失败分类与判定依据）；重导出 `src/bindings/**`。
- 前端：`src/settings-panel.ts` 模型表复选框；`src/harness-panel.ts` 判定依据文案；`src/copy-data.ts` 与 `文案-Copy.md` 新增 D1446–D1453（原取 D1374–D1381，与已合入 master 的 cron 条目撞号，合并时顺延改号）。
- 文档：`docs/specs/config-reference.md` 与内置 `lumir` skill 补 `json_object` 和换审查模型的入口。
- AI 入口：豁免。审查链是 harness 内部机制。模型的 `settings_update` 改不了这两样：审查目标是受保护键，`models` 清单不在可写键白名单里；`json_object` 只能经设置面或手编修改。
## 节点 2：归档前记录

1. **方案已批准**：节点 1 Alex 2026-12-21「立项修。」「两件事都做。」「采纳 B」「提示词不改」；独立评审指出预设白名单与模型清单规格冲突后，Alex 裁决「使用方案2」；设置面板基线更新 Alex 2026-12-22「基线可以更新。」。实现期没有静默扩 scope：预设白名单改为逐模型声明是 Alex 的裁决；文案改号 D1446–D1453 与验收项改号 1323 是合并 master 时撞号的机械处理；等价地址比较是评审 P2 的修复。
2. **独立 reviewer**：`review-s2`（非作者、只读）。结论 clean / merge，绑定 `f9dcf25b96db37ed71e6cb12671da511644658aa`（已并入 master `6ece91db` 的候选，范围 `git diff master...f9dcf25b`）。四轮记录见 `.local/missions/harden-review-output-dec21/review-final-f9dcf25b.md`：第一轮 1 条 P2（等价地址误判端点变化），修复后三轮均 clean。本记录与任务勾选是归档前唯一的增量，属文档层，同一 reviewer 的确认追加在同一份记录文件里。
3. **tasks**：1.1–1.8、2.1–2.4、3.1、4.1–4.4 全部勾选，无放弃项。
4. **门禁与真机**（证据目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/harden-review-output-dec21/`）：machine —— `quick-merged.log` `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`、`visual-merged.log` `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`，均在 `f9dcf25b` 上；native —— `native-final-1323.log` 与 `native-final-1323/steps.md`，后台跑道 1/1 PASS，未登记前后台等效。真实 provider 合成验证 `probe.md` 只有 2 条样本，只证明调用链，不估计失败率。
5. **规格对账（归档前读数）**：`node scripts/openspec-archive-check.mjs` PASS（10 份 delta、28 条 MODIFIED、517 段，无静默丢段）；`openspec validate --all --strict` 39 passed / 0 failed；`docs/backlog.md` 归档跟踪队列有且仅有一条本 change 的条目。
## 节点 2：归档后记录

- 归档提交：`4ea8244a`（归档目录 `openspec/changes/archive/2026-12-22-harden-review-output-dec21/`、并入后的 `openspec/specs/harness/spec.md` 与 `openspec/specs/settings/spec.md`、以及 `docs/backlog.md` 归档队列条目的移除）。
- 包装器输出：`Totals: + 0, ~ 5, - 0, → 0`（harness 2 条、settings 3 条 MODIFIED），`Change 'harden-review-output-dec21' archived as '2026-12-22-harden-review-output-dec21'`。
- 修链读数：归档后修链 1 处（`proposal.md` 的 ADR 链接由 `../../../` 改为 `../../../../`），`openspec-links: PASS（校验 793 条相对链接）`。
- 内置 lumir skill：包装器重新生成后无变化。
- 归档后审计：`node scripts/openspec-archive-check.mjs --archived harden-review-output-dec21` → `PASS（5 条 MODIFIED，对比 95 段；人工恢复 0 段，声明认领 0 段）`。
