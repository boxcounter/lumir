# attachment-display 增量规格

> 起草注记（非规格正文）：Alex 2026-12-12 采纳 B。把「图片双击放大查看（lightbox）」改名并改写为「图片单击放大查看（lightbox）」：
> 单击放大、双击进入源码区间、焦点交还走 `focusPreservingReadingPosition`。整块复制现行 living spec 的该 requirement 再改
> （openspec-workflow「MODIFIED 是整块替换」条）；打开路径只有一条、图像源只有一条、遮罩形态 / 缩放口径 / 模态与焦点 / 关闭路径三条
> 的既有条款逐字保留。见 [proposal.md](../../proposal.md)。

## ADDED Requirements

### Requirement: 图片单击放大查看（lightbox）

md 文档内经 live preview 渲染为**可见图像**的图片引用 SHALL 支持**单击**打开应用内放大查看（lightbox
遮罩；Alex 2026-12-12 采纳 B，原为双击），覆盖三种引用形态：标准 Markdown `![alt](vault 内相对路径)`、标准 Markdown 外部 `http(s)`
目标、Obsidian 方言 `![[file.ext]]`。**外部 `http(s)` 形态只在它渲染成可见图像时才落在本 requirement
的射程内**：出厂 CSP 为 `img-src 'self' asset: data:`，远程 `http(s)` 引用不发起请求、经解码失败路径落下占位，
而占位没有打开路径（见本 requirement 的占位条款与「占位与加载态的引用没有打开路径」scenario）——
该形态列在此处是为了说明「同一段渲染代码的三个分支走同一条单击路径」，MUST NOT 读成「外部图片可以在
应用内放大查看」。单击的落点 SHALL 是该引用**终态渲染出的 `<img>` 元素自身**，
MUST NOT 挂在 widget 容器、加载态状态块或占位块上——「加载中」「字节读取失败」「终态不可见」三类形态
因此 MUST NOT 有任何打开路径。这是**结构性保证**（没有 `<img>` 就没有监听者），
MUST NOT 用额外开关或分支模拟。

**单击的判据**与 `activatable-elements` 的「主动作与手势表」同一份（`src/pointer-gesture.ts` 的 `elementClickOutcome`，MUST NOT 在图片上另写）：抬起时判定，仅主键，按下与抬起之间位移不超过点击抖动，`⌃` / `⇧` / `⌥` 任一在场不放大，双击的第二下（`detail` ≥ 2）不放大；`⌘`-点击与普通点击同结果（放大）；`⌃`-点击 SHALL 显式让开，MUST NOT 依赖浏览器是否为它派发 `click`；编辑器处于 IME 组合期时 MUST NOT 放大（放大会把焦点交给遮罩、打断组合）。指针外观见 `activatable-elements`（悬停 `zoom-in`，按住 `⌃` 退为 `default`）。

放大图 SHALL 取既有图片渲染路径的**同一图像源**（同一 `<img>` 语义、同一 `data:` / URL 字符串），
MUST NOT 新增第二条字节读取路径，MUST NOT 因打开遮罩再读一次附件字节。SVG 与位图 SHALL 走同一条打开
路径、同一呈现口径、同一关闭路径，MUST NOT 为 `svg` 立分支；放大查看 SHALL 沿用「SVG 图片的渲染安全性」
——只经 `<img>`（含 `data:` URL 形态），MUST NOT 用 `innerHTML` / `insertAdjacentHTML` / `DOMParser`
加插入节点等任何把图像内容内联进 DOM 的方式渲染放大图。

遮罩 SHALL 覆盖窗口内容区、图片在遮罩内居中，SHALL 定位在文档流之外（绝对 / 固定定位）——展开与关闭
MUST NOT 引起文档区或 masthead 的几何变化。缩放口径 SHALL 为**适配遮罩且不放大**：放大图的渲染尺寸
MUST NOT 越过遮罩的可用区域，MUST NOT 超过图像自身的像素尺寸（小图按原尺寸显示，不放大）。本版
MUST NOT 提供缩放控件、手势缩放与拖拽平移。

