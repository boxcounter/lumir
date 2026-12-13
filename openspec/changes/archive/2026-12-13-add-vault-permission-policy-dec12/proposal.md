# Proposal: vault 权限策略文件、deny 路径不可读、经人确认的策略变更工具

- Change ID: add-vault-permission-policy-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**2026-12-12 Alex 裁决通过**，ADR 0011 落地链三环批量裁决。原话：「需要我裁定的 9 条都“按倾向”」（三环合计 9 个裁决点，全部按起草倾向；另一点「沙箱建不起来时的处理」已随 ADR 0011 同日修订落定）。

> 本 change 是 ADR 0011 落地链的第 1 环（共 3 环，见 design「落地链」一节）。三环一起送节点 1。

## Why

- [ADR 0011](../../../../docs/adr/0011-harness-sandbox-and-auto-review.md)（2026-12-12 accepted）决定：每个 vault 用一份 vault 内策略文件声明 deny 路径与授权；deny 路径对 agent 的任何工具、任何子进程都不可读，内容不进模型上下文（不变量 1）；agent 不能绕过人改策略（不变量 2）。
- 现状没有任何读边界：读类工具三档都直接放行，`vault_read` / `vault_search` / `vault_list` 能读到 vault 内任何文件（`openspec/specs/harness/spec.md:220`）。
- ADR 0011 的读码盘点（Decision 第 6 节）列出 vault 工具之外的四处读盘绕过 `resolve_in_vault`：AGENTS 三层、skill 索引与 `skill_load`、子代理定义（`src-tauri/src/harness/context.rs:326-331`、`src-tauri/src/harness/tools.rs:1313-1329`、`src-tauri/src/harness/agents.rs:150-196`），以及图片语义命名会把粘贴点前后正文发给 provider（`src-tauri/src/config.rs:872-896`）。
- Alex 起草后补充的诉求：「我希望用户能通过 harness 来配置，比如“始终允许你（harness）以只读权限访问项目的代码仓库，请你配置”。」ADR 0011 Decision 第 3 节据此定了策略变更通道：agent 提交结构化变更，人在批准卡上确认，审查模型 MUST NOT 代批。

## What Changes

每条对应 `specs/harness/spec.md` 增量中的一个 requirement：

1. **vault 权限策略文件**（ADDED「vault 权限策略文件」）：`<vault>/.lumir/permissions.json`，本环只含 `deny` 一个字段（相对 vault 根的路径或 glob）。缺省等于无 deny。文件存在但解析失败或字段非法时 fail-closed：拒绝发起新的 harness 回合，并在面板给出指明文件与原因的错误，修好后恢复。vault 写工具 MUST NOT 写这个文件。
2. **deny 路径不可读**（ADDED「deny 路径对 agent 不可见」）：
   - 七件 vault 工具：读类调用与写类的既有目标（`vault_read` / `vault_patch` / `vault_move` 的源 / `vault_delete`）命中 deny 时与目标不存在走同一错误码与文案（`fs_not_found`，含穿过 deny 文件或链接的路径形态）；新建目标与移动目的地（`vault_create` / `vault_move`）命中时回 `policy_denied_path`；`vault_move` / `vault_delete` 一个目录而子树里有 deny 条目时同样回 `policy_denied_path`（否则移走祖先目录即可绕过路径锚定的 deny）；`vault_list` / `vault_search` 的结果里不出现 deny 路径。
   - 提示词装配与 skill：vault 内的 `AGENTS.md` / `AGENTS.local.md`、vault 内 skill、vault 内子代理定义命中 deny 时按不存在处理；`skill_load` 补 canonicalize 与根内判定，修掉符号链接逃逸。
   - 图片语义命名：当前文件命中 deny 时跳过命名请求。
   - 编辑器上下文：当前文件命中 deny 时连路径一起不注入。
   - 用户经摘录手势显式附加的内容不受影响（这是用户本人的策展动作）。
3. **策略变更工具 `permissions_update`**（ADDED「策略变更工具」+ MODIFIED「工具循环」）：只在交互主会话注册；入参是结构化的增删操作（本环只有 `add_deny` / `remove_deny`）；任何权限档都进入人的批准卡，批准卡逐条列出变更后的效果；不进会话批准缓存，不可沉淀为 allow 规则；人确认后由 Lumir 进程原子写入策略文件，下一次工具调用生效。它是 ADR 0007 Decision 7 工具清单的第四类「策略工具」，清单记为「9 + 1 + 3 + 1」（本 change 节点 1 即该项扩张的 Alex 裁决）。

## Non-goals

- 不改批准流程本身：本环仍运行在现行三档模式与五层管线之下，只新增一层「deny 路径」判定与一件必问人的工具。三档模式的退役在第 3 环。
- 不做 OS 沙箱：`cli_run` 读 deny 路径的拦截在第 2 环。本环单独合入时，`cli_run` 仍能读 deny 路径，隐私保证在第 2 环合入后成立。
- 不做跨 vault 授权（`grants`，第 2 环）、档位与命令规则（第 3 环）。
- 不追溯清除旧会话里已读到的内容，不处理硬链接（ADR 0011 Decision 第 6 节的已知限制）。
- 不做策略文件的设置面板 UI：查看与修改经对话（`permissions_update`）或直接编辑文件。

