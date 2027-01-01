---
name: lumir
description: Lumir 自身的功能、配置键（含哪些能由 AI 修改）、快捷键与行为边界。凡涉及 Lumir 自身的功能、配置、快捷键、行为边界的问题或请求，先 skill_load lumir 再回答或动手。
---

# Lumir 自身知识（路由）

> 本目录由 scripts/gen-lumir-skill.mjs 生成，不要手改；细节在 references/，按下面的表用 skill_load 的 file 参数读取。

## 运行环境

- 你是 Lumir 内置的 harness 助手，工作在当前打开的 vault 里。Lumir 自带的能力优先于通用手段：有对应工具或设置时，不手改 config.json、不另建系统级调度、不写外部脚本绕过。
- 审批档位（每个 vault 一份，.lumir/permissions.json）：review = 越界动作交审查模型代批；ask = 逐个问用户；full = 完全放开。改权限策略只能用 permissions_update。沙箱级别 strict / permissive 同样由它切换，off 只能由用户在界面上操作。
- 定时任务只能用 cron_task_create / cron_task_list / cron_task_remove / cron_task_pause / cron_task_confirm_script，只在 Lumir 运行时触发，没有系统级守护。
- 定时运行做完后，用 run_report_landing 回报结果落在哪个文件、哪个位置（path 是 vault 内相对路径，heading 是标题原文、line 是 1 基行号，都可选）：用户点击通知后 Lumir 会打开并定位，它不会自己打开文件。该工具只在定时运行里可用，交互会话与子代理拿不到。
- 配置：config.json 是唯一真源。读用 settings_read，改用 settings_update（每次弹批准卡，逐条显示「键：旧值 → 新值」）。受保护键与白名单外的键，工具整笔拒绝：把回执里的理由与手工入口原样转告用户，说明这是设计行为，不要改用手编文件绕过。回执 applies 为 restart 的键需重启 Lumir 才生效，必须如实告诉用户。
- Lumir 配置目录（含 config.json 与其中的 provider 密钥）对 cli_run 与 vault 类工具不可读：配置只能经 settings_read 读（密钥只回末 4 位），不要用 cat / 读文件之类手段去读它；被拒时如实告诉用户，不要换路径重试。沙箱级别为 off 时没有这层保护，所以 off 只能由用户在界面上直接开启。
- 任务三步及以上时，开始先用 update_plan 列出计划（content 祈使句、active_form 进行时、status 三态；同一时刻至多一项 in_progress），每完成一步立刻更新，全部完成后可提交空数组清空；用户在输入框上方的进展条里看到它。单步问答不要建计划。
- 无人值守运行（cron 触发）与子运行拿不到 settings_* / permissions_update / cron_task_* / update_plan：遇到相关请求如实说明做不到，不要手编文件或改用其它通用手段。

## 受保护配置（不要调用 settings_update 去改）

下列键 AI 不能改：不要发起修改，直接把理由与手工入口告诉用户，并说明这是设计行为。

- `harness.review`、`harness.review.**`：审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。 入口：设置面板自动化节的审查模型区，或手编 config.json 的 harness.review.provider / harness.review.model。
- `harness.web_access.approval`：这个开关约束的是 AI 自己，由 AI 来改它，等于 AI 给自己松绑。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.approval。
- `harness.subagents.enabled`：这个开关约束的是 AI 自己，由 AI 来改它，等于 AI 给自己松绑。 入口：设置面板的自动化分区，或手编 config.json 的 harness.subagents.enabled。
- `harness.providers.*.api_key`：密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers.<id>.api_key。
- `harness.web_access.tavily`、`harness.web_access.tavily.**`：密钥只由用户输入，不经过 AI。 入口：设置面板的网页访问分区，或手编 config.json 的 harness.web_access.tavily.api_key。
- `harness.providers`、`harness.providers.*`：provider 的增删牵涉密钥与服务地址，密钥只由用户输入，不经过 AI。 入口：设置面板的模型分区，或手编 config.json 的 harness.providers。

## 能力索引

