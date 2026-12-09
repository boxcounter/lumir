# Proposal: 真机验收套件按需构建 acceptance-web 并接入合成 Web 桩

- Change ID: `add-acceptance-web-build-dec09`
- 日期: 2026-12-09
- 角色: Alex Lee（方向准入、节点 1 裁决），AI agent（起草）

## Why

Web Search / Fetch 的**成功**链路目前在真机验收层只验到「dev 构建拒绝注入、Tavily 设置面与 Ask 预览、拒绝零外发」（场景 869–876 / 912）。成功路径（真实 WKWebView 里 Search / Fetch 各成功一次、以及把 `config.web_access.backend` 在 Tavily 与 DeepSeek 之间切换后请求改走所选后端）此前只由 `cargo test --features acceptance-web --test web_acceptance` 的本地 socket 装配覆盖（见 `add-harness-web-tavily-dec08` 的 5.5/5.6，场景 912 头部注释也明确「真机成功路径归 lead 真机批」）。

缺口不是产品缺陷，而是**套件能力缺口**：产品侧的注入面（`src-tauri/src/harness/web/acceptance.rs`）已在 `--features acceptance-web` 后编译好、`LUMIR_ACCEPTANCE_WEB_ENDPOINTS` 的 env JSON 形状也已固定（`deepseek` / `tavily` / `targets`），但 runner 至今只会用缺省 dev flavour 起 `pnpm tauri dev`，既没有「只对这些场景加 feature」的开关，也没有把端点指向套件内合成 HTTP 服务的能力。于是这些场景要么只能在 Rust 集成测试里跑，要么要人手起桩、手写 env、手敲 build 命令。

本 change 让 runner 拥有「按场景 opt-in 构建 + 注入合成端点」的能力：`web: synthetic` 的场景由 runner 以 `--features acceptance-web` 起实例、把 `LUMIR_ACCEPTANCE_WEB_ENDPOINTS` 指向套件内合成桩（`scripts/acceptance/stubs/web-stub.mjs`），缺省 dev 构建逐字节不变。合成桩只服务 DeepSeek / Tavily 的合成形状与预检目标站，不需要任何真实 Key、不烧配额。

## What Changes

1. **场景 front-matter opt-in `web: synthetic`**：写错值由 `--check` 挡（闭集合 `synthetic`）；runner 只对这些场景用 `--features acceptance-web` 起 dev 实例并注入 `LUMIR_ACCEPTANCE_WEB_ENDPOINTS`。缺省 dev 构建（其余全部场景）不传 feature、不设变量，与分层前逐字节相同。
2. **新增 `scripts/acceptance/stubs/web-stub.mjs`**：按 method + path 分派 DeepSeek `/v1/tools/search` + `/v1/tools/fetch`、Tavily `/search` + `/extract` 与 fetch 预检目标站（HEAD / GET 回 `text/html`）；逐行 JSONL 日志带稳定路由判别字段（`kind`）与请求形状，供场景按次数断言。自测 `web-stub.test.mjs` 接进 `check-suite.sh`。
3. **`launchApp` 支持 `features`**：非空时把 `--features <…>` 传给 `pnpm tauri dev`（tauri CLI 原样转 cargo）；缺省空数组 ⇒ 命令逐字节不变。
4. **`configWrite` 支持 `harness` 整表透传**：与 front-matter `config.harness` 同形状、同一 `writeConfig` 装配，让 `web: synthetic` 场景能在运行期把 `backend` 从 Tavily 切到 DeepSeek 并重启。
5. **新增场景 913**（`913-harness-web-synthetic-backend-switch`，`web: synthetic`，`tier: full`）：Tavily 下 Search + Fetch 各成功一次；`configWrite` 切 DeepSeek 后下一次 `web_search` 命中 DeepSeek 桩，同一份累计桩日志里 Tavily 请求零新增（按 `kind` 计数断言）。
6. **`web-production-check.sh` 照旧 PASS**：本 change 不碰 `src-tauri`，生产反向断言（源码 / 产物 / 运行态）不受影响；README 增补「合成 Web 桩（`web: synthetic`）」一节。

## Non-goals

- 不改产品代码：`acceptance.rs` / `web_acceptance.rs` / provider / executor / 设置面一字不动；若实现期发现需要超出 acceptance-web 已编译的注入面之外的 product 改动，停手向 lead 上报。
- 不为生产构建新增 endpoint / loopback 白名单 / 代理 / 跳过校验的开关；合成桩与 env 注入只在 `web: synthetic` 场景存在。
- 不新增 tier：`web: synthetic` 不是批次（仍在各自 `tier` 下），只决定「怎么起实例」；它也不与 `requires: bundle` 一一对应（那是通知点击链路的另一条通道）。
- 不把「成功路径」的 Rust 集成测试（`web_acceptance`）搬到真机；那是互补层，不是替代。
- 不新增真实 Key / 配额依赖；合成桩只验证本地 socket 事实。
- 不为 Tavily / DeepSeek 之外的第三个后端预置形状。

