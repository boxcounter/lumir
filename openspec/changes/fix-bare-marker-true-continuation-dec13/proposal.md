# Proposal: 列表项段落里的 marker 形文本，渲染与命令共用同一份裸 marker 判定

- Change ID: `fix-bare-marker-true-continuation-dec13`
- 日期: 2026-12-13
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：Alex 2026-12-13 已确认这是缺陷、安排处理，视为节点 1 通过；**语义取向（下文「裁决点」）待 Alex 裁**，本稿的 spec 增量按推荐项 A 起草，裁 A′ 或 B 时整段改写。

## 一句话先看懂

在列表项下面写一行 `  2. x`（或 `  1. ` 这种空项、` 2. x` 这种少缩进的写法），编辑器对这一行「是不是列表」的判断前后不一：画面上它是一行普通文字（`2.` 原样显示，行首空格可见），可按 Enter 时却当列表续出 `  3. `，在 `x` 前按 Backspace 时也当列表一次删掉 `2. `。本 change 让画面与按键用同一个判断。推荐的做法（A）：光标停在这一行时，画面也按列表显示（出 marker、藏掉 `2. ` 与它前面的空格），与段落后写 `2. x` 的现有表现一致；光标离开后回到现在的样子。

## Why

- **缺陷**：`docs/specs/lists.md` 的 B1 规定「候选识别、Enter 空项退出、内容起点 Backspace、水平原子步与 IME 内容起点判定 MUST 共用同一份 marker 判定，MUST NOT 只改装饰而让命令仍按普通段落处理」。现状违反它：命令层（`src/enter-indent.ts` 的 `enterBareMarkerLine` / `backspaceBareMarkerLine`）调 `bareListMarkerLine`，它只排除「语法树认作项首行」的行，因此 `- a\n  2. x` 的第二行是候选；渲染层（`src/preview/lists.ts` 的 `listLineRender`）先判「是否项内段落行」，行首有空白的项内段落行在这一步就返回（L1：空白可见、无隐藏区间），永远走不到后面的裸行分支。
- **语法事实**：`- a\n  2. x` 的第二行在 CommonMark 里是 `- a` 段落的真续行——空列表项不能打断段落（[CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) §5.2 原文「an empty list item cannot interrupt a paragraph」），有序列表只有起号为 1 时才能打断段落（同文 §5.3「we allow only lists starting with 1 to interrupt paragraphs」）；本仓 lezer 解析器实测同判（下表的语法树列）。
- **复现（2026-12-13，tip `b31fdba6`，真 lezer + 生产函数；单测 `tests/unit/bare-marker-true-continuation-dec13.test.ts`）**：分叉面比立项描述大。立项时以为「缩进 1..W−1 已被上一个 change（show-list-leading-whitespace-dec12）顺带修好、只剩缩进恰为 W 一档」；实测缩进 1 档同样分叉，分叉面是**行首空白列数 c ≥ 1 的全部项内段落行**，含引用内的同形行与空项；只有 c = 0 的 lazy 行两边一致。W 指父项内容列（`- a` 为 2，`1. a` 为 3）。

| 第二行 | 语法树 | 渲染（光标驻留） | Enter（行尾） | Backspace（`x` 前） |
|---|---|---|---|---|
| `2. x`（c = 0） | 项内段落 lazy 行 | 裸 marker 候选 | 续出 `3. ` | 删 `2. ` |
| ` 2. x`（c = 1） | 项内段落 | 原文，行首空白可见 | 续出 ` 3. ` | 删 `2. ` |
| `  2. x`（c = W） | 项内段落（真续行） | 原文，行首空白可见 | 续出 `  3. ` | 删 `2. ` |
| `   2. x`（c = W + 1） | 项内段落 | 原文，行首空白可见 | 续出 `   3. ` | 删 `2. ` |
| `  1. `（空项，c = W） | 项内段落 | 原文 | 退出成 `- a` + 空行 | 删 `1. ` |
| `>   2. x`（父行 `> - a`） | 引用内项内段落 | 隐藏 `>   `，`2.` 原文 | 续出 `>   3. ` | 删 `2. ` |

  属性测试在 578 个 c ≥ 1 的项内段落行样本里测到 482 行分叉，另 96 行属多行整块降级块（B4，降级本就只改呈现、命令照旧，不算分叉）；c = 0、列表项外与真列表首行共 2,604 行零分叉。
- **为什么现在修**：`- a` 下面敲 `  1. ` 是在 bullet 项里起一个嵌套有序列表的常见路径（`1. ` 空项不能打断段落，要等敲出正文才成为真列表）。这一路径上画面显示原文，Enter 却当列表退出、把整行连缩进一起删掉——作者看到的与按键结果对不上。

## 裁决点：这一行在光标驻留时按什么显示

三个取向都满足「渲染与命令共用一份判定」，差别在统一到哪一边、行首缩进怎么显示。

