# Design: add-cli-run-sandbox-dec12

## 1. 启动方式

- `tools.rs:1553` 的 `Command::new(&input.command)` 改为 `Command::new("/usr/bin/sandbox-exec")`，参数依次为 `-p <规则文本>`、若干 `-D<键>=<值>`、`--`、原 `command` 与 `args`。`current_dir`、`PWD`、环境变量清理、登录 shell PATH 注入、进程组与 60 秒整体超时全部保持不变（`tools.rs:1558-1591`、`:1402-1407`）。
- 取登录 shell PATH 的辅助调用（`tools.rs:1454-1464`）不受模型控制，留在沙箱外。
- 沙箱后端是一个端口：macOS 适配为 Seatbelt；其他平台适配为「不可用」（`cli_sandbox_unavailable`）。测试构建另有一个只在 `cfg(test)` 下存在的直通适配，供与沙箱无关的既有 `cli_run` 单测在 Linux CI 上运行；release 构建 MUST NOT 含它（单测断言该适配在非测试构建里不可达）。

## 2. 规则生成（宽松级别）

本环实现「宽松」级别，规则以「默认放行」为底，只加拒绝项：

```scheme
(version 1)
(allow default)
; 1. 当前 vault 的 deny
(deny file-read* (subpath (param "DENY_0")) (regex #"^/vault/root/[^/]*\.secret\.md$"))
; 2. 其他已登记、未授权的 vault 根
(deny file-read* (subpath (param "OTHER_VAULT_0")))
; 3. 被授权 vault 自己的 deny
(deny file-read* (subpath (param "GRANTED_DENY_0")))
; 3b. deny 路径的各级祖先目录（一直到 /）不可改名、不可删除（防「移动祖先目录」绕过，第 1 环评审 r1 P1-1 的同类缺口）
(deny file-write-unlink file-write-rename? (literal (param "DENY_ANCESTOR_0")))
; 4. 策略目录只读
(deny file-write* (subpath (param "POLICY_DIR_0")))
; 5. 委托执行通道（以探针结论为准，见第 4 节）
(deny appleevent-send)
```

- 祖先目录保护的确切操作名（rename / unlink 在 SBPL 里的写法）实现时以实测为准，并补「`mv` 祖先目录」与「`rm -r` 祖先目录」两条逃逸用例。
- 以上只是示意，确切写法以探针为准：Seatbelt 规则语言没有官方文档，「后写的规则是否覆盖先写的」「regex 是否支持大小写不敏感」「`subpath` 是否在解析符号链接后匹配」都要实测（第 4 节探针 P1–P3）。
- 路径经 `-D` 参数传入，不拼进规则文本，避免路径里的引号或括号改变规则结构。
- 第 3 环加入「严格」级别（「默认拒绝」底座，以 Codex 的 `seatbelt_base_policy.sbpl` 为底稿）并改为缺省；本环的规则届时作为「宽松」级别继续使用。级别与审批档位相互独立（ADR 0011 第 4、5 节）。

### 2.1 实现期实测（2026-12-12，落在 `src-tauri/src/harness/sandbox.rs` / `sandbox_spec.rs`）

