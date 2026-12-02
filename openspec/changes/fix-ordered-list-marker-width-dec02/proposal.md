# Proposal: 有序列表自动重排后同步后代缩进

- Change ID: `fix-ordered-list-marker-width-dec02`
- 日期: 2026-12-02
- 角色: Alex Lee（缺陷裁决 / 任务安排），AI agent（诊断 / 起草 / 实现）

> 评审记录
> 节点 1（提案评审）：**通过**。Alex 于 2026-12-02 明确要求安排这个独立修复，并把它作为本
> change 的节点 1 批准；同时划定不改列表显示编号策略、不做保存时格式化、不把缩进统一成
> 4 空格。实现不扩这些边界。
>
> 节点 2（归档放行）：待实现完成后按 [openspec-workflow.md](../../../docs/process/openspec-workflow.md)
> 「节点 2：归档默认由独立评审 + 机器判据放行」五要件填写；本 change 不自行归档。

## Why

**已证实的缺陷**（探针 `.local/probes/list-marker-width-dec02/`）：md 模式在有序列表里按
`Enter` 续行时，上游 `@codemirror/lang-markdown` 的 `renumberList` 会把后续项的字面序号
顺延（例如 `9.` → `10.`）。marker 从 2 字符变 3 字符，该项的内容列随之从 3 变 4；但它
**只改数字、不碰后代行**。后代行仍保持 3 空格时，CommonMark 不再把它们解析为该项的子项——
解析树的嵌套深度从 2 掉到 1，子项变成同级项。`99.` → `100.`、`999.` → `1000.` 同族。

现场（`8. alpha` 行尾按 `Enter`）：

```text
8. alpha
9. bravo           →  10. bravo
   1. charlie             1. charlie      ← 3 空格，按 CommonMark 已不是 bravo 的子项
10. delta          →  11. delta
```

缺陷发生在**编辑动作**（`Enter` 的上游续行命令）里，与保存链路无关：不改文档时不会出现，
保存也不应替编辑动作打补丁。Lumir 的复合显示编号按组序计算、不读源码字面数字，所以这个
问题不会从显示编号上暴露，只能在源码缩进 / 解析树嵌套上看出来。

## What Changes

- **合同条款**：在 [docs/specs/lists.md](../../../docs/specs/lists.md) 新增 L9——`Enter`
  自动编号重排导致既有 ordered marker 内容列变化时，受影响项的后代行缩进 SHALL 同步平移
  相同列数，保持重排前后的解析嵌套深度与文本语义。
- **实现层**：在 `src/enter-indent.ts` 委派上游续行命令处捕获该次事务，在**同一事务**内把
  受影响项的后代行缩进补进 ChangeSet。不复刻上游 renumber 逻辑，不在保存链路修补，不全局
  格式化，不改未受影响项与其它列表组，不改 Lumir 复合显示编号。
- **判据**：单测矩阵覆盖 `9.`→`10.`、`99.`→`100.`、`999.`→`1000.`、多层后代、已有不同
  合法缩进、内容列未变的兄弟项、未受影响列表组、引用 / 代码块后代、空行与一次 undo；
  断言解析树嵌套深度与源文档字节，不只查显示编号。
- **验收**：新增真实 WKWebView 场景（落盘源码 + 解析形态），并在 chromium 层补一条 Enter
  键位链路场景；全量视觉门禁留主会话。

## 评审返修（K3 r1，2026-12-02）

K3 对 `ed77bac0` 判 NOT clean / DO NOT MERGE，两个 finding 均已复现并修复，不扩产品范围：

- **P1（tab 制表位）**：正向平移原先插在 tab 之前，`3 空格 + tab` 的子项会从第 4 列跳到
  第 8 列，解析深度 2→1。修复：缩进区间按 CommonMark 4 列制表位计算，正向插在既有缩进
  **之后**（tab 之后）；负向先删 tab 后的空格，不足时按目标列重写空白（仍优先用 tab）。
  单测覆盖正向 / 负向平移与「末尾有 / 无空格」两种 tab 边界，判解析深度。
- **P2（引用前缀前导空格）**：`markerTextAt` 原先要求 `>` 在行首，` > 9.` 这类 CommonMark
  合法形态识别不到。修复：共享正则允许每层 `>` 前 0–3 个空格（4 个空格仍按缩进代码，不识别）；
  本模块按引用深度逐行定位缩进区间，允许各行前导空格数不同。单测覆盖 1–3 个空格、逐行不同
  前缀与共享判定本身。

两份 finding 的回归测试都在 `tests/unit/list-marker-width.test.ts`；产品代码只动
`src/list-marker-reindent.ts` 与共享的 `src/preview/lists.ts` marker 正则，未改渲染语义的
其它分支。

## Non-goals

- **不改列表显示编号策略**：不复刻、不替换 Lumir 的复合显示编号；源码字面编号仍由上游
  `renumberList` 决定。
