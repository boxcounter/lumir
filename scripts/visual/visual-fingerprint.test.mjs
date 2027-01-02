// scripts/visual/visual-fingerprint.test.mjs —— 整档结果沿用的指纹自测（挂在 scripts/gate.sh quick）。
//
// 纪律（REVIEW.md「断言等价于子串，没有区分度」条）：每条「沿用」断言都配同型的「必须不沿用」
// 输入。指纹漏掉一个构建输入就是假绿，所以重点是反向：改任一入库输入（含嵌套的 .md fixture、
// 新增顶层目录、文件权限位）、改运行环境、工作区不干净，指纹都必须变或拒绝计算。
// 在临时 git 仓库里跑，不碰本仓的沿用记录。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeFingerprint, dirtyInputs, environment, fontDigest, lookup, pruneLogs, record } from "./visual-fingerprint.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "visual-fingerprint.mjs");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// 排除名单的机器防线：构建与视觉测试的代码面里，凡是以「模块路径 / 读文件 / URL」方式指向排除
// 前缀（docs/、openspec/、.github/、src-tauri/）或顶层被排除文档的引用，都意味着排除名单不再安全。
// 只认这几种取用语法，不认注释与普通字符串（视觉 fixture 里有合成的 "docs/guide.md" 这类 vault 内路径）。
const CONSUMER = /(?:from\s+|import\(\s*|require\(\s*|readFileSync\(\s*|readFile\(\s*|new URL\(\s*|fetch\(\s*)["'`](?:\.{1,2}\/)*(?:docs|openspec|\.github|src-tauri)\/|(?:from\s+|readFileSync\(\s*|readFile\(\s*|new URL\(\s*)["'`](?:\.{1,2}\/)+(?:AGENTS|README|REVIEW)\.md/;
// 扫描面 = 视觉回归实际执行到的代码的 import 闭包：从入口出发沿相对路径 import 递归收集。
// 入口：src/ 全部（构建面）、tests/visual 的 scenes / config、vite.config.ts、index.html，以及
// run.sh 调用的脚本。tests/unit 里读 src-tauri 源码的 drift 测试不在视觉回归的闭包里——
// 它们都不参与 visual-regression 的判定，只有被闭包 import 到时才会被扫。
const SCAN_ENTRIES = [
  "src", "tests/visual/scenes", "tests/visual/playwright.config.ts", "tests/visual/fixtures", "vite.config.ts", "index.html",
  "scripts/visual/run.sh", "scripts/visual/browser-build.sh", "scripts/visual/merge-reports.mjs",
];
const CODE = /\.(ts|mts|mjs|js|html|css|sh)$/;
const REL_IMPORT = /(?:from\s+|import\(\s*|require\(\s*)["'](\.{1,2}\/[^"']+)["']/g;

function resolveImport(fromAbs, spec) {
  const base = path.resolve(path.dirname(fromAbs), spec);
  for (const cand of [base, `${base}.ts`, `${base}.mjs`, `${base}.js`, path.join(base, "index.ts")]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return undefined;
}

export function findExcludedConsumers(root, entries = SCAN_ENTRIES) {
  const hits = [];
  const seen = new Set();
  const queue = [];
  const enqueue = (abs) => {
    if (!seen.has(abs) && !abs.includes(`${path.sep}node_modules${path.sep}`)) {
      seen.add(abs);
      queue.push(abs);
    }
  };
  const addEntry = (abs) => {
    if (!fs.existsSync(abs)) return;
    if (fs.statSync(abs).isDirectory()) {
      for (const n of fs.readdirSync(abs)) if (n !== "node_modules") addEntry(path.join(abs, n));
    } else if (CODE.test(abs)) enqueue(abs);
  };
  for (const e of entries) addEntry(path.join(root, e));
  while (queue.length > 0) {
    const abs = queue.shift();
    if (abs.endsWith("visual-fingerprint.test.mjs")) continue;
    const text = fs.readFileSync(abs, "utf8");
    text.split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      if (CONSUMER.test(line)) hits.push(`${path.relative(root, abs)}:${i + 1}: ${line.trim()}`);
    });
    for (const m of text.matchAll(REL_IMPORT)) {
      const dep = resolveImport(abs, m[1]);
      if (dep && CODE.test(dep)) enqueue(dep);
    }
  }
  return hits;
}
const ENV = ["node v0", "os test 0", "pnpm 0", "playwright-browsers chromium-1"];

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-fp-"));
  const files = {
    "src/a.ts": "export const a = 1;\n",
    "tests/visual/fixtures/note.md": "# fixture\n",
    "docs/guide.md": "# guide\n",
    "openspec/specs/x.md": "# spec\n",
    "README.md": "# readme\n",
    "AGENTS.md": "# agents\n",
    "package.json": "{}\n",
    "src-tauri/src/lib.rs": "fn main() {}\n",
  };
  for (const [f, c] of Object.entries(files)) write(dir, f, c);
  git(dir, "init", "-q");
  commit(dir, "init");
  return dir;
}
function write(dir, f, c) {
  fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  fs.writeFileSync(path.join(dir, f), c);
}
function git(dir, ...args) {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" });
}
function commit(dir, msg) {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--allow-empty", "-m", msg);
}
/** 改一处、提交，返回改前改后的指纹。 */
function change(mutate) {
  const dir = repo();
  const before = computeFingerprint(dir, ENV);
  mutate(dir);
  commit(dir, "change");
  const after = computeFingerprint(dir, ENV);
  fs.rmSync(dir, { recursive: true, force: true });
  return { before, after };
}

test("沿用：只改排除名单内的路径（docs/、openspec/、src-tauri/、顶层 README.md / AGENTS.md），指纹不变", () => {
  for (const f of ["docs/guide.md", "openspec/specs/x.md", "README.md", "AGENTS.md", "docs/new.md", "src-tauri/src/lib.rs"]) {
    const { before, after } = change((d) => write(d, f, "changed\n"));
    assert.equal(after, before, f);
  }
});

test("必须不沿用：改任一构建输入（源码、嵌套 .md fixture、package.json），指纹改变", () => {
  for (const f of ["src/a.ts", "tests/visual/fixtures/note.md", "package.json"]) {
    const { before, after } = change((d) => write(d, f, "changed\n"));
    assert.notEqual(after, before, f);
  }
});

test("必须不沿用：新增未登记的顶层目录 / 文件、删除输入、改权限位，指纹改变", () => {
  const cases = [
    (d) => write(d, "design/new.html", "x"),
    (d) => write(d, "CHANGELOG.md", "x"),
    (d) => fs.rmSync(path.join(d, "src/a.ts")),
    (d) => fs.chmodSync(path.join(d, "src/a.ts"), 0o755),
  ];
  for (const [i, mutate] of cases.entries()) {
    const { before, after } = change(mutate);
    assert.notEqual(after, before, `case ${i}`);
  }
});

test("必须不沿用：运行环境（node / OS / 浏览器构建）任一项变了，指纹改变", () => {
  const dir = repo();
  const base = computeFingerprint(dir, ENV);
  for (let i = 0; i < ENV.length; i++) {
    const env = [...ENV];
    env[i] += "-changed";
    assert.notEqual(computeFingerprint(dir, env), base, ENV[i]);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("工作区不干净：排除名单外的未提交改动 / 已暂存 / 未跟踪文件都拒绝计算；排除名单内的不算", () => {
  const dir = repo();
  assert.deepEqual(dirtyInputs(dir), []);
  write(dir, "docs/draft.md", "x");
  write(dir, "README.md", "edited\n");
  assert.deepEqual(dirtyInputs(dir), []);
  write(dir, "src/a.ts", "edited\n");
  assert.deepEqual(dirtyInputs(dir), ["src/a.ts"]);
  git(dir, "add", "src/a.ts");
  assert.deepEqual(dirtyInputs(dir), ["src/a.ts"]);
  write(dir, "src/new.ts", "x");
  assert.deepEqual(dirtyInputs(dir).sort(), ["src/a.ts", "src/new.ts"]);
  const cli = spawnSync("node", [SCRIPT, "compute"], { cwd: dir, encoding: "utf8" });
  assert.equal(cli.status, 3);
  assert.match(cli.stdout, /^DIRTY /);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("记录与查找：只按完整指纹命中；日志复制进记录目录，副本丢了就不命中", () => {
  const dir = repo();
  const file = path.join(dir, "rec", "visual-pass.tsv");
  const log = path.join(dir, "gate.log");
  fs.writeFileSync(log, "GATE PASS visual-regression\n");
  assert.equal(lookup(dir, "abc", file), undefined);
  record(dir, "abc", log, file);
  fs.rmSync(log);
  const hit = lookup(dir, "abc", file);
  const copy = hit?.split("\t")[3];
  assert.ok(copy && copy.startsWith(path.join(dir, "rec", "logs")), hit);
  assert.equal(fs.readFileSync(copy, "utf8"), "GATE PASS visual-regression\n");
  assert.equal(lookup(dir, "ab", file), undefined);
  assert.equal(lookup(dir, "abcd", file), undefined);
  fs.rmSync(copy);
  assert.equal(lookup(dir, "abc", file), undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("环境变量：CI 与非中性的 LUMIR_* 进指纹；端口 / worker 数等中性变量不进", () => {
  const base = environment({ PATH: "/bin" });
  assert.deepEqual(environment({ PATH: "/bin", LUMIR_VISUAL_PORT: "4291", LUMIR_VISUAL_WORKERS: "8", LUMIR_VISUAL_LANES: "0" }), base);
  for (const extra of [{ CI: "1" }, { LUMIR_VISUAL_STRUCTURAL: "1" }, { LUMIR_TRANSITION_FOCUS: "x" }, { LUMIR_FOO_MUTATION: "1" }]) {
    assert.notDeepEqual(environment({ PATH: "/bin", ...extra }), base, JSON.stringify(extra));
  }
});

test("排除名单安全性：构建 / 视觉测试代码面里没有以模块路径或读文件方式取用排除前缀的地方", () => {
  assert.deepEqual(findExcludedConsumers(ROOT), []);
});

test("排除名单安全性（反向必红）：import / readFileSync / new URL 指向排除前缀都会被扫出；注释与合成 vault 路径不算", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-scan-"));
  write(dir, "src/a.ts", [
    'import x from "../src-tauri/gen/schemas/acl.json";',
    'const t = readFileSync("../../docs/specs/x.md", "utf8");',
    'const u = new URL("../../openspec/specs/a.md", import.meta.url);',
    'const r = readFileSync("../../AGENTS.md", "utf8");',
    '// see docs/specs/x.md',
    'const vault = { "docs/guide.md": "# Guide" };',
  ].join("\n"));
  write(dir, "src/b.ts", 'import { y } from "../tools/helper.mjs";\n');
  write(dir, "tools/helper.mjs", 'export const y = readFileSync("../docs/x.md", "utf8");\n');
  write(dir, "tools/unrelated.mjs", 'export const z = readFileSync("../docs/x.md", "utf8");\n');
  const hits = findExcludedConsumers(dir, ["src"]);
  assert.equal(hits.length, 5, hits.join("\n"));
  assert.ok(hits.some((h) => h.startsWith("tools/helper.mjs")), "闭包内经 import 到达的模块要扫");
  assert.ok(!hits.some((h) => h.startsWith("tools/unrelated.mjs")), "闭包外的模块不扫");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("字体目录摘要：增删字体文件会改变摘要", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-fonts-"));
  fs.writeFileSync(path.join(dir, "A.ttf"), "a");
  const before = fontDigest([dir]);
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub", "B.ttf"), "b");
  assert.notEqual(fontDigest([dir]), before);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("pruneLogs：同时超出数量与时限才删除", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-fp-prune-"));
  try {
    const now = Date.now();
    const oldFile = path.join(dir, "old.log");
    const midFile = path.join(dir, "mid.log");
    const new1 = path.join(dir, "new1.log");
    const new2 = path.join(dir, "new2.log");
    for (const f of [oldFile, midFile, new1, new2]) fs.writeFileSync(f, "x");
    fs.utimesSync(oldFile, new Date(now - 40 * 86400e3), new Date(now - 40 * 86400e3));
    fs.utimesSync(midFile, new Date(now - 5 * 86400e3), new Date(now - 5 * 86400e3));
    fs.utimesSync(new1, new Date(now - 2 * 86400e3), new Date(now - 2 * 86400e3));
    fs.utimesSync(new2, new Date(now - 1 * 86400e3), new Date(now - 1 * 86400e3));
    const removed = pruneLogs(dir, { maxFiles: 2, maxAgeMs: 30 * 86400e3, now });
    assert.equal(removed, 1);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["mid.log", "new1.log", "new2.log"]);
    assert.equal(pruneLogs(dir, { maxFiles: 2, maxAgeMs: 1, now }), 1);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["new1.log", "new2.log"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
