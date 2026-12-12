# Design: fix-activatable-deviations-dec12

## 1. 共用判据（`src/pointer-gesture.ts`）

现状：编辑器链接走 `pointerClickOutcome`（带文档会话身份，只读面用不上）；`createLinkEl` 与 `src/table-fullscreen.ts` 的遮罩委托监听各自内联位移判据。本 change 在同一文件增两个纯函数，不带 DOM，可单测：

- 点击判据：入参是按下记录（`{ x, y } | null`）与抬起事件的投影（`clientX` / `clientY` / `detail` / `button` / 四个修饰键）；出参 `plain`、`cmd`、`ignore`。规则：`button !== 0` 或 `⌃` / `⇧` / `⌥` 任一在场，`ignore`；`detail !== 0` 且有按下记录且位移超过 `CLICK_JITTER_PX`，`ignore`；`detail === 0`（键盘合成的 click，坐标 0,0）不判位移；否则 `metaKey` 为真给 `cmd`，否则 `plain`。`cmd` 与 `plain` 分开返回，因为外链要把 `cmd` 走直达、其余类别两者同结果。
- 键盘判据：入参是键事件投影；`Enter` 无修饰或仅 `⌘` 为激活；`Space` 无修饰为激活（只有原生 button 需要，调用方自己决定要不要用）；其余一律不激活。路径链接现有的 keydown 分支（`src/harness-panel.ts:2279-2287`）就是这条规则的既有实现，抽出来即可。

调用方的接法：

- `createLinkEl`（外链）：`plain` 弹菜单、`cmd` 直达，行为不变；位移与修饰判断从内联改为调判据。
- 表格全屏遮罩的委托监听：`plain` 走 `primary`、`cmd` 走 `direct`；它另有「非折叠选区」判据与按下时的选区快照，仍留在原处（那是快照面特有的，判据只管位移与修饰）。
- `createPathLinkEl`、缩略图、摘录卡片：按下时记 `{ x, y }`（元素级监听，仅记录，不改既有的元素级 `mousedown` preventDefault），`click` 里调判据，非 `ignore` 才激活。

为什么不直接复用 `pointerClickOutcome`：它的 `GestureStart` 要求 `session` / `path`（文档身份），只读面没有这两样；强塞假值会让判据的入参失去含义。两个函数共用同一个 `CLICK_JITTER_PX` 与同一套修饰键规则；实现时把修饰键规则抽成两者共用的内部函数，避免在同一文件里出现两份。

## 2. `⌃`-点击的事件陷阱

macOS 上 chromium 把 `⌃`-点击当作次级点击，只发 `contextmenu`，不发 `click`（普查报告的探测手法：真 `⌃` 点击加补发带 `ctrlKey` 的合成 `click`）。WKWebView 的行为未必相同。因此：

- 实现上，`click` 监听里显式判 `ctrlKey`，不依赖浏览器是否派发（规格已写：「MUST NOT 依赖浏览器是否为 `⌃`-点击派发 `click`」）。
- 测试上，`⌃`-点击用「真 `⌃` 点击 + 补发带 `ctrlKey` 的合成 `click`」两步，只发真点击会得到「什么都没发生」的假绿（REVIEW.md「断言等价于子串，没有区分度」同族）。

## 3. 三处元素的实现要点

| 元素 | 改什么 | 不改什么 |
|---|---|---|
| 缩略图（`createImageCardEl`） | `mousedown` 里记按下点（保留 `preventDefault`）；`click` 里调点击判据，`ignore` 不放大；加 `keydown`：`Enter` 带 `⌥` / `⌃` / `⇧` 时 `preventDefault` 并不放大，`Space` 保持原生 | `stopPropagation`、`openImageFromThumb` 的结构性保证（无 `data-thumb-url` 无入口）、焦点归还 |
| 摘录卡片（`createCardEl`） | composer 与 transcript 两态的 `click` 都过判据；transcript 的 `keydown` 改为：`Enter` 无修饰或仅 `⌘`、`Space` 无修饰才跳回 | 跳回出口（`quoteJumpHandler` / `jumpToMessageQuote`）、`×` 的 `stopPropagation`、composer 卡片的 `mousedown` preventDefault |
| 路径链接（`createPathLinkEl`） | 加按下记录；`click` 里调判据（替换只判 `ctrlKey` 的一行）；keydown 改调键盘判据 | 元素级 `mousedown` preventDefault（保焦点在 composer）、`pathLinkActivators` 登记（快照克隆靠它） |

摘录卡片的拖拽场景要分清两种：composer 内的卡片 `mousedown` 被拦，只会有位移判据起作用；transcript 内的卡片没拦 `mousedown`，用户可以在摘录文字上拖选，松开时 `click` 照发，位移判据与「起止都在卡内」是它唯一的挡板。选区本身不另加判据（与外链口径一致：外链只看位移）。

## 3.1 快照里的 `⌥⏎`（lead 追加）

快照遮罩根的 keydown 对任何 `Enter` 变体都 `preventDefault`（挡原生 button 激活与窗口级分发器），再按共用键盘判据分派：`plain` 走 `primary`，`cmd` 走 `direct`，`alt` 走新增的 `"alt"`。`alt` 的消费规则是「只有 ↗︎ 类弹链接菜单」：

