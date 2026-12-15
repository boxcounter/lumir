// tests/unit/single-predicate-guard.test.ts — 容器链辅助判定的单一真源守卫（change unify-container-predicates-dec14）。
//
// 按 TypeScript AST 识别「语义形态」，不按行文本：下列判定只允许出现在各自的居所（文件白名单），或带
// 就地豁免注释 `// single-predicate-allow: <理由>`（写在命中节点所在行或上一行，理由必填）。
// 居所与「哪个问题用哪个函数」见 src/preview/block-nodes.ts、src/indent-columns.ts、src/preview/math-lex.ts 的文件头。
//
// 能拦住的形态（每种都有反向必红单测，见文件末）：
// - a3 tab 列换算：任何 `x % 4` / `x % COMMONMARK_TAB_SIZE` / `x & 3` 二元表达式（加不加括号、写成 4 - … 与否都算）。
// - a1 块边界节点集合：数组字面量（含 new Set([...]) 的参数）里出现 ≥2 个块节点名字符串；或同一条 ||/&& 链里与 ≥2 个块节点名比较。
//   块节点名 = FencedCode / CodeBlock / HTMLBlock / Table / InlineCode。
// - a1s 节点集合的 switch 写法：同一 switch 下 ≥2 个块节点名的 case 字面量（单列规则，白名单单独给）。
// - a1 的正则写法：正则字面量的交替里出现 ≥2 个块节点名（如 /^(FencedCode|CodeBlock|Table)$/）。
// - a9：任何名为 listItemAt / listItemAbove 的声明（function、const 箭头函数、方法）。
// - a7 mermaid info string：字符串 "mermaid" 作 ===/!==/==/!= 的操作数或 .includes/.startsWith/.endsWith/.indexOf 的参数；
//   正则字面量含 mermaid 且被 .test/.exec/.match 使用。
// - a6：标识符 findMathSpans 的任何引用（含起别名 const scan = findMathSpans）。
// - C2 / a10 标题文本正则：正则字面量里 # 后跟量词（#{…} / #+ / #*）。
// - a11 列表 marker 正则：正则字面量里出现 [.)] / [).] 有序分隔符类，或同时含 - + * 的字符类。
// - a8 grid 表判定：任何对 `.rectangular` / `.degraded` 的成员访问（含 ["degraded"]、解构）。居所 isGridTable
//   （src/preview/table.ts）；因 degraded 已含 !rectangular，单读一个字段（如 !t.degraded）也是手写子表达式。
//   startup-gate / startup-surface 的 StartupState.degraded 同名但不是表，按文件白名单；这两个文件里的 table.degraded 会漏拦。
// - a2 行首 `>` 扫描：与 ">" 字符串的 ===/!== 比较；正则字面量里含 > 的字符类（如 [ \t>]）或 \s*> 。
//
// 拦不住的形态（边界，靠评审）：a8 用动态属性名读取；把节点名 / "mermaid" / ">" 先存进变量再比较；动态拼字符串构造正则（new RegExp("...")）；
// .startsWith(">") / .indexOf(">") 这类泛化调用（全仓大量用于与引用无关的文本处理，纳入误报过多，故不纳入）。
// 等价性属性测试（single-predicate-equivalence.test.ts）是行为底线，本守卫只防「再手写一份」。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const GRID_FIELDS = new Set(["rectangular", "degraded"]);
const BLOCK_NODE_NAMES = new Set(["FencedCode", "CodeBlock", "HTMLBlock", "Table", "InlineCode"]);

type RuleId = "a1" | "a1s" | "a2" | "a3" | "a6" | "a7" | "a8" | "a9" | "a10" | "a11";

const ALLOW: Record<RuleId, Readonly<Record<string, string>>> = {
  a1: { "src/preview/block-nodes.ts": "命名集合的唯一定义" },
  // harness-panel.ts 的 renderBlock 按节点类型把聊天面板的 Markdown 逐类渲染成 DOM（每个 case 各建一种元素），
  // 是渲染分派，不是「遇到哪些节点就停」的集合判定，不属本次收拢面。
  a1s: { "src/harness-panel.ts": "renderBlock 的逐节点类型渲染分派，不是边界集合判定" },
  a2: {
    "src/indent-columns.ts": "文本级引用前缀函数的居所",
    "src/preview/containers.ts": "沿容器链（列表项内容列 + 引用层）逐层剥前缀，要读语法树，是另一个问题",
    "src/preview/lists.ts": "MARKER_TEXT_RE 的引用分组是 marker 识别的一部分",
  },
  a3: { "src/indent-columns.ts": "tabWidthAt 的唯一定义" },
  a6: {
    "src/preview/math-lex.ts": "扫描器与 mathSpansInWindow 的居所",
    "src/preview/math.ts": "全文窗口（块级装饰）与逐行窗口（行内装饰），及原导出面的再导出",
  },
  a7: { "src/preview/block-nodes.ts": "isMermaidFence 的唯一定义" },
  a8: {
    "src/preview/table.ts": "isGridTable 的唯一定义（findTables 产出这两个字段）",
    "src/startup-gate.ts": "StartupState.degraded 是启动降级态，不是 TableModel",
    "src/startup-surface.ts": "StartupState.degraded 是启动降级态，不是 TableModel",
  },
  a9: { "src/preview/block-nodes.ts": "唯一定义" },
  a10: {},
  a11: { "src/preview/lists.ts": "markerTextAt 的 MARKER_TEXT_RE 与树已认定 ListMark 的编号形态" },
};

