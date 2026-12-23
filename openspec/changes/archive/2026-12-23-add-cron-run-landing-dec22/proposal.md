# Proposal: 运行结果回报落地位置——点击后打开并定位（ADR 0015 第 5 条全量）

- Change ID: add-cron-run-landing-dec22
- 日期: 2026-12-22
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0015](../../../../docs/adr/0015-cron-task-delegation.md) 第 5 条；落地拆分第 4 项的**上半**（脚本执行者留给下一环）
- 调查依据: 备忘录 `.local/reports/script-executor-landing-dec22.md`（git 外，261 行，只读调查）

> **节点 1 裁决（2026-12-22 17:49，Alex）**：原话「add-cron-run-landing-dec22这个提案我没有异议，采纳」。
> 下文 D1–D9 的代裁全部按现稿采纳，无否决项。
>
> **授权代裁留痕（2026-12-22）**
>
> 下面「已定方案（代裁）」的 D1–D5 是**编排方代裁**，不是 Alex 逐条看过方案后的批准。依据是 ADR 0015
> 第 5 条已定方向（执行者回报落地位置、用户点击通知时按回报打开并定位、任务配置 MUST NOT 写死位置），
> 以及编排方对备忘录第 5 节里「落地口径 / 是否自动落地 / 落地目标是否进台账」三条的收口。Alex 可在节点 1
> 逐条否决；否决哪一条，spec 增量按该条重写。
>
> **本轮修订（2026-12-22，编排方）**：起草稿曾把落地限定在「点击到点通知发起的那次运行」与「面板立即运行」，
> 起草时指出这收窄了 ADR 0015 第 5 条。编排方确认该冲突成立，改为**按 ADR 全量做**：任何回报了落地位置的
> 运行，用户点击对应通知时都打开并定位（含 `run-then-notify` 的结果通知与应用退出后的跨进程点击）；
> `silent-run` 没有通知，落地通过任务列表行提供；无人值守运行同样可以回报。代价是 `cron-state.json` 会落下
> vault 相对路径（见 D3）。
>
> **第二轮（2026-12-22，编排方）**：起草时另列了四条待裁决点，编排方逐条定下（见 D6–D9），依据一并写明。
> 第 5 条（白名单 9→10 会让子运行定义的界一起变宽）不进代裁，留给独立评审核。Alex 仍可在节点 1 逐条否决。

## 先看这里

定时任务跑完，用户想知道「结果在哪」。今天没有这条路：执行者（agent）只能在回复里写一个路径，用户得
自己去找；应用也没有「外部事件触发」的打开并定位入口。本 change 补上这一段：

- 执行者在运行结果里回报「哪个文件、哪个位置」（vault 相对路径 + 可选标题 + 可选行号 + 运行时的文件指纹）。
- 运行终态时把同一份落地目标写进两处同源快照：结果通知的台账条目 / 进程内上下文（供点击用，含跨进程）
  与运行记录（供任务列表行用）。
- 三个入口进落地：点击结果通知（用户动作，直接落地）；点击到点通知或「立即运行」发起的那次运行完成后，
  给一条带动作的提示，用户点了才落地（不自动跳转）；任务列表里带落地目标的运行行。
- 落地按三档降级：指纹一致用行号；指纹不一致用标题重新解析；都不成立只打开文件并给一句人话。
- 落点实现全部复用既有唯一实现；落地只移动光标与视口，不改写文件内容。

范围只做「回报 + 用户点击后打开并定位」。脚本执行者（不经模型的运行）留给下一环，但回报通道的形状按
两种执行者都能用来设计。

## Why

事实来源（除标注外均以 `master@22c58550` 为准）：

- **落地动作有一份现成且唯一的实现，但今天只接在两处用户手势上**。`openPathAtLine`（打开 → 转场窗口内
  落点 → 下一帧复核）、`jumpPlanFor`（唯一装配点）、`revealLineAt`（1-based 行号 → 行首落点 + 居中滚动
  的唯一实现）今天只服务快速打开（⌘P）与 harness 面板的路径链接。备忘录第 19、137–143 行。
- **缺的是两样东西：外部事件入口、运行结果回报位置的通道**。备忘录第 143 行原话：没有「外部事件触发」
  的入口（Rust 侧 → 前端打开并定位），也没有「运行结果回报位置」的通道。
