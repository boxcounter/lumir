# REVIEW.md — 反复踩过的坑（开工前检查清单）

worker 动工前、reviewer 给出 verdict 前逐条过一遍。每条按「症状 / 根因 / 证据 / 防线」写，
防线是祈使句，指向下一次这类改动里可执行的一个动作。能落进 canonical 文档的规则不在这里复制
（AGENTS.md 原则），只给指针。

**收录门槛**：重复踩过 ≥2 次，或单次但代价高（静默丢失、假绿、不可逆）。无证据的条目不收。

**条目生命周期：出口判据是「吸收」不是「沉默」**（2026-10-17 起）：条目的防线搬进更近的居所
（门禁机器判定 / canonical 文档 / AGENTS.md 硬规则）后，条目直接从本表删除——主题、居所指针
与证据锚点留 git 历史（`git log -p -- REVIEW.md`），已固化条目不留在活文件里占通读预算
（stub 连号删除，2026-10-17 Alex 裁决）。**没再犯不是删除理由**——沉默通常恰是防线在起作用。
复发不是升格触发器，是「当前居所没拦住」的信号：先查防线该不该往更近的居所搬
（人读 → tower 注入 → 机器门禁）。
仍指导当前操作的引用随防线改指承接位置；历史案例按原提交追溯。验收场景按整文件计算指纹，单改背景说明也会使已有跑道对照失效。

**编号是 legacy ID，新引用用主题锚**（2026-10-17 起）：历史上全仓以「第 N 条」引用本表
（约 880 处，多在代码注释），编号因此**不复用、不重排**；但新写的引用一律用
「REVIEW.md『<条目主题词>』条」的主题关键词锚（与 backlog 维护规则同口径），不再用编号——
编号锚已兑现过一次歧义（曾有两条「第 5 条」：重试条与本条目，AX 裁切条 2026-10-17 改号为
第 24 条）。归档文件（`openspec/changes/archive/`）里的数字引用永不回改，解析走 git 历史；
活文件的存量数字引用已于 2026-10-17 全量换锚（约 556 处 / 250+ 文件），编号不再承重。

**语料与挖掘口径**（2026-09-17，M146）：三条独立线各自挖完再归并——`.tower/comms/reviews/` 261 份
评审 verdict（130 份带 P1/P2，逐份读完）、`.tower/comms/findings/` 87 份 + `docs/backlog.md` 全文、
`git log` 的 fix/repair 提交簇 + `.tower/comms/log/activity.log` 中 >2 轮评审的 mission。`.tower/**`
不入 git（`.git/info/exclude`），所以证据优先给仓内锚点（commit / tracked 文件行），现场原卷另附
`.tower` 路径供本机复查。

## 一、假绿：断言看着有覆盖，实际不判任何东西

