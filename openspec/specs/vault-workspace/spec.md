# vault-workspace Specification

## Purpose

定义 vault 的打开与记忆：经系统目录选择器打开 vault、写入 `last_vault` 并在启动时自动恢复（恢复在主线程之外执行，前端有「恢复中」可见态）。M1 出口（只读浏览真实 vault，ADR 0004 §1）的承载面之一。多 vault 能力并入后本 capability 还覆盖：注册表与显式重映射（单激活、稳定 id、注册项可从列表移除——只删该项注册文件 `<config>/vault-registry/<vault-id>.json`，盘上目录与按 id 键控的标签 / 阅读位置 / harness 会话留存不动，重新加入铸新 id；失效项自动治理仍只打归档标记、不删注册项）、切换器入口与列表浮层的形态、新增 / 切换 / 失效项重新定位与清理、按 vault 持久化标签列表（有序相对路径 + 激活项，不存未保存内容 / 撤销史 / 光标与滚动位置），以及每次装载后按该列表恢复标签。由 change `add-vault-workspace` 归档并入（2026-09-05，实现 M18 + M20 接线；真实 vault 出口验收由 Alex 人肉执行，见归档 tasks.md 5.2 标注），由 change `startup-restore-off-main-thread` 归档并入（2026-09-18，实现 M159——启动恢复移出主线程、`restore_pending` 与 `vault:restore_finished`），并由 change `multi-vault-workspaces` 归档并入（2026-09-18，实现 M162 + M163 + M164——列表与浮层、切换守卫、会话持久化与装载后恢复），由 change `list-filter` 归档并入（2026-09-24，实现 M199——两处 vault 列表浮层的输入筛选：大小写折叠子串匹配、结果集与游标空间、无命中态），并由 change `remember-reading-position` 归档并入（2026-09-24，实现 M194——按 vault 持久化阅读位置：独立文件 `<config>/lumir/reading-positions/`，标签列表文件仍不含滚动位置）。由 change `pane-system-split-view` 归档并入的增量（2026-10-05，实现 M315–M322）：vault-sessions schema 扩展 `panes` / `harness_pane` / `pane_split_ratio`，按 vault 恢复内容区 pane 布局（含分隔条位置），沿用既有的 tmp+rename / 版本不符=无历史 / 写失败降级 / `valid_entry` 纪律。由 change `vault-and-session-removal` 归档并入（2026-10-24，实现 M646 + M668——失效 vault 的处置与清理、列表移除与行内两步确认 / 撤销；sessions 移除由 M406 交付，本 change 只核实、不改动）。

## Requirements

### Requirement: vault 打开

系统 SHALL 提供 `vault_open` command 调系统目录选择器打开一个目录作为 vault；用户取消选择 SHALL NOT 产生错误状态。打开成功 SHALL 触发一次全量枚举（见 fs-io「全类型递归枚举」）并启动 watch（见 fs-io「watch 增量事件流」）。同一时刻 SHALL 只有一个打开的 vault；再次打开 SHALL 替换当前 vault 并停止对旧 vault 的监听。

打开段（`reconcile_vault` → watch 建流 → 全量枚举 → 建图）SHALL 在 IPC 主线程之外执行：`vault_open`（目录选择器路径）与 `vault_open_path`（按已知路径打开）两条 path 的线程语义 SHALL 一致，MUST NOT 一条在主线程内联执行、另一条不在。依据是用户可观察的：主线程内联执行时，打开段期间 webview 无法重绘，条目数大的 vault 上整窗持续不可交互（用户看到的是系统 beachball），进度指示只能静止显示（见「装载的即时反馈」）；实测与机制见 change `vault-open-ignore-set` 的 proposal 与 design §5。本条款只约束「打开段在哪儿跑」，MUST NOT 被读成对耗时的承诺。

后台的无人值守定时运行**不构成打开**：它 MUST NOT 写 `VaultState`、MUST NOT 替换或影响当前 vault、MUST NOT 启动 watch、MUST NOT 触发全量枚举与建图、MUST NOT 写 `last_vault`。「同一时刻 SHALL 只有一个打开的 vault」在有后台运行时仍然成立——后台运行不占用这个唯一的槽位。

#### Scenario: 目录选择器取消

- **WHEN** 用户在目录选择器中取消
- **THEN** 当前 vault 状态不变，无错误提示

#### Scenario: 重复打开替换当前 vault

- **WHEN** vault A 已打开，用户通过 `vault_open` 打开 vault B
- **THEN** vault A 的 watch 停止，vault B 完成全量枚举并成为当前 vault

#### Scenario: 打开段不整段冻结界面

- **WHEN** 打开一个打开段耗时显著长于一次界面往返的 vault（条目数或文件体积很大）
- **THEN** 打开段的进行期间界面可响应（进度指示与界面节点可读），MUST NOT 整段冻结到打开结束才恢复

#### Scenario: 后台运行不改变当前 vault

- **WHEN** 用户打开着 vault A，一次目标 vault 为 B 的无人值守定时运行在后台发起并完成
- **THEN** 当前 vault 仍是 A：根路径、打开世代号、watch、文件树、标签与未保存内容均不变；`last_vault` 不被改写；
  B 未被打开（无 watch、无全量枚举、无建图）

### Requirement: last_vault 记忆与启动恢复

vault 实际打开成功后系统 SHALL 将 vault 绝对路径写入配置的 `last_vault` 字段（config.rs 既有字段，add-vault-workspace 起消费）；remap 候选短路返回（vault 未实际打开）时 MUST NOT 写入 `last_vault`。配置写入 SHALL 遵守 ADR 0002 §5 的配置即数据纪律（逐字段校验、非法值人话 warning）。启动时若 `last_vault` 存在且仍是合法目录，系统 SHALL 自动恢复打开该 vault；若路径不存在或不是目录，系统 SHALL 进入未打开状态并给出人话提示，MUST NOT 崩溃或静默卡死。启动恢复 SHALL 在主线程之外执行（时序与完成通知口径见「启动恢复的时序与可见性」），其成功结果与失败提示 MUST NOT 覆盖用户在恢复期间已成功打开的 vault。除异步化与结果让位两条外，本 requirement 的其余口径（写入条件、失效提示内容、无 vault 时的未打开状态）不变。

#### Scenario: 启动自动恢复

- **WHEN** 上次会话以 vault 打开状态退出，且该目录仍存在
- **THEN** 本次启动自动打开该 vault，文件树直接可用

#### Scenario: last_vault 失效

- **WHEN** `last_vault` 指向的目录已被删除或移动
- **THEN** 进入未打开空态，提示该路径不可用，用户可重新选择目录

#### Scenario: remap 候选短路不写 last_vault

- **WHEN** 打开路径触发 remap 候选短路返回（vault 未实际打开）
- **THEN** 配置的 `last_vault` 保持原值，不记忆该次未完成的打开

#### Scenario: 恢复结果不覆盖用户已打开的 vault

- **WHEN** 启动恢复仍在进行时，用户已成功打开了另一个 vault
- **THEN** 本次恢复产生的 vault 与失败提示被整体丢弃，当前 vault 保持用户刚打开的那一个

### Requirement: vault 注册表与显式重映射

系统 SHALL 为每个打开过的 vault 维护稳定 id，`~/.config/lumir/vault-registry/` 注册表承载 id 到当前 vault 路径的映射。打开 vault 时若目标路径已注册，系统 SHALL 直接打开，MUST NOT 因注册表中存在路径已失效的其他 vault 而拦停或提示 remap。仅当目标路径未注册且注册表中存在未归档的失效注册项时，系统 SHALL 将其作为疑似移动候选向用户提示；重映射 MUST 经显式 `vault_remap` 完成，MUST NOT 静默断联或静默改绑。候选清单 SHALL 按稳定 id 排序（原 thread 最近活跃度排序随 Thread 特性删除而移除）。注册表项的写入 SHALL 采用临时文件 + rename 原子替换。

注册表目录的旧名是 `workspaces/`（更名前）；旧安装的既有注册表 SHALL 由启动路径做**一次性迁移**——同目录同文件系统上的原子 `fs::rename`，搬的是整个目录（注册项与落盘窗口里残留的 `.json.tmp` 一并搬走），因此 MUST NOT 丢注册项。四态：旧目录不存在（稳态 / 全新安装）SHALL 无动作、MUST NOT 记诊断事件；旧目录存在且新目录不存在时 SHALL 迁移并记一条诊断事件；新目录已存在时 SHALL 不动作；rename 失败时 SHALL 保留旧目录、本次启动按「注册表为空」运行（best-effort：MUST NOT 拦停启动，注册项不丢，下次启动重试）。迁移 MUST NOT 在运行期第二次触发，也 MUST NOT 为「已迁移」状态新增配置字段。

失效注册项（幽灵项）SHALL 由枚举/打开链路惰性治理，注册项 MUST NOT 被硬删除。系统 SHALL 在首次观测到某注册项路径失效时记录该时刻；路径失效持续超过宽限期（初始值 24 小时，可随实测调整）后 SHALL 打上归档标记。宽限期内的失效项 SHALL 仍作为 remap 候选（首次观测必出候选，宽限期只决定候选继续出现的时长，保留「移动 vault 后重新打开」的恢复入口）；已归档项 MUST NOT 出现在 remap 候选清单中。已归档项的路径重新出现（外置卷重新挂载、目录被还原）时，系统 SHALL 在同一注册项上清除治理标记并保留其稳定 id，MUST NOT 新建注册项；显式重映射或重新注册同一 id SHALL 同样复位治理标记。治理 SHALL 幂等：状态收敛后重复执行不产生写操作。

注册表的写者 SHALL 仍只有既有两条（打开链路与启动恢复线程）：后台的无人值守定时运行 MUST NOT 写注册表——不注册新项、不 `sweep`、不改 `last_opened_at`、不写治理标记。目标 vault 在注册表里没有稳定 id 时，该次运行 SHALL 按不可派发处理（判据与终态见 `cron` 的「跨 vault 无人值守后台运行」），MUST NOT 以「后台替它注册」的方式取得身份——注册会改用户的 vault 列表，是用户没有要求的副作用。

#### Scenario: 已注册路径直接打开

- **WHEN** 注册表中存在路径已失效的 vault，而本次打开的目标路径已在注册表中
- **THEN** 系统直接打开目标 vault，不提示 remap 候选

#### Scenario: 疑似移动提示

- **WHEN** 打开 vault 的目标路径未注册，且注册表中存在失效未归档的其他 vault
- **THEN** 系统提示发现可能已移动的 vault，请用户确认重映射

#### Scenario: 显式重映射

- **WHEN** 用户确认某失效注册项对应当前打开的 vault
- **THEN** `vault_remap` 将该稳定 id 绑定到新路径并更新 `last_vault`，注册表不再静默断联

#### Scenario: 宽限期内的失效项仍是移动候选

- **WHEN** 某注册项路径刚被观测到失效，且失效时长未超过宽限期
- **THEN** 该注册项仍作为 remap 候选出现，并记录本次失效时刻

#### Scenario: 幽灵项超宽限期后归档

- **WHEN** 某注册项路径失效持续超过宽限期，用户再次打开未注册目录
- **THEN** 该注册项被标记归档（注册项文件保留），不再作为 remap 候选出现，remap 门不因它拦停打开

#### Scenario: 归档项路径恢复后身份复位

- **WHEN** 已归档注册项的路径重新出现（如外置卷重新挂载）
- **THEN** 系统在同一注册项上清除治理标记，稳定 id 保留，不新建注册项

#### Scenario: 治理幂等收敛

- **WHEN** 注册表状态已收敛（无跃迁）时重复执行治理
- **THEN** 注册项内容不再变化，不产生重复写

#### Scenario: 旧注册表目录在启动时迁移

- **WHEN** 旧安装升级到更名后的版本首次启动：`<config_dir>/lumir/workspaces/` 存在而 `<config_dir>/lumir/vault-registry/` 不存在
- **THEN** 旧目录被原子改名为新名，注册项逐项保留（vault 列表与 remap 候选照常读到它们），并记一条诊断事件；此后每次启动为稳态（旧目录不存在 ⇒ 无动作、不记事件）

#### Scenario: 后台运行不写注册表

- **WHEN** 一条任务的目标 vault 从未在 Lumir 里打开过，任务到点触发一次无人值守运行
- **THEN** 注册表目录逐字节不变（无新注册项、无 `last_opened_at` 变化）；该次运行不发起；vault 列表里不出现该 vault；
  该 vault 此后经用户打开一次后获得稳定 id

### Requirement: 启动恢复的时序与可见性

