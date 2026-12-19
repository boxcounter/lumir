# Proposal: 精简 chrome——content tips 四条、modeline 去语法编码与语言钮、设置页新增界面语言、上下文标签去前缀改功能说明

- Change ID: slim-chrome-tips-modeline-dec19
- 日期: 2026-12-19
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：Alex 2026-12-19 批准（原话：『其他的我没有异议，请你安排』；修订：保留总行数与图片尺寸）

Alex 2026-12-19 节点 1 裁决：其余落位口径「没有异议」按推荐通过。唯一修订：`.modeline-meta` 不整段删除——**保留总行数与图片读数**（「图片 · 宽×高 · 文件大小」，D546 / D547、`imageModelineText`），只删语法（文件类型）与编码两项；「vault 外 · 只读」后缀（D577）删除，由标签锁形图标与可访问名承担。`D208` 原地改写为只含行数的新文案；本 change 的新键按节点 1 分配取 D1363–D1369（可用段 D1363–D1369）。实现按 `tasks.md` 执行。

## Why

Alex 在 2026-12-19 的界面走查里对 content pane 共享 tips、modeline、设置页语言入口与 Harness 上下文标签给出四条裁决。现状（本 worktree）：

- **content pane 共享 tips**：`src/workspace-tips.ts:25-63` 的 `FEATURES` 现在有六条，依次是 outline、quick-open、wikilink、split-pane、close-pane、toggle-sidebar。现行 living spec `openspec/specs/pane-layout/spec.md:203-209` 与 `openspec/specs/first-run-onboarding/spec.md:54-58` 把六条写死，并禁止「`⌘/` 查看全部等系统通用提示」。
  这条禁令来自 Alex 2026-11-28 的裁决「首启 tips 只保留 Lumir 特有功能，删除系统通用快捷键」（`openspec/changes/archive/2026-11-28-make-no-tab-empty-workspace-nov28/proposal.md:66`）；同一份 proposal 的 What Changes（同文件 `:30`）把 `⌘/` 与文件内查找、设置、vault 切换并列为通用快捷键——这是起草 agent 的误归类：`⌘/` 在 `src/keys.ts:880` 绑定的是 Lumir 自有命令 `app.describe-bindings`（键位速查面板，命令标签见 `src/command-meta.ts:91`）。
  本 change 修正这条误读：只对「查看快捷键」的 `⌘/` 放行，其余通用项（文件内查找、设置、vault 切换等）仍 MUST NOT 出现；11-28「只保留 Lumir 特有功能」的原则不推翻。
- **modeline**：右段由 `src/shell.ts:208-262` 依次建出 `modelineMeta`、`modelineVersion`、`modelineContentWidth`、`modelineLineNumbers`、`modelineTheme`、`modelineLanguage`（append 在 `:262`）。语法 / 行数 / 编码由 `src/main.ts:5031-5047` 的 `syncModelineMeta` 经 D208 写入；同一元素同时写图片读数（`imageModelineText`，`src/image-viewer.ts:71` 起；D546/D547）与 vault 外只读后缀（D577，`src/main.ts:5045`）。语言指示钮声明在 `src/shell.ts:82-86`、建在 `:252-259`，点击监听在 `src/main.ts:3972`，`applyLanguage` 在 `:3949-3953` 写它的文本 / title / aria-label / hidden。`src/modeline.ts:55` 的 `identityView` 与 `:97` 的 `createTitlebarIdentity` 只负责标题栏标识块与窄窗退入右段的版本号段，不填 `modelineMeta`。
- **view.language-cycle 的其他入口**：命令 id 与默认绑定在 `src/keys.ts:930`（`Cmd-Shift-L`，`docKey: D318`），命令标签在 `src/command-meta.ts:115`（`labelKey: D646`），分发在 `src/main.ts:4655`；`src/keys.ts:493` 把它列入全局命令清单。除 modeline 语言钮外没有第二个 UI 入口，只有键位面板 / `[keys]` 重绑这条命令路径；没有原生菜单项。
- **设置页**：`src/settings-panel.ts:1856-1915` 的「阅读」节只有内容区域宽度 range 与 Harness 栏宽控件，没有语言项；`SettingsPanelDeps`（`:1783-1795`）只有 `contentWidth` 与关闭回调，没有语言端口。`src/settings-panel.ts:2024` 的 `relabel` 已挂在 `onRelabel`（`:4041`），面板打开时切换语言会自动重取文案。现行 `openspec/specs/settings/spec.md:786` 明确禁止语言项在面板渲染 / 写回，`openspec/specs/ui-language/spec.md:125-129` 的入口条款写的是命令 + modeline 语言钮。
- **Harness 上下文标签**：`src/harness-panel.ts:7312-7362` 的 `renderChipText` 用 D332 / D333 / D373 渲染可见文本（`src/copy-data.ts:706-713`、`:846-849`），三条都带「Context: 」/「上下文：」前缀；`title` 只写完整路径（`:7335`），非窄宽度会清掉 `aria-label`（`:7360`），无文件态会清掉 `title` 与 `aria-label`（`:7318-7319`），窄宽降级只显示文件名（`:7346-7357`）。实际注入面见 `src/harness-context.ts:1-12` 的头注释与 `:55-74` 的 `assembleHarnessContext`：永远只有路径，未带引用卡片时再加视口**行范围**，M412 起不注入该范围原文；模型需要正文时用 `vault_read`。受保护态 D1235 在 `src/copy-data.ts:3282-3285`。

