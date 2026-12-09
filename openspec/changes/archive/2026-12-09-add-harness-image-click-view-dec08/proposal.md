# Proposal: harness 面板里的图片卡可点击放大查看

- Change ID: add-harness-image-click-view-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-08）**：Alex 要求「harness pane transcript 与 composer 里的图片可以点击看大图」。
> 本 change 只做查看入口，不改图片的落盘、投递、编号、卡片布局与遮罩视觉。
## 节点 1：提案批准记录（2026-12-08）

Alex 2026-12-08 对三份图片提案的裁决原话「采纳你的推荐。」覆盖本 change 的四个裁决点
（proposal 末节）：单击缩略图打开（D1）、本版不做多图导航（D2）、做键盘入口（D3）、排除
assistant Markdown 图片（D4）。提案已并入 master（`7463c081`），实现按本提案逐条落地，
实现期未新增用户可见行为。

实现期的两处**技术细节**经编排方 2026-12-08 批准（为满足 design §4 的「关闭时解除钉住」与
内容换代的干净退出，不改变用户可见行为，不构成新裁决点）：
1. `ImageLightbox.open` 的每次打开参数除 `restoreFocus` 外增加 `onClose`（每次打开恰好一次的
   关闭通知，含焦点兜底 blur）；新增 `ImageLightbox.close(reason)` 供面板在内容换代时关闭。
2. 面板在清渲染面 / 摘 pane / 切 vault（先于缓存 revoke）时调用该关闭口。

同时**不**接线 `closeDocumentOverlays`、不合并遮罩状态机——`docs/backlog.md` 的
「lightbox 不随文档代际退出」条目保持开放。

## Why

harness 里现在有两类图片卡：transcript 的用户消息图片卡与 composer 输入区图片卡（`src/harness-panel.ts` 的
`createImageCardEl`，约 L5391–L5467）。两者都只渲染一个 96px 宽的缩略图 + 元信息行：composer 卡带 `@`（插入引用）与
`×`（移除），transcript 卡无按钮；**没有任何打开大图的路径**。用户贴了一张截图后，只能看缩略图，想确认细节（例如报错文字、
表格某个数字）没有入口。

现有素材已经具备：缩略图字节是 `harness_read_image` 读回的**原图**（内容寻址文件），以 blob URL 挂到 `<img>` 上，
CSS 只把它显示小；`src/lightbox.ts` 已有成熟的图片遮罩（对话框语义、三条关闭路径、焦点归还、Esc 层栈、三主题），
编辑器内图片与独立图片标签都在用它。因此这是一个**纯呈现接线**的 change：把缩略图接到既有遮罩上，新增零后端命令、
零字节读取路径、零新视觉语言。

## What Changes

1. **新增查看入口**（ADDED `harness` 能力「harness 图片卡的放大查看」）：transcript 与 composer 图片卡的**已加载缩略图**
   单击打开既有 lightbox；加载中 / 读回失败（`?` 占位）没有打开路径（没有可用 src 就没有监听）。
2. **触发与既有手势的边界**：composer 的 `@` / `×` 各自消费点击、不触发放大；transcript 卡缩略图即唯一入口；
   单击不改 composer 选区 / caret / 草稿，不触发卡片的其它动作。
3. **图像源**：放大图取该缩略图 `<img>` 的**同一 blob URL**（原分辨率、已解码）；不重读字节、不读发送期派生图。
4. **焦点与关闭**：复用既有遮罩的模态语义与三条关闭路径；关闭后焦点回到触发缩略图（卡已重建 / 移除时回到 composer 或面板的
   焦点回落点，不丢给 `<body>`、不回编辑器正文）。
5. **键盘**：缩略图可 Tab 到达，`Enter` / `Space` 打开；读屏名含 `Image N` 与文件名；聚焦态复用既有 focus-visible 口径。
6. **主题与视觉**：不新增颜色 / 尺寸 / 组件；遮罩用既有 `--scrim`，图片本体无滤镜 / 反色；eink 与既有编辑器 lightbox 同形
   （design.md 的「视觉保真」节给出可对账口径）。
7. **本版不做多图导航**：每次只打开被点的那一张；不引入跨消息的图像集合（裁决点 D2）。

## Non-goals

- 不做上一张 / 下一张、缩放控件、手势缩放、拖拽平移、旋转、「另存为」。
- 不加载 assistant 消息里 Markdown 图片节点的远程 URL（既有隐私 / CSP 口径：`Image` 节点按转义文本呈现），
  因此它们没有可放大的 `<img>`。
- 不改图片卡布局 / 缩略图尺寸 / 编号徽标 / 元信息行 / `@` / `×` 的位置与热区；不改落盘、投递、JSONL、草稿。
- 不改编辑器内图片与独立图片标签的既有**双击**手势；harness 卡用单击（裁决点 D1）。
- 不把 lightbox 改成可复用的通用组件库，不重写它的状态机；只增加「每次打开可指定焦点归还目标」这一条能力。