关闭路径 SHALL 有三条：`Esc`、点击遮罩（图片以外的区域）、在遮罩内再次双击图片；三条 SHALL 回到同一个
关闭实现。单击打开与三条关闭 SHALL NOT 改写文档（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3）、
SHALL NOT 改变选区或光标落点、MUST NOT 让图片行进入源码显露（图片行的显露口径维持现状：图片恒渲染，不随选区显露）。
按下 SHALL 阻止默认行为（与公式 / mermaid widget 同款）：原生 caret / 选区若滞留进被替换的 widget DOM，装饰重建后
落点会跳变。

**双击进入源码**（Alex 2026-12-12 采纳 B：进源码改用方向键或双击）：双击一张终态图片时，第一击已按单击打开遮罩，第二击落在
遮罩上；系统 SHALL 把这对连击识别为双击——判据取「遮罩由这张图的单击打开、第二击为无修饰主键、`detail` 为 2、落点与第一击
相距不超过点击抖动」（`isDoubleClickUpgrade`，window 捕获段监听，惰性安装，不进文档打开与键入路径）。识别后 SHALL 收起遮罩，
并把光标放进该引用的源码区间（`EditorState.doc` 不变）：进入点取按下位置所在的一侧——图片左半取区间起点之后一格，右半取
终点之前一格（`imageSourceEntry`），与方向键从该侧走进区间的第一步是同一个位置。第二击 MUST NOT 落到遮罩自己的「点击遮罩
关闭」「遮罩内双击图片关闭」路径上。图片自己的 `dblclick` 监听兜底「第一击没有放大」的形态（例如第一击带了修饰键）：同样进入源码。
图片行的显露口径不变，进入源码区间后图片仍是渲染态、光标不可见——本 requirement MUST NOT 为双击新增显露（「图片行是否随选区
显露」是另立的待办，落点 `src/preview/livePreview.ts` 的 Image 分支）。方向键进入源码区间的口径不变。遮罩关闭与双击进入源码
之后焦点 SHALL 回到编辑器，且交还焦点 SHALL 走 `focusPreservingReadingPosition`（MUST NOT 裸 `view.focus()`：WebKit 会把视口拽回
视口外的旧光标处，REVIEW.md「浮层 / 菜单关闭后交还焦点」条）；光标在视口一屏以外时，打开遮罩与各条关闭 / 进入路径前后编辑面
滚动容器的 `scrollTop` 相差不超过 1px。

遮罩 SHALL 是模态层：打开时 SHALL 持有焦点（`role="dialog"` + `aria-modal="true"`），持有焦点期间
`editor` 作用域的键 MUST NOT 穿透到文档（文档逐字节不变、光标不动），`Tab` SHALL 留在遮罩内；关闭后
焦点 SHALL 交还编辑器（`focusPreservingReadingPosition`）。遮罩的关闭键（`Esc`）SHALL 在遮罩上就地消费，MUST NOT 为同一
物理组合在统一键位表里注册第二条绑定；键位匹配 SHALL 复用键位层的 token 归一化（`keyToken`）。
焦点离开遮罩时（在遮罩之上另开面板 / 窗口失活）遮罩 SHALL 关闭，且 MUST NOT 抢焦点。

#### Scenario: 单击打开与三条关闭路径

- **WHEN** 单击文档里一张已渲染出来的图片；随后按 `Esc`；再单击打开后点击图片以外的遮罩区域；
  再单击打开后在放大图上双击
- **THEN** 每次打开时遮罩与其中的图片都可见（图片渲染尺寸宽高均非零）；三条关闭路径都让遮罩从可见变为
  不可见；全程文档内容与光标位置逐字节 / 逐值不变；关闭后焦点在编辑器内

