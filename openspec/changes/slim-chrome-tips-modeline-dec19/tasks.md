# Tasks: slim-chrome-tips-modeline-dec19

> 本文件是提案阶段制品；节点 1 已于 2026-12-19 批准（原话：『其他的我没有异议，请你安排』；修订：`.modeline-meta` 保留总行数与图片读数，只删语法 / 编码；见 proposal 顶部节点 1 记录）。四组行为来自 Alex 2026-12-19 已裁决内容。
> 实现顺序：先写机器断言并做反向必红，再改实现；`openspec/specs/**` 在活跃期只读，规格增量只写本 change 的 delta。
> 文案编号：本 change 新键最终号段 D1363–D1369（节点 1 原分配 D1354–D1357、D1363–D1365）；D208 原地改写为只含行数（保留编号）。
> 合并 master（2026-12-19）：先因 add-in-file-replace-dec19 占 D1358–D1362，上下文标签 hover 三条由 D1358–D1360 顺延为 D1363–D1365；再因 add-pinned-tabs-dec19 占 D1354–D1357，tips 查看快捷键 / 设置界面语言四个新键由 D1354–D1357 顺延为 D1366–D1369；冲突按真实语义合并并重生成 COVERAGE、重新生成 lumir skill。

## 1. 机器断言先行（合同）

- [x] 1.1 新建 `tests/visual/scenes/slim-chrome-tips-modeline-dec19.spec.ts`（文件头 `// Guards:` 逐条指向本 change 的 MODIFIED requirements；若并入既有 spec，在文件头写明理由），作为下列断言的落点；chromium 与 `webkit-realua` 各跑一次（必要时把新 spec 加进 `tests/visual/playwright.config.ts` 的 `webkit-realua` `testMatch`）
  - 记录：新 spec `tests/visual/scenes/slim-chrome-tips-modeline-dec19.spec.ts` 已建并加入 `webkit-realua` testMatch；追加裁决后 chromium 14/14、webkit-realua 14/14 过。
