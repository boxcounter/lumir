# harness 增量规格

> 起草注记（非规格正文）：本 change 是 **MODIFIED ×1**，整条复制 living 的「运行中消息注入（steer）」
> requirement 再改（MODIFIED 是整块替换，漏抄的段落会在归档时静默消失）。改动点：D1131 文案改为
> 「已按你的消息转向」、标注只在被抢占响应产出了可见正文时出现、live 与快照恢复同判据（新增两条
> Scenario）。范围依据 Alex 2026-12-08 裁决 5A（见 [proposal.md](../../proposal.md)）。D1134
> 「未执行：被你的消息打断」描述的是未执行调用，不在本条改动范围。

## MODIFIED Requirements

### Requirement: 运行中消息注入（steer）

会话在途时（模型生成、工具循环进行中、等待批准、停止中）发出的消息 SHALL 进入本轮收件箱，并在**下一个轮首**
（下一轮 provider 往返开始之前）作为新的用户项注入同一轮。注入 MUST NOT 中止或回滚在途的 tool call 与
已产出内容，MUST NOT 出现在同一轮的 `function_call` 与其 `function_call_output` 之间。
tool call 执行中 MUST NOT 被 steer 打断。

**最后一轮**：本轮响应不带 tool call、循环即将结束时到达的 steer SHALL 中止当前流式输出、保留已产出内容、
把消息送回模型并在同一轮继续；被抢占的半截回答 SHALL 标注「已按你的消息转向」，MUST NOT 标注「已停止」
（那是用户主动停止的语义）。用户已请求停止时 steer MUST NOT 抢占、MUST NOT 撤销停止。
抢占中止流式输出时，该响应里**已完整解析但尚未执行**的 tool call SHALL 保留调用项，并为每个合成一条
**配对**的 `function_call_output`（内容为明确的「未执行：被你的消息打断」），成组压栈（全部调用项在前、
全部输出项在后），steer 用户项在其后；下一条 `llm_request` MUST NOT 出现悬空 `function_call`。
参数不完整（无法解析成合法 JSON）的调用 SHALL NOT 进入 `input`。本条保护的是「执行中」的调用，
与「tool call 执行中 MUST NOT 被 steer 打断」相容。

**标注与呈现**：半截回答的转向标注 SHALL 只在被抢占的响应产出了**可见**助手正文时出现（可见 =
正文 `trim` 后非空；只有空白字符不算）；该响应没有可见正文（只有思考、或只有已完整解析但尚未执行的
tool call、或只有空白字符）时 MUST NOT 出现标注。live 与快照恢复 SHALL 以同一判据呈现同一结果——标注的
有无与文案一致，MUST NOT 由任一渲染侧按 DOM 内容、正文或时序各自推断。

**收口与竞态**：注入请求到达时本轮已结束，或本轮因停止 / 失败 / 触顶 / 自动压缩而收口时收件箱仍非空，
SHALL 自动以收件箱内容起一次普通交互轮，MUST NOT 让用户重发。自动压缩进行中 MUST NOT 注入。

**内容与预检**：steer 消息 SHALL 走与普通消息同一份投递投影与预检（附件、显式 Skill 引用、编辑器上下文块、
图片能力闸），MUST NOT 另立一套。轮首注入 SHALL NOT 增加工具循环的轮次计数；最后一轮抢占后的续跑轮 SHALL
照常计入轮次并受 `loop_max` 约束，触顶时收件箱按收口口径转新一轮。注入项 SHALL 照常计入上下文用量。

**留存与呈现**：注入项在被消费之前 MUST NOT 进入 `input`、面板或留存文件；消费后与既有用户消息同口径进入
`input`、面板与 `llm_request.messages`，并带机器字段标明「运行中注入」，来源 MUST NOT 由正文文本推断。
消费之前该消息 SHALL 以「待注入」态可见并 SHALL 可撤回——撤回只从收件箱移除、原文回填输入区，
MUST NOT 产生任何文件变化。收件箱 SHALL 按到达顺序消费，MUST NOT 提供重排。同一请求重复到达 SHALL 只入队一次。

**入口**：处理中态的发送钮与 Enter SHALL 发送 steer 消息；停止 SHALL 由独立停止钮承担（见「发送与停止」）。

#### Scenario: 工具循环中注入

- **WHEN** 一轮对话处于工具循环中（模型已发起一批 tool call、结果尚未全部回填），用户发送一条消息
- **THEN** 该消息进入收件箱并以「待注入」态可见；在途 tool call 全部执行完、结果回填之后的下一轮首注入同一轮；
  本轮不产生中断事件

#### Scenario: 等待批准中注入

- **WHEN** 面板有待决批准项时用户发送一条消息
- **THEN** 消息进入收件箱，批准卡保持待决；批准决策之后的下一轮首注入同一轮

