# Tasks: harness-agnostic-driver-dec06

## 1. 中性化（commit 1）

- [x] 1.1 `LUMIR_CU_BIN` 取代 `KIMICU_BIN`（不留别名）；默认 bin 去掉 KimiCU 路径，缺省为「无默认外部驱动」。
- [x] 1.2 缺驱动报错改中性可执行文案（怎么配、怎么显式选 agent 模式），MUST NOT 含 KimiCU 字样或安装脚本；
      发现顺序显式化，MUST NOT 静默降级。
- [x] 1.3 单测：报错文案不含 KimiCU 字样且给出下一步；**反向必红**：把 KimiCU 字样放回去必须判红。
- [x] 1.4 `scripts/acceptance/README.md` 的依赖与用法段同步（历史现场记录逐字保留）。

## 2. DSH 驱动 shim（commit 2）

- [x] 2.1 shim 骨架：可执行入口（`<bin> mcp`），充当 stdio JSON-RPC server（`initialize` /
      `notifications/initialized` / `tools/call`）；内部起 `dsh --profile cua-mcp`，用临时 `DSH_HOME`、
      `DSH_CUA_CONSENT=allow`、`DSH_CUA_WORKSPACE`；MUST NOT 写 `~/.dsh`。
- [x] 2.2 8 工具翻译 + 快照格式重排：header 合成、字段名对齐、坐标口径换算、合成 index、数字 `window_id`、
      `bundle_id` 补齐、键名映射表、`click` count 与 `type_text` 的 `clear` / `submit` 合成、`scroll` 位移自验。
- [x] 2.3 单测：每个工具一条对账用例，含反向必红。
- [x] 2.4 fidelity 缺口里未能补齐的，写进 `scripts/acceptance/README.md` 的已知边界（中性口径）
      与驱动自己的 `scripts/acceptance/drivers/dsh/README.md`（逐条）。

## 3. 双驱动对照

- [x] 3.1 `--batch core` 在 DSH 驱动下跑通，证据落 `.local/acceptance/`（2026-12-06，26/33 PASS）。
- [x] 3.2 差异逐条归类并处置：shim 缺陷修掉（4 轮跑批共修 6 类）/ DSH 能力边界写进 README /
      场景断言过严按 oracle 缺陷处理（本轮未动任何断言）。
- [ ] 3.3 KimiCU 一侧在有 KimiCU 的机器补跑；本机做不了，写进节点 2 记录。

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（40 passed / 0 failed）。
- [ ] 4.2 `scripts/gate.sh quick` 绿（由编排方跑）。
- [x] 4.3 反向必红读数逐条记进证据（见报告）。
- [ ] 4.4 节点 2 记录按 `proposal.md` 五态表填写；KimiCU 侧的验证缺口如实写。