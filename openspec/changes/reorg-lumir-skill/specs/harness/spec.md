## ADDED Requirements

### Requirement: Skill 资源清单与按路径读取

`skill_load` 的回执 SHALL 在返回正文的同时附带 `base`（该 Skill 的相对路径基准标识：内置为 `builtin:<name>`，user 根为 `user:<name>`，vault 根为 `vault:.agents/skills/<name>`）与 `resources`（该 Skill 目录里除 SKILL.md 外可读文件的清单，每项含相对路径与字节数）。模型 SHALL 能用同一工具的 `file` 参数按「skill 名 + 相对路径」读取资源，不新增工具。内置 Skill 的资源 SHALL 随二进制嵌入（与 SKILL.md 同一发布单元），磁盘 Skill 的资源取自其目录。路径 MUST 限定在该 Skill 目录内：`..`、绝对路径、真身落在目录之外的符号链接 MUST 被拒绝，命中 deny 规则的文件 MUST 与不存在同形。资源清单 MUST NOT 列出隐藏文件、真身在目录外的条目与 deny 命中的条目。交互会话、cron 会话与子运行对该 Skill 的可见性 MUST 与现行一致，本需求不改变任何一处的 Skill 发现或权限判定。

#### Scenario: 加载 skill 得到资源清单

- **WHEN** 模型 `skill_load lumir`
- **THEN** 回执含 `base: "builtin:lumir"` 与 `resources`，其中列出 `references/features.md`、`references/config.md`、`references/keys.md`

#### Scenario: 读取资源成功

- **WHEN** 模型 `skill_load` 传 `name: "lumir"`、`file: "references/keys.md"`
- **THEN** 回执的正文是该资源的内容

#### Scenario: 越界路径被拒

- **WHEN** `file` 为 `../x`、`/etc/hosts`、`references/../SKILL.md`，或指向目录外的符号链接
- **THEN** 工具回送 `skill_path_escape`（或与不存在同形的 `skill_file_missing`），不读取任何目录外文件

## MODIFIED Requirements

### Requirement: 内置 Lumir 知识 skill

系统 SHALL 提供编译期嵌入的内置 Skill `lumir`，作为 Skill 发现的第三个来源，优先级低于 user-wide 与 vault-wide（同名被覆盖）。其 description SHALL 进入常驻 Skill 索引，指示模型在涉及 Lumir 自身功能、配置、快捷键或行为边界的请求前加载它。内置 Skill SHALL 是一个目录：`SKILL.md` 只做短路由（运行环境与受保护配置、每个 capability 一行的能力索引、查事实顺序、任务到 reference 的对照表，目标 50–100 行，硬上限 500 行），细节放在 `references/`（功能与边界、配置键表、命令与默认键位），由模型按需读取。目录内全部文件 SHALL 由生成脚本从 `docs/specs/config-reference.md`、`openspec/specs/*/spec.md`、受保护配置表、`src/keys.ts` 与 `src/command-meta.ts` 产出并入库；任一文件与生成输出不一致、出现生成清单之外的多余文件、或 SKILL.md 超过硬上限时文档门禁 MUST 判红。

#### Scenario: 询问 Lumir 功能时先加载 lumir

- **WHEN** 用户在 harness 里问 Lumir 如何快速打开文件
- **THEN** 模型先 `skill_load lumir`，按路由表读取对应 reference，回答中给出的快捷键与命令来自该正文

#### Scenario: 正文漂移被门禁拦截

- **WHEN** 某 capability spec、config-reference 或键位表改动后未重新生成 skill 目录
- **THEN** 文档门禁 FAIL 并指出需重新生成，漂移的文件不限于 SKILL.md
