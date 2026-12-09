# Proposal: `generic` 预设的用户可见标签改名「兼容端点（OpenAI / Anthropic）」

- Change ID: rename-generic-preset-label-dec09
- 日期: 2026-12-09
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**Alex 2026-12-09 已裁决**，原话：「改。」
> 裁决范围 = 编排方提案：把 `generic` 预设的用户可见标签从「OpenAI 兼容」/「OpenAI-compatible」
> 改为「兼容端点（OpenAI / Anthropic）」，英文对应取同义短句（本提案取「Compatible endpoint (OpenAI / Anthropic)」）
> 并同步改写引用旧标签的文案；预设 id `generic` 与配置语义不变。
>
> 实现期追加裁决（2026-12-09）：列表行截断实测送裁后，**Alex 原话「1」**——provider 列表行改用短标签
> 「兼容端点」/「Compatible」（copy D1155，新号接 D1154 末位），添加表单 / 编辑表单头 / 只读预设字段与
> 行的 aria-label 继续用完整标签 D725。两个展示面的合同见 [design.md](design.md) D1。

## Why

`generic` 预设从 change `add-harness-anthropic-messages-dec08`（2026-12-09 归档）起同时支持三类 wire：
`chat_completions` / `responses`（OpenAI 系）与 `anthropic_messages`（Anthropic Messages 方言，如 MiniMax M4）。
但设置面板的预设标签（copy D725）仍写「OpenAI 兼容」/「OpenAI-compatible」，读者会以为它只能接 OpenAI 兼容端点——
Anthropic 兼容端点这一半能力在标签上不可见，与其支持的 wire 档位矛盾。

同一旧表述被另外三处用户可见文案引用（D696 / D907 / D937：缺 `base_url` 的发送错误与两条保存 / 诊断提示），
改名后若只改标签，错误提示会称一个界面上已不存在的预设。living spec `harness` 的「provider 条目与预设」条
也有两处随之过时：api_key 为空不发送头的理由只提「本地 OpenAI 兼容端点」；`base_url` 空串回落到官方地址的
预设枚举只列 `kimi / deepseek`，漏了同样自带官方地址的 `anthropic`。

## What Changes

1. **预设标签改名**（copy D725）：
   - 中文：「OpenAI 兼容」→「兼容端点（OpenAI / Anthropic）」
   - English：「OpenAI-compatible」→「Compatible endpoint (OpenAI / Anthropic)」
   - 消费点 `src/settings-panel.ts` 的添加表单预设按钮、编辑表单头与只读预设字段（完整标签）；
   - 新增 copy D1155「兼容端点」/「Compatible」只用于 provider **列表行**的可见标签：列表栏固定 176px，
     完整标签会把 provider id 与标签本身一起挤成省略号（实测 id 45/70、标签 96/150）；行的 `aria-label`
     仍拼完整标签 D725（两个展示面见 design.md D1）。
2. **引用旧标签的文案同步改写**（copy D696 / D907 / D937）：把「OpenAI 兼容预设」改为「兼容端点预设」、
   「OpenAI-compatible」改为「compatible-endpoint」，句子其余信息（缺 `base_url` 的后果 / 该预设没有官方地址）逐字保留。
   D937 的英文列另把 provider 改为 preset（`A compatible-endpoint preset needs…`），与中文列「预设」对齐——
   这是本 change 唯一超出「逐字保留」的一处措辞修正，在此明账（评审 r1 P3-4）。
3. **后端诊断 message 同步措辞**（`src-tauri/src/config.rs` / `src-tauri/src/harness/llm.rs` 的 4 条）：
   这些 message 按 `ui-language` 规格是诊断日志内容与未知 code 的兜底、不直接上屏；同步只为不留旧标签字样。
4. **验收场景断言同步**：场景 264 的「选 OpenAI 兼容预设」点击目标改用新 English 完整标签；
   列表行断言改为锚定行的读屏名（`id, 完整标签, 状态` 一次命中，不再用会被编辑表单头满足的裸子串）；
   场景 250 / 264 的预设组描述统一为四档（Kimi / DeepSeek / Anthropic / 兼容端点）。
