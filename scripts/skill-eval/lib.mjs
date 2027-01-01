// scripts/skill-eval/lib.mjs — 评测共用的真源读取与键位归一（change add-lumir-skill-eval）。
// 题集口径冻结（change reorg-lumir-skill）：本文件的 readKeyBindings / readCommandLabels 与基线的 questions_sha 同源，
// 改它们会改题集、使已存档基线不可比；内置 skill 生成器读 scripts/lumir-sources.mjs 的完整版（含 ⌘1–9 模板与多行 meta 条目）。
// 只读仓内真源，不写第二份清单：键位表 = src/keys.ts 的 KEY_BINDINGS 字面量行，命令标签 = command-meta.ts 的
// labelKey 经 copy-data.ts 取中文列，可写键 = settings_guard.rs 的 WRITABLE 表。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");

/** 命令 id → 默认键位 token 列表（只收 KEY_BINDINGS 里的字面量条目；tab.goto-N 由模板生成，不收）。 */
export function readKeyBindings(root) {
  const src = read(root, "src/keys.ts");
  const start = src.indexOf("export const KEY_BINDINGS");
  const body = start < 0 ? "" : src.slice(start);
  const out = new Map();
  for (const m of body.matchAll(/\{ key: "([^"]+)", command: "([^"]+)"/g)) {
    if (!out.has(m[2])) out.set(m[2], []);
    const list = out.get(m[2]);
    if (!list.includes(m[1])) list.push(m[1]);
  }
  return out;
}

/** 默认不绑键的命令 id（src/keys.ts 的 KEYLESS_COMMAND_IDS 字面量行）。只供题集的补位池用，不改上面两个冻结读取器。 */
export function readKeylessCommands(root) {
  const src = read(root, "src/keys.ts");
  const start = src.indexOf("export const KEYLESS_COMMAND_IDS");
  if (start < 0) return [];
  const body = src.slice(start, src.indexOf("];", start));
  return [...body.matchAll(/^\s*"([a-z][a-z0-9.-]*)",/gm)].map((m) => m[1]);
}

/** 命令 id → 中文标签（command-meta.ts 的 labelKey → copy-data.ts 的 zh 列）。 */
export function readCommandLabels(root) {
  const meta = read(root, "src/command-meta.ts");
  const copy = read(root, "src/copy-data.ts");
  const zh = new Map();
  for (const m of copy.matchAll(/\b(D\d+): \{ zh: "((?:[^"\\]|\\.)*)"/g)) zh.set(m[1], m[2]);
  const out = new Map();
  for (const m of meta.matchAll(/"([a-z][a-z0-9.-]*)": \{ labelKey: "(D\d+)"/g)) {
    if (zh.has(m[2])) out.set(m[1], zh.get(m[2]));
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

// ── 键位归一 ─────────────────────────────────────────────────────────────

const MODS = ["Cmd", "Ctrl", "Alt", "Shift"];
const KEY_NAMES = {
  ArrowUp: ["arrowup", "up arrow", "up-arrow", "↑", "上方向键", "上箭头", "上键"],
  ArrowDown: ["arrowdown", "down arrow", "down-arrow", "↓", "下方向键", "下箭头", "下键"],
  ArrowLeft: ["arrowleft", "left arrow", "left-arrow", "←", "左方向键", "左箭头", "左键"],
  ArrowRight: ["arrowright", "right arrow", "right-arrow", "→", "右方向键", "右箭头", "右键"],
  Enter: ["enter", "return", "回车"],
  Escape: ["escape", "esc"],
  Backspace: ["backspace", "退格"],
  Delete: ["delete", "del"],
  Tab: ["tab"],
  Home: ["home"],
  End: ["end"],
  Minus: ["minus", "-"],
};

/** 把一个键位 token（如 "Ctrl-Alt-Minus"）拆成 {mods, key}。 */
export function splitToken(token) {
  const mods = [];
  let rest = token;
  for (;;) {
    const hit = MODS.find((m) => rest.startsWith(m + "-") && rest.length > m.length + 1);
    if (!hit) break;
    mods.push(hit.toLowerCase());
    rest = rest.slice(hit.length + 1);
  }
  return { mods, key: rest };
}

function keyForms(key) {
  if (KEY_NAMES[key]) return KEY_NAMES[key];
  const m = /^Key([A-Z])$/.exec(key);
  if (m) return [m[1].toLowerCase(), key.toLowerCase()];
  if (/^Digit\d$/.test(key)) return [key.slice(5)];
  return [key.toLowerCase()];
}

function permutations(list) {
  if (list.length <= 1) return [list];
  const out = [];
  list.forEach((item, i) => {
    for (const rest of permutations([...list.slice(0, i), ...list.slice(i + 1)])) out.push([item, ...rest]);
  });
  return out;
}

/** 一个 token 的全部可接受写法（小写，修饰键任意顺序，用 "-" 连接）。 */
export function keyVariants(token) {
  const { mods, key } = splitToken(token);
  const out = new Set();
  for (const order of permutations(mods)) {
    for (const form of keyForms(key)) out.add([...order, form].join("-"));
  }
  return [...out];
}

/** 把回答里的键位写法压成统一形态：符号 → 英文修饰名，"+" / 空格分隔 → "-"。 */
export function normalizeKeyText(text) {
  let s = String(text).toLowerCase().replace(/[−–—‐‑]/g, "-").replace(/减号|负号/g, "-");
  s = s.replace(/⌘/g, "cmd-").replace(/⌃/g, "ctrl-").replace(/⌥/g, "alt-").replace(/⇧/g, "shift-");
  s = s.replace(/\b(command|cmd)\b/g, "cmd").replace(/\b(control|ctrl|ctl)\b/g, "ctrl");
  s = s.replace(/\b(option|opt|alt|meta)\b/g, "alt").replace(/\bshift\b/g, "shift");
  s = s.replace(/\bc-(?=[a-z])/g, "ctrl-").replace(/\bm-(?=[a-z])/g, "alt-");
  // 修饰名之后的分隔（"+"、空格、"-"）统一成 "-"
  s = s.replace(/\b(cmd|ctrl|alt|shift)\s*[+\-]?\s*(?=\S)/g, "$1-");
  s = s.replace(/\s*\+\s*/g, "-");
  return s;
}

/** 回答里是否出现 bindings 中任一键位的任一写法（词边界：后面不得再接字母数字）。 */
export function keysMatch(answer, bindings) {
  const text = normalizeKeyText(answer);
  for (const token of bindings) {
    for (const variant of keyVariants(token)) {
      let from = 0;
      for (;;) {
        const at = text.indexOf(variant, from);
        if (at < 0) break;
        const before = at === 0 ? "" : text[at - 1];
        const after = text[at + variant.length] ?? "";
        const leftOk = !/[a-z0-9]/.test(before) || (variant.includes("-") && before === "-");
        const rightOk = !/[a-z0-9]/.test(after);
        if (leftOk && rightOk) return true;
        from = at + 1;
      }
    }
  }
  return false;
}
