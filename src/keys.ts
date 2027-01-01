// 统一键位层（M131）——全应用唯一的 key → command 分发表。
//
// 收敛前同一物理组合散在五条互不知情的旁路里（M129 survey）：
//   A keys.ts 的 window 级 trie（Mod-Enter）
//   B editor.ts 的 CM keymap（⌃N/P/F/B/E + ArrowUp/Down）
//   C editor.ts 的 domEventHandlers（⌘A 与 ⌃A 都当全选）
//   E main.ts 的裸 window 监听（⌘S 与 ⌃S 都当保存）
//   D livePreview.ts 的 widget 焦点作用域（表格滚动容器的滚动键）
// 合并 e.metaKey || e.ctrlKey 让 ⌘ 与 ⌃ 无法分离（D1 裁决要求拆开）；同一组合两处各
// 写一份，改一处就会漏另一处。现在只有 KEY_BINDINGS 一张表 + Keymap 一个分发器：
//   - scope "global"：任意焦点都生效（轨道 E 的 ⌘S 与轨道 A 的 ⌘Enter 原样迁入）。
//   - scope "editor"：事件目标落在编辑器内容区内才生效。判定用「目标在 contentDOM 内」
//     而非「焦点在编辑器上」——轨道 D 的 widget（表格滚动容器）就在 contentDOM 里，
//     焦点落在其中时 editor 作用域的命令照常委托到同一命令层。M132 起该 widget 自己的
//     滚动键（Escape / Home / End / 左右方向键）也进了这张表：靠 KeyBinding.when 限定
//     「事件目标是该容器才命中」，文本编辑中的同名键照旧走原生 caret 路径（只按 scope
//     会把 Home/End/方向键从文本编辑里吞掉）。
//   - 命令实现留在各自模块（editor.* 在 editor.ts；widget 组在 livePreview.ts，由 editor.ts
//     统一装配；文档/链接命令在 main.ts），经 attach 注入。CommandId 由 COMMAND_IDS 派生，
//     Record<CommandId, CommandRunner> 把「表里每条绑定都有归属命令」变成编译期合同；
//     构造函数再对重复键抛错、attach 再对缺实现抛错（运行期兜底）。
//   - 分发器入口仍检查 event.defaultPrevented：更靠近事件目标的处理器（CM domEvent 手柄、
//     双击选词等）先消费的键不改 chord 状态、直接让路。
// chorded + 非 modal（ADR 0001 §4）不变：多段 chord 的 trie 与超时清空机制照搬，只是
// 建表来源从「各处 register 调用」换成 KEY_BINDINGS。当前表内没有多段 chord。
//
// M132：表可由 ~/.config/lumir 的 [keys] 覆盖（applyKeyOverrides：单键重绑 / 解绑；
// 多段 chord 本版不支持）。覆盖只换「键 → 命令」的对应，命令实现与作用域口径不变。
//
// M133：表新增一个只读消费者——键位查看面板（app.describe-bindings，实现在 main.ts）。
// 它渲染的是分发器**真正在用的**那份表（applyKeyOverrides 的产物，含配置覆盖），不是
// KEY_BINDINGS 默认表；分发语义不变。面板自己的关闭键（Escape / ⌃G）不进本表，理由见
// main.ts 的面板段落：一个 token 只有一条绑定，这两个 token 已被 editor 作用域占用。
//
// M139：表新增一条全局绑定（⌘F → app.search-open），命令实现在装配层 main.ts（搜索能力与
// panel 本体在 src/search.ts）。作用域取 global 而非 editor：mac 惯例是「⌘F 在哪儿都能开查找」，
// 且 panel 打开后焦点在 panel 的输入框里（不在 contentDOM 内），editor 作用域会让「已打开时
// 再按 ⌘F 把焦点移回输入框」这条官方行为失效。panel 自己的关闭键（Escape / ⌃G）与输入框内的
// Enter / ⇧Enter 不进本表，理由同 M133 的面板段落：表内一个 token 只能有一条绑定，Escape 已被
// editor.widget-escape（带 when 条件）占用；那条绑定在焦点落于 panel 时不命中（作用域判定看
// 事件目标是否在 contentDOM 内），两处不构成同一物理键的第二条分发路径。
//
// M148 / M157：表新增一条全局绑定（⌘⇧O → toc.toggle），命令实现在装配层 main.ts，能力与大纲
// 浮层在 src/toc.ts。作用域取 global 而非 editor：浮层打开时焦点在浮层里（不在 contentDOM 内），
// 再按要能收起；空标题文档也要能走到提示。浮层自己的导航键（↑↓ / ⌃N⌃P / Enter / Esc）不进本表，
// 理由同 M133 / M139 的面板段落：表内一个 token 只能有一条绑定，↑↓ / ⌃N / ⌃P 已被
// editor.cursor-* 占用（⌃N = cursor-down、⌃P = cursor-up）、Esc 已被 editor.widget-escape 占用，
// 浮层就地消费时那两条绑定因作用域判定不命中。M157 新增的 ⌃N / ⌃P 因此只能由浮层就地消费——
// 写进本表会被 Keymap 构造期的重复绑定检查直接拒绝（`src/toc.ts` 的 onKeydown 里是同一份 move）。
//
// M149：表新增三个标签命令族——`tab.close`、`tab.next` / `tab.prev`、`tab.goto-1`…`tab.goto-9`
//（9 条绑定按序号展开成 9 个命令 id：命令层没有参数通道，而「⌘3 直达第 3 个标签」的语义必须
// 落在命令 id 上，配置重绑与键位面板才能如实显示它）。命令实现在装配层 main.ts，能力（会话与
// 切换）在 editor.ts。全部取 scope global：标签是窗口级对象，焦点在文件树 / 搜索框 / 大纲浮层里
// 时同样要能切（与 ⌘F、⌘⇧O 同一理由）。
//
// M163：表新增一条全局绑定（⌘O → vault.switcher），命令实现在装配层 main.ts，能力（列表浮层
// 与会话）在 src/vault-switcher.ts（change multi-vault-workspaces 的裁决点 13）。作用域取 global
// 而非 editor：浮层打开时焦点在浮层里（不在 contentDOM 内），再按要能收起；未装载 vault 时
// 命令无操作（那时没有列表入口）。浮层自己的导航键（↑↓ / Enter / Esc）不进本表，理由同 M148：
// 一个 token 只能有一条绑定，↑↓ 已归 editor.cursor-up / cursor-down、Esc 已归
// editor.widget-escape（带 when 条件），浮层就地消费时那两条因作用域判定不命中。
//
// M180：表新增两条**默认不绑键**的命令（`view.toggle-line-wrap` / `view.toggle-code-block-wrap`），
// 「无孤儿命令」不变量因此多了一条显式出口——`KEYLESS_COMMAND_IDS`（默认不绑键清单，见其声明处）。
// 同一 change 里判据泛化一处：轨道 D 的 widget 焦点键从 `TABLE_SCROLL_CLASS` 泛化为
// `BLOCK_SCROLL_CLASS`（表格与代码块的横滚容器共用同一个 class），命中条件同时收紧为
// 「容器自身持有这次按键的焦点」。
//
// M237：表新增一条**有默认绑定**的全局命令（⌘⇧T → `view.theme-cycle`，change
// live-theme-switch 的 D1/D2 裁决），键位占用按三条独立来源核实（表内 / muda 预置 accelerator /
// macOS 系统级，逐条写在 KEY_BINDINGS 那一条的 doc 与它上方的组注释里）。`KEYLESS_COMMAND_IDS`
// 不变——该命令默认有绑定，MUST NOT 登记进「默认不绑键」清单。
//
// M239：表新增两条**有默认绑定**的编辑器命令（`Tab` → `editor.list-indent`、`Shift-Tab` →
// `editor.list-outdent`，change list-tab-indent 的 D1a/D2c/D3a/D4a/D5a 裁决；D2c 的编号重排
// 在 2026-11-27 行模型下被切断，change renumber-list-on-indent-dec03 起以「保留组 start」的
// 新口径恢复）。键位占用已核
//（三条独立来源，逐条可复核）：① 表内无 `Tab` / `Shift-Tab` token——`Ctrl-Tab` /
// `Ctrl-Shift-Tab`（tab.next / tab.prev，M149）归一化后是不同 token，互不干扰；② 原生菜单
// accelerator 集合（tauri 的 `Menu::default()` 逐项来自 muda `items/predefined.rs`，清单见
// 文件头 M149 段）不含 Tab 系；③ macOS 系统级不占用裸 Tab。另核两处「表外会不会有人先接管」：
// CM 侧未装 `indentWithTab`、未装 `defaultKeymap`，本应用自己也没有别处 `keymap.of`
//（三者在 src/ 下全仓零命中——**这条只对「无缩进 / 换行键位」成立**，见下面的更正条）
// ——TAB 此前因此落到原生路径 = webview 焦点遍历（contentDOM 带 `tabindex="0"`，
// `editor.ts` 的 `EditorView.contentAttributes`）。**该焦点遍历被接管是 D1a 知情接受的代价**：
// 原生焦点遍历本就不是本应用的导航范式（ADR 0006 的 Emacs keybinding PKM 定位），而「列表编辑
// 中途焦点跳出编辑器」是缺陷不是能力。两处不受影响：`isTypingKey` 守卫只拦单字符打字键，
// `Tab` 是多字符键名；且 scope editor 的命令在 contentDOM 之外不命中——焦点在浮层 / 搜索框的
// 原生输入框里时，Tab 照旧走原生焦点遍历（本层不 consume、不 preventDefault）。
//
// **更正（M272，change enter-auto-indent 顺带校正）**：上面那句「CM 侧……任何 `keymap.of` 全仓
// 零命中」**字面为真、读成「编辑器里没有任何 CM keymap」就是假的**——`@codemirror/lang-markdown`
// 的 `markdown()` 默认 `addKeymap: true`，把一份 `markdownKeymap` 以 `Prec.high` 装进了编辑器
//（`Enter` → `insertNewlineContinueMarkup` 续写列表 / 引用标记、`Backspace` → 删除标记），
// 而 `editor.ts` 的 `markdownConfig` 没关它。M272 又在内核里加了**唯一一处**本应用自己的
// `keymap.of`（`Enter` → 先委派上游、未命中才 `insertNewlineAndIndent`，`Prec.highest`）；
// （裸 marker 行的 `Backspace` 曾在这一处先于上游接管，已由 change retire-bare-marker-editing-state 撤销。）
// 两处都**不在本表内**（`Enter` 与 `Backspace` 至今不是表内 token）：本表仍是唯一的**可重绑 /
// 可展示**键位面，`Enter` 因此不进 `[keys]`、不进键位面板——这是 D1a 知情接受的代价，
// 不是漏登记（理由见 `editor.ts` 的内核 keymap 注释与 change 的 design §1.3）。
//
// M242：表新增两条**有默认绑定**的全局标签命令（`⌘}` → `tab.next`、`⌘{` → `tab.prev`，change
// tab-cycle-keys 的 D1/D2/D3 裁决）。零新命令 id——与 M149 的 `tab.next` / `tab.prev` 逐字同语义，
// 只是给每条命令再接一条键（同命令两条绑定是表内既有形态：撤销有 `Ctrl-/` 与 `Ctrl-_`、字号放大
// 有 `Cmd-=` 与 `Cmd-+`）。语义边界一字不动：首 / 尾环绕、少于 2 个标签无操作（`cycleTab` 既有
// 行为，`src/tabs.ts`）。`⌘}` / `⌘{` 物理上是 `⇧⌘]` / `⇧⌘[`（US 布局上这两个字符必须按 Shift），
// 方向映射取 macOS 惯例（WebKit 快捷键文档的 Show next/previous tab = `⇧⌘}` / `⇧⌘{`）；
// 键位占用按三条独立来源核实（见下方「零冲突核对」段的 M242 追加条）。token 形态是本 change
// token 归一（change fix-tab-cycle-shift-symbols-nov27）：表内只写 Shift 后的字符 `Cmd-}`；
// WKWebView 实测给的是未 Shift 的字符 + shiftKey（`key="}"` vs `key="]"`），由 `SHIFTED_SYMBOLS`
// 归一到同一 token，两条绑定仍各只一条、不双写。
//
// 零冲突核对（注册前实测，三条独立来源，逐条可复核）：
//   - **表内**：本文件即真源，现表无 ⌘W / ⌘数字 / ⌃⇥ 系绑定（⌘W 系为空，⌘ 数字无，⌃Tab 无）。
//   - **原生菜单 accelerator**：tauri 2.11.5 的 `Menu::default()` 逐项来自 muda 0.19.3
//     `items/predefined.rs` 的 `accelerator()`——Copy ⌘C / Cut ⌘X / Paste ⌘V / Undo ⌘Z /
//     Redo ⇧⌘Z / SelectAll ⌘A / Minimize ⌘M / Fullscreen ⌃⌘F / Hide ⌘H / HideOthers ⌥⌘H /
//     **CloseWindow ⌘W** / Quit ⌘Q。⌘ 数字与 ⌃⇥ 不在其中；**⌘W 在**——所以 M149 在
//     `src-tauri/src/lib.rs` 里按 M131 的先例（同样是「预置项自带 key equivalent，菜单键等价
//     在 NSApplication 分发阶段就被截获，webview 的 keydown 收不到」）把两个预置 Close 换成
//     不带加速键的自定义项，把 ⌘W 让回 webview。该文件的反向指针见那边的函数注释。
//   - **系统级**：macOS 的窗口循环键是 ⌘`（不是 ⌃⇥）；AppKit 不预置 ⌃⇥ / ⌃⇧⇥。
// ⌘W 的语义从「关窗」改为「关当前标签」是 mission 裁决（tower 2026-09-17）：单窗口应用里
// 「关窗≈关应用」，而关标签是更高频动作；退出仍走 ⌘Q（有 dirty 守卫）与红灯按钮。
//
// M242 追加核对（同三条来源，逐键留痕，`⌘}` → tab.next / `⌘{` → tab.prev）：
//   - **表内**：本文件即真源，现表无 `⌘}` / `⌘{` token（实测 grep 零命中）；`⌃⇥` / `⌃⇧⇥` 归一化后
//     是不同 token，两对键互不干扰。
//   - **原生菜单 accelerator**：`⇧⌘]` / `⇧⌘[` 不在上面的 muda predefined 清单里，也没有被任何
//     自建菜单项占用（自建项里唯一带 accelerator 的是 `CmdOrCtrl+Q`，`src-tauri/src/lib.rs`）。
//     菜单键等价只截获带 accelerator 的项（M149 对 ⌘W 的实证），所以这两个键会到达 webview 的 keydown。
//   - **系统级**：macOS 不给系统菜单预置 `⇧⌘]` / `⇧⌘[`（窗口循环键是 ⌘`；AppKit 的
//     「Show next/previous tab」预置是 ⌃⇥ 系）。Safari / Firefox 自身把这对键用作标签循环
//     （WebKit 官方快捷键文档），本 change 正是把这个惯例接进应用内，不构成对系统键的抢占。
//
// M319（change pane-system-split-view 分组 6.1）：表新增三条**有默认绑定**的全局容器命令
//（`⌥S` → `pane.split`、`⌥O` → `pane.other`、`⌥W` → `pane.close`，**Alex 节点 1 落槌**的键位；
// tasks.md 起草倾向的 ⌥S/⌥W/⌥O 顺序与落槌不同，以落槌为准）。三条命令本身 M316 已进
// `NON_TAB_GLOBAL_COMMAND_IDS`（作用域由此派生为 global），本 mission 只把命令实现从
// `KEYLESS_COMMAND_IDS` 移到默认绑定表。⌥ 系单段取 Emacs 的 Alt 前缀惯例（表内既有
// Alt-KeyV / Alt-KeyD / Alt-KeyB / Alt-KeyF / Alt-KeyG 一族）。逐条来由住在绑定的 doc
//（D365–D367，表即文档），本段只记与文件头其余段落同级的共性。
//
// M319 追加核对（同三条来源，逐键留痕，`⌥S` / `⌥O` / `⌥W`）：
//   - **表内**：本文件即真源，现表 ⌥ 系占用是 Alt-KeyV（翻屏上）/ Alt-KeyD / Alt-KeyF /
//     Alt-KeyB（删词 / 扩选族）/ Alt-KeyG（跳行）/ Alt-Backspace（后删词）——⌥S / ⌥O / ⌥W
//     均零占用（三者各归一到新 token，与上列互不相同）。
//   - **原生菜单 accelerator**：tauri 2.11.5 的 `Menu::default()` 逐项来自 muda 0.19.3
//     `items/predefined.rs` 的 `accelerator()`（清单见上面 M149 段），其中**唯一的 ⌥ 系预置是
//     HideOthers = ⌥⌘H**；本应用自建项里唯一带 accelerator 的是 `CmdOrCtrl+Q`
//     （`src-tauri/src/lib.rs`）。菜单键等价只截获带 accelerator 的项（M149 对 ⌘W 的实证），
//     三条裸 ⌥ 键因此会到达 webview 的 keydown。
//   - **系统级**：macOS 不给系统菜单预置裸 ⌥ 字母（Option 系预置都是 ⌥⌘ 组合，如 ⌥⌘Esc /
//     ⌥⌘D / ⌥⌘H）。真正会「抢」裸 ⌥ 字母的是文本输入系统的特殊字符层（US 布局上
//     ⌥S → ß / ⌥O → ø / ⌥W → ∑），它在本分发器的**下游**：命中绑定时 preventDefault 即挡住
//     （同族先例 Alt-KeyV 的 `√` 已在真机跑过；含 Alt 的组合按物理键 `code` 判定，见 M277 /
//     M195 段的 token 形态说明）。三条均为单段、无空白 ⇒ 可经 `[keys]` 重绑 / 解绑。
//
// M627（交互缺陷批次，Alex 2026-10-23 的三条报告）：本表两处语义调整 + 两条新绑定。
//   1. **字号步进（⌘= / ⌘+ / ⌘− / ⌘0）不改绑定**，改的是命令的作用面：三条 `view.text-scale-*`
//      由「焦点在哪个 pane 就缩哪个」改为「一套字号，两个内容面同时变」（裁决原话「编辑器和
//      harness 一起变」）。实现在装配层 src/main.ts 的 scaleTextEverywhere——编辑器步进得到
//      缩放比后交给 harness 面板，本表只留既有的 global 绑定。token 形态教训见下方 M195 段
//      （`Cmd--` 不得写 `Cmd-Minus`）。
//   2. **⌘A 的作用域由 `editor` 改判 `text`**（`editor.select-all` 进 COMPOSER_TEXT_COMMAND_IDS）：
//      composer 需要经统一键位表显式选择完整问题文本；而 ⌘A 此前根本到
//      不了本层——Edit 菜单的预置 SelectAll 自带 ⌘A 加速键，菜单键等价在 NSApplication 分发
//      阶段就被截获（M131 的 ⌘Z / M149 的 ⌘W 同一机制）。修法与那两处同形：src-tauri/src/lib.rs
//      的 swap_select_all_item 把预置项换成不带加速键的自定义项、点击经 app:menu_command 回
//      前端同一命令。⌘A 因此第一次真正经本表分发：编辑器 → CM 全选、composer → composer 全选。
//   3. **新增 ⌘⇧, → tab.prev / ⌘⇧. → tab.next**（Alex「三键组合无法切换 TAB」；方向假设由
//      tower 拟定、未经 Alex 确认）。token 形态：Shift 隐含在字符里，事件 key 是 `<` / `>`，
//      表内写 `Cmd-<` / `Cmd->`（未 Shift 字符 + shiftKey 的形态由 `SHIFTED_SYMBOLS` 归一，不双写）。
//      零冲突核对三条独立来源见
//      两条绑定的注释。零新命令 id——与 tab.next / tab.prev 逐字同语义（同命令多条绑定的
//      既有形态）。
//
// M631（change add-sidebar-resize-hide-and-root-create，Alex 2026-10-23 原话「左栏：可以通过
// 拖拽调整宽度；可以隐藏，需要有快捷键」+ 同日澄清「⌘B 来回一键」）：表新增一条**有默认绑定**
// 的全局命令（`⌘B` → `view.toggle-sidebar`）。一个键同时承担隐藏与恢复（一次按下 = 切换），
// MUST NOT 拆成「显示」「隐藏」两条命令。取 `view.` 前缀而不是 `editor.`：它改的是**应用运行期**
// 的骨架显示口径（与折行 / 字号 / 主题 / 语言同族），作用域由 `NON_TAB_GLOBAL_COMMAND_IDS`
// 派生为 global——焦点在编辑器、文件树、搜索框或 harness composer 内时都要能按。它有默认绑定，
// 因此 MUST NOT 登记进 `KEYLESS_COMMAND_IDS`。三条独立来源的键位占用核对写在绑定条目 D548 的
// 正文里（表即文档，本段不另抄一份）。
//
// change fix-text-input-select-all-nov26（Alex 2026-11-26「Quick Open 等输入框同类问题反复出现，
// 这不是个案而是模式」）：**⌘A 的落面补齐为「当前聚焦的任意可编辑文本宿主」**。M627 把 ⌘A 交回
// 本表时只声明了 `text` 面的两处 CM 面（编辑器 / composer），浮层里的原生输入框不在其中——三处
// 浮层各自就地 `input.select()`（quick-open / toc / vault），文件树的内联重命名没写，于是 ⌘A
// 静默落空（M627 起 Edit 菜单的预置 Select All 已让出加速键，原生路径也不再兜底）。本 change
// 不再逐个输入面补分支：`editor.select-all` 仍归 `text` 面（作用域与绑定表逐字不变，键位面板
// 因此无像素漂移），另由 `coversNativeInputHosts` 派生一条**附加面**——原生 `input` / `textarea` /
// contenteditable 也是它的落面；装配层的一处 `selectAllAt` 按事件目标（菜单路径按焦点）分派到
// 输入框全选 / composer 全选 / 编辑器全选 / 全屏遮罩全选。三处浮层的就地分支与它们的键位旁路一并
// 删除，`Cmd-A` 重新只剩本表一条来源（静态对账见 tests/unit/text-input-faces.test.ts）。
//
// 平台口径（M131 评审 r1 F1 如实记录）：迁移后**表内绑定一律全平台无条件生效**，不再有
// 平台门。两处与迁移前不同，均只在非 macOS 平台可观测：
//   - ⌃N/P/F/B/E 迁移前是 CM keymap 的 `{ mac: "Ctrl-n" }`（只绑 mac），现在非 mac 平台
//     同样接管（⌃N 在部分桌面环境是系统级「新建」惯例，接管它是个潜在的坑）。
//   - 轨道 A 的 `Mod-Enter` 迁为 `Cmd-Enter`：非 mac 平台原本匹配 Ctrl-Enter，该变体不再存在。
// 当前运行目标只有 macOS（Tauri 桌面；CI 的 rust/perf/visual 门禁均为 macos-*，原生菜单
// 全部 cfg(macos)），因此该口径变化无实害。将来若跨平台，需重新引入平台门（给 ⌃ 系绑定
// 加平台维度，或把 ⌃N 一类让回系统惯例）。

