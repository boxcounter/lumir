# Tasks: popup-nav-pointer-cursor-dec16

> 节点 1 已于 2026-12-16 批准（Alex 原话：「按建议，批准。」），裁决事项见 proposal「节点 1：已批准」；实现时逐项勾选并留证据。

## 1. 开工对账与依赖

- [x] 1.1（读数：master 377e0fae 已含 unify-selection-focus-style-dec16，共用游标块在 src/style.css 末尾）与 `unify-selection-focus-style-dec16` 对账：lead 2026-12-16 已裁定两个 change 无 requirement 级重叠、不构成有序链（对方只 ADDED `ui-design-system` 两条新 requirement，且只定义游标行视觉、hover 关系交给本 change 的统一导航合同；本 change 不追加 `ui-design-system` delta）。实现顺序建议：**样式 change 先合**；开工时确认其已合并、游标行样式已迁到共用来源，本 change 删除 `src/style.css` 行级 `:hover` 与旧例外的删除点以合并后的文件为准。记录对账读数。
- [x] 1.2 复核 `src/popup-nav.ts`、`src/popup-registry.ts` 与 `tests/unit/popup-nav-registry.test.ts` 的当前实现，确认 10 条持焦列表类全部仍有登记；如果期间新增 / 改名了登记条目，一并纳入指针接管与校验。

## 2. 合同与共用实现

- [x] 2.1 `src/popup-nav.ts`：新增指针接管——坐标基线来自全应用单例指针跟踪（应用装配安装一次）；`mousemove` 坐标相对已知坐标变化才接管；`mouseenter` / `mouseover` / 同坐标 `mousemove` 不接管；无基线时首拍只建基线；`bindPopupNav` 的清理同时卸掉指针监听
- [x] 2.2 行索引映射：每个浮层提供「事件目标 → 当前游标空间索引或 `null`」的回调，复用各自行集合与 `enabled` 过滤，不写第二套下标逻辑；索引与当前游标相同（含同一行内移动）时无操作（不调 `setCursor`，不调 `beforeMove`）；不同则先 `beforeMove()` 再 `setCursor(index)`；指针移动不调 `accept`、不点击、不关闭
- [x] 2.3 10 条持焦列表类接入：`quick-open`、`bindings-panel`、`toc`、`vault-switcher`、`tab-menu`、`tree-menu`、`link-menu`、`harness-sel-pop`、`harness-perm-pop`、`harness-sess-pop`。删除 `src/link-menu.ts` 的 `mouseenter` 改游标；harness 三个「焦点即游标」菜单经 `bindMenuCursor` 的 `setCursor` 同步 DOM 焦点且浮层不被动关闭；vault 的 `aria-disabled` 失效行仍可被指针接管（它属键盘游标空间）
- [x] 2.4 既有交互边界：vault 删除确认态下指针移到另一条可接管行 → 按既有「游标移动取消确认」先取消再移游标；同一行内移动 / 静止指针滚动 → 不改游标、不取消确认；`Tab`、`Esc` / `⌃G`、焦点归还、组合期键盘准入、键位提示行、点击路径与两步确认语义不许改
- [x] 2.5 harness Skill 候选先例并入：把 `src/harness-panel.ts` 现有的「上一次坐标 + 同坐标忽略」判据换成 `src/popup-nav.ts` 的同一原子判据，行为逐字不变；候选类不纳入本 change 的指针接管强制面，`link-suggest` 不改
- [x] 2.6 样式：删除 10 条持焦列表类的行级 `:hover` 底层与 `is-active:hover` 例外（`src/style.css`：`.lumir-toc-item:hover`、`.lumir-qo-item:hover`、`.lumir-toc-item.is-active:hover`、`.vault-row:hover`、`.vault-row.is-active:hover`、`.ft-menu-item:hover` / `.tab-menu-item:hover`、`.lumir-link-menu-item:hover` 及 eink 镜像中的 hover 选择器、`.lumir-bindings-row:hover`；`src/harness-panel.css`：`.lumir-hp-selpop-item:hover`、`.lumir-hp-permpop-item:hover`、`.lumir-hp-sesspop-item:hover` 及相应 eink / disabled 镜像）；保留行内可交互件的 hover（vault 删除钮 / 会话删除钮 / 确认按钮 / 新增按钮等）与既有游标 / 当前项样式
- [x] 2.7 `docs/specs/selector-contract.md` C6 的旧 hover 措辞同步为单一游标口径并引用统一导航合同；C4 的指针行已一致不改；不动 C1–C5 / C7–C8 的语义；若样式 change 已先改到该段落，以归档后文本为基线对齐

## 3. 机器验收与反向必红

