---
id: "890-logical-line-selection-tab"
item: 890
tier: full
title: 折行逻辑行扩选 → 列表缩进端到端：两次 ⌃⇧N 恰好覆盖 ALPHA、BRAVO 两条逻辑行（折行只计一行），⌘J 只缩进这两行、CHARLIE 逐字节不动，一次撤销还原
fixtures: [logical-line-tab.md]
open: logical-line-tab.md
marker: "ALPHA"
config:
  keys: { "Cmd-j": "editor.list-indent" }
steps:
  - name: 起点：fixture 可读、[keys] 覆盖生效
    do: record
    as: 原始基线
    file: logical-line-tab.md
    expect:
      - label: 基线文件存在且可读（读不到一律 FAIL）
        file: { path: logical-line-tab.md, exists: true }
      - label: "[keys] 覆盖已生效（没写进去则后面的 ⌘J 全是空转）"
        file: { path: env:config.json, has: "\"Cmd-j\": \"editor.list-indent\"" }
      - label: fixture 形态：ALPHA 是一条没有硬换行的长逻辑行（形态检查，不是折行证据）
        file: { path: logical-line-tab.md, has: "/^- ALPHA 这一条列表项.*再补一句让行长足够富余。$/" }
      - shot: 起点

  # 折行前提的机器判据（REVIEW.md「假绿」条的防线：先造一个必须让它 FAIL 的输入）：
  # 源文件里「长文本 + 没有硬换行」只是形态，宽度 / 字体 / 缩放一变就可能不折行。这里用
  # dev-server 只读探针读**当次 WKWebView** 的 CM 几何：`minRows: 2` 在动作内判，不满足即
  # StepError（场景排版前提失败，不是产品缺陷）。探针只读 EditorView，不 dispatch、不改文档。
  - name: 机器前提：ALPHA 在当次 WKWebView 里真实软折成多屏（只读几何探针）
    do: layoutProbe
    layout: { line: 2, minRows: 2 }
    expect:
      - label: 探针报告已落隔离 env（读不到一律 FAIL，不允许在空值上比较）
        file: { path: "env:acceptance/layout/*.jsonl", exists: true }
      - label: 报告来自当次 WKWebView 的真实折行（驱动按 CM 折行点 + 行元素高度判 wrapped）
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 2, wrapped: true } }
      - shot: 01-折行前提

  - name: 建立编辑器焦点（点编辑器顶边；新会话光标在文档首行）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里（键盘注入的前置）
        ax: { focused: "AXTextArea" }

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 光标下移到 ALPHA 行行首（一拍 ⌃N：第 1 行是 ZULU）
    do: keys
    keys: ["ctrl+n"]
    expect:
      - label: 纯光标移动不碰文档（正向锚点：编辑器此刻可读）
        editor: { has: "BRAVO" }

  - name: ⌃⇧N 两次——按逻辑行扩选 ALPHA 与 BRAVO（ALPHA 折行只计一行）
    do: keys
    gapMs: 500
    keys: ["ctrl+shift+n", "ctrl+shift+n"]
    expect:
      - label: 扩选手势不改文档（sha256 + mtime 双比）
        file: { path: logical-line-tab.md, unchangedSince: 原始基线, mtimeUnchangedSince: 原始基线 }
      - label: 渲染态仍可读（正向锚点）
        editor: { has: "CHARLIE" }
      - shot: 02-两次逻辑行扩选

  - name: ⌘J（editor.list-indent；Tab 键在真机不可注入，见正文）
    do: key
    key: "cmd+j"
    expect:
      - label: 焦点仍在编辑器里（命令命中即消费）
        ax: { focused: "AXTextArea" }

  - name: 按 ⌘S 落盘（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对逐行缩进
    do: waitForFile
    waitForFile: { path: "logical-line-tab.md", has: "/^  - ALPHA 这一条列表项/" }
    timeoutMs: 15000
    expect:
      - label: ALPHA 缩进一层（折行的逻辑行只动一次行首）
        file: { path: logical-line-tab.md, has: "/^  - ALPHA 这一条列表项/" }
      - label: 反向：ALPHA 顶格形态不再存在
        file: { path: logical-line-tab.md, not: "/^- ALPHA /" }
      - label: BRAVO 缩进一层（第二次 ⌃⇧N 纳入的整行）
        file: { path: logical-line-tab.md, has: "/^  - BRAVO 第二条列表项$/" }
      - label: 反向：BRAVO 顶格形态不再存在
        file: { path: logical-line-tab.md, not: "/^- BRAVO /" }
      - label: CHARLIE 未纳入选区，逐字节不动
        file: { path: logical-line-tab.md, has: "/^- CHARLIE 第三条列表项$/" }
      - label: 反向：CHARLIE 没有被顺手缩进
        file: { path: logical-line-tab.md, not: "/^  - CHARLIE/" }
      - label: ZULU 未纳入选区，逐字节不动
        file: { path: logical-line-tab.md, has: "/^- ZULU 既有锚项/" }
      - label: ALPHA 的正文没有丢字（长行仍以同一句收尾）
        file: { path: logical-line-tab.md, has: "/再补一句让行长足够富余。$/" }
      - label: 没有引出「检测到外部修改」提示（自身写盘的回声护栏）
        ax: { not: "检测到外部修改" }
      - shot: 03-两次逻辑行缩进

  - name: 一次 ⌘Z：单次 dispatch 应被撤销史归成一步
    do: key
    key: "cmd+z"
  - name: 按 ⌘S 落盘撤销
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对撤销还原
    do: waitForFile
    waitForFile: { path: "logical-line-tab.md", has: "/^- ALPHA 这一条列表项/" }
    timeoutMs: 15000
    expect:
      - label: 一次撤销把 ALPHA、BRAVO 两行一起还原（与原始基线逐字节相同）
        file: { path: logical-line-tab.md, unchangedSince: 原始基线 }
      - label: ALPHA 回到顶格
        file: { path: logical-line-tab.md, has: "/^- ALPHA 这一条列表项/" }
      - label: BRAVO 回到顶格
        file: { path: logical-line-tab.md, has: "/^- BRAVO 第二条列表项$/" }
      - shot: 04-一次撤销