### A（推荐）：按裸 marker 候选显示，行首缩进随 marker 一起隐藏

- **做法**：判定以 `bareListMarkerLine` 为唯一真源，渲染层在编辑态先问它，再走项内段落行 / 引用续行分支。光标驻留时该行与 `para\n2. x` 的现有候选渲染完全相同：行首缩进 + `2. ` 换成 marker widget、悬挂缩进、内容起点是列表内容起点、隐藏区间是一个原子步；光标离开回到今天的样子（L1 的可见空白与列映射）。命令层一行不改。
- **理由**：B1 对裸 marker 行的定义只有两个条件——行首是合法 marker 形态、语法树没把它认作项首行，`- a\n  2. x` 的第二行两条都满足。今天列表项外的段落（`para\n2. x`）、引用里的段落（`> para\n> 2. x`）、列表项里 c = 0 的 lazy 行都已是候选，c ≥ 1 的项内段落行是唯一的例外，而这个例外不是哪条条款定的，是 `listLineRender` 分支顺序的副产物。Alex 2026-10-12 的 dogfood 裁决（敲出 `1. ` 加空格即进入列表编辑、Enter 按列表语义）也没有按「在不在列表项里」区分。CommonMark 自己的设计原则同向：一段文本放进列表项或引用这类容器后应保持同一含义（同文 §5.3 的 principle of uniformity）；`para\n2. x` 在顶层是候选，放进列表项成为 `- a\n  2. x` 后也应是候选。
- **代价**：
  - 该行在编辑态的行首缩进被隐藏、光标一步跨过，是 Alex 2026-12-12「非语法字符始终可见」原则（L1）的显式例外。辩护：编辑态下这几格缩进与 marker 一起被当作列表结构的一部分，与真嵌套项首行（L2：缩进 + marker 一起隐藏）同一口径；光标离开后照旧可见。
  - 进出编辑态时该行有一次字面文本 ↔ marker widget 的切换（`para\n2. x` 今天就是这样）。深度 ≥ 2 的父项下，编辑态 marker 的左缘可能与离开后 `2` 的 x 不完全相同（候选渲染按顶层单位算缩进，L1 按所属组的列映射算）；今天列表项外的候选同样有这一跳，本 change 不修，实现期实测差值写进证据。
  - 实现量：只动 `src/preview/lists.ts` 的 `listLineRender` 分支顺序与注释，以及 `docs/specs/lists.md`。

### A′：按裸 marker 候选显示 marker，但行首缩进保持可见

- **做法**：编辑态只把 `2. ` 换成 marker widget，行首缩进继续按 L1 可见、按列映射显示，marker 盒从 X(c) 起。
- **好处**：L1「行首空白始终可见」不出例外；进出编辑态时缩进部分不动，只有 marker 切换。
- **代价**：
  - 与既有列表行的口径不一致：真嵌套项首行（L2）、列表项外的带缩进候选（`para\n  2. x`）、引用里的候选，缩进都随 marker 一起隐藏、从可见行首一步到正文。A′ 下只有「列表项段落里的候选」缩进可见、要逐格走过。要消除这处不一致，就得把 A′ 推广到全部带缩进的候选乃至项首行，那是对 L2 的改写，超出本缺陷范围。
  - 同一行要同时承载两套行级几何：L1 的行首间隙 + `cm-lp-list-ws` 悬挂，与候选的 `cm-lp-list-line` 悬挂（`--lp-list-body`）。两者都写 `padding-inline-start` 与 `text-indent`，需要新写一条合成几何（marker 盒左缘 = X(c)，软折行左缘 = X(c) + marker 宽）并配新的像素属性测试。L5 的原子区间要改成「只含 marker 段」，`listContentStartAt` 与隐藏区间的端点口径随之分叉成两类。
  - 实现量与风险明显大于 A，需要视觉层新断言；渲染语义改动按仓库调度属强档。

### B：按项内段落行处理，命令层不再把它当裸 marker

- **做法**：`bareListMarkerLine` 排除 c ≥ 1 的项内段落行，Enter / Backspace 回落上游 Markdown 命令与原生删除。
- **代价（实测，2026-12-13）**：
  - 空项 `- a\n  1. ` 上按 Enter，上游命令写出 `- a\n  1.\n  `：吞掉 marker 后的分隔空格、留下无分隔的 `1.`，下一行是两格纯空白。带正文的 `- a\n  2. x` 在 `x` 前按 Backspace，上游不接管、原生删一个字符，得到 `- a\n  2.x`。
  - c = 0 的 lazy 行（`- a\n2. x`）怎么办两难：保留为候选，则按缩进出现一道无依据的断档（0 列是列表、1 列不是）；一起撤掉，则推翻 change stabilize-list-editing-semantics-dec05 已钉住的「外层列表项内单行 lazy 候选仍反馈」（`tests/unit/bare-marker-block.test.ts`）。
  - 列表项会成为唯一不认裸候选的容器；在 bullet 项里敲 `  1. ` 起嵌套有序列表时，空项阶段没有任何列表反馈，与段落后敲 `1. ` 的反馈不一致，偏离 Alex 2026-10-12 的裁决。

