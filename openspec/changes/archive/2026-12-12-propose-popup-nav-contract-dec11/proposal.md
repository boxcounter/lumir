# Proposal: 列表形态浮层共用一份键盘合同（↑↓ ≡ ⌃N/⌃P、Esc ≡ ⌃G、持焦与归还、组合期让路），并由登记表机器强制

- Change ID: `propose-popup-nav-contract-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

Alex 2026-12-11 22:05 对「各浮层键位口径不统一」的裁决（经 lead 转述的原话）：「同意。立提案。」「^G 在所有浮层里都关闭。」同时约定实现排在当前这批实现之后，不与在途改动冲突。

现状是同一套约定被各浮层各写一遍，写出来的版本已经分叉。依据是读码加 Playwright 实测，完整矩阵与原始读数在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/menu-nav-dec11/matrix.md` 与同目录 `readings/`（chromium 1200×800，合成 vault，独立端口 4317；组合期读数是合成 keydown，不是真实输入法）。

**1. 导航逻辑有 8 份独立实现**（各自的游标移动函数，口径恰好都是钳制）：`src/quick-open.ts:1224`、`src/tabs.ts:1046`、`src/tree-menu.ts:306`、`src/toc.ts:728`、`src/vault-switcher.ts:1693`、`src/bindings-panel.ts:741`、`src/skill-menu.ts:116`、`src/link-suggest.ts:343`。按键识别也是各写各的：`case "Ctrl-N"` 出现在 `quick-open.ts:1258`、`tabs.ts:1080`、`vault-switcher.ts:1779`、`tree-menu.ts:331`、`toc.ts:753`，`bindings-panel.ts:918-949` 是 if 链，`skill-menu.ts:141-152` 是另一个纯函数，wikilink 候选走 `src/editor.ts:2889-2895` 的垂直光标命令。实测 7 键序列下 8 个有游标的浮层的 ↑↓ 与 ⌃N/⌃P 轨迹一致、到端全部钳制，所以今天没有行为差异；问题是下一次新增浮层或改一处口径，没有任何东西保证其余几处同步。

**2. 同一段规格文字被抄在 15 个 requirement 里**，且已经形成引用链而不是单一来源：`vault-workspace` 写「与 `toc-outline` 同一套」（`openspec/specs/vault-workspace/spec.md:366-369`、`:798-801`），`toc-outline` 自己在 `openspec/specs/toc-outline/spec.md:95-100`、`:118-122`、`:185-198`、`:388-392`、`:471-474` 里写原文；其余分散在 `file-tree/spec.md:122`、`:460`，`multi-tabs/spec.md:408`，`quick-open/spec.md:25-29`，`wikilink-suggestion/spec.md:117`，`harness/spec.md:5286-5296`，`in-file-search/spec.md:67-69`，`keymap-commands/spec.md:506-508`、`:2022-2027`。`keymap-commands/spec.md:554`、`:1242`、`:1327` 又各写了一遍「浮层的键不进键位表」。

**3. `⌃G` 关闭只有 4 处，其余全部缺失。**实测探测的 18 个浮层类表面里，`⌃G` 能关的只有快速打开（`src/quick-open.ts:1253`）、键位面板（`src/bindings-panel.ts:859`）、查找面板（`src/search.ts:58`、`:234`）、跳转行（`src/goto-line.ts:159`，字面 `key === "g"`，没走 `keyToken`）。不能关的 14 个：大纲、标签菜单、文件树菜单、vault 切换器、wikilink 候选、Skill 候选、harness 的模型 / 权限 / 会话三个浮层、设置、正文宽度浮层、表格全屏、代码块全屏、删除确认框。`src/keys.ts:784` 的 `Ctrl-g` 是 editor 作用域的 `editor.keyboard-quit`（只折叠选区，`src/editor.ts:1092-1100`），浮层持焦时它不命中；候选类浮层打开时它命中了，结果是折叠选区、候选不关。

**4. 其余实测的不符合项**（读数在矩阵里）：

