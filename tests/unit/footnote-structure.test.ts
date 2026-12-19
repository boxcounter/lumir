// 脚注实现的可替换性（change add-gfm-footnotes-dec19，design §1 / §6「可替换性」）：脚注的语法树节点名只出现在
// 解析扩展与适配模块两个文件里，下游只经适配函数读脚注；解析扩展与 GFM 装配在同一份配置里（编辑器与摘录解析器）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ALLOWED = ["src/preview/footnote-syntax.ts", "src/preview/footnotes.ts"];
const NODE_NAME = /\bFootnote(?:Reference|Definition|DefinitionLabel)\b/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|js|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

export function filesNamingFootnoteNodes(files: readonly string[]): string[] {
  return files.filter((f) => NODE_NAME.test(readFileSync(f, "utf8"))).map((f) => path.relative(root, f));
}

test("脚注节点名只出现在解析扩展与适配模块两个文件", () => {
  const hits = filesNamingFootnoteNodes(walk(path.join(root, "src"))).sort();
  assert.deepEqual(hits, [...ALLOWED].sort());
});

test("解析扩展与 GFM 装配在同一处：编辑器的 markdownConfig 与摘录解析器", () => {
  const editor = readFileSync(path.join(root, "src/editor.ts"), "utf8");
  const excerpt = readFileSync(path.join(root, "src/preview/attachments.ts"), "utf8");
  assert.match(editor, /extensions: \[GFM, footnoteSyntax\]/);
  assert.match(excerpt, /markdownParser\.configure\(\[GFM, footnoteSyntax\]\)/);
});
