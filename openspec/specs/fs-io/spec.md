# fs-io Specification

## Purpose

定义 vault 文件系统 IO 的 webview 侧契约：全类型递归枚举（全文件类型一等公民，ADR 0001）、watch 增量事件流、文本/二进制附件读取与二进制附件写入（剪贴板图片转码落盘）、vault 内跨目录移动，以及所有按路径读取的 vault 内路径约束安全边界（ADR 0002 §3：webview 不直接触文件系统）。由 change `add-vault-workspace` 归档并入（2026-09-05，实现 M18；fs_io 经架构复查 P2-5 整体重写，旧 stub 签名废弃）；change `add-harness-permission-modes` 与 `paste-clipboard-image` 归档并入（2026-10-10）叠加 `fs_move_entry` 与 `fs_write_attachment` 两件原语。

## Requirements

### Requirement: 全类型递归枚举

系统 SHALL 提供 `fs_scan_workspace` command 对当前 vault 做全类型递归枚举，返回条目清单：相对路径、文件/目录类型、大小、mtime，以及**惰性标记**（见下）。枚举 MUST NOT 按扩展名过滤（ADR 0001 全文件类型一等公民）。旧 stub 签名（`WorkspaceSnapshot` / 返回 `Option`）废弃，MUST NOT 在其上累代码（架构复查 P2-5）。

枚举 SHALL 由**一份规则表**决定每个条目的去向。规则表按**固定优先级**由四个来源解释：

- **不显示档（`hidden`）**：名字由配置项 `vault.ignore` 里**档位为 `hidden`** 的名字给出（语义见下），并**恒定**含保存临时文件模式两条：`.lumir-*`（名字以 `.lumir-` 开头）与 `.*.lumir-*`（首个 `.` 之后另有内容再出现 `.lumir-`，覆盖 `.{目标名}.lumir-{pid}`）。两条合起来的匹配集合 SHALL 等于既有判据「`.` 开头且含 `.lumir-`」，MUST NOT 留下差异。命中 ⇒ **不可见**：该条目 SHALL NOT 出现在枚举结果里，其整棵子树 MUST NOT 被枚举，也 MUST NOT 进入 watch 事件流与索引。
- 否则**惰性档（`lazy`）**命中 ⇒ **惰性可见**：条目 SHALL 出现在枚举结果里（惰性标记为 true；类型 / 大小 / mtime 与磁盘一致），其**子孙 MUST NOT 进入本次枚举**。
- 否则**用户规则**（vault 自己的 VCS 忽略声明）命中 ⇒ **惰性可见**（同上）。
- 否则 ⇒ 条目出现（惰性标记为 false），并递归其子树。

**判定顺序与优先级**：`hidden` SHALL 先判、命中即定格；`lazy` 次判、命中即定格；用户规则只在两者都未命中时参与。用户规则里的取反（如 `.gitignore` 写 `!target/`）MUST NOT 把 `hidden` 或 `lazy` 档命中的条目放回可见集、也 MUST NOT 改变其去向（理由：两档表达的是产品对「按结构不是内容」名字的判断，且它们的不可见 / 不进索引同时是性能与索引确定性的护栏，允许被一行编辑推翻等于把「打开 vault 会不会卡几秒」「链接解析是否确定」交给用户配置；出口是改配置、或产品侧另做显式的「显示被忽略项」开关）。用户规则之间 SHALL 按 git 口径决定优先级：深层 `.gitignore` > 浅层 `.gitignore` > `<root>/.git/info/exclude`，同一路径上最深的匹配决定（忽略与取反都在用户规则集内解析）。

**两档名字由单键地图给出**：`<config>/config.json` 的 `vault.ignore`（一个**名字 → 档位**的对象；档位值闭集合 `"hidden"` / `"lazy"`）SHALL 决定两档的名单；缺键 / 缺节 / 配置文件不存在 ⇒ 整图取**代码内置默认**。语义：