- harness 的模型 / 权限 / 会话三个菜单类浮层完全没有游标键盘导航：↑↓、⌃N/⌃P 无反应，只能 `Tab` 逐项走（`src/harness-panel.ts:6300`、`:6531`、`:12200` 一带）。
- 标签菜单与文件树菜单没有组合期守卫（`src/tabs.ts`、`src/tree-menu.ts` 没有引用 `src/ime-keys.ts`）：合成的组合期 `ArrowDown` 会移动游标，组合期 `Enter` 会执行动作并关闭菜单。菜单没有输入框，真实输入法很难在这里组合，但守卫该在共用准入里，不该靠「应该碰不到」。
- Skill 候选的守卫只看 `isComposing`：`keyCode === 229` 且 `isComposing === false`（WebKit 确认拍的形态）时 ↓ 仍移动游标（合成事件读数，真机未验证）。
- 标签菜单与文件树菜单按 `Tab` 后焦点已离开菜单，菜单仍开着，再按 `↑↓` 不再有效。
- 键位提示只有大纲（缺 `⌃G`）和键位面板（缺 `⌃N`/`⌃P`）有；快速打开的提示行是动态状态（「命中 N 条」），vault 切换器没有。
- `harness-panel`（harness 面板本体）也登记在 Escape 层栈里，无浮层时 `Esc` 会收起整个面板（实测）。因此「`⌃G` 关闭层栈里的一切」做不得：composer 里按 `⌃G` 会把面板关掉。统一合同必须把 pane 层排除在 `⌃G` 之外。

**5. 还要来的新浮层。**`align-link-activation-dec11`（分支 `propose-align-activatable-elements-dec11`，尚未进 master）新增链接菜单，其规格（该分支 `openspec/changes/align-link-activation-dec11/specs/activatable-elements/spec.md:75`）已经写了 `↑↓`、`⌃N`/`⌃P`、`Enter`、`Esc`/`⌃G` 与持焦、归还。它会是第 9 个持焦列表类浮层，也是第 9 份手写导航，除非先有共用实现和门禁。

## What Changes

1. **统一合同**（`keymap-commands` ADDED「浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）」）：浮层按形态登记为持焦列表类 / 候选类 / 非列表类 / pane 层。合同含：`↑↓` ≡ `⌃N`/`⌃P`（同一移动实现，到端钳制、不环绕）、`Enter` 执行登记的主动作、`Esc` ≡ `⌃G`（同一准入、同一层栈、同一关闭函数，pane 层只响应 `Esc`）、打开即持焦、主动关闭后焦点归还、焦点离开持焦列表类即被动关闭且不抢焦点、组合期让路（含无输入框的菜单）、键位提示覆盖（带筛选输入框的四个浮层必须有，菜单与候选登记为 exempt）。落在 `keymap-commands` 的理由见 design.md「落点」。
2. **显式例外写进登记表**（四条）：候选类在无候选时归还 `⌃N`/`⌃P` 的光标移动；键位面板 `Enter` = 展开详情、捕获等待态 `⌃G` 被捕获；vault 切换成功后焦点归装载流程；模态面板里 `Tab` 在面板内循环。除此之外不得有例外（harness 三个菜单不是例外）。
3. **各 capability 重复条文改为引用合同**（9 个 capability、15 个 MODIFIED requirement，逐条对账表见下「Impact」）。每块整块取自 master 现行 living spec，只做句子级替换，既有场景逐条保留；其中 3 块追加了 `⌃G` 场景。
4. **共用实现**（design.md）：新增 `src/popup-nav.ts`（按键识别与组合期准入 `popupNavIntent`、钳制移动 `moveCursor`、DOM 装配 `bindPopupNav`），8 份手写导航迁入；`src/escape-router.ts` 的层带 `kind`，`⌃G` 经同一层栈、同一准入，pane 层豁免；`editor.keyboard-quit` 入口在折叠选区之前先让候选浮层收口。
5. **机器强制**（design.md，仿 ADR 0010 的注册表加普查两层）：登记表 `src/popup-registry.ts` + 单测 `tests/unit/popup-nav-registry.test.ts`（扫 `registerEscapeLayer` id 双向对账，持焦列表类 / 候选类模块必须引用 helper、不得手写 `Ctrl-N`/`Ctrl-P`，hint 字段与例外指针齐全）；视觉矩阵场景 `popup-nav-matrix.spec.ts` 遍历登记表实测合同各项（本次探针的产品化）。
6. **harness 的三个菜单类浮层补上键盘游标**（模型 / 思考程度、权限、会话）：焦点即游标，`↑↓`/`⌃N`/`⌃P` 在项间移动，选定不自动关（既有裁决不变）。这是本 change 里行为变化最大的一条（Alex 已采纳，见节点 1）。
7. **键位提示补齐**：大纲加 `⌃G`，键位面板加 `⌃N`/`⌃P`，快速打开与 vault 切换器新增常驻提示行（会产生新像素；元素级基线更新已获 Alex 预先授权）。

