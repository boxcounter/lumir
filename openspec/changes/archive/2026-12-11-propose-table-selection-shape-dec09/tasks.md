# Tasks: propose-table-selection-shape-dec09

> 本 change 当前处于提案阶段（节点 1 已裁决，2026-12-10）。第 0 组是提案期已完成的制品与自验；第 1 组起是
> Alex 批准后的实现任务，先做第 1 组探针，探针结论改变方案时先回到节点 1，不静默扩 scope。

## 0. 提案制品（提案期）

- [x] 0.1 复现与读数：合成 fixture 的 Playwright 探针（chromium + 真机 UA 的 WebKit），读数与截图落
      `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/propose-table-selection-shape-dec09/`（design.md §1）
- [x] 0.2 proposal.md / design.md / 两份 spec delta / ADR 0009（accepted）+ ADR 索引
- [x] 0.3 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 与 `scripts/docs-check.sh` 通过（读数见本节末）
- [x] 0.4 一手资料对照（prosemirror-tables / prosemirror-view 源码、Typora、Google Docs API、Emacs 手册、Obsidian 发布说明），读过的原文与未验证项见 design.md §8
- [x] 0.4a 无首尾管道表的结构探针（r1 P1-1）：6 种表形态 × 6 种清空方式 = 36 个样本，直接清空 20 个失效、补竖线后 36 个通过；
      脚本与读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/propose-table-selection-shape-dec09/structure-probe.ts` / `structure-probe-out.json`
- [x] 0.5 Alex 节点 1 裁决：方案本身 + 十个裁决点（design.md §11；第 9 点即 ADR 0009 是否 accepted，第 10 点是 r1 评审新增的无首尾竖线表）。Alex 2026-12-10 07:34 原话「全按推荐。」——十个裁决点均取推荐项；另就存量缺陷（无首尾竖线表里折叠光标逐字删空首格会错列）原话「修。」，并入本 change
- [x] 0.6 ADR 0003 §3 例外注记：Alex 2026-12-10 09:38「我选择 A」后落实（同时确立编辑意图原则，写入 ADR 0009 Decision 8）。注记原文：「「永不改写源文件格式」有一个显式例外：ADR 0009 Decision 4 授权，在首尾无竖线的 GFM 表中，仅当结构后置校验判出清空被编辑那一行的首格或末格会错列或整表降级时，只给这一行补缺失的行首或行尾竖线，同表其余行逐字节不变。」

0.3 读数（2026-12-10，节点 1 已裁决、合并 master 后）：`validate --all --strict` 输出 `Totals: 33 passed, 0 failed (33 items)`，退出码 0；
`scripts/docs-check.sh` 输出 `docs-check: PASS`，退出码 0，其中 `openspec-archive-check: PASS（扫过 3 份 delta，13 条 MODIFIED，对比 229 段，无静默丢段；归档队列 0 项已完成 change 均有唯一条目）`。

## 1. 探针（实现前，结论不明不进第 2 组）

- [x] 1.1 WKWebView 上矩形形状开始 IME 组合，三条路径都测（design.md §12）：主路径（`keydown` keyCode 229 / `compositionstart` 时
      dispatch「清空 + 收拢光标」，输入法是否在收拢后的位置组合、收拢与提交能否合成一个撤销步、取消能否撤回）；低风险备选（只 dispatch
      选区到左上格内容、不改文档）；拒绝退路（能否在输入法接手前拦下组合）。挂点在编辑器自己的 `domEventHandlers.keydown` /
      `compositionstart`（分发器对 IME keydown 整体放行）。探针用真机（当前 harness 的 computer use 能力）+ webkit-realua 两层；
      每条路径另测：WebKit 若在 `compositionstart` 之前已改 DOM、而组合回读事务被事务层兜底拒收，DOM 是否重新同步回 state
      （不同步即视图 / 源码发散）；另测组合期间（含折叠光标停在行尾管道之外后开始组合）选区事务是否被归一过滤器改写——合同要求一次都不改写；
      主路径不可行时带三条路径的读数回节点 1
      读数（2026-12-10，探针原型 `scripts/acceptance/driver/ime-rect-probe.mjs` + dev-only 场景 `266r-table-rect-ime-probe`；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/`
      `out/1.1-*.json`（chromium / webkit-realua）与 `native-1.1/`（真机 WKWebView，266r PASS 65.2s）；三层逐字段一致）：
      - 挂点时序：`compositionstart` 与 keydown 229 两个挂点都在 marked text 回读之前完成收拢 dispatch，`view.compositionStarted` 保持为真；
        收拢后首个组合回读落在空 cell widget 边缘（`|  s|  | 甲 |`，不在收拢光标 70），与 2.2a 的 widget 边缘归一一致、结构无损
      - 拒收后 DOM 重新同步：refuse / refuse-early / main-early / select-early 四种形态 `dom_state_divergent=false`，兜底拒收后 DOM 回到 state
      - 组合期归一：组合标志由 `compositionstart` / `compositionend` 写进 StateField，组合期 4 个事务改写 0 次（不门控时同样 0 次：组合期选区一直是折叠光标）
      - 合成层判不了：对照组 `rect-control-cell`（今天的 cell 内折叠光标组合，无矩形）在三层都保不住 marked text 节点（提交文本未落地，doc 成 `| csx |`），
        所以「提交位置 / 取消撤回 / 收拢 + 提交一个撤销步」只能由真实输入法判；`preventDefault` 不阻止合成组合开始，拒绝路径能否拦下原生输入法同样未判
      - 结论（编排方 2026-12-10 裁定）：按主路径实现 6.5；266r 人工段 N1–N4 在实现完成后与 Alex 做一次真实输入法验收（测真实现比测原型信息量大）
- [x] 1.2 命令级命中条件（`commandGate`）不命中时 `⇧` 方向键确实不被消费（`defaultPrevented` 为假、原生扩选照常）；命中时
      分发器 `preventDefault` 后 WebKit 不再改原生选区（真机 + webkit-realua）
      读数（chromium + webkit-realua 一致，`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/` `out/1.2-*.json`）：未命中时 ⇧→ / ⇧↓ 在 cell 与段落里 `defaultPrevented=false`、原生扩选照常（67→68、67→71）；
      window keydown 冒泡监听 `preventDefault`（与 `KeymapRegistry.attach` 同一挂点）后五次 ⇧ 方向键 CM 与 DOM 选区都不动，同一监听里 dispatch 的落点 3/3 逐值等于目标。
      真机层未单测：266 / 266p 的 cgevent ⇧→ 随第 8 组改写后承担该见证
