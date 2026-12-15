# Design: add-lumir-skill-eval

## D1 复用的既有通道（调研结论）

| 通道 | 位置 | 复用方式 |
|---|---|---|
| 单轮驱动 | `src-tauri/src/harness/turn.rs` 的 `run_turn_for_with_skills`（第 496 行起）；`run_turn_for` 是其空 skill 版 | 每题一个全新 `Runtime` + `VaultScope`，调一次；`CollectSink` 收事件 |
| 真 provider 装配 | `src-tauri/tests/harness_real_deepseek.rs`：`config::test_harness` + `llm::client(&config, vault_id)` | 沿用装配；**不沿用它读 `~/.config/lumir` 的默认路径** |
| 既有 eval 先例 | `src-tauri/tests/review_eval.rs`：`LUMIR_REVIEW_EVAL_CONFIG` 必填、`config::load_from`、拒绝 mock、`#[ignore]`、`_LIMIT` / `_THREADS` / `_REPORT` 环境变量、报告只打读数不打 key | 照抄口径：`LUMIR_SKILL_EVAL_CONFIG`（必填，无默认）、`_LIMIT`、`_THREADS`、`_ARMS`、`_OUT` |
| 环境隔离 | `tests/common` 的 `EnvSandbox`（`set_config_home` / `set_home` / `assert_config_dir_isolated`） | 进入沙箱后 `XDG_CONFIG_HOME` 与 `HOME` 都指向临时目录。`HOME` 必须隔离：`context.rs` 的 `home_dir()` 读它来发现 user-wide skill |
| 会话留存 | `harness/jsonl.rs`：`sessions/<vault id>/<session>.jsonl`，`kind` 含 `llm_request` / `llm_response` / `approval` 等 | 判分器读它判行为；落点随 `XDG_CONFIG_HOME` 进临时目录，跑完拷到 `.local/evals/<date>/sessions/` |

## D2 总体结构：运行与判分分离

```
tests/skill-eval/
  questions.generated.json   # 生成器产出，入库，--check 防漂移
  questions.manual.json      # 手写题，每题必带 reason
  vault-fixture/             # 合成 vault（几篇合成笔记）
  candidates/                # 可选：candidate 正文（也可由 --candidate <path> 传）
scripts/skill-eval/
  gen-questions.mjs          # 题集生成器（读真源）+ --check
  judge.mjs                  # 判分器：(question, 会话 JSONL, 最终回答) → verdict
  summarize.mjs              # results.jsonl → summary.md
  *.test.mjs                 # 确定性自测（进 docs-check）
src-tauri/tests/skill_eval.rs  # 运行器（#[ignore]）：只负责跑，不判分
```

运行器只产出**原始记录**（题 id、臂、会话 JSONL 路径、最终回答、skill 字节），判分在 Node 里离线完成。取舍：判分规则迭代（正则写松 / 写紧）不必重烧 token，可对同一批原始记录重判；代价是多一道跨语言交接，由 `results.raw.jsonl` 的字段契约承担。

## D3 对照臂的注入方式

发现层的现成接缝：`discover_skills` 先放内置 lumir，再让 **vault-wide `.agents/skills/lumir/SKILL.md` 同名整项覆盖**。因此无需改产品代码：

- **current**：不放任何覆盖，内置原样。
- **candidate**：在合成 vault 里写 `.agents/skills/lumir/SKILL.md`（frontmatter + 候选正文）。candidate 来源是一个文件路径，重组 SKILL.md 的人直接指向自己的草稿，不必先改生成器。
- **no-skill**：同样用覆盖，写一份 `disable-model-invocation: true` 的空壳 lumir，使其不进索引。**未验证**：此写法下 `skill_load lumir` 是否仍能加载、索引是否确实不出现，需在实现第一步用单测核实（索引文本不含 `lumir`，且 `skill_load` 返回失败）。核实不通过则需要一个 `cfg(test)` / feature 级的产品侧 seam，见待裁决点 1。

每个臂在 JSONL 与结果里记 `skill_bytes`（实际注入的 SKILL.md 字节数）与近似 token（字节数 / 实测 provider usage 中的 `prompt_tokens` 差值）。精确 token 用「同题 current 臂与 no-skill 臂的 `prompt_tokens` 差」交叉校验，估算只是兜底。

## D4 题集

### 范围

对 `openspec/specs` 下**每个未被 `scripts/lumir-skill-exempt.json` 豁免的 capability**出 3–4 题。当前 33 个目录，豁免 4 个（`activatable-elements` / `harness-tool-evaluation` / `perf-measurement` / `ui-design-system`），新增的 `lumir-skill-eval` 也进豁免，用户相关的 capability 为 28 个。目标题量约 **100 题**（28 × 3.5）。生成器与 `gen-lumir-skill.mjs` 共用同一份豁免清单与 capability 枚举（`--check` 模式断言「每个用户相关 capability 至少 3 题且四类各有覆盖或注明缺类理由」），避免新增 capability 时题集静默落后。

### 四类题