启动恢复（读取配置、校验 `last_vault` 路径、全量枚举与链接索引建立）SHALL 在 Tauri setup 的主线程之外执行；setup MUST NOT 同步等待其完成。`VaultStatus` SHALL 以 `restore_pending` 字段承载恢复进行态（`true` = 仍在进行；`false` = 终态：已打开 vault，或未打开且 `notice` 为可选人话提示）。前端在 `restore_pending` 为 `true` 时 SHALL 呈现启动态（见 `app-startup` 的「启动态的上屏与撤下」），其中的阶段行取恢复中提示文案（文案见 `src/copy-data.ts`），MUST NOT 将其呈现为「尚无 vault」的终态；恢复完成后 SHALL 无需用户操作自动进入该 vault。恢复流程的每一条结束路径（成功 / 无 `last_vault` / `last_vault` 失效 / 配置加载失败 / 打开 vault 失败）SHALL 使 `restore_pending` 转 `false`，并发出 `vault:restore_finished` 事件（无载荷，仅作唤醒信号）。前端 SHALL 以 `vault_current` 的返回值为权威状态、以该事件为唤醒信号：启动时 SHALL 先订阅该事件、再拉取一次状态，MUST NOT 依赖事件必然送达（webview 挂载晚于恢复完成时事件会丢失）。恢复进行期间「打开 vault」入口 SHALL 保持可用（树已呈现时是文件树 pane 的入口；启动态期间由启动态内的同名入口承担），用户此间的成功打开 SHALL 优先于本次恢复。`LUMIR_READY` 的发射位置与语义 SHALL 保持不变（事件循环可接管的标记）；恢复耗时 MUST NOT 计入该端点，也 MUST NOT 以「把该标记移到恢复之后」的方式让门禁覆盖恢复耗时。

#### Scenario: 大 vault 恢复不推迟首帧

- **WHEN** `last_vault` 指向一个全量枚举与索引建立需要数百毫秒的 vault
- **THEN** 窗口在恢复完成前即可绘制并可拖动，界面先呈启动态（其中包含可用的「打开 vault」入口），恢复完成后无需用户操作自动进入该 vault，启动态随树装载完成撤下

#### Scenario: 恢复期间用户另选 vault

- **WHEN** 恢复仍在进行时用户经「打开 vault」入口成功打开了另一个 vault
- **THEN** 本次恢复的结果被整体丢弃（含失败提示），界面保持用户刚打开的 vault；打开入口在恢复期间全程可用，MUST NOT 因恢复进行态被禁用

#### Scenario: 恢复完成早于前端订阅

- **WHEN** 恢复在 webview 挂载前已完成
- **THEN** 前端启动时的 `vault_current` 拉取直接得到已打开的 vault 且 `restore_pending` 为 `false`，事件丢失不影响终态

#### Scenario: 每一条结束路径都进入可见终态

- **WHEN** 配置加载失败 / `last_vault` 路径已失效 / 打开 vault 失败
- **THEN** `restore_pending` 转 `false` 并发出 `vault:restore_finished`，界面进入未打开空态并显示与既有实现一致的人话提示，用户可重新选择目录

#### Scenario: 无 last_vault 的启动

- **WHEN** 配置中没有 `last_vault`
- **THEN** 恢复流程立即结束（`restore_pending` 转 `false`，不产生失败提示），界面呈未打开空态与打开入口

#### Scenario: ready 端点是「事件循环可接管」

- **WHEN** 冷启动测量读取 `LUMIR_READY` 行
- **THEN** 出现在恢复任务启动之前，读数不含 `last_vault` 恢复耗时（本 change MUST NOT 改变该行位置）

### Requirement: vault 列表与可见性

系统 SHALL 提供 `vault_list` command，返回注册表中全部 vault 的摘要（稳定 id、绝对路径、显示名、路径可用性、上次打开时间、可恢复的标签数），供前端在打开切换器时读取。前端 MUST NOT 维护常驻镜像——注册表是唯一真源，每次打开列表 SHALL 重新读取。显示名 SHALL 为路径的目录名（basename），MUST NOT 引入独立显示名或命名步骤；「space」一词 MUST NOT 出现在界面文案与契约里（决策 4）。路径不可用的注册项（含已归档项）SHALL 保留在列表中并标注不可用，MUST NOT 被静默移除；已归档标记只抑制自动出现的 remap 候选浮条，MUST NOT 抑制用户在列表中的可见性（那是用户主动打开的面）。列表排序 SHALL 按最近打开倒序，路径不可用项 SHALL 排在可用项之后。vault 打开成功（新增、切换、重新定位、启动恢复）时系统 SHALL 在该注册项上记 `last_opened_at`，写入与 `last_vault` 同一次成功路径。列表命令 MUST NOT 在 Tauri 主线程上对 vault 路径做阻塞探测（慢挂载卷上可能长时间不返回）；该探测如需要，SHALL 在主线程之外完成。

#### Scenario: 列表含全部 vault 与当前项

- **WHEN** 注册表中有三个 vault，当前打开的是其中一个，用户打开切换器
- **THEN** 三行都在，当前项有明确标记（唯一），每行给出显示名、可恢复的标签数与上次打开时间、路径

#### Scenario: 显示名为目录名

- **WHEN** 某 vault 的路径是 `~/Documents/notes-2026`
- **THEN** 该行显示名为 `notes-2026`；两个同名目录的 vault 靠路径行区分，不引入命名步骤

#### Scenario: 失效项保留并标注

- **WHEN** 某注册项的路径已不可用（目录被移动 / 所在卷未挂载）
- **THEN** 该行仍在列表中并标注路径不可用，不被移除、不被静默隐藏

#### Scenario: 排序按最近打开倒序

- **WHEN** 用户先后打开过 A、B、C 三个 vault
- **THEN** 列表按最近打开倒序排列，当前项在首位；路径不可用的项排在可用项之后

#### Scenario: 慢卷上的探测不阻塞主线程

- **WHEN** 注册项中包含一个路径位于未挂载卷的 vault，用户打开切换器
- **THEN** 列表仍然返回并标注其不可用，界面在等待期间保持可交互（探测不在主线程上）

### Requirement: vault 切换器入口与列表浮层

已装载 vault 时，左栏文件树头部 SHALL 提供常驻的 vault 切换器入口；只有一个 vault 时入口 SHALL 同样出现（隐藏它会让「再加一个 vault」在界面上无处可去）。入口形态 SHALL 为方案 A——vault 名称本身即入口、带 caret 提示，现状的「切换」文字按钮退场（备选 B 的形态与翻转落点见 design §7）。未装载 vault 时（含启动恢复进行中）MUST NOT 出现列表入口。非首启的空态沿用既有 D5 / D6 文案与入口；真正首次启动由启动态的首启模式承接（见 `app-startup` 的「启动态的上屏与撤下」与 `first-run-onboarding` 的「首启判定与作用域」），MUST NOT 呈现 D5 / D6 树空态。恢复中态的「打开 vault」入口保持可用（口径见 `startup-restore-off-main-thread` 的「启动恢复的时序与可见性」）。浮层 SHALL 与大纲浮层同一手法：绝对定位、不占任何常驻行高、切换完成即消失；SHALL 以列表语义暴露当前项；宽度允许溢出左栏（与大纲浮层同口径）。系统 SHALL 提供「打开 vault 切换器」命令，其默认键位 SHALL 为 `Cmd-o`；浮层内 ↑↓ 选择、Enter 切换、Esc 关闭（与大纲浮层 D86 同口径）。浮层的打开与关闭 MUST NOT 改变右栏正文的阅读位置（编辑器滚动位置）：滚动位置属于读者而不属于焦点，收起浮层并把焦点交还编辑器时 MUST NOT 让视口移动——尤其是光标停在别处时（用户顺着读、光标留在原处是常态）。

#### Scenario: 单 vault 时入口仍在

- **WHEN** 注册表中只有一个 vault 且它是当前 vault
- **THEN** 切换器入口仍出现，列表里有一项 + 一条「新增 vault…」

#### Scenario: 未装载时无列表入口

- **WHEN** 尚未装载任何 vault（非首启的空态 / 启动恢复进行中）
- **THEN** 文件树区呈空态：说明文案 + 「打开 vault」入口，MUST NOT 出现 vault 列表入口

#### Scenario: 首启由启动态首启模式承接

- **WHEN** 真正首次启动（启动快照 `last_vault === null`）且当前没有打开的 vault
- **THEN** 启动态首启模式在场，唯一「添加 vault」主操作可用；MUST NOT 呈现文件树 D5 / D6 空态，MUST NOT 出现 vault 列表入口

#### Scenario: 浮层不占常驻空间

- **WHEN** 用户打开切换器浮层，随后切换或按 Esc 关闭
- **THEN** 关闭后左栏布局与浮层打开前逐像素一致（浮层不改变任何常驻元素的位置）

#### Scenario: 键位打开并键盘操作

- **WHEN** 焦点在编辑器或文件树里，按 `Cmd-o`
- **THEN** 切换器浮层打开；↑↓ 移动选中项、Enter 切换、Esc 关闭，不产生其它副作用

#### Scenario: 打开与关闭浮层不改阅读位置

- **WHEN** 用户顺着长文档读（用 ⌃V / 触控板滚视口，光标仍停在原处），打开切换器浮层后再按 Esc 收起
- **THEN** 浮层收起、焦点回到编辑器，正文仍停在原来的阅读位置，MUST NOT 跳回光标所在的篇首

### Requirement: 新增 vault

列表入口里 SHALL 提供「新增 vault…」（形态随裁决点 1：A 在列表底部、B 在左栏头部），点击 SHALL 走既有系统目录选择器链路（`vault_open`）：用户取消 MUST NOT 产生错误状态，MUST NOT 改变当前 vault 与上下文。选中未注册目录时系统 SHALL 将其登记为新的 vault 并**自动切换过去**（新 vault 无标签历史，切换只写当前 vault 的标签列表，不丢内容）；选中已注册目录时 SHALL 等价于切到该 vault。该次打开命中 remap 候选门时 SHALL 沿用既有的两个出口浮条（作为新 vault 打开 / 确认映射到候选），MUST NOT 因列表而绕过该门。登记新 vault MUST NOT 要求用户命名——显示名取目录名。

#### Scenario: 新增后自动切过去

- **WHEN** 当前 vault 是 A，用户经列表底部「新增 vault…」选中一个未注册目录 B
- **THEN** B 被登记进列表并成为当前 vault，整窗上下文切到 B；B 没有标签历史，呈空 vault 首入态

#### Scenario: 新增时取消

- **WHEN** 用户在系统目录选择器里取消
- **THEN** 当前 vault 与窗口上下文完全不变，无错误提示

#### Scenario: 新增路径命中 remap 门

- **WHEN** 选中的未注册目录在注册表里存在失效项（疑似移动）
- **THEN** 沿用既有的两个出口浮条（作为新 vault 打开 / 确认映射到候选），不因列表入口而绕过

### Requirement: vault 切换与整窗上下文替换

任何时刻 SHALL 只有一个激活的 vault（单激活，决策 2），列表里当前项唯一，切换成功才换位。切换 SHALL 复用既有 vault 打开链路（`vault_open_path` / `vault_open`），MUST NOT 新增第二条装载通道。切换成功后 SHALL 一次性更换整窗上下文（masthead 的 vault 名与文件、标签栏、文件树、正文），MUST NOT 残留旧 vault 的任何上下文（沿用既有的一次复位口径）。切换前 SHALL 按 `multi-tabs` 既有判据（任一有路径的标签有未保存修改）拦下，MUST NOT 在未给出口的情况下静默丢弃修改；拦下时 SHALL 在拦下处给出三条出口——保存并切换 / 放弃修改并切换 / 取消（与关标签确认 D93 同形），提示 SHALL 点名**当前** vault（未保存修改属于它，不属于目标 vault）；「保存并切换」在保存未闭环（冲突 / 写失败 / 无落盘基准）时 MUST NOT 继续切换，沿用既有保存失败提示与出口。切换进行中 SHALL 忽略新的切换请求（一次只处理一个）。目标 vault 打开失败时 SHALL 保留当前 vault 与上下文（沿用既有「已有 vault 时打开失败只给浮条、不抹树」口径）。切换 SHALL 以「完成即一次性换上下文」呈现，MUST NOT 引入遮罩、百分比进度、行内进度或任何遮挡式过渡元素（把用户主动打开与切换移出主线程仍是本 capability 的非目标）；但等待期间 MUST NOT 是「界面毫无变化」——用户发起的装载 SHALL 按「装载的即时反馈」给出无文案的不确定进度指示（该要求替代了本项此前「MUST NOT 引入任何过渡元素」的禁令：那条禁令的理由是「同步打开路径下界面在此期间不重绘」，而 `vault_open_path` 是异步 command、会话恢复是逐标签异步的，等待期间事件循环是空的、界面会重绘，指示既可见也有必要）。

#### Scenario: 切换成功整窗换上下文

- **WHEN** 当前 vault 是 A 且打开了文件，用户点列表里的 B
- **THEN** masthead 的 vault 名与文件、标签栏、文件树、正文一次性全部换成 B 的上下文，列表里的当前项移到 B

#### Scenario: dirty 拦下并给出三条出口

