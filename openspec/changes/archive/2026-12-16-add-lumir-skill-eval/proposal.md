# Proposal: add-lumir-skill-eval

## Why

内置 `lumir` skill（`src-tauri/src/harness/skills/lumir/SKILL.md`，约 54 KB，由 `scripts/gen-lumir-skill.mjs` 生成）是 harness 模型回答「Lumir 自己怎么用」的唯一知识通道。后续要重组它的正文（压缩、分层、改结构）。现在没有任何读数能回答「重组之后模型答得更对还是更差」：既有门禁只守「正文与真源不漂移、每个 capability 有段或被豁免」，不守「模型读了能不能答对」。

## What Changes

新增一套**离线、手动触发**的评测，量化 skill 正文对模型回答 Lumir 自身问题的帮助：

- **题集**：按 `openspec/specs` 里每个用户相关 capability 出 3–4 题，分四类（事实 / 操作 / 边界 / 动作）。标准答案尽量由真源机器生成（config-reference 默认值、`src/keys.ts` 与 `src/command-meta.ts` 的命令与默认键位、受保护配置表）；手写题单独成文件并逐题注明理由。题集入库，全部合成，不含真实 vault 内容。
- **运行器**：无界面，真实 provider，复用 `run_turn_for_with_skills` 与 `review_eval.rs` 的口径（显式传入 config.json、合成 vault、`#[ignore]`）。
- **判分器**：机器优先。会话 JSONL 判行为（是否先 `skill_load lumir`、有无 `cli_run` 或手改配置等违规、动作类工具与参数），回答文本判关键事实（字符串 / 正则）；模糊题进人工复核清单。
- **三个对照臂**：`no-skill`（模型看不到内置 lumir）、`current`（当前 SKILL.md）、`candidate`（任意替换正文，供重组用）。
- **度量**：答对率、`skill_load` 触发率、违规数、skill 加载的字节与 token。
- **输出**：`.local/evals/<date>/results.jsonl` + `summary.md`，不入 git。

## 不做什么

- 不进 CI、不进 `scripts/gate.sh`：真实 provider 输出非确定，进门禁只会产生噪声红。仅判分器与题集生成器的**确定性自测**挂进 `docs-check`（与 `gen-lumir-skill.test.mjs` 同址）。
- 不重组 SKILL.md；本 change 只提供量尺。重组另立 change，用本评测出前后对比。
- 不设通过阈值：评测给读数，是否采纳由 Alex 裁决。
- 不改产品行为；不新增产品工具、配置键或界面。
- 不读 `~/.config/lumir` 与真实 vault；不把 key、模型原文写进报告。

## Impact

- 新 capability `lumir-skill-eval`（开发者工具，与用户使用无关，须进 `scripts/lumir-skill-exempt.json` 并写理由）。
- 新增文件范围：`tests/skill-eval/**`（题集与 fixture）、`scripts/skill-eval/**`（生成器、判分器、汇总器及其自测）、`src-tauri/tests/skill_eval.rs`（运行器）、`scripts/docs-check.sh`（挂自测）。
- 产品运行期行为零改动。唯一的产品代码触点是 `harness::context` 里一个评测专用的进程级开关 `EVAL_SUPPRESS_BUILTIN_LUMIR`，收在默认关闭的 cargo feature `skill-eval` 里（产品构建不含；核实覆盖法不成立后按节点 1 代裁 1 加入，见 design D3 / D9）。
- 无兼容层：无既有消费者。

## 节点 1 代裁

lead 代裁（Alex 2026-12-15 授权原话：「可以。额度不设上限。」，范围为 eval 与 SKILL.md 重组两个 change）：

1. no-skill 臂：先按零产品改动的覆盖写法验证（索引不出现 lumir、`skill_load lumir` 不返回正文）；失败则允许加仅测试可见的开关（`cfg(test)` 或 test-only 构造参数），不得改变产品运行期行为，并在 design 记录。
2. 重复次数 R=3（基线与 candidate 同）。
3. 约 100 题、手写 ≤30%，接受。
4. summary 加「答对率 / 千 token」附加列，不作通过判据。
5. 跑两个模型：主模型 = Alex 默认会话 provider 的生效模型（配置副本里 zsxq-router / claude-opus-5-5），稳健性检查 = deepseek / deepseek-flash。基线与 candidate 逐模型同口径。
6. 不用 LLM 判官。

配置口径：真实 config.json 只读复制到临时目录（副本去掉 cron.tasks、`last_vault` 指合成 vault），经显式环境变量传给运行器，跑完删除副本；api_key 不打印、不落盘；不写原件。

## 节点 2 归档记录

机器 + 独立评审放行（五要件）：

1. 方案：节点 1 lead 代裁（见上「节点 1 代裁」节），实现期偏差（no-skill 臂评测开关、headless 下 cron 动作题撤除、判分口径修正）均已记录于 design，并经评审认可。
2. 评审：r1 changes-requested（绑 7762ab5e）→ r1-delta clean-with-nits（绑 b230686c）→ N1/N2 已修（b016210e：design 措辞与 hedge 排除规则，判分器自测 35/35）。评审文件 `.local/reviews/add-lumir-skill-eval-review-{r1,r1-delta}.md`。
3. tasks 全勾（5.2 豁免条目在本归档提交写入）。
4. 门禁：b016210e 上 `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0；本 change 为开发者工具，无真机场景（不适用：无用户可见行为）；真实 provider 基线 1188 次对话存档于 `.local/evals/2026-12-15/`。
5. 规格对账见归档输出。

待 Alex：首轮隔离事故涉及的 6 个 api_key 是否轮换（不阻塞归档）。

状态分列：implemented b016210e；released 否：本批不打包；machine PASS 见第 4 条；native PASS 不适用；archived 见归档提交。
