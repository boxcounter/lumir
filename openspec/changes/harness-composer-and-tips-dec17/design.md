# Design: harness-composer-and-tips-dec17

## 1. 现状与根因

- **输入框偏小**：`.lumir-hp-composer` 的 `max-height:150px` 是固定值（`src/harness-panel.css:2282`），不随 pane 高变化；上下文 chip 另占 `composerBox` 上方一整行（`src/harness-panel.ts:4872-4875`、`:5073`）。
- **工具折叠行像轮次分隔线**：`.lumir-hp-tools` 带上下 1px hairline，且摘要行是 24px 高、无缩进对齐的独立块（`src/harness-panel.css:924-1028`）。live 路径本就把工具块与正文留在同一 `streamingEl`；但恢复路径（快照 / 会话恢复共用 `appendSnapshotMessage`）对每条 `assistant` 记录新建一个 `.lumir-hp-msg-assistant`（`src/harness-panel.ts:12608-12647`），后续的 `tool` 记录挂在上一块尾部。于是一条回复拆成多个 `Agent` 区块，工具块像分隔线一样横在它们之间。
- **两处 tips 样式分裂**：Harness 空态是自制的居中 flex 三行（`src/harness-panel.ts:4837-4870`、`:7102-7111`）；content pane 是 `workspace-tips` 的「标题 + 编号 + h3 + 说明 + 右侧快捷键」列表（`src/workspace-tips.ts:26-57`、`src/workspace-tips.css`），且只有五条。
- **文件树快捷键已有但未在 tips 露出**：`view.toggle-sidebar` 的默认绑定 `Cmd-b` 在 `src/keys.ts:940`，命令标签 / aliases 在 `src/command-meta.ts:120`。

## 2. Composer 高度、展开钮与上下文标签

### 2.1 量化口径

令 **H** = `.lumir-harness` 的 clientHeight（harness pane 的可用高度，不是窗口高度）。两档上限：

| 状态 | 输入区高度上限 | 触发 |
|---|---|---|
| 常规（自适应） | `0.40 × H`（±1px） | 初始态；展开态再次点击后 |
| 展开 | `0.80 × H`（±1px） | 点击 / 键盘激活底栏展开钮 |

80% 对齐 Zed PR #28420 的 `vh(0.8)`。两者都只作用于 `.lumir-hp-composer`（输入区）自身：`min-height` 仍为 48px；
内容未到上限时高度随内容自然增长；一旦 `scrollHeight` 超过上限，`overflow-y:auto` 在输入框内部滚动，pane 不增高、
控制行不被挤出可视区。窗口 / pane 高度变化后用 `ResizeObserver`（或等效的局部尺寸观察）重算两档上限；不在编辑器
keypress-to-paint 路径加轮询 / scroll 监听。

### 2.2 展开态与按钮

- 新增一个运行期布尔 `composerExpanded`（不写 `config.json`、会话文件、草稿或 `harness_pane` 布局位）；面板重建 / 新会话按常规态起。
- 按钮是原生 `<button>`：位于控制行右端、发送钮左侧（有停止钮时在停止钮左侧），24×24 命中区沿用控制行按钮尺度；始终在场。
  图标用 inline SVG（展开 / 收起形），不加新图标库依赖；`aria-expanded` 随状态切换，`aria-label` 与 `title` 取
  D1350「展开输入框」/ D1351「收起输入框」，`onRelabel` 重取。
- 只做按钮，不新增全局命令 / 快捷键（Zed 的 Shift-Esc 不引入）；按钮可 Tab 聚焦、Enter / Space 可激活。
- 状态迁移：常规 → 展开 = 点击；展开 → 常规 = 再点同钮。发送成功时回常规态；发送被拒、草稿驻留时保持展开态。
  展开态的高度是固定撑到 `0.80H`（即使内容更短），内容更多时仍以 `0.80H` 为上限内部滚动。
- 切换只改容器高度 / class / `aria-expanded`；不替换或重建 composer 子 DOM，不清空草稿、引用 / 图片 / 消息摘录卡片、
  光标 / 选区或撤销历史。焦点留在按钮上（键盘路径），输入区再次聚焦时保持既有光标 / 选区行为；IME 组合同样不重启。

