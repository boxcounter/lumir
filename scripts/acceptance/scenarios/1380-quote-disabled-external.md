---
# change disable-external-quote-jan01：vault 外只读文件里选中文字，浮动「摘录到对话」钮照样浮现，但处于
# 禁用态（aria-disabled、变灰、悬停 / 读屏名写明原因），点击不生成卡片、不打开 harness 面板。
# 外部文件只用**第二合成 vault**（/tmp 下，套件每次重铺）——它不在当前 vault 内，快速打开按 vault 外只读
# 打开；不读取任何真实目录。选区用 ⌃⇧N 键盘扩选（场景 81 / 163b 的同款配方，只读编辑器照样能移光标与建选区）。
id: "1380-quote-disabled-external"
item: 1380
tier: full
title: vault 外只读文件选中文字 → 摘录钮照样浮现但禁用（悬停与读屏名说明原因），点击不生成卡片、不开面板
open: harness-quote.md
marker: "QALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: 在第二合成 vault 造一份外部文本文件（对当前 vault 而言在 vault 外）
    do: vaultWrite
    vault: second
    file: quote-1380.md
    content: "# 外部只读\n\nQ1380-EXTERNAL 外部只读文档里的一段正文。\n"
  - name: 焦点在编辑器，准备快速打开
    do: clickEditor
  - name: 按 ⌘P
    do: keys
    keys: ["cmd+p"]
    expect:
      - label: 输入框持焦
        ax: { has: "/AXComboBox \\(按路径快速打开文件\\)/" }
  - name: 输入外部文件的绝对路径
    do: typeInNode
    target: { role: AXComboBox, name: "按路径快速打开文件|$vault2" }
    text: "$vault2/quote-1380.md"
  - name: Enter 只读打开
    do: key
    key: enter
  - name: 等外部文件装载
    do: waitFor
    waitFor:
      has: ["Q1380-EXTERNAL"]
    timeoutMs: 15000
    expect:
      - label: 确实是 vault 外只读会话（标签读屏名带只读后缀）
        ax: { has: "quote-1380.md（vault 外只读）" }

  - name: 真实鼠标单击正文建立 DOM 焦点（键盘扩选的前置）
    do: clickEditor
    real: true
    retries: 4
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: 抢前台（后台注入的 chord 被抢前台时会丢键）
    do: focusWindow
    retries: 4
  - name: 记录外部文件的磁盘字节基线（sha256 + mtime；禁用钮的点击 MUST NOT 写盘）
    do: record
    as: external-file-before
    file: "$vault2/quote-1380.md"
  - name: 光标下移到第 3 行（标题行 + 空行之后）
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
  - name: ⌃⇧N 选中第 3 行
    do: keys
    keys: ["ctrl+shift+n"]
    expect:
      - label: harness pane 此刻是收起的（后面「不开面板」的前置正观测）
        ax: { not: "/AXButton \\(发送\\)/" }

  # 键盘选区有 350ms 落定门（GESTURE_SETTLE_MS），等可观测终态。
  - name: 等禁用态摘录钮浮现（读屏名带原因）
    do: waitFor
    waitFor:
      has: ["摘录到对话（vault 外的只读文件不能摘录）"]
    timeoutMs: 10000
    expect:
      - label: 钮照样浮现，读屏名以可见文字开头并附原因（旧行为：vault 外根本不浮现）
        ax: { has: "/AXButton \\(摘录到对话（vault 外的只读文件不能摘录）\\)/" }
      - label: 悬停提示说明原因（title → AX help）
        ax: { has: 'help="vault 外的只读文件不能摘录到对话"' }
      - label: 没有可用态的同名钮（可用态读屏名恰为「摘录到对话」）
        node: { role: AXButton, name: "^摘录到对话$", present: false }
      - shot: 01-禁用态摘录钮
  # 编辑器基线放在选区建好之后、点击之前：live preview 按光标所在行显露 / 隐藏 Markdown 标记
  #（光标离开标题行时 `# ` 不进 AXTextArea.value），基线与终态必须取同一个光标位置。
  # 2027-01-01 r2 真机：基线记在 ⌃N 之前（光标在标题行）时读到 "# 外部只读…"，点击后读到
  # "外部只读…"——文档没变，是显露态不同造成的假红。
  - name: 记录编辑器基线（与点击后同一光标位置 / 显露态）
    do: recordEditor
    as: external-before-quote
    expect:
      - label: 基线是外部文档本身（不是不可读的空串）
        editor: { has: "Q1380-EXTERNAL" }

  # 禁用钮在 DSH 驱动的 AX 投影里是**不可寻址节点**（合成 index、没有 bounds：2027-01-01 真机
  # 跑批 ax/02 第 288 行），clickInNode / click 节点形态都拿不到坐标。改走「截图标定 + 像素前置校验」。
  # **坐标基准只有一个**：像素校验（`origin: editor`）与点击（`clickEditor` 的 dx/dy）都相对编辑器
  # AXTextArea 左上角，原点由套件同一个函数从当次快照现取；重标定只改下面这一组偏移。
  # 钮中心偏移 (416, 144)：按首跑截图 01（2000×1333 / 窗口 1200×800）量出的钮描边盒中心
  #（窗口点 713–796 × 170–201），减去当次编辑器左上角 (338, 42)。
  - name: 点击前：标定点上确实画着钮（像素前置校验；钮挪位或没画出来时这里先红，不会点到空白）
    do: settle
    expect:
      - label: 标定点有钮的字形（截图 01 实测亮度跨度 92；同行空白处 0）
        pixel:
          origin: editor
          contrast:
            - { x: 416, y: 144, as: "禁用钮中心（文字「摘录到对话」）", min: 40 }
      - label: 对照：钮右侧与下方是空白（防整块都有纹理的空转读数）
        pixel:
          origin: editor
          same:
            - [{ x: 562, y: 144, as: "钮右侧空白" }, { x: 416, y: 188, as: "钮下方空白" }]
  - name: 真实指针点禁用钮（截图标定落点，swift + CGEvent 真实左键）
    do: clickEditor
    real: true
    dx: 416
    dy: 144
    retries: 4
  - name: 点击后现场（1500ms 缺席窗口：错误路径的迟到开面板会在窗口内落地并被判红）
    do: sleep
    ms: 1500
    expect:
      - label: 点击确实落在钮上——钮仍在场（钮的 mousedown 阻止默认行为、选区不坍缩；点空落进正文会坍缩选区、钮消失，这条即红）
        ax: { has: "/AXButton \\(摘录到对话（vault 外的只读文件不能摘录）\\)/" }
      - label: harness pane 没有被打开（发送钮不在场）
        ax: { not: "/AXButton \\(发送\\)/" }
      - label: 没有分栏分隔条（面板未开的第二条读数）
        ax: { not: "分隔条" }
      - label: 没有生成引用卡片（出处行不在场）
        ax: { not: "quote-1380.md · 外部只读" }
      - label: 编辑器文本不变（同一显露态下逐字节比对）
        editor: { unchangedSince: external-before-quote }
      - label: 外部文件磁盘字节与 mtime 都没变（只读会话无写盘；sha256 + mtime 双判）
        file: { path: "$vault2/quote-1380.md", unchangedSince: external-file-before, mtimeUnchangedSince: external-file-before }
      - shot: 02-点击禁用钮后
