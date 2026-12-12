# Proposal: cli_run 进 macOS Seatbelt 沙箱——deny 不可读、vault 之间默认不可见、只读授权

- Change ID: add-cli-run-sandbox-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> ADR 0011 落地链第 2 环，前一环 `add-vault-permission-policy-dec12`（链的总览见该 change 的 design 第 1 节）。

## Why

- [ADR 0011](../../../docs/adr/0011-harness-sandbox-and-auto-review.md) 不变量 1：deny 路径对 agent 的任何子进程都不可读；Decision 第 4 节：所有 `cli_run` 子进程在 Seatbelt 里跑，vault 之间默认互不可见（Alex 2026-12-12 采纳）。
- 第 1 环只拦住了 Lumir 进程内的通道。`cli_run` 继承应用的完整权限，`cat finance/q3.md` 或 `cat <另一个 vault>/x.md` 照样能读（`src-tauri/src/harness/tools.rs:1553-1591`）。
- `cli_run` 只有一个 spawn 点（`tools.rs:1553`），改为经系统自带的 `/usr/bin/sandbox-exec` 启动即可覆盖整棵子进程树。ADR 0011 已排除第三方沙箱运行时库，Codex 的 Seatbelt 基础策略（Apache-2.0）作为底稿。

## What Changes

每条对应 `specs/harness/spec.md` 增量中的一个 requirement：

1. **cli_run 沙箱**（ADDED「cli_run 沙箱」）：每次 `cli_run` 由当前 vault 的策略文件生成一份 Seatbelt 规则并经 `sandbox-exec` 启动。本环的规则只做三件事：
   - 拒绝读取：当前 vault 的 deny 路径；其他已登记 vault 的根目录（除非被授权）；被授权 vault 自己的 deny 路径。
   - 拒绝写入：当前 vault 与被授权 vault 的 `.lumir/` 目录（保护策略文件）。
   - 拦截「委托不在沙箱里的程序代为执行」的通道（具体规则由探针确定，见 design 第 4 节）。
   其余一律放行：网络、vault 外路径的读写。写边界在第 3 环随新档位收紧。
2. **沙箱不可用时 fail-closed**（同上 requirement）：`sandbox-exec` 不存在、规则生成失败、或运行在 macOS 以外的平台时，`cli_run` 返回 `cli_sandbox_unavailable` 且不执行命令。
3. **只读授权 `grants`**（ADDED「跨 vault 只读授权」）：策略文件新增 `grants` 字段，列出 vault 外的绝对路径并标 `read`；被授权的其他 vault 对本 vault 的 `cli_run` 可读，但该 vault 自己的 deny 仍然生效（不变量 3）。`write` 授权在第 3 环加入。
4. **`permissions_update` 支持授权**（ADDED「策略变更工具的授权操作」）：新增 `add_grant` / `remove_grant` 操作；批准卡写明绝对路径、`read`、是否指向已登记的 vault，以及该 vault 自己有几条 deny 仍然生效。

## Non-goals

- 不改审批流程：仍是旧三档与五层管线。沙箱只是在命令真正执行时再加一道 OS 层约束。
- 不限制网络（ADR 0011：第一期 `cli_run` 始终能联网）。
- 不限制 vault 外的写入（第 3 环）。
- 不让 vault 工具跨 vault：`vault_*` 第一期仍只作用于当前 vault，跨 vault 访问经沙箱内的 `cli_run`。
- 不支持 macOS 以外的平台：这些平台上 `cli_run` 不可用（fail-closed），直到有对应的沙箱实现。

## Alex 裁决点

| # | 裁决点 | 选项 | 起草倾向 |
|---|---|---|---|
| 1 | 沙箱建不起来时的处理 | A. `cli_run` 拒绝执行（fail-closed）；B. 交给审查模型，批准后无沙箱执行 | A。ADR 0011 Decision 第 4 节写的是 B（「命令走审查模型」），但 B 会让审查模型的批准解除 deny，和不变量 1「审查模型的批准 MUST NOT 解除 deny」冲突；本 change 按不变量 1 执行 A，并把这处冲突作为 ADR 勘误提请确认 |
| 2 | 「委托执行」拦截做不干净时 | A. 本环照常合入，在 ADR 0011 与面板说明里如实写「隐私保证有缺口：可经 xx 通道绕过」；B. 停下回到 Alex 重议 | B。这是隐私保证的核心前提，做不干净意味着 ADR 的不变量 1 不成立，需要你重新决定取舍 |

## Impact

- 影响的 specs：`harness`（ADDED 3）。
- 影响的代码：`src-tauri/src/harness/tools.rs` 的 spawn 点；新增沙箱规则生成模块（含按许可证要求保留署名的 Codex 基础策略）；`policy` 模块读 `grants`；`permissions_update` 扩展；vault 注册表（取其他 vault 的根）。
- 关联约束：ADR 0011 不变量 1–3；仓库根需新增 `NOTICE`（Apache-2.0 的署名要求）。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔commit hash；已合并写 merge hash〕 |
| released | 否 | 〔版本号 + release index；本批不打包写原因〕 |
| machine PASS | 否 | 〔GATE RESULT 原文行 + 退出码〕 |
| native PASS | 否 | 〔场景 id + .local/acceptance/... 的 status.txt〕 |
| archived | 否：待归档 | 〔归档提交 hash + --archived PASS 读数〕 |
