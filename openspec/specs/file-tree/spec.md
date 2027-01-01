# file-tree Specification

## Purpose

定义 app-shell `fileTree` pane 的文件树行为：全类型条目展示与折叠、点击打开文件（按文件类型选编辑器模式）、watch 驱动的增量刷新（不丢展开状态）、未打开 vault 空态。由 change `add-vault-workspace` 归档并入（2026-09-05，实现 M18 + M20 接线与 defaultMode 修复）。

## Requirements

### Requirement: 全类型文件树展示

系统 SHALL 在 app-shell 的侧栏（宽度口径见 ui-design-system「应用骨架布局」）挂载文件树，展示当前 vault 的全类型条目（目录可折叠，默认排序：目录在前、同缀按名称）。条目 SHALL 显示文件名与类型区分（至少区分目录 / Markdown / 图片等可预览附件 / 其他）。树的行形态 SHALL 取 design tokens：行高 25px、层级缩进 `8px + 14px × 层深`、选中态底色 `--sel`、hover 底色 `--hover`；eink 主题下选中态 SHALL 为黑底反白，行内次级元素（徽标 / ghost 项）SHALL 同步反白（eink 降级规则 ④）。树的数据来源 SHALL 为 fs-io 的枚举结果、按需枚举结果（`fs_scan_dir`，见 fs-io「按需枚举目录」）与 watch 增量事件，webview MUST NOT 直接访问文件系统（ADR 0002 §3）。

**可见集 SHALL 包含惰性条目**：被 vault 自己的 VCS 忽略声明（用户规则）命中的目录与文件、以及命中 fs-io **惰性档**（`vault.ignore` 里档位为 `"lazy"` 的名字，默认含 `node_modules` / `target` / `dist` 等 12 名）的目录与文件，SHALL 与普通条目一样出现在树里（同一行形态、可折叠 / 可点开、可右键），MUST NOT 因为「不在装载时的枚举结果里的深层」而被隐藏或渲染成不可用。惰性目录的子孙不在装载结果里，SHALL 在**用户展开时**经 `fs_scan_dir` 取回一层并合并进树模型；树 MUST NOT 把一个尚未取回子孙的惰性目录渲染成**空目录**（两种状态在模型里必须可区分——fs-io 的惰性标记即此用途），MUST NOT 因为取数在途而阻塞界面（ADR 0002 §6）。被 fs-io **不显示档**（`vault.ignore` 里档位为 `"hidden"` 的名字，默认 `.git` / `.DS_Store`，另含恒定临时文件模式）挡住的名字不出现在树里（口径见 fs-io「全类型递归枚举」），且这必须靠**单一真源**保证：这些名字的增量事件在 fs-io 侧就被挡下（fs-io「watch 增量事件流」的组件判定），树侧 MUST NOT 依赖自己的一份名单做二次过滤（前端没有、也不该有第二份忽略名单）。名单的具体内容 MUST NOT 在树侧硬编码：默认 lazy 档自 2026-10-18 起不再含 `test-results` / `perf-results`，这类名单变动只改 fs-io 的默认地图，树的行为随「惰性标记」自动跟随。

惰性条目的可见性 MUST NOT 被读成「它已进索引」：链接解析与附件索引只覆盖主动枚举的条目（见 fs-io 的确定性条款）。

#### Scenario: 全类型混合展示

- **WHEN** vault 含 md、代码、图片、嵌套目录
- **THEN** 文件树全部展示并正确区分类型，不只展示 Markdown

#### Scenario: 行形态与层级缩进

- **WHEN** 展开三层嵌套目录并选中其中一个文件
- **THEN** 各行高 25px，缩进按 `8px + 14px × 层深` 逐级递增；选中行取选中态底色（eink 下黑底反白）

#### Scenario: 被忽略规则挡住的目录与文件仍然可见

- **WHEN** vault 根的 `.gitignore` 声明 `.local/`（磁盘上有 `.local/tutorial.md`），用户打开该 vault
- **THEN** 树里出现 `.local` 行（与普通目录同一行形态），展开后出现 `tutorial.md`，点开可读到正文

#### Scenario: 惰性档名字出现在树里且可展开

- **WHEN** 默认配置下 vault 根有 `node_modules/` 与 `target/`
- **THEN** 树里出现 `node_modules` 与 `target` 两行（惰性行，与普通目录同一行形态）；展开其中一行后，其直接子条目出现在树里；未展开时 MUST NOT 渲染成空目录

#### Scenario: 惰性目录不被渲染成空目录

- **WHEN** 用户展开一个惰性目录而取数尚在途中
- **THEN** 该目录 MUST NOT 呈现为「没有子条目的空目录」（展开态与空态在树模型里由惰性标记区分），界面不被阻塞；取回后子条目按排序规则并入

#### Scenario: 内置规则名字不出现在树里

- **WHEN** vault 根含 `.git/`（即使 `.gitignore` 里写了 `!.git/` 把它取反）
- **THEN** 树里没有 `.git` 的行（与今日行为一致；不显示档不可被用户规则的取反推翻）

### Requirement: watch 驱动的增量刷新

文件树 SHALL 消费 `fs:entry_changed` 增量事件对树做局部更新（新增节点、删除节点、更新条目），MUST NOT 在每次事件后全量重扫重绘。刷新 SHALL 保持用户的折叠/展开状态不丢失。

惰性子树的实时性 SHALL 与 fs-io「watch 增量事件流」的判定一致：**未被按需展开过**的惰性目录，其内部的变更不进事件流——树里那些行是「展开那一刻的快照」，这是有意的取舍（把用户没在看的东西的变更挡在事件流之外，包括 `.tower/**` 这类高频 churn 的工作区）。用户展开过（物化登记）的目录，其下的增删改 SHALL 照常反映到树里。条目**自身**的增删改（行的出现与消失）SHALL 总是实时——包括惰性条目本身（外部删掉 `.local` 之后树里 MUST NOT 留一个死行）。

目录经**树内重命名**（含改回原名）后，该目录 SHALL 仍可展开并列出其全部子条目——这是「刷新保持折叠/展开状态」在改名这一形态上的落点：重命名前处于展开状态的目录 SHALL 保持展开（展开态随目录迁移到新路径，含其子孙前缀），未展开的保持折叠；树内 MUST NOT 残留旧路径的行。**外部进程**发起的改名（树没有对应的提交登记）只保证「可展开且子树齐全」，展开态不迁移——判据只认 app 自己发起的那一次改名，避免把「同一 debounce 窗口里删了 A 又新建 B」误判成改名（M258）。惰性目录的「子树齐全」按 fs-io 的同策略口径：它是惰性条目时，改名后仍是惰性行，子孙在展开时取回。

#### Scenario: 增量刷新保持展开状态