#### Scenario: 修饰点击、非主键、拖拽与组合期不放大

- **WHEN** 对同一张图片依次做 `⌃`-点击（真点击加补发带 `ctrlKey` 的合成 `click`）、`⇧`-点击、`⌥`-点击、右键、起止都在图内且位移超过点击抖动的拖拽，以及编辑器处于 IME 组合期时的普通点击；每一项之后做一次普通点击
- **THEN** 前面每一项都不出现遮罩；其后的普通点击（组合结束后的那一次同理）都打开遮罩；`⌘`-点击与普通点击同结果

#### Scenario: 双击进入源码区间

- **WHEN** 双击一张图片的左半，再双击右半（每次之前光标在文档别处）
- **THEN** 两次遮罩都已收起；光标分别落在该引用源码区间的起点之后一格与终点之前一格，文档逐字节不变，图片仍是渲染态，焦点在编辑器内；方向键从起点右移一步、从终点左移一步落到同样的两个位置

#### Scenario: 关闭与进入源码不改变阅读位置

- **WHEN** 光标在文档前部（视口上方一屏以外）并持焦，视口滚到后部的图片处；单击放大，分别经 `Esc`、点击遮罩、遮罩内双击放大图关闭；另在同样现场直接双击图片进入源码
- **THEN** 每条路径前后编辑面 `scrollTop` 相差不超过 1px（真机同款 UA 的 WebKit 与 chromium 各判一次）

#### Scenario: 占位与加载态的引用没有打开路径

- **WHEN** 在同一份文档里单击下列各处的替换区：加载中状态块、`图片读取失败：…` 占位、
  `图片无法显示：…` 占位、`附件未找到` 占位、`内容嵌入不支持` 占位、外部 `http(s)` 目标不发起请求
  后经解码失败路径落下的占位；随后单击同一文档里一张已渲染成功的图片
- **THEN** 前六处一次都不出现遮罩（无空遮罩、无提示）；最后那一处能打开遮罩——正观测保证「不出现」
  不是恒真（判据 MUST NOT 退化成「遮罩不可见即通过」）

#### Scenario: 遮罩持有焦点期间编辑键不穿透、关闭后归还

- **WHEN** 单击打开遮罩后依次按 `⌃D`、`⌃K`、`⌃A`、`Tab` 与若干字符键，随后按 `Esc`，再在文档里按 `⌃D`
- **THEN** 遮罩打开期间文档内容与光标位置逐字节不变（编辑键不穿透，`Tab` 不把焦点送出遮罩）；`Esc`
  关闭后焦点回到编辑器——随后的 `⌃D` 真的删掉一个字符

#### Scenario: 放大图不越出遮罩、小图不放大

- **WHEN** 单击一张远大于窗口的图片，读放大图的渲染尺寸与遮罩的可用区域；再单击一张小于窗口的图片，
  读放大图的渲染尺寸与它的自然尺寸
- **THEN** 前者的渲染宽高都不超过遮罩可用区域（完整可见，不需要滚动或平移）；后者的渲染尺寸不超过
  其自然尺寸（不放大）

#### Scenario: SVG 与位图同构、放大图仍只经 img 渲染

- **WHEN** 分别单击一份位图引用（`![x](a.png)`）、一份固定尺寸 svg（`![x](a.svg)`）与一份方言形态
  （`![[a.svg]]`）；其中 svg 含 `<script>` 与指向 vault 外的 `<image href>`
- **THEN** 三者都打开遮罩且图片可见；呈现口径、关闭路径与焦点行为完全同形（同一条实现，无扩展名分支）；
  svg 放大图不发起该 svg 内部的外部引用请求、不产生脚本副作用（与内联渲染同一载入上下文）

## MODIFIED Requirements

### Requirement: 放大查看的字节来源与性能边界

