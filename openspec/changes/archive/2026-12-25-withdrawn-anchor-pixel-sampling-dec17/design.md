# Design: anchor-pixel-sampling-dec17

状态：提案（修订版，待节点 1）。本文件是 [proposal.md](proposal.md) 的技术展开；裁决点编号沿用 proposal 的 D1–D4。

## 1. 目标与术语

- **文本锚点**：给定 `{ text: 字面子串, nth?, char?, scope? }`，在页面里找到该子串第 `char` 个字符的**字形盒**（viewport CSS px 的矩形），作为锚点 bbox。
- **AX 节点锚点**：给定 `{ role?, name?, any?, nth? }`（与 `click` target 同口径），取该 AX 节点的 bbox（`mode=full` 快照的截图像素）。
- **参考点 `at`**：锚点 bbox 内的归一化位置（0–1，缺省 `{0.5,0.5}`）。
- **偏移 `dx/dy`**：从参考点起算的**窗口局部点**偏移（缺省 0）。
- **承载面**：采样点预期落在的东西——字形（ink）、纸面、代码行区带、选区带等。
- **标定步**：在终判之前、用同一条点定义断言采样方块确实落在预期承载面上的前置断言。它是**锚点之外的第二道防线**：锚点让点跟着排版走，标定先证明点没有落到另一块面。

本 change 只改真机验收套件的 `pixel` 断言定位、场景与 README，不改产品代码与产品行为。

## 2. 现状与为什么需要页面探针

### 2.1 现有换算链

[scripts/acceptance/lib/execute.mjs](../../../../scripts/acceptance/lib/execute.mjs) 的 `expect.pixel` 分支：

1. 恒自取一份 `mode=full` 快照（`readAxWithScreenshot`），**不复用** `state.ax`；
2. 从快照 header 读窗口矩形（`captured_bounds` / `window_bounds`，屏幕点）与截图尺寸（如 `2048×1365`）；
3. `sampleWindowPx({pt, patch, bounds, shot})` → `pointToShotPx` 完成窗口点 → 截图像素换算；`patchToPx` 算方块边长；中间只在这里取整；
4. `dominantColor` / `lumaSpread` 读截图像素。

`mode=full` 的 bbox 是截图像素，`mode=ax` 的 bbox 是窗口局部点（[README](../../../../scripts/acceptance/README.md) 坐标口径条）。锚点解析必须与 `pixel` 同用一份 `mode=full` 快照，不能另取一份，也不能混空间。

### 2.2 AX 拿不到行内几何，但 WKWebView 页面能拿到

真机 AX dump 的事实：

- 编辑器有整块 `AXTextArea` bbox（场景 68：`@577,259 1297×1065` 截图像素），它的行文本子节点 `AXStaticText` **没有 bbox**；
- harness composer 有整块 `AXTextArea` bbox（场景 117：`@1277,1150 722×84` 两行态、`@1277,1109 722×123` 三行态），子行 `AXStaticText` 没有 bbox；
- transcript 正文、ctxpop 气泡、toast 文本都是无 bbox 的 `AXStaticText` / `AXGroup`；
- 场景 119 右 pane 有带 bbox 的 `AXList`（tips 列表）与根 `AXWindow`。

**AX 没有这些几何，不代表页面没有。** 仓库已有只读 dev-only 页面探针先例：

- [scripts/acceptance/lib/style-probe.mjs](../../../../scripts/acceptance/lib/style-probe.mjs) + [scripts/acceptance/driver/style-probe-driver.mjs](../../../../scripts/acceptance/dev-probe/style-probe-driver.mjs)：`do=styleProbe`，Vite dev server 注入，`LUMIR_ACCEPTANCE_STYLE_PROBE=1`；
- `do=layoutProbe`：[scripts/acceptance/driver/layout-probe-driver.mjs](../../../../scripts/acceptance/dev-probe/layout-probe-driver.mjs) 已用 `view.coordsAtPos`（`reveal` 的参照文字）与 `Range.getBoundingClientRect`；注释写明 WKWebView 对 text run 的 `coordsAtPos` / Range 矩形做整数截断（探针实测 407 vs 元素矩形 407.17，≤1px）；只在 Vite dev server（`apply:"serve"`）可用，bundle 实例直接 `InfraError`；
- `do=quoteProbe`：[scripts/acceptance/driver/quote-probe-driver.mjs](../../../../scripts/acceptance/dev-probe/quote-probe-driver.mjs) 用 `Range` 读摘录卡的客户端矩形；
- 视觉侧 [tests/visual/scenes/m291-selection-contrast.spec.ts](../../../../tests/visual/scenes/m291-selection-contrast.spec.ts) 用 `view.coordsAtPos` 现算采样点（但它的「强调段字形跨度」在 chromium 只打印、不断言——chromium 对这条假绿，真机 68 才是 oracle）。

