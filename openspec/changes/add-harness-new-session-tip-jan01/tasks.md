# Tasks: add-harness-new-session-tip-jan01

## 1. 实现

- [x] 1.1 `src/workspace-tips.ts`：`HARNESS_FEATURES` 末位加「新建会话」（id `harness-new-session`，token 取 `harness.new-session` 的默认绑定派生字形）
- [x] 1.2 文案：D1640 / D1641 放在 D1600–D1601 之后（deck 与 `src/copy-data.ts`），号段分配记录登记
- [x] 1.3 `src/harness-panel.ts` 注释口径改为三条

## 2. AI 入口

- [x] 2.1 重新生成 lumir skill（`node scripts/gen-lumir-skill.mjs`）；skill 正文不描述空态 tips，`harness.new-session` 的键位行已由前置 change 写入，重新生成零差异；不新增 harness 工具

## 人工步骤

- 无：本分支不起真机实例；3.4 的真机跑批由编排方合并后统一执行，沿用已批的测试版身份。开工预检读数见完工报告

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 单测 `tests/unit/workspace-tips.test.ts`：Harness 变体三条、顺序、命令与字形派生、D1640 / D1641 文案
- [x] 3.3 视觉场景断言改三条：`harness-composer-tips-dec17`、`harness-session-picker-key-dec15`、`slim-chrome-tips-modeline-dec19`、`harness-new-session-key-jan01`、`m303-harness-panel`
- [x] 3.4 真机验收场景：1370 与 1307 增「开始新的对话。」在场判据；897 / 18 / 79 / 263 / 877 / 885 注释口径改三条；`node scripts/acceptance/run.mjs --check` 通过。真机跑批由 lead 合并后统一执行
- [x] 3.5 基线：Alex 2027-01-01 16:10 预先批准；逐张核对变化只有「tips 多了一条」（读数见完工报告）
- [x] 3.6 新增 / 修改的断言做反向必红（读数见完工报告）
- [x] 3.7 `scripts/gate.sh visual` 全绿（`GATE RESULT` 原文见完工报告）
- [ ] 3.8 节点 2 记录按五态表填写（归档时执行）
