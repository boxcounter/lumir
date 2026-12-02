# Design: 列表每层缩进由 +2 个 marker 单位降为 +1

- Change ID: `refine-list-hanging-indent-dec02`
- 日期: 2026-12-02
- 前序裁决：Alex 2026-12-02——另立视觉 change，每层额外缩进 +2 → +1；不新增配置，不改源码缩进；
  节点 1 通过
- 基线：`73439b20`（CommonMark 显示编号，change `change-commonmark-ordered-list-display-dec02`）

## 1. 现状

列表渲染的横向几何全部由 `src/preview/lists.ts` 的组模型给出，单位是 **marker 宽度单位**
（当前层标记字号下数字 `0` 的 canvas 宽度；字号档按深度取 13.5 / 13 / 12.5px）。

| 位置 | 现行行为 |
|---|---|
| `groupContext(list, ancestor)` | `indent = (ancestor?.body ?? 0) + (parent ? 2 : 0)` |
| `estimateGroup` / `createGroupScan` | `body = context.indent + shape.width` |
| `groupItemShape` | `width = display.length + (task ? 3.5 : 0) + 1`（尾 1 单位是 marker 的 1ch 右内边距） |
| `build()` | 行样式 `--lp-list-body: body × unit`、`--lp-list-marker: width × unit` |

因此任意嵌套项的内容列（单位数）是：

```
body(n) = body(n-1) + 2 + width(n)        （当前）
body(n) = body(n-1) + 1 + width(n)        （目标）
```

顶层 `body = width`（`indent = 0`）。`body` 乘以**本层**的 `unit` 得到像素值；父层 `body` 的
单位数在子层重新按子层 `unit` 换算，所以递推是「单位数」上的恒等式，不是「父层像素 + 常数」。

## 2. 目标口径：每层恰好一个 marker 宽度单位

`groupContext` 的嵌套增量 `2 → 1`，其余一律不动：

- 顶层项：内容列 = 本组 marker 宽（不变）。
- 嵌套项：内容列 = 父组内容列 + **1 个 marker 宽度单位** + 本组 marker 宽。
- 「1 个单位」就是数字 `0` 在当前层标记字号下的宽度；`marker 右缘 = 内容列` 的悬挂关系不变
  （marker 盒由 `text-indent: -var(--lp-list-marker)` 推到内容列左侧，右缘贴内容列，
  尾 1ch 内边距形成标记与正文的可见间隔）。

选择 1 而不是其他值：1 个单位正是「一个数字宽」，与 CommonMark 渲染器（Obsidian / GitHub /
Typora）的层级步进观感一致；0 会让子层 marker 与父层正文重叠；≥2 就是现状（Alex 判定偏松）。
系数写进 requirement 后，任何「按层级/主题/字号调系数」的改动都必须先改规格。

## 3. 为什么改渲染层而不是源码缩进

- 源码缩进由 CommonMark 解析语义决定（ul 2 空格、`1. ` 3 空格、多位编号更宽），也由 TAB /
  SHIFT+TAB 的行模型（`src/list-indent.ts`）与 Enter 续行写入。把它压成 1 个字符会改变解析结果
  （嵌套可能塌成同级），直接违反「不改源码」与 ADR 0003 §3。
- 渲染层的 `--lp-list-body` 本来就是显示口径：源码结构不变、显示列收紧，正是 live preview
  相对源码的既有自由度（与 lazy continuation 的渲染归属同一层）。

## 4. 影响面核对

| 面 | 是否受影响 | 说明 |
|---|---|---|
| 顶层列表 | 否 | `indent = 0`，`body = width` 不变 |
| 嵌套列表（任意类型 / 位数 / 任务项） | 是 | 每层少 1 个单位；深度 d 的累计左移 = d−1 个单位 |
| marker 宽度 / 编号 / glyph / 字号档 | 否 | `groupItemShape` / `orderedItemLabel` / `MARKER_FONT_RATIOS` 未改 |
| 源码字节 / 解析深度 | 否 | 没有写入路径；测试断言文档逐字节不变 |
| TAB / SHIFT+TAB / Enter 续行 | 否 | `src/list-indent.ts`、`src/enter-indent.ts` 未改 |
| 裸 marker 行 / lazy continuation | 否 | 裸行走自己的 `body = markerFrom − line.from + width`；lazy 行不施 `--lp-list-body` |
| 引用内列表 | 随递推收紧 | 与正文列表同一套 `groupContext`，没有单独口径 |
| 纵向几何（L8）/ 光标几何（C1） | 否 | 只改横向内容列的数值；纵向 padding 与行盒仍为 0 / 行盒 |

## 5. 测试矩阵（先红后绿）

