# Proposal: 给 editor-live-preview 里三个与正文相反的历史场景标题换名

- Change ID: rename-historical-scenarios-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：属 `retire-bare-marker-editing-state` 已获 Alex 批准的后续项（该 change proposal「后续项」，评审 r1 P3-2 登记）；Alex 2026-12-13 节点 1 原话「那我对提案没有异议，通过，采纳选项 P。」覆盖本项。纯文档，不改任何行为与场景正文语义。

## Why

`retire-bare-marker-editing-state`（已归档，`openspec/changes/archive/2026-12-13-retire-bare-marker-editing-state/`）按 [ADR 0012](../../../../docs/adr/0012-editing-reveal-only.md) 选项 P 撤销了「裸 marker 行」这一编辑态：形似列表项、语法树却判为段落的行，Enter / Backspace 与同位置的普通文字同判。该 change 当时把 living spec `openspec/specs/editor-live-preview/spec.md` 里三个场景的正文改成了新合同，但场景标题没能改：OpenSpec 1.12 的 `validate` 对 MODIFIED requirement 报 `omits scenario(s) the current spec still has`，不许删除或更名场景。结果 living spec 里标题与正文相反（标题下各带一行「历史场景名」说明），`docs/specs/lists.md` S3 也留了一条同义指针。

三个场景（旧名 → 新名）：

| requirement | 旧场景名 | 新场景名 |
|---|---|---|
| Enter 换行与自动缩进 | 裸 marker 行空项 Enter 退出（M461，Obsidian 惯例） | 形似空列表项的非结构行 Enter 只平换行、不退出列表 |
| Enter 换行与自动缩进 | 裸 marker 行有内容 Enter 续行（M461） | 形似列表项的非结构行 Enter 只平换行、不续出下一序号 |
| 光标与焦点切换时的行盒稳定 | 裸 marker 切换 widget 不推动后续行 | 段落后的 marker 形文本行进出不切换 widget、不推动后续行 |

新名只描述正文已有的合同（`para\n1. ` 行尾 Enter 得 `para\n1. \n`；`2. abc` 行尾 Enter 不续 `3. `；段落后的 `1. ` 行进出不出现 marker widget），措辞沿用 `docs/specs/lists.md` S3 的「非结构行」。

## What Changes

- `editor-live-preview` 两条 requirement（「Enter 换行与自动缩进」「光标与焦点切换时的行盒稳定」）整条换文本：三个场景标题换为上表新名；三行「（历史场景名……）」说明随旧名一并删除（换名后这些说明是错的）。除此之外两条 requirement 的每个字节与 living spec 现状相同。
- `docs/specs/lists.md` S3 删去「历史场景名」那条指针（换名后不再需要）。
- 工具面：`scripts/openspec-archive-check.mjs` 的门禁此前对该写法报红（`REMOVED 指向的 requirement 不在 living spec 里`、`ADDED requirement 与 living spec 同名`），因此补一条识别 RENAMED 桥接的判据并配单测；`docs/process/openspec-workflow.md` 补一段该写法的口径。这是让门禁认得 1.12 唯一可行的换名写法，不放宽既有判据（见「方案选择」）。
- 不新增、不删除任何 requirement；requirement 名不变，全仓对它们的引用（`src/enter-indent.ts`、测试注释、living spec 内的交叉引用）保持有效。

## 方案选择：为什么是 RENAMED → REMOVED → ADDED 桥接

目标是「同名 requirement 整条换文本、场景可更名」。`openspec-workflow.md` 的口径是 MODIFIED 整块替换，但 1.12 对 MODIFIED 的场景集有硬校验。三种写法在 `openspec@1.12.0 validate --strict` 与 `archive` 上的实测（临时副本，2026-12-14）：