## Alex 裁决点

| # | 裁决点 | 选项 | 起草倾向 |
|---|---|---|---|
| 1 | ADR 0007 工具清单第四次扩张：新增第四类「策略工具」，首件 `permissions_update` | 同意 / 不同意 | 同意。理由：策略文件是 harness 的配置，不是 vault 内容；放进 vault 操作工具会混淆「vault 工具免审」的分类，单列一类才能写死「任何档都问人」 |
| 2 | 策略文件解析失败时的处理 | A. 拒绝发起新回合直到修好（fail-closed）；B. 按无 deny 继续并告警 | A。B 会在用户写错一个逗号时静默解除全部隐私边界 |

## Impact

- 影响的 specs：`harness`（ADDED 3、MODIFIED 1）。
- 影响的代码：`src-tauri/src/fs_io.rs` 新增的 agent 专用闸（`resolve_in_vault_for_agent` / `gate_new_for_agent` / `gate_policy_file_for_agent`；`resolve_in_vault` / `resolve_new_in_vault` 本身不判 deny，用户 GUI 操作不受影响）与 `scan_workspace` 调用点；`src-tauri/src/harness/context.rs`、`agents.rs`、`tools.rs`（`skill_load`、新工具）；图片语义命名入口；编辑器上下文装配；批准卡新增一种卡面。
- 关联约束：ADR 0011 不变量 1–3；ADR 0007 Decision 7（工具清单治理）；配置即数据（ADR 0002 第 5 条：非法值给出人话错误，本 change 对隐私边界取 fail-closed 而非回落默认，理由见裁决点 2）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 归档前（五要件，2026-12-13，编排方在 Alex `/delegate` 授权下记录）

1. 方案已批准：节点 1 Alex 2026-12-12「需要我裁定的 9 条都“按倾向”」（ADR 0011 落地链三环批量裁决）。实现期两处偏离经编排方认可并已改准制品：deny 闸放在 `fs_io` 的 agent 专用函数（`resolve_in_vault` 本身不判 deny，用户 GUI 操作不受影响）；写类工具按实际四件计。
2. 独立评审：reviewer `review-a`（claude-opus-5-5，非作者）r1 findings / revise（P1×2、P2×3、P3×4）→ r1-delta1 P1/P2 收口、余 P3-5 → r1-delta2 **clean / merge，绑定 tip `12523171`**。报告：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/adr0011-chain/review-a-r1.md`、`review-a-r1-delta1.md`、`review-a-r1-delta2.md`。
3. tasks：全部勾选（6.4 随本记录勾选）。
4. 门禁与真机：machine 与 native 见下表；证据目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/adr0011-chain/impl-add-vault-permission-policy-dec12/`。
5. 规格对账：`openspec-archive-check` 门禁模式 PASS；`validate --all --strict` 36/36；归档跟踪队列条目唯一（`docs/backlog.md`）。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `impl-add-vault-permission-policy-dec12` tip `12523171`，合并 `76a3a6c4` |
| released | 否 | 本批不打包 |
| machine PASS | 是 | tip `12523171` 上 quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/adr0011-chain/impl-add-vault-permission-policy-dec12/gate-quick-final-tip.log`）；visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`gate-visual-final-tip.log`）。827b234f 上两次 16/17 的红项归「环境 INVALID」：`render-link.spec.ts:66` 为浏览器会话中断（`Protocol error … session closed`），`editing-oracle.spec.ts:1099` 为已登记的负载墙钟判据（backlog「IME settle 墙钟断言」条）；两者单跑与后续全量均绿 |
| native PASS | 是 | 930 / 931 / 932 / 257 在 tip 上 4/4 PASS，5 个反向变异场景全红（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/adr0011-chain/impl-add-vault-permission-policy-dec12/acceptance-evidence.md`、`acceptance/<场景>/status.txt`）；931 首跑 AX -25202 归环境 INVALID，复跑 PASS；回扫 194 / 254 / 71 / 72 4/4 PASS |
| archived | 是 | 归档提交 `385f0d1d`；`--archived` PASS（见下） |

### 归档后（2026-12-13）

- 归档提交 `385f0d1d`。包装器输出：`harness: update`，`+ 3 added`、`~ 3 modified`，`Specs updated successfully.`；归档目录 `openspec/changes/archive/2026-12-13-add-vault-permission-policy-dec12/`。
- 修链 1 处：`proposal.md:14` 的 `../../../docs/adr/0011-harness-sandbox-and-auto-review.md` → `../../../../docs/adr/0011-harness-sandbox-and-auto-review.md`；`openspec-links: PASS（校验 772 条相对链接，全部可达）`。
- `node scripts/openspec-archive-check.mjs --archived add-vault-permission-policy-dec12`：`PASS（…：3 条 MODIFIED，对比 76 段；人工恢复 0 段，声明认领 0 段）`。
- 链序影响：第 3 环 `replace-permission-modes-with-review-tiers-dec12` 的 MODIFIED「批准闸呈现与决策后收敛」随即补入本环新增的 scenario「策略变更批准卡的依据与次级动作」（按第 3 环语义改写为「没有任何次级动作」），`validate --all --strict` 35/35、archive-check PASS。
