// scripts/visual/mutation-check.test.mjs —— scripts/visual/mutation-check.sh 的退出码约定自测
// （node:test，零新增依赖；挂在 scripts/gate.sh quick 的 mutation-check-tests）。
//
// 约定（脚本头部）：0 = 变异没抓到；1 = 日志里有真实测试失败（抓到）；3 = runner 退出非零但
// 日志里没有真实失败行（runner 出错，读数无效）；2 / 64 = 脚本自身中止 / 参数拒绝。
//
// 背景：--unit 曾把单测跑在 `node ... | grep | head` 里，runner 的非零退出码被吞掉，单测明明
// `ℹ fail 2` 脚本却 exit 0（反向必红假绿）；评审 r1 又指出两个同族方向：--spec 的展示管道
// head 提前退出会让绿的 run.sh 吃 SIGPIPE 得 141 被当成「抓到」；runner 因非测试原因非零也被
// 当成「抓到」。本自测在临时 git 仓库里用合成 fixture 锁住以下读数（--no-build，不碰本仓源码）：
//   1. --unit 变异让单测失败 → 1；变异后仍全绿 → 0（「变异没抓到」）；
//   2. 同时 --unit / --spec：后一个绿 runner 不覆盖前一个红；
//   3. --spec 假 runner 输出 Playwright 风格 `  2 failed` 且 exit 1 → 1；
//   4. 单测文件不存在 / 单测文件 import 失败（N 全部是加载失败）→ 3（不是「抓到」）；
//   5. 混合文件：一个加载失败 + 真实断言失败 → 1（`ℹ fail 6` 不被一个 `'test failed'` 吞成 3）；
//   6. 绿的假视觉 runner 输出 >40 条匹配行 → 0（head 提前退出不能经 SIGPIPE 变成 141「抓到」）；
//   7. 假 runner 非零但没有失败 summary 行（含 runner 自己 exit 2，不与脚本中止码 2 相撞）→ 3；
//   8. 测试输出行以 `2 failed …` 开头（不是 Playwright summary 行）不得读作 1 → 0；
//   9. --unit 的 glob 不匹配任何文件 / 文件存在但 0 条测试（`ℹ tests 0`，node exit 0）→ 3（读数无效）；
//   全部跑法都核对源码恢复：恢复行未恢复文件数 0、工作区干净、源文件回到原文。
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT = path.join(ROOT, "scripts/visual/mutation-check.sh");

const ORIGINAL = 'export const value = 1;\nexport const marker = "before";\n';
const RED_MUTATION = 'export const value = 2;\nexport const marker = "before";\n';
const GREEN_MUTATION = 'export const value = 1;\nexport const marker = "after";\n';
const UNIT_TEST = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  'import { value } from "../../src/subject.mjs";',
  'test("subject value", () => { assert.equal(value, 1); });',
  "",
].join("\n");

function git(dir, ...args) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} 失败：${r.stderr}`);
  return r.stdout;
}

function makeRepo(extraFiles = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-mutation-check-"));
  const write = (rel, content) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  };
  write("scripts/visual/mutation-check.sh", fs.readFileSync(SCRIPT, "utf8"));
  write("src/subject.mjs", ORIGINAL);
  write("tests/unit/register.mjs", "// 合成 fixture：没有要挂的解析钩子\n");
  write("tests/unit/subject.test.mjs", UNIT_TEST);
  for (const [rel, content] of Object.entries(extraFiles)) write(rel, content);
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

function shq(text) {
  return "'" + text.replaceAll("'", "'\\''") + "'";
}

/** 在临时仓库里跑一次 mutation-check（--no-build；默认 --unit tests/unit/subject.test.mjs）。 */
function runCase(label, mutation, extra = {}) {
  const dir = makeRepo(extra.files ?? {});
  // runner 日志放临时仓库外（真实调用默认落 /tmp）；日志文件不得把工作区弄脏。
  const logdir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-mutation-logs-"));
  // 自测本身跑在 node --test 的子进程里；NODE_TEST_CONTEXT 会让嵌套的 node --test 直接跳过运行
  // （警告 "run() is being called recursively within a test file"），这里清掉，模拟真实 shell 独立调用。
  const env = { ...process.env, MUTATION_LOG_DIR: logdir };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_WORKER_ID;
  try {
    const r = spawnSync(
      "bash",
      [
        path.join(dir, "scripts/visual/mutation-check.sh"),
        "--label", label,
        "--files", "src/subject.mjs",
        "--apply", `printf %s ${shq(mutation)} > src/subject.mjs`,
        "--unit", extra.unit ?? "tests/unit/subject.test.mjs",
        "--no-build",
        ...(extra.args ?? []),
      ],
      { cwd: dir, encoding: "utf8", env },
    );
    return {
      status: r.status,
      out: `${r.stdout ?? ""}${r.stderr ?? ""}`,
      dirty: git(dir, "status", "--porcelain"),
      subject: fs.readFileSync(path.join(dir, "src/subject.mjs"), "utf8"),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(logdir, { recursive: true, force: true });
  }
}

function assertRestored(r, out) {
  assert.match(r.out, /未恢复的文件数：0/, `恢复行必须报 0 个未恢复文件：\n${out}`);
  assert.equal(r.dirty, "", "跑完必须回到干净工作区");
  assert.equal(r.subject, ORIGINAL, "源码必须恢复到变异前原文");
}

test("--unit：变异让单测失败 → exit 1（runner 状态不被 grep/head 管道吞掉）", () => {
  const r = runCase("unit-red", RED_MUTATION);
  assert.match(r.out, /ℹ pass 0\b/, `单测必须真的失败：\n${r.out}`);
  assert.match(r.out, /ℹ fail 1\b/, `单测必须真的失败：\n${r.out}`);
  assert.equal(r.status, 1, `单测失败时 mutation-check 必须 exit 1（实际 ${r.status}）：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--unit：变异后单测仍全绿时 exit 0（「变异没抓到」），照常恢复", () => {
  const r = runCase("unit-green", GREEN_MUTATION);
  assert.match(r.out, /ℹ pass 1\b/, `单测必须真的跑过：\n${r.out}`);
  assert.match(r.out, /ℹ fail 0\b/, `单测必须真的全绿：\n${r.out}`);
  assert.equal(r.status, 0, `变异没被抓到时应 exit 0（实际 ${r.status}）：\n${r.out}`);
  assertRestored(r, r.out);
});

