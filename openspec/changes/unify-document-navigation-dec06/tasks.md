# Tasks: unify-document-navigation-dec06

## 1. 每标签文档访问历史（纯状态机）

- [x] 1.1 新建 `src/nav-history.ts`：`WeakMap<EditorSession, HistoryState>`、`NavEntry { path, external, line? }`、`NavPending` token
- [x] 1.2 `beginPush`（首次导航先把当前文档种成 index 0；只捕获，不截断 Forward）与 `commit`（真实进入目标后才截断 Forward + 追加，同目标去重）
- [x] 1.3 `beginTraverse` / `commit` 只移动 index；`abort` 只作废 pending，不动 entries
- [x] 1.4 `clear`（新标签 / vault 复位）、`remapAll`（改名 / 目录移动，外部绝对路径不参与）、`canBack` / `canForward` / `current`
- [x] 1.5 token 纪律：快速连点 / 迟到回包的旧 pending 整体作废（commit / abort 只认当前 token）

## 2. 装配层导航

- [x] 2.1 `LoadOptions extends DocumentSwitchOptions` 增加 `navPending`；装载成功 `commit`，失败 / 过时 / binary / guard / 会话丢失 `abort`
- [x] 2.2 `openFile`：`intent === "current"` 且目标就是当前会话、路径变化时 `beginPush`；`intent === "new"` 或目标不是当前会话时 `navHistory.clear(targetSession)`
- [x] 2.3 `historyLineOf(session)` 取当前前台会话 `visibleRanges[0]` 首行，作为离开行写进 entry
- [x] 2.4 新标签 / 后台壳改为**先 `reloadSession` 装载、再激活**（修复空 state 上 dispatch 的 `RangeError`）；当前标签仍先激活（no-op）再 reload
- [x] 2.5 `openFromNavigation(path, kind, intent)`：文件树与 link-follow 共用 dirty 规则（dirty → 新标签）
- [x] 2.6 `navigateHistory`：无路径 / 无可去历史（先判 `canBack` / `canForward`）为空动作；dirty 走 `save.guard` 拒绝；internal 走 `openFile(..., { navPending })`，external 走 `openExternalText`；只在自己换文档时 `revealLine(entry.line)`
- [x] 2.7 拖拽移动标签后 `navHistory.remapAll(editor.sessions(), from, moved)`；改名后追加 `renamed` 重映射
- [x] 2.8 `nav.back` / `nav.forward` 进命令 runtime

## 3. 链接指针手势

- [x] 3.1 `src/link-follow.ts` 的 `openFile` dep 增加 `intent`，wikilink / note 两条链路透传
- [x] 3.2 `followAt`（⌘⏎）固定 `"new"`；普通点击 `"current"`
- [x] 3.3 `bindClick`：mousedown 只记录目标（Meta 立即 `"new"`），mouseup 位移 ≤4px 才导航；拖拽 / Shift / Alt / Ctrl / 双击第二下不导航；导航后 400ms 吞 click
- [x] 3.4 `clickTargetAt`：`posAtCoords` 落到链接右缘外时，若事件目标在 `.cm-lp-wikilink` / `.cm-lp-link` / `.cm-lp-link-mark` 内，回退 `pos-1` 再判
- [x] 3.5 去掉调试日志（`FOLLOW` / `MD` / `MU`）

## 4. 键位与文案

- [x] 4.1 `src/keys.ts`：`nav.back` / `nav.forward` 进 `NON_TAB_GLOBAL_COMMAND_IDS`；绑定 `Cmd-[` / `Cmd-]`（docKey D1127 / D1128）
- [x] 4.2 `Cmd-Shift-[` / `]` 经 `SHIFTED_SYMBOLS` 归一为 `Cmd-{` / `Cmd-}`，仍归 `tab.prev` / `tab.next`（不双写）
- [x] 4.3 `src/command-meta.ts`：`nav.back` → D1125、`nav.forward` → D1126
- [x] 4.4 `src/copy-data.ts` 与 `文案-Copy.md`：D1125 / D1126 命令标签、D1127 / D1128 绑定来由、D1129 / D1130 dirty 守卫动作短语；末位更新为 D1130

## 5. 测试

