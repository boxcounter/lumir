# Proposal: 会话验收只增补固定合成笔记的工具读取

- 日期：2026-12-27
- 节点 1：Alex 明确答复「批准第五个场景，继续自主推进」。仅指上轮申报的只读合成笔记、固定模拟回复、维持安全边界的一个核心场景。授权实现不等于已交接电脑。

## Why

之前四场独占监督验证已跑通，不能推断其他场景也能运行。选择既有的工具读取场景，检验与面板活动共用的输入、发送和收尾能力；不能让驱动再维护一份提问或读取结果。

## What Changes

- 只接入 `71-harness-tool-loop-read` 的原四步、十项检查。绑定已审场景、合成笔记及离线回复的内容身份；限制为唯一的 `vault_read`，只读取本次副本，显式禁用 Web。
- 由公共层提供已复核的输入与动作范围；驱动复用窗口、目标、空态、焦点、发送前精确回读与退出守卫。此项只打开一次指定文档与面板，最多一次必要聚焦，一次定向输入与一次发送；不切库、不点击工具行或停止钮。
- 保留原始共用执行器与文件回送判定，测试正确输入与错配、越权、污染、丢失回送及无法安全结束的反例。

## Non-goals

不改产品、原场景、驱动选择顺序或后台资格。不开放任意工具、网络、真实笔记、安装版暂停、系统输入、主动激活或第六项。不把离线替身结果当作实机通过。

## Impact

只改会话验收工具、相关测试与说明，无产品规格增量。实机仍须另行明确交接，仅在符合授权条件的会话中执行，实机证据未齐不归档。

## 本地归档前对账

- 节点 1 依据见开头；无产品规格增量。只读合成笔记在专用副本监督下通过。首次实测与中断保护后的同指纹复测均有证据，不附带停止续问或其他场景准入。
- 两项工具的最近共同受测提交 `892ce737d0bfb67c1d947a2204188e9e51cb4139`。主仓 `.local/reports/session-guard-20261227.R6obkG/final-verification.log`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0。`71-harness-tool-loop-read` 实机证据：`.local/acceptance/session-EPlswF/results/71-harness-tool-loop-read/status.txt`。
- 状态：实现已提交，机器与本项正常实机验收通过。未发布（无打包任务）。只在任务分支核对本地归档，不合并或推送。交接核对及归档审计材料保存在主仓 `.local/reports/session-close-20261227.qAFxhU/`。

### 节点 2 归档放行（2026-12-27）

- 机器 + 独立评审放行。节点 1 见开头，任务 7/7。归档前提交 `ceec3183bf78520c0fbcb03306577f2f6bd9431d`，非作者 clean / merge。读取接入的原复核、隔离保护后续两轮复核和本次五份跟踪资料的核对共同覆盖当前版本。
- 主仓 `.local/reports/session-close-20261227.qAFxhU/`：`归档前复核.md`、`review-tip-scope.log` 及 `pre-archive.log`。严格校验 44 项；全库 4 份增量、1 条 MODIFIED、51 段无静默丢失；两项跟踪各唯一。本项无规格增量，两项之间无规格顺序依赖。
- 归档前状态：否，待包装器移动、提交和逐项审计；未发布。

### 归档后审计

- implemented：读取接入实现 `af14daeaa43e6d94aefc07cc92117718c2ad1ad7`；随后共享路径的变动已另行复核，在同指纹场景验证。 本地任务分支，未合并。
- released：否，仅内部验收工具，本批不打包。
- machine PASS：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0，见主仓 `.local/reports/session-guard-20261227.R6obkG/final-verification.log`。归档前文档检查含 694 项验收工具自测，见 `.local/reports/session-close-20261227.qAFxhU/tracked-docs.log`。
- native PASS：`71-harness-tool-loop-read`，主仓 `.local/acceptance/session-EPlswF/results/71-harness-tool-loop-read/status.txt`。首次记录另见 `.local/acceptance/session-Qe8fK6/results/71-harness-tool-loop-read/status.txt`。
- archived：是，仅本地。归档提交 `f2f0f10e7033f73ef178b9c3c13a6f7c937f5ab5`；`2026-12-27 21:35:35 +0800` 执行 `--archived admit-session-read-dec27` 通过，退出码 0。无规格增量。
- `Change 'admit-session-read-dec27' archived as '2026-12-27-admit-session-read-dec27'.`
- 包装器：修链 0 处，842 条相对链接均可达，lumir skill 无变化。原始输出及审计：主仓 `.local/reports/session-close-20261227.qAFxhU/archive.log` 和同目录 `post-audit.log`。
