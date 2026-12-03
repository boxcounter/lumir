# Proposal: 列表 TAB / SHIFT+TAB 改变层级后重排受影响的有序列表源码编号

- Change ID: `renumber-list-on-indent-dec03`
- 日期: 2026-12-03
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：Alex 2026-12-03 已明确接受「TAB 同时重排受影响的兄弟项」，节点 1 通过。
  本 change 推翻 2026-11-27 行模型（change `rework-list-tab-line-model-nov27`）切断 M239 D2c 的
  局部约定；接受代价是**受影响组内未选中的兄弟项也会被改写编号**（见 What Changes 的边界）。

## Why

现状（2026-12-03 复现）：`Enter` 续行在顶层产出 `3. `，再按 TAB 缩进成子项后源码仍是
`   3. c`。CommonMark 的显示编号由各组首项源码数字起算，因此新子列表显示为 `3.` 而不是用户
预期的 `1.`；后续顶层兄弟也不会因为这一项离开而前移，出现跳号。

根因是 2026-11-27 的行模型裁决（`src/list-indent.ts` 文件头「不改写编号」段、
`openspec/specs/keymap-commands/spec.md` 的「有序列表源码编号 MUST NOT 改写」）：
行模型下重排会改动未选中的兄弟项，为守住「未触及行逐字节不动」而切断了 M239 D2c 的编号重排。
Alex 2026-12-03 明确接受「TAB 同时重排受影响的兄弟项」，要求通用、符合用户直觉的编号语义，
而不是只改选中行导致顶层跳号。

旧实现（`bda4e335e^:src/list-indent.ts`）的 D2c 已有可复用的分组判定（并入既有子列表 /
另起新组），但它无条件把两组压成 1 起，也不支持行模型下「未选中的子项被重挂到新组」的形态。
本 change 复用其分组判定，重写编号口径，并与当前行模型、最小影响面整合。

## What Changes

1. **新增有序编号重排语义**（capability `keymap-commands`）：旧 requirement
   「列表行缩进键（TAB / SHIFT+TAB）」整条 REMOVED，由新承接条「列表行缩进键与有序编号重排
   （TAB / SHIFT+TAB）」ADDED（OpenSpec 的 MODIFIED 块不允许删 / 改 scenario 名）。TAB /
   SHIFT+TAB 改变层级后，在**同一事务**内重排**受影响的有序列表组**的源码编号。
2. **受影响组**：按本次移动后的**最终结构**判定——最终组与它对应的旧组（**最终组首项**在
   移动前所属的组，不是成员多数）成员集合不同，或最终组是本次缩进新建的子列表，即为受影响。
   只重排 `OrderedList`；`BulletList` 与未受影响的组逐字节不动。
3. **编号口径**：
   - 本次缩进新建的子列表：首项 = `1`，组内按位置连续递增。
   - 其余受影响组：组内有未移动旧成员时，保留对应旧组首项的源码数字作为 start（顶层
     start>1、既有子组非 1 起都保留），首项离开后由新的首项承接；整组都是本次移动项
     （跨类型凸排新建的组）时，start = 首项移动前的源码数字。组内按新归属连续递增。
   - 分隔符（`.` / `)`）沿用原 marker；只改数字段。
4. **行模型与重排的整合**：行模型只缩进 / 凸排选中行；缩进父项时未选中的子项会被解析器重挂到
   新组，这些行也必须按最终组重排（否则出现 `1 / 3 / 4` 跳号）。受影响组之外的行逐字节不动。
5. **标记宽度变化的后代缩进同步**（承接 `docs/specs/lists.md` L9 语义）：重排把某项从 `9.` 变
   `10.`（或反向）时，其**所有**后代非空白行（不受是否选中限制）的缩进在同一事务内平移相同
   列数，保证解析嵌套深度不变；含 tab 时按 CommonMark 4 列制表位计算。引用层数按语法树的
   `Blockquote` 祖先进数确定，围栏 / 缩进代码块里的 `>` 是 CodeText，不当作引用前缀。
6. **事务与状态**：缩进 / 凸排 whitespace 编辑 + 编号编辑 + 后代缩进补偿合成**一个 ChangeSet**、
   一次 dispatch、一次 undo；选区交由 CM change mapping 平移；history / dirty / 保存链路不变。
7. **测试与证据**：单测矩阵（主例、并入、start>1、重复 1、混合 ul/ol、引用、多行、反向选区、
   SHIFT+TAB、空项、未受影响组、9→10 后代同步、一次 undo）；chromium 场景 m239 扩展按键链路；
   真机场景 43 更新有序列表期望并新增顶层重排用例；证据落
   `.local/probes/list-indent-renumber-dec03/` 与 `.local/acceptance/`。

## Non-goals

- **不做全篇格式化，不在保存时重排**：重排只发生在 TAB / SHIFT+TAB 的那一次事务里；打开、保存、
  外部修改、Enter 续行（其自身已有 `renumberList` 与 L9 同步）都不重排。
