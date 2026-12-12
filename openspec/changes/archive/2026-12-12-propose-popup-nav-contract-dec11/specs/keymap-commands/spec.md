# keymap-commands 增量规格

> 起草注记（非规格正文）：MODIFIED 各块整块取自 master 现行 living spec，只做注记里列出的句子级替换，其余正文与既有场景逐字保留；
> 个别块末尾追加新场景。每块的替换点写在 `proposal.md`「Impact」的对账表里。ADDED 的统一合同只落在 `keymap-commands`。

## ADDED Requirements

### Requirement: 浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）

系统里所有**浮层**（打开后覆盖或贴靠在内容之上、由用户用键盘导航或关闭的层）SHALL 遵循同一份键盘合同，并 SHALL 各在**浮层登记表**（`src/popup-registry.ts`）有一条登记；登记名就是该层在窗口级 Escape 层栈里的 id。登记按形态分四类，类别决定下面哪些条款适用：

- **持焦列表类**：打开即把焦点移进浮层、内含一个游标列表。当前成员：快速打开（`quick-open`）、键位面板（`bindings-panel`）、大纲（`toc`）、vault 切换器（`vault-switcher`）、标签右键菜单（`tab-menu`）、文件树右键菜单（`tree-menu`）、harness 的模型 / 思考程度浮层（`harness-sel-pop`）、权限浮层（`harness-perm-pop`）、会话浮层（`harness-sess-pop`）。链接菜单（`link-menu`）属本类：它的 requirement「链接菜单」（capability `activatable-elements`，由未归档的 change `align-link-activation-dec11` 引入）已写出同一套键与焦点口径（`↑` / `↓` 与 `⌃N` / `⌃P` 移动、`Enter` 执行、`Esc` / `⌃G` / `Tab` / 焦点离开关闭、主动关闭后焦点回发起处），满足本合同；它 MUST 登记在浮层登记表里，实现时 MUST 使用共用 helper，本合同不改写那条 requirement。
- **候选类**：贴靠文本光标、焦点始终留在编辑器或 composer 的候选列表。当前成员：wikilink 候选（`link-suggest`）、harness 的 Skill 候选（`harness-skill-menu`）。
- **非列表类**：输入条、面板、模态框、全屏遮罩、popover、hover 提示（`search`、`goto-line`、`settings-panel`、`content-width-popover`、`table-fullscreen`、`code-block-fullscreen`、`tree-confirm`、`lightbox`、`quit-save-all-dialog`、`harness-ctx-pop`、`harness-eff-hint`、`harness-withdraw-preview`）。只适用下文的「关闭」「焦点」「组合期」三节。
- **pane 层**：harness 面板本体（`harness-panel`）。它登记在同一层栈里（无浮层时 `Esc` 收面板），但它不是浮层：MUST NOT 响应 `⌃G`。

**导航键**（持焦列表类与候选类）：

- `↑` / `↓` 与 `⌃N` / `⌃P` SHALL 完全等价：同一个移动实现（`moveCursor`）、同一个边界口径——到端钳制，MUST NOT 环绕（Emacs 的 `C-n` 在末行同样是停止；与 `docs/specs/selector-contract.md` 的 C7 一致）；被禁用的项 SHALL 被跳过；列表为空时无操作。命中条件是无修饰的方向键与只带 `Ctrl` 的 `N` / `P`；带 `⇧` / `⌘` / `⌥` 的同名键 MUST NOT 被浮层消费。
- 被消费的键 SHALL `preventDefault`，MUST NOT 穿透到文档、移动编辑器光标或产生撤销步；未消费的键 MUST NOT 被吞。
- `Enter` SHALL 对游标项执行该浮层登记的主动作（登记表字段 `enter`）；候选类在没有可用项时 MUST NOT 消费 `Enter`。
- 游标初态由登记决定（首项或标记项，例如大纲取当前段）；列表非空时 SHALL 恒有一个游标（`docs/specs/selector-contract.md` 的 C1 / C4）。
- 这些键 MUST NOT 进 `KEY_BINDINGS`（「一个 token 一条绑定」不变量不变）；它们由共用 helper 在浮层就地消费，候选类经既有的 `editor.cursor-up` / `editor.cursor-down` 命令内分派。

