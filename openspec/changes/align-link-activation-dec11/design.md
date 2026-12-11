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
