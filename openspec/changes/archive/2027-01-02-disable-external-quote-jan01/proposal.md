# Proposal: vault 外只读文件选中文字时照样弹出摘录钮，但禁用并说明原因

- Change ID: `disable-external-quote-jan01`
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> 节点 1（提案评审）：**通过**——Alex 2027-01-01 对齐会话逐条确认本批裁决表后原话「开工，全部都可以安排了」。
> 本项裁决（裁决表 G）：「仍然不能引用，但照样弹出按钮，按钮变灰，并说明为什么不能（vault 外只读文件不能引用）」。
> 范围严格限于这一句；文案措辞与禁用态的可访问性实现属「低影响、易回滚的小取舍」，由 agent 起草。

## Why

Alex 反馈（2027-01-01）：在 vault 外只读文件里选中文字，不出现「摘录到对话」钮，让人以为是 bug。

现状查证：

- 挡住的位置是装配层，不是手势模块本身。`src/main.ts` 给 `createQuoteGesture` 的 `activePath` 依赖对 vault 外只读会话
  （`EditorSession.external === true`）返回 `undefined`；`src/quote-gesture.ts` 的 `currentSelectionRect` 把
  `activePath() === undefined` 当「无效选区」，于是钮不浮现。这条关闸随按路径快速打开的那次实现（提交 `d93f11f4`）落地，
  理由写在代码注释里：卡片按 vault 相对路径寻址，外部文档的绝对路径没有基准，点卡片会落到「已失锚」。
- living spec 没有写这条规则：`openspec/specs/harness/spec.md`「摘录引用卡片」只说选区后出现钮；
  `openspec/specs/quick-open/spec.md`「vault 外文本文件的只读打开」列了外部会话 SHALL NOT 做的事（写盘、dirty、监听、阅读位置等），
  其中没有摘录；该 change 的归档目录里也没有任何「摘录」字样。结论：不能摘录是实现期的正确决定，但**规格漏写**，
  对用户也没有任何反馈——与「编辑尝试给一次性提示」那条同类问题，只是没被照顾到。

## What Changes

1. `harness`「摘录引用卡片」补写 vault 外只读会话的口径（MODIFIED，整条替换）：仍然 MUST NOT 生成卡片；选区手势照常浮现钮，
   钮为禁用态——`aria-disabled="true"`、变灰、指针默认、悬停提示与读屏名说明原因；点击 / `Enter` / `Space` 不生成卡片、
   不打开面板、不改文档；切回 vault 内会话即恢复可用。
2. 禁用用 `aria-disabled` 而不是原生 `disabled`：原生 disabled 的按钮不接收指针事件（悬停提示出不来），也移出了键盘焦点序。
   仓内先例：`src/search.ts` 的替换钮同时写 `aria-disabled`，`src/link-suggest.ts` 的失效行、`src/vault-switcher.ts` 的失效行只用
   `aria-disabled`；变灰配方取 `.lumir-link-suggest-item[aria-disabled="true"]` 的 `--text-3` + `cursor: default`。
3. 两条新文案（`文案-Copy.md` + `src/copy-data.ts`，放在摘录卡片文案 D370–D374 之后）：悬停提示「vault 外的只读文件不能摘录到对话」/
   "Read-only files outside the vault can't be quoted to chat"；读屏名「摘录到对话（vault 外的只读文件不能摘录）」/
   "Quote to chat (read-only files outside the vault can't be quoted)"。用「摘录」而不是「引用」：本功能的既有文案一律叫摘录（D370–D372）。

## Non-goals

- 不让 vault 外文件可以摘录（不给卡片引入绝对路径寻址）。
- 不改钮的出现时机、落点、钳制与可见文字；不改 vault 内会话的任何行为。
- 不改 transcript 消息摘录钮（它的来源是对话消息，与 vault 外文件无关）。
- 不加一次性 toast：原因已在钮上常驻可见（悬停）与可读（读屏名）。

## Impact

- 影响的 specs：`harness`（MODIFIED「摘录引用卡片」）。
- 影响的代码：`src/quote-gesture.ts`（新依赖 `activeExternal`、禁用态与点击守卫）、`src/main.ts`（装配 `activeExternal`）、
  `src/style.css`（禁用态样式）、`src/copy-data.ts` + `文案-Copy.md`（D1615 / D1616）。
- 测试与验收：`tests/unit/quote-gesture-axpress.test.ts`（禁用态三条）、新视觉场景 `tests/visual/scenes/quote-disabled-external-jan01.spec.ts`
  （含两张新元素基线）、新真机场景 `scripts/acceptance/scenarios/1380-quote-disabled-external.md`。
