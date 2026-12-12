## ADDED Requirements

### Requirement: 可激活面的声明注册表与普查门禁

「主动作与手势表」要求的逐面声明 SHALL 落在一份可执行的注册表里（`tests/unit/activatable-registry.ts` 的 `REGISTRY`，与对账单测 `tests/unit/activatable-registry.test.ts`、普查场景共读同一份数据；ADR 0010 Decision 6，Alex「原则要强制执行」）。每条登记 SHALL 是「面 × 元素类别」，并声明：

- **面**：受控词表中的一个面 id（初始为：编辑器正文、vault 外只读文档、frontmatter 属性盒、表格全屏快照、代码块全屏、harness 正文、harness 工具卡片、harness 图片卡、harness 块全屏、摘录引用卡片）；
- **元素选择器**：该类元素在该面上的 CSS 选择器；
- **七种手势的结果**：普通点击、`⌘`-点击、`⌘⏎`、`Enter`、`⌥⏎`、`⌃`-点击、拖拽，取值来自受控词表（跟随当前标签 / 新标签 / 已开切到否则新标签 / 弹出链接菜单 / 直接打开 / 查看 / 跳回 / 文件树定位 / 提示 / 进入编辑 / 不激活）；
- **hover 外观**：不按修饰键、按住 `⌘`、按住 `⌃` 三态下的光标，取值为 `pointer` / `zoom-in` / 非手形；某个修饰状态下显示手形 SHALL 当且仅当同状态的点击会动作（外观如实）；
- **是否编辑优先**；
- **测试指针**：至少一个当下存在的视觉场景或真机场景路径；
- **给手形的样式规则**：该类元素的手形来自哪条样式规则（选择器原文），不显示手形的类别为空。

「本面没有可激活元素」SHALL 登记为该面的一条空声明（代码块全屏、frontmatter 属性盒属此类），MUST NOT 以不登记代替。

判据 SHALL 分两层，都进门禁：

1. **注册表层**（单测，随 `scripts/gate.sh quick` 的 `unit-tests` 与 CI 的前端单测执行）：静态扫描 `src/**` 下**全部** CSS 与全部 TS（含 CodeMirror 主题对象）里声明 `cursor` 为 `pointer` / `zoom-in`（及 `zoom-out` / `grab` / `grabbing`）的规则，**默认全收**、不按类名前缀划范围：每一条 MUST 被某条登记的「给手形的样式规则」认领，或列入受控的**控件豁免表**（按钮、标签、文件树行、浮层条目这类普通 UI 控件，ADR 0010 范围不含，须写理由；落在内容类名前缀里的控件须显式标注）；两个方向都对账（认领了却扫不到 = 僵尸判红）。`cursor` 取变量 / 函数、主题对象的选择器键不是静态字符串、手形写在不是「选择器键 → 样式对象」的位置，扫描器无法判定，MUST 判红。脚本直接给元素写 `cursor`（`style.cursor =` / `style["cursor"] =` / `setProperty("cursor")` / `cssText` / `Object.assign(el.style, …)` / `setAttribute("style", …)` / `innerHTML` 里的内联样式）会绕开静态扫描，MUST 判红。内容 DOM 的深拷贝点（`cloneNode` / `importNode`）MUST 登记它呈现的面（克隆保留类名、不带监听）；新增克隆点却没登记 MUST 判红。每个面 MUST 至少有一条声明，手势与外观 MUST 一致。**登记的每一格 MUST 等于由 ADR 0010 手势表按「元素类别 × 面的结构类别」推导的期望值**（⌃-点击与拖拽不激活、按住 ⌃ 去手形、只读面 `Enter` 等于普通点击、`⌘⏎` 等于 `⌘`-点击、`⌥⏎` 只对 `↗︎` 类弹链接菜单……）；与推导值不同的格子只能出现在带跟踪指针的**偏离清单**里，清单只收「等 Alex 裁决」的项（MUST NOT 收待修缺陷：缺陷改产品，不改登记），清单条目的登记值回到期望值即为僵尸，判红。登记的选择器找不到、测试指针路径不存在、声明值不在受控词表内 MUST 判红。照 `tests/unit/replace-widget-registry.test.ts` 与 `tests/unit/scrollbar-registry.test.ts` 的双向对账先例，并在文件末尾为每条判据各造一个必须判红的反向输入（含「新增一条手形规则」的各种造法：前缀外类名、取变量、`:hover`、后代选择器、主题对象写在别的文件、别的 CSS 文件）。
2. **普查层**（视觉场景 `tests/visual/scenes/activatable-census.spec.ts`，chromium + 视觉桩，属结构 / 计算属性断言，CI 的 `visual.yml` 结构层与本地 `scripts/gate.sh visual` 都执行；两个引擎各判一次：chromium 与真机同款 UA 的 WebKit）：为每个登记面装一份合成 fixture（含 composer 内的引用卡、transcript 里的图片缩略图与消息引用卡等同一元素的不同表面）并进入该面，遍历该面内容根下全部元素（`cursor` 是继承属性，只计自己声明手形的那一层；控件不计），计算 `cursor` 为 `pointer` 或 `zoom-in` 的元素 MUST 命中该面某条登记的选择器；按住 `⌃` 时内容根下 MUST 没有任何手形元素，按住 `⌘` 与指针悬停（`:hover`）到每个可见元素上时出现的手形元素同样 MUST 命中登记；对每条登记，实测三态 hover 与普通点击、`⌘`-点击、`⌃`-点击、拖拽，以及该面能合成的键盘手势（只读面的 `Enter` / `⌘⏎` / `⌥⏎`，编辑面的 `⌘⏎` / `⌥⏎`）；并对内容根下**每一个**手形元素各点一次，命中「无手形」登记的手形元素 MUST 判红；用桩记录（`open_external_url`、`link_open_path`、`link_resolve_note`、打开文件、放大遮罩、链接菜单在场）核对结果与声明一致；声明可激活的元素 MUST 显示手形，声明不激活的元素 MUST NOT 显示手形；空声明的面内 MUST 没有任何手形元素。编辑面的 `⌃`-点击在 chromium 里只触发 `contextmenu`（不发 `mousedown` / `mouseup`），读数没有区分度，该格只在 WebKit 项目里判。

