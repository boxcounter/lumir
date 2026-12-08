# Design: add-harness-image-click-view-dec08

## 1. 目标

把 harness 图片卡的**已加载缩略图**接到既有 lightbox 上：零新后端命令、零新字节读取、零新视觉语言。
唯一需要改动的共享组件是「每次打开可指定焦点归还目标」，因为编辑器 lightbox 的归还目标是编辑器，而 harness 卡要回到缩略图。

## 2. 架构与接线

### 2.1 遮罩 API 的最小扩展

现状：`src/lightbox.ts` 的 `ImageLightbox.open(src, rawRef)` 只有一个入口，`createImageLightbox({ mount, restoreFocus })`
在装配层注入「回编辑器」。harness 面板不能复用这条归还路径（会把焦点送进编辑器正文）。

改法：

~~~ts
interface ImageLightbox {
  open(src: string, rawRef: string, options?: { restoreFocus?: () => void }): void;
}
~~~

- `createLightboxState` 在 `open` 时把 `options.restoreFocus ?? surface.restoreFocus` 存进本次状态；`close(reason !== "blur")` 调它，
  `close("blur")` 仍不抢焦点；关闭后清空，下一次打开重新取。四条关闭路径仍只经 `close` 一处。
- 缺省（编辑器图片、独立图片标签）不传 `options`，行为逐字不变。
- 单实例不变：`main.ts` 仍只建一个遮罩，挂在一个 mount 上；harness 面板通过依赖注入拿窄端口，不建第二个遮罩
  （避免 `escapeLayerId: "lightbox"` 两个实例重复注册层栈）。

### 2.2 面板依赖

`HarnessPanelDeps` 新增一个窄端口（命名实现期定，语义如下）：

~~~ts
openImage?(src: string, alt: string, restoreFocus: () => void): void;
~~~

`src/main.ts` 装配：

~~~ts
openImage: (src, alt, restoreFocus) => lightbox.open(src, alt, { restoreFocus }),
~~~

未注入时缩略图照常渲染、点击无动作——与 `blocks` 的「opener 未接线」同口径，不在面板里造第二套遮罩。
`main.ts` 的 `ImageLightbox` 实例仍在编辑器装配之前创建；harness 面板创建时它已存在。

### 2.3 DOM 形态

- transcript 卡（现状 `createImageCardEl(card, "transcript", ordinal)`）：把缩略图容器从 `div` 改为
  `button type="button"`（保留 `.lumir-hp-qc-thumb` 类与 `data-thumb-name`），内部仍是编号徽标 + `<img>`；
  整卡的 `role` 从 `img` 改为 `group`，可访问名仍由缩略图按钮承担（`Image N` + 文件名）。卡无其它按钮，不产生嵌套按钮。
- composer 卡：同样把缩略图容器改为 `button`；`@` / `×` 仍是卡内兄弟按钮，各自 `stopPropagation`。
  卡级 `mousedown preventDefault` 保留（选区保护），缩略图按钮另加 `mousedown preventDefault`（不抢 composer 焦点）。
- 两态共用同一 `createImageCardEl` 分支，只按 `mode` 决定是否挂 `@` / `×` 与可访问名来源（既有结构）。
- `button` 重置样式：`appearance:none`、`padding:0`、`border:0`、`background:transparent`、`font:inherit`；加载中 / 失败的
  虚线边框与 `…` / `?` 占位仍由既有 `.is-loading` / `.is-broken` 样式提供（不改变现有视觉）。

### 2.4 「已加载」的判据

打开入口只挂在成功 `applyImageThumb` 之后：该函数拿到非 `null` 的 blob URL、创建 `<img>` 并 `append` 后，
给缩略图按钮写 `data-thumb-url`（或维护 `Map<name, url>`）。点击时读当前 URL：

- `data-thumb-url` 不存在（加载中 / 失败 / 已 revoke）→ 不调用端口（按钮仍可聚焦，但 Enter / 点击无动作）。
- 不在 `applyImageThumb` 之前挂监听：没有可用 src 就没有打开路径，这是结构性保证，不靠开关。

## 3. 焦点与键盘

- 打开：点击 / `Enter` / `Space` → 调 `openImage(url, alt, restoreFocus)`；遮罩 `focus()` 接手焦点。
- 归还：`restoreFocus` 是闭包，按 `card.name` 在关闭时重新查找 `[data-thumb-name="<name>"]`：
  - 找到且仍有 `data-thumb-url` → `focus()` 该缩略图；
  - 卡已被重建 / 移除（流式重渲、撤回、删除）→ composer 卡回 `composerView.focus()`，transcript 卡回面板的既有焦点回落点
    （`panel` 容器或 composer，取实现期既有惯例），MUST NOT 落 `<body>`、MUST NOT 调编辑器 `view.focus()`。
- `Escape` 仍由既有 `escapeRouter` 在遮罩层栈顶消费；harness 不另注册键位，不改统一键位表。
- `Tab` 在遮罩内被既有 `keydown` 拦住（没有可聚焦子元素）；关闭后焦点回缩略图，下一次 `Tab` 从卡片位置继续。

## 4. 图像源与缓存

- 放大图 = 缩略图 `<img>` 的同一 blob URL（`harness_read_image` 读回的原图字节）。不重读、不使用发送期派生图。
- **打开期间钉住缓存**：缩略图 LRU 的 `activeNames` 只扫面板子树 `[data-thumb-name]`；遮罩里的 `<img>` 不在面板子树内，
  而流式重渲可能把卡片暂时移出。打开时把 `name` 加入面板的 `pinnedNames` 集合（`activeNames` 返回并集），关闭时移除；
  这样打开期间不会 `revokeObjectURL` 掉正在显示的图。
