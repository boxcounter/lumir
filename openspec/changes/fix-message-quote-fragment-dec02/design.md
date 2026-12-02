# Design: fix-message-quote-fragment-dec02

技术设计说明。节点 1 以 `proposal.md` 为准；本文记录 Alex 2026-12-02 的裁决、旧设计的替代关系、
实测证据与实现合同。

## 1. 裁决与替代关系

Alex 2026-12-02 批准完整合同，要点原样记录：

- `MessageQuoteCard` 仍只有 `role / at / text`，不加 offset / occurrence / index，不做老会话兼容。
- ① role + at 找不到唯一消息、`at` 为 null、消息不唯一：lost，只提示不滚动；`at` null 直接提示
  不支持，不退回全文搜索。
- ② 消息唯一且片段在该消息内唯一：fragment，按 Range 几何只滚 transcript，引文不高于可视区则
  居中，高于则起始行顶部对齐并留上下文。
- ③ 消息唯一但片段找不到或有歧义：message，滚到消息并明确提示「未精确定位片段」，不猜第一个。
- 保留现有整消息瞬态高亮，不新增片段 band / 视觉物种。投递协议与卡片展示不变。

**替代关系**：旧设计
`openspec/changes/archive/2026-10-15-harness-message-excerpt/design.md` §6「粒度声明（裁决点 5）」
把「高亮整条消息，不在消息体内定位片段」列为非目标，理由是渲染 Markdown 无源偏移、位置级
定位需要重做渲染器偏移映射。本 change 不重做渲染器的源偏移，而是在**渲染后的 DOM** 上建立
「渲染文本投影 + TextNode 映射」；旧的「消息级即终点」结论由本 change 的 spec delta 取代，
旧归档制品不回改。

## 2. 前置缺陷与修复面

现有 `jumpToMessageQuote` 与 `resolveMessageQuoteTarget` 的四个缺陷，本 change 一并收口：

1. **role 未过滤**：全文搜索路径只比文本，不比 role，可能命中另一角色的同文消息。新合同取消
   全文搜索消息身份，消息身份只由 role + at 唯一定位。
2. **只取第一个 `.lumir-hp-body`**：`collectTranscriptMessages` 用 `querySelector` 取 body 的
   `textContent`。流式 assistant 消息按工具边界可产生多个 `.lumir-hp-body`（`ensureCurrentSegment`
   每段一个），后续段落不在第一个 body 里。新实现收集消息的**全部** body。
3. **多消息同文取首个**：旧全文搜索命中即返回首个下标。新合同不做消息级全文搜索；role + at
   命中 ≥2 直接判歧义（lost），不猜。
4. **`textContent` 不等于 `selection.toString()`**：`<br>`、段落、列表、表格、`pre` 在渲染文本里
   的分隔符不同；`textContent` 把块边界粘在一起。新实现用带 TextNode 映射的渲染文本投影。

## 3. 探针：渲染文本分隔规则（先实测后实现）

证据目录：`.local/probes/quote-fragment-dec02/`（`README.md` / `fixture.html` / `probe.mjs` /
`probe-webkit.swift` / `results/chromium.json` / `results/wkwebview.json`）。

同一份合成 fixture 在两套引擎上程序化选区，读 `range.toString()` 与 `selection.toString()`：

| 结构 | `selection.toString()` |
|---|---|
| 段落内行内拆分（strong / em / code） | 直接拼接 |
| `<br>` | `\n` |
| 相邻段落 | `\n\n` |
| 列表项之间 | `\n` |
| 列表 / 引用块 / 表格与相邻块边界 | `\n` |
| 表格单元格之间 | `\t`；行之间 `\n` |
| `pre` 内部 | 文本节点原样（含 `\n`） |
| 两个相邻 `.lumir-hp-body` | `\n\n` |
| `Range.toString()` | 纯文本节点拼接（无块分隔符） |

Chromium 与真实 WKWebView 在这些结构上同形；唯一差异是 WKWebView 对「恰好覆盖整个 body」的
选区末尾多 `\n\n`，与片段匹配无关。结论：投影按结构插入分隔符，不能直接用 `textContent`。

## 4. 渲染文本投影与片段匹配

新增模块 `src/message-quote-fragment.ts`（纯逻辑，DOM 面用结构替身可直接驱动）：

```ts
interface ProjectedText {
  text: string;
  segments: readonly { node: Text; start: number; end: number }[];
}
```

投影规则（按文档序遍历每个 `.lumir-hp-body`）：

- 文本节点（`nodeType === 3`）原样追加，并记录 `[start, end)` → TextNode。
- `<br>` 追加 `\n`。
- 块级元素（段落、标题、列表 / 列表项、引用块、`pre`、表格 / 行、`div` 等）进入前确保一个
  换行（已有换行则不重复追加）；`<td>` / `<th>` 之间追加 `\t`。
- 相邻 `.lumir-hp-body` 之间追加 `\n\n`（与实测的跨 body 选区同形）。
- 跳过 `script` / `style` / `svg` 等不承载消息正文的子树；不读取 `aria-label` / `title`。
- 跳过 `.lumir-hp-qcard` 子树：捕获手势本就排除卡片内部选区；若把卡片里的摘录原文算进投影，
  「摘录卡在自己所属消息里再出现一次」会制造假歧义（真实现场：发送后的用户消息卡片与来源消息
  各命中一次，片段被判 ambiguous）。

匹配算法（`locateRenderedFragment`）：

