// `Enter` 换行的自动缩进与裸 marker 行 Backspace——**内核键位命令体及其出厂默认**
//（change enter-auto-indent，M272；裸行 Backspace 见 change fix-bare-list-marker-backspace-oct28）。
//
// 为什么单独一个模块（不是 `src/editor.ts` 里的内联闭包）：判定要能在 `tests/unit` 层被直接
// 跑到，而 **`src/editor.ts` 在本仓的 Node 类型剥离口径下不可 import**——它的模块图里有若干
// TypeScript 参数属性（`src/preview/livePreview.ts` / `math.ts` / `mermaid.ts` 的 widget 类），
// `node --experimental-strip-types` 对参数属性直接报 `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`
//（不支持会生成代码的语法）。本模块只依赖 CM 的 state / view / commands 与 markdown 语言包，
// 没有 DOM 依赖、没有参数属性，因此单测跑的是**生产那份判定本身**，不是复刻一份
//（REVIEW.md 「同一语义两处真源」条：同语义不许两处真源）。
//
// 装配：`src/editor.ts` 的 `modeExtensions` 把 Enter 与裸行 Backspace 装成 `Prec.highest`
// keymap，只在编辑器内核里生效。**MUST NOT 进统一键位表**（`src/keys.ts` 的 KEY_BINDINGS）：
// 表内绑定表达不了「光标在围栏代码块内」这个语法上下文判据，且表内「命中即消费、MUST NOT
// 放回原生路径」的纪律会与「在列表 / 引用里让位给上游续行」直接冲突（裁决 D1a）。
//
// 口径（spec「Enter 换行与自动缩进」）：
// **md grid 表格分支**（change fix-grid-table-cell-enter-dec05）：矩形且未降级的 grid 表块内
// Enter / Shift-Enter 不写裸换行；折叠 caret 在 cell 内容区时移到下一数据行同列 cell 内容
// 起点（表头 → 第一数据行），末行 / 分隔行 / 管道空隙 / 块内其他位置原位；非空选区与 grid
// 相交时只消费、文档与选区不变。判定在 src/cell-geometry.ts 的 gridEnterTarget /
// gridTableIntersectsRange；本模块只做命令层分派（见 enterGridTableCell）。
// 0. md 裸 marker 行（M461，`para\n1. ` 等语法树不接管形态，判定在 src/preview/lists.ts
//    的 bareListMarkerLine）：Enter 两态分派——空项退出（删标记留空行）、有内容续行
//    （下一序号 / 同标记），先于下条的树驱动续行检查；详细口径见文件尾部的
//    enterBareMarkerLine 一节；
// 1. md 列表项 / 引用内：**委派上游** `insertNewlineContinueMarkupCommand`（编辑器内核自带的
//    markdown 语言包以 `Prec.high` 装了同一命令的默认配置版键位），续写标记、保持层级——既有行为，
//    MUST NOT 改变。**唯一例外（M399，Alex 裁决的主流模式）**：空列表项（marker 后只有空白）上的
//    `Enter` 恒走「删一级标记」——去掉行首列表符号、该行保留为普通空行、光标留在该行行首、
//    MUST NOT 额外新增行；嵌套空项则凸一级（Obsidian 式逐层退出）。上游默认配置对「tight 两
//    item 列表的空第二项」走的是「插空行把列表变松、marker 保留」分支（`- a\n- ` → `- a\n\n- `），
//    与裁决冲突，故这里用上游导出的工厂函数以 `{ nonTightLists: false }` 关掉该分支——其余路径
//    （续写、有序重排、引用）与默认配置逐字节一致，仍是同一份上游实现，不是抄来的副本
//   （REVIEW.md 「同一语义两处真源」条）。该委派在 `autoIndent` 检查**之前**：空项退出是列表语义的一部分，
//    与缩进开关无关（D5a 的不对称照旧：关掉自动缩进不影响列表 / 引用续行）；
// 2. md 的换行回落按**行**的上下文分派（每个 range 各判，见 enterMarkdownNewline）：
//    - 围栏 / 缩进代码块内：沿用当前行行首空白（代码语义）；
//    - 其外（上游续行命令不接管的散文与列表续行，如 `alpha\n  + `、`alpha\n  - `、`  prose`）：
//      裸换行。md 没有缩进规则，`insertNewlineAndIndent` 在这种情况下会照抄当前行行首空白——
//      那对散文与「段首 marker 的下一行」都是无意义缩进（`alpha\n  + ` + Enter 曾留下两个空格
//      的空行），MUST NOT 再复制。
//    两条都保留上游的**行首空白归一化**：空光标在行首 / 行首空白内时换行落到整段空白之前，
//    空白原样留在下一行行首——MUST NOT 拆出 `" \n prose"` 或只含空白的行；
// 3. 其余上下文（非 md）：`insertNewlineAndIndent` 自动缩进——有缩进规则的语言取语法缩进
//    （`getIndentation`），取不到时它自己回落到「光标所在行的行首空白」（toml / yaml / shell
//    一类无规则的语言走这条）。md 代码块整场交给同一命令（见 enterMarkdownNewline）。本模块
//    **不自己写缩进表**；
// 4. `auto_indent = false`：code 模式与 md 代码块内的自动缩进不接管（返回 false），按键落回
//    浏览器默认 = 本 change 之前的行为。md 的列表 / 引用续行与裸行两态在开关检查之前执行，
//    不受本标志影响——这是 D5a 的显式不对称，不是漏实现。