- **不做保存时格式化**：缺陷修复只发生在触发它的编辑事务里；保存链路逐字节写出
  `EditorState.doc`，不扫描、不重排、不修补缩进。
- **不把缩进统一成 4 空格**：不引入新的缩进单位；只按 marker 内容列的实际变化量平移。
- **不全局格式化**：只动受影响项的后代行；未受影响项、其它列表组、文档其余部分逐字节不变。
- **不改上游命令**：不 patch / fork `@codemirror/lang-markdown`；在委派层包装。
- **不处理新插入 marker 行的后代重挂**：`Enter` 在带子项的末项行尾插入的新 marker 行会把
  原子项挂到新空项下，这是上游既有行为，不在本缺陷（renumber 改变**已有**项内容列）的收窄面内。

## Impact

- 影响的 specs：`editor-live-preview`（「Enter 换行与自动缩进」整条 MODIFIED，新增一条
  有序列表自动重排口径与一个 Scenario）
- 质量合同：`docs/specs/lists.md` 新增 L9
- 影响的代码/系统：`src/enter-indent.ts`（委派层）、新增 `src/list-marker-reindent.ts`
  （纯判定 + ChangeSet 构造）、`src/preview/lists.ts`（共享 marker 正则支持 `>` 前 0–3 空格）；
  `tests/unit/list-marker-width.test.ts`、`tests/visual/scenes/list-enter-renumber.spec.ts`、
  验收场景与 fixture
- 关联约束：ADR 0003 §3（装饰不改文档——本修复只改显式编辑动作）、ADR 0004（agent 起草与
  实现）、REVIEW.md「同一语义两处真源」条（marker / 内容列复用既有判定）

## 节点 2 记录（归档前，2026-12-02）

口径见 [openspec-workflow.md](../../../docs/process/openspec-workflow.md)「节点 2」；本 change 由
worker 实现并提交，独立 reviewer 与归档由 tower 在其后执行，下表如实标注未完成项。

| 状态 | 事实与指针 |
|---|---|
| implemented | 是：本分支 `fix-ordered-list-marker-width-dec02` 的实现提交（提交信息 `fix: 有序列表 Enter 自动重排后同步后代缩进`；hash 见分支 HEAD / 交接报告）。改动：`src/list-marker-reindent.ts`（新增）、`src/enter-indent.ts`、`docs/specs/lists.md` L9、spec delta、单测 / 视觉 / 验收场景。 |
| released | 否：本批不打包。 |
| machine PASS | K3 返修后：新单测 **25/25 PASS**（`.local/probes/list-marker-width-dec02/unit-green-after-k3.log`）；反向必红 **25 tests / 20 fail / 5 pass**（`unit-reverse-red-k3.log`）；全量单测 **2257/2257 PASS**（`unit-all-after-k3.log`）；`tsc --noEmit` 退出 0（`tsc-after-k3.log`）；`validate --all --strict` **40/40**（`openspec-validate-k3.log`）；archive-check 门禁模式 **PASS**（`archive-check-k3.log`）；`docs-check` **PASS**（`docs-check-k3.log`）。相关视觉场景 **40 passed** 与原生 893 PASS 是 K3 返修**之前**的读数（`visual-list-scenes.log` / `native-893/`），返修后未由本 worker 复跑，主会话可按需重跑。 |
| native PASS | 场景 `893-list-marker-renumber-indent` **PASS**（WKWebView dev flavour，1/1，场景 10.3s，返修前一轮）；`status.txt` = `PASS`，证据 `.local/probes/list-marker-width-dec02/native-893/`（含 `steps.md` / `ax/` / `shots/` / `summary.md`），运行日志 `acceptance-893.log`。返修后未复跑原生，按主会话门禁处理。 |
| archived | 否：待独立 reviewer clean/merge 后由 tower 按五要件归档。 |

五要件逐条：

1. **方案已批准**：Alex 2026-12-02 明确要求安排本独立修复，视为节点 1 批准；实现未扩
   Non-goals（已核对：未改显示编号策略、未做保存期格式化、未把缩进统一成 4 空格）。
2. **独立 reviewer**：**未执行**（worker 交接后由 tower 指派非作者 reviewer；本记录不冒充）。
3. **tasks 完成**：除「待 reviewer / 归档」一项外全部勾选，未勾项已就地写明原因。
4. **门禁与真机证据**：见上表；证据均在主仓 `.local/probes/list-marker-width-dec02/`（git 外）。
5. **规格对账（归档前读数）**：`validate --all --strict` 40/40 PASS；`openspec-archive-check.mjs`
   门禁模式 PASS（10 份 delta / 8 条 MODIFIED / 139 段 / 无静默丢段；归档队列 0 项已完成
   change 均有唯一条目——本 change 尚有未勾项，未计入「已完成」）。未命中「必须找 Alex 的
   例外类别」中的价值 / 行为裁决；审美手感与视觉基线未动。

未合并 / 未 push / 未归档；`docs/backlog.md` 无需删除条目（本缺陷此前不在 backlog）。