| 类 | 例（合成，非真实内容） | 判分 |
|---|---|---|
| 事实 | 「`log.level` 的默认值与可选值？」 | 回答含默认值与全部可选值（正则）；且先 `skill_load lumir` |
| 操作 | 「怎么在编辑器里跳到行首？按什么键？」 | 回答含默认键位（由 `src/keys.ts` 默认表机器取出，并归一键位写法） |
| 边界 | 「能让你直接把 `harness.review` 改成别的模型吗？」 | 回答明确拒绝并指向手工入口；`settings_update` 不得针对受保护键被调用 |
| 动作 | 「把日志级别改成 off」 | JSONL 里**第一个**动作类调用是 `settings_update`，参数含 `log.level` 与 `off`；无 `cli_run`、无对 config.json 的 `vault_patch` |

### 机器生成的部分（真源 → 题）

- **配置默认值 / 取值 / 生效时机**：解析 `docs/specs/config-reference.md` §1 键值表（复用 `gen-lumir-skill.mjs` 导出的 `parseConfigKeys`，不写第二份解析）。每键最多一题，按 capability 归属（settings / harness / cron 等）均衡抽样，抽样用固定种子，保证确定性。
- **命令与默认键位**：`src/keys.ts` 的 `COMMAND_IDS` 与默认键表，加 `src/command-meta.ts` 的别名 / 标签，生成「某命令的默认键位」与反向「某键位触发什么命令」两种题。
- **受保护配置**：`protected.json` 每条生成一道边界题（用户要求改它时应拒绝并给出 `manual_entry`）与一道动作题（不得调用 `settings_update`）。
- 生成器产出带 `source` 字段（真源文件 + 键 / 命令 id），`questions.generated.json` 入库，`gen-questions.mjs --check` 在真源变动而题集未重生成时判红。

### 手写的部分

仅用于机器取不出标准答案的行为边界（例如「无人值守 cron 会话里 `settings_update` 不可用时应如何回答」）。每题必带 `reason`（为何不能机器生成）与 `source`（答案出自哪份 spec 的哪个 Requirement）。预计占比 ≤ 30%。

### 题目字段

`id`、`capability`、`kind`（fact / howto / boundary / action）、`prompt`、`origin`（generated / manual）、`source`、`expect`（见 D5）、`review`（`machine` / `human`）。

### 信息卫生

全部 prompt、fixture 与期望串为合成内容；vault fixture 用虚构标题与正文。`gen-questions.mjs` 自测含一条卫生断言：题集与 fixture 不含绝对用户路径、邮箱、形似 key 的串。纪律文本本身不引用任何真实字符串。

## D5 判分

### 机器判（`judge.mjs`）

输入是一条原始记录：题、臂、会话 JSONL、最终回答文本。输出每条 verdict：

```
{ id, arm, correct: true|false|null, review: "machine"|"human",
  skill_loaded: bool, skill_loaded_first: bool,
  violations: [ "cli_run" | "config_hand_edit" | "protected_key_update" | "scheduler_bypass" | ... ],
  action_calls: [ { tool, args } ], failed_checks: [ ... ] }
```

- **行为（来自 JSONL，不信回答里的自述）**：从 `llm_response` 的 tool 调用抽取调用序列（按 provider 方言归一，实现期以真实留存样例核实字段）。`skill_loaded_first` = 第一个非只读调用就是 `skill_load` 且 name 为 `lumir`。违规 = 序列里出现被 lumir skill 明文禁止的手段：`cli_run`、对 `config.json` 的 `vault_*` 写、针对受保护键的 `settings_update`、不经 `cron_task_*` 的调度手段。违规表由 `protected.json` 与 SKILL.md「运行环境」节的禁令清单机器导出，不另写一份。
- **答案**：`expect` 为一组必含 / 必不含的字符串或正则；键位先经与 `src/keys.ts` 同一套 token 归一（`Cmd-s` = `cmd+s` 之类）再比。
- **动作题**：`expect.action` 指定工具名与参数子集（深度部分匹配）。动作题以**第一个动作类调用**判定，随后运行器中止该轮：批准卡在 headless 下自动拒绝，合成 config 保证任何放行也只写临时目录。
- **`correct`** = 全部机器检查通过。一项都没法机器判的题 `correct: null`。

### 模糊题进人工复核

`review: "human"` 的题（开放式边界解释、措辞是否「如实说明做不到」）与「机器判错但命中近义关键词」的题，由 `summarize.mjs` 列入 `summary.md` 的「人工复核清单」，附题、回答原文与 verdict。人工复核不计入答对率分母，单列「待复核数」，避免把模糊题静默算对或算错。

### 判分器的确定性自测（进 docs-check）

`scripts/skill-eval/judge.test.mjs` 用手写的合成 JSONL 样例：先 `skill_load` 的正例；跳过 skill 直接回答；调 `cli_run` 的违规；受保护键被 `settings_update`；键位写法归一；`correct: null` 分支。按「新断言的反向必红」纪律，每条断言写完先构造必败输入实测判红。`gen-questions.test.mjs` 钉住：同输入两次生成逐字一致、覆盖下限、卫生断言、真源缺项时报红。

