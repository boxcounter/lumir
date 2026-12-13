# Proposal: harness 面板里裸 URL 后紧跟的中文不进入链接（与编辑器同一判据）

- Change ID: `fix-panel-bare-url-cjk-dec13`
- 日期: 2026-12-13
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 前置：已归档 change `fix-bare-url-cjk-boundary-nov21`（编辑器侧同一边界）与 `fix-harness-bracket-link-dec12`（面板的方括号文本，刚改过同一个渲染函数）。本 change 只依赖它们已并入 master 的结果，不依赖任何活跃 change。

## 节点 1：提案评审

Alex 2026-12-13 裁决：确定 bug，安排处理；节点 1 视为已通过（编排方转述）。

## Why

harness 面板渲染裸 URL 时（`src/harness-panel.ts` 的 `appendLiteralUrl`）直接取 GFM `URL` 节点整段原文作锚的文本与 `href`。GFM 的路径段是 `[^\s<]*`，紧跟的中文与全角字符被吞进节点：
`见 https://example.invalid/abc中文说明` 渲染成 `<a href="…/abc中文说明">…/abc中文说明</a>`，点开的是带中文的整串。编辑器侧 2026-11-21 已用 `src/preview/links.ts` 修过同一边界，面板没有复用，是同一语义的第二份真源（REVIEW.md「同一语义两处真源」条）。

## 根因复核

- **现象复现（修复前面板，`example.invalid` 合成输入，探针在证据目录）**：`见 https://example.invalid/abc中文说明`、`…abc中文，后续 end`、粗体 / 斜体 / 删除线内、表格 cell、方括号文本 `[甲 …abc中文 乙]`、`www.example.invalid/abc中文`、`https://example.invalid/%E4%B8%AD中文`、`…/café中` 的锚文本与 `href` 全部含紧随字符。
- **机制**：与编辑器同源——lezer GFM `Autolink` 的路径段 `[^\s<]*` 吞入 CJK / 全角；没有路径段的形态（仅主机、邮箱）节点止于域名，其后的 `https://…` 是另一个独立的 `URL` 节点。面板的 `URL` 分支与 `renderBracketText` 都经 `appendLiteralUrl`，所以一处修。
- **面板里其它链接化逻辑的核对**：`createLinkEl`（唯一出锚点）恰有三个调用点——`appendLiteralUrl`（裸 URL，本缺陷）、`Autolink` 分支（角括号，定界符明确，不应收窄）、`Link` 标准链接分支（目标取 `(` 之后，不应收窄）。
  **路径候选**（`src/harness-path-link.ts` 的 `findPathCandidates`）**没有同类吞字问题**：它只扫面板已落地的**正文文本段**，不碰 `URL` 节点；`PATH_CHAR` 故意含 CJK（文件名可含中文），但可点范围只取「命中文件索引 / 目录模型」的那一段，且先从两端剥掉 CJK 与句末点号再试——中文连接两条路径时不拆，是该模块头注释已登记的已知边界，与「URL 吞字」不同类（判据是索引存在性，不是词法）。结论：不改路径候选。本 change 与它的唯一交点是：裸 URL 收窄后的**尾部**按正文落地，会像任何正文一样被路径候选扫描（见 What Changes 第 3 条）。
- **复用判断**：边界判据 `CJK_BOUNDARY` 与 `bareUrlTarget` 原是 `links.ts` 的模块私有函数，「显式（`Autolink` / `LinkReference`）不裁、其余裁」的判别写在 `literalLinkOfNode` 里。把这两步抽成导出的 `urlNodeTarget(url, raw)`（只依赖 lezer 节点的父名，不碰 `EditorState` / 视图 / 装饰；`literalLinkOfNode` 改为经它取目标，编辑器行为逐字不变），面板直接 import。`harness-panel.ts` 本就依赖 `./preview/links`（`inlineTargetOf`，上一个 change 引入），不增加新的依赖方向。

## What Changes

