# Design: eink 错误可见性

本文给实现者与 reviewer。Alex 只需读 proposal.md 的「裁决点」。证据目录：`.local/reviews/dogfood-dec11/eink-errors/`（本机，不入 git）：`screenshots/` 是现状的 Playwright 截图（light / dark / eink 各一套），`computed-styles.json` 是计算样式读数，`prototype.html` 与 `prototype-shots/` 是方案原型与逐方案截图。截图与原型只用合成文案。

## 1. 审计：错误呈现面与三主题取值

token 取值（`src/style.css`）：`--danger` light `#bf4438`、dark `#e08a80`、eink `#000000`（:130）；`--danger-tint` light `#f9ecea`、dark `rgba(224,138,128,.13)`、eink `transparent`（:131）；`--pending` 与 `--pending-tint` 同构（eink 为 `#000` 与 `transparent`）。「eink 可辨」一列：与同页正文或同类普通元素相比，有无色彩以外的差异。

| 面 | 选择器与出处 | eink 实际样式 | eink 可辨 |
|---|---|---|---|
| 设置：字段错误句 | `.lumir-set-field-error`（settings-panel.css:486-490） | 11.5px、字重 400、黑字、无框；其上提示句 `.lumir-set-hint` 为 11px `#6e6e6e` | 否 |
| 设置：输入框错态 | `.lumir-set-input[aria-invalid]`（:441-444）、模型行 `.lumir-set-mi[aria-invalid]`（:746-748） | 边线 1px `#000`；同页所有输入框默认边线就是 1px `#000` | 否 |
| 设置：模型行错误句 | `.lumir-set-row-error`（:769-771） | 11px 黑字 | 否 |
| 设置：顶部横幅 | `.lumir-set-banner.is-danger`（:1071-1074），`save-error` / `field-errors` / `load-error` / `file` 四种 | 1px 黑框、无底、标题半粗 | 弱：与同页卡片边框同形 |
| 设置：底栏状态 | `.lumir-set-status[data-tone="error"]`（:1127-1129） | 11.5px 黑字「需要修正（1 项）」；非错误态的 `dirty` 档是 `#3d3d3d` | 弱 |
| 设置：自动化生效说明 | `.lumir-set-auto-effective.is-bad`（:995-997） | 黑字，同一行其他说明是 `#6e6e6e` | 弱 |
| harness：transcript 错误行 | `.lumir-hp-error`（harness-panel.css:1024-1030），`appendError` 在 harness-panel.ts:8775 | 12px 黑字、无底、无边；正文是 15px 黑字 | 否 |
| harness：图片卡错态 | `.lumir-hp-imgcard.is-error`（:2573-2576） | 边框 `#000`，与普通卡片边框同色（由 `--border` 推断，未单独截图） | 否 |
| harness：工具失败行 | `.lumir-hp-tool-row.is-fail .lumir-hp-tool-ic`（:894-897） | 「✕」字形，形状承载语义 | 是（已有） |
| harness / vault：活动失败点 | `data-activity="failure"`（harness-panel.css:109-113，style.css:3178-3181） | 实心点加外环，形状承载语义 | 是（已有） |
| toast | `.lumir-toast`（style.css:1185-1208），`ToastTone` 只有 `neutral` 与 `success`（main.ts:1947） | 黑底白字块；错误与普通提示同形；3.5 秒后自动消失（main.ts:2112） | 弱：能看到有提示，看不出是错误 |
| 文件树重命名非法名 | `.ft-edit.is-invalid` 与 `.ft-edit-error`（style.css:3426-3437） | 底边 1.4px 黑、错误句黑字 | 弱 |
| 崩溃备份失败横幅 | `.recovery-banner`（style.css:966-986） | 黑字、无底、1px 下边线 | 否 |
| 退出确认框失败状态 | `.lumir-quit-status[data-tone="error"]`（style.css:3584-3586） | 黑字 | 否 |

不在范围内：callout 的 danger 族与 frontmatter 的 failed 状态是**用户文档里的内容样式**，不是界面错误提示，同源于 token 映射，但语义不同，本 change 不动。