- **WHEN** 当前 vault 里任一标签有未保存修改，用户点列表里的 B
- **THEN** 不切换：给出点名**当前** vault（A）与脏标签数量的提示，带三个动作（保存并切换 / 放弃修改并切换 / 取消）；再次点击 B 仍被拦下，MUST NOT 绕过守卫

#### Scenario: 放弃修改并切换

- **WHEN** 守卫提示里选「放弃修改并切换」
- **THEN** 切换照常完成，B 成为当前 vault

#### Scenario: 保存未闭环则不切换

- **WHEN** 守卫提示里选「保存并切换」，而某脏标签保存失败（冲突 / 写失败 / 无落盘基准）
- **THEN** MUST NOT 切换，给出既有的保存失败提示与出口

#### Scenario: 目标打开失败保留当前 vault

- **WHEN** 切换目标打开失败（目录不可读等）
- **THEN** 当前 vault 与整窗上下文不变，只给一条失败提示，MUST NOT 把文件树抹成空态

#### Scenario: 切换进行中忽略新请求

- **WHEN** 一次切换尚未完成时用户又点了另一个 vault
- **THEN** 第二次请求被忽略，不会出现两个 in-flight 切换互相覆盖

### Requirement: 按 vault 持久化标签列表

系统 SHALL 为每个 vault 持久化「上次打开的标签列表」：有序的 vault 相对路径 + 激活项，按注册项稳定 id 键控，MUST NOT 存绝对路径（vault 重定位后相对路径仍然有效；相对路径是既有标签模型的口径）。同一份文件还记录每个 pane 的 pin 状态与 pin 顺序（形状与规则见「按 vault 持久化 pane 布局」；MUST NOT 另建状态文件）。**本文件**的持久化内容 MUST NOT 包含未保存内容、撤销史与光标位置（决策 3「只恢复标签列表」）；滚动位置不落在本文件里——它由「按 vault 持久化阅读位置」另存一份（不共用文件的理由：标签文件的写入触发点是标签集合变化，把随滚动改写的位置混进去会让每一次滚动牵动「打开哪些标签」这个关键状态）。**每一个有路径的 vault 内标签 SHALL 被持久化**：本版标签只有一种形态，「预览（临时）标签不入盘」这一分类随 change `preview-tab-removal` 退场（M254，Alex 2026-09-27 的斜体反馈）——MUST NOT 存在「有的 vault 内标签不入盘」这种例外；**唯一例外是 `quick-open` 打开的 vault 外只读标签**（它没有 vault 相对路径、不参与保存与恢复，见 `quick-open` 与 `multi-tabs` 的「打开语义」）：这类标签 MUST NOT 入盘，也 MUST NOT 出现在列表行的标签数里；它们不能 pin（见 `multi-tabs` 的「pin 标签的固定位置与生命周期」）。除这一条例外，列表行摘要里的标签数 SHALL 等于将被恢复的标签数。系统 SHALL 在标签集合 / 标签顺序 / pin 状态 / pin 顺序 / 激活项变化后落盘（可防抖），并在切换 vault 前与退出前 flush 待写内容（MUST NOT 只依赖防抖定时器）。落盘 SHALL 用临时文件 + rename 原子替换。写失败 SHALL 降级为 warning（与 `last_vault` 写失败同口径），MUST NOT 拦停用户动作，也 MUST NOT 影响 vault 打开的成功语义。会话数据 MUST NOT 与注册项存在同一个文件里（注册项解析失败会被既有读取路径当作无效项跳过，把易变的界面状态混进身份文件会扩大身份丢失面，见 design §2）。会话文件缺失或损坏 SHALL 等价于「没有标签历史」，MUST NOT 影响 vault 在列表中的存在、打开与治理。

#### Scenario: 只存路径与激活项

- **WHEN** 用户在某个 vault 里打开若干文件、滚动、编辑后未保存即切走
- **THEN** 落盘的只有有序的相对路径、激活项与 pin 状态 / pin 顺序；未保存内容、撤销史与光标都不在盘上；滚动位置不在本文件里（见「按 vault 持久化阅读位置」）

#### Scenario: 预览标签不入盘

- **WHEN** 某 vault 里打开了三个文件（其中有从未编辑过的、也有刚打开就被编辑过的）
- **THEN** 三个标签**都**在落盘列表里，列表行摘要显示 3（M254 起标签只有一种形态——「不入盘」这一分类已随 change `preview-tab-removal` 退场；本 scenario 的名字保留自 M163，改名通道是整条 Requirement 移除 + 新增承接条，理由见该 change 的 design §三，断言因此收敛成上面这条「一个都不少」）

#### Scenario: 切换前 flush

- **WHEN** 标签刚发生变化（防抖窗口未到）时用户就切换 vault
- **THEN** 当前 vault 的标签列表在切换前落盘，切回来时恢复的是变化后的列表

#### Scenario: 写失败只降级

- **WHEN** 会话落盘失败（磁盘只读 / 空间不足等）
- **THEN** 记一条 warning，切换与打开照常完成，用户不被拦下

#### Scenario: 会话损坏等价于无历史

- **WHEN** 某 vault 的会话文件损坏或不存在
- **THEN** 该 vault 在列表里照常显示（标签数按 0 / 无历史呈现），打开它时不恢复任何标签，其余功能不受影响

#### Scenario: 外部只读标签不入盘、不计入标签数

- **WHEN** 某个 vault 里开着两个 vault 内标签与一个 vault 外只读标签，用户切换到另一个 vault
- **THEN** 落盘的标签列表只含那两个 vault 内标签（顺序不变），列表行摘要显示 2；切回来时不恢复外部
  只读标签，也 MUST NOT 因它给出「文件已删除」一类的跳过提示；外部只读标签不能 pin（见 `multi-tabs`），因此也不会产生 pin 状态或 `pinned` 条目

#### Scenario: pin 状态随标签列表持久化

- **WHEN** 某 vault 里把一个标签 pin 后立即切换 vault（防抖窗口未到）
- **THEN** 切换前该 vault 的会话文件已落盘该标签的 pin 状态与 pin 顺序；切回后该标签仍 pin 在
  显示顺序最左；未保存内容、撤销史与光标仍不入盘

### Requirement: 装载后恢复标签列表

每一次 vault 装载成功后（切换、新增后、启动恢复完成）系统 SHALL 按该 vault 的标签列表恢复标签：**标签的建立与文档内容的装载 SHALL 分成两步**，装载的等待时间 MUST NOT 随标签数线性增长。

**第一步（标签的建立，当帧）**：系统 SHALL 在装载完成的那一帧内，按存储口径为列表里每个条目建立起标签——标签的存在、路径、pin 状态与 pin 顺序、显示顺序（pinned 组按 pin 顺序在前、未 pin 组按打开顺序在后）与随后的激活项 SHALL 与存储一致（pin 的显示顺序见 `multi-tabs` 的「pin 标签的固定位置与生命周期」），MUST NOT 复用同一个标签就地替换（那会让列表只剩最后一个）。标签栏（含路径标题）与会话快照在此刻即为完整列表所应有的样子。

**第二步（文档内容的装载）**：

- 存储的激活项的文档内容 SHALL 在装载完成时装载；
- 其余标签的文档内容 SHALL 在该标签**首次成为前台**时装载（推荐案；若裁决取整批并发案，则 SHALL 在标签栏重建后并发发起装载，最终结果 MUST NOT 与逐标签串行的结果不同）；
- 内容的装载 SHALL 走既有打开链路（`openFile`），标签的建立 SHALL 走既有的会话创建路径，本 change MUST NOT 新增装载通道。

激活项不可用（不在列表里 / 文件缺失）时 SHALL 退化为第一个可打开的标签。会话里的条目若不是一个合法的 vault 相对路径（绝对路径 / 含 `..` / 越出 vault），SHALL 被丢弃且 MUST NOT 被打开——会话文件落在配置目录、是可被手工修改的面，ADR 0003 的边界不因它放宽。某个文件已不在 vault 内时 SHALL 跳过它并给**一次**计数提示（MUST NOT 逐个报错），跳过计数 SHALL 在装载完成时给出（MUST NOT 因为内容推迟装载而推迟或消失）；被跳过条目若在 `pinned` 里存在，其 pin 条目 SHALL 一并丢弃，其余 pin 标签的相对顺序不变，MUST NOT 留下悬空 pin 条目。**「在不在 vault 内」的判据 MUST NOT 只看装载时的枚举条目集**：被 vault 自己的 VCS 忽略声明挡住、因而未进枚举结果的条目（在文件树里可见、可打开，见 fs-io「全类型递归枚举」的用户规则档）同样是 vault 内文件——装载时 SHALL 对「不在条目集里」的会话条目做一次**批量** vault 内存在探测（fs-io「vault 内路径存在探测」，只探测、不改写任何文件），存在即照常恢复；探测失败时 SHALL **同批同参重试一次**，仍失败才按「都不存在」降级并计入跳过计数；探测的代价上界是会话条目的条数、**每次尝试**都是一次 IPC 往返（稳态一次，首次失败后至多两次）；全部标签都不在 vault 内时 SHALL 呈空 vault 首入态（标签栏隐藏 + 一句引导）。

**未装载标签的语义**：内容尚未装载的标签 MUST NOT 被当作 dirty（内容没有进入内存，不存在可丢的修改），MUST NOT 拦住「切换 vault」「退出」这类 dirty 前置门，SHALL 被「保存全部脏标签」跳过。它的一段时间内没有内存镜像的后果（外部改写要等到首次装载才被发现、且不构成覆盖风险）如实记为本 requirement 的已知边界。

MUST NOT 恢复光标位置与撤销史；滚动位置不在本 requirement 内——装载内容的动作走的是 `multi-tabs` 的「打开文档时恢复上次阅读位置」，因此每个标签各自回到它上次的位置（时间点随内容的装载时机后移，可观察结果不变）。恢复 SHALL NOT 阻塞首帧与界面可交互性。启动恢复路径上的标签恢复 SHALL 应用在启动恢复完成、vault 装载之后，MUST NOT 挂在恢复线程或 `open_vault` 内；用户已在恢复期间成功装载了别的 vault 时（`startup-restore-off-main-thread` 的让位规则），本次恢复的标签列表 SHALL 一并被丢弃。恢复进行中（`restore_pending` 为 `true`）MUST NOT 恢复任何标签。

#### Scenario: 切回恢复标签列表与激活项

- **WHEN** 用户在 A 里开着三个文件（激活项是第二个）后切到 B，随后切回 A
- **THEN** 装载完成的那一帧标签栏就是三个标签（顺序与存储一致，激活项是第二个），A 的会话快照仍是三条；第二个标签的正文已就位，另外两个的正文在各自被点开时出现并回到各自上次的阅读位置

#### Scenario: 固定标签语义

- **WHEN** 某 vault 的上次列表有三个标签，装载后用户 **⌘-点击** 文件树里的另一个文件
- **THEN** 三个恢复出来的标签都保留（它们各占一个标签），新文件另开一个标签——`multi-tabs` 的
  「打开语义」规定普通点击 = 当前标签就地打开，本场景要验的是「恢复出来的标签不会被一次
  ⌘-点击新开挤掉」，因此手势取新标签意图

#### Scenario: 未装载标签不拦住切换与退出

- **WHEN** 某 vault 的标签栏里有若干尚未装载内容的标签，用户直接切换到另一个 vault
- **THEN** 切换不被拦下（它们不是 dirty），「保存全部脏标签」跳过它们；该 vault 的会话快照仍是完整的标签列表（MUST NOT 被截断成只存在于内存里的那几个）

#### Scenario: 跳过缺失文件并提示一次

- **WHEN** 上次列表里的某个文件已被删除或移出 vault
- **THEN** 该文件被跳过并计入一次计数提示（在装载完成时给出），其余标签照常建立，MUST NOT 逐个报错

#### Scenario: 全部标签都不可用

- **WHEN** 上次列表里的文件全部不在 vault 内
- **THEN** 标签栏隐藏，正文给出空 vault 的引导（不伪造内容）

#### Scenario: 会话里的越界条目不被打开

- **WHEN** 某 vault 的会话文件里含一个绝对路径或带 `..` 的条目（例如被手工改过）
- **THEN** 该条目被丢弃并按不可用跳过，其余标签照常恢复，MUST NOT 打开 vault 之外的文件

#### Scenario: 装载的等待不随标签数增长

- **WHEN** 某个 vault 的会话里有 40 个标签，用户切到它
- **THEN** 界面上「标签栏齐 + 激活标签的正文可用」这件事在装载完成后即刻成立，MUST NOT 等到 40 个标签的正文都装载完才结束等待

#### Scenario: 恢复出的标签各自回到各自的位置

- **WHEN** 上次退出时开着若干标签且其中两个读到了中部，本次启动完成 vault 装载并按列表恢复标签
- **THEN** 各标签在它的内容被装载时回到它上次的位置，互不串位；没有历史的标签从篇首开始

