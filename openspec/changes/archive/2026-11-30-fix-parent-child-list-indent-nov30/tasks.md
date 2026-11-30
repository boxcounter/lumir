# Tasks: fix-parent-child-list-indent-nov30

节点 1 已于 2026-11-30 由 Alex 批准（原话「四项都按推荐」）。实现顺序按组内编号；每完成一项就地勾选。

## 1. 判定实现（`src/list-indent.ts`）

- [x] 1.1 `listIndentChange` 的逐行循环按文档序记录每个被处理 `ListItem` 的**实际位移**：TAB 为
      插入的空格数、SHIFT+TAB 为实际删除的空格数、该行无编辑记 0；键取旧树里 `ListItem.from`。
- [x] 1.2 `lineDelta` 的项首行分支：父项（最近祖先列表项）marker 行在位移表里时，目标列 =
      父项 marker 列 + 父项实际位移 + 父项内容列宽；TAB 插入量 / SHIFT+TAB 删除量按该目标列重算，
      步长 ≤ 0 仍不写。父项不在位移表时保持现行「上一同级项内容列 / 祖先 marker 列」。
- [x] 1.3 不动其它口径：续行按所属项内容列宽、禁区（代码块 / 表格 / HTML）、纯空白行、非列表行、
      marker / 任务标记 / 有序编号不改写、单次 dispatch、不显式重设选区。
- [x] 1.4 `src/list-indent.ts` 文件头机械约定补一条「父项联动」：目标列取父项移动后的内容列、
      父项位移 0 时子项不动、父项未在行集内时首项仍 no-op（写明这是现行「无上一同级项 MUST NOT
      写」的例外，不是推广成统一步长）。
- [x] 1.5 同步用户可见文案 `src/copy-data.ts` 的 `D299`（TAB）/ `D300`（⇧TAB）：首项无操作改为
      「父项 marker 行未在选区内的首项无操作」，凸排写明「子项跟随父项的实际位移」。按键表的
      `docKey` 指向不变。

## 2. 单测（`tests/unit/list-indent.test.ts`）

- [x] 2.1 父项 + 全部子项同选 TAB：bullet 家族整族保持层级；未选中的首行逐字节不动。
- [x] 2.2 不同父子 marker 宽度：`9.` / `10.` 父项 + `- ` 子项、有序父项 + 有序子项；子项落到
      父项移动后的内容列，源码编号不改写。
- [x] 2.3 连续任意子项：从非首子项开始选区（`b2` / `b3`）也跟随父项；未选中的 `b1` 逐字节不动。
- [x] 2.4 反向选区与正向逐字节相同；引用内父项 + 子项；三层嵌套逐层跟随。
- [x] 2.5 缩进 / 凸排互逆（含 `10.` 宽度）；父项未选中时首子项仍 no-op（`shifted` 返回 `null`）；
      父项无可动位移时子项不单独凸排（`- a\n  - b` 两行 SHIFT+TAB 返回 `null`）。
- [x] 2.6 整族编辑是单次 dispatch：带 `history()` 的 state 上一次 undo 还原全部被触及行。
- [x] 2.7 更新 `tests/unit/list-indent.test.ts` 文件头的六条实现期口径：第 3 条「首项 TAB 无操作」
      加「父项未在行集内」限定，并补第 7 条父项联动（含凸排跟随实际位移）。
- [x] 2.8 每条新增 / 修改的断言做**反向必红**实测（逐条，不是整批）：先把期望改成旧行为或把父项
      移出行集，确认判红；恢复输入后判绿。两次读数记进 `.local/probes/fix-parent-child-list-indent-nov30/`。
- [x] 2.9 零位移父项下的过缩进子项回归（K3 P2-1）：父项本次实际位移为 0 时目标列取子项当前列，
      子项及后代整条不动；单测覆盖规范 / 过缩进 / 多层 / 反向 / 互逆 / 引用，反向必红用修复前
      实现（6676882d）实测判红（4 条非空产物），m239 增加同形态真键用例（修复前 1 failed /
      修复后 18 passed）。

## 3. 真键视觉场景（`tests/visual/scenes/m239-list-tab-indent.spec.ts`）

- [x] 3.1 新增「多行选区 TAB：父项与子项同选，整族右移且层级不变」用例（真 `Tab` 键链路，
      判 `readDocument` 源码，未选中的首行逐字节不动）。
