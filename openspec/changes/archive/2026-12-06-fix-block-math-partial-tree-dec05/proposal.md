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

## 节点 2：归档记录

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 修复 `c06bf2c5`；性能返修 `50697d34a8addbbe7257177583419abdd0ff5f02` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是 | quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0；`pnpm test` 2392/2392；validate 40/40。日志 `.local/missions/fix-block-math-partial-tree-dec05/gate-quick-50697d34.log` / `gate-visual-50697d34-r2.log` |
| native PASS | 是 | 990 / 991 / 02 为 3/3 PASS（19 / 6 / 8 断言、0 失败），证据 `.local/acceptance/2026-12-06-block-math-partial-tree-native-r2/` |
| archived | 是 | 归档提交 `0c34d60d`；`--archived` PASS（0 条 MODIFIED / 0 段 / 人工恢复 0 / 声明认领 0；3 条 ADDED 已并入），日志 `.local/missions/fix-block-math-partial-tree-dec05/archive-audit.log` |

### 归档前五要件

1. **方案已批准**：Alex 通过 `delegate` 授权继续落实；本 change 是真实探针确认的缺陷修复，技术合同与边界已在本提案节点 1 明示。
2. **独立 reviewer 结论 clean / merge**：K3.1 Pro 最终 clean/merge 绑 `50697d34a8addbbe7257177583419abdd0ff5f02`，无 P1/P2；报告 `.local/reviews/fix-block-math-partial-tree-dec05/k3-verdict.md`。
3. **tasks 完成或有放弃理由**：1.1–2.5 全部完成；2.6 是归档后步骤，保持未勾，不是放弃项。
4. **门禁与真机证据通过**：quick 13/13、完整 visual 15/15、native 990/991/02 全绿；unknown 门控、树推进重算与缓存性能均有红绿证据。
5. **规格对账无丢段**：delta = `editor-live-preview` 3 条 ADDED；archive-check / validate / docs-check 通过，backlog 队列仅一条本 change 条目。

### 失败归类

- **产品缺陷**：原始块公式误装饰已修复；初版引入的大文档 IME 性能回归已按 Text 身份缓存词法分析修复，未放宽预算。
- **测试 oracle / 驱动缺陷**：无遗留；反向红均为故意破坏，WebKit 无 cache 单跑未红，未伪称双引擎必红。
- **环境 INVALID / 非本 change flake**：既有 `link-suggest` 计时在负载下偶发超预算，原样复跑通过；不计本 change 产品缺陷。
- **需求或视觉迭代**：无视觉基线更新；本批不打包。

### 归档后记录

- 实现合并：`8c706dba`。合并后 master quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`gate-quick-master-8c706dba-r2.log`）；真机 990 / 991 / 02 为 3/3 PASS（19 / 6 / 8 条断言、0 失败），证据 `.local/acceptance/2026-12-06-block-math-partial-tree-master-8c706dba/`。
- 归档包装器：`Totals: + 3, ~ 0, - 0, → 0`；归档目录 `openspec/changes/archive/2026-12-06-fix-block-math-partial-tree-dec05/`；修链 0 处，`openspec-links` PASS（728 条相对链接全部可达）。
- 归档提交：`0c34d60d`。归档后审计：`PASS（0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段；3 条 ADDED 已并入）`，证据 `.local/missions/fix-block-math-partial-tree-dec05/archive-audit.log`。
- released 仍为否：本批不打包；push 与远端 CI 终态由批次收尾记录。
