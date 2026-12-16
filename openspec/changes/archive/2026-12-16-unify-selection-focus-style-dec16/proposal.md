# Proposal: 统一列表游标行的样式来源，并让按钮焦点框只随键盘操作出现

- Change ID: `unify-selection-focus-style-dec16`
- 日期: 2026-12-16
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

**现象。** 在 harness 面板里，会话名钮与会话浮层（会话历史列表）没有自己的游标 / 焦点样式，露出 WKWebView 的默认蓝色焦点框。鼠标操作之后，会话名钮可能露出蓝框：根因是 pointer 之后的程序化聚焦被判成 `:focus-visible`——`closeSessPop` 以程序化 `sessionButton.focus()` 交还焦点（[src/harness-panel.ts](../../../../src/harness-panel.ts) 约 13188–13191 行；它在 `Esc` 层与 ⌘⇧H 两条路径上调用），WKWebView 的 `:focus-visible` 启发式会把程序化聚焦判成键盘焦点，即使此前最近的操作是鼠标。如实说明：鼠标收起会话浮层的三条路径（再点会话名钮、点浮层外、选中一项）走 `setSessPop(false)`，**不**交还焦点；鼠标关闭后焦点或留在会话名钮（Chromium 点按钮即聚焦）、或不在任何元素上（WKWebView 点按钮不聚焦）。2026-12-16 独立评审 r1 P2-1 据此修订本句（原文误称鼠标关闭路径经程序化交还焦点）。

**根因有两条，都是「同一语义多处手写」：**

1. **没有「列表游标行」的统一来源。** `src/style.css` 里各浮层各抄一份 `--sel` 底色 + `inset 1px currentColor` 描边：`.lumir-toc-item.is-active` / `.lumir-qo-item.is-active`（约 3070 行）、`.vault-row.is-active`（约 3308 行）、`.ft-menu-item.is-active` / `.tab-menu-item.is-active`（约 3567 行）、`.lumir-link-suggest-item.is-active`（约 2907 行）；`.lumir-bindings-row.is-active`（约 2392 行）只有底色、没有描边；eink 的前景 `--sel-text` 也在四处各写一份。harness 会话浮层（`src/harness-panel.css` 的 `.lumir-hp-session` / `.lumir-hp-sesspop-*`）与以焦点为游标的模型 / 权限浮层则完全没有游标行样式。
2. **没有全局的「最近输入来源」与默认焦点框策略。** 各按钮类控件默认依赖浏览器 / WKWebView 的 `:focus-visible`；现有 4 个样式文件里另有 56 行含 `:focus-visible` 的组件自定声明（去注释后 34 组规则 / 53 个选择器，例如 2px `--accent` 描边）。程序化交还焦点落到一个没有自定规则的按钮上时，引擎的启发式决定了要不要画框，于是鼠标操作后残留蓝框。

**已在交互 demo 中裁决的方向**（`.local/reviews/focus-cursor-demo/index.html`，本 worktree）：

- **1A：列表游标行统一为「`--sel` 底色 + `inset 0 0 0 1px currentColor` 描边」**（即现有主流形态），抽成一份共用来源（共用 class 或共用选择器组，由 design 定）；会话浮层与上面列出的选择器都迁过去，删掉各自的重复规则；eink 变体同一份。
- **2B：按钮类可聚焦控件的焦点框只在键盘操作时显示**，形态为 `1px currentColor` 细描边（`outline-offset: 1px`）；鼠标操作后（含浮层经鼠标关闭后程序化交还焦点）不显示框。由于 WKWebView 的 `:focus-visible` 启发式在程序化聚焦时不可靠，需要一个全局「最近输入来源」追踪（`keydown` → keyboard，`pointerdown` → pointer，写到根元素的 data 属性），CSS 据此决定是否画框。keyboard 下既有组件自定 `:focus-visible` 样式原样生效、未自定的由低特异性 `:where` 兜底；pointer 下另用一条特异性高于既有自定规则的全局压制规则，把既有自定焦点框也压掉（2026-12-16 节点 1 批准，见下）。`input` / `textarea` / `select` / `[contenteditable]` 与编辑器正文不在本条范围。

本 change 把这套已经裁决的视觉口径写成可检验的规格合同，并把两个「多处手写」收敛到唯一来源。

## What Changes

