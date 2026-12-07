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
> - **验收基线取 (a)（Alex 2026-12-06 裁；2026-12-07 返修按独立评审改成最终整批读数）**：本 change 的
>   验收基线 = 「DSH 驱动下 core 批 = **25 PASS + 8 FAIL（0 INVALID）**」，读数取**最终整批**
>   `.local/acceptance/2026-12-06-r8-final-batch/`（tip `690a00f8`）。逐条归因与证据指针见 `tasks.md` §3。
>   **不得用 `.local/acceptance/2026-12-06/` 的累积索引**（每个场景只留最近一次，112 的最近一次是事后
>   单场景复跑的 PASS，会把整批里的 FAIL 换成 PASS）。
>   8 条里 34 / 39(A) / 96 / 726 有两侧可核的一手证据，117 有「输入已落地」的一手证据，112 判为 flake，
>   39(B) 窗口拖拽 Δ=(0,0) 判为**间歇未归因**（KimiCU 同日同场景该条 PASS、DSH r6 也通过）；
>   224 / 64 的失败面落在套件自己的 CGEvent 通道 + 像素探针上，无 KimiCU 对照，按裁决归入 oracle 侧。
> - 收尾批次并入两处**实现期发现的同子系统缺陷**（随本 change 一并修，见节点 2 的登记）：
>   `lib/app.mjs` 的 `spawnSyncText` 缺 `maxBuffer`（`ps` 输出超 1 MiB → `ENOBUFS` 把场景判成 INVALID）；
>   `lib/execute.mjs` 的 `keyChannel` 硬编码返回某个 harness 的名字（换驱动后证据与报错误报通道）。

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
  新增 `scripts/acceptance/drivers/dsh/`（shim）、可能 `scripts/acceptance/COVERAGE.md`、
  `REVIEW.md`（按 AGENTS.md「重复踩到表内某条时把新现场补进该条证据」的长期授权补现场，不另起条目）。
- 合并顺序：steer 等本 change 的 shim 落地并对照跑过后再合并（Alex 2026-12-06 采纳 B）。
- 关联约束：硬规则「harness 无关」；`scripts/acceptance/README.md` 的用法与已知边界是 canonical。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `feat/harness-agnostic-driver-dec06`，tip 见合并提交；实现提交 `f1082124`（中性化）/ `7c145d27`（shim）/ 真机跑批暴露的 shim 缺陷 `ac4e90d0`、`920f9c57`、`b9f293e0`、`bbd3de45` / 收尾与评审返修 `06863d11`、`acb1bb0f`、`690a00f8`、`95762e72`、`26e584f9`、`264eecb3`；已 merge `origin/master`（`a48fbc71`） |
| released | 不适用 | 本批不打包 |
| machine PASS | 是 | `scripts/gate.sh quick` → `GATE RESULT: 12/12 PASS（SKIP 1）`，退出码 0（tip `a48fbc71`；SKIP 为 `tsc-visual`——该 worktree 未装 `tests/visual` 依赖，本 change 不碰视觉代码）；`bash scripts/acceptance/check-suite.sh` 全绿（exit 0，绑定同一 tip；计数随每轮加单测漂移，故不写死数字）；`node scripts/acceptance/run.mjs --check` exit 0；`openspec validate --all --strict` 全绿（exit 0，绑定同一 tip；items 数随归档漂移，故不写死数字）；`docs-check.sh` PASS |
| native PASS | 部分（基线 (a)） | DSH 驱动一侧：`--batch core` 33 场景 **25 PASS + 8 FAIL，0 INVALID**（最终整批，tip `690a00f8`，证据 `.local/acceptance/2026-12-06-r8-final-batch/`；逐条归因见 `tasks.md` §3 的基线表，含注入 / 粘贴 flake 族）。**KimiCU 一侧本机跑不了**（无 `kimi-cu`），是本 change 的已知验证缺口 |
| archived | 是 | 归档提交 `00f97226`；`node scripts/openspec-archive-check.mjs --archived harness-agnostic-driver-dec06` → `openspec-archive-check: PASS（… 没有 specs/ 增量，无需对账）`，退出码 0（2026-12-07）；归档时五项真机验证尚未完成，见下文「归档后记录（真机验证）」 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 实现期发现的同子系统缺陷（随本 change 一并修，2026-12-06 收尾批次）

