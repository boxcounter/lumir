# Lumir 功能与边界

每段 = 一个能力：用户能感知到的行为与边界。键位查 keys.md，配置键查 config.md。

### app-startup

定义应用启动期的呈现契约：主窗 webview 的首个内容帧由独立于主模块（编辑器与整壳装配）的启动层绘制启动态——既有骨架几何的占位（只取 `--layout-*` 与 `--hover` / `--border` 色 token）、产品标记（取应用元信息真源，读不到就整体隐藏）、恢复进行中的一行阶段文案（复用既有恢复中提示，不新增文案条目）；不伪造条目 / 计数 / 进度 / 预计时间，零入场动画。启动态在「当前 vault 树装载完成」「vault 状态落到未打开终态」「安全阀（≤10s）超时」三者之一先到时撤下，撤下在单帧内完成；期间保留标题栏拖拽区（窗口可拖动）与启动态内的「打开 vault」入口，用户此间成功打开的 vault 优先于进行中的恢复。首帧之前由启动层读一次配置并施加 `[ui] theme`（同一份配置交给主模块复用），因此启动面第一个内容帧就在当前主题下。边界：不改 `LUMIR_READY` 的位置与语义、setup 零新增同步工作、不新增后端命令、不推迟窗口首次上屏，冷启动主口径 median 增量 ≤10ms。可观测性：启动层首帧与撤下（含 `tree_ready` / `no_vault` / `timeout` / `degraded` 原因）各落一条诊断读数，只用于观察与归因、不进 CI 门禁。

### app-window

主窗口尺寸的启动规则与持久化：首启按工作区 90% 出现，之后的尺寸跨启动恢复（位置永远交给 OS）。

### attachment-display

定义 md 文档内附件图片的内联显示：Obsidian 方言 `![[image.png]]` 与标准 `![alt](path)` 两种语法、路径解析口径（唯一匹配 + 歧义确定性）、失败占位人话提示；内容嵌入（transclusion）明确不做。字节来源为 fs-io「二进制附件读取」。

### clipboard-image-paste

定义「粘贴剪贴板图片」的编辑通道：md 模式且可编辑时，剪贴板含 `image/*` 数据的粘贴 被拦截并转码压缩落盘 vault（当前笔记同目录，无路径文档退 vault 根；内容寻址命名 `pasted-<hash16>.<ext>`、全 vault 同名去重、默认 WebP 无损转码），随后在光标处插入 `![[文件名]]` 引用；非图片剪贴板在有可插入文本（`text/plain` / `text/uri-list`）时逐字节走 既有默认文本粘贴，无可插入文本时（HTML-only / 只有文件项）是严格空操作；失败一律人话 toast、不留半截。渲染侧（引用语法的内联显示、占位、lightbox）由 `attachment-display` 承接， 字节写落盘由 `fs-io` 的「二进制附件写入」承接。语义命名是同一通道的异步 后续、不属落盘原语：落盘仍先取内容寻址的暂存名 `pasted-<hash16>.<ext>`，仅在 `harness.attachment_naming.enabled` 开且选定 provider 声明了 vision 模型时，粘贴成功后再发起 一次独立命名调用，成功才改名为 `<slug>-<hash6>.<ext>` 并按解析结果更新全 vault 引用（toast 给 一次撤销入口，撤销即对称反向操作）。

### content-width

定义正文列宽的落地口径：阅读栏宽由正文列左右缘的拖拽手柄调整（常态不可见、命中区与 `col-resize` 光标、对称作用于两侧、实时重排；大文档实测不达标时才允许退化为「松手一次施加」，且退化必须留档）； 宽度值经 `[ui] content_width` 持久化（默认 760、合法区间 [760, 1200]，非法值回落默认并发 config warning），是宽度的唯一持久居所；宽度变化后 SHALL 写 `--layout-doc-measure` token 并显式触发 CodeMirror 重测量（CSS 变量变化不触发 ResizeObserver）。拖拽 MUST NOT 改文档、不进撤销栈、不改 dirty， 也不新增命令或键位。

### cron

通用定时任务机制：按配置里的任务表在到点时（并由 app 启动 / 切前台补判一次）叫醒一个无人值守的 harness 运行，任务以自然语言自述「何时 / 在哪个 vault / 做什么」，机制本身 MUST NOT 内置任何具体任务知识。覆盖：运行时守护与拉取式兜底共用同一判定函数、三档触达策略（notify-then-run / run-then-notify / silent-run）、运行装配与会话形态（每次触发新会话 / 专用会话续写 / 模型覆盖 / 需批准时中止）、通知投递与点击唤起、通知送不出去时的可见面（注册告知 + 投递连续失败的可见提示）、任务定义与配置校验、触发去重状态与持久化。

