# Tasks: add-in-file-replace-dec19

> 状态：节点 1 已通过（Alex 2026-12-19，R1–R4 全部采纳推荐）。以下任务待实现；提案阶段已做 §7 的制品校验。

## 1. 规格对账与旧口径同步（实现期 / 归档期）

- [x] 1.1 实现与 `specs/in-file-search/spec.md` 的增量逐条对齐：新增「替换入口与键位」「替换的执行语义」，
      改写「搜索能力集与匹配口径」（RENAMED → REMOVED → ADDED 换场景，**不**直接改 living spec）与「面板关闭与焦点归还」。
- [x] 1.2 实现期不改 `openspec/specs/in-file-search/spec.md`；**归档时**手写更新其 `## Purpose`：去掉
      「替换不在能力集内（v1 有意留白）」的旧句，改为 v1 已含字面替换 + 大小写开关 + ⌥⌘F 入口的口径（archive 不会自动改
      既有 capability 的 Purpose；旧句留在 living 会被下一轮误引，见 REVIEW.md「设定类现状断言只读了 requirement 的一句话」条）。
      （已完成：归档期已手写更新 living Purpose 为 v1 查找 + 替换口径；`scripts/lumir-skill-capabilities.json` 的 `in-file-search` 摘要实现期已改为「文件内查找与替换（字面 + 大小写）。触发：⌘F 查找 / ⌥⌘F 替换」；包装器重生成 lumir skill 见归档后段。）
- [x] 1.3 实现期任何语义变更先回改本 delta 与 proposal（节点 1 已批内容不得静默扩 scope）；场景 / requirement 换名
      继续遵循 `docs/process/openspec-workflow.md` 的 RENAMED 桥接口径，否则 `validate --all --strict` 会红。

## 2. 面板 UI 与状态（`src/search.ts` / `src/search-panel.css`）

- [x] 2.1 把 `LumirSearchPanel` 扩成两条行：第一行是既有查找输入框 / 计数 / 上一个 / 下一个 / 大小写 / 关闭；
      第二行是替换输入框 + 「替换」「全部替换」两个按钮。按节点 1 裁决 R2 实现行可见性（面板打开即显示两行）；
      不新增独立面板、不重建 panel。
- [x] 2.2 查找输入框继续持有 `.lumir-search-input` 与 `[main-field]`；替换输入框用独立类名（建议
      `.lumir-search-replace-input`），不得让既有 `892` 的 `.lumir-search-input` 选择器歧义。两个按钮的
      `mousedown` 沿用 `makeButton` 的 preventDefault（点击不丢输入框焦点）；面板不因替换动作关闭。
- [x] 2.3 状态复用 `SearchQuery.replace`：替换输入框 input 事件即时写回 `SearchQuery`，`sync()` 从 state 回填
      （实现：`sync()` 从 state 回填两个 input，值不同才写；`openSearch` 在官方 `openSearchPanel` 后把 `replace` 补回，关闭 / 重开不丢；`tests/visual/scenes/in-file-replace-dec19.spec.ts` 覆盖。）
      两个 input（值不同才写 value，避免光标跳到末尾）；关闭 / 再开面板保留替换串，不写 config、不落盘。
- [x] 2.4 替换动作的按钮在「查询为空 / 无匹配 / 会话不可编辑」时为禁用态（`disabled` + aria 状态可读）；
      替换字段、按钮、读屏名文案全走文案表（`src/copy-data.ts` + `文案-Copy.md` 中英双列，新增 D 编号按实现时续排）。