- [x] 5.1 单测 `tests/unit/nav-history.test.ts`：A→B→Back→Forward、Back 后 C 截断、同目标去重、abort、快速 token、无路径不 seed、clear、改名 / 目录前缀 remap、external 不 remap、边界
- [x] 5.2 单测 `tests/unit/keys.test.ts`：plain `Cmd-[` / `Cmd-]` 与 `Cmd-Shift-[` / `]` 归一的 token 区分、绑定唯一性
- [x] 5.3 单测 `tests/unit/replace-widget-registry.test.ts`：wikilink widget 的指针策略改为 `follow-link`，删除僵尸词表值 `wikilink-source-or-restore`
- [x] 5.4 Chromium `tests/visual/scenes/unify-document-navigation-dec06.spec.ts`：普通点击当前标签 / Meta 新标签 / ⌘⏎ 新标签 / Back-Forward / Forward 截断 / ⌘⇧ 仍切标签 / 树手势 / dirty 退回新标签 / 关闭丢弃历史 / split 随迁 / 改名后可达 / vault 切换清空 / 外部只读空历史 / 磁盘字节不变
- [x] 5.5 `tests/visual/scenes/wikilink-caret-reveal.spec.ts`：无修饰点击从「进入源码」改为「跟随链接」；unresolved 仍是 toast、不建文件
- [x] 5.6 真机场景 `scripts/acceptance/scenarios/899-unify-document-navigation-dec06.md`（新）：普通点击 / ⌘-点击 / ⌘⏎ / Back / Forward / ⌘⇧ 循环 / dirty 退回
- [x] 5.7 真机场景 `865-wikilink-caret-reveal-nov24.md`：普通点击步骤改为跟随到 `plain.md`，随后真实 `⌘[` 回源文档，再继续修饰键矩阵
- [x] 5.8 `node scripts/acceptance/run.mjs --check` 与 `node scripts/acceptance/coverage.mjs` 通过
- [x] 5.9 场景 899 / 865 随最终整栈 8/8 PASS、exit 0；证据 `.local/acceptance/2026-12-06-ux-navigation-final-r2/`

## 6. 验证

- [x] 6.1 `pnpm test` 全绿
- [x] 6.2 `pnpm build`（含 `tsc --noEmit`）通过
- [x] 6.3 相关 Chromium 场景（新导航 / wikilink-caret-reveal / m149-tabs / render-link / m132-keymap-config / m133-bindings-panel）结构模式全绿（不跑完整 visual）
- [x] 6.4 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.5 `bash scripts/docs-check.sh` 通过
- [x] 6.6 反向必红实测：去掉 mouseup 导航、禁用 history commit、去掉 dirty fallback、改坏 `Cmd-[` 绑定，逐项判红后恢复判绿；读数落 `.local/missions/unify-document-navigation-dec06/`
- [ ] 6.7 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；完整门禁 / 真机 / 归档在 mission 收尾时由 tower 复核（本 worker 不勾）

## 7. r1 返修（K3 + 真机 r1）

- [x] 7.1 P1 迟到装载：`loadSessionContent` 覆盖前复查目标会话 dirty；普通打开改落新标签（`forceNewSession`），Back/Forward 安全 abort；`save.noteOpened` 后移
- [x] 7.2 P1 回归：延迟 B → 切 C → 回 A → 输入 → B 回包；Back/Forward 在途变 dirty；在途关闭源标签
- [x] 7.3 P2 手势：mouseup 复查 Shift/Alt/Ctrl/Meta、位移、源会话（对象 + path）；中途修饰 keydown 作废；window mousedown/mouseup/blur 清理过期按压
- [x] 7.4 P2 手势回归：四种中途修饰键、按住期间 `⌃⇥` 切标签、编辑器外抬起后的过期按压
- [x] 7.5 P2 历史：seed / 路径快照 / 离开行延迟到成功 commit；`abort` 不写；`remapAll` 迁移 pending
- [x] 7.6 P2 历史回归：首次失败不 seed、既有栈 push / traverse 失败逐项不变、栈尾 traverse 不写行、pending 期间改名
- [x] 7.7 真机驱动：`cgevent-click.swift` mode 6 点击后逐个抬起修饰键并自检残留；865 首步 `⌘↑` 回篇首；865 Back 断言接受渲染态
- [x] 7.8 真机复跑 865 / 899（均 PASS）
- [x] 7.9 新增 / 修改断言逐项反向红；全量前端单测（2433 pass）、相关 Chromium（110 pass）、build、validate / docs-check / acceptance check
- [x] 7.10 节点 2 记录与提交（不 merge / push / archive）

## 8. 完整视觉集成返修

- [x] 8.1 更新命令计数、窗口监听职责与 wikilink 普通 / Mod 点击旧期望；相关 33/33 通过。
- [x] 8.2 内部文档「先装载、再激活」首次激活补一次四阶段 ready，并复位新文档篇首；pane 复合句柄透传 deferReady。普通切标签不重发，后台重载 / 恢复备份 / 外部只读不扩大事件语义。
- [x] 8.3 新增 ready 全序列、切换不重发、双长文档视口 / 选区与外部只读事件范围判据；修复前 ready 为空、scrollTop 4650 ≠ 0，外部 defer 变异实测红，恢复后绿。
- [x] 8.4 焦点 + readiness + 导航 28/28、相关结构 143/143、最终导航结构 10/10；日志落主仓 `.local/missions/unify-document-navigation-dec06/`。
- [x] 8.5 最终 quick `GATE RESULT: 13/13 PASS（SKIP 0）`、完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`、真机 8/8 PASS，均 exit 0。
- [ ] 8.6 最终整栈独立评审、合并与归档审计由主会话完成。
