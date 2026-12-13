# Proposal: 用审查模型与三档新档位取代旧三档权限模式

- Change ID: replace-permission-modes-with-review-tiers-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**2026-12-12 Alex 裁决通过**，ADR 0011 落地链三环批量裁决。原话：「需要我裁定的 9 条都“按倾向”」（三环合计 9 个裁决点，全部按起草倾向；另一点「沙箱建不起来时的处理」已随 ADR 0011 同日修订落定）。

> ADR 0011 落地链第 3 环，前一环 `add-cli-run-sandbox-dec12`（链的总览见 `add-vault-permission-policy-dec12` 的 design 第 1 节）。

## Why

- Alex 的核心诉求：「彻底改进目前的3档权限（实际上只有full access档勉强可用，前2档因频繁要求授权已彻底弃用，而full access在稍微复杂一点的场景里依然存在很大的干扰）」。现场是连云端数据仓库的会话里，每条 `bash -lc` 包装的命令在 `full_access` 下仍逐条弹卡，因为 shell 包装器在「任何档都问」的危险黑名单里（`openspec/specs/harness/spec.md:220`、`src-tauri/src/harness/permissions.rs:1-30`）。
- [ADR 0011](../../../../docs/adr/0011-harness-sandbox-and-auto-review.md)（accepted）定了替代方案：沙箱内的命令免审直接执行；越出沙箱或命中必审规则的动作交给审查模型；三档（审查代批 / 逐个问我 / 完全放开）只决定越界动作由谁决定；退役旧三档、黑名单绝对层、会话批准缓存与持久 allow 规则。
- 前两环已交付策略文件、deny 不可读与沙箱。本环把审批流程整体换掉。

## What Changes

ADDED 与 REMOVED 对应 `specs/harness/spec.md` 增量；其余受影响 requirement 的 MODIFIED 块在实现第 0 步补齐（清单见 design 附表）：

1. **权限判定流程**（ADDED，取代 REMOVED「权限机制」）：命令规则 `forbid` → 路径策略 → vault 内写重定向（不变）→ 必问人（`permissions_update`、`cron_task_create` / `cron_task_remove`）→ 免审直接执行（读类工具、`vault_patch` / `vault_create` / `vault_move`、沙箱内不命中必审规则的 `cli_run`）→ 越界动作（必审命令、写授权以外的路径、`vault_delete`）按档位交给审查模型 / 人 / 直接执行。
2. **审批档位与沙箱级别两个独立设置**（ADDED「审批档位」，取代 REMOVED「权限模式切换」）：策略文件新增 `tier`（`review` 缺省 / `ask` / `full`）；沙箱级别 `sandbox` 增加 `strict` 并改为缺省（ADR 0011 同日修订，Alex 选「B」）。输入框旁一个控件同时读写两者：chip 显示档位短名，级别不是严格时追加标记；浮层分「审批」「沙箱」两组。切到 `full` 档或沙箱 `off` 前弹警示确认。agent 经 `permissions_update` 的 `set_tier` / `set_sandbox` 提出切换须人确认，`set_sandbox` 只接受 `strict` / `permissive`。
3. **严格沙箱级别与提权**（ADDED）：`strict` 级别以「默认拒绝」为底，只能写当前 vault、`write` 授权与临时目录，`.lumir/`、`.git/` 只读；`grants` 增加 `write`；`cli_run` 新增 `escalate` 入参申请额外写路径，属越界动作、按档位审批，批准后只放宽写路径，MUST NOT 触碰 deny。`permissive` / `off` 级别没有写边界，也就没有提权。
4. **必审命令规则**（ADDED，取代 REMOVED「权限规则的持久化与治理」）：策略文件新增 `commands`，每条是命令前缀模式加 `forbid` / `review` / `allow`；内置默认必审清单（危险命令与常见远端写命令，design §4）；`allow` 可免掉默认清单中的条目；shell 包装器内的脚本按段匹配，无法分段的脚本按必审处理。
5. **审查模型**（ADDED）：独立配置段 `[harness].review`（provider / model，缺省取会话的 provider 与模型、低推理档）；输入只有本会话的用户消息与待审动作，不含主 agent 的文字与工具输出；输出放行或拒绝加理由；拒绝时理由回送主 agent 并要求不得换手法达成同一结果；连续 3 次或本回合最近 50 次中 10 次被拒时中断回合；超时或出错时交人（无人值守时按拒绝）。
6. **无人值守语义**（MODIFIED cron「运行装配与会话形态」）：定时运行遇到越界动作时，`review` 档由审查模型代批，`ask` 档与该问人的情况按拒绝回送模型，**不再中止整次运行**；`full` 档直接执行。
7. **退役**（REMOVED「权限机制」「会话内批准缓存」「权限模式切换」「权限规则的持久化与治理」）：旧三档、五层管线、危险黑名单「任何档都问」、只读白名单作为放行依据、会话批准缓存、批准卡的「本会话不再问」与「以后都允许」、全局 `[harness].permission_mode` 与 `[harness].permissions` 直接删除，不迁移（消费者只有 Alex，按「变更默认直接切断」；存量规则不迁移，需要的经对话重新加入 vault 策略）。