## Impact

- 影响的 specs：`harness`（MODIFIED `Web 真实 HTTP 验收装配边界` 一条：加入 runner 的 `web: synthetic` opt-in、合成桩与后端切换场景）。
- 影响的代码/系统：`scripts/acceptance/lib/app.mjs`（`launchApp` 的 `features`）、`scripts/acceptance/lib/execute.mjs`（`checkScenario` 的 `web` 校验 + `configWrite` 的 `harness` 透传）、`scripts/acceptance/run.mjs`（桩生命周期 + env 注入 + feature 传参）、`scripts/acceptance/stubs/web-stub.mjs`（新）与 `web-stub.test.mjs`（新）、`scripts/acceptance/check-suite.sh`、`scripts/acceptance/README.md`、`scripts/acceptance/COVERAGE.md`（重新生成）、两个 mock fixture 与场景 913。**不碰 `src-tauri/`。**
- 关联约束：配置即数据、密钥不明文外泄（桩只记 `<present>` / null，不落 Key 原文）、验收隔离 fail-closed（合成 vault / 隔离 XDG / 独立端口照旧）；不改变 `gate.sh` 三档门禁的判定面。

## 验证口径

- 提案阶段：`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`、`bash scripts/docs-check.sh`（含归档对账）、`node scripts/acceptance/run.mjs --check`、`bash scripts/acceptance/check-suite.sh`、`git diff --check`。
- 实现阶段：新增断言逐条做反向必红（见 tasks 2.3）；`web-stub.test.mjs` 覆盖四个 provider 形状、target HEAD/GET 与 `kind` 判别（「`/search` 与 `/v1/tools/search` 不串」是计数断言的反向必红依据）；`web-production-check.sh` 照旧 PASS（不碰 src-tauri，但仍复跑留证）。
- 真机：`node scripts/acceptance/run.mjs 913` 由 lead 原生跑（本 worker 无 computer use）；场景对 `--check` PASS，真机 PASS 证据落 `.local/acceptance/`。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `add-acceptance-web-build-dec09`：`2f49a808` + 真机首跑修正 `224aa418`（基线 master `d794e495`）；合并 `987127b6` |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 作者 tip `224aa418`：quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；评审 r1 当场复跑同读数，另 `check-suite.sh` 451/451、`run.mjs --check` 343 场景、`web-production-check.sh` exit 0 |
| native PASS | 是 | 场景 913 真机 PASS（lead 2026-12-09 13:20；`.local/acceptance/2026-12-09-913/913-harness-web-synthetic-backend-switch/status.txt` 副本；桩 kind 计数见 tasks 5.6） |
| archived | 是 | 归档提交 `010cda83`；`--archived` PASS（1 条 MODIFIED / 19 段 / 人工恢复 0 / 声明认领 0） |

**归档前（五要件）** — 2026-12-09：

1. **方案已批准**：Alex 2026-12-09 在批次收尾清单上答复「请你安排扩展。」，所批范围即本 proposal 的 What Changes（套件按场景构建 acceptance-web 并接合成 Web 桩，验证 Tavily / DeepSeek 成功路径与切后端）；实现期未扩 scope，未碰 `src-tauri/`。
2. **独立 reviewer**：r1 clean / merge 绑 tip `224aa418`（`.local/reviews/add-acceptance-web-build-dec09/review-r1.md`），P1 / P2 无；P3-1 为协调提示（913 号仅在已撤回 change 的未合并分支 `impl-image-downscale-dec08` 上另有同号场景，该分支不会合入，master 无冲突）。
3. **tasks**：全部勾选。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 行；首跑 FAIL 归测试 oracle 缺陷，不计产品 FAIL。
5. **规格对账**：harness 1 条 MODIFIED；`validate --all --strict` 与 `openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

**关联**：已归档 change `add-harness-web-tavily-dec08` 的 tasks 5.5 / 5.6 当时以 Alex「waive and archive」豁免真机成功路径；本 change 的场景 913 真机 PASS 补上了该证据（归档件不追溯改写，关联只记在此处与 backlog）。
**归档后** — 2026-12-09：

- 归档提交：`010cda83`。
- 包装器输出：`Task status: ✓ Complete`；`~ 1 modified`；`Change 'add-acceptance-web-build-dec09' archived as '2026-12-09-add-acceptance-web-build-dec09'`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`PASS（openspec/changes/archive/2026-12-09-add-acceptance-web-build-dec09：1 条 MODIFIED，对比 19 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后 `validate --all --strict` → `Totals: 32 passed, 0 failed (32 items)`。