#### Scenario: 启动恢复完成后才恢复标签

- **WHEN** 启动时 `last_vault` 指向的 vault 的恢复仍在进行
- **THEN** 界面呈恢复中态、没有任何标签被恢复；恢复完成并装载 vault 之后，该 vault 的标签列表才被恢复

#### Scenario: 用户抢先切换则丢弃本次恢复的标签

- **WHEN** 启动恢复进行中用户已成功装载了另一个 vault
- **THEN** 本次启动恢复的结果（含它的标签列表）整体被丢弃，界面保持用户在用的那个 vault

#### Scenario: 被忽略规则挡住但仍可见的文件照常恢复

- **WHEN** 上次会话里开着一个位于惰性目录（如 `.gitignore` 声明的 `.local/`）中的文件，而它不在装载时的枚举条目集里
- **THEN** 该文件照常被恢复（标签回来、内容可装载），MUST NOT 被计成「已删除」的跳过项；确实不存在的条目仍计入跳过计数

#### Scenario: 恢复 pin 状态与显示顺序

- **WHEN** 某 vault 的上次会话里某 pane 的 `tabs` 为 `["a.md","b.md","c.md"]`、`pinned` 为 `["c.md","b.md"]`、激活项为 `a.md`，装载该 vault
- **THEN** 装载完成那一帧的标签栏显示 `c.md`、`b.md`、`a.md`（前两个为 pinned，按 pin 顺序），
  激活项仍是 `a.md`（未 pin，显示在末尾）；三个标签的 pin 状态与内容装载顺序符合存储

### Requirement: vault 列表浮层的输入筛选

vault 切换器浮层 SHALL 支持输入筛选。**匹配语义 SHALL 与 `toc-outline` 的「浮层输入筛选的匹配语义」
同一套**（大小写折叠的子串匹配、顺序不重排、单一实现），**导航键与退出口径 SHALL 遵循`keymap-commands` 的「浮层的统一导航合同」（登记名 `vault-switcher`：输入框持焦点、`↑↓` 与 `⌃N`/`⌃P` 等价地在结果集里移动、`Enter` 执行该浮层的既有动作、`Esc` 与 `⌃G` 一步关闭并丢弃查询、焦点离开浮层即收起），筛选交互与 `toc-outline` 的「浮层输入筛选的交互（输入框、焦点与退出）」同一套**（无命中保持浮层并给一行提示）。本 capability MUST NOT 重述这两条规则、MUST NOT 另写一份匹配实现或第二套键位口径——本节只写
vault 侧的作用面。

匹配对象 SHALL 是 vault 的**显示名**（目录名）。MUST NOT 匹配行摘要（标签数 / 相对时间）、MUST NOT 匹配
路径尾部、MUST NOT 匹配失效行的成因文案：摘要是「多久没用过它」的读数、不是身份，参与匹配会让输入一个
数字（如 `1`）命中一堆无关行。**已知边界（如实记录）**：同名但位于不同目录的 vault 无法靠输入区分
（按路径匹配另属一件事）。

**失效行 SHALL 同样参与筛选**（按显示名）：它是「重新定位…」的唯一入口，筛选 MUST NOT 让它消失；命中
失效行后**点击**它的动作 SHALL 保持现状（走重定位，不发起切换）——该行不在键盘游标空间里，键盘路径
到不了它（见下方 scenario）。

浮层底部的「新增 vault…」入口与它上方的分隔线 SHALL NOT 参与筛选、MUST NOT 被筛掉：它不在列表里，
是浮层内唯一的新增入口；无命中时它 SHALL 仍可见可用（用户仍能新增一个 vault 来摆脱空结果）。

当前 vault 被筛掉时结果集里 SHALL 不出现当前项标记；MUST NOT 因此改变当前 vault、MUST NOT 触发任何
切换动作。结果集 SHALL 以「本次拉取到的条目数组的下标」表达，游标、当前项与动作落点 SHALL 在同一空间
解释。

「重新定位…」的占用判定 SHALL 仍以**本次拉取到的完整列表**为输入，MUST NOT 用筛选后的结果集：占用
判定要与注册表全貌比较，收窄它的输入会让被筛掉的 vault 不再参与判定，用户就能把一个已被别的 vault
占用的目录当成重定位目标（两个身份落到同一路径，D105 的拒绝与「重定位到已被占用的路径被拒绝」一起
静默失效）。

打开路径 SHALL 不变：列表每次打开重新拉取、排序由后端给出、前端不重排；筛选 SHALL 只作用于本次拉取到
的数组，MUST NOT 触发第二次拉取、MUST NOT 引入常驻镜像。

#### Scenario: 输入即筛（显示名）

- **WHEN** 浮层打开后输入 `s`
- **THEN** 列表只剩显示名含 `s` 的 vault（含首字母为 `s` 的与中段含 `s` 的），相对顺序与后端给出的
  顺序一致

#### Scenario: 摘要与时间不参与匹配

- **WHEN** 列表里有一行显示「3 个标签 · 2 分钟前」，输入 `分钟`
- **THEN** 该行不因摘要命中；只有显示名含该串的行才出现在结果集里

#### Scenario: 失效行参与筛选但不进键盘游标空间

- **WHEN** 某失效 vault 的显示名命中查询
- **THEN** 该行 SHALL 出现在结果集里（可点击、带既有失效标记），但 MUST NOT 进入键盘游标空间——键盘
  游标只在可用行之间移动，与筛选前一致

#### Scenario: 新增入口不受筛选影响

- **WHEN** 输入一个没有任何 vault 命中的串
- **THEN** 浮层保持打开，列表区给一行无匹配提示，「新增 vault…」入口仍可见可用，点击仍走既有的目录
  选择链路

#### Scenario: 当前项被筛掉不改当前 vault

- **WHEN** 当前 vault 的显示名不含查询串
- **THEN** 结果集里没有当前项标记，当前 vault 与右栏正文完全不变；清空查询后当前项标记回来

#### Scenario: 筛选不改变占用判定的输入集

- **WHEN** 用查询把某个 vault 筛出结果集，随后把一个**已被该 vault 占用**的目录当作另一个失效项的重
  定位目标
- **THEN** 该路径仍被判定为已占用并拒绝（与筛选前一致）——占用判定看的是完整列表，不是结果集

#### Scenario: 打开时仍只拉取一次

- **WHEN** 打开浮层后连续输入多个字符
- **THEN** 列表来源只被调用一次（输入只过滤本地数组，不触发第二次拉取）

### Requirement: 按 vault 持久化阅读位置

系统 SHALL 为每个 vault 持久化「每份文档的阅读位置」：键 SHALL 是 **vault 相对路径**（vault 重定位后
仍然有效；MUST NOT 存绝对路径——与标签列表同一条纪律），值 SHALL 是「文档位置锚 + 纵向相对偏移 +
横向位置 + 写入时刻」。存储 SHALL 落在配置目录的独立文件里（`<config>/lumir/reading-positions/
<vault 稳定 id>.json`），MUST NOT 在 vault 目录里产生文件、MUST NOT 写进任何文档的字节（ADR 0003 §3）。

存储 MUST NOT 与标签列表共用文件（`vault-sessions/<id>.json`）：标签文件的写入触发点是标签集合变化，
把随滚动改写的位置混进去会让每一次滚动牵动「打开哪些标签」这个关键状态；且「按 vault 持久化标签
列表」已声明其内容不含滚动位置。装载 vault 时 SHALL 读一次该文件并在内存里留一份镜像，此后每次打开
文档 SHALL 只做一次查表（MUST NOT 每次打开都读盘）。

落盘 SHALL 用临时文件 + rename 原子替换；写失败 SHALL 降级为 warning（与 `last_vault`、标签会话同
口径），MUST NOT 拦停打开、切换与退出。写入 SHALL 在滚动停止后防抖落盘，并在切换文件 / 切换标签 /
切换 vault 前与退出前 flush 待写内容——MUST NOT 只依赖防抖定时器，也 MUST NOT 只依赖退出路径（那条
路径的写入是异步的，可能赶不上界面拆除）。

文件缺失 / 损坏 / `version` 与实现不符 SHALL 等价于「没有阅读位置历史」，MUST NOT 影响文件树、打开、
标签列表与其余功能。条目的键 SHALL 在写入与读取两侧做同一份校验：绝对路径 / 含 `..` / 带根或盘符
前缀一律丢弃，MUST NOT 被用来打开 vault 之外的文件。每个 vault 的条目数 SHALL 有上限，超限时按写入
时刻最旧者淘汰。装载 vault 后 SHALL 剔除**确认不在 vault 内**的键（判据 MUST NOT 只看本次枚举结果，见下；内存镜像即时剔除，
下一次落盘后盘上也不再出现）。不在枚举结果里的键 SHALL 先过一次**批量** vault 内存在探测（fs-io「vault 内路径存在探测」；只 stat、不改写，且是一次批量调用而非逐键 IPC 往返）：被用户规则命中、因而从未进枚举的惰性条目（在文件树里可见、可打开）同样是 vault 内文件，它们的阅读位置 MUST NOT 每次装载都被剪掉；越界的键与探测确认不存在的键才剔除（探测失败时 SHALL **同批同参重试一次**，仍失败才按「都不存在」降级；**每次尝试**都是一次批量 IPC，稳态一次、首次失败后至多两次）。打不开的键 SHALL 只跳过、不删除（权限一类的原因是临时的）。文件改名 /
移动视为位置丢失（不追踪改名）。

#### Scenario: 只存位置、不写进 vault

- **WHEN** 用户在某 vault 里读了几份文档并滚动到中部，随后切换 vault
- **THEN** 位置落在配置目录的 reading-positions 文件里；vault 目录内不出现任何新文件，文档字节逐
  字节不变

#### Scenario: 条目上限与淘汰

- **WHEN** 某 vault 的位置条目数达到上限后继续读新的文档
- **THEN** 落盘内容不超过上限，被淘汰的是写入时刻最旧的那些键

#### Scenario: 越界与不在 vault 内的键被剔除

- **WHEN** 位置文件里含一个绝对路径 / 含 `..` 的键，或含一个已从 vault 移除的路径
- **THEN** 装载该 vault 后这些键被剔除；它们 MUST NOT 被用来打开任何文件，MUST NOT 出现在下一次
  落盘的内容里

#### Scenario: 读不到或版本不符等价于无历史

- **WHEN** 位置文件损坏 / `version` 与实现不符 / 不可读
- **THEN** 打开任何文档都从篇首开始，不出现任何错误提示，文件树、标签列表与其余功能照常

#### Scenario: 写失败不拦停

- **WHEN** 位置落盘失败（磁盘只读 / 空间不足等）
- **THEN** 记一条 warning，打开、切换与退出照常完成，用户不被拦下

#### Scenario: 惰性可见文件的阅读位置不被剪

- **WHEN** 用户读了 `.gitignore` 声明的 `.local/` 里的 `tutorial.md` 并滚动到中部（该文件在装载时的枚举结果里不存在），随后切换 vault 再切回
- **THEN** 它的阅读位置仍在镜像里、下一次落盘后盘上也在，打开它时回到上次的位置；MUST NOT 因为「不在枚举里」被当成已移除的键剪掉

### Requirement: 装载的即时反馈

用户发起的 vault 装载（切换 / 重新定位 / 新增）SHALL 在装载期间给出一个**无文案**的不确定进度指示：它 MUST NOT 占用任何常态布局（空闲态逐像素不变）、MUST NOT 遮挡或拦截任何交互（不放遮罩、不改焦点）、MUST NOT 引入新的用户可见文案或读屏名。

反馈窗口 SHALL 从**用户做出决定的时点**起算，并 SHALL 覆盖到目标 vault 的会话恢复结束：

- 切换 / 重新定位：点下列表行的那一刻（行点击 SHALL 同时收起浮层，指示 SHALL 在同一帧内出现，MUST NOT 依赖任何定时器或延迟）；
- 新增：系统目录选择器返回之后（选择器自身开着的时间 MUST NOT 计入——那是用户在挑目录，不是在等 Lumir）；
- 结束点 SHALL 是「装载完成 **且** 会话恢复结束」这一唯一信号，MUST NOT 在树刚重建完就把指示撤下（恢复是逐标签异步的，用户感知到的「卡住几秒」正落在这一段）。

被 dirty 前置门拦下时（尚未开始装载）MUST NOT 出现指示——那时用户手上握着三条出口，指示会与「正在切换」矛盾。**出口执行后，指示 SHALL 覆盖该出口自身要跑完的工作**：

- 「保存并切换」：SHALL 在开始保存全部脏标签**之前**就出现指示并覆盖整个写盘过程——写盘是用户选定这条出口之后在等的活，MUST NOT 留成零反馈窗口（M268：`saveThenRun` 先 `await saveAll()` 再 `proceed()`，而指示原先起于 `proceed()` 内的 `loadUserVault.begin()`，两者之间是一段无反馈）；保存未闭环（冲突 / 写失败 / 无落盘基准）而不继续切换时，指示 SHALL 撤下，MUST NOT 留在屏上；
- 「放弃修改并切换」：不写盘，指示随装载开始出现；
- 「取消」：不装载，MUST NOT 出现指示。