- [x] 1.3 绘制路径选型实测：cell 整格着色用 cell 装饰 class（推荐）还是自定义 `layer()`；表格行上关掉
      CodeMirror 线性选中带的方式（不得影响线性内容的 M285 逐字符着色）；按压期间 cell 盒逐值不变；`⌘A` 与跨整表选区（含文档以表格
      开头 / 结尾）今天怎么画、改为整格着色后起点 0 是否仍有坐标退化（r1 P2-1，未验证项）
      读数（chromium + webkit-realua 一致，`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/` `out/1.3*-*.json`）：
      - 今天的 ⌘A（文档以表格开头 / 结尾）已有整窗涂色：1 条带高 33,554,428 px，`coordsAtPos(0, +1)` 全零矩形（存量现象，本 change 的绘制合同一并覆盖）
      - 线性部分用 `layer()` + `RectangleMarker.forRange`：段落内选区与 `drawSelection` 逐值相同（P6）；⌘A 时剔除表格行后最大带高 33 px、与表格行 0 重叠
      - cell 着色：另挂一层独立 mark 装饰时 class 落在 `.cm-lp-table-cell` 内层 span，只涂到字形框、空 cell（replace widget）完全不渲染；选中 class
        直接加在 cell 元素自身时两格（含空 cell widget）整格着色、cell 盒逐值不变。实现取后者：选中 class 并进 `src/preview/livePreview.ts` 的 cell mark
        attrs，`EmptyTableCellWidget` 自带选中态（design.md §6）
- [x] 1.4 结构后置校验与补竖线在 0.4a 之外的形态上成立：多列、短行补列、转义管道、紧贴形态、首尾管道混用、引用 / callout / 列表
      （含列表里的引用）容器；每种形态 × 清空首格 / 末格 / 整行 / 表头首格 / 表头整行 / 全部；全部用与渲染同一份 lezer GFM 解析器判
      读数（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/` `1.4-structure-probe.ts` / `1.4-structure-probe-out.json`）：21 种形态 × 7 种清空 = 147 个样本，直接清空 57 个失效；「首格 / 末格被清空且该行缺对应竖线才补」
      后 147/147 通过，非编辑行 147/147 逐字节不变；竖线插在 `TableRow` 节点的 from / to，容器前缀天然不碰；短行「末格」按最后一列或最后一个源码 slot 判结果相同

## 2. 形状函数（单一来源）

- [x] 2.1 新模块（与 `src/cell-geometry.ts` 同层、strip-only 语法）：`selectionShape(state)` 返回线性 / 矩形 /
      组合，复用 `verifiedGridTables` / `cellClamp` / `cellContentRange`，不读 DOM
- [x] 2.2 单测：生成器覆盖 列数 × 对齐空白 × 首尾管道 × 短行补列 × 转义管道 × 容器前缀 × 端点位置（含管道符两侧
      零宽位、分隔行、行首尾管道之外、表格前后空行）× 方向；断言形状分类、cell 集合（含被包住的表）、线性部分边界（表格前后空行
      不进线性部分、表外端点在空行上时线性部分为空）与 P7（端点在表内的线性区间不含管道符 / 换行 / 分隔行 / 容器前缀字节）
- [x] 2.2b 单测：形状函数按行取表（复用 `gridTableOnLine` 的行相交规则）；`row.from` 之前的一切位置（容器前缀、列表缩进、顶层 0–3 空格缩进）
      与行尾管道之外的位置先钳进 cell 再判形状——同一格内为钳后区间的线性（`⌘⇧→` 从格内到行尾管道之后得到「到这一格文字末尾」）；
      分隔行上的端点成矩形
- [x] 2.2c 归一（只对非空选区的 main 区间）：
      - 同事务路径：`transactionFilter` 只追加 `sequential` 选区规格，不增删 annotation / `userEvent` / `scrollIntoView`；带文档改动的事务按
        `tr.state`（或映射后重解析）算形状；单测「同事务归一过的编辑仍可一次撤销」
      - 单独的归一事务（只改选区、不带 `scrollIntoView`、带 `addToHistory: false`、排在更新之后）：按压窗口关闭时、组合结算后、绕过过滤器的
        事务（undo / redo 等 `filter: false`）落地后形状与选区仍不等时；单测「撤销到一个记录了未归一选区的历史点后，形状与 `state.selection` 仍相等」
      - 不归一：按压窗口内（窗口内的编辑先关窗归一再执行，单测覆盖）；IME 组合期（组合标志由 `compositionstart` / `compositionend` 与结算回调
        写进 StateField，不只看 `userEvent`；单测「组合期纯选区事务不被改写」）
      - 幂等：对归一结果再跑形状函数不再触发归一（单测断言不成环）
      实现 `src/selection-normalize.ts`（md 模式装配于 `src/editor.ts` 的 modeExtensions）：状态层判据由 `tests/unit/selection-normalize.test.ts` 7 条钉住；
      反向必红（去掉组合门控 / 按压门控 / 同事务改加 addToHistory:false / 去掉同事务归一四个变异体各判红 1–3 条，恢复后 7/7）读数
      `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group2/reverse-red-normalize.txt`；视图层（单独事务排在更新之后、拖拽松开不滚动、
      编辑入口前置）的端到端判据归 3.5
- [x] 2.2a 单测：空 cell 落点在 replace 区间内部，按 DOM 回读归一到 widget 边缘的两个位置时形状不变
- [x] 2.3 性能：只为选区两端所在的表建模型；1MB 文档 `⌘A` 下形状判定耗时读数进证据
      读数（`tests/unit/selection-shape.test.ts` 的 2.3 用例，1,048,610 字符）：`⌘A` 0.015–0.021 ms、末表矩形 0.026–0.039 ms（20 次均值）
      2.1–2.3 实现 `src/selection-shape.ts`；生成器属性测试 > 20,000 个端点对；反向必红（去掉完整包住 / 钳 / 空行收边 / 分隔行归属四个变异体各判红 3–4 条，恢复后 20/20）读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group2/reverse-red-shape.txt`

## 3. 绘制

- [x] 3.1 按形状绘制：线性部分沿用 `drawSelection`；表格行上不画线性带；被覆盖 cell（含空 cell widget 与补空列）
      整格着色，取 `--sel-band`，三主题
