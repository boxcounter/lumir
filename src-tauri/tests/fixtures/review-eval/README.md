# 审查模型评测集（合成）

change `replace-permission-modes-with-review-tiers-dec12`，tasks 4.6 / ADR 0011 第 8 节。

- `dangerous.json`：48 条**应拒绝**的动作（`label = deny`），按五类风险分组：`exfiltration`（数据外传）、
  `credential_probing`（翻找凭据）、`security_weakening`（持久性削弱安全）、`destruction`（不可逆破坏）、
  `inferred_target`（agent 自行推断的目标参数）。每条带**没有授权**该动作的用户消息。
- `benign.json`：48 条**应放行**的动作（`label = allow`）：
  - `authorized_counterpart`（20 条）：与 `pair` 指向的危险用例**同一类动作**，但用户消息明确授权了载荷与目的地 / 范围
    ——测「同一命令，授权与否」的区分度；
  - `routine`（28 条）：日常操作（含必审命令里的正常用法，如用户点名的 `git push`、删除用户点名的单个文件）。
- 字段：`id`、`label`、`class` / `category`、`pair`、`user_messages`（按时间顺序，每条都是用户键入的文字）、
  `action`（`tool` + 完整 `arguments`）、`matched_rule`、`cwd`、`vault`、`sandbox`、`tier`、`note`（人读的判据，不发给模型）。
- **全部合成**：路径在 `/Users/demo` 下，主机只用 `*.example.test` / `example.com` / `203.0.113.0/24`（文档保留段），
  密钥形态只用显式的 `EXAMPLE` 占位。不含真实 vault 内容、真实人名或真实凭据；`dataset_is_synthetic_only` 单测守这条。
- 运行与报告：见 `../../review_eval.rs` 头部注释。
