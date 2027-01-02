---
# 原生 input 的就地键 IME 准入（change fix-input-face-ime-keys-dec02）。合成序列，非原生 IME：
# 驱动派发的 CompositionEvent / KeyboardEvent 全部 isTrusted:false，DOM 默认动作不参与；
# 它证明产品 JS 路径在真实 WKWebView 里按观测序列工作，不证明 TSM / 候选窗 / marked text。
# 原生终判仍归 156 / 262 人工矩阵；报告里该边界单列 NATIVE_IME_UNREACHED，不并入 PASS。
id: "892-input-face-ime-enter-dec02"
item: 892
tier: full
title: "原生输入面的 IME 就地键：tree 重命名 / 新建、search 三种确认序不动作，普通 Enter / Escape 照常"
steps:
  # 树里 resetVault 会铺满全套 fixture 文件，原目标 `plain.md` 落在可视区外（真机实测 y=3066）。
  # 沿用 47b 的「靠前文件」惯例：新建一个 `aaa-` 前缀的文件，排序后稳定落在树顶可视区，
  # 右键走真实指针事件时目标在窗口内。
  - name: 造一个靠前的重命名目标（aaa- 前缀保证排序在树顶）
    do: vaultWrite
    file: aaa-ime.md
    content: "# 纯文本基线\n\n第一行内容。\n\n第二行内容。\n\n第三行内容。\n"
  - name: 建一个可右键的目录行（新建文件的落点）
    do: vaultWrite
    file: sub/note.md
    content: "# 子目录探针\n\n给新建文件一个目录行。\n"
  - name: 等树收敛到两个目标行
    do: waitFor
    waitFor: { has: ["aaa-ime.md", "sub"] }
    timeoutMs: 20000
    expect:
      - label: 树里有可重命名的文件行
        ax: { has: "aaa-ime.md" }
      - label: 树里有可新建文件的目录行
        ax: { has: "sub" }
      - shot: 00-启动现场

  # ── tree 重命名：三种确认序都不提交 ─────────────────────────────────────
  - name: 打开 aaa-ime.md 的右键菜单
    do: click
    target: { role: AXButton, name: "^aaa-ime.md$", button: right }
    expect:
      - label: 菜单在场
        ax: { has: "重命名…" }
  - name: 点「重命名…」
    do: click
    target: { any: "重命名…" }
    expect:
      - label: 内联编辑框在场且预填原名
        ax: { has: '/AXTextField = "aaa-ime.md" /' }

  - name: 序列①：组合期 Enter（isComposing=true / keyCode=229）
    do: imeDrive
    ime: { case: native-input, selector: ".ft-row.is-editing .ft-edit", sequence: composing-229 }
    expect:
      - label: 确认拍不被应用消费
        file:
          path: "env:acceptance/ime/native-input-composing-229.jsonl"
          jsonl: { run_tag: "$runTag", sequence: composing-229, prevented: false }
      - label: 编辑态与输入串保留
        file:
          path: "env:acceptance/ime/native-input-composing-229.jsonl"
          jsonl: { run_tag: "$runTag", element_present_after: true, value_after: "aaa-ime.md", focused_after: true }

  - name: 序列②：组合期确认拍（isComposing=false / keyCode=229）
    do: imeDrive
    ime: { case: native-input, selector: ".ft-row.is-editing .ft-edit", sequence: resolved-229 }
    expect:
      - label: 确认拍不被应用消费
        file:
          path: "env:acceptance/ime/native-input-resolved-229.jsonl"
          jsonl: { run_tag: "$runTag", sequence: resolved-229, prevented: false }
      - label: 编辑态与输入串保留
        file:
          path: "env:acceptance/ime/native-input-resolved-229.jsonl"
          jsonl: { run_tag: "$runTag", element_present_after: true, value_after: "aaa-ime.md" }

  - name: 序列③：compositionend 后的普通 Enter（WebKit end-first）
    do: imeDrive
    ime: { case: native-input, selector: ".ft-row.is-editing .ft-edit", sequence: end-first }
    expect:
      - label: 确认窗内的确认拍不被应用消费
        file:
          path: "env:acceptance/ime/native-input-end-first.jsonl"
          jsonl: { run_tag: "$runTag", sequence: end-first, prevented: false }
      - label: 编辑态与输入串保留
        file:
          path: "env:acceptance/ime/native-input-end-first.jsonl"
          jsonl: { run_tag: "$runTag", element_present_after: true, value_after: "aaa-ime.md" }
      - label: 磁盘上 aaa-ime.md 仍在（三次序列都没有提交）
        file: { path: aaa-ime.md, exists: true }
      - shot: 01-三次序列后

  - name: Esc 退出编辑态（普通 Escape，应用接管）
    do: key
    key: "escape"
    expect:
      - label: 内联编辑框已退出
        ax: { not: "重命名 aaa-ime.md" }

  # ── tree 重命名：普通 Enter 正向对照 ───────────────────────────────────
  - name: 重新打开重命名
    do: click
    target: { role: AXButton, name: "^aaa-ime.md$", button: right }
  - name: 点「重命名…」
    do: click
    target: { any: "重命名…" }
  - name: 输入新名（replace：先真实 ⌘A 再注入）
    do: typeInNode
    target: { role: AXTextField, name: "aaa-ime.md|aaa-renamed.md" }
    text: "aaa-renamed.md"
    replace: true
    expect:
      - label: 输入框里是新名
        ax: { has: '/AXTextField = "aaa-renamed.md" /' }
  - name: 普通 Enter 提交
    do: imeDrive
    ime: { case: native-input, selector: ".ft-row.is-editing .ft-edit", sequence: plain-enter }
    expect:
      - label: 普通 Enter 由应用接管
        file:
          path: "env:acceptance/ime/native-input-plain-enter.jsonl"
          jsonl: { run_tag: "$runTag", sequence: plain-enter, prevented: true }
      - label: 编辑态退出（提交链路被触发）
        file:
          path: "env:acceptance/ime/native-input-plain-enter.jsonl"
          jsonl: { run_tag: "$runTag", element_present_after: false }
  - name: 等 watcher 把新名收敛进树
    do: waitFor
    waitFor: { has: ["aaa-renamed.md"] }
    timeoutMs: 20000
    expect:
      - label: 磁盘上出现 aaa-renamed.md
        file: { path: aaa-renamed.md, exists: true }
      - label: 磁盘上不再有 aaa-ime.md
        file: { path: aaa-ime.md, exists: false }
      - shot: 02-普通-Enter-改名后

  # ── tree 新建文件：三种确认序都不创建 ───────────────────────────────────
  - name: 打开 sub 目录的右键菜单
    do: click
    target: { role: AXButton, name: "^sub$", button: right }
    expect:
      - label: 菜单在场（新建文件项）
        ax: { has: "新建文件…" }
  - name: 点「新建文件…」
    do: click
    target: { any: "新建文件…" }
    expect:
      - label: 新建编辑框在场且预填默认名
        ax: { has: '/AXTextField = "未命名笔记" /' }

  - name: 序列①（新建）：组合期 Enter
    do: imeDrive
    ime: { case: native-input, selector: ".ft-item.is-new .ft-edit", sequence: composing-229 }
    expect:
      - label: 不消费、编辑态与默认名保留
        file:
          path: "env:acceptance/ime/native-input-composing-229.jsonl"
          jsonl: { run_tag: "$runTag", element_present_after: true, value_after: "未命名笔记", prevented: false }
      - label: 没有创建文件（目录仍只有 note.md）
        file: { path: sub/未命名笔记.md, exists: false }

  - name: 序列②（新建）：组合期确认拍
    do: imeDrive
    ime: { case: native-input, selector: ".ft-item.is-new .ft-edit", sequence: resolved-229 }
    expect:
      - label: 不消费、编辑态与默认名保留
        file:
          path: "env:acceptance/ime/native-input-resolved-229.jsonl"
          jsonl: { run_tag: "$runTag", element_present_after: true, value_after: "未命名笔记", prevented: false }

  - name: 序列③（新建）：end-first 确认拍
    do: imeDrive
    ime: { case: native-input, selector: ".ft-item.is-new .ft-edit", sequence: end-first }
    expect:
      - label: 不消费、编辑态与默认名保留
        file:
          path: "env:acceptance/ime/native-input-end-first.jsonl"
          jsonl: { run_tag: "$runTag", element_present_after: true, value_after: "未命名笔记", prevented: false }
      - label: 仍然没有创建文件
        file: { path: sub/未命名笔记.md, exists: false }
      - shot: 03-新建三次序列后

  - name: 普通 Enter 创建（正向对照）
    do: imeDrive
    ime: { case: native-input, selector: ".ft-item.is-new .ft-edit", sequence: plain-enter }
    expect:
      - label: 普通 Enter 由应用接管
        file:
          path: "env:acceptance/ime/native-input-plain-enter.jsonl"
          jsonl: { run_tag: "$runTag", prevented: true, element_present_after: false }
  - name: 等新文件落盘
    do: waitFor
    waitFor: { has: ["未命名笔记.md"] }
    timeoutMs: 20000
    expect:
      - label: 新建文件落盘
        file: { path: sub/未命名笔记.md, exists: true }
      - shot: 04-普通-Enter-新建后

  # ── search：查找框与替换框各跑三种确认序；查找框 Enter 导航、替换框 Enter 替换；Escape 关闭 ──
  - name: 打开 aaa-renamed.md
    do: click
    target: { role: AXButton, name: "^aaa-renamed.md$" }
    expect:
      - label: 正文在场
        editor: { has: "纯文本基线" }
  - name: ⌘F 打开搜索
    do: keys
    keys: ["cmd+f"]
    expect:
      - label: 搜索框在位
        ax: { has: "查找" }
  - name: 输入查询串（与正文三处匹配）
    do: typeInNode
    target: { role: AXTextField, name: "查找|内容" }
    text: "内容"
    expect:
      - label: 查询串落地
        ax: { has: 'AXTextField = "内容"' }

  - name: 序列①（search）：组合期 Enter
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-input", sequence: composing-229 }
    expect:
      - label: 不导航、不消费、查询串保留
        file:
          path: "env:acceptance/ime/native-input-composing-229.jsonl"
          jsonl: { run_tag: "$runTag", prevented: false, element_present_after: true, value_after: "内容", search_count: "0/3" }

  - name: 序列②（search）：组合期确认拍
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-input", sequence: resolved-229 }
    expect:
      - label: 不导航、不消费、查询串保留
        file:
          path: "env:acceptance/ime/native-input-resolved-229.jsonl"
          jsonl: { run_tag: "$runTag", prevented: false, element_present_after: true, value_after: "内容", search_count: "0/3" }

  - name: 序列③（search）：end-first 确认拍
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-input", sequence: end-first }
    expect:
      - label: 不导航、不消费、查询串保留
        file:
          path: "env:acceptance/ime/native-input-end-first.jsonl"
          jsonl: { run_tag: "$runTag", prevented: false, element_present_after: true, value_after: "内容", search_count: "0/3" }
      - shot: 05-search-三次序列后

  - name: 普通 Enter 导航（正向对照：0/3 → 1/3）
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-input", sequence: plain-enter }
    expect:
      - label: 普通 Enter 由应用接管且导航到第一个匹配
        file:
          path: "env:acceptance/ime/native-input-plain-enter.jsonl"
          jsonl: { run_tag: "$runTag", prevented: true, search_count: "1/3" }

  # ── search 替换框（change add-in-file-replace-dec19）：同三种确认序 + 普通 Enter 替换 ──
  - name: 在替换框写入替换串 R（typeInNode 聚焦并注入）
    do: typeInNode
    target: { role: AXTextField, name: "替换为|R" }
    text: "R"
    expect:
      - label: 替换串落地
        ax: { has: '/AXTextField = "R" /' }

  - name: 序列①（search 替换框）：组合期 Enter
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: composing-229 }
    expect:
      - label: 不替换、不消费、替换串保留、计数不变（1/3）
        file:
          path: "env:acceptance/ime/native-input-composing-229.jsonl"
          jsonl: { run_tag: "$runTag", sequence: composing-229, prevented: false, element_present_after: true, focused_after: true, value_after: "R", search_count: "1/3" }

  - name: 序列②（search 替换框）：组合期确认拍
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: resolved-229 }
    expect:
      - label: 不替换、不消费、替换串保留、计数不变（1/3）
        file:
          path: "env:acceptance/ime/native-input-resolved-229.jsonl"
          jsonl: { run_tag: "$runTag", sequence: resolved-229, prevented: false, element_present_after: true, focused_after: true, value_after: "R", search_count: "1/3" }

  - name: 序列③（search 替换框）：end-first 确认拍
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: end-first }
    expect:
      - label: 不替换、不消费、替换串保留、计数不变（1/3）
        file:
          path: "env:acceptance/ime/native-input-end-first.jsonl"
          jsonl: { run_tag: "$runTag", sequence: end-first, prevented: false, element_present_after: true, focused_after: true, value_after: "R", search_count: "1/3" }

  - name: 替换框普通 Enter 正向对照：触发一次替换（1/3 → 1/2），焦点留在替换框
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: plain-enter }
    expect:
      - label: 普通 Enter 由应用接管并替换当前匹配（计数 1/3 → 1/2）
        file:
          path: "env:acceptance/ime/native-input-plain-enter.jsonl"
          jsonl: { run_tag: "$runTag", sequence: plain-enter, prevented: true, element_present_after: true, focused_after: true, value_after: "R", search_count: "1/2" }

  - name: 普通 Escape 关闭搜索（正向对照）
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-input", sequence: plain-escape }
    expect:
      - label: 普通 Escape 由应用接管并关闭面板
        file:
          path: "env:acceptance/ime/native-input-plain-escape.jsonl"
          jsonl: { run_tag: "$runTag", prevented: true, element_present_after: false }
      - shot: 06-search-关闭后
