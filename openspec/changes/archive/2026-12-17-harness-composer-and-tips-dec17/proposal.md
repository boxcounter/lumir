# Proposal: Harness 输入框自适应并可展开、工具折叠归入 Agent 区块、tips 统一为「使用小贴士」列表

- Change ID: harness-composer-and-tips-dec17
- 日期: 2026-12-17
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

Alex 在 2026-12-17 的界面走查里对 Harness 输入区、工具调用折叠行与两处空态 tips 给出四条裁决。
现状（master `d3b60ad1`）的对应事实：

- `.lumir-hp-composer` 的 `max-height` 写死 `150px`（`src/harness-panel.css:2282`），大 pane 下输入框仍然偏小；
  `Context: <文件> · viewport lines a–b` 上下文 chip 在 `composerBox` 上方独立占一行（`src/harness-panel.ts:4872-4875`、`:5073`）。
- 工具调用块 `.lumir-hp-tools` 带上下 hairline（`src/harness-panel.css:924-930`）；恢复 / 历史路径把每个 `assistant`
  记录各建一条 `.lumir-hp-msg-assistant`（`src/harness-panel.ts:12608-12647`），于是同一轮回答会被切成多个
  `Agent` 区块，工具折叠行横在它们之间，读起来像轮次分隔线。
- Harness 空态的 tips 是定制的居中三行（`src/harness-panel.ts:4837-4870`，含 Quote to chat），与 content pane 的
  `workspace-tips` 编号 / 标题 / 说明 / 右侧快捷键列表不是同一形态（`src/workspace-tips.ts:26-57`）。
- content pane 的「使用小贴士」列表只有五条，没有文件树开合；`view.toggle-sidebar` 与 ⌘B 已在 `src/keys.ts:940`、
  `src/command-meta.ts:120` 就绪。