装载失败（目标打开失败 / 装载抛错）SHALL 立刻撤下指示，MUST NOT 留在屏上。启动恢复路径（`last_vault` 自动恢复）MUST NOT 使用本指示——那条路径已有「正在恢复上次打开的 vault……」的空态提示，两者叠着出现是重复表达。

指示 SHALL 覆盖「一次装载」的完整窗口；一次恢复途中用户再发起一次装载时，SHALL 按后一次的总时长持续显示，MUST NOT 因前一次的结束而提前消失。

**已知边界（本 requirement 的判据是「在场」，不是「全程动画」）**：装载的打开段（全量枚举与建图）自 change `vault-open-ignore-set` 起在 IPC 主线程之外执行（见「vault 打开」），该段期间 webview 可重绘、指示得以被人看到（打开段不再必然带来系统 beachball）。**剩余边界**：打开段结束后的前端装配段（payload 解析、文件树与链接索引装配）仍跑在 webview 主线程上，条目数极大的 vault 上仍可能出现一拍不可交互。本 requirement 的判据因此仍是「指示在窗口内**在场**」（元素被布局渲染、进入 AX 树），MUST NOT 被实现为「断言动画帧在推进」；「打开段内界面可响应」的真机正向判据落在该 change 的验收场景 67（本条只要求指示在场）。

#### Scenario: 点击目标行即出现指示

- **WHEN** 当前 vault 是 A，用户点列表里的 B（B 的会话历史非空，装载与恢复都需要时间）
- **THEN** 浮层立刻收起，标题栏右端出现转圈指示，且它出现在 B 的会话恢复结束**之前**——用户不必等到整窗换完才知道点击已经生效

#### Scenario: 保存并切换的写盘期间指示在场

- **WHEN** 当前 vault 是 A，A 里有若干脏标签，用户点列表里的 B 并在守卫提示里选「保存并切换」（这些文件的写盘需要时间）
- **THEN** 指示在写盘开始前就出现，并在写盘与随后的装载、会话恢复全程保持在场——用户从选定出口的那一刻起就有「在处理中」的信号

#### Scenario: 保存未闭环时指示撤下

- **WHEN** 上一步的保存过程中某个脏标签保存失败（冲突 / 写失败 / 无落盘基准）
- **THEN** 不切换，指示撤下（不留一条「正在处理」的信号），只给既有的保存失败提示与出口

#### Scenario: 取消不出现指示

- **WHEN** 当前 vault 是 A，A 里有脏标签，用户点列表里的 B 并在守卫提示里选「取消」
- **THEN** MUST NOT 出现任何指示（没有任何工作在进行），当前 vault 与整窗上下文不变

#### Scenario: 装载完成才消失

- **WHEN** 上一步的切换完成（B 的文件树就位、会话里的标签逐个恢复出来、激活项归位）
- **THEN** 转圈指示消失，界面进入 B 的稳定态

#### Scenario: dirty 拦下时不出现指示

- **WHEN** 当前 vault 里存在未保存修改，用户点列表里的 B
- **THEN** 不出现转圈指示，只给出三条出口（保存并切换 / 放弃修改并切换 / 取消）

#### Scenario: 装载失败时指示撤下

- **WHEN** 目标 vault 打开失败（目录不可读等）
- **THEN** 转圈指示撤下、当前 vault 与整窗上下文不变，只给一条失败提示

#### Scenario: 启动恢复不开指示

- **WHEN** 启动时 `last_vault` 命中、后端恢复完成、前端装载并恢复该 vault 的标签
- **THEN** 标题栏右端 MUST NOT 出现转圈指示（该路径的等待由空态里的「正在恢复上次打开的 vault……」承担）

### Requirement: 浮层在任意滚动位置下完整可见

切换器浮层的定位 SHALL 以挂点（app-shell 根）矩形为夹取范围：横向与既有的「左端与入口对齐、右端不越出挂点」一致，纵向 MUST 落在挂点矩形内。

- 入口在视口内时，浮层 SHALL 贴在入口下沿（间距与现状一致），MUST NOT 引入任何位移；
- 入口被左栏滚动带出视口时（左栏的滚动容器非 sticky，这是常态交互），浮层 SHALL 完整可见（贴在视口上沿），MUST NOT 出现「整块或上半截落在窗口之外」的状态——那会让用户看不见列表、切不到任何 vault；
- 浮层 SHALL 始终保持「列表是唯一滚动容器」：纵向可用空间小于浮层高度时 SHALL 收缩浮层的最大高度（不得让浮层越出窗口底部），列表内部滚动到底仍可到达最后一行。

#### Scenario: 左栏滚到中部后打开浮层

- **WHEN** 左栏文件树滚到中部（树头部的入口已不在视口内），用户按 `Cmd-o` 打开切换器
- **THEN** 浮层完整落在窗口内，全部行（含失效行与底部「新增 vault…」）都可见；列表可在浮层内滚动，任一行都点得到

#### Scenario: 入口可见时不位移

- **WHEN** 左栏没有滚动（入口在树头部原位），用户打开与关闭切换器
- **THEN** 浮层仍贴在入口下方、左端与入口对齐；关闭后左栏布局与打开前逐像素一致

#### Scenario: 窗口矮时列表自身可滚

- **WHEN** 窗口高度被压到浮层内容放不下
- **THEN** 浮层不越出窗口下沿，列表在浮层内滚动即可到达最后一行（含「新增 vault…」）

### Requirement: 按 vault 持久化 pane 布局

系统 SHALL 为每个 vault 持久化「上次打开的内容区 pane 布局」，**扩展** vault-sessions 会话文件（与「按 vault 持久化标签列表」同一份 per-vault 文件，MUST NOT 另建状态文件）：

- `panes`：数组，每元素为该 pane 的 `{tabs: 有序 vault 相对路径[], pinned: 有序 vault 相对路径[], active: 相对路径}`——per pane 的标签列表（`tabs` 保持打开顺序：标签各一次、不因 pin 重排；v1 至多两个元素）、pin 列表（`pinned` 是 `tabs` 的子集，按 pin 顺序：先 pin 的在前）与激活项。条目的路径校验 SHALL 复用既有 `valid_entry` 口径（绝对路径 / 含 `..` / 越出 vault 一律丢弃），MUST NOT 被用来打开 vault 之外的文件；`pinned` 里无法通过同一 `valid_entry` 校验的条目、重复条目与不在 `tabs` 的条目 SHALL 丢弃，其余照常恢复。缺少 `pinned` 字段（旧会话文件）SHALL 按空列表解释（全部标签未 pin，不改变既有 `version` 语义；读取侧缺省，不写第二份真源）。
- `harness_pane`：bool——记录 harness pane 是否在场。恢复时 `harness_pane: true` SHALL 重新装配 harness pane（面板本体为无文档状态件；**会话内容不持久化**——恢复出的是空会话，会话内存态口径不变）。无 `harness_pane` 字段的旧版会话文件 SHALL 按 `false` 解释（读取侧兼容，MUST NOT 写双份真源）。
- `pane_split_ratio`：分隔条位置（0–1），per-vault 布局数据；分隔条拖拽松手 SHALL 写入本会话文件（MUST NOT 复用全局 `ui.content_width` 的配置键——栏宽是全局偏好，分栏比例是 vault 布局，两个真源各管一层）。harness 自动分栏的默认宽度比（harness:文档 pane = **1:1**，canonical 定义见 `pane-layout` 的「harness pane」）SHALL 只在无存储值时生效。
pin 状态是该 JSON 的普通可编辑字段（ADR 0002 §5「配置即数据」）：人工编辑后下次装载按上面的校验生效，MUST NOT 在别处再存一份镜像。

持久化纪律 SHALL 与既有标签列表逐条同构：写入 SHALL 用临时文件 + rename 原子替换；`version` 与实现不符 SHALL 等价于「没有 pane 历史」（不报错、不提示，回落默认布局）；写失败 SHALL 降级为 warning（不拦停切换 / 退出 / 分栏动作）。无 `panes` 字段的旧版会话文件 SHALL 在读取侧按「单 pane = 既有顶层 tabs / active」解释（向后兼容只做在读取侧，MUST NOT 写双份真源）。
新增 `pinned` 字段不改变既有 `version` 常数：缺字段按空列表读取、写入恒写 `pinned`（当前值可为空数组）；其余版本与损坏口径照旧。

写入触发点 SHALL 是「pane 集合 / 某 pane 的标签集合 / pin 状态 / pin 顺序 / 激活项 / 分隔条位置 / harness pane 在场态变化后」（可防抖），并在切换 vault 前与退出前 flush 待写内容（MUST NOT 只依赖防抖定时器）。每一个有路径的 vault 内标签（跨全部文档 pane）SHALL 被持久化（其 pin 状态与 pin 顺序随之入盘），MUST NOT 存在「有的 vault 内标签不入盘」的例外；`quick-open` 的 vault 外只读标签是**唯一**例外（它没有 vault 相对路径）——这类标签 MUST NOT 入盘、也不能 pin（见 `multi-tabs`；因此不会产生 `pinned` 条目），口径与「按 vault 持久化标签列表」的同一例外是**同一条**（MUST NOT 在两处各写一份判据）；某 pane 的前台是外部只读标签时，该 pane 的 `active` SHALL 按「激活项不在入盘集合里即落 null」的既有口径落 `null`，恢复时退化为该 pane 的第一个可打开标签。

恢复 SHALL 在每次 vault 装载成功后执行（复用「装载后恢复标签列表」的两步口径，落到每 pane）：**第一步（pane 与标签的建立，当帧）**——按存储口径建立全部 pane 与其标签条，`harness_pane: true` 时 harness pane 一并就位；pane 的存在、顺序、标签、pin 状态 / pin 顺序、显示顺序（pinned 组按 pin 顺序在前、未 pin 组按 `tabs` 顺序在后）与激活项 SHALL 与存储一致；**第二步（内容装载）**——各文档 pane 存储的激活项文档在装载完成时装载，其余标签首次成为前台时装载；内容装载 SHALL 走既有打开链路，MUST NOT 新增装载通道。条目不可用（不在 vault 内 / 非法路径）时 SHALL 按既有口径跳过并计一次数；被丢弃条目若同时出现在 `pinned` 里，其 pin 条目 SHALL 一并丢弃，其余 pin 标签的相对 pin 顺序不变；全部文档 pane 的条目都不可用时 SHALL 回落单 pane 空 vault 首入态；激活项不可用时 SHALL 退化为该 pane 的第一个可打开标签（有 pinned 组时即按显示顺序的第一个 pin 标签，见 `multi-tabs`）；`pinned` 缺省或空数组时全部标签按打开顺序显示、无一 pin。单 pane 存储（`panes` 只有一个元素或无 `panes` 字段）且 `harness_pane` 为 `false` 时恢复后 MUST NOT 出现第二 pane。

#### Scenario: 双 pane 布局随 vault 往返恢复

- **WHEN** 在 vault A 里分双 pane（左 `a.md` 前台、右 `b.md` + `c.md` 前台 `c.md`，分隔条偏右），切到 vault B 再切回 A
- **THEN** 装载完成的那一帧双 pane 就位：左 pane 标签条 a、b…（存储口径），右 pane 标签条含 `c.md` 为前台，分隔条位置与存储一致；两个 pane 的激活项正文就位，其余标签首次前台时装载并回到各自阅读位置

#### Scenario: harness pane 在场态随 vault 往返恢复

- **WHEN** 在 vault A 里打开着 harness pane（有一轮进行中的对话），切到 vault B 再切回 A
- **THEN** 装载完成的那一帧 harness pane 就位（宽度比与存储一致）；恢复出的是空会话——切换前的对话内容不恢复（会话内存态口径）

#### Scenario: 单 pane 恢复不出第二 pane

- **WHEN** 某 vault 的上次布局是单 pane 且无 harness（或无 `panes` 字段的旧版会话文件）
- **THEN** 恢复后只有一个 pane，界面与从未分栏过的 vault 完全一致（无分隔条、标签条在标题栏内）

#### Scenario: 版本不符与写失败的既有口径不变

- **WHEN** 会话文件的 `version` 与实现不符；或 pane 布局落盘失败（磁盘只读 / 空间不足）
- **THEN** 前者等价于没有 pane 历史（回落默认布局，不报错不提示）；后者记一条 warning，打开、切换、退出与分栏动作照常完成，用户不被拦下

#### Scenario: 切换前 flush 与越界条目丢弃

- **WHEN** 刚分栏（防抖窗口未到）就切换 vault；且该 vault 的 `panes` 数组里含一个绝对路径条目
- **THEN** 切换前当前 vault 的 pane 布局（含新分栏）落盘；绝对路径条目按 `valid_entry` 口径丢弃、MUST NOT 被打开，其余条目照常恢复

