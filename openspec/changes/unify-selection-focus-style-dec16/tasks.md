# Tasks: unify-selection-focus-style-dec16

> 节点 1 已于 2026-12-16 批准（Alex 原话「按建议，批准。」）。每组按「先写断言、实测反向必红，再改样式」排序。

## 1. 先写合同的机器断言

- [x] 1.1 新增 / 扩展视觉 spec（如 `tests/visual/scenes/selection-focus-style-dec16.spec.ts`；若并入既有同合同 spec，在文件头写明理由），按 `tests/visual/README.md` 在文件头声明 `// Guards: openspec:ui-design-system/列表游标行的统一视觉与单一来源` 与 `// Guards: openspec:ui-design-system/可聚焦控件的输入来源感知焦点框`
- [x] 1.2 逐面计算属性矩阵：打开大纲 / 快速打开 / vault 切换器 / 文件树菜单 / 标签菜单 / wikilink 候选 / 键位面板 / harness 会话浮层与已批准纳入的模型选择 / 权限浮层，移动游标后读 `getComputedStyle` 的 `backgroundColor` / `boxShadow` / `color`，断言逐面同值并等于 `var(--sel)` / `inset 0 0 0 1px currentColor` / eink `var(--sel-text)` 的解析值（只读计算值，不读实现类名）
- [x] 1.3 会话名钮焦点框断言：鼠标点开并鼠标关闭会话浮层后，焦点在 `.lumir-hp-session` 且计算 `outline-style: none`；键盘打开后 `Esc` 关闭，焦点在该钮且 `outline: 1px solid currentColor`、`outline-offset: 1px`；再覆盖「键盘聚焦 → pointerdown → Tab 重新键盘聚焦」的来源切换，以及游标行不叠加默认焦点框（`outline-style: none`）
- [x] 1.4 范围边界断言：`input` / `textarea` / `select` / `contenteditable` 与编辑器正文的计算焦点样式不变；已有自定 `:focus-visible` 样式的按钮（如 2px `--accent`）在 keyboard 下保持原值、在 pointer 下被全局压制为 `outline: none`；未自定样式的按钮 keyboard 为 `1px solid currentColor`
- [x] 1.5 把新 spec 加进 `tests/visual/playwright.config.ts` 的 `webkit-realua` `testMatch`；chromium 与 webkit-realua 两个 project 各跑一次（缺陷现场是 WKWebView 的 `:focus-visible` 启发式）
- [x] 1.6 新增 / 修改的每条断言逐条做反向必红实测：改坏游标底色 / 去掉共享描边 / 把 pointer 态 outline 改回 UA 默认 / 删掉或降低高特异性 pointer 压制规则（自定 2px 描边在 pointer 下应重现则判红）/ 把键盘态改成 none / 改掉 eink 前景等；实测判红后恢复判绿，两次读数落 `.local/` 证据
  - 备注（2026-12-16）：变异读数 `.local/missions/unify-selection-focus-style-dec16/mut{,2}/`（m1 游标底色 / m2 去描边 / m3 去 pointer 高特异性压制 / m4 键盘态 none / m5 eink 前景 / m7 排除面失效 / m8 不装追踪器 / m9 danger 底色丢失 / m10 单测来源互换 均判红，恢复后绿）。**finding**：m6「只删 pointer 来源的低特异性 `:where` outline: none」在 chromium / webkit-realua 下不判红——Playwright 两引擎对 pointer 后的程序化聚焦不命中 `:focus-visible` 时也不画 UA 焦点环，而命中时由高特异性压制规则兜住，故该条 `:where` 在这两个引擎里是冗余防线；真机 WKWebView 的 `:focus` 非 `:focus-visible` UA 环形态未单独实测，保留规则不删。
