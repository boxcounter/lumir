## MODIFIED Requirements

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
