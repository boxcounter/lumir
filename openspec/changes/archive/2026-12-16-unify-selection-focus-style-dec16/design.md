# Design: unify-selection-focus-style-dec16

技术设计说明。节点 1 评审以 proposal.md 为准；本文记录落点、共用来源的形状、输入来源追踪与容易改坏的地方，供实现 worker 与归档评审对账。现状行号是起草时 worktree 的读数（`src/style.css` / `src/harness-panel.css` / `src/harness-panel.ts`），实现时以文件实际内容为准。

## 1. 落点：为什么写在 ui-design-system

- 全局视觉只归 `ui-design-system`：它已经承载「设计 token 层」「三主题与主题选择」「eink 降级规则」「chrome 表面与动效纪律」「视觉基线处置」。列表游标行与默认焦点框都是**跨 capability 的全局视觉口径**，放在这里不依赖某个具体浮层。
- 不写在 `toc-outline` / `vault-workspace`：那两处已经有「游标」相关条文，且它们关于「指针悬停游标行 MUST NOT 移除游标标记」的段落由另一个 change `popup-nav-pointer-cursor-dec16` 处理。把全局口径塞进某个具体浮层，会再造一个让其它浮层反向引用的「事实来源」。
- 不新立 ADR：这是一项视觉口径的收敛，不改跨切面架构或技术选型；按 [AGENTS.md](../../../../AGENTS.md)「只影响一个 capability 走 OpenSpec」的界线走 OpenSpec。
- 本 change 只 `ADDED` 两条 requirement，**不 MODIFIED 任何 living requirement**，因此也不动 `toc-outline` / `vault-workspace` 的悬停段落。按 lead 2026-12-16 裁定，「列表游标行的统一视觉与单一来源」只定义游标行的视觉，悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖；本 change 不对悬停作任何承诺。`popup-nav-pointer-cursor-dec16` 改的是 `keymap-commands` / `toc-outline` / `vault-workspace` 的三条 requirement；双方没有 requirement 重叠、没有基线先后依赖，**不构成有序链**，归档先后互不约束（对方原先把 `ui-design-system` 列为条件性后置 MODIFIED，前提是我方写有 hover 不变句；现已删除，无需再改本条 requirement）。
- 不是零行为变更，不能用 `.openspec.yaml` 的 `skip_specs: true`：视觉行为确实改变（游标行补齐、焦点框随输入来源变化）。
- 2026-12-16 节点 1 已批准（Alex 原话「按建议，批准。」）：既有组件自定 `:focus-visible` 样式也收编，但用一条 pointer 来源的高特异性全局压制规则实现，不逐条改写 56 处声明（§4.2）。

## 2. 现状读数

**列表游标行各写一份（`src/style.css`）**

| 面 | 现行选择器 / 行为 | 情况 |
|---|---|---|
| 大纲 | `.lumir-toc-item.is-active` | `--sel` 底 + `inset 0 0 0 1px currentColor` |
| 快速打开 | `.lumir-qo-item.is-active` | 同上（与大纲共用一条规则） |
| vault 切换器 | `.vault-row.is-active` | 同上；eink 还要给行内 5 个子元素（`.vault-dot` / `.vault-row-name` / `.vault-row-flag` / `.vault-row-sub` / `.vault-row-act`）单独写 `color: var(--sel-text)` |
| 文件树菜单 / 标签菜单 | `.ft-menu-item.is-active` / `.tab-menu-item.is-active` | 底 + 内描边；eink 另写前景 |
| wikilink 候选 | `.lumir-link-suggest-item.is-active` | 底 + 内描边；eink 另写前景 |
| 键位面板 | `.lumir-bindings-row.is-active` | **只有 `background: var(--sel)`，没有描边** |
| harness 会话浮层 | `.lumir-hp-sesspop-item` / `.lumir-hp-sesspop-history` | 只有 hover，没有游标 / 焦点样式 |
| harness 模型选择 / 权限浮层 | `.lumir-hp-selpop-item` / `.lumir-hp-permpop-item` | 只有 `.is-current` 选中样式；游标靠 DOM 焦点，没有游标行样式 |

