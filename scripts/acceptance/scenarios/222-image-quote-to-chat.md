---
# M633（change add-image-quote-to-chat）：图片摘录到对话的真机判据 ①②③。
#   ① 悬停已渲染图片 → 引用钮（D370）→ 点击 → 图片卡片入 composer（编号 1、@ 引用钮）→
#      发送 → 留存里图片 part 带 `lumir_label":"Image 1"`、是 harness 附件引用而非 data URL、
#      消息正文不含 vault 源路径（来源只在人侧 hover title）。
#   ② 跨文字与图片的选区 → 引用卡片 + 图片块两张卡片（一个 ⌘Z 全撤）。
#   ③ 一次 ⌘Z 撤掉整次引用（结构编辑步 = 撤销步）。
# 判据的可读面：composer 图片卡片的编号徽标是裸数字（AX 无稳定形态），因此编号读数落在
# transcript 的 `Image 1`（D447 含编号形态）与留存的 `lumir_label` 上（同源派生）。
# ④（M666，change svg-image-quote-oct24）：svg 引用走**栅格化成功路径**——写入口把 SVG 渲成
#    位图后走既有 png→WebP 链路，卡片拿到的是 `pasted-<hash16>.webp`（M662 那条 D585 失败面
#    只留给真正不支持的类型，如 gif）。M662 时代本段断言的是「svg 引用失败 + D586 留痕」，
#    M666 把 svg 移进可引用表后该断言与产品行为相反，故整段改写。
# M670（change image-hover-quote-btn-oct24）：①/④ 的 hover 前提改成「正文真实单击建立 webview
#    焦点」，并给两条正观测各配一条紧邻的负观测（陈旧 hover 状态会让「悬停后钮在场」恒真）。
#    M670 当时的 ② 按「可视行」重算扩选次数并留丢键余量；change
#    fix-logical-line-selection-nov30（2026-11-30 起）把编辑器 ⌃⇧N 改按源文档逻辑行，② 的
#    配方随之改为「从第 3 行行首两次 ⌃⇧N」（不再需要 ⌃⇧E 预推进），细则见步骤内注释。
#    归因与读数见 `.local/probes/m670-hover-probe.md`。
id: "222-image-quote-to-chat"
item: 222
tier: full
title: 图片摘录到对话：悬停引用钮 / 跨图选区 / 一次 ⌘Z / svg 栅格化引用
fixtures: [image-quote-note.md, lightbox-bitmap.png, image-quote-logo.svg]
open: image-quote-note.md
marker: "QALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-two.json"
seed:
  # 注册表 id 写死 acc-img-quote：harness 附件落点 = vault 稳定 id，留存路径因此可写死断言（同 127/148）。
  registry:
    - { id: acc-img-quote, path: $vault, lastOpenedAt: 1757000003000 }
