import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { buildPlan } from "./delivery.mjs";
import { runIndependent, splitIndependentRuns } from "./independent-runs.mjs";

const item = id => ({ id, steps: [{ do: "key", key: "cmd+s" }] });
const manifest = { classes: { keyboard: { background: { status: "available" } } } };
const runs = buildPlan({
  scenarios: [item("known"), item("first"), item("conflict"), { id: "pointer", steps: [{ do: "doubleClick" }] }],
  lane: "all", manifest, ledgerStateOf: s => ({ known: "verified", conflict: "demoted" })[s.id] ?? "unverified",
}).runs;

test("已验证组先行；首次对照和前台绑定；只有独占组可申请暂停", async () => {
  const calls = [];
  const result = await runIndependent({ runs, pauseInstalled: true, execute: r => { calls.push(r); return 0; } });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(calls, [
    { ids: ["known"], lane: "background", pause: false },
    { ids: ["first", "conflict", "pointer"], lane: "all", pause: true },
  ]);
});

test("后台无效不再尝试桌面，不把剩余组报绿；产品失败不能吞掉", async () => {
  for (const code of [1, 2, null, 99]) {
    const calls = [];
    const out = await runIndependent({ runs, execute: ({ pause }) => { calls.push(pause); return calls.length === 1 ? code : 0; } });
    assert.equal(out.exitCode, code === 1 ? 1 : 2);
    assert.deepEqual(calls, code === 1 ? [false, false] : [false]);
    assert.equal(out.phases[1].state, code === 1 ? undefined : "pending");
  }
});

test("不能丢掉对照的任意一边、重复运行或空计划报绿", () => {
  for (const selected of [[], runs.filter(r => !r.control), runs.filter(r => !r.compareWithBackground), [...runs, runs[0]]]) {
    assert.throws(() => splitIndependentRuns(selected));
  }
});

test("真实入口的只读预览使用精确分组，不建验收目录、暂停或调用驱动输入", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "split-preview-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const driver = path.join(root, "fake-driver");
  const results = path.join(root, "results");
  const info = { driver: "fixture-no-table", toolVersion: "test" };
  await writeFile(driver, `#!/bin/sh\n[ "$1" = "info" ] || exit 90\nprintf '%s\\n' '${JSON.stringify(info)}'\n`, { mode: 0o700 });
  const env = { ...process.env, LUMIR_ACCEPTANCE_RESULTS: results, LUMIR_CU_BIN: driver, LUMIR_CU_AGENT: "" };
  const preview = (...extra) => spawnSync(process.execPath, ["scripts/acceptance/run.mjs", "--list",
    "--split-independent", "--pause-installed", "07c-external-reload", ...extra], { env, encoding: "utf8" });
  const ok = preview();
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /仅预览.*--pause-installed.*07c-external-reload/);
  assert.equal(preview("--keep-app").status, 2);
  assert.equal(existsSync(results), false);
});
