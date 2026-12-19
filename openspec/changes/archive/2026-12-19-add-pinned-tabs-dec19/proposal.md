# Proposal: pin 标签——把标签固定在本 pane 标签条最左

- Change ID: `add-pinned-tabs-dec19`
- 日期: 2026-12-19
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> **节点 1（提案评审）：Alex 于 2026-12-19 批准。逐项裁决见文末「节点 1 裁决记录（Alex，2026-12-19）」。**
> 本提案不含实现；节点 2 记录待实现完成后填写。

## 已裁决约束

1. **pin 的语义是「固定位置」**：pin 标签固定排在本 pane 标签条的最左；多个 pin 按 pin 顺序排列。
2. **外观与普通标签同宽、显示文件名**：只加一枚 pin 图标，不缩成图标 / 首字。
3. **批量关闭跳过 pin，显式关闭照常**：Close Other Tabs、Close All Tabs 以及其它批量关闭跳过 pin
   标签；对单个 pin 标签的显式关闭（⌘W / 关闭按钮 / 右键 Close）照常关闭。
4. **pin 状态重启后保留**：按 vault 持久化；存储位置与「配置即数据」口径见下。

## Why

多标签用久了以后，总有几份文档是「随时要回来」的：它们值得一个稳定的锚点。现状没有这种
锚点：标签栏只按打开顺序排列（`multi-tabs` 的「单 EditorView + 每标签留存 EditorState」），
而单击文件树会在当前标签里就地换文档（「打开语义」）。于是用户要么每次都用 ⌘-点击新开标签，
要么在关标签时反复逐个清理；一旦手滑单击文件树，当前那份文档的标签位置就没了。唯一的批量
清理入口又会把整组标签一起关掉（`multi-tabs`「标签的关闭操作」明说「本版 MUST NOT 保留任何
标签——不存在固定标签这一分类」）。在长时工作流里，这会让「常驻文档」靠记忆与反复手动维护
来维持。

