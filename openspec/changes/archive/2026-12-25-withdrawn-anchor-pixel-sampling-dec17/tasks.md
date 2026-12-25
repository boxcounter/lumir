# Tasks: anchor-pixel-sampling-dec17

> 提案阶段（修订）：全部未勾。节点 1 通过后才开始实现；**断言先行**——第 1 组的新断言先写、先实测判红，再动探针与场景。

## 1. 断言先行（先写、先红）

- [ ] 1.1 在 `scripts/acceptance/lib/execute.test.mjs` 先写 schema / 静态校验用例：`pixel` 点拒绝 `x/y`（给「写死坐标形态已删除」文案）、空 `anchor`、`text` 与 `name/any` 混写、未知键、`at` 越界、`dx/dy` 非数值、`nth/char` 非负整数、`char` 越界（若可静态判）、空 `text` / 非法 `scope` 类型；合法文本锚点 / AX 节点锚点不报 problem；`same` / `differ` 每组 ≥2 点、`contrast.min` 必填不变。
- [ ] 1.2 先写纯函数用例：文本匹配（字面出现枚举 → `nth` → `char` → 节点 offset 映射，含跨 inline 节点）、viewport box → 窗口点（1 CSS px = 1 窗口点、`devicePixelRatio` 不乘）、`window.innerWidth/innerHeight` 与窗口矩形不一致时报错、AX bbox（截图像素）→ 窗口点逆比例、`at` + `dx/dy`、`pointToShotPx` 只在最终取整一次、`patch` 行为不变。
- [ ] 1.3 先写探针协议用例（fake driver / fake HTTP）：一次像素断言里多个文本锚点批量 command / report；`ok:false` 的原因透传为断言 FAIL；探针端点不可达 / `bundleBinary()` → `InfraError`（INVALID）；`--check` 不触碰网络。
- [ ] 1.4 **新增 / 修改的断言逐条做反向必红实测**：`anchor.text` 改成不存在的子串 → FAIL 带「找不到 / 0 处匹配」且不回退坐标；`nth` 越界 / `char` 越界 / 缺省 `nth` 多匹配 → 各自明确 FAIL，加 `nth` / 精确 scope 后绿；scope 无元素 / 多元素 → FAIL；文本在 `display:none` / 视口外 → 「不可见 / 不在视口」；`innerWidth` 与 bounds 不一致 → 窗口原点口径 FAIL；fake page 移动文本 → 解析点跟着移动；把 `pixel` 点改回 `{x,y}` → `--check` 报红；把锚点偏移改到纯色带 → 标定先红。恢复输入后逐条判绿；两次读数与证据路径记进 `.local/` 与任务记录。

## 2. 页面探针与锚点解析实现

- [ ] 2.1 新增只读页面探针：
  - `scripts/acceptance/lib/text-anchor-probe.mjs`（runner 客户端 + 转换 / 校验）
  - `scripts/acceptance/driver/text-anchor-probe-driver.mjs`（页面侧解析）
  - `vite.config.ts` 同 `styleProbe` 的 plugin / middleware：只在 `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_TEXT_ANCHOR=1` 时注入 driver 并挂端点（如 `/__lumir-acceptance-text-anchor`）；生产构建 / 普通 1420 dev 不可见。
  - `scripts/acceptance/run.mjs` 扫场景 steps / teardown，有 `expect.pixel.anchor.text` 时设 `LUMIR_ACCEPTANCE_TEXT_ANCHOR=1`（同 `needsLayout` / `needsStyleProbe` 写法）。
  - 协议复用现有 command/report 轮询（同 `layoutProbe` / `quoteProbe`）；一次 `pixel` 断言批量发所有文本锚点。只读：不写 DOM、不 dispatch、不动焦点 / 选区 / 滚动。