**1. 断言等价于子串，没有区分度**
- 症状：`/PAUSE-PROBE[\s\S]*$/m` 在探测串位于文档中部时同样 PASS；`AXTextArea[\s\S]*?\(focused\)` 在 `(focused)` 落于其后的节点（冲突 toast 的按钮）上照样匹配。
- 根因：判据没有区分度——「看着更强、其实等价于子串」。
- 证据：提交 `90ea069`；`scripts/acceptance/README.md` 的「匹配值」段（正则一律带 `m` flag 的三处边界）；2026-11-27 场景 881 两跑——r1 的 `ax: { not: "JUMP-TARGET-39" }` 在 49 行 fixture 上恒红（整篇都渲染进 `AXTextArea.value`，含第 39 行），跳转后的「标记出现」又恒绿；r4 换 160 行 fixture 实测 `AXTextArea.value` 只含**渲染窗口**（到第 53 行，解码后 215 字符）——远距行因此可判「是否滚进窗口」，但 `*Since` 跨滚动不可用。落点改为「目标行进入窗口 + 再开 goto-line 读预填行号」（场景 56 的手法；证据 `.local/acceptance/2026-11-27-ux-goal{,-r4}/881-text-input-select-all-nov26/`）。真机 2026-11-27 场景 882：撤回后原文只应出现在 composer，`node: { role: AXStaticText, name: "q882-WITHDRAW", present: false }` 却命中了 CodeMirror 在 `AXTextArea` 下的同文本子节点——同一串文字在正文里也有，负向断言恒红（面板实际已重建，transcript 只剩空态提示）；修法是 `node` 断言忽略 `AXTextArea` 的后代 `AXStaticText`（`lib/ax.mjs` 的 `hasEditorAncestor`）。
- 证据（2026-12-12，change add-activatable-registry-gate-dec11 的变异实验）：表格全屏「去掉委托监听」的第一次实验把事件名改成不匹配 `Event` 类型的字符串，tsc 报错、`pnpm build` 失败，`vite preview` 照旧服务旧 `dist`，普查跑在**未变异的产物**上得到「绿」；读数作废、用可编译的变异重做才红（独立评审 r1 核实）。防线落成脚本 `scripts/visual/mutation-check.sh`：构建失败即中止，并打印变异前 / 后 / 恢复后的主包哈希（变异后必须不同于变异前）；以后任何「变异实验」一律走它，不手写 sed + build。
- 证据（2026-12-26，恢复旧备份，`0442b349`）：`tests/unit/recovery-ownership.test.ts` 曾在模拟后端回调里检查保存基准。故意让缺基准的备份沿用打开文件时的版本，旧测试仍绿：`saveDocument` 把断言异常当作保存失败捕获了。评审时追问：回调不执行或异常被业务层接住，测试还能判红吗？若不能，先记录调用，待操作结束后在测试主体核对次数与入参。本例只接受一次携带 `recovery-unknown-base` 的保存；同一错误实现判红，恢复后判绿。
- 证据（2026-12-27，读文件回送与停止续问）：一次请求里的调用和结果在同一行，编号可能来自调用，正文却属于另一条结果。整行包含标记、脚本回答正确都不证明回送完整。逐条配对，再检查本轮结束后的窗口；把相同的迟到片段分别放在停止时、续问后，两个观察点都必须能拦住。
- 防线：下次写断言时，先造一个**必须让它 FAIL 的输入**（探测串放错位置、标记挪到别的节点）实测一次，确认它红了再提交；落点类断言用 `ax: { focused: … }` 解析形态，不用跨节点正则。判「某串不在场」时先确认它不会出现在编辑器内部文本里（`AXTextArea` 的 value / 子节点），编辑器内容一律按 `AXTextArea` 的 value 判。**判据要跑在真实数据形态上，不是断言生成代码的文本形状**（2026-12-07 现场，见本条证据末段）。
- 证据（2026-12-07，change harness-agnostic-driver-dec06 的 DSH 驱动）：`type_text` 的落地自验第一版用 `Array.prototype.find` 取「文档序第一个带 `focused` 的行」当目标，而能力侧把**整条焦点链**（祖先 + 叶子）都标 `focused`——单测只断言了生成代码里含 `focused` 字样与 `before/after` 结构（文本形状），**没有把判据跑在真实树形态上**，于是放走一条 P1：无 index / 无坐标形态恒取到最外层祖先（`AXScrollArea`，那行没有 value ⇒ 回退整行余串 ⇒ 恒判未落地），评审用夹具复算 `landed=False`（文本其实落地了）。同族第二条：单测里的「反向必红」只断言 `String.replace` 生效了（`assert.notEqual(without, code)`），没有把**同一条判据**在变异体上重跑——等于没有反向必红。修法：判据本体抽成纯函数（`scripts/acceptance/drivers/dsh/landing.mjs`），程序用 `toString()` 嵌同一份源码，单测直接跑行为（`FOCUS_CHAIN_TREE` 改 value ⇒ landed；不改 ⇒ 未落地；无关节点 value 变 ⇒ 仍判未落地）；反向必红一律写成「变异体上同一条判据判假」。

**2. 读不到当成空：比较在 `"" === ""` 上空转**
- 症状：modal 打开期间 AX 快照里没有 `AXTextArea`，`null ?? ""` 与逐字节基线比出「未变化」，负向断言与 `unchangedSince` 全程恒真（M135 r2 P1-1）。
- 根因：把「目标不可读」与「目标为空」混为一谈，判据因此没有输入。
- 证据：提交 `28aeade`；`scripts/acceptance/README.md`「编辑器不可读 ≠ 文档为空」条。
- 防线：下次写「未变化 / 不存在」类负向断言时，先确认读到的是真值不是缺失值——不可读一律判 FAIL；基线要在会挡住读取的动作（开 modal、切窗）之前记录。

**4. 断言写死了会滚动或跨天复用的产物路径**
- 症状：诊断日志按 UTC 日期命名而验收 `env/` 目录跨天复用，写死日期的断言此后每天读到上次 run 的旧文件——永久空过；换机又直接 FAIL。
- 根因：断言路径假设「本次运行会生成什么」，而不是「取最新那一份」。
- 证据：提交 `10b8a35`；`scripts/acceptance/README.md` 的 `record` / `file` 断言条（glob 取 mtime 最新一份的口径）。
- 防线：下次断言运行期生成的产物时，用 glob 取 mtime 最新一份，并做一次**反向验证**——放一个 mtime 更晚但不含目标内容的文件，确认断言如实 FAIL，再删掉它。

## 二、重试与校验口径

**5. 重试用「拼接后的串」或「出现次数」当成功判据**
- 症状：注入 `eedle` 只落地 `dl` 得 `ndl`，按次数口径重试拼成 `ndleedle`，`eedle` 恰现 1 次 = N+1 即放行，而输入框已坏、子串断言照样绿。M135 r2 发现 → M140 r1 独立复验 → M143 才修好。
- 根因：成功判据与被测行为耦合；子串/次数分不出「干净落地」与「残段 + 整串拼接」。
- 证据：提交 `26af222`、`d4f644b`；`scripts/acceptance/README.md` 的「历史教训（别再回到旧口径）」段。
- 防线：下次给不可靠通道（键鼠注入、外部进程、文件写）加重试时，把重试条件写死为「目标状态与重试前逐字节相同」，partial 状态一律报错不重试；改口径时把旧口径的假绿反例连同「别再回到旧口径」写进注释。

