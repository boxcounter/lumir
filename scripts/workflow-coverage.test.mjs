// 跑真正的工作流配置，不维护第二份路径白名单。每个输入单独变化时，两个事件都必须选中消费者。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = file => readFileSync(path.join(root, file), "utf8");
const fileOf = name => `.github/workflows/${name}.yml`;

// 这里只接受当前使用的正向路径语法。将来引入否定、顺序或更复杂的 glob 时先补判据。
function triggers(patterns, file) {
  assert.ok(Array.isArray(patterns) && patterns.length > 0, "触发路径不可读或为空");
  return patterns.map(pattern => {
    if (!/^[a-zA-Z0-9_./-]+(?:\/\*\*|\/\*\.mjs)?$/.test(pattern)) throw Error(`未支持的路径语法：${pattern}`);
    if (pattern.endsWith("/**")) return file.startsWith(pattern.slice(0, -2));
    if (pattern.endsWith("/*.mjs")) return path.posix.dirname(file) === pattern.slice(0, -6) && file.endsWith(".mjs");
    return file === pattern;
  }).some(Boolean);
}

function contract(name, inputs, unrelated) {
  const { on } = yaml.load(read(fileOf(name)));
  assert.ok(on.push.branches.includes("master"));
  const missing = [];
  for (const event of ["pull_request", "push"]) {
    const paths = on[event].paths;
    for (const file of new Set([fileOf(name), ...inputs])) {
      if (!triggers(paths, file)) missing.push(`${name} / ${event}: ${file}`);
    }
    for (const file of unrelated) assert.equal(triggers(paths, file), false, `${name} 不应因 ${file} 运行`);
  }
  assert.deepEqual(missing, [], "单独修改时不会触发实际消费者：\n" + missing.join("\n"));
}

test("制品检查覆盖实际调用的脚本、验收适配层、评测题集和生成依据", () => {
  const entry = read("scripts/docs-check.sh");
  const suite = read("scripts/acceptance/check-suite.sh");
  const calls = [...entry.matchAll(/^\s*(?:el)?if (?:! )?(?:node|bash) (?:--test )?(scripts\/[^;\s*]+)(?=\s|;)/gm)].map(m => m[1]);
  const tests = [...suite.matchAll(/\b(scripts\/acceptance\/[^\s]+\.test\.mjs)\b/g)].map(m => m[1]);
  assert.ok(calls.includes("scripts/openspec-links.test.mjs") && calls.includes("scripts/acceptance/check-suite.sh"));
  assert.ok(tests.includes("scripts/acceptance/lib/execute.test.mjs"), "自测入口未读到");
  const sources = [...read("scripts/lumir-sources.mjs").matchAll(/read\(root, "([^"]+)"\)/g)].map(m => m[1]);
  assert.ok(sources.includes("src/keys.ts"));
  // 构建包自测直接读取 Rust 源码；cargo test 并不执行这些 Node 判据。
  const bundleTests = read("scripts/acceptance/build-bundle.test.mjs");
  const bundleSources = [...bundleTests.matchAll(/(?:path\.join\(srcDir, |count\()"([\w/-]+\.rs)"/g)]
    .map(m => `src-tauri/src/${m[1]}`);
  assert.ok(bundleSources.includes("src-tauri/src/main.rs") && bundleSources.includes("src-tauri/src/notify/macos.rs"));
  contract("docs-check", [
    ...calls, ...tests, ...sources, "scripts/docs-check.sh", "scripts/gate.sh", "vite.config.ts",
    "scripts/lumir-sources.mjs", "scripts/skill-eval/lib.mjs", "tests/skill-eval/questions.manual.json",
    "tests/skill-eval/questions.generated.json", "scripts/acceptance/driver/ime-cases.mjs",
    "scripts/acceptance/drivers/example/adapter.mjs", "scripts/acceptance/stubs/example.test.mjs",
    ...bundleSources, "src-tauri/Cargo.toml", "src-tauri/tauri.conf.json", "src/save-all.ts", "package.json", "pnpm-lock.yaml",
    fileOf("rust"), fileOf("perf"),
  ], ["src/editor.ts"]);
});

test("性能构建覆盖 Vite 配置直接导入的验收模块，不扩大到所有场景", () => {
  const imports = [...read("vite.config.ts").matchAll(/from ["']\.\/(scripts\/acceptance\/[^"']+)["']/g)].map(m => {
    const file = [m[1], m[1] + ".ts"].find(p => existsSync(path.join(root, p)));
    assert.ok(file, `构建依赖无法解析：${m[1]}`);
    return file;
  });
  assert.ok(imports.includes("scripts/acceptance/driver/ime-cases.mjs"));
  contract("perf", imports, ["scripts/acceptance/scenarios/other.md", "docs/notes.md"]);
});

test("Rust 检查覆盖主题、文档头、配置以及会话、双链和模拟评测的共享夹具", () => {
  // 真服务评测才读取题集文件，CI 的 mock 使用独立内联题目，但仍复制 vault-fixture。
  contract("rust", ["src/style.css", "src/preview/frontmatter.ts", "docs/specs/config-reference.md",
    "tests/unit/fixtures/session-name-fallback.json", "tests/wikilink-fixtures/cases.json",
    "tests/wikilink-fixtures/vault/example.md", "tests/skill-eval/vault-fixture/example.md"],
    ["src/editor.ts", "docs/notes.md", "tests/skill-eval/questions.generated.json"]);
});

test("快速检查只进入一次制品检查，独立制品检查仍运行一次验收套件", () => {
  const gate = read("scripts/gate.sh");
  const shell = [...gate.matchAll(/^run_gate\s+\S+\s+bash\s+(scripts\/[^\s;]+)/gm)].map(m => m[1]);
  const nested = [...read("scripts/docs-check.sh").matchAll(/^\s*(?:el)?if (?:! )?(?:node|bash) (?:--test )?(scripts\/[^;\s*]+)(?=\s|;)/gm)].map(m => m[1]);
  assert.equal(shell.filter(f => f === "scripts/docs-check.sh").length, 1);
  assert.ok(!shell.includes("scripts/acceptance/check-suite.sh"), "不能绕过制品检查重复运行同一套件");
  assert.equal(nested.filter(f => f === "scripts/acceptance/check-suite.sh").length, 1);
  assert.equal(nested.filter(f => f === "scripts/workflow-coverage.test.mjs").length, 1);
});