因此本 change 新增一个同构的只读 dev-only **文本锚点页面探针**：在页面内用 CodeMirror 的位置几何与 DOM Range 几何定位文字后返回窗口局部点。**它不是 AX 节点锚点的替代品，也不是坐标回退**；AX 节点锚点仍是第二种形态，用于没有合适文本面的纯分栏底色区等。

### 2.3 坐标空间：viewport CSS px ↔ 窗口点

- 页面探针读到的是 **viewport CSS px**（`getBoundingClientRect` / `coordsAtPos` / `Range.getClientRects`，原点在 webview viewport 左上角）。
- 本 app 的窗口用 Tauri **overlay titlebar**（`src-tauri/tauri.conf.json` 的 `titleBarStyle: "Overlay"`、`hiddenTitle: true`），标题栏本身是页面里的 DOM（`.titlebar`，42pt 行），webview 铺满整个窗口；因此 **viewport 原点 = 窗口内容原点，1 CSS px = 1 窗口点**（页面缩放 1）。
- 已有实测佐证：`layoutProbe` 的 reveal 报告 `reveal_content_left: 338, reveal_content_top: 152.11`（viewport CSS px），而同一时刻 AX 的 `AXTextArea @577,259 1297×1065` 按 `1200/2048`、`800/1365` 折成窗口点是 `(338.1, 151.8)`——两者差 ≤0.3pt。README 的 pointer 条也记录了「AXTextArea bbox 左上角与 `.cm-content` 左上角重合」。
- `devicePixelRatio` **只记录不参与换算**。它描述 backing pixels（Retina 通常为 2），而 KimiCU 截图比例由快照 header 给（例如 `2048/1200 ≈ 1.7067`），两者不是同一个比例；像素换算始终只走 `pointToShotPx`。若拿 `devicePixelRatio` 乘，会得到错的截图像素。
- **运行时守卫**：文本锚点返回时探针一并回报 `window.innerWidth / innerHeight / devicePixelRatio / screenX / screenY`；runner 用同一份快照的窗口矩形 `bounds` 校验 `|innerWidth − bounds.w| ≤ 1` 且 `|innerHeight − bounds.h| ≤ 1`。不一致 → 明确 FAIL「文本锚点：页面视口与窗口矩形不一致，窗口原点 / 缩放口径需复核」，不猜比例。将来若窗口出现原生 titlebar / 页面缩放变化，这条会先红。

## 3. 文本锚点 schema 与页面探针

### 3.1 `pixel` 点 schema（新形态，旧的 `{x,y}` 删除）

`same` / `differ` / `contrast` 的采样点只接受两种 anchor 形态；不再接受直接写窗口坐标（D1 = 删除）：

```yaml
# 1) 文本锚点（本 change 的主形态）
- anchor: { text: "粗体", char: 1, scope: ".editor-pane .cm-content" }
  at: { x: 0.5, y: 0.5 }        # 可选：锚点 bbox 内的 0–1 参考点，缺省中心
  dx: 0                          # 可选：从参考点起算的窗口局部点偏移，缺省 0
  dy: 0
  as: "选区内·强调段笔画"
  min: 60

# 2) AX 节点锚点（保留形态；与 click target 同口径）
- anchor: { role: AXList, nth: 0 }
  at: { x: 0, y: 0 }             # bbox 左上角
  dx: 358
  dy: -24
  as: "右 pane 空白"
```

- `anchor` 必须是非空对象，且**二选一**：
  - **文本选择子**：`text` 必填（非空字面子串，不是正则）；`nth?` 非负整数（子串在 scope 内的第 n 次出现；缺省要求唯一）；`char?` 非负整数（子串内第 k 个字符，0 起，默认 0；必须 < `text.length`）；`scope?` CSS 选择器（缺省全文可见文本）。
  - **AX 节点选择子**：`{ role?, name?, any?, nth? }`，完全复用 `click` target 的匹配（`role` 精确、`name` 裸正则源对 title/label/value、`any` 走 `matcher()` 对 title/label/value/help、`nth` 0 起）；不另写匹配实现。
