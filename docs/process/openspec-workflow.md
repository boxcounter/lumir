# OpenSpec 流程：提案 → 评审 → 实现 → 归档

目录结构与命令速查见 [openspec/README.md](../../openspec/README.md)。本文只写现行流程约定（来历见 git 历史与 [ADR 0020](../adr/0020-infra-health-principles.md)）。

## 全流程

```
起草 change ──► validate --all --strict ──► 【节点 1：提案评审（仅新行为 / 产品语义 / 多种合理修法 / 单向门）】
                                                 │ 通过（确定性单解缺陷免节点 1）
实现（勾选 tasks）◄───────────────────────────────┘
        │
        ▼
gate.sh 对应档 + 独立 reviewer clean/merge ──► 【节点 2：归档放行（默认机器 + 独立评审，不找 Alex）】
        │ 五要件齐
node scripts/openspec-archive.mjs <id>（并入 living spec + 修链 + 重生 lumir skill）
        │
        ▼
提交归档结果 ──► node scripts/openspec-archive-check.mjs --archived <id> PASS
```

## 评审节点

| 节点 | 时机 | 谁放行 | 判据 |
|---|---|---|---|
| 1. 提案评审 | 实现开始前 | Alex（或在已明确授权的同类范围内自决） | 新行为、产品语义、范围变化、5 类单向门（见 [AGENTS.md](../../AGENTS.md)「何时找 Alex」）、或存在两种以上合理修法的缺陷必须经节点 1；确定性、单解、不改产品设定的缺陷修复与合同补记免节点 1，做完按批告知 |
| 2. 归档放行 | 实现完成、归档前 | 编排方（默认不找 Alex） | 下文「节点 2 五要件」全满足即归档；命中例外类别才送 Alex |

## 节点 2：归档放行与五要件

**五要件（归档前缺一不可，均需可 `ls` / 可复跑证据）：**

1. **方案已批准**：节点 1 批准原话及适用范围；批量授权另附出处和覆盖本项的依据；免节点 1 的确定性单解缺陷注明所依据的现行合同；实施期未扩 scope。
2. **独立 reviewer 结论 clean / merge**：非作者评审，结论 `clean`（无 P1 / P2）且建议 `merge`，绑定当前分支 tip。
3. **tasks 完成或有放弃理由**：`tasks.md` 全部勾选；未勾项就地写放弃理由。
4. **门禁与真机证据通过**：对应档 `scripts/gate.sh` 与声明的真机场景 PASS；证据落 `.local/`（不落 worktree）。
5. **规格对账无丢段**：核对任务、增量和实现三者一致，不一致不得归档。`scripts/openspec-archive-check.mjs` 与 `openspec validate --all --strict` 均 PASS。

**必须找 Alex 的例外类别（命中任一即停）：**