注册表只分配责任，MUST NOT 成为第二套运行时分派：运行时行为仍只由各面的既有实现与 `src/link-follow.ts` 承担。新增或修改一个会呈现可激活元素的面 SHALL 在同一变更内先登记、再实现。WKWebView 独有的光标现象（如按住 `⌘` 时的光标）不在本门禁的判定面内，由 `align-link-activation-dec11` 的真机截图场景与 Alex 手感验收承担。

#### Scenario: 未登记的手形元素判红

- **WHEN** 在某个内容面新增一种带 `cursor: pointer` 的元素，却没有在注册表登记
- **THEN** 注册表单测（静态层）或普查场景（运行时层）至少一处判红，并指出该选择器或元素；整个面漏登同样判红

#### Scenario: 手形却点击无效判红

- **WHEN** 把某登记面的委托监听去掉，使一个手形元素点击后不产生任何声明的结果
- **THEN** 普查场景判红并指出该面与元素类别

#### Scenario: 僵尸登记判红

- **WHEN** 注册表里有一条登记，其选择器在被扫的样式文件里已不存在，或其测试指针路径不存在
- **THEN** 注册表单测判红

#### Scenario: 默认全收：前缀外与其他文件里的新手形规则判红

- **WHEN** 在任意 CSS 或 TS 文件里新增一条 `cursor: pointer`（前缀外类名、取变量、`:hover`、后代选择器、别的 CSS 文件、`src/preview` 之外的主题对象均算），且没有登记也没有列入控件豁免表
- **THEN** 注册表单测判红并指出该选择器；`cursor` 取变量或脚本直接写 `cursor` 同样判红

#### Scenario: 登记不能把违反手势表的实况声明为合规

- **WHEN** 把某条登记的 `⌃`-点击、拖拽、按住 `⌃` 的 hover，或非 `↗︎` 类的 `⌥⏎`，登记成与 ADR 0010 手势表推导值不同的结果，且没有对应的偏离清单条目
- **THEN** 注册表单测判红并写出推导的期望值；偏离清单只收等 Alex 裁决的项，且登记值回到期望值时该条成为僵尸判红

#### Scenario: 空声明的面没有手形元素

- **WHEN** 打开一个围栏代码块的全屏遮罩，其中代码文本含 `https://example.invalid/in-code`
- **THEN** 遮罩内容根下没有计算 `cursor` 为 `pointer` 或 `zoom-in` 的元素，与注册表中代码块全屏的空声明一致