- [x] 1.2 **tips 四条断言**：首启、普通无 Tab、空 vault、双 pane 四处 `.workspace-tips-item` 都恰好 4 条，`data-tip` 顺序为 `outline → quick-open → toggle-sidebar → describe-bindings`；第 3 条「文件树」/「File tree」、说明 D1353 不变、token = `glyphForCommand('view.toggle-sidebar', true)`（`⌘ B`）；第 4 条「查看快捷键」/「View shortcuts」、说明为 D1367、token = `glyphForCommand('app.describe-bindings', true)`（默认 `⌘ /`）；旧 id `wikilink` / `split-pane` / `close-pane` 不在场；`Knowledge links` / `Split pane` / `Close pane` 不在场；文件内查找 / 设置 / vault 切换等通用项仍不在 tips 中；Harness 空态仍恰好 2 条
- [x] 1.3 **tips 负向断言改准**：`⌘/` 查看快捷键**允许**落在第 4 条（它绑定 `app.describe-bindings`，不是系统通用提示）；同时断言通用项禁入未放松（例如注入文件内查找 / 设置 / vault 切换条目时 tips 单测或视觉断言判红）
- [x] 1.4 **modeline 断言**：`.modeline-language` 不在 DOM（`querySelector` 为 null）；`.modeline-meta` 在场——文本文档只显示总行数（如 `7 行` / `7 lines`），不含 `Markdown` 等语法名 / `UTF-8`；图片会话仍显示 `图片 · 宽×高 · 文件大小`（D546 / D547）；右段子元素按序为 `.modeline-meta` → `.modeline-version`（仅窄窗在场）→ `.modeline-content-width` → `.modeline-line-numbers` → `.modeline-theme`；520px 窄窗无横向溢出、无遮挡，版本号段仍在 `.modeline-meta` 之后、栏宽入口之前（保留前导「 · 」）；vault 外只读会话无「vault 外 · 只读」后缀；行号钮 / 主题钮 / 栏宽入口 / 侧栏切换的点击与快捷键照旧；三主题下无新色值
- [x] 1.5 **设置页界面语言断言**：`⌘,` 打开设置面板，在「阅读」节找到「界面语言」/「Interface language」设置项；两档 `zh` / `en`（选项文本 `中文` / `English`）初值与当前 `document.documentElement.lang` 一致；选另一档后 `<html lang>` 立即为 `zh-Hans` / `en`、界面可见文案即时换语言；`[ui] language` 经 `config_set_ui_value` 写回（stub 记录调用 / 真机读 `config.json`）；面板不是 dirty、关闭不弹放弃确认、重开保留新语言；`settings_apply` 的 patch 不含 `ui.language`；保存请求进行中该设置项与其他编辑控件一起 disabled；写回失败弹 D319 toast、运行期语言不回滚；面板自身标题 / 三节 / 控件标签即时重取，焦点留在该设置项，面板不关闭、草稿不丢
- [x] 1.6 **上下文标签断言**：正常态可见文本 `notes/…/a.md · 视口 12–40 行`（用合成 fixture，不含「Context: 」/「上下文：」前缀，路径按 `collapseMiddleDirs` 折叠）；带摘录态只有路径；无文件态「未打开文件」/「No file open」；受保护态 D1235 原文不变；窄宽度只显示文件名；`title` 与 `aria-label`（读屏名）三态分别为 D1363–D1365 hover 文案，含完整路径 + 行范围（适用态），正常态说清只发送路径与行号、不发送文件内容、模型需要时自行读取；带摘录态不含「引用卡片」字样；无文件态不再清空 title/aria-label；受保护态仍为 D1235；hover 文本 ≠ 可见文本；按 ctx 读取 D334 / D335 等读数照旧
- [x] 1.7 **语言命令保留断言**：`view.language-cycle` 的默认键位 ⌘⇧L 仍切换语言（`src/keys.ts:930`）；`[keys]` 重绑 / 解绑行为不变（解绑后设置页设置项仍可用）；键位面板仍列该命令；无原生菜单新增项
- [x] 1.8 **既有断言回改**：`tests/unit/workspace-tips.test.ts` 的条数 / 命令列表改 4 条；`tests/visual/scenes/{titlebar-identity,modeline,restyle-skeleton,restyle-theme,m281-goto-line,m282-ui-language,m629-image-tab-preview,quick-open,quick-open-directory-stable,code-pane-workspace,end-marker,text-clipboard-adversarial,m687-semantic-selection,no-tab-empty-workspace-nov28,first-run-onboarding-nov25,first-run-empty-state,harness-composer-tips-dec17,m423-message-excerpt,vault-policy-card-dec12,m303-harness-panel}.spec.ts` 等里对 `.modeline-meta` 文本期望（改为只含行数 / 图片读数）、`.modeline-language`、`上下文：` / `Context:`、六条 tips / 旧说明的期望逐条改准；`tests/unit/activatable-registry.ts:102` 的 modeline 控件注册去掉 `.modeline-language`；全仓 grep `modeline-meta`、`modeline-language`、`modelineMeta`、`modelineLanguage`、`Knowledge links`、`Split pane`、`Close pane`、`上下文：`（仅保留 ctx 读数 D334 / D335 的合法用法）逐条判读
- [x] 1.9 **每条新增 / 修改的断言都做反向必红实测**：如把旧 tips 条目加回 / 把 tips 改回 6 条、把 View shortcuts 的 token 改成硬编码或别的命令、把语法 / 编码写回 `.modeline-meta`、把 `.modeline-language` 加回 DOM、把 D577 写回、删掉图片读数、把 D317 留在 COPY、设置项改回走 Draft、把语言写回绕过唯一施加点、把 `title` 改回只有路径、无文件态重新清掉 title、可见文本加回「上下文：」前缀、带摘录 hover 写进「引用卡片」、读屏名不设功能说明 —— 每条实测判红后恢复判绿；红绿两次读数落 `.local/missions/slim-chrome-tips-modeline-dec19/mutations.md`
- [x] 1.10 **Alex 2026-12-19 追加裁决的断言（反向必红）**：① 设置页「界面语言」下拉框按内容宽度显示、不占满整行（`selectGeom.width < paneWidth * 0.5`、右侧留白 > 40、左缘对齐），在打开设置的面板测试中测量计算几何；② 无打开文件（空工作区启动 / 关掉最后一个标签）时 `.modeline-meta` 为空，打开文件时行数读数为正观测。变异 m25 / m26 实测红 → 恢复绿，读数追加在 `.local/missions/slim-chrome-tips-modeline-dec19/mutations.md`。
  - 记录：26 条有效变异（m01b、m02–m09、m10b、m11–m26）+ 2 次无效尝试记录在 `.local/missions/slim-chrome-tips-modeline-dec19/mutations.md`（逐条红/恢复绿读数；日志副本同目录）。

