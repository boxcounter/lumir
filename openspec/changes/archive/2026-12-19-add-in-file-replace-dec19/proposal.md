# Proposal: 在文件内搜索面板加入「替换 / 全部替换」

- Change ID: add-in-file-replace-dec19
- 日期: 2026-12-19
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 基线: `9142afc7`（分支 `dsh-62b80bd3-c1b6`）

> **节点 1（提案评审）：通过**（Alex，2026-12-19）。R1–R4 全部采纳推荐：
> R1 默认键位 `⌥⌘F`（`Cmd-Alt-KeyF`）；R2 面板打开即两行；R3 选区不在匹配上时直接替换下一处；
> R4 「全部替换」为全文档。批准范围：本 proposal 与 `specs/in-file-search/spec.md` 的增量；
> 实现期以 What Changes / Non-goals 为界，不得静默扩 scope。
>
> 先前已裁决（Alex，2026-12-19）：交互沿用现有 `⌘F` 面板的编辑器风格（面板加替换输入框 + 「替换」「全部替换」），
> 不做 Emacs query-replace 的逐个确认；不支持正则，匹配口径保持字面 + 大小写开关。

> 命名澄清：本 change 的「替换」是文件内搜索面板的字符串替换。已归档 change
> [`register-replace-widget-contracts-nov27`](../../archive/2026-11-27-register-replace-widget-contracts-nov27/proposal.md)
> 登记的是 live preview 的 `Decoration.replace` 装饰 / widget 契约，与本 change 无关，两者不要混名。

## Why

文件内搜索面板现在只读：它能用 `⌘F` 找到匹配、计数并逐个跳转，但 living spec 明确写着
「面板 MUST NOT 提供替换入口（不放替换字段、不暴露 `replace*` 命令）：v1 的能力集不含替换」
（[in-file-search spec](../../../specs/in-file-search/spec.md) 的「搜索能力集与匹配口径」；其 Purpose 亦记
「替换不在能力集内（v1 有意留白）」）。实际后果是：用户在一个文档里找到多处要改的字面时，只能
关掉面板、逐处手工选改再重搜一次；「全部替换」这类批量修改没有落点。这是本次要补上的产品缺口。

本次把文件内搜索从 v0 的只读查找推进到 v1 的「查找 + 替换」，仍只影响 `in-file-search` 一个 capability；
不改变 Lumir 的编辑模型（仍是 CodeMirror 缓冲区 + 既有 dirty / 撤销 / 保存链路），不触碰任何源文件格式
（ADR 0003 §3 铁律）。

## What Changes

逐条对应 `specs/in-file-search/spec.md` 的增量：

1. **能力集扩到替换（改写「搜索能力集与匹配口径」）**：面板在查找行之外提供替换输入框与
   「替换」「全部替换」两个按钮；能力集仍是封闭清单——查找、全匹配高亮、上一个、下一个、
   区分大小写、匹配计数、单次替换、全部替换。**不做正则、整词、仅选区 / 仅当前块**；匹配口径
   仍是字面 + 大小写开关，替换串按字面插入（`$1` / `$&` / 反斜杠不是转义或捕获引用），替换串可为空
   （等价于删除匹配）。查询或替换串在输入事件时即生效，不等回车。
2. **替换入口与键位（新增「替换入口与键位」）**：新增统一键位层命令 `app.search-replace-open`，
   `global` 作用域，默认 `⌥⌘F`（键位 token `Cmd-Alt-KeyF`），进 `[keys]` 可重绑 / 解绑、
   `app.describe-bindings` 可查，来由（`doc`）写明取 macOS Find and Replace 惯例、不取 Emacs `M-%` 的原因。
   触发它 SHALL 打开 / 唤起同一个搜索面板并把焦点与选区放到替换输入框；`⌘F` 的既有语义不变，
   仍把焦点放到查找输入框。裁决记录与理由见下文「节点 1 已裁决的交互口径（R1–R4）」。
