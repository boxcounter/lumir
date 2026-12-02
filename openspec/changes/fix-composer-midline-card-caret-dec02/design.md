# Design: composer 行中卡片锚点的原生 caret 归属

## 1. 缺陷链路（已坐实的机制）

复现条件：composer 文档 `AABB`，一张卡片 `anchor = 2`（严格位于所在文本行行首 0 与行尾 4 之间），
caret 在 3；按 ⌃B 或 ← 后模型 `head = 2`、`assoc = +1`（移动目标本身正确）。

1. 卡片是 `Decoration.widget({ block: true, side: -1 })` 的零长度 block widget
   （`src/harness-composer.ts` 的 `inlineCardDecorations`）。文档偏移 2 在视觉上把 `AABB` 拆成
   上面的 `AA` 行与下面的 `BB` 行，卡片位于两行之间。
2. `@codemirror/view` 的 `DocView.updateSelection` 对折叠光标取
   `head = anchor = this.inlineDOMNearPos(main.anchor, main.assoc || 1)`
   （view 6.43.15，`node_modules/@codemirror/view/dist/index.js:3095-3098`）。`assoc = 0` 与 `+1`
   在这里等价。
3. `inlineDOMNearPos`（`:3265-3297`）遍历 block tile：位置 2 同时落在上方行尾与下方行首；
   side `+1` 解析到上方行（`AA`）行尾，side `-1` 解析到下方行（`BB`）行首。两个引擎
   （Chromium / WebKit）实测一致：`assoc = +1` 时原生 anchor 是 `AA` 行 offset 2；
   `assoc = -1` 时是 `BB` 行 offset 0。几何读数：
   `.local/probes/composer-nav-dec02/geometry.json`。
4. 后移（⌃B / ←）由 `EditorView.moveByChar` 产出 `assoc = +1`；选区折叠（`cursorByChar` 的
   `rangeEnd`）用 `EditorSelection.cursor(pos)`，默认 `assoc = 0`——两者都落到缺陷侧。
5. 行首锚点（anchor = 行首）不经过 before/after 两 tile 的竞争，走 `domAtPos(pos, side)` 分支，
   不复发；无卡文本没有 block widget，也不复发。`coordsAtPos` 只描述「从模型位置量出来的坐标」，
   与原生 DOM Selection 的实际节点无关，不能当判据。

## 2. 修复点与形态

只改 `src/harness-composer.ts` 的**共享水平移动层**：`runComposerCommand` 里
`editor.cursor-forward` / `editor.cursor-backward` / `editor.extend-char-forward` /
`editor.extend-char-backward` 四个 case 收口到同一个 `moveComposerChar(view, forward, extend)`。

- **移动目标仍由 CM 给出**：折叠光标用 `view.moveByChar(range, forward)`（与 stock
  `cursorByChar` 同源，bidi / 字素簇 / 跨行 / 原子跳过都在 CM 内）；非空选区的折叠仍取
  `forward ? range.to : range.from`。
- **扩选仍按 stock `extendSel` 的形态**：`undirectional` 反转、`head = view.moveByChar(start, forward)`、
  `EditorSelection.range(anchor, head, goalColumn, bidiLevel, assoc)` 重建；非空选区的端点语义不变。
- **归一只作用在折叠落点**：若落点是空 range、`assoc >= 0`、且 head 正好落在**行中卡片锚点**
  （`anchor > line.from && anchor < line.to`，且 `composerAttachmentsField` 里存在同 anchor 的卡片），
  则重建为 `EditorSelection.cursor(head, -1, bidiLevel, goalColumn)`；其余位置原样返回。
- **一次事务**：计算完整个 `EditorSelection` 后只发一次
  `view.dispatch({ selection, scrollIntoView: true, userEvent: "select" })`，与 stock 命令的
  `setSel` 同形；不追加文档变更、不追加第二条 correction 事务。
