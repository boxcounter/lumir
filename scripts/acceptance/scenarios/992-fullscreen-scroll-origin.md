---
id: "992-fullscreen-scroll-origin"
item: 992
tier: full
title: 表格全屏每次打开的滚动位置为原点（宽表接宽表，不继承上一次滚动）
fixtures: [table-fullscreen-wide.md]
open: table-fullscreen-wide.md
marker: "滚动原点场景"
config:
  keys: { "Cmd-j": "table.toggle-fullscreen" }
steps:
  - name: 终态：两张宽表都渲染成 AX 表（两张都是命令靶子，正观测才有区分度）
    expect:
      - label: 第一张宽表在 AX 里
        ax: { has: "AXTable (Markdown 表格 1)" }
      - label: 第二张宽表在 AX 里
        ax: { has: "AXTable (Markdown 表格 2)" }
      - shot: 终态

  - name: 宽表 A：caret 进表 → 打开全屏
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: caret 已进宽表 A
        ax: { has: "Markdown 表格 1" }
  - name: 执行 table.toggle-fullscreen（⌘J）打开宽表 A 的遮罩
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着（标签栏从 AX 树消失）
        ax: { not: "关闭 table-fullscreen-wide.md" }
      - shot: 宽表 A 打开

  - name: 在遮罩里横向滚到中间（制造「非原点」状态；滚动的落点与方向真机标定）
    do: scroll
    target: { x: 600, y: 400 }
    dx: 6
    expect:
      - label: 滚动调用生效（滚动位置读数见判据口径）
        ax: { not: "关闭 table-fullscreen-wide.md" }

  - name: Esc 关闭宽表 A 的遮罩
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 table-fullscreen-wide.md" }

  - name: 宽表 B：caret 进表 → 打开全屏（关键：读初始滚动位置）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 2" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: caret 已进宽表 B
        ax: { has: "Markdown 表格 2" }
  - name: 执行 table.toggle-fullscreen（⌘J）打开宽表 B 的遮罩
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 table-fullscreen-wide.md" }
      - shot: 宽表 B 打开（Alex 对照：应停在最左，不是宽表 A 滚到的位置）
---

# 992 表格全屏每次打开的滚动位置为原点（宽表接宽表）

真机（WKWebView）层的行为验收：`table.toggle-fullscreen` 打开的全屏遮罩，每次打开时内容器的初始
滚动位置必须为原点，不继承上一次打开（上一张宽表滚到中间后关闭）留下的位置。

## 覆盖（对应 `openspec/changes/fix-fullscreen-scroll-origin-dec11/tasks.md`）

| 任务 | 本场景的承接 |
|---|---|
| 4.1 扩展表格全屏场景 | 本文件 + `fixtures/table-fullscreen-wide.md`；触发走 `[keys]` 绑定的 ⌘J |
| 4.3 滚动位置读数通道 | 见下「判据口径」的未完成项——本场景目前只走完序列 + 截图，原点断言待读数通道 |

## 判据口径（为什么这么写，以及未完成项）

- **序列完整、断言留白**：本场景把「打开宽表 A → 横向滚动 → 关闭 → 打开宽表 B」完整走一遍并留截图，
  但「宽表 B 初始滚动位置为原点」这一步目前没有机器断言——AX 不暴露滚动位置
  （`scripts/acceptance/README.md` 已知边界），且 AX 文本对滚出内容照样有节点（M178），
  所以不能靠「哪个 cell 可见」判。
- **读数通道是待办**：原点断言需要一个滚动位置读数通道（读 `.lumir-table-fs-panel` 的
  `scrollLeft` / `scrollTop`），复用 `scroll-probe` 的注入模式或验收 dev-server 探针。
  该通道落地前，本场景的真实机器验证退化为「截图 + Alex 目测」——这正是本文件保留 `shot` 的原因。
- **代码块同款**：`code-block-fullscreen` 有同一缺陷，视觉层由 `tests/visual/scenes/m277-code-block-fullscreen.spec.ts`
  的 5.5c 覆盖（chromium/webkit 两引擎）；真机层对称场景待同一读数通道落地后补。
