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

## 节点 2：归档记录（实现完成后填写）

当前状态：implemented = 是（实现提交 `77e4b1a9`；场景 oracle / 驱动修正 `85174386`；机械核验修复 `d94d2d5f`；P1/P2 通用收敛与 loose 修复见本轮提交：`splitContext` 共用判定、所有项的新 item 前缀 / 分隔通用规范化（`splitNewItemChanges`）、`lineOffset` 只规范化实际新 item 行并完整保留 loose 上游空行、首项合法化层独立、`>\t` 引用前缀识别）。released = 否（本批不打包）。machine PASS = 是（全量单测（串行）2366/2366；默认 `pnpm test` 并发下唯一 FAIL 是既有 `link-suggest` 计时断言，隔离复跑 15/15 PASS；30 个定向形态矩阵覆盖位置 × 分隔 × 容器 + loose；独立模型对拍、tab / 四空格 / 引用 tab / 非首项 / 文档首部 / 空行后 / loose list 全绿；Chromium `list-semantics-dec05` 11/11、`editor-transition-matrix` 8/8；上一轮 quick（P1/P2 返修前）`GATE RESULT: 13/13 PASS（SKIP 0）`；上一轮 visual-regression `2113 passed / 13 skipped`、combined `14/15 PASS`，唯一 FAIL 是既有 `link-suggest` 计时断言（隔离复跑 PASS）；**P1/P2 返修改变了生产行为，完整 quick / visual / native 由主会话统一重跑，尚未有结果，不写全绿**）。native PASS = 既有证据（894 r2 PASS：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-05-list-semantics-native-r2/894-list-edit-continuity-dec05/status.txt`；153 PASS：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-05-list-semantics-native/153-ordered-list-auto-mode/status.txt`），但均为 **P1/P2 返修前** 的实现；生产已变化，**返修后的 native PASS 需主会话复跑 894 / 153 后另行记录**，本记录不宣称返修后的 native PASS。archived = 否（3.5 与归档审计未完成）。
