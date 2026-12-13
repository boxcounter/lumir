# Tasks: show-list-leading-whitespace-dec12

证据目录（git 外）：`.local/missions/show-list-leading-whitespace-dec12/`。worktree 内产生的证据在清理前复制到主仓 `.local/`（REVIEW.md「证据只在终端跑过」条）。

## 0. 裁决落地

- [x] 0.1 节点 1 通过后，把 Alex 对两个裁决点的裁决写进 `proposal.md`「节点 1」（2026-12-12：裁决 1 = A、裁决 2 = T1，均为推荐项，spec delta 原文即该口径，无需改条款）；design §2、§6、§8 去掉待裁标记。

## 1. 合同

- [x] 1.1 `docs/specs/lists.md` 按 design §6 改写：适用范围、术语、L1（合并）、L2（只留项首行）、L3 补句、L5、L6 适用范围与组合期装饰款、证伪方式第 1–5 条、与实现的关系第 3 条、已知边界整节；文件头状态行补本 change。
- [x] 1.2 `docs/specs/editor-caret.md` 按 design §7 改 C6 与输入分布表。
- [x] 1.3 `rg` 清扫旧表述（REVIEW.md「设定类现状断言只读了一句话」条）：`src/`、`docs/`、`openspec/specs/` 里「真续行…隐藏 / 吞掉行首」「L2 落在正文列」「续行行首缩进」类注释与文字逐处改准（至少 `src/preview/lists.ts` 第 30–36、1405–1410、1436 行附近注释，`docs/specs/editor-caret.md` 第 61 行）。另清 `docs/specs/replace-widget-contracts.md` 与 `tests/unit/replace-widget-registry.test.ts` 的 `list-continuation-indent` 条（改述为引用内续行）。

## 2. 探针先行（IME）

