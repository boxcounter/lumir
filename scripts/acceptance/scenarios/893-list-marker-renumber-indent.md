---
# M-fix（change fix-ordered-list-marker-width-dec02）：有序列表 Enter 自动重排后后代缩进同步。
# 修前现场：在 `8. eight` 行尾按 Enter，上游把 `9. nine` 重排为 `10. nine`（内容列 3→4），
# 但 `   1. child` 仍是 3 空格——按 CommonMark 已不是 nine 的子项（解析深度 2→1）。
# 本场景判 WKWebView 下的落盘源码：子项/孙项缩进随内容列同步 +1，未受影响行不动，
# 一次 ⌘Z 完整还原。解析树嵌套深度归 unit / chromium 层（AX 不暴露列表层级）。
id: "893-list-marker-renumber-indent"
item: 893
tier: full
title: 有序列表 Enter 自动重排（9→10）后子项/孙项缩进同步，一次撤销还原
fixtures: [list-marker-renumber.md]
open: list-marker-renumber.md
marker: "eight"
steps:
  - name: 起点：fixture 打开且缩进是修复前形态
    do: clickEditor
    expect:
      - label: 起点：9. nine 是 9 起号
        file: { path: list-marker-renumber.md, has: '/^9\. nine$/' }
      - label: 起点：子项 3 空格
        file: { path: list-marker-renumber.md, has: '/^   1\. child$/' }
      - label: 起点：孙项 6 空格
        file: { path: list-marker-renumber.md, has: '/^      1\. grand$/' }
      - shot: 起点-重排前
  - name: 光标移到第 2 行（8. eight）行尾
    do: keys
    keys: ["ctrl+n", "ctrl+e"]
  - name: 记录落盘基线（Enter 有没有落地的正观测走磁盘）
    do: record
    as: 重排前基线
    file: list-marker-renumber.md
  - name: 按 Enter（8 起号续行 → 9 插入、原 9 重排为 10）
    do: key
    key: "return"
  - name: 按 ⌘S 落盘（⌘S 发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对
    do: waitForFile
    waitForFile: { path: "list-marker-renumber.md", changedSince: "重排前基线" }
    timeoutMs: 15000
    expect:
      - label: 正观测：Enter 确实落地（文件被写过）——丢键时这条先红
        file: { path: list-marker-renumber.md, changedSince: 重排前基线 }
      - label: 原 9. 已重排为 10.
        file: { path: list-marker-renumber.md, has: '/^10\. nine$/' }
      - label: 子项缩进随内容列 3→4：4 空格
        file: { path: list-marker-renumber.md, has: '/^    1\. child$/' }
      - label: 孙项缩进随父链同步：7 空格
        file: { path: list-marker-renumber.md, has: '/^       1\. grand$/' }
      - label: 对照：旧的 3 空格子项形态 MUST NOT 还在
        file: { path: list-marker-renumber.md, not: '/^   1\. child$/' }
      - label: 对照：旧的 6 空格孙项形态 MUST NOT 还在
        file: { path: list-marker-renumber.md, not: '/^      1\. grand$/' }
      - label: 未受影响的兄弟项仍是 11.（内容列未变，缩进不动）
        file: { path: list-marker-renumber.md, has: '/^11\. ten$/' }
      - shot: 重排后-子项缩进同步

  - name: 一次 ⌘Z 撤销并落盘
    do: keys
    keys: ["cmd+z", "cmd+s", "cmd+s"]
  - name: 撤销后核对
    do: waitForFile
    waitForFile: { path: "list-marker-renumber.md", has: "/^9\\. nine$/" }
    timeoutMs: 15000
    expect:
      - label: 一次 undo 回到按键前：9. nine 回来
        file: { path: list-marker-renumber.md, has: '/^9\. nine$/' }
      - label: 一次 undo 回到按键前：子项 3 空格
        file: { path: list-marker-renumber.md, has: '/^   1\. child$/' }
      - label: 一次 undo 回到按键前：孙项 6 空格
        file: { path: list-marker-renumber.md, has: '/^      1\. grand$/' }
      - label: 对照：10. nine 已不在
        file: { path: list-marker-renumber.md, not: '/^10\. nine$/' }
teardown:
  - label: 收尾：fixture 回到打开时的逐行形态
    file: { path: list-marker-renumber.md, has: '/^9\. nine$/' }
---
# 有序列表 Enter 自动重排后后代缩进同步（change `fix-ordered-list-marker-width-dec02`）

## 这个场景验什么

| 动作 | 修前 | 修后 | 真机判据 |
|---|---|---|---|
| 在 `8. eight` 行尾按 Enter | `9. nine` → `10. nine`，子项仍 3 空格、孙项仍 6 空格 | 子项 4 空格、孙项 7 空格 | 落盘全文逐行正则 + `changedSince` |
| 一次 ⌘Z | （修复与上游同事务） | 一次撤销回到 `9. nine` / 3 / 6 空格 | 落盘全文逐行正则 |

修复面只有**编辑事务**：上游只改编号、不碰后代行；本修复在同一个 Enter 事务里把受影响项
的后代行缩进平移相同列数。保存链路不参与，未受影响的兄弟项（`11. ten`）与其它列表组不动。

## 判据的写法纪律

1. **负向断言配正观测**：旧缩进形态的 `not` 必须与 `file.changedSince` 同时出现——Enter 是
   盲发注入，丢键时「旧形态不在」会静默变绿（REVIEW.md「读不到当成空」条）。
2. **区分度对照**：`/^    1\. child$/`（4 空格）与 `/^   1\. child$/`（3 空格）只差一格，
   修复前后各命中一条；保留两条 `not` 防止「子项被删掉 / 换成别的行」也算通过。
3. **解析树嵌套深度不在本场景内**：真机 AX 不暴露列表层级；它由
   `tests/unit/list-marker-width.test.ts`（真 lezer 解析器）与
   `tests/visual/scenes/list-enter-renumber.spec.ts`（真键位链路）判定。本场景只守落盘源码，
   是嵌套成立的必要条件，不单独宣称解析层已验。

## 已知边界

- `99.`→`100.`、`999.`→`1000.`、多层后代、已有额外缩进、引用 / 围栏代码块后代与 loose list
  空行由单测矩阵覆盖；真机不复跑全矩阵（注入成本与判据增量不成比例）。
- 光标落点只由 Enter 后的源码形态间接约束；精确光标位归单测。