- [x] 1.7 新增 `tests/unit/input-source.test.ts`：`keydown` → keyboard、`pointerdown` → pointer、启动初始 pointer、安装幂等 / dispose、不移动焦点与选区
- [x] 1.8 扫描 4 个样式文件 56 处自定 `:focus-visible`（去注释后 34 组规则 / 53 个选择器，按 design §4.2 的清单），逐条在视觉 / 计算属性断言里核对：被压制的 36 个选择器在 pointer 下 `outline-style: none`、keyboard 下保持原值；11 个排除选择器（input / textarea / select / contenteditable / 编辑器正文）两态均保持原值；6 个仅显形 / 提色选择器记录其非 `outline` 声明不受影响；`!important` 扫描为 0，若新增即判红并按 design §4.2 的例外处理回归

## 2. 列表游标行的单一来源

- [x] 2.1 在 `src/style.css` 建列表游标行唯一共用来源（design §3 的逗号选择器组）：`background: var(--sel)` + `box-shadow: inset 0 0 0 1px currentColor`；同一来源给 eink 前景 `var(--sel-text)`（含 vault 行的既有子元素清单与会话行的时间读数）；删除各面原有重复规则，键位面板补上描边
  - 备注：快速打开 / wikilink 候选用 `:where` 降特异度以保持迁移前悬停结果（design §3.5 偏差记录，lead 已接受）。
- [x] 2.2 把 harness 会话浮层持焦行 `.lumir-hp-sesspop-history:focus` 接入同一来源（焦点即游标，不加 JS 状态、不改 `focusMenuCursor` / `bindMenuCursor`），并按 2026-12-16 节点 1 裁决一并接入 `.lumir-hp-selpop-item:focus` / `.lumir-hp-permpop-item:focus`
- [x] 2.3 游标行不叠加全局默认焦点框（共用来源带 `outline: none` 或等效）；核对 `:focus` 游标与 `.is-current` 共存时游标底色胜出、当前项的 ✓ / 字重标记保留；`.is-current` 单独出现时视觉不变
- [x] 2.4 本 change 不改 hover 规则（不新增、不删除既有 `:hover` 例外）；悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖（另一 change `popup-nav-pointer-cursor-dec16`）；不写 hover 结果不变的断言
- [x] 2.5 按 2026-12-16 节点 1 裁决保留 `.ft-menu-item.is-danger.is-active` 的 `--danger-tint` 底色例外（只共享描边与 eink 前景）

## 3. 输入来源追踪与全局焦点框兜底

- [x] 3.1 新增 `src/input-source.ts`：window 捕获阶段监听 `keydown`（→ keyboard）与 `pointerdown`（→ pointer），写 `:root` 的 `data-input-source`；启动初始化为 pointer；不 preventDefault / stopPropagation，不移动焦点 / 选区；可注入 target 并返回 dispose；在 `src/boot.ts` 或 `src/main.ts` 最早入口安装一次
- [x] 3.2 在 `src/style.css` 加全局规则：keyboard 来源下 `:where(...)` 低特异性兜底（未自定样式的可聚焦按钮类控件 → `outline: 1px solid currentColor` + `outline-offset: 1px`）；pointer 来源下加低特异性 `:where(...)` 的 `outline: none` 与一条**高特异性全局压制规则**（选择器与特异性论证见 design §4.2，须高于既有最高 `(0,4,0)`，即 `(0,7,2)`），让含既有自定 `:focus-visible` 样式的所有按钮类可聚焦控件都 `outline: none`。排除 `input` / `textarea` / `select` / `contenteditable` 与 `.cm-content` 及其后代
- [x] 3.3 核对 `closeSessPop`（`src/harness-panel.ts`）的焦点归还链路：鼠标关闭（pointerdown 先记来源）→ 会话名钮无框；键盘关闭（keydown 先记来源）→ 1px currentColor 框。不改 `closeSessPop` 的焦点目标，不改键盘导航逻辑
- [x] 3.4 扫描 4 个样式文件 56 处自定 `:focus-visible`（34 组规则 / 53 个选择器）：确认高特异性压制覆盖所有非排除的 `outline` 声明选择器；确认 `!important` 为 0 处；把非 `outline` 的显形 / 提色清单按 design §4.2 登记为不属焦点框；若新增 `!important` 或未归类规则，扫描断言判红并按 design §4.2 的例外处理回归

## 4. 规格、文档与验收场景