- [x] 2.1 **Alex 人工已完成（2026-12-13，结果见本条末「人工结果」）**（原要求）：真机 + 真实输入法（系统拼音，及 Alex 日常输入法）在探针构建或实现首版上跑一次带 `editorWitness` 事务序记录的探针：项内段落行 c = k 的正文起点、行首空白内部（第 1 列）、c < k 的 lazy 行各做「首字符 → 删空 → 起点再退格 → 候选提交 → 一次撤销」。记录：组合中候选的宽度对同字体自然宽、候选起点对 X(c)（layoutProbe 的 `head_natural_ok` / `head_at_xc` / `composing`）、提交后列映射、事务序。把真实顺序写进 design §3 第 6 条，标明哪些是记录到的、哪些是推断（REVIEW.md「输入法（IME）相关设计从合成事件出发」条）。候选带字距若成立，先定处理办法再进 3.x。
  - 现状：原生 IME 无机器通道（README「native WKWebView IME 不可达」），实现未等该探针先行——这是对 REVIEW.md 第 28 条顺序的偏离，理由：本 change 只去掉这些行上的 L6 闸门、不新增组合期逻辑，chromium CDP 真引擎组合（4.3）已证提交字符不进字距段、一次撤销复原。人工现场已备：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/999m-ime-manual-tmp.md`（四个人工窗口：P1 正文起点 / P2 行首空白第 1 列各「键入 shi 不提交 → 空格提交」，组合中与提交后由 layoutProbe 读 `indent_ws_text` / `indent_ws_clean` / `composing`，editorWitness 录事务序），跑法见该文件头。
  - **人工结果**（2026-12-13，Alex 真机 + 系统拼音，DSH 驱动 + `layoutProbe` / `editorWitness`；临时场景 999m / 999n 用后已删、未入库，证据留在下列目录）：
    - run1 `.local/acceptance/2026-12-13/999m-ime-manual-tmp-run1-operator-timing/`（`status.txt` = FAIL）：Alex 的操作时序与探针读数时点错位，整轮作废；归类**环境 INVALID（操作时序）**，不计产品 FAIL。
    - run2 `.local/acceptance/2026-12-13/999m-ime-manual-tmp-run2-p1pass-p2-late/`（`status.txt` = FAIL，仅因 P2 提交窗口）：**P1 正文起点组合全 PASS**——组合中候选按自然宽、从 X(3) 起、列映射不变（`composing` / `head_natural_ok` / `head_at_xc` / `indent_ok` 同行命中第 4 行）；提交后列映射复位（3 列，偏差 ≤ 0.5px）、「是」从 X(3) 起；提交后源码 = 3 空格 + 是 + 原文；一次撤销回到原文。P2 组合中候选按自然宽 PASS（第 6 行）；P2 提交窗口 Alex 操作晚、无按键送达，该段作废，归类**环境 INVALID（操作时序）**。
    - run3 `.local/acceptance/2026-12-13/999n-ime-manual-p2-tmp/`（`status.txt` = PASS，窗口 15s / 10s）：P2 单独补跑 PASS——组合中候选按自然宽；提交后行首只剩 1 列空白、「是」从 X(1) 起；提交后源码 = 1 空格 + 是 + 5 空格 + 原文。`editorWitness` 事务序留存于 `…/999n-ime-manual-p2-tmp/editor-witness/ws-ime-p2-{start,composing,commit}.jsonl`（P1 的 witness 报告随驱动环境重置未留存，P1 只有 layoutProbe 与 AX 读数）。
    - 记录到的真实事务序（P2，WKWebView 系统拼音，已写入 design §3 第 6 条）：组合期每个字母一次 `compositionupdate` + `beforeinput` / `input` `insertCompositionText`，事务 `input.type.compose.start` / `input.type.compose` 逐字符增文；提交是 `beforeinput` `deleteCompositionText`（整段候选删空）→ `beforeinput` `insertFromComposition`「是」→ `compositionend`，其后事务无文档改动；撤销栈深度 2 → 3。与 chromium CDP 组合（4.3）的顺序形态一致。
    - Alex 确认：行首空白内组合时，插入点之后的文字右移恰等于候选宽度，是正常插入行为（lead 撤回「跳动」表述）；候选带字距不成立。
    - 偏离登记：实现未等探针先行（见上「现状」），以本次人工结果补；结果与首版推断一致，未触发返工。

## 3. 实现

- [x] 3.1 `src/preview/lists.ts` 的 `listLineRender`：项内段落行（design §2.1）不再返回 `hidden`，改返回 `indent`（行首空白区间）；引用边界（行首越过 `>` 或祖先有 `Blockquote`）保持原 `hidden`。`listHiddenRangeAt` / `listContentStartAt` 不改代码，随之在这些行上不命中。
- [x] 3.2 k 的计算：对所属项 marker 行调用同一份 `listLineRender` 取 `hidden.to` 的列宽（tab 按 4 列制表位），marker 行无正文时 + 1；不另写 marker 宽度规则。
- [x] 3.3 `build()`：按 X(j) 产出行首空白装饰（第一版为 `cm-lp-ws` 字距段；评审 r1 后改为字符两侧的 `cm-lp-ws-gap` 间隙 widget，见 8.1）与行装饰 `cm-lp-list-ws`（`--lp-ws-indent = X(c)`）；这些行不挂 `cm-lp-list-line`。实现期修订：tab 改用长度型 `tab-size = X(终点列)`（chromium 不对 tab 施加字距，对照实验 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/``tab-size-experiment.md`；design §3「实现期修订」）。
- [x] 3.4 测量：同一次 `requestMeasure` 的 read 段里，在 `scrollDOM` 下用隐藏 span 实测空格与 `tab-size:0` tab 的页面自然宽（各 20 个取平均），随字体 / 字号 / 主题变化重测；不用 canvas 值。（tab 已不需要自然宽，见 3.3。）
- [x] 3.5 `src/preview/theme.ts`：`.cm-line.cm-lp-list-ws { padding-inline-start: calc(var(--lp-quote-inset, 0px) + var(--lp-ws-indent)); text-indent: calc(-1 * var(--lp-ws-indent)) }` （tab 宽由行内样式的 `tab-size` 承担，无单独 CSS 规则）。
- [x] 3.6 不改 `src/enter-indent.ts`、`src/editor.ts` 命令层与 `src/keys.ts`；若 2.1 要求组合期处理，改动落在 `lists.ts` 的组合冻结路径并回写 design。

