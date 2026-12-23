# Proposal: 设置面板里选择审查模型

- Change ID: add-reviewer-selector-dec22
- 日期: 2026-12-22
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0011](../../../../docs/adr/0011-harness-sandbox-and-auto-review.md) 第 7 节（审查模型）；change `harden-review-output-dec21`（已归档为 `2026-12-22-harden-review-output-dec21`）的方案 2（逐模型 JSON 能力声明）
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
## 节点 2：归档前记录

1. **方案已批准**：节点 1 Alex 2026-12-22「批准。」（方案 A；全局一个 reviewer；由人改，AI 继续被拒；删除保护要做；单独立新提案；形态为自动化节内的独立区域）。实现期没有静默扩 scope：真机场景 1327 来自提案已写的验收条款；文案 D1454–D1466、验收项改号（1324→1328、新增 1327）是实现与合并期的机械处理。
2. **独立 reviewer**：`review-s2`（非作者、只读）。结论 clean / merge，绑定 `cc6a42dfcfff3cd79cd767cc895e0b7b1a5cec0d`（评审范围含实现、规格增量、文案、场景、测试与三张基线）。本记录与任务勾选是归档前唯一的增量（文档层），由同一 reviewer 在归档前确认。轮次记录见 `.local/missions/add-reviewer-selector-dec22/review-final-5c5f35af.md`。
3. **tasks**：1.1–1.7、2.1–2.4、3.1、4.1–4.3、4.5、4.6 全部勾选，无放弃项。
4. **门禁与真机**（证据目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-reviewer-selector-dec22/`）：machine —— `visual-full-final.log` `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`，退出码 0，在 `cc6a42df` 上（该档含 quick 层的全部项）；native —— `native-1328-reviewer-selector-dec22/steps.md`（后台跑道 1/1 PASS）、`native-1327-reviewer-target-stub-dec22/steps.md`（后台跑道 1/1 PASS）、`native-942-self-knowledge-protected-review-model/steps.md`（前台跑道 1/1 PASS）。三场均在 12:00–13:00 窗口跑；1328 跑在 `0cd5a5a6`（其后只改了场景与任务文档，无产品代码变化），1327 通过时用的场景文件最后修改于 12:03:12、通过在 12:03:34、提交在 12:04:33 且之后未再改。未登记前后台等效。
5. **规格对账（归档前读数）**：`node scripts/openspec-archive-check.mjs` PASS（9 份 delta、35 条 MODIFIED、对比 666 段，无静默丢段）；`openspec validate --all --strict` `Totals: 38 passed, 0 failed`；`docs/backlog.md` 归档跟踪队列有且仅有一条本 change 的条目。

## 与提案验收的偏差（如实登记）

- 提案验收写「真机：面板改审查目标后，下一次审查用新目标」。实测验收驱动**无法操作设置面板的原生下拉框**：点开选择器后原生菜单弹出，下一步开始时的窗口状态读取报 `WINDOW_UNAVAILABLE`（按菜单项名点选、弹出后键盘选择，两次都在同一处失败；证据 `native-window.log`、`native-1327-keyboard.log`；套件里也没有任何既有场景操作过原生 `<select>`）。场景 1327 因此从「已配置显式目标」出发，验的是面板读数与下一次审查用该目标；「在面板里改目标并保存」由 `tests/visual` 的「改审查目标并保存」用例（前端发出的 patch 形状）与 `settings.rs` 单测（落盘、换 provider 清 model 覆盖、model 不在清单被拒、删除保护）覆盖。
- 视觉基线：审查模型区两张新基线与删除确认卡一张更新，Alex 2026-12-23「基线通过。」后提交；更新后的删除确认卡与送审图逐像素相同。
## 节点 2：归档后记录

- 归档提交：`5acd5282`（归档目录 `openspec/changes/archive/2026-12-23-add-reviewer-selector-dec22/`、并入后的 `openspec/specs/settings/spec.md`、以及 `docs/backlog.md` 归档队列条目的移除）。
- 包装器输出：`settings: + 1 added, ~ 3 modified`（`Totals: + 1, ~ 3, - 0, → 0`），`Change 'add-reviewer-selector-dec22' archived as '2026-12-23-add-reviewer-selector-dec22'`。
- 修链读数：归档后修链 1 处（`proposal.md` 的 ADR 链接由 `../../../` 改为 `../../../../`），`openspec-links: PASS（校验 796 条相对链接）`。
- 内置 lumir skill：包装器重新生成后无变化。
- 归档后审计：`node scripts/openspec-archive-check.mjs --archived add-reviewer-selector-dec22` → `PASS（3 条 MODIFIED，对比 78 段；人工恢复 0 段，声明认领 0 段）`。
