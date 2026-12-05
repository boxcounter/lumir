// 数学词法结果的按 Text 缓存（change fix-block-math-partial-tree-dec05 返修）。
//
// 用真实 CodeMirror Text 做计数探针：同一 Text 的多次树推进 / 选区变化只分析一次；
// 编辑（或内容相同但对象不同的新 Text）必须重新分析。缓存只存词法事实，不存表格 /
// 代码上下文 / 选区 / 装饰——那些由 mathBlockSet 每次重算。
import assert from "node:assert/strict";
import { test } from "node:test";
import { Text } from "@codemirror/state";
import {
  mathLexAnalysisCount,
  mathLexFacts,
  resetMathLexAnalysisCount,
} from "../../src/preview/math-lex-cache.ts";

test("同一 Text 多次取词法只分析一次", () => {
  resetMathLexAnalysisCount();
  const doc = Text.of(["alpha", "beta"]);
  let calls = 0;
  const analyze = () => {
    calls += 1;
    return { hasDisplay: false };
  };
  const first = mathLexFacts(doc, analyze);
  const second = mathLexFacts(doc, analyze);
  assert.equal(calls, 1);
  assert.equal(mathLexAnalysisCount(), 1);
  assert.equal(first, second, "命中应返回同一份事实对象");
});

test("编辑后的新 Text 必须重新分析", () => {
  resetMathLexAnalysisCount();
  const before = Text.of(["alpha", "beta"]);
  let calls = 0;
  const analyze = () => {
    calls += 1;
    return { hasDisplay: false };
  };
  mathLexFacts(before, analyze);
  const after = before.replace(0, 5, Text.of(["omega"]));
  mathLexFacts(after, analyze);
  assert.equal(calls, 2);
  assert.equal(mathLexAnalysisCount(), 2);
});

test("内容相同但对象不同的 Text 按身份重新分析", () => {
  resetMathLexAnalysisCount();
  let calls = 0;
  const analyze = () => {
    calls += 1;
    return { hasDisplay: false };
  };
  mathLexFacts(Text.of(["same"]), analyze);
  mathLexFacts(Text.of(["same"]), analyze);
  assert.equal(calls, 2);
  assert.equal(mathLexAnalysisCount(), 2);
});

test("有 $$ 时缓存全文与 span，后续命中不重新分配", () => {
  resetMathLexAnalysisCount();
  const doc = Text.of(["para", "$$", "x", "$$"]);
  const spans = [{ from: 5, to: 12, display: true }];
  let calls = 0;
  const analyze = () => {
    calls += 1;
    return { hasDisplay: true, text: doc.toString(), spans };
  };
  const first = mathLexFacts(doc, analyze);
  const second = mathLexFacts(doc, analyze);
  assert.equal(calls, 1);
  assert.equal(first.text, doc.toString());
  assert.equal(first.spans, spans);
  assert.equal(second, first);
  assert.equal(mathLexAnalysisCount(), 1);
});
