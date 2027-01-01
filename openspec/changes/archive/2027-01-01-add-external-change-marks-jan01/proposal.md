# Proposal: 外部改动后标出改了哪里

- Change ID: `add-external-change-marks-jan01`
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> **节点 1（提案评审）：Alex 于 2027-01-01 通过。逐项裁决见文末「节点 1 裁决记录」。**
> 本提案不含实现；节点 2 记录待实现完成后填写。

## 已对齐的约束（Alex，2027-01-01 对话）

1. **范围**：只管正开着的文件。Lumir 关着时发生的改动不管。
2. **来源**：外部程序（如本地 coding agent）和 harness 的 `vault_patch` 都算。
3. **比较基准**：第一次被外部改动前、你在 Lumir 里看到的那一版。中间改了几次都不管，只比首尾两版。
4. **基准只在内存里**：不存盘，不依赖 git（有的 vault 没有 git）。
5. **何时消失**：你点「看过了」。点了以后，当前内容成为新基准，以后只标新的改动。
6. **显示方式**：方案 A，正文内直接标出（原型见 design.md「视觉保真」）。eink 主题按第二版原型，新旧靠四条线索区分。
7. **标签提醒**：后台标签被改了，标签上出现空心圈；切到该标签时圈消失。
8. **有标记时只读**：有标记期间不能编辑该文档；要改就先点「看过了」。
9. **不做**：「忽略这个文件」；你有未保存修改时外部又改了的情况（维持现状：让你选重载还是保留）；合并冲突。

## Why

Alex 的场景：在 Lumir 里读一份提案，发现问题，回到 coding agent 讨论。agent 来回改了几次。回到 Lumir 时，
文件已经自动重载，只弹一条「检测到外部修改，已自动重载」（文案表 D50，`src/copy-data.ts`）。他不知道改在哪，
只能把整份提案从头再读一遍。

现状的机制（`openspec/specs/fs-io/spec.md`「watch 增量事件流」）：打开中的文件被外部改写、编辑器没有未保存修改时，
webview 自动重载磁盘内容并提示。`vault_patch` 写完后走的是同一条通路（同 spec「局部 patch 写入」）。重载前的旧内容
就在编辑器里（`src/save-controller.ts` 的 `reloadDocument`），重载之后被丢掉。
harness 的批准卡和工具卡里有 diff，但那只覆盖 harness 自己的写入，而且在对话面板里，不在正文旁边。

所以缺的东西很具体：重载时留住旧版本，拿它和当前内容比，把差异标在正文里。

## What Changes

新增 capability `external-change-marks`（delta：`specs/external-change-marks/spec.md`，全部 ADDED）：

1. **改动基准**：打开中的文本文件第一次被外部改动并自动重载时，Lumir 把重载前的内容留作基准。之后再被改，
   基准不动。基准只在内存里；关标签、切 vault、退出即丢弃。
2. **正文内标记**：新加的行带绿色底；删掉的行以原文留在原位，带红色底和删除线；行内改动的字再加深一档。
   eink 主题下不用颜色，改用行首 `+` / `−`、实线 / 虚线左边线、黑 / 灰字色、粗下划线 / 粗删除线。
3. **改动条**：有标记时，pane 顶部出现一条改动条：「N 处改动 · 对比的是你上次看到的那一版」，以及
   「上一处」「下一处」「看过了」三个按钮。它替代这一路的「已自动重载」提示。modeline 右侧同时显示「N 处改动」。
4. **看过了**：点了以后，当前内容成为新基准，标记全部消失。之后再有外部改动，只标新的部分。
   改动被改回去、差异变为零时，标记同样消失。
5. **有标记时只读**：有标记期间该文档不接受编辑（键入、删除、粘贴、拖入、替换）。第一次尝试编辑时给一句提示：
   「有改动标记时只读，点「看过了」后再改」。因此对比期间文档永远没有未保存修改，agent 再改也总能自动重载、累加进标记。
   光标移动、选中、复制、文件内查找照常可用。
