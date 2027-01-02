# ADR（Architecture Decision Record）约定

本目录记录 Lumir 的跨切面架构决策。每份 ADR 一旦 accepted，在 revisit 条件触发前不得静默违背；变更决策的正确方式是新增一份 supersede 它的 ADR。

## 状态生命周期

`proposed`（待 Alex 评审）→ `accepted` →（可选）`superseded by ADR-NNNN` / `deprecated` / `deferred`（搁置：决策本身未被推翻，但其实现前提当前不生效；文档保留为重启时的输入）

## 与 OpenSpec 的分工（详见 ADR 0004）

- **ADR**：跨切面架构决策（为什么选 Tauri、为什么配置即数据）。低频，长期有效。
- **OpenSpec**：功能规格（living spec + change proposal），管"功能做什么"。高频，随功能演进。
- 功能变更不产生 ADR；架构转向不写成 proposal。

## 模板骨架

```markdown
# ADR NNNN: 标题

- 状态: proposed
- 日期: YYYY-MM-DD
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Context
## Decision
## Consequences
### 正面
### 代价与风险
## Revisit 条件
```

## 索引

| 编号 | 标题 | 状态 |
|---|---|---|
| [0001](0001-product-positioning-and-boundaries.md) | 定位与边界 | accepted（§1/§2 经 0006 deferred） |
| [0002](0002-technical-route.md) | 技术路线 | accepted（§6 常驻内存一项经 0019 取代） |
| [0003](0003-obsidian-compatibility-scope.md) | Obsidian 兼容范围 | accepted |
| [0004](0004-development-and-openness-strategy.md) | 开发与开放策略 | accepted（M2 经 0006 deferred） |
| [0005](0005-product-ontology-object-model.md) | 产品本体对象模型 | deferred（见 0006） |
| [0006](0006-agent-positioning-deferred.md) | AI 定位延后与当前阶段重排 | accepted（AI 定位 deferred 经 0007 revisit 转为探索中） |
| [0007](0007-ai-positioning-probe.md) | AI 定位重启——以使用探针替代定位预判 | accepted |
| [0008](0008-pane-system-split-view-and-harness.md) | 内容区 pane 化——split view 与 harness 归位的统一模型 | accepted |
| [0009](0009-selection-shape-principle.md) | 选区形状原则——选区必须有可见形状，编辑只作用于形状覆盖的内容 | accepted |
| [0010](0010-activatable-elements-principle.md) | 内容里可激活元素的交互原则——外观如实、手势同义、每个面显式声明 | accepted |
| [0011](0011-harness-sandbox-and-auto-review.md) | harness 权限重做——OS 沙箱定边界、审查模型代批、vault 内策略文件定路径 | accepted |
| [0012](0012-editing-reveal-only.md) | 编辑层只显露、不预演——屏幕上的结构与按键判定都以解析树为准 | accepted |
| [0013](0013-editing-principles-compendium.md) | 编辑区上位原则汇编——手势内布局不动、输入法与原生编辑不可信、判定单一实现、结构与保真的让步次序 | accepted |
| [0014](0014-ci-slimming.md) | 远端 CI 瘦身——只留便宜且确定的检查，visual 整库断言与 perf 判红归本地 | superseded by ADR-0017 |
| [0015](0015-cron-task-delegation.md) | cron 从「到点提醒」转为「任务委托」——任务可见、按需执行、可跨 vault 后台运行 | accepted |
| [0016](0016-script-executor-approval-dec22.md) | 无人值守脚本执行——按能力清单授权、运行期不再逐次送审 | accepted |
| [0017](0017-ci-observation.md) | 远端 CI——保留观察责任，把等待从收尾口径里分离出来（取代 0014） | accepted（性能测量触发时机由 0020 取代） |
| [0018](0018-document-operation-ownership.md) | 文档操作必须能识别其发起对象 | accepted |
| [0019](0019-resident-memory-footprint-contract.md) | 常驻内存合同改为 phys_footprint 合计 <150MB（取代 0002 §6 常驻内存一项） | accepted |
| [0020](0020-infra-health-principles.md) | 基建健康原则——关口按退回代价设，规则先进机器，每样东西都要能证明自己还在起作用 | accepted |
