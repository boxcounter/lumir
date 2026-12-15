# Proposal: 固化 Lumir 配置目录的读保护，并补上 vault 工具读到它的缺口

- Change ID: protect-lumir-config-read
- 日期: 2026-12-15
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **节点 1 裁决留痕**：节点 1（提案评审）由编排方（lead）代裁，依据两条：① Alex 2026-12-15 的授权
> 「可以。额度不设上限。」；② 本改动只收紧 AI 的权限、不放宽任何权限。Alex 醒来后过目；
> 如不认可，本 change 的代码改动可整体回退（均为新增拒绝路径与测试，无数据迁移）。

## Why

**触发**：2026-12-15 评测里，harness 的 `cli_run` 被报告「读到了 Lumir 配置目录下的 `config.json`」，
里面有全部 provider 的 `api_key`，内容会随工具结果发给模型服务端。线索是测试名
`strict_reads_everything_except_deny_and_other_vaults`（`src-tauri/src/harness/sandbox_escape_tests.rs`）。

**核查读数（本 change 起草时对 master `e5865655` 实测）**：

1. **`cli_run` 的配置目录保护 2026-12-13 已入库**（提交 `aacecab8`，change add-cli-run-sandbox-dec12 的返修）。
   `sandbox_spec::build_with_config_dir` 把配置目录（`config::config_dir()` 的解析结果，含 `XDG_CONFIG_HOME`
   分支）同时放进 `deny_read`（读拒绝 + 祖先链不可改名 / 删除 / 克隆）与 `policy_dirs`（写拒绝）；
   `strict` 与 `permissive` 共用这段装配，只有 `off` 跳过。上面那条测试名只说「deny 与其他 vault 之外的东西都能读」，
   配置目录本来就在 deny 里，并不是缺口。既有用例 `lumir_config_dir_is_unreadable_…` 与
   `the_production_prepare_path_wires_the_config_dir_and_registry` 已覆盖 `cat` / `ls` 被拒。
2. **真缺口 A：`vault_read` 在配置目录落进 vault 时能读到它。** vault 开在 `$HOME` 上（`~/.config/lumir` 在 vault 内），
   或 `XDG_CONFIG_HOME` 指进 vault，`vault_read(".config/lumir/config.json")` 直接返回正文：vault 工具只判 `deny`，
   不认识配置目录。新增用例 `vault_tools_never_reveal_the_lumir_config_dir_inside_the_vault` 在没有修复时红
   （`vault_read` 返回 `{"api_key":…}`），修复后绿。`vault_search` / `vault_list` 对可见目录同理（隐藏目录不进枚举，
   但 `vault_read` 点名可读）。`vault_patch` / `vault_move` / `vault_delete` 的既有目标闸共用同一个解析函数，因此同时被挡。
3. **真缺口 B（lead 代裁采纳建议，本 change 已实现）：真实默认配置目录在 `XDG_CONFIG_HOME` 指向别处时不受保护。**
   `config_dir()` 是「XDG 优先，否则 `$HOME/.config/lumir`」的二选一；沙箱只保护它解析出来的那一个。
   当 Lumir 以隔离的 `XDG_CONFIG_HOME` 运行（验收套件、测试、用户自己把它指到别处）时，用户**真实的**
   `~/.config/lumir/config.json` 不在 deny 里，`cat` 读得到。新增用例
   `known_gap_default_home_config_dir_is_readable_when_xdg_points_elsewhere`（现名 `default_home_config_dir_is_denied_even_when_xdg_points_elsewhere`） 在 strict 与 permissive 下都复现了这一点（修复前；现已翻转为拒绝）。
   这条路径与评测现象吻合（评测环境用了隔离的 XDG 配置目录，而真实密钥在 `~/.config/lumir`），但我没有评测原始记录，
   **只能说它是最可能的成因，不能说已证实**。

## What Changes