**关闭**：

- `Esc` 与 `⌃G` SHALL 等价：同一份准入（仅无修饰；输入法组合期不关、不消费；已被消费的事件让路——即 `escapeDisposition` 的同一份判断，MUST NOT 为 `⌃G` 另写一份）、同一个层栈（一次只关最上层）、同一个关闭函数与焦点归还。`⌃G` **只作用于焦点所在 pane 的浮层**：每个层在登记表里有归属（`editor`：查找 / 跳转行 / wikilink 候选；`harness`：harness 面板内与标题栏段上的浮层 / 候选 / hover 提示；`global`：其余），焦点所在 pane 取自事件目标（在 harness 面板或其标题栏段里即 harness，否则即编辑器 / 全局面）；`⌃G` 关闭层栈里**最上面的、归属为焦点所在 pane 或 global 的非 pane 层**，永远不关别的 pane 的浮层（先开编辑器的查找、再开 harness 面板，焦点在 composer 里按 `⌃G` 不得关掉查找；焦点在查找输入框里按 `⌃G` 关查找，pane 层即使压在栈顶也被跳过）。pane 层（harness 面板本体）MUST NOT 响应 `⌃G`。没有符合条件的层时，`⌃G` MUST 保持它的既有归属（编辑器的 `editor.keyboard-quit` 折叠选区、composer 里无动作等），MUST NOT 被消费、MUST NOT 收起 harness 面板。编辑器作用域里的 `⌃G`（`editor.keyboard-quit`）同理：编辑器 pane 或 global 的最上面一层先被关、不折叠选区（与 `Esc` 在编辑器里让给层栈同一口径，但不含 harness 的浮层）；没有可关的层时才折叠选区。`Esc` 不看归属，仍只关栈顶。
- 其他条文对某个浮层关闭路径的枚举（如「四条关闭路径」）里的 `Esc` 一项同时指 `⌃G`；`⌃G` 不计入这些枚举的条数，那些条文不因此失效。
- 带筛选输入的浮层，`Esc` / `⌃G` 一步关闭并丢弃查询；浮层内有确认态时先撤确认（既有口径不变，见 `vault-workspace`）。键位面板的 `Esc` 本来就是逐级清除（清捕获 → 清查询 → 关面板），`⌃G` 与 `Esc` 走**同一段级联**，两个键逐级同样（评审 r1 P3-5：不为 `⌃G` 另写一条「一步关」，也不登记例外）。
- 持焦列表类的焦点移出浮层（`Tab` / `⇧Tab` 离开、点击别处、窗口失活）SHALL 关闭浮层，且这种被动关闭 MUST NOT 抢焦点（焦点归用户刚选的目标）。

**焦点**：

- 持焦列表类 SHALL 打开即持焦：有输入框时焦点在输入框，没有时在浮层容器或游标项；harness 的三个菜单类浮层采用「焦点即游标」，`↑` / `↓` / `⌃N` / `⌃P` 在项之间移动 DOM 焦点，既有的重建保焦规则（`harness`「浮层可访问性」）不变。
- 主动关闭（`Esc`、`⌃G`、`Enter` 执行完毕）后焦点 SHALL 归还发起处，走各面既有的归还入口（保持阅读位置）；发起元素已被移除时落到该面既有的回落目标；MUST NOT 落在 `body`。执行动作后工作区整体换了的情形（切换 vault）由该动作的装载流程决定焦点，登记为例外。
- 候选类焦点全程不动。`Tab` MUST NOT 被浮层接管（沿用原生焦点遍历）；候选类的 `Tab` 接受口径照各自规格。

