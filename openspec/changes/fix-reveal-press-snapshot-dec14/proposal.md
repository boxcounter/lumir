# Proposal: 公式与 mermaid 的显露接入按压快照闸门

- Change ID: fix-reveal-press-snapshot-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草与实现）
- 节点 1：**修复既有合同违例，依据 Alex 2026-12-14 采纳的盘点报告**（`.local/reviews/markdown-editing-overview-dec14/report.md` 第六节 C1，Alex 原话「采纳，请你安排。」）。行为合同（M259「按压期间的落点判定 MUST NOT 跨布局」，适用面是全部选区驱动的显露）早已成文，本 change 不新增行为，只让实现跟上合同、补全适用面引用与机器防线。是否需要送 Alex 过目由编排方判断。

## Why

living spec「live preview 装饰层」的 M259 段要求：从指针按下到抬起，同一屏幕坐标始终映射到同一文档位置，判据选区取按下瞬间的快照，适用面是全部选区驱动的显露。三处实现不满足：

- 块级公式（`src/preview/math.ts` 的 `mathBlockSet`）直接读 `state.selection`；
- mermaid（`src/preview/mermaid.ts` 的 `isMermaidDiagram`，同时决定显露与块钮）直接读 `state.selection`；
- 行内公式（`collectInlineMath`）读 `reveal-gate.ts` 的 `shapeRevealSelection`：只剪选区形状、不取快照。

用户可见形态：从正文拖选经过公式或 mermaid 图，鼠标还按着时构造就翻成源码，下方内容跳动，同一屏幕坐标改映射到别的文档位置。chromium 实测（修前源码跑本 change 的属性测试）三类构造都在拖动第 3–4 步判红。

合同文本本身有矛盾：Purpose 列了公式 / mermaid / 分隔线，M259 段的适用面括号枚举却只写了节点范围级、行级与 frontmatter。枚举漏项让偏离没人拦住（报告推断），`docs/backlog.md` 的 `#check` 条「math / mermaid 显露判定是否已接 pointerPressFrame」挂着没人闭环——答案是没接。

## What Changes

- 实现：三类构造改走 reveal-gate 唯一入口（行内公式 `revealSelection`，块级公式与 mermaid `touchesSource`）；删 `shapeRevealSelection`；公式与 mermaid 的 StateField 补监听 `pointerPressFrame`（抬起解冻不改选区，不监听则抬起后不补显露）。
- 机器防线（两层）：
  1. replace 责任登记表（`tests/unit/replace-widget-registry.test.ts`）新增 `pressSnapshot` 栏：选区驱动的显露 MUST 标 `reveal-gate` 且显露锚点 MUST 落在闸门入口（`revealSelection` / `touchesSource` / `rangeRevealsSource` / 转调入口 `lineTouchesSelection`，后者由单测核实自身经 `revealSelection`）；恒渲染的标 `not-applicable`。
  2. 源码扫描守卫 `tests/unit/reveal-press-snapshot-guard.test.ts`：`src/preview/**` 每一处选区读取（任意接收者的 `.selection` / `.newSelection`、下标字面量 `["selection"]`、对象解构 `{ selection }`；别名因此也被认出，计算下标不在判据内）的位置（文件 + 所属函数 + 次数）MUST 登记为「不决定显露」并写理由；新增未登记直读、僵尸登记、次数漂移判红；`reveal-gate.ts` 自身只许在 `revealSelection` 与 `beginPointerPress` 读活选区（拦住再出一个 `shapeRevealSelection` 式后门）。
- 合同：MODIFIED「live preview 装饰层」——M259 段的适用面改为引用登记表与守卫，不再手写枚举；补一个场景（拖选经过公式、mermaid、分隔线）。
- 属性测试 `tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts`：构造（行内公式 / 块级公式 / mermaid / 分隔线）× 起拖点 × 终点矩阵，逐步断言同坐标映射不变、构造保持渲染态，抬起后显露、文档不变。
- 核销 `docs/backlog.md` 的 `#check` math / mermaid 条。

## 盘点：选区驱动的显露消费者

清单由 grep 与 `code-inventory.md` 交叉得出，现由守卫测试与登记表机器维持：

| 消费者 | 判据入口 | 修前 | 修后 |
|---|---|---|---|
| 强调 / 标题 / callout 行 / 引用 `>` / 容器前缀 / 链接 / 图片 / wikilink（livePreview.ts、inline-render-state.ts、image-activation.ts） | touchesSource / rangeRevealsSource | 快照 | 不变 |
| frontmatter 块（livePreview.ts frontmatterSet） | touchesSource | 快照 | 不变 |
| 分隔线（collectSyntaxDecorations HorizontalRule） | touchesSource | 快照 | 不变（属性测试作对照） |
| 列表行 / setext 隔离（lists.ts lineTouchesSelection） | revealSelection | 快照 | 不变 |
| 隐藏尾标落点修正（hidden-tail-caret.ts） | revealSelection | 快照 | 不变 |
| 行内公式（math.ts collectInlineMath） | shapeRevealSelection | **无快照** | revealSelection |
| 块级公式（math.ts mathBlockSet） | state.selection 直读 | **无快照、无形状** | touchesSource |
| mermaid 图表态 / 块钮（mermaid.ts isMermaidDiagram） | state.selection 直读 | **无快照** | touchesSource |

不决定显露、合法直读选区的 16 处（含 3 处 StateField 重建触发 `tr.selection`、hidden-tail-caret / frontmatter 过滤器的 `tr.newSelection`）（命令目标、只读还原、抬起时外扩、行内代码药丸换底色 M295 等）逐条登记在守卫测试的 `ALLOWED`，附理由。

## 已知边界

- 点击公式 / mermaid widget 本身的入口（`enterReplacedSource`，M111）在 mousedown 上主动把光标送入块内并立即显露，随后 preventDefault；CM 的鼠标选区与按压窗口都不启动，此后没有按压期间的落点映射，不属本不变量的适用面（与修前一致）。
- 守卫的扫描面是 `src/preview/**`（显露装饰的全部居所）；`src/` 其他目录不产生显露装饰，replace 构造另由登记表全仓覆盖。

## Non-goals

- 不改显露口径本身（严格重叠 / 含端点相接各条不变）。
- 不处理盘点里其他条目（标题间距读文本正则 C2 等）。

## Impact

- specs：`editor-live-preview`（MODIFIED「live preview 装饰层」）。
- 代码：`src/preview/math.ts`、`src/preview/mermaid.ts`、`src/preview/reveal-gate.ts`、`src/preview/livePreview.ts`。
- 测试：`tests/unit/replace-widget-registry.test.ts`、`tests/unit/reveal-press-snapshot-guard.test.ts`（新）、`tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts`（新）。
- 文档：`docs/backlog.md`、`docs/specs/replace-widget-contracts.md`（如涉及）。
