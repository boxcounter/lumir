# Tasks: harness-agnostic-docs-dec06

## 1. 硬规则与长期口径

- [x] 1.1 `AGENTS.md` 硬规则新增「harness 无关」——原文经 Alex 过目后落盘，不自行改写措辞。
- [x] 1.2 `docs/specs/standing-decisions.md` 新增长期口径条目（harness 无关 + 复核条件）。

## 2. 文档改写

- [x] 2.1 `AGENTS.md`：tower 操作 / KimiCU 真机复验 / 子代理模型调度表 / 配额 runbook 改中性表述。
- [x] 2.2 `docs/process/openspec-workflow.md`：节点 2 五要件与批次收尾的「tower」主语改中性，并注明
      tower 是 Kimi Code 下的实现。
- [x] 2.3 `docs/process/real-machine-acceptance.md`：KimiCU 表述改成「当前 harness 的 computer use 能力」；历史记录段不改。
- [x] 2.4 `scripts/acceptance/README.md`：只改规范性段落（依赖、用法、驱动层说明）；历史现场记录逐字保留。
      改前改后各 grep 一次 harness 专有名词计数，计数写进证据。
- [x] 2.5 `README.md`：1 处 harness 专有表述。
- [x] 2.6 抽附录：新建 `docs/process/harness/kimi-code.md`（tower 操作、TowerSend、`WaitFor`、`kimi-cu` 安装、
      模型 alias、配额 runbook）与 `docs/process/harness/dsh.md`（subagent + Timeline 记账、CUA 驱动入口
      `dsh --profile cua-mcp`、可用模型以 `list_subagent_models` 为准）；`AGENTS.md` 对应位置改成指针。
- [x] 2.7 `docs/process/harness/dsh.md` 补一节「沙箱档位与提权」：列出需要无沙箱执行的命令（`scripts/gate.sh` 的
      perf 夹具与 `cargo test` 里的平台语义测试、视觉门禁、真机验收）、各自为什么（spawn 子进程、setgid 位、
      AppleEvents 自动化）、以及单次提权方式（`bash` / `run_code` 的 `sandbox_permissions`），不要求整个会话切档。
- [x] 2.8 术语口径：两份附录开头各写一句「harness 侧能力 = computer use 能力；套件侧适配层 = 驱动（driver）」，
      `AGENTS.md` 的真机复验条按此用词。

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 `scripts/docs-check.sh` PASS
- [x] 3.3 逐文件核对：改动只落在规范性段落，历史证据段零改动（逐条看 diff，不靠计数推断）。
- [x] 3.4 节点 2 记录按 `proposal.md` 的五态表填写。