// M447（change composer-emacs-nav）：表新增第三个作用域 `text`（**文本面** = 编辑器内容区
// 或 harness composer 输入区）。composer 里的 Emacs 文本导航整族（⌃F/⌃B/⌃A/⌃E/⌃N/⌃P/⌃D/⌃H/
// ⌥D/⌥⌫/⌃K/⌃Y/⌃T/扩选六键/⌥F/⌥B）此前全走 macOS 文本系统的原生 caret 路径——不受本表约束、
// 不进 [keys]、不进键位面板、无机器判据。本 change 把这一族的作用域由 `editor` 改判 `text`：
// 同一物理键在编辑器与 composer 两处**共用同一条绑定**（「一个 token 一条绑定」一字不改），
// 实现在装配层（src/main.ts）的一处包装里按事件目标分派——编辑器面走 editor.ts 的既有实现，
// composer 面走面板句柄的 CM 命令适配入口。作用域派生的**单一来源**是
// `scopeOfCommand`（表内 scope 字段、applyKeyOverrides、装配期 / 单测对账三处共用）。
// 族外 editor 命令（⌥G / widget 族 / Tab 缩进等）作用域不变，在 composer 内照旧不命中。
// 已知边界（设计明账）：含 Alt 的组合忽略 Shift ⇒ ⌥F/⌥B 无法再绑词移动，故接管后两侧都没有
// 词移动键位（⌥F 在 composer 里从「原生词移动」变为「按词扩选」，与表内语义一致）。

// M474：表新增一条**有默认绑定**的编辑器命令（`⌃⌥S` → `editor.focus-block-scroll`，
// backlog「块级横滚容器失去焦点入口」的候选①，tower 2026-10-12 裁决）。它把 M239 那次
// 「Tab 归列表缩进 ⇒ 容器再无入口」切断的能力接回来一端：焦点送进 caret 所在块的横滚容器，
// 容器持焦后 M132 收编的五条键（←/→/Home/End/Escape）与 `widgetCommands` 的实现一字不动地复活。
// 键位取 **⌃⌥S**（S = Scroll）：⌃ 系的 ⌃⌥ 单段是表内既有形态（`Ctrl-Alt-Minus` = 重做），
// 且 ⌃⌥S 的 token 与三条冲突来源均无交集（逐条核对写在条目 D461 的正文里：表内 / 原生菜单
// accelerator / macOS 系统级）。token 形态含 Alt ⇒ MUST 写物理键名 `Ctrl-Alt-KeyS`
//（`Alt-s` 一类字符形态永远不命中，同 M195 / M277 / M319 的坑）。命令不带 `when`：语义不随
// 焦点变（`when` 只在「同一物理键在不同焦点下语义不同」时才有意义）——文本编辑里 ⌃⌥S 无原生
// 含义，用不着守卫；这也是它不进 `WIDGET_COMMAND_IDS` 的原因（那一组每条都要求带 when，
// 判据见 tests/unit/keys.test.ts 的对账）。

// 键位来由的文本住在文案表（M282，change ui-language-i18n 的 D8 裁决）——本文件只留
// 「绑定 → 文案表键」的引用，因此是纯类型导入（类型剥离后不留任何运行期依赖）。
import type { CopyKey } from "./copy-data";
import { escapeRouter } from "./escape-router";
import { isImeKeydown } from "./ime-keys";

/**
 * 绑定作用域（M447 起三值）：
 *  - `global`：任意焦点生效；
 *  - `editor`：事件目标落在编辑器内容区（CM contentDOM）内才生效（含其中的 widget）；
 *  - `text`  ：**文本面**——事件目标落在编辑器内容区内**或** harness 面板的 composer 输入区内
 *    才生效。两条文本面共用同一条绑定（一个 token 一条绑定不变），实现在面内分派
 *（change composer-emacs-nav design §3）。
 */
export type KeyScope = "global" | "editor" | "text";

/** 编辑器内核侧命令 id（实现落在 editor.ts 的 commands 记录）。 */
const EDITOR_CORE_COMMAND_IDS = [
  "editor.cursor-up",
  "editor.cursor-down",
  "editor.cursor-forward",
  "editor.cursor-backward",
  "editor.line-start",
  "editor.line-end",
  "editor.select-all",
  "editor.undo",
  "editor.redo",
  // M132：Emacs 编辑键（档 1/2）
  "editor.delete-char-forward",
  "editor.delete-char-backward",
  "editor.transpose-chars",
  "editor.delete-word-forward",
  "editor.delete-word-backward",
  "editor.kill-line",
  "editor.yank",
  "editor.keyboard-quit",
  "editor.scroll-page-down",
  "editor.scroll-page-up",
  "editor.recenter",
  // M281：按行号跳转（change goto-line-command 的 D1 裁决）。归内核组 = 作用域为 editor：
  // 命令改的是编辑器文档的光标位置与滚动，与 ⌃N / ⌥V 一族同边界（焦点在文件树 / 浮层里时
  // 先点回正文）。默认键位 `Alt-KeyG` 有绑定，MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "editor.goto-line",
  // M132：shift-extend 扩选（v0 不做 mark mode）
  "editor.extend-char-forward",
  "editor.extend-char-backward",
  "editor.extend-line-down",
  "editor.extend-line-up",
  "editor.extend-line-start",
  "editor.extend-line-end",
  "editor.extend-word-forward",
  "editor.extend-word-backward",
  // change propose-table-selection-shape-dec09：⇧ 方向键在 grid 表格行里的扩选（落点与 ⌃⇧F/B/N/P 同一份实现）。
  // 作用域派生为 editor、MUST NOT 进 COMPOSER_TEXT_COMMAND_IDS：命中条件读的是编辑器的 head、不看事件目标，
  // 派生成 text 会让焦点在 composer 时的 ⇧→ 被编辑器劫持（delta「shift-extend 扩选」）。
  "editor.table-extend-forward",
  "editor.table-extend-backward",
  "editor.table-extend-down",
  "editor.table-extend-up",
  // M239：列表行缩进 / 凸排（change list-tab-indent；行模型见 change
  // rework-list-tab-line-model-nov27）。归内核组是因为实现在 editor.ts 的 commands 记录里
  //（判归属 + 产 changes 的纯函数在 src/list-indent.ts）；作用域随组派生为 editor——「选区
  // 触及的行在不在列表项内」这个前提由命令自己按语法树判（键位层没有条件分支，表内也没有
  // 第二条 Tab 系绑定可用）。
  "editor.list-indent",
  "editor.list-outdent",
  // M277：块级复制（change block-copy-affordance，裁决点 5 取推荐项「给键盘入口」）。
  // 归 editor 组 = 作用域为 editor：复制没有「焦点在遮罩里」的第二种状态（与
  // `table.toggle-fullscreen` 取 global 的理由不同），且命中判据（caret 落在渲染为 grid 的表内
  // 或代码块内）本身要求编辑器持焦。**默认不绑键**，登记进 KEYLESS_COMMAND_IDS——鼠标路径由
  // 块上的 hover 复制钮承担（双入口，实现在 src/preview/block-trigger.ts，实现在 main.ts）。
  // 命中条件见 KeymapContext.commandGate 的说明（条件需要编辑器状态，绑定层表达不了）。
  "block.copy",
  // M474：把焦点交给 caret 所在块的**块级横滚容器**（backlog「块级横滚容器失去焦点入口」
  // （M239 登记）的候选①，tower 2026-10-12 裁决）。归 editor 组的理由同 `block.copy`：
  // 命令读 caret 判「是哪一块」，前提正是编辑器持焦；命中后焦点离开编辑器（进入容器）是
  // 这条命令的**目的**，不是副作用。默认键位 ⌃⌥S 有绑定，MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  // 与 WIDGET_COMMAND_IDS 的分界：那一组是「容器持焦后**用**容器」的键（故每条都带 when），
  // 本条是「**进**容器」的入口，语义不随焦点变，因此不带 when、也不进那一组。
  "editor.focus-block-scroll",
] as const;

