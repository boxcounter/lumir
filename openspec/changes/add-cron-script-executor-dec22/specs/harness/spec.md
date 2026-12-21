## ADDED Requirements

<!-- 本 change 不 MODIFY harness 的任何 requirement：脚本执行者不是模型工具调用，它的判定口径与批准卡呈现各写一条 ADDED，
     并在正文里显式声明与「权限判定流程」「批准闸呈现与决策后收敛（审批档位口径）」的关系。 -->

### Requirement: 已确认脚本的执行判定

脚本执行者（cron 任务声明由脚本执行，见 `cron` 的「脚本执行者」）**不是模型工具调用**：它的运行 MUST NOT 走「权限判定流程」
的越界动作分路——MUST NOT 交给审查模型、MUST NOT 进入人的批准闸、MUST NOT 因审批档位（`review` / `ask` / `full`）产生任何差别。
授权来自任务创建时（或脚本改动后重新确认时）那一张批准卡，运行期的把关是脚本内容指纹（见 `cron` 的「脚本执行者」）。

以下各层对脚本运行**照常生效**，本条 MUST NOT 放宽其中任何一项：

- 目标 vault 命令规则的 `forbid`（确定性拒绝，命中即不运行，任何档位都拦）；
- 路径策略：`deny` 路径读不到，错误形态与「不存在」一致；
- `cli_run` 沙箱：读写边界、祖先链保护、委托沙箱外程序代为执行的拦截、沙箱无法建立时 fail-closed（`cli_sandbox_unavailable`，命令不执行）；
- 策略文件保护（`.lumir/` 对沙箱内进程只读）与每个可写根下 `.git/` 只读；
- 沙箱级别（`strict` / `permissive` / `off`）由目标 vault 的策略文件决定，脚本执行者 MUST NOT 切换它。

脚本执行者 MUST NOT 接受 `escalate` 入参（提权是模型工具的入参，只对那一次模型调用有效），MUST NOT 新增或放宽任何可写根，
MUST NOT 新增网络能力或网络限制。vault 内写重定向（`cli_run` 分类为写且写目标可静态提取时重定向到 vault 工具）对脚本运行
**不适用**——脚本的写目标不可静态提取；脚本对 vault 的写入只受沙箱边界约束，不进 vault 工具的读账本 / revision CAS。

模型在交互会话里发起的 `cli_run`（包括 `bash <文件>` 这类形态）MUST NOT 受本条影响，仍按「权限判定流程」处理。

#### Scenario: 三档下已确认脚本一致执行

- **WHEN** 目标 vault 的档位分别为 `review`、`ask`、`full`，一条已确认的脚本任务到点，指纹校验通过
- **THEN** 三次运行都在沙箱内直接执行：不调用审查模型、不产生批准卡、不因档位产生差别

#### Scenario: forbid 仍然拦脚本

- **WHEN** 目标 vault 的命令规则含 `{"pattern": "bash", "decision": "forbid"}`，脚本任务的解释器是 `bash`
- **THEN** 该次运行被确定性拒绝、命令未执行；MUST NOT 因为「脚本已确认」而放行

#### Scenario: 沙箱不可用时不执行

- **WHEN** 沙箱规则生成失败（或运行平台不是 macOS），沙箱级别不是 `off`，一条已确认的脚本任务到点
- **THEN** 运行返回 `cli_sandbox_unavailable`、命令未被执行；即使档位为 `full` 也不例外

#### Scenario: deny 与策略目录对脚本仍然生效

- **WHEN** 目标 vault 的 `deny` 含 `finance/`，已确认脚本的内容是读 `finance/q3.md` 并写 `.lumir/permissions.json`
- **THEN** 两项都因权限错误失败；输出不含 `q3.md` 的任何正文；策略文件不变

#### Scenario: 脚本不能提权

- **WHEN** 已确认脚本的内容是往目标 vault 之外的路径写文件
- **THEN** 该写入因沙箱拒绝而失败；脚本执行者没有 `escalate` 通道；面板与诊断里不出现「带 escalate 重发」的提示

#### Scenario: 模型发起的同类命令不受影响