steps:
  - name: 把光标放进编辑器第 1 行（**真实鼠标单击**：同时建立 webview 焦点与 key window）
    do: clickEditor
    real: true
    retries: 4
    # hover 的前提是 **webview 有焦点**（M670 实测，不是「窗口 key」）：AX 快照里
    # `AXWebArea (…)(focused)` 在场时，注入的 mouseMoved 才投递、`:hover` 才更新；不在场时
    # 整页的移动事件整批停投（探针 `move` 计数冻结），钮停在 `visibility: hidden`。
    # 建立焦点的确定手段是**在正文里真实单击一次**（与本步落点同一手法，与场景 163b 同一条
    # 通道/理由）；M678 起 `focusWindow click: true` 也走同一条正文单击并自校验焦点，但它固定点
    # 编辑器顶部留白，本场景要「光标在第 1 行」，故直接用 `clickEditor real: true`。
    # MUST NOT 拿真实单击去打**标题栏**：标题栏整条是拖拽区（`data-tauri-drag-region="deep"`，
    # src/shell.ts），那一下只让 webview **失去**焦点——M669 版的 `focusWindow click` 正是如此，
    # 它是本场景长期红的直接原因（读数见 `.local/probes/m670-hover-probe.md`；M678 已删除该落点）。
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
      - label: 悬停前「摘录到对话」钮不在读屏树（静止态不可见——正观测的区分度前置）
        ax: { not: "/AXButton \\(摘录到对话\\)/" }

  # ① 悬停引用钮 → 图片卡片 → 发送
  - name: 悬停文档里的已渲染图片——引用钮应浮现（钮贴图片右下角内侧）
    do: hover
    target: { role: AXImage, any: "lightbox-bitmap.png" }
    expect:
      - label: 悬停图片后出现「摘录到对话」钮（D370 文案，与文本选区钮同一份）
        ax: { has: "/AXButton \\(摘录到对话\\)/" }
      - shot: 01-悬停引用钮
  - name: 点引用钮 → 开始异步入卡
    do: click
    target: { role: AXButton, name: "摘录到对话" }
  - name: 等位图落盘与 composer 提交（点击只发起点，不能拿瞬时 AX 当异步终态）
    do: waitFor
    waitFor:
      has: [" · 96×32"]
    expect:
      - label: harness pane 自动分栏打开（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: composer 出现图片卡片（编号 Image 1 + 元信息行）
        ax: { has: "/Image 1 · 96×32/" }
      - label: 图片卡片带 @ 插入引用钮（与粘贴图片同一形态，D457）
        ax: { has: "/AXButton \\(插入图片引用\\)/" }
      - shot: 02-图片卡入composer
  - name: 键入问题（typeInNode：composer 素材注入通道）
    do: typeInNode
    # typeInNode 会跨注入回读同一动态名：覆盖注入前占位名与注入后文档名，不含卡片元信息。
    target: { role: AXTextArea, name: "问点什么|qimgmark" }
    text: "qimgmark"
    expect:
      - label: 问题落在 composer
        ax: { has: "qimgmark" }
  - name: 发送（Enter）
    do: key
    key: enter
  - name: 等 mock 回答（图片消息真实发出、回合完成）
    do: waitFor
    waitFor:
      has: ["验收回答：图片已收到。"]
    timeoutMs: 30000
    expect:
      - label: transcript 图片卡的可访问名是 Image 1（卡片徽标与投递标签同源）
        ax: { has: "/AXButton \\(Image 1\\)/" }
      - label: 留存图片 part 带结构化标签 `lumir_label` = Image 1
        file: { path: "env:harness/sessions/acc-img-quote/*.jsonl", has: '"lumir_label":"Image 1"' }
      - label: 留存图片 part 是 harness 附件引用（不是 data URL）
        file: { path: "env:harness/sessions/acc-img-quote/*.jsonl", has: '/"image_url":"lumir-attachment:\/\/pasted-[0-9a-f]{16}\.webp"/' }
      - label: 留存无 base64（引用进留存、展开只在 wire）
        file: { path: "env:harness/sessions/acc-img-quote/*.jsonl", not: "data:image" }
      - label: 悬停引用的消息正文 MUST NOT 出现 vault 源路径（来源只在人侧 hover title）
        file: { path: "env:harness/sessions/acc-img-quote/*.jsonl", not: "lightbox-bitmap.png" }
      - shot: 03-发送后-图片卡编号

  # ② 跨文字与图片的选区 → 卡片 + 图片块
  - name: 回到编辑器（新建下一条消息；第 3 行是 QALPHA 段，第 5 行是图片）
    do: clickEditor
    real: true
    retries: 4
    # 真实单击（同第 1 步）：KimiCU 的坐标点击会把窗口的 key 状态打掉，此后的 `do: keys`
    # 整批不落地、`do: hover` 的移动事件也不投递（M669 探针同一条读数）。
  - name: 光标下移到第 3 行行首（两拍 ⌃N：第 2 行空行是真实视觉行）
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
  # change fix-logical-line-selection-nov30（2026-11-30 起）的扩选配方：
  #   编辑器 ⌃⇧N 的步长 = **源文档逻辑行**（硬换行），软折行屏行不再是停靠点；每次按键
  #   恰好纳入一整条逻辑行并在下一逻辑行行首停住。因此不再需要 M670 的「先 ⌃⇧E 到行尾」：
  #   1) 第一次：第 3 行（QALPHA）整行纳入，head 落到第 4 行行首（空行）；
  #   2) 第二次：第 4 行（空行）+ 第 5 行（图片源码行）纳入，head 落到第 6 行行首——
  #      图片起点严格落在选区内（`start < hi`，src/preview/attachments.ts 的 `overlaps`）。
  #   3) 第三次会把第 7 行（QOMEGA）括进来；第四次起把第 9 行的缺图引用也括进来，卡片角标
  #      随之读成「含 2 张图片 · 1 张图片未能引用」，与「只跨一张图」的判据不符。
  - name: ⌃⇧N 两次——正文、空行与图片源码一起进选区
    do: keys
    gapMs: 500
    keys: ["ctrl+shift+n", "ctrl+shift+n"]
    expect:
      - label: 浮动摘录钮浮现（选区有效）
        ax: { has: "/AXButton \\(摘录到对话\\)/" }
      - shot: 04-跨图选区
  - name: 点摘录钮 → 引用卡片 + 图片块一起进入 composer
    do: click
    target: { role: AXButton, name: "摘录到对话" }
    expect:
      - label: composer 出现两张卡片（引用卡片 + 图片块，× 分别为「移除摘录」与「移除图片」）
        ax: { count: { pattern: "/AXButton \\(移除摘录\\)/", exact: 1 } }
      - label: 图片卡的 × 钮是图片专用文案（D1156「移除图片」，不复用引用卡的 D371）
        ax: { count: { pattern: "/AXButton \\(移除图片\\)/", exact: 1 } }
      - label: 引用卡片带出处行（文档名 · 最近一级标题）
        ax: { has: "image-quote-note.md · 图片摘录验收" }
      - label: 摘录原文含图片源码（选区的真实覆盖：卡片角标「含 1 张图片」的数据源）
        ax: { has: "/含 1 张图片/" }
      - label: 图片块紧接卡片之后（图片卡片带 @ 引用钮，恰一个）
        ax: { count: { pattern: "/AXButton \\(插入图片引用\\)/", exact: 1 } }
      - shot: 05-卡片与图片块

  # ③ 一次 ⌘Z 撤掉整次引用（一个结构编辑步）
  - name: 一次 ⌘Z（composer 焦点在插入后已落回输入区）
    do: keys
    keys: ["cmd+z"]
    expect:
      - label: 两张卡片同时撤掉（卡片 + 图片块是一个撤销步）
        ax: { count: { pattern: "/AXButton \\(移除摘录\\)/", exact: 0 } }
      - label: 图片块的 × 一并撤掉（移除图片 count 归零）
        ax: { count: { pattern: "/AXButton \\(移除图片\\)/", exact: 0 } }
      - label: 图片块的 @ 钮一并消失（图片块随整次引用撤掉）
        ax: { count: { pattern: "/AXButton \\(插入图片引用\\)/", exact: 0 } }
      - shot: 06-一次撤销后

  # ④ svg 引用成功（M666）：栅格化 → 位图落盘 → 卡片入 composer（不再是 M662 的失败面）
  - name: 回到编辑器，光标移到文档末段（第 11 行是 svg 图片——图片须进视口才 hover 得到）
    do: clickEditor
    real: true
    retries: 4
    # 真实单击（同第 1 步）：回到编辑器要重新拿到 key 状态，否则下面的 ⌃N 与 hover 都不落地。
  - name: ⌃N 逐行下移十次到第 11 行（第 1 行起，编辑器随光标滚动把图片带进视口）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n"]
  - name: 指针移到 vault 切换钮（离开图片盒：hover 的**负向**——可见性必须双向）
    do: hover
    target: { role: AXPopUpButton, any: "/^vault：/" }
    expect:
      - label: 离开图片后「摘录到对话」钮退回静止态（读屏树里不再有它）
        ax: { not: "/AXButton \\(摘录到对话\\)/" }
  - name: 悬停 svg 图片——引用钮应浮现（与位图那张同一份文案）
    do: hover
    target: { role: AXImage, any: "image-quote-logo.svg" }
    retries: 4
    expect:
      - label: 悬停后出现「摘录到对话」钮（与位图那张同一份文案）
        ax: { has: "/AXButton \\(摘录到对话\\)/" }
      - shot: 07-悬停svg引用钮
  - name: 点引用钮 → 开始 SVG 栅格化与异步入卡
    do: click
    target: { role: AXButton, name: "摘录到对话" }
  - name: 等 SVG 栅格化、落盘与 composer 提交
    do: waitFor
    waitFor:
      has: [" · 120×60"]
    expect:
      # 不能只匹配任意 pasted-*.webp：transcript 里还留着第一步的位图卡，异步 SVG 转码尚未
      # 回包时也能假绿；120×60 只来自本步 SVG 产物，能作为新 composer 卡已提交的正见证。
      - label: composer 出现图片卡片（栅格化产物——文字行 Image 1 · 120×60，MUST NOT 是 svg 名）
        ax: { has: "/Image 1 · 120×60/" }
      - label: 图片卡片带 @ 插入引用钮（与位图引用同一形态）
        ax: { has: "/AXButton \\(插入图片引用\\)/" }
      - label: 成功路径不产失败留痕（D586 状态行不出现——它是持久的，缺席是稳态读数）
        ax: { not: "张图片未能引用" }
      - label: 不出现「暂不支持引用该格式」（D585 只留给真正不支持的类型）
        ax: { not: "暂不支持引用该格式" }
      - label: SVG 栅格化产物是位图 webp 附件（MUST NOT 原样存 svg；此刻共 2 份 webp：第一步位图 + 本步栅格化产物）
        glob: { dir: "env:harness/attachments/acc-img-quote", pattern: "pasted-[0-9a-f]{16}\\.webp$", exact: 2 }
      - shot: 08-svg引用成功