- **WHEN** 用户已展开若干目录，外部在 vault 内新建一个文件
- **THEN** 新文件出现在对应位置，既有目录的展开状态不变

#### Scenario: 树内重命名目录后保持展开且子树齐全

- **WHEN** 用户在树里展开目录 `a`（含 `a/x.md`），再经条目菜单把它改名为 `b`
- **THEN** 树中出现 `b` 行且仍为展开态（`b/x.md` 行在场）；旧路径的行不残留；改回 `a` 亦然

#### Scenario: 外部改名后目录仍可展开

- **WHEN** 外部进程把目录 `a` 改名为 `b`（树内没有对应的提交登记）
- **THEN** 树中出现 `b` 行，`b` 可展开并列出其全部子条目（展开态不迁移：判据只认 app 自己发起的改名）

#### Scenario: 未展开的惰性子树不产生刷新

- **WHEN** 外部程序在一个未被用户展开过的惰性目录里持续写入文件（如 agent 工作区）
- **THEN** 树不因这些变更发生任何更新（事件在 fs-io 的判定处被挡下），该目录行的存在与否仍随磁盘实时变化

#### Scenario: 惰性目录展开后的变更照常反映

- **WHEN** 用户展开过 `.local`（其中已有 `tutorial.md`），随后外部删除该文件
- **THEN** 树里 `tutorial.md` 行消失（物化过的目录，其下的增删改照常进事件流）

### Requirement: 未打开 vault 空态

非首启且无打开的 vault 时，文件树 pane SHALL 显示空态与"打开 vault"入口；触发入口 SHALL 调 `vault_open`。`last_vault` 恢复失败时 SHALL 在空态上展示对应人话提示。真正首次启动（启动快照 `last_vault === null`）MUST NOT 呈现本空态——由启动态的首启模式承接（见 `app-startup` 与 `first-run-onboarding`）；启动态首启模式期间文件树 pane 对辅助技术隐藏且不可交互。

#### Scenario: 空态打开入口

- **WHEN** 应用启动且无可用 `last_vault`，且不是真正首次启动（例如 `last_vault` 已失效）
- **THEN** 文件树 pane 显示空态与打开入口，点击入口弹出目录选择器

#### Scenario: 首启不呈现树空态

- **WHEN** 真正首次启动（启动快照 `last_vault === null`）且当前没有打开的 vault
- **THEN** 启动态首启模式在场，唯一「添加 vault」主操作可用；文件树 pane MUST NOT 显示 D5 / D6 空态，也 MUST NOT 出现在辅助技术树里

### Requirement: 点击打开文件与可编辑性裁决

点击文件树条目 SHALL 在编辑器 pane 打开对应文件。打开分类与编辑器模式裁决 SHALL 同源于扩展名注册表（`src/preview/attachments.ts` 的单一事实源）：文件树与编辑器 MUST NOT 各持一套扩展名集合（`CODE_EXTS` / `CODE_EXTENSIONS` 之类），否则差集扩展会在文件树里显示为代码、进编辑器却落到配置默认模式。Markdown 文件走编辑器 md 模式；其余非二进制文本文件（已知代码扩展、未收录扩展、dotfile、basename 无点的 `LICENSE`/`Makefile`）SHALL 以**可编辑** code 模式打开（纯文本编辑 + 语法高亮，无 live preview 装饰层）——MUST NOT 落到 md 模式或可编辑性随配置默认漂移的形态；**图片文件**（注册表 image 分类，含 `svg`）SHALL 在内容区打开**图片查看面**（能力条款见 `attachment-display` 的「独立查看 vault 图片文件」），MUST NOT 再落到"暂不支持预览"提示；图片以外的二进制 SHALL 显示"暂不支持预览"提示而非空白或报错弹窗。目录点击 SHALL 只切换折叠状态。

#### Scenario: 不支持的二进制给出提示

- **WHEN** 用户点击一个 PDF 或可执行文件
- **THEN** 编辑器区域显示"暂不支持预览"提示

#### Scenario: 图片文件打开图片查看面

- **WHEN** 用户点击一个 `png` / `jpg` / `svg` 等注册表 image 分类的文件
- **THEN** 内容区显示该图片的查看面（图片在可视区内完整可见、不被拉伸），MUST NOT 出现"暂不支持预览"
  提示；该文件 MUST NOT 被当作可编辑文本装载

#### Scenario: 非 md 文本文件可编辑打开

- **WHEN** 用户在配置 `editor.mode = md` 下点击 `.php` / `.txt` / 未知扩展文件 / `LICENSE`（basename 无点）
- **THEN** 编辑器以可编辑 code 模式打开该文件原文：可键入、产生未保存状态，Cmd+S 真实可达（保存链路同 md），不会出现 Cmd+S 无效的保存死态

#### Scenario: md 文件仍可编辑

- **WHEN** 用户点击一个 `.md` 文件
- **THEN** 该文件以 md 模式（可编辑 + live preview）打开，保存链路不受本 change 影响

### Requirement: 条目右键菜单

文件树的每个条目行（文件与目录）SHALL 提供右键菜单（`contextmenu`），菜单 MUST 拦下系统默认
菜单。菜单 SHALL 为应用内自绘浮层（主题 token 与 eink 规则自动继承），SHALL 遵循`keymap-commands` 的「浮层的统一导航合同」（登记名 `tree-menu`）：↑↓ 与 ⌃N / ⌃P 等价地导航、Enter 触发、Esc 或 ⌃G 或点击外部关闭、打开时持有焦点、焦点离开菜单即关闭；关闭后焦点归还文件树。本条不再另写这些键的口径。右键打开菜单
MUST NOT 改变当前打开文件与 tab 状态。

文件行菜单 SHALL 至少含：重命名、复制完整路径、在系统文件管理器中显示、移到废纸篓（尾部，
与余项分隔）。目录行菜单 SHALL 在此基础上追加：新建文件、新建子目录。破坏性项（移到废纸篓）
SHALL 固定为菜单尾部并以分隔线与余项隔开。

#### Scenario: 文件行菜单项集

- **WHEN** 用户右键一个文件条目
- **THEN** 浮层出现且含「重命名 / 复制完整路径 / 在 Finder 中显示 / 移到废纸篓」，不含新建项

#### Scenario: 目录行菜单项集

- **WHEN** 用户右键一个目录条目
- **THEN** 浮层在文件项集基础上多出「新建文件 / 新建子目录」

#### Scenario: 右键不改上下文

- **WHEN** 已有文件 A 打开，用户右键另一文件 B 并关闭菜单（Esc）
- **THEN** 当前打开文件仍是 A，tab 列表与树高亮不变

### Requirement: 条目内联重命名