## 已裁决输入（Alex 2026-12-19；本提案不重新设计）

1. **content pane 共享 tips**（`src/workspace-tips.ts` 的 `FEATURES`）：删除 wikilink（Knowledge links，D1042/D1094）、split-pane（D1109/D1112）、close-pane（D1110/D1113）三条；新增「查看快捷键」一条，命令 `app.describe-bindings`（`src/keys.ts:880`，⌘/），格式与其他条一致（右侧 token 由 `glyphForCommand` 从默认绑定派生）。结果为四条：大纲、快速打开、文件树、查看快捷键（顺序提议见下，建议查看快捷键放末位）。零消费者文案按「变更默认直接切断」删除。
2. **modeline**：删除右段的语法（文件类型）与编码两项；**节点 1 修订：保留总行数与图片读数**（`.modeline-meta` 不整段删除——文本文档显示总行数、图片显示「图片 · 宽×高 · 文件大小」，D546 / D547、`imageModelineText` 保留）；「vault 外 · 只读」后缀（D577）删除，由标签锁形图标与可访问名承担。删除语言指示钮 `modelineLanguage`（`src/shell.ts:82-86`、`:252` 起）及其点击循环；保留行号钮、主题钮、栏宽、版本号、路径、大纲指示段。核实 `view.language-cycle` 命令是否还有其他入口，若命令本身保留需说明。
3. **设置页**：`src/settings-panel.ts` 新增语言设置项，写回 `[ui] language`（现设置页没有语言项）；外观与现有设置项同族，切换即时生效的口径参照既有设置项。statusline（modeline）不再保留任何语言入口。
4. **Harness composer 上下文标签**（`src/harness-panel.ts:7312-7358`；D332 / D333 / D373 在 `src/copy-data.ts:707-713`、`:846-849`）：可见文本去掉「Context: 」/「上下文：」前缀——正常态「notes/…/a.md · 视口 12–40 行」，引用卡片态「notes/…/a.md」，无文件态「未打开文件」；受保护态 D1235 不变；窄宽度降级为文件名的既有行为不变。hover（`title` 与读屏名）改为功能说明，必须说清只发路径与行号、不发文件内容、模型需要时自行读取（实际注入面见 `src/harness-context.ts` 头注释与 M412；模型读取工具为 `vault_read`）：
   - 正常：「发送时告诉模型你在看哪里：{完整路径} 第 {from}–{to} 行。只发送路径与行号，不发送文件内容；模型需要时会自行读取。」
   - 带摘录：「发送时告诉模型当前文件：{完整路径}。只发送路径；你摘录的内容会随消息一起发送。」（用户界面不出现「引用卡片」这个内部词）
   - 无文件：「打开文件后，发送时会告诉模型你正在看的文件和位置。」
   - en 版由起草方按同义起草（见下文案表）。ctx 用量读数（D334 / D335 一类「Context: used/limit tokens」）不改。

## What Changes

### 1. content pane 共享 tips：四条（Outline、Quick open、File tree、View shortcuts）

