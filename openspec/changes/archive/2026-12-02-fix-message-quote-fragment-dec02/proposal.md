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
| implemented | 是 | 合并提交 `d9aa2f425b4619a167f846c6be387a4e31e22c2e`（K3 评审绑定 tip `95913aea02f8b0e42f13a41a4dd2bea3feb44da5`；原始实现提交 `1bc0a4ea`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 完整视觉档 `GATE RESULT: 15/15 PASS（SKIP 0）`（`.local/missions/quote-fragment-dec02/gate-visual.log`）；quick `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0（`.local/probes/quote-fragment-dec02/green/gate-quick-r3.txt`）；`pnpm test` 2256/2256；m423 视觉 15/15（`.local/probes/quote-fragment-dec02/green/visual-m423-r4.txt`） |
| native PASS | 是 | `121-harness-message-excerpt` PASS 19 断言 + `423a-harness-message-quote-fragment` PASS 9 断言（`.local/probes/quote-fragment-dec02/native/121-status.txt` / `423a-status.txt`；`final-423a-unique.jsonl`）。`drag` 是合成 CGEvent，不声称原生 IME |
| archived | 是 | 归档提交 `24ea4343834c62fe90cd3464e1d9640521dd94f2`；`--archived` PASS（1 条 MODIFIED / 6 段 / 人工恢复 0 / 声明认领 0） |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。

### 归档前五要件事实（本 mission 可核部分）

- **方案已批准**：Alex 2026-12-02 批准完整合同（见本文件 Why 与 design §1），节点 1 通过；实现期
  未扩 scope——`MessageQuoteCard` 仍为 role / at / text，捕获手势与投递协议未动。
- **独立 reviewer**：K3 verdict **clean / merge**，P1/P2/P3=0，绑定 `95913aea`（`.local/reviews/quote-fragment-dec02/k3-verdict.md`）。
- **tasks**：30/30 全部勾选；6.7 归档记录项由本批补齐，无放弃项。
- **门禁与真机证据**：完整视觉档 `GATE RESULT: 15/15 PASS（SKIP 0）`；quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；m423 视觉 15/15；
  121 + 423a 真机 2/2 PASS（`.local/probes/quote-fragment-dec02/native/`）。反向必红 7 组见
  `.local/probes/quote-fragment-dec02/reverse-red/README.md`。证据指针写记录时已 `ls`。
- **规格对账**：`openspec validate --all --strict` 41 passed / 0 failed；`scripts/openspec-archive-check.mjs`
  门禁模式 PASS（扫过 11 份 delta，9 条 MODIFIED，对比 145 段，无静默丢段；归档队列有且仅有一条
  本 change 条目）；`bash scripts/docs-check.sh` PASS。`--archived` 审计由本批归档提交后执行。

### 已知边界

- 真机 `obj` 拖选是合成 CGEvent，不是原生 IME；场景正文与报告均如实登记。
- 重复摘录 / at null 的 native 分支未覆盖（原因见 tasks 5.2），由视觉 m423 与单测覆盖。
- `gate.sh quick` 首轮曾因既有 `link-suggest` 计时用例（41.49ms / 36.53ms 超 25ms）判红；
  单独复跑该文件 15/15 PASS，最终 r3 全量 `GATE RESULT: 13/13 PASS（SKIP 0）`。

**归档后记录**：

- **归档提交**：`24ea4343834c62fe90cd3464e1d9640521dd94f2`。
- **包装器输出**：`Task status: ✓ Complete`；`harness: update`；`Totals: + 1, ~ 1, - 0, → 0`；归档为 `2026-12-02-fix-message-quote-fragment-dec02`。
- **修链**：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 724 条相对链接，全部可达）`。
- **`--archived`**：`PASS（openspec/changes/archive/2026-12-02-fix-message-quote-fragment-dec02：1 条 MODIFIED，对比 6 段；人工恢复 0 段，声明认领 0 段）`。