import type { EditorView } from "@codemirror/view";
import { ChangeSet, EditorSelection, Transaction } from "@codemirror/state";
import type { EditorState, Text } from "@codemirror/state";
import { countColumn } from "@codemirror/state";
import { insertNewlineAndIndent } from "@codemirror/commands";
import { insertNewlineContinueMarkupCommand } from "@codemirror/lang-markdown";
import { IndentContext, getIndentation, indentString, syntaxTree } from "@codemirror/language";
import { bareListMarkerLine } from "./preview/lists";
import { gridEnterTarget, gridTableIntersectsRange } from "./cell-geometry";
import { markerWidthReindentChanges } from "./list-marker-reindent";
import type { EditorMode } from "./bindings/EditorMode";

/**
 * 上游续行命令的本仓配置版（M399）：`nonTightLists: false` 关掉「空第二项把 tight 列表变松」
 * 分支，空列表项上的 Enter 恒为「删一级标记」（裁决行为）。工厂与默认导出
 * `insertNewlineContinueMarkup` 是上游同一份实现，仅这一项配置不同。
 */
const continueMarkupExitEmptyItem = insertNewlineContinueMarkupCommand({ nonTightLists: false });

type Node = ReturnType<typeof syntaxTree>["topNode"];

/** 从 `pos` 向上找最近的列表项；先命中代码块 / 表格等非列表上下文时返回 null。 */
function listItemAt(tree: ReturnType<typeof syntaxTree>, pos: number): Node | null {
  let node: Node | null = tree.resolveInner(pos, 1);
  while (node && node.name !== "Document") {
    if (node.name === "ListItem") return node;
    if (node.name === "FencedCode" || node.name === "CodeBlock" || node.name === "Table" || node.name === "HTMLBlock") {
      return null;
    }
    node = node.parent;
  }
  return null;
}

/** 节点是否有 Blockquote 祖先（必要空行的容器感知规则按它选前缀）。 */
function hasBlockquoteAncestor(node: Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name === "Blockquote") return true;
    if (parent.name === "Document") break;
  }
  return false;
}

/** 列表节点前一个「真实内容」兄弟（引用列表的兄弟序列里夹着 QuoteMark，跳过它们）。 */
function previousContentSibling(node: Node): Node | null {
  let prev = node.prevSibling;
  while (prev && prev.name === "QuoteMark") prev = prev.prevSibling;
  return prev;
}

/**
 * 上游拆分事务的上下文（纯判定）。`splitContext` 只回答「本次 Enter 是否在某已有
 * OrderedList 项的首个非空 Paragraph 内容起点，上游是否在此拆出了新 item」，以及新 item
 * 的上游行前缀 / 上游 marker 文本。两层修复共用这一份判定，不各自复写 marker/前缀规则。
 */
