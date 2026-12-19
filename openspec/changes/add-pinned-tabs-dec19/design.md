# Design: pin 标签的固定位置、顺序与持久化

状态：提案设计（未实现）。行为规格以 `specs/` 下四份 delta 为准；本文件记录选择、理由、边界与实现提示，
供实现期与评审对账。

## 1. 现状与前提

以下事实在起草时对照了 living spec 与当前实现，均不作为「据说」：

- **预览态已退场**。`multi-tabs` 的 Purpose 写着 `preview-tab-removal`（M254，2026-09-28）后「预览 /
  固定标签的二元性整条退场」；当前标签只有一种形态（入盘、常驻）。所以本 change 不面对「预览
  标签」，不能把「pin 一个预览标签即转为常驻」当成现有可触发的流程。**本版把「pin 即常驻」落成
  可观察的语义**：pin 标签不被普通单击替换，必须显式关闭；有路径的 vault 内标签本就入盘且随重启
  恢复。
- **标签拖拽不存在**。`src/tabs.ts` 没有标签 drag 逻辑，spec 也写着未做拖拽排序；「移动到另一
  pane」在当前只有三条既有路径：在另一个 pane 打开已开的同文件（移动标签）、`pane.close` 的
  并 pane、`harness.toggle` 打开 harness 时的并 pane。本 change 不新增拖拽，只规定这些路径下
  pin 状态怎么走。
- **菜单当前五项**（Reveal / Switch-vault-and-reveal → Close / Close Other Tabs / Close Tabs to
  the Right / Close All Tabs）。「标签的关闭操作」明说 Close Other Tabs 不保留任何标签、没有
  固定标签分类。
- **顺序现状**：`multi-tabs` 说「标签顺序 SHALL 等于打开顺序（per pane）」；`visibleTabsOf(sessions)`
  被标签栏渲染、⌘1–9、⌃⇥ / ⌃⇧⇥、Close Tabs to the Right、Close All Tabs 与按住 Command 的
  序号提示共用。加 pin 后，若只在渲染层把 pin 标签挪到左边，序号 / 循环 / Close Right 目标会
  与眼睛看到的不一致——所以显示顺序必须有**一处**派生。
- **持久化现状**：每个 vault 一份 `<config>/vault-sessions/<vault-id>.json`（macOS 默认
  `~/.config/lumir/vault-sessions/<vault-id>.json`）；`version: 2`，`panes: [{tabs: [相对路径],
  active: 相对路径 | null}]`，`harness_pane`，`pane_split_ratio`，`updated_at`。会话文件与身份
  注册文件分开存；读侧对非法条目、坏文件、版本不符都有既有口径。

## 2. 数据模型：打开顺序与 pin 顺序分开

**选定的模型**：

- 每个标签持有 `pinned`（布尔）。
- 每个文档 pane 持有自己的 **pin 顺序**（已 pin 标签的有序列表，先 pin 的在前）。
- **打开顺序**是标签被打开（或迁入）该 pane 的先后；**它不因 pin / unpin 改变**。
- **显示顺序** = 本 pane 的 pinned 标签（按 pin 顺序）在前，未 pin 标签（按打开顺序）在后。

不变量：

1. `tabs` 与显示顺序是两个集合视图，集合相同；每个标签在显示顺序里恰出现一次。
2. pin 一个未 pin 标签 = 标记 pinned + **追加到 pin 顺序末尾**。
3. unpin = 从 pin 顺序移除 + 回到未 pin 组中「按打开顺序」的位置（不是追加到未 pin 末尾）。
4. 对已 pin 再 pin、对未 pin 再 unpin 是空动作。
5. pin / unpin 不改 `EditorState`、撤销史、选区、滚动位置、dirty、保存粒度。
6. 关闭 pin 标签 = 该标签从 pin 顺序与打开顺序一起消失；pin 不遗留，不转移。

**为什么不在原数组上直接把 pin 标签挪到最前**：那样 unpin 只能记住「原来在哪」才有确定的回归
位置；「打开顺序」也会被 pin 操作污染，而它承担「未 pin 标签之间稳定、可恢复的相对顺序」。分开
后 unpin 的规则简单可预测，重启恢复也可以只存 `pinned` 这个有序子集，不存两份全量顺序。

