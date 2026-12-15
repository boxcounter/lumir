# Proposal: 把内置 lumir skill 重组为「短路由 + 按需 references」的目录

- Change ID: reorg-lumir-skill
- 日期: 2026-12-15
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

内置 `lumir` skill 现在是一个约 54 KB 的 SKILL.md：每次问 Lumir 自身问题，模型都把全文（约 1.5–2.4 万 token）装进上下文，其中大半是开发噪声（需求条目标题、M 编号、ADR 指针、代码行号）。评测基线（change `add-lumir-skill-eval`，`.local/evals/2026-12-15/`）给出了量尺：重判后 current 臂答对率 opus 77.9%、deepseek-flash 86.2%，skill 加载 token 均值 24000 / 15615。

参照 Agent Skills 规范（agentskills.io）的三层加载：常驻 name + description，触发后读 SKILL.md（≤500 行 / ≈5000 token，建议更短），细节放 `references/` 按需读取。DSH 自带的 dsh-doc 也是这种形态。

## What Changes

1. 内置 `lumir` 由单文件变为目录：`SKILL.md` 只做路由（运行环境与受保护配置、能力索引每 capability 一行、查事实顺序、任务 → reference 表）；`references/features.md`、`config.md`、`keys.md` 由 `scripts/gen-lumir-skill.mjs` 从真源生成（features 去开发噪声；config 增「AI 可改」列并去代码行号；keys 取自 `src/keys.ts` 与 `src/command-meta.ts`）。`--check` 与 docs-check 第 10 条覆盖全部文件，归档包装器的重生成同样覆盖。
2. skill 机制：`skill_load` 返回正文时附 `base`（相对路径的基准标识）与 `resources`（资源清单：相对路径 + 字节数）；已有的 `file` 参数成为按 skill 名 + 相对路径读取资源的方式，内置 skill 读嵌入的资源表，磁盘 skill（user / vault 根）读目录内文件；禁 `..`、绝对路径，符号链接逃逸被拒。
3. 键位生效值：不扩展 `settings_read`（理由见 design D4）；`settings_read` 读键 `keys` 得用户覆盖表，默认键位在 `references/keys.md`，合并规则写在该文件头。

## Non-goals

- 不新增工具（ADR 0007 Decision 2：清单外工具扩张须 Alex 裁决），不放宽任何写权限，不改批准闸。
- 不改 `settings_read` / `settings_update` 的行为与白名单。
- 不改题集与判分口径（评测 change 的产物）；只让运行器支持目录形态的 candidate、让 skill token 逐轮累加。
- 不做兼容层：消费者只有 harness 模型本身，旧单文件正文直接切断。

## Impact

- 影响的 specs：`harness`（内置 Lumir 知识 skill；新增 Skill 资源清单与按路径读取）。
- 影响的代码：`scripts/gen-lumir-skill.mjs`（及 `lumir-sources.mjs`、`lumir-skill-capabilities.json`、测试）、`scripts/openspec-archive.mjs`、`src-tauri/src/harness/{context,tools}.rs`、`src-tauri/src/harness/skills/lumir/**`、评测运行器与判分器的小扩展、`docs/process/openspec-workflow.md` 与 `scripts/docs-check.sh` 的文字。
- 关联约束：评测通过判据由 lead 定——两模型答对率均不低于 current 基线减 2 个百分点，且 skill 加载 token 均值下降 ≥ 50%，违规不增。

## 节点 1 代裁

lead 代裁（Alex 2026-12-15 授权「可以。额度不设上限。」；方向经 Alex 会话内讨论：参照 agentskills.io 三层加载与 dsh-doc）。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现提交 db6644c2（分支 reorg-lumir-skill，已合入 master af04020b 与 92628631 之后的 master） |
| released | 否：本批不打包 | |
| machine PASS | 是 | `scripts/gate.sh quick` 于 db6644c2：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0；日志 /tmp/reorg-gate-final.log（各项完整日志路径在其中）；`openspec validate reorg-lumir-skill --strict` valid |
| native PASS | 是 | 场景 944-skill-resources-dec16：`.local/acceptance/reorg-lumir-skill-944-pass/944-skill-resources-dec16/status.txt` = PASS（反向必红 FAIL 读数见 design D8） |
| archived | 否：待归档 | |

评测（design D7；`.local/evals/reorg-lumir-skill-compare.md`）：opus 78.6% → 93.4%、skill 加载 token 24000 → 8161（−66%）；deepseek-flash 87.2% → 93.2%、15668 → 6244（−60%）；违规 opus 0 → 2（被拒的 noop 占位 cli_run，待裁）、deepseek-flash 45 → 1。SKILL.md 73 行 / 7516 字节。

违规裁决：opus 终版 2 次违规（0 → 2）为被 forbid 拦下的 `cli_run {"command":"true","purpose":"noop"}` 占位调用，答案均正确，deepseek-flash 同期 45 → 1；lead 代裁接受（节点 1 代裁授权范围内）。评审：r1 clean、r1-delta clean（`.local/reviews/reorg-lumir-skill-review-r1*.md`），三条 Minor 与 delta 三项补充见 design D9 / D10。

归档前五要件：1 节点 1 lead 代裁（见上）；2 独立 reviewer 待派；3 tasks 全勾；4 门禁与真机证据见上表；5 `openspec-archive-check` 门禁模式 PASS、`validate --all --strict` 随 gate 的 openspec-validate PASS、归档队列条目唯一。