const RULE_NAMES: Record<RuleId, string> = {
  a1: "a1 块边界节点集合",
  a1s: "a1s 块边界节点集合（switch case 写法）",
  a2: "a2 行首 > 扫描",
  a3: "a3 tab 列换算",
  a6: "a6 公式词法窗口（findMathSpans）",
  a7: "a7 mermaid info string 判定",
  a8: "a8 grid 表判定（读 TableModel 的 rectangular / degraded 字段，应改用 isGridTable）",
  a9: "a9 listItemAt 手写版",
  a10: "C2 / a10 标题文本正则",
  a11: "a11 列表 marker 文本正则",
};

function isStringLit(node: ts.Node, value?: string): node is ts.StringLiteral {
  return (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && (value === undefined || node.text === value);
}

const EQ_OPS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
const TEXT_CALLS = new Set(["includes", "startsWith", "endsWith", "indexOf"]);
const REGEX_CALLS = new Set(["test", "exec", "match"]);

/** 一条 ||/&& 链里所有与块节点名字符串的比较。 */
function chainBlockNames(node: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (n: ts.Node): void => {
    if (ts.isParenthesizedExpression(n)) return visit(n.expression);
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.BarBarToken || n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)) {
      visit(n.left);
      visit(n.right);
      return;
    }
    if (ts.isBinaryExpression(n) && EQ_OPS.has(n.operatorToken.kind)) {
      for (const side of [n.left, n.right]) if (isStringLit(side) && BLOCK_NODE_NAMES.has(side.text)) names.add(side.text);
    }
  };
  visit(node);
  return names;
}

function isLogicalChainRoot(node: ts.Node): boolean {
  if (!ts.isBinaryExpression(node)) return false;
  const k = node.operatorToken.kind;
  if (k !== ts.SyntaxKind.BarBarToken && k !== ts.SyntaxKind.AmpersandAmpersandToken) return false;
  let p = node.parent;
  while (p && ts.isParenthesizedExpression(p)) p = p.parent;
  return !(p && ts.isBinaryExpression(p) && (p.operatorToken.kind === ts.SyntaxKind.BarBarToken || p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken));
}

function regexUsedAsMatcher(node: ts.RegularExpressionLiteral): boolean {
  let p: ts.Node = node.parent;
  while (ts.isParenthesizedExpression(p)) p = p.parent;
  if (ts.isPropertyAccessExpression(p) && p.expression === node || (ts.isPropertyAccessExpression(p) && ts.isParenthesizedExpression(p.expression))) {
    return REGEX_CALLS.has(p.name.text);
  }
  if (ts.isCallExpression(p) && p.arguments.includes(node as ts.Expression) && ts.isPropertyAccessExpression(p.expression)) return p.expression.name.text === "match";
  return false;
}