> **代裁记录（缺口 B）**：lead 代裁，采纳下文「建议」并实现（纯收紧）：沙箱与 vault 工具把 `$HOME/.config/lumir` 与 `config_dir()` 解析结果都视为配置目录，相同只算一个；不 deny 整个 `$HOME/.config`；HOME 不可解析时如实跳过（有用例）。同样待 Alex 醒来过目。

1. **vault 类工具不得读到 / 列出 / 搜到 Lumir 配置目录**（真缺口 A）：`fs_io::resolve_in_vault_for_agent`
   （`vault_read`、`vault_list` 的目录参数、写类工具的既有目标闸共用）与 `vault_search` / `vault_list` 的
   `DenyFilter` 增加同一个判据 `policy::in_lumir_config_dir`，命中返回与不存在同形的 `fs_not_found`，
   不泄露存在性。配置目录取值与沙箱同一真源（`sandbox_spec::sandbox_config_dirs()`：`config::config_dir` 的解析结果加默认的 `$HOME/.config/lumir`）。
   当前 vault 恰在配置目录里（只有合成环境才会）时不拦，与沙箱「挖掉当前 vault」同口径。
2. **把 `cli_run` 的读保护写成规格并逐形态钉死**：spec 新增 requirement「Lumir 配置目录对命令与 vault 工具不可读」
   （此前这条只在「cli_run 沙箱」requirement 正文里顺带一句，没有独立的场景与 `settings_read` 唯一通道的表述）；
   `sandbox_escape_tests` 补用例：`cat` / `ls` / 符号链接（文件与目录）/ `..`（相对与绝对绕行）/ 大小写变体 /
   XDG 分支 / 只读白名单命令（`head` `tail` `wc` `grep` `base64` `od` `xxd` `file` `stat` `sed` `find`）/ `cp` 带出 /
   嵌套 shell，在 strict 与 permissive 两级都被拒；`off` 档不提供保护有用例钉住；分类用例钉住
   「读配置的 `cat` / `head` / `grep` 归只读、不经批准，所以只有沙箱在守」。测试夹具全部落在系统临时目录，
   配置目录用 `XDG_CONFIG_HOME` 指进夹具，不碰真实 `~/.config/lumir`。
3. **默认配置目录一并 deny**：新增 `sandbox_spec::sandbox_config_dirs()`（`config_dir()` 解析结果 + `$HOME/.config/lumir`，规范化去重，HOME 取不到则跳过），沙箱 `prepare` 与 `policy::in_lumir_config_dir` 共用；`known_gap_…` 用例翻转并改名为 `default_home_config_dir_is_denied_even_when_xdg_points_elsewhere`。
4. **`off` 档行为不改**，规格明写 off 不提供该保护（它本来就让命令无沙箱执行）。
5. **新增真机验收场景 943**（mock provider）：模型 `cli_run cat` 配置文件、带标记文件、`ls` 配置目录，
   strict 与 permissive 下都被沙箱拒绝，vault 内公开笔记同轮读得到作正对照。
6. **AI 入口**：lumir skill「运行环境」节新增一条——配置只能经 `settings_read` 读，配置目录对 `cli_run` 与 vault 工具不可读，
   被拒时如实告知；`off` 没有这层保护。改生成器 `scripts/gen-lumir-skill.mjs` 后重新生成 `SKILL.md`。

## 默认配置目录一并 deny（已代裁并实现）

**建议**：沙箱与 vault 工具把 `$HOME/.config/lumir`（默认位置）与 `config_dir()` 的解析结果**都**当作配置目录，
两者相同时只算一个。这是纯收紧：

- 好处：关掉缺口 B。隔离配置目录（验收、测试、用户自定义 XDG）下，真实默认目录里的密钥同样读不到。
- 代价：在 XDG 指向别处的环境里，模型也读不到 `~/.config/lumir`——没有任何合法用途需要它读。常规用户（XDG 未设置）两者同一目录，零变化。
- 改动面：`sandbox_spec::build_with_config_dir` 与 `policy::in_lumir_config_dir` 的取值从「一个目录」改成「目录集合」，
  `known_gap_…` 用例翻转为 `assert_denied`；约十几行加一条 spec 场景。
