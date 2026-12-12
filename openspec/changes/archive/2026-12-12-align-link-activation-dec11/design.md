# Design: align-link-activation-dec11

## 1. 普通点击的分派

- 抬起判定沿用 `src/pointer-gesture.ts` 的 `pointerClickOutcome`：修饰键、位移、源会话三条照旧，结果从「导航 / 忽略」扩为「导航 / 菜单 / 忽略」。类别来自 `linkTargetAt` 的同一份判定，菜单路径不另做分类。
- 当前代码里外链在 mousedown 就 `return`（`src/link-follow.ts:444-446`），于是 CodeMirror 照常放光标并显露源码（ADR 0010 探针读数）。本 change 让外链 / 资产同样记录按压、在抬起时分派，并在抬起时恢复按下前的选区。
- 按压期显露取按压快照（既有 M259 口径），所以点击过程中链接不应显露。WKWebView 上是否零闪烁未验证，tasks 0.2 先做探针；不成立时退到「mousedown 在 `↗︎` 链接上 `preventDefault`、自行判拖拽」，代价是从链接上开始的原生拖选要自己实现。

## 2. 菜单的焦点与层

- 菜单打开即持焦（含鼠标打开），焦点在打开项。原因：`Esc`、`↑` / `↓` 必须立刻可用；编辑器选区已恢复为按下前，持焦不改选区。（补充点 2，待 Alex 确认。）
- 关闭走窗口级 Escape 层栈（`src/escape-router.ts`）登记一层，与全屏遮罩叠放时先关菜单。
- 监听挂在菜单与链接元素上，MUST NOT 挂容器级 mousedown `preventDefault`（REVIEW.md「标题栏 preventDefault」条）。

## 3. 修饰键与光标

- 手形依赖修饰键时需要一个全局修饰键状态（例：根节点上的 `data-mod-meta` / `data-mod-ctrl`，keydown / keyup / blur 维护），CSS 按状态切 `cursor`。⌘ 按住变箭头的成因先由 tasks 0.1 探针定位，若是 WebKit 原生行为覆盖了样式，修法与本节方案可能不同，结论写回本节。

## 4. 视觉保真（原型：`.local/reviews/dogfood-dec11/adr/link-menu-prototype.html`，截图 06–11）

- **布局节奏**：菜单锚在渲染态链接下方 6px，左缘对齐链接左缘；越出面可视区时翻到上方，左右钳在面内。宽度内容驱动，下限 240px，上限约 26em（与 harness 模型选择浮层同上限）。
- **卡片样式**：底 `--preview-bg`、1px `--border`、`--r8` 圆角、`--shadow-raise`、内边距 `--sp-2`；eink 边 1.4px、无阴影。目标行与项之间一条 hairline（`--border-soft`，eink 为 `--border`）。
- **字层级**：目标行等宽字、`--fs-meta` 档、正文色，完整显示并按字符换行；项为 `--fs-meta` 档、`--text-2`，hover / 当前项转 `--text`；直达提示（`⌘`-点击字形）在打开项行尾，`--text-3`。
- **状态**：hover / 当前项 `--hover` 底、`--r4` 圆角；eink 当前项 `--sel` 底 + `--sel-text`。打开 / 关闭不加动效（与 harness 浮层一致）。
- 对账方式：实现截图与原型截图并排，观感一致即可，不追逐像素（workflow「视觉保真」节）。

## 5. 实现记录（chromium 层已验，真机项见 tasks 0.1 / 0.2 / 1.4 / 5.2）

- **选区恢复的时序**（§1 的落实）：按下时记 `view.state.selection`，不 preventDefault；CM 在按下那一拍把光标放进链接，
  按压窗口（M259）使显露判据取快照，屏幕上链接不动。抬起时不在 view.dom 的捕获段立刻恢复——CM 挂在 document 上的
  mouseup 在「点在已有选区内」时会重新落点、window 上的监听负责关按压窗口。改为在捕获段往 window 冒泡段**追加**一个
  一次性 mouseup 监听（排在已登记监听之后），同一个事件任务内「恢复选区 + 弹菜单」，不会有一帧显露态上屏；
  `setTimeout(0)` 兜底保证事件被中途截停时选区仍被恢复。这是 chromium 层的结论；WKWebView 的合成时机未验证
  （tasks 0.2，探针 P3）。拖拽（位移超过点击抖动）不经这条路径，原生选段保留。