- 编辑器快照：`activateSnapshotLink` 在 `gesture === "alt"` 且目标不是外链 / 资产时 **先于** 「应用内跳转先收遮罩」返回 false（遮罩不收）；是 ↗︎ 类时与 `primary` 同一个菜单（只读面无「编辑链接」项）。图片克隆对 `alt` 放过。
- harness 快照：外链克隆弹 `openLinkMenu`，路径链接克隆对 `alt` 放过（不收遮罩）。

登记表里这两个面的外链与资产登记 `altEnter` 由「不激活」改为「弹出链接菜单」。

## 4. 外观

`src/harness-panel.css` 已有：

```
:root[data-mod-ctrl] .lumir-hp-link,
:root[data-mod-ctrl] .lumir-hp-pathlink { cursor: default; }
```

加两个选择器：`:root[data-mod-ctrl] .lumir-hp-qc-thumb[data-thumb-url]` 与 `:root[data-mod-ctrl] .lumir-hp-qcard:not(.lumir-hp-imgcard)`。值写显式 `default`，不写 `auto`（评审 r1 P2-1 的结论：`auto` 在两个引擎里仍给手形）。特异性要高于 `.lumir-hp-qc-thumb[data-thumb-url]` 与 `.lumir-hp-qcard` 的既有规则；`:root[...]` 前缀本身已高一档。composer 卡片里的 `×` / `@` 钮有自己的 `cursor`，是控件，不被这条规则覆盖。

## 5. 登记表与普查（`tests/unit/activatable-registry.ts`）

以第 3 环合并后的文件为底稿，改三类元素的声明（手势词表见该文件，`INERT` 为全部不激活）：

| 登记 | 手势 | 现值（实况） | 改为 |
|---|---|---|---|
| harness 图片卡 · 已加载的缩略图 | `ctrlClick` | 查看 | 不激活 |
| | `drag` | 查看 | 不激活 |
| | `cmdEnter` | 不激活（旧 src 探针实测不放大：产品缺口，见第 3 节缩略图与第 7 节） | 查看 |
| | `altEnter` | 不激活 | 不变 |
| | hover `ctrl` | zoom-in | 非手形 |
| 摘录引用卡片 · 摘录回指卡片 | `ctrlClick` | 跳回 | 不激活 |
| | `drag` | 跳回 | 不激活 |
| | `altEnter` | 跳回 | 不激活 |
| | `cmdEnter`、`enter`、`cmdClick`、`click` | 跳回 | 不变 |
| | hover `ctrl` | pointer | 非手形 |
| harness 正文 / 工具卡片 · 路径链接（文件、目录） | `drag` | 已开切到否则新标签 / 文件树定位 | 不激活 |
| | 其余 | 不变 | 不变 |

改完后 `note` 字段里「规格未定义修饰键差异」一类的实况说明改写为合规说明。

新增的一致性核对放在注册表单测里（不动普查场景）：遍历 `REGISTRY` 的元素登记，`ctrlClick` 与 `drag` 必须是「不激活」；`altEnter` 必须是「不激活」，唯一例外是值为「弹出链接菜单」的 `↗︎` 类。文件末尾按先例造三个必须判红的反向输入（把任一登记的 `ctrlClick` / `drag` / 非 `↗︎` 的 `altEnter` 改成别的值）。

普查场景读登记值驱动实测（按声明执行 `⌃`-点击、拖拽、`⌘⏎`、`Enter`、`⌥⏎` 并核对桩记录与 hover 三态），所以登记一改，场景就按新口径判；本 change 不改场景的遍历逻辑。唯一要核对的是普查的拖拽与 `⌃`-点击手法本身会不会在未修版本上读到「激活」，这在 tasks 1.2 里用未修版本验证（普查必须先红，修完转绿）。

`⇧` / `⌥`-点击不在登记表手势词表内，不进普查；由新视觉场景直接覆盖。

## 6. 风险

- **`mousedown` preventDefault 的位置**：三类元素现有的 `mousedown` 拦截都在元素上，本 change 只在同一监听里加记录，不上移到容器（REVIEW.md「标题栏 preventDefault」条）。
- **WebKit 与 chromium 的 click 目标差异**：起点在元素内、终点在元素外的手势，`click` 派发在两者的最近公共祖先上，不在元素上，所以元素监听天然不触发；起止都在元素内的拖拽才会触发，位移判据只需管这一种。失败测试要两个方向都有：元素内拖拽（修前红）与元素内起、元素外止（修前后都绿，防止判据写偏）。
- **缩略图 `Enter` 的原生激活**：原生 button 在 `keydown`（`Enter`）或 `keyup`（`Space`）触发合成 click，是否带修饰位两个引擎可能不同（旧 src 实测：缩略图 `⌘⏎` 在 chromium 里根本不合成 click）。方案是 `keydown` 里对所有 `Enter` 变体显式 `preventDefault`，无修饰与 `⌘` 由处理器直接放大，其余不放大，与路径链接既有做法一致，不依赖合成 click 是否带修饰位。带修饰的 `Space` 不在 ADR 手势表内，不处理。
- **视觉**：无新像素。没有原型，「视觉保真」一节不适用。