同型交互的参照是 Zed Agent Panel 的 “Make the message editor expandable”（[zed#28420](https://github.com/zed-industries/zed/pull/28420)）：
编辑器可展开到接近 Agent 面板全高，同钮再点收回。本 change 采用其「展开 / 同钮收回」形态；不引入它顺带的字号体系或 Shift-Esc 键位。

## 已裁决输入（Alex 2026-12-17；本提案不重新设计）

1. **Harness 输入框**：输入框随内容自动增高，上限约为 harness pane 高度的 40%，超出后框内滚动；另加一个展开按钮，
   展开后撑到接近 pane 全高，再点收回。现有独立一行的 `Context: <文件> · viewport lines a–b` 收成小标签，
   移进输入框底栏、与模型 / 模式选择器同排，不再单独占一行。
2. **工具调用折叠行**（如 `3 tool calls · all done`）：不再横跨 pane、不带上下分隔线、不位于 `Agent` 标签之上；
   改为放进 Agent 区块内，与 Thinking 折叠项同缩进同样式；一条回复里多段工具调用与正文按时间顺序穿插；
   分隔线只留给轮次之间。
3. **Harness 空态 tips**：改为与 content pane「使用小贴士」列表同样式（编号、标题、说明、右侧快捷键），只保留
   `Harness pane`（⇧⌘A，打开或收起）与 `Harness sessions`（⇧⌘H，选择与切换）两条；删除 `Select text → Quote to chat`。
4. **content pane「使用小贴士」列表**：新增一条「收起 / 展开文件树」，快捷键 ⌘B（命令 `view.toggle-sidebar`，
   见 `src/keys.ts:940`、`src/command-meta.ts:120`）。

## What Changes

### 1. Harness 输入框：自适应高度、展开钮、底栏上下文标签

- **内容自适应**：输入框随内容增高，常规上限 = harness pane 高度 H（`.lumir-harness` 的 clientHeight）的 **40%**，
  容差 ±1px；超过后在输入框内部纵向滚动，不增高 pane、不把底栏控件挤出可视区。
- **展开钮**：放输入框底栏（模型 / 模式选择器同一行，发送钮左侧），点击或键盘激活后输入框高度 = H 的 **80%**
  （±1px，取自 Zed 的 `vh(0.8)` 口径）；再点同钮回到常规自适应高度。按钮可 Tab 聚焦，`aria-expanded` 随状态切换，
  读屏名 / 悬停提示为「展开输入框」↔「收起输入框」。不新增全局快捷键。展开状态是运行期 UI 态，不写配置 / 会话；
  发送成功后回常规态（发送被拒、草稿仍在时保持原态）。展开 / 收起不清空或改写草稿、引用 / 图片 / 消息摘录卡片、
  光标 / 选区、撤销历史；不改变焦点、CodeMirror、IME 与发送行为；pane 高度变化时两档上限随 H 重算。
- **上下文标签**：现有 `.lumir-hp-chip` 从 `composerBox` 上方移入 `.lumir-hp-ctl` 底栏（控制行顺序：模型选择器 →
  模式选择器 → 上下文标签 → ctx 读数 → 弹性间隔 → 展开钮 → 停止钮 → 发送钮），不再占独立一行。标签沿用既有
  文案与状态（文件路径 + 视口行范围 / 无文件 / 权限保护），单行省略、`title` 保留完整路径；作为可收缩项，
  不得挤出或遮挡同排其他控件。窄宽度下先降级为只显示文件名（`title` / 读屏名仍是完整文本），受保护与无文件态任何宽度
  都可见（Alex 2026-12-17 裁决）。
- 涉及 requirement：`harness` 的「Harness composer、空态与运行提示排版」「上下文注入与可见性」「对话面板」
  「deny 路径对 agent 不可见」MODIFIED。

### 2. 工具调用折叠行归入 Agent 区块；一轮回复只有一条 Agent 消息

- 工具折叠摘要行变成 Agent 区块内的折叠项，与 `.lumir-hp-think-head` 同左起点、同行高（22px）、同字号 / 文字色 /
  gap / chevron / hover / 旋转样式，共用同一份折叠头样式来源；`.lumir-hp-tools` 去掉上下 hairline 与块级 padding，
  不再是横跨 pane 的独立区段。Agent 消息内部不出现横向分隔线；轮次之间沿用既有间距（不新增分隔线）。
- 一个用户轮次 = 一个 Agent 消息块（一个 `Agent` 角色行）。该轮多段正文、思考块与工具块按发生先后顺序穿插；
  工具先于正文到达、纯工具回复也先建这一个块。恢复 / 历史路径把同一段连续 `assistant` / `tool` 记录按记录序
  合并重建为同一块（`user` / `compact` / `notice` 为边界）；live 与恢复共用同一份块构建 / 追加逻辑。合并后仍
  只有一个角色行、一条消息底部操作行；复制源为所有正文段按序拼接（不含思考 / 工具文本），消息时刻取首个记录时间。
- 摘要的计数、单行不折叠、Web 审计不计入、展开回看、运行中 `task` 行不被隐藏等既有语义全部不变。
- 涉及 requirement：`harness` 的「工具调用呈现」MODIFIED；新增「一轮回复的单一 Agent 消息块与时间顺序」ADDED。

### 3. Harness 空态 tips 与 content pane「使用小贴士」同式

- Harness 空态改用共享的「使用小贴士」列表：可见 `h2` 标题 + 有序列表，每项 = 两位编号 + 标题 + 说明 + 右侧快捷键
  token，沿用 content pane tips 的同一份结构 / 样式 / 容器查询退让与读屏语义。
- 只保留两条，顺序固定：`01`「Harness 面板」（⇧⌘A，`harness.toggle`，说明「展开或收起。」）、`02`「Harness 会话」
  （⇧⌘H，`harness.sessions`，说明「选择并切换。」）；删除 Quote to chat 条目及它的零消费者文案。
- 涉及 requirement：`harness` 的「Harness 空态 tips 与显式新建会话焦点」MODIFIED。

### 4. content pane「使用小贴士」：新增文件树条目

- 在既有五条之后追加第 6 条：`06`「文件树」/「File tree」——「收起或展开左侧文件树。」/「Collapse or expand the file tree.」，
  右侧快捷键由 `view.toggle-sidebar` 的默认绑定派生（⌘B，不硬编码字形）。既有五条的内容、顺序、语义不动；
  首启、普通无 Tab、空 vault、双 pane 四处共享同一列表，一处改动四处生效。
- 涉及 requirement：`pane-layout`「无标签文档 pane 的空工作区」、`first-run-onboarding`「首启工作区初始构成」MODIFIED。

### 机器可判定的验收断言（摘要；完整矩阵见 design.md §7）

| 项 | 必须为真的断言（可机械判定） |
|---|---|
| composer 自适应 | H = `.lumir-harness` clientHeight。逐行加内容：高度增长；到 0.40H ±1px 后不再增长，`scrollHeight > clientHeight` 且计算 `overflow-y:auto`；删内容后回落；pane 改高后两档上限重算 |
| 展开钮 | 点击（含键盘）后 `.lumir-hp-composer` 高度 = 0.80H ±1px、`aria-expanded=true`、可读名「收起输入框」；再点 = 自适应（≤0.40H）、`aria-expanded=false`、可读名「展开输入框」；切换前后草稿与选区 / 撤销历史不变 |
| 上下文标签 | `.lumir-hp-chip` 的 `closest('.lumir-hp-ctl')` 命中，与模型 / 模式 chip 同行且中心线差 ≤1px；`.lumir-hp-composer-box` 上方不再有该 chip；1200×800 默认 1:1 下 `.lumir-hp-ctl` 无横向溢出、控件互不重叠；切文件 / 无文件 / 受保护三态文案仍对 |
| 工具折叠行 | `.lumir-hp-tool-summary` 与同消息 `.lumir-hp-think-head` 左缘差 ≤1px、同高 22px、同字号 / 颜色 / gap / chevron / 旋转与 hover；`.lumir-hp-tools` 上下边框为 0；Agent 消息内部无水平分隔线 |
| 一轮一块 / 顺序 | live 与恢复 fixture 的「正文→工具→正文→工具→正文」均落到同一个 `.lumir-hp-msg-assistant`，一个 `Agent` 角色行；`user` / `compact` 边界不合并；纯工具轮也建块；恢复后只有一个 `.lumir-hp-msg-actions`、复制源为全正文、时刻取首记录；DOM 直接内容序 = 发生序 |
| Harness 空态 tips | 恰好 2 条 `.workspace-tips-item`，01 / 02 顺序、标题 / 说明 / 由默认绑定派生的 ⇧⌘A、⇧⌘H 逐字正确；与 content pane tips 对应项的计算样式一致；Quote to chat / Select text 不在场；无按钮 / 输入框 / 大卡片 |
| content tips | 四处表面均为 6 条 `workspace-tips-item`，第 6 条标题 / 说明正确，token = `glyphForCommand('view.toggle-sidebar', true)`（⌘ B）；既有 5 条顺序不变；workspace-tips 单测 5 → 6 条、4 → 5 个命令 |
| i18n / 切断 | 新键 D1350–D1353 在 `src/copy-data.ts` 与 `文案-Copy.md` 逐字一致（copy.test.ts 通过）；D1043 / D1046 从 COPY 与源码消失；旧 CJK 字面量门禁仍绿 |

每条新增 / 修改断言都要求先做反向必红实测（改回旧 150px、去掉展开态、把 chip 放回上方、加回工具边框、恢复拆多条消息、空态加回 Quote to chat、tips 去掉第 6 条等，实测判红后恢复判绿），读数落 `.local/`。

## 待 Alex 在节点 1 一并确认的落位口径（不改变已裁决方向）

1. **量化「约」**：常规上限取 harness pane 高度的 40%，展开上限取 80%，都以 `.lumir-harness` 的 clientHeight 为基数、容差 ±1px；80% 取 Zed PR 28420 的 `vh(0.8)` 同值。
2. **展开钮位置 / 键位**：放输入框底栏最右、发送钮左侧（停止钮之前）；只做按钮，不新增全局快捷键（不引入 Zed 的 Shift-Esc）。
3. **发送后的展开态**：发送成功后自动回常规自适应高度（与 Zed 相同）；发送被拒、草稿仍在时保持原态。
4. **上下文标签**：文案不变（D332 / D373 / D333 / D1235），只改位置与呈现；顺序放在模式选择器之后、ctx 读数之前。
5. **空态标题**：Harness 空态也显示共享标题「使用小贴士」/「Tips」（D1035）。Alex 2026-12-17 节点 1 修订：原「开始使用 / Get started」改此名（这不是 tutorial，更像使用小贴士）；content pane 与 Harness 空态共用同一标题，D1035 就地改文案。
6. **文件树条目**：追加为第 6 条（末位），标题「文件树」/「File tree」，说明「收起或展开左侧文件树。」/「Collapse or expand the file tree.」。
7. **轮次分隔线**：本 change 不新增任何轮次分隔线，只移除工具块的上下 hairline；轮次间距保持既有 16px gap。

## Non-goals

- 不改任何模型 / 工具 / 权限 / wire schema / 会话留存格式；不新增配置项、不新增持久化字段。
- 不新增快捷键（包括不引入 Zed 的 Shift-Esc）；不改既有 ⌘B、⇧⌘A、⇧⌘H 的绑定与命令语义。
- 不改发送、停止、steer、CodeMirror 文本编辑 / 选区 / IME / 撤销 / 草稿恢复的既有行为；不改 transcript 的 Markdown 排版、代码块 / 表格 / 滚动条合同。
- 不改工具调用摘要的计数、状态判定、折叠条件与内容，不改审批卡、子代理 `task` 行、思考块内容或默认折叠态。
- 不改 content pane 既有五条 tips 的内容、顺序与语义；不新增文件内查找 / 设置 / vault 切换等通用提示；不新增空态卡片、营销式空态、按钮或输入框。
- 不改 pane 布局 / 栏宽 / 字号缩放语义；不顺手清理与本 change 无关的既有规格陈述。

## Impact

- 影响的 specs：`harness`、`pane-layout`、`first-run-onboarding`。
- 影响的代码 / 系统：`src/harness-panel.ts`、`src/harness-panel.css`、`src/workspace-tips.ts` / `src/workspace-tips.css`、
  `src/copy-data.ts`、`文案-Copy.md`；以及 `tests/visual/scenes/**`、`tests/unit/**`、`scripts/acceptance/scenarios/**`、
  `scripts/acceptance/COVERAGE.md`。不涉及 Rust / 配置 / 持久化 / bindings。
- 视觉：多张 Harness / 空工作区 / 首启整页基线会因 chip 位置、tips 结构、工具折叠行而变化；**先送新旧截图给 Alex
  过目，再 `--update` / `--update-all`**（人肉裁决点，见 tasks §7）。
- 关联约束：ADR 0002 性能合同（新增长度计算只在 composer 与 pane 尺寸变化时，不进编辑器 keypress-to-paint 路径）；
  无障碍（原生按钮、`aria-expanded`、共享的 `region` / `h2` / `h3` 语义）；「变更默认直接切断」——删除旧 tip DOM / CSS
  与零消费者文案，不留旧路径。
- 信息卫生：验收 / 基线 fixture 只用仓库既有合成 vault 与合成文本，不引入真实 vault 内容。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 tip `e41e0ed9`（提案 0392c8dc；实现 17d65dd3、1a26b01c、f51cb938、485bd5d1、1e93ae3b 等；合并 master `2c41b750`） |
| released | 否 | 本批不打包（未发版，本批未做版本 bump） |
| machine PASS | 是 | 分支 tip `e41e0ed9` `scripts/gate.sh visual`：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0；合并后 master `2c41b750` `scripts/gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（编排方会话输出，未落盘） |
| native PASS | 是 | 核心批 39/39 PASS + 新增场景 1305 / 1306 / 1307 3/3 PASS（提交 e41e0ed9）；`/Users/boxcounter/Code/Boxcounter/lumir/.agents/worktrees/dsh-d23f022d-be91/.local/worktrees/harness-composer-and-tips-dec17/.local/acceptance/2026-12-17/summary.md`，各场景 `status.txt` = PASS |
| archived | 是 | 归档提交 `91444699`；`--archived` PASS（8 条 MODIFIED，对比 99 段） |

归档前五要件：
1. 方案已批准：Alex 2026-12-17 节点 1 批准（节点 1 修订：tips 标题改「使用小贴士 / Tips」，提交 1c3d738b）；实现期窄宽度按 Alex 2026-12-17 裁决 A 改为降级为文件名（受保护 / 无文件态任何宽度可见，提交 1e93ae3b）。
2. 独立评审：强档子代理 reviewer 三轮，最终 verdict clean（第 3 轮绑定 974a5a75，原话「harness-composer-and-tips-dec17：clean。有一处文档措辞前后不一致，可以顺手改，不阻塞合并。」）；其后 e41e0ed9 只多 design.md 一行措辞修正（reviewer 自己提的）；评审记录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/harness-composer-and-tips-dec17/reviewer-verdict.md`（第 3 轮经 fix-inflight 分支 f94844f9 一并审）。
3. tasks：全部勾选（6.3 / 7.x / 9.x 本次按证据勾选）；无放弃项。
4. 门禁与真机：见上表；视觉基线 28 张（a2a80739）+ 5 张（974a5a75）经 Alex 2026-12-17 过目通过；反向必红读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/harness-composer-and-tips-dec17/mutations.md`（13 + 4 条变异）。
5. 规格对账：`openspec-archive-check` 门禁模式 PASS（扫过 4 份 delta，10 条 MODIFIED，对比 135 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）；`validate --all --strict` PASS（35 passed, 0 failed）。

归档后：master 合并 `2c41b750`；归档提交 `91444699`；包装器输出「Specs updated successfully.」（Totals: + 1, ~ 8, - 0, → 0）；归档后修链 0 处（扫过 6 篇 Markdown / 0 条相对链接；openspec-links PASS 787 条）；lumir skill 无变化；`--archived harness-composer-and-tips-dec17` PASS（2026-12-17，8 条 MODIFIED，对比 99 段，人工恢复 0 段，声明认领 0 段）。放行依据：机器 + 独立评审放行（本节五要件）。