- **定位口径的稳定性有明确排序**。行号在文件上方被改动后漂移，越界还会被静默钳到末行（错位是静默的）；
  标题文本不变即稳定，缺失时可提示；字符偏移最脆，且要新写一份落点算式。备忘录第 147–157 行。
- **运行结束不是用户动作**。cron 既有规则写明：点击结果通知时键盘焦点保持在正文编辑器、MUST NOT 改变
  正文的阅读位置（`openspec/specs/cron/spec.md` 第 254–257 行）。运行完成时抢视口与焦点与这条同源。
- **回报结构里的 revision 有现成口径**。`fs_io::file_revision` 就是内容 sha256（`src-tauri/src/fs_io.rs`
  第 1459–1463 行），保存链路的 CAS 基准同一口径；前端 `fs_read_snapshot` 已返回内容与 revision
  （`src/ipc.ts` 第 127–130 行）。
- **vault 边界校验有现成实现**。`fs_io::resolve_in_vault` 拒绝绝对路径、`..` 穿越与符号链接逃逸并返回
  规范化后的真身（`src-tauri/src/fs_io.rs` 第 902–952 行）；agent 侧另有 deny 闸 `resolve_in_vault_for_agent`
  （第 960–969 行），deny 命中与「不存在」同形。
- **点击处置已有一处统一收口**。进程内与跨进程两条通道交出同一形状的已校验点击上下文并进入同一段处置
  实现（`openspec/specs/cron/spec.md` 第 230–241、750–754 行）；落地目标挂在这份上下文上即可同时覆盖
  进程内点击与跨进程点击。
- **归属**：备忘录第 219 行判断落地动作走 OpenSpec change（新增一条「运行结果 → 落地目标 → 编辑器打开并
  定位」的通道，实现面几乎全是复用），脚本执行者另议。

## 已定方案（代裁）

### D1 不自动落地，但点击本身就是用户动作

「运行完成」这个事件本身 MUST NOT 自动打开文件、MUST NOT 移动光标、MUST NOT 抢焦点：点击到点通知发起的
那次运行与任务列表「立即运行」发起的那次运行到达终态时，SHALL 给一条带动作的提示（动作文案「打开」，
Alex 2026-12-23 裁决；任务列表行的主动作仍是「打开并定位」），
用户点了才落地。**结果通知的点击本身就是用户动作**：上下文带落地目标时直接落地，MUST NOT 再加一条提示
让用户点第二次。

- 依据：cron 既有规则「点击结果通知时键盘焦点保持在正文编辑器、MUST NOT 改变正文的阅读位置」
  （`openspec/specs/cron/spec.md` 第 254–257 行）。运行结束不是用户动作；点击通知是。备忘录第 164 行同向。
- 被否备选：运行完自动跳转（抢视口与焦点）；以及「点击结果通知后也先给提示、再点一次才落地」（把一次
  用户动作拆成两次）。
- Alex 可在节点 1 否决。

### D2 回报结构与三档降级

回报 = vault 相对 `path` + 可选 `heading`（单段标题文本）+ 可选 `line`（1-based）+ `revision`（运行时的文件
指纹，复用 `fs_io::file_revision` 的 sha256）。落地时三档降级：

1. 当前盘上 revision 与回报一致且带 `line` ⇒ 用 `line`；
2. 带 `heading`（一致但无 `line`，或已不一致）⇒ 打开后用**既有**标题解析重算行号；
3. 都不成立 ⇒ 只打开文件、不定位，并给一句人话。

- 依据：备忘录第 153–157 行的推荐口径；revision 的现成实现见上。
- 被否备选：字符偏移（任何上方改动即失效，且要新写一份「偏移 → 落点 → 滚动」算式，撞 REVIEW.md「同一语义
  两处真源」条）。
- 两处收窄（与备忘录推荐不完全一致，见「起草期发现的事实与待评审点」第 2、3 条）：`revision` 由后端
  在回报时自己算，模型不提供；`heading` 只支持单段标题文本，同名多个时按「无法确定位置」降级。
- Alex 可在节点 1 否决。

### D3 按 ADR 0015 第 5 条全量落地；落地目标进两处同源快照

任何回报了落地位置的运行，用户点击对应的通知时都打开并定位：

