# Proposal: 容器内的块级结构（围栏代码块 / 表格 / 块级公式）随容器平移

- Change ID: fix-container-block-geometry-dec09
- 日期: 2026-12-09
- 角色: Alex Lee（评审/裁决），AI agent（起草）

节点 1：渲染缺陷按 [rendering-defect-contract-first.md](../../../docs/process/rendering-defect-contract-first.md) 合同先行。本 change 把容器平移不变量从段落 / 列表 / lazy 行推广到块级结构（围栏代码块、表格、块级公式），关闭 living spec「已知边界」其二的排除面（mermaid 仍留边界）。缺陷由属性测试在 master 上判红（见 Why 末段）。

## Why

living spec「Markdown 渲染保真」第 3 项的「容器平移不变量」（change fix-quote-nesting-layout-dec08 落地）把「引用 / callout / 列表项是容器、内容按顶层几何整体平移」钉进段落行、列表行与 lazy 行，但「已知边界」其二把容器里块级结构的横向几何排除在判据之外。本次任务收掉其中三项（围栏代码块 / 表格 / 块级公式）。

属性测试在 master 上判红（`tests/visual/scenes/quote-list-geometry.spec.ts` 新增 B1 / B 链用例，10 条全红）：块级结构的 wrapper / widget 挂在 `.cm-content` 层、不随容器平移，块左缘落在文档内容列（顶层左缘），与容器内容左缘（容器内段落首字符 x，与 N1 同一参照）差一份「竖线 + 内距」之和。实测（chromium，light）：单层引用内块左缘 382、容器内容左缘 398（差 16px）；嵌套引用差 32px；`O > C > Q` 链差 55px；三种块级结构同形。

另发现一处关联缺陷（本 change 一并修）：块级公式 `$$...$$` 在容器里的词法扫描把 `>` 前缀也扫进 KaTeX 源码，`> x = y` 渲染成 `>x=y>` 的比较运算符（探针读数：`.cm-lp-math-block` 的 `title` 与 KaTeX 文本都含 `>`）。块左缘不变量只有在公式源码（剥掉容器前缀后）正确时才有意义。

## What Changes

- MODIFIED `editor-live-preview`「Markdown 渲染保真」第 3 项：容器平移不变量补 (j) —— 容器里的围栏代码块、表格与块级公式 SHALL 以容器内容左缘为块左缘；「已知边界」其二收窄到只剩 mermaid；新增一条 Scenario。
- 实现（`src/preview/**`，触像素语义）：块级 wrapper / widget（代码块横滚容器、表格 grid、块级公式 widget）按所在容器链的内容左缘偏移——复用 `containers.ts` 的 `containerChainAt` 与 `livePreview.ts` 的 `quoteLineDecoration` 同一份链 / 同一份「竖线 + 内距」变量（`--lp-quote-bar` / `--lp-inset-*`），MUST NOT 另写一份偏移；块级公式的词法 span 在容器内剥掉 `>` 前缀后再交 KaTeX。
- 属性测试：`tests/visual/scenes/quote-list-geometry.spec.ts` 新增 B1（7 容器 × 3 块级结构 × 三主题 × 默认 / +1 字号档）与 B 链（复用 `chains()` / `wrapChain()`，链最内层放块级结构）；`playwright.config.ts` 把本 spec 列入 `webkit-realua` 的 testMatch。

## Non-goals

- 不改容器里的 mermaid 图的横向几何（widget 渲染路径，仍登记为已知边界）。
- 不改 callout 套 callout 的底色叠合（Alex 2026-12-09 已裁「采纳你的建议。」，嵌套 callout 背景 blending 显式出 scope）。
- 不改单层顶层引用 / callout / 列表的观感与既有像素基线（块级结构在顶层不含容器、左缘本就是顶层内容左缘，逐值不变）。
- 不改 harness pane 的 HTML 引用渲染。

## Impact

- 影响的 specs：`editor-live-preview`
- 影响的代码/系统：`src/preview/**`（livePreview.ts 的块级 wrapper、math.ts 的块级公式 span、可能 theme.ts / style.css 的偏移变量）；视觉场景一份；`playwright.config.ts` 的 testMatch。
- 关联约束：ADR 0003 §3（渲染不改写文档，场景逐字节核对）；视觉基线更新是人肉裁决点（容器内块级结构若有预期基线变化，先侧拍送 Alex 再 `--update`）。

## 待裁（Alex / lead）

- **修复实现触 `src/preview/**` 像素语义**：本任务 worker 为中档；按派发口径，修复前先报 lead 定 reviewer 档位再实现（本 change 当前只含合同 + 红测试，无实现）。
- 像素基线：实现后核「容器内块级结构」是否出现在既有整页 / 元素基线里；有预期变化时先侧拍送 Alex（`.local/reviews/test-container-block-geometry-dec09/`），再 `--update`。

## 节点 2：归档记录（实现完成后填写）

占位：实现与归档后按 workflow 五要件逐项填写。