- `at`：`{x,y}` 0–1，缺省 `{0.5,0.5}`；`dx/dy`：数值，窗口点，缺省 0。对文本锚点，bbox 是该字符的**字形盒**；对节点锚点，bbox 是节点 bbox。
- `min`（`contrast` 必填）、`as` 不变；`patch` / `tol` / `min` 的阈值与语义一字不动。
- **删除**：`pixel` 点的 `x` / `y` 字段。`--check` 报「pixel 点只接受 anchor（`{x,y}` 写死坐标形态已删除）」；`same` / `differ` 每组 ≥2 点、`contrast.min` 必填等原校验保留。未知键照旧挡掉。
- `scope` / `text` 的语义在 README 写清；`scope` 在迁移中应尽量写窄（例如 `.editor-pane .cm-content`、`.lumir-hp-composer .cm-content`、`.lumir-hp-transcript`、`.lumir-hp-ctxpop`、`.lumir-toast`、`.workspace-tips`），避免在同一页里撞同名字串。

### 3.2 页面探针：文件、注入、协议

- 新增 `scripts/acceptance/lib/text-anchor-probe.mjs`（runner 侧 HTTP 客户端 + 转换 / 校验）与 `scripts/acceptance/driver/text-anchor-probe-driver.mjs`（页面侧解析）。
- `vite.config.ts` 加一个与 `styleProbe` 同构的 plugin / middleware：只在 `LUMIR_ACCEPTANCE_PORT` 在场且 `LUMIR_ACCEPTANCE_TEXT_ANCHOR=1` 时注入 driver 并挂端点（例如 `/__lumir-acceptance-text-anchor`）。生产构建不跑 `configureServer`，普通 1420 dev 无此变量，看不到端点。
- `scripts/acceptance/run.mjs` 按场景需求设 `LUMIR_ACCEPTANCE_TEXT_ANCHOR=1`：扫该场景的 steps / teardown，只要某个 `expect.pixel` 点含 `anchor.text` 就开（同 `needsLayout` / `needsStyleProbe` 的现有写法）；无文本锚点的场景无感。
- 传输复用现有 command/report 轮询协议（同 `layoutProbe` / `quoteProbe`，或 `styleProbe` 的 `scroll-probe-server` 形态），不新造协议。**一次 `pixel` 断言里的所有文本锚点批量发一条 command**，driver 循环解析后回一份 report（`id` + 每点 `ok` / `box` / `path` / 错误原因 + viewport 元数据），减少 HTTP 往返。
- **只读**：driver 只做文本查找、`coordsAtPos`、`posAtDOM` / `Range.getClientRects` / `getBoundingClientRect`；不写 DOM、不 dispatch、不动焦点 / 选区 / 滚动。
- **dev-only 守卫**：runner 在 `bundleBinary()` 时对含文本锚点的 `pixel` 断言抛 `InfraError`（整场 INVALID），文案同 `layoutProbe` / `styleProbe`：「文本锚点探针只在 dev flavour 可用……请去掉 `LUMIR_ACCEPTANCE_BUNDLE` 后复跑；本次读数是 INVALID，不用于判产品缺陷」。端点不可达 / 探针未就绪也按 `InfraError`（环境），**不是** FAIL。

### 3.3 文本解析算法

输入 `{ text, nth?, char?, scope? }`：

1. **scope 解析**：`scope` 缺省时搜索整个文档（下述所有文本源按文档序合并 / 去重）；有 `scope` 时必须恰好匹配到一个 DOM 元素（0 个 / 多个 → 失败并列出数量，绝不猜）。scope 若是/包含 CodeMirror 的 `.cm-content`，先走 CodeMirror 路径，再按需走 DOM 路径。
2. **CodeMirror 路径**（scope 在编辑器内）：
   - 从 `.cm-content` 取 EditorView（同 `layoutProbe` 的 `el.cmTile?.root?.view`；多编辑器时取 scope 对应的那一个）。
   - 在 `view.state.doc.toString()` 里找 `text` 的全部出现（字面、大小写敏感、按文档序）；按 `nth` 取出现（缺省仅当仅出现 1 次时合法）；`char` 取子串内第 k 个字符的绝对位置 `pos = start + char`。
   - 用 `view.coordsAtPos(pos, 1)`（及 `pos + 1` 或 DOM Range）得到该字符的矩形；如果该位置没有可见矩形（例如隐藏的 Markdown 定界符、被 replace widget 替换的源码），不直接失败：用 `view.domAtPos(pos)` / `view.posAtDOM` 找对应可见文本节点，再在 scope 的**可见 DOM 文本**里用 Range 路径定位同一子串 / 字符（见下）。两条路径都拿不到可见矩形 → 失败「不可见 / 不在视口」。
   - 命中但矩形为空 / 在视口外（`rect.left/right/top/bottom` 不落在 `window.innerWidth/innerHeight` 内）→ 失败「文本命中但不在当前视口」。
