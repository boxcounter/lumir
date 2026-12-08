---
# 911（change add-harness-image-click-view-dec08）：harness 图片卡放大查看的真机判据。
#   design §6 的场景清单：
#   ① transcript 已加载缩略图单击 → 既有遮罩打开、放大图可见（同一张图）；
#   ② Esc 关闭 → 焦点回触发它的缩略图按钮（AX 唯一 focused = AXButton「图片 N：…」）；
#   ③ 遮罩打开期间 Tab 不穿透（遮罩仍是唯一的键盘落点）；
#   ④ composer 卡上单击 `@` / `×` 不出现遮罩（两者各自消费点击）；
#   ⑤ 打开 / 关闭不写文档、不改草稿（编辑器逐字节不变）。
# 放大图与缩略图同源（同一 blob URL、不重读字节）的可判读数在 chromium 场景
# tests/visual/scenes/m440-harness-image-card.spec.ts；真机 AX 只能判「遮罩里的 AXImage 在场」，
# 因此 ① 的判据落在 AXImage 节点名上（缩略图 `<img>` 是 aria-hidden 的空 alt，不会冒充）。
id: "911-harness-image-click-view"
item: 911
tier: full
title: harness 图片卡放大查看：transcript 缩略图单击开既有遮罩、Esc 后焦点回缩略图、@/× 不误触
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-two.json"
seed:
  registry:
    - { id: acc-click-view, path: $vault, lastOpenedAt: 1757000004000 }
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（分隔条在位）
        ax: { has: "分隔条" }
      - label: composer 在位（空输入态 = D328 占位读屏名）
        ax: { has: "问点什么" }

  - name: 记编辑器文档基线（打开 / 关闭遮罩 MUST NOT 写文档）
    do: recordEditor
    as: doc-before-view

  - name: 真实鼠标点 composer（contenteditable 的 DOM 焦点靠真实 mousedown 建立）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }

  - name: 键入问题文本（图片 + 文本的普通用户消息）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么" }
    text: "点击放大验收"
    expect:
      - label: 问题落在 composer
        ax: { has: "点击放大验收" }

  - name: 剪贴板置合成 png（seed 7 ⇒ 逐字节确定）
    do: clipboardImage
    synth: { width: 480, height: 320, seed: 7 }

  - name: ⌘V 完成真实图片粘贴（cgevent 真键盘事件）
    do: key
    key: "cmd+v"
    channel: cgevent
    gapMs: 500

  - name: 等图片卡落盘并挂出缩略图
    do: waitFor
    waitFor:
      has: ["/pasted-[0-9a-f]{16}\\.webp · 480×320/"]
    timeoutMs: 30000
    expect:
      - label: composer 图片卡带「插入引用」钮（D457）
        ax: { has: "/AXButton \\(插入图片引用\\)/" }
      - label: 缩略图是可聚焦的按钮（读屏名含编号与文件名，D447）
        ax: { has: "/AXButton \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/" }
      - shot: 01-composer图片卡

  - name: 发送（图片消息进 transcript）
    do: key
    key: enter

  - name: 等回合收口（mock 弹一条响应）
    do: waitFor
    waitFor:
      has: ["验收回答：图片已收到。"]
    timeoutMs: 30000
    expect:
      - label: transcript 图片卡的可访问名由缩略图按钮承担（含编号 1）
        ax: { has: "/AXButton \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/" }
      - shot: 02-发送后-transcript

  # ① 单击 transcript 缩略图 → 既有遮罩打开。单击（不是双击）：整卡 role=group，缩略图是唯一入口。
  - name: 单击 transcript 缩略图（AXPress）
    do: click
    target: { role: AXButton, name: "图片 1：pasted-", nth: 0 }

  - name: 等遮罩出现（遮罩里的 AXImage 带 D447 alt）
    do: waitFor
    waitFor:
      has: ["/AXImage \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/"]
    timeoutMs: 15000
    expect:
      - label: ① 遮罩打开、放大图可见（AXImage 的 alt 与卡片同源）
        ax: { has: "/AXImage \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/" }
      - shot: 03-遮罩打开

  # ③ Tab 不穿透：遮罩没有可聚焦子元素，Tab 被就地挡住，焦点留在遮罩层上。遮罩的 AX role 由 WebKit
  #   映射（role=dialog → AXSheet / AXGroup 这类容器角色），这里按「容器角色」判；真机首跑若读数不同，
  #   按实际 dump 收窄 role（不改判据方向）。
  - name: 遮罩打开时按 Tab（不许把焦点送出遮罩）
    do: key
    key: tab
    expect:
      - label: ③ Tab 后遮罩仍在场（焦点没穿透到文档）
        ax: { has: "/AXImage \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/" }
      - label: ③ 唯一 focused 节点仍是遮罩层（容器角色）
        ax: { focused: { role: "/AX(Sheet|Dialog|Group)/" } }

  # ② Esc 关闭 → 焦点回触发缩略图。三条用户关闭路径复用既有遮罩；这里只判 Esc（另两条归 chromium 层）。
  - name: Esc 关闭遮罩
    do: key
    key: escape

  - name: 等遮罩退场并断言焦点归还
    do: waitFor
    waitFor:
      not: ["/AXImage \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/"]
    timeoutMs: 15000
    expect:
      - label: ② 遮罩关闭、放大图退场
        ax: { not: "/AXImage \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/" }
      - label: ② 关闭后焦点回到触发它的缩略图（唯一 focused = AXButton「图片 1：…」）
        ax: { focused: { role: "AXButton", name: "图片 1：pasted-" } }
      - label: ⑤ 打开 / 关闭遮罩不改写文档
        editor: { unchangedSince: doc-before-view }
      - shot: 04-关闭后-焦点回缩略图

  # ④ composer 卡的 `@` / `×` 各自消费点击，不触发放大。
  - name: 回到 composer 贴第二张图（composer 态图片卡）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|点击放大验收|pasted-" }

  - name: 剪贴板置第二张合成 png（seed 8）
    do: clipboardImage
    synth: { width: 300, height: 300, seed: 8 }

  - name: ⌘V 贴入第二张图
    do: key
    key: "cmd+v"
    channel: cgevent
    gapMs: 500

  - name: 等 composer 图片卡出现
    do: waitFor
    waitFor:
      has: ["/pasted-[0-9a-f]{16}\\.webp · 300×300/"]
    timeoutMs: 30000
    expect:
      - label: composer 图片卡带 `@` 引用钮与 `×` 移除钮
        ax: { has: "/AXButton \\(插入图片引用\\)/" }
      - shot: 05-composer第二张图

  - name: ④ 单击 `@`（插入引用）
    do: click
    target: { role: AXButton, name: "插入图片引用" }
    expect:
      - label: ④ `@` 只插入引用文本，不打开遮罩
        ax: { not: "/AXImage \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/" }
      - label: ④ 引用文本落进 composer（Image 1）
        ax: { has: "Image 1" }
      - label: 遮罩未打开时文档仍逐字节不变
        editor: { unchangedSince: doc-before-view }

  - name: ④ 单击 `×`（移除卡片）
    do: click
    target: { role: AXButton, name: "移除摘录", nth: 0 }
    expect:
      - label: ④ `×` 只移除该卡，不打开遮罩
        ax: { not: "/AXImage \\(图片 1：pasted-[0-9a-f]{16}\\.webp\\)/" }
      - label: ④ 移除生效：composer 不再有「插入引用」钮
        ax: { count: { pattern: "/AXButton \\(插入图片引用\\)/", exact: 0 } }
      - shot: 06-@与×不触发放大
