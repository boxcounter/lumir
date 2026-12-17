# Tasks: harness-composer-and-tips-dec17

> 本文件是提案阶段制品；实现前须经节点 1（Alex 批准）。四组行为来自 Alex 2026-12-17 已裁决内容（见 proposal「已裁决输入」）。
> 实现顺序：先写机器断言并做反向必红，再改实现；`openspec/specs/**` 在活跃期只读，规格增量只写本 change 的 delta。

## 1. 机器断言先行（合同）

- [x] 1.1 新建 `tests/visual/scenes/harness-composer-tips-dec17.spec.ts`（文件头 `// Guards:` 指向本 change 的新增 / MODIFIED requirements；若并入既有 spec，在文件头写明理由），作为下列断言的落点；chromium 与 `webkit-realua` 各跑一次（必要时把新 spec 加进 `tests/visual/playwright.config.ts` 的 `webkit-realua` `testMatch`）
- [x] 1.2 **composer 高度断言**：设 H = `.lumir-harness` 的 clientHeight（实测当前 pane）。逐行输入 / 粘贴内容：未超限时 `.lumir-hp-composer` 高度随内容增加、无内部纵滚；达到 H 的 40%（±1px）后高度不再长，`scrollHeight > clientHeight` 且计算 `overflow-y:auto`；删字后高度回落；窗口 / pane 高度变化后两档上限重算。空输入的高度仍为 48px（±1px）
- [x] 1.3 **展开钮断言**：底栏内有可键盘聚焦的展开钮；点击（以及聚焦后触发）后 `.lumir-hp-composer` 高度 = H 的 80%（±1px），内容超过 80% 时内部滚动，`aria-expanded=true`、可读名 / 提示为「收起输入框」；再点回 `aria-expanded=false`、可读名「展开输入框」、高度 ≤40% 自适应。切换前后草稿文本、卡片、光标 / 选区、撤销历史逐值不变；发送成功后展开态复位，发送失败 / 草稿仍在时不复位
- [x] 1.4 **上下文标签断言**：上下文标签（`.lumir-hp-chip`）的 `closest('.lumir-hp-ctl')` 命中、与 `.lumir-hp-model` / 模式 chip 在同一控制行的中心线（±1px）；它不再是 `composerBox` 上方的独立一行；1200×800 默认 1:1 pane 下 `.lumir-hp-ctl` 无横向溢出，模型 / 模式 / 标签 / ctx / 展开 / 发送都不重叠、不溢出 composer；标签保持单行省略且 `title` 是完整路径，文本仍含文件路径与视口行范围；切文件、无文件（D333）、受保护（D1235）三态仍正确更新
- [x] 1.5 **工具折叠行断言**：同一 Agent 消息内同时有 `.lumir-hp-think-head` 与 `.lumir-hp-tool-summary` 时，二者左缘差 ≤1px、计算高度同为 22px、字号 / 文字色 / gap / chevron 尺寸与折叠旋转样式一致、hover 提色一致；`.lumir-hp-tools` 的 `border-top-width` / `border-bottom-width` 为 0，Agent 消息内部无水平分隔线；`.lumir-hp-tool-summary` 宽度按内容收缩不铺满阅读栏
- [x] 1.6 **轮次块与顺序断言**：live 与快照恢复两组 fixture 均覆盖「正文→工具→正文→工具→正文」；每轮只有一个 `.lumir-hp-msg-assistant`、一个 `Agent` 角色行；直接内容子项按发生序交错；恢复 `user, assistant(A), tool, tool, assistant(B)` 得到一个块、一条 `.lumir-hp-msg-actions`、复制源 A+B、`data-msg-ts` 取首个 assistant 记录时间；`user` / `compact` 边界不合并；纯工具回复也生成 Agent 消息块（工具块不得成 transcript 根孤儿）
- [x] 1.7 **空态 / tips 断言**：Harness 空态内是「使用小贴士」标题 + 恰好两条 `.workspace-tips-item`（01 Harness 面板 / 02 Harness 会话）：结构、两位编号、说明、右侧快捷键与 content pane tips 对应项的计算样式逐项一致（同主题同缩放档）；键位由默认绑定表派生为 ⇧⌘A / ⇧⌘H；Quote to chat / Select text 条目不在场；没有按钮、输入框或大卡片。content pane 四处（首启、普通无 Tab、空 vault、双 pane）均为六条，顺序末位为 File tree，右侧 token 为 ⌘ B（`view.toggle-sidebar`）
- [x] 1.8 **既有断言回改**：`tests/unit/workspace-tips.test.ts` 的 5 条 / 4 条 command 列表加为 6 条 / 5 条（加 `toggle-sidebar`、`view.toggle-sidebar`）；`tests/visual/scenes/{no-tab-empty-workspace-nov28,first-run-onboarding-nov25,first-run-empty-state}.spec.ts` 的 `toHaveCount(5)` / 矩阵数组加第 6 条；`tests/unit/harness-restore-block-defaults.test.ts` 等恢复路径单测按「一轮一块」改准；全仓 grep `lumir-hp-empty-tip` / `lumir-hp-chip` / `lumir-hp-tool-summary` / 「摘录到对话」旧空态断言，逐条按新合同改准
- [x] 1.9 **每条新增 / 修改的断言都做反向必红实测**：如把 40% 上限改回 150px、把展开高度改回 40%、把 aria-expanded 不翻转、把 chip 放回 composerBox 上方、把工具块边框加回、把工具摘要加左 padding、让恢复回到「每个 assistant 记录一条消息」、空态加回第三条 quote tip、content tips 去掉 File tree、把 D1043/D1046 仍留在 COPY —— 每条实测判红后恢复判绿，红绿两次读数落 `.local/missions/harness-composer-and-tips-dec17/mutations.md`

