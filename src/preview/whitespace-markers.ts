import type { EditorState, Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";

// change blank-line-whitespace-markers-dec19：光标停在“非空、整行只含 U+0020 空格与 U+0009 Tab”
// 的源文档逻辑行上时，把每个源码空白画成淡色标记（空格 -> U+00B7，Tab -> U+2192）。
//
// 合同（openspec/changes/blank-line-whitespace-markers-dec19/specs/editor-live-preview/spec.md）：
//   · 判据只看 EditorState.selection 与光标行的 line.text（唯一一处 predicate = whitespaceMarkerLine）：
//     单个空光标、行非空且整行只含 [ \t]。非空选区、多选区、空行、含 U+3000 / NBSP / 任何其它字符
//     的行一律不显示；不读语法树，不读可编辑性 / 焦点。md 与 code 共用本扩展。
//   · 每个源码字符一个 Decoration.mark；不写 doc、不 dispatch、不读布局 / 不测量；
//     每次只取 doc.lineAt(head) 一行，不遍历全文档 / 视口。
//   · 组合进行中冻结装饰集合（只随 changes 映射），由真变假的那次 update 按当前选区与行文本重算：
//     不在 marked text 附近新建 / 删除 span。
//
// 相邻的相同 mark 会被 CodeMirror 合并（MarkDecoration.eq 比 attrs），所以每个标记额外带自己的
// data-ws-i —— 保证“一个源码字符 = 一个元素”（3 个连续空格 = 3 个标记），不是只给测试的钩子。
// 视觉口径见 design.md「视觉保真」：字形在 ::before 上绝对居中、不占宽，颜色只取 --text-3。

const WS_ONLY = /^[ \t]+$/;

export interface WhitespaceMarkerLine {
  from: number;
  text: string;
}

/** 判据唯一真源：返回光标所在的纯空白逻辑行，不满足返回 null。 */
export function whitespaceMarkerLine(state: EditorState): WhitespaceMarkerLine | null {
  const selection = state.selection;
  if (selection.ranges.length !== 1 || !selection.main.empty) return null;
  const line = state.doc.lineAt(selection.main.head);
  if (line.length === 0 || !WS_ONLY.test(line.text)) return null;
  return { from: line.from, text: line.text };
}

function buildDecorations(line: WhitespaceMarkerLine): DecorationSet {
  const marks = [];
  for (let i = 0; i < line.text.length; i++) {
    const ws = line.text.charCodeAt(i) === 32 ? "space" : "tab";
    marks.push(
      Decoration.mark({
        class: "cm-ws-mark",
        attributes: { "data-ws": ws, "data-ws-i": String(i) },
      }).range(line.from + i, line.from + i + 1),
    );
  }
  return Decoration.set(marks, true);
}

class WhitespaceMarkers {
  decorations: DecorationSet = Decoration.none;
  private line: WhitespaceMarkerLine | null = null;
  private composing: boolean;

  constructor(view: EditorView) {
    this.composing = view.compositionStarted;
    this.rebuild(view.state);
  }

  private rebuild(state: EditorState): void {
    const next = whitespaceMarkerLine(state);
    if (next === null) {
      this.line = null;
      if (this.decorations !== Decoration.none) this.decorations = Decoration.none;
      return;
    }
    // 同一光标行内左右移动（from / text 都没变）不重建装饰。
    if (this.line !== null && this.line.from === next.from && this.line.text === next.text) return;
    this.line = next;
    this.decorations = buildDecorations(next);
  }

  update(update: ViewUpdate): void {
    const composing = update.view.compositionStarted;
    if (composing) {
      // 组合期冻结：只随文档变更映射已有位置，不新建 / 不删除（不改 marked text 的 DOM 邻居）。
      if (update.docChanged) this.decorations = this.decorations.map(update.changes);
      this.line = null;
      this.composing = true;
      return;
    }
    if (this.composing) {
      // 组合由真变假：这次 update 按当前选区与行文本重算。
      this.composing = false;
      this.line = null;
      this.rebuild(update.state);
      return;
    }
    if (update.docChanged || update.selectionSet) this.rebuild(update.state);
  }
}

const whitespaceMarkerView = ViewPlugin.fromClass(WhitespaceMarkers, {
  decorations: (plugin) => plugin.decorations,
});

const whitespaceMarkerTheme = EditorView.theme({
  ".cm-ws-mark": {
    position: "relative",
    color: "var(--text-3)",
    pointerEvents: "none",
  },
  ".cm-ws-mark::before": {
    position: "absolute",
    inset: "0",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    lineHeight: "1",
    whiteSpace: "pre",
    pointerEvents: "none",
  },
  '.cm-ws-mark[data-ws="space"]::before': { content: '"·"' },
  '.cm-ws-mark[data-ws="tab"]::before': { content: '"→"' },
});

/** 两模式共用的纯呈现装饰（md / code 的 modeExtensions 各挂同一份）。 */
export function whitespaceMarkers(): Extension {
  return [whitespaceMarkerView, whitespaceMarkerTheme];
}
