# Tasks: add-pinned-tabs-dec19

> 实现期任务清单（2026-12-19 实现分支 mission/add-pinned-tabs-dec19 逐项勾选；放弃项就地写理由）。
> `openspec/specs/**` 活跃期只读，所有规格变更只写本 change 的 delta。
> 实现期发现 proposal 意图需要变更时，停下更新 proposal，不静默扩 scope。

## 1. 数据模型与持久化（vault-workspace / pane-layout）

- [x] 1.1 标签会话对象增加逐标签 `pinned` 状态；每个文档 pane 维护自己的有序 pin 顺序；
      打开顺序保持独立、不被 pin / unpin 改动。把「显示顺序」派生收成唯一来源，供标签栏、
      ⌘1–9 / ⌃⇥ 系、按住 Command 序号、Close Tabs to the Right 与批量关闭目标集共用。
- [x] 1.2 在同一份 per-vault 会话文件 `<config>/vault-sessions/<vault-id>.json` 的 `panes[]`
      增加 `pinned: string[]`（按 pin 顺序的 `tabs` 子集）；`tabs` 仍是打开顺序。读侧：缺省
      按空列表、`valid_entry` 校验、去重、剔除不在 `tabs` 的项，其他恢复照旧；`version`
      不变，不另建状态文件；写侧恒写 `pinned`，同步 ts-rs binding 与 Rust sanity 测试。
- [x] 1.3 写入触发点加「pin 状态 / pin 顺序」并沿用防抖 / 切换 vault 前与退出前 flush；
      重启 / 切换 vault 恢复 pin 状态、pin 顺序与显示顺序；不可用条目及其 pin 条目一并
      丢弃，其余 pin 顺序不变。
- [x] 1.4 app 内改名 / 目录改名的既有路径 remap 同步把 `pinned` 里的旧路径替换为新路径；
      外部改名 / 删除沿用 watcher 现状，恢复时按不可用条目跳过。vault 外只读标签不能 pin（菜单 `Pin Tab` 禁用、不隐藏；命令空动作），不产生 pin 状态或 `pinned` 条目。

## 2. 交互与命令（multi-tabs / keymap-commands）

- [x] 2.1 标签右键菜单在 Reveal / Switch-vault-and-reveal 之后、Close 之前加第二项
      `Pin Tab` / `Unpin Tab`（按右键目标状态切换，上屏英文锁定，与既有菜单同口径）；
      保持右键不改前台；菜单共六项，键盘导航契约与既有停靠口径不变，更新既有场景的
      第二项 / 六项断言；vault 外只读标签的第二项 `Pin Tab` 显示为禁用（不隐藏），不可执行。
- [x] 2.2 新增命令 `tab.toggle-pin`：作用域 `global`，切换活跃 pane 前台标签的 pin 状态；
      空工作区无操作；前台是 vault 外只读标签时也为空动作；进 `COMMAND_IDS` / `GLOBAL_COMMAND_IDS` / `KEYLESS_COMMAND_IDS` /
      `COMMAND_META`，默认不绑键，`[keys]` 可重绑，键位面板标签功能族列出它；与右键
      菜单共用同一状态切换实现。
- [x] 2.3 pin / unpin 转移：pin 追加到 pin 顺序末尾，unpin 回到未 pin 组按打开顺序的位置；
      对已 pin 再 pin / 未 pin 再 unpin 为空动作；pin 不改 EditorState、撤销史、选区、滚动、
      dirty 或保存粒度。
- [x] 2.4 打开语义：当前前台是 pin 标签时，单击文件树与普通点击文档内链接都新开未 pin
      标签并激活、pin 标签原地保留；dirty / 图片 / pin 例外叠加仍新开；目标已打开仍走既有
      同文件规则；另存为 / 恢复备份仍就地替换并保留 pin。
- [x] 2.5 关闭语义：Close（及 ⌘W / ×）显式关闭 pin 照常并沿用 dirty 三出口确认；Close
      Other Tabs / Close Tabs to the Right / Close All Tabs 跳过 pin；全 pane 都 pin 时三条
      批量路径为空动作；有 pin 余下时 Close All 不回空工作区、焦点按既有规则归还；关闭
      后再打开同一文件为未 pin。
