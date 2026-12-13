# Proposal: cli_run 进 macOS Seatbelt 沙箱——deny 不可读、vault 之间默认不可见、只读授权

- Change ID: add-cli-run-sandbox-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**2026-12-12 Alex 裁决通过**，ADR 0011 落地链三环批量裁决。原话：「需要我裁定的 9 条都“按倾向”」（三环合计 9 个裁决点，全部按起草倾向；另一点「沙箱建不起来时的处理」已随 ADR 0011 同日修订落定）。

> ADR 0011 落地链第 2 环，前一环 `add-vault-permission-policy-dec12`（链的总览见该 change 的 design 第 1 节）。

## Why

- [ADR 0011](../../../../docs/adr/0011-harness-sandbox-and-auto-review.md) 不变量 1：deny 路径对 agent 的任何子进程都不可读；Decision 第 4 节：所有 `cli_run` 子进程在 Seatbelt 里跑，vault 之间默认互不可见（Alex 2026-12-12 采纳）。
- 第 1 环只拦住了 Lumir 进程内的通道。`cli_run` 继承应用的完整权限，`cat finance/q3.md` 或 `cat <另一个 vault>/x.md` 照样能读（`src-tauri/src/harness/tools.rs:1553-1591`）。
- `cli_run` 只有一个 spawn 点（`tools.rs:1553`），改为经系统自带的 `/usr/bin/sandbox-exec` 启动即可覆盖整棵子进程树。ADR 0011 已排除第三方沙箱运行时库，Codex 的 Seatbelt 基础策略（Apache-2.0）作为底稿。

## What Changes

每条对应 `specs/harness/spec.md` 增量中的一个 requirement：

1. **cli_run 沙箱（宽松级别）**（ADDED「cli_run 沙箱」）：每次 `cli_run` 由当前 vault 的策略文件生成一份 Seatbelt 规则并经 `sandbox-exec` 启动。本环实现 ADR 0011 第 4 节三个沙箱级别中的「宽松」，规则只做三件事：
   - 拒绝读取：当前 vault 的 deny 路径；其他已登记 vault 的根目录（除非被授权）；被授权 vault 自己的 deny 路径。
   - 拒绝写入：当前 vault 与被授权 vault 的 `.lumir/` 目录（保护策略文件）。
   - 拦截「委托不在沙箱里的程序代为执行」的通道（具体规则由探针确定，见 design 第 4 节）。
   其余一律放行：网络、vault 外路径的读写。「严格」级别（写边界与提权）在第 3 环加入，届时成为缺省。
2. **沙箱级别字段与「关闭」出口**（ADDED「沙箱级别与关闭出口」）：策略文件新增 `sandbox`，本环取值 `permissive`（缺省）/ `off`。`off` 时 `cli_run` 不进沙箱，vault 工具对 deny 的拦截不变；只能由人手改策略文件设置（档位控件在第 3 环加入），`permissions_update` MUST NOT 设置它；关闭期间面板常驻「沙箱已关闭：命令能读到 deny 路径，隐私不保证」，每张 `cli_run` 工具卡标「无沙箱」。
3. **沙箱不可用时 fail-closed**（「cli_run 沙箱」）：级别不是 `off` 而沙箱建不起来时（`sandbox-exec` 不存在、规则生成失败、非 macOS 平台），`cli_run` 返回 `cli_sandbox_unavailable` 且不执行命令，报错提示可由人把沙箱切到 `off`。
4. **只读授权 `grants`**（ADDED「跨 vault 只读授权」）：策略文件新增 `grants` 字段，列出 vault 外的绝对路径并标 `read`；被授权的其他 vault 对本 vault 的 `cli_run` 可读，但该 vault 自己的 deny 仍然生效（不变量 3）。`write` 授权在第 3 环加入。
5. **`permissions_update` 支持授权**（ADDED「策略变更工具的授权操作」）：新增 `add_grant` / `remove_grant` 操作；批准卡写明绝对路径、`read`、是否指向已登记的 vault，以及该 vault 自己有几条 deny 仍然生效。

## Non-goals

- 不改审批流程：仍是旧三档与五层管线。沙箱只是在命令真正执行时再加一道 OS 层约束。
- 不限制网络（ADR 0011：第一期 `cli_run` 始终能联网）。
- 不限制 vault 外的写入（第 3 环）。
- 不让 vault 工具跨 vault：`vault_*` 第一期仍只作用于当前 vault，跨 vault 访问经沙箱内的 `cli_run`。
- 不支持 macOS 以外的平台的沙箱：这些平台上级别不是 `off` 时 `cli_run` 不可用（fail-closed）。