3. **替换语义（新增「替换的执行语义」）**：单次「替换」改当前匹配（选区不在匹配上时改下一处，
   详见裁决点 3）；「全部替换」一次改**全文档**所有匹配（不受选区、视口或计数 1000 上限限制，
   无级联、无分批）。「全部替换」是**单个事务、单个撤销步**：一次 `⌘Z` 逐字节还原替换前文档，
   且不连带撤销之前的编辑；单次「替换」也各是一个独立撤销步。替换**只改编辑器缓冲区**，经既有
   dirty 判定（文档全文与保存基准比较）与保存链路（`⌘S` / 保存全部）落盘，MUST NOT 直接写盘、
   自动保存或绕过撤销栈 / 只读防线。替换后（以及撤销 / 重做后）高亮、匹配集合与计数立即按新文档重算；
   无匹配时显示 `0/0`，导航与两个替换动作进入禁用态。当前会话不可编辑时（`editable === false`，
   含 vault 外只读标签）查找 / 导航照常，但「替换」「全部替换」为禁用态且任何替换动作都不改文档。
4. **面板键位与 IME（改写「面板关闭与焦点归还」）**：替换输入框内 `Enter` = 「替换」、
   `⇧Enter` = 上一个匹配；查找输入框仍是 `Enter` = 下一个、`⇧Enter` = 上一个。两个输入框共用
   同一份 `imeEnterAdmission` 与组合事件跟踪：输入法组合期与确认拍内（`compositionend` 后的
   确认窗内无修饰 Enter）按 `Enter` MUST NOT 触发替换、导航或关闭，也 MUST NOT `preventDefault`——
   与现有查找口径完全一致。替换输入框是新的原生文本输入面，须进 `text-input-faces` 登记（`⌘A` 走
   统一键位层，不另写一份）。执行替换不关闭面板、不把焦点从输入框带走。
5. **归档时同步旧口径**：living spec 的 Purpose 里「替换不在能力集内（v1 有意留白）」与
   `scripts/lumir-skill-capabilities.json` 里 `in-file-search` 的「文件内查找（无替换）」是旧设定断言，
   归档时须手写更新 Purpose 并重生成内置 `lumir` skill（archive 不会自动改既有 capability 的 Purpose；
   详见 tasks「AI 入口」）。

## 节点 1 已裁决的交互口径（R1–R4）

**Alex 于 2026-12-19 完成节点 1 裁决：R1–R4 全部采纳推荐。** 以下四条为定稿口径，
`specs/in-file-search/spec.md` 按此写就：

1. **R1 替换入口默认键位 = `⌥⌘F`（`Cmd-Alt-KeyF`）**（已裁决，采纳推荐）。理由：它是 macOS 编辑器「查找并替换」
   的惯例；Emacs 的 `M-%` / `C-M-%` 在 macOS 上落在 Option 字符层（Option 组合被系统用来输入特殊
   字符），且本仓键位表里含 Alt 的组合按物理键 `code` 判定、`⌥F` 已归 `editor.extend-word-forward`
   （见 [keys.ts](../../../../src/keys.ts) 的 `Alt-KeyF` 与 `keyToken`）；实现期仍需按表内 `doc` 惯例完成
   「表内 / 原生菜单 accelerator / macOS 系统预置」三条来源的冲突核对，并把来由写进 `doc`（表内与仓库自建
   菜单未见 `Cmd-Alt-KeyF` 占用）。未采纳备选：不设默认键位（进 `KEYLESS_COMMAND_IDS`）、`⌥%` 形态。
2. **R2 面板打开即显示两行**（已裁决，采纳推荐）：查找行 + 替换行，`⌘F` 打开立即可见；`⌥⌘F` 只是直接把
   焦点送进替换框。未采纳备选：默认单行、按展开钮或 `⌥⌘F` 才展开第二行。
