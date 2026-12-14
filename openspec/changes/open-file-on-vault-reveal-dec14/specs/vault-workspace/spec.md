## MODIFIED Requirements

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
