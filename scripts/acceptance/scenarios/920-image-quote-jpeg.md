---
# change fix-harness-jpeg-attachment-dec08：harness 写路径必须收 JPEG（living spec
# 「图片摘录到对话」的格式表：image/jpeg 原样入库）。修前 image crate 只开 png/webp feature，
# `attachments.rs` 的 image_dimensions 对 JPEG 报「The image format Jpeg is not supported」，
# harness_write_image 以 attachment_decode_failed 收口——引用一张 JPEG 时卡片根本不出现。
# 本场景走引用入口的完整链路；粘贴入口与引用入口共用同一个写原语（harness_write_image），
# 解码点由 Rust 单测 write_image_accepts_jpeg_and_reports_dimensions 覆盖。
id: "920-image-quote-jpeg"
item: 920
tier: full
title: 引用 JPEG 图片：.jpg 原样入库 + 卡片真实宽高 + 留存引用无 base64
fixtures: [jpeg-quote-note.md, image-quote-photo.jpg]
open: jpeg-quote-note.md
marker: "JPEGALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-two.json"
seed:
  # 注册表 id 写死 acc-img-jpeg：harness 附件落点 = vault 稳定 id，留存路径因此可写死断言（同 127/222）。
  registry:
    - { id: acc-img-jpeg, path: $vault, lastOpenedAt: 1757000004000 }
steps:
  - name: 把光标放进编辑器第 1 行（**真实鼠标单击**：建立 webview 焦点，hover 的前提）
    do: clickEditor
    real: true
    retries: 4
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
      - label: 悬停前「摘录到对话」钮不在读屏树（正观测的区分度前置）
        ax: { not: "/AXButton \\(摘录到对话\\)/" }

  - name: 记 vault 根目录 mtime 基线（引用只读 vault；下面用前后对比判「零新增」）
    do: record
    as: vault-root
    file: "."

  - name: 悬停文档里的已渲染 JPEG——引用钮应浮现
    do: hover
    target: { role: AXImage, any: "image-quote-photo.jpg" }
    retries: 4
    expect:
      - label: 悬停后出现「摘录到对话」钮（与位图引用同一份文案）
        ax: { has: "/AXButton \\(摘录到对话\\)/" }
      - shot: 01-悬停JPEG引用钮

  - name: 点引用钮 → 后端写入 harness 附件存储 + 异步入卡
    do: click
    target: { role: AXButton, name: "摘录到对话" }

  - name: 等卡片出现（落盘 + 插卡 + 缩略图 load 后元信息行补出宽高）
    do: waitFor
    waitFor:
      has: ["/pasted-efc56c60dab4e0af\\.jpg · 96×64/"]
    timeoutMs: 30000
    expect:
      - label: harness pane 自动分栏打开（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: composer 出现 JPEG 图片卡片（写死的 fixture 哈希名 + 真实宽高——修前这一步是失败态）
        ax: { has: "/pasted-efc56c60dab4e0af\\.jpg · 96×64/" }
      - label: 图片卡片带 @ 插入引用钮（与粘贴图片同一形态 D457）
        ax: { has: "/AXButton \\(插入图片引用\\)/" }
      - label: harness 侧落盘恰一份写死哈希名的 .jpg（同一写原语，粘贴入口共用）
        glob: { dir: "env:harness/attachments/acc-img-jpeg", pattern: "pasted-efc56c60dab4e0af\\.jpg$", exact: 1 }
      - label: 落盘名 = fixture 字节 sha256 前 16 位（efc56c60dab4e0af）且字节是 JPEG 容器（SOI FFD8）——实现若二次编码，写死名判据必红（magic 仍是 ffd8，判不出二次编码）
        bytes: { path: "env:harness/attachments/acc-img-jpeg/pasted-efc56c60dab4e0af.jpg", magic: "ffd8", nameHash: true }
      - label: vault 根目录零改动（前后 mtime 对比：引用只读 vault）
        file: { path: ".", mtimeUnchangedSince: vault-root }
      - label: 成功路径不产失败留痕（D586 状态行不出现——它是持久的，缺席是稳态读数）
        ax: { not: "张图片未能引用" }
      - label: 不出现「暂不支持引用该格式」（D585 只留给真正不支持的类型）
        ax: { not: "暂不支持引用该格式" }
      - shot: 02-JPEG图片卡

  - name: 键入问题（typeInNode：composer 素材注入通道）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|qjpegmark" }
    text: "qjpegmark"
    expect:
      - label: 问题落在 composer
        ax: { has: "qjpegmark" }

  - name: 发送（Enter）
    do: key
    key: enter

  - name: 等 mock 回答（含 JPEG 的消息真实发出、回合完成）
    do: waitFor
    waitFor:
      has: ["验收回答：图片已收到。"]
    timeoutMs: 30000
    expect:
      - label: transcript 图片卡的可访问名含编号 1 与写死哈希名（卡片徽标与投递标签同源）
        ax: { has: "/图片 1：pasted-efc56c60dab4e0af\\.jpg/" }
      - label: 留存图片 part 是写死哈希名的 harness 附件引用（不是 data URL）
        file: { path: "env:harness/sessions/acc-img-jpeg/*.jsonl", has: '/"image_url":"lumir-attachment:\/\/pasted-efc56c60dab4e0af\.jpg"/' }
      - label: 留存无 base64（引用进留存、展开只在 wire）
        file: { path: "env:harness/sessions/acc-img-jpeg/*.jsonl", not: "data:image" }
      - label: 消息正文不含 vault 源路径（来源只在人侧 hover title）
        file: { path: "env:harness/sessions/acc-img-jpeg/*.jsonl", not: "image-quote-photo.jpg" }
      - shot: 03-发送后-JPEG图片卡