菜单「重命名」SHALL 把该条目行名就地替换为输入框（树内联编辑，MUST NOT 使用模态对话框）。
Enter 提交、Esc 或失焦取消。末段名 SHALL 校验：非空、不含 `/`、不是 `.`/`..`、不与既有同缀条目同名；非法 SHALL 行内标红并给出原因，MUST NOT 提交。**忽略集判定（fs-io 的 `hidden` 档，含恒定临时文件模式；以及 `lazy` 档 / 用户规则名不被拒绝）MUST 由后端在提交时权威判定**：前端 MUST NOT 维护第二份忽略名单，后端返回 `fs_name_invalid` 时 SHALL 把其后端原因回显在该编辑行内（沿用既有失败通道），并保持编辑态。提交 SHALL 经后端命令完成同目录改名；撞名 MUST NOT 覆盖既有条目。编辑期间该行的打开/折叠/右键交互 SHALL 抑制，其余条目不受影响。

#### Scenario: 正常改名

- **WHEN** 用户对文件 `a.md` 发起重命名，输入 `b.md` 并 Enter
- **THEN** 树中该条目显示为 `b.md`（经 watcher 回响收敛），磁盘上完成改名

#### Scenario: 撞名拒绝

- **WHEN** 目标名与同目录既有条目同名
- **THEN** 改名被拒绝、行内给出原因，既有同名条目内容不变

#### Scenario: 忽略集名拒绝

- **WHEN** 用户输入 `.DS_Store` 作为新名
- **THEN** 后端拒绝（`fs_name_invalid`），树里该编辑行标红并显示后端原因；磁盘与树均不变

#### Scenario: 惰性档名允许

- **WHEN** 用户把某文件改名为 `target`（默认配置下属惰性档）
- **THEN** 改名成功，树里出现一行惰性条目（该名字可见、可打开，只是不进索引）

### Requirement: 复制完整路径

菜单「复制完整路径」SHALL 把该条目的**绝对路径**（vault 根 + 相对路径拼接）写入系统剪贴板，
成功 SHALL 给提示；失败 SHALL 给人话提示并记诊断日志。本操作 MUST NOT 新增后端命令（纯前端
剪贴板通道；若 webview 剪贴板不可用，退路为后端剪贴板命令，行为契约不变）。

#### Scenario: 复制文件绝对路径

- **WHEN** vault 根为 `/vault`，用户对 `sub/a.md` 选择「复制完整路径」
- **THEN** 系统剪贴板内容为 `/vault/sub/a.md`

### Requirement: 在系统文件管理器中显示

菜单「在 Finder 中显示」SHALL 经后端命令调用系统文件管理器定位并选中该条目（macOS =
Finder）。目标不存在或调用失败 SHALL 给人话错误提示。本操作 MUST NOT 产生任何文件系统变更。

#### Scenario: 定位文件

- **WHEN** 用户对条目选择「在 Finder 中显示」
- **THEN** 后端命令成功返回，系统文件管理器被调起定位该条目；vault 内容不变

### Requirement: 目录下新建

目录行菜单「新建文件」「新建子目录」SHALL 以内联编辑形态（与内联重命名同一形态与校验规则）
收集名称，提交后经后端命令创建。创建 SHALL 使用原子语义（撞名即拒绝，MUST NOT 覆盖）。
新建文件 SHALL 为空文件，创建成功 SHALL 自动打开（Markdown 进 md 编辑模式，其余按既有打开
分类）。新建子目录 MUST NOT 强制展开父目录。忽略集判定与内联重命名同口径：由后端权威判定，前端 MUST NOT 维护第二份忽略名单；命中 fs-io 不显示档的名字 SHALL 被拒绝并把原因回显到编辑行，命中惰性档或用户规则的名字 MUST NOT 被拒绝（建出来的条目随该名字 / 目录呈惰性）。

新建**文件**打开成功 SHALL 把焦点交给该文档正文首行（caret 已由装载口径 C3 落在 frontmatter 之后的第一条正文行，见 `docs/specs/editor-caret.md`；本要求只补聚焦这一步；空文件为文档起点）。该口径 SHALL 覆盖同一条内联创建链路的全部入口：目录行菜单、vault 根级菜单与空 vault 的「新建笔记」按钮；MUST NOT 为任一入口另写创建或聚焦通道。从提交到装载完成之间，装载激活与装载收尾经过的**每个**表现层同步点关闭 quick-open /
goto-line 时 SHALL 使用**被动关闭**——浮层照旧关闭，但 MUST NOT 把焦点交还当前前台文档；
该口径 MUST NOT 只覆盖装载收尾而漏掉会话激活阶段。从提交到装载完成之间，若用户已把焦点移到**仍在场的**其它目标（文件树另一行、编辑器、harness composer），焦点 MUST NOT 被拽回新文档；装载期间打开的浮层由文档切换关闭，关闭后焦点按创建意图落到新文档。该聚焦 MUST NOT 扩展到既有文件的打开路径——文件树点击与 wikilink 跟随的焦点口径逐字不变；快速打开 SHALL 仍按 `quick-open` 的既有条款在打开成功后关闭输入面并把焦点交还编辑器。

#### Scenario: 新建并打开 Markdown

- **WHEN** 用户在目录 `sub` 上新建文件输入 `note.md` 并 Enter
- **THEN** 磁盘出现空文件 `sub/note.md`，树经 watcher 回响出现该条目，编辑器打开它（md 模式）

#### Scenario: 新建文件后焦点落在正文首行

- **WHEN** 用户在目录行菜单新建一个文件并提交，装载成功
- **THEN** 新文件成为前台标签，`document.activeElement` 是编辑器正文（`.cm-content`），选区的
  `head` 等于正文首行行首（有 frontmatter 时为 frontmatter 之后的第一条正文行，空文件为文档
  起点），`scrollTop` 为 0；随后直接键入的字符进入该文档，MUST NOT 落在文件树或 `body`

#### Scenario: 仍在场的焦点不被抢

- **WHEN** 新建文件已提交、装载尚未完成，用户已把焦点移进 harness composer（或文件树另一行）
- **THEN** 装载完成后焦点仍留在用户所在位置，编辑器的选区与滚动位置不被改写；新文档仍按打开
  语义落位，MUST NOT 因聚焦放弃而回退打开或关闭标签

#### Scenario: 装载中打开的浮层被动关闭

- **WHEN** 新建文件装载期间（含会话激活阶段），用户打开 quick-open（或 goto-line）并把焦点
  放进它的输入框
- **THEN** 从提交到新文档装载完成之间，MUST NOT 发生任何编辑器获焦（装载激活阶段的同步点
  也不得抢焦）；浮层输入框保持焦点直到浮层被被动关闭，关闭 MUST NOT 把焦点交还当前前台
  文档；随后焦点按创建意图落到新文档正文，选区与 `scrollTop` 与「新建文件后焦点落在正文
  首行」一致