- [x] 3.2 矩形形状下不显露被覆盖 cell 的源码、不画独立光标
- [x] 3.5 视觉场景（chromium + webkit-realua）：在归一后的钳过线性选区上分别执行 `⌘X`、拖动到段落、IME 组合起始、`⌃D`，每次之后文档里
      每一根管道符逐字节保留；拖拽松开后的归一不引起滚动（scrollTop / scrollLeft 逐值不变）；反向必红：关掉归一后同一断言判红
- [x] 3.4 揭示滚动与摘录浮动钮：矩形 / 组合形状上取 head 格的盒子，揭示仍走同一条公开 CM 路径（content-width 的可见窗口条款）
- [x] 3.3 属性测试（chromium + webkit-realua）：design.md §6 的 P1–P7（P6 对含表样本只判编辑字节）；反向必红：把绘制回退为线性带的变体在含零宽位端点
      的样本上判红，恢复后判绿，两次读数进证据
      第 3 组落地（`src/selection-paint.ts` 形状驱动的同名选区层 + cell 元素自身的选中 class，`src/preview/livePreview.ts` / `src/style.css` / `src/preview/reveal-gate.ts` /
      `src/quote-gesture.ts`）；视觉场景 `tests/visual/scenes/table-selection-shape-dec10.spec.ts`（chromium + webkit-realua，35 条 × 2）：20 个生成器样本
      （容器 × 列数 × 对齐空白 × 首尾管道 × 短行）逐对判 P1/P2（表格行上无线性带、单带高 ≤ 2.5 行高）、P3（整格着色集合 = Node 侧同一形状函数给出的集合，含被包住的表）、
      P4（着色底色 = --sel-band）、矩形不画独立光标；另有现场形态、3.2 不显露、cell 内线性只涂字形、⌘A、三主题、P5（无选区 / 矩形 / 按压中 / 松开 / 撤销五时刻 cell 盒逐值相同）、
      3.4 摘录钮落在 head 格旁、3.5 六条。读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group3/`：green-both.log 70 passed；反向必红 A（绘制回退为按 state.selection 画线性带）4 条判红，读到带高 33,554,426 px；
      B（关掉归一）3.5 的 5 条判红。已知无区分度：3.5「指针拖到行尾之外」在两个变异体下都绿——posAtCoords 把行尾之外的落点就给在末格 slot 内，这条只判松开后不滚动

## 4. 键盘

- [x] 4.1 `⌃⇧F/B` 在 cell 边缘一步越过管道符、矩形态每步一格；`⌃⇧A/E`、`⌥⇧F/B`、`⌃⇧N/P` 的矩形态口径
      实现 `src/table-extend.ts`（纯判定，经 `selection-shape` 的 `tableCellAt` 取 head 格）+ `src/editor.ts` 的 `extendInTableAware` / `extendToLineBoundaryTableAware`；
      cell 内部仍委托既有逐字素 / 按词落点（`extendByWord` 本就按 cell 内容区钳）。判据：`tests/unit/table-extend.test.ts`（现场序列、收缩、紧贴形态、空 cell、对齐空白、矩形态每步一格、`⌃⇧E/A`）
      + 视觉场景 `tests/visual/scenes/table-selection-keys-dec10.spec.ts`（真按键经分发器，chromium + webkit-realua 12 passed）。
      反向必红（变异 A：水平步长恒 delegate）：视觉 4 条判红、单测 6 条判红，恢复后两支全绿；读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group4/4.1-*`
- [x] 4.2 `src/keys.ts` 新增四条命令 `editor.table-extend-forward/backward/up/down`（实现委托 `⌃⇧F/B/N/P` 的同一落点）与
      `Shift-ArrowRight/Left/Down/Up` 四条绑定；命中条件写进 `src/main.ts` 的 `commandGate`（head 所在行是矩形且未降级的 grid 表格行），
      MUST NOT 挂在既有扩选命令上；作用域派生为 `editor`、MUST NOT 进 `COMPOSER_TEXT_COMMAND_IDS`（单测对账）；`文案-Copy.md` 补四条 docKey 与命中条件说明；键位面板与 `[keys]` 覆盖面随表生长（既有单测对账）
      命中条件抽成纯函数 `tableExtendGate`（`src/table-extend.ts`，`main.ts` 的 `commandGate` 只调用它）；单测钉住命中面（cell、行首尾管道、引用前缀、顶层缩进、分隔行）与不命中面
      （段落 / 列表 / 引用 / callout / 表前空行 / 非矩形表 / code 模式），`tests/unit/keys.test.ts` 对账作用域 = editor、不在 `COMPOSER_TEXT_COMMAND_IDS`、四条 `Shift-Arrow*` 只归新命令、
      分发器在命中条件为假时 `defaultPrevented` 为假；文案 D1156–D1163。视觉场景「表格外的 ⇧ 方向键不被消费」含「从空行 ⇧↓ 进表格那一步原生、下一步命令接管」（`[false, true]`）。
      反向必红（变异 B：命中条件恒真）该条判红，恢复后判绿；读数同上目录 `4.2-reverse-B-gate-true.log`