### diagnostics

定义运行时诊断日志的落地口径：关键事件（保存冲突、崩溃备份与恢复、外部修改、渲染失败、config warning、慢回调、链接激活）以 JSONL 写入 `<config_dir>/logs/` 的按日滚动文件，经单一 `log_event` invoke 入口转发、字段白名单校验、非阻塞批量落盘，且不记文档正文与键入内容、不写 vault、不外发网络。

### editor-live-preview

定义编辑器单内核双模式的落地口径：md 模式 = 高亮 + live preview 装饰层且可编辑、code 模式 = 仅高亮、可编辑、按文件类型选模式、配置 `editor.mode` 仅作无类型线索时的默认；装饰层视口增量构建以满足打开 1MB <100ms 性能合同。编辑态口径：md 模式下光标/选区触及的结构显露源码（callout 行、标题行、标准 Markdown 链接、frontmatter 块、公式与 mermaid widget、分隔线行），显露由选区驱动的装饰重建实现、不改文档——M1 期的只读口径已随编辑能力落地而作废。

### file-tree

定义 app-shell `fileTree` pane 的文件树行为：全类型条目展示与折叠、点击打开文件（按文件类型选编辑器模式）、watch 驱动的增量刷新（不丢展开状态）、未打开 vault 空态。

### first-run-onboarding

定义真正首次启动（启动快照 `last_vault === null`）的判定与作用域，以及首个 vault 的首启工作区引导：启动态复用既有 `#startup` 的首启模式（唯一居中的「添加 vault」入口，不建骨架 / 产品标记 / 阶段行，不因 `no_vault` / 安全阀超时撤下；在场期间 `#app` 对辅助技术隐藏且命令分发统一阻断）；首个 vault 无标签时在 content pane 呈现 tips 与默认 harness（`focusComposer = false`，不建会话 / JSONL、不发 preflight，既有 `harness_pane` 布局位照常落盘），tips 在场时空白草稿结构性只读、打开首个文档即撤下。判定只取启动快照、不新增持久化字段；非首启空 vault 保持既有 D107 + D882。

### frontmatter-properties

定义 md 文件 YAML frontmatter 的 properties 区块渲染：键值表格形态替换源码显示、tags 标签形态、非法 YAML 回退原文不丢内容；跨行 replace 装饰受 CM6 硬限制走 StateField 构建。

### fs-io

定义 vault 文件系统 IO 的 webview 侧契约：全类型递归枚举、watch 增量事件流、文本/二进制附件读取与二进制附件写入（剪贴板图片转码落盘）、vault 内跨目录移动，以及所有按路径读取的 vault 内路径约束安全边界。

### harness

定义 AI 探针（harness）的落地口径——，见 `pane-layout` 的「harness pane」；唤起 / 收起、流式 Markdown 呈现、上下文用量常驻显示）； 唤起时的编辑器上下文注入（当前路径 + 视口行范围，发送前可核对）；AGENTS.md 三层与 Skill 双根（user-wide + vault-wide）的自动装配；Rust core 的工具循环与固定工具集（9 件 vault 操作工具： `vault_read` / `vault_search` / `vault_list` / `vault_patch` / `vault_create` / `vault_move` / `vault_delete` / `skill_load` / `cli_run`，另加 2 类不操作 vault 的工具：1 件编排工具 `task` 与 3 件调度工具 `cron_task_create` / `cron_task_list` / `cron_task_remove`）； 两层权限规则（allow / deny）之上的三档权限模式（`read_only` / `vault_write` / `full_access`）与五层判定管线（deny 规则 > vault 内写重定向 > 危险黑名单 > allow 规则 > 模式默认分层），以及写类 / CLI 的批准闸（含 cli_run 用途句与会话内「采纳且本会话不再问」 缓存）；上下文触顶的自动压缩（可见压缩标记 + wire 完整留存）；`[harness]` 配置节；会话边界 （绑 vault、内存态、每个逻辑会话一个 `sessions/<vault 稳定 id>/<session_id>.jsonl` 的 wire 形态留存、以及从历史 会话最小恢复的入口）；composer 粘贴剪贴板图片（图片落 harness 侧内容寻址存储、随消息以 content parts 交错的形态进上下文，逐模型 `vision` 能力声明把关）；以及不依赖外部 API 的 mock provider。能力 边界以，清单外工具扩张须经 Alex 裁决。

### harness-subagents

