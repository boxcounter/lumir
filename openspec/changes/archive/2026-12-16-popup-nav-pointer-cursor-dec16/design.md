# Design: popup-nav-pointer-cursor-dec16

## 1. 现状与证据

- **统一导航合同**（`openspec/specs/keymap-commands/spec.md` 的「浮层的统一导航合同」）只规定了键盘导航、关闭、焦点、组合期、键位提示与共用 helper；没有指针接管条款。登记的持焦列表类共 10 条（`src/popup-registry.ts`）：`quick-open`、`bindings-panel`、`toc`、`vault-switcher`、`tab-menu`、`tree-menu`、`link-menu`、`harness-sel-pop`、`harness-perm-pop`、`harness-sess-pop`。
- **逐表面补丁**：`openspec/specs/toc-outline/spec.md:494-495` 与 `openspec/specs/vault-workspace/spec.md:840` 各写「指针悬停游标行 MUST NOT 移除该行的游标标记」；`vault-workspace/spec.md:946-949` 还有一个「指针悬停不清掉游标」场景。
- **样式例外**：`src/style.css:3083-3085` `.lumir-toc-item.is-active:hover` 与 `:3303-3305` `.vault-row.is-active:hover` 是上述口径的实现补丁；行级 hover 底色另见 `.lumir-toc-item:hover` / `.lumir-qo-item:hover`（`:3077-3080`）、`.vault-row:hover`（`:3298-3300`）、`.ft-menu-item:hover` / `.tab-menu-item:hover`（`:3561-3564`）、`.lumir-link-menu-item:hover`（`:3920-3924` 与 eink 镜像 `:3933-3941`）、`.lumir-bindings-row:hover`（`:2389-2390`），以及 `src/harness-panel.css` 的 `.lumir-hp-sesspop-item:hover`（`:317`）、`.lumir-hp-selpop-item:hover`（`:1684-1687`）、`.lumir-hp-permpop-item:hover`（`:1830-1833`）。
- **Quick Open 的口径漂移**：`.lumir-qo-item.is-active` 与 `.lumir-qo-item:hover` 同特异性，hover 规则声明更晚（`src/style.css:3070-3080`），所以游标行悬停会丢掉 `--sel` 底色；非游标行悬停又会亮 `--hover`——同时出现两个「像选中」的行，且与 TOC / vault 的现行口径不一致。
- **link-menu 用 `mouseenter` 改游标**（`src/link-menu.ts:222`）：目标一进入就换游标，不区分指针是否真实移动；没有打开时静止指针 / 重排后同坐标事件的防护。
- **harness Skill 候选是现成先例**：`src/harness-panel.ts:5532-5535` 记录上一次指针坐标，`:5652-5666` 只认 `mousemove` 且 `clientX/Y` 相对上次变化；`openspec/specs/harness/spec.md:5070-5071` 写「方向键 / `⌃N` / `⌃P` 与指针真实移动只负责改变游标」「揭示滚动把另一行搬到静止指针下面 MUST NOT 改动游标」。`docs/specs/selector-contract.md` C4 表（`:114`）也已有「指针真实移动 → 跟随到指针下的行」。
- **既有测试仍按旧口径命名**：`tests/visual/scenes/selector-aria-ime-nov25.spec.ts` 的「大纲：……hover 不清掉游标标记」与「vault：……hover 不清掉游标」两处会因新合同重写；它们所断言的「悬停游标行底色不变」在新口径下仍成立（指针移到当前游标行不改变游标），但断言意图与名称要改成指针列断言。
- **专项合同 C6 的旧假设**：`docs/specs/selector-contract.md:138-147` 写「hover 不抹掉标记」「悬停底色与游标底色叠加时，游标标记的线宽 / 描边 MUST 保留」。单一游标落地后，行级 hover 不再是第二个标记；实现期同步这句话（映射见 §4）。
- **与同批样式 change 的关系（lead 2026-12-16 裁定）**：`unify-selection-focus-style-dec16` 只 ADDED `ui-design-system` 两条新 requirement，与本 change 三条无 requirement 级重叠，不构成有序链；其 `ui-design-system` 条只定义游标行视觉，悬停关系交给浮层规格与统一导航合同（draft-style 按裁定删掉 hover 不变承诺），本 change 不追加 `ui-design-system` delta。实现时建议样式 change 先合，见 §6。

## 2. 行为语义

### 2.1 单一标记