interface SplitContext {
  readonly doc: Text;
  readonly item: Node;
  readonly list: Node;
  readonly mark: Node;
  readonly paragraph: Node;
  readonly markerText: string;
  /** 原项 marker 后的分隔空白（`[ \t]+`），用于补回旧空项与新 item 的 marker/正文边界。 */
  readonly separator: string;
  /** 原项 line.from → mark.from 的完整结构前缀（外层列表缩进 + 引用前缀）。 */
  readonly expectedPrefix: string;
  /** 上游插入的拆分 change：新 item 行起点 = fromB + 1；upstreamPrefix / newMarker 来自插入文本。 */
  readonly split: {
    readonly fromB: number;
    /** 新 item 行在插入文本内的起点（保留其前的 loose 空行 / 引用空行）。 */
    readonly lineOffset: number;
    readonly upstreamPrefix: string;
    readonly newMarker: string;
  };
}

/** 识别「单空光标、已有 OrderedList 项首个非空 Paragraph 内容起点、上游拆出新 item」。
 *
 *  不要求首项：文档首部、空行后、非首项、引用 / 嵌套 / 引用 × 外层列表等路径都必须得到
 *  同一份上下文；新 item 的编号取上游插入文本里的原文，不在这里算编号。 */
function splitContext(base: Transaction): SplitContext | null {
  const state = base.startState;
  const doc = state.doc;
  const selection = state.selection;
  if (selection.ranges.length !== 1 || !selection.main.empty) return null;
  const tree = syntaxTree(state);
  const item = listItemAt(tree, selection.main.head);
  if (!item) return null;
  const list = item.parent;
  if (!list || list.name !== "OrderedList") return null;
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const markerText = doc.sliceString(mark.from, mark.to);
  if (!/^\d{1,9}[.)]$/.test(markerText)) return null;
  const paragraph = item.getChild("Paragraph");
  if (!paragraph) return null;
  // marker 是项的第一个子节点、其后紧跟首个段落——用位置比较，不依赖节点身份。
  const firstChild = item.firstChild;
  if (!firstChild || firstChild.name !== "ListMark" || firstChild.from !== mark.from || firstChild.to !== mark.to) return null;
  const secondChild = firstChild.nextSibling;
  if (!secondChild || secondChild.name !== "Paragraph" || secondChild.from !== paragraph.from || secondChild.to !== paragraph.to) return null;
  if (paragraph.from !== selection.main.head || paragraph.to <= paragraph.from) return null;
  if (doc.lineAt(paragraph.from).number !== doc.lineAt(mark.from).number) return null;
  const separator = doc.sliceString(mark.to, paragraph.from);
  if (!/^[ \t]+$/.test(separator)) return null;

  // 上游在内容起点把 marker 后的分隔空白替换成「换行 + 新 item 行前缀 + 新 marker
  // [+ 分隔空白]」。新 marker 的编号/分隔符直接取插入文本；这里只做位置与形状提取，
  // 不另写编号规则。前缀可能是引用 / 外层缩进，也可能是上游写错的顶层前缀（B 反例）。
  const splits: Array<{ fromB: number; text: string }> = [];
  base.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
    if (fromA === mark.to && toA === paragraph.from) splits.push({ fromB, text: inserted.toString() });
  });
  if (splits.length !== 1 || !splits[0].text.startsWith("\n")) return null;
  const split = splits[0];
  const delimiter = markerText.slice(-1);
  const delimIndex = split.text.indexOf(delimiter);
  if (delimIndex < 1) return null;
  let digitStart = delimIndex;
  while (digitStart > 0 && /[0-9]/.test(split.text[digitStart - 1])) digitStart -= 1;
  if (digitStart === delimIndex) return null;
  const newMarker = split.text.slice(digitStart, delimIndex + 1);
  if (newMarker.slice(-1) !== delimiter) return null;
  // 只取**实际新 item 行**的前缀：loose list 的上游插入文本是 `\n\n3. `（引用
  // loose 是 `\n>\n> 3. `、嵌套 loose 带缩进空行）；把最后一个换行之前的内容计入
  // upstreamPrefix 会在前缀替换时删掉 loose 分隔行。lineOffset 指向最后一行行首。
  const lineOffset = split.text.lastIndexOf("\n", digitStart - 1) + 1;
  const upstreamPrefix = split.text.slice(lineOffset, digitStart);
  return {
    doc,
    item,
    list,
    mark,
    paragraph,
    markerText,
    separator,
    expectedPrefix: doc.sliceString(doc.lineAt(mark.from).from, mark.from),
    split: { fromB: split.fromB, lineOffset, upstreamPrefix, newMarker },
  };
}