## Impact

- 影响的 specs：`harness`（1 条 ADDED）；`attachment-display` 的既有 lightbox 合同被复用但不改语义（无 delta）。
- 影响的代码 / 系统：`src/harness-panel.ts`（缩略图 button 化 / 键盘 / 焦点归还 / 打开期间钉住缓存 /
  内容换代关闭）、`src/lightbox.ts`（`open` 增加可选的每次打开焦点归还目标与关闭通知，默认行为不变；
  新增 `close(reason)` 内容换代关闭口，复用同一状态机）、`src/main.ts`（把同一个遮罩实例经窄端口注入面板，
  MUST NOT 建第二份）、`src/harness-panel.css`（缩略图 cursor / focus-visible 与既有主题口径）、
  `src/bindings/**` 无变化、`tests/unit/{lightbox,harness-thumb-cache}.test.ts`、
  `tests/visual/scenes/m440-harness-image-card.spec.ts`、`scripts/acceptance/scenarios/911-harness-image-click-view.md`。
- 关联约束：ADR 0002 第 6 条（遮罩惰性建立，打开 / 关闭不进文档打开路径）、ADR 0003 第 3 条（不改写文档 / 草稿）、
  `docs/process/openspec-workflow.md`「有原型时的设计合同：视觉保真必填」——本 change 没有 HTML 原型，但 design.md 仍按该节
  逐表面写视觉口径（布局 / 状态 / 字层级 / 三主题）。
- 视觉门禁：动过 `src/harness-panel.css` 与交互，必须本地跑 `scripts/gate.sh visual`；若新增视觉场景或基线变化，
  基线更新是**人肉裁决点**，停手交 Alex 过目。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | `01c31387`（首轮实现）+ `1fdd73cb`（评审 r1 返修）+ `684f4d93`（评审 r2 P3-5，场景判据作用域化）；分支 `impl-image-click-view-dec08`；合并 `625688ca`（集成第二轮） |
| released | 否 | 否：本批不打包 |
| machine PASS | 是（full visual 按 load 条件暂缓） | quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；受影响 visual specs 21 passed（m440 / m454 chromium + keyboard chromium 4 / webkit-realua 4），m440 / m454 另在 webkit-realua 结构模式 13 passed；full `gate.sh visual` 在 r1 返修后未跑（机器 load ≈5.2 > 4，另有并行 visual 跑批；按 lead 指令暂缓）。日志：`.local/reviews/add-harness-image-click-view-dec08/r1-fix/` |
| native PASS | 是 | 场景 911 真机 PASS（lead 2026-12-09 11:45，DSH driver，dev flavour；`.local/acceptance/2026-12-09/911-harness-image-click-view/status.txt` = PASS，46 断言、0 FAIL；日志 `.local/missions/batch-dec08/native-run-4.log`） |
| archived | 是 | 归档提交 `4bb116b2`；`--archived` PASS（0 条 MODIFIED / 对比 0 段，1 条 ADDED 已并入）；归档后 `validate --all --strict` `Totals: 35 passed, 0 failed (35 items)` |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。本表只覆盖五态；
workflow「归档记录要求」的两段仍须写进本节。

### 评审 r1 返修（返回 tip `1fdd73cb`）

- **P1-1（composer 缩略图 Enter 发送草稿）**：composer 的 capture keydown 在事件目标落在卡片按钮
  （缩略图 / `@` / `×`）内时直接让路、不 `preventDefault`；新增 keyboard 视觉用例
  （chromium + webkit-realua 各 4 条：Enter / Space 打开、`harness_send` 不增、草稿保留、Esc 回焦点后再
  Enter 仍打开、正向 Tab、`@` / `×` 的 Enter 各自生效），反向必红（去掉让路 → 两引擎 Enter 用例判红）。
- **P2-1（误关编辑器打开的遮罩）**：面板按 `imageViewOwned` 守门，内容换代只关本面板打开中的共享遮罩；
  单测「面板从未打开遮罩 → 内容换代 / 摘 pane 零调用 closeImage」，反向必红（去掉守门 → 判红）。
- **P2-2（已撤回 requirement 死引用）**：删掉 spec delta 里「图片投递前的长边降采样」引用。
- **P3**：已加载缩略图显式 `tabIndex=0`（P3-1）；三主题打开态改用 1600×1000 合成图重截并补聚焦态截图（P3-2）；
  design §2.3 的 button 重置措辞按实现校正（P3-4）；P3-3 的两引擎键入差异登记为本 change 的「手感项」（上方）。