## 三、口径与制品脱节

**6. 覆盖声明超出真实验证**
- 症状：`tasks.md` 声称场景断言了「表格内收窄」而场景没做（M144 r1 P2-1）；M135 r1 把 7/8 标成「行为已验」，未覆盖的四条子行为在三个桶里全部消失；文档在跑通前写、跑通后没回改。
- 根因：覆盖分类按「场景写了」而不是「证据目录里真实 PASS」。
- 证据：提交 `e5ef190`、`6ed8a63`、`6d48d47`（都是把数字/表述改准的收口）。
- 防线：下次写「已验 / 已覆盖」时逐条给出证据指针（场景名 + PASS 计数），拿不出 PASS 证据的一律写「未验」；跑完回来核对文档数字与证据目录一致。

**7. 证据只在终端跑过，没落成文件或指针已失效**
- 症状：评审复验发现报告里声称的证据目录不存在（M143 r1 P2-1）；另一处证据实际留在 worktree 内，worktree 清理后指针失效（M138 r1 P2-2）。
- 根因：自报证据不落盘，或落在会被清理的位置——合并评审无从复核。
- 证据：`scripts/acceptance/README.md` 的「证据布局」节与「重试次数写进证据」口径；AGENTS.md 硬规则「批次收尾顺带 `git push origin master`」（同族：落地动作无人校验）。
- 防线：下次声称「跑过了」之前，用绝对路径 `ls` 一遍自己写下的证据路径再写进报告；证据落在 `.local/`（本地留存、git 外）而不是 worktree 内；写不出可 `ls` 的指针就等于没跑。

**8. 同一语义两处真源，改动只落到一处**
- 症状：frontmatter 行数上限曾在 `wikilinks.ts`（200）与 `frontmatter.ts`（512）各写一个值；着色语言表在 `editor.ts` 与 `preview/code.ts` 各有一份；扩展名集合也漂过（`e33e10b` 收敛过一次）。前两处已收口，现状见证据。跨层同理（M368，2026-10-07）：harness live 的 `done` 事件成功时 summary 是固定哨兵串「成功」，前端据此判成功 / 失败，而 M367 已把 `panel_summary` 的形状落进持久化路径（成功 = 参数摘要 / 失败 = 状态·错误码）——同一条成功语义被两端各判一次，改动只落到一处即静默改判。
- 根因：没有单一来源，跨文件（或跨进程）一致性没有门禁。
- 证据：已收口的现值（2026-12-14 核对）：行数上限只有 `MAX_FRONTMATTER_LINES`（`src/preview/frontmatter.ts:60`），`src/preview/wikilinks.ts` 改读同一份 `scanFrontmatter`；着色语言表只有 `LANGUAGES`（`src/preview/code.ts`，`src/editor.ts:97` 导入）；收口提交 `6e8e70a5`（M152，2026-09-17）；提交 `e33e10b`。现存例子（2026-12-14 总体盘点 6.3）：「非列表块边界」的节点集合在 `src/preview/lists.ts:66`、`src/preview/containers.ts:110`、`src/enter-indent.ts:77`、`src/list-indent.ts:85`、`src/list-marker-reindent.ts:38`、`src/preview/block-geometry.ts:66`、`src/preview/code-context.ts:20` 等处各写一份且成员不一；引用前缀 `>` 的解析至少 7 份、tab 换算成列至少 6 份（报告 `.local/reviews/markdown-editing-overview-dec14/report.md` 第六节 6.3）。M368 的跨层现场，finding `.tower/comms/findings/20261007-tower-improve-live-tool-done-panel-summary.md`（落点 `src-tauri/src/harness/turn.rs` 与 `src/harness-panel.ts` 的 tool 行渲染）。
- 证据（2026-12-11～12，change propose-popup-nav-contract-dec11）：浮层的游标移动与 ⌃N/⌃P 识别在 8 个模块里各写一份（quick-open / tabs / tree-menu / toc / vault-switcher / bindings-panel / skill-menu / link-suggest），口径恰好一致只是巧合；`⌃G` 关闭只有 4 处、其余 14 个浮层缺失，标签 / 文件树菜单没有组合期守卫，Skill 候选的守卫只看 `isComposing`。收口：`src/popup-nav.ts` 唯一实现 + `src/popup-registry.ts` 登记表 + `tests/unit/popup-nav-registry.test.ts` 双向对账（持焦列表类 / 候选类模块必须引用 helper、不得手写 `Ctrl-N` / `Ctrl-P`）。
- 防线：下次改「语言 / 扩展名 / 上限」这类表时先 `rg` 全仓确认是否已有同类表，只改一处就不算完成；发现存量两份时写进 `docs/backlog.md` 收口，不要就地再抄一份。跨层 / 跨进程传递的语义同理（成功与否、摘要文本这类）：只应有一处产出——事件直接携带终态字段，不要让两端各判一次，也不要把「判成功」这件事建立在另一个模块的字符串字面上。

