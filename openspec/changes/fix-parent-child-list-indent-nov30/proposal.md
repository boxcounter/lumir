# Proposal: 父项与子项同选时，列表缩进保持父子层级

- Change ID: `fix-parent-child-list-indent-nov30`
- 日期: 2026-11-30
- 角色: Alex Lee（评审 / 裁决），AI agent（起草）

> 节点 1（提案评审）：**已于 2026-11-30 经 Alex 批准，四项均按推荐口径**。Alex 原话：「四项都按
> 推荐」。批准范围含本提案全部口径，特别是 `What Changes` 第 2 条——父项在行集内但没有可动位移
> 时子项**不单独凸排**（改变一个现存角落行为）。批准后按 `tasks.md` 顺序实现。
>
> 本提案要裁决两处现行合同的改动，均写在同一份 `keymap-commands` 的 MODIFIED delta 里：
> ① 现行「没有上一同级项或插入量 ≤ 0 时该行 MUST NOT 写」增加例外——父项 marker 行也在行集内时，
> 首子项按父项移动后的内容列写；② 凸排时子项跟随父项**实际位移**，父项没有可动位移（如顶层项）
> 时子项不再单独凸排。第 ② 条会改变一个现存角落行为（见「What Changes」第 2 条），请一并裁决。

## Why

**现场**：多行选区同时包含一个父项和它的子项时按 TAB，父项右移一层，子项却留在旧列——
首子项完全不动，后续子项按旧树里的列落位，父子层级被压平（首子项变成父项的同级项，后续子项
改挂到首子项之下）。有序列表的父项 marker 更宽（`10. ` 的内容列宽 4）时更明显：首子项直接不动。

**根因**（`src/list-indent.ts:153-174` 的 `lineDelta`）：逐行判定只读按键前的旧树，项首行的
目标列取「上一同级项的内容列」或「祖先项的 marker 列」，都不含**参照项本次的位移**：

- 项首行的 TAB 取 `previousSiblingItem`；家族首子项没有上一同级项 ⇒ 返回 `null`（MUST NOT 写）。
- 其余子项取上一同级项的**旧**内容列；上一同级项若也在选区里右移，这个旧列已经失效。
- SHIFT+TAB 取祖先项的**旧** marker 列；祖先项自身也左移时同样失效。

因此父项一旦移动，所有以它为参照的子项都按旧坐标落位。行模型（change
`rework-list-tab-line-model-nov27`）的「逐行独立判定」在这里缺了一项输入：参照项的实际位移。

**探针读数**（真 `EditorState` + 真 lezer markdown 解析器，worktree 基于 master `d6f1d77d`；
输出存 `.local/probes/fix-parent-child-list-indent-nov30/current-behavior.txt`）：

| fixture（选中第 2–4 / 2–3 行） | TAB 后的现状 |
|---|---|
| `- a` / `- b` / `  - b1` / `  - b2` | `- a` / `  - b` / `  - b1` / `    - b2`：`b1` 留旧列成为 `b` 的同级项，`b2` 改挂 `b1` |
| `9. a` / `10. b` / `    - b1` | `9. a` / `   10. b` / `    - b1`：`b1` 完全不动（首子项 no-op），层级压平 |
| `1. a` / `2. b` / `   1. b1` / `   1. b2` | 父项右移 3 格，`b1` 留旧列、`b2` 挂到 `b1` 之下 |
| `- a` / `- b` / `  - b1` / `    - b11` | 三层只动了父项，两层子项都留在旧列 |
| `> - a` / `> - b` / `>   - b1` | 引用内同形态：首子项不动，层级压平 |
| `9. a` / `10. b` / `    - b1`，先 TAB 再 SHIFT+TAB | 落到 `9. a` / `10. b` / `- b1`：`b1` 被捋到 0 列，缩进与凸排不互逆 |

**为什么不是「再补一个案例」**：这是行模型的参照列定义缺项，影响所有「父项与任意连续子项同选」
的 TAB / SHIFT+TAB；有序 / 无序、引用、多层嵌套全中。只给首子项补步长会把层级压平换成另一种
错误落位（见 Non-goals 里的两个被否方案）。

## What Changes

对应 `specs/keymap-commands/spec.md` 的 1 条 MODIFIED（整条复制现行 requirement 后改两段正文、
把「撤销一次还原整次编辑」场景的 WHEN 写宽以覆盖整族形态，并补 10 个场景）。行模型、命令 id、
默认键位、单次 dispatch、写回区间与禁区都不变。

1. **父项联动（TAB / SHIFT+TAB 同一规则）**：项首行的父项（最近的祖先列表项）的 marker 行也在
   行集内时，目标列 = **父项移动后的内容列** = 父项本行 marker 列 + 父项本次实际位移 + 父项内容
   列宽（父项本次无编辑时位移记 0）。TAB 按「目标列 − 本行 marker 列」插入，SHIFT+TAB 按「本行
   marker 列 − 目标列」删除；步长 ≤ 0 时仍不写。这给现行「没有上一同级项则 MUST NOT 写」开一个
   有界例外：首子项可写，前提是父项确实在行集内。