6. **标签上的空心圈**：后台标签被外部改动后，标签上出现一个空心圈；切到它时圈消失（正文标记还在，等你点「看过了」）。
7. **命令**：新增三条命令（上一处 / 下一处 / 看过了），默认不绑键，可经 `[keys]` 绑定。

另外修改 `multi-tabs` 的「标签的紧凑静止态与空间不足时的自适应收缩」：给空心圈加上收缩下限（MODIFIED，整条复制后改）。

## Non-goals

- 不标 Lumir 关着时发生的改动；不把基准存盘。
- 不用 git 做比较，也不显示 git 历史。
- 不做「忽略这个文件」。
- 不做「有标记时照常可编辑」（Alex 选了只读）；不做「一编辑就算看过了」。
- 不改「有未保存修改时又被外部改动」的处置：仍是 sticky 提示，选重载或保留，不在这一步显示 diff。
- 不做逐块接受 / 拒绝（不是合并工具）；不改写磁盘内容。
- 不做整个 vault 的改动清单。
- 不改 harness 批准卡里的 diff。

## Impact

- 影响的 specs：新增 `external-change-marks`；`multi-tabs` 1 条 MODIFIED；`ui-design-system` 的「应用骨架布局」1 条 MODIFIED（实现期补：modeline 右段多一段改动处数，原条款逐项列出右段成员）。
- **有序 change 链（归档顺序）**：「应用骨架布局」这一条另有两个在途 change 也 MODIFIED——`slim-modeline-path-jan01`（删 modeline 路径段）与 `fix-titlebar-slot-align-jan01`（标题栏两槽对齐）。后者的 delta 已以前者的正文为基线，链序是 `slim-modeline-path-jan01` → `fix-titlebar-slot-align-jan01` → 本 change。本 change 的该条 delta 以前两环依次归档后的 living 正文为基线整条重写，MUST 排在这两环之后归档（`docs/process/openspec-workflow.md`「有序 change 链」）；每一环归档后先取得 `--archived` PASS 再归档下一环。
- 影响的代码 / 系统：外部重载路径（`src/save-controller.ts`）、编辑器装饰层（md 与 code 两种模式）、标签条、
  modeline、命令表与键位面板、文案表、design tokens（新增两档改动强调色）。新依赖 `@codemirror/merge`
  （CodeMirror 官方包，MIT）：只用它的公开 API，符合 ADR 0002 的「官方发布版与公开扩展 API」条。
- 关联约束：ADR 0003 §3 不改写源文件（标记只在装饰层）；ADR 0002 §6 性能合同（有标记时 keypress-to-paint
  仍 <16ms，超过上限的大文件不留基准）；ADR 0012 编辑层只显露（删掉的内容不在语法树里，按原文显示，不渲染成结构）。
- 视觉 / 验收面：新增视觉场景与一个真机验收场景；标签条与 modeline 的既有基线可能受影响，按基线规则处理。

## 节点 1 裁决记录（Alex，2027-01-01）

