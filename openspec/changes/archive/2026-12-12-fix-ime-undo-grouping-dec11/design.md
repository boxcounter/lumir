# Design: 普通文本 IME 组合的撤销分组

## 1. 现场与根因

撤销分组由 CM history 的事件合并决定（`@codemirror/commands` 6.11.1 dist `addChanges`，L500–510）。合并判据是一条 `if`：

```
lastEvent && lastEvent.changes && !lastEvent.changes.empty && event.changes &&
  (!userEvent || joinableUserEvent.test(userEvent)) &&
  ((!lastEvent.selectionsAfter.length && time - this.prevTime < newGroupDelay &&
      config.joinToEvent(tr, isAdjacent(lastEvent.changes, event.changes))) ||
      // For compose (but not compose.start) events, always join with previous event
      userEvent == "input.type.compose")
```

两个缺陷各由一个子判据造成：

- **E（空撤销步，L501 前置判据）**：拼音提交的事务序是 `insertCompositionText s/h/i`（首拍 `.compose.start` 起事件、其后 `.compose` 并入）→ `deleteCompositionText`（并入、把事件 ChangeSet 合成到空）→ `insertFromComposition 是`（L501 `!lastEvent.changes.empty` 为假，另起事件）。于是 done 栈里多出一个空事件，真机 t=17449 的 undo `doc:false, changes:[]` 即它。
- **F（组合并入无关步骤，L507 无条件并入）**：组合首拍若落在 compositionend 之后（view L5334 已清 `compositionFirstChange`），userEvent 是精确 `input.type.compose`；L507 对其**无条件并入**前一个事件，不查时间 / 相邻 / joinToEvent。实验 F：`abc` 后 10 分钟来这条回读，被并入 `abc`。

Lumir 自己的 `joinToEvent`（master 的 `sessionJoinToEvent`，`src/ime-collapse-session.ts:181-184`，源自 329fda90）只对 `.compose.start` 返回 false，管不到 L507 的旁路、也管不到 L501 的空事件短路。

## 2. 机制选型：命令层（选定）vs history 层

### 2.1 备选 B：history 层预防（保留组合事件非空）——否决

要让 `insertFromComposition` 并入组合事件，前提是前一事件非空。线性文本没有非空的收拢垫底（矩形方案靠清空 cell 的非空改动垫底），`deleteCompositionText` 之后事件恒变空，L501 在 joinToEvent 之前就短路，history 配置层没有钩子能阻止这条短路。唯一能保持事件非空的 history 层办法是会话 + 收拢垫底，而评审 r1 已证它对普通文本逐词走退路重放、且要 compositionstart 派发（撞 wikilink 合同）。结论：history 层无干净的预防。

### 2.2 备选 A：命令层收口——选定

空事件本身无副作用，只在撤销 / 重做时变成「按了没反应」。因此在命令层把空条目跳过即可，不碰组合期 DOM、对每次按键零开销、md / code 两种模式统一。代价是撤销栈里仍残留空条目，合同按可观察行为写（每次 ⌘Z / ⌘⇧Z 必有可见变化）、不写栈深度。

## 3. 撤销 / 重做跳过空步（修 E + 取消后重做）

只用公开 API 实现（`historyField` 的声明是 `StateField<unknown>`、`HistoryState` / `pop` / `fromHistory` 都未导出，不能直接读栈构造单条跨多步的事务）：

1. 用公开命令 `undo({ state: s, dispatch: (tr) => … })` 做**试算**拿到撤销事务 `tr`；若 `tr.docChanged` 为假（空条目），就从 `tr.state` 接着试算下一条，直到某条 `docChanged` 为真，或命令返回 false。
2. 把这串事务用 `view.dispatch(trs: Transaction[])` 一次性交给 view——view 只更新一次。
3. 链上找不到改文档的那一条时**什么都不派发、返回 false**（否则空条目的 startSelection 会把选区改掉，违反「无事发生」）。
4. 重做对称处理。

这与 table-selection 分支 `countMarkedEventsOnTop` 的试算写法同构，可抽成一个小函数复用。

纯选区条目：CM 的常规 undo（`pop(side, state, false)`）在栈顶事件 `!event.changes` 时返回 null，即选区变化本就不构成撤销步——与原生 macOS「选区变化不进撤销栈」一致，命令沿用不改。

取消后重做的空步：取消（marked text 插了又删）同样留下一个空事件；重做命令用同一规则跳过它，⌘⇧Z 不会变成 no-op。

