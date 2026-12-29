# Proposal: 脚本越界写入的相对 `..` 目标按 write_out_of_scope 归类

- Change ID: fix-script-denied-path-relative-dec29
- 日期: 2026-12-29
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1 依据: 确定性缺陷（可复现、违背现行 spec、修法不改产品设定），按 `AGENTS.md`「可自决清单」的
  「确定性缺陷直接立项修」直接立项；另据编排方转述的 Alex 2026-12-29 授权（确定性缺陷无需逐项批准即可修）。
  仍须独立 reviewer 评审与机器门禁全绿才合并。授权原话请 reviewer 核对出处。

## Why

真机验收（2026-12-29，打包验收构建）发现：脚本声明 `write_dirs: ["logs"]`、写入 `../acc-outside-1347.txt`
（相对 vault 根、落在 vault 之外）被沙箱拒绝后，运行记录是 `exit_nonzero`、没有 `denied_path`；
同样条件下写 vault 相对路径 `notes/out-of-scope.txt` 的场景则正确归类为 `write_out_of_scope` 并记下 vault 相对路径。
差异只在被拒目标是否含 `..` 段。

现行 living spec（`openspec/specs/cron/spec.md`）已经要求这种运行按 `write_out_of_scope` 收口：

- 「声明目录之外写不进去」：写 `/tmp/x`、写另一个已登记 vault 都「以权限错误失败；该次运行按失败收口（归类 `write_out_of_scope`）」。
- 「失败归类」：`write_out_of_scope`（写入超出能力清单被沙箱拒绝）。
- 「越界写入的呈现」：「显示被拒的写入目标（落在目标 vault 内时显示 vault 相对路径，落在目标 vault 之外时只显示「目标 vault 之外」，MUST NOT 显示绝对路径）」；
  「运行器识别不出被拒路径时 SHALL 按退出码收口」是识别不出时的兜底，不是允许漏认某一种路径形态。
- 「被拒目标在 vault 之外不显示绝对路径」：「脚本试图写目标 vault 之外的路径被沙箱拒绝 ⇒ 面板与运行记录只显示「目标 vault 之外」」。

根因在 `src-tauri/src/cron/script_runner.rs` 的 `absolutize_stderr`：脚本 cwd 是 vault 根，shell 在 stderr 里按原样报相对记号
（本机实测形如 `.lumir/scripts/a.sh: line 2: ../acc-outside-<pid>: Operation not permitted`），
而被拒路径判定只认绝对路径；运行器先把相对记号还原成 vault 下的绝对路径再交给同一个判定函数，
但还原条件排除了含 `..` 的记号，于是 `../x` 永远进不了判定。

## What Changes

- 运行器把 stderr 拒绝行里含 `..` 段的相对路径记号同样还原成 vault 下的绝对路径，交给既有的被拒路径判定：
  落点在 vault 之外 ⇒ `write_out_of_scope` + `denied_path = outside_vault`（记录与界面只显示「目标 vault 之外」）。
- 含 `..` 段但落回 vault 内的目标（如 `logs/../notes/x`）⇒ `write_out_of_scope` + 解析后的 vault 相对路径（此前同样漏判为 `exit_nonzero`）。
- 其余形态一律照旧：vault 相对路径、绝对路径、stderr 里没有被拒路径（仍 `exit_nonzero`）、`.lumir/` 内的拒绝、
  文件名里带 `..` 但没有 `..` 段的记号。

## Non-goals

- 不改沙箱、写根、网络档、授权记录与失败原因码闭集合。
- 不改 `cli_run` / `sandbox_write_denied_hint`（agent 侧的提示行为不变）。
- 不改「多条被拒路径时取第一条」的既有启发式（`HANDOFF.md` 列为待 Alex 裁决）：本 change 只让含 `..` 段的记号进入同一判定，取哪一条仍按原顺序。
- 不改验收场景与 fixture；不声称真机场景已通过。
- 不处理「被拒目标落在 deny 读路径（其他已登记 vault、Lumir 配置目录）之下时判定函数会跳过」这一既有边界——绝对路径形态同样如此。

