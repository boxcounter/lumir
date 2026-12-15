## ADDED Requirements

### Requirement: 模型的设置工具

系统 SHALL 提供 `settings_read` 与 `settings_update` 两件工具，只在交互发送路径注册，cron 运行与子代理 MUST NOT 获得。`settings_read` 返回生效值与文件值，密钥只回末 4 位。`settings_update` SHALL 复用设置写通道（同一把锁、同一校验源），每次调用弹批准卡逐条展示「键：旧值 → 新值」，用户拒绝则文件逐字节不变；只接受白名单内的键；成功回执 SHALL 写明各键的生效时机（需重启的写明需重启）。

#### Scenario: 调字号经批准生效

- **WHEN** 用户请求把字号调到 18
- **THEN** 模型调用 `settings_update` 写 `editor.font_size = 18`，批准卡显示 `15 → 18`，批准后文件只改该键，回执说明生效时机

#### Scenario: 白名单外的键被拒

- **WHEN** `settings_update` 收到 `last_vault` 或 `cron.tasks`
- **THEN** 整笔拒绝，文件不变

### Requirement: 受保护配置的拒绝与说明

系统 SHALL 维护唯一一张受保护配置表（键模式、理由、手工修改入口），首批包含 `harness.review.*`、`harness.web_access.approval`、`harness.subagents.enabled`、各 provider 的 `api_key`、`harness.web_access.tavily.api_key` 与 providers 结构增删。`settings_update` 命中任一键 MUST 整笔拒绝并返回 `settings_key_protected`，回执携带理由与入口原文；模型 MUST 在回复中原样转达，MUST NOT 改用手编文件等手段绕过。`lumir` skill 的受保护配置节 SHALL 由同一张表生成。

#### Scenario: 请求换审查模型

- **WHEN** 用户请求把审查模型换成另一个模型
- **THEN** `settings_update` 返回 `settings_key_protected`，模型转达「审查模型在 review 档代你批准操作，AI 不能改自己的审批者；请在设置面板的审查分区或手编 config.json 修改」，配置文件不变