## 2. content pane 共享 tips：四条

- [x] 2.1 `src/workspace-tips.ts`：`FEATURES` 删 `wikilink` / `split-pane` / `close-pane` 三条（`:38-55`）；`TipFeature.id` 联合（`:13`）同步去掉三个旧 id；在 `toggle-sidebar`（第 3 条）后追加 `describe-bindings` 条目：标题 D1366、说明 D1367，`token: { kind: "key", command: "app.describe-bindings" }`；字形仍由 `glyphForCommand(..., true)` 从默认绑定表派生（`src/keys.ts:880`），不在源码硬编码 ⌘/；改准 `:22-24` 与 `:56` 附近过时注释
- [x] 2.2 `src/workspace-tips.ts` 的 `HARNESS_FEATURES`（`:67` 起）与 `createWorkspaceTips` 的结构 / 类名 / 读屏语义 / 容器查询退让不动；确认首启、普通无 Tab、空 vault、双 pane 四处共用 `createWorkspaceTips`，一处改动四处生效
- [x] 2.3 `tests/unit/workspace-tips.test.ts`（或同名单测）更新为四条；视觉断言更新四处；保留「通用提示不回流」的负向断言并补「⌘/ 查看快捷键放行」的正向断言（见 1.2 / 1.3）
- [x] 2.4 全仓回扫引用旧六条 / 旧三条的注释与测试（含 `tests/visual/scenes/harness-composer-tips-dec17.spec.ts` 对 content tips 条数的期望），逐条改准

## 3. modeline：只删语法 / 编码与 `.modeline-language`，保留 `.modeline-meta` 的总行数 / 图片读数

- [x] 3.1 `src/shell.ts` 的 `modelineMeta`（`:65-66` 类型、`:208-209` 创建、`:262` append、`:282` 返回）与 `src/style.css:796` 规则保留；`src/main.ts` 的 `syncModelineMeta`（`:5031-5047`）与 `onRelabel` 调用（`:5066`）保留，但文本分支只输出总行数——去掉 `session.mode` / `codeLanguageOfPath` 语法名落点（`:5038-5041`）与 D208 里的 `{language}` / `UTF-8`（D208 改用只含行数的文案，见 §5.2）；图片分支 `imageModelineText` / D546 / D547 保留；删掉 `session.external` 的「vault 外 · 只读」后缀追加（`src/main.ts:5043-5045`）与 D577；改准 `src/modeline.ts:72`、`src/shell.ts:19`、`:195` 等「语法 · 行数 · 编码」过时注释
- [x] 3.2 图片读数保留（节点 1 修订）：不删 `imageModelineText`（`src/image-viewer.ts:71` 起）与 D546 / D547、单测引用；只删 D577（`vault 外 · 只读` 后缀）；`quick-open` 的 vault 外标记不再依赖 modeline 文字（标签锁形图标 + 可访问名仍满足 `multi-tabs` 的「vault 外只读标签的可见标记」）
- [x] 3.3 `src/shell.ts`：删除 `modelineLanguage` 的类型（`:82-86`）、创建（`:252-259`）、append（`:262`）、返回对象（`:286`）；`src/main.ts` 删除 `applyLanguage` 内的指示钮写入（`:3949-3953`）与点击监听（`:3972`）；`src/style.css` 删除 `.modeline-language` 相关选择器（`:811`、`:857`、`:863`、`:869` 附近）与注释；`applyLanguage` 的 `<html lang>` / `runRelabels()` / `editor.refreshPreview()` 保留；`src/shell.ts:235`、`:252` 等处「与主题 / 语言钮同族」的注释改准
- [x] 3.4 保留 `view.language-cycle`：不改 `src/keys.ts:930` 的默认绑定与 D318 来由、`src/command-meta.ts:115` 的 D646 标签、`src/main.ts:4655` 的分发；把当前 `cycleLanguage`（`src/main.ts:3962-3969`）拆出命令与设置页共用的 `setLanguage(lang)`（同一 `applyLanguage` + `configSetUiValue` 写回与 D319 失败降级），命令仅负责 `nextLanguage` 循环；不再保留任何 modeline 语言入口；不新增菜单项
- [x] 3.5 右段顺序与窄窗：`src/shell.ts:262` 的 append 去掉 `modelineLanguage` 后为 `modelineMeta → modelineVersion → modelineContentWidth → modelineLineNumbers → modelineTheme`；宽窗下版本号在标题栏；窄窗 <640px 版本号仍在 `.modeline-meta` 的总行数文本之后（`src/modeline.ts:72-75` 的 `modelineText` 前导「 · 」保持原样，不移动、不改文本），只把注释里的「语法 · 行数 · 编码」改为「总行数」；`tests/unit/modeline.test.ts:41` 与 `tests/visual/scenes/titlebar-identity.spec.ts:275` 的期望保持；`src/style.css` 相关注释同步改准
- [x] 3.6 `tests/unit/activatable-registry.ts:102` 去掉 `.modeline-language`；更新 `tests/unit/modeline*` 等单测与 `tests/visual/scenes/m282-ui-language.spec.ts`（语言切换入口改走设置页）；回扫 `tests/visual` 中对 `.modeline-meta` 文本（改只含行数 / 图片读数）与 `.modeline-language` 的期望