- `src/workspace-tips.ts` 的 `FEATURES`（`:25-63`）删掉 `wikilink`、`split-pane`、`close-pane` 三条，删除其零消费者文案键 D1042 / D1094 / D1109 / D1112 / D1110 / D1113（`src/copy-data.ts` 与 `文案-Copy.md` 同步删）；`TipFeature.id` 联合（`:13`）也去掉这三个 id。
- 在 File tree（`toggle-sidebar`）之后新增第四条：`id: "describe-bindings"`，标题「查看快捷键」/「View shortcuts」，说明按下方文案表的 D1367，token 为 `{ kind: "key", command: "app.describe-bindings" }`，右字形由 `glyphForCommand(..., true)` 从默认绑定表派生（默认 ⌘ /，`src/keys.ts:880`），MUST NOT 在源码硬编码。
- 顺序固定为 Outline → Quick open → File tree → View shortcuts（第 4 条 = 查看快捷键）。首启、普通无 Tab、空 vault 与双 pane 共用 `createWorkspaceTips`，一处改动四处生效；`HARNESS_FEATURES`（`:67` 起）与 Harness 空态的两条不动。
- 负向断言改准：`⌘/` 查看快捷键是 Lumir 自有命令 `app.describe-bindings` 的入口，属允许项；文件内查找、设置、vault 切换等其它系统通用快捷键仍 MUST NOT 出现；MUST NOT 出现 Open note / New note 按钮，也不以右键新建提示凑数。
- 涉及 requirement：`pane-layout` 的「无标签文档 pane 的空工作区」、`first-run-onboarding` 的「首启工作区初始构成」MODIFIED；`harness` 的「Harness 空态 tips 与显式新建会话焦点」MODIFIED（仅把对照条数六→四）。

### 2. modeline：删语法 / 编码与语言指示钮，保留总行数、图片读数与其余控件

- **保留 `.modeline-meta`，只删语法与编码**：`src/shell.ts:65-66`（类型）、`:208-209`（创建）、`:262`（append）、`:282`（返回对象）与 `src/style.css:796` 的规则都保留；`src/main.ts:5031-5047` 的 `syncModelineMeta` 与 `onRelabel` 调用（`:5066`）也保留。文本分支只输出总行数：去掉 `session.mode` / `codeLanguageOfPath` 的语法名落点（`:5038-5041`）与 D208 里的 `{language}` / `UTF-8`，D208 原地改写为只含行数的文案（zh `{lines} 行` / en `{lines} lines` / enOne `{lines} line`）。图片分支的 `imageModelineText` / D546 / D547 保留。「vault 外 · 只读」后缀的追加（`src/main.ts:5043-5045` 与 D577）删除。`src/modeline.ts:72` 等处「拼在『语法 · 行数 · UTF-8』之后」的注释改准为「拼在 `.modeline-meta` 的总行数之后」。
- 删除 `.modeline-language`：`src/shell.ts:82-86`（类型）、`:252-259`（创建）、`:262`（append）、`:286`（返回对象）；`src/main.ts:3949-3953` 的指示钮写入与 `:3972` 的点击监听；`src/style.css` 里所有 `.modeline-language` 选择器（`:811`、`:857`、`:863`、`:869` 附近）。`applyLanguage` 的 `<html lang>` 写入、`runRelabels()`、`editor.refreshPreview()` 保留（唯一施加点不变）。
- 右段删除语言钮后剩五个元素，沿用现有相对顺序：`.modeline-meta` → `modelineVersion`（仅窄窗）→ `modelineContentWidth` → `modelineLineNumbers` → `modelineTheme`。宽窗下版本号在标题栏标识块；窄窗（<640px）时版本号仍拼在 `.modeline-meta` 的总行数文本之后（`modelineText` 的前导「 · 」保留，原位置不必移动）。行号钮 / 主题钮 / 栏宽入口的点击、快捷键、初始 hidden 与读屏名口径不变。
- `view.language-cycle` **命令保留**：默认绑定 ⌘⇧L（`src/keys.ts:930`）、命令标签 D646（`src/command-meta.ts:115`）、分发（`src/main.ts:4655`）与键位面板条目都不删；删除的只有 modeline 语言指示钮。命令与设置页的界面语言设置项共用同一条切换路径（同一施加点 `applyLanguage` + 同一配置写回）；不新增原生菜单项。
- 节点 1 已裁决保留范围：`.modeline-meta` 不整段删除，保留总行数与图片读数（D546 / D547、`imageModelineText`），只删语法 / 编码（D208 改写为只含行数）；「vault 外 · 只读」后缀（D577）删除，其标记由标签锁形图标与可访问名承担（`multi-tabs` 的「vault 外只读标签的可见标记」，不改那条 requirement）。
- 涉及 requirement：`ui-design-system` 的「应用骨架布局」「产品名与版本号常显」「行号指示钮」、`ui-language` 的「运行期语言切换与单一施加点」「语言切换入口与指示钮」、`keymap-commands` 的「界面语言切换命令（view.language-cycle）」、`content-width` 的「设置与 modeline 调宽入口」MODIFIED。

