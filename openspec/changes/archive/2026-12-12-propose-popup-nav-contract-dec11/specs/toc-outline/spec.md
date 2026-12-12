# toc-outline 增量规格

> 起草注记（非规格正文）：MODIFIED 各块整块取自 master 现行 living spec，只做注记里列出的句子级替换，其余正文与既有场景逐字保留；
> 个别块末尾追加新场景。每块的替换点写在 `proposal.md`「Impact」的对账表里。ADDED 的统一合同只落在 `keymap-commands`。

## MODIFIED Requirements

### Requirement: 大纲浮层

浮层 SHALL 由点击指示段或命令 `toc.toggle` 展开，**查询为空时** SHALL 列出全部标题并按层级缩进（H1–H6
同列表呈现），**查询非空时** SHALL 只列出命中项（见「浮层输入筛选的匹配语义」）。缩进 SHALL 以「文档里
出现的最浅层标题」为基准归一：只出现 H2/H3 的文档 MUST NOT 浪费一层空缩进。条目顺序 SHALL 与文档顺序
一致（筛选后的结果集同此）。

浮层 SHALL 高亮**当前段**（与指示段同一口径：光标在可见范围内取光标，否则取视口顶部）——当前段**在结果
集里**时才高亮，不在时无高亮（MUST NOT 把高亮落到别的条目上）；键盘游标 SHALL 初值落在当前段上；没有
当前段（光标在首个标题之前）时，键盘游标落在第一条。`↑↓` SHALL 移动键盘游标并在边界处钳制（不循环），
`Enter` 与鼠标点击条目 SHALL 跳转，`Esc`、再次触发命令、点击浮层以外区域、焦点离开浮层 SHALL 关闭浮层。
关闭后的焦点归属 SHALL 区分主动与被动：主动关闭（`Esc`、再次触发命令）SHALL 把焦点交还编辑器并保持
阅读位置；被动关闭（点击浮层以外区域、焦点离开浮层）MUST NOT 抢焦点——焦点归用户刚点的目标（点击
编辑器时由编辑器自然接手），MUST NOT 把焦点拽回编辑器。
鼠标路径与键盘路径 SHALL 共用同一跳转实现，MUST NOT 存在两套跳转。

浮层打开态的导航键（`↑` / `↓` / `⌃N` / `⌃P` / `Enter` / `Esc` / `⌃G`）SHALL 遵循`keymap-commands` 的「浮层的统一导航合同」（登记名 `toc`）：`⌃N` / `⌃P` SHALL 与 `↓` / `↑` **完全等价**（同一移动实现 `moveCursor`、同一边界钳制口径——Emacs 的 `C-n` 在 buffer 末行同样是停止而非回卷）。这两键 SHALL 只在浮层打开且持有焦点时生效，MUST NOT 改动文档、MUST NOT 移动编辑器光标；键位匹配与组合期让路由合同的共用 helper 提供（其内部复用键位层的 token 归一化 `keyToken`），MUST NOT 另写一套匹配口径。大纲浮层的差异只有一条：游标初态是「当前段」而不是首项（登记表的初态字段）。

跳转 SHALL 只改变选区与视口：光标落在目标标题行**行尾**，该行 SHALL 滚到视口居中，MUST NOT 修改
文档（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3）。

浮层的视觉 SHALL 复用既有排版基线（M55 的 `--bg` / `--bd-*` / `--dim` / `--font-*` / `--radius`），
MUST NOT 引入新的视觉语言。浮层 SHALL 绝对定位、不参与布局：展开与收起 MUST NOT 引起文档区或
masthead 的几何变化（零常驻占地是 Alex 需求原话的落点）。标题文本过长时 SHALL 省略号收尾。

