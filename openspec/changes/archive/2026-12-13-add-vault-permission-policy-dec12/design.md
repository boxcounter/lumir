# Design: add-vault-permission-policy-dec12

## 1. 落地链（ADR 0011 的三环）

ADR 0011 的改动面横跨 harness、harness-subagents、cron、settings、keymap-commands 等 capability，living spec 里受影响的 requirement 有二十余条（清单见第 3 环 design 附表）。一次 change 做完，评审与回归都无法收口，因此拆成三环有序链，每一环合入后产品都处于一致、可用的状态：

| 环 | change | 交付 | 合入后的中间态 |
|---|---|---|---|
| 1 | `add-vault-permission-policy-dec12`（本 change） | 策略文件（`deny`）；deny 路径对 vault 工具与提示词装配不可见；`permissions_update` 工具 | 仍是旧三档与五层管线；`cli_run` 仍能读 deny 路径 |
| 2 | `add-cli-run-sandbox-dec12` | `cli_run` 进 Seatbelt：deny 不可读、其他 vault 默认不可见、策略文件只读；`grants`（只读授权） | 隐私保证成立（不变量 1、3）；审批仍走旧三档 |
| 3 | `replace-permission-modes-with-review-tiers-dec12` | 审查模型、三档新档位、必审命令规则、写边界与提权、无人值守语义；退役旧三档、黑名单绝对层、会话缓存、持久 allow 规则 | ADR 0011 全部落地 |

- 顺序由依赖决定：第 2 环的沙箱规则从第 1 环的策略文件生成；第 3 环的写边界与提权建立在第 2 环的沙箱上。
- 三环的 delta 互不 MODIFIED 对方新增的 requirement（后一环只 ADDED 新 requirement 或 MODIFIED 现行 living 里已有的 requirement），所以三环可以同时起草并通过 `validate`；归档仍按链序串行（`docs/process/openspec-workflow.md`「归档节奏」）。
- 三环一起送节点 1，Alex 一次裁决覆盖整条链。

## 2. 策略文件

### 2.1 位置与形态

- 路径：`<vault>/.lumir/permissions.json`。`.lumir/` 已是 vault 内目录（存子代理定义，`src-tauri/src/harness/agents.rs:180`）。
- 本环的完整形态：

```json
{
  "deny": ["finance/**", "people/", "**/*.secret.md"]
}
```

- 第 2、3 环各自追加字段（`grants`；`tier`、`commands`、`review_guidance`）。每一环只声明本环有消费者的字段（REVIEW.md「声明了却没有消费者」条）。

### 2.2 校验与失败处理

- 文件不存在：等于 `{"deny": []}`。
- 存在但 JSON 解析失败、顶层不是对象、出现未知键、`deny` 不是字符串数组、某条模式非法（以 `/` 开头、含 `..` 段、为空串）：**fail-closed**。该 vault 不能发起新的 harness 回合，面板错误行写明文件路径与第一处错误；文件修好后下一次发送即恢复。
- 未知键也按非法处理，理由：`"deyn"` 这类拼写错误若被静默忽略，等于静默解除全部隐私边界。
- 读取时机：每次判定都读最新文件（文件很小）。人手改文件或 `permissions_update` 写入后，下一次工具调用即生效，不需要重开会话。

### 2.3 匹配语义

- 模式相对 vault 根，`/` 分隔：`*` 匹配段内任意字符，`**` 跨段；以 `/` 结尾或不含通配且指向目录的条目覆盖整个子树。
- 匹配对象是 canonicalize 之后的 vault 相对路径，大小写不敏感（APFS 默认大小写折叠，`src-tauri/src/fs_io.rs:1006-1012` 已按此处理写侧）。符号链接按解析后的目标判定：vault 内一个链接指向 deny 路径，同样不可读。
- 匹配语义只有一个实现（`policy::Policy::matches(rel, is_dir)`）。所有调用点都经它，MUST NOT 各自实现匹配；路径折回 vault 相对串（canonicalize、符号链接、大小写、尚不存在的目标）只在 `policy::path_denied` / `rel_denied` / `entry_denied` 三个汇聚函数里做一次，调用点只选其一。

## 3. deny 的接入点