## 4. 测试与反向必红

- [x] 4.1 单测 `tests/unit/list-lazy-continuation.test.ts`：design §5.1 的输入分布；`HIDDEN_CASES` 删去「真续行整段藏」一格并改为反向断言（`hidden === null`、`indent` 端点）；k 对拍独立模型；引用内同形行 `hidden` 与修订前逐值相同。新增 `tests/unit/list-leading-whitespace-dec12.test.ts`（9 条）；全量单测 `pass 2801 / fail 0`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/``unit-all-r3.log`）。
- [x] 4.2 单测 `tests/unit/list-content-start.test.ts`：项内段落行任意位置为 false；上游 Enter 续行缩进与文字起点 Backspace 结果钉住（design §4 第 5、6 行的实测值）。
- [x] 4.3 新 chromium 属性测试 spec（结构 / 几何断言，无像素基线）：design §5.2 的生成器、几何读法（元素 / Range 矩形）、容差（≤ 0.5px；c ∈ {0, k} 与项首行对拍修订前读数 ≤ 0.1px）、L3 复测、交互（⌃F / ⌃B / ⌃D / 点击 / 选区 / 剪贴板）、CDP 组合；栏宽 1280 / 640 / 320；32px 字号与改字体后重读。落地为 `tests/visual/scenes/list-leading-whitespace-dec12.spec.ts`，并加入 `webkit-realua` 项目（精确判据取元素矩形，WebKit Range 截断时逐字符容差 1.05px）：两引擎 `13 passed / 1 skipped`（CDP 用例仅 chromium；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/``visual-new-spec-both-r5.log`）。改字体族未单独做（字号档已覆盖「随字体重测」路径）。
- [x] 4.4 改写依赖旧语义的既有断言：`tests/visual/scenes/lists.spec.ts`（第 52 行 mixed.md 对齐组按 裁决 2 结果改 fixture 或分组；第 359–383 行 L1/L2/L3 用例改为 X(c) 判据；第 708–721 行对照用例核对）、`cursor-motion.spec.ts`（续行原子步）、`logical-line-selection-nov30.spec.ts`（`CONT_DOC` 的「hidden indent」续行）、`editing-oracle.spec.ts`（lazy / 续行同形对照格）、`lists-hanging-indent.spec.ts`、`markdown-editing-stability.spec.ts` 中统计 `.cm-lp-list-line` 的断言。每处改动写明对应 L 条款。实测只有 `lists.spec.ts` 第 52 行的对齐组红（定位器用 `.cm-lp-list-line`、mixed.md 两条任务续行按 CommonMark 内容列缩进）：定位器改 `.cm-line` 并跳过行首空白，mixed.md 两行改按 k 缩进（裁决 2 = T1）；其余 16 个相关 spec 不改即绿（`456 passed / 2 failed（即上述）/ 10 skipped`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/``visual-related-r2.log`；改后 `lists.spec.ts` 22 passed，`visual-lists-spec-r1.log`）。`cursor-motion.spec.ts` 的 NAV_DOC 无续行，不需改。
- [x] 4.5 反向必红（design §5.3 每条，变异走 `scripts/visual/mutation-check.sh`），红 / 绿两次读数进证据目录。读数见 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/`：单测 M1（退回 hidden 路径，5 条红）/ M2（k 改 CommonMark 内容列，1 条红）→ 恢复 29/29 绿；视觉 V1（hidden 路径）/ V2b（空格自然宽偏 0.2px）/ V3（去负首行缩进）/ V4（tab 改 tab-size:0 + 字距）/ V5（恢复续行原子步）均红、恢复构建主包哈希复原；V2（改用 canvas 空格宽）在 chromium 与 Playwright WebKit 上**不红**——两者 canvas 与 DOM 空格宽一致，0.2px 差只在 WKWebView，归真机几何读数；lists.spec 对齐组把 mixed.md 第 18 行退回 2 空格即红（偏 30.75px）。

## 5. 真机验收