浮层的最大高度 SHALL 为**窗口内容区高度**（webview 视口高，`vh` 的基准）的 80%，且该上限约束的是
**浮层总高**——底部键位提示与内边距一并算在内（这是与实现期自选的 `55vh` 只约束列表的差别，Alex
2026-09-17 的需求口径）。条目超出时 SHALL 只在浮层内的列表里滚动，底部键位提示 SHALL 常驻可见
（MUST NOT 被列表滚出、MUST NOT 被压缩）。该上限 SHALL 随窗口尺寸变化在重排时立即生效，MUST NOT
要求关闭再打开浮层。**已知边界（如实记录）**：浮层锚在 masthead 下沿（`.masthead` 的
`min-height: 57px`），窗口内容区高 ≥ 285px 时 `57px + 80% ≤ 100%` 成立、浮层不越出窗口底边；
更矮的窗口下底边可能越出——本条不加钳制逻辑，理由见 proposal 的非目标。**新增筛选输入行后的实测读数
（change `list-filter`，M199）**：285px 时底边恰好贴住内容区下沿（越出 0px，与上面的推导逐位吻合）、
260px 时越出 5px、300 / 320 / 400 / 800px 均不越出；输入行是固定行，让浮层的**自然高度** +31px，
因此条目少（自然高度小于 80% 上限）时真正的下限由自然高度决定（5 条条目下约 259px）。

浮层底部的键位提示 SHALL 覆盖浮层内就地消费的**全部**导航键（`↑↓` / `⌃N` / `⌃P` / `Enter` / `Esc` / `⌃G`）：这些键不进统一键位表、也不出现在 `app.describe-bindings` 面板里（见「命令入口与浮层内
键位的归属」），界面上的提示是它们唯一的可见出口（文案见 `文案-Copy.md` D84–D87）。新增就地键时
SHALL 同步更新该提示，MUST NOT 让任何就地键只能靠「试出来」被发现。（输入筛选的可发现性由输入框的
占位文案承担；打字不是键位表意义上的就地键。）

文档没有标题时，`toc.toggle` SHALL 只给提示（文案见 `文案-Copy.md` D84），MUST NOT 展开空浮层。
MUST NOT 把「查询没命中」（浮层保持打开 + 无匹配提示）与本条混用。

#### Scenario: 展开后看到层级条目与当前段高亮

- **WHEN** 光标停在 `## 甲小节` 段内，点击 masthead 的指示段（或按 `⌘⇧O`）
- **THEN** 浮层展开并列出全部标题，H1–H6 都在列表里，各自缩进与层级一致（层级以文档最浅层标题为
  基准归一），`甲小节` 那条标记为当前段，键盘游标落在它上面

#### Scenario: 键盘跳转把光标放到标题行尾

- **WHEN** 浮层打开时按 `↑` 或 `↓` 移动，再按 `Enter`
- **THEN** 浮层收起，光标落在选中标题所在行的行尾，该行滚到视口居中；指示段随即显示该标题的完整
  链条；文档内容逐字节不变

#### Scenario: 鼠标点击条目跳转

- **WHEN** 浮层打开时鼠标点击某一条目标题文本
- **THEN** 与键盘 `Enter` 完全相同的落点（光标在行尾、该行居中、浮层收起），指示段显示所点标题的
  链条

#### Scenario: 关闭路径

- **WHEN** 浮层打开时按 `Esc`；再次打开后按 `⌘⇧O`；再次打开后点击浮层以外的区域（编辑器 / 文件树）；
  再次打开后按 `Tab` 把焦点移出浮层
- **THEN** 四条路径都收起浮层；`Esc` / `⌘⇧O` 是主动关闭，焦点交还编辑器并保持阅读位置；点击编辑器时
  由编辑器自然接手焦点，点击文件树等其它目标时焦点归该目标、MUST NOT 被拽回编辑器；`Tab` 那条不抢焦点
  （焦点已经落在别的控件上，拽回来是无礼的）；浮层打开态下 `↑↓` MUST NOT 穿透到文档（不会移动编辑器光标）

#### Scenario: 无标题文档给提示而非空浮层

- **WHEN** 打开一份没有任何标题的 Markdown 并按 `⌘⇧O`
- **THEN** 出现「这份文档还没有标题，大纲为空」的提示，浮层 MUST NOT 展开

