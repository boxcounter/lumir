# Proposal: 让获准的原生验收在安装版常驻时自主完成

- 日期：2026-12-26
- 角色：Alex Lee（裁决），AI agent（起草与执行）
- 节点 1：Alex 选择系统治理方案（「选择系统这里的方案」）。选定的是长期规则、共享暂停流程、前置检查顺序和跨入口回归。另问能否避免暂停；未批准取消前台互斥、改变产品行为或采购独立执行环境。

Alex 进一步确认「好，请你推进」，并说明机器仅有一台，睡前不应靠人记住准备事项。用户离席前优先识别只能由用户处理的权限；非桌面工作不依赖桌面就绪。

## Why

安装版常驻是正常工作条件。现有工具既支持部分后台验收，也支持受保护的安装版暂停，但新入口先按应用存在与否拒绝。仅证明拒绝安全，不证明获准工作能完成。原审核已发现两份操作说明存在歧义，却未在新增入口时检验这项决策的实际继承。

## What Changes

- 上层原则描述结果与例外，不绑定单一命令。编排方按获准任务选择通道；显式请求是执行者向工具表达意图，不是让 Alex 逐次批准或亲自退出。普通命令未请求暂停不得触碰安装版。
- 复用现行后台资格、原有暂停编排、抢占保护和保存完成判据。先检查所有不依赖退出就可判断的阻碍，再判断是否确实需要独占。只有最后的必要条件是安装版退出时才申请暂停。退出后再次执行完整检查。
- 复用已获准的后台与探针路径，不因同批含前台工作阻断独立、可共存工作。未验证的对照不能报正式通过；无法证明可共存不等于已经证明存在物理冲突。
- 新旧入口用同一组可观察结果做正反对照。运行能力不足要指明缺少哪个证据、谁负责修复，不能要求 Alex 手动退出。

## Non-goals

不改用户产品和原场景，不降低保存与退出要求，不在安装版上试错，不扩大至新的验收场景。不改变未经授权操作的缺省值，不将会话定向接口等同于后台认证，不默认新增服务或新机器。

## Impact

仅涉及开发工具、流程与自测。当前规则在正式修订落定前仍有效。真实暂停或后台并行必须先有对应保护和隔离试验，不因本提案自动获得技术资格。

## 节点 2：归档记录

- 已实现：正式入口按已有计划拆分独立组、独占前检查、受保护暂停的共同顺序、会话授权停止与操作指引。
- 未发布、未归档。模拟宿主的行为测试不算当前宿主已支持暂停。
- 真实现场：接手时无安装版在场，系统能力可用；首次访问专用验收副本的授权请求超时。未执行产品断言，停止该路径且不自动改道。
- 新会话复验：独立执行者正确区分共存、受保护暂停、锁屏和许可超时；反馈的会话能力说明歧义已澄清。完整原生收尾仍待验证。
- 后续用户明确许可重新申请，操作同一个获准验收副本。系统共享控件导致起跑拒绝后，补充主窗及对话框核验与反例。外部重载及快捷键重绑均真实通过并正常退出。
- 上述两次运行没有安装版在场，不是安装版暂停、后台共存或异常停机的实测。当前宿主不提供受保护暂停能力，不能由此登记资格。

## 会话接手的历史线索

上次独立驱动在安装版常驻时曾通过两个活动场景，之后也做过前后台对照。新入口列表只显示候选，曾导致接手时把「本入口无资格」误报为「从未验证过」。在原有查询和只读预检里按场景文件指纹显示对照来源、版本和一致性。证据目录：主仓 `.local/reports/session-context-20261226.ihvGUx/`。

这段提示不是执行判定，不发现或启动驱动，不继承许可。前后台一致可以是两次相同失败，也不证明当时有安装版在场。真机现场仍须按原始日志复核，现行身份、版本和运行约束均不变。

## 原独立入口的恢复条件

Alex 已同意先恢复并实测原路径，满足需求后才撤回会话专属实现。保留独立分批和受保护暂停等独立改进；目前没有撤回。原普通列表曾在版本漂移时显示旧后台跑道，与规划预检矛盾。现在复用原漂移判据，保留查询和筛选，不把过期或损坏的清单当成有效跑道。证据位于主仓 `.local/reports/restore-primary-20261226.JAUsiv/`。

新版探针、同版原生目标实测和首次对照仍需符合权限与隔离条件的原生入口。普通列表、有效版本替身和模拟测试都不算恢复成功，不能用来删除现有路径。

## 未读历史材料的接手复验

新执行者仅沿现行手册已能区分“版本过期”和“工具失效”，但仍不能从升级段判断当前适配器是否支持暂停，也把独占入口与场景本身的需求混在一起。升级段现指向实际适配器，区分默认后台探针与首次前后台对照。不新增流程、权限或人工步骤。证据位于主仓 `.local/reports/primary-oracle-20261226.fiaHdZ/`。

## 现场读数：2026-12-31

