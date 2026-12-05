# Proposal: 统一列表创建意图、结构连续性与渲染终态

- Change ID: stabilize-list-editing-semantics-dec05
- 日期: 2026-12-05
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 节点 1：**通过**（2026-12-05）。Alex 在确认嵌套祖先列表可能按 CommonMark 从 tight 变为 loose 的副作用后明确表示「接受。整个 proposal 我没有异议。请你安排。」批准范围为 proposal 的四项推荐裁决及其明示代价；实现不得静默扩大范围。

## Why

2026-12-05 dogfood 报告了两个有序列表现象：文档首部与段落后输入 `1.` 的呈现不同；在首个列表项正文起点按 Enter 后，同一列表出现「原文／marker／原文」混排。

合成 fixture 的 Chromium 诊断已精确复现，证据见 `.local/probes/list-semantics-dec05/readings.json` 与 `enter-settled.png`：

1. 文档首部的 `1.` 被 lezer 解析为 `OrderedList`；`aaaa\n1.` 被解析为普通 `Paragraph`。输入 `1. ` 后，既有裸 marker 特判才在光标驻留时补出列表 widget。这不是随机渲染差异。
2. 在 `aaaa\n1. bbbbbbb\n2. ccccccc` 的首项正文起点按 Enter，当前命令产出 `aaaa\n1.\n2. bbbbbbb\n3. ccccccc`。由于新的首项为空，它不能打断前面的段落，整棵语法树变成 `Document(Paragraph)`。既有裸 marker 规则只装饰光标所在的 `2.` 行，于是形成稳定混排；立即、16ms、100ms、500ms 的读数相同，排除「等一会儿就会恢复」的缓存解释。

根因是两条局部规则的组合结果：Enter 只追求续写与重编号，没有保证编辑后列表仍然成立；裸 marker 特判只处理光标所在单行，没有块级一致性合同。现有测试分别验证源码、选区、撤销、编号和几何，没有验证这条组合不变量。