/**
 * 通用层：**所有**单空光标、已有 OrderedList 项首个非空 Paragraph 内容起点的上游拆分，
 * 都校正旧空项与新 item 行：
 *
 *  1. 旧项因正文全部移到新 item 而变空时，补回拆分前的分隔空白（`1. ` 而不是 `1.`）：
 *     上游把 marker 后的空白一并换走；保留它使旧空项不命中「活动无空格真空项」的原文
 *     例外，caret 进入时继续显示既有 marker 与悬挂缩进。
 *  2. 新行前缀 MUST 是原项 line.from → mark.from 的完整结构前缀（外层列表缩进 + 引用
 *     前缀），MUST NOT 沿用上游在嵌套 / 引用组合里可能写出的顶层前缀；编号沿用上游。
 *  3. 新 marker 后缺 space/tab 时补回原项的分隔风格（tab / 四空格 / 普通空格），保证
 *     移动正文仍是该项的合法列表项。
 *
 * 旧空项与新 item 的分隔空白都只在本层补一次；合法化层（`listSplitContinuityChanges`）
 * 不再重复插入。本层不插空行。
 */
export function splitNewItemChanges(base: Transaction): ChangeSet | null {
  const context = splitContext(base);
  if (context === null) return null;
  const newLineStart = context.split.fromB + context.split.lineOffset;
  const upstreamPrefixLength = context.split.upstreamPrefix.length;
  const newMarkerEnd = newLineStart + upstreamPrefixLength + context.split.newMarker.length;
  const edits: Array<{ from: number; to: number; insert: string }> = [];
  // 旧项变空：上游把 `[mark.to, paragraph.from)` 整段换成了拆分行。新文档坐标里
  // assoc=-1 落在旧 marker 之后、拆分行之前；只有紧随换行（上游没有保留空白）时才补，
  // 避免与上游输出重复。
  const oldMarkerEnd = base.changes.mapPos(context.mark.to, -1);
  if (base.newDoc.sliceString(oldMarkerEnd, oldMarkerEnd + 1) === "\n") {
    edits.push({ from: oldMarkerEnd, to: oldMarkerEnd, insert: context.separator });
  }
  if (context.split.upstreamPrefix !== context.expectedPrefix) {
    edits.push({
      from: newLineStart,
      to: newLineStart + upstreamPrefixLength,
      insert: context.expectedPrefix,
    });
  }
  if (!/^[ \t]$/.test(base.newDoc.sliceString(newMarkerEnd, newMarkerEnd + 1))) {
    edits.push({ from: newMarkerEnd, to: newMarkerEnd, insert: context.separator });
  }
  return edits.length === 0 ? null : ChangeSet.of(edits, base.newDoc.length);
}

/**
 * 合法化层：仅「首项 + 紧邻前导段落 + 起始 1」额外补最短必要空行
 * （change stabilize-list-editing-semantics-dec05，spec「有序列表 Enter 的结构连续性与
 * 稳定终态」）。旧空项与新 item 的分隔空白统一由 `splitNewItemChanges` 的通用层补一次，
 * 本层 MUST NOT 重复插入。
 *
 * 返回 null = 不满足合法化条件；调用方原样 dispatch 上游事务。返回的 ChangeSet 以
 * **上游事务后的新文档**为坐标。
 */
export function listSplitContinuityChanges(base: Transaction): ChangeSet | null {
  const context = splitContext(base);
  if (context === null) return null;
  const { doc, item, list, mark, markerText } = context;
  if (!/^1[.)]$/.test(markerText)) return null;

  // 首项：列表子序列里的第一个非 QuoteMark 节点（引用列表在项之间夹 QuoteMark）。
  // lezer 的 Tree 节点按需物化，跨调用不能依赖对象身份——一律按 name + 区间比较。
  let firstItem: Node | null = list.firstChild;
  while (firstItem && firstItem.name === "QuoteMark") firstItem = firstItem.nextSibling;
  if (!firstItem || firstItem.name !== "ListItem") return null;
  if (firstItem.from !== item.from || firstItem.to !== item.to) return null;

  // 紧邻的前导段落：空行之后的列表不需要合法化空行；只认同容器内的 Paragraph。
  const previous = previousContentSibling(list);
  if (!previous || previous.name !== "Paragraph" || previous.to <= previous.from) return null;
  if (doc.lineAt(list.from).number !== doc.lineAt(previous.to).number + 1) return null;

  const line = doc.lineAt(mark.from);
  const prefix = doc.sliceString(line.from, mark.from);
  const quoted = hasBlockquoteAncestor(list);
  // 顶层 / 嵌套：不含任何空白字符的物理空行；有引用祖先：保留外层缩进与完整引用前缀，
  // 剥掉行尾空白（空白空行违反合同，且 `>` 后不需要尾随空格）。
  const blankPrefix = quoted ? prefix.replace(/[ \t]+$/, "") : "";

  const lineStart = base.changes.mapPos(line.from, -1);
  const edits: { from: number; to: number; insert: string }[] = [
    { from: lineStart, to: lineStart, insert: `${blankPrefix}\n` },
  ];
  return ChangeSet.of(edits, base.newDoc.length);
}

