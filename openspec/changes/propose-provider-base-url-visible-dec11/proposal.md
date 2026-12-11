# Proposal: 把 provider 的 Base URL 字段从折叠的高级设置移到基础区

- Change ID: `propose-provider-base-url-visible-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

Alex 在配置 provider 时发现 Base URL 放在默认折叠的「高级设置」里，而配置 provider 时用户需要看到并填它。核实结果对「它是否必填」给出一个更窄的结论：**只有 `generic`（兼容端点）预设的 Base URL 是必填的**，`kimi` / `deepseek` / `anthropic` 留空会自动回落官方地址。所以「必填项藏在折叠区」这一句话只在 `generic` 预设上成立，但它仍是一个真实的问题：把 `generic` 这个最常用来自接本地模型（Ollama / LM Studio）或公司网关的预设的必填项，藏进默认折叠的区块，确实不合理。

现状事实（代码证据）：

- Base URL 字段目前渲染在高级区，且高级区默认折叠。`src/settings-panel.ts:2365` 在基础区（API Key、模型清单）之后调 `renderAdvanced`，`renderAdvanced`（`src/settings-panel.ts:2628-2806`）里放预设（只读）、Base URL、Wire 方言三样，折叠态变量 `advanced` 默认 `false`（`src/settings-panel.ts:1906`）。
- 只有 `generic` 预设没有官方地址、Base URL 必填。`src-tauri/src/config.rs:671-679` 的 `official_base_url`：`kimi` → `https://api.moonshot.cn/v1`、`deepseek` → `https://api.deepseek.com`、`anthropic` → `https://api.anthropic.com`，`generic` / `mock` 返回 `None`。校验在 `src-tauri/src/config.rs:3827-3838`：generic 条目已填 Key 或模型却没写 Base URL 即阻断级 `harness_base_url_required`；完全空的 generic 条目例外（「刚点添加、还没填」的半成品，允许保存）。
- 运行时对官方预设确有「留空回落官方地址」：`src-tauri/src/harness/llm.rs:783-788` 在 `entry.base_url` 为空时 `or_else(|| entry.preset.official_base_url())`。所以「我们没有按 provider 自动提供默认 base url 的能力」对 `kimi` / `deepseek` / `anthropic` 不成立，只对 `generic` 成立。

这个修正改变了方案的重心：不是「给一个必填项挪位置」，而是「把 `generic` 的必填项、以及官方预设的『可覆盖官方地址』这一个字段，统一从折叠区提到始终可见的基础区」。

## What Changes

1. **Base URL 字段从高级区移到基础区**（`settings`「模型接入的编辑面」MODIFIED）：基础区 SHALL 含 API Key、模型清单与 Base URL；高级区只保留预设（只读）与 Wire 方言，仍默认折叠。前端把 `renderAdvanced` 里的 Base URL 字段块搬进基础区（`src/settings-panel.ts:2362-2366` 的渲染顺序），校验逻辑与 patch 通道不动。
2. **必填标识按预设呈现，不新增标记**：字段已有按预设区分的 placeholder 与说明——`generic` 的 placeholder 是「必填，例如 http://127.0.0.1:8080/v1」（`src/copy-data.ts` D762），说明是「generic 预设在已有 Key 或模型时必填；完全空的条目可以先保存，之后再补」（D764）；官方预设的 placeholder 是「{url}（官方地址）」（D763），说明是「留空 = 使用官方地址（{url}）」（D765）。移到基础区后这些直接可见，不再加星号或「必填」徽标——因为 `generic` 的「必填」是**有条件的**（已有 Key 或模型才必填，完全空的条目允许先保存），字面星号会把这条条件讲错。
3. **为空时保存的行为不变**：`generic` 已有 Key 或模型时 Base URL 为空 → 保存被拒（现有 `harness_base_url_required`）；完全空的 `generic` 条目 → 允许保存（半成品）；`kimi` / `deepseek` / `anthropic` 为空 → 回落官方地址。本 change 只改字段位置，MUST NOT 改这套校验。
4. **高级区折叠钮文案去掉 Base URL**（`src/copy-data.ts` D754）：「高级 · 预设 / Base URL / Wire 方言」改为「高级 · 预设 / Wire 方言」。

