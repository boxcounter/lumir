# Proposal: 同一 pane 的多条提示条纵向堆叠，不再互相遮盖

- Change ID: `propose-toast-stack-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

Alex 发现 content pane 右下角同时有多个提示条（代码里叫 toast，黑底白字的小条）时，它们互相盖住，看不全。

根因（代码与浏览器复现，完整对比见备忘 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/memo-03-toast-stack.md`）：

- 所有提示条共用同一条 CSS 规则：`position: absolute; bottom: var(--sp-7); right: var(--sp-8); z-index: 10`（`src/style.css:1185-1208`）。坐标完全相同，后创建的画在先创建的上面。
- 创建函数 `showToast`（`src/main.ts:2007-2114`）把新元素直接追加到发起 pane 的挂载元素上（`:2111`），没有容器、没有排队、没有数量上限。
- 实测（Playwright chromium、合成 vault）：同时出现「检测到外部修改」「保存冲突」「文件已被外部删除」三条常驻提示时，三条的底部距离都是 39 像素、右侧距离都是 16 像素；第 1 条被遮 100%，第 2 条被遮 34%，两个按钮的下半部被盖住；第 1 条第一个按钮的中心点实际命中第 3 条（原始数据：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/toast/overlap-measure-light.json`、`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/toast/first-toast-button-hit-test.txt`，截图 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/toast/overlap-3-sticky-light.png`）。
- 被盖住的常驻提示是需要用户做决定的守卫类提示（`src/save-controller.ts:728`、`961`、`1086`，`src/tabs.ts:675`），用户不知道下面还压着一条。
- 一次操作也会产生多条：从 vault 引用多张图片到对话时，每张失败的图各弹一条（`src/quote-image.ts:143`、`164`），对话里缩略图读取失败也是每张一条（`src/harness-panel.ts:5403`）。
- 现有去重只覆盖「文案完全相同的常驻提示」（`src/main.ts:2016-2028`）；瞬态提示没有去重、没有上限。
- 提示条没有读屏语义（没有 role 或 aria-live），这一条已在待办队列里（`docs/backlog.md:42`）。
- eink 下提示条是纯黑底白字、没有阴影，重叠时融成一整块黑，文字叠在一起（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/toast/overlap-3-sticky-eink-corner.png`）。

## 裁决依据

Alex 2026-12-11 对备忘 03 的裁决，以及随后两条澄清（均经编排方转述，下列为转述原文，不是 Alex 的逐字话语）：

> 提示条：采纳方案 1（每 pane 纵向堆叠，新的在最下贴角落）+ 同文本合并计数「×N」并重置计时；会自动消失的提示同时最多 3 条，第 4 条出现时最老的瞬态提示提前收起；常驻型不设上限、不被收起；顺手加读屏语义 role=status（并同批删除 docs/backlog.md 对应条目）。错误语气与错误是否常驻不在本变更，归 eink 错误提示那个 change。

> 更正：Alex 最终裁决错误提示条停留 8 秒后自动消失，不常驻。error 属带计时的瞬态。瞬态上限 3 条时，错误会不会被普通提示提前挤掉，请与 audit-eink-errors 对齐后在 proposal 接口节写明（建议：收起最老的瞬态时优先收起非错误提示）。

## What Changes

1. **同一 pane 的提示条纵向堆叠**（`ui-design-system` ADDED「提示条的纵向堆叠、同文本合并与瞬态数量上限」）：每个 pane 右下角一个堆叠容器，新的在最下贴着单条时的原位置，旧的向上排，间距 8 像素。任意两条在场的提示条矩形不相交。只有一条时，位置与尺寸与现在逐像素相同。
2. **同文本合并计数**（同一条 requirement）：文案和语气都相同、没有动作按钮的提示条再次出现时，不新建，在既有那条上显示「×N」，瞬态的同时把自动消失计时重置为一个完整周期。带动作按钮的提示条不合并。
3. **瞬态提示同时最多 3 条**（同一条 requirement）：第 4 条瞬态出现时提前收起一条既有的。收起次序是先收起 neutral / success 语气里剩余可见时间最短的一条，现有瞬态里没有 neutral / success 时才收起其它语气里剩余时间最短的一条。这样错误类提示不会被普通提示挤掉。
4. **常驻型不设上限、不被收起**（同一条 requirement）：没有自动消失计时的提示条（保存冲突、外部修改、备份恢复、关标签确认等）不计入上限、不被提前收起。
5. **读屏语义**（`ui-design-system` ADDED「提示条的读屏语义」）：堆叠容器在 pane 装配时就存在，`role="status"`、`aria-atomic="false"`。依据：W3C ARIA22 技术页的检验步骤要求容器先带 role、消息随后出现（[Technique ARIA22](https://www.w3.org/WAI/WCAG21/Techniques/aria/ARIA22)）。同批删除 `docs/backlog.md` 里「`.lumir-toast` 缺读屏语义」那一条。
6. **同步 `docs/specs/overlay-visibility.md`**：在浮层可见性合同里补一条「同一 pane 内多条提示条互不遮盖」（作为新增的 O8，现有 O1 到 O7 不动；O7 已被「内容更新不得移动持焦输入框」占用）。

## 与 eink 错误提示 change 的衔接（接口）

另一个 change `add-eink-error-markers-dec11`（分支 `propose-eink-error-visibility-dec11`，负责人 audit-eink-errors）新增 error 语气，并要求 eink 下错误提示条可辨认。两个 change 的口径经双方对齐如下，任一先合并都成立（本 change 的 spec 全部是 ADDED，不依赖 error 语气已经存在）：

| 接口点 | 口径 |
|---|---|
| 先后 | 约定本 change 先落，对方依赖本 change；反过来先合并也成立 |
| error 的类别 | error 是带计时（8 秒）、无动作按钮的瞬态提示，不是常驻型 |
| 计入上限 | error 计入「瞬态最多 3 条」（总高度必须有界），但最后才被收起：只有现有瞬态全是 error 时才收起其中剩余时间最短的 error |
| 对方的另一种口径 | audit-eink-errors 曾建议 error 不计入上限、不被收起。本提案没有采纳，原因是那样 8 秒内可以同时出现任意多条互不相同的错误，高度无界。已列入下方「请确认」第 3 条 |
| 合并 | 合并键 = 文案 + 语气，且同为常驻型或同为瞬态才合并；error 重复出现合并为「×N」并把计时重置为 8 秒 |
| 自动消失时长 | 本 change 把「语气与有无动作按钮 → 自动消失时长」收敛成实现里的一处映射；对方加一项「error → 8 秒」，不需要另改计时逻辑 |
| 提前关闭 | 本 change 保证所有移除提示条的路径（自动消失、上限收起、关闭钮、点击）共用同一个移除函数，并在其中取消该条计时；对方的关闭钮调用它即可 |
| 读屏 role | 容器 `role="status"`、`aria-atomic="false"`，且容器不阻止子提示条自带更高档 role。error 的 `role="alert"` 由对方在 `showToast` 创建提示条元素处按 tone 直接设置（本 change 不建「语气 → 播报档」映射函数） |
| 样式分工 | 本 change 不碰语气样式（左条、字形、字重）；对方不碰堆叠布局、上限、合并算法与容器。计数文字是提示条内部的 span，继承对方加在提示条上的语气样式 |
| 旧去重 | 见下一节 |

**既有 sticky 去重被取代的方式**（`src/main.ts:2016-2028`，同文案命中就返回旧元素并调新调用的 `onDismiss`）：按有无动作按钮分流。（a）常驻且带动作按钮的提示（保存冲突、外部修改、关标签确认等）：去重原样保留，不显示计数，因为新调用的回调被丢弃，计数会误导；（b）无动作按钮的提示：由合并规则取代，命中时返回既有元素、计数加 1，并继续调用新调用的 `onDismiss`（与现状相同，关标签批量流程依赖「没答复」语义）。

## Non-goals

- 不新增 error 语气，不改任何语气的样式、文案与自动消失时长（归 `add-eink-error-markers-dec11`）。
- 不做「还有 N 条」折叠条（备忘 03 方案 2）：三条规模下它只省 6 像素，而被折叠的瞬态提示会在用户展开之前消失。
- 不做队列逐条显示：常驻提示会把后面的所有提示（含刚发生的错误）挡到用户处置之后才出现。
- 不改提示条的触发点与文案，不改常驻型提示的出现与关闭流程，不改保存守卫、关标签确认、vault 注册确认的行为。
- 不新增像素基线：新场景只做几何与结构断言，截图作为证据放 `.local/`；既有的单条提示条基线不更新。
- 不处理 eink 下提示条按钮边框与底色同为黑色、按钮没有轮廓的问题（归 eink 错误提示 change 或另案；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/toast/eink-toast-computed.json`）。
- 不为常驻型提示加高度保护阀（容器最大高度加滚动等）。见「请确认」第 4 条。