**9. 值或开关声明了却没有消费者**
- 症状：声明了的值或开关没有消费者。历史现场：`src/preview/table.ts` 的类型联合里曾有 `"incomplete"`，生产从不产出、`src/` 零消费者；`editor.measure` 能在 config.json 里配、还给校验 warning，但完全不生效（假开关）。两处现已清除（2026-12-14 核对），本条没有现存例子，保留作防线。
- 根因：数据结构先于消费者落地，没有「声明即被消费」的检查。
- 证据：`"incomplete"` 随 `6e8e70a5`（M152，2026-09-17）移除，`src/preview/table.ts` 现零处；`editor.measure` 随 `a58c9bca`（M128，2026-09-12，「清除 editor.measure 悬挂字段」）移除，`src/`、`src-tauri/src` 现零处；现场 `.tower/comms/findings/20260912-worker-hygiene-improve-src-tauri-editorconfig-measure-css-measure.md`。
- 防线：下次新增配置项、枚举值或字段时，同一 mission 内给出消费者或断言其功效；拿不出消费者的收进 `docs/backlog.md`，不要留在代码里冒充能力。

**27. 新增 / 修改 overflow 容器没先定档，滚动条缺陷换个外壳再报一次**
- 症状：同一个形态报了三轮——M406（cli_run 详情横向条太粗）、M628（代码块横向条太粗，同一批没覆盖到它）、M660（vault / 会话浮层纵向条压住行尾 ✕）。规范两档（细条 / 隐藏）写在「阅读面横向滚动条」名下，只写「阅读面」，机器判据只钉 m628 写死的 3 个选择器；盘点出 19 个滚动面，16 个未归挡，新容器换一个类名就绕过全部判据。另一条更隐蔽：真正伤人的不是「粗」而是「条压在可点件上」——容器右缘 0 留白 + 逐行常驻钮时，4px 细条照样盖住钮的右缘。
- 根因：作用域写得比实现窄（只「阅读面」），判据钉的是已知消费者而不是「全部容器」，于是「新增容器先归挡」只是一句文字承诺；「右缘能放什么」没有判据。
- 证据：三轮 dogfood（M406 / M628 / M660）；盘点报告 `.local/reports/scrollbar-audit-oct24.md`（19 面 / 16 未归挡，P1 三处 0 留白）；m628 场景只断言 `.lumir-hp-{codeblock,diff,argv}` 三处。收口：change `scrollbar-tiers-oct24`（三档 + 白名单 + 右缘 12px 不变量 + `tests/unit/scrollbar-registry.test.ts` 双向对账）。
- 防线：动到 `overflow`（新容器 / 改轴 / 改品类）前先答两问——**①它归哪档**（细条 / 隐藏 / 原生 overlay 豁免白名单，写进 `tests/unit/scrollbar-registry.test.ts`，未登记即红）；**②容器右缘 12px 内有没有常驻可交互件**（有就归隐藏档，别只把条调细）。另：`::-webkit-scrollbar` 一写就把该容器两条轴一起翻成占位经典条，「只把横向改细」在 WKWebView 上不可达（M663 实测），别按轴想方案。

**22. 设定类现状断言只读了 requirement 的一句话，把已过时的旧表述当现状引用**
- 症状：worker-m445 起草方案时把「一个 vault 一个会话」当**现状**写进依据；而 M433（change `harness-sessions-per-vault`）落地后，盘上早已按 vault 分目录并存多份历史会话 JSONL、浮层可切换 / 新建 / 恢复，内存态也只是「一个 vault 一个活跃会话」（`RuntimeInner.sessions` 按 vault 键控、resume 铸新 id 替换槽位）。它引用的是 living spec 里**与新版表述并存的旧句**，且三处旧注释（`harness.rs` / `events.rs` / `permission_cache.rs` 模块头）同口径残留，读到任一处即可坐实这个错误印象。
- 根因：现状断言的取证面太窄——只读了 requirement 里的**一句话**（恰好是 M433 没同步改到的那句），没读全条、也没 grep 最新 change 核对；同时 change 改设定时只落了**新增**表述，旧句与旧注释没同步清扫，living spec 里新旧并存，给「读到旧句」留了入口。
- 证据：worker-m445 把已过时「一个 vault 一个会话」当现状引用一事（`.tower/comms/` 该 mission 的起草依据，`.tower/**` 不入 git）；`openspec/specs/harness/spec.md` 会话边界 requirement 新旧表述并存（M448 一并改准）；三处旧注释 `src-tauri/src/harness.rs:5` / `src-tauri/src/harness/events.rs:14` / `src-tauri/src/harness/permission_cache.rs:47`；设定变更的事实源是 M433（change `harness-sessions-per-vault`）。
- 防线：断言「现状是什么」时 MUST 读**整条** requirement（不是其中一句）并 `rg` 最新相关 change 核对设定是否已改；change 改了设定后，MUST `rg` 旧表述（含注释）一并清扫，不留新旧并存——living spec 里一句过时的旧话就是下一次误引用的入口。