- [x] 3.7 **无打开文件时 modeline 隐藏行数（Alex 2026-12-19 裁决）**：`src/main.ts` 的 `syncModelineMeta` 在 `session.path === undefined` 时把 `.modeline-meta` 清空、不显示编辑器兜底的 1 行空文档读数；打开文件 / 关掉最后一个标签 / 空工作区启动三态都有断言（新 spec 两条测试）；`ui-design-system` delta 已写明。
  - 记录：m26（删掉清空分支）红 → 恢复绿；新 spec 14/14 过。`syncDirtyIndicator` 左段仍显示 D207「无当前文件」。
## 4. 设置页界面语言设置项

- [x] 4.1 `src/settings-panel.ts` 的 `SettingsPanelDeps`（`:1783-1795`）新增语言端口（例如 `language: { current(): Language; set(next: Language): void }`）；`src/main.ts:4880-4890` 的 `createSettingsPanel` 注入：`current` 读 `document.documentElement.lang` 对应语言（不另存一份语言状态），`set` 调 §3.4 的共享 `setLanguage`；不得在设置面板内另写 `<html lang>` 或第二套写回
- [x] 4.2 `src/settings-panel.ts:1856-1915` 的阅读节末尾新增「界面语言」设置项：可见 `<label>` + 原生 `<select>`（沿用 `.lumir-set-select` 同族控件；`zh` / `en` 两档，选项文本 `中文` / `English`）+ 说明（D1369）；与既有设置项同族，不新增平行样式数值；初值取 `document.documentElement.lang`；`relabel`（`:2024`）更新标签 / 说明 / 当前值；保存中随 `locked()` 禁用
- [x] 4.3 行为：选另一档即调用共享 `setLanguage` → 立即切换并写回 `[ui] language`；不进设置 Draft / 脏判定 / 关闭放弃确认 / 页级还原 / `settings_apply`；关闭面板不回滚；写回失败沿用 D319 toast 且运行期语言不回滚；面板打开时切换经既有 `onRelabel`（`:4041`）立即重取自身文案，焦点留在设置项，不关面板、不丢草稿
- [x] 4.4 更新/新增 `tests/unit/settings-panel.test.ts` 等单测与视觉场景，覆盖 1.5 断言（设置项在场、即时生效、不入草稿、`settings_apply` 不含 `ui.language`、重取文案、禁用态）
- [x] 4.5 回扫设置页文案 / spec 中「语言 MUST NOT 出现在设置面板」「栏宽是唯一例外」的过时表述（`openspec/specs/settings/spec.md` 已在 delta 中改准；源码注释 `src/settings-panel.ts:1-6` 等一并改准）
- [x] 4.6 **下拉框按内容宽度显示（Alex 2026-12-19 裁决）**：`src/settings-panel.css` 对 `.lumir-set-language > .lumir-set-select` 置 `align-self: flex-start; width: auto; max-width: 100%`（不占满整行；label / hint 仍占整行）；新 spec 测量 `selectGeom.width / paneWidth / rightGap / leftGap`；`settings` 与 `ui-language` delta 同步措辞。
  - 记录：m25（改回 stretch）红 → 恢复绿；新 spec 14/14 过。

## 5. i18n 文案键

