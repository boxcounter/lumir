---
id: "40w-table-fullscreen-wrap"
item: 40
tier: full
title: 表格全屏折行钮：窄表无钮、宽表有钮并可点击折行、关闭再开回到不折行、不改写源文件
fixtures: [table-fullscreen-wrap.md]
open: table-fullscreen-wrap.md
marker: "折行场景"
config:
  keys: { "Cmd-j": "table.toggle-fullscreen" }
steps:
  - name: 基线：记录编辑器内容与磁盘文件（供末尾逐字节比较）
    do: recordEditor
    as: before
    expect:
      - label: 打开前标签栏在 AX 树里（遮罩打开后它会消失，这条是那个变化的对照）
        ax: { has: "关闭 table-fullscreen-wrap.md" }
  - name: 基线：磁盘文件
    do: record
    file: table-fullscreen-wrap.md
    as: doc
    expect:
      - label: 磁盘基线已记下
        file: { path: table-fullscreen-wrap.md, exists: true }

  - name: 窄表：caret 进表 → 打开全屏
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: 焦点在编辑器正文（命令发得出去的前置）
        ax: { focused: "AXTextArea" }
  - name: 打开窄表全屏
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着（标签栏从 AX 树消失；这条是下一条负向断言的正观测）
        ax: { not: "关闭 table-fullscreen-wrap.md" }
      - label: 窄表放得下，遮罩里没有折行钮
        ax: { not: "智能折行" }
      - shot: 窄表全屏（无折行钮）
  - name: Esc 关闭窄表
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 table-fullscreen-wrap.md" }

  - name: 宽表：caret 进表 → 打开全屏
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 2" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 打开宽表全屏
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 table-fullscreen-wrap.md" }
      - label: 宽表放不下，遮罩里有折行钮（正观测：与上面窄表的「没有」是同一条断言的反面）
        ax: { has: "智能折行" }
      - shot: 宽表全屏（默认不折行，右上方有折行钮）
  - name: 点击折行钮
    do: clickInNode
    target: { role: "AXCheckBox", name: "智能折行" }
    expect:
      - label: 遮罩仍开着（点钮不关遮罩）
        ax: { not: "关闭 table-fullscreen-wrap.md" }
      - label: 钮仍在（折行态下它是「恢复不折行」的开关）
        ax: { has: "智能折行" }
      - shot: 宽表折行态（整表填满面板宽度、无横向滚动；列宽观感归 Alex，只留截图）
  - name: 再点一次回到不折行
    do: clickInNode
    target: { role: "AXCheckBox", name: "智能折行" }
    expect:
      - label: 遮罩仍开着
        ax: { not: "关闭 table-fullscreen-wrap.md" }
      - shot: 取消折行后（回到自然宽，可横向滚动）
  - name: 点钮置为折行态后 Esc 关闭
    do: clickInNode
    target: { role: "AXCheckBox", name: "智能折行" }
    expect:
      - label: 折行态已置位（遮罩仍开着）
        ax: { not: "关闭 table-fullscreen-wrap.md" }
  - name: Esc 关闭宽表
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 table-fullscreen-wrap.md" }
  - name: 重新打开同一张宽表：不记忆折行态
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着、折行钮在
        ax: { has: "智能折行" }
      - shot: 重开后（应为不折行的自然宽；与上一张折行态截图对照）
  - name: Esc 收尾
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 table-fullscreen-wrap.md" }

  - name: 全程不改写源文件（ADR 0003 §3）：编辑器内容与磁盘文件逐字节不变
    expect:
      - label: 编辑器内容仍在（「折行场景」标题在场；逐字节不变由磁盘 sha256 判——编辑器 AX 值对标题 # 标记读数不稳定，不能作逐字节判据）
        editor: { has: "折行场景" }
      - label: 磁盘文件 sha256 与基线相同
        file: { path: table-fullscreen-wrap.md, unchangedSince: doc }
      - shot: 收尾
---

# 40w 表格全屏折行钮（propose-table-fullscreen-wrap-dec11）

真机（WKWebView）层的行为验收：全屏里的「智能折行」钮只在表放不下时出现；点它折行填满面板宽度，
再点恢复；每次打开都回到不折行。**只写不跑**：本场景随实现同批提交，真机执行排在「待真机时段」。

## 覆盖（对应 `openspec/changes/propose-table-fullscreen-wrap-dec11/tasks.md` 4.2）

| 不变量 | 本场景的承接 |
|---|---|
| 窄表无钮、保持自然宽 | 「打开窄表全屏」：遮罩开着（标签栏消失）且 AX 里没有「智能折行」 |
| 宽表有钮、默认不折行 | 「打开宽表全屏」：AX 里有「智能折行」 + 截图 |
| 点钮折行、再点恢复、不关遮罩 | 两次 `clickInNode`（AXButton）后遮罩仍开着 |
| 不记忆 | 折行态下 Esc 关闭再开：截图为不折行自然宽 |
| 不改写源文件 | 末尾 `editor.unchangedSince` + `file.unchangedSince` |

## 判据口径与已知边界

- **负向配正观测**（REVIEW.md「读不到当成空」条）：窄表的「没有钮」与宽表的「有钮」用同一条 AX 文本断言
  的两面；遮罩是否开着由「标签栏从 AX 树消失」独立钉住。
- **折行态本身不在 AX 里机验**：钮的 `aria-pressed`、表宽是否等于面板宽、列宽是否保序，AX 树读不到几何与
  按下态（见 README「AX 不给几何」）；这些不变量由视觉层判（`tests/visual/scenes/table-fullscreen-wrap-dec11.spec.ts`
  与 `harness-table-fullscreen-wrap-dec11.spec.ts`，Chromium + WebKit），真机层只留**截图证据**，
  折行后的列宽观感与钮的位置是否顺手归 Alex 手感裁决，不下沉。
- **折行态的「已按下」标记**：「点钮后折行态已置位」只能由随后一张截图（与取消折行后的截图对照）旁证。
- **求解耗时与画布估计准确率（tasks 4.4）**：真实 WKWebView 下的单次任务耗时与「估计折行数 vs 真实折行数」
  读数需要读数通道，本场景不承接，仍标「待真机时段」。
- 对话面板里的表格全屏共用同一个钮与能力，其真机验收不另起场景（视觉层已含 WebKit 读数）。