const GREEN_VISUAL_RUNNER = "#!/usr/bin/env bash\necho \"2 passed\"\nexit 0\n";
const PLAYWRIGHT_FAILED_RUNNER = [
  "#!/usr/bin/env bash",
  'echo "  ✓ alpha"',
  'echo "  ✘ beta"',
  'echo "  2 failed"',
  'echo "  3 passed (4.2s)"',
  "exit 1",
  "",
].join("\n");
// 输出必须超过管道缓冲（head 提前退出后 runner 再写就会吃到 SIGPIPE）：5000 行 × 约 160 字节。
const MANY_LINES_GREEN_RUNNER = [
  "#!/usr/bin/env bash",
  'padding="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"',
  'for i in $(seq 1 5000); do echo "  ✓ case $i $padding"; done',
  'echo "  5000 passed (4.2s)"',
  "exit 0",
  "",
].join("\n");
const CRASHING_VISUAL_RUNNER = "#!/usr/bin/env bash\necho \"Error: No tests found.\"\nexit 2\n";
// 测试输出（不是 Playwright summary 行）：以 `2 failed …` 开头但行尾还有文字，不得判成抓到。
const FAILED_TEXT_VISUAL_RUNNER = [
  "#!/usr/bin/env bash",
  'echo "2 failed attempts before retry succeeded"',
  'echo "  2 passed (1.0s)"',
  "exit 0",
  "",
].join("\n");

