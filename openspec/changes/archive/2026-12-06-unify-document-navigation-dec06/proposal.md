# Proposal: 统一文档导航手势与每标签访问历史

- Change ID: unify-document-navigation-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（裁决），AI agent（起草与实现）

> 节点 1：**通过**。Alex 原话「无需为单用户肌肉记忆兼容而降低设计质量，其他无异议」，并要求
> 安排，随后再次 delegate。批准范围为下文四条行为与自裁结论；不再等开工口令。

## Why

- 同一个「打开一份文档」的意图，在文件树与正文链接上是两套手势：树里普通点击 = 当前标签，
  ⌘-点击 = 新标签；正文链接却只有 ⌘-点击 / ⌘⏎ 一条路，普通点击进入源码编辑。作者刚在树里
  学会「普通点击就地打开」，点到正文链接却得到相反结果。
- 当前标签被导航换文档之后没有回头路：`⌘[` / `⌘]` 这类 macOS 惯例位空着，CM 的文本撤销
  只管字符、不管「刚才是哪份文档」。读一份文档 → 顺着链接走三步 → 想回上一份，只能去树里
  重新找。
- 全局「标签激活历史」不是作者的心智模型：作者说的是「这个标签里我刚才看的那篇」。历史必须
  挂在标签上，随标签关闭消失，不跨 vault、不跨重启。

## What Changes

1. **手势统一**：正文内部链接（wikilink / 相对路径 md）的**普通点击**与文件树单击同义——
   当前标签就地跟随换文档；当前标签有未保存修改时退回新标签（原标签与修改原样保留）。
   **⌘-点击**与文件树 ⌘-点击同义——新开标签并激活。**⌘⏎** 与 ⌘-点击同一条 `link.follow`
   命令、同一落点（新标签）。外链 / vault 内资产 / 纯锚点忽略「当前 / 新标签」之分：普通点击
   不产生打开请求，仍只由 ⌘-点击 / ⌘⏎ 激活（既有安全语义不变）。
2. **普通点击的判定在抬起时完成**：按下只记录目标、不预导航，因此 widget 的按压进入源码与
   原生拖选照旧可达；指针位移超过点击抖动视为拖拽、不导航。Shift / Alt / Ctrl + 普通点击保留
   原生手势与选区结果；双击第二下不重复导航。
3. **每标签的文档访问历史**：每个标签记自己的文档栈（当前标签就地换文档时入栈，⌘-点击 / 新
   标签不继承历史）。新增 `nav.back` / `nav.forward` 两条全局命令，默认绑 `⌘[` / `⌘]`；
   `⌘⇧[` / `⌘⇧]` 经既有 `SHIFTED_SYMBOLS` 归一后仍归 `tab.prev` / `tab.next`，两对键互不
   抢占。Back / Forward 只操作当前标签的文档替换，不切换标签、不写全局历史。
4. **历史的运行期边界**：历史只在内存里，不落盘、不跨重启、不跨 vault；标签关闭即丢弃；
   跨 pane 移动标签随会话对象迁移；改名 / 目录移动后历史里的路径同步重映射。Back / Forward
   回到某条 entry 时恢复离开时的顶行。外部只读 entry 只存内存，Back 到它按既有链路新开外部
   标签（当前标签的 index 不动——已知边界，见下）。

## 自裁结论（本 change 的决策记录）

- **dirty 时 Back / Forward 拒绝，不退回新标签**：Back / Forward 的合同是「只操作当前标签」，
  退回新标签会让「Back 之后标签数变多」成为隐式副作用。拒绝复用既有 `save.guard` 提示
  （D1129 / D1130 作为动作名；命令标签 D1125 / D1126 带大写、不做插值），MUST NOT 丢内容。
- **先判历史再看 dirty**：当前标签没有可去的历史时 Back / Forward 是空动作（MOVE_STOP），
  MUST NOT 在 dirty + 无历史时弹一条与动作无关的保存提示。
- **点击用 mouseup 判定、mousedown 不 preventDefault**：保留 widget 按压进入源码、原生拖选
  与「第一次 drag 只进入源码」的既有口径；导航判定只在抬起且无位移时发生。
- **新标签装载顺序改为「后台先装载、再激活」**：原顺序先激活空 state 再 dispatch 装载，在链接
  按压窗口会触发 `RangeError: Position 2 is out of range for changeset of length 0`。这是修复
  该崩溃的必要顺序，行为合同不变（前台最终仍是装载后的目标文档）。
- **不写兼容层、不做全局历史、不持久化、不改 CM 文本撤销**：单用户、零外部消费者，按方法论
  「变更默认直接切断」。
- **不更新视觉基线**：本 change 不改变任何静态像素口径；按 Alex 既有裁决，基线更新是人肉
  裁决点，本批不触发。