/** 都以同一新文档为坐标的多个 ChangeSet 合并成一个（各编辑互不重叠：旧空项分隔 /
 *  新 item 前缀与分隔在光标附近，合法化空行在列表首行之前，后代缩进补丁在光标之后）。 */
function mergeNewDocChanges(length: number, ...sets: Array<ChangeSet | null>): ChangeSet | null {
  const edits: { from: number; to: number; insert: string }[] = [];
  let any = false;
  for (const set of sets) {
    if (set === null) continue;
    any = true;
    set.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      edits.push({ from: fromA, to: toA, insert: inserted.toString() });
    });
  }
  if (!any) return null;
  edits.sort((left, right) => left.from - right.from || left.to - right.to);
  return ChangeSet.of(edits, length);
}

/**
 * 委派上游列表续行，并在**同一事务**里补上「自动编号重排使 ordered marker 内容列变化」
 * 时受影响项的后代缩进（change fix-ordered-list-marker-width-dec02，合同 docs/specs/lists.md
 * L9；判定与 changes 见 `src/list-marker-reindent.ts`），以及「首项正文起点拆分需要
 * 容器感知必要空行」的结构连续修复（change stabilize-list-editing-semantics-dec05）。
 *
 * 上游命令只接受 `{state, dispatch}`，且自己构造并 dispatch 事务；这里用一个只捕获、不落地
 * 的 dispatch 拿到它的 Transaction，再把补丁 `compose` 进同一个 ChangeSet，从原
 * state 重建成**一个**事务 dispatch。一次 Enter 仍是一次撤销步，不依赖 history 的时间窗分组；
 * 没有补丁时原样 dispatch 上游事务，既有行为逐字节不变。
 */
function continueMarkupWithReindent(view: EditorView): boolean {
  const state = view.state;
  const captured: { tr: Transaction | null } = { tr: null };
  const handled = continueMarkupExitEmptyItem({
    state,
    dispatch: (tr) => {
      captured.tr = tr;
    },
  });
  if (!handled || captured.tr === null) return handled;
  const base = captured.tr;
  const extra = mergeNewDocChanges(
    base.newDoc.length,
    markerWidthReindentChanges(base),
    splitNewItemChanges(base),
    listSplitContinuityChanges(base),
  );
  if (extra === null) {
    view.dispatch(base);
    return true;
  }
  view.dispatch(
    state.update({
      changes: base.changes.compose(extra),
      // 选区用补丁平移：上游把光标放在新 marker 之后；assoc=1 让恰好落在新 item
      // marker/正文边界插入点上的光标走到补回的分隔空白之后（正文起点）。
      selection: base.newSelection.map(extra, 1),
      scrollIntoView: base.scrollIntoView,
      userEvent: base.annotation(Transaction.userEvent) ?? "input",
    }),
  );
  return true;
}

/**
 * `editor.auto_indent` 的 TypeScript 侧出厂默认：键缺席 = 出厂 `true`。与
 * `src-tauri/src/config.rs` 的 `impl Default for EditorConfig` 同值，**两处写值各有单测
 * 钉住**（与 `src/preview/theme.ts` 的三个折行常量同一口径：配置真源在 Rust，TS 侧这一份是
 * 「未接到配置时编辑器自己怎么起步」的兜底）。
 */
export const DEFAULT_AUTO_INDENT = true;