### 2.3 上下文标签迁入底栏

- 把现有的 `.lumir-hp-chip` 元素从 `composerArea`（`composerBox` 之前）移动到 `.lumir-hp-ctl` 内，保留同一元素与
  `applyChip()` / `refreshChip()` 的所有取值、状态与刷新时点：D332（路径 + 视口范围）、D373（带引用卡片时只亮路径）、
  D333（无文件）、D1235（受权限策略保护）。不改任何文案。
- 控制行从左到右：模型选择器 → 权限 / 模式选择器 → 上下文标签 → ctx 读数 → 弹性间隔 → 展开钮 → 停止钮（仅运行中）
  → 发送钮。上下文标签是其中唯一的可收缩项：单行、`min-width` 见下条「窄宽度降级」、`text-overflow:ellipsis`、`white-space:nowrap`；
  `title` 仍保留完整路径（`applyChip` 现有行为）；它不得把模型 / 模式 / ctx / 发送控件挤出或遮住。
- **窄宽度降级（Alex 2026-12-17）**：`syncChipFit`（ResizeObserver 观察底栏与其子项 + `applyChip` 刷新时调用，不进 keypress 路径）
  先按完整文本量自然宽度，大于「底栏剩余宽度」则降为只显示文件名（`textContent` = 路径末段；`title` / `aria-label` = 完整路径 + 行范围）。
  受保护（D1235）与无文件（D333）两态不降级、不隐藏；`.lumir-hp-chip` 带 `min-width:56px`，文件名放不下时仍保留该宽度并省略。
  本 change 曾短暂采用「宽度不足整枚隐藏」，已被此规则取代。
- 移除 `.lumir-hp-chip` 原来的整行宽 / 上外边距 / 下方 `sp-2` 留白语义（那些是它独占一行时的几何）。

### 2.4 兼容性判断

本 change 没有需要保留旧布局的外部消费者：这是单机、单用户 UI。直接替换旧高度上限与旧 chip 位置，不提供开关、不双写、
不留旧 CSS 类作为兼容层。

## 3. 工具折叠行与一轮回复的单一 Agent 消息块

### 3.1 折叠头样式：以 `.lumir-hp-think-head` 为单一来源

| 视觉量 | 现行 Thinking 折叠头 | 工具折叠摘要行的目标 |
|---|---|---|
| 左缘 x | 消息内容左缘 | 与 Thinking 左缘差 ≤1px（同一外层 margin / padding） |
| 行高 | 22px | 22px |
| 字号 / 字色 | `calc(var(--fs-meta) * var(--lumir-hp-scale, 1))` / `--text-3` | 同值 |
| hover | 文字变 `--text` | 同值 |
| gap / chevron | `sp-2` / 9×9 SVG，展开时右转 90° | 同值，共用同一份折叠头 CSS 或同一组声明 |
| 容器 | `.lumir-hp-think` margin-top `sp-2` | `.lumir-hp-tools` 同样只留上外边距；去掉上下 1px border 与块级 padding |
| 状态 | `aria-expanded` 翻转、点击展开正文 | 同值（点击摘要展开 / 收起步骤行） |

`.lumir-hp-tools` 不再有 `border-top` / `border-bottom`；Agent 消息内部没有水平分隔线。本 change 不新增任何轮次分隔线，
轮次之间继续用 transcript 既有 16px gap。摘要的宽度按内容收缩（同 `.lumir-hp-think-head` 的 `display:flex; max-width:100%`），
不铺满阅读栏。撤回 / 运行中 task 行 / Web 审计的既有规则都不动。

### 3.2 轮次分块：live 与恢复共用

- **live**：`ensureStreamingMessage()` 在首次文本 / 思考 / 工具事件时建唯一 `.lumir-hp-msg-assistant`（已有行为，`m383` 的到达序不变式继续守）。工具块 `ensureStreamingMessage` → `ensureToolsBlock` 仍把块追加到同一个 `streamingEl`；不新增第二条 `Agent` 头。
- **恢复**：`appendSnapshotMessage` 改为按 record 顺序维护「当前 Agent 块」，而不是每个 `assistant` 建新元素。
  - 遇到 `assistant`：若已有当前块则追加正文段 / 思考块；否则新建一个块（首条 record 的 ts 落 `data-msg-ts`）。
  - 遇到 `tool`：若已有当前块则追加工具块；否则新建一个 Agent 块再追加（覆盖纯工具回复、工具先到）。
  - 遇到 `user` / `compact` / `notice`：封口当前块，后续 `assistant` / `tool` 另起。`notice` 仍是既有的独立 notice 消息（不并入 Agent 块）。
  - 一段结束时后处理：`collapseTools()` / `collapseBlock()` 对每个工具块照旧生效；块尾 `ensureMessageActions` 一次，只有一条操作行。
