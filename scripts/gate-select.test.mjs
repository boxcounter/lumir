// scripts/gate-select.test.mjs — quick 档按读入文件触发的反向必红自测（行动清单 1.1）。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GATE_INPUTS, matchInputs } from "./gate-select.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "gate-select.mjs");

test("反向必红：每个门禁项的任一读入文件单独改动都必须触发，无关文件必须跳过", () => {
  const unrelated = ["README.md", "docs/adr/0020-example.md", "openspec/specs/foo/spec.md"];
  for (const [gate, rules] of Object.entries(GATE_INPUTS)) {
    assert.deepEqual(matchInputs(gate, unrelated), [], `${gate} 不得被无关文档触发`);
    for (const rule of rules) {
      const sample = rule.endsWith("/") ? `${rule}sample.ts` : rule;
      const hits = matchInputs(gate, [sample]);
      assert.deepEqual(hits, [sample], `${gate} 改动单个读入面 ${sample} 时必须触发`);
    }
  }
});

test("关键跨目录读入面：改 vite.config.ts 必触发 visual-fingerprint 与 acceptance-self-test，改 perf.yml 必触发 perf-fixture-tests", () => {
  assert.equal(matchInputs("visual-fingerprint-tests", ["vite.config.ts"]).length, 1);
  assert.equal(matchInputs("acceptance-self-test", ["vite.config.ts"]).length, 1);
  for (const file of ["modeline.spec.ts", "m734-settings-panel.spec.ts"]) {
    const input = `tests/visual/scenes/${file}`;
    assert.deepEqual(matchInputs("visual-cli-tests", [input]), [input]);
  }
  assert.equal(matchInputs("perf-fixture-tests", [".github/workflows/perf.yml"]).length, 1);
  assert.equal(matchInputs("perf-fixture-tests", ["scripts/gate.sh"]).length, 1);
  assert.equal(matchInputs("acceptance-self-test", ["src/save-all.ts"]).length, 1);
  for (const path of ["src/keys.ts", "src-tauri/src/notify/macos.rs", "src/copy-data.ts"]) {
    assert.deepEqual(matchInputs("acceptance-self-test", [path]), [path]);
  }
  assert.equal(matchInputs("visual-fingerprint-tests", ["scripts/acceptance/vite-probes.ts"]).length, 1);
  assert.equal(matchInputs("skill-eval-mock", ["src-tauri/src/harness.rs"]).length, 1);
});

test("真实临时 git 仓库：仅改工作区单个读入文件触发（exit 0），仅改无关文件跳过（exit 1），GATE_FORCE_ALL=1 强制触发", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-gate-select-"));
  try {
    const git = (args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git(["init", "-b", "master"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);
    fs.mkdirSync(path.join(dir, "scripts/perf"), { recursive: true });
    fs.writeFileSync(path.join(dir, "README.md"), "init\n");
    fs.writeFileSync(path.join(dir, "scripts/perf/memory.mjs"), "// ok\n");
    git(["add", "."]);
    git(["commit", "-m", "init"]);
    git(["commit", "--allow-empty", "-m", "unchanged base"]);
    git(["checkout", "-b", "feat"]);

    const cleanEnv = { ...process.env };
    delete cleanEnv.GATE_FORCE_ALL;
    delete cleanEnv.GATE_BASE_REF;

    // 只改无关文档 → SKIP (exit 1)
    fs.writeFileSync(path.join(dir, "README.md"), "doc change\n");
    const skip = spawnSync("node", [SCRIPT, "should-run", "perf-fixture-tests"], { cwd: dir, encoding: "utf8", env: cleanEnv });
    assert.equal(skip.status, 1, skip.stdout + skip.stderr);
    assert.match(skip.stdout, /^SKIP /);

    // GATE_FORCE_ALL=1 → RUN (exit 0)
    const force = spawnSync("node", [SCRIPT, "should-run", "perf-fixture-tests"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, GATE_FORCE_ALL: "1" },
    });
    assert.equal(force.status, 0, force.stdout + force.stderr);
    assert.match(force.stdout, /^RUN /);

    // 改一个读入文件 → RUN (exit 0)
    fs.writeFileSync(path.join(dir, "scripts/perf/memory.mjs"), "// touched\n");
    const run = spawnSync("node", [SCRIPT, "should-run", "perf-fixture-tests"], { cwd: dir, encoding: "utf8", env: cleanEnv });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /^RUN /);
    git(["restore", "."]);
    git(["mv", "scripts/perf/memory.mjs", "moved.mjs"]);
    git(["commit", "-m", "move input out"]);
    const moved = spawnSync("node", [SCRIPT, "should-run", "perf-fixture-tests"], { cwd: dir, encoding: "utf8", env: cleanEnv });
    assert.equal(moved.status, 0, moved.stdout + moved.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("只改文档：门禁保留安全组，选择器异常则回退全跑", () => {
  const gate = fs.readFileSync(new URL("./gate.sh", import.meta.url), "utf8");
  const body = gate.slice(gate.indexOf("run_gate_if_changed()"), gate.indexOf("# EXIT:"));
  const probe = (code, text) => spawnSync("bash", ["-c", [
    "set -u; tier=quick; GATE_FORCE_ALL=0",
    `node() { echo ${text}; return ${code}; }`,
    'run_gate() { echo "RUN $*"; }; skip_gate() { echo "SKIP $1"; }',
    body,
    'for item in perf-fixture-tests acceptance-self-test skill-eval-mock; do run_gate_if_changed "$item" full; done',
  ].join("\n")], { encoding: "utf8" });
  const selected = probe(1, "SKIP docs");
  assert.equal(selected.status, 0, selected.stderr);
  for (const input of ["perf/isolation.test.mjs", "check-suite.sh --safety-only", "startup_assertion_rejects_real_config_locations_and_accepts_tmp_copy"]) {
    assert.ok(selected.stdout.includes(input), input);
  }
  for (const result of [probe(1, "error"), probe(2, "SKIP docs"), probe(0, "RUN changed")]) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.match(/^RUN .* full$/gm)?.length, 3);
  }
});

test("常驻保护组执行真实入口的退出、输入、投递和路径守卫", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "safety-list-"));
  try {
    fs.writeFileSync(path.join(dir, "node"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
    const run = spawnSync("bash", [path.join(path.dirname(SCRIPT), "acceptance/check-suite.sh"), "--safety-only"], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const files = run.stdout.split("\n").map(p => path.basename(p));
    for (const name of ["desktop-check", "delivery", "cu", "preflight-order", "installed-app", "relay-guard", "relay-host", "relay-bin", "execute", "ime-driver"]) {
      assert.ok(files.includes(`${name}.test.mjs`), name);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