**30. 文案改号只改了文案表，调用点仍指向旧编号**
- 症状：两个在途分支各自新增文案、撞上同一个新编号；归档合并时把一侧机械改号（`D1156` → `D1169`），`src/copy-data.ts` 与 `文案-Copy.md` 都改了，`src/harness-panel.ts` 里图片卡 × 钮读屏名的 `t("D1156")` 没跟着改。旧编号在 master 上属于另一条文案（表格 ⇧→ 绑定来由），于是读屏名静默变成一句无关的话；编号本身存在，类型检查和「键存在」类校验都不报错。
- 根因：改号被当成文案表内部的事，没有把「引用这个编号的所有代码」纳入同一次改动；编号只是间接寻址，调用点与文案之间没有语义校验。
- 证据：热修提交 `1551bf33`（`src/harness-panel.ts` 两行）；由 `impl-eink-error-markers-dec11` 的门禁发现（`m454-composer-image-mention.spec.ts:139` 判红）；Alex 2026-12-12「采纳，请你安排。」。
- 防线：改任何文案编号（含合并避撞）MUST 在同一提交中用 `rg '"<旧编号>"' src tests` 找出全部调用点，逐个读上下文，核对改号前后的实际含义。改完再查一次：
  - **旧编号整体退役**：全部调用点随文案迁移，`src` 中旧编号的调用必须清零。
  - **两个分支撞号**：优先让新增一侧换号。清零的是**改号一侧对旧编号的误用**，保留主线原有用途并逐处核对。例如上例中，图片移除按钮改用 `D1169`，表格扩选快捷键的说明仍用 `D1156`。

**31. 长驻元素的语言相关文案只在构造期写一次，切换语言后停在旧语言**
- 症状：harness 面板里 `@` 路径候选与 Skill 候选的 listbox 读屏名在面板构造时取一次 `t(...)`，那时拿到 en 列；套件把界面钉成 zh 后它仍读 "Select a path to mention"，真机场景判红。视觉层的 `@` 候选场景用 `/路径|path/` 判读屏名，en 值也能过，于是放行。同一面板里同形的还有：消息复制钮读屏名；任务区子任务行的「Background」标记与子任务批准卡（评审探针实测切到 zh 后残留 7 处 en，批准卡「已存在的卡不重建」于是永远停在创建时的语言）；对话流在跑子任务的指针行；composer 附件卡的 `@` / × 钮与编号读屏名（CodeMirror 部件切语言时不重建）；只在 render 函数里写、而该函数在隐藏态提前返回的任务区读屏名与段标题（没出现过的任务区留着构造期语言）；对话记录里已上屏的状态标注（已停止 / 已按你的消息转向 / 未完成 / 压缩标记 / 写冲突块 / 错误行前缀），此前按代码注释「已发生事实的记录，不进 onRelabel」处理，Alex 2027-01-02 裁决「标注跟着语言换」后改为重取（消息正文仍不改写）。同族旧现场：M285 标签段读屏名（`src/shell.ts` 构造期取值、配置未到达时落默认 en）。
- 根因：元素是长驻、开合复用的（或是不重建的部件 / 卡片），文案却按「按需构建的浮层」写在构造期；ui-language 的不变量（挂载后无法重写的语言相关文本 MUST NOT 存在）没有机器扫描，只有逐案例断言，且断言用了两种语言都能过的正则。
- 证据：真机 `.local/acceptance/2027-01-01-jan01/1360-harness-at-path-jan01/ax/02-01-路径候选.txt` 第 353 行；修复分支 `fix/harness-menu-relabel-jan01`；评审探针 `.local/reviews/jan01-relabel/r1-probe-task-area.log`；不变量扫描场景 `tests/visual/scenes/harness-relabel-jan01.spec.ts`；反向必红读数 `.local/missions/fix-relabel-jan01/05-reverse-red-mutation.log` 与 `r2-05-reverse-red.log`、`.local/reviews/jan02-transcript-marks/mutation-*.log`（已上屏状态标注七类逐类变异，mutation-check 退出码均为 1）。
- 防线：给长驻元素（构造一次、之后只改 `hidden` 或只改内容；含「已存在就不重建」的卡片与 CM 部件）写读屏名 / 提示 / 占位 / 按钮文字时，写点放进该模块的 `onRelabel` 重跑路径，不放构造期；先确认 relabel 已经调到的 render 函数会不会重写它（不会就单独重取，会就不要再加一次；隐藏态提前返回的 render 函数不算会重写）。对话记录里只有消息正文（用户与模型说的话）和数据读数不随语言改写；正文以外的界面词都随语言重取，不要再用「已发生事实的记录」当不重取的理由。判读屏名一律逐字等于当前语言列，不用两种语言都能过的正则。新增 harness 面板长驻件时，让它在 `harness-relabel-jan01.spec.ts` 的扫描布置里出场，并加一条正观测证明扫描真的覆盖到它。