1. **精确匹配**：在投影文本里数 `quote` 的全部出现位置。恰 1 次 → 唯一；≥2 次 → 歧义（不因
   后续兜底而改判）；0 次 → 进入第 2 步。
2. **去空白匹配（折叠空白）**：对投影与摘录分别把每个空白串折叠成**一个空格**，同时保留投影侧
   每个折叠后字符到原偏移的映射。折叠后的摘录在折叠后的投影中恰 1 次 → 用映射还原原区间并
   裁掉首尾空白；≥2 次 → 歧义；0 次 → 未找到。
3. 还原区间必须能落到 TextNode：`rangeForFragment` 用 segments 建 `Range`；端点落在分隔符或
   映射不到 TextNode 时视为「几何不可测」，调用方走消息级降级。

为什么不把所有分隔符硬编码成与浏览器逐字同形：跨段落选区是 `\n\n`、列表项之间是 `\n`，而
块边界组合随 DOM 结构变化；去空白兜底对「分隔符形状」不敏感，只要文本顺序与字符一致即可，
同时多命中仍判歧义，不会把不同位置混为一谈。

## 5. 跳回执行

消息身份（`resolveMessageAnchor`）：

- `card.at === null` → `{ kind: "lost", reason: "at-missing" }`，提示「无时间戳的旧消息暂不支持跳回」，
  **不**尝试文本搜索。
- `card.at !== null`：遍历 transcript 消息，筛 `role === card.role` 且 `formatMessageAt(at)` 相等；
  恰 1 条 → `found`；0 条或 ≥2 条 → `{ kind: "lost", reason: "message-missing" }`（歧义与不存在
  同一处置：只提示，不滚动、不高亮）。

片段路径：

1. 对命中的消息收集全部 `.lumir-hp-body` → 投影 → `locateRenderedFragment`。
2. `unique` 且 `rangeForFragment` 得到非零高度 Range → 读 `range.getBoundingClientRect()` 与
   transcript 的客户盒，按 §6 计算目标 `scrollTop`，**只写 `transcript.scrollTop`**；随后
   `flashMessage(message.element)`（整消息瞬态高亮，原样保留）。
3. `ambiguous` / `missing` / 几何不可测 → 消息级：按消息元素矩形居中计算 `transcript.scrollTop`，
   `flashMessage`，并 toast「已定位到来源消息，但未精确定位摘录片段」。
4. `lost` → 只 toast，不滚动、不高亮。

Range 只在本次同步执行内创建、测量、丢弃：不存进任何状态、不跨 `requestAnimationFrame`、不用于
后续帧。滚动一律写 `transcript.scrollTop`，MUST NOT 调用 `scrollIntoView`（会带动祖先容器）。

## 6. 几何

`fragmentScrollTop`（纯函数，`tests/unit` 直接驱动）：

- `quoteHeight = quoteBottom - quoteTop`；`relativeTop = quoteTop - viewportTop`。
- `quoteHeight <= viewportHeight`：目标 = `scrollTop + relativeTop - (viewportHeight - quoteHeight) / 2`
  （居中）。
- 否则：目标 = `scrollTop + relativeTop - CONTEXT_PX`（起始行顶部对齐并留上下文，
  `CONTEXT_PX = 24`）。
- 结果钳进 `[0, max(0, scrollHeight - viewportHeight)]`。

`messageScrollTop` 复用居中公式（消息高按 `messageBottom - messageTop`，消息高于视口时顶部对齐
并留同样的上下文），保证消息级降级与片段级共用一套钳制口径。

## 7. 文案

新增两条 toast（编号接在现用最高号之后）：

- `D1106`：`这条摘录来自没有时间戳的旧消息，暂不支持跳回来源消息`
- `D1107`：`已定位到来源消息，但未能精确定位摘录片段`

`D443`（失锚 toast）继续用于「消息不存在 / 不唯一」。两条新文案同时登记 `src/copy-data.ts` 与
`文案-Copy.md`，由 copy 漂移门禁钉住。

## 8. 验收与测试

- **单测**：投影（段落 / `<br>` / 行内拆分 / 列表 / 表格 / `pre` / 多 body）、精确与去空白匹配、
  多命中判歧义、Range 端点映射、几何居中 / 超高顶部对齐 / 钳制、消息身份（at null / 0 条 / 2 条）。
- **视觉**：长消息首中尾、重复摘录、Markdown 结构、at null、消息歧义、多 body、超高 Range、
  innerHTML 不被揭示改写；成功判据是**引文 Range 落在 transcript 可视带内**，不是「文本存在」
  或「消息高亮」。
- **真机**：验收场景覆盖长多段消息与真实 WKWebView 的 Range 几何；dev-only quote 探针从真实
  WKWebView 读引文 Range 相对 transcript 的矩形与 `scrollTop`。拖选由套件的合成 CGEvent 完成，
  不声称是原生 IME / 原生选区。
- **反向必红**：每条新断言先构造必红输入并实测判红，再恢复判绿；读数落
  `.local/probes/quote-fragment-dec02/reverse-red/`。

## 9. 非目标

- 不改 `MessageQuoteCard` 协议，不给旧卡片补 offset / occurrence / index，不做迁移。
- 不新增片段视觉物种；不扩大捕获手势；不改投递投影。
- 不在 role + at 失配时用摘录原文猜消息。
- 不修改渲染器以保留源 Markdown 偏移——投影只服务跳回定位。
