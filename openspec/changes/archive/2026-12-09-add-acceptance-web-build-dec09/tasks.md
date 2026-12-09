# Tasks: add-acceptance-web-build-dec09

## 1. 合成 Web 桩

- [x] 1.1 新增 scripts/acceptance/stubs/web-stub.mjs：按 method + path 分派 DeepSeek 的 /v1/tools/search 与 /v1/tools/fetch、Tavily 的 /search 与 /extract、其余为 fetch 预检目标（HEAD 无正文、GET 回 text/html）；逐行 JSONL 日志带稳定路由判别字段 kind（deepseek-search / deepseek-fetch / tavily-search / tavily-extract / target）、method / path / authorization（只记 <present> / null，不落 Key 原文）/ body。
- [x] 1.2 startStub({ port = 0, log }) 返回 { server, port, requests, reset, close }；reset 清空内存请求并截断日志文件。
- [x] 1.3 自测 scripts/acceptance/stubs/web-stub.test.mjs：四个 provider 形状、target HEAD/GET、kind 判别（/search 与 /v1/tools/search 不串）、reset；接进 scripts/acceptance/check-suite.sh。

## 2. runner 的 opt-in 与注入

- [x] 2.1 lib/app.mjs 的 launchApp 加 features = []：非空时把 --features <…> 传给 pnpm tauri dev；缺省空数组 ⇒ 命令逐字节不变。
- [x] 2.2 lib/execute.mjs 的 checkScenario 校验 web 只支持 synthetic（闭集合，拼错即报）；configWrite 支持 harness 整表透传（与 front-matter config.harness 同形状、同一 writeConfig 装配）并做形状校验。
- [x] 2.3 run.mjs：选中场景含 web: synthetic 时起桩（整批一份，日志在 env:web-stub.log.jsonl）；每场景重置桩日志、注入 LUMIR_ACCEPTANCE_WEB_ENDPOINTS（deepseek / tavily 同端口、targets.target.test 同端口）、把 features: ["acceptance-web"] 传给首启与 restartApp；非 web 场景删除该变量；收尾 finally 关桩。

## 3. 场景与 fixture

- [x] 3.1 新增 mock fixture harness-mock-web-synthetic-tavily.json（search → fetch → 收尾）与 harness-mock-web-synthetic-deepseek.json（search → 收尾）。
- [x] 3.2 新增场景 913-harness-web-synthetic-backend-switch.md（web: synthetic、tier: full）：Tavily 下 Search + Fetch 各成功一次（JSONL ok:true + provider=tavily）；configWrite 切 DeepSeek 后下一次 web_search 命中 DeepSeek 桩（JSONL ok:true + provider=deepseek）；桩日志按 kind 计数：tavily-search 恰 1、tavily-extract 恰 1、deepseek-search 恰 1、deepseek-fetch 恰 0（切 DeepSeek 后 Tavily 零新增）。
- [x] 3.3 重新生成 scripts/acceptance/COVERAGE.md（343 场景 / 309 item）。

## 4. 文档

- [x] 4.1 scripts/acceptance/README.md 增补「合成 Web 桩（web: synthetic）」一节：opt-in 语义、runner 构建/注入、桩日志的 kind 计数口径、与 web-production-check.sh 的分工。

## 5. 验证

- [x] 5.1 npx --yes @fission-ai/openspec@1.12.0 validate --all --strict 通过（33 passed）。
- [x] 5.2 node scripts/acceptance/run.mjs --check 通过（343 个场景，含 913 与 COVERAGE 一致性）。
- [x] 5.3 bash scripts/acceptance/check-suite.sh 通过（451 tests，含 web-stub.test.mjs 的 4 条）。
- [x] 5.4 bash scripts/acceptance/web-production-check.sh 仍 PASS（源码层 + debug/release 产物层，exit 0）。
- [x] 5.5 新增 / 修改的断言逐条做反向必红实测：web-stub.test.mjs 的「/search 与 /v1/tools/search 不串」即 kind 计数断言的判别依据；web 字段校验的拼错反例、configWrite.harness 形状反例由 --check 判红（两次读数：拼错判红 / 恢复判绿）。
- [x] 5.6 真机 913（node scripts/acceptance/run.mjs 913）由 lead 原生跑（本 worker 无 computer use）：桩计数断言（tavily-search / tavily-extract / deepseek-search 各恰 1、deepseek-fetch 恰 0）与 JSONL ok:true 断言的真实 PASS 证据落 .local/acceptance/。 **读数**：lead 2026-12-09 13:20 真机 PASS（DSH driver，`web: synthetic`；`run.log` 行 `WEB-ACCEPTANCE features=acceptance-web endpoint=…`；桩日志 kind 计数 tavily-search 1 / tavily-extract 1 / target 1 / deepseek-search 1；证据副本 `.local/acceptance/2026-12-09-913/`）。首跑 FAIL（`.local/missions/batch-dec08/native-913-run1.log`）归**测试 oracle 缺陷**：场景配置缺合成 Tavily Key、重启后 ⌘⇧A 把已恢复的 pane 切关；`224aa418` 修正后复跑 PASS（`native-913-run2.log`）。
- [x] 5.7 节点 2 记录按 proposal.md 的「节点 2：归档记录」五态表填写（口径见 docs/process/openspec-workflow.md「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。 见 proposal「节点 2：归档记录」。