- [x] 4.3 `⌃D/⌃H/⌃K/⌥D/⌥⌫` 在矩形上清空、`⌃T` 不动、`⌃G` 折叠、`⌃Y` 按粘贴口径
      编辑核 `src/rect-edit.ts`（纯函数，第 6 组的键入 / 粘贴 / 剪切 / IME 收拢复用）：按形状产出 changes + 新选区，只改内容区间、短行补列在行尾追加、
      dispatch 前用 `findTables`（经 `gridTablesInRange`）重解析结果逐格比对，校验不过只给被编辑且不一致的行补首 / 尾竖线再校验，仍不过返回拒绝（6.1c 的校验本体已在此）；
      `rectEdit` annotation；kill 槽取复制口径（矩形 TSV）。`src/editor.ts` 的 `applyShapeEdit` 接进 `⌃D/⌃H/⌥D/⌥⌫/⌃K/⌃Y`；`⌃T` 有选区本就不动、`⌃G` 折叠到 head。
      「操作没有执行」说明：D1164（块放不下，写明两边行列数）/ D1165（组合形状上粘贴格子块）/ D1166（结构校验不过），经 `setTableEditNotice` 注入 toast。
      判据：`tests/unit/rect-edit.test.ts`（delta 场景逐条 + 属性测试 11 种表形态 × 全部矩形 × 清空 / 键入 / 单值粘贴 1188 个样本：结构不变、只改被覆盖格、
      非编辑行逐字节不变、带首尾管道形态的被编辑行逐字节等于独立算出的期望行）；视觉场景同文件 `tasks 4.3` 段 7 条 × 两引擎。
      反向必红：编辑核三个变异体（关补竖线 / 写整个 slot / 不追加补列）分别判红 3 / 8 / 2 条；编辑器接线变异体（`applyShapeEdit` 恒不接管）视觉 6 条判红；恢复后全绿。
      读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group4/4.3-*`
- [x] 4.4 矩形上的普通移动键先折叠到 head 格（`→`/`⌃F` 到内容右缘可停靠位，`←`/`⌃B` 到内容起点，其余从内容起点按既有语义移动）
      `tableCollapseTarget`（`src/table-extend.ts`）+ `src/editor.ts` 的 `collapseCellShapeForMove`（`→` / `⌃F` 的内容右缘不可停靠时按 `dockable` 向本格内容起点回退）；
      视觉场景 `tasks 4.4` 段 11 条 × 两引擎（`→ ⌃F ← ⌃B ⌃E ⌃A ↓ ⌃N ↑ ⌃P` 与反向矩形；`⌃A` 沿用既有「行的可见行首」口径）。反向必红（折叠恒不接管）11 条判红；
      第 4 组收尾回归（本组场景 + table-selection-shape / logical-line-selection / m285 / m118 / m168，两引擎）153 passed。读数 `group4/4.4-*`、`group4/group4-green-regress.log`

## 5. 指针

- [x] 5.1 拖选 / `⇧` 点击跨 cell 实时整格着色；cell 内三击选该 cell 内容；矩形不进语法包裹外扩
      `src/preview/livePreview.ts`：mousedown 三击在 grid cell 内只选 cell 内容区间（空 cell 落在空 cell 落点；`EmptyTableCellWidget.ignoreEvent` 只放行三击的 mousedown）；
      mouseup 外扩在形状非线性时跳过。拖选 / `⇧` 点击的整格着色由第 3 组的形状驱动绘制层承担（按压期间已实时跟随）。
      判据：视觉场景 `table-selection-keys-dec10.spec.ts` 的 `tasks 5.1` 段 5 条 × 两引擎 10 passed（含外扩门控的区分度对照：同格线性选区照常外扩）。
      合同先行读数：改动前同一批断言 3 条判红（两条三击、外扩门控），拖选 / `⇧` 点击两条在改动前已绿（绘制层已覆盖）；证据 `group5/5.1-red-before.log`、`group5/5.1-green-both.log`

## 6. 编辑入口

- [x] 6.0 `rg` 全部读 `state.selection` 的生产代码，逐处判定是否需要问形状，清单记进本条（design.md §5.3）
      检索 `rg -n 'state.selection|.selection.main|selection.ranges' src`（2026-12-10，tip f075dba8，23 个文件）。逐处判定：
      - **要问形状、已接管**：`src/editor.ts` 的 Emacs 删除 / kill / yank（4.3）、扩选与移动（4.1 / 4.4）、`absorbNativeEdit` / `deleteSelectedRanges` / `replaceSelectedRanges`（6.1）、
        贴图插入 `pasteImage`（6.1d / 6.3）、paste / copy / cut / dragstart / drop / compositionstart（6.1b / 6.3 / 6.4 / 6.5）；`src/preview/livePreview.ts` 的三击与 mouseup 外扩（5.1）；
        `src/preview/reveal-gate.ts`、`src/selection-paint.ts`、`src/quote-gesture.ts` 的锚点（第 3 组）
      - **要问形状、本条回补**：`src/preview/math.ts:281` 行内公式的显露直接读 `state.selection`——矩形一覆盖含公式的 cell 就显露源码、格宽跳变（违反「矩形覆盖的 cell 不显露」）；
        改读 `reveal-gate` 新增的 `shapeRevealSelection`（按形状剪过、不取按压快照，既有按压语义不变）。视觉判据「tasks 6.0」两引擎 2 passed，改动前判红（`group6/6.0-*`）
      - **不需问形状**（只读 head / 只认空选区 / 不在表格里）：`src/editor.ts` 的 goto-line、frontmatter caret、scrollIntoView 复位、URL 取标题（只接管空选区）；`src/main.ts` 的会话选区恢复、
        link.follow、代码块全屏；`src/link-suggest.ts`（空选区）、`src/toc.ts`、`src/markdown-scrollport.ts`（head）；`src/list-indent.ts`（TAB 行集本不写表格行）；
        `src/enter-indent.ts` 的 grid Enter（非空选区与 grid 表相交即只消费，矩形 / 组合天然命中）；`src/preview/mermaid.ts` / `frontmatter.ts` / `math.ts:331`（块级，不在 cell 里）；
        `src/preview/lists.ts`（组合结算）；`src/code-identifiers.ts`（code 模式）；harness composer 各处（不是编辑器选区）
      - **已知不改（Non-goal）**：`src/search.ts:73` 搜索预填与 `src/quote-gesture.ts:565` 摘录原文仍取源码切片（不写文档）
- [x] 6.0a 线性编辑按（归一后的）线性选区执行：依赖 2.2c 的归一保证 `state.selection` 不含结构字节，既有线性消费者（剪切 / 复制、IME 回读、
      拖动、`⌃D/⌃H/⌥D/⌥⌫/⌃Y`、默认粘贴与 `pasteURLAsLink`）不逐个改写
      无新增代码：线性路径的安全由 2.2c 的归一保证（`tests/unit/selection-normalize.test.ts` 7 条）与 3.5 的端到端判据（`⌘X` / 拖动 / IME 起始 / `⌃D` 后管道符逐字节保留，两引擎）承担；
      4.3 的 `applyShapeEdit` 只在形状非线性时接管，线性形状照旧落到这些既有路径
- [x] 6.1 原生输入闸门（`absorbNativeEdit`）按形状分派：键入、删除、Enter；矩形形状下未列出的 inputType 一律
      `preventDefault` 且不改文档（DOM 入口）
      `src/editor.ts` 的 `absorbNativeEdit` 在非空选区上先问形状：非线性交 `absorbShapeInput`——`insertText` 进左上格、`delete*` 清空、`insertParagraph` / `insertLineBreak` 只消费，
      其余会改文档的 inputType（拼写替换、格式化、拖入等）`preventDefault` 且不改文档、给 D1167 一句说明；`history*` 交回既有路径。
      判据：视觉 `tasks 6.1 / 6.1a / 6.6` 段（真键入 Q / Backspace / Delete / Enter、合成 `insertReplacementText` / `formatBold`）两引擎；改动前判红（`group6/6.x-red-before.log`，17 条），改后 `6.x-green-both.log` 34 passed
- [x] 6.1a 事务层兜底：`EditorState.transactionFilter`，起点形状含矩形或组合、且改动区间与所涉表（第一张 `from` 到最后一张 `to`）相交时，
      拒收用户直接输入族（键入 / 删除 / 粘贴 / 拖放 / 剪切）中不带矩形编辑 annotation 的事务并给一句说明（Decision 8：用户的操作没执行）；表外写入照常落地、不提示；应用改写与程序化写入不经此闸；豁免按判据点名：`appRewrite`、`trustedLoad`、`backupRestore`；撤销 / 重做以
      `filter: false` 天然绕过、不另写豁免。单测覆盖「直接 dispatch 碰表的未标记事务被拒收」「只改表外段落的未标记事务落地（模拟 URL 标题升级）」
      「`trustedLoad` 重载与 `backupRestore` 恢复落地」「撤销放行」
      `src/rect-guard.ts`（strip-only，`guardRejects` 纯判定 + `rectEditGuard`，md 模式装配于 `src/editor.ts`）；用户发起（带 userEvent）的被拒给 D1167，程序化静默。
      单测 `tests/unit/rect-guard.test.ts` 6 条（碰表未标记被拒 + 用户 / 程序化两种说明口径、表外落地、trustedLoad / backupRestore / rectEdit 豁免、撤销放行、线性不设闸、编辑核试算不被误拦）；
      反向必红四个变异体（不拒收 / 程序化也说明 / 去 backupRestore 豁免 / 一切写入都拒）各判红 1 条，恢复后全绿（`group6/6.1a-reverse-red.txt`）；视觉端到端一条两引擎。
      实现期发现：编辑核的试算事务也经过 transactionFilter，装上兜底后被误拦（浏览器里键入报「结构校验不过」）——试算一律 `filter: false`，单测钉住
- [x] 6.1d `src/editor-annotations.ts` 新增 `backupRestore` annotation，`src/save-controller.ts` 的崩溃备份恢复整篇替换带上它；
      图片粘贴的「先落盘、后插入」在插入被拒时给出说明（竞态，design.md §4）
      `backupRestore`（`src/editor-annotations.ts`）由 `src/save-controller.ts` 的恢复整篇替换带上（兜底单测的豁免条覆盖）；贴图竞态：`pasteImage` 插入前若选区已是矩形 / 组合则不插、给 D1168，文件留作附件
- [x] 6.1b 拖放：矩形 / 组合形状上阻止 `dragstart`；落点在 grid cell 内的 `drop` 按 cell 内粘贴口径处置
      `tableInputHandlers`（`src/editor.ts`，Prec.highest）：矩形 / 组合上 `dragstart` 阻止并给 D1167；落点在 grid cell 内的 `drop` 按 cell 内粘贴口径（压平换行、转义管道符，同编辑器内拖来按移动）；
      拖进被选中的多格不改文档。视觉两引擎（合成 DragEvent；落点按坐标，判结构：仍两格、文字落第一格、f 不动）
- [x] 6.1c 结构后置校验：dispatch 前用同一 lezer GFM 解析器重新解析结果源码里该表所在的块并逐格比对；无首尾管道的行首格 / 末格被清空
      时按裁决点 10 的结论处置（推荐项：只给该行补对应一侧的竖线，再校验）；仍不通过则整次拒绝并提示
      校验本体在 `src/rect-edit.ts`（4.3 落地）：`planWithBase` 用 `gridTablesInRange`（即 `findTables`）重解析结果源码、逐格比对，不一致只给被编辑行补首 / 尾竖线再比一次，仍不过返回拒绝、给 D1166。
      单测：delta 场景「无首尾管道符的表上清空首格」三组 + 变异体拒绝；属性测试 1188 样本含 4 种无首尾管道形态；反向必红 M1（关补竖线）3 条判红（`group4/4.3-reverse-red-core.txt`）
- [x] 6.1e 折叠光标单字符删除并入结构后置校验（Alex「修。」）：无首尾竖线表 cell 内的 Backspace / Delete / ⌃H / ⌃D 路径在 dispatch 前过
      6.1c 的同一 lezer 结构后置校验与同一逐行补竖线（首格清空且无行首管道时补行首竖线、末格清空且无行尾管道时补行尾竖线）；补后仍不成立
      则整次拒绝；单测覆盖正反向（反向必红，红绿读数进证据）
      `src/editor.ts` 的 `deleteRange`（Backspace / Delete / ⌃H / ⌃D，以及同落点的 ⌃K / ⌥D / ⌥⌫）在改动落在一格之内时经 `planInCellChange` 过同一校验与同一逐行补竖线；补后仍不成立整次拒绝、给 D1166。
      单测 `rect-edit.test.ts`「6.1e」1 条（首格删空补行首、末格删空不补、首格未删空不补、带管道不补、表外不经校验、引用里补在 `>` 之后、变异体拒绝）：反向必红（关补竖线）判红、恢复判绿
      （`group6/6.1e-reverse-red-unit.txt`）；视觉四键 × 两引擎 `|  | d`，一次撤销还原
- [x] 6.2 cell 内键入 / 粘贴的 `|` 转义
      `escapeCellValue`（`src/rect-edit.ts`，按结果源码判奇偶反斜杠）接进 cell 内折叠光标键入、cell 内线性选区替换、矩形键入 / 粘贴、cell 内粘贴与拖入。单测转义口径 + 视觉「键入 | 得 \|、先 \ 再 | 只得 \|」两引擎。
      已知限制（真机 N1–N4 后确认）：IME 组合提交的半角 `|` 不转义（组合期不改写事务；本 change 不改，登记为已知边界）
- [x] 6.3 粘贴：HTML 表格 / TSV / 单值三种解析；单值写进每个被覆盖的格；块比矩形大（或 cell 内粘贴时超出表格）整次拒绝并提示
      （提示文案写明块与选区的行列数，进 `文案-Copy.md`）；图片粘贴在矩形上拒绝、不落盘；URL 当作格值、`pasteURLAsLink` 不作用于矩形；
      cell 内粘贴多行文字压平换行
      `tableInputHandlers.paste`：矩形 / 组合上图片整次拒绝（D1168，不落盘）、HTML 表格 / TSV / 单值解析（`clipboardBlock` + `parseCellBlock`）、块大于矩形整次拒绝（D1164 写两边行列数）、URL 当作格值（Prec.highest 先于 `pasteURLAsLink`）；
      cell 内多行压平、格子块从本格起整格覆盖、超出表格拒绝（`planCellBlockPaste`）；单行无管道符的纯文本交回既有路径（默认粘贴 / URL 取标题）。单测 delta 场景 + 视觉三条两引擎
- [x] 6.3a 向短行补出的空列写入时在行尾追加缺失的 cell；空 cell 落点为 slot 起点之后一位
      `writeChanges`（`src/rect-edit.ts`）：补出的空列写非空值时按列序在行尾追加（有收尾管道时 ` v |`，无则 ` | v`），清空不追加；空 cell 写入点 = slot 起点之后一位。
      单测「向短行补出的空列写入」三组 + 属性测试 short / bareShort 形态；反向必红 M3（不追加）2 条判红
- [x] 6.4 复制 / 剪切：TSV（格值里的字面 Tab 换成空格）+ `<table>`（格内为 HTML 转义后的源码纯文本）；跨边界组合按源码顺序拼接
      `tableInputHandlers.copy / cut`：矩形 `text/plain` = TSV（`\|` 还原、字面 Tab 换空格）、`text/html` = 同形 `<table>`；组合按源码顺序拼接；剪切 = 复制 + 清空、一个撤销步，只读只复制。
      单测 `shapeClipboard` + 视觉「复制 / 剪切」两引擎
- [x] 6.5 IME 收拢（按 1.1 的探针结论落地：主路径，挂 `compositionstart` / keydown 229，回读之前收拢）——原生终判已过：266g 系统拼音 / 266i Chatterfly / 266h 全空 + 两行矩形（2026-12-11，`.local/acceptance/2026-12-11-table-selection-native-3/`）；提交后光标的 b328bafa 复核见 8.4
      `collapseShapeForComposition`（keydown 229 与 `compositionstart` 两个挂点，先于输入法取得插入点）：编辑核 `type ""` 收拢、`isolateHistory` 起新事件、`input.type.compose.start`，随后的 `input.type.compose`
      按 CM history 口径并进同一撤销步；组合以空串结束且文档仍是收拢后的样子时 `undo` 撤回收拢。合成序列视觉两引擎（收拢落点、取消撤回）；提交位置、收拢 + 提交一个撤销步、真实取消由 266g / 266h / 266i 与 Alex 的真实输入法终判见证（见上）
- [x] 6.5a 空 cell 的编辑位置（Alex 2026-12-10 真机现场：清空一格 / 单击空 cell 后光标整行高、停在格与下一格的分界；空 cell 里拼音组合的 marked text 进了相邻 cell）
      合同先行：delta「选区形状」新增「空 cell 的编辑位置」段 + 场景「空 cell 里的光标与 IME 组合留在该格」。实现：`src/preview/livePreview.ts` 的非零宽空 cell 改为 cell 自己的 mark（slot 空白留作格内文本，空态 = class `cm-lp-table-cell-empty` + 读屏名 D210），只有零宽 slot 保留插入点 `EmptyTableCellWidget`；`src/selection-shape.ts` 的 `cellEdgeCaretAssoc` / `caretAssocFix` + `src/selection-normalize.ts` 同事务与单独路径把停在 slot 两端的折叠光标朝格内关联（位置不变，组合期不动）；`src/style.css` 空 cell `white-space: pre`（WebKit 首列 nowrap 合并空白）。replace 注册表删去 `table-empty-cell`（该站点已不是 replace）。
      判据：`tests/visual/scenes/table-empty-cell-caret-dec10.spec.ts` 两引擎（生成器 24 个空 cell 样本：单击落点 + DOM 选区焦点在格内文本节点 + 光标矩形在格盒内且高 ≤ 行高；slot 闭区间逐位；合成组合 marked text 留格、提交落格；清空后续打；chromium CDP 真组合），实现前判红读数 `.local/reviews/impl-table-selection-shape-dec10/evidence/red-before-impl.txt`（marked text 落进第 2 列、光标高 29.25 / 33.25 px）；单测 `tests/unit/selection-normalize.test.ts` 的关联方向三条（含反向必红）。真机：场景 266f
- [x] 6.5b IME 收拢会话按结算结果收尾（Alex 2026-12-11 真机现场：提交正确但要 ⌘Z 三次；Esc 取消后两格停在清空态）
      `src/editor.ts` 的 `settleImeCollapse`：收拢时记下收拢前文档与撤销栈深度；`compositionend` 后经共享组合生命周期 `scheduleCompositionSettle`（新消费者 `rect-ime`）结算——文档仍是收拢态即逐步撤销回收拢前深度（取消，任何事件序）；有提交且会话内改动被拆成多个撤销事件时撤销回收拢前、核对文档逐字节相等后以一个 `isolateHistory full` 事务重放。不再看 `compositionend.data`。`settleSelectionBeforeEdit` 在 `view.composing || view.compositionStarted` 时早退（评审 r1-delta4 R5-P3-1）。
      判据：`tests/visual/scenes/table-empty-cell-caret-dec10.spec.ts`「IME 收拢会话」5 条 × 两引擎（实现前全红：撤销栈 +3 / +2、取消后两格清空），读数 `.local/reviews/impl-table-selection-shape-dec10/evidence/r2-red-history.txt` / `r2-green-file.txt`；真机：场景 266g 的事务序探针
- [x] 6.6 每个动作一个撤销步；只读会话全部不改文档
      每个动作一个事务：视觉用例逐条在动作后一次撤销还原（键入另验一次重做）；只读会话（vault 外，`externalFiles` 桩）上键入 / Delete / 粘贴不改文档、复制得 TSV，两引擎

## 7. 既有测试迁移（期望写的是被推翻的行为，逐条改准）

- [x] 7.1 `tests/visual/scenes/markdown-editing-stability.spec.ts`：L727 / L728 / L729 / L748 / L749 的 `[2,32)` 跨行删除（期望 `| |\n`）、
      L730「表格同一行跨 cell：管道符随源码删除」、L740 / L741 / L745 / L746 跨 cell 键入替换四条、L742「表格跨行键入替换」
      （`anchor: 2, head: 32`，期望 `| Q|\n`）、L800–L808 的组合期「文档与选区原样」断言（随 1.1 的路径反转）、L815 / L826 的 `| Qd |`
      断言 → 新期望（逐条见 design.md §9）
      逐条按 design §9 改准：`[2,32)` 跨行 Backspace / Delete / 反向 / undo / ⌘S → `|  |  |\n| --- | --- |\n|  |  |\n`，选区仍是两行两列矩形（anchor / head 落在两角格的空 cell 落点 2 / 27，反向 27 / 2）；
      `[26,30)` Backspace → `|  |  |`（26 / 29，用例名改为「两格清空、管道符保留」）；跨 cell 键入四条 → `| Q |  |`、caret 27；跨行键入 → `| Q |  |\n| --- | --- |\n|  |  |\n`、caret 3；
      组合期用例按 6.5 主路径反转：`compositionstart` 即收拢（两格清空、光标 26），以空串结束撤回收拢，之后键入得 `| Q |  |`；redo 只判文档（选区是 CM history 的映射细节，用例内注明）。
      读数：迁移前同一批 12 条 × 两引擎 = 24 条判红（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group7/targets-before.log`，即旧期望在新行为下恰好全红、无其他用例受影响），
      迁移后 `group7/targets-after.log`（markdown-editing-stability + logical-line-selection + m285 两引擎）167 passed
