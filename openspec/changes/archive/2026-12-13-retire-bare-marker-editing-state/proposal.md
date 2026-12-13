# Proposal: 撤销裸 marker 编辑态，列表的显示与按键都按语法树判定

- Change ID: `retire-bare-marker-editing-state`
- 日期: 2026-12-13
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：2026-12-13 Alex 原话「那我对提案没有异议，通过，采纳选项 P。」（编排方转送；裁决点 1 = P）。编排方代裁：上游续行缩进启发式沿用上游、登记 lists.md 已知边界（见下文「编排方代裁」与 design §3.3）。
- 上位依据：[ADR 0012](../../../../docs/adr/0012-editing-reveal-only.md)「编辑层只显露、不预演」（Alex 2026-12-13「我批准。」）。本 change 是该 ADR 第 6 条指定的后续 change；前身是在途 change `fix-bare-marker-true-continuation-dec13`（推荐取向与 ADR 相反，已停止推进），其复现单测与属性测试骨架在本 change 沿用。

## 一句话先看懂

今天段落下面敲 `1. `，光标停在这行时 Lumir 先把它画成列表，Enter 和 Backspace 也按列表处理；按 CommonMark 这一行其实还是上一段的普通文字。改完以后，这类「看着像列表、其实是段落」的行一律按原样文字显示，Enter 和 Backspace 也和同一位置的普通文字完全一样；敲出第一个字、真正成为列表的那一刻才显示成列表。

## Why

- ADR 0012 定了上位原则：屏幕上的结构必须是语法树已经认出的结构，按键命令也看同一棵树。裸 marker 编辑态是全仓唯一违反它的地方（ADR 0012 第 4 条的读码结论），并且已经造成「同一行两套规则」的缺陷：`- a` 下写 `  2. x`，画面是普通文字，Enter 却续出 `  3. `。起草期用真 lezer + 生产函数复现：3,182 行样本里，行首有空白的列表项段落行 578 行中 482 行渲染与按键分叉（`tests/unit/bare-marker-true-continuation-dec13.test.ts`）。
- ADR 0012 把具体落地交给本 change：撤销编辑态（渲染、Enter、Backspace、水平原子步、输入法内容起点闸门），逐条定义这些行上的 Enter / Backspace，落地守门测试，清扫被取代的合同与测试（清单见 ADR 0012 第 6 条的表）。

## What Changes

1. **撤销裸 marker 编辑态**：删除文本形态判定 `bareListMarkerLine` 与它驱动的全部行为——光标驻留时补画 marker、隐藏 `1. ` 与行首缩进、多行候选块整块降级、Enter 两态分派（空项退出 / 续下一序号）、内容起点 Backspace 一次删 marker；水平原子步与输入法内容起点闸门在这些行上随之消失。真列表的全部行为不变。
2. **显示与按键共用语法树判定**：一行是不是列表项首行只问语法树；Enter / Backspace 的分派链去掉裸行一环，其余（grid 表格、上游续行、段落换行回落、上游删标记、字素删除）不变。文本级 marker 识别只保留在「树已认定的结构内部」的三处辅助（重编号缩进同步、setext 源码隔离、组合结束恢复链），design §1 逐处说明。
3. **非结构行的按键定义**（design §3）：Enter 与 Backspace 的结果等于把该行 marker 形文本换成同长普通字母后的结果（形态无关）；不补用户没敲的字节，不按 marker 形态猜「想退出列表」。逐形态的期望终态见 design §3.2 的表。
4. **转换时刻**（design §4）：普通键入在首字落下的那一拍变成列表；输入法组合期间列表装饰冻结（既有 L6 合同），在**提交候选时**变成列表。后者是按代码路径推出的结论，本 change 补 chromium 真引擎用例，并在真机 + 系统拼音上实录事务序确认。
5. **守门测试**（ADR 0012 第 7 条，design §5）：单元层覆盖列表与按键，chromium 层覆盖全部构造（列表、标题、强调、代码、围栏、表格、链接、wikilink、公式）× 每个光标位置，断言「显示不越过树、结构与光标无关、按键与显示同判」，期望值来自只读语法树的独立模型；进门禁。
6. **合同与测试清扫**：`docs/specs/lists.md` 删 B1–B4 并新写「非结构行」一节；living spec `editor-live-preview` 删两条、加两条、改六条（见 spec 增量）；replace 装饰登记表、`editor-caret.md`、代码注释同步；钉住旧行为的单测、视觉场景与真机场景 153 改写为新语义（design §6）。