## Non-goals

- 不改任何浮层的**主动作**语义、筛选 / 匹配规则、游标初态、视觉样式（提示行除外）、几何与放置；不改 `docs/specs/selector-contract.md` 的 C1–C8 转移与不变量，只补一句指向本合同。
- 不把导航键放进 `KEY_BINDINGS`（「一个 token 一条绑定」不变量不动）；`⌃N`/`⌃P` 在编辑器与 composer 里的行移动不动。
- 不改 `Esc` 的既有语义与层栈打开序判据，也不改 `Esc` 的修饰键 / 组合期准入。
- 不做 `Home`/`End`/`PageUp`/`PageDown` 的统一（键位面板自有，不在合同内）；不做列表环绕；不给右键菜单与候选加键位提示行。
- 不碰链接菜单本身（它在另一个未归档的 change 里，尚未实现）；它的规格与本合同一致，不需要修改，本合同把它列为成员并登记，落地时由登记表门禁强制使用共用 helper（见节点 1「与链接菜单 change 的关系与归档顺序」）。
- 不迁移存量快捷键配置（零读者：浮层键位从来不可配置）。

## Impact

- 影响的 specs：`keymap-commands`（ADDED 1 条 + MODIFIED 2 条）、`file-tree`（MODIFIED 2）、`multi-tabs`（1）、`toc-outline`（4）、`quick-open`（1）、`vault-workspace`（2）、`wikilink-suggestion`（1）、`harness`（1，373 行的整块）、`in-file-search`（1）。各 MODIFIED 块的替换点（句子级）与新增场景：

  | capability | requirement | 现行位置 | 替换点 | 新增场景 |
  |---|---|---|---|---|
  | file-tree | 条目右键菜单 | spec.md:119-144 | 键位句改为引用合同（`tree-menu`，加 ⌃G、焦点离开即关） | 无 |
  | file-tree | vault 根的新建入口 | :457-513 | 括注里的键位列表改为引用 | 无 |
  | multi-tabs | 标签的关闭操作 | :381-534 | 菜单键位句改为引用（`tab-menu`，加 ⌃G、焦点离开即关） | 无 |
  | toc-outline | 大纲浮层 | :79-177 | ⌃N/⌃P 段改写为引用 + 大纲差异（游标初态）；提示段的键清单加 ⌃G | ⌃G 与 Esc 同样关闭 |
  | toc-outline | 命令入口与浮层内键位的归属 | :178-232 | 键清单加 ⌃G、就地消费改为经共用 helper；token 归一化句改为 helper | 无 |
  | toc-outline | 浮层输入筛选的交互（输入框、焦点与退出） | :376-467 | 移动实现引用 `moveCursor`；`Esc` 句加 ⌃G；「vault 浮层没有提示行」句改为引用合同的提示条款 | 无 |
  | toc-outline | 浮层选择列表的 IME、ARIA 与焦点口径 | :468-543 | 「与 Quick Open 共用同一条准入」改为经合同的共用 helper | 无 |
  | quick-open | 快速打开的唤起与输入面 | :9-87 | 输入面键清单后加引用与登记名 | 无 |
  | vault-workspace | vault 列表浮层的输入筛选 | :362-433 | 「交互与退出口径同 toc」改为遵循合同，筛选交互仍引用 toc | 无 |
  | vault-workspace | vault 列表浮层的 IME、ARIA 与 Tab 口径 | :795-953 | 开头句加合同引用 | 无 |
  | wikilink-suggestion | 候选的键鼠、焦点与 IME 语义 | :115-142 | 候选导航句加合同引用与候选类例外；Escape 句加 ⌃G | ⌃G 关闭候选且不折叠选区 |
  | harness | Skill 的混合调用、入口策略与候选接受 | :5228-5597 | `Esc` 三处加 ⌃G；移动句加 `moveCursor` 引用；层栈句加 pane 层不响应 ⌃G | ⌃G 关闭 Skill 候选，无候选时不收面板 |
  | in-file-search | 面板关闭与焦点归还 | :65-96 | 组合期准入句加合同引用 | 无 |
  | keymap-commands | 键位查看面板（app.describe-bindings） | :496-538 | 末句后加合同引用与三处差异 | 无 |
  | keymap-commands | 键位面板的查找：文本查询、按键捕获与详情 | :2001-2076 | 键盘模型首句加合同引用，「移动」改「等价地移动」 | 无 |

  **未改的重复条文及理由**：`keymap-commands/spec.md:554`、`:1242`、`:1327` 讲的是「浮层的键不进键位表」这一装配不变量，ADDED 合同写同一事实时不矛盾，保持原样以免多搬 3 个大块；`editor-live-preview`（表格 / 代码块全屏「四条关闭路径」）、`settings`（「四条路径」）、`harness`（块全屏、图片放大）、`attachment-display`（「三条关闭路径」）里的关闭路径枚举同理不改，合同里有一句解释：枚举里的 `Esc` 同时指 `⌃G`，`⌃G` 不计入条数。