- **共用构建器**：live 的块构造与恢复的块构造要有同一处「建 Agent 块 / 追加正文 / 追加思考 / 追加工具」的实现，
  不允许恢复路径另写一套平行逻辑（REVIEW.md「同一语义两处真源」）。`ensureToolsBlock` 要把 host 指向当前 Agent 块，
  而不是 `lastAssistantEl`。
- **元数据**：合并块的 `data-msg-ts` 取首条 record 的时间（live 是消息创建时刻，语义一致）；复制源 = 该块所有正文段
  按 record 序拼接（不含思考 / 工具文本）；`syncLatestRound`、消息摘录 `at` 归属、撤回钮仍只挂最后一条用户消息。
  `m383` / `恢复渲染与默认渲染一致` 的思考默认折叠、工具单行不折叠、Web 审计不计入等全部沿用。

## 4. 空态 tips 与 content「使用小贴士」

### 4.1 共享一份列表

把 `.workspace-tips` 内部的「标题（h2）+ 有序列表（两位编号 / h3 标题 / 说明 / 右侧 token）」抽成共享的构建件和样式；
content pane 继续保留它自己的 `workspace-tips` 外框（inset 铺满、内容底色），Harness 空态在既有 `.lumir-hp-empty` 的
居中位置内挂同一份列表，并让 `.lumir-hp-empty` 成为 inline-size container 以继承同一套容器查询退让。
Harness 空态的可访问性同构：`role=region` 由可见 `h2` 命名、列表 `role=list`、条目标题为 `h3`。

| 条目 | 标题 | 说明 | 右侧快捷键 |
|---|---|---|---|
| 01 | D1040「Harness 面板」/「Harness pane」 | D1114「展开或收起。」/「Open or collapse.」 | `glyphForCommand('harness.toggle', true)`（⇧⌘A） |
| 02 | D1308「Harness 会话」/「Harness sessions」 | D1309「选择并切换。」/「Pick and switch.」 | `glyphForCommand('harness.sessions', true)`（⇧⌘H） |

标题取共享的 D1035「使用小贴士」/「Tips」。旧的 `emptyHarnessTip` / `emptySessionTip` / `emptyQuoteTip` 结构、
`.lumir-hp-empty-tips` / `.lumir-hp-empty-tip*` 样式一并删除；D1043 / D1046 为零消费者，按「变更默认直接切断」删除。
空态原本的无按钮 / 无输入框 / 无大卡片、随语言重取等约束保留。

### 4.2 content pane 第 6 条

`src/workspace-tips.ts` 的 `TipFeature.id` 联合加 `"toggle-sidebar"`，`FEATURES` 末尾追加：

- `title: D1352`（「文件树」/「File tree」）
- `description: D1353`（「收起或展开左侧文件树。」/「Collapse or expand the file tree.」）
- `token: { kind: 'key', command: 'view.toggle-sidebar' }` → `glyphForCommand(..., true)`，不硬编码 ⌘B。

顺序固定为原来的 `outline → quick-open → wikilink → split-pane → close-pane`，然后 `toggle-sidebar`（第 06 条）。
`createWorkspaceTips` 是首启 / 普通无 Tab / 空 vault / 双 pane 的唯一构建入口，四处自动同步。

## 5. i18n 文案键

| 键 | zh | en | 消费点 |
|---|---|---|---|
| D1350 | 展开输入框 | Expand composer | 展开钮常规态的 `aria-label` / `title` |
| D1351 | 收起输入框 | Collapse composer | 展开钮展开态的 `aria-label` / `title` |
| D1352 | 文件树 | File tree | content tips 第 6 条标题 |
| D1353 | 收起或展开左侧文件树。 | Collapse or expand the file tree. | content tips 第 6 条说明 |

