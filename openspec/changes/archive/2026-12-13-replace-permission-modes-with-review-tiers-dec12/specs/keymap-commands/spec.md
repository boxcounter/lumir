## MODIFIED Requirements

### Requirement: Escape 的顶层关闭语义与窗口隔离

系统 SHALL 把 `Escape` 的关闭动作收敛为「一次只关最上层」：任一可关闭层（浮层 / 菜单 / 输入条 /
hover 泡 / 全屏遮罩 / 面板，含 harness pane、搜索面板、键位面板、文件树与标签的右键菜单）打开时，
一次 `Escape` SHALL 只关闭当前**最上层**的那一层，MUST NOT 连带关闭下层；关闭后焦点 SHALL
回到该层的触发元素；层没有单一触发元素时（面板这类容器层）SHALL 回到它关闭前承接键盘的区域
（harness pane 与搜索 / 键位面板均回文档编辑器），hover 泡这类本就不持焦的层 MUST NOT 因关闭而
移动焦点；任何情形下 MUST NOT 把焦点交给 `body` / `documentElement`。「最上层」SHALL 只有一个
判据：层的打开序（后打开者在最上层），MUST NOT 由各层的处理器按各自的检查顺序各判一次。

没有可关闭层打开时，`Escape` SHALL 保持该焦点的既有归属：编辑器 widget 容器的
`editor.widget-escape`（焦点交还编辑器）、输入条的就地取消、面板的收起等；本要求 MUST NOT
新增任何**产品动作**（不关层、不移动焦点、不改状态、不退出）。在没有任何归属的焦点位置
（如 `body`）上，`Escape` MUST NOT 关闭窗口或退出应用：窗口级兜底 SHALL 消费该按键的默认行为
（`preventDefault`）以阻止原生默认关窗；该消费 MUST NOT 被理解或实现为新增产品行为——
MUST NOT 关层、MUST NOT 移动焦点、MUST NOT 改变既有归属、MUST NOT 改变 dirty / 文档内容。

`Escape` MUST NOT 关闭窗口、MUST NOT 触发应用退出——该不变量对**任何焦点位置**成立，含焦点落在
`body` 上、层内持焦件被内容重建摘除之后的情形。窗口关闭的用户入口 SHALL 仍只有红灯按钮与 `⌘Q`
（口径见「⌘W 归标签——原生菜单关闭项让出该加速键」条）；`Escape` MUST NOT 成为第三条退出路径。
为此关闭键的消费 SHALL 有一条**窗口级兜底**：未被下游处理器消费的 `Escape` MUST 在到达原生窗口
之前被消费（`preventDefault`），MUST NOT 依赖「焦点恰好落在某一层的容器内」这个前提。兜底 SHALL
挂在 `window` 的冒泡阶段并排在统一键位分发器之后；MUST NOT 在 `KEY_BINDINGS` 为 `Escape` 注册第
二条绑定（「一个 token 一条绑定」不变量不变）；MUST NOT 处理已消费（`defaultPrevented`）的事件。

「一次 `Escape` 是否归关闭路由」SHALL 由**同一份准入判断**决定，各层的就地键处理器与窗口级兜底
MUST 共用它，MUST NOT 各写一份：仅**无修饰**的 `Escape` 归关闭；输入法组合期（`isComposing` /
`keyCode === 229`）不归关闭、不消费、不关层；带修饰键的 `Escape`（⇧ / ⌘ / ⌃ / ⌥ 的组合）只消费
默认行为，MUST NOT 关闭任何层。就地键处理器先于兜底运行，因此它 MUST 执行同一份准入——MUST NOT
只看 `event.key === "Escape"` 就关层：否则带修饰键与组合期的按键在兜底看到之前就已经关了层，合同
在真实监听链上不成立（兜底只处理「没人要」的按键）。就地处理器同样 MUST 对已消费
（`defaultPrevented`）的事件让路。

每层的关闭与焦点回还 SHALL 只有一份实现：层自己的就地键处理器与窗口级兜底 MUST 调用同一个关闭
函数，MUST NOT 各写一份；层在打开 / 关闭时 SHALL 同步在层栈登记 / 注销，MUST NOT 出现「层已关闭
但仍在最上层」或反之。

#### Scenario: 浮层持焦时只收浮层

- **WHEN** harness 档位与沙箱浮层打开、焦点落在浮层内的档位项上，按 `Escape`
- **THEN** 只收起该浮层，面板保持打开，焦点回到档位 chip；窗口仍在、应用不退出

#### Scenario: 层内持焦件被重建摘除后仍只收浮层

- **WHEN** 浮层因点选动作重建自身内容、原先持焦的按钮被从 DOM 摘除（焦点落回 `body`），随后按 `Escape`
- **THEN** 窗口级兜底按层栈关闭该浮层并回还焦点；应用不退出，文档内容与 dirty 状态逐字节不变