#### Scenario: ⌃N / ⌃P 与 ↑↓ 等价且不穿透文档

- **WHEN** 光标停在 `## 甲小节` 段内，按 `⌘⇧O` 打开浮层，依次按 `⌃N`、`⌃P`、`⌃N`，并在键盘游标
  落在末项时再按一次 `⌃N`
- **THEN** 键盘游标依次下移一项、上移一项、再下移一项（落点与按 `↓` / `↑` 完全相同，末项处不再移动
  ——与 `↓` 的钳制一致）；全程文档内容逐字节不变、编辑器光标位置不变

#### Scenario: 浮层最大高度为窗口高的 80% 且随窗口变化

- **WHEN** 打开一份标题条数远超一屏的 Markdown，在 1200×800 窗口下展开浮层并读浮层总高；随后把窗口
  内容区高改到 400px（浮层保持打开）再读一次
- **THEN** 两次读到的浮层总高都不超过当时窗口内容区高度的 80%；两次都是列表在浮层内滚动（列表的
  内容高度大于它的可视高）而底部键位提示仍可见；改尺寸后上限跟着变，不必重开浮层

#### Scenario: 就地键与新提示同步

- **WHEN** 浮层打开，读底部键位提示文本，并依次按 `↑`、`↓`、`⌃N`、`⌃P`
- **THEN** 提示文本里五种就地键都出现（`↑↓` / `⌃N` / `⌃P` / `Enter` / `Esc`），四个方向键在浮层里
  都有实际效果（移动键盘游标）——MUST NOT 存在一个「提示里没有、也没有别的可见出口」的就地键

#### Scenario: ⌃G 与 Esc 同样关闭大纲浮层并归还焦点

- **WHEN** 光标在正文某处，按 `⌘⇧O` 打开大纲浮层，按 `⌃G`；再次打开，按 `Esc`
- **THEN** 两次浮层都收起，焦点都回到编辑器，选区与打开前相同，文档逐字节不变

### Requirement: 命令入口与浮层内键位的归属

系统 SHALL 提供命令 `toc.toggle` 承担「展开 / 收起大纲浮层」，其命令 id、作用域、默认绑定与来由
SHALL 在统一键位表（`src/keys.ts`）内声明，实现 SHALL 在装配层（`src/main.ts`），能力与浮层本体
SHALL 在 `src/toc.ts`。该命令 SHALL 同时是 `app.describe-bindings` 面板可见的命令之一（进
`GLOBAL_COMMAND_IDS`），并 SHALL 可被 `[keys]` 配置重绑或解绑。

浮层自己的导航键（`↑↓` / `⌃N` / `⌃P` / `Enter` / `Esc` / `⌃G`）SHALL 由浮层经`keymap-commands` 的「浮层的统一导航合同」的共用 helper 就地消费，MUST NOT 在统一
键位表里为同一物理组合注册第二条绑定：浮层打开期间持有焦点，`editor` 作用域的绑定因「事件目标不在
编辑器内容区内」不命中，就地消费后 SHALL 阻止默认行为（分发器对已消费事件让路）。这与键位面板
（M133）与搜索 panel（M139）的既有口径一致，本 change MUST NOT 改动「一个 token 一条绑定」的装配期
不变量。

新增的两个 Emacs 就地键（`⌃N` / `⌃P`）SHALL NOT 进本表：它们已被 `editor.cursor-down` /
`editor.cursor-up` 占用，而同 token 的第二条绑定会被分发器构造期的重复绑定检查直接拒绝
（`src/keys.ts` 的 `Keymap` 构造函数）——把浮层键写进表是一条走不通的路，就地消费是唯一自洽的
形态。

就地键的生效条件与归还是本 requirement 的一部分：`⌃N` / `⌃P` SHALL 只在浮层打开且持有焦点时生效；
浮层关闭时焦点 SHALL 交还编辑器，这两键 SHALL 回到其原有归属——`⌃N` 恢复为编辑器的光标下移一行、
`⌃P` 为上移一行（`editor.cursor-down` / `editor.cursor-up`，落点沿用 M103/M110 的硬化路径）。