1. `scripts/acceptance/lib/app.mjs` 的 `spawnSyncText`：`execFileSync` 的缺省 `maxBuffer` 是 1 MiB，而它跑的
   是 `ps -axo pid=,pgid=,command=`（整张进程表）。机器忙时（多个构建 / 测试并行）输出超限 → `ENOBUFS`，
   把**与产品无关**的场景判成 INVALID（首轮真机跑批把场景 67 判成「运行环境无效」即此）。
   **已修**：显式 `maxBuffer: 64 MiB`（进程表正常是几百 KB 量级，超限只可能是真的异常）。
2. `scripts/acceptance/lib/execute.mjs` 的 `keyChannel`：硬编码返回某个 harness 的名字当「驱动通道」标签，
   换驱动后证据与报错会误报通道（DSH 驱动下按键注入走 shim）。已核**无场景写该 `channel` 值**
   （只有 `cgevent`）。**已修**：标签改由 `CuClient.driverLabel`（MCP `initialize` 的 `serverInfo.name`）
   提供，缺省退成中性的 `driver`；`channel:` 的合法取值集合不变（仍只 `cgevent`）。

### 726 的归因登记（本 change 只登记，不改断言；修断言是另一个 change，Alex 2026-12-06 已同意立项）

- **4 条形状正则可由 Rust 源码证明必然不匹配**：`ExplicitSkillTrace` 的字段序是 `name` → `raw_name` →
  `status`（`src-tauri/src/harness/turn.rs:661-679`；`raw_name` 是 `#[serde(default)]` 且不 skip，恒在中间），
  而正则要求 `"name":"…","status":"done"` 相邻；留存消息的键序是 `role` → `content` →
  `lumir_skill_trace` → `lumir_user_origin`（`src-tauri/src/harness/attachments.rs:820-832`），
  而正则要求 `content` 在 `role` 之前、`text` 在 `type` 之前。
- **1 条计数断言**（`env:harness/sessions/acc-hybrid/*.jsonl` 数 `"kind":"llm_request"` 恰 1 行）的 glob
  数了整个目录：**单独跑 PASS（命中 1 行）、整批跑 FAIL（命中 7 行）**。
- **2026-12-06 曾复跑 726 并补三条正观测**（composer 值含 `resume`、transcript 出现用户回声 `resume`），
  当时两条都 PASS。**但这批读数已被后续同场景跑批覆盖、未留存**（四个证据目录的 `726-*/ax/` 现在都只有
  `01-03-恢复会话清单.txt`，`grep -c resume` 在所有 726 `steps.md` 里都是 0）——因此**不再拿它当
  「shim 无缺陷」的依据**。726 的 shim 侧结论改由 P1-1 的修复与待验项承担（2026-12-07 返修，独立评审 P2-1）。

### 注入 / 粘贴 flake 族（07 / 08c / 114 / 112）与 P1-1

- r6 与 r8 之间**干净对翻**：r6 = 07 / 08c / 114 FAIL、112 PASS；r8 = 07 / 08c / 114 PASS、112 FAIL。
- 07 / 08c 的失败签名是 `type_text` 的 `dispatched: true` 假绿（目标串出现 0 次、编辑器内容前后逐字节一致，
  工具却回 `ok: true`）——即独立评审 **P1-1**，已在驱动里修：`type_text` 三条分支统一在 `app.typeText` 之前
  `await app.activate()`，并加**落地自验**（注入前后各读一次树、比对目标控件 value，纹丝不动回 `ok: false`）。
- **待验**：07 / 08c 各复跑 3 次确认 flake 消失——因 Alex 2026-12-07 冻结真机验收而未做。

### 归档后记录（2026-12-07）

