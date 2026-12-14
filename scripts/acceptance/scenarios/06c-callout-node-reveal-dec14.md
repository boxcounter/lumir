---
# change unify-quote-prefix-reveal-dec14（Alex 2026-12-14 裁决 B + 2a）的 M119 真机探针：callout 内容行退役行级显露、改按节点显露之后，
# 真实 WKWebView 里光标仍能经键盘到达强调定界符旁并在那里编辑（M119 的原缺陷是「光标进入 callout 行时加粗仍是渲染态、到不了定界符」）。
# 同时钉容器前缀恒渲染：光标在该行任一步都不出现 `>`，行首 ⌃F 一步跨过隐藏的 `> `。
# 分布级断言由 chromium + webkit 属性测试守（tests/unit/quote-prefix-reveal-dec14.test.ts、tests/visual/scenes/quote-prefix-reveal-dec14.spec.ts、
# tests/visual/scenes/m119-callout-source.spec.ts）；本场景只验真机键盘通道下的落点与键入字节。
# 反向必红：对修订前构建跑本场景，第 3 步「`>` 不显露」与第 4 步「斜体保持渲染」MUST 判红（修订前光标进该行即整行显露，`> ` 与 `*斜*` 同时可见）。
id: "06c-callout-node-reveal-dec14"
item: 6
tier: full
title: 'callout 内容行按节点显露（M119 真机探针）——键盘到达 `**` 旁并键入，同行斜体保持渲染，`>` 恒不显露'
fixtures: [callout-node-reveal.md]
open: callout-node-reveal.md
marker: "06c 节点显露"
steps:
  - name: 起点：拿前台，光标归到正文首行
    do: clickEditor
    retries: 4
    expect:
      - label: '渲染态：强调定界符与 `>` 都不出现'
        editor: { has: "前粗体中斜后" }
      - label: '渲染态没有 `**`'
        editor: { not: "**" }
      - shot: 01-渲染态
  - name: 光标到 callout 内容行行首（⌃N × 3、⌃A），再 ⌃F 一次
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+a", "ctrl+f"]
    gapMs: 150
    expect:
      - label: 光标在该行（内容起点）时整行仍是渲染态（不再按行显露）
        editor: { has: "前粗体中斜后" }
      - label: 容器前缀不显露
        editor: { not: "/^> /m" }
  - name: '⌃F：光标到「前」之后，贴着 `**`'
    do: key
    key: "ctrl+f"
    expect:
      - label: 光标触及的加粗显露定界符
        editor: { has: "前**粗体**中斜后" }
      - label: '`>` 仍不显露（容器前缀恒渲染）'
        editor: { not: "/^> 前/m" }
      - shot: 02-加粗显露
  - name: '⌃F × 2：越过 `**`，光标在定界符与「粗」之间'
    do: keys
    keys: ["ctrl+f", "ctrl+f"]
    gapMs: 150
    expect:
      - label: 同一行的斜体保持渲染态（节点范围级，不整行显露）
        editor: { not: "*斜*" }
  - name: 在定界符旁键入 X
    do: keys
    keys: ["X"]
    expect:
      - label: 'X 落在 `**` 之后、「粗」之前（光标到达了定界符旁）'
        editor: { has: "前**X粗体**中斜后" }
  - name: 撤销一次
    do: key
    key: "cmd+z"
    expect:
      - label: 一次撤销恢复原文
        editor: { has: "前**粗体**中斜后" }
---

# 06c · callout 内容行按节点显露（M119 真机探针）

合成 fixture `callout-node-reveal.md`：一个 callout，内容行 `> 前**粗体**中*斜*后`。键盘路径：⌃N 到内容行、⌃A 回行首、⌃F 逐步前进。
编辑器断言读 `AXTextArea` 的 value（渲染后的可见文本），隐藏的定界符与 `>` 不在其中。