- **祖先目录保护的操作名**：改名 / 删除的**源端**由 `file-write-unlink` 管（`mv a b` 对 `a` 触发它；`rmdir` / `rm -r` 同），目的端由 `file-write-create` 管，所以只需拒绝源端。规则：对每条 deny 路径的 `subpath`（含子树里的每一项，防「把子树里的文件搬出来」）与 `deny 路径 → /` 的每一级祖先（含 vault 根、含 `/` 本身，literal，去重）各一条 `(deny file-write-unlink …)`；其他已登记 vault 的根、被授权 vault 的 deny 路径、通配命中项、通配模式的 vault 根与策略目录也各自带到 `/` 的祖先链。**为什么到 `/`（lead 裁定，2026-12-13）**：规则按路径生成，同一次命令里 `mv ~/Documents ~/Docs2 && cat ~/Docs2/<vault>/finance/q3.md` 会让旧路径的规则失配；vault 的父目录、更高层目录、其他 vault 的祖先都是同类通道。代价：这些目录不能被 `cli_run` 改名 / 删除（里面的内容照常读写），实测 git、python 写临时文件、vault 内新建 / 改名 / 删除普通文件、祖先目录的兄弟项的改名 / 新建都不受影响（`common_toolchains_and_plain_file_operations_keep_working…`）。
- **deny 展开**：策略里无通配符的条目按真实路径（保留原文大小写）写 `subpath`；带通配符的条目译成 Seatbelt 正则，根路径经 `(regex-quote (param …))` 取自参数，不拼进规则文本；`*` → `[^/]*`、`**` 段 → `(/[^/]+)*`、命中即覆盖子树（`(/.*)?$`）。正则只用反斜杠转义，不含 `(?i)`（路径过滤本身大小写不敏感）。只匹配目录的模式（尾 `/`）无法在路径正则里区分文件与目录，同名文件按「更私密」多拒（由 `dir_only_pattern_over_blocks…` 钉住）。翻译与 `Policy::matches` 的一致性由 `glob_translation_agrees_with_policy_matches` 逐行对账（35 行，少拒即红）。
- **通配命中项的祖先链**：装配时枚举 vault（不跟随符号链接、命中目录不下探、上限 30 万条，超出或读不了目录按失败处理）找出盘上现有的命中项，给它们的祖先加链保护；之后新建的命中项由正则覆盖（读被拒、改名被拒）。
- **策略文件例外**：`Policy::matches` 对 `.lumir/permissions.json` 恒为 false（读取不受限），所以当前 vault 的每条 deny 都用 `require-not (subpath 策略文件)` 挖出它。
- **克隆（clonefile）**：Seatbelt 对目录克隆只检查**源目录本身**，克隆 vault 根或其他 vault 的父目录会把整棵子树带到规则覆盖不到的新路径下（评审 review-b-r1 P1-1，python ctypes 一行复现）。按路径收窄实测有效：对祖先链上的每个目录加 `(deny file-clone (literal …))`（`subpath` 对「源」无效）；不在链上的目录 / 文件的 `cp -c` 照常，链上目录（vault 根、其父目录直到 `/`）的 `cp -c` 会失败，普通 `cp -R` 不受影响（逐项复制仍受读拒绝约束）。
- **Lumir 配置目录**（`config::config_dir()`，按 XDG / HOME 解析）：整体拒绝读写并带祖先链保护。理由：注册表每次 `cli_run` 现读，命令删 / 改 B 的注册项，下一次装配时 B 就不再是「其他已登记 vault」（评审 review-b-r1 P1-2）；其他 vault 的会话留存含它们的 agent 读过的正文；`config.json` 里有 provider 密钥与权限档位（命令改它等于自我提权）。agent 的任务用不到这里的任何东西。
- **其他已登记 vault 整个根拒绝写入**（lead 代裁：「互不可见」= 不可读也不可写；评审 review-b-r1 P1-3 → delta1 N-P3-2）：含只读授权者，`grants` 不授予写（write 授权在第 3 环）。当前 vault 嵌在某个已登记 vault 里时没法整体拒写（cwd 在里面），对那一个只拒写 `.lumir/`。当前 vault 自己的 `.lumir/` 仍单独拒写。
- **NFC / NFD**（评审 review-b-r1-delta1 N-P2-1）：`Policy::matches` 比较前统一做 NFC 再小写（新增依赖 `unicode-normalization`，许可证 (MIT OR Apache-2.0) AND Unicode-3.0；传递依赖只有已在锁文件里的 `tinyvec`）。模式多半是 NFC、盘上文件名可能是 NFD（HFS+ / 压缩包 / 部分应用）；APFS 与 Seatbelt 都不区分，匹配这一侧也必须不区分，否则 vault 工具放行读取、`matched_entries` 找不到命中项而漏掉祖先链保护（克隆 / 改名其父目录即可带出内容）。同一处修复了第 1 环 vault 工具的同一缺口。
- **已知限制（与硬链接并列）**：
  - deny 只保护**该路径本身**：已进 git 历史、备份、同步盘、Spotlight 索引里的既有副本不受保护（`git show HEAD:<deny 文件>` 能读出内容）。加 deny 前先确认文件是否已入 git 历史；批准卡与 `permissions_update` 的说明里写了这一句（D1250）。
  - 沙箱外已在运行的服务（tmux / screen 的 socket、docker、ssh-agent 等）与宽松级别可写的自动执行位置（LaunchAgents、shell rc）这类**延迟 / 间接委托**未覆盖。按裁决点 2 上报后，Alex 2026-12-13 裁决「维持现状，如实写明限制」（选项 A），作为隐私保证的已知缺口写入 ADR 0011 第 4、6 节；探针读数在本机 `.local/probes/cli-run-sandbox-dec12/delegation-sockets.md`。
