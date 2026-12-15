# Proposal: Harness 内置 Lumir 自身知识与配置操作——能力索引 skill + 设置工具 + AI 入口纪律

- Change ID: add-harness-self-knowledge
- 日期: 2026-12-15
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **方向裁决留痕（2026-12-15，Alex 逐字，会话内）**
>
> 知识层与操作层「两者都需要。都是必备的。」；知识载体「选择 skill，因为按需加载」；
> 范围扩到「AI 入口纪律 + 门禁」：「同意。」；配置写入「现在就做。」（未分期）。

## Why

**问题形态**：Lumir 的功能开发出来后，harness 里的模型不知道它存在、也不知道怎么用，于是用户必须先学习才用得好。
已发生的实例：cron 工具上线前后，请 harness 建定时任务，模型按通用知识手搓系统级调度——它不知道 Lumir 有调度能力。
现行补法是给 cron 单独写一段常驻 prompt（`src-tauri/src/harness/prompts/cron-reference.md`），这是逐功能打补丁，第 N 个功能会重演。

**现状盘点（2026-12-15 读源码）**：

| 面 | 模型的入口 | 缺口 |
|---|---|---|
| vault 文件、cron、权限、网页、子代理、Skill | 有 tool + 描述；cron 另有常驻段 | 无 |
| `config.json` 全部用户配置（[config-reference](../../../../docs/specs/config-reference.md) §1 的 11 张表） | **无**：harness 代码里不出现配置文件路径；文件工具只到 vault 内 | 不知道键、不知道含义、改不了 |
| openspec 32 个 capability 中约 25 个编辑器 / 界面能力（键位命令、wikilink、quick open、多标签、分栏、大纲等） | **无** | 用户问「能不能 / 怎么做」时只能猜 |
| 模型所处环境（审批档位、沙箱级别的含义） | 仅 `permissions_update` 描述里零散提及 | 无整体说明 |

**根因**：模型「用不上某功能」有三类成因，解法不同——(a) 没有可调用的工具；(b) 有工具但模型偏好训练分布里的通用路径；(c) 功能是配置或 UI 行为，需要的是知识。现行机制只覆盖 (a)(b) 的个案，且没有任何制度保证新功能带着模型入口上线。

## What Changes

1. **内置 `lumir` skill（知识层）**：新增第三个 Skill 来源「内置」，编译期嵌入、优先级最低（vault-wide、user-wide 同名可覆盖）。
   - 常驻部分只有它的 name + description，即既有 Skill 索引机制，description 写成能力索引：「凡涉及 Lumir 自身的功能、配置、快捷键、行为边界的问题，先 skill_load lumir」。
   - 正文按需加载，读者是模型不是用户：功能清单（每个 capability 一段：做什么、怎么触发、边界）+ 配置键表（键、类型、取值、生效时机）+ 环境说明（档位、沙箱、cron 边界）。
   - 正文**由生成脚本从真源产出**：配置键表取自 `docs/specs/config-reference.md`，功能段取自 `openspec/specs/*/spec.md`；不手写第二份说明，防止和实现脱节后模型自信答错。
2. **`settings_update` 工具（操作层）**：模型修改 `config.json` 的唯一途径，形态对齐 `permissions_update`：
   - 只在交互发送路径注册；cron 运行与子代理拿不到。
   - 每次调用弹批准卡逐条展示「键：旧值 → 新值」，用户可拒绝。
   - 写入复用设置面既有的写通道（`settings::apply_at` / `config::update_json_atomic_strict` 同一把锁、同一校验源 `config::validate_value`），不另写校验。
   - 按**键白名单**开放；回执写明生效时机（多数键「启动装载读一次」，需重启的要说重启）。
   - 另配只读的 `settings_read`：返回生效值与文件值，密钥只回末 4 位（沿用设置面口径）。
3. **常驻 prompt 瘦身**：`cron-reference.md` 中与工具描述重复的条目删除，只保留需常驻的护栏（禁止用 `cli_run` 手搓系统级调度、`notice` 原样转达）；新增一条通用护栏：「Lumir 自身有对应能力时，不用通用手段（手改配置文件、系统调度、外部脚本）绕过」。
4. **AI 入口纪律 + 门禁**：
   - 纪律：新功能 mission 的 tasks 必须附带「AI 入口」一项（tool、或 skill 正文更新，至少其一），与「新增/更新验收场景」同级。
   - 门禁：`scripts/docs-check.sh` 新增两项——(i) skill 正文与生成脚本输出逐字一致（漂移即红）；(ii) 每个 `openspec/specs/<capability>` 在索引中有条目，或在显式豁免清单里写明理由（如 `perf-measurement` 这类与用户无关的）。

## Non-goals

- 不让模型写 provider 的 `api_key` 与 `harness.web_access.tavily.api_key`（密钥只由用户在设置面板输入）。
- 不让模型改 `cron.tasks`（已有专用工具）、`keys` 之外的键位实现、`.lumir/permissions.json`（已有 `permissions_update`）。
- 不做面向用户的帮助文档 / 新手引导；知识只给模型读。
- 不做运行期热重载；需要重启才生效的键只在回执里说明。
- 不改既有 Skill 发现的两个根与覆盖规则，只在其下追加「内置」一层。

