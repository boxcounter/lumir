## MODIFIED Requirements

### Requirement: 浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）

系统里所有**浮层**（打开后覆盖或贴靠在内容之上、由用户用键盘导航或关闭的层）SHALL 遵循同一份键盘合同，并 SHALL 各在**浮层登记表**（`src/popup-registry.ts`）有一条登记；登记名就是该层在窗口级 Escape 层栈里的 id。登记按形态分四类，类别决定下面哪些条款适用：

- **持焦列表类**：打开即把焦点移进浮层、内含一个游标列表。当前成员：快速打开（`quick-open`）、键位面板（`bindings-panel`）、大纲（`toc`）、vault 切换器（`vault-switcher`）、标签右键菜单（`tab-menu`）、文件树右键菜单（`tree-menu`）、harness 的模型 / 思考程度浮层（`harness-sel-pop`）、档位与沙箱浮层（`harness-perm-pop`）、会话浮层（`harness-sess-pop`）。链接菜单（`link-menu`）属本类：它的 requirement「链接菜单」（capability `activatable-elements`，由未归档的 change `align-link-activation-dec11` 引入）已写出同一套键与焦点口径（`↑` / `↓` 与 `⌃N` / `⌃P` 移动、`Enter` 执行、`Esc` / `⌃G` / `Tab` / 焦点离开关闭、主动关闭后焦点回发起处），满足本合同；它 MUST 登记在浮层登记表里，实现时 MUST 使用共用 helper，本合同不改写那条 requirement。
- **候选类**：贴靠文本光标、焦点始终留在编辑器或 composer 的候选列表。当前成员：wikilink 候选（`link-suggest`）、harness 的 Skill 候选（`harness-skill-menu`）、harness 的 `@` 路径候选（`harness-path-mention`）。
- **非列表类**：输入条、面板、模态框、全屏遮罩、popover、hover 提示（`search`、`goto-line`、`settings-panel`、`content-width-popover`、`table-fullscreen`、`code-block-fullscreen`、`tree-confirm`、`lightbox`、`quit-save-all-dialog`、`harness-ctx-pop`、`harness-eff-hint`、`harness-withdraw-preview`）。只适用下文的「关闭」「焦点」「组合期」三节。
- **pane 层**：harness 面板本体（`harness-panel`）。它登记在同一层栈里（无浮层时 `Esc` 收面板），但它不是浮层：MUST NOT 响应 `⌃G`。

**导航键**（持焦列表类与候选类）：

- `↑` / `↓` 与 `⌃N` / `⌃P` SHALL 完全等价：同一个移动实现（`moveCursor`）、同一个边界口径——到端钳制，MUST NOT 环绕（Emacs 的 `C-n` 在末行同样是停止；与 `docs/specs/selector-contract.md` 的 C7 一致）；被禁用的项 SHALL 被跳过；列表为空时无操作。命中条件是无修饰的方向键与只带 `Ctrl` 的 `N` / `P`；带 `⇧` / `⌘` / `⌥` 的同名键 MUST NOT 被浮层消费。
- 被消费的键 SHALL `preventDefault`，MUST NOT 穿透到文档、移动编辑器光标或产生撤销步；未消费的键 MUST NOT 被吞。
- `Enter` SHALL 对游标项执行该浮层登记的主动作（登记表字段 `enter`）；候选类在没有可用项时 MUST NOT 消费 `Enter`。
- 游标初态由登记决定（首项或标记项，例如大纲取当前段）；列表非空时 SHALL 恒有一个游标（`docs/specs/selector-contract.md` 的 C1 / C4）。
- 这些键 MUST NOT 进 `KEY_BINDINGS`（「一个 token 一条绑定」不变量不变）；它们由共用 helper 在浮层就地消费，候选类经既有的 `editor.cursor-up` / `editor.cursor-down` 命令内分派。

**指针接管游标**（持焦列表类）：

- 指针**真实移动**到一条可作为游标的行上 SHALL 把游标移到指针所在的那一行，结果落在与键盘移动同一份游标状态上（`is-active` / `aria-selected` / `aria-activedescendant`；「焦点即游标」的菜单同时把 DOM 焦点移到该项）。指针移动只改游标：MUST NOT 触发点击 / 接受 / 关闭浮层，MUST NOT 移动编辑器光标或改动文档。指针落在不可作为游标的行（被禁用的项、分隔线、空态 / 标题等非 option 元素）或浮层内的非行区域（输入框、提示行等）上时 MUST NOT 改游标。vault 的失效行按既有口径仍属键盘游标空间，指针移到它上面 SHALL 照常接管。
- **真实移动** SHALL 以指针坐标（`clientX` / `clientY`）相对已知坐标的**变化**为判据；`mouseenter` / `mouseover` 与坐标没变的 `mousemove` MUST NOT 改游标（WKWebView 在滚动或重排后会对静止指针补发同坐标 `mousemove`）。浮层打开时已经静止在某行上的指针 MUST NOT 改变登记的游标初态（初态仍按登记的首项或标记项）；打开后发生坐标变化的指针移动才接管游标。没有已知坐标时，第一次观察到的坐标只建立基线，不改游标。
- 键盘导航或揭示滚动（`scrollTop` 改变 / 重排）把另一行搬到静止指针下面时 MUST NOT 改游标。列表行 MUST NOT 再用行级 `:hover` 底色标出第二个「悬停标记」：游标是列表里唯一的标记；行内可交互件（如 vault 行的删除钮、会话行的删除钮）保留各自的悬停反馈。
- 带筛选输入框的持焦列表类（`quick-open`、`bindings-panel`、`toc`、`vault-switcher`）在输入 / 查询变化后 SHALL 继续按各自 requirement 刷新结果并把游标摆到规定的起点（首条命中 / 全量态起点等）；这次摆放不是指针事件，静止指针 MUST NOT 覆盖它。指针真实移动到某条结果上才再次接管游标；之后的查询变化仍按查询规则重排游标。输入法组合期不刷新结果集，键盘导航仍按「组合期」条让路；指针真实移动不是输入法按键，仍按本条的坐标判据接管（不改变输入框内容或组合状态）；组合结束后的唯一一次刷新按最终查询串摆放游标。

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

