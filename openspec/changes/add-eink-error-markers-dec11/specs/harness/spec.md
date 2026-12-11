# harness 增量规格

> 起草注记（非规格正文）：本文件只补 transcript 错误行的可辨认口径。错误行的去重、重试动作、文案来源（`errorText` 按 `code` 取表，未登记 `code` 回落后端 message）保持不变，见 harness spec「错误呈现」「失败轮次显式重试」。

## ADDED Requirements

### Requirement: 错误行的非色彩可辨认

transcript 中的错误行 SHALL 在三个主题下带 ui-design-system「错误态的非色彩标记」规定的标记：前缀字形「✕」、半粗字重、3px 实心 `--danger` 左条；light 与 dark 的 `--danger-tint` 底色保留。标记 SHALL 属于错误行本身，MUST NOT 依赖该行位于 transcript 末尾：错误之后追加了新消息、工具调用或流式正文时，错误行 SHALL 仍带同样的标记。重试动作（下划线文本钮）SHALL 保持原位与原样式。工具调用失败行的「✕」图标语义 SHALL 不变。

#### Scenario: 错误之后又有新内容时错误行仍可辨认

- **WHEN** 三个主题下 transcript 先出现一条额度用完的错误行，随后用户又发了一条消息、助手回复并出现一次失败的工具调用
- **THEN** 该错误行的计算样式仍带 3px 左条、字重 600、前缀「✕」；同一 transcript 里的助手正文与用户气泡不带这些标记

#### Scenario: 同文案错误不堆叠且标记不重复

- **WHEN** 同一文案的错误连续发生多次
- **THEN** transcript 中仍只有一条错误行，且该行只有一个「✕」前缀
