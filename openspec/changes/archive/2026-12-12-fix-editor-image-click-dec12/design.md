# Design: fix-editor-image-click-dec12

## 1. 手势判据：只用一份

编辑器图片的点击走 `src/pointer-gesture.ts` 的 `elementClickOutcome`（harness 缩略图、路径链接、摘录卡片、快照遮罩已在用）：`mousedown` 记按下点，`click` 里判——非主键、`⌃` / `⇧` / `⌥` 任一在场、位移超过 `CLICK_JITTER_PX`（4px）都 `ignore`；本 change 补一条 `detail ≥ 2 → ignore`（双击的第二下）。`plain` 与 `cmd` 都放大（ADR 手势表：`⌘`-点击对「其余」类别同主动作）。不另写位移或修饰键判断（REVIEW.md「同一语义两处真源」条）。

没有选编辑器链接用的 `pointerClickOutcome`：它要求文档会话身份（`session` / `path`），图片点击不会换文档；与 harness 同形的 `elementClickOutcome` 才是同一份判据的只读 / 元素版。

用 `click` 而不是链接那样的 `mouseup`：链接在 mousedown 时 CM 会把光标放进链接并重排，click 不一定派发；图片的 `mousedown` 被 `preventDefault` 且 CM 对 widget 内事件 `ignoreEvent`，选区与 DOM 都不变，`click` 稳定派发。`mousedown` 的 `preventDefault` 保留（理由：原生 caret 滞留在被替换的 widget DOM 上，装饰重建后落点跳变；与公式 / mermaid widget 同款）。

IME：组合期（`view.compositionStarted`）不放大——放大把焦点交给遮罩，会打断组合。判据取 `compositionStarted`（`inputState.composing >= 0`）而不是 `composing`（`> 0`，要到首次 DOM 变更才为真）。

## 2. 双击怎样与单击共存

单击就放大，意味着双击的第一击已经把遮罩打开，第二击的 mousedown / mouseup 落在遮罩上，到不了图片自己的监听；遮罩自己的「点击遮罩关闭」「遮罩内双击图片关闭」会把它吃掉，于是图片上的 `dblclick` 永远不会触发。

候选：

| 方案 | 做法 | 代价 |
|---|---|---|
| (a) 延迟打开 | 单击等一个双击间隔（约 0.3–0.5s）没有第二击再放大 | 每次单击放大都慢一个间隔；Alex 要的是「单击打开」，慢半拍会被当成卡顿 |
| (b) 图片上监听 `dblclick` | — | 不可行：见上，事件到不了图片 |
| (c) 单击立即放大，第二击在 window 捕获段升级（采纳） | 遮罩由这张图的单击打开后，window 捕获段 mousedown 判「无修饰主键、`detail` 2、与第一击相距 ≤ 4px」，成立则 `preventDefault` + `stopImmediatePropagation`（遮罩收不到），收起遮罩、放光标 | 双击时遮罩会在第一击后闪现约一个双击间隔（约 100–250ms）再收起。这是「单击立即放大」与「双击进源码」共存的固有代价；手感归 Alex（见真机场景 222g 的截图留证） |

采纳 (c)。判据是纯函数 `isDoubleClickUpgrade`（单测钉死各边界）；监听惰性安装（第一次放大时才挂到 window），文档打开与键入路径零新增工作（ADR 0002 §6）。任何 `detail` 不是 2 的 mousedown 都清掉「刚由单击打开」的记录，免得几秒后在同一位置的另一对连击被误当升级。大图关闭（四条路径）经遮罩的 `onClose` 也清记录。

升级后的顺序：先放光标（选区落进视口内），再 `lightbox.close("image")`（交还焦点，既有 `focusPreservingReadingPosition`），最后对这张图所在的编辑器再 `focusPreservingReadingPosition`（分栏时目标 pane 不一定是活跃 pane）。选区先落进视口，聚焦时没有视口外的陈旧选区可揭示（REVIEW.md「浮层 / 菜单关闭后交还焦点」条的第二层成因）。

## 3. 进入点

`ImageWidget` 的 DOM 在 CM 里对应整个引用区间 `[from, to)`（`![alt](path)` 或 `![[file]]`，`to - from = rawRef.length`）。进入点取按下位置所在的一侧：图片左半 `from + 1`，右半 `to - 1`（`imageSourceEntry`）。依据：方向键从起点右移的第一步到 `from + 1`，从终点左移的第一步到 `to - 1`，双击进入与方向键进入落在同一位置；探针读数（chromium，合成 fixture）：光标放在区间内部各位置时 `.cm-lp-image img` 数不变（图片仍渲染），方向键右移四步光标依次 163→166。取位置用 `view.posAtDOM(wrap)`，并核对文档里该区间的文本等于 `rawRef`（不等说明 widget 已陈旧，不动选区）。

