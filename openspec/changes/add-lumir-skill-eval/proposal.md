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
- 产品代码零改动（候选与 no-skill 臂的注入方式见 design D3，若核实需要产品侧 seam 则属待裁决点 1）。
- 无兼容层：无既有消费者。

## 待 Alex 裁决

见 design.md「待裁决点」。
