# Proposal: 浮层列表只有一个游标——指针真实移动接管游标，静止指针不夺游标

- Change ID: `popup-nav-pointer-cursor-dec16`
- 日期: 2026-12-16
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 方向来源：Alex 已裁决方向（经 lead 转述）。**节点 1 已于 2026-12-16 批准**（Alex 原话：「按建议，批准。」），裁决事项见文末「节点 1：已批准」。

## Why

TOC、vault 切换器、文件树右键菜单、标签右键菜单、Quick Open 等列表浮层里，今天同时存在两个互相独立的标记：键盘游标（`↑` / `↓` / `⌃N` / `⌃P` 驱动，`Enter` 作用于它）与 CSS `:hover` 行底色（指针在哪亮哪）。两者重合时样式打架，谁盖谁取决于选择器声明顺序。Quick Open 的悬停目前会盖掉游标的选中底色，与大纲、vault 切换器现行规格写的「指针悬停游标行 MUST NOT 移除游标标记」口径不一致。

现行做法是在规格与样式里逐表面补例外：`toc-outline` 与 `vault-workspace` 各写一条「悬停不清掉游标」，样式里再补 `.lumir-toc-item.is-active:hover` / `.vault-row.is-active:hover` 两条覆盖规则。每新增一个列表浮层就要再补一遍。harness 的 Skill 候选列表已按「指针真实移动才接管游标；揭示滚动把另一行搬到静止指针下不改游标」实现，其他列表浮层没有统一口径。

把规则抬进统一导航合同，并在共用 helper 里实现一次：**指针真实移动 = 把游标移到指针所在的那一行；指针静止 = 游标仍归键盘。** 这样列表里只剩一个标记（游标），`Enter` 永远作用于看得见的那一行，逐表面的补丁条款全部退场。

## What Changes

1. **统一导航合同新增「指针接管游标」一节**（`keymap-commands`「浮层的统一导航合同」MODIFIED），对全部登记的持焦列表类浮层生效：
   - 指针真实移动到一行上 → 游标移到该行（与键盘移动同一份状态），不触发点击 / 接受 / 关闭浮层，不移动编辑器光标，不改文档；指针移到禁用项、分隔线、空态行或非行区域不改游标（vault 的失效行仍属键盘游标空间，照常接管）。
   - 「真实移动」按指针坐标是否变化判定：`mouseenter` / `mouseover` 以及坐标没变的 `mousemove` 不算（WKWebView 在滚动 / 重排后会向静止指针补发同坐标 `mousemove`）。浮层打开时指针已静止在某行上，游标仍从登记的初态（首项 / 当前段 / 当前 vault 等）出发，不跳到指针下。
   - 键盘导航或揭示滚动把另一行搬到静止指针下面，游标不动。列表行不再用行级 `:hover` 底色作第二个「悬停标记」；行内操作钮（如 vault 行的删除钮）保留自己的悬停反馈。
   - 带筛选输入框的持焦列表类（Quick Open、键位面板、TOC、vault 切换器）键入查询仍按各自规则刷新结果并把游标摆到起点（首条命中 / 全量态起点等）；这是查询事件，不是指针事件，静止指针不覆盖它。输入法组合期不刷新结果集，键盘按既有「组合期」条让路；指针真实移动不是输入法按键，仍按坐标判据接管，组合结束后唯一一次刷新再按最终查询串摆游标。
