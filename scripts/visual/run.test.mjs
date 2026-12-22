// scripts/visual/run.test.mjs —— scripts/visual/run.sh 的参数处理与 stale-report 自测
// （node:test，零新增依赖；挂在 scripts/gate.sh quick 的 visual-cli-tests）。
//
// 为什么与脚本同址：与 scripts/backlog-check.test.mjs、scripts/openspec-archive.test.mjs 同一惯例——
// 判据是门禁脚本自己的行为，测试与实现放一起、跑法与它们一致 `node --test <file>`。
//
// 纪律（REVIEW.md「断言等价于子串，没有区分度」条）：每条「接受」断言都配一条同型的
// 「必须拒绝」输入——--update-all / --stale-check 的每个位置过滤器都必须是真实 spec 文件；
// 目录 / scenes / . / glob 会选中整库，空格写法的开关值（--project chromium、-g foo）必须按
// Playwright 的解析规则排除。参数层用 LUMIR_VISUAL_PLAN_ONLY=1 只打印将执行的命令：
// 不构建、不起浏览器、不动基线。
//
// 两层判据：参数层钉 plan-only 打印的命令；**执行层**（execPath）把假 pnpm / 假 lsof 放在 PATH
// 前面，记录 run.sh 真实传给 pnpm 的 argv——「打印的命令」与「真跑的命令」是同一语义的两处
// 真源（REVIEW.md「同一语义两处真源，改动只落到一处」条），只钉打印那一份等于防线漏一处。
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RUN_SH = path.join(ROOT, "scripts/visual/run.sh");
const STALE_REPORT = path.join(ROOT, "scripts/visual/stale-report.mjs");
const SPEC = "scenes/m734-settings-panel.spec.ts";
const SMALL_SPEC = "scenes/modeline.spec.ts";

/** 以 plan-only 模式跑 run.sh：只走参数层，不构建、不起服务、不动基线。 */
function plan(args, env = {}) {
  const result = spawnSync("bash", [RUN_SH, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      LUMIR_VISUAL_PLAN_ONLY: "1",
      LUMIR_VISUAL_STRUCTURAL: "0",
      ...env,
    },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * 以**真实执行路径**跑 run.sh：PATH 前面放假 pnpm / 假 lsof。假 pnpm 只记录实参（带跑道名）并
 * 按 PLAYWRIGHT_JSON_OUTPUT_FILE 写一份最小 JSON 报告（跑道段要过 merge-reports --require-tests），
 * 假 lsof 一律报「端口空闲」——不构建、不起服务、不碰任何基线，也不与别人占用的端口撞车。
 */
function execPath(args, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-visual-exec-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const record = path.join(dir, "argv.log");
  const report =
    '{"suites":[{"title":"stub"}],"errors":[],"stats":{"expected":1,"unexpected":0,"flaky":0,"skipped":0,"duration":1,"startTime":"2026-01-01T00:00:00Z"}}';
  const fakePnpm = [
    "#!/usr/bin/env bash",
    "printf 'lane=%s\\t%s\\n' \"${LUMIR_VISUAL_LANE:-none}\" \"$*\" >> \"$LUMIR_VISUAL_FAKE_RECORD\"",
    'if [[ -n "${PLAYWRIGHT_JSON_OUTPUT_FILE:-}" ]]; then',
    `  printf '%s' '${report}' > "$PLAYWRIGHT_JSON_OUTPUT_FILE"`,
    "fi",
    "exit 0",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(bin, "pnpm"), fakePnpm);
  fs.chmodSync(path.join(bin, "pnpm"), 0o755);
  fs.writeFileSync(path.join(bin, "lsof"), "#!/usr/bin/env bash\nexit 1\n");
  fs.chmodSync(path.join(bin, "lsof"), 0o755);
  const result = spawnSync("bash", [RUN_SH, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      LUMIR_VISUAL_SKIP_BUILD: "1",
      LUMIR_VISUAL_STRUCTURAL: "0",
      LUMIR_VISUAL_PORT: "45999",
      LUMIR_VISUAL_FAKE_RECORD: record,
      ...env,
    },
  });
  const argv = fs.existsSync(record) ? fs.readFileSync(record, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, argv };
}

const NONE_FLAG = "--update-snapshots=none";
const OTHER_SNAPSHOT_MODES = ["=all", "=changed", "=missing"];

/** 这条真实 argv 必须钉 none，且不得带任何会写基线的 mode。 */
function assertPinnedNone(line) {
  assert.ok(line.includes(NONE_FLAG), line);
  for (const mode of OTHER_SNAPSHOT_MODES) {
    assert.ok(!line.includes(`--update-snapshots${mode}`), line);
  }
}

// --- 参数处理 ---

test("默认模式：两条跑道先 parallel 后 serial，位置过滤器透传给两段，钉 --update-snapshots=none", () => {
  const result = plan([SPEC]);
  assert.equal(result.status, 0);
  const par = result.stdout.indexOf(
    `[plan] LUMIR_VISUAL_LANE=parallel pnpm --dir tests/visual test --update-snapshots=none --reporter=list,json,html --pass-with-no-tests --output test-results/parallel ${SPEC}`,
  );
  const ser = result.stdout.indexOf(
    `[plan] LUMIR_VISUAL_LANE=serial pnpm --dir tests/visual test --update-snapshots=none --reporter=list,json,html --pass-with-no-tests --output test-results/serial ${SPEC}`,
  );
  const merge = result.stdout.indexOf("[plan] node scripts/visual/merge-reports.mjs --require-tests");
  assert.ok(par >= 0 && ser > par && merge > ser, result.stdout);
  assert.ok(result.stdout.includes("--update-snapshots=none"), result.stdout);
  for (const mode of ["=all", "=changed", "=missing"]) {
    assert.ok(!result.stdout.includes(`--update-snapshots${mode}`), result.stdout);
  }
  // 必须拒绝的同型输入：默认模式不得再出现不带跑道的整库单次调用。
  assert.ok(!result.stdout.includes(`[plan] pnpm --dir tests/visual test ${SPEC}`), result.stdout);
});

test("LUMIR_VISUAL_LANES=0：回到整库单次串行调用（对照读数用），不出现跑道，仍钉 --update-snapshots=none", () => {
  const result = plan([SPEC], { LUMIR_VISUAL_LANES: "0" });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes(`[plan] pnpm --dir tests/visual test --update-snapshots=none ${SPEC}`), result.stdout);
  assert.ok(!result.stdout.includes("LUMIR_VISUAL_LANE="), result.stdout);
});

