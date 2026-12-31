# Proposal: 读文件回送与停止续问按同一轮的真实结果验收

- 日期：2026-12-27
- 节点 1 依据：本轮 Alex 对前述两处判定纠偏与离线回归委托常规技术裁定。按 `AGENTS.md`「可自决清单」的确定性缺陷条款直接立项，沿用既定合同，不代作新产品或授权决策。

## Why

`harness` 的「工具循环」「发送与停止」「vault_read 逐行行号」已要求读出内容、回送后再生成回答，停止后保留已产出部分。验收套件已规定解析工具结果，停止场景也已声明续问后再次排除迟到内容。当前两个文件检查按同一行依次出现的字符串匹配，会把别次调用或只含首个标记的片段当作完整回送。停止场景实际在点击前和停止时检查末片，续问后未查。

复现：主仓 `.local/reports/driver-boundary-20261227.L0he0k/` 的 `offline-results.log`、`two-turn-controls.log`。真实离线后端给出截断结果时，保持模拟窗口不变，原十项检查仍全绿；把迟到内容只放在新回答后，原二十二项检查也全绿。是验收漏判，不是已发生的产品错误。

## What Changes

- 在共用文件断言中为这两份固定短笔记样本核对本轮调用、参数、结果和完整正文；消除字段顺序依赖。保留已有界面、日志与时限检查的意图。
- 停止后发起的第二问必须有自己的回送。第二问到达时，先前已显示的首片仍在，未产出的内容不得迟到。
- 用真实场景的正反例和后端集成测试验证，区分请求日志和模拟客户端实际收到的输入。

## Non-goals

不修改产品、驱动、权限、受审场景清单、执行步骤或时限。不增加桌面操作，不把固定脚本的轮次要求推广到多工具对话，不冒充实机通过。

## Impact

仅验收判断及测试，无产品规格增量。改动后的两份场景需按新指纹重新实测，不沿用旧通过或后台资格。实机证据未齐前不归档。

## 节点 2：归档记录

### 归档前：2026-12-31

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | `f311bfef`、`6c88a911`、`8b4abd03`，均在 master |
| released | 否 | 本批不打包 |
| machine PASS | 是 | 2026-12-27 `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（见上方 tasks 记录）；本批另跑 `gate.sh quick` |
| native PASS | 是 | 场景文件自 `f311bfef` 后未改（`git log -- scripts/acceptance/scenarios/71-harness-tool-loop-read.md 104-harness-stop-immediacy.md`）。`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-30-final/71-harness-tool-loop-read/status.txt` = PASS，`71-harness-tool-loop-read@bg` = PASS，台账判前后台一致；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-30-final/104-harness-stop-immediacy/status.txt` = PASS（前台；后台判红因后台点不到「停止」，台账降回前台，属投递能力边界、非本 change 判据）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-bg-coexist/71-harness-tool-loop-read/status.txt` = PASS（安装版在场） |
| archived | 否：待归档 | — |

1. **方案已批准**：节点 1（见头部）。无扩 scope。
2. **独立评审**：本批非作者 reviewer（`reviewer-close`）在 tip `30f1b342` 结论 clean / merge，无 P1 / P2；其 P3 已按意见补改，补改后复核见归档后段。此前的评审：非作者技术复核对 `38f32a7d..8b4abd03` 判定 clean（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/verify-read-roundtrip-20261227.MvElN5/review.md` 第 4 行；原文声明不含合并、归档或实机结论）。
3. **tasks**：7 项全部勾选。
4. **门禁与真机证据**：见上表。
5. **规格对账（归档前读数，2026-12-31）**：零 delta（无 `specs/` 目录）。`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 4 份 delta，1 条 MODIFIED，对比 51 段，无静默丢段；归档队列 4 项已完成 change 均有唯一条目）`；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 40 passed, 0 failed (40 items)`；`bash scripts/gate.sh quick` → `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual 依赖未装，本批不改视觉）。

### 归档后：2026-12-31

- 补改后复核：非作者 reviewer（`reviewer-close`）在 tip `a3897ab5` 确认 clean / merge，四份可归档。
- 归档提交 `47d69d38`（零 delta，living spec 无改动）。
- `node scripts/openspec-archive.mjs verify-read-roundtrip-dec27` 退出码 0：`Task status: ✓ Complete`；`Change 'verify-read-roundtrip-dec27' archived as '2026-12-31-verify-read-roundtrip-dec27'.`。
- 修链与门禁：`归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- `node scripts/openspec-archive-check.mjs --archived verify-read-roundtrip-dec27` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-31-verify-read-roundtrip-dec27 没有 specs/ 增量，无需对账）`。
- `docs/backlog.md` 归档跟踪队列里本 change 的条目随归档核销删除。
