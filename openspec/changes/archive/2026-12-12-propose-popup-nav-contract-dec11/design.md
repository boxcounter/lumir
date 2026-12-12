# Design: propose-popup-nav-contract-dec11

技术设计说明。节点 1 评审以 proposal.md 为准；本文记录落点取舍、共用实现的形状、⌃G 的路由与易错面，供实现 worker 与归档评审对账。现状断言对着 master 提交 `45351620` 与 2026-12-11 的 Playwright 探针读数（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/menu-nav-dec11/matrix.md`）。

术语：**浮层**见 spec 的分类（持焦列表类 / 候选类 / 非列表类 / pane 层）。**层栈**指 `src/escape-router.ts` 里按打开序登记的可关闭层。**游标**即列表里「按 Enter 会执行的那一项」。

## 1. 落点：为什么合同写在 keymap-commands

| 方案 | 优点 | 代价 |
|---|---|---|
| (1) `keymap-commands` 新增一条 requirement（采纳） | 该 capability 已经是「浮层键位归属」的所在（`spec.md:554`、`:1242`、`:1327` 已各写一句「浮层的键不进键位表」），也已经有 Escape 层栈 requirement（`:1924-2000`）；`⌃G` 与 `Esc` 共用同一层栈，放在一起不会分叉 | 该 capability 已有 41 条 requirement，再加一条长的 |
| (2) 以 `toc-outline` 为合同本体、其余引用它 | 它现在已经是事实上的来源（`vault-workspace` 写「同一套」指向它） | 大纲是一个具体浮层，别的浮层反向依赖它的规格；`toc-outline` 改名 / 归档时引用链断 |
| (3) 新 capability（如 `popup-navigation`） | 单独成篇、边界清晰 | 本仓 capability 按用户可见能力切分，「导航键口径」不是一项能力；还要给 15 处引用建新目标 |
| (4) 仅 `docs/specs/selector-contract.md` | 已有 C1–C8 | 不是 OpenSpec 规格，`validate` 与归档对账管不到；它的适用面写的是「输入 → 候选 → 接受」，右键菜单与关闭键不在内 |
| (5) 另立 ADR | 与 ADR 0010 同形 | 归属明确、不推翻选型，ADR 门槛不到（AGENTS.md「只影响一个 capability 走 OpenSpec」；这里引用面虽广，但被引用方是一条 requirement） |

`docs/specs/selector-contract.md` 保留为游标转移的合同（C1–C8 不改），实现期只在它的适用面说明里补一句「导航键、关闭与焦点见 `keymap-commands` 的统一导航合同」，并把 C7 的「键盘等价与消费口径」指向同一处，避免两份各说各的。

## 2. 现状（实测）

- 层栈登记点 24 个 id（见 matrix.md 第 D 节），其中 `harness-panel` 是 pane 层：无浮层时 `Esc` 收面板（`src/harness-panel.ts:12523`、`:12552`，实测）。
- 导航键识别：`keyToken(event)`（`src/keys.ts:1165`）产出 `"Ctrl-N"` 一类 token，各浮层各自 `switch`；组合期准入有两套谓词：`isImeKeydown`（`src/ime-keys.ts:34`，读 `isComposing` 与 `keyCode === 229`）与带确认窗的 `imeEnterAdmission`（`:136`，输入框类用）；标签 / 文件树菜单没有接入任何一套。
- `Esc` 的准入是 `escapeDisposition`（`src/escape-router.ts:69`）：仅无修饰、组合期不关；`escapeRouter.handle` 先让已消费事件让路、再关栈顶。`src/keys.ts:653-662` 的 `editor.widget-escape` 已经有「层栈非空时让给路由」的先例，说明 `keys.ts` 读层栈有前例。
- `⌃G`：4 处各写各的（`quick-open.ts:1253` 用 token；`bindings-panel.ts:859` 用 token；`search.ts:58` 用集合；`goto-line.ts:159` 用字面 `key`）。

## 3. 共用实现（src/popup-nav.ts）

三个导出，零 DOM 的核心加一个薄装配：

```ts
export type PopupNavIntent = "next" | "prev" | "accept";
// 组合期（isImeKeydown）→ null；带 ⇧ ⌘ ⌥ → null；↓ / ⌃N → next；↑ / ⌃P → prev；Enter → accept。
export function popupNavIntent(event: KeyEventLike): PopupNavIntent | null;
// 唯一的游标移动：到端钳制、不环绕；enabled 为 false 的项被跳过；空列表返回 -1。
export function moveCursor(count: number, current: number, delta: 1 | -1, enabled?: (i: number) => boolean): number;
export interface PopupNavSpec {
  id: string;                         // 登记名 = 层栈 id
  count(): number;
  cursor(): number;
  setCursor(index: number): void;     // 标记模式：改 is-active / aria；焦点模式：items[i].focus()
  accept(index: number): void;
  enabled?(index: number): boolean;
  extra?(event: KeyboardEvent, token: string): boolean;   // Delete / Backspace 等浮层自有键，先过同一组合期准入
}
export function bindPopupNav(host: HTMLElement, spec: PopupNavSpec): () => void;
```

- `bindPopupNav` 在 `host` 上挂 `keydown`：先组合期准入，再 `escapeRouter.handle(event)`（`Esc` 与 `⌃G` 都走它，见 §4），再 `popupNavIntent`；命中则 `preventDefault` 并调 `moveCursor` / `spec.accept`。带输入框的浮层继续用 `imeEnterAdmission` 的确认窗（`spec` 里传入），无输入框的菜单只用 `isImeKeydown`。
- **没有游标时的入口（评审 r1 P3-3，行为以迁移前读数为准）**：`moveCursor` 在「没有游标」（`current` 越界，或当前项被禁用）时缺省两个方向都落**首个可用项**——迁移前 quick-open 无高亮行时 `↑` 落首行（`Math.min(n-1, Math.max(0, -1 + delta))`）、link-suggest 在当前项被禁用时一律取首个可用项。唯一的例外是键位面板初始 `activeIndex = -1` 时的原口径（`↑` 取末项），经 `entry: "directional"` 参数保留。
- 8 份既有移动函数的口径逐一核过都是「钳制」，与 `moveCursor` 一致，迁入不改变可见行为：`quick-open.ts:1224`、`tabs.ts:1046`、`tree-menu.ts:306`、`toc.ts:728`、`vault-switcher.ts:1693`、`bindings-panel.ts:741`、`skill-menu.ts:116`、`link-suggest.ts:343`（跳过 `target === null` 的项，对应 `enabled`）。
- 候选类不走 `bindPopupNav`（它们没有自己的 keydown 宿主，键经 `editor.cursor-up` / `editor.cursor-down` 命令到达，`src/editor.ts:2889-2895`）：它们复用 `popupNavIntent` 的组合期准入与 `moveCursor`，命令入口仍先问候选「有没有可用项」，没有就回到原有光标移动。`skillMenuNavigationDelta`（`skill-menu.ts:141`）与 `moveSkillHighlight`（`:116`）改为薄封装。
- 键位识别经 `keyToken`（`keys.ts:1165`），不另写匹配；`⌃N`/`⌃P` 不带 `⇧`（`⌃⇧N` 是 composer 的扩选，`harness/spec.md:5295` 要求保留）。

## 4. ⌃G 的路由（src/escape-router.ts）

要点：`⌃G` 与 `Esc` 同一层栈、同一关闭函数、同一让路规则；差别只有两处，一处是 pane 层豁免，一处是「没有层时不消费」。

- `EscapeLayer` 增加 `kind: "popup" | "pane"`（缺省 `"popup"`）；`registerEscapeLayer(id, close, kind?)`。`harness-panel` 以 `"pane"` 登记。其余 23 个 id 都是 `"popup"`。
- 新增 `quitDisposition(event)`：`key.toLowerCase() === "g"`、仅 `ctrlKey`（无 ⇧ ⌘ ⌥）、非组合期 → `"close"`，否则 `"ignore"`。它与 `escapeDisposition` 并列，MUST NOT 另写一份组合期判断（调同一个 `isImeKeydown`）。
- `router.handle(event)`：`Esc` 分支原样；`⌃G` 分支——已被消费则让路；栈顶不存在或栈顶是 pane 层时**返回 false、不 `preventDefault`**（⌃G 保持既有归属）；否则 `preventDefault`、关栈顶、从栈里注销（与 `Esc` 同一段 try/finally）。
- 兜底挂载点不变：`window` 冒泡阶段、排在 `Keymap.attach` 之后。
- **⌃G 的目标层（评审 r1 P3-2 / P3-4，r1-delta P3-A）**：`⌃G` 只作用于**焦点所在 pane** 的浮层。层登记时带归属 `owner`（`editor` / `harness` / `global`，`registerEscapeLayer` 的第四参，登记表同名字段，单测 ⑥ 核对一致）；焦点所在 pane 取自事件目标（`focusPaneOf`：在 `[data-lumir-pane="harness"]` 内即 harness，面板根与标题栏会话段都带该属性）。`quitTarget(focusPane)` 从栈顶往下找第一个「非 pane 层，且归属是 global 或焦点所在 pane」的层：焦点在 harness 时跳过 editor 层，焦点在别处时跳过 harness 层。G4 形态（先开查找、再开 harness 面板、焦点在 composer）里 `⌃G` 因此不关查找——否则它和 `Esc` 分叉：`Esc` 收面板、`⌃G` 关掉别的 pane 的查找。pane 层压在上面时（栈 `[search, harness-panel]`，焦点在查找输入框）直接跳过它——否则焦点在查找输入框里的 `⌃G` 什么都不做，比改前差（改前查找自己就地关闭、不看层栈）。栈里只剩 pane 时没有目标，`⌃G` 不消费。编辑器里的 `⌃G`（`editor.keyboard-quit` 经 `quitTop`）取同一个目标：归属为 editor 或 global 的非 pane 层（候选、查找面板、全局浮层）都先于折叠选区被关，harness 名下的层（含其 hover 提示）不受影响，与 `Esc` 在编辑器里让给层栈同口径；没有可关的层时才折叠选区。
- **难点：编辑器作用域里 ⌃G 已被 `editor.keyboard-quit` 绑定，并先于兜底消费。**候选类打开时焦点在编辑器 / composer，`Ctrl-g` 命中该绑定（`keys.ts:784`），`keyboardQuit`（`editor.ts:1092`）折叠选区，事件被 `preventDefault`，兜底看到的是「已消费」而让路——这就是今天候选不关的原因。处理：`editor.keyboard-quit` 的命令入口在折叠选区**之前**调 `escapeRouter.quitTop()`（内部就是上面「⌃G 分支」的关闭部分，返回是否关了层）；关了层就直接返回，不折叠选区；没关层才走原有折叠。composer 的 `⌃G` 没有表内绑定（探针里它走兜底），不需要这一步，但要用场景钉住。MUST NOT 在 `KEY_BINDINGS` 里为 `Ctrl-g` 加第二条绑定。
- 不持焦的 hover 提示（`harness-ctx-pop`、`harness-eff-hint`、`harness-withdraw-preview`）归属 harness：焦点在 harness 内时随 ⌃G 关闭，焦点在编辑器时不受 ⌃G 影响（按 owner 过滤，无需特判）。
- 键位面板的捕获等待态：`bindings-panel.ts:859` 附近的「捕获等待态 ⌃G 不关」在 `bindPopupNav` 之前就地处理并 `stopPropagation`，登记为例外 2；单测钉住「捕获等待态下 router 没有关层」。
- 修饰键边界：`Ctrl+Shift+G`、`⌘G`、`⌥G`（跳转行）不是 `⌃G`。`goto-line.ts` 里 `⌥G` 的就地无操作保留，字面 `key === "g"` 判断删除，改走 router。

## 5. 焦点与被动关闭

- 持焦列表类的被动关闭用 `focusout`：`relatedTarget` 是浮层之外的节点时关闭且不抢焦点（`close(false)`）。`relatedTarget === null`（内容重建摘除持焦件、窗口失活）**不关**：harness 的菜单类浮层重建后靠 `pickRebuildFocus`（`harness-panel.ts:523`）保焦，null 关闭会与它冲突；窗口失活由既有的点击外部与 `blur` 路径处理。
- 快速打开、大纲、vault 切换器已有该行为（`quick-open.ts` 的 `focusout` 监听）；标签菜单、文件树菜单、harness 三个菜单类浮层新增。
- 主动关闭的焦点归还各面已有入口，本 change 不改；唯一的统一点是登记表里写明归还目标，矩阵场景逐个断言（见 §7）。

## 6. harness 的三个菜单类浮层

- 现状：`role="menu"`，项是 `button`（`menuitemradio` / 会话行里的恢复钮），`tabIndex` 为默认，打开后焦点留在 chip（探针读数）。
- 目标（「焦点即游标」）：打开后把焦点移到当前项（合并浮层取 provider 段的当前项；权限取当前档；会话取第一条历史），`↑`/`↓`/`⌃N`/`⌃P` 在可聚焦项间移动 DOM 焦点，`Enter` 触发项的 `click`（选定不自动关，既有裁决）。项的 `tabIndex` 改 `-1`（roving），`Tab` 离开浮层即被动关闭。合并浮层的三个分段在游标上是一条连续序列；effort 不支持时那一段整段 `aria-disabled`，`enabled` 跳过。
- 易错面：重建保焦（`harness/spec.md`「浮层可访问性」第二段）要求重建后焦点留在同一语义项；`setCursor` 走 `focus()` 与该逻辑天然一致，但要用场景覆盖「点选后重建 → 再按 ↓」。
- 会话浮层每行有「恢复」与「删除」两个钮（行内确认，`harness-panel.ts:12309` 一带）：游标只落在「恢复」钮上，删除钮不进游标序列，`Delete`/`Backspace` 的行为不变。

## 7. 键位提示与文案

- 带筛选输入框的四个浮层各有一行常驻提示：大纲 D86 已有（补 `⌃G`）；键位面板已有（补 `⌃N`/`⌃P`）；快速打开的 `.lumir-qo-hint` 是动态状态行（`quick-open.ts:777` 的 `setHint`），键位提示用**另一行**，不与状态行争用；vault 切换器新增一行。文案走 `文案-Copy.md`（zh / en 各一条，同一份键序描述，编号实现期分配）。
- **实现时的取舍（评审 r1 P3-7 改准）**：提示行文本是文案表里手写的整句（D86 / D692 / D1198 / D1199，zh 与 en 各一条）——不同浮层的附加键与措辞各不相同，用函数从 `keys` 拼句子会把动词（跳转 / 打开 / 切换 / 移除）也拼进代码里。防线反过来放在测试：登记表字段 `keys` 列出该浮层消费的键字形，矩阵场景断言「提示行里出现 `keys` 的每一项」，文案与登记表因此不会各说各的。

## 8. 登记表与门禁

```ts
// src/popup-registry.ts
export interface PopupEntry {
  id: string;                         // = registerEscapeLayer 的 id
  module: string;                     // 主模块（相对仓库根）
  kind: "list" | "candidate" | "non-list" | "pane";
  enter?: string;                     // list / candidate：Enter 的主动作
  cursorInit?: "first" | "marker";
  focusReturn: string;                // 主动关闭后的归还目标（文字，场景据此断言）
  hint?: { mode: "row"; selector: string } | { mode: "exempt"; reason: string };   // list / candidate 必填
  keys?: string[];                    // 该浮层消费的键（提示行读它）
  exceptions: Array<{ id: string; reason: string; test: string }>;
}
```

- **单测**（`tests/unit/popup-nav-registry.test.ts`，照 `scrollbar-registry.test.ts` 的静态扫描与「反向输入」写法，用 `typescript` 解析 `src/**/*.ts`）：
  ① 覆盖：每个 `registerEscapeLayer` id（含常量、`lightbox` 的 `escapeLayerId` 字段）在登记表里；
  ② 新鲜度：登记表每个 id 在源码里查得到；
  ③ 实现判据：`kind` 为 `list` / `candidate` 的模块 `import` 了 `popup-nav`，且去掉注释后不含 `Ctrl-N` / `Ctrl-P` 字面与 `activeIndex +` 一类自写下标运算（`popup-nav.ts` 与 `keys.ts` 自身除外）；
  ④ 声明判据：`hint` 必填且 `row` 的选择器在源码 / 文案里查得到、`exempt` 带非空理由；每条 `exceptions` 的 `test` 指向的文件存在；
  ⑤ pane 判据：`kind: "pane"` 的 id 恰是以 `"pane"` 登记的那些。
  反向输入：每条判据先造一个必须让它红的输入（漏登一个 id、删一个源码 id、把某模块改回手写 `Ctrl-N`、清空 `exempt` 理由、把 `harness-panel` 改成 `"popup"`），判红后恢复判绿，读数进证据。
- **视觉矩阵场景**（`tests/visual/scenes/popup-nav-matrix.spec.ts` + 开场函数模块 `popup-nav-openers.ts`）：本次探针（`probe.spec.ts`）的产品化——遍历登记表，对每个 `list` / `candidate` 浮层断言：七键序列轨迹中 `↑↓` 与 `⌃N`/`⌃P` 一致、到端钳制、`Enter`、`Esc` 与 `⌃G` 关闭且焦点落在登记的归还目标、焦点离开即关、组合期合成事件（`isComposing` 与 `keyCode 229` 两种）不移动不关闭且 `defaultPrevented === false`、提示行包含 `keys`；对 `non-list` 只断言关闭与归还；对 `pane` 断言 `⌃G` 不关。oracle 读 `aria-selected` / `aria-activedescendant` / 焦点，不读实现类名（`selector-contract.md` 证伪方式的口径）。登记表与开场函数双向对账。chromium 与 `webkit-realua` 两个 project 各跑一遍（缺陷在 WKWebView 的 keyCode 229 形态，合成读数不能代替真机）。
- 门禁入口：单测随 `pnpm test`；场景随 `scripts/gate.sh visual`；CI 的 `visual.yml` 结构层照跑（无像素断言）。

## 9. 迁移顺序（实现期）

先 helper 与 router（纯逻辑，单测先行），再逐浮层迁移，每迁一个跑该浮层既有场景 + 矩阵场景的那一行：quick-open → toc → vault-switcher → tab-menu → tree-menu → bindings-panel → link-suggest / skill-menu（候选类，改动最小）→ search / goto-line（只删 `⌃G` 就地判断）→ harness 三个菜单（最后，改动最大）。每个浮层一个提交，便于回退。

## 10. 与链接菜单的衔接

链接菜单的 requirement 在未归档的 change `align-link-activation-dec11`（`openspec/changes/align-link-activation-dec11/specs/activatable-elements/spec.md`「链接菜单」）。本 change 不 MODIFIED 它，只在 ADDED 合同里把 `link-menu` 列为持焦列表类成员并写一条登记场景。该 requirement 的键与焦点口径已满足合同：`↑`/`↓` 与 `⌃N`/`⌃P` 移动、`Enter` 执行、`Esc`/`⌃G`/`Tab`/焦点离开关闭、`Esc` 经层栈、主动关闭回发起处；合同补充的是组合期让路、登记表与共用 helper。两个 change 无 requirement 重名，归档无硬依赖。实现顺序上谁后实现谁对齐：本合同先落，链接菜单直接用 helper 并登记；链接菜单先落（手写导航），本合同实现期把它迁入 helper，登记表门禁会逼出这一步。ADR 0010 的普查场景遍历的是「内容里可激活元素」，与本合同的「浮层」是两个正交的登记表，互不包含。

## 11. 已知边界

- 组合期读数是合成事件，不是真实输入法；真机 WKWebView 的 `keyCode 229` 形态靠 `webkit-realua` project 与真机验收场景补。
- 提示行是新像素：快速打开与 vault 切换器的元素级基线需要更新；Alex 已预先授权，实现期直接更新，不再送他过目（仍核对含这些元素的整页基线，新旧截图留 `.local/`）。
- 设置面板里没有自绘下拉（`settings-panel.ts` 中 `select` / `listbox` / `combobox` 零命中），不在合同范围。
- 未实测的层栈成员（lightbox、quit-save-all-dialog、三个 hover 提示）由登记表单测枚举，矩阵场景实现期补开场函数。

- **spec 文字与实际层栈 id 的差异**：退出确认框在层栈里的 id 是 `quit-save-all-dialog`（`src/quit-dialog.ts` 的 `LAYER_ID`），spec delta 已改成实际 id（评审 r1 P3-9：delta 与 living 要可对账，不留到归档时手改）。登记表按「登记名 = 层栈 id」登记实际 id（机器才能对账）。

## 12. 备选方案（已考虑并排除）

- 在窗口级兜底里一把梭：监听 `⌃G` 并「关栈顶」。排除原因：pane 层同在栈里，composer 里按 `⌃G` 会收起整个 harness 面板；且编辑器作用域的 `keyboard-quit` 先消费，兜底在候选类场景里根本看不到事件。
- 把 `⌃N`/`⌃P` 等放进 `KEY_BINDINGS` 的 `popup` 作用域。排除原因：`⌃N`/`⌃P` 已被 `editor.cursor-down`/`up` 占用，表的「一个 token 一条绑定」不变量会在构造期拒绝（`toc-outline/spec.md:191-194` 已记）。
- 环绕式移动。排除原因：Emacs `C-n` 在末行停止，且 8 个现有实现与 `selector-contract.md` C7 都是钳制。
