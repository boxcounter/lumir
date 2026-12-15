## ADDED Requirements

### Requirement: 内置 Lumir 知识 skill

系统 SHALL 提供编译期嵌入的内置 Skill `lumir`，作为 Skill 发现的第三个来源，优先级低于 user-wide 与 vault-wide（同名被覆盖）。其 description SHALL 进入常驻 Skill 索引，指示模型在涉及 Lumir 自身功能、配置、快捷键或行为边界的请求前加载它。正文 SHALL 由生成脚本从 `docs/specs/config-reference.md`、`openspec/specs/*/spec.md` 与受保护配置表产出并入库；入库正文与生成输出不一致时文档门禁 MUST 判红。

#### Scenario: 询问 Lumir 功能时先加载 lumir

- **WHEN** 用户在 harness 里问 Lumir 如何快速打开文件
- **THEN** 模型先 `skill_load lumir`，回答中给出的快捷键与命令来自该正文

#### Scenario: 正文漂移被门禁拦截

- **WHEN** 某 capability spec 或 config-reference 改动后未重新生成 skill 正文
- **THEN** 文档门禁 FAIL 并指出需重新生成

### Requirement: Lumir 能力优先护栏

常驻系统上下文 SHALL 包含一条护栏：Lumir 自身提供对应能力（工具或设置）时，模型 MUST NOT 用通用手段绕过，包括手改 `config.json`、系统级调度与外部脚本。cron 常驻段 SHALL 只保留无法由工具描述承担的护栏。

#### Scenario: 定时提醒不手搓

- **WHEN** 用户请求每天 09:00 提醒
- **THEN** 模型调用 `cron_task_create`，不经 `cli_run` 写 crontab / LaunchAgent