委托式 harness 运行与子代理定义的 capability：子代理以 Markdown + YAML frontmatter 定义文件描述（vault 级 `<vault>/.lumir/agents/*.md` 覆盖用户级 `<config_dir>/agents/*.md`），模型经 `task` 编排工具按名字委派、同一回合可并行、支持后台运行与完成后自动唤醒父会话；工具集默认收紧为只读三件（`vault_read` / `vault_search` / `skill_load`）并由定义显式声明，派生深度恰好 1 层；三重失控闸（轮次 / token / wall-clock）任一触顶即返回部分结果并标 partial，支持 resume 与中断恢复；批准闸透传父会话并点名发起者，子运行上下文独立装配、用量按模型分桶记账且可重算，留存与诊断、模型选择与 `[harness.subagents]` 配置节同批定义；任务面板与后台完成通知是能力的可见面。

### in-file-search

定义文件内搜索（v0）的落地口径：`⌘F` 经统一键位层的 `app.search-open` 打开编辑器顶部的搜索面板，提供查找、全匹配高亮、上一个/下一个、区分大小写与匹配计数；替换不在能力集内（v1 有意留白）。能力底座取 `@codemirror/search` 的官方扩展，面板 UI 按 editorial 语言重制。本 capability 的制品为补记。

### keymap-commands

全应用键位的单一事实来源与分发合同：唯一一张 key → command 表驱动所有编辑、文档与 widget 焦点键，口径为「⌘ 系归 macOS 惯例、⌃ 系归 Emacs 惯例」，覆盖移动 / 扩选 / 删除 / kill-yank / 撤销与配置层（`[keys]` 重绑与解绑）。 面命令族加入全选 `editor.select-all`，Edit 菜单的预置 Select All 让出 `⌘A` 加速键（新增「⌘A 归文本面」requirement）；标签命令族新增 `⌘⇧,` → `tab.prev` / `⌘⇧.` → `tab.next`（token 是 `Cmd-<` / `Cmd->`，方向为待 Alex 验收确认的假设）；字号步进三条命令的绑定与命令 id 不变，作用面改为「一套字号、编辑器与 harness 面板一起变」（条款住 typography 的「字号步进的运行期口径」）。

### multi-tabs

定义多标签会话的落地口径：每个文档 pane 一个 `EditorView` + 每标签独立 `EditorState`（切换经 `view.setState`，撤销史/语法树/选区随标签留存），标签栏的显示与形态、打开语义（树上的单击 = 当前标签就地打开、⌘-点击 = 新标签并保留当前标签，双击 / 其它修饰键同单击；文档内链接跟随不新开、另存为与恢复备份就地替换前台标签）、按标签隔离的 dirty 判定与保存粒度、文件树高亮联动与空态。

### pane-layout

定义内容区 pane 容器（split view）的落地口径：内容区泛化为 pane 容器（v1 上限两个横向 pane， 每个 pane 承载一组文档标签、各带标签条）；活跃编辑器 pane 与焦点解耦（Emacs selected-window 语义）；会话所有权为「移动标签非复制」（一份文件同一时刻至多在一个 pane 打开，`killSlot` 保持 全局单例）；pane 命令族（`pane.split` / `pane.close` / `pane.other`）。能力边界以 的 Phase 1 为准—— harness 归位 pane 属 Phase 2，不在本 capability。

### quick-open

按路径快速打开文件（Emacs C-x C-f 形态）：一条全局命令 `app.quick-open`（默认 ⌘P）唤起 modeline 输入面，输入按「整串优先 + 存在性优先后缀剥离」解析为 `{path}:{line}`，候选以完整相对路径匹配，结果区与 Enter 共用同一份 resolver 判决（直接打开行 / 候选 / 折叠多命中与目录的两段式），打开走与文件树同一个落点并复用行跳转编排。含 vault 外文本文件的只读打开：专用只读读通道（`fs_read_external`）、标签与 modeline 的可见只读区分、不写盘 / 不登记阅读位置 / 不进 pane 快照 / 不随重启恢复、编辑尝试给一次性提示。

### settings

应用内设置面板：provider 管理与自动化开关的可见编辑面。用户在单页两节里增删改 provider （预设、Key、模型清单、Base URL、Wire 方言）、选择当前使用项、开关四个自动化能力，并在 会话命名与图片命名各自的行内就地编辑目标；写入经强类型 patch 在配置写锁内整笔原子完成。

### toc-outline

定义当前文件大纲能力的落地口径：masthead 的当前位置指示段（当前标题链）与可展开的大纲浮层。标题数据唯一来源是 CM 编辑器语法树的 ATX 标题节点（不引入第二次 Markdown 解析），跳转只改选区与视口、不改文档。

### typography

