# Proposal: 行号 gutter 右键菜单开着时标出被右键的那一行

- Change ID: `mark-gutter-menu-line-jan01`
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> 节点 1（提案评审）：**通过**——Alex 2027-01-01 对齐会话逐条确认裁决表后说「开工，全部都可以安排了」。
> 本项是该表的 F 项，裁决原文：「菜单开着时，被右键的那一格行号换底色；菜单关闭即恢复」。范围严格限于这一句。
> 视觉过目：Alex 2027-01-01 13:10 看过改前 / 改后截图（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-gutter-mark/`），回复「行号底色可以」（记录于该目录 README.md）。
> 实施期裁定（编排方，2027-01-01，评审 r1 P3-1）：菜单开着时文档一变化（编辑、外部改盘、harness 写入）就关菜单、清标记，不出现「标的是一行、复制的是另一行」。

## Why

Alex 反馈（2027-01-01）：行号 gutter 右键弹出复制菜单后，gutter 本身没有任何视觉变化，看不出菜单作用在哪一行。
现状（living spec `keymap-commands`「行号 gutter 的右键复制」，change `gutter-copy-menu-dec20` 落地）：菜单在指针处弹出，
右键只读、零副作用，但没有「作用行」的提示；右键的若恰好是当前行，当前行行号的底色与菜单无关，也不能当提示。
文件树右键菜单早有同类提示（菜单作用行 `is-menu-target`），gutter 菜单缺这一块。

## What Changes

1. 菜单开着时，被右键的那一格行号 SHALL 换底色：底色取既有 token `--sel-band`（编辑器选区带），文字取 `--text`，零新增色值。
2. 标记在场期严格等于「菜单开着」：菜单确实弹出后才出现；执行菜单项、Esc / ⌃G、点菜单外、焦点移出、被新菜单替换，任一路径关闭即恢复。同一时刻至多一格。
5. 菜单开着时菜单所属文档发生变化（键入、外部改盘后的重载、harness 写入），菜单立即关闭（不执行项、不写剪贴板），标记随之清除。
3. 三主题（light / dark / eink）、两模式（md / 只读 code）同一口径；右键当前行时显示作用行底色。
4. 标记只改颜色，不改行号格的盒几何；不改文档、选区、dirty、撤销栈、滚动位置（唯一的事务只携带标记状态）。

## Non-goals

- 不标正文行（只标行号格），不加动画，不改菜单本身的外观与项集。
- 不新增命令、键位、配置项或文案。
- 不改行号 gutter 的在场合同（`[ui] line_numbers` 两档、`⌥G` 临时档、无标签 pane 无 gutter）。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）」整条替换：新增「作用行标记」一段与两条 Scenario，零副作用段改准为「唯一允许的事务是标记」）。
- 影响的代码：新增 `src/gutter-menu-mark.ts`（StateField + CM `gutterLineClass`）；`src/editor.ts`（右键开菜单后标记、`onClose` 清除、baseTheme 样式）；`src/gutter-copy.ts`（端口 `open` 返回是否打开、请求带 `onClose`、标记 class 常量）；`src/gutter-copy-menu.ts`（teardown 调 `onClose`）；`src/main.ts`（透传 `onClose`、返回是否打开）。
- 测试与验收：新增 `tests/unit/gutter-menu-mark.test.ts`、`tests/visual/scenes/gutter-menu-mark-jan01.spec.ts`（chromium + webkit-realua）；新增真机场景 1375。
- 视觉：未被原型覆盖的可见变化（菜单开着时那一格变色）。既有像素基线都不含开着的菜单，预期无基线变化；改前 / 改后截图交 Alex 过目。

## 节点 2：归档记录

### 归档前（2027-01-01，worker 自填部分；评审与真机由编排方补）

1. **方案已批准**：节点 1 见文首评审记录（Alex 2027-01-01「开工，全部都可以安排了」，本项为裁决表 F 项）。实施期无扩 scope。
2. **独立 reviewer**：待编排方派发。
3. **tasks**：除 4.2（整档视觉门禁，见下）、4.6（真机，合并后跑批）、4.7（本记录）外全勾。
4. **门禁与证据**：
   - 定点视觉（评审 r1 返修后，rebase 到 master `35b895e2` 之上，提交 `5cc90397`）：新 spec + gutter-copy-path-line / gutter-copy-focus-return-dec20 / toast-stack-dec11 / popup-nav-matrix，两引擎，parallel `324 passed`、serial `34 passed`，跑道汇总 exit 0；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/gutter-mark-r2-specs.log`。（早先的 `gutter-mark-specs.log` 含修复前 webkit 的 5 条失败，已不作证据。）
   - 整档 `scripts/gate.sh visual` 跑两次，结果相同：`GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1。唯一红项两次都是 `tests/visual/scenes/lists.spec.ts:300`「100k密集项完整回调预算与最终标记」30s 超时（不开行号、不碰 gutter）。其余 2495 + 1241 条全绿。归类：**环境 INVALID（负载敏感），待归因**；master 上同一用例对照 1 红 2 绿（见下）。日志 `gutter-mark-visual-regression-r1.log` / `-r4.log`、`gutter-mark-lists-master-cmp.log`（同目录）。
   - 反向必红 7/7（r1 四条 + r2 三条）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/gutter-mark-MUTATIONS.md`。
   - 视觉基线：无 PNG 变化。改前 / 改后截图：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-gutter-mark/{before,after}/`；Alex 13:10「行号底色可以」。
5. **规格对账**：`validate --all --strict` 与 `openspec-archive-check` 门禁模式 PASS（随 gate 的 docs-check / openspec-validate 两项 PASS）。归档队列条目待 tasks 全勾后由编排方落。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支） | `73f55756`、`d7d89183`（分支 feat/gutter-menu-line-mark-jan01） |
| released | 否 | 本批不打包 |
| machine PASS | 部分 | 整档 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）` exit 1（唯一红项与本改动无关、按环境类待归因）；本 change 的新 spec 两引擎全绿 |
| native PASS | 否 | 场景 1375 待合并后跑批 |
| archived | 否 | 待归档 |