**证据强度**：设置面板字段错误、写盘失败横幅、被挡横幅、harness 错误行（末尾与非末尾）、toast 六类有 Playwright chromium 截图与计算样式。其余行来自 CSS 源码与 token 取值推导，没有单独截图。截图在 chromium 下取得，真机 WKWebView 的字体与边线取整可能不同（未验证）。

## 2. 根因

不是某个组件漏写 eink 规则，而是 eink 的规则①「色彩全退场」把 `--danger` 与 `--pending` 同时映射到正文黑（ui-design-system spec「eink 降级规则」）。规则⑧的补偿是「强调档改由线宽承担」，但错误面没有人去挂线宽、字形或位置。已经做对的面都是**组件自己带了形状**：工具失败行用「✕」、活动状态点用实心点加外环、留存健康警示块用 3px 左条、上下文占用警示用下划线（harness-panel.css:1887-1893）。

## 3. 方案对比

四个方案都不引入色彩。原型里可逐个切换。评价维度：可辨认性（在整页里能不能被扫到）、与 eink 既有语言一致、实现面。

| | A 字形加字重 | B 左粗条加字形加字重 | C 反色标签 | D 虚线框加字形 |
|---|---|---|---|---|
| 可辨认性 | 中：前缀「✕」在 11px 下较小，字重差有限 | 高：竖向粗条是整页最强的结构线之一 | 高：黑块抢眼 | 高：但虚线框与「占位 / 禁用」的常见含义易混 |
| 与 eink 语言一致 | 一致（形状载语义，规则① / ⑧） | 一致（3px 左条先例：harness-panel.css:2354） | 有冲突：黑底白字已表示「当前」与「主按钮」 | 不一致：九条规则里没有虚线 |
| 实现面 | 纯 CSS | 纯 CSS | 需要新标记节点加新文案键（中英） | 纯 CSS，1.4px 在 1x 屏取整为 1px，需取整数线宽 |
| 读屏 | 字形用生成内容，需确认是否被朗读（未验证） | 同左 | 标签是文本节点，会被朗读，需要 `aria-hidden` 或并入文案 | 同 A |

**Alex 已裁决 B**（2026-12-11 21:00）。选择理由见 proposal「裁决与残留待确认项」。B 在 A 的基础上加条，所以 B 失效时（例如条被容器裁掉）退化为 A，仍有字形与字重。

## 4. 保存被挡时用户如何知道哪个字段、为什么

现状（代码事实）：后端拒绝时，错误句就近挂在字段下方，焦点落首个错误控件，没有绑定控件的错误落到顶部横幅，底栏显示「需要修正（N 项）」（settings-panel.ts:3580-3590、:1707-1725）。缺口有三处：

1. 焦点环在 eink 下是 2px 黑色轮廓（settings-panel.css:430-439），与「普通聚焦」同形，用户分不清「这是聚焦」还是「这是错误」。解决：错态输入框边线固定 2px 并保持错误句的左条（本 change 的标记）。
2. 有多处错误时，视野之外的错误没有入口。解决：顶部汇总横幅列出每一处（字段显示名加原因），点击条目滚动并聚焦对应控件。
3. 底栏只有计数。解决：错误态加字形与半粗，并给「转到第一处」动作。

写盘失败（保存调用抛错）：横幅粘顶（`position: sticky; top: 0`，在正文滚动容器内），底栏状态转为错误态「保存失败」并给「转到说明」，横幅沿用 `lumir-set-error-outlet` 的聚焦出口。

交互原型的场景 2 与 3 可在「现状 / 提议」间切换比较。

## 5. toast 的 error 语气

`ToastTone` 增加 `error`。DOM 与 `success` 对称（前缀 glyph 节点，`aria-hidden`），另有提示条内的竖条与关闭钮。