- [x] 5.1 只读几何探针：照 `layoutProbe` / `editorWitness` 模式新增 dev-only 注入（`LUMIR_ACCEPTANCE_PORT` + 专用开关，`apply: "serve"`，不 dispatch / 不改选区与文档），读法移植探针分支 `scripts/acceptance/driver/probe-grid-driver.mjs`，只取元素 / Range 矩形，不用 `coordsAtPos`；`scripts/acceptance/README.md` 动作表登记。落地为既有 `layoutProbe` 的可选 `indent` 参数（复用其注入与端点，不新开探针），命令校验单测 `scripts/acceptance/lib/layout-probe.test.mjs` 6/6 绿。
- [x] 5.2 新增真机场景（编号按 README 规则取未占用号，如 `12f-list-leading-whitespace-dec12`）+ 合成 fixture：Alex 现场两次 Ctrl-D 路径、0 / 1 / 3 / 6 空格与 tab、第二段、三档深度、软折行长行、中文续行；步骤与判据见 design §5.4（几何 ≤ 0.5px、绘制光标 ≤ 1.1px、落盘字节、一次撤销）。`node scripts/acceptance/coverage.mjs` 重生成、`node scripts/acceptance/run.mjs --check` 通过。落地编号 `120w-list-leading-whitespace-dec12`（item 120），fixture `list-leading-whitespace.md`。
- [x] 5.3 跑新场景：实现构建 PASS；对修订前 master 构建跑一次作反向必红（预期非标准缩进与光标列断言 FAIL）。2026-12-12 DSH 驱动：实现构建 `PASS 29.6s`（`acceptance-120w-r4.log`，status 与证据复制在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/acceptance/120w-fixed/`，逐行读数 `acceptance/120w-fixed-layout-reports.jsonl`：七种行 `indent_max_dev` 0.00–0.02px，「 C」终点 9.45 vs X(1) 9.46，光标中线偏差 0.59 / 0.98 / 0.78 / 0.77px）；修订前 `src/preview/lists.ts` + `theme.ts`（master）`FAIL`、17 条断言判红（`acceptance-120w-master-reverse-red.log`、`acceptance/120w-master-reverse-red/`）。前三轮 FAIL 归类为**测试 oracle 缺陷**：正则多写了 `/m`（套件正则自带 m）、vite 中间件只转交 id / line（indent 被丢）、光标取左缘而非中线（CM 光标 margin-left −0.6px），修后复跑。
- [x] 5.4 回扫既有场景的期望（逐条核对，不只新增）：`120`、`255`、`271`、`888`、`893`、`894`、`895`、`153`、`158`、`269`、`43`、`59`、`100`、`261`；含续行文本的 `editor: has/not` 断言按「AX 文本含行首空白」改准；改过期望的场景重跑取 PASS。2026-12-12 实现构建上 14 个场景按原期望全部 PASS（`结论：14/14 PASS`，`acceptance-rescan-r1.log`，证据复制在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/acceptance/rescan/`），无需改期望：它们的 fixture 没有带非 k 缩进的项内段落行，`editor: has/not` 断言也不覆盖续行的行首空白（120 是 c = 0 路径）。

## 6. 视觉基线