## 2. Composer 自适应高度、展开钮与底栏标签

- [x] 2.1 `src/harness-panel.ts`：composer 区域新增展开态（仅运行期 UI 状态，不入配置 / 会话 / 草稿）与底栏展开 / 收起按钮；按钮是原生 `button`、可 Tab 聚焦、带 `aria-expanded` 与随语言重取的 `aria-label` / `title`，同钮两态切换
- [x] 2.2 高度施加：常规态上限 = `.lumir-harness` 高度 × 40%；展开态 = 同 pane 高度 × 80%；两者均内部纵滚；用 `.lumir-harness` 的 ResizeObserver（或等效）在 pane 高度变化后重算；不得在编辑器 keypress-to-paint 路径加常驻轮询 / scroll 监听；不把展开态写回配置或留存
- [x] 2.3 发送与焦点：切换展开 / 收起不清空或改写草稿、引用 / 图片 / 消息摘录卡片、光标 / 选区、撤销历史；键盘触发可达；发送成功后的复位按节点 1 确认口径（提案采用：回常规态；发送被拒 / 草稿保留时不复位）
- [x] 2.4 `src/harness-panel.css`：删除 `.lumir-hp-composer` 的固定 `max-height:150px`；设置 40% / 80% 两档高度与 `overflow-y:auto`；上下文 chip 从 `composerArea` 上方移入 `.lumir-hp-ctl`（DOM 顺序：模型选择器 → 模式选择器 → 上下文标签 → ctx 读数 → 弹性间隔 → 展开钮 → 停止钮 → 发送钮），标签成为可收缩单行（`min-width:0` + 省略）、沿用既有 chip 字号 / 颜色 / 圆角，不再占一整行
- [x] 2.5 回扫旧注释 / 选择器 / 视觉断言里「上下文 chip 在输入区上方」「composer 固定 150px 上限」「控制行只有模型/ctx/发送」的假设，源码与测试一并改准（REVIEW.md「设定类现状断言只读一句话」）

## 3. 工具折叠行归入 Agent 区块与轮次内时间顺序

