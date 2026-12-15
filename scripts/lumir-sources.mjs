// scripts/lumir-sources.mjs — 键位 / 命令标签 / 可写键表的**唯一**读取实现（change reorg-lumir-skill）。
// 只读仓内真源，不写第二份清单：键位表 = src/keys.ts 的 KEY_BINDINGS（含 TAB_GOTO_BINDINGS 的模板），
// 命令标签 = src/command-meta.ts 的 labelKey 经 src/copy-data.ts 取中文列，可写键 = settings_guard.rs 的 WRITABLE 表。
// 内置 lumir skill 生成器（gen-lumir-skill.mjs）与评测（skill-eval/）共用，REVIEW.md「同一语义两处真源」。

import fs from "node:fs";
import path from "node:path";

const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");

/** TAB_GOTO_IDS 按序的命令 id（⌘1–9 直达标签的模板绑定由 TAB_GOTO_BINDINGS 程序化生成）。 */
function tabGotoBindings(src) {
  const ids = /export const TAB_GOTO_IDS = \[([^\]]*)\]/.exec(src);
  const tpl = /const TAB_GOTO_BINDINGS[\s\S]*?key: `([A-Za-z-]+)-\$\{index \+ (\d+)\}`/.exec(src);
  if (!ids || !tpl) throw new Error("src/keys.ts 里读不到 TAB_GOTO_IDS / TAB_GOTO_BINDINGS 的模板（生成器需同步更新）");
  const list = [...ids[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  return list.map((command, index) => ({ key: tpl[1] + "-" + (index + Number(tpl[2])), command }));
}

/** 命令 id → 默认键位 token 列表（KEY_BINDINGS 字面量条目 + ⌘1–9 模板）。 */
export function readKeyBindings(root) {
  const src = read(root, "src/keys.ts");
  const start = src.indexOf("export const KEY_BINDINGS");
  const body = start < 0 ? "" : src.slice(start);
  const out = new Map();
  const add = (key, command) => {
    if (!out.has(command)) out.set(command, []);
    const list = out.get(command);
    if (!list.includes(key)) list.push(key);
  };
  for (const m of body.matchAll(/\{ key: "([^"]+)", command: "([^"]+)"/g)) add(m[1], m[2]);
  for (const b of tabGotoBindings(src)) add(b.key, b.command);
  return out;
}

/** 命令 id → 中文标签（command-meta.ts 的 labelKey → copy-data.ts 的 zh 列；{n} 取 labelParams）。 */
export function readCommandLabels(root) {
  const meta = read(root, "src/command-meta.ts");
  const copy = read(root, "src/copy-data.ts");
  const zh = new Map();
  for (const m of copy.matchAll(/\b(D\d+): \{ zh: "((?:[^"\\]|\\.)*)"/g)) zh.set(m[1], m[2]);
  const out = new Map();
  const re = /"([a-z][a-z0-9.-]*)": \{\s*labelKey: "(D\d+)"(?:,\s*labelParams: \{ n: (\d+) \})?/g;
  for (const m of meta.matchAll(re)) {
    if (!zh.has(m[2])) continue;
    out.set(m[1], m[3] ? zh.get(m[2]).replace("{n}", m[3]) : zh.get(m[2]));
  }
  return out;
}

/** settings_guard.rs 的 WRITABLE 表：[{pattern, applies: "restart"|"immediate"}]。 */
export function readWritable(root) {
  const src = read(root, "src-tauri/src/settings_guard.rs");
  const start = src.indexOf("pub const WRITABLE");
  const out = [];
  for (const m of src.slice(start).matchAll(/pattern: "([^"]+)",\s*applies: Applies::(Restart|Immediate)/g)) {
    out.push({ pattern: m[1], applies: m[2].toLowerCase() });
  }
  return out;
}

export function readProtected(root) {
  return JSON.parse(read(root, "src-tauri/src/harness/skills/lumir/protected.json"));
}

/** protected.json / WRITABLE 的点分 glob → 锚定正则源：`**` 跨段，`*` 单段。 */
export function globToRegex(pattern) {
  const escape = (s) => s.replace(/[.+?^${}()|[\]\\]/g, (c) => "\\" + c);
  const body = pattern
    .split("**")
    .map((part) => part.split("*").map(escape).join("[^.]+"))
    .join(".+");
  return "^" + body + "$";
}