浮层内的键位匹配 SHALL 由合同的共用 helper 提供（其内部复用键位层的 token 归一化 `keyToken`），MUST NOT 另写一套匹配口径。

#### Scenario: 命令进面板并可由配置重绑

- **WHEN** 在无 `[keys]` 覆盖时按 `⌘/` 打开键位面板；再用 `[keys]` 把 `⌘⇧O` 重绑到 `Ctrl-j` 后按
  `⌘/`
- **THEN** 前者面板里有 `⌘⇧O → toc.toggle` 这一行（带其来由）；后者该行变为 `⌃J`，原有默认绑定
  不再出现

#### Scenario: 浮层打开期间按 ⌘⇧O 收起

- **WHEN** 浮层打开（焦点在浮层内）时再按 `⌘⇧O`
- **THEN** 浮层收起、焦点交还编辑器——作用域取 `global` 的命令在焦点离开编辑器内容区时同样命中

#### Scenario: 浮层打开期间编辑键不穿透

- **WHEN** 浮层打开时按 `⌃D`（后删字符）等 `editor` 作用域的键
- **THEN** 文档内容逐字节不变、编辑器光标位置不变——浮层持有焦点，`editor` 作用域的绑定不命中；
  这些键 MUST NOT 在浮层里产生任何副作用

#### Scenario: Emacs 上下键不构成第二条分发路径

- **WHEN** 查阅生效键位表里 `⌃N` / `⌃P` 各自的绑定，并装配应用（构造分发器、注入命令实现）
- **THEN** 表内 `⌃N` / `⌃P` 各只有一条绑定（分别归 `editor.cursor-down` / `editor.cursor-up`），
  没有第二条；装配不抛重复绑定错；浮层打开时按 `⌃N` 只移动浮层游标——编辑器的光标不动，也没有
  第二次分发（事件在浮层里被消费并阻止默认行为，window 上的分发器让路）

#### Scenario: 关闭浮层后 Emacs 上下键归还给编辑器

- **WHEN** 在文档里打开浮层、按 `⌃N` 时观察编辑器光标不动，再按 `Esc` 关闭浮层，随后按 `⌃N`
- **THEN** 关闭后的 `⌃N` 恢复为编辑器的光标下移一行（光标真的下移、文档内容逐字节不变），而不再是
  浮层导航——键位随焦点归还，不留任何浮层态残留

### Requirement: 浮层输入筛选的交互（输入框、焦点与退出）

浮层 SHALL 含一个文本输入框，位置在列表之上；打开浮层时焦点 SHALL 落在输入框上（MUST NOT 落在列表上）。
输入框 SHALL 以列向 flex 的**固定行**参与布局（MUST NOT 被 flex 压缩），列表 SHALL 仍是浮层的唯一滚动
容器，浮层的总高上限 SHALL 不变。

输入框 SHALL 承担 ARIA **组合框**语义：`role=combobox`、`aria-expanded` 为真、`aria-controls` 指向
列表的 `id`、`aria-activedescendant` 指向当前游标条目的 `id`。该属性 MUST NOT 继续留在列表上——它必须
落在持焦点的元素上。输入框 SHALL 有说明其用途的占位文案与读屏名（文案见 `文案-Copy.md` 的 D117–D119；编号在实现期校正：
code-outline 遗留的两条空态提示先占 D115/D116，见本 change 的 tasks 4.1）：
这是筛选可发现性的唯一出口（本句说的是筛选的可发现性；键位提示行的有无与覆盖范围归`keymap-commands` 的「浮层的统一导航合同」的键位提示条款，大纲与 vault 浮层都带该提示行）。