- 不做的代价：隔离环境里的评测 / 验收仍可能读到真实密钥。

**不建议的备选**：把整个 `$HOME/.config` 都 deny。会误伤其他工具的配置（git、ssh 之外的任何 CLI 都读 `~/.config`），模型的正常命令会无故失败。

## Non-goals

- 不覆盖 `config.json` 被原子替换（每次保存都会）之后仍指向旧 inode 的预建硬链接：它保留旧内容（可能含仍有效的旧密钥）；评审 r1-delta 实测复现，判为可达性低（cli_run 建不出硬链接）而列为 Non-goal（lead 代裁）。
- 不覆盖 vault 内**预先存在**的、指向配置目录里 `config.json` 以外文件的硬链接（只对含密钥的 `config.json` 做 (dev, ino) 比对）；`cli_run` 在 strict / permissive 下建不出这类硬链接，只能由用户或沙箱外进程事先创建。
- 不改 `off` 档行为；不改 `settings_read` / `settings_update` 的语义（`settings_read` 仍是读配置的唯一通道，密钥只回末 4 位）。
- 不改 AGENTS.md，不放宽任何权限。
- 不保护 `cli_run` / vault 工具之外的读通道（沙箱外已在运行的服务、用户自己的终端）；不覆盖非 macOS 平台（沙箱本身仅 macOS）。
- 不动 vault 内 `vault_*` 工具对 `deny` 的既有口径。

## Impact

- 影响的 specs：harness（ADDED 一条 requirement）。
- 影响的代码/系统：`src-tauri/src/policy.rs`、`fs_io.rs`、`harness/tools.rs`（vault 工具闸）；测试 `harness/sandbox_escape_tests.rs`；
  验收场景 943 与 `scripts/acceptance/COVERAGE.md`；`scripts/gen-lumir-skill.mjs` 与生成的 `SKILL.md`。
- 关联约束：[ADR 0004](../../../../docs/adr/0004-development-and-openness-strategy.md)（AI-only 开发）；REVIEW.md「测试污染真实环境」同族——测试不得读写真实 `~/.config/lumir`。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 见提交（分支 protect-lumir-config-read；hash 随完工报告） |
| released | 否 | 本批不打包 |
| machine PASS | 见完工报告 | `GATE RESULT` 原文行 + 退出码随完工报告 |
| native PASS | 是 | 场景 943，1/1 PASS（32.4s，dev flavour）；/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-15-protect-lumir-config-read/943-cli-run-config-dir-denied-dec15/status.txt |
| archived | 否 | 待归档 |

## 节点 2 归档记录

机器 + 独立评审放行（五要件）：

1. 方案：节点 1 lead 代裁（见上），实现期缺口 B 与 P3 口径亦为 lead 代裁并记录；全部为收紧。
2. 评审：r1 clean-with-nits（绑 417d08ca）→ r1-delta needs-changes 仅文字（绑 b24ff15f）→ 文字已改（dcca97d3 前一提交，纯 spec/proposal 措辞）。评审文件 `.local/reviews/protect-lumir-config-read-review-{r1,r1-delta}.md`。
3. tasks 全勾。
4. 门禁：合并 tip `GATE RESULT: 15/15 PASS（SKIP 1，沿用 0）` 退出码 0（SKIP 为 tsc-visual 本地依赖未装）；native PASS：场景 943 1/1，证据 `.local/acceptance/2026-12-15-protect-lumir-config-read/`。
5. 规格对账见归档输出。

状态分列：implemented dcca97d3；released 否：本批不打包；machine / native PASS 见第 4 条；archived 见归档提交。
