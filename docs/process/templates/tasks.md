# Tasks: <change-id>

## 1. <任务分组名>

- [ ] 1.1 <可勾选的原子任务>
- [ ] 1.2 <……>

## 2. 验证

- [ ] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 2.2 <该 change 的验收动作：门禁、新增/更新真机验收场景（新功能必含）、以及 AI 入口（用户可见功能须更新工具或重跑 `scripts/gen-lumir-skill.mjs`，否则进豁免清单并写理由）>
- [ ] 2.3 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（标记挪到错误节点 /
      探测串放错位置 / 断开被测通道 / 改错目标值），实测判红；恢复输入后判绿。两次读数记进证据；
      无断言变化写「无新增断言」。
- [ ] 2.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见
      `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS /
      native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。

## 人工步骤

> 含真机类任务时必填（判据见 `docs/process/openspec-workflow.md`「人工步骤」节）。开工时跑
> `node scripts/acceptance/preflight-human-steps.mjs --tasks <本文件>`，按读数填写；H 项与「无」二选一，删掉不用的那行。

- [ ] H1 <要人做的一件事>。时点：<开工即申请 | Alex 在场时 | 发布前>。对应 <任务号>
- 无：<理由，例如「只改脚本与文档，不碰桌面」>
