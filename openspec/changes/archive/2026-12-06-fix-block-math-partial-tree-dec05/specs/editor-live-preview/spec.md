# editor-live-preview 增量规格

## ADDED Requirements

### Requirement: 部分语法树的代码上下文判定

代码上下文判定 SHALL 区分「代码内（inside）」「确定代码外（outside）」与「当前 state 快照树未覆盖（unknown）」三态。快照树未覆盖的位置 MUST NOT 被当作确定 outside；未知位置的数学公式与 wikilink 装饰 SHALL 暂不发布，待语法树推进后的重算再决定。判定 MUST 基于 state 的快照树（`syntaxTree(state)`），MUST NOT 把 `syntaxTreeAvailable` 的 live context 值当作快照已覆盖的证据。`isInsideCodeContext` 的节点集合（fenced / indented / inline code、HTML block）与 `findMathSpans` 的围栏词法保持不变。

#### Scenario: 未覆盖的缩进代码块不误装饰

- **WHEN** 1MB 级文档恢复到深层位置，目标位于缩进代码块内的 `$$...$$`，且首次 load 事务的快照树尚未覆盖该位置
- **THEN** 该位置不被判定为 outside，块级公式 widget 不发布；文档与选区不变

#### Scenario: 未覆盖的 HTML 块不误装饰

- **WHEN** 同一文档的 HTML 块内 `$$...$$` 位于快照树未覆盖的位置
- **THEN** 该位置不被判定为 outside，块级公式 widget 不发布

#### Scenario: 覆盖后未知转为确定

- **WHEN** 后台解析推进，快照树覆盖到目标位置，且文档与选区没有变化
- **THEN** 判定改为 inside 或 outside；代码上下文内的目标仍不发布，确定在代码外的合法公式可以发布

### Requirement: 块级数学随语法树推进重算

块级数学 StateField SHALL 在语法树推进时重算，即使文档与选区不变。覆盖后，代码块 / HTML 块内的误装饰 MUST 消失，合法块公式 MUST 保留；不得要求额外编辑、选择或显式事件。重算 MUST 使用与 inline 装饰相同的 state 树比较口径，不得新增统一 timer 或全局异步状态机。

#### Scenario: 树推进发布合法公式

- **WHEN** 首次 load 时围栏外合法 `$$...$$` 因快照未覆盖而暂不发布，随后解析推进覆盖到它
- **THEN** 无需文档或选区变化，块级公式 widget 发布

#### Scenario: 树推进清除误装饰

- **WHEN** 首次 load 时缩进代码块 / HTML 块内的 `$$...$$` 被误装饰（修复前的形态），随后快照树覆盖到它们
- **THEN** 重算按 inside 处理，误装饰消失；文档与选区不变

### Requirement: 围栏词法与源文件不变

`findMathSpans` 的围栏跳过词法 MUST NOT 因本 change 改变；围栏内 `$$` 继续不进候选。修复 MUST NOT 改写文档文本、保存载荷、合法公式的呈现或既有显露行为。

#### Scenario: 围栏内块公式保持源码

- **WHEN** 文档含围栏内的 `$$...$$`
- **THEN** 该行保持源码（词法层跳过），围栏外的合法 `$$...$$` 仍按既有行为渲染
