# Tasks: add-harness-image-click-view-dec08

## 1. 接线与交互

- [x] 1.1 `src/lightbox.ts`：`ImageLightbox.open` 增加可选的「本次打开结束后焦点归还目标」与「本次打开恰好一次的关闭
      通知 `onClose`」；状态机在 `open` 时记录、在 `close(reason !== "blur")` 时调用归还目标、每条路径调一次 `onClose`；
      未提供时行为与今天完全一致（编辑器 `view.focus()`）。另加 `ImageLightbox.close(reason)`（内容换代关闭口，复用同一
      状态机 `close`，`document` 与其它非 blur 路径一样交还焦点）。四条关闭路径仍走同一个 `close`。
- [x] 1.2 `src/harness-panel.ts` 的 `HarnessPanelDeps` 增加窄端口 `openImage(src, alt, restoreFocus, onClose)` 与
      `closeImage()`；`src/main.ts` 把既有单实例遮罩接进去（MUST NOT 建第二份）；未注入时缩略图照常渲染、点击无动作
      （与 `blocks` 的「opener 未接线」同口径）。
- [x] 1.3 transcript 卡：缩略图在成功挂出 `<img>` 后成为可点 / 可聚焦入口（`role=button` 或原生 `button`，内部仍保留编号徽标与 `<img>`）；
      加载中 / `is-broken` 没有 `<img>` / 没有 blob URL 时不挂监听、不可聚焦。
- [x] 1.4 composer 卡：缩略图同样可点 / 可聚焦；`@` 与 `×` 的点击各自 `stopPropagation`，不触发放大；卡片级 `mousedown
      preventDefault` 保住 composer 选区 / caret，单击不写草稿、不移动 caret。
- [x] 1.5 焦点归还：关闭时若触发缩略图仍在 DOM 且未换名 → `focus()` 该缩略图；否则回 `composerView.focus()`（composer 卡）
      或面板的既有焦点回落点（transcript 卡）。MUST NOT 落到 `<body>`，MUST NOT 回编辑器正文。
- [x] 1.6 遮罩打开期间缓存钉住：lightbox 打开的那张缩略图 URL 不得被缩略图 LRU 淘汰 / revoke（把当前名加入 `pinnedImageNames`，
      `activeImageThumbNames` 返回并集）；关闭（含 blur）经 `onClose` 释放，关闭后恢复既有淘汰口径。
- [x] 1.7 内容换代退出：`clearTranscriptSurface()` 在清完 transcript 之后、缓存 prune 之前调 `closeImage()`；
      `attachTo(null)`（pane 收起）在 `panel.remove()` 之后调；切 vault 的 `imageThumbCache.clear()` 排在其后
      （先关遮罩、后 revoke）。关闭口 MUST NOT 接线 `closeDocumentOverlays`、MUST NOT 合并遮罩状态机。
- [x] 1.8 composer 的 capture 阶段 keydown 在事件目标落在卡片按钮（缩略图 / `@` / `×`）内时直接让路
      （不 `preventDefault`）：按钮的 Enter / Space 原生激活必须先于发送 / 编辑分支（评审 r1 P1-1）。
- [x] 1.9 内容换代关闭只关**本面板打开中**的共享遮罩（`imageViewOwned` 守门，与 `harnessBlocks.close`
      按来源守门同口径）；编辑器里打开的 lightbox 不因 harness 换代而退出（评审 r1 P2-1）。

## 2. 视觉与可访问性

- [x] 2.1 `src/harness-panel.css`：已加载缩略图 `cursor: zoom-in`，加载中 / 失败保持 `default`；聚焦态复用既有
      `outline: 2px solid var(--accent)` 与既有 offset，eink 按既有覆盖取 `--text`；不新增颜色 / 尺寸 token。
- [x] 2.2 读屏名：transcript 卡沿用 `D447`（含 `Image N` + 文件名）；composer 可聚焦缩略图的 `aria-label` 与卡内既有可访问名同源，
      不出现第二套编号文案。
- [x] 2.3 遮罩本体零视觉改动：沿用 `.lumir-lightbox-overlay` / `.lumir-lightbox-img` 与 `--scrim`；图片无滤镜 / 反色 / 新边框。
- [x] 2.4 三主题（light / dark / eink）各截一张打开态与关闭态 + 每主题一张键盘聚焦态（focus-visible 描边）；
      打开态用合成的 1600×1000 图（不用 1×1 占位，否则「居中 / 无滤镜 / 与编辑器 lightbox 同形」不可判）；
      eink 下与编辑器 lightbox 并排对照（观感一致，非逐像素）。证据在
      `.local/reviews/add-harness-image-click-view-dec08/`（评审 r1 P3-2）。
