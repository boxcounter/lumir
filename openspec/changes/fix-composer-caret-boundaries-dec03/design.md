# Design: composer caret 边界的两个根因与修复口径

## 1. A：行首标点悬挂

### 根因（已坐实）

`src/style.css` 的全局 `.cm-content` 声明 `hanging-punctuation: first last`；编辑器面由
`src/editor.ts:2223-2228` 的 CM base theme 设为 `none`，composer 此前没有覆盖，因而继承全局值。
WebKit 支持该属性，Chromium 忽略。Playwright `webkit-realua` 对 `"AB"`、caret 在行尾、按 ⌃A
的读数（修复前）：

- 模型：`head = 0 / anchor = 0`；
- DOM Selection：`focusNode` 是首行文本节点、`offset = 0`；
- 首字符 rect：`left = 741.5`，`.cm-content` 内容盒 `left = 748.5`——引号被悬挂到盒外 **7px**。

因此模型与 DOM offset 都正确，错的是**字形位置**：offset 0 的 caret 画在内容盒起点，悬挂的引号
在它左边，视觉上 caret 落在引号之后。Chromium 同一读数两侧都是 748.5——几何断言在 chromium 修前
修后都绿，没有判别力；判别读数只取 `webkit-realua`。

### 修复

`.lumir-hp-composer .cm-content` 覆盖 `hanging-punctuation: none`。作用域限定在 composer 内容盒：
全局 `.cm-content` 的 `first last` 声明保留，编辑器既有 base theme 的 `none` 不变。旧注释
「CM6 retains defaults to preserve cursor alignment」与代码不符，随修复替换为准确说明。

## 2. B：行尾卡片锚点

### 根因（已坐实）

与 `fix-composer-midline-card-caret-dec02` 同一机制：

- `@codemirror/view` 的 `updateSelection` 对折叠光标用 `main.assoc || 1` 选 DOM side；
- `inlineDOMNearPos` 在零长度 block widget 的锚点上按 side 选「上方行尾 / 下方行首」；
- `cursorLineEnd`（⌃E）经 `moveToLineBoundary(range, true, false)` 产出 `cursor(line.to, 1)`；
  `selectLineEnd`（⇧⌃E）经 `extendSel` 产出 head 在 `lineBlockAt(head).to`、assoc 0/1。

修复前读数（Chromium 与 WebKit 一致）：`AABB`、卡片 anchor = 4、caret = 1，按 ⌃E 后模型
`head = 4 / assoc = +1`，原生 DOM Selection 在 `AABB` 行 `offset = 4`（rect 在卡片上方）；
卡片下方实际存在一条空 `.cm-line`，但没有被选中。既有 `midLineCardAnchor` 的 `pos >= line.to`
排除了这个落点。

### 修复

1. `cardAnchorAfterLineStart(state, pos)`：只排除 `pos <= line.from`，行中与行尾（`pos === line.to`）
   都识别卡片锚点；无卡文本没有匹配 anchor，行为不变。
2. `moveComposerLineEnd(view, extend)`：
   - 折叠：`view.moveToLineBoundary(range, true, false)`，再 `normalizedCardCaret`；
   - 扩选：复制 stock `extendSel` 形态（undirectional 翻转、anchor 不动、head 取
     `lineBlockAt(head).to`）；只有**最终仍折叠**的落点才归一，非空结果交给 stock
     `EditorSelection.range` 推导端点 assoc；
   - 事务判据：折叠命令比较 assoc；扩选端点有变化即发，端点相同只在卡片归一确实改了
     assoc 时放行（无卡端点相同保持 stock no-op）；
   - 只发一次 `{selection, scrollIntoView, userEvent:"select"}` 事务。
3. `moveComposerChar` 共用同一 `normalizedCardCaret`，因此从下一行行首 ⌃B 回退到行尾锚点也自动
   归一到卡片下方，无需第二条路径。⌃A / line-start 不经过归一（`pos <= line.from` 排除）。

