# 真机验收套件设计（2026-09-16 Alex 裁决通过）

- 日期: 2026-09-16
- 角色: Alex Lee（评审/裁决），AI agent（起草/实现）

## Why

AI-only 模式下（ADR 0004）「待真机验收」清单只增不减，全部压在 Alex 人肉——与「极少测试」的流程定位直接冲突。但清单 9 项里约七成是**行为判定**（某键是否触发某行为、某 toast 是否出现、某文件是否 2s 落盘），只有少数是**手感/审美裁决**。行为判定机器全能做：M116 已实证 KimiCU 驱动真实 app 复验的路径可行。缺的不是能力，是把验收从 session 记忆固化成可执行制品。

本提案不改变「美不美、手感好不好归 Alex」的边界（tests/visual/README.md 同一原则），只把行为判定下沉给 agent。

## 设计

**形态**：`scripts/acceptance/` 下每个验收项一个场景文件（markdown 步骤 + 机器断言定义），由一个 runner 约定串起来：

1. `pnpm tauri dev` 起真实 app（WKWebView，非 chromium 近似），加载桌面验收 vault `/tmp/lumir-m102-acceptance`；
2. 当前 harness 的 computer use 能力（AX 树 / 截图 / 键盘注入）经套件侧的驱动（driver）按场景步骤驱动；
3. 断言分两类：**AX/内容断言**（模式切换、toast 出现、文档内容、磁盘文件落盘轮询）与**截图证据**（留档供 Alex 抽审）；
4. 结果落 `.local/acceptance/<日期>/`（git 外，与 perf 读数 `.local/perf/` 同一惯例）：每场景 PASS/FAIL + 证据截图 + 失败时的 AX dump；摘要表进执行报告（tower review 或 session 汇报）。

**覆盖映射**（backlog「待真机验收」9 项）：

| 验收项 | 归类 |
|---|---|
| 1 Mermaid 点击进源码编辑（含渲染中/失败态） | 可脚本化 |
| 2 公式点击编辑、公式后 Ctrl+B 次数 | 可脚本化 |
| 3 Ctrl+N/P 表格行为 | 可脚本化 |
| 4 表头双击 padding 选中手感 | **Alex 手感** |
| 5 cell 内公式渲染 + 点击编辑 | 渲染与点击可脚本化；手感 Alex |
| 6 Callout 显露、cell 内 `$$`、表格宽度 | 显露/渲染可脚本化；宽度手感 Alex |
| 7 M124 三条恢复路径 | 行为可脚本化；WKWebView 手感 Alex |
| 8 M127 崩溃备份与恢复双动作（自动保存已于 M278 移除） | 可脚本化（磁盘轮询断言） |
| 9 Emacs 键位全套、⌘Z 真机路径、[keys] 实操、⌘/ 面板 | 行为可脚本化（⌘Z 是否被视图层级吃掉可判定）；手感 Alex |

**与现有门禁的分工**：tests/visual 守布局/配色/间距像素（chromium 近似、CI 强制）；本套件守**真实 WKWebView 下的行为正确性**（本地 agent 执行、不进 CI v0）。两者不重叠。

## Non-goals

- 不做输入法（IMK）与触控板手感的机器判定——归 Alex。
- 不进 CI（v0）：macos runner 跑真机 Tauri 成本高、失败模式多（tests/visual/README.md 已论证同类 trade-off）；稳定后二期再评。
- 不引入新测试框架/依赖：复用当前 harness 的 computer use 能力（经套件侧的驱动接入）与既有验收 vault。
- 不替代视觉像素门禁。

## 裁决点

1. **证据是否入 git**：建议不入（截图量大、session 产物），统一落 `.local/acceptance/`，与 perf 读数 `.local/perf/` 同惯例（整个 `.local/` 已在 `.gitignore` 内）；Alex 抽审靠本地目录。备选：摘要表入 git（`docs/backlog.md` 的「待真机验收」节），截图仍留本地。
2. **执行时机**：建议 dogfood 批次每次合并后 + Alex 验收前由 agent 先跑一遍，Alex 只看 FAIL 项与手感项。
3. **场景维护权**：新功能 mission 的 tasks 里必须附带「新增/更新验收场景」一项（随实现同 PR），否则套件会腐烂。

## 评审节点（Alex）

- 本设计裁决通过后，实现走 tower mission（建议并入 dogfood 前置批次）；实现完成的验收动作 = 套件跑通 9 项清单中全部「可脚本化」行，FAIL 为零，Alex 只需确认手感项。

## 实现落地（M135，2026-09-16）

