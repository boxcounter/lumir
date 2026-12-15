# Tasks: add-lumir-skill-eval

> 只起草阶段：以下全部未开始，节点 1（提案评审）通过前不进入实现。

## 1. 先核实未验证项

- [ ] 1.1 单测核实 no-skill 注入：vault 里放 `disable-model-invocation: true` 的同名 lumir 覆盖后，系统提示索引不含 `lumir`，且 `skill_load lumir` 的结果（失败 / 空）符合预期；不通过则回到待裁决点 1
- [ ] 1.2 用一次真实会话的留存 JSONL 样例核实工具调用在 `llm_response` 里的字段形状（各 provider 方言），写成 `judge.mjs` 的输入契约与自测样例

## 2. 题集生成器

- [ ] 2.1 `scripts/skill-eval/gen-questions.mjs`：从 config-reference §1（复用 `parseConfigKeys`）、`src/keys.ts` 默认键表与 `COMMAND_IDS`、`src/command-meta.ts`、`protected.json` 生成题；固定种子、确定性输出、`source` 字段、`--check` 模式
- [ ] 2.2 `tests/skill-eval/questions.manual.json`：手写题，每题带 `reason` 与 `source`；占比 ≤ 30%
- [ ] 2.3 `tests/skill-eval/vault-fixture/`：合成 vault（虚构标题与正文）
- [ ] 2.4 覆盖断言：每个未豁免 capability ≥ 3 题、四类覆盖或注明缺类理由；与 `scripts/lumir-skill-exempt.json` 共用豁免清单
- [ ] 2.5 `gen-questions.test.mjs`：确定性、覆盖下限、卫生断言、真源缺项报红；每条断言先构造必败输入实测判红并留读数

## 3. 判分器与汇总器

- [ ] 3.1 `scripts/skill-eval/judge.mjs`：行为判（`skill_loaded_first`、违规表、动作调用与参数部分匹配）、答案判（字符串 / 正则、键位归一）、`correct: null` 分支、人工复核标记
- [ ] 3.2 违规表由 `protected.json` 与 SKILL.md「运行环境」节禁令机器导出，不另写一份
- [ ] 3.3 `scripts/skill-eval/summarize.mjs`：按臂 / capability / 题类出表，带分母；臂间差值；人工复核清单；meta 不一致时标「不可直接比较」
- [ ] 3.4 `judge.test.mjs` / `summarize.test.mjs`：正例、跳过 skill、`cli_run` 违规、受保护键被改、键位归一、`correct: null`；反向必红读数

## 4. 运行器

- [ ] 4.1 `src-tauri/tests/skill_eval.rs`：`LUMIR_SKILL_EVAL_CONFIG` 必填、无默认路径；`EnvSandbox` 同时隔离 `XDG_CONFIG_HOME` 与 `HOME`；拒绝 mock provider（真用例）；`_LIMIT` / `_THREADS` / `_ARMS` / `_REPEAT` / `_OUT`
- [ ] 4.2 三臂注入（D3）：current 原样、candidate 写 vault 覆盖（`--candidate <path>`）、no-skill 空壳覆盖
- [ ] 4.3 每题全新 `Runtime` + `VaultScope` + 合成 vault 副本；动作题在首个动作类调用后中止；批准卡自动拒绝
- [ ] 4.4 产出 `results.raw.jsonl`、`sessions/`、`meta.json`；key 与模型原文不进报告与 stdout
- [ ] 4.5 非 ignore 单测：题集装载与 schema 校验；mock provider 管线冒烟

## 5. 挂接与豁免

- [ ] 5.1 `scripts/docs-check.sh` 挂 `gen-questions.mjs --check` 与 `node --test scripts/skill-eval/*.test.mjs`；不进 `scripts/gate.sh`、不进任何 workflow
- [ ] 5.2 `scripts/lumir-skill-exempt.json` 增 `lumir-skill-eval` 与理由；重新生成 SKILL.md 并 `--check` 自验
- [ ] 5.3 AI 入口：本 change 不新增用户可见功能，AI 入口项按豁免处理，理由写进豁免清单
- [ ] 5.4 新增 / 更新验收场景：不适用（开发者工具，无 UI），理由记入归档记录
- [ ] 5.5 `.local/README.md` 增 `evals/` 桶的说明（判据：真实 provider 评测产物）；信息卫生清扫（改动面 text 级 grep）

## 6. 校准与基线

- [ ] 6.1 冒烟（≈ 6 次对话）通过并回填 design D7
- [ ] 6.2 token 校准（≈ 30 次），回填全量估算
- [ ] 6.3 方差校准（≈ 90 次），确定 R
- [ ] 6.4 全量基线：current 与 no-skill 各一次，存 `.local/evals/<date>/`，路径写进归档记录

## 7. 归档

- [ ] 7.1 `validate --all --strict`、docs-check、`cargo test`（非 ignore 部分）通过
- [ ] 7.2 在 `docs/backlog.md` 归档跟踪队列落条目；按流程文档五要件归档