teardown:
  - label: 收尾：fixture 与原始基线逐字节相同（手势没有留下未撤销的改动）
    file: { path: logical-line-tab.md, unchangedSince: 原始基线 }
---

# 折行逻辑行扩选 → 列表缩进端到端（change fix-logical-line-selection-nov30）

## 这个场景验什么

1. **折行前提（机器判据）**：ALPHA 是一条没有硬换行的长列表项，必须在**当次 WKWebView** 里
   真实折成多屏。源文件里的长文本只是形态，不是折行证据；场景用 `layoutProbe` 只读探针读 CM
   的 `moveToLineBoundary(includeWrap)` 屏行序列与行元素高度，`minRows: 2` 不满足即判场景前提
   失败（StepError），不会在「逻辑行 == 视觉行」的窗口里静默 PASS。Chromium 场景
   `tests/visual/scenes/logical-line-selection-nov30.spec.ts` 的 `rowStarts.length > 1` 是分层证据，
   不能替代当次 WKWebView 的读数。
2. **每键逻辑行状态**：第 1 行 ZULU、第 2 行 ALPHA、第 3 行 BRAVO、第 4 行 CHARLIE。光标在
   ALPHA 行首，两次 ⌃⇧N 后选区恰好覆盖 ALPHA、BRAVO 两条完整逻辑行（ALPHA 的三屏只算一行），
   head 停在 CHARLIE 行首。
3. **TAB 端到端**：⌘J 只缩进 ALPHA、BRAVO 两行，CHARLIE / ZULU 逐字节不动；ALPHA 的长行正文
   一个字不丢；一次 ⌘Z 还原到原始基线。
4. **区分度**：若 ⌃⇧N 仍按视觉行走（旧实现），两次按键只会停在 ALPHA 的第二屏/第三屏内部，
   行集只有 ALPHA 一行（或没有整行），`  - BRAVO` 断言必红；若多取一行，`- CHARLIE` 必红。
   两条方向相反的断言把「少取」与「多取」分开。

## 为什么用 ⌘J 而不是 Tab

`Tab` / `Shift-Tab` 的**按键链路**在真机不可注入（KimiCU 的 `press_key("tab")` 产不出 WKWebView
的 Tab keydown，M240 三路归因；见场景 43 / 888 的正文）。本场景与 43 / 888 同一口径：经 `[keys]`
把 `editor.list-indent` 绑到通道可达的 ⌘J，验**同一条命令**在真机 WKWebView 上的「折行选区 →
行集 → 逐行写回 → 落盘 → 撤销」。`Tab` 键本身的链路归 chromium 场景
`tests/visual/scenes/logical-line-selection-nov30.spec.ts`（真 CM + 真键位层，两次 ⇧⌃N 后直接
按 Tab，断言 A、B 缩进与一次撤销）。

## 已知边界

- **AX 读不到选区**：判据全部落在「缩进后落盘的文件内容」与「未选行逐字节不动」上。选区形态
  本身由 chromium 场景的 state / band 断言覆盖。
- **折行前提走 dev-server 只读探针**：`layoutProbe` 只在 dev flavour + 验收实例可用；bundle
  实例没有该端点，动作直接 `InfraError`，本次读数记 INVALID，不用于判产品缺陷。探针不可得时
  **不得**把源文件长文本改称「折行已验」——那是未机器验证的前提。
- **键盘注入会整批丢键**（REVIEW.md「键盘注入丢键」条）：⌃N / ⌃⇧N / ⌘J / ⌘Z / ⌘S 都是 chord，
  套件保持盲发不重试（⌘S 发两次换一次丢键的容错）。红了先复跑一次再判产品缺陷；三种红可以互相
  区分：① `editor: has "BRAVO"` 那条红 ⇒ ⌃N 丢了，产品没被碰到；② 文件没有任何变化 ⇒ 多为 ⌘J
  丢了；③ 变了但不在期望的行 ⇒ 先查 ⌃⇧N 的落点。
- **不判手感**：缩进后列表标记 / 悬挂缩进的观感归 Alex，本场景只留截图证据。
