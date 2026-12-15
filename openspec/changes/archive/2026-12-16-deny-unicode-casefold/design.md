# Design: deny-unicode-casefold

> 本文件写口径与取舍的依据。证据脚本与读数留在 `.local/probes/`（git 外），摘录如下。

## 1. 缺陷（复述探针结论）

`policy.rs` 的 `fold()` 是 NFC + `str::to_lowercase()`。`to_lowercase()` 是简单小写映射，`ς`、`ſ`、`µ`、`ß`、`ﬁ` 都保持原样，而 APFS 把它们与 `σ`、`s`、`μ`、`ss`、`fi` 视为同名。deny 写一侧、磁盘真名是另一侧时，`Policy::matches` 判 false，`vault_read` / `vault_list` / `vault_search` / `skill_load` 全部放行。报告：`.local/probes/2026-12-16-case-insensitive-deny.md`。

## 2. 口径选择：以 APFS 为准，用实测定

候选口径：

| 口径 | 结果 |
|---|---|
| 现状：NFC + `to_lowercase()` | 五类等价对全部漏 |
| NFKC + 完整 case folding | 会并全角 `Ａ`/`A` 等兼容等价字符；探针实测 APFS 不并它们 |
| NFD + 完整 case folding（canonical caseless matching） | 与 APFS 一致，见下 |

**ﬁ 与 fi**：探针在本机 APFS 上实测二者是同一个文件（`fi` 目录经 `ﬁ` 路径可访问），所以选完整折叠，不是「不并」。ß/ss 同理。NFKC 不需要：`ﬁ` 的并入来自 case folding 本身（CaseFolding.txt 的 F 类条目），不是兼容分解。

### 2.1 实现：不引入新 crate

标准库没有 case folding 接口。已有依赖 `unicode-normalization` 只做规范化。可选 crate（`caseless`、`unicode-casefold`）要么久未维护，要么再带一份 Unicode 表，而本仓只需要「与 APFS 一致」。结论：

`fold(text)` = ASCII 快路径；否则 NFD → 迭代「逐字符 `to_uppercase()` 再 `to_lowercase()`」到不动点（上限 4 轮，已知最长链 `ẞ`→`ß`→`ss` 要 2 轮）→ NFC。

- 逐字符而不是整串：整串 `to_lowercase()` 对 `Σ` 做词尾上下文判定（词尾得 `ς`），会让同一输入因所在位置不同折成不同结果。
- 先大写再小写：`ß`→`SS`→`ss`，`ς`→`Σ`→`σ`，`ſ`→`S`→`s`，`µ`→`Μ`→`μ`，`ﬁ`→`FI`→`fi`；覆盖 CaseFolding.txt 的 C / F 类。
- **`ı`（U+0131）例外**：大写是 `I`，若不特殊处理会并入 `i`。APFS 实测不并，所以保留原样。
- **收尾用 NFC 而不是 NFD**：等价关系完全相同（两侧过同一函数）。NFD 输出会让 `cafe*` 命中 `café`（分解后以 `cafe` 开头），改变既有 glob 语义，既有测试 `nfc_and_nfd_spellings_match_each_other` 判红。任务描述里的「NFD」指等价判定的规范化形式，输出形态选 NFC 以保持 `*` 与前缀按「用户看到的字」切分。

### 2.1.1 有意的第二路径：新旧折叠取并集（评审 r1 P1-1，lead 代裁方案 1）

NFC 收尾在 glob 下有一处比旧实现更松：`ß`/`ſ`/`ﬁ` 展开后的末字母与后随组合符被 NFC 重组（`ß\u{307}` → `sṡ`），`ß*` 折成 `ss*` 后不再是 `sṡq` 的前缀。四组反例：`ß*`/`ß\u{307}q.md`、`ſ*`/`ſ\u{301}x.md`、`ﬁ*`/`ﬁ\u{301}.md`、`**/ß*.md`/`a/ß\u{301}.md`，旧实现拒、单用新折叠放行。字面模式不受影响（评审对拍零放宽）。

