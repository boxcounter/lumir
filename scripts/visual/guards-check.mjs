#!/usr/bin/env node
// scripts/visual/guards-check.mjs —— 视觉 spec 的「所守合同」声明（Guards）机器检查。
//
// 规则（canonical 口径在 tests/visual/README.md「Guards：每个 spec 声明它守的合同」节）：
//   - tests/visual/scenes 下每个 *.spec.ts 的前 60 行内至少有一行 `// Guards: <引用>`，可以多行。
//   - <引用> 必须能在仓库里解析到一个真实存在的合同条目：
//       openspec:<capability>/<Requirement 标题>   living spec（openspec/specs/<cap>/spec.md）或进行中
//                                                 change 的 delta spec（openspec/changes/<id>/specs/<cap>/spec.md，
//                                                 不含 archive）里的 `### Requirement: <标题>`，标题全等；
//       docs/specs/<文件>.md#<标题或编号>          该文件里的某个 Markdown 标题：全等；编号形态（L1 / C5 / HC2 / 2.）
//                                                 也可以前缀匹配（如 `#L1` 匹配 `### L1 — 项内段落行…`）；
//       review:<条目标题>                         REVIEW.md 里的 `**N. <条目标题>**`，标题全等；
//       adr:<四位编号>                            docs/adr/<编号>-*.md 存在；
//       unmapped:<原因>                           找不到对应合同时如实声明，原因必填（≥10 字符）。它不判红，但会逐条列出：
//                                                 这是退役审视的输入（README「退役与合并」节）。
//   - 合同改名 / 删除时，引用它的 spec 当场判红，必须在同一个 change 里改引用或退役该 spec。
//
// 用法：node scripts/visual/guards-check.mjs [--list]   （--list 额外打印每个 spec 的引用，供审视）
// 退出码：0 全部可解析；1 有 spec 缺声明或引用解析不到。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HEADER_LINES = 60;
const GUARD = /^\s*\/\/\s*Guards:\s*(.+?)\s*$/;

function readIf(p) {
  return existsSync(p) ? readFileSync(p, "utf8") : undefined;
}