/**
 * md grid 表格内的 Enter / Shift-Enter 命令体（change fix-grid-table-cell-enter-dec05）。
 *
 * 返回 true = 已消费（不写裸换行、不把按键放回原生路径）；false = 不在矩形 grid 块内，
 * 调用方维持既有行为（Enter 继续走裸 marker / 列表 / 自动缩进 / 回落；Shift-Enter 维持
 * 原生裸换行）。
 *
 * 非空选区与 grid 相交时**只消费不 dispatch**：文档与选区逐字节不变，也不产生撤销步。
 * 折叠 caret 的移动是纯选区事务（selection-only update，无 changes、无 userEvent），
 * 因此同样不进撤销栈。只读会话返回 false、不产生任何文档变更（Enter 的调用方在入口已有
 * 统一守卫；Shift-Enter 直接调本函数，故这里再守一次）。
 */
export function enterGridTableCell(view: EditorView): boolean {
  const state = view.state;
  if (state.readOnly) return false;
  const selection = state.selection;
  if (selection.ranges.length !== 1) {
    return selection.ranges.some(
      (range) => !range.empty && gridTableIntersectsRange(state, range.from, range.to),
    );
  }
  const main = selection.main;
  if (!main.empty) return gridTableIntersectsRange(state, main.from, main.to);
  const navigation = gridEnterTarget(state, main.head);
  if (navigation === null) return false;
  if (navigation.target !== null && navigation.target !== main.head) {
    view.dispatch(
      state.update({
        selection: EditorSelection.cursor(navigation.target),
        scrollIntoView: true,
      }),
    );
  }
  return true;
}

/**
 * `Enter` 键位的命令体。返回 true = 已消费（CM 的 keymap 据此不再往下问别的处理器）；
 * 返回 false = 不接管，按键继续走（上游 `markdownKeymap` 或浏览器默认）。
 *
 * 只读会话里本命令返回 false、不产生任何文档变更。守卫在入口**统一**做（早于裸行分派与
 * 上游列表 / 引用委派）：上游 `insertNewlineContinueMarkupCommand` 自己不查 `readOnly`，
 * 只靠各分支自守会让真实列表 / 引用在只读会话里照旧改文档。
 *
 * `Shift-Enter` 收不到本命令：CM 的键位查表在按住 Shift 时只查 `Shift-Enter`
 *（`runHandlers` 的 `modifiers(name, event, !isChar)`，Enter 不是单字符键）。`editor.ts`
 * 的 markupKeymap 另绑了 `Shift-Enter`：只在 md 且 `enterGridTableCell` 命中时委托同一处理，
 * 其余返回 false 维持既有裸换行——两键在 grid 外的不对称仍是机制性的，不是靠判据挡出来的。
 */
export function enterWithAutoIndent(
  view: EditorView,
  mode: EditorMode,
  autoIndent: boolean,
): boolean {
  const state = view.state;
  // 统一只读守卫：裸行分派、上游列表 / 引用委派、自动缩进都在此之后。上游续行命令自己不查
  // `readOnly`（M399 之前只靠键位层不投递，程序化调用会改文档），契约是「只读会话 MUST NOT
  // 产生任何文档变更」，故在这里挡一次、而不是各分支自守。
  if (state.readOnly) return false;
  // grid 表格分支：在 autoIndent 检查之前——表内导航与缩进开关无关；也不在列表 / 引用
  // 委派之后，表内任何位置都不允许落进上游续行或裸换行。
  if (mode === "md" && enterGridTableCell(view)) return true;
  if (mode === "md" && enterBareMarkerLine(view)) return true;
  if (mode === "md" && continueMarkupWithReindent(view)) return true;
  if (!autoIndent) return false;
  if (mode !== "md") return insertNewlineAndIndent(view);
  return enterMarkdownNewline(view);
}