- [ ] 2.2 页面侧解析：`scope`（CSS 选择器，缺省全文；必须恰好 1 个元素）内 `text` 字面出现 -> `nth`（缺省唯一才合法）+ `char`（0 起）→ 字符盒。CodeMirror scope 走 `EditorView`：`view.state.doc.toString()` 找出现 → `view.coordsAtPos(pos, 1)`（及 `pos+1` / Range）取盒；隐藏 / replaced widget 无可见矩形时用 `view.domAtPos` / `view.posAtDOM` + scope 内可见 DOM 文本 Range 定位。普通 DOM scope 用可见文本节点拼接 / offset 映射 + `Range.setStart/setEnd` + `getClientRects()`。返回 `{ box, path: "cm"|"dom", occurrences, matchedIndex, charIndex, viewport }`；找不到 / 歧义 / 越界 / 不可见 / 视口外各给不同错因。
- [ ] 2.3 runner 侧：收到探针 box 后校验 `|window.innerWidth − bounds.w| ≤ 1` 且 `|window.innerHeight − bounds.h| ≤ 1`（不一致明确 FAIL）；记录 `devicePixelRatio / screenX / screenY` 但**不乘 dpr**；把 viewport CSS px 的盒当窗口点，套 `at` + `dx/dy` 得最终窗口点；调用现有 `sampleWindowPx` → `pointToShotPx`（不新增截图像素换算）。初始化 / 端点在 bundle 时抛 `InfraError`（INVALID），不按产品 FAIL。
- [ ] 2.4 `pixel` 点 schema：新增文本锚点 `anchor: { text, nth?, char?, scope? }` 与 AX 节点锚点 `anchor: { role?, name?, any?, nth? }`（同 click target 的 `findNode` / `findByAny`，来自同一份 `mode=full` 快照，必须有 bbox，无则明确失败）；统一 `at` / `dx/dy`。**删除** `pixel` 点 `x/y` 分支与旧校验；`--check` 报错文案明确。`same` / `differ` / `contrast` 都走同一解析；阈值 / 语义不变。
- [ ] 2.5 证据读数：记录 `scope / text / nth / char / path / 命中字符盒 / at / dx/dy / 最终窗口点 / 截图像素`；AX 节点锚点记录选择子、节点 #index role/name、bbox(px)、窗口框、at、dx/dy；记录 `innerWidth/Height / devicePixelRatio`。失败时错误公式带锚点原文与区分错因；无坐标回退。
- [ ] 2.6 `node scripts/acceptance/run.mjs --check` 通过；既有全部场景静态校验零新增 problem（已迁移场景通过新形态校验）。

## 3. 标定步（第二道防线；D3 / D4）

- [ ] 3.1 为 8 个场景的全部 **14 个 `contrast` 点**（64×1、66×1、68×4、117×4、118×1、120×1、224×1、232×1）各加一条同锚点（同 scope / text / nth / char / at / dx / dy，或同节点 anchor）、低阈值的 `contrast` 标定断言（label 以「标定」开头，排在终判前），判「采样方块非纯底色」；阈值按当次真机读数标定（高于噪底、低于终判 `min`），终判阈值一字不改。
- [ ] 3.2 117、118 在状态改变前各加锚点标定：117 在键入第二行后的两行态（进入第三次 ⌃A / ⌃E / ⇧Enter 之前）；118 在最后一次 ⇧Enter 前的十行态；用与终判相同的文本锚点 / 偏移。118 的 `same` 空行点不套非纯底色标定。
- [ ] 3.3 复用并保留 66、68 既有「标定采样点」步骤；核对 14 个 contrast 标定与既有标定都在真机读数里出现过。反向验证：把锚点偏移改到空白 → `steps.md` 中先红的是「标定」；终判即使随后也红，归因写「标定（oracle 漂移）」不是产品缺陷；恢复后绿。
- [ ] 3.4 标定步不新增断言类型 / 不改执行器短路语义（D3 A）；README 写清「标定」label 约定、阈值选择与归因口径；锚点是第一道防线，标定是第二道。

## 4. 迁移清单（逐场景，全部改锚点，真机重跑）

> 证据落 `.local/acceptance/<日期>/<场景>/status.txt`（git 外）；每场景完成后在勾选项下留证据指针。**不得只改语法**：每点按真机快照重标 `text/nth/char/scope/at/dx/dy`，确认采样方块仍落在预期承载面，逐场景真机重跑。