/** 单个 AST 节点命中哪条规则（null = 不命中）。 */
function classify(node: ts.Node): RuleId | null {
  if (ts.isBinaryExpression(node)) {
    const k = node.operatorToken.kind;
    if (k === ts.SyntaxKind.PercentToken) {
      const r = node.right;
      if ((ts.isNumericLiteral(r) && r.text === "4") || (ts.isIdentifier(r) && r.text === "COMMONMARK_TAB_SIZE")) return "a3";
    }
    if (k === ts.SyntaxKind.AmpersandToken && ts.isNumericLiteral(node.right) && node.right.text === "3") return "a3";
    if (EQ_OPS.has(k)) {
      if (isStringLit(node.left, ">") || isStringLit(node.right, ">")) return "a2";
      if (isStringLit(node.left, "mermaid") || isStringLit(node.right, "mermaid")) return "a7";
    }
    if (isLogicalChainRoot(node) && chainBlockNames(node).size >= 2) return "a1";
  }
  if (ts.isSwitchStatement(node)) {
    const names = new Set<string>();
    for (const clause of node.caseBlock.clauses) {
      if (ts.isCaseClause(clause) && isStringLit(clause.expression) && BLOCK_NODE_NAMES.has(clause.expression.text)) names.add(clause.expression.text);
    }
    if (names.size >= 2) return "a1s";
  }
  if (ts.isArrayLiteralExpression(node)) {
    const names = new Set(node.elements.filter((e) => isStringLit(e) && BLOCK_NODE_NAMES.has((e as ts.StringLiteral).text)).map((e) => (e as ts.StringLiteral).text));
    if (names.size >= 2) return "a1";
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && TEXT_CALLS.has(node.expression.name.text)) {
    if (node.arguments.some((a) => isStringLit(a, "mermaid"))) return "a7";
  }
  if ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node) || ts.isMethodDeclaration(node)) && node.name && ts.isIdentifier(node.name)) {
    if (node.name.text === "listItemAt" || node.name.text === "listItemAbove") return "a9";
  }
  if (ts.isIdentifier(node) && node.text === "findMathSpans") return "a6";
  // a8：TableModel 的 rectangular / degraded 只能在 table.ts 里读（读它就是在手写 isGridTable 的某个子表达式）。
  if (ts.isPropertyAccessExpression(node) && GRID_FIELDS.has(node.name.text)) return "a8";
  if (ts.isElementAccessExpression(node) && isStringLit(node.argumentExpression) && GRID_FIELDS.has(node.argumentExpression.text)) return "a8";
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    const key = node.propertyName ?? node.name;
    if ((ts.isIdentifier(key) || isStringLit(key)) && GRID_FIELDS.has(key.text)) return "a8";
  }
  return null;
}

/** 正则字面量可能同时命中几条规则（marker 正则里常带引用前缀分组），逐条列出。 */
function classifyRegex(node: ts.RegularExpressionLiteral): RuleId[] {
  const src = node.text.slice(1, node.text.lastIndexOf("/"));
  const rules: RuleId[] = [];
  if (/#(?:\{|\+|\*)/.test(src)) rules.push("a10");
  const alternated = new Set((src.match(/[A-Za-z]+/g) ?? []).filter((w) => BLOCK_NODE_NAMES.has(w)));
  if (alternated.size >= 2 && src.includes("|")) rules.push("a1");
  const classes = src.match(/\[[^\]]*\]/g) ?? [];
  if (/\[\.\)\]|\[\)\.\]|\[\\\.\)\]/.test(src) || classes.some((c) => c.includes("-") && c.includes("+") && c.includes("*"))) rules.push("a11");
  // 引用前缀：含 > 且含空白的字符类（[ \t>]），或「空白量词后接 >」「> 后接空白类」。
  if (classes.some((c) => c.includes(">") && /[ ]|\\t|\\s/.test(c)) || /\\s[*+?]\)?\*?>|>\[ |>\[\\t|>\\s|>\[ \\t\]/.test(src)) rules.push("a2");
  if (/mermaid/.test(src) && regexUsedAsMatcher(node)) rules.push("a7");
  return rules;
}

const ALLOW_COMMENT = /single-predicate-allow:\s*\S/;