function requirementTitles(text) {
  const out = new Set();
  for (const line of (text ?? "").split("\n")) {
    const m = line.match(/^###\s+Requirement:\s*(.+?)\s*$/);
    if (m) out.add(m[1]);
  }
  return out;
}

/** 建一次索引：capability → 需求标题集合（living + 进行中 change 的 delta）。 */
export function buildIndex(root) {
  const reqs = new Map();
  const add = (cap, titles) => {
    const set = reqs.get(cap) ?? new Set();
    for (const t of titles) set.add(t);
    reqs.set(cap, set);
  };
  const specsDir = path.join(root, "openspec/specs");
  for (const cap of existsSync(specsDir) ? readdirSync(specsDir) : []) {
    add(cap, requirementTitles(readIf(path.join(specsDir, cap, "spec.md"))));
  }
  const changesDir = path.join(root, "openspec/changes");
  for (const id of existsSync(changesDir) ? readdirSync(changesDir) : []) {
    if (id === "archive") continue;
    const deltaDir = path.join(changesDir, id, "specs");
    for (const cap of existsSync(deltaDir) ? readdirSync(deltaDir) : []) {
      add(cap, requirementTitles(readIf(path.join(deltaDir, cap, "spec.md"))));
    }
  }
  const review = new Set();
  for (const line of (readIf(path.join(root, "REVIEW.md")) ?? "").split("\n")) {
    const m = line.match(/^\*\*\d+\.\s*(.+?)\*\*\s*$/);
    if (m) review.add(m[1].trim());
  }
  const adrDir = path.join(root, "docs/adr");
  const adrs = new Set((existsSync(adrDir) ? readdirSync(adrDir) : []).map((n) => n.slice(0, 4)).filter((n) => /^\d{4}$/.test(n)));
  return { root, reqs, review, adrs, docHeadings: new Map() };
}

function docHeadings(index, file) {
  if (!index.docHeadings.has(file)) {
    const text = readIf(path.join(index.root, "docs/specs", file));
    index.docHeadings.set(file, text === undefined ? undefined : text.split("\n").filter((l) => /^#{1,6}\s/.test(l)).map((l) => l.replace(/^#{1,6}\s+/, "").trim()));
  }
  return index.docHeadings.get(file);
}

/** @returns {string | null} null = 可解析；否则为人话的失败原因。 */
export function resolveGuard(index, ref) {
  let m;
  if ((m = ref.match(/^openspec:([^/]+)\/(.+)$/))) {
    const set = index.reqs.get(m[1]);
    if (set === undefined) return `capability 不存在：openspec/specs/${m[1]}`;
    return set.has(m[2]) ? null : `${m[1]} 下没有标题全等的 Requirement「${m[2]}」`;
  }
  if ((m = ref.match(/^docs\/specs\/([^#]+\.md)#(.+)$/))) {
    const heads = docHeadings(index, m[1]);
    if (heads === undefined) return `文件不存在：docs/specs/${m[1]}`;
    const want = m[2].trim();
    // 编号形态（如 L1、C5、HC2、O7、T4，或「2.」这类章节号）才做前缀匹配，其余要求标题全等——
    // 否则「#1.」这种短串会命中任意文件的第一节。
    const isId = /^(?:[A-Z]{1,3}\d+|\d+\.)$/.test(want);
    const hit = heads.some((h) => h === want || (isId && (h.startsWith(`${want} `) || h.startsWith(`${want}—`) || h.startsWith(`${want}：`))));
    return hit ? null : `docs/specs/${m[1]} 里没有标题「${want}」`;
  }
  if ((m = ref.match(/^review:(.+)$/))) {
    return index.review.has(m[1].trim()) ? null : `REVIEW.md 里没有条目「${m[1].trim()}」`;
  }
  if ((m = ref.match(/^adr:(\d{4})(#.*)?$/))) {
    return index.adrs.has(m[1]) ? null : `ADR ${m[1]} 不存在`;
  }
  if ((m = ref.match(/^unmapped:(.*)$/))) {
    return m[1].trim().length >= 10 ? null : "unmapped 必须写明原因（至少 10 个字符：说清行为是什么、合同为什么缺）";
  }
  return "无法识别的引用形态（openspec: / docs/specs/…#… / review: / adr: / unmapped:）";
}

export function guardsOf(text) {
  return text
    .split("\n")
    .slice(0, HEADER_LINES)
    .map((l) => l.match(GUARD)?.[1])
    .filter((g) => g !== undefined);
}

export function checkSuite(root) {
  const index = buildIndex(root);
  const dir = path.join(root, "tests/visual/scenes");
  const specs = readdirSync(dir).filter((n) => n.endsWith(".spec.ts")).sort();
  const missing = [];
  const broken = [];
  const unmapped = [];
  const listing = [];
  for (const name of specs) {
    const guards = guardsOf(readFileSync(path.join(dir, name), "utf8"));
    listing.push({ name, guards });
    if (guards.length === 0) {
      missing.push(name);
      continue;
    }
    for (const g of guards) {
      const why = resolveGuard(index, g);
      if (why !== null) broken.push(`${name}: ${g} —— ${why}`);
      else if (g.startsWith("unmapped:")) unmapped.push(`${name}: ${g}`);
    }
  }
  return { specs: specs.length, missing, broken, unmapped, listing };
}

function main(argv) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const r = checkSuite(root);
  if (argv.includes("--list")) for (const { name, guards } of r.listing) console.log(`${name}\t${guards.join(" | ")}`);
  for (const m of r.missing) console.log(`缺 Guards 声明：tests/visual/scenes/${m}（前 ${HEADER_LINES} 行内写 // Guards: <引用>）`);
  for (const b of r.broken) console.log(`Guards 解析不到：${b}`);
  const mapped = r.specs - r.missing.length;
  console.log(`[guards] ${r.specs} 个 spec；${mapped} 个有声明；解析失败 ${r.broken.length} 条；unmapped ${r.unmapped.length} 条（逐条见 --list）`);
  for (const u of r.unmapped) console.log(`INFO unmapped：${u}`);
  return r.missing.length === 0 && r.broken.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