**组合期**：输入法组合期（`isComposing` 为真或 `keyCode === 229`）内，`↑` / `↓` / `⌃N` / `⌃P` / `Enter` / `Esc` / `⌃G`（以及浮层登记的 `Delete` / `Backspace`）MUST NOT 移动游标、MUST NOT 接受、MUST NOT 关闭浮层，也 MUST NOT 被消费（不 `preventDefault`）。该准入在共用 helper 里，对没有输入框的菜单同样生效，MUST NOT 以「菜单里不会有组合」为由省略。

**键位提示**：持焦且带筛选输入框的列表类（`quick-open`、`bindings-panel`、`toc`、`vault-switcher`）SHALL 在浮层内常驻一行键位提示，覆盖该浮层实际消费的**全部**导航键（`↑↓`、`⌃N` / `⌃P`、`Enter`、`Esc`、`⌃G` 及该浮层自己的附加键），文案走文案表（zh / en），位置与大纲、键位面板既有的提示行同一口径（浮层内常驻一行）；新增就地键 SHALL 同步更新提示。右键菜单、harness 菜单类浮层与候选类不要求提示行，登记表里 `hint` 字段写 `exempt` 并注明理由。

**共用实现与机器强制**：

- 登记为持焦列表类或候选类的模块 SHALL 使用 `src/popup-nav.ts` 的共用 helper（键位识别含组合期准入的 `popupNavIntent`、钳制移动 `moveCursor`；DOM 浮层用 `bindPopupNav` 装配 `keydown`），MUST NOT 在浮层模块里手写 `Ctrl-N` / `Ctrl-P` 判断或第二套下标逻辑。
- 登记表单测（`tests/unit/popup-nav-registry.test.ts`）SHALL 双向对账并在下列任一情形判红：源码里出现登记表没有的 `registerEscapeLayer` id；登记的 id 在源码里查不到；持焦列表类 / 候选类模块没有引用 helper 或含手写的 `Ctrl-N` / `Ctrl-P` 判断；`hint` 字段既不是「提示行选择器」也不是带理由的 `exempt`；某条显式例外没有测试指针。
- 视觉矩阵场景（`tests/visual/scenes/popup-nav-matrix.spec.ts`）SHALL 遍历登记表，对每个登记浮层实测本合同适用的各项（`↑↓` ≡ `⌃N`/`⌃P`、到端钳制、`Enter`、`Esc` 与 `⌃G` 关闭并归还焦点、组合期让路、焦点离开即关闭、提示行覆盖）；登记表里每条都 MUST 有对应的开场函数，缺一即判红。

**显式例外**（登记表逐条写明并带测试指针；除此之外 MUST NOT 有例外）：

1. 候选类（`link-suggest`、`harness-skill-menu`）：`⌃N` / `⌃P` 在没有可用候选时归还 `editor.cursor-down` / `editor.cursor-up`（composer 里是既有的渲染行移动）；`Enter` / `Tab` 在没有可用候选时保持各自的原语义；焦点不进浮层。
2. `bindings-panel`：`Enter` 展开详情而不是关闭面板；捕获等待态里 `⌃G` 作为待查询的键被捕获而不关闭（既有规格；`Esc` 在该态取消捕获）；面板是模态，`Tab` 在面板内循环而不是离开。`Esc` 与 `⌃G` 在其余状态下同样逐级（清捕获 → 清查询 → 关面板）。
3. `vault-switcher`：切换成功后焦点由新 vault 的装载流程决定，不归还发起处。
4. `search`、`settings-panel` 这类模态面板：`Tab` 在面板内循环，不触发「焦点离开即关闭」。

#### Scenario: ⌃N / ⌃P 与 ↑ / ↓ 在文件树右键菜单里完全等价并在到端钳制

- **WHEN** 右键一个文件树条目打开菜单（游标在首项），依次按 `⌃N`、`↓`、`⌃P`、`↑`，再连按 `⌃N` 直到越过末项一次，随后连按 `⌃P` 直到越过首项一次
- **THEN** 游标依次落在第 2、3、2、1 项，越过末项后停在末项、越过首项后停在首项，没有一步回卷；编辑器选区与文档逐字节不变