### 3. 设置页新增界面语言设置项（写回 `[ui] language`，即时生效）

- `src/settings-panel.ts` 的「阅读」节（`:1856-1915`）末尾新增「界面语言」/「Interface language」设置项，标签 + 两档可键盘选择的选项（`zh` / `en`；选项文本用 endonym「中文」/「English」，不随界面语言译文），并带一句说明（D1369）。外观与既有设置项同族（使用既有 `.lumir-set-*` 控件样式与间距，不新增平行样式源）。
- 语义：选择另一档即**即时生效**——走 `applyLanguage` 的唯一施加点（`<html lang>` + `runRelabels()` + `editor.refreshPreview()`）并立即经通用通道 `config_set_ui_value` 写回 `[ui] language`；写回失败沿用既有降级：运行期语言不回滚、弹 D319 toast（`src/main.ts:3965-3968` 同一口径）。它 MUST NOT 进入设置 Draft / 脏判定 / 关闭放弃确认 / 页级还原 / `settings_apply`；保存请求进行中与其它编辑控件一起禁用；关闭面板不回滚已切换的语言。
- 实现形态：`SettingsPanelDeps`（`src/settings-panel.ts:1783-1795`）新增语言端口（例如 `language: { current(): Language; set(next: Language): void }`），由 `src/main.ts` 注入；`set` 与 `view.language-cycle` 共用同一条切换路径（把当前 `cycleLanguage` 拆出 `setLanguage(lang)` 供命令 / 设置项共用，命令仍按 `nextLanguage` 循环）。`settings-panel.ts` MUST NOT 自己新增 `<html lang>` 写入者或第二份配置写回逻辑。
- 面板打开期间切换语言：既有 `relabel`（`:2024`）经 `onRelabel`（`:4041`）立即重取面板自身文案、设置项标签 / 提示与当前值；焦点留在该设置项，面板不关闭、草稿不丢。
- 删除 `modelineLanguage` 后，`applyLanguage` 不再写指示钮；零消费者键 D317（`src/copy-data.ts:648-651`，唯一源码调用点是该钮，见 `src/main.ts:3950`）删除。
- 涉及 requirement：`settings` 的「设置面板的形态、范围与阅读栏宽例外」、`ui-language` 的「语言切换入口与指示钮」「运行期语言切换与单一施加点」、`keymap-commands` 的「界面语言切换命令（view.language-cycle）」、`content-width` 的「设置与 modeline 调宽入口」MODIFIED。

### 4. Harness 上下文标签：去前缀，hover / 读屏名改成功能说明

- 可见文本（`src/harness-panel.ts:7312-7362`）：正常态 = `{路径} · 视口 {from}–{to} 行` / `{path} · viewport lines {from}–{to}`，路径按 `collapseMiddleDirs` 折叠；消息携带引用卡片时 = `{路径}` / `{path}`；无文件态 = 「未打开文件」/「No file open」；受保护态仍用 D1235 原文；窄宽降级为文件名、受保护 / 无文件态任何宽度都可见的既有行为不变。即改写 D332 / D333 / D373 的 zh/en 文案（去掉前缀），不新建可见文案键。
- hover 与读屏名：正常态、带摘录态、无文件态的 `title` 与 `aria-label` 均取功能说明（读屏名不再依赖可见文本）；带摘录态含完整路径，且不出现「引用卡片」这个内部词；受保护态保持现状（D1235 文本 + title、无 aria-label）。无文件态不再清空 `title` / `aria-label`，改为写入无文件态功能说明。窄宽度降级时 `title` / `aria-label` 仍保留完整路径与行范围的功能说明。
- 功能说明按已裁决文案（zh 原文见「已裁决输入」第 4 条；en 见下方文案表）；实际注入面不变：`src/harness-context.ts:55-74` 只组 `path` + 可选 `viewport_range`，M412 起不含原文，模型需要正文用 `vault_read`。ctx 用量读数 D334 / D335 等不改。
- 涉及 requirement：`harness` 的「上下文注入与可见性」「Harness composer、空态与运行提示排版」MODIFIED。