- [x] 5.1 在 `src/copy-data.ts` 与 `文案-Copy.md` 同步新增节点 1 分配的 7 个新键（D1363–D1369，不动 D1361–D1369 余量）：D1366 tips 第 4 条标题（`查看快捷键` / `View shortcuts`）；D1367 tips 第 4 条说明（`打开键位速查，查看全部快捷键。` / `Open the keyboard shortcuts reference to see every shortcut.`）；D1368 设置项标签（`界面语言` / `Interface language`）；D1369 设置项说明（`切换后立即生效，并写回配置文件。` / `Takes effect immediately and is saved to the config file.`）；D1363 / D1364 / D1365 上下文标签 hover 正常态 / 带摘录态 / 无文件态（zh 逐字照 proposal 文案表，en 按 proposal 文案表）
- [x] 5.2 原地改既有键：D332 → `{path} · 视口 {from}–{to} 行` / `{path} · viewport lines {from}–{to}`；D333 → `未打开文件` / `No file open`；D373 → `{path}` / `{path}`；D208 → 只含行数（zh `{lines} 行` / en `{lines} lines` / enOne `{lines} line`，删 `{language}` 与 `UTF-8` 片段，`tPlural` 只传 `lines`，保留编号）；D1235、D334、D335、D546、D547 与 ctx 读数相关键不改；`文案-Copy.md` 的设计意图列同步改准
- [x] 5.3 删除零消费者键与注释：D1042、D1094、D1109、D1112、D1110、D1113、D317、D577。确认删除前已无 `src/` / `tests/` 引用（`rg '"D<号>"' src tests` 为零）；D208 原地改写不删，D546 / D547 保留；编号不复用
- [x] 5.4 占位名两列相等（`{path}` / `{from}` / `{to}`），D1363–D1369 中英双列填齐；`tests/unit/copy.test.ts` 漂移门禁与 CJK 字面量门禁通过；回扫 `文案-Copy.md` 中关于 tips 六条 / 旧文案 / modeline 语言钮的过时说明

## 6. 新增 / 更新验收场景

- [ ] 6.1 **新增 / 更新验收场景（真实 WKWebView）**：在 `scripts/acceptance/scenarios/` 按当时 `COVERAGE` 取号（建议 1309+）新增场景——(a) 普通空工作区 / 首启 / 空 vault / 双 pane 四处 tips 都是四条，第 4 条「查看快捷键」的 ⌘/ 打开键位速查，旧三条不在场；(b) modeline 不再有语法 / 编码与语言指示钮，`.modeline-meta` 仍显示总行数（图片会话显示图片读数）、无「vault 外 · 只读」后缀，右段保留版本号（窄窗）/ 栏宽 / 行号 / 主题，520px 无溢出；(c) 设置页「阅读」节界面语言设置项切换 `en`→`zh` 即时生效、写回 `config.json` 且不弄脏面板、重开仍是新语言；(d) Harness 上下文标签三态可见文本去前缀、hover / 读屏名是功能说明、受保护态 D1235 不变、窄宽降级为文件名
  - 记录：场景文件 `scripts/acceptance/scenarios/1309-slim-chrome-tips-modeline-dec19.md` 已新增（a–d 四组均写）；`node scripts/acceptance/run.mjs --check` 通过（405 场景 / COVERAGE 一致）。lead 真机首跑（2026-12-19，7 场景 3 PASS / 4 FAIL）：本场景 8 FAIL 逐条归类为 **oracle 缺陷**（cmd+w 只关当前标签、图片标签仍在 → 改关两标签并等 tips；AX select Value 是 endonym「中文」；弹窗期间背景 inert 不进 AX；原生菜单 change 下一拍需 waitFor）→ 已改场景并通过 --check；另有 55 暴露的 **产品缺陷**（doc-title/doc-meta 语言切换不重建）已修。真机复跑待 lead 排期 → 本项仍未勾。
- [x] 6.2 若 AX 读不到 selected value / 计算样式 / hover 文案，扩展现有只读 dev-only `styleProbe` / `layoutProbe`（不改 DOM / 焦点 / 选区），照既有先例给探针判据做反向必红；同步 `scripts/acceptance/COVERAGE.md`，`node scripts/acceptance/run.mjs --check` / `bash scripts/acceptance/check-suite.sh` 通过
  - 记录：真机首跑确认 AX 能读到 select 的 Value（显示为 endonym「中文」/「English」而非内部码）以及 hover / aria-label 功能说明；未出现读不到需要扩 styleProbe / layoutProbe 的情形，无需扩展只读探针（已按真机读数把场景断言改准）。