- [ ] 4.1 **64-bold-selection-drawselection**（7 条 / 14 点）→ **文本锚点 14/14**：编辑器 scope（`.editor-pane .cm-content`）锚 `"粗体段"`、首行 `"选区的起点这一段全是普通文字。"`、末行 `"选区到这一行结束。"`；选区带 / 行尾 / 左缘外 / 下方空白点用同一行文字 + `dx/dy`；补 §3.1 的 1 个 contrast 标定；真机重跑 PASS 记证据。
- [ ] 4.2 **66-code-block-selection**（13 条 / 25 点）→ **文本锚点 25/25**：编辑器 scope 锚 `"code line one/two/three"`、`"这是第一段普通文字"`；代码行带、笔画、块外参照用行文字 + 偏移；复用既有标定步；补 §3.1 的 1 个 contrast 标定；真机重跑 PASS 记证据。
- [ ] 4.3 **68-selection-contrast**（19 条 / 34 点）→ **文本锚点 34/34**：编辑器 scope 锚 `"第一段正文"`、`"引用块里的"`、`"MMMM"`、`"粗体"`（`char` 定位「体」）、`"行内码"`；左缘外 / 行尾带用对应行首字符 + `dx/dy`；eink 强调段用文本锚点（不再手写 `(510,212)`）；保留既有「标定采样点」；补 §3.1 的 4 个 eink contrast 标定；把场景里「pixel 只吃窗口局部坐标、不支持锚定」的旧句改准；真机重跑 PASS 记证据。
- [ ] 4.4 **117-harness-composer-soft-break**（4 条 / 4 点）→ **文本锚点 4/4**：scope `.lumir-hp-composer .cm-content` 锚 `"hnl-brk-aa"`、`"hnl-brk-cd"`、`"hnl-brk-gg"`（`char` 字形）；补 §3.2 标定；不再用 composer bbox 底边偏移；真机重跑 PASS 记证据。
- [ ] 4.5 **118-harness-composer-autoscroll**（2 条 / 3 点）→ **文本锚点 3/3**：composer scope 锚 `"l10"` 的字符盒；空行 / 行右侧空白用 `"l10"` + `dx/dy`；补 §3.2 标定；真机重跑 PASS 记证据。
- [ ] 4.6 **119-toast-anchor-pane**（2 条 / 4 点）→ **文本锚点 1 点引用 + AX 节点锚点 3 点引用**：左 pane 右下角锚 `.lumir-toast` 的 `"已保存"` 字符盒 + 右内边距偏移；右 pane 空白锚 `{role: AXList, nth: 0}` bbox 顶缘 + 偏移；右 pane 右下角锚 `{role: AXWindow}` bbox 右下角 + 偏移（`at {x:1,y:1}` + 负偏移）；核对三个点仍落原承载面；0 个 contrast 点，不新增对比标定；真机重跑 PASS 记证据。
- [ ] 4.7 **120-list-lazy-continuation-indent**（1 条 / 1 点）→ **文本锚点 1/1**：编辑器 scope 锚 `"x"` 字符盒；补 §3.1 的 1 个 contrast 标定；真机重跑 PASS 记证据。
- [ ] 4.8 **224-harness-scroll-lock**（1 条 / 1 点）→ **文本锚点 1/1**：`.lumir-hp-transcript` 锚末行 `"底部一行带必须有字形。"` 的字符盒（要求已可见）；补 §3.1 的 1 个 contrast 标定；真机重跑 PASS 记证据。
- [ ] 4.9 **232-harness-ctxpop-width**（1 条 / 1 点）→ **文本锚点 1/1**：`.lumir-hp-ctxpop` 锚 `"越过 85% 警示线"` 字符盒（hover 显示时）；补 §3.1 的 1 个 contrast 标定；真机重跑 PASS 记证据。
- [ ] 4.10 **266-selection-delete-widgets**（3 条 / 10 点）→ **文本锚点 10/10**：编辑器 scope 锚表格 cell `"cx"`、`"d"`、`"甲"`（`nth` 消歧）与 `"段落一句。"`、`"列表项"`、`"引用一句"` + `dx`；0 个 contrast 点；真机重跑 PASS 记证据。
- [ ] 4.11 **`geom.painted` 复核**：7 个场景 / 8 条断言（106、121、160、163、165、220×2、231）确认全部是 `geom.target` 节点 bbox，无写死坐标、本轮不改（grep / 静态核对；不新增场景）。
- [ ] 4.12 迁移完成后把 10 个 pixel 场景真机结果汇总（场景、PASS、`status.txt` 绝对路径、日期、锚点文字 / 偏移 / 标定阈值）写进 mission 记录 / 节点 2；失败按四类归因，不混算。全部 `pixel` 点已无 `{x,y}`：`grep` 确认 `pixel` 断言的点和 `--check` 都不再接受 / 使用坐标。

## 5. 文档更新与 AI 入口