#### Scenario: 最后一轮打断式注入

- **WHEN** 模型正在输出最终回答（本轮响应不带 tool call）时用户发送一条消息
- **THEN** 流式输出中止，已产出正文保留在 transcript 并标注「已按你的消息转向」；该消息在同一轮内送回模型，
  模型据此继续；MUST NOT 产生「已停止」标注或 `aborted` 终态

#### Scenario: 无可见正文的抢占不出现标注

- **WHEN** steer 抢占了最后一轮的流式输出，但该响应在被收流前只有思考（或只有已完整解析、尚未执行
  的 tool call，或只有空白字符），没有任何可见正文（`trim` 后非空）
- **THEN** 已产出的思考 / 调用项 / 空白正文照常保留在留存与 `input`，但 transcript MUST NOT 出现
  转向标注；快照恢复同样 MUST NOT 出现标注（恢复路径只为可见正文的抢占轮落面板行）

#### Scenario: live 与快照恢复的标注一致

- **WHEN** 一次抢占式注入发生后，分别观察 live transcript 与快照恢复（webview 重载 / 中途接管）后的同一会话
- **THEN** 两处标注的有无一致：被抢占响应有可见正文时都出现同一文案的标注，没有可见正文时都不出现；
  标注都落在带正文的 assistant 消息上，MUST NOT 落在其后的工具行之下

#### Scenario: tool call 执行中不被打断

- **WHEN** 一条长 tool call 正在执行时用户发送一条消息
- **THEN** 该 tool call 执行到底、结果照常回填；消息等下一轮首注入，MUST NOT 中止该调用

#### Scenario: 竞态转新一轮

- **WHEN** 消息到达时本轮刚好已结束
- **THEN** 该消息按普通发送自动转为新一轮，MUST NOT 要求用户重发

#### Scenario: 停止中注入不撤销停止

- **WHEN** 用户已请求停止、轮次尚未收口时发送一条消息
- **THEN** 消息进入收件箱，停止照常收口（`aborted` 终态、已产出内容标注「已停止」）；
  收口后以该消息自动起新一轮

#### Scenario: 收件箱撤回

- **WHEN** 一条消息仍在收件箱（尚未被轮首消费），用户撤回它
- **THEN** 该消息从收件箱移除并从显示面消失，原文回填输入区；`input`、面板与留存文件均不变

#### Scenario: 重复请求幂等

- **WHEN** 同一 steer 请求因重试重复到达
- **THEN** 只入队一次，模型上下文里只出现一条该消息

#### Scenario: 注入不落在项序禁区

- **WHEN** 注入项被消费并进入 `input`
- **THEN** 它出现在本轮全部 `function_call` 与 `function_call_output` 之后；MUST NOT 出现在两者之间

#### Scenario: 自动压缩中不注入

- **WHEN** 自动压缩正在进行时用户发送一条消息
- **THEN** 消息留在收件箱，本轮收口后按竞态口径转新一轮；压缩结果不受影响

#### Scenario: 内容能力与预检同口径

- **WHEN** steer 消息带图片附件而当前模型未声明 vision 能力
- **THEN** 按既有图片能力闸拒绝（`harness_image_unsupported`），消息不进收件箱、输入区内容保留

#### Scenario: 轮次计数与用量

- **WHEN** 一轮里在轮首注入了一条 steer 消息
- **THEN** 工具循环的轮次计数不因这次注入增加；注入项计入上下文用量读数

#### Scenario: 抢占时未执行的 tool call 保留调用项并合成配对输出

- **WHEN** steer 在流式期间抢占了某一轮，而该轮响应带已完整解析但尚未执行的 tool call
- **THEN** 这些调用不执行，但调用项 SHALL 进入 `input`，且每个调用项都有一条配对的
  `function_call_output`（内容为「未执行：被你的消息打断」）；调用项成组在输出项之前，steer 用户项在其后；
  会话里 MUST NOT 出现悬空 `function_call`；面板上这些调用 SHALL 带「未执行」标记；
  该响应产出了可见正文时，已产出正文保留并标注「已按你的消息转向」

#### Scenario: 抢占时参数不完整的调用不进 input

- **WHEN** steer 抢占时，某个 tool call 的参数只流了一半（无法解析成合法 JSON）
- **THEN** 该调用 SHALL NOT 进入 `input`（避免 provider 拒非法 JSON），也不产生面板行；
  参数完整的其余调用照常保留调用项与配对输出；会话里 MUST NOT 出现悬空 `function_call`

#### Scenario: 抢占后的续跑轮计入轮次

- **WHEN** steer 抢占了最后一轮的流式输出，模型据此续跑一轮
- **THEN** 该续跑轮计入工具循环的轮次计数并受 loop_max 约束；触顶时不再发请求，收件箱按收口口径转新一轮