#### Scenario: 快速打开仍交还编辑器（回归）

- **WHEN** 用户打开快速打开、选中一个既有文件并成功打开
- **THEN** 输入面关闭后焦点交还编辑器正文（`quick-open` 的既有条款，逐字不变）；本要求 MUST NOT
  改变这一行为

#### Scenario: 打开既有文件不改焦点（反向判据）

- **WHEN** 用户单击文件树里已存在的文件（或跟随文档内 wikilink）
- **THEN** 该文件按既有打开语义落位，焦点仍在用户点击前所在的位置；本要求 MUST NOT 让这些入口
  聚焦编辑器。快速打开不在本反向判据内——它按上一条回归场景交还编辑器

#### Scenario: 新建撞名拒绝

- **WHEN** 新名称与既有条目同名
- **THEN** 创建被拒绝并给出原因，既有条目逐字节不变

#### Scenario: 新建惰性档名字成功

- **WHEN** 用户在 vault 根新建目录并输入 `dist`（默认配置下属惰性档）
- **THEN** 创建成功，树里出现 `dist` 惰性行；展开后可见其（空）子条目

### Requirement: 拖拽移动条目

文件树的条目行（文件与目录）SHALL 支持拖拽移动（HTML5 DnD）：dragstart 起拖，悬停在
**目录行**上时 dragover SHALL 给出落点高亮（目标行 `is-drop-target`）并允许 drop，drop
把该条目**移入**目标目录。

**vault 根 SHALL 同样是合法落点**：指针落在**树头部**（显示 vault 名的那一行，即列表第一行之
上）或落在**列表尾部之下的空白**时，这次移动的目标 SHALL 是 vault 根（目标目录 = 空串，目标
路径 = 源的末段名本身）。这两处没有**行**可以高亮，落点反馈 SHALL 统一落在 vault 名行上
（同一个 `is-drop-target` 语义；两处的判定是一条判据——「指针不在任何一行行带上」，MUST NOT
拆成两条各自维护）。列表尾部之下那片空白 MUST 属于树的容器命中面（实现上 `.filetree` 撑满
pane 高度）：落在 pane 而非容器上的拖拽事件收不到落点判定。

高亮是**行**上的反馈，因此列表被滚动到 vault 名行离开视口时（长列表滚到底部再往尾部空白上
放），那一档用户看不到高亮——已知边界，落点判定与光标语义不受影响（拖拽自身的光标反馈仍在）。
长列表里「移出到根」的主路径是拖到 vault 名行（它在列表顶部，滚动到顶即可见），尾部空白那档
主要服务短列表。

本能力只有「移入目录（含 vault 根）」这一种落点：MUST NOT 支持排序，MUST NOT
支持落到文件行——文件行上的 dragover MUST NOT 允许 drop（浏览器「禁放」语义）。
已经在根下的条目拖回根 SHALL 被拒绝（目标路径 == 源路径，rename 语义下那是静默 no-op，
MUST NOT 被当成一次成功）——根落点与目录行落点 SHALL 共用同一份落点判定（`canMoveEntry`），
MUST NOT 在根落点上另写一套守卫。

本能力的运行时前提是 `src-tauri/tauri.conf.json` 窗口配置里的
`app.windows[0].dragDropEnabled: false`（M537 裁决，窗口级配置、逐窗生效；该文件是严格
JSON、无注释，本条是本前提的 canonical 解释居所）：Tauri v2 默认开启的 OS 级文件
拖放处理器在 macOS 上会吞掉一切拖过窗口的 drag——wry 的 `WryWebView` 覆写
`NSDraggingDestination` 四方法，其 handler 恒真时返回 `NSDragOperation::Copy` 且不调 super，
页内 HTML5 DnD 的 dragover/drop/dragenter/dragleave 因此整轮不派发，而 dragstart 不受影响
（拖影照常、macOS 光标旁显示绿色加号、落点行无任何状态、松手不落盘，M530 真机零成功记录即此
成因）。重开该开关（如为「Finder 拖文件入 vault」导入）MUST 先解决同一 wry 上游缺陷，否则本
requirement 在真机上整体失效且零报错。合成边界（M537 实证）：纯
  Playwright/CDP 鼠标在 Chromium 里发起不了 HTML5 拖（mousedown/move/up 到 DOM 而 dragstart
  不触发）——chromium 侧测试不得依赖 HTML5 拖；本套件的真鼠标通道（swift + CGEvent）在
  WKWebView 里可完整驱动（场景 159 修复后全 PASS 实证）。

落点判定 SHALL 是纯函数（`canMoveEntry`，与目标路径拼接 `moveTargetPath` 同一处公式），
并拒绝两类移动：目标路径 == 源路径（拖回原位；rename 语义下这是静默 no-op，MUST NOT
被当成一次成功）与目标路径落在源的子树内（目录拖入自身/后代）。后端 `fs_move_entry`
对这两类形态 SHALL 以专属错误码 `fs_move_into_self` 显式拒绝（显式前置判定，不靠内核
rename 的 EINVAL），拒绝时源 MUST 原样留在磁盘上。

移动 SHALL 经后端命令 `fs_move_entry` 完成（webview MUST NOT 直接触文件系统，ADR 0002
§3）：目标撞名 MUST NOT 覆盖既有条目（reject `fs_already_exists`），目标父目录 MUST 已存在
（不隐式建目录），跨卷如实报错、MUST NOT 静默 copy+delete。失败 SHALL 给人话提示（toast，
与右键菜单动作同一错误呈现通道），树与磁盘都不变。

移动成功后的树刷新 SHALL 与改名同一纪律（唯一收敛通道）：MUST NOT 自绘补丁，树的增删改
一律等 watcher 回响（deleted:from + created:to，后端补出子孙条目把子树建全）；树自己发起
的那次移动 SHALL 在回响批次里把目录的展开态（含子孙前缀）迁移到新路径——改名是移动的
同目录特例，两者共用同一登记与迁移机制。app 内移动命中打开中的文档时，打开 session 的
路径联动 SHALL 走与改名相同的 remap 口径（编辑器 session remap + 保存链路换键），watcher
回响对 dirty 会话的「外部修改」误报 SHALL 被改名回响抑制机制吞掉。

#### Scenario: 拖文件入目录

- **WHEN** 用户把文件 `a.md` 行拖到目录 `sub` 行上松手
- **THEN** 磁盘上 `a.md` 移到 `sub/a.md`（内容逐字节不变），树经 watcher 回响出现 `sub/a.md` 行、旧行消失；拖拽期间 `sub` 行有落点高亮，松手即清

#### Scenario: 拖目录入目录保持展开

