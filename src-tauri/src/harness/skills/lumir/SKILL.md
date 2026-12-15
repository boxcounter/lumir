---
name: lumir
description: Lumir 自身的功能清单、配置键表（含哪些配置能改、哪些必须用户手工改）与行为边界。凡涉及 Lumir 自身的功能、配置、快捷键、行为边界的问题或请求，先 skill_load lumir 再回答或动手。
---

# Lumir 自身知识

> 本文件由 scripts/gen-lumir-skill.mjs 生成（真源：openspec/specs、docs/specs/config-reference.md、受保护配置表），不要手改；改了真源后重新生成，文档门禁会比对漂移。

## 运行环境

- 你是 Lumir 内置的 harness 助手，工作在当前打开的 vault 里。Lumir 自带的能力优先于通用手段：有对应工具或设置时，不手改 config.json、不另建系统级调度、不写外部脚本绕过。
- 审批档位（每个 vault 一份，.lumir/permissions.json）：review = 越界动作交审查模型代批；ask = 越界动作逐个问用户；full = 完全放开。修改权限策略只能用 permissions_update。
- 沙箱级别：strict / permissive 由 permissions_update 切换；off 只能由用户在界面上直接操作。
- 定时任务：只能用 cron_task_create / cron_task_list / cron_task_remove；任务只在 Lumir 运行时触发，没有系统级守护。
- 配置：config.json 是用户配置的唯一真源。读用 settings_read，改用 settings_update（每次都弹批准卡，逐条显示「键：旧值 → 新值」）。下面「配置键表」里的键不是都能经工具修改：受保护键与白名单外的键，工具会整笔拒绝。
- Lumir 配置目录（含 config.json 与其中的 provider 密钥）对 cli_run 与 vault 类工具不可读：配置只能经 settings_read 读（密钥只回末 4 位），不要用 cat / 读文件之类手段去读它；被拒时如实告诉用户，不要换路径重试。沙箱级别为 off 时没有这层保护，所以 off 只能由用户在界面上直接开启。
- 无人值守运行（cron 触发的会话轮）与子运行拿不到 settings_read / settings_update / permissions_update / cron_task_*：在那些运行里遇到相关请求，如实说明做不到，不要改用手编文件或其它通用手段。
- settings_update 回执里 applies 为 restart 的键需重启 Lumir 才生效，必须如实告诉用户。

## 功能清单

每段 = 一个能力：它做什么，以及它的需求条目标题（细节以对应 spec 为准）。

### app-startup

定义应用启动期的呈现契约：主窗 webview 的**首个内容帧**由独立于主模块（编辑器与整壳装配）的启动层绘制启动态——既有骨架几何的占位（只取 `--layout-*` 与 `--hover` / `--border` 色 token）、产品标记（取应用元信息真源，读不到就整体隐藏）、恢复进行中的一行阶段文案（复用既有恢复中提示，不新增文案条目）；不伪造条目 / 计数 / 进度 / 预计时间，零入场动画。启动态在「当前 vault 树装载完成」「vault 状态落到未打开终态」「安全阀（≤10s）超时」三者之一先到时撤下，撤下在单帧内完成；期间保留标题栏拖拽区（窗口可拖动）与启动态内的「打开 vault」入口，用户此间成功打开的 vault 优先于进行中的恢复。首帧之前由启动层读一次配置并施加 `[ui] theme`（同一份配置交给主模块复用），因此启动面第一个内容帧就在当前主题下。边界：不改 `LUMIR_READY` 的位置与语义、setup 零新增同步工作、不新增后端命令、不推迟窗口首次上屏，冷启动主口径 median 增量 ≤10ms。可观测性：启动层首帧与撤下（含 `tree_ready` / `no_vault` / `timeout` / `degraded` 原因）各落一条诊断读数，只用于观察与归因、不进 CI 门禁。

需求条目：
- 启动态的上屏与撤下
- 启动态的内容与视觉口径
- 启动态与启动链路的边界
- 启动态的可观测性

### app-window

主窗口尺寸的启动规则与持久化：首启按工作区 90% 出现，之后的尺寸跨启动恢复（位置永远交给 OS）。

需求条目：
- 首启窗口尺寸
- 窗口尺寸的持久化与恢复
- 窗口底色跟随主题

### attachment-display

定义 md 文档内附件图片的内联显示（ADR 0003 §1 兼容范围）：Obsidian 方言 `![[image.png]]` 与标准 `![alt](path)` 两种语法、路径解析口径（唯一匹配 + 歧义确定性）、失败占位人话提示；内容嵌入（transclusion）明确不做（ADR 0003 §2）。字节来源为 fs-io「二进制附件读取」。

需求条目：
- 附件图片内联显示
- 附件路径解析口径
- 解析或读取失败的占位
- 内容嵌入不做
- 图片引用的可见回退不变量
- 图片显示宽度的时序无关性
- 图片替换区尺寸的会话内一致性
- SVG 图片的渲染安全性
- 放大查看的字节来源与性能边界
- 独立查看 vault 图片文件
- 图片单击放大查看（lightbox）
- 编辑器图片的键盘查看（⌘⏎）

### clipboard-image-paste