#### Scenario: ⌃G 与 Esc 对每类浮层同样关闭并归还焦点

- **WHEN** 分别对标签右键菜单、大纲浮层、vault 切换浮层、harness 权限浮层、设置面板各自打开后按 `⌃G`，再各自重新打开后按 `Esc`
- **THEN** 十次操作每次都只收起该浮层，且 `⌃G` 与 `Esc` 的结果（浮层状态、焦点落点、选区、文档）逐项相同；焦点不在 `body`

#### Scenario: ⌃G 不收起 harness 面板

- **WHEN** harness 面板打开、焦点在 composer、没有任何浮层，按 `⌃G`；随后打开权限浮层，按 `⌃G`
- **THEN** 第一次 `⌃G` 没有任何产品动作，面板保持打开；第二次只收起权限浮层，面板保持打开，焦点回到权限 chip

#### Scenario: 候选类的 ⌃N / ⌃P 在无候选时归还光标移动

- **WHEN** wikilink 候选打开，按 `⌃N` 两次后按 `Esc` 关闭候选，在多行文本中再按 `⌃N`
- **THEN** 前两次只移动候选游标、编辑器光标不动；候选关闭后的 `⌃N` 恢复为编辑器光标下移一行，文档逐字节不变

#### Scenario: 无输入框的菜单也在组合期让路

- **WHEN** 标签右键菜单打开，向持焦元素派发 `isComposing` 为真的 `ArrowDown`、`⌃N`、`Enter`、`Escape`、`⌃G` 的 keydown，另派发一次 `keyCode === 229` 的 `ArrowDown`
- **THEN** 游标不动、菜单不关闭、没有菜单项被执行，这些事件的 `defaultPrevented` 均为 false

#### Scenario: 焦点离开持焦列表类浮层即关闭且不抢焦点

- **WHEN** 标签右键菜单打开后按 `Tab`
- **THEN** 菜单关闭；焦点落在 `Tab` 自然到达的下一个元素上，不被拽回编辑器或触发它的标签

#### Scenario: harness 菜单类浮层可用键盘移动并选定

- **WHEN** 打开权限浮层（焦点进入当前档位项），依次按 `↓`、`⌃N`、`↑`、`⌃P`，再按 `Enter`
- **THEN** 焦点在各项之间按序移动、到端钳制；`Enter` 选定当前聚焦的档位，浮层保持打开（既有「选定不自动关」），`Esc` 或 `⌃G` 之后才关闭并回到权限 chip

#### Scenario: 键位提示覆盖实际消费的全部导航键

- **WHEN** 分别打开快速打开、键位面板、大纲与 vault 切换器，读各自的键位提示行
- **THEN** 每条提示都同时包含 `↑↓`、`⌃N` / `⌃P`、`Enter`、`Esc`、`⌃G`，以及该浮层自己的附加键（键位面板另有 `Tab`、`PageUp` / `PageDown`）

#### Scenario: 键位面板的 Esc 与 ⌃G 同样逐级

- **WHEN** 键位面板打开、输入框里有查询串，分别按 `Esc` 两次、再重新打开并输入查询后按 `⌃G` 两次
- **THEN** 两个键的结果逐项相同：第一下只清查询（面板仍开），第二下关闭面板并回到编辑器

#### Scenario: ⌃G 不关别的 pane 的浮层

- **WHEN** 先打开编辑器的查找面板、再打开 harness 面板，焦点在 composer 里按 `⌃G`；另在编辑器里持焦时让 harness 的 Context hover 提示打开，再按 `⌃G`
- **THEN** 两次 `⌃G` 都没有关闭任何浮层、没有收起 harness 面板（别的 pane 的浮层不被关；composer 里与编辑器里的 `⌃G` 回到各自既有归属）；`Esc` 不受归属约束，仍只关栈顶

#### Scenario: 查找面板先于 harness 面板打开时 ⌃G 仍关查找