#### Scenario: 收起 pane 后的布局入盘

- **WHEN** 双 pane 时执行 `pane.close`（标签并入另一 pane）后切换 vault 再切回
- **THEN** 恢复出的是收起后的单 pane 布局：并入 pane 的标签按序在该 pane 的标签条上，激活项为 `pane.close` 后的前台标签；若有 pin 标签，pin 状态与 pin 顺序按 `multi-tabs` 的合并口径随之恢复（在显示顺序最左）

#### Scenario: 无存储比例的 vault 用新默认值

- **WHEN** 某 vault 从未分栏过（会话文件里没有存储的分隔条比例），在其中执行 `harness.toggle` 自动分栏
- **THEN** 分栏按 harness:文档 = 1:1 出现（该默认值只在无存储值时生效）

#### Scenario: 已存比例的 vault 不受新默认值影响

- **WHEN** 某 vault 的会话文件里已存有分隔条比例（用户此前拖拽过），在其中执行 `harness.toggle` 自动分栏
- **THEN** 分栏按**存储的比例**出现，MUST NOT 被新默认值（1:1）覆盖

#### Scenario: 外部只读标签不改变 pane 入盘内容

- **WHEN** 双 pane 里各有一个 vault 内标签，其中一个 pane 的前台是 vault 外只读标签，用户切换 vault 再切回
- **THEN** 该 vault 的 `panes` 只含两个 vault 内标签（外部标签 MUST NOT 入盘）；外部标签所在 pane 的
  `active` 落 `null`，切回时退化为该 pane 的第一个可打开标签；外部标签本身不恢复，也不计入跳过提示

#### Scenario: pin 状态与 pin 顺序随 vault 往返恢复

- **WHEN** 在 vault A 的某 pane 里按打开顺序开着 `a.md`、`b.md`、`c.md`，依次 pin `c.md`、pin `b.md`，
  切到 vault B 再切回（或重启）
- **THEN** 切换前写入的 `vault-sessions/<vault-id>.json` 该 pane 的 `tabs` 为 `["a.md","b.md","c.md"]`、
  `pinned` 为 `["c.md","b.md"]`、`active` 照旧；切回后的标签栏显示 `c.md`、`b.md`、`a.md`
  （前两个 pinned、按 pin 顺序），三个标签的 pin 状态与内容都恢复；`pinned` 缺失的旧文件按空
  列表恢复为「都不 pin」，不报错

#### Scenario: 手工编辑 pinned 按配置即数据校验

- **WHEN** 手工把会话文件的 `pinned` 改成含一个合法 `b.md`、一个重复的 `b.md`、一个不在 `tabs`
  的 `ghost.md` 与一个绝对路径
- **THEN** 打开该 vault 时只有 `b.md` 作为 pin 生效，非法 / 重复 / 不在 `tabs` 的条目被丢弃且
  MUST NOT 打开 vault 之外的文件；其余标签照常恢复，无崩溃

### Requirement: 失效 vault 的处置与清理

列表中路径不可用的注册项 SHALL 不可切换（MUST NOT 发起打开），并 SHALL 给出「重新定位…」出口；重新定位 SHALL 复用既有 `vault_remap` 链路（把该稳定 id 绑到用户选定的新路径），成功 SHALL 打开该 vault（等价于一次切换）。用户选定的新路径若已被另一个注册项占用，系统 SHALL 拒绝并给出人话提示（MUST NOT 静默合并两个身份——稳定 id 是重映射的锚点）。路径不可用的注册项 SHALL 同样提供「从列表移除」出口（见「vault 移除」条）：它不可切换，但用户 SHALL 能把它从列表里清理掉；自动治理（失效超期归档）仍只打归档标记、不删除注册项。

#### Scenario: 失效行不可切换

- **WHEN** 列表里某行标注路径不可用，用户点击该行
- **THEN** 不发起打开、不给错误弹窗；该行只提供「重新定位…」

#### Scenario: 重新定位成功后打开

- **WHEN** 用户对失效项选「重新定位…」并在目录选择器里选定该 vault 的新位置
- **THEN** 该稳定 id 绑到新路径、失效标记复位、列表顺序按最近打开更新，并切换到该 vault

#### Scenario: 重定位到已被占用的路径被拒绝

- **WHEN** 用户选定的新路径已是列表中另一个 vault 的路径
- **THEN** 拒绝该次重定位并给出人话提示，两个注册项的身份都不变

#### Scenario: 失效项可被清理

- **WHEN** 列表里某行标注路径不可用，用户点该行的移除钮并在确认态点「移除」
- **THEN** 该行从列表消失（注册项文件被删除，见「vault 移除」条），其余注册项不变；失效行 MUST NOT 因为不可用而无法清理

### Requirement: vault 移除

列表浮层 SHALL 为除当前项之外的每个注册项提供「从列表移除」入口；当前打开的 vault 那一行 MUST NOT 出现移除入口，系统对它的移除请求 SHALL 拒绝并给出人话提示（`vault_remove_current`）——移除当前 vault 要先决定「换到哪个上下文」，本能力不承担这个决定。移除 SHALL 走行内两步确认：第一次触发把该行换成点名该 vault 显示名的确认态（移除 / 取消），确认才执行、取消 SHALL 逐字还原该行。移除 SHALL 只删注册表里该 vault 的那一项（`<config_dir>/vault-registry/<vault-id>.json`）：MUST NOT 删除 vault 目录或其中任何文件，MUST NOT 删除按该 id 键控的标签会话、阅读位置与 harness 会话留存 / 附件。移除成功后浮层 SHALL 从 `vault_list` 重新拉取列表（MUST NOT 就地维护一份被改过的本地列表），该行因此不再出现；浮层 SHALL 保持打开、焦点 SHALL 留在浮层内——移除流程**自身发起**的行重建（确认态换行、重拉列表、浮层开着时的 refresh）MUST NOT 被当成「焦点离开浮层」：浮层 MUST NOT 因此收起，焦点 MUST NOT 因此被送出浮层（重建涉及的节点若正持焦点，重建前 SHALL 先把焦点收到不会被重建的元素上，重建后焦点 SHALL 仍在浮层内），对其它 vault 的后续移除因此在同一个打开态浮层里可触达；提示上的「撤销」照常可点（点提示属于「点浮层外」，按既有规则收起浮层）。该注册项此后 SHALL 不再出现在 remap 候选里。移除 SHALL 给出一个带「撤销」动作的提示：撤销 SHALL 按移除前的原值（稳定 id、路径、上次打开时间、失效治理标记）把该注册项写回，列表视为从未移除。同一目录被重新加入（「新增 vault…」）时系统 SHALL 铸新的稳定 id，MUST NOT 复活被移除项的身份。

#### Scenario: 移除一个非当前 vault

- **WHEN** 列表里有 A（当前）与 B，用户点 B 行的移除钮并在确认态点「移除」
- **THEN** B 从列表消失、浮层保持打开；磁盘上 B 的目录与其中全部文件逐字节不变（MUST NOT 有任何删除）；A 仍是当前项

#### Scenario: 移除后浮层与焦点留在原地（可继续操作）

- **WHEN** 用户在展开的浮层里对 B 完成两步确认（B 非当前项）
- **THEN** B 从列表消失、浮层保持打开，焦点回到浮层的筛选输入框（键入筛选 / ↑↓ / Esc 等就地键照常生效）；用户能在同一个打开态浮层里继续移除另一个 vault——移除动作自身的行重建 MUST NOT 把浮层收起，也 MUST NOT 把焦点送回编辑器或 body

#### Scenario: 当前项没有移除入口

- **WHEN** 用户打开切换器，看当前 vault 那一行
- **THEN** 该行 MUST NOT 有移除钮；对该 vault 的移除请求由系统以 `vault_remove_current` 拒绝，注册项保持不变

#### Scenario: 取消确认不动作

- **WHEN** 用户点某行移除钮后在确认态点「取消」
- **THEN** 该行逐字还原为移除前的内容，注册项仍在、列表顺序不变

#### Scenario: 撤销恢复原注册项

- **WHEN** 用户移除 B 后在提示里点「撤销」
- **THEN** B 的注册项按移除前的原值写回（稳定 id、上次打开时间与失效治理标记都不变），列表重新出现 B 且排序位置与移除前一致

#### Scenario: 移除后不再参与 remap 候选

- **WHEN** 用户移除了 B，随后在目录选择器里打开一个未注册目录
- **THEN** remap 候选浮条 MUST NOT 提到 B（该注册项已不存在）

#### Scenario: 移除失败不静默

- **WHEN** 注册表项删除失败（权限 / IO 错误）
- **THEN** 该行保留在列表里，并给出点名原因的人话提示（`vault_remove_failed`）；MUST NOT 假装已移除

#### Scenario: 重新加入得到新身份

- **WHEN** 用户移除了 B，之后又经「新增 vault…」选中 B 的同一个目录
- **THEN** 系统把它登记为新的稳定 id，MUST NOT 让被移除身份的标签 / 阅读位置 / 会话历史复活

### Requirement: vault 列表行的活动状态

vault 切换器浮层的行 SHALL 呈现该行 vault 的活动状态，且**只在该行不是当前 vault 时**呈现：当前 vault
的活动由标题栏 harness toggle 钮承载，同一状态 MUST NOT 在两处同时出现。行级状态 SHALL 与标题栏钮复用
同一份按 vault 键控的活动记录（见 `harness` 的「面板收起与跨 vault 的活动在场」条），MUST NOT 由后端新增
字段、MUST NOT 由本 capability 另存一份、MUST NOT 在列表拉取之外维护常驻镜像。

行级状态 SHALL 只有三态：在途 / 有未读回复 / 有未读失败；空闲态 MUST NOT 产生任何标记。三态 SHALL 复用
标题栏钮的形状语言与同一档尺寸（在途 = 空心环、未读回复 = 实心点、未读失败 = 实心点 + 外环，6×6），
形状承载语义、颜色只作增强，eink 主题下 MUST NOT 依赖彩色或中间调区分。标记 SHALL 是行内空的
`aria-hidden` 元素：MUST NOT 新增文本、MUST NOT 使用数字计数、MUST NOT 进入行的可访问名；状态词 SHALL
只写进该行切换钮的 `title`（`<显示名> · <状态词>`），空闲行 MUST NOT 新增 `title`。状态词 SHALL 复用既有
D870–D872（处理中 / 有新的回复 / 有失败结果），MUST NOT 新增 copy key。

标记 SHALL 落在该行切换钮的矩形内（右端），MUST NOT 越出切换钮、MUST NOT 与移除钮相交、MUST NOT 压住
移除钮；MUST NOT 引入新的滚动容器，`.vault-list` 的滚动条档位不变。标记的在场 MUST NOT 改变行高、行宽、
排序、筛选匹配对象、键盘游标空间或点击落点；空闲行 MUST NOT 新增任何上屏像素。行标记 MUST NOT 引入
常态动画、`aria-live` 播报或焦点变化。

行级状态 SHALL 只在浮层打开时可见：浮层关闭时标记随行 DOM 一起消失，MUST NOT 留下常驻角标、树头部标记、
Dock 徽标或系统通知。浮层打开期间记录发生变化（如某非当前 vault 的在途轮次到达终态）时，行的标记 SHALL
就地更新（不重新拉取列表、不重排、不改变游标）；列表仍按既有纪律每次打开重新拉取，注册表是唯一真源。
行级状态 MUST NOT 跨应用重启或 webview 重载持久化。

活动记录的键 SHALL 与 `harness` 条同源（后端事件信封的 vault 根路径 / 当前 vault 根）；行数据里的路径
与记录键对不上时（含极老注册项的旧拼写）SHALL 视为无记录、MUST NOT 显示标记——fail-closed，不猜测映射、
不在本 capability 规范化注册表路径或改变列表身份。

#### Scenario: 非当前行呈在途

- **WHEN** 在 vault A 发起一轮（处理中），收起面板并切到 B，随后打开切换器
- **THEN** A 的行呈「处理中」标记（空心环），B 的行不显示任何标记；标记完全落在 A 行切换钮矩形内，
  MUST NOT 与移除钮相交

#### Scenario: 非当前行呈未读回复

- **WHEN** vault A 的一轮在 A 的 transcript 不在屏幕上时正常结束，用户在 B 打开切换器
- **THEN** A 的行呈「有新的回复」标记（实心点），该行切换钮的 `title` 为「A 的显示名 · 有新的回复」；
  行内文本与可访问名不因标记改变

#### Scenario: 非当前行呈未读失败且与回复可辨

- **WHEN** vault A 的一轮以错误终态结束，用户在 B 打开切换器
- **THEN** A 的行呈「有失败结果」标记（实心点 + 外环），与「有新的回复」不单靠颜色可辨；eink 主题下
  两态仍靠形状可辨

#### Scenario: 当前行不重复显示

