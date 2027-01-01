# Proposal: vault 外只读文件选中文字时照样弹出摘录钮，但禁用并说明原因

- Change ID: `disable-external-quote-jan01`
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录
> 节点 1（提案评审）：**通过**——Alex 2027-01-01 对齐会话逐条确认本批裁决表后原话「开工，全部都可以安排了」。
> 本项裁决（裁决表 G）：「仍然不能引用，但照样弹出按钮，按钮变灰，并说明为什么不能（vault 外只读文件不能引用）」。
> 范围严格限于这一句；文案措辞与禁用态的可访问性实现属「低影响、易回滚的小取舍」，由 agent 起草。

## Why

Alex 反馈（2027-01-01）：在 vault 外只读文件里选中文字，不出现「摘录到对话」钮，让人以为是 bug。

现状查证：

- 挡住的位置是装配层，不是手势模块本身。`src/main.ts` 给 `createQuoteGesture` 的 `activePath` 依赖对 vault 外只读会话
  （`EditorSession.external === true`）返回 `undefined`；`src/quote-gesture.ts` 的 `currentSelectionRect` 把
  `activePath() === undefined` 当「无效选区」，于是钮不浮现。这条关闸随按路径快速打开的那次实现（提交 `d93f11f4`）落地，
  理由写在代码注释里：卡片按 vault 相对路径寻址，外部文档的绝对路径没有基准，点卡片会落到「已失锚」。
- living spec 没有写这条规则：`openspec/specs/harness/spec.md`「摘录引用卡片」只说选区后出现钮；
  `openspec/specs/quick-open/spec.md`「vault 外文本文件的只读打开」列了外部会话 SHALL NOT 做的事（写盘、dirty、监听、阅读位置等），
  其中没有摘录；该 change 的归档目录里也没有任何「摘录」字样。结论：不能摘录是实现期的正确决定，但**规格漏写**，
  对用户也没有任何反馈——与「编辑尝试给一次性提示」那条同类问题，只是没被照顾到。

## What Changes

1. `harness`「摘录引用卡片」补写 vault 外只读会话的口径（MODIFIED，整条替换）：仍然 MUST NOT 生成卡片；选区手势照常浮现钮，
   钮为禁用态——`aria-disabled="true"`、变灰、指针默认、悬停提示与读屏名说明原因；点击 / `Enter` / `Space` 不生成卡片、
   不打开面板、不改文档；切回 vault 内会话即恢复可用。
2. 禁用用 `aria-disabled` 而不是原生 `disabled`：原生 disabled 的按钮不接收指针事件（悬停提示出不来），也移出了键盘焦点序。
   仓内先例：`src/search.ts` 的替换钮同时写 `aria-disabled`，`src/link-suggest.ts` 的失效行、`src/vault-switcher.ts` 的失效行只用
   `aria-disabled`；变灰配方取 `.lumir-link-suggest-item[aria-disabled="true"]` 的 `--text-3` + `cursor: default`。
3. 两条新文案（`文案-Copy.md` + `src/copy-data.ts`，放在摘录卡片文案 D370–D374 之后）：悬停提示「vault 外的只读文件不能摘录到对话」/
   "Read-only files outside the vault can't be quoted to chat"；读屏名「摘录到对话（vault 外的只读文件不能摘录）」/
   "Quote to chat (read-only files outside the vault can't be quoted)"。用「摘录」而不是「引用」：本功能的既有文案一律叫摘录（D370–D372）。

## Non-goals

- 不让 vault 外文件可以摘录（不给卡片引入绝对路径寻址）。
- 不改钮的出现时机、落点、钳制与可见文字；不改 vault 内会话的任何行为。
- 不改 transcript 消息摘录钮（它的来源是对话消息，与 vault 外文件无关）。
- 不加一次性 toast：原因已在钮上常驻可见（悬停）与可读（读屏名）。

## Impact

- 影响的 specs：`harness`（MODIFIED「摘录引用卡片」）。
- 影响的代码：`src/quote-gesture.ts`（新依赖 `activeExternal`、禁用态与点击守卫）、`src/main.ts`（装配 `activeExternal`）、
  `src/style.css`（禁用态样式）、`src/copy-data.ts` + `文案-Copy.md`（D1615 / D1616）。
- 测试与验收：`tests/unit/quote-gesture-axpress.test.ts`（禁用态三条）、新视觉场景 `tests/visual/scenes/quote-disabled-external-jan01.spec.ts`
  （含两张新元素基线）、新真机场景 `scripts/acceptance/scenarios/1380-quote-disabled-external.md`。
- 视觉：新增的是一个新状态（此前 vault 外不出现钮），没有既有基线被改动；两张新元素基线在更新前给 Alex 看截图。
- 关联约束：仓库信息卫生（fixture 全为合成路径与正文）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔待合并〕 |
| released | 否 | 本批不打包 |
| machine PASS | 否 | 〔待填〕 |
| native PASS | 否 | 〔真机跑批由编排方合并后统一做〕 |
| archived | 否 | 待归档 |