| 写法 | validate 结果 |
|---|---|
| MODIFIED 整块替换（场景用新名、正文照抄） | 报红：`MODIFIED "Enter 换行与自动缩进" omits scenario(s) the current spec still has: "裸 marker 行空项 Enter 退出（M461，Obsidian 惯例）", "裸 marker 行有内容 Enter 续行（M461）"`；另一条同理 |
| REMOVED + ADDED 同名 requirement | 报红：`Requirement present in both ADDED and REMOVED` |
| **RENAMED 到临时名 → REMOVED 临时名 → ADDED 原名** | `valid`；`archive` 输出 `+ 2 added / - 2 removed / → 2 renamed` |

选第三种。它是 `retire-bare-marker-editing-state` 后续项所写的「REMOVED + ADDED 整条换名」在 1.12 校验下唯一可落地的写法：归档按 RENAMED → REMOVED → MODIFIED → ADDED 的顺序应用，临时名只在 delta 里存在，living spec 里不会留下。

代价与对账：

- **requirement 在 living spec 里的位置**：ADDED 追加在文件末尾，归档后这两条 requirement 从原位置移到 `editor-live-preview/spec.md` 末尾。requirement 的先后顺序没有语义（全仓按名字引用），不手工挪回——living 只由 archive 并入（`openspec-workflow.md`「活跃 change 的 MODIFIED 内容 MUST NOT 提前写进 living spec」同一精神）。
- **归档对账**：`openspec-archive-check.mjs` 原先只对 MODIFIED 做逐段对账，且把「ADDED 与 living 同名」「REMOVED 指向 living 里没有的名字」一律判红，桥接写法因此过不了门禁。本 change 给脚本补一条窄判据：ADDED 的名字恰为本 delta 某条 RENAMED 的 FROM 名时，按整块替换与 MODIFIED 同一判据逐段对账；REMOVED 可指向本 delta 的 RENAMED TO 名；RENAMED 的 FROM 必须在 living 里。其余情形照旧报红（单测含反向用例：没有 RENAMED 腾名时同名 ADDED 与指向临时名的 REMOVED 仍红；ADDED 少抄一段仍报静默丢段）。三行「历史场景名」说明是被删段落，按既有口径在 delta 首个 `## ` 之前用三行「归档对账声明」认领。
- **事前证据**：归档前在临时 clone 里实跑归档包装器，对 living spec 前后做 requirement 级对账——两条 requirement 按名字配对，除三个场景标题与三行说明外逐字节相同；其余 requirement 全部逐字节不变；requirement 名集合相同（脚本与读数见 tasks §3）。归档后 `--archived` 审计仍须 PASS。

## Non-goals

- 不改任何产品行为：不动 `src/`、产品测试、验收场景、ADR 0012。工具面只增「识别 RENAMED 桥接」一条窄判据，不放宽 MODIFIED 的既有对账。
- 不改场景正文语义：场景的 GIVEN / WHEN / THEN / AND 与两条 requirement 的正文逐字不变。
- 不改 requirement 名，不合并 / 拆分 requirement，不调整 living spec 里其他任何 requirement。
- 不回改已归档 change 的目录（归档内容保留历史名，那是当时的真实文本）。
- 不处理 `docs/adr/0012-editing-reveal-only.md` 里对「裸 marker 行」一词的历史叙述（那是 ADR 的决策记录，不是场景名）。

## Impact