## 4. 外观

`.cm-lp-image-zoom`（只加在接了放大句柄的终态 `<img>` 上）：`cursor: zoom-in`；`:root[data-mod-ctrl] & .cm-lp-image-zoom`：`cursor: default`。`⌘` 按住不改（`⌘`-点击同结果）。`data-mod-ctrl` 由 `src/modifier-state.ts` 既有镜像维护，不新增监听。选择器写在 `src/preview/theme.ts` 的 CM 主题对象里，被登记表的 `cursorRules` 认领。

## 5. 为什么新建 `src/preview/image-activation.ts`

`attachments.ts` 已近 1000 行，且点击激活带模块级状态（刚由单击打开的那张图）与一个 window 监听；放进 widget 类里没有位置。新模块只暴露 `wireImageActivation(img, wrap, rawRef, viewer)`；`ImageWidget.eq` 不变（放大句柄不参与相等性）。装配（`livePreview.ts` 的 `imageOpenHandler`）把 `ctx.lightbox()` 包成 `{ open, close }`，未接线仍返回 undefined，widget 因此不挂监听、也不加 `cm-lp-image-zoom`。

## 6. 登记表与普查

- `editFirst` 字段退役：零消费者（图片是唯一用它的类别）。`dblClick` 保留并改义为「替代手势：进入源码」，只有编辑面的图片登记，其余类别不得声明（单测判）。
- `expectedOutcomes`：图片各面一致（点击 / ⌘-点击「查看」）；hover 期望删去「编辑面图片无手形」分支。
- `DEVIATIONS` 变空。`derivedProblems` 的三条判据（僵尸、缺跟踪指针、未登记的违反）改用合成偏离造反例，清单为空时仍然必须判红（单测「手势表推导」组）。
- 普查：登记值驱动，遍历逻辑不变；`perform` 去掉 `editFirst` 的点击偏移（图片中心点击不会碰到右下角引用钮——钮只在 hover 时出现在图片右下角内侧 6px，且点击中心不落在它上面）。

## 7. 已知缺口：`⌘⏎` 键盘放大

ADR 第 4 条：每个可激活元素有键盘路径；编辑面靠光标，`⌘⏎` = `⌘`-点击。图片在编辑面没有这条路径（原规格写「未定义」，本 change 不扩 scope）。可行性读数：光标在图片源码区间内时内联 `<img>` 仍在 DOM 中，所以「光标在区间内按 `⌘⏎` 放大」可以不读第二次字节；要设计的是「光标贴在区间边界外 / 内」各算不算、多张图相邻时取哪张。建议另立 change。登记表里这一格（`editor-body · 图片 · cmdEnter`）在 `expectedOutcomes` 里带理由地接受「不激活」，不进 `DEVIATIONS`（后者只收等 Alex 裁决的项）。

## 8. 不变量与回归面

- 打开与关闭不改文档、不改选区；图片行不显露。
- 两个引擎各判一次，阅读位置那组只有 webkit-realua 有区分度：把 `src/main.ts` 的交还焦点改回裸 `view.focus()` 后，webkit-realua 三条关闭路径红（`04-mutation-m5-bare-focus-webkit.log`），同一变异在 chromium 上 4 条全绿（`04-mutation-m5b-bare-focus-chromium.log`）——前者有区分度、后者没有，与 REVIEW.md 第 29 条一致。「双击进入源码」那条在 m5 下仍绿是预期：升级路径先把选区放进视口内，再自己调 `focusPreservingReadingPosition`，不经 `main.ts` 的 restoreFocus。
- `markdown-combo.spec.ts` M184 组原来用 `dblclick` 打开：改为 `click`；原「单击不开、双击才开」的负对照改为「图内拖拽不开、单击才开」（保留配对判据）。

## 9. 图片自身的 `dblclick` 兜底与快速重按

- 兜底分支（`image-activation.ts` 末尾的 img `dblclick` 监听）覆盖「第一击没有放大」的双击（第一击带修饰键 / 组合期）：场景用「第一击 ⇧、第二击单独发 detail 2 的按下与抬起」造这个形态（注意 `page.mouse.click(…, { clickCount: 2 })` 会先发一次 detail 1 的完整点击，那会放大、走升级路径，不是兜底形态），两引擎断言光标进入引用区间且不出现遮罩；m8 变异（兜底改成空操作）两引擎红。
- 已知边界（评审 r1 P3-5，告知）：系统双击间隔内在原地再按一次，与真双击无法区分，同样升级为进入源码（遮罩关闭，光标不可见地落进引用内部）。「看图后点遮罩关闭」的 detail 是 1，不会误判。双击速度设得慢的用户更容易碰到；手感随 222g 的截图一起报 Alex。