处置：所有 deny / 受保护判定取「旧折叠命中 ∨ 新折叠命中」。旧折叠保留为 `fold_legacy`（NFC + `to_lowercase()`），`Pattern` 多存一份 `legacy_segments`。这是对「同一语义两处真源」的有意例外：
- 消费者：`Policy::matches`、`is_policy_file_or_ancestor`、`names_equivalent`，hidden 写闸（旧 `(?i)` 匹配器 `hidden_write_legacy` 与折叠匹配器取并集）。
- 例外：策略文件自豁免（`.lumir/permissions.json` 恒不命中）只按旧折叠判，因为豁免是放行方向，新折叠多认的写法不扩大豁免。
- 沙箱 `PatternView.segments` 仍是新折叠（Seatbelt 正则由内核按 APFS 口径匹配，见 §4）；祖先链枚举经 `Policy::matches`，自然取并集。
- 可删除条件：能证明新折叠在 glob 下 ⊇ 旧折叠（例如改为按分解形态做前缀判定，并通过对拍零放宽）。
- 测试：`legacy_fold_union_never_loosens_glob_denials`（四组反例，同时断言新折叠单独确实放行，保证用例有区分度）与 `union_matches_never_loosen_versus_legacy_fold`（固定种子随机对拍 6000 组含组合符 / 展开字符的模式与路径，旧折叠命中者并集必命中）。反向必红：删掉并集的旧路径后两条均 FAILED，恢复后绿。

### 2.2 与 APFS 的对拍

用 APFS 当 oracle（不信任表）：在 `/tmp` 下，对 U+0080..U+1FFFF 里全部有大小写 / 规范分解 / 兼容分解变体的码位（18560 个）逐个创建文件 `a<c>z`，对其每个变体（小写、大写、折叠结果、NFKC、NFD）用 `existsSync` 问 APFS 是否同名，与 `fold` 的等价判定比较。脚本思路同 `/tmp/apfsprobe2.js`（JS 里 `toUpperCase`/`toLowerCase`/`normalize` 与 Rust 实现同构，含 `ı` 例外）。

| 版本 | 少并（APFS 同名而 fold 不并） | 多并（fold 并而 APFS 不并） |
|---|---|---|
| NFD + 整串 `upper→lower`（无 `ı` 例外） | 0 | 2：`ı`≡`I`、`ı`≡`i` |
| 逐字符 + `ı` 例外（本方案） | 0 | 0 |

局限：对拍覆盖「单字符与其变体」，没有穷举多字符序列（如 `ss` 与 `ß` 靠 `fold(ß)="ss"` 这一变体覆盖）；Rust 与 Node 的 Unicode 版本可能略有差，Rust 侧单测列出五类 + `ẞ`/`Σ`。

## 3. 比较点清单（全仓 grep）

grep 范围：`src-tauri/src` 下 `to_lowercase` / `to_ascii_lowercase` / `eq_ignore_ascii_case` / `case_insensitive` / `.nfc()` / `.nfd()`。

| 位置 | 用途 | 处置 |
|---|---|---|
| `policy.rs` `fold`（`compile`、`Policy::matches`） | deny 模式与路径比较 | **改**：新折叠 |
| `policy.rs` `is_policy_file_or_ancestor` | `.lumir` 自保护 | **改**：用 `fold` |
| `harness/tools.rs` `cli_run` 提权路径的 `.lumir` 段判定（`eq_ignore_ascii_case(POLICY_DIR_REL)`） | 禁止提权写 `.lumir/` | **改**：`policy::names_equivalent` |
| `harness/tools.rs` 沙箱拒绝提示里的 `component_is`（`.lumir` / `.git`） | 决定提示是否指向 escalate | **改**：同上（`.git` 也走同一函数） |
| `harness/sandbox.rs` `glob_regex_tail`、`sandbox_spec.rs` | 把已折叠的段译成 Seatbelt 正则；字面 deny 用 `raw_segments` 写 `subpath` | 不改，见 §4 |
| `fs_io.rs` `hidden_write_matcher`（原 `ignore` crate `case_insensitive(true)`） | 写入口的 hidden 档名字判定（`.git`、`.DS_Store`、`.lumir-*`） | **改**：名字与路径先 `fold_name` 再比较，见 §5 |
| `fs_io.rs:1668`、`2462`、`2465` | 扩展名 / 附件 hash 后缀（`to_ascii_lowercase` / `eq_ignore_ascii_case`） | 不改：不是权限判定 |
| `link_graph.rs` 多处 `to_lowercase` | wikilink 名称解析 | 不改：非权限判定，口径由 wikilink-resolution spec 定 |
| `tools.rs:1600` `vault_search` 的 `query.to_lowercase()` | 内容子串搜索 | 不改：匹配内容不是路径；deny 过滤在结果上由 `entry_denied` 做 |
| `permissions.rs`、`command_rules.rs`、`llm.rs`、`anthropic.rs`、`web/*`、`url_title.rs`、`title.rs`、`attachment_naming.rs`、`commands.rs` | 命令名 / scheme / host / 报错文案 / 扩展名的 ASCII 归一 | 不改：与路径 deny 无关 |

