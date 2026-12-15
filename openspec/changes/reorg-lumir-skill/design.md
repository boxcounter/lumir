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

（见 tasks.md 6 与 proposal 节点 2 记录；迭代内容与数字在实现完成时回填。）
