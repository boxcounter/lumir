## MODIFIED Requirements

### Requirement: 标签命令族——关闭 / 循环切换 / 序号直达

系统 SHALL 提供标签命令族，命令 id SHALL 为 `tab.close`、`tab.next`、`tab.prev` 与
`tab.goto-1` … `tab.goto-9`（九条各一个 id：命令层没有参数通道，序号只能落在 id 上，
这样 `[keys]` 配置重绑与键位面板都能如实显示「⌘3 → tab.goto-3」）。作用域一律 SHALL 为
`global`（标签是窗口级对象，焦点在文件树 / 搜索框 / 大纲浮层里时同样要能切，与 ⌘F / ⌘⇧O
同一理由），实现 SHALL 落在装配层（`src/main.ts`），能力 SHALL 在 `src/editor.ts`
（会话 API）与 `src/tabs.ts`（标签栏与切换 / 循环，M151 从装配层抽出）。

默认绑定 SHALL 为：`⌘W` → `tab.close`、`⌃⇥` → `tab.next`、`⌃⇧⇥` → `tab.prev`、
`⌘}` → `tab.next`、`⌘{` → `tab.prev`、`⌘⇧,` → `tab.prev`、`⌘⇧.` → `tab.next`、
`⌘1`…`⌘9` → `tab.goto-1` … `tab.goto-9`。
`⌘}` / `⌘{` 物理上是 `⇧⌘]` / `⇧⌘[`（US 布局上 `}` / `{` 必须按 Shift；方向映射按
macOS 惯例：`}` 侧 = 下一个、`{` 侧 = 上一个），键位表内的 token 形态 SHALL 是
`Cmd-}` / `Cmd-{`（`{` / `}` ∈ SHIFT_IMPLIED_KEYS，Shift 已隐含在字符里）。
**同一物理键的两种事件形态 SHALL 归一到同一 token**（change fix-tab-cycle-shift-symbols-nov27）：
WKWebView 实测给出 `key="]"` / `key="["` + `shiftKey`（合成注入通道；NSEvent `characters` 是未 Shift 的字符；
WebKit `keyForKeyEvent` 在无 Control 时取 `[event characters]`），归一层 SHALL 按 US 布局的
「未 Shift 字符 → Shift 后字符」表（`SHIFTED_SYMBOLS`，与键位面板字形同一来源）把它折成
`Cmd-}` / `Cmd-{`；表内 MUST 仍只写一条绑定，MUST NOT 为同一物理键再写
`Cmd-Shift-]` / `Cmd-Shift-[` 的第二条绑定（`Keymap` 的重复绑定检查会拒绝）。
`⌘⇧,` / `⌘⇧.`（M627）同理：物理键的 Shift 形态是 `<` / `>`，token SHALL 是 `Cmd-<` / `Cmd->`，
未 Shift 字符形态（`key=","` / `key="."` + `shiftKey`）SHALL 归一到同一 token；方向映射取
「`,` 在 `.` 左侧」的直觉（`⌘⇧,` = 上一个、
`⌘⇧.` = 下一个，tower 拟定的假设，待 Alex 验收确认）。同一命令多条绑定（`⌃⇥` / `⌘}` /
`⌘⇧.` 同指 `tab.next`，`⌃⇧⇥` / `⌘{` / `⌘⇧,` 同指 `tab.prev`）SHALL 走同一个命令实现，
MUST NOT 因触发键不同而行为分叉。全部 SHALL 进 `KEY_BINDINGS` 与
`GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样对它们重绑或解绑，
`app.describe-bindings` 面板 SHALL 自动列出它们（面板渲染的是生效表与 `COMMAND_IDS`）；
每条绑定的 `doc` 字段 SHALL 写明取该键的来由与作用域理由。

序号越界（标签数少于序号）SHALL 为无操作——MUST NOT 退化为「跳到最后一个」这类隐式兜底。
`⌃⇥` / `⌃⇧⇥` / `⌘}` / `⌘{` / `⌘⇧,` / `⌘⇧.` 在标签数少于 2 时 SHALL 为无操作；循环切换在
首 / 尾标签处 SHALL 环绕（末端回卷到第一个、首端回卷到最后一个）。

标签的序号与循环次序 SHALL 以**标签栏的当前显示顺序**为准（`multi-tabs` 的「pin 标签的固定位置与生命周期」：pinned 组按 pin 顺序在前、未 pin 组按打开顺序在后）：「第 N 个标签」是显示顺序的第 N 个，`tab.next` / `tab.prev` 在显示顺序上首尾环绕。pin / unpin 引起的显示顺序变化 SHALL 立即作用于 `tab.goto-1`…`tab.goto-9` 与 `tab.next` / `tab.prev`；pin 状态 MUST NOT 改变命令 id 或键位绑定。

#### Scenario: 表的不变量在新增绑定后仍成立

- **WHEN** 装配应用（构造分发器并注入命令实现）
- **THEN** 新增绑定后表内仍无重复绑定、每条绑定都有归属命令与来由、清单里没有孤儿命令，装配不抛错

#### Scenario: 序号直达与循环切换在边界上不越界

- **WHEN** 打开的标签数少于按下的序号（如只有 2 个标签时按 ⌘5），或标签数少于 2 时按 ⌃⇥
- **THEN** 前台标签不变，不出现任何隐式兜底跳转

#### Scenario: ⌘} / ⌘{ 与 ⌃⇥ 系同命令同语义

- **WHEN** 打开三个标签且前台是第二个，按 `⌘}`（物理 `⇧⌘]`）一次，再按 `⌘{`（物理 `⇧⌘[`）两次
- **THEN** 第一次后前台切到第三个标签；随后两次依次切到第二个、再回卷到第一个
  （与 `⌃⇥` / `⌃⇧⇥` 走同一条 `tab.next` / `tab.prev` 实现，环绕口径逐字相同）

#### Scenario: 同一物理键的两种事件形态命中同一命令

- **WHEN** 打开三个标签且前台是第一个，依次派发两种形态的 `⌘⇧]` 键按下事件：`key="}"` + `shiftKey`
  （Shift 后形态），以及 `key="]"` + `shiftKey`（WKWebView 实测形态）
- **THEN** 两次都 MUST 归一到 `Cmd-}` 并触发 `tab.next`（前台依次切到第二个、第三个标签）；
  两次之间不得出现「一次命中、一次静默」的差异，也不得因为第二种形态改变 `[keys]` 的重绑口径

#### Scenario: ⌘⇧, / ⌘⇧. 与既有循环键同命令同语义（M627）

- **WHEN** 打开三个标签且前台是第二个，按 `⌘⇧.`（物理 `⇧⌘>`）一次，再按 `⌘⇧,`（物理 `⇧⌘<`）两次
- **THEN** 第一次后前台切到第三个标签；随后两次依次切到第二个、再回卷到第一个
  （与 `⌃⇥` / `⌘}` / `⌃⇧⇥` / `⌘{` 走同一条 `tab.next` / `tab.prev` 实现，环绕口径逐字相同）；
  焦点在 harness composer 内时同样成立（作用域 `global`）

#### Scenario: 键位冲突核对的留痕

- **WHEN** 新增绑定前核对与既有绑定及原生菜单 accelerator 的冲突
- **THEN** 核对结论 SHALL 记在绑定的 `doc` 字段与 change 的 proposal 里，逐键给出三条独立来源（表内 / 原生菜单 accelerator / 系统级）的结论；`⌘W` 的冲突与处置（在 `src-tauri/src/lib.rs` 让出该键）SHALL 一并留痕

#### Scenario: pin 后的序号直达与循环按显示顺序

- **WHEN** 某 pane 按打开顺序有 A、B、C，pin C、pin B 后按 `⌘1`；再按 `⌃⇥` 两次
- **THEN** `⌘1` 切到显示顺序第一位 C；两次 `⌃⇥` 依次切到 B、A（按显示顺序 C、B、A 循环）

## ADDED Requirements

### Requirement: 标签 pin 命令——tab.toggle-pin

系统 SHALL 提供命令 `tab.toggle-pin`，作用域 SHALL 为 `global`（标签是窗口级对象，与其它
`tab.*` 同族）。它 SHALL 切换活跃 pane 前台标签的 pin 状态（未 pin → pin、pin → unpin），
复用 `multi-tabs` 的「pin 标签的固定位置与生命周期」的同一份状态与切换实现，MUST NOT 另建
第二套 pin 状态，也 MUST NOT 与右键菜单的 Pin Tab / Unpin Tab 行为分叉；右键菜单路径按右键
目标切换，命令路径只作用活跃 pane 的前台标签，非活跃 pane 的标签 MUST NOT 受影响。活跃 pane
没有带路径标签（空工作区）时命令 SHALL 为无操作，不报错、不提示；图片标签是带路径标签，
命令照常切换其 pin 状态；**vault 外只读标签不能 pin**，当前台是它时命令 SHALL 为空动作（不报错、
不提示、不改顺序或状态；口径见 `multi-tabs` 的「pin 标签的固定位置与生命周期」）。

`tab.toggle-pin` SHALL 默认不绑键，并登记进 `KEYLESS_COMMAND_IDS`（`src/keys.ts`，见「统一键位
分发表」的默认不绑键出口）：本版不为它占用默认键位，用户可经 `[keys]` 自行绑定 / 解绑。它
SHALL 出现在 `COMMAND_IDS`、`GLOBAL_COMMAND_IDS`、`COMMAND_META` 与键位面板的标签功能族；`COMMAND_IDS` /
`KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者对账 SHALL 逐条保持（在清单里才可无默认绑定）。
命令的人类标签与别名 SHALL 走 `COMMAND_META` 的既有单一来源，MUST NOT 在键位面板另写字面量。

#### Scenario: tab.toggle-pin 切换活跃 pane 前台标签

- **WHEN** 活跃 pane 的标签 A、B 中 A 是前台；执行 `tab.toggle-pin`，再执行一次
- **THEN** 第一次 A 变 pin 并排到最左，第二次 A 取消 pin 并回到未 pin 组的打开顺序位置；两次的
  前台仍是 A，未 pin 的 B 不变；双 pane 时另一 pane 的标签不受影响

#### Scenario: 空工作区时 tab.toggle-pin 无操作

- **WHEN** 活跃 pane 没有任何带路径标签（空工作区），执行 `tab.toggle-pin`
- **THEN** 无操作：不报错、不提示、不产生标签或 dirty

#### Scenario: vault 外只读标签上 tab.toggle-pin 为空动作

- **WHEN** 活跃 pane 前台是一个 vault 外只读标签，执行 `tab.toggle-pin`
- **THEN** 无操作：不报错、不提示、不改变标签顺序，不出现 pin 图标，不产生 pin 状态

#### Scenario: 默认不绑键但可经 keys 重绑并列入键位面板

- **WHEN** 装配应用并对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS`；另在 `[keys]`
  里为 `tab.toggle-pin` 指定一个未占用键位并打开键位面板
- **THEN** `tab.toggle-pin` 在 `COMMAND_IDS` 与 `COMMAND_META` 中、恒在 `KEYLESS_COMMAND_IDS` 里且
  不在默认 `KEY_BINDINGS` 里，三者对账通过；面板列出该命令与生效键位（重绑后显示新键位），
  触发该键执行的是同一份 pin 切换