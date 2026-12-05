---
id: "991-partial-tree-top-dec05"
item: 991
tier: full
title: 大文档篇首：已覆盖的围栏内公式不误装饰，围栏外公式正常渲染
probe: partial-tree
open: partial-tree-dec05.md
marker: "PT-TOP-HEAD"
seed:
  generatedFixtures:
    - name: partial-tree-math
      path: partial-tree-dec05.md
      options: { fillerLines: 24000 }
steps:
  - name: 篇首首次 load 事务（浅层目标已被快照覆盖）
    do: waitForFile
    waitForFile:
      path: "env:acceptance/partial-tree/partial-tree.jsonl"
      jsonl: { event: partial_tree_first_tx, snapshot_partial: true }
    timeoutMs: 120000
    expect:
      - shot: 篇首对照（已覆盖且正确）
      - label: 文档已打开
        editor: { has: "PT-TOP-HEAD" }
      - label: 围栏内块公式不发布（浅层已覆盖 + 词法跳过）
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, deco_shallow: none }
      - label: 围栏内行内公式不发布（共享判定路径）
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, dom_shallow_inline: false }
      - label: 围栏内 wikilink 不发布
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, dom_shallow_wiki: false }
      - label: 围栏外合法块公式正常发布（正对照）
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, deco_shallow_outside: block }
---

探针说明：与 990 同一生成器；不 seed 阅读位置，打开即篇首。浅层围栏位于前 3000 字符内，
首次 load 事务的快照已覆盖它，因此这是「解析已完成且正确」的正对照：围栏内块公式 / 行内 /
wikilink 都不发布，同一屏里的围栏外块公式正常渲染。