列表里唯一「当前行」标记是游标。指针真实移动即把游标移到指针所在行，与键盘移动写入同一份状态：`is-active` / `aria-selected` / `aria-activedescendant` 同步；「焦点即游标」的菜单（harness 三个菜单）同时把 DOM 焦点移到该项。`Enter` 因此永远作用于当前看得见的那一行。旧的 `is-current` / `aria-current`（TOC 当前段、vault 当前 vault）是「身份」标记，不是游标，保留不动（既有「游标与当前段 / 当前 vault 的属性分离」场景不变）。

### 2.2 「指针真实移动」的判据

- 只监听 `mousemove`（与 harness Skill 先例一致）；**不**监听 `mouseenter` / `mouseover`，因为它们会在 DOM 重建 / 滚动把新行放到静止指针下时触发。
- 判据是坐标，不是事件目标：事件坐标相对「已知的上一指针坐标」发生变化才算真实移动（`clientX` / `clientY` 均与上次相同 → 忽略）。WKWebView 在滚动 / 重排后会对静止指针补发**同坐标** `mousemove`；Chromium 不一定补发，所以两条引擎都要有该判据的测试。
- **坐标基线来源**：`src/popup-nav.ts` 持有一份全应用唯一的指针位置跟踪（应用装配时安装一次，随 `bindPopupNav` 的使用自然覆盖浮层内外）。浮层打开时已有基线 → 静止指针在行上不改变游标，同坐标补发事件被忽略；没有任何已知坐标（应用启动后指针没动过）时，第一拍只建立基线、不改游标。基线**不**在浮层绑定时只写一次（绑定时可能是应用早期，坐标会陈旧）。
- 实现顺序须保证同一次坐标变化只被读一次：浮层上的 `mousemove` 先用「当前已知坐标」比较，再由全局监听写回新坐标（或等价地，由一个跟踪器对当前浮层单次分派）。不要让全局捕获监听先写坐标、浮层再比较，否则每次真实移动都会变成同坐标而永不接管。
- 指针移动只改游标：MUST NOT 触发 click / `accept` / 关闭浮层，MUST NOT 移动编辑器光标或改动文档；目标行索引与当前游标相同（含在同一行内移动）时是无操作，不调 `setCursor`（也不触发 `beforeMove`，因此不会误取消 vault 确认态）。

### 2.3 打开瞬间：静止指针不跳

浮层由键盘打开时，指针可能早已静止在将要覆盖的行上。没有真实坐标变化就没有指针接管：初态仍按登记（`first` 或 `marker`：TOC 当前段、vault 当前项等）。即使引擎在出现 / 重排后补发一条同坐标 `mousemove`，坐标没变 → 忽略。只有打开后坐标真的变了（用户移动指针）才接管。

### 2.4 键盘 / 揭示滚动与静止指针

`↑` / `↓` / `⌃N` / `⌃P` 或滚轮使 `scrollTop` 改变、重排把另一行搬到静止指针下面时，指针坐标没变 → 游标不动。该静止指针所在行也不能因为 CSS `:hover` 再亮起（见 §2.7）。这与既有 C3「用户手动滚开后游标可暂时在带外」「跨拍窗口里用户滚动优先」相容，不引入自动把游标拉回指针下的行为。

### 2.5 筛选输入、IME 与查询刷新

- 四个带筛选输入框的持焦列表类（`quick-open`、`bindings-panel`、`toc`、`vault-switcher`）在 `input` / 查询变化后仍按各自既有规则刷新结果并摆放游标（TOC 的「首条命中 / 全量态起点（当前段）」、vault 的「当前项 / 首条命中」、Quick Open 的判决行 / 首条候选等——各能力自己的 living spec 是规则真源，本 change 不重述、不改）。这次摆放是查询事件不是指针事件：指针即使在列表行上静止，也不得覆盖查询刷新后的游标。
- 查询刷新后，只有下一次**坐标变化**的 `mousemove` 才把游标交给指针；之后的查询变化再按查询规则重排，如此往复。
- 输入法组合期：既有「组合期不刷新结果集、键盘导航不让路即不消费」不变；指针不是输入法按键，`mousemove` 没有组合态，按 §2.2 的坐标判据接管（不触碰输入框文本、选区或组合会话）。组合结束后的唯一一次刷新仍按最终查询串摆放游标。**节点 1 已于 2026-12-16 批准此项**（见 proposal「节点 1：已批准」第 2 点）。

### 2.6 哪些行可以接管