- [x] 2.6 跨 pane 移动保留 pin：移动到目标 pane 末尾 pin 顺序；`pane.close` / `harness.toggle`
      合并时左 pane（root）的 pin 在前，并进来的在后，未 pin 仍按左 pane（root）在前、并入的在后；
      不触发关标签确认。本版不新增拖拽排序 / 拖拽搬移。
- [x] 2.7 外观与 a11y：pin 图标沿用只读锁的细线工艺（10×10、currentColor、1.3px、
      aria-hidden、--text-2），排在文件名与只读锁之前；不缩成图标 / 首字 / 窄槽，更新
      min-width 公式（+15px）与窄窗收缩断言；读屏名说明已 pin，不加可见文字后缀；不新增
      token / 色值；vault 外只读标签没有 pin 状态、不得出现 pin 图标。

## 3. 文案与命令元数据

- [x] 3.1 在 `src/copy-data.ts` 与 `文案-Copy.md` 增加 `Pin Tab` / `Unpin Tab`（lock en）与
      `tab.toggle-pin` 的命令标签 / 别名；同步 D 编号、映射表与锁定列断言。
- [x] 3.2 检查 `ui-language` 的口径下 `zh` 界面整条标签菜单位英文（新第二项同样）；不改
      既有锁列机制，不给 pin 项加第二份例外清单。

## 4. 测试（实现期补齐）

- [x] 4.1 单元测试：pin 顺序 / 显示顺序 / unpin 回归位置 / 幂等 / 不改 EditorState；
      `tab.next` / `tab.prev` / `tab.goto-*` 与 Close Others / Right / All 的目标集按显示
      顺序并跳过 pin；显式关闭 pin（含 dirty 确认）照常；空工作区无操作；前台是 vault 外只读标签时 `tab.toggle-pin` 为空动作、菜单 `Pin Tab` 禁用且不隐藏。
- [x] 4.2 单元测试：`vault_session` 的 `pinned` 读写、缺省、去重、非法 / 不在 tabs 丢弃；
      改名 remap 同步 pinned；恢复后的显示顺序；旧文件（无 `pinned`）恢复为未 pin。
- [x] 4.3 测试：标签菜单六项与顺序、Pin / Unpin 动态文案与右键不改前台；vault 外只读标签的 `Pin Tab` 禁用（可见不隐藏）；标签条 pin 图标
      与普通标签同宽规则、收缩下限；`tab.toggle-pin` 的 `COMMAND_IDS` / `KEYLESS_COMMAND_IDS`
      对账与键位面板行。
- [x] 4.4 视觉场景：更新 `tests/visual/scenes/tab-menu.spec.ts`（六项与游标、pin 动作）与
      标签条相关场景（pin 图标 / 宽度 / 窄窗）；菜单元素级基线变化按人肉裁决点先给 Alex
      过目再 `--update`（MUST NOT 未经裁决直接改基线）。

## 5. 新增/更新验收场景

- [x] 5.1 更新 `scripts/acceptance/scenarios/50-tab-context-menu.md`：菜单六项与顺序、Pin /
      Unpin、Close Other Tabs / Close Tabs to the Right / Close All Tabs 跳过 pin、显式
      关闭 pin（含 dirty 确认）与全 pin 空动作；vault 外只读标签的 `Pin Tab` 禁用（不隐藏）与 `tab.toggle-pin` 空动作。
