# Proposal: 行号 gutter 右键改为弹出复制菜单（相对路径 / 绝对路径）

- Change ID: `gutter-copy-menu-dec20`
- 日期: 2026-12-20
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> 节点 1（提案评审）：**通过**——Alex 2026-12-20「提案我看过了，没问题，请你安排」。起草前已裁的三点（2026-12-20 对话，Alex「这3项采纳你的推荐」）：
> vault 外文档只给一项；菜单支持键盘；不保留「右键直接复制」的旧变体。

## Why

Alex 需求（2026-12-20）：在行号 gutter 上右键时弹出菜单，可选复制「相对 vault 根的路径」或「完整路径」。
现状（change `gutter-copy-path-line-nov21` 落地的行为，living spec `keymap-commands`「行号 gutter 的右键复制」）：
右键直接把会话 `path` 拼成 `{path}:{line}` 写入剪贴板——vault 内文档只能拿到相对路径，没有入口拿绝对路径；
交给外部工具（终端、其它编辑器、别的 agent）时需要绝对路径，只能手工拼接 vault 根。

## What Changes

1. 行号 gutter 右键 SHALL 在指针处弹出复制菜单，不再直接写剪贴板。取哪一行的口径（源逻辑行、`BlockInfo`、空白处钳制）不变，在右键那一刻锁定。
2. vault 内文档的菜单有两项：「复制相对路径」→ `{rel}:{line}`（即旧行为的输出）；「复制绝对路径」→ `{vault 根绝对路径}/{rel}:{line}`，拼接复用文件树「复制完整路径」已有的唯一拼法 `vaultAbsolutePath`（`src/tree.ts`），不另拼一份。
3. vault 外只读文档的会话 `path` 本来就是绝对路径，菜单只有一项「复制绝对路径」→ `{path}:{line}`；不显示置灰的相对路径项。
4. 菜单走浮层统一键盘合同（`src/popup-nav.ts`：↑↓ ≡ ⌃N/⌃P、Enter 执行、Esc ≡ ⌃G 关闭、焦点移出被动关闭），点击项执行；关闭后焦点归还右键前的归属。
5. 选择菜单项后的反馈与失败处置沿用现行合同：成功 toast 逐字显示复制出去的串，剪贴板被拒给失败 toast + console 线索。仅打开 / 取消菜单不写剪贴板、不出 toast。
6. 零副作用合同不变：打开菜单、选择、取消都不改文档、选区、dirty、撤销栈、滚动位置；`"off"` 档 `⌥G` 带出的临时 gutter 与跳转输入条在菜单开关期间保持在场，菜单关闭后焦点回到输入条。

## Non-goals

- 不保留「右键直接复制」的旧行为，也不加修饰键变体（Alex 裁决：单用户，直接切断）。
- 菜单不加复制之外的项（如「跳到此行」「复制行内容」）。
- 不新增命令、键位或配置项；不改行号 gutter 的在场合同（`[ui] line_numbers` 两档、`⌥G` 临时档、无标签 pane 无 gutter）。
- 不改 `{path}:{line}` 的拼法与快速打开 / harness 路径链接的解析口径。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）」整条替换）。
- 影响的代码：`src/gutter-copy.ts`（端口从「复制」改为「打开菜单」、新增绝对路径取值）、`src/editor.ts`（gutter `domEventHandlers` 改为请求菜单）、`src/main.ts`（菜单装配、复用 `vaultAbsolutePath` 与现有复制反馈）、菜单浮层（复用 `link-menu` / `tree-menu` 同族结构与 `popup-nav`，登记进 `src/popup-registry.ts`）、`src/copy-data.ts` + `文案-Copy.md`（两条菜单项文案）。
- 测试与验收：`tests/unit/gutter-copy.test.ts`、`tests/visual/scenes/gutter-copy-path-line.spec.ts`、真机场景 `scripts/acceptance/scenarios/707-gutter-copy.md` 按新手势改写。
- 关联约束：仓库信息卫生（fixture 合成路径）；视觉基线若有变化走人肉裁决点。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 待实现 |
| released | 否 | 待实现 |
| machine PASS | 否 | 待实现 |
| native PASS | 否 | 待实现 |
| archived | 否 | 否：待归档 |