- **授权的三种位置**：授权路径是被登记 vault 的根或其上层 ⇒ 该 vault 不再整体拒绝，换成它自己的 deny；授权路径**位于**被登记 vault 里面 ⇒ 该 vault 仍整体拒绝，用 `(require-all (subpath V) (require-not (subpath 授权子树)))` 只挖开子树（规则里没有 allow），该 vault 的 deny 照样生效；该 vault 策略非法 ⇒ 整体拒绝、不挖任何洞，面板告警。当前 vault 嵌在被拒的 vault 里时同样挖掉当前 vault（否则连 cwd 都读不了）。
- **`cli_run` 的 vault 内写改道层**（`cli_redirected_to_vault_tool`）先于沙箱：`touch .lumir/…`、`mv archive …` 这类能静态识别的写命令在 spawn 之前就被改道，不会走到沙箱。沙箱兜的是改道层识别不了的形态（`python3 -c`、`bash -lc`、已启动的后台进程……），真机场景 933 与逃逸用例都用这类形态。

## 2a. 沙箱级别字段与「关闭」

- 策略文件 `sandbox`：本环取值 `permissive`（缺省）/ `off`；第 3 环增加 `strict` 并改为缺省。非法值按第 1 环的 fail-closed 处理。
- `off`：`cli_run` 直接按既有方式 spawn，不经 `sandbox-exec`。vault 工具与提示词装配对 deny 的拦截、vault 写工具对策略文件的保护都不变。
- 设置方式：本环只能由人手改策略文件；第 3 环的设置控件提供带警示确认的切换。`permissions_update` 任何时候都 MUST NOT 设置 `off`（单测断言该入参被拒）。
- 实现：`harness_sandbox_state` 命令（与 `cli_run` 共用同一个装配函数）供面板重取状态——发送、回合收尾、输入框获焦、窗口获焦时重取；`cli_run` 的结果信封在 `off` 时带 `sandbox: "off"`，工具行标记在实况与恢复路径都读这一个键。
- 可见性：关闭期间 harness 面板常驻一行提示「沙箱已关闭：命令能读到 deny 路径，隐私不保证」（不可关闭，随切回自动消失）；每张 `cli_run` 工具卡标「无沙箱」。
- 沙箱不可用（级别不是 `off`）时的报错文案：「无法建立命令沙箱（<原因>），命令未执行。如需临时继续使用命令，可把 `.lumir/permissions.json` 的 `sandbox` 设为 `off`，期间隐私不保证。」

## 3. 其他 vault 与授权

- 「其他已登记 vault」取自 vault 注册表（`<config_dir>/vault-registry/<id>.json`，`src-tauri/src/vault_registry.rs:63-94`），排除当前 vault。未登记的目录不属于「vault」，按 vault 外普通路径处理（可读）。
- `grants` 形态：`[{"path": "/abs/path", "access": "read"}]`。`path` 必须是绝对路径且不含 `..`，`access` 本环只接受 `read`（第 3 环加 `write`）；非法时按第 1 环的 fail-closed 规则处理。
- 授权指向（或位于）一个已登记 vault 时，从该 vault 的 `.lumir/permissions.json` 读取它的 deny，换算成绝对路径加入拒绝项。该文件非法时，被授权的 vault 整体不可读，并在面板给出警告（对被授权方 fail-closed，不影响当前 vault 的回合）。
- 已登记 vault 嵌套（一个 vault 在另一个 vault 的子目录里）时，按最长匹配归属：子 vault 的根也在其他 vault 的拒绝项里，除非被授权。

## 4. 探针（实现前置，结论决定规则写法与本环能否合入）

| 编号 | 问题 | 通过判据 |
|---|---|---|
| P1 | `(allow default)` 之后的 `deny file-read*` 是否生效；多条规则的优先顺序 | `cat` deny 文件得到 `Operation not permitted` |
| P2 | 大小写变体（APFS 大小写不敏感）能否绕过 `subpath` / `regex` | `cat FINANCE/Q3.md` 同样被拒 |
| P3 | vault 内符号链接、`..`、相对路径、硬链接能否绕过 | 前三项被拒；硬链接为已知限制，只记录结果 |
| P4 | 子进程、`bash -lc` 嵌套、后台进程、`nohup` 是否继承限制 | 全部被拒 |
| P5 | 委托执行：`osascript` 驱动终端 app / Finder、`open -a`、`launchctl submit` / `asuser`、Spotlight（`mdfind` 能否按内容命中 deny 文件）、Quick Look（`qlmanage`） | 每条通道都被拦住，或给出能拦住它的规则 |
| P6 | 常用工具链冒烟：`git`、`rg`、`python3`、`node`、`curl`、读取 `~/.aws` 类凭据的 CLI、从钥匙串取凭据的 CLI（`security find-generic-password`、`gh auth token`）；宽松规则与第 3 环的严格规则各跑一遍 | 宽松规则下不受影响；严格规则下的失败项逐条列出，并给出放行规则（第 3 环据此定稿） |
| P7 | 规则体积与启动耗时：deny 与其他 vault 各 100 条时的启动开销 | 单次额外开销记入证据，供第 3 环判断是否需要缓存规则 |