## Non-goals

- **不新增「按 provider 自动填充默认 base url」的能力**：官方预设的官方地址回落已存在（`official_base_url`），本次不引入「把官方地址自动填进输入框」的新形态，也不为 `generic` 造一个不存在的默认值。
- 不改 Base URL 的校验、patch 形状、写通道与 revision 语义（`settings`「设置写通道」条不动）。
- 不动 Wire 方言与预设的字段位置（Wire 方言是真正的「高级」设置，留在折叠区；预设只读、已同时在表单头显示）。
- 不做视觉重设计，不引入原型。

## Impact

- 影响的 specs：`settings`（两处 MODIFIED：`模型接入的编辑面`、`设置面板的形态、范围与阅读栏宽例外`）。
- 影响的代码：`src/settings-panel.ts`（基础区/高级区字段搬运）、`src/copy-data.ts`（D754 文案）；校验与 patch 在 `src-tauri/src/config.rs` / `src-tauri/src/settings.rs` 均不改。
- 关联约束：无。不触碰性能合同（ADR 0002 第 6 条）、不改写源文件（ADR 0003 §3）、配置即数据（ADR 0002 第 5 条）均不受影响。
- 需更新的验收/视觉场景：
  - 真机验收 `scripts/acceptance/scenarios/264-first-run-provider-config.md`：删掉「展开『高级 · 预设 / Base URL / Wire 方言』段」这一步（`scenario:116-123`），Base URL 现在始终可见，可直接填；该步的 target 名 `^▸ Advanced · preset / base URL / wire API$`（`scenario:118`）随之废弃。
  - 视觉 `tests/visual/scenes/m734-settings-panel.spec.ts`：`line 1130-1131` 的「Base URL 恢复默认」断言目前先点 `.lumir-set-adv-toggle` 再找 `#lumir-set-base-url`，改为直接找（Base URL 不再藏在折叠区）；`line 499`（wire 下拉仍在高级区）与 `line 526-527`（预设只读仍在高级区）不变。
  - 视觉像素基线 `tests/visual/baselines/m734-settings-panel.spec.ts-snapshots/`：显示 provider 表单的基线（基础区多一个字段、高级区折叠钮文案变化）需重截；基线 `--update` 是人肉裁决点，实现后截图先 Alex 过目再更新（`tests/visual/README.md`）。

## 节点 1：提案评审

**裁决点：Base URL 移到基础区的范围**（是否所有预设都移，还是只移 `generic`）。

- 选项 A（推荐）：**所有预设都把 Base URL 移到基础区**。理由：表单布局一致，不出现「为什么这个 provider 有 Base URL 那个没有」；字段本身已按预设给出正确 placeholder/说明（官方预设显示「留空 = 官方地址」，`generic` 显示「必填」），移到基础区即自动正确；官方预设用户要指向代理/网关时也不用先展开高级区。
- 选项 B：**只把 `generic` 的 Base URL 移到基础区**，`kimi` / `deepseek` / `anthropic` 仍留在高级区。理由：官方预设的 Base URL 极少改，留在折叠区减少基础区噪声。代价：表单字段数按预设不同（布局不统一），spec 表述变条件式，实现略复杂。

推荐 A。若 Alex 选 B，spec 增量把「基础区 SHALL 含 Base URL」改为「`generic` 预设的基础区 SHALL 含 Base URL，其余预设仍留在高级区」，并把本 proposal 的 What Changes 第 1 条相应收窄。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔commit hash；已合并写 merge hash〕 |
| released | 否 | 〔版本号 + release index；本批不打包写原因〕 |
| machine PASS | 否 | 〔GATE RESULT 原文行 + 退出码；或命令 + 计数 + 日志〕 |
| native PASS | 否 | 〔场景 id + .local/acceptance/... 的 status.txt；无真机项写原因〕 |
| archived | 否：待归档 | 〔归档提交 hash + --archived PASS 读数；归档前写「否：待归档」〕 |

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节。
