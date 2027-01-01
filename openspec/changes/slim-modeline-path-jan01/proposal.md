# Proposal: modeline 拿掉路径段与「未保存」后缀，左段只留大纲指示段

- Change ID: slim-modeline-path-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

2027-01-01 批次对齐会话（09:18–09:45），裁决表 H 项：「modeline 拿掉路径段和『未保存』后缀，左段只留 ToC。未保存只看 tab 上的 dirty 点。vault 外文件的完整（绝对）路径放进该 tab 的悬停提示。」Alex 逐条确认后原话：「开工，全部都可以安排了」。本 change 范围严格限于 H 项。

实施期两处表外小取舍经编排方同意（lead 2027-01-01 回复「两条都同意」）：大纲指示段前导的「›」随路径段一并删除；「无当前文件」这句文案没有消费者后删除。二者的截图随完工报告给 Alex 过目。

## Why

modeline 左段原是「文件路径（+「（未保存）」后缀）› 当前标题链」。Alex 的反馈：modeline 内容太多、路径太长（worktree 路径尤其长），他很少看路径。同一信息在别处都已有：

- 当前是哪个文件：活跃 pane 的选中态标签、文件树高亮。
- 有没有未保存：标签上的 dirty 点（逐标签，比 modeline 只描述前台文档更全）。
- 完整路径：标签的悬停提示。vault 内是 vault 相对路径；vault 外只读标签现状就是完整绝对路径 + 「文件不在当前 vault，因此只读」（`src/tabs.ts` 的 `renderTabs`，单测 `tests/unit/tabs.test.ts` 已钉）。

## What Changes

- **modeline 左段只留大纲指示段**（ui-design-system「应用骨架布局」、toc-outline「当前位置指示与标题提取」）：删除 `.modeline-path` 与写入它的 `syncDirtyIndicator`；指示段前导「›」删除；无标题文档 / 无打开文件时左段为空。
- **未保存只由标签表达**：modeline 不再出现「（未保存）」。标签的 dirty 点与读屏名里的「（未保存）」不变。
- **空态不再写「无当前文件」**（multi-tabs「文件树联动与空态」「标签的关闭操作」「无 Tab 空工作区与 dirty 判定」、pane-layout 三条）：空态的表达改为「文件树无高亮、modeline 右段读数清空」，pane 内的使用小贴士不变。文案「无当前文件 / No file open」失去唯一消费者，删除（编号不复用）。
- **vault 外只读标签的悬停提示**（multi-tabs「vault 外只读标签的可见标记」）：现状已是完整绝对路径，本 change 只在规格里写明它是界面上唯一的路径读数；普通标签的悬停提示（vault 相对路径）不变。
- keymap-commands「行号 gutter 的右键复制」里「与 modeline 路径段同一份语义」改指标签悬停提示。
- 测试观测点迁移：视觉场景里约 235 处把 `.modeline-path` 当「当前文件 / 未保存」读数的断言，改读选中态标签的 `data-path` 与 dirty 点（双 pane 时按文件树高亮解析活跃 pane 的那个标签，读不到判红）；真机场景同步改判据。

## Non-goals

- 不改标签的形态、悬停提示的普通口径、dirty 点样式。
- 不改 modeline 右段（行数 / 图片读数、版本号、栏宽、行号、主题、cron 钮）。
- 不改大纲指示段的内容与交互（标题链、点击开浮层）。
- 不新增设置开关。

## Impact

- 影响的 specs：ui-design-system、multi-tabs、pane-layout、toc-outline、keymap-commands。
- 影响的代码：`src/shell.ts`、`src/main.ts`、`src/style.css`、`src/copy-data.ts` + `文案-Copy.md`；`tests/visual/scenes/**`（新增 `current-doc.ts` 观测 helper）；`scripts/acceptance/scenarios/**`。
- 视觉：modeline 左段变化，含 modeline 的整页基线需要更新——未被原型覆盖，更新前给 Alex 看截图。
- 关联约束：ADR 0002 §6（键入路径少一次 DOM 写入，无新增开销）。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 feat/modeline-slim-jan01，待合并） | 实现提交「feat(modeline): 左段只留大纲指示段」与两次基线提交，见分支 git log |
| released | 否 | 本批不打包 |
| machine PASS | 部分 | 整档 `scripts/gate.sh visual`（HEAD e2154ea3）：`GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1；唯一红项 visual-regression 是 master 上已过期的 9 张整页基线，追加更新后只重跑那两个 spec：`66 passed`、`5 skipped`，退出码 0；零容差复核同读数。合并树整档由编排方统一跑。日志 `.local/missions/jan01/modeline-slim/` |
| native PASS | 否 | 待 lead 合并后统一真机跑批 |
| archived | 否 | 待归档 |