## 行为变化（Alex 会注意到的）

| 场景 | 今天 | 改后 |
|---|---|---|
| 段落下敲 `1. `，光标在该行 | 显示成列表 marker | 原样显示 `1. ` |
| 接着敲首字 `苹`（拼音输入法） | 已是列表 | 提交候选时变成列表（组合期间仍是 `1. ping…` 原文） |
| 接着敲首字 `x`（英文） | 已是列表 | 敲下 `x` 的同时变成列表 |
| 真列表 `para` 下的 `1. x` 删掉 `x` | 光标在行时仍显示 marker | 变回原样 `1. `（不再是列表） |
| 段落下 `1. ` 按 Enter | 删掉 `1. `、留一个空行 | 换行，`1. ` 原样留在上一行 |
| 段落下 `1. ` 在行尾按 Backspace | 一次删掉 `1. ` | 删一个字符（先删空格） |
| 段落下敲 `2. x`（不是 1 起号）按 Enter | 续出 `3. ` | 普通换行；要列表就先空一行，或从 `1.` 起号 |
| bullet 项下敲 `  1. ` / `  2. x` | 画面是原文、按键却按列表（缺陷） | 画面与按键都按原文；敲出首字的 `  1. x` 成为嵌套有序列表 |
| 光标进出这些行 | 外观在列表与原文之间切换 | 外观不变 |
| 真列表（空行后 / 文档首部的 `1. `、已成立的嵌套列表）上的一切 | — | 不变 |

## 裁决点 1（已裁：选项 P，Alex 2026-12-13）：「像列表的段落行」上，Enter 与 Backspace 是否完全按普通文字处理

**背景**：ADR 0012 的「代价」一节写了两种撤掉裸行分派后的结果，并称其「不合格」，要求本 change 重新定义：

- bullet 项下的空项 `  1. ` 按 Enter，得到 `  1.` 加一个只有缩进的新行（marker 后那个空格被删掉）；
- `  2. x` 在 `x` 前按 Backspace，得到 `  2.x`（只删一个空格）。

起草时逐形态实测后（design §3.2 的表），本稿的结论与 ADR 那句判断不同，需要你定：

- **选项 P（推荐）：完全按普通文字处理，把上面两种结果定为期望终态。** 依据：
  - 改后这一行按原样显示，按键结果与看到的一致。Backspace 删的就是光标前那个看得见的空格，Enter 就是换一行。
  - 同一位置换成普通字母，结果逐字节同形：`  ab ` 按 Enter 同样删掉行尾空格、新行同样只有缩进；这是列表项和引用里**每一行**按 Enter 的既有行为（新行先缩进到项正文列，敲字后才有内容），不是这类行特有的。
  - 代价：段落下敲了 `1. ` 又不想要时，要按三次 Backspace 删掉，不再一次删完；习惯 Obsidian「空项 Enter 退出」的手感会落空。
- **选项 Q：保留 marker 后的分隔空格，或 Backspace 一次删整个 `1. `。** 只有两种做法：
  - 给「像 marker 的文字」单开一套按键规则。这正是 ADR 0012 第 2 条禁止的第二份判定，也就是这次缺陷的成因。
  - 或者改掉所有列表 / 引用正文行按 Enter 时删行尾空格的行为。影响面是全部列表与引用正文；行尾两个空格（Markdown 的硬换行）也会因此跨过 Enter 留下来。
  - 两种都超出本 change 应有的范围，前者还与刚批准的 ADR 冲突。
- **保持 ADR 原句、不定义**：本 change 无法给出期望终态，守门测试的「按键同判」断言也无从写起，不可行。

**推荐 P**：它是唯一不需要第二份判定的定义，与 ADR 0012「看到的样子就是按键会按的样子」一致。

**裁决**：Alex 2026-12-13「那我对提案没有异议，通过，采纳选项 P。」ADR 0012 Consequences「非结构行上的按键」一条随本 change 按 ADR 0011 的先例做 accepted 后勘误（头部「修订」行 + 正文更正 + 裁决记录追加原话），Decision 各条不变。

## 编排方代裁（已裁，2026-12-13）

- **上游续行的缩进启发式**（design §3.3）：列表项里缩进不足项正文列的这类行（如 `- a` 下的 ` 2. x`、`2. x`）按 Enter，上游命令把 `2. ` 也算作缩进，新行带项正文列缩进；同位置的普通字母得到无缩进的新行。两种新行都留在同一列表项的段落里，只差新行的行首空白。编排方代裁：沿用上游、登记为 lists.md 已知边界，F1 的属性测试对这一格只断言「新行属于同一列表项段落」，不在 Lumir 侧复写上游续行逻辑。