---

# 222-image-quote-to-chat —— 图片摘录到对话

## 本场景在验什么

change add-image-quote-to-chat 的两条入口与一条结构性承诺；M662 加失败面；M666 把 svg 从
失败面移进成功路径：

1. **悬停引用钮（单图）**：文档里已渲染的图片悬停浮现「摘录到对话」（D370，与文本选区钮
   同一份文案、同一形态家族）；点击把该图作为图片卡片插入 composer（与粘贴图片同一协议：
   编号、`@` 引用、投递标签、transcript 同构）。发送后留存里图片 part 带
   `lumir_label":"Image 1"`，正文无 base64、无 vault 源路径——来源只在人侧 hover title。
2. **跨图选区**：选区跨文字与图片时，一次手势产出「引用卡片 + 图片块」，出处行照旧
   （文档名 · 最近一级标题）。
3. **一个撤销步**：整次引用是**一次**结构编辑（⌘Z 一次撤掉卡片与图片块）。
4. **svg 栅格化引用（M666）**：引用一张 svg 时，写入口把 SVG 渲成位图再走既有 png→WebP
   链路——卡片拿到的是 `pasted-<hash16>.webp`，与位图引用同一个形态；不产失败留痕、不出现
   「暂不支持引用该格式」。方向裁决见 Alex 2026-10-24「好，采纳 A」，安全条款（不读外部引用 /
   最长边夹 4096 / MUST NOT 原样存 SVG）落在 `src-tauri/src/svg_raster.rs` 的模块文档与 Rust
   单测里，本场景只判人侧可见面（卡片 + @ 钮 + 无失败留痕）。
   > M662 时代本段断言的是「svg 引用失败 + D585/D586 留痕」；M666 把 svg 移进可引用表后那段
   > 断言与产品行为相反，故改写。D585/D586 本身仍在（gif 这类真不支持的格式照旧走那条路），
   > 其视觉面判据见 `tests/visual/scenes/m633-image-quote.spec.ts`。