- `run-then-notify` 的**结果 / 失败通知**（含应用退出后的**跨进程点击**）：点击即落地。
- `notify-then-run` 点击后发起的那次运行、任务列表「立即运行」发起的那次运行：完成后给提示，用户点动作
  才落地（D1）。
- `silent-run` 没有通知：落地通过任务列表里带落地目标的运行行提供。

落地目标在**运行终态**时写入两处同源快照：① 结果通知的台账条目 / 进程内上下文表条目（供点击用，含跨进程）；
② 该次运行的运行记录（供任务列表行用）。两处 MUST 同源，MUST NOT 各自重新推导。快照内容只有 vault 相对
`path` + 可选 `heading` + 可选 `line` + `revision`，MUST NOT 落绝对路径。

- **代价（写明）**：`cron-state.json` 因此会存 vault 相对路径（不含 vault 根）。这是对已归档 change
  `add-cron-task-visibility-dec20`「运行记录 MUST NOT 记录 prompt、运行正文或 vault 路径」的有意例外，
  口径与依据见 D6。
- 依据：ADR 0015 第 5 条；备忘录第 175、248 行把「落地目标是否进台账」列为裁决点，第 260 行提醒台账写入
  原子性与裁剪对落地目标的影响未验证——本 change 因此要求落地目标与条目**同一次原子落盘**、裁剪**整条**进行。
- 被否备选：落地只服务用户在场发起的运行（起草稿的方案，收窄了 ADR 第 5 条，已被编排方否掉）；以及
  「落地目标只进进程内上下文表、不进台账」（跨进程点击会拿不到）。
- Alex 可在节点 1 否决。

### D4 回报通道对两种执行者通用；工具进 cron 交接白名单

agent 经工具回报。查过现有工具：9 件 vault 工具（`vault_read` / `vault_search` / `vault_list` / `vault_patch`
/ `vault_create` / `vault_move` / `vault_delete` / `skill_load` / `cli_run`，`src-tauri/src/harness/tools.rs`
第 168–178 行）加调度 / 编排 / 策略 / 设置工具，**没有**任何一件能把「落地位置」交回给应用。因此新增一件
「回报落地位置」的工具，并把它放进 cron 交接的工具白名单这个闭集合（9 件 → 10 件）：**每一次 cron 运行**
（含无人值守运行）都拿得到它。交互发送路径与子运行 MUST NOT 拿到它（没有落地接收端、没有消费者）。
脚本执行者留给下一环，但通道形状（一份结构化回报值 + 一个接收端 + 一处校验 + 两处同源快照 + 一份落地
实现）先按两种执行者都能用来设计。

- 依据：备忘录第 143、214–215 行；白名单的闭集合语义见 `src-tauri/src/harness/run.rs` 第 1036–1057 行。
- 被否备选：让 agent 在回复正文里写一个路径、由前端正则抓（与「输出中的 vault 路径可点击」混成一条）；
  以及「工具不进白名单、作为白名单闸之后唯一追加项」的旁路（起草稿方案，编排方已否：闭集合不留旁路）。
- Alex 可在节点 1 否决。

### D5 安全

回报的 `path` 规范化后 MUST 落在目标 vault 内，逃逸（绝对路径 / `..` / 符号链接）则丢弃回报并落诊断；
状态与通知里 MUST NOT 落绝对路径（只落 vault 相对路径）；定位只移动光标与视口，MUST NOT 改写文件内容。

- 依据：`fs_io::resolve_in_vault` 的既有边界（第 902–952 行）；不改写源文件铁律（ADR 0003 第 3 条）与
  ADR 0012（只显露、不预演）。
- 校验走 agent 侧 deny 闸（`resolve_in_vault_for_agent`，deny 命中与「不存在」同形）：否则模型可以用回报
  工具探测 deny 文件是否存在。代价是 agent 不能把落地指向 deny 文件（用户仍可自己打开）。
- 被否备选：接受模型给的绝对路径并在前端拼 vault 根（把边界校验交给 webview）。
- Alex 可在节点 1 否决。

### D6 状态文件只落 vault 相对路径；绝对路径仍然禁止

落地目标写进 `cron-state.json`（台账条目与运行记录）时，SHALL 只允许 **vault 相对路径**（`path` 为 vault 内
相对路径，`heading` / `line` / `revision` 随之），**绝对路径仍然禁止**——含 vault 根在内的任何绝对路径 MUST NOT
落进状态文件、通知与诊断。