5. **living spec 表述修正**（harness，MODIFIED「provider 条目与预设」整块复制）：
   - 「本地 OpenAI 兼容端点」→「本地兼容端点（OpenAI / Anthropic）」；
   - 「kimi / deepseek 落到官方地址」→「kimi / deepseek / anthropic 落到官方地址」。
6. **settings 规格增量**（MODIFIED「provider 的增删改与稳定 id」整块复制）：把两个展示面的合同写进 living spec——
   列表行可见预设标签用短标签 D1155，行的 `aria-label` 与添加表单预设选择 / 编辑表单头 / 只读预设字段用完整标签 D725；
   短标签 MUST NOT 把预设支持的能力说得更少。新增一条 Scenario（评审 r1 P2-1）。
7. **视觉基线刷新**：列表行与编辑表单头的标签文字变化使 m734 的 9 张元素基线成为旧画面
   （评审 r1 阈值 0 实测 483–1881 像素差，默认容差内通过）。基线更新是人肉裁决点：**Alex 2026-12-09 过目后原话「更新」**，
   已刷新这 9 张（04-empty / 09-validation-error 不变），未动其它基线。

## Non-goals

- **不改预设 id `generic`**：它是配置里的稳定身份，改名只在用户可见标签层。
- **不改配置语义**：`generic` 的官方地址、缺省 wire、`configured` 判据、wire 支持档位逐字不变。
- **不新增 / 拆合预设**：仍是 kimi / deepseek / anthropic / generic / mock 五档。
- **不改设置面板布局与截断策略**：provider 列表的 ellipsis / 栏宽是既有设计，不在本 change 内调。
- **不改历史制品**：`design/prototypes/model-automation-settings-oct24.html` 与 `openspec/changes/archive/**` 里的
  旧标签是当时现场，不回写。

## Impact

- 影响的 specs：`harness`（MODIFIED ×1：「provider 条目与预设」）、`settings`（MODIFIED ×1：「provider 的增删改与稳定 id」）。
- 影响的代码 / 制品：`src/copy-data.ts`、`文案-Copy.md`（D696 / D725 / D907 / D937 + 新增 D1155）、`src/settings-panel.ts`（列表行短标签 / 其余面完整标签）、
  `src-tauri/src/config.rs` / `src-tauri/src/harness/llm.rs`（诊断 message 措辞）、
  `scripts/acceptance/scenarios/250-settings-panel-provider-crud.md` 与 `264-first-run-provider-config.md`、
  `tests/unit/copy.test.ts`、`tests/visual/scenes/m734-settings-panel.spec.ts`（列表行 id 不截断 + aria-label 完整标签的结构断言）。
- 关联约束：`ui-language` 规格（后端 message 不上屏、deck ↔ 文案表漂移门禁）；REVIEW.md「同一语义两处真源」条
  （标签只有 D725 一个真源，引用它的文案按同一措辞改写）。