## 判据为什么这样写

- **hover 的前提是「webview 有焦点」，不是「窗口 key」**（M670 实测改判）：`do: hover` 走真实
  鼠标移动事件，注入点落对（AX bbox 中心）还不够——AX 快照里 `AXWebArea (…)(focused)` 在场时
  移动事件才投递、`:hover` 才更新；不在场时整页的移动事件整批停投，钮停在 `visibility: hidden`
  （既不绘制、也不进读屏树）。建立焦点的**确定手段是正文里的真实单击**
  （`clickEditor real: true`，swift + CGEvent；M678 起 `focusWindow click: true` 共用同一条
  正文单击通道并自校验焦点）。**标题栏单击会反过来让 webview 失焦**：M669 用真实标题栏单击
  买 key window 正是本场景长期红的直接原因（读数与 A/B 见 `.local/probes/m670-hover-probe.md`；
  M678 已把该落点从套件删除）。
- **每条 hover 正观测都配一条紧邻的负观测**（M670，防假绿）：① 悬停前断言钮不在读屏树；
  ④ 悬停 svg 前先把指针移到非图片目标（标题栏的 vault 切换钮）并断言钮**退回**静止态。
  后者同时是产品判据「可见性双向」——通道半死时「悬停后钮在场」会因陈旧 hover 状态恒真，
  探针实测过（REVIEW.md「假绿：断言看着有覆盖，实际不判任何东西」族）。