- [x] 3.1 `tests/unit/popup-nav.test.ts`：指针判据 / 装配表驱动——坐标变化接管、同坐标 `mousemove` 忽略、`mouseenter` / `mouseover` 不接管、首拍无基线只建基线、非行区 / 禁用项 / 非 option 不改、同索引不调 `beforeMove` / `setCursor`、清理卸载；逐条配反向输入实测判红（去掉同坐标守卫、改成 `mouseenter`、去掉同索引短路）
- [x] 3.2 `tests/unit/popup-nav-registry.test.ts`：新增「持焦列表类必须接入指针接管 helper，且不得手写行级 `mousemove` / `mouseenter` / `mouseover` 改游标」的双向对账与反向输入（删某条登记模块的接入 / 换回 `mouseenter` → 必须红）；候选类 / 非列表类不要求
- [x] 3.3 `tests/visual/scenes/popup-nav-matrix.spec.ts` 扩一列指针断言（遍历登记表的每个 `kind: list` 条目；必要时扩 `popup-nav-openers.ts` 的合成 fixture 到可溢出）；oracle 只读 ARIA、`document.activeElement` 与计算样式：`page.mouse.move` 真实移动到另一条可接管行 → 游标 / 焦点到该行、浮层仍开、未执行主动作；打开前指针预置在行上 + 同坐标 `mousemove` → 初态不跳；长列表键盘导航 / 揭示滚动 / 滚轮把另一行搬到静止指针下 + 同坐标合成 `mousemove` → 游标不改、非游标行背景不是 `--hover`；禁用 / 非行区不改；四个带筛选框的条目键入查询 → 游标按既有查询规则落位，静止指针不夺回，再真实移动才接管；指针移动不关闭浮层
- [x] 3.4（selector-aria-ime-nov25 两条改名，断言仍成立；回扫无其他持焦列表类 hover 断言）回扫既有视觉断言：`tests/visual/scenes/selector-aria-ime-nov25.spec.ts` 两条「hover 不清掉游标」用例改为新口径并改名；全仓 `rg` `hover()`、`is-active:hover`、旧场景名与旧 hover 规则名（含样式 change 先合后留下的 hover 断言），核对既有期望与基线影响
- [x] 3.5 新增 / 更新验收场景：新增 `scripts/acceptance/scenarios/945-popup-pointer-cursor-dec16.md`（撞号顺延）——真实 WKWebView 下指针真实移动后 `Enter` 作用于指针所在行；打开时静止指针不改初态；键盘 / 揭示滚动把另一行搬到静止指针下不改游标（含同坐标补发 `mousemove`）；筛选输入时静止指针不夺回；删除确认 / 两步确认 / `Tab` / `Esc` / `⌃G` 不变。跑 `node scripts/acceptance/run.mjs --check` 与 `node scripts/acceptance/coverage.mjs` 重生成 `COVERAGE.md`，真机 PASS 证据落 `.local/acceptance/...`；新断言逐条反向必红
- [x] 3.6 新增 / 修改的断言逐条做反向必红实测并记两次读数（构造必须让断言 FAIL 的输入，实测红；恢复后实测绿；无断言变化的项写明）。

## 4. 门禁与交付

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过；`bash scripts/docs-check.sh` 通过（含 `openspec-archive-check` 门禁模式）；`scripts/gate.sh quick` 通过
- [x] 4.2 动到 `src/**` 与样式后本地跑 `scripts/gate.sh visual` 全绿；若有视觉基线变化，按 `tests/visual/README.md` 由 Alex 过目后更新并核对 `git log -1 -- <png>` 的整页基线
- [x] 4.3 信息卫生：改动面 text 级 grep 清扫，不引入真实 vault 内容（测试 / 场景只用合成 fixture）

## 5. AI 入口

- [x] 5.1 AI 入口：本 change 仅改变真实指针与列表游标的交互，不新增 / 修改 harness 工具、参数或模型可调用能力；模型没有产生真实鼠标指针移动的通道，属用户交互层，按流程豁免。不新增 capability，`scripts/lumir-skill-capabilities.json` / `scripts/lumir-skill-exempt.json` 不改；实现后跑 `node scripts/gen-lumir-skill.mjs --check` 确认内置 `lumir` skill 正文无漂移（若有漂移则重新生成并提交）

## 6. 归档

- [x] 6.1 实现 PR 合并时在 `docs/backlog.md` 归档跟踪队列落且仅落一条本 change 的记录（已完成后才落）
- [x] 6.2 按 `proposal.md`「节点 2：归档记录」五态表填写 implemented / released / machine PASS / native PASS / archived，并按 workflow 写归档前后两段；失败项按四类归因
- [x] 6.3 独立评审 clean / merge、五要件齐后由编排方归档（与 `unify-selection-focus-style-dec16` 无 requirement 级重叠、无强制先后；实现顺序建议样式 change 先合），归档后跑 `node scripts/openspec-archive-check.mjs --archived popup-nav-pointer-cursor-dec16` 须 PASS
