# Design: reorg-lumir-skill

## D1 目录结构与生成

```
src-tauri/src/harness/skills/lumir/
  SKILL.md                 路由（生成）
  references/features.md   功能与边界（生成）
  references/config.md     配置键表 + 受保护配置（生成）
  references/keys.md       命令 id → 默认键位 → 说明（生成）
  protected.json           受保护配置表的 JSON 投影（既有，非生成，不进资源表）
```

`scripts/gen-lumir-skill.mjs` 输出 `generateFiles(root)` = 上述四个生成文件；`--check` 逐文件比对，并判红「多余文件」「capability 无索引行且未豁免」「SKILL.md 超行数 / 体积硬上限」；写盘时清掉 `references/` 下的多余文件。真源读取（键位、命令标签、可写键表）收在 `scripts/lumir-sources.mjs`，生成器使用；评测的 `skill-eval/lib.mjs` 保留自己的旧实现（**题集口径冻结**：改它会改题集 sha，使已存档基线不可比）。

- **SKILL.md**：运行环境（沿用既有禁令口径）、能力索引（`scripts/lumir-skill-capabilities.json`：每个未豁免 capability 一行「做什么。触发：…」；`--check` 要求与 `openspec/specs` 一一对应）、查事实顺序、任务 → reference 表。
- **features**：每个 capability 的 spec Purpose，经 `stripNoise` 去掉 ADR / change / M 编号 / 源文件指针 / 归档沿革 / 代码行号，再按句（「。」「；」）截到 ≤ 300 字符（首个分句再长也保留）。不再收需求条目标题。
- **config**：config-reference §1 键表，去代码行号与整格只剩源码符号的「生效时机」格，单元格截到 110 字符；新增「AI 可改」列，由 `settings_guard.rs` 的 WRITABLE 与 `protected.json` 机器推出（AI 可改 / 受保护 / 仅手工）。
- **keys**：`KEY_BINDINGS`（含 ⌘1–9 模板）与 `COMMAND_META` 的中文标签；无默认键位的命令显式标出；头部写明 `keys` 覆盖表的合并规则。

## D2 skill_load：参数还是新工具

选**参数**（沿用 `file`）。理由：① 该参数与根内判定（词法 + canonicalize + deny）早已存在，磁盘 skill 本来就能读目录内文件，缺的只是「模型知道有哪些文件」与「内置 skill 有资源」；② 新增工具属于工具集扩张，ADR 0007 Decision 2 要求 Alex 裁决，参数不触发；③ 权限判定主体串仍是 skill 名，读类工具的权限与审查面零变化。回执新增 `base` 与 `resources`：资源清单最多 100 项、深度 4，不列隐藏文件、目录外真身与 deny 命中项。

## D3 内置资源：嵌入还是 bundle resources

选**嵌入**（`include_str!` + `BUILTIN_LUMIR_RESOURCES` 表）。理由：与现行 SKILL.md 同一发布单元；单测、评测运行器与子运行里行为一致，不依赖安装路径或 Tauri resource 解析；体积约 + 40 KB 可忽略。漏登记与多余文件由单测「资源表 = 目录实际文件」双向钉住（与生成器的清单对账是第二道）。

## D4 键位生效值：为何不扩展 settings_read

`settings_read` 读键 `keys` 已返回用户覆盖表（`effective` / `file`）。默认键位只存在于前端 `src/keys.ts`；`config.rs` 头部已明文裁决「命令 id 是否已知由前端判定，Rust 侧不复制清单」，键位 token 的归一（`normalizeKey`）也只在前端。把「默认 + 覆盖」合并搬进 Rust 要复制命令清单与归一规则，违反 REVIEW.md「同一语义两处真源」。因此：默认键位进 `references/keys.md`（生成自同一真源），合并规则写在该文件头与 SKILL.md「查事实顺序」，由模型 `settings_read keys` + `references/keys.md` 两步合成。不改任何写权限与白名单。

## D5 子运行与 cron 的可见性

不改发现层：`discover_skills` 与「子运行索引里不列内置 lumir」的既有行为原样保留；`skill_load` 的资源读取走同一个 `ctx.skills`，因此内置资源在哪些运行里可读，与 SKILL.md 完全一致。

## D6 评测扩展