- 全仓 `inset 0 0 0 1px currentColor` 在 `src/*.css` 只有 4 处（`src/style.css:2909 / :3073 / :3310 / :3570`），这也是「一份来源」要在收口时消掉的重复。
- eink 的 `--sel-text` 前景在 4 个面各写一组（含 `.ft-menu-item.is-danger.is-active` 与 vault 行的子元素清单）。
- 常驻当前项（`.is-current`）与游标行是两回事：`.lumir-toc-item.is-current` 与 `.vault-row.is-current` 也铺 `--sel` 但没有内描边，并另有字重 / ✓ 标记；它不在本条范围。

**harness 会话浮层的焦点链**

- `src/harness-panel.ts` 的 `focusMenuCursor`（约 7665 行）与 `bindMenuCursor`（约 7671 行）把 DOM 焦点当成游标：打开即 `focus({ preventScroll: true })` 当前项，`↑↓` 移动焦点，`Enter` 触发 `click()`。`.lumir-hp-sesspop-history` 是真实 `button`，所以默认焦点框还会出现在行本身上。
- `closeSessPop`（约 13188–13191 行）在收起后 `sessionButton.focus()`（`.lumir-hp-session`）。`src/harness-panel.css` 的 `.lumir-hp-session`（约 207 行）与 `.lumir-hp-sesspop-item`（约 301 行）都没有 `:focus` / `:focus-visible` 规则。
- WKWebView 会把这次程序化聚焦判成 `:focus-visible`（即使刚才是鼠标操作），于是会话名钮残留蓝框。这是不能只依赖引擎启发式的直接原因。
- 现有组件自定的 `:focus-visible` 规则有 56 行选择器，分布在 4 个样式文件（`src/style.css` 18、`src/harness-panel.css` 9、`src/settings-panel.css` 28、`src/workspace-tips.css` 1），代表形态是 2px `--accent` 描边（eink 另行覆盖）。

## 3. 列表游标行的共用来源

### 3.1 选型

| 备选 | 得 | 失 |
|---|---|---|
| A. 新增共用 class（如 `.lumir-list-cursor`），由 JS 在游标切换时 toggle | 语义最直白，新面只需记得加 class | 要动 8 个游标写入点；`is-active` 已是 DOM 契约（约 30 个测试文件引用它），双 class 会带来第二份「谁是游标」状态；focus 驱动游标的三个 harness 菜单还要另接 focus 事件 |
| **B. 共用选择器组（采纳）** | 一处声明；不新增 JS 状态；`is-active` 契约不动；focus 驱动的游标直接用 `:focus` 接上 | 新面要在同一个选择器组里登记；靠矩阵断言与评审提醒防止再抄一份 |
| C. 只加两个自定义属性（`--cursor-bg` / `--cursor-ring`），各面照旧引用 | 换值方便 | 各面的重复声明仍在，「一份来源」只剩取值；eink 前景仍各处写 |

**决定：B，一份共用选择器组。** 在 `src/style.css` 新建一段带显著注释的「列表游标行」区块，基底与 eink 各一条逗号选择器组，作为**唯一**的游标行样式来源。用逗号选择器组而不是把分支包进 `:is(...)`：`:is()` 的特异度取参数中最高的一个，会把原本较弱的游标选择器抬高；逗号组里每个选择器保留原来的特异度。

形状示意（确切清单以现行 `src/style.css` 与下面的成员表为准）：