2. **删掉 TOC 与 vault 的旧悬停条款**：`toc-outline`「浮层选择列表的 IME、ARIA 与焦点口径」与 `vault-workspace`「vault 列表浮层的 IME、ARIA 与 Tab 口径」中把「指针悬停游标行 MUST NOT 移除游标标记」改写为引用统一导航合同；vault 的旧场景「指针悬停不清掉游标」删除。因为 OpenSpec 1.12 的 MODIFIED 不允许少场景，vault 这一条按已归档的 `rename-historical-scenarios-dec14` 先例走 RENAMED → REMOVED → ADDED 桥接，整条换文本（归档后该 requirement 移到 living spec 末尾，顺序无语义）。
3. **共用实现一次，所有持焦列表类自动接入**：`src/popup-nav.ts` 增加指针接管的坐标判据与监听装配（含坐标基线与同坐标过滤）；`src/popup-registry.ts` 里的 10 条持焦列表类全部经 `bindPopupNav` 接入；`link-menu` 现有的 `mouseenter` 改游标删除；harness 三个「焦点即游标」的菜单由指针移动同步 DOM 焦点。登记表单测新增双向对账：「持焦列表类必须接入指针 helper，不得手写行级 `mousemove` / `mouseenter` / `mouseover` 改游标」。
4. **harness Skill 候选先例**：只把其「同坐标 `mousemove` 不算移动」的坐标判据并入同一个 helper（行为不变）；**不**在本次把候选类（Skill / wikilink 候选）纳入指针接管强制范围，wikilink 候选行为不变（理由见 design.md）。
5. **样式**：删除全部持焦列表类行级 `:hover` 底色与 `is-active:hover` 例外；保留行内操作钮的 hover。**不回退也不重定义游标 / 焦点的视觉语言**（颜色、描边、焦点环归另一个 change `unify-selection-focus-style-dec16`）。
6. **验收**：helper 单测（指针移动 / 静止指针 + 滚动 / 打开时静止指针 / 禁用与非行区 / 查询刷新）；登记表单测新增接入判据；视觉矩阵 `popup-nav-matrix.spec.ts` 为每个持焦列表类扩一列指针断言；新增真机验收场景；既有测试中的旧 `hover` 断言回扫改准。新增 / 修改的断言逐条反向必红。
7. **文档同步**：实现期把 `docs/specs/selector-contract.md` C6 的旧假设（hover 不得移除游标标记 / 悬停底色与游标底色叠加）改为单一游标口径并引用统一导航合同；不改 C1–C5 / C7–C8 的转移与不变量。

## Non-goals

- 不改游标 / 焦点的视觉样式（颜色、描边、焦点环，以及既有 band / bar 两个视觉变体的取舍）——归 `unify-selection-focus-style-dec16`；本 change 只删除行级 `:hover` 这个第二个标记的来源，既有游标样式原样保留。
- 不改键盘导航键位与消费口径（`↑` / `↓`、`⌃N` / `⌃P`、`Enter`、`Tab`、`Esc` / `⌃G`、焦点归还、组合期键盘让路、键位提示行）。
- 不改浮层打开 / 关闭、主动作语义、筛选与匹配规则、游标初态、几何与位置；不改点击语义。
- 不改 vault 删除确认态与两步确认的交互：指针移动只按已有规则改变游标（从而按已有规则取消确认），不新增接受 / 删除入口；点在行内按钮上的点击路径逐字不变。
- 不把候选类（`link-suggest`、`harness-skill-menu`）纳入指针接管的强制范围；`harness-skill-menu` 只复用坐标判据，`link-suggest` 不改。
- 不改文件树主列表、标签条、编辑器等非浮层区域的 hover / 选中样式，不新增颜色 token。
- 不做兼容层或迁移：无存量消费者，零读者；不提前修改 `openspec/specs/**` 的 living spec。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED 1 条「浮层的统一导航合同」）、`toc-outline`（MODIFIED 1 条「浮层选择列表的 IME、ARIA 与焦点口径」）、`vault-workspace`（1 条 requirement 以 RENAMED + REMOVED + ADDED 桥接整条换文本：删旧悬停句与旧场景「指针悬停不清掉游标」）。不追加 `ui-design-system` delta：与 `unify-selection-focus-style-dec16` 无 requirement 级重叠（见下）。
- 关联专项文档（非 OpenSpec delta，实现期同步）：`docs/specs/selector-contract.md` C6 的 hover 措辞。
- 影响的代码：`src/popup-nav.ts`（共用指针接管与坐标判据）；`src/popup-registry.ts` 的 10 条持焦列表类接入 helper；`src/quick-open.ts`、`src/toc.ts`、`src/vault-switcher.ts`、`src/tabs.ts`、`src/tree-menu.ts`、`src/link-menu.ts`、`src/bindings-panel.ts`、`src/harness-panel.ts`（含三个菜单与 Skill 候选坐标判据复用）；`src/style.css` 与 `src/harness-panel.css`（删行级 `:hover` 与两条例外）；应用装配安装一次指针坐标跟踪。
- 影响的测试：`tests/unit/popup-nav.test.ts`（指针判据与装配）、`tests/unit/popup-nav-registry.test.ts`（接入门禁）、`tests/visual/scenes/popup-nav-matrix.spec.ts` 与 `popup-nav-openers.ts`（指针列、长列表合成 fixture）、`tests/visual/scenes/selector-aria-ime-nov25.spec.ts` 等旧 hover 断言回扫；可能触及既有元素的视觉基线（按 `tests/visual/README.md`，基线更新是 Alex 的人肉裁决点）。
- 验收套件：新增 `scripts/acceptance/scenarios/945-popup-pointer-cursor-dec16.md`（编号撞号则顺延），并重生成 `scripts/acceptance/COVERAGE.md`。
- 关联约束：`docs/specs/selector-contract.md` C1 / C4 / C5 / C7（既有转移与不变量）；REVIEW.md「同一语义两处真源」条；harness Skill 候选先例（`openspec/specs/harness/spec.md` 的「Skill 的混合调用、入口策略与候选接受」中「指针真实移动只负责改变游标」「静止指针下揭示滚动不改游标」）；无性能合同与不改写源文件铁律的影响。