- **r2 P3-5（场景判据作用域化）**：911 键盘段不再用全树子串判草稿存活，改为 `node` 断言
  `AXTextArea(composer) 含 DRAFT-KB` + `AXStaticText(transcript) 不含 DRAFT-KB`；composer 贴两张图，
  键盘 / 遮罩 / `@` / `×` 判据落在「图片 2」（transcript 只有图片 1，断言唯一可指）。
- 证据：`.local/reviews/add-harness-image-click-view-dec08/r1-fix/`（`redgreen-P1-keyboard-enter-red.log`、
  `redgreen-P2-ownership-red.log`、`visual-green-final.log`、`visual-webkit-realua-structural-m440-m454.log`、
  `gate-quick-r1fix.log`）。

### 归档前（五要件事实与指针）

- **方案已批准**：节点 1 记录见上节（Alex 2026-12-08「采纳你的推荐。」；提案并入 master `7463c081`）。
- **独立 reviewer**：r1 = `changes-requested`（tip `e6fd9c44`，`review-r1.md`：P1-1 键盘 Enter 发送、P2-1 误关编辑器遮罩、
  P2-2 死引用；P3 决定见 lead）→ 返修 `1fdd73cb`；**r2 = `clean/merge` @ `e7955aea`**。r2 的唯一 P3-5
  （911 键盘段的草稿判据作用域化 + composer 卡用「图片 2」区分）已在 `684f4d93` 处理（scenario-only）。
- **tasks**：全部勾选（4.1 / 4.2 真机本批勾选）；r1 新增项 1.8 / 1.9 / 2.5 / 3.5 / 5.5 已勾。
- **门禁与真机证据**：r1 返修后 quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；受影响 visual specs 21 passed
  （m440 / m454 chromium + keyboard chromium 4 / webkit-realua 4），m440 / m454 另在 webkit-realua 结构模式 13 passed；
  full `gate.sh visual` 在返修后未跑（load ≈5.2 > 4，按 lead 指令暂缓；首轮实现 tip 的 full visual 为 15/15 PASS / exit 0）。
  证据目录（绝对路径，可 `ls`）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-harness-image-click-view-dec08/`
  （三主题 × 两表面 + 聚焦态截图、`r1-fix/` 的反向必红与门禁日志、首轮 `redgreen-*.txt`）。native：911 真机 PASS（指针见上表 native PASS 行）。
- **要件 5（归档前读数）**：`scripts/docs-check.sh` PASS（含 archive-check 门禁模式与覆盖表一致性）；
  `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`；
  归档跟踪队列条目：唯一（本批补条目）。

### 归档后（归档提交后填写）— 2026-12-09

- 归档提交：`4bb116b2`。
- 包装器输出：`node scripts/openspec-archive.mjs add-harness-image-click-view-dec08` → `Task status: ✓ Complete`；`harness: update`，`+ 1 added`（`Totals: + 1, ~ 0, - 0, → 0`）；`Change 'add-harness-image-click-view-dec08' archived as '2026-12-09-add-harness-image-click-view-dec08'`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 1 条相对链接）`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`node scripts/openspec-archive-check.mjs --archived add-harness-image-click-view-dec08` → `PASS（0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段；1 条 ADDED 已并入）`。
- 归档后 `validate --all --strict` → `Totals: 35 passed, 0 failed (35 items)`。

## 裁决点（按推荐优先）

1. **触发手势**：推荐**单击缩略图**——harness 图片卡上没有任何单击动作，单击更可发现，且 `@` / `×` 是显式按钮、各自消费事件；
   备选是**双击**，与编辑器内图片的既有手势一致，但可发现性差，且 composer 卡已有 `mousedown preventDefault` 的选区保护，
   双击要额外处理首击不丢焦点。
2. **多图导航**：推荐**本版不做**，每次只开被点的那一张（复用既有单图遮罩，零新状态）；备选是在同一消息的图片间用 ←/→ 导航，
   需要把「消息内图序」注入遮罩并新增键盘绑定，超出「接线」范围。
3. **键盘入口**：推荐**做**（缩略图可 Tab、Enter / Space 打开）——这与可访问性口径一致，且成本仅一个 `tabIndex` 与一个按钮语义；
   备选是像编辑器内图片一样只支持鼠标打开（现状），但 harness 是长时间键盘操作的界面。
4. **assistant Markdown 图片**：推荐**排除**（既有隐私口径不加载模型给出的图片 URL，保持 `Image` 节点文本化）；备选是加载并放大，
   但这会打开远程图片请求面，属另一项安全裁决，不在本 change。

## 手感项（Alex 真机裁决，不进机器判据）

- **关闭遮罩后焦点落在缩略图上，随后直接键入的字符**：chromium 实测不会进入 composer 草稿（WebKit 会）。
  是否要把「关闭后焦点回 composer」作为手感取舍，留 Alex 真机上手裁决（design §5.5 同口径）。