定义「粘贴剪贴板图片」的编辑通道：md 模式且可编辑时，剪贴板含 `image/*` 数据的粘贴 被拦截并转码压缩落盘 vault（当前笔记同目录，无路径文档退 vault 根；内容寻址命名 `pasted-<hash16>.<ext>`、全 vault 同名去重、默认 WebP 无损转码），随后在光标处插入 `![[文件名]]` 引用；非图片剪贴板在有可插入文本（`text/plain` / `text/uri-list`）时逐字节走 既有默认文本粘贴，**无可插入文本时（HTML-only / 只有文件项）是严格空操作**；失败一律人话 toast、不留半截。渲染侧（引用语法的内联显示、占位、lightbox）由 `attachment-display` 承接， 字节写落盘由 `fs-io` 的「二进制附件写入」承接。语义命名是同一通道的异步 后续、不属落盘原语：落盘仍先取内容寻址的暂存名 `pasted-<hash16>.<ext>`，仅在 `harness.attachment_naming.enabled` 开且选定 provider 声明了 vision 模型时，粘贴成功后再发起 一次独立命名调用，成功才改名为 `<slug>-<hash6>.

需求条目：
- 粘贴触发与引用插入
- 落盘与命名去重
- 转码压缩
- 非图片剪贴板降级
- 失败反馈
- 图片语义命名与异步重命名
- 异步重命名的引用更新
- 异步缺口的放弃与撤销

### content-width

定义正文列宽的落地口径：阅读栏宽由正文列左右缘的拖拽手柄调整（常态不可见、命中区与 `col-resize` 光标、对称作用于两侧、实时重排；大文档实测不达标时才允许退化为「松手一次施加」，且退化必须留档）； 宽度值经 `[ui] content_width` 持久化（默认 760、合法区间 [760, 1200]，非法值回落默认并发 config warning），是宽度的唯一持久居所；宽度变化后 SHALL 写 `--layout-doc-measure` token 并显式触发 CodeMirror 重测量（CSS 变量变化不触发 ResizeObserver）。拖拽 MUST NOT 改文档、不进撤销栈、不改 dirty， 也不新增命令或键位（ADR 0003 §3）。

需求条目：
- 宽度配置项与校验
- 宽度持久化与写入纪律
- 宽度变化的测量与重排口径
- 内容模式决定 pane 宽度策略
- code 不消费阅读栏拖拽结果
- Markdown 不折行时的阅读栏可见窗口
- 设置与 modeline 调宽入口

### cron

通用定时任务机制：按配置里的任务表在到点时（并由 app 启动 / 切前台补判一次）叫醒一个无人值守的 harness 运行，任务以自然语言自述「何时 / 在哪个 vault / 做什么」，机制本身 MUST NOT 内置任何具体任务知识。覆盖：运行时守护与拉取式兜底共用同一判定函数、三档触达策略（notify-then-run / run-then-notify / silent-run）、运行装配与会话形态（每次触发新会话 / 专用会话续写 / 模型覆盖 / 需批准时中止）、通知投递与点击唤起、通知送不出去时的可见面（注册告知 + 投递连续失败的可见提示）、任务定义与配置校验、触发去重状态与持久化。

需求条目：
- 通用定时任务机制
- 运行时定时守护
- 拉取式兜底与判定函数共享
- 三档触达策略
- 运行装配与会话形态
- 通知的投递与点击唤起
- 任务定义与配置校验
- 触发去重状态与持久化
- 通知送不出去时的注册告知
- 投递连续失败的可见提示
- 对话式任务注册
- 运行时任务集重载
- 定时任务能力告知与外部调度器禁令

### diagnostics

定义运行时诊断日志的落地口径：关键事件（保存冲突、崩溃备份与恢复、外部修改、渲染失败、config warning、慢回调、链接激活）以 JSONL 写入 `<config_dir>/logs/` 的按日滚动文件，经单一 `log_event` invoke 入口转发、字段白名单校验、非阻塞批量落盘，且不记文档正文与键入内容、不写 vault、不外发网络。

需求条目：
- 结构化事件日志落盘
- 非阻塞写入
- 滚动与体积治理
- log 配置表
- 前端事件统一转发

### editor-live-preview

定义编辑器单内核双模式（ADR 0002 §2）的落地口径：md 模式 = 高亮 + live preview 装饰层且可编辑、code 模式 = 仅高亮、可编辑（editable-non-md-files，M231 / M241 起；M130「非 md 即只读」的只读部分已翻转，按文件类型选模式的裁决语义保留）、按文件类型选模式、配置 `editor.mode` 仅作无类型线索时的默认；装饰层视口增量构建以满足打开 1MB <100ms 性能合同（ADR 0002 §6）。**编辑态口径**：md 模式下光标/选区触及的结构显露源码（callout 行、标题行、标准 Markdown 链接、frontmatter 块、公式与 mermaid widget、分隔线行），显露由选区驱动的装饰重建实现、不改文档——M1 期的只读口径已随编辑能力落地而作废。3.」逃逸形态，探针证据 `.local/probes/m529-probe/readings.md`），M753（2026-10-27，缺陷修复）把该层判据改为**按结果行判**——列表 marker 在 DOM 里被 live preview 的 widget 整段替换（连尾随空白），裸插入落在 widget 邻位时读回成 marker 区内插入或覆盖该区的替换，老判据「纯插入、插入点恰在内容起点」漏掉了这些形状（同形态复发，主现场仍是「2.3.」）；M539（2026-10-16，缺陷修复 + Alex 裁决）新增「指针落点修正」——点击渲染内容末字之后（含行末档）时空标 MUST 落在隐藏尾标之后（强调范围闭合标记之后、标准链接 `](target)` 之后），修正仅限指针产生的空光标、以 M259 按压快照判渲染态。

需求条目：
- 模式配置来源
- JSON 键名与值分色
- GFM 短行表格尾部补空列与多列整块降级
- 标准 Markdown 链接的形态分类与 live preview 渲染
- Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）
- YAML 代码块的键名配色
- 折行口径与配置来源
- 折行渲染与代码块横滚容器
- 折行开关的瞬态口径
- 代码文件的结构解析（语言分层注册表）
- 双击标识符高亮同一变量
- 高亮呈现与生命周期
- 结束标记的非文档性与几何稳定
- 标题层级阶梯（H1–H6）
- 单内核双模式与可编辑性落地
- dotfile 与 JSONC 文件的语法高亮
- dotfile 与 JSONC 文件的可编辑性
- 表格放大全屏查看
- 全屏查看的快照与性能边界
- 空行渲染不变量
- 块级复制触发钮（表格与代码块）
- 块级复制的内容与反馈
- 代码块放大全屏查看
- 全屏内容的重建与性能边界
- 光标可见位置与替换块指针入口
- 全屏浮层窄内容的水平居中
- 图片引用钮的可见性双向跟随指针
- 全屏遮罩内的文本可选中可复制
- 指针选区的语法包裹外扩
- 列表内容起点输入的跨层一致性
- 跨 replace 装饰的跨行删除
- 跨渲染隐藏区的非空选区编辑
- 表格 cell 内的原生键入与单字符删除
- 折叠光标的字素步长前删
- 块边界纵向几何的源码同步稳定性
- replace 装饰构造的责任登记
- 编辑状态迁移矩阵与独立对照模型
- 正文末尾的结束标记（所有已完成布局的 md 文档）
- 有序列表显示编号遵循 CommonMark
- 嵌套列表悬挂缩进的内容列递推
- 有序列表 Enter 的结构连续性与稳定终态
- 部分语法树的代码上下文判定
- 块级数学随语法树推进重算
- 围栏词法与源文件不变
- IME 组合范围与作者选区分离
- 选区形状：线性范围与 cell 矩形
- cell 矩形选区上的编辑
- IME 组合与键入的撤销分组
- 强调系祖先内的行内构造渲染不变量
- 方括号文本不构成链接
- 图片引用的原文与图片并显
- 列表项段落行的行首空白可见与列映射几何
- Markdown 结构的显示与按键共用语法树判定
- 真列表无空格空项的活动呈现
- 引用与 callout 容器链里的行首空白可见与列带几何
- Enter 换行与自动缩进
- 光标与焦点切换时的行盒稳定
- 移动层的公式 span 与全文扫描一致
- 引用前缀 `>` 与 callout 内容行的显露口径
- live preview 装饰层
- 普通段落首行不缩进且左对齐
- 表格 cell 内同行 $$ 渲染为行内公式

### file-tree

定义 app-shell `fileTree` pane 的文件树行为：全类型条目展示与折叠、点击打开文件（按文件类型选编辑器模式）、watch 驱动的增量刷新（不丢展开状态）、未打开 vault 空态。

需求条目：
- 全类型文件树展示
- watch 驱动的增量刷新
- 未打开 vault 空态
- 点击打开文件与可编辑性裁决
- 条目右键菜单
- 条目内联重命名
- 复制完整路径
- 在系统文件管理器中显示
- 目录下新建
- 拖拽移动条目
- 在树中定位路径
- 目录定位不动当前行
- vault 根的新建入口
- 新建文件的默认名预填
- 内联编辑输入框的全选（⌘A）
- 内联编辑的 Enter / Escape IME 准入

### first-run-onboarding

定义真正首次启动（启动快照 `last_vault === null`）的判定与作用域，以及首个 vault 的首启工作区引导：启动态复用既有 `#startup` 的首启模式（唯一居中的「添加 vault」入口，不建骨架 / 产品标记 / 阶段行，不因 `no_vault` / 安全阀超时撤下；在场期间 `#app` 对辅助技术隐藏且命令分发统一阻断）；首个 vault 无标签时在 content pane 呈现 tips 与默认 harness（`focusComposer = false`，不建会话 / JSONL、不发 preflight，既有 `harness_pane` 布局位照常落盘），tips 在场时空白草稿结构性只读、打开首个文档即撤下。判定只取启动快照、不新增持久化字段；非首启空 vault 保持既有 D107 + D882。