**实现提示（防两处真源）**：把「显示顺序」抽成一个派生函数（输入会话表 + pin 顺序，输出有序
标签），让它成为标签栏渲染、`visibleTabsOf` 的消费者（⌘1–9 / 循环、序号提示、Close Others /
Right / All 的目标集）的唯一来源。不要让渲染、快捷键、关闭目标各 sort 一次。

### 2.1 持久化形状

同一份 per-vault 会话文件的每个 pane 变成：

```json
{
  "version": 2,
  "panes": [
    {
      "tabs": ["a.md", "b.md", "c.md"],
      "pinned": ["c.md", "b.md"],
      "active": "a.md"
    }
  ],
  "harness_pane": false,
  "pane_split_ratio": 0.5,
  "updated_at": 0
}
```

- `tabs` 仍是**打开顺序**（全部有路径的 vault 内标签，各一次），不因 pin 重排。
- `pinned` 是 `tabs` 的**有序子集**（按 pin 顺序）。未出现在 `pinned` 的标签是未 pin。
  vault 外只读标签不能 pin，不得出现在 `pinned` 里（即使手工写入绝对路径，也按 `valid_entry`
  或不在 `tabs` 丢弃）。
- `pinned` 缺省（旧文件没有该字段）按空列表；`version` 仍是 2，不另造版本分支。写侧恒写
  `pinned`（可为空数组）。不升 `version` 的理由：缺字段是往 v2 加可选字段的读侧默认；升版本会让
  已有 vault 的整份布局按既有口径被当作「无历史」。读取侧缺省不是兼容层，不写双份真源。
- 读侧与 `tabs` 共用 `valid_entry`：绝对路径 / 含 `..` / 越出 vault 的条目丢弃；`pinned` 里
  重复项只留一份；不在 `tabs` 的项丢弃。写侧也保证不写出这些形状。
- **配置即数据**（ADR 0002 §5）：这是一份人可读、可手工修改的 JSON；手工把某项加入 `pinned`
  下次装载生效，手工写坏按校验丢弃（不让坏数据打开 vault 外的文件，也不崩）。不新增文件、
  不加配置键、不在别处保存镜像。

## 3. 入口：菜单与命令

**菜单顺序**（六项，固定）：

1. `Reveal in File Tree`（vault 外只读标签为 `Switch to Its Vault and Reveal…`）
2. `Pin Tab` / `Unpin Tab`（按右键目标当前状态切换；vault 外只读标签恒为 `Pin Tab` 且显示为禁用、不隐藏）
3. `Close`
4. `Close Other Tabs`
5. `Close Tabs to the Right`
6. `Close All Tabs`

理由：菜单没有分隔线，「非破坏性项在破坏性项之前」是既有分组口径（文件树菜单同一方向）。
把 pin 放在定位项之后、关闭块之前，既保持四条关闭路径连续，又不把默认游标（首项）变成 pin。
上屏英文与既有菜单项一致（锁 `en`），右键不改前台。既有「键盘打开与关闭」场景中第二项是
Close 的断言要随新顺序改准——不是改名场景，而是更新正文。

**vault 外只读标签**：Pin 项仍占第二位并禁用、不隐藏——隐藏会让六项菜单在不同会话类型间跳位，
也会让用户误以为功能缺失。禁用项不可执行；按浮层统一导航合同，键盘游标跳过它、指针落在其上
不改游标。该标签不能 pin（2026-12-19 节点 1 P1；理由见 §4.6）。

**命令**：`tab.toggle-pin`，`global`。作用于**活跃 pane 的前台标签**；空工作区（无带路径标签）
无操作；前台是 vault 外只读标签时同样无操作（不报错、不提示、不改状态）。与右键菜单共用同一
状态切换实现；菜单按右键目标，命令只碰活跃 pane 前台。

**为什么一个 toggle 命令而不是 `tab.pin` / `tab.unpin` 两条**：菜单项本来就是一个按状态切换的
单入口；一条命令把「当前状态取反」与菜单的语义对齐，也避免两条命令在键位面板里出现而实际
只有一个动作长得很别扭。用户要「只 pin 未 pin / 只 unpin 已 pin」不成立——空动作语义已保证
重复操作无害。

**默认键位**：不绑（2026-12-19 节点 1 P5 采纳推荐）。登记 `KEYLESS_COMMAND_IDS`，出现在
`COMMAND_IDS` / `COMMAND_META` / 键位面板的标签族，`[keys]` 可重绑 / 解绑。理由：菜单已是主入口，
新命令先不占默认键位，由用户按需绑定；若将来给默认键，需按仓库口径给出三条独立来源（表内 /
原生菜单 accelerator / 系统级）的零冲突核对。