---

# 911-harness-image-click-view —— harness 图片卡的放大查看（change add-harness-image-click-view-dec08）

## 本场景在验什么

1. **① 打开入口**：transcript 里一条带图用户消息的缩略图是原生 button（读屏名 D447 含编号与文件名），
   单击它打开**既有的**编辑器图片遮罩；放大图是同一张图（同一个 blob URL），遮罩里的 AXImage
   与卡片同源。加载中 / 读回失败没有入口（结构性：没有可用图像源就没有监听）——这一面由 chromium
   场景 `m440-harness-image-card.spec.ts` 与单测 `harness-thumb-cache.test.ts` 判，真机只判成功路径。
2. **② 焦点归还**：Esc 关闭后焦点回到触发它的缩略图（唯一 focused 节点 = 同名 AXButton），不落
   `<body>`、不回编辑器正文。卡已重建 / 移除时回 composer 的回落路径在单测里判（真机 AX 难造出
   「关闭瞬间卡片被重渲」的确定时序）。
3. **③ Tab 不穿透**：遮罩没有可聚焦子元素，Tab 被就地 `preventDefault`，唯一 focused 节点仍是
   遮罩容器——否则焦点会落进文档，`aria-modal` 语义当场失效。
4. **④ 按钮不误触**：composer 卡的 `@`（插入 `Image N` 引用）与 `×`（移除卡片）各自 `stopPropagation`，
   点它们不出现遮罩。
5. **⑤ 不写文档**：打开、关闭、按 `@` / `×` 全程编辑器逐字节不变（recordEditor / unchangedSince）。

## 判据为什么这样写

- **单击，不是双击**：harness 图片卡上没有任何单击动作，单击更可发现；双击是编辑器内图片的既有手势，
  这里不沿用（proposal 裁决点 1）。
- **遮罩里的 AXImage 是「打开」的可判读数**：lightbox 的 `<img>` alt 取 D447（`图片 N：文件名`），
  而缩略图的 `<img>` 是 `aria-hidden` 空 alt、外层是可访问名在 button 上的 AXButton——「AXImage 且名字含
  图片 N」只在遮罩打开时成立，`ax.not` 因此有区分度（不是「某串还在树里」的子串假绿）。
- **focused 判据走 `ax: { focused: { role, name } }`**（解析结果，不是跨节点正则）：要求 AX 里恰有一个
  focused 节点且身份命中；「关闭后焦点在缩略图」因此不能靠「AXButton 在场」冒充。
- **Tab 段的遮罩容器 role 由 WebKit 映射**（`role=dialog` → AXSheet / AXGroup），这里用容器角色正则；
  真机首跑若 dump 给出不同角色，按实际值收窄，不改「焦点不得离开遮罩」的判据方向。
- **放大图与缩略图同源**（同一 blob URL、`harness_read_image` 计数不变）在 chromium 视觉场景
  `m440-harness-image-card.spec.ts` 与单测判；真机 AX 无法读 blob URL 字符串。
- **未做的多图导航**：本版每次只开被点的那一张（proposal 裁决点 2），场景不判上一张 / 下一张——
  这两者在设计上就不存在。

## 已知边界（如实登记）

- 本场景**待真机批跑**（Alex 的真机验收批次）；文件先随实现提交，`tasks.md` 的 native 项保持未勾。
- 遮罩的容器 AX role 未在真机读数上确认（见上条），首跑可能需要在 `Tab` 段收窄 role 正则。
- 关闭后焦点归还的「卡已被重渲 / 移除」分支不在真机判据内（时序不可控），由单测覆盖。
