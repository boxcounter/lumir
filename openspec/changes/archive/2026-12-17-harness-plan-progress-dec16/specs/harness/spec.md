## ADDED Requirements

### Requirement: 计划工具与计划状态

系统 SHALL 提供 `update_plan` 工具：每次调用以**全量替换**方式提交条目列表，每项含 `content`（祈使句）、`active_form`（进行时文案）与 `status`（`pending` / `in_progress` / `completed` 三态）。工具 MUST 校验：至多一项 `in_progress`、条目数不超过 20、文案非空且不超过长度上限；违规返回可读错误，不改既有计划。计划 SHALL 属于会话，只存在于会话内存：作为 `plan` 事件推送前端并写入会话快照，webview 重载与切 vault 再切回后据快照恢复；新会话计划为空；提交空列表即清空。计划 MUST NOT 写入 JSONL 留存，应用重启 / 从历史恢复的会话不带计划（零读者，陈旧计划只会误导）。`update_plan` 为只读元工具，MUST NOT 触发批准、MUST NOT 写 vault，子代理工具集默认不含它。ts-rs 导出面 SHALL 含计划条目类型（`PlanItem` / `PlanStatus`）；`plan` 事件沿用事件联合（`src/ipc.ts` 的 `HarnessEvent`）的既有惯例手写，其条目 MUST 引用该导出类型而非重抄形状。

#### Scenario: 全量替换并推送

- **WHEN** 模型调用 `update_plan` 提交三项（一项 `in_progress`）
- **THEN** 前端收到一条 `plan` 事件，进展条显示 `1/3` 之类的读数与该项 `active_form`；后续调用以新列表整体替换旧列表

#### Scenario: 非法计划被拒

- **WHEN** 调用提交两项 `in_progress`
- **THEN** 工具返回错误且既有计划不变

#### Scenario: 重载恢复

- **WHEN** 会话有计划时重载或切 vault 再切回
- **THEN** 快照携带计划，进展条重建同一清单

### Requirement: 模型维护计划的入口

`lumir` skill 正文与系统提示词 SHALL 指示模型在三步及以上的任务开始时调用 `update_plan`、完成每步即更新、全部完成后收尾；单步问答 MUST NOT 要求建计划。正文由 `scripts/gen-lumir-skill.mjs` 生成并随 `--check` 自验。

#### Scenario: skill 正文含计划指引

- **WHEN** 运行 `node scripts/gen-lumir-skill.mjs --check`
- **THEN** 通过，且生成的 skill 正文含 `update_plan` 的使用时机说明

