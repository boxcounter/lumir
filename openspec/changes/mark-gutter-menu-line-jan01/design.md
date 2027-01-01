# Design: mark-gutter-menu-line-jan01

## 1. 标记怎么挂上去

CodeMirror 的 gutter 元素随视口 / 高度变化被复用，`GutterElement.setMarkers` 每次同步都整串重写 `className`
（`@codemirror/view` dist/index.js 的 `class GutterElement`）。因此不能直接给行号 DOM 加 class——下一次滚动或重排就会被抹掉。

做法与 `highlightActiveLineGutter()` 同一条通道：`src/gutter-menu-mark.ts` 定义一个 StateField（`RangeSet<GutterMarker>`，
至多一项，随文档改动映射），经 `gutterLineClass.from(field)` 提供。marker 只有 `elementClass = "lumir-gutter-menu-target"`，
不带 `toDOM`，不替换行号数字。字段随 `lineNumberGutterExtensions()` 一起装卸（gutter 不在场时没有菜单，也没有要标的格）。

## 2. 在场期的唯一真源

- 装：`src/editor.ts` 的 gutter `contextmenu` 处理器调 `gutterCopy.open(...)`，端口返回 `true`（菜单真的弹出）后才派发
  `setGutterMenuTarget.of(block.from)`。无路径 ⇒ 空项集 ⇒ 不弹菜单 ⇒ 返回 `false` ⇒ 不标（否则标记没有关闭信号）。
- 卸：请求携带 `onClose`；`src/gutter-copy-menu.ts` 的 `teardown` 是所有关闭路径（执行项、Esc / ⌃G、点菜单外、焦点移出、
  被下一次 `open` 替换）的公共出口，它在最后调 `request.onClose()`，编辑器派发 `setGutterMenuTarget.of(null)`。
- 替换顺序：新右键时 `open` 先 teardown 旧菜单（清旧标记），返回后编辑器再标新行，所以新标记不会被旧的 `onClose` 清掉。
- 事务：只带一个 effect，加 `Transaction.addToHistory.of(false)`；不改文档与选区、不带 `scrollIntoView`。
- 文档变化（评审 r1 P3-1，编排方裁定）：菜单复制的行号在右键时锁定。菜单开着时文档一变化，锁定行号与屏幕内容就对不上，所以菜单直接关闭、标记清除，不让标记跟着内容挪。两层：字段遇 `tr.docChanged` 清空（后台会话只换代 state 时也成立）；编辑器记下菜单所属会话，在前台 updateListener 与后台 `reloadSession` / `applySessionChanges` 三处发现它的文档变了就在微任务里调端口 `close()`（CM 更新过程中不能同步派发事务、移动焦点）。
- 会话：回调捕获右键时的会话。关闭时它若已退到后台，只换代 `session.state`（与 `reconfigureGutter` 同一分流）；
  已不属于本实例时不动。

## 3. 颜色取舍（视觉保真）

| 候选 | 理由 / 读数 | 结论 |
|---|---|---|
| `--hover` | 当前行行号与指针悬停都是它；右键的往往就是当前行，同值等于没有反馈 | 否 |
| `--sel` | 与文件树菜单作用行同 token，但 gutter 承载面不同：light 下压 `--frame` 对比 1.12:1、压当前行底色 1.04:1 | 否（light 看不出） |
| `--sel-band` | 三主题压承载面与当前行底色都可辨（下表）；已有 chrome 消费先例（标签短暂高亮 `.tab.is-flash`） | **采用** |

`--sel-band` 的 WCAG 相对亮度对比（按 `src/style.css` token 值计算，半透明值先合成到承载面）：

| 主题 | 承载面 | vs 普通行号格 | vs 当前行行号格（`--hover` 叠加） |
|---|---|---|---|
| light | code：`--frame` | 1.57 | 1.45 |
| light | md：`--content-bg` | 1.70 | 1.56 |
| dark | code：`--frame` | 2.04 | 1.79 |
| dark | md：`--content-bg` | 2.06 | 1.78 |
| eink | 白 | 1.96 | 1.72 |

文字取 `--text`（与当前行行号同档）。选择器 `.cm-gutterElement.lumir-gutter-menu-target` 比 `.cm-activeLineGutter` 多一个类，
两者同在一格时确定性胜出。只改 `background-color` 与 `color`，不改盒几何。

## 4. 验证

- 单测：字段语义（至多一格、映射、零副作用事务、越界钳制、经 `gutterLineClass` 提供）。
- 视觉场景（chromium + webkit-realua）：五条关闭路径、当前行、换行右键、滚动后仍在同一源行、三主题 × 两模式计算底色 = `--sel-band`
  且与普通 / 当前行可辨、盒几何不变、撤销只撤键入。
- 真机场景 1375：WKWebView 下右键后该格与相邻普通格像素异色，Esc 后同色。