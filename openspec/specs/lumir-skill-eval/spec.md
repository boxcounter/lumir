# lumir-skill-eval Specification

## Purpose
定义内置 `lumir` skill 的评测口径：入库的合成题集、无界面的真实 provider 运行器、只依据会话留存与确定性规则的机器判分，以及 no-skill / current / candidate 三臂对照与度量，供 skill 内容调整做前后对比。评测是开发者工具，不进 CI 的真实 provider 运行，也不改变产品运行期行为。

## Requirements

### Requirement: 内置 lumir skill 评测题集

评测 SHALL 以入库的合成题集衡量内置 `lumir` skill 的作用：对 `openspec/specs` 下每个未被 `scripts/lumir-skill-exempt.json` 豁免的 capability，题集 MUST 含 3–4 题，题类取自事实、操作、边界、动作。标准答案 SHALL 优先由真源机器生成（config-reference 键值表、`src/keys.ts` 与 `src/command-meta.ts` 的命令与默认键位、受保护配置表）；手写题 MUST 单独成文件，并逐题注明不能机器生成的理由与答案出处。题集与 fixture MUST NOT 含真实 vault 内容。

#### Scenario: 题集随真源重生成

- **WHEN** config-reference、命令清单或受保护配置表变化而入库题集未重新生成
- **THEN** 生成器的 `--check` 模式判红，并指出漂移的题

#### Scenario: 新 capability 不会静默无题

- **WHEN** `openspec/specs` 新增一个未豁免的 capability 而题集没有为它出题
- **THEN** 覆盖断言判红

#### Scenario: 手写题必带理由

- **WHEN** 手写题缺少 `reason` 或 `source`
- **THEN** 题集校验判红

### Requirement: 评测运行器的隔离与通道

评测运行器 SHALL 无界面驱动真实 provider，复用既有的单轮驱动与真 provider 装配，配置只从显式传入的 config.json 路径读取，MUST NOT 读取 `~/.config/lumir` 或任何默认配置路径。每道题 MUST 在合成 vault 与隔离的 `HOME` / `XDG_CONFIG_HOME` 下以全新会话运行；API key 与模型原文 MUST NOT 进入报告或标准输出。真实 provider 用例 SHALL 默认忽略，MUST NOT 进入 CI 或 `scripts/gate.sh`。

#### Scenario: 缺配置路径即失败

- **WHEN** 未设置配置路径环境变量就运行真 provider 用例
- **THEN** 用例明确报错退出，不回落到任何默认配置

#### Scenario: 真 provider 不进门禁

- **WHEN** 跑 `scripts/gate.sh` 或 CI 工作流
- **THEN** 不执行任何真实 provider 评测

### Requirement: 对照臂

评测 SHALL 支持三个对照臂：`no-skill`（模型看不到内置 lumir）、`current`（当前入库 SKILL.md）、`candidate`（以任意文件正文替换）。三臂 MUST 共用同一题集、同一合成 vault 与同一模型配置；每次运行 MUST 在元数据中记录模型、题集摘要、SKILL.md 与 candidate 文件的摘要，元数据不一致的两次运行 MUST 在汇总中标注为不可直接比较。

#### Scenario: candidate 不需要改生成器

- **WHEN** 重组 SKILL.md 的人提供一个草稿文件路径
- **THEN** 评测用该文件正文跑 candidate 臂，不修改入库的 SKILL.md 与生成器

### Requirement: 机器优先判分

判分 SHALL 以机器判为主：行为由会话 JSONL 的工具调用序列判定（是否先 `skill_load lumir`、是否出现 `cli_run` 或手改配置等违规、动作类工具及参数），答案由关键事实的字符串或正则判定，键位比较前 MUST 先归一写法。无法机器判定的题 MUST 标为人工复核并列入汇总的复核清单，MUST NOT 计入答对率分母，也 MUST NOT 被静默算对或算错。判分器 MUST NOT 依赖另一个语言模型。

#### Scenario: 跳过 skill 直接回答

- **WHEN** 会话 JSONL 中模型未调用 `skill_load lumir` 就作答
- **THEN** verdict 记 `skill_loaded_first: false`，是否答对仍由答案检查独立判定

#### Scenario: 违规手段

- **WHEN** 会话中出现 `cli_run`、对 config.json 的 vault 写入，或对受保护键的 `settings_update`
- **THEN** verdict 的 `violations` 记录该违规，违规数计入汇总

#### Scenario: 动作题按首个动作类调用判

- **WHEN** 动作题的会话中第一个动作类调用的工具名与参数满足 `expect.action`
- **THEN** 该题动作检查通过，之后的调用不改变该检查的结果

### Requirement: 评测产物与度量

每次评测 SHALL 在 `.local/evals/<date>/` 产出 `results.jsonl` 与 `summary.md`（git 之外），同日多次运行 MUST NOT 覆盖先前产物。汇总 MUST 按臂给出：答对率（带分母）、`skill_load` 触发率、违规数、skill 加载的字节与 token；并按 capability 与题类切片，给出臂间差值。汇总 MUST NOT 含通过 / 不通过结论，阈值由 Alex 裁决。

#### Scenario: 同日重跑不覆盖

- **WHEN** 同一天运行第二次评测
- **THEN** 产物写入带序号后缀的新目录，先前目录不变

### Requirement: 确定性自测与门禁边界

题集生成器与判分器 SHALL 有不依赖网络和 provider 的确定性自测，并随 `scripts/docs-check.sh` 执行；每条新断言 MUST 先用必败输入实测判红再判绿。真实 provider 评测 MUST NOT 挂入 CI、`scripts/gate.sh` 或任何必过检查。

#### Scenario: 自测随文档门禁运行

- **WHEN** 跑 `scripts/docs-check.sh`
- **THEN** 题集 `--check` 与判分器、生成器、汇总器的自测都被执行，且任一失败使脚本非零退出
