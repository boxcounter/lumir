---
# 266i — 不经组合的输入族探针（change propose-table-selection-shape-dec09 design §14.6 / DS14-P2-6，dev-only，人工协作）。
# 覆盖 design §14 明确「不经组合的输入不进收拢会话，由事务层兜底按直接输入族改写成一次 rectEdit（一个撤销步）」的三条路径：
#  (1) 不经输入法 insertText 整句；(2) macOS 听写一句；(3) 不带组合的 keydown 229 后接 insertText（Chatterfly 式）。
# 每条断言：一次 ⌘Z 回原文与矩形、表结构不变（管道符逐字节保留）。机器段建矩形、按 ⌘Z、读见证；听写与 Chatterfly 由人完成。
# 每个 sleep 窗口先点一下 Lumir 标题栏（把窗口做成前台）再操作。
id: "266i-non-composition-input"
item: 266
tier: evidence
title: 探针——矩形上不经组合的 insertText / 听写 / Chatterfly 整句，一次 ⌘Z 回原文与矩形（dev-only，人工段）
fixtures: [table-rect-ime.md]
open: table-rect-ime.md
marker: "表格矩形 IME 探针"
steps:
  - name: 写成最小表格（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-rect-ime.md
    content: "# probe\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| cx | d | 甲 |\n"
  - name: 重启并等文档重载
    do: restart
    expect:
      - label: 重启未留下 dirty 守卫
        ax: { not: "（未保存）" }
  - name: 起点：焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
  - name: P1 点进数据行 cx 格（AXTable 两行三列：dx 0.17 = 首列、dy 0.75 = 数据行）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.17
    dy: 0.75
  - name: P1 ⌃A 到 cx 格内容起点
    do: key
    key: "ctrl+a"
  - name: P1 ⇧→ ×3 建 cx、d 两格矩形
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200
  - name: P1 见证矩形已建好（清空事务序记录）
    do: editorWitness
    witness: { tag: "rect-ime-i-rect", declaredRoute: "cgevent" }
  - name: 人工窗口 30 秒——先点一下 Lumir 标题栏，用**不经输入法**的方式插入整句（如第三方输入工具的英文整句、或关掉输入法的 insertText），不要用拼音
    do: sleep
    ms: 30000
  - name: P1 见证整句插入结果与事务序
    do: editorWitness
    witness: { tag: "rect-ime-i-inserttext", declaredRoute: "type_text" }
  - name: P1 ⌘Z 一次
    do: key
    key: "cmd+z"
    gapMs: 400
  - name: P1 见证一次撤销结果
    do: editorWitness
    witness: { tag: "rect-ime-i-undo", declaredRoute: "press_key" }
    expect:
      - label: 一次 ⌘Z 回原文（不经组合的输入是一个撤销步）
        file:
          path: "env:acceptance/editor-witness/rect-ime-i-undo.jsonl"
          jsonl: { doc: "# probe\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| cx | d | 甲 |\n" }
      - shot: 01-整句撤销后
---

# 266i —— 不经组合的输入族探针

合同：editor-live-preview「cell 矩形选区上的编辑」的「事务层兜底」——不经组合的插入（`insertText` / `insertReplacementText`）
由事务层兜底按直接输入族改写成一次 rectEdit，是一个撤销步，一次 ⌘Z 回原文与矩形、表结构不变。

## 跑法

```bash
node scripts/acceptance/run.mjs 266i
```

## 人工段（登记为人工观察项，读数落 .local/acceptance/<日期>-ime-input/ledger.md）

| 行 | 操作 | 期望（合同） |
|---|---|---|
| I1 | 关掉输入法，在矩形上用 insertText 整句（如英文整句） | 整句进左上格、其余格清空；一次 ⌘Z 回原文与两格选区；管道符逐字节保留 |
| I2 | macOS 听写一句（系统听写，整句插入） | 同 I1；若听写走 marked text + 组合事件则归 IME 收拢会话路径，同样一次 ⌘Z |
| I3 | 拼音输入法开着，先发一次**不带组合**的 keydown 229（切中英文按到 Shift），随后 insertText 整句（Chatterfly 式） | 同 I1；keydown 229 不误触收拢（挂点已删）、整句是一个撤销步 |

## 判据边界

- 听写与 Chatterfly 无机器注入通道，登记为人工观察项；机器段只判 I1 的「整句是一个撤销步」。
- 点位按 AXTable 节点相对位置，首跑按 shots 复核；`rect-ime-i-rect` 的 anchor/head 断言兜住点错格（由 266g 同款 fixture 复用）。