- 影响的代码：新增 `src/popup-nav.ts`、`src/popup-registry.ts`；`src/escape-router.ts`（层带 kind、⌃G 准入）；`src/keys.ts` 与 `src/editor.ts`（`keyboard-quit` 入口先让候选收口）；迁入共用 helper 的 8 个模块（`quick-open.ts`、`tabs.ts`、`tree-menu.ts`、`toc.ts`、`vault-switcher.ts`、`bindings-panel.ts`、`skill-menu.ts` + `harness-panel.ts`、`link-suggest.ts` + `editor.ts`）；`src/harness-panel.ts` 三个菜单类浮层补游标；`src/search.ts` 与 `src/goto-line.ts` 的 `⌃G` 就地判断改走 helper；文案表（提示行）；`docs/specs/selector-contract.md` 补指针。
- 影响的测试：新增 `tests/unit/popup-nav-registry.test.ts`、`tests/unit/popup-nav.test.ts`、`tests/visual/scenes/popup-nav-matrix.spec.ts`（及开场函数模块）；既有 `tab-menu.spec.ts`、`tree-menu.spec.ts`、`toc-outline.spec.ts`、`quick-open.spec.ts`、`mv-vault-switcher.spec.ts`、`wikilink-suggestion.spec.ts`、`skill-*.spec.ts`、`escape-admission.spec.ts` 的键序列断言回扫；快速打开与 vault 切换器新增提示行会动既有元素级基线；Alex 已预先授权这类更新，实现期直接 `--update`，新旧截图与 `git log -1 -- <png>` 核对读数留 `.local/`。
- 关联约束：ADR 0006（Emacs keybinding PKM）；ADR 0010 的注册表加普查做法（本合同沿用）；REVIEW.md「同一语义两处真源」条；`docs/specs/text-input-faces.md` T4（组合期准入）；`docs/specs/selector-contract.md` C1 / C4 / C5 / C7（游标语义，本合同引用不改写）。不涉及性能合同与不改写源文件铁律。
- 与在途 change 的关系：本 change 的各 requirement 与 `add-eink-error-markers-dec11`、`propose-toast-stack-dec11`、`propose-table-fullscreen-wrap-dec11`、`propose-table-selection-shape-dec09`、`fix-ime-undo-grouping-dec11`、`align-*-dec11` 链的 requirement 均无重名（已逐个核对各分支的 `specs/*/spec.md` 标题），归档顺序不受它们约束；实现排在当前这批实现之后。

## 节点 1：提案评审（2026-12-11 Alex 已裁决）

Alex 2026-12-11 22:05 原话：「同意。立提案。」「^G 在所有浮层里都关闭。」22:40 对提案摘要中的待确认点原话：「采纳你的建议。另外顶部新加一行按键提示后无需我裁定就可以更新基线。」

