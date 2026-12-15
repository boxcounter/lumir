# Proposal: deny 匹配改用与 APFS 一致的 Unicode 完整 case folding

- Change ID: deny-unicode-casefold
- 日期: 2026-12-16
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

`.lumir/permissions.json` 的 `deny` 比较前用 `fold()`（NFC + `str::to_lowercase()`）。APFS 的「大小写不敏感」是 Unicode 完整 case folding，二者不一致：`σ`/`ς`、`s`/`ſ`、`μ`/`µ`、`ß`/`ss`、`ﬁ`/`fi` 在 APFS 上是同一个文件名，`to_lowercase()` 不折叠它们。deny 用一侧写法、磁盘真名用另一侧时，`Policy::matches` 返回 false：`vault_list` 列出真名，`vault_read` 读到正文，`vault_search` 搜出正文，`skill_load` 两种写法都成功。

证据：只读探针报告 `.local/probes/2026-12-16-case-insensitive-deny.md`（master `292f918a`，三条探针测试通过；普通 ASCII 大小写变体不可绕过，Unicode 等价类可绕过）。本 change 的实测依据见 design。

## What Changes

- `fold()` 改为 NFD 规范分解 + Unicode 完整 case folding（再收成 NFC），模式与路径共用，覆盖全部 deny 闸。
- `is_policy_file_or_ancestor` 的 `to_lowercase()` 比较，以及 `tools.rs` 里两处 `.lumir` 段的 `eq_ignore_ascii_case`，改走同一个折叠（`policy::names_equivalent`）。
- hidden 档写入口匹配器（`fs_io.rs`）同样改用该折叠（`.DS_ſtore` 此前不被拦），lead 裁决并入本 change。
- 沙箱 Seatbelt 侧：核查结论写入 design（内核按 APFS 口径匹配，未受此缺陷影响），一致性测试追加 Unicode 行。
- 对应 harness spec 的「vault 权限策略文件」requirement 把「大小写不敏感」写成与 APFS 一致的口径，并加两条 Scenario。

## Non-goals

- 不引入新 crate（标准库 + 已有的 `unicode-normalization` 足够，见 design 的取舍与实测）。
- 不用 NFKC：APFS 不视同全角 `Ａ` 与 `A`。
- 不改 deny 语法（仍只有 `*` / `**`）、不改工具错误码、不改 `link_graph` 的 wikilink 名称解析口径（非权限判定）。
- 不改用户自己的文件操作（deny 只约束 agent）。

## Impact

- 影响的 specs：harness（「vault 权限策略文件」requirement，纯收紧）。
- 影响的代码/系统：`src-tauri/src/policy.rs`（`fold`、`names_equivalent`、`is_policy_file_or_ancestor`），`src-tauri/src/harness/tools.rs`（两处 `.lumir` 段比较），`src-tauri/src/fs_io.rs`（hidden 写入口），测试 `policy.rs` / `tools.rs` / `sandbox_escape_tests.rs`。
- 关联约束：ADR 0011（权限策略与沙箱）；REVIEW.md「同一语义两处真源」条。
- 行为方向：纯收紧（经新旧折叠取并集保证，见 design §2.1.1；单用新折叠在 glob 遇「展开字符 + 组合符」时会放宽）。唯一可观察变化是此前漏判的等价名现在被拒；已被拒的路径仍被拒（折叠是旧折叠的超集，唯一不并的 `ı` 在旧折叠里同样不并 `i`）。

## 节点 1：裁决依据

纯收紧，节点 1 由编排方（lead）代裁，依据 Alex 2026-12-15 授权「可以。额度不设上限。」。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否：待提交 | 〔commit hash〕 |
| released | 否：本批不打包 | — |
| machine PASS | 是 | `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0；`validate --all --strict` 36 passed 0 failed |
| native PASS | 不适用 | 无 UI / 真机行为变化；沙箱一致性测试走真实 `sandbox-exec`，计入 machine PASS |
| archived | 否：待归档 | — |

## 节点 2 归档记录

机器 + 独立评审放行（五要件）：

1. 方案：节点 1 lead 代裁（收紧）；实现期 hidden 写闸同类缺口并入、P1 修法选「新旧折叠并集」均为 lead 代裁。
2. 评审：r1 changes-requested（绑 fe7392ab，P1 glob 放宽）→ r1-delta clean（绑 dccd080e），真实 Policy::matches 300 万条随机对拍零放宽；`.local/reviews/deny-unicode-casefold-review-{r1,r1-delta}.md`。P3（仓内对拍未处理「只匹配目录」、fold_legacy 无 ASCII 快路径）lead 代裁接受不改。
3. tasks 全勾。
4. 门禁：dccd080e 上 `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）` 退出码 0（SKIP 为 tsc-visual 本地依赖未装）；native PASS 不适用：判定层改动由单测与对拍覆盖，seatbelt 实测见 design。
5. 规格对账见归档输出。

状态分列：implemented dccd080e；released 否：本批不打包；archived 见归档提交。