/** 轨道 D 的 widget 焦点作用域命令（M132 收编进统一表；实现在 livePreview.ts）。
 *  归在 editor 组：作用域同为 editor（事件目标落在 contentDOM 内的 widget 里），由
 *  editor.ts 的 commands 记录统一装配——分组只表达「谁提供实现」，不改变作用域语义。 */
export const WIDGET_COMMAND_IDS = [
  "editor.widget-scroll-left",
  "editor.widget-scroll-right",
  "editor.widget-scroll-home",
  "editor.widget-scroll-end",
  "editor.widget-escape",
] as const;

export type WidgetCommandId = (typeof WIDGET_COMMAND_IDS)[number];

/** 编辑器侧全部命令 id（内核 + widget）。 */
export const EDITOR_COMMAND_IDS = [...EDITOR_CORE_COMMAND_IDS, ...WIDGET_COMMAND_IDS] as const;

/**
 * `text` 面（文本面）命令组（M447，change composer-emacs-nav design §3.1；M627 增全选）：
 * 编辑器内容区与 harness composer **两处可编辑文本面**都成立的文本编辑命令——Emacs 文本
 * 导航整族（移动 / 删除 / kill-yank / 转置 / 扩选）加全选（M627：⌘A 在 composer 内必须选中
 * 完整问题文本，区外附件不参与选区）。这批命令的绑定作用域
 * 由 `scopeOfCommand` 派生为 `text`：同一物理键在编辑器与 composer 两处共用**同一条**绑定，
 * 实现在装配层的一处包装里按事件目标分派到编辑器侧或 composer 侧（MUST NOT 为 composer
 * 另立同 token 绑定）。
 *
 * 清单与 design §4 的键表一一对应（keys 层单测逐条对账，缺一条即红）；M627 的全选是族外
 * 追加，同样进对账。
 */
export const COMPOSER_TEXT_COMMAND_IDS = [
  // M627：全选也归文本面——⌘A 在编辑器与 composer 两处都必须成立（composer 只选
  // 0 → doc.length 的问题文本；Edit 菜单的预置 SelectAll 已按 M131/M149
  // 先例在 src-tauri/src/lib.rs 让出加速键，⌘A 因此回到本表）。它不是 Emacs 导航族成员，
  // 但满足文本面命令的判据「在编辑器与 composer 内同样成立的文本编辑命令」。
  // change fix-text-input-select-all-nov26：它仍是 `text` 面的成员（作用域不变），同时是
  // 下面 `NATIVE_INPUT_HOST_COMMAND_IDS` 的唯一成员——**附加面**，不是第四个作用域。
  "editor.select-all",
  "editor.cursor-forward",
  "editor.cursor-backward",
  "editor.line-start",
  "editor.line-end",
  "editor.cursor-down",
  "editor.cursor-up",
  "editor.delete-char-forward",
  "editor.delete-char-backward",
  "editor.delete-word-forward",
  "editor.delete-word-backward",
  "editor.kill-line",
  "editor.yank",
  "editor.transpose-chars",
  "editor.extend-char-forward",
  "editor.extend-char-backward",
  "editor.extend-line-down",
  "editor.extend-line-up",
  "editor.extend-line-start",
  "editor.extend-line-end",
  "editor.extend-word-forward",
  "editor.extend-word-backward",
] as const;

/**
 * 在 `text` 面的两处 CM 面之外**额外覆盖原生输入宿主**（支持整值选中的文本类 `input` /
 * `textarea` / contenteditable，类型边界见 `SELECTABLE_INPUT_TYPES`）的命令组（change
 * fix-text-input-select-all-nov26）。
 *
 * 为什么单列一个小清单而不扩 `text` 面：`text` 面的判据是「在 composer 内同样成立的文本编辑
 * 命令」，整族若一起覆盖原生输入框，⌃F / ⌃A / ⌃K 等会把输入框里的原生编辑语义抢走（那些命令
 * 的实现作用于编辑器文档，不作用于输入框）。全选是**平台级动作**：它的语义就是「选中当前聚焦
 * 的那个输入面的全部内容」，与输入面是不是 CM 无关——因此只有它需要这条附加面。
 *
 * 派生方式：`coversNativeInputHosts` 是唯一判据，绑定表与键位面板都不手写这个标记；单测双向
 * 对账（清单 ↔ 绑定表 ↔ 分发行为，见 tests/unit/keys.test.ts 与 text-input-faces.test.ts）。
 */
export const NATIVE_INPUT_HOST_COMMAND_IDS = ["editor.select-all"] as const;

/** 该命令是否在原生输入宿主内也命中（`text` 面之外的附加面；判据的单一来源）。 */
export function coversNativeInputHosts(command: CommandId): boolean {
  return (NATIVE_INPUT_HOST_COMMAND_IDS as readonly string[]).includes(command);
}

/** ⌘1–9 直达第 1–9 个标签的命令 id（M149）。命令层没有参数通道，序号只能落在 id 上——
 *  这样 `[keys]` 配置重绑与键位面板都能如实显示「⌘3 → tab.goto-3」，也不会出现
 *  「一个 id 同时表示多个语义」的隐式约定。声明在 GLOBAL_COMMAND_IDS 之前：后者用
 *  展开运算符引用它，倒序会在模块求值时踩 const 的暂时性死区。 */
export const TAB_GOTO_IDS = [
  "tab.goto-1",
  "tab.goto-2",
  "tab.goto-3",
  "tab.goto-4",
  "tab.goto-5",
  "tab.goto-6",
  "tab.goto-7",
  "tab.goto-8",
  "tab.goto-9",
] as const;

/** 标签命令 id（M149）：关闭 / 循环切换 / 序号直达。单独导出是因为键位面板把它们单列
 *  一组——「全局」组的成员必须排除它们，否则同一命令会被两个分组各渲染一行
 *（面板行数因此翻倍，「每条命令一行」的口径被破坏，m133 的既有场景正是按行数断言的）。 */
export const TAB_COMMAND_IDS = [
  "tab.close",
  "tab.toggle-pin",
  "tab.next",
  "tab.prev",
  ...TAB_GOTO_IDS,
] as const;

/** 非标签的全局命令 id（键位面板「全局」组的成员；实现落在装配层 main.ts）。 */
export const NON_TAB_GLOBAL_COMMAND_IDS = [
  "document.save",
  // 保存全部（change add-acceptance-installed-app-pause）：把「保存 → 标签会话 flush →
  // 阅读位置 flush → 后端 dirty 镜像同步」做成一条有终态的屏障，供原生 File → Save All
  // 与验收通道调用。**默认不绑键**（登记进 KEYLESS_COMMAND_IDS）——菜单是它的鼠标入口，
  // 键盘入口由用户在 [keys] 里自绑；⌘S 仍只保存前台文档。
  "document.save-all",
  // change add-external-change-marks-jan01：外部改动标记的上一处 / 下一处 / 看过了。作用域 global（焦点在改动条
  // 按钮或文件树时也要能按），**默认不绑键**（节点 1 P2），登记进 KEYLESS_COMMAND_IDS。
  "document.change-prev",
  "document.change-next",
  "document.changes-seen",
  // M144：`wikilink.follow` → `link.follow`——命令现在跟随光标/点击处的**链接**，
  // 外链交给系统浏览器、wikilink 走既有跳转链路。名字不再只覆盖 wikilink。
  "link.follow",
  // change align-link-activation-dec11：⌥⏎ 对光标处的 ↗︎ 类链接（外链 / vault 内资产）弹出链接菜单
  // （ADR 0010 裁决点 1）。global 作用域、命中才消费——命中条件需要编辑器状态，落在 main.ts 的
  // commandGate（同 table.toggle-fullscreen）；只读面（harness）的焦点所在由元素自己的 keydown 处理。
  "link.actions",
  // change unify-document-navigation-dec06：当前标签的文档访问历史。取 `nav.` 前缀
  // （不需要编辑器内核状态，操作对象是当前标签的文档访问栈），作用域由本清单派生为 global
  // ——文件树 / 浮层 / harness composer 持焦时也要能按。两条都有默认绑定，MUST NOT 登记进
  // KEYLESS_COMMAND_IDS。
  "nav.back",
  "nav.forward",
  "app.describe-bindings",
  // M139：⌘F 打开文件内搜索（能力与 panel 在 src/search.ts，装配在 main.ts）
  "app.search-open",
  // change add-in-file-replace-dec19：⌥⌘F 打开同一个搜索面板并把焦点与选区交给替换输入框
  // （能力与 panel 在 src/search.ts，装配在 main.ts）。作用域 global 同 app.search-open：
  // 焦点在文件树或已打开搜索面板里时也要能唤起；有默认绑定，MUST NOT 进 KEYLESS_COMMAND_IDS。
  "app.search-replace-open",
  // M655：按路径快速打开文件（change quick-open-file-oct23 的 D1 裁决；能力与浮层在
  // src/quick-open.ts，装配在 main.ts）。作用域为 global 是理由决定的：输入面打开时焦点在
  // 浮层输入框里（不在 contentDOM 内），`editor` 作用域会让「再按一次 ⌘P 收起」失效
  //（`toc.toggle` 同款判词）。它**有**默认绑定（⌘P，冲突核实与 token 形态见表条目 D583），
  // 因此 MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "app.quick-open",
  // M148：⌘⇧O 展开/收起轻量大纲浮层（能力与浮层在 src/toc.ts，装配在 main.ts）
  "toc.toggle",
  // M163：⌘O 打开 vault 切换器（能力、浮层与会话在 src/vault-switcher.ts，装配在 main.ts）
  "vault.switcher",
  // M240：表格放大全屏查看（change table-fullscreen-view，节点 1 裁决 D1–D4）。前缀取
  // `table.`：它作用的对象是**一张表**，不属于 `editor.*`（编辑器内核）/ `view.*`（应用运行期
  // 显示口径）任何一族，前缀与作用域因此不互相打脸——作用域为 global 是理由决定的：遮罩打开时
  // 焦点在遮罩里（不在 contentDOM 内），`editor` 作用域会让「再执行一次同一命令关闭」失效
  //（`toc.toggle` 同款理由）。它**默认不绑键**（D3 裁决：本版没有证据表明它是高频动作），
  // 登记进 KEYLESS_COMMAND_IDS；鼠标路径由表格 hover 触发钮承担（D3 的双入口，
  // 实现在 src/preview/table-trigger.ts，遮罩本体在 src/table-fullscreen.ts）。
  // 命中条件见 KeymapContext.commandGate 的说明（条件需要编辑器状态，绑定层表达不了）。
  "table.toggle-fullscreen",
  // 表格全屏的折行态切换（change propose-table-fullscreen-wrap-dec11）：折行钮的键盘入口。与
  // `table.toggle-fullscreen` 同族同理由——作用对象是遮罩里那张表，作用域取 global（遮罩持焦时焦点
  // 不在 contentDOM 内，`editor` 作用域不会命中）。**默认不绑键**（折行是低频的阅读辅助，用户按需经
  // [keys] 绑），登记进 KEYLESS_COMMAND_IDS。命中条件（遮罩已打开且折行钮存在）见 KeymapContext.commandGate。
  "table.toggle-fullscreen-wrap",
  // M277：代码块放大全屏查看（change code-block-fullscreen）。前缀取 `code-block.`：它作用的
  // 对象是**一块代码块**，与 `table.toggle-fullscreen` 同族（都不是 `editor.*` / `view.*` 的
  // 成员，前缀与作用域因此不互相打脸）。作用域为 global 是理由决定的：遮罩打开时焦点在遮罩里
  // （不在 contentDOM 内），`editor` 作用域会让「再执行一次同一命令关闭」失效（同
  // `table.toggle-fullscreen` / `toc.toggle`）。**默认不绑键**，登记进 KEYLESS_COMMAND_IDS；
  // 鼠标路径由代码块 hover 触发钮承担（实现在 src/preview/block-trigger.ts，遮罩本体在
  // src/code-block-fullscreen.ts）。命中条件见 KeymapContext.commandGate。
  "code-block.toggle-fullscreen",
  // M180：折行开关（能力与状态在 editor.ts，装配在 main.ts）。取 `view.` 前缀而不是
  // `editor.`：本仓的既有约定是 `editor.` 前缀 = 编辑器作用域命令，而这两条作用于**应用
  // 运行期的显示口径**（与 tab.*、toc.toggle 同族），作用域由清单派生为 global——
  // 前缀与作用域 MUST NOT 互相打脸（D3 裁决）。两条都默认不绑键，见 KEYLESS_COMMAND_IDS。
  "view.toggle-line-wrap",
  "view.toggle-code-block-wrap",
  // M195：编辑器内容字号步进（change typography-and-zoom）。取 `view.` 前缀而不是 `editor.`：
  // 三条命令改的是**应用运行期**的排版口径（与 M180 的折行同族），作用域必须为 global——
  // 焦点在左栏 / 搜索框 / 浮层里时同样要能改字号（见 keymap-commands 的 delta）。名字里的
  // `text-scale` 取自 Emacs 的 `text-scale-adjust`：它改的是**文字**大小，不是整体界面缩放；
  // 本版也不启用 Tauri 的 webview 缩放热键（那会在本表之外再注册一条 keydown 通路）。
  "view.text-scale-up",
  "view.text-scale-down",
  "view.text-scale-reset",
  // M237：主题循环切换（change live-theme-switch，节点 1 裁决 D1/D2）。取 `view.` 前缀而不是
  // `editor.`：它改的是**应用运行期**的显示口径（三主题的 token 取值，与 M180 的折行、M195 的
  // 字号同族），作用域由本清单派生为 global——焦点在左栏 / 搜索框 / 键位面板 / 浮层里时同样要
  // 能切。它**有**默认绑定（⌘⇧T），因此 MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "view.theme-cycle",
  // M282：界面语言循环切换（change ui-language-i18n，节点 1 裁决 D1/D3）。取 `view.` 前缀而不是
  // `editor.`：它改的是**应用运行期**的显示口径（与 M180 的折行、M195 的字号、M237 的主题同族），
  // 作用域由本清单派生为 global——焦点在左栏 / 搜索框 / 键位面板 / 浮层里时同样要能切。
  // 它**有**默认绑定（⌘⇧L），因此 MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "view.language-cycle",
  // change global-line-numbers-toggle-nov23：行号 gutter 的全局开关（md 与只读 code 共用
  // 同一个开关，能力与施加点在 main.ts 的 applyLineNumbers / toggleLineNumbers）。取 `view.`
  // 前缀而不是 `editor.`：它改的是**应用运行期**的显示口径（与折行 / 字号 / 主题 / 语言同族），
  // 作用域由本清单派生为 global——焦点在左栏 / 搜索框 / 浮层 / harness composer 内时同样要能切。
  // change add-harness-new-session-key-jan01（Alex 2027-01-01）起**默认不绑键**：原来的 ⌘⇧N 让给
  // `harness.new-session`；鼠标入口是 modeline 行号钮，键盘入口由用户经 [keys] 自绑——登记在
  // KEYLESS_COMMAND_IDS。
  "view.toggle-line-numbers",
  // M631：左栏收起 / 展开（change add-sidebar-resize-hide-and-root-create，Alex 2026-10-23）。
  // 取 `view.` 前缀而不是 `editor.`：它改的是**应用运行期**的骨架显示口径（与折行 / 字号 /
  // 主题 / 语言同族），作用域由本清单派生为 global——焦点在编辑器、文件树、搜索框或 harness
  // composer 内时都要能按。它**有**默认绑定（⌘B，冲突核实三条独立来源见表条目 D548），
  // 因此 MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "view.toggle-sidebar",
  // change add-model-automation-settings-oct24 tasks §5.1：设置面板（能力与面板在
  // src/settings-panel.ts，装配在 main.ts）。取 `app.` 前缀（与 app.describe-bindings /
  // app.search-open / app.quick-open 同族：作用于应用级入口，不是编辑器内核）。
  // 作用域 global：焦点在编辑器 / 文件树 / 浮层 / composer 里都要能开，且面板打开时
  // 「再按一次 ⌘, 关闭」必须命中（面板持焦时焦点不在 contentDOM 内）。默认绑定 ⌘,（macOS
  // 的设置约定键）；菜单项「设置…」不带 accelerator——菜单若占该键，[keys] 重绑之后原键仍会
  // 经菜单分发，等于重绑失效（spec「设置面板入口」）。
  "app.settings-open",
  // M303：harness 对话面板唤起 / 收起（change add-harness-probe；HP1 语义改「旁侧 pane
  // 打开/收起 harness」，change move-harness-to-pane-chat-frame）。前缀取 `harness.`：它作用的
  // 对象是**那块面板**，不属于 `editor.*`（编辑器内核）/ `view.*`（应用运行期显示口径）任何一族
  // ——前缀与作用域因此不互相打脸（M240 同款判词）。作用域为 global 是理由决定的：面板打开时
  // 焦点在面板的输入框里（不在 contentDOM 内），`editor` 作用域会让「再执行一次同一命令收起」
  // 失效（同 `toc.toggle` / `table.toggle-fullscreen`）。它**有**默认绑定（⌘⇧A，冲突核实
  // 三条独立来源写在表条目 D345 里），因此 MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "harness.toggle",
  // harness 会话浮层的键盘入口（change add-harness-session-picker-key-dec15）：作用对象是 harness
  // 面板的会话段，前缀同 `harness.toggle`；global 理由同上（composer 持焦时也要能按）。有默认绑定
  // ⌘⇧H（冲突核实写在表条目 D1306 里），MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "harness.sessions",
  // 新建 harness 会话的键盘入口（change add-harness-new-session-key-jan01，Alex 2027-01-01）：作用对象是
  // harness 面板的会话，前缀同 `harness.toggle`；global 理由同上（composer 持焦时也要能按）。有默认
  // 绑定 ⌘⇧N（冲突核实写在表条目 D1600 里），MUST NOT 登记进 KEYLESS_COMMAND_IDS。
  "harness.new-session",
  // M316：双栏（pane-system-split-view 分组 3）。前缀取 `pane.`：三条命令作用的对象是
  // **分栏容器**（pane-layout 账本），不属于 `editor.*` / `view.*` 任何一族——前缀与作用域
  // 因此不互相打脸（M240 同款判词）。作用域为 global 是理由决定的：焦点在左栏 / 浮层里时
  // 同样要能切 pane（同 `view.text-scale-*`）。M316 先登记进 KEYLESS_COMMAND_IDS（本 mission
  // 只做命令进表与路由，避与键位治理双线并行）；**M319 的键位指配已落**（⌥S / ⌥O / ⌥W，
  // Alex 节点 1 落槌，见 KEY_BINDINGS 与文件头 M319 段），三条因此从默认不绑键清单移出。
  "pane.split",
  "pane.other",
  "pane.close",
] as const;

