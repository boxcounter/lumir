# Tasks: separate-ci-observation-dec25

## 1. 实现

- [x] 1.1 新增 ADR 0017，0014 改为 superseded，README 索引更新
- [x] 1.2 AGENTS.md「CI 观察者」条与 openspec-workflow.md 批次收尾项改准
- [x] 1.3 tests/visual/README.md 改准与 ADR 0014 之后事实矛盾的 CI 指引
- [x] 1.4 AI 入口：豁免。无用户可见功能，仅流程文档

## 2. 验证

- [x] 2.1 openspec validate --all --strict 与 docs-check 自验
- [x] 2.2 历史与模拟回放：不需触发、应跑未跑、环境失败后成功、连续无运行器、格式失败、性能流程成功但读数超合同。原观察者停止处理历史样本后，接手方确认接收并回报。仅证明本次会话移交通道，不是跨会话持续服务。
- [ ] 2.3 节点 2：记录五态与试行结果；本次不归档
