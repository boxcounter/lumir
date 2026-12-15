# Design: add-harness-self-knowledge

## 1. 受保护配置表（唯一真源）

- 位置：`src-tauri/src/settings_guard.rs`（新文件），`pub const PROTECTED: &[ProtectedKey]`，每项 `{ pattern, reason, manual_entry }`。
- 消费者：`settings_update` 的拒绝回执、skill 生成脚本（经 `cargo run --bin dump-settings-guard` 或 ts-rs 导出的 JSON 读取，二选一由实现期按既有导出惯例定）、单测。
- 白名单同文件 `pub const WRITABLE: &[&str]`（键模式）。一个键若同时命中两表，受保护优先；单测钉住「首批白名单与受保护表无交集」。

## 2. 两件工具

- 注册：与 `permissions_update` 同一条交互路径（`policy_definitions` 旁新增 `settings_definitions`），不进 `TOOL_NAMES`，因此 cron 交接与子运行白名单天然拿不到。
- `settings_read`：无参或 `keys: string[]`；返回 `{ key, effective, file, applies: "immediate"|"restart" }`；密钥字段只回末 4 位（复用 `settings::snapshot_at` 的口径）。只读，按既有只读工具放行。
- `settings_update`：参数 `{ changes: [{ key, value }], reason }`。流程：键逐个过受保护表 → 白名单 → 转换为 `settings::apply_at` 的 patch → 预览（不落盘）生成「旧值 → 新值」→ 批准卡 → 批准后 `apply_at` 落盘。`apply_at` 现有 patch 形状只覆盖设置面板的子集；editor / ui / vault / keys / log 等键需扩展 `parse_patch` 白名单与 `plan_and_apply`，校验仍只走 `config::validate_value`。
- 错误码：`settings_key_protected`（携带 reason + manual_entry 原文）、`settings_key_not_writable`、复用 `apply_at` 的 Blocked / Conflict 码。
- 生效时机：每个白名单键在表里标 `applies`；依据是 config-reference 各键「生效时机」列，单测比对该列防漂移。

## 3. 批准卡

- 新卡形态 `settings_change`，结构对齐现有 `policy_change` 卡（`src/harness-panel.ts`、`src/copy-data.ts`）：逐行「键：旧值 → 新值」+ reason + 需重启提示。文案进 `copy-data.ts` 双语。

## 4. 内置 lumir skill

- 发现：`discover_skills`（`src-tauri/src/harness.rs` 附近）追加内置来源，优先级最低；`harness_skills_list` 自动带出（spec 要求前端只有一个发现来源）。
- 正文：`src-tauri/src/harness/skills/lumir/SKILL.md` 入库，`include_str!` 嵌入。
- 生成器：`scripts/gen-lumir-skill.mjs`。输入：config-reference §1 键表、`openspec/specs/*/spec.md` 的 Purpose 段与 Requirement 标题、受保护表导出、`scripts/lumir-skill-exempt.json`（豁免 capability + 理由）。输出确定性（排序固定，无时间戳）。
- 门禁：`scripts/docs-check.sh` 新增第 10 条——生成器 `--check` 模式比对入库正文，漂移即 FAIL；每个 living capability 必须在正文有段或在豁免清单内。

## 5. 常驻 prompt

- `cron-reference.md` 删去与 `cron_task_create` 描述重复的条目（查重、自包含、notify-then-run），保留：禁止手搓系统级调度、`notice` 原样转达、注册以回执为准。
- `identity.md` 增一条：Lumir 自身有对应能力时不用通用手段绕过；涉及 Lumir 自身问题先 `skill_load lumir`；`settings_key_protected` 回执原样转达。
- `context.rs` 中引用被删条目的断言同步调整。

## 6. AI 入口纪律（硬规则修订，须 Alex 过目文本）

拟加在 AGENTS.md「真机验收套件」节「维护权」条之后：

> - **AI 入口**：新增或修改用户可见功能的 OpenSpec change，其 `tasks.md` 必须包含「AI 入口」一项：harness 里的模型能用上该功能的途径——工具，或重新生成 `lumir` skill 正文（`scripts/gen-lumir-skill.mjs`）；与用户无关的 capability 进豁免清单并写理由。文档门禁判「capability 无条目且未豁免」为 FAIL。

## 7. 验收

- 单测：受保护 / 白名单无交集；受保护键拒绝且文件逐字节不变；拒绝回执含理由原文；生效时机与 config-reference 一致；子运行与 cron 工具集中无两件新工具。
- 生成器：`node --test` 覆盖确定性与 `--check` 判红。
- 真机场景（新增 3 条）：定时提醒走 `cron_task_create`；改字号经批准卡 `15 → 18`；请求换审查模型得到受保护说明且配置不变。真实模型遵从度场景另跑抽样，mock provider 只验工具链路。
