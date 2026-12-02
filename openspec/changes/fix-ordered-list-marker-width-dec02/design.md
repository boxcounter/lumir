# Design: 有序列表自动重排后同步后代缩进

## 1. 根因与收窄面

上游 `insertNewlineContinueMarkupCommand` 在有序列表续行时调用内部 `renumberList`：
它只把后续项 marker 里的数字替换成顺延值，**不读取、也不调整后代行**。数字位数变化时
该项内容列变化（`9.`→`10.` 是 3→4），后代行维持旧缩进，CommonMark 的嵌套条件（子项缩进
>= 父项内容列）不再成立，解析树的 `ListItem` 层级随之变浅。

`renumberList` 的两种触发：

1. 非空项续行：`renumberList(inner.item, doc, changes)`，后续兄弟项的数字顺延；
2. 空项退出 / 凸排：`renumberList(..., offset -2)` 等，后续兄弟项可能缩号（内容列变窄）。

内容列变宽是本次报告的缺陷；变窄不会让既有子项掉出嵌套，但合同仍要求「内容列变化即同步
平移」，以保持相对缩进与文本语义（变窄时子项保留的额外缩进不会被无谓放大或缩小）。

## 2. 实现层：委派层捕获 + 单事务合成

不改上游包。`src/enter-indent.ts` 的 `continueMarkupExitEmptyItem` 用一个**只捕获、不落地**
的 `dispatch` 跑一次：

```ts
let base: Transaction | null = null;
const handled = continueMarkupExitEmptyItem({
  state,
  dispatch: (tr) => { base = tr; },
});
```

- 上游返回 false / 不产生事务：照旧返回 false。
- 事务里没有需要调整的后代：直接 `view.dispatch(base)`，行为与现状逐字节一致。
- 有事需要调整：把后代缩进编辑做成以 `base.newDoc` 为基线的 `ChangeSet`，再用
  `base.changes.compose(extra)` 合成**一个** ChangeSet，从原 state 重新建一个事务 dispatch。
  选区用 `base.newSelection.map(extra)` 平移。这样一次 `Enter` 仍是一次撤销步；不需要
  history 分组合并，也不依赖 `userEvent` 时间窗。

```ts
const extra = markerWidthReindentChanges(base); // null | ChangeSet
if (extra) {
  view.dispatch(state.update({
    changes: base.changes.compose(extra),
    selection: base.newSelection.map(extra),
    scrollIntoView: true,
    userEvent: base.annotation(Transaction.userEvent) ?? "input",
  }));
} else {
  view.dispatch(base);
}
```

为什么不在上游事务 dispatch 之后再补一次：那会产生两个事务，即使 history 恰好合并也不满足
「同一事务、一次 undo」的合同；且任何过滤器 / 监听器会看到中间态。

## 3. 受影响项的识别

对 `base.changes` 的每个 change：

1. **只看编号替换**：旧文本与插入文本都匹配 `/^\d+$/`。上游 renumber 的 change 恰好覆盖
   marker 的数字段（不含点 / 括号与后续空白）；新行插入（含 `\n`）与空项删除的 change
   不会命中这一条。
2. **旧行是 ordered list marker**：用 `src/preview/lists.ts` 的 `markerTextAt` 解析旧行
   （同一份纯文本 marker 判定，bare marker 行 / 渲染层已在用），要求 `ordered`、且 change
   区间落在 marker 的数字段内。再用旧语法树在 marker 起点 `resolveInner` 向上找最近的
   `ListItem`，要求父节点是 `OrderedList`——排除正文里的纯数字替换。
3. **内容列比较**：旧行内容列 = `markerTextAt(...).contentFrom - line.from`；新行（
   `base.newDoc.lineAt(fromB)`）同样用 `markerTextAt` 求内容列。**相等即跳过**——`8.`→`9.`
   这类数字变了但宽度没变的项不产生任何编辑，这是「未受影响项逐字节不动」的实现依据。