/** 全局命令 id（实现落在装配层 main.ts）：非标签部分 + 标签部分。 */
export const GLOBAL_COMMAND_IDS = [
  ...NON_TAB_GLOBAL_COMMAND_IDS,
  // M149：标签（能力与切换在 editor.ts 的会话 API，装配在 main.ts）
  ...TAB_COMMAND_IDS,
] as const;

/** 全部命令 id：类型与运行期清单同源，测试据此断言无孤儿命令、无越界绑定。 */
export const COMMAND_IDS = [...EDITOR_COMMAND_IDS, ...GLOBAL_COMMAND_IDS] as const;

/**
 * 作用域派生的**单一来源**（M447，change composer-emacs-nav design §3.1）：`text` 面命令组 →
 * `"text"`；其余编辑器侧命令 → `"editor"`；其余 → `"global"`。三处消费者共用它——
 * `KEY_BINDINGS` 的 `scope` 字段、`applyKeyOverrides` 的作用域派生、装配期 / 单测的作用域
 * 对账（MUST NOT 三处各写一份判据，否则 `editor.*` 前缀与 `text` 作用域会被两处判成不一致）。
 */
export function scopeOfCommand(command: CommandId): KeyScope {
  if ((COMPOSER_TEXT_COMMAND_IDS as readonly string[]).includes(command)) return "text";
  if ((EDITOR_COMMAND_IDS as readonly string[]).includes(command)) return "editor";
  return "global";
}

/**
 * 默认不绑键的命令 id 清单（M180）：「有实现、有 id、有意不占键位」是**要签字的决定**，
 * 不是遗漏——M131 要消灭的是「命令实现了但没人绑」那种静默状态，本清单是它的显式出口，
 * 不是判据的放松（`openspec/specs/keymap-commands` 的「统一键位分发表」）。
 *
 * 三条对账由单测与视觉场景各守一遍：① `COMMAND_IDS` 每条命令要么有绑定、要么在本清单里；
 * ② 清单项不得是 `COMMAND_IDS` 之外的幻影 id；③ 清单与绑定表无交集（登记为「默认不绑键」
 * 的命令 MUST NOT 又带着默认绑定，否则这份清单在说谎）。
 *
 * **类型刻意写成 `readonly string[]` 而不是字面量联合**：写窄了，②就变成编译期保证、
 * 运行期断言退化成恒真（REVIEW.md 「断言等价于子串」条「看着有覆盖、实际不判任何东西」）；写宽了，
 * ②才是真的在跑。需要 `CommandId` 的消费者（键位面板）自行做包含判定。
 */
export const KEYLESS_COMMAND_IDS: readonly string[] = [
  // change add-pinned-tabs-dec19（节点 1 P5）：切换前台标签的 pin 状态——菜单是主入口，新命令先不占默认
  // 键位，用户按需经 [keys] 绑定。若将来给默认键，须补三条独立来源的零冲突核对。
  "tab.toggle-pin",
  // M180：折行开关——本版不为折行占用任何物理键位（Emacs 的规范键 C-x x t 是多段 chord，
  // 而本版键位层不支持多段 chord），用户按需经 [keys] 绑定。
  "view.toggle-line-wrap",
  "view.toggle-code-block-wrap",
  // 行号开关（change add-harness-new-session-key-jan01，Alex 2027-01-01 裁决）：原默认键 ⌘⇧N 让给
  // `harness.new-session`，本命令不再占默认键位；鼠标入口是 modeline 行号钮，用户按需经 [keys] 绑定。
  "view.toggle-line-numbers",
  // M240：表格放大全屏查看——D3 裁决给了它**鼠标入口**（表格 hover 触发钮），键盘入口
  // 默认不占物理组合；用户要键位就经 [keys] 绑（绑定后命中条件由命令级门承担，
  // 见 KeymapContext.commandGate）。
  "table.toggle-fullscreen",
  // 表格全屏折行（change propose-table-fullscreen-wrap-dec11）：鼠标入口是遮罩里的折行钮，键盘入口默认
  // 不占物理组合；用户要键位就经 [keys] 绑（命中条件由命令级门承担）。
  "table.toggle-fullscreen-wrap",
  // M277：代码块放大全屏查看（change code-block-fullscreen）——与表格全屏同一条裁决形态：
  // 鼠标入口是代码块 hover 触发钮，键盘入口默认不占物理组合；用户要键位就经 [keys] 绑。
  "code-block.toggle-fullscreen",
  // M277：块级复制（change block-copy-affordance，裁决点 5）——鼠标入口是块上的 hover 复制钮，
  // 键盘入口默认不占物理组合（同 M180 / M240 先例）。
  "block.copy",
  // M795：块级横滚容器的左右滚动实现。它们**不是**孤儿：←/→ 的硬化导航命令在「容器自身持焦」
  // 时按 `isWidgetKeyTarget` 分派到这两条实现（src/editor.ts 的 cursor 命令）。登记在这里是
  // 因为一个 token 只能有一条绑定——←/→ 的绑定现在指向 caret 命令，而滚动行为作为该命令的
  // 焦点分支存在，键位面板因此不再为它们单列两行（`[keys]` 重绑 ←/→ 时两者的跟随关系不变）。
  "editor.widget-scroll-left",
  "editor.widget-scroll-right",
  // M316：双栏三条容器命令（pane.split / pane.other / pane.close）M319 起**有默认绑定**
  //（⌥S / ⌥O / ⌥W，Alex 节点 1 落槌），故 MUST NOT 登记在本「默认不绑键」清单里——清单与
  // 绑定表无交集由本文件末尾的 typecheck 与 tests/unit/keys.test.ts 的三项对账各守一遍。
  // change add-acceptance-installed-app-pause：保存全部**有意不占物理键位**（⌘S 仍是单文档
  // 保存；⌘⇧S 在不同应用里语义分歧，且菜单键等价会截走 webview 的键位分发——M131 / M149 /
  // M627 同一机制）。鼠标入口是 File → Save All（lib.rs 的自定义菜单项）。
  "document.save-all",
  // change add-external-change-marks-jan01（节点 1 P2）：外部改动标记的三条命令默认不绑键——鼠标入口是改动条
  // 的三个按钮，用户按需经 [keys] 绑定。将来给默认键须补三条独立来源的零冲突核对。
  "document.change-prev",
  "document.change-next",
  "document.changes-seen",
];

export type EditorCommandId = (typeof EDITOR_COMMAND_IDS)[number];
export type CommandId = (typeof COMMAND_IDS)[number];

export interface KeyBinding {
  /** 绑定写法：空格分段表示多段 chord；段内是修饰前缀 + `KeyboardEvent.key` 键名。 */
  key: string;
  command: CommandId;
  scope: KeyScope;
  /**
   * 可选的命中条件（M132）：返回 false 时本绑定不接管、事件原样留给原生路径。
   * 用于「同一个物理键在不同焦点下语义不同」的场景——轨道 D 的表格滚动容器键
   *（Home / End / 左右方向键 / Escape）只在焦点落在该 widget 内时生效，文本编辑
   * 中的同名按键必须照旧走原生 caret 路径。作用域（scope）只能表达「在不在编辑器
   * 内容区内」，表达不了这一层，故单列一个条件。
   */
  when?: (event: KeyboardEvent) => boolean;
  /** 这条绑定的归属与来由——**表即文档**，新绑定必须写清为什么是它。
   *
   *  M282（change ui-language-i18n 的 D8 裁决）起这里存的是**文案表的键**而不是文本：来由是
   *  可见文案（键位面板逐条显示），因此随界面语言切换取列；文本住在 src/copy-data.ts，两列在
   *  `文案-Copy.md` 里并排评审。取值的实现点只有 `src/bindings-panel.ts` 一处（MUST NOT
   *  在本层渲染），键与 `COMMAND_IDS` 一样由单测对账。 */
  docKey: CopyKey;
  /** 来由模板的插值参数（只有需要序号的模板用得上——⌘1–⌘9 九条绑定共用 D259）。 */
  docParams?: Record<string, string | number>;
  /**
   * `when` 的**全文**说明（change improve-keybindings-lookup-oct24；详情里用）。
   * 与 `when` 同生同灭：面板不能把一个函数渲染成人话，也不许在面板里另写一份条件描述。
   * `applyKeyOverrides` 合成的绑定没有 `when`，三者都缺省。
   */
  whenKey?: CopyKey;
  /** `when` 的**短徽标**说明（速查行内用）；与 `whenKey` / `when` 同生同灭。 */
  whenShortKey?: CopyKey;
  /**
   * 该绑定在 `text` 面的两处 CM 面之外，是否**还覆盖原生输入宿主**（change
   * fix-text-input-select-all-nov26）。取值 MUST 由 `coversNativeInputHosts` 派生，MUST NOT 手写
   * ——清单（`NATIVE_INPUT_HOST_COMMAND_IDS`）是判据的单一来源，单测按它双向对账。
   *
   * 只对 `text` 作用域有意义：`editor` / `global` 的判定不读本字段。它是「同一条绑定在哪些
   * 输入面里还成立」的补充，不改变 `scopeOfCommand` 的派生结果（面板的作用域徽标因此不漂移）。
   */
  inputHosts?: boolean;
}

/** 块级横滚容器的 class（M180）：livePreview 的表格滚动容器与代码块滚动容器**共用**它——
 *  键位层的命中条件按它判定，两类容器必须同名（判据的单一来源在这里）。 */
export const BLOCK_SCROLL_CLASS = "cm-lp-block-scroll";

/** 表格滚动容器的 class：M180 起该容器**同时**带 BLOCK_SCROLL_CLASS。本常量保留是因为既有
 *  选择器与字面量断言按它定位（`tests/unit/keys.test.ts` 与 m110/m113/m118/m119/m131/m132/
 *  m168 等场景多处），改名只会把这些断言一并拖进来，收益只是名字好听。 */
export const TABLE_SCROLL_CLASS = "cm-lp-table-scroll";

/** 事件是否落在**持有本次按键焦点的**块级横滚容器上。
 *
 *  M180 收紧为「容器自身是活动元素」：容器里的文本是编辑器正文（md 可编辑），
 *  「事件目标落在容器内（含其后代）」会把光标落在块内文本时的方向键误判成容器滚动——
 *  caret 路径被吞掉，而 `keymap-commands` 的 scenario 明确要求文本中的方向键归 caret。
 *  收紧后表格与代码块两个容器同判据、同行为。
 *
 *  M795：左右方向键改由硬化导航命令承接（见 KEY_BINDINGS 的那两条），「容器持焦时滚容器、
 *  否则移光标」的分派落在命令实现里（`src/editor.ts` 的 `editor.cursor-backward/forward`）——
 *  本函数是那条分派与 Home/End 的 `when` 共用的**唯一**判据。 */