- 价值 / 行为裁决未决（含实施期新增行为）；
- 命中单向门或影响面升级（推倒既有设定 / 逻辑 / 实现，见 [AGENTS.md](../../AGENTS.md)「何时找 Alex」）；
- 评审异常（无法收口、tip 不符、可信度疑点）或只有 Alex 能补的证据缺口。普通门禁或真机失败由编排方负责定位、修复和复验，不送裁，不放行。
- 注：实现后的视觉基线变化不再作为归档阻塞例外，按 [tests/visual/README.md](../../tests/visual/README.md#更新基线) 由 agent 核对后更新并按批告知。

**归档后的强制完成步骤（缺一步不算完成）：**

1. 运行 `node scripts/openspec-archive.mjs <change-id>`（调用 `openspec@1.12.0 archive --yes`、最小修链、重跑 `scripts/openspec-links.sh`、重生成 `src-tauri/src/harness/skills/lumir/` 并 `--check`）。
2. 提交归档目录、更新后的 `openspec/specs/**` 与重生成的 `lumir` skill 目录。
3. 运行 `node scripts/openspec-archive-check.mjs --archived <change-id>` 并取得 `PASS`（脚本用 `git log` 定位归档提交，未提交前必红）。不 PASS 则补回缺失段落并复跑至 PASS。

**状态分列与失败归类：**

- `node scripts/openspec-archive-check.mjs --change <id>` 生成归档前五态和五要件，提交后由 `--archived <id>` 生成终态。proposal 仅留一行命令指针。任务进度、规格对账和归档提交由脚本填入；「待核」不是 PASS。编排方将输出与外部证据一起存入批次报告：授权或合同依据、独立评审与 tip、未勾项理由、严格校验和任务对账、实现提交、发布版本或否、`GATE RESULT` 原文及退出码、真机场景与 `.local/acceptance/` 指针或不适用原因。已清理的证据标「归档记录报告 PASS（原证据已清理，当前不可复核）」。
- 失败与 finding 归 4 类：**产品缺陷**（计入失败轮数）、**测试 oracle 缺陷**、**环境 INVALID**、**需求或视觉迭代**（后三类不计产品 FAIL）。

**归档节奏：**

- 改同一条 requirement 的有序链一次批量裁决、按 delta 基线顺序串行归档（每环提交并 `--archived` PASS 后再归档下一环）。
- 合并依赖按真实改动文件集交集判（`git diff --name-only`），不按宽泛 glob；材料在场不构成阻塞。
- ADR 0004 第 4 条承诺的 OpenSpec 复盘已由 2027-01-02 基建体检完成，结论见 [ADR 0020](../adr/0020-infra-health-principles.md)。

## 制品清单与轻流程

| 档位 | 适用范围 | 必填制品 |
|---|---|---|
| **全流程** | 新行为、产品语义变更、多模块结构调整 | `proposal.md`、`tasks.md`、`specs/<cap>/spec.md`（零行为变更用 `.openspec.yaml` 声明 `skip_specs: true`）；技术复杂或有原型时必填 `design.md` |
| **轻流程**（小修） | 不改行为边界、现行合同可判且只有一种合理修法的小修；拿不准走全流程 | `proposal.md` 顶格写 `Flow: light`（目标 ≤ 60 行：问题、根因、改法、验证命令与结果）+ `tasks.md`；不写 `design.md`；不改合同用 `.openspec.yaml` 声明 `skip_specs: true`，不带任何增量；需改合同文字也不得有 `ADDED Requirements` |

- **新功能任务必填项**：`tasks.md` 含「新增 / 更新验收场景」与「AI 入口」（新工具或重跑 `scripts/gen-lumir-skill.mjs`，无关 capability 进 `scripts/lumir-skill-exempt.json` 并写理由）。
- **改权限 / 闸语义**：`tasks.md` 必含「全量回扫既有验收场景里对该闸的期望」。
- **MODIFIED 短补丁**：在 `specs/<cap>/patch.json` 写数组，例如 `[ {"requirement":"现行标题", "before":"系统 SHALL 返回旧值。", "after":"系统 SHALL 返回新值。"} ]`。原文可为一句、段或场景（换行用 `\n`），须在同一需求正文内唯一，多处不能重叠。运行 `node scripts/openspec-archive.mjs --expand <id>` 生成完整 `spec.md` **再**严格校验、评审，一并提交两文件。归档前重新计算核对，漂移则重新展开并复核。`openspec@1.12.0` 校验时就要求保留场景，归档时整块替换。
- 同一 capability 涉及混合操作、场景改名或有意删段时直接写完整增量，不混用补丁。确属删除的段落须在 delta 首个 `## ` 前写 `> 归档对账声明：删除「<8字以上原样片段>」`。活跃期不得提前改写 living spec（除非编排方显式授权）。
- **换场景名**：`openspec@1.12.0` 不许 MODIFIED 删 / 改场景名；需用 `RENAMED` 腾临时名 → `REMOVED` 临时名 → `ADDED` 原名整条新文本。
- **断言现状**：断言「现状是什么」时必须读整条 requirement 并 `rg` 最新相关 change；改设定后同步清扫旧表述与旧注释。

## 有原型时的设计合同

- 大的 UX 改动先出高保真可交互原型（放在 `design/prototypes/`，实现落地即删）。
- **原型控制面板**：交互原型内置可点击控制面板（切屏 / 切主题全可达），不要求人手改 URL query；query 参数保留作深链，截图脚本用显式参数（如 `&panel=0`）关面板。
- `design.md` 必填「视觉保真」节：布局节奏、卡片 / 气泡样式、字层级、各状态样式，禁止写「沿用既有设计系统」打发。验收以并排截图观感一致为准，reviewer 出 verdict 前须做对照。

## 人工步骤声明

活跃 change 的 `tasks.md` 含真机类任务时，须含 `## 人工步骤` 段（每项写时点 `<开工即申请 | Alex 在场时 | 发布前>` 与对应任务号，无则写 `- 无：<理由>`）。开工跑 `node scripts/acceptance/preflight-human-steps.mjs --tasks <tasks.md>` 核对；机器判据在 `scripts/human-steps-check.mjs`（随 `docs-check.sh` 跑）。

## AI agent 操作与批次收尾

1. **分支与 worktree**：在独立分支 / worktree 提交；规划分支 slug 先核对历史分支；合并后用 `git worktree remove` 清理本任务工作树。仅在确认残留全为忽略的构建产物时可加 `--force`；有未提交工作或归属不明则保留。Alex 正审阅的路径须保持有效至看完；批次收尾 `git push origin master` 并按 [ADR 0017](../adr/0017-ci-observation.md) 跟进远端 CI 到终态。
2. **新断言反向必红**：每条新增或修改的断言先用必红输入实测 FAIL，恢复后 PASS，两次读数落进 `.local/` 证据。
3. **验证节奏**：先跑定向用例，候选稳定后跑本次要求的最高档 `scripts/gate.sh`；不重复跑已被该档包含的低档。
4. **修复类 PR 同批删 backlog**：收掉既有 backlog 条目时在同一提交删除 `docs/backlog.md` 对应行，reviewer 合并前核对。
5. **归档队列与 backlog**：`node scripts/openspec-archive-check.mjs` 从 `openspec/changes/` 直接列出 tasks 全勾的活跃项，不再登记 backlog，未勾但有放弃理由的按五要件另核。`scripts/backlog-check.mjs` 保留出口、指针和 80 行上限检查；超 30 天逐项提示，每月复核。
6. **复发对账**：踩到 `REVIEW.md` 已有（含已删）条目时，优先把防线往机器门禁 / 测试搬，不只补文字。
7. **版本与打包**：需要发布安装包时以 [release.md](release.md) 为准。

## 撤回（withdrawn）

放弃未实现的 change：移至 `openspec/changes/archive/<日期>-withdrawn-<change-id>/`；在 `proposal.md` 头部写撤回记录（日期、原因、承接方与遗留项）；同步更新 `docs/specs/rejected-changes.md` 索引与相关 backlog / spec 状态。