- **WHEN** 当前 vault A 有在途或未读，用户打开切换器
- **THEN** A 的行 MUST NOT 显示任何活动标记（由标题栏钮承载）；其它非当前行的标记照常呈现

#### Scenario: 空闲行零新增像素

- **WHEN** 所有非当前 vault 都空闲，用户打开切换器
- **THEN** 各行的上屏像素与本次改动前相同：没有标记节点、没有新增 `title`、没有新增占位宽度

#### Scenario: 浮层关闭即不可见

- **WHEN** 某非当前 vault 有未读，用户关闭切换器后再观察左栏
- **THEN** MUST NOT 出现常驻角标、树头部标记、数字或其它浮层外的提示；再次打开浮层时按该 vault 的当前
  记录重建标记

#### Scenario: 浮层打开期间记录变化就地更新

- **WHEN** 切换器打开时，某非当前 vault 的在途轮次到达正常终态
- **THEN** 该行的标记在本次浮层内由「处理中」变为「有新的回复」；列表 MUST NOT 重新拉取、行序与游标
  MUST NOT 改变

#### Scenario: 显式移除后不残留

- **WHEN** 某非当前 vault 有未读，用户显式移除该 vault（后端按实际打开根丢弃记录）
- **THEN** 对应的行与标记随列表消失；重新加入同一目录铸新 id 时 MUST NOT 复活旧记录

#### Scenario: 无行记录不产生可见标记

- **WHEN** 注册表变化后某 vault 已不在列表，但其内存活动记录尚未被显式移除清掉（含旧拼写导致行查不到
  记录的情形）
- **THEN** 该记录 MUST NOT 在任何行、树头部或标题栏钮上产生可见标记；它 MAY 留到应用重启 / webview
  重载，属非持久化边界；本 capability MUST NOT 以注册表原值 `path` 做周期性清理

#### Scenario: 旧拼写路径不误报

- **WHEN** 注册表里极老注册项的 `path` 与后端事件信封的 vault 根是同一目录的两种拼写
- **THEN** 该行按无记录处理、MUST NOT 显示标记（fail-closed）；当前 vault 的标题栏钮仍按事件键正常呈现，
  MUST NOT 为对齐拼写而规范化列表身份或改写注册项

#### Scenario: 三主题与语言纪律

- **WHEN** 在 light / dark / eink 三主题下分别呈现三态，或把界面语言切到 zh / en
- **THEN** 三态在每一主题下都可辨（eink 靠形状）；状态词随语言重绘，取值来自既有 D870–D872 文案表，
  MUST NOT 新增 copy key

### Requirement: 外部文件所属 vault 的解析与切换

当用户对 vault 外只读标签执行「切换到它所属的 vault 并定位」时，系统 SHALL 用该外部文件
**后端 canonicalize 后的真实路径**（`fs_read_external` 返回的 `path`；跟随符号链接，macOS
上 `/tmp` → `/private/tmp`）在 `vault_list` 返回的已注册 vault 中做**最长根匹配**：按整段
路径边界比较（`/vaults/a` 不得匹配 `/vaults/a-2026/...`），嵌套注册时子 vault 胜过父
vault；MUST NOT 用用户输入的原样路径、MUST NOT 用「包含子串」「取第一个命中」或「取最短根」
的近似判定。注册表存的是 canonicalize 后的根，用户输入的软链写法 MUST NOT 被误判成未注册。

会话的 `session.path` SHALL 保留用户输入的原样绝对路径（标签悬停 / 原键查找 / 行号跳转按它），
canonical 路径 SHALL 用于归属解析与跨别名去重；两者 MUST NOT 合并成一份。别名写法重复打开
同一个文件时 SHALL 去重到既有标签，MUST NOT 留下第二个外部标签。会话缺 canonical 映射时
MUST fail closed：MUST NOT 退回 `session.path` 猜归属，只给无归属提示，不切换、不定位。

匹配成功且目标就是当前 vault 时 SHALL 只定位，MUST NOT 重新装载或重置标签、MUST NOT 打开文件（外部只读标签仍在，
用户没有丢失正在看的内容）。匹配到另一个
已注册 vault 时 SHALL 经既有的 `vault_open_path` / `applyVault` 切换链路切换，MUST NOT
新增第二条装载通道、MUST NOT 自行新增注册项。

文件不属于任何已注册 vault 时 SHALL 只给一条人话提示（D1117），MUST NOT 新增 vault、
MUST NOT 切走、MUST NOT 定位；当前 vault、标签集合与树 SHALL 原样保留。

切换前 SHALL 复用既有的 dirty 前置门（`vaultSwitchBlock` + 三出口），MUST NOT 写第二套
保存逻辑：有未保存修改时只给「保存并切换 / 放弃修改并切换 / 取消」；取消、或「保存并切换」
未闭环（冲突 / 写失败 / 无落盘基准）时 MUST NOT 切换、MUST NOT 定位。目标打开失败时
SHALL 保留当前 vault 与上下文；定位 MUST NOT 发生在切换成功之前。

跨 vault 切换成功后 SHALL 把绝对路径换算成目标 vault 根下的相对路径，先调用文件树的定位入口；
再 SHALL 等目标 vault 的会话恢复收尾（含其对激活项的 activate）之后，经既有用户打开入口
（`openFromNavigation`，`new` 意图）打开该文件并使其成为前台——MUST NOT 与会话恢复并发，否则恢复
收尾会把它顶回后台。已在恢复出的会话里的同一文件 SHALL 激活既有标签，MUST NOT 开第二个。打开失败
SHALL 单独提示，MUST NOT 报成切换失败。切换失败或取消时 MUST NOT 定位、MUST NOT 打开。

#### Scenario: 嵌套注册时按最长根匹配

- **WHEN** 注册表同时有 `/vaults/a` 与 `/vaults/a/sub`，外部文件路径是 `/vaults/a/sub/notes/x.md`
- **THEN** 匹配到 `/vaults/a/sub`（不是父 vault `/vaults/a`）；换算出的相对路径是 `notes/x.md`

#### Scenario: 软链别名按 canonical 真实路径匹配

- **WHEN** 用户用 `/tmp/v/note.md` 打开外部文件，注册表里的同一 vault 根是
  canonicalize 后的 `/private/tmp/v`
- **THEN** 匹配到该 vault（不是「未注册」）；切换后换算出的相对路径是 `note.md`
- **AND** 该外部标签的悬停提示仍显示用户输入的 `/tmp/v/note.md`（会话路径不因归属解析改写）

#### Scenario: canonical 映射缺失时不退回原始路径

- **WHEN** 外部会话没有后端返回的 canonical 映射，而原始 `/tmp` 输入恰好能前缀命中一条注册根
- **THEN** 不按该原始输入切到任何 vault；只给无归属提示，当前 vault、标签与树保持不变

#### Scenario: 前缀不是整段边界时不匹配

- **WHEN** 注册表只有 `/vaults/a`，外部文件路径是 `/vaults/a-2026/x.md`
- **THEN** 判为「不属于任何已注册 vault」（不得把 `/vaults/a` 当成长前缀）

#### Scenario: 已在当前 vault 时只定位

- **WHEN** 外部文件的 canonical 路径属于当前已装载的 vault
- **THEN** 不重新打开 vault、不作废标签；只在当前树里定位并高亮该文件的行

#### Scenario: 不属于任何已注册 vault

- **WHEN** 外部文件路径不落在任何注册项根下
- **THEN** 只给一条人话提示（D1117）；当前 vault、标签集合与树原样保留，不新增注册项、
  不切换、不定位

#### Scenario: dirty 时复用既有三出口

- **WHEN** 当前 vault 里有未保存修改的标签，用户对外部文件执行切换并定位
- **THEN** 出现既有的三出口拦截（保存并切换 / 放弃修改并切换 / 取消）；选「取消」后不切换、
  不定位，脏内容与外部标签都保留

#### Scenario: 保存未闭环不切换

- **WHEN** 上一步选「保存并切换」，而保存报冲突 / 写失败 / 无落盘基准
- **THEN** 不切换、不定位；保存链路自己的提示与出口保持在场，当前 vault 与标签集合不变

#### Scenario: 切换失败不定位

- **WHEN** 目标 vault 的打开失败（目录不存在 / 后端拒绝）
- **THEN** 当前 vault 与上下文保留；只出现既有切换失败提示，目标路径 MUST NOT 被定位到
  当前树里（定位只在切换成功后发生）

#### Scenario: 切换并定位后打开目标文件

- **WHEN** 用户经快速打开以绝对路径打开 vault B 里的 `x.md`（vault 外只读标签），在 vault A 中对该标签执行「切换到它所属的 vault 并定位」并成功切到 B
- **THEN** 树里 `x.md` 成为当前行，content pane 显示 `x.md` 的正文，它的标签是 B 内的普通可编辑标签并处于前台；vault 外只读标签不再存在

### Requirement: vault 列表浮层的 IME、ARIA 与 Tab 口径

vault 列表浮层的就地键 SHALL 遵循`keymap-commands` 的「浮层的统一导航合同」的组合期让路条款，并与 `toc-outline` 的「浮层选择列表的 IME、ARIA 与焦点口径」同一套：
组合期（`isComposing` 为真或 `keyCode === 229`）的 `↑↓` / `⌃N` / `⌃P` / `Enter` / `Delete` /
`Backspace` MUST NOT 移动游标、MUST NOT 发起切换或重定位、MUST NOT 关闭浮层、MUST NOT 进入删除确认；
组合期 MUST NOT 刷新结果集，组合结束 SHALL 按最终查询串刷新**恰一次**（`compositionend` 之后引擎
补发的同值 `input` MUST NOT 触发第二次刷新）。

筛选框的 `⌘A` SHALL 与 `quick-open` 的「输入面内的全选（⌘A）」条同一套（vault 筛选框同样是
**输入面**）：由**统一键位层**按输入面显式接管（change fix-text-input-select-all-nov26：`selectAllAt`
落到筛选框、选中输入串并 `preventDefault`；浮层 MUST NOT 保留本地 `input.select()` 副本），MUST NOT
依赖 webview / 原生 Select All 菜单的默认行为，MUST NOT 绕到 `editor.select-all`（那会选中正文、
丢掉输入串）；组合期的 `⌘A` MUST NOT 由统一分派消费、MUST NOT 改变输入框选区。其余文本编辑键 SHALL
继续走原生输入框路径。本条不在 vault 侧重述实现，只声明同一合同适用于本浮层的筛选框。

`aria-selected` SHALL 只表示**键盘游标**：任意时刻至多一条 option 为 `aria-selected="true"`，且它
SHALL 是 `aria-activedescendant` 指向的那一条。**当前 vault** SHALL 用 `aria-current="true"` 与既有
✓ 槽位 / 「当前」flag / `is-current` 视觉标记表示，MUST NOT 用 `aria-selected` 表示；游标移开后当前行 SHALL 是
`aria-selected="false"` + `aria-current="true"`。失效行 SHALL 有唯一、非空的 option `id` 与
`aria-disabled="true"`，**并 SHALL 同样在键盘游标空间里**：`aria-disabled` 表示「不能切换过去」，
MUST NOT 被读成「不可聚焦 / 不可指向」（与原生 `disabled` 不同），否则清理失效项这个主用例就只剩
指针一条路。可用性只决定 `Enter` 的分支（切换 / 重定位）与视觉标记（`is-missing`、成因行、
「重新定位…」），MUST NOT 决定可达性。**当前 vault 恰好失效时，该行 SHALL 同时保留
`aria-current="true"`**——「失效」是可用性维度，「当前」是身份维度，二者可以同时为真，MUST NOT 用
把失效行一律写成 `aria-current="false"` 的方式把当前身份抹掉；非当前的失效行才是
`aria-current="false"`。游标的策略起点仍是当前项（它失效时也一样），否则首条命中。

列表行切换钮与行尾删除钮 SHALL 为 `tabindex="-1"`：它们不进 Tab 序列——listbox 内的原生按钮会让
`Tab` 在浮层里形成不可预测的遍历。删除的两步确认语义保持既有，且 SHALL 有纯键盘入口：**焦点在筛选
输入框上**（判据是 `document.activeElement` 就是它，MUST NOT 只凭「查询为空」推断——keydown 挂在
浮层容器上，Tab 到「新增 vault…」后按键照样冒泡过来）、查询为空、游标落在**任何非当前行（可用或
失效）**时，`Delete` / `Backspace` 第一次按下 SHALL 进入与指针点击同一套两步确认，第二次按下 SHALL
提交移除。查询非空时这两个键 MUST NOT 被浮层消费（它们是输入框的编辑键）；焦点不在筛选输入框上时
同样 MUST NOT 被消费；当前 vault 行没有移除入口、按键 MUST NOT 被消费，也 MUST NOT 改指一个「旁边
的」行。确认态在场的键盘出口 SHALL 明确且可发现：第二次按下提交同一个动作；`Esc` 第一次只取消确认
（浮层保持打开、层不注销——第二次 `Esc` 才按既有规则关闭）；该「先取消确认」的口径 SHALL 尊重
`escapeRouter` 的层栈——本浮层不是栈顶时，`Esc` 先关栈顶层（如后打开的 hover 提示），确认态不动。
确认态 SHALL 唯一（屏幕上至多一处）：指针先后对两行点 × 时，后进入的确认替换前一份，先前的行逐字
还原、不发起任何移除。游标移动或查询变化 SHALL 取消确认
（确认属于那一行，游标挪走就是放弃，MUST NOT 让下一次按键删掉「刚才确认过的行」）；取消钮 SHALL
带 `aria-keyshortcuts="Escape"`，`tabindex="-1"` 因此不再是纯键盘的唯一出口。
指针点击、键盘 `Enter`（切换 / 重定位）与删除的其它语义保持既有。`Tab` MUST NOT 被浮层消费：焦点按
原生顺序落到浮层内的下一个可聚焦件（「新增 vault…」），离开浮层时按「焦点离开浮层即收起」收起。