## 4. 交互与生命周期（逐条）

### 4.1 打开动作不替换 pin 标签

- 当前前台是 pin 标签时，**单击文件树**与**普通点击文档内链接**都退回「新开一个标签」：pin
  标签原样保留，新标签成为前台。dirty / 图片会话例外与 pin 例外叠加时，结果仍是新开标签。
- 目标文件已经被打开时，先走既有「同一文件不产生第二个标签」：同 pane 激活 / 跨 pane 移动。
  不能因「当前标签是 pin」就复制第二个。
- 「另存为新文件 / 恢复崩溃备份」是用户对当前标签的显式动作，仍就地替换；pin 状态与 pin
  顺序保留（标签对象没变）。
- pin 被设计成「位置固定」：它不是只读、不锁内容、也不阻止编辑 / 保存。

### 4.2 常驻 / 预览态

本版没有预览态（见 §1）。对任意标签 pin 后，「常驻」的可观察效果就是 §4.1 的不可被普通单击
替换 + 随 vault 持久化。spec 里保留一句未来约束：若未来 reintroduce 可被就地替换的预览标签，
pin 它必须转为常驻——它不要求本版实现预览态，只是不把未来语义堵死。

### 4.3 关闭

- 显式关闭单个 pin：⌘W、×、右键 `Close` 都照常。pin 标签 dirty 时仍弹既有三出口确认（保存并
  关闭 / 放弃修改并关闭 / 取消）；保存未闭环仍不关闭。不新增确认 UI。
- 批量关闭（Close Other Tabs / Close Tabs to the Right / Close All Tabs）跳过 pin：目标集 =
  符合原定义、且未 pin 的标签。全部标签都 pin 时三条都是空动作。批量关闭的逐条确认与「取消
  即停手、已关不回滚」不变；被跳过的 pin 不弹确认。
- Close All Tabs 若还有 pin 余下：pin 保留（pin 顺序不变），前台落到余下标签之一，**不再**
  回到空工作区。只剩无 pin 时仍走原空工作区 + 焦点静态 region 的规则。批量收尾的焦点归还
  仍按「该 pane 当前前台」的既有三出口，不新增分支。
- 全部标签都是未 pin 时，既有 scenario 的断言逐条成立（相关 WHEN 里补上「未 pin」以免歧义）。
- 关闭一个 pin 标签后再打开同一文件 → 未 pin 标签（按打开顺序排）；不记「曾经 pin 过」。

### 4.4 顺序与快捷键

显示顺序 = pinned（pin 顺序） + 未 pin（打开顺序）既是可见的标签栏顺序，也是：

