## ADDED Requirements

### Requirement: composer 的 @ 路径提及

harness composer SHALL 支持在文本里键入 `@` 提及 vault 内的文件与目录：光标前最近的 `@` 与光标之间不含空白、且 `@` 位于行首，或其前一个字符是空白、中日韩文字或全角标点、开括号（`(` `[` `{` `<`）或引号时，SHALL 弹出候选浮层；前一个字符是其他任何字符（含 ASCII 字母数字、`/`、`:`、`@`）时 MUST NOT 弹出；`@` 与光标之间的文本是查询串。候选 SHALL 由两份既有数据合并而成：文件取快速打开使用的同一份 vault 文件索引，目录取文件树模型里的目录（与目录路径链接同一份模型），MUST NOT 另建索引。匹配 SHALL 采用浮层输入筛选的既有规则（大小写折叠后的子串包含），匹配对象是候选的显示文本（目录带尾斜杠）；候选 SHALL 按显示文本排序，至多 100 条；零命中时 MUST NOT 显示浮层。vault 外的文件与目录 MUST NOT 出现在候选里；惰性目录下的文件不进候选（与快速打开的索引一致），惰性目录本身在候选里，其子目录在文件树取回后进候选。

文本里没有 `@` 查询时，按键 MUST NOT 读取或遍历候选来源；候选的折叠与排序 SHALL 只在来源变化时重建，按键只在已建好的结果上筛。

接受（无修饰 `Enter` / `Tab`、或点击候选行）SHALL 把 `@` 与查询串替换为该条目的 vault 相对路径**文本**并补一个空格（其后已是空格则不重复），光标落在空格之后：文件为纯路径，目录为路径加单个尾斜杠；路径含空白时 SHALL 整段包进行内代码（反引号）。接受 MUST NOT 附带文件内容、MUST NOT 把路径变成附件卡片、MUST NOT 触发任何文件读取或发送。

浮层 SHALL 属于浮层统一导航合同的候选类：焦点始终留在 composer；`↑↓` 与 `⌃N` / `⌃P` 移动游标并到端钳制；`Esc` / `⌃G` 只关闭浮层（不收面板）；组合期按键让路。composer 图片卡片上的 `@` 钮（插入 `Image N`）MUST NOT 受本条影响。

#### Scenario: 提及文件只插入路径

- **WHEN** 用户在 composer 键入 `别读 @plan`，从候选里接受 `notes/plan.md`
- **THEN** composer 文本变为 `别读 notes/plan.md `（含尾随空格），浮层关闭，焦点仍在 composer；期间没有任何文件读取或发送命令

#### Scenario: 提及目录带尾斜杠

- **WHEN** 用户键入 `@notes/` 并接受目录 `notes`
- **THEN** 插入文本为 `notes/ `

#### Scenario: 含空白的路径包进反引号

- **WHEN** 用户接受 `my notes/plan a.md`
- **THEN** 插入文本为 `` `my notes/plan a.md` `` 加一个空格

#### Scenario: 邮箱与 URL 里的 @ 不触发

- **WHEN** 用户键入 `me@notes`、`https://medium.com/@alice`、`x.com/@a` 或 `@@a`
- **THEN** 都不弹出候选；按 `Enter` 照常发送

#### Scenario: Esc 只关候选

- **WHEN** 候选浮层打开时用户按 `Esc`
- **THEN** 浮层关闭，harness 面板仍开着，composer 文本不变