- **WHEN** 先打开查找面板、再打开 harness 面板（栈顶是 pane 层），焦点在查找输入框里按 `⌃G`
- **THEN** 只关闭查找面板，harness 面板保持打开；再按一次 `⌃G`（栈里只剩 pane 层）没有任何产品动作

#### Scenario: 键位面板的捕获等待态保留 ⌃G 例外

- **WHEN** 键位面板进入「捕获等待态」后按 `⌃G`
- **THEN** `⌃G` 被当作待查询的键捕获、面板不关闭；退出捕获态后再按 `⌃G` 关闭面板

#### Scenario: 链接菜单按合同登记

- **WHEN** 链接菜单（`activatable-elements`「链接菜单」requirement）实现并接入
- **THEN** 登记表里有 `link-menu` 一条（持焦列表类），模块使用共用 helper、没有手写 `Ctrl-N` / `Ctrl-P`；矩阵场景对它与其他持焦列表类跑同一组断言（含 `⌃G` 关闭、组合期让路、焦点离开即关闭），`hint` 为带理由的 `exempt`

#### Scenario: 登记表对账——新浮层漏登记或不用 helper 即判红

- **WHEN** 在源码里新增一处 `registerEscapeLayer("some-new-popup", …)` 但不在浮层登记表登记；或把某个登记为持焦列表类的模块改成手写 `case "Ctrl-N"`
- **THEN** 登记表单测判红并指出该 id 或该模块；补上登记并改用共用 helper 后转绿；删去源码里的某个登记 id 但不改登记表同样判红

## MODIFIED Requirements

### Requirement: 键位查看面板（app.describe-bindings）