### 与 `unify-selection-focus-style-dec16` 的关系（无 requirement 级重叠，不构成有序链）

同批 `unify-selection-focus-style-dec16` 只 `ADDED` `ui-design-system` 两条新 requirement（「列表游标行的统一视觉与单一来源」「可聚焦控件的输入来源感知焦点框」），与本 change 三条 requirement 无 requirement 级重叠，不构成有序链，没有 delta 基线依赖，归档顺序互不约束。lead 2026-12-16 已裁定：draft-style 删掉该 change 中「hover 计算结果原样有效 / 悬停结果不改写」的承诺，`ui-design-system` 那条只定义游标行视觉，悬停与游标的关系交给浮层规格与本 change 的统一导航合同；因此本 change **不需要追加 `ui-design-system` delta**。

**实现顺序建议：样式 change 先合。** 它把游标行样式迁到共用来源；本 change 随后删除 `src/style.css` 里的行级 `:hover` 与游标行 `:hover` 例外规则时，删除点以合并后的文件为准（届时那些规则已迁到共用来源）。两条在 `src/style.css` 可能触及同一批块，合并前按真实文件冲突协调。本 change 不定义游标 / 焦点的视觉样式。

## 节点 1：已批准

Alex 2026-12-16 节点 1 裁决原话：「按建议，批准。」

按 lead 提交的三点默认建议，以下三项已落定：

1. **持焦列表类行级 `:hover` 底色彻底删除**：列表行不再有行级 `:hover` 底色（只保留行内操作钮的 hover 反馈）。理由：指针真实移动后悬停行就是游标行，两者重合；静止指针下被滚动搬到指针下的行若留着 `:hover` 会出一个假的第二标记。
2. **输入法组合期指针真实移动仍接管游标**：按「指针不是输入法按键」处理——组合期键盘让路、结果集不刷新，但指针坐标真实变化仍接管游标，组合结束后的唯一一次刷新再按最终查询串摆游标。
3. **候选类不纳入强制范围**：只让候选类中的 `harness-skill-menu` 复用坐标判据（行为不变），不把候选类纳入指针接管强制范围，也不改 `link-suggest`。

## 节点 2：归档记录

