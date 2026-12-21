# Tasks: add-cron-script-executor-dec22

> 节点 1 待 Alex 裁决。依赖 `add-cron-task-visibility-dec20` 先归档（对 cron 四条 requirement 的 MODIFIED 以它的 delta 版本为基）；
> 跨 vault 后台运行（`add-cron-cross-vault-run-dec21`）落地后脚本任务才在目标 vault 未打开时运行。本 change 不依赖它即可实现「目标 vault 已打开」的情形。

## 1. 配置与校验

- [ ] 1.1 `CronTask` 增加 `executor` / `script` / `script_sha256` / `interpreter` / `script_args` / `timeout` 六字段；`prompt` 在 `executor = script` 时改为可选；ts-rs 重导出 `src/bindings/**`
- [ ] 1.2 单条任务校验加脚本字段口径（与装载期同一实现、同一文案）：`script` 越界（绝对路径 / `..` / `.lumir/` 下）丢项、`script_sha256` 形状非法丢项、`interpreter` 与 `timeout` 闭集合外回落缺省 + warning、`script_args` 形状非法丢项、agent 任务带脚本字段丢项
- [ ] 1.3 单测：六字段各自的口径各一条；agent 任务带脚本字段丢项且 warning 点名；缺指纹丢项；`prompt` 在脚本任务下缺省不丢项

## 2. 脚本执行者

- [ ] 2.1 脚本运行器：构造目标 vault 的运行上下文 + argv `[interpreter, script, ...script_args]` + 任务声明的 `timeout`，直接调 `cli_run_sandboxed`（不经 turn 的工具调度）；与跨 vault change 共用同一个 vault 作用域构造点（若该 change 尚未落地，先按当前 vault 根构造并留注释说明）
- [ ] 2.2 判定短路：运行前只跑 `command_rules::evaluate` 的 `forbid` 判定（命中即拒绝），不调用 `decide_layers`、不调审查模型、不进批准闸；MUST NOT 接受 `escalate`
- [ ] 2.3 指纹：运行前用 `fs_io::file_revision` 算 sha256 并与 `script_sha256` 比对；不一致 ⇒ 跳过（不写 `last_fired`）+ 诊断 + 人话「脚本已改动，确认后才会再运行」；脚本不存在 / 不可读各一条归类
- [ ] 2.4 单测（`cargo test`）：三档下脚本运行零审查调用、零批准请求；`forbid` 命中拒绝；指纹不符跳过且不写 `last_fired`；重新确认后恢复运行
- [ ] 2.5 沙箱逃逸用例（macOS 真实 `sandbox-exec`，进 `cargo test`）：脚本读 deny 路径、写 `.lumir/`、写其他已登记 vault、写 Lumir 配置目录、往 vault 外写，全部以权限错误失败；沙箱不可用时命令不执行

## 3. 记录、超时与失败收口

- [ ] 3.1 脚本运行写进在途 change 的同一 `runs` 段：会话标识为空，额外记退出码、耗时、失败归类码、脚本指纹；MUST NOT 记 stdout / stderr、脚本全文、脚本路径、vault 绝对路径
- [ ] 3.2 失败归类闭集合（`exit_nonzero` / `timeout` / `sandbox_unavailable` / `policy_invalid` / `script_missing` / `script_unreadable` / `fingerprint_mismatch` / `forbidden` / `vault_unavailable`）与 `last_fired` 口径（终态写、跳过不写、当日不自动重试）
- [ ] 3.3 超时：沿用整次调用截止时间 + 进程组清理，缺省 60 秒，任务可声明 1–1800 秒；超时按 `timeout` 归类收口
- [ ] 3.4 输出只进诊断通道：不落 `cron-state.json`、不落会话留存、不进模型上下文
- [ ] 3.5 无会话例外：`run-then-notify` 结果通知点击只唤起窗口并打开任务列表（不恢复会话、不重新运行）；面板「立即运行」对脚本任务直接执行脚本（守在途互斥、不读写 `last_fired`、来源记 `manual`）
- [ ] 3.6 单测：每条归类各一条终态断言；跳过类不写 `last_fired`；记录里 grep 不到脚本输出 / 全文 / 路径 / 绝对路径

## 4. 批准卡与面板

- [ ] 4.1 `cron_task_create`（脚本任务）与 `cron_task_confirm_script` 的批准卡：六项内容（相对路径 + 解释器与参数、脚本全文不截断、指纹、沙箱级别与可写范围、网络与外传说明、「确认后运行期不再逐次询问」）；脚本正文的必审清单静态扫描提示（仅提示，不阻断确认；扫描失败照常出卡）；无次级动作；判定依据用 `cron_change`
- [ ] 4.2 批准请求事件与 `harness_state` 快照同源下发脚本全文与指纹；前端不自己读盘；决策后按既有口径收敛为终态记录（预览默认折叠、可展开回看）
- [ ] 4.3 任务面板：脚本任务的行与运行记录显示「脚本」标记、退出码、耗时与失败归类的人话标签；文案表补中 / 英条目
- [ ] 4.4 若卡片或任务行排版有变化：补视觉场景并按仓内纪律处理基线（没有原型核对过的视觉变化，`--update` 前截图交 Alex 过目）

## 5. AI 入口

- [ ] 5.1 `cron_task_create` 增加 `executor` / `script` / `script_sha256` / `interpreter` / `script_args` / `timeout`；`executor = script` 时 `prompt` 不必填、`script` 与 `script_sha256` 必填
- [ ] 5.2 新增 `cron_task_confirm_script`（取 `id`，只更新 `script_sha256`，不改其他字段，仍走人的批准闸）；`cron_task_list` 回执补执行者与脚本摘要
- [ ] 5.3 「定时任务」固定段（`src-tauri/src/harness/prompts/cron-reference.md`）补脚本任务的使用纪律；五件调度工具的交互路径注册与无人值守拒绝口径同步
- [ ] 5.4 重新生成 `lumir` skill（`scripts/gen-lumir-skill.mjs`）并 `--check`

## 6. 验收

- [ ] 6.1 新增或更新验收场景：脚本任务 `run-then-notify` 一条（含结果通知点击只开任务列表）、`silent-run` 一条、指纹不符一条（含重新确认后恢复）；场景文件随实现同 PR
- [ ] 6.2 **全量回扫既有验收场景里对权限闸与档位的期望**：本 change 让脚本执行者绕过越界动作的档位分路，凡断言「命中必审规则的命令在 `ask` / `review` 档进闸或被拒」的场景逐条核对——模型发起的 `cli_run` 行为不变，脚本运行的场景期望按新口径改准；不得只新增场景
- [ ] 6.3 回扫既有 cron 场景（通知标题、运行记录字段闭集合、立即运行落交互槽位）中与脚本运行交叠的期望
- [ ] 6.4 `scripts/gate.sh all` 全绿；`node scripts/acceptance/run.mjs` 新场景 PASS；冷启动读数对照 <300ms 未退化
- [ ] 6.5 在 `proposal.md` 节点 2 块记录归档前五要件读数