据此（以下四条的归属，按 lead 的转述对应）：

1. **harness 的模型 / 权限 / 会话三个菜单补键盘游标**：采纳。三者不再是例外，登记为持焦列表类，焦点即游标，选定不自动关（既有裁决不变）。
2. **键位提示行**：采纳。快速打开与 vault 切换器新增常驻提示行，位置与大纲、键位面板既有提示行同一口径；右键菜单、harness 菜单与候选类不加。**元素级基线更新已由 Alex 预先授权**：实现期因提示行引起的元素级基线更新不再送他过目（仍须按 `git log -1 -- <png>` 核对含这些元素的整页基线一并更新，新旧截图留 `.local/` 备查）。注：Alex 原话写的是「顶部新加一行按键提示」，lead 转述为「位置与既有提示行同一口径」，而既有提示行（大纲、键位面板）都在浮层底部；本提案按 lead 的转述写，若 Alex 的意思是浮层顶部，只改位置一句，不动合同。
3. **⌃G 的范围**：由 lead 按 Alex 的「^G 在所有浮层里都关闭」推导并代为确认，**不是 Alex 的逐字裁决**：层栈里所有非 pane 层响应；harness 面板本体不响应（它不是浮层，composer 里按 ⌃G 不应收面板）；候选类打开时 ⌃G 先关候选、不折叠选区，候选关闭后恢复 `keyboard-quit`；`Esc` 的修饰键与组合期准入原样沿用。
4. **焦点离开持焦列表类浮层即关闭**：采纳（标签菜单、文件树菜单、harness 菜单今天 `Tab` 走开后仍开着）。

显式例外因此收窄为四条（候选类归还 ⌃N/⌃P；键位面板 Enter 展开与捕获等待态 ⌃G；vault 切换成功后焦点归装载流程；模态面板里 Tab 在面板内循环），见 spec。

### 与链接菜单 change 的关系与归档顺序

链接菜单的 requirement 在 `openspec/changes/align-link-activation-dec11/specs/activatable-elements/spec.md`（「链接菜单」，:75 一带），该 change 尚未归档，`activatable-elements` 还没有 living spec。本 change **不 MODIFIED 它**：逐项核对，它已写出的键与焦点口径满足本合同（↑↓ 与 ⌃N / ⌃P 移动、Enter 执行、Esc / ⌃G / Tab / 焦点离开关闭、Esc 经层栈、主动关闭回发起处、被动关闭不抢焦点），合同在组合期让路与登记表两项上补充适用于它。本 change 的 ADDED 把 `link-menu` 列为持焦列表类成员，登记表包含它，并新增一条场景「链接菜单按合同登记」。

两个 change 没有 requirement 重名（align 链改的是 `keymap-commands` 的「鼠标路径的 ⌘ / ⌃ 拆分」「链接跟随——⌘⏎ 与 ⌘-Click 同一命令」、ADDED 的「链接菜单命令——link.actions」，`multi-tabs` 的「打开语义」，`harness` 的「对话面板」，`activatable-elements` 的新 requirement；本 change 的 15 条 MODIFIED 与 1 条 ADDED 与之均不同名），所以**归档顺序没有硬依赖，任一先后都成立**：任一先归档，另一个的 delta 对账不受影响。实现顺序上，谁后实现谁负责对齐：本合同先落则链接菜单直接用 helper 并登记；链接菜单先落（手写导航）则本合同实现期把它迁入 helper，登记表门禁会逼出这一步。建议按各自实现先后归档，不互相等待。

