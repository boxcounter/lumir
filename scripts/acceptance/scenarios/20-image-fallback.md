---
id: "20-image-fallback"
item: 20
tier: full
title: 图片引用的可见回退（svg 正常显示 / 固有宽度不定者按栏宽填充 / 不可见即占位 / 脚本不执行）
fixtures: [image-fallback.md, image-fallback-normal.svg, image-fallback-percent.svg, image-fallback-empty.png, image-fallback-script.svg]
open: image-fallback.md
marker: "图片引用场景"
steps:
  - name: 渲染态（截图 + 编辑器基线）
    do: recordEditor
    as: doc
    expect:
      - shot: 渲染态
  - name: 磁盘基线
    do: record
    as: diskBase
    file: image-fallback.md
    expect:
      - label: 打开后磁盘文件未被触碰
        file: { path: image-fallback.md, unchangedSince: diskBase }
  - name: 可渲染的两种 svg 真的画出来了
    expect:
      - label: 带 width/height 的 svg 渲染，且该位置保留原始引用串
        ax: { has: "![normal svg](image-fallback-normal.svg)" }
      # svg **内部文本**的可见性在两个驱动上不可共用（2026-12-09 sweep 的 20 现场）：旧驱动把
      # `<img>` 里的 svg 当不透明图像、内部 <text> 以纯文本进树（`normal fixture`）；DSH 驱动只给
      # `AXImage (…) URL: data:image/svg+xml;base64,…`，内部文本只以 base64 形式存在（2026-12-09/
      # 20-image-fallback/ax/03-*.txt:250）。「该位置终态可见」因此落到两条判据上：
      #   ① 该引用渲染成**图片节点且几何非零**——DSH 分支判 `AXImage (…).*? @x,y 非零×非零`
      #      （与 219 同一口径；「渲染成 0×0 / 错误尺寸」这类形态在这一步判红），旧驱动分支判
      #      `AXGroup`（旧驱动对这个带 <text> 的 svg 不给 bbox，只能判节点在场）；
      #   ② 该位置没有落成回退占位（渲染失败时产品把引用换成「图片无法显示 / 读取失败」文本，
      #      两句文案都带这条引用的原文）——它只挡「回退生效」，不单独承担可见性。
      # 反向必红（离线复算见 .local/missions/native-full-sweep-dec09/reverse-red-sweep-b.log）：
      # 0×0 几何 / 换成占位 / 摘掉节点三种变异体分别判红。
      - label: 带 width/height 的 svg 渲染成图片节点且几何非零（DSH 分支判 bbox；旧驱动是 AXGroup 无 bbox）
        ax: { has: "/AXImage \\(!\\[normal svg\\]\\(image-fallback-normal\\.svg\\)\\).*? @\\d+,\\d+ [1-9]\\d*×[1-9]\\d*|AXGroup \\(!\\[normal svg\\]\\(image-fallback-normal\\.svg\\)\\)/" }
      - label: 该位置没有落成回退占位（渲染失败时这里会出现「图片无法显示 / 读取失败」）
        editor: { not: "/图片(?:无法显示|读取失败)：!\\[normal svg\\]\\(image-fallback-normal\\.svg\\)/" }
      - label: 固有宽度不定的 svg（width=100% + 仅 viewBox）按栏宽填充（M182 起；修复前靠尺寸兜底成 300×100）
        ax: { count: { pattern: "/AXImage \\(!\\[percent svg\\]\\(image-fallback-percent\\.svg\\)\\).*? @[0-9,-]+ [6-9][0-9]{2}×[12][0-9]{2}/", exact: 1 } }
      - label: 该位置保留原始引用串
        ax: { has: "![percent svg](image-fallback-percent.svg)" }
      - label: 图片行的源码仍被 replace 装饰藏起（节点 1 裁决 A = 维持现状）
        editor: { not: "![percent svg](image-fallback-percent.svg)" }
  - name: 不可见的两处落地可见占位（含原始引用串）
    expect:
      - label: 空位图（读取成功但无可解码内容）给占位，成因中立
        editor: { has: "图片无法显示：![empty bitmap](image-fallback-empty.png)" }
      - label: 目标缺失给占位，成因是读取失败（后端给得出原因）
        editor: { has: "图片读取失败：![missing svg](image-fallback-missing.svg)" }
      - label: 两条占位都不是零高度空白——占位文本本身在 AX 树里各是一个节点
        ax: { has: 'AXStaticText = "图片无法显示：![empty bitmap](image-fallback-empty.png)"' }
      - shot: 占位态
  - name: 安全腿：脚本未执行（与「终态可见」成对，缺一条即退化成负向空转）
    expect:
      # 与上一条同一口径：含脚本的 svg 在 DSH 驱动下同样只以 `AXImage (…) URL: data:…base64`
      # 出现，内部 <text>（`script fixture`）不进树。判据仍取「图片节点在场 + 没有落成占位」，
      # 并与同一步的两条脚本副作用负向断言配对——「终态可见」那一半由这两条承担，不再是空转。
      - label: 含脚本的 svg 渲染成图片节点且几何非零（DSH 分支判 bbox；旧驱动是 AXGroup 无 bbox）
        ax: { has: "/AXImage \\(!\\[script svg\\]\\(image-fallback-script\\.svg\\)\\).*? @\\d+,\\d+ [1-9]\\d*×[1-9]\\d*|AXGroup \\(!\\[script svg\\]\\(image-fallback-script\\.svg\\)\\)/" }
      - label: 该位置没有落成回退占位（渲染失败时脚本腿就没有被测对象）
        editor: { not: "/图片(?:无法显示|读取失败)：!\\[script svg\\]\\(image-fallback-script\\.svg\\)/" }
      - label: 该位置的原始引用串仍在（配对的正观测）
        ax: { has: "![script svg](image-fallback-script.svg)" }
      - label: 脚本副作用标记未出现（窗口标题未被改写）
        ax: { not: "LUMIR-SVG-SCRIPT-RAN" }
      - label: onload 副作用标记未出现
        ax: { not: "LUMIR-SVG-ONLOAD-RAN" }
  - name: 收尾：文档逐字节不变
    expect:
      - label: 编辑器文本与基线逐字节一致（装饰层不改写文档，ADR 0003 §3）
        editor: { unchangedSince: doc }
      - label: 磁盘文件未被改写
        file: { path: image-fallback.md, unchangedSince: diskBase }
