# ADR 0010: 内容里可激活元素的交互原则——外观如实、手势同义、每个面显式声明

- 状态: accepted
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 裁决记录

- Alex 2026-12-11 原话：「采纳推荐方案（3）。那组细节我接受。原则要强制执行。」对编排方追问的两处细节（菜单地址的展示方式、`⌥⏎` 与 Org mode 的 `M-RET` 是否冲突）：「这个我可以接受。我没有用 Org mode。没有肌肉习惯。」
- Alex 2026-12-12 就编辑器里单击图片的语义（A 改实现让单击进源码 / B 单击打开大图、进源码改用方向键或双击 / C 改本 ADR 承认现状）原话：「采纳 B。」本 ADR 第 3 条面差异第 1 点与上面现状表里图片一格据此改写；实现与规格见 change `fix-editor-image-click-dec12`。
- 编排方解读（非 Alex 原话，按解读执行）：
  - 菜单里的地址**完整显示、长地址自动换行**，不截断、不做中段省略；否则「离开本应用前先看到真实地址」的理由不成立。Decision 第 7 条的 eink 样式一款已按此改写。
  - 键盘入口保留 `⌥⏎`（Alex 没有 Org 的肌肉记忆）。
  - 「原则要强制执行」= Decision 第 6 条的两层机器判据（注册表单测双向对账 + 视觉普查场景）都进门禁，不是可选项。

## Context

### 范围

- 本 ADR 管**内容里可激活的元素**：由文档正文或 harness 消息内容产生、点了会去别处或打开查看器的元素。类别：wikilink、相对路径 md（应用内笔记）、外链（`[文字](url)`、裸 URL、角括号自动链接、链接定义行）、vault 内资产、纯锚点、harness 路径链接（文件 / 目录 / `路径:行号` / `路径:起-止`）、图片与附件引用、摘录回指卡片。面：编辑器正文（含表格 cell）、vault 外只读文档、frontmatter 属性盒、表格全屏快照、代码块全屏、harness 正文、harness 工具卡片、harness 图片卡、harness 块全屏。
- 不管按钮、标签页、文件树行、目录浮层条目、快速打开候选这类普通 UI 控件。文件树的打开落点已在 `multi-tabs`「打开语义」，链接的落点依附于它，本 ADR 不改。

### 现状（2026-12-11 读码与探针）

