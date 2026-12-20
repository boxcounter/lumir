# Proposal: 识别 GFM 脚注，引用点与定义行之间可以互相跳转

- Change ID: add-gfm-footnotes-dec19
- 日期: 2026-12-19
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：提案评审（Alex 2026-12-19 通过）

Alex 2026-12-19 原话：「1和3按推荐。」；D2 由 Alex 提出改为「往回跳时列出引用处让用户选择」，经评估后原话「确认，请你安排」。据此：

- D1 = A：引用点保留原文加链接样式。
- D2 = 新方案：定义标签只有 1 处引用时直接跳回；2 处以上时普通点击弹出引用列表（复用链接菜单的浮层形态与键盘合同），`⌘`-点击 / `⌘⏎` 直达第一处；从某处引用跳来时列表初始焦点在出发项。
- D3 = A：定义索引取自语法树，视口外用限时后台解析补齐。

### 实现期裁决（Alex 2026-12-20）

- 三主题截图：原话「截图通过。」
- 下划线：原话「用这个方案。」——选 A：只在 eink 主题给可激活脚注（`.cm-lp-footnote`）加下划线，写法同 eink 下的 `.cm-lp-wikilink`（`text-decoration: underline`、`text-underline-offset: 3px`）；light / dark 不变；无定义引用点与无引用定义标签仍无下划线。

## 已裁决输入（Alex 2026-12-19；本提案不重新设计）

1. **做脚注支持，作为新功能立项**，不是「晚一点再做」。
2. **主动作是跳到定义处**：点击引用点 `[^label]`，光标跳到文末对应的定义行。
3. **只支持标准写法**：GitHub 的 `[^label]` 引用加 `[^label]: 定义` 写法；不纳入 Obsidian 的行内脚注 `^[...]` 等方言。
4. **实现必须可替换**：按 lezer 的 `MarkdownConfig` 扩展机制写（与上游 `Table` / `Strikethrough` 同层），解析集中在一个模块，下游只经一个适配函数读脚注；将来上游提供官方脚注扩展时，切换只换解析扩展与适配函数，不重写下游。
5. **解析器先升到 `@lezer/markdown` 1.8.3**：已单独提交合入 master（提交 `4aaa481d`），本 change 以 1.8.3 为基线。

## Why

Alex 在阅读一个 LLM 生成的 vault 时发现：脚注引用点显示成链接样式，点击却没有反应。该 vault 127 个 md 文件里有 71 个带脚注定义、共 444 处引用（2026-12-19 本机 `grep` 计数）——对这类文档，脚注是查看出处的主要途径，不是边缘语法。

现状事实（已核对）：