1. **新增 `ui-design-system` requirement「列表游标行的统一视觉与单一来源」**：所有列表游标行由同一份共用样式来源给出 `--sel` 底色 + `inset 0 0 0 1px currentColor` 内描边，eink 前景 `--sel-text` 同源。迁入：大纲、快速打开、vault 切换器、文件树菜单、标签菜单、wikilink 候选、键位面板、harness 会话浮层持焦行，以及同属「焦点即游标」持焦列表类的 harness 模型选择 / 权限浮层持焦项；删除各面重复声明（键位面板补上描边）。常驻当前项（`.is-current`）的既有视觉不在本次改写范围；本 change 不改 hover 规则（不新增、不删除既有 `:hover` 例外）。本条只定义游标行的视觉，悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖。
2. **新增 `ui-design-system` requirement「可聚焦控件的输入来源感知焦点框」**：根元素 `data-input-source` 在捕获阶段跟随 `keydown`（keyboard）与 `pointerdown`（pointer），启动初始为 pointer。keyboard 来源下，既有组件自定 `:focus-visible` 样式（例如 2px `--accent` 描边）原样生效，未自定的可聚焦按钮类控件由低特异性 `:where(...)` 兜底显示 `1px solid currentColor`、`outline-offset: 1px`。pointer 来源下，所有可聚焦按钮类控件（含已有自定 `:focus-visible` 样式的控件，以及浮层经鼠标关闭后程序化交还焦点的触发钮）都 MUST NOT 显示焦点框：由一条特异性高于既有组件 `.x:focus-visible` 规则的全局压制规则统一 `outline: none`，**不逐条改 56 处自定声明**。文本输入类控件（`input` / `textarea` / `select` / `contenteditable`）与编辑器正文的焦点样式不变；游标行由第 1 条的游标视觉表达焦点，不叠加默认焦点框。
3. **落地形态（详见 design.md）**：`src/style.css` 建一份列表游标行的共用选择器组（唯一来源），harness 会话浮层以 `.lumir-hp-sesspop-history:focus` 接入（焦点即游标，不新增 JS 状态；已批准纳入模型选择 / 权限两个菜单）；新增 `src/input-source.ts` 追踪器并在启动早期安装一次；`src/style.css` 增加 keyboard 的 `:where` 兜底与 pointer 的高特异性全局压制规则（含 56 处自定 `:focus-visible` 的逐条扫描 / `!important` 扫描）。键盘导航逻辑、关闭路径与焦点归还目标一律不改。
4. **验收面**：`tests/visual` 的计算属性断言逐面核对游标行 `background-color` / `box-shadow` 同值、eink 前景同值；鼠标关闭会话浮层后触发钮 `outline` 为 none，键盘关闭后为 `1px currentColor`；扫描 4 个样式文件的 56 处自定 `:focus-visible`，逐条核对 pointer 下 `outline` 为 none（被压制项）、keyboard 下保持原值（既有自定样式）以及排除项不变；两个引擎（chromium 与 webkit-realua）各判一次。另加真机验收场景（`scripts/acceptance`）与反向必红实测。任何视觉基线变化须 Alex 过目后才更新。

## Non-goals

- **不定义悬停与游标的关系**：本条只定义游标行的视觉，悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖。本 change 不改 hover 规则（不新增、不删除既有 `:hover` 例外），也不改 `toc-outline` / `vault-workspace` 的悬停条文（另一 change `popup-nav-pointer-cursor-dec16` 处理该主题）。
- **不改键盘导航逻辑、关闭路径与焦点归还目标**：`closeSessPop` 仍把焦点交还会话名钮；不新增或删除快捷键，不改浮层打开 / 关闭顺序。
- **不逐条改写既有组件自定 `:focus-visible` 规则**：按 2026-12-16 节点 1 裁决，用一条 pointer 来源的全局压制规则把既有自定焦点框压掉（keyboard 下原样保留），不改写那 56 处声明本身。只用于显形 / 提色、不画焦点框的非 `outline` `:focus-visible` 声明不属本条的压制对象。
- **不改文本输入类控件**（`input` / `textarea` / `select` / `contenteditable`）与编辑器正文的焦点样式，也不改编辑器正文的焦点 / 光标呈现。
- 不改常驻当前项（`.is-current`）、禁用态、布局、间距、圆角、字号、字重、过渡时长、浮层位置与宽度；不新增 token、色值或主题。
- 不解决指针悬停与游标关系的语义——该主题由各浮层规格与 `keymap-commands` 统一导航合同管辖（`popup-nav-pointer-cursor-dec16`）。
- 不新增 AI / harness 模型可调用的能力。