## Alex 裁决点

| # | 裁决点 | 选项 | 起草倾向 |
|---|---|---|---|
| 1 | 沙箱建不起来时的处理 | 已随 ADR 0011 同日修订落定：`cli_run` 拒绝执行，人可把沙箱切到 `off` 作为应急出口（Alex 选「B. 档位 × 沙箱两个独立设置」） | — |
| 2 | 「委托执行」拦截做不干净时（实现期触发：沙箱外已在运行的服务与宽松级别的自动执行位置拦不住；Alex 2026-12-13 重议后选「A 维持现状，如实写明限制」；送裁时 A 的原文是「维持现状，在文档里写明这个限制」，不含面板说明，见 ADR 0011 裁决记录） | A. 本环照常合入，在 ADR 0011 与面板说明里如实写「隐私保证有缺口：可经 xx 通道绕过」；B. 停下回到 Alex 重议 | B。这是隐私保证的核心前提，做不干净意味着 ADR 的不变量 1 不成立，需要你重新决定取舍 |

## Impact

- 影响的 specs：`harness`（ADDED 4）。
- 影响的代码：`src-tauri/src/harness/tools.rs` 的 spawn 点；新增沙箱规则生成模块（含按许可证要求保留署名的 Codex 基础策略）；`policy` 模块读 `grants`；`permissions_update` 扩展；vault 注册表（取其他 vault 的根）。
- 关联约束：ADR 0011 不变量 1–3；仓库根需新增 `NOTICE`（Apache-2.0 的署名要求）。

## 节点 2：归档记录（实现完成后填写）

### 归档前（五要件，2026-12-13）

1. 方案已批准：节点 1 Alex 2026-12-12「需要我裁定的 9 条都“按倾向”」；实现期裁决点 2 触发后 Alex 2026-12-13「我选择 A 维持现状，如实写明限制」（只改文档）。编排方代裁：祖先保护扩到 `/`、「vault 之间互不可见」= 不可读也不可写、Lumir 配置目录对命令整体不可读写、新增依赖 `unicode-normalization`。
2. 独立评审：`review-b`（claude-opus-5-5，非作者）r1 findings / revise（P1×3：clonefile 克隆、配置目录、未授权 vault 的 `.lumir`）→ delta1（N-P2-1 NFD）→ delta2 clean → delta3（D3-P2-1 面板说明归属）→ **delta4 clean / merge，绑定 tip `285b2996`**。报告 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/adr0011-chain/review-b-r1*.md`。
3. tasks：全部勾选；1.5（NOTICE）按「本环未派生 Codex 文件」暂缓到第 3 环，已就地写明理由。
4. 门禁与真机：见下表；证据目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/adr0011-chain/impl-add-cli-run-sandbox-dec12/`。
5. 规格对账：`openspec-archive-check` 门禁模式 PASS；`validate --all --strict` 35/35；归档跟踪队列条目唯一。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `impl-add-cli-run-sandbox-dec12` tip `285b2996`（记录提交 `e7a2dd7e`），合并 `70592f9f` |
| released | 否 | 本批不打包 |
| machine PASS | 是 | quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0，tip `b9b5382f`（`gate-quick-final-merged.log`；其后 `285b2996` 只改 ADR，docs-check 与 validate 复跑 PASS）；visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0，tip `bd3ebb97`（`gate-visual-delta1.log`；其后无界面 / 样式 / 测试改动） |
| native PASS | 是 | 933 / 254 / 916 / 75 / 231 / 930 / 931 共 7/7 PASS（`acceptance-after-delta1.log`）；933 的反向变异场景全红 |
| archived | 是 | 归档提交 `ec62090d`；`--archived` PASS（见下） |

### 归档后（2026-12-13）

- 归档提交 `ec62090d`。包装器输出：`harness: update`，`+ 4 added`，`Specs updated successfully.`；归档目录 `openspec/changes/archive/2026-12-13-add-cli-run-sandbox-dec12/`。
- 修链 1 处：`proposal.md:14` 的 `../../../docs/adr/0011-harness-sandbox-and-auto-review.md` → `../../../../docs/adr/0011-harness-sandbox-and-auto-review.md`；`openspec-links: PASS（校验 772 条相对链接，全部可达）`。
- `node scripts/openspec-archive-check.mjs --archived add-cli-run-sandbox-dec12`：`PASS（…：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`。