放大查看 SHALL 复用内联渲染**已加载的同一图像源**，MUST NOT 因打开遮罩再读一次附件字节（可外部观测的
判据：`fs_read_attachment` 的调用计数在打开遮罩前后不变）。遮罩的 DOM SHALL 惰性建立（首次打开时建，
MUST NOT 在文档打开路径上预建、预 decode 或预测量）；打开与关闭 MUST NOT 在键入路径与文档打开路径上
新增解析或测量工作（ADR 0002 §6 的性能合同不因本能力放宽——打开 1MB Markdown < 100ms 的绝对阈值照旧）。

已知边界（如实记录，本版不做）：打开路径只有单击（鼠标；`⌘`-点击同结果，双击是进入源码，见「图片单击放大查看（lightbox）」）——本 capability 不提供键盘打开路径
（无命令 id、无默认绑定；键盘路径只覆盖关闭与焦点归还；编辑面图片没有 `⌘⏎` 放大路径是 ADR 0010 第 4 条的已知缺口，见 change `fix-editor-image-click-dec12` 的 design）；文档内没有「上一张 / 下一张」导航；
没有缩放控件、手势缩放、拖拽平移与「另存为」；50MB 附件上限下的大图放大内存表现按实现期实测记录，
本 change 不设新上限（上限口径见 fs-io）。这些边界的取舍与备选见 change 的 proposal 裁决点表。

#### Scenario: 打开遮罩不重复读字节

- **WHEN** 单击一张已渲染的图片打开遮罩，比对打开前后的 `fs_read_attachment` 调用计数与放大图的图像源
- **THEN** 调用计数与打开前相同；放大图与内联图取同一图像源（同一 `data:` URL / 同一 URL 字符串）

#### Scenario: 文档打开路径零新增

- **WHEN** 打开一份含十条图片引用的文档但一次都不点击图片，读 DOM 与读取计数
- **THEN** 文档的 DOM 里不存在遮罩节点（惰性建立）；**需要读附件字节的每处引用各只读一次**——
  该文档的十处引用里有一条是外部 `http(s)` 引用，它没有字节来源、不发起请求（经 ImageWidget 的
  解码失败路径直接落可见占位），不走附件读取通道，因此**按引用形态计的读取是 9 处，不等于引用条数 10**；
  调用计数 SHALL 以「打开遮罩前后不变」为判据（MUST NOT 因遮罩的准备而多出读取），
  MUST NOT 写死一个「恒等于引用条数」的等式

## REMOVED Requirements

### Requirement: 图片双击放大查看（lightbox）

**Reason**: Alex 2026-12-12 采纳 B：编辑器里图片的打开手势由双击改为单击，双击改为进入源码。requirement 名与其下场景名里的「双击打开」字样随之失真，需要改名。OpenSpec 1.12 本身支持 RENAMED（处理顺序 RENAMED → REMOVED → MODIFIED → ADDED），MODIFIED 块内的场景名也可以改；真正的约束在仓内对账门禁：`scripts/openspec-archive-check.mjs` 按名字把 MODIFIED 与 living requirement 配对，不认「RENAMED + 以新名 MODIFIED」（新名字在 living 里找不到，报 modified-missing）。因此改用同一批次的 ADDED「图片单击放大查看（lightbox）」整块取代旧 requirement。代价：门禁不对 REMOVED 块做逐段对账，「无静默丢段」由人工逐条核对——旧块的 5 个场景在新块里各有对应（名字只把「双击」换成「单击」，内容是超集），旧块段落全部保留或改写，有意反转的只有两处（「MUST NOT 借双击把光标送进源码区间」反转为双击进入源码；交还焦点由 `view.focus()` 改为 `focusPreservingReadingPosition`）。

**Migration**: 无数据迁移。引用旧 requirement 名的文字（本仓 `docs/`、`openspec/specs/` 内）随本 change 清扫到新名；capability Purpose 里的历史沿革句保留旧名（记录的是当时的名字，不是现行口径）。