3. **R3 选区不在匹配上时「替换」直接替换下一处**（已裁决，采纳推荐）：从当前选区起按「下一个」的口径找到
   第一处匹配并替换它，再把选区移到其后的下一处；未采纳备选：先只选中下一处匹配（不改文档）、再按一次才替换。
4. **R4 「全部替换」范围 = 全文档**（已裁决，采纳推荐）：与现有计数 / 高亮的全文档口径一致，不受编辑器选区
   限制；未采纳备选：有编辑器选区时只替换选区内的匹配。

## Non-goals

- **不做 Emacs query-replace 的逐个确认**：没有 y/n/! 式逐匹配询问、没有「问一次再全部」的循环确认态
  （Alex 已裁决）。
- **不支持正则**，也不加整词、仅选区 / 仅当前块等额外开关（Alex 已裁决：字面 + 大小写开关）。
- **不做跨文件 / 全 vault / 全部标签的替换**；不新增独立的「查找并替换」面板或弹框；`⌘F` 的既有语义不变。
- **不直接写盘**：不自动保存、不改保存链路、不引入新的 dirty 口径、不绕过撤销栈或只读防线。
- **不改匹配与高亮的既有口径**：仍按源文档（`EditorState.doc`）字面匹配，高亮仍只在视口内画，
  计数 1000 上限仍只用于按次按键的显示级截断（「全部替换」不受它限制）；不做渲染文本与源码的映射。
- **不为「替换」「全部替换」新增全局键位**：它们经面板按钮与替换输入框内的就地 Enter 触发，
  不进统一键位表（与面板内 Enter / Escape 的既有就地消费口径一致）。
- **不触碰 live preview 的 `Decoration.replace` widget 契约**（`register-replace-widget-contracts-nov27`），
  不做额外的替换预览、差异视图或批量替换清单。

## Impact

- 影响的 specs：仅 `in-file-search`（1 条 MODIFIED、1 条经 RENAMED → REMOVED → ADDED 换文本、2 条 ADDED；
  见 `specs/in-file-search/spec.md`）。不改其它 capability 的 living spec。
- 影响的代码 / 系统（实现期，提案不改）：`src/search.ts`（面板第二行、替换动作、`SearchQuery.replace` 状态）、
  `src/search-panel.css`（第二行布局，沿用既有 token，不新增颜色）、`src/main.ts`（`app.search-replace-open` 装配）、
  `src/keys.ts`（命令 id / 绑定 / 全局命令清单 / 来由 docKey）、`src/command-meta.ts`（标签与查询别名）、
  `src/copy-data.ts` 与 `文案-Copy.md`（新文案，中英双列）、`docs/specs/text-input-faces.md` 与
  `tests/unit/text-input-faces.test.ts`（替换输入框登记为文本输入面）、`scripts/acceptance/scenarios/**` 与
  `scripts/acceptance/COVERAGE.md`（新增 / 更新验收场景）。
- 关联约束：ADR 0003 §3 铁律（只改匹配区间，不改写源文件格式）；`docs/specs/text-input-faces.md` T4
  （IME 确认拍）；`keymap-commands`「浮层的统一导航合同」（`search` 属非列表模态面板，Tab 在面板内循环）；
  ADR 0002 §6 性能合同（计数仍按上限截断，替换为用户显式触发的单次 / 整批事务）。不另立 ADR（单 capability
  的行为扩展，无跨切面结构调整）。