- [x] 6.1 列出含列表的 PNG 基线 spec（至少 `render-codeblock.spec.ts`、`render-quote-list.spec.ts`、`markdown-combo.spec.ts`、`typography.spec.ts`、`app-main.spec.ts`，以 `rg` 与 design §5.5 的扫描脚本补全），逐个跑 `scripts/visual/run.sh --stale-check <spec>`，记录退出码。预期零差异（标准缩进逐值相同）；非零退出逐张看差异图并归因，**不得 `--update`**，差异截图交 Alex 过目（基线更新是人肉裁决点）。实测 18 个 PNG 基线 spec 的零容差只读比对：实现构建 `23 failed / 191 passed`，同机修订前（master 的 `lists.ts` / `theme.ts`）构建同样 `23 failed / 191 passed`，失败集合逐条相同、69 条像素差读数逐条相同（`visual-stale-check-r1.log` vs `visual-stale-check-master.log`）——这 23 条是本机零容差下的既有漂移，与本 change 无关；本 change 对这些基线的像素贡献为 0。未执行任何 `--update`。
- [x] 6.2 本地 `scripts/gate.sh visual` 一次（改了 `src/preview/**` 与 `src/style` 相关面），照抄 `GATE RESULT` 原文行与退出码。2026-12-13 tip `e118d662`（按 `/tmp/lumir-visual-gate.queue` 排队，00:23 轮到、01:14 结束）：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0；`GATE PASS visual-regression 2950s`（15 skipped   2979 passed (49.1m)；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/gate-visual-r3.log`、`gate-visual-r3-visual-regression.log`）。零 `--update`。

## 8. 评审 r1 返修（报告 `/Users/boxcounter/Code/Boxcounter/lumir/.wt/propose-list-visible-leading-ws-dec12/.local/reviews/show-list-leading-whitespace-dec12-r1.md`，绑 `6e0fc171`，needs-changes）

- [x] 8.1 P1-1（产品缺陷）tab 非末位停位错、tab 缩进嵌套 c = k 回归：实现改为「自然宽字符 + 两侧定宽间隙 widget」，tab 以 `tab-size: 0` 归零再由间隙补足（不再依赖 CSS tab 停位原点），宽度按 1/64px 量化（`fef518ff`）；design §3 改正错误论断（`786fbc02`）。属性测试 LEADS 补 `\t ` / `\t  ` / `\t\t ` / `  \t ` / `\t \t` 与「marker 行原样前缀 + 空格」的 c = k 写法，KINDS 补 tab 缩进嵌套 ul / ol（`\t- ` / `\t1. `）；真机 fixture 补 tab 嵌套 c = k 行与两个 tab 的行。
- [x] 8.2 P2-1（代裁：行首空白只认 U+0020 与 tab）：`indent` 只取 `/^[ \t]*/`；合同（delta、lists.md 术语与 L1）写明字符集；单测钉 `   　　x`（indent 3）、`　　x`（null）、NBSP、空格 + tab + U+3000；属性测试与真机各补一行。
- [x] 8.3 P2-2（代裁验收口径：组合期候选按自然宽、其余字符不跳动）：先在 chromium CDP 组合复现（第一版即红，见 8.6 R1），改为间隙 widget 后候选落进间隙之后的无样式文本、按自然宽；属性测试补「组合中候选宽度 = 同字体自然宽 ±0.5px、正文起点组合从 X(c) 起、其后字符紧接候选」；WKWebView 部分并入 2.1 人工现场（999m 文件已加组合中 `head_natural_ok` / `head_at_xc` 读数与目测提示）。行首空白内部组合：候选自然宽，起点在该列前半间隙之后，提交后按新行首空白重排——写进合同 L1 (f) 与已知边界 7（代裁）。
- [x] 8.4 P3-1 覆盖口径：属性测试加 320px（同一生成器的子集文档，原因见 design §5.2）、`100.` / `2)` / 有序任务 / 深度 4；c = k 以同渲染的项正文列 B 代理「修订前读数」、未在 master 构建上对拍——在 design §5.2 与本条如实写明。
- [x] 8.5 P3-2 行首空白内部 Enter / Backspace：保留上游行为，写进 lists.md L1 (g) 与 delta，单测钉住实测结果（Backspace：第 2 列一次删 2 个、第 3 列删 1 个、第 1 列不接管；Enter：插空行并重写本行缩进，4 列行第 1 列 → 5 列、k 列行第 1 列 → 3 列）。P3-3 旧 L2 用例名与 quote-list-geometry「隐藏缩进」注释改为新口径（`766ab5ee`）。P3-4 量具 read 段只读、字体同步移到 write 段（`fef518ff`）。
- [x] 8.6 反向必红（`scripts/visual/mutation-check.sh`，变异前后主包哈希不同、恢复后复原，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/visual-reverse-red-R*.log`）：R1 退回第一版实现（`6e0fc171` 的 lists.ts + theme.ts）⇒ L1 1280 与 L6 均红；R2 indent 改回 \S 口径（含 U+3000）⇒ L1 红；R3 去掉 1/64px 量化 ⇒ L1 红（c = k 偏 0.11–0.16px）；R4 给空白字符加回字距 ⇒ L6（组合候选拉宽）红；R5 tab 跨列不按 4 列制表位算 ⇒ L1 红；R6（webkit-realua）不扣 tab 自然宽 ⇒ L1 红。真机 120w 对第一版实现（`6e0fc171`）跑：`FAIL`、14 条判红（`acceptance-120w-prevtip-reverse-red.log`）。
- [x] 8.7 复跑：单测 `pass 2803 / fail 0`（`unit-r2-2.log`）；新属性测试两引擎 `15 passed / 1 skipped`（`visual-r2-both-5.log`）；相关 17 个视觉 spec + 新 spec `473 passed / 11 skipped`（`visual-related-r3.log`）；零容差比对与 master 失败集合、69 条像素差读数逐条相同（`visual-stale-check-r2.log` vs `visual-stale-check-master.log`）；真机 120w `PASS 29.8s`（`acceptance-120w-r6.log`，证据 `acceptance/120w-fixed-r2/`，逐行读数 `acceptance/120w-fixed-r2-layout-reports.jsonl`）；14 个回扫场景 `14/14 PASS`（`acceptance-rescan-r2.log`，`acceptance/rescan-r2/`）。前两轮 120w FAIL 归类为**测试 oracle 缺陷**：fixture 新增的 tab 列表与上方任务列表连成同一组（正文列单位数写错）、并把任务续行后的 Enter 变成松散列表续行——加一段隔开后复跑 PASS。

