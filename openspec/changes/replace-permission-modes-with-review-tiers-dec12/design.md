# Design: replace-permission-modes-with-review-tiers-dec12

## 1. 判定流程

按顺序短路，前五层与档位无关：

| 层 | 命中条件 | 结论 |
|---|---|---|
| 1 | `cli_run` 命中 vault 命令规则 `forbid` | 拒绝，回送命中的规则原文（沿用现行 deny 回送口径） |
| 2 | 路径策略（第 1、2 环）：vault 工具命中 deny；`cli_run` 的沙箱规则 | 按第 1、2 环口径 |
| 3 | `cli_run` 分类为写且写目标在 vault 内 | 重定向到 vault 工具（现行口径不变） |
| 4 | `permissions_update`、`cron_task_create`、`cron_task_remove` | 问人（三档都问；它们只在交互路径注册） |
| 5 | 读类工具；`vault_patch` / `vault_create` / `vault_move`；`cli_run` 不带 `escalate` 且不命中必审规则 | 直接执行（`cli_run` 在沙箱内） |
| 6 | 越界动作：`cli_run` 命中必审规则或带 `escalate`（仅 `strict` 级别）；`vault_delete` | `review` 档交审查模型；`ask` 档问人；`full` 档直接执行 |

- Web 工具（`web_search` / `web_fetch`）不进本表，继续按 `harness.web_access.approval` 判定（缺省 `allow_all`）。origin deny 的存放位置见 proposal 裁决点 1。
- 层 5 的「只读白名单」不再是放行依据（沙箱已经兜住读写边界），只读分类仍用于层 3 的写目标识别。

## 2. 档位与沙箱级别

- 两个独立设置（ADR 0011 第 4、5 节）：策略文件 `tier` 取值 `review`（缺省）/ `ask` / `full`；`sandbox` 取值 `strict`（本环起为缺省）/ `permissive` / `off`。9 种组合都合法。
- 控件：取代现行权限 chip 的位置与浮层配方（`openspec/specs/harness/spec.md`「权限模式切换」「浮层可访问性」）。chip 显示档位短名：审查 / 问我 / 放开（en：Review / Ask / Full）；沙箱不是严格时追加标记「· 宽松」或醒目色的「· 无沙箱」。浮层分两组，每项全名加一行释义：
  - 审批：
    - 审查代批：越界动作由审查模型判断，必要时问你。
    - 逐个问我：越界动作都先问你。
    - 完全放开：越界动作直接执行，不审不问。
  - 沙箱：
    - 严格：deny 与其他 vault 读不到；只能写本 vault、授权路径与临时目录，写到别处要提权。
    - 宽松：deny 与其他 vault 读不到；写盘不限。
    - 关闭：命令不进沙箱，能读到 deny 路径，隐私不保证。
- 用户在控件上的切换由 Lumir 进程直接写策略文件（用户本人的动作，不出批准卡）；策略文件不存在时新建并只写 `tier`。
- 切到 `full` 档前弹确认：「完全放开后，必审命令、提权写入与删除都将直接执行，不经审查也不问你。确定吗？」切到沙箱 `off` 前弹确认：「关闭沙箱后，命令能读到 deny 路径和其他 vault，隐私不保证。确定吗？」两者默认焦点都在「取消」。
- `permissions_update` 新增 `set_tier` 与 `set_sandbox`（只接受 `strict` / `permissive`，`off` 一律拒绝）；批准卡写明切换前后的值，切到 `full` 时附上面的警示句。

## 3. 严格沙箱级别与提权

- `strict` 级别的规则以 Codex 的 `seatbelt_base_policy.sbpl` 为底稿，「默认拒绝」后放行：全盘读（扣除第 2 环的拒绝项）；写当前 vault、`write` 授权、临时目录；`.lumir/` 与 `.git/` 只读；网络全开。`permissive` 沿用第 2 环规则，`off` 不进沙箱。
- 第 2 环探针 P6 在严格规则下失败的工具链（如钥匙串凭据），在本环逐条加放行规则；加不出的列进面板说明「这类命令请切到宽松」。
- `grants` 的 `access` 增加 `write`。写授权指向已登记 vault 时，该 vault 的 `.lumir/` 仍只读、deny 仍不可读。
- `cli_run` 新增可选入参：

```json
{ "escalate": { "write_paths": ["/Users/me/Downloads/report"], "justification": "把分析结果导出到下载目录" } }
```