- 若 URL 已被 revoke（打开前缓存已淘汰但卡片仍显示旧 URL——正常路径不会发生，防御面）：`<img>` 会触发 error，
  按既有破图占位处理，不崩溃；不在打开路径上再读字节。

## 5. 视觉保真

本 change 无 HTML 原型；以下按 `docs/process/openspec-workflow.md`「有原型时的设计合同」逐表面给出**可对账**的视觉口径。
实现与 reviewer 按「观感一致」核对（并排截图），不追求逐像素。

### 5.1 表面与几何（不改）

| 表面 | 口径 |
|---|---|
| transcript / composer 图片卡 | 复用 `.lumir-hp-imgcard` 整族：边框 / 圆角 / 底色 / 内边距 / 卡间距**零改动**；卡内顺序仍是缩略图 + 元信息行（composer 另有右上角 `@` / `×` 动作区） |
| 缩略图 | 宽 **96 px**；高 **2 × `--lh-ui`**、上限 **3 × `--lh-ui`**；`object-fit: contain`、圆角 `--r4`；不放大、不裁切 |
| 编号徽标 | 左上角 `top:3px; left:3px`，最小 16×16、圆角 `--r4`、反色底（`--text` 底 / `--content-bg` 字）、mono `--fs-micro`；位次与层级不变 |
| 元信息行 | 既有 `.lumir-hp-qc-src`：`--fs-micro` 档、`--text-3` 色、不退让；行内容仍是文件名 + 宽×高 |
| 动作区 | composer `@` / `×` 的尺寸、位置、常显口径不变；不因缩略图变成按钮而位移 |

### 5.2 新增的指针 / 焦点反馈（只此两条）

- **cursor**：仅「已加载」缩略图 `cursor: zoom-in`；加载中 / 失败保持 `default`（不暗示可点）。
- **focus-visible**：复用既有口径 `outline: 2px solid var(--accent)` + 既有 offset；eink 主题按既有覆盖取 `--text`。
  不新增颜色 / 尺寸 token，不加 hover 浮层、不加放大镜图标、不加「点击查看」提示文案。
- 卡本身的 `:hover`（边框 / 底色）与今天一致，不因新增入口改变。

### 5.3 状态样式

| 状态 | 呈现 | 可打开 |
|---|---|---|
| 加载中 | 虚线边框 + `…`（既有 `.is-loading`） | 否 |
| 读回失败 | 虚线边框 + `?`（既有 `.is-broken`） | 否 |
| 已加载 | 缩略图 + 编号徽标；hover 卡边框 / 底色同今天 | 是 |
| 聚焦（键盘） | 既有 2 px `--accent` 描边（eink `--text`） | 是（Enter / Space） |
| 遮罩打开 | 既有 lightbox：`position:fixed; inset:0; z-index:20; padding: var(--sp-12)`，`--scrim` 压暗底层，图片居中、`max-width/max-height` 适配、不放大 | — |

### 5.4 遮罩与三主题

- 遮罩壳、图片类名、关闭逻辑全部复用 `.lumir-lightbox-overlay` / `.lumir-lightbox-img`；**本 change 不改 CSS 值**。
- `--scrim` 按主题取既有值（light 约 0.22 / dark 约 0.5 / eink 约 0.35，见 `src/style.css` 的主题块）；eink 保留明度差。
- 图片本体 MUST NOT 加 `filter` / `invert` / 新边框 / 新阴影；eink 下与编辑器内 lightbox 的观感一致。
- 字层级：不新增文本；遮罩没有标题 / 计数 / 工具栏。

### 5.5 验收对照

- 每个表面 × 三主题各取「关闭态」「打开态」并排截图（原型不存在，对照对象是**编辑器内既有 lightbox** 与**改动前的卡片**）。
- 观感项（cursor 出现时机、focus 描边粗细、遮罩压暗程度）在实现截图里逐项对照；**手感 / 审美仍归 Alex**，
  例如「单击打开是否太敏感」「关闭后回缩略图是否打断输入」由 Alex 在真机上手后裁决，不进机器判据。

## 6. 验证

- 单测：`lightbox.test.ts`（per-open restore、blur 不抢焦点、默认行为不变）；`harness-*.test.ts`（打开 / 不打开矩阵、按钮不误触、
  焦点归还、读回计数不变）。
- 反向必红：去掉「无 URL 不打开」、让 `@` 触发放大、把焦点归还改成 `body`，三条断言各自判红后恢复判绿。
- 真机场景 911：合成 vault + 合成图片，AX 断言遮罩可见、焦点归还、按钮不误触。
- 视觉：`scripts/gate.sh visual`；新基线或基线变化必须交 Alex 过目（人肉裁决点）。

## 7. 风险

- **卡重建导致焦点目标失效**：用 `card.name` 关闭时重查，而不是持有旧元素；找不到时回落到既有焦点回落点。
- **缓存淘汰与遮罩显示竞争**：打开期间 pin 住 name（`pinnedNames`），关闭释放；不在打开路径重读字节。
- **按钮化改变布局**：`button` 的 UA 样式会带入 padding / font / border，CSS 重置必须显式；视觉场景守住 96px / 2–3 lh / 徽标位次。
- **可访问名重复**：卡从 `role=img` 改为 `group` 后，读屏名只由缩略图按钮承担；避免「卡名 + 按钮名」双读。
- **与卡片既有手势冲突**：composer 的 `@` / `×` 各自 stopPropagation；卡级 mousedown preventDefault 保留，缩略图按钮另加一份。