- 合并与推送：分支 tip `82760ae8` 合并进 master（合并提交 `604f401b`），已 push 到 `origin/master`。
- 合并前门禁（master `604f401b`）：`GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；日志 `.local/missions/steer-dec06/gate-quick-master-driver.log`。
- 归档提交：`00f97226`；包装器输出 `Task status: 14/15 tasks`（未勾的一条是 3.3 KimiCU 侧，已就地写放弃理由）、
  `Change 'harness-agnostic-driver-dec06' archived as '2026-12-07-harness-agnostic-driver-dec06'.`；修链 0 处；
  `openspec-links: PASS（校验 733 条相对链接，全部可达）`。
- `--archived` 审计：`openspec-archive-check: PASS（… 没有 specs/ 增量，无需对账）`，退出码 0，2026-12-07。
- 归档跟踪队列条目已按 backlog 卫生核销删除。

### 归档后记录（真机验证，2026-12-07）

**顺序说明**：本 change 在五项真机验证完成**之前**就归档了（编排方的顺序失误）。上表 native PASS 行如实反映归档那一刻的状态
（r8 整批 25 PASS + 8 FAIL + 待验项）；本节记录冻结解除后补做的真机验证。

- 绑定 tip：master `00f97226`（代码与合并提交 `604f401b` 相同）。驱动 `LUMIR_CU_BIN=scripts/acceptance/drivers/dsh/bin.mjs`，临时 `DSH_HOME`。
- 证据：`.local/acceptance/2026-12-07-post-p1/`（含 `report.md`）。
- **五项待验全部通过**：
  1. `07-recovery-paths` / `08c-crash-recovery` 各复跑 3 次全 PASS（本轮合计 07 = 7/7、08c = 7/7）；r6 的失败签名
     （目标串 0 次 + 编辑器内容逐字节一致 + 工具回 `ok: true`）零复现。
  2. `type_text` 落地自验的假红面：core 批含 `do: type` 的 5 条场景（07 / 08c / 09 / 239 / 42）整批 5/5 PASS，无新增假红。
  3. `42-non-md-edit-guardrails` 单跑 + 整批 2/2 PASS。
  4. **整批 `--batch core`：26 PASS + 7 FAIL + 0 INVALID**（33 场景）。与 r8 基线（25 + 8）逐条对差异：**只有 112 由 FAIL 翻 PASS，
     其余 32 条状态完全一致，无新增 FAIL、无 INVALID**。
  5. flake 频率：112 / 114 各 4/4 PASS；07 / 08c 各 7/7 PASS。112 在 r8 的 `waitFor` 超时未复现。
- 7 条 FAIL 与 r8 同型：117（像素 y≈723）、224（像素底部带）、34（modeline 合并静态文本）、39（3 条合并文本 + 窗口拖拽 Δ=(0,0) 间歇）、
  64（选区像素）、726（4 条形状正则）、96（who 行合并）。即已立项的 `fix-stale-acceptance-oracles-dec06` 要修的 oracle 陈旧 / 像素面。
- **未发现新的 shim 缺陷**：0 INVALID、整批 `[动作]` 失败 0、run.log 无 driver 错误 / 重试 / 截断行。
- 现场登记：一次 `run_code` 的 120s 上限打断了第 3 轮 07+08c，套件 SIGTERM 释放锁后留下本轮 dev 实例
  （pgid 52313 / app pid 52515，`target/debug/lumir`，起于 2026-12-07 00:54:47）；按套件 dev 收尾语义对该进程组发 SIGTERM、
  核实整组退出且 1430 释放后复跑；未触碰其它实例，未用 SIGKILL / pkill。
- **native PASS 的最终读数**：DSH 驱动一侧 `--batch core` **26 PASS + 7 FAIL + 0 INVALID**（P1-1 与第二轮修复之后）。
  KimiCU 一侧本机仍跑不了（无 `kimi-cu`），是本 change 的已知验证缺口。

### 归档后补记（2026-12-07）：39 窗口拖拽项的归因更新

归档记录把 39 的「窗口位置随拖拽移动（Δ ≥ 8pt）」记为「间歇、未归因」，依据是 KimiCU 同日 PASS、DSH r6 通过、r8 出现 Δ=(0,0)。
2026-12-07 在 `fix-stale-acceptance-oracles-dec06` 的 core 批（证据 `.local/acceptance/2026-12-07-stale-oracles/`）里，
**DSH 驱动下该条 4 次全部 Δ=(0,0)**（主批 + 单跑复验 + 另两次），KimiCU 同日同代码仍 PASS；
拖拽自报 `mode=5 target=128,61 cursor_before=386,198 cursor_after=248,101 frontmost=lumir`，而 `window_bounds` 保持 `(8,40) → (8,40)`。

⇒ 归因从「间歇未归因」更新为「**疑似 DSH 驱动拖拽通道保真缺陷，待查**」。它不是 `fix-stale-acceptance-oracles-dec06` 的断言问题
（该 change 只改 39 的 3 条静态文本判据，均 PASS），也不是产品回归（KimiCU 侧同代码 PASS）。
后续处理待 Alex 裁决是否另立 change 查驱动拖拽保真；本补记只更新归因，不改归档时的基线读数。

同批另记一条驱动侧瞬时项：159 的 `WINDOW_CHANGED: Window moved or resized during capture`（主批 67/99 中断，单跑复验 99/99 PASS）——
作者建议给 shim 的该错误加一档有界重试（与 AX 读 `-25201` 同档），未实施。

### 归档后补记（2026-12-07 11:56）：39 窗口拖拽项——「疑似驱动缺陷」的归因已被探针证伪

上一条补记（`de8bb94c`）把 39 的「窗口拖拽 Δ≥8pt」实测 Δ=(0,0) 归因为「疑似 DSH 驱动拖拽通道保真缺陷，待查」。
**该归因作废，由本条取代。**

探针（change `fix-dsh-driver-drag-fidelity-dec07` 的 tasks §1，只诊断不改行为；证据 `.local/acceptance/2026-12-07-dsh-drag-probe/`）逐条证伪了四条候选假设：

- **H1 落点不在 drag region**：不成立——AX hit-test 显示 `(128,61)` 与 `(608,61)` 都命中 42pt 高的标题栏 `AXSectionHeader @8,40 1200×42`，无阻断元素。
- **H2 窗口非 key / main**：不成立——拖拽全程 150ms 采样 `focusedWindow=true main=true mainFrame=@8,40 1200×800 frontmost=lumir`。
- **H3 shim 前序状态不同**：不成立——场景 39 拖拽前没有任何 click / hover；`cgevent-click.swift` 的 mode 5 在按下前显式 `moveCursor` 到目标点、每个事件带显式 `mouseCursorPosition`；
  三次不同指针起点（386,198 / 962,701 / 248,101）全部 Δ=(0,0)。
- **H4 CGEvent 相位（shim 级）**：不成立——A/B 探针的 Phase A **不连任何 DSH 驱动**（纯 launchApp + injectDrag）照样 Δ=(0,0)。

决定性事实：① 无 shim 也复现；② 同一 CGEvent 通道对 **Safari 原生标题栏**也拖不动（指针确实在动，但没有任何窗口响应）；
③ 产品拖拽相关代码 0.22.0 → 0.23.0 逐字节未变（`src/` 只动 harness-panel / ipc / bindings，`src-tauri/` 只动 harness steer，均无 drag / window / performWindowDrag）。

**结论**：不是 shim 缺陷（shim 的 8 个工具里没有 drag；拖拽走 `lib/execute.mjs` → `lib/drive.mjs` 的 `injectDrag` → `lib/cgevent-click.swift`，与驱动无关），
也不是 `lib/**` 的判定语义问题——是**合成鼠标拖拽在当前 DSH 会话环境不触发原生窗口拖拽**，属全局现象，非 Lumir / Tauri 特有。

**未坐实的归因**：本会话常驻的 DSH Computer Use 原生 helper（`dsh-cua-native --serve`）可能在 window server 层拦截 / 改写合成鼠标事件（输入监控 / event tap）；
这是与 2026-12-06 KimiCU 侧 PASS 最主要的环境差异。探针**没有**停它验证（它是本会话的 CUA 基础设施，停了会断本会话），验证留给编排方在无 DSH CUA 的环境复跑。

### 归档后补记（2026-12-07）：helper 假设被证伪；CUA helper 已恢复

上一条补记把 39 拖拽不动的未坐实归因指向「本会话常驻的 DSH Computer Use 原生 helper 可能在 window server 层拦截 / 改写合成鼠标事件」。**该假设已被证伪。**

- 编排方临时停掉 helper（SIGTERM，pid 34270；当时 40 小时仅 13 分钟 CPU、无客户端连接）后，跑「**不连任何 DSH 驱动**的 Phase A 拖拽探针」，结果仍 `delta=(0,0) moved=false`。
- 因此窗口拖拽不生效与 DSH CUA helper 无关，也与 shim 无关（Phase A 不连驱动）。结合「同一 CGEvent 通道对 Safari 原生标题栏也拖不动」，
  当前结论是：**这台机器当前环境下，套件的合成鼠标拖拽不触发原生窗口拖拽**（全局现象；指针位移真实发生）。**根因未定**，已作为 finding 登记（证据 `.local/acceptance/2026-12-07-dsh-drag-probe/`）。
- 现场处置如实登记：helper 被停后，`open <app>` 与直接执行二进制（报 `Shared helper requires SHA-256 runtime key, absolute runtime directory and positive startup timeout`）都未能拉起；
  最终由**宿主按需拉起**恢复——本会话随后一次 CUA 调用触发（pid 40498，launchd 作业重新注册，`getCapabilities` 读数正常）。即「DSH 会按需拉起 helper」在本次得到实证。
