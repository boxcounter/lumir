# Proposal: 设置面板里选择审查模型

- Change ID: add-reviewer-selector-dec22
- 日期: 2026-12-22
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0011](../../../docs/adr/0011-harness-sandbox-and-auto-review.md) 第 7 节（审查模型）；change `harden-review-output-dec21`（已归档为 `2026-12-22-harden-review-output-dec21`）的方案 2（逐模型 JSON 能力声明）
- 依赖: `harden-review-output-dec21` 已归档；本 change 在其之上改 settings 的受保护配置条与写通道条

## 先看这里

现在换审查模型只能手编 `config.json` 的 `harness.review.provider` / `harness.review.model`。设置面板没有这个入口，AI 的设置工具又被受保护键拒绝。本 change 在设置面板的「自动化」节加一块「审查模型」区域，让人直接选；AI 仍然不能改。

## Why

- 换审查模型是低频但确实要做的操作（换模型、换 provider、回到跟随会话），现在得开文件改 JSON，入口难找，面板上也看不到当前实际生效的审查目标。
- 方案 2 把 JSON 对象输出做成逐模型声明之后，「审查用哪个模型」和「这个模型有没有声明 JSON 能力」是两件事，放在一起看才有意义。
- 归档前的 settings 规格里受保护键的手工入口原文写的是「设置面板的审查分区」，说明当初设计预留了面板入口，只是没有实现；上一个 change 临时把文案改成手编，本 change 把它补齐。

## What Changes

1. **自动化节新增独立「审查模型」区域**。不改变四个自动化开关的数量、顺序与归属；不新增顶层分区（面板规格写死单页三节，视觉场景断言分区标题恰好三个）。位置在两个命名目标之后、网页访问之前。
2. **两个选择器**：目标 provider（默认「跟随当前 provider」）、目标模型（默认「目标 provider 的生效模型」）。默认值用删键表达，不把当前值快照进配置。
3. **选项口径与两个命名目标一致**：provider 只列合法、非 `mock`、未被装载期忽略的条目；模型只来自目标 provider 的清单，不另建可用模型表。文件里悬空的值保留并标「不存在，已回落」，不静默改写；换 provider 时清掉该组模型覆盖。
4. **一行生效说明**：实际生效的 provider 与模型、跟随当前还是显式指定、该模型是否声明了 JSON 对象输出以及当前协议是否支持、「下一次审查生效」，并写明 AI 不能修改审查模型。
5. **写入走现有设置写通道**：`SettingsPatch` 新增与命名目标同形的强类型字段，revision 覆盖这两个键；只改草稿，点保存才写；校验仍以 Rust 装载期校验为唯一来源。
6. **删除保护**：`ProviderReferences` 增加审查引用；删除被审查目标显式指向的 provider 时，必须选替代目标（跟随当前或另一个 provider），与两个命名目标一致。
7. **受保护键入口文案改回指向设置面板**；`settings_update` 命中 `harness.review.*` 仍整笔拒绝。面板的强类型字段不在 AI 工具的写入形态里。
8. **文档**：`docs/specs/config-reference.md` 的「怎么换审查模型」改为面板入口优先、手编兜底；重新生成内置 `lumir` skill。

## 不做什么

- 不做按 vault 的审查模型：全局一个。
- 不让 AI 改审查模型，也不加「批准卡放行 AI 改审查模型」。
- 不自动探测模型能力，不改审批档位语义，不改审查提示词。
- 不改四个自动化开关，不新增顶层分区，不改模型清单编辑面。

## 裁决记录

- 2026-12-22 Alex：选方案 A；全局一个 reviewer；由人改，AI 继续被拒；删除保护要求做；单独立新提案；形态采纳建议（自动化节内的独立区域）。

## 验收

- 单测：草稿与保存往返、默认删键、悬空值保留、换 provider 清模型覆盖、删除保护要求替代目标、AI 仍被拒。
- 视觉：自动化节新区域的基线需 Alex 过目后更新。
- 真机：面板改审查目标后，下一次审查用新目标；既有受保护键场景改为断言 AI 仍被拒且入口文案指向面板。
- 门禁：`scripts/gate.sh quick` 与 `visual` 全绿。

## 影响面

- 后端：`settings.rs`（快照、patch、校验、删除引用面）、`settings_guard.rs` 与 `protected.json`（入口文案）、`src/bindings/**`。
- 前端：`src/settings-panel.ts`、`src/copy-data.ts`、`文案-Copy.md`。
- 文档：`docs/specs/config-reference.md`、内置 `lumir` skill。
- AI 入口：豁免。审查目标选择是用户操作，AI 工具仍被拒。
