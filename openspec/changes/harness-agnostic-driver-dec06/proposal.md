# Proposal: 验收套件驱动层 harness 无关（中性化 + DSH 驱动）

- Change ID: harness-agnostic-driver-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-06）**
>
> - 采纳「能力端口 + 每个 harness 一个驱动实现 + 文档附录化」（不按 harness 身份分支）。
> - 范围：先中性化驱动发现与报错口径，再做 DSH shim，**两个 commit**。
> - 「KimiCU 真对照在本机跑不了」写进 Non-goals 与节点 2 记录。
> - steer 的 native PASS 排期采纳 **B**：等本 change 的 shim 落地并双驱动对照跑过，steer 再合并。

## Why

2026-12-06 把 Lumir 的开发从 Kimi Code 换到 DeepSeek Harness：机器上没有 `kimi-cu`，
`node scripts/acceptance/run.mjs` 起不来（`scripts/acceptance/run.mjs:453`）。驱动层把 KimiCU 写死在三处：

- 默认 bin 指向 `/Applications/KimiCU.app/Contents/MacOS/kimi-cu`（`scripts/acceptance/lib/cu.mjs:10`）。
- 环境变量名是 `KIMICU_BIN`（`cu.mjs:49`、`run.mjs:453`）。
- 缺驱动时的报错教人跑 KimiCU 的安装脚本（`cu.mjs:66`）。

研究结论（只读核查）：DSH 自带官方 stdio MCP server 形态的 CUA——`dsh --profile cua-mcp`，暴露
`cua_run_code` / `cua_get_api_reference` / `cua_reset`；套件要的 8 个工具面它不直接提供，加一层 shim 即可让
套件不改代码运行。DSH 的 element id 就是快照里的数字索引字符串，套件的 `index` 可直接当 elementId 用。

硬规则「harness 无关」（2026-12-06 采纳）要求主干不依赖特定 harness 专有名词、换 harness 不被卡。
当前主干违反这条。

## What Changes

1. **驱动发现与报错口径中性化**（commit 1）：
   - 环境变量从 `KIMICU_BIN` 改为 `LUMIR_CU_BIN`。零外部消费者，按「变更默认直接切断」直接改名，**不留别名**。
   - 默认 bin 不再指向 KimiCU 路径；缺省为「无默认外部驱动」。
   - 缺驱动时的报错改为中性且可执行：怎么配（`LUMIR_CU_BIN=<命令>`）、怎么显式选 agent 模式；
     MUST NOT 出现 KimiCU 字样或安装脚本。
   - 发现顺序：显式参数 > 环境变量 > 已知外部驱动（若存在）> 显式 agent 模式；MUST NOT 静默降级。
2. **DSH 驱动（shim）**（commit 2）：新增一个 shim，`LUMIR_CU_BIN` 指向它；它充当 stdio JSON-RPC server
   （`initialize` / `notifications/initialized` / `tools/call`），内部起 `dsh --profile cua-mcp`，
   把套件的 8 个工具翻译成 `cua_run_code` 程序，并把 DSH 的 AX 文本重排成套件能解析的快照格式。
   端口协议不变；判定层、场景文件、断言零改动。profile 放临时 `DSH_HOME`，MUST NOT 写用户的 `~/.dsh`。
   术语：harness 侧的能力叫 **computer use 能力**；本 change 说的「驱动」指套件侧的适配实现（KimiCU 客户端、DSH shim）。
3. **双驱动对照**：同一批场景（至少 `--batch core`）在 KimiCU 驱动与 DSH 驱动下各跑一遍，差异逐条归类：
   shim 缺陷 / DSH 能力边界 / 场景断言过严。前两类要么在 shim 里补齐，要么写成已知边界。
4. **fidelity 缺口**（已知，须在 shim 里处理或写成边界）：
   - 未 addressable 的节点没有 index → shim 自编合成 index，点击改走坐标。
   - DSH 折叠 transparent 的 `AXGroup` / `AXScrollArea` → 层级不同，依赖 depth 的断言可能漂。
   - `scroll` 不自报 `ok:false` → shim 必须自己验位移，否则假绿（REVIEW.md「读不到当成空」同族）。
   - `list_apps` 缺 `bundle_id` → shim 补。
   - `window_id` 必须是数字 → shim 自编号。
   - 键名 DSL 不同（KimiCU 的 `minus` / `space`）→ 显式映射表，未知名如实报错。
   - `click` 的 `count` 只支持 1–2；`type_text` 没有 `clear` / `submit` → shim 合成。
   - 无人值守需 `DSH_CUA_CONSENT=allow`。
5. 新增单测：缺驱动时的报错不含 KimiCU 字样且给出可执行下一步；shim 的 8 工具翻译各有对账用例（含反向必红）。

## Non-goals

- **不改判定层、场景文件格式、断言语义**。
- **不做会话内 agent 传输**：外部驱动这条路已通，不留用不上的兜底。
- **不为其它 harness 预写驱动**。
- **KimiCU 真对照在本机跑不了**：本机没有 `kimi-cu`，KimiCU 路径只能验「缺驱动时的报错」与静态契约；
  双驱动对照里 KimiCU 一侧需在有 KimiCU 的机器上补跑。这是本 change 的已知验证缺口，节点 2 记录如实写。
- **不碰 `~/.dsh`、不装插件、不改 DSH profile**。

## Impact

- 影响的 specs：无（零产品行为变更，`skip_specs: true`）。
- 影响的文件：`scripts/acceptance/lib/cu.mjs`、`scripts/acceptance/run.mjs`、`scripts/acceptance/README.md`、
  新增 `scripts/acceptance/drivers/dsh/`（shim）、可能 `scripts/acceptance/COVERAGE.md`。
- 合并顺序：steer 等本 change 的 shim 落地并对照跑过后再合并（Alex 2026-12-06 采纳 B）。
- 关联约束：硬规则「harness 无关」；`scripts/acceptance/README.md` 的用法与已知边界是 canonical。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | commit `f1082124`（中性化）/ `7c145d27`（shim）/ `ac4e90d0`、`920f9c57`、`b9f293e0`、`bbd3de45`（真机跑批暴露的 shim 缺陷） |
| released | 不适用 | 本批不打包 |
| machine PASS | 是（自测层） | `bash scripts/acceptance/check-suite.sh` 398 tests / 0 fail（exit 0）；`node scripts/acceptance/run.mjs --check` exit 0；`openspec validate --all --strict` 40 passed / 0 failed。**`scripts/gate.sh quick` 由编排方跑，未在本会话跑** |
| native PASS | 部分 | DSH 驱动一侧：`--batch core` 33 场景 **26 PASS / 7 FAIL / 0 INVALID**（第五轮，2026-12-06，证据 `.local/acceptance/2026-12-06/`）。7 条 FAIL 的归类见报告：3 条属 DSH AX 形态边界（相邻静态文本不合并）、4 条待逐场景定位（像素层 / JSONL 层）。**KimiCU 一侧本机跑不了**（无 `kimi-cu`），是本 change 的已知验证缺口 |
| archived | 否：待归档 | 〔待归档〕 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。
