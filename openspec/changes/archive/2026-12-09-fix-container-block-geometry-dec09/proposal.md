# Proposal: 容器内的块级结构（围栏代码块 / 表格 / 块级公式）随容器平移

- Change ID: fix-container-block-geometry-dec09
- 日期: 2026-12-09
- 角色: Alex Lee（评审/裁决），AI agent（起草）

节点 1：Alex 2026-12-09 采纳编排方的方案，原话「采纳你的建议。」（编排方转述）。方案原文要点：把几何测试扩到**引用与列表项里**的代码块 / 表格 / 公式，「如果测试发现没对齐，就在同一个 change 里修」；嵌套 callout 的底色叠合不在本 change。实现期的两项追加与范围裁决都由编排方在 Alex 的 /delegate 授权下作出并记录：(1) 块级公式剥容器前缀（`> x = y` 把 `>` 交给 KaTeX 的关联缺陷，与块左缘同一 change 修）；(2) 评审 r1 P2-1——只有列表项、没有引用的容器链在范围内（「引用与列表项里」的原文措辞），按实现处理而不是登记为边界。

渲染缺陷按 [rendering-defect-contract-first.md](../../../../docs/process/rendering-defect-contract-first.md) 合同先行。本 change 把容器平移不变量从段落 / 列表 / lazy 行推广到块级结构（围栏代码块、表格、块级公式），关闭 living spec「已知边界」其二的排除面（mermaid 仍留边界）。缺陷由属性测试在 master 上判红（见 Why 末段）。

## Why

living spec「Markdown 渲染保真」第 3 项的「容器平移不变量」（change fix-quote-nesting-layout-dec08 落地）把「引用 / callout / 列表项是容器、内容按顶层几何整体平移」钉进段落行、列表行与 lazy 行，但「已知边界」其二把容器里块级结构的横向几何排除在判据之外。本次任务收掉其中三项（围栏代码块 / 表格 / 块级公式）。

属性测试在 master 上判红（`tests/visual/scenes/quote-list-geometry.spec.ts` 新增 B1 / B 链用例，10 条全红）：块级结构的 wrapper / widget 挂在 `.cm-content` 层、不随容器平移，块左缘落在文档内容列（顶层左缘），与容器内容左缘（容器内段落首字符 x，与 N1 同一参照）差一份「竖线 + 内距」之和。实测（chromium，light）：单层引用内块左缘 382、容器内容左缘 398（差 16px）；嵌套引用差 32px；`O > C > Q` 链差 55px；三种块级结构同形。

另发现一处关联缺陷（本 change 一并修）：块级公式 `$$...$$` 在容器里的词法扫描把 `>` 前缀也扫进 KaTeX 源码，`> x = y` 渲染成 `>x=y>` 的比较运算符（探针读数：`.cm-lp-math-block` 的 `title` 与 KaTeX 文本都含 `>`）。块左缘不变量只有在公式源码（剥掉容器前缀后）正确时才有意义。

## What Changes

- MODIFIED `editor-live-preview`「Markdown 渲染保真」第 3 项：容器平移不变量补 (j) —— 容器里的围栏代码块、表格与块级公式 SHALL 以容器内容左缘为块左缘；「已知边界」其二收窄到只剩 mermaid；新增一条 Scenario。
- 实现（`src/preview/**`，触像素语义）：容器（引用 / callout / 列表项，含只有列表项的链）里的代码块 / 表格 / 块级公式外面包一层 BlockWrapper（`livePreview.ts` 的 `containerBlockWrappers`，`Prec.lowest` 保证包在代码块 / 表格既有 slot 之外）：`padding-left` = 最内层内容左缘，callout 底色画在包装的 `::before`（z-index -5，低于代码块底板与选区层），每层竖线画在 `::after`（z-index -1，选区层之上，选中时仍可见）；包装不建层叠上下文。块左缘 = 最内层引用的内容左缘 + 引用之内那一个列表项的项正文列（`containerChainAt` 的 `tail`）。几何与颜色和行装饰共用 `chainColumns`（同一份 `containerChainAt` 链、`--lp-quote-bar` / `--lp-inset-*` / `barColor`），列表项正文列的像素值经 `listLayoutPlugin.containerCtxStyle` 取 ListLayout 的同一份写值。块内的行加 `cm-lp-quote-inblock`，只保留文字色 / 字号档、去掉自己的竖线与内距；代码块行隐藏容器前缀（引用标记与项缩进；光标驻留时显露）。块级公式：`containers.ts` 的 `containerPrefixLength` / `containerMathSource` 逐行剥掉容器前缀再交 KaTeX；首行 `$$` 前只有前缀时 replace 从首行行首起，首行 `$$` 前有正文时 replace 起点不变、第 2 行起照样剥前缀。
- 属性测试：`tests/visual/scenes/quote-list-geometry.spec.ts` 新增 B1–B4（10 容器——7 种引用类 + 无序 / 有序 / 嵌套列表项——× 3 块级结构 × 三主题 × 默认 / +1 字号档：块左缘、块旁竖线同 x 同色、块盒不越过阅读栏且块内横滚、块内源码不带前缀）、B 链（链长 1–3、最内层 Q / C / L）、B5（块源码显露与缩进内键入）与 B6（选区跨过块时块旁竖线仍可见）；`playwright.config.ts` 把本 spec 列入 `webkit-realua` 的 testMatch；单测 `tests/unit/container-prefix.test.ts`（容器前缀剥离、公式源码）。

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