- 指针在一条可进入游标空间的行上才接管。被 `enabled` 跳过的禁用项（如 harness 菜单当前不支持的档位 / 模型）、分隔线、空态行、标题、列表外的输入框 / 提示行 → 忽略，游标不动。
- `vault-switcher` 的 `aria-disabled` 失效行按 vault 既有口径**仍属键盘游标空间**（`↑↓` 可达，`Enter` 走重定位），所以指针移到失效行上照常接管；不能把 `aria-disabled` 当 `disabled` 过滤掉。
- 指针移出可接管行到空白 / 非行区域不改游标；移回某行若坐标再次变化则接管。

### 2.7 样式：行级 `:hover` 底色不再保留

**最终决定：持焦列表类的列表行删除全部行级 `:hover` 底色及两条 `is-active:hover` 例外；行内可交互件（vault 行的删除钮、会话行删除钮、`+ 新会话` 等）保留自己的 `:hover`。** 理由：

1. 指针真实移动后，悬停行就是游标行，行级 hover 永远只与游标重合，不再提供独立信息；
2. 指针静止时（打开瞬间 / 键盘滚动 / 滚轮滚动），新行可以落到静止指针下并命中 `:hover`——保留它就等于留了一个假的第二标记，正好回到本 change 要消除的「两标记」问题；
3. 删掉全部行级 hover 后，TOC / vault 的 `is-active:hover` 补丁没有存在理由，随实现删除；Quick Open 的悬停盖游标问题自然消失。

本 change 不重新定义游标 / 焦点行的颜色、描边或焦点环（那是 `unify-selection-focus-style-dec16` 的面）；`.is-active` 等既有游标样式原样保留，`is-current` / `aria-current` 身份样式不动。

### 2.8 既有交互不变

- **点击路径**：真实指针移动不产生 `click` / `mousedown`；行点击仍按既有路径执行。点击整行与按键 `Enter` 仍作用于同一份游标状态（现状已合并，未改）。
- **vault 删除确认态**：点 × 进入的两步确认、确认态唯一、取消钮、`Esc` 第一次取消确认等全部不变。既有的「游标移动或查询变化 SHALL 取消确认」继续成立：指针移到**另一条**可接管行 → 先执行 `beforeMove`（取消确认）再移游标；指针在同一条当前行内移动（→ 按钮之间）→ 游标没变，不取消确认。静止指针 + 滚动不改游标，也不取消确认。
- **焦点即游标的 harness 菜单**：指针移动改游标等于把 DOM 焦点移到该项；`bindFocusLeave` 只在焦点落到浮层外时关闭，`relatedTarget` 仍在浮层内（落到另一项）不算离开，浮层保持打开。`mousedown` / 点击项语义不变。
- **`link-menu`**：删掉 `mouseenter` 改游标，接入统一指针接管；打开时指针已经停在某菜单项上不再自动切到它；点击 / `Tab` / `Esc` / `⌃G` 等不变。
- **`Tab`、`Esc` / `⌃G`、焦点归还、键盘导航、组合期键盘准入、键位提示**：逐字沿用现行「浮层的统一导航合同」，不改。

## 3. 共用实现