- 依据：已归档 change `add-cron-task-visibility-dec20` 的「运行记录 MUST NOT 记录 prompt、运行正文或 vault 路径」
  一条，其立法本意是**绝对路径与通知外泄**（绝对路径会泄露用户目录结构，通知会把它带出应用）。本条把口径
  精确化为「只允许 vault 相对路径、绝对路径仍禁止」，是**精确化而非推翻**：落地目标是文件名与定位信息，不含
  vault 根；状态文件只落在用户本机的配置目录，不进 git、不进通知、不进诊断；ADR 0015 第 5 条要求点击后按回报
  打开并定位，跨进程点击与 `silent-run` 的面板行都依赖这份快照落盘。
- 被否备选：落地目标完全不落盘（起草稿方案，跨进程点击与 `silent-run` 拿不到，编排方已否）；以及「连 vault 根
  一起落盘」（与既有禁令冲突，会泄露目录结构）。
- Alex 可在节点 1 否决。

### D7 结果通知点击的焦点分叉

上下文带落地目标时，点击结果 / 失败通知 = 恢复该次运行的会话 + 打开目标文件并定位 + 键盘焦点交给目标编辑器
（harness pane 展开并恢复会话但不抢焦点）；上下文不带落地目标时维持现行行为（焦点留在正文、阅读位置不变）。

- 依据：这是 ADR 0015 第 5 条（Alex 已批准：「用户点击通知时 Lumir 按回报打开并定位」）的**直接后果**，不算
  新裁决——第 5 条要求点击后落到文件位置，而「焦点留在正文、阅读位置不变」与「落到某一行」不能同时成立。
  spec 增量里写成对「通知的投递与点击唤起」的 MODIFIED：焦点条款只在上下文不带落地目标时逐字成立。
- 被否备选：点击后先给提示、再点一次才落地（把一次用户动作拆成两次，与 D1 冲突）；以及「落地但不交焦点」
  （用户点了通知要看结果，光标不在目标位置，随后的键入无处可落）。
- Alex 可在节点 1 否决。

### D8 面板行改写成对任务面板条款的 MODIFIED

带落地目标的运行记录，行内主动作改为「打开并定位」，「打开会话」收进该行「…」菜单；无落地目标的行维持
「打开」= 恢复会话。这条落点写成对已归档 `add-cron-task-visibility-dec20` 的「modeline cron 指示器与任务面板」的
MODIFIED（正文 = 归档后 living 的现行正文 + 本 change 的改动）。

- 依据：起草时该条款尚未进 living spec（对它写 MODIFIED 会指向不存在的基线）；该 change 已于 2026-12-23 归档，
  门禁前提成立，行为口径与原 ADDED 条款声明逐字相同。
- 被否备选：继续用 ADDED 条款声明覆盖关系（前提已不成立，且与 delta 里其余落点的 MODIFIED 口径不一致）。
- Alex 可在节点 1 否决。

### D9 到点通知的幂等重复点击不落地

`notify-then-run` 的到点通知：点击它发起的那次运行，落地入口是**完成后的「打开」提示**与任务列表行；
对同一条到点通知的幂等重复点击维持「只打开已有会话」，不落地。到点通知的台账条目在投递时还没有回报，
MUST NOT 带落地目标，也 MUST NOT 被后续运行回填。

- 依据：台账条目是投递时刻的快照，既有条款写明条目在写入时快照、后续运行 MUST NOT 改写既有条目
  （`openspec/specs/cron/spec.md` 第 403–404 行）。回填会破坏这条判据，并让「点的是哪条通知」与「哪次运行」
  重新纠缠。点击发起的那次运行不缺入口：提示与面板行都在。
- 被否备选：重复点击时按「该任务当日最近一次运行」的落地目标落地（读最新，违背快照纪律；同一任务一天多次
  运行时会落错）。
- Alex 可在节点 1 否决。

## What Changes

逐条对应 `specs/` 增量：

1. **回报通道**（`specs/cron/spec.md` ADDED「运行结果的落地位置回报」）：结构化回报值；`path` 经既有 vault
   边界校验 + agent 侧 deny 闸，逃逸 / 不存在 / 非文件一律丢弃并落诊断；`revision` 由后端在回报时计算；
   同一次运行多次回报以最后一次为准；**每一次 cron 运行都有接收端**（含无人值守）；MUST NOT 写任务配置。
