# Tasks: add-harness-web-tavily-dec08

## 1. 配置与后端解析

- [x] 1.1 `harness.web_access` 增加 `backend`（闭集合 `deepseek` / `tavily`，缺省 `deepseek`，键缺席不告警）与 `tavily.api_key`（空串 = 未配置）；
      校验按既有局部 fail-closed 口径：非法 backend / 非对象 tavily / 非字符串 key 产生 `web_access_config_invalid`，安全读数 `enabled=false, approval=ask`，不清空 providers / permissions / origin deny / 另一后端 Key。
- [x] 1.2 `resolve_web_provider` 按 `backend` 分路：`deepseek` 路径逐字保持现行为；`tavily` 路径只要求非空 Tavily Key，返回
      `WebProviderIdentity { provider: "tavily", provider_id: "tavily" }`，`attempts=0` 的未配置路径为 `web_provider_unconfigured`。
- [x] 1.3 设置快照 / patch / revision 覆盖 `backend` 与 `tavily.api_key`：patch 用既有 API Key 编辑口径（替换 / 清除），
      快照只回 `set|unset + hint`，MUST NOT 回完整 Key；页级还原删键；关闭 Web 不删 Key / deny / 历史。
- [x] 1.4 配置写回与回读的单测：缺省、显式 deepseek、切 tavily、缺 Key、非法 shape、revision 冲突、页级还原。

## 2. Tavily 适配器

- [x] 2.1 新增 Tavily provider（`src-tauri/src/harness/web/provider.rs` 或同目录新文件）：官方常量 `https://api.tavily.com`、
      `POST /search` 与 `POST /extract`、`Authorization: Bearer`、`no_proxy`、不跟随 3xx、响应上限沿用 2 / 4 MiB。
- [x] 2.2 Search 请求 / 响应映射：`query`、`count→max_results`、`need_content→include_raw_content:"markdown"|false`、
      `search_depth:"basic"`、`include_answer:false`、`include_images:false`、`include_published_date:true`；
      响应 `title/url/content/raw_content/published_date` 映射到 `WebSource`（`summary` / `authority` null、`site` 取 host）；
      空 `results` 为成功空结果；形状非法 → `web_provider_protocol_error`。
- [x] 2.3 Fetch 映射：`urls:[url]`、`format:"markdown"`、`extract_depth:"basic"`、`timeout:45`；`full` 不发 `query` / `chunks_per_source`，
      `selected_chunks` 发 `query` + `chunks_per_source:3`；`raw_content→content`、`url→source.url`、`title=""`；空 `raw_content` 或只有
      `failed_results` → `web_empty_content`（provider error 脱敏、限长）。
- [x] 2.4 `fetch_modes` 生产声明：Tavily `[full, selected_chunks]`，DeepSeek 恒 `[full]`；能力检查仍读当前活跃适配器，MUST NOT 硬编码。
- [x] 2.5 错误 / 重试 / 超时：408 / 429 / 5xx 沿用初次 + 2 次与 250ms / 1s（`Retry-After` 上限 2s）；432 / 433 归 `web_http_error`
      且不重试；400 / 401 不重试；取消 / deadline / 响应读取语义与现有 executor 共用。
- [x] 2.6 成功 provenance：Tavily 适配器按 `mode` 产出 `full` / `selected_chunks` + `coverage=unknown`；收口
      `FetchProvenance` 保留适配器产物（新增生产构造入口时保持「只有收口能写五字段」）。
- [x] 2.7 Key 脱敏单测：canary Key 不出现在 URL / body / 错误 / request_id / provider_message / 日志 / JSONL / panel / wire。

## 3. 设置面

- [x] 3.1 网页访问区加后端单选（DeepSeek / Tavily，缺省徽标）与状态行：DeepSeek 走既有四态 + 「前往模型接入」；
      Tavily 显示「Key 已配置 / 未配置」并就地提供 Key 编辑（替换 / 清除），不出现「前往模型接入」。
