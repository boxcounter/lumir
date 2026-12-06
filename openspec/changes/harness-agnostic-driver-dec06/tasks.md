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

- [x] 3.1 `--batch core` 在 DSH 驱动下跑通，证据落 `.local/acceptance/`。
- [x] 3.2 差异逐条归类并处置：shim 缺陷修掉（5 轮跑批共修 8 类）/ DSH 能力边界写进 README /
      场景断言过严按 oracle 缺陷处理（本 change 只登记归因，**未改任何断言**）。
- [ ] 3.3 KimiCU 一侧在有 KimiCU 的机器补跑；本机做不了，写进节点 2 记录。

### 验收基线（Alex 2026-12-06 裁 (a)）

**DSH 驱动下 core 批 = 26 PASS + 7 条 oracle 陈旧（与驱动无关）**。逐条归因与证据指针：

| 场景 | 判红断言 | 归因 | 证据指针 |
|---|---|---|---|
| 34-restyle-theme-skeleton | 2 条 `ax.has` 要求 modeline 左右两段落在**同一个** `AXStaticText` 里 | oracle 陈旧：两侧驱动都不合并相邻静态文本 | DSH：`…/34-restyle-theme-skeleton/ax/01-eink-首屏.txt` 里是 `AXStaticText = "keys.md"` 与 `AXStaticText = "Markdown · 12 行 · UTF-8"` 两个节点；KimiCU：`<main>/.local/acceptance/2026-12-06-ux-navigation-final/` 与 `2026-11-28-*/` 同为两个节点 |
| 39-titlebar-identity | 3 条 `ax.has` 要求标题栏「Lumir」+ 版本号、modeline 右段含版本号同节点 | 同上 | DSH：`…/39-titlebar-identity/ax/01-*.txt` 里 `AXStaticText = "Lumir"` 与 `AXStaticText = "0.22.0"` 两个节点；KimiCU 同上两处 dump 同样是 `AXStaticText = "Lumir"` |
| 96-harness-transcript-restore | 1 条 `ax.has` 要求 who 行「Agent · 刚刚」同节点 | oracle 陈旧：套件自己的 `metaLineReading` 文档已写明「真机 AX 把 who 行渲染成**两个相邻的** `AXStaticText`」并为此改判结构，这条文本正则与该结论矛盾 | `scripts/acceptance/lib/execute.mjs` 的 `metaLineReading` 注释；DSH：`…/96-harness-transcript-restore/ax/*.txt` |
| 726-harness-skill-hybrid-invocation | 4 条形状正则 + 1 条计数断言 | oracle 陈旧：4 条形状正则可由 Rust 源码证明**必然不匹配**；计数断言的 glob 数了整个目录 | `src-tauri/src/harness/turn.rs:661-679`（`ExplicitSkillTrace` 字段序 `name` → `raw_name` → `status`，`raw_name` 恒在 `name` 与 `status` 之间）；`src-tauri/src/harness/attachments.rs:820-832`（留存消息键序 `role` → `content` → `lumir_skill_trace` → `lumir_user_origin`，而正则要求 `content` 在 `role` 之前、`text` 在 `type` 之前）。计数断言：单独跑 PASS（命中 1 行）、整批跑 FAIL（命中 7 行）。**复跑补的三条正观测两条 PASS**（composer 值含 `resume`、transcript 出现用户回声）⇒ 输入链落地、shim 无缺陷 |
| 117-harness-composer-soft-break | 2 条像素断言（y≈723 无字形） | 与驱动无关：**文本确实落地**（composer 值 `"hnl-brk-aa\nhnl-brk-cd"`），失败的是探针坐标标定 | DSH：`…/117-harness-composer-soft-break/ax/03-*.txt`（composer 值 + bbox `@1277,1150 722×84` 截图像素 ≈ 窗口点 674–721，探针写死 723） |
| 224-harness-scroll-lock | 1 条像素断言（transcript 底部无字形） | 失败面在套件自己的 CGEvent 滚轮 + 像素探针；**无 KimiCU 对照**，按裁决归入 oracle 侧 | `…/224-harness-scroll-lock/steps.md` |
| 64-bold-selection-drawselection | 4 条像素断言（选区带未画出） | 失败面在套件自己的 `channel: cgevent` ⌃⇧N chord + 坐标点击 + 像素探针；**无 KimiCU 对照**，按裁决归入 oracle 侧 | `…/64-bold-selection-drawselection/steps.md` |

证据根：`<worktree>/.local/acceptance/2026-12-06/`（git 外；`summary.md` 是索引）。

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（40 passed / 0 failed）。
- [ ] 4.2 `scripts/gate.sh quick` 绿（由编排方跑）。
- [x] 4.3 反向必红读数逐条记进证据（见报告）。
- [x] 4.4 节点 2 记录按 `proposal.md` 五态表填写；KimiCU 侧的验证缺口如实写。