- 视觉：新增的是一个新状态（此前 vault 外不出现钮），没有既有基线被改动；两张新元素基线在更新前给 Alex 看截图。
- 关联约束：仓库信息卫生（fixture 全为合成路径与正文）。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 功能侧合并提交 `2b4f253f`（分支 `feat/quote-disabled-external-jan01` @ `e099d0d8`）；套件侧（场景 1380 写法修复）合并提交 `625346ce`（分支 `fix/acceptance-1380-jan01` @ `26e5fd7e`） |
| released | 否 | 本批不打包 |
| machine PASS | 是（含一项环境类放行） | 作者分支 `e099d0d8` 上整档：`GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，`exit=1`，唯一红项是 100k 列表用例超时，同 tip 单跑 `1 passed (29.5s)`，归类环境 INVALID（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/quote-disabled/gate-visual-r2.log`，日志头 `HEAD e099d0d8…`、0 个未提交改动；归因 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/quote-disabled/lists-100k-env.md`）。合并树整档 `scripts/gate.sh visual`：集成树 `94af53f3`（含本 change 合入）上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`）；最终合并树 `5ac21f72` 上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1，唯一红项是 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」30.0s 超时（不属本 change 改动面），负载降到 1 分钟 < 4 后单跑 3 次全过，编排方按**环境 INVALID（负载敏感）**放行（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`、`visual-r3.log`、`100k-reruns.log`）。该用例已按 Alex 2027-01-01 22:35「挪到性能档」另行处理。套件侧 `26e5fd7e` 只改验收套件，其运行层单测读数见评审 r2 第二节 |
| native PASS | 是 | 场景 1380 在打包测试版 `com.lumir.app.acceptance` 上 PASS：测试版按 master `d5b0f293` 构建（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段，指纹 `9e2e45fb…`），`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-02-jan01/1380-quote-disabled-external/status.txt` = PASS（2027-01-02 本地 08:31）；此前 `e0632c5c` 分支上也 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/1380-quote-disabled-external/status.txt`）。首跑（run.log `00:18` UTC = 本地 08:18）FAIL、复跑（`00:30` UTC = 本地 08:30）PASS，归类**环境 INVALID：前台被占**。依据（编排方会话里读到的首跑 steps.md 原文，首跑现场文件已被复跑覆盖）：1360 首跑 steps.md 第 5 行「前台焦点：未取得（当前前台 pid=71312（Screen Sharing））——AXRaise 已投递但前台未改变……System Events set frontmost 已投递但前台未改变」，之后四条 FAIL 都在键入链路上（候选没出、composer 值没变、找不到目标节点），第 83 行套件自标「前台焦点未取得（或被中途抢走）」；1380 首跑开头取得了前台（System Events），但第 11 行「输入外部文件的绝对路径」typeInNode 三次注入 0 次落地、目标内容前后逐字节一致，第 13 行套件同样自标「前台焦点未取得（或被中途抢走）」。旁证：同一时段编排方会话读到前台是 Screen Sharing（pid 71312，01-01 12:34 起常驻），宿主也报告有人或程序操作了窗口；08:21 前台是 PodComma，HID 空闲 90–134s。处置：编排方停手问 Alex 是否用机，Alex 08:30 回「好，你现在跑吧」；同一构建（测试版按 `d5b0f293` 构建，指纹未变）08:30 复跑，两项都 PASS，前台都取得。不计产品 FAIL。已知边界：真机上点击是否送达只能靠驱动日志自报（灰钮被点后不产生任何变化），「点击不产卡」的行为判定由 chromium 视觉场景 `tests/visual/scenes/quote-disabled-external-jan01.spec.ts` 兜底 |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 对齐会话裁决表 G 项，原话「开工，全部都可以安排了」（文首评审记录；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`）。截图 Alex 10:47「灰按钮可以」，两张新元素基线获准（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-quote-disabled/README.md`「Alex 裁决」段）。未扩范围。
2. 独立评审：
   - 功能侧：r1（tip `cd113527`）nits / merge（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-quote-disabled/review-r1.md`）；r2 增量复审覆盖功能侧 `cd113527..e099d0d8` 与套件侧 `e0632c5c..26e5fd7e`，verdict **clean**、可以归档，**评审 tip 功能侧 `e099d0d8` / 套件侧 `26e5fd7e`**，与合并的两个分支 tip 相同（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-quote-disabled/review-r2.md`）。r2 另核对：被测文件从 `e099d0d8` 到 `d5b0f293` 零差异或只有别的批次改动。
   - 套件侧 `96fad9b1..e0632c5c`：verdict nits、可合（P1 0 / P2 0 / P3 2；P3-1 运行层单测已由 `26e5fd7e` 补上并在 r2 复核）（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-relabel/review-1380-r2.md`）。
3. tasks：全部勾选。
4. 门禁与真机：见上表。反向必红读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/quote-disabled/MUTATIONS.md`（含 r1 返修节）；评审 r2 独立复跑守卫专测的变异读数。远端 CI（2027-01-02 用 `gh run list --branch master` 现读）：`d5b0f293` 的 docs-check / visual / perf 均 `completed success`（[docs-check](https://github.com/boxcounter/lumir/actions/runs/53221732408)、[visual](https://github.com/boxcounter/lumir/actions/runs/53221732388)、[perf](https://github.com/boxcounter/lumir/actions/runs/53221732498)）；`0db3d881..d5b0f293` 未改 rust.yml 的触发路径，rust 不适用，最近一次 rust 为 `0db3d881` `success`。
5. 规格对账：归档前（分支 `chore/archive-quote-jan02`，从 master `d5b0f293` 切出）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。harness「摘录引用卡片」只有本 change 改，无有序链依赖。

**归档后**

- 包装器：`Totals: + 0, ~ 1, - 0, → 0`；`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 补记远端 CI 的旧失败（新的绿色提交不抹掉旧失败）：套件侧 `26e5fd7e` 新增的 `pixel.origin` 运行层单测依赖 macOS 自带的 `/usr/bin/sips`，随 `625346ce` / `e37d27bd` 推到 master 后，远端 docs-check 在 `e37d27bd` 上 `failure`（[run 53156225875](https://github.com/boxcounter/lumir/actions/runs/53156225875)，失败用例即「editor 运行层：同一组偏移带原点…」），属代码失败（测试对运行平台的假设），由 `c896a0b4`（该用例非 macOS 上跳过，评审 clean：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-relabel/review-ci-sips.md`）修复，合并提交 `76b59cee` 上 docs-check `success`。
- 归档提交 `8539e452`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-02-disable-external-quote-jan01：1 条 MODIFIED，对比 7 段；人工恢复 0 段，声明认领 0 段）`（2027-01-02）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。
