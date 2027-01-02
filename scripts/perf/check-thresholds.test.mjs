// scripts/perf/check-thresholds.test.mjs — 阈值比较的读数有效性判据（node:test，零依赖）。
//
// 2026-12-10 假绿现场：memory.mjs 归因不到进程时写出 max=0.00MB，check-thresholds 的
// `0 < 250` 直接判「通过」。本文件黑盒跑 check-thresholds.mjs（PERF_RESULTS_DIR 指到临时目录）：
// 零读数 / 缺读数必须 fail(invalid-reading) 且 exit 1；正常读数必须 pass 且 exit 0——
// 后者是反向红，证明判据不是恒红。
import test from "node:test";
// keypress-to-paint 快模态判据夹具随本文件进入 gate quick 与 perf workflow 的同一条 node --test 命令
// （stabilize-keypress-to-paint-ci-dec15；不改两处命令行）。
import "./keypress-fast-mode.test.mjs";
// 负载等待常量单一真源（gate.sh 与 dense-list.mjs 同值）的判据同样随这条命令执行（move-100k-list-to-perf-jan01）。
import "./load-wait.test.mjs";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileP = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "check-thresholds.mjs");

// 除 resident-memory 外的三个指标给正常读数：相对模式因基线缺失走 skip，绝对模式的 open-1mb-file 通过。
const otherResults = {
  "cold-start.json": { metric: "cold-start", unit: "ms", median: 150, p95: 150, max: 160 },
  "keypress-to-paint.json": {
    metric: "keypress-to-paint", unit: "ms", median: 10, p95: 10, max: 12,
    fastMedian: 10, fastCount: 50, slowFraction: 0,
  },
  "open-1mb-file.json": { metric: "open-1mb-file", unit: "ms", median: 1, p95: 1, max: 2 },
};

const resident = (fields) => ({ metric: "resident-memory", unit: "MB", contract: 150, ...fields });

async function runThresholds(residentResult) {
  const dir = await mkdtemp(path.join(tmpdir(), "lumir-perf-thresholds-"));
  try {
    const files = { ...otherResults, "resident-memory.json": residentResult };
    for (const [name, body] of Object.entries(files)) {
      await writeFile(path.join(dir, name), JSON.stringify(body) + "\n");
    }
    // 基线必须隔离：宿主/CI 的滚动基线若存在，相对指标会真的参与比较，正例就不再稳定。
    const env = {
      ...process.env,
      PERF_RESULTS_DIR: dir,
      PERF_BASELINE_FILE: path.join(dir, "no-baseline.json"),
    };
    let code = 0;
    let output = "";
    try {
      const done = await execFileP(process.execPath, [script], { env });
      output = done.stdout + done.stderr;
    } catch (err) {
      code = err.code;
      output = (err.stdout ?? "") + (err.stderr ?? "");
    }
    const status = JSON.parse(await readFile(path.join(dir, "gate-status.json"), "utf8"));
    return { code, status, output };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("零读数（max=0）判 fail/invalid-reading 且 exit 1——不得 0 < 250 算通过", async () => {
  const { code, status, output } = await runThresholds(
    resident({ samples: [0, 0, 0, 0, 0], median: 0, p95: 0, max: 0 })
  );
  assert.equal(code, 1);
  assert.equal(status.metrics["resident-memory"].status, "fail");
  assert.equal(status.metrics["resident-memory"].reason, "invalid-reading");
  // 汇总行必须把「无效读数」单列（P3-3），不能只写超阈/回退/结果缺失。
  assert.match(output, /无效读数/);
});

test("读数缺失（结果里没有 max 字段）同样判 fail/invalid-reading 且 exit 1", async () => {
  const { code, status } = await runThresholds(resident({ samples: [] }));
  assert.equal(code, 1);
  assert.equal(status.metrics["resident-memory"].status, "fail");
  assert.equal(status.metrics["resident-memory"].reason, "invalid-reading");
});

test("反向红：正常读数判 pass 且 exit 0（证明上两条不是恒红）", async () => {
  const { code, status } = await runThresholds(
    resident({ samples: [120, 121, 120, 122, 121], median: 121, p95: 122, max: 122 })
  );
  assert.equal(code, 0);
  assert.equal(status.metrics["resident-memory"].status, "pass");
});