export function isWidgetKeyTarget(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const container = target.closest(`.${BLOCK_SCROLL_CLASS}`);
  return container !== null && container.ownerDocument.activeElement === container;
}

/** `editor.widget-escape` 的命中条件：容器持焦**且层栈为空**（change fix-escape-overlay-close-oct24
 *  的 r3 返修）。
 *
 *  为什么要把「层栈为空」并进命中条件：统一键位分发器先于窗口兜底运行，命中即 `preventDefault`
 *  （src/keys.ts 的 handle）——若 widget 的 Escape 照旧优先，焦点在表格 / 代码块横滚容器、又用鼠标
 *  后开了不持焦的 hover 层（effort 提示 / Context 泡）时，这一拍会先被 keymap 吃掉并把焦点交还
 *  编辑器：栈顶 hover 不收、焦点还被送出（r3 P1-1 的实测现场）。
 *
 *  有层时不命中 ⇒ 不 `preventDefault` ⇒ 按键落到窗口级兜底，由层栈按**打开序**关栈顶（hover 层
 *  关闭不移动焦点）；无层时照旧命中，走 `editor.widget-escape` 的既有交还
 *  （`focusPreservingReadingPosition`，焦点回编辑器）。**判据只有一处**：`escapeRouter.size()`
 *  ——层栈是「有没有可关闭层」的唯一真源，MUST NOT 在这里另判一遍「哪些层算层」。
 *  不把兜底改成 capture、也不让兜底一律抢在 keymap 前：那会破坏无层时 widget 的既有归属。 */
function widgetEscapeApplies(event: KeyboardEvent): boolean {
  return isWidgetKeyTarget(event) && escapeRouter.size() === 0;
}

/** 表格滚动容器内左右方向键的步进（原 livePreview 手柄口径，迁移不改行为）。 */
export const WIDGET_SCROLL_STEP_PX = 120;

/** ⌘1–9 直达绑定（M149）：九条同形绑定，程序化生成而不手抄九遍——抄错一个数字的表现是
 *  「某个 ⌘N 静默不动」，正是最难发现的一类 bug（REVIEW.md 「同一语义两处真源」条：同语义不要两处真源，
 *  这里连一处手抄都省掉）。绑定顺序 = 标签序号，序号只出现在 TAB_GOTO_IDS 与循环下标两处，
 *  两者由同一次遍历产生，不可能错位。 */
const TAB_GOTO_BINDINGS: readonly KeyBinding[] = TAB_GOTO_IDS.map((command, index) => ({
  key: `Cmd-${index + 1}`,
  command,
  scope: "global",
  docKey: "D259", docParams: { n: index + 1 },
}));

/**
 * 唯一分发表（D1/D2/D3 落点见各条 doc）。键位 token 的口径：
 *
 * - 修饰键逐个记录：Cmd（⌘）/ Ctrl（⌃）/ Alt（⌥）/ Shift，**不再合并成 Mod**——
 *   ⌘ 系全归 mac 惯例、⌃ 系全归 Emacs（D1），两者必须可判别。
 * - 键名取 `KeyboardEvent.key` 拼写，单字符一律大写；修饰前缀顺序无关（归一化）。
 * - US 布局上必须按 Shift 才能打出的符号（`_ + { } | : " < > ? ~ ! @ # $ % ^ & * ( )`）
 *   按「Shift 已隐含在字符里」处理：⌃_ 在 mac 键盘上物理是 ⌃⇧-，事件给的是
 *   key="_" + shiftKey=true，表里写 `Ctrl-_` 即可匹配，不必写成 `Ctrl-Shift-_`。
 * - **含 Alt 的组合写物理键名**（`KeyboardEvent.code`，如 `Minus`）：macOS 的 Alt 层会
 *   替换字符（⌥⇧- → "—"、⌥a → "å"），`e.key` 判别不了用户按的键。⌃⌥_ 这条 Emacs 别名
 *   物理是 ⌃⌥⇧-，表里因此写 `Ctrl-Alt-Minus`；Shift 不参与该判定（已隐含在字符里）。
 */