- **WHEN** 用户把处于展开状态的目录 `inbox`（含 `inbox/deep/b.txt`，`deep` 也展开）拖入 `notes`
- **THEN** 回响后 `notes/inbox` 行在场且仍展开、整棵子树齐全，`notes/inbox/deep` 的展开态随迁；旧路径的行一条不留

#### Scenario: 撞名拒绝

- **WHEN** 目标目录已有同名条目，用户把同名文件拖入该目录
- **THEN** 移动被拒绝并给人话提示（目标已存在），源文件与既有同名条目都逐字节不变

#### Scenario: 拖到 vault 名行落根

- **WHEN** 用户把子目录里的文件 `inbox/a.md` 拖到树头部（显示 vault 名的那一行）松手
- **THEN** 磁盘上 `inbox/a.md` 移到 vault 根下的 `a.md`（内容逐字节不变），树经 watcher 回响出现根级 `a.md` 行、旧行消失；拖拽期间高亮落在 vault 名行上，松手即清

#### Scenario: 拖到列表尾部空白落根

- **WHEN** 用户把子目录里的条目拖到列表最后一行之下的空白区域松手
- **THEN** 该条目移到 vault 根（同上的落盘与收敛口径），高亮同样反馈在 vault 名行上

#### Scenario: 已在根下的条目拖回根是禁放

- **WHEN** 用户把已经在 vault 根下的条目（根级文件 / 根级目录）拖向树头部或列表尾部空白
- **THEN** dragover 不给落点（无高亮、禁放光标），drop 不触发移动，也不出现任何提示（客户端在落点判定就拒了，MUST NOT 走到后端报错）

#### Scenario: 拒绝拖入自身与子树

- **WHEN** 用户把目录 `inbox` 拖向它自己那一行或它的后代目录行
- **THEN** dragover 不给落点（无高亮、禁放光标），drop 不触发移动；后端命令层对同一形态的调用也显式拒绝（`fs_move_into_self`），`inbox` 原样不动

#### Scenario: 文件行不是落点

- **WHEN** 拖拽悬停在文件行上
- **THEN** 该行不获得落点高亮，drop 不允许（禁放语义），不发生任何移动

### Requirement: 在树中定位路径

系统 SHALL 提供「把一个 vault 相对路径在树里显现出来」这条能力（`FileTree` 的 `revealPath`）。
消费者有两个：标签右键菜单的定位项（`multi-tabs`「标签的关闭操作」），与前台文档变化时的自动跟随
（`multi-tabs`「文件树联动与空态」）。两者 SHALL 共用同一份定位实现（可达性确认、惰性祖先取数、展开、
滚动、标记），MUST NOT 为自动跟随另写一套。能力的落点在树这一层：调用方只给路径，展开、滚动与标记都由树
自己完成。

定位 SHALL 分两段，顺序固定：**先确认路径可达，再动界面**。路径不可达时 SHALL 是空动作（不展开
任何祖先、不改当前行、不滚动）——半截现场（展开了一半的祖先列表）比什么都不做更糟，它会让用户
「我在树里的哪儿」的判断失去依据。

**确认段**：沿路径逐段确认每一段都在模型里、且是目录。祖先里命中 vault 忽略规则的**惰性目录**
（fs-io「按需枚举目录」）SHALL 在这一段里先经 `fs_scan_dir` 取回一层才能回答「这一层有没有下一
段」——**会话恢复出来的深标签可能落在本会话从没展开过的惰性目录下**，那时目标还不在模型里，而这条
需求正是为那种标签服务的。取数 MUST NOT 等同于展开：未展开目录的取数只进模型、不进 DOM（取数
不渲染子行，见「watch 驱动的增量刷新」的惰性口径），因此确认段对用户不可见。取数失败即判定不可达。

**落地段**（仅在确认通过时）：三件事 SHALL 都发生：

- **展开祖先**：沿路径把它**全部**祖先目录逐级展开（由外到内），可见结果与用户逐级点击展开一致；
  MUST NOT 因为取数在途而停在折叠态，MUST NOT 把尚未取回子孙的惰性目录渲染成空目录；
- **滚进视口**：目标**行**已**完整**落在左栏可视区内时 MUST NOT 被移动（定位 MUST NOT 打断用户当前的滚动
  位置）；否则（整行或部分在可视区外）SHALL 滚到左栏**垂直居中**（Alex 2027-01-01 裁决原话：「看不见就滚到
  正中间吧」）。滚动到头、居中不可达时落在可达的一端。落点口径 SHALL 只有一份实现，菜单定位、自动跟随与
  「目录定位不动当前行」的目录定位共用；
- **标成当前行**：目标行 SHALL 带上与 `setCurrentPath` 同一份的当前行标记（`is-current` 类 +
  `aria-current` 属性）。标记的语义与「高亮跟随当前标签」的关系见 `multi-tabs`「文件树联动与空态」。

定位 SHALL 只做表现层动作：MUST NOT 打开文件、MUST NOT 切换 / 关闭标签、MUST NOT 改变前台文档。

**路径不可达时**（标签指向的文件已被外部删除、当前 vault 变过、或惰性祖先取数失败）SHALL 是空
动作：不展开任何祖先、不改当前行、不滚动（口径见上面的两段式说明；取数失败的惰性祖先按 fs-io
「按需枚举目录」的既有口径处理——树不把它标记成已取回）。

#### Scenario: 展开祖先并把目标行滚进视口

- **WHEN** 树里 `a/b/c.md` 的祖先 `a`、`b` 都处于折叠态，且该行不在左栏可视区内；收到对 `a/b/c.md` 的定位请求
- **THEN** `a` 与 `b` 逐级展开（`a/b/c.md` 行在场），该行滚到左栏垂直居中并带上当前行标记

#### Scenario: 惰性目录的祖先被按需取回

- **WHEN** `a` 命中用户忽略规则（惰性目录，其子孙不在装载枚举结果里），收到对 `a/x.md` 的定位请求
- **THEN** 树经 `fs_scan_dir` 取回 `a` 的一层，`x.md` 行随之出现并成为当前行（MUST NOT 渲染成空目录）

#### Scenario: 会话恢复出来的深标签也能定位（祖先从未展开过）

- **WHEN** 本会话从没展开过 `a`（惰性目录），而标签栏里有一个指向 `a/b/c.md` 的标签（会话恢复而来）；收到对它的定位请求
- **THEN** 树逐层按需取回（`a` 的一层给出 `b`、`b` 的一层给出 `c.md`），`c.md` 行出现、滚进视口并成为当前行

#### Scenario: 已在可视区内的行不被移动

- **WHEN** 目标行本来就在左栏可视区内，收到对它的定位请求
- **THEN** 该行成为当前行，左栏的滚动位置不变（只有完整可见的行才不动；部分露出的行按不可见处理、滚到居中）

