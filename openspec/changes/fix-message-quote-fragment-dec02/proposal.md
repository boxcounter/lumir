# Proposal: 消息摘录跳回按引文片段精确定位，失锚与歧义不猜

- Change ID: `fix-message-quote-fragment-dec02`
- 日期: 2026-12-02
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

消息摘录卡当前只把**整条消息**滚到视口中央（`src/harness-panel.ts` 的 `jumpToMessageQuote` 用 `scrollIntoView({ block: "center" })`）。当来源消息比 transcript 视口高时，「整条消息居中」会把用户真正摘录的那一段推到视口之外：根因证据 `.local/probes/message-quote-jump-dec02/geometry.json` 记录消息高 1973px、视口 548px，整消息居中后引文位于 transcript 局部坐标 1237px 处（不可见）。用户点击卡片的意图是「回到我摘的这句话」，消息级居中不满足这个意图。

旧设计（`openspec/changes/archive/2026-10-15-harness-message-excerpt/design.md` §6「粒度声明（裁决点 5）」）明确把片段级定位列为非目标；本 change 经 Alex 2026-12-02 批准完整合同，**替代**该非目标：消息身份仍只由 role + at 决定，卡片协议不加 offset / occurrence / index，不做老会话兼容；定位精度提升到「引文片段唯一时按 Range 几何滚动」。

同批修复前置定位缺陷：搜索来源消息时未过滤 role、只遍历消息的第一个 `.lumir-hp-body`（流式消息会分段产生多个）、多消息同文时取首个；片段匹配又直接用 `body.textContent` 近似 `selection.toString()`，与渲染文本的分隔规则不一致。

## What Changes

1. **消息身份严格化**：点击卡片只按 `role + at` 在当前 transcript 中找来源消息。`at` 为 null（无戳旧消息）→ 提示「不支持」且不滚动，**不退回全文搜索**；role + at 命中 0 条或多条（歧义）→ 失锚 toast，不滚动、不高亮。MUST NOT 用摘录原文搜索消息，因此不存在「多消息同文取首个」。
2. **片段唯一的成功路径**：来源消息唯一且摘录片段在该消息的渲染文本中**恰出现一次** → 按该片段的 Range 几何只写 `transcript.scrollTop`：片段不高于可视带时居中；片段高于可视带时把起始行顶部对齐并留上下文；保留现有整条消息瞬态高亮，不新增片段 band 或任何新视觉物种。
3. **消息级降级**：来源消息唯一但片段找不到、出现多处，或 Range 几何不可测 → 滚到该消息并提示「未精确定位片段」；不猜第一个命中，不静默跳走。
4. **渲染文本投影**：为片段匹配定义带 offset → TextNode 映射的渲染文本投影，覆盖段落、`<br>`、行内拆分、列表、表格、`pre` 等结构；精确匹配优先，去空白匹配兜底；任何多命中一律走消息级降级。投影遍历消息的**全部** `.lumir-hp-body`，不只第一个。
5. **协议与手势不变**：`MessageQuoteCard` 仍只有 `role / at / text`；捕获手势、卡片展示、序列化协议与投递格式不变；跨 body 的既有卡片无法精确定位时走消息级降级。

## Non-goals

- 不给卡片增加 offset / occurrence / index，不做老会话卡片迁移或兼容层。
- 不新增片段高亮 / band / 遮罩等视觉物种；整消息瞬态高亮是唯一跳回视觉反馈。
- 不扩大捕获手势的行为面（选区来源、排除面、浮动钮时机与落点均不变）。
- 不用摘录原文全文搜索消息身份；不在 role + at 失配时猜别的消息。
- 不用 `scrollIntoView` 或任何会滚动祖先容器的路径；只写 transcript 自身滚动位置。
- 不改序列化协议、会话留存格式、composer 卡片模型与投递投影。

## Impact

- 影响的 specs：`harness`（`区外消息摘录附件` MODIFIED；新增 `消息摘录跳回的片段定位`）。
- 影响的代码/系统：`src/message-quote-gesture.ts`（消息身份判定）、新增渲染文本投影 / 片段匹配 / 几何模块、`src/harness-panel.ts`（跳回执行与多 body 收集）、`src/copy-data.ts` 与 `文案-Copy.md`（两条新提示文案）、`tests/unit`、`tests/visual`、验收场景与 dev-only quote 几何探针。
- 关联约束：渲染/交互缺陷合同先行（`docs/process/rendering-defect-contract-first.md`）——本 change 的 spec delta 即不变量条款；不触碰性能合同与「不改写源文件」铁律。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔实现完成后填 commit hash〕 |
| released | 否 | 〔本批不打包；待填后续版本〕 |
| machine PASS | 否 | 〔待填 GATE RESULT 原文行 + 退出码；或命令 + 计数 + 日志〕 |
| native PASS | 否 | 〔待填场景 id + .local/acceptance/... 的 status.txt〕 |
| archived | 否 | 否：待归档 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。
