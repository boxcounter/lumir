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

## 节点 1：提案评审（2026-12-11 已裁决）

Alex 原话：「采纳 A。」（2026-12-11，裁决点「Base URL 移到基础区的范围」选 A：所有预设都把 Base URL 移到基础区）。依 AGENTS.md「已裁决事项不等开工口令」，实现随节点 1 通过后立项。

**裁决点：Base URL 移到基础区的范围**（**已裁决：A**）：

- 选项 A（已采纳）：**所有预设都把 Base URL 移到基础区**。理由：表单布局一致，不出现「为什么这个 provider 有 Base URL 那个没有」；字段本身已按预设给出正确 placeholder/说明（官方预设显示「留空 = 官方地址」，`generic` 显示「必填」），移到基础区即自动正确；官方预设用户要指向代理/网关时也不用先展开高级区。
- 选项 B（未采纳）：**只把 `generic` 的 Base URL 移到基础区**，`kimi` / `deepseek` / `anthropic` 仍留在高级区。理由：官方预设的 Base URL 极少改，留在折叠区减少基础区噪声。代价：表单字段数按预设不同（布局不统一），spec 表述变条件式，实现略复杂。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `76c1a3f5`；分支 `impl-provider-base-url-visible-dec11`：实现 `a4a387b0` + 基线/P3 `619702f1`） | 实现面评审绑 `a4a387b0`；`619702f1` 只含 7 张基线 + 两条 P3（见要件 2） |
| released | 否：本批不打包 | — |
| machine PASS | 是（visual 档唯一红项 = editing-oracle IME settle 墙钟 flake，判环境 INVALID，不计产品 FAIL） | gate quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（归档后 master 复跑，`CARGO_TARGET_DIR=/tmp/lumir-target-archivist`）；gate visual `GATE RESULT: 15/16 PASS（SKIP 0）` exit 1，唯一红 `editing-oracle.spec.ts:1099` IME settle 墙钟 60ms 负载 flake，判环境 INVALID（证据 `.local/probes/ime-oracle-dec11/report.md`；master 已合负载复核 `17ae9d6e`） |
| native PASS | 是：场景 264 PASS（36 断言） | `.local/acceptance/2026-12-11/264-first-run-provider-config/status.txt` = PASS |
| archived | 是（归档提交 `02e3c6b2`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 57 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11「采纳 A。」（裁决点「Base URL 移到基础区的范围」选 A：所有预设都把 Base URL 移到基础区），记录于本 proposal「节点 1」节与合并 `098ba92a`。实现期无静默扩 scope——diff 只含字段位置搬运（`src/settings-panel.ts`）、D754 文案（`src/copy-data.ts` + `文案-Copy.md` 40 行意图列）、264 删展开步、m734 断言定位 + 1613 fixture 修正，与「What Changes / Non-goals」一致（独立评审 r1 §1/§3 逐项核对）。
2. **独立 reviewer**：reviewer = `review-base-url`（非作者），r1 结论 clean / merge（无 P1/P2），评审 tip `a4a387b0`，评审文件 `.local/reviews/dogfood-dec11/review-base-url-r1.md`。tip 之后 commit `619702f1` 只含 7 张基线 `--update`（2.3，Alex 2026-12-11 22:00「截图我没有异议，可以更新视觉基线。」）+ 两条 P3（F1 场景 264 补「Base URL 无需展开即在位」正观测、F2 tasks 1.3 措辞改「保持文档准确，非门禁要求」），无实现面改动，lead 已核对无需重审。
3. **tasks 完成**：tasks.md 13 项全勾（2.3 基线已更新、3.3 visual 15/16 唯一红为 IME settle flake 判 INVALID、3.4 真机 264 PASS、3.6 节点 2 记录已填）；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。visual 唯一红项按「失败与 finding 归类」计**环境 INVALID**（负载敏感阈值 flake，master 既有），不计产品 FAIL。真机证据目录 `.local/acceptance/2026-12-11/264-first-run-provider-config/`。
5. **规格对账（归档前读数）**：settings 2 条 MODIFIED（`模型接入的编辑面`、`设置面板的形态、范围与阅读栏宽例外`）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` `Totals: 43 passed, 0 failed (43 items)`、退出码 0（合并 master 后）；`scripts/docs-check.sh` `docs-check: PASS`、退出码 0；`openspec-archive-check` 门禁模式 `PASS（扫过 27 份 delta，32 条 MODIFIED，对比 717 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

### 归档后 — 2026-12-11：

- 合并提交：`76c1a3f5`（`git merge --no-ff`，五要件指针见提交信息）。
- 归档提交：`02e3c6b2`（父提交 `76c1a3f5`）；归档目录 `openspec/changes/archive/2026-12-11-propose-provider-base-url-visible-dec11/`，并入后的 living spec `openspec/specs/settings/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs propose-provider-base-url-visible-dec11`，exit 0）：`Task status: ✓ Complete`；`settings: update`（`~ 2 modified`）；`Totals: + 0, ~ 2, - 0, → 0`；`Change 'propose-provider-base-url-visible-dec11' archived as '2026-12-11-propose-provider-base-url-visible-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-11-propose-provider-base-url-visible-dec11：2 条 MODIFIED，对比 57 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-11）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12；编排方给出 14/14 为合并前读数，合并 master 后 quick 增 IME settle 负载复核自测一项，故终值 15/15）。
- 新建 capability Purpose 核对：不适用（只改既有 `settings`，无新建 living spec）。