## 四、真机与并行环境

**16. 标题栏内元素上的 `mousedown` preventDefault 会静默打断窗口拖拽（真机场景 39 判红，成因未定位）**
- 症状：标题栏（`.titlebar` 带 `data-tauri-drag-region="deep"`）内任何元素挂了 `mousedown` + `preventDefault()`（「别抢焦点」是很自然的写法）之后，**真机**场景 39 的「标识块上按下拖拽窗口成立」稳定判红——`window_bounds` Δ=(0,0)，窗口纹丝不动，**无任何报错**，而拖拽落点根本不经过那个元素。chromium 层与 CI 都看不见（视觉门禁照绿），最容易被当成本机环境问题放过。单次现场，但形态是「静默失效 + 判据只存在于本地真机门禁」⇒ 按收录门槛的「单次但代价高」收。
- 根因：**未定位**。坐实的差异因子只有那一条监听（M238 的六行二分表）；机制候选照录 finding、均未坐实：tauri 2.11.5 的 `src/window/scripts/drag.js` 只在 document 的 mousedown 上按 `isDragRegion(composedPath)` 判定，**不检查 `defaultPrevented`**，按源码推不出因果；可能与 WKWebView 在「页面上存在阻止默认行为的 mousedown 监听」时的窗口激活 / 事件投递路径有关。
- 证据：M238（2026-09-26）二分表——修复版全量（容器级 click + 容器级 mousedown）FAIL ×3、只回退 `src/tabs.ts` PASS ×1、回退 + 补容器级 click PASS ×2、再补回容器级 mousedown FAIL ×1；现场 `.local/acceptance/2026-09-26/39-titlebar-identity/`；原卷 `.tower/comms/findings/20260926-worker-fix-pack-improve-39-mousedown-preventdefault.md`。M238 的处置即此：容器级 mousedown 未采用（容器级 click 已满足需求），原监听留在按钮上，并在 `src/tabs.ts` 就地留注释。
- 防线：动过标题栏内元素的事件监听后，本地跑一次 `node scripts/acceptance/run.mjs 39`（这条判据只在真机层）；「阻止默认行为」不要挂在容器级元素上——需要它时挂在具体按钮上，并就地留一条指向本条的注释。

**28. 输入法（IME）相关设计从合成事件出发，到真机才发现事件顺序不同，返工多轮**
- 症状：表格 cell 矩形上的拼音输入，合成 / 视觉测试两引擎全绿，真机上却依次暴露：收拢后候选窗消失、光标卡在空 cell 边缘、撤销要按三次、Esc 后格子停在清空态、按截图快捷键（修饰键 keydown 229）误清空格子。每轮都在合成序列上「修好」，下一轮真机又出新现象。
- 根因：WKWebView 真实输入法的事件 / 回读顺序与合成序列不同（首拍回读标 `input.type` 而非 `.compose`、提交是「删 marked text 再 insertFromComposition」、修饰键也报 keyCode 229、Safari 取消时 compositionend.data 带 marked text），设计与测试都建立在推断的顺序上；真实顺序直到加了 editorWitness 事务序记录才第一次看到。
- 证据：change `propose-table-selection-shape-dec09`（2026-12-10～12-11）真机人工验收 4 轮、设计评审 3 轮、代码评审 4 轮；真实事务序记录 `.local/acceptance/2026-12-11-table-selection-native/266g-run2/traces/`；评审卷 `.local/reviews/impl-table-selection-shape-dec10/`。
- 防线：凡改输入法相关行为（组合、收拢、撤销分组、取消），设计前先用真机 + 真实输入法（至少系统拼音与 Alex 日常用的输入法）跑一次带事件 / 事务序记录的探针（editorWitness trace），把真实顺序写进 design 再设计；合成用例按记录到的真实顺序编排，并在 design 标明哪些顺序是记录到的、哪些是推断的。

