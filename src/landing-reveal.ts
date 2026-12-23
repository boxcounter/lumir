// 落地揭示事务的纯构造（change add-cron-run-landing-dec22）：从 src/editor.ts 的 revealLineAt
// 抽出，EditorState 层、零 DOM、零重依赖（只 import CodeMirror）——tests/unit 因此可直接 import
// 断言「落地零字节改动」。editor.ts 的 import 链含无扩展名的相对导入（Node ESM 解析不通过），
// 本模块是刻意拆出的叶子。

import type { Text, TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** 1-based 行号 → 行首落点 + 居中滚动的**唯一**事务构造：事务只有 selection + scrollIntoView
 *  effect，按 CodeMirror 语义恒不产生 docChanged、不进撤销栈、不改变文档内容。越界在此钳制
 *  （1..doc.lines），调用方不必自己判界。 */
export function revealLineSpec(line: number, doc: Text): TransactionSpec {
  const n = Math.max(1, Math.min(line, doc.lines));
  const pos = doc.line(n).from;
  return {
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: "center" }),
  };
}