同类产品把这件事做成了显式的「pin」：VS Code 文档说 pinned tabs always appear first before
non-pinned tabs，并且 they do not close when using editor tab commands such as Close Others or
Close All；pin 的入口是右键菜单或命令
（[VS Code — Custom Layout](https://code.visualstudio.com/docs/configure/custom-layout)）。
JetBrains 的编辑器文档把 Pin Tab / Unpin Tab 放在右键菜单，说明 Close Other Tabs 会保留
pinned tabs，并提供 Keep pinned tabs on the left 选项
（[JetBrains — Using the code editor](https://www.jetbrains.com/help/clion/2026.1/using-code-editor.html.md/#2)）。
本 change 把同样的语义落到 Lumir：pin 不是给标签换外观，而是给一段会话一个可依赖的位置。

### 起草时核对的现状（不把旧描述当现状）

- **预览态已经整体退场**。`preview-tab-removal` 归档后，`multi-tabs` 明说「预览 / 固定标签的
  二元性整条退场」「标签只有一种形态」。因此本版**没有**「可被 pin 的预览标签」，「pin 一个
  预览标签即转为常驻」没有可触发的对象。本提案不恢复预览态：把「pin 即常驻」落成可观察的
  等价语义——pin 标签不被普通单击替换，必须显式关闭；有路径的 vault 内标签本就入盘并随重启
  恢复。若未来重引入可替换的预览标签，spec 写明届时 pin 须使其转常驻；本版不实现未来情景。
- **标签拖拽不存在**。当前没有标签拖拽排序 / 拖拽搬移（文件树拖拽是另一回事）；跨 pane 的
  移动只经既有入口：在另一 pane「打开」已开文件（移动标签）、`pane.close` 与 `harness.toggle`
  的并 pane。本提案不新增拖拽，并写明 pin 状态与 pin 顺序在这些既有移动下的处理。
- **现有标签菜单是五项**（首项定位 + Close / Close Other Tabs / Close Tabs to the Right /
  Close All Tabs）；新增 Pin / Unpin 后为六项，菜单顺序与键盘游标会变化，相关验收与视觉基线
  需同步更新。
- **持久化的唯一落点是按 vault 的会话文件** `<config>/vault-sessions/<vault-id>.json`（macOS
  默认 `~/.config/lumir/vault-sessions/<vault-id>.json`）；现在每个 pane 存 `{tabs, active}`，
  `tabs` 是打开顺序。pin 作为这份 JSON 的普通数据字段，与既有标签列表同一份文件，不另建
  状态文件。

## What Changes

行为变化全部写进 4 个 capability 的 delta（文件名见「Impact」）：

1. **pin 的语义、入口与显示顺序**（`multi-tabs`：ADDED「pin 标签的固定位置与生命周期」；MODIFIED
   「单 EditorView + 每标签留存 EditorState」「标签栏的显示与形态」）：
   - 每个 pane 有 pin 顺序（先 pin 的在前，后来者追加末尾）；标签栏显示顺序 = pinned 组按 pin
     顺序在前 + 未 pin 组按**打开顺序**在后。pin / unpin 不改打开顺序。
   - unpin 回到未 pin 组按打开顺序的位置；pin / unpin 对已处于该状态的标签是空动作。
   - pin 状态逐标签持有，随标签跨 pane 移动；pin 顺序是 per-pane 的。
   - pin 不改 `EditorState`、撤销史、选区、滚动位置、dirty、保存粒度；pin 标签与普通标签同宽
     / 同字号 / 同 `max-width`，只多一枚 pin 图标（不缩成图标 / 首字），读屏名说明已 pin。
2. **入口**（`multi-tabs`「标签的关闭操作」；`keymap-commands` ADDED「标签 pin 命令——tab.toggle-pin」）：
   - 标签右键菜单第二项为 `Pin Tab` / `Unpin Tab`（按右键目标的当前状态；上屏英文锁定，与
     既有菜单项同口径）；右键不改变前台。
   - 新命令 `tab.toggle-pin`（`global`）切换**活跃 pane 前台标签**的 pin 状态；默认不绑键，
     登记 `KEYLESS_COMMAND_IDS`，可经 `[keys]` 重绑；图片标签也可 pin；vault 外只读标签**不能 pin**（右键 `Pin Tab` 显示为禁用、不隐藏；`tab.toggle-pin` 对其为空动作），
     空工作区为无操作。
3. **打开与关闭语义**（`multi-tabs`「打开语义」「标签的关闭操作」）：
   - 当前前台是 pin 标签时，**单击文件树**不再就地替换它：新开一个未 pin 标签并激活，pin 标签
     原地保留；**普通点击文档内链接**同一规则。与 dirty / 图片会话例外同时命中时都是新开标签；
     目标文件已打开时仍走既有「同文件不产生第二个标签」规则。
   - 「另存为新文件 / 恢复崩溃备份」是显式动作，仍在当前标签就地替换并保留该标签的 pin 状态；
     Back / Forward 同为只操作当前标签的显式动作，pin 标签上也就地导航并保留 pin（P7）。
   - Close / Close Other Tabs / Close Tabs to the Right / Close All Tabs 四条中，**后三条批量
     路径跳过 pin**（本 pane 全部 pin 时三条均为空动作）；Close（及 ⌘W / ×）显式关闭照常
     关闭 pin 标签。dirty 的 pin 标签显式关闭仍走既有三出口确认，保存未闭环仍不关闭。
   - 关闭 pin 标签后 pin 状态消失；再次打开同一文件是未 pin 标签。
   - ⌘1–⌘9、⌃⇥ / ⌃⇧⇥ 与 ⌘} / ⌘{ / ⌘⇧, / ⌘⇧. 的序号与循环次序按**当前显示顺序**（pin 组在前）。
4. **跨 pane 移动与并 pane**（`pane-layout`「会话所有权——移动标签，非复制」）：pin 状态跟随
   标签迁移；移到目标 pane 的 pin 追加在其 pin 组末尾；`pane.close` / `harness.toggle` 合并时
   左 pane（root）的 pin 顺序在前、并进来的 pin 顺序保持相对顺序追加在后；未 pin 标签仍按
   左 pane（root）在前、并入的在后的既有顺序（2026-12-19 评审后 Alex 裁决采纳，见 P4 补记）；pin 不改变「移动 / 收起不丢标签、不确认」的语义。
5. **持久化与生命周期**（`vault-workspace`「按 vault 持久化标签列表」「装载后恢复标签列表」
   「按 vault 持久化 pane 布局」）：
   - 同一份 `<config>/vault-sessions/<vault-id>.json` 的 `panes[]` 增加 `pinned` 有序数组
     （`tabs` 子集，按 pin 顺序；`tabs` 仍是打开顺序、**不因 pin 重排**）；写入触发点加上
     pin 状态 / pin 顺序，并在切换 vault / 退出前 flush。
   - 「配置即数据」：JSON 是人可读可改、带校验的数据面（ADR 0002 §5）。`pinned` 中非法路径、
     重复项、不在 `tabs` 的项在读侧丢弃；缺 `pinned` 的旧文件按空列表解释（全部未 pin），不
     改 `version` 语义，不另存第二份；写侧恒写 `pinned`。
   - 重启 / 切换 vault 后恢复 pin 状态与 pin 顺序，显示顺序按 pinned 组在前恢复。app 内改名 /
     目录改名的既有路径 remap 同步更新 pinned 里的旧路径；app 内删除与外部改名 / 删除按
     watcher 现状（标签留旧路径仍 pin、内容保留），恢复时不可用条目及其 pin 条目按既有跳过口径丢弃并计一次数，
     其余 pin 顺序不变。vault 外只读标签不能 pin（它们本来就不入盘，是持久化的唯一例外），不产生 pin 状态或 `pinned` 条目。

## Non-goals

- **不恢复、也不引入预览态**（preview / 临时标签）；pin 不是重新定义「可被替换的标签」。
- **不把 pin 标签缩成图标、首字或固定窄槽**，不改字号 / 行高 / `max-width`，也不加文字后缀。
- **不新增标签拖拽排序 / 拖拽搬移**；pin 顺序不经拖拽改变。
- **不把 pin 变成文件属性**：关闭 pin 标签即忘，再开同一文件是未 pin 标签；不做按文件记住 pin。
- **不改 dirty 判定、保存粒度、⌘S 粒度与关标签确认的 UI / 语义**；不新增确认框。
- **不新增状态文件、配置键或跨进程存储**；pin 只落在现有 per-vault 会话文件里。
- **不改「另存为新文件 / 恢复崩溃备份」的就地替换语义**（只保留该标签的 pin 状态）。
- **不新增模型可调用工具**；AI 入口指更新 `lumir` skill 正文（见 tasks）。
- **不预设新命令的默认键位**（2026-12-19 节点 1 裁决：默认不绑键）；不碰原生菜单。
- **不主动改视觉基线**：菜单 / 标签条相关基线随实现出现变化时按人肉裁决点先给 Alex 过目。

## Impact

- 影响的 specs：
  - `openspec/specs/multi-tabs/spec.md`（5 条 MODIFIED + 1 条 ADDED）
  - `openspec/specs/pane-layout/spec.md`（1 条 MODIFIED）
  - `openspec/specs/keymap-commands/spec.md`（1 条 MODIFIED + 1 条 ADDED）
  - `openspec/specs/vault-workspace/spec.md`（3 条 MODIFIED）
- 影响的代码 / 系统（概述）：标签栏与标签菜单的模块、会话模型与显示顺序、命令注册与键位面板、
  per-vault 会话 schema（Rust + bindings）及其读写校验、文件改名的路径 remap、视觉 / 单元 /
  真机验收与文案表。属于既有模块扩能力，不改技术选型，无需新 ADR。
- 关联约束：ADR 0002 §5「配置即数据，带 schema 校验」（会话 JSON 的可编辑性与校验）；
  ADR 0003 §3 不改写源文件（pin 只改会话状态，不碰 vault 内文档）；ADR 0002 §6 性能合同（pin
  不进入按键到绘制的文档处理路径）；ADR 0004 的 AI-only / 制品流程。
- 视觉 / 验收面：新增或变化的菜单项会使菜单元素级基线变化；pin 图标会出现在标签条截图中。
  基线更新是 Alex 人肉裁决点，实现期先过目再 `--update`（见 tasks）。

## 节点 1 裁决记录（Alex，2026-12-19）

节点 1（提案评审）通过。Alex 于 2026-12-19 对提案的 6 个裁决点逐项裁决：

- **P1（vault 外只读标签能否 pin）——不能 pin。** Alex 原话理由：「仅内存 pin 与 vault 内 pin
  的重启行为不一致，会让用户困惑以为是 bug」。右键菜单的 `Pin Tab` 对其**显示为禁用（不隐藏）**；
  `tab.toggle-pin` 对其为空动作。相应 spec delta、design、tasks 与验收场景已按此改准。
- **P2（普通点击文档内链接是否也不替换 pin 标签）——采纳推荐：也不替换。** 与单击文件树共用同一条 pin 例外。
- **P3（对 pin 标签执行另存为 / 恢复崩溃备份）——采纳推荐：** 仍按既有语义就地替换并保留 pin。
- **P4（跨 pane 移动 / 并 pane 的 pin 顺序）——采纳推荐：** pin 状态随标签走，到目标 pane 追加在 pin
  组末尾；并 pane 时幸存 pane 的 pin 在前、被并 pane 保持相对顺序追加在后。
  **补记（Alex，2026-12-19，实现评审 P2-1）**：「幸存 pane」改为「左 pane（root）」——实现里合并后的标签
  一律落在 root 的标签条，未 pin 标签本来就是「root 在前、并入的在后」，pin 组与它同向；与被收起的是
  哪一个 pane 无关。代码不动，两份 delta 正文改准。
- **P5（新命令默认键位）——采纳推荐：** `tab.toggle-pin` 默认不绑键（进 `KEYLESS_COMMAND_IDS`）。
- **P6（unpin 后回到哪里）——采纳推荐：** 回到未 pin 组按打开顺序的位置。Alex 理由：数据模型只
  维护 pin 列表，unpin 即移出，最简单。
- **P7（pin 标签上的 Back / Forward，实现评审 P2-2，Alex 2026-12-19 13:38 裁决）——保持现状：**
  就地导航并保留 pin，和浏览器的 pin 标签一样（pin 锚的是标签位置，不锁文档）。作为「pin 标签不被
  替换」的显式例外写进 multi-tabs delta 并补一条 scenario。

以上裁决均已写进 `specs/` 的 delta 与 `design.md`；无遗留未决事项。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md` 的「状态分列」与「失败与 finding 归类」；五要件与
归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | mission tip `7c71ddd2`（评审绑定 tip）；合并 `cc9c656d` |
| released | 否 | 本批不打包 |
| machine PASS | 是 | mission tip `7c71ddd2`：quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0；visual `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0。合并结果 `cc9c656d`：quick 首次 `GATE RESULT: 16/17 PASS（SKIP 0，沿用 0）` 退出码 1（红在 unit-tests 的「万文件过滤 100ms」性能预算，当时负载 11 以上，归为环境 INVALID）；重跑 `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0。`validate --all --strict`：`Totals: 36 passed, 0 failed (36 items)`，退出码 0；archive-check 门禁模式 PASS（见「归档前」）。 |
| native PASS | 是 | 1318-pinned-tabs-dec19 `PASS`：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-19-add-pinned-tabs/1318-pinned-tabs-dec19/status.txt`；50-tab-context-menu `PASS`：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-19-add-pinned-tabs/50-tab-context-menu/status.txt`；修复后复验 1318 `PASS`：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-19-add-pinned-tabs-fix/1318-pinned-tabs-dec19/status.txt`（三份 status.txt 已 `ls` 确认存在） |
| archived | 是 | 归档提交 `86b6d473`；`--archived` PASS（10 条 MODIFIED，对比 206 段；人工恢复 0 段，声明认领 0 段）；见「归档后」 |

### 归档前

- 节点 1：Alex 2026-12-19 批准；P1 改为不能 pin；P7 和 P4 补记于 2026-12-19 13:38 裁决（见「节点 1 裁决记录」）。
- 独立评审：首轮 reviewer `pin-reviewer` 结论 changes-requested（不阻塞代码，阻塞归档），绑定 tip `a43e44b5`，报告 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-pinned-tabs-dec19/review.md`；复审 reviewer `pin-rereviewer` 结论 clean / merge（无 P1 / P2），绑定 tip `7c71ddd2`，报告 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-pinned-tabs-dec19/review-2.md`。
- tasks：全部勾选（7.5 节点 2 记录已填、7.6 视觉基线已按 Alex 批准更新）。
- 门禁与真机证据：见上表 machine PASS / native PASS 与对应证据指针。
- `--pause-installed`：暂停了 pid 1329（`/Applications/Lumir.app`，起于 07:47），Save All 后正常 ⌘Q，未恢复。
- 规格对账（要件 5）：`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 13 份 delta，25 条 MODIFIED，对比 447 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`，退出码 0；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`，退出码 0；`docs/backlog.md` 归档跟踪队列条目 1 条。
- 放行：机器 + 独立评审放行（本节要件）。

### 归档后

- 归档提交 `86b6d473`（`86b6d473656276a536d70de2017639b0ceeeb5ea`），提交内容：归档目录 `openspec/changes/archive/2026-12-19-add-pinned-tabs-dec19/`、并入的 living spec `openspec/specs/multi-tabs/spec.md`、`openspec/specs/pane-layout/spec.md`、`openspec/specs/keymap-commands/spec.md`、`openspec/specs/vault-workspace/spec.md`、`src-tauri/src/harness/skills/lumir/`（`openspec-archive: lumir skill 无变化`，无 diff）、移除 backlog 归档跟踪条目。
- 包装器输出：`keymap-commands: update` / `multi-tabs: update` / `pane-layout: update` / `vault-workspace: update`；`+ 2 added` / `~ 10 modified` / `Totals: + 2, ~ 10, - 0, → 0`；`Change 'add-pinned-tabs-dec19' archived as '2026-12-19-add-pinned-tabs-dec19'.`；`openspec-links: PASS（校验 786 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 归档后修链 0 处（扫过 7 篇 Markdown / 0 条相对链接）。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`。
- `--archived` 读数：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-19-add-pinned-tabs-dec19：10 条 MODIFIED，对比 206 段；人工恢复 0 段，声明认领 0 段）`，退出码 0（2026-12-19 15:12:42）。