## Impact

- **影响的 specs**：仅 `ui-design-system`，`## ADDED Requirements` 两条：「列表游标行的统一视觉与单一来源」「可聚焦控件的输入来源感知焦点框」。不 MODIFIED 任何 living requirement；不碰 `toc-outline`、`vault-workspace`、`harness` 的既有条文。
- **与其他 change 的关系**：按 lead 2026-12-16 裁定，本 change 的 `ui-design-system`「列表游标行的统一视觉与单一来源」不对悬停作任何承诺（已删去 hover 不变句与「悬停结果不改写」场景，改为「本条只定义游标行的视觉，悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖」）。`popup-nav-pointer-cursor-dec16` 改的是 `keymap-commands` / `toc-outline` / `vault-workspace` 的三条 requirement；本 change 只 `ADDED` `ui-design-system` 的两条，不 MODIFIED 它们的任何 requirement，**没有 requirement 重叠，不构成有序链**，可并行、归档先后互不约束；对方原先把 `ui-design-system` 列为条件性后置 MODIFIED 的前提（我方写有 hover 不变句）已不存在，无需再改本条 requirement。实现层两案可能触及 `src/style.css` 的同一批块（它删除行级 `:hover` 与旧例外，本 change 迁走游标行声明），合入时按真实文件冲突协调，不产生规格基线依赖。
- **影响的代码**：`src/style.css`（游标行共用来源 + keyboard `:where` 兜底 + pointer 高特异性全局压制）、`src/harness-panel.css`（删掉与共用来源重复的声明，若有）、新增 `src/input-source.ts`、`src/main.ts` 的启动安装；不改 `src/harness-panel.ts` 的导航 / 关闭 / 焦点归还逻辑，也不逐条改写 4 个样式文件里的既有 `:focus-visible` 声明。
- **影响的测试**：新增 / 扩展 `tests/visual/scenes/` 的计算属性矩阵场景（并登记 `webkit-realua`），新增 `tests/unit/input-source.test.ts`，并新增对 4 个样式文件 56 处自定 `:focus-visible` 的逐条扫描断言（pointer / keyboard 两态 + `!important` 扫描）；`scripts/acceptance` 新增真机场景（若现有套件没有读取计算样式的动作，按 `layoutProbe` / `quoteProbe` 的只读 dev-only 探针先例补一个只读样式探针）。元素级 / 整页视觉基线可能因新增描边与焦点样式变化，须 Alex 过目后更新。
- **关联约束**：`docs/specs/design-tokens-v1.md` 的 token 收敛纪律（零新色值 / 零新 token；沿用既有 `--sel` / `--sel-text` / `currentColor`）；`REVIEW.md`「同一语义两处真源」条；`[rendering-defect-contract-first.md](../../../docs/process/rendering-defect-contract-first.md)`（先立不变量与断言，不做只补单一案例的补丁）；[tests/visual/README.md](../../../../tests/visual/README.md) 的 Guards 与基线纪律。不触及性能合同与不改写源文件铁律。

## 节点 1：提案评审（2026-12-16 已批准）

Alex 2026-12-16 原话：「按建议，批准。」（经 lead 转述）批准的是本 proposal 在节点 1 送裁的四点建议；以下为最终取舍：

1. **既有组件自定 `:focus-visible` 样式一并收编，但不逐条改 56 处。** 加一条全局压制规则：`:root[data-input-source="pointer"]` 下，按钮类可聚焦控件（排除 `input` / `textarea` / `select` / `[contenteditable]` 与编辑器正文）的 `:focus-visible` 一律 `outline: none`，即既有自定焦点框（如 2px `--accent`）也被压掉；该规则的特异性必须高于既有组件 `.x:focus-visible` 规则（design §4.2 写清选择器与特异性论证，并给出 `!important` 等压不住的例外的全量扫描处理）。`data-input-source="keyboard"` 下既有自定样式原样生效，未自定的走 `:where` 兜底 `1px solid currentColor`。
2. **纳入 harness 的模型选择 / 权限两个持焦菜单**：三个「焦点即游标」菜单共用同一游标行来源（裁决点 2 采纳「纳入」）。
3. **保留破坏性菜单项 `.ft-menu-item.is-danger.is-active` 的 `--danger-tint` 底色例外**（只统一描边与 eink 前景）。
4. **视觉基线更新维持人肉裁决**：任何 `tests/visual/baselines/**` 变化须 Alex 过目后才 `--update` 提交。