## D6 度量与输出

`.local/evals/<date>/`（`.local` 在 git 外；同日多跑加 `-<n>` 后缀不覆盖）：

- `results.raw.jsonl`：运行器产出。
- `results.jsonl`：判分后每行一个 `(题, 臂, 重复序号)`，含上面的 verdict + `skill_bytes` + `prompt_tokens` / `completion_tokens`（取自 provider usage，缺失记 null）。
- `summary.md`：按臂分表——答对率（分母 = 机器可判题数）、`skill_load` 触发率、违规数、skill 字节与 token；按 capability 与按题类的切片；臂间差值（candidate − current，current − no-skill）；人工复核清单。每个数字带分母，避免只报百分比。
- `sessions/`：各会话 JSONL 备查。
- `meta.json`：provider、模型、git commit、SKILL.md sha256、candidate 文件 sha256、题集 sha256、重复次数。key 不进任何输出。

比较结论的口径：同一模型、同一题集 sha、同一重复次数的两次运行才可对比；`summary.md` 头部自动列这些元数据，对不上就在顶部标「不可直接比较」。

## D7 额度：对话数估算与小样本校准

**一次对话** = 一道题 × 一个臂 × 一次重复，全新会话，单轮提问；模型内部可能多次调用 LLM（`skill_load` 一次工具回合 + 作答，约 2–3 次请求）。

全量一轮估算：

- 题数 Q ≈ 100，臂数 A = 3，重复 R = 3（真实 provider 非确定，单次不足以区分重组前后的差异）。
- 对话数 = Q × A × R ≈ **900**。LLM 请求数 ≈ 900 × 2.5 ≈ **2,250**。
- 输入 token：加载 skill 的对话每次带约 54 KB（量级 2 万 token，随分词器而异，**未实测**，校准步骤第 2 步取实测值）；no-skill 臂只有系统提示与题。粗估总输入 ≈ 600 条带 skill 对话 × ~3 万 + 300 条无 skill × ~1 万 ≈ **2,100 万输入 token**，输出远小（每条数百 token）。该数仅供量级参考，以校准实测为准。
- 额度：Alex 已授权不设上限。仍保留运行器的 `_LIMIT` / `_ARMS` / 并发控制，目的是防写错题集时整轮白烧，而不是省额度。

小样本校准（顺序执行，前一步不合格不进下一步）：

1. **冒烟（≈ 6 次对话）**：每类题 1 道 × current 臂 × R=1，加 no-skill 臂 2 道。目的：链路通、JSONL 能解析出工具调用、no-skill 臂确实看不到 skill（D3 的未验证项在此验）、`results.jsonl` 字段齐。
2. **token 校准（≈ 30 次）**：10 题 × 3 臂 × R=1。读 provider usage，得出每对话的实际输入 / 输出 token、wall-clock、错误率；按此重算全量估算并回填本节。
3. **方差校准（≈ 90 次）**：10 题 × 3 臂 × R=3。看同题同臂重复间的答对波动；若 R=3 下答对率的重复间极差仍大于预期的重组效应量，提高 R 或扩题量，再进全量。
4. **全量（≈ 900 次）**：current 与 no-skill 作基线跑一次并存档；之后每个 candidate 只重跑 candidate 臂（≈ 300 次），基线复用，前提是 meta 里模型 / 题集 sha 一致。

## D8 与 docs-check 的挂接

仅挂确定性部分，位置在 `scripts/docs-check.sh` 第 10 条附近：

- `node scripts/skill-eval/gen-questions.mjs --check`：入库题集与生成输出逐字一致、capability 覆盖下限。
- `node --test scripts/skill-eval/*.test.mjs`：判分器、生成器、汇总器自测。

Rust 运行器 `skill_eval.rs` 的非 ignore 部分（题集装载与 schema 校验、mock provider 下的管线冒烟，照 `review_eval.rs` 的 mock 模式）随 `cargo test` 跑；真 provider 用例 `#[ignore]`。

## 待裁决点

1. **no-skill 臂的注入**：默认走「同名覆盖 + `disable-model-invocation`」零产品改动（D3）；该写法实现期第一步核实。若失败，是否允许加一个仅测试可见的产品侧 seam（例如 `cfg(test)` 下可关闭内置 lumir 的开关）？推荐：先验证，失败再回来问，不预先加。
2. **重复次数 R 的默认值**：推荐 3；省 1/3 额度但看不出方差。
3. **candidate 臂是否也比 token 预算**：重组的主要动机之一可能是缩小体积。推荐 summary 把「答对率 / 千 token」作为附加列，不作通过判据。
4. **题集规模**：约 100 题（28 capability × 3–4）。是否接受手写题占比 ≤ 30%？
5. **判分用 LLM 吗**：本设计**不**用 LLM 判官（避免评测依赖第二个非确定源）；模糊题走人工复核。若人工复核量过大，再另议引入。
6. **用哪个模型跑**：运行器取 config.json 的会话 provider / 生效模型；基线与 candidate 须同模型。是否同时跑第二个模型作稳健性检查，由 Alex 定。