3. **普通 DOM 路径**（scope 不在编辑器里，或编辑器里的 DOM fallback）：
   - 在 scope 内按文档序收集**可见文本节点**（跳过 `script` / `style`、`display:none` / `visibility:hidden`、`getClientRects().length === 0` 的节点；不把 value 装在 input 里的文本算作文本节点）。
   - 把节点文本拼成一条带 offset 映射的可见文本流，找 `text` 的全部出现；`nth` / `char` 映射回（node, offset），用 `Range.setStart/setEnd` 选该字符，`getClientRects()` / `getBoundingClientRect()` 取字形盒。支持子串跨 inline 节点（例如被多个 `span` 切开的文字）。空矩形 / 视口外 → 明确失败。
4. **歧义与缺失**：缺省 `nth` 且 >1 次出现 → 失败「匹配 N 处，请用 nth 指定」；`nth` 越界、`char` 越界、`text` 为空 / 非字符串 → 静态或运行期明确报错；`scope` 无元素 / 多个元素 → 明确报错。**不拿第一个命中凑数，不回退旧坐标。**
5. **返回**：每点 `{ ok: true, box: { x, y, w, h }, path: "cm" | "dom", occurrences, matchedIndex, charIndex, text, scope, viewport: { innerWidth, innerHeight, devicePixelRatio, screenX, screenY } }`；或 `{ ok: false, reason: "…" }`。`path` 与命中信息进证据，便于复核。

**错误文案示例**（`--check` 之外，运行期断言 FAIL 必须带锚点原文与区分错因）：
- `文本锚点解析失败：scope ".editor-pane .cm-content" 内找不到 "MMMM…"（0 处匹配；text 应为当前文档 / 可见文本的字面子串）`
- `文本锚点解析失败："cx" 在 scope ".lumir-hp-transcript" 内匹配 2 处，请用 nth 指定`
- `文本锚点解析失败：nth=2 越界（"x" 在 scope ".editor-pane .cm-content" 内只有 1 处）`
- `文本锚点解析失败：char=9 越界（"粗体" 只有 2 个字符）`
- `文本锚点解析失败：scope ".foo" 匹配 0 个元素`
- `文本锚点解析失败：命中文本但当前不在视口内（rect …；视口 1200×800）`
- `文本锚点解析失败：页面视口 1198×800 与窗口矩形 1200×800 不一致，窗口原点口径需复核`

### 3.4 文本锚点的定位精度边界

- `text` 定位的是**字符**（`char` 指子串内第几个字符），不是任意行区间或节点内百分比；`Range` / `coordsAtPos` 给的是该字符的**字形盒**。子串出现多次时用 `nth` 消歧；单次出现不用猜。
- **WKWebView 的整数截断**：既有 layoutProbe 注释记录 `coordsAtPos` / Range 矩形在 WKWebView 有 ≤1px 取整误差（407 vs 407.17；双精度 API 也截断）。这是**待真机实测的误差项**（tasks 真机实测项）：先在 64 / 66 / 68 / 232 等至少 3 个代表点记录「探针返回窗口点 × 截图比例 vs 截图墨迹位置」，误差进证据；7pt 方块远大于 1px，但必须确认采样稳定通过 `min`。
- **隐藏文本 / replaced widget**：CodeMirror 文档包含 Markdown 源码（如 `**粗体**`），可见 DOM 可能只显示排版后的「粗体」或把表格替换成 grid；两条路径只返回**当前可见**的字形盒。不可见 / 视口外 → 明确失败，不算命中。需要「渲染态看不见但文档有」的文字时，先在场景中让它可见（选区揭示等），否则不会锚定成功。
- **行末空白 / 纸面**：没有字形可锚的点锚到**同一行最近文字**的字符盒（如首字符），再加 `dx/dy` 到空白带；锚点仍是文字（随排版移动），不是写死坐标。纯分栏底色区用 AX 节点 bbox（`AXList` / `AXWindow`）加偏移。空行可锚到其上一行 / 下一行的字符 + 偏移。
- **依赖 DOM 结构**：`scope` 用的是当前 app 的类名 / 结构（`.editor-pane .cm-content`、`.lumir-hp-*` 等）。改名或换结构时锚点会解析失败（fail-loud），要同步更新场景，不能静默通过。

