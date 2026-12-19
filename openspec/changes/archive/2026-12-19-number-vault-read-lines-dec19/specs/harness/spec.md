## ADDED Requirements

### Requirement: vault_read 逐行行号

`vault_read` 成功返回的 `content` SHALL 在每一行行首带行号前缀，格式为「右对齐的 1-based 文件行号 + `→`」，行号按该行在文件中的位置计（分页时从 `offset` 起算），空行同样带前缀。前缀 MUST NOT 写入磁盘，也 MUST NOT 计入 `vault_patch` 的匹配。`vault_read` 与 `vault_patch` 的工具描述 SHALL 写明行号前缀不属于文件内容。字符级截断 SHALL 以整行为单位（单行本身超长时保留前缀、截该行正文）；`to_line` SHALL 为 `content` 实际包含的最后一行的文件行号，使模型以 `to_line + 1` 为下一页 `offset` 时不漏行。`from_line` / `total_lines` / `truncated` 字段语义不变。

#### Scenario: 字符截断后的续读

- **WHEN** 请求窗口为第 1–3 行，但前 2 行已用满字符上限
- **THEN** `content` 只含第 1、2 行，`to_line` 为 2，`truncated` 为 true；以 `offset` 3 再读，返回第 3 行

#### Scenario: 分页读取的行号

- **WHEN** 模型对一个 12 行的文件调用 `vault_read`，`offset` 为 9
- **THEN** `content` 依次为 ` 9→…`、`10→…`、`11→…`、`12→…`，`from_line` 为 9

#### Scenario: 内容自带分隔符

- **WHEN** 文件第 3 行原文为 `a → b`
- **THEN** `content` 中该行为 `3→a → b`，只有行首第一个 `→` 是前缀

## MODIFIED Requirements

### Requirement: 路径引用纪律

会话的系统上下文 SHALL 注入一段「路径引用纪律」固定段（与「摘录引用的回指纪律」同构）。该段 SHALL
要求 agent：**提到 vault 内具体内容或位置时**（不限于显式引用文件，复述已读内容同样适用）写**完整的 vault 相对路径并带扩展名**；每次引用都写独立的完整路径，同一会话里已提过或已有简称时 MUST NOT 用简称代替路径；行号直接取 `vault_read` 输出的行号前缀；指向具体位置时带 `:行号`
（必要时 `:行号:列号`）；引用**一段连续行**时带 `:起-止`（如 `:120-140`，两端的行号都取自你实际读到
的位置，MUST NOT 凭印象编一个范围）；**只引用工具结果里真实出现过的路径**，不凭记忆拼路径；MUST NOT 用 Markdown
链接语法（`[文字](路径)`）包裹 vault 相对路径——该语法在面板里按外链处理，点击不会打开文件；引用
目录时说清是目录，不写成文件路径。装配清单 SHALL 为该固定段记一条来源条目（与既有固定段同口径：
无单一文件来源、`exists:true`、字节数为注入文本长度）。

该纪律的**遵从度** SHALL 按抽样观察验收，MUST NOT 写成机器断言：验收套件跑在 mock provider 上，
固定 fixture 代表不了真实模型的书写习惯。

#### Scenario: 纪律段注入与装配清单

- **WHEN** 建立一个新会话
- **THEN** 系统上下文包含路径引用纪律段（触发面为提到 vault 内具体内容或位置、每次写独立完整路径不用简称、行号取自 `vault_read` 行号前缀、完整相对路径 + 扩展名、`:行号`、`:起-止` 行范围、只引用真实
  出现过的路径、不用 Markdown 链接语法）；`session_open` 的装配清单含该固定段的来源条目

#### Scenario: 抽样观察（人工，不作机器判据）

- **WHEN** 用真实 provider 跑一轮 dogfood 提问，让 agent 引用一个 vault 文件
- **THEN** 人工抽样回复里的路径写法（完整相对路径 + 扩展名、带行号、只引用工具结果里出现过的路径）；
  不满足时作为 prompt 迭代输入，MUST NOT 据此判本次实现失败