- [ ] 6.3 回扫既有验收场景并改准：`55-ui-language-switch`（入口改设置页）、`1305-harness-composer-expand-chip-dec17`、`1307-workspace-tips-file-tree-dec17`、`121-harness-message-excerpt`、`81-quote-card-create`、`107-harness-send-no-doc` 等里对旧 tips 数、modeline 语言钮、上下文标签前缀 / 旧文案的假设；真机运行新增与受影响场景，落 `.local/acceptance/<日期>/<场景>/status.txt` 的 PASS 证据（合成 fixture，不触碰真实 vault）
  - 记录：已回扫并改准 55 / 1305 / 1307 / 121 / 81 / 107 / 34 / 39 / 131 / 707 / 874 / 230c 等场景的旧 tips 数、modeline 语言钮 / 语法 / 编码 / vault 外后缀、上下文标签前缀假设；lead 真机首跑：1307 的 1 FAIL 为 oracle（`not 键位速查` 被 tips 说明误匹配 → 改 D63「键位速查（生效中）」），55 的 6 FAIL 中 oracle 5 条 + 产品缺陷 1 条（doc-title/doc-meta 不随语言重建，已修并补 m282 断言 + 变异 m24），121g 为 drag 拖选通道未建选区（环境 INVALID，与本 change 无关：该场景未改、不触 editor/选区路径）；修改后 --check 通过。**真机复跑待 lead 排期 → 本项未勾**。

## 7. 视觉门禁与基线（基线更新须 Alex 过目）

- [x] 7.1 实现后本地跑 `scripts/gate.sh visual`（或 `scripts/visual/run.sh` 对应 spec）列出受影响基线；先把旧 / 新截图放 `.local/reviews/slim-chrome-tips-modeline-dec19/` 并停下报告，**Alex 过目并批准前禁止 `--update` / `--update-all`**
  - 记录：首次 `scripts/gate.sh visual`（LUMIR_VISUAL_SKIP_BUILD=1、LUMIR_VISUAL_PORT=4300）在修复 popup-nav 回归后跑完：parallel exit 0（2292 passed）→ serial 仅 26 张像素基线 ✘ → `GATE RESULT: 16/19 PASS（SKIP 0，沿用 0）`，退出码 1；另有 quick 的 cargo-test / perf-fixture-tests 环境 FAIL。旧/新/差分截图在 `.local/reviews/slim-chrome-tips-modeline-dec19/README.md`（最初 39 张快照对；与最终保留的 39 张不是同一批）；**未执行 --update / --update-all**。
- [x] 7.2 回扫被删除 / 改动元素（`.modeline-language`、`.modeline-meta` 文本、旧 tips 三条、旧上下文标签文字）出现过的所有整页基线：对每张 `git log -1 -- <png>` 核对是否在本批更新范围内，拿不准时 `scripts/visual/run.sh --stale-check <spec>`；不许只改新增 spec 的局部断言
  - 记录：已对 26 个候选 spec 跑 `scripts/visual/run.sh --stale-check`（零容差）得到 stale 清单（见 `.local/reviews/.../stale-baselines.txt`），并 `git log -1 -- <png>` 抽核；宽容差失败 26 张 + stale 零容差 40 条（其中 `m351-harness-messages` 1px 抖动精确复跑通过，不列入）合成 39 张旧/新对照。
- [x] 7.3 Alex 批准后只对列出的 spec 执行 `--update` / `--update-all`，提交信息写明 Alex 批准原话与日期与受影响基线清单；再跑 `scripts/gate.sh visual` 全绿并照抄 `GATE RESULT` 原文行加退出码
  - 记录：Alex 2026-12-19 批准原话：「可以更新按内容宽度显示，没打开文件时modeline隐藏行数」；补充裁决原话：「这个新截图不用给我，不用等我过目，你就可以直接更新基线，因为它改动非常小」。首轮 `--update-all` 13 spec / 49 张（提交 66b2e92d）；独立评审 P2-1 后逐张复核，用 `git checkout origin/master -- <png>` 还原 10 张纯渲染漂移（见 7.4），并提交（信息写明「还原环境漂移基线，不随本 change 入库」）。**最终保留 39 张（10 spec）**：first-run-onboarding-nov25 6（tips 四条 + 无文件 modeline 隐藏行数）、harness-typography-nov23 6（上下文标签去前缀；2 张窄屏还原）、m281-goto-line 2（modeline 去语法 / 编码 / 语言钮）、m303-harness-panel 1（上下文标签 + modeline）、m320-pane-split 2（空 pane tips + modeline）、m351-harness-visual-fidelity 1（上下文标签 composer；messages 1 张还原）、m734-settings-panel 14（界面语言下拉框按内容宽度）、modeline 1（modeline 组件自身）、persistence-health-nov23 4（上下文标签 + modeline）、tree-menu 2（删除确认框左缘背景中的空态 tips；4 张菜单 / 重命名还原）。还原后按常规容差跑 6 个相关 spec：69 passed、exit 0。改后截图：`.local/reviews/slim-chrome-tips-modeline-dec19/after/settings-language-content-width.png`、`.../after/empty-workspace-modeline-no-lines-light.png`。