- [x] 3.2 deck 文案与 i18n：后端名、Key 标签、计费口径（搜索 basic 1 credit / Extract 每 5 个成功 URL 1 credit / 免费 1,000 / 月 /
      PAYG $0.008 per credit）、无 Key 提示；两档语言同源，不在 TS 里散落硬编码。
- [x] 3.3 设置面单测：切换后端保存后 snapshot / revision、Key 只回 set|unset、页级还原、Invalid 修复写、切回 DeepSeek 不丢 Tavily Key。
- [x] 3.4 视觉：新增后端行的既有行形态复用（不新增卡片语言）；动过设置面板样式则本地跑 `scripts/gate.sh visual` 并把 GATE RESULT 记进证据。

## 4. 契约与既有场景回扫

- [x] 4.1 `docs/specs/config-reference.md` 的 `1.10 harness.web_access` 增补 `backend` / `tavily.api_key` 两行（默认、取值、生效时机、真源）。
- [x] 4.2 回扫既有 Web 验收场景 869 / 870 / 871 / 872 / 873 / 876 / 886 / 886b：逐条核对「DeepSeek 唯一后端」假设，
      需要按 `backend` 参数化的场景就地改准（只新增 Tavily 场景不算完成）。
      **回扫结果（2026-12-08）**：八条场景的 `config.harness.web_access` 均未写 `backend`，按「键缺席 = deepseek」
      维持现行为，逐条核对无需要改写的期望——869 / 870 / 872 / 873 / 876 / 886b 的 `web_provider_unconfigured` /
      「未解析」断言在 DeepSeek 缺 Key 下不变；870 / 871 的 `HEAD / Range GET` 双路外发断言不受后端名影响
      （870 的文案按 provider=null 回落到 DeepSeek 档）；886 的 `web_mode_unsupported` 仍由 DeepSeek `[full]` 产出；
      876 的「生产 dev 仍只有 official 装配」在 `backend` 缺席时仍只走 DeepSeek official 常量。因此本项不改场景文件。
- [x] 4.3 检查 `web_search` / `web_fetch` 的模型可见描述与「查看详情」文案：不出现「DeepSeek 专用」措辞，后端名按实际解析值呈现。

## 5. 验收装配与测试

- [x] 5.1 `acceptance-web` 端点 JSON 增加 `tavily` 合成 endpoint；**后端只由 `config.web_access.backend` 选择**
      （评审 r1 P2-1：env 不再决定后端；env 若显式写 `backend` 必须与配置一致，否则响亮失败）。测试 provider / transport
      复用生产校验，生产构造器 MUST NOT 接受 endpoint。缺所选后端的端点时响亮失败，不回落另一后端。
- [x] 5.2 真实 socket 断言：Search / Extract 的 method、path、body（`full` 与 `selected_chunks` 两种 body）、请求次数、
      `Authorization` 位置；**经 `ConfiguredWebToolPort::new` 的配置驱动双向零串发**：两个合成端点都接进装配，
      `backend=tavily` 时只打 Tavily（DeepSeek 记录 0），把配置切回 `deepseek` 后只打 DeepSeek（Tavily 计数不增长），
      测试 `acceptance_assembly_follows_config_backend_in_both_directions`；缺 Key / Ask 预览另有独立用例。
      反向必红：把 `acceptance.rs` 的后端选择写反后该测试判红（`reverse-red-backend-selection.log`）。
- [x] 5.3 单测：映射矩阵（含空 results、空 raw_content、failed_results、形状非法、日期字段）、432 / 433、超时 / 取消、fetch_modes 能力检查。
- [x] 5.4 `cargo test --features acceptance-web --test web_acceptance` 通过（**25 passed**）；扩展的断言逐条做反向必红：
      把 Search body 的 `max_results` 期望改错、把 432/433 的 attempts 期望改错、把后端选择写反，三种都实测判红后恢复
      （`reverse-red-body-max-results.log` / `reverse-red-no-retry-attempts.log` / `reverse-red-backend-selection.log`）。