2. **终态快照**（ADDED「落地目标的终态快照」）：同一份落地目标写进两处——结果通知的台账条目 / 进程内
   上下文表条目（与条目同一次原子落盘）与运行记录（与终态同一次落盘）；只落 vault 相对路径 + 可选
   `heading` + 可选 `line` + `revision`；裁剪整条进行；到点通知不回填。
3. **入口与点击语义分叉**（ADDED「落地入口与点击语义分叉」）：三个入口（结果通知点击直接落地；点击发起 /
   「立即运行」完成后给提示动作；任务列表行）；有落地目标时结果通知点击 = 恢复会话 + 打开并定位 + 焦点
   交目标编辑器（pane 展开恢复会话但不抢焦点），无落地目标时维持现行行为；落地失败不把已接受的点击变成
   拒绝；面板行主动作分叉。
4. **三档降级与收口**（ADDED「落地定位的三档降级与收口」）：三档降级、四类收口、零字节改动、不产生
   瞬态行高亮、焦点走既有 `jumpToLine`、三个入口共用同一份落地实现。
5. **白名单**（`specs/cron/spec.md` MODIFIED「对话式任务注册」）：cron 交接的 `tool_policy.allow` 由 9 件
   改为 10 件（9 件 vault 工具 + 落地位置回报工具），仍是闭集合；四件调度工具仍只在交互发送路径注册。
   该 requirement 的文本以已归档 change `add-cron-task-visibility-dec20` 并入 living 后的现行正文为基。
6. **agent 侧工具**（`specs/harness/spec.md` ADDED「落地位置回报工具」）：参数只有 `path` / `heading` /
   `line`；进 cron 白名单；交互发送路径与子运行不可见；回执结构化且不泄露绝对路径与 deny 存在；工具描述
   写明调用时机。

## 落地入口归属哪个 capability

**归 `cron`**，理由三条：

1. 触发源、生命周期与可见面都挂在 cron 的一次运行上：回报属于某次运行，快照在这次运行终态时写，入口是
   这次运行的通知与任务列表行。离开 cron 就没有消费者（REVIEW.md「值或开关声明了却没有消费者」条）。
2. 落点实现全部复用既有唯一实现，本 change 不新增导航语义。`quick-open` 的「打开落点与行跳转」与
   `harness` 的「输出中的 vault 路径可点击」继续约束被复用的原语；本 change 的 delta 只写「MUST 复用、
   MUST NOT 另写落点算式」这条指针，不在那两份合同里各立一份。
3. 若放进 `quick-open`，会把「⌘P 输入面」的能力面与「一次运行的结果落地」混在一起，而两者对焦点的口径
   恰好相反（快速打开把焦点交还编辑器并落点；结果通知点击现行明文不抢正文焦点）。同名字下两套焦点口径
   是下一次误引用的入口（REVIEW.md「设定类现状断言只读了 requirement 的一句话」条）。

agent 侧的**工具**归 `harness`（工具定义与注册面在 harness 的合同里），因此本 change 有两份 delta：
`specs/cron/spec.md` 与 `specs/harness/spec.md`。

## 对现行条款的改动

本 change 有三处对现行条款的改动（D6–D8），原先以「有意例外 / 覆盖」声明表达，现已全部写成对相应 requirement 的
MODIFIED；这里只列 spec 正文里对应的位置，供 reviewer 对账：

1. **对现行「通知的投递与点击唤起」的焦点条款**：现行写「点击结果通知时键盘焦点 SHALL 保持在点击前的正文
   编辑器上、MUST NOT 改变正文的阅读位置」。有落地目标时改为「恢复会话 + 打开并定位 + 焦点交目标编辑器」。
   依据 ADR 0015 第 5 条。例外只在上下文带落地目标时成立——写成对该条的 MODIFIED。
2. **对已归档 `add-cron-task-visibility-dec20` 的「运行记录」条款**：那条写「MUST NOT 记录 prompt、运行正文或
   vault 路径」。本 change 取「不含 vault 根的相对路径」口径，落地目标进运行记录——写成对该条的 MODIFIED。