| 通道 | 接入方式 | 依据 |
|---|---|---|
| `vault_read` / `vault_patch`（含批准预览读全文） | 经 `fs_io::resolve_in_vault_for_agent`（agent 专用闸）。**先判词法 / 折平路径，再解析，再判真身**：① 解析之前，路径任一前缀命中 deny（含穿过 deny 文件的 `finance/q3.md/x`、穿过 deny 区里外链符号链接的 `finance/ext/x`）即返回 `fs_not_found`——真实解析会对这些形态报 ENOTDIR / 逃逸，错误码与「不存在」不同，等于按错误码枚举 deny 区里的文件名；② `resolve_in_vault` 之后对 canonicalize 的真身再判一次（符号链接、大小写）。命中一律返回 `fs_not_found`，与真不存在共用同一个构造函数（`fs_io::fs_not_found`），错误码、文案模板、参数键逐字节同形 | `src-tauri/src/fs_io.rs`（`resolve_in_vault_for_agent`）；`tools.rs`（`approval_preview` 与各工具入口） |
| `vault_create` / `vault_move` 目的地 | 经 `fs_io::gate_new_for_agent`：目标可能还不存在，已存在的前缀按 canonical 真身、其余段按词法拼接后判 deny；命中返回 `policy_denied_path`（「该路径受权限策略保护」），不区分目标是否已存在，且**在任何副作用之前**判定（`vault_create` 会自动补建父目录，闸放在补建之后就会在 deny 区域里建出目录）。deny 模式本身不保密（agent 可读策略文件），要保密的是 deny 区域里具体文件的存在与内容。`vault_move` 的目的地是一条新路径（已存在即 `fs_already_exists`），没有子树可检；移入后才被 deny 覆盖的条目照常允许（那只会让更多内容对 agent 不可见） | `src-tauri/src/fs_io.rs`（`gate_new_for_agent`） |
| `vault_move` 源、`vault_delete` | 先经 `resolve_in_vault_for_agent`（同第一行），再经 `fs_io::gate_subtree_for_agent`：目标是目录且**子树里有任一条目当前命中 deny** 时返回 `policy_denied_path`，不区分是哪一条。理由：deny 是按路径锚定的模式（`a/finance/`、`finance/q3.md`、`**/secret/`），移动祖先目录会把受保护内容搬出模式的锚点（`a` → `b` 之后 `b/finance/s.md` 不再被 `a/finance/` 覆盖，agent 随后即可读到，`full_access` / `vault_write` 档下移动不问人，批准卡也只显示 `a → b`）；删除祖先目录会把 agent 看不见的内容一并移入废纸篓。子树遍历不跟随符号链接目录，条目逐个经同一个 `entry_denied`（词法 + 符号链接真身）；读不出目录或策略一律按「有」处理。没有任何 deny 模式时不遍历。批准预览同样先判（不让人批准一件注定被拒的事） | `src-tauri/src/fs_io.rs`（`gate_subtree_for_agent`）；`src-tauri/src/policy.rs`（`subtree_has_denied`） |
| `vault_list` / `vault_search` | 在 `scan_workspace` 结果上过滤 deny 路径（目录命中则整棵子树不出现；符号链接条目按真身判） | `tools.rs`（`DenyFilter`） |
| AGENTS 三层中 vault 内的两层 | `read_vault_agents_md` 读前判 deny，命中按不存在（`exists:false`） | `context.rs` |
| skill 索引与 `skill_load` | vault skill 根下命中 deny 的 skill 不进索引；`skill_load` 改为 canonicalize + 根内判定 + deny 判定 | `context.rs`（`discover_skills`）；`tools.rs`（`load_skill_file`） |
| 子代理定义 | `<vault>/.lumir/agents/**` 命中 deny 的定义不进清单，执行期 `body()` 重读前再判一次 | `agents.rs` |
| 图片语义命名 | `attachment_naming::run_with_client` 入口判来源文件（笔记路径或图片路径）命中 deny 则返回 `skipped`，不发模型请求 | `src-tauri/src/attachment_naming.rs` |
| 编辑器上下文 | `send_preflight`（`harness_send` / `harness_steer` 共用）判当前文件命中 deny 时，整段上下文（路径与视口行范围）都不注入；输入区上方 chip 经 `harness_path_denied`（同一判据）显示「当前文件受权限策略保护，未注入」 | `src-tauri/src/harness.rs` |

**为什么闸不放进 `resolve_in_vault` / `resolve_new_in_vault` 本身**：这两个函数同时被用户自己的文件操作调用（编辑器打开 / 保存、文件树重命名 / 删除 / 新建等二十余处，`fs_io.rs`、`commands.rs`）。把 deny 判在它们里面，用户自己也打不开 deny 文件——而 deny 约束的是 **agent**（ADR 0011 不变量 1：「agent 的任何工具、任何子进程」），不是用户。因此 `resolve_in_vault` 保持不判 deny，harness 工具一律经 `fs_io` 里的 agent 专用闸（`resolve_in_vault_for_agent` / `gate_new_for_agent` / `gate_subtree_for_agent` / `gate_policy_file_for_agent`）；匹配语义仍只有 `policy::Policy::matches` 一处。

