// tests/unit/single-predicate-guard.test.ts — 容器链辅助判定的单一真源守卫（change unify-container-predicates-dec14）。
//
// 源码扫描：下列判定只允许出现在各自的居所（白名单），别处再手写一份即红。居所与「哪个问题用哪个函数」
// 见 src/preview/block-nodes.ts、src/indent-columns.ts、src/preview/math-lex.ts 的文件头。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface PredicateRule {
  readonly name: string;
  readonly pattern: RegExp;
  /** 允许出现的文件（相对仓库根）与理由。 */
  readonly allow: Readonly<Record<string, string>>;
}

export const RULES: readonly PredicateRule[] = [
  {
    name: "a3 tab 列换算（4 - col % 4）",
    pattern: /\b4\s*-\s*\(\s*[\w.]+\s*%\s*4\s*\)|%\s*COMMONMARK_TAB_SIZE/,
    allow: { "src/indent-columns.ts": "tabWidthAt 的唯一定义" },
  },
  {
    name: "a1 块边界节点集合（同一处同时点名 FencedCode 与 CodeBlock / Table / HTMLBlock）",
    pattern: /"FencedCode"[^;{}]{0,160}"(?:CodeBlock|Table|HTMLBlock)"|"(?:CodeBlock|Table|HTMLBlock)"[^;{}]{0,160}"FencedCode"/,
    allow: { "src/preview/block-nodes.ts": "命名集合的唯一定义" },
  },
  {
    name: "a9 listItemAt 手写版",
    pattern: /function\s+listItem(?:At|Above)\b/,
    allow: { "src/preview/block-nodes.ts": "唯一定义" },
  },
  {
    name: "a2 行首 `>` 字符级扫描",
    pattern: /[!=]==\s*">"|\[\^? \\t>\]|\[ \\t>\]/,
    allow: {
      "src/indent-columns.ts": "文本级引用前缀函数的居所",
      "src/preview/containers.ts": "沿容器链（列表项内容列 + 引用层）逐层剥前缀，要读语法树，是另一个问题",
    },
  },
  {
    name: "a7 mermaid info string 判定",
    pattern: /[!=]==\s*"mermaid"/,
    allow: { "src/preview/block-nodes.ts": "isMermaidFence 的唯一定义" },
  },
  {
    name: "a6 公式词法窗口（调用点自己切窗口跑 findMathSpans）",
    pattern: /findMathSpans\(/,
    allow: {
      "src/preview/math-lex.ts": "扫描器与 mathSpansInWindow 的居所",
      "src/preview/math.ts": "全文窗口（块级装饰）与逐行窗口（行内装饰）",
    },
  },
  {
    name: "C2 / a10 标题文本正则（`#{1,6}`）",
    pattern: /#\{1,6\}/,
    allow: { "src/toc.ts": "大纲标题文本去掉行首 # 的显示清洗，不判定「是不是标题」（是否标题由语法树给出）" },
  },
  {
    name: "a11 列表 marker 文本识别（`[-+*]` 与 `\\d{1,9}[.)]` 并列的正则）",
    pattern: /\[-\+\*\]\|\\d\{1,9\}|\\d\{1,9\}\)\(\[\.\)\]\)\|\(\[-\+\*\]\)/,
    allow: { "src/preview/lists.ts": "markerTextAt 的 MARKER_TEXT_RE" },
  },
];

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "bindings") continue;
      walk(full, out);
    } else if (/\.ts$/.test(name)) out.push(full);
  }
}

/** 对一组 { 相对路径 → 源码 } 求违规（纯函数：反向必红直接喂变异源码）。 */
export function violations(files: ReadonlyMap<string, string>, rules: readonly PredicateRule[] = RULES): string[] {
  const found: string[] = [];
  for (const [rel, text] of files) {
    const lines = text.split("\n");
    for (const rule of rules) {
      if (rule.allow[rel] !== undefined) continue;
      // 跨行拼接（节点集合常分多行写）：按 3 行滑窗扫，去掉行尾注释后再判。
      for (let i = 0; i < lines.length; i++) {
        const window = lines.slice(i, i + 3).map((l) => l.replace(/\/\/.*$/, "")).join(" ");
        const head = lines[i].replace(/\/\/.*$/, "");
        if (/^\s*(\*|\/\*\*)/.test(lines[i])) continue;
        if (rule.pattern.test(window) && (rule.pattern.test(head) || !rule.pattern.test(lines.slice(i + 1, i + 3).map((l) => l.replace(/\/\/.*$/, "")).join(" ")))) {
          found.push(`${rule.name}: ${rel}:${i + 1}: ${lines[i].trim()}`);
          break;
        }
      }
    }
  }
  return found;
}

function sourceFiles(): Map<string, string> {
  const all: string[] = [];
  walk(path.join(root, "src"), all);
  return new Map(all.map((f) => [path.relative(root, f).split(path.sep).join("/"), readFileSync(f, "utf8")]));
}

test("单一真源：容器链辅助判定只出现在各自的居所", () => {
  const files = sourceFiles();
  assert.ok(files.size > 100, "src 扫描面为空：守卫形同没有");
  assert.deepEqual(violations(files), []);
});

test("白名单里的居所文件都真实存在且确实含该判定（白名单不腐烂）", () => {
  const files = sourceFiles();
  for (const rule of RULES) {
    for (const rel of Object.keys(rule.allow)) {
      const text = files.get(rel);
      assert.ok(text !== undefined, `${rule.name} 的白名单文件 ${rel} 不存在`);
      assert.ok(rule.pattern.test(text.split("\n").join(" ")), `${rule.name} 的白名单文件 ${rel} 已不含该判定，应移出白名单`);
    }
  }
});

test("反向必红：每条规则在白名单外各放一份旧式手写版都判红", () => {
  const mutants: Record<string, string> = {
    "a3": "col += ch === \"\\t\" ? 4 - (col % 4) : 1;",
    "a1": "if (node.name === \"FencedCode\" ||\n  node.name === \"CodeBlock\") return null;",
    "a9": "function listItemAt(tree, pos) { return null; }",
    "a2": "while (text[pos] === \">\") pos++;",
    "a7": "if (info.trim() === \"mermaid\") return true;",
    "a6": "for (const s of findMathSpans(doc.sliceString(a, b))) {}",
    "C2": "const ATX_RE = /^ {0,3}(#{1,6})(?:[ \\t]|$)/;",
    "a11": "const MARKER_RE = /^[ \\t>]*(?:[-+*]|\\d{1,9}[.)])(?:$|[ \\t])/;",
  };
  for (const [key, code] of Object.entries(mutants)) {
    const hits = violations(new Map([["src/preview/mutant.ts", code]]));
    assert.ok(hits.length > 0, `${key} 的手写版没有被守卫拦下：${code}`);
  }
});
