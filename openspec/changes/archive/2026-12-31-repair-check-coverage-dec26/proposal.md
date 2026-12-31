# Proposal: 让单独改动的输入触发真实检查，去掉重复执行

- 日期：2026-12-26
- 角色：Alex Lee（治理方向），AI agent（起草、核实与实施）
- 节点 1：沿用已确认的系统治理方向。修复已复现的触发缺口、合并同一套件的重复调用属于确定性纠偏，不改产品、发布条件或 CI 观察与交付的分界。

## Why

上次在已有验收入口加了自测，但只改驱动或该自测时，远端路径过滤不会选中运行它们的工作流。相反，快速门禁先直接运行一次验收套件，又通过制品检查运行同一套件。单点实现并没有保证该跑时会跑，也没有保证一次只跑一次。

## What Changes

- 让现有检查跟随已经证实的输入：验收与评测工具、生成依据、前端构建直接依赖、后端跨目录读取和门禁自测。拉取请求与主线推送分别核实。
- 本地只通过制品检查执行一次验收套件，单独运行制品检查仍包含它。保留可定位的套件日志及非零退出传播，不提供可绕过检查的开关。
- 在现有验证入口增加单文件正反例，核对检查的消费者和调用次数。独立在主线快照复验，不让产品分支提供隐式依赖。

## Non-goals

不调整发布阈值、工作流权限、作业名称、远端与本地的分工。不新增服务，不触发推送，不把路径模拟称为远端运行通过。

## Impact

限工程工具与触发配置。原有制品检查承担验收套件；快速门禁的顶层计数因此少一项，不代表删除验收内容。

## 如何判断这次整改是否有效

- 规则与运行分开核对。旧触发规则遗漏验收驱动、评测、部分生成输入和构建依赖。新测试读取真实配置与部分调用者；它只模拟已用的正向路径表达式，不模拟整个远端执行环境。
- 隔离反例：新增一个构建依赖但不更新路径、只缩窄拉取请求的一侧、把套件放回本地顶层，分别判红。主线快照中让验收套件在正常测试完成后额外返回非零，制品检查也必须失败。
- 区分文本冲突、自测依赖和运行时依赖。观察策略只需取交错提交中的相关文件；会话策略与之共享入口文档。旧自测因主线没有新增的崩溃场景而在筛选阶段拒绝，改用主线已有的同类场景后才验证了目标拒绝分支。
- 不能把上述主线快照上的工具自测当原生交付证明。快捷键的磁盘验证使用新版备份的记录集合，主线旧写入者仍是单份正文。相应运行资格必须与实际产品版本一起验证，不为了拆分引入旧格式兼容层。

## 下一次复核的触发条件

新增检查入口、移动输入或替换消费者时，先把这个输入当唯一改动，再测试错误能否传到最终结论。移除重复执行时，还要用独立入口和中途失败两种条件核验。只在原有检查和本次变更中保留这组证据，不另设人工表格或定时巡检。

## 节点 2：归档记录

本地行为已验证，未合并或推送。证据位置均相对主仓。

| 状态 | 结论与证据 |
|---|---|
| implemented | 是：`035c8b5a`、`7e4ce6a9`、`346d5eef`。检查触发和去重已实现；独立复核针对 `346d5eef`，未替后续提交背书。 |
| released | 不适用：本次只改工程入口。 |
| machine PASS | 主线快照只叠加链接、检查和观察策略后，`bash scripts/gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0，严格校验 35 项通过。`.local/reports/engineering-close-20261226.TpCUOU/mainline.log`、同目录 `control-trees.txt`、`mainline-steps/openspec-validate.log`。 |
| native PASS | 不适用：本提案校验触发和工具调用；不证明产品原生操作正确。 |
| archived | 否：后续真实推送的工作流观察尚未发生。 |

环境 INVALID：第一次把副本放在系统临时区，四项需要临时区外目录的夹具失败（同目录 `standalone.log`）。不改测试和权限设置，在常规位置按相同 Git 目录对象重跑（`first-tree.txt` 与 `retry-tree.txt` 一致）。

### 归档前：2026-12-31

| 状态 | 结论与证据 |
|---|---|
| implemented | 是：`035c8b5a`、`7e4ce6a9`、`346d5eef`，均在 master。 |
| released | 不适用：只改工程入口。 |
| machine PASS | 见上表；本批另跑 `gate.sh quick`。 |
| native PASS | 不适用：校验触发与工具调用，不证明产品原生操作。 |
| 远端触发与终态 | 首次含 `346d5eef` 的推送 `06e6e04b`（2026-12-29）：rust / docs-check / visual / perf 四条 success（run 52546671912 / 52546672227 / 52546671983 / 52546671881）。之后按改动面核对触发：只改 `scripts/acceptance/**` 的 `c6ad9f9d`、`620f3866`、`b17435ab`、`342d23d4`、`8aa31189`、`9aea3170` 只触发 docs-check，均 success；改 `src-tauri/**` 的 `11843e84` 触发 rust / perf / docs-check，均 success（run 52780831197 / 52780831138 / 52780831200）。改 `src/**` 的 `754c307d` 触发 docs-check / visual success，perf 两次均无运行器被取消（环境类，非代码失败）。 |
| archived | 否：待归档。 |

1. **方案已批准**：节点 1（见头部）。
2. **独立评审**：本批非作者 reviewer（`reviewer-close`）在 tip `30f1b342` 结论 clean / merge，无 P1 / P2；其 P3 已按意见补改，补改后复核见归档后段。此前的评审：2026-12-26 有独立复核记录，但只覆盖本地抽离与组合检查（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/autonomy-scope-20261228.5UnTBv/已有成果的独立交付核查.md` 第 42 行），没有对 `346d5eef` 的 clean / merge 原文。
3. **tasks**：全部勾选。
4. **门禁与远端证据**：见上表。
5. **规格对账（归档前读数，2026-12-31）**：零 delta（无 `specs/` 目录）。`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 4 份 delta，1 条 MODIFIED，对比 51 段，无静默丢段；归档队列 4 项已完成 change 均有唯一条目）`；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 40 passed, 0 failed (40 items)`；`bash scripts/gate.sh quick` → `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual 依赖未装，本批不改视觉）。

### 归档后：2026-12-31

- 补改后复核：非作者 reviewer（`reviewer-close`）在 tip `a3897ab5` 确认 clean / merge，四份可归档。
- 归档提交 `47d69d38`（零 delta，living spec 无改动）。
- `node scripts/openspec-archive.mjs repair-check-coverage-dec26` 退出码 0：`Task status: ✓ Complete`；`Change 'repair-check-coverage-dec26' archived as '2026-12-31-repair-check-coverage-dec26'.`。
- 修链与门禁：`归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- `node scripts/openspec-archive-check.mjs --archived repair-check-coverage-dec26` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-31-repair-check-coverage-dec26 没有 specs/ 增量，无需对账）`。
- `docs/backlog.md` 归档跟踪队列里本 change 的条目随归档核销删除。