- 影响的 specs：`editor-live-preview`（两条 requirement 以 RENAMED + REMOVED + ADDED 整条换文本；净增量只有三个场景标题与三行说明的删除）。
- 影响的代码/系统：无产品代码。文档面：`docs/specs/lists.md` S3 删一条指针；`docs/process/openspec-workflow.md` 补 RENAMED 桥接口径。工具面：`scripts/openspec-archive-check.mjs` 与其单测 `scripts/openspec-archive-check.test.mjs`（门禁识别 RENAMED 桥接）。
- 关联约束：[ADR 0012](../../../../docs/adr/0012-editing-reveal-only.md)；OpenSpec 1.12 的场景集校验（见「方案选择」）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `caee9ef0`；分支 `rename-historical-scenarios-dec14`） | 门禁脚本与单测 `76e96fea`、change 本体与 `lists.md` `2b5dacd3`、评审 r1 返修 `0747bbf8`（P3-1 收窄 RENAMED 豁免、P3-2 补反例单测）；基于 master `cc20dbca` |
| released | 不适用 | 无产物变化，不打包 |
| machine PASS | 是 | 分支 tip `0747bbf8`：quick `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`.local/missions/rename-historical-scenarios-dec14/gate-quick-0747bbf8.log`；首跑因 worktree 缺 `tests/visual` 依赖是 `14/14 PASS（SKIP 1）`，环境，补链接后重跑 15/15）。`node --test scripts/openspec-archive-check.test.mjs`：`tests 27 / pass 27 / fail 0`（评审记录的反向必红：24 pass / 3 fail 后恢复）。`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`validate rename-historical-scenarios-dec14 --strict` `valid`；`docs-check` PASS。不触渲染面（零 `src/` / `tests/visual` / `style.css` 改动），不需要 visual |
| native PASS | 不适用 | 纯文档与门禁脚本，无真机项 |
| 独立评审 | 是：r1 clean-with-nits，绑 `2b5dacd3` | `.local/reviews/rename-historical-scenarios-dec14-r1.md`（无 P1 / P2；P3-1「豁免面比桥接本身略宽（RENAMED→REMOVED 不 ADDED 回来、RENAMED TO 撞 living 两种形态）」与 P3-2「单测漏这两种形态」已在 `0747bbf8` 收口）；`0747bbf8` 只改门禁脚本与其单测 |
| archived | 是（归档提交 `cfc8732d`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 49 段 / 声明认领 3 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 属 `retire-bare-marker-editing-state` 已获 Alex 批准的后续项（该 change proposal「后续项」，Alex 2026-12-13「那我对提案没有异议，通过，采纳选项 P。」覆盖）；纯文档与门禁脚本，没有静默扩 scope。
2. **独立 reviewer**：r1 clean-with-nits 绑 `2b5dacd3`；其后只有 `0747bbf8`（r1 的两条 P3 返修，门禁脚本与单测）。
3. **tasks**：全勾（3.3 随归档提交勾选，`--archived` 读数见「归档后」）。
4. **门禁证据**：见上表；无真机项、不触渲染面。
5. **规格对账（归档前读数，合并后的 master）**：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 2 份 delta，4 条 MODIFIED，对比 85 段，无静默丢段；…）`；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；归档跟踪队列有且仅有一条本 change 条目（`docs/backlog.md`）。归档按 tasks 3.2 的事前对账结论，预期 `+ 2 added / - 2 removed / → 2 renamed`，`--archived` 预期 `声明认领 3 段`。

### 归档后（归档时填写）
- 合并提交：`caee9ef0`（`git merge --no-ff`；分支基于 master `cc20dbca`，合并时 origin/master 未前进，无冲突）。
- 归档提交：`cfc8732d`（父提交为归档前记录）；并入后的 living spec `openspec/specs/editor-live-preview/spec.md`；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs rename-historical-scenarios-dec14`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 2 added`、`- 2 removed`、`→ 2 renamed`）；`Totals: + 2, ~ 0, - 2, → 2`；`Specs updated successfully.`；`Change 'rename-historical-scenarios-dec14' archived as '2026-12-14-rename-historical-scenarios-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 2 处（扫过 3 篇 Markdown / 2 条相对链接）`——`proposal.md:10`、`proposal.md:59` 各一条 `../../../docs/adr/0012-editing-reveal-only.md` → `../../../../docs/adr/0012-editing-reveal-only.md`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-rename-historical-scenarios-dec14：2 条 MODIFIED，对比 49 段；人工恢复 0 段，声明认领 3 段）`（退出码 0，2026-12-14 01:11）；三条 INFO 正是被删的三行「历史场景名」说明（120 / 77 / 93 字）。
- 归档后 living spec 核对：三个旧场景标题与「历史场景名」说明在 `openspec/specs/editor-live-preview/spec.md` 里零处，三个新标题各 1 处，requirement 总数 58（与归档前相同）；`validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