所有 deny 闸（`rel_denied` / `path_denied` / `path_denied_if_inside` / `entry_denied` / `DenyFilter` / `sandbox_spec` 的枚举）最终都收口到 `Policy::matches`，改 `fold` 一处即覆盖。

## 4. 沙箱（Seatbelt）侧核查

结论：**Seatbelt 的 deny 没有受同类缺陷影响**；Rust 侧的缺口只影响「Rust 工具层」与「由 `Policy::matches` 枚举出的祖先链保护」，后者随本 change 修复。

实测（本机 macOS 27.2.1，`sandbox-exec -p` + `cat`；磁盘上只有 `ς/ſ/ss/µ/fi` 一侧的真名，deny 写另一侧）：

- `(deny file-read* (subpath "<dir>/σ"))` 读 `ς/x.md`：拒绝（`Operation not permitted`）。`s/ſ`、`μ/µ`、`ß/ss`、`ﬁ/fi` 同。
- `(deny file-read* (regex #"^<dir>/σ(/.*)?$"))` 同样拒绝五类；大写 `SS` 的正则也拒 `ss`。
- NFC 与 NFD 的正则与路径四种组合全部拒绝；对照组（deny 不相关路径）放行，说明拒绝来自规则而不是 `cat` 失败。
- 一致性测试 `glob_translation_agrees_with_policy_matches`（真实 `sandbox-exec` + 真实 `cli_run` 管线）追加 18 行：五类字面、通配（`σ*.md`、`**/ς*.md`、`ss*.md` 等）双向、NFC/NFD 叠加、`ı` 反例。新 `fold` 下全绿；旧 `fold` 下该测试判红，原因是 `Policy::matches` 返回 false 而沙箱拒绝，即「工具层放行、沙箱拒绝」的不一致，不是沙箱漏拒。

机制推断（未读内核源码，属经验推测）：Seatbelt 在 vnode 解析后的路径上按卷的名字等价关系匹配 subpath 与正则，因此不依赖我们喂进去的字符串形态。

通配 deny 的祖先链保护靠 `matched_entries`（用 `Policy::matches` 枚举盘上现有命中项）。`matches` 此前漏判等价名，保护链就少了这些条目；本 change 之后补齐。

## 5. hidden 档写入口（同类缺口，已并入本 change 修复）

发现过程：`fs_io.rs` 的 `hidden_write_matcher` 原用 `ignore` crate 的 `case_insensitive(true)`（底层 `(?i)`，只做简单折叠）。临时探针读数（修前）：`.DS_Store` / `.DS_STORE` 命中，`.DS_ſtore`（`ſ` 在 APFS 上等于 `s`）**不命中**；`.GİT` 不命中属正确（APFS 不视同）。lead 裁决并入本 change。

修法：名字清单经 `policy::fold_name`（即 `fold`）折叠后用大小写敏感匹配器编译，查询时路径同样先折叠（`build_matcher_folded` + `hidden_hit_for_write`），与 deny 同一口径、同一函数；分类 / 枚举的 `hidden_hit` 仍大小写敏感（呈现层，未改）。测试 `hidden_write_gate_follows_unicode_case_folding`：`.DS_ſtore`、`sub/.DS_ſtore`、`.GIT/config` 等命中，`.DS_Stor`、`.gıt` 不命中；反向必红：把实现换回 `case_insensitive(true)` 后该测试 FAILED（`.DS_ſtore`），恢复后绿。

## 6. 验证读数

- 反向必红（把 `fold` 临时换回 `nfc().to_lowercase()`）：`names_equivalent_uses_the_deny_fold`、`unicode_case_fold_pairs_match_in_both_directions`、`deny_covers_unicode_case_fold_equivalents`、`glob_translation_agrees_with_policy_matches` 4 条 FAILED；`unicode_case_fold_keeps_ascii_cjk_and_does_not_overmerge` 通过（正对照与反例，旧实现下本就成立）。恢复后 6 条全绿（`cargo test --lib` 过滤运行）。
- 其余读数（`validate --strict`、`gate quick`）见 proposal 节点 2 记录与交付报告。