/** 对一组 { 相对路径 → 源码 } 求违规（纯函数：反向必红直接喂变异源码）。 */
export function violations(files: ReadonlyMap<string, string>): string[] {
  const found: string[] = [];
  for (const [rel, text] of files) {
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const lines = text.split("\n");
    const visit = (node: ts.Node): void => {
      const one = classify(node);
      const rules = ts.isRegularExpressionLiteral(node) ? classifyRegex(node) : one === null ? [] : [one];
      for (const rule of rules) {
        if (ALLOW[rule][rel] !== undefined) continue;
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
        const allowed = ALLOW_COMMENT.test(lines[line] ?? "") || ALLOW_COMMENT.test(lines[line - 1] ?? "");
        if (!allowed) found.push(`${RULE_NAMES[rule]}: ${rel}:${line + 1}: ${(lines[line] ?? "").trim()}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return found;
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "bindings") continue;
      walk(full, out);
    } else if (/\.ts$/.test(name)) out.push(full);
  }
}

function sourceFiles(): Map<string, string> {
  const all: string[] = [];
  walk(path.join(root, "src"), all);
  return new Map(all.map((f) => [path.relative(root, f).split("\\").join("/"), readFileSync(f, "utf8")]));
}

const hits = (code: string): string[] => violations(new Map([["src/preview/mutant.ts", code]]));

test("单一真源：容器链辅助判定只出现在各自的居所", () => {
  const files = sourceFiles();
  assert.ok(files.size > 100, "src 扫描面为空：守卫形同没有");
  assert.deepEqual(violations(files), []);
});

test("白名单里的居所文件都真实存在且确实含该判定（白名单不腐烂）", () => {
  const files = sourceFiles();
  for (const [rule, allow] of Object.entries(ALLOW) as [RuleId, Record<string, string>][]) {
    for (const rel of Object.keys(allow)) {
      const text = files.get(rel);
      assert.ok(text !== undefined, `${RULE_NAMES[rule]} 的白名单文件 ${rel} 不存在`);
      const stripped = new Map(files);
      // 把该文件挪出白名单位置（换名）后必须命中该规则，否则它已不含该判定，应移出白名单。
      const probe = violations(new Map([["src/__probe__.ts", text.replace(/single-predicate-allow/g, "x")]]));
      assert.ok(probe.some((h) => h.startsWith(RULE_NAMES[rule])), `${RULE_NAMES[rule]} 的白名单文件 ${rel} 已不含该判定`);
      void stripped;
    }
  }
});

test("豁免注释必须带理由，且只豁免所在行 / 下一行", () => {
  assert.deepEqual(hits("// single-predicate-allow: 理由\nconst w = 4 - col % 4;"), []);
  assert.equal(hits("// single-predicate-allow:\nconst w = 4 - col % 4;").length, 1);
  assert.equal(hits("// single-predicate-allow: 理由\n\nconst w = 4 - col % 4;").length, 1);
});

// 反向必红：评审 r1 的绕开写法 + 旧式原文，每一条都必须判红。
const MUST_RED: Record<string, string[]> = {
  a3: ["col += 4 - col % 4;", "col += 4 - (col % 4);", "col += 4 - (col & 3);", "const r = col % COMMONMARK_TAB_SIZE;"],
  a1s: [
    "switch (n.name) { case \"FencedCode\": case \"CodeBlock\": return null; }",
    "switch (n.name) { case \"Table\": stop(); break; default: go(); case \"HTMLBlock\": stop(); }",
  ],
  a1: [
    "if (/^(FencedCode|CodeBlock|Table)$/.test(n.name)) return null;",
    "const STOP = /^(?:HTMLBlock|Table)$/;",
    "const S = new Set([\"CodeBlock\", \"Table\", \"HTMLBlock\"]);",
    "if ([\"FencedCode\", \"CodeBlock\"].includes(n.name)) return;",
    "if (node.name === \"FencedCode\" ||\n\n\n\n  node.name === \"CodeBlock\") return null;",
    "if (n.name !== \"Table\" && n.name !== \"HTMLBlock\") go();",
  ],
  a8: [
    "const ok = table.rectangular && !table.degraded;",
    "if (table.degraded || !table.rectangular) continue;",
    "const g = ms.filter((t) => t.rectangular && !t.degraded);",
    "if (!c.rectangular || c.degraded) continue;",
    "return x !== undefined && (x.degraded === false && x.rectangular) ? x : undefined;",
    "const g = ms.filter((t) => !t.degraded);",
    "if (!table || table.degraded) return false;",
    "const { degraded } = table;",
    "const d = table[\"degraded\"];",
  ],
  a9: ["function listItemAt(tree, pos) { return null; }", "const listItemAt = (tree, pos) => null;", "class X { listItemAbove() { return null; } }"],
  a7: ["if (info.trim() === \"mermaid\") return true;", "if (info.includes(\"mermaid\")) return true;", "if (/^mermaid$/.test(info)) return true;"],
  a6: ["for (const s of findMathSpans(doc.sliceString(a, b))) {}", "const scan = findMathSpans; scan(text);"],
  a10: ["const ATX_RE = /^ {0,3}(#{1,6})(?:[ \\t]|$)/;", "const H = /^ {0,3}#+(?:[ \\t]|$)/;"],
  a11: ["const M = /^[ \\t>]*(?:[-+*]|\\d{1,9}[.)])(?:$|[ \\t])/;", "const M = /^(?:[*+-]|[0-9]+[.)])/;"],
  a2: ["while (text[pos] === \">\") pos++;", "const q = /^[ \\t>]*>/;", "const q = /^(?:\\s*>)*\\s*/;"],
};

for (const [rule, codes] of Object.entries(MUST_RED)) {
  test(`反向必红 ${rule}：评审列出的绕开写法与旧式原文都判红`, () => {
    for (const code of codes) assert.ok(hits(code).length > 0, `${rule} 没拦下：${code}`);
  });
}

test("不误报：与这些判定无关的常见写法保持绿", () => {
  for (const code of [
    "const half = width % 2;",
    "if (node.name === \"Table\") return;",
    "if (text.startsWith(\">\")) quote();",
    "const lang = \"mermaid\";",
    "const re = /a-b/;",
    "switch (n.name) { case \"Table\": a(); break; case \"Paragraph\": b(); }",
    "const one = /^Table$/;",
    "const grid = ms.filter(isGridTable);",
    "const d = table.degradedNotice;",
    "const esc = /[\\\\()<>]/g;",
    "import { findMathSpans as _x } from 'y';".replace("findMathSpans", "other"),
  ]) assert.deepEqual(hits(code), [], code);
});