- [x] 3.1 `src/harness-panel.css`：`.lumir-hp-tools` 去掉上下 hairline 与块级 padding，外边距对齐 `.lumir-hp-think`；`.lumir-hp-tool-summary` 与 `.lumir-hp-think-head` 共用同一份折叠头样式来源（左缘、22px 行高、字号 / 颜色 / gap / chevron / hover / `.is-open` 旋转）；不改摘要计数、单行不折叠、Web 审计不计入等既有语义；运行中的 `task` 行仍不被折叠隐藏
- [x] 3.2 `src/harness-panel.ts` 恢复路径：把同一段连续 `assistant` / `tool` 记录按记录发生序重建进**同一个** `.lumir-hp-msg-assistant`；新的 `user`、`compact` 或 `notice` 记录结束当前连续段；工具先于正文、纯工具回复也要先建 Agent 块；live 与恢复共用同一份块构建 / 追加逻辑，MUST NOT 为恢复另写一套
- [x] 3.3 合并块的元数据：只有一个 `Agent` 角色行、一条 `.lumir-hp-msg-actions`；复制源为全部正文段按记录序拼接（不含思考 / 工具文本）；消息时刻取该块首个记录时间；最新一轮显隐、消息摘录的 `at` 归属仍取消息根，不回归
- [x] 3.4 保留既有到达序不变式（`m383-harness-thinking-order` 等）；补「一轮一块 + 工具先到 + 多段工具 / 正文穿插 + 恢复同构 + 轮次边界」结构断言；逐条更新按 assistant 记录计消息块的旧单测

## 4. Harness 空态 tips 与 content pane 文件树 tip

- [x] 4.1 把 content pane tips 的列表结构 / 样式抽成共享来源（标题、有序列表、两位编号、h3、说明、右侧快捷键 token、容器查询退让）；Harness 空态在 `.lumir-hp-empty` 内复用同一份结构 / 类与 `h2` 命名 `role=region`，标题为「使用小贴士」，只放两条：Harness 面板（`harness.toggle`，说明 D1114）与 Harness 会话（`harness.sessions`，说明 D1309）；删除旧 `emptyQuoteTip` 与旧 `.lumir-hp-empty-tip` 专用样式，不复制第二份平行数值
- [x] 4.2 `src/workspace-tips.ts`：`TipFeature.id` 联合加 `toggle-sidebar`；`FEATURES` 末尾（第 06 条）加 `{ title: 新键「文件树」, description: 新键「收起或展开左侧文件树。」, token: { kind: "key", command: "view.toggle-sidebar" } }`；字形继续由 `glyphForCommand(..., true)` 从默认绑定表派生，不在源码硬编码 ⌘B
- [x] 4.3 `tests/unit/workspace-tips.test.ts` / content tips 视觉断言更新为六条；确认首启、普通无 Tab、空 vault、双 pane 四处共用 `createWorkspaceTips` 自动获得第 6 条；保留「通用快捷键不回流」的既有负向断言

## 5. i18n 文案键

- [x] 5.1 在 `src/copy-data.ts` 与 `文案-Copy.md` 同步新增 D1350–D1353（本分支基准最高 D1349 之后连续编号）：D1350「展开输入框」/「Expand composer」、D1351「收起输入框」/「Collapse composer」、D1352「文件树」/「File tree」、D1353「收起或展开左侧文件树。」/「Collapse or expand the file tree.」；deck 表的两列与文案表逐字一致（`tests/unit/copy.test.ts` 漂移门禁）
- [x] 5.2 复用既有键：D1035「使用小贴士」、D1040「Harness 面板」、D1114「展开或收起。」、D1308「Harness 会话」、D1309「选择并切换。」；D647 仍是 `view.toggle-sidebar` 的命令标签，不改作 tip 标题
- [x] 5.3 删除 `src/copy-data.ts` 与 deck 中零消费者的 D1043「摘录到对话」、D1046「选中文本」及旧注释；源码 / 测试不再引用；新键在 zh/en 切换时逐项重取（展开钮、空态两条、content tips 第 6 条），不得残留旧语言文字

## 6. 新增 / 更新验收场景