- [ ] 5.1 更新 `scripts/acceptance/README.md`：`pixel` 断言表与「为什么存在 / 边界」节写清新形态（文本锚点 `text/nth/char/scope`、AX 节点锚点、`at` / `dx/dy`、坐标空间与 viewport/dpr 口径）；「已知边界」写清「文本锚点走 dev-only 页面探针（bundle INVALID）」「WKWebView coordsAtPos / Range 整数截断 ≤1px」「文本只返回可见字符盒；找不到 / 不可见 / 歧义明确失败」「写死坐标语法已删除」「标定步 label 与归因」；列出 10 个迁移场景的锚法。
- [ ] 5.2 更新受影响场景的注释 / 文档：117 / 118 锚点与标定说明；64 / 66 / 68 / 119 / 120 / 224 / 232 / 266 的锚点来源与偏移；68「pixel 不支持锚定」旧句删除；记标定阈值证据；不改断言语义与终判阈值。`COVERAGE.md` 仅在 id / 断言页变化时重生成（本 change 不新增场景）。
- [ ] 5.3 **AI 入口（按流程豁免并写理由）**：本 change 只改真机验收套件的断言定位、场景与流程文档，**不改用户可见功能、不新增 harness 工具、不新增 capability**（`.openspec.yaml` 的 `skip_specs: true`，无 spec delta），所以不需要生成 `lumir` skill，也不需要往 `scripts/lumir-skill-exempt.json` 加条目（该清单按 capability 索引）；在任务与节点 2 记录写明此豁免理由，并保留 docs-check 的 `node scripts/gen-lumir-skill.mjs --check` 原样通过。
- [ ] 5.4 不触碰 `src/**`、`src-tauri/**`、`tests/visual/baselines/**`；`git diff --stat` 复核 scope 只有验收套件 / README / change 制品（`vite.config.ts` 探针注入属验收工具改动，记录）。

## 6. 验证、真机实测与收尾

- [ ] 6.1 `node --test scripts/acceptance/lib/execute.test.mjs`（或 `bash scripts/acceptance/check-suite.sh`）全绿，含新增探针 / 转换 / 静态校验 / 反向必红用例。
- [ ] 6.2 `node scripts/acceptance/run.mjs --check` 退出码 0；10 个 pixel 场景真机重跑证据齐（§4.12）。
- [ ] 6.3 **真机实测（探针精度与口径）**：在 64 / 66 / 68 / 232 中至少取 3 个代表字（如 68「体」、64「粗体段」、66 代码行字、232 气泡警示句），记录探针返回窗口点 → `pointToShotPx` → 截图像素，与截图实际墨迹中心 / 7pt 采样方块对照；记录 WKWebView `coordsAtPos` / Range 的截断误差（预期 ≤1px）与是否稳定过 `min: 60`；记录 `window.innerWidth/innerHeight`、窗口矩形、`devicePixelRatio`、`screenX/screenY`，确认 CSS px = 窗口点、dpr 未参与换算、overlay titlebar 下视口原点 = 窗口原点。证据落 `.local/acceptance/`；误差超预期先查口径，不放宽阈值。
- [ ] 6.4 **真机重跑 10 个 pixel 场景**：逐个 `node scripts/acceptance/run.mjs <id>`（或等价批次）；每次 PASS 记录 `.local/acceptance/<日期>/<场景>/status.txt`，核对 14 个 contrast 标定与 117/118 标定步读数出现；117/118 等 dev-only 文本锚点场景确认走 dev。
- [ ] 6.5 **dev-only 行为核对**：确认 `bundleBinary()` 时文本锚点断言抛 `InfraError`（INVALID，不是 FAIL）；端点缺失 / 探针未就绪也按 INVALID；默认 dev 路径正常。
- [ ] 6.6 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 6.7 `bash scripts/docs-check.sh` 通过；同时记录 `bash scripts/gate.sh quick` 的 `GATE RESULT` 原文行与退出码（按报告口径单列 SKIP）。
- [ ] 6.8 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）：implemented / released / machine PASS / native PASS / archived 五行各自带证据指针；失败项按「失败与 finding 归类」四类归因，不混算。
- [ ] 6.9 实现完成后回看 proposal 的 D1–D4 裁决记录；如实现期发现范围变化（例如某点无法锚定、需要恢复坐标形态、或探针需 bundle 支持），先更新 proposal 并重新走节点 1，不静默扩 scope。
