# Tasks: add-preflight-human-steps-jan01

> 证据落主仓 `.local/missions/preflight-human-steps-jan01/`（git 外）。

## 1. 开工预检

- [x] 1.1 能力端口 `scripts/acceptance/lib/consent-port.mjs`（闭集状态、发现、「未知」兜底、读数闭集校验）与注册表 `scripts/acceptance/drivers/index.mjs`
- [x] 1.2 DSH 适配 `scripts/acceptance/drivers/dsh/consent.mjs`：身份公式、只读存储、分组判定；读不懂一律「未知」
- [x] 1.3 主干 `scripts/acceptance/preflight-human-steps.mjs`：目标收集、汇总行、退出码 0 / 3 / 2；主干无 harness 专有名词
- [x] 1.4 自测 `drivers/dsh/consent.test.mjs`、`preflight-human-steps.test.mjs`（合成存储 fixture），挂进 `check-suite.sh`

## 2. 人工步骤段与门禁

- [x] 2.1 `scripts/human-steps-check.mjs` + 自测，接入 `scripts/docs-check.sh` 第 12 条与 `docs-check.yml` 触发路径
- [x] 2.2 `docs/process/openspec-workflow.md`「人工步骤」节；`docs/process/templates/tasks.md` 空段示例
- [x] 2.3 活跃 change 按判据处理：`trim-resident-memory-jan01` 勾 5.3、补段、进归档跟踪队列；`separate-ci-observation-dec25` 无真机类任务，不改

## 3. 测试版固定身份

- [x] 3.1 `scripts/acceptance/stage-test-build.mjs` + 共用判据 `lib/test-build.mjs` + 自测（临时目录合成 .app）
- [x] 3.2 `build-bundle.mjs` 末尾写构建指纹；`lib/app.mjs` 从固定位置起 `.app` 前比对指纹，不一致拒启动
- [x] 3.3 README「单机无人值守验收」「实例 flavour」改写；AGENTS.md「专用测试版按需使用」补固定身份一句；`docs/process/harness/dsh.md`「授权预检的适配」节

## 4. AI 入口

- [x] 4.1 豁免：只改验收工具、文档门禁与流程文档，无用户可见功能，模型无需新途径

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 5.2 `bash scripts/gate.sh quick` 全绿（GATE RESULT 原文见证据目录 gate-quick.log）
- [x] 5.3 新增断言逐条反向必红（变异 ⇒ 红，恢复 ⇒ 绿），读数见证据目录 revred-*.log
- [x] 5.4 真实授权存储只读冒烟一次，输出去用户名后落证据目录
- [x] 5.5 节点 2：非作者评审 r3 clean / merge（tip fe768395），记录见 proposal「节点 2：归档记录」

## 人工步骤

- 无：只改脚本与文档，不碰桌面
