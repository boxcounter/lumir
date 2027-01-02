// 部分语法树 / 块公式的永久真机探针（change fix-block-math-partial-tree-dec05）。
//
// 只在验收实例且场景声明 `probe: partial-tree` 时由 Vite 插件注入（见 vite.config.ts 的
// acceptancePartialTree 门与 run.mjs 的 env 设置）。只读 EditorState / EditorView / 装饰 facet /
// DOM；不 dispatch、不改选区、不改文档。报告由插件追加到
// `<XDG_CONFIG_HOME>/lumir/acceptance/partial-tree/partial-tree.jsonl`。
//
// 关键判据（不是 DOM 猜测）：
//   - `snapshot_partial`：state 快照树长度 < 最深目标位置（不是 syntaxTreeAvailable 的 live 值）；
//   - `deco_*`：EditorView.decorations facet 里该位置的块级 BlockMathWidget（实际装饰集合）；
//   - `covered`：解析推进事务后的同一读数；合法围栏外公式应有的 deco 在场，代码块内不应有；
//   - `doc_same` / `selection_same`：覆盖重算没有依赖 doc / selection 变化。
//
// 围栏内 `$$` 是排除性对照（findMathSpans 的词法跳过，本 change 不修）；缩进代码块 / HTML 块
// 才是 fail-open 的可达形态。
import { syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { PARTIAL_TREE_TARGETS } from "../lib/generated-fixtures.mjs";

const ENDPOINT = "/__lumir-acceptance-partial-tree";
const MARKER = "PT-DEEP-TARGET";

if (!globalThis.__lumirPartialTreeProbe) {
  globalThis.__lumirPartialTreeProbe = true;

  let docRef = null;
  let docText = "";
  let targetInfo = null;
  let maxTarget = 0;
  let firstHash = null;
  let firstSelection = null;
  let posted = { first: false, covered: false, after: false };

  const post = (record) => {
    fetch(`${ENDPOINT}/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(record),
    }).catch(() => {});
  };

  const hashDoc = (text) => {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };

  const fenceDepth = (doc, lineNo) => {
    let depth = 0;
    for (let n = 1; n < lineNo; n += 1) {
      if (doc.line(n).text.trimStart().startsWith("```")) depth += 1;
    }
    return depth;
  };

  const locate = (doc) => {
    const out = {};
    for (const [name, spec] of Object.entries(PARTIAL_TREE_TARGETS)) {
      const index = docText.indexOf(spec.marker);
      if (index < 0) {
        out[name] = null;
        continue;
      }
      const bodyLine = doc.lineAt(index);
      const openLineNo = Math.max(1, bodyLine.number - 1);
      const openLine = doc.line(openLineNo);
      out[name] = {
        pos: openLine.from + Math.max(0, openLine.text.indexOf("$$")),
        line: openLineNo,
        kind: spec.kind,
        fence: spec.fence,
        sourceInFence: spec.fence ? fenceDepth(doc, bodyLine.number) % 2 === 1 : false,
        sourceInCode: spec.kind === "code",
      };
    }
    return out;
  };

  /** 直接读 EditorView.decorations facet：当前 state 实际使用的装饰集合。 */
  const mathDecorationAt = (state, pos) => {
    for (const value of state.facet(EditorView.decorations)) {
      let set = null;
      try {
        set = typeof value === "function" ? value(state) : value;
      } catch {
        continue;
      }
      if (!set || typeof set.between !== "function") continue;
      let hit = null;
      set.between(pos, pos, (from, to, deco) => {
        if (deco?.spec?.block && deco?.widget?.constructor?.name === "BlockMathWidget") {
          hit = { from, to };
        }
      });
      if (hit) return "block";
    }
    return null;
  };

  const domHit = (selector, marker) =>
    [...document.querySelectorAll(selector)].some((el) => (el.textContent ?? "").includes(marker));

  const snapshot = (state) => {
    const tree = syntaxTree(state);
    const targets = {};
    let deco = {};
    for (const [name, info] of Object.entries(targetInfo ?? {})) {
      if (!info) {
        targets[name] = null;
        continue;
      }
      targets[name] = {
        pos: info.pos,
        line: info.line,
        kind: info.kind,
        source_in_fence: info.sourceInFence,
        source_in_code: info.sourceInCode,
        covered: state.doc.length === tree.length ? info.pos <= tree.length : info.pos < tree.length,
      };
      deco[name] = mathDecorationAt(state, info.pos);
    }
    const shallow = targetInfo?.shallow;
    const fence = targetInfo?.fence;
    return {
      event: null,
      tree_len: tree.length,
      doc_len: state.doc.length,
      doc_hash: hashDoc(docText),
      selection_head: state.selection.main.head,
      snapshot_partial: tree.length < maxTarget,
      targets,
      deco_shallow: deco.shallow ?? "none",
      deco_shallow_outside: deco.shallowOutside ?? "none",
      deco_fence: deco.fence ?? "none",
      deco_indent: deco.indent ?? "none",
      deco_html: deco.html ?? "none",
      deco_outside: deco.outside ?? "none",
      dom_shallow_block: shallow
        ? domHit(".cm-lp-math-block", PARTIAL_TREE_TARGETS.shallow.marker.replace("\\text{", "").replace("}", ""))
        : false,
      dom_shallow_inline: shallow ? domHit(".cm-lp-math-inline", "PT-SHALLOW-INLINE") : false,
      dom_shallow_wiki: shallow ? domHit(".cm-lp-wikilink", "PT-SHALLOW-WIKI") : false,
      dom_fence_inline: fence ? domHit(".cm-lp-math-inline", "PT-INLINE-CODE") : false,
      dom_fence_wiki: fence ? domHit(".cm-lp-wikilink", "PT-WIKI-CODE") : false,
    };
  };

  const onDispatch = (targetView) => {
    const state = targetView.state;
    if (state.doc !== docRef) {
      docRef = state.doc;
      docText = state.doc.toString();
      if (!docText.includes(MARKER)) {
        targetInfo = null;
        maxTarget = 0;
        return;
      }
      targetInfo = locate(state.doc);
      const poses = Object.values(targetInfo)
        .filter(Boolean)
        .map((t) => t.pos);
      if (poses.length === 0) {
        targetInfo = null;
        maxTarget = 0;
        return;
      }
      maxTarget = Math.max(...poses);
      if (!posted.first) {
        posted.first = true;
        const snap = snapshot(state);
        firstHash = snap.doc_hash;
        firstSelection = snap.selection_head;
        post({ ...snap, event: "partial_tree_first_tx" });
        return;
      }
    }
    if (!targetInfo || maxTarget <= 0) return;
    if (!posted.covered && syntaxTree(state).length >= maxTarget) {
      posted.covered = true;
      const snap = snapshot(state);
      post({ ...snap, event: "partial_tree_covered", doc_same: snap.doc_hash === firstHash, selection_same: snap.selection_head === firstSelection });
      return;
    }
    if (posted.covered && !posted.after && state.selection.main.head !== firstSelection) {
      posted.after = true;
      const snap = snapshot(state);
      post({ ...snap, event: "partial_tree_after_selection", doc_same: snap.doc_hash === firstHash });
    }
  };

  if (!EditorView.prototype.__lumirPartialTreeWrapped) {
    EditorView.prototype.__lumirPartialTreeWrapped = true;
    const originalDispatch = EditorView.prototype.dispatch;
    EditorView.prototype.dispatch = function (...args) {
      const result = originalDispatch.apply(this, args);
      try {
        onDispatch(this);
      } catch {
        // 探针失败不阻断编辑器事务；场景会因报告缺失而红，归因在探针。
      }
      return result;
    };
  }

}
