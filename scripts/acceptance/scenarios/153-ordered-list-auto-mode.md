---
id: "153-ordered-list-auto-mode"
item: 153
tier: full
title: 列表自动模式——段落后「1. 」原文、首字后成为列表、Enter 续行 / 空项退出、段落后 marker 形文本 Backspace 逐字符删（change retire-bare-marker-editing-state）
fixtures: [ordered-list-auto.md]
open: ordered-list-auto.md
marker: "列表自动模式探针"
steps:
  # ── 用例 1（进入 + 续行）：段落后新行输入「1. alpha」→ Enter 必须续出「2. 」
  - name: 打开 fixture，光标移到段落行尾并回车造新行
    do: clickEditor
    expect:
      - label: 打开成功
        editor: { has: "列表自动模式探针" }
      - shot: 起点-纯段落无列表
  - name: 行尾回车，输入「1. alpha」（英文路径直输）
    do: keys
    keys: ["ctrl+e", "return"]
  # M461（ebc259e）起这一行按文本模式进入列表编辑态、marker 被 widget 替换：AXTextArea.value 把
  # 「1. 」（marker + 空格）序列化成带换行的 widget 文本（不是字面 "1. "），于是**按出现次数回读
  # 目标串「1. alpha」的通道**（单步 do: type / 可打印 do: keys）都把它误判成未落地（2026-10-13
  # 单步 do: type 实测：出现 0 次，而落盘文件正确——红的是回读不是产品）。
  # M506（fe3e68d）因此把注入拆成「type 1. → 盲键空格 → type alpha」三步，但 2026-10-14-full 与
  # 2026-10-16 两跑实证**该配方真的打坏了文档**：do: type 带 index 会先点 AXTextArea bbox 中心
  # 再键入（M498 探针 3），裸 marker 行已被 widget 接管后这次点击把 caret 落进 widget 邻域，CM 的
  # DOM 读回把随后键入的 "alpha" 算成下一行插入——落盘成 「1. \nalpha」（marker 与内容分处两行，
  # Enter 永不续行），三步全链路红（证据 .local/acceptance/2026-10-16/153-ordered-list-auto-mode/）。
  # 因此 alpha 改走**不点击的通道**：可打印 do: keys 逐键直发 press_key（无 bbox 中心点击、不动
  # caret），空格已把 caret 留在 marker 之后，逐键 insertText 经 CM 读回落在同一行。
  # 回读判据：value 里 "alpha" 基线 0 次 → 恰 1 次（widget 只替换 marker，内容字面在场）。
  # 空格那一键若丢（盲发通道无回读）则 widget 不触发、「1. alpha」不成列表项——下游断言如实红，
  # 不为它配重试（重试会把空格重复插入，反而制造「1.  alpha」这类脏文本）。
  # change require-list-marker-separator-dec05 起，无尾随空白的 `1.` 不再是候选：`.` 一落
  # 仍显示同一行原文，首个 ASCII 空格才触发列表态。marker 仍拆成「1（可回读）+ . + 空格」，
  # 空格是唯一会触发 widget 接管的键；此前注入配方（旧 dec05 的 `.` 即候选）已不再适用。
  # 失效条件：widget 的 AX 序列化形态变化（例如内容也不再字面在场）时，回读判据需重取。
  - name: 输入 marker 的首字符「1」（单字符可回读；单独的 `1` 不是候选、不触发 widget 序列化）
    do: type
    text: "1"
  - name: 补「.」与首个分隔空格（盲发：`.` 后仍是原文；空格触发列表态，widget 接管后 value 不保证字面回读）
    do: keys
    keys: [".", " ", "ctrl+e"]
    gapMs: 150
  - name: 输入内容「alpha」（无点击通道：caret 留在空格键留下的位置，press_key 逐键落地；value 里 "alpha" 字面在场，keys 的次数回读可校验）
    do: keys
    keys: ["a", "l", "p", "h", "a"]
    expect:
      - label: 渲染态：光标在裸行上，「1. alpha」行进入列表编辑态（M461 起 AXTextArea.value 把 marker 序列化成 widget 文本，故按 /1\.\s*alpha/ 判）
        editor: { has: '/1\.\s*alpha/' }
      - shot: 进入态-1.-行应显示为列表项
  - name: Enter 续行（有内容 → 续下一序号）
    do: key
    key: "return"
  - name: 落盘
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对续行
    do: waitForFile
    waitForFile: { path: "ordered-list-auto.md", has: "/1\\. alpha\\n2\\. /" }
    timeoutMs: 15000
    expect:
      - label: 续行成立：「2. 」被自动写出（旧行为下 Enter 只是裸换行，「2. 」必不出现）
        file: { path: ordered-list-auto.md, has: '/1\. alpha\n2\. /' }
      - label: 无重复 marker——正常续行的同一行只出现一次「1. 」
        file: { path: ordered-list-auto.md, not: '/1\. 1\. /' }
      - shot: 续行态-2.行在场

  # ── 用例 2（退出）：空项「2. 」上 Enter = 删标记留空行、不新增行
  - name: 光标在「2. 」行（续行后光标即在其 marker 之后），直接 Enter
    do: key
    key: "return"
  - name: 落盘
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对退出
    do: waitForFile
    waitForFile: { path: "ordered-list-auto.md", has: "/1\\. alpha\\n$/" }
    timeoutMs: 15000
    expect:
      - label: 空项 marker 被删去（「2. 」不再出现；列表变松 / 保留 marker 的旧分支都会红）
        file: { path: ordered-list-auto.md, not: '/\n2\. /' }
      - label: 行保留为结尾空行、不新增行（「1. alpha」行即文档内容行尾）
        file: { path: ordered-list-auto.md, has: '/1\. alpha\n$/' }
      - shot: 退出态-空行保留且光标在其上

  # ── 用例 3（单步撤销）：一次撤销回到退出前
  - name: 撤销退出那一步
    do: key
    key: "cmd+z"
  - name: 落盘
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对
    do: waitForFile
    waitForFile: { path: "ordered-list-auto.md", has: "/1\\. alpha\\n2\\. /" }
    timeoutMs: 15000
    expect:
      - label: 「2. 」回来（一次 Enter 退出 = 一次撤销步；若退出是两步事务，一次撤销回不到带 marker 的形态）
        file: { path: ordered-list-auto.md, has: '/1\. alpha\n2\. /' }
      - shot: 撤销后-marker回来

  # ── 用例 4（Backspace）：段落后紧邻的「1. 」是非结构行（语法树判为段落，docs/specs/lists.md S3；
  # ADR 0012 取代了 2026-10-12「段落后敲 1. 即进入列表编辑」的裁决）：Backspace 与普通文字相同，只删
  # 光标前的一个字符。必须另造 fixture：前面的「1. alpha」会让后续「2. 」成为真列表空项。
  - name: 造一份段落后紧邻 marker 形文本的探针文档
    do: vaultWrite
    file: ordered-list-bare-backspace-probe.md
    content: "普通段落\n1. \n"
  - name: 打开 marker 形文本探针文档
    do: open
    file: ordered-list-bare-backspace-probe.md
    marker: "普通段落"
  - name: 建立焦点
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: 光标移到下一行行尾（即「1. 」之后）
    do: keys
    keys: ["ctrl+n", "ctrl+e"]
  - name: 在段落后的「1. 」后按一次 Backspace
    do: key
    key: "backspace"
  - name: 落盘
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对只删一个字符
    do: waitForFile
    waitForFile: { path: "ordered-list-bare-backspace-probe.md", exact: "普通段落\n1.\n" }
    timeoutMs: 15000
    expect:
      - label: 只删光标前的空格（旧口径一次删掉整个「1. 」时变成「普通段落\n\n」，必红）
        file: { path: ordered-list-bare-backspace-probe.md, exact: "普通段落\n1.\n" }
      - shot: 退格后-只删一个字符

  # ── 用例 5（M830 L6）：连续空有序项内容起点输入、精确落盘与单步撤销。
  # 独立 fixture，避免前四例的文档与撤销栈参与。widget 接管后不再点击；先点首项建立焦点，
  # 再用 ctrl+e / ctrl+n 移到第 7 项内容起点，a 走无可点击动作的 keys 通道。
  - name: 造连续七个空有序项探针文档
    do: vaultWrite
    file: ordered-list-content-start-probe.md
    content: "1. \n2. \n3. \n4. \n5. \n6. \n7. \n"
  - name: 打开连续空项探针
    do: open
    file: ordered-list-content-start-probe.md
    marker: "7."
  - name: 点击首项并移到第 7 项内容起点
    do: clickEditor
  - name: 保持正文列逐行下移六项
    do: keys
    keys: ["ctrl+e", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n"]
  - name: 在第 7 项内容起点输入 a（无点击通道；AX 的 7.a 不是源码判据）
    do: keys
    keys: ["a"]
    expect:
      - label: 正文字符在 AX 中落地，marker 与正文可序列化成 7.a
        editor: { has: '/7\.\s*a/' }
      - shot: 第7项输入后-DOM拼接不等于源码无空格
  - name: 落盘连续空项输入
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 精确核对输入后的完整文件字节
    do: waitForFile
    waitForFile: { path: "ordered-list-content-start-probe.md", has: "/(?<![\\s\\S])1\\. \\n2\\. \\n3\\. \\n4\\. \\n5\\. \\n6\\. \\n7\\. a\\n$(?![\\s\\S])/" }
    timeoutMs: 15000
    expect:
      # (?<![\s\S]) 只允许多行模式下的绝对文档起点；结尾 \n$(?![\s\S]) 只允许多行模式的绝对文档终点。
      # 因而这不是 has 子串判据：任何前缀、后缀、marker 空格丢失或其他项变化都会红。
      - label: 七项逐字不变，仅第 7 项为「7. a」（含 marker 尾随空格与最终换行）
        file: { path: ordered-list-content-start-probe.md, has: '/(?<![\s\S])1\. \n2\. \n3\. \n4\. \n5\. \n6\. \n7\. a\n$(?![\s\S])/' }
  - name: 一次撤销第 7 项输入
    do: key
    key: "cmd+z"
  - name: 落盘撤销结果
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 精确核对一次撤销恢复完整原文
    do: waitForFile
    waitForFile: { path: "ordered-list-content-start-probe.md", has: "/(?<![\\s\\S])1\\. \\n2\\. \\n3\\. \\n4\\. \\n5\\. \\n6\\. \\n7\\. \\n$(?![\\s\\S])/" }
    timeoutMs: 15000
    expect:
      - label: 一次撤销恢复七个空项原文（含每个 marker 尾随空格与最终换行）
        file: { path: ordered-list-content-start-probe.md, has: '/(?<![\s\S])1\. \n2\. \n3\. \n4\. \n5\. \n6\. \n7\. \n$(?![\s\S])/' }
      - shot: 第7项撤销后-完整原文恢复
---

# 153 · 列表自动模式（M461 → change retire-bare-marker-editing-state）

沿革：Alex 2026-10-12 dogfood 要求段落后敲「1. 」即进入列表编辑（M461 按文本模式特判）。ADR 0012
「编辑层只显露、不预演」（Alex 2026-12-13 批准）取代了这项裁决：空列表项按 CommonMark 不能打断段落，
`para\n1. ` 是段落文字，按原文显示、Enter / Backspace 与普通文字相同；敲下首字（`1. alpha`，以 1 起号
的非空项能打断段落）才成为真列表。用例 1–3 走的正是「首字后成为真列表」的路径，终态不变；用例 4 改为
「Backspace 只删一个字符」。渲染证据看截图，行为终态用落盘文件钉死。

- **列表态**的判据由用例 1 的续行结果间接钉死：只有「1. alpha」行被语法树认作列表项，
  Enter 才会续出「2. 」。渲染观感（marker widget、悬挂缩进）归
  截图证据与 Alex 手感，与套件「不做手感判定」分工一致。
- **注入通道为什么拆成这三步**（M461 后本场景的标定过期点，2026-10-16 重取）：M461 起「1. 」行
  在光标驻留时按列表项渲染、marker 被 widget 替换，AXTextArea.value 把它序列化成带换行的 widget
  文本——单步注入「1. alpha」按出现次数回读必红（2026-10-13：出现 0 次而落盘正确）。但拆步有个
  硬约束：**widget 接管后不得再用 do: type**——它带 index 会先点 AXTextArea bbox 中心（M498
  探针 3），这次点击把 caret 落进 widget 邻域，CM 的 DOM 读回把后续键入算成下一行插入，落盘成
  「1. \nalpha」（2026-10-14-full / 2026-10-16 连续两跑实证，M506 的三步配方即栽在此）。终版配方：
  「`do: type "1."`（无 widget，点击无害，次数回读可校验）→ `do: key " "`（触发 widget 的空格
  只能单发盲键）→ 可打印 `do: keys ["a","l","p","h","a"]`（press_key 逐键、**无点击不动 caret**，
  读回校验 value 里 "alpha" 0→1 次）」。**失效条件**：widget 的 AX 序列化形态变化（例如内容也
  不再字面在场）或 press_key 丢键族恶化时，回读判据需重取。


## M830 增补：内容起点输入不是 `7.a` 源码缺陷

用例 5 固定连续 7 个空有序项，在第 7 项输入 `a`。AX 中 marker widget 与正文可拼接成 `7.a`，
但文件 MUST 是 `7. a`；判据直接锚定完整文件，不用 AX 文本反推源码。一次撤销并保存后 MUST
恢复 7 个空项的精确原文。精确选区、每项恰一个 marker、计算样式 / 正文 x、redo 与 dirty 由
`tests/visual/scenes/lists.spec.ts` 的 L6 场景判定；真机这里负责 WKWebView 输入与文件字节。

注入纪律沿用前四例：建立焦点与定位完成后，`a` 只走 `do: keys`，不再执行任何点击，也不用会
先点 AXTextArea bbox 中心的 `do: type`，避免把已位于第 7 项内容起点的 caret 挪走。