应用 SHALL 提供命令 `app.describe-bindings`，作用域 `global`，默认绑定 `⌘/`，实现落在装配层（`src/main.ts`）。该命令 SHALL 进 `KEY_BINDINGS` 与 `GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样对它重绑或解绑；其 `doc` 字段 SHALL 写明 `⌘/` 的来由（macOS 的「帮助」菜单 accelerator 实为 `⇧⌘?`＝`Cmd-?`，该键在本应用的原生菜单下会先被系统 Help 菜单截获，故取 `⌘/`；Emacs 的 `C-h b` 不可用——`⌃H` 已被后删字符占用）。

面板 SHALL 列出**生效中**的键位表——即分发器真正在用的那份（默认表经 `applyKeyOverrides` 处理后的产物），MUST NOT 只渲染静态默认表。面板 SHALL 以**命令**为行单位：每条命令一行，同一命令的多条生效键 SHALL 合并显示在该行的键位区，MUST NOT 因多键而拆成多行；每行 SHALL 显示该命令的人类标签、键位字形、作用域徽标与（有 `when` 时）条件短徽标。维护者来由、原始 token 与命令 id SHALL 移入该行的详情，MUST NOT 占据速查行。MUST NOT 出现「命令从视野里消失」的静默遗漏。

面板 SHALL 按功能族分组渲染（移动与选择 / 扩选 / 删除 / kill-yank / 翻屏 / 撤销 / 列表缩进 / 块 / widget / 标签 / 全局 / 其他），组序 SHALL 沿用既有分组表；组头 SHALL 可折叠，默认展开，查询时匹配组 SHALL 自动展开。**有命令实现但当前无任何键位指向它**（被 `[keys]` 解绑、或该命令默认不绑键）时，该命令 SHALL 仍被列出一行并标注「未绑定」，且该行 SHALL 说清**成因与下一步**——「默认不占键位」与「已被配置解绑」两种成因都要能被读到，并指明可用 `[keys]` 配置绑定；MUST NOT 让用户只能猜「这个命令是不是坏了」。解绑或默认不绑键 MUST NOT 让命令从视野里消失。分组是呈现层概念，MUST NOT 改变作用域语义（作用域仍由命令归属决定）。

（本 requirement 由 change `improve-keybindings-lookup-oct24` 重写：行单位由「一条绑定一行」改为「一条命令一行」，分组枚举与实现对齐为 11 组 + 兜底「其他」；归档后以本块为准。）

面板 SHALL 打开即见、关掉即走：按 `app.describe-bindings` 的当前生效键（默认 `⌘/`）打开（打开态再按即关）；`Escape`、`⌃G` 与点击遮罩三条路径 SHALL 均可关闭；关闭后焦点 SHALL 交还编辑器。面板打开期间焦点 SHALL 落在查询输入框，编辑器作用域的键 MUST NOT 穿透到文档（不改文档内容、不移动光标）。`Tab` / `⇧Tab` SHALL 在面板控件之间循环并留在面板内——输入框、捕获按钮、作用域选中项与结果列表；空态动作钮可见时追加在末尾；放行 `Tab` 会让焦点落进编辑器内容区，那之后穿透保证即失效。

面板的关闭键（`Escape` / `⌃G`）SHALL 由面板在模态遮罩上就地消费，MUST NOT 为同一物理组合在统一键位表之外注册**第二条分发绑定**：表的不变量是「一个 token 一条绑定」，这两个 token 已被占用（`Escape` 归 `editor.widget-escape`（带 `when` 条件）、`⌃G` 归 `editor.keyboard-quit`），面板打开时那两条绑定因作用域与条件均不命中——就地消费与表内分发互斥，不构成同一物理组合的两份分发映射。关闭键的匹配 SHALL 复用键位层的 token 归一化口径（`keyToken`），MUST NOT 另写一套匹配。**捕获等待态是唯一例外**：`⌃G` SHALL 作为待查询的键被捕获而 MUST NOT 关闭面板，该状态只由 `Escape` 或取消按钮退出；已捕获态与其余状态 `⌃G` 与 `Escape` 同样逐级（清捕获 → 清查询 → 关闭面板）。本版 SHALL NOT 为这两个键改动「一个 token 一条绑定」的装配期不变量。面板的导航键与关闭键口径归`keymap-commands` 的「浮层的统一导航合同」（登记名 `bindings-panel`）；本条只保留面板自己的三处差异：捕获等待态的 `⌃G` 例外、`Tab` 在面板内循环、`Enter` 展开详情而非关闭面板。

视觉 SHALL 沿用既有遮罩、面板壳、680px 宽度与三主题样式变量，MUST NOT 引入新的色值、字号、圆角或动效语言；行模型、分组头与详情是呈现层重排，MUST NOT 削弱调试信息（原始 token / 命令 id / 来由全部保留在详情），也 MUST NOT 新增第二个滚动容器。

#### Scenario: 打开面板看到生效表

- **WHEN** 不在任何 `[keys]` 覆盖下打开应用，按 `⌘/`
- **THEN** 面板可见并按功能族分组列出全部命令（每命令一行；多键合并到键位区，键位区显示字形）；每条命令恰出现一次；面板行数 SHALL 等于 `COMMAND_IDS` 的条数（默认不绑键的命令同样成行，键位区显示「未绑定」），MUST NOT 出现「命令从视野里消失」的静默遗漏

#### Scenario: 未绑定行说清成因与下一步

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/`，读默认不绑键命令（如 `view.toggle-line-wrap`）那一行；
  再用 `[keys]` 把 `document.save` 解绑（值写 `null`）后重开面板，读该行
- **THEN** 两行都标注「未绑定」，说明文本都能读出成因（前者是「默认不占键位」，后者是「已被配置
  解绑」）并指明可用 `[keys]` 配置绑定；两行 MUST NOT 只给一个「未绑定」字样而让人猜原因

#### Scenario: 配置重绑 / 解绑后按生效表渲染

- **WHEN** 配置 `{"keys": {"Ctrl-j": "editor.undo"}}` 后按 `⌘/`；或配置 `{"keys": {"Cmd-s": null}}` 后按 `⌘/`
- **THEN** 前者在 `editor.undo` 一行的键位区看到 `⌃J` 与默认的 `⌘Z` 并列（来由移入详情，显示「用户配置重绑」），命令仍只有一行；后者 `document.save` 仍被列出、标注「未绑定」，其余命令行数不变

#### Scenario: 面板打开期间编辑键不穿透