## 4. 采样流程与单一换算

```text
expect.pixel:
  1. 取该断言自己的 mode=full 快照 + 截图（现有 readAxWithScreenshot；不用 state.ax）
  2. 收集所有文本锚点 → 一条探针 command → boxes（viewport CSS px）
     校验 probe 的 viewport 与快照窗口矩形 bounds：|innerWidth−bounds.w|≤1、|innerHeight−bounds.h|≤1
     windowBox = viewportBox（CSS px == 窗口点；devicePixelRatio 不乘）
  3. 对每个点：
     若 text 锚点：base = windowBox；point = base.left/at.x/at.y + (dx,dy)（窗口点）
     若 AX 节点锚点：从同一快照 ax.nodes 匹配（同 click target），必须有 bbox；
                   bbox（截图像素）按 bounds/shot 逆比例折窗口点 → at/dx/dy → point（窗口点）
  4. sampleWindowPx({ pt, patch, bounds, shot }) → pointToShotPx（唯一取整处）
     → dominantColor / lumaSpread（不变）
```

- **只有 `pointToShotPx` 一处算窗口点 → 截图像素**；DOM 视口 → 窗口点的转换只做窗口矩形一致性校验（1:1），`devicePixelRatio` 只进证据，不参与。锚点 bbox 的逆比例换算与 `pointToShotPx` 共用同一个 `bounds/shot` 比例 helper，别手抄常数。
- **失败不落回坐标**：锚点解析失败即该 `pixel` 断言 FAIL（带错因）；探针端点缺失 / bundle 实例 / 视口不一致是 `InfraError`（INVALID），不按产品 FAIL。两者都不采样旧坐标。
- **证据**：读数行记录 `scope / text / nth / char / path(cm|dom) / 命中的字形盒 / at / dx/dy / 最终窗口点 / 截图像素`；AX 节点锚点记录选择子、节点 #index role/name、bbox(px)、窗口框、at、dx/dy。`devicePixelRatio`、`innerWidth/Height` 也进证据。

## 5. 「标定步」自检（第二道防线）

形态沿用既定默认：**不新增断言类型 / 状态**，就是一个普通 `pixel` 断言，`label` 以「标定」开头（或复用 66 / 68 既有「标定采样点」步骤），用与终判**逐字同源**的锚点 / `at` / `dx/dy`，排在终判之前（同一 expect 列表先写或更早的稳定状态步骤）。失败归测试 oracle 缺陷，不放宽终判阈值。

- **14 个 `contrast` 点（8 个场景）**：每个点在终判前加一条同点、低阈值的同点 `contrast` 标定——判「采样方块非纯底色」。阈值按真机读数标定（高于 JPEG / 抗锯齿噪底、低于终判 `min`，终判 `min: 60` 不变）。漂到纯色带时跨度塌向 0 → 先红在标定；只是产品对比度退化（0 < 跨度 < 终判 min）→ 标定通过、终判红，可区分。
- **`same` / `differ` 点**：没有通用的非纯底色判据（纯纸面本来就纯色）。复用 66 / 68 既有预状态「标定采样点」；117 / 118 各自在状态改变前补一条同锚点标定（117 在第二行两行态、第三次 ⌃A / ⌃E / ⇧Enter 之前；118 在最后一次 ⇧Enter 前）；其他场景保持其既有相对判据与防空转对照。
- **执行器行为**：现有 runner 不因一条 expect 失败短路，漂移时可能同时看到「标定 FAIL」与「终判 FAIL」；`steps.md` 中先出现且 label 带「标定」的那条是归因依据。本 change 不改短路语义（D3 A）。
- **锚点与标定的关系**：文本 / node 锚点让点随排版移动（第一道）；标定断言的是「落点还在预期承载面」（第二道）。锚点解析不到（例如文案变了）是解析失败；锚点解析到了但落在另一块面（例如同名字串换了位置 / nth 变了）由标定先红。

## 6. 迁移清单（逐场景重盘；97/97 已可锚定）