**29. 浮层 / 菜单关闭后交还焦点，视口被拽回视口外的旧光标处（WebKit 独有，Chromium 看不见）**
- 症状：普通点击外链弹出链接菜单后，点「复制链接」、按 Esc、再点一次链接或点别处，content pane 视口跳到同文件另一段（旧光标所在处）；不稳定，只在点击前光标位于视口外一屏以上时出现。Chromium 场景全绿，WebKit（真机 WKWebView 与 Playwright webkit）稳定复现。
- 根因：两层叠加。① 交还焦点写成裸 `view.focus()`，绕过了仓内既有的 `editor.focusPreservingReadingPosition()`（M280 口径）；② 普通点击抬起时在编辑器仍持焦的情况下把选区恢复为按下前的旧光标，CM 把这个视口外的选区写进原生 DOM 选区，随后菜单接管焦点，陈旧的远处 DOM 选区留在原地——编辑器下次被任何路径（含菜单外的 mousedown）重新聚焦时，WebKit 为揭示它把视口拽回去。只修 ① 时「再点一次链接 / 点别处」两条路径仍红。
- 证据：Alex 2026-12-12 真机手感验收报告；change `align-link-activation-dec11` 实现分支 `impl-align-link-activation-dec11`（修复提交 `7f865001`，`src/link-follow.ts`）；复现场景 `tests/visual/scenes/link-menu-viewport-dec11.spec.ts`（修前 WebKit 4/4 红、`scrollTop 1396 → 0`，chromium 4/4 绿）；消融读数 `.local/missions/impl-align-link-activation-dec11/viewport-jump/06-ablation-final.log`。
- 防线：凡把焦点交还编辑器，一律走 `editor.focusPreservingReadingPosition()`，浮层内元素聚焦带 `preventScroll`，评审时 grep 改动面里的 `.focus()` 与 `scrollIntoView`；凡在焦点即将移交给浮层的路径上恢复 / 改写编辑器选区，先让编辑器失焦（或确保不留下视口外的 DOM 选区）。相关测试 MUST 把光标放在视口外一屏以上、覆盖全部关闭路径、并在 webkit 项目里跑——只跑 chromium 等于没测。

**30. 动作层没有自动断言、被当成可接受残留放行——真机成了第一次验证，而真机里「点通知」要人点**
- 症状：change `add-cron-run-landing-dec22` 的判定层（三档降级、参数校验、零字节事务形状）有单测，动作层（点击之后真的打开文件并落点、提示真的以可读文本出现）没有；评审把它标成「动作层未覆盖」，编排方以「真机场景会覆盖」放行。真机才发现：点结果通知后会话恢复了、文件没打开、也没有任何提示；终态提示的文案与按钮在窄面板折行，读屏读不到连续文本。反馈周期以天计（三天里十几次人工点击，多轮因专注模式 / 指令不清 / 等待超时作废）。
- 根因：把真机验收当成了动作层的第一次验证；而这条真机链路里「点系统通知」这一步在 macOS 27.3 上无法自动驱动，只能人点，于是缺陷的发现成本等于人的时间。
- 证据：2026-12-23 真机 `.local/acceptance/2026-12-23/1324-cron-landing-click-result/`（FAIL：等落地完成 60s 超时）与 `1325-cron-landing-prompt-action/`（FAIL：等终态提示 30s 超时，AX 读不到被折行拆开的文案与按钮文字）；评审记录里「4.7 只覆盖判定层」「`landAt` 的动作未覆盖」两条 P3。
- 防线：① 合并前必须有覆盖动作层的自动断言（浏览器里跑真实前端代码的场景，或可单测的纯逻辑）；评审遇到「动作层未覆盖」不得作为可接受残留放行。② 真机验收里凡是需要人点的步骤，先问有没有机器可点的路径：应用内控件一律机器点；系统通知用验收专用探针模拟（探针 MUST NOT 进正式构建），人工点击只留给 OS 级接线。③ 真机发现的缺陷，先把复现补成自动断言，再修。

## 五、多实例与调度（tower 侧）

**15. 同一 mission 被重复 spawn，两个 live loop 共写同一 worktree**
- 症状：M165–M168 四个 mission 在 spawn 时各被注册两次（两组 spawn 相隔约 94 秒，名字加 `-2` 后缀、**agent id 相同**）；M168 两个 loop 都活着，并行往同一 worktree 写同一批文件，分支上短暂出现两套互斥契约（⌃A cell 级 vs 行级）。通信层按 agent id 解析发送者名字，两个 loop 的消息都标成同一个 roster 名——重复工作对 tower 不可见；同名 roster 再注册还会把既有 reviewer 绑定挤到别的 target（agent-122 已完成的 M165 clean 评审因此无法落章）。
- 根因：未锁定。候选假说两个：① 另一会话/进程里的**孪生 tower 回路**——看得到同样的 inbox、复制 spawn（`-2` 后缀）、也自己评审与 merge；② 本机 CLI 会话的重启/窗口重放把同一批 tower 动作执行了两次（早先 `ps` 证据：本机只有一代 CLI 进程，倾向②但无法坐实）。**校正（批次收尾核对 activity.log 后）**：本条原稿称「M168 的 merge `44cd3a0` 非本 tower 会话执行」——不成立，本批四次 merge（`bda4fe4`/`44cd3a0`/`ef8f596`/`fe46310`）在 log 里全部记为 `tower merge`，即本会话执行；`01:04:43` 的 `merge.blocked` 是 M167 在 M166 合并后 tip-moved 的常规门禁拦截，不是外部发起的 merge 尝试。双写症状（同 agent id 双注册、同名 roster 挤绑）仍成立，根因照旧未锁定。
- 证据：`.tower/comms/log/activity.log`（`23:34:38` vs `23:36:12` 两组同 agent id 的 spawn）；findings `.tower/comms/findings/20260918-worker-interaction-fixes-2-improve-towerspawn-mission-agent-id-live-loop-worktree.md` 与 `20260918-worker-codeblock-lang-proposal-bug-agent-wt-167.md`；被拦评审 `.tower/comms/inbox/20260918-reviewer-interaction-fixes-b-tower-review-result-blocked-m165-tip-b9ce80c-clean-merge-roster-re.md`。
- 防线：spawn/resume 后约 2 分钟核 activity.log 尾部有无非本 tower 发起的 spawn/merge 行；发现 `-2` 同名注册立即收束到单一写者；resume 前确认旧实例已终态（`tower died` 行）。worker 侧：尽早 commit 让 tip 可评审；探针/临时目录带 mission 后缀（`/tmp/lumir-probe-<mission>`）；动工前 `ls -lT` 核对目标文件 mtime 是否晚于自己上次写入，发现被并发写入即停手上报，不靠覆盖取胜。