## Non-goals

- 不改真列表的任何行为：M399 空项退出、有序 Enter 的结构连续性（L10）、重编号后代缩进（L9）、显示编号（N1）、项内段落行行首空白（L1）。
- 不改「真列表无空格空项的活动呈现」（文档首部 `1.` 光标在行时显示原文）：它是显露，ADR 0012 第 5 条保留。
- 不改 setext 下线 `para\n- ` 的现状（不按标题渲染；源码隔离 widget 与输入法接管保留），ADR 0012 已登记将来渲染 setext 时另行处理。
- 不补字节让结构成立（如段落下敲 `1. ` 时自动插空行），不改上游续行的行尾空白处理与缩进启发式。
- 不拦截或改写 WebKit 原生 `insertOrderedList` 的既有处理（2026-10-15 change 的 What Changes 第 4 条，不是预演，保留）。
- 不改写源文件（ADR 0003 §3），不改视口增量构建（ADR 0002 §6）。

## 后续项（归档后，评审 r1 P3-2 登记）

- living spec「Enter 换行与自动缩进」里的「裸 marker 行空项 Enter 退出（M461，Obsidian 惯例）」「裸 marker 行有内容 Enter 续行（M461）」与「光标与焦点切换时的行盒稳定」里的「裸 marker 切换 widget 不推动后续行」三个场景，归档后标题与正文相反（正文已是新合同）。原因是 OpenSpec 1.12 的 MODIFIED 不许删除或改名场景（评审实测：改名即报 `omits scenario(s) the current spec still has`）。归档后另开一个小 change，用 REMOVED + ADDED 整条换名；在那之前 `docs/specs/lists.md` S3 有一句指针说明这三个是历史名。

## Impact