---

# 1380 —— vault 外只读文件的摘录钮禁用态

## 本场景在验什么

vault 外只读文件不能摘录（卡片按 vault 相对路径寻址，外部文档没有这个基准）。旧行为是选中文字后
干脆不出钮，用户以为是缺陷。新合同（`harness`「摘录引用卡片」的禁用态段）：钮照样浮现、变灰、
悬停与读屏名说明原因，点击不生成卡片、不打开面板、不改文档。

## 判据为什么这样写

- **前置正观测**：标签读屏名带「vault 外只读」，证明被测的确实是外部只读会话；选区后、点击前断言
  发送钮不在场，证明「点击后面板没开」不是空转。
- **读屏名带原因**是禁用态的正观测；再用 `node` 断言「没有名字恰为『摘录到对话』的 AXButton」，
  排除可用态的钮混在场上（禁用钮的名字含可用态名字作前缀，`ax.not` 子串匹配没有区分度）。
- **点击走真实指针，落点按截图标定**：禁用钮在 AX 里报 `(disabled)`，DSH 驱动把它投影成合成 index、
  不给 bounds（驱动 README「已知边界」1），所以 `clickInNode` 找不到带 bbox 的节点（2027-01-01 首跑
  FAIL 即此，非产品缺陷）。AXPress 也不用：对不可用元素的行为由驱动决定，不是用户路径。现在的落点
  是 `clickEditor real`（swift + CGEvent 真实左键），坐标相对编辑器 AXTextArea 左上角，按首跑截图量出。