- `tab.next` / `tab.prev` 循环的次序（含 ⌃⇥ / ⌃⇧⇥ / ⌘} / ⌘{ / ⌘⇧, / ⌘⇧. 的所有别名）；
- `tab.goto-1`…`tab.goto-9` 的「第 N 个」；按住 Command 的序号 1…9；
- Close Tabs to the Right 的「右侧」；Close Others / Close All 目标集的遍历顺序；
- 标签栏横向滚动与 `ensureActiveVisible` 的可见标签次序。

pin / unpin 改变显示顺序后立即生效；命令 id 与键位绑定不变。

### 4.5 跨 pane 移动与并 pane

- **移动**（在另一 pane 打开已开文件）：pin 状态随标签走。源 pane 的 pin 顺序移除它；目标 pane
  若它是 pinned，则**追加到目标 pane pin 顺序末尾**（成为最后 pin）；若未 pin，按既有到达顺序
  落在未 pin 组末尾。不新开标签、不重建 `EditorState`、不动撤销史 / 选区 / 滚动。
- **并 pane**（`pane.close` / `harness.toggle` 的并 pane）：左 pane（root）的 pinned 顺序在前，
  并进来的 pinned 顺序保持相对次序追加在后；未 pin 标签仍按既有「root 在前、并入的在后」
  （2026-12-19 Alex 裁决采纳评审 P2-1：与被收起的是哪个 pane 无关）。
  不丢 pin、不弹关标签确认。
- **拖拽**：本版不新增；没有拖拽可改变 pin 顺序。若未来做拖拽排序，这是新的变更，需另审。

### 4.6 改名 / 删除 / 外部只读

- app 内单文件 / 目录改名：既有 `remapSessionPaths` 命中打开中的 session，pin 状态跟着同一个
  标签对象；落盘的 `pinned` / `tabs` 必须同步改成新路径（不能留旧路径）。改名不改变 pin 顺序。
- app 内删除与外部改名 / 删除：沿用 watcher 现状——tab 留在旧路径、内容保留、仍带 pin；重启恢复时该
  条目按既有「不可用条目」跳过并计一次数，`pinned` 里对应项一并丢弃、其余 pin 的相对顺序不变。
  不追踪外部改名，不把缺失文件重新指向别的路径。
- vault 外只读标签：**不能 pin**（2026-12-19 节点 1 P1）。Alex 原话理由：「仅内存 pin 与 vault 内
  pin 的重启行为不一致，会让用户困惑以为是 bug」。右键菜单仍显示六项，但第二项 `Pin Tab` 显示为
  禁用（不隐藏）；`tab.toggle-pin` 对其为空动作。它不入盘、不产生 pin 状态 / pin 图标 / `pinned`
  条目；切 vault 随整窗上下文作废，重启不恢复。

## 5. 视觉与无障碍合同（本 change 无原型）

本 change 没有交互原型 / 原型截图，因此不设「视觉保真」对照；以下为可直接对账的视觉与 a11y 口径：

- **图标**：pin 图标与现有只读锁图标同一细线工艺——10×10 viewBox、`currentColor`、1.3px 描边、
  `aria-hidden="true"`；颜色取现有 `--text-2`，不新增 token / 色值 / 字号。位于文件名之前、
  只读锁图标之前。
- **宽度**：与普通标签同一套几何——高 29px、`max-width: 230px`、圆角 7px、左 12 / 右 8 内边距、
  `.tab-open` 内 gap 5px；**不缩成图标 / 首字 / 固定窄槽**，文件名仍按普通 ellipsis 规则完整
  显示。pin 图标在 min-width 里加 15px（10px 图标 + gap 5px）：clean+pin 58px、dirty+pin 69px
  （基数项为 `calc(Npx + 2.5em)`）。vault 外只读（lock）标签不能 pin，因此没有 lock+pin 组合；
  原 dirty+lock 未来组合口径不变。
- **不叠加标题形态**：标题字形 / 字重 / 字号 / 字号不因 pin 改变；pin 只加图标与读屏名后缀。
  dirty 点、pin 图标、锁图标、关闭钮必须同时可见且不压叠，关闭钮仍是可点击的真实目标。
- **可达性**：图标不进可访问名；按钮的 aria-label 在既有文件名 + 「（未保存）」 / 「vault 外只读」
  之后加上 pin 状态的中文（具体文案编号在实现期进文案表，和既有后缀同法），悬停提示仍给完整
  路径 / 绝对路径与既有原因。
- **eink / 三主题**：不新增色值，图标取 `currentColor`，其余沿用 token；激活态投影规则不变。
- **不新增拖拽 / 不新增浮层**：无新的 overflow 容器、无新的滚动条归属；标签溢出仍用既有横向
  滚动承载（隐藏档滚动条口径不变）。

## 6. 受影响的实现面与验证提示

- 标签模型 / 显示顺序：会话对象加 pin 状态；每个 pane 的 pin 顺序（不要只在 DOM 上挂 class）。
- 标签栏与菜单：`tabMenuItems` 的六项、Pin/Unpin 动态文案、右键目标切换；图标节点与 min-width。
- 顺序消费者：`visibleTabsOf` 的调用点、`tab.next` / `tab.prev` / `gotoTabCommands`、Close
  Others / Right / All 的 target 计算、按住 Command 序号。
- 命令层：`tab.toggle-pin` 进 `COMMAND_IDS` / `GLOBAL_COMMAND_IDS` / `KEYLESS_COMMAND_IDS` /
  `COMMAND_META`；文案表与 `文案-Copy.md` 同步；键位面板的标签族要列出它。
- 会话持久化：Rust `vault_session.rs` 的 `PaneSession` 加 `pinned`（默认空、`valid_entry` 校验、
  `sanitize` 去重和剔除）、读写测试与 ts-rs 导出；前端 `paneSnapshot` / `sessionSnapshot` / 恢复
  计划；rename 的 remap 同步 pinned；写触发点加上 pin 变化并 flush。
- 测试面：unit（顺序、边界、关闭目标、幂等、持久化校验、remap、按键选择顺序）；视觉（标签条
  出现 pin 图标 / 窄窗收缩 / 菜单多一项的截图与断言）；真机场景（右键与命令、单击不替换、批量
  跳过、显式关闭 dirty、重启恢复）。新增 / 修改断言逐条做反向必红实测（见 tasks）。
- 基线：菜单元素级基线与标签条相关截图会变，按人肉裁决点先给 Alex 过目再 `--update`。

## 7. 备选方案与否决理由

| 方案 | 否决 / 采纳 | 理由 |
|---|---|---|
| pin 后标签缩成图标 / 首字 / 窄槽 | 否决（Alex 已裁） | 固定位置不改变可读性；文件名仍要可读 |
| 直接把 pin 标签挪进 `sessions` 原数组 | 否 | unpin 的回归位置与「打开顺序」被破坏，重启恢复也要多存一份；显示顺序应派生自两个有序事实 |
| 单独建 `pinned-tabs.json` / 配置键 | 否 | per-vault 布局已是会话文件；多一份真源与一个写入成败点，无消费者需要它 |
| pin 是文件全局属性，关标签后记住 | 否 | pin 是「本 pane 的位置」不是文件的 flag；关闭忘掉，重新打开是普通标签 |
| 批量关闭用新确认框提示「会保留 pin」 | 否 | 既有菜单行为已明确；不新增确认 UI，保持自动化的既有确认流 |
| 新命令给默认键位 | 否决（2026-12-19 节点 1 P5） | 采纳推荐：默认不绑键，进 `KEYLESS_COMMAND_IDS`，由用户自绑 |
| 拖拽搬移标签并保留 pin | 本版不做 | 现状没有拖拽，属新交互；本 change 只处理既有跨 pane 移动 |

## 8. 验证与反向必红提示（提案阶段）

- `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`：本 change 起草后必须过。
- `bash scripts/docs-check.sh`：相对链接、归档对账（MODIFIED 无静默丢段）、docs 各部分须无 FAIL。
- 实现期：新增断言（顺序 / 关闭目标 / 持久化字段 / 菜单项 / 图标几何）逐条构造反例跑红再恢复
  判绿；尤其「Close Other / Close All 跳过 pin」「单击不替换 pin」「重启恢复顺序」要有正反两条。

## 9. 节点 1 裁决记录（Alex，2026-12-19）

节点 1 通过，6 个裁决点逐一落定（与 `proposal.md`「节点 1 裁决记录」同步）：

- **P1** vault 外只读标签**不能 pin**（原话理由：「仅内存 pin 与 vault 内 pin 的重启行为不一致，
  会让用户困惑以为是 bug」）。右键菜单第二项 `Pin Tab` 显示为禁用（不隐藏）；`tab.toggle-pin`
  对前台是它的情形为空动作。
- **P2** 采纳推荐：普通点击文档内链接也不替换 pin 标签，与单击文件树同一例外。
- **P3** 采纳推荐：对 pin 标签执行另存为 / 恢复崩溃备份仍就地替换并保留 pin。
- **P4** 采纳推荐：跨 pane 移动追加到目标 pin 组末尾；并 pane 时幸存 pane 的 pin 在前、被并 pane 保持
  相对顺序追加在后。
  **补记（Alex，2026-12-19，实现评审 P2-1）**：「幸存 pane」改为「左 pane（root）」——实现里合并后的
  标签一律落在 root 的标签条，未 pin 标签本来就是「root 在前、并入的在后」，pin 组与它同向；与被收起的
  是哪一个 pane 无关。代码不动，两份 delta 正文改准。
- **P7**（pin 标签上的 Back / Forward，实现评审 P2-2，Alex 2026-12-19 13:38 裁决）——保持现状：
  就地导航并保留 pin，和浏览器的 pin 标签一样（pin 锚的是标签位置，不锁文档）。作为「pin 标签不被
  替换」的显式例外写进 multi-tabs delta 并补一条 scenario。
- **P5** 采纳推荐：`tab.toggle-pin` 默认不绑键（`KEYLESS_COMMAND_IDS`）。
- **P6** 采纳推荐：unpin 后回到未 pin 组按打开顺序的位置。Alex 理由：数据模型只维护 pin 列表，
  unpin 即移出，最简单。