- [x] 5.2 新增一个真机验收场景（id 在实现期按套件规则分配）：pin / unpin 的菜单与命令入口、vault 外只读标签的菜单禁用与命令空动作、
      单击树文件与普通链接不替换 pin 标签、重启 / 切换 vault 恢复 pin 顺序、跨 pane 移动
      与 `pane.close` 合并、改名后 pinned 路径随迁、删除文件后恢复跳过。
      实现记录：场景 `1318-pinned-tabs-dec19`。**放弃项（就地写理由）**：跨 pane 移动 / `pane.close` 合并、改名后 pinned 路径随迁、删除文件后恢复跳过三项不在真机覆盖——账本顺序由 `tests/unit/pinned-tabs.test.ts` 判定，改名没有第二份路径真源（pinned 由会话 `path` 派生），删除跳过由 Rust `pinned_drops_*` 与前端 `applyPins` 只对建成壳的条目落 pin 判定；vault 外只读标签的菜单禁用与命令空动作由 `tests/unit/tab-menu.test.ts` 与 `tests/visual/scenes/tab-menu.spec.ts` 判定。
- [x] 5.3 视影响更新 `scripts/acceptance/scenarios/14-tabs.md`（`⌘1–9` / 循环 / 序号提示按
      显示顺序）与 `80-pane-session-restore.md`（pin 状态随 pane 恢复）；运行
      `node scripts/acceptance/coverage.mjs` 与 `bash scripts/acceptance/check-suite.sh`，
      真机执行全部改动场景并落 `.local/acceptance/...` 的 PASS 证据（不写假 PASS）。
      实现记录：`14-tabs.md` 与 `80-pane-session-restore.md` 未改——⌘1 的显示顺序断言写在 1318 里，80 的恢复断言不受 pin 影响（缺 `pinned` 的旧形态按空列表）。`50-tab-context-menu` 加 Pin Tab 在场断言。真机 PASS 证据：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-19-add-pinned-tabs/`（1318 PASS、50 PASS）。

## 6. AI 入口

- [x] 6.1 AI 入口：本 change 是用户对标签的界面操作，不新增 harness 模型可调用的工具（模型
      没有标签控制工具通道）；更新 `scripts/lumir-skill-capabilities.json` 的 `multi-tabs`
      索引行（加入 pin / 固定标签触发词），运行 `node scripts/gen-lumir-skill.mjs` 重新生成
      `src-tauri/src/harness/skills/lumir/` 正文并 `--check` 通过；`scripts/lumir-skill-exempt.json`
      不新增豁免。模型因此能回答 pin 的语义 / 位置 / 持久化，但不能代操作标签。

## 7. 验证与归档前检查

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 7.2 `bash scripts/docs-check.sh` 通过（含 links、MODIFIED 无静默丢段、Skill 等项）；
      本 change 的 `node scripts/openspec-archive-check.mjs` 门禁读数 PASS。
- [x] 7.3 根 `tsc --noEmit`、`tests/visual` tsc、`node tests/unit/run.mjs` 与相关 Playwright
      场景通过；`node scripts/gen-lumir-skill.mjs --check` 通过。
- [x] 7.4 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（如把 pin 排除
      条件改回「关全部」、把 `pinned` 合法值改错、把不受替换的单击改回就地替换、把图标挪到
      文件名后），实测判红，恢复后判绿；两次读数记进证据；无新增断言处写「无新增断言」。
      实测读数（2026-12-19）：M1 Close Others 不再跳过 pin → 单测 fail 1（恢复后 fail 0 / pass 2981）；M2 显示顺序不再 pin 在前 → fail 5（恢复 0）；M3 快照不再写 pinned → fail 1（恢复 0）；M4 单击不再保护 pin → tab-menu.spec 多 1 条红（pin 场景），恢复后只剩待裁决的基线红。
- [x] 7.5 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见
      `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS /
      native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
      已填：见 `proposal.md`「节点 2：归档记录」的归档前 / 归档后两段。
- [x] 7.6 视觉基线按人肉裁决点先经 Alex 过目后才 `--update`；本 change 已按实际更新：
      Alex 于 2026-12-19 10:46 批准并更新两张标签菜单基线
      `tests/visual/baselines/tab-menu.spec.ts-snapshots/tab-menu-chromium-darwin.png` 与
      `tests/visual/baselines/tab-menu.spec.ts-snapshots/tab-menu-close-right-active-chromium-darwin.png`
      （提交 53f1d935）。