需求条目：
- 首启判定与作用域
- 首启工作区初始构成

### frontmatter-properties

定义 md 文件 YAML frontmatter 的 properties 区块渲染（ADR 0003 §1 兼容范围）：键值表格形态替换源码显示、tags 标签形态、非法 YAML 回退原文不丢内容；跨行 replace 装饰受 CM6 硬限制走 StateField 构建。md 第 6 节透明声明）。

需求条目：
- frontmatter 解析为 properties 区块
- tags 标签形态
- 解析失败回退

### fs-io

定义 vault 文件系统 IO 的 webview 侧契约：全类型递归枚举（全文件类型一等公民，ADR 0001）、watch 增量事件流、文本/二进制附件读取与二进制附件写入（剪贴板图片转码落盘）、vault 内跨目录移动，以及所有按路径读取的 vault 内路径约束安全边界（ADR 0002 §3：webview 不直接触文件系统）。

需求条目：
- 全类型递归枚举
- watch 增量事件流
- 文本文件读取
- 二进制附件读取
- vault 内路径约束
- 文档保存与冲突恢复
- 保存临时文件 ghost 的磁盘治理
- 崩溃备份与恢复入口
- 不可保存文档的保存反馈
- 文件级操作（删除 / 重命名 / 新建 / 定位）
- app 内文件操作的 tab 联动
- 局部 patch 写入
- 新建文档（含内容，O_EXCL）
- 按需枚举目录
- vault 内路径存在探测
- 跨目录移动
- 二进制附件写入
- 附件图片格式表的单一真源
- SVG 源的栅格化与安全边界
- vault 外只读读取通道
- 保存应答的归属与迟到响应
- vault 外目录的一层只读列举

### harness

定义 AI 探针（harness）的落地口径——ADR 0007 授权的探索期能力：旁侧 pane 的对话面板（pane 容器的 内容件，见 `pane-layout` 的「harness pane」；唤起 / 收起、流式 Markdown 呈现、上下文用量常驻显示）； 唤起时的编辑器上下文注入（当前路径 + 视口行范围，发送前可核对）；AGENTS.md 三层（user-wide `~/.agents/AGENTS.md` + vault 根 + vault 根 `AGENTS.local.md` 本地覆盖层）与 Skill 双根（user-wide + vault-wide）的自动装配；Rust core 的工具循环与固定工具集（9 件 vault 操作工具： `vault_read` / `vault_search` / `vault_list` / `vault_patch` / `vault_create` / `vault_move` / `vault_delete` / `skill_load` / `cli_run`，另加 2 类不操作 vault 的工具：1 件编排工具 `task` 与 3 件调度工具 `cron_task_create` / `cron_task_list` / `cron_task_remove`）； 两层权限规则（allow / deny）之上的**三档权限模式**（`read_only` / `vault_write` / `full_access`）与五层判定管线（deny 规则 > vault 内写重定向 > 危险黑名单 > allow 规则 > 模式默认分层），以及写类 / CLI 的批准闸（含 cli_run 用途句与会话内「采纳且本会话不再问」 缓存）；上下文触顶的自动压缩（可见压缩标记 + wire 完整留存）；`[harness]` 配置节；会话边界 （绑 vault、内存态、每个逻辑会话一个 `sessions/<vault 稳定 id>/<session_id>.jsonl` 的 wire 形态留存、以及从历史 会话最小恢复的入口）；composer 粘贴剪贴板图片（图片落 harness 侧内容寻址存储、随消息以 content parts 交错的形态进上下文，逐模型 `vision` 能力声明把关）；以及不依赖外部 API 的 mock provider。能力 边界以 ADR 0007 Decision 2 为准，清单外工具扩张须经 Alex 裁决。

需求条目：
- 对话面板
- 上下文注入与可见性
- AGENTS.md 自动加载
- Skill 支持
- 工具循环
- 上下文用量显示与触顶处理
- 配置节 [harness]
- 会话边界
- 会话本地留存
- mock provider
- 摘录引用卡片
- 摘录失锚降级
- 模型选择
- 发送与停止
- 复制消息
- 进度呈现
- 消息呈现
- 错误呈现
- 浮层可访问性
- 工具调用呈现
- 思考过程呈现
- 恢复渲染与默认渲染一致
- 思考程度选择
- cli_run 命令分类与 vault 写重定向
- vault 移动与删除工具
- cli_run 用途说明（purpose 字段）
- 模型图片能力声明
- cli_run 执行环境（登录 shell PATH）
- 消息摘录序列化协议
- 系统提示词固定段来源
- 输出中的 vault 路径可点击
- 路径引用纪律
- Chat Completions 方言
- 面板块级全屏钮的锚点
- 图片摘录到对话
- 引用失败的留痕与引用语境反馈
- 引用卡片的含图读数
- 会话名回落口径（首个问题段落）
- SVG 引用的栅格化成功路径
- 对话里的代码块与表格全屏查看
- 引用路径解码失败的文案
- 会话自动命名
- transcript 的跟随滚动与回到底部
- 运行公共层
- provider 条目与预设
- provider 配置迁移
- 模型清单声明
- 面板收起与跨 vault 的活动在场
- vault 根拼写统一与会话归属的目录身份判据
- harness 工作区（vault 绝对根与路径边界）
- 目录与路径发现（`vault_list`）
- cli_run 的工作目录（vault 工作区）
- CM 对话输入区与区外附件
- CM composer 的单一 history
- 新消息的附件前置序列化协议
- 区外图片附件粘贴
- 附件前置图片投递协议
- composer 草稿 v2 与一次性 v1 转换
- 区外图片附件编号与引用
- 区外消息摘录附件
- CM composer 的 Emacs 文本导航族
- CM composer 的文本全选
- composer 竖直移动的同列位口径
- 留存健康状态
- 失败轮次显式重试
- 恢复历史会话不折叠失败响应
- Harness 阅读密度、消息节奏与阅读宽
- Harness 代码块与横线表排版
- Harness 工具与批准决策区排版
- Harness composer、空态与运行提示排版
- Skill 候选浮层的表面不变量
- 消息摘录真机验收通道
- Harness Markdown strong 的流式渲染一致性
- 统一 Web 搜索与抓取工具
- Web 访问策略与 origin 例外
- DeepSeek Web provider 与隐私
- Web 目标网络安全
- Web 请求可靠性与计费边界
- Untrusted Web 内容与审计留存
- Web 真实 HTTP 验收装配边界
- Skill 候选可见性的机器判据
- Skill 的混合调用、入口策略与候选接受
- 显式 Skill 加载痕迹
- 流式分片定稿的边界与字符守恒
- 撤回最近一条用户消息
- 标题栏 toggle 钮的悬停提示与可访问名
- Web 抓取证据形态与归属
- Harness 次级动作的视觉与指针命中区
- 审批理由输入面的 IME 让路
- 消息摘录跳回的片段定位
- composer 行首标点不悬挂
- Harness 空态 tips 与显式新建会话焦点
- 对话表格的固有宽与局部横滚
- 运行中消息注入（steer）
- cli_run 的超时覆盖整次调用并清理整个进程组
- harness 图片卡的放大查看
- Anthropic Messages 方言
- Web 后端选择与 Tavily 适配
- 图片卡片的文字行与可访问名
- 错误行的非色彩可辨认
- harness 面板里的方括号文本不构成链接
- vault 权限策略文件
- deny 路径对 agent 不可见
- 策略变更工具
- cli_run 沙箱
- 沙箱级别与关闭出口
- 跨 vault 只读授权
- 策略变更工具的授权操作
- 权限判定流程
- 审批档位
- 严格沙箱级别与提权
- 必审命令规则
- 审查模型
- 批准闸呈现与决策后收敛（审批档位口径）
- harness 面板里裸 URL 的文本边界
- 会话浮层的键盘入口
- 内置 Lumir 知识 skill
- Lumir 能力优先护栏
- Lumir 配置目录对命令与 vault 工具不可读
- 系统账户家目录下的配置目录同样受保护