- **不让标定坐标变成假绿**，三道读数把「点到了钮」钉住：
  1. 点击前 `pixel.contrast` 判标定点上有字形（钮的文字），`pixel.same` 判旁边是空白——钮挪位、没画出来
     或窗口尺寸变了，这一步先红；
  2. 点击后钮**仍在场**：钮的 mousedown 阻止默认行为、选区不坍缩；点偏落进正文会坍缩选区、钮消失。
     这条只证明「没点偏到正文」，**不证明点击送达了钮**（见下一条）；
  3. 再看 1500ms 缺席窗口 + 三条负向读数（发送钮 / 分隔条 / 卡片出处行）。
- **「文档不变」两层判**：磁盘层比外部文件的 sha256 + mtime（基线在选区之前记，点击后复核）；编辑器层
  比 AXTextArea.value，基线记在选区建好之后、点击之前——AXTextArea.value 是 live preview 的渲染文本，
  标题行的 `# ` 随光标显露 / 隐藏，基线与终态必须在同一光标位置取（2027-01-01 r2 假红即此）。
- **点击送达只靠驱动日志自报（已知边界）**：禁用钮送达点击后，画面、AX 树、焦点都不变——钮的 mousedown
  阻止默认行为（焦点留在编辑器 AXTextArea），禁用态不产生任何状态，WKWebView 也不把 `:active` 暴露进 AX。
  所以「点击送达后什么都没发生」与「点击根本没送达」在场景内读数上相同，没有可硬造的正观测。送达的依据
  只有驱动在 steps.md 里自报的一行：`clickEditor(real)：窗口局部 … → 屏幕 …｜… cursor_after=… frontmost=Lumir`
  （落点在钮的描边盒内、前台是 Lumir）。指针点击「不产卡」的行为判据另由 chromium 视觉层兜底
  （`tests/visual/scenes/quote-disabled-external-jan01.spec.ts` 的指针点击用例，有反向必红）。点击前后两张
  截图逐字节相同是预期（系统截图不含指针），不能当「点过了」的证据引用。
- **重标定**：偏移相对编辑器左上角，侧栏宽度、标签栏高度变了不用改；改了 fixture 第 3 行文本长度（钮跟随
  选区末端）、窗口尺寸（套件钉 1200×800）、默认字号或钮的落点规则后，按新截图量钮的描边盒中心，减去当次
  编辑器 AXTextArea 左上角，同时改点击的 `dx` / `dy` 与像素校验的三个采样点（量法：灰度 < 240 的像素外接盒，
  截图像素 × 1200 ÷ 截图宽 折成窗口点）。

## 覆盖边界

- 变灰的像素与指针形态归视觉层（`tests/visual/scenes/quote-disabled-external-jan01.spec.ts`，含元素基线）。
- 键盘聚焦到禁用钮后按 Enter / Space 不生成卡片，归视觉层（真机键盘把焦点送进浮动钮没有稳定通道）。
- 指针点击「不产卡」的判据在 chromium 视觉层另有一份（同一视觉场景的指针点击用例），两层互为对照。
- 首跑（2027-01-01）证据：`.local/acceptance/2027-01-01-jan01/1380-quote-disabled-external/`。
