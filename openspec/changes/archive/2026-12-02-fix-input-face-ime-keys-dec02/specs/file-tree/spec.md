## MODIFIED Requirements

### Requirement: 内联编辑输入框的全选（⌘A）

文件树的内联编辑（重命名 / 新建文件 / 新建子目录）输入框是一种**输入面**：框内已有原条目名
（重命名）或预填默认名（新建文件）时，`⌘A` SHALL 选中其中的**全部输入内容**（输入框只含主文件名，
不含 `.md` 扩展名），MUST NOT 选中编辑器正文、文件树其它行或候选列表。

接管 SHALL 由**统一键位层**按输入面完成（`selectAllAt` 落到该输入框并调用其自身的全选、
`preventDefault`），合同见 `docs/specs/text-input-faces.md`；`src/tree.ts` 的 `wireEdit` MUST NOT
另写一份本地 `case "Cmd-A"` / `input.select()`。Enter 提交、Esc 取消、失焦取消与末段名校验的
**非组合期**口径不变；它们的组合期与 IME 确认拍准入由下一条要求定义，`wireEdit` MUST NOT 各自
另写一份 `isComposing` 判断。输入法组合期（`isComposing` 或 `keyCode === 229`）的 `⌘A` MUST NOT
被接管、MUST NOT 建立全选。

#### Scenario: 重命名时 ⌘A 全选原名

- **WHEN** 用户对 `plan.md` 发起重命名，把光标移到输入框末尾后按 `⌘A`，再键入 `renamed.md` 并 Enter
- **THEN** 输入框内容在键入后是 `renamed.md`（MUST NOT 变成 `plan.mdrenamed.md` 一类的追加形态）；
  提交经既有改名链路完成，编辑器正文与选区不变

#### Scenario: 新建文件时 ⌘A 重新全选预填默认名

- **WHEN** 目录菜单「新建文件…」打开内联编辑框（默认名已预选），用户把选区收成光标后按 `⌘A`
- **THEN** 预填默认名被整体选中（`selectionStart = 0`、`selectionEnd = value.length`）；
  随后键入即替换整段，Esc 取消不产生创建调用

#### Scenario: 组合期 ⌘A 不被接管

- **WHEN** 内联编辑框里的输入法组合进行中（`isComposing` 为真或 `keyCode === 229`）按下 `⌘A`
- **THEN** 该键不被消费、输入框不建立全选、编辑态保持；组合结束后的下一拍才回到本要求

## ADDED Requirements

### Requirement: 内联编辑的 Enter / Escape IME 准入

文件树内联编辑框的就地键 SHALL 经 `src/ime-keys.ts` 的共享 IME 准入（合同
`docs/specs/text-input-faces.md` 的 T4），MUST NOT 在 `wireEdit` 里另写一份组合期判断或确认窗。
以下三类 keydown 都 MUST NOT 提交、MUST NOT 取消、MUST NOT 退出编辑态，也 MUST NOT 由本层
`preventDefault`（交还输入法 / 平台）：

- 组合期（`isComposing` 为真或 `keyCode === 229`）的 `Enter` / `Escape`；
- `compositionend` 之后由 WebKit end-first 序送达的无修饰 `Enter`（确认窗内，`isComposing`
  已复位且 `keyCode` 可能为 13）；
- 组合期内的任何其它就地键。

非组合期、确认窗外的无修饰 `Enter` SHALL 照常提交，`Escape` SHALL 照常取消，两者 SHALL
`preventDefault`；提交失败（校验 / 撞名 / 后端拒绝）时编辑态与输入串 SHALL 保留。`⇧Enter` /
`⌘Enter` / `⌃Enter` 不是 IME 确认键，MUST NOT 被确认窗吞掉；它们在输入框里的行为不变。

#### Scenario: 组合期 Enter 不提交重命名

- **WHEN** 重命名框处于输入法组合期（`isComposing=true` 且 `keyCode=229`），用户按 Enter 确认候选
- **THEN** 不发出 `fs_rename_entry`，编辑框仍在、焦点仍在其内、输入串逐字保留；
  该 keydown 的 `defaultPrevented` 为 `false`

#### Scenario: WebKit 组合期确认（isComposing 已复位、keyCode 229）不提交

- **WHEN** 组合期内到达的确认 Enter 报 `isComposing=false`、`keyCode=229`
- **THEN** 不发出 `fs_rename_entry`，编辑框仍在、输入串逐字保留；`defaultPrevented` 为 `false`

#### Scenario: compositionend 后的确认拍不提交

- **WHEN** 输入法先派 `compositionend`，随后在确认窗内送达无修饰 Enter（`isComposing=false`、
  `keyCode=13`）
- **THEN** 不发出 `fs_rename_entry`，编辑框仍在、输入串逐字保留；`defaultPrevented` 为 `false`；
  确认窗过后下一次普通 Enter 才提交

#### Scenario: 普通 Enter 正向对照

- **WHEN** 没有组合、也不在确认窗内，用户在重命名框按 Enter
- **THEN** 提交经既有改名链路完成（`fs_rename_entry` 恰一次），编辑态退出；该 keydown 的
  `defaultPrevented` 为 `true`

#### Scenario: 普通 Escape 仍取消

- **WHEN** 没有组合、也不在确认窗内，用户在内联编辑框按 Escape
- **THEN** 编辑退出、临时行撤掉，磁盘逐字节不变；该 keydown 的 `defaultPrevented` 为 `true`

#### Scenario: 组合期 Escape 不取消

- **WHEN** 输入法组合进行中，用户按 Escape 取消候选
- **THEN** 编辑态保持、输入串保留；本层不 `preventDefault`
