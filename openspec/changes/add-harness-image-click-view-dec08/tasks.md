# Tasks: add-harness-image-click-view-dec08

## 1. 接线与交互

- [ ] 1.1 `src/lightbox.ts`：`ImageLightbox.open` 增加可选的「本次打开结束后焦点归还目标」；状态机在 `open` 时记录、在
      `close(reason !== "blur")` 时调用它；未提供时行为与今天完全一致（编辑器 `view.focus()`）。四条关闭路径仍走同一个 `close`。
- [ ] 1.2 `src/harness-panel.ts` 的 `HarnessPanelDeps` 增加窄端口（如 `openImage(src, alt, restoreFocus)` 或直接注入 `lightbox`）；
      `src/main.ts` 把既有单实例遮罩接进去；未注入时缩略图照常渲染、点击无动作（与 `blocks` 的「opener 未接线」同口径）。
- [ ] 1.3 transcript 卡：缩略图在成功挂出 `<img>` 后成为可点 / 可聚焦入口（`role=button` 或原生 `button`，内部仍保留编号徽标与 `<img>`）；
      加载中 / `is-broken` 没有 `<img>` / 没有 blob URL 时不挂监听、不可聚焦。
- [ ] 1.4 composer 卡：缩略图同样可点 / 可聚焦；`@` 与 `×` 的点击各自 `stopPropagation`，不触发放大；卡片级 `mousedown
      preventDefault` 保住 composer 选区 / caret，单击不写草稿、不移动 caret。
- [ ] 1.5 焦点归还：关闭时若触发缩略图仍在 DOM 且未换名 → `focus()` 该缩略图；否则回 `composerView.focus()`（composer 卡）
      或面板的既有焦点回落点（transcript 卡）。MUST NOT 落到 `<body>`，MUST NOT 回编辑器正文。
- [ ] 1.6 遮罩打开期间缓存钉住：lightbox 打开的那张缩略图 URL 不得被缩略图 LRU 淘汰 / revoke（把当前名加入 active / pinned 集合，
      关闭时释放）；关闭后恢复既有淘汰口径。

## 2. 视觉与可访问性

- [ ] 2.1 `src/harness-panel.css`：已加载缩略图 `cursor: zoom-in`，加载中 / 失败保持 `default`；聚焦态复用既有
      `outline: 2px solid var(--accent)` 与既有 offset，eink 按既有覆盖取 `--text`；不新增颜色 / 尺寸 token。
- [ ] 2.2 读屏名：transcript 卡沿用 `D447`（含 `Image N` + 文件名）；composer 可聚焦缩略图的 `aria-label` 与卡内既有可访问名同源，
      不出现第二套编号文案。
- [ ] 2.3 遮罩本体零视觉改动：沿用 `.lumir-lightbox-overlay` / `.lumir-lightbox-img` 与 `--scrim`；图片无滤镜 / 反色 / 新边框。
- [ ] 2.4 三主题（light / dark / eink）各截一张打开态与关闭态；eink 下与编辑器 lightbox 并排对照（观感一致，非逐像素）。

## 3. 测试

- [ ] 3.1 单测（`tests/unit/lightbox.test.ts`）：每次打开的焦点归还目标被记录并在三条用户关闭路径调用一次；`blur` 路径不抢焦点；
      未提供时仍回默认编辑器焦点；重复 `open` / 迟到 `close` 无副作用。
- [ ] 3.2 单测（`tests/unit/harness-*.test.ts`）：已加载缩略图点击调用 `openImage`（src 与 `<img>` 逐字相同、alt 含 `Image N`）；
      加载中 / 失败 / 无 URL 时不调用；`@` / `×` 点击不调用；关闭后焦点回缩略图，缩略图被移除时回 composer / 面板回落点。
- [ ] 3.3 单测：打开前后 `harness_read_image` 计数不变（同一 blob URL，不重读字节）。
- [ ] 3.4 反向必红：把「无 URL 也能打开」「`@` 点击也打开」「关闭后焦点去 body」任一变异出来后，对应断言必须判红；
      恢复后判绿，两次读数进证据。

## 4. 验收与视觉门禁

- [ ] 4.1 新增真机验收场景 911（`scripts/acceptance/scenarios/911-harness-image-click-view.md`）：合成 vault 里贴一张图并发送，
      单击 transcript 缩略图 → 遮罩可见、图片可见；Esc 关闭后焦点回缩略图；composer 卡上单击 `@` / `×` 不打开遮罩；
      用 AX 断言「关闭后焦点在缩略图」与「遮罩打开时 tab 不穿透」。
- [ ] 4.2 场景 911 反向必红：把打开入口改回「无动作」或把焦点归还改成 body 时判红。
- [ ] 4.3 视觉：本地跑 `scripts/gate.sh visual`；新增 / 变化的整页或元素基线必须先出 diff 截图交 Alex 过目，
      MUST NOT 自行 `--update`（人肉裁决点）。若复用既有 `m440-harness-image-card` 场景即可覆盖，则不新增基线。
- [ ] 4.4 回扫既有图片相关验收场景（127 / 148 / 222 等）是否把「图片卡不可点」写成期望；逐条改准，不留下过期期望。

## 5. 门禁与收口

- [ ] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 5.2 `bash scripts/docs-check.sh` 通过。
- [ ] 5.3 `scripts/gate.sh quick` 与 `scripts/gate.sh visual` 通过；报告时照抄两行 GATE RESULT 原文 + 退出码。
- [ ] 5.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；失败项按「失败与 finding 归类」四类归因。