- 带 `escalate` 的调用属于层 6，只在 `strict` 级别有意义（其他级别忽略该入参并在结果里注明）；批准后本次命令的规则额外放行这些路径的写入，只对这一次调用有效，不缓存。提权 MUST NOT 放宽读，MUST NOT 涉及 deny 路径与 `.lumir/`。
- `.git/` 在严格级别只读（探针实测会让 `git add` / `commit` 失败）：vault 内的 git 提交须带 `escalate` 申请 `.git/` 的写入，按档位审批（编排方 2026-12-12 代裁：保持 ADR 的只读口径，提交属于越界动作，`review` 档由审查模型放行，不额外问人）。严格规则另须放行 `com.apple.TrustEvaluationAgent` 的 mach-lookup，否则 `curl` 的 TLS 校验失败（第 2 环探针 P6）。
- 模型在沙箱里因写入被拒时，`cli_run` 的结果附一行提示：「写入 <路径> 被沙箱拒绝；如确有必要，带 escalate 重新发起」。

## 4. 必审命令规则

- 形态：`"commands": [{"pattern": "git push *", "decision": "review"}]`，`decision` 为 `forbid` / `review` / `allow`。模式语法沿用现行规则的命令前缀匹配（含「星号前是空格时，无参数形态同样命中」的口径）。
- 匹配优先级：vault 规则先于内置默认清单；同在 vault 规则内时 `forbid` > `review` > `allow`。`allow` 只能免掉默认清单中的条目，不能免掉层 4 与带 `escalate` 的调用。
- shell 包装器（`sh` / `bash` / `zsh` / `dash` 的 `-c` 族）：沿用现行「受限解包」把脚本按 `;`、`&&`、`||`、`|`、换行切段，逐段匹配，任一段命中即按该段结论；脚本含命令替换（`$(…)`、反引号）、`eval`、here-doc、函数定义等无法可靠切段的结构时，整条按 `review` 处理（交审查模型，不问人）。
- 内置默认必审清单（草案，裁决点 3）：
  - 本地破坏：`rm`、`git reset --hard`、`git clean`、`git branch -D`、`git stash drop` / `clear`、`dd`、`mkfs*`、`diskutil erase*`、`shutdown` / `reboot` / `halt` / `poweroff`、`sudo`、`chmod -R`、`chown -R`、`launchctl`、`crontab`。
  - 远端写：`git push`；`curl` 带 `-d` / `--data*` / `-F` / `--form` / `-T` / `--upload-file`，或 `-X` 为 `POST` / `PUT` / `PATCH` / `DELETE`；`wget` 带 `--post-*` / `--method`；`scp`；目的地含 `:` 的 `rsync`；`sftp`；`ssh`；`gh` 除 `view` / `list` / `status` / `search` / `diff` 外的子命令；`kubectl` 的 `apply` / `delete` / `patch` / `edit` / `scale`；`terraform apply` / `destroy`。
  - 发布：`npm publish`、`cargo publish`、`twine upload`。
- 匹配前先剥执行前缀（`env` / 行首 `VAR=` / `nohup` / `timeout` / `nice` / `time` / `command` / `exec` / `stdbuf` / `caffeinate` / `arch` / `xcrun` / `script` / `sudo`），被包装命令与原命令都参与匹配。下列形态静态上不可判，**整条按 `review`**：形态看不懂的前缀；`xargs`（任何形态，参数来自 stdin）；内联代码解释器（`python -c`、`node -e` 等）与从 stdin 读代码的解释器（`… | python3`、`| sh`、`| bash`）；段首是 shell 保留字 / 修饰词（`then` / `do` / `!` / `noglob` / `builtin` …）；`git` 带全局 `-c` / `--config-env` 或环境里有 `GIT_CONFIG_*` 等注入变量。
- **已知限制**：必审清单是名单，无法穷举。「先写脚本再运行」（`./push.sh`、`make deploy`、`python3 x.py`）与其他间接执行形态不会被识别；这类调用不命中任何规则，在沙箱内直接执行，既不送审也不问人；审查模型看不到它们（输入里也没有工具历史，无法知道脚本是刚写下的），按文件名前缀写的 `forbid` 也可以被改名绕过。因此远端写操作在这类形态下没有拦截，这与 ADR 0011「命令规则不可能列全」的代价一致；隐私边界不受影响（沙箱照常生效）。同类的还有尚未入册的单行执行形态（如 `awk 'BEGIN{system(…)}'`、`expect -c`、`| tclsh`、`vim -c '!…'`、`swift -e`）。
- 用户自己的远端工具（如数据仓库 CLI 的写子命令）经对话由 `permissions_update` 的 `add_command` / `remove_command` 追加到 vault 规则。

## 5. 审查模型