test("零参 plan([])：退出码 0、stderr 无 unbound variable（空数组在 set -u 下不得报错）", () => {
  const result = plan([]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.stderr.includes("unbound variable"), result.stderr);
});

test("零参 execPath([])：退出码 0、stderr 无 unbound variable、真实 argv 不带空过滤器", () => {
  const result = execPath([]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.stderr.includes("unbound variable"), result.stderr);
  const lines = result.argv.trim().split("\n");
  assert.equal(lines.length, 2, result.argv);
  for (const line of lines) {
    assertPinnedNone(line);
    // 空数组展开不得产出空参数：pnpm 命令尾部不带空过滤器。
    assert.ok(!line.endsWith(" "), line);
  }
});

test("缺省比对钉 --update-snapshots=none；--update 仍是 changed；--update-all 仍是 all", () => {
  const def = plan([SMALL_SPEC]);
  assert.equal(def.status, 0);
  assert.ok(def.stdout.includes("--update-snapshots=none"), def.stdout);
  assert.ok(!def.stdout.includes("--update-snapshots=changed"), def.stdout);
  assert.ok(!def.stdout.includes("--update-snapshots=all"), def.stdout);

  const upd = plan(["--update", SMALL_SPEC]);
  assert.equal(upd.status, 0);
  assert.ok(upd.stdout.includes("--update-snapshots=changed"), upd.stdout);
  assert.ok(!upd.stdout.includes("--update-snapshots=none"), upd.stdout);

  const all = plan(["--update-all", SMALL_SPEC]);
  assert.equal(all.status, 0);
  assert.ok(all.stdout.includes("--update-snapshots=all"), all.stdout);
  assert.ok(!all.stdout.includes("--update-snapshots=none"), all.stdout);
});

// --- 执行路径（真实 argv；plan-only 只钉打印那一份） ---