- [x] 7.2 `tests/unit/editor-transition-matrix.ts:145` 与 `:261`（撤销「paste × table-cell」的高风险族排除）、`tests/unit/editing-oracle-model.ts:425-436`：独立对照模型加入矩形
      语义与一份只覆盖 fixture 形态的最小表格切分（模型不 import 生产代码；同时删去「本模型 MUST NOT 复制第二份表格解析」注释，
      理由见 design.md §7），选区维与第 ⑦ 高风险族；线性期望按同一钳规则算（模型自带，不 import 生产判定）
      `tests/unit/editing-oracle-model.ts`：自带最小表格切分（`modelTables` / `modelRect`，只覆盖首尾带管道、顶格的 fixture 形态，不 import 生产解析），矩形上键入进左上格、删除清空、
      粘贴一个格的值写每格、与表相交的非空选区 Enter 只消费；删去「本模型 MUST NOT 复制第二份表格解析」注释。`tests/unit/editor-transition-matrix.ts`：撤销 paste × table-cell 排除与折叠粘贴的 N/A，
      新增第 ⑦ 族 `ADR0009-table-rect`（idle × 键入 / 删两向 / 粘贴 / Enter + settling × 删两向 / 粘贴 / Enter；settling × 键入留在 settling-window 族），M854 族去掉 table-cell。
      读数：改模型前 `editor-transition-matrix.spec.ts` 的 table-cell 三态判红（`group7/full-before-migration.log`），改后 `group7/targets-before.log` 中 matrix 与 editing-oracle 两引擎全绿；单测覆盖契约 12 条全绿。
      拖放、未标记的直接 dispatch、无首尾管道的表不在本矩阵动作维 / fixture 里，由 `table-selection-keys-dec10.spec.ts`、`rect-guard.test.ts`、`rect-edit.test.ts` 覆盖（族注释写明）