3. **对已归档 `add-cron-task-visibility-dec20` 的「modeline cron 指示器与任务面板」条款**（已随它并入 living spec）：
   带落地目标的运行行主动作改为「打开并定位」，「打开会话」收进「…」菜单；无落地目标的行维持「打开」= 恢复会话——
   写成对该条的 MODIFIED。

## 起草期发现的事实与待评审点

本节只留事实与待评审项；已定的裁决全部在「已定方案（代裁）」的 D1–D9 里。

1. **瞬态行高亮用不了**。备忘录第 142、180 行把 `highlightLineRange` 列为可复用实现；但 living spec 写明该
   瞬态高亮**只**由 harness 面板正文里的路径链接触发，快速打开、wikilink 锚点跳转与「跳转到行」命令
   MUST NOT 产生它（`openspec/specs/harness/spec.md` 第 1661–1663 行）。本 change 复用 `openPathAtLine`
   但不传 `lineEnd`，因此不产生高亮。
2. **`revision` 由后端算，不接受模型提供**。模型算不出 sha256，让它填等于让它填一个不可信的值；后端在
   回报时读文件算一次即可。代价：回报时目标文件必须存在且可读，否则整笔回报被拒（工具回执结构化错误，
   模型可改路径重试）。
3. **`heading` 收窄为单段标题文本**。备忘录第 150、156 行按「标题锚点（多级路径）」推荐，并建议复用
   `toc.ts` 的 `extractHeadings`；但 `extractHeadings` 只产出扁平标题表（`src/toc.ts` 第 219–241 行），
   多级下钻在 Rust `link_graph::drill`（`src-tauri/src/link_graph.rs` 第 479–501 行），而备忘录第 259 行
   明确说两份实现在 frontmatter / 围栏代码 / setext 上的口径差异**未逐条对拍**。支持多级路径要么新写第三份
   下钻（撞 ADR 0013 第 3 条），要么新增一条 IPC 走 Rust 索引（引入索引新鲜度问题）。同名标题出现多次时
   按「无法确定位置」降级，不猜。
4. **依赖已归档 change**。`Trigger::Manual` 与 `cron_run_now` 已随 `add-cron-task-visibility-dec20`（已归档）
   进入 master（`src-tauri/src/cron.rs`、`src-tauri/src/commands.rs`）。本 change 的运行记录快照与任务列表行入口依赖它先落地；台账条目
   带落地目标、结果通知点击落地、无人值守回报这三块只依赖已归档的既有链路。
5. **与已归档 change `fix-cron-rejection-notice-dec21` 的提示呈现交叠**。那个 change 也在改 cron 的 app 内
   提示（锚 modeline、8 秒、动作按钮）。本 change 的终态提示锚点沿用既有提示归属解析（`harnessPaneMount()`），
   时长沿用 `src/toast-stack.ts` 的 `LIFETIME_MS`（带动作的 neutral = 8000ms），MUST NOT 新增第二套锚点或
   时长规则。两个 change 都落地时按归档后的既有口径对齐。
6. **台账写入原子性与裁剪对落地目标的影响未验证**（备忘录第 260 行）。本 change 的对策是「落地目标与条目
   同一次原子落盘、裁剪整条进行」，但跨进程恢复路径上「台账写失败后同进程点击照常」这类既有分支需要
   实现期逐条回扫。
7. **白名单 9→10 会让子运行定义的界一起变宽**（留给独立评审核）。`TOOL_NAMES`
   （`src-tauri/src/harness/tools.rs` 第 165–183 行）同时是「execute 的 match 清单」与「子运行定义白名单的界」；
   把落地位置回报工具加进去，界会一起变宽。design §3.3 给了两条实现路径并要求一条「子运行的工具清单里没有它」
   的单测，tasks 2.2 同。这一条不进代裁，由独立评审核。

## Non-goals

- 脚本执行者（不经模型的运行、脚本存放位置、脚本指纹、判定口径）：下一环。
- 跨 vault 后台运行：落地沿用既有 `ensureCronVault` 切换（用户在场），不引入跨 vault 后台运行。
- 自动落地：见 D1。
- 任务配置写死落地位置：ADR 0015 第 5 条明文禁止，配置侧不加任何字段。
- 回报进系统通知：通知标题与正文不变，落地目标只在点击后消费。
- 多级标题路径的定位：见「起草期发现的事实与待评审点」第 3 条。
- 到点通知回填落地目标：台账条目是投递时刻的快照，不回填（因此到点通知的幂等重复点击不落地）。
- 运行记录与任务列表的其它呈现（条数、排序、筛选）：不改。