- **P1（删掉的内容怎么显示）——按原文显示。** 原话：「可以按原文显示……按原文显示没问题的」。删掉的内容以源码字符插在原位，不经实时预览渲染（与 ADR 0012 一致）。
- **P2（三条新命令是否默认绑键）——默认不绑键。** 原话：「3条新命令默认不绑键，这个没问题。后面如果我使用中需要了，我们再另开一个会话来加就好了」。
- **P3（有标记时能否编辑，Alex 评审时提出）——有标记时只读。** 原话：「好，用B，有标记时只读」。
  比较过的三种做法：A 照常可编辑（有未保存修改时 agent 再改会退回 sticky 提示，且要把用户编辑映射进基准）；
  B 有标记时只读（采纳）；C 一编辑就算看过了（随手一敲标记全没）。以后若要放开成 A，另开 change。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现合并 `8d01e289`（分支 tip `4ec88d54`）；真机场景修正合并 `46fdff4c`（分支 tip `2be7a3da`，只改场景与 fixture，`src` / `src-tauri` 零改动） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `gate.sh all`（tip `d48e98f4`）：`GATE RESULT: 26/26 PASS（SKIP 0，沿用 0）` 退出码 0；r2 返修后（tip `e839ca51`）quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0、visual `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0；场景修正分支（tip `2be7a3da`）quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0。远端 CI（`8d01e289`）：rust / visual / perf / docs-check 均 success（run 53146497068 / 53146496974 / 53146497047 / 53146497191）；`46fdff4c` 只触发 docs-check，success（run 53154948898），rust / visual / perf 的路径过滤不覆盖 `scripts/acceptance/**`，记「不适用」 |
| native PASS | 是 | 1349 `PASS`：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-external-change-marks/1349-external-change-marks/status.txt`；回归 07-recovery-paths、07c-external-reload、07c-external-reload@bg、112-paste-image-to-vault、119s-toast-stack-two-sticky、14-tabs、19-vault-switch-guard、47d-dirty-tab-linkage、50-tab-context-menu 均 `PASS`，status.txt 同目录。测试版 `com.lumir.app.acceptance` 从 `8d01e289` 构建（与最终 tip 的产品代码相同） |
| archived | 是 | 归档提交 `0931d0e8`（2027-01-01）；有序链前两环 slim-modeline-path-jan01 → fix-titlebar-slot-align-jan01 已由其会话归档（merge `1ec16de2`），本 change 随后归档。`--archived` 审计 PASS，读数见下「归档后」 |

### 归档前（五要件）

1. **方案已批准**：节点 1 Alex 2027-01-01 通过（P1 删除内容按原文、P2 三条命令默认不绑键、P3 有标记时只读，原话见「节点 1 裁决记录」）。实施期追加的裁决：整句改写「保持现状（整句加深）」，Alex 2027-01-01 22:2x 原话「按整句加深保持现状来」；原型外视觉变化由编排方代裁，Alex 同时授权「修的过程中如果出现原型里没有的后面变化，你来帮我裁定吧」。
2. **独立评审**：r1 `changes-requested`（绑定 `0476422e`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-external-change-marks-jan01/review.md`）；r2 `changes-requested`（绑定 `1183d23f`）→ 复审 `clean` / merge（绑定 `e839ca51`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-external-change-marks-jan01/review-2.md` 末尾小节）；增量复审（绑定 `46fdff4c`，只看 design 措辞与真机场景修正）见同文件最后一节。
3. **tasks**：除 6.1（能力索引行：生成器只认已归档的 capability，归档后补）与 7.4（归档时补 Purpose）外全部勾选；两项均为归档期动作，就地写明理由。
4. **门禁与真机证据**：见上表 machine PASS / native PASS。真机失败全部归「测试 oracle 缺陷」（负向键入的注入写法、未装载后台标签不建基准、mock patch 指向旧尾行、07c 按新合同改判），首轮另有 1 次「环境 INVALID」（读窗口超时）；产品缺陷 0。
5. **规格对账**：`node scripts/openspec-archive-check.mjs` 与 `validate --all --strict` 读数见本提交的 docs-check；归档跟踪队列条目 1 条（`docs/backlog.md`「归档跟踪队列」）。

放行：机器 + 独立评审放行（本节要件）；归档时机受有序链约束，见上表 archived 一行。

**归档后**

- 包装器：`Totals: + 6, ~ 2, - 0, → 0`；`归档后修链 0 处（扫过 6 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`。首跑 lumir skill 生成按预期报「capability 无条目且未豁免：external-change-marks」（归档前加不进，见 tasks 6.1），补能力索引行后 `gen-lumir-skill --check: PASS`。
- 评测题集：新 capability 只有三条默认不绑键的命令，原生成器凑不出 3 题；补「无键命令补位池」（只在主候选不够时取用，已有 capability 选题不变，反向必红两例红 / 恢复后绿），题集 `skill-eval: 题集一致（102 题，手写 29）`。
- 归档提交 `0931d0e8`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-01-add-external-change-marks-jan01：2 条 MODIFIED，对比 47 段；人工恢复 0 段，声明认领 0 段）`（2027-01-01）。
- 归档分支 quick：`GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）` 退出码 0（SKIP 为 tsc-visual：worktree 未装 tests/visual 依赖）。
- 增量复审（绑定 `46fdff4c`）clean；其 P3 建议（07c 注释与步骤名过时）已随本分支改准。
