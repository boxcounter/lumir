# Proposal: eink 主题下让错误一眼可辨（单色标记 + 保存被挡时的指引）

- Change ID: `add-eink-error-markers-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

Alex 在 eink 主题下遇到两个现场：设置面板里 provider 名称含大写字母或空格时，错误句看起来和普通提示一样，用户只知道保存不了，找不到原因；harness 面板里 key 所属的 coding plan 额度用完，报错也是普通文字样式。Alex 已裁决 eink 保持**严格单色**，不引入红色等强调色。

**根因（已用代码与渲染取证）**：eink 主题把错误语义色整体映射成了正文黑。`--danger` 在 eink 为 `#000000`、`--danger-tint` 为 `transparent`（src/style.css:130-131），而全部错误呈现面只靠这两个 token 区分于普通文字。结果是错误句的计算样式与正文只差字号：设置面板字段错误句 `color: rgb(0,0,0)`、11.5px、字重 400、无边框，紧跟其上的提示句是 `rgb(110,110,110)`、11px（Playwright 计算样式实测，见 `.local/reviews/dogfood-dec11/eink-errors/computed-styles.json` 的 `S1-field-error/eink`）。harness 错误行 `.lumir-hp-error` 在 eink 为 12px 黑字、无底、无边（src/harness-panel.css:1024-1030）。

**问题不止两处**。审计到的受影响面（逐项样式与证据见 design.md §1）：

- 设置面板：字段错误句、输入框错态边线（eink 下 1px 黑，与所有输入框的默认边线相同）、模型行错误句、顶部错误横幅（1px 黑框，和同页所有卡片的边框一样）、底栏「需要修正（N 项）」状态。
- harness 面板：transcript 错误行、能力闸拒绝的图片卡片错态（边框与普通卡片同为黑）。
- 全局：错误 toast 与普通 toast 是同一个黑底白字块（`ToastTone` 只有 `neutral` 与 `success` 两档，src/main.ts:1947），3.5 秒后自动消失（src/main.ts:2112）。
- 其他：文件树重命名非法名的行内错误、崩溃备份失败横幅、退出确认框的失败状态行。

另有一个**与主题无关**的缺陷，渲染时顺带证实：设置面板「写盘失败」（保存调用抛错）只在正文顶部出一条横幅，没有滚动或聚焦（src/settings-panel.ts:3541-3545、横幅在 :2047-2053），底栏状态仍写「有未保存的修改」。用户若已滚到页面下半部，看不到任何失败信号。截图见 `.local/reviews/dogfood-dec11/eink-errors/screenshots/settings-save-error-banner-eink.png`。

## What Changes

1. **eink 下统一的单色错误标记**（`ui-design-system` ADDED「错误态在 eink 下的单色表达」）：错误句加「✕」字形前缀与半粗字重；块级错误（字段错误句、harness 错误行）加 3px 实心左条；错态输入框边线加粗到 2px；横幅加 5px 左条；底栏错误状态加字形与半粗字重。零新色值、零新灰、零新文案键。
2. **错误 toast 成为独立档位**（同一 requirement）：`ToastTone` 增加 `error`，带字形与左条，停留时长与带动作按钮的 toast 一致（8 秒，现有 8000ms 档，src/main.ts:2112）。已有的 `errorText(...)` 调用点逐个归类。
3. **保存被挡与保存失败的指引**（`settings` ADDED「保存被挡与保存失败的指引」）：被挡时顶部横幅汇总每一处错误（字段名加原因，可点击跳转），底栏错误状态旁给「转到第一处」；写盘失败时横幅粘在正文区顶部、底栏转为错误态「保存失败」。
4. **harness 错误行的可辨认**（`harness` ADDED「错误行的单色可辨认」）：错误行取上述标记；错误之后又有新消息时仍可一眼找到。工具调用失败行已有「✕」字形，不改。

三主题的取舍见下方裁决点 2：本提案默认只给 eink 加标记，light 与 dark 的现有红色外观不变。

## 裁决点（给 Alex）

材料：交互原型 `.local/reviews/dogfood-dec11/eink-errors/prototype.html`（页内按钮切场景、主题、方案），截图在同目录 `prototype-shots/`。

**裁决点 1：单色表达方案**。四个候选，详细对比见 design.md §3。

| 方案 | 做法 | 实现面 |
|---|---|---|
| A 字形加字重 | 错误句前加「✕」，字重半粗，无容器 | 纯 CSS，最小 |
| **B 左粗条加字形加字重（推荐）** | A 之上，块级错误加 3px 实心左条，错态输入框 2px | 纯 CSS，小 |
| C 反色「错误」标签 | 黑底白字小标签 | 需要新文案键与标记节点，中等 |
| D 虚线框加字形 | 1.4px 虚线框包住错误句 | 纯 CSS，但引入新线型 |