#### Scenario: 路径不在模型里时是空动作

- **WHEN** 树模型里没有 `d/gone.md`（该文件已被外部删除），收到对它的定位请求
- **THEN** 展开态、当前行与滚动位置都不变（MUST NOT 把 `d` 展开成「空目录」式的半截现场，MUST NOT 改当前行）

#### Scenario: 自动跟随与菜单定位走同一份定位

- **WHEN** 前台文档变为 `a/b/c.md`（祖先折叠）
- **THEN** 结果与对它执行菜单定位一致：`a`、`b` 展开、该行滚进可视区并成为当前行；惰性祖先按需取回

#### Scenario: 首屏外的目标行滚到左栏中间

- **WHEN** 目标行在左栏可视区之外，且左栏上下都有足够行可滚；收到对它的定位请求
- **THEN** 该行中心落在左栏可视区中线附近（偏差不超过一行高），而不是贴在左栏最底部

### Requirement: 目录定位不动当前行

系统 SHALL 提供「把一个 vault 相对路径当作**目录**在树里定位」这条能力，与既有
`FileTree` 的「在树中定位路径」（`revealPath`）并列。两者的可达性确认与展开实现 SHALL 复用同一份
（沿路径逐段确认祖先都是目录、惰性祖先经按需取数取回一层；取数失败即不可达），MUST NOT 为目录定位
另写一套展开或取数逻辑。

定位 SHALL 分两段、顺序固定：**先确认可达，再动界面**。路径不可达时（目标不是树模型里的目录、惰性
祖先取数失败、定位前刚被删除）SHALL 是空动作——不展开任何祖先、不滚动、不高亮、不弹错误提示，
MUST NOT 留下半截展开现场。

落地段 SHALL 发生三件事：① 沿路径把**祖先**目录由外到内逐级展开；② 目标行的滚动落点
SHALL 与「在树中定位路径」的「滚进视口」同一口径、同一份实现（完整可见不动，否则滚到左栏垂直居中）；
③ 目标行 SHALL 获得一次**短暂高亮**（约 1.2 秒后自行退场；同一时刻至多一行带这个行态；再次定位同一
行时计时从零开始，定位另一行时旧行的高亮立即退场）。目标目录**自身**的展开 / 折叠状态 MUST NOT 被
改变（定位从不折叠，也不顺带展开目标）。

定位 MUST NOT 改变文件树的**当前行标记**（`is-current` 类与 `aria-current` 属性保持原值）——该标记的
语义是「当前打开的文档」（见 `multi-tabs`「文件树联动与空态」），目录不是文档。定位同样 MUST NOT
打开文件、MUST NOT 切换 / 新建 / 关闭标签、MUST NOT 改变前台文档、MUST NOT 改变焦点。

树正在内联编辑（重命名 / 新建）时，定位 SHALL 仍然完成展开与滚动，但 MUST NOT 在被编辑的行上加
高亮。连续发起多次定位时（含惰性祖先取数造成的异步等待），SHALL 只有**最后一次**请求落地——较早的
请求在等待结束后 MUST NOT 再展开、滚动或高亮。

该能力的可点性判据（上层用它决定某个路径是否可点）SHALL 与定位使用**同一份树模型**：模型里存在该
目录条目即可点，MUST NOT 另维护一份目录索引或第二份忽略名单。被 fs-io **不显示档**挡住的目录不在
模型里，因此天然不可点；命中**惰性档**或用户规则的目录在模型里有行，因此可点（判据只问「模型里有没有
这一行」，不问「能不能展开」）。

#### Scenario: 展开祖先并把目录行滚进视口

- **WHEN** 树里 `a/b` 是目录，其祖先 `a` 处于折叠态且该行不在左栏可视区内；收到对 `a/b` 的目录定位请求
- **THEN** `a` 被展开、`a/b` 行出现在可视区并滚进视口、该行短暂高亮；`a/b` 自身的展开状态不变

#### Scenario: 不改变当前行标记

- **WHEN** 当前打开的文档是 `notes.md`（`notes.md` 行带当前行标记），收到对目录 `a/b` 的定位请求
- **THEN** `notes.md` 行仍带当前行标记、`a/b` 行不带；前台文档与标签不变

#### Scenario: 路径不可达时是空动作

- **WHEN** 树模型里没有 `d/gone`（目录已被外部删除），或惰性祖先取数失败；收到对它的目录定位请求
- **THEN** 展开态、当前行、滚动位置与高亮都不变；不弹任何错误提示

#### Scenario: 连点两次只认最后一次

- **WHEN** 用户连续发起两次目录定位，第一次需要等待惰性祖先取数（较慢），第二次指向一个已可达的目录
- **THEN** 只有第二次落地（展开 / 滚动 / 高亮）；第一次在取数返回后不产生任何界面动作

#### Scenario: 内联编辑期间不闪编辑行

- **WHEN** 树里某行正在内联编辑，收到对同一目录的定位请求
- **THEN** 祖先展开与滚动照常发生，但被编辑的行不加短暂高亮（输入框不闪底色）

### Requirement: vault 根的新建入口

指针落在文件树的**非条目行区域**时，右键 SHALL 弹应用内自绘的**根级菜单**（同一套菜单皮肤与键盘导航，同一个登记名 `tree-menu`，键位与焦点口径见`keymap-commands` 的「浮层的统一导航合同」），并 SHALL 拦下 webview
的默认页面菜单。该区域的判据 SHALL 与拖拽落点「vault 根」的既有判据**同源**——「指针不在任何条目
行的行带内」，实现上 MUST NOT 为右键另写一套几何命中；范围 SHALL 覆盖树头部（vault 名那一行）与
列表尾部之下的空白两处。

**长列表的尾部空白**（Alex 2027-01-01 裁决原话：「一起做，底部留3行空白」）：列表长到需要滚动时，列表
尾部之下 SHALL 固定留约 **3 行行高**的空白，滚到底后末行下缘到左栏滚动容器底 SHALL 不少于 3 个行高；
空白高度 SHALL 由树行行高 token 推算，MUST NOT 写死像素。这段空白属于上段的「列表尾部之下」，右键弹根级
菜单、拖入落到 vault 根，沿用同一套判据，MUST NOT 另写几何命中。列表加上这段空白仍短于 pane 时 MUST NOT
出现滚动；行本身比 pane 短、但差距不到 3 个行高时，因这段空白出现滚动是预期结果。