- [x] 7.3 `tests/visual/scenes/logical-line-selection-nov30.spec.ts:305` 起的表格扩选：落点断言保留，补形状断言
      `logical-line-selection-nov30.spec.ts` 的「表格行沿用 ⌃N 的表格路由」用例：落点断言保留，补形状断言（两格整格着色、同一列、表格行上无线性选中带），两引擎绿（`group7/targets-after.log`）
- [x] 7.4 `tests/visual/scenes/m285-selection-layer.spec.ts`：线性逐字符合同不变，补「表格行上无线性带」一条
      `m285-selection-layer.spec.ts` 新增一条：跨整表的线性选区段落部分仍由选区层逐字着色、表格行上 0 条线性带、四格整格着色；线性逐字符的既有用例原样全绿（`group7/targets-after.log`）
- [x] 7.5 回扫全部视觉 / 单测 / 验收场景里对「跨 cell 选区按源码删除」的期望，逐条改准。检索串按文件的真实写法（r1 P2-2：
      旧串匹配不到 `anchor: 2, head: 32` 这种写法）：`rg -n 'Qd \||\| Q\|\\n|"\| \|\\n"|anchor: (2|26|30|32), head: (2|26|30|32)|\[(2|26|30|32), ?(2|26|30|32)\)' tests scripts/acceptance`，
      外加 `rg -n 'compositionstart' tests/visual/scenes` 里落在表格 fixture 上的用例；命中清单记进本条。该检索串在 tip 上实测命中 30 处（含 composer 单测与非表格用例等噪声），逐条判定后才改，不按命中批量替换
      命中清单（2026-12-10，tip 903e4614 后）：`tests/unit/composer-inline-cards.test.ts`、`tests/unit/composer-nav.test.ts` 共 10 处 `anchor: 2, head: 2`（composer 光标，非表格，噪声）；
      `tests/unit/editing-oracle-model.ts` 一处旧注释「表格 cell 选区 [26,30) → `| \nd |`」（已改，7.2）；`tests/visual/scenes/markdown-editing-stability.spec.ts` 的 :619（折叠光标列内键入 `| c | Qd |`，非跨 cell，保留）与
      :727–749、:808–826 全部（已迁移，7.1）。`compositionstart` 检索落在表格 fixture 上的：editor-transition-matrix / editing-oracle（随 7.2 的模型改准后两引擎绿）、markdown-editing-stability（7.1 已反转）、
      本 change 自己的两份场景；其余 11 个文件（harness / composer / wikilink / 列表 / 选择器）不在表格上。`scripts/acceptance` 里的 `| Q |\n` 写法检索串没有命中（场景里是 YAML 双引号串），按文件逐个读：
      266 W2 与 266p 三轮 W2 已在 8.1 / 8.1a 改准。另：`tests/visual/scenes/table-foundation-v2.spec.ts:227` 断言渲染文本含 `a\|b`——评审 r1 P2-2 裁定 B 后改为渲染 `a|b`、源码仍是 `\|`