就地键 SHALL 由浮层**容器**就地消费（挂点 MUST NOT 只挂在列表上）：`↑↓` / `⌃N` / `⌃P` SHALL 在**结果集**
里移动游标并在边界处钳制（复用`keymap-commands` 的「浮层的统一导航合同」的共用移动实现 `moveCursor`，MUST NOT 出现第二套下标逻辑）；`Enter` SHALL 对当前游标
条目执行该浮层的**既有**动作（大纲 = 跳转；vault 侧的三支动作见 `vault-workspace`）；`Esc` 与 `⌃G` SHALL 关闭浮层并丢弃查询（**一步**，MUST NOT 要求按两次）。这些键消费后 SHALL 阻止默认行为（分发器对已消费事件
让路）；未消费的键 MUST NOT 被吞掉（浮层不是模态，`Tab` 等照常走原生焦点路径）。

查询的编辑 SHALL 走原生文本编辑语义（`⌫` / `⌥⌫` / `⌘A` / `⌦` / 左右方向键），MUST NOT 自建一套；
MUST NOT 为「清空筛选」新增按钮或键位。

无命中时浮层 SHALL 保持打开，列表区 SHALL 显示一行「无匹配」提示（文案 D117），底部键位提示（大纲）
SHALL 仍常驻可见；MUST NOT 关闭浮层，MUST NOT 复用「文档没有标题」那条提示（两者是不同的情形：一条
标题都没有 vs 查询没命中），MUST NOT 把无命中当成「没有条目」而收起浮层。关闭浮层 SHALL 丢弃查询与
游标：下次打开 SHALL 从空查询与全量态起点开始。

游标起点：查询从空变非空、以及继续变化时，游标 SHALL 落在**首条命中**（MUST NOT 做「尽量保持原游标」
的锚定——那会引入一条只在部分情形生效的规则）；查询变回空时游标 SHALL 回到全量态起点（大纲 = 当前段，
无当前段则首条；vault = 当前项，无则首条）。

焦点离开浮层（含**从输入框离开**、`Tab` 出去）SHALL 收起浮层；这条挂点 MUST NOT 只挂在列表上，否则
焦点从输入框 `Tab` 出去会留下一个浮层开着、焦点在外的状态。行 / 条目仍然 MUST NOT 夺焦点（点击路径必须
活到 `click`）。

结果集 SHALL 以「源条目数组的下标」表达，游标、当前项高亮与动作落点 SHALL 在同一空间里解释，MUST NOT
并存「结果集下标」与「源下标」两套空间而不显式映射（大纲侧 `Enter` 的落点、`is-current` 的判定都依赖
这一条）。

`[keys]` 配置把某单字符绑成命令的用户，其绑定在浮层打开期间 SHALL 让位给筛选（浮层就地消费该按键），
关闭浮层后 SHALL 恢复。这是本 change 的**有意变化**，如实声明：输入通道在浮层打开期间归浮层。

#### Scenario: 打字即筛且焦点在输入框

- **WHEN** 展开浮层后直接敲键盘输入 `s`
- **THEN** 输入框里出现 `s`、列表即时收窄到含 `s` 的条目；焦点仍在输入框内（`↑↓` 等就地键照常生效、
  不需要先用鼠标点输入框）

#### Scenario: 结果集里的键盘移动与跳转

- **WHEN** 输入一个只命中中段某条标题的查询，按 `↓` 再按 `Enter`
- **THEN** 游标在**结果集**里移动（不越出结果集边界），`Enter` 跳到**命中的那一条**标题的行尾（不是它
  在全文里的同名下标位置），浮层收起

#### Scenario: Esc 一步关闭并丢弃查询

- **WHEN** 输入框里已有查询，按 `Esc`；随后再打开浮层
- **THEN** 第一次 `Esc` 就收起浮层（不需要按两次）；重新打开时输入框是空的、列表是全量条目

#### Scenario: 无命中保留浮层

- **WHEN** 输入一个没有任何条目命中的串
- **THEN** 浮层保持打开，列表区显示「无匹配」提示，底部键位提示仍可见（大纲侧），`Esc` 仍能收起浮层；
  界面 MUST NOT 出现「这份文档还没有标题」那条提示