- **后台共存：通过。** 安装版 `/Applications/Lumir.app`（pid 53944）在场，`--lane background` 跑 3 个台账已对照场景 3/3 PASS，三次启动均「抢焦点：否」，跑前跑后外来实例 pid 与路径不变，未读其界面。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-bg-coexist/summary.md` 与 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-bg-coexist-1798706747025.log`。这是 2.4「共存」一栏的实测。
- **受保护暂停：本宿主当前不可用（具体技术缺口）。** 暂停流程要激活安装版、读它的 AX 状态日志、按 ⌘Q（`scripts/acceptance/run.mjs` 的 `runPausePhase` 经驱动调 `cu.state` / `pressKey`）。当前唯一获准的驱动是转接驱动，其目标闸口按 2026-12-29 Alex 批准的口径只放行验收测试版与系统界面进程，日常版一律拒绝（`scripts/acceptance/drivers/dsh/relay-guard.mjs` 第 10 行）。所以暂停在本宿主上走不通；没有试，也没有改闸口。要补齐 2.2 / 2.4 的「暂停」一栏，须 Alex 另行批准转接闸口在暂停阶段放行日常版（仅读状态日志、点 Save All、⌘Q），或换一个获准的独立驱动。
- **前台独占：通过（安装版不在场时）。** 2026-12-30 夜与 12-31 早，安装版由 Alex 自行关闭后，前台跑道的通知、删除、拼音场景全部 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-30-final/`、`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31/`）。
- 2.2 / 2.4 / 2.5 当日仍未勾：暂停一栏有缺口，当时不归档。随后的处置见下节。

## 放弃暂停这一半（2026-12-31）

- Alex 2026-12-31 原话：「好，没问题，那就按这个方式来落实吧」，采纳的建议是「放弃暂停这一半。在任务清单里写明放弃的原因，然后归档其余部分。以后需要独占屏幕的测试，还是请你先关掉日常版。」
- 原因：受保护暂停要读日常版状态、点「保存全部」、⌘Q。当前唯一获准的驱动经会话转接，闸口只放行测试版；宿主权限存储里也没有日常版的授权。补上它须同时放宽闸口、由 Alex 在系统里授权本会话控制日常版，等于让验收工具能操作真实在用的应用，为归档一份提案不值得。
- 保留：跑前的共同无副作用检查与选路（2.1）、跨入口正反测试（2.3）、后台共存（实测 3/3 PASS）。`--pause-installed` 编排代码不删，仅在将来获准的独立驱动下可用；在转接驱动下照旧在暂停前拒绝。
- 同步改准规则：`AGENTS.md`「单机无人值守验收由 agent 负责选路」与 `scripts/acceptance/README.md`「单机无人值守验收」第 4 步，写明当前驱动不能暂停时，把需独占的队列一次申报，请 Alex 自行关闭日常版，不放宽闸口、不改道操作日常版。
- 遗留：安装版常驻时的前台独占验收仍要 Alex 动手关一次日常版；规格零增量，无口径缺口。

## 节点 2：归档前：2026-12-31

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（暂停一半放弃） | `2d379048`（独立无副作用检查先跑）、`c90067aa`（共存优先）、`5f127972`（暂停分支与结果区分），均在 master；本批只改记录与规则文字 |
| released | 否 | 不打包 |
| machine PASS | 是 | `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0 |
| native PASS | 是（共存一栏） | `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-bg-coexist/summary.md`：3/3 PASS，安装版在场、未抢焦点；暂停一栏放弃，不记 |
| archived | 否：待归档 | — |

1. **方案已批准**：节点 1 见头部；放弃暂停一半见上节 Alex 原话。规则文字改动（`AGENTS.md`、`scripts/acceptance/README.md`、`docs/process/harness/dsh.md`）只落实该裁决，不扩权。
2. **独立评审**：非作者 reviewer（`reviewer-admission`）在 tip `9ef903c2` 结论 merge-with-nits，即 clean / merge，无 P1 / P2；三条 P3 已在下一提交补改，补改后复核见归档后段。
3. **tasks**：9/9 勾选；2.2 写明放弃理由。
4. **门禁证据**：本批只改文档。`bash scripts/gate.sh quick` → `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual 依赖未装，本批不改视觉），日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-gate-quick-admission.log`。
5. **规格对账（归档前读数）**：零 delta（无 `specs/`）。`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 0 份 delta，0 条 MODIFIED，对比 0 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；`validate --all --strict` → `Totals: 35 passed, 0 failed (35 items)`。

### 归档后：2026-12-31

- 补改后复核：非作者 reviewer（`reviewer-admission`）在 tip `77570cc7` 确认 clean / merge，可以归档。
- 归档提交 `33406c45`（零 delta，living spec 无改动）。
- `node scripts/openspec-archive.mjs unify-acceptance-admission-dec26` 退出码 0：``。
- 修链与门禁：`INFO 修链 openspec/changes/archive/2026-12-31-unify-acceptance-admission-dec26/design.md:5：../../../AGENTS.md → ../../../../AGENTS.md`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- `node scripts/openspec-archive-check.mjs --archived unify-acceptance-admission-dec26` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-31-unify-acceptance-admission-dec26 没有 specs/ 增量，无需对账）`。
- `docs/backlog.md` 归档跟踪队列本条目随归档核销，空的队列标题一并删除。
