# Tasks: blank-line-whitespace-markers-dec19

> 本文件是提案阶段制品；节点 1 已由 Alex 2026-12-19 按推荐通过（见 proposal「节点 1：提案评审」与「节点 1 已确认的落位口径」）。已裁决输入见 proposal「已裁决输入（Alex 2026-12-19）」。未开始实现，本文件任务尚未勾选（0.1 除外）。
> 实现顺序：先写机器断言并做反向必红，再改实现；`openspec/specs/**` 在活跃期只读，规格增量只写本 change 的 delta。
> 证据目录（git 外）：`.local/missions/blank-line-whitespace-markers-dec19/`；worktree 内产生的证据在清理前复制到主仓 `.local/`。

## 0. 裁决落地

- [x] 0.1 2026-12-19 节点 1 已按推荐通过（原话「其他的我没有异议，请你安排」）：已把批准记录与落位口径 1–6 的裁决写进 `proposal.md` 顶部「节点 1：提案评审」与「节点 1 已确认的落位口径」，`design.md` §8 同步；视觉档位按推荐 `--text-3`，三主题截图仍须实现后过目。无需按备选改 spec delta。

## 1. 机器断言先行（合同）

- [ ] 1.1 新建 `tests/visual/scenes/blank-line-whitespace-markers-dec19.spec.ts`，文件头写 `// Guards: openspec:editor-live-preview/光标所在纯空白行的空白字符标记` 与 `// Guards: openspec:editor-live-preview/单内核双模式与可编辑性落地`；需要时把新 spec 加进 `tests/visual/playwright.config.ts` 的 `webkit-realua` `testMatch`；结构 / 几何 / 行为断言在 chromium 与 `webkit-realua` 各跑一次；三主题截图基线的位置见 5.1。
- [ ] 1.2 **适用谓词断言**：构造合成文档（`alpha`、一行 3 个 U+0020、一行 `\t `、空行、一行 U+3000、行尾带空格的非空行、普通正文行），分别在 md 与 code 模式下把单个空光标放在各行的行首 / 行中 / 行尾（含 `line.to` 与 `line.from` 两个端点字形）：只有「非空且整行只含 U+0020 / U+0009」的那一行有 `.cm-ws-mark`，其余行（含其它纯空白行）为 0；空行、含 U+3000 / NBSP 的行、含字母的行 0 个；`state.selection.ranges.length !== 1` 与非空选区 0 个；md 与 code 结果逐项相同；vault 外只读会话（`editable=false`）按节点 1 已按推荐裁决的落位口径 2 断言：同样显示。
- [ ] 1.3 **标记映射与字形断言**：3 空格行 → 恰 3 个 `.cm-ws-mark[data-ws="space"]`；`\t ` 行 → 1 个 `[data-ws="tab"]` + 1 个 `[data-ws="space"]`；读 `getComputedStyle(el, "::before").content`（或实现选定的等价字形载体）逐字符等于 `·`（U+00B7）/ `→`（U+2192）；`"  "` 两个连续空格仍是两个标记、不合并；标记元素可选中 / 可点击命中原字符坐标（见 1.7）。
- [ ] 1.4 **生命周期断言**：从 3 空格行把光标用键盘 `↓`/`↑`/点击移到普通行、把该行键入为非空白、用 Backspace 把整行删空、建立非空选区：当次更新后 `.cm-ws-mark` 计数为 0；移回 / 撤销 / 收拢选区 / 删回纯空白：计数恢复。切主题、重绘、切换标签再切回（同一 EditorState）后按当前选区重算，不残留另一文档的标记。
- [ ] 1.5 **非空选区断言**（节点 1 已按推荐裁决：非空选区不显示）：同一行内的非空线性选区、跨行选区、表格 cell 矩形选区与整行吸附选区一律 0 个 `.cm-ws-mark`；收拢为空光标后恢复；选区范围与 `state.doc` 逐字节不变。
- [ ] 1.6 **不改文档 / 复制 / 保存 / 撤销断言**：光标在 3 空格行移入移出前后 `view.state.doc.toString()` 逐字节不变；选中该行按 ⌘C，剪贴板文本 = 3 个 U+0020 且不含 `·` / `→`；保存后落盘字节与源文件逐字节相同；光标移动不新增 undo 深度、不置 dirty；标记文字不进 `state.sliceDoc` / DOM 可编辑文本（若用伪元素，确认 textContent 仍是源码空白）。
- [ ] 1.7 **几何不变量断言**：同一文档在「光标在 6 字符纯空白行」与「光标在普通行」两态读该行的 `getBoundingClientRect().height`、软折行屏行数与每个列边界的 caret 坐标（元素矩形 / Range，不用 `coordsAtPos` 作精确判据，WebKit Range 截断时按既有 ≤1.05px 放宽）；两态行高 / 折行数 / 每列边界相同（≤0.1px）；行高等于同文档普通正文行高（既有「空行渲染不变量」）；标记不使内容右移、不产生横向溢出；md 与 code、light / dark / eink 均成立。
- [ ] 1.8 **Backspace 反馈断言**：md 与 code 下在连续 3 空格行行尾按 3 次物理 Backspace：每次文档恰少 1 个 U+0020，`.cm-ws-mark` 计数按 3→2→1→0、每次按键后当帧可见；一次撤销恢复一格（文档与标记同时恢复），每次按键仍是一条 history 步。`\t` 行行尾一次 Backspace 删整个 Tab，计数 1→0；`⌃H` 与物理 Backspace 结果逐字节同形；不出现新增键位 / 命令 / 拦截。同时在空行行首按 Backspace 等既有边界上对照结果与修订前逐字节相同。
- [ ] 1.9 **性能 / 只装饰一行断言**：构造约 1MB 的合成多行文档（含数百个纯空白行），光标放在其中一行 5 个空格上：`.cm-ws-mark` 总数恰为 5 且全部 `closest('.cm-line')` 命中该行；把光标移到另一行 1 个空格，总数恰为 1、上一行 0；其他纯空白行恒 0。`rg` 断言 `src/` 无 `highlightWhitespace` / `highlightTrailingWhitespace` . 在实现中为插件 update 记录 / 断言未调用 `syntaxTree`、未调用 `requestMeasure`、未 dispatch（代码审查 + 可注入计数的单测，不依赖计时噪声）；大文档打开 / 光标切换的既有性能门禁不回归（见 7.3）。
- [ ] 1.10 **IME 断言**：在纯空白行行尾用 CDP `Input.imeSetComposition` 发 `shi` → `Input.insertText` 提交一个合成汉字；另一轮组合到一半取消（`imeSetComposition` 空串 / Esc 对应路径）；再撤销一次。断言：组合中不丢候选 / 不取消 / 不与无标记态相比多出或缺少事务；提交后该行含非空白 → `.cm-ws-mark` 为 0；取消后回纯空白 → 标记恢复；撤销一次恢复原文档与标记；`state.doc` 与事务序与无本装饰的基线一致。WebKit 走既有非 CDP 路径的静态 / 真机验收（4.1）。
- [ ] 1.11 **三主题 token 断言**：light / dark / eink 下读标记计算 `color` 与 `getComputedStyle(document.documentElement).getPropertyValue('--text-3')` 的解析值，分别等于 `#a9a79b` / `#62615b` / `#6e6e6e`（rgb 等价）；无新增 token、无字面色值、无 opacity 叠加、无新 `ui-design-system` 条款；`tests/unit/css-token-references.test.ts` 绿；eink 无色相。
- [ ] 1.12 **每条新增断言逐条做反向必红实测**（`scripts/visual/mutation-check.sh` 或等价带失败中止与哈希校验的变异）：如把谓词改为始终显示、去掉 U+0020/U+0009 专有限定（让 U+3000 也算空白）、把非空选区屏蔽撤掉、把 Tab 也画成 `·`、把整行合成一个标记、把 code 分支漏挂、让插件写文档 / 改 Backspace 步长、装上 `highlightWhitespace()` 给全视口加标记、把颜色改成字面值 / `--text-2`、把标记做成占宽元素。每条实测判红后恢复判绿；两次读数（红 / 绿）记进 `.local/missions/blank-line-whitespace-markers-dec19/`。
- [ ] 1.13 **既有断言回扫**：用 `rg` 检查既有视觉 / 单测对编辑器 DOM 结构、文本内容、空行行高、光标 / 选区几何的假设（至少 `tests/visual/scenes/m399-empty-lines.spec.ts`、`empty-line-height-stability-nov27.spec.ts`、`list-leading-whitespace-dec12.spec.ts`、`cursor-motion.spec.ts`、`editing-oracle.spec.ts`、`text-clipboard-adversarial.spec.ts`、`m647-caret-geometry.spec.ts`、`m118-cursor-interaction.spec.ts`）；凡把 `.cm-line` 子节点数 / innerHTML / `.cm-content` 文本节点形状写死的，按新装饰改准或说明其不受影响；回扫后相关 spec 全绿。