- **修复实现触 `src/preview/**` 像素语义**：已由强档 worker 实现（编排方派发），reviewer 档位由编排方定。
- 像素基线（**待 Alex 过目，未 `--update`**）：预期变化的全部基线逐张列在 `.local/reviews/fix-container-block-geometry-dec09/baseline-diff/README.md`（每张的变化原因 + 局部 / 整页前后对照）。其中 render-codeblock 的四张 `wrap-combo-*` 另带一处与本 change 无关的陈旧：评审 r1 在修复前构建上零容差比对读到 192 个像素不同、其中 179 个在 modeline——基线里没有阅读栏宽入口（`⇔ 栏宽`），修复前在默认容差内照绿；若更新会一并刷新。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 工作分支 `test-container-block-geometry-dec09`：合并 `d84592d7`（master `cc4b2aad`）；基线更新 commit `2af7c461` |
| released | 否：本批不打包 | — |
| machine PASS | 是 | quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（评审 r2 tip `401de58c`）；基线「更新。」后 visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`.local/reviews/fix-container-block-geometry-dec09/gate-visual-after-update.log`），合并 master `cc4b2aad` 后复跑 `GATE RESULT: 15/15 PASS（SKIP 0）`（`.local/missions/batch-dec08/master-visual-cc4b2aad.log`）；属性测试 chromium + webkit-realua 双项目（评审 r2 读 48 passed）。CI（master `cc4b2aad`）：CI（`cc4b2aad`）：docs-check [48292383546](https://github.com/boxcounter/lumir/actions/runs/48292383546) / perf [48292383701](https://github.com/boxcounter/lumir/actions/runs/48292383701) / visual [48292383517](https://github.com/boxcounter/lumir/actions/runs/48292383517) success；rust [48292383591](https://github.com/boxcounter/lumir/actions/runs/48292383591) 首次因 macOS arm64 runner 未分配被取消（基础设施），attempt 2 success
| native PASS | 不适用：纯渲染几何、无专属场景 | lead 在 master `cc4b2aad` 跑 native 回归集佐证无本 change 引入的回归：02 06 21 61 66 120 PASS；03 36 62 265 266 FAIL，与 pre-merge master `487a996d` 逐字相同，归 pre-existing（环境），另案调查，不归因本 change（`.local/missions/fix-container-block-geometry-dec09/native-regression.log` / `native-base-487a996d.log`） |
| archived | 是 | 归档提交 `1b4e3d99`；`--archived` PASS（1 条 MODIFIED / 29 段 / 0 丢段） |

**归档前（五要件）** — 2026-12-09：

1. **方案已批准**：节点 1 Alex 2026-12-09「采纳你的建议。」（编排方转述），范围即本 proposal 的 What Changes（把容器平移不变量推广到容器里的围栏代码块 / 表格 / 块级公式，收窄「已知边界」其二）；两项 /delegate 追加（块级公式剥容器前缀、只有列表项的链纳入范围）由编排方在 Alex 授权下记录。实现期未扩 scope 之外的面。
2. **独立 reviewer**：r1 changes-requested（P2-1 只有列表项的容器链）→ r2 clean / merge 绑 tip `401de58c`（`.local/reviews/fix-container-block-geometry-dec09/review-r2.md`）；r1 的 P2-1 与三条 P3 均在 r2 关闭，无新 finding。
3. **tasks**：全部勾选（6 门禁、7 节点 2 随本次归档勾选）。
4. **门禁与真机证据**：machine PASS 见上表（quick 13/13 + visual 15/15，基线经 Alex「更新。」裁决）；native 无专属场景，回归集佐证 5 个 FAIL 为 pre-existing、不归因本 change（详见上表 native PASS 行）。CI（master `cc4b2aad`）run ids CI（`cc4b2aad`）：docs-check [48292383546](https://github.com/boxcounter/lumir/actions/runs/48292383546) / perf [48292383701](https://github.com/boxcounter/lumir/actions/runs/48292383701) / visual [48292383517](https://github.com/boxcounter/lumir/actions/runs/48292383517) success；rust [48292383591](https://github.com/boxcounter/lumir/actions/runs/48292383591) 首次因 macOS arm64 runner 未分配被取消（基础设施），attempt 2 success
5. **规格对账（归档前读数）**：editor-live-preview 1 条 MODIFIED；`validate --all --strict` 与 `openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

**归档后** — 2026-12-09：

- 归档提交：`1b4e3d99`。
- 包装器输出：`Task status: ✓ Complete`；`~ 1 modified`；`Change 'fix-container-block-geometry-dec09' archived as '2026-12-09-fix-container-block-geometry-dec09'`。
- 修链读数：`归档后修链 1 处（扫过 3 篇 Markdown / 1 条相对链接）`——`proposal.md:9：../../../docs/process/rendering-defect-contract-first.md → ../../../../docs/process/rendering-defect-contract-first.md`；`openspec-links: PASS（校验 745 条相对链接，全部可达）`。
- `--archived`：`PASS（openspec/changes/archive/2026-12-09-fix-container-block-geometry-dec09：1 条 MODIFIED，对比 29 段；人工恢复 0 段，声明认领 0 段）`。