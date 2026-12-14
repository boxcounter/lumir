// 公式 span 的窗口版与全文扫描一致（docs/specs/editor-caret.md C7）。
//
// 缺陷来源：重复判定收拢的独立评审 r1 (6) 节——`$$` + 5000 个 `a` + `$$ b $x$ c $$ d $$`，光标在 x 上，
// 旧窗口版（只扫窗口文本）多出一条不存在的块级 span、丢了行内 `$x$`。窗口起点切进 >4KB 的
// `$$…$$` 中间时，窗口外的开启 `$$` 看不见，配对错位。
import assert from "node:assert/strict";
import { test } from "node:test";
import { Text } from "@codemirror/state";
import { findMathSpans, mathSpansInWindow } from "../../src/preview/math-lex.ts";

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

type Span = { from: number; to: number; display: boolean };
const key = (s: Span) => `${s.from}:${s.to}:${s.display ? "D" : "i"}`;

/** oracle：全文扫描结果里与窗口 [winFrom, winTo) 相交的 span。 */
function oracle(doc: Text, from: number, to: number, before: number, after: number): Span[] {
  const winFrom = Math.max(0, from - before);
  const winTo = Math.min(doc.length, to + after);
  return findMathSpans(doc.sliceString(0, doc.length)).filter((s) => s.to > winFrom && s.from < winTo);
}

test("C7 单例：>4KB 的 $$ 块之后，光标附近的配对与全文一致", () => {
  const src = "$$" + "a".repeat(5000) + "$$ b $x$ c $$ d $$";
  const doc = Text.of([src]);
  const x = src.indexOf("$x$") + 1;
  const full = findMathSpans(src);
  for (const [before, after] of [[4096, 8192], [4096, 4096]] as const) {
    const got = mathSpansInWindow(doc, x, x, before, after);
    assert.deepEqual(got, oracle(doc, x, x, before, after));
    assert.ok(got.some((s) => !s.display && src.slice(s.from, s.to) === "$x$"), "行内 $x$ 必须在");
    for (const s of got) assert.ok(full.some((f) => key(f) === key(s)), `多出全文没有的 span ${key(s)}`);
  }
});

test("C7 属性：随机文档 × 随机窗口中心 × 随机窗宽，窗口结果 = 全文结果 ∩ 窗口（⊆ 全文）", () => {
  const r = rng(1214);
  const parts = ["$", "$$", "a", "aaaa", " ", "\n", "\\$", "`", "``", "1", "x", "$x$", "$$\nE\n$$"];
  let cut = 0;
  let nonEmpty = 0;
  for (let i = 0; i < 4000; i++) {
    let src = "";
    const n = 5 + Math.floor(r() * 60);
    for (let j = 0; j < n; j++) src += parts[Math.floor(r() * parts.length)];
    const doc = Text.of(src.split("\n"));
    const full = findMathSpans(doc.sliceString(0, doc.length));
    const fullKeys = new Set(full.map(key));
    for (let k = 0; k < 6; k++) {
      const from = Math.floor(r() * (doc.length + 1));
      const to = Math.min(doc.length, from + Math.floor(r() * 5));
      // 小窗宽让窗口起点频繁切进公式中间（同构于 4096 窗口遇上 >4KB 公式）。
      const before = Math.floor(r() * 12);
      const after = Math.floor(r() * 12);
      const got = mathSpansInWindow(doc, from, to, before, after);
      for (const s of got) assert.ok(fullKeys.has(key(s)), `窗口版多出全文没有的 span ${key(s)}：${JSON.stringify(src)} @${from}`);
      assert.deepEqual(got, oracle(doc, from, to, before, after), `${JSON.stringify(src)} @${from}-${to} ±${before}/${after}`);
      const winFrom = Math.max(0, from - before);
      if (full.some((s) => s.from < winFrom && s.to > winFrom)) cut += 1;
      if (got.length > 0) nonEmpty += 1;
    }
  }
  // 防空真：窗口起点切进公式中间的样本必须大量出现。
  assert.ok(cut > 2000, `切进公式中间的样本只有 ${cut}`);
  assert.ok(nonEmpty > 5000, `非空窗口只有 ${nonEmpty}`);
});

test("C7 真实窗宽：>4KB 块级公式 × 随机光标位置", () => {
  const r = rng(77);
  for (let i = 0; i < 60; i++) {
    const big = "a".repeat(4000 + Math.floor(r() * 6000));
    const tail = ["$$ b $x$ c $$ d $$", " q $y$ `$$` z $$w$$", "\n$$\nk\n$$ $m$"][i % 3];
    const src = "pre $p$ $$" + big + "$$" + tail + " $e$";
    const doc = Text.of(src.split("\n"));
    for (let k = 0; k < 20; k++) {
      const at = Math.floor(r() * (doc.length + 1));
      for (const [before, after] of [[4096, 8192], [4096, 4096]] as const) {
        assert.deepEqual(mathSpansInWindow(doc, at, at, before, after), oracle(doc, at, at, before, after));
      }
    }
  }
});