1. **面板裸 URL 的文本边界**（`harness` ADDED，新 requirement「harness 面板里裸 URL 的文本边界」）：输入分布 = URL 形态 × 紧随字符类别（CJK / 全角 / 非 CJK Unicode / ASCII 标点 / 百分号编码）× 所在块（段落、列表项、引用、标题、表格 cell）× 外层强调 × 方括号文本。锚（文本与 `href`）止于首个 CJK / 全角字符之前，与编辑器同一判据。
2. **收窄只作用于裸 URL**（同一 requirement 的一款）：角括号自动链接、标准链接目标与显示文本、标准图片原文、代码里的 URL 不变；非 CJK Unicode 与百分号编码留在锚里。
3. **尾部按正文落地**（同一 requirement 的一款）：节点里边界之后的字符紧接在锚后渲染为正文（原文可见、不另成锚、路径候选与正文同口径）。
4. **MODIFIED「harness 面板里的方括号文本不构成链接」**：只改两处措辞——原文「裸 URL 的文本边界……均照旧」在本 change 之后不再成立，改为指向新 requirement；「该 URL 原文」改为「该 URL」。其余正文逐字复制。
5. **实现**：`src/preview/links.ts` 导出 `urlNodeTarget`；`src/harness-panel.ts` 的 `appendLiteralUrl` 经它取目标并把尾部交给 `appendText`。不改 `src/style.css`、不改视觉场景与基线。

## Non-goals

- 不改编辑器行为：`literalLinkOfNode` 的输入输出不变（抽函数是等价重构，`literal-link.test.ts` 全绿佐证）。
- 不改字面 URL 的其它口径：面板里 `www.` / 邮箱字面量上屏为锚、`href` 白名单交后端判定，均不动。
- 不对「紧贴 CJK 之前的 ASCII 标点」另加修剪：`https://x/abc.中文` 的锚是 `…/abc.`（含尾点）。编辑器现状同样如此；该边缘形态要不要改是**两侧同时**的行为变更，需要另议，不在本 change 单边处理（见「待裁事项」）。
- 不动路径候选的规则、链接菜单与手势表、锚样式（零新 class、零新色值）、块全屏与表格矩形性。
- 不处理 `_https://…_` 这类下划线紧贴 URL 起点时 GFM 不产 `URL` 节点的现象：与 CJK 无关，修复前后一致，编辑器侧同样。

## 待裁事项（代裁，供编排方过目）

1. 紧贴 CJK 之前的 ASCII 标点（`https://x/abc.中文`、`abc,中文`、`abc)中文`）按节点原文留在锚里，与编辑器一致；GFM 自己的尾部修剪只对「URL 节点末尾」生效，节点被 CJK 延长后这些标点不在末尾。选择「与编辑器逐字一致」而不是「面板单边更聪明」，理由是单一真源；要修就两侧一起改 `urlNodeTarget`（单点）。
2. 没有路径段的形态（仅主机、邮箱）之后的「中文 + `https://…`」里，第二个 `https://…` 是语法树里独立的 `URL` 节点，照常成锚（带路径形态则整段并入同一节点、作为正文）。这是 lezer 的节点划分决定的，不是本 change 的取舍，已写进 spec scenario。

## Impact

- 影响的 specs：`harness`（ADDED「harness 面板里裸 URL 的文本边界」；MODIFIED「harness 面板里的方括号文本不构成链接」两处措辞）。
- 影响的代码：`src/preview/links.ts`（抽出并导出 `urlNodeTarget`，`literalLinkOfNode` 改经它取目标，行为不变）、`src/harness-panel.ts`（`appendLiteralUrl`）。
- 影响的测试：新增 `tests/unit/harness-bare-url-cjk.test.ts`（URL 形态 × 紧随字符 × 强调 × 块 × 方括号写法的属性测试，另含绝对判据、生成器自检、编辑器同判据对照与单一真源守卫）；新增真机场景 `scripts/acceptance/scenarios/152c-harness-bare-url-cjk-dec13.md` 与 mock fixture `harness-mock-bare-url-cjk.json`（合成内容，`example.invalid`）。
  回扫既有面板链接相关期望：`tests/unit/harness-transcript-render.test.ts`、`tests/unit/harness-bracket-link.test.ts`、场景 152 / 152b / 152t、`m460-harness-transcript-link-and-time` 等视觉 spec——它们的面板输入里没有「裸 URL 紧跟 CJK / 全角」，期望不变（见 tasks 2.3）。
- 产品可见变化：面板里裸 URL 后紧跟的中文 / 全角字符不再是链接的一部分，点开的是不含中文的 URL。
- 关联约束：ADR 0003 §3（不改写文档）；REVIEW.md「同一语义两处真源」；`docs/process/rendering-defect-contract-first.md`（合同先行：不变量写进 spec、属性测试 + 反向必红）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 `fix-panel-bare-url-cjk-dec13`；合并前） | 〔填写：代码 tip hash〕 |
| released | 否：本批不打包 | 无 |
| machine PASS | 〔填写〕 | 〔填写〕 |
| native PASS | 〔填写〕 | 〔填写〕 |
| archived | 否：待归档 | 无 |