**停留与关闭**：Alex 裁决 8 秒后自动消失，可手动关（2026-12-11 21:00 与 21:10 两次表态，见 proposal 节点 1）。既有关闭钮只在 `sticky && options.dismissible` 时追加（src/main.ts:2071），Esc 关闭监听也挂在同一个分支里（:2094-2103）。error 语气不是 sticky（要自动消失），所以本 change 把这两处的条件放宽为「sticky 且 dismissible，或 tone 为 error」（判据收在 src/toast-stack.ts 的 `isClosable`），关闭钮的 `aria-label` 走文案表（error 缺省取 D961「关闭提示」，既有 `dismissLabel` 选项仍可覆盖）。关闭钮与 Escape 都走 `dismiss` → `removeToast(el)`，取消该条计时。自动消失计时取 8000ms：`ToastTone` 的真源与「语气加有无动作 → 时长」映射 `LIFETIME_MS` 都在 src/toast-stack.ts（toast 堆叠 change 落地），本 change 加 `error: { plain: 8000, actioned: 8000 }`。（实现批更正：起草稿把 `ToastTone` 与计时写在 src/main.ts:1947 / :2112；堆叠 change 落地后它们已移到 src/toast-stack.ts。）

**调用点归类**：把失败出口（`errorText(...)` 渲染的提示）切到 `error`，其余保持。默认规则：由后端错误信封渲染的失败归 error；前端本地判定的轻提示（链接目标不存在、锚点暂不支持、已撤回等）保持原语气。起草时的假设，实现批前由 lead 复核。清单由实现批在 tasks 4.2 逐条列出并附证据，grep 入口：`deps.toast(errorText`、`showToast(.*errorText`、`toast(errorText`（harness-panel.ts、main.ts、link-follow.ts、save-controller.ts 各有若干处）。

**与堆叠 change 的接口**：见 proposal「依赖与先后」。要点：error 是带计时的瞬态，计入它的瞬态上限 3、收起次序后于 neutral 与 success；同文本加同语气重复出现时合并为「×N」并重置 8 秒；`role="alert"` 在 `showToast` 创建元素时按 tone 设置（仅 error）；它保证所有移除路径共用 `removeToast(el)`，关闭钮调用同一函数。

容器级的读屏语义（`role="status"`、`aria-atomic="false"`）归堆叠 change；本 change 只让 error 提示条自带 `role="alert"`。嵌套 alert-in-status 的重复播报未验证。

## 6. 视觉保真

三主题同构（Alex 裁决范围）。线宽取整数像素：Chromium 在 1x 屏把 1.4px 取整成 1px（计算样式实测），WKWebView 真机行为未验证，因此新增标记不依赖 1.4px 与 1px 的区别。

**颜色**：左条、字形、2px 边线取 `--danger`（light `#bf4438`，dark `#e08a80`，eink `#000000`）；错误句文字色沿用现状（light 与 dark 为 `--danger`，eink 为 `--danger` 即黑）。标记本身与相邻背景的对比度（本次计算，WCAG 相对亮度公式）：light `#bf4438` 对 `#ffffff` 5.12:1，dark `#e08a80` 对 `#26272b` 5.77:1，eink `#000000` 对 `#ffffff` 21:1。light 横幅内的前景例外（`#b33d32`，style.css:967）保持。

**字形**：「✕」（U+2715），前缀，右边距 0.35em，与文字同字号，字重 700，颜色继承文字色，对读屏隐藏。

**字段错误句**（`.lumir-set-field-error`、`.lumir-set-row-error`、`.ft-edit-error`）：字重 `var(--fw-semibold)`（600）；左条 3px 实心 `var(--danger)`；左内边距 8px，上下内边距 2px；字号不变；前缀「✕」。

**错态输入框**（`aria-invalid="true"`）：边线 2px 实心 `var(--danger)`（原 1px）；聚焦时保持 2px，外加既有 2px 轮廓。

**顶部横幅**（`.lumir-set-banner.is-danger`、`.recovery-banner`）：左条 5px、其余边 1px 实心；标题行前缀「✕」；汇总项为列表，字段名带下划线表示可点。light 与 dark 的 `--danger-tint` 底色保留。`warn` 档（冲突）不变。

**底栏错误状态**：字重 600；前缀「✕」；其后的动作钮沿用 `.lumir-set-btn` 的次级钮样式。

**harness 错误行**（`.lumir-hp-error`）：左条 3px 实心 `var(--danger)`；圆角 0；左内边距 10px；字重 600；前缀「✕」；字号不变（12px）。light 与 dark 的 `--danger-tint` 底色保留。重试钮（`.lumir-hp-retry-btn`，下划线）沿用。