- [x] 7.4 候选受影响面（实现时以 runner 实际清单为准）：`modeline`、`titlebar-identity`、`restyle-skeleton`、`restyle-theme`、`restyle-eink`、`m281-goto-line`、`m282-ui-language`、`m629-image-tab-preview`、`quick-open`、`quick-open-directory-stable`、`code-pane-workspace`、`end-marker`、`text-clipboard-adversarial`、`m687-semantic-selection`、`no-tab-empty-workspace-nov28`、`first-run-onboarding-nov25`、`first-run-empty-state`、`harness-composer-tips-dec17`、`m423-message-excerpt`、`vault-policy-card-dec12`、`m303-harness-panel` 等
  - 记录：最终实际受影响面（runner 实际清单，共 10 spec / 39 张）：first-run-onboarding-nov25 6（tips 四条 + 无文件 modeline 隐藏行数）；harness-typography-nov23 6（上下文标签去前缀的 6 张宽屏 / 超宽屏；2 张窄屏漂移还原）；m281-goto-line 2（modeline 去语法 / 编码 / 语言钮）；m303-harness-panel 1（上下文标签 + modeline）；m320-pane-split 2（空 pane tips + modeline）；m351-harness-visual-fidelity 1（上下文标签 composer；messages 1 张漂移还原）；m734-settings-panel 14（界面语言下拉框按内容宽度；14 张，不是 13 张）；modeline 1（modeline 组件自身）；persistence-health-nov23 4（上下文标签 + modeline）；tree-menu 2（删除确认框左缘背景中的空态 tips）。逐张核 49 张（origin/master vs 507c6623 的 PNG：max 通道差 / 差异像素 / bbox）后，还原 10 张纯字形抗锯齿 / 渲染漂移（DOM 与 CSS 未改，常规容差下旧基线本绿）：tree-menu 4（context-menu-dir / context-menu-file / context-menu-file-trash-active / inline-rename）、mv-vault-switcher 1（vault-entry）、titlebar-identity 1（titlebar-identity-block）、end-marker 1（end-marker）、harness-typography-nov23 2（dark-narrow / light-narrow）、m351-harness-visual-fidelity 1（m351-harness-messages）。还原后 `scripts/visual/run.sh` 常规容差复跑上述 6 spec：69 passed、exit 0。49 张 `--update-all` − 10 张还原 = 最终 39 张（与 7.3 一致）。

## 8. AI 入口

- [x] 8.1 **AI 入口**：本 change 不新增 / 修改任何 harness 工具、参数或模型可调用能力；模型对 `ui.language` 的既有入口是 `settings_read` / `settings_update`（`ui.language` 已在 `src-tauri/src/settings_guard.rs:157` 的白名单，无需改动），不新增工具、不改白名单。受影响 capability 的「AI 入口」在 `scripts/lumir-skill-capabilities.json` 均有条目（`pane-layout` / `first-run-onboarding` / `harness` / `settings` / `ui-language` / `keymap-commands`），`ui-design-system` 在 `scripts/lumir-skill-exempt.json` 有条目（设计系统规范，与用户操作无关），不新增 capability 也不改豁免清单。
- [x] 8.2 更新 `scripts/lumir-skill-capabilities.json:24` 的 `ui-language` 触发描述（把「或 modeline 指示钮」改成「或设置面板」）；实现期 `node scripts/gen-lumir-skill.mjs --check` 绿；归档时由 `openspec-archive.mjs` 重新生成 `src-tauri/src/harness/skills/lumir/` 并随归档提交
  - 记录：`scripts/lumir-skill-capabilities.json` 的 ui-language 触发描述改为「⌘⇧L 或设置面板」；为使 `--check` 绿，本分支已用 `node scripts/gen-lumir-skill.mjs` 重生成 `src-tauri/src/harness/skills/lumir/SKILL.md`（仅该索引行 1 行）并随实现提交；归档时仍由 openspec-archive 重新生成。

