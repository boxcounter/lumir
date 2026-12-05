## ADDED Requirements

### Requirement: 外部文件所属 vault 的解析与切换

当用户对 vault 外只读标签执行「切换到它所属的 vault 并定位」时，系统 SHALL 用该标签的
**绝对路径**在 `vault_list` 返回的已注册 vault 中做**最长根匹配**：按整段路径边界比较
（`/vaults/a` 不得匹配 `/vaults/a-2026/...`），嵌套注册时子 vault 胜过父 vault；MUST NOT
用「包含子串」「取第一个命中」或「取最短根」的近似判定。

匹配成功且目标就是当前 vault 时 SHALL 只定位，MUST NOT 重新装载或重置标签。匹配到另一个
已注册 vault 时 SHALL 经既有的 `vault_open_path` / `applyVault` 切换链路切换，MUST NOT
新增第二条装载通道、MUST NOT 自行新增注册项。

文件不属于任何已注册 vault 时 SHALL 只给一条人话提示（D1117），MUST NOT 新增 vault、
MUST NOT 切走、MUST NOT 定位；当前 vault、标签集合与树 SHALL 原样保留。

切换前 SHALL 复用既有的 dirty 前置门（`vaultSwitchBlock` + 三出口），MUST NOT 写第二套
保存逻辑：有未保存修改时只给「保存并切换 / 放弃修改并切换 / 取消」；取消、或「保存并切换」
未闭环（冲突 / 写失败 / 无落盘基准）时 MUST NOT 切换、MUST NOT 定位。目标打开失败时
SHALL 保留当前 vault 与上下文；定位 MUST NOT 发生在切换成功之前。

切换成功后 SHALL 把绝对路径换算成目标 vault 根下的相对路径，再调用文件树的定位入口；
定位 MUST NOT 打开文件，也 MUST NOT 激活目标文件的标签（本动作只让它在树里可见并成为当前行）。

#### Scenario: 嵌套注册时按最长根匹配

- **WHEN** 注册表同时有 `/vaults/a` 与 `/vaults/a/sub`，外部文件路径是 `/vaults/a/sub/notes/x.md`
- **THEN** 匹配到 `/vaults/a/sub`（不是父 vault `/vaults/a`）；换算出的相对路径是 `notes/x.md`

#### Scenario: 前缀不是整段边界时不匹配

- **WHEN** 注册表只有 `/vaults/a`，外部文件路径是 `/vaults/a-2026/x.md`
- **THEN** 判为「不属于任何已注册 vault」（不得把 `/vaults/a` 当成长前缀）

#### Scenario: 已在当前 vault 时只定位

- **WHEN** 外部文件的绝对路径属于当前已装载的 vault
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