---

# 920-image-quote-jpeg —— 引用 JPEG 图片（change fix-harness-jpeg-attachment-dec08）

## 本场景在验什么

living spec「图片摘录到对话」的「格式与失败」段把 `jpeg` 列为可引用格式表的表内子类型并按
「原样」入库，但实现侧 `image` crate 只开了 png/webp feature（`src-tauri/Cargo.toml`），
`src-tauri/src/harness/attachments.rs` 的 `image_dimensions`（`image::load_from_memory`）
对 JPEG 报 `The image format Jpeg is not supported`，整个 `harness_write_image` 在落盘前以
`attachment_decode_failed` 收口。修前本场景会在「等卡片出现」步失败：composer 不出现图片卡，
只留一条失败 toast / 状态行。

修复只给 `image` 加 `jpeg` feature，不改任何转换 / 命名 / 投递逻辑。本场景因此断言：

1. **落盘形态**：落盘名写死为 fixture 字节 sha256 前 16 位（`pasted-efc56c60dab4e0af.jpg`）、
   字节是 JPEG 容器（SOI `FFD8`）。写死名来自**输入**字节的哈希，实现若把 JPEG 二次编码一遍，
   落盘字节变、哈希随之变，写死名判据必红（magic 仍是 `ffd8`，判不出二次编码）——「原样、
   MUST NOT 二次编码」因此在真机层有区分度（`nameHash` 只校验文件名与落盘字节自洽，单靠它
   判不出二次编码）；
2. **卡片**：composer 图片卡显示真实宽高（`pasted-efc56c60dab4e0af.jpg · 96×64`，尺寸来自后端解码结果，
   正是修前失败的那个解码点）与 @ 引用钮；
3. **引用只读 vault**：vault 根目录 mtime 前后对比不变；
4. **留存与投递**：发送后 JSONL 里是 `lumir-attachment://…jpg` 引用、无 `data:image`、正文不含
   vault 源路径；transcript 按 `图片 1` 编号还原。

## 判据为什么这样写

- **尺寸是区分度所在**：修前失败发生在尺寸解码，修后卡片元信息行的 `96×64` 只可能来自
  `HarnessWrittenImage` 的宽高（缩略图 load 后的 `naturalWidth/Height` 对 96×64 的 JPEG 也是
  同一对读数），因此它同时证明「解码成功」与「尺寸正确」。waitFor 用 ` · 96×64`（带前导空格）
  避免命中正文里的其它数字。
- **原样落盘靠「写死输入字节的哈希名」判**：fixture 字节固定，sha256 前 16 位是
  `efc56c60dab4e0af`；glob / 卡片 AX / 附件字节路径 / JSONL 引用全部写死这个名。二次编码会改
  落盘字节与哈希，写死名必然不匹配（`nameHash` 单独使用只校验文件名的自洽性，判不出二次编码，
  因此它在这里只是第二道自洽校验，不是主判据）。真机批跑时对这条断言做一次反向必红（把期望
  哈希改掉一位），读数落证据目录。
- **vault 零新增用前后 mtime 对比**（同 127 / 222 已踩过的坑）：绝对 0 会被上一场景残留假红。
- **粘贴入口的覆盖边界（如实登记）**：套件的 `clipboardImage` 只合成 PNG（README「`clipboardImage`」
  条），本场景不新扩 JPEG 剪贴板通道；粘贴入口与引用入口共用 `harness_write_image` 同一个写原语，
  解码点由 Rust 单测 `write_image_accepts_jpeg_and_reports_dimensions` 覆盖，修前红 / 修后绿读数落
  `.local/missions/fix-harness-jpeg-attachment-dec08/`。