- 新键从当前最大 D1349 之后连续编号，同时写入 `src/copy-data.ts` 与 `文案-Copy.md`；`copy.test.ts` 的 deck 双向漂移门禁保持绿。
- 复用既有：D1035、D1040、D1114、D1308、D1309（Harness 空态列表）；D647 仍是 `view.toggle-sidebar` 的命令标签。
- D1043 / D1046 删除并更新邻接注释（编号不复用）。`t()` 调用点全部经 `onRelabel`，切换 zh↔en 时展开钮与两处 tips 重取。

## 6. 视觉门禁与基线

- 新增 / 改动的结构断言与计算样式断言放 `tests/visual/scenes/`；像素 / 整页对比归本地 `scripts/gate.sh visual`（CI 不跑 Playwright）。
- 可能受整页基线影响的面（实现时以 runner 的失败清单为准）：`m303-harness-panel`、`m347-harness-composer`、`m351-harness-visual-fidelity`、`m383-harness-thinking-order`、`m363-harness-thinking`、`harness-typography-nov23`、`harness-session-picker-key-dec15`、`no-tab-empty-workspace-nov28`、`first-run-onboarding-nov25`、`first-run-empty-state`、`m320-pane-split`、`m149-tabs` 等。
- **基线更新是人肉裁决点**：先把旧 / 新截图放 `.local/reviews/harness-composer-and-tips-dec17/` 送 Alex 过目；批准前不得 `--update` / `--update-all`。批准后只更新清单内的基线，并用 `git log -1 -- <png>` 回扫含被移动 / 删除元素（旧 chip 行、旧三条 Harness tips、工具 hairline、五条 workspace tips）的整页基线；拿不准时 `scripts/visual/run.sh --stale-check <spec>`。

## 7. 可机器判定的验收断言（完整）

标记：**C** = 新 `tests/visual/scenes/harness-composer-tips-dec17.spec.ts`；**W** = 既有 visual spec 改准；
**U** = unit；**A** = 真机验收场景；每个新增 / 修改断言都要做一次反向必红实测（见 tasks 1.9）。

### 7.1 Composer

1. **高度随内容增长**（C）：H = `.lumir-harness` clientHeight。输入 1→N 行，`.lumir-hp-composer` 的 `getBoundingClientRect().height` 随行数增加（单调增），无内部滚动（`scrollHeight <= clientHeight`）。
2. **40% 上限与框内滚动**（C）：继续输入到 `0.40H` 容差 ±1px 后，高度不再增长；`scrollHeight > clientHeight`，`getComputedStyle(overflowY) === 'auto'`；pane / 控制行未超出可视区；删行后高度回落。
3. **pane 高度变化重算**（C）：改变 viewport 高度（或 pane 高）后，不变输入内容的常规上限等于新 H 的 40% ±1px；展开态同理 80%。
4. **展开 / 收回**（C）：点击展开钮 → `height = 0.80H ±1px`、`aria-expanded=true`、可读名「收起输入框」；内容超过 80% 时 `scrollHeight > clientHeight`；点同一钮 → height ≤ 0.40H + 1px（自适应）、`aria-expanded=false`、可读名「展开输入框」。键盘聚焦按钮 + Enter / Space 同样可切换。英文界面读 Expand composer / Collapse composer（D1350/D1351 重取）。
5. **不丢状态**（C）：切换前后 `composer.textContent`（或草稿模型值）逐字符相同，引用 / 图片卡片数量相同，保存的选区与撤销历史不变（在同一 JS 会话内比较）；发送成功后回常规态，发送被拒 / 草稿仍在时仍为展开态。
6. **上下文标签同排**（C）：`.lumir-hp-chip.closest('.lumir-hp-ctl')` 非空；它不再是 `composerBox` 的前序兄弟 / `composerArea` 的直接行；与 `.lumir-hp-model`、模式 chip 的垂直中心差 ≤1px；`composerArea` 中不存在一个只包住它的独立行。
7. **底栏不溢出**（C）：1200×800 默认 1:1 pane 下 `.lumir-hp-ctl` 的 `scrollWidth <= clientWidth`；模型 / 模式 / 标签 / ctx / 展开 / 发送各可见按钮的矩形互不相交，且都在 `composerBox` 内；标签 `white-space: nowrap`、`text-overflow: ellipsis` 且 `title` 含完整路径（降级态含行范围的完整文本）。
    **降级判据**（C）：视口 900 / 1000 / 1060 / 1100 / 1150 / 1200 / 1600 下标签始终在场且有文字；降级态文本等于文件名、无「上下文」/「视口」/「·」，`title` 与 `aria-label` 含文件名与「视口」；至少一档降级、一档完整；受保护与无文件态在 700 宽下 `display` 非 none；ctx / 展开 / 发送矩形互不相交（控制行溢出只记读数不判红）。