- [x] 2.5 样式只用现有 editorial token / 现有 bar 的度量，不新增颜色；eink 走既有 token。若像素 / 视觉基线变化，
      （已完成：Alex 2026-12-19 10:46 批准更新基线；`search-panel-hit` / `search-panel-nomatch` 两 png 已更新并随本提交；`scripts/visual/run.sh --stale-check scenes/search-panel.spec.ts` 通过；其它引用搜索面板的截图 spec 逐个核对后均不在搜索面板打开态截图。审阅材料 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-in-file-replace-dec19/`。）
      先给 Alex 过目（AGENTS.md「基线更新是人肉裁决点」）再按 `tests/visual/README.md` 更新基线；新增或调整视觉场景
      守「面板第二行布局 + 现有单行元素不破坏」。

## 3. 替换执行语义（`src/search.ts` + 复用官方匹配器）

- [x] 3.1 单次「替换」：目标固定为面板绑定的 `this.view`；「当前匹配」= 选区恰等于一个匹配；否则按「下一个」
      同口径（含环绕）找到第一处匹配并替换它（节点 1 裁决 R3：直接替换下一处，不得只选中不改文档）；之后选区移到
      替换文本末尾之后的下一个匹配，替换文本自身不再被重匹配（`a` → `aa` 不打转）。
- [x] 3.2 「全部替换」：一次 `SearchQuery.getCursor` 全文档扫描（**不**受 1000 计数上限截断），在替换前文档
      一次算定全部非重叠区间，一次 `view.dispatch({ changes })` 应用（无级联、无分批、无进度 UI）。空查询 / 无匹配 /
      只读时直接早退；空替换串等价于删除。
- [x] 3.3 替换串按字面插入（直接作为 changes.insert，不走 `String.replace` 的 `$` 模板展开，不走正则）；查询仍走
      既有 `SearchQuery` 的同一匹配集合（`regexp` / `literal` 不新增开关，大小写开关同时作用于匹配与全部替换）。
- [x] 3.4 撤销：每个替换事务用 `isolateHistory.of("full")` 与前后编辑隔离；「全部替换」单个事务 / 单个撤销事件，
      一次 `⌘Z` 逐字节还原且不连带撤销之前的编辑；单次「替换」也各为独立撤销步；重做整体施加。不新增撤销命令。
- [x] 3.5 只改缓冲区：只 dispatch 文档事务，不调用任何保存 / 文件写命令；dirty 由 `updateListener` 既有 `cleanDoc`
      比较自动更新（替换后 dirty、撤销回基准变 clean），保存仍由用户 `⌘S` / 保存全部走既有链路。
- [x] 3.6 只读：`view.state.readOnly` 时禁用 UI 且动作入口早退；既有的 `EditorState.changeFilter` 仍是最终防线
      （程序化 dispatch 也改不了只读文档）。只读时查找 / 导航照常；按钮保持可见但 disabled。
- [x] 3.7 计数 / 高亮：替换、撤销、重做、外部文档变更后 `tallyMatches` 与新 state 重算，计数沿用 `current/total`
      与 `1000+` 下界口径，无匹配为 `0/0`、导航与两个替换动作 disabled；高亮仍只画视口内。

## 4. 键位入口与面板键位 / IME

- [x] 4.1 新命令 `app.search-replace-open`：进 `NON_TAB_GLOBAL_COMMAND_IDS`（→ `GLOBAL_COMMAND_IDS` / `COMMAND_IDS`）、
      `KEY_BINDINGS`（`scope: global`，默认 `⌥⌘F`，token **`Cmd-Alt-KeyF`**——含 Alt 的组合按 `event.code` 判定）、
      `COMMAND_META`（标签 + 查询别名）、文案表（标签与 `doc` 中英双列）。不进 `KEYLESS_COMMAND_IDS`。
- [x] 4.2 `doc` 写明取 `⌥⌘F` 的来由与三条来源的冲突核对：macOS 的 Find and Replace 惯例；Emacs `M-%` / `C-M-%`
      在 macOS 落在 Option 字符层、且表内 `Alt-KeyF` 已归 `editor.extend-word-forward`（不同 token）；原生菜单 /
      系统预置无 `⌥⌘F`。`⌘F` → `app.search-open` 保持原样。
- [x] 4.3 装配 `src/main.ts`：`app.search-replace-open` 调用同样的 `openSearch` 流程后把焦点与选区给替换输入框；
      面板已打开时再触发只回到替换输入框、不重建 panel；`⌘F` 仍回查找输入框。`[keys]` 重绑 / 解绑与键位面板
      自动可见（`COMMAND_META` 有标签；`doc` 显示来由）。
- [x] 4.4 面板就地键：查找输入框 `Enter` / `⇧Enter` 不变；替换输入框 `Enter` = 单次「替换」、`⇧Enter` = 上一个；
      按钮聚焦走原生激活。全部就地键**不进** `KEY_BINDINGS`，复用 `keyToken`。
- [x] 4.5 IME：一个面板一个 `imeEnterAdmission`，`bindImeLifecycle` 覆盖两个输入框（或 panel 根）；`onKeydown`
      第一行走 `this.ime.blocks(event)`，再走 `escapeRouter.handle(event)`。组合期 / `compositionend` 确认窗内的
      无修饰 Enter 不替换、不导航、不关闭、不 `preventDefault`；普通 Enter 照常。不得自写 `isComposing` 判断。
- [x] 4.6 文本输入面登记：`docs/specs/text-input-faces.md` 输入面清单补「文件内搜索 · 替换输入框」一行；
      `tests/unit/text-input-faces.test.ts` 的 REGISTRY 登记（`enter-admission`；`⌘A` 由 `selectAllAt` 自动接管，
      面板不写 `.select()` 副本）。核对 `search` 模态面板的 Tab 循环包含新 input 与两个按钮（正向 + `⇧Tab`），
      并仍用 `escapeRouter` 的 `search` 层关闭；关闭仍走 `focusPreservingReadingPosition`。

## 5. 新增/更新验收场景

- [x] 5.1 **新增真机验收场景**（`scripts/acceptance/scenarios/`；新 item 号按 `scripts/acceptance/coverage.mjs`
      （已完成：1308 / 1308b / 1308c，item 1308，tier full；真机 status 全 PASS，见 `.local/acceptance/2026-12-19/<scene>/status.txt`（主仓副本同名路径）；COVERAGE 已重生成；oracle 修正记录见 `.local/missions/add-in-file-replace-dec19/oracle-changes.md`。）
      的既有编号规则分配，不手改 `COVERAGE.md`，生成器自动更新复核）：覆盖——
      (a) `⌥⌘F` 打开搜索面板且焦点在替换输入框（并验 `⌘F` 仍到查找框）；
      (b) 单次「替换」改当前一处后计数 / 高亮推进（再按一次改下一处）；
      (c) 「全部替换」一次事务 + 一次 `⌘Z` 逐字节还原、不连带撤销前一编辑；重做整体恢复；
      (d) 替换只改缓冲区：先 dirty、磁盘未变；`⌘S` 后才落盘；撤销回基准 dirty 清除；
      (e) vault 外只读标签：查找可用、两个替换按钮 disabled、程序化 / 按键均不改文档、dirty 与撤销栈；
      (f) 替换串 `$1$&` 字面插入 + 大小写开关只替换匹配大小写的一侧；
      (g) IME 组合期 / 确认拍 Enter 不触发替换、无 `defaultPrevented`；普通 Enter 触发替换且焦点留在替换框。
- [x] 5.2 更新既有验收场景并回扫过期期望：`892-input-face-ime-enter-dec02` 给替换输入框加三种 IME 确认序 +
      普通 Enter 的用例（沿用 `.lumir-search-input` 的查找断言不变）；`881-text-input-select-all-nov26` 覆盖替换输入框
      的 `⌘A` 整串替换；回扫 `search-01-find` / `search-02-binding` 是否因新增第二行 / 新命令而需要改期望
      （如「ax: not 下一个」等负向断言是否仍成立）；MUST NOT 留下与「没有替换入口」相矛盾的旧断言。
- [x] 5.3 新增 / 修改的每条断言逐条做**反向必红**实测（构造必须让它 FAIL 的输入：去掉隔离 / 改了替换范围 /
      （已完成：单测 5 组 + 视觉 6 组 + 真机 acc-mu2 共 12 个变异，红 / 恢复绿读数见 `.local/missions/add-in-file-replace-dec19/reverse-red.md` 与 `reverse-red-*.log`。）
      只替换第一处 / 只读仍改动 / 先写盘 / `defaultPrevented` 等），实测判红后恢复判绿，两次读数落证据；
      无断言变化就写「无新增断言」。证据落 `.local/`（git 外），按场景 id + `status.txt` 记账。

## 6. AI 入口

- [x] 6.1 **AI 入口**：本 change 不新增 / 修改 harness 工具或参数（替换是用户编辑器内的操作，模型没有直接调用
      （实现期部分完成：已改 `scripts/lumir-skill-capabilities.json` 摘要并跑 `node scripts/gen-lumir-skill.mjs`，`--check` 绿，SKILL.md / references/keys.md 已随本批提交；`references/features.md` 的旧 Purpose 摘要（「无替换」）只能等 §1.2 归档时改 living Purpose 后再重生成——实现期不改 living spec。）
      途径）。按 AI 入口的三条落法处理：(a) `scripts/lumir-skill-capabilities.json` 的 `in-file-search` 摘要从
      「文件内查找（无替换）。触发：⌘F」改为含替换的口径（如「文件内查找与替换（字面 + 大小写）。触发：⌘F 查找 / ⌥⌘F 替换」）；
      (b) 归档时同步 living spec Purpose（§1.2）后跑 `node scripts/gen-lumir-skill.mjs` 重新生成
      `src-tauri/src/harness/skills/lumir/`（`SKILL.md` 的能力索引、`references/features.md` 的 Purpose 摘要、
      `references/keys.md` 的键位表），把生成产物随归档提交；(c) 实现期保留 `node scripts/gen-lumir-skill.mjs --check` 绿
      （未重新生成会因真源漂移判红）。无豁免新增，不改 `scripts/lumir-skill-exempt.json`。

## 7. 验证

- [x] 7.1 提案阶段（2026-12-19，节点 1 已通过）：`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过；
      `bash scripts/docs-check.sh` 与本 change 相关的项无 FAIL（MODIFIED 对账 / 链接 / skill 正文 / 归档队列）。
