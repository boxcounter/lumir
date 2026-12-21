# Design: add-cron-script-executor-dec22

## 1. 数据形状

任务配置（`[cron].tasks[]`）新增六个字段，全部只在 `executor = script` 时有意义：

| 字段 | 形状 | 缺省 | 说明 |
|---|---|---|---|
| `executor` | `"agent"` / `"script"` | `agent` | 执行者；闭集合外回落缺省 + warning |
| `script` | vault 相对路径 | 无（`script` 时必填） | 不以 `/` 开头、不含 `..`、不在 `.lumir/` 下 |
| `script_sha256` | 64 位小写十六进制 | 无（`script` 时必填） | 确认时的脚本内容指纹 |
| `interpreter` | `bash` / `sh` / `zsh` / `python3` / `node` | `bash` | 闭集合外回落缺省 + warning |
| `script_args` | 字符串数组 | `[]` | 传给脚本的参数 |
| `timeout` | 整数秒，1–1800 | `60` | 整次调用截止时间 |

`prompt` 在 `executor = script` 时不必填（给了也不解析、不送模型）。`executor` 缺省或为 `agent` 的任务带任何脚本字段 ⇒ 整项按非法项丢弃 + warning（不静默忽略）。

校验仍只有一处实现：装载期与 `cron_task_create` 共用同一套单条任务校验与同一套原因文案（living spec `cron`「任务定义与配置校验」既有口径）。

## 2. 运行通道：复用 `cli_run` 的同一 spawn 点

脚本运行 MUST NOT 另起一套执行实现。现状（`src-tauri/src/harness/tools.rs`）：

- `cli_run_sandboxed`（`pub(crate)`）是唯一 spawn 点：argv 直传不经 shell 字符串、cwd = 本次运行的 vault 根、进程组清理、
  单侧 10,000 字符截断、沙箱 spec 由 `sandbox_spec::prepare(root)` 每次现装配；
- `cli_run_within(args, ctx, timeout_ms, aborted)` 的 `timeout_ms` 已参数化（生产恒为 `CLI_TIMEOUT_MS`，注释写明不对模型暴露）——
  脚本执行者从这里传任务声明的 `timeout`，不改工具面。

脚本执行者因此是「构造一个 `ToolContext`（目标 vault 根）+ 一份 argv + 一个 `timeout`，直接调 `cli_run_sandboxed`」的薄封装，
**不经过 turn 的工具调度**（`run.rs` 的批准闸与审查都挂在 turn 上）。

## 3. 判定入口：运行器在判定之前短路

今天判定入口是 `permissions::decide_layers(tool, subject, judge)`（`src-tauri/src/harness/permissions.rs:226-328`），六层：

1. 命令规则 `forbid` ⇒ 确定性拒绝；
2. 路径策略（deny / 沙箱）；
3. vault 内写硬重定向；
4. 必问人的工具（`permissions_update` / `cron_task_create` / `cron_task_remove` / `settings_update`）；
5. 免审直接执行；
6. 越界动作按档位分路（`review` / `ask` / `full`）。

脚本执行者**不走第 3、4、6 层**：它不是模型工具调用。落法是运行器先做一次 `command_rules::evaluate(argv, commands)`，
命中 `Forbid` 即拒绝（保留第 1 层），其余一律直接执行——**不调用 `decide_layers`，也就不可能顺带触发审查或批准闸**。
deny 与沙箱在执行处（`cli_run_sandboxed` / `sandbox_spec::prepare` / `fs_io` 的 agent 专用闸）照常生效，不需要额外接线。

选「运行器短路」而不是「给 `Judge` 加一个已确认字段」的理由：后者会让第 6 层多一条分支，判定语义要在同一个函数里同时表达
「模型调用」与「脚本运行」两种主体；前者把例外挡在判定管线之外，判定管线本身一行不改（备忘录 258 行的未验证项也倾向这一侧）。

## 4. 指纹

- 计算：`fs_io::file_revision(root, rel)`（`src-tauri/src/fs_io.rs:1459-1463`）——读文件字节并返回 sha256 十六进制，
  与保存链路的 revision CAS 同一口径。
- 比对：与任务配置里的 `script_sha256` 逐字相等即通过。
- 不通过：按「运行被跳过」处理（不写 `last_fired`），落 `cron_run_skipped`（原因 `fingerprint_mismatch`），
  面板与通知面给一句人话「脚本已改动，确认后才会再运行」。