机器 + 独立评审放行（`docs/process/openspec-workflow.md`「节点 2」五要件）。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `1141ea58`（实现 tip `7de23ab5`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | `7de23ab5` 上 `scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（`.local/missions/popup-nav-pointer-cursor-dec16/gate-quick-lead.log`）；`scripts/gate.sh visual` → `GATE RESULT: 19/19 PASS（SKIP 0，沿用 1）` 退出码 0（`.local/missions/popup-nav-pointer-cursor-dec16/gate-visual-lead.log`）；视觉基线无变化 |
| native PASS | 是 | 场景 `945-popup-pointer-cursor-dec16` 新实现 1/1 PASS、旧实现 0/1；`.local/acceptance/popup-nav-pointer-cursor-dec16/new-pass/status.txt` = `PASS`（同目录 `new-pass.log` / `old-fail.log`） |
| archived | 是 | 归档提交 `1b46f1ca`；`--archived` PASS（`openspec-archive-check: PASS（openspec/changes/archive/2026-12-16-popup-nav-pointer-cursor-dec16：3 条 MODIFIED，对比 100 段；人工恢复 0 段，声明认领 2 段）`） |

### 归档前

1. **方案已批准**：节点 1 Alex 2026-12-16「按建议，批准。」（proposal「节点 1：已批准」段，三项取舍见该段）。
2. **独立评审 clean / merge**：review-nav `review-r1` clean / merge，评审 tip `7de23ab5`，`.local/reviews/popup-nav-pointer-cursor-dec16/review-r1.md`；无 P1 / P2；评审复跑 `node tests/unit/run.mjs` 2927/2927 pass、archive-check 门禁模式 PASS，未复跑 gate（取 lead 读数）。`7de23ab5..1141ea58` 未改本 change 的任何内容。
3. **tasks**：全勾（6.1–6.3 由本记录勾选），无放弃项。
4. **门禁与真机**：见上表 machine PASS / native PASS 两行；视觉基线无变化。
5. **规格对账（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS → `openspec-archive-check: PASS（扫过 4 份 delta，5 条 MODIFIED，对比 136 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 35 passed, 0 failed (35 items)`，退出码 0；`docs/backlog.md` 归档跟踪队列有且仅有一条 `popup-nav-pointer-cursor-dec16` 条目。delta = `keymap-commands` / `toc-outline` 各 1 条 MODIFIED + `vault-workspace` 1 条 requirement 走 RENAMED→REMOVED→ADDED 桥接（含 2 条 `归档对账声明`）。

遗留 P3（不阻塞归档）：
- P3-1：指针基线首拍只建基线（`src/popup-nav.ts:180`）——应用启动后从未有 mousemove 时第一拍只建基线，连续移动下一帧即接管；评审建议不改。已登记 `docs/backlog.md`。
- P3-2：真机 945 只覆盖大纲浮层；筛选键入 / vault 删除确认 / harness 三菜单 / 长列表真滚动无真机证据（design §8 已记「未做长列表真滚动夹具」）。已登记 `docs/backlog.md`。
- P3-3：harness 三菜单 markers 相同（`pointerRowIndex(target, menuCursorItems(`），只证明共享函数体有接入，单个菜单绕开 `bindMenuCursor` 由第一枚 marker 兜住；测试注释已写明，可接受。仅记归档记录。

### 归档后

- 归档提交 `1b46f1ca`；`openspec archive` 实际输出：`Task status: ✓ Complete`、`keymap-commands: update`、`toc-outline: update`、`vault-workspace: update`、`~ 1 modified`（keymap-commands / toc-outline）、`+ 1 added` / `- 1 removed` / `→ 1 renamed`（vault-workspace）、`Totals: + 1, ~ 2, - 1, → 1`、`Specs updated successfully.`、`Change 'popup-nav-pointer-cursor-dec16' archived as '2026-12-16-popup-nav-pointer-cursor-dec16'.`
- 修链：`openspec-archive: 归档后修链 0 处（扫过 6 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 785 条相对链接，全部可达）`。
- lumir skill：`openspec-archive: lumir skill 无变化`（`src-tauri/src/harness/skills/lumir/` 无 diff）。
- `--archived popup-nav-pointer-cursor-dec16`（2026-12-16）：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-16-popup-nav-pointer-cursor-dec16：3 条 MODIFIED，对比 100 段；人工恢复 0 段，声明认领 2 段）`，退出码 0；2 段声明认领为 `vault-workspace` 的「指针悬停不清掉游标」场景与「指针悬停在当前键盘游标行上」WHEN 句。