- 归一不触碰 `head` / `anchor` / `goalColumn` / `bidiLevel`，也不触碰 `composerAttachmentsField`
  或 `mapPos`。`assoc = -1` 只改变 DOM 侧别与后续「按 assoc 取行」的视觉归属；
  输入点仍是 `head`，键入照旧落在卡片下方。

判定辅助函数只做两个纯查询：`state.doc.lineAt(pos)` 与 `state.field(composerAttachmentsField)`；
不读取 DOM、不调 `coordsAtPos`。

## 3. 备选方案与取舍

| 方案 | 结论 | 理由 |
|---|---|---|
| 在 composer 水平移动层归一折叠落点的 `assoc` | 采纳 | 缺陷只在 DOM 侧别；归一是最小改动，移动目标仍单源于 CM |
| 改卡片 decoration 的 `side`（`-1` → `+1`） | 否决 | side 决定卡片在锚点的视觉位次（卡片在上、文字在下）；改它会把卡片挪到文字下方，改变产品形态 |
| 给 CM 打补丁 / 覆写 `updateSelection` | 否决 | 侵入编辑器内部同步栈，升级易碎；且影响所有编辑器实例 |
| 先跑 stock 命令、再补一条 correction 事务 | 否决 | 每次按键两次 DOM 选区写入（可能闪烁）、两次 updateListener；任务要求不多发事务 |
| 用 Proxy / 捕获 dispatch 间接改 stock 事务 | 否决 | 机制隐蔽、依赖 CM 内部调用形状；可读性与升级风险都高于显式包装 |
| 用 `coordsAtPos` / `caretRangeFromPoint` 反推并修正 DOM 选区 | 否决 | 坐标不是原生 caret 的可靠 oracle（已实测）；会把缺陷变成测量依赖 |
| 在 transactionFilter / 全局事务层归一 | 否决 | 会波及 ⌃N/⌃P、鼠标点击、undo 等所有事务，超出本缺陷的共享水平移动层 |

## 4. 不变量（实现必须保持）

1. 行中卡片锚点上的**折叠** caret：模型 `assoc = -1`，原生 DOM Selection 折叠在卡片下方那一行的
   `.cm-line`（`BB` 行 offset 0）。
2. 行首卡片锚点：不被归一（`pos === line.from`）；行为与修前一致。
3. 无卡片文本：不被归一；`assoc` 与 DOM 落点与 stock CM 一致。
4. 非空选区（⇧ 扩选的中间态）：anchor / head / assoc 与 stock `extendSel` 一致；折叠后的落点服从
   不变量 1。
5. 每次按键一次 selection 事务；文档不变、history 不新增编辑步、卡片字段不变。
6. `goalColumn` / `bidiLevel` 原样携带；不使用坐标测量。
7. 多卡同锚（一个 widget 组）与单卡同判。

## 5. 测试设计

### 5.1 单测（`tests/unit/composer-nav.test.ts`，假 view）

假 view 已按 CM 的真实形状建模 `moveByChar`（前进 -1、后退 +1）。新增矩阵：

- 行中锚点后退：`AABB` / card@2 / caret 3 → `head 2 / assoc -1`。
- 行中锚点前进：caret 1 → `head 2 / assoc -1`（stock 已是 -1，防回归）。
- 选区折叠：range 2..3 上按 ⌃B → `head 2 / assoc -1`（stock `cursor(2)` 是 0）。
- 行首锚点：`AABB` / card@0 / caret 1 → 后退 `head 0 / assoc +1`（不归一）。
- 无卡文本：`AABB` / 无卡 / caret 3 → 后退 `head 2 / assoc +1`（不归一）。
- 多卡同锚：card@2 ×2 → 后退 `head 2 / assoc -1`。
- 扩选：caret 1 ⇧⌃F → `anchor 1 / head 2`，端点与 stock 一致；caret 3 ⇧⌃B →
  `anchor 3 / head 2`（非空不归一）。
- 既有 `commandCases` 的 24 条命令映射与列位用例全部保持绿。

### 5.2 视觉场景（`tests/visual/scenes/composer-midline-caret-dec02.spec.ts`）

