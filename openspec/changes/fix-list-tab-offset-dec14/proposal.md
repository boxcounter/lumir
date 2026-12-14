# Proposal: 列表 TAB 缩进的写入列按 CommonMark 内容列

- Change ID: fix-list-tab-offset-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草与实现）
- 状态: 已实现（分支 fix-list-tab-offset-dec14），待节点 1 评审

## 依据

Markdown 编辑盘点（2026-12-14，Alex 原话「采纳，请你安排。」）的后续：重复判定收拢（change unify-container-predicates-dec14）的独立评审 r1 在「(6)」节复现了本缺陷，确认是既有行为、建议另立处理。按「确定 bug 直接修」口径修复，合同先行（docs/process/rendering-defect-contract-first.md）。

## Why

`src/list-indent.ts` 的 TAB 目标列（上一同级项的内容列）只数 marker 后的空格，不展开 tab，也不按 CommonMark「marker 后空白超过 4 列取 marker 后一列」封顶。结果 TAB 的产物与解析器的判定不一致：

| 源码（光标在第 2 行按 Tab） | 修订前 | 修订后 |
|---|---|---|
| `-      a` / `- b`（`-` 后 6 空格） | `       - b`（7 空格），`- b` 被解析成 `a` 内的缩进代码块 | `  - b`（2 空格），`b` 是 `a` 的子项 |
| `-\ta` / `- b` | ` - b`（1 空格），两项仍同级 | `    - b`（4 空格），`b` 是 `a` 的子项 |
| `- a` / `- b`、`1. a` / `2. b` 等常规写法 | 2 / 3 空格 | 不变 |

## What Changes

- TAB 的目标列改取 `src/preview/containers.ts` 的 `commonMarkItemContentColumn`（解析器同口径的 CommonMark 内容列）；marker 列改为按制表位展开的视觉列。
- 合同：keymap-commands「列表行缩进键与有序编号重排」MODIFIED，内容列定义改为 CommonMark 内容列并写入不变量，新增两个场景。
- 只影响 marker 后有 tab 或空白超过 4 列的项（以及 marker 前有 tab 的行）；常规写法逐字节不变（既有 55 条单测原样通过）。

## 不变量

Tab 后被缩进的项 SHALL 成为上一项的子项（解析树 ListItem 父子关系），且缩进写入不越过 CommonMark 内容列 + 3（不变成缩进代码块）；紧接着 Shift-Tab SHALL 逐字节还原。

属性测试 `tests/unit/list-tab-content-column-dec14.test.ts`：marker（- * + 1. 1) 任务框）× marker 后空白（1–7 空格、tab、空格 + tab 混合，11 种）× 嵌套深度 0–2 × 引用前缀有无，全组合穷举，定义域内 396 例。修订前 186 / 396 违反（反向必红），修订后 0。

## Impact

- 代码：`src/list-indent.ts`（`itemMarkerColumn` / `itemMarkerContentOffset`）、`src/preview/containers.ts`（注释）。
- 无配置、无数据迁移。