菜单启用态：`undoDepth` / `redoDepth` 仍把空事件计入栈长，菜单可能比「真实可撤步数」多亮一次；按「一次 ⌘Z 必有可见变化」的合同，多余那一次按下无事发生。是否同步修正菜单深度留作实现期的 P3，不写进合同。

**原生 historyUndo / historyRedo 入口（P3）**：菜单 Undo / Redo 已是自定义项并接到 `editor.undo` / `editor.redo`（`src-tauri/src/lib.rs:790-802`、`src/main.ts:4673`），会走新命令；但 `history()` 自带的 beforeinput 手柄会直接调 CM 的 `undo` / `redo`，绕过跳过逻辑。实现期要么用一个更高优先级的 beforeinput 手柄把这两个 inputType 也导向新命令，要么证明这条路径在 Lumir 里不可达。

## 4. 组合首拍改标（修 F）

L507 只对**精确** `input.type.compose`（不等于 `.compose.start`）无条件并入。修法：把「本次组合还没有任何 `.start` 回读」时到达的精确 `input.type.compose` 首拍改标为 `input.type.compose.start`，于是它走普通合并路径，由 329fda90 规则（`joinToEvent` 对 `.start` 返回 false）另起事件，不再并入更早的无关步骤。

- **判据**：`tr.annotation(Transaction.userEvent) === "input.type.compose"` 且「本次组合尚无 `.start` 回读」。后者用 `createEditor` 闭包里的**组合计数**追踪：compositionstart 的 DOM handler 里自增（不派发），过滤器读闭包判断「本次组合是否已有 `.start`」——不靠「结算后复位」的派发（`composition-settle.ts` 超重试上限会静默 return，复位可能永久丢，标志卡住后下一次 F 不再改标）。
- **只改首拍**：已有 `.start` 的普通拼音组合，其后 `.compose` 回读保持 L507 组内合并，不改标（评审 r1 FIG-P2-1 已证全量改标会把一次组合拆成多个残片事件）。
- **P3 保注解与效果**：改标返回替换事务 spec，必须带上原事务的 effects（`selection-normalize` 追加的 `setComposing`）与 annotations（`Transaction.time` 等），只改 `userEvent`。
- **与矩形会话共存（P3）**：矩形会话里精确 `input.type.compose` 回读本应 L507 并进收拢事件（那是矩形方案要的结果），改标成 `.start` 会改走第一分支（受 500ms 与 `selectionsAfter` 约束）可能拆开、转而依赖退路重放。故改标 MUST 在 `imeCollapseSession` 活跃时不生效（读 `imeCollapseSessionField`，`src/ime-collapse-session.ts`）；无论本 change 与 table-selection change 哪一个后合并，后合并方补一条两者共存的单测。

## 5. 非空选区上组合后取消（裁决点：恢复与否，见 proposal）

选中词 → 组合（选区被替换为 marked text）→ Esc 取消，WKWebView 里选区在首拍就被删掉，取消只删 marked text、不还选区。是否恢复被替换文本是产品取舍（偏离 WKWebView 现状），列为「待 Alex 裁决」；本 design 按**推荐项（恢复）**描述机制，选项 B 只把 spec 场景换成「删除选区算一个撤销步」，机制不写。

**恢复的机制**：从**两个来源之一**捕获组合前文档与选区（`tr.startState`）——(a) 多行线性选区时 CM compositionstart observer 先以 `userEvent: "input"` 删掉跨行选区（REVIEW.md #28 无多行线性选区的原生 trace，两种顺序都要处理）；(b) 单行 / WebKit 原生路径时首拍回读直接替换非空选区。compositionend 结算时按**结果**判「未提交文本」——结算后的文档恰好等于「组合前文档删去被替换区间」且该处无插入。MUST NOT 用 `compositionend.data`：Safari 取消时会把 marked text 当作 data 送来，table-selection 的视觉用例 `table-empty-cell-caret-dec10.spec.ts:458` 已覆盖该变体。判为取消时，用 §3 的 skip-empty 试算链拿到撤销事务（撤销「空组合事件 + 观察者删除」两条），确认链尾 `state.doc` 等于捕获的组合前文档、选区等于组合前选区，然后一次派发——被替换的词与选区（事件的 startSelection）一起恢复，**不新增撤销步**。不一致则不动并落诊断。重做侧留下的那一条与 table-selection 的「取消后 ⌘⇧Z 恢复收拢态」同口径，写进 spec。

## 6. 中文之后紧接拉丁键入（与现状相同，TextEdit 对照为准）