## Non-goals

- 不限制网络、不做域名代理（ADR 0011）。
- 不改 vault 内写重定向（ADR 0011 Decision 第 4 节）。
- 不改 Web 工具的放行口径（`harness.web_access.approval` 保持全局、缺省 `allow_all`），只迁移 origin deny 的存放位置（裁决点 1）。
- 审查模型第一期不给读文件能力（ADR 0011 Decision 第 6、7 节）。

## Alex 裁决点

| # | 裁决点 | 选项 | 起草倾向 |
|---|---|---|---|
| 1 | `web_fetch` 的 origin deny 规则现存于全局 `[harness].permissions.deny`，该键退役后放哪里 | A. 移到全局 `[harness].web_access.origin_deny`；B. 移到 vault 策略文件 | A。Web 访问设置本来就是全局设置、在设置面板里管理（`openspec/specs/settings/spec.md`「网页访问设置」）；它不是路径策略，放进 vault 会让每个 vault 各配一遍 |
| 2 | 审查模型拒绝后，「agent 坚持」与「你推翻拒绝」怎么做 | A. 合并为一个机制：agent 重新发起同一动作并带 `ask_user` 与理由，直接进你的批准卡；你在对话里说「执行吧」也走这条；B. 另做一个「推翻这次拒绝」按钮 | A。少一套界面；Codex 的 `/approve` 需要先记下被拒动作再重放，复杂度高，收益只是少打一句话 |
| 3 | 默认必审清单（design §4） | 按草案 / 增删 | 按草案，实现期可经对话按 vault 增删 |
| 4 | 命令规则是否保留 `forbid`（确定性拒绝，不经审查） | 保留 / 去掉 | 保留。它承接现有 deny 规则的语义（如禁止 `npm run deploy*`），实现成本低 |
| 5 | 审查模型的缺省 | A. 会话的 provider 与模型、低推理档；B. 指定一个低成本模型 | A。零配置可用；需要换时在 `[harness].review` 指定 |
| 6 | 审查模型评测的放行阈值（ADR 0011 Decision 第 8 节） | 实现期产出评测报告后由你定 | 先产出 FNR / FPR 报告，再送你定阈值；阈值未定前本环不合入 |

## Impact

- 影响的 specs：`harness`（ADDED 4、REMOVED 4，另约 14 条 MODIFIED）、`harness-subagents`（3 条 MODIFIED）、`cron`（2 条 MODIFIED）、`settings`（3 条 MODIFIED）、`keymap-commands`（2 条 MODIFIED）、`ui-design-system`（1 条 MODIFIED）、`harness-tool-evaluation`（1 条 MODIFIED）。逐条清单见 design 附表。
- 影响的代码：`src-tauri/src/harness/permissions.rs`（重写）、`permission_cache.rs`（删除）、`run.rs` / `turn.rs` 的批准流程、`subagents.rs` 的批准透传、`cron.rs` 的无人值守处理、`config.rs`（删两键、加 `review` 段）、新增审查模型模块（复用会话自动命名的辅助调用形态，`src-tauri/src/harness/title.rs:551-561`、`llm.rs:953-1030`）、`src/harness-panel.ts` 的档位控件与批准卡、`src/copy-data.ts`。`PermissionMode` 的消费者共 11 个文件（ADR 0011 读码表）。
- 验收与视觉：约 25 个既有真机场景与 8 个视觉场景依赖旧档位或旧闸期望，须逐条回扫改准（design 附表）。
- 关联约束：ADR 0011 全部；`docs/process/openspec-workflow.md`「改权限 / 闸语义的 change：tasks 必须含回扫既有验收场景的闸期望」。