- [x] 3.2 新增「整族 TAB 后 `Shift+Tab` 逐字节回到原样」用例，至少覆盖一个 `10.` 父项宽度。
- [x] 3.3 两条新用例按 workflow 做反向必红实测（先让断言在旧行为下判红），两次读数落证据目录。

## 4. 真机验收场景 888（`scripts/acceptance/scenarios/888-list-line-indent.md` + fixture）

- [x] 4.1 更新场景标题 / 说明，覆盖「父项 + 子项同选的整族缩进」；新增 fixture（父子同选一段、
      混合 marker 宽度一段）并在 `fixtures` 里登记。
- [x] 4.2 新增步骤：⌘J 缩进整族 → ⌘S 落盘 → 断言父项与每个子项的缩进列、未选行逐字节不动；
      再 ⌘⇧J 凸排 → 落盘 → 断言逐字节回到原样（含父项无可动位移时子项不单独凸排的对照）。
- [x] 4.3 跑 `node scripts/acceptance/run.mjs 888` 取得 PASS，证据落 `.local/acceptance/<日期>/`；
      FAIL 按 `docs/process/openspec-workflow.md`「失败与 finding 归类」四类归因，不混算。
      **主线集成批已跑**：`888-list-line-indent` PASS 96 断言（
      `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-11-30/888-list-line-indent/
      status.txt`）；场景配方（六次 ⌃⇧P）由 `86273ccb` 固化，PASS 运行在该提交前的工作区（提交内容即运行所用场景文件）；
      该修正经独立复核 clean / merge（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/
      fix-logical-line-selection-nov30/native-oracle-verdict.md`）。

## 5. 门禁与收口

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
      **读数**：`Totals: 39 passed, 0 failed (39 items)`（仅 INFO 级长 requirement 提示）。
- [x] 5.2 `pnpm test` 通过（单测新增用例计入）；`bash scripts/gate.sh quick` 通过，照抄
      `GATE RESULT` 原文行与退出码。
      **本批读数**：`pnpm test` → tests 2218 / pass 2218 / fail 0（含新增 11 条父子联动用例）。
      `gate.sh quick` **未整跑**（Rust 面零改动 + 本批「不跑全量 gate，主线集成统一跑」口径）；
      同层非 Rust 门禁逐条跑绿：tsc-root / tsc-visual / tsc-unit 退出 0、acceptance-suite 333 pass /
      0 fail、docs-check PASS、perf fixtures 47 pass、visual isolation 2 pass、openspec 39 passed。
      无 `GATE RESULT` 行可抄——不以自拼读数冒充。
      **主线集成批已补读数**：`bash scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`，
      退出码 0；单测 2227 pass / 0 fail（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/
      integration-selection-indent-nov30/gate-quick.log`、`gate-unit-tests-detail.log`）。
- [x] 5.3 动过 `tests/visual/**` 后本地跑 `bash scripts/gate.sh visual`（像素层），读数记录；
      CI 绿不替代本地像素层。
      **本批读数**：`gate.sh visual` 未整跑（含 quick 层 cargo，同 5.2 口径）；像素层改由**全量**
      playwright 视觉套件承载——`LUMIR_VISUAL_PORT=4282 pnpm --dir tests/visual exec playwright test`：
      **2016 passed / 13 skipped / 0 failed（24.8m，退出码 0，chromium + webkit-realua 两个 project）**，
      读数见 `.local/probes/fix-parent-child-list-indent-nov30/visual-full-suite.log`（副本在
      `.local/reviews/fix-parent-child-list-indent-nov30/`）；m239 单场景另有 `visual-green.log`
      （17 passed）与 `visual-red-old-impl.log`（旧实现 2 failed）两次读数。**未更新任何像素基线**。
      **主线集成批已补读数**（取代上述 2016 历史读数）：`LUMIR_VISUAL_PORT=4290 bash scripts/gate.sh
      visual` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0；playwright 2033 passed / 13 skipped /
      0 failed（24.8m），m239 真键场景 18 ✓（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/
      integration-selection-indent-nov30/gate-visual.log`、`gate-visual-regression-detail.log`）。
- [x] 5.4 实现 PR 合并时在 `docs/backlog.md` 的归档跟踪队列落一条本 change 的记录（五要件齐
      待归档 / 命中例外待裁只写可核事实）。**已落**：`docs/backlog.md`「归档跟踪队列」一条
      `fix-parent-child-list-indent-nov30` 条目（docs-check 的队列判据随归档前门禁复核）。
- [x] 5.5 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写 implemented / released /
      machine PASS / native PASS / archived，各带证据指针；未发生项写「否 / 不适用 + 原因」。