## Impact

- 影响的 specs：`ui-design-system`（两条 ADDED，无 MODIFIED，无丢段风险）。
- 影响的代码：
  - `src/main.ts`：`showToast`（:2007-2114）改为追加到所属 pane 的堆叠容器；新增合并、上限收起与统一移除函数；pane 装配处（`:437-487` 一带）创建堆叠容器；`harnessPaneMount` 与 `toastOwnerMount`（:1971-1981）的归属解析不变。
  - 新增零 DOM 的纯逻辑模块（暂拟 `src/toast-stack.ts`）：自动消失时长映射、合并键、收起次序判定，供单元测试直接驱动。
  - `src/style.css`：`.lumir-toast, .toast-surface` 的绝对定位、偏移、最大宽度（:1185-1208）挪到容器，提示条变为容器内的普通子项；容器不拦截鼠标事件。
  - 后端、文案表、投递协议不改；`docs/specs/overlay-visibility.md` 补 O8；`docs/backlog.md` 删一条。
- 需更新的测试与验收：
  - 单元：`tests/unit/overlay-width-registry.test.ts` 靠「绝对 / 固定定位 + 阴影配方」盘点浮层壳，提示条改为非绝对定位后盘点集合与登记表条目要同步调整（:133、:338-352）。新增纯逻辑模块的单测。
  - 视觉场景：约 40 个场景文件引用 `.lumir-toast` 选择器，大多按文案找元素、不受布局影响；要回扫依赖「同文案提示重复出现 = 多条」的断言（`toHaveCount(N)`）。新增一个堆叠场景（几何不相交、单条几何不变、合并、上限、分栏、eink）。
  - 视觉像素基线：既有基线零更新是验收标准。目前确认含提示条的基线是 `tests/visual/baselines/tab-close-confirm-toast-chromium-darwin.png`。若有基线被动，视为单条几何不等价，修实现，不更新基线。基线 `--update` 是人肉裁决点，需要时先把新旧截图放到 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/` 下停下，等 Alex 过目。
  - 真机验收：新增一个场景（真机 WKWebView 下制造两条常驻提示，断言互不遮盖）。`scripts/acceptance/scenarios/230b-lazy-and-external-readonly.md` 引用了提示条，要回扫。
- 关联约束：性能合同（ADR 0002 第 6 条）不受影响（低频 DOM 操作）；不改写源文件（ADR 0003 第 3 条）。

## 节点 1：提案评审（2026-12-11 已通过，与图片卡片文字行 change 合并成一个评审包送裁）

状态：Alex 2026-12-11 批准（原话：「批准。」；对下列解释或补充，lead 转述时列明并表示同意，Alex 随评审包一并批准）。裁决内容已在上文，本提案对裁决做了下列**解释或补充**，请一并确认：

1. **带动作按钮的自动消失提示不计入上限、也不被提前收起。**这是对裁决字面的补充：「会自动消失的提示最多 3 条、最老的提前收起」按字面会让带「撤销」的提示在 8 秒内被第 4 条挤掉，而撤销入口的可用窗口就等于这条提示的可见期（`openspec/specs/clipboard-image-paste/spec.md:321`）。本提案把它归入与常驻型同样「不被收起」的一类。若你要按字面执行，一句话告诉我，改一行 spec。
2. **合并计数同样作用于没有动作按钮的常驻提示**（含将来的错误提示、harness 里无动作的常驻提示）。裁决里写的是「同文本合并计数并重置计时」，没有区分瞬态与常驻。常驻提示没有计时可重置，只显示「×N」。
3. **error 计入瞬态上限 3，但最后才被收起**（口径见衔接表）。对方曾建议 error 不计入上限。我的取舍：计入则总高度有界（最多 3 条瞬态 + 常驻 + 带动作的），不计入则 8 秒内互不相同的错误条数没有上限。代价：全是 error 且已有 3 条时，第 4 条 error 会让最早那条 error 在 8 秒前收起。你选哪一种，都只改一句 spec。
4. **常驻型不设上限的后果由你知情**：常驻提示条数没有上限，堆叠高度因此没有上限，也没有滚动或折叠。三条常驻约 144 像素，约占 pane 高度的 20%。现实里同时在场的常驻提示是少数几条（守卫类提示彼此少有叠加）。如果你想要保护阀（例如容器最大高度加滚动，或把同一次操作产生的同类提示合成一条），需要另案。
5. **「最老」的解释**：按「剩余可见时间最短」收起，等价于「最久没有出现或刷新」的那条。被合并刷新过计时的提示算新的，不算老的。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `6ba89e32`；分支 `impl-toast-stack-dec11`） | 实现面评审 r1-delta clean 绑 `303bb8dd`；门禁跑在 `5de4bff0` |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `scripts/gate.sh visual`（含 quick）在 `5de4bff0` 上：`GATE RESULT: 16/16 PASS（SKIP 0）`，退出码 0，日志 `/tmp/gate-visual-impl-toast-3.log`；`bash scripts/docs-check.sh` 与 `validate --all --strict` 在最终 tip 上复跑绿。更早一轮（`5bc48aa7`）首轮 `15/16` 的 3 条红归因见下 |
| native PASS | 是：119s / 119 / 230b 全 PASS（51 断言） | `.local/acceptance/2026-12-11/{119s-toast-stack-two-sticky,119-toast-anchor-pane,230b-lazy-and-external-readonly}/status.txt` = PASS |
| archived | 是（归档提交 `020829b1`；`--archived` PASS） | `--archived` PASS（0 条 MODIFIED / 0 丢段，2 条 ADDED 已并入），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11「批准。」（与图片卡 change 合并成一个评审包送裁；五点解释 / 补充随评审包一并批准），记录于 proposal「节点 1」节。P2-2 的合并条件（「且同为常驻型或同为瞬态」）入规格由 lead 代确认（`.local/reviews/dogfood-dec11/decision-log.md`）。实现期无静默扩 scope——diff 只含提示条堆叠 / 同文本合并 / 瞬态上限、live region 容器、O8 合同、场景回扫，与「What Changes / Non-goals」一致（独立评审 r1 / r1-delta 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix（`.local/reviews/dogfood-dec11/review-toast-r1.md`）→ r1-delta clean / merge（无 P1/P2，`.local/reviews/dogfood-dec11/review-toast-r1-delta.md`），评审 tip `303bb8dd`。tip 之后 `0468f725` 只改场景 992 → 119s 改名（撞号）+ tasks 6.2 日志指针修正，纯改名 / 措辞。
3. **tasks 完成**：tasks.md 23 项全勾（6.3 真机 119s / 119 / 230b 全 PASS 51 断言）；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。首轮 3 条红归因见下（产品缺陷 2 条已修 + 环境 INVALID 1 条）。基线零更新（单条几何改前改后 16 项逐值全等，`tab-close-confirm-toast-chromium-darwin.png` 零更新）。
5. **规格对账（归档前读数）**：ui-design-system 2 条 ADDED（`提示条的纵向堆叠、同文本合并与瞬态数量上限`、`提示条的读屏语义`），无 MODIFIED；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` `Totals: 39 passed, 0 failed`；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