### 5.1 单元（真 lezer 解析器，`tests/unit/list-hanging-indent.test.ts`）

对每份 fixture 递归求出每个列表组（祖先组显式传入 `createGroupScan`），断言：

1. `body === (parent ? parent.body + 1 : 0) + width`——递推本体；
2. `body − width − parent.body === 1`——「父内容列 → 子 marker 左缘」恰好 1 个单位
   （这是对 +1/+2 有区分度的判据；+2 时该值 = 2）；
3. `depth === parent.depth + 1`，顶层 `depth === 1`；
4. `width` 等于该组最大显示标记的字符数 + 任务标记 3.5 + 1；
5. 单项组另断言 `estimateGroup`（首帧估算）与扫描逐项相等；
6. fixture 覆盖 1–4 层 × ul / ol / task × marker 宽 1 / 9 / 10 / 100 × 同级混合宽度
   （组宽取组内最大）；
7. 断言输入 `Text` 的 `toString()` 与 fixture 逐字节相同（纯函数无写入路径的显式对照）。

### 5.2 视觉（chromium，`tests/visual/scenes/lists-hanging-indent.spec.ts`）

真实渲染下逐层读取行内 `--lp-list-body` / `--lp-list-marker`、`padding-inline-start`、
marker 盒右缘与正文首字符 x，断言：

1. 顶层：`body px == marker px`；
2. 嵌套：`bodyChild == (parentBody / unitParent + 1) × unitChild + markerChild`
   （`unit = marker / 组宽单位数`，用每层一个纯 bullet 的标定链取得；+2 时该式差 1 个单位）；
3. `padding-inline-start == --lp-list-body`、marker 盒右缘 == 内容列、正文首字符 x == 内容列
   （±1px）；
4. 文档字节不变、渲染出的层级数 = fixture 的嵌套深度（解析深度未被压平）；
5. 主题 light / dark / eink 各跑一遍上述递推；字号 +1 档后再跑一遍——单位像素随字号变，
   系数 1 不变；
6. 候选截图（仅当 `LUMIR_HANGING_INDENT_CAPTURE` 置位时写盘），不进基线。

### 5.3 反向必红

实现完成后把 `groupContext` 的增量临时改回 `2`，单元与视觉的目标断言 MUST 逐条判红；
恢复 `1` 后 MUST 全绿。两次读数落 `.local/probes/list-hanging-indent-dec02/`。
断言的区分度来自第 5.1 条第 2 款与第 5.2 条第 2 款——其余「组内一致 / 层级递增」类断言在
+2 下同样成立，不得当作本 change 的验收判据（REVIEW.md「断言等价于子串，没有区分度」条）。

## 6. 视觉变化清单（供 Alex 裁决候选图时对照）

预期变化只有**横向**：深度 ≥2 的列表行，每一层比现状左移 **1 个 marker 单位**（默认字号下
实测约 8.11px；深度 d 累计 d−1 个单位）。具体：

- 子层 marker 与其正文、以及该层的真续行（`--lp-list-body` 承担）一起左移；
- 深度 1 的列表、非列表正文、标题、代码块、表格、引用前缀位置不动；
- 字号、字重、颜色、行高、纵向间距全部不变；marker 宽度与显示编号不变；
- 文档字节与解析深度不变。

### 裁决记录（2026-12-03）

Alex 2026-12-03 对三主题（light / dark / eink）的 before / after / diff 候选明确「通过」，
批准 **+1 的实际效果**；候选位于主仓 `.local/reviews/list-hanging-indent-dec02/`（git 外）。
批准范围**仅限候选图展示的变化**——深度 ≥2 的列表行每层左移 1 个 marker 单位，深度 1 与
非列表内容不动；**不扩大为允许候选外的任何变化**。现有视觉基线未改；K3 独立复核
（clean / merge，bound `d6a9e891`）确认目标 diff 不涉及既有 baselines。全量视觉与基线更新
归主会话。

## 7. 替代方案与被否原因

| 方案 | 否因 |
|---|---|
| 每层 +0（子 marker 贴父正文） | marker 与父正文重叠，不可读；且不再是「一个数字宽」的层级步进 |
| 保留 +2，用 CSS 负 margin 视觉收窄 | 内容列与 marker 盒、续行、光标几何会分叉；同语义两处真源 |
| 新增 `editor.list_indent` 配置 | Alex 裁决不新增配置；系数是渲染口径，不是用户偏好 |
| 改源码缩进（TAB 写 1 空格） | 改变 CommonMark 解析结果，违反不改源码铁律 |
| 只改 CSS `padding` 常量 | 悬挂缩进按 canvas 测量的 marker 宽度递推，写死常量会在换字号 / 字体时错位 |
