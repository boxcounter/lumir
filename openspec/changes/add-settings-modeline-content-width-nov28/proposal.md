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
- 不更新正式视觉基线，不 merge/push/archive；本任务不跑完整 visual 或 native。

## Impact

- 影响的 specs：`content-width` 与 `settings`。
- 影响的代码/系统：前端共享 range 控制器、设置阅读节、modeline 入口与 Popover、旧手柄及验收专用死面；Rust 与依赖不变。
- 影响的测试/验收：前端纯逻辑、真实 Chromium 行为/几何/焦点、设置面板结构断言、真机场景 38 与静态覆盖表；新增断言逐条反向必红。
- 关联约束：ADR 0002 §5 配置即数据、ADR 0002 §6 性能合同、ADR 0003 §3 不改写源文件。
- 候选证据：主仓 `.local/reviews/settings-modeline-content-width-nov28/`，只含合成 fixture 与候选，不改正式基线。

## 节点 2：归档记录（本任务不请求归档）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 已实现并提交；exact tip 由主会话读取分支 HEAD | 指定 mission 分支，未 merge |
| released | 否：本批不打包、不 merge | 不适用 |
| machine PASS | quick `GATE RESULT: 13/13 PASS（SKIP 0）`；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`（exit 0）；前端 2207/2207；build、验收静态 313 与 OpenSpec 39 均通过 | 主仓 `.local/reviews/settings-modeline-content-width-nov28/gate-visual-final-retry.log` 与同目录门禁/哈希证据 |
| native PASS | native 38：1/1 PASS，29 条断言、0 失败；配置合并写、文档不变与重启保持通过 | 主仓 `.local/reviews/settings-modeline-content-width-nov28/native-38-pass/` |
| archived | 否：待后续独立评审与归档流程 | 本任务不 archive |

本表不代替后续归档前的五要件核对与归档后审计。
