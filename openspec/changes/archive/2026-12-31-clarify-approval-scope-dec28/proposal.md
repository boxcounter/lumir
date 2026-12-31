# Proposal: 按已经批准的范围推进，不把工程步骤逐次交回用户

- 日期：2026-12-28
- 节点 1：Alex 明确「B1到B9都采纳你的建议」，并要求逐项核实之前的 A 类。以下是这次批准的具体含义，按本次对话编号，不按旧报告中合并后的表格行数。

## Why

已有授权是否覆盖后续步骤与技术条件是否具备是两件事。旧手册、实例拒跑消息和部分流程沿用了一律询问、重复开工或要求降低电脑安全保护的说法。纠正指引时必须保留必需裁决和所有安全拒绝。

## What Changes

1. B1：不为验收建议降低锁屏或唤醒密码保护。无法等价覆盖就明确留待验证。
2. B2：已有标准下的确定性缺陷自主处理；涉及取舍、扩大范围或优先级冲突的才送裁。
3. B3：按批准范围而不是文件数判断是否再次询问；不取消新方案、生产或不可逆操作的确认。
4. B4：记录有明确边界的批量批准，允许同类小变更逐项引用。新意图、范围或副作用仍须在实现前确认。
5. B5：已接受的架构决策允许有依据且不改含义的事实、措辞及链接勘误，保留修订记录，改变决策仍须正式裁决。
6. B6：已批准原型或能证明没有视觉差异的技术调整不重复请示。未覆盖的视觉变化仍须过目。
7. B7：实例归属、未保存修改或正常退出异常时停止相关操作，先只读核查，保留现场，独立工作继续。
8. B8：正式打包与交付意图由用户确定，版本号按已有规则推导，不重复等开工。
9. B9：既有候选池内按既定档位和顺序自选；改变成本、隐私、服务商信任边界或路由政策须裁决。

## Non-goals

不修改产品内的工具许可、真实资料、宿主权限、锁屏设置、候选池、台账或放行标准。没有恢复暂停的合并、推送或正式发布。

## Impact

仅内部协作规则、工具操作提示与其测试，不修改用户能力或规格。实际拒跑逻辑与业务场景不变。独立阅读验证负责检查执行者如何理解这些规则，不将书面裁决当作今后所有会话行为的证明。

## 工程对账

实施版本 `c3b534857a6d8e7830f31fac146598c053765335` 已通过定向验证与非作者初审。`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0。独立读者按生效规则判断了十二种工作情形。
复核后补明：批量批准必须留存裁决原话与覆盖范围；恢复开发实例取证和代退登记指引；视觉零容差检查仍可能忽略抗锯齿差异。最终版本另核，不把对旧版本的评审或运行结果移作新版本证明。
验证证据在主仓 `.local/reports/approval-scope-20261228.3pqTOV/`。没有改产品运行逻辑，无须新增产品真机场景；没有访问桌面、更新视觉基线或合并发布。

## 节点 2：归档记录

### 归档前：2026-12-31

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | `c3b53485`、`51796b7d`，均在 master |
| released | 不适用 | 协作规则与内部提示，不是产品功能 |
| machine PASS | 是 | `/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/approval-scope-20261228.3pqTOV/final-gate-receipt.log`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`；本批另跑 `gate.sh quick` |
| native PASS | 不适用 | 不改产品运行逻辑 |
| archived | 否：待归档 | — |

1. **方案已批准**：Alex 原话「B1到B9都采纳你的建议」（见头部）。
2. **独立评审**：本批非作者 reviewer（`reviewer-close`）在 tip `30f1b342` 结论 clean / merge，无 P1 / P2；其 P3 已按意见补改，补改后复核见归档后段。此前的评审：同一非作者先对 `c3b53485` 初审、再对 `51796b7d` 复核，结论 clean / merge（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/approval-scope-20261228.3pqTOV/独立试读与复核.md`「最终技术复核」节）。`51796b7d` 之后同面有 `c5a00746`、`87628cb8`（转接驱动），属另一 change，已另行评审归档。
3. **tasks**：全部勾选。
4. **门禁证据**：见上表。
5. **规格对账（归档前读数，2026-12-31）**：零 delta（无 `specs/` 目录）。`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 4 份 delta，1 条 MODIFIED，对比 51 段，无静默丢段；归档队列 4 项已完成 change 均有唯一条目）`；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 40 passed, 0 failed (40 items)`；`bash scripts/gate.sh quick` → `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual 依赖未装，本批不改视觉）。

### 归档后：2026-12-31

- 补改后复核：非作者 reviewer（`reviewer-close`）在 tip `a3897ab5` 确认 clean / merge，四份可归档。
- 归档提交 `47d69d38`（零 delta，living spec 无改动）。
- `node scripts/openspec-archive.mjs clarify-approval-scope-dec28` 退出码 0：`Task status: ✓ Complete`；`Change 'clarify-approval-scope-dec28' archived as '2026-12-31-clarify-approval-scope-dec28'.`。
- 修链与门禁：`归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- `node scripts/openspec-archive-check.mjs --archived clarify-approval-scope-dec28` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-31-clarify-approval-scope-dec28 没有 specs/ 增量，无需对账）`。
- `docs/backlog.md` 归档跟踪队列里本 change 的条目随归档核销删除。