## 9. 评审 r1-delta 收尾（报告 `.local/reviews/show-list-leading-whitespace-dec12-r1-delta.md`，绑 `f3e1e4d7`，clean-with-nits）

- [x] 9.1 P3-a：L5 用例每个行首空白位置分别以 assoc = −1 / +1 放光标、并在 ⌃F / ⌃B / ← / → 每一步对拍 |光标中线 − X(j)| ≤ 0.5px（WebKit 1.05px）；两引擎 `2 passed`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/visual-r3-L5.log`）。反向必红：R7 间隙 widget 的 side 对调 ⇒ L5 红（`visual-reverse-red-R7-chromium.log`）；R8 只改 `WhitespaceGap.coordsAt` 取反侧边（间隙几何不变、光标画错）⇒ L5 红，首条「r-ul-d1-2 第 0 个位置 assoc=-1：光标 2.11 vs X(0) = 0.00」（`visual-reverse-red-R8-chromium.log`、`visual-reverse-red-R8-detail.log`）；恢复后主包哈希复原。
- [x] 9.2 P3-b：`src/preview/theme.ts`、`scripts/acceptance/driver/layout-probe-driver.mjs` 头注释、本文件 2.1 与 3.3、人工现场文件 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-list-leading-whitespace-dec12/999m-ime-manual-tmp.md` 里的旧 `.cm-lp-ws` 字距口径改为间隙 widget / `head_*` 读数。
- [x] 9.3 P3-c（lead 代裁：接受现状）：lists.md L1 (a) 与 delta 补「列中点 ±1px 内落到任一侧都算」的容差。
- [x] 9.4 范围外：`tests/unit/ime-collapse-settle.test.ts` 负载下偶发红（gate-quick-r2 一次），评审 r1-delta 已归因为既有 flaky（依赖闭包不含 lists.ts / theme.ts；增量解析时间预算），建议另立 finding，不归本 change。

## 7. 验证

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（`Totals: 34 passed, 0 failed (34 items)`，退出码 0）
- [x] 7.2 `bash scripts/docs-check.sh` 通过；`scripts/gate.sh quick` 照抄 `GATE RESULT` 原文行与退出码（tip `e118d662`：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0，`gate-quick-r4.log`；docs-check 退出码 0）
- [x] 7.3 新增 / 修改的断言逐条做**反向必红**实测（汇总见 4.5、5.3、8.6、9.1）（4.5、5.3 汇总），两次读数记进证据；无断言变化写「无新增断言」。
- [x] 7.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