- **「按压」对三类一视同仁**：应用内笔记 / 纯锚点 / ↗︎ 类都记按压，抬起时按 `pointerClickOutcome` 的结果分派
  （"follow" / "menu" / "ignore"）；纯锚点与菜单同样需要恢复选区（spec：链接 MUST NOT 停在源码显露态）。
- **菜单持焦**：焦点在项上（`.focus()`，项 `tabIndex=-1`，容器 `tabIndex=-1` 以便在目标行选字时焦点留在菜单内）；
  当前项 = 焦点项，类 `is-current` 表达。被动关闭只认「焦点移到菜单外的节点」与「菜单外的 mousedown」，不在
  `relatedTarget` 为空时猜（窗口失活 / 点不可聚焦处交给 mousedown 兜底）。
- **与 popup-nav 合同的接口**：`linkMenuIntent` / `moveCursor` 是零 DOM 纯函数，就是 `popupNavIntent` / `moveCursor` 的替换点；
  层栈 id `link-menu`（`LINK_MENU_LAYER_ID`）与合同登记名一致。
- **外观**：`cm-lp-link-inert` / `cm-lp-wikilink-inert` 由装饰层按「有没有解析基准」（`ctx.currentFilePath()`）加，
  与激活路径的 `resolveBase` 同源；⌃ 按住由 `src/modifier-state.ts` 镜像成根上的 `data-mod-ctrl`。**⌘ 不镜像**：
  `src/` 里没有任何按 ⌘ 改光标的代码，成因未定位，没有消费者的状态不先声明（REVIEW.md「值或开关声明了却没有消费者」条）。
- **切换语义（lead 2026-12-12 裁定）**：菜单开着时再普通点击同一个链接 = 关闭。菜单外的 mousedown 先把菜单被动关闭，随后抬起会把它又弹开——净效果菜单还在。做法：link-follow 在 window 捕获段（先于 link-menu 的 document 捕获监听）读一次「按下前菜单开的是哪个链接」（请求的 `key` = 类别 + 显示文本区间），与被点链接相同则这次点击只关不开（失焦恢复选区后走 `focusPreservingReadingPosition` 交还焦点）；不同则照常在新链接处弹出。
- **取号**：文案 D1173–D1182（D1169 已是 master 上的图片卡读屏名，D1170–D1172 留空；eink 分支取 D1183–D1186）；复制失败复用 D155。
- **评审 r1 的修复（P2-1 与裁定的 P3）**：① harness 外链 / 路径链接按住 ⌃ 的 `cursor` 写**显式值** `default`——`auto` 由引擎按「指针压在链接上且不可编辑」选形状，带 href 的 `<a>` 仍是手形，断言钉计算值等于 `default`；② 面内滚动（document 捕获段的 `scroll`）且链接锚点相对打开时移动超过 1px（或锚点已被移除）时让菜单被动关闭——锚点未动的过期滚动事件（如 scrollIntoView 先完成、事件后到）不关，焦点还在菜单里时才归还发起处（否则焦点落 body、键盘悬空），焦点已在别处则不抢；③ 路径链接：⌃-点击让开，Enter / ⌘⏎ 打开，⌥⏎ / ⌃⏎ / ⇧⏎ 不打开（仍 preventDefault 以免 `<button>` 原生 Enter 变成点击）；④ `link.actions` 的命中闸排除焦点在 `.lumir-harness` 内的情形（只读面元素自己处理，不读编辑器选区）；⑤ `modifier-state` 先比较再写根属性。
- **视口跳段修复（Alex 2026-12-12 真机手感验收发现）**：菜单关闭后视口被拽回视口外的旧光标，两层根因——① 交还焦点用了裸 `view.focus()`；② 普通点击抬起时编辑器仍持焦就把选区恢复为按下前的旧光标，CM 把视口外的选区写进原生 DOM 选区，菜单接管焦点后它残留，编辑器下次被任何路径聚焦时 WebKit 为揭示它拽回视口。修法：弹菜单路径在 mouseup **先 `contentDOM.blur()` 再恢复选区**（失焦期间 CM 不写 DOM 选区），`restoreFocus` 改走 `focusPreservingReadingPosition`；复现与消融见 `tests/visual/scenes/link-menu-viewport-dec11.spec.ts` 与 `.local/missions/impl-align-link-activation-dec11/viewport-jump.md`（REVIEW.md 第 29 条）。
- **留给 Alex 手感的一项（r1 P3-3，不改）**：双击外链时，第一下弹出菜单、第二下按下时被动关闭它，原生双击选词照常——菜单会闪一下（chromium 实测一帧到几百毫秒）。若觉得碍眼，可在弹出前看 `detail` 或延后到双击间隔之后再弹。