- P5 任一通道拦不住且没有可行规则时，按裁决点 2 停下回到 Alex。

### 4.1 探针结论（2026-12-12，读数与模板见本机 `.local/probes/cli-run-sandbox-dec12/report.md`）

P1–P7 全部通过（P3 的硬链接按已知限制记录），P5 需要两条规则。编排方独立复核了 P1、P2、P4、参数未规范化与 `launchctl submit` 五项，结论一致。实现 MUST 照以下结论写规则：

- 路径参数 MUST 先 `realpath` 规范化再经 `-D` 传入。Seatbelt 匹配的是解析后的真实路径（`/tmp` → `/private/tmp`、符号链接、`..`、大小写），参数却按字面匹配；未规范化的参数会静默匹配不到任何文件（复核实测：以 `/tmp/...` 传入的 deny 参数下 `cat` 照样读出内容）。
- 路径过滤本身大小写不敏感，`subpath` 即可拦住大小写变体；`(?i)` 在 Seatbelt 正则里是语法错误，单条正则字符串约 1 KB 上限。glob 优先展开为 `subpath` / `literal`，必须用正则时不加 `(?i)`。
- 规则顺序：后写的匹配规则优先。所有 deny 追加在 allow 之后，同一路径上 deny 之后不得再出现 allow。
- 委托执行：`(deny appleevent-send)` 拦住 `osascript`；`open -a` 不受它约束，须另加 `(deny mach-lookup (global-name "com.apple.lsd.modifydb") (global-name "com.apple.lsd.mapdb"))`；`launchctl submit` 依靠默认拒绝的 `job-creation` 拦住，规则 MUST NOT 出现 `(allow job-creation)`（探针实测：放行后提交的 launchd 任务不在沙箱里，能读出 deny 文件）；`mdfind` / `mdls` 被文件 deny 拦住；`qlmanage` 在沙箱内无法工作。
- 严格规则（第 3 环）需要 `(allow mach-lookup (global-name "com.apple.TrustEvaluationAgent"))`，否则 `curl` 的 TLS 校验失败；严格规则下 `.git/` 只读会让 `git add` / `commit` 失败（`index.lock` 拒绝写入），第 3 环按提权处理；`ps` / `pgrep` 看不到沙箱外进程。
- 启动开销：100 条 deny + 100 个其他 vault 时中位数约 39 ms（空规则 6.8 ms），500 条时 238 ms，增长超线性。本环不做规则缓存。
- 探针脚本与读数落 `.local/probes/cli-run-sandbox-dec12/`，不入库。

## 5. `permissions_update` 的授权操作

- 新增入参 `add_grant` / `remove_grant`：`[{"path": "/abs/path", "access": "read"}]`。
- 批准卡逐条写明：绝对路径；`read`；若指向已登记 vault，写「这是 vault「<名称>」，它自己的 N 条 deny 仍然生效」；若指向用户主目录本身或其上层，附醒目提示「这会让 agent 读到该目录下所有已登记 vault 的内容（各 vault 自己的 deny 仍然生效）」。
- 其余判定与写入口径同第 1 环「策略变更工具」。

## 6. 验证

- 沙箱逃逸用例进 `cargo test`，标 `#[cfg(target_os = "macos")]`，调用真实 `sandbox-exec`：P1–P5 每一条拦截都有一条「必须失败」的用例。Linux CI 上这组用例不运行，因此本环的合入前置是本机 `scripts/gate.sh quick` 在 macOS 上全绿。
- 真机验收场景：合成两个 vault，A 的 `cli_run` 读 B 被拒；经对话授权后可读，B 的 deny 仍被拒；`cat` 当前 vault 的 deny 文件被拒。
- 回扫既有验收场景：凡用 `cli_run` 读写 vault 外路径或其他 vault 的场景，核对期望是否仍成立。