根级菜单的项集 SHALL 只含「新建文件」与「新建子目录」两条（无破坏性项、无分隔线），MUST NOT 含
重命名 / 复制路径 / 在系统文件管理器中显示 / 移到废纸篓（这些以条目为对象，根不是条目）；也
MUST NOT 提供「重新载入 / 刷新」类动作——文件树由 watch 增量维护，产品侧没有需要手工刷新的状态，
webview 默认菜单里的 Reload 属页面刷新，不构成本能力的项。

选中的新建动作 SHALL 走与目录行「新建文件 / 新建子目录」**同一条**链路：以内联编辑形态收集名称、
后端命令权威创建（撞名拒绝、MUST NOT 覆盖）、忽略集判定由后端作出；新建文件成功 SHALL 自动打开
（Markdown 进 md 模式，其余按既有打开分类），新建子目录 MUST NOT 强制展开任何目录。新建文件的
编辑焦点口径见「目录下新建」（根级入口与目录行共用同一条链路，MUST NOT 在此另写一份）。根级菜单的
动作 MUST NOT 新增第二套创建路径或第二份忽略名单。

打开与关闭根级菜单 MUST NOT 改变当前打开文件、标签状态与树里的当前行标记；关闭后焦点 SHALL 归还
树头部的 vault 名入口（根没有行元素，取最近的等价锚点）。未装载 vault 时树容器不在场，因此
MUST NOT 出现根级菜单（空态右键不产本能力的任何动作）。

#### Scenario: 树头部右键出现根级菜单

- **WHEN** 已装载 vault，用户在树头部（显示 vault 名的那一行）按下右键
- **THEN** 出现自绘菜单，项集为「新建文件 / 新建子目录」两条；不出现重命名 / 复制路径 / 移到废纸篓 /
  Reload；webview 默认菜单被拦下

#### Scenario: 列表尾部空白右键同口径

- **WHEN** 列表比 pane 短、用户在下方的空白区域按下右键
- **THEN** 与树头部右键完全同形：同一菜单、同一项集、同一落点（vault 根）

#### Scenario: 在 vault 根新建文件并自动打开

- **WHEN** 在根级菜单选「新建文件」，输入 `note.md` 并回车
- **THEN** 磁盘出现根下空文件 `note.md`，树经 watcher 回响出现该行，编辑器以 md 模式打开它，
  焦点落在该文档正文首行（口径见「目录下新建」）；树里的当前行标记与标签状态在菜单打开期间
  不被改变

#### Scenario: 在 vault 根新建目录不展开

- **WHEN** 在根级菜单选「新建子目录」，输入 `notes` 并回车
- **THEN** 根下出现 `notes` 目录行（未展开），当前打开文件与标签不变

#### Scenario: 条目行右键行为不变

- **WHEN** 用户右键一个条目行
- **THEN** 仍为既有的条目菜单（文件行 / 目录行各自的项集），不出现根级菜单；根级入口的存在不改变
  行菜单的任何项与顺序

#### Scenario: 撞名拒绝走同一链路

- **WHEN** 在根级菜单新建一个与根下既有条目同名的文件
- **THEN** 创建被拒绝并把原因回显到内联编辑行（与目录行新建的撞名拒绝逐条相同），既有条目逐字节不变

#### Scenario: 长列表滚到底后尾部空白右键出现根级菜单

- **WHEN** 文件树列表长于左栏、用户滚到底，在末行之下的空白处按下右键
- **THEN** 末行下缘到左栏底不少于 3 个行高；出现根级菜单（「新建文件 / 新建子目录」），与树头部右键同形

### Requirement: 新建文件的默认名预填

内联新建文件（目录行菜单 / vault 根级菜单 / 空 vault 的新建入口，同属「目录下新建」条的同一条
链路）的输入框 SHALL **始终**预填当前界面语言的人类可读默认名：zh 为 `未命名笔记`，en 为
`Untitled note`。本行为 SHALL 是产品默认行为，MUST NOT 由配置键、设置项或环境开关控制；
`config.json` MUST NOT 为本行为新增键，设置面板 MUST NOT 新增对应行。

默认名 SHALL 只含主文件名、不含 `.md`；提交时仍按既有默认扩展名规则补 `.md`
（`withDefaultFileExtension` 那一处）。预填之后输入框 SHALL 全选该默认名：用户直接键入即整段
替换，不需要先删。`Enter` SHALL 接受当前名称并按既有创建链路落盘、自动打开，随后焦点按
「新建文件后焦点落在正文首行」条交给新文档正文；`Escape` SHALL 按既有内联编辑取消语义撤销
本次新建（不落盘）；`Tab` MUST NOT 被本特性接管，沿用浏览器既有的焦点移动与随之而来的失焦
取消。

预填名与同级既有条目撞名时，SHALL 自动递增为 `未命名笔记 2` / `Untitled note 2`、`3`… 直到
不撞名；判据 SHALL 对**最终落盘名**（补 `.md` 之后）作出，与输入时的撞名预检同源。该自动
递增 SHALL NOT 扩展到用户自己输入的名称：自定义名称仍走既有撞名校验，撞名时留在编辑态并
回显原因，MUST NOT 静默改名。

本特性 SHALL 只作用于 `create-file` 的内联编辑；内联重命名、新建子目录、wikilink 一键创建等
其它创建 / 命名链路 MUST NOT 受影响（无路径的空工作区占位会话不是创建 / 命名链路，不在此列）。

默认名的语言 SHALL 取自界面语言的既有唯一真源（`<html lang>` / `t()`），切换语言后下一次
新建 SHALL 使用新语言的默认名；MUST NOT 为该文案另立语言判定。

#### Scenario: 新建文件即预填并全选

- **WHEN** 界面语言为 zh，用户在目录行菜单选「新建文件」
- **THEN** 输入框值为 `未命名笔记` 且整段处于选中态（不含 `.md`）；用户直接键入 `想法` 时
  输入框变为 `想法`（不是 `未命名笔记想法`），按 `Enter` 后磁盘出现 `想法.md`

#### Scenario: 接受默认名并聚焦正文

- **WHEN** 用户对预填的 `未命名笔记` 直接按 `Enter`
- **THEN** 磁盘出现空文件 `<父目录>/未命名笔记.md`，新文档自动打开；焦点按既有创建链落到
  编辑器正文（`document.activeElement` 是 `.cm-content`），随后键入的字符进入该文档

#### Scenario: Escape 取消预填的新建

- **WHEN** 输入框已预填默认名，用户按 `Escape`
- **THEN** 内联编辑退出，临时行撤掉；磁盘逐字节不变，不产生任何新文件或目录

#### Scenario: 默认名撞名时自动编号

- **WHEN** 同级已有 `未命名笔记.md` 与 `未命名笔记 2.md`，用户再次新建文件
- **THEN** 输入框预填 `未命名笔记 3` 并全选；接受后磁盘出现 `未命名笔记 3.md`，既有两条
  逐字节不变