## 2. 实现

- [ ] 2.1 新增小装饰模块（建议 `src/preview/whitespace-markers.ts`）：导出 `whitespaceMarkers()`（或等价名）与 ViewPlugin；判定只用 `state.selection` 与 `state.doc.lineAt(head).text`；不给文档写值、不 dispatch、不读 `syntaxTree`、不读 DOM / 不做 `requestMeasure`。谓词与 `rows` 只写一处，md / code 共用（REVIEW.md「同一语义两处真源」条）。
- [ ] 2.2 真正挂载：`src/editor.ts` 的 md 返回数组与 code 返回数组（`src/editor.ts:2856-2899`）各挂同一份扩展；切模式 / 切标签走既有 Compartment / setState，不重建 EditorView；不是只挂 md 或只在 `baseExtensions` 误漏、不通过 UI 全局样式伪实现。
- [ ] 2.3 插件更新逻辑：只检查 `docChanged`、`selectionSet` 与组合结束（若采用组合期冻结）；缓存上一次 `line.from` / `line.text`，光标在同一行内移动不重建装饰；`docChanged` 时按前言策略映射 / 重建；条件不成立立刻返回空 `DecorationSet`；构造只对光标行逐字符一个 `Decoration.mark`（`.cm-ws-mark` + `data-ws`），最多该行字符数。不调用 `highlightWhitespace()` / `highlightTrailingWhitespace()`，不做全文 / 视口遍历。
- [ ] 2.4 样式：`.cm-ws-mark` 的字形（`·` / `→`）用不占布局的覆盖层（如 `::before` 绝对定位居中）绘制，字号 / 字族随编辑器；颜色只取 `var(--text-3)`；不加 transition / animation / 背景 / 边框；`pointer-events:none`；不改变行盒高度、折行、列宽与 caret 几何；eink 无色相。样式落在 `src/style.css` 或 `EditorView.theme`，遵循 token 引用链检查。
- [ ] 2.5 IME：插件不注册 `beforeinput` / `keydown` / composition 拦截；若实现期发现组合进行中重建 mark 会破坏 WKWebView marked text，则沿用既有列表装饰的冻结口径（组合期只映射 positions，`compositionend` 后重算），并把实现事实写进 design §2.6；不得为装饰改 `src/editor.ts` 的 IME / 删除 / 选区逻辑。
- [ ] 2.6 清理旧口径：修正 `src/editor.ts:154` 等代码注释里「code = 仅高亮 / 无装饰层」的绝对措辞，写明两模式共用的纯呈现例外；`rg` 清扫同类旧注释，不留新旧并存。
- [ ] 2.7 边界补齐：frontmatter、围栏代码块、引用 / callout、列表续行、行首空白行（既有的行首空白可见规则不改变）、`head` 在 `line.from` 与 `line.to`、`\t` 开头 / 混合空格 Tab、仅 U+3000 / NBSP 的行、多标签切回同一 EditorState；不改 `src/enter-indent.ts`、`src/keys.ts`、`markupKeymap`、`deleteCharBackward` / `absorbGraphemeBackspace`。
- [ ] 2.8 不新增配置 / 命令 / 键位 / 工具 / 文案表 / 持久化字段；不改 `openspec/specs/` living spec。

