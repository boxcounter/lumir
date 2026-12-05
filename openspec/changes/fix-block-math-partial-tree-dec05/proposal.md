# Proposal: 部分语法树下块级公式不得误装饰，并在覆盖后收敛

- Change ID: fix-block-math-partial-tree-dec05
- 日期: 2026-12-06
- 角色: Alex Lee（授权与监督），AI agent（起草与实现）

> 节点 1：**通过**（2026-12-06）。Alex 激活 `delegate` 并要求「请你更新报告，并继续推进落实」。本 change 是真实探针已确认的缺陷修复，不改变产品方向；agent 按授权自裁技术合同，并在此记录。

## Why

真实 WKWebView 探针已证明：在 1.3MB 合成文档的深层恢复位置，快照语法树尚未覆盖目标时，`isInsideCodeContext` 把缩进代码块 / HTML 块判成非代码，`mathBlockSet` 因此生成块公式。解析推进后字段只监听 doc / selection，不重算，错误装饰持续存在。三次独立冷启动 3/3 复现，证据 `.local/probes/partial-tree-dec05/`。

可见形态不是原报告猜测的围栏内块公式：当前 `findMathSpans` 的反引号跳过使围栏内 `$$` 不进入候选。围栏内 wikilink / 行内公式只观察到约 5ms 的瞬时装饰态，未截到可见帧；这些边界不冒充实测可见缺陷。

## What Changes

1. **区分未知与否**：代码上下文判定 SHALL 区分“在代码内”、“确定在代码外”和“当前语法树未覆盖、未知”。未覆盖 MUST NOT 被当作确定不在代码内；未知位置的数学 / wikilink 装饰 SHALL 暂不发布，而不是 fail-open。
2. **树推进后重算**：块级数学 StateField SHALL 在语法树推进时重算，即使文档与选区不变。覆盖后，代码 / HTML 块内的误装饰 MUST 消失，合法块公式仍可渲染；不得要求额外编辑或选择事件。
3. **复用现有机制**：沿用 CodeMirror 的 state 树比较和现有装饰路径，不新增统一 timer、全局异步状态机或第二份代码节点判定。不得修改 `findMathSpans` 的围栏词法来制造另一条修复。
4. **真实回归**：补部分树的单元 / Chromium 判据，并把探针的大文档深层恢复、篇首对照、覆盖后持续状态转为可复跑的真机验收；文档与保存载荷逐字节不变。

## Non-goals

- 不统一所有异步渲染、Mermaid / 表格 / 列表的 settle 策略，不改全局解析架构。
- 不改变合法公式的呈现、源码显露、文档字节或保存行为。
- 不把未截到可见帧的 inline / wikilink 瞬时态夸大为另一已复现缺陷；若共享判定顺带消除，按测试如实记录。
- 不修复或改变 `findMathSpans` 的围栏词法跳过；它是本报告确认的独立事实。
- 不更新视觉基线，不打包发布。

## Impact

- 影响的 specs：`editor-live-preview`，新增部分语法树下的代码上下文与块级公式收敛 requirement。
- 影响的代码/系统：`src/preview/code-context.ts`、`src/preview/math.ts`、`src/preview/livePreview.ts` 及必要的调用方；单元 / Chromium / 真机验收与现有探针驱动。
- 关联约束：ADR 0002 §6 性能合同；ADR 0003 §3 源文件铁律；REVIEW.md「读不到当成空」「同一语义两处真源」。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否：实现待完成 | 待填 commit |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 否：待门禁 | 待填 GATE RESULT 与日志 |
| native PASS | 否：待真机 | 待填场景与 `.local/acceptance/` 指针 |
| archived | 否：待归档 | 待填归档提交与 `--archived` 读数 |

归档前补五要件事实与指针；归档后补包装器输出、修链读数、归档提交和 `--archived` 审计。失败按产品缺陷 / 测试 oracle 缺陷 / 环境 INVALID / 需求或视觉迭代分列。
