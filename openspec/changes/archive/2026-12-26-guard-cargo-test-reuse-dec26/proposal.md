# Proposal: 指定 Cargo 构建目录时，不把另一份工作树的测试当成本轮结果

- 日期：2026-12-26
- 节点 1：沿用 [已裁决的构建目录边界](../../../../docs/specs/standing-decisions.md) 和原待办允许的「跑前触发重编」。本地门禁纠偏，不改变产品、放行条件或目录共享政策。

## Why

两个同名合成项目先后使用同一输出目录。第二份源码故意错误，但 Cargo 复用了第一份测试程序，单元测试与集成测试均报成功。错误源码的时间早于第一次构建，仅比较文件时间仍会误判。使用独立目录时两项均如期失败。

## What Changes

只在本地门禁显式指定 Cargo 输出目录时，刷新当前包现有构建入口的修改时间，使测试由本工作树重编。入口不可用或刷新失败时不继续运行。默认目录照旧使用增量构建。现行操作说明不再建议跨工作树共享构建目录。

## Non-goals

不创建共享缓存、清理外部目录或修改用户配置。不接管直接调用 Cargo 的命令，也不把时间戳当成完整来源证明。会话专用包仍必须使用独立空目录。

## Impact

仅影响工程门禁和说明。自定义目录下会多编译当前包；不改产品规格或引入依赖。

## 节点 2：归档记录

本地反例（主仓 `.local/reports/target-guard-20261226.oweaA4/`）：`gate-replay.py` 只在一次性夹具里比较 Cargo 部分，非 Rust 命令为桩。修前 `pre.log` 中第二个项目错误通过；修后 `guarded.log` 中两条 Cargo 测试入口都能判红，正确副本恢复通过。默认目录不触碰构建入口；刷新失败退出 2。

仅当显式指定目录且系统时钟、文件时间与 Cargo 增量规则正常时，跑前刷新才提供本次重编依据；它不证明任意外部产物的归属，不使共享构建成为受支持方案。未正式归档或发布。

### 本地候选核对（2026-12-26）

| 状态 | 证据（路径相对主仓） |
|---|---|
| implemented | `4c20d9f8`，显式覆盖 Cargo 输出目录时重编当前包，默认增量不变。 |
| released | 否：本批不打包，不更改主线。 |
| machine PASS | `.local/reports/target-guard-20261226.oweaA4/explicit.log`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0。另查 19 个实际运行的测试程序，时间均晚于本次刷新。 |
| native PASS | 不适用：本变更只影响 Cargo 测试编译，不涉及原生应用交互。 |
| archived | 否：待本次放行与提交后审计。 |

### 归档前放行核对（2026-12-26）

- 机器 + 独立评审放行，限本地工具。方案依据见节点 1。本项只对显式构建目录的测试入口负责，不启用目录共享。两项均无产品规格增量或原生交互，不替其他活动提案放行。
- 节点 1 依据：`docs/specs/standing-decisions.md` 的共享目录决策和原待办（`0bc1a403:docs/backlog.md`）允许跑前刷新或测后核对。采用前者；19 个程序的测后时间核实只是本次佐证，不扩大承诺。
- 独立评审：非作者 `assert-audit27` 在 `d71e77bb37bb2075e91a535fe36998f73018eb71` 的结论为 clean / merge。各自 5/5 个归档前任务已完成；提交后审计另记在下方，不计作前置证据。
- 主仓证据目录 `.local/reports/engineering-close-20261226.TpCUOU/`：`review.md`、`prearchive.log`（`bash scripts/gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0）、`prearchive-steps/openspec-validate.log`（严格校验 40 项通过）。
- `snapshot-review.log`：全库归档前检查 PASS，4 份增量、1 条 MODIFIED、51 段无静默丢失；两项已完成变更在队列各有唯一条目。本项为零增量，不把其他提案的四份规格算到本项。

### 归档后审计

- 本地归档提交 `f755532d04982b4795fc2a0f6aead33413c69a8f`。包装器输出：`Task status: ✓ Complete`，`Change 'guard-cargo-test-reuse-dec26' archived as '2026-12-26-guard-cargo-test-reuse-dec26'.`。本项为无规格增量的开发工具，未更改现行产品规格。
- `INFO 修链 openspec/changes/archive/2026-12-26-guard-cargo-test-reuse-dec26/proposal.md:4：../../../docs/specs/standing-decisions.md → ../../../../docs/specs/standing-decisions.md`；`openspec-archive: 归档后修链 1 处（扫过 2 篇 Markdown / 1 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- archived：是，仅本地分支。2026-12-26 14:01:03 +0800，`openspec-archive-check: PASS（openspec/changes/archive/2026-12-26-guard-cargo-test-reuse-dec26 没有 specs/ 增量，无需对账）`，退出码 0。日志见上列主仓证据目录的 `archive-0.log`、`audit-0.log`。未合并、推送或发布。
