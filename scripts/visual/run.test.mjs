// scripts/visual/run.test.mjs —— scripts/visual/run.sh 的参数处理与 stale-report 自测
// （node:test，零新增依赖；挂在 scripts/gate.sh quick 的 visual-cli-tests）。
//
// 为什么与脚本同址：与 scripts/backlog-check.test.mjs、scripts/openspec-archive.test.mjs 同一惯例——
// 判据是门禁脚本自己的行为，测试与实现放一起、跑法与它们一致 `node --test <file>`。
//
// 纪律（REVIEW.md「断言等价于子串，没有区分度」条）：每条「接受」断言都配一条同型的
// 「必须拒绝」输入——--update-all / --stale-check 无过滤器必须红，--project 这类开关不算
// 过滤器（否则整库 all 刷新照样发生）。参数层用 LUMIR_VISUAL_PLAN_ONLY=1 只打印将执行的
// 命令：不构建、不起浏览器、不动基线。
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

// --- 参数处理 ---

test("默认模式：位置过滤器透传给 playwright test，不带任何 update 开关", () => {
  const result = plan([SPEC]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes(`[plan] pnpm --dir tests/visual test ${SPEC}`), result.stdout);
  assert.ok(!result.stdout.includes("--update-snapshots"), result.stdout);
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

test("--update-all：只有 --project 这类开关 ⇒ 拒绝，开关不算 spec 过滤器", () => {
  const result = plan(["--update-all", "--project=chromium"]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("必须带至少一个 spec 过滤器"), result.stderr);
});

test("--update-all <spec>：钉死 all 语义并透传过滤器", () => {
  const result = plan(["--update-all", SPEC, "--project=chromium"]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes("--update-snapshots=all"), result.stdout);
  assert.ok(result.stdout.includes(SPEC), result.stdout);
  assert.ok(result.stdout.includes("--project=chromium"), result.stdout);
});

test("--update-all 在结构模式下拒绝（像素断言不执行，会静默空跑）", () => {
  const result = plan(["--update-all", SPEC], { LUMIR_VISUAL_STRUCTURAL: "1" });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("LUMIR_VISUAL_STRUCTURAL=1"), result.stderr);
  assert.ok(result.stderr.includes("--update-all"), result.stderr);
});

test("--stale-check：无位置过滤器 ⇒ 拒绝（防整库零容差误报）", () => {
  const result = plan(["--stale-check"]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("--stale-check 必须带至少一个 spec 过滤器"), result.stderr);
});

test("--stale-check <spec>：零容差环境变量 + JSON 报告，且不带 update 开关（只读）", () => {
  const result = plan(["--stale-check", SPEC]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes("LUMIR_VISUAL_EXACT=1"), result.stdout);
  assert.ok(result.stdout.includes("--reporter=list,json"), result.stdout);
  assert.ok(result.stdout.includes(SPEC), result.stdout);
  assert.ok(!result.stdout.includes("--update-snapshots"), result.stdout);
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

test("stale-report：只列失败用例的 expected 附件（入库基线），不列 actual / diff / 通过项", () => {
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
  assert.ok(!result.stdout.includes("04-empty-chromium-darwin.png"), result.stdout);
  assert.ok(!result.stdout.includes("-actual.png"), result.stdout);
  assert.ok(!result.stdout.includes("-diff.png"), result.stdout);
});

test("stale-report：报告里没有像素差异时明说不冒充「无过期」的空清单", () => {
  const result = runStaleReport({ suites: [{ title: "chromium", specs: [{ title: "x", ok: true, tests: [] }] }] });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes("没有像素基线差异"), result.stdout);
});

test("stale-report：报告缺失 / 非法 ⇒ 打说明但不改 run.sh 的退出码", () => {
  const result = runStaleReport("{ not json");
  assert.equal(result.status, 0);
  assert.ok(result.stderr.includes("读不到 Playwright JSON 报告"), result.stderr);
});