- 重新确认：`cron_task_confirm_script` 读当前脚本、重算指纹、出**同一张批准卡**、人确认后只写 `script_sha256`。
- 边界：指纹只覆盖脚本文件本身，不覆盖脚本读到的其他文件、环境变量与外部状态；文件超过 `ATTACHMENT_MAX_BYTES`
  （`fs_io.rs:466`，50 MB）时读不出，按 `script_unreadable` 跳过。

## 5. 批准卡

批准卡由 harness 渲染，内容六项见 `specs/harness/spec.md` 的「脚本任务的批准卡呈现」。实现要点：

- 脚本全文从目标 vault 读出后随批准请求事件与 `harness_state` 快照**同源**下发（与既有预览载荷同一条通道），前端不自己读盘；
- 指纹至少显示前 12 位，可展开看全文；
- 判定依据行用既有 `DecisionReason::CronChange`，并附一句「确认后运行期不再逐次询问」；
- 无次级动作（沿用 ADR 0011 退役两项的既有口径）；
- **静态扫描提示**：对脚本正文跑一次既有必审清单（`command_rules` 的切段与匹配），把命中的命令标在脚本全文旁。仅提示：不阻断确认、不改判定、不影响运行期口径；脚本无法切段或扫描失败时照常出卡、照常可确认（扫描结果随批准请求载荷同源下发）。

## 6. 运行记录与失败收口

- 记录写进在途 change 的同一 `runs` 段（写者仍只有守护线程）；脚本运行的会话标识为空，额外记退出码、耗时、失败归类码、脚本指纹。
- 失败归类闭集合与 `last_fired` 口径见 `specs/cron/spec.md` 的「脚本运行的记录、超时与失败收口」。
- 输出只进诊断通道：MUST NOT 落 `cron-state.json`、MUST NOT 落会话留存、MUST NOT 进模型上下文。

## 7. 与在途 change 的衔接

- **归档顺序**：对 cron 四条 requirement 的 MODIFIED 以 `add-cron-task-visibility-dec20` 的 delta 版本为基；本 change MUST 在它归档之后归档。
- **不对在途 ADDED 的 requirement 写 MODIFIED**：`scripts/openspec-archive-check.mjs` 判「MODIFIED 指向的 requirement 不在 living spec 里」为红；
  「运行记录」与「立即运行」由在途 change 以 ADDED 定义，因此脚本运行的记录字段、立即运行的无会话例外、结果通知点击的无会话例外
  全部写在本 change ADDED 的「脚本运行的记录、超时与失败收口」里，并显式声明是增量例外。
- **与跨 vault change 的关系**：目标 vault 未打开时依赖它的 vault 作用域构造与可派发性检查；本 change 不重复定义，也不改它碰的任何 requirement。
  脚本执行者与它**共用同一个 vault 作用域构造点**（否则撞 REVIEW.md「同一语义两处真源」条）——这是实现期的硬约束。
- **与小时级调度的关系**：脚本任务是小时级调度的主要受益者；本 change 不改调度粒度。

## 8. 视觉

本 change 不新增界面元素：任务面板的既有行与运行记录展示由在途 change 定义，脚本运行只在既有行上多出「脚本」标记与归类文案；
批准卡是在既有卡片上多出六项内容。若实现改变了卡片或任务行的排版（行高、换行、溢出），按仓内纪律须补视觉场景，
且没有原型核对过的视觉变化在 `--update` 前须 Alex 过目。

## 9. 未验证项（实现期先探针）

- 脚本执行者不经 turn 直接调 `cli_run_sandboxed` 时，审查模型与批准闸的接线是否都能绕开（`run.rs:689-775` 的批准闸挂在 `RunContext` 上）——
  本轮未验证；探针方式是构造一次脚本运行并断言「零审查调用、零批准请求」。
- 批准卡携带脚本全文的载荷大小上限（脚本可能很大）与面板渲染性能。
- 脚本经 argv 传参时，超长 `script_args` 的形态（是否需要落临时文件）。
- `fs_io::file_revision` 在目标 vault 根不是当前打开的 vault 时的可用性（它按 `root` + `rel` 读，不依赖 `VaultState`，按源码推断可用）。
