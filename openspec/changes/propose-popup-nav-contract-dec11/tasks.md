# Tasks: propose-popup-nav-contract-dec11

> 实现排在当前这批实现之后（Alex 2026-12-11 的约定），节点 1 通过前不动工。每组按「先测后改」排序。

## 1. 共用 helper 与纯逻辑单测

- [x] 1.1 新增 `src/popup-nav.ts`：`popupNavIntent`、`moveCursor`、`bindPopupNav`（design §3）；组合期准入调 `src/ime-keys.ts` 的 `isImeKeydown`，不另写
- [x] 1.2 `tests/unit/popup-nav.test.ts`：`popupNavIntent` 的 键 × 修饰 × 组合期 表驱动（含 `⌃⇧N`、`⌘N`、`⌥↓` 不命中，`isComposing` 与 `keyCode 229` 都返回 null）；`moveCursor` 的 长度 × 位置 × enabled 属性矩阵（到端钳制、空列表 -1、被禁用项跳过、全禁用）；对每条判据做反向必红（把钳制改成环绕、去掉组合期判断，对应用例必须判红）
- [x] 1.3 `src/popup-registry.ts`：登记表按 design §8 的形状，登记当前 24 个层栈 id；`link-menu` 是合同覆盖的成员，登记在链接菜单落地的那个提交里（登记表单测的「源码 id ⇄ 登记」对账本来就逼出这一步）（`link-menu` 随本 change 的迁移提交一并登记并改用 helper：登记表现为 25 条 = 24 个层栈 id + `link-menu`；退出确认框的层栈 id 实为 `quit-save-all-dialog`，按实际 id 登记）

## 2. ⌃G 与层栈（src/escape-router.ts）

- [x] 2.1 `EscapeLayer` 增加 `kind`，`registerEscapeLayer` 增加可选第三参；`harness-panel` 以 `"pane"` 登记（`harness-panel.ts:12523`）
- [x] 2.2 新增 `quitDisposition` 与 `router.handle` 的 `⌃G` 分支、`router.quitTop()`（design §4）
- [x] 2.3 `editor.keyboard-quit` 入口（`src/editor.ts:2951`）先调 `quitTop()`，关了层就不折叠选区；`keys.ts` 不新增绑定
- [x] 2.4 `tests/unit/escape-router.test.ts` 扩展：`⌃G` 关栈顶 popup、栈顶 pane 不关不消费、空栈不消费、组合期不关、带 `⇧`/`⌘`/`⌥` 不关、已消费让路、两层时一次只关栈顶；反向必红（把 `kind` 判断去掉，pane 用例必须判红）
- [x] 2.5 `tests/visual/scenes/escape-admission.spec.ts` 扩展：真实监听链上的 `⌃G`（权限浮层持焦、composer 无浮层、候选打开三种焦点位置）

## 3. 迁移既有浮层（每个一个提交；迁完跑该浮层既有场景）

- [x] 3.1 `src/quick-open.ts`（:1224-1271）：改用 `bindPopupNav`；删本地 `move` 与 `case "Ctrl-G"`
- [x] 3.2 `src/toc.ts`（:728-762）
- [x] 3.3 `src/vault-switcher.ts`（:1693、:1745-1800；保留 Delete / Backspace 经 `extra`、确认态 Esc 先撤确认）
- [x] 3.4 `src/tabs.ts`（:1046、:1066-1090）：新增组合期准入与 `focusout` 被动关闭
- [x] 3.5 `src/tree-menu.ts`（:306、:325-345）：同上
- [x] 3.6 `src/bindings-panel.ts`（:741-950）：游标移动与 `⌃P`/`⌃N` 识别改用 helper；捕获等待态 `⌃G` 例外保持；作用域按钮行的 `⌃N`/`⌃P` 同走 `popupNavIntent`
- [x] 3.7 候选类：`src/skill-menu.ts`（:116、:141 改薄封装）、`src/harness-panel.ts` 的候选键处理、`src/link-suggest.ts`（:343）与 `src/editor.ts`（:2889-2895）；确认 `keyCode 229 且 isComposing=false` 时 Skill 候选不再移动游标
- [x] 3.8 `src/search.ts`（:58、:234）与 `src/goto-line.ts`（:159）：删除就地 `⌃G` 判断，改走 router；`⌥G` 就地无操作保留
- [x] 3.9 非列表类的 `⌃G` 无需改代码（经层栈生效），但每个都要在矩阵场景里有一行断言：settings-panel、content-width-popover、table-fullscreen、code-block-fullscreen、tree-confirm、lightbox、quit-dialog、三个 hover 提示

## 4. harness 菜单类浮层的键盘游标（design §6）