### 文案表（新键最终 D1363–D1369；节点 1 原分配 D1354–D1357、D1363–D1365，合并 master 后顺延；D208 原地改写）

**修改既有键（原地改，不换号）**：

| 键 | zh | en |
|---|---|---|
| D332 | `{path} · 视口 {from}–{to} 行` | `{path} · viewport lines {from}–{to}` |
| D333 | `未打开文件` | `No file open` |
| D373 | `{path}` | `{path}` |
| D208 | `{lines} 行` | `{lines} lines`（enOne：`{lines} line`） |

D1235、D334、D335 与 ctx 读数相关键不改；D208 只留行数（`{language}` 与 `UTF-8` 片段删除）。

**新键（节点 1 原分配 D1354–D1357、D1363–D1365，合并 master 后最终 D1363–D1369）**：

| 键 | 用途 | zh | en |
|---|---|---|---|
| D1366 | tips 第 4 条标题 | 查看快捷键 | View shortcuts |
| D1367 | tips 第 4 条说明 | 打开键位速查，查看全部快捷键。 | Open the keyboard shortcuts reference to see every shortcut. |
| D1368 | 设置项标签 | 界面语言 | Interface language |
| D1369 | 设置项说明 | 切换后立即生效，并写回配置文件。 | Takes effect immediately and is saved to the config file. |
| D1363 | 上下文标签 hover · 正常态 | 发送时告诉模型你在看哪里：{path} 第 {from}–{to} 行。只发送路径与行号，不发送文件内容；模型需要时会自行读取。 | Tells the model where you are looking when you send: {path}, lines {from}–{to}. Only the path and line numbers are sent, not the file content; the model reads the file itself when it needs to. |
| D1364 | 上下文标签 hover · 带摘录态 | 发送时告诉模型当前文件：{path}。只发送路径；你摘录的内容会随消息一起发送。 | Tells the model the current file when you send: {path}. Only the path is sent automatically; the text you quoted is sent along with your message. |
| D1365 | 上下文标签 hover · 无文件态 | 打开文件后，发送时会告诉模型你正在看的文件和位置。 | Once you open a file, sending will tell the model which file you are looking at and where. |

**删除（零消费者，直接切断；编号不复用）**：D1042、D1094、D1109、D1112、D1110、D1113（tips 三条的三对标题 / 说明）；D317（modeline 语言钮的唯一文案）；D577（「vault 外 · 只读」后缀，节点 1 已裁决）。D208 原地改写（不删），D546 / D547 保留。

### 机器可判定的验收断言（摘要；完整验收与反向必红见 tasks.md）