**error toast**：前缀「✕」，取 toast 前景色；**提示条内**的 4px 竖条（`::before` 伪元素，取 toast 前景色，圆角 2px，纵向撑满）。**不用 `border-left`**：toast 是黑块（eink）贴在白底上，外缘边框取前景色（白）会与页面底色融在一起而消失，原型截图里已看到；**不用 `box-shadow`**：阴影只允许两档（ui-design-system「设计 token 层」）。关闭钮「×」在末尾，`aria-label` 走文案表；同文本合并的「×N」计数在关闭钮之前。

**各状态**：hover 与 focus-visible 不新增差异；选中态（`--sel` 明度带）下错误句字重与左条保持。

**对账方式**：并排截图对照 `.local/reviews/dogfood-dec11/eink-errors/prototype-shots/` 下 `*-B.png`（文件名形如 `eink-scene1-B.png`、`light-scene1-B.png`、`dark-scene6-B.png`），口径是观感一致，不追求逐像素（原型字体度量与产品不同）。

## 7. 测试与验收

- 结构断言（chromium，进 CI 的结构层）：三主题下错误句计算样式带左条宽度、字重、字形生成内容，普通提示句不带；light 与 dark 的错误色仍是各自的 `--danger`；eink 下无彩色。
- 反向必红：把标记规则删掉后断言必须判红；把标记误加到普通提示句上断言必须判红。
- 行为：被挡时汇总横幅条目数等于错误数、点击条目后焦点落对应控件；写盘失败后底栏文案为错误态、横幅在 sticky 位置；error toast 在 8 秒后移除、关闭钮与 Esc 可提前关、关闭后计时被取消。
- 回扫既有断言：`persistence-health-nov23.spec.ts` 的 `assertBannerContrast`（三主题读崩溃备份横幅的前景 / 背景对比度）在加左条与字形后须仍 PASS；`m734-settings-panel.spec.ts` 里读 `.lumir-set-status` 文本的断言（「需要修正（2 项）」等）因底栏加了字形节点要确认 `toContainText` 仍成立（字形用生成内容则不进文本）。
- **视觉基线（三主题后扩大，基线更新是 Alex 的人肉裁决点）**：
  - 现有会变的 5 张（均为 light 默认主题）：`tests/visual/baselines/m734-settings-panel.spec.ts-snapshots/05-add-duplicate-chromium-darwin.png`、`.../09-validation-error-chromium-darwin.png`；`tests/visual/baselines/persistence-health-nov23.spec.ts-snapshots/recovery-banner-chromium-darwin.png`、`.../recovery-banner-element-chromium-darwin.png`；`tests/visual/baselines/tree-menu.spec.ts-snapshots/inline-rename-invalid-chromium-darwin.png`。
  - 核对后判定不受影响：`m734` 的 `01`-`04`、`06`-`08`、`10`（无错误态；`06` 的删除钮是危险动作按钮，不是错误呈现）、`quit-save-all-dialog-nov27` 的 `quit-dialog-*` 与 `quit-discard-confirm-*`（无失败状态行）、`harness-*-warning-block`（用 `--pending` 的警示块，不在范围内）。判定依据是逐个 `expectScreenshot` 调用与其所在用例的错误选择器交集，实现批动手前用同一方法复核一次。
  - 新增基线候选（新建不是 `--update`，同样送 Alex 过目）：设置面板字段错误 × 三主题；harness 错误行 × 三主题；error toast × 三主题。
  - 与已合并的 `propose-provider-base-url-visible-dec11` 的交叠：它改的是设置面板正文布局，会影响 `m734` 的 `05` 与 `09` 整面板截图；后合并方负责重截。
  - 处置步骤：`--update` 前把新旧截图放进 `.local/reviews/dogfood-dec11/` 并停下报告，等 Alex 过目。
- 真机：像素表现以 chromium 为近似，真机 WKWebView 复核由实现批申请真机时段（不在提案期做）。

## 8. 未验证项

- 真机 WKWebView 下左条、字形与 2px 边线的取整与渲染。
- 「✕」生成内容是否被读屏朗读；用 CSS `content` 的替代文本语法（`content: "✕" / ""`）的 WebKit 支持版本。
- e-ink 物理屏上的可辨认性与 3.5 秒 / 8 秒停留的体验（Alex 的 eink 是主题名，是否在真 e-ink 屏上使用，未确认）。