- 登记为持焦列表类或候选类的模块 SHALL 使用 `src/popup-nav.ts` 的共用 helper（键位识别含组合期准入的 `popupNavIntent`、钳制移动 `moveCursor`、指针真实移动的坐标判据；DOM 浮层用 `bindPopupNav` 装配 `keydown` 与指针接管），MUST NOT 在浮层模块里手写 `Ctrl-N` / `Ctrl-P` 判断、第二套下标逻辑或第二套指针坐标判据。持焦列表类模块 MUST NOT 自行用 `mousemove` / `mouseenter` / `mouseover` 改游标；`harness-skill-menu` 候选已有的同坐标守卫 SHALL 复用该共用判据（行为不变）。
- 登记表单测（`tests/unit/popup-nav-registry.test.ts`）SHALL 双向对账并在下列任一情形判红：源码里出现登记表没有的 `registerEscapeLayer` id；登记的 id 在源码里查不到；持焦列表类 / 候选类模块没有引用 helper 或含手写的 `Ctrl-N` / `Ctrl-P` 判断；持焦列表类模块没有接入指针接管 helper，或含手写的行级 `mousemove` / `mouseenter` / `mouseover` 游标改派；`hint` 字段既不是「提示行选择器」也不是带理由的 `exempt`；某条显式例外没有测试指针。
- 视觉矩阵场景（`tests/visual/scenes/popup-nav-matrix.spec.ts`）SHALL 遍历登记表，对每个登记浮层实测本合同适用的各项（`↑↓` ≡ `⌃N`/`⌃P`、到端钳制、`Enter`、`Esc` 与 `⌃G` 关闭并归还焦点、组合期让路、焦点离开即关闭、提示行覆盖、持焦列表类的指针列：真实指针移动接管游标、指针移动不触发主动作或关闭、打开时静止指针不跳初态、键盘 / 揭示滚动把另一行搬到静止指针下不改游标、带筛选输入框的浮层查询刷新后静止指针不夺回游标）；登记表里每条都 MUST 有对应的开场函数，缺一即判红。

**显式例外**（登记表逐条写明并带测试指针；除此之外 MUST NOT 有例外）：

1. 候选类（`link-suggest`、`harness-skill-menu`、`harness-path-mention`）：`⌃N` / `⌃P` 在没有可用候选时归还 `editor.cursor-down` / `editor.cursor-up`（composer 里是既有的渲染行移动）；`Enter` / `Tab` 在没有可用候选时保持各自的原语义；焦点不进浮层。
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

#### Scenario: 指针真实移动把游标移到指针所在行

- **WHEN** 打开浮层后把指针真实移动到另一条可进入游标的行上
- **THEN** 游标落到指针所在的那一行，游标的各个观测位（`aria-selected` / `aria-activedescendant`；「焦点即游标」的菜单是 DOM 焦点）指向同一项，至多一条 `aria-selected="true"`；浮层保持打开，没有执行该项的主动作，文档与编辑器选区不变

#### Scenario: 指针移到不可作为游标的行不改游标

- **WHEN** 指针从游标行真实移到一个被禁用的项、分隔线或空态行上，再移回一条可进入游标的行
- **THEN** 停在禁用项 / 分隔线 / 空态行上时游标仍在原行、仍是唯一一条 `aria-selected="true"`；移回可进入游标的行后游标才落到该行

#### Scenario: 浮层打开时已静止在行上的指针不改游标初态

- **WHEN** 指针先停在浮层将要覆盖的一行上，用键盘打开浮层（如大纲，游标初态为当前段），随后引擎在指针未动时补发一条同坐标 `mousemove`
- **THEN** 游标仍在登记的初态行，不跳到指针下的行；之后指针坐标真正变化才移到指针下的那一行

#### Scenario: 静止指针下滚动不改游标

- **WHEN** 长列表里指针停在一行上，用键盘 `↓` / `⌃N` 把游标移到别处并由揭示滚动把另一行搬到静止指针下（或用户滚轮滚动列表）；引擎补发同坐标 `mousemove`
- **THEN** 游标保持键盘所在的那一行；静止指针下的行不获得第二条标记，游标行仍是唯一 `aria-selected="true"` 的项

#### Scenario: 带筛选输入框的浮层输入时静止指针不夺回游标

- **WHEN** 指针静止在结果列表的某一行上，在大纲 / vault 切换器 / Quick Open / 键位面板的筛选框键入查询使结果集刷新，随后再按键盘移动游标；另在输入法组合期真实移动指针
- **THEN** 查询每次刷新都把游标按该浮层的既有规则摆放（首条命中或全量态起点），静止指针不改它；键盘仍按既有规则移动；组合期的键盘让路与结果集不刷新不变，指针真实移动按坐标判据接管，组合结束后的唯一一次刷新再按最终查询串摆放游标