8. **标签三态不回归**（W）：切文件后标签文本出现新路径与视口行范围；无文件 D333；受保护 D1235 且仍可见于底栏（`上下文注入与可见性`、`deny 路径对 agent 不可见` 的场景改准）。

### 7.2 工具折叠行与轮次块

9. **同缩进同样式**（C）：同一 `.lumir-hp-msg-assistant` 内同时渲染 `.lumir-hp-think-head` 与 `.lumir-hp-tool-summary` 时，二者的 `getBoundingClientRect().left` 差 ≤1px；`height` 都是 22px；计算 `fontSize` / `color` / `gap` / `rowGap` 相同；chevron 宽高同为 9px；展开后 chevron `transform` 旋转与 Thinking 一致；hover 后 `color` 变为相同 `--text` 值。
10. **无分隔线**（C）：`.lumir-hp-tools` 的 `borderTopWidth` 与 `borderBottomWidth` 均为 0px；该消息内没有横向 `<hr>` / border / 伪元素分隔；工具摘要的宽度小于消息宽（未铺满）。
11. **live 多段穿插**（C）：mock fixture 依次产生正文 A → 2 个工具调用 → 正文 B → 1 个工具调用 → 正文 C；终态后 `.lumir-hp-msg-assistant` 只有 1 个、`.lumir-hp-role`「Agent」只有 1 个；直接内容子项类序列与内容依次为正文 A、`.lumir-hp-tools`、正文 B、`.lumir-hp-tools`、正文 C。
12. **恢复一轮一块**（C）：snapshot / 会话恢复记录 `user, assistant(A), tool, tool, assistant(B)` → 1 个 `.lumir-hp-msg-assistant`；内容序 A → 工具块 → B；1 个 `.lumir-hp-msg-actions`；复制源 = A+B；`data-msg-ts` = 首个 assistant 记录时间。工具先到（`user, tool, assistant(B)`）与纯工具（`user, tool, tool`）同样得到 1 个 Agent 块，没有 transcript 根孤儿。
13. **轮次边界**（C）：`user, assistant(A), tool, user, assistant(B), tool, compact, assistant(C)` → 3 个 Agent 块；不跨 `user` / `compact` / `notice` 合并；每块正文与工具不串到相邻轮。
14. **既有语义不回退**（W）：摘要仍需 ≥2 行才折叠、单行不折叠；计数只算真实工具调用（含 Web 审计不计入）；点摘要展开 / 收起步骤行、审计详情组开合不改写；运行中 `task` 行不被隐藏；`m383` 的到达序矩阵继续绿。

### 7.3 空态 / tips / i18n

15. **Harness 空态两条**（C）：空 transcript 的 `.lumir-hp-empty` 内有可见「使用小贴士」h2 与恰好 2 个 `.workspace-tips-item`；item 01 标题 / 说明 = D1040 / D1114、token = `glyphForCommand('harness.toggle', true)`；item 02 = D1308 / D1309、token = `glyphForCommand('harness.sessions', true)`；条目标记为两位编号 `01` / `02`；无 `Quote to chat` / `Select text` 文案、无按钮 / 输入框 / 大卡片。
16. **两处 tips 同样式**（C）：同一主题、同一缩放下，Harness 空态与 content pane 的 `.workspace-tips-title`、`.workspace-tips-index`、`.workspace-tips-label`、`.workspace-tips-description`、`.workspace-tips-token` 的计算 `fontSize` / `fontWeight` / `color` / `lineHeight` / `gap` / 对齐值逐项相等；窄 pane 容器查询的退让结果也相等。
17. **content tips 六条**（W/U）：首启、普通无 Tab、空 vault、双 pane 四处 `.workspace-tips-item` 数量 = 6，前五条顺序与文字不变，最后一条 id / 标题「文件树」/ 说明 / token `⌘ B` 正确；`tests/unit/workspace-tips.test.ts` 的 id 列表含 `toggle-sidebar`、命令列表含 `view.toggle-sidebar`，其余负向断言（通用快捷键不回流）保持。
18. **i18n 键**（U）：`D1350`–`D1353` 在 COPY 与 deck 双列逐字相等（`copy.test.ts`）；切换 en 后空态两条与展开钮读屏名换成英文；`D1043` / `D1046` 不在 COPY、不在 `src/**` 消费点；`tests/unit/copy.test.ts` 的 CJK 字面量门禁仍绿。