#### Scenario: 用户自定义撞名不被静默改名

- **WHEN** 同级已有 `想法.md`，用户把预填名改成 `想法` 并按 `Enter`
- **THEN** 创建被拒绝，编辑态保留、行内回显撞名原因；既有 `想法.md` 逐字节不变；MUST NOT
  自动改成 `想法 2`

#### Scenario: 新建子目录与重命名不受影响

- **WHEN** 用户新建子目录或对既有条目发起重命名
- **THEN** 两处输入框都不预填默认名：子目录为空 + 既有占位，重命名预填既有条目名（其既有
  口径；本特性 MUST NOT 给重命名新增全选）；本条特性 MUST NOT 改变它们

#### Scenario: 默认名跟随界面语言

- **WHEN** 界面语言为 en（`<html lang>` 为 `en`），用户新建文件
- **THEN** 输入框预填 `Untitled note` 并全选；切回 zh 后下一次新建预填 `未命名笔记`

#### Scenario: 不存在关闭路径

- **WHEN** 检查 `config.json` 与设置面板
- **THEN** `config.json` 没有新建文件默认名的配置键（或任何等价开关），设置面板自动化节
  仍只有四个 `harness` 开关；本行为没有 off 路径，MUST NOT 提供「关闭预填」的第二条代码路径

### Requirement: 内联编辑输入框的全选（⌘A）

文件树的内联编辑（重命名 / 新建文件 / 新建子目录）输入框是一种**输入面**：框内已有原条目名
（重命名）或预填默认名（新建文件）时，`⌘A` SHALL 选中其中的**全部输入内容**（输入框只含主文件名，
不含 `.md` 扩展名），MUST NOT 选中编辑器正文、文件树其它行或候选列表。

接管 SHALL 由**统一键位层**按输入面完成（`selectAllAt` 落到该输入框并调用其自身的全选、
`preventDefault`），合同见 `docs/specs/text-input-faces.md`；`src/tree.ts` 的 `wireEdit` MUST NOT
另写一份本地 `case "Cmd-A"` / `input.select()`。Enter 提交、Esc 取消、失焦取消与末段名校验的
**非组合期**口径不变；它们的组合期与 IME 确认拍准入由下一条要求定义，`wireEdit` MUST NOT 各自
另写一份 `isComposing` 判断。输入法组合期（`isComposing` 或 `keyCode === 229`）的 `⌘A` MUST NOT
被接管、MUST NOT 建立全选。

#### Scenario: 重命名时 ⌘A 全选原名

- **WHEN** 用户对 `plan.md` 发起重命名，把光标移到输入框末尾后按 `⌘A`，再键入 `renamed.md` 并 Enter
- **THEN** 输入框内容在键入后是 `renamed.md`（MUST NOT 变成 `plan.mdrenamed.md` 一类的追加形态）；
  提交经既有改名链路完成，编辑器正文与选区不变

#### Scenario: 新建文件时 ⌘A 重新全选预填默认名

- **WHEN** 目录菜单「新建文件…」打开内联编辑框（默认名已预选），用户把选区收成光标后按 `⌘A`
- **THEN** 预填默认名被整体选中（`selectionStart = 0`、`selectionEnd = value.length`）；
  随后键入即替换整段，Esc 取消不产生创建调用

#### Scenario: 组合期 ⌘A 不被接管

- **WHEN** 内联编辑框里的输入法组合进行中（`isComposing` 为真或 `keyCode === 229`）按下 `⌘A`
- **THEN** 该键不被消费、输入框不建立全选、编辑态保持；组合结束后的下一拍才回到本要求

### Requirement: 内联编辑的 Enter / Escape IME 准入

文件树内联编辑框的就地键 SHALL 经 `src/ime-keys.ts` 的共享 IME 准入（合同
`docs/specs/text-input-faces.md` 的 T4），MUST NOT 在 `wireEdit` 里另写一份组合期判断或确认窗。
以下三类 keydown 都 MUST NOT 提交、MUST NOT 取消、MUST NOT 退出编辑态，也 MUST NOT 由本层
`preventDefault`（交还输入法 / 平台）：

- 组合期（`isComposing` 为真或 `keyCode === 229`）的 `Enter` / `Escape`；
- `compositionend` 之后由 WebKit end-first 序送达的无修饰 `Enter`（确认窗内，`isComposing`
  已复位且 `keyCode` 可能为 13）；
- 组合期内的任何其它就地键。

非组合期、确认窗外的无修饰 `Enter` SHALL 照常提交，`Escape` SHALL 照常取消，两者 SHALL
`preventDefault`；提交失败（校验 / 撞名 / 后端拒绝）时编辑态与输入串 SHALL 保留。`⇧Enter` /
`⌘Enter` / `⌃Enter` 不是 IME 确认键，MUST NOT 被确认窗吞掉；它们在输入框里的行为不变。

#### Scenario: 组合期 Enter 不提交重命名

- **WHEN** 重命名框处于输入法组合期（`isComposing=true` 且 `keyCode=229`），用户按 Enter 确认候选
- **THEN** 不发出 `fs_rename_entry`，编辑框仍在、焦点仍在其内、输入串逐字保留；
  该 keydown 的 `defaultPrevented` 为 `false`

#### Scenario: WebKit 组合期确认（isComposing 已复位、keyCode 229）不提交

- **WHEN** 组合期内到达的确认 Enter 报 `isComposing=false`、`keyCode=229`
- **THEN** 不发出 `fs_rename_entry`，编辑框仍在、输入串逐字保留；`defaultPrevented` 为 `false`

#### Scenario: compositionend 后的确认拍不提交

- **WHEN** 输入法先派 `compositionend`，随后在确认窗内送达无修饰 Enter（`isComposing=false`、
  `keyCode=13`）
- **THEN** 不发出 `fs_rename_entry`，编辑框仍在、输入串逐字保留；`defaultPrevented` 为 `false`；
  确认窗过后下一次普通 Enter 才提交

#### Scenario: 普通 Enter 正向对照

- **WHEN** 没有组合、也不在确认窗内，用户在重命名框按 Enter
- **THEN** 提交经既有改名链路完成（`fs_rename_entry` 恰一次），编辑态退出；该 keydown 的
  `defaultPrevented` 为 `true`

#### Scenario: 普通 Escape 仍取消

- **WHEN** 没有组合、也不在确认窗内，用户在内联编辑框按 Escape
- **THEN** 编辑退出、临时行撤掉，磁盘逐字节不变；该 keydown 的 `defaultPrevented` 为 `true`

#### Scenario: 组合期 Escape 不取消

- **WHEN** 输入法组合进行中，用户按 Escape 取消候选
- **THEN** 编辑态保持、输入串保留；本层不 `preventDefault`