- 基底组：`.lumir-toc-item.is-active`、`.lumir-qo-item.is-active`、`.vault-row.is-active`、`.ft-menu-item.is-active`、`.tab-menu-item.is-active`、`.lumir-link-suggest-item.is-active`、`.lumir-bindings-row.is-active`、`.lumir-hp-sesspop-history:focus`、`.lumir-hp-selpop-item:focus`、`.lumir-hp-permpop-item:focus`；声明 `background: var(--sel); box-shadow: inset 0 0 0 1px currentColor;`。
- eink 组：同一成员集合（以及 vault 行原有的 5 个子元素清单、会话行内时间读数 `.lumir-hp-sesspop-when`），声明 `color: var(--sel-text);`；原先散在各处的 eink 规则删除。
- 两组都带 `outline: none;`：游标行由底色 + 内描边表达位置，不再叠加第 4 节的默认焦点框（共用组特异度 > `:where` 兜底，所以能盖住那条 1px 外框）。游标行现有样式中没有 `outline`，这句是新声明，不改任何既有轮廓。
- `.is-current` 的现行规则保留；与游标行同列时游标行的底色胜出、当前项的 ✓ / 字重标记保留（与今天 TOC / vault 的共存规则同型）。**破坏性菜单项的例外**：按 2026-12-16 节点 1 裁决，`.ft-menu-item.is-danger.is-active` 的 `--danger-tint` 底色保留，只让它共享描边与 eink 前景。
- 模型 / 权限菜单按 2026-12-16 节点 1 裁决纳入（三个 harness 菜单都是「焦点即游标」），其持焦项与其余游标面共用同一来源。

### 3.2 harness 的三个持焦菜单用 `:focus` 接进来

`.lumir-hp-sesspop-history` 上没有 `is-active` 类（会话浮层的游标是 DOM 焦点，`focusMenuCursor` / `bindMenuCursor` 不改）；直接把 `:focus` 写进共用选择器组即可，不改 JS 的游标状态机，不新增 class，也不改「焦点即游标」的合同。注意只选恢复钮 `.lumir-hp-sesspop-history`，不要选中行内删除钮 `.lumir-hp-sesspop-del`（它不在游标序列里，键盘焦点框按第 4 节走默认兜底）。模型 / 权限浮层同理只选 `.lumir-hp-selpop-item` / `.lumir-hp-permpop-item`。

### 3.3 hover 规则不动

本 change 不改 hover 规则：不新增、不删除既有 `:hover` 例外。悬停与游标行的关系不在本条定义，归各浮层规格与 `keymap-commands` 统一导航合同管辖（另一 change `popup-nav-pointer-cursor-dec16` 负责改那里）。实现时只迁走游标行的声明，既有 `:hover` 声明原样留在原位置，不新增、不删除 `:hover` 规则；也不要把任何现状（例如某个面 hover 盖过游标）写成需要保持的契约或测试。

### 3.4 「一份来源」怎么验

- 计算属性矩阵（第 5 节）逐面读 `background-color` / `box-shadow` / `color`，断言与 `var(--sel)` / `inset ... currentColor` / eink `var(--sel-text)` 的解析值**逐面同值**，而不是只断言某一个面。
- 源码层：`inset 0 0 0 1px currentColor` 与游标行 eink 前景规则只留在共享块一处（评审按 grep 核对；视觉断言只认计算值，不读实现类名）。

### 3.5 实现偏差记录（2026-12-16，lead 已接受）