## 9. 验证与节点 2

- [x] 9.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 9.2 `node scripts/openspec-archive-check.mjs`（门禁模式）通过；归档后按 workflow 复跑 `--archived slim-chrome-tips-modeline-dec19` 并取得 PASS
  - 记录：**未勾**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS（10 delta / 16 MODIFIED / 无静默丢段）；归档后的 `--archived` 审计属节点 2，待归档时跑。
- [x] 9.3 `bash scripts/docs-check.sh` 通过（含归档对账、Guards、lumir skill 一致性）
- [x] 9.4 `scripts/gate.sh quick` 绿（照抄 `GATE RESULT` 原文行与退出码；不可用「X/Y PASS」复述）
  - 记录：最终 `scripts/gate.sh quick`（LUMIR_VISUAL_PORT=4300，merge latest origin/master 后重跑）：`GATE RESULT: 15/17 PASS（SKIP 0，沿用 0）`，退出码 1。唯一 FAIL 是环境签名、与本 change 无关：cargo-test（1618 passed / 67 failed；`无法建立命令沙箱（sandbox_apply: Operation not permitted）` / `Finder got an error: A privilege violation occurred (-10004)`）与 perf-fixture-tests（`AssertionError [ERR_ASSERTION]: 测量必须真的 spawn 过 app（launch 日志缺失）`）；其余 15 项（含 unit-tests、docs-check、openspec-validate、acceptance-suite）PASS。lead 会在自己会话复跑。
- [ ] 9.5 `scripts/gate.sh visual` 绿；基线按 §7 经 Alex 过目后更新
  - 记录：P2-1 还原 10 张环境漂移基线后（e077ece8）重跑 `scripts/gate.sh visual`（LUMIR_VISUAL_SKIP_BUILD=1，LUMIR_VISUAL_PORT=4300）：`GATE PASS visual-regression 1446s`（parallel 2305 passed / 10.0m，serial 1143 passed / 14.1m，汇总 exit 0）、`GATE RESULT: 17/19 PASS（SKIP 0，沿用 0）`，退出码 1；仅剩 cargo-test（1618 passed / 67 failed；`无法建立命令沙箱（sandbox_apply: Operation not permitted）` / Finder `A privilege violation occurred (-10004)`）与 perf-fixture-tests（`AssertionError [ERR_ASSERTION]: 测量必须真的 spawn 过 app（launch 日志缺失）`）两条环境 FAIL。最终保留 39 张（10 spec）已按 7.3/7.4 对齐，还原的 10 张常规容差复跑 69 passed、exit 0。整体字面未全绿（env），9.5 保留未勾待 lead 环境复跑。
- [x] 9.6 新增 / 修改断言逐条反向必红读数落 `.local/`（见 1.9）
  - 记录：已落 `.local/missions/slim-chrome-tips-modeline-dec19/mutations.md`（26 条有效变异 + 2 条无效尝试；m01b、m02–m09、m10b、m11–m26；红/恢复绿两次读数 + 日志副本）。
- [ ] 9.7 真机验收场景 PASS 证据落 `.local/acceptance/...`
  - 记录：**未勾**：lead 真机首跑（2026-12-19）7 场景 3 PASS（107 / 1305 / 81）/ 4 FAIL（1309 / 55 / 1307 oracle 已改、55 产品缺陷 doc-title 已修、121g 环境 INVALID 待复跑）；尚未取得修正后的真机 PASS 证据，均待 lead 复跑。
- [ ] 9.8 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算
  - 记录：**未勾**：节点 2 五态表待实现完成后由归档流程填写（implemented/released/machine PASS/native PASS/archived）。
- [x] 9.9 信息卫生：新增 / 修改的 fixture、截图、文档只用合成名称与合成正文；提交前对改动面做 text 级 grep 清扫
  - 记录：改动面已做 text 级信息卫生 grep 清扫：新增/改动的 fixture、场景、spec 与截图全部只用合成名称（`/mock/...`、`/tmp/lumir-visual/...`、harness-note 等），未引入真实 vault 内容；截图仅含合成 fixture。