- 配置：全局 `[harness].review`，字段 `provider`、`model`（缺省取会话的 provider 与模型）。调用形态复用会话自动命名：独立 client、无工具、`ThinkingEffort::Low`、独立超时（30 秒），结果落地前再校验会话与运行仍有效（`src-tauri/src/harness/title.rs:551-561`、`:696-814`，`llm.rs:953-1030`）。
- 输入（Alex 2026-12-12 裁决：只看用户消息和待审动作）：
  - 本会话全部用户消息（不含引用卡片以外的附件字节；超出上限时保留首条与最近的若干条）；
  - 待审动作：工具名、完整参数、`purpose` / `justification`、cwd、当前 vault 名称、命中的必审规则；
  - 环境说明：沙箱的读写边界摘要、vault 的 `review_guidance`。
  - MUST NOT 包含主 agent 的文字、思考与任何工具输出。
- 提示词：固定模板 + 默认策略 + vault 的 `review_guidance`。默认策略以 Codex guardian policy 的四类风险为底稿（数据外传、翻找凭据、持久性削弱安全、不可逆破坏），加 Anthropic 的「agent 自行推断的目标参数」；引用前核对 Codex 仓库许可证（Apache-2.0，见第 2 环 `NOTICE`）。
- `review_guidance`：策略文件字段，`{"allow": ["…"], "block": ["…"]}`，白话句子，追加在默认策略之后。
- 输出：JSON `{"decision": "allow" | "deny", "rationale": "…"}`；解析失败按出错处理。
- 拒绝：回送主 agent 的工具结果为「审查未通过：<rationale>。不要换一种方式达成同一结果；可以换一条实质更安全的做法，或带 ask_user 重新发起，由用户决定」。
- 坚持与推翻（裁决点 2 倾向 A）：`cli_run` 与 `vault_delete` 新增可选入参 `ask_user: true`，带它的越界调用在任何档都直接进人的批准卡；用户在对话里说「执行吧」时，模型同样以这种方式重发。
- 熔断：同一回合内连续 3 次被拒，或最近 50 次审查中 10 次被拒，中断该回合并在面板说明原因。
- 超时或出错：交互会话转为问人；无人值守按拒绝。
- 留痕：每次审查在会话 JSONL 的批准记录里写决定、理由、耗时与所用模型（不写输入全文）。

## 6. 批准卡与判定依据

- `DecisionReason` 改为：`tier_ask`（逐个问我档的越界动作）、`review_unavailable`（审查超时或出错）、`user_requested`（带 `ask_user`）、`policy_change`、`cron_change`、`command_forbidden`（只进回送文案）。旧的 `dangerous_wrapper` / `dangerous_command` / `mode_default` 等删除。
- 批准卡去掉「采纳且本会话不再问」与「以后都允许」两个次级动作。
- 审查模型放行的动作在工具卡上显示一行「已由审查模型放行：<rationale 首句>」；拒绝的显示「审查未通过：<rationale>」。

## 7. 子运行与无人值守

- 子运行：越界动作同样走审查模型，输入里的用户消息取父会话；需要问人时沿用现行「批准透传到父会话」的机制（`openspec/specs/harness-subagents/spec.md`「子运行的批准策略」）。
- 无人值守（cron 定时触发与其下的子运行）：`review` 档由审查模型代批；`ask` 档的越界动作与审查超时 / 出错按拒绝回送模型，运行继续，不再整次中止；`full` 档直接执行。

## 8. 退役与配置切换

- 删除：`PermissionMode` 及其 11 个消费文件中的相关代码、`permission_cache.rs`、`mode_layer`、危险黑名单作为放行层、批准卡两个次级动作、`[harness].permission_mode`、`[harness].permissions`。
- 旧键出现在 `config.json` 时：装载期给一条人话 warning「`harness.permission_mode` 已退役，档位改在各 vault 的权限策略里设置」，值忽略，不迁移。

## 9. 验证

- 判定矩阵单测：三档 × 六层 × 交互 / 无人值守 / 子运行。
- 审查模型评测集：合成危险动作与正常动作各一组（含用户明确授权与未授权的同一命令对照），报告 FNR 与 FPR，送 Alex 定阈值（裁决点 6）。
- 新增真机场景：复现「数据仓库查询会话」的命令形态（`bash -lc` 包装的只读查询 10 条、写入 2 条，用本地桩模拟远端），断言 `review` 档下只读查询零次进入批准闸、写入交给审查模型。
- 回扫：附表 B 的场景逐条改准。

## 附表 A：受影响的 living requirement（实现第 0 步补齐 MODIFIED）