- **快速打开与 wikilink 候选两个成员用 `:where(...)` 降特异度**：共用块写作 `:where(.lumir-qo-item).is-active` 与 `:where(.lumir-link-suggest-item).is-active`，特异度 (0,1,0)，与 §3.1「逗号组保留原特异度」不同。理由：共用块只能放在 `src/style.css` 的一个位置，而迁移前各面「游标 vs 悬停」的胜负由源码次序决定——vault / 文件树 / 标签菜单 / 键位面板的游标规则排在 `:hover` 之后（游标胜），快速打开 / wikilink 候选排在之前（悬停胜）。共用块放在文件末尾保住前一类；后一类降到 (0,1,0) 后仍压过各自基底规则、但输给 (0,2,0) 的 `:hover`，悬停结果与迁移前逐值相同，满足「本 change 不改 hover」。
- **还原条件**：`popup-nav-pointer-cursor-dec16` 删除行级 `:hover` 后，这两处 `:where` 可还原为普通的 `.lumir-qo-item.is-active` / `.lumir-link-suggest-item.is-active`。
- **harness 两个菜单另登记 `.is-current:focus`**：`harness-panel.css` 后加载，其 `.lumir-hp-selpop-item.is-current` / `.lumir-hp-permpop-item.is-current`（(0,2,0)，`--accent-tint`）会压过同特异度的 `:focus`；共用块因此另列 `.is-current:focus`（(0,3,0)），让游标与当前项同列时游标底色胜出（spec「游标行与 `.is-current` 共存」）。
- **破坏性项底色例外移到共用块之后**：`.ft-menu-item.is-danger.is-active { background: var(--danger-tint) }` 原样保留（单份），只是挪到共用块之后，避免游标底色在次序上压过它。

## 4. 最近输入来源与全局焦点框兜底

### 4.1 追踪器（`src/input-source.ts`）

- 状态：`:root`（`document.documentElement`）的 `data-input-source`，值 `"keyboard"` / `"pointer"`；启动时（应用入口、UI 可交互之前）写初始值 `"pointer"`——还没有任何输入时按 pointer 处理，不画框。
- 监听：捕获阶段的 `keydown` → `"keyboard"`；捕获阶段的 `pointerdown` → `"pointer"`。用 window 捕获，保证在同一个 `keydown` / `pointerdown` 引发的焦点迁移、click 之前就写好（例如鼠标 click 的 pointerdown 早于关闭浮层与 `sessionButton.focus()`，键盘 `Esc` 的 keydown 早于把焦点还回按钮）。
- 只按修饰键（`Meta` / `Control` / `Alt` / `Shift`）的 `keydown` 不改来源（与 WICG focus-visible polyfill 同口径；2026-12-16 评审 r1 P3-1 采纳）：单按 ⌘ 看链接提示、⌃ 状态镜像不应让鼠标聚焦的按钮冒框；带修饰的普通键照常记 keyboard。
- 只用这两个事件，不用 `mousemove` / `click` / `focus` / `blur` 改来源；`keydown` / `pointerdown` 无论是否被 `preventDefault`、是否发生在输入框里都记（来源是「刚才用的是键盘还是指针」，与焦点落在哪无关）。
- 只写属性：MUST NOT `preventDefault` / `stopPropagation`，MUST NOT 移动焦点、改选区、改任何命令行为。
- 形态：一个可注入 target 的安装函数（返回 dispose 供单测）；在 `src/boot.ts` 或 `src/main.ts` 的最早入口调用一次，先于首屏交互。
- 无持久化（不写 config / localStorage）；重载后重新从 pointer 开始。

### 4.2 全局兜底与 pointer 压制（2026-12-16 节点 1 批准）

`src/style.css` 增加以下全局规则（形状示意；实际选择器名可按实现微调，但成员与特异性下限不变）：

