---
# change fix-bracket-bare-url-link-dec12：方括号文本（无 `(target)`、非引用式链接、非 wikilink）不是链接——两个方括号
# 按正文可见，里面的裸 URL 按字面 URL 装饰并可 ⌘⏎ 打开；标准链接（含标签是 URL 的写法）行为不变。编号按「相关既有场景 +
# 小写字母后缀」约定取 12b（item 取既有的 12）。输入分布（方括号内容 × 后缀 × 外层强调 × 块上下文）由 chromium 属性测试守
#（tests/visual/scenes/bracket-bare-url-dec12.spec.ts）；本场景只验真实 WKWebView 下的上屏形态与键盘激活路径。
id: "12b-bracket-bare-url-dec12"
item: 12
tier: full
title: 方括号里的裸 URL 按字面 URL 装饰（方括号可见）并可 ⌘⏎ 打开，`![url]` 不是图片，标准链接不变
fixtures: [links-bracket.md]
open: links-bracket.md
marker: "brk12b"
steps:
  - name: 渲染态：方括号文本里的方括号可见，裸 URL 带尾标；标准链接照旧隐藏源码
    do: settle
    expect:
      - label: 首行方括号可见，里面的 URL 装饰为字面链接（尾标紧跟 URL、在 `]` 之前）
        editor: { has: '/\[https:\/\/example\.invalid\/only12b↗.?\]/' }
      - label: 方括号里两侧有正文的裸 URL：`[甲 ` 与 ` 乙]` 都在场（修复前方括号被隐藏、尾标落在 `乙` 之后）
        editor: { has: '/\[甲 https:\/\/example\.invalid\/bare12b↗.? 乙\] 后/' }
      - label: 反向：修复前的形态（方括号被隐藏、整段带一个尾标）不出现
        editor: { not: '/乙↗/' }
      - label: 引用点的标签是 URL：方括号与 `[r]` 原文可见，标签里的 URL 是字面链接
        editor: { has: '/\[https:\/\/example\.invalid\/ref12b↗.?\]\[r\]/' }
      - label: 无 `(target)` 的 `![…]` 不是图片：`!` 与方括号是正文，里面的 URL 是字面链接（修复前渲染成远程图片占位）
        editor: { has: '/图片形态 !\[https:\/\/example\.invalid\/img12b↗.?\] 没有目标/' }
      - label: 对照：标准链接照旧渲染为显示文本 + 尾标
        editor: { has: '/标签外链↗/' }
      - label: 对照：标准链接的目标源码不显露
        editor: { not: "example.invalid/std12b" }
      - label: 对照：标签是 URL 的标准链接显示标签、隐藏目标
        editor: { has: '/example\.invalid\/label12b↗/' }
      - label: 对照：该链接的目标源码不显露
        editor: { not: "example.invalid/target12b" }
      - shot: 渲染态

  - name: 记下源文件基线（装饰与激活 MUST NOT 改写磁盘内容）
    do: record
    as: 文件基线
    file: links-bracket.md
  - name: 记下日志基线（下一步要证「落了一条新的外链打开事件」）
    do: record
    as: 日志基线
    file: "env:logs/*.jsonl"

  # 键盘注入的前台纪律：app 在前台不等于窗口是 key、更不等于 webview/编辑器拿到焦点。启动后焦点停在左栏
  # 文件行（AXButton）时，⌃A/⌃F 整批不落地——2026-12-12 首跑实测 editor not 装饰仍全部在场、AX 里唯一 focused
  # 节点是树行。focusWindow click: true 发一次真实正文单击并自校验「唯一 focused 节点就是编辑器 AXTextArea」。
  - name: 回前台并把焦点交给编辑器（真实正文单击 + 自校验，键盘的前置）
    do: focusWindow
    click: true
    retries: 2
    expect:
      - label: 编辑器仍可读（没有 modal 挡住）
        editor: { has: "only12b" }
  - name: 把光标移进首行方括号里的 URL（选区复位在 0 = `[` 之前；⌃A 到行首，再 ⌃F 两下越过 `[` 进入 URL）
    do: keys
    keys: ["ctrl+a", "ctrl+f", "ctrl+f"]
    expect:
      - label: 光标触及 URL 后它的链接装饰撤下（尾标消失 = 光标真的到了 URL 里，丢键会红在这里）
        editor: { not: '/only12b↗/' }
      - label: 正向锚点：URL 原文与方括号仍在场（方括号是正文，从未被隐藏）
        editor: { has: "[https://example.invalid/only12b]" }
  # 基线必须在「光标已进入 URL、源码显露」之后记：live preview 的光标态本身就会把装饰态换成源码态，
  # 那不是文档变化。跨两种渲染态做逐字节比会把正常行为判红（2026-12-12 第二轮实测），文档不变由
  # 文件 sha256 + mtime 判（收尾断言）。
  - name: 记下编辑器基线（与 ⌘⏎ 后同一个渲染态：光标在 URL 里）
    do: recordEditor
    as: 编辑器基线
  - name: ⌘⏎ 打开方括号里的 URL
    do: key
    key: "cmd+return"
    expect:
      - label: 打开链路没有报错
        ax: { not: "/打不开这类链接|打开链接失败/" }
      - label: 打开外链不改文档（编辑器文本逐字节不变）
        editor: { unchangedSince: 编辑器基线 }
      - shot: 键盘打开后

  - name: 收尾断言
    do: sleep
    ms: 1200
    expect:
      - label: 诊断日志被追加（与日志基线比 sha256）
        file: { path: "env:logs/*.jsonl", changedSince: 日志基线 }
      - label: 追加的是外链打开事件（category=external、outcome=opened）
        file: { path: "env:logs/*.jsonl", has: '/^.*"category":"external".*"outcome":"opened".*$/' }
      - label: 源文件全程逐字节未变（sha256 + mtime 双比；ADR 0003 §3）
        file: { path: links-bracket.md, unchangedSince: 文件基线, mtimeUnchangedSince: 文件基线 }