test("执行路径：缺省两条跑道各带 --update-snapshots=none（假 pnpm 记录的真实 argv）", () => {
  const result = execPath([SMALL_SPEC]);
  assert.equal(result.status, 0, result.stderr);
  const lines = result.argv.trim().split("\n");
  assert.equal(lines.length, 2, result.argv);
  assert.ok(lines[0].startsWith("lane=parallel\t"), result.argv);
  assert.ok(lines[1].startsWith("lane=serial\t"), result.argv);
  assert.ok(lines[0].includes("--output test-results/parallel"), result.argv);
  assert.ok(lines[1].includes("--output test-results/serial"), result.argv);
  for (const line of lines) {
    assertPinnedNone(line);
    assert.ok(line.includes(SMALL_SPEC), line);
  }
});

test("执行路径：LUMIR_VISUAL_LANES=0 + JSON 报告那次调用带 --update-snapshots=none", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-visual-exec-json-"));
  const report = path.join(dir, "report.json");
  const result = execPath([SMALL_SPEC], { LUMIR_VISUAL_LANES: "0", LUMIR_VISUAL_JSON_REPORT: report });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.argv.trim().split("\n");
  assert.equal(lines.length, 1, result.argv);
  assert.ok(lines[0].startsWith("lane=none\t"), result.argv);
  assert.ok(lines[0].includes("--reporter=list,json"), result.argv);
  assertPinnedNone(lines[0]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("执行路径：LUMIR_VISUAL_LANES=0 无 JSON 报告那次调用带 --update-snapshots=none", () => {
  const result = execPath([SMALL_SPEC], { LUMIR_VISUAL_LANES: "0" });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.argv.trim().split("\n");
  assert.equal(lines.length, 1, result.argv);
  assert.ok(lines[0].startsWith("lane=none\t"), result.argv);
  assert.ok(!lines[0].includes("--reporter"), result.argv);
  assertPinnedNone(lines[0]);
});

test("缺省模式：不接受 --update-snapshots / -u 覆盖（后置开关会盖掉前置 =none），且不启动 Playwright", () => {
  for (const args of [
    ["--update-snapshots=all", SMALL_SPEC],
    ["--update-snapshots", "changed", SMALL_SPEC],
    ["-u", "all", SMALL_SPEC],
    // 短选项粘连写法：Playwright 实测接受 -uall / -umissing。
    ["-uall", SMALL_SPEC],
    ["-umissing", SMALL_SPEC],
    ["-u=all", SMALL_SPEC],
  ]) {
    const result = plan(args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.ok(result.stderr.includes("缺省比对模式不写基线"), `${args.join(" ")}: ${result.stderr}`);
  }
  // 拒绝发生在执行之前：真实执行路径上一次 pnpm 都不许调。
  const blocked = execPath(["--update-snapshots=all", SMALL_SPEC]);
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.equal(blocked.argv, "", blocked.argv);
});

test("merge-reports：两段报告拼接 suites、计数相加；缺一段报告退出码 1 且留顶层 error", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-merge-"));
  const a = path.join(dir, "a.json");
  const b = path.join(dir, "b.json");
  const out = path.join(dir, "out.json");
  fs.writeFileSync(a, JSON.stringify({ suites: [{ title: "a" }], errors: [], stats: { expected: 2, unexpected: 1, flaky: 0, skipped: 0, duration: 10, startTime: "2026-12-13T02:00:00Z" } }));
  fs.writeFileSync(b, JSON.stringify({ suites: [{ title: "b" }], errors: [], stats: { expected: 3, unexpected: 0, flaky: 1, skipped: 2, duration: 5, startTime: "2026-12-13T01:00:00Z" } }));
  const merge = path.join(ROOT, "scripts/visual/merge-reports.mjs");
  const ok = spawnSync("node", [merge, out, a, b], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  const merged = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.deepEqual(merged.suites.map((s) => s.title), ["a", "b"]);
  assert.equal(merged.stats.expected, 5);
  assert.equal(merged.stats.unexpected, 1);
  assert.equal(merged.stats.flaky, 1);
  assert.equal(merged.stats.skipped, 2);
  assert.equal(merged.stats.duration, 15);
  assert.equal(merged.stats.startTime, "2026-12-13T01:00:00Z");

  const missing = spawnSync("node", [merge, out, a, path.join(dir, "nope.json")], { encoding: "utf8" });
  assert.equal(missing.status, 1);
  const partial = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.ok(partial.errors.some((e) => e.message.includes("nope.json")), JSON.stringify(partial.errors));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("merge-reports --require-tests：两段合计 0 条用例退出码 3；任一段有用例（含 skipped）即 0", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-merge-"));
  const empty = { suites: [], errors: [], stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 0, duration: 1 } };
  const one = { suites: [{ title: "x" }], errors: [], stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 1, duration: 1 } };
  const a = path.join(dir, "a.json");
  const b = path.join(dir, "b.json");
  const c = path.join(dir, "c.json");
  const out = path.join(dir, "out.json");
  fs.writeFileSync(a, JSON.stringify(empty));
  fs.writeFileSync(b, JSON.stringify(empty));
  fs.writeFileSync(c, JSON.stringify(one));
  const merge = path.join(ROOT, "scripts/visual/merge-reports.mjs");
  const zero = spawnSync("node", [merge, "--require-tests", out, a, b], { encoding: "utf8" });
  assert.equal(zero.status, 3, zero.stderr);
  assert.match(zero.stderr, /0 条用例/);
  const some = spawnSync("node", [merge, "--require-tests", out, a, c], { encoding: "utf8" });
  assert.equal(some.status, 0, some.stderr);
  // 不带开关时零用例照旧 0（只合并，不判定）。
  const plain = spawnSync("node", [merge, out, a, b], { encoding: "utf8" });
  assert.equal(plain.status, 0, plain.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("--update：钉死 changed 语义，且不要求过滤器（既有行为不变）", () => {
  const result = plan(["--update"]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes("--update-snapshots=changed"), result.stdout);

  const filtered = plan(["--update", SPEC]);
  assert.equal(filtered.status, 0);
  assert.ok(filtered.stdout.includes("--update-snapshots=changed"), filtered.stdout);
  assert.ok(filtered.stdout.includes(SPEC), filtered.stdout);
});

test("--update-all：无位置过滤器 ⇒ 拒绝（防整库 all 刷新）", () => {
  const result = plan(["--update-all"]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("--update-all 必须带至少一个 spec 过滤器"), result.stderr);
});

test("--update-all：只有 = 写法的开关值 ⇒ 拒绝，开关不算 spec 过滤器", () => {
  const result = plan(["--update-all", "--project=chromium"]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("必须带至少一个 spec 过滤器"), result.stderr);
});

test("--update-all：空格写法的开关值不算过滤器（--project chromium / -g foo / --grep foo / --workers 1）", () => {
  for (const args of [
    ["--project", "chromium"],
    ["-g", "foo"],
    ["--grep", "foo"],
    ["--workers", "1"],
  ]) {
    const result = plan(["--update-all", ...args]);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.ok(result.stderr.includes("必须带至少一个 spec 过滤器"), `${args.join(" ")}: ${result.stderr}`);
  }
});

test("--update-all：目录 / scenes / scenes/ / . / glob 作过滤器 ⇒ 拒绝", () => {
  for (const filter of ["scenes", "scenes/", ".", "scenes/*.spec.ts", "tests/visual/scenes", "**/*.spec.ts"]) {
    const result = plan(["--update-all", filter]);
    assert.equal(result.status, 1, filter);
    assert.ok(result.stderr.includes(filter), `${filter}: ${result.stderr}`);
  }
});

test("--update-all：真实存在的 spec（含 :行号 / 仓库根相对 / 绝对路径）⇒ 放行", () => {
  const filters = [SPEC, SMALL_SPEC, `${SMALL_SPEC}:19`, `tests/visual/${SMALL_SPEC}`, `./${SMALL_SPEC}`, path.join(ROOT, "tests/visual", SMALL_SPEC)];
  for (const filter of filters) {
    const result = plan(["--update-all", filter]);
    assert.equal(result.status, 0, filter);
    assert.ok(result.stdout.includes("--update-snapshots=all"), filter);
    assert.ok(result.stdout.includes(filter), `${filter}: ${result.stdout}`);
  }
});

test("--update-all：带取值的开关与 spec 混排（--grep modeline <spec>）⇒ 放行", () => {
  const result = plan(["--update-all", "--project=chromium", "--grep", "modeline", SMALL_SPEC]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes("--update-snapshots=all"), result.stdout);
  assert.ok(result.stdout.includes(SMALL_SPEC), result.stdout);
});

test("--update-all：--project 变参会吞掉后面的 spec（Playwright 同口径）⇒ 拒绝", () => {
  const result = plan(["--update-all", "--project", "chromium", SMALL_SPEC]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("必须带至少一个 spec 过滤器"), result.stderr);
});

test("--update-all 在结构模式下拒绝（像素断言不执行，会静默空跑）", () => {
  const result = plan(["--update-all", SPEC], { LUMIR_VISUAL_STRUCTURAL: "1" });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("LUMIR_VISUAL_STRUCTURAL=1"), result.stderr);
  assert.ok(result.stderr.includes("--update-all"), result.stderr);
});

test("--stale-check：无位置过滤器 / 空格开关值 ⇒ 拒绝；目录同样拒绝", () => {
  for (const args of [[], ["--project", "chromium"]]) {
    const result = plan(["--stale-check", ...args]);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.ok(result.stderr.includes("必须带至少一个 spec 过滤器"), result.stderr);
  }
  const directory = plan(["--stale-check", "scenes"]);
  assert.equal(directory.status, 1);
  assert.ok(directory.stderr.includes("  scenes"), directory.stderr);
});

test("--stale-check <spec>：零容差 + --update-snapshots=none + JSON 报告（只读）", () => {
  const result = plan(["--stale-check", SMALL_SPEC]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes("LUMIR_VISUAL_EXACT=1"), result.stdout);
  assert.ok(result.stdout.includes("--update-snapshots=none"), result.stdout);
  assert.ok(result.stdout.includes("--reporter=list,json"), result.stdout);
  assert.ok(result.stdout.includes(SMALL_SPEC), result.stdout);
  for (const mode of ["=all", "=changed", "=missing"]) {
    assert.ok(!result.stdout.includes(`--update-snapshots${mode}`), result.stdout);
  }
});

test("--stale-check：不接受 --update-snapshots / -u 覆盖（否则缺失基线会被写出）", () => {
  for (const args of [
    ["--update-snapshots=all", SMALL_SPEC],
    ["--update-snapshots", "changed", SMALL_SPEC],
    ["-u", "all", SMALL_SPEC],
    // 短选项粘连写法：Playwright 实测接受 -uall / -umissing。
    ["-uall", SMALL_SPEC],
    ["-umissing", SMALL_SPEC],
    ["-u=all", SMALL_SPEC],
  ]) {
    const result = plan(["--stale-check", ...args]);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.ok(result.stderr.includes("只读检查"), result.stderr);
  }
});

test("--stale-check 在结构模式下拒绝（像素断言没执行 = 什么都没比对）", () => {
  const result = plan(["--stale-check", SPEC], { LUMIR_VISUAL_STRUCTURAL: "1" });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("LUMIR_VISUAL_STRUCTURAL=1"), result.stderr);
  assert.ok(result.stderr.includes("--stale-check"), result.stderr);
});

test("--update 在结构模式下拒绝（既有防线不变）", () => {
  const result = plan(["--update"], { LUMIR_VISUAL_STRUCTURAL: "1" });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("LUMIR_VISUAL_STRUCTURAL=1"), result.stderr);
});

test("非 stale-check 模式清掉外部残留的 LUMIR_VISUAL_EXACT（防意外的全库零容差）", () => {
  for (const args of [[], ["--update"], ["--update-all"]]) {
    const result = plan([...args, SMALL_SPEC], { LUMIR_VISUAL_EXACT: "1" });
    assert.equal(result.status, 0, JSON.stringify(args));
    assert.ok(result.stdout.includes("[plan] LUMIR_VISUAL_EXACT=0"), `${args.join(" ")}: ${result.stdout}`);
  }
});

// --- stale-report 输出整理 ---

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "lumir-stale-report-"));