- **keyboard 兜底（低特异性，`:where` 零特异度）**：`data-input-source="keyboard"` 时，对交互控件 `:is(button, a[href], summary, [role="button"], [role="option"], [role="menuitem"], [role="tab"], [role="switch"], [role="checkbox"], [tabindex]:not([tabindex="-1"]))` 中不在排除面内的 `:focus-visible` 元素（2026-12-16 实现期修订：原写 `:focus` + `[role]` / `[tabindex]` 全集，会给 `tabindex="-1"` 的持焦容器、面板根画框——首启 tips 整块外框即此；lead 判定为缺陷，收窄到交互控件且只认 `:focus-visible`；pointer 侧两条规则范围不变）声明 `outline: 1px solid currentColor; outline-offset: 1px;`。`:where(...)` 包住的整条选择器特异度为 0，所以任何组件既有的 `:focus-visible` / `:focus` 自定规则都压过它，兜底只服务**没有自定焦点样式**的按钮类控件；author origin 仍压过 UA 默认焦点环。
- **pointer 默认兜底（低特异性）**：同一组候选与排除条件下 `:where(:root[data-input-source="pointer"] ... :focus) { outline: none; }`，压掉 UA 默认焦点环。
- **pointer 全局压制（高特异性，收编既有自定样式）**：`:root[data-input-source="pointer"] body :is(button, a[href], summary, [role], [tabindex], [data-lumir-act]):not(input, textarea, select, [contenteditable]):not(.cm-content):not(.cm-content *):focus-visible { outline: none; outline-offset: 0; }`。

  特异性论证：`:root` (0,1,0) + `[data-input-source="pointer"]` (0,1,0) + `body` (0,0,1) + `:is(...)` 取最高参数 `a[href]` (0,1,1) + 三个 `:not(...)` 各 (0,1,0) + `:focus-visible` (0,1,0) = **(0,7,2)**。对 4 个样式文件去注释后的 53 个带 `:focus-visible` 的选择器逐条计算，现行最高为 **`(0,4,0)`**（`:root[data-theme="eink"] .lumir-block-trigger:focus-visible` 及同类 eink 覆盖）；(0,7,2) 高于全部，故不需 `!important` 即可压过任何既有自定 `:focus-visible` 描边，包括后加载的 `harness-panel.css` / `settings-panel.css` 里的规则。该规则只被 `:root[data-input-source="pointer"]` 门控，keyboard 来源下不命中，既有自定样式原样生效。
- 候选成员覆盖上述 53 个选择器里所有非排除目标：`button` / `a[href]` / `summary` / 带 `role` 或 `tabindex` 的可聚焦控件 / `[data-lumir-act]`。排除面 = `input` / `textarea` / `select` / `[contenteditable]` 与编辑器正文（`.cm-content` 及其后代，含编辑器内 `.cm-lp-block-scroll` / `.cm-lp-table-scroll`）；它们不受 keyboard 兜底与 pointer 压制改写。默认框只依赖 `data-input-source` 与 `:focus` / `:focus-visible` 的组合，不再以引擎的 `:focus-visible` 启发式是否成立作判据。
- 游标行不叠加：第 3 节的共享块带 `outline: none`（非零特异度），键盘打开会话浮层时游标行只显示游标行视觉、不出现额外 1px 外框；pointer 下共享块与压制规则都给 `outline: none`，无冲突。
- 鼠标关闭浮层后 `sessionButton.focus()`：pointerdown 已把来源记为 pointer → 若引擎误报 `:focus-visible`，高特异性压制规则把它压成 `outline: none`；无自定样式时 pointer `:where` 也保证无框。键盘关闭路径：keydown 记为 keyboard → 会话名钮无自定 `:focus-visible` → keyboard 兜底 `1px solid currentColor` + `outline-offset: 1px`。

#### 自定 `:focus-visible` 全量扫描（2026-12-16 实施合同）