| 项 | 必须为真的断言（可机械判定） |
|---|---|
| tips 数量 / 顺序 | 首启、普通无 Tab、空 vault、双 pane 四处 `.workspace-tips-item` 均四条，`data-tip` 顺序 `outline → quick-open → toggle-sidebar → describe-bindings`；旧三条 id 不在场；Harness 空态仍恰好两条 |
| tips 文案 / 快捷键 | 第 3 条「文件树」/「File tree」说明 D1353 不变、token = `glyphForCommand('view.toggle-sidebar', true)`；第 4 条标题「查看快捷键」/「View shortcuts」、说明为 D1367、token = `glyphForCommand('app.describe-bindings', true)`（默认 `⌘ /`），按 ⌘/ 打开键位速查；旧文案键 D1042 / D1094 / D1109 / D1112 / D1110 / D1113 不在 `COPY` 与源码；文件内查找 / 设置 / vault 切换等通用项仍不在 tips 中 |
| modeline 元素 | `.modeline-language` 不在 DOM（`querySelector` 为 null）；`.modeline-meta` 在场（文本文档为总行数，图片为图片读数）；右段子元素顺序 = `.modeline-meta` → `.modeline-version`（仅窄窗）→ `.modeline-content-width` → `.modeline-line-numbers` → `.modeline-theme`；三主题 / 520px 窄窗无横向溢出、无遮挡；行号钮与主题钮的点击 / 快捷键照旧 |
| modeline 文本 | 宽窗打开 `a.md` 时 `.modeline-meta` 只显示总行数（如 `7 行` / `7 lines`），不含语法名 / `UTF-8`；图片标签仍显示 `图片 · 宽×高 · 文件大小`（D546 / D547、`imageModelineText`）；vault 外只读会话无「vault 外 · 只读」后缀（D577 删除）；窄窗 <640px 时版本号仍在 `.modeline-meta` 之后、栏宽入口之前（保留前导「 · 」）；`.modeline-language` 相关选择器不再命中 |
| 设置语言项 | 「阅读」节有「界面语言」/「Interface language」设置项，两档 `zh` / `en`，初始值 = `document.documentElement.lang` 对应档；选另一档后 `<html lang>` 立即变为 `zh-Hans` / `en`、界面文案同步换语言；`[ui] language` 经 config_set_ui_value 写回；面板无未保存修改、关闭不弹放弃确认；重开仍为新语言；`settings_apply` patch 不含 `ui.language`；保存中禁用；写回失败弹 D319 且运行期语言不回滚 |
| 设置页内即时重取 | 面板开着时切换语言：标题 / 三节标题 / 控件标签 / 设置项标签与提示即时换新语言；设置项当前值正确、焦点留在该设置项；面板不关、草稿不丢 |
| 语言入口 | `view.language-cycle` 与默认 ⌘⇧L 仍生效；`[keys]` 重绑 / 解绑行为不变；modeline 无语言指示钮；无原生菜单新增项 |
| 上下文标签可见文本 | 正常态 `notes/…/a.md · 视口 12–40 行`（合成 fixture；无「Context: 」/「上下文：」前缀，路径按折叠口径）；带摘录态只有路径；无文件态「未打开文件」/「No file open」；受保护态 D1235 不变；窄宽降级为文件名；ctx 读数 D334 / D335 等不变 |
| 上下文标签 hover / 读屏名 | 正常态 `title` 与 `aria-label` = 功能说明（含完整路径与行号；「只发送路径与行号，不发送文件内容；模型需要时会自行读取。」）；带摘录态 = 只发送路径 + 摘录随消息发送，且不含「引用卡片」；无文件态 = 打开文件后会告诉模型…；`title` / `aria-label` 与可见文本字符串不同（受保护态 D1235 除外）；读屏树取到说明 |
| i18n | D332 / D333 / D373 在 copy-data 与 `文案-Copy.md` 逐字一致且无前缀；D208 改为只含行数（en / enOne 同步）；新键 D1363–D1369 双列出齐、占位名两列相等；旧键 D317、D577 与其它零消费者键删净；D546 / D547 保留；`copy.test.ts` 与 CJK 字面量门禁通过 |
| 反向必红 | 每条新增 / 修改断言都有变异体实测红 → 恢复绿的读数（落 `.local/missions/slim-chrome-tips-modeline-dec19/mutations.md`） |

## 节点 1 已确认的落位口径（Alex 2026-12-19）

Alex 2026-12-19：其余口径「没有异议」按推荐通过；唯一修订是第 5 条（保留总行数与图片读数）。

