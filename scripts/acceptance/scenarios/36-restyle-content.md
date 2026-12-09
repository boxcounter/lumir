---
id: "36-restyle-content"
item: 36
tier: full
title: restyle 内容面真机呈现：doc-title 块（fm 后正文前 + meta 三要素）、callout 双段标签、文件树目录 chevron 与选中行
fixtures: [callout.md]
open: callout.md
marker: "Callout 正文第一行"
steps:
  - name: doc-title 块在场（fm 文档）：标题 + meta 行（行数 · 修改于）
    do: settle
    expect:
      # meta 三要素（N 行 / · / 修改于 M月D日）在 AX 里的**节点粒度**随驱动而变：DSH 驱动与
      # 旧驱动的 dump 都把三段拆成独立 AXStaticText（旧驱动同形态读数见
      # .local/acceptance/2026-12-06-ux-navigation-final-r2/03-table-ctrl-np/ax/ 的 132–134 行），
      # 连续文本正则跨不过节点边界。这里也不走 node：doc-title 挂在编辑器内容里，node 断言按设计
      # 排除 AXTextArea 的后代（README 的 node 行）。判据落在编辑器内容通道（AXTextArea.value，
      # 与场景 28 同一口径），\s* 连接三段——合并 / 拆分两种渲染都命中；meta 缺失时三段不齐，
      # 断言如实判红（「只有标题」「只有正文」都不会在空输入上假绿）。
      # 反向必红（2026-12-09 离线复算，.local/missions/native-preexisting-fails-dec09/reverse-red.log）：
      # 拆分 / 合并两种 dump 都命中；「删掉三段只剩标题」「只留 N 行」两种变异体都判红。
      - label: meta 行的「N 行 · 修改于 M月D日」三段都在（doc-title 块在真机 WKWebView 下渲染）
        editor: { has: '/\d+ 行\s*·\s*修改于 /' }
      - label: 编辑器装载正常（doc-title 是纯插入 widget，不动文档文本）
        editor: { has: "Callout 正文第一行" }
      - shot: doc-title-块

  - name: callout 双段标签（C7）：中文类型名 + 自定义标题在场，源码标记被替换
    do: settle
    expect:
      - label: zh 段「笔记」在场（[!note] 的中文类型标签）
        ax: { has: "笔记" }
      - label: 自定义标题「提示标题」在场
        ax: { has: "提示标题" }
      - label: 反向：源码标记 [!note] 不出现在编辑器文本（widget 替换，不是源码透显）
        editor: { not: "[!note]" }
      - shot: callout-双段标签

  - name: 造一个真目录（vaultWrite 嵌套路径）让文件树出现 chevron 行
    do: vaultWrite
    file: restyle-dir/note-in-dir.md
    content: "# 目录内文档\n\n供 chevron 对齐核对。\n"
    expect:
      - label: 嵌套文件落盘（harness 支持嵌套 vaultWrite）
        file: { path: restyle-dir/note-in-dir.md, has: "目录内文档" }

  - name: 等 watch 增量把新目录刷新进树（同一进程内，不重启）
    do: sleep
    ms: 1000
    expect:
      - label: 目录行 restyle-dir 由 watch 增量刷新进树（运行中可见，不重启）
        ax: { has: "restyle-dir" }

  - name: 点开目录行：chevron 旋转展开、子文件行出现（缩进对齐的观感归截图）
    do: click
    target: { name: "restyle-dir" }
    expect:
      - label: 子文件行 note-in-dir.md 出现（目录真的展开了）
        ax: { has: "note-in-dir.md" }
      - shot: 树-chevron-展开

  - name: 选中目录内文件：chevron 列与选中行的几何读数（AX dump 带 bbox，逐条可核）
    do: open
    file: restyle-dir/note-in-dir.md
    marker: "目录内文档"
    expect:
      - label: 目录内文档已装载
        editor: { has: "目录内文档" }
      - shot: 树-chevron-选中行

  - name: 清理嵌套文件（目录本身由 resetVault 的目录清理带走的口径见 README）
    do: vaultRm
    file: restyle-dir/note-in-dir.md
    expect:
      - label: 嵌套文件已删（不给后续场景留树残留）
        file: { path: restyle-dir/note-in-dir.md, exists: false }
---

# restyle 内容面真机呈现（restyle 追加修复批 M221）

## 这个场景验什么

1. **doc-title 块在真机 WKWebView 下渲染**：fm 文档的标题（basename 去扩展名）+ meta 行
   （路径 · 行数 · 修改于，本 fixture 在 vault 根、路径段省略）。机器判据只钉「meta 段进 AX」
   与「编辑器照常装载」；24px/680/1.28/-0.012em 与「fm 后正文前」的位置判据由 chromium 场景
   `tests/visual/scenes/doc-title.spec.ts` 守（计算属性层），真机只留截图供 Alex 抽审。
2. **callout 双段标签（C7）**：zh 类型名 + 自定义标题都在场、源码 `[!note]` 不透显。
   双段的字号/字重/族色（12.5px/650 + 13px/550）由 chromium 场景 `callout.spec.ts` 守。
3. **文件树目录 chevron**：真目录行（vaultWrite 嵌套路径造出，**不重启**、由 watch 增量刷新
   进树）的 chevron 槽位、展开旋转与选中行缩进对齐——AX dump 的 bbox 是读数证据，对齐观感归
   Alex 抽审（手感/审美不下沉）。

## 已知边界

- vaultWrite 的嵌套路径支持（mkdirp）与 resetVault 的目录清理由本场景同 PR 引入
  （`scripts/acceptance/lib/`）：目录不跨场景残留。
- **vaultWrite 之后必须给一拍再读 AX**（M245 实测，判据不变、只修观测口径）：后端 watch 增量
  在合成 vault 上实测 `flush − 文件 mtime = 104–122ms`（M245 真机日志），新目录行 200ms 内已
  进 DOM；但**紧跟写入的第一次 AX 读取**会与那次刷新抢——AX 枚举本身占着 webview 主线程，
  读到的那一份快照可能还差这一行。M245 五轮真机探针：写完立刻读必 FAIL，先 `sleep 200` 再读
  必 PASS，其后每一次读都 PASS。故这里固定 `sleep 1000`（与 47 的 1200 / 07c 的 2000 同一
  惯例）。**原 finding 的「60 秒内不刷新」是断言链的级联假象**：第一读漏掉目录行 → 下一步点
  不到目录行 → 再下一步 `open restyle-dir/note-in-dir.md` 等的是「左栏出现子文件行」，而目录
  折叠时子行永远不会出现，于是 60s 超时。watch 增量**本就覆盖外部新建目录**，后端与前端各有
  单测钉住（`src-tauri/src/fs_io.rs` 的两个 watch/refine 测试、`tests/unit/tree-increment.test.ts`）。
- 外部新建**文件**（非目录）同一条 watch 路径、无此问题：场景 47 的「树里有 aaa-menu.md /
  aab-tab.md」与「目录行已在树里」三条断言在 2026-09-26 全量真机运行里 PASS
  （证据 `.local/acceptance/2026-09-26/47-file-tree-context-menu/`）。
- chevron 的 0.12s 旋转过渡、对齐像素级观感不进机器判据（同 13-toc 的手感项口径）。