## 3. i18n 文案键

- [ ] 3.1 本 change 拟新增文案键：**无**（标记字形 `·` / `→` 是视觉符号，不本地化，不分配 D 编号；不新增 `t()` 调用；不新增读屏名 / title / 提示文案）。`tests/unit/copy.test.ts` 保持绿。
- [ ] 3.2 若实现期确需新增任何用户可见文字（如读屏名 / title），按节点 1 指示从 **D1370 起连续取号**，并在任务里给出 zh / en 两列；同步 `src/copy-data.ts` 与 `文案-Copy.md` 两处逐字一致。

| 用途 | zh | en |
|---|---|---|
| （本提案拟新增：无） | — | — |

## 4. 新增 / 更新验收场景（真实 WKWebView）

- [ ] 4.1 **新增验收场景**：在 `scripts/acceptance/scenarios/` 新增条目（编号按当时 `COVERAGE.md` 取号，候选 1308+；命名如 `1308-blank-line-whitespace-markers-dec19.md`，fixture 只用合成 `notes/x/y/a.md` / `notes/x/y/a.txt` 与合成正文），tier 按实际覆盖面填写；至少覆盖：(a) md 与 code 打开含 3 空格行 / `\t ` 行的合成文件，点击到行尾，`layoutProbe` 读到 `.cm-ws-mark` 的类型计数和逐字符映射；(b) 连续 Backspace 后计数 3→2→1→0，文档源文本同步删减；(c) 移开光标或形成非空选区时计数 0；(d) 在只读（vault 外）code 会话按落位口径 2 断言；(e) 三主题之一的颜色 / 字形读数（其余主题由视觉层守）。
- [ ] 4.2 若 AX 读不到标记（装饰不改变 AXTextArea.value），扩展现有只读 `styleProbe` / `layoutProbe`：加 `wsMarks: { count, space, tab, color?, rects? }` 只读读数，沿用 `apply: "serve"` / 专用开关，不 dispatch、不改选区与文档；登记 `scripts/acceptance/README.md` 动作表；探针判据做反向必红；`node scripts/acceptance/run.mjs --check` 与 `bash scripts/acceptance/check-suite.sh` 通过。
- [ ] 4.3 回扫既有验收场景：`rg` 找含纯空白行 / 行首空白 / 空行 / IME 的 fixture 与「editor: has」精确期望，至少回跑 `120w-list-leading-whitespace-dec12`、`120q-quote-leading-whitespace-dec13`、`992-ime-undo-grouping-paragraph`、`266r-table-rect-ime-probe`、`263-first-run-empty-vault` 与 `946-harness-content-width-dec17` 等受影响的真机场景，逐条核对期望、落 `.local/acceptance/<日期>/<场景>/status.txt` 的 PASS 证据；对修订前构建跑新增场景取得反向必红（初始计数 0 / 判红）并留证。
- [ ] 4.4 `node scripts/acceptance/coverage.mjs` 重新生成 `COVERAGE.md`；`node scripts/acceptance/run.mjs --check` 通过；合成 fixture 不触碰真实 vault / 真实配置。

