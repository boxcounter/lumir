# Change: tab-shift-preserves-columns-dec14

- 状态: 节点 1 已裁决（Alex 2026-12-14 选 A），实现中（分支 tab-shift-preserves-columns-dec14）

## 依据

已归档 change fix-tab-sibling-follow-dec14 的「待裁决的后续」：缺陷 (1)——TAB 在行首插空格后，marker 后那个 tab 的展开宽度随之改变，项的内容列跟着动，例如 `\t- \tb` 右移后首行正文变成缩进代码块。⚠ 裁决点 1 的选项 A 是「必要时把 marker 后的空白重写为等宽空格」。

Alex 2026-12-14 裁决原话：「选 A。」

按 lead 向 Alex 讲解的口径落地：不写成「tab 会变宽时换成空格」的条件特例，而是重新定义 Tab / Shift-Tab：把这一行（及跟随移动的续行）的内容整体移动 N 列；移动后，行首到正文之间每个字符的屏幕位置恰好是原位置 ± N。合同里「只改行首空白」这条限制由该定义取代。

## Why

合同只允许写行首空白时，marker 后的 tab 会随起始列改变展开宽度（4 列制表位）。属性测试里这一类共 3264 例（同级联动测试）被记为「待裁决」、不判失败；内容列测试里同类样本被排除在定义域外。用户可见症状是 TAB 后首行正文变成缩进代码，或续行脱离、SHIFT+TAB 回不到原结构。

## What Changes

- 合同：keymap-commands「列表行缩进键与有序编号重排」MODIFIED。新增「列位移定义」与不变量；最小写回增加「marker 后空白段等宽重写」一类；同级联动场景的期望输出更新；新增三个场景（tab 变宽、编号重排宽度变化、只有空格的写法逐字节不变）。
- 代码：`src/list-indent.ts` 新增 `preserveColumns`，在已有 changes 之后补写 marker / 任务框之后含 tab 且展开宽度会变的空白段。步长逻辑不变。
- 测试：两份属性测试撤掉「待裁决」与定义域外排除，全分布严格断言，并加「marker 列到内容列宽度不变」断言。
- ADR 0013 第 4 条让步次序新增一档（显示与结构都不变时允许改写空白字符的写法），本 change 是首个实例。

## 不变量

TAB / SHIFT+TAB 把一行（及跟随移动的续行）的内容整体移动 N 列：写入点到正文第一个字符之间每个字符的屏幕列 SHALL 恰好是原列 ± N，写入点之前不动。推论：项自身「marker 列到内容列」宽度不变；TAB → SHIFT+TAB 后结构（每行 ListItem 链、是否缩进代码块）与正文列还原，文件不要求逐字节还原。

属性测试：
- `tests/unit/list-tab-sibling-follow-dec14.test.ts`：全组合 14256 例中满足前置的 10548 例全部严格断言（此前 7284 判定 + 3264 待裁决）。
- `tests/unit/list-tab-content-column-dec14.test.ts`「行首缩进含 tab × 续行」：此前宽度变化样本 `cases--; continue`，现计入并断言宽度不变，13002 例。

反向必红（去掉 `preserveColumns` 补写，证据 `.local/missions/tab-shift-preserves-columns-dec14/reverse-red.log`）：同级联动全组合 7020 / 10548 条违反；内容列 × 续行全组合 5639 / 13002 条违反；两处定点用例红。修订后全部 0 违反。

常规写法逐字节不变：评审 fix-list-tab-offset-dec14 r1 的差分探针（`zz-diff.mts`，前 2000 例为常规写法）对 origin/master 与本分支：`REG {"n":2000,"same":2000}`。全分布 2632 例里 TAB 结果不同 84 例，均为含 tab 写法；SHIFT+TAB 结构与正文列还原失败数修订前后同为 75。

## Impact

- 代码：`src/list-indent.ts`。无配置、无数据迁移。
- 视觉 / 真机：m239-list-tab-indent 视觉 spec；真机场景 43 / 888 / 890 回扫需 lead 申请时段。

## 节点 2：归档记录（实现完成后填写）