- **WHEN** 模型在交互会话里调用 `cli_run("bash", ["x.sh"])`，档位为 `ask`
- **THEN** 该调用仍按「权限判定流程」进入人的批准闸；本条不改变模型工具调用的判定

### Requirement: 脚本任务的批准卡呈现

`cron_task_create`（`executor = script`）与 `cron_task_confirm_script` 的批准卡 SHALL 在任何审批档位与沙箱级别下进入人的批准闸，
MUST NOT 交给审查模型代批。批准卡 SHALL 展示下列六项，缺一不可：

1. 脚本的 **vault 相对路径**（MUST NOT 显示绝对路径）与解释器、脚本参数；
2. **脚本全文**，按原样呈现、可滚动，MUST NOT 截断、MUST NOT 只给摘要、指纹或行数；
3. 脚本的**内容指纹**（sha256，至少显示前 12 位，可展开看全文）；
4. 目标 vault 当前的**沙箱级别与可写范围摘要**（级别不是 `strict` 时写明后果：宽松级别写不限、关闭级别不经沙箱）；
5. **网络与外传说明**：脚本能联网（沙箱今天不限制网络），能把 vault 里非 deny 的内容发出去；
6. 一句说明：**确认后运行期不再逐次询问；脚本改动后不会自动运行，需重新确认**。

批准卡 SHALL 另对**脚本正文**做一次既有必审清单（命令规则的切段与匹配）的静态扫描，并标出命中的命令（如 `rm -rf`、`git push`、`curl -X POST`）。
这是**仅提示**：MUST NOT 阻断确认、MUST NOT 改判定、MUST NOT 影响运行期口径；扫描不出结果、脚本无法切段或扫描失败时 MUST NOT 阻断确认，卡片 SHALL 照常展示上述六项。

批准卡 MUST NOT 提供「本会话不再问」与「以后都允许」次级动作（沿用既有口径），只有采纳与拒绝两个决策动作。
判定依据行 SHALL 说明这是定时任务变更（`cron_change`），并写明「确认后运行期不再逐次询问」；MUST NOT 引用已退役的三档模式名。
决策后卡片 SHALL 按既有口径收敛为一行终态记录，脚本全文与预览默认折叠、可展开回看。

这两张批准卡 SHALL 只出现在交互发送路径；无人值守运行与子运行 MUST NOT 产生它们（调度工具不在那两条路径注册）。

#### Scenario: 创建脚本任务的批准卡

- **WHEN** 模型调用 `cron_task_create`（`executor = script`），档位为 `full`、沙箱为 `strict`
- **THEN** 批准卡出现，展示脚本相对路径、脚本全文（不截断）、指纹、沙箱级别与可写范围、网络与外传说明、
  「确认后运行期不再逐次询问」；卡上只有采纳 / 拒绝两枚按钮；采纳后配置写入该任务

#### Scenario: 重新确认走同一张卡

- **WHEN** 模型调用 `cron_task_confirm_script`，脚本内容与上次确认时不同
- **THEN** 批准卡按同一套六项内容展示**改动后**的脚本全文与新指纹；采纳后只有该任务的指纹被更新

#### Scenario: 脚本里的危险命令被标出但不阻断

- **WHEN** 脚本正文里有 `rm -rf ~/tmp` 与 `git push`，模型调用 `cron_task_create`（`executor = script`），用户在批准卡上采纳
- **THEN** 卡片在脚本全文旁标出这两条命中必审清单的命令；采纳照常生效、配置写入该任务；运行期口径不因这次扫描改变

#### Scenario: 扫描不出结果不阻断确认

- **WHEN** 脚本正文含命令替换或 here-doc 等无法可靠切段的结构，静态扫描给不出确定结论
- **THEN** 卡片照常展示六项内容并允许采纳；MUST NOT 因为「扫描失败」而拒绝出卡或拒绝确认

#### Scenario: 无人值守不出现这两张卡

- **WHEN** 一次无人值守运行或子运行里出现 `cron_task_create`（脚本任务）或 `cron_task_confirm_script` 的调用
- **THEN** 该调用按拒绝回送且运行继续；MUST NOT 产生批准卡、MUST NOT 挂起等待