### 7.4 真机验收场景（真实 WKWebView）

19. **A — composer**（新场景，编号按 COVERAGE 取）：打开合成 harness-note fixture → 在 composer 输入多行直到超过 40% → 只读 `styleProbe` / `layoutProbe` 读 H 与 `.lumir-hp-composer` 高度：高度增至 (0.40H±1) 封顶、`scrollHeight > clientHeight`；点展开钮 → (0.80H±1) 且 `aria-expanded=true`；再点 → 回 ≤0.40H 且 `aria-expanded=false`；切换前后草稿文本不变；上下文标签的 AX 文本仍在、且在同排底栏（几何探针）。
20. **A — 一轮一块 / 工具折叠**（新场景）：「正文→工具→正文」的 mock 工具循环回复经恢复 / 重新加载后，transcript 只有一个「Agent」角色行；工具摘要与 Thinking 折叠头几何 / 样式一致；无 hairline；空态两条 tips 文字在场。
21. **A — tips**（新场景）：content pane 空工作区的 AX 可见六条含「文件树」与「⌘ B」；Harness 空态只有两条 tips、无「摘录到对话」；标题「使用小贴士」在场。若 AX 无法读几何，使用既有只读 style probe（不改 DOM / 焦点 / 选区），按先例做反向必红。

### 7.5 反向必红清单（每条都要有实测读数）

- CMP：把 40% 上限改回 150px、把展开态高度改回 40%、去掉 `aria-expanded` 翻转、把 chip 放回 composerBox 上方、去掉 `min-width:0` / ellipsis 让其溢出 —— 对硬断言均应判红。
- TOOL：给 `.lumir-hp-tools` 加回 border、给摘要加左 padding / 改高 24px、把恢复改回「每 assistant 记录一条消息」、把工具块挂回 transcript 根 —— 对硬断言均应判红。
- TIPS：把第三条 Quote to chat 加回空态、从 content tips 去掉 File tree、把 `view.toggle-sidebar` 换成硬编码 ⌘B 或错的命令 —— 对硬断言 / unit 均应判红。
- I18N：删掉一条 deck 行、保留 D1043 / D1046、把 `t()` 改成中文硬编码 —— copy / CJK 门禁均应判红。

## 8. 风险与不做的事

- **高度量测与 IME**：切换高度可能影响 CM 的 cursor reveal；用纯 class 切换、不重建编辑器；断言只读几何，不引入任何 selection 操作。
- **布局回流**：`ResizeObserver` 只在 `.lumir-harness` 与 composer 自身，不挂编辑器内容；高度变化发生在用户输入后，不能进 keypress-to-paint 路径（ADR 0002 §6）。
- **恢复分组遗漏**：`notice` / `compact` / `user` 都要收口当前块；`assistant` 的空正文、只有 reasoning 的情形不得丢块或造空 Agent 行；`m383` 的 live 到达序不因此改动。
- **基线静默过期**：五条 workspace tips / 旧独立 chip / 旧三条 tips 几乎出现在所有空工作区基线上；按 `git log -1 -- <png>` 与 `--stale-check` 做全量回扫，不只看新 spec。
- **非目标**：不改后端 / wire / config / 工具 / 权限；不改发送与 IME；不新增快捷键 / 持久化；不改 content tips 现有五条；不改 tool 摘要计数与折叠阈值；不新增轮次分隔线。