> 下表是**归类与预期锚法**；具体 `text` / `char` / `nth` / `scope` / `dx` / `dy` 以实现期真机快照重标为准，场景注释留标定证据。**不得只把语法从 x/y 换成 anchor 就宣称完成**：每点都要确认采样方块仍落在预期承载面并逐场景真机重跑。

| 场景 | pixel 断言 | 点引用 | 本轮锚法 | 文本 / 节点锚点来源（示例） |
|---|---:|---:|---|---|
| 64-bold-selection-drawselection | 7 | 14 | **文本锚点 14 / 14** | 编辑器 scope：`"粗体段"`（`char` 到「体」附近）、首行 `"选区的起点这一段全是普通文字。"`、末行 `"选区到这一行结束。"`；选区带 / 行尾 / 左缘外的点用同一行文字 + `dx/dy` |
| 66-code-block-selection | 13 | 25 | **文本锚点 25 / 25** | 编辑器 scope：`"code line one/two/three"`（代码行带与笔画）、`"这是第一段普通文字"`（块外正文与左缘外参照）；空带用代码行字符 + `dx` |
| 68-selection-contrast | 19 | 34 | **文本锚点 34 / 34** | 编辑器 scope：`"第一段正文"`、`"引用块里的"`、`"MMMM"`（着色字符串）、`"粗体"`（`char` 定位「体」）、`"行内码"`；左缘外 / 行尾带用对应行首字符 + `dx/dy`；eink 强调段直接用文本锚点，不再手写 `(510,212)` |
| 117-harness-composer-soft-break | 4 | 4 | **文本锚点 4 / 4** | `.lumir-hp-composer .cm-content`：`"hnl-brk-aa"`、`"hnl-brk-cd"`、`"hnl-brk-gg"` 的字符盒；不再用 composer bbox 底边偏移 |
| 118-harness-composer-autoscroll | 2 | 3 | **文本锚点 3 / 3** | composer scope：`"l10"` 的字符盒（字形）；空行 / 行右侧空白用 `"l10"` + `dx/dy` |
| 119-toast-anchor-pane | 2 | 4 | **文本锚点 1 / AX 节点锚点 3** | 左 pane 右下角：`.lumir-toast` 里的 `"已保存"` 字符盒 + 右内边距偏移；右 pane 空白：AX 节点 `{role: AXList, nth: 0}`（tips 列表）bbox 顶缘 + 偏移；右 pane 右下角：`{role: AXWindow}` bbox 右下角 + 偏移 |
| 120-list-lazy-continuation-indent | 1 | 1 | **文本锚点 1 / 1** | 编辑器 scope：`"x"` 的字符盒（验收态文档唯一 x） |
| 224-harness-scroll-lock | 1 | 1 | **文本锚点 1 / 1** | `.lumir-hp-transcript`：末行 `"底部一行带必须有字形。"` 的字符盒（要求已可见） |
| 232-harness-ctxpop-width | 1 | 1 | **文本锚点 1 / 1** | `.lumir-hp-ctxpop`：`"越过 85% 警示线"` 的字符盒（hover 显示时） |
| 266-selection-delete-widgets | 3 | 10 | **文本锚点 10 / 10** | 编辑器 scope：表格 cell `"cx"`、`"d"`、`"甲"`（`nth` 消歧）；行空白 `"段落一句。"`、`"列表项"`、`"引用一句"` + `dx` |
| **合计** | **53** | **97** | **文本锚点 94 / 节点锚点 3 / 坐标 0** | 去重 38 点 = 36 文本 + 2 节点；坐标准许分支删除 |

### 6.1 为什么可以删掉写死坐标

- 所有 97 个点引用都找到了可跟踪的锚：94 个文本锚点（36 个去重字符 / 行文字）、3 个 AX 节点锚点（119 右 pane 的两块底色，2 个去重点）。
- 坐标形态的消费者原本只有这 10 个场景；它们全部可锚后**零消费者**。按「变更默认直接切断」删除 `pixel` 点的 `{x,y}` 语法与静态校验分支，不留兼容双写法。若实现期发现某个点确实无法锚定，按 proposal D1 回到提案更新，不在场景里私下留坐标。
- `geom.painted` 共 8 条断言 / 7 个场景（106、121、160、163、165、220×2、231）：已经走 `geom.target` 节点 bbox，无写死坐标，不改。

### 6.2 119 的 node 锚点细节