- [x] 4.1 模型 / 思考程度浮层（Alex 2026-12-11 已采纳补键盘游标）：打开后焦点进当前项，`↑↓`/`⌃N`/`⌃P` 移动 DOM 焦点，`Enter` 触发项、不自动关；项 `tabIndex = -1`
- [x] 4.2 权限浮层：同上
- [x] 4.3 会话浮层：游标只在「恢复」钮上，删除钮不入序列
- [x] 4.4 `focusout`（`relatedTarget` 为浮层外节点）被动关闭；`relatedTarget === null` 不关；回扫「点选后重建 → 再按 ↓」与既有重建保焦场景

## 5. 键位提示（新像素，元素级基线更新已获 Alex 预先授权）

- [x] 5.1 大纲提示（D86）补 `⌃G`；键位面板提示补 `⌃N`/`⌃P`；快速打开与 vault 切换器新增提示行；文案进 `文案-Copy.md`（zh / en）；提示是手写整句，登记表 `keys` 不生成文案，由矩阵场景核对「提示行含 `keys` 的每一项」（评审 r1 P3-7 改准，见 design §7）
- [x] 5.2 〔lead 过目放行后更新：只更新 toc-popover 与 vault-popover 两张元素基线（git status 仅此两张 PNG 变化）；快速打开没有元素级基线含它的提示行，不新增；新旧 / diff 截图在 `.local/reviews/dogfood-dec11/baselines/impl-popup-nav-contract-dec11/`〕 视觉基线：快速打开与 vault 切换器的提示行引起的元素级基线更新，Alex 2026-12-11 已预先授权，直接 `--update`（只更新这两处引起变化的基线，其余基线被动即视为回归，修实现）；新旧截图放到 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/popup-nav-baselines/` 留证；用 `git log -1 -- <png>` 核对含这些元素的整页基线是否一并更新

## 6. 登记表门禁

- [x] 6.1 `tests/unit/popup-nav-registry.test.ts`（design §8 的 ①–⑤ 与全部反向输入）
- [x] 6.2 `tests/visual/scenes/popup-nav-matrix.spec.ts` 与开场函数模块；`playwright.config.ts` 的 `webkit-realua` 项目 `testMatch` 加入该场景
- [x] 6.3 〔整档 visual（tip 40c6ea83）2695 passed / 1 failed（code-outline 提示行断言，已修并更新其元素基线）/ 14 skipped；merge align-1 后受影响 spec 两引擎复跑 253 passed〕 既有场景回扫（键序列、焦点落点、提示文本断言）：`tab-menu.spec.ts`、`tree-menu.spec.ts`、`toc-outline.spec.ts`、`quick-open.spec.ts`、`mv-vault-switcher.spec.ts`、`wikilink-suggestion.spec.ts`、`skill-hybrid.spec.ts`、`skill-visible-selection-nov25.spec.ts`、`m133-describe-bindings.spec.ts`、`escape-admission.spec.ts`、`m280-overlay-esc-scroll.spec.ts`

## 7. 文档与真机

- [x] 7.1 `docs/specs/selector-contract.md` 适用面说明与 C7 补指向统一导航合同的一句；`REVIEW.md`「同一语义两处真源」条补本次现场（8 份移动实现）
- [ ] 7.2 〔待真机时段：场景 13b / 50b / 109b / 238b 已写（只写不跑），COVERAGE 已重新生成；不得勾未执行项〕 真机验收：新增场景（标签菜单 `⌃G`、权限浮层 `↓` + `Enter`、harness 里 `⌃G` 不收面板、大纲 `⌃G`），并回扫 `scripts/acceptance/scenarios/13-toc.md` 与涉及右键菜单、vault 切换的既有场景；证据落 `.local/acceptance/...`
- [x] 7.3 与 `align-link-activation-dec11` 的衔接（两个 change 归档无硬依赖）：若链接菜单先实现，把它迁入 helper 并登记 `link-menu`；若本 change 先，链接菜单实现时按本合同登记（登记表门禁强制，登记表里 `link-menu` 条目随链接菜单落地时加入）

## 8. 验证

- [x] 8.1 〔gate quick 内 openspec-validate PASS〕 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 8.2 〔tip c5a8c31d：`scripts/gate.sh visual` → `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0；gate quick（同 tip）`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0〕 `pnpm test` 与 `tests/visual` 的 tsc 通过；`scripts/gate.sh quick` 与 `scripts/gate.sh visual` 本地绿，报告照抄 `GATE RESULT` 原文行与退出码
- [x] 8.3 新增 / 修改的断言逐条做反向必红实测：把某浮层改回手写 `Ctrl-N`，登记表单测必须判红；去掉 `harness-panel` 的 pane 标记，`⌃G` 不收面板的场景必须判红；删掉某登记 id 的开场函数，矩阵对账必须判红；恢复后判绿；读数进证据（读数：`.local/missions/impl-popup-nav-contract-dec11/red-*.log`；退出码 1 = 红）
- [ ] 8.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）；失败项按「失败与 finding 归类」四类归因，不混算
