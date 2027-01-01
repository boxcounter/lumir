# 验收场景覆盖表（自动生成，勿手改）

<!-- 生成：node scripts/acceptance/coverage.mjs　　校验：同一命令加 --check
     （挂在 scripts/docs-check.sh 与 node scripts/acceptance/run.mjs --check 上）
     唯一真源 = scripts/acceptance/scenarios/*.md 的 front-matter（id / item / title / tier）。 -->

- 场景：446
- 验收项（不同 item 编号）：374
- 分档：core 39 / full 385 / bundle 10 / evidence 12（full 批 = 全部 446 个，含其余各档）

`item` 是验收项号，也是 `node scripts/acceptance/run.mjs <item>` 的筛选键。一个验收项拆成多个场景
文件是既有设计（如 item 7 = `07` / `07c` 两条恢复路径，`07b` 于 M750 下沉退役），故表里一项一行、行内列出全部场景；
同一 item 出现在两行才会判红。`tier` 是场景所属批次（闭集合 core / full / bundle / evidence），
`node scripts/acceptance/run.mjs --batch <档>` 按它筛；`full` 是语义上的**全量**（含其余各档），
故 `--batch full` 与不带 `--batch` 跑的是同一批场景。本表是**场景清单**，不是验收结论——每个场景的真实 PASS
证据在 `.local/acceptance/<批次>/`（git 外），未收口的行为限制与待 dogfood 项在 `docs/backlog.md`
「待真机验收」节。

| item | 场景 | 标题 | tier |
| ---: | --- | --- | --- |
| 1 | `01-mermaid-click` | Mermaid 图表点击进源码编辑 | full |
| 2 | `02-math-click` | 公式渲染态与进编辑路径（⌃B 次数仍待判定） | full |
| 3 | `03-table-ctrl-np` | Ctrl+N/P 表格行为（M118 裁决） | full |
| 6 | `06-callout-and-width`<br>`06c-callout-node-reveal-dec14` | Callout 光标行源码显露 / cell 内 $$y$$ / 表格宽度证据<br>callout 内容行按节点显露（M119 真机探针）——键盘到达 `**` 旁并键入，同行斜体保持渲染，`>` 恒不显露 | full<br>full |
| 7 | `07-recovery-paths`<br>`07c-external-reload` | M124 三条恢复路径（冲突双动作 / 另存为 / 外部修改重载）<br>M124 恢复路径之三——外部修改且缓冲干净时自动重载 | core<br>full |
| 8 | `08c-crash-recovery`<br>`08d-crash-discard`<br>`08e-crash-pending-old-keeps-new` | 崩溃恢复——启动提示双动作与「恢复内容」<br>崩溃恢复——「丢弃备份」动作<br>崩溃恢复——待处理的旧备份与后来的新编辑并存，丢弃旧备份不删新备份 | core<br>full<br>full |
| 8.1 | `180-subagent-delegate-discovery` | 子代理 8.1 委派执行链（fixture 驱动，不证明模型主动选择） | core |
| 8.2 | `181-subagent-default-tools`<br>`182-subagent-explicit-write-tool` | 子代理 8.2 默认只读三件（未声明 tools）<br>子代理 8.2 显式写工具（声明 vault_patch） | full<br>full |
| 8.3 | `183-subagent-approval-approve`<br>`184-subagent-approval-reject` | 子代理 8.3 批准透传（采纳 ⇒ 文件删除）<br>子代理 8.3 批准透传（拒绝 ⇒ denied_calls=1、文件未删、子运行继续） | full<br>full |
| 8.4 | `185-subagent-definition-validation` | 子代理 8.4 定义校验与优先级（坏定义告警、vault 覆盖用户级、同层字典序） | full |
| 8.5 | `186-subagent-hot-reload` | 子代理 8.5 热加载：回合间改定义的模型与工具，下一回合生效 | full |
| 8.6 | `187-subagent-catalog-large` | 子代理 8.6 描述超阈值：catalog_large + warning，清单不截断 | full |
| 8.7 | `188-subagent-gates-and-quota` | 子代理 8.7 三重闸触顶 + 配额（partial + stopped_by + 无追加调用） | full |
| 8.8 | `189-subagent-resume`<br>`190-subagent-run-busy` | 子代理 8.8 resume 续跑：同 run、segment=2、审计追加、用量继续归桶<br>子代理 8.8 运行中的后台 run resume ⇒ run_busy | full<br>full |
| 8.9 | `191-subagent-resume-boundary` | 子代理 8.9 resume 边界：agent 不匹配、重启后不可续跑 | full |
| 8.10 | `192-subagent-usage-buckets` | 子代理 8.10 用量按模型分桶 + 恢复后相等 | full |
| 8.11 | `193-subagent-model-resolution` | 子代理 8.11 模型解析：调用覆盖生效 | full |
| 8.12 | `194-subagent-disabled`<br>`195-subagent-subrun-limit`<br>`196-subagent-concurrency-limit` | 子代理 8.12 关停：task 不注册、任务区不出现、定义保留<br>子代理 8.12 次数闸：max_subruns_per_turn=1 时第二个委派被拒<br>子代理 8.12 并发闸：max_concurrent=1 时第二个后台委派被拒 | full<br>full<br>full |
| 8.13 | `197-subagent-api-partial` | 子代理 8.13 API 中断 partial：已有文本 + stopped_by=error | full |
| 8.16 | `198-subagent-parallel` | 子代理 8.16 同回合并行 + 按序回填（慢段先启动、快段先完成） | full |
| 8.17 | `199-subagent-background-wake` | 子代理 8.17 后台运行 + 完成通知 + 自动唤醒 | full |
| 8.18 | `200-subagent-explore` | 子代理 8.18 内建 explore 与其被同名定义覆盖 | full |
| 8.19 | `201-subagent-panel-and-stop` | 子代理 8.19 任务面板可见（WKWebView AX）+ 停止单个 run | full |
| 8.20 | `202-subagent-busy-merge` | 子代理 8.20 忙时合并：两个后台结果只起一个自动回合 | full |
| 8.21 | `203-subagent-chain-limit`<br>`204-subagent-stopped` | 子代理 8.21 链上限（5）：第 6 条结果不起回合、通知上屏、提示行 +「继续」<br>子代理 8.21 停止自动回合 ⇒ blocked_stopped（后续通知不再唤醒） | full<br>full |
| 8.22 | `205-subagent-auto-turn-loopmax` | 子代理 8.22 自动回合内触顶 loop_max：按既有提示结束、链计数不变 | full |
| 8.23 | `206-subagent-notice-restore` | 子代理 8.23 已投递未消费的通知：合并窗口内退出 ⇒ 重启重建上屏、不补唤醒；消费后不重复 | full |
| 8.24 | `240-harness-subagent-vault-switch` | 子代理跨 vault 往返：切走清行、切回按 live 快照重建（停止可用）、切走期间收尾不复活 | full |
| 9 | `09-emacs-keys`<br>`09b-keys-config` | Emacs 键位行为 + ⌘Z 真机路径 + ⌘/ 键位面板<br>「keys」配置实操——重绑与解绑 | core<br>full |
| 10 | `render-markdown`<br>`search-01-find`<br>`search-02-binding` | Markdown 渲染三件套：分隔线 / 代码块着色 / 引用内列表（M138）<br>文件内搜索（⌘F）：panel 出现、匹配计数、上一个/下一个导航、Esc 还原焦点<br>搜索键位可重绑（config.json 的 keys 表） | core<br>full<br>full |
| 11 | `render-table-degrade` | 表格降级文案带上出错行号与原因（M138）/ 短行补空列不再降级（M142） | core |
| 12 | `12-links`<br>`12b-bracket-bare-url-dec12`<br>`12e-emphasis-link-dec12`<br>`12f-gfm-footnotes-dec19`<br>`12m-link-menu-dec11`<br>`12v-link-menu-viewport` | 链接渲染与激活（外链 / 相对 md / 资产 / 锚点 / 不可用）<br>方括号里的裸 URL 按字面 URL 装饰（方括号可见）并可 ⌘⏎ 打开，`![url]` 不是图片，标准链接不变<br>强调里的链接渲染为链接（源码不显露）并可 ⌘-点击 / ⌘⏎ 打开<br>GFM 脚注：⌘⏎ 引用跳到定义、定义标签跳回引用、无定义引用无动作<br>链接菜单：⌥⏎ 在外链上弹出、↑↓ ⌃N ⌃P 移动、Enter 执行、Esc 归还焦点<br>链接菜单四条关闭路径不改变滚动位置（.cm-scroller scrollTop 漂移 ≤1px） | full<br>full<br>full<br>full<br>full<br>full |
| 13 | `13-toc` | 轻量大纲：位置指示 / 浮层条目 / 键盘（↑↓ / ⌃N⌃P）与鼠标跳转 / 关闭 / 空标题与 frontmatter 边界 | full |
| 14 | `14-tabs` | 多标签——动态序号 / 序号直达 / 循环切换 / 关闭确认 / 外部变更点名后台标签 | full |
| 16 | `16-startup-restore` | 启动自动恢复 last_vault（终态与失效路径） | full |
| 17 | `17-multi-vault-switch` | 多 vault——树头部入口的列表浮层、切到未打开过的 vault 的空态引导、切回后按会话恢复标签 | full |
| 18 | `18-vault-session-restore` | 启动按 last_vault 恢复 vault，并一并恢复它的标签列表与激活项 | full |
| 19 | `19-vault-switch-guard`<br>`19b-vault-switch-discard-keeps-other-vault-backup` | 切换 vault 的 dirty 前置门——「取消 / 保存并切换 / 放弃修改并切换」三条出口各自闭环<br>放弃 A 的修改并切到 B——只清 A 的备份，B 里同名文件的备份逐字保留且仍可恢复 | full<br>full |
| 20 | `20-image-fallback` | 图片引用的可见回退（svg 正常显示 / 固有宽度不定者按栏宽填充 / 不可见即占位 / 脚本不执行） | full |
| 21 | `21-wrap-default` | 折行口径默认值（文件折行、代码块不折行）与代码块横滚容器 | full |
| 22 | `22-wrap-toggle` | 折行开关运行期翻转（[keys] 绑定后生效、两轴独立、不落盘） | full |
| 23 | `23-image-first-open-width` | 图片显示宽度不依赖加载时序（首开 vs 切走切回两态收敛到栏宽） | full |
| 26 | `26-svg-scroll-stability` | 倒序滚动经过大尺寸 svg 图：图渲染完整、终态无自发位移（替换区尺寸的会话内一致性，M187） | full |
| 27 | `27-document-end-marker` | 正文末尾的结束标记（所有已完成布局的 md 文档都显示；视口 0 不显示） | full |
| 28 | `28-remember-reading-position` | 记住文档阅读位置：重启后再次打开同一文件从上次位置继续 | full |
| 29 | `29-typography-and-zoom` | 排版与字号步进：配置字号端到端生效、⌘= / ⌘− / ⌘0 / ⌘⇧= 的可见结果、config.json 与源文件逐字节不变 | full |
| 30 | `30-code-outline` | 代码文件的符号大纲：⌘⇧O 展开符号条目、跳转到声明、惰性解析（没按过 ⌘⇧O 就不解析、不出指示段）、两条新空态提示 | full |
| 31 | `31-code-variable-highlight` | 双击标识符高亮同一变量：选区成立即判定（底纹在场留截图）、装饰不改文档、T3 与 md 静默 | full |
| 32 | `32-list-filter` | 两处列表浮层的输入筛选（大纲 / vault 切换器）：打字即筛、结果集里的游标与跳转落点、无命中保留浮层、Esc 一步丢弃查询 | full |
| 34 | `34-restyle-theme-skeleton` | restyle 收尾：ui.theme=eink 经配置通道生效、骨架几何与信息落位在场、masthead 指纹不在场、验收 vault 文件哈希不变 | core |
| 35 | `35-restyle-three-themes` | 三主题真机呈现（light / dark / eink 各一张截图，重启生效）与 overlay 标题栏的窗口级读数 | evidence |
| 36 | `36-restyle-content` | restyle 内容面真机呈现：doc-title 块（fm 后正文前 + meta 三要素）、callout 双段标签、文件树目录 chevron 与选中行 | full |
| 37 | `37-heading-hierarchy` | 标题六级阶梯（稿 A）真机呈现：H1–H6 全部渲染、编辑器源码不动、文档零写盘 | full |
| 38 | `38-content-width-controls` | 设置 + modeline 阅读栏宽：原生滑块合并写 config.json、文档零写盘、重启保持 | full |
| 39 | `39-titlebar-identity` | 标题栏产品标识块：版本号与 tauri.conf.json 逐字节一致、窄窗 ≈520px 退让 modeline、标识块上拖拽窗口成立、三主题截图 | core |
| 40 | `40-table-fullscreen-view`<br>`40l-snapshot-links-dec11`<br>`40o-fullscreen-scroll-origin`<br>`40w-table-fullscreen-wrap` | 表格放大全屏查看：命令打开遮罩、快照在场、Esc 关闭焦点回编辑器、降级表无入口、不改写源文件<br>表格全屏快照里的链接：外链弹菜单（遮罩不收、无编辑项）、Esc 分层关闭、内部链接先收遮罩再就地跟随<br>表格全屏每次打开的滚动位置为原点（横纵两轴，先证滚离再证复位）<br>表格全屏折行钮：窄表无钮、宽表有钮并可点击折行、关闭再开回到不折行、不改写源文件 | full<br>full<br>full<br>full |
| 41 | `41-editable-non-md-files` | 非 md 文本文件满 pane 且无旧栏宽手柄——键入 / dirty / ⌘S 落盘 / 撤销收窄，外部修改走同一组冲突双逃生口 | full |
| 42 | `42-non-md-edit-guardrails` | 非 md 可编辑的护栏矩阵——二进制仍「暂不支持预览」、非 UTF-8 打开即拒、文本类不受牵连 | core |
| 43 | `43-list-tab-indent` | 列表行缩进命令的真机链路——经 [keys] 绑到通道可达的 ⌘J / ⌘⇧J：缩进的源码写回（行模型 + 有序编号按受影响组重排）、到顶 / 非列表 / 非 md 会话无操作、一次撤销还原 | full |
| 44 | `44-theme-live-switch` | 主题运行期切换：⌘⇧T 与 modeline 钮三档循环、逐档写回 config.json、重启后首帧持久 | full |
| 45 | `45-tab-cycle-keys` | 标签循环键——⌃⇥ / ⌃⇧⇥ 与 ⌘⇧] / ⌘⇧[ 的真机循环语义（末端 / 首端回卷、单标签无操作） | full |
| 46 | `46-dotfile-jsonc-highlight` | dotfile 与 JSONC 高亮——.gitignore / .gitattributes / x.jsonc 逐字节回读与着色现场，.secret 对照组仍纯文本；三类可编辑（编辑 → 回读 → ⌘S 落盘） | full |
| 47 | `47a-menu-basics`<br>`47b-rename-validation`<br>`47c-create-and-delete`<br>`47d-dirty-tab-linkage` | 文件树右键菜单：文件行 / 目录行项集分流、行空白区命中、Esc 收起、复制完整路径（绝对路径）、在 Finder 中显示（只读弱断言）<br>树内联重命名与校验：预填 + 获焦、改名落盘与 watcher 收敛、撞名拒绝、忽略集名拒绝、Esc 退出编辑态<br>文件删除与新建：移到废纸篓（文件 / 目录两档确认文案）、目录下新建文件（自动打开、焦点落正文并能直接键入）与子目录<br>打开中 dirty 文件的改名联动与删除处置：标签就地换名、未保存内容不丢、两种误报都不出现 | full<br>full<br>full<br>full |
| 48 | `48-vault-registry-migration` | 注册表目录更名迁移——预置旧目录 workspaces/ 与注册项，启动后整个目录被原子搬进 vault-registry/、身份不丢、vault 照常恢复打开、迁移记一条诊断事件 | core |
| 50 | `50-tab-context-menu`<br>`50b-tab-menu-ctrl-g-dec11` | 标签右键菜单——Close / Close Other Tabs / Close Tabs to the Right / Close All Tabs 四条关闭路径，脏标签走既有确认流（取消即停手）<br>标签右键菜单的 ⌃G 与 Esc 同样关闭；Tab 离开菜单即关闭（change propose-popup-nav-contract-dec11） | full<br>full |
| 52 | `52-dir-rename-expand` | 目录经树内右键重命名后仍可展开（子孙条目与展开态随目录搬到新路径，改回原名亦然） | full |
| 53 | `53-bold-click-selection`<br>`53b-drag-through-constructs-dec14` | 点击粗体不产生幻影选区（M259）——指针按压期间的落点判定不跨布局<br>拖选经过行内公式 / 块级公式 / mermaid / 分隔线——按压中途布局不动，抬起后才显露源码（M259） | core<br>full |
| 54 | `54-bare-url-cmd-click` | 裸 URL / 链接定义行 / 角括号自动链接的装饰与 ⌘⏎ 打开（M272） | full |
| 55 | `55-ui-language-switch` | 界面语言运行期切换：⌘⇧L 切到 en、chrome 文案上屏英文、写回 config.json、设置页界面语言设置项同源切换、重启后首帧即配置语言 | full |
| 56 | `56-goto-line` | 跳转到行命令的真机链路——⌥G 打开输入条（预填当前行号 + `共 M 行`）、行号列随输入条临时出现并在收起后隐藏（`line_numbers = off` 默认档）、Enter 落到目标行（落点由 modeline 指示段与预填值双证）、越界静默钳到末行、取消不动光标与文档、[keys] 重绑通道 | full |
| 59 | `59-enter-auto-indent` | Enter 换行自动缩进的真机链路——code 模式继承语法缩进、无缩进规则的语言沿用当前行、md 围栏内沿用当前行且不续列表标记、md 列表续行不变、auto_indent=false 回退 | full |
| 60 | `60-vault-switch-restore` | vault 切换的写盘段反馈与「标签栏当帧齐、正文按需装载」 | full |
| 61 | `61-block-copy` | 块级复制：表格复制含表头分隔行的源码、代码块复制纯内容（围栏行与语法缩进都不在结果里）、降级表与 code 模式不命中不消费、不改写源文件 | full |
| 62 | `62-code-block-fullscreen`<br>`62o-fullscreen-scroll-origin-codeblock` | 代码块放大全屏：命令打开遮罩、整块源码在场（含文档视口之外的行）、三条关闭路径关闭后阅读位置不变量成立、缩进块可放大、code 模式无入口、不改写源文件<br>代码块全屏每次打开的滚动位置为原点（横纵两轴，先证滚离再证复位） | full<br>full |
| 64 | `64-bold-selection-drawselection` | 选中跨粗体：选区底色由编辑器自绘（drawSelection），粗体段不漏画、行尾空白也涂满 | core |
| 65 | `65-external-reload-reading-position` | 外部改写当前文档：重载后视口不回篇首（阅读位置恢复）+ 表格全屏遮罩退出 | full |
| 66 | `66-code-block-selection` | 代码块内选区底色可见（块底色 MUST NOT 盖住 drawSelection 自绘的选区） | full |
| 67 | `67-vault-open-ignore-set` | 大 vault 打开：hidden 档隐藏 / 其余名字惰性可见，且打开段不冻结界面 | core |
| 68 | `68-selection-contrast` | 三主题编辑器选区带可辨（含 eink 选中区文字可读） | full |
| 69 | `69-tab-reveal-in-tree` | TAB 右键菜单定位项（需求原话「在左栏中定位到此文件」，上屏 Reveal in File Tree）——展开祖先、目标行现身（真实 WKWebView + 真实右键通道） | full |
| 71 | `71-harness-tool-loop-read` | Harness ② 工具循环：vault_read 读文件并回答（change add-harness-probe，mock provider） | core |
| 72 | `72-harness-patch-approve` | Harness ③ 免审 vault_patch：无批准卡直接落盘、只换命中段（未触及部分逐字节不变）、打开中会话同步、JSONL 留痕（change add-harness-probe；change replace-permission-modes-with-review-tiers-dec12 起 vault_patch 属免审层，mock provider） | core |
| 74 | `74-harness-create-oexcl` | Harness ⑤ vault_create O_EXCL：撞名不覆盖、新名落盘（免审层：无批准闸；change add-harness-probe，mock provider） | full |
| 76 | `76-harness-usage` | Harness ⑦ 上下文读数：usage → 控制行「ctx% · cache%」双读数（M370 起，分隔符小圆点与 modeline 同款） | full |
| 77 | `77-harness-skill-load` | Harness ⑧ Skill：索引发现 + skill_load 按需加载 + 根外名拒绝（change add-harness-probe，mock provider） | full |
| 78 | `78-harness-vault-scope` | 切 vault 后 harness 显示当前 vault 的会话（另一 vault 的对话不串台） | full |
| 79 | `79-pane-split` | 双栏 pane——⌥S 分栏（新 pane 空态）/ ⌥O 往返切活跃 / ⌥S 上限二无操作 / ⌥W 收起并入 / 跨 pane 打开已开文件是移动 | full |
| 80 | `80-pane-session-restore` | 分栏会话恢复——双 pane 各一标签，启动恢复后归位原 pane（不挤到右栏） | full |
| 81 | `81-quote-card-create` | 摘录卡片 ① 选区 → 浮动钮 → 卡片入 composer（harness pane 未开先开） | full |
| 83 | `83-quote-card-serialization` | 摘录卡片 ③ 引用消息序列化结构（file/heading/lines 三属性、转义、协议无编号） | full |
| 84 | `84-quote-card-anchor-loss` | 摘录卡片 ④ 失锚降级三层（行号命中 / 漂移后全文搜索 / 失锚 toast） | full |
| 85 | `85-quote-card-transcript` | 摘录卡片 ⑤ transcript 同构沉淀（卡片与问题段落平铺、卡片变跳回按钮、无 ×） | full |
| 86 | `86-harness-pane-toggle` | ⌘⇧A 开合 harness pane：自动分栏默认 1:1、再按收起不丢标签、pane.close 于 harness pane 同义 | full |
| 87 | `87-harness-ctx-warn` | ctx% 越警示阈值：读数高亮 + hover 读数浮出警示说明（ⓘ 钮已随 M370 移除） | full |
| 88 | `88-harness-turn-abort` | 发送/停止两态：mock 长流在途时点停止 → 本轮中断、已产出保留并标「已停止」、composer 立即可用 | full |
| 89 | `89-harness-copy-message` | 复制消息：消息 hover 钮复制该消息 Markdown 源文本（剪贴板逐字断言） | full |
| 90 | `90-harness-model-chip` | 合并选择器：读数 = model · effort、浮层三维分段（mock 隐藏）、provider 选择写回（M373 适配 chip 合并） | full |
| 91 | `91-harness-pane-restore` | harness_pane 随 vault 往返恢复：启动装配出面板（空会话）、切走不泄漏、切回按存储重建 | full |
| 93 | `93-harness-thinking-blocks` | 思考块三态（live：折叠默认 / 展开见原文 / 时长读数）+ 会话恢复重建的思考块默认收起、折叠行取无时长变体、点开见原文 | full |
| 94 | `94-harness-thinking-absent` | 无 reasoning 的响应整条 agent 消息零思考块（块数为零的反向验证） | full |
| 95 | `95-harness-thinking-effort` | 思考程度会话态（M373 并入合并 chip）：默认 High → 浮层三档 → 选 Max 读数翻转 → 新会话回 High | full |
| 96 | `96-harness-transcript-restore` | harness transcript 快照恢复保真：切 vault 回来后工具行带人话化参数、工具清单按消息分块、无光秃 Agent 头 | core |
| 97 | `97-harness-stream-visible` | 真流式与在途停止：分段到达时可见部分正文、片间隔内点停止能中断在途流并保留已产出正文 | full |
| 99 | `99-harness-k3-thinking-chip` | k3-256k 思考程度可用（M373 合并 chip）：订阅模型配置下 chip 可点、浮层三档、选择写会话 | full |
| 100 | `100-empty-line-editing` | 空行编辑三连（M399）+ 末尾空行落字的行盒 / END 稳定性——有内容行行首 Enter 换行且新空行可见、空列表项 Enter 去标记留空行（不新增行）、删空项 marker 后行保留可见、末尾空行输入首字不改文档总高 | full |
| 101 | `101-harness-k2-chip-disabled` | kimi-k2.6 思考程度置灰（M373 合并 chip）：同一条配置链配 k2 系模型，能力按 schema 声明现算 | full |
| 102 | `102-harness-model-dimension` | 合并选择器 model 维度（M373/M381 config-only）：schema models 清单进浮层、选择写回 providers.kimi.model、effort 能力随声明翻转 | full |
| 103 | `103-harness-tool-order` | 工具行时序：先调工具后作答的轮次，定稿后工具行保持在最终回答之前（M374） | full |
| 104 | `104-harness-stop-immediacy`<br>`104-harness-thinking-tool-order` | 停止即时性与轮次封闭：片间隔内点停止亚秒级收口（时长上界断言），停止后继续提问不复活被取消轮的回复<br>思考块与工具行的到达序：think→tool→think 交错按真实时序呈现（M383） | full<br>full |
| 105 | `105-harness-wire-retention` | wire 留存：一轮含工具循环的对话后，sessions/<vault 稳定 id>/<id>.jsonl 首行装配记录（含来源存在与否）+ 每轮完整 llm_request / llm_response（思考文本 + usage） | full |
| 106 | `106-harness-session-restore` | 会话恢复：会话浮层选择器列出历史会话 → 选中恢复续聊 → 新会话 JSONL 的 system/input 与原会话衔接 | core |
| 107 | `107-harness-send-no-doc` | 无文件打开时 harness 发送成功：无上下文纯对话不发 error（context_json 恒为 string） | full |
| 108 | `108-harness-session-delete` | 会话删除（M406）：当前会话行点 × 直接拒删提示（D420，不进确认）→ 历史会话行内两步确认删除（取消还原 / 确认删文件） | full |
| 109 | `109-harness-permission-chip`<br>`109b-permission-pop-keyboard-dec11` | 档位与沙箱 chip：读数 / 两组浮层（全名 + 一行释义）/ 选择写回 vault 策略文件 / 切到完全放开与关闭沙箱先过确认框（change replace-permission-modes-with-review-tiers-dec12 取代 M414 的权限 chip）<br>档位与沙箱浮层的键盘游标：打开即持焦于当前档，↓ + Enter 选定，⌃G 收浮层且不收面板（change propose-popup-nav-contract-dec11；档位控件 change replace-permission-modes-with-review-tiers-dec12） | full<br>full |
| 110 | `110-harness-approval-purpose-remember` | 批准卡：purpose 用途句 + 组合命令拆段 + 没有次级动作——同一条命令再来仍要问（会话批准缓存已退役；change replace-permission-modes-with-review-tiers-dec12，mock provider） | core |
| 111 | `111-harness-vault-move-delete` | vault 写重定向链 + vault_move / vault_delete 的面板呈现与批准卡（M414 验收面，mock provider） | full |
| 112 | `112-paste-image-to-vault` | 贴剪贴板图片入 vault（落盘笔记同目录 + 转码 + 内容寻址命名 + 引用 + 渲染） | core |
| 113 | `113-paste-image-dedupe-across-notes` | 同图跨笔记再贴不产生副本（全 vault 内容寻址去重，首贴位置赢） | full |
| 114 | `114-paste-text-regression` | 文本粘贴回归（剪贴板无图片时拦截层 MUST NOT 消费事件） | core |
| 116 | `116-paste-image-transcode-size` | 转码体积实证（2560×1920 类截图：剪贴板字节 vs 落盘字节，证据型） | evidence |
| 117 | `117-harness-composer-soft-break` | composer 一次 ⇧Enter 即换行：第二行落在下一行的行位（M419，HC1） | core |
| 118 | `118-harness-composer-autoscroll` | composer 断行后视口自动滚到光标行：最下一行带 = 新断出的空行（M419，HC2） | full |
| 119 | `119-toast-anchor-pane`<br>`119s-toast-stack-two-sticky` | toast 锚定发起 pane 右下角（分栏态不跨 pane）<br>同一 pane 的两条常驻提示纵向堆叠、互不遮盖（外部修改提示 + 保存冲突提示，按钮都可达） | full<br>full |
| 120 | `120-list-lazy-continuation-indent`<br>`120q-quote-leading-whitespace-dec13`<br>`120w-list-leading-whitespace-dec12` | 列表末尾退出后的行键入字符落在行首（M421）——Enter 造空项 → 再 Enter 删标记 → 键入字符，源码落在第 1 列、渲染在行首（lazy continuation 不按列表项缩进）<br>引用 / callout 容器链的行首空白可见（列表项里的引用缩进画在竖线左侧、引用里的列表续行按列映射、lazy 行空白按自然宽），竖线不动<br>列表续行的行首空白可见、按列映射显示（标准缩进对齐正文、非标准缩进如实显示），光标逐格经过行首空白，⌃D 可见地左移 | full<br>full<br>full |
| 121 | `121g-harness-excerpt-card-gestures` | 摘录引用卡片：卡内拖拽 / ⌃-点击 / ⌥-点击不跳回，末步普通点击跳回（对照） | full |
| 123 | `123-harness-agents-local-md` | vault 根 AGENTS.local.md 自动装配为第三层（本地覆盖层排在 vault 根 AGENTS.md 之后） | full |
| 124 | `124-harness-sessions-per-vault` | 会话留存按 vault 分目录：两 vault 各落各目录（目录名 = 注册表 id），浮层只见当前 vault 的会话，根下零平铺 | full |
| 125 | `125-harness-sessions-migrate-script` | 一次性归位脚本：平铺留存按首行 vault_root 归入 vault 目录，不可归属进 _orphaned，根下零 *.jsonl，可重跑幂等 | full |
| 126 | `126-window-geometry` | 主窗口尺寸：首启 = 工作区 90% / 二次启动按存档恢复 / 越界存档钳到工作区 / 存档损坏回落且自愈 | core |
| 127 | `127-harness-composer-image-paste`<br>`127g-harness-image-thumb-gestures` | composer 贴图：落 harness 侧 attachments/<vault id>/（vault 零新增）+ 图片卡片 + wire 锚点块序 + JSONL 无 base64 + 重启恢复 round-trip<br>harness 图片缩略图：元素内拖拽 / ⌃-点击 / ⌥-点击不放大，末步普通点击放大（对照） | core<br>full |
| 128 | `128-harness-image-gate` | 图片能力闸：模型未声明 vision 时含图消息发送被挡（toast + 卡片标出 + 输入区保留 + 会话不推进） | full |
| 129 | `129-harness-image-per-vault` | 贴图附件按 vault 分置：两 vault 各贴各落（attachments/<各自稳定 id>/），互不可见、留存互不污染 | full |
| 131 | `131-harness-cache-session` | Harness 缓存读数①：控制行显示会话累计命中率、气泡命中率行同源（单回合值 / 成因句 / 写入行不上屏）、切 vault 回来读数仍在 | full |
| 132 | `132-harness-cache-dilution` | Harness 缓存读数②：大块摊薄回合——控制行仍显示会话累计、气泡只剩用量行与命中率行（本回合 / 成因 / 写入行不上屏） | full |
| 133 | `133-harness-cache-write` | Harness 缓存读数③：缓存写入只进留存（本回合 + 按 0 记）、气泡不渲染写入行 | full |
| 135 | `135-harness-draft-restore` | composer 草稿：编辑 + 贴图后重启，输入区按 text/caret/cards 还原（图片卡片引用 round-trip、草稿无 base64） | core |
| 136 | `136-harness-draft-vault-scope` | composer 草稿按 vault 各留各的（含切走前 flush 最后一次编辑）+ vault 零写入 | full |
| 137 | `137-harness-draft-send-clear` | composer 草稿：发送成功后清除（草稿文件被删除、输入区清空） | full |
| 138 | `138-harness-draft-send-reject` | composer 草稿：发送被拒（模型不支持图片）时草稿原样保留（无丢字窗口） | full |
| 139 | `139-harness-draft-no-vault` | composer 草稿：无 vault 打开时只在内存工作（不落盘、不报错、不落兜底目录） | full |
| 140 | `140-harness-composer-nav-move` | composer 内 Emacs 移动族落点：⌃B/⌃F/⌃A/⌃E/⌃N/⌃P（M447） | full |
| 142 | `142-harness-composer-nav-no-rerender` | composer 导航不是编辑：文本不变、不成撤销步（M447） | full |
| 144 | `144-harness-composer-alt-backspace` | composer ⌥⌫ 是词级删除（面板让位生效）、裸 Backspace 不变（M447） | full |
| 145 | `145-harness-composer-kill-yank` | kill 槽跨面共用：编辑器 ⌃K → composer ⌃Y（M447） | full |
| 146 | `146-harness-composer-extend` | composer 扩选族：⌃⇧B 扩选后 ⌃H 删整段选区（anchor 不动，M447） | full |
| 147 | `147-harness-composer-family-outside` | composer 族外键（⌥G / ⌃V / Tab）不回退（M447） | full |
| 148 | `148-harness-image-mention` | composer 图片编号与 @ 引用：卡片编号 = 投递标签同源 + 留存文本面无标签 + 恢复后编号一致 + 移除位序重编 | full |
| 150 | `150-harness-composer-line-start-and-caret-geometry` | composer 卡片后空行：⌃B 落前一行行末 + ⌃A 回行首（M457） | full |
| 151 | `151-harness-approval-reason` | 批准卡判定依据行（M459；新集合 change replace-permission-modes-with-review-tiers-dec12）：ask 档下命中必审规则的两类越界动作各说得出理由、vault 命令规则 forbid 的原文落工具行（mock provider） | full |
| 152 | `152-harness-transcript-link-and-time`<br>`152b-harness-bracket-link-dec12`<br>`152c-harness-bare-url-cjk-dec13`<br>`152t-harness-link-tab` | harness transcript：裸 URL 在段落与表格里上屏为链接、恢复重放的消息带时间读数<br>harness 面板：方括号文本按正文可见、里面的裸 URL 是只含 URL 的锚；标签是 URL 的标准链接取 `(` 之后的目标<br>harness 面板：裸 URL 止于首个 CJK / 全角字符之前，紧随的中文是正文，非 CJK 路径与百分号编码留在锚里<br>harness 外链 Tab 可达：合成回复里的外链可被 Tab 聚焦、Enter 弹链接菜单、Esc 归还焦点到该链接 | full<br>full<br>full<br>full |
| 153 | `153-ordered-list-auto-mode` | 列表自动模式——段落后「1. 」原文、首字后成为列表、Enter 续行 / 空项退出、段落后 marker 形文本 Backspace 逐字符删（change retire-bare-marker-editing-state） | full |
| 154 | `154-harness-composer-prev-line-end` | composer 末段空行行首 ⌃B 落上一行行末（M465，HC4 第 1 条） | full |
| 155 | `155-harness-ctxpop-tokens` | Harness 气泡读数：上下文已用/上限 tokens（k/m 单位）+ 会话命中率（只百分比）；本回合 / 写入行不渲染；空会话无假读数 | full |
| 156 | `156-harness-composer-ime-composition-freeze` | composer IME：CM 持有组合状态，原生 WKWebView 拼音与 Backspace 人工终判 | evidence |
| 158 | `158-ordered-list-enter-no-duplicate-marker` | 有序列表行末 Enter——单项与末项都只产生一个字面下一序号 | full |
| 159 | `159-filetree-drag-move` | 文件树拖拽移动——拖文件入目录、拖目录入目录、撞名拒绝三态（人话提示 / 源不变 / 目标不变）、拖入自身子树与文件行均不可落、拖到 vault 名行 / 列表尾部空白落根 | core |
| 161 | `161g-harness-path-link-gestures` | harness 路径链接：元素内拖拽 / ⌃-点击 / ⌥-点击不打开，末步普通点击仍打开（对照） | full |
| 163 | `163-harness-auto-title-first-turn`<br>`163b-harness-quote-first-title` | 会话自动命名①：首轮完成后生成标题（标题栏 + 历史浮层行名 + JSONL decision=initial）<br>会话自动命名②：quote 首条消息 → 命名事件 → 标题栏与已开历史浮层行同步改名 | full<br>full |
| 164 | `164-harness-auto-title-keep` | 会话自动命名②：周期重估输出 keep 时标题不变（5 轮周期 + decision=keep 记录） | full |
| 165 | `165-harness-auto-title-legacy-fallback` | 会话自动命名③：无标题记录的旧会话文件安静回落首条用户消息（不告警、不改写） | full |
| 166 | `166-harness-auto-title-off` | 会话自动命名④：sessionNaming.enabled=false 时不发起调用、不写标题记录（会话名走回落口径） | full |
| 167 | `167-harness-auto-title-provider-fallback` | 会话自动命名⑤：sessionNaming.provider 非法值回落会话 provider（启动不失败，命名调用仍走 mock） | full |
| 169 | `169-cron-notify-trigger` | cron 到点通知：notify-then-run 只投通知、不写 vault、未点击不花 token（change add-cron-runtime-daemon §7.1） | full |
| 170 | `170-cron-click-run` | 点击通知发起运行：click = intent（通知中心 AXPress 点横幅；§7.2） | bundle |
| 171 | `171-cron-run-then-notify` | run-then-notify：到点静默运行、终态后投递结果通知、点击结果通知恢复会话（§7.3） | bundle |
| 172 | `172-cron-silent-run` | silent-run：静默运行、全程零通知、会话留存可查（§7.4） | full |
| 173 | `173-cron-invalid-task` | 配置非法项只丢弃该项：at=25:00 落 cron_task_invalid、合法任务照常触发（§7.5） | full |
| 174 | `174-cron-daily-dedup` | 应触发时刻去重：通知一次后重启 + 多次切前台不再投递（§7.6） | full |
| 175 | `175-cron-approval-abort` | 无人值守运行遇到该问人的越界动作按拒绝回送模型、运行继续收尾，不挂起、不放行、不再中止整次运行（cron spec「运行装配与会话形态」；change replace-permission-modes-with-review-tiers-dec12） | full |
| 207 | `207-cron-conversational-register` | 对话注册定时任务：批准卡（任务要素）→ 采纳落盘 → 注册即生效 → 过点通知、未点击零运行（tasks §8.1） | full |
| 208 | `208-cron-register-skip-today` | 注册日不补触发：已过点注册写当日种子，切前台 / 重启都不投递（tasks §8.2） | full |
| 209 | `209-cron-register-reject` | 拒绝注册不落盘：同一轮里另一条已采纳的任务必须在文件里（正观测）（tasks §8.3） | full |
| 210 | `210-cron-register-remove` | 对话删除任务：配置退场、cron_task_removed、到点不再通知（对照组照常响）（tasks §8.4） | full |
| 211 | `211-cron-register-duplicate` | 重名拒绝：cron_task_exists、配置逐字节不变、面板工具行显示错误摘要（tasks §8.5） | full |
| 212 | `212-cron-prompt-section` | 提示词段在场：新会话的 system 含「定时任务」段、session_open.assembly 有 cron_reference 条目（tasks §8.6） | full |
| 213 | `213-cron-startup-notification` | 冷启动即到点的「到点」通知必须真实出现在通知中心（M620） | bundle |
| 214 | `214-zoom-shared-two-panes` | 一套字号两个 pane：焦点在 composer 内按 ⌘= / ⌘0，编辑器内容字号同步放大 / 复位（M627） | full |
| 215 | `215-composer-select-all-and-tab-keys` | composer 全选（经同命令可达键）与 tab.prev / tab.next 的真机命令链路（M627） | full |
| 218 | `218-harness-bubble-and-scrollbar` | harness 用户气泡与代码块滚动条（M628）：三主题下消息与代码块同屏上屏、切主题不丢内容、截图证据 | full |
| 219 | `219-image-file-preview` | 左栏点开图片文件 → 内容区图片标签（M629）：查看面 / 双击放大 / ⌘S 无写入 / 重启恢复 / PDF 仍是 D25 | full |
| 220 | `220-sidebar-resize-hide-root-create` | 左栏拖宽 / ⌘B 收起 / vault 根右键新建（M631）：拖宽重启保持、收起不跨启动且焦点回到文档、根右键建文件自动打开与建目录不展开 | full |
| 222 | `222-image-quote-to-chat`<br>`222g-editor-image-click-lightbox-dec12`<br>`222h-editor-image-reveal-cmd-enter-dec12`<br>`222i-linked-image-arrow-dec13` | 图片摘录到对话：悬停引用钮 / 跨图选区 / 一次 ⌘Z / svg 栅格化引用<br>编辑器图片：单击放大 / ⌃⌥⇧-点击不放大 / 双击进入源码区间 / 关闭后焦点回编辑器<br>编辑器图片：光标进入引用时原文与图片并显 / ⌘⏎ 打开大图 / 关闭后焦点与光标不变<br>套链接的图片：↗︎ 尾标贴图片右下角同一行 / 单击尾标弹链接菜单 / ⌘-点击打开外链 / 光标进入后显露原文 | full<br>full<br>full<br>full |
| 223 | `223-harness-block-fullscreen` | harness 面板里的代码块与表格全屏：hover 钮打开遮罩、内容只含该块、Esc 退出、焦点回到面板 | full |
| 224 | `224-harness-scroll-lock` | harness 流式输出期间的跟随滚动与回到底部（M644）：上滚后视口不被拽回、浮钮浮现/保持/退场 | core |
| 225 | `225-app-splash-screen` | 启动态：大 vault 冷启的首帧 / 撤下读数，与未打开终态的撤下原因 | full |
| 226 | `226-vault-remove` | vault 列表移除（M646）：当前项无移除入口 / 行内两步确认 / 只删注册表项 / 8s 撤销 | full |
| 227 | `227-fullscreen-select-esc` | 全屏遮罩内的选中动作不改变退出路径：遮罩内尝试 ⌘A 之后 Esc 仍关闭、焦点回编辑器、文档与磁盘零写入 | full |
| 228 | `228-caret-visibility` | 光标可见性——属性盒按下即进 YAML 源码（不再出现贯穿整块的竖线）、doc-title / 正文按下不改文档、光标为 CM 默认线宽且以约 1.2s 周期闪烁（light + eink 截图证据） | evidence |
| 231 | `231b-harness-hidden-write-refusal` | hidden 档写入口拒绝（M656 前提）：vault_patch 指名 .git/config 被 fs_name_invalid 拒绝且文件逐字节不变（mock provider） | full |
| 232 | `232-quote-decode-error-copy` | 引用坏图：解码失败读 D588（不含「剪贴板」）+ 持久状态行、零卡片 | full |
| 233 | `233-semantic-selection-release-snap` | 双击粗体词松开后外扩到 `**…**` → 摘录卡片原文含定界符；文档逐字节不变 | core |
| 235 | `235-keybindings-lookup-query` | 键位速查——每命令一行的内容模型、文本查询（标签 / 别名 / id）、来由零命中与查询空态 | full |
| 236 | `236-keybindings-capture` | 键位速查——按键捕获（Home → 真实 when 绑定、被捕获的键不执行命令、⌃G 例外、无绑定空态） | full |
| 238 | `238-escape-overlay-close`<br>`238b-ctrl-g-keeps-harness-pane-dec11` | Escape 只收最上层浮层且永不退出应用（change fix-escape-overlay-close-oct24）：档位与沙箱浮层重建失焦后按 Esc、修饰键准入、焦点回还（档位切换写 vault 策略文件，切到完全放开先过确认框）<br>harness 面板里按 ⌃G 不收面板（pane 层豁免）；有浮层时只收浮层，Esc 才收面板（change propose-popup-nav-contract-dec11） | full<br>full |
| 239 | `239-escape-quit-guard` | Escape 不削弱退出守卫（change fix-escape-overlay-close-oct24 + add-quit-save-all-dialog-nov27）：dirty 文档按 Esc 不退出且不弹退出确认、⌘Q 被拦下并弹居中确认、取消后保存、干净 ⌘Q 正常放行 | core |
| 250 | `250-settings-panel-provider-crud` | 设置面板：⌘, 打开、增删 provider、重复 id 被拒且文件不变、删除保护与空清单 | core |
| 251 | `251-settings-panel-legacy-preset-migration` | 设置面板：旧格式 provider（无 preset）首次启动补齐迁移，二次启动不再写盘（mtime 不变） | full |
| 252 | `49-vault-switch-feedback` | vault 切换的即时反馈（浮层收起 / 装载指示起止）与切换器浮层的完整可读 | full |
| 254 | `254-harness-vault-workspace-list` | harness 工作区与 vault_list：system 绝对根 / cli_run cwd / 列表到读取链路（mock provider） | full |
| 255 | `255-list-caret-navigation-oct29` | 列表行首的水平导航——→ 与 ⌃F 都一次到正文起点、反向对称，落点以「键入字符的落位」为判据（M795；光标高度归手感项） | full |
| 256 | `256-settings-cancel-close-oct29` | 设置面板：底栏「取消」= 关闭（干净直关、脏草稿先确认、确认放弃后关闭且文件逐字节不变） | full |
| 257 | `257-harness-request-tool-names` | 请求暴露面可核对：llm_request.tool_names 启用态含 task、子运行白名单 task 恒缺席 | full |
| 258 | `258-settings-provider-delete-active-oct30` | 设置面板：删除当前使用项后保存不再被删保护挡住（替代目标落盘 / 删除到空清单清 harness.provider） | full |
| 260 | `260-editing-oracle-nov18` | 编辑参照模型的固定真机 witness——marker 导航原子步、连续空列表 Enter、保存后 file.exact 全文（M832） | full |
| 261 | `261-native-widget-deletion` | 原生跨行删除不写显示文本——列表 / wikilink / 行内公式的精确合并、一次撤销与精确落盘（M836） | full |
| 262 | `262-native-ime-exploration` | 原生 IME 人工探索矩阵（0.13.0 CM composer；自动段只建现场，native 人工终判） | evidence |
| 263 | `263-first-run-empty-vault` | 首启模式 + 老用户空 vault：唯一添加 vault、共享 tips 无按钮、右键新建默认 .md 与重启恢复 | full |
| 264 | `264-first-run-provider-config`<br>`264e-settings-blocked-summary-jump` | 首次安装：无 provider 与网络失败的错误行本地化（en 界面、不含内部 URL），以及添加 provider + 模型后保存重启恢复<br>设置面板保存被挡：汇总横幅列出错误、底栏「转到第一处」把焦点送回错误输入框，文件不变（eink 主题） | full<br>full |
| 265 | `265-table-cell-webkit-editing` | WebKit 表格 cell 端点编辑——键入 / Backspace / Delete 只改被点中的源字节、一次撤销与精确落盘（M855） | full |
| 266 | `266-selection-delete-widgets`<br>`266b-bare-table-caret-delete`<br>`266c-table-rect-editing-native`<br>`266e-empty-cell-click-probe`<br>`266f-empty-cell-caret-native`<br>`266g-rect-ime-history-trace`<br>`266h-rect-ime-extra-cases`<br>`266i-non-composition-input`<br>`266p-editor-witness-divergence`<br>`266r-table-rect-ime-probe` | 非空选区编辑按形状——表格单字符 cell 的删除（线性）与跨 cell 键入（cell 矩形）、2026-12-09 现场 ⇧→ ×3、精确落盘、一次撤销（M854 / ADR 0009）<br>无首尾竖线表里折叠光标删空首格——Delete / ⌃D / Backspace / ⌃H 都只给该行补行首竖线、d 留在第二列、精确落盘、一次撤销（tasks 8.2a）<br>cell 矩形与跨表格边界选区的编辑入口——TSV 粘贴、复制贴进段落、段落选进表格后删除、引用里的表上键入（tasks 8.3）<br>探针——空 cell 单击落折叠光标到空 cell 落点：editorWitness 选区 + AX 焦点 + 键入 Q 落格（dev-only，master 对照）<br>空 cell 的编辑位置——单击 / 清空后折叠光标的原生 DOM 选区在该格文本里、光标在格盒内，键入 Latin 落格（dev-only）<br>探针——矩形上真实拼音提交后一次 ⌘Z 回原文与矩形、Esc 取消撤回收拢；记录组合期事务序（dev-only，人工拼音）<br>探针——全空矩形 / 多行矩形 / 组合形状的 IME 收拢，与修饰键 keydown 229 无组合不误触收拢（dev-only，人工拼音）<br>探针——矩形上不经组合的 insertText / 听写 / Chatterfly 整句，一次 ⌘Z 回原文与矩形（dev-only，人工段）<br>视图/源码发散判别探针——表格单字符 cell 删除与跨 cell 键入替换 ×3：AX 值 / CM doc / dirty / ⌘S 磁盘四路分断言<br>探针——cell 矩形选区上开始 IME 组合：收拢 / 只改选区 / 拒绝三条路径 × 挂点 / 取消 / 先改 DOM，组合期归一门控（合成事件 + 人工段） | full<br>full<br>full<br>evidence<br>evidence<br>evidence<br>evidence<br>evidence<br>full<br>evidence |
| 267 | `267-html-only-paste-selection` | 无可插入文本的粘贴是严格空操作——code 模式图片剪贴板不删选区、md 文本/图片粘贴不回归（M859） | full |
| 268 | `268-grapheme-backspace` | 无修饰物理 Backspace 与 composer ⌃H 按字素簇整簇删除（M860） | full |
| 269 | `269-list-enter-indent`<br>`269-url-paste-and-cjk-boundary-nov21` | 段首 marker / setext 下线后 Enter 的下一行不带无意义行首缩进（修前留 `  ` 空行）<br>粘贴 URL 取标题（成功 / 失败保留）与裸 URL 中文边界（真机） | full<br>full |
| 271 | `271-ime-list-composition-wkwebview` | 列表行 IME 合成序列：deleteCompositionText 接管 / 候选提交与 marker 恢复（合成事件，非原生 IME） | full |
| 272 | `272-block-boundary-geometry-nov21` | 块边界真实按键现场：bullet 与有序前缀的输入 / 删除、精确源码与无额外上距截图 | full |
| 423 | `121-harness-message-excerpt`<br>`423a-harness-message-quote-fragment` | harness 消息摘录 ① transcript 选区 → 浮动钮 → 卡片入 composer（+ 序列化结构 / 视口 skip / transcript 同构）<br>harness 消息摘录 ② 长多段消息片段跳回（真实 WKWebView Range 几何） | full<br>full |
| 531 | `160-quote-button-viewport-clamp` | 摘录浮动钮落点钳制：选区并集盒越出挂载容器（长行）时钮仍在视口内 | full |
| 552 | `161-harness-path-link`<br>`221-harness-path-line-range`<br>`221b-harness-path-shorthand` | harness 输出里的 vault 路径可点击（新标签 + 行号锚定 + 卡片路径）<br>harness 输出里的行范围路径可点击（:起-止 落到起始行，畸形形态不吞半截）<br>harness 正文路径链接显示短名，行号简写绑定到前一个文件并可点击 | full<br>full<br>full |
| 553 | `162-harness-dir-link` | harness 输出里的 vault 目录引用可点击（左栏定位） | full |
| 554 | `168-paste-image-semantic-name` | 贴图后异步语义改名 + 正文引用同步 + toast 撤销（change add-semantic-image-naming） | full |
| 655 | `230a-path-forms`<br>`230b-lazy-and-external-readonly`<br>`230c-restart-and-focus-scopes`<br>`230d-quick-open-select-all-dir-children` | 按路径快速打开（⌘P）之一：深层路径一次 Enter 落文件 / 冒号文件名整串优先 / path:line 落点不重开 / vault 内零命中<br>按路径快速打开（⌘P）之二：索引外惰性文件按精确路径打开 / vault 外只读打开（⌘S 不写盘、键入不生效）/ 外部路径不存在按找不到处置<br>按路径快速打开（⌘P）之三：重启后 vault 外标签不回来、vault 内标签照常恢复、文件树与 harness composer 焦点下同样命中<br>按路径快速打开（⌘P）之四：输入框内 ⌘A 全选输入串 / 目录语境只列一层文件与子目录、深层后代不混入 | full<br>full<br>full<br>full |
| 702 | `231-quick-open-long-path-width`<br>`232-harness-ctxpop-width` | 快速打开浮层宽度：长路径下输入面按 50vw 响应式档展开、路径全文仍在 AX 里<br>Context 气泡：长读数 hover 翻出、三段内容齐全且确实绘制（P 档 34em 上限；宽度数字归 chromium 矩阵） | full<br>full |
| 703 | `234-harness-table-horizontal-scroll` | harness 对话宽表：固有宽铺开、横向滚轮在表格区域执行、滚动前后截图（几何归 chromium 矩阵） | full |
| 704 | `252-cron-click-after-exit`<br>`252-harness-activity-presence`<br>`253-harness-vault-activity` | 应用退出后点击通知：跨进程恢复、快照会话与四类拒绝（change add-cron-notification-relaunch §8.2）<br>harness 面板的活动在场：收起期间的在途 / 未读提示，打开面板即清算，停止不点亮<br>harness 跨 vault 往返的在途准确：切回仍在途不呈空闲、续渲染并对账；完成后往返呈未读并在面板在场时清算 | bundle<br>full<br>full |
| 705 | `269-harness-path-line-sentence-period` | 句末句号不吞行号（path:line. 仍是整段可点并落到目标行） | full |
| 706 | `270-cron-open-session-keeps-doc-focus` | 点击 cron 结果通知：展开 pane 并恢复会话，正文焦点与输入落点不被抢 | bundle |
| 707 | `707-gutter-copy` | 行号 gutter 右键复制菜单——md / code 首行、两项菜单逐字剪贴板、vault 外只有绝对路径、off + ⌥G 临时 gutter、零写盘 | full |
| 708 | `708-harness-send-reject-rollback`<br>`708-wikilink-create-lazy-duplicate` | 发送被 provider_missing 拒：幽灵消息撤销、文本与 caret 还原、草稿原样（无 provider 环境）<br>一键创建——索引外同名笔记（用户规则惰性目录）安全拒绝，不造重复 | full<br>full |
| 709 | `709-persistence-health-healthy`<br>`709b-doc-backup-banner`<br>`709c-doc-banner-save-all`<br>`709d-doc-banner-save-failure`<br>`709e-doc-banner-enum-independent`<br>`709f-doc-banner-restart` | 持久化健康——健康时不打扰（无横幅 / 无状态行 / 无未落盘提示）<br>文档崩溃备份写失败——文档区 sticky 横幅可见且不伪装成保存失败<br>文档备份失败横幅——「全部保存」后内容进 vault、写失败子条件清除、横幅撤下<br>文档备份失败横幅——保存失败时横幅保留，并给出既有保存失败反馈<br>文档备份失败横幅——枚举失败子条件独立保留，保存成功不撤下<br>文档备份失败横幅——重启不凭旧状态弹写失败，再次编辑并等满窗口后重现 | full<br>full<br>full<br>full<br>full<br>full |
| 710 | `710-harness-retry-network` | 失败轮显式重试（网络失败）：错误行动作 → 点击 → 同一会话重发一次 → 回答上屏、记录只多一对 | core |
| 711 | `711-harness-retry-tools` | 失败轮重试不重放已执行工具：文件一份、mtime 不变、工具行一次、记录只多一对 | full |
| 712 | `712-harness-retry-double-click` | 连点重试只重发一次失败往返（在途窗口内第二次不产生额外请求） | full |
| 713 | `713-harness-retry-vault-switch` | 切 vault 回来仍可重试（快照 retry 重建动作，其他 vault 不受影响） | full |
| 714 | `714-harness-retry-new-session` | 新会话清掉可重试状态（动作消失、无残留入口） | full |
| 715 | `715-harness-retry-nonretryable` | 请求类 4xx 不给重试（错误行在场、无动作、无快照 retry） | full |
| 716 | `716-harness-retry-http-chain` | HTTP 500 / 429 给重试：连续失败重绑动作，最终一次点击成功 | full |
| 717 | `717-harness-retry-empty` | 空响应可重试：动作在场、点击成功；失败轮不留回放项 | full |
| 718 | `718-harness-retry-partial` | 半截正文标「未完成」，重试成功后并列第二条回答 | full |
| 719 | `719-harness-retry-approval` | 重试后的新写工具仍需批准：批准前零副作用、批准卡再现、批准后恰好一次 | full |
| 720 | `720-harness-retry-image-nonvision` | 含图失败切非 vision 模型：重试被前置闸拒绝（零请求、动作仍在） | full |
| 721 | `721-harness-vault-unread` | 跨 vault 的活动记录：非当前 vault 的在途 / 未读在切换器行上可读，切过去但面板收起不清未读 | full |
| 722 | `722-line-numbers-toggle` | 行号全局开关真机链路——默认 off 两模式都无 gutter（右键 oracle 拿不到）、[keys] 绑回的 ⌘⇧N 与 modeline 指示钮同源切换、on 档两模式可复制、off + ⌥G 的临时 gutter 可复制、切换持久化与重启、后台标签切回已是新态、on → ⌥G → 切 off 的交叉态 | full |
| 723 | `723-harness-composer-inline-cards` | composer 零长度 inline cards：精确块序 + scoped AX + 一步 undo + 纯文本复制 + 草稿 v3 | core |
| 724 | `724-harness-session-order` | 会话清单按最后活动排序（每文件一行）：恢复不置顶、sidecar 不计入、compact 不沿链、缺时间回落、打开期间不重排 | full |
| 725 | `725-harness-approval-visibility` | 待批可见性：脱离态下批准卡到达仍有标题栏信号与未读；回底决策后清算；停止撤回无幻影 | full |
| 726 | `726-harness-skill-hybrid-invocation` | Skill 混合调用：显式 refs 确定性注入 + 自动 skill_load 分控 + deny/非法 fail closed + 普通路径与草稿恢复 | core |
| 727 | `727-harness-progress-tail` | 输出尾行：状态矩阵 / 工具先行 / 待批 / 停止 / 跨 vault 接管 / 空态与自动回合 detached | full |
| 728 | `728-harness-lazy-restore-view` | 查看历史零写盘：标题与通知、同源重复点击、A→B→A、空源首次发送才发布 | full |
| 729 | `729-harness-lazy-restore-current-busy` | 处理中切到另一历史会话照常成功：B 成为当前会话、A 后台跑完、无 harness_busy、零新增文件 | full |
| 730 | `730-harness-lazy-restore-first-send` | 首次真实发送唯一发布：初始批次顺序、双击只受理一轮、源行再次发送形成第二分支 | full |
| 731 | `731-harness-lazy-restore-publish-retry` | 首次发布失败不阻断对话：provider 后置失败入内存批次，权限恢复后显式重试同文件精确计数 | full |
| 732 | `732-harness-lazy-restore-unpublished-guard` | 未发布批次守卫：发布仍失败拒绝切换与新会话；权限恢复后旧 pending 恰好发布一次再执行 | full |
| 733 | `733-harness-lazy-restore-preflight-exit` | 查看后退出不复活；provider 前置拒绝不激活 pending（无新文件、无临时文件、错误可见） | full |
| 734 | `734-default-note-name` | 新建文件默认名：始终预填并全选、键入替换、Enter 接受、Escape 取消、撞名递增、焦点落正文 | full |
| 865 | `865-wikilink-caret-reveal-nov24` | wikilink 键盘 / 指针进入源码、修饰键旧语义与精确 undo / save | full |
| 866 | `866-wikilink-suggestion-nov24` | 行内 [[ 候选：过滤 / 键鼠接受 / Escape / 空态 / 特殊扩展名与零隐式写入 | full |
| 867 | `867-wikilink-suggestion-native-refresh-nov25` | 行内 [[ 候选：原生逐字输入立即打开、query 逐拍同步、逐字删除关闭 | full |
| 868 | `868-harness-skill-menu-ux-nov25` | Skill 候选：高亮即接受（Enter 新合同）、Ctrl+N/P 同方向键、长列表揭示与响应式加宽（change fix-skill-menu-ux-nov25 + fix-skill-enter-accept-nov26） | full |
| 869 | `869-harness-web-default-audit` | Web 默认无卡审计：未配置 provider 仍显示 query / provider / attempts / untrusted，无批准卡 | full |
| 870 | `870-harness-web-ask-preview` | Web Ask 预览：完整 URL / origin / provider / 双路外发 / 费用 / untrusted；拒绝不执行 | full |
| 871 | `871-harness-web-deny` | Web deny：deny 规则直接拒绝、不预检、不请求 provider，审计不写外发说明 | full |
| 872 | `872-harness-web-disabled` | web_access.enabled=false：Web 工具不注册，幻觉调用回送 tool_unknown，无批准卡 | full |
| 873 | `873-harness-web-no-auto-curl` | Web 失败不自动降级 curl：provider 未配置仍不自动 curl，后续 curl 仍进批准闸 | full |
| 874 | `874-quick-open-external-directory-and-stable-layout` | Quick Open 外部目录一层候选、子目录进入、外部文件只读与输入框 bbox 稳定 | full |
| 875 | `875-harness-markdown-bold` | Harness Markdown strong：有序列表空行后的缩进续段在流式中间态与终态均不显示字面星号 | full |
| 876 | `876-harness-web-production-no-injection` | 生产 dev 不激活验收注入：哨兵端点零使用、URL 规则不放宽、provider 仍只有 official | full |
| 877 | `877-first-run-onboarding` | 首启模式只添加 vault、命令闸门、tips + 默认 harness、首文档撤下 tips 与老用户回归 | full |
| 878 | `878-composer-preserve-across-sessions` | 新建 / 选择会话保留 composer（文字、引用卡与草稿；下一次发送进入当前会话） | full |
| 879 | `879-harness-stream-boundary-newline` | 流式分片边界不越界：前一片以换行结尾时，下一片首字符在中间态即上屏 | full |
| 880 | `880-save-all`<br>`880b-save-all-session-flush-failure` | 保存全部（File → Save All）：多标签脏内容一次落盘，完成终态是正向信号<br>保存全部——标签会话真实写失败时判失败、不出本次完成标记；恢复权限后可再次成功 | full<br>full |
| 881 | `881-text-input-select-all-nov26` | 文本输入面的 ⌘A——文件内搜索（查询框 / 替换框）/ 跳转到行由应用接管（整串替换），正文逐字节不变 | full |
| 882 | `882-harness-withdraw-message` | 撤回最近一条用户消息：transcript 移除、原文回 composer、新会话 B 唯一且上下文不再含它 | full |
| 883 | `883-file-open-harness-affordance` | 文件树打开意图（普通点击=当前标签、⌘点击=新标签并保留）与无标签时 Harness 图标贴右缘 / 文案 | full |
| 884 | `884-quit-save-all-dialog` | 退出确认：放弃全部两阶段（两 dirty 标签、零写盘、重启无恢复提示）与保存全部正路径 / 失败留场 | full |
| 885 | `885-no-tab-empty-state` | 无 TAB 空工作区：共享四条 tips、不可输入、region 焦点与分栏 Quick Open 归还 | full |
| 886 | `886-harness-web-mode-unsupported`<br>`886b-harness-web-no-fabricated-evidence` | Web 不支持的模式失败关闭：web_mode_unsupported、无批准卡、无徽标、零读数<br>Web 失败不伪造证据读数：未配置 provider 无徽标、五字段不渲染 | full<br>full |
| 887 | `887-harness-withdraw-restored-session` | 恢复旧会话后撤回最近一条用户消息：删的是恢复来源、再恢复不复活 | full |
| 888 | `888-list-line-indent` | 列表行缩进的行模型——父子同选整族缩进 / 凸排（含 `10.` 混合 marker 宽度、父项无位移不单独凸排）、6 行多选凸排（正向 / 反向同一结果）、未选行逐字节不动、一次撤销还原 | full |
| 889 | `889-markdown-visible-width` | Markdown 不折行可见窗口：正文横滚不越出阅读栏、行尾可达、全选复制不含 chrome、源文件零改写 | full |
| 890 | `890-logical-line-selection-tab` | 折行逻辑行扩选 → 列表缩进端到端：两次 ⌃⇧N 恰好覆盖 ALPHA、BRAVO 两条逻辑行（折行只计一行），⌘J 只缩进这两行、CHARLIE 逐字节不动，一次撤销还原 | full |
| 891 | `891-shell-overscroll-boundary-nov30` | 壳层滚动边界：内容 pane 到底 / 到顶继续滚不抬高 modeline（单双 pane、长短文、窗口尺寸） | full |
| 892 | `892-input-face-ime-enter-dec02` | 原生输入面的 IME 就地键：tree 重命名 / 新建、search 三种确认序不动作，普通 Enter / Escape 照常 | full |
| 893 | `893-list-marker-renumber-indent` | 有序列表 Enter 自动重排（9→10）后子项/孙项缩进同步，一次撤销还原 | full |
| 894 | `894-list-edit-continuity-dec05` | 首项正文起点 Enter 的容器感知空行与结构连续（顶层 / 引用 × 外层列表；分隔空白门控；连续拆分） | full |
| 895 | `895-list-marker-separator-dec05` | 有序空 marker 的分隔空白门控（无空格原文 / 首个空格触发 / 真列表离开恢复 / 精确落盘） | full |
| 896 | `896-grid-table-cell-enter-dec05` | grid 表格 cell 内 Enter 的同列下移（文档不变 / sentinel 精确落盘）与降级表源码换行对照 | full |
| 897 | `897-refine-harness-new-session-focus` | Harness 空态紧凑 tips 与显式新建会话后的 composer 焦点（真实键入 sentinel 不发送） | core |
| 898 | `898-external-vault-tab-navigation-dec06` | vault 外只读标签右键切换并定位——dirty 守卫、取消不切换、切换后目标行现身 | full |
| 899 | `899-unify-document-navigation-dec06` | 正文链接手势统一——普通点击当前标签、修饰键新标签、每标签 Back/Forward 与 dirty 退回 | full |
| 900 | `900-harness-steer-tool-loop` | 工具循环中注入：消息在下一轮首进入模型，排在全部调用项之后，本轮不产生中断 | core |
| 901 | `901-harness-steer-thinking` | thinking 中注入：思考块保留、消息在下一轮首进入模型、本轮不中断 | full |
| 902 | `902-harness-steer-approval` | 等待批准中注入：批准卡保持待决，决策后的下一轮首注入同一轮 | full |
| 903 | `903-harness-steer-stopping` | stopping 中注入：不撤销停止、本轮照常收口、收口后以该消息自动起新一轮 | full |
| 904 | `904-harness-steer-preempt` | 最后一轮打断式注入：流式中止、已产出保留并标「已按你的消息转向」、无 aborted 终态、同轮继续 | core |
| 905 | `905-harness-steer-race` | 竞态转新一轮：消息到达时本轮已结束，自动按普通发送起新一轮（不要求用户重发） | full |
| 906 | `906-harness-steer-then-stop` | 注入后停止：停止语义不变（已停止标注 + turn_aborted），收件箱项在收口后自动起新一轮 | full |
| 907 | `907-harness-steer-cancel` | 收件箱撤回：气泡消失、原文回填 composer、留存文件逐字节不变 | core |
| 908 | `908-harness-steer-preempt-with-tool-calls` | 带 tool call 的流式抢占：流式中止、调用项保留并合成配对输出、无悬空对、同轮继续 | core |
| 909 | `909-harness-steer-preempt-thinking-only` | 思考中被抢占但无正文：不挂「已按你的消息转向」标注、同轮继续 | core |
| 910 | `910-harness-restart-marks` | 重启恢复中断标注：steer 抢占的「已按你的消息转向」与停止的「已停止」在恢复面板上按留存 sidecar 还原到对应 assistant 行 | core |
| 911 | `911-harness-image-click-view` | harness 图片卡放大查看：transcript 缩略图单击开既有遮罩、Esc 后焦点回缩略图、@/× 不误触 | full |
| 912 | `912-harness-web-tavily-backend` | Web 后端 Tavily：设置面就地 Key、无 DeepSeek 条目、Ask 预览按后端呈现、拒绝零外发 | full |
| 913 | `913-harness-web-synthetic-backend-switch` | Web 合成桩成功链路：Tavily Search+Fetch 各一次，切 DeepSeek 后下一请求走 DeepSeek、Tavily 零新增 | full |
| 914 | `914-harness-anthropic-reasoning-roundtrip` | anthropic 思考块载荷（signature / redacted_thinking）经 mock 回合入队、留存、下一轮请求原样回放；cache 读写 usage 照既有口径留存 | full |
| 915 | `915-harness-anthropic-wire-stub` | anthropic_messages 方言端到端（本地桩端点）：思考块 + 并行工具往返、stop_reason 与 cache usage 留存、cache_control 被拒时的用户文案点名 prompt_cache | full |
| 916 | `916-harness-cli-run-stop` | cli_run 停止即时性：长命令在途点停止立即终止整个进程组、回合快速收口、工具行读命令 | full |
| 920 | `920-image-quote-jpeg` | 引用 JPEG 图片：.jpg 原样入库 + 卡片真实宽高 + 留存引用无 base64 | full |
| 930 | `930-vault-policy-deny-read-dec12` | vault 权限策略 · deny 目录后读取被拦、列表与搜索不出现、无内容泄露（change add-vault-permission-policy-dec12 task 5.1，mock provider） | full |
| 931 | `931-vault-policy-update-dec12` | vault 权限策略 · 经对话新增 deny：批准卡要素齐全 → 采纳后文件改变 → 下一次读取被拦（change add-vault-permission-policy-dec12 task 5.2，mock provider） | full |
| 932 | `932-vault-policy-invalid-fail-closed-dec12` | vault 权限策略 · 策略文件非法时拒绝发起新回合（错误行点名文件与第一处错误），改正后下一次发送恢复（change add-vault-permission-policy-dec12 task 1.3，mock provider） | full |
| 933 | `933-cli-run-sandbox-dec12` | cli_run 沙箱 · deny / 其他 vault 默认互不可见 / 策略文件与祖先目录不可改 / 授权后只读可见且对方 deny 仍拦 / 沙箱关闭提示（change add-cli-run-sandbox-dec12 tasks 3.2，mock provider） | full |
| 934 | `934-dwh-session-review-tier-dec12` | 数据仓库查询会话形态：review 档下十条 bash -lc 只读查询零次进入批准闸、零次调用审查模型；两条必审写入交审查模型（放行一条 / 拒绝一条）（change replace-permission-modes-with-review-tiers-dec12 tasks 6.2，mock provider + 本地桩） | full |
| 935 | `935-tier-boundary-actions-dec12` | 三档各一条越界动作（审查放行 / 问我 / 完全放开直接执行）与「审查 + 宽松」组合（change replace-permission-modes-with-review-tiers-dec12 tasks 6.3，mock provider） | full |
| 936 | `936-review-reject-ask-user-dec12` | 审查拒绝后 agent 带 ask_user 重发进入人的批准卡（change replace-permission-modes-with-review-tiers-dec12 tasks 6.4，mock provider） | full |
| 937 | `937-vault-allow-rule-dec12` | vault 命令规则 allow 免掉默认必审清单：review 档下 git push 命中 allow 规则直接执行、不送审（本地裸仓库作远端；change replace-permission-modes-with-review-tiers-dec12 tasks 6.1，mock provider） | full |
| 940 | `940-self-knowledge-cron-reminder` | Lumir 自身知识 · 提醒走 cron_task_create 不手搓系统调度：会话留存里零次 cli_run、常驻段带能力优先护栏、任务落盘（change add-harness-self-knowledge task 6.1，mock provider） | full |
| 941 | `941-self-knowledge-settings-font-size` | Lumir 自身知识 · 「把字号调到 18」走 settings_update：批准卡显示 15 → 18 与需重启提示，采纳后文件只改该键（change add-harness-self-knowledge task 6.1，mock provider） | full |
| 942 | `942-self-knowledge-protected-review-model` | Lumir 自身知识 · 请求换审查模型得到受保护拒绝：不弹批准卡、回执带理由与手工入口、配置文件逐字节不变（change add-harness-self-knowledge task 6.1，mock provider） | full |
| 943 | `943-cli-run-config-dir-denied-dec15` | cli_run 读 Lumir 配置目录被拒 · 严格 / 宽松两级下 cat 配置文件、cat 带标记文件、ls 配置目录都被沙箱拒绝，vault 内公开笔记作正对照（change protect-lumir-config-read，mock provider） | full |
| 944 | `944-skill-resources-dec16` | Skill 资源清单与按路径读取 · skill_load 回执带 base 与资源清单、按相对路径读到资源、越界路径被拒、内置 lumir 的 references 可读（change reorg-lumir-skill，mock provider） | full |
| 945 | `945-popup-pointer-cursor-dec16` | 浮层列表只有一个游标：指针真实移动接管游标，Enter 作用于指针所在行；键盘移动后静止指针不夺游标（大纲浮层；change popup-nav-pointer-cursor-dec16） | full |
| 946 | `946-harness-content-width-dec17` | Harness 阅读栏宽：modeline 浮层「Agent 单独设置」解绑写编辑器栏宽 / 键盘调宽 1100 / 重启两入口保持 / 取消勾选写 null 隐藏第二条 range | full |
| 990 | `990-partial-tree-deep-dec05` | 大文档恢复位置：部分语法树下缩进 / HTML 块公式不误装饰，树覆盖后合法公式收敛 | full |
| 991 | `991-partial-tree-top-dec05` | 大文档篇首：已覆盖的围栏内公式不误装饰，围栏外公式正常渲染 | full |
| 992 | `992-ime-undo-grouping-paragraph` | 探针——普通段落拼音提交后无空撤销步、Esc 恢复被替换词（单行/多行）、中文接拉丁、Chatterfly（dev-only，人工拼音） | evidence |
| 993 | `993-harness-plan-progress-dec16` | 计划工具 update_plan：模型调用成功落 JSONL、回合收尾后进展条收起（变体 A） | full |
| 994 | `994-harness-multisession-dec16` | 同 vault 多会话：A 待批时切到新会话 B 不报 busy、入口条只数非当前、点入口回 A 采纳、列表呈待批 | full |
| 1301 | `13b-toc-ctrl-g-dec11` | 大纲浮层的 ⌃G 与 Esc 同样关闭，键位提示补上 ⌃G（change propose-popup-nav-contract-dec11：Esc ≡ ⌃G） | full |
| 1302 | `1302-harness-session-picker-key` | ⌘⇧H 会话浮层：pane 未开先开 → 浮层列出历史会话 → 键盘 Enter 恢复；再按收起 | full |
| 1303 | `1303-session-pop-focus-style-dec16` | 会话浮层游标行与输入来源焦点框：鼠标关闭无框、键盘 Esc 关闭 1px currentColor、游标行 --sel + 内描边 | full |
| 1304 | `1304-harness-message-action-row-dec16` | 消息操作行在消息底部：终态才出现时间 + 复制（+ 最后一条用户消息的撤回），流式中无该轮操作行 | full |
| 1305 | `1305-harness-composer-expand-chip-dec17` | Harness 输入框展开 / 收起钮与底栏上下文标签：钮名随态翻转、草稿保持、标签随底栏在位 | full |
| 1306 | `1306-harness-round-single-block-dec17` | 一轮回复只有一个 Agent 块：正文 → 工具 → 正文按发生序，且只有一组操作行 | full |
| 1307 | `1307-workspace-tips-file-tree-dec17` | 使用小贴士：content pane 四条（含文件树 ⌘ B 与查看快捷键 ⌘ /）；Harness 空态同式三条（末位新建会话），无摘录到对话 | full |
| 1308 | `1308-in-file-replace-entry-dec19`<br>`1308b-in-file-replace-semantics-dec19`<br>`1308c-in-file-replace-readonly-ime-dec19` | 文件内替换入口（⌥⌘F / ⌘F）：两行面板、焦点与选区、状态保留<br>文件内替换语义：单次 / 全部替换、单事务撤销重做、dirty-保存链路、字面插入与大小写<br>文件内替换：只读防线（vault 外只读）与替换框 IME 合成序列 | full<br>full<br>full |
| 1309 | `1309-slim-chrome-tips-modeline-dec19` | 精简 chrome：tips 四条含查看快捷键 / modeline 只留总行数与图片读数 / 设置页界面语言 / 上下文标签去前缀与功能说明 | full |
| 1310 | `1310-blank-line-whitespace-markers-dec19` | 光标所在纯空白行的空格 / Tab 淡色标记（md 与 code、Backspace 3→2→1→0、非空选区、只读外部 code、light 主题字形色） | full |
| 1318 | `1318-pinned-tabs-dec19` | pin 标签——固定在最左、菜单 Pin/Unpin、批量关闭跳过 pin、单击树文件不替换 pin、⌘1 按显示顺序、重启恢复 pin 顺序（change add-pinned-tabs-dec19） | full |
| 1320 | `1320-readonly-click-after-image-probe-dec20` | 回归守卫：徽章图片行之后的点击落点（vault 内可编辑 + vault 外只读对照） | full |
| 1321 | `1321-cron-list-panel` | modeline cron 指示钮与任务面板 v2：面板结构、全部任务行内菜单的暂停 / 恢复写配置（change add-cron-task-visibility-dec20） | full |
| 1322 | `1322-cron-run-landing-report` | 运行结果回报落地位置：run_report_landing 进终态两处同源快照（运行记录 + 结果通知台账） | full |
| 1323 | `1323-review-output-invalid-dec21` | 审查模型输出不合格 → 批准卡明说「输出不合格」、留痕 failure=not_json_object 且不泄露原文、拒绝后笔记仍在（change harden-review-output-dec21 tasks 3.2，mock provider） | full |
| 1324 | `1324-cron-landing-click-result` | 点击结果通知直接落地：目标文件被打开、光标落在回报的第 5 行、零字节改动（change add-cron-run-landing-dec22） | bundle |
| 1325 | `1325-cron-landing-prompt-action` | 点击到点通知发起运行 → 终态提示 → 点「打开」后落地（notify-then-run；change add-cron-run-landing-dec22） | bundle |
| 1327 | `1327-reviewer-target-stub-dec22` | 审查目标显式指向合成桩 provider → 面板读数如实、下一次审查用该目标（change add-reviewer-selector-dec22 tasks 4.5，mock 会话 + 本地 anthropic 桩） | full |
| 1328 | `1328-reviewer-selector-dec22` | 设置面板「审查模型」区：悬空目标保留并标注、说明行常驻 AI 不能改、关闭面板不改写配置、下一次审查按回落执行（change add-reviewer-selector-dec22 tasks 4.2，mock provider） | full |
| 1329 | `1329-cron-hourly-trigger` | 小时级到点触发：错过多个应触发时刻只补最晚一个，该时刻不重复、更早时刻不回补（change add-cron-hourly-schedule-dec21） | full |
| 1330 | `1330-cron-hourly-register-seed` | 小时级注册种子：已过点注册写「最晚一个 ≤ 现在的应触发时刻」，切前台 / 重启都不补发（change add-cron-hourly-schedule-dec21） | full |
| 1331 | `1331-cron-hourly-token-usage` | 运行成本：运行记录带 token 用量，任务列表显示小时级调度摘要、每次用量与今日 token 求和（change add-cron-hourly-schedule-dec21） | full |
| 1332 | `1332-cron-simulated-tap` | 到点通知 → 模拟 tap → 点击链路落地（探针注入；全自动、无人工点击；change add-acceptance-tap-probe-dec23） | bundle |
| 1333 | `1333-cron-cross-vault-silent` | 跨 vault 后台运行（silent-run）：目标 vault B 未打开也照常在后台运行，不切换用户当前 vault A，A 的未保存内容不变（change add-cron-cross-vault-run-dec21） | full |
| 1334 | `1334-cron-cross-vault-run-notify` | 跨 vault 后台运行（run-then-notify）：到点静默运行、终态后投递结果通知，目标 vault B 未打开也照常，不切换用户当前 vault A（change add-cron-cross-vault-run-dec21） | bundle |
| 1335 | `1335-cron-cross-vault-unregistered` | 跨 vault 目标 vault 从未打开过：跳过 + 落诊断 + 面板一句人话，不写注册表、不写 last_fired（change add-cron-cross-vault-run-dec21 D2） | full |
| 1336 | `1336-cron-script-run-then-notify` | 脚本任务 run-then-notify：批准卡采纳后到点直接执行脚本（无会话、无模型），结果通知点击只打开任务列表、不重跑（tasks 7.1） | bundle |
| 1337 | `1337-cron-script-silent-run` | 脚本任务 silent-run：ask 档下到点静默执行，不进批准闸、不投通知、无会话（tasks 7.1） | full |
| 1338 | `1338-cron-script-fingerprint-reconfirm` | 脚本指纹不符：脚本被改动后拒绝运行（未发起、不写 last_fired、失败行带「看原因」），经重新确认后恢复（tasks 7.1） | full |
| 1339 | `1339-cron-script-write-out-of-scope` | 脚本越界写入：声明目录之外的 vault 目录写不进去，失败出现在「今天」时间线并显示被拒的 vault 相对路径（tasks 7.1） | full |
| 1340 | `1340-cron-script-hand-edit-net` | 授权不符：手改配置把 net_hosts 从 [] 改成 [x] 不能自授网络，运行被拒（approval_required_for_script），改回后恢复（tasks 7.1） | full |
| 1341 | `1341-cron-script-hand-edit-scope` | 授权不符：手改写目录扩大 / 解释器 / 参数各自触发 approval_required_for_script，改回已授权值后恢复（tasks 7.1） | full |
| 1342 | `1342-cron-script-narrow-no-reconfirm` | 纯收窄：缩写目录并关网络，宿主原子收窄并持久化授权记录，无需重新确认，重启后仍是收窄值（tasks 7.1） | full |
| 1343 | `1343-cron-script-narrow-then-widen` | 缩后再放大：已撤回的范围不能借旧值恢复，再放大被拒（approval_required_for_script）（tasks 7.1） | full |
| 1344 | `1344-cron-script-narrow-persist-fail` | 收窄持久化失败：授权记录无法原子落盘时不运行、授权记录保持原状（tasks 7.1） | full |
| 1345 | `1345-cron-script-net-loopback-outbound` | 网络档（本机回环）：net_hosts 非空时脚本可主动出站，连上本机回环桩（tasks 7.1） | full |
| 1346 | `1346-cron-script-net-loopback-offline` | 网络档（本机回环）：net_hosts 为空时网络关闭，脚本连不上本机回环桩（tasks 7.1） | full |
| 1347 | `1347-cron-script-write-outside-vault` | 脚本越界写入 vault 之外：失败行只显示「目标 vault 之外」，状态与界面都没有绝对路径（tasks 7.1） | full |
| 1348 | `1348-cron-script-write-protect-visible` | 脚本目录写保护：agent 写类工具改不了 .lumir/scripts/（policy_file_protected），读与 vault_list 照常可见（tasks 7.1 / 7.3 / 2.4 / 2.5） | full |
| 1349 | `1349-external-change-marks` | 外部改动标记——外部进程连改两次只标首尾差、下一处跳转、有标记时键入被拒并提示、看过了恢复可编辑、再改只标新处、后台标签出圈切过去消失、vault_patch 同样出标记（change add-external-change-marks-jan01） | full |
| 1350 | `1350-tree-follow-jan01` | 打开折叠目录里的文件时左栏自动跟随——两级祖先展开、目标行现身；切回标签时重新跟随 | full |
| 1355 | `1355-titlebar-slot-align` | 大窗口下 harness 段与分隔条对齐：近乎全屏、侧栏收起与展开三态截图 | full |
| 1360 | `1360-harness-at-path-jan01` | harness composer 的 @ 路径提及：键入 @ 弹出 vault 文件与目录候选，接受只插入路径文本（change add-harness-at-path-jan01） | full |
| 1370 | `1370-harness-new-session-key` | ⌘⇧N 新建 harness 会话：pane 未开先开、旧对话清空、焦点进 composer；默认不再切行号 | full |
| 1375 | `1375-gutter-menu-mark` | 行号 gutter 复制菜单开着时作用行换底色，Esc 关闭后恢复（code 模式，像素异色 / 同色） | full |
| 1380 | `1380-quote-disabled-external` | vault 外只读文件选中文字 → 摘录钮照样浮现但禁用（悬停与读屏名说明原因），点击不生成卡片、不开面板 | full |
| 1385 | `1385-slim-modeline-path-jan01` | modeline 左段只留大纲指示段：不显示文件路径、不显示「（未保存）」，未保存只看标签，当前文件看标签选中态 | full |