- [x] 4.1 实现期只把 `openspec/changes/unify-selection-focus-style-dec16/specs/ui-design-system/spec.md` 的 `## ADDED Requirements` 作为规格增量；**不得**提前改 `openspec/specs/**` 的 living spec，**不得**改 `toc-outline` / `vault-workspace` 的悬停条文（归档时由 `openspec archive` 并入）
- [x] 4.2 文档复核：`docs/specs/design-tokens-v1.md` 是否需要登记这两条全局视觉口径由实现评审确认（优先只引用既有 token，零新 token、零新色值；不建第二处口径来源）
- [x] 4.3 **AI 入口**：本 change 只收敛视觉呈现，不新增 harness 模型可调用的工具，也不新增用户可经对话触发的能力；capability `ui-design-system` 已在 `scripts/lumir-skill-exempt.json` 豁免（理由：界面设计令牌与规范，开发者约束，与用户操作无关），故按流程豁免、不重生成 lumir skill；归档后仍跑 `node scripts/gen-lumir-skill.mjs --check`
- [x] 4.4 **新增/更新验收场景**：在 `scripts/acceptance/scenarios/` 新增真实 WKWebView 场景（会话浮层游标行 / 焦点框）：鼠标点开并关闭后会话名钮无焦点框、键盘打开后 `Esc` 关闭为 1px currentColor、键盘开浮层时游标行是 `--sel` + 内描边且不叠默认框。若套件尚无读取计算样式的动作，按 `layoutProbe` / `quoteProbe` 的只读 dev-only 探针先例补一个只读样式探针（不改 DOM / 焦点 / 选区），同步 `COVERAGE.md` 与 `--check`，并做反向必红
  - 备注：场景 `1303-session-pop-focus-style-dec16` + 只读 dev-only 探针 `do=styleProbe`（`scripts/acceptance/{driver/style-probe-driver.mjs,lib/style-probe.mjs}`，判据单测含反向必红）；COVERAGE.md 已重生成、`--check` 通过。真机运行见 5.4。
- [x] 4.5 视觉基线：新增描边 / 输入来源焦点带来的任何 `tests/visual/baselines/**` 变化，先重截并并排过目；须 Alex 过目后才 `--update` 提交；按 `git log -1 -- <png>` 核对含该元素的整页基线一并更新，新旧截图留 `.local/`
  - 备注：Alex 2026-12-16 过目批准「更新。」，基线更新提交 43841411（首启 tips 三张 + 键位面板一张）。
- [x] 4.6 节点 1 已于 2026-12-16 批准（Alex 原话「按建议，批准。」）：按批准的最终取舍执行（全局压制收编既有自定焦点样式、纳入模型 / 权限菜单、保留 danger 底色例外、基线过目）；如实现期发现 scope 变化，回 proposal 更新并重新走节点 1

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 5.2 `bash scripts/docs-check.sh` 通过（含 Guards 解析、归档对账与内置 lumir skill 一致性）
- [x] 5.3 `scripts/gate.sh visual` 本地绿，照抄 `GATE RESULT` 原文行与退出码；`pnpm test`（含新增 tracker 单测）通过
  - 2026-12-16 lead 在 tip 4b8b86d9（danger-full-access）：`scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0；`scripts/gate.sh visual` → `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0。日志 `.local/missions/unify-selection-focus-style-dec16/gate-{quick,visual}-r2.log`。
- [x] 5.4 真机验收场景运行 PASS，证据落 `.local/acceptance/...`（场景 id + `status.txt`）
  - 1303 PASS，证据 `.local/acceptance/2026-12-16/1303-session-pop-focus-style-dec16/`（场景鼠标点击坐标修复提交 dccca985）。评审 r1 后场景追加「⌘⇧H 键盘打开 → 鼠标收起」一步，已在 fe643c6e 按新版复跑：`1/1 PASS`（日志 `.local/missions/unify-selection-focus-style-dec16/acceptance-1303-r1.log`）。
- [x] 5.5 新增 / 修改断言逐条反向必红实测记录（红 / 绿两次读数）归档到 `.local/`
- [ ] 5.6 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因