4. **后代范围**：取旧 `ListItem` 节点的 `to`，用 `base.changes.mapPos(oldItem.to, -1)` 映射到
   新文档；从新 marker 行的下一行到该映射位置所在行，都是该项目的后代行。旧节点范围来自
   上游已经解析过的旧树（`renumberList` 要遍历兄弟项，树覆盖到这些项）；新树只用于读 marker
   行，不依赖它对后代范围的完整性。

多 range / 多次 renumber 时按行起始位聚合位移；同一行被多个受影响项覆盖时位移相加（外层
项的平移会同时移动内层项及其后代，内层项自己的内容列变化再叠加）。按行去重后排序，生成
一个 `ChangeSet`。

## 4. 后代行的平移规则

对范围内每个非空白行，平移量 = 受影响项内容列的变化量（正数插空格、负数删空格）：

- **插入位置**：受影响项 marker 行若带引用前缀（`markerTextAt(...).quote`，如 `"> "`），
  且后代行以同一前缀开头，则在前缀之后插入——引用内的列表需要在引用**内容**里增加缩进，
  在 `>` 之前加空格不会改变引用内容列。无引用前缀（或行不以该前缀开头）时在行首插入。
- **删除**：在同一插入点之后删最多 `-delta` 个空格；遇到 tab 即停（不把 tab 改写成空格，
  也不为凑列宽引入第二套 tab 展开规则）。变窄时即便少删也只会保留额外缩进，不会破坏嵌套。
- **空白行**：跳过。给空行加空格会产生行尾空白，且空白行不参与嵌套判定。
- **代码块 / 引用 / 段落续行**：一律按同一平移量处理。代码围栏与其内容行同步平移，围栏
  相对缩进不变，渲染出的代码文本逐字不变；引用内同理（平移发生在引用前缀之后）。
  这比「只改子列表 marker 行」更保守：后者在 loose list 里会让子项段落掉出子项。

不写第二份缩进规则：marker / 内容列取 `markerTextAt`；需要引用前缀分段时也用它的
`quote` 字段。`src/list-indent.ts` 的既有内容列函数保持单一真源，本模块不复制其算法。

## 5. 边界与已知限制

- **新插入的 marker 行**：它不是「已有项的内容列变化」，没有旧内容列可比。`Enter` 在带子项
  的末项行尾插入新的空项时，原子项会挂到新空项下——这是上游既有行为，本 change 不处理。
- **数字位数 > 9**：CommonMark 的列表起始编号最多 9 位；`renumberList` 理论上可产生 10 位
  数字，使该行不再是合法 marker。此时 `markerTextAt` 不命中，按「无法识别」跳过，不猜。
- **tab 缩进的后代行**：正平移插入空格（列数正确）；负平移只删空格，遇到 tab 停止。这是
  知情边界：不引入 tab 展开 / 重写规则。
- **多光标**：上游命令按 range 生成 changes，本模块按最终 change 集统一处理；同一行被多个
  range 覆盖时按行聚合，不重复插入。
- **保存链路**：不参与。保存仍逐字节写出 `EditorState.doc`；本修复不会在打开 / 保存时扫描
  文档，也不会修改没有被 `Enter` 事务触及的行。

## 6. 判据

- 单测（`tests/unit/list-marker-width.test.ts`）：真 `EditorState` + 真 markdown parser，
  驱动生产 `enterWithAutoIndent`。矩阵覆盖 `9→10`、`99→100`、`999→1000`、多层后代、
  已有不同合法缩进、内容列未变的兄弟项、未受影响列表组、引用 / 围栏代码块后代、空白行、
  一次 undo 还原。断言解析树嵌套深度（按唯一文本 token 定位）与完整源文档字节，不只查
  显示编号。
- chromium（`tests/visual/scenes/list-enter-renumber.spec.ts`）：真键位链路 + 真 History
  扩展，判源码与一次 undo；像素层不改基线。
- 真机（`scripts/acceptance/scenarios/893-list-marker-renumber-indent.md`）：WKWebView 下
  按 Enter、⌘S 落盘，判源码缩进与子项缩进；无法执行时如实登记，不记 PASS。
- 反向必红：临时关闭后代同步（返回 null）跑同一批单测，确认矩阵判红；恢复后判绿。读数落
  `.local/probes/list-marker-width-dec02/`。