## Impact

- 影响的 specs：`cron`（4 个 ADDED + 4 个 MODIFIED）、`harness`（1 个 ADDED）。MODIFIED 落在「对话式任务注册」
  「运行记录」「modeline cron 指示器与任务面板」「通知的投递与点击唤起」四条，文本都以归档后 living 的现行正文为基。
- 影响的代码（概述）：`src-tauri/src/cron.rs`（回报值、接收端、终态两处快照、点击上下文带落地目标）、
  `src-tauri/src/harness/tools.rs`（新工具的定义与执行、白名单成员）、`src-tauri/src/harness/run.rs` 与
  `src-tauri/src/harness.rs`（接收端注入、白名单 10 件）、`src-tauri/src/lib.rs`（终态快照与点击处置发事件）、
  `src-tauri/src/fs_io.rs`（只读复用，不改）、`src/main.ts`（提示与落地处理）、`src/cron-panel.ts`（任务列表
  行的主动作分叉，随 visibility 落地）、`src/harness-path-link.ts` 与 `src/editor.ts`（只复用，不改算式）、
  文案表、`src/bindings/**`（ts-rs 重导出）。
- 关联约束：冷启动 <300ms 不受影响（回报与提示都在运行期）；不改写源文件铁律不受影响（落地零字节改动）；
  ADR 0012（只显露、不预演）与 ADR 0013 第 1、3 条（按压期间布局不动、同一判定单一实现）相容。
- 依赖：`add-cron-task-visibility-dec20` 先落地（运行记录与任务列表行入口）——它已于 2026-12-23 归档并入 master。
- **归档顺序（有序链，串行）**：add-cron-run-landing-dec22 → add-cron-hourly-schedule-dec21 → add-cron-cross-vault-run-dec21 → add-cron-script-executor-dec22；后一环归档前按前一环归档后的 living 重做底稿。本 change 是这条链的第 1 环。

## 验收判据

- **单测**：三档降级各一条（revision 一致用行号 / revision 变化后按标题重算 / 都不成立只打开）；逃逸路径
  丢弃（`..`、绝对路径、符号链接逃逸各一条，含诊断事件）；revision 变化（回报后改文件再落地）；回报被拒的
  各原因各一条回执；同一次运行多次回报以最后一次为准；无人值守运行同样可回报；终态两处快照逐字相同且只
  含 vault 相对路径；到点通知不回填；裁剪不拆散条目与目标；点击上下文带目标 / 不带目标两条分叉。
- **视觉场景**：终态提示与动作在场（文案、动作按钮、锚点归属）；任务列表行的主动作分叉；落地后目标行进入
  视口。
- **真机场景**：点击到点通知 → 运行 → 提示 → 点动作 → 文件打开且光标在当天标题下；点击结果通知 → 会话恢复
  且文件打开定位；跨进程点击结果通知同样落地；`silent-run` 经任务列表行落地；文件不存在 / 目标会话有未保存
  修改 / vault 切换被拒各一条收口。
- **零字节改动**：落地前后目标文档内容与 revision 逐字节不变、撤销栈不变。

## AI 入口

新增一件「回报落地位置」的工具（参数 `path` / `heading` / `line`），进 cron 交接白名单，属 harness 的工具面；
工具描述写明「运行做完了、结果在某个文件的某个位置时调用它」。实现期重新生成 `lumir` skill
（`scripts/gen-lumir-skill.mjs`）并 `--check`。本 change **不改**「定时任务」固定段的正文（该 requirement
已被已归档 change `add-cron-task-visibility-dec20` MODIFIED，叠第二份 MODIFIED 会让归档对账失真）。

## 节点 2：归档记录（实现完成后填写）

口径见 [docs/process/openspec-workflow.md](../../../../docs/process/openspec-workflow.md)「状态分列」与
「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现合入 master `7d2a873e`；真机发现的 immediate 入口缺陷修复合入 `293b1d65` |
| released | 不适用 | 本批不打包 |
| machine PASS | 是（`all` 档一项既有红灯，见归档前第 4 条） | 读数见归档前第 4 条；证据 `.local/reports/gate-all-2026-12-23/` |
| native PASS | 是 | 1322 / 1324 / 1325 PASS（2026-12-23，模拟点击探针，无人工点击）；证据 `.local/acceptance/2026-12-23/` |
| archived | 是 | 归档提交 `f1f2bf86` + `--archived` PASS（见归档后段） |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 归档前 — 2026-12-23：