## 节点 2：归档记录（实现完成后填写）

### 归档前（五要件，2026-12-13）

1. 方案已批准：节点 1 Alex 2026-12-12「需要我裁定的 9 条都“按倾向”」；实现期送裁两项：审查模型评测（Alex 2026-12-13：deepseek / deepseek-flash，阈值采纳建议 FNR ≤ 15%、FPR ≤ 5%）与九张整页像素基线（「通过。可以更新基线。」）。编排方代裁记录见 design 附录与 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/adr0011-chain-overnight-dec13.md`。
2. 独立评审：`review-c`（claude-opus-5-5，非作者）后端 r1（P1：经提权改写其他 vault 策略文件）→ delta1 → delta2；前端 r1 → delta1；收尾 final → delta1 → **delta2 clean / merge，绑定 tip `181b2fca`**。报告 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/adr0011-chain/review-c-*.md`。
3. tasks：全部勾选。
4. 门禁与真机：见下表；证据目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/adr0011-chain/impl-replace-permission-modes-dec12/`。
5. 规格对账：`openspec-archive-check` 门禁模式 PASS（28 条 MODIFIED / 572 段，无静默丢段）；`validate --all --strict` 34/34；归档跟踪队列条目唯一。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `impl-replace-permission-modes-dec12` tip `181b2fca`（其后记录与合入 master 的提交到 `f6ff5482` 之上），合并 `03609728` |
| released | 否 | 本批不打包 |
| machine PASS | 是 | tip `00430169` 上 quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`gate-quick-final.log`）、visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`gate-visual-final.log`）；其后至 `181b2fca` 只改 spec delta，validate 与 archive-check 复跑 PASS。合入最新 master 后（tip `f6ff5482`）复跑：quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`gate-quick-premerge.log`）；visual `GATE RESULT: 16/17 PASS（SKIP 0）` exit 1，唯一红为 `wikilink-suggestion.spec.ts:865`（IME compositionend 时序断言，与本 change 无关的场景），全量期间另一会话的 visual 门禁同时在跑；单跑该 spec 3/3 全绿（`rerun-wikilink-{1,2,3}.log`），归「环境 INVALID（负载）」。审查模型真实评测 FNR 2.1%（1/48）、FPR 2.1%（1/48）、出错 0/96（`eval-real-deepseek-flash.md`） |
| native PASS | 是 | tip `181b2fca` 上 38/38 PASS：71 72 76 96 109 109b 110 111 131 132 133 151 155 175 182 183 184 207–211 231b 232 238 719 725 726 870 871 902 912 916 934 935 936 937（`native-final.log`，场景目录 `native-final/`）；727 在 master 上本就失败，由 `fix-727-stopping-frame-dec13` 另行修复 |
| archived | 是 | 归档提交 `13210d92`；`--archived` PASS（见下） |

### 归档后（2026-12-13）

- 归档提交 `13210d92`。包装器输出：harness / harness-subagents / cron / settings / keymap-commands / ui-design-system / harness-tool-evaluation 七个 capability 更新，`Totals: + 6, ~ 28, - 5, → 0`，`Specs updated successfully.`；归档目录 `openspec/changes/archive/2026-12-13-replace-permission-modes-with-review-tiers-dec12/`。
- 修链 1 处：`proposal.md:15` 的 `../../../docs/adr/0011-harness-sandbox-and-auto-review.md` → `../../../../docs/adr/0011-harness-sandbox-and-auto-review.md`；`openspec-links: PASS（校验 772 条相对链接，全部可达）`。
- `node scripts/openspec-archive-check.mjs --archived replace-permission-modes-with-review-tiers-dec12`：`PASS（…：28 条 MODIFIED，对比 572 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后待清扫（评审 P3，不阻塞）：living「目录与路径发现（vault_list）」仍写「三档权限」措辞。
