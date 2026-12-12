# Design: add-image-reveal-and-cmd-enter-dec12

探针读数全文：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-image-reveal-and-cmd-enter-dec12/probe.md`（chromium 与真机同款 UA 的 WebKit 各跑一遍，读数 JSON 同目录）。

## 1. 探针结论（决定方案的读数）

- **`↑` / `↓` 只停在引用两端**：独占一段、紧贴段落、行中、`![[…]]` 四种形态，两引擎都只落在引用起点或终点，从不落进内部。严格重叠口径下两端不显露，所以纵向移动不会让图片行跳动。
- **并显的排版**：临时补丁（显露时不替换，改在引用末尾挂同一个 widget）下，原文单独占一行（top 276–294），图片排到下一行（top 305），宽 672px 与渲染态相同，行高 100 → 125（+25px，一行字）。行中形态行高不变（图片本就独占一个视觉行）。
- **套在链接里的图片**：单击弹链接菜单、`⌘`-点击打开链接，从不开大图（链接跟随在编辑器捕获段 mousedown 先判到外层链接，抬起时吞掉 click）。光标进入这种链接时整条链接显露、图片整张消失（链接分支在显露时 `return false`，不再访问图片子节点）。备忘 2「单击这张图会打开大图」的假设被推翻，Alex 据此裁「外层链接优先」。

## 2. 显露判据：严格重叠，与链接同一份

取 `touchesSource`（`src/preview/reveal-gate.ts`，M259 按压快照 + 选区形状裁剪）。不取强调范围的「含端点」：强调范围含端点是因为两端紧邻的都是隐藏定界符、caret 无处可放；图片引用的两端外侧是可见正文或行首 / 行尾，且探针证实纵向移动恰好停在两端，含端点会让每次 `↑` / `↓` 经过都跳一下。

## 3. 并显的实现：同一个 widget 换挂载方式

- 既有的四个构造（`buildStandardImage` 的三个出口、嵌入分支的 `ImageWidget`、无解析器的 `buildWikiEmbedWidget`）不动，仍然产出 `Decoration.replace`（替换装饰责任登记的站点不变）。
- 调用处多一个落装饰的小函数（单一实现）：未显露时照旧 `deco.range(from, to)`；显露且 widget 是 `ImageWidget` 时改推两条——原文区间一条 `Decoration.mark({ class: "cm-lp-image-source" })`，引用末尾一条 `Decoration.widget({ widget, side: 1 })`。提示类 widget（`AttachmentNoticeWidget`）不走并显。
- 排版不新增样式：`.cm-lp-image` 本就是 `inline-block` + `width: 100%`，挂在原文之后自然换到下一行。
- 套在链接里的图片：链接分支显露时（`touchesSelection` 为真、`return false` 之前）遍历该链接下的 Image 节点，对每张图调用同一个落装饰函数（显露态），widget 挂在**链接**末尾，所以整条链接原文在上、图片在下；表格 cell 里跳过（cell 里的标准图片本就不渲染）。
- **既有现象，不在本 change 范围**：套在链接里的图片在渲染态下，外层链接的 `↗︎` 尾标单独排到图片下一行（图片盒占满栏宽，尾标 widget 挂在链接末尾，只能换行）。基线 `d513c958`（本 change 开工前的 master）与本分支读数逐值相同：图片底边 359px、尾标顶边 379px、左缘 384px（`.local/missions/add-image-reveal-and-cmd-enter-dec12/06-markpos-base.log`）；本 change 只改显露态，渲染态的装饰路径未动。
- 改原文时跟随：`ImageWidget.eq` 比 `key`（解析后路径）与 `rawRef`（引用原文），任何一个变了 widget 就重建，所以改路径、改说明文字都会当场重建。

**代价（实测，tasks 4.3）**：进出显露态**不**重读字节——两引擎读数一致，打开后 1 次，光标走进引用、在引用内移动、移出引用都仍是 1 次（CM 按 `ImageWidget.eq` 复用了 widget DOM，读数 `.local/missions/add-image-reveal-and-cmd-enter-dec12/05-reveal-reads-{chromium,webkit-realua}.json`）。显露态下改路径会重建 widget、重读一次——这是「改原文时图片当场跟随」的直接后果，属于**渲染读取**，异步、不在键入路径上同步执行。只改替代文字（含 IME 组合输入）**不重建**（评审 r1 P3-3 起）：`ImageWidget.updateDOM` 在目标与引用钮在场性不变、且已是终态 `<img>` 时原地改 alt 与激活登记（`retargetImageActivation`），返回 true；加载中 / 占位态的文案也取自原文，照旧重建。初版实测「键入 1 字 +1、删 1 字 +1」是 updateDOM 之前的读数。放大查看不在这条路径上，`⌘⏎` / 单击打开遮罩前后读取计数不变的判据不受影响。

## 4. `⌘⏎`：链接先于图片，取图复用单击的句柄

`link.follow` 的 `followAt(pos)` 次序：

1. 链接（既有 `linkTargetAt`）：`src/preview/links.ts` 的 `linkOfNode` 向上找链接时遇到 `Image` 不再返回 null，而是继续向外找——套在链接里的图片因此判到外层链接（外层链接优先）。不在链接里的图片向上找不到 `Link`，结果照旧是 null。影响面：`standardLinkAt` 的唯一调用方是 `linkTargetAt`，后者同时服务 `⌘⏎`、`⌥⏎`（`hasMenuAt` / `menuAt`）与鼠标点击判定，三者因此一致取外层链接；鼠标在套链接图片上的结果本来就是外层链接（探针），不变。
2. 图片：`src/preview/links.ts` 新增 `imageRefAt(state, pos)`，给出光标处的图片引用区间（标准 `Image` 节点，或 `![[…]]` 的嵌入 span；`from <= pos < to`）。`src/preview/image-activation.ts` 新增 `openImageAt(view, ref)`：在编辑器 DOM 里找这条引用的终态 `<img>`——widget 的位置是 `from`（渲染态）或 `to`（并显态），且 `img.alt` 等于引用原文（区分首尾相接的两张图）——再交给 `wireImageActivation` 登记在这张 `<img>` 上的同一个 viewer 打开。找不到（加载中 / 失败 / 远程占位 / 行不在渲染视口 / cell 源码）即无操作。组合期（`view.compositionStarted`）无操作。
3. 都不是：无操作（既有）。

放大图因此是同一个 `<img>`、同一个 `src`；关闭后焦点交还走装配层既有的 `restoreFocus`（`focusActiveDocPaneEntry`，内部是 `focusPreservingReadingPosition`）。DOM 查找只在按 `⌘⏎` 时发生，不进文档打开与键入路径。

## 5. widget → 引用的反查（双击进入源码、⌘⏎ 取图）

初版按文本猜：先认「起点 = widget 位置」，再认「终点 = widget 位置」。评审 r1 P3-1 指出两张相同图片首尾紧贴时会认错（第一张的并显 widget 与第二张的渲染 widget 在同一位置 L，原文也相同）。现行判定（`image-activation.ts` 的 `sourceRangeOf`）不按文本猜，按 CM 的位置映射：取 widget 在父节点里前后两个边界的文档位置（`posAtDOM(parent, i)` / `posAtDOM(parent, i + 1)`；实测 `posAtDOM(wrap, n)` 对 widget 内部恒给起点，两种挂法读数相同、分不开）。

- 前后不同位 = 渲染态的 `Decoration.replace`，区间就是 [前, 后)；
- 前后同位 = 并显态的点 widget，源是挂载点之前、被选区触及（`touchesSource`，与装饰层同一判据）、挂载点（`imageRevealAnchor`：引用末尾或外层标准链接末尾，livePreview 落装饰用同一函数）恰为这里的那条引用。

两种都再核对一次原文（防陈旧 widget）。

## 5a. 强调里的图片（评审 r1 P2-1，编排方裁修法一）

强调范围显露（含端点相接、callout 内容行被触及）时强调分支 `return false` 剪掉整棵子树，Image / Link 分支都走不到——master 的 fix-emphasis-nested-inline-dec12 让强调里的图片在渲染态渲染之后，显露就退化成「图片换成原文」。修法：强调分支剪枝前对子树里的每张标准图片按显露态落同一份 `pushImageRef`（`revealImagesIn`，链接分支与强调分支共用；挂载位置取 `imageRevealAnchorOfNode`，套链接的挂在链接末尾）。表格 cell 里跳过（cell 里的标准图片本就保持源码）。

## 6. 表格全屏快照

快照是编辑器渲染 DOM 的深克隆。并显态下 cell 里 `![[…]]` 的原文是 `.cm-lp-image-source` 标记内的文本，`cleanSnapshot` 的摘除清单加上这个类，克隆里只剩图片。可激活元素配对在清理之前按 `.cm-lp-image img` 进行，不受影响。

## 7. 文案

D632「打开链接」→「打开链接 / 查看图片」（en「Follow link / view image」）；D302 绑定来由末尾补一句。改原条目文字，编号不变，没有调用点需要改（REVIEW.md「文案改号」条不触发）。

## 8. 登记表

- 可激活登记：编辑器图片 `cmdEnter` 由「不激活」改「查看」；`expectedOutcomes` 删掉编辑器图片 `⌘⏎` 的特例分支与理由注释；普查场景按登记值驱动（光标放进引用后按 `⌘⏎`），不改遍历逻辑。
- 替换装饰登记：`image-remote` / `image-local` / `wikilink-image` / `wikilink-embed-fallback` 的显露策略由 `always-rendered` 改 `selection-node`（锚点 `touchesSource`，备注写明「并显：撤下替换、原文可见、同一 widget 挂到引用末尾」）；提示类条目不变。人读版 `docs/specs/replace-widget-contracts.md` 同步。

## 9. 测试计划

新场景 `tests/visual/scenes/image-reveal-dec12.spec.ts`，chromium + webkit-realua：并显几何（原文在上、图片在下、宽度不变）、端点不显露、`↑` / `↓` 不显露、方言嵌入、改路径跟随、套链接图片的并显、快照不混入原文、`⌘⏎` 起点 / 内部 / 终点、无终态图片无操作（带正向对照）、套链接图片跟随外层链接、组合期不打开、打开不重复读字节、阅读位置（光标在视口外一屏以上、图片 DOM 仍在场）。单测：`imageRefAt` 与 `standardLinkAt` 的图片穿透。每条新断言做反向必红（`scripts/visual/mutation-check.sh`）。