export const KEY_BINDINGS: readonly KeyBinding[] = [
  // ── 编辑器内：垂直移动（M103 硬化路径：逐视觉行 + 跨原子块钳制 + SelectionRange 揭示）
  // M447（change composer-emacs-nav）：本族（垂直 / 水平 / 行首尾 / 删除 / kill-yank / 转置 /
  // 扩选）的作用域由 `editor` 改判 `text`——编辑器内容区**或** harness composer 内生效，一条
  // 绑定在两个面上各归其位（作用域由 scopeOfCommand 派生；命令 id 与编辑器侧实现一字不改）。
  { key: "ArrowDown", command: "editor.cursor-down", scope: scopeOfCommand("editor.cursor-down"), docKey: "D260" },
  { key: "ArrowUp", command: "editor.cursor-up", scope: scopeOfCommand("editor.cursor-up"), docKey: "D261" },
  { key: "Ctrl-n", command: "editor.cursor-down", scope: scopeOfCommand("editor.cursor-down"), docKey: "D262" },
  { key: "Ctrl-p", command: "editor.cursor-up", scope: scopeOfCommand("editor.cursor-up"), docKey: "D263" },

  // ── 编辑器内：水平移动（M110/M111 硬化路径：原子块跨入钳制 + 退化测量回退）
  { key: "Ctrl-f", command: "editor.cursor-forward", scope: scopeOfCommand("editor.cursor-forward"), docKey: "D264" },
  { key: "Ctrl-b", command: "editor.cursor-backward", scope: scopeOfCommand("editor.cursor-backward"), docKey: "D265" },
  // M795：←/→ 与 ⌃B/⌃F 走**同一条**命令（同一份硬化原语）。原生 contenteditable 路径在列表
  // marker 的隐藏区间上要逐 DOM 停止位按：CM 在不可编辑 inline widget 两侧各插一个
  // `cm-widgetBuffer`，每个 buffer 都是原生 caret 的一个停止位——从可见行首按 →，第一次停在
  // buffer 上（文档位置不动），第二次才进正文。硬化原语按「隐藏的源码区间 = 一个原子步」跨过
  // （合同 docs/specs/editor-caret.md 的 C6、docs/specs/lists.md 的 L5），方向键与 ⌃F 的
  // 可见行为因此一致。
  // 块级横滚容器持焦时，←/→ 仍归容器的横向滚动（M132 / M180 的既有行为）：分派落在命令实现里
  // （`src/editor.ts` 的 cursor 命令按 isWidgetKeyTarget 路由），因为一个 token 只能有一条绑定。
  { key: "ArrowRight", command: "editor.cursor-forward", scope: scopeOfCommand("editor.cursor-forward"), docKey: "D264" },
  { key: "ArrowLeft", command: "editor.cursor-backward", scope: scopeOfCommand("editor.cursor-backward"), docKey: "D265" },

  // ── 编辑器内：行首 / 行尾（对称的一对；⌃E 既有，⌃A 本 mission 新增）
  { key: "Ctrl-e", command: "editor.line-end", scope: scopeOfCommand("editor.line-end"), docKey: "D266" },
  { key: "Ctrl-a", command: "editor.line-start", scope: scopeOfCommand("editor.line-start"), docKey: "D267" },

  // ── 编辑器内：全选（⌘ 系归 mac 惯例）
  // M627：作用域由 `editor` 改判 `text`——⌘A 在编辑器与 composer 两处都要成立（一个 token
  // 一条绑定，实现在装配层按事件目标分派）。同时 Edit 菜单的预置 SelectAll 已让出加速键
  //（src-tauri/src/lib.rs 的 swap_select_all_item），⌘A 才到得了本层：M131 的 ⌘Z / M149 的
  // ⌘W 是同一机制，之前 ⌘A 全靠引擎原生 selectAll 兜底，而它在混排 composer 上选不到全文。
  // change fix-text-input-select-all-nov26：`inputHosts` 是**派生**的附加面（原生 input /
  // textarea / contenteditable）——作用域仍是 text，绑定仍是这一条；范围由
  // `coversNativeInputHosts` 给出，MUST NOT 在这里手写 true（单测双向对账）。
  { key: "Cmd-a", command: "editor.select-all", scope: scopeOfCommand("editor.select-all"), inputHosts: coversNativeInputHosts("editor.select-all"), docKey: "D268" },

  // ── 编辑器内：撤销 / 重做（M131 新增能力，CM history 线性双栈，见 editor.ts）
  { key: "Cmd-z", command: "editor.undo", scope: "editor", docKey: "D269" },
  { key: "Cmd-Shift-z", command: "editor.redo", scope: "editor", docKey: "D270" },
  { key: "Ctrl-/", command: "editor.undo", scope: "editor", docKey: "D271" },
  { key: "Ctrl-_", command: "editor.undo", scope: "editor", docKey: "D272" },
  { key: "Ctrl-Alt-Minus", command: "editor.redo", scope: "editor", docKey: "D273" },

  // ── 编辑器内：翻屏与重定位（M132 档 1）
  { key: "Ctrl-v", command: "editor.scroll-page-down", scope: "editor", docKey: "D274" },
  { key: "Alt-KeyV", command: "editor.scroll-page-up", scope: "editor", docKey: "D275" },
  { key: "Ctrl-l", command: "editor.recenter", scope: "editor", docKey: "D276" },
  // M281（change goto-line-command 的 D1 裁决）：按行号跳转。Emacs 的 `goto-line` 是两段
  // chord（`M-g M-g` / `M-g g`），而 `[keys]` 拒绝含空白的键位（src-tauri/src/config.rs 的
  // validate_keys）——把默认键位押在 chord 上等于让用户改不了键（M195 对 `C-x C-=` 的既有裁决）。
  // 故取 `M-g` 的**单段近亲** ⌥G：它是 Emacs 里 `M-g` 前缀按下的第一段，也与 M132 的
  // ⌥ 系同族（Alt-KeyV / Alt-KeyD / Alt-KeyB / Alt-KeyF 已是 `Alt-KeyX` 形态）。
  // token 形态是这条最大的静默失配风险：含 Alt 的组合按物理键（KeyboardEvent.code）判定——
  // macOS 的 Alt 层把 G 换成 `©`，`e.key` 判不出用户按的键，故 MUST 写 `Alt-KeyG`，
  // MUST NOT 写 `Alt-g` / 任何基于字符的形态（写错不报错、只是永远不命中）。
  // 冲突已核（零冲突，三条独立来源）：① 表内——本文件即真源，`Alt-KeyG` 现表无绑定
  //（⌥V / ⌥D / ⌥B / ⌥F 是不同 token）；② 原生菜单 accelerator——tauri 的 `Menu::default()`
  // 逐项来自 muda 的 `items/predefined.rs`，清单见文件头 M149 段，**唯一的 ⌥ 系预置是 ⌥⌘H**，
  // 且本应用自建项里唯一带 accelerator 的是 `CmdOrCtrl+Q`（src-tauri/src/lib.rs）；菜单键等价
  // 只截获带 accelerator 的项（M149 对 ⌘W 的实证），⌥G 因此会到达 webview 的 keydown；
  // ③ 系统级——macOS 不给系统菜单预置 ⌥G（Option 系预置都是 ⌥⌘ 组合，如 ⌥⌘Esc / ⌥⌘D）。
  // 真正会「抢」⌥G 的是文本输入系统的特殊字符层（US 布局上 ⌥G 打出 `©`），它在本分发器的
  // **下游**：命中绑定时 preventDefault 即挡住（同族先例 Alt-KeyV 的 `√` 已在真机跑过）。
  // 输入条打开期间这一层不参与（焦点在浮层里，`editor` 作用域判定不命中），那条路径由
  // 输入条自己就地消费（src/goto-line.ts），否则「再按一次同键」会把 `©` 打进行号框。
  // 单段、无空白 ⇒ 可经 `[keys]` 重绑 / 解绑。
  { key: "Alt-KeyG", command: "editor.goto-line", scope: "editor", docKey: "D277" },

  // ── 编辑器内：删除与转置（M132 档 1；表格 cell 内一律钳到 cell 边界，绝不跨过隐藏管道符）
  { key: "Ctrl-d", command: "editor.delete-char-forward", scope: scopeOfCommand("editor.delete-char-forward"), docKey: "D278" },
  { key: "Ctrl-h", command: "editor.delete-char-backward", scope: scopeOfCommand("editor.delete-char-backward"), docKey: "D279" },
  { key: "Ctrl-t", command: "editor.transpose-chars", scope: scopeOfCommand("editor.transpose-chars"), docKey: "D280" },
  { key: "Alt-KeyD", command: "editor.delete-word-forward", scope: scopeOfCommand("editor.delete-word-forward"), docKey: "D281" },
  { key: "Alt-Backspace", command: "editor.delete-word-backward", scope: scopeOfCommand("editor.delete-word-backward"), docKey: "D282" },
  // M447 补：⌥Delete 是 ⌥D 的**另一个物理键形态**（前删词）——macOS 上 ⌥⌫ 与 ⌥Delete 是两个物理键，
  // 前者在本表是 `Alt-Backspace`（该组合没有 Alt 层字符替换，`event.key` 仍为 "Backspace"），后者是
  // `Alt-Delete`（`event.code` 为 "Delete"，含 Alt 的组合一律按物理键判定）。两者同族、方向相反，与 ⌥D
  // 指向**同一条**命令 id（`editor.delete-word-forward`）——不新增命令。作用域由 `scopeOfCommand` 派生为
  // `text`：M447 起编辑器与 composer 两处文本面共用同一条绑定（composer 内的 ⌥Delete 因此走
  // `killWordForward`，与 ⌥⌫ 的 `killWordBackward` 对称；不补这条绑定它是落空放行给原生路径的）。
  { key: "Alt-Delete", command: "editor.delete-word-forward", scope: scopeOfCommand("editor.delete-word-forward"), docKey: "D281" },

  // ── 编辑器内：kill / yank（M132 档 2；单槽 kill buffer，kill ring 后续）
  { key: "Ctrl-k", command: "editor.kill-line", scope: scopeOfCommand("editor.kill-line"), docKey: "D283" },
  { key: "Ctrl-y", command: "editor.yank", scope: scopeOfCommand("editor.yank"), docKey: "D284" },
  { key: "Ctrl-g", command: "editor.keyboard-quit", scope: "editor", docKey: "D285" },

  // ── 编辑器内：shift-extend 扩选（M132；v0 不做 mark mode，选区只有 anchor/head 两端）
  { key: "Ctrl-Shift-f", command: "editor.extend-char-forward", scope: scopeOfCommand("editor.extend-char-forward"), docKey: "D286" },
  { key: "Ctrl-Shift-b", command: "editor.extend-char-backward", scope: scopeOfCommand("editor.extend-char-backward"), docKey: "D287" },
  { key: "Ctrl-Shift-n", command: "editor.extend-line-down", scope: scopeOfCommand("editor.extend-line-down"), docKey: "D288" },
  { key: "Ctrl-Shift-p", command: "editor.extend-line-up", scope: scopeOfCommand("editor.extend-line-up"), docKey: "D289" },
  { key: "Ctrl-Shift-a", command: "editor.extend-line-start", scope: scopeOfCommand("editor.extend-line-start"), docKey: "D290" },
  { key: "Ctrl-Shift-e", command: "editor.extend-line-end", scope: scopeOfCommand("editor.extend-line-end"), docKey: "D291" },
  { key: "Alt-KeyF", command: "editor.extend-word-forward", scope: scopeOfCommand("editor.extend-word-forward"), docKey: "D292" },
  { key: "Alt-KeyB", command: "editor.extend-word-backward", scope: scopeOfCommand("editor.extend-word-backward"), docKey: "D293" },
  // change propose-table-selection-shape-dec09：⇧ 方向键只在 head 所在行是 grid 表格行时由本表接管（命令级命中
  // 条件，见 KeymapContext.commandGate 与 main.ts）；不命中时不消费、交回原生——段落 / 列表 / 引用里逐值不变。
  { key: "Shift-ArrowRight", command: "editor.table-extend-forward", scope: scopeOfCommand("editor.table-extend-forward"), docKey: "D1156" },
  { key: "Shift-ArrowLeft", command: "editor.table-extend-backward", scope: scopeOfCommand("editor.table-extend-backward"), docKey: "D1157" },
  { key: "Shift-ArrowDown", command: "editor.table-extend-down", scope: scopeOfCommand("editor.table-extend-down"), docKey: "D1158" },
  { key: "Shift-ArrowUp", command: "editor.table-extend-up", scope: scopeOfCommand("editor.table-extend-up"), docKey: "D1159" },

  // ── 编辑器内：轨道 D 的**块级横滚容器**焦点键（M132 从 livePreview 手柄收编；M180 从
  // 「表格滚动容器」泛化为「块级横滚容器」：表格容器与围栏 / 缩进代码块的横滚容器共用同一个
  // class，见 BLOCK_SCROLL_CLASS）。
  // when 把命中限定在「容器自身持有这次按键的焦点」：文本编辑中的 Home / End / Escape 必须
  // 照旧归 caret，光标落在块内文本时（事件目标在容器内、但活动元素是编辑器内容区）也归 caret。
  // ←/→ 自 M795 起走上面那两条水平移动绑定（与 ⌃F/⌃B 同一条命令）：一条 token 只能有一条
  // 绑定，容器滚动因此改由命令实现按 `isWidgetKeyTarget` 分派；`editor.widget-scroll-left/right`
  // 随之登记进 KEYLESS_COMMAND_IDS（它们仍会被那个分派调用，只是不再由表内绑定直接指向）。
  { key: "Home", command: "editor.widget-scroll-home", scope: "editor", when: isWidgetKeyTarget, whenKey: "D675", whenShortKey: "D676", docKey: "D296" },
  { key: "End", command: "editor.widget-scroll-end", scope: "editor", when: isWidgetKeyTarget, whenKey: "D675", whenShortKey: "D676", docKey: "D297" },
  // Escape 的命中条件多一条「层栈为空」（M718 r3）：有层时让给窗口兜底按打开序关栈顶，
  // 见 widgetEscapeApplies 的说明；上面两条滚动键仍是单纯 isWidgetKeyTarget。面板里显示的
  // 条件短徽标 / 全文（D676 / D675）只描述「容器自身持焦」这一半——「有层时让路」不是 widget
  // 自身的条件，而是「这一拍按键归别的层」的保留，读法写进该行的来由 D298。
  { key: "Escape", command: "editor.widget-escape", scope: "editor", when: widgetEscapeApplies, whenKey: "D675", whenShortKey: "D676", docKey: "D298" },

  // ── 编辑器内：块级横滚容器的**焦点入口**（M474，backlog「块级横滚容器失去焦点入口」候选①，
  // tower 2026-10-12 裁决；与上面五条的关系见 `EDITOR_CORE_COMMAND_IDS` 那条 id 的注释）。
  // 键位 ⌃⌥S（S = Scroll）：取 ⌃ 系的 ⌃⌥ 单段——表内该族现只有 `Ctrl-Alt-Minus`（重做，
  // Emacs 的 C-M-_），⌃⌥S 零占用；语义随命令（把焦点交给横滚容器），不随焦点变，故**不带 when**
  // （与上面五条的分界：那五条若不带 when 会把文本编辑里的 Home/End/方向键/Escape 一起吞掉）。
  // 三条独立来源的零冲突核对写在条目 D461 的正文里（表即文档，本文件不另抄一份）。
  { key: "Ctrl-Alt-KeyS", command: "editor.focus-block-scroll", scope: scopeOfCommand("editor.focus-block-scroll"), docKey: "D461" },

  // ── 编辑器内：列表行缩进 / 凸排（M239；行模型见 change rework-list-tab-line-model-nov27）
  // 语义（Alex 2026-11-27 裁决「行」模型）：TAB = 缩进**选区触及的每一行**，Shift-Tab =
  // 对称地逐行凸排；操作对象是行不是项——未选中的续行 / 子项 / 兄弟项逐字节不动，不带子树。
  // 逐行步长按语法树取：项首行用上一同级项的内容列（`- ` → 2、`1. ` → 3、`10. ` → 4），
  // 续行用所属项的内容列宽；不是固定 2 空格（固定 2 在有序列表上不构成嵌套，实测见
  // change list-tab-indent 的 design §3）。**父项联动**（change
  // fix-parent-child-list-indent-nov30）：项首行的父项 marker 行也在选区行集内时，目标列 =
  // 父项移动后的内容列（父项 marker 列 + 本次实际位移 + 内容列宽），父子同选整族保持层级；
  // 凸排时子项跟随父项的实际位移，父项无位移则子项不动。列表标记不改写；受影响的
  // ordered 组按最终结构重排源码编号（change renumber-list-on-indent-dec03，见
  // src/list-indent.ts 的文件头与 openspec 的承接条）。
  // 无操作：父项 marker 行不在行集内的首项 / 首子项 TAB（无上一同级项、无位移可跟随）、顶层项
  // SHIFT+TAB、非列表行（段落 / 标题 / 引用正文）、
  // 表格 / 代码块 / HTML 块内、纯空白行——**命中即消费**（键位层统一吞默认行为），文档逐字节
  // 不变、不进撤销栈、焦点不跳出编辑器，MUST NOT 把键放回原生路径（D3a / D4a）。
  // 冲突核对见文件头 M239 段（三条独立来源 + CM 侧无 indentWithTab / defaultKeymap）。
  // 起作用域 editor：「选区触及的行是否在列表项内」由命令按语法树逐行判（键位层不做条件分支——
  // 这里也不用 `when`：`when` 表达的是「同一物理键在不同焦点下语义不同」，而本键的语义不随
  // 焦点变，只随文档结构变；结构判定的单一来源留在命令侧，避免两处各判一次而漂移）。
  { key: "Tab", command: "editor.list-indent", scope: "editor", docKey: "D299" },
  { key: "Shift-Tab", command: "editor.list-outdent", scope: "editor", docKey: "D300" },

  // ── 全局
  { key: "Cmd-s", command: "document.save", scope: "global", docKey: "D301" },
  { key: "Cmd-Enter", command: "link.follow", scope: "global", docKey: "D302" },
  { key: "Alt-Enter", command: "link.actions", scope: "global", docKey: "D1181" },
  // change unify-document-navigation-dec06：当前标签的 Back / Forward。token 写**未 Shift**
  // 的 `Cmd-[` / `Cmd-]`；物理 ⌘⇧[ / ⌘⇧] 由 SHIFTED_SYMBOLS 归一为 `Cmd-{` / `Cmd-}`，
  // 仍命中下方既有的 tab.prev / tab.next——两条绑定互不抢占（单测 `key-token` 逐对判）。
  { key: "Cmd-[", command: "nav.back", scope: "global", docKey: "D1127" },
  { key: "Cmd-]", command: "nav.forward", scope: "global", docKey: "D1128" },
  { key: "Cmd-/", command: "app.describe-bindings", scope: "global", docKey: "D303" },
  { key: "Cmd-f", command: "app.search-open", scope: "global", docKey: "D304" },
  // change add-in-file-replace-dec19：⌥⌘F 打开搜索面板的替换入口（节点 1 裁决 R1）。token 必须
  // 是 Cmd-Alt-KeyF——含 Alt 的组合按物理键 event.code 判定（macOS 的 Option 层会改写 event.key）。
  // 三条独立来源的冲突核对与不取 M-% 的来由写在表条目 D1362 的正文里（表即文档，不另抄一份）。
  { key: "Cmd-Alt-KeyF", command: "app.search-replace-open", scope: "global", docKey: "D1362" },
  // M655：⌘P 按路径快速打开（change quick-open-file-oct23 的 D1 裁决；三条独立来源的键位
  // 占用核对与 token 形态说明写在表条目 D583 的正文里——表即文档，本文件不另抄一份）。
  // 取 global——焦点在编辑器 / 文件树 / 搜索框 / 浮层 / harness composer 内都要能按。
  { key: "Cmd-p", command: "app.quick-open", scope: "global", docKey: "D583" },
  { key: "Cmd-Shift-o", command: "toc.toggle", scope: "global", docKey: "D305" },
  { key: "Cmd-o", command: "vault.switcher", scope: "global", docKey: "D306" },
  // change add-model-automation-settings-oct24 tasks §5.1：⌘, 打开 / 关闭设置面板。macOS 的
  // 「设置」约定键（系统不给任何菜单预置它）；表内与原生自建菜单的 accelerator 集合均无占用，
  // 理由写在条目 D865 的正文里（表即文档，本文件不另抄一份）。
  { key: "Cmd-,", command: "app.settings-open", scope: "global", docKey: "D865" },

  // ── 全局：编辑器内容字号步进（M195，change typography-and-zoom）
  // 语义取自 Emacs 的 text-scale-adjust（C-x C-= / C-x C-- / C-x C-0，步进倍率 1.1、钳 [12,32]、
  // 重置回到配置值）：Emacs 原键是三段 chord，而 `[keys]` 明确拒绝含空白的键位（配置层只校验
  // 形状，见 src-tauri/src/config.rs 的 validate_keys），把默认键位押在 chord 上等于把这三条命令
  // 变成「用户改不了键」——故按本仓既有的「⌘ 系归 macOS 惯例、⌃ 系归 Emacs 惯例」分工取 ⌘ 系。
  // 键位占用已按三条独立来源核实（零冲突）：① 表内四个 token 均无占用（本文件即真源）；② 原生菜单
  // accelerator 集合（muda 0.19.3 `items/predefined.rs:300-342`）不含 ⌘= / ⌘+ / ⌘− / ⌘0；
  // ③ 三者不是 macOS 的预置菜单键。
  //
  // token 形态是这块**最大的静默失配风险**（写错不会报错、只会永远不命中）：
  // - ⌘− 的事件 token 是 `Cmd--`（keyToken 拼 `[...mods, event.key].join("-")`，`event.key === "-"`），
  //   表内因此 MUST 写 `Cmd--`，MUST NOT 写 `Cmd-Minus`——含 Alt 的组合才按物理键 `code` 判定。
  // - ⌘⇧=（放大）有两种事件形态：Shift 后字符形态给 `event.key === "+"`（`+` 在 SHIFT_IMPLIED_KEYS
  //   里，Shift 已隐含在字符中）；未 Shift 字符形态给 `key === "="` + shiftKey（Chromium /
  //   Playwright 与显式 unicode 串的合成注入给这一种）→ 两者经 `SHIFTED_SYMBOLS` 归一成同一
  //   `Cmd-+`（change fix-tab-cycle-shift-symbols-nov27 之前后者不命中）。**物理键盘给哪一种未验**
  //   （TSM 的 `characters` 无自动化通道；见该 change 的 design §5 与探针 README）。
  // - 同一命令两条绑定是表内既有形态（撤销既有 `Ctrl-/` 与 `Ctrl-_` 两条），不构成冲突。
  { key: "Cmd-=", command: "view.text-scale-up", scope: "global", docKey: "D307" },
  { key: "Cmd-+", command: "view.text-scale-up", scope: "global", docKey: "D308" },
  { key: "Cmd--", command: "view.text-scale-down", scope: "global", docKey: "D309" },
  { key: "Cmd-0", command: "view.text-scale-reset", scope: "global", docKey: "D310" },

  // ── 全局：主题循环切换（M237，change live-theme-switch）
  // 循环序 light → dark → eink → light（D1 裁决，实现在 main.ts 的 cycleTheme，与本表同在
  // 装配层）；键位 ⌘⇧T 由 D2 裁决指定（Alex 点名「快捷键」是入口形态之一），语义取 T = Theme，
  // ⌘ 系归 mac 惯例。取 global 而非 editor：主题是应用运行期的显示口径，焦点在左栏 / 搜索框 /
  // 键位面板 / 浮层里时同样要能切（与 ⌘F、⌘⇧O、⌘= 同理由）。
  // 冲突已核（零冲突，三条独立来源）：① 表内——本文件即真源，⌘⇧ 系现有 Cmd-Shift-z（重做）
  // 与 Cmd-Shift-o（toc.toggle）两条，⌘⇧T 不在其中；② 原生菜单 accelerator 集合（tauri 的
  // `Menu::default()` 逐项来自 muda 的 `items/predefined.rs`，清单见文件头 M149 段）不含 ⌘⇧T；
  // ③ macOS 系统级不占用 ⌘⇧T（浏览器「重开刚关掉的标签页」语义不适用于本应用）。
  // token 形态 `Cmd-Shift-T` 单段、无空白——用户经 [keys] 可重绑 / 解绑（含空白的多段 chord
  // 会被配置层拒绝，把默认键位押在 chord 上等于让用户改不了键）。
  { key: "Cmd-Shift-T", command: "view.theme-cycle", scope: "global", docKey: "D311" },
  // M282：⌘⇧L 循环切换界面语言（change ui-language-i18n 的 D3 裁决）。三条冲突来源的复核写在
  // 表条目 D318 的正文里（表即文档，MUST NOT 在本文件另抄一份）。
  { key: "Cmd-Shift-L", command: "view.language-cycle", scope: "global", docKey: "D318" },
  // M631：⌘B 收起 / 展开左栏（change add-sidebar-resize-hide-and-root-create，Alex 2026-10-23
  // 需求原话「可以隐藏，需要有快捷键」+ 同日澄清「⌘B 来回一键」）。三条冲突来源的复核写在
  // 表条目 D548 的正文里（表即文档，MUST NOT 在本文件另抄一份）。取 global——焦点在编辑器 /
  // 文件树 / harness composer 内都要能切换（侧栏是窗口级对象，与 tab.* / view.* 一族同理由）。
  // 一个键同时承担隐藏与恢复，MUST NOT 拆成两条命令。
  { key: "Cmd-b", command: "view.toggle-sidebar", scope: "global", docKey: "D548" },
  // M303：⌘⇧A 唤起 / 收起 harness 对话面板（change add-harness-probe；HP1 语义改「旁侧
  // pane 打开/收起 harness」，change move-harness-to-pane-chat-frame）。三条冲突来源的复核写在
  // 表条目 D345 的正文里（表即文档，MUST NOT 在本文件另抄一份）。
  { key: "Cmd-Shift-A", command: "harness.toggle", scope: "global", docKey: "D345" },
  // change add-harness-session-picker-key-dec15：⌘⇧H 展开 / 收起 harness 会话浮层（来由见 D1306）。
  { key: "Cmd-Shift-H", command: "harness.sessions", scope: "global", docKey: "D1306" },
  // change add-harness-new-session-key-jan01：⌘⇧N 新建 harness 会话（pane 未开先开；与标题栏 ＋ 钮同一条
  // 路径）。原占此键的 view.toggle-line-numbers 改为默认不绑键。三条冲突来源的复核写在表条目 D1600 里。
  { key: "Cmd-Shift-N", command: "harness.new-session", scope: "global", docKey: "D1600" },

  // ── 全局：pane 容器（M319，change pane-system-split-view 分组 6.1 的键位指配）
  // 三条命令的默认键位由 **Alex 节点 1 落槌**：split=⌥S / other=⌥O / close=⌥W
  //（tasks.md 起草倾向的「⌥S / ⌥W / ⌥O」顺序与落槌不同，以落槌为准）。⌥ 系单段取 Emacs 的
  // Alt 前缀惯例（本表既有 Alt-KeyV / Alt-KeyD / Alt-KeyB / Alt-KeyF / Alt-KeyG 同族）；语义
  // 取 S = Split / O = Other / W = Window(other window)。取 global 而非 editor——pane 是窗口级
  // 对象，焦点在左栏 / 搜索框 / 浮层里时同样要能操作（与 tab.* / view.* 一族同理由）。
  // token MUST 写物理键名（`Alt-KeyS` / `Alt-KeyO` / `Alt-KeyW`）：macOS 的 Alt 层把 S / O / W
  // 换成 ß / ø / ∑，`e.key` 判不出用户按的键，含 Alt 的组合一律按 `KeyboardEvent.code` 判定
  //（见 keyToken）；写 `Alt-s` 一类字符形态不报错、只是永远不命中。三条冲突核对（零冲突，三条
  // 独立来源）写在各自的 doc（D365 / D366 / D367）；与本文件头 M319 段的共性口径互为指针。
  { key: "Alt-KeyS", command: "pane.split", scope: "global", docKey: "D365" },
  { key: "Alt-KeyO", command: "pane.other", scope: "global", docKey: "D366" },
  { key: "Alt-KeyW", command: "pane.close", scope: "global", docKey: "D367" },

  // ── 全局：标签（M149；M242 追加 ⌘} / ⌘{ 两条绑定；M627 追加 ⌘⇧, / ⌘⇧. 两条，
  //    来由与冲突核对见文件头 M242 / M627 段）
  { key: "Cmd-w", command: "tab.close", scope: "global", docKey: "D312" },
  { key: "Ctrl-Tab", command: "tab.next", scope: "global", docKey: "D313" },
  { key: "Ctrl-Shift-Tab", command: "tab.prev", scope: "global", docKey: "D314" },
  { key: "Cmd-}", command: "tab.next", scope: "global", docKey: "D315" },
  { key: "Cmd-{", command: "tab.prev", scope: "global", docKey: "D316" },
  // M627（Alex 2026-10-23 报告「三键组合无法切换 TAB：CMD + SHIFT + ,/.」）：⌘⇧, →
  // tab.prev、⌘⇧. → tab.next。方向假设由 tower 拟定（, 在 . 左侧，同 < > 方向直觉），
  // Alex 验收时若方向相反按同一对 token 对调即可。
  //   方向映射：⌘⇧, 在 US 布局上是 `⇧⌘<`（, 的 Shift 形态是 `<`）、⌘⇧. 是 `⇧⌘>`。
  // token 形态：表内写 `Cmd-<` / `Cmd->`（Shift 后的字符）。WKWebView 给的 `event.key` 是未 Shift
  // 的 `,` / `.` + shiftKey（WKWebView 探针，合成注入通道；见 change fix-tab-cycle-shift-symbols-nov27），由
  // `SHIFTED_SYMBOLS` 归一到同一 token——表内 MUST NOT 为同一物理键再写第二条绑定。
  // 零冲突核对（三条独立来源，M242 追加核对的同形口径）：
  //   ① 表内：本文件即真源，现表无 `Cmd-<` / `Cmd->` token（Shift 隐含后归一，与
  //      Cmd-} / Cmd-{ / Cmd-1..9 等互不相同）；⌘, 的「偏好设置」语义不在本仓（且那条是
  //      不带 Shift 的 ⌘,，与本对键不是同一组合）。
  //   ② 原生菜单 accelerator：tauri 2.11.5 的 `Menu::default()` 逐项来自 muda 0.19.3
  //      `items/predefined.rs` 的 `accelerator()`（清单见文件头 M149 段），不含 ⌘< / ⌘>；
  //      自建项里只有 `CmdOrCtrl+Q`（退出）带键；M627 让位后的 ⌘A 刻意不带加速键。
  //   ③ 系统级：macOS 不预置 ⌘< / ⌘>（窗口循环键是 ⌘`，系统菜单的标签切换是 ⌃⇥ 系）。
  // 取 global——切标签是窗口级动作（与 tab.next / tab.prev 的既有两条绑定同一条命令）。
  { key: "Cmd-<", command: "tab.prev", scope: "global", docKey: "D544" },
  { key: "Cmd->", command: "tab.next", scope: "global", docKey: "D545" },
  ...TAB_GOTO_BINDINGS,
];