### harness-subagents

委托式 harness 运行与子代理定义的 capability：子代理以 Markdown + YAML frontmatter 定义文件描述（vault 级 `<vault>/.lumir/agents/*.md` 覆盖用户级 `<config_dir>/agents/*.md`），模型经 `task` 编排工具按名字委派、同一回合可并行、支持后台运行与完成后自动唤醒父会话；工具集默认收紧为只读三件（`vault_read` / `vault_search` / `skill_load`）并由定义显式声明，派生深度恰好 1 层；三重失控闸（轮次 / token / wall-clock）任一触顶即返回部分结果并标 partial，支持 resume 与中断恢复；批准闸透传父会话并点名发起者，子运行上下文独立装配、用量按模型分桶记账且可重算，留存与诊断、模型选择与 `[harness.subagents]` 配置节同批定义；任务面板与后台完成通知是能力的可见面（M610 按 Alex 裁决退役子代理清单区、只留任务区）。

需求条目：
- 子代理定义文件
- 委托运行（`task` 工具）
- 并行、后台与调度
- 后台完成的通知投递与自动唤醒
- 工具集声明与默认收紧
- 三重失控闸与部分结果收敛
- 中断恢复（resume）
- 子运行的批准策略（透传父会话）
- 子运行上下文装配与隔离
- 子运行用量按模型分桶记账与可重算
- 子运行留存与诊断
- 子运行的模型选择
- 子运行配置节
- 任务面板与子代理可见面
- 委派的触发时机（`task` 工具描述）
- 子运行启动事件的段号幂等
- 子运行过程与终态事件的段号守卫
- 子运行终态后的迟到过程事件不改写读数

### in-file-search

定义文件内搜索（v0）的落地口径：`⌘F` 经统一键位层的 `app.search-open` 打开编辑器顶部的搜索面板，提供查找、全匹配高亮、上一个/下一个、区分大小写与匹配计数；替换不在能力集内（v1 有意留白）。能力底座取 `@codemirror/search` 的官方扩展，面板 UI 按 editorial 语言重制（`src/search.ts` + `src/search-panel.css`）。

需求条目：
- 搜索入口与键位归属
- 搜索能力集与匹配口径
- 面板关闭与焦点归还

### keymap-commands