1. **方案已批准**：Alex 2026-12-22 原话「add-cron-run-landing-dec22这个提案我没有异议，采纳」。实现期没有静默扩 scope：真机发现的 immediate 入口缺陷修复是缺陷修复；终态提示动作文案改为「打开」是 Alex 2026-12-23 的裁决（原话「按钮折行很难看，改为“打开”」）。
2. **独立 reviewer**：非作者独立评审共四段——实现三轮（首轮 revise：落地工具在 known 闸被拦下等 5 条；第二轮 revise：tasks 3.4 / 4.7 声称的单测不存在等；第三轮 clean，绑定 `2f932d3e`）；合入后文档层评审 clean（绑定 `3ea3fe6e`）；真机缺陷修复由另一位非作者独立评审 clean（绑定 `293b1d65`，含合入时冲突解决的增量确认）；归档前收尾提交 `82f04206` 只改一处代码注释的归属与 tasks 备注。
3. **tasks 完成**：6.2 与 6.4 未勾并就地写明理由（6.2：提示不压正文 / 不抢焦点、落地后目标行进入视口未做；6.4：变异判红由评审抽样完成，未逐条做完）。6.5 的 `gate.sh all` 一项按 Alex 2026-12-23 裁决按既有红灯处理；6.6 即本块。
4. **门禁与真机**：machine —— `scripts/gate.sh quick` → `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`、`scripts/gate.sh visual` → `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`（`293b1d65`，退出码均为 0）。最终树 `82f04206` 上 `scripts/gate.sh all` → `GATE RESULT: 25/26 PASS（SKIP 1，沿用 0）`（退出码 1；SKIP 1 = `tsc-visual`，`tests/visual` 依赖未装），唯一 FAIL 是 `perf-thresholds` 的 resident-memory（271.34MB vs 门禁阈值 250MB）；该失败在 master 上已存在（`917698c7` 同日实测 267.47MB；主仓 `.local/perf/gate-status.json` 2026-12-03 记录 266.91MB 已 fail），机器空闲时测得。Alex 2026-12-23 裁决按既有红灯处理（原话「1。」）。冷启动 median 140.37ms、p95 159.10ms（合同 <300ms）。证据 `.local/reports/gate-all-2026-12-23/`（git 外，可 `ls`）。native —— 1322 PASS（11:32）、1324 与 1325 PASS（16:02），证据 `.local/acceptance/2026-12-23/`。
5. **规格对账（归档前读数）**：`bash scripts/docs-check.sh` PASS（含 `scripts/openspec-archive-check.mjs` 门禁模式）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 37 passed, 0 failed (37 items)`；归档跟踪队列有且仅有一条本 change 的条目。

### 归档后 — 2026-12-23：

- 归档提交：`f1f2bf86`；归档目录 `openspec/changes/archive/2026-12-23-add-cron-run-landing-dec22/`，并入后的 living spec `openspec/specs/cron/spec.md`、`openspec/specs/harness/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs add-cron-run-landing-dec22`，exit 0）：`cron: update`（`+ 4 added`、`~ 4 modified`）；`harness: update`（`+ 1 added`）；`Totals: + 5, ~ 4, - 0, → 0`；`Change 'add-cron-run-landing-dec22' archived as '2026-12-23-add-cron-run-landing-dec22'.`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 3 处（扫过 5 篇 Markdown / 4 条相对链接）`。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-23-add-cron-run-landing-dec22：4 条 MODIFIED，对比 80 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-23）。
- 依赖交接：链上后三环 `add-cron-hourly-schedule-dec21` → `add-cron-cross-vault-run-dec21` → `add-cron-script-executor-dec22` 对 `cron` 的 MODIFIED（运行记录 / modeline cron 指示器与任务面板 / 通知的投递与点击唤起 / 对话式任务注册）需按归档后的 living 文本重做底稿；本 change 的 `harness` ADDED（落地位置回报工具）已进 living。