/** 命令实现：命中即已消费——分发器统一吞掉默认行为，命令本身无事可做也不放行原生路径。
 *  M132 起接收触发事件（可选）：widget 焦点键需要知道事件目标（焦点在哪个容器里），
 *  「哪个元素被按到」属于事件本身，不该让命令去猜全局焦点。既有实现不带参数，不受影响；
 *  菜单通道（无键盘事件）同样只是不传该参数。 */
export type CommandRunner = (event?: KeyboardEvent) => void;

/** 命令实现表：缺任何一条 command id 都是编译错误。 */
export type CommandRuntime = Record<CommandId, CommandRunner>;

export interface KeymapContext {
  /** 事件目标是否落在编辑器内容区内（含其中的 widget，如表格滚动容器）。 */
  isEditorEvent(event: KeyboardEvent): boolean;
  /**
   * 事件目标是否落在 harness 面板的 composer 输入区（`.lumir-hp-composer`）内（M447）。
   * `text` 作用域的绑定按「编辑器内容区内**或** composer 内」判定命中；实现落在装配层
   *（`src/main.ts`，它同时持有 pane 布局与面板句柄）。可选——缺省视为 false，只有 `text`
   * 作用域的绑定会读它；两个面共用同一条绑定，不做第二条旁路。
   */
  isComposerEvent?(event: KeyboardEvent): boolean;
  /**
   * 事件目标是否落在**任意可编辑文本宿主**内（change fix-text-input-select-all-nov26）：
   * 编辑器内容区、composer、支持整值选中的原生输入宿主（文本类 `input` / `textarea` /
   * contenteditable；日期 / 时间族不在此列，见 `SELECTABLE_INPUT_TYPES`）。
   *
   * 只有 `inputHosts: true` 的绑定（当前仅 ⌘A → `editor.select-all`）会读它：`text` 面的两处
   * CM 面之外，平台级全选还要落到浮层 / 内联编辑的原生输入框上。族内其余 text 命令 MUST NOT
   * 因本判据放宽——它们的实现作用于编辑器文档，落到输入框里会把原生编辑语义抢走。
   * 可选——缺省视为 false（既有调用方与替换件不必实现）。
   */
  isTextInputEvent?(event: KeyboardEvent): boolean;
  /**
   * 命令级命中条件（M240）：返回 `false` 时该绑定不接管、事件原样留给原生路径
   *（不 `preventDefault`），语义与 `KeyBinding.when` 相同。
   *
   * 为什么另开一个口子而不是继续用 `when`：`when` 的入参只有事件，而「caret 在不在某张
   * 当前渲染为 grid 的表内」这类条件需要编辑器状态；更直接的约束是 **`[keys]` 覆盖产出的
   * 绑定根本没有 `when` 字段**（`applyKeyOverrides` 只换「键 → 命令」的对应，见其说明），
   * 于是默认不绑键的命令（M180 先例）永远带不上条件。条件本体归命令实现方（装配层
   * `src/main.ts`，它持有 EditorView），键位层只留这个可选的判定位。
   *
   * 缺省（不传）时恒真——既有绑定的行为逐条不变。
   */
  commandGate?(command: CommandId, event: KeyboardEvent): boolean;
  /**
   * 工作区命令总闸门（change add-first-run-onboarding-nov25）：返回 `true` 时，**已解析到
   * binding** 的按键在 dispatch 前被统一拦下（preventDefault + 清 chord 状态，不执行命令）。
   * 非绑定键（Tab / IME / 未绑定字符）照常透传，首启屏的唯一按钮因此仍可键盘到达。
   *
   * 必须在 `Keymap.handle` 的 binding 解析之后、`runtime[...]` 之前判：默认表与
   * `applyKeyConfig` 重装后的表共用同一个 Keymap 类与同一个 context，两条路径天然同门。
   * 缺省（不传）时恒不阻断——既有绑定的行为逐条不变。
   */
  workspaceCommandsBlocked?(): boolean;
}

/**
 * 事件目标是不是「编辑器之外的可编辑宿主」：原生 `input` / `textarea` / contenteditable。
 *
 * 判据写成结构化读字段而不是 `instanceof HTMLInputElement`：本模块要能在无 DOM 的单元测试里跑
 * （`tests/unit/keys.test.ts` 用元素替身驱动分发器），也避免把判定绑死在某一个 DOM 实现上。
 */
export function isEditableHost(target: unknown): boolean {
  if (target === null || typeof target !== "object") return false;
  const el = target as { tagName?: unknown; isContentEditable?: unknown };
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  return el.isContentEditable === true || tag === "INPUT" || tag === "TEXTAREA";
}

/** 支持「整值选中」的 `input` 类型（change fix-text-input-select-all-nov26 的真实浏览器实测，
 *  Chromium 151）：`.select()` 之后**键入整段替换**的类型才收进本清单——text / search / tel /
 *  url / email / password / number。
 *
 *  为什么是正向清单而不是「排除勾选框」的反向清单：平台对某些类型（日期 / 时间族）的 `.select()`
 *  是**静默无效**的，反向清单会把它们当成输入面、吞掉 ⌘A 后什么都不做。正向清单的默认是
 *  「不认识就不算输入面」——⌘A 落回平台，而不是被本层吞掉；将来新增类型也会走这条安全默认。
 *
 *  实测口径（Chromium 151，页面内合成 input）：
 *  - `select()` 对**任何** type 都不抛错；
 *  - `setSelectionRange` 对 email / number / date / time / month / week / datetime-local / color /
 *    range / checkbox 抛 `InvalidStateError`——本模块只用 `.select()`，MUST NOT 改用
 *    `setSelectionRange` 做全选；
 *  - email / number 的 `selectionStart` 恒为 null，但 `.select()` 确实选中整值（键入 `9` 后
 *    值从 `abc@x.com` / `123` 变成 `9`）；判据因此只看行为，不看 `selectionStart`；
 *  - date / time / month / week / datetime-local 的 `.select()` 无效果：之后键入 `9`，date 变
 *    `0009-11-26`、time 变 `09:34`（编辑的是聚焦段，不是整值），故**不**收进本清单。 */
const SELECTABLE_INPUT_TYPES = new Set([
  "text",
  "search",
  "tel",
  "url",
  "email",
  "password",
  "number",
]);

/**
 * 事件目标是不是**可输入文本**的宿主：文本类 `input`、`textarea`、contenteditable。
 *
 * 与 `isEditableHost` 的分界（两条判据各有消费者，MUST NOT 合并）：
 *  - `isEditableHost` 服务「打字键守卫」——目标可编辑就够，勾选框也是可编辑宿主（只是不接受
 *    字符），单字符绑定的让位规则对它同样适用；
 *  - 本判据服务「平台全选动作的落面」——勾选框 / 滑块上没有「全部文本」可选，把它们算进来
 *    会让 ⌘A 被吞掉却什么都不做。change fix-text-input-select-all-nov26 的装配层分派与
 *    `KeymapContext.isTextInputEvent` 共用这一份。
 *
 * 写成结构化读字段的理由同 `isEditableHost`：本模块要能在无 DOM 的单测里跑。
 * `isContentEditable` 在 contenteditable 的后代上同样为真（HTML 规范的可编辑性继承），
 * 因此事件目标落在编辑器 / 合成 contenteditable 的内部节点上时也判得中。
 */
export function isTextEntryHost(target: unknown): boolean {
  if (target === null || typeof target !== "object") return false;
  const el = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown };
  if (el.isContentEditable === true) return true;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  // 缺省 / 非法的 type 在浏览器里就是 text（`input.type` 已归一到 "text"）；替身元素没有
  // type 字段时按 text 处理。日期 / 时间族与勾选类控件不在清单里，见 SELECTABLE_INPUT_TYPES。
  const type = typeof el.type === "string" ? el.type.toLowerCase() : "text";
  return SELECTABLE_INPUT_TYPES.has(type);
}

/** 键是不是「打字键」：`event.key` 长度为 1（字母 / 数字 / 符号 / 空格）且不带 ⌘ / ⌃ / ⌥。
 *
 *  Shift 不算门槛：`⇧a` 打出来的仍是字符 `A`（`event.key` 已经是 Shift 后的那个字符），它属于
 *  打字的一部分。⌥ 组合（`⌥a` → `å`）按 chord 放行——它是 macOS 的**组字**层，语义上更接近
 *  「换一个字符的输入方式」，而本守卫只服务「单字符绑定不许吞掉用户键入的字符」这一条。 */
function isTypingKey(event: KeyEventLike): boolean {
  return event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
}

/** chord 进行中 buffer 的清空超时（ms）。 */
const CHORD_TIMEOUT_MS = 1500;

/** 单独按下不构成键位的修饰键（`KeyboardEvent.key` 口径）。 */
const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta"]);

/** 修饰前缀写法 → 表内规范拼写（大小写与别名都收，避免表内写法漂移成静默不匹配）。 */
const MODIFIER_ALIASES = new Map<string, string>([
  ["cmd", "Cmd"],
  ["command", "Cmd"],
  ["meta", "Cmd"],
  ["ctrl", "Ctrl"],
  ["control", "Ctrl"],
  ["alt", "Alt"],
  ["option", "Alt"],
  ["shift", "Shift"],
]);

/** 表内修饰前缀的规范顺序。 */
const MODIFIER_ORDER = ["Cmd", "Ctrl", "Alt", "Shift"] as const;