推荐 B 的理由：它在页面里造出一条竖向的粗黑条，扫视时比前缀字形显眼；它沿用了 eink 里已有的语言，harness 的「留存健康警示块」已经用 3px 左条表达警示（src/harness-panel.css:2348-2354），工具失败行已经用「✕」表达失败。不选 C：eink 里黑底白字块已经表示「当前项」「主按钮」（如 provider 列表的「当前」徽标），再用它表示错误会让同一视觉语言承担两种相反的含义。不选 D：虚线是 eink 九条规则里没有的新线型，e-ink 屏上的表现未验证，且 Chromium 在 1x 屏会把 1.4px 取整成 1px（实测 `borderTopWidth` 为 1px）。

**裁决点 2：标记范围**。推荐只在 eink 加标记，light 与 dark 不动。理由：问题只出在 eink（红色在另两个主题里已经承担了区分作用），不动它们就不需要更新 light / dark 的像素基线。代价：三主题的错误表达不再同构。若选「三主题都加」，视觉基线更新面显著变大，且基线更新本身是你的人肉裁决点。

**裁决点 3：是否包含保存被挡与保存失败的指引**。推荐包含。理由：只加标记解决不了「用户不知道错在哪个字段」，而汇总加跳转加底栏错误态是最直接的补救；写盘失败看不见是独立缺陷，顺手修比另立项成本低。代价：新增数条界面文案（中英各一）与一组交互行为，属于行为变更，所以放在你的裁决面里。

**裁决点 4：错误 toast 的停留时长**。推荐错误 toast 停留 8 秒（现有带动作按钮的 toast 就是 8 秒）。理由：现有 3.5 秒对「读懂错误并决定怎么办」偏短，e-ink 屏刷新慢更甚；这一点是基于经验的推测，没有在真机上验证。备选：保持 3.5 秒，只加标记。

## Non-goals

- 不引入任何彩色或新灰度。eink 保持严格单色（Alex 已裁决）。
- 不改 light 与 dark 的现有外观（裁决点 2 选默认时）。
- 不改错误文案内容，不改后端错误分类。harness 的 provider 错误（如额度用完）是后端把服务商原文透传（`harness_http_error` 没有文案表条目，落回 message，见 src/copy-data.ts:3462 一带），「怎么办」是否出现取决于服务商原文；要在界面上稳定给出「额度用完，请充值或换 provider」需要后端按错误类型分类（后端已有额度错误判定函数，src-tauri/src/harness/llm.rs:679，目前只用于子运行收敛），那是单独的后续 change。
- 不改工具调用失败行（已有「✕」字形）、活动状态点（已用形状表达）。
- 不新增前端校验：字段错误仍由后端诊断给出（settings spec「设置面的校验与警告呈现」）。
- 不改键位、配置格式、持久化格式。

## Impact

- 影响的 specs：`ui-design-system`（ADDED）、`settings`（ADDED）、`harness`（ADDED）。三处都用 ADDED，不改写既有 requirement 正文，避免 MODIFIED 整块替换的丢段风险。
- 影响的代码/系统：`src/style.css`、`src/settings-panel.css`、`src/harness-panel.css`（样式层，eink 档）；`src/settings-panel.ts`（汇总横幅、跳转、底栏错误态、写盘失败的横幅落位）；`src/main.ts`（toast 错误档与调用点归类）；`src/copy-data.ts`（新增文案键，中英）。
- 视觉门禁：动过 `src/style.css`，需本地跑 `scripts/gate.sh visual`；受影响的 eink 基线更新是你的人肉裁决点，实现批会先出候选截图送你过目。
- 关联约束：性能合同不受影响（纯样式与低频事件）；不改写源文件（ADR 0003 §3）。

## 节点 1：提案评审（待裁决）

状态：待 Alex 裁决。请对上面四个裁决点逐条回复；不回复时按各条推荐执行并在实现批回报。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔commit hash；已合并写 merge hash〕 |
| released | 否 | 〔版本号 + release index；本批不打包写原因〕 |
| machine PASS | 否 | 〔GATE RESULT 原文行 + 退出码；或命令 + 计数 + 日志〕 |
| native PASS | 否 | 〔场景 id + .local/acceptance/... 的 status.txt；无真机项写原因〕 |
| archived | 否：待归档 | 〔归档提交 hash + --archived PASS 读数〕 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。