以草稿 `{version:3,text:"AABB",caret:3,cards:[{card,at:2}]}` 打开 composer。判据是
`document.getSelection()`：

- `focusNode` 所属 `.cm-line` 的文本、`focusOffset`、`isCollapsed`、`getRangeAt(0)` 的 rect
  （`top` 必须落在卡片下方行的几何带内）。
- 不只查模型 `head`；模型值只作辅助读数（证明移动目标本身没变）。

矩阵（两个 project 都跑：`chromium` 与 `webkit-realua`）：

| 用例 | 操作 | 期望原生 caret |
|---|---|---|
| 后退 | caret 3 → ⌃B | `BB` 行 offset 0，折叠 |
| 后退（←） | caret 3 → ← | 同上（同一命令的另一 token） |
| 前进 | caret 1 → ⌃F | `BB` 行 offset 0，折叠 |
| 折叠 | caret 3 → ⇧⌃B → ⌃B | `BB` 行 offset 0，折叠 |
| 扩选前进 | caret 1 → ⇧⌃F | anchor `AA` offset 1、focus `BB` offset 0 |
| 扩选后退 | caret 3 → ⇧⌃B | anchor `BB` offset 1、focus `AA` offset 2（非空选区端点语义） |
| 行首锚点 | card@0、caret 0 → ⌃F → ⌃B | 单行 `AABB` offset 0，不归一 |
| 无卡文本 | 无卡、caret 3 → ⌃B | 单行 offset 2，不归一 |
| 多卡同锚 | card@2 ×2、caret 3 → ⌃B | `BB` 行 offset 0 |
| 输入落点（守卫） | 后退后键入 `X` | doc `AAXBB`，卡片仍在 `X` 之前（块序 `[AA, card, XBB]`）；只证输入按模型 head 落点，不检查原生 caret，不能作 assoc 判据 |

### 5.3 反向必红

新增断言写完后，先临时移除归一（保留测试）复跑目标场景，确认「后退 / 折叠 / 多卡同锚」的原生
caret 判据（`.cm-line` / offset / rect）判红并留日志；恢复归一后再判绿。红绿两次读数落
`.local/probes/composer-caret-dec02/{red,green}/`。单测同样做一次：临时移出归一，确认 assoc 断言红。

「输入落点」用例**是输入行为守卫，不是 assoc 修复的反向判据**：它只断言模型 head 决定的内容与
块序（doc `AAXBB`、卡片在 `X` 之前），红态下同样为绿（`red/visual.log` 中 Chromium 与 WebKit 均
PASS）——键入始终按模型 head 落点，缺陷只在原生 caret 的视觉位置。MUST NOT 把该用例计入反向必红。

### 5.4 验收套件评估（不造假）

- `scripts/acceptance/scenarios/140-harness-composer-nav-move.md` 的判据是「导航后键入探针字符，
  看字符落在哪里」；其头部明确记录本套件的 AX 通道**不暴露 contenteditable 内的光标位**
  （README「光标/选区不可断言」条）。因此 AX 读数只能证明输入落点，不能观察原生 caret 的视觉位置。
- `layoutProbe` / `scrollProbe` 是 dev-only 的 layout / 滚动通道，不是 caret 通道；本 change 不扩
  该通道（扩它等于新增一套探针能力，超出本缺陷范围）。
- 结论：桌面原生 caret 的覆盖边界 = Playwright WebKit（真机同款 UA）+ 原生 `document.getSelection()`；
  是否补桌面截图取证由主会话裁决。本 change 不新增 / 不修改验收场景，只在 tasks 中记录该边界。

## 6. 证据

- 机制与探针：`.local/probes/composer-nav-dec02/geometry.json`（已有）+ 本 change 的
  `.local/probes/composer-caret-dec02/`（红绿日志、双引擎输出、DOM Selection 读数）。
- 机器验证：`pnpm test`、`pnpm exec tsc --noEmit`、`tests/visual` 的 `tsc --noEmit`、目标场景
  `chromium` + `webkit-realua` 两跑。
