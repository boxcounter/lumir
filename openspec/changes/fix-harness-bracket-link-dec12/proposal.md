# Proposal: harness 面板里的方括号文本不构成链接（与编辑器同一判据）

- Change ID: `fix-harness-bracket-link-dec12`
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 前置：已归档 change `fix-bracket-bare-url-link-dec12`（编辑器侧同根缺陷；它的 Non-goals 把本缺陷登记为「跨 capability finding，由编排方另行立项」，
  见 `openspec/changes/archive/2026-12-12-fix-bracket-bare-url-link-dec12/proposal.md`）。本 change 只依赖它已并入 master 的 `inlineTargetOf`，不依赖任何活跃 change。

## Why

harness 面板的 Markdown 渲染（`src/harness-panel.ts` 的 `renderInlineNode`）对 `Link` 节点只看 `getChild("URL")`。lezer 把方括号文本里的裸 URL
也挂成 `Link` 的 `URL` 子节点，于是（`example.invalid` 合成输入，读数取自修复前的面板）：

- `[甲 https://example.invalid/x 乙]` 渲染成一个 href 为该 URL 的锚，可见文本是 `甲  乙`（`URL` 子节点被跳过，URL 自己从可见文本里丢失，方括号也被隐藏）；
  `[https://example.invalid/x]` 同形（锚文本是空串）；引用点 `[https://example.invalid/x][r]` 同形（锚文本只剩 `[r]`）。
- `[https://a.example.invalid](https://b.example.invalid)` 有两个 `URL` 子节点，`getChild` 取到标签里的 a：锚的 href 是 a，可见文本是空串。
- 不含 URL 的方括号文本 `[甲]`、`[甲][r]`、空目标 `[x]()`、wikilink 形态 `[[笔记]]` 的内层渲染成 href 为空的锚（点击无动作，内层方括号被隐藏；`[甲][r]` 的锚文本是 `甲[r]`）。
- 图片分支同根但表现不同：标准图片按转义原文展示（隐私口径，不加载图片），没有 `(target)` 的 `![S]` 同样被当成图片原文展示，S 里的 URL 不成锚。

编辑器侧已用 `src/preview/links.ts` 的 `inlineTargetOf` 修过同一根因：「是不是标准链接 / 标准图片」只认 `]` 与 `(` 两个直接子 `LinkMark` 首尾相接，
目标取 `(` 之后的 `URL`。面板与编辑器是同一语义的两个消费面，不能各持一份判据（REVIEW.md「同一语义两处真源」条）。

**判据可直接复用（核对结论）**：`inlineTargetOf(node, slice)` 是只依赖 lezer `SyntaxNode` 与一个取原文的回调的纯函数，不碰 `EditorState`、视图或装饰。
面板的解析器（`@lezer/markdown` 的 commonmark + GFM）与编辑器（`markdownLanguage` + GFM）对 `Link` / `Image` / `LinkMark` / `URL` 的节点形状同源；
`harness-panel.ts` 本就从 `./preview/*` 引入 `highlightCode`、`countExcerptImageRefs` 等，`attachments.ts` 已经依赖 `links.ts`，不引入新的依赖方向。
同一批输入上的编辑器判定与面板渲染一致由单测 `tests/unit/harness-bracket-link.test.ts` 的对照用例钉住。

living spec 的「对话面板」requirement 只规定了 `[文字](url)`、`<url>`、裸 URL 三种上屏形态，没有任何条款规定「方括号文本」
（渲染缺陷合同先行规则 `docs/process/rendering-defect-contract-first.md`：先补不变量）。

## What Changes

1. **方括号文本不构成链接**（`harness` ADDED，新 requirement「harness 面板里的方括号文本不构成链接」）：输入分布 = 任意内容 S × 后缀（无 / 引用标签 / 不相接的括号 / 未闭合 / 转义）× 外层强调链 ×
   块上下文（段落、列表项、引用、标题、表格 cell）。`]` 之后没有紧跟 `(target)` 的 `Link`（含引用点、空目标 `[x]()`、wikilink 形态的内层）MUST NOT 渲染成锚，方括号与后缀按正文原文可见；
   S 按正文渲染，里面的裸 URL / 角括号自动链接按面板既有的字面 URL 规则（一个只含 URL 的锚，文本与 href 都是 URL 原文）；路径候选与正文同口径。
2. **标准链接取 `(` 之后的目标，显示文本是方括号之间的全部内容**（同一 requirement）：`[https://a](https://b)` 的 href 是 b；标签里的 URL 按文本落地（不再从可见文本里丢失），
   锚内不再嵌套锚（标签里的裸 URL、强调内的 URL、角括号自动链接一律只落文本）。