- 不影响的既有行为：preset 解析 / 迁移、wire 选择、`configured` 派生、设置面板的增删改与保存链路。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 工作分支 `rename-generic-preset-label-dec09`：实现 + 制品 `ba06fc8a`，基线刷新 `85b70a14`，r1 返修 `52127bc5`，返修记录 `df634e2a`，P3-6 修正 `04bcacd2`；合并 `1097adc6`（master） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 合并后 `scripts/gate.sh quick`：`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`.local/missions/batch-dec08/gate-quick-after-rename-merge.log`，master `1097adc6`）；视觉（9 张 m734 基线按 Alex「更新」刷新后复跑）：`GATE RESULT: 15/15 PASS（SKIP 0）` exit 0，全量模式含像素对比、2231 ✓ / 0 ✘ / 0 pixel-skip（`.local/reviews/rename-generic-preset-label-dec09/gate-visual-post-update.log`）；单测 2485/2485、acceptance `--check` 344、`validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`；CI（master `1097adc6`）：docs-check 48308661248 / visual 48308661219 / perf 48308661230 / rust 48308661262 均 success（visual 于 2026-12-09 21:42 出终态，见归档前记录第 4 条） |
| native PASS | 是 | 场景 250 + 264 真机 PASS（master `63d1c76f`，2026-12-09 21:30；`.local/acceptance/2026-12-09/{250-settings-panel-provider-crud,264-first-run-provider-config}/status.txt` = PASS；日志 `.local/reviews/rename-generic-preset-label-dec09/native-250-264-master-63d1c76f.log` 结论 2/2 PASS）；264 首跑失败系既有测试 oracle 缺陷（陈旧副标题串），修复合并 `8b575463` 后 PASS，不计产品 FAIL |
| archived | 是 | 归档提交 `99f3d5b2`；`--archived` PASS（2 条 MODIFIED / 47 段 / 人工恢复 0 / 声明认领 0） |

**归档前（五要件）** — 2026-12-09：

1. **方案已批准**：节点 1 Alex 2026-12-09「改。」（`generic` 预设标签改「兼容端点（OpenAI / Anthropic）」/「Compatible endpoint (OpenAI / Anthropic)」并同步改引用旧标签的文案）；实现期追加裁定 Alex 2026-12-09「1」（provider 列表行用短标签 D1155「兼容端点」/「Compatible」，添加 / 编辑 / 只读面与行的 `aria-label` 保留完整标签 D725，见 design.md D1）。范围即本 proposal 的 What Changes 1–7，实现期未再扩 scope。
2. **独立 reviewer**：r1 changes-requested 绑 tip `b1ba34d9`（P1-1 = 9 张 m734 基线仍是旧标签画面、靠容差通过；P2-1 = settings 缺两个展示面的增量），`.local/reviews/rename-generic-preset-label-dec09/review-r1.md`；返修后 r1-delta **clean / merge** 绑 tip `df634e2a`（同文件；P1-1 / P2-1 / P3-1…5 全部关闭）。r1-delta 的 P3-6 / P3-7 为不阻塞观感项：P3-6（英文列混全角右括号）由 `04bcacd2` 修正；P3-7（新 Scenario 前缺空行）`04bcacd2` 的 diff 实际只含 P3-6，本归档分支补上该空行（纯空白改动，重跑 `validate` / `archive-check` 后读数不变红）。
3. **tasks**：全部勾选（`openspec list` 读 `✓ Complete`）。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行，两者分列、不互替。264 首跑 FAIL 归**测试 oracle 缺陷**（设置空态等待串自 2026-11-28 起过期，非产品缺陷），修复合并 `8b575463` 后 PASS，不计产品 FAIL。CI（master `1097adc6`）：docs-check `48308661248` / visual `48308661219` / perf `48308661230` / rust `48308661262` 结论均 `success`（visual 于 2026-12-09 21:42 完成；本条落笔时它仍在 `in_progress`，终态为后补读数）。
5. **规格对账（归档前读数）**：delta = harness 1 + settings 1 条 MODIFIED（settings 为 r1 P2-1 新增，整块复制现行 living spec 加一段两面合同 + 一条 Scenario）；`node scripts/openspec-archive-check.mjs` 门禁模式 PASS：`openspec-archive-check: PASS（扫过 3 份 delta，4 条 MODIFIED，对比 83 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 33 passed, 0 failed (33 items)`；`docs/backlog.md` 归档跟踪队列本条有且仅有一条。

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。

**归档后** — 2026-12-09：

- 归档提交：`99f3d5b2`。
- 包装器输出：`Task status: ✓ Complete`；`Totals: + 0, ~ 2, - 0, → 0`；`Change 'rename-generic-preset-label-dec09' archived as '2026-12-09-rename-generic-preset-label-dec09'.`
- 修链读数：`归档后修链 0 处（扫过 5 篇 Markdown / 3 条相对链接）`；`openspec-links: PASS（校验 748 条相对链接，全部可达）`。
- `--archived`：`PASS（openspec/changes/archive/2026-12-09-rename-generic-preset-label-dec09：2 条 MODIFIED，对比 47 段；人工恢复 0 段，声明认领 0 段）`（2026-12-09 21:33）。
- 归档后 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 32 passed, 0 failed (32 items)`。