// 数学词法结果的按文档 Text 缓存（change fix-block-math-partial-tree-dec05 的返修）。
//
// 背景：`mathBlockSet` 在每次树推进 / 选区变化时都会跑一次。此前的实现每次先逐行
// `doc.line(n).text.includes("$$")`（40 万行文档约 30ms+），命中的文档还要再
// `sliceString` 全文并 `findMathSpans`。这些结果只依赖不可变的 `Text`：
//   - Text 不变 ⇒ hasDisplay / 全文 / spans 都不变；
//   - 编辑产生新 Text ⇒ 旧条目的 WeakMap 键失去强引用，自然失效。
// 因此只缓存文档固有事实：表格、代码上下文、选区、Decoration 构建仍在每次调用时重算
// （它们依赖 state / tree / selection，不能跟着 Text 一起缓存）。
//
// 为什么单独模块：本模块不碰 DOM、不 import math.ts（math.ts 有参数属性构造器，Node
// strip-only 单测无法加载），因此可以用真实 `Text` 做计数探针；math.ts 只做一次
// `mathLexFacts(doc, analyzeMathDocument)`。
import type { Text } from "@codemirror/state";

export interface MathLexSpan {
  from: number;
  to: number;
  display: boolean;
}

export interface MathLexFacts {
  /** 文档内是否存在 `$$`（任何块级公式都必须有一行包含开启 `$$`）。 */
  hasDisplay: boolean;
  /** hasDisplay 为真时的全文；否则不分配。 */
  text?: string;
  /** hasDisplay 为真时的词法 span；否则为空。 */
  spans?: readonly MathLexSpan[];
}

const factsByDoc = new WeakMap<Text, MathLexFacts>();
let analysisCount = 0;

/**
 * 按 `Text` 身份取词法事实；未命中时调用一次 `analyze` 并缓存。
 *
 * `analyze` 负责「先逐行存在性检查，有 `$$` 才读全文 + findMathSpans」——缓存层不重复
 * 这份判定，也不缓存调用方随后算出的表格 / 代码上下文 / 选区 / 装饰。
 */
export function mathLexFacts(doc: Text, analyze: (doc: Text) => MathLexFacts): MathLexFacts {
  const hit = factsByDoc.get(doc);
  if (hit !== undefined) return hit;
  const facts = analyze(doc);
  analysisCount += 1;
  factsByDoc.set(doc, facts);
  return facts;
}

/** 测试钩子：当前模块实例累计分析过的 Text 数（与 `mathRenderCacheSize` 同口径）。 */
export function mathLexAnalysisCount(): number {
  return analysisCount;
}

/** 测试钩子：清零计数（不清 WeakMap；已有 Text 仍走命中）。 */
export function resetMathLexAnalysisCount(): void {
  analysisCount = 0;
}