| 面 | 元素 | 普通点击 | ⌘-点击 | 键盘 | hover 外观 | 依据 |
|---|---|---|---|---|---|---|
| 编辑器正文 | wikilink、相对路径 md | 抬起时在当前标签跟随（dirty 退回新标签） | 新标签 | `⌘⏎` = ⌘-点击 | 手形 | `openspec/specs/keymap-commands/spec.md:714-720`、`src/preview/theme.ts:819-857` |
| 编辑器正文 | 外链、vault 内资产 | 不打开；放下光标并显露整条源码，URL 此时可见 | 打开 | `⌘⏎` 打开 | 手形，与点击结果不符；Alex 观察到按住 ⌘ 时变回箭头 | `keymap-commands/spec.md:716`、`src/link-follow.ts:444-446`、探针 |
| 编辑器正文 | 纯锚点 | 不激活，放下光标 | 提示「暂不支持锚点跳转」 | 同 ⌘-点击 | 手形 | `keymap-commands/spec.md:728` |
| 编辑器正文 | 图片 | 打开放大遮罩（**Alex 2026-12-12 采纳 B，change `fix-editor-image-click-dec12`**；起草时的读码与探针是「单击既不放光标也不激活、双击放大」，与本表原写的「进入源码编辑」也不符） | 同普通点击（放大） | 光标在图片引用起点或内部时 `⌘⏎` 打开同一张图的大图（**Alex 2026-12-12 采纳 C + ⌘⏎ 合并立项，change `add-image-reveal-and-cmd-enter-dec12`**，补上第 4 条的键盘路径）；方向键或双击进入源码区间，进入后原文与图片并显（原文在上一行、图片在下）。套在链接里的图片（`[![alt](path)](target)`）按外层链接激活：单击弹链接菜单、⌘-点击与 `⌘⏎` 打开链接，不开大图（**Alex 2026-12-12 采纳「外层链接优先」**） | `zoom-in`，按住 `⌃` 退为 `default` | `openspec/specs/attachment-display/spec.md`「图片单击放大查看（lightbox）」「编辑器图片的键盘查看（⌘⏎）」 |
| vault 外只读文档 | wikilink、相对路径 md、资产 | 不激活（没有解析基准） | 不激活 | 不激活 | 照常装饰，手形规则同样生效（读码推断，未探针） | `src/link-follow.ts:85`、`:252`、`:267-269`、`openspec/specs/quick-open/spec.md:493-494` |
| frontmatter 属性盒 | 属性值里的 `[[…]]` | 不是链接（wikilink 排除区），点击进入 YAML 源码 | 同左 | 无 | 非链接 | `src/preview/frontmatter.ts:55`、`openspec/specs/editor-live-preview/spec.md:1565-1568` |
| 表格全屏快照 | 克隆出的链接 | 无反应（探针） | 无反应（探针） | 无；遮罩内没有可聚焦元素 | 手形 + 链接色（探针读到 `cursor: pointer`） | `editor-live-preview/spec.md:991-994`、`src/table-fullscreen.ts:156`、`src/overlay-scope.ts:26-39` |
| 代码块全屏（编辑器与 harness） | 无可激活元素：代码上下文不产链接 | — | — | — | — | `editor-live-preview/spec.md:159`、`:1431-1432`；`openspec/specs/harness/spec.md:2083-2084` |
| harness 正文 | 外链（三种形态） | 打开 | 打开（监听不看修饰键） | 无 `⌘⏎`；`<a>` 能否 Tab 到取决于 WebKit 的「Tab 到链接」设置（未核实） | 手形 + 下划线 | `harness/spec.md:34`、`src/harness-panel.ts:2281-2290`、`src/harness-panel.css:755-760` |
| harness 正文、工具卡片 | 路径链接 | 文件：已开切到、未开新标签，带行号落行（正文另有行高亮）；目录：文件树定位 | 同普通点击 | `Enter`（元素是 button） | 手形 + 下划线 | `harness/spec.md:2020-2063`、`:2087-2095`、`src/harness-panel.ts:2212-2242` |
| harness 图片卡 | 已加载缩略图 | 打开放大遮罩 | 规格未定义 | `Enter` / `Space` | `zoom-in`，仅已加载时 | `harness/spec.md:6597-6603`、`src/harness-panel.css:2541-2545` |
| harness 块全屏（表格） | 克隆出的链接 | 无（遮罩内容不带监听） | 无 | 无 | 推断同表格全屏（未探针） | `harness/spec.md:2572-2574` |
| 摘录引用卡片 | 卡片 | 跳回原文并瞬态高亮 | 规格未定义 | 规格未定义 | 未查 | `harness/spec.md:1061`、`:1068-1071` |