### 修复后读数（两引擎一致）

- `AABB` + card@4 + ⌃E：`head = 4 / assoc = -1`；DOM Selection 焦点节点是卡片下方的空
  `.cm-line`（`lineIndex = 1`、`offset = 0`），行顶 = widget 底边。
- `AABB\nCC` + card@4 + ⌃E：同一落点（空行），不是 `CC` 行、也不是 `AABB` 行尾。
- ⇧⌃E：`anchor = 1 / head = 4 / assoc = -1`，原生 anchor 在 `AABB` offset 1、焦点在卡片下方空行。
- 初始 caret 已在行尾锚点（`assoc = +1`）+ ⇧⌃E：端点不变但卡片归一把 assoc 改为 -1，原生 caret
  从卡片上方行尾移到卡片下方空行。
- 反向非空选区（`anchor = 6 / head = 1`，卡片 @4）+ ⇧⌃E：`anchor = 6 / head = 4 / assoc = +1`
  （stock 端点语义），原生 anchor 在 `CC` offset 1、焦点在 `AABB` offset 4。
- 无卡 ⌃E：`head = 4 / assoc = +1`，原生 caret 在 `AABB` offset 4；行首卡片 + ⌃A 行为不变。

### r1 返修（K3 P2-1 / P2-2）

- **P2-1（assoc-only 修正被吞）**：初始 caret 已在行尾锚点（`anchor = head = line.to`、`assoc = +1`）
  时，stock `extendSel` 只比较端点，会判 no-op，卡片归一没有机会落地。修复后的放行条件是
  「端点相同 + 卡片归一确实把 assoc 从 0 改成 -1」；无卡端点相同仍 no-op（不因 stock cursor 的
  assoc 0 与当前 +1 不同而补发事务）。
- **P2-2（非空反向选区被误归一）**：初始 `anchor = 6 / head = 1`、卡片 anchor = 4 时，stock
  `selectLineEnd` 应得 `anchor = 6 / head = 4 / assoc = +1`。旧实现先把临时空 cursor 归一到
  -1 再构造 range，final assoc 错误保持 -1。现在只在 `start.anchor === line.to`（最终仍折叠）
  时归一；非空结果走 stock 推导。

## 3. 判据与测试

- **HC8 几何**：首字符 `Range.getBoundingClientRect().left` 与 `.cm-content` 内容盒左缘之差 ≤1px；
  折叠 Range 的矩形返回字符盒，不是 caret 的绘制位置，不能反过来当 caret oracle。
- **HC7 DOM Selection**：`document.getSelection()` 的焦点节点 / offset / 所在 `.cm-line` /
  与 widget 的纵向关系；不用 `coordsAtPos` 反推。
- **反向必红**：临时回退 `src/style.css` 与 `src/harness-composer.ts` 的修复（保留新断言），
  在 `webkit-realua` 确认引号几何判红、在两引擎确认 ⌃E 与「初始 caret 已在行尾锚点」的 ⇧⌃E
  判红；另用 K3 评审的 `e3fc5b67` 实现确认 P2-1 / P2-2 两条判红；恢复后同命令判绿。
  原生 caret 断言必须先于模型断言执行，红态日志要能看到 `lineIndex / offset / lineText` 本身判红。
  「⌃E 后键入落在卡片下方」只作输入行为守卫（模型 head 决定落点），红态同样为绿，不计入反向必红。

## 4. 风险与边界

- CSS 覆盖只影响 composer 文本行；视觉基线在既有 composer 场景下不涉及行首悬挂标点，仍按仓库
  口径跑相关场景确认无回归。
- 行尾归一只改 `assoc`，不改文档 / anchor / 卡片结构；`mapPos` 与块序语义不变。
- Chromium 无法识别 A 的悬挂行为，不能把 chromium 绿当作 A 已验；报告必须注明这一点。
