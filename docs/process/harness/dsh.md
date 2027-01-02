# DeepSeek Harness（DSH）附录（harness 专有操作细节）

术语口径：harness 侧能力 = computer use 能力；套件侧适配层 = 驱动（driver）。

本附录只收 **DSH 下才成立**的操作细节；主干口径（判定、断言、契约）见 [AGENTS.md](../../../AGENTS.md)。
DSH 没有 tower 模式：编排靠 subagent + agent 间消息 + 共享 Timeline 记账。

## 编排：subagent + Timeline 记账

- **派发**：`subagent`（独立上下文的子代理）与 `subagent_fork`（继承本会话已完成轮次的子代理）；
  两者都在返回后由运行时自动送达完成通知。派发必须显式写 `provider` / `model`（见「可用模型与分档」），
  省略等于把主会话模型复制给子代理。
- **协作树**：`list_agents` 看整棵 subagent 树（名称、状态、共享容量 running / limit）；容量受限时不再 spawn。
- **消息**：`send_message` 给树内任意 agent 发消息（工作中的 agent 在下一步收到，空闲的 agent 起新 turn）。
- **等待**：`wait_agent` 等下一条输入（agent 消息 / 完成通知 / 用户 steering），不忙轮询、不 sleep。
- **Timeline 记账**：共享 Timeline 树由 manager（父会话 / 计划所有者）拥有。子代理在里程碑、阻塞与完成时
  把 tree id、task id、已验证结果与剩余工作报给父 agent；再往下派发时把同一组引用传下去。
  引用不是授权：按最新一次分配里的 tree / task id 行事，缺 id 时向父 agent 要。

## computer use 能力入口

- **会话内**：agent 用 `cua_run_code`。**PTC 环境须先经 bridge 初始化**（初始化一次并保留返回对象）：

  ```ts
  var { connectCua } = await import("file:///…/dsh-cua/lib/bridge.js");
  var cua = connectCua(() => tools.cua);
  ```

  bridge 模块路径**随安装位置变化**（上面的 `…` 是占位，按本机 `node_modules/@deepseek-ai/dsh-cua/lib/bridge.js` 的实际绝对路径填）。
  **非 PTC 环境 `cua` 随工具可用**。未初始化时 `globalThis.cua` 不存在（2026-12-06 本会话实测为 `undefined`）。
- **给外部 harness / 脚本用**：`dsh --profile cua-mcp` —— 一个 MCP stdio server，暴露
  `cua_get_api_reference` / `cua_run_code` / `cua_reset`。每个 DSH 安装都自带该 profile bundle
  （`@deepseek-ai/dsh-cua-mcp`）；一条连接独占一个 Agent，程序里的 app / window 对象在多次调用之间保留。
  当前随附版本已内置 `cua-mcp` 模板，首次使用由 CLI 初始化，无需手工创建或覆盖用户配置。
  这只说明安装包提供独立服务，不代表当前会话有权启动它。受限宿主按下文「升级后必做」先核对执行边界。

  环境变量：

  - `DSH_HOME`：Harness home，缺省 `~/.dsh`。
  - `DSH_CUA_CONSENT`：同意模式，`allow` = 本会话无人值守放行，缺省 `elicit` 把请求转给 MCP 客户端。
  - `DSH_CUA_WORKSPACE`：程序的工作目录，缺省 `<DSH_HOME>/cua-mcp/workspace`。它是程序 `workspace-write` 的可写根，
    与客户端从哪个目录启动 server 无关——套件驱动若要在仓库里跑程序，**必须**显式设它
    （`dsh-cua-mcp/README.md:48`、`:105`、`:117`；`cordis.patch.yml:60`）。
  - `DSH_PERMISSION_MODE`：cua-mcp 服务端的沙箱档位，缺省 `workspace-write`，此时 approval 策略随之是 `ask`；
    设成 `danger-full-access` 时策略是 `never`（`cordis.patch.yml:59`、`:65`）。

  不要用 `dsh plugin --profile cua-mcp add` 往已 compose `dsh-base` 的 profile 里加这个 bundle——两套 composition
  声明同一批 row id。出处：`dsh-cua-mcp/README.md:31-36`、`:48`、`:105-117`；`cordis.patch.yml:59-65`。