- **② 的扩选配方**（change fix-logical-line-selection-nov30 起）：光标在第 3 行行首，
  `⌃⇧N` ×2。第一次把 QALPHA 整行纳入、head 到第 4 行行首（空行）；第二次把空行与图片源码行
  一起纳入、head 到第 6 行行首——图片起点严格落在选区内（`start < hi`）。第三次会把第 7 行
  QOMEGA 括进来；第四次起把第 9 行的缺图引用也括进来（角标读成「含 2 张图片 · 1 张图片未能
  引用」）。M670 的「先 `⌃⇧E` 到行尾再按三次」是旧**视觉行**口径的配方（从折行续行行首推不动，
  同轮探针 Q-C/Q-D/Q-E）；新口径下一次按键一整条逻辑行，不再需要行尾预推进，旧配方与旧读数
  留作历史、不再适用于本场景。
- **编号读数落在两处**：composer 的序号徽标是图上的裸数字（AX 无稳定形态，归视觉场景
  `m633-image-quote.spec.ts` 与 Alex 手感）；可判的编号读数 = transcript 卡片的
  `Image 1`（D447）与留存的 `lumir_label`——两者同源（`imageOrdinals` 的派生读数）。
- **「无 vault 源路径」只对悬停引用这条判**：跨图选区的引用正文**刻意保留**图片源码
  （`![[…]]` 是失锚前缀校验的逐字依据，design §5），那条消息里出现文件名是诚实上下文，
  不是本能力的来源字段泄漏。
- **一次 ⌘Z 的判据**：两张卡片的 × 钮计数从 2 → 0。卡片按原子块整体撤销，插入编排走
  一次 `withModel`（单快照），因此一次撤销必然同时撤掉两件。
- **覆盖边界（如实登记）**：引用钮的浮现手感、图片卡片观感归 Alex dogfood；本场景只判
  「可见 / 进入 composer / 编号与标签同源 / 一次撤销」这些机器可读面。真机跑批归 dogfood
  批次（2026-10-24 M670：33 断言全绿，含 ④ 的 svg 栅格化引用成功段）。