全应用键位的单一事实来源与分发合同：唯一一张 key → command 表（`src/keys.ts`）驱动所有编辑、文档与 widget 焦点键，口径为「⌘ 系归 macOS 惯例、⌃ 系归 Emacs 惯例」，覆盖移动 / 扩选 / 删除 / kill-yank / 撤销与配置层（`[keys]` 重绑与解绑）。toggle` 的浮层就地键枚举由三个（`↑↓` / `Enter` / `Esc`）扩为五个（新增 `⌃N` / `⌃P`），并写明这两键不进本表的理由。text-scale-up` / `-down` / `-reset` 与其默认键位（`⌘=` / `⌘−` / `⌘0`，全局面作用域）。split` / `pane.other` / `pane.close`（默认键位 ⌥S / ⌥O / ⌥W）。M627（交互缺陷批次，Alex 2026-10-23 三条报告）并入的增量：`text` 面命令族加入全选 `editor.select-all`，Edit 菜单的预置 Select All 让出 `⌘A` 加速键（新增「⌘A 归文本面」requirement）；标签命令族新增 `⌘⇧,` → `tab.prev` / `⌘⇧.` → `tab.next`（token 是 `Cmd-<` / `Cmd->`，方向为待 Alex 验收确认的假设）；字号步进三条命令的绑定与命令 id 不变，作用面改为「一套字号、编辑器与 harness 面板一起变」（条款住 typography 的「字号步进的运行期口径」）。

需求条目：
- 统一键位分发表
- ⌘ 与 ⌃ 分离
- 编辑器光标命令的硬化底座
- 表格 cell 内的行尾落点与「可停靠」判据
- 撤销与重做
- 菜单与命令层一致
- Emacs 编辑键（档 1 与档 2）
- kill 与 yank（单槽）
- 表格 cell 的删除边界
- shift-extend 扩选
- 轨道 D 的 widget 滚动键纳入统一键位表
- 键位配置覆盖（[keys]）
- 鼠标路径的 ⌘ / ⌃ 拆分
- IPC 与事件通道单一入口
- 键位查看面板（app.describe-bindings）
- 大纲开关——⌘⇧O 与 toc.toggle
- 标签命令族——关闭 / 循环切换 / 序号直达
- ⌘W 归标签——原生菜单关闭项让出该加速键
- ⌘A 归文本面——原生菜单全选项让出该加速键（M627）
- 链接跟随——⌘⏎ 与 ⌘-Click 同一命令
- 折行开关命令（view.toggle-line-wrap / view.toggle-code-block-wrap）
- 字号步进命令与默认键位
- 主题切换命令（view.theme-cycle）
- 表格全屏查看命令——table.toggle-fullscreen
- 块级复制命令——block.copy
- 代码块全屏查看命令——code-block.toggle-fullscreen
- 界面语言切换命令（view.language-cycle）
- 对话面板唤起命令（harness.toggle）
- 编辑器命令按活跃 pane 解析
- 侧栏开关命令与默认键位
- 快速打开命令与默认键位
- 设置面板入口（app.settings-open）
- 跳转到指定行与行号可见面（editor.goto-line）
- 行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）
- 行号开关命令（view.toggle-line-numbers）
- 列表行缩进键与有序编号重排（TAB / SHIFT+TAB）
- 文档访问历史键位
- Escape 的顶层关闭语义与窗口隔离
- 键位面板的查找：文本查询、按键捕获与详情
- 键位面板的非自指入口
- 命令元数据与键位字形的单一来源
- 表格全屏折行命令——table.toggle-fullscreen-wrap
- 链接菜单命令——link.actions
- 浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）

### multi-tabs

定义多标签会话的落地口径：每个文档 pane 一个 `EditorView` + 每标签独立 `EditorState`（切换经 `view.setState`，撤销史/语法树/选区随标签留存），标签栏的显示与形态、打开语义（树上的单击 = 当前标签就地打开、⌘-点击 = 新标签并保留当前标签，双击 / 其它修饰键同单击；文档内链接跟随不新开、另存为与恢复备份就地替换前台标签）、按标签隔离的 dirty 判定与保存粒度、文件树高亮联动与空态。

需求条目：
- 单 EditorView + 每标签留存 EditorState
- 标签栏的显示与形态
- 保存粒度按标签隔离
- 文件树联动与空态
- 打开文档时恢复上次阅读位置
- 打开语义
- 标签的关闭操作
- vault 外只读标签的可见标记
- 标签的短暂导航高亮
- 保存全部（document.save-all）
- 退出前的保存全部确认
- 按住 Command 的标签序号提示
- 无 Tab 空工作区与 dirty 判定
- 标签的紧凑静止态与空间不足时的自适应收缩
- 每标签的文档访问历史

### pane-layout

定义内容区 pane 容器（split view）的落地口径：内容区泛化为 pane 容器（v1 上限两个横向 pane， 每个 pane 承载一组文档标签、各带标签条）；活跃编辑器 pane 与焦点解耦（Emacs selected-window 语义）；会话所有权为「移动标签非复制」（一份文件同一时刻至多在一个 pane 打开，`killSlot` 保持 全局单例）；pane 命令族（`pane.split` / `pane.close` / `pane.other`）。能力边界以 [ADR 0008](../../../docs/adr/0008-pane-system-split-view-and-harness.md) 的 Phase 1 为准—— harness 归位 pane 属 Phase 2，不在本 capability。

需求条目：
- pane 容器模型
- 活跃编辑器 pane 与焦点解耦
- 标签条交互的活跃 pane 落点
- 会话所有权——移动标签，非复制
- pane 命令族——分栏 / 收起 / 切换活跃
- harness pane
- 无标签文档 pane 的空工作区

### quick-open

按路径快速打开文件（Emacs C-x C-f 形态）：一条全局命令 `app.quick-open`（默认 ⌘P）唤起 modeline 输入面，输入按「整串优先 + 存在性优先后缀剥离」解析为 `{path}:{line}`，候选以完整相对路径匹配，结果区与 Enter 共用同一份 resolver 判决（直接打开行 / 候选 / 折叠多命中与目录的两段式），打开走与文件树同一个落点并复用行跳转编排。含 vault 外文本文件的只读打开：专用只读读通道（`fs_read_external`）、标签与 modeline 的可见只读区分、不写盘 / 不登记阅读位置 / 不进 pane 快照 / 不随重启恢复、编辑尝试给一次性提示。

需求条目：
- 快速打开的唤起与输入面
- 输入解析——路径优先与行号后缀
- 候选列表与匹配语义
- 结果区与 Enter 的判决同源（直接打开行）
- 打开落点与行跳转
- vault 外文本文件的只读打开
- 输入面内的全选（⌘A）
- 空工作区的打开入口与焦点归还

### settings

应用内设置面板：provider 管理与自动化开关的可见编辑面。用户在单页两节里增删改 provider （预设、Key、模型清单、Base URL、Wire 方言）、选择当前使用项、开关四个自动化能力，并在 会话命名与图片命名各自的行内就地编辑目标；写入经强类型 patch 在配置写锁内整笔原子完成。

需求条目：
- provider 的增删改与稳定 id
- provider 删除的保护与替代目标
- 模型接入的编辑面
- 设置写通道
- 设置面的校验与警告呈现
- 自动化开关与命名目标
- 网页访问设置
- 设置面板的形态、范围与阅读栏宽例外
- 保存被挡与保存失败的指引
- 模型的设置工具
- 受保护配置的拒绝与说明

### toc-outline

定义当前文件大纲能力的落地口径：masthead 的当前位置指示段（当前标题链）与可展开的大纲浮层。标题数据唯一来源是 CM 编辑器语法树的 ATX 标题节点（不引入第二次 Markdown 解析），跳转只改选区与视口、不改文档。

需求条目：
- 当前位置指示与标题提取
- 大纲浮层
- 命令入口与浮层内键位的归属
- 代码文件的符号大纲
- 浮层输入筛选的匹配语义
- 浮层输入筛选的交互（输入框、焦点与退出）
- 浮层选择列表的 IME、ARIA 与焦点口径

### typography

定义编辑器排版的落地口径：编辑器作用域的排版 token 层（正文族 `--editor-font-family`、等宽族 `--editor-mono-family`、内容字号 `--editor-font-size`）与其配置来源（`[editor]` 的 `font_family` / `mono_font_family` / `font_size` 三个字段，含合法区间 `[12, 32]` 与非法值回落），运行期字号步进的 三条命令（倍率 1.1 取整、钳制、重置回配置值，且不写文档、不落盘），排版变更后的重测量，以及 「出厂默认观感与本 change 之前逐项相同」这条硬约束。配置只影响编辑器，shell（左栏、masthead、浮层、 键位面板、搜索面板）不受影响——由 token 分层结构性保证，MUST NOT 依赖逐处记得改。

需求条目：
- 编辑器排版的 token 层与其配置来源
- 字号步进的运行期口径
- 排版变更后的重测量
- 出厂默认口径不变

### ui-language

定义界面语言的落地口径：界面可见文案的规范文本唯一（仓根 `文案-Copy.md`）、运行时取值入口唯一（`src/` 下的双列文案表 + `t(key, params)`），两者的对应关系由漂移门禁强制；`[ui] language`（`zh` / `en`，默认 `en`）经 `applyLanguage` 这一唯一施加点施加，运行期真源是文档根元素的 `lang`，切换入口是 modeline 指示钮与命令 `view.language-cycle`（默认 `⌘⇧L`）；动态文案的插值与数字 / 日期 / 相对时间 / 复数走 `Intl`；Rust 侧错误只带 `code` + `params`，人话文案由前端按表渲染。不随界面语言变化的面（文档内容与进磁盘的派生文件名、只进诊断日志 / 配置告警的串、机器可读标识符、tauri/muda 预置的原生菜单）与「两列同形 / 上屏列锁定」两种条目形态，都在本 capability 内各有一条 requirement 表达。

需求条目：
- 文案真源与运行时文案表
- 界面语言配置项（ui.language）
- 运行期语言切换与单一施加点
- 语言切换入口与指示钮
- 动态文案参数化与本地化格式
- Rust 侧错误的文案归属
- 不随语言变化的面

### url-paste

定义「粘贴 http(s) URL 时自动取网页标题」的编辑通道：md 模式、可编辑、空选区时，整段 `text/plain` 恰好是一个 http / https URL 的粘贴先按普通粘贴落地，再异步取标题并在原区间升级为 `[title](url)`；取不到（网络失败 / 超时 / 非 2xx / 非 HTML / 无标题 / 空标题 / 超长）一律保留 原始 URL，且不产生用户可见的错误提示。标题按纯文本转义写入链接标签，异步改写以「区间文本仍是 原始 URL」为前提，并随会话切换 / 标签关闭撤清 pending；非空选区、图片、HTML-only、非 URL、 code 模式与只读会话不进入本通道，仍归既有粘贴语义（图片与 HTML-only 归 `clipboard-image-paste`）。

需求条目：
- 粘贴 URL 自动取标题
- 粘贴 URL 取标题的接管边界

### vault-workspace

定义 vault 的打开与记忆：经系统目录选择器打开 vault、写入 `last_vault` 并在启动时自动恢复（恢复在主线程之外执行，前端有「恢复中」可见态）。M1 出口（只读浏览真实 vault，ADR 0004 §1）的承载面之一。多 vault 能力并入后本 capability 还覆盖：注册表与显式重映射（单激活、稳定 id、注册项可从列表移除——只删该项注册文件 `<config>/vault-registry/<vault-id>.json`，盘上目录与按 id 键控的标签 / 阅读位置 / harness 会话留存不动，重新加入铸新 id；失效项自动治理仍只打归档标记、不删注册项）、切换器入口与列表浮层的形态、新增 / 切换 / 失效项重新定位与清理、按 vault 持久化标签列表（有序相对路径 + 激活项，不存未保存内容 / 撤销史 / 光标与滚动位置），以及每次装载后按该列表恢复标签。md 5.

需求条目：
- vault 打开
- last_vault 记忆与启动恢复
- vault 注册表与显式重映射
- 启动恢复的时序与可见性
- vault 列表与可见性
- vault 切换器入口与列表浮层
- 新增 vault
- vault 切换与整窗上下文替换
- 按 vault 持久化标签列表
- 装载后恢复标签列表
- vault 列表浮层的输入筛选
- 按 vault 持久化阅读位置
- 装载的即时反馈
- 浮层在任意滚动位置下完整可见
- 按 vault 持久化 pane 布局
- 失效 vault 的处置与清理
- vault 移除
- vault 列表行的活动状态
- vault 列表浮层的 IME、ARIA 与 Tab 口径
- 外部文件所属 vault 的解析与切换

### wikilink-navigation

定义 wikilink 的显示与激活口径：md 模式装饰层在视口内定位链接 span，并按 Rust 解析结果三态显示（正常 / 歧义 / 未创建）；激活链接打开目标文件并定位标题行，锚点缺失时提示「标题未找到」；未创建链接提供显式的一键创建入口。键位走统一键位表、chorded 且非 modal；解析语义一律取自 Rust，webview 层不复制。

需求条目：
- 链接 span 定位与三态显示
- 跳转与标题定位
- 未创建链接一键创建入口

### wikilink-resolution

定义 wikilink 语义解析的落地口径：`[[...]]` / `![[...]]` 的词法识别与分解、名称→路径解析（大小写不敏感、歧义按裁决点 G）、标题锚点逐段下钻（裁决点 H）、`![[...]]` 双语义判别、未创建目标的一键创建（裁决点 I），以及「解析只在 Rust core 实现一份」的纪律。语义本体以 [docs/specs/wikilink/link-semantics.md](../../../docs/specs/wikilink/link-semantics.md) 为权威文本，本 spec 只写 requirement 级口径。

需求条目：
- wikilink 词法识别与分解
- 名称→路径解析
- 标题锚点解析
- `![[...]]` 双语义判别
- 单实现解析纪律
- 未创建目标一键创建

### wikilink-suggestion

在可编辑 Markdown 文档的行内 `[[` 后提供 vault 笔记候选，规定候选触发与生命周期、索引来源与稳定分层、完整路径接受及 Rust 唯一往返证书、键鼠 / 焦点 / IME 行为与浮层几何，保证除有效接受外不改写文档或磁盘。

需求条目：
- 行内 `[[` 候选的触发与关闭
- 候选来源、匹配与稳定分层
- 接受候选与 Rust 唯一往返证书
- 候选的键鼠、焦点与 IME 语义
- 候选浮层的不透明视觉与几何合同

## 配置键表

config.json 的全部键（真源：config-reference §1）。点开头的键（如 .preset）属于上一行的 provider 条目。

| 键 | 类型 | 默认 | 取值范围 | 生效时机 |
|---|---|---|---|---|
| `version` | number | `1` | 当前 schema 版本 `1`；更高值 → 一条 warning + 按 v1 解释 | 启动装载读一次；写回时按写入纪律补齐（见 §3） |
| `last_vault` | string \| null | `null` | vault 绝对路径 | 启动时由 `restore_last_vault` 恢复（`lib.rs:880`）；每次**打开 vault 成功**后回写（`commands.rs:731` 的 `remember_last_vault`） |
| `keys` | 对象：键位 → 命令 id（字符串）\| `null`（解绑） | `{}` | 键位非空且**不含空白**（含空白即多段 chord，本版不支持）；命令 id 非空字符串 | 启动装载读一次，覆盖到位后重挂键位分发器 |
| `log.level` | string 枚举 | `"info"` | `"info"` \| `"off"` | 启动装载读一次（消费方 `logging.rs`，`off` 时事件丢弃不写盘） |
| `editor.mode` | string 枚举 | `"md"` | `"md"` \| `"code"` | 启动装载读一次；只对**没有文件上下文**的文档（空态 / 新建）生效——打开文件一律按扩展名裁决 |
| `editor.line_wrap` | boolean | `true` | `true` / `false` | 启动装载读一次（改配置需重启）；运行期由 `view.toggle-line-wrap`（前台是 md 会话时）瞬态翻转，**不回写** |
| `editor.code_block_wrap` | boolean | `false` | `true` / `false` | 启动装载读一次（改配置需重启）；运行期由 `view.toggle-code-block-wrap` 瞬态翻转，**不回写** |
| `editor.code_mode_line_wrap` | boolean | `false` | `true` / `false` | 启动装载读一次（改配置需重启）；运行期由 `view.toggle-line-wrap`（前台是 code 会话时）瞬态翻转，**不回写**（M247 新增） |
| `editor.auto_indent` | boolean | `true` | `true` / `false` | 启动装载读一次（改配置需重启）；**无运行期开关**（M272 新增） |
| `editor.font_family` | string \| null | `null`（沿用基线 `--font-sans`） | 任意 CSS `font-family` 值；**空串 / 纯空白**判为笔误 → 回落 `null` + warning | 启动装载读一次（本能力不做热重载，改字体需重启） |
| `editor.mono_font_family` | string \| null | `null`（沿用基线 `--font-mono`） | 同 `font_family` | 同上 |
| `editor.font_size` | number | `15` | 闭区间 `[12, 32]`，区间外回落 `15` + warning | 启动装载读一次；运行期由三条 `view.text-scale-*` 命令步进，**不回写** |
| `ui.theme` | string 枚举 | `"light"` | `"light"` \| `"dark"` \| `"eink"` | 启动装载施加一次（写 `documentElement.dataset.theme`）；运行期由 `view.theme-cycle` / modeline 主题钮切换，**切换即回写本键** |
| `ui.content_width` | number | `760` | 闭区间 `[760, 1200]`，区间外回落 `760` + warning | 启动时装配一次；运行期由设置“阅读”或 modeline“栏宽”原生滑块实时预览，**松手回写本键一次**；pane 容量钳制不回写 |
| `ui.sidebar_width` | number | `236` | 闭区间 `[180, 480]`，区间外回落 `236` + warning | 启动时装配一次；运行期由左栏分隔条拖拽推进，**松手回写本键**；窗口过窄时的「按窗口四成再钳」是显示口径（前端做、不落盘） |
| `ui.line_numbers` | string 枚举 | `"off"` | `"on"` \| `"off"`，档外回落 `"off"` + warning | 启动装载施加一次（写 `documentElement.dataset.lineNumbers`，md 与只读 code 共用）；运行期由 `view.toggle-line-numbers`（⌘⇧N）/ modeline 行号钮切换，**切换即回写本键** |
| `ui.language` | string 枚举 | `"en"` | `"en"` \| `"zh"`，档外回落 `"en"` + warning | 启动装载施加一次（写 `documentElement.lang`，文档与预览装饰按它取值）；运行期由 `view.language-cycle` / modeline 语言钮切换，**切换即回写本键** |
| `vault.rule_files` | string 数组 | `[".gitignore", ".git/info/exclude"]` | 每项是**vault 相对路径**（非空、非绝对路径、不含 `..`）；文件不存在静默跳过 | **vault 装载时**读一次；改动下次装载生效 |
| `vault.ignore` | 对象：名字 → `"hidden"` \| `"lazy"` | 14 名（见下） | 键是**单个名字**：不含 `/`、不是 `.` / `..`、不含 `* ? [ ] ! # \`、首尾无空白；值是闭集合 `"hidden"` / `"lazy"` | **vault 装载时**读一次；改动下次装载生效 |
| `providers.<id>` | 对象 | 无（映射项本身可选） | `<id>` 须匹配 `^[a-z0-9][a-z0-9_-]{0,31}$`；`mock` 是验收专用**保留 id** | `config.rs` 的 `provider_id_valid` / `RESERVED_PROVIDER_ID` |
| `.preset` | string 枚举 | 缺键按 `generic` 处理 + warning | `kimi` \| `deepseek` \| `anthropic` \| `generic` \| `mock`；闭集合外 / 非字符串 ⇒ **丢该条目** + warning；`mock` 预设只允许 id 为 `mock` | `ProviderPreset`、`validate_provider_entry` |
| `.api_key` | string | `""` | `kimi` / `deepseek` / `anthropic` 空白 = 未配置；`generic` 可空（不发 `Authorization` / `x-api-key` 头）；mock 不经过 HTTP | `derive_configured` |
| `.models` | 数组 | `[]` | 逐项模型声明，元素 schema 见 harness spec 的「模型清单声明」条；坏项只丢自己，非数组 ⇒ 丢该条目 + warning | `validate_harness_model_specs` |
| `.model` | string | 缺省 = 清单首项 | 生效模型。不在 `.models` 内时**保留该值**、窗口按 131072 保守估算、effort / vision 按不支持 + warning；空串按缺省处理 | `model_specs` / `context_window` |
| `.base_url` | string | 预设官方地址 | 覆盖预设地址；`generic` 没有官方地址，填了 Key 或模型却没写它 ⇒ 装载 warning、`configured = false` | `official_base_url` |
| `.wire_api` | string 枚举 | 随预设（见下表） | `responses` \| `chat_completions` \| `anthropic_messages`；该预设不支持的档位回落缺省 + warning | `WireApi`、`supports_wire_api` |
| `.prompt_cache` | string 枚举 | `auto`（**可选键，不写即缺省**；只在 `config.json` 手写，设置面板不提供控件，保存时原样保留） | `auto` \| `off`；仅 `anthropic_messages` 方言消费。`auto` = 请求带顶层 `cache_control:{"type":"ephemeral"}`，`off` = 不带。`anthropic` 预设恒 `auto`（写 `off` 回落 + warning）；非该方言写它 ⇒ 忽略 + warning；非法值 ⇒ 缺省 + warning。端点拒绝该字段时… | `PromptCache`、`validate_prompt_cache` |
| `.max_tokens` | 整数 | `32000`（**可选键**，同上只手写） | `1..=128000`；仅 `anthropic_messages` 方言消费（该协议每个请求必带 `max_tokens`，思考 tokens 计入它）。越界 / 非整数 ⇒ 缺省 + warning；非该方言写它 ⇒ 忽略 + warning | `DEFAULT_ANTHROPIC_MAX_TOKENS`、`validate_max_tokens` |
| `.fixture` | string | 无 | 仅 `mock` 预设消费（fixture 脚本路径）；其余预设该键无效 | `HarnessProviderConfig` |
| `kimi` | `https://api.moonshot.cn/v1` | 是 | `responses` | 两档（`responses` / `chat_completions`） |
| `deepseek` | `https://api.deepseek.com` | 是 | `responses` | 仅 `responses`（chat 档 v1 未实现） |
| `anthropic` | `https://api.anthropic.com`（端点 `{base_url}/v1/messages`，Base URL **不含** `/v1`） | 是 | `anthropic_messages` | 仅 `anthropic_messages` |
| `generic` | 无（须自填 `base_url`） | 否 | `chat_completions` | 三档（含 `anthropic_messages`，如 MiniMax 的 Anthropic 兼容端点） |
| `mock` | 无 | 否 | `responses`（不消费 wire） | 仅 `responses` |
| `harness.attachment_naming.enabled` | boolean | `true` | `true` / `false` | **关 → 开：需重启**（前端投递闸取启动装载值，关着时前端根本不投递任务）；**开 → 关：立即生效**（后端命令每次调用现场 `config::load()`，读到 `false` 即跳过）。方向不对称是隐私面的有意取舍——关是更严的方向 |
| `harness.attachment_naming.provider` | string \| null | `null` | `providers` 表内的任意 provider id（须非 `mock`）；`null` = 会话当前 provider | 后端每次命名现场读一次 ⇒ 改动**下一次粘贴即生效**；id 不在映射内（含条目被装载期忽略）⇒ 装载期回落 `null` + 人话 warning |
| `harness.attachment_naming.model` | string \| null | `null` | 非空字符串，且必须是**选定 provider** 的 `harness.providers.<id>.models` 清单内声明 `vision: true` 的 id；`null` = 该 provider 的生效模型 | 同上（下一次粘贴生效）；运行期切 provider 后，发起命名时按**当时选定**的 provider 重新核对 |
| `harness.session_naming.enabled` | boolean | `true` | `true` / `false` | 每次轮完成点触发判定时读一次；结果落盘前**重读**，在途期间关掉即丢弃（不写记录、不改标题） |
| `harness.session_naming.provider` | string \| null | `null` | `providers` 表内的任意 provider id（须非 `mock`）；`null` = 会话当前 provider | 每次评估取配置快照 ⇒ 改动**下一次评估**生效；id 不在映射内（含条目被装载期忽略）⇒ 装载期回落 `null` + 人话 warning |
| `harness.session_naming.model` | string \| null | `null` | 非空字符串，且须在**选定 provider** 的 `harness.providers.<id>.models` 清单内声明；`null` = 该 provider 的生效模型 | 同上 |
| `cron.tasks` | 数组（每项为对象） | `[]` | 见下表；`[]` = 守护空转、零报错 | **启动装载读一次**；运行期只经**显式注册通道**重载（agent 工具写完配置后投工作项，见 §1.8.1）；**不监听文件**——手改本文件不单独触发重读，其内容最迟在下一次启动或下一次注册通道重载时被吸收 |
| `id` | string | 必填 | 非空、不含空白 | 丢该项 + warning；**重复 id 保留首项**、丢后项 + warning |
| `vault` | string | 必填 | 绝对路径 | 丢该项 + warning（**路径是否存在不在装载期判定**：装载期 stat 会拖慢启动，且外置盘可能后挂载） |
| `at` | string | 必填 | `HH:MM`（`00:00`–`23:59`，两位时分） | 丢该项 + warning |
| `days` | string 数组 | 全周（七项） | `mon` / `tue` / `wed` / `thu` / `fri` / `sat` / `sun` 的非空数组 | 含非法值 / 空数组 / 非数组 → 丢该项 + warning |
| `prompt` | string | 必填 | trim 后非空 | 缺失 / 空白 / 非字符串 → 丢该项 + warning（没有载荷的任务无从运行） |
| `delivery` | string 枚举 | `"notify-then-run"` | `"notify-then-run"` \| `"run-then-notify"` \| `"silent-run"` | 闭集合外取值 → **保留任务**、回落缺省 + warning（向「不花 token」的保守方向回落） |
| `session` | string 枚举 | `"new"` | `"new"` \| `"dedicated"` | 闭集合外取值 → **保留任务**、回落 `new` + warning |
| `model` | string | 缺席 | 非空字符串 | 形状非法 → **只丢该键**、保留任务 + warning；运行期未在 `[harness].providers.<provider>.models` 声明 → 本次回落 provider 默认模型 + `config_warning`，任务不丢 |
| `harness.subagents.enabled` | boolean | `true` | `true` / `false` | 每次发送时由命令入口重读配置（中枢每回合同步）⇒ 改动**下一个回合**生效，不需要重启：`false` 时 `task` 工具不注册、面板任务区不出现，定义与内建 `explore` 保留（关掉可随时打开，不需要删定义） |
| `harness.subagents.max_turns` | number | `20` | 闭区间 `[1, 64]` | 同上；既是定义未写 `max_turns` 时的缺省预算，也是定义值的上限（冲突取小） |
| `harness.subagents.max_tokens` | number | `200000` | 闭区间 `[1, 10000000]` | 同上（token 闸） |
| `harness.subagents.timeout_secs` | number | `300` | 闭区间 `[1, 3600]` | 同上（时间闸；批准等待顺延，不计入） |
| `harness.subagents.max_subruns_per_turn` | number | `8` | 闭区间 `[1, 64]` | 同上；父回合委派段数上限（前台 + 后台；只计实际执行的段，被拒调用不占额度） |
| `harness.subagents.max_concurrent` | number | `4` | 闭区间 `[1, 16]` | 同上；会话级同时运行的子运行数上限，也是 provider 请求闸的许可数（`+1` 给父往返）——**并发不是预算**，不参与任何定义夹取 |
| `harness.web_access.enabled` | boolean | `true` | `true` / `false` | 每次发送时由命令入口重读配置 ⇒ 改动**下一个回合**生效；`false` 时 `web_search` / `web_fetch` 不注册（模型幻觉调用回送 `tool_unknown`），不删除 provider、origin deny 或会话历史 |
| `harness.web_access.approval` | string 枚举 | `"allow_all"` | `"allow_all"` \| `"ask"` | 同上；`allow_all` 默认直接执行，`ask` 才进入批准闸。判定顺序恒为 deny > 既有硬层 > 本键，deny 永远优先；本键不参与 allow 规则或会话缓存授权 |
| `harness.web_access.backend` | string 枚举 | `"deepseek"` | `"deepseek"` \| `"tavily"` | 同上；键缺席 = `deepseek`（现行为，不告警）。`deepseek` 只从 `providers` 的 DeepSeek 条目解析，Tavily Key 不参与；`tavily` 只要求非空 `tavily.api_key`，不读取任何 DeepSeek 条目，缺 Key 时 `web_provider_unconfigured` 且零请求，**不回落**另一后端 |
| `harness.web_access.tavily.api_key` | string | 空串 = 未配置 | 任意字符串 | 同上；明文存储（配置即数据）。只进入 `Authorization: Bearer`，不进 URL / body / 日志 / panel / JSONL / wire / 错误；设置面只回 `set\|unset + hint` |
| `harness.review.provider` | string \| null | `null` | `providers` 表内的任意 provider id；`null` = 会话当前 provider | 每次审查取配置快照 ⇒ 改动**下一次审查**生效；id 不在映射内（含条目被装载期忽略）⇒ 装载期回落 `null` + 人话 warning |
| `harness.review.model` | string \| null | `null` | 非空字符串，且须在**选定 provider** 的 `harness.providers.<id>.models` 清单内声明；`null` = 该 provider 的生效模型 | 同上 |

## 受保护配置

下列键不让 AI 修改：settings_update 命中即整笔拒绝，回执携带理由与入口。用户要求改这些键时，把理由和手工修改入口原样告诉用户，并说明这是设计行为；不要改用手编文件等手段绕过。

- `harness.review`：审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。 入口：设置面板的审查分区，或手编 config.json 的 harness.review。
- `harness.review.**`：审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。 入口：设置面板的审查分区，或手编 config.json 的 harness.review。
- `harness.web_access.approval`：这个开关约束的是 AI 自己，由 AI 来改它，等于 AI 给自己松绑。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.approval。
- `harness.subagents.enabled`：这个开关约束的是 AI 自己，由 AI 来改它，等于 AI 给自己松绑。 入口：设置面板的自动化分区，或手编 config.json 的 harness.subagents.enabled。
- `harness.providers.*.api_key`：密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers.<id>.api_key。
- `harness.web_access.tavily`：密钥只由用户输入，不经过 AI。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.tavily.api_key。
- `harness.web_access.tavily.**`：密钥只由用户输入，不经过 AI。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.tavily.api_key。
- `harness.providers`：provider 的增删牵涉密钥与服务地址，密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers。
- `harness.providers.*`：provider 的增删牵涉密钥与服务地址，密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers。