## 节点 1 裁决（2026-12-15，Alex 逐字，会话内）

1. 安全相关键（`harness.review.*`、`harness.web_access.approval`、`harness.subagents.enabled`）：「不开放」，并要求「在用户请求做这些事情时告诉他需要手工改，因为什么什么」，防止日后被当成 bug。
   - 落法：受保护键是**代码里的一张表**（键模式 + 理由 + 手工修改入口），三处消费同一张表、不另写：
     - `settings_update` 命中即整笔拒绝，回执 `settings_key_protected` 携带该键的理由与入口原文，模型 MUST 原样转达（同 cron `notice` 纪律）；
     - `lumir` skill 正文的「受保护配置」节由生成脚本从这张表产出；
     - spec 场景把「拒绝 + 说明理由」写成合同，届时是设计行为、不是 bug。
   - 首批理由口径：审查模型在 review 档代用户批准操作，由 AI 改它等于 AI 改自己的审批者；网页审批与子代理开关同理，属于约束 AI 自身的开关。入口：设置面板对应分区或手编 `config.json`。
   - 密钥（provider `api_key`、`tavily.api_key`）与 providers 结构并入同一张表，理由「密钥只由用户输入」。
2. 首批白名单：「采纳。」——`editor.*`、`ui.*`、`vault.ignore` / `vault.rule_files`、`keys`、`log.level`、`harness.*_naming.*`、`harness.subagents.*`（除 `enabled`）、`harness.web_access.*`（除 `approval` 与密钥）、已配置 provider 的生效模型切换。永不开放：`version`、`last_vault`、`cron.tasks`。
   - 注：原倾向里的 `harness.review.*` 按第 1 点改为受保护。
3. skill 正文入库：「采纳你的倾向。」——生成物提交在 `src-tauri/src/harness/skills/lumir/SKILL.md`，编译期嵌入，门禁比对漂移。

## Impact

- 代码：`src-tauri/src/harness/{context.rs,tools.rs,run.rs,permissions.rs}`、`src-tauri/src/settings.rs`（暴露给工具的入口）、Skill 发现（追加内置层）、前端批准卡（新增设置变更卡形态）。
- 规格：`harness`（内置 skill、两件新工具、常驻段）、`settings`（工具写通道与白名单）、`harness-tool-evaluation`（如该 spec 收工具清单）。
- 流程：`AGENTS.md` 或 `docs/process/openspec-workflow.md` 增 AI 入口一条（硬规则修订须 Alex 过目）；`scripts/docs-check.sh` 增两项门禁。
- 验收：真机场景至少三条——「帮我建个每天的提醒」走 cron 工具不手搓；「把字号调到 18」走 `settings_update` 且批准卡显示旧值→新值；「Lumir 怎么快速打开文件」先加载 lumir skill 再答出实际快捷键。

## 节点 2 归档记录

机器 + 独立评审放行（openspec-workflow「节点 2」五要件）：

1. 方案已批准：节点 1 裁决见上「节点 1 裁决」节（2026-12-15）；实现期无扩 scope（偏离 8 处经评审判可接受）。
2. 独立评审：r1 needs-changes（绑 8a8b02c4）→ r1-delta clean-with-nits（绑 53086a7f）→ merge-delta clean（绑 2cf2acb2）；其后 90485a69 纯注释、6e3f4333 / 41d65872 只并入 master 的 CI 与文档提交（无冲突）。评审文件：`.local/reviews/add-harness-self-knowledge-review-{r1,r1-delta,merge-delta}.md`。
3. tasks：15/15 勾选。
4. 门禁与真机：tip 6e3f4333 上 `GATE RESULT: 15/15 PASS（SKIP 1，沿用 0）` 退出码 0（quick）、`GATE RESULT: 17/17 PASS（SKIP 1，沿用 0）` 退出码 0（visual），SKIP 为 tsc-visual 本地依赖未装；native PASS：场景 940–942 3/3，证据 `.local/acceptance/2026-12-15-add-harness-self-knowledge/`；真实 provider 抽样 3/3 PASS，同目录 `real-provider-sampling/`。
5. 规格对账：`openspec-archive-check.mjs` 门禁模式 PASS（worker 报告，合并 master 后）；`validate --strict` PASS；归档跟踪队列条目唯一。

状态分列：implemented 41d65872（master）；released 否：本批不打包；machine PASS 见第 4 条；native PASS 见第 4 条；archived 见下。

### 归档后

- 归档提交 f34703e8；包装器输出「Change 'add-harness-self-knowledge' archived as '2026-12-15-add-harness-self-knowledge'.」；归档后修链 1 处：proposal.md:23 `../../../docs/specs/config-reference.md → ../../../../docs/specs/config-reference.md`。
- `--archived add-harness-self-knowledge`：PASS（2026-12-15）。
- 归档把两条 ADDED 并入 living spec，lumir skill 真源随之变化，docs-check 第 10 条判红；已重新生成 SKILL.md（+4 行），master 上 `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）` 退出码 0。
- archived：是。
