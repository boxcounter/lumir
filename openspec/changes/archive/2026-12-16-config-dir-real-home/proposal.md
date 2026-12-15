# Proposal: 配置目录保护并入系统账户库家目录

- Change ID: config-dir-real-home
- 日期: 2026-12-16
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **节点 1 裁决留痕**：节点 1（提案评审）由编排方（lead）代裁，依据 Alex 2026-12-15 的授权「可以。额度不设上限。」；
> 本改动纯收紧、不放宽任何权限。Alex 醒来后过目；不认可则整体回退（只新增一个受保护目录与测试，无数据迁移）。

## Why

`sandbox_spec::default_home_config_dir()` 用环境变量 `HOME` 拼 `$HOME/.config/lumir`。进程 `HOME` 被改写时
（评测运行器即如此），这个目录指向假家目录，用户真实的 `~/.config/lumir`（含全部 provider 的 `api_key`）不在沙箱 deny 里，
`cli_run` 与 vault 工具都可能读到。前序 change protect-lumir-config-read 的缺口 B 只覆盖了「XDG 指向别处」，没覆盖「HOME 被改写」。

## What Changes

1. `sandbox_config_dirs()` 的集合再并入 **系统账户数据库家目录** 下的 `.config/lumir`：新增 `account_home_config_dir()`，
   Unix（含 macOS）用 `getpwuid_r(getuid())` 取家目录；查询失败、家目录为空或非绝对路径、非 Unix 平台则跳过。
2. 集合规范化后与 `config_dir()` 解析结果、`HOME` 推导目录去重；沙箱 `prepare` 与 `policy::in_lumir_config_dir`（vault 工具）仍共用 `sandbox_config_dirs()`，不各算一份。
3. 测试经可注入的账户家目录 seam（`set_test_account_home_config_dir`，单测默认 `None`）运行，MUST NOT 读写真实 `~/.config/lumir`，也不查真实账户库。
4. harness spec 增量：新增 requirement 与场景。
5. **AI 入口**：无变化。lumir skill 运行环境节已写明「配置只能经 `settings_read` 读、配置目录对 `cli_run` 与 vault 工具不可读」，本 change 只扩大被保护的目录集合，模型可见的工具、参数与行为描述都不变，不需重新生成 `SKILL.md`；无新 capability，无需豁免条目。

## Non-goals

- 不 deny 整个 `$HOME/.config`；不改 `off` 档（仍无保护）；不改 `settings_read` / `settings_update`；不改 AGENTS.md，不放宽任何权限。
- 非 Unix 平台不处理（沙箱本身仅 macOS）。
- 不新增真机验收场景：真机无法改写账户库，行为由注入 seam 的单测钉住（场景 943 的既有路径不变）。

## Impact

- 影响的 specs：harness（ADDED 一条 requirement）。
- 影响的代码：`src-tauri/src/harness/sandbox_spec.rs`；测试 `src-tauri/src/harness/sandbox_escape_tests.rs`。
- 关联约束：REVIEW.md「测试污染真实环境」同族——测试不得读写真实 `~/.config/lumir`。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 config-dir-real-home（hash 随完工报告） |
| released | 否 | 本批不打包 |
| machine PASS | 见完工报告 | `GATE RESULT` 原文行 + 退出码随完工报告 |
| native PASS | 不适用 | 账户库无法在真机改写，由 seam 单测钉住 |
| archived | 否 | 待归档 |

## 节点 2 归档记录

机器 + 独立评审放行（五要件）：

1. 方案：节点 1 lead 代裁（纯收紧）。
2. 评审：r1 clean，建议 merge（绑 125fdc0c），`.local/reviews/config-dir-real-home-review-r1.md`；M1（真实 getpwuid_r 分支无测试执行，系 spec「测试不碰真实账户」的直接后果）与 N1/N2（测试写法一致性、panic 残留临时目录）lead 代裁接受不改。
3. tasks 全勾（4.3 即本记录）。
4. 门禁：125fdc0c 上 `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）` 退出码 0（SKIP 为 tsc-visual 本地依赖未装）；native PASS 不适用：模型可见行为不变，沙箱拒读已由场景 943 覆盖。
5. 规格对账见归档输出。

状态分列：implemented 125fdc0c；released 否：本批不打包；archived 见归档提交。