## 节点 2：归档记录

机器 + 独立评审放行（`docs/process/openspec-workflow.md`「节点 2」五要件）。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `377e0fae`（实现 tip `3886a7c0`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | `4b8b86d9` 上 `scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（`.local/missions/unify-selection-focus-style-dec16/gate-quick-r2.log`）；`scripts/gate.sh visual` → `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0（`.local/missions/unify-selection-focus-style-dec16/gate-visual-r2.log`） |
| native PASS | 是 | 场景 `1303-session-pop-focus-style-dec16` 1/1 PASS；`.local/acceptance/2026-12-16/1303-session-pop-focus-style-dec16/status.txt` = `PASS` |
| archived | 是 | 归档提交 `d3ba4f54`；`--archived` PASS（`openspec-archive-check: PASS（openspec/changes/archive/2026-12-16-unify-selection-focus-style-dec16：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`） |

### 归档前

1. **方案已批准**：节点 1 Alex 2026-12-16「按建议，批准。」（proposal「节点 1」段）；实现期无静默扩 scope；顺带修复 `60f3900d`（验收起跑自检的安装版提示改指 `--pause-installed`，非本 change 功能面）已记入归档报告。
2. **独立评审 clean / merge**：review-style `review-r2` clean / merge，评审 tip `3886a7c0`，`.local/reviews/unify-selection-focus-style-dec16/review-r2.md`；r1 not-clean / revise（tip `dccca985`，`.local/reviews/unify-selection-focus-style-dec16/review-r1.md`）的两个 P2 已修。自门禁 tip `4b8b86d9` 到评审 tip `3886a7c0` 只改 tasks.md；合并 `377e0fae` 未改本 change 内容。
3. **tasks**：29/29 全勾（5.6 由本记录勾选），无放弃项。
4. **门禁与真机**：见上表 machine PASS / native PASS 两行（门禁读数在 `4b8b86d9`，其后到评审 tip 只改 tasks.md；基线更新 `43841411` 经 Alex 2026-12-16「更新。」过目）。
5. **规格对账（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS（扫过 5 份 delta，5 条 MODIFIED，对比 136 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`，退出码 0；`docs/backlog.md` 归档跟踪队列有且仅有一条 `unify-selection-focus-style-dec16` 条目。

遗留 P3（不阻塞归档；已在 `docs/backlog.md` 待修 findings 登记）：
- P3-a：`src/input-source.ts:23` 的修饰键清单不含 CapsLock / Fn / AltGraph；macOS WKWebView 上单按这几个键会把 `data-input-source` 切成 keyboard，只让已持焦按钮冒出 1px 框（review-r2 P3-a）。
- P3-b：「非交互持焦容器」场景 pointer 一侧没有单独视觉断言；由 pointer 侧 `:where` 规则的 `[tabindex]` 成员兜住（`src/style.css:3976`），低风险（review-r2 P3-b）。

### 归档后

- 归档提交 `d3ba4f54`；`openspec archive` 实际输出：`Task status: ✓ Complete`、`ui-design-system: update`、`+ 2 added`、`Totals: + 2, ~ 0, - 0, → 0`、`Specs updated successfully.`、`Change 'unify-selection-focus-style-dec16' archived as '2026-12-16-unify-selection-focus-style-dec16'.`
- 修链：`openspec-archive: 归档后修链 5 处（扫过 4 篇 Markdown / 5 条相对链接）`；`openspec-links: PASS（校验 785 条相对链接，全部可达）`。逐条：
  - design.md:9：`../../../AGENTS.md` → `../../../../AGENTS.md`
  - design.md:152：`../../../tests/visual/README.md` → `../../../../tests/visual/README.md`
  - design.md:158：`../../../tests/visual/README.md` → `../../../../tests/visual/README.md`
  - proposal.md:9：`../../../src/harness-panel.ts` → `../../../../src/harness-panel.ts`
  - proposal.md:46：`../../../tests/visual/README.md` → `../../../../tests/visual/README.md`
- lumir skill：`openspec-archive: lumir skill 无变化`（`src-tauri/src/harness/skills/lumir/` 无 diff）。
- `--archived unify-selection-focus-style-dec16`（2026-12-16）：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-16-unify-selection-focus-style-dec16：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`，退出码 0。
