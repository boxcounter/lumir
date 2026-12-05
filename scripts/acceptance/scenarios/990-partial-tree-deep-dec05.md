---
id: "990-partial-tree-deep-dec05"
item: 990
tier: full
title: 大文档恢复位置：部分语法树下缩进 / HTML 块公式不误装饰，树覆盖后合法公式收敛
probe: partial-tree
seed:
  registry:
    - { id: pt-dec05, path: $vault, lastOpenedAt: 1764892800000 }
  sessions:
    pt-dec05: { tabs: [partial-tree-dec05.md], active: partial-tree-dec05.md }
  generatedFixtures:
    - name: partial-tree-math
      path: partial-tree-dec05.md
      options: { fillerLines: 24000, positionPath: reading-positions/pt-dec05.json }
steps:
  - name: 首次 load 事务（快照树未覆盖深目标）
    do: waitForFile
    waitForFile:
      path: "env:acceptance/partial-tree/partial-tree.jsonl"
      jsonl: { event: partial_tree_first_tx, snapshot_partial: true }
    timeoutMs: 120000
    expect:
      - shot: 首次 load（部分树）
      - label: 深目标已恢复到可见位置
        editor: { has: "PT-DEEP-TARGET" }
      - label: 缩进代码块内的块公式在 unknown 时不发布
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, deco_indent: none }
      - label: HTML 块内的块公式在 unknown 时不发布
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, deco_html: none }
      - label: 围栏块公式在 unknown 时也不发布（排除性对照）
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, deco_fence: none }
      - label: 合法围栏外公式此刻也是 unknown（暂不发布）
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_first_tx, deco_outside: none }

  - name: 树覆盖事务（无 doc / selection 变化）
    do: waitForFile
    waitForFile:
      path: "env:acceptance/partial-tree/partial-tree.jsonl"
      jsonl: { event: partial_tree_covered, doc_same: true, selection_same: true }
    timeoutMs: 120000
    expect:
      - shot: 树覆盖后
      - label: 合法围栏外公式在树覆盖后发布（证明树推进重算）
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_covered, deco_outside: block }
      - label: 缩进代码块仍无块公式
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_covered, deco_indent: none }
      - label: HTML 块仍无块公式
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_covered, deco_html: none }
      - label: 覆盖重算没有改文档
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_covered, doc_same: true }
      - label: 覆盖重算没有改选区
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_covered, selection_same: true }
      - label: 围栏内 wikilink 在完整树下仍不发布（共享判定路径）
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_covered, dom_fence_wiki: false }
      - label: 围栏内行内公式在完整树下仍不发布
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_covered, dom_fence_inline: false }

  - name: 选择变化（不改文档）
    do: doubleClick
    target: { x: 500, y: 540 }
    settleMs: 400
    expect:
      - label: 双击后深目标仍在视口内
        editor: { has: "PT-DEEP-TARGET" }

  - name: 选择事务后的对照
    do: waitForFile
    waitForFile:
      path: "env:acceptance/partial-tree/partial-tree.jsonl"
      jsonl: { event: partial_tree_after_selection, doc_same: true }
    timeoutMs: 30000
    expect:
      - shot: 选择事务后
      - label: 选择后文档未变
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_after_selection, doc_same: true }
      - label: 选择后缩进代码块仍无块公式
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_after_selection, deco_indent: none }
      - label: 选择后 HTML 块仍无块公式
        file:
          path: "env:acceptance/partial-tree/partial-tree.jsonl"
          jsonl: { event: partial_tree_after_selection, deco_html: none }
---

探针说明：2.4MB 级合成文档由 `seed.generatedFixtures` 的 `partial-tree-math` 生成器在起 app
前写入验收 vault；阅读位置种子由同一生成器写进隔离配置目录。场景只断言探针报告（装饰 facet、
快照覆盖、文档 hash / 选区），不把大文档正文塞进 YAML。围栏内 `$$` 是词法跳过的排除性对照，
真正可达的是缩进代码块与 HTML 块；围栏外公式是合法正对照。