套件已建成，入口与用法唯一来源是 [scripts/acceptance/README.md](../../scripts/acceptance/README.md)
（本文件不复制）。与本文设计的两处实际偏差，记录在案：

1. **驱动通道用 KimiCU 的 MCP server 本体，不是 agent 手调工具**：runner 直接以 stdio JSON-RPC
   起 `kimi-cu mcp`，把「读 AX / 截图 / 注入键鼠」变成脚本可复现的动作。理由：agent 手调的路径
   无法固化成制品，断言也就无法确定性重跑。仍然是「复用 KimiCU MCP」，零新增依赖。
2. **两块能力受工具面限制，只验到渲染/结构层**（场景清单以 [COVERAGE.md](../../scripts/acceptance/COVERAGE.md)
   为准，未收口限制以 [docs/backlog.md](../backlog.md)「待真机验收」为准；全量回归读数以最近一次
   证据目录为准）：
   - 光标/选区（`AXSelectedTextRange`）不在 KimiCU 的 AX 输出里 → 项 3 的「逐 cell 行移动」、
     项 9 的「⌃K 不跨管道符」这类**光标位置**口径无法真机断言；套件只验「按键序列后文档不被
     破坏、源码不泄漏」，精确语义仍由 chromium 侧视觉场景覆盖。
   - 手感/审美（项 4，及 5/6/7 的手感部分）照原裁决不下沉，只留截图。

### 覆盖映射（实现态）

本表是**历史覆盖记录**，不是当前可复核性声明：早期场景的证据目录多已随 `.local` 清理轮换，
引用时按 [openspec-workflow.md](openspec-workflow.md)「证据可复核性」写成
「归档记录报告 PASS（原证据已清理，当前不可复核）」；当前场景清单以
[COVERAGE.md](../../scripts/acceptance/COVERAGE.md) 为准，当前 PASS 证据以最近一次
`.local/acceptance/` 为准。

| 验收项 | 场景 |
|---|---|
| 1 Mermaid 点击进源码编辑 | `01-mermaid-click`（行为全验） |
| 2 公式点击进编辑 | `02-math-click`（渲染层验；⌃B 次数待判定） |
| 3 Ctrl+N/P 表格行为 | `03-table-ctrl-np`（表格结构 + 不破坏；逐 cell 落点不可回读） |
| 5 cell 内公式渲染 + 点击编辑 | 已下沉（M750 退役 `05-cell-math`）：`tests/visual/scenes/m119-table-math.spec.ts` + `m113-table-math-cursor.spec.ts`；手感 Alex |
| 6 Callout 显露 / cell 内 `$$` / 表格宽度 | `06-callout-and-width`（渲染层验；宽度只留证据） |
| 7 M124 恢复路径 | `07-recovery-paths`、`07c-external-reload`（两条全验）。`07b-recovery-saveas` 于 M750 退役——另存为的判据下沉到 `tests/visual/scenes/save-recovery.spec.ts` 与 `save-hardening-save-fallback.spec.ts` |
| 8 M127 崩溃备份链路（M278 起不再含自动保存） | `08c-crash-recovery`、`08d-crash-discard`（两条全验）。`08e-force-overwrite` 于 M750 退役——强制覆盖的两轮确认与「覆盖后再冲突」下沉到 `save-recovery.spec.ts` / `save-hardening-save-fallback.spec.ts`。`08-autosave` 与 `08b-autosave-pause` 断言的是**已移除**的自动保存（磁盘落盘、冲突期暂停），随 change `remove-autosave`（M278）一并删除；「编辑内容不丢」的覆盖由 `43`/`41`/`42`/`46` 的显式保存断言承接 |
| 9 Emacs 键位 / ⌘Z 真机路径 / ⌘/ 面板 / `[keys]` | `09-emacs-keys`、`09b-keys-config`（行为全验） |
| 93 思考块三态（折叠默认 / 展开见原文 / 时长读数在场） | `93-harness-thinking-blocks`（行为全验，2026-10-07） |
| 94 无 reasoning ⇒ 零思考块（反向验证） | `94-harness-thinking-absent`（行为全验，2026-10-07） |
| 95 思考程度 chip 会话态（默认 High / 浮层三档 / 选 Max / 新会话回 High） | `95-harness-thinking-effort`（行为全验，2026-10-07；「新会话回 High」首跑红——M366 修复后转绿。另：「档位 → 请求参数」段不在真机断言，由 core 集成测试 `session_thinking_effort_reaches_request` 覆盖） |
| 4 表头双击选中手感 | 不下沉（Alex） |
