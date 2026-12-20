// scripts/visual/mutation-check.test.mjs —— scripts/visual/mutation-check.sh 的 --unit 退出码自测
// （node:test，零新增依赖；挂在 scripts/gate.sh quick 的 mutation-check-tests）。
//
// 背景（2026-12-20 假绿）：--unit 把单测跑在 `node ... | grep | head` 里，runner 的非零退出码被管道
// 吞掉：单测明明 `ℹ fail 2`，脚本仍 exit 0。反向必红检查于是可能把「变异已被抓到」读成「变异
// 没抓到」。这里在临时 git 仓库里用合成 fixture 锁住三件事（--no-build，不碰本仓源码）：
//   1. 变异让单测失败 ⇒ 脚本必须非零退出（且确实是非零的 runner 状态，不是中止路径的 2）；
//   2. 变异后单测仍全绿 ⇒ 脚本 exit 0（「变异没抓到」）；
//   3. 两种跑法都把源码恢复到变异前原文，且工作区干净；
//   4. 同时给 --unit 与 --spec 时，后一个 runner（假视觉 runner）的绿不能覆盖前一个失败；
//      --spec 单独判红时原有视觉模式语义保持（非零）。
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

/** 在临时仓库里跑一次 mutation-check（--no-build --unit），返回读数与恢复现场。 */
function runCase(label, mutation, extra = {}) {
  const dir = makeRepo(extra.files ?? {});
  const logdir = path.join(dir, ".mutation-logs");
  fs.mkdirSync(logdir);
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
        "--unit", "tests/unit/subject.test.mjs",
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
  }
}

test("--unit：变异让单测失败时必须非零退出（runner 状态不能被 grep/head 管道吞掉）", () => {
  const r = runCase("unit-red", RED_MUTATION);
  assert.match(r.out, /ℹ pass 0\b/, `单测必须真的失败：\n${r.out}`);
  assert.match(r.out, /ℹ fail 1\b/, `单测必须真的失败：\n${r.out}`);
  assert.notEqual(r.status, 0, `单测失败时 mutation-check 必须非零退出（实际 ${r.status}）：\n${r.out}`);
  assert.notEqual(r.status, 2, `不能靠「变异未生效 / 构建失败」的 2 偶然非零：\n${r.out}`);
  assert.match(r.out, /未恢复的文件数：0/, `恢复行必须报 0 个未恢复文件：\n${r.out}`);
  assert.equal(r.dirty, "", "跑完必须回到干净工作区");
  assert.equal(r.subject, ORIGINAL, "源码必须恢复到变异前原文");
});

test("--unit：变异后单测仍全绿时 exit 0（「变异没抓到」），照常恢复", () => {
  const r = runCase("unit-green", GREEN_MUTATION);
  assert.match(r.out, /ℹ pass 1\b/, `单测必须真的跑过：\n${r.out}`);
  assert.match(r.out, /ℹ fail 0\b/, `单测必须真的全绿：\n${r.out}`);
  assert.equal(r.status, 0, `变异没被抓到时应 exit 0（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /未恢复的文件数：0/, `恢复行必须报 0 个未恢复文件：\n${r.out}`);
  assert.equal(r.dirty, "", "跑完必须回到干净工作区");
  assert.equal(r.subject, ORIGINAL, "源码必须恢复到变异前原文");
});

const GREEN_VISUAL_RUNNER = "#!/usr/bin/env bash\necho \"2 passed\"\nexit 0\n";
const RED_VISUAL_RUNNER = "#!/usr/bin/env bash\necho \"1 failed\"\nexit 1\n";

test("--unit + --spec 同时给：单测红、假视觉 runner 绿时仍须非零（后一个 runner 不能覆盖前一个失败）", () => {
  const r = runCase("unit-red-spec-green", RED_MUTATION, {
    files: { "scripts/visual/run.sh": GREEN_VISUAL_RUNNER },
    args: ["--spec", "scenes/fake.spec.ts"],
  });
  assert.match(r.out, /ℹ fail 1\b/, `单测必须真的失败：\n${r.out}`);
  assert.match(r.out, /2 passed/, `假视觉 runner 必须真的跑到且绿：\n${r.out}`);
  assert.notEqual(r.status, 0, `单测失败不能被后一个绿的视觉 runner 覆盖（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /未恢复的文件数：0/, `恢复行必须报 0 个未恢复文件：\n${r.out}`);
  assert.equal(r.dirty, "", "跑完必须回到干净工作区");
  assert.equal(r.subject, ORIGINAL, "源码必须恢复到变异前原文");
});

test("--spec 视觉 runner 判红时照旧非零退出（原有视觉模式语义保持）", () => {
  const r = runCase("unit-green-spec-red", GREEN_MUTATION, {
    files: { "scripts/visual/run.sh": RED_VISUAL_RUNNER },
    args: ["--spec", "scenes/fake.spec.ts"],
  });
  assert.match(r.out, /ℹ fail 0\b/, `单测必须真的全绿：\n${r.out}`);
  assert.match(r.out, /1 failed/, `假视觉 runner 必须真的判红：\n${r.out}`);
  assert.notEqual(r.status, 0, `视觉 runner 判红时 mutation-check 必须非零退出（实际 ${r.status}）：\n${r.out}`);
  assert.match(r.out, /未恢复的文件数：0/, `恢复行必须报 0 个未恢复文件：\n${r.out}`);
  assert.equal(r.dirty, "", "跑完必须回到干净工作区");
  assert.equal(r.subject, ORIGINAL, "源码必须恢复到变异前原文");
});