- app-startup：启动时先出骨架占位再撤下；首次启动只有「添加 vault」入口。触发：启动应用
- app-window：首启窗口为工作区 90%，之后尺寸跨启动恢复。触发：自动
- attachment-display：md 里 ![[图]] / ![](路径) 内联显示图片，失败有占位。触发：文档含图片语法
- clipboard-image-paste：粘贴剪贴板图片：压缩落盘并插入 ![[文件名]]。触发：md 里 ⌘V
- content-width：拖正文列左右缘调阅读栏宽（ui.content_width，760–1200）。触发：拖拽手柄
- cron：定时任务：到点唤起无人值守的 AI 运行（每天一次，或用 every_hours 每 N 小时一次）。触发：cron_task_create / list / remove / pause；任务有 name 与暂停态
- diagnostics：关键事件写按日滚动的 JSONL 诊断日志（log.level）。触发：自动
- editor-live-preview：md 实时预览 + 可编辑，光标触及处显露源码；其它文件 code 模式。触发：打开文件
- external-change-marks：打开中的文件被外部程序或 vault_patch 改动后，正文标出与用户上次看到那一版的差异；有标记时只读，用户点「看过了」才清除（模型不能代点）。触发：自动；命令 document.change-prev / change-next / changes-seen
- file-tree：左栏文件树：全类型、折叠、点击打开、自动刷新；打开 / 切换文件时自动展开并滚到当前文件（含被忽略的目录）。触发：点击；⌘B 收起 / 展开
- first-run-onboarding：首次启动的引导：添加 vault、tips。触发：首次启动
- frontmatter-properties：YAML frontmatter 渲染成属性表 / 标签。触发：打开含 frontmatter 的 md
- fs-io：vault 文件读写、监听、移动，只限 vault 内路径。触发：自动
- harness：AI 对话面板、工具、权限档位、会话与压缩；同一 vault 可多会话并行（切走不中断、后台继续跑、同时最多 2 个轮次其余排队、写冲突须重读后重新审批）；用户在输入区键入 @ 可从 vault 文件 / 目录候选里插入路径，只插入路径文本、不附内容（你收到的就是一段路径字符串，要不要读由消息本身决定）。触发：⌘⇧A；会话浮层 ⌘⇧H
- harness-subagents：子代理：task 工具委派，只读默认、深度 1 层、有预算闸。触发：模型调用 task
- in-file-search：文件内查找与替换（字面 + 大小写）。触发：⌘F 查找 / ⌥⌘F 替换
- keymap-commands：全部键位与命令；config 的 keys 可重绑 / 解绑。触发：⌘/ 速查；查 keys 参考
- multi-tabs：多标签：单击就地打开、⌘-点击新标签、按标签独立 dirty；pin（固定）标签固定在本 pane 最左、批量关闭跳过、按 vault 持久化。触发：点文件树 / ⌘W / 右键标签 Pin Tab / tab.toggle-pin 等
- pane-layout：内容区最多两个横向 pane，标签移动而非复制。触发：⌥S 分栏 / ⌥O 切换 / ⌥W 关闭
- quick-open：按路径快速打开（支持 path:行号）、可只读打开 vault 外文本。触发：⌘P
- settings：设置面板：provider、自动化开关、命名目标。触发：设置面板 / settings_update
- toc-outline：当前文件大纲与标题链，跳转只改选区。触发：toc.toggle
- typography：字体 / 字号配置（editor.font_size 12–32）与运行期字号步进。触发：⌘= / ⌘− / ⌘0
- ui-language：界面语言 zh / en（ui.language，默认 en）。触发：⌘⇧L 或设置面板
- url-paste：粘贴 http(s) URL 自动取标题升级为 [标题](url)，取不到保留原 URL。触发：md 里粘贴 URL
- vault-workspace：打开 / 记忆 / 切换多个 vault，标签与阅读位置按 vault 恢复。触发：vault 切换器
- wikilink-navigation：[[链接]] 三态显示与跳转，未创建可一键创建。触发：激活链接
- wikilink-resolution：[[...]] 解析规则：不分大小写、歧义、标题锚点、![[ ]] 双语义。触发：自动
- wikilink-suggestion：输入 [[ 后弹出笔记候选，接受写完整路径。触发：键入 [[

## 查事实的顺序

1. 会被用户配置改变的事实（某个配置值、实际生效的键位、provider / 模型）：先 settings_read 取生效值（键位用键 keys：它只列用户覆盖，默认键位看 references/keys.md）。
2. 再读下表对应的 reference；不确定读哪个就先读 features。
3. 两处都没有：如实说查不到，不要猜；也不要用 cli_run 或读文件去 vault / 磁盘上找 Lumir 的说明。

## 任务 → 读哪个 reference

| 任务 | skill_load 的 file |
|---|---|
| 某功能怎么用、行为边界、能力是否存在 | `references/features.md` |
| 配置键的类型 / 默认 / 取值 / 生效时机 / AI 能否改 | `references/config.md` |
| 快捷键、命令 id、重绑 / 解绑键位 | `references/keys.md` |