function runStaleReport(report) {
  const dir = tempDir();
  const file = path.join(dir, "report.json");
  fs.writeFileSync(file, typeof report === "string" ? report : JSON.stringify(report));
  const result = spawnSync(process.execPath, [STALE_REPORT, file], { cwd: ROOT, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const expectedPath = (name) => path.join(ROOT, "tests/visual/baselines/m734-settings-panel.spec.ts-snapshots", name);

test("stale-report：过期 / 缺失 / 非像素失败分三组列出，不列 actual / diff / 通过项", () => {
  const result = runStaleReport({
    suites: [
      {
        title: "chromium",
        specs: [
          {
            title: "stale shot",
            ok: false,
            tests: [
              {
                results: [
                  {
                    attachments: [
                      { name: "01-configured-chromium-darwin-expected.png", path: expectedPath("01-configured-chromium-darwin.png") },
                      { name: "01-configured-chromium-darwin-actual.png", path: "/tmp/lumir-x/01-configured-chromium-darwin-actual.png" },
                      { name: "01-configured-chromium-darwin-diff.png", path: "/tmp/lumir-x/01-configured-chromium-darwin-diff.png" },
                    ],
                  },
                ],
              },
            ],
          },
          {
            // --update-snapshots=none 下缺失基线不出 expected 附件，只有错误文本。
            title: "missing shot",
            ok: false,
            file: "scenes/missing.spec.ts",
            line: 42,
            tests: [
              {
                results: [
                  {
                    error: { message: `Error: expect(page).toHaveScreenshot(expected) failed\n\nA snapshot doesn't exist at ${expectedPath("99-new-chromium-darwin.png")}.` },
                    attachments: [{ name: "99-new-chromium-darwin-actual.png", path: "/tmp/lumir-x/99-new-chromium-darwin-actual.png" }],
                  },
                ],
              },
            ],
          },
          {
            title: "structural shot",
            ok: false,
            file: "scenes/structural.spec.ts",
            line: 7,
            tests: [{ results: [{ error: { message: "expect(locator).toHaveCount failed" } }] }],
          },
          {
            title: "passing shot",
            ok: true,
            tests: [
              {
                results: [
                  {
                    attachments: [
                      { name: "04-empty-chromium-darwin-expected.png", path: expectedPath("04-empty-chromium-darwin.png") },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        // 嵌套 suite（describe 层）也要被递归收集。
        title: "describe",
        suites: [
          {
            title: "nested",
            specs: [
              {
                title: "nested stale",
                ok: false,
                tests: [
                  {
                    results: [
                      { attachments: [{ name: "03-eink-chromium-darwin-expected.png", path: expectedPath("03-eink-chromium-darwin.png") }] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes("tests/visual/baselines/m734-settings-panel.spec.ts-snapshots/01-configured-chromium-darwin.png"), result.stdout);
  assert.ok(result.stdout.includes("tests/visual/baselines/m734-settings-panel.spec.ts-snapshots/03-eink-chromium-darwin.png"), result.stdout);
  assert.ok(result.stdout.includes("入库基线缺失"), result.stdout);
  assert.ok(result.stdout.includes("tests/visual/baselines/m734-settings-panel.spec.ts-snapshots/99-new-chromium-darwin.png"), result.stdout);
  assert.ok(result.stdout.includes("不是像素基线差异"), result.stdout);
  assert.ok(result.stdout.includes("scenes/structural.spec.ts:7 › structural shot"), result.stdout);
  assert.ok(!result.stdout.includes("04-empty-chromium-darwin.png"), result.stdout);
  assert.ok(!result.stdout.includes("-actual.png"), result.stdout);
  assert.ok(!result.stdout.includes("-diff.png"), result.stdout);
});

test("stale-report：报告里没有任何命中时明说，不冒充「无过期」的空清单", () => {
  const result = runStaleReport({ suites: [{ title: "chromium", specs: [{ title: "x", ok: true, tests: [] }] }] });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes("未命中任何过期或缺失基线"), result.stdout);
});

test("stale-report：报告缺失 / 非法 ⇒ 打说明但不改 run.sh 的退出码", () => {
  const result = runStaleReport("{ not json");
  assert.equal(result.status, 0);
  assert.ok(result.stderr.includes("读不到 Playwright JSON 报告"), result.stderr);
});
