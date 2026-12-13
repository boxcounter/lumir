# Tasks: show-quote-leading-whitespace-dec13

证据目录（git 外）：`.local/missions/show-quote-leading-whitespace-dec13/`。起草期探针在 `.local/probes/quote-ws-dec13/`。

## 0. 前置

- [x] 0.1 节点 1 通过后，把 Alex 的裁决原话写进 `proposal.md`「节点 1」（2026-12-13「看懂了。同意。」，design §7 取舍一并认可）。
- [x] 0.2 `retire-bare-marker-editing-state` 已合入并归档（master `85353fe6`）；本分支 `git merge origin/master` 得合并提交 `5019d571`。冲突三处：`docs/backlog.md`（master 已删 retire 条目，本 change 条目保留并改写状态）、`tests/visual/playwright.config.ts`（webkit-realua 的 testMatch 取两边并集、两段注释都留）、`scripts/acceptance/COVERAGE.md`（`coverage.mjs --write` 重生成）。两条 MODIFIED 与归档后的 living 逐行对照，只差本 change 的改动行（「Markdown 渲染保真」第 8 / 10 / 57 / 72 行，「列表项段落行…」第 10 / 55 行）。读数：`openspec-archive-check: PASS（扫过 2 份 delta，4 条 MODIFIED，对比 92 段，无静默丢段；…）` exit 0；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)` exit 0；`docs-check: PASS` exit 0；`scripts/gate.sh quick` `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/gate-quick-merge.log`）。

## 1. 探针先行（输入法）

- [x] 1.1 真机 + 系统拼音，在实现首版上带 `editorWitness` 事务序记录：形态 7（`> - a` / `>   b` 正文起点）、形态 9（`- a` / `  > q` 缩进第 1 列）、形态 5（`> a` / `  q` 正文起点）各做「首字 → 删空 → 提交 → 一次撤销」。把记录到的顺序写进 design §2.7，标明哪些是记录到的、哪些是推断（REVIEW.md「输入法（IME）相关设计从合成事件出发」条）。
  - 实际步骤（与原文的差异）：每组 4 个人工窗口——键入 shi 不提交 → 逐个退格删到候选窗消失 → 再键入 shi 按空格提交 → ⌘Z 撤销一次；原文的「起点再退格」是显式编辑命令、不是组合路径，改由单测 Q4 钉住，没有放进人工窗口。
  - 骨架自测：999w（键盘代替人工，窗口 3 秒）`status.txt` = PASS（102.7s），三组光标落点 = 文档位置 5 / 25 / 38（与 fixture 逐一对上）。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/evidence-999w-quote-ws-ime-synth-tmp-20261213-222859/`。
  - **人工结果**（2026-12-13 22:33–22:38，Alex 操作系统拼音，lead 起跑；临时场景 999v 用后已删、未入库）：`status.txt` = PASS（260.6s），run-manual.sh 退出码 0。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/evidence-999v-quote-ws-ime-manual-tmp-20261213-223336/`（`witness/qws-c{1,2,3}-{start,composing,emptied,commit,undo}.jsonl`）。按 witness 的 `doc` 与事务序逐组终判，三组都满足：
    - 删空不吞：三组 `emptied` 的 `doc` 与原文逐字节相同。删空的事务全是 `input.type.compose` 逐字回删（c1 `[7,8] [6,7] [5,6]`，c2 `[27,28] [26,27] [25,26]`，c3 `[40,41] [39,40] [38,39]`），没有一笔落到组合起点之前；组合前缀守卫没有出手（WebKit 这次没有连带删组合起点前的空白）。
    - 提交位置：三组 `commit` 都只在组合起点插入「是」（c1 位置 5 = 项缩进第 1 列，c2 位置 25 = 引用里列表续行正文起点，c3 位置 38 = lazy 行正文起点），其余字节不变。
    - 一次撤销：三组 `undo` 的 `doc` 与原文逐字节相同（一笔 `undo`，撤销栈深度 +1 → 回落）。
    - 记录到的真实事务序（三组同形）：组合期每个字母一次 `compositionupdate` + `beforeinput` / `input` `insertCompositionText`，事务 `input.type.compose.start` / `input.type.compose` 逐字符增文；退格删空是逐字回删的 `insertCompositionText`，最后一个字母走 `beforeinput` `deleteCompositionText` → `compositionend`；提交是 `deleteCompositionText`（删整段候选）→ `insertFromComposition`「是」。与 12-12 的 P2 记录（design §3 第 6 条）同形。

## 2. 合同

- [x] 2.1 `docs/specs/lists.md`：文件头状态行、适用范围「容器」、S2 的 `prefix` 句、L5 第一段、已知边界 1（改为指针，条目号保留作引用锚——S3 F1 等处引用「已知边界 8」，没有重新编号，与 design §6 原稿不同）、已知边界 2 注明引用里的同类块同属（提交 `504a79fa`）。
- [x] 2.2 `docs/specs/editor-caret.md` C6 与输入分布表；`docs/specs/replace-widget-contracts.md` 新增 `list-quote-prefix` 行、`list-continuation-indent` 降为 #2、`quote-indent` 改述（同一提交；登记表单测 `replace-widget-registry.test.ts` 同步，提交 `e5d095ac`）。
- [x] 2.3 `rg` 清扫旧表述：`src/preview/lists.ts` 四处注释、`tests/unit/{reveal-only-guard,list-lazy-continuation,list-marker-separator-dec05}.test.ts`、`tests/visual/scenes/reveal-only-guard.spec.ts`。复扫 `rg "容器内的列表续行|容器前缀与缩进|缩进随光标显露"` 只剩 living spec（归档时由本 delta 替换）与本 change 的制品。

## 3. 实现

- [x] 3.1 `src/preview/containers.ts`：`containerLineSegments`（逐段切分 + 引用带落点 + lazy 层）与 facet `containerBlockLine`。列表项吃多少列由调用方传 `bodyColumn`（`lists.ts` 的 `itemBandColumn`），containers.ts 不反向依赖 lists.ts（与 design 原稿「k 在 containers.ts 里算」不同，理由见 design §3 第 1 条）。
- [x] 3.2 `src/preview/lists.ts`：引用里的项内段落行返回 `prefix` + `indent` + `indentColumns`，`hidden` 为 null；`listHiddenRangeAt` 认 `prefix`；`itemBodyColumn` 修同行多 marker（design §3 第 1 条的实现期发现）；列带装饰 `containerBandDecorations`；量具加 callout 档；`--lp-ctx<k>` / `--lp-ws-indent` 量化、后半间隙向上取整（design §3 第 6 条）。
- [x] 3.3 `src/preview/livePreview.ts`：`hideQuoteIndent` 只留给容器里代码块首行与 GFM 表格行（与原稿「删掉」不同：两类块级行仍归合同 (j)，删掉会改动块级口径，超出本 change）；提供 `containerBlockLine`（读 `mathBlockDecorations`）。列表项里的引用行没有改成背景层竖线：行盒几何（margin / border / 内距）原样保留，改用负首行缩进把首屏行拉回容器左缘，竖线因此逐值不动（比原稿少动一层绘制，风险面 1 更小）。
- [x] 3.4 `src/preview/theme.ts`：`cm-lp-quote-pull` 两条规则、`--lp-callout-font-size`（callout 行字号改读它，值不变）。
- [x] 3.5 不改 `src/enter-indent.ts`、`src/keys.ts`、`src/editor.ts` 命令层、`src/composition-prefix-guard.ts`（`git diff 361de5ad -- <这四个文件>` 为空）。另改了 `vite.config.ts` 的验收中间件：只在验收实例里把 `layoutProbe` 的 `container` 参数转发给探针（不进生产构建）。

## 4. 测试与反向必红

- [x] 4.1 新单测 `tests/unit/quote-leading-whitespace-dec13.test.ts`（5 条：Q1–Q3 分布级 + 两条 k 口径 + Q4 命令表 + 模型反例自检）；分布自检阈值（被测形态 ≥ 150、带列表项缩进 ≥ 30、引用里的项内段落行 ≥ 20）在断言里。全量单测 `tests 2833 / pass 2833 / fail 0`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/unit-r2.log`）。
- [x] 4.2 改 `list-lazy-continuation.test.ts`（HIDDEN_CASES 删引用内续行一格；原子步只在 `> ` 内）、`list-leading-whitespace-dec12.test.ts`（引用内同形行改断言 `prefix` / `indent` / `indentColumns`）、`replace-widget-registry.test.ts`、`reveal-only-guard.test.ts`（删掉放行「容器前缀 + 缩进终点」的分支，断言更严）。
- [x] 4.3 新属性测试 `tests/visual/scenes/quote-leading-whitespace-dec13.spec.ts`（W1–W5 × 1280 / 640、W4 光标进出），已加入 webkit-realua：两引擎 `6 passed`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/visual-new-r2.log`）。
- [x] 4.4 `composition-prefix-guard.spec.ts` 补 3 格（引用里的列表续行、列表项里的引用行、引用 lazy 行），oracle 改为两侧剥 `>` 段再比：`23 passed / 1 skipped`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/visual-guard-r2.log`）。
- [x] 4.5 回归：quote-list-geometry + list-leading-whitespace-dec12 两引擎 `63 passed / 1 skipped`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/visual-subset-r2.log`）；reveal-only-guard / list-semantics-dec05 / markdown-editing-stability / editing-oracle / callout / render-quote-list 通过（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/visual-subset-r3.log`）；首轮 `visual-subset-r1.log` 的 17 条红全部归因并处理（编码旧口径的断言改写、WebKit 取整、同行多 marker 的 k）。「列表项内引用的缩进随光标显露」用例改为「始终可见，只显露 `>`」。
- [x] 4.6 反向必红（`scripts/visual/mutation-check.sh`，读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/mutations/`，恢复后主包哈希回到 `main-C8WCByGa.js`，未恢复文件 0）：
  - m1 恢复 `hideQuoteIndent` 全量隐藏 → 新属性测试 W1–W5 `2 failed`；
  - m2 引用内续行退回旧隐藏区间 → 单测 Q1–Q3 红 + W1–W5 `2 failed`（首次变异写法让 tsc 失败、构建中止，读数作废后用 `m2-old-hidden-r2` 重做）；
  - m3 k 不减容器前缀列 → 单测 Q2 红 + W1–W5 `2 failed`；
  - m4 去掉 `cm-lp-quote-pull` → W1–W5 `2 failed`；
  - m5 负首行缩进置 0 → W1–W5 `2 failed`；
  - m6 这些行仍给 `hidden`（内容起点闸门）→ 单测 Q1–Q3 红；
  - m7 后半间隙不取整 → quote-list-geometry G1–G4（webkit-realua）`1 failed`；
  - m8 `--lp-ctx` 不量化 → 同上 `1 failed`（首次 perl 写法未生效、脚本中止，`m8-ctx-unquantized-r2` 重做）。
  - 没做：O1（竖线跟随本行空白）的变异。实现里没有可单点回退成 O1 的分支，W3 的竖线判据在 m4 / m5 下已判红。

## 5. 真机

- [x] 5.1 新场景 `120q-quote-leading-whitespace-dec13` + fixture `quote-leading-whitespace.md`；`layoutProbe` 新增只读的 `container` 读数（`scripts/acceptance/driver/layout-probe-driver.mjs`、`lib/layout-probe.mjs` 校验 + 单测）。首跑 FAIL 是测试 oracle 缺陷（vite 中间件没转发 `container`、正则多写 `/m`），修后 PASS 16.8s：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/acceptance/120q-quote-leading-whitespace-dec13/status.txt`。反向：把 m1 + m2 + m4 一起装回去跑同一场景 FAIL（17 条判红，`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/acceptance-120q-reverse-red-evidence/`），恢复后复跑 PASS。
- [x] 5.2 回扫 9 个既有场景全 PASS：120、120w、06、36、43、894、261、271、272（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/acceptance/<id>/status.txt`）。引用相关的 `editor: has/not` 断言没有落在本 change 改动的行形态上，没有需要改准的期望。

## 6. 验证

- [x] 6.1 `validate --all --strict` 与 docs-check 通过（随 6.2 的 quick 一起跑：`GATE PASS docs-check`、`GATE PASS openspec-validate`）。
- [x] 6.2 门禁：`scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/gate-quick-r1.log`；合并后与返修后各复跑一次，见 0.2 / 7.6）。整档 visual 按 Alex 2026-12-13 的口径只在最终 tip `ac99edbe` 上跑一次（排队持锁 23:35–00:31）：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0，visual-regression 3114 passed / 18 skipped（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/gate-visual-final.log`）。
- [x] 6.3 含引用的 PNG 基线零容差比对（callout / render-quote-list / markdown-combo / block-boundary-geometry）：5 张过期（block-boundary 四张 + markdown-combo lightbox），在 base `361de5ad` 上同一命令得到逐张相同的 5 张（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/stale-check-r1.log` vs `stale-check-base.log`），属既有漂移，与本 change 无关；callout / render-quote-list 零差异；未 `--update`。
- [x] 6.4 新增 / 修改断言的反向必红见 4.6 与 5.1。
- [x] 6.5 节点 2 记录按 `proposal.md` 五态表填写（归档前部分；归档后部分随归档补）。
- [x] 6.6 `docs/backlog.md` 归档跟踪队列落一条本 change 的条目。

## 7. 评审 r1 返修（needs-changes，绑 `a17ee863`；报告 `/Users/boxcounter/Code/Boxcounter/lumir/.wt/propose-quote-leading-ws-dec13/.local/reviews/show-quote-leading-whitespace-dec13-r1.md`）

- [x] 7.1 P2-1：非段落块行的判据抽成 `containers.ts` 的 `isContainerBlockLine`，`livePreview.ts` 保留隐藏与 `lists.ts` 跳过列带读同一份，补上 HTML 块（提交 `b0b6f438`）。同一探针对比 base（master `85353fe6`）与修复后：HTML 块、围栏 / 缩进代码块、mermaid、表格、块级公式、标题、分隔线逐值相同（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/quote-ws-dec13/block-{base,tip2}.json`）。复核时另发现 ATX 标题进列带后正文偏开 0.94px（标题字号的空白自然宽与正文不同），标题与分隔线一并归入非段落块（代裁：与 lists.md 已知边界 2「列表项里的非段落块」同口径）；frontmatter 不会出现在容器里，不适用。delta 的「不在本 requirement 内」同步补上标题与分隔线，并写明判据只有一份。
- [x] 7.2 新用例「列表项里引用中的非段落块行保持修订前口径」：HTML 块首行与正文行、ATX 标题、setext 标题的项缩进不可见、不进列带、正文在引用内容左缘。两引擎通过。反向必红：mB1 去掉 HTMLBlock 判红；mB2 把渲染层判据退回首版（只认代码块首行），即复现 P2-1，判红。读数在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/mutations/mB{1,2}-*.log`，恢复后主包哈希回到 `main-BTvNcE1u.js`。
- [x] 7.3 P3-1（lead 代裁：补断言，delta 的 0.1px 不放宽）：新用例「(d) 回归：标准写法的正文首字符与修订前逐值相同（≤ 0.1px）」，取引用里 c = k 的项内段落行、缩进恰为 k 的列表项里的引用行、无多余空白的 lazy 行。修订前落点由元素 / 节点矩形给出（marker 盒右缘、行盒 + 竖线 + 内距、同段 `>` 行正文 x），两引擎都是分数精度；读数函数在文本节点从标识起时改取节点矩形。反向必红：mD 给引用带间隙加 0.2px，(d) 判红（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/mutations/mD-drift-02.log`）。
- [x] 7.4 P3-2：design §2.6 登记「光标进入块级公式行时项缩进显露、正文 x 不变」，属驻留显露，接受。
- [x] 7.5 P3-3：返修落在合并提交 `5019d571` 之后，以新 tip 送 r1-delta。
- [x] 7.6 返修后读数：受影响的 10 份 spec（quote-leading-whitespace-dec13、quote-list-geometry、list-leading-whitespace-dec12、reveal-only-guard、composition-prefix-guard、callout、render-quote-list、markdown-editing-stability、list-semantics-dec05、m119-callout-source）两引擎 `273 passed / 2 skipped`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/visual-r1fix.log`）；`scripts/gate.sh quick` `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/show-quote-leading-whitespace-dec13/gate-quick-r1fix.log`）；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；docs-check PASS。