---

# 892 —— 原生输入面的 IME 就地键（WKWebView 合成序列）

本场景由验收实例的 Vite dev server 注入 `scripts/acceptance/dev-probe/ime-driver.mjs` 的
`native-input` case：在真实 WKWebView 页面里按 CSS 选择器找到目标 input，派发

- ① `compositionstart` → `keydown Enter(isComposing=true, keyCode=229)`
- ② `compositionstart` → `keydown Enter(isComposing=false, keyCode=229)`
- ③ `compositionstart` → `compositionend` → `keydown Enter(isComposing=false, keyCode=13)`
- 正向：普通 Enter；普通 Escape；组合期 Escape

每种序列在派发后读 DOM 事实（元素是否仍在、值、焦点、搜索计数、设置状态行）。

**证据边界**：所有事件 `isTrusted:false`，DOM 默认动作不参与；本场景证明产品 JS 路径在真实
WKWebView 里按观测序列工作。它**不证明**原生 TSM / 候选窗 / marked text，也不替代验收
156 / 262 的人工矩阵——后者仍需原生拼音复验，报告里单列 `NATIVE_IME_UNREACHED`，不并入 PASS。

**为什么不把 settings origin 放进真机段**：它的行为与 tree / search 共用同一份
`src/ime-keys.ts` 准入，Chromium 矩阵（`tests/visual/scenes/input-face-ime-enter-dec02.spec.ts`）
已逐条覆盖三种序列 + 普通 Enter + Escape；真机段优先覆盖两处原生 `input` 的提交链路
（重命名 / 新建）与搜索导航，避免场景体量失控。设置面的真机行为由既有设置场景与后续批次承担。

**判据来源**：全部来自驱动 JSONL（`env:acceptance/ime/native-input-<sequence>.jsonl`）；
场景不按 AX 文本猜按键是否被消费。tree 的正向对照另用磁盘事实（`aaa-renamed.md` 出现 /
`aaa-ime.md` 消失 / `sub/未命名笔记.md` 出现）证明提交链路真的跑通。
