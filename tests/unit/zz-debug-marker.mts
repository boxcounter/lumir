
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { history, historyField, isolateHistory, undoDepth } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { completeTree } from "./syntax-tree.ts";
import {
  collapsePlanForState, imeCollapseFilter, imeCollapseHistoryExtender, imeCollapseSession,
  imeCollapseSessionField, imeSessionMarker, imeSessionMarkerExtender, imeSessionMarkerInvertedEffects,
  sessionJoinToEvent, settleImeCollapse, setImeCollapseDiagnostic,
} from "../../src/ime-collapse-session.ts";
setImeCollapseDiagnostic((m) => console.log("[diag]", m));
const ext = [
  markdown({ base: markdownLanguage, extensions: [GFM] }),
  history({ joinToEvent: sessionJoinToEvent }),
  imeCollapseSessionField,
  EditorState.transactionExtender.of(imeCollapseHistoryExtender),
  EditorState.transactionExtender.of(imeSessionMarkerExtender),
  imeSessionMarkerInvertedEffects,
  imeCollapseFilter(),
];
const HEAD = "# probe\n\n| a | b | c |\n| --- | --- | --- |\n";
const D = HEAD + "| cx | d | 甲 |\n";
function mk() { return completeTree(EditorState.create({ doc: D, extensions: ext, selection: EditorSelection.single(45, 50) })); }
function fakeView(state) { const v = { state, dispatch(spec) { const tr = spec instanceof Transaction ? spec : v.state.update(spec); v.state = tr.state; } }; return v; }
function dumpHist(st, label) {
  const hist = st.field(historyField, false);
  const done = hist.done;
  console.log(label, "done.len=", done.length, "undoDepth=", undoDepth(st));
  for (let i = 0; i < done.length; i++) {
    const ev = done[i];
    const eff = ev.effects ? ev.effects.map((e) => (e.is ? (e.is(imeSessionMarker) ? "MARK" : "other") : "?")) : [];
    console.log("  ev[" + i + "]", "changes=", ev.changes ? "yes" : "no", "effects=", JSON.stringify(eff));
  }
}
const v = fakeView(mk());
const plan = collapsePlanForState(v.state);
v.dispatch({ changes: plan.changes, selection: plan.selection, effects: [plan.open, imeSessionMarker.of(true)], annotations: [isolateHistory.of("before")], userEvent: "input.type.compose.start" });
dumpHist(v.state, "after collapse:");
v.dispatch({ selection: { anchor: 45 }, userEvent: "select" });
dumpHist(v.state, "after select:");
v.dispatch({ changes: { from: 45, insert: "shi" }, selection: { anchor: 48 }, userEvent: "input.type", annotations: [Transaction.time.of(Date.now() + 1000)] });
dumpHist(v.state, "after shi:");
v.dispatch({ changes: { from: 45, to: 48, insert: "是" }, selection: { anchor: 46 }, userEvent: "input.type", annotations: [Transaction.time.of(Date.now() + 2000)] });
dumpHist(v.state, "after 是:");
console.log("session active:", imeCollapseSession(v.state) !== null);
const result = settleImeCollapse(v);
console.log("settle result:", result);
dumpHist(v.state, "after settle:");
console.log("final line:", v.state.doc.toString().split("\n")[4]);