test("--unit + --spec：单测红、假视觉 runner 绿时仍须 exit 1（后一个 runner 不能覆盖前一个失败）", () => {
  const r = runCase("unit-red-spec-green", RED_MUTATION, {
    files: { "scripts/visual/run.sh": GREEN_VISUAL_RUNNER },
    args: ["--spec", "scenes/fake.spec.ts"],
  });
  assert.match(r.out, /ℹ fail 1\b/, `单测必须真的失败：\n${r.out}`);
  assert.match(r.out, /2 passed/, `假视觉 runner 必须真的跑到且绿：\n${r.out}`);
  assert.equal(r.status, 1, `单测失败不能被后一个绿的视觉 runner 覆盖（实际 ${r.status}）：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--spec：Playwright 风格假 runner 输出 `  2 failed` 且 exit 1 → exit 1", () => {
  const r = runCase("unit-green-spec-failed", GREEN_MUTATION, {
    files: { "scripts/visual/run.sh": PLAYWRIGHT_FAILED_RUNNER },
    args: ["--spec", "scenes/fake.spec.ts"],
  });
  assert.match(r.out, /ℹ fail 0\b/, `单测必须真的全绿：\n${r.out}`);
  assert.match(r.out, /2 failed/, `假视觉 runner 必须真的判红：\n${r.out}`);
  assert.equal(r.status, 1, `真实失败行必须判为抓到变异 exit 1（实际 ${r.status}）：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--spec：测试输出行以 `2 failed …` 开头（不是 summary 行）→ exit 0，不得读作 1", () => {
  const r = runCase("spec-stdout-failed-text", GREEN_MUTATION, {
    files: { "scripts/visual/run.sh": FAILED_TEXT_VISUAL_RUNNER },
    args: ["--spec", "scenes/fake.spec.ts"],
  });
  assert.match(r.out, /2 failed attempts/, `假视觉 runner 的测试输出必须被展示：\n${r.out}`);
  assert.equal(r.status, 0, `只有 summary 行才能读作抓到；输出行不得被读作 1（实际 ${r.status}）：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--spec：绿的假视觉 runner 输出 >40 条匹配行 → exit 0（head 提前退出不得经 SIGPIPE 变 141）", () => {
  const r = runCase("spec-green-many-lines", GREEN_MUTATION, {
    files: { "scripts/visual/run.sh": MANY_LINES_GREEN_RUNNER },
    args: ["--spec", "scenes/fake.spec.ts"],
  });
  assert.match(r.out, /✓ case 1/, `假视觉 runner 的输出必须被展示：\n${r.out}`);
  assert.equal(r.status, 0, `绿的 runner 输出超过 head 行数也必须 exit 0（实际 ${r.status}）：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--spec：假 runner exit 2 但日志没有失败行 → exit 3（runner 出错，读数无效，不与脚本中止码 2 相撞）", () => {
  const r = runCase("spec-runner-crash", GREEN_MUTATION, {
    files: { "scripts/visual/run.sh": CRASHING_VISUAL_RUNNER },
    args: ["--spec", "scenes/fake.spec.ts"],
  });
  assert.equal(r.status, 3, `runner 非零但无失败行必须 exit 3（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /runner 出错/, `runner 出错必须打诊断：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--unit：单测文件不存在 → exit 3（runner 出错，不是「抓到」）", () => {
  const r = runCase("unit-missing-file", RED_MUTATION, { unit: "tests/unit/does-not-exist.test.mjs" });
  assert.equal(r.status, 3, `单测文件不存在必须 exit 3（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /runner 出错/, `runner 出错必须打诊断：\n${r.out}`);
  assertRestored(r, r.out);
});

const BROKEN_IMPORT_TEST = 'import { nope } from "./missing-module.mjs";\n';

test("--unit：单测文件 import 失败（node:test 记为 fail，但不是真实测试失败）→ exit 3", () => {
  const r = runCase("unit-import-error", RED_MUTATION, {
    files: { "tests/unit/broken-import.test.mjs": BROKEN_IMPORT_TEST },
    unit: "tests/unit/broken-import.test.mjs",
  });
  assert.equal(r.status, 3, `测试文件加载失败必须 exit 3（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /runner 出错/, `runner 出错必须打诊断：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--unit：混合文件（一个加载失败 + 真实断言失败）→ exit 1（真实抓到不被吞成无效 3）", () => {
  const r = runCase("unit-mixed-load-and-assert", RED_MUTATION, {
    files: { "tests/unit/broken-import.test.mjs": BROKEN_IMPORT_TEST },
    unit: "tests/unit/*.test.mjs",
  });
  assert.match(r.out, /ℹ fail 2\b/, `混合文件必须是一个加载失败 + 一个断言失败（fail 2）：\n${r.out}`);
  assert.equal(r.status, 1, `混合文件有真实断言失败必须 exit 1（实际 ${r.status}）：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--unit：全部为加载失败（两个坏文件）→ exit 3", () => {
  const r = runCase("unit-all-load-failures", RED_MUTATION, {
    files: {
      "tests/unit/broken-a.test.mjs": 'import { nope } from "./missing-a.mjs";\n',
      "tests/unit/broken-b.test.mjs": 'import { nope } from "./missing-b.mjs";\n',
    },
    unit: "tests/unit/broken-*.test.mjs",
  });
  assert.match(r.out, /ℹ fail 2\b/, `两个坏文件必须都计入 fail（fail 2）：\n${r.out}`);
  assert.equal(r.status, 3, `全部是加载失败必须 exit 3（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /runner 出错/, `runner 出错必须打诊断：\n${r.out}`);
  assertRestored(r, r.out);
});

const ZERO_TESTS_FILE = [
  'import { describe } from "node:test";',
  'describe("empty", () => {});',
  "",
].join("\n");

test("--unit：glob 不匹配任何文件（`ℹ tests 0`，node exit 0）→ exit 3（读数无效）", () => {
  const r = runCase("unit-glob-no-match", RED_MUTATION, { unit: "tests/unit/no-such-*.test.mjs" });
  assert.equal(r.status, 3, `匹配不到任何测试文件必须 exit 3（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /runner 出错/, `runner 出错必须打诊断：\n${r.out}`);
  assertRestored(r, r.out);
});

test("--unit：文件存在但 0 条测试（`ℹ tests 0`，node exit 0）→ exit 3（读数无效）", () => {
  const r = runCase("unit-zero-tests", RED_MUTATION, {
    files: { "tests/unit/zero-tests.test.mjs": ZERO_TESTS_FILE },
    unit: "tests/unit/zero-tests.test.mjs",
  });
  assert.equal(r.status, 3, `0 条测试必须 exit 3（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /runner 出错/, `runner 出错必须打诊断：\n${r.out}`);
  assertRestored(r, r.out);
});