- **WHEN** 光标停在文档中，按 `⌘/` 打开面板，随后依次按 `⌃D`（后删）、`⌃K`（kill 行）、`⌃A`（行首）、`⌃⇧F`（扩选）、`Tab` 并在查询框输入若干字符
- **THEN** 文档内容逐字节不变、光标位置不变、焦点仍在面板内（面板持有焦点，`editor` 作用域不命中；`Tab` 只在面板控件之间循环，不把焦点送出面板）；按 `Escape` 先清查询、再按 `Escape`（或按 `⌃G`）关闭后焦点回到编辑器，再按 `⌃D` 恢复删除字符

#### Scenario: 三条关闭路径

- **WHEN** 面板打开时按 `Escape`（查询已清空）；再次打开后按 `⌃G`；再次打开后点击遮罩（面板之外的区域）
- **THEN** 三种操作都关闭面板；点击面板本体不关闭；面板打开态再按 `app.describe-bindings` 的当前生效键（未重绑时即 `⌘/`）也关闭

### Requirement: 键位面板的查找：文本查询、按键捕获与详情

应用 SHALL 在键位面板内提供一个带显式标签的文本输入框，空查询 SHALL 呈现全部命令。文本查询 SHALL
匹配命令的**人类标签（中文列与英文列都参与匹配）**、搜索别名与命令 id，匹配语义 SHALL 复用
`src/list-filter.ts` 的大小写折叠**子串**判定（MUST NOT 重排、打分或高亮）；维护者来由（绑定的
`doc` / `docKey` 文本）MUST NOT 进入主搜索语料，只在行详情里出现。查询结果为空时 SHALL 给出空态，
说明当前查询与下一步，并提供清除查询与进入按键捕获的出口。

面板 SHALL 提供显式的按键捕获模式：用户按下组合键后，系统 SHALL 用键位层同一套 token 归一化口径
（`keyToken` / `normalizeKey`，含 Alt 组合按 `event.code` 判定）得到 token，并定位到生效表中归一化后
相等的绑定；捕获结果 SHALL 显示该命令、作用域与 `when` 条件。**被捕获的按键 MUST NOT 执行任何命令**
（不移动光标、不修改文档、不切换主题、不打开其他面板）。捕获等待态 SHALL 由 `Escape` 或取消按钮退出；
该状态下 `⌃G` SHALL 作为待查询的键被捕获而 MUST NOT 关闭面板（否则 `⌃G` 无法被反查）。进入捕获时
作用域筛选 SHALL 重置为「全部」，以免当前筛选藏掉被查询键的归属。无绑定的 token SHALL 给「没有命令
使用这个键位」的空态。

每条命令 SHALL 只占列表中的一行：同一命令的多条生效键 SHALL 合并显示在该行的键位区；行 SHALL 显示
人类标签、作用域徽标与（有 `when` 时）条件短徽标。行详情 SHALL 就地展开（一次只开一个），承载来由、
原始 token、命令 id、作用域说明与 `when` 全文；详情 MUST NOT 引入第二个滚动容器。未绑定命令的详情
SHALL 说清成因并给出 `[keys]` 配置绑定方法。详情里的来由 MUST NOT 参与主搜索语料。

面板的键盘模型 SHALL 完整可用并遵循`keymap-commands` 的「浮层的统一导航合同」（登记名 `bindings-panel`）：打开时焦点落在查询输入框；`↑` / `↓` 与 `⌃P` / `⌃N` 等价地移动活动行；
`Enter` / `Space` 展开或收起活动行详情；`Tab` / `Shift+Tab` 在输入框、捕获按钮、作用域选中项与结果列表
之间循环（空态动作钮可见时追加），MUST NOT 让焦点逃出面板；`PageUp` / `PageDown` SHALL 真正滚动列表
（不是只移动焦点）；列表焦点下 `Home` / `End` 落到第一 / 最后一行、`←` / `→` 折叠或展开活动行所在组。
`Escape` SHALL 分层：捕获等待 → 取消捕获；已捕获 → 清除捕获；查询非空 → 清查询；否则关闭面板。
`⌃G` SHALL 与 `Esc` 走同一段逐级（已捕获态先清捕获、有查询先清查询，再关闭面板；捕获等待态除外，见上）。输入法组合期间 MUST NOT 刷新结果，组合结束后 SHALL 补一次；
关闭面板后 SHALL 经既有的焦点交还路径回到编辑器。