#### Scenario: 清空查询回到全量起点

- **WHEN** 光标停在 `## 甲小节` 段内打开浮层，输入一个不命中当前段的查询，再清空查询
- **THEN** 列表回到全量条目，键盘游标回到全量态起点（当前段 `甲小节` 那一条）

#### Scenario: 焦点从输入框离开即收起

- **WHEN** 浮层打开且焦点在输入框里时按 `Tab` 把焦点移到浮层之外
- **THEN** 浮层收起，且 MUST NOT 出现「浮层还在、焦点已在外」的状态

#### Scenario: 组合框语义的 ARIA 归属

- **WHEN** 打开浮层并读浮层的无障碍结构
- **THEN** 持焦点的元素是输入框（`combobox`，`aria-expanded` 为真、`aria-controls` 指向列表），
  `aria-activedescendant` 落在**输入框**上并指向当前游标条目；列表本身仍是 `role=listbox`

#### Scenario: 用户单字符绑定在浮层打开期间让位

- **WHEN** 用户的 `[keys]` 里把 `s` 绑成某条命令（如 `document.save`），浮层打开时按 `s`；关闭浮层后
  再按 `s`
- **THEN** 浮层打开期间 `s` 只作为筛选字符（那条命令 MUST NOT 触发）；关闭浮层后 `s` 恢复执行该命令

#### Scenario: 筛选后当前段不在结果集里

- **WHEN** 光标停在 `## 甲小节` 段内打开浮层，输入一个只命中别的标题的查询
- **THEN** 结果集里没有当前段，因此没有条目带当前段的高亮（MUST NOT 把高亮落到别的条目上）；清空查询后
  高亮回到 `甲小节`

### Requirement: 浮层选择列表的 IME、ARIA 与焦点口径

浮层的就地键处理 SHALL 经`keymap-commands` 的「浮层的统一导航合同」的共用 helper 执行组合期准入（与 Quick Open 等全部登记浮层同一份，MUST NOT 各写一份）：`KeyboardEvent.isComposing` 为真或
`keyCode === 229` 时，`↑↓` / `⌃N` / `⌃P` / `Enter` MUST NOT 移动游标、MUST NOT 接受当前项、MUST NOT
关闭浮层，也 MUST NOT 消费该键（不 `preventDefault`）。组合期 MUST NOT 刷新结果集；组合结束 SHALL 按
最终查询串刷新**恰一次**——真实引擎在 `compositionend` 之后补发的同值 `input` MUST NOT 触发第二次
刷新。

筛选输入框是**输入面**的一种，`⌘A` SHALL 沿用 `quick-open` 的「输入面内的全选（⌘A）」条：由**统一键位层**
按输入面**显式接管**（change fix-text-input-select-all-nov26：`selectAllAt` 落到筛选框、选中其全部输入
内容并 `preventDefault`；浮层 MUST NOT 再保留本地的 `input.select()` 副本），MUST NOT 依赖 webview /
原生 Select All 菜单的默认行为，MUST NOT 被 `editor.select-all` 截走（那会选中正文、丢掉输入串）。
其余文本编辑键（复制 / 剪切 / 粘贴 / 撤销 / 重做 / 移动 / 删除 / `⌫` / `⌥⌫` / `⌦` / 左右方向键）SHALL
继续走原生输入框路径；组合期的 `⌘A` MUST NOT 由统一分派消费、MUST NOT 改变输入框选区。浮层关闭后
编辑器内的 `⌘A` SHALL 保持既有 `editor.select-all` 语义。

`aria-selected` SHALL 只表示**键盘游标**：任意时刻至多一条 option 为 `aria-selected="true"`，且它
SHALL 是 `aria-activedescendant` 指向的那一条。当前段是**另一件事**：它 SHALL 用 `aria-current="true"`
与既有 `is-current` 视觉标记表示，MUST NOT 借 `aria-selected` 表达；游标移开后当前段 SHALL 保持
`aria-selected="false"` 且 `aria-current="true"`，两态因此可区分。