1. **tips 顺序与第 4 条文案**：四条按 Outline → Quick open → File tree → View shortcuts 排列，查看快捷键放末位；标题用「查看快捷键」/「View shortcuts」，说明草案「打开键位速查，查看全部快捷键。」/「Open the keyboard shortcuts reference to see every shortcut.」。
2. **设置页落位与控件**：界面语言放在「阅读」节末尾（不新增第四节 / 不引入 TAB 或侧边导航）；用原生 `<select>`（沿用 `.lumir-set-select` 同族控件）呈现 `中文` / `English` 两项 endonym；标签 + 一句说明（文案见文案表）。
3. **设置项的即时生效口径**：选另一档即切换并写回，不进设置 Draft / 脏判定 / 关闭确认 / 页级还原 / `settings_apply`，保存中禁用，写回失败沿用 D319 toast 且不回滚；面板打开时切换按既有 `onRelabel` 重取自身文案。参照的「既有设置项」按设置页现有的即时提交项（阅读栏宽）口径取。
4. **`view.language-cycle` 保留（已确认）**：保留命令与默认 ⌘⇧L、命令标签 D646、键位面板条目；只删 modeline 语言指示钮与 D317。
5. **`.modeline-meta` 保留范围（节点 1 已裁决，修订）**：不整段删除；保留总行数与图片读数「图片 · 宽×高 · 文件大小」（D546 / D547、`imageModelineText`），只删语法（文件类型）与编码两项；「vault 外 · 只读」后缀（D577）删除，由标签锁形图标 + 可访问名承担（`multi-tabs` 的「vault 外只读标签的可见标记」）。`D208` 原地改写为只含行数（保留编号）。
6. **modeline 右段顺序 / 版本号落点**：保留现有相对顺序：`.modeline-meta`（总行数 / 图片读数）→ 版本号退让段（仅窄窗）→ 栏宽入口 → 行号钮 → 主题钮；窄窗版本号仍拼在总行数文本之后，`modelineText` 的前导「 · 」保留。
7. **上下文标签 hover 英文稿与实现口径**：D332 / D333 / D373 原地改（去前缀），hover 三条用 D1363–D1365；正常 / 带摘录 / 无文件三态的 `title` 与 `aria-label` 都设成功能说明（受保护态保持 D1235 现状）；无文件态不再清空 `title` / `aria-label`。英文按文案表，zh 逐字照 Alex 原话。
8. **同一 requirement 的顺带改准（非行为变更）**：重写 `settings` 的那条 requirement 时，把它漏记而已归档生效的 Harness 栏宽控件（`content-width` 的「Harness 栏宽的入口与持久化」）一并写进「阅读」节；`ui-language` 的 Purpose 行（`openspec/specs/ui-language/spec.md:5`）仍提 modeline 语言钮，属 capability 级说明、不进 requirement delta，归档后另做一句话清理。

## Non-goals

- 不实现代码、不改 `src/`、不改 `openspec/specs/**` living spec、不 git commit（本制品只到节点 1 提案）。
- 不删 / 不改 `view.language-cycle` 的命令语义与默认绑定（节点 1 已确认保留）；不新增快捷键、不再新增原生菜单项。
- 不删总行数读数与图片读数（D208 改写后只含行数；D546 / D547、`imageModelineText` 保留，节点 1 修订）；只删语法 / 编码与「vault 外 · 只读」后缀（D577）。
- 不改 Harness 上下文注入协议（M412 仍只发路径与行范围、不发原文）；不改 `vault_read` / 工具集 / wire schema / 会话留存格式；不改 ctx 用量读数（D334 / D335 等）。
- 不改 content tips 的结构、样式、读屏语义、容器查询退让与首启生命周期；不改 Harness 空态两条；不改「通用提示不回流」除 `⌘/` 外的其它禁令。
- 不改主题钮 / 行号钮 / 栏宽入口 / 标题栏标识块 / 侧栏 / 大纲指示段的既有行为与快捷键；不改 `[ui] language` 配置 schema、默认值与启动回落口径；不改 Rust 设置写通道或 `settings_update` 白名单（`ui.language` 已在白名单，`src-tauri/src/settings_guard.rs:157`）。
- 不新增配置字段 / 持久化字段 / 新命令 / 新快捷键；新文案编号只用节点 1 分配的 D1363–D1369（D208 原地改写），零消费者文案直接删除，不做兼容或别名。
- 视觉基线不在提案阶段更新：先给 Alex 看旧 / 新截图，批准后才 `--update`（见 tasks §7）。
- 不顺手清理与本 change 无关的既有规格陈旧句；`quick-open` 场景里「vault 外 · 只读」标记的语义由多标签锁形图标承担，不改该 capability。

## Impact