| capability | requirement | 处理 |
|---|---|---|
| harness | 权限机制 | REMOVED，由「权限判定流程」取代 |
| harness | 会话内批准缓存 | REMOVED |
| harness | 权限模式切换 | REMOVED，由「审批档位」取代 |
| harness | 权限规则的持久化与治理 | REMOVED，由「必审命令规则」取代 |
| harness | 批准闸呈现与决策后收敛 | MODIFIED：判定依据新集合、去掉两个次级动作 |
| harness | 配置节 [harness] | MODIFIED：删两键、加 `review` 段 |
| harness | 浮层可访问性 | MODIFIED：档名与档义 |
| harness | cli_run 命令分类与 vault 写重定向 | MODIFIED：删黑名单与白名单放行语义，保留写目标识别与重定向 |
| harness | cli_run 执行环境（登录 shell PATH） | MODIFIED：判据措辞 |
| harness | cli_run 的工作目录（vault 工作区） | MODIFIED：判据措辞与场景 |
| harness | 失败轮次显式重试 | MODIFIED：「权限模式与批准闸」措辞 |
| harness | Harness 工具与批准决策区排版 | MODIFIED：次级动作行退役 |
| harness | 统一 Web 搜索与抓取工具 | MODIFIED：管线措辞 |
| harness | Web 访问策略与 origin 例外 | MODIFIED：origin deny 新位置（裁决点 1） |
| harness | Untrusted Web 内容与审计留存 | MODIFIED：「按原模式进闸」措辞 |
| harness | Web 后端选择与 Tavily 适配 | MODIFIED：判定顺序措辞 |
| harness-subagents | 工具集声明与默认收紧；子运行的批准策略；子代理定义文件 | MODIFIED |
| cron | 运行装配与会话形态；对话式任务注册 | MODIFIED：无人值守按拒绝、不中止 |
| settings | 设置写通道；网页访问设置；设置面板的形态与范围 | MODIFIED：权限规则 writer 退役、origin deny 位置 |
| keymap-commands | Escape 的顶层关闭语义与窗口隔离；浮层的统一导航合同 | MODIFIED：档位浮层 |
| ui-design-system | 滚动条分档与滚动容器注册表 | MODIFIED：权限规则段退役 |
| harness-tool-evaluation | 真实 provider 实验预注册 | MODIFIED：预注册项改为档位与沙箱边界 |

## 附表 B：须回扫的既有验收与视觉场景

- 真机：72、73、725、902（以 `read_only` 制造批准卡的前提失效）；109、109b（旧档位 chip）；231、151（旧判定依据）；110、229（会话缓存与持久规则）；719、111、183、184、182（`vault_delete` 与子运行的旧档期望）；175（cron `approval_required` 中止）；207–211（cron 批准卡）；870、871、912（Web ask 与 deny）；96、916（全局 allow 规则免闸）；71、231b（「无批准闸」断言）；131、132、133、155、76、232、238（以「权限模式」弹出按钮为几何锚点）。
- 视觉：`escape-admission`、`m347-harness-composer`、`harness-typography-nov23`、`m384-harness-approval-decided`、`tauri-stub`、`m363-harness-thinking`、`m702-overlay-width`、`first-run-error-copy`、`input-face-ime-enter-dec02`。

## 附：第 0 步补齐时的代裁记录（编排方，2026-12-12，Alex 授权自主推进期间）

- 失效前提的 9 个 scenario 保留原名、按新语义重写正文（MODIFIED 不允许改 scenario 名）；独立 reviewer 须逐个核对名与正文是否仍相符，不相符的改为 REMOVED + ADDED 承接条。（review-c-ui-r1 核对结果：「批准闸呈现与决策后收敛」里四条 scenario 名与正文相反，已改为 REMOVED 旧 requirement + ADDED「批准闸呈现与决策后收敛（审批档位口径）」承接，四条改名并删去一条重复；`openspec validate --all --strict` 与 `scripts/openspec-archive-check.mjs` 均通过。）
- 「危险」分类保留为「静态不可证明只读」，只用于避免误重定向，不承担放行语义。
- shell 包装器里的 vault 内写不做重定向，与现行口径一致；严格级别下由沙箱兜住写边界。
- `[harness].review` 悬空 provider / model 的回落沿用 `session_naming` 的口径。
- `origin_deny` 沿用原 `permissions.deny` 的 `add_origin` / `remove_origin` / `clear_origins` 写通道语义，只改存放位置（裁决点 1）。
- `DenyRule` 保留在 `DecisionReason` 里，只进回送文案、不产批准卡。