- 影响的 specs：`editor-live-preview`（REMOVED「裸 marker 行的 Backspace 删除」「有序空 marker 与裸 marker 行的列表编辑态（分隔空白门控）」；ADDED「Markdown 结构的显示与按键共用语法树判定」「真列表无空格空项的活动呈现」；MODIFIED「Enter 换行与自动缩进」「列表内容起点输入的跨层一致性」「光标与焦点切换时的行盒稳定」「嵌套列表悬挂缩进的内容列递推」「Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）」「列表项段落行的行首空白可见与列映射几何」）；专项合同 `docs/specs/lists.md`、`docs/specs/editor-caret.md`、`docs/specs/replace-widget-contracts.md`。
- 影响的代码：`src/preview/lists.ts`（删裸行判定与渲染分支）、`src/enter-indent.ts`（删两个裸行命令）、`src/editor.ts`（删 Backspace 键位条目与注释）、`src/keys.ts`（注释）。
- 测试与验收：新增守门测试两层；改写约 11 个单测 / 视觉 spec 与真机场景 153；回扫列表相关真机场景（design §6）。
- 被取代的既有裁决与合同：2026-10-12 dogfood 裁决（段落后敲 `1. ` 即进入列表编辑）及 ADR 0012 第 6 条表中各项。
- 关联约束：ADR 0012（上位）、ADR 0003 §3（不改写源文件）、REVIEW.md「同一语义两处真源」条与「输入法（IME）相关设计从合成事件出发」条。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `3521106f`；分支 `retire-bare-marker-editing-state`） | 起草 `1785bace`…最终代码 tip `6d7ef37a`；评审 r1-delta 绑 `9e94406a`；其后 `19c1e2f0`（tasks 6.5 读数）与 merge origin/master `2ff2ca0c`（含 ADR 0012 accepted 后勘误口径，`f15acabc`） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | 最终代码 tip `6d7ef37a`：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（visual-regression 3070 passed / 17 skipped，`.local/missions/retire-bare-marker-editing-state/gate-visual-r3.log`）；tip `bd520c9a`：quick `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0。**合并 tip `2ff2ca0c`**：quick `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`gate-quick-merge-r1.log`，EXIT=0）；整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`gate-visual-merge-r1.log`，visual-regression 3098 passed / 18 skipped，52.3m，零基线变更、未 `--update`） |
| native PASS | 是 | 回扫 10/10 PASS（`.local/missions/retire-bare-marker-editing-state/acceptance-rescan-r2.log`，含改写后的 153）；271 在最终代码（HEAD `361de5ad`，代码 `6d7ef37a`）上 `PASS 17.9s`（`acceptance-271-final-r1.log`，评审 r1 P2-1）；999r P1 PASS（`evidence-999r-ime-convert-manual-tmp-20261213-174611/`、`-175208/`）；999t 修复后 PASS（Alex 操作，`evidence-999t-ime-swallow-compare-tmp-20261213-184755/`），最终代码 `9e94406a` 上再跑 PASS（`evidence-999t-ime-swallow-compare-tmp-20261213-213601/`）。run 目录残留与说明见 `.local/acceptance/2026-12-13-retire-bare-marker-runs/README.md` |
| 独立评审 | 是：r1 needs-changes（绑 `361de5ad`，唯一 P2 = 最终代码上的真机证据）→ r1-delta clean（绑 `9e94406a`，代码与文档；P3-1…P3-5 全收口、P2-1 的 271 与 999t 两项真机已补） | `.local/reviews/retire-bare-marker-editing-state-r1.md`、`…-r1-delta.md`；`9e94406a` 之后分支只多 tasks 读数提交 `19c1e2f0` 与 merge origin/master `2ff2ca0c`（`git diff 9e94406a HEAD -- src` 的变动全部来自 master 其他 change，非本 change 文件） |
| archived | 是（归档提交 `a39eabec`；`--archived` PASS） | `--archived` PASS（6 条 MODIFIED / 124 段 / 0 丢段；2 ADDED 已并入、2 REMOVED 已移出 living，见「归档后」），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-13「那我对提案没有异议，通过，采纳选项 P。」；实现期的新增面（组合删空不越过组合起点的守卫，tasks §6）由 999r / 999t 真机暴露，作为本 change 引入的回归在同一 change 内修复，合同与 delta 同步（lists.md L6、MODIFIED「列表内容起点输入的跨层一致性」），不属新增产品语义。
2. **独立 reviewer**：r1 needs-changes（绑 `361de5ad`）→ r1-delta clean（绑 `9e94406a`），见五态表「独立评审」行。
3. **tasks**：31 项全勾，无放弃项。
4. **门禁与真机证据**：见五态表 machine / native 两行；改了 `src/preview/**`，整档像素层 visual 在合并 tip `2ff2ca0c` 上绿。
5. **规格对账（归档前读数，合并后的 master）**：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 2 份 delta，8 条 MODIFIED，对比 160 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条条目。
失败与归因（不混算）：真机回扫 r1 中止 = 环境 INVALID（让出机器）；999r 首轮两次提交窗口空格未送达 = 环境 INVALID（操作时序）；999s 自测 r1 INVALID = 测试基础设施（imeDrive 合成节点失联）、r2 FAIL = 测试 oracle 缺陷（AX 序列化）；visual r1 m264 = 测试 oracle 缺陷；999r P2 吞字 = 产品回归（本 change 暴露，6.x 修复）；visual r2 matrix 五格 = 产品回归（守卫过度约束，`4860dd63` 修复）。

### 归档后 — 2026-12-13：

- 合并提交：`3521106f`（`git merge --no-ff`，五要件指针见提交信息；分支已含 origin/master `f15acabc`，合并无冲突）。
- 归档提交：`a39eabec`（父提交为归档前记录）；归档目录 `openspec/changes/archive/2026-12-13-retire-bare-marker-editing-state/`，并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+114 / −107 行）一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账），其「后续项」（三个历史场景名换名）保留在本 change proposal「后续项」。
- 包装器输出（`node scripts/openspec-archive.mjs retire-bare-marker-editing-state`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 2 added`、`~ 6 modified`、`- 2 removed`）；`Totals: + 2, ~ 6, - 2, → 0`；`Specs updated successfully.`；`Change 'retire-bare-marker-editing-state' archived as '2026-12-13-retire-bare-marker-editing-state'.`；`openspec-links: PASS（校验 776 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 3 处（扫过 4 篇 Markdown / 3 条相对链接）`——`design.md:3`、`design.md:46`、`proposal.md:7` 各一条 `../../../docs/adr/…` → `../../../../docs/adr/…`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-13-retire-bare-marker-editing-state：6 条 MODIFIED，对比 124 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-13 22:50）。REMOVED 不进逐段对账：living spec 里 4 条 requirement 核对——被 REMOVED 的「裸 marker 行的 Backspace 删除」「有序空 marker 与裸 marker 行的列表编辑态（分隔空白门控）」已不在，新增的「Markdown 结构的显示与按键共用语法树判定」「真列表无空格空项的活动呈现」各 1 条在场。
- 归档后 `validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