- [x] 2.5 已加载缩略图显式 `tabIndex = 0`（加载中 / 失败 `-1` 且 disabled）：macOS WebKit 在系统键盘
      导航关闭时不保证未声明 tabindex 的按钮进正向 Tab 序（评审 r1 P3-1）。

## 3. 测试

- [x] 3.1 单测（`tests/unit/lightbox.test.ts`）：每次打开的焦点归还目标被记录并在三条用户关闭路径调用一次；`blur` 路径不抢焦点；
      未提供时仍回默认编辑器焦点；重复 `open` / 迟到 `close` 无副作用。
- [x] 3.2 单测（`tests/unit/harness-thumb-cache.test.ts`）：已加载缩略图点击调用 `openImage`（src 与 `<img>` 逐字相同、alt 含
      `Image N`）；加载中 / 失败 / 无 URL 时不调用且不可聚焦；`@` / `×` 点击不调用；关闭后焦点回缩略图，缩略图被移除时回
      composer / 面板回落点；pane 收起时不对脱离文档的节点调 `focus`；会话切换 / 切 vault 先关遮罩再 revoke。
- [x] 3.3 单测：打开前后 `harness_read_image` 计数不变（同一 blob URL，不重读字节）；
      `lightbox.test.ts` 覆盖 per-open restore / onClose 每条路径恰好一次 / 默认行为不变。
- [x] 3.4 反向必红：把「无 URL 也能打开」「`@` 点击也打开」「关闭后焦点去 body」任一变异出来后，对应断言必须判红；
      恢复后判绿，两次读数进证据。
- [x] 3.5 键盘路径视觉用例（新文件 `tests/visual/scenes/harness-image-click-view-keyboard-dec08.spec.ts`，
      列入 webkit-realua 的 testMatch）：composer 缩略图聚焦时 Enter / Space 打开遮罩、`harness_send` 计数不增、
      草稿保留；Esc 后焦点回缩略图，再按 Enter 仍打开；正向 Tab 可达；`@` / `×` 的 Enter 只做各自动作。
      chromium 与 webkit-realua 各 4 条全绿；反向必红：去掉 1.8 的让路后两个引擎的 Enter 用例判红
      （证据 `.local/reviews/add-harness-image-click-view-dec08/r1-fix/`）。

## 4. 验收与视觉门禁

- [x] 4.1 场景 911 真机 PASS（lead 2026-12-09 11:45，DSH driver，dev flavour；安装版未运行、无需暂停）：证据
      `.local/acceptance/2026-12-09/911-harness-image-click-view/status.txt` = PASS（46 断言，0 FAIL；
      日志 `.local/missions/batch-dec08/native-run-4.log`）。911 首跑的 typeInNode 目标名与草稿判据是测试 oracle 缺陷，
      已在 master `ae6377e9` 修正后复跑 PASS。
- [x] 4.2 场景 911 反向必红：chromium / webkit-realua 键盘 spec 已做反向必红（M1 去按钮让路 / M2 去 tabIndex
      两引擎判红，`.local/reviews/add-harness-image-click-view-dec08/r2/mutant-M{1,2}-*.log`）；911 真机正向 PASS（4.1）
- [x] 4.3 视觉：本地跑 `scripts/gate.sh visual`；新增 / 变化的整页或元素基线必须先出 diff 截图交 Alex 过目，
      MUST NOT 自行 `--update`（人肉裁决点）。若复用既有 `m440-harness-image-card` 场景即可覆盖，则不新增基线。
- [x] 4.4 回扫既有图片相关验收场景（127 / 148 / 222 等）是否把「图片卡不可点」写成期望；逐条改准，不留下过期期望。
- [x] 4.5 评审 r2 P3-5：911 键盘段的草稿存活判据作用域化（composer 的 `AXTextArea` 节点正断言 +
  transcript 的 `AXStaticText` 负断言），composer 贴两张图让键盘 / 遮罩判据落在「图片 2」；
  `node scripts/acceptance/run.mjs --check` 与 `node scripts/acceptance/coverage.mjs --check` 均 PASS。

## 5. 门禁与收口

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 5.2 `bash scripts/docs-check.sh` 通过。
- [x] 5.3 `scripts/gate.sh quick` 与 `scripts/gate.sh visual` 通过；报告时照抄两行 GATE RESULT 原文 + 退出码。
- [x] 5.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；失败项按「失败与 finding 归类」四类归因。
- [x] 5.5 评审 r1 P2-2：删除 spec 增量里对已撤回 change `add-harness-image-send-downscale-dec08` 的
      「图片投递前的长边降采样」引用（living spec 无该 requirement；删除后 validate / docs-check 仍 PASS）。