---

说明：本场景覆盖 image-svg-and-fallback 的两条腿——可见回退（正常渲染 / 固有宽度不定者按栏宽填充 / 不可见占位）
与 SVG 安全腿里真机可观测的那一半。

- **「不发起外部请求」不在本层判**：套件断言词汇只有 AX 文本 / 编辑器文档 / 磁盘文件 / 诊断日志
  四类，没有网络探针——写在这里只能得到恒真的空转断言。请求腿归 chromium 层
  （`tests/visual/scenes/markdown-combo.spec.ts` 的「SVG 安全腿」，带临时内联实验的反向验证）。
- **「该位置可见」怎么判（这条是本场景最容易写错的地方）**：`<img>` 的 `alt` 与 svg 内部的
  `<text>` 都会进入 AX 树，**而且与渲染尺寸无关**——实测把实现回退成「渲染成 0×0 空白」的那一版，
  `AXGroup (![percent svg](…))` 与 `AXStaticText = "percent fixture"` **照样读得到**（截图里那一段
  是空的，AX 里却有文本）。所以「AX 里有这段文本」**不能**当可见性判据（这正是 REVIEW.md 「断言等价于子串」条
  的假绿形态）。本场景改用**几何读数**：不带 `<text>` 的 svg 在 AX 树上是一个 `AXImage` 节点，
  节点行里带 `@x,y w×h`——固有宽度不定者的断言因此写成「该 AXImage 的 bbox 宽度 = 栏宽」（M182 起：
  这类 svg 按包含块填充，不再靠尺寸兜底写成 300px 的固定宽度；条款见 docs/specs/image-reading.md
  §2），渲染不可见时
  该行要么不存在、要么是 `0×0`，断言如实 FAIL（反向验证现场见 PR 说明）。
- **带 `<text>` 的两张 svg 判「非零几何 + 没落成占位」，不判内部文本**（2026-12-09 驱动批次）：
  svg 内部 `<text>` 的可见性在两个驱动上形态不同——旧驱动把 `<img>` 当不透明图像、内部文本以
  纯文本进树（`normal fixture` / `script fixture`），而 DSH 驱动只给
  `AXImage (…) URL: data:image/svg+xml;base64,…`，内部文本只以 base64 存在（现场 2026-12-09/
  20-image-fallback/ax/03-*.txt:250）。判据因此取**几何**：DSH 分支判
  `AXImage (…).*? @x,y 非零×非零`（fixture 声明 240×80，实测 @382,279 240×81；与场景 219 的
  `[1-9]\d*×[1-9]\d*` 同一口径）——「渲染成 0×0 / 错误尺寸」的形态会判红，这正是 M182 修过的
  那一类形状；旧驱动分支判 `AXGroup` 在场（旧驱动对带 `<text>` 的 svg 不给 bbox，几何不可读，
  如实登记为形态差异）。第二条「该位置没有落成『图片无法显示 / 读取失败』占位」只挡「产品回退
  生效」，不单独承担可见性——占位文案缺席是「回退未发生」的必要条件，不是「像素已画出」的
  充分条件。
  **几何断言的 `.*?` 是驱动容差**：DSH 驱动在 `AXImage (…)` 与 `@x,y` 之间多渲染 `URL: data:…`，
  钉死 `\\) @` 相邻在 DSH 上命中 0 次；`.*?` 在 JS 正则里不跨行，判据仍只在**同一节点行内**成立。
- **脚本腿的判据是 `document.title`**：fixture 里的脚本与 onload 都试图把标题改成
  `LUMIR-SVG-SCRIPT-RAN` / `LUMIR-SVG-ONLOAD-RAN`；`<img>` 载入上下文按规范关闭脚本执行
  （依据见 `openspec/changes/archive/2026-09-18-image-svg-and-fallback/design.md` §4），所以标题应保持 `Lumir`。
  两条负向断言与同一步骤里的两条正观测配对。
- **手感/审美不下沉**：svg 在栏宽内的大小与留白观感归 Alex，本场景只留截图证据。
