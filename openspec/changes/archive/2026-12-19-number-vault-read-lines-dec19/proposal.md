# Proposal: vault_read 输出逐行带行号，路径引用纪律扩到「提到 vault 内容」

- Change ID: number-vault-read-lines-dec19
- 日期: 2026-12-19
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

面板早已能把回复里的 vault 路径与 `:行` / `:起-止` 后缀渲染成可点链接（requirement「输出中的 vault 路径可点击」），系统上下文也注入了「路径引用纪律」。但 dogfood 里真实模型提到 vault 内容时常常不给可点位置，只写「某节第 3 条」这类语义描述，或写「稿子 :9」这类简称加行号。

代码排查得到三个成因：

- **工具不给行号**：`vault_read` 的 `content` 是不带行号的原文，只附 `from_line` / `to_line`（`src-tauri/src/harness/tools.rs` 的 `vault_read`）。模型要写出某句话的行号只能在几百行里心算，而纪律又要求行号取自实际读到的位置，模型于是回避行号。
- **纪律触发面太窄**：纪律写的是「引用 vault 内文件时」，模型复述已读内容时不认为自己在引用文件。
- **简称顶替路径**：会话里形成简称后，模型用简称代替路径，面板无法识别。

可比产品的做法：Claude Code 的 Read 工具按 `cat -n` 格式返回带行号内容，并要求引用写 `file_path:line_number`；OpenHands 的 `view` 返回 `cat -n` 结果；Cline 为 `read_file` 新增了行标签（PR #9711 及其前置 #9371）；Codex 的提示词要求「每次引用都写独立路径，即使是同一个文件」。这几家改文件都用字符串替换，不依赖行号，与 Lumir 的 `vault_patch` 一致。

## What Changes

- **新增 requirement「vault_read 逐行行号」**：`content` 每行带固定格式的行号前缀，格式为「右对齐行号 + `→`」，行号是该行在文件中的 1-based 行号（分页时从 `offset` 起算）。前缀只出现在行首，内容里出现同一字符不影响解析。`vault_read` 与 `vault_patch` 的工具描述写明「行号前缀不属于文件内容，`old_string` 不得包含它」。
- **同一 requirement 修复 `to_line`**：字符截断改为按整行后，`to_line` 取 `content` 实际最后一行（此前取请求窗口末行，字符截断时偏大，模型按 `to_line + 1` 翻页会静默漏行；该偏差早于本 change，经独立评审发现，Alex 2026-12-19 裁决并入本 change 修）。
- **修改 requirement「路径引用纪律」**：触发面从「引用 vault 内文件」扩到「提到 vault 内具体内容或位置」；新增「每次引用都写独立的完整相对路径，即使同一会话里已提过、已有简称」；行号从 `vault_read` 输出的行号前缀直接取用。

## Non-goals

- 不改面板的路径识别与跳转（已实现）。
- 不做标题路径 / 文本锚点等非行号定位（讨论中已裁定暂不做）。
- 不调整 `vault_read` 的分页窗口大小与截断上限。
- 不改 `vault_search` 等其它工具的输出格式。
- 不在面板上展示行号前缀：工具卡片现状只显示参数，不变。

## Impact

- 影响的 specs：`harness`
- 影响的代码/系统：`vault_read` 输出、`vault_read` / `vault_patch` 工具描述、`prompts/path-reference.md`；依赖 `vault_read` 原文的单测与 mock fixture 需同步。子代理复用同一工具实现，行为随之变化。
- token 成本：每行多「行号宽度 + 1」个字符。
- AI 入口：本 change 本身就是改 AI 入口（工具输出与系统上下文），不新增用户功能。
- 关联约束：不改写源文件铁律不受影响（只改返回给模型的视图，不碰磁盘）。

## 待裁决点

- **分隔符**：推荐 `→`（理由见 design.md）。备选为 tab（`cat -n` 原样）或 ` | `（Cline）。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 481fe45e、81287bfd；merge d36143db |
| released | 否 | 本批不打包，随下一版 |
| machine PASS | 是 | `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual，依赖未装）；CI rust / docs-check / perf success：https://github.com/boxcounter/lumir/actions/runs/50424538454 、/50424538419 、/50424538545 |
| native PASS | 不适用 | 行为只对模型可见，mock provider 代表不了真实模型；效果由 Alex 日常使用抽样 |
| archived | 是 | 归档提交 ��--archived 见归档后段 |
### 归档前

- 节点 1：Alex 2026-12-19「这个proposal change我没有疑问了，请你安排」；P2 并入：Alex 2026-12-19「要修的请你安排」。
- 独立评审：reviewer 子代理，首轮 tip 481fe45e（1 P2 + 1 P3，merge），复审 tip 81287bfd verdict clean / merge；P3（截断后前缀宽度按窗口末行计）仅观感，未修。
- tasks：全部勾选，4.5 改由 Alex 日常抽样（见 tasks）。
- 机器放行（本节要件）。

### 归档后

- 归档提交 f321cb55；包装器输出：harness + 1 added / ~ 1 modified；归档后修链 0 处；openspec-archive: lumir skill 无变化
- --archived：openspec-archive-check: PASS（openspec/changes/archive/2026-12-19-number-vault-read-lines-dec19：1 条 MODIFIED，对比 6 段；人工恢复 0 段，声明认领 0 段）（2026-12-19）