#### Scenario: 无层时不新增产品动作且不退出

- **WHEN** 没有任何浮层 / 面板打开、焦点在 `body` 上（例如刚点过空白处），按 `Escape`
- **THEN** 不产生任何产品动作（无关闭、无焦点移动、无状态变化）；兜底仅为安全阻止原生默认关窗，窗口不关闭、应用不退出，文档内容与 dirty 状态逐字节不变

#### Scenario: 两层打开时一次只收最上层

- **WHEN** harness 面板与面板内的档位与沙箱浮层同时打开，连续按两次 `Escape`
- **THEN** 第一次只收起浮层、面板保持打开；第二次才收起面板；每次关闭后焦点分别回到档位 chip 与编辑器，窗口全程不关闭

#### Scenario: 编辑器 widget 的既有归属不被兜底改写

- **WHEN** 焦点在表格 / 代码块的块级横滚容器内按 `Escape`
- **THEN** 仍执行 `editor.widget-escape`（焦点交还编辑器），与兜底引入前逐键一致；应用不退出

#### Scenario: 就地处理器执行同一准入

- **WHEN** 档位与沙箱浮层打开、焦点在档位项上，依次按 `⇧Escape`、`⌘Escape`（或 ⌃ / ⌥ 组合）
- **THEN** 浮层保持打开、焦点不动、应用不退出；随后按无修饰的 `Escape` 才收起浮层——就地处理器与兜底对「什么算关闭意图」的判断一致

#### Scenario: 输入法组合期不关层

- **WHEN** 中文输入法组合期（`isComposing` 为真）按 `Escape`
- **THEN** 按键归输入法处理（取消组合）；就地处理器与兜底都不消费、不关层；应用不退出、当前层保持

#### Scenario: 退出路径不受影响

- **WHEN** 文档有未保存修改、且没有任何层打开时按 `Escape`；随后按 `⌘Q`；保存后再按 `⌘Q`
- **THEN** `Escape` 不改变任何界面状态、不退出；`⌘Q` 在未保存时仍被守卫拦下并提示、应用不退出；保存后 `⌘Q` 正常退出——两条既有语义一字不变

### Requirement: 浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）

系统里所有**浮层**（打开后覆盖或贴靠在内容之上、由用户用键盘导航或关闭的层）SHALL 遵循同一份键盘合同，并 SHALL 各在**浮层登记表**（`src/popup-registry.ts`）有一条登记；登记名就是该层在窗口级 Escape 层栈里的 id。登记按形态分四类，类别决定下面哪些条款适用：

- **持焦列表类**：打开即把焦点移进浮层、内含一个游标列表。当前成员：快速打开（`quick-open`）、键位面板（`bindings-panel`）、大纲（`toc`）、vault 切换器（`vault-switcher`）、标签右键菜单（`tab-menu`）、文件树右键菜单（`tree-menu`）、harness 的模型 / 思考程度浮层（`harness-sel-pop`）、档位与沙箱浮层（`harness-perm-pop`）、会话浮层（`harness-sess-pop`）。链接菜单（`link-menu`）属本类：它的 requirement「链接菜单」（capability `activatable-elements`，由未归档的 change `align-link-activation-dec11` 引入）已写出同一套键与焦点口径（`↑` / `↓` 与 `⌃N` / `⌃P` 移动、`Enter` 执行、`Esc` / `⌃G` / `Tab` / 焦点离开关闭、主动关闭后焦点回发起处），满足本合同；它 MUST 登记在浮层登记表里，实现时 MUST 使用共用 helper，本合同不改写那条 requirement。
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

- **WHEN** 分别对标签右键菜单、大纲浮层、vault 切换浮层、harness 档位与沙箱浮层、设置面板各自打开后按 `⌃G`，再各自重新打开后按 `Esc`
- **THEN** 十次操作每次都只收起该浮层，且 `⌃G` 与 `Esc` 的结果（浮层状态、焦点落点、选区、文档）逐项相同；焦点不在 `body`

#### Scenario: ⌃G 不收起 harness 面板

- **WHEN** harness 面板打开、焦点在 composer、没有任何浮层，按 `⌃G`；随后打开档位与沙箱浮层，按 `⌃G`
- **THEN** 第一次 `⌃G` 没有任何产品动作，面板保持打开；第二次只收起档位与沙箱浮层，面板保持打开，焦点回到档位 chip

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

- **WHEN** 打开档位与沙箱浮层（焦点进入当前档位项），依次按 `↓`、`⌃N`、`↑`、`⌃P`，再按 `Enter`
- **THEN** 焦点在各项之间按序移动、到端钳制；`Enter` 选定当前聚焦的档位，浮层保持打开（既有「选定不自动关」），`Esc` 或 `⌃G` 之后才关闭并回到档位 chip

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