- `@lezer/markdown` 1.8.3 没有脚注支持：发行代码与 CHANGELOG 均无 footnote 字样。`[^label]` 因此被解析成没有 `(target)` 的 `Link` 节点（方括号文本 / 引用点），`[^label]: 正文` 被解析成链接定义行 `LinkReference`。
- 引用点的链接样式来自语法高亮层：`src/editor.ts:2701` 把 `tags.link` / `tags.url` 一律染成强调色加下划线，而规格把引用点定为「保持原文、没有打开入口」（`openspec/specs/editor-live-preview/spec.md` 的「标准 Markdown 链接的形态分类与 live preview 渲染」与「方括号文本不构成链接」）。外观与能力不一致，违反 activatable-elements 的「可激活元素的外观如实」。
- 脚注不在 CommonMark 与 GitHub 公布的 GFM 规范正文里（[Stack Overflow 说明](https://stackoverflow.com/revisions/78587837/1)）；事实标准是 GitHub 的实现，[micromark-extension-gfm-footnote](https://github.com/micromark/micromark-extension-gfm-footnote/blob/0a62fad40470f2447707020c52d38d1494199ee1/readme.md) 给出了它的完整语法：标签 `[^` + 1–999 个非空白码位 + `]`，定义是容器块（后续行缩进 4 个空格或 Tab 延续，允许空行与惰性续行），标签按规范化后相等匹配，重复定义取第一个。

## What Changes

### 1. 解析：新增 lezer 脚注扩展（实现面，无独立 requirement）

- 新模块（建议 `src/preview/footnote-syntax.ts`）导出一个 `MarkdownConfig`：定义节点 `FootnoteReference`、`FootnoteDefinition`（块级容器）及其标签子节点；接进 `src/editor.ts` 的 `markdownConfig` 与 `src/preview/attachments.ts` 的摘录解析器（与 `GFM` 同一处装配，不另起第二套解析配置）。
- 语法按 GitHub / micromark 的 BNF，不做简化版（例如不做「只认单行定义」）。
- 新节点 MUST NOT 带 `tags.link`，语法高亮层因此不再给脚注上链接样式；脚注的链接样式只由装饰层按「是否有对应目标」给出。
- 普通方括号文本、引用式链接引用点的高亮问题不在本 change（见 Non-goals）。

### 2. 渲染（`editor-live-preview` ADDED「GFM 脚注的识别与渲染」）

- 有对应定义的引用点：保留原文 `[^label]`（不隐藏方括号、不渲染成上标编号），整段带链接样式（`.cm-lp-link` 同色同下划线，零新 token），不加尾标。
- 定义行的标签 `[^label]:`：有至少一处引用时带链接样式；正文按普通段落渲染。
- 没有对应定义的引用点、没有引用的定义标签：保持原文，无链接样式，无入口（外观如实）。
- 光标 / 选区触及时显露口径与既有链接相同（实际效果是撤下链接样式）。装饰不改文档。

### 3. 激活（`keymap-commands` ADDED「链接跟随的脚注分支」、`activatable-elements` ADDED「脚注的激活与外观」）

- 引用点：普通点击、`⌘`-点击、`⌘⏎` 都跳到对应定义（同一文档内，不开新标签）：光标落在定义正文起点，定义行滚到视口内。
- 定义标签（D2）：只有 1 处匹配引用时三种手势都直接跳回；2 处以上时普通点击弹出**引用列表**（每项为行号 + 引用处前后的正文片段，选中即跳），`⌘`-点击 / `⌘⏎` 直达第一处。刚从某处引用跳到这条定义时，列表初始焦点落在出发的那一项。出发位置只存在内存，文档改动、切换标签或从别处进入即失效。
- `⌥⏎` 不消费；`⌃`-点击、拖拽、`⇧` / `⌥`-点击不激活（与手势表一致）。
- 文档内跳转不是「打开」：MUST NOT 落 `link_open` 事件、MUST NOT 写文档访问历史。
- 注册表 `tests/unit/activatable-registry.ts` 为编辑器正文与 vault 外只读文档登记两类新元素；只读文档里脚注跳转同样可用（同一文档内，不需要解析基准）。

## 待裁决点

- **D1 引用点外观**（推荐 A）：A 保留原文 `[^label]` 加链接样式；B 渲染成上标编号 `¹`（像书籍排版，但要定编号规则、光标进入时的显露与 IME 交互，范围明显变大）。
- **D2 定义标签跳回**：已裁决，见「节点 1：提案评审」。
- **D3 长文档的定义查找时机**（推荐 A，技术取舍，见 design §3）：A 定义索引取自语法树，视口外未解析的部分用既有的限时后台解析补齐（`src/preview/lists.ts` 已有同类机制），补齐前引用点暂按「无定义」显示原文；B 对全文做正则扫描建索引，没有延迟，但会把代码块里的伪定义也算进去，成为第二套判据。

## Non-goals

- Obsidian 行内脚注 `^[...]` 及其他方言。
- 上标编号、脚注列表重排、悬停 / 弹出预览定义内容。
- 写作辅助：脚注补全、自动编号、插入命令、未定义 / 未引用的诊断提示。
- 跨文档脚注、harness 面板里的脚注渲染。
- 普通方括号文本与引用式链接引用点被语法高亮染成链接色的问题（`src/editor.ts:2701`）：属另一条既有缺陷，本 change 只保证脚注节点不再受它影响；是否另立修复由 Alex 裁决。
- 文档访问历史扩展到文档内位置。

## Impact

- 影响的 specs：`editor-live-preview`、`keymap-commands`、`activatable-elements`（均为 ADDED）。
- 影响的代码 / 系统：新增解析扩展与适配函数；live preview 装饰层；`src/link-follow.ts` 的跟随分派；指针手势判据接新元素；可激活注册表登记；视觉场景与真机验收场景。不涉及 Rust、配置、持久化、bindings。
- 文案：新增引用列表的读屏名与行号格式（zh / en），从 `文案-Copy.md` 当前末位之后连续取号。
- 关联约束：ADR 0003 §3 不改写源文件（装饰与跳转都不写文档）；ADR 0002 §6 性能合同（定义索引不进按键热路径，见 design §3）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | merge commit `ed56e019`（fast-forward 到 master，已 push；评审 r4 绑定 tip `ed56e019`） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `scripts/gate.sh all` at `ed56e019`：`GATE RESULT: 25/26 PASS（SKIP 0，沿用 0）` 退出码 1，唯一 FAIL 为 perf-thresholds：resident-memory max=266.64MB > 250MB（master 既有问题，1.8.1 vs 1.8.3 构建同机 A/B 实测相等，Alex 2026-12-19 裁决不处理；归类 环境/既有，非本 change 产物）；quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0。远端 CI（`ed56e019`）全 success：perf https://github.com/boxcounter/lumir/actions/runs/50560166217 、docs-check https://github.com/boxcounter/lumir/actions/runs/50560166330 、visual https://github.com/boxcounter/lumir/actions/runs/50560166271 、rust https://github.com/boxcounter/lumir/actions/runs/50560166350 。日志副本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-gfm-footnotes-dec19-evidence/gate-all-ed56e019.log` |
| native PASS | 是 | `12f-gfm-footnotes-dec19` PASS、`12-links` PASS：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-gfm-footnotes-dec19-evidence/12f-gfm-footnotes-dec19/status.txt`、`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-gfm-footnotes-dec19-evidence/12-links/status.txt` |
| archived | 是 | 归档提交 `f6e33cfa`；`--archived` PASS（0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）；见「归档后」 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

归档前五要件：
1. 方案已批准：Alex 2026-12-19 节点 1 通过（原话见本文件顶部「节点 1」）；实现期追加裁决见「实现期裁决」（Alex 2026-12-20「截图通过。」「用这个方案。」），均已记入 proposal / tasks；无静默扩 scope。
2. 独立评审：fn-review 四轮——r1 findings / hold → r2 clean / merge → r3 clean / merge → r4 clean / merge；最终 r4 绑定 tip `ed56e019`；评审文件 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-gfm-footnotes-dec19/review-r1.md`、`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-gfm-footnotes-dec19/review-r2.md`、`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-gfm-footnotes-dec19/review-r3.md`、`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-gfm-footnotes-dec19/review-r4.md`。
3. tasks：全部勾选（7.2 以 gate 读数为证、7.4 本节点 2 记录已填）；无放弃项。
4. 门禁与真机证据：见上表 machine PASS / native PASS 与对应证据指针；反向必红读数副本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-gfm-footnotes-dec19-evidence/add-gfm-footnotes-dec19/`（单测 12 个变异全红；视觉 10 个有效变异全红，jump-history 空操作变异作废）。失败归类：12f 首跑 FAIL = 测试 oracle 缺陷；gate all 的 editor-body 普查 4 例红 = 产品缺陷（`ed56e019` 修复，消融 `census-regression-ablation.md`）；perf-thresholds 的 resident-memory 超阈 = 环境/既有（非本 change 产物）。
5. 规格对账（要件 5）：`node scripts/openspec-archive-check.mjs` 门禁模式 → `openspec-archive-check: PASS（扫过 4 份 delta，2 条 MODIFIED，对比 36 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`，退出码 0；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 35 passed, 0 failed (35 items)`，退出码 0；`docs/backlog.md` 归档跟踪队列有且仅有 1 条 `add-gfm-footnotes-dec19` 条目。
- 放行：机器 + 独立评审放行（本节要件）。

### 归档后

- 归档提交 `f6e33cfa579e436c62601eec41ebb629565e88fa`（短 `f6e33cfa`），提交内容：归档目录 `openspec/changes/archive/2026-12-20-add-gfm-footnotes-dec19/`、并入 living `openspec/specs/{activatable-elements,editor-live-preview,keymap-commands}/spec.md`（各 +1 ADDED）、移除 `docs/backlog.md` 归档跟踪条目；`src-tauri/src/harness/skills/lumir/` 无变化（无 diff）。
- 包装器输出：`Task status: ✓ Complete`；`Specs to update:` `activatable-elements: update` / `editor-live-preview: update` / `keymap-commands: update`；各 `+ 1 added`；`Totals: + 3, ~ 0, - 0, → 0`；`Specs updated successfully.`；`Change 'add-gfm-footnotes-dec19' archived as '2026-12-20-add-gfm-footnotes-dec19'.`；`openspec-archive: 已归档到 openspec/changes/archive/2026-12-20-add-gfm-footnotes-dec19/`；`openspec-links: PASS（校验 786 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 归档后修链 0 处：`openspec-archive: 归档后修链 0 处（扫过 6 篇 Markdown / 0 条相对链接）`（无逐条 from → to）。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`。
- `--archived` 读数：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-20-add-gfm-footnotes-dec19：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`，退出码 0（2026-12-20 08:44:47 CST）。