- `AXList` @截图 `1266,382 741×710` → 窗口框约 `(741.8, 224, 434.1, 416.1)`；`(1100,200)` = 顶缘 + `dx≈358.2, dy≈-24`。右 pane 的空白区域随 tips 列表 / 分栏水平移动，此锚点跟踪它。
- `AXWindow` 窗口框是 `(0,0,1200,800)`；`at {x:1,y:1}`（右下角）+ `dx≈-23, dy≈-45` = `(1177,755)`。右 pane 的右 / 下边贴着窗口，这两个方向不依赖分栏比例。
- 精确偏移以实现期真机快照重标；节点锚点同样受「标定步」保护（119 的 same/differ 本身是相对判据，加状态前「标定」可另补）。

### 6.3 文本锚点迁移注意

- 文本要取**采样时可见**的字面串：68 / 66 的选区态会把 `**粗体**` / `中间粗体` 显露成源码，`text` 用可见文字片段（如 `"粗体"`）；不在选区时渲染态仍需用它在 DOM 中可见的写法。
- 多匹配用 `nth`（如 266 的 `"d"`、页面里多处的表头名），或把 `scope` 写窄；不允许猜第一个。
- `char` 是子串内 0 起下标：需要「体」字就取 `"粗体"` 的 `char: 1`；需要行首 / 行尾字形的点可以取该行文本的第 0 / 最后一个字符再偏移。
- 所有相对位置以**字符盒**为基：`dx/dy` 是窗口点偏移，和旧坐标同空间；实现时用真机截图把每个点重新落到预期承载面，不能沿用旧数字不验证。
- 探针只在 dev flavour 存在；这 10 个场景现都至少有一个文本锚点，因此都要走 dev 运行（默认验收路径），bundle 实例会 INVALID。

## 7. 测试与验证设计

### 7.1 断言先行（实现前先红）

- **静态校验**：`checkScenario` 对 `pixel` 点拒绝 `x/y`（给「写死坐标形态已删除」文案）、拒绝空 `anchor`、同时写 `text` 与 `name/any`、未知键、`at` 越界、`dx/dy` 非数值、`nth/char` 非负整数、`char` 越界（若能在静态算）、空 `text` / 非法 scope 类型；接受合法文本 / 节点锚点；`same` / `differ` 每组 ≥2 点、`contrast.min` 必填不变。
- **纯函数单测**：文本匹配（出现枚举 / `nth` / `char` / 跨节点偏移映射）、viewport box → 窗口点（1:1，`dpr` 不乘）、viewport vs bounds 不一致报错、AX bbox → 窗口点逆比例、`at` + `dx/dy`、`pointToShotPx` 单次取整；这些不依赖真实页面，先跑红再实现。
- **探针协议单测**（fake driver / fake HTTP）：批量 command / report；`ok:false` 的原因透传为断言失败（或 `InfraError` 按环境）；bundle 实例 / 端点不可达 → `InfraError`；`--check` 不触碰网络。

### 7.2 反向必红（逐条，实测两读）

- 把 `anchor.text` 改成不存在的子串 → 断言 FAIL 带「找不到 / 0 处匹配」，不得回退任何坐标。
- `nth` 越界、`char` 越界、未指定 `nth` 的多匹配 → 各自明确 FAIL；加 `nth` / 精确 `scope` 后绿。
- 把 `scope` 改成无元素 / 多元素 → 明确 FAIL；文本藏在 `display:none` / 视口外 → 「不可见 / 不在视口」；`window.innerWidth` 与 bounds 不一致 → 窗口原点口径 FAIL。
- 在 fake page 里移动文本节点 / 改 range rect → 解析出的窗口点跟着移动（证明确实用了页面探针，不是旧坐标）；移出视口 → FAIL。
- 把 `pixel` 点改回 `{x,y}` → `--check` 报红（证明坐标语法真的删掉）。
- 标定先行：在真实 / 模拟采样面上，把锚点偏移改到纯色带 → `steps.md` 中先出现「标定 FAIL」（终判可以随后也红，归因看标定）；改回 → 绿；产品阈值退化（跨度在标定阈值与终判 min 之间）→ 标定过、终判红。
- 恢复输入后逐条判绿；两次读数与证据路径写进 mission 记录 / `.local/`。

### 7.3 真机实测项（必须做）