- 用户 vault 外的 `~/.agents/AGENTS.md`、user-wide skill、`<config_dir>/agents/**` 不在 deny 的作用范围内（deny 只描述 vault 内路径）。
- 摘录卡片：用户在 deny 文件里选中文字并显式摘录到对话，照常进入消息。这是用户本人的策展动作，不属于「agent 读取」。

## 4. 策略文件自保护

- 四件 vault 写类工具（`vault_patch` / `vault_create` / `vault_move` / `vault_delete`）以 `.lumir/permissions.json` 为目标或目的地时，经 `fs_io::gate_policy_file_for_agent` 返回 `policy_file_protected`，文案提示「请用 permissions_update 提出变更」。判定按 canonical 有效路径、大小写不敏感，因此指向它的符号链接、`.LUMIR/Permissions.json` 这类变体都命中；目标是它所在的 `.lumir` 目录时同样拒绝（移动或删除目录等于移动或删除策略文件）。读不受限，agent 可以 `vault_read` 它来回答「你能访问哪些地方」。
- `cli_run` 对它的写保护在第 2 环由沙箱提供。本环期间，被分类为写且目标在 vault 内的 `cli_run` 已由既有重定向层改道 vault 工具（`openspec/specs/harness/spec.md`「cli_run 命令分类与 vault 写重定向」），分类不出写目标的脚本仍可能写到它，作为本环的已知缺口写进 Non-goals 的「隐私保证在第 2 环合入后成立」。

## 5. `permissions_update` 工具

### 5.1 入参

```json
{
  "add_deny": ["finance/**"],
  "remove_deny": [],
  "reason": "用户要求不再读取财务目录"
}
```

- `add_deny` / `remove_deny` 至少一项非空；模式按 2.3 校验；`remove_deny` 里不在现行列表中的条目报错，不静默忽略。
- `reason` 必填，与 `cli_run` 的 `purpose` 同类：模型自述，是阅读辅助不是判据。

### 5.2 判定与批准

- 在现行五层管线里，本工具位于「危险黑名单」同层：任何档都进入人的批准闸，allow 规则与会话缓存都 MUST NOT 放行它；用户 deny 规则仍优先（命中即拒绝）。
- 批准卡：标题「修改权限策略」；逐条一行列出变更与效果，例如「新增 deny：`finance/**`（当前匹配 12 个文件）」「移除 deny：`people/`（移除后 3 个文件将对 agent 可见）」；下方是 `reason`。匹配数为 0 的新增条目附提示「当前没有匹配的文件，请确认拼写」。
- 批准卡没有「本会话不再问」「以后都允许」次级动作。
- 采纳：Lumir 进程以「读—改—写 + 临时文件原子替换」写入策略文件；写入前再读一次文件，若与生成批准卡时的内容不同则放弃写入并回送 `policy_changed_concurrently`，让模型重新提出。拒绝：理由回送模型，文件不变。

### 5.3 注册面

- 只在交互发送路径注册。cron 交接与子运行 MUST NOT 获得它（与三件调度工具同口径，`openspec/specs/harness/spec.md`「工具循环」）。
- ADR 0007 Decision 7 修订为「9 + 1 + 3 + 1」：第四类「策略工具」不操作 vault 内容，只经本工具定义的通道改写 harness 的权限配置。

## 6. 验证

- 单测：`policy::Policy::matches` 的匹配表（通配、子树、大小写变体、符号链接指向 deny 目标）；每个接入点一条「deny 命中 → 与不存在同形态」的用例；`vault_list` / `vault_search` 结果过滤；四处裸读；策略文件非法的 fail-closed；`permissions_update` 的校验、并发写冲突与原子写。
- 真机验收场景（合成 vault `/tmp/lumir-m102-acceptance`）：deny 一个目录后让模型读其中文件，回送不存在、面板无内容泄露；经对话请求新增 deny，批准卡出现且要素齐全，采纳后文件内容改变、下一次读取即被拦。
- 回扫既有验收场景：本环不改既有闸语义（只新增），预计无过期期望；仍逐条核对 `vault_list` / `vault_search` 相关场景的结果数断言。