## 5. 视觉门禁与基线（基线更新须 Alex 过目）

- [ ] 5.1 实现后先出三主题截图：用合成文档（含 3 空格行、`\t ` 行、光标停在该行的画面）在 light / dark / eink 各截至少一张旧 / 新对照图，放 `.local/reviews/blank-line-whitespace-markers-dec19/`，在报告里停下请 Alex 过目并确认视觉档位（`--text-3` 或备选 `--text-2`）；**Alex 过目批准前禁止 `--update` / `--update-all`**。
- [ ] 5.2 本地跑 `scripts/gate.sh visual`（或 `scripts/visual/run.sh` 对应 spec）列出受影响基线；回扫光标停在纯空白行的既有整页基线：对每张 `git log -1 -- <png>` 核对是否在本批更新范围内，拿不准时 `scripts/visual/run.sh --stale-check <spec>`；不许只改新增 spec 的局部断言。候选受影响面（实现时以 runner 实际清单为准）：`m399-empty-lines`、`empty-line-height-stability-nov27`、`list-leading-whitespace-dec12`、`cursor-motion`、`m647-caret-geometry` 等及其整页截图。
- [ ] 5.3 Alex 批准后只对列出的 spec 执行 `--update` / `--update-all`（新 spec 的三主题基线同时入库），提交信息写明 Alex 批准原话与日期与受影响基线清单；再跑 `scripts/gate.sh visual` 全绿并照抄 `GATE RESULT` 原文行加退出码。
- [ ] 5.4 视觉保真核对：三主题下标记居中于对应字符盒、`·` / `→` 字形清晰但退让（`--text-3`），行高 / 折行 / caret 位置与无标记时一致；不引入背景、边框、阴影、动效；`design.md`「视觉保真」逐条对账。

## 6. AI 入口

- [ ] 6.1 **AI 入口**：本 change 只是编辑器内用户可见的纯呈现装饰，不新增 / 修改 harness 工具、参数、命令或模型可调用能力；模型没有新的入口，按流程豁免，不改 `scripts/lumir-skill-capabilities.json` 与 `scripts/lumir-skill-exempt.json`。`editor-live-preview` 已有能力索引行（`scripts/lumir-skill-capabilities.json:9`），不在豁免清单；保留 `node scripts/gen-lumir-skill.mjs --check` 绿，归档时由 `openspec-archive.mjs` 重新生成内置 lumir skill 并提交。

## 7. 验证与节点 2

- [ ] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 7.2 `bash scripts/docs-check.sh` 通过（含归档对账、Guards、lumir skill 一致性）；`scripts/gate.sh quick` 绿（照抄 `GATE RESULT` 原文行与退出码；不可用「X/Y PASS」复述）。
- [ ] 7.3 性能按 ADR 0002：跑 `scripts/gate.sh all`（或至少 perf 档）并照抄 `GATE RESULT` 原文行与退出码、读 `.local/perf/keypress-to-paint.json`；引用读数时带 `scripts/perf/keypress-to-paint.mjs:3-6` 的下界声明（不进编辑器文本写入路径）。本 change 的编辑路径成本由 1.9 的单行断言与 design §4 的成本约束守住；若测到回归先定位再修。
- [ ] 7.4 新增 / 修改断言逐条反向必红读数落 `.local/`（见 1.12）；真机验收场景 PASS 证据落 `.local/acceptance/...`；三主题截图经 Alex 过目后再按 5.3 更新基线。
- [ ] 7.5 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）：implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算；并补归档前五要件与归档后读数两段。
- [ ] 7.6 信息卫生：新增 / 修改的 fixture、截图、文档只用合成名称（如 `notes/x/y/a.md`）与合成正文；提交前对改动面做 text 级 grep 清扫，绝不写入真实 vault 内容。
