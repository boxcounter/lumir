## ADDED Requirements

### Requirement: 验收构建的配置隔离

系统 SHALL 只在显式打开 `acceptance-bundle` 编译开关的构建中，于进入应用主流程之前建立配置隔离：读取固定路径的隔离 token，校验通过后在进程内把 `XDG_CONFIG_HOME` 设为隔离根、把 `HOME` 设为隔离根下的 `home`。不带该开关的构建 MUST NOT 含有读取隔离 token 或改写这两个变量的代码；该开关与非 debug 构建同时出现时 MUST 编译失败。

隔离入口 MUST fail-closed：本进程 bundle id 不等于构建期写定的验收 id、或等于产品 id、token 缺失或不可读、token 不是绝对路径、规范化后不在 `…/acceptance/env` 或 `…/acceptance/<run>/env` 布局内，任一成立 SHALL 在 stderr 写一行原因并以退出码 78 退出，MUST NOT 进入应用主流程，MUST NOT 回落真实配置目录。

验收 bundle 的 `CFBundleExecutable` SHALL 是应用真二进制本身，MUST NOT 是包装脚本。生产构建的配置目录解析与冷启动路径 MUST NOT 因本条改变。

#### Scenario: 生产构建不含隔离代码

- **WHEN** 检查不带 `acceptance-bundle` 开关构建出的 release 产物
- **THEN** 产物中检索不到隔离 token 路径字面量；配置目录仍按 `XDG_CONFIG_HOME` / `HOME` 的既有规则解析

#### Scenario: release 带开关编译失败

- **WHEN** 以 release 配置并打开 `acceptance-bundle` 开关构建
- **THEN** 构建失败，错误信息指明该开关不得用于非 debug 构建

#### Scenario: token 缺失时拒绝启动

- **WHEN** 验收构建启动时隔离 token 不存在
- **THEN** 进程以退出码 78 退出并在 stderr 说明原因；真实 `~/.config/lumir` 无任何读写

#### Scenario: token 越出验收布局时拒绝启动

- **WHEN** token 内容是相对路径、含 `..` 逃逸、或规范化后不在验收布局内
- **THEN** 进程以退出码 78 退出；环境变量未被改写

#### Scenario: bundle id 不符时拒绝启动

- **WHEN** 验收构建的二进制被放进 bundle id 为产品 id 或其他非验收 id 的 bundle 中启动
- **THEN** 进程以退出码 78 退出，不读取 token

#### Scenario: 合法 token 下配置落在隔离目录

- **WHEN** token 指向本次验收 run 的 `…/acceptance/<run>/env`，验收副本启动（含由系统因通知点击而拉起）
- **THEN** 应用读写的配置目录是 `<env>/lumir`，`HOME` 为 `<env>/home`；主程序即真二进制，系统按其身份把通知点击路由回该副本