- [x] 6.1 **新增 / 更新验收场景（真实 WKWebView）**：在 `scripts/acceptance/scenarios/` 新增条目（编号按当时 COVERAGE 取号，建议 1305+）——(a) composer 行数增长至 40% 封顶后盒内滚动、点展开到 80%、再点收回，且草稿 / 焦点保持；底栏上下文标签与模型 / 模式选择器同排、可随文件切换更新；(b) mock 工具循环恢复后同一轮一个 Agent 消息块、工具与正文按时间序穿插、工具摘要行与 Thinking 同缩进且无分隔线；(c) Harness 空态两条同类 tips、content pane 六条含 File tree `⌘ B`
- [x] 6.2 若 AX 读不到高度 / 计算样式，扩展现有只读 dev-only `styleProbe` / `layoutProbe`（不改 DOM / 焦点 / 选区），照既有先例给探针判据做反向必红；同步 `scripts/acceptance/COVERAGE.md`，`node scripts/acceptance/run.mjs --check` / `bash scripts/acceptance/check-suite.sh` 通过
- [ ] 6.3 回扫既有验收场景：`263-first-run-empty-vault`、`946-harness-content-width` 等里对旧 tips 数量 / 旧「摘录到对话」空态 / 旧 chip 位置的假设逐条改准；真机运行新增场景并落 `.local/acceptance/<日期>/<场景>/status.txt` 的 PASS 证据（合成 fixture，不触碰真实 vault）

## 7. 视觉门禁与基线（基线更新须 Alex 过目）

- [ ] 7.1 实现后本地跑 `scripts/gate.sh visual`（或 `scripts/visual/run.sh` 对应 spec）列出受影响基线；先把旧 / 新截图放 `.local/reviews/harness-composer-and-tips-dec17/` 并停下报告，**Alex 过目并批准前禁止 `--update` / `--update-all`**
- [ ] 7.2 回扫被删除 / 移动元素（旧独立一行上下文 chip、旧三条 Harness tips、工具块上下 hairline、五条 workspace tips）出现过的所有整页基线：对每张 `git log -1 -- <png>` 核对是否在本批更新范围内，拿不准时 `scripts/visual/run.sh --stale-check <spec>`；不许只改新增 spec 的局部断言
- [ ] 7.3 Alex 批准后只对列出的 spec 执行 `--update` / `--update-all`，提交信息写明 Alex 批准原话与日期与受影响基线清单；再跑 `scripts/gate.sh visual` 全绿并照抄 `GATE RESULT` 原文行加退出码
- [ ] 7.4 候选受影响面（实现时以 runner 实际清单为准）：`m303-harness-panel`、`m347-harness-composer`、`m351-harness-visual-fidelity`、`m383-harness-thinking-order`、`m363-harness-thinking`、`harness-typography-nov23`、`harness-session-picker-key-dec15`、`no-tab-empty-workspace-nov28`、`first-run-onboarding-nov25`、`first-run-empty-state`、`m320-pane-split`、`m149-tabs` 等

## 8. AI 入口

- [x] 8.1 **AI 入口**：本 change 只改用户可见的呈现与快捷键提示，不新增 / 修改 harness 工具、参数或模型可调用能力；模型没有新的入口，按流程豁免。`harness` / `pane-layout` / `first-run-onboarding` 均已在 `scripts/lumir-skill-capabilities.json` 有索引（不在 `scripts/lumir-skill-exempt.json`），不新增 capability 也不改豁免清单；实现期保留 `node scripts/gen-lumir-skill.mjs --check` 绿，归档时由 `openspec-archive.mjs` 重新生成 skill 并提交

## 9. 验证与节点 2

- [x] 9.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 9.2 `bash scripts/docs-check.sh` 通过（含归档对账、Guards、lumir skill 一致性）
- [x] 9.3 `scripts/gate.sh quick` 绿（照抄 `GATE RESULT` 原文行与退出码；不可用「X/Y PASS」复述）
- [x] 9.4 新增 / 修改断言逐条反向必红读数落 `.local/`（见 1.9）
- [ ] 9.5 真机验收场景 PASS 证据落 `.local/acceptance/...`；基线按 7.2–7.3 经 Alex 过目后更新
- [ ] 9.6 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算
- [ ] 9.7 信息卫生：新增 / 修改的 fixture、截图、文档只用合成名称与合成正文；提交前对改动面做 text 级 grep 清扫