提交拍是 `input.type.compose`、后续拉丁键入是 `input.type`，命令层方案不改 joinToEvent，所以提交后拉丁键入的分组**与现状（master）相同**：CM 在 500ms 内、位置相邻、且无纯选区回读打断（`selectionsAfter` 为空）时并组，有光标移动 / 选区变化则分开。合同不写硬 SHALL 并组——WebKit 提交后若先来一条纯选区回读就不会并组，其它输入法未验证，写死 SHALL 会让原生验收撞上做不到的断言。口径写成「与现状相同，以原生 TextEdit 对照为准」，原生侧做一次 TextEdit 对照复核（§10）。

## 7. 不经组合的整句插入（Chatterfly / 听写）

整句 `insertText` / `insertReplacementText` 不走 composition，无组合事件、无空步，CM 按其 `input.type` 路径并组，本就是一个撤销步。合同只补一条显式条款（一个撤销步、不开启组合会话、分组与现状相同）。原生事件路径已厘清（2026-12-11，lead 转 Alex 更正）：Chatterfly **键盘键入**是正常组合路径（266g-run2 记录，与系统拼音同款 compositionstart → insertCompositionText → deleteCompositionText → insertFromComposition → compositionend）；Chatterfly **语音整句上屏**（insertText）未记录、Alex 同意不在本 change 原生验收范围，该条款只留合成层合同。

## 8. 不在 compositionstart 派发

本方案的所有状态写入都挂在回读事务（transactionFilter / extender）与 compositionend 结算回调上，MUST NOT 在 compositionstart 派发事务——`openspec/specs/wikilink-suggestion/spec.md` 的「pending flush 前不得消费或丢弃记录」合同（折叠光标起步的组合在 compositionstart 零派发，见 impl 分支 `selection-normalize.ts:130-134` 注释）。§4 的组合计数在 compositionstart 的 DOM handler 里自增是**闭包内自增、不派发**，不违反本条。

## 9. 范围与依赖

- **范围**：命令层方案天然覆盖 md 与 code 两种模式（二者共享 history 扩展），故撤销条款落在 `keymap-commands`「撤销与重做」；组合侧条款落在 `editor-live-preview`。
- **依赖**：无代码依赖（不复用 table-selection change 的 session / joinToEvent / settle；F 改标依赖的是 master 已有的 329fda90 `joinToEvent`（现为 `src/ime-collapse-session.ts` 的 `sessionJoinToEvent`），不改写）。有一条**语义交叠**：F 改标与矩形会话（`imeCollapseSession`，`src/ime-collapse-session.ts`）对精确 `input.type.compose` 的处理交叠，改标在矩形会话活跃时 MUST 不生效（§4），无论哪一个 change 后合并，后合并方负责补一条两者共存的单测。另有一个文件级接触点：`composition-settle.ts` 的 `CompositionSettleConsumer` 类型联合（master 已是 `"lists" | "link-suggest" | "skill-menu" | "selection-shape" | "rect-ime" | "url-title"`，table-selection change 加了后三个；本 change 再加 `"linear-ime"`），是合并顺序层面小改动。

## 10. 测试与验收

- **EditorState 单测**（复用评审 `zz-rv-linear-sim` 的派发法）：普通段落拼音提交后两次 ⌘Z 无空步（反向必红：去掉命令层跳过即出现空步）；取消后 ⌘Z / ⌘⇧Z 都不空步；精确 compose 首拍改标后不并入更早无关事件（反向必红：去掉改标即并入）；非空选区组合后取消用撤销恢复（反向必红：改成新派发恢复事务即多出一个撤销步；判据改用 `compositionend.data` 即被 Safari 取消变体骗过）；列表 marker 规则保持（反向必红：去掉 329fda90 即并组）。
- **共存单测（P3）**：F 改标与矩形会话共存——后合并的一方补，断言矩形会话活跃时改标不生效、收拢 + 提交仍一个撤销步。
- **视图 / 原生回归**：`wikilink-suggestion`、`list-semantics-dec05`、`markdown-editing-stability` 等 IME spec 在两引擎全绿（compositionstart 零派发）。
- **原生验收**：原生 Pinyin 与 Chatterfly 各验「一次提交一次 ⌘Z、无空步、取消不留步、拉丁混打分组」；先采一条 Chatterfly / 听写的原生 trace 定事件路径再写场景；中文接拉丁的分组以一次原生 TextEdit 对照复核；选区替换后取消的最终口径按「待 Alex 裁决」选项 + Alex 的 30 秒 TextEdit 对照结果定；无机器通道的项登记为人工观察项。