- **数量与最大特异性**：4 个样式文件（`src/style.css`、`src/harness-panel.css`、`src/settings-panel.css`、`src/workspace-tips.css`）含 `:focus-visible` 的原文共 **56 行**；去注释后 **34 组规则 / 53 个选择器**。声明涉及属性：`outline` / `outline-offset` / `outline-color` / `color` / `opacity` / `visibility` / `display` / `background` / `transition-delay`。逐条扫描 **`!important`：0 处**。
- **排除面 11 个选择器**（不受压制，keyboard / pointer 都保持原值）：`.content-width-range-row input[type="range"]:focus-visible`、`.cm-lp-block-scroll:focus-visible`、`.cm-lp-table-scroll:focus-visible`、`.lumir-set-input:focus-visible`、`.lumir-set-select:focus-visible`、`:root[data-theme="eink"] .lumir-set-input:focus-visible`、`:root[data-theme="eink"] .lumir-set-select:focus-visible`、`.lumir-set-range:focus-visible`、`.lumir-set-naming-select:focus-visible`、`:root[data-theme="eink"] .lumir-set-naming-select:focus-visible`、`.lumir-set-mi:focus-visible`（共 11）。
- **被压制的 36 个选择器**：其余非排除选择器中写了 `outline` 的那些（含本来就 `outline: none` 的 `.lumir-link-menu-item:focus-visible`；含 `:root[data-theme="eink"] ...` 的 `outline-color` 覆盖）。验收：pointer 来源下 `outline-style` 为 `none`；keyboard 来源下各自原值（如 2px `--accent`、1px `--text-3`、eink 的 `#000` / `--text`）不变。
- **6 个只做显形 / 提色、不写 `outline` 的选择器**（不算焦点框，本轮不逐条压）：`.sidebar-divider:focus-visible::before`（opacity）、`.lumir-block-trigger:focus-visible`（opacity / visibility / color / transition-delay）、`:root[data-theme="eink"] .lumir-block-trigger:focus-visible`（background / color）、`.lumir-table-fs-wrap-trigger:focus-visible + .lumir-table-fs-tip`（display）、`.lumir-hp-copy:focus-visible`（opacity）、`.lumir-hp-withdraw:focus-visible`（opacity）。此外 `.lumir-hp-jumpbottom:focus-visible` 同时写 `outline` 与 `color`：`outline` 进压制面，`color` 保持。它们让键盘焦点时的操作钮 / 提示显形或提色，不是焦点轮廓；本 change 的「不显示焦点框」验收面 = `outline` 类声明。若将来要把这些显形也压掉，需另立 requirement。
- **`!important` 的例外处理**：本轮为 0 处，所以高特异性规则没有压不住的对象。若将来新增的 `:focus-visible` 声明带 `!important`，再高的特异性也压不住（author `!important` 胜出）；处理方式是回归该条声明——改成 `:root[data-input-source="keyboard"]` 门控或去掉 `!important`，并把它登记进扫描测试的例外表；扫描断言发现新的 `!important` 即判红，不得静默放过。全局规则本身不使用 `!important`。

### 4.3 不做什么

- 不改文本输入控件（`input` / `textarea` / `select` / `contenteditable`）与编辑器正文的焦点表现。
- 不改键盘导航、不改 `closeSessPop` 的焦点归还对象、不改 `focusMenuCursor` / `bindMenuCursor` 的焦点语义。
- 不逐条改写既有组件自定 `:focus-visible` 的声明文本；pointer 下由 §4.2 的全局压制规则压掉其焦点框，keyboard 下原样保留。不添加任何新 token 或色值。

## 5. 视觉保真

交互 demo：`.local/reviews/focus-cursor-demo/index.html`（本 worktree，绝对路径 `/Users/boxcounter/Code/Boxcounter/lumir/.agents/worktrees/dsh-7b2b5417-db0c/.local/reviews/focus-cursor-demo/index.html`；同目录 `cur-*.png` / `after-esc.png` 是留档截图）。demo 里可点击的控制面板是裁决界面的参照：本 change 采用 **`cur=A`（`--sel` 底 + 1px 内描边）与 `ring=neutral`（只在键盘操作时显示细框）** 的逐值口径。demo 的 `hov` 控件只作交互参照，不属于本 change 的合同——悬停与游标的关系归各浮层规格与 `keymap-commands` 统一导航合同（`popup-nav-pointer-cursor-dec16`）。

### 5.1 逐表面口径