/** US 布局上「物理键字符 → 按住 Shift 后的字符」：**单一来源**，MUST NOT 另抄一份。
 *
 *  两个同源消费者：
 *  - `SHIFT_IMPLIED_KEYS`（下方）——Shift 后的字符本身已隐含 Shift，token 里不再重复；
 *  - `normalizeKey`——把「未 Shift 字符 + shiftKey」与 Shift 后的字符归一到同一 token。两者是
 *    **同一个物理键**，只是事件来源不同：WKWebView 在 Command+Shift 下给的 `event.key` 是未 Shift
 *    的字符（`keyForKeyEvent` 取 `[event characters]`；实测 `⌘⇧]` → `key="]"` + `shiftKey`），
 *    而 Playwright / 部分合成器按 US 布局先算出 `}`。表内只写 Shift 后的字符一条绑定，不双写。
 *  `src/key-glyphs.ts` 反解物理键字形时也从这里派生（`Cmd-}` → `⇧⌘]`）。 */
export const SHIFTED_SYMBOLS: ReadonlyMap<string, string> = new Map([
  ["-", "_"], ["=", "+"], ["[", "{"], ["]", "}"], ["\\", "|"], [";", ":"], ["'", '"'],
  [",", "<"], [".", ">"], ["/", "?"], ["`", "~"],
  ["1", "!"], ["2", "@"], ["3", "#"], ["4", "$"], ["5", "%"], ["6", "^"], ["7", "&"], ["8", "*"],
  ["9", "("], ["0", ")"],
]);

/** US 布局需 Shift 才能打出的符号：Shift 已隐含在字符本身，token 里不再重复。
 *  `src/key-glyphs.ts` 反解物理键时读同一份集合（单一来源，MUST NOT 另抄一份）。 */
export const SHIFT_IMPLIED_KEYS = new Set(SHIFTED_SYMBOLS.values());

/**
 * 规范化一个键位 token：修饰前缀按 Cmd/Ctrl/Alt/Shift 定序、键名单字符大写。
 * 表内绑定与运行期事件共用本函数，保证两侧口径一致（否则静默不匹配）。
 */
export function normalizeKey(raw: string): string {
  const parts = raw.split("-");
  const mods = new Set<string>();
  let index = 0;
  for (; index < parts.length; index++) {
    const prefix = MODIFIER_ALIASES.get(parts[index].toLowerCase());
    if (prefix === undefined) break;
    mods.add(prefix);
  }
  const key = parts.slice(index).join("-");
  if (key === "") throw new Error(`键位 token 缺键名：${raw}`); // i18n-exempt: log
  let named = key.length === 1 ? key.toUpperCase() : key;
  if (mods.has("Shift")) {
    // 同一物理键的两种事件形态归一到 Shift 后的字符（见 SHIFTED_SYMBOLS 的说明）。
    const shifted = SHIFTED_SYMBOLS.get(named);
    if (shifted !== undefined) {
      named = shifted;
      mods.delete("Shift");
    }
  }
  if (SHIFT_IMPLIED_KEYS.has(named)) mods.delete("Shift");
  return [...MODIFIER_ORDER.filter((mod) => mods.has(mod)), named].join("-");
}

/** 事件里与键位判定相关的字段（纯结构，便于脱离 DOM 断言口径）。
 *  `code` 允许缺省（测试合成事件）：缺省时含 Alt 的组合回落 `e.key`。 */
export type KeyEventLike = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"> & {
  code?: string;
};

/** 把一个 keydown 事件规范化为 token（如 "Cmd-Shift-Z"）；纯修饰键返回 null。 */
export function keyToken(event: KeyEventLike): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;
  const mods: string[] = [];
  if (event.metaKey) mods.push("Cmd");
  if (event.ctrlKey) mods.push("Ctrl");
  if (event.altKey) mods.push("Alt");
  // 含 Alt 的组合按**物理键**判定（`KeyboardEvent.code`，与布局无关）：macOS 的 Alt 层
  // 会替换字符——⌥⇧- 给的是 "—"（em dash）、⌥a 给的是 "å"——e.key 里拿不到用户想按的
  // 那个字符，只有 code 能判别（⌃⌥_ 这条 Emacs 别名在真机上就这么活）。Shift 一并忽略：
  // 需要 Shift 才能打出的字符已经写在绑定本身里（表内写物理键名），重复要求只会让平台间
  // 与合成事件（Playwright 的 Control+Alt+_ 不带 shiftKey）互相失配。
  if (event.altKey && event.code !== undefined) {
    return normalizeKey([...mods, event.code].join("-"));
  }
  if (event.shiftKey) mods.push("Shift");
  return normalizeKey([...mods, event.key].join("-"));
}

/** 多段 chord 拆段（空格分段）。 */
function segmentsOf(sequence: string): string[] {
  return sequence.trim().split(/\s+/).map(normalizeKey);
}

/** 一条键位覆盖的解析结果（`null` 值表示解绑）。 */
export type KeyOverrides = Readonly<Record<string, string | null | undefined>>;

/**
 * 把 [keys] 配置覆盖应用到键位表（M132）：单键重绑 / 解绑，返回新表与人话 warning。
 *
 * 口径：
 * - 覆盖**只换「键 → 命令」的对应**：作用域由命令归属决定（`scopeOfCommand` 的**单一来源**：
 *   `text` 面命令组 → text，其余 editor 组 → editor，其余 → global），不随配置漂移，也不允许
 *   把 editor 命令绑成 global（否则焦点在别处时命令拿不到编辑器上下文）。
 * - 未知命令 id：warning + 忽略该条（保留默认绑定），MUST NOT 抛错——配置文件打错
 *   一个字不该让应用起不来。命令清单的单一来源是本文件的 COMMAND_IDS（Rust 侧只
 *   校验形状，不复制这张清单，见 openspec change emacs-keys-pack 的分层说明）。
 * - 空键位 / 多段 chord（含空白）：warning + 忽略（chord 后续版本才支持）。
 * - 解绑一个本来就没有默认绑定的键：warning（多半是笔误），不影响其余项。
 * - 解绑不删除命令实现：命令仍由运行期命令表提供，只是没有键指向它（M131 的
 *   「每条命令至少一条绑定」只约束默认表本身）。
 */
export function applyKeyOverrides(
  overrides: KeyOverrides,
  bindings: readonly KeyBinding[] = KEY_BINDINGS,
): { bindings: KeyBinding[]; warnings: string[] } {
  const warnings: string[] = [];
  const byToken = new Map<string, KeyBinding>();
  for (const binding of bindings) byToken.set(normalizeKey(binding.key), binding);
  for (const [rawKey, command] of Object.entries(overrides)) {
    const raw = (rawKey ?? "").trim();
    if (raw === "" || /\s/.test(raw)) {
      warnings.push(`配置项 keys 里的键位 "${rawKey}" 非法（空或含空白；多段 chord 暂不支持），已忽略`); // i18n-exempt: log
      continue;
    }
    let token: string;
    try {
      token = normalizeKey(raw);
    } catch {
      warnings.push(`配置项 keys 里的键位 "${rawKey}" 无法解析（缺键名），已忽略`); // i18n-exempt: log
      continue;
    }
    if (command === null || command === undefined) {
      if (byToken.delete(token)) continue;
      warnings.push(`配置项 keys 解绑了 ${rawKey}，但它没有默认绑定，已忽略`); // i18n-exempt: log
      continue;
    }
    if (!(COMMAND_IDS as readonly string[]).includes(command)) {
      warnings.push(`配置项 keys.${rawKey} 的命令 "${command}" 未知，已忽略该覆盖（保留默认绑定）`); // i18n-exempt: log
      continue;
    }
    const scope: KeyScope = scopeOfCommand(command as CommandId);
    byToken.set(token, {
      key: raw,
      command: command as CommandId,
      scope,
      // 附加面同样是**命令的属性**，随覆盖一起派生（change fix-text-input-select-all-nov26）：
      // 否则把别的键绑到 `editor.select-all` 后，它在原生输入宿主里不命中——同一命令两种落面，
      // 正是「同一语义两处真源」的形态。`[keys]` 只换「键 → 命令」，面上的语义不随配置漂移。
      ...(coversNativeInputHosts(command as CommandId) ? { inputHosts: true } : {}),
      // 运行期合成的绑定也要有来由（面板逐条显示）：文本同样进文案表（D320），
      // 只是参数由这里在运行期给出——MUST NOT 在 keys.ts 里另写一份字面量。
      docKey: "D320",
      docParams: { key: raw, command },
    });
  }
  return { bindings: [...byToken.values()], warnings };
}

interface TrieNode {
  children: Map<string, TrieNode>;
  binding?: KeyBinding;
}

export class Keymap {
  private readonly bindings: readonly KeyBinding[];
  private readonly root: TrieNode = { children: new Map() };
  private pending: TrieNode | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(bindings: readonly KeyBinding[] = KEY_BINDINGS) {
    this.bindings = bindings;
    for (const binding of bindings) {
      let node = this.root;
      for (const segment of segmentsOf(binding.key)) {
        let child = node.children.get(segment);
        if (!child) {
          child = { children: new Map() };
          node.children.set(segment, child);
        }
        node = child;
      }
      // 一条键位只能有一个归属：重复即是表写错了（旧实现是后注册者覆盖前者，静默）。
      if (node.binding) {
        throw new Error(`键位表重复绑定：${binding.key} 与 ${node.binding.key} 归一到同一序列`); // i18n-exempt: log
      }
      node.binding = binding;
    }
  }

  /** 挂到目标上开始分发；返回解绑函数。 */
  attach(target: Window, runtime: CommandRuntime, ctx: KeymapContext): () => void {
    for (const binding of this.bindings) {
      if (runtime[binding.command] === undefined) {
        throw new Error(`键位表绑定 ${binding.key} → ${binding.command} 没有命令实现`); // i18n-exempt: log
      }
    }
    const onKeydown = (event: KeyboardEvent) => this.handle(event, runtime, ctx);
    target.addEventListener("keydown", onKeydown);
    return () => target.removeEventListener("keydown", onKeydown);
  }

  private handle(event: KeyboardEvent, runtime: CommandRuntime, ctx: KeymapContext): void {
    // 更靠近事件目标的处理器（widget 焦点内的滚动键、双击选词等）已经消费：让路。
    if (event.defaultPrevented) {
      this.reset();
      return;
    }
    // IME 组合期不接管（原 CM keymap 由 ignoreDuringComposition 挡住同一批事件；
    // 229 是旧口径的「输入法正在处理」信号）。
    if (isImeKeydown(event)) return;

    // 可编辑宿主守卫（change list-filter，M199 r1 P1-1）：**只拦「打字键」**——事件目标是编辑器
    // 之外的可编辑宿主（原生输入框 / textarea / contenteditable）且按下的键是无修饰键的可打印单字符
    //（`isTypingKey`：`⇧` 仍属打字，⌘/⌃/⌥ chord 一律放行）时，本层不分发任何绑定、也不
    // preventDefault——按键留给原生路径，字符照常落入那个输入框。
    //
    // 为什么必要：单字符 token 在表里合法且归一成大写（`s` → `S`），用户把 `s` 绑成
    // `document.save` 之后 scope 由命令派生为 global；浮层/搜索框的输入框里打 `s` 会命中该绑定并
    // preventDefault，而 preventDefault 在 keydown 阶段就 suppress 文本插入 ⇒ 字符进不了输入框、
    // 保存反而触发。approved delta「用户单字符绑定在浮层打开期间让位」要求恰好相反（实证：
    // 关掉本守卫后 tests/visual/scenes/editable-host-guard.spec.ts 的前两条都红，字符根本没落进输入框）。
    //
    // 为什么**只**拦打字键（r2 评审 P1-1 的教训，别再把条件放宽）：两处浮层打开后焦点恒在筛选输入框，
    // 一旦把 chord 也拦下，`⌘⇧O` / `⌘O` **再按收起浮层**这条 living spec 明写的关闭路径就永远不可达，
    // 连同浮层里的 `⌘W` / `⌘F` / `⌘=` / `⌘1–9` 一起失效。收窄到「无修饰键的可打印字符」既保住 r1 的
    // 修复，又让全部 chord 口径原样成立。实证（`editable-host-guard.spec.ts` 的四条 + 两次反向验证）：
    //   - 放开回 blanket 守卫（RV-6）→ toggle-close 两条红（`Received: visible`）、单字符两条仍绿；
    //   - 关掉守卫（RV-5）→ 单字符两条红（`Received: ""`，字符根本没落进输入框）、toggle-close 两条仍绿。
    //
    // 为什么排除编辑器：编辑器 contentDOM 本身就是 contenteditable，它是绝大多数绑定的主目标
    // （⌃N / ⌃K / ⌘S…），判据沿用既有的 `ctx.isEditorEvent`。守卫只拦**绑定分发**，不干预输入框
    // 自身的编辑行为，也不碰容器级的就地键挂点（那些走 DOM 冒泡与各自的 keydown 处理器）。
    if (!ctx.isEditorEvent(event) && isEditableHost(event.target) && isTypingKey(event)) {
      this.reset();
      return;
    }

    const token = keyToken(event);
    if (token === null) return; // 纯修饰键不改变 chord 状态

    const from = this.pending ?? this.root;
    const next = from.children.get(token);
    if (!next) {
      // 不在任何 chord 路径上：清空 pending，按键照常透传。
      this.reset();
      return;
    }

    const binding = next.binding;
    if (binding) {
      this.reset();
      if (binding.scope === "editor" && !ctx.isEditorEvent(event)) return; // 作用域外：不消费
      // text 面（M447）：编辑器内容区内**或** composer 内都命中——同一物理键在两处文本面共用
      // 同一条绑定，实现在装配层按事件目标分派（面板外 / chrome 上都不命中，不消费）。
      // change fix-text-input-select-all-nov26：`inputHosts` 的绑定（⌘A）另在任意可编辑文本
      // 宿主内命中——平台级全选不挑输入面的实现（CM 还是原生 input）；族内其余命令不读这一支。
      if (
        binding.scope === "text" &&
        !(ctx.isEditorEvent(event) || ctx.isComposerEvent?.(event) === true) &&
        !(binding.inputHosts === true && ctx.isTextInputEvent?.(event) === true)
      ) {
        return;
      }
      // 条件不满足（如表格容器键在文本里）：不消费、不 preventDefault，按键留给原生路径
      if (binding.when !== undefined && !binding.when(event)) return;
      // 命令级命中条件（M240）：与 when 同语义，只是条件归命令实现方（理由见 KeymapContext）。
      if (ctx.commandGate?.(binding.command, event) === false) return;
      // 首启模式的工作区命令总闸门：已命中的绑定不执行、不产生 DOM / IPC / 布局副作用；
      // 非绑定键在上面的 `next` 分支已透传，不会走到这里。
      if (ctx.workspaceCommandsBlocked?.() === true) {
        event.preventDefault();
        this.reset();
        return;
      }
      event.preventDefault();
      runtime[binding.command](event);
      return;
    }

    // 命中 chord 前缀：进入 pending（吞掉默认行为），超时清空。
    event.preventDefault();
    this.pending = next;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.reset(), CHORD_TIMEOUT_MS);
  }

  private reset(): void {
    this.pending = null;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