- 探针：chromium + 本仓视觉桩，合成 fixture `tests/visual/fixtures/table-fullscreen/scene.md`。编辑器表格里外链的 `cursor` 是 `pointer`；普通点击后 `open_external_url` 调用 0 次，光标所在行显露为 `` | 甲 | `code` | [外链](https://example.com/a) | ``；⌘-点击调用 1 次。全屏快照里同一链接 `cursor` 是 `pointer`、颜色与编辑器相同，普通点击与 ⌘-点击都是 0 次。探针脚本与读数不入库（本机 `.local/probes/activatable-dec11/`）。
- 「按住 ⌘ 变回箭头」的机制没有定位。`src/` 里没有按修饰键改光标的代码；CodeMirror 6.43.15 唯一写光标的是 `crosshairCursor` 扩展，本仓未启用。推测来自 WKWebView 原生光标选择，未验证。

### 历史

- 2026-09-17 change `add-external-link-open` 让全部链接只由 `⌘⏎` / ⌘-点击激活，裸点击进入编辑；Alex 当时的要求是「增加打开它的快捷键」，提案里没有写普通点击为何不打开（`openspec/changes/archive/2026-09-17-add-external-link-open/proposal.md:11`、`:57`）。
- 2026-12-06 change `unify-document-navigation-dec06` 以「打开一份文档」为框，把内部链接的普通点击改成跟随，外链、资产、锚点列为非目标，理由写作「既有安全语义不变」（`openspec/changes/archive/2026-12-06-unify-document-navigation-dec06/proposal.md:12-30`、`:132`）。
- 「安全语义」没有出处。真正的安全措施是 Rust 侧的 scheme 白名单与 vault 路径校验，它们与手势无关：无论哪种手势发起，打开许可都只由后端判定（`keymap-commands/spec.md:731-735`）。手势能决定的只是「误点的代价」，这是体验问题。

### 外部参照（本轮抓取）

- Google Docs：点击带链接的文字弹出浮窗，显示地址并提供复制、编辑、移除；只读访客也弹，只剩复制（[9to5Google 2019-06-06](https://9to5google.com/2019/06/06/google-docs-links-material-theme/)）。官方帮助的「改链接 / 删链接」步骤是「点击该链接，再点 Change / Remove」（[Work with links & bookmarks](https://support.google.com/docs/answer/45893)）。
- Notion 默认点击即跳转；第三方扩展 TwoClick for Notion 把它改为弹出小浮窗：显示 URL、复制链接、在新标签打开，点浮窗里的 URL 才跟随（[socket.dev 上的扩展页](https://socket.dev/chrome/package/phkilfbmfdkgblfpjdkhoakpjgplhdfd)；该页直接抓取被 403 拒绝，以上文字取自搜索引擎返回的该页摘录）。
- Typora：设置「Clicking a Link」默认「Edit, ⌘-Click to Open」，可改为反向；指针停在链接上出现工具条，含 Open、打开位置菜单、编辑目标与 Copy Link（[Typora Links](https://docs.typora.io/guide/links)）。
- Obsidian：v0.13.25 起 Live Preview 里单击 wikilink 即跟随，用户请求加回「单击编辑」开关；官方成员给的编辑路径是拖选或右键（[论坛 33687](https://forum.obsidian.md/t/add-setting-to-enable-simple-left-click-link-editing-in-live-preview-mode/33687)）。
- Emacs：`mouse-1-click-follows-link` 默认 450 毫秒，短按跟随链接，长按放下 point，拖动永不跟随（[变量文档](https://doc.emacsen.de/30.2/var/mouse-1-click-follows-link.html)）；Org 的 `RET` 跟随要显式打开 `org-return-follows-link`（[Org FAQ](https://orgmode.org/worg/org-faq.html)）。
- VS Code 编辑器：悬停链接时光标不变、提示要 cmd+click；按住 cmd 再悬停，文字变蓝、光标变成可点形态（[microsoft/vscode#89643](https://github.com/microsoft/vscode/issues/89643)）。这是「外观随修饰键变化」的直接先例。

### 为什么写成 ADR

- 同一类元素的手势分在 `keymap-commands`、`multi-tabs`、`wikilink-navigation`、`editor-live-preview`、`attachment-display`、`harness` 六个 capability 里各自定义，没有共同遵守的规则。上表里外观与行为不符的四处（编辑器外链、vault 外只读文档、两种全屏快照）都是「新面没有声明」或「声明只写了行为没写外观」的产物。
- `keymap-commands/spec.md:473` 仍写「裸点击 SHALL 不拦截（链接文本可正常落点编辑）」，与同文件 `:716` 的内部链接普通点击跟随相矛盾，是 12-06 改设定后没清扫的旧句（REVIEW.md「现状断言只读了一句话」条）。

## Decision

1. **外观如实**：手形光标与 hover 态（下划线出现、底色变化）SHALL 只出现在「此刻点击会执行动作」的元素上。修饰键改变点击结果时，外观 SHALL 随修饰键实时变化：按住 ⌘ 时可直达的元素显示手形；按住 ⌃ 时 MUST NOT 显示手形（⌃-点击不激活）。不可激活处 MUST NOT 显示手形。链接色、尾标 `↗︎` / `→`、wikilink 药丸是**类别标识**，说明「这是什么、会去哪」，不承诺可点，在不可激活处可以保留。外观因此分成「可点承诺」与「类别标识」两层，理由：只读快照与 vault 外文档里的链接仍需如实呈现文档内容，若两层不分，修外观就只能连链接色一起去掉。
2. **每类元素只定义一次主动作**，各面共用：
   - 应用内笔记（wikilink、相对路径 md）：就地打开（12-06 裁决不变）。
   - 纯锚点：与应用内笔记同属 `→` 类，主动作同为跟随；锚点跳转落地前，跟随的结果是现有提示。
   - 离开本应用类（外链、vault 内资产，即 `↗︎` 类）：见裁决点 1。
   - harness 路径链接：文件按应用内笔记处理，目录按文件树定位处理。
   - 图片与附件引用：查看（放大遮罩）。
   - 摘录回指卡片：跳回原文。
3. **手势在各面同义**：
   | 手势 | 含义 |
   |---|---|
   | 普通点击（抬起时判定、无位移、无修饰） | 主动作 |
   | ⌘-点击 | 直达：应用内笔记新标签；`↗︎` 类直接打开；其余同主动作 |
   | `⌘⏎`（编辑面取光标所在，只读面取焦点所在） | 等于 ⌘-点击 |
   | `Enter`（只读面焦点所在） | 等于普通点击 |
   | ⌃-点击 | 让回系统次级点击，MUST NOT 激活（`keymap-commands/spec.md:473` 的既有拆分） |
   | Shift / ⌥-点击、拖拽 | 让回原生选区，MUST NOT 激活 |
   面与面之间只允许两处差异，二者都是面的结构事实，不是逐面的偏好。起草初稿只列了第一处；第二处已经存在（harness 路径链接未打开时落新标签，`harness/spec.md:2020-2022`）且有理由，因此写进原则：
   - **有没有可编辑落点**：普通点击在每个面上都执行主动作，不让给编辑。可编辑面另有进入源码的入口：键盘上光标移入元素的源码区间；声明了替代手势的类别另有该手势——目前只有图片与附件，双击进入源码区间（Alex 2026-12-12 裁决 B，change `fix-editor-image-click-dec12`）。图片与附件曾是「编辑优先」类别（单击进源码、双击查看，Alex 既有裁决 M111 / M112），该类别随 B 退役，当前没有编辑优先类别（harness 图片卡与编辑器图片一样单击即放大，`harness/spec.md:6597`）。
   - **有没有所在标签**：就地打开的落点是链接所在的标签；面不属于任何文档标签（harness 面板）时，就地打开退为「已开切到、未开新标签」，此时 ⌘-点击与普通点击结果相同（同一文件不开第二个标签，`openspec/specs/multi-tabs/spec.md:290-292`）。覆盖在编辑器之上的快照遮罩，所在标签就是它下面那个标签。
4. **键盘路径**：每个可激活元素 SHALL 有键盘路径。编辑面靠光标：`⌘⏎`。只读面靠焦点：元素 SHALL 显式可聚焦（`tabIndex = 0`，MUST NOT 依赖 WebKit 的「Tab 到链接」设置），`Enter` 等于普通点击，`⌘⏎` 等于 ⌘-点击。只读面上的焦点环沿用既有 focus-visible 口径。这条与 ADR 0006 的 Emacs keybinding PKM 定位一致：鼠标能做的，键盘都要能做。
5. **每个面显式声明**：新增或修改一个会呈现可激活元素的面时，SHALL 为其中每类元素声明普通点击、⌘-点击、`⌘⏎`、`Enter`、⌃-点击的结果与 hover 外观；「本面没有可激活元素」是合法声明，省略不是。声明的可执行居所是注册表与普查场景（见「机器化」），规格条款引用本 ADR，不各自重写手势表。
6. **机器化（强制执行，两层都进门禁；Alex「原则要强制执行」）**：
   - 注册表层（单测，照 `tests/unit/replace-widget-registry.test.ts` 与 `tests/unit/scrollbar-registry.test.ts` 的双向对账）：登记「面 × 元素类别 → 五种手势的声明结果 + 外观 + 测试指针」；静态扫描内容面 CSS 里带 `cursor: pointer` 的选择器，每个都必须属于某条登记，登记的选择器在源码里查不到同样判红。
   - 普查层（视觉场景，chromium + 视觉桩）：每个登记的面放一份合成 fixture，场景遍历内容根下所有 `cursor` 为 `pointer` 的元素，逐个核对它在注册表里、普通点击与 ⌘-点击在桩记录里（`open_external_url`、`link_open_path`、`link_resolve_note`、打开文件）产生的结果与声明一致。本轮探针已证明这几个读数在 chromium 里两秒内可得；它今天就会把表格全屏判红。
   - 边界：WKWebView 才有的光标现象（按住 ⌘ 变箭头）chromium 看不到，AX 树也不带光标形状，这一项留给真机探针与 Alex 手感验收。注册表只分配责任，MUST NOT 成为第二套运行时分派。
7. **裁决点 1：`↗︎` 类（外链、vault 内资产）的普通点击**。候选：
   | 方案 | 普通点击 | 优点 | 代价 |
   |---|---|---|---|
   | (1) 维持不打开，只修外观 | 放光标、显露源码；手形只在按住 ⌘ 时出现 | 改动最小；VS Code、Typora 默认同此 | 同一编辑器里 `→` 链接点了就走、`↗︎` 链接点了不走，外观只差尾标；harness 里同一种链接点了就开，跨面不同义只能用「可编辑落点」解释，而内部链接已不按这个解释 |
   | (2) 直接打开 | 与内部链接、harness 现状一致 | 规则最简单；Notion、Obsidian、Emacs 短按同此 | 「离开本应用」比应用内跳转代价高：切到浏览器，`⌘[` 回不来；打开前看不到完整 URL；编辑链接文字只能靠键盘、拖选或 Shift-点击 |
   | (3) 弹出链接菜单（推荐） | 弹出锚在链接下方的小菜单：完整 URL、「在浏览器打开」（资产为「用默认应用打开」）、「复制链接」、可编辑面另有「编辑链接」 | 离开本应用前先看到真实地址，显示文字与地址不一致时能当场发现；复制链接今天没有直接入口；「编辑链接」给编辑一个可发现的入口；Google Docs、Typora 工具条、TwoClick 同此 | 打开多一步，由 ⌘-点击直达抵消；新增一个浮层组件 |
   | (4) 短按打开、长按放光标 | Emacs 的 450 毫秒口径 | 一个手势兼顾两件事，对 Emacs 用户熟悉 | 时长阈值没有外观可表达，与第 1 条冲突；不可发现 |
   推荐 (3)，并捆绑以下细节（裁决点 2 是对这组捆绑的确认）。**Alex 已裁决采纳 (3) 与这组细节，见裁决记录。**
   - **菜单消费这次点击**，不放光标、不显露源码。不消费的变体（像 Google Docs 那样同时放光标）在 Lumir 里不成立：光标进入链接会显露整条源码，链接在菜单弹出的同一拍重排，菜单的锚点随之跳动，URL 也会在源码与菜单里出现两次。
   - **⌘-点击与 `⌘⏎` 保留为直达打开**，与第 3 条的手势表一致。
   - **只读面同样弹菜单**（harness 正文、全屏快照），去掉「编辑链接」一项。这是第 3 条「手势同义」的直接推论；Google Docs 的只读访客同样弹浮窗。代价是 harness 的外链从一步变两步。
   - **内部链接不进菜单**，维持 12-06 裁决。理由是代价不同：应用内跳转可以用 `⌘[` 退回，离开本应用退不回；这个区别已经由 `→` / `↗︎` 尾标画在界面上，用户看得见。
   - **键盘入口**：新命令 `link.actions`，候选默认键 `⌥⏎`（本仓 `⌥` 是 Emacs 的 Meta，键位表 `src/keys.ts` 里 `⌥⏎` 目前没有占用）。只读面上焦点所在时 `Enter` 弹菜单（等于普通点击）。菜单内 `↑` / `↓` 与 `⌃N` / `⌃P` 移动，`Enter` 执行，`Esc` / `⌃G` 关闭并把焦点还给发起处。
   - **eink 样式**：白底、1.4px 黑边、无阴影；当前项用 `--sel` 底与 `--sel-text` 字，照 harness 模型选择浮层的既有 eink 写法（`src/harness-panel.css:1595-1597`、`:1657-1660`），零新 token。URL 行用正文色等宽字，完整显示，长地址按字符自动换行，MUST NOT 截断或省略（裁决记录的编排方解读）。
   - 外观：`↗︎` 类在可编辑面上保持手形（点击确实会弹菜单）。
   若 Alex 的实际用法是「几乎只在浏览器打开、极少看或复制地址」，(2) 更合适；⌘-点击直达在 (3) 下照样可用，这一点降低了 (3) 的代价。
8. **备择方案（已考虑并排除）**：逐面各写一份手势表——这正是现状的来源，六个 capability 各写一份，四处外观与行为脱节；用一个全局开关在「编辑优先 / 打开优先」之间切换——Typora 的做法，单用户场景下开关等于把裁决推迟，且两套行为都要测。

## Consequences

### 正面

- 手形重新可信：看到手形就能点，按住 ⌘ 时看到的手形就是 ⌘-点击会发生的事。
- 新面不能再静默省略：注册表与普查场景让「克隆了链接却没定义点击」这类缺陷在门禁里判红，而不是等 dogfood 撞到。
- 手势规则只有一份；各 capability 的规格只认主动作与落点，引用本 ADR。

### 代价与风险

- 对齐 change 的工作面（本 ADR 接受后另起 OpenSpec change，本轮不写）：
  - **表格全屏快照的链接**（Alex 发现点击无反应）：快照是只读面，所在标签是它下面的编辑器标签。按第 2、3 条，快照里的链接 SHALL 与编辑器里同类链接同义：应用内笔记普通点击关闭遮罩并在该标签就地跟随，⌘-点击新标签；`↗︎` 类按裁决点 1；锚点同编辑器。实现方向：克隆时把每个链接元素在源文档里的位置（对原元素取 `posAtDOM`）写到克隆元素的数据属性上；遮罩根节点上的委托监听把点击映射回源视图的 `linkTargetAt`，复用 `src/link-follow.ts` 的同一份判定与跟随，MUST NOT 在快照侧再分类一次（REVIEW.md「同一语义两处真源」条）。监听挂在遮罩根上、不进克隆，「克隆不带事件监听」的结构性只读不破；文档代际变化时遮罩本就关闭（`editor-live-preview/spec.md:1005-1007`），位置不会失效。快照里的链接改为可聚焦，`Tab` 在遮罩内的链接间循环，`editor-live-preview` 关于「快照里没有可聚焦元素」的表述随之改写。
  - harness 块全屏里的表格同上，判定源换成 harness 面板的既有打开出口。代码块全屏登记为「无可激活元素」。
  - 编辑器 `↗︎` 类按裁决点 1 实现；按住 ⌘ 变箭头的现象先在 WKWebView 上做探针定位，再修，修后 ⌘ 按住时可直达元素显示手形。
  - vault 外只读文档里不可激活的链接去掉手形，保留类别标识。
  - 纯锚点普通点击改为跟随（结果为现有提示）。
  - harness 外链：⌃-点击显式让开；`<a>` 与路径 button 显式 `tabIndex = 0`；焦点所在时 `⌘⏎` 等于 ⌘-点击。
  - 规格清扫：`keymap-commands/spec.md:473` 的旧句，`keymap-commands/spec.md:716` 与 `multi-tabs/spec.md:277-278` 的「既有安全语义」改为引用本 ADR。
  - 注册表单测与普查视觉场景；新增与回扫真机验收场景（含 12 号链接场景对普通点击的期望）。
- 方案 (3) 新增一个浮层组件，要接入既有的浮层放置、Escape 层栈与焦点归还；它有新像素，视觉基线更新照例送 Alex 过目。
- harness 外链在 (3) 下从一步变两步；Alex 若在 harness 里高频开外链，这是可感知的变慢。
- 普查场景只在 chromium 上判外观；WKWebView 特有的光标行为只能靠真机探针与 Alex 手感。

## Revisit 条件

- 新增一种不能归入第 2 条六类的可激活元素（如可执行的任务复选框、嵌入卡片）时。
- Lumir 加入自己的网页查看面，「离开本应用」与「应用内跳转」的代价差消失时。
- Alex 在 dogfood 中裁定菜单（或所选方案）的手感不可接受时。
