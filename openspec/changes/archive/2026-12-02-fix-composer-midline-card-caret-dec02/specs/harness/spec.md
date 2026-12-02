## MODIFIED Requirements

### Requirement: CM composer 的 Emacs 文本导航族

composer 的 Emacs 文本导航族 SHALL 经统一键位表 `text` 作用域分发，并适配到 CM EditorView / EditorState；MUST NOT 再由旧块模型或浏览器原生 contenteditable caret 决定。键位覆盖不变：⌃F/B、⌃A/E、⌃N/P、⌃D/H、⌥D/⌥⌫、⌃K/Y、⌃T、扩选六键与按词扩选；族外键位路径不变。

所有命令只作用于纯文本。字符与视觉行移动、逻辑行首尾和扩选 SHALL 用 CM 移动原语；扩选 anchor 不动。字素簇 / 词边界 SHALL 复用编辑器共享扫描核；⌃D/H 与**折叠光标上的无修饰物理 Backspace** 删除一个字素簇或选区（同一份 `clusterBackward` 步长），⌥D/⌥⌫ 按词 kill，⌃K kill 到逻辑行尾（在行尾则杀行界），⌃Y 插入共享 kill 槽，⌃T 转置相邻字素簇。kill 槽继续跨编辑器 / composer 共用，内容不含卡片。任何文本命令 MUST NOT 添加、移除或重排卡片；anchor 按精确偏移随文档映射（MUST NOT 钳到行首），不属于「重排」。

composer 的卡片是零长度块级 widget：同一文档偏移在视觉上把文字拆成上、下两行。落在**行中卡片锚点**
（该偏移严格位于所在文本行的行首与行尾之间）的**折叠 caret** SHALL 归属卡片**下方**那一行——模型侧
SHALL 以 `assoc = -1` 表达该归属，使 DOM 选区同步把原生 caret 解析到卡片下方行，MUST NOT 停在卡片
上方行的行尾。⌃F / ⌃B、←/→ 与选区折叠 SHALL 把落在该锚点的折叠 caret 归一为这一归属；落点仍由 CM 的
移动原语决定，归一只改 `assoc`：MUST NOT 改动 head / anchor / goalColumn / bidiLevel，MUST NOT 修改
文档或追加第二条事务，MUST NOT 改写卡片 anchor 或 `mapPos` 语义。行首卡片锚点（偏移等于所在行行首）
与无卡片文本 MUST NOT 被归一，行为与本节之前逐条相同。非空选区（⇧ 扩选的中间态）MUST 保持 CM 的
anchor / head / `assoc` 端点语义，其折叠后的落点同样服从本条。输入点仍是模型的 head，归一只影响原生
caret 的侧别，键入 MUST 继续落在卡片下方。判据 MUST 是原生 DOM Selection 的节点 / offset / 矩形，
MUST NOT 用 `coordsAtPos`、`caretRangeFromPoint` 或任何坐标测量反推 caret 归属——坐标读数不是原生
caret 的可靠 oracle（Chromium 与 WebKit 均已实测）。

物理 Backspace / Delete 的 `deleteContentBackward` / `deleteContentForward` SHALL 由 composer 的 `beforeinput` 闸门按统一选区事务合同处理：单区间非空选区 MUST `preventDefault()` 并按 `state.selection` 删除；折叠 caret 上只有 Backspace（`deleteContentBackward`）由本闸门接管，按同一份 `clusterBackward` 删一个整字素簇，forward Delete 交还原生路径。一次删除 = 一条 history 步（一次 undo 复原）。修饰键变体（`deleteWordBackward` / `deleteHardLineBackward` / `deleteSoftLineBackward`）、IME 组合期、只读会话与多区间 MUST NOT 被本闸门改变；MUST NOT 在 composer 侧复制第二份字素判定表。

#### Scenario: 文本移动、扩选与删除不触附件

- **WHEN** composer 内有卡片，用户在多行 / 软折行文本中执行移动、扩选、字符 / 词删除和转置
- **THEN** 文本与 selection 按 CM / 共享词法语义变化，导航不产编辑 undo；卡片数量、身份与相对顺序不变，anchor 按精确偏移映射（可落在行中）

#### Scenario: 物理 Backspace 与 ⌃H 同一步长

- **GIVEN** composer 文档为 `A مَ B`、`x👍🏽y` 或 `xe\u0301\u0323y`，caret 在簇之后且无选区
- **WHEN** 按一次无修饰 Backspace
- **THEN** 文档分别变为 `A  B`、`xy`、`xy`——base 与全部附标 / 修饰符一起删除，MUST NOT 只剩码点后缀
- **AND** 同一次按压的 `editor.delete-char-backward`（⌃H）结果逐字节相同；一次 undo 复原；卡片不增删，anchor 按精确偏移映射

#### Scenario: kill-yank 跨面共用

- **WHEN** 在编辑器 kill 一段多行文本后到 composer yank，再反向操作
- **THEN** 两侧使用同一 kill 槽与连续 kill 合并规则，多行文本进入当前文本选区，卡片不成为 kill 内容

#### Scenario: 行中卡片锚点后的原生 caret 归属

- **WHEN** composer 文档为 `AABB`、一张卡片 anchor 为 2（行中），caret 在 3，用户按 ⌃B（或 ←）
- **THEN** 模型 caret 为 `head = 2 / assoc = -1`，原生 DOM Selection 折叠在卡片下方 `BB` 行的行首
  （offset 0），MUST NOT 停在卡片上方 `AA` 行的行尾；随后键入的字符落在卡片下方，块序为
  `[AA, card, XBB]`

#### Scenario: 扩选与折叠的锚点归属

- **WHEN** caret 在行中卡片锚点右侧，用户按 ⇧⌃B 扩选到锚点，再按 ⌃B 折叠
- **THEN** 扩选期间 anchor / head 与 CM 的端点语义不变（`head = 2`、`anchor = 3`）；折叠后原生
  caret 在卡片下方行首，MUST NOT 停在卡片上方行尾

#### Scenario: 行首锚点与无卡文本不被归一

- **WHEN** 卡片 anchor 为 0（行首）或 composer 没有卡片，caret 从锚点右侧按 ⌃B 回到该位置
- **THEN** 原生 caret 落在该位置的可见行（行首锚点下为卡片下方行的行首；无卡文本为同一行的字符
  边界），行为与本增量之前一致；行首锚点 MUST NOT 被当作行中锚点归一
