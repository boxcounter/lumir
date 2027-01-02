# Proposal: <一句话说明这个 change 做什么>

- Change ID: <kebab-case-id>
- 日期: YYYY-MM-DD
- 角色: Alex Lee（评审/裁决），AI agent（起草）

<!-- 轻流程保留下一行、删除本注释；全流程删两行。小修在 Why 写问题、合同与根因，What Changes 写改法，Impact 写验证命令与结果。 -->
Flow: light

## Why

<为什么需要这个变更：动机、背景、关联的 ADR 条目。事实性断言附信源。>

## What Changes

<改什么：新增/修改/移除哪些 capability 行为。逐条列出，每条对应 specs/ 增量中的一个 requirement。>

## Non-goals

<明确不做什么：防止实现期静默扩 scope，也给 Alex 一个拒绝面。>

## Impact

- 影响的 specs：<capability 列表>
- 影响的代码/系统：<概述，不写实现细节>
- 关联约束：<触及的 ADR 条目，如性能合同、铁律>

节点 2：`node scripts/openspec-archive-check.mjs --change <change-id>`（提交归档后换 `--archived`）；外部证据见批次报告。