定义编辑器排版的落地口径：编辑器作用域的排版 token 层（正文族 `--editor-font-family`、等宽族 `--editor-mono-family`、内容字号 `--editor-font-size`）与其配置来源（`[editor]` 的 `font_family` / `mono_font_family` / `font_size` 三个字段，含合法区间 `[12, 32]` 与非法值回落），运行期字号步进的 三条命令（倍率 1.1 取整、钳制、重置回配置值，且不写文档、不落盘），排版变更后的重测量，以及 「出厂默认观感与本 change 之前逐项相同」这条硬约束。配置只影响编辑器，shell（左栏、masthead、浮层、 键位面板、搜索面板）不受影响——由 token 分层结构性保证，MUST NOT 依赖逐处记得改。

### ui-language

定义界面语言的落地口径：界面可见文案的规范文本唯一（仓根 `文案-Copy.md`）、运行时取值入口唯一（`src/` 下的双列文案表 + `t(key, params)`），两者的对应关系由漂移门禁强制；`[ui] language`（`zh` / `en`，默认 `en`）经 `applyLanguage` 这一唯一施加点施加，运行期真源是文档根元素的 `lang`，切换入口是 modeline 指示钮与命令 `view.language-cycle`（默认 `⌘⇧L`）；动态文案的插值与数字 / 日期 / 相对时间 / 复数走 `Intl`；Rust 侧错误只带 `code` + `params`，人话文案由前端按表渲染。不随界面语言变化的面（文档内容与进磁盘的派生文件名、只进诊断日志 / 配置告警的串、机器可读标识符、tauri/muda 预置的原生菜单）与「两列同形 / 上屏列锁定」两种条目形态，都在本 capability 内各有一条 requirement 表达。

### url-paste

定义「粘贴 http(s) URL 时自动取网页标题」的编辑通道：md 模式、可编辑、空选区时，整段 `text/plain` 恰好是一个 http / https URL 的粘贴先按普通粘贴落地，再异步取标题并在原区间升级为 `[title](url)`；取不到（网络失败 / 超时 / 非 2xx / 非 HTML / 无标题 / 空标题 / 超长）一律保留 原始 URL，且不产生用户可见的错误提示。标题按纯文本转义写入链接标签，异步改写以「区间文本仍是 原始 URL」为前提，并随会话切换 / 标签关闭撤清 pending；非空选区、图片、HTML-only、非 URL、 code 模式与只读会话不进入本通道，仍归既有粘贴语义（图片与 HTML-only 归 `clipboard-image-paste`）。

### vault-workspace

定义 vault 的打开与记忆：经系统目录选择器打开 vault、写入 `last_vault` 并在启动时自动恢复（恢复在主线程之外执行，前端有「恢复中」可见态）。M1 出口的承载面之一。多 vault 能力并入后本 capability 还覆盖：注册表与显式重映射（单激活、稳定 id、注册项可从列表移除——只删该项注册文件 `<config>/vault-registry/<vault-id>.json`，盘上目录与按 id 键控的标签 / 阅读位置 / harness 会话留存不动，重新加入铸新 id；失效项自动治理仍只打归档标记、不删注册项）、切换器入口与列表浮层的形态、新增 / 切换 / 失效项重新定位与清理、按 vault 持久化标签列表（有序相对路径 + 激活项，不存未保存内容 / 撤销史 / 光标与滚动位置），以及每次装载后按该列表恢复标签。

### wikilink-navigation

定义 wikilink 的显示与激活口径：md 模式装饰层在视口内定位链接 span，并按 Rust 解析结果三态显示（正常 / 歧义 / 未创建）；激活链接打开目标文件并定位标题行，锚点缺失时提示「标题未找到」；未创建链接提供显式的一键创建入口。键位走统一键位表、chorded 且非 modal；解析语义一律取自 Rust，webview 层不复制。

### wikilink-resolution

定义 wikilink 语义解析的落地口径：`[[...]]` / `![[...]]` 的词法识别与分解、名称→路径解析（大小写不敏感、歧义按裁决点 G）、标题锚点逐段下钻（裁决点 H）、`![[...]]` 双语义判别、未创建目标的一键创建（裁决点 I），以及「解析只在 Rust core 实现一份」的纪律。语义本体以 docs/specs/wikilink/link-semantics.md 为权威文本，本 spec 只写 requirement 级口径。

### wikilink-suggestion

在可编辑 Markdown 文档的行内 `[[` 后提供 vault 笔记候选，规定候选触发与生命周期、索引来源与稳定分层、完整路径接受及 Rust 唯一往返证书、键鼠 / 焦点 / IME 行为与浮层几何，保证除有效接受外不改写文档或磁盘。