- [x] 5.5 新增真机验收场景 912（`scripts/acceptance/scenarios/912-harness-web-tavily-backend.md`；909 被占用故顺延）：切到 Tavily、无 DeepSeek provider
      时 Search / Fetch 各成功一次；`approval=ask` 下预览显示 Tavily 与 query；切回 DeepSeek 后请求改走 DeepSeek；场景附带合成 vault 与隔离端口。
      **状态（2026-12-08，评审 r1 P3-7 已对齐）**：场景文件已写入，但 **909 已被 `909-harness-steer-preempt-thinking-only` 占用**，
      本 change 顺延取 `912-harness-web-tavily-backend`（910 / 911 由同批图片 change 占用）。场景在 dev 构建下
      安全覆盖「设置面就地 Key / 无 DeepSeek 条目 / Ask 预览按后端呈现 / 拒绝零外发」；Search / Fetch 成功一次与
      「把 `config.web_access.backend` 切回 DeepSeek 后请求改走 DeepSeek」已由 `web_acceptance` 的配置驱动双向测试
      在本地合成端点上覆盖，但**真机 UI 复跑**仍需 `acceptance-web` 构建 + `LUMIR_ACCEPTANCE_WEB_ENDPOINTS`
      **同时给出 deepseek 与 tavily 两个合成端点**（装配按配置选后端，env.backend 若写须与配置一致），归 lead 真机批，
      因此本项保持未勾（原生 WKWebView 项）。**本批已勾：912 真机 UI 部分 PASS，成功路径按 Alex 2026-12-09「waive and archive」豁免（见 proposal 节点 2）。**
- [x] 5.6 场景 912 的断言反向必红：**真机层按 Alex 2026-12-09「waive and archive」豁免**（不再做）；本地已对等价的 socket / 装配断言做反向必红（见 5.4 与
      `.local/reviews/add-harness-web-tavily-dec08/reverse-red-*.log`，含后端选择写反、`max_results` 改错、432/433 attempts 改错的判红）。

## 6. 门禁与收口

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。**读数：Totals: 36 passed, 0 failed（36 items）。**
- [x] 6.2 `bash scripts/docs-check.sh` 通过（含 MODIFIED 无静默丢段、归档队列、backlog 80 行）。**读数：`docs-check: PASS（…验收套件语法与自测通过）`，退出码 0。**
- [x] 6.3 `scripts/gate.sh quick` 通过；动过 `src/**` / `src/**/*.css` 时另跑 `scripts/gate.sh visual`。报告时照抄 GATE RESULT 原文行 + 退出码。
      **读数**：r1 返修后复跑 `GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0
      （`.local/reviews/add-harness-web-tavily-dec08/gate-quick.log`）。
      `scripts/gate.sh visual` 在 r1 前跑了两轮：第一轮 14/15（3 条 IME 场景因测试夹具缺新字段，**oracle 缺陷，已修**）；
      第二轮 `GATE RESULT: 14/15 PASS（SKIP 0）`、退出码 1，唯一失败是 `editing-oracle.spec.ts:1099` 的
      settle 分片 < 60ms 性能断言（实测 60.1 / 61ms）——本 change 未改编辑器 / 解析代码，且同机并行跑着
      其他 agent 的视觉批（load ≈ 9），归「环境 INVALID」，不是产品缺陷；该断言单独复跑 chromium 通过、
      webkit-realua 仍 61ms（见 `visual-editing-oracle-*.log`）。r1 返修按 lead 指定只复跑 quick / web_acceptance /
      production-check；设置面改动的受影响视觉场景 `m734-settings-panel` 单独复跑 **43 passed**（含新增的后端计费分流用例）。
- [x] 6.4 视觉基线未新增 / 未改动；若实现期需要新基线，停手并交 Alex 过目（人肉裁决点，不自行 `--update`）。
      **读数**：`git status` 与 `git diff --stat` 均无 `tests/visual/baselines/**` 改动；m734 设置面板场景本就不做像素断言
      （见该 spec 头部「像素基线待批」注释），新增后端行与说明行分流因此不改变任何入库基线；未执行 `--update`。
- [x] 6.5 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；失败项按「失败与 finding 归类」四类归因。