1. **`src/popup-nav.ts` 新增指针接管**：扩展 `PopupNavSpec`（或并列但同址导出的装配）增加「指针目标 → 游标索引」的回调；`bindPopupNav` 在其存在时给 host 挂 `mousemove`（与 `keydown` 同一清理函数里卸掉）。回调只负责把事件目标映射到该浮层当前游标空间的索引（不可接管返回 `null`），复用各浮层自己的行集合 / `enabled` 判定，**不得**另写第二套下标逻辑；坐标比较、同坐标忽略、基线、`beforeMove` 与 `setCursor` 的调用顺序全部在 helper 里一份实现。
2. **全局坐标跟踪**：应用装配调用 `src/popup-nav.ts` 的一次性跟踪器安装（单一 window 监听，passive），在浮层打开前就开始记录坐标；没有基线时首拍只建基线。说明：如果只在浮层 host 上记坐标，键盘打开 + 之前指针从未在 host 上移动时会拿不到基线，从而无法区分「打开后补发的同坐标事件」与真实移动——所以基线必须来自全局跟踪。
3. **10 条持焦列表类接入**：`quick-open`、`bindings-panel`、`toc`、`vault-switcher`、`tab-menu`、`tree-menu`、`link-menu`、`harness-sel-pop`、`harness-perm-pop`、`harness-sess-pop`。前 8 条经 `bindPopupNav`；`link-menu` 删 `mouseenter`；harness 三个菜单经 `bindMenuCursor` 的 `setCursor`（focus 项）不变，指针接管回调按 `menuCursorItems(pop, selector)` 的过滤后数组映射。`vault-switcher` 的确认态取消走既有 `beforeMove`；`quick-open` / `toc` / `vault-switcher` / `bindings-panel` 的行查找沿用各自筛选结果的行集合。
4. **harness Skill 候选先例并入 helper 的边界**：把 `src/harness-panel.ts:5532-5535, 5652-5666` 的「上一次坐标 + 同坐标忽略」判据抽成 `src/popup-nav.ts` 的共用原子函数（例如 `pointerMoved(prev, event)` / 一个小的 `pointerMoveGate`），harness Skill 候选改调它，**行为逐字不变**；不把候选类整类迁进 `bindPopupNav` 的持焦列表装配，也不给 `link-suggest` 新增指针接管（它当前没有指针改游标路径；候选类的整体指针口径另议）。这样「真实移动」的判据只有一份。
5. **登记表门禁**（`tests/unit/popup-nav-registry.test.ts`）：在现有双向对账上新增——每个 `kind: list` 的模块必须接入指针接管 helper（登记 `markers` / 源码标记可核对），不得含手写的行级 `mousemove` / `mouseenter` / `mouseover` 游标改派；新浮层漏接入、或把指针逻辑写回浮层模块，判红。候选类 / 非列表类不强求。每条新判据配反向输入（删掉某条接入、换回 `mouseenter` 等必须判红）。
6. **样式删除清单**：`src/style.css` 的 `.lumir-toc-item:hover`、`.lumir-qo-item:hover`、`.lumir-toc-item.is-active:hover`、`.vault-row:hover`、`.vault-row.is-active:hover`、`.ft-menu-item:hover` / `.tab-menu-item:hover` 规则、`.lumir-link-menu-item:hover`（含 eink 镜像里 hover 选择器，保留 `.is-current`）、`.lumir-bindings-row:hover`；`src/harness-panel.css` 的 `.lumir-hp-selpop-item:hover`、`.lumir-hp-permpop-item:hover`、`.lumir-hp-sesspop-item:hover` 及 eink / disabled 镜像选择器中仅 hover 的部分。保留 `.vault-row-del:hover`、`.lumir-hp-sesspop-del:hover`、`.lumir-hp-sesspop-confirm-no:hover`、`.vault-add:hover`、`.lumir-hp-sesspop-confirm-*`、`.lumir-link-menu-hint` / `.is-current` 等内嵌操作钮与现行游标样式；不动其他区域。

## 4. 文档同步（实现期，不在 OpenSpec delta）

- `docs/specs/selector-contract.md` C6 改两句：不再把「hover 下标记仍可辨 / 悬停底色叠加」当独立要求，改为「列表只有一个游标标记；指针真实移动接管游标、静止指针不夺游标见 `keymap-commands` 的统一导航合同」；保留 band / bar 两个既有视觉变体与「eink 靠线宽 / 明度」「当前项与游标可区分」。C4 的指针行已经与新合同一致，不改。
- `tests/visual/scenes/selector-aria-ime-nov25.spec.ts` 的两条旧 hover 用例与「hover 不清掉游标」标题改成新口径；注意「游标行仍保留选中底色」的断言可留，但理由改为「与键盘移动同一份游标状态」。

## 5. 验收设计与反向必红