- 不做基线更新、不跑实现门禁；本提案的验收只是 `validate --all --strict` 与 `scripts/docs-check.sh` 的相关项。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | `df9c7a60` → `aeec8d39` → `47c214c9` → `033e9cc0`（评审绑定 tip）；merge `5aab11f3` |
| released | 否 | 本批不打包 |
| machine PASS | 是 | mission tip `033e9cc0`：quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0；visual `GATE RESULT: 19/19 PASS（SKIP 0，沿用 1）` 退出码 0（`47c214c9` 实跑 19/19、沿用 0）。合并结果 `5aab11f3`：quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0。日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-in-file-replace-dec19/gate-quick-tip-033e9cc0.log`、`gate-visual-tip-033e9cc0.log`、`gate-visual-tip-47c214c9.log`。`validate --all --strict`：`Totals: 36 passed, 0 failed (36 items)`，退出码 0；archive-check 门禁模式 PASS（见「归档前」）。 |
| native PASS | 是 | 1308 / 1308b / 1308c / 881 / 892 全部 `PASS`：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-19/{1308-in-file-replace-entry-dec19,1308b-in-file-replace-semantics-dec19,1308c-in-file-replace-readonly-ime-dec19,881-text-input-select-all-nov26,892-input-face-ime-enter-dec02}/status.txt`（五份 status.txt 已 `ls` 确认存在） |
| archived | 是 | 归档提交 `1d07454e`；`--archived` PASS（2 条 MODIFIED，对比 26 段；人工恢复 0 段，声明认领 0 段）；见「归档后」 |

### 归档前

- 节点 1：Alex 2026-12-19 批准（R1–R4 全部采纳推荐；批准范围为 proposal 与 `specs/in-file-search/spec.md` 的 delta）。
- 独立评审：reviewer `replace-reviewer`，verdict clean / merge（无 P1/P2，P3 四条观察项）；绑定评审 tip `033e9cc0`；报告 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-in-file-replace-dec19/review.md`。
- tasks：全部勾选（1.2 归档期 Purpose 已改、7.4 节点 2 记录已填）。
- 门禁与真机证据：见上表 machine PASS / native PASS 与对应证据指针；status.txt 五份均为 PASS。
- 规格对账（要件 5）：`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 6 份 delta，14 条 MODIFIED，对比 268 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`，退出码 0；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`，退出码 0；`docs/backlog.md` 归档跟踪队列条目 1 条。
- 放行：机器 + 独立评审放行（本节要件）。

### 归档后

- 归档提交 `1d07454e`（`1d07454ef7f63d872e270b2a42901bcf5abe3122`），提交内容：归档目录 `openspec/changes/archive/2026-12-19-add-in-file-replace-dec19/`、并入的 living spec `openspec/specs/in-file-search/spec.md`、重新生成的 `src-tauri/src/harness/skills/lumir/references/features.md`（+1/-1 行）、移除 backlog 归档跟踪条目。
- 包装器输出：`in-file-search: update` / `+ 3 added`、`~ 1 modified`、`- 1 removed`、`→ 1 renamed` / `Totals: + 3, ~ 1, - 1, → 1` / `Change 'add-in-file-replace-dec19' archived as '2026-12-19-add-in-file-replace-dec19'.`；`openspec-links: PASS（校验 786 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 归档后修链 8 处（扫过 4 篇 Markdown / 8 条相对链接）：design.md:8 `../../../src/search.ts` → `../../../../src/search.ts`；design.md:13 `../../../src/keys.ts` → `../../../../src/keys.ts`；design.md:16 `../../../src/ime-keys.ts` → `../../../../src/ime-keys.ts`；design.md:17 `../../../docs/specs/text-input-faces.md` → `../../../../docs/specs/text-input-faces.md`；design.md:20 `../../../src/editor.ts` → `../../../../src/editor.ts`；proposal.md:17 `../archive/2026-11-27-register-replace-widget-contracts-nov27/proposal.md` → `../../archive/2026-11-27-register-replace-widget-contracts-nov27/proposal.md`；proposal.md:24 `../../specs/in-file-search/spec.md` → `../../../specs/in-file-search/spec.md`；proposal.md:73 `../../../src/keys.ts` → `../../../../src/keys.ts`。
- lumir skill 读数：`openspec-archive: lumir skill 已重新生成（+1/-1 行）`。
- `--archived` 读数：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-19-add-in-file-replace-dec19：2 条 MODIFIED，对比 26 段；人工恢复 0 段，声明认领 0 段）`，退出码 0（2026-12-19 11:57:56）。