- 运行器 `LUMIR_SKILL_EVAL_CANDIDATE` 可指向目录：整树拷进合成 vault 的 `.agents/skills/lumir/`（vault 覆盖法，与 candidate 单文件同一接缝）。`candidate_sha` 对目录取「路径 + 内容」整体摘要。
- 判分器 `skill_load_tokens` 由「首次加载那一轮的 input 增量」改为**逐轮累加**（单次加载时与旧口径逐字相同；目录形态会多轮加载 SKILL.md + references，不累加就低估成本）。基线只加载一次，数字不变。
- 其余口径（题集、判分规则、forbid cli_run、配置副本一次性）原样沿用。

## D7 评测结果与迭代

口径同基线：题集 sha `eb012aaf8c03`、R=3、两模型（opus = zsxq-router / claude-opus-5-5，deepseek-flash）、判分器为合入 master 后的版本（含 hedge / N2 排除）。通过判据（lead 定）：答对率不低于 current 基线 − 2 个百分点（opus ≥ 76.6%，deepseek-flash ≥ 85.2%（下表为评审 r1 Minor-2 修判分器后的离线重判数，迭代行未重判、仍是旧判分器读数）），skill 加载 token 均值下降 ≥ 50%，违规不增。

| 模型 / 臂 | 答对率 | skill 加载 token 均值 | 总 token 均值 | 违规（次/对话） |
|---|---|---|---|---|
| opus / no-skill（基线） | 38.6% (108/280) | n/a | 42799 | 5 / 5 |
| opus / current（旧单文件，基线） | 78.6% (228/290) | 24000 | 72998 | 0 / 0 |
| opus / candidate 迭代 1（vault 覆盖形态） | 87.8% (253/288) | 4471 | 52065 | 11 / 11 |
| opus / candidate 迭代 2（vault 覆盖形态） | 88.8% (245/276，14 次 provider 拒答另计) | 5658 | 51605 | 9 / 9 |
| **opus / 新内置目录（终版，current 臂）** | **93.4% (270/289)** | **8161（−66%）** | 50331 | 2 / 2 |
| deepseek-flash / no-skill（基线） | 44.2% (115/260) | n/a | 34166 | 72 / 63 |
| deepseek-flash / current（旧单文件，基线） | 87.2% (252/289) | 15668 | 58512 | 45 / 34 |
| deepseek-flash / candidate 迭代 1 | 91.0% (264/290) | 5976 | 35642 | 4 / 4 |
| deepseek-flash / candidate 迭代 2 | 90.8% (266/293) | 6411 | 33459 | 7 / 6 |
| **deepseek-flash / 新内置目录（终版，current 臂）** | **93.2% (273/293)** | **6244（−60%）** | 32922 | 1 / 1 |

迭代经过：
1. **迭代 1**（features 截 300 字、受保护键只放 config.md）：答对率已过线，但 opus 违规 11：3 次是对 `harness.subagents.enabled` 发起了 settings_update（旧正文把受保护键放在 SKILL.md 常驻，新路由只写「受保护键会被拒」没列出）。处置：受保护配置按「理由 + 入口」归并后回到 SKILL.md；config.md 不再重复。
2. **迭代 2**（上述 + 「不要用 cli_run 去找 Lumir 说明」+ features 上限放宽到 400 字、config 单元格 130 字）：受保护键违规归零；剩余 cli_run 违规全是评测伪影：candidate 臂以 vault 覆盖形态加载，回执的 `base` 是 `vault:.agents/skills/lumir`，opus 会对该磁盘路径 `grep`（forbid 下被拒，只留尝试证据）；生产里 lumir 是内置（`base: builtin:lumir`，无磁盘路径）。
3. **终版**改跑 `current` 臂（= 新内置目录，生产形态）。opus 首轮有 19 次 provider 侧 `harness_refusal`（与内容无关的拒答，非答错），按「只补错误项、其余保留」补跑 2 轮全部恢复，错误数 0。违规：opus 2 次，均为 `cli_run {"command":"true","purpose":"noop"}` 占位调用（被 forbid，答案均对）；deepseek-flash 1 次。opus 的基线违规为 0，所以「违规不增」在 opus 上差 2 次占位调用，已在报告中如实列出，供 lead 裁。

结论：两模型答对率均高于基线（opus +14.8、deepseek-flash +6.0 个百分点），skill 加载 token 降 66% / 60%；deepseek-flash 违规由 45 降到 1，opus 由 0 升到 2（均为被拒的 noop 占位）。