/** md 的换行回落：按**每个 range** 的代码块上下文分派（主光标不能替整个选区选模式）。
 *
 *  - 光标在围栏 / 缩进代码块内：沿用当前行行首空白（代码语义）；
 *  - 其外：裸换行，MUST NOT 把行首空白复制给新行（散文里它不是结构）。
 *
 *  两条共用上游 `newlineAndIndent`（`insertNewlineAndIndent` 的实现）的既有处理：光标右侧的
 *  空白并入删除区间（`foo   |` + Enter → `foo\n`）；光标在行首 / 行首空白内时，换行归一到
 *  整段空白之前，被下移的内容行**逐字节保留自己的行首空白**（Tab 仍是 Tab，不做列宽换算）——
 *  不拆开空白、不产生只含空白的行。区别只在「新行是否带缩进」：散文为空串。
 *
 *  为什么整段在这里而不是调 `insertNewlineAndIndent`：上游命令本身逐 range 取缩进
 *  （`getIndentation`），但它只有「自动缩进」一种模式；这里要按 range 在「散文零缩进」与
 *  「代码块沿用行首空白」之间选模式（review r1 P2-3），所以由本函数统一走一次
 *  `state.changeByRange` 分派。缩进取值仍交给编辑器内核的缩进服务（`getIndentation`，取不到
 *  时按上游口径回落到行首空白），md 没有子语言，围栏内容取到的恒是行首空白。
 *
 *  与上游的两个已知差异，都是有意的：
 *  1. 上游的行首空白归一化用**绝对位**切 `line.text`（`line.text.slice(0, from)`），非首行
 *     永远切到整行、归一化失效，会拆出 `" \n prose"` 或只含空白的行；本实现按行相对位判定，
 *     各行的归一化行为一致。
 *  2. 上游在光标夹于 `{}` / `()` / `[]` 之间时展开括号（多插一个换行）；这里复刻它的字面
 *     括号对分支。树侧 `closedBy` 分支在 md 里不可达（markdown 不为任何节点声明 `closedBy`，
 *     围栏内容也没有子语言），故不复制。 */
function enterMarkdownNewline(view: EditorView): boolean {
  const state = view.state;
  const changes = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.from);
    const leading = /^[ \t]*/.exec(line.text)?.[0] ?? "";
    const explode =
      range.empty && range.from > 0 && /(\(\)|\[\]|\{\})/.test(state.sliceDoc(range.from - 1, range.from + 1));
    // 代码块新行的缩进：取编辑器内核的缩进服务，取不到时按上游口径回落到行首空白的列数。
    // 归一化分支**不用**这份结果——`indentString` 把列数按缩进单位还原成空格，会把被下移
    // 内容行的 `\t` 改写成等宽空格；该分支必须原样回填 `leading` 原文。
    const lineIndent = indentString(
      state,
      getIndentation(new IndentContext(state, { simulateBreak: range.from }), range.from) ??
        countColumn(leading, state.tabSize),
    );
    // 新行的缩进：代码块沿用行首空白，散文为 0。
    const indent = inCodeBlockAt(state, range.from) ? lineIndent : "";
    let from = range.from;
    let to = range.to;
    let normalized = false;
    if (!explode) {
      while (to < line.to && /\s/.test(line.text[to - line.from])) to++;
      // 行首空白归一化：空光标在行首 / 行首空白内时，换行落到整段空白之前——被下移的内容
      // 行带着自己的行首空白原文（`leading`，Tab 不换算成空格），新行（光标所在的第一行）
      // 为空。不拆开空白、不产生只含空白的行；散文里新行也不带缩进（`indent` 为空串）。
      if (range.empty && from <= line.from + leading.length) {
        from = line.from;
        normalized = true;
      }
    }
    // 括号展开 = 光标处插两个换行（上游 `newlineAndIndent` 的 explode 分支；md 的
    // `cx.lineIndent(line.from, -1)` 恒为 0，故第二段缩进为空）。
    const insert = normalized ? `\n${leading}` : explode ? `\n${indent}\n` : `\n${indent}`;
    return {
      changes: { from, to, insert },
      range: EditorSelection.cursor(from + 1 + (normalized ? leading.length : indent.length)),
    };
  });
  view.dispatch(state.update(changes, { scrollIntoView: true, userEvent: "input" }));
  return true;
}

/** 光标所在**行**是否在 md 的代码块（围栏 / 缩进）内。
 *
 *  不能只看 `head` 的左邻：缩进代码块的 `CodeBlock` 从首个非空白字符起算，行首、缩进内部与
 *  正文起点在 `resolveInner(head, -1)` 下只解析到 `Document`。这里按行取三个锚点——行首
 *  （右邻，避免把上一行的代码块算进来）、首个非空白字符、行尾（左邻，覆盖空行/围栏边界）——
 *  任一落在 `FencedCode` / `CodeBlock` 内即算代码块。 */
