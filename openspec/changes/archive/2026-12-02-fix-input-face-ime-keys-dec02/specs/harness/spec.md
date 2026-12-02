## ADDED Requirements

### Requirement: 审批理由输入面的 IME 让路

审批卡（会话内批准卡与子运行批准卡）的「理由」`textarea` 是以 `⌘Enter` / `⌃Enter` 拒绝的就地键
输入面。它的 IME 准入 SHALL 使用 `src/ime-keys.ts` 的共享谓词 `isImeKeydown`（合同
`docs/specs/text-input-faces.md` 的 T4），MUST NOT 在面板里另写一份 `isComposing` 判断。
输入法组合期（`isComposing` 为真或 `keyCode === 229`）的 `⌘Enter` / `⌃Enter` MUST NOT 执行拒绝、
MUST NOT 被本层 `preventDefault`，理由文本与待批状态 SHALL 保留。IME 的候选确认键是无修饰
Enter，`⌘Enter` / `⌃Enter` 不是确认键，因此不适用 `compositionend` 后的确认窗；本面 MUST NOT
把无修饰 Enter 当拒绝动作。非组合期的 `⌘Enter` / `⌃Enter` SHALL 照常拒绝并 `preventDefault`，
决策保持既有幂等（同一批准项只有第一次生效）。

#### Scenario: 组合期 ⌘Enter 不拒绝

- **WHEN** 理由框处于输入法组合期（`isComposing=true` 或 `keyCode=229`），用户按 `⌘Enter`
- **THEN** 批准项仍待批、理由文本逐字保留、没有发出批准决策；该 keydown 的
  `defaultPrevented` 为 `false`

#### Scenario: 普通 ⌘Enter 仍拒绝

- **WHEN** 没有组合，用户在理由框输入原因后按 `⌘Enter`
- **THEN** 批准项被拒绝一次，理由进入终态记录；该 keydown 的 `defaultPrevented` 为 `true`