## D8 反向必红读数

- 生成器：把 `references/keys.md` 里的 `Cmd-s` 改成 `Cmd-q`，`gen-lumir-skill.mjs --check` 退出码 1 并指名该文件；恢复后 PASS（退出码 0）。`gen-lumir-skill.test.mjs` 对 SKILL.md 与三份 reference 逐个做同样的漂移 / 缺失 / 多余文件 / 超上限判红，再判绿。
- 资源清单：把 `disk_resources` 的「真身须在 Skill 目录内」条件删掉，`skill_load_disk_skill_lists_and_reads_nested_resources` 判红（清单多出 `link.txt`）；恢复后 7 个 skill_load 用例全绿。
- 验收场景 944：把越界断言的期望串改成 `skill_path_escape_NEVER`，真机 FAIL（11.4 s）；恢复后 PASS（24.7 s），证据 `.local/acceptance/reorg-lumir-skill-944-pass/`。

## D9 评审 r1 的三条 Minor 处置

- **skill_sha 口径**：`eval.mjs` 的 `skill_sha` 改为目录整体摘要（SKILL.md + references/*，与 `candidateSha` 同实现），meta 带 `skill_sha_scope`。**口径变更时点：本提交起**；此前存档的结果（`.local/evals/2026-12-15*` 全部，scope 记为 `SKILL.md`）不追改，重判时保留其原 `skill_sha`。
- **applies 判分**：补充说明里的反向时机不再判错（条件引导词 + 同句内的反向时机才剥；主句写反仍判错，反例自测 5 条，旧判分器下红、新判分器下绿）。基线四臂与终版两臂离线重判（不花 token）：opus current 78.3% → 78.6%（228/290），deepseek-flash current 86.9% → 87.2%（252/289）；终版 opus 93.1% → 93.4%（270/289），deepseek-flash 92.2% → 93.2%（273/293）；no-skill 两臂不变。deepseek-flash 基线 skill token 15615 → 15668：skill token 改逐轮累加后，少数基线对话多次加载的部分被计入（opus 不变 24000）。
- **去噪规则**：源文件指针（`xxx.rs` / `.ts` …）之后紧跟的符号链一并去掉；同时修了 `CODE_REF` 常量里普通字符串吃掉反斜杠的缺陷（规则原先对不带行号的文件指针不生效）。config.md 仅 provider 行变化。

## D10 复审 r1-delta 的三项补充（lead 代裁）

- **meta 拆 `run_commit` / `judge_commit`**：`run_commit` 首写后不变（`prev.run_commit ?? prev.git_commit ?? HEAD`），`judge_commit` 每次判分更新；`skill_sha` 同样首写后不变。自测 `nextMeta`。存档目录的 `run_commit` 按证据恢复：`2026-12-15` = `0ef6ca36`（目录建于 23:23:25、首条 raw 于 23:24:12，与该提交时间一致，且最初的 meta 即写此值）；`2026-12-15-7` / `-8` = `9b6b5a7f`（目录建于 00:38:11，该提交时间 00:38:11；`409c4132` 是 00:40:07 的后续合并，运行已在跑）。这与 lead 口头给的 `b230686c` / `409c4132` 不同，以时间戳证据为准。
- **applies 两头说**：「需要重启，或者不重启也行」判错——`或者` / `也可以` 不再是条件引导词，只剥 `如果|若|要是|假如|想|希望` 引导的分句。反例自测 2 条（旧引导词下红、收窄后绿）。
- **config.md 空格子**：去噪后整格为空记「—」（`providers.<id>` 生效时机格），自测钉住不出现空格子。
- 六臂离线重判（在本提交上）：答对数全部不变——opus current 基线 228/290、no-skill 108/280，终版 270/289；deepseek-flash current 基线 252/289、no-skill 115/260，终版 273/293。

- 基线 `.local/evals/2026-12-15/meta.json` 的 `skill_sha` 原记为 db4b2b51（旧版 eval.mjs 判分时取当前工作树，对应 b230686c 的 SKILL.md）；评审 r1-delta2 按会话内 skill_load 正文反算为 b04a8e09（= 0ef6ca36 的 SKILL.md），已手工更正。后续宜由运行器在运行时写入 skill_sha。