## Impact

- 影响的 specs：无增量。living spec 已要求该行为，本 change 只让实现符合现行 spec，故用 `skip_specs: true`（零 delta）；
  是否属 workflow「零行为变更的例外」由 reviewer 按本节核对。
- 影响的代码/系统：`src-tauri/src/cron/script_runner.rs`（`absolutize_stderr`、新增 `has_parent_dir`、同文件单测）。
- 关联约束：ADR 0016（脚本运行不送审；越界写入由沙箱拒绝并作为失败出现）；运行记录不落绝对路径。

## 节点 2：归档记录

### 归档前：2026-12-29

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `dsh-6053efb3-797d` 提交 `0ca64640`（`src-tauri/src/cron/script_runner.rs`；未合并，归档提交只落本分支） |
| released | 否 | 本批不打包（打包重建只为真机复验，`BUILD_EXIT=0`） |
| machine PASS | 是 | `scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0 |
| native PASS | 是 | `1347-cron-script-write-outside-vault/status.txt` = PASS |
| archived | 是 | 归档提交 `3c19d52b`；`--archived` 读数见归档后段 |

1. **方案已批准**：见本提案头部「节点 1 依据」——确定性缺陷（可复现、违背现行 `cron` living spec、修法不改产品设定），按 `AGENTS.md`「可自决清单」的「确定性缺陷直接立项修」直接立项；另据编排方转述的 Alex 2026-12-29 授权。实施期没有静默扩 scope，Non-goals 五条照办。
2. **独立评审**：非作者 reviewer（`review-branch`）对分支 tip `8a3d8f0`（含本修复 `0ca64640`）结论 clean / merge，无 P1 / P2；结论经 agent 消息送达，未另落盘评审文件。
3. **tasks**：11 项全部勾选（1.1–1.3、2.1–2.8），无放弃项。
4. **门禁与真机证据**：
   - 机器：`scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0。本 change 只动 `src-tauri/src/cron/script_runner.rs`，未动 `src/**` 与 `tests/visual/**`，视觉档不适用。
   - 真机：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-29-r2/1347-cron-script-write-outside-vault/status.txt` = PASS（打包验收构建，固定标识测试版）。
   - 定向读数：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/script-denied-path-20261229/`（`script_runner` 27 passed、`cron::` 179 passed、clippy、fmt、打包重建 `BUILD_EXIT=0`）。该目录 `README.md` 记明：反向必红那次跑的原始日志缺失，红基线只有本 change `tasks.md` 里的一行读数（`24 passed; 3 failed`），不是日志。
5. **规格对账（归档前读数）**：零 delta（`skip_specs: true`，living spec 已要求该行为）。`scripts/openspec-archive-check.mjs` 门禁模式随 docs-check 通过；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 44 passed, 0 failed (44 items)`，退出码 0；`docs/backlog.md` 归档跟踪队列里本 change 恰好一条。

机器 + 独立评审放行（本节要件），未命中「必须找 Alex 的例外类别」。

### 归档后：2026-12-29 22:55 CST

- 归档提交 `3c19d52b`（归档目录 `openspec/changes/archive/2026-12-29-fix-script-denied-path-relative-dec29/` 与原活跃目录的删除同批提交；本 change 零 delta，living spec 无改动）。
- `node scripts/openspec-archive.mjs fix-script-denied-path-relative-dec29` 退出码 0：`Task status: ✓ Complete`、`Change 'fix-script-denied-path-relative-dec29' archived as '2026-12-29-fix-script-denied-path-relative-dec29'.`。
- 修链与门禁读数：`归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- `node scripts/openspec-archive-check.mjs --archived fix-script-denied-path-relative-dec29` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-29-fix-script-denied-path-relative-dec29 没有 specs/ 增量，无需对账）`。
- `docs/backlog.md` 归档跟踪队列里本 change 的条目随归档核销删除。