ARIA 关系 SHALL 闭合：持焦点的输入框是 `role=combobox` 且 `aria-controls` 指向列表的 `id`；列表是
`role=listbox` 且持有该 `id`；每个 option SHALL 有唯一、非空的 `id`；`aria-activedescendant` SHALL
指向当前游标 option 的 `id`，没有游标时 MUST NOT 出现该属性。没有键盘游标空间的条目（无命中态等）
MUST NOT 被写进 `aria-activedescendant`。

`Tab` MUST NOT 被浮层消费（仍走原生焦点遍历）；指针悬停游标行 MUST NOT 移除该行的游标标记——选中
底色与内描边 SHALL 保持不变。

关闭路径的焦点口径 SHALL 按主动 / 被动区分（与「大纲浮层」的关闭路径同一条）：主动关闭交还编辑器
并保持阅读位置，被动关闭不抢焦点。本条与 `docs/specs/selector-contract.md` 的选择器交互合同同源；
条目级细节以本合同为准，合同本身不在本文件复制。

IME 确认拍（WebKit end-first）SHALL 走同一份共享确认窗：`compositionend` 之后确认窗内的无修饰 `Enter` MUST NOT 接受当前项、MUST NOT 跳转、MUST NOT 关闭浮层，MUST NOT `preventDefault`；确认窗外的 `Enter` SHALL 保持既有接受行为。

#### Scenario: 组合期不导航不接受

- **WHEN** 浮层打开、焦点在筛选输入框，输入法组合进行中（`isComposing` 为真或 `keyCode === 229`）
  依次按下 `↓` 与 `Enter`，随后结束组合并提交最终查询串
- **THEN** 组合期游标不动、浮层不关闭、文档光标与选区不变；组合结束后列表按最终查询串刷新，游标
  落在该结果集的首条命中（查询为空时落在全量态起点）

#### Scenario: 输入框内 ⌘A 全选输入串

- **WHEN** 浮层打开、筛选框里已有 `乙小节`，用户按 `⌘A` 后键入 `甲`
- **THEN** 输入框内容变成 `甲`（整串被替换，MUST NOT 变成 `乙小节甲` 一类的追加形态），列表按 `甲`
  筛；这次 `⌘A` 的 `defaultPrevented` 为真（输入面显式接管）；编辑器文档与选区不因这次全选改变

#### Scenario: 组合期 ⌘A 不被输入面接管

- **WHEN** 输入法组合进行中（`isComposing` 为真或 `keyCode === 229`）按下 `⌘A`
- **THEN** 浮层不消费该键、不建立全选；组合结束后仍按最终查询串刷新一次

#### Scenario: 浮层关闭后编辑器内的 ⌘A 不回归

- **WHEN** 浮层关闭、焦点在编辑器内容区，用户按 `⌘A`
- **THEN** 选中的是整篇文档（既有 `editor.select-all` 语义逐字不变）

#### Scenario: 组合结束只刷新一次

- **WHEN** 组合结束（`compositionend`）后引擎补发一次 `isComposing=false` 的同值 `input`
- **THEN** 结果集与行 DOM 只重建一次（不是两次）；最终查询串生效、游标起点按组合结束后的口径摆放

#### Scenario: 游标与当前段的属性分离

- **WHEN** 浮层打开（游标初值在当前段），随后按 `↓` 把游标移开当前段
- **THEN** 当前段保持 `aria-current="true"` 且 `aria-selected="false"`，游标行 `aria-selected="true"`
  且 `aria-current="false"`；`aria-activedescendant` 指向游标行；任意时刻 `aria-selected="true"` 的
  option 至多一条

#### Scenario: 被动关闭不抢焦点

- **WHEN** 浮层打开时点击浮层以外的非编辑器目标（如文件树空白处）
- **THEN** 浮层收起，焦点归用户刚点的目标（或浏览器默认落点），MUST NOT 被拽回编辑器；同一浮层用
  `Esc` 关闭时焦点交还编辑器且阅读位置不变