---
# 方括号里的裸 URL（change `fix-bracket-bare-url-link-dec12`）

缺陷形态：`[甲 https://example.invalid/bare 乙]` 与 `[https://example.invalid/x]`（没有 `(target)`）在渲染态被当成标准链接——
两个方括号被隐藏、整段带链接样式，尾标落在整段末尾。根因是 lezer 把方括号里的裸 URL 挂成该 `Link` 的 `URL` 子节点，
而链接层判「是不是标准链接」只看有没有 `URL` 子节点；修复后只认 `]` 之后紧跟 `(target)`。

## 这个场景验什么

| 要判的东西 | 通道 | 说明 |
|---|---|---|
| 方括号可见、裸 URL 是字面链接 | 编辑器 AX 文本（`URL↗` 紧邻、`]` 在尾标之后） | 尾标是 DOM 里的 widget，AXTextArea.value 包含它（`12-links` / `54` 同款） |
| `![https://…]`（无目标）不是图片 | 编辑器 AX 文本（`!` 与方括号在场、URL 带尾标） | 图片源取 `(` 之后、引用枚举 / 计数同判据由单测与 chromium 场景承担 |
| 标准链接不变（含标签是 URL 的写法） | 同上 + 目标源码不在场 | 「标签是 URL 时开的是 `(` 之后的目标」由 chromium 场景的 `__openedUrls` 断言承担（真机日志不含 URL 原文） |
| ⌘⏎ 打开方括号里的 URL | 诊断日志 `link_open`（external / opened）+ 日志 sha256 变化 | ⌘-点击 / ⌥⏎ 菜单 / 快照激活与 ⌘⏎ 共用同一份判定，归 chromium 场景 |
| 不改文档 | 编辑器文本 + 文件 sha256 + mtime | ADR 0003 §3 |

## 已知边界（如实登记）

- **反向必红（2026-12-12 真机实测）**：修复前构建（`863bc4f9`，上一个 change 的 tip）`FAIL 40.0s`、20 条断言 **5 条判红**，全落在
  方括号渲染面：首行方括号被隐藏（`[https://…]` → `https://…↗︎`）、`[甲 … 乙]` 的方括号消失且尾标落到 `乙` 之后（`乙↗`）、
  引用点标签被当成链接（`[https://…][r]` 只剩 URL + `↗︎`）、无目标 `![…]` 渲染成「图片无法显示」占位；四条对照组与 ⌘⏎ 打开链路 /
  文件不变在修复前同样是绿的（激活与装饰不是同一面）。修复后 `PASS 17.3s`、20/20。证据：
  `.local/acceptance/2026-12-12/12b-bracket-bare-url-dec12/`、`.local/acceptance/2026-12-12-prefix-863bc4f9/12b-bracket-bare-url-dec12/`。
- **会真的唤起系统浏览器一次**（保留域 `example.invalid`，不会加载任何页面）。
- **日志断言的残余风险**与 `12-links` / `54-bare-url-cmd-click` 同款：判据是「先 record 基线、再比 sha256 变化 + 类别」。
- **oracle 修正两次（2026-12-12 真机分轮实测，均不计产品 FAIL）**：
  1. 首跑：「回前台」步只写 `do: focusWindow`——它只保证 **app 在前台**，不保证窗口是 key、更不保证 webview/编辑器拿到焦点。
     AX 里唯一 focused 节点是左栏树行 `AXButton`，⌃A/⌃F 整批没落到编辑器：渲染态断言照绿，而「光标触及 URL 后尾标撤下」
     与 ⌘⏎ 后的两条日志断言判红。改为 `focusWindow click: true`（真实正文单击 + 自校验「唯一 focused 节点是编辑器 AXTextArea」）。
  2. 次跑：焦点修好后键盘落地、⌘⏎ 打开链路与两条日志断言全绿；只剩「打开外链不改文档（编辑器文本逐字节不变）」判红——
     基线记在光标移动**之前**（装饰态），比较发生在光标进入 URL **之后**（源码显露态），跨两种渲染态逐字节比必然不等。
     把 `recordEditor` 基线移到 keys 步骤之后（与 ⌘⏎ 同一渲染态）；「文档不变」仍由文件 sha256 + mtime 判（收尾断言）。
  两处都只修前置条件 / 证据时刻，判据本体（断言的期望值）未放宽；原始读数留在
  `.local/acceptance/2026-12-12/12b-run-history/`。
