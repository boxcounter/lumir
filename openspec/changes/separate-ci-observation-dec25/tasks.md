# Tasks: separate-ci-observation-dec25

## 1. 实现

- [x] 1.1 新增 ADR 0017，0014 改为 superseded，README 索引更新
- [x] 1.2 AGENTS.md「CI 观察者」条与 openspec-workflow.md 批次收尾项改准
- [x] 1.3 tests/visual/README.md 改准与 ADR 0014 之后事实矛盾的 CI 指引
- [x] 1.4 AI 入口：豁免。无用户可见功能，仅流程文档

## 2. 验证

- [x] 2.1 openspec validate --all --strict 与 docs-check 自验
- [ ] 2.2 试行回放：不需要触发、应跑未跑、环境失败一次后成功、连续无运行器、红色断言、成功运行但阈值超标六类事件，外加中断一次观察者并验证接手（试行期执行，记录等待时长、未接手数、分类错误数）
- [ ] 2.3 节点 2：记录五态与试行结果；本次不归档
