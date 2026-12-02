## MODIFIED Requirements

### Requirement: 区外消息摘录附件

系统 SHALL 提供消息摘录手势：在 transcript 用户 / 助手消息体内选中片段后出现浮动「摘录到对话」钮，点击把消息摘录按「CM 对话输入区与区外附件」的落位规则加入对话输入区；面板未打开时先打开。选区稳定时机、落点钳制、排除思考 / 工具 / 批准 / 引用卡内部选区和两手势互斥不变。附件呈现竖条、至多两行摘录、`对话 · 角色` 出处、移除钮与完整摘录 / 绝对时间 hover；数据保留 role、可缺 at 与所见文本。

点击附件 SHALL 按 role + at 唯一定位来源消息：`at` 缺失或 role + at 命中 0 条 / 多条时 MUST 只提示、不滚动、不高亮，MUST NOT 退回摘录原文全文搜索；消息唯一且摘录片段在该消息渲染文本中唯一时 SHALL 按片段 Range 几何只滚 transcript 并保留整消息瞬态高亮；片段找不到、歧义或几何不可测时 SHALL 滚到该消息并明确提示未精确定位片段，MUST NOT 猜第一个命中。插入 SHALL 按 caret 落位规则执行：可能拆行 / 补行、caret 落到卡片下方行首，MUST NOT 删除问题文字；完成后焦点回文本区。携带消息摘录时继续跳过视口注入；历史快照仍按留存原文还原消息摘录卡及其历史交错位置。

#### Scenario: 消息摘录入 tray 后可继续输入

- **WHEN** 在 transcript 助手消息中选择一段并点击摘录钮，且 composer 的 caret 在某行行首（不触发拆行的情形）
- **THEN** 该行上方新增消息摘录卡片，原文本逐字节不变、caret 落在该行行首即卡片正下方、焦点回文本区；随后可直接继续输入，点击卡片可定位来源并高亮

#### Scenario: 排除面、失锚与历史恢复

- **WHEN** 选区来自排除面，或来源消息已不在当前会话，或恢复一条历史交错消息
- **THEN** 排除面不产卡；失锚给 toast 不错跳；历史消息仍按原交错顺序显示并还原 role / at / 摘录文本

## ADDED Requirements

### Requirement: 消息摘录跳回的片段定位

点击消息摘录附件时，系统 SHALL 只用 `role + at` 定位来源消息。`at` 为 null 时 MUST 提示不支持并不滚动，MUST NOT 用摘录原文搜索替代；role + at 命中 0 条或多条时 MUST 判失锚并只提示，MUST NOT 滚动、高亮或改猜其他消息。消息身份 MUST NOT 由摘录原文全文搜索决定。

来源消息唯一时，系统 SHALL 在该消息**全部** `.lumir-hp-body` 的渲染文本投影中定位摘录片段，MUST NOT 只读第一个 body。投影 SHALL 带投影偏移 → TextNode 映射，并覆盖段落边界、`<br>`、行内拆分、列表、表格与 `pre` 的分隔形态；MUST NOT 用 `textContent` 直接代替 `selection.toString()` 口径。定位 SHALL 精确匹配优先、去空白匹配兜底；任一匹配出现多处时 MUST 判歧义，MUST NOT 取第一个。

片段唯一且 Range 几何可测时，滚动 SHALL 按 Range 矩形计算：片段不高于 transcript 可视带时居中；片段高于可视带时其起始行顶部对齐并保留上下文。滚动 MUST 只写 `transcript.scrollTop`，MUST NOT 调用 `scrollIntoView` 或滚动祖先容器；Range 只允许在本次同步执行内使用，MUST NOT 跨帧持有。成功跳回 SHALL 保留现有整条消息瞬态高亮，MUST NOT 新增片段高亮、band 或其他视觉物种。

片段找不到、出现多处或 Range 几何不可测时，系统 SHALL 把来源消息滚入 transcript 可视带并提示未精确定位片段；整消息瞬态高亮保持。跳回 MUST NOT 改写消息 DOM（揭示不得引入包裹元素、标记或持久装饰）。卡片数据模型与投递协议 MUST 保持 `role / at / text` 三项，MUST NOT 新增 offset / occurrence / index，MUST NOT 为旧会话卡片做迁移或兼容层。

#### Scenario: 长消息中片段唯一时跳到引文

- **WHEN** 点击一条消息摘录卡，role + at 唯一命中一条高度超过 transcript 可视带的消息，且摘录片段在该消息全部 body 的渲染文本中恰出现一次
- **THEN** transcript 滚动到引文 Range 所在的几何位置：片段不高于可视带时居中，高于可视带时起始行顶部对齐并留上下文；引文 Range 落在 transcript 可视带内，整条来源消息瞬态高亮，消息 DOM 不被改写

#### Scenario: 片段重复时不猜位置

- **WHEN** 来源消息唯一，但同一摘录片段在该消息中出现两处或更多
- **THEN** 系统滚到来源消息并提示「未精确定位片段」，不选择第一处，不新增片段视觉标记

#### Scenario: 无时间戳旧消息不被全文搜索替代

- **WHEN** 卡片的 at 为 null，或 role + at 在当前 transcript 命中 0 条 / 多条
- **THEN** 系统只提示（无时间戳给「不支持」、其余给失锚），transcript 滚动位置不变、无高亮；即使别的消息含相同摘录原文也不跳过去

#### Scenario: 流式多 body 消息的后段片段

- **WHEN** 来源消息因流式分段含多个 `.lumir-hp-body`，摘录片段只出现在第二个或更后的 body 中
- **THEN** 定位遍历全部 body 并命中该片段，按片段几何滚动；MUST NOT 因只读第一个 body 而误判片段不存在

#### Scenario: 跳回不改写消息内容

- **WHEN** 任意成功或降级的跳回发生
- **THEN** 来源消息的 `innerHTML` 与跳回前逐字相同，不出现新的包裹元素、片段标记或常驻装饰