CommonMark 的规则本身是显式设计：列表可以打断段落，因为人们自然会在段落之后直接开始列表；有序列表只允许 `1` 起号打断，以减少硬折行数字被误判；空列表项不能打断段落，见 [CommonMark 0.31.2 §Lists](https://spec.commonmark.org/0.31.2/#lists)。这些是文档解析规则，不应直接替代编辑体验设计。

成熟产品提供了两种编辑侧路线：

- **Typora：结构命令优先。**官方文档把输入 `1. list item 1` 定义为「创建有序列表」，强调输入即生成结构，见 [Typora Markdown Reference](https://support.typora.io/Markdown-Reference/)。它适合所见即所得，但编辑层对文档结构的接管更强。
- **Obsidian：Markdown 源码 + Live Preview 的混合路线。**Lumir 2026-10 的归档裁决已经记录：段落后输入 `1. ` 在 Obsidian Live Preview 中进入列表编辑态、Enter 续 `2.`、空项 Enter 退出，见 `openspec/changes/archive/2026-10-15-editor-ordered-list-auto-mode-on-marker/proposal.md`。Obsidian 官方仍把列表语法作为 Markdown 笔记源码描述，见 [Obsidian Basic formatting syntax](https://help.obsidian.md/Editing+and+formatting/Basic+formatting+syntax)。

Lumir 的源码保真铁律与 Obsidian 路线更接近。本提案因此不把选择框成「严格 CommonMark 或输入意图」的二选一，而采用三层分工：**CommonMark 管持久化语义；输入意图管活动行的临时反馈；结构命令负责写出合法 CommonMark。**

## What Changes

1. **统一活动行的列表创建反馈**：段落后输入可升级为打断段落列表的 `1.` / `1)` 时，有无尾随空格都在光标驻留期间进入候选列表编辑态；既有其他带空白候选不变，文档首部和空行后的真列表仍走既有路径。候选反馈只改变装饰，不改文档；光标离开且语法树仍未接管时恢复原文。无空格候选与真空列表项使用一致的 Enter 退出、内容起点 Backspace 和水平原子导航语义，不形成「显示已接管、命令未接管」的新分叉。
2. **保证已有列表的结构连续性**：空光标在已有 `OrderedList` 内按 Enter，除明确的空项退出外，被拆分的正文与原有兄弟项 SHALL 留在合法有序列表中，原有 `Blockquote` 与外层列表归属 MUST 保持。首项正文起点的 Enter 若会让首项变空、从而使列表失去打断段落的资格，命令 SHALL 在原语法容器内补一个最短逻辑空行：无引用祖先时使用不含空白字符的物理空行；存在任一引用祖先时，空行只含维持全部祖先容器所需的外层缩进与完整引用前缀。嵌套形态可能使祖先列表按 CommonMark 从 tight 变为 loose，这是明示接受的代价；目标有序列表内部既有 item 间的松紧不变。整个动作仍是一个编辑事务、一次撤销。
3. **禁止单行裸 marker 补丁造成块级混排**：同一语法容器内、无空行分隔的相邻有序 marker 行 MUST 有统一的块级呈现，编号与分隔符不得制造混排，不同引用或外层列表容器分别划界。初版采用保守降级：无法形成真列表的多行候选块全部显示字面文本，MUST NOT 只给光标行补 widget；单行创建候选仍按第 1 条提供编辑反馈。
4. **补终态与结构判据**：测试除源码、选区、一次 undo 外，MUST 断言编辑后的语法树仍包含预期 `OrderedList` 且祖先容器不变、每个可见真列表项恰有一个 marker、候选块没有逐行混排，并覆盖输入路径与缓存历史无关的稳定终态。
5. **同步合同与独立模型**：更新 `docs/specs/lists.md`、editor-live-preview spec 增量、编辑参照模型与状态迁移矩阵，明确区分「文档结构合法」「编辑候选反馈」「渲染几何稳定」三类判据。

## Alex 裁决点

| # | 裁决点 | 推荐 | 备选与否因 |
|---|---|---|---|
| 1 | 编辑语义路线 | **推荐混合路线**：源码遵循 CommonMark，活动行承认输入意图，结构命令保证合法源码 | 纯源码路线会让创建列表的输入反馈继续受上下文影响；纯意图路线若无视源码结构，会让显示与外部 CommonMark 渲染分叉 |
| 2 | 无尾随空格的候选输入意图 | **推荐：`1.` / `1)` 在光标驻留时构成**，与文档首部同形反馈；离开后若仍非真列表则回原文。Enter、Backspace、水平导航与 IME 同步采用候选语义 | 只认 `1. ` / `1) ` 会保留本次报告的首帧差异；扩展到任意编号的无空格 marker 会承认无法直接升级为段落打断列表的形态 |
| 3 | 首项正文起点 Enter 的合法化方式 | **推荐：在原语法容器内补最短必要逻辑空行**。顶层现场应产出 `aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc`；有引用祖先时空行保留外层缩进与完整引用前缀，无引用祖先时用空物理行。接受嵌套祖先列表可能依法由 tight 变 loose | 保留当前源码会把列表降成段落；只强制刷新 widget 会让显示与源码语义脱节；忽略组合容器前缀会拆散 `Blockquote`；要求祖先永远 tight 则与新建空首项方案冲突 |
| 4 | 多行裸 marker 块的保守降级 | **推荐：整块原文**，禁止仅当前行出 widget | 整块伪装成列表会与 CommonMark 文档语义脱节；保留单行 widget 就是本次混排 |

## Non-goals

- 不 fork / 修改 lezer 或 CommonMark 解析规则，不把段落后的空列表项重新定义为合法文档列表。
- 不重写列表异步组扫描、IME settle、对照解析或通用 live preview 架构；本次证据没有把它们指认为根因。
- 不在打开、保存或空闲后台全局格式化源文件；只允许用户显式 Enter 事务写入合同规定的最少字节。
- 不改变 `para\n- ` 的 setext 标题语义，不把无空格候选扩展到 `2.` 等无法直接打断段落的有序编号，不扩展到表格、代码块或全部 Markdown 构造。
- 不用「Enter 后强制刷新一次」或新增 DOM 特判替代结构与渲染合同。
- 本提案阶段不修改生产代码、不更新视觉基线、不跑真机验收；这些在节点 1 通过后执行。

## Impact

- 影响的 specs：`editor-live-preview`；专项质量合同 `docs/specs/lists.md`。
- 影响的代码/系统：预计限 `src/enter-indent.ts` 与 `src/preview/lists.ts` 的判定和事务合成，以及对应单测、编辑模型、Chromium 场景和真机验收场景。当前证据不支持重写通用渲染管线。
- 关联约束：ADR 0002 §6 性能合同；ADR 0003 §3 源文件格式铁律；`docs/process/rendering-defect-contract-first.md`；REVIEW.md「同一语义两处真源」与假绿防线。

## 节点 2：归档记录

### 状态分列

- **implemented = 是**：实现 `77e4b1a9`；场景 oracle / 驱动修正 `85174386`；机械核验修复 `d94d2d5f`；P1/P2 通用收敛 `c1172e3a`（`splitContext` 共用判定、所有项新 item 前缀 / 分隔规范化、首项合法化层独立、`>\t` 引用前缀识别）；loose 修复 `a773be07`（`lineOffset` 只规范化实际新 item 行，完整保留上游 `\n\n` / `>\n>` / 嵌套缩进空行）。生产代码在此之后不再改动。
- **released = 否**：本批不打包。
- **machine PASS = 是**：最终 `scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0；最终完整 `scripts/gate.sh visual` → `GATE RESULT: 15/15 PASS（SKIP 0）`，exit 0；全量单测（串行）2366/2366 PASS（`unit-full-serial.log`）；`openspec validate --all --strict` 40 passed / 0 failed；`scripts/docs-check.sh` PASS（`docs-check-final.log`）。门禁日志：`.local/missions/stabilize-list-editing-semantics-dec05/gate-quick-final-a773be07.log`、`gate-visual-final-a773be07-r2.log`。
- **native PASS = 是**：最终 894 PASS 31 断言 / 0 失败；153 PASS 21 断言 / 0 失败。status：`.local/acceptance/2026-12-05-list-semantics-final-a773be07/894-list-edit-continuity-dec05/status.txt`、`.local/acceptance/2026-12-05-list-semantics-final-a773be07/153-ordered-list-auto-mode/status.txt`（同目录 `summary.md`）。
- **archived = 是**：归档提交 `b0454d9e`；`node scripts/openspec-archive-check.mjs --archived stabilize-list-editing-semantics-dec05` 输出 `PASS（1 条 MODIFIED，对比 9 段；人工恢复 0 段，声明认领 0 段）`。

### 归档前五要件

1. **方案已批准**：节点 1 通过（2026-12-05）。Alex 原话「接受。整个 proposal 我没有异议。请你安排。」；批准范围为四项推荐裁决及其明示代价，实现期未静默扩 scope。
2. **独立 reviewer 结论 clean / merge**：K3 终审 clean / merge，绑定生产 tip `a773be07dea25b362810e9f32dbb32a69984b341`，无新 P1/P2；评审文件 `.local/reviews/list-semantics-dec05/final-code-review.md`。其后仅有本记录提交（proposal / tasks / backlog），不改生产代码。
3. **tasks 完成或有放弃理由**：归档前任务 3.1–3.5 全部勾选；3.6 是归档后步骤，按任务原文保持未勾，不是放弃项；无空勾。
4. **要求的门禁与真机证据通过**：quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0、完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（含本地像素层）、native 894 / 153 2/2 PASS；证据指针见上方状态分列与 `.local/acceptance/2026-12-05-list-semantics-final-a773be07/`。
5. **规格对账无丢段（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS（`扫过 10 份 delta，8 条 MODIFIED，对比 118 段，无静默丢段`；delta = `editor-live-preview` 1 条 MODIFIED + 1 条 ADDED）；`validate --all --strict` 40 passed / 0 failed；`docs/backlog.md` 归档跟踪队列有且仅有一条本 change 条目（手工 `grep -c` = 1；3.6 归档后步骤未勾，archive-check 不把本 change 计入已完成队列）。

### 失败归类

- **894 首轮 FAIL（6/28）→ 测试 oracle / 驱动缺陷**：场景断言 / 驾驶步骤有误，不是产品 FAIL；修正 `85174386` 后 r2 与最终复跑均 PASS。
- **完整 visual 1491 端口那轮 14/15 → 环境 INVALID**：端口 / 实例冲突导致该轮无效，不计产品 FAIL；最终完整 visual 为 15/15 PASS，历史 14/15 不是当前最终状态。
- **既有 `link-suggest` 负载计时断言超预算 → 非本 change 产品缺陷**：该测试对并发负载敏感，单独复跑 15/15 PASS；不计入本 change 产品 FAIL。
- **K3 评审反例 → 产品缺陷，已全部返修**：通用新项前缀 / loose 拆分误删上游空行等反例均归为产品缺陷，已由 `c1172e3a` / `a773be07` 修复；K3 终审 clean / merge，无新 P1/P2。

### 归档后记录

- 实现合并：`65e616d8`。合并后 master quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`.local/missions/stabilize-list-editing-semantics-dec05/gate-quick-master-65e616d8.log`）；真机 894 / 153 2/2 PASS（`.local/acceptance/2026-12-05-list-semantics-master-65e616d8/`）。
- 归档包装器：`Totals: + 1, ~ 1, - 0, → 0`；归档目录 `openspec/changes/archive/2026-12-05-stabilize-list-editing-semantics-dec05/`；修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）；`openspec-links: PASS（校验 728 条相对链接，全部可达）`。
- 归档提交：`b0454d9e`。归档后审计：`openspec-archive-check: PASS（1 条 MODIFIED，对比 9 段；人工恢复 0 段，声明认领 0 段）`，证据 `.local/missions/stabilize-list-editing-semantics-dec05/archive-audit.log`。
- released 仍为否：本批不打包；push 与远端 CI 终态由批次收尾记录。