首轮 visual-regression 的 3 条红按四类归因：
- `persistence-health-nov23` 的 V9、V10（Tab 到常驻提示关闭钮）：**产品缺陷**（本 change 自己引入）。harness pane 的堆叠容器建在面板 `attachTo` 之前，DOM 序（即 Tab 序）早于面板内容。修法：容器改为 `attachTo` 之后创建，两条转绿，复跑全量 16/16。
- `editing-oracle` 的「正文 IME 大文档：解析未完成时组合结束走有界恢复并最终补回 marker」：**环境 INVALID**（不计产品 FAIL）。该用例断言解析耗时，首轮时机器同时在跑另外三条视觉门禁（同时存在 4 份 visual-regression 日志）；单独重跑 3 次（`--repeat-each=3`）全绿，复跑全量绿。与提示条无关（用例里没有提示条）。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。

### 归档后 — 2026-12-12：

- 合并提交：`6ba89e32`（`git merge --no-ff`，五要件指针见提交信息）。
- 归档提交：`020829b1`（父提交 `6ba89e32`）；归档目录 `openspec/changes/archive/2026-12-12-propose-toast-stack-dec11/`，并入后的 living spec `openspec/specs/ui-design-system/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs propose-toast-stack-dec11`，exit 0）：`Task status: ✓ Complete`；`ui-design-system: update`（`+ 2 added`）；`Totals: + 2, ~ 0, - 0, → 0`；`Change 'propose-toast-stack-dec11' archived as '2026-12-12-propose-toast-stack-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-propose-toast-stack-dec11：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 合并 master 的冲突解决：`scripts/acceptance/COVERAGE.md` 是自动生成表，合并 master（table-selection 等新增场景）与本分支（119s 改名）后冲突，按唯一真源 `node scripts/acceptance/coverage.mjs` 重新生成（354 场景 / 310 item）；`src/main.ts`、`src/style.css`、`docs/backlog.md` 各自非重叠区域自动合并。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 新建 capability Purpose 核对：不适用（只改既有 `ui-design-system`，无新建 living spec）。