- **套件侧（驱动已实现，change harness-agnostic-driver-dec06）**：`scripts/acceptance/drivers/dsh/`
  把套件的 8 个工具（`list_apps` / `get_app_state` / `press_key` / `click` / `type_text` /
  `set_value` / `scroll` / `perform_secondary_action`）翻译成 `cua_run_code` 程序，并把能力侧的 AX 文本
  重排成套件能解析的快照格式。跑法：

  ```sh
  LUMIR_CU_BIN="$PWD/scripts/acceptance/drivers/dsh/bin.mjs" node scripts/acceptance/run.mjs --batch core
  ```

  驱动自己的环境变量（缺省都不需要设）：

  - `LUMIR_DSH_BIN`：dsh 可执行文件（缺省 PATH 上的 `dsh`，其次 app 包内路径）。
  - `LUMIR_DSH_HOME`：缺省由驱动自建临时目录；只有在需要保留试验配置时才指定专用空目录。
    使用规范绝对路径、父目录已存在；目录本身可以尚未创建。已有配置、符号链接和个人 `~/.dsh` 不能作验收 home。
  - `LUMIR_DSH_WORKSPACE`：程序工作目录（缺省临时目录）。
  - `LUMIR_DSH_PERMISSION_MODE`：服务端沙箱档位，缺省 `danger-full-access`（无人值守不能被 approval 卡住）。

  驱动固定设 `DSH_CUA_CONSENT=allow`（无人值守放行）。翻译细节、快照重排规则与已知 fidelity 缺口见
  [scripts/acceptance/drivers/dsh/README.md](../../../scripts/acceptance/drivers/dsh/README.md)。