- 影响的 specs：`pane-layout`、`first-run-onboarding`、`ui-design-system`、`ui-language`、`keymap-commands`、`settings`、`content-width`、`harness`。
- 影响的代码 / 系统：`src/workspace-tips.ts`、`src/shell.ts`、`src/modeline.ts`（注释）、`src/main.ts`、`src/settings-panel.ts`、`src/harness-panel.ts`、`src/harness-context.ts`（注释）、`src/copy-data.ts`、`文案-Copy.md`、`src/style.css`；以及 `tests/unit/**`、`tests/visual/scenes/**`、`scripts/acceptance/scenarios/**`、`scripts/acceptance/COVERAGE.md`、`scripts/lumir-skill-capabilities.json`。
- 不涉及 Rust / 配置 schema / 持久化 / bindings。
- 视觉：多张 modeline / 空态 tips / 首启 / Harness 上下文标签的整页或元素基线会变化；**旧 / 新截图先送 Alex 过目，批准后才 `--update`**（人肉裁决点，见 tasks §7）。
- 关联约束：ADR 0002 §6（`syncModelineMeta` 保留但只输出总行数，删去语法 / 编码派生，不新增键入路径常驻监听）；无障碍（原生控件、`aria-label` 与可见文本分离、`role=region` 的 tips 读屏语义保持不变）；「变更默认直接切断」（旧 tips 条目 / 旧文案键 / 指示钮 DOM / CSS 一并删除，不留兼容层）；信息卫生（示例路径只用 `notes/…/a.md` 这类合成名）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 tip `1ea374d6`；合并 master `c6b5ab9b` |
| released | 否 | 本批不打包（Alex 2026-12-19：另开会话专门打包） |
| machine PASS | 是 | master `c6b5ab9b`：`scripts/gate.sh quick` `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0；`scripts/gate.sh visual` `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0；push 后 master `c143a3f0` CI visual / docs-check / rust / perf 均 success（runs 50466223330 / 50466223416 / 50466223324 / 50466223361）；日志副本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/slim-chrome-tips-modeline-dec19-evidence/` |
| native PASS | 是 | 1309 / 55 / 1307 / 1305 / 107 / 81 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/slim-chrome-tips-modeline-dec19-evidence/acceptance/2026-12-19/`）；121 / 121g 的首跑失败归类为场景 oracle 缺陷，另由 fix-121g-drag-select-dec19 修复 |
| archived | 是 | 归档提交 `8ba287f2`；`--archived` PASS（13 条 MODIFIED，对比 205 段） |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

归档前五要件：
1. 方案已批准：Alex 2026-12-19 节点 1（见本文件顶部，修订：保留总行数与图片尺寸）；实现期追加裁决「可以更新按内容宽度显示，没打开文件时modeline隐藏行数」与「这个新截图不用给我……直接更新基线」，均已记入 tasks。
2. 独立评审：强档 reviewer 三轮——507c6623 needs-changes / hold（环境漂移基线 + 记录不一致）→ 892db081 clean / merge → 1ea374d6（二次合并 master 增量）clean / merge；评审文件副本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/slim-chrome-tips-modeline-dec19-evidence/reviews/slim-chrome-tips-modeline-dec19/reviewer-verdict.md`。
3. tasks：全部勾选。
4. 门禁与真机：见上表；反向必红 26 条有效变异，`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/slim-chrome-tips-modeline-dec19-evidence/missions/slim-chrome-tips-modeline-dec19/mutations.md`；基线逐张归因 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/slim-chrome-tips-modeline-dec19-evidence/reviews/slim-chrome-tips-modeline-dec19/baseline-triage.md`。失败归类：首跑真机 55 的 doc-title 不随语言重建为产品缺陷（c8f111a3 修复）；1309 / 55 / 1307 的其余失败为测试 oracle 缺陷；121g 为场景 oracle 缺陷（另项修复）；worker 会话 cargo-test / perf-fixture-tests 为环境 INVALID（lead 会话复跑 17/17 PASS）。
5. 规格对账：见归档后段的归档前读数。

归档后：归档提交 `8ba287f2`；包装器输出「Specs updated successfully.」；归档后修链 0 处（扫过 10 篇 Markdown / 0 条相对链接；openspec-links PASS 786 条）；lumir skill 无变化；`--archived slim-chrome-tips-modeline-dec19` PASS（2026-12-19，13 条 MODIFIED，对比 205 段，人工恢复 0 段，声明认领 0 段）。归档前读数：validate --all --strict `Totals: 35 passed, 0 failed (35 items)`；openspec-archive-check 门禁模式 PASS（归档队列 1 项均有唯一条目）；docs-check PASS。归档后另行清理 `ui-language` Purpose 行里的 modeline 语言钮表述（proposal 落位口径第 8 条）。放行依据：机器 + 独立评审放行（本节五要件）。