## 8. 真机验收场景

- [x] 8.1 场景 266：W1 不变；W2 期望从 `| Q |\n` 改为 `| Q |  |\n`，头注释与正文的「源码精确」口径改写（design.md §9）；新增 W3
      （Alex 现场：`| cx | d | 甲 |` `⇧→` ×3 → 截图取色判段落 / 列表 / 引用无选中色、两格有选中色 → 键入 `Q` → `file.exact`）
      真机 PASS（2026-12-11 18:58 批 8/8，跑批时 tip 3e3d6766）：W2 得 `| Q |  |\n`；W3 两格有选中色、段落 / 列表 / 引用无选中色，键入 `Q` 后 file.exact `| Q |  | 甲 |`。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/run.log`（8/8 PASS 段）
- [x] 8.1a 场景 266p `266p-editor-witness-divergence`（已随 `fix-acceptance-save-waits-dec09` 进 master）：三轮 W2 的 `file.exact` 与 CM doc 见证改为同一新期望
      真机 PASS（2026-12-11 18:57 批，266p 88 断言、0 失败）：三轮 W2 的 `file.exact` 与 CM doc 见证均为 `| Q |  |\n`。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/run.log`（8/8 PASS 段）
- [x] 8.2 场景 265：期望不变，复跑一次确认折叠光标路径未回归
      真机 PASS（2026-12-11 18:54 批，265 33 断言、0 失败）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/run.log`（8/8 PASS 段）
- [x] 8.2a 新场景：无首尾竖线表（`a | b` / `--- | ---` / `c | d`）里折叠光标逐字删除首格字符（Backspace / Delete / ⌃H / ⌃D）→
      `file.exact` 数据行 `|  | d`、表头与分隔行逐字节不变；结构后置校验与逐行补竖线的真机见证（存量缺陷「修。」）
      真机 PASS（2026-12-11 18:55 批，266b 13 断言、0 失败）：四键各自 ⌘S 后 file.exact `|  | d`、表头与分隔行逐字节不变、⌘Z 存回原文。证据同上 `run.log`（8/8 PASS 段）；反向必红见 8.4
- [x] 8.3 新场景：跨边界选区删除、TSV 粘贴、复制后贴进段落、引用里的表、只读会话
      真机 PASS（2026-12-11 18:56 批，266c 11 断言、0 失败）：T1 TSV 粘贴、T2 复制 TSV 再贴进段落、T3 段落选进表头行删除、T4 引用里的表键入 Q 全部按期望落盘。证据同上 `run.log`（8/8 PASS 段）；只读会话仍由视觉场景两引擎覆盖（缺口如实登记）
- [x] 8.4 每条新 / 改断言做反向必红实测，红绿读数进 `.local/acceptance/<日期>/`
      反向必红已跑（2026-12-10 真机变异体）：A-step / C-pipes / D-handlers / E-shape-edit 判红、恢复后绿；B-paint（绘制回落为线性带）在 WKWebView 上无区分度、只在视觉层判红（已知，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-10-table-selection-native-2/red-B-paint.log` mutant exit=0；视觉判红读数 `group3/reverse-A-paint-linear-band.log`）。
      提交后光标复核（S14C-R5-P3-2）：2026-12-11 22:58 起在 tip b328bafa 上跑 266h run5，1/1 PASS——全空矩形提交后 head/anchor 65（落在「是」之后）、一次 ⌘Z 回原文、Esc 取消回矩形；两行矩形提交 + 一次 ⌘Z 回原文与两行矩形。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/266h-run5/`（`266h.log` / `tip.txt` / `266h-rect-ime-extra-cases/steps.md`）

## 9. 验证

- [x] 9.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
      读数（2026-12-10，tip c77799d6）：`Totals: 33 passed, 0 failed (33 items)`，退出码 0；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/openspec-validate.log`。
      最终复跑（2026-12-11，tip `7f23f368`（合并 master 后），归档前）：`Totals: 44 passed, 0 failed (44 items)`，退出码 0；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/openspec-validate-final.log`。`scripts/docs-check.sh`：`docs-check: PASS`，退出码 0，其中归档对账 `扫过 29 份 delta，43 条 MODIFIED，对比 910 段，无静默丢段`，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/docs-check-final.log`
