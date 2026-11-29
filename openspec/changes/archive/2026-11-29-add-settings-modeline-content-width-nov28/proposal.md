# Proposal: 设置项 + modeline 调整阅读内容区域宽度，删除列缘手柄

- Change ID: add-settings-modeline-content-width-nov28
- 日期: 2026-11-28
- 角色: Alex Lee（方向与例外语义批准），AI agent（合同与实现）

## Why

现有阅读栏宽只能由列缘的不可见手柄调整。2026-11-27 的生产探针与 A/B 原型证明，设置项与 modeline 入口可以复用同一 `ui.content_width`、同一实时施加链和同一合并写通道，不需要第二份宽度状态。研究原文与原型在主仓 `.local/reviews/settings-modeline-width-nov27/`。

Alex 已批准采用“设置项 + modeline + 实时预览”，并明确：不保留手柄；接受该滑块作为设置页“即时预览、松手提交”的例外；不引入第二份待保存宽度；实际容量钳制不回写配置。本 change 把这些裁决转成可机器验证的合同，不再重新讨论入口选型。

## What Changes

1. 设置面板新增首节“阅读”，以原生 range 编辑“内容区域宽度”；modeline 新增“↔ 栏宽”入口，宽窗可显示文字，窄窗退为 24×24 图标。两个入口读取并施加同一个 `ui.content_width`。
2. range 的 `input` 只实时预览，零配置写入；原生 `change` 且相对手势起点有变化时才合并写一次。两个入口交叉同步，重开与重载保持，文档字节、dirty 与撤销栈不变。
3. 设置页其他字段继续使用草稿 + 保存。栏宽不进入草稿、脏判定、页级还原或 `settings_apply`，也不建立第二份待保存宽度；窗口/pane 容量只钳制实际可见列宽，不改配置意图。
4. 删除旧阅读栏手柄的 DOM、指针命中与键盘面、控制器、样式、测试和验收专用 `textareaEdge` 通道。code 满 pane、Markdown 可见宽度、代码块与宽表局部横滚合同不变。
5. modeline 浮层打开时焦点进入 range，Escape 关闭并交还入口；轻点其他控件关闭时不抢焦点。设置打开前关闭该浮层，其他 modeline 控件不溢出，读屏 label 完整，不新增依赖。

## Non-goals

- 不保留旧手柄、兼容手势、双写或迁移路径。
- 不改 `ui.content_width` 的默认值、合法区间、Rust schema 或合并写实现，不新增配置热重载。
- 不做 per-file / per-vault 宽度，不解决极窄多 pane 的容量分配，不把容量钳制后的实际宽度写回配置。
- 不引入第二份设置草稿、自动保存其他设置项或修改 `settings_apply` 的 revision 语义。
- 不 merge/push；不更新未经 Alex 过目的视觉基线，不扩大完整 visual 与 native 38 之外的验收范围。

## Impact

- 影响的 specs：`content-width` 与 `settings`。
- 影响的代码/系统：前端共享 range 控制器、设置阅读节、modeline 入口与 Popover、旧手柄及验收专用死面；Rust 与依赖不变。
- 影响的测试/验收：前端纯逻辑、真实 Chromium 行为/几何/焦点、设置面板结构断言、真机场景 38 与静态覆盖表；新增断言逐条反向必红。
- 关联约束：ADR 0002 §5 配置即数据、ADR 0002 §6 性能合同、ADR 0003 §3 不改写源文件。
- 候选证据：主仓 `.local/reviews/settings-modeline-content-width-nov28/`，只含合成 fixture 与候选，不改正式基线。

## 节点 2：归档记录

### 五态

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 已实现并提交 `e53edabc4d88b9697ef325953372390af8903b9c` | 分支 `feat/settings-modeline-content-width-nov28`，未 merge |
| released | 否：本批不打包、不 merge | 不适用 |
| machine PASS | quick `GATE RESULT: 13/13 PASS（SKIP 0）`、完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码均 0 | `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/settings-modeline-content-width-nov28/visual-contract-gate-quick-retry-2.log`、`gate-visual-final-retry.log` |
| native PASS | native 38：1/1 PASS，29 条断言、0 失败；配置合并写、文档不变与重启保持通过 | `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/settings-modeline-content-width-nov28/native-38-pass/summary.md` |
| archived | 是：归档提交 `bab89584cf96b2f854d2460a77e4a896de845c4b`，`--archived` PASS | `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/settings-modeline-content-width-nov28/archive-wrapper.log`、`archive-audit.log` |

### 五要件（归档前）

1. **方案已批准**：节点 1 已批准“设置项 + modeline + 实时预览”、删除旧手柄与滑块提交例外，实现期未扩 scope。12 张视觉基线另获 Alex 明确批准，原话「栏宽基线按候选」。
2. **独立 reviewer clean/merge**：K3 对 exact tip `e53edabc4d88b9697ef325953372390af8903b9c` 给出 clean/merge，P1/P2/P3=0；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/settings-modeline-content-width-nov28/independent-review-baselines.md`。
3. **tasks 全部勾选**：实现、返修、native、基线与本轮归档收口均记入 `tasks.md`，无放弃项。
4. **门禁与真机证据通过**：quick 与完整 visual 读数见五态表；native 38 为 1/1 PASS、29 断言。12 张正式基线的 approved candidate / actual / after SHA-256 全部一致，见同目录 `baseline-update-hashes.tsv` 与 `independent-baselines-sha-check.log`。
5. **规格对账无丢段**：活跃 delta 未提前写入 living spec。archive-check 门禁模式 `PASS（扫过 10 份 delta，12 条 MODIFIED，对比 172 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；strict validate 39/39、docs-check PASS、backlog `80/80` 行 PASS，本 change 恰一条队列项；quick 本轮复跑 `GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0。日志为同目录 `preflight-archive-check.log`、`preflight-validate.log`、`preflight-docs-check.log`、`preflight-backlog-check.log`、`preflight-gate-quick.log`。

放行方式：**机器 + 独立评审放行（本节五要件）**。没有未决价值/行为裁决、审美手感、影响面升级、评审异常或证据缺口；Alex 的基线过目已经完成。

### 归档后记录

- 包装器：`node scripts/openspec-archive.mjs add-settings-modeline-content-width-nov28`；`content-width: update` 为 `+ 1 added / ~ 5 modified / - 1 removed`，`settings: update` 为 `+ 1 added / - 1 removed`，合计 `+ 2, ~ 5, - 2, → 0`。归档目录 `openspec/changes/archive/2026-11-29-add-settings-modeline-content-width-nov28/`。
- 修链：`归档后修链 0 处`（扫过 5 篇 Markdown / 0 条相对链接）；`openspec-links: PASS（校验 720 条相对链接，全部可达）`。
- 归档结果提交：`bab89584cf96b2f854d2460a77e4a896de845c4b`。
- 审计：2026-11-29 09:34 CST 执行 `node scripts/openspec-archive-check.mjs --archived add-settings-modeline-content-width-nov28`，输出 `openspec-archive-check: PASS（openspec/changes/archive/2026-11-29-add-settings-modeline-content-width-nov28：5 条 MODIFIED，对比 63 段；人工恢复 0 段，声明认领 0 段）`，退出码 0。
- 证据日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/settings-modeline-content-width-nov28/archive-wrapper.log` 与 `archive-audit.log`。
