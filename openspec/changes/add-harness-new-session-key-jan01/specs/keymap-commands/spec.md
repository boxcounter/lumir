## MODIFIED Requirements

### Requirement: 行号开关命令（view.toggle-line-numbers）

行号 gutter 的全局开关 SHALL 由统一键位表分发一条全局命令：`view.toggle-line-numbers`。它 SHALL
进 `NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——焦点在左栏 / 搜索框 / 浮层 /
harness composer 内时同样命中），MUST NOT 取 `editor.` 前缀（本仓 `editor.` 前缀 = 编辑器作用域
命令，前缀与作用域 MUST NOT 互相打脸）。命令实现 SHALL 落在装配层（`src/main.ts`），并与
modeline 右段的行号指示钮共用同一条实现路径（见 `ui-design-system` 的「行号指示钮」）。

**配置与启动真源**：`[ui] line_numbers` SHALL 取 `"on"` / `"off"`（默认 `"off"`）字符串枚举，
取值由 Rust 侧闭集合校验；非法值 SHALL 回落 `"off"` 并产生一条人话 warning（与 `ui.theme`
同款）。启动装载 SHALL 读一次并施加到全部文档 pane。**施加只在有带路径标签的文档 pane 上呈现**
（change fix-no-tab-empty-state-nov27）：没有带路径标签的 pane（单 pane 未命名 scratch、分栏空
pane）MUST NOT 显示行号，`"on"` 档与 ⌥G 临时档都不例外；该 pane 打开带路径文档后按当前开关值
同一帧恢复。判据与「跳转到指定行与行号可见面（editor.goto-line）」条共用同一个 per-pane
`hasTabs` 维度与同一个纯函数，本命令 MUST NOT 另写第二处「无标签」判断。已退场的 `[ui] markdown_line_numbers`
MUST NOT 被读取为生效值、MUST NOT 迁移、MUST NOT 双读；它携带**非 `null` 值**时 SHALL 只产生
一条「该键已退场、取值被忽略」的启动 warning；显式 `"markdown_line_numbers": null` 与键缺席
同义，MUST NOT 告警。

**运行期单一真源**：`<html data-line-numbers="on|off">` SHALL 是运行期唯一生效面，唯一写入者
SHALL 是同一个施加函数（启动施加与运行期切换共用它）。命令与指示钮 MUST 从该属性读当前值，
MUST NOT 另存第三份「当前开关」状态。切换 SHALL 即时生效到**全部文档 pane 的全部会话**（含
后台标签、后台 pane 与非活跃会话），MUST NOT 要求重启或整窗 reload；切换只改 gutter 的在场，
MUST NOT 改动文档、选区、dirty、撤销栈、模式或阅读位置。

**持久化与失败降级**：切换 SHALL 经通用合并写通道把新值回写 `config.json` 的 `[ui] line_numbers`
（`config_set_ui_value`，其余字段逐键保留）。写回失败 SHALL NOT 阻塞或回滚运行期切换——开关保持
已切换状态，并以 toast 告知「重启后将回到配置文件值」，另记一条诊断日志（与 `ui.theme` /
`ui.language` 同一条降级口径）。开关是全局持久偏好，MUST NOT 按 pane、MUST NOT 按 vault。

**默认键位**：本命令 SHALL **默认不绑键**（change add-harness-new-session-key-jan01，Alex 2027-01-01
裁决：原默认键 `⌘⇧N` 让给 `harness.new-session`，见 `harness` 的「新建会话的键盘入口」），SHALL 登记进
`KEYLESS_COMMAND_IDS`，`KEY_BINDINGS` 里 MUST NOT 有指向本命令的默认绑定。命令本身 SHALL 保留：
鼠标入口是 modeline 行号指示钮；用户 SHALL 可经 `[keys]` 把任一单段组合（含 `⌘⇧N` 本身）绑到本命令，
绑定后作用域仍机械派生为 `global`。键位面板（`⌘/`）里本命令 SHALL 成行并标注「未绑定」（默认不绑键
的成因）。

**命令元数据**：`COMMAND_META` SHALL 收录本命令的标签与别名（键位面板与查找共用同一份元数据，
`COMMAND_IDS` 与 `COMMAND_META` 的键集相等由单测守住）。命令标签与指示钮文案 SHALL 走界面文案
表（`ui-language` 的取值列），`on` / `off` 是读数、不译文。

#### Scenario: 默认 off，两个模式都没有 gutter

- **WHEN** 配置文件没有 `[ui] line_numbers`（或显式为 `"off"`）并启动，分别打开一个 md 文档与一个只读 code 文件
- **THEN** 两种模式都没有行号 gutter；`<html data-line-numbers>` 为 `"off"`；modeline 行号指示钮的可见文本为 `off`；`⌥G` 仍能打开跳转输入条（临时 gutter 归「跳转到指定行与行号可见面」条）

#### Scenario: 无标签 pane 切开关仍不出行号

- **WHEN** 单 pane 空态 scratch（或分栏空 pane）时执行本命令（经 `[keys]` 绑定的键或指示钮）从 `off` 切到 `on`，再切回 `off`；随后在该 pane 打开一份带路径文档
- **THEN** 两次切换的属性、指示钮文本与配置回写照常变化，但空 pane 始终没有行号 gutter（`on` 档不覆盖 per-pane 的「无标签」条件）；打开文档后 `on` 档的行号立即出现在该 pane，再切 `off` 时随之消失；切换全程不改文档、dirty、选区或滚动位置

#### Scenario: 命令切换即时生效

- **WHEN** `[keys]` 把某个单段组合绑到本命令，焦点在编辑器内按该键（当前为 `off`）
- **THEN** md 与 code 的 gutter 立即出现、行号 = 源文档逻辑行号；`<html data-line-numbers>` 变为 `"on"`；指示钮文本同步变为 `on`；再按一次，gutter 立即消失、属性与钮文本回到 `"off"`；两次切换都不重启、不整窗 reload，文档字节 / dirty / 选区 / 滚动位置不变

#### Scenario: 开关与跳转临时 gutter 的交叉态

- **WHEN** ① 当前 `"on"`，按 `⌥G` 打开输入条后按绑定键切到 `"off"`，再收起输入条；② 当前 `"off"`，按 `⌥G` 打开输入条后按绑定键切到 `"on"`，再收起输入条
- **THEN** ① 切到 `"off"` 的瞬间 gutter 仍在场（输入条还开着），收起输入条后卸除；② 切到 `"on"` 后 gutter 保持在场，收起输入条后仍常驻（不因收起而消失）；两种顺序都不改变文档字节、选区与滚动位置

#### Scenario: 焦点不在编辑器内同样命中

- **WHEN** 焦点在左栏文件树、搜索框、大纲浮层或 harness composer 内按 `[keys]` 绑定到本命令的键
- **THEN** 开关照常切换（作用域为 `global` 的绑定与焦点无关），当前文档 pane 的 gutter 随之变化

#### Scenario: 指示钮与命令同一条实现

- **WHEN** 点击 modeline 右段的行号指示钮
- **THEN** 与按绑定键执行本命令产生逐项相同的效果（属性、gutter、钮文本、配置回写都相同）；没有任何键位绑定时钮仍可用（它是默认入口）

#### Scenario: 全部 pane 与后台会话同步

- **WHEN** 双 pane（各有一个 md 或 code 前台会话）时执行本命令；或切到标签 A 执行本命令后再切到后台标签 B
- **THEN** 两个 pane 的前台会话同时变化；切回后台标签 B 时它已是新状态（后台会话经 state 重配，不是切回时才补）

#### Scenario: 新 pane 继承当前值

- **WHEN** 当前为 `"on"` 时执行 `pane.split` 新建一个文档 pane，随后在该 pane 打开一份带路径文档；另在空 pane 阶段按一次 `⌥G`
- **THEN** 新 pane 在没有带路径标签时 MUST NOT 显示行号 gutter（per-pane `hasTabs=false` 压过全局 `"on"`，`⌥G` 的临时档也不例外——「继承当前值」在空态只承接到开关本身，不产生可见行号）；打开文档后，从该同步点起按 `"on"` 档显示 gutter，行号与既有 pane 同口径；空 pane 阶段的开关值与配置回写不受影响

#### Scenario: 重启后保持

- **WHEN** 切到 `"on"` 并成功回写后退出应用、再启动
- **THEN** 首帧装配置后，**有带路径标签的文档 pane** 的 md 与 code 都有 gutter，指示钮文本为 `on`——`config.json` 的 `[ui] line_numbers` 是启动真源；无标签的文档 pane 仍不显示行号（per-pane 条件不因重启而放宽）

#### Scenario: 写回失败不回滚

- **WHEN** 配置写通道失败（磁盘只读 / 权限拒绝）时执行本命令切到 `"on"`
- **THEN** gutter 保持在场、指示钮保持 `on`、`<html data-line-numbers>` 为 `"on"`；出现 toast 说明「已生效、未写入配置、重启后回落到配置文件值」，并记一条诊断日志；应用其他行为不受影响；再次切换照常工作

#### Scenario: 可重绑与解绑

- **WHEN** 默认配置下按 `⌘⇧N`；另一轮在 `[keys]` 里把某个组合（例如 `⌘⇧N` 本身）绑到 `view.toggle-line-numbers`
- **THEN** 默认配置下 `⌘⇧N` 不切换行号（它归 `harness.new-session`），键位面板（`⌘/`）里本命令显示「未绑定」并给出「默认不占键位」成因；绑定后该组合切换行号、作用域为 `global`（绑回 `⌘⇧N` 时该键只指向本命令，`harness.new-session` 随之无默认键）；两轮里指示钮都可用

#### Scenario: 旧键退场与非法值回落

- **WHEN** 配置文件写入 `[ui] markdown_line_numbers = "always"` 且没有 `line_numbers`；另一轮写入 `[ui] line_numbers = "toggle"`；第三轮写入 `"markdown_line_numbers": null` 且没有 `line_numbers`
- **THEN** 第一轮的行号开关为 `"off"`（旧键不参与生效值），并出现一条「`ui.markdown_line_numbers` 已退场、取值被忽略」的 warning；第二轮回落 `"off"` 并出现一条「取值非法」的 warning；第三轮为 `"off"` 且**不产生**任何关于旧键的 warning（显式 `null` 与键缺席同义）；三种情形都不影响 `last_vault` / `[editor]` / `[keys]` 等其它配置

#### Scenario: 无孤儿命令对账不变

- **WHEN** 对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` / `COMMAND_META` 四者
- **THEN** 本命令在 `COMMAND_IDS` 里、在 `COMMAND_META` 里有标签与别名、登记在默认不绑键清单（`KEYLESS_COMMAND_IDS`）里，`KEY_BINDINGS` 里没有指向它的绑定；键位面板的「全局」组里恰有一行（经 `NON_TAB_GLOBAL_COMMAND_IDS` 自动收纳，没有落进兜底「其他」组）并标注「未绑定」