浮层被外部事件重建行 DOM 时（`onVaultLoaded` 的程序化装载，含同一 vault 的重新装载）SHALL 按行
**id 保位**键盘游标：装载 MUST NOT 把用户挪开的游标抢回当前项；该行已不在列表里时回落策略起点。
重建会丢弃确认态，保位因此是「下一次 `Delete` / `Backspace` 仍指向用户刚才那一行」的唯一保证。

指针移动的游标口径 SHALL 遵循`keymap-commands` 的「浮层的统一导航合同」（登记名 `vault-switcher`）。关闭路径的焦点口径与
`toc-outline` 同一套：主动关闭（`Esc` / 再按 `⌘O` / `Enter` 撞当前项）交还编辑器并保持阅读位置，
被动关闭（点浮层外 / 焦点离开 / 行点击）不抢焦点。本条与 `docs/specs/selector-contract.md` 的选择器
交互合同同源；匹配与筛选规则仍引用 `toc-outline`，本 capability 不重述。

IME 确认拍（WebKit end-first）SHALL 走同一份共享确认窗：`compositionend` 之后确认窗内的无修饰 `Enter` MUST NOT 切换 / 重定位、MUST NOT 关闭浮层，MUST NOT `preventDefault`；确认窗外的 `Enter` SHALL 保持既有切换 / 重定位行为。

#### Scenario: 组合期不导航不切换

- **WHEN** 浮层打开、焦点在筛选输入框，输入法组合进行中（`isComposing` 为真或 `keyCode === 229`）
  依次按下 `↓` 与 `Enter`，随后结束组合并提交最终查询串
- **THEN** 组合期游标不动、浮层不关闭、没有发起 `vault_open_path` 或重定位请求；当前 vault 与右栏
  正文不变；组合结束后列表按最终查询串刷新，游标落在首条命中

#### Scenario: 输入框内 ⌘A 全选输入串

- **WHEN** 浮层打开、筛选框里已有 `notes-vault`，用户按 `⌘A` 后键入 `x`
- **THEN** 输入框内容变成 `x`（整串被替换，MUST NOT 变成 `notes-vaultx` 一类的追加形态），列表按
  `x` 筛；这次 `⌘A` 的 `defaultPrevented` 为真（输入面显式接管）；当前 vault 与右栏正文不因这次
  全选改变；组合期按下 `⌘A` 时浮层不消费该键、不建立全选

#### Scenario: 组合期不进入删除确认

- **WHEN** 浮层打开、查询为空、游标在一条非当前行上，输入法组合进行中按下 `Delete` 或 `Backspace`
- **THEN** 浮层不进入删除确认、不消费该键、不发起移除请求；组合结束后这两个键才按本条的删除语义
  处理

#### Scenario: 游标与当前 vault 的属性分离

- **WHEN** 浮层打开（游标初值在当前 vault），随后按 `↓` 把游标移到另一个行
- **THEN** 当前行保持 `aria-current="true"`、`aria-selected="false"` 与既有 ✓ / 「当前」标记；游标行
  `aria-selected="true"` 且 `aria-current="false"`；`aria-activedescendant` 指向游标行；任意时刻
  `aria-selected="true"` 的 option 至多一条

#### Scenario: 失效行的 option 标识与可达性

- **WHEN** 筛选结果只剩一条失效行，或失效行与可用行同时在场，用户用 `↑↓` 移动游标
- **THEN** 失效行有唯一、非空的 option `id` 与 `aria-disabled="true"`；游标可以停在它上面（此时
  它是 `aria-selected="true"` 且 `aria-activedescendant` 指向它的 `id`）；游标不在它上面时它是
  `aria-selected="false"`；`Enter` 落在失效行上 SHALL 发起重定位，MUST NOT 发起切换

#### Scenario: 当前 vault 失效时保留当前身份

- **WHEN** 当前 vault 的目录在应用打开期间被移走（外置盘拔出 / 目录改名），注册表把该行标为不可用，
  随后打开浮层
- **THEN** 该行仍带 `aria-current="true"` 与既有 ✓ 槽位 /「当前」flag / `is-current` 视觉标记，同时带 `aria-disabled="true"`；
  游标的策略起点仍是它（游标落在这一行上，`aria-activedescendant` 指向它），`↓` 离开后它只保留
  `aria-current="true"`

#### Scenario: 键盘删除走同一套两步确认

- **WHEN** 浮层打开、焦点在筛选输入框、查询为空，游标停在一条可移除的行上（非当前行），按下
  `Delete`（或 `Backspace`），随后再按一次同一个键
- **THEN** 第一次按下进入与点击行尾 × 相同的两步确认（确认句点名该行，浮层不收起、不发起切换、
  不请求移除）；第二次按下只发起一次移除请求，列表按后端结果重拉、该行消失；对当前 vault 行按同一个
  键不进入确认、不消费按键；查询非空时同一个键归输入框（删字），浮层不接管

#### Scenario: 失效行可纯键盘清理

- **WHEN** 浮层打开、焦点在筛选输入框、查询为空，游标停在一条失效行上（`↑↓` 可到达），第一次按下
  `Delete`、第二次按下 `Backspace`
- **THEN** 第一次进入与指针点击 × 相同的两步确认（确认句点名该失效行）；第二次只发起一次移除请求，
  列表按后端结果重拉、该行消失；整个过程浮层保持打开

#### Scenario: 焦点不在筛选输入框时按键不被接管

- **WHEN** 浮层打开、游标停在一条可移除行上，焦点经 `Tab` 落到「新增 vault…」，按下 `Delete` 或
  `Backspace`
- **THEN** 浮层不进入删除确认、不消费该键、不发起移除请求；焦点回到筛选输入框后同一个键才进入确认
  （目标仍是原来那一行）

#### Scenario: 确认态的取消

- **WHEN** 浮层进入删除确认态后（且本浮层是 `escapeRouter` 的栈顶），用户按 `Esc`（第一次）、或按
  `↑` / `↓` 移动游标、或修改查询串
- **THEN** 确认态被取消、该行逐字还原、不发起任何移除请求；`Esc` 的第一次不关闭浮层、不交还编辑器
  焦点（第二次 `Esc` 才按既有规则关闭）；游标移动后按键重新武装的是眼下这一行，MUST NOT 删掉原先
  确认的那一行

#### Scenario: 确认态的 Esc 尊重层栈

- **WHEN** 浮层处于删除确认态，且另一层（如后打开的 hover 提示）登记在 `escapeRouter` 的栈顶，用户
  按第一次 `Esc`
- **THEN** 这一拍只关闭栈顶层，浮层与确认态都保持不变；栈顶回到本浮层后，下一次 `Esc` 才取消确认

#### Scenario: 确认态唯一

- **WHEN** 浮层打开，用户先用指针点 A 行的 × 进入确认，再点 B 行的 ×
- **THEN** A 行逐字还原（切换钮与移除钮回来）、B 行进入确认；屏幕上至多一处确认，点「移除」只提交
  B 行、只发起一次移除请求，A 行 MUST NOT 被移除

#### Scenario: Tab 不使用行按钮与删除钮作为台阶

- **WHEN** 焦点在筛选输入框，连续按 `Tab`
- **THEN** 焦点不落在切换钮或行尾删除钮上（两者的 `tabindex` 为 `-1`），第一次 `Tab` 落到「新增
  vault…」，下一次 `Tab` 离开浮层并触发「焦点离开即收起」；`Tab` 的 `defaultPrevented` 为假（浮层
  不消费它）

#### Scenario: 程序化装载按 id 保位

- **WHEN** 浮层打开、游标已挪到某条非当前行，此时发生一次程序化 vault 装载（`onVaultLoaded`，浮层
  不关）
- **THEN** 身份标记（✓ /「当前」/ `is-current` / `aria-current` / 移除钮）按新身份重算，游标留在
  用户原来那一行；若当时有确认态，确认态随旧 DOM 丢弃，下一次 `Delete` / `Backspace` 重新武装的仍是
  同一行

### Requirement: 注册表并发写入与读数一致性

注册表项的落盘 SHALL 保证**任何时刻最终路径上的内容都是某个写者的完整版本**：临时文件名 SHALL 唯一化（进程 id + 进程内序号 + 随机段）并以独占创建语义写出，撞名（只可能是崩溃残留）SHALL 换名重试，MUST NOT 截断或删除不是本次写入创建的临时文件；进程内的写者（注册 / 重映射、打开记账、惰性治理、移除、撤销）SHALL 共用一把进程内写锁，把「读注册项 → 改 → 落盘」整段串行，MUST NOT 出现两个写者互相截断对方临时文件、或后写者凭旧值覆盖先写者字段（含把已移除的注册项写回）的情形。

读侧在**读到字节却解析失败**时 SHALL 短退避后重试一次再判「读不到」，MUST NOT 把瞬时中间态读成「未登记」或「已损坏」；读不到（不存在 / 不可读）是确定态，不重试。

枚举注册表目录的读路径（列表、按路径查找、惰性治理、沙箱根清单、remap 候选）SHALL 按**同一个名字判据**跳过写入临时文件（含内容完整、合法的崩溃残留），MUST NOT 把它枚举成注册项——落盘在内容写完之后、rename 之前崩溃留下的 tmp 是完整 JSON，「解析失败」兜不住它；各枚举入口 MUST NOT 各写一份判据。移除一个注册项时 SHALL 顺带清掉该 id 的残留临时文件（best-effort），且 MUST NOT 误伤其它 id 的残留。

**已知边界**：写锁是**进程内**的。跨进程（两个 Lumir 实例）时唯一临时文件名仍保证两边不共用路径、不互相截断，但读-改-写仍可能丢更新（后写者覆盖先写者），由下一次治理 / 重新注册自愈；本能力 MUST NOT 被读成跨进程互斥保证。

#### Scenario: 并发写者下读者零不可解析

- **WHEN** command 通道与启动恢复线程并发写同一注册项，同时有读者持续读最终路径
- **THEN** 读者任何一次读到的都是某个写者的完整版本，零不可解析、零「未登记」误判，写者零失败

#### Scenario: 临时文件名不复用固定名

- **WHEN** 落盘时注册表目录里已存在旧实现留下的 `<id>.json.tmp` 残留
- **THEN** 本次写入使用自己独占的新临时文件名，残留原样保留（既不被截断也不被删），正式注册项照常更新

#### Scenario: 移除与打开记账互斥

- **WHEN** 用户从列表移除某注册项的同时，启动恢复线程正在为同一注册项记 `last_opened_at`
- **THEN** 两个动作互斥：移除之后该注册项 MUST NOT 被凭旧值写回而复活

#### Scenario: 完整残留临时文件不进枚举

- **WHEN** 落盘在内容写完之后、rename 之前崩溃，注册表目录里留下一个内容完整合法的 `<id>.json.tmp-…` 残留，随后任一读路径枚举注册表目录
- **THEN** 列表 / 按路径查找 / 惰性治理 / 沙箱根清单 / remap 候选都看不到它，MUST NOT 把它枚举成同名重复或幽灵注册项；移除该 id 后残留文件被清掉

### Requirement: 切换提交与放弃的适用范围

选择、扫描和重定位准备不得提前改变当前库。系统 SHALL 在提交前复核原决定，后续编辑优先。仅成功切换后才可按源库清理本次明确放弃的工作备份。清理失败 MUST 保留目标库并提示旧库可能有残留。

#### Scenario: 放弃时两库同名

- **WHEN** A 与 B 有同名备份，放弃 A 并成功切到 B
- **THEN** B 的同名备份逐字不变；未成功时两边都保留

#### Scenario: 等待中继续编辑

- **WHEN** 切换未提交时用户产生新修改
- **THEN** 原决定失效，留在源库并要求重新确认

#### Scenario: 旧库清理失败

- **WHEN** 目标已接管但清理不成功
- **THEN** 不回切，明确提示旧备份可能残留