- [x] 7.2 实现期：`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`、`bash scripts/docs-check.sh`、
      （已完成：分支 47c214c9 上 `scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`（退出码 0）；`scripts/gate.sh visual` → `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`（退出码 0）；validate / docs-check / coverage --check 全绿；真机 1308 / 1308b / 1308c / 881 / 892 status 全 PASS（主仓 `.local/acceptance/2026-12-19/<scene>/status.txt`）。）
      `scripts/gate.sh quick` / 对应 `visual` 档通过；`node scripts/acceptance/coverage.mjs --check` 与验收场景 /
      真机证据 PASS（记录 `GATE RESULT` 原文行 + 退出码 + `.local/acceptance/.../status.txt`）。
- [x] 7.3 新增 / 修改的断言逐条做**反向必红**实测（同 5.3；两次读数进证据）；无断言变化写「无新增断言」。
      （已完成；证据同 5.3：`.local/missions/add-in-file-replace-dec19/reverse-red.md`。）
- [x] 7.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见
      `docs/process/openspec-workflow.md`「状态分列」）：implemented / released / machine PASS / native PASS /
      archived；失败项按「失败与 finding 归类」四类归因，不混算。归档时跑 `node scripts/openspec-archive.mjs
      <change-id>`，提交归档结果后再跑 `node scripts/openspec-archive-check.mjs --archived <change-id>` 取 PASS，
      并在 `docs/backlog.md` 归档跟踪队列落本 change 条目（归档时由包装器重新生成 `lumir` skill 并提交）。
      （已完成：proposal.md 节点 2 五态表与归档前 / 归档后记录已填；归档期手写更新 living Purpose，见 1.2。）