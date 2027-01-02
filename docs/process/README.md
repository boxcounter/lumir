# 流程文档索引

本目录记录 Lumir 的制品流程约定，服务两类读者：

- **Alex（评审/裁决）**：每篇文档中的"评审节点"小节给出你何时介入、看什么制品、通过标准是什么。
- **AI agent（起草/实现）**：每篇文档中的"操作指令"小节是可执行步骤。

## 目录

| 文档 | 内容 |
|---|---|
| [adr-lifecycle.md](adr-lifecycle.md) | ADR 生命周期与 Alex 评审操作（状态约定本体在 [docs/adr/README.md](../adr/README.md)） |
| [openspec-workflow.md](openspec-workflow.md) | OpenSpec 提案→评审→实现→归档全流程、制品清单与模板 |
| [rendering-defect-contract-first.md](rendering-defect-contract-first.md) | 渲染/交互缺陷修复的合同先行规则：先定位或补充不变量条款 + 属性测试，禁止只做案例级补丁 |
| [real-machine-acceptance.md](real-machine-acceptance.md) | 真机验收套件设计（2026-09-16 已裁决）：行为判定下沉为 agent 可执行场景，手感/审美仍归 Alex |
| [release.md](release.md) | 版本口径（特性批 minor / 修复批 patch）、打包入口（`scripts/pack-release.sh` 的版本闸）、两条合法打包位置（主仓 checkout / mission worktree）与产物验证 / 交付惯例 |
| [subagent-routing.md](subagent-routing.md) | 子代理模型分档、执行规则、影响面升级与配额恢复 runbook |
| [harness/](harness/) | 各 harness 的专有操作附录（如 [dsh.md](harness/dsh.md)、[kimi-code.md](harness/kimi-code.md)） |
| [templates/](templates/) | OpenSpec 变更制品模板（[proposal.md](templates/proposal.md)、[tasks.md](templates/tasks.md)） |

## 分工总原则（ADR 0004 第 5 条）

- OpenSpec 管"功能做什么"（living spec + change proposal）。
- ADR 只记跨切面架构决策。
- 功能变更不产生 ADR，架构转向不写成 proposal。
- 一切 spec 制品为 repo 内纯 markdown。