**25. scope 写 `dir/**` 不覆盖同级 `dir.rs` / `dir.ts` 单文件（picomatch 语义）**
- 症状：TowerPlan 给 mission 写 scope `src-tauri/src/harness/**`，而 mission 实际要改同级的 `src-tauri/src/harness.rs`——合并门禁按越界判红，只能由 tower 手工补 scope 放行；同形态第二次出现时靠 worker 开工前核对抗住。M584 / M586 两连踩。
- 根因：picomatch 里 `foo/**` 的 `**` 只匹配 `foo/` 之下的路径，前缀 `foo` 之后必须跟 `/`，因此不匹配同级的 `foo.rs`；写 scope 时按「目录语义」想当然，把目录通配与同名文件当成一个覆盖。
- 证据：finding `.tower/comms/findings/20261018-tower-improve-scope-dir-dir-rs-picomatch.md`（reviewer-m584 用仓内 picomatch@4.0.7 实证 `src-tauri/src/harness/**` 不匹配 `src-tauri/src/harness.rs`）；M584 mission Notes「r1 处置：scope 已补 src-tauri/src/harness.rs」；M586 的 scope 已显式并列 `src-tauri/src/harness/run.rs`、`src-tauri/src/harness.rs`（`.tower/comms/missions/M586-implement-subagents-run-layer-and-config.md`）。
- 防线：TowerPlan 写 scope 时，凡出现 `foo/**` 形态，MUST 在同一级 `ls` 确认有没有 `foo.rs` / `foo.ts`（及同名的其他单文件）并显式列入 scope；worker 开工前照自己的 scope 做一次反向核对——任务要动的同名单文件不在 scope 里，动工前上报补 scope，不要等合并门禁判越界。

**26. cargo 锁「先复核再创建」是 check-then-create 竞态，同秒双 claim**
- 症状：2026-10-10 05:19:15，worker-m419 与 worker-m421 在同一秒各自「复核锁不存在」后都广播了 `cargo-lock-claim`，两者都以为自己持有 `/tmp/lumir-cargo-build.lock`；tower 亲查锁元数据（cwd=wt-419、pid 40231）与进程，实际只有 wt-419 的 cargo 在跑。单次现场，但形态是互斥静默失效——两边都按「已持锁」继续干活，冲突要等资源真正撞上才暴露，按收录门槛的「单次但代价高」收。
- 根因：获取流程是「先 ps/ls 检查不存在 → 再创建」两步，两个进程可以同时通过检查再先后创建；创建动作本身不排他（`touch` / `mkdir -p` 对已存在路径照样成功），互斥判据放在检查里而不是创建里。
- 证据：同秒两条 claim——`.tower/comms/inbox/20261010-worker-m419-all-cargo-lock-claim-tmp-lumir-cargo-build-lock-by-worker-m419-m.md`（sent_at `05:19:15.498Z`）与 `.tower/comms/inbox/20261010-worker-m421-all-cargo-lock-claim-tmp-lumir-cargo-build-lock-by-worker-m421-m.md`（`05:19:15.334Z`）；finding `.tower/comms/findings/20261010-tower-improve-cargo-check-then-create-m419-m421-claim.md`；`docs/backlog.md` 同条指针。
- 防线：获取 cargo 锁直接用 `mkdir /tmp/lumir-cargo-build.lock`——退出码 0 = 持有，`mkdir: File exists` = 被占（等待或在 inbox 问持有者），不再先 `ps` / `ls` 复核；锁目录内可留 `owner` / `pid` 文件供诊断，但持有判据只认 `mkdir` 的退出码。残留锁（无 owner、进程已死）上报 tower 处理，不要自行删掉别人的锁。

## 维护

- 重复踩到表内某条：把新现场（commit / 证据路径）补进该条的「证据」，不要另起重复条目。命中已固化（已删除）条目的复发按批次收尾 checklist 的「复发对账」处理（`docs/process/openspec-workflow.md`）。
- 新坑：过门槛才收；能固化的部分**当场**落进 canonical 居所（门禁脚本、README、backlog、AGENTS.md），本表只留「开工前检查」这一层——固化完成即删除该条目（全文与居所映射走 git 历史），不等再犯。
- 编号永久不复用、不重排；引用写法（主题关键词锚）见文件头「编号是 legacy ID」段。