计数 SHALL 随状态变化：空查询显示**当前作用域筛选后**的命令数与组数；查询显示命中数 / **当前作用域
筛选后**的命令数（分母 MUST NOT 固定为全量命令数）；捕获显示被捕获键与命中数（进入捕获时作用域已重置
为全部）；计数更新 SHOULD 对屏幕阅读器去抖。空态 SHALL 按查询无命中、捕获无绑定、作用域无命令三种成因分别给
标题与下一步，MUST NOT 复用一句笼统的「没有结果」。

#### Scenario: 知道命令找键（where-is）

- **WHEN** 面板打开、焦点在查询框，用户键入命令标签中的一段（如「大纲」）
- **THEN** 结果只剩包含该标签的命令行（目标命令恰一行），该行的键位区显示全部生效键的字形（如 `⇧⌘O`），
  目标行出现在列表视口内且无需滚动；查询不匹配任何维护者来由里的词（如 `M447`）——那些输入给零命中

#### Scenario: 知道键找命令（describe-key）

- **WHEN** 用户点击「捕获按键」后在面板内按下 `Home`（真实带 `when` 的 `editor.widget-scroll-home`
  绑定）；随后按 `Esc` 取消捕获
- **THEN** 捕获态显示字形 `Home` 并只剩使用该 token 的命令 `editor.widget-scroll-home`，该行显示
  作用域「编辑器」与条件短徽标「仅块滚动」，详情显示 `when` 全文「仅在块级横滚容器自身持有焦点时生效」；
  文档内容与光标逐字节不变，主题与其他面板状态不变；`Esc` 只取消捕获，面板保持打开

#### Scenario: 捕获的键不执行命令（反向判据）

- **WHEN** 面板关闭时让块级横滚容器自身持焦后按 `Home`（`when` 成立，该键确实执行其命令）；再打开面板
  进入捕获态并按同一 `Home`；另对全局键 `⇧⌘T` 做正向 / 反向：面板关闭时按一次确认主题切换，再进入
  捕获态按一次
- **THEN** 面板关闭时 `Home` 与 `⇧⌘T` 都观察到真实命令效果（`when` 成立 / 全局键）；捕获态下两者都没有
  任何命令效果（文档、主题、其他面板状态不变），证明捕获路径真的消费了按键，而不是「反正不生效」

#### Scenario: 来由不进主搜索语料

- **WHEN** 在查询框输入只出现在维护者来由里的字符串（如 mission 编号 `M447` 或「已删除」），
  再输入命令标签里的「删除」
- **THEN** 前者零命中并显示查询空态；后者只命中标签/别名含「删除」的命令，MUST NOT 命中来由里写了
  「已删除」的 `toc.toggle`

#### Scenario: 键盘全程与焦点不逃出

- **WHEN** 只用键盘：`⌘/` 打开面板 → 输入查询 → `↓` → `Enter` 展开详情 → `Tab` 循环 → `PageDown`
  → `End` / `Home` → `Esc` 清查询 → `Esc` 关闭
- **THEN** 每一步焦点都留在面板内；`Tab` 的四停顺序为输入框 → 捕获按钮 → 作用域选中项 → 结果列表；
  `PageDown` 改变列表的 `scrollTop`；`Esc` 先清查询、再关闭；关闭后焦点回到编辑器；全程不触发任何
  键位命令

#### Scenario: 输入法组合期不刷新

- **WHEN** 查询框里用输入法输入中文（组合进行中），组合结束后确认候选
- **THEN** 组合期间结果列表不随中间串刷新；`compositionend` 后按最终查询串刷新一次