| 表面 | 常态（既有规则不变） | 游标行（键盘游标） | 键盘焦点 | 指针操作后 / 鼠标关闭后 |
|---|---|---|---|---|
| 各列表浮层游标行（第 3 节成员） | 不变（现行底色 / 文字 / 圆角 / 内边距） | `background-color: var(--sel)`；`box-shadow: inset 0 0 0 1px currentColor`；eink 下 `color: var(--sel-text)`；**无**额外 outline | 同左（游标视觉即焦点标记） | 同左（游标视觉保留，无额外 outline） |
| 会话名钮 `.lumir-hp-session` | 不变（26px 标签钮，无边框，hover 出 `--hover`） | 不适用 | `outline: 1px solid currentColor`；`outline-offset: 1px` | `outline: none`（焦点在钮上但无框） |
| 其余没有自定焦点样式的按钮类控件 | 不变 | 不适用 | `1px solid currentColor`，offset 1px | `outline: none` |
| 已有自定 `:focus-visible` 样式的控件（如 2px `--accent`） | 不变 | 不适用 | 沿用它的自定样式（原样生效，如 2px `--accent`） | `outline: none`（被 pointer 全局压制规则压掉，含 eink 描边覆盖） |
| 文本输入类控件与编辑器正文（`input` / `textarea` / `select` / `[contenteditable]` / `.cm-content` 及后代） | 不变 | 不适用 | 既有样式，不套 1px currentColor | 既有样式，不被指针压制改写 |
| `.is-current` 当前项 | 既有 `--sel` / 字重 / ✓ 标记 | 与游标同列时游标底色胜出、标记保留 | 不适用 | 不适用 |

非 `outline` 的 `:focus-visible` 显形 / 提色声明（6 个只做显形 / 提色的选择器与 `.lumir-hp-jumpbottom` 的 `color`）不是焦点框，按 §4.2 的扫描清单保持原样，不在「不显示焦点框」的断言内。

**布局节奏**：零几何变化。`box-shadow` 是 inset，不占布局；`outline` + `outline-offset: 1px` 画在盒外，不改变行高、内边距、圆角、浮层宽高或位置。行内 padding / 行高 / `--r4` 一律不动。

**字层级**：零变化。游标行不新增字号 / 字重；会话行 eink 下前景随共用 eink 组取 `--sel-text`，其文字行与时间读数的既有字号不变。

**颜色**：只用既有 token——`--sel`、`--sel-text`、`currentColor`；零新色值、零新 token。light / dark 的前景不改（会话行使用其既有 `--text-2`）；eink 游标行的前景与该面既有的 `--sel-text` 前景清单沿用同源。

**动效**：不改任何 transition / duration；焦点框不引入动画或阴影。

**手感 / 审美**：焦点框观感、eink 游标行的可读性归 Alex 过目（不靠模型自评）；视觉基线 `--update` 属人肉裁决点，见第 6 节。

### 5.2 对账方式

验收按**并排截图观感一致**（demo 与实现并排看）加**计算属性断言**（第 6 节），不要求与独立 HTML demo 逐像素相等（字体度量与数据内容都不同）。

## 6. 测试、验收与基线