- **不改 CommonMark 渲染口径**：显示编号仍由 `src/preview/lists.ts` 按组首项起算；本 change 只让
  源码编号与用户预期一致。
- **不改未受影响组**：手写的非连续编号（如 `1. / 3. / 7.`）在不被本次移动波及的组里原样保留。
- **不改 bullet 标记 / 任务标记 / 列表标记字符**；不新增配置项；不改列表缩进步长。
- **不修 CommonMark 的解析边界**：混合类型凸排后新有序列表若因「非 1 起的 ordered list 不能打断
  段落」而解析不成列表，本 change 不改变该行的解析结果（行模型既有边界，见 design「已知边界」）。
- **不改 Enter 续行的重排与后代同步实现**：只复用其列换算与 L9 口径，不重构其行为。

## Impact

- 影响的 specs：`keymap-commands`（REMOVED 旧条「列表行缩进键（TAB / SHIFT+TAB）」、
  ADDED 承接条「列表行缩进键与有序编号重排（TAB / SHIFT+TAB）」；另 MODIFIED「轨道 D」
  里对该条名的交叉引用）。
- 影响的代码/系统：`src/list-indent.ts`（判定与 changes 生成）、`src/editor.ts`（runner 接受
  `ChangeSet`；若接口不变则只改注释）、新增共享列换算模块和 `src/list-marker-reindent.ts` 的
  复用接线（不改变其行为）、`tests/unit/list-indent.test.ts`、
  `tests/visual/scenes/m239-list-tab-indent.spec.ts`、
  `scripts/acceptance/scenarios/43-list-tab-indent.md` 与 fixture、`docs/specs/lists.md` L9 的
  陈旧表述（「复合显示编号」改为 CommonMark 显示编号）。
- 关联约束：ADR 0003 §3 最小写回（改动面仍只含行首空白与 marker 数字段）；L9 后代缩进同步；
  一次 dispatch / 一次 undo；性能合同（解析限定在受影响顶层块，沿用 25ms 预算）。


## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并 `284933da1df57427ca438d89e73e8f1b334dd449`；最终评审 tip `dcc499883e0e8b1204e297ec80249ce5b20cbd0e` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是（quick / 完整视觉；all 有已裁例外） | `GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；完整 all 中 quick、视觉与其余构建 / 测量均通过，最终 `GATE RESULT: 21/22 PASS（SKIP 0）`，唯一红项 resident-memory max=270.31MB >250MB；master 同端点 266.91MB 也超阈，CI macos-15 最近 master 同项 219.39MB PASS。证据 `.local/missions/list-indent-renumber-dec03/gate-all-final.log`、`ci-perf-master-46998058560.log`；例外裁决见下 |
| native PASS | 是 | 场景 43 PASS（57.9s，exit 0），`.local/acceptance/2026-12-03-list-renumber-green/43-list-tab-indent/status.txt`；恢复前反向红态 8 条编号断言 FAIL，`.local/acceptance/2026-12-03-list-renumber-reverse-red-r2/43-list-tab-indent/status.txt` |
| archived | 是 | 归档提交 `57b27010`；`--archived` PASS（1 条 MODIFIED / 13 段 / 人工恢复 0 / 声明认领 0） |

失败项归类：首轮同机外部实例与后续一次 agent 60s 进程超时均属**环境 INVALID**，不计产品 FAIL；
恢复前红态是反向断言的预期 FAIL。反向必红读数见
`.local/probes/list-indent-renumber-dec03/reverse-red-{a,b,c,visual}.log`、`reverse-red-p1-{1,2,3}.log`
与 `acceptance-43-reverse-red-r2.log`。

归档前放行：机器 + 独立评审放行（五要件）。K3 clean/merge 绑 `dcc499883e0e8b1204e297ec80249ce5b20cbd0e`，
P1/P2/P3=0（`.local/reviews/list-indent-renumber-dec03/k3-final.md`）；tasks 全勾；最终 tip quick
`GATE RESULT: 13/13 PASS（SKIP 0）`、exit 0（`.local/missions/list-indent-renumber-dec03/gate-quick-final-tip.log`）；
`openspec-archive-check` 门禁模式 PASS、`validate --all --strict` 40/40、归档队列唯一（均由该次 quick 覆盖）。

本地 all 例外：Alex 2026-12-03 采纳「以 quick、完整视觉、真机证据和合并后的远端 CI 为准，明确记录本地
all 内存红项，不伪装成全绿」。性能规格 `docs/specs/perf-measurement.md` 明确非 macos-15 的本地绝对值不可直接
对阈值；本记录不宣称本地 all 全绿，最终性能由合并后的标准 CI 环境判定。

归档包装器：keymap-commands `+ 1, ~ 1, - 1, → 0`；修链 0 处，links 728 条全可达；
`openspec-archive-check --archived` 于 2026-12-03 PASS。
