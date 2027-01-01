# Tasks: add-harness-new-session-tip-jan01

## 1. 实现

- [x] 1.1 `src/workspace-tips.ts`：`HARNESS_FEATURES` 末位加「新建会话」（id `harness-new-session`，token 取 `harness.new-session` 的默认绑定派生字形）
- [x] 1.2 文案：D1640 / D1641 放在 D1600–D1601 之后（deck 与 `src/copy-data.ts`），号段分配记录登记
- [x] 1.3 `src/harness-panel.ts` 注释口径改为三条

## 2. AI 入口

- [x] 2.1 重新生成 lumir skill（`node scripts/gen-lumir-skill.mjs`）；skill 正文不描述空态 tips，`harness.new-session` 的键位行已由前置 change 写入，重新生成零差异；不新增 harness 工具

## 人工步骤

- 无：本分支不起真机实例；3.4 的真机跑批由编排方合并后统一执行，沿用已批的测试版身份。开工预检 `node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/add-harness-new-session-tip-jan01/tasks.md`（归档时补跑，2027-01-01）读数：`PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 单测 `tests/unit/workspace-tips.test.ts`：Harness 变体三条、顺序、命令与字形派生、D1640 / D1641 文案
- [x] 3.3 视觉场景断言改三条：`harness-composer-tips-dec17`、`harness-session-picker-key-dec15`、`slim-chrome-tips-modeline-dec19`、`harness-new-session-key-jan01`、`m303-harness-panel`
- [x] 3.4 真机验收场景：1370 与 1307 增「开始新的对话。」在场判据；897 / 18 / 79 / 263 / 877 / 885 注释口径改三条；`node scripts/acceptance/run.mjs --check` 通过。真机跑批由 lead 合并后统一执行
- [x] 3.5 基线：Alex 2027-01-01 16:10 预先批准；逐张核对变化只有「tips 多了一条」（harness-history-gap 另有 modeline 左段去路径，属 Alex 12:00 已批的 modeline 瘦身）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tips-newsession/baseline-check/`，逐张结论见评审 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tips-newsession/review-r1.md`「基线逐张核对」节
- [x] 3.6 新增 / 修改的断言做反向必红：变异 A（少一条）`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/tips-mutA.log` 6 + 1 条红；变异 B（改文字 / 字形）`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/tips-mutB.log` 并行段 6 条红，串行段（m303 所在）与补跑 `tips-mutB-m303.log` 因端口 4308 被占拒跑，属环境 INVALID，**m303 只有变异 A 的有效读数**；恢复后 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/tips-struct-green.log` 66 + 5 passed
- [x] 3.7 `scripts/gate.sh visual` 全绿：HEAD `8402fbeb` 上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，gate-exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/gate-visual.log`）
- [x] 3.8 节点 2 记录按五态表填写（归档时执行）
