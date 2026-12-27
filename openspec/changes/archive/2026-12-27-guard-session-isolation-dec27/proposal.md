# Proposal: 会话验收在上次隔离状态未确认时拒绝再次启动

- 日期：2026-12-27
- 节点 1：Alex 明确答复「批准继续，自主运行，自主推进」。仅限刚申报的接管与还原记录、中断残留检测和安全拒绝；不授权代为清理或恢复未知现场。

## Why

一次会话接管标记后若进程直接消失，正常收尾不会运行。下一批可能把中断时的标记当作合法旧值，即使新场景全部通过，仍未恢复到中断前。旧入口也能合法留下相同路径和内容，不能凭目录名或文件内容推断该删哪一份。

## What Changes

- 会话入口在持原有全机锁时、替换共享标记前，排他建立可跨进程识别的未完成记录。正常情况下保留原文件身份，原先没有标记时恢复为不存在。
- 原件、本轮标记与记录须能互相核实。仅在本轮已核实还原后解除本轮记录。无法确认、遇到外部替换或旧版未收尾备份时拒绝启动并留证；不依据进程消失、文件年龄或某个 PASS 自动处理。
- 只读接手检查也报告未完成状态，不代替锁内复查。正常启动、失败收尾、撞车、遗留记录和跨进程中断均以合成目录演练。

## Non-goals

不改独立运行命令、产品、原场景、驱动选择、机器授权或放行标准。不自动清理、回滚、接管未知文件或其他实例。不以离线演练替代监督实机结果，不在当前会话请求应用授权。

## Impact

仅会话验收工具、测试及其说明，无产品规格增量。未完成时允许保守拒绝，不新增常驻程序或人工日常清单。

## 本地归档前对账

- 节点 1 依据见开头；无产品规格增量。只证明正常接管与还原可用。实际中断边界通过私有进程演练，不声明实机故障恢复或无人值守能力。
- 两项工具的最近共同受测提交 `892ce737d0bfb67c1d947a2204188e9e51cb4139`。主仓 `.local/reports/session-guard-20261227.R6obkG/final-verification.log`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0。`71-harness-tool-loop-read` 实机证据：`.local/acceptance/session-EPlswF/results/71-harness-tool-loop-read/status.txt`。
- 状态：实现已提交，机器与本项正常实机验收通过。未发布（无打包任务）。只在任务分支核对本地归档，不合并或推送。交接核对及归档审计材料保存在主仓 `.local/reports/session-close-20261227.qAFxhU/`。

### 节点 2 归档放行（2026-12-27）

- 机器 + 独立评审放行。节点 1 见开头，任务 7/7。归档前提交 `ceec3183bf78520c0fbcb03306577f2f6bd9431d`，非作者 clean / merge。读取接入的原复核、隔离保护后续两轮复核和本次五份跟踪资料的核对共同覆盖当前版本。
- 主仓 `.local/reports/session-close-20261227.qAFxhU/`：`归档前复核.md`、`review-tip-scope.log` 及 `pre-archive.log`。严格校验 44 项；全库 4 份增量、1 条 MODIFIED、51 段无静默丢失；两项跟踪各唯一。本项无规格增量，两项之间无规格顺序依赖。
- 归档前状态：否，待包装器移动、提交和逐项审计；未发布。

### 归档后审计

- implemented：中断保护实现 `892ce737d0bfb67c1d947a2204188e9e51cb4139`。 本地任务分支，未合并。
- released：否，仅内部验收工具，本批不打包。
- machine PASS：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0，见主仓 `.local/reports/session-guard-20261227.R6obkG/final-verification.log`。归档前文档检查含 694 项验收工具自测，见 `.local/reports/session-close-20261227.qAFxhU/tracked-docs.log`。
- native PASS：`71-harness-tool-loop-read`，主仓 `.local/acceptance/session-EPlswF/results/71-harness-tool-loop-read/status.txt`。验证既有标记的正常路径，未在实机注入故障。
- archived：是，仅本地。归档提交 `f2f0f10e7033f73ef178b9c3c13a6f7c937f5ab5`；`2026-12-27 21:35:35 +0800` 执行 `--archived guard-session-isolation-dec27` 通过，退出码 0。无规格增量。
- `Change 'guard-session-isolation-dec27' archived as '2026-12-27-guard-session-isolation-dec27'.`
- 包装器：修链 0 处，842 条相对链接均可达，lumir skill 无变化。原始输出及审计：主仓 `.local/reports/session-close-20261227.qAFxhU/archive.log` 和同目录 `post-audit.log`。