function inCodeBlockAt(state: EditorState, head: number): boolean {
  const line = state.doc.lineAt(head);
  const lead = line.text.search(/\S/);
  const probes: Array<[pos: number, side: -1 | 1]> = [
    [line.from, 1],
    [line.to, -1],
  ];
  if (lead >= 0) probes.push([line.from + lead, 1]);
  for (const [pos, side] of probes) {
    for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, side); node; node = node.parent) {
      if (node.name === "FencedCode" || node.name === "CodeBlock") return true;
      if (node.name === "Document") break;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// M461：裸 marker 行（`para\n1. ` 等语法树不接管形态）的 Enter 两态分派
// ---------------------------------------------------------------------------
//
// 背景（probe 证据见 test-results/m461-probe/readings.md）：空列表项按 CommonMark 不能
// 打断段落，`para\n1. ` 的行被解析为段落 lazy continuation——既有续行命令（树驱动）不认
// 它。Alex 2026-10-12 dogfood 裁决：输入「1. + 空格」即进入列表编辑（渲染判定在
// src/preview/lists.ts 的 bareListMarkerLine，与这里共用同一份纯判定）。
//
// 两态口径（tower 告 Alex 的 Obsidian 惯例）：
// - 空项（marker 后只有空白）Enter = 退出：删 marker 与其后空白，行保留为空行、光标
//   落在删后位置（合法 `>` 引用前缀保留，行首缩进随 marker 一起删——纯空白缩进不是结构）、
//   MUST NOT 新增行；
// - 有内容 Enter = 续行：插 `\n` + 行首前缀原文 + 下一 marker（有序 = 字面序号 +1、分隔符
//   沿用；无序 = 同标记），光标落在新 marker 之后。这条与 M461 之前逐字节一致——续行落在
//   同一结构里，前缀（引用 / 缩进）都有意义，不在本 change 的收窄面内。
// 两态都是**单次 dispatch**（一次 Enter = 一次撤销步）。光标在 marker 之前（行首结构
// 前缀内）时不接管——回到行首 Enter 的默认行为（该行之前插空行），与 M399 对真实列表
// 项的钉固同口径。判定与渲染层同源（REVIEW.md 「同一语义两处真源」条），MUST NOT 在此复写一份。

/** 光标所在行是裸 marker 行时的 Enter 分派；非裸行 / 只读 / 光标在 marker 前返回 false。 */
export function enterBareMarkerLine(view: EditorView): boolean {
  const state = view.state;
  if (state.readOnly) return false;
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const bare = bareListMarkerLine(syntaxTree(state), state.doc, line);
  if (bare === null || head < bare.markerFrom) return false;
  const empty = state.doc.sliceString(bare.contentFrom, line.to).trim() === "";
  if (empty) {
    // 删到行首缩进之后：引用前缀是行结构（删了会离开引用），缩进只是空白（留着就是
    // 一行纯空白，违反 src/list-indent.ts 的「纯空白行不写」）。光标落删后位置。
    const keep = line.from + bare.quote.length;
    view.dispatch(
      state.update({
        changes: { from: keep, to: line.to },
        selection: { anchor: keep },
      }),
    );
    return true;
  }
  const next = bare.ordered ? `${(bare.number ?? 0) + 1}${bare.delimiter} ` : `${bare.marker} `;
  const insert = `\n${bare.quote}${bare.indent}${next}`;
  view.dispatch(
    state.update({
      changes: { from: head, to: state.selection.main.to, insert },
      selection: { anchor: head + insert.length },
    }),
  );
  return true;
}

/** 裸 marker 行内容起点的 Backspace：单次删去 marker 与其后空白，保留结构前缀。
 *  真列表 / 非空选区 / 正文其他位置 / 只读会话返回 false，让回上游或原生删除。 */
export function backspaceBareMarkerLine(view: EditorView): boolean {
  const state = view.state;
  if (state.readOnly) return false;
  const main = state.selection.main;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const bare = bareListMarkerLine(syntaxTree(state), state.doc, line);
  if (bare === null || main.head !== bare.contentFrom) return false;
  view.dispatch(
    state.update({
      changes: { from: bare.markerFrom, to: bare.contentFrom },
      selection: { anchor: bare.markerFrom },
      userEvent: "delete",
    }),
  );
  return true;
}