- **套件侧转接（change `relay-session-cua-dec29`）**：当前环境不允许另起 `dsh --profile cua-mcp` 时，
  `LUMIR_CU_BIN` 指向 `scripts/acceptance/drivers/dsh/relay-bin.mjs` 并设 `LUMIR_DSH_RELAY_SOCKET`（接收端起的套接字）；
  接收端 `relay-host.mjs` 在会话程序里起（先按上文初始化 bridge 拿到 `cua`），握手声明 `LUMIR_ACCEPTANCE_BUNDLE`。
  动作程序在执行器侧进程里跑，程序里对 cua 的每次方法调用经套接字转成原语调用交给接收端；会话不执行驱动发来的代码。
  目标闸口、串行与超时纪律见
  [驱动 README 的转接一节](../../../scripts/acceptance/drivers/dsh/README.md#转接驱动relay-binmjs借用当前会话的授权)。
- **能力口径不在这里手写**：哪类输入在后台 / 前台可用，以探针实测的
  [scripts/acceptance/capabilities/dsh.json](../../../scripts/acceptance/capabilities/dsh.json) 为准（记录了工具版本），
  口径与跑道推导见 [scripts/acceptance/README.md](../../../scripts/acceptance/README.md)「输入投递」节。
  驱动 `bin.mjs info` 报告驱动名与 `dsh --version`，起跑时与清单比对（不一致拒跑）。

## 授权预检的适配（change add-preflight-human-steps-jan01）

开工预检 `scripts/acceptance/preflight-human-steps.mjs` 在 DSH 下由 `scripts/acceptance/drivers/dsh/consent.mjs` 回答「某程序批过没有」。
主干只认能力端口（`scripts/acceptance/lib/consent-port.mjs`），下面是 DSH 专有的细节。

- **认领条件**：环境里有 `DSH_HOME` 或 `DSH_SESSION_ID`。
- **读哪个文件**：`<DSH_HOME>/storages/cua_permissions_<hash>.json`（`DSH_HOME` 缺省 `~/.dsh`），恰好一份才读；只读，不写、不改。
  文件是 DSH 存储单元：`{ unit: { name, version: 1 }, global: { migrated, applications }, tables }`。
  `applications.<id> = { attributes?: { "cua.id": [...] }, revoked, always?, alwaysDeny?, sessions: { <会话 id>: { identity, decision: allow|deny|ask, revision } } }`。
  出处：DSH 包内 `dsh-cua/src/permission-store.ts`（zod schema）与 `dsh-storage-json/src/format.ts`（单元头）。
- **身份规则**：有包标识（`.app` 内程序，读 `Contents/Info.plist` 的 `CFBundleIdentifier`）时 `id = sha256("macos:bundle-id:" + 包标识)`；
  否则 `id = sha256("macos:executable-path:" + 解析软链后的路径)`。与 DSH 原生侧 `ApplicationAuthorization.swift` 的 `record()` 同一公式，单测钉住两个样本哈希。
- **分组与判定**：按 `attributes["cua.id"]` 传递连组（与 `dsh-cua/src/application-identity.ts` 的 `matchingApplications` 同逻辑）；
  组内有 `alwaysDeny` 即「已拒绝」，有 `always` 即「总是允许」，其他会话有 `allow` 即「仅某会话」，都没有即「未批」。
- **认不出当前会话**：会话决定按协作树根 agent 的会话 id 记（`application-access.ts` 的 `consentSession`），shell 里的 `DSH_SESSION_ID` 是另一种 id。
  所以适配从不报「本会话允许」，「某会话允许」一律报「仅某会话」。
- **读不懂即未知**：文件缺失、多于一份、JSON 坏、单元头不对、版本不是 1、结构不认识、算不出身份，一律报「未知」，绝不报「已批」。

## 升级后必做

**先判入口，再判是否需要独占。** 版本不符说明实测记录到期，不说明工具失效。第 1 项针对原独立驱动，只能在已获准运行它的环境执行。
默认后台探针可在安装版在场时运行，不要求先暂停；它与随后首次前后台对照是两回事。前者更新能力记录，后者才决定该版本与场景能否长期只跑后台。
若当前会话只允许宿主定向操作，不能改走外部 CLI；用户同意安全暂停也不能补足独立驱动所需的启动时间和操作能力。转接驱动不提供暂停（Alex 2026-12-31 裁决不在其上补）：先跑完可共存部分，需独占的队列一次申报、请 Alex 自行关闭日常版，不放宽闸口。

DSH 升级（`dsh --version` 变了）后依次做，缺一项都不算升级完成：

1. **重跑能力探针并提交新清单**：`LUMIR_CU_BIN="$PWD/scripts/acceptance/drivers/dsh/bin.mjs" node scripts/acceptance/capability-probe.mjs`
   （缺省只测后台条件，不抢前台；要测前台条件加 `--modes both`，会把被测实例提到前台，先向 Alex 申报机器窗口）。
   走转接时把 `LUMIR_CU_BIN` 换成 `relay-bin.mjs` 并设 `LUMIR_DSH_RELAY_SOCKET`（接收端由会话程序起）。
   产出 `scripts/acceptance/capabilities/dsh.json`，提交进仓库。不重跑的后果：起跑自检报「能力清单过期」并拒跑。
   清单变化后能进后台跑道的场景会自动增减，台账（`dsh.lane-ledger.json`）里的对照结论随工具版本作废，
   下一次 `--lane all` 会重新做双条件对照。
2. **子代理路由守卫**：升级后拿一个 `minimax-cn` 主会话派一次**不带路由**的子代理，看到「补写路由」的拒绝才算守卫还在
   （守卫依赖 `ctx.subagents.startActivation` 的方法名与 `agentOptions` 的「未传即继承」语义，细节见下文「路由守卫（本机插件）」）。
3. **其余已知的版本敏感点**：沙箱档位观察（「沙箱档位与提权」节）里与版本相关的结论需要时复测；
   能力入口的 profile manifest 与 bridge 路径（「computer use 能力入口」节）确认仍成立；
   授权预检的适配（「授权预检的适配」节）按新版源码重核存储路径、schema、单元版本与身份公式，不符就改适配与单测，改好之前预检会报「未知」。

## 可用模型与分档

以 `list_subagent_models` 的读数为准（无参列已授权 provider；给 `provider` 列模型；给 `provider` + `model` 列推理档）。

### 子代理默认跟随主会话

`subagent` / `subagent_fork` 只在调用里写了 `provider` + `model` 时才换模型；三个字段全省略时沿用当前会话的模型与推理档。
随包 `ptc` preset 没有给 `tool-subagent` 配 `agentOptions`，所以没有工具级默认值可兜底。

这不是理论风险：2026-12-06 本仓库那次编排会话（主会话 `minimax-cn` / `MiniMax-M4`）派出的 13 个子代理全部没写路由，
全部继承成 M4，合计占该编排树约 85% 的 token。

**Plugins → Subagent → Model selection 的开关只授权「可显式选择」：不设默认值，也不拦继承。**
勾选列表决定哪些路由允许被显式选中；取消勾选的模型不能被显式派下去（报 `MODEL_ROUTE_NOT_ALLOWED`）。
但省略路由的调用根本不查白名单，直接继承主会话模型——M4 主会话下，哪怕 M4 没勾选，
不写路由的子代理照样是 M4。拦住它的只有「每次都写路由」这条纪律。

### 档位映射

主干「子代理模型调度」的三档在 DSH 上各有一个候选池，池内按表中顺序取用：先用 `anthropic` 路由，它不可用（配额耗尽、`MODEL_ROUTE_NOT_ALLOWED`）时才换同档的下一个路由，不降档。

| 档位 | 候选路由（按优先级） | 用途 | 推理档 |
|---|---|---|---|
| 低成本档 | `deepseek-official` / `deepseek-flash` | 执行层默认：有机器验收的开发、机械批量、探索定位、文档与文案 | `high`（琐碎任务 `low` 或 `off`） |
| 中档 | 1. `anthropic` / `claude-sonnet-5-5`<br>2. `deepseek-official` / `deepseek-v4-pro` | 复杂实现、需要更强推理但仍由机器验收兜底的活 | `high`，硬任务 `max` |
| 强档 | 1. `anthropic` / `claude-opus-5-5`<br>2. `minimax-cn` / `MiniMax-M4` | review 判断层、无机器验收的复杂任务、像素表现本身的改动 | `high` 起，必要时 `xhigh` / `max` |

推理档一栏是档位口径；某个路由实际支持哪些推理档，以 `list_subagent_models` 给 `provider` + `model` 的读数为准，不支持的就近取支持的档。
已批准池内按表中档位与优先级选择；不可用时自行顺延到同档可用路由，不逐次请示，不降档。调整候选池、档位或优先级若改变成本、隐私或信任边界，先交 Alex 裁决；不得擅自新增服务商、修改宿主授权或把可用等同于获准。

### 派发纪律

- 每次 `subagent` 都显式写 `provider` + `model`；拿不准就写低成本档，不要省略。
- 强档花的是 Anthropic（首选）或 MiniMax 配额：只在判断层用，用完即收，不留作默认。
- 候选池里的每个路由都要在 Plugins → Subagent 里保持勾选才能被显式选中；不勾选时显式选它报 `MODEL_ROUTE_NOT_ALLOWED`，继承路径不受影响。表里列出的路由没勾选，等于该档少一个候选，不等于可以降档。
- `subagent_fork` 在随包 `ptc` preset 里没有开放路由字段，只能用主会话模型；需要换模型的判断走 `subagent`，不要用 fork。

### 路由守卫（本机插件）

desktop profile 的插件文件 `~/.dsh/profiles/desktop/plugins/subagent-route-guard.mjs` 仍在磁盘上，但**当前未挂载**（`~/.dsh/profiles/desktop/cordis.patch.yml` 里已无 `subagent-route-guard` 项；仅在 2026-12-29 备份 `cordis.patch.yml.bak-1798536836376` 里存在，日志 `~/.dsh/subagent-route-guard.log` 末行停在 `2026-12-29T07:01:07.105Z`）。重新挂回配置前，它不会拦截未写路由的派发。挂载时，它在 `ctx.subagents.startActivation` 之前检查：**父会话跑在 `minimax-cn` 且这次派发没写 `provider` / `model` 时直接拒绝**，错误文本会要求补写路由；写了路由就放行（显式选 M4 不受影响）。

- `subagent_fork` 豁免：该工具不开放路由字段，只能继承父模型，拦住等于禁用 fork。
- 审计：每次判定写一行进 `~/.dsh/subagent-route-guard.log`（`allow` / `reject` + provider + 是否显式）。
- 升级风险：插件依赖 `ctx.subagents.startActivation` 这个方法名与 `agentOptions` 的「未传即继承」语义。
  DSH 升级后若方法改名，插件会在加载时抛错（fail loud）；若语义变了而方法名没变，则可能静默失效。
  升级后的检查步骤收在上面的「升级后必做」第 2 项，不在这里重复。
- 自测：`node --test .local/dsh-guard/guard.test.mjs`（拒绝 / 放行 / fork 豁免 / 显式放行 / 幂等 / 热更新，共 6 项）。

主干「子代理模型调度」按这里读到的可用模型映射，不照抄别的 harness 的 alias。

### 会话上下文预算

- 当前 `~/.dsh/profiles/desktop/cordis.patch.yml` → `llm-pi-ai.providers.minimax-cn` 下 `MiniMax-M4` 声明 `contextWindow: 1000000` + `maxTokens: 262144`（旧的 `defaultContextWindow: 262144` / `defaultMaxTokens: 32768` 仅留在 2026-12-29 备份 `cordis.patch.yml.bak-1798536836376`）。
- 自动压缩阈值公式为 `min(0.8W, W−O−65536)`；按主干「预算三分之一」分界，何时原地换模型 vs 新起 worker 以当次会话实际生效的 `contextWindow` 与压缩阈值为准。
- 观测：会话规模看 `totalTokens`；`request/context` 事件记录当前生效的 `contextWindow`。

## 沙箱档位与提权

本节只记**观察到的结果**与 DSH 自述口径，**不写机制**。

### 观察（2026-12-06 自测，未留运行日志；代码基线 master `ad5ba1c5`）

| 被测命令 | `workspace-write` 档 | `danger-full-access` 档 | 相关源码行 |
|---|---|---|---|
| `cargo test`（`src-tauri`） | 4 条失败 | 同 4 条通过 | `fs_io::tests::document_save_preserves_setgid_or_fails_without_touching_target`（`src-tauri/src/fs_io.rs:4021`）、`fs_io::tests::trash_moves_entry_out_of_vault_and_reports_human_errors`（`src-tauri/src/fs_io.rs:5236`）、`harness::tools::tests::vault_move_and_delete_through_registry`（`src-tauri/src/harness/tools.rs:2380`）、`harness::subagents::tests::approval_wait_does_not_count_against_the_time_budget`（`src-tauri/src/harness/subagents.rs:3985`） |
| perf 夹具自测（`node --test scripts/perf/{memory,keypress-startup,isolation}.test.mjs`） | `scripts/perf/isolation.test.mjs` 失败于 `scripts/perf/memory.mjs:346` 的 `spawn EPERM` | 47 条全过 | `scripts/perf/memory.mjs:346` |

**机制未验证**：DSH 自述沙箱只管文件效果——`dsh-bash-sandbox/README.md:97`「File effects only — the mode vocabulary
claims only file effects」、`dsh-bash-sandbox/README.md:170`「Confinement covers file effects only … not a
general-purpose security sandbox」、`dsh-sandbox/README.md:12`「run a subprocess and everything it spawns under
a per-call file-access policy」。上表里 spawn 子进程、setgid 位、端口、AppleEvents 自动化各自为什么在
`workspace-write` 档下失败，**没有依据**，MUST NOT 写成已验证的机制；也 MUST NOT 声称某个档位必然拦截某类命令。

**未观察的项**：视觉门禁（`scripts/gate.sh visual` → `scripts/visual/run.sh`）与真机验收
（`node scripts/acceptance/run.mjs`）本批**没有**在两档下实测，因此本节不给它们的档位结论；需要时按下面的方式
单次提权，并把观察补进本节。端口口径（与沙箱无关的事实）：直接调 `scripts/visual/run.sh` 时缺省是 `4173`
（`scripts/visual/run.sh:24`），`LUMIR_VISUAL_PORT=4273` 只在经 `scripts/gate.sh visual` 时成立
（`scripts/gate.sh:155`）。

### DSH 的口径（读本机安装的包 README，DSH 0.4.1-alpha.1）

- 被拒时命令报拒绝标记 `[sandbox: file access denied under <mode> mode]`（`dsh-sandbox/README.md:66`）。
- 提权：对**同一次调用**用 `sandbox_permissions`（够用的最窄更宽档位）加一句 `justification` 重试一次；
  更宽档位需要审批，且**只对那一次调用生效**（`dsh-sandbox/README.md:66`）。`bash` 的
  `sandbox_permissions` 是对刚被拒的同一条命令的一次性重试；`run_code` 的 `sandbox_permissions` 覆盖该次
  完整程序执行。两者都不要求整个会话切档。
- 升权阶梯是闭表：`read-only` 可升到 `workspace-write` 或 `danger-full-access`，`workspace-write`
  **只能**升到 `danger-full-access`（`dsh-sandbox/README.md:99`）。
- 请求的档位无法强制执行时，调用以 `SANDBOX_UNAVAILABLE` 失败，不无约束运行（fail-closed，
  `dsh-sandbox/README.md:70`；同口径见 `dsh-bash-sandbox/README.md:12`）。
- 拒绝是从失败命令的 stderr 推断的：匹配的应用错误可能被误判成拒绝，保留尾部里漏掉的拒绝也可能被漏判
  （`dsh-bash-sandbox/README.md:171`）。所以「没看到拒绝标记」不等于「没被拦」，归因按观察到的失败形态记，
  不下机制结论。

### 操作口径

遇到拒绝标记时按上面的方式对**同一条命令**单次提权。审批被拒、或审批被禁用（自动拒绝）时停下，把限制报给
编排方，不换手段绕过（不换解释器、不改环境变量、不改脚本）。会话本身已是 `danger-full-access` 时不需要提权。

**升级成可核证据的路径**：本节观察目前**没有可 `ls` 的运行日志**（REVIEW.md「证据只在终端跑过，没落成文件或指针已失效」条：
写不出可 `ls` 的指针就等于没跑）。要在 `workspace-write` 与 `danger-full-access` 两档下各跑一次 `cargo test`（`src-tauri`）
与 perf 夹具自测，把输出落到 `.local/`（git 外）并在本节给出可 `ls` 的绝对路径，这一节的观察才升级成可核证据。