### 保持现状

不改则 B1 的「共用同一份判定」在 c ≥ 1 的项内段落行上持续不成立，上面那条「画面是原文、Enter 却删掉整行」的路径照旧。

**推荐 A**：唯一既满足 B1、又与列表项外 / 引用内 / c = 0 的候选同一口径、且只改渲染分支顺序的取向；它在 L1 上开的例外，与 L2 项首行「缩进随 marker 隐藏」同形，范围限于光标驻留的那一行。

## What Changes（按 A 起草）

1. **合同**（`docs/specs/lists.md`）：B1 补一段「列表项段落里的候选」并写明不变量（渲染与命令同判，见下）；L1 / L3 / L5 / L6 各补一句对裸候选编辑态的例外指针；「与实现的关系」写明 `listLineRender` 在编辑态先问 `bareListMarkerLine`。living spec 两条 requirement 的修订见 `specs/editor-live-preview/spec.md`（MODIFIED「有序空 marker 与裸 marker 行的列表编辑态（分隔空白门控）」与「列表项段落行的行首空白可见与列映射几何」）。
2. **不变量**（新条款原文，进 lists.md B1）：对任一行，(I1) 判据选区与该行相接时，Enter（行尾）与内容起点 Backspace 的裸行分派命中，当且仅当 `listLineRender` 在编辑态按裸候选渲染，或该行属于 B4 整块降级块；(I2) 按裸候选渲染时隐藏区间止于内容起点，内容起点是 L6 列表内容起点；(I3) 判据选区与该行不相接时 MUST NOT 按裸候选渲染，该行按原归属渲染。
3. **实现**：`listLineRender` 在 `editing` 为真时先取 `bareListMarkerLine`（未整块降级）再进项内段落行 / 引用续行分支；`ListLayout.build()` 的分支以 `render.bare` 优先。`src/enter-indent.ts` 不改。
4. **测试**：属性测试（输入分布：父行 marker 种类 × 本行 marker 种类与编号 × 空项 / 带正文 × c ∈ 0..W+1 × 紧邻 / 隔真续行 / 隔空行 / 上一行是同缩进有序 marker 文本 × 有无引用前缀，共 3,182 行）断言 I1–I3，并与只读语法树节点的独立模型逐行对拍；反向必红与真机场景见 tasks。

## Non-goals

- 不改 Enter / Backspace 的命令语义（`src/enter-indent.ts` 不动），不改 B4 整块降级的口径。
- 不改语法树已认作项首行的形态（`- a\n  1. x` 是真嵌套列表，渲染与命令本就一致）。
- 不修候选进出编辑态时 marker 左缘的横向跳动（列表项外的候选今天就有），只记录实测值。
- 不改 L2 项首行、引用 / callout 内列表续行（lists.md 已知边界 1）的渲染。
- 不改写源文件（ADR 0003 §3），不改视口增量构建（ADR 0002 §6）。

## 行为变化（按 A；Alex 会注意到的）

| 场景 | 今天 | 改后 |
|---|---|---|
| `- a` 下 `  2. x`、`  1. `、` 2. x`，光标在该行 | `2.` 原文、行首空格可见 | 显示列表 marker，`2. ` 与行首空格隐藏 |
| 同上，光标离开该行 | `2.` 原文、行首空格可见 | 不变 |
| 同上，按 Enter / 在内容起点按 Backspace | 按列表续行 / 退出 / 删 marker | 不变（画面现在与之对得上） |
| 同上，光标从行首按 → | 一格一格走过空格 | 一步跨到正文起点（与真列表项首行一致） |
| `> - a` 下 `>   2. x`，光标在该行 | `2.` 原文 | 显示列表 marker |
| `- a` 下 `  2. y` / `  3. x` 两行都是候选 | 原文 | 不变（B4 整块原文） |

## Impact

- 影响的 specs：`editor-live-preview`（两条 MODIFIED）；专项合同 `docs/specs/lists.md`。
- 影响的代码：`src/preview/lists.ts`（`listLineRender` 分支顺序、`ListLayout.build()` 分支、注释）。
- 测试：`tests/unit/bare-marker-true-continuation-dec13.test.ts`（新增）；可能触及 `tests/unit/list-leading-whitespace-dec12.test.ts`、`tests/unit/list-lazy-continuation.test.ts` 里以 `2.` 等 marker 形文本做续行的样本（实现期逐条核对）；视觉 / 真机场景新增一条、回扫列表场景。
- 关联约束：ADR 0003 §3（不改写源文件）；REVIEW.md「同一语义两处真源」条。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 待实现 |
| released | 否 | 本批不打包 |
| machine PASS | 否 | 待实现 |
| native PASS | 否 | 待实现 |
| archived | 否 | 待归档 |
