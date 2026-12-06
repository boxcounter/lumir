# DeepSeek Harness（DSH）附录（harness 专有操作细节）

术语口径：harness 侧能力 = computer use 能力；套件侧适配层 = 驱动（driver）。

本附录只收 **DSH 下才成立**的操作细节；主干口径（判定、断言、契约）见 [AGENTS.md](../../../AGENTS.md)。
DSH 没有 tower 模式：编排靠 subagent + agent 间消息 + 共享 Timeline 记账。

## 编排：subagent + Timeline 记账

- **派发**：`subagent`（独立上下文的子代理）与 `subagent_fork`（继承本会话已完成轮次的子代理）；
  两者都在返回后由运行时自动送达完成通知。
- **协作树**：`list_agents` 看整棵 subagent 树（名称、状态、共享容量 running / limit）；容量受限时不再 spawn。
- **消息**：`send_message` 给树内任意 agent 发消息（工作中的 agent 在下一步收到，空闲的 agent 起新 turn）。
- **等待**：`wait_agent` 等下一条输入（agent 消息 / 完成通知 / 用户 steering），不忙轮询、不 sleep。
- **Timeline 记账**：共享 Timeline 树由 manager（父会话 / 计划所有者）拥有。子代理在里程碑、阻塞与完成时
  把 tree id、task id、已验证结果与剩余工作报给父 agent；再往下派发时把同一组引用传下去。
  引用不是授权：按最新一次分配里的 tree / task id 行事，缺 id 时向父 agent 要。

## computer use 能力入口

- **会话内**：agent 直接用 `cua_run_code`（`cua` 对象自动可用；PTC 环境用 host 提供的 bridge 初始化一次并保留对象）。
- **给外部 harness / 脚本用**：`dsh --profile cua-mcp` —— 一个 MCP stdio server，暴露
  `cua_get_api_reference` / `cua_run_code` / `cua_reset`。每个 DSH 安装都自带该 profile bundle
  （`@deepseek-ai/dsh-cua-mcp`）；一条连接独占一个 Agent，程序里的 app / window 对象在多次调用之间保留。
- **套件侧**：真机验收套件要接 DSH 的 computer use 能力，需要一层**驱动**把套件的 8 个工具
  （`list_apps` / `get_app_state` / `press_key` / `click` / `type_text` / `set_value` / `scroll` /
  `perform_secondary_action`）翻译成 `cua_run_code` 程序——那是驱动层解耦 change 的范围，本附录只记入口。

## 可用模型

以 `list_subagent_models` 的读数为准（无参列已授权 provider；给 `provider` 列模型；给 `provider` + `model` 列推理档）。
`subagent` / `subagent_fork` 可显式写 `provider` / `model` / `reasoning_effort`；不写则沿用当前会话的模型与推理档。
主干「子代理模型调度」的两档（低成本档 / 强档）按这里读到的可用模型映射，不照抄别的 harness 的 alias。

## 沙箱档位与提权

DSH 的文件沙箱按档位收窄。下列命令在收窄档位下会被拦，需要**单次**提权，不必把整个会话切档：

| 命令 | 为什么需要更宽的权限 |
|---|---|
| `scripts/gate.sh` 的 perf 夹具测试（`node --test scripts/perf/{memory,keypress-startup,isolation}.test.mjs`）与 `all` 档的 perf 端点（`scripts/perf/*.mjs`） | spawn 子进程：`isolation.test.mjs` 用 `execFile` 起 node 子进程与 app 二进制；`cold-start.mjs` / `memory.mjs` spawn release 二进制并读 `ps`；`keypress-to-paint.mjs` spawn Chrome |
| `cargo test` 里的平台语义测试 | ① `fs_io::svg_raster::tests::dangerous_recursive_references_terminate` 用 `std::process::Command` 以 `--ignored --exact` 起子进程跑危险输入；② `fs_io` 的 `document_save_preserves_setgid_or_fails_without_touching_target` 要在 staging 目录把文件 `chmod 0o2745` 设上 **setgid 位**（并断言「staging 目录里必须能设上 setgid」，前提不成立即红），再 rename 进 `/tmp` 下的 vault 跨 group |
| 视觉门禁（`scripts/gate.sh visual` → `scripts/visual/run.sh`） | spawn 浏览器进程（Playwright launcher）并绑定隔离端口 `LUMIR_VISUAL_PORT`（缺省 4273） |
| 真机验收（`node scripts/acceptance/run.mjs`） | `pnpm tauri dev` 起真实 app；驱动层经 **AppleEvents 自动化**（System Events `set frontmost`、osascript）与辅助功能 / CGEvent 注入操作别的 app |

**单次提权方式**：给这一条命令的 `bash` / `run_code` 调用加 `sandbox_permissions`
（`workspace-write` 或 `danger-full-access`）与一句 `justification`（为什么这条命令需要更宽的权限）。
`bash` 的 `sandbox_permissions` 是对刚被拒的同一条命令的一次性重试；`run_code` 的 `sandbox_permissions`
覆盖该次完整程序执行。两者都只对这一次调用生效，不要求整个会话切档。

**判据与边界**：被拦时命令返回 `[sandbox: file access denied under <mode> mode]`——按上面的方式对同一条命令
重试一次。审批被拒、或审批被禁用（自动拒绝）时停下，把限制报给编排方，不换手段绕过（不换解释器、
不改环境变量、不改脚本）。会话本身已是 `danger-full-access` 时不需要提权。
