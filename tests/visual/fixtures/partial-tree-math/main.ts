// Chromium 部分语法树回归的 fixture（change fix-block-math-partial-tree-dec05）。
//
// 用真实生产的 createEditor / livePreview / markdown parser；只在测试页面暴露只读快照与两个
// 受控动作（open / advance）。`advance` 走 forceParsing + 空事务，不改文档、不改选区，只让
// Language.state 的快照树跟进——这正是验收合同要求的「树推进时重算」。
import { EditorView } from "@codemirror/view";
import { forceParsing, syntaxTree } from "@codemirror/language";
import { createEditor } from "../../../../src/editor";
import { mathLexAnalysisCount, resetMathLexAnalysisCount } from "../../../../src/preview/math-lex-cache";
import {
  buildPartialTreeMathDoc,
  PARTIAL_TREE_TARGETS,
} from "../../../../scripts/acceptance/lib/generated-fixtures.mjs";

const editor = createEditor(document.querySelector("#editor")!, "md");
const view = editor.view;
let docText = "";
let targetInfo = null;
let maxTarget = 0;

const TEXT = {
  shallow: "PT-SHALLOW-BLOCK",
  shallowOutside: "PT-SHALLOW-OUT",
  fence: "PT-BLOCK",
  indent: "PT-INDENT-BLOCK",
  html: "PT-HTML-BLOCK",
  outside: "PT-OUTSIDE",
};

const hashDoc = (text) => {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const decoAt = (state, pos) => {
  for (const value of state.facet(EditorView.decorations)) {
    let set = null;
    try {
      set = typeof value === "function" ? value(state) : value;
    } catch {
      continue;
    }
    if (!set || typeof set.between !== "function") continue;
    let hit = false;
    set.between(pos, pos, (_from, _to, deco) => {
      if (deco?.spec?.block && deco?.widget?.constructor?.name === "BlockMathWidget") hit = true;
    });
    if (hit) return "block";
  }
  return null;
};

const domHit = (selector, marker) =>
  [...document.querySelectorAll(selector)].some((el) => (el.textContent ?? "").includes(marker));

const snapshot = () => {
  const state = view.state;
  const tree = syntaxTree(state);
  const out = {
    treeLen: tree.length,
    docLen: state.doc.length,
    snapshotPartial: tree.length < maxTarget,
    docHash: hashDoc(docText),
    selectionHead: state.selection.main.head,
    targets: {},
    dom: {
      shallowBlock: domHit(".cm-lp-math-block", TEXT.shallow),
      shallowInline: domHit(".cm-lp-math-inline", "PT-SHALLOW-INLINE"),
      shallowWiki: domHit(".cm-lp-wikilink", "PT-SHALLOW-WIKI"),
      fenceInline: domHit(".cm-lp-math-inline", "PT-INLINE-CODE"),
      fenceWiki: domHit(".cm-lp-wikilink", "PT-WIKI-CODE"),
      indentBlock: domHit(".cm-lp-math-block", TEXT.indent),
      htmlBlock: domHit(".cm-lp-math-block", TEXT.html),
    },
  };
  for (const [name, info] of Object.entries(targetInfo ?? {})) {
    const covered = state.doc.length === tree.length ? info.pos <= tree.length : info.pos < tree.length;
    out.targets[name] = {
      pos: info.pos,
      line: info.line,
      sourceInFence: info.sourceInFence,
      sourceInCode: info.sourceInCode,
      covered,
      deco: decoAt(state, info.pos),
    };
  }
  return out;
};

const open = ({ fillerLines = 24000 } = {}) => {
  const { content, meta } = buildPartialTreeMathDoc({ fillerLines });
  docText = content;
  targetInfo = {};
  for (const [name, info] of Object.entries(meta.targets)) {
    const spec = PARTIAL_TREE_TARGETS[name];
    targetInfo[name] = { ...info, pos: info.openFrom, sourceInCode: spec.kind === "code", sourceInFence: spec.fence };
  }
  maxTarget = Math.max(...Object.values(targetInfo).map((t) => t.pos));
  editor.reloadSession(editor.activeSession(), content, "partial-tree.md");
  return snapshot();
};

const openText = (text: string) => {
  docText = text;
  targetInfo = {};
  maxTarget = 0;
  editor.reloadSession(editor.activeSession(), text, "partial-tree-raw.md");
  return snapshot();
};

const decoAtPos = (pos: number) => decoAt(view.state, pos);
const insertAtEnd = (text: string) => {
  view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
  return snapshot();
};
const removeRange = (from: number, to: number) => {
  view.dispatch({ changes: { from, to } });
  return snapshot();
};
const select = (pos: number) => {
  view.dispatch({ selection: { anchor: pos } });
  return snapshot();
};
const edit = () => {
  view.dispatch({ changes: { from: 0, insert: "x" } });
  return snapshot();
};
const advanceTo = (upto: number) => {
  const ok = forceParsing(view, upto, 5000);
  view.dispatch({});
  return { ok, snapshot: snapshot() };
};

const advance = () => {
  const beforeDoc = view.state.doc;
  const beforeSelection = view.state.selection;
  const ok = forceParsing(view, view.state.doc.length, 5000);
  view.dispatch({});
  return {
    ok,
    docSame: view.state.doc.eq(beforeDoc),
    selectionSame: view.state.selection.eq(beforeSelection),
    snapshot: snapshot(),
  };
};

const scrollTo = async (name) => {
  const info = targetInfo?.[name];
  if (!info) throw new Error(`unknown target ${name}`);
  view.dispatch({ effects: EditorView.scrollIntoView(info.pos, { y: "start" }) });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return snapshot();
};

const destroy = () => view.destroy();

Object.assign(window, {
  partialTree: {
    open,
    openText,
    advance,
    advanceTo,
    snapshot,
    scrollTo,
    decoAtPos,
    insertAtEnd,
    removeRange,
    select,
    edit,
    lexCount: mathLexAnalysisCount,
    resetLexCount: resetMathLexAnalysisCount,
    destroy,
  },
});