- **单测**（`tests/unit/popup-nav.test.ts`）：`pointerMoved` / 指针接管装配的表驱动——同坐标 `mousemove` 忽略、`mouseenter` / `mouseover` 不注册、坐标变化接管、首拍无基线只建基线、行索引未变不调 `beforeMove` / `setCursor`、禁用 / 非 option / 非行区不改、卸载清理；指针移动不触发 accept。反向必红：去掉同坐标守卫 → 静止指针用例红；改成 mouseenter → 打开/滚动用例红；去掉「同 index 不调 beforeMove」→ vault 确认态用例红。
- **登记表单测**（`tests/unit/popup-nav-registry.test.ts`）：列表类必须接入指针 helper、不得手写行级指针改游标；用变异输入逐条判红。
- **视觉矩阵**（`tests/visual/scenes/popup-nav-matrix.spec.ts` + `popup-nav-openers.ts`）：在现有遍历登记表的矩阵上为每个 `kind: list` 增加「指针列」：真实 `page.mouse.move` 到另一条可接管行 → 游标移至该行（ARIA / 焦点为 oracle），浮层仍开且未执行主动作；打开前把指针预置在行上 + 同坐标 `mousemove` → 初态不跳；加长合成 fixture 到溢出，键盘导航 / 揭示滚动 / `wheel` 把另一行搬到静止指针下 + 同坐标合成 `mousemove` → 游标不改、非游标行计算背景不是 `--hover`；四个带筛选框的条目键入查询后静止指针不夺回游标，再真实移动才接管；禁用 / 非行区不改；harness 三个焦点即游标菜单还断言焦点移动且不关闭。oracle 只读 ARIA、`document.activeElement` 与计算样式（不读实现类名）。
- **真机验收**：新增 `scripts/acceptance/scenarios/945-popup-pointer-cursor-dec16.md`（撞号顺延）用真实 WKWebView 与真实指针动作覆盖：指针真实移动后 Enter 作用于指针所在行；打开时静止指针不跳初态；键盘 / 揭示滚动把另一行搬到静止指针下不改游标（含补发同坐标 `mousemove`）；筛选输入时静止指针不夺回；删除确认 / 两步确认 / `Tab` / `Esc` / `⌃G` 不变。每条场景按 `scripts/acceptance/README.md` 的断言与反向必红实测走；证据落 `.local/acceptance/...`。
- **回扫**：全仓搜 `hover()`、`is-active:hover`、`--hover` 与旧场景名，把 `selector-aria-ime-nov25.spec.ts` 等旧口径期望改准；新增 / 修改的断言逐条反向必红，两次读数进证据。
- **门禁**：`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`、`bash scripts/docs-check.sh`（含 `openspec-archive-check` 门禁模式）、`scripts/gate.sh quick`；动 `src/style.css` / `src/**` 后本地 `scripts/gate.sh visual` 全绿。视觉基线若有变化按 `tests/visual/README.md` 由 Alex 过目后更新（`git log -1 -- <png>` 核对整页基线）。

## 6. 依赖与协作

- **与 `unify-selection-focus-style-dec16` 的关系**：无 requirement 级重叠，不构成有序链，没有 delta 基线依赖。lead 2026-12-16 裁定：`ui-design-system` 那条只定义游标行视觉，悬停关系交给浮层规格与本 change 的统一导航合同；draft-style 删掉「hover 计算结果原样有效 / 悬停结果不改写」的承诺，本 change 不追加 `ui-design-system` delta。**实现顺序建议：样式 change 先合**——它把游标行样式迁到共用来源；本 change 之后删除 `src/style.css` 行级 `:hover` 与游标行 `:hover` 例外规则时，删除点以合并后的文件为准（规则届时已迁到共用来源）。两条可能触及 `src/style.css` 同一批选择器，合并前按真实文件冲突协调。
- 本 change 不改 living spec 内容（`openspec/specs/**`）；`vault-workspace` 的 RENAMED → REMOVED → ADDED 桥接是 OpenSpec 1.12 删场景的唯一可行写法（沿用 `rename-historical-scenarios-dec14` 的口径），归档后 requirement 位置移到文件末。

## 7. 风险与已裁定边界

- `:hover` 删除会让「刚把指针移到某行、但接管事件尚未进入浮层时的瞬时反馈」消失；接管生效后该行已经是游标行，有 `--sel` 样式，因此没有功能缺口。**节点 1 已批准彻底删除行级 `:hover` 底色**（只保留行内操作钮的 hover），见 proposal「节点 1：已批准」第 1 点。
- 输入法组合期指针接管、候选类边界已由节点 1（2026-12-16）按本稿默认落定，见 proposal「节点 1：已批准」；与样式 change 的实现先后见 §6（样式 change 先合）。
- WKWebView 同坐标补发 `mousemove` 是 Skill 候选实测过的行为；列表浮层要在真机验收里重复验证，不能只靠 Chromium。

## 8. 实现记录（2026-12-16）

- 共用块 `:where` 还原：`.lumir-qo-item.is-active` 已还原为普通选择器（快速打开行级 :hover 已删）。`.lumir-link-suggest-item` 的 `:where(...).is-active` **不还原**：wikilink 候选不在指针接管范围，其 `.lumir-link-suggest-item:hover` 保留，`:where` 降特异度仍是保住「悬停压过游标」旧结果的手段。
- 指针基线用事件级判定缓存（WeakMap），全局捕获监听先写坐标、浮层监听读同一判定。vault 按行外壳 `.vault-row-wrap` 映射，指针走到行内 × 钮仍算在该行上。
- 未做：长列表真滚动夹具（矩阵用同坐标合成 mousemove + 键盘移动游标复现「静止指针下换行」）。
