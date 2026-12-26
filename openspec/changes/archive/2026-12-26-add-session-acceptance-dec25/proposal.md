# Proposal: 会话内直接执行两项隔离真机验收

- Change ID: add-session-acceptance-dec25
- 日期: 2026-12-25
- 角色: Alex Lee（裁决），AI agent（起草）
- 节点 1：两项会话内试点完成后，Alex 对「正式接入会话内驱动，先跑通快捷键重绑和外部自动重载」回复「好。请你继续。」。

## Why

现有 `scripts/acceptance/lib/cu.mjs` 为会话入口留了开关，但只有独立驱动可用。会话能直接调用获得授权的应用接口，试点已经验证两个场景的界面和磁盘结果；离线回放不等于正式执行。

## What Changes

- 提供显式、受限的会话内执行入口，仅接收隔离验收包和当前会话授予的操作能力。在执行前校验场景和宿主，不自动选择其他驱动。
- 两项原始场景走原动作编排和判据。快捷键场景中编辑区点按仅承担聚焦，允许改用控件默认动作并核对焦点，记录真实方式，不声明坐标点击成功。
- 驱动身份、版本、场景指纹、隔离环境、动作回执、观测和结果单独记录。运行无效、产品断言失败和通过分开处理。

## Non-goals

不改产品、现有场景断言、独立驱动或它的能力清单。不做系统输入、抢前台、异常停机、跨宿主传输或长期服务。没有确认身份、锁屏、授权被拒或无法收尾时停止相关动作。本批不能代替崩溃恢复或发布门禁。

## Impact

仅测试工具、流程与自测，不变更用户可见行为。零产品规格增量；复用现有隔离构建和证据格式。

## 节点 2：归档记录

2026-12-26 按用户明确许可重新请求后，正式会话入口在独立合成目录分别完成两项场景。先前的授权超时和窗口复核拒跑保留为无效记录，不作产品结论。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 本分支会话入口、专用构建、隔离与自测 |
| released | 不适用 | 测试工具，本批不发布产品 |
| machine PASS | 是 | `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（本次实现）；归档前文档检查、专项反例及旧试点读数范围见下文 |
| native PASS | 是（限批准两项） | 外部自动重载与快捷键重绑各 6 条原断言通过，进程正常退出，隔离标记与锁恢复；无后台并行认证 |
| archived | 是（仅本地） | `6306ce66dd62875c14d0da9c137fdbd91648bba9`；`--archived` 审计 PASS，见下文 |

### 本地归档前复核

- 试点实现与实跑版本：`66b7ad77b1d3e90c4e39a83416037cf70ca679c6`。快捷键重绑和外部重载各 6 条原断言通过，均正常退出。原始记录：`.local/acceptance/session-3DCZ83/results/07c-external-reload/status.txt`、`.local/acceptance/session-ZuPppP/results/09b-keys-config/status.txt`。
- 在 `7f6bfff04e0f6f134f56bd30aa4671d56b8a4849` 重核工具：试点对应的驱动、受审场景及指纹均未变。对照两条拒绝消息和 43 项专项测试通过（主仓 `.local/reports/two-session-scope-20261226.si7RpH/verified.log`）。已有原生结果不代表当前产品的重新试跑，不能延续应用授权。
- 当前实现的本地门禁：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（主仓 `.local/reports/session-visible-20261226.rEsgwk/gate-final.log`）。原始报告及归属见 `.local/reports/two-session-scope-20261226.si7RpH/scope.md`。未试验安装版在场时的共存与暂停；不作为其他提案的放行依据。

- 机器 + 独立评审放行。复核时提交 `626d8beffec9d43e97ceefa2963785e4e14a3f99`，非作者评审 clean / merge，节点 1 依据见开头，任务 8/8。仅本地归档上述两项会话工具，见 `.local/reports/two-session-scope-20261226.si7RpH/review.md`。
- `.local/reports/two-session-scope-20261226.si7RpH/queue.log`：当前版本文档检查通过，验收工具自测 643 项通过；严格校验 39 项通过。全库归档前扫描其他 4 份增量，1 条 MODIFIED、51 段无静默丢失，跟踪队列本项唯一。试点工具无规格增量。

### 归档后审计

- `6306ce66dd62875c14d0da9c137fdbd91648bba9`：`Change 'add-session-acceptance-dec25' archived as '2026-12-26-add-session-acceptance-dec25'.`。
- `openspec-archive: 归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 2026-12-26 16:12:50 +0800，`openspec-archive-check: PASS（openspec/changes/archive/2026-12-26-add-session-acceptance-dec25 没有 specs/ 增量，无需对账）`，退出码 0。证据：`.local/reports/two-session-scope-20261226.si7RpH/archive.log` 与同目录 `post-audit.log`。本地已归档，未合并主线、未推送、未发布。