- **旧 scenario 名保留为历史锚**：`wikilink-navigation` 的「无修饰点击 widget 中部进入源码」
  在归档身份上保留原名；正文改为「按压相位显露源码、抬起若为点击则跟随链接」——按压相位
  仍然进入源码，名称因此没有说谎。

## r1 返修记录（2026-12-06）

K3 对 `c9d98b23` 判不可 merge，真机 r1 的 865 / 899 也失败。逐项定位与修复如下（本段是返修
证据的入口，不替代测试）。

### P1：迟到装载覆盖在途变 dirty 的源标签（数据丢失，已修）

- **根因**：`openFile` 在 `fs_read_snapshot` 之前固定 `targetSession`，`loadSessionContent`
  await 回包后直接 `reloadSession(targetSession, ...)`。期间用户切走再切回 A 并输入时，A 已
  dirty，但装载收尾只看 `isCurrent(request)`（切标签不推进这个序号），于是 B 的内容覆盖 A。
- **修复**：装载收尾在覆盖前复查**目标会话本身**的 `dirty` 与会话身份；普通打开改落新标签
  （`forceNewSession`，绝不复用 dirty 空文档），Back / Forward 安全 abort；成员复查（关闭 /
  vault 切换）照旧先于这些判断。`save.noteOpened` 也移到复核之后，失败的收尾不再登记目标
  revision。
- **回归**：Chromium 三条真实链路——延迟 B → 切 C → 回 A → 输入 → B 回包（改落新标签）；
  Back / Forward 在途变 dirty（安全放弃，不新开）；在途关闭源标签（回包不复活）。三条都走
  真实 `openFile` / `reloadSession` / `snapshotDelayMs` 链路。

### P2：指针手势只看按下时刻（已修）

- **根因**：mouseup 只查 `metaKey`，按下后才按下的 Shift / Alt / Ctrl 在抬起时仍会导航；
  `pressed` 也不带源会话身份，且 mouseup 落在编辑器外时记录不会清理。
- **修复**：抬起时复查 Shift / Alt / Ctrl / Meta、指针位移与源会话（对象 + path）；按下后的
  修饰键 keydown 直接作废本次手势；window 的 mousedown / mouseup / blur 清理过期按压。回归
  覆盖四种中途修饰键、按住期间 `⌃⇥` 切标签、编辑器外抬起后的过期按压。

### P2：历史失败仍写 seed / 离开行（已修）

- **根因**：`beginPush` 在历史为空时立即 seed 当前文档，既有栈时立即改写离开行；`beginTraverse`
  在计算目标前也先写离开行。随后 abort 不回滚，违反「失败不写历史」。
- **修复**：`beginPush` / `beginTraverse` 只把 seed、路径快照与离开行放进 pending；`commit`
  成功时才落账，`abort` 不碰 entries / index。`remapAll` 同步 pending 里的 seed / sync 路径。
  单测覆盖首次失败不 seed、既有栈 push / traverse 失败逐项不变、栈尾 traverse 不写行、pending
  期间改名。

### Native r1：865 / 899 归因

- **865**：两处驱动问题，不是产品缺陷。① 首步把焦点落在首行行尾后直接按 `→`，光标实际去了
  下一段，`z` 落进正文——改为 `⌘↑` 回篇首再 `→` 进入 span；精确源码编辑 / undo / save 的断言
  全部保留并通过。② Back 后源文档以**渲染态**上屏（`plain`），断言只写了源码态 `[[plain]]`
  才假红——改为判源文档正文 `第二段内容`，并加「不是 plain.md」。
- **899**：普通点击被识别成 `⌘`-点击、后续键入被识别成 `⌘X`。真机取证（DOM 侧临时探针 +
  `CGEventSource.flagsState`）确认系统修饰位停在 Command（`0x20100000`）；根因是验收驱动的
  `cgevent-click.swift` mode 6（Meta / Ctrl / Shift / Alt 点击）只把 flags 挂在鼠标事件上、
  不抬起修饰键，污染后续所有真实点击与键入。修复 mode 6：点击后逐个 keyUp 用到的修饰键并
  自检残留为零；清位后 899 的普通点击 / Back / Forward / Meta 点击 / 标签循环全部按合同执行，
  后续 dirty 键入也可落地。产品侧未改键位，`⌘[` / `⌘]` 未替换。

## r2 完整视觉集成返修（2026-12-06）