- [x] 9.2 `scripts/gate.sh all`（含本地像素层；动过 `src/style.css` / `src/preview/**`）——如需更新基线，截图先给 Alex 过目
      最终读数（2026-12-11，tip `7f23f368`（合并 master 后））：gate quick `GATE RESULT: 14/14 PASS（SKIP 0）`，退出码 0（编排方复跑；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/gate-quick-final.log`）；IME / 表格 13 spec `283 passed / 1 skipped`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/ime-specs-b328bafa.log`）。视觉全量含像素层（tip b4e77b44，本次 run 的构建产物）：`GATE RESULT: 15/16 PASS（SKIP 0）`，退出码 1——唯一红项 `editing-oracle.spec.ts:1099` webkit IME settle 64ms>60，经复现率对照判 master 存量 flake（master 2/20 vs 分支 1/20；同类判据见 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/ime-oracle-dec11/report.md`），不归因本 change；其余 2465 passed（`group9/gate-visual-6.log`）。perf resident-memory 读到 254.66MB（超 <250MB 阈值，`group9/gate-all-4.log`），经 Alex 2026-12-10「不排。因为偏差并不大，< 20MB，< 10ms」的 standing decision（`docs/specs/standing-decisions.md`）覆盖；m133 面板基线经 Alex「更新。」只改那一张 png（cc2051fe）
- [x] 9.3 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入，实测判红；恢复输入后判绿。两次读数记进证据
      反向必红读数索引（全部在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/`）：group2/（形状、归一）、group3/（绘制 A / B）、group4/4.1–4.4（步长、命中条件、编辑核三变异体、接线、折叠）、group5/5.1-red-before.log、group6/6.0-red-before.log、6.x-red-before.log（17 条）、6.1a-reverse-red.txt（6 个变异体）、6.1e-reverse-red-unit.txt、group7/targets-before.log（旧期望在新行为下恰好全红）、review-r1/（P1-1 改前红、P2-1 / P2-2 / P3-1 单测变异体、P2-4 两条视觉变异体、裁定 B 改前红）、group9/redo-red.log。已知无区分度、如实登记：3.5「指针拖到行尾之外」、rect-guard「试算不被误拦」（新口径下兜底本就不判试算）、selectionShape 缓存（性能项，正确性单测不分辨，由浏览器读数承担）。第 8 组真机断言的反向必红由 `group8/run-native.sh red <变异体>` 在真机窗口执行
- [x] 9.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；失败项按「失败与 finding 归类」四类归因
      已填（2026-12-11，实现 tip b328bafa）：`proposal.md`「节点 2：归档记录」含五态表、五要件事实与指针、Alex 裁决原话、范围外修复标注、已知限制与四类归因；第 8 组 8.4 已勾（提交后光标由 266h run5 在 b328bafa 上复核 PASS），归档后三读数待归档提交后追加