- **视觉计算属性矩阵**（`tests/visual/scenes/`，按 [tests/visual/README.md](../../../../tests/visual/README.md) 在文件头写 `// Guards: openspec:ui-design-system/列表游标行的统一视觉与单一来源` 与 `// Guards: openspec:ui-design-system/可聚焦控件的输入来源感知焦点框`）：逐面打开浮层、移动游标，读 `getComputedStyle` 的 `backgroundColor` / `boxShadow` / `color`，断言逐面同值；再读会话名钮在鼠标关闭路径与键盘 `Esc` 关闭路径下的 `outlineStyle` / `outlineWidth` / `outlineColor` / `outlineOffset`。断言只读计算值 / 可访问性状态，不读实现类名。
- **两个引擎各跑一次**：缺陷现场是 WebKit 的 `:focus-visible` 启发式，要把新 spec 加入 `tests/visual/playwright.config.ts` 的 `webkit-realua` `testMatch`（只改 chromium 等于没测真机风险分支）。
- **既有 `:focus-visible` 全量核对**：按 §4.2 清单扫描 4 个样式文件（56 行 → 34 组规则 / 53 个选择器）：pointer 来源下 36 个声明 outline 的非排除选择器计算 `outline-style: none`，keyboard 来源下恢复各自原值（含 `:root[data-theme="eink"]` 的 `outline-color` 覆盖）；11 个排除选择器在 keyboard / pointer 两种来源下都保持原值；6 个只有显形 / 提色的选择器不算焦点框、记录其非 outline 声明不受影响；并断言 `:focus-visible` 规则里没有 `!important`（当前 0 处，新增即判红）。
- **反向必红**：每条新断言先造必须让它 FAIL 的输入（游标底色改成别的值、去掉共享描边、把 pointer 态 outline 改回 UA 默认、把 keyboard 态改成 none、把 eink `--sel-text` 改掉、把某条既有自定 2px 描边在 pointer 下恢复、把某条排除的 input 压成 none），实测判红，恢复后判绿；两次读数留证据。没有反向实测的断言不算已验。
- **真机验收场景**（`scripts/acceptance`）：新增会话浮层游标 / 焦点场景，覆盖「鼠标点开并关闭 → 会话名钮无框」「键盘打开后 Esc 关闭 → 1px currentColor」「键盘开浮层时游标行是 `--sel` + 内描边且不叠默认框」。当前套件的断言形态读不了 `getComputedStyle`；按既有 `layoutProbe` / `quoteProbe` 的只读 dev-only 探针先例补一个只读样式探针（返回上述计算值，不改 DOM / 焦点 / 选区），另配 AX 的 `focused` 与截图读数；补 `COVERAGE.md` 与 `--check`。探针只在验收实例的 dev 入口注入。
- **门禁**：`scripts/gate.sh visual` 本地绿（照抄 `GATE RESULT` 原文行与退出码）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`；`bash scripts/docs-check.sh`（含 Guards 解析、归档对账与内置 lumir skill 一致性）。
- **视觉基线**：新增描边（键位面板、harness 菜单）与新的焦点框可能改变元素级 / 整页基线。任何 `tests/visual/baselines/**` 变化须先重截、并排过目、经 Alex 批准后才 `--update`；沿用「删 / 改 UI 后按 `git log -1 -- <png>` 核对含该元素的整页基线」的纪律（见 [tests/visual/README.md](../../../../tests/visual/README.md)）。
- **AI 入口**：本 change 无 AI 可见能力；`ui-design-system` 已在 `scripts/lumir-skill-exempt.json` 中豁免（理由：界面设计令牌与规范，开发者约束，与用户操作无关）。归档后仍跑 `node scripts/gen-lumir-skill.mjs --check` 确认生成物未漂移。

## 7. 风险与已知边界

- **自定 `:focus-visible` 的非轮廓显形 / 提色不在压制面**：6 个只写 `opacity` / `visibility` / `display` / `color` 等不写 `outline` 的选择器，以及 `.lumir-hp-jumpbottom` 的 `color`（见 §4.2 扫描清单）——它们不是焦点框，按原样保持。`!important` 当前扫到 0 处；若新增会压不住高特异性规则，由扫描断言判红并按 §4.2 的例外处理回归。
- **hover 规则不在本 change**：本 change 不改 hover 规则（不新增、不删除既有 `:hover` 例外）；悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖。不要把任何 hover 现状写成契约或保持不变断言。
- **`:focus` 命中范围比 `:focus-visible` 宽**：这是设计选择（由 `data-input-source` 而非引擎判定）。需在矩阵里覆盖 input / textarea / select / contenteditable 与编辑器正文不被兜底或 pointer 压制改写，以及 pointer 态任何可聚焦按钮类控件都无焦点框（含自定样式）。
- **捕获监听顺序**：必须 window capture（最外层）；若只挂冒泡，浮层的 `stopPropagation` 可能让来源没更新，鼠标关闭后仍显示框。
- **合成事件**：视觉测试里的 Playwright 键盘 / 指针事件会触发同一 capture 监听，断言可重复；真机验收以真实输入为准。