3. **图片同一判据**（同一 requirement 的一款）：没有 `(target)` 的 `![S]` 不是图片，`!` 与方括号是正文，S 按方括号文本渲染；标准图片 `![alt](target)` 仍按转义原文展示（不加载、不产锚），行为不变。
4. **实现**：`src/harness-panel.ts` 引入 `inlineTargetOf`（单一真源），`Link` / `Image` 分支按它分流；新增三个小函数 `renderBracketText`、`renderLinkLabel`、`appendLiteralUrl`。
   不改 `src/preview/**`。

核对过、行为不变的面：`[文字](url)` 的 href 与显示文本、`<url>` 自动链接、段落与表格 cell 里的裸 URL、行内代码 / 围栏代码里的 URL、标准图片、`[文字](note.md)` 一类相对目标（面板照旧按外链形态交给后端判定）。

## Non-goals

- 不新增面板语义：面板没有 wikilink 概念，`[[笔记]]` / `[[笔记|https://…]]` 不特殊处理——括号原文可见，里面的 URL 按字面 URL 规则成锚（编辑器的「wikilink 区间内 URL 不是字面链接」是编辑器 wikilink 层的口径，不搬进面板）。
- 不改字面 URL 的口径：面板的裸 URL 边界（含 CJK 吞入、`www.` / 邮箱字面量上屏为锚）、`href` 的白名单交给后端判定，均不动。
- 不改引用式链接的定义行（`LinkReference` 仍整段不上屏）、不解析定义处的 URL。
- 不改链接锚的样式、手势表与链接菜单（零新 class、零新色值）；不改块全屏、表格矩形性、路径链接的候选规则本身。
- 不动编辑器侧代码与基线。

## Impact

- 影响的 specs：`harness`（ADDED「harness 面板里的方括号文本不构成链接」）。
- 影响的代码：`src/harness-panel.ts`（`renderInlineNode` 的 `Link` / `Autolink` / `URL` / `Image` 分支与三个小函数）。
- 影响的测试：新增 `tests/unit/harness-bracket-link.test.ts`（内容 × 后缀 × 强调 × 块的属性测试 + 标准链接 / 图片对照 + 与编辑器判据的对照）；
  新增真机验收场景 `scripts/acceptance/scenarios/152b-harness-bracket-link-dec12.md` 与 mock fixture `harness-mock-bracket-link.json`（合成内容，`example.invalid`；真机读数见 tasks 4.5）。
  回扫既有场景：`152-harness-transcript-link-and-time`、`tests/visual/scenes/m460-harness-transcript-link-and-time.spec.ts` 及其余含 `lumir-hp-link` 的视觉 spec 只用裸 URL 与 `[文字](url)`，期望不变。
- 产品可见变化：面板里的方括号文本重新显示方括号（修复前被隐藏并渲染成锚）；方括号里的 URL 是独立的链接；标签是 URL 的标准链接显示该 URL 文字、打开 `(` 之后的目标；引用点、`[x]()` 与 wikilink 形态不再产生空 href 的死锚。
  路径候选在方括号文本里与正文同口径（`[src/a.md]` 若 `src/a.md` 在文件索引里，则与正文里的 `src/a.md` 一样成为路径链接；修复前方括号里不链接化）。
- 关联约束：ADR 0010（只读面的键盘路径与手势表，锚的手势不变）；`REVIEW.md`「同一语义两处真源」。

## 节点 1：提案评审

Alex 2026-12-12 裁决：确定 bug，另立小 change 直接修；节点 1 视为已通过（编排方转述）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（未合并；分支 `fix-harness-bracket-link-dec12`） | 实现 + 属性测试 + 场景 + 文档 `63f0a356`；合并后写 merge hash |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | quick：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（代码 tip `63f0a356`，`.local/missions/fix-harness-bracket-link-dec12/gate-quick2.log`）；单测 `harness-bracket-link` 12/12，反向必红读数见 tasks 3.2；visual 档不触发（tasks 4.4） |
| native PASS | 是（修 oracle 后） | 场景 152b：修复后 `PASS 12.5s`（13/13）`.local/acceptance/2026-12-12/152b-harness-bracket-link-dec12/status.txt`；修复前面板 `FAIL`（10/13 判红）`.local/acceptance/2026-12-12-prefix-63f0a356-panel-master/152b-harness-bracket-link-dec12/status.txt`；首跑 2 条 oracle 缺陷（AX 值裁空白）已修，见 tasks 4.5 |
| archived | 否：待归档 | 无 |