- **探针精度**：在 64 / 66 / 68 / 232 里至少取 3 个代表字（如 68 的「体」、64 的「粗体段」、66 的代码行字、232 的气泡警示句），记录探针返回窗口点 → `pointToShotPx` → 截图像素，与截图实际墨迹中心 / 7pt 采样方块对照；记录误差（WKWebView `coordsAtPos` / Range 整数截断，预期 ≤1px）与是否稳定过 `min: 60`。证据进 `.local/acceptance/`；误差若超过预期，不得放宽容忍 / 阈值，先查口径或改写锚点。
- **口径**：记录 `window.innerWidth/innerHeight`、窗口矩形、`devicePixelRatio`、`screenX/screenY`；确认 CSS px = 窗口点、`dpr` 未参与换算；确认 overlay titlebar 下视口原点 = 窗口原点。
- **逐场景真机重跑**：10 个 `pixel` 场景全部重跑（117 / 118 迁文本锚点；64 / 66 / 68 / 119 / 120 / 224 / 232 / 266 也全部改锚点并重跑），每次 PASS 记 `.local/acceptance/<日期>/<场景>/status.txt`；117 / 118 的标定步与 14 个 contrast 标定都要在读数里出现过。缺证据或失败按四类归因，不混算。
- **dev-only 行为**：确认 `bundleBinary()` 时文本锚点断言抛 `InfraError`（INVALID），不是 FAIL；默认 dev 运行不受影响。

### 7.4 命令

- `node scripts/acceptance/run.mjs --check` 退出码 0（新 schema 全部场景静态校验通过）。
- `node --test scripts/acceptance/lib/execute.test.mjs`（或 `bash scripts/acceptance/check-suite.sh`）全绿，包含新探针 / 转换 / 静态校验 / 反向必红用例。
- `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 与 `bash scripts/docs-check.sh` 通过（实现后再跑）；不产生视觉基线变更，不跑 `--update`。

## 8. 被否决的替代方案

- **AX-only 方案（只锚有 bbox 的 AX 节点）**：编辑器行内字形 / 表格 / transcript / 浮层文本无 bbox，只能覆盖 2 个场景、7 个点，90/97 仍手写坐标，解决不了立项动机。否决。
- **保留手写坐标 / 只靠人工重标**：本次事故的直接成因；每次排版变化都以终判 FAIL 出现，难与产品回归区分。否决。
- **坐标 + 锚点双写、解析失败回退坐标**：无兼容消费者，回退会让漂移静默。按「变更默认直接切断」否决。
- **把 chromium 的 `view.coordsAtPos` 直接搬进真机断言**：chromium 对强调段像素假绿（m291 自己写明），且真机要走页面探针的 dev-only 通道；本方案采用真机 WKWebView 页面探针，不用 chromium spec 的像素断言。否决「改视觉 spec 断言」。
- **为标定新增 `calibrate` 断言类型并短路**：D3 默认 A，先复用 `pixel` + label + 顺序。
- **不删坐标语法**：97/97 已可锚、0 消费者；保留它会成为下一次静默漂移的入口。D1 选删除。

## 9. 风险与边界

- **dev-only**：探针只在 Vite dev server + `LUMIR_ACCEPTANCE_TEXT_ANCHOR=1` 注入，与 `styleProbe` / `layoutProbe` 同；bundle 实例直接 INVALID。10 个 pixel 场景从此要求 dev 运行（默认验收路径）。
- **WKWebView 截断 / 采样误差**：`coordsAtPos` / Range 矩形有 ≤1px 取整；tasks 的真机实测必须记录误差与采样稳定性，不把截断误差当产品缺陷。
- **窗口原点 / dpr**：当前 overlay titlebar 下视口原点 = 窗口原点、1 CSS px = 1 窗口点；运行时用 `innerWidth/innerHeight` 对 bounds 做守卫，不一致即 FAIL。若未来改原生 titlebar / 缩放，守卫先红并需重标口径。
- **文本 / DOM 依赖**：`text` 是字面串、`scope` 依赖当前 DOM 类名；文案、fixture、类名变化会让解析失败（fail-loud），需同步更新场景。多处同名字串必须 `nth` / 更窄 scope，不能猜。
- **探针性能**：每个 `pixel` 断言一次批量 command 往返；验收时间会增加少量（实测后记录）。不能为省时间缓存旧坐标。
- **「先红在标定」不短路**：runner 仍继续后续 expect，可能同时看到标定与终判红；归因取先出现的「标定」FAIL（D3 A）。
- **不触产品行为**：无 `src/` 改动、无 spec delta、无视觉基线；范围限于验收套件、场景与 README。