- **缺省即默认（粒度是整图）**：`vault.ignore` 缺席 ⇒ 用代码内置默认地图（`hidden`：`.git`、`.DS_Store`；`lazy`：`node_modules`、`.venv`、`venv`、`__pycache__`、`.next`、`.nuxt`、`.cache`、`.pnpm-store`、`.tox`、`.gradle`、`target`、`dist`）；键存在（含 `{}`）⇒ 整图按配置解释。MUST NOT 在安装时把默认值快照写入配置文件。默认地图是**通用形态**清单（构建 / 依赖 / 虚拟环境产物），MUST NOT 收纳本仓自己的产物目录名（`test-results` / `perf-results` 已于 2026-10-18 移出，理由：那是替用户猜，用户自己的目录形态应由其配置或用户规则表达）。
- **档位只写在名字自己的值上**：一个名字只有一个档位，MUST NOT 需要「同名冲突」判定——这是单键地图的结构性质，不是一条需要实现的规则。`hidden` 比 `lazy` 更严格的含义（`hidden` 命中同时具备 `lazy` 的全部效用）由判定链表达，MUST NOT 在配置面再引入第二个表达方式。
- **不在图里的名字 ⇒ 该名字走用户规则 / 完全可见**：这是「第三档」的唯一表达方式，MUST NOT 为此新增第三个键、新增 `"visible"` 档位值或新的去向枚举值。
- **只接受名字，不接受模式**：每个**键** MUST 是单个名字——不含 `/`、不是 `.` / `..`、不含 gitignore 元字符（`*` `?` `[` `]` `!` `#` `\`）、首尾无空白。写模式（如 `"*.log": "lazy"`）MUST 被逐项忽略并给出人话 warning，MUST NOT 被当成模式解释。
- **逐项校验、非法项只丢自己**：名字非法 / 档位值不是字符串 / 档位值不在闭集合，都逐项忽略并各给一条人话 config warning；其余项 SHALL 照常生效，MUST NOT 因为一项非法而丢弃整份配置或回退整键默认地图（ADR 0002 §5）。整个 `ignore` 键给错类型（如 `"ignore": "hidden"`、`"ignore": []`）仍是既有解析模型的整文件回落，MUST NOT 发明逐字段类型容忍。
- **临时文件模式不在配置面内**：`.lumir-*` / `.*.lumir-*` 恒定硬编码；即使 `vault.ignore` 为 `{}`，它们仍被挡下（数据损坏面不交给用户配置）。
- **生效时点**：配置 SHALL 在 vault 装载时读取（MUST NOT 用启动期缓存钉住它）；其改动与规则文件内容的改动同为**下一次装载**生效。

**与用户规则来源的关系**：`vault.rule_files`（默认 `[".gitignore", ".git/info/exclude"]`）的语义不变——它只决定用户规则从哪些文件读，MUST NOT 影响两档名字。空列表 = 无用户规则来源（彻底：不含 `.gitignore` 时嵌套 `.gitignore` 同样不读）；文件不存在静默跳过；非法项逐项忽略 + warning；`<root>/.git/info/exclude` 仅当 `<root>/.git` 是目录时读取（是文件——linked worktree 的 gitlink——时不读，避免把 vault 边界之外的状态读进来）。MUST NOT 读全局 excludes 文件（`core.excludesFile` 在 vault 之外）。匹配 SHALL 按 gitignore 语义（取反 `!`、`/` 锚定、`**`、目录限定、注释与转义、大小写规则），并包含「祖先被排除 ⇒ 子孙全被排除」这一既有语义。规则表 SHALL 在 vault 装载时编译**一次**；规则文件自身的变更 SHALL 在**下一次装载**生效。

**名字的书写形式**：两档配置名字与用户规则的内置匹配方式中，名字 SHALL 按**无尾斜杠名字字面量**匹配（`target`，不是 `target/`）：gitignore 语义下无斜杠模式在任意深度匹配同名的**文件与目录**（「同名文件与目录一视同仁」）。配置里的名字经上述校验不含元字符，因此其语义就是名字等值 + 祖先传递。

**惰性标记的语义**：true 表示本条目的子树 / 索引面未枚举——目录的子孙不在本次结果里（展开时经「按需枚举目录」拉取一层），文件不进链接索引与附件索引。前端 SHALL 用它区分「空目录」与「惰性目录」。

被 `hidden` 档隐藏与被标为惰性的条目（无论惰性来自哪一档）SHALL NOT 进入由枚举结果建出的**链接索引**与**附件索引**，其中包括用户已经按需展开过的惰性条目——索引的输入 MUST 是磁盘与规则的纯函数，MUST NOT 依赖 UI 交互历史（同一 vault 两次打开的解析结果一致，见 wikilink-resolution）。新建 / 改名的末段名命中 **`hidden` 档（含临时文件模式）** 时 SHALL 返回 `fs_name_invalid`（沿用既有行为）；命中 **`lazy` 档或用户规则** 时 MUST NOT 拒绝（该名字本来就可见、可打开，只是不进索引）。

**诊断计数**：全量枚举收口处 SHALL 记录被 **`hidden` 档**（含临时文件模式）剪掉的条目数，作为既有 `vault_scan_ignored` 事件的唯一口径；惰性条目 MUST NOT 计入（它们有行、看得见，不属于「文件不见了」的诊断对象）。计数 MUST NOT 包含路径或名字原文。

**已知边界（如实记录）**：内置默认地图是启发式、不完整（未列名的构建产物目录靠「用户把它写进配置或忽略声明」处理；本仓自己的产物目录名 `test-results` / `perf-results` 自 2026-10-18 起不再列入默认表，用户 vault 里出现同名目录时按普通目录枚举）；名字匹配不折叠大小写；配置不支持模式；JSON 对象的重复键按解析库口径「后者覆盖」，不产生 warning（单键地图里「同名冲突」这个类别结构上不存在）；被 `hidden` 档隐藏的条目静默消失（含 wikilink 解析面与附件面）；指向惰性区域的 `[[wikilink]]` 与 `![[img]]` 解析降级（它们不在索引里）；`wikilink_create` 在创建前另做一次有界、无副作用的索引外同名探测（change `fix-wikilink-unindexed-duplicate-nov22`，口径见 `wikilink-resolution` 的「未创建目标一键创建」条），命中候选或探测不完整都拒绝创建——探测的临时图用完即弃，MUST NOT 把惰性候选带进常驻索引，本条的索引面结论不变。

#### Scenario: 混合类型 vault 全量列出

- **WHEN** vault 内含 md、代码文件、图片、PDF、无扩展名文本与嵌套目录
- **THEN** 枚举结果包含全部条目（被忽略的除外），不只含 Markdown

#### Scenario: 忽略集生效

- **WHEN** 缺省配置下 vault 根含 `.git/` 目录、`.DS_Store` 文件、`node_modules/`、`target/`、`dist/`
- **THEN** 枚举结果不含 `.git` 与 `.DS_Store` 及其子孙；含 `node_modules`、`target`、`dist` 各**一行**（目录、惰性标记为 true），不递归其子孙

#### Scenario: 任意深度的内置规则目录被剪枝

- **WHEN** `crates/app/` 下有嵌套仓库目录 `.git/`，同目录另有内容文件 `crates/app/notes/a.md`
- **THEN** 枚举结果含 `crates/app/notes/a.md`，不含 `crates/app/.git` 及其下的任何条目

#### Scenario: 名字相近的目录照常枚举

- **WHEN** vault 内含 `dist-old/`、`targets/`、`builds/` 目录
- **THEN** 它们与其中的文件正常出现在枚举结果里（两档名字是字面量等值，不是前缀或通配匹配）

#### Scenario: 同名文件与目录一视同仁

- **WHEN** vault 内含一个名为 `.DS_Store` 的无扩展名文件与一个名为 `target` 的无扩展名文件
- **THEN** `.DS_Store` 不可见；`target` 文件同样是一行惰性条目（名字匹配不区分文件与目录——与既有行为逐条等价）

#### Scenario: 惰性目录出行为一行，子孙不进枚举

- **WHEN** 缺省配置下 vault 根有 `node_modules/express/index.js`
- **THEN** 枚举结果含 `node_modules`（目录、惰性标记为 true），不含 `node_modules/express` 与 `node_modules/express/index.js`；`node_modules` 之外的内容照常递归枚举

#### Scenario: 惰性条目不进链接索引

- **WHEN** 缺省配置下 `target/` 里有一份 `notes.md`，vault 里另有 `index.md` 写着 `[[notes]]`
- **THEN** 该链接解析为 `unresolved`（惰性档命中的条目不进链接索引），而用户在文件树里展开 `target` 仍能看到并打开 `notes.md`

#### Scenario: `info/exclude` 与 `.gitignore` 同等生效

- **WHEN** 一个目录只被 `<root>/.git/info/exclude` 声明（不在任何 `.gitignore` 里）
- **THEN** 它的枚举形态与「被 `.gitignore` 声明」一致：出一行、惰性标记为 true、子孙不进枚举（两者同为用户规则，优先级按 git 口径：`.gitignore` 深于 `info/exclude`）

#### Scenario: 全局 excludes 不参与

- **WHEN** 用户的全局 git excludes（`core.excludesFile`）里声明了 vault 内的某个目录
- **THEN** 该目录照常被递归枚举（本 capability MUST NOT 读取 vault 之外的忽略配置）

#### Scenario: 用户规则的取反不推翻内置规则

- **WHEN** `.gitignore` 里写了 `!target/` 与 `!.git/`，磁盘上 `target/` 与 `.git/` 都存在
- **THEN** `target` 仍是一行惰性条目（不因取反变成完全可见）、`.git` 及其子孙仍不可见；同一份 `.gitignore` 里对**用户规则**的取反（如忽略 `drafts/` 但 `!drafts/keep/`）照常生效

#### Scenario: 默认配置等效于今日行为

- **WHEN** `config.json` 没有 `[vault]` 节（缺键 / 缺节），vault 根有 `.gitignore`、`.git/info/exclude` 与一个嵌套 `.gitignore`
- **THEN** 用户规则的三个来源都生效（与默认 `rule_files` 一致）；两档名字都取代码内置默认地图，14 名仍全部被规则表覆盖、无一漏网——`.git` / `.DS_Store` 不可见，其余 12 名惰性可见

#### Scenario: 空列表只剩内置规则

- **WHEN** `vault.rule_files` 被设为 `[]`，vault 根的 `.gitignore` 声明 `.local/`，且磁盘上有 `target/`
- **THEN** `.local/` 不再被当成用户规则命中——它是普通目录（照常递归枚举、不再是惰性行）；`target/` 仍按惰性档出一行惰性条目（配置 MUST NOT 影响两档名字）；不读任何用户规则文件，嵌套 `.gitignore` 同样不读

#### Scenario: 列表里的文件不存在时静默跳过

- **WHEN** `vault.rule_files` 含 `.git/info/exclude`，而该 vault 不是 git 仓库（文件不存在）
- **THEN** 不报错、不产生 warning，其余来源照常生效

#### Scenario: 规则变更下次装载生效

- **WHEN** 用户在会话中把 `drafts/` 加进 `.gitignore`
- **THEN** 本次会话的枚举形态不变（`drafts/` 仍是被枚举并递归的普通目录）；下次装载该 vault 后它变成惰性行

#### Scenario: 用户规则命中的条目仍是惰性可见

- **WHEN** vault 根的 `.gitignore` 含 `.local/`，磁盘上 `.local/tutorial.md` 存在
- **THEN** 枚举结果含 `.local`（惰性标记为 true），不含 `.local/tutorial.md`

#### Scenario: 配置把某个名字移出两档后完全可见

- **WHEN** 用户把 `dist` 从默认地图里删除（`vault.ignore` 不含它），磁盘上有 `dist/app.js`
- **THEN** `dist` 与 `dist/app.js` 照常递归枚举、惰性标记为 false、进入索引（这是「第三档」的表达方式；scenario 名按 archive 规则保留原文）

#### Scenario: 配置把某个名字加进不显示档

- **WHEN** 用户在 `vault.ignore` 里写 `"scratch": "hidden"`，磁盘上有 `scratch/a.md`
- **THEN** `scratch` 及其子孙不出现在枚举结果里；且新建 / 改名为 `scratch` 返回 `fs_name_invalid`

#### Scenario: 空列表表示该档没有名字

- **WHEN** `vault.ignore` 被设为 `{}`（整图为空，两档都没有名字），磁盘上有 `.git/` 与一个 `.note.md.lumir-123` 临时文件
- **THEN** `.git` 不再被该档隐藏（按用户规则 / 可见处理）；临时文件仍不出现在枚举结果里（模式恒定硬编码）；scenario 名按 archive 规则保留原文

#### Scenario: 同一名字同时出现在两档

- **WHEN** 用户在 `vault.ignore` 里给同一个名字写了两次（JSON 重复键，如 `{".git": "hidden", ".git": "lazy"}`）
- **THEN** 「同名冲突」这个类别在单键地图里结构上不存在——按解析库口径后者覆盖（`"lazy"`），不产生 warning；MUST NOT 为此新增冲突判定。scenario 名按 archive 规则保留原文

#### Scenario: 非法项逐项忽略且其余项照常生效

- **WHEN** `vault.ignore` 为 `{"*.log": "lazy", "a/b": "hidden", "": "lazy", "node_modules": "invisible", "target": 3, ".git": "hidden"}`
- **THEN** 前五项被逐项忽略并各给一条人话 config warning（名字非法 / 档位不是字符串 / 档位取值非法），`.git` 照常生效；启动与装载 MUST NOT 因此失败，其余配置字段 MUST NOT 被回退默认值

#### Scenario: 临时文件模式不可配置

- **WHEN** 用户把 `vault.ignore` 设为 `{}` 并在 vault 里留下 `.lumir-notes.md` 与 `..lumir-1`
- **THEN** 它们仍不出现在枚举结果里，也不进入 watch 事件流（模式不在配置面内）

#### Scenario: 配置改动下次装载生效

- **WHEN** 用户在会话中把 `vault.ignore` 里 `target` 的值从 `"lazy"` 改成 `"hidden"`
- **THEN** 本次会话的枚举形态不变；下次装载该 vault 后 `target` 变成不可见

#### Scenario: 惰性档名字可以新建与改名

- **WHEN** 用户在树里新建文件 `target`（或把某文件改名为 `node_modules`）
- **THEN** 创建 / 改名成功，得到一行惰性条目（该名字可见、可打开，只是不进索引）；命中用户规则的名字同样允许

#### Scenario: 不显示档名字被拒绝

- **WHEN** 用户新建 / 改名的末段名为 `.git` 或 `.DS_Store`
- **THEN** 返回 `fs_name_invalid`，文件系统不变

#### Scenario: vault 根与忽略集同名不影响

- **WHEN** 用户把名为 `target` 的目录作为 vault 打开，其内含 `a.md`
- **THEN** 打开成功，枚举结果含 `a.md`（vault 根自身的名字不参与判据）

### Requirement: watch 增量事件流

vault 打开期间系统 SHALL 监听文件系统变更，并经 `fs:entry_changed` 事件（commands.rs `<domain>:<event>` 命名约定）向 webview 推送增量，事件 payload SHALL 携带变更类型（created / modified / deleted）、相对路径，以及**惰性标记**（`lazy`：该条目按当前规则表的去向——惰性档或用户规则命中 ⇒ true。created / modified 时条目类型由 payload 的 `entry_kind` 已知，可精确判定；deleted 时该字段不参与下游决策，见下）。连续事件 SHALL 在 debounce 窗口内合并推送，窗口初始值 100ms、可随实测调整（⚠ 裁决点 B：逐条增量而非"tree dirty"重扫信号）。watch SHALL 与枚举共用**同一份规则表**（见「全类型递归枚举」：不显示档 / 惰性档 / 用户规则，优先级固定）；该策略 SHALL 覆盖保存临时文件模式——`.` 开头且含 `.lumir-` 的名字（如 `.note.md.lumir-123`），临时文件及其 ghost MUST NOT 进入事件流或文件树，合法点文件（如 `.obsidian/` 配置）不受影响。

事件路径的判据 SHALL 按**路径组件**运行，按档分开处理：

- **不显示档**（含临时文件模式）：路径的**任一组件（含最后一段）**命中 ⇒ 丢弃。该档名字是名字的纯函数（不含目录限定模式，判定既不需要 stat 也不需要条目类型），且它命中的条目**在枚举结果里没有行**——因此这一行的增删事件 MUST NOT 投递，否则树里会出现一行**枚举永远不会产生的**幻影行（前端树不做隐藏名过滤），违反「增量收敛后的模型与同一时刻的全量枚举一致」与 file-tree 的「`hidden` 档名字不出现在树里」。
- **惰性档**：任一**祖先组件**（去掉最后一段后的每个前缀）命中、而该目录**尚未被按需枚举**（见「按需枚举目录」的物化登记）⇒ 丢弃；否则投递。**最后一段不参与「投不投递」的判定**——末段命中惰性档只意味着这一行是惰性行（枚举同样会给出这一行），投递正确；而行的出现 / 消失必须实时（否则外部删掉 `target` 后树里留一个死行）。
- **用户规则**：与惰性档同形（祖先命中 + 未物化 ⇒ 丢弃；最后一段一律投递）。祖先组件必定是目录（前缀不可能是文件），故这两档 MUST NOT 依赖 stat。

于是被惰性档 / 用户规则挡住的目录**内部**的变更只在用户展开过它之后才进入事件流；被不显示档挡住的条目一个事件都不投递。惰性档目录被外部新建时，它**自身**的 created SHALL 投递（payload `lazy: true`），与枚举结果一致；其子孙 MUST NOT 被补出（见下条的子树带出策略）。

**投递的事件 MUST NOT 让惰性条目进入索引**（依据是「索引 = 磁盘 + 规则的纯函数」，见「全类型递归枚举」）：惰性档或用户规则命中的条目，其事件虽然要投递（树的可见性依赖它），但两处索引的增量更新 SHALL 消费 payload 的惰性标记并跳过它——链接索引（`apply_fs_changes`）：created / modified 且惰性 ⇒ MUST NOT upsert；附件索引（前端）：created / modified（即**非 deleted**——既有分支对这两者同路）且惰性 ⇒ MUST NOT push。**deleted 方向 SHALL 无条件移除**（幂等：本来不在索引里就是空操作），因此该方向 MUST NOT 消费惰性标记——这也绕开了「被删路径 stat 不到、目录限定模式判不准类型」的歧义。vault 关闭或替换时 watch SHALL 停止。

打开中文件被外部变更命中时，webview SHALL 处置：编辑器未 dirty 时自动重载磁盘内容并提示；dirty 时给出 sticky 提示（非 modal）让用户选择「重载（放弃我的修改）」或「保留我的版本」；外部删除时提示内容仍保留在编辑器中。**自身写盘的回声 SHALL 被识别并丢弃**：命中打开中文件的 `modified` 事件到达时，webview SHALL 先读一次磁盘 revision（与 CAS 基准同 sha256 口径）并与该会话已知的基准比对，一致即判为应用自己那次写入的 FSEvents 回声，SHALL NOT 产生任何用户可见处置（不弹「检测到外部修改」、不弹处置浮条、不动缓冲与选区）；只有 revision 不一致（磁盘确有第三方写入）才进入上句的 dirty 分流处置。该判据 MUST NOT 依赖编辑器当前是否 dirty——「保存完成」与「回声到达」之间存在一二百毫秒的窗口（M266 实测记下相隔 177ms 的一对诊断日志，见 change 的 design §4），窗口内用户若已重新键入，dirty 分流会把自己的写入误报成外部修改，而它给出的「重载（放弃我的修改）」会让用户丢掉刚敲进去的内容。判据必须与 dirty 无关，MUST NOT 只靠「保存进行中」这一个瞬时标记抑制。

目录条目**从无到有**（该批次的条目类型为 created 且磁盘上是目录）时，同一批次 SHALL 一并带出该目录下的全部条目（递归、与枚举同一份规则表（三档判据见「全类型递归枚举」）、父先于子），使**增量收敛后的模型与同一时刻的全量枚举一致**。依据：FSEvents（macOS 实际事件源）对目录改名只报目录本身一条路径，子孙一个都不进事件流——M258 真机探针实测批次逐字为 `[deleted:旧路径, created:新路径(dir)]`（`src-tauri/src/fs_io.rs` 的测试 `watch_dir_rename_delivers_full_subtree` 复现），而前端只能按事件流打补丁、读不到磁盘；缺这一层，改名后的目录在前端只能建出一个空节点（永远展不开，直到重启全量重扫）。补的这一层是唯一读得到磁盘现状（ground truth）的一层。带出的子树 SHALL 与枚举同策略：创建出来的目录若命中惰性档或用户规则，本批次只带出它这一行（惰性标记为 true），MUST NOT 带出子孙；物化登记 SHALL 随之校正——旧路径的登记随 `deleted` 清除，新路径的登记由用户下次展开时重建（登记只影响惰性子树的实时性，不影响可见性）。

#### Scenario: 目录改名后批次带出整棵子树

- **WHEN** vault 里的目录 `a`（含 `a/x.md` 与 `a/deep/y.txt`）被改名为 `b`（app 内重命名或外部 `mv`）
- **THEN** 该批增量含 `deleted:a` 与 `created:b`（目录），并含 `created:b/x.md`、`created:b/deep`、`created:b/deep/y.txt`（entry_kind 与磁盘一致）；批次内父先于子

#### Scenario: 改名两个方向被 debounce 拆成两批也不漏

- **WHEN** 一次目录改名产生的 `deleted:旧` 与 `created:新` 落在两个 debounce 批次里
- **THEN** `created:新` 那一批自带整棵子树，前端收敛出的目录仍是完整可展开的

#### Scenario: 外部变更实时到达

- **WHEN** vault 打开期间，另一个程序在 vault 内新建、修改、删除文件
- **THEN** webview 在 debounce 窗口后收到对应增量的 `fs:entry_changed` 事件

#### Scenario: 突发变更合并

- **WHEN** 100ms 内发生 50 次文件变更（如 git checkout 切换分支）
- **THEN** 事件合并为少量批次推送，不逐条冲刷 webview

#### Scenario: 保存临时文件不进事件流

- **WHEN** 应用或崩溃残留产生 `.` 开头且含 `.lumir-` 的临时文件
- **THEN** 枚举与 watch 均忽略该文件，文件树与事件流不出现；合法点文件仍正常枚举

#### Scenario: 打开中文件被外部修改

- **WHEN** watch 增量命中当前打开的文件，编辑器无未保存修改
- **THEN** webview 自动重载磁盘内容并提示；若编辑器有未保存修改，则给出 sticky 提示让用户选择重载或保留本地版本

#### Scenario: 打开中文件被外部删除

- **WHEN** watch 增量命中当前打开的文件且变更类型为 deleted
- **THEN** webview 提示文件已被外部删除、编辑器中的内容未丢失

#### Scenario: 惰性子树的变更按物化状态投递

- **WHEN** 惰性档的 `target/` 尚未被用户展开过，外部在其中新建 `a.md`；随后用户展开 `target`，外部再在其中新建 `b.md`
- **THEN** 前一次变更 MUST NOT 出现在事件流里；后一次（`created:target/b.md`）SHALL 出现——物化登记是惰性子树实时性的唯一开关

#### Scenario: 外部新建惰性档目录产生一行惰性事件

- **WHEN** 用户在 app 之外于 vault 的可见目录里跑一次构建，新出现 `target/` 目录（或直接 `mkdir target`）
- **THEN** 事件流 SHALL 出现 `created:target`（惰性标记为 true）——与同一时刻的全量枚举结果一致；其子孙 MUST NOT 被补出（`target/` 尚未展开）

#### Scenario: 外部新建命中内置规则的名字不产生事件

- **WHEN** 用户在外部的可见目录里新建 `.git/` 或 `.DS_Store`
- **THEN** 事件流 MUST NOT 出现对应的 created；树里 MUST NOT 出现这些名字的行——树的可见集与同一时刻的全量枚举一致（不显示档的名字仍与今日的内置规则逐条一致）

#### Scenario: 惰性条目的事件不改索引

- **WHEN** 惰性档的 `.cache/` 被外部改写（或外部新建一个惰性档命中的 md），事件被投递到 webview
- **THEN** 链接索引与附件索引 MUST NOT 因这条事件发生变化（MUST NOT upsert / push 惰性条目）；该文件的行照常在文件树里

#### Scenario: 惰性条目自身的行级事件总是投递

- **WHEN** 外部新建一个命中惰性档或用户规则的目录，或外部删除一个这样的目录（无论它是否被展开过）
- **THEN** 事件流出现对应的 `created` / `deleted`（路径的最后一段不参与投不投递的判定），树里的行随之出现 / 消失

#### Scenario: 自身写盘的回声在 dirty 时也不误报外部修改

- **WHEN** 用户按 `⌘S` 保存成功后，在回声到达前（约一二百毫秒内）继续键入，使编辑器重新 dirty；随后该次保存产生的 `modified` 事件到达
- **THEN** webview 读到磁盘 revision 与会话已知基准一致，判为自身写盘回声：不弹「检测到外部修改」、不出处置浮条、缓冲与选区不动；磁盘内容保持用户保存时的那一份

### Requirement: 文本文件读取

系统 SHALL 提供 `fs_read_file` command 按相对路径读取 vault 内文本文件内容，按 UTF-8 解码；非合法 UTF-8 SHALL 返回 `CommandError`（code 稳定、message 为人话中文），MUST NOT 静默替换字符。读取结果 SHALL 经 ts-rs 导出 payload 类型至 `src/bindings/`。

#### Scenario: 非法 UTF-8 人话报错

- **WHEN** 前端请求读取一个 GBK 编码的文本文件
- **THEN** invoke reject 携带 `CommandError`，message 说明文件编码不受支持，前端可直接展示

### Requirement: 二进制附件读取

系统 SHALL 提供按相对路径读取 vault 内二进制附件字节的能力（⚠ 裁决点 A：invoke + base64 为推荐形态，Tauri asset protocol 为候选；最终形态以 Alex 裁决为准，spec 语义不绑定形态），供编辑器渲染附件引用（`![[image.png]]` 等，消费方见 add-editor-live-preview）。附件读取 SHALL 与文本读取走同一 vault 内路径约束。单附件大小 SHALL 设上限（建议 50MB），超限返回人话错误，防止误读大文件撑破常驻内存合同（ADR 0002 §6）。

#### Scenario: 超限附件拒绝

- **WHEN** 请求读取超过大小上限的附件
- **THEN** 返回人话错误，不分配对应内存

### Requirement: vault 内路径约束

fs-io 所有按路径读取的接口 SHALL 校验目标路径解析后不逃逸 vault 根：`..` 穿越、绝对路径、符号链接逃逸均 SHALL 拒绝并返回 `CommandError`。该约束是安全边界，MUST NOT 由调用方（webview）自觉保证。

#### Scenario: 路径穿越拒绝

- **WHEN** 请求路径为 `../../etc/passwd` 或指向 vault 外的符号链接
- **THEN** 返回 `CommandError`，不读取任何 vault 外内容

### Requirement: 文档保存与冲突恢复

系统 SHALL 提供 `document_save` command 保存 vault 内文本文件——`.md`/`.markdown` 与扩展名注册表中的文本类（`code` / `text`）文件；image/binary 类扩展名 SHALL 被拒绝并返回 `fs_read_only`，MUST NOT 写入。写入 MUST 为原子替换：内容先写入同目录临时文件（`.{文件名}.lumir-{pid}`），再 rename 替换目标；写入或替换结果无法确认时 SHALL 返回 `document_write_unknown`，MUST NOT 向用户报告成功。保存 MUST 以 revision CAS（compare-and-swap）为并发边界：调用方携带 `expected_revision`，与磁盘当前 revision（文件内容的 SHA-256，与 `fs_file_revision` 同口径）不一致时 SHALL 返回 `document_conflict` 并拒绝写入，MUST NOT 静默覆盖外部修改。

`document_conflict` 的界面提示 MUST 说明内存中的修改未丢失，并提供两个恢复动作：「重新载入（放弃我的修改）」回退到磁盘当前内容；「强制覆盖保存」在覆盖前拉取磁盘当前 revision 刷新 CAS 基准，且覆盖前的确认文案 MUST 明示将覆盖磁盘上较新的内容。提示 MUST 保持可见直至用户处置（sticky），MUST NOT 自动消隐。

强制覆盖保存 MUST NOT 静默吞掉再次冲突：覆盖前拉取的 revision 与写入之间再发生外部修改时，SHALL 再次给出与 `document_conflict` 同形的 sticky 提示（同一组两个恢复动作），MUST NOT 退化为自动消隐的纯文案提示。

保存目标被外部删除或移动（`fs_not_found`）时，界面提示 MUST 说明内存中的修改未丢失，并提供「另存为新文件」动作：在同目录创建恢复副本（O_EXCL 语义，MUST NOT 覆盖既有文件），写入内存内容后切换为当前打开文件；目标已存在时 SHALL 自动变更副本名重试——副本名 SHALL 按「原名-恢复」、`-2` 直至 `-5` 的顺序推进；五个候选都被占用时 SHALL 给出人话失败提示并保留内存修改，MUST NOT 静默失败。恢复副本 SHALL 保留原文件的扩展名（`note.txt` 的副本是 `note-恢复.txt`，无扩展名文件的副本同样无扩展名），MUST NOT 把非 md 文件恢复成 `.md` 文件。

保存临时文件属于进程内垃圾：`document_save` 的 `create_new` 撞上同名残留文件（上次保存进程崩溃的 ghost）时 SHALL 删除该 ghost 并重试一次；重试仍失败才返回 `document_write_failed`。

本 change 只改一处行为口径：**本 requirement 覆盖的落盘入口全部是用户显式动作**（`⌘S`、冲突处置的两个动作、另存为新文件）——自动保存不再是本 requirement 的调用方，「非 md 文本保存走同一链路」的判据因此只剩显式动作一条（本 change 之前该 scenario 的括号里还写着「或自动保存 debounce 到期」）。CAS 边界、原子替换、冲突与另存处置的口径 MUST NOT 因本 change 改动。

#### Scenario: CAS 冲突拒绝静默覆盖

- **WHEN** 磁盘文件已被外部修改，webview 以旧 `expected_revision` 调用 `document_save`
- **THEN** 返回 `document_conflict`，磁盘内容保持外部修改后的版本，内存修改不被写入

#### Scenario: 非 md 文本保存走同一链路

- **WHEN** 用户编辑一份 `.yaml` / `.txt` 文件后按 Cmd+S
- **THEN** 原子替换落盘、dirty 清除；磁盘被外部修改过时返回 `document_conflict` 并给出与 Markdown 同形的两个恢复动作

#### Scenario: 非 md 另存保留原扩展名

- **WHEN** 打开中的 `config.yaml` 被外部删除，用户保存得到 `fs_not_found` 后选择「另存为新文件」
- **THEN** 系统在同目录创建 `config-恢复.yaml`（不覆盖既有文件），内存内容写入副本并切换为当前打开文件

#### Scenario: 二进制扩展拒绝写入

- **WHEN** `document_save` 被以 image/binary 类扩展名的路径调用（如 `logo.png`）
- **THEN** 返回 `fs_read_only`，不写入任何内容

#### Scenario: 冲突的两个逃生口

- **WHEN** 保存冲突提示可见，用户选择「重新载入（放弃我的修改）」
- **THEN** 编辑器回退到磁盘当前内容，dirty 状态清除；若选择「强制覆盖保存」并经确认，则磁盘被内存内容覆盖，且确认文案已明示将覆盖较新内容

#### Scenario: 强制覆盖再冲突仍给出恢复动作

- **WHEN** 强制覆盖保存拉取 revision 与写入之间，磁盘又被外部程序修改
- **THEN** 再次出现带两个恢复动作的 sticky 冲突提示，内存修改保持未保存，磁盘不被覆盖

#### Scenario: 文件被外部删除后另存

- **WHEN** 打开中的文件被外部删除，用户保存得到 `fs_not_found` 后选择「另存为新文件」
- **THEN** 系统在同目录创建恢复副本（不覆盖既有文件），内存内容写入副本并切换为当前打开文件

#### Scenario: 另存副本名逐级重试

- **WHEN** 「原名-恢复」与「原名-恢复-2」都已存在
- **THEN** 系统依次尝试候选名，在「原名-恢复-3」成功创建；若「原名-恢复」到「原名-恢复-5」全部被占用，则给出人话失败提示并保留内存中的修改

#### Scenario: 崩溃残留 ghost 不挡保存

- **WHEN** 目标目录存在同名 `.lumir-` 临时文件残留（上次保存进程崩溃），本次保存 `create_new` 撞车
- **THEN** 系统删除 ghost 重试一次，保存成功；ghost 不出现在文件树与 watch 事件流

### Requirement: 保存临时文件 ghost 的磁盘治理

保存临时文件（`.{文件名}.lumir-{pid}`）在进程崩溃后残留的 ghost 会被忽略集挡在文件树与 watch 事件流之外，但仍占用 vault 磁盘空间并随崩溃次数累积。系统 SHALL 在 vault 枚举路径上惰性清除 mtime 早于年龄阈值（初始值 24 小时，可随实测调整）的该模式临时文件。系统 MUST NOT 清除未超龄的临时文件（同进程保存的 tmp 生命周期为毫秒级，阈值即保护在途写入），MUST NOT 清除名字不匹配该模式的合法点文件或符号链接。清除操作 SHALL 为 best-effort：任一清除失败 MUST NOT 使枚举失败或产生用户可见错误。

#### Scenario: 超龄 ghost 被惰性清除

- **WHEN** vault 内（含子目录）存在 mtime 早于年龄阈值的 `.lumir-` 临时文件，用户触发枚举或打开 vault
- **THEN** 该文件被删除，且不出现在枚举结果中

#### Scenario: 在途保存与合法点文件不受影响

- **WHEN** 枚举时同一目录下存在 mtime 在阈值内的 `.lumir-` 临时文件，以及 `.hidden.conf` 这类合法点文件
- **THEN** 二者均被保留，合法点文件正常出现在枚举结果中

### Requirement: 崩溃备份与恢复入口

编辑器 dirty 内容 SHALL 在**它自己的** debounce 窗口到期后写入应用恢复目录——触发不再依附任何保存动作（本 change 之前，备份挂在自动保存的失败分支上：只有自动保存暂停或写失败才落盘）。每次文档内容变化 SHALL 重置该窗口；窗口到期时该文档仍 dirty 即 SHALL 写一份备份，连续输入期间 MUST NOT 写。窗口初始值与实测定档见 change 的 design §3（裁决点 D1）。

备份位置 SHALL 为 `<config_dir>/recovery/<vault-key>/<path-key>`：`vault-key` 由 vault 根唯一确定，`path-key` 由 vault 相对路径可逆编码为单层文件名。备份 MUST NOT 写入 vault 内的文档路径；配置目录不在 vault 内时（常规部署）备份不进枚举结果与 watch 事件流。同一 (vault, 相对路径) SHALL 只保留最新一份工作备份，另允许一份尚未处理的恢复副本；自动写入、普通保存和旧提示都 MUST NOT 覆盖或清除不属于本次处置的副本。每次写入 SHALL 一并记录备份那时的磁盘 revision 作为 CAS 基准（恢复侧对账用）。备份的 debounce 定时器 SHALL 按文档路径键控，MUST NOT 存在跨标签共享的单值（`multi-tabs` 的「保存粒度按标签隔离」）。

**工作备份的生命周期 SHALL 与 dirty 对齐**（本 change 新增的条款，依据见 change 的 design §5）：内存内容回到「与磁盘基准逐字节相同」时，该路径本次装载的工作备份 SHALL 被清除——手动保存成功、强制覆盖保存、另存为新文件、撤销 / 重做回到已保存基线、重新载入（放弃我的修改）、关闭标签时放弃修改、切换 vault 时放弃修改，全部 SHALL 清除对应的工作备份；仅在切换已提交但清理失败时保留并提示。未处置的恢复记录不受普通清理影响。MUST NOT 让一份不再对应当前未保存内容的备份在下次启动时弹出恢复提示：备份从「冲突待决时的罕见避险」变成「每次停止输入都会写的常规状态」之后，不清除会退化成「用户明明撤销 / 放弃了修改，下次启动却被追问要不要恢复」的系统性噪音（本 change 之前这条路径已存在，只是备份罕有落盘而少被看见）。

**app 内改名**（文件树菜单的重命名，含目录前缀改名）SHALL 把该路径的工作备份一并迁到新路径：旧路径的工作备份 SHALL 被清除，仍 dirty 的会话 SHALL 按新路径立即重新写入一份。备份与磁盘 revision 基准都按**路径**键控，而改名换的正是这个键——不迁的话旧路径会留下一份孤儿备份，下次启动弹出一个指向**已被改名、打不开**的文件的恢复提示，而新路径则落进「未登记磁盘版本」的不可保存态（r1 评审的 P2-2；本 change 把备份从「冲突待决时的罕见落盘」改成「每次停止输入满一个窗口就写」之后，这条路径从极窄变成常规暴露面）。

无落盘基准的 dirty 内容（未打开文件 / 未登记磁盘 revision）SHALL 显式跳过备份：备份的用途是经恢复入口把内容写回磁盘，而写回必须走保存链路（CAS 基准），为这类内容写备份只会留下无法闭环的恢复提示。（editable-non-md-files 后，已打开的非 md 文本文件均登记磁盘 revision，天然进入备份路径，不再是本条款的触发面。）

vault 装载完成后 webview SHALL 枚举当前 vault 的残留备份并逐个给出恢复提示：提示为 sticky（处置前不自动消隐），提供「恢复内容」与「丢弃备份」两个动作。「恢复内容」SHALL 打开该文件，并以备份记录的 revision 作为保存基准——MUST NOT 把恢复时刻的磁盘 revision 吸收为新基准——再把备份内容放入编辑器缓冲并保持未保存状态。磁盘在备份之后被外部修改时，随后的保存 SHALL 按 CAS 语义返回 `document_conflict` 并要求用户处置，MUST NOT 静默改写较新的磁盘版本；备份未记录基准（信封之前的老格式 / 元数据不可读）时 SHALL 同样以冲突收场，不得静默改写。「丢弃备份」SHALL 仅删除该提示对应的记录且不改动编辑器。若重启后同一路径有两条待处理记录，提示 SHALL 区分较早与较新，两者可独立处置。

备份的写入 MUST NOT 落在键入到绘制的路径上（ADR 0002 §6）：窗口到期才写、写入走异步 IPC，键击之间 MUST NOT 出现备份写入。

备份写入失败 MUST NOT 被静默吞掉。某路径的崩溃备份写入失败后，系统 SHALL 在文档区顶部显示一条 sticky 横幅（全局一条、不按 pane 复制；不自动消隐、不提供关闭 / 忽略出口），主文案 SHALL 为「未保存的修改暂时没有备份，关闭应用可能丢失。」；受影响文档数与至少一个受影响路径 MAY 作为次要信息附带，MUST NOT 以「崩溃备份 / 首个」等实现术语充当主文案。横幅 SHALL 提供「全部保存」动作（复用既有 `saveAllDirty` 链路）。横幅前景与背景的对比度 SHALL 满足 WCAG 2.x：正常文字 ≥4.5:1，动作钮边界 ≥3:1；light / dark / eink 三主题同判。light 的 `--danger` on `--danger-tint` 为 4.443:1，本横幅 SHALL 使用局部更深前景（不改编全局 `--danger`）达到门槛。保存成功使该路径转 clean 时，该路径的**写失败子条件** SHALL 被移除。横幅的在场条件是「写失败子条件成立 **或** 枚举失败子条件成立」；两个子条件都清除后横幅 SHALL 撤下。保存失败时横幅 SHALL 保留，并沿用既有保存失败反馈点名文档。存在未恢复的备份写失败时，界面 MUST NOT 出现「已备份」类成功语义。

受影响路径的标签 SHALL 在其读屏名与悬停提示上追加「备份失败」语义；MUST NOT 改变可见像素、图标或标签宽度。

备份写入失败 MUST NOT 阻断编辑、保存或关闭；备份仍按既有 debounce 与生命周期重试，下一次成功写入 SHALL 自动清除该路径的写失败子条件，不要求用户做任何操作，也不提供手动重试钮。

崩溃备份枚举（`recovery_list`）失败 MUST 同样可见：系统 SHALL 在同一条文档区横幅上给出「无法检查残留备份」**子条件**，并提供「重新检查」动作；重新枚举成功 SHALL 清除该子条件。该子条件 SHALL 与写失败子条件独立：写失败子条件清空 MUST NOT 撤下它；重新检查成功 MUST NOT 清除写失败子条件。该子条件 MUST NOT 被当作「没有残留备份」。

#### Scenario: 暂停期间留下备份

- **WHEN** 用户编辑一份已登记磁盘 revision 的文档后停止输入满 debounce 窗口，文档仍是 dirty（无冲突、无外部修改待决——本 change 之前这一步依赖自动保存暂停）
- **THEN** 该内容与当时的磁盘 revision（CAS 基准）被写入配置目录下的恢复目录（不写入 vault 内路径），常规部署下文件树与 watch 事件流不出现该文件
- （scenario 名保留自 M127 的自动保存暂停口径：暂停态已随自动保存整条移除，open spec 的 MODIFIED 块不允许改 scenario 名，改名通道是整条移除 + 新增；本条断言已按新触发口径重写）

#### Scenario: 非 md 文本的 dirty 内容照常备份

- **WHEN** 备份 debounce 到期而文档仍是 dirty，当前文档是已登记磁盘 revision 的非 md 文本文件
- **THEN** 其 dirty 内容与 CAS 基准照常写入恢复目录，下次启动出现该路径的恢复提示

#### Scenario: 无落盘基准不留备份

- **WHEN** 备份 debounce 到期，而当前文档未登记磁盘 revision（未打开文件的空态 / 新建文档）
- **THEN** 不写备份；下次启动不会出现该路径的恢复提示（该内容本来就没有任何保存路径可写回磁盘）

#### Scenario: 保存成功清除备份

- **WHEN** 曾经留下备份的文档保存成功（含强制覆盖保存与另存为新文件）
- **THEN** 对应备份被删除，下次启动不再提示

#### Scenario: 备份后磁盘被外部修改

- **WHEN** 备份写入之后、用户选择「恢复内容」之前，同一文件在磁盘上被外部程序修改
- **THEN** 恢复以备份记录的 revision 为保存基准（不吸收磁盘当前 revision），编辑器显示备份内容并保持未保存；随后的保存因基准与磁盘不一致返回 `document_conflict` 并给出恢复动作，磁盘上较新的版本不被覆盖

#### Scenario: 启动发现残留备份

- **WHEN** 应用启动并装载 vault 后，恢复目录存在该 vault 的残留备份
- **THEN** webview 给出 sticky 恢复提示（含文件路径与两个动作），用户处置前不自动消隐

#### Scenario: 恢复不静默覆盖磁盘

- **WHEN** 用户对残留备份选择「恢复内容」，且磁盘上的文件已被外部修改
- **THEN** 备份内容进入编辑器并保持未保存状态，磁盘不被立即改写；随后的保存按 CAS 语义返回冲突并要求用户处置

#### Scenario: 连续输入期间不写备份

- **WHEN** 用户在备份 debounce 窗口内持续输入（每次内容变化重置窗口）
- **THEN** 期间恢复目录里该路径的备份不变，直到真正停止输入满一个窗口（本条承接自被移除的「自动保存与暂停边界」的「连续输入不落盘」，约束对象由落盘改为备份写入）

#### Scenario: 放弃修改与撤销回到基线清除备份

- **WHEN** 某路径已经留下备份，随后用户的动作让内存内容回到磁盘基准（撤销 / 重做回到已保存内容，或经「重新载入（放弃我的修改）」/ 关闭标签放弃修改 / 切换 vault 放弃修改）
- **THEN** 清理成功时该工作备份被删除，下次启动不再提示恢复这份内容；恢复目录里 MUST NOT 留下一份内容已被用户明确放弃的备份

#### Scenario: app 内改名时备份随路径迁移

- **WHEN** 打开中的 dirty 文档已经留下崩溃备份，用户经文件树菜单把它改名（单文件改名，或目录前缀改名下的任一打开中会话）
- **THEN** 旧路径的工作备份被清除、仍 dirty 的会话立刻按新路径写入一份（内容与 CAS 基准随键迁移）；下次启动不对该工作备份弹恢复提示，且该文档改名后仍可正常保存（不落进「未登记磁盘版本」的不可保存态）

#### Scenario: 备份写失败横幅出现

- **WHEN** 某 dirty 文档的备份 debounce 到期，备份写入失败（恢复目录不可创建 / 磁盘满）
- **THEN** 文档区顶部出现 sticky 横幅（全局一条），主文案「未保存的修改暂时没有备份，关闭应用可能丢失。」，并含受影响的文档数与至少一个受影响路径作为次要信息；横幅不自动消隐；vault 内文档未被改写（备份 ≠ 保存）

#### Scenario: 多路径累积与逐条清除

- **WHEN** 两个路径先后备份失败，随后其中一个路径的备份写入成功
- **THEN** 横幅的受影响数从 2 变为 1，仍含未恢复路径；两个路径都成功后写失败子条件清空，且无枚举失败时横幅撤下

#### Scenario: 全部保存后风险消除

- **WHEN** 横幅在场，用户点击「全部保存」且保存成功
- **THEN** 内容落入 vault、受影响路径转 clean，写失败子条件清空；若无枚举失败子条件，横幅撤下（没有未保存内容就没有备份风险）；若枚举失败仍在，横幅保留并显示「无法检查残留备份」；若保存失败，横幅保留，并给出既有的保存失败反馈

#### Scenario: 转 clean 与改名清除写失败子条件

- **WHEN** 备份失败后用户撤销回基线、关闭标签放弃修改，或经文件树改名
- **THEN** 该路径的写失败子条件被移除；改名后新路径仍 dirty 且备份继续失败时，新路径出现在横幅里

#### Scenario: 枚举失败可见且可重试

- **WHEN** `recovery_list` 失败
- **THEN** 横幅出现「无法检查残留备份」子条件与「重新检查」动作；重新枚举成功后该子条件清除；期间 MUST NOT 把它当作「没有残留备份」；该子条件不影响写失败子条件

#### Scenario: 枚举失败不随写失败清空撤下

- **WHEN** 写失败子条件与枚举失败子条件同时在场，用户点击「全部保存」且保存成功
- **THEN** 写失败子条件清空，但横幅仍以「无法检查残留备份」保留；只有「重新检查」成功后横幅才撤下

#### Scenario: 备份失败时不出现成功语义

- **WHEN** 某路径的备份写入失败后，用户继续编辑该文档
- **THEN** 界面没有任何「已备份」/「备份成功」类成功提示；只有失败横幅与标签后缀表达备份状态

#### Scenario: 备份失败不阻断保存

- **WHEN** 备份写入失败期间用户按 ⌘S
- **THEN** 保存照常成功、磁盘内容更新；横幅只表达备份失败，MUST NOT 把保存说成失败

#### Scenario: 健康时不打扰

- **WHEN** 备份正常且没有残留枚举失败
- **THEN** 文档区无横幅、标签无备份失败后缀；文档区几何与既有基线一致

#### Scenario: 重启后下一次失败重现

- **WHEN** 备份失败后重启 app，用户再次编辑并等满备份窗口，备份仍失败
- **THEN** 横幅重新出现（写失败子条件不持久化，但重试不静默）；重启本身不凭旧状态弹横幅

### Requirement: 不可保存文档的保存反馈

编辑器 dirty 而当前展示文档没有落盘能力时（有路径但未登记磁盘 revision），手动保存（Cmd+S）MUST 给出可见反馈：说明该文档不支持保存，并指出脱离 dirty 的动作（撤销修改）。MUST NOT 静默返回。dirty 状态切换文件 / 切换 vault 的守卫提示同样 MUST NOT 建议「请先保存（Cmd+S）」这条在该状态下走不通的动作，SHALL 指向撤销修改。dirty 会拦截切换文件、切换 vault 与退出（M101 守卫），因此静默或误导性的守卫提示等价于把用户锁在一个没有出口的状态里。

崩溃备份 SHALL 对无落盘基准的 dirty 内容显式跳过（不写备份）：备份的唯一用途是经恢复入口写回磁盘，而写回必须走保存链路（CAS 基准），为这类内容写备份只会留下无法闭环的恢复提示。跳过是显式裁决，MUST NOT 表现为「静默地什么都没有」。

本条同时是防再犯的兜底：editable-non-md-files 后，已打开的非 md 文本文件可编辑且登记磁盘 revision（保存真实可达），当前可达的触发路径是「尚未读到快照的 md / 有路径但未登记磁盘 revision」；若未来再出现「可编辑但无磁盘 revision」的路径，本要求照旧生效。无 Tab 的空工作区不在此列：它结构性只读，MUST NOT 产生 dirty，`⌘S` 也没有保存目标（无操作、无提示）。

#### Scenario: 没有打开文件时的 Cmd+S 反馈

- **WHEN** 用户在没有打开任何文件时（空工作区）按 Cmd+S
- **THEN** 不出现任何提示、不发起写入；空工作区结构性只读，既没有 dirty 也没有保存目标（本 scenario
  名沿用旧锚点，正文按「不再可达的无路径 dirty」改准）

#### Scenario: 无落盘基准时切换守卫指向真正的出口

- **WHEN** 上述状态下用户点击文件树里的另一个文件（切换被 dirty 守卫拦下）
- **THEN** 守卫提示说明当前文档不支持保存，并指向撤销修改；MUST NOT 出现「请先保存（Cmd+S）」这类走不通的建议，当前文件保持不变

#### Scenario: 无落盘基准不写崩溃备份

- **WHEN** 备份 debounce 到期，而当前文档未登记磁盘 revision（尚未读到快照），且编辑器有 dirty 内容
- **THEN** 不写崩溃备份（也不排期任何自动落盘），且不产生恢复提示（该跳过为显式裁决，记录于 change non-md-readonly-open，触发面经 editable-non-md-files 收窄）

### Requirement: 文件级操作（删除 / 重命名 / 新建 / 定位）

系统 SHALL 提供以下后端命令，全部只作用于 vault 内路径，安全边界与读取链路同源
（`resolve_in_vault` 或其新建变体）：删除（`fs_trash_entry`）、重命名（`fs_rename_entry`）、
新建文件（`fs_create_file`）、新建目录（`fs_create_dir`）、系统文件管理器定位
（`fs_reveal_in_finder`）。

- 删除 SHALL 为**移到系统废纸篓**（用户可经系统通道恢复），MUST NOT 提供永久删除路径；
  废纸篓失败 SHALL 报错且 MUST NOT 留下部分删除状态。
- 重命名 SHALL 只支持同目录改末段名；目标已存在 MUST NOT 覆盖。
- 新建 SHALL 使用原子创建语义（`create_new` 或等价），撞名即拒绝。
- 新建/改名的末段名 SHALL 校验：非空、不含 `/`、不是 `.`/`..`、不命中 **`hidden` 档（含恒定临时文件模式）**。命中 `lazy` 档或用户规则的名字 MUST NOT 被拒绝（那是可见、可打开的名字，只是不进索引）。
- **无名字级写操作特判**（2026-10-17 节点 1 裁决）：删除 / 重命名 / 移动 / 新建 MUST NOT 对特定名字（含 `.git`）做额外拦截——是否可操作只取决于该名字是否在可见集里。`.git` 默认在 `hidden` 档，因此默认没有行、写操作被末段名校验拒绝（**已存在的**条目见下一条）；用户把它配置成可见后，它就是普通条目。
- **既有条目的 `hidden` 档判定**：删除的目标、重命名的**源**、移动的**源与目标路径**（含目标父段）命中 `hidden` 档 SHALL 返回 `fs_name_invalid`，文件系统不变。理由与上一条同源：这类条目在枚举结果里没有行，用户既看不到也点不到，删除 / 改名 / 移动它没有正当入口；这条判定同时是 `hidden` 档写入面的入口闸（隐藏的仓库配置文件可被改写 + 只读命令执行仓库配置 = 零批准执行链，2026-10-24 立项）。判定 SHALL 复用装载时那**一份**忽略策略，MUST NOT 自建名字名单（含 `.git` 的硬编码拦截）；用户把该名字配置成可见后，它与普通条目等价。
- **判定按文件系统身份，不按显示名**：`hidden` 判定 SHALL **大小写不敏感**——macOS 默认文件系统大小写不敏感，`.GIT` 与 `.git` 是同一个条目，按字符串大小写敏感判定会让变体路径整体绕闸（2026-10-24 r1 实证）。这一条只约束写入口；枚举分类的名字匹配口径不变（大小写敏感，见「全类型递归枚举」的已知边界）。既有目标 SHALL 还按**解析后的真实路径**判一次（`resolve_in_vault` 的 canonical 结果折回 vault 相对路径）——vault 内的可见名字可以是指向 `hidden` 条目的符号链接，字符串判定看不出来；删除用的是 canonical 路径，只判字符串会把真的是 `hidden` 的目录搬进废纸篓。
- 目标解析 SHALL 经新建变体（父目录沿用 `resolve_in_vault` 全部逃逸防护，末段名按上条校验），
  MUST NOT 为写操作放松 vault 边界。父目录补建时 SHALL 逐段拒绝 `hidden` 档名字；`lazy` 档名字允许作为父段（建出来的条目随该目录惰性）。
- 失败 SHALL 返回人话 `CommandError`（区分 `fs_not_found` / `fs_already_exists` /
  `fs_name_invalid` / `fs_trash_failed` 等错误码）。

#### Scenario: 删除进废纸篓且可恢复

- **WHEN** 用户确认删除文件 `a.md`
- **THEN** `a.md` 从 vault 消失并进入系统废纸篓；若废纸篓调用失败，文件保持原样并返回
  `fs_trash_failed`

#### Scenario: 改名撞名拒绝

- **WHEN** 重命名目标名与既有条目同名
- **THEN** 返回 `fs_already_exists`，两个条目逐字节不变

#### Scenario: 逃逸路径拒绝

- **WHEN** 任一文件级命令收到含 `..` 或绝对路径的输入
- **THEN** 返回 `fs_path_escape`，文件系统不变

#### Scenario: 忽略集名拒绝

- **WHEN** 新建 / 改名的末段名为 `.git` 或 `.DS_Store`
- **THEN** 返回 `fs_name_invalid`，文件系统不变

#### Scenario: 惰性档名允许

- **WHEN** 新建 / 改名的末段名为 `node_modules`（缺省配置下属惰性档）
- **THEN** 操作成功（该名字惰性可见、可打开，只是不进索引）

#### Scenario: 既有隐藏条目的删除 / 改名 / 移动拒绝

- **WHEN** 删除或改名的源、或移动的源路径命中 `hidden` 档（如 `.git/HEAD`、`sub/.git/x.md`、
  `.DS_Store`）
- **THEN** 返回 `fs_name_invalid`，源条目逐字节不变、目标路径不存在

#### Scenario: 移进隐藏目录拒绝

- **WHEN** 移动的目标路径某一段命中 `hidden` 档（如 `note.md` → `.git/objects/info`）
- **THEN** 返回 `fs_name_invalid`，`note.md` 仍在原位，隐藏目录下不出现新条目

#### Scenario: 配置成可见后既有条目按普通条目处理

- **WHEN** 用户把 `.git` 从 `hidden` 档移出（`vault.ignore` 里不再列为 `hidden`），对 `.git/HEAD`
  发起改名
- **THEN** 改名照常成功（判定随装载时的忽略策略走，MUST NOT 是硬编码 `.git` 名单）

#### Scenario: 大小写变体同样拒绝

- **WHEN** 删除 / 改名 / 移动的目标或源写成大小写变体（如 `.GIT`、`.Git/HEAD`，或新建 / 移动
  目标的父段写成 `.GIT`）
- **THEN** 返回 `fs_name_invalid`，文件系统不变（大小写不敏感的文件系统上它与 `hidden` 档
  命中是同一个条目）

#### Scenario: 符号链接指向隐藏条目不穿透

- **WHEN** vault 内的可见名字是指向 `hidden` 条目的符号链接（如 `repo-link` → `.git`、
  `doc-link.md` → `.git/config`），对它们发起删除 / 改名 / 移动
- **THEN** 返回 `fs_name_invalid`，链接与其真实目标都保持原样

### Requirement: app 内文件操作的 tab 联动

app 内发起的重命名命中打开中的文档时，前端 SHALL 就地 remap 打开 session 的路径（文件 = 单
session 替换；目录 = 其下全部打开 session 的前缀替换），保留 dirty 内容、revision 基准、滚动
与光标状态；本次改名的 watcher 回响 SHALL 按 invoke 发起时登记的 old→new 对（invoke 失败即撤）
做一次性归因抑制：`deleted:old` 与 `created:new` 两个事件都在 session 链路跳过（树与索引照常
收敛），MUST NOT 触发「已被外部删除」或「检测到外部修改」处置。抑制条目消费即清或超时即清，
MUST NOT 常驻。app 内发起的删除命中
打开中的文档时 SHALL 沿用既有 watcher 删除处置（tab 保留、提示内容未丢失、该路径的 dirty 内容
与其 CAS 基准照常留在崩溃备份里），
不另开分支。外部发起的删除/改名 SHALL 完全沿用 watcher 现状处置。

#### Scenario: app 内改名打开中的文件不误报

- **WHEN** 打开中的 `a.md`（含未保存修改）经右键菜单改名为 `b.md`
- **THEN** tab 就地变为 `b.md`，未保存内容与编辑状态保留，全程无「已被外部删除」与
  「检测到外部修改」提示

#### Scenario: app 内改名目录联动深层 session

- **WHEN** 目录 `sub` 经右键菜单改名为 `sub2`，且 `sub/deep/a.md` 打开中
- **THEN** 该 session 路径前缀替换为 `sub2/deep/a.md`，状态保留，无误报

#### Scenario: app 内删除打开中的文件沿用现状处置

- **WHEN** 打开中的 `a.md` 经右键菜单确认删除
- **THEN** tab 保留、sticky 提示内容未丢失（与外部删除同一处置），该路径的 dirty 内容与
  磁盘基准照常可按恢复入口取回

### Requirement: 局部 patch 写入

系统 SHALL 提供 `fs_patch_file(path, edits: [{old_string, new_string}], revision)` 库函数：对 vault 内既有文本文件应用一组编辑。每个 `old_string` SHALL 在**应用它的那一刻**的文本中**恰好命中一次**——零次或多次命中 SHALL 拒绝整组编辑并返回带命中次数与编辑序号的人话错误；编辑按数组顺序逐个应用（后一条看得到前一条的结果）；空 `edits` 或空 `old_string` SHALL 拒绝（空串没有唯一命中语义，MUST NOT 退化成插入）。替换后未触及部分 SHALL 逐字节不变（ADR 0003 §3 在 agent 写入侧的延伸）。image/binary 扩展名 SHALL 拒绝（沿用 `fs_read_only` 口径），判定先于任何 IO。

patch SHALL 携带调用方持有的 revision（SHA-256），与 `document_save` 同一套 compare-and-swap 口径：冲突返回 `document_conflict`，文件逐字节不变。

落盘 SHALL 走与保存**同一个写核心**（同目录 `.lumir-` 临时文件 + 原子 rename + ghost 重试），因此写入过程 MUST NOT 在文件树或 `fs:entry_changed` 事件流里产生临时条目（写盘方的自身标记被既有忽略集挡下）；patch 完成后 SHALL 有目标文件的一条 `modified` 增量进入事件流。被 patch 文件若有打开的编辑器会话，系统 SHALL 经该既有通路（`fs:entry_changed` 的外部变更分流：未 dirty 自动重载、dirty 交用户选择）同步编辑器内容，MUST NOT 绕过通路只改盘而不更新会话。

patch 的目标路径 SHALL 按 **`hidden` 档（含恒定临时文件模式，含任一祖先段）** 判定：命中 SHALL 返回 `fs_name_invalid`，判定 MUST 在读取文件内容与任何写入之前。这类条目在枚举结果里没有行（见「全类型递归枚举」），改写它等于静默改动用户看不见的东西——隐藏的仓库配置文件被改写 + 只读命令执行仓库配置即经此处走通（2026-10-24 立项）。判定 SHALL 复用装载时那**一份**忽略策略，MUST NOT 自建名字名单；用户把该名字配置成可见后，patch 按普通文件处理。判定 SHALL 按文件系统身份做（大小写不敏感 + 按 canonical 真身再判一次，口径同「文件级操作（删除 / 重命名 / 新建 / 定位）」的对应条款）：`.GIT/config` 与「可见名字是指向 `.git/config` 的符号链接」两种形态都 MUST 被拒。

#### Scenario: 唯一命中替换

- **WHEN** 对文件应用一个 `old_string` 唯一命中的编辑
- **THEN** 命中处被替换，文件其余部分逐字节不变（前后两段与原文 sha256 相同），revision 前进

#### Scenario: 非唯一命中拒绝

- **WHEN** `old_string` 在文件中出现零次或多次
- **THEN** 拒绝整组编辑（含数组中先前的合法编辑也不落盘），文件逐字节不变、revision 不变，错误中指明命中次数与编辑序号

#### Scenario: revision 冲突

- **WHEN** patch 携带的 revision 与当前文件不一致
- **THEN** 返回 `document_conflict`，文件不变，由调用方重读后重试

#### Scenario: image/binary 拒绝

- **WHEN** 目标路径的扩展名属于 image/binary 拒绝清单（如 `.png` / `.pdf` / `.zip`）
- **THEN** 返回 `fs_read_only`，不写入任何字节，且不因目标不存在而返回 `fs_not_found`

#### Scenario: hidden 档既有文件拒绝 patch

- **WHEN** patch 的目标路径命中 `hidden` 档（如 `.git/config`，或 `sub/.git/x.md` 这类祖先段命中）
- **THEN** 返回 `fs_name_invalid`，文件逐字节不变、revision 不变，且不进入读取内容之后的任何步骤；
  同一份策略下普通既有文件照常可 patch

#### Scenario: hidden 档的大小写变体拒绝 patch

- **WHEN** 目标写成大小写变体（如 `.GIT/config`；大小写不敏感的文件系统上它就是 `.git/config`）
- **THEN** 返回 `fs_name_invalid`，目标文件逐字节不变、revision 不变

#### Scenario: 符号链接指向隐藏文件拒绝 patch

- **WHEN** patch 的目标是 vault 内的符号链接，其 canonical 落点命中 `hidden` 档（如
  `doc-link.md` → `.git/config`）
- **THEN** 返回 `fs_name_invalid`，链接与其真实目标都逐字节不变

#### Scenario: 配置成可见后按普通文件 patch

- **WHEN** 用户把 `.git` 从 `hidden` 档移出（`vault.ignore` 里不再列为 `hidden`），对 `.git/config`
  发起 patch
- **THEN** 编辑照常落盘、revision 前进（判定随装载时的忽略策略走，MUST NOT 是硬编码 `.git` 名单）

#### Scenario: 临时条目不入事件流

- **WHEN** patch 落盘（写入临时文件并原子替换目标）
- **THEN** `fs:entry_changed` 流里只有目标文件的 `modified` 增量，不含任何 `.lumir-` 临时条目

#### Scenario: 打开中会话同步

- **WHEN** patch 命中一个已打开的文档
- **THEN** 编辑器内容经既有外部变更分流与该文件的新内容收敛（未 dirty 自动重载；dirty 时由用户选择重载或保留），MUST NOT 出现「磁盘已变而编辑器仍停在旧内容」的静默分歧

### Requirement: 新建文档（含内容，O_EXCL）

系统 SHALL 提供 `vault_create_file(path, content)` 库函数：按显式 vault 相对路径新建文档并写入内容，使用原子创建语义（`create_new`）——目标已存在 SHALL 返回 `fs_already_exists`，MUST NOT 覆盖既有文件或目录的任何字节。

目标 SHALL 经既有新建变体解析（父目录沿用 `resolve_in_vault` 的全部逃逸防护，末段名按内置忽略名校验）；父目录 MUST NOT 被隐式创建，不存在时返回 `fs_not_found`。路径的**父段** MUST NOT 命中内置忽略名（如 `.git/new.md`、`node_modules/x.md`）：建在忽略子树里的文件不出现在文件树里、用户也删不掉，属静默丢失。image/binary 扩展名 SHALL 拒绝（`fs_read_only`）。写入或落盘失败 SHALL 删除刚建出的文件，MUST NOT 留下半截内容。

#### Scenario: 新建成功且不覆盖

- **WHEN** 对不存在的路径调用一次 `vault_create_file`，随后对同一路径再调用一次
- **THEN** 第一次创建成功并写入内容；第二次返回 `fs_already_exists`，文件内容仍是第一次写入的那一份

#### Scenario: 非法目标各归其错误码

- **WHEN** 目标为不存在父目录下的路径 / 含 `..` 或绝对路径 / 末段或父段命中内置忽略名 / image-binary 扩展名 / 空路径
- **THEN** 分别返回 `fs_not_found` / `fs_path_escape` / `fs_name_invalid` / `fs_read_only` / `fs_path_invalid`，且文件系统上不出现任何新条目

### Requirement: 按需枚举目录

系统 SHALL 提供 `fs_scan_dir` command：给定 vault 相对目录路径，返回该目录的**一层**条目（相对路径、类型、大小、mtime、惰性标记），分类口径与「全类型递归枚举」完全同源（不显示档命中即丢弃、惰性档或用户规则命中出一行且惰性标记为 true、其余出一行且惰性标记为 false）。它 SHALL 只枚举这一层，MUST NOT 递归下钻；被惰性档或用户规则命中的子目录同样只出一行（祖先命中 ⇒ 子孙同样惰性，故其惰性标记恒为 true）。空相对路径 SHALL 表示 vault 根，只在本命令内特判解析到 canonical vault 根，不得放宽其它 vault 相对路径接口。

该命令是文件树展开**惰性目录**时的唯一取数通道：惰性条目的子孙不在装载时的枚举结果里（见「全类型递归枚举」），树 MUST NOT 把它们当作空目录渲染。对非惰性目录调用它同样合法（结果是该目录的一层枚举），但正常路径下树不需要这么做。Quick Open 的显式目录语境 SHALL 复用同一命令读取普通目录、lazy 目录与 vault 根；扫描结果 SHALL 只留在当前目录语境，不得补进普通搜索索引。

- **边界**：目标路径 SHALL 经与所有读取路径同源的 vault 内校验，MUST NOT 为按需枚举放松边界（绝对路径 / `..` / 符号链接逃逸一律拒绝）；目标不存在或不是目录 SHALL 返回人话 `CommandError`。
- **线程**：该 command 的 body SHALL NOT 占 IPC 主线程——展开一个条目数很大的目录时界面 MUST NOT 整段冻结（口径与 vault-workspace「vault 打开」的打开段一致）。
- **物化登记**：成功返回后 SHALL 把该目录登记进当前 vault 的「已按需展开集合」。该集合是「watch 增量事件流」判定惰性子树事件的唯一依据，SHALL 随 vault 装载重建、MUST NOT 跨 vault 串用。惰性档与用户规则的惰性目录共用同一个集合。vault 根本身不作额外的物化登记。
- **不改索引**：本次枚举出的条目 MUST NOT 被补进链接索引、附件索引或 Quick Open 普通搜索索引（见「全类型递归枚举」的确定性条款）。

#### Scenario: 展开惰性目录得到一层

- **WHEN** 默认配置下对 `node_modules` 调用 `fs_scan_dir`
- **THEN** 返回 `node_modules` 的直接子条目（如 `express`，惰性标记为 true），不含 `express` 的子孙

#### Scenario: 对可见目录调用同样合法

- **WHEN** 对一个未被任何档或用户规则命中的目录调用 `fs_scan_dir`
- **THEN** 返回它的一层条目，与装载时枚举里该目录的子条目集合一致（口径同源）

#### Scenario: 空相对路径读取 vault 根

- **WHEN** 以空相对路径调用 `fs_scan_dir`
- **THEN** 返回 vault 根的一层条目，与装载时枚举里的根直接子项一致，不递归、不作额外物化登记

#### Scenario: 越界路径拒绝

- **WHEN** 以 `../outside` 或绝对路径调用 `fs_scan_dir`
- **THEN** 返回 `CommandError`，不读取 vault 之外的任何内容

#### Scenario: 按需枚举不改索引

- **WHEN** 用户展开一个惰性目录，其中有 `tutorial.md`；随后别处文档里的 `[[tutorial]]` 重新解析，或在 Quick Open 普通搜索中输入 `tutorial`
- **THEN** wikilink 仍为 `unresolved`，普通搜索也不新增该 lazy 文件（展开与显式目录读取都是 UI 动作，MUST NOT 改变索引）

### Requirement: vault 内路径存在探测

系统 SHALL 提供 `fs_paths_exist` command：收一组 vault 相对路径，返回其中**确实存在**的那些。它存在的理由是「装载时的枚举结果不再是 vault 内文件的全集」——被用户规则命中的惰性条目（含其子树里的文件）在文件树里可见、可打开，却永不进枚举结果，因此任何「这个路径还在不在 vault 里」的判据都不能只看枚举集（消费方：会话恢复的「已删除」判定、阅读位置的存量键修剪）。

- **批量语义**：入参是一组路径，出参是存在的子集——MUST NOT 设计成单路径命令（两个消费点的候选数都不小：会话条目数、阅读位置镜像的键上限 `READING_POSITION_MAX_ENTRIES`；逐条调用会把 N 次 IPC 往返叠在装载路径上）。
- **边界**：每条路径 SHALL 经与读取路径同源的 vault 内校验；越界（绝对路径 / `..` / 符号链接逃逸）与不存在的路径一律**不出现在返回集合里**。**这是 fs-io「vault 内路径约束」的有意例外**：该约束针对的是「按路径**读取**」的接口（越界即 `CommandError`），而本命令是**批量二值探测**——越界与不存在对调用方同义（都不在 vault 内），逐条报错会让调用方无法区分二者、也没有任何处置差异。例外仅限「不逐条返回 `CommandError`」这一点：边界校验本身照旧执行，越界路径 MUST NOT 被 stat、MUST NOT 读到 vault 外的任何信息，也 MUST NOT 因此放宽任何读取路径的约束。
- **只读**：本 command MUST NOT 创建、改写或删除任何文件（ADR 0003 的「不改写源文件」不因它放宽）。
- **用途约束**：它是「枚举集之外的补充判据」，MUST NOT 被用来反向放宽枚举或索引的口径（惰性条目仍然不进索引）。

#### Scenario: 惰性目录里的文件被测为存在

- **WHEN** `.gitignore` 声明的 `.local/` 下有 `tutorial.md`（它不在枚举结果里），调用 `fs_paths_exist([".local/tutorial.md", "missing.md"])`
- **THEN** 返回集合只含前者；调用方（会话恢复 / 阅读位置）据此保留它

#### Scenario: 越界与不存在的路径不出现在返回集合里

- **WHEN** 以 `../../etc/passwd`、绝对路径或不存在的相对路径调用 `fs_paths_exist`
- **THEN** 它们都不出现在返回集合里，且不读取任何 vault 之外的内容、不产生任何写操作

### Requirement: 跨目录移动

系统 SHALL 提供后端命令 `fs_move_entry(root, from_rel, to_rel)`：源路径 SHALL 经 `resolve_in_vault` 解析（vault 内路径约束的全部逃逸防护），目标端 SHALL 复用新建变体的两段式解析（父目录经 `resolve_in_vault`、末段名经新建名校验）。目标撞名 MUST NOT 覆盖既有条目（写路径复查目标存在；该保证是「复查 + 极窄窗口」口径，不是原子保证，与既有重命名同纪律）。目标父目录 MUST 已存在，MUST NOT 隐式创建。跨卷移动 SHALL 如实报错（`fs_move_failed`），MUST NOT 静默退化为 copy+delete（不允许半移动状态）。app 内移动命中打开中的文档时，打开 session 的路径联动 SHALL 走 watch 增量事件流既有口径（与重命名同路）。

#### Scenario: 跨目录移动成功

- **WHEN** `fs_move_entry` 收到 `from_rel = "drafts/a.md"` 与 `to_rel = "notes/2026/a.md"`（两端均在 vault 内、目标父目录存在、目标不存在）
- **THEN** 条目移动到目标路径，源路径消失，返回移动后的 vault 相对路径

#### Scenario: 撞名不覆盖

- **WHEN** 目标路径已有同名条目时调用 `fs_move_entry`
- **THEN** 返回 `fs_already_exists`，源与目标均逐字节不变

#### Scenario: 逃逸路径拒绝

- **WHEN** `fs_move_entry` 的任一路径参数含 `..` 或绝对路径
- **THEN** 返回 `fs_path_escape`（或既有等价错误码），文件系统不变

#### Scenario: 跨卷如实失败

- **WHEN** 移动跨文件系统且底层 rename 失败
- **THEN** 返回 `fs_move_failed`；源与目标均不变，MUST NOT 出现源已删目标未建的半态

### Requirement: 二进制附件写入

系统 SHALL 提供 `fs_write_attachment(dir_rel, data_base64, source_mime)` command：
将 base64 解码后的剪贴板图片字节**转码压缩**后写入 vault 内指定**已存在**的相对目录，
返回 `{ path, name }`（最终 vault 相对路径与内容寻址文件名）。`dir_rel` SHALL 经
`resolve_in_vault` 全量逃逸防护（`..` 穿越、绝对路径、符号链接逃逸 MUST 拒绝），
MUST NOT 由调用方自觉保证；目录不存在时 SHALL 返回 `fs_not_found`，MUST NOT 隐式创建。

剪贴板字节解码后超过 50MB（与「二进制附件读取」同口径）时 SHALL 返回人话错误，
MUST NOT 分配对应内存。格式判定 SHALL 先于解码与尺寸判定（「不支持的类型」与「太大」是两条
互不遮盖的失败面）。转换策略：默认目标格式为 **WebP 无损**——`image/png` 输入转码、
`image/jpeg` / `image/webp` 原样落盘、`image/svg+xml` 输入先**栅格化成位图**再转码（MUST NOT
原样落盘 SVG 字节，安全边界见下方「SVG 源的栅格化与安全边界」），其余 `image/*` 子类型拒绝；
转换失败 SHALL 返回人话错误，MUST NOT 插引用留半截。转换口径 SHALL 由写入口的格式表唯一决定，
vault 附件写入与 harness 图片存储两条调用链 MUST 走同一个转换入口，MUST NOT 各自实现一遍转码
策略。

文件名 SHALL 为内容寻址形态 `pasted-<转码后字节 SHA-256 前 16 位十六进制>.<目标扩展名>`。
写入前 SHALL 先全 vault 按文件名探测：已存在即 MUST NOT 重复写盘，返回既有路径
（内容寻址保证同名同内容，按去重命中收敛）；探测后的写入仍撞名（并发竞态）时
MUST NOT 覆盖，同样按去重命中收敛。写入 MUST 为原子替换：内容先写入同目录临时文件
（`.{文件名}.lumir-{pid}`），再 rename 替换目标；写入或替换结果无法确认时 SHALL 返回
错误，MUST NOT 向用户报告成功。写入产生的文件系统变化 SHALL 经既有 watch 增量事件流
自然扩散（文件树刷新等消费方走既有口径）。

#### Scenario: 转码写入成功并可读回

- **WHEN** `fs_write_attachment("notes", <合法 png 的 base64>, "image/png")`，目录
  `notes/` 存在、全 vault 无同名文件
- **THEN** 落盘 `notes/pasted-<hash16>.webp`：字节为 WebP 格式、解码后像素与源 png
  逐像素一致（无损）；`<hash16>` 等于落盘字节的 SHA-256 前 16 位；返回的 `path` / `name`
  与该文件一致；同一相对路径经 `fs_read_attachment` 读回逐字节一致

#### Scenario: 全 vault 同名去重

- **WHEN** 同一 png 内容在第二个目录再次调用（全 vault 已存在其转码后同名文件）
- **THEN** 不重复写盘（首贴位置的文件 mtime 不变），返回既有路径

#### Scenario: 超限拒绝

- **WHEN** 解码后超过 50MB 的 base64 载荷
- **THEN** 返回人话错误，目标路径无任何文件创建或修改

#### Scenario: 目录不存在与逃逸路径拒绝

- **WHEN** `dir_rel` 不存在 / 为 `../../etc` / 绝对路径 / 指向 vault 外的符号链接
- **THEN** 返回 `CommandError`（目录不存在为 `fs_not_found`），不写入任何 vault 外内容、
  MUST NOT 隐式创建目录

#### Scenario: 不支持的输入格式

- **WHEN** `source_mime` 为 `image/x-unknown` 等未支持子类型
- **THEN** 返回人话错误，不猜扩展名、不落盘

### Requirement: 附件图片格式表的单一真源

vault 附件写入与 harness 图片存储共用的**可写入源图片格式** SHALL 由**一张表**定义（源 MIME →
是否转码 / 落盘扩展名）：允许的源格式集合、落盘扩展名集合、读回名字的合法扩展名集合与读回 MIME
SHALL 全部从这张表派生，MUST NOT 各自维护第二份清单。落盘扩展名之外的名字 MUST 被读回入口拒绝；
表外扩展名 MUST NOT 被推回成「某个合法 MIME」。

前端 SHALL 从同一张表的镜像派生「可引用格式」判定（引用路径的预检、缩略图读回的 MIME 映射），
并由一条**跨层漂移断言**把前端派生的读数与后端表的源格式集合、落盘扩展名集合逐项对账：任一侧
增删改一项而另一侧没跟，断言 SHALL 失败。引用路径的格式预检 SHALL 与后端表同口径，MUST NOT 在
预检与后端之间留下「前端放行、后端拒绝」的合法输入差集（后端拒绝仍作为最后一道闸保留，但只能
命中坏字节一类不可预检的失败）。

#### Scenario: 两侧漂移即红

- **WHEN** 后端表新增一个源格式（或改一个落盘扩展名），前端镜像没跟
- **THEN** 漂移断言失败并指出两侧集合的差异，CI 的 `pnpm test` 判红

#### Scenario: 落盘扩展名的读回面

- **WHEN** 读回一个落盘扩展名不在表内的引用名（如 `pasted-<hash16>.png`）
- **THEN** 名字形态校验拒绝它；MIME 推回返回「无」而不是猜一个子类型

#### Scenario: 表内格式的行为不变

- **WHEN** `image/png` / `image/jpeg` / `image/webp` 三种源格式各写一次
- **THEN** 行为与收敛前逐字节一致：png 转码 WebP 无损、jpeg / webp 原样，落盘名 `pasted-<hash16>.<ext>`

### Requirement: SVG 源的栅格化与安全边界

写入口收到 `image/svg+xml` 时 SHALL 先把它**栅格化成位图**，再走既有的 png→WebP 转换与内容寻址
落盘链路：落盘文件 SHALL 是 `pasted-<hash16>.webp`（位图），**MUST NOT 原样落盘 SVG 字节**，也
MUST NOT 引入 SVG 专属的落盘扩展名 / 读回分支 / 缩略图分支（读回侧、投递与恢复因此零改动）。

栅格化 SHALL 遵守以下安全边界：

1. **外部资源 MUST NOT 被加载**：SVG 里的 `href` 一律不当文件路径解析——`file:` URI、绝对路径、
   相对路径与 `http(s)` 引用 MUST NOT 触发任何文件读取或网络请求；解析器默认的「把 href 当本地
   路径读取」行为 MUST NOT 保留。`data:` URI 是内联载荷（零 I/O），SHALL 照常渲染。
2. **尺寸 MUST 有上限**：以 viewBox / width / height 换算出的位图尺寸 SHALL 把最长边夹到一个固定
   上限（本实现取 4096 像素），短边按同一比例缩（不改变长宽比）。上限 MUST 在**分配位图之前**
   生效——50MB 的输入字节上限拦不住「小字节、大画布」。
3. **产物 MUST 是位图**：栅格化只产出 PNG 字节交回既有转换入口；任何路径 MUST NOT 把 SVG 源码
   回传给前端、也 MUST NOT 用 `innerHTML` 内联 SVG。
4. **字体是环境依赖**：`<text>` 的渲染 SHALL 使用系统字体，渲染结果是**引用那一刻的快照**
   （与编辑器预览可能不同形），这属接受的语义，MUST NOT 当作缺陷处理。

栅格化失败 SHALL 走写入口既有的错误码族（解析失败 / 画布尺寸非法 → `attachment_decode_failed`，
PNG 编码失败 → `attachment_encode_failed`），MUST NOT 落盘任何文件、MUST NOT 插半截引用。

#### Scenario: svg 转码写入并读回

- **WHEN** `fs_write_attachment("", <合法 svg 的 base64>, "image/svg+xml")`，vault 根存在、
  全 vault 无同名文件
- **THEN** 落盘 `pasted-<hash16>.webp`：字节是 WebP 位图（不是 SVG 文本）、解码后尺寸等于
  viewBox（未超上限时）；返回的 `path` / `name` 与该文件一致；同一份 svg 再写一次命中内容寻址
  去重（`fresh = false`）

#### Scenario: 巨大 viewBox 被夹取

- **WHEN** svg 的 viewBox 是 `0 0 100000 100000`（输入字节很小）
- **THEN** 位图最长边是上限值（4096），短边按同一比例缩；MUST NOT 按 viewBox 原尺寸分配内存

#### Scenario: 外部 href 不被读取

- **WHEN** svg 里是 `<image href="/绝对路径/某图.png">` 或 `href="../../x.png"`，且该文件真实存在
- **THEN** 渲染结果里不含该文件的内容（不进位图）；`data:` URI 的内联图片照常渲染

#### Scenario: 畸形 svg 被拒

- **WHEN** `source_mime` 是 `image/svg+xml` 而字节不是合法 SVG（畸形 XML / 非 UTF-8 / 根元素不是
  `svg`）
- **THEN** 返回 `attachment_decode_failed`，目标目录零文件创建或修改

#### Scenario: 位图三档行为不变

- **WHEN** `image/png` / `image/jpeg` / `image/webp` 三种源格式各写一次
- **THEN** 行为与本次改动前逐字节一致：png 转码 WebP 无损、jpeg / webp 原样，落盘名
  `pasted-<hash16>.<ext>`

### Requirement: vault 外只读读取通道

系统 SHALL 提供 `fs_read_external` command：按**绝对路径**读取一个 vault 外的文本文件内容，供
`quick-open` 的 vault 外只读会话使用。它是本仓**唯一**一条允许读取 vault 外文件的接口，且 SHALL
只服务「用户显式输入了一条绝对路径」这一种触发（MUST NOT 用于目录扫描、批量读取、后台任务或任何
自动发现）。

入参校验 SHALL 全部在 Rust 侧完成（MUST NOT 由 webview 保证），逐条为：

- 入参 SHALL 是绝对路径；相对路径、裸文件名与含 `..` 段的路径一律拒绝；
- 目标 SHALL 经归一化后是**常规文件**——归一化 SHALL 跟随符号链接（否则 `/tmp` 这类本身是符号链接
  的常见路径会被误拒）；目录、设备文件与不存在的路径一律返回人话 `CommandError`；
- 目标大小 SHALL 不超过既有文本读取上限（50MB，与 vault 内文本读取共用同一个常量，MUST NOT 另写
  一个数值）；
- 内容 SHALL 按 UTF-8 解码；非法 UTF-8 SHALL 返回与 vault 内文本读取**同一组**错误码与同一套人话
  措辞，MUST NOT 发明平行错误码（错误码到文案的映射表只应有一份）。

返回的 payload SHALL 只含内容，MUST NOT 含磁盘 revision、MUST NOT 含 mtime——外部会话不保存、
不参与监听，这两个字段没有消费者。payload 类型 SHALL 经 ts-rs 导出至 `src/bindings/`。

该 command MUST NOT：列举目录、通配、递归、读取目录项、创建 / 改写 / 删除任何文件。它 MUST NOT 改变
vault 状态（未打开 vault 时同样可用——它不依赖 vault）。它 MUST NOT 被设计成「把任意目录当 vault」
的入口。

**与既有约束的关系（边界必须能各自读懂）**：`fs-io` 既有的「vault 内路径约束」继续逐字有效——
所有按 vault 相对路径读取的接口仍拒绝绝对路径 / `..` / 符号链接逃逸，本增量 MUST NOT 放宽其中任何
一条。本命令不参与枚举、索引、监听与保存链路；vault 内文件若要读，仍走既有接口（调用方按「路径
是否落在 vault 根之下」决定走哪条，判据只在前端装配层一处）。

#### Scenario: 绝对路径文本文件可读

- **WHEN** 以 `/tmp/lumir-probe/notes.md`（存在、常规文件、合法 UTF-8、小于 50MB）调用
  `fs_read_external`
- **THEN** 返回文件全文；不产生任何写操作，vault 状态不变

#### Scenario: 目录与非绝对路径拒绝

- **WHEN** 分别以 `/tmp`（目录）、`notes.md`（相对路径）、`/tmp/../etc/passwd`（含 `..` 段）调用
- **THEN** 三次都返回人话 `CommandError`，不读取任何内容

#### Scenario: 超限与非法编码拒绝

- **WHEN** 以一个超过 50MB 的文本文件、以及一个 GBK 编码的文本文件调用
- **THEN** 前者返回大小超限的人话错误（不分配对应内存），后者返回与 vault 内读取同码的编码错误；
  两次都不静默替换字符

#### Scenario: 既有 vault 内接口不被放宽

- **WHEN** 以 `../../etc/passwd` 或一个 vault 外绝对路径调用既有的 vault 内读取接口
- **THEN** 仍返回路径越界错误（「vault 内路径约束」逐字不变）；vault 外读取只经本增量新增的 command

### Requirement: 保存应答的归属与迟到响应

保存结果 SHALL 只对**发起这次保存时的那份文档**生效。每次保存发起时 MUST 随路径捕获两项
归属凭据：该路径的**装载世代**与本次保存的**在途 token**。应答（成功或失败）落地时 MUST
先核对这两项凭据，任一不符即整体丢弃——写入结果、CAS 基准、dirty 状态与用户可见提示都必须
停留在当前文档自己的状态上。

下列事件 MUST 使该路径上的旧保存凭据整体失效（装载世代推进、该路径的在途标记撤下）：

- **vault 复位**：切换 / 重新打开 / 重新定位 vault（`vault-workspace` 的切换语义）会把全部
  路径上的文档一起换掉，旧 vault 的保存应答 MUST NOT 落到新 vault 的同名相对路径上。
- **同一路径的文档重新打开**：读快照成功并登记 CAS 基准（`noteOpened`）之后，此前发出的
  保存应答 MUST NOT 覆盖刚登记的基准。
- **app 内改名**：旧路径与改名后的新键上的旧保存应答都 MUST 失效；改名不改字节，CAS 基准
  仍按既有口径迁移。

旧应答失效后 MUST NOT 产生任何状态变化：MUST NOT 写 revision（CAS 基准）、MUST NOT 清
dirty 或清除崩溃备份、MUST NOT 弹「已保存 / 保存冲突 / 已被外部删除 / 保存失败」提示、
MUST NOT 改动缓冲区或选区。

在途保存标记 MUST 按 token 绑定，MUST NOT 只按路径整键归属：旧保存在任何时刻收尾（成功 /
失败 / `finally`）MUST NOT 撤下同一路径上**新保存**的在途标记。失效事件之后，同一路径的新
文档 SHALL 可以立即发起自己的保存，不被仍未收尾的旧保存挡住。

失效判据 MUST 是**路径级**的：打开新标签或打开别的文档 MUST NOT 让其他标签在途的保存作废
（MUST NOT 用全局装载世代号做保存应答的失效判据）。没有失效事件的正常保存，其成功推进与
失败处置（冲突的两个恢复动作、`fs_not_found` 的另存入口）MUST NOT 因本要求改变。

强制覆盖保存（拉取磁盘当前 revision → 写入两段）MUST 在每一段 await 之后用同一套凭据复查；
归属已失效时 MUST NOT 继续发起写入，MUST NOT 把返回的 revision 应用到新文档上。

#### Scenario: 切 vault 后同名文档收到迟到的成功应答

- **WHEN** vault A 的 `README.md` 保存已发出、应答仍在途；用户放弃修改并切换到 vault B，
  打开同名 `README.md` 并登记了 B 的 CAS 基准；随后旧应答成功返回 A 的 revision
- **THEN** 该应答被整体丢弃：B 文档的 CAS 基准仍是打开时登记的那一个，dirty 标记与缓冲区
  不变、不出现「已保存」提示；B 文档随后的 ⌘S 携带 B 的基准发出，不产生假 CAS 冲突

#### Scenario: 切 vault 后同名文档收到迟到的冲突应答

- **WHEN** 与上一场景相同的交错，旧保存的应答以 `document_conflict`（或 `fs_not_found`）失败
- **THEN** 新 vault 的同名文档上 MUST NOT 出现任何冲突 / 另存提示，dirty 与缓冲区不变；
  新文档自己之后的冲突仍按既有处置给出 sticky 提示与两个恢复动作

#### Scenario: 同一路径重新打开后旧应答到达

- **WHEN** `a.md` 的保存在途，同一路径被重新打开（读快照成功并登记新基准），旧应答随后返回
- **THEN** 旧应答被丢弃，重新登记的基准不被覆盖；下一次保存使用重新登记的基准

#### Scenario: app 内改名后旧应答到达

- **WHEN** `a.md` 的保存在途，用户在 app 内把 `a.md` 改名为 `b.md`（CAS 基准迁到新键），
  旧应答随后返回成功或失败
- **THEN** 旧应答 MUST NOT 写入新键的基准、MUST NOT 清 `b.md` 的 dirty、MUST NOT 在 `b.md`
  上弹出任何提示；`b.md` 的下一次保存使用迁移过来的基准

#### Scenario: 旧保存收尾与新保存交错

- **WHEN** 旧保存的在途标记已因失效事件撤下，同一路径的新文档已发起自己的保存；旧保存随后
  收尾（成功、失败或 `finally`）
- **THEN** 新保存的在途标记仍在：再按 ⌘S 不会发起并行的第二次写入；新保存自己的应答照常
  推进基准并清 dirty

#### Scenario: 打开新标签不影响其他标签的在途保存

- **WHEN** 标签 A 的保存在途，用户打开标签 B（装载事务开始、B 读快照并登记基准），随后 A
  的保存成功返回
- **THEN** A 的保存照常闭环（基准推进、dirty 清除、提示只说 A）；B 的基准与状态不受影响

#### Scenario: 强制覆盖保存的失效窗口

- **WHEN** 用户选择「强制覆盖保存」后，在读磁盘基准或写入的 await 期间发生 vault 复位 /
  同路径重开 / 改名
- **THEN** 覆盖链不再继续发起写入或丢弃已返回的结果；新文档的 CAS 基准不被旧覆盖应答覆盖，
  也不出现成功的覆盖提示

### Requirement: vault 外目录的一层只读列举

系统 SHALL 提供独立的 `fs_list_external_dir` command：仅在 Quick Open 用户显式输入以 `/` 结尾的绝对目录时，只读列出该目录的**直接子文件和直接子目录**。本命令 MUST NOT 复用或放宽 `fs_read_external`，后者仍只读取单个常规文件且不得读取目录项。

入参校验 SHALL 全部在 Rust 侧完成：路径 MUST 为绝对路径且不得含 `..` 段；目标 SHALL 经 `canonicalize`（跟随符号链接）后为目录；不存在与不可读 SHALL 返回可区分的人话 `CommandError`。返回的每项 SHALL 只含规范化绝对 `path` 与 `kind: file|dir`，不得携带无消费者的 size、mtime、lazy 或 revision；结果 SHALL 按 path 确定排序，payload 类型 SHALL 经 ts-rs 导出。

该 command MUST 只枚举一层，MUST NOT 递归、通配、watch、建立或补写任何索引、创建/改写/删除任何文件，也不得依赖或改变 vault 状态。目录扫描结果 SHALL 只服务当前显式目录语境，不得进入普通搜索索引。

#### Scenario: 外部目录只列直接子项

- **WHEN** 对一个包含直接文件、直接子目录及更深层后代的 vault 外绝对目录调用 `fs_list_external_dir`
- **THEN** 只返回直接文件与直接子目录的 `path + kind`，顺序确定，不含更深层后代，不产生任何写操作

#### Scenario: 非绝对、穿越与非目录拒绝

- **WHEN** 分别以相对路径、含 `..` 段的绝对路径、不存在的路径或常规文件调用 `fs_list_external_dir`
- **THEN** 均返回人话 `CommandError`；不读取目录项、不打开文件、不产生任何写操作

#### Scenario: 文件读取接口不放宽

- **WHEN** 对目录调用既有 `fs_read_external`
- **THEN** 仍按「不是常规文件」拒绝；目录列举只经新增的独立 command

### Requirement: 进程内 CAS 写互斥

所有「读当前字节 → 比对 → 落盘」的 CAS 写路径 SHALL 共用**一把进程内互斥**，把整段（取 stat 快照 → 读字节 → 比对 → 写 tmp → `sync_all` → rename → 回读 revision）串行化，使同进程内的第二个写者必然看到第一个写者造成的变化并拿到冲突信号，MUST NOT 静默覆盖先写者。覆盖路径 SHALL 至少含编辑器保存（`save_document`）、局部 patch（`fs_patch_file`，`vault_patch` 用它）与两条「检查目标是否已存在 → rename」的路径（`rename_entry` / `fs_move_entry`）；冲突信号沿用既有错误码与文案（CAS 路径 `document_conflict`，改名 / 移动路径 `fs_already_exists`），MUST NOT 新增错误码或改写提示文案。

落盘后回读的 revision SHALL 在同一段互斥内完成，返回值因此描述的是本次写入自己的结果。

**已知边界**：该互斥是**进程内**的。两个 Lumir 实例同时写同一文件时仍只有 rename 前重取 stat 的守卫（窗口收窄到微秒级、不为零），本能力 MUST NOT 被读成跨进程保证；平台原子排他改名不在本批范围。附件内容寻址写入（靠 `RejectExisting` 去重，同名即同内容）与新建路径（`create_new` / `create_dir` 的内核原子语义）SHALL NOT 被纳入这把锁——它们没有「后写者覆盖先写者」的丢失面。

#### Scenario: 同基准并发写恰好一方成功

- **WHEN** 进程内两个写者以同一 revision 基准同时对同一文件发起保存或局部 patch
- **THEN** 恰好一方成功并返回新 revision，另一方拿到 `document_conflict` 且一个字节都不写；落盘内容是胜者的完整结果

#### Scenario: 落败方不静默覆盖

- **WHEN** 两个写者的写入窗口重叠（后写者在先写者落盘前已通过自己的校验）
- **THEN** 后写者因为整段互斥而必然读到先写者造成的新内容，冲突信号 MUST 交回调用方，MUST NOT 出现「两边都返回成功、后写者静默覆盖先写者」

#### Scenario: 同目标改名恰好一方成功

- **WHEN** 进程内两个写者把不同源改名 / 移动到同一个目标名
- **THEN** 恰好一方成功，另一方拿到 `fs_already_exists`，目标内容是胜者的完整内容，落败方的源文件原样保留

### Requirement: 恢复记录与异步读写归属

系统 MUST 绑定库的本次装载和具体记录。正文与保存基准 SHALL 一次读取；已脏、等待读取时编辑、装载失效或打开未成功时不得回填或推进基准。外部变更只应用于来源仍有效的文档，迟到的旧读取不得覆盖新结果。待恢复记录在明确丢弃或有可靠内容接手前不得删除。两份未处理且无法新增时保护已有内容并显式提示，不阻止编辑和手工保存。

#### Scenario: 旧提示与后来编辑

- **WHEN** 恢复提示仍在时继续编辑再点旧丢弃
- **THEN** 新工作备份仍在，过期操作不得作用到新记录

#### Scenario: 迟到恢复

- **WHEN** 恢复期间继续键入、切库或同路径重开
- **THEN** 不替换新缓冲，不能把旧内容和新基准组合保存

#### Scenario: 旧库事件或乱序

- **WHEN** 外部重读期间切库重开，或两次读取倒序返回
- **THEN** 不得回退到旧快照，仍对本次有效外部变更作正常处理