完整像素门禁首跑暴露九项失败：两项是新增 `nav.back` / `nav.forward` 后的旧计数，一项是链接
普通点击的旧期望，六项是同一真实产品回归。新标签「先装载、再激活」走了 editor 的后台分支，
导致目标文档四阶段 ready 全缺，并继承上一篇文档的滚动位置。修复不回退装载顺序：仅内部文档
显式选择延迟 ready，首次激活时补发一次并复位篇首；pane 复合句柄同步透传该选项。普通切标签、
后台自动重载、恢复备份与外部只读文档不扩大事件语义。新增完整 ready / 切换不重发与双长文档
视口测试；修复前 B 的 ready 为空、视口 4650 ≠ 0，修复后相关 28/28 通过。

## Known boundary（如实登记，不扩 scope）

- **外部只读 entry 的 Back**：外部只读文档的 entry（绝对路径）只在内存里；Back 到它时按既有
  `openExternalText` 链路**新开一个外部标签**，当前标签的历史 index 不动。连续 Back 可能打开
  多个外部标签——本 change 不改外部文档的打开语义（外部标签恒为新开），把它记为已知边界。
- **历史按会话对象身份归属**：`WeakMap<EditorSession, HistoryState>`。关标签 / vault 复位后
  会话对象被丢弃，历史随之消失；会话恢复建新对象，因此重启不恢复（Non-goal）。
- **恢复顶行只在「当前标签自己换文档」时生效**：目标文件已在别的标签里打开时，激活那份标签
  不会把它的视口拽到历史行（那份标签有自己的位置）。

## Non-goals

- 不做全局（跨标签）的导航历史，不做浏览器式的标签激活历史。
- 不持久化历史，不跨 vault / 重启恢复。
- 不改变 CM 的文本撤销栈（`⌘Z` 仍只撤销字符编辑）。
- 不改变外链 / vault 内资产 / 纯锚点的激活门槛（普通点击仍不激活）。
- 不改变文件树单击 / ⌘-点击的既有落点，不改变快速打开、另存为、崩溃恢复的落点。
- 不更新视觉基线，不做原型。

## Impact

- specs：`multi-tabs`（打开语义的手势统一、每标签访问历史）、`keymap-commands`
  （link.follow 的指针落点、nav.back / nav.forward 键位）、`wikilink-navigation`
  （widget 指针入口）、`editor-live-preview`（标准链接的指针激活归属声明）。
- code：`src/nav-history.ts`（新）、`src/main.ts`、`src/link-follow.ts`、`src/keys.ts`、
  `src/command-meta.ts`、`src/copy-data.ts`、`文案-Copy.md`。
- tests：`tests/unit/nav-history.test.ts`（新）、`tests/unit/keys.test.ts`、
  `tests/unit/replace-widget-registry.test.ts`、
  `tests/visual/scenes/unify-document-navigation-dec06.spec.ts`（新）、
  `tests/visual/scenes/wikilink-caret-reveal.spec.ts`；真机场景 899（新）与 865（更新）。
- 关联约束：ADR 0003 §3（不改写源文件）、REVIEW.md「同一语义两处真源」/「断言等价于子串」、
  AGENTS.md「变更默认直接切断」。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：已合并 | 最终评审前实现 `62eb912c3ca180a1a7fec42cccec344cc20434aa`；合并 `74a89068` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是：最终整栈 quick `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0 | `.local/missions/unify-document-navigation-dec06/gate-quick-after-ready-fix.log`；2433 单测、相关 Chromium 110、build、OpenSpec 44、326 个场景静态检查均通过 |
| native PASS | 是：最终整栈 899 / 865 PASS，全队列 8/8、exit 0 | `.local/acceptance/2026-12-06-ux-navigation-final-r2/`；返修前失败证据 `.local/acceptance/2026-12-06-unify-document-navigation-native-r1/` |
| archived | 是：归档提交 `3524a00119f50f04fcfce9d4466f2ce400b722b4`，`--archived` PASS、exit 0 | 4 条 MODIFIED / 对比 116 段 / 人工恢复 0 / 声明认领 0；`.local/missions/archive-ux-navigation-dec06/navigation-audit.log` |

### 归档前五要件

1. 节点 1 已批；r1 / r2 返修均为原导航合同内的竞态与装载边界修复；本 change 自身无新增像素基线。
2. 原实现 K3 clean/merge；ready / 视口修复 K3 clean/merge 绑 `1ed6d11040cd8b4aa01fab981177b40b1787e0b9`：`.local/missions/unify-document-navigation-dec06/ready-fix-independent-review.md`；最终整栈 K3 clean/merge 绑 `fc9b3d682d4e6084ac1be8ed078167757bd2a118`：`.local/missions/unify-document-navigation-dec06/final-independent-review.md`。
3. 实现、反向红、结构、quick 与 native 任务均完成；仅最终门禁与归档项在收尾时核销。
4. 最新 quick / native 见五态表；完整 gate visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0：`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
5. 归档前对账与严格校验随 quick 通过；`docs/backlog.md` 本 change 队列条目唯一。