不另立 ADR：本合同的归属明确（`keymap-commands` 已经承载「浮层键位的归属」，见其 :554、:1242），不涉及推翻技术选型；见 design.md「落点」。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `26c88869`；分支 `impl-popup-nav-contract-dec11`） | 实现面评审 r1-delta2 clean（lead 57f11a4a 收口 P3-D） |
| released | 否：本批不打包（dogfood 批次，发布另起） | — |
| machine PASS | 是（整档 visual 17/17） | 整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`.local/missions/impl-popup-nav-contract-dec11/gate-visual-r2.log`，跑在 `c5a8c31d`；之后只改 tasks / design 文字与验收场景 109b） |
| native PASS | 是：13b/50b/109b（含 ⇧Tab）/238b/13-toc/12m 6/6 PASS + 首轮 9/9 | `.local/acceptance/2026-12-12/popup-nav-r2/`（`2a836794`，6/6）；`.local/acceptance/2026-12-12/popup-nav/`（`4fcd68ed`，首轮 9/9） |
| archived | 是（归档提交 `f8891749`；`--archived` PASS） | `--archived` PASS（15 条 MODIFIED / 382 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 七点裁决（⌃G 关所有浮层、harness 三菜单补键盘游标、常驻键位提示行、焦点离开即关等），记录于 proposal「节点 1」节。实现期 lead 代裁（`.local/reviews/dogfood-dec11/decision-log.md` 04:55 / 06:50 基线、07:10 / 07:50 ⌃G 口径）。实现期无静默扩 scope——diff 只含共用 helper `src/popup-nav.ts`、登记表 `src/popup-registry.ts`、`⌃G` 层栈、8 份浮层迁移、harness 菜单游标、键位提示，与「What Changes / Non-goals」一致（独立评审 r1→r1-delta2 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 changes-requested（`.local/reviews/dogfood-dec11/review-popup-nav-r1.md`）→ r1-delta clean（`-r1-delta.md`）→ r1-delta2 clean（`-r1-delta2.md`；P3-D 由 lead 在 `57f11a4a` 修）。
3. **tasks 完成**：tasks.md 全勾（7.2 真机 6/6 + 首轮 9/9 PASS、8.4 节点 2 记录已填）；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线 toc-popover / toc-popover-long / vault-popover / code-outline-popover 4 张，lead 依 Alex 预先授权过目。未验：真实输入法组字期让路（已列入 Alex 手感清单，非归档阻塞）。
5. **规格对账（归档前读数）**：9 个 capability（multi-tabs / toc-outline / in-file-search / harness / quick-open / wikilink-suggestion / vault-workspace / file-tree / keymap-commands）的 MODIFIED / ADDED 增量；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS（无静默丢段）；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

### 归档后 — 2026-12-12：

- 合并提交：`26c88869`（`git merge --no-ff`，五要件指针见提交信息）。
- 归档提交：`f8891749`（父提交 `26c88869`）；归档目录 `openspec/changes/archive/2026-12-12-propose-popup-nav-contract-dec11/`，并入后的 living spec `openspec/specs/{file-tree,harness,in-file-search,keymap-commands,multi-tabs,quick-open,toc-outline,vault-workspace,wikilink-suggestion}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs propose-popup-nav-contract-dec11`，exit 0）：`Task status: ✓ Complete`；`file-tree: update`（`~ 2`）、`harness: update`（`~ 1`）、`in-file-search: update`（`~ 1`）、`keymap-commands: update`（`+ 1`、`~ 2`）、`multi-tabs: update`（`~ 1`）、`quick-open: update`（`~ 1`）、`toc-outline: update`（`~ 4`）、`vault-workspace: update`（`~ 2`）、`wikilink-suggestion: update`（`~ 1`）；`Totals: + 1, ~ 15, - 0, → 0`；`Change 'propose-popup-nav-contract-dec11' archived as '2026-12-12-propose-popup-nav-contract-dec11'`；`openspec-links: PASS（校验 761 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 12 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-propose-popup-nav-contract-dec11：15 条 MODIFIED，对比 382 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 合并 master 的冲突解决：`src/copy-data.ts` / `文案-Copy.md` 的 D 编号（popup-nav D1198–D1199 与 eink D1183–D1186、wrap D1195–D1197 无碰撞，顺序合并）；`tests/visual/playwright.config.ts` webkit-realua testMatch 补 `popup-nav-matrix`（本 change 新增）；`scripts/acceptance/COVERAGE.md` 重生成（367 场景 / 312 item）。单元测试 2734 pass / 0 fail；受影响视觉 spec chromium 171 passed、webkit-realua popup-nav-matrix 96 passed。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 新建 capability Purpose 核对：不适用（只改既有 9 个 capability，无新建 living spec）。