2. **凸排跟随父项的实际位移**：父项在行集内但本次没有可动位移（如顶层父项凸排、或父项自身也是
   父项未选中的家族首项）时，子项目标列等于它当前所在的列 ⇒ 子项及其后代整条不动，**子项本来
   就行内多缩进时也不单独收敛到父项内容列**。现状是父项不动、子项单独凸排到更外层；本 change
   起改成整族跟随。这是为了让「先缩进再凸排」逐字节互逆，也是「不整族首项一律给步长」的直接
   推论。
3. **保留现行边界**：父项 marker 行不在行集内时，首子项 TAB 仍 no-op（不可见 dirty diff 裁决
   不变）；扁平兄弟（父项是列表容器、不是 `ListItem`）仍按上一同级项逐行判定，`- a\n- b\n- c`
   多行 TAB 的既有期望不变；续行仍按所属项内容列宽；标记 / 任务标记 / 有序编号不改写；代码块、
   表格、HTML 块、纯空白行、非列表行照旧不写；仍未选中的行逐字节不动。
4. **验证**：单测覆盖上述全部形态（含反向选区、引用、嵌套、有序 / 无序、混合 marker 宽度、
   互逆、未触及行不变、单事务一次 undo）；chromium 真键场景补「父项 + 子项同选」的 TAB /
   SHIFT+TAB；真机场景 888 增加「整族缩进 → 落盘 → 整族凸排 → 逐字节回到原样」的步骤与 fixture。

## Non-goals

- **不采用统一 head delta**：把光标 / head 所在项的步长套给全部选中行，会忽略逐行 marker 宽度
  （`10.` 项需要 4 格、`- ` 项 2 格）；head 落在首项或无编辑的续行时，整段还会被错误地判成
  no-op 或按错误基准平移。
- **不整族首项一律给步长**：没有父项可跟随的首项（列表首项、父项未选中的首子项）不凭空写空白。
- **不做整族自动扩张**：未选中的行仍逐字节不动；未选中的子项可能因此留在旧列、改变归属，这是行
  模型「不带子树」的既定代价，本 change 不修。
- 不把行模型改回项 / 子树模型，不带子树；不改渲染层、不改列表编号与 marker、不更新视觉基线。
- 不新增配置开关、双模式或兼容层（零外部消费者）。
- 不处理列表之外的结构（段落、标题、引用正文）。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「列表行缩进键（TAB / SHIFT+TAB）」）。
- 影响的代码：`src/list-indent.ts`（纯判定：按文档序记录各 `ListItem` 的实际位移，项首行读父项
  位移）；`src/copy-data.ts` 的 `D299` / `D300` 命令帮助文案（文案 deck `文案-Copy.md` 同步，
  `tests/unit/copy.test.ts` 的漂移门禁钉住两处一致）与 `src/keys.ts` 的绑定来由注释；
  `src/editor.ts` 的 runner / dispatch 形态不变。
- 影响的测试：`tests/unit/list-indent.test.ts`、`tests/visual/scenes/m239-list-tab-indent.spec.ts`、
  `scripts/acceptance/scenarios/888-list-line-indent.md` 及其 fixture。
- 关联约束：ADR 0003 §3（最小写回，仍只改行首空白）；行模型裁决（change
  `rework-list-tab-line-model-nov27`）不回退。性能面无新增解析，一次按键仍是单次 dispatch。
- 视觉基线：预期无变化（只改源码行首空白，渲染态由 live preview 消费）；若像素门禁报警按
  `tests/visual/README.md` 的人肉裁决点处理，不在本提案默认更新基线。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：`src/list-indent.ts` 按文档序记录项首行实际位移（TAB 正 / SHIFT+TAB 负 / 无写 0），`lineDelta` 项首行先读父项位移算目标列；`tests/unit/list-indent.test.ts` 新增 12 条父子联动用例（逐字节 + 结构深度向量；含 K3 P2-1 的零位移 + 过缩进回归）；`tests/visual/scenes/m239-list-tab-indent.spec.ts` 新增 3 条真键用例；场景 888 新增 3 份 fixture 与整族缩进 / 凸排步骤；D299 / D300 文案与 `src/keys.ts` 来由注释同步；K3 P2-1 修复——父项实际位移为 0 时 `parentShift === 0` 直接返回 0，过缩进子项及后代整条不动 | 分支 `fix-parent-child-list-indent-nov30`（tip 待 tower 合并） |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是：`pnpm test` 2219 pass / 0 fail；聚焦 `list-indent` 33 pass；反向必红（修复前实现 + master 旧实现）26 绿 / 24 红；`openspec validate --all --strict` 39 passed / 0 failed；视觉 m239 18 passed（`LUMIR_VISUAL_PORT=4282`，P2 修复后；修复前 1 failed）；全量视觉套件 2016 passed / 13 skipped / 0 failed（24.8m，退出码 0，含 webkit-realua 子集）为**修复前 6676882d 读数**，P2 修复后按指示不重跑全量 | `.local/probes/fix-parent-child-list-indent-nov30/`（`current-behavior.txt` / `after-behavior.txt` / `reverse-must-red.txt` / `visual-green.log` / `visual-red-old-impl.log`） |
| native PASS | 否：本批未起真机；场景 888 的 fixture / steps 已更新并通过 `node scripts/acceptance/run.mjs --check`，真机执行留主线集成批 | 待 `node scripts/acceptance/run.mjs 888`（证据将落 `.local/acceptance/<日期>/888-list-line-indent/`） |
| archived | 否：待归档 | 待归档后 `--archived` 审计 |
