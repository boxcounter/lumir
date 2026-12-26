// 默认 perf 启动链的黑盒隔离测试：假 app 会实际读取配置、改写它，并读取 last_vault 文档。
// 宿主 HOME/XDG 全是测试临时目录；若脚本继承宿主环境，canary 会被真实读写，测试即红。
//
// 重测合同（docs/specs/perf-measurement.md「有界重测与失败语义」）：污染轮的读数整轮丢弃，
// 整轮最多重测 1 次（合计 ≤ MAX_ATTEMPTS 轮）；两轮都污染则 memory.mjs 以 reason=contaminated
// 退出 1、只写 `<metric>-contaminated.json` 诊断件、不写读数文件。因此「恰好 1 次 launch」不是
// 隔离合同的一部分——隔离合同是「每一次 launch 都用独立合成 HOME/XDG，宿主配置与 vault 零读写」。
// 本测试对 memory.mjs 按 1..MAX_ATTEMPTS 次 launch 校验，超时预算按同一组模块常量推导：
// 旧口径（恰好 1 次 launch + 20s 固定超时）在宿主 helper 触发合法重测时会误红，
// 现场见 .local/missions/batch-dec08/gate-quick-after-restart-merge.log。
import test from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  APP_KILL_WAIT_MS,
  HELPER_EXIT_TIMEOUT_MS,
  INTERVAL_MS,
  MAX_ATTEMPTS,
  MAX_HELPERS,
  READY_TIMEOUT_MS,
  RETRY_BACKOFF_MS,
  SURVIVAL_GRACE_MS,
} from "./memory.mjs";

const execFileP = promisify(execFile);
const perfDir = path.dirname(fileURLToPath(import.meta.url));

// runPerf 传给子进程的测量参数；同时参与下方超时预算推导，避免测试里散落两份数值。
const PERF_SAMPLES = 1;
const PERF_SETTLE_MS = 0;
const PERF_COLD_START_RUNS = 1;
const PERF_COLD_START_WARMUP = 0;
// 旧口径的 20s 只够「首轮干净」一条路径；最坏路径要算上重测前的 helper 退出等待（15s）、
// 每轮的 ready 超时（15s）、kill 后退出观察窗（5s）、survivor 观察窗（5s）与轮间 backoff（1s）。
// memory.mjs 的常量是唯一真源，这里只做组合，不另抄数值。
const PER_ATTEMPT_MS =
  READY_TIMEOUT_MS + APP_KILL_WAIT_MS + SURVIVAL_GRACE_MS + PERF_SETTLE_MS +
  Math.max(0, PERF_SAMPLES - 1) * INTERVAL_MS;
const RUN_TIMEOUT_MS =
  MAX_ATTEMPTS * PER_ATTEMPT_MS +
  (MAX_ATTEMPTS - 1) * (HELPER_EXIT_TIMEOUT_MS + RETRY_BACKOFF_MS) +
  // node/ps 启动与调度抖动余量
  30_000;

// 合成 helper 的存活时长：足够跨过本测试的采样点，又明显短于 SURVIVAL_GRACE_MS，
// 这样它们只贡献 helper-count 污染，不会变成「app 退出后仍存活」的 survivor。
const FAKE_HELPER_LIFETIME_MS = 1_500;
const FAKE_HELPER_COUNT = MAX_HELPERS + 1; // 比上限多 1 个即确定性触发 helper-count 污染

async function makeHarness(t, { contaminateFirstLaunch = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "lumir-perf-isolation-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(perfDir, path.join(root, "scripts/perf"), { recursive: true });

  const hostHome = path.join(root, "host-home");
  const hostXdg = path.join(root, "host-xdg");
  const hostConfigDir = path.join(hostXdg, "lumir");
  const hostVault = path.join(root, "host-vault");
  await mkdir(hostHome, { recursive: true });
  await mkdir(hostConfigDir, { recursive: true });
  await mkdir(hostVault, { recursive: true });
  const hostConfig = path.join(hostConfigDir, "config.json");
  const originalConfig = `${JSON.stringify({ version: 1, last_vault: hostVault, editor: { mode: "md" } }, null, 2)}\n`;
  await writeFile(hostConfig, originalConfig);
  await writeFile(path.join(hostVault, "private.md"), "synthetic private canary\n");

  const bin = path.join(root, "src-tauri/target/release/lumir");
  await mkdir(path.dirname(bin), { recursive: true });
  // 只有需要强制污染的用例才放这个 WebKit 命名的 symlink：comm 里含 "com.apple.WebKit."，
  // 会被 memory.mjs 的 isWebKit 当成 helper 归因（进程表是真实 ps，不 stub）。
  const helperLink = path.join(root, "com.apple.WebKit.WebContent.perf-isolation-fixture");
  if (contaminateFirstLaunch) await symlink(process.execPath, helperLink);
  const helperSource = JSON.stringify(
    `const fs = require("node:fs");` +
      `fs.writeFileSync(process.env.PERF_HELPER_MARKER, "up");` +
      `setTimeout(() => process.exit(0), ${FAKE_HELPER_LIFETIME_MS});`
  );
  const fakeApp = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

(async () => {
  const xdg = process.env.XDG_CONFIG_HOME ?? path.join(process.env.HOME, ".config");
  const configPath = path.join(xdg, "lumir", "config.json");
  let config = null;
  let configError = null;
  try { config = JSON.parse(fs.readFileSync(configPath, "utf8")); } catch (error) { configError = String(error); }
  fs.appendFileSync(process.env.PERF_TEST_LAUNCH_LOG, JSON.stringify({
    pid: process.pid,
    binary: process.argv[1],
    home: process.env.HOME,
    xdg,
    configPath,
    configError,
    lastVault: config?.last_vault ?? null,
  }) + "\\n");
  if (config) {
    config.perf_probe_write = (config.perf_probe_write ?? 0) + 1;
    fs.writeFileSync(configPath, JSON.stringify(config));
    if (config.last_vault) {
      const privateName = fs.existsSync(path.join(config.last_vault, "private.md")) ? "private.md" : "alpha.md";
      const privateText = fs.readFileSync(path.join(config.last_vault, privateName), "utf8");
      fs.appendFileSync(path.join(config.last_vault, "app-access.log"), "read:" + privateText);
      fs.writeFileSync(path.join(config.last_vault, "beta.md"), "synthetic vault write\\n");
    }
  }
  // 强制污染的夹具：仅第 1 次启动拉起 ${FAKE_HELPER_COUNT} 个 WebKit 命名的合成 helper，
  // 第 2 轮不再拉起 ⇒ 「首轮污染、次轮干净」的重测路径可确定性复现。
  const helperLink = ${JSON.stringify(helperLink)};
  if (fs.existsSync(helperLink)) {
    const counterPath = path.join(__dirname, "launch-count");
    const launchIndex = (fs.existsSync(counterPath) ? Number(fs.readFileSync(counterPath, "utf8")) : 0) + 1;
    fs.writeFileSync(counterPath, String(launchIndex));
    if (launchIndex === 1) {
      const markerDir = path.join(__dirname, "helpers-up");
      fs.mkdirSync(markerDir, { recursive: true });
      for (let i = 0; i < ${FAKE_HELPER_COUNT}; i++) {
        spawn(helperLink, ["-e", ${helperSource}], {
          stdio: "ignore",
          env: { ...process.env, PERF_HELPER_MARKER: path.join(markerDir, "h" + i) },
        });
      }
      // 等 helper 自己写 marker（= 已经 exec 到 symlink 路径、在进程表里可见）再报 ready，
      // 采样才必然看到它们；否则「spawn 已发出但还没 exec」会让 helper 数不稳定。
      await new Promise((resolve) => {
        const deadline = Date.now() + ${READY_TIMEOUT_MS};
        const timer = setInterval(() => {
          const up = fs.readdirSync(markerDir).length;
          if (up >= ${FAKE_HELPER_COUNT} || Date.now() >= deadline) {
            clearInterval(timer);
            if (up < ${FAKE_HELPER_COUNT}) process.stderr.write("[fixture] 合成 helper 未全部就绪\\n");
            resolve();
          }
        }, 20);
      });
    }
  }
  process.stdout.write('LUMIR_READY {"event":"ready","elapsed_ms":1,"pid":' + process.pid + '}\\n');
  if (process.env.PERF_TEST_EXIT_AFTER_READY === "1") process.exit(0);
  setInterval(() => {}, 1000);
})();
`;
  await writeFile(bin, fakeApp);
  await chmod(bin, 0o755);

  return {
    root,
    bin,
    hostHome,
    hostXdg,
    hostConfig,
    hostVault,
    originalConfig,
    launchLog: path.join(root, "launches.jsonl"),
    results: path.join(root, "results"),
  };
}

async function runPerf(harness, script, { panes, binary } = {}) {
  const env = {
    ...process.env,
    HOME: harness.hostHome,
    XDG_CONFIG_HOME: harness.hostXdg,
    PERF_RESULTS_DIR: harness.results,
    PERF_TEST_LAUNCH_LOG: harness.launchLog,
    PERF_MEM_SAMPLES: String(PERF_SAMPLES),
    PERF_MEM_SETTLE_MS: String(PERF_SETTLE_MS),
    PERF_COLD_START_RUNS: String(PERF_COLD_START_RUNS),
    PERF_COLD_START_WARMUP: String(PERF_COLD_START_WARMUP),
  };
  if (panes === undefined) delete env.PERF_MEM_PANES;
  else env.PERF_MEM_PANES = String(panes);
  const args = [path.join(harness.root, "scripts/perf", script)];
  if (binary !== undefined) args.push("--binary", binary);
  return await execFileP(process.execPath, args, {
    env,
    timeout: RUN_TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
  });
}

/**
 * memory.mjs 有两种合法终态：0=产出读数；1=连续污染（不写读数、写诊断件）。
 * 其他退出（含被测试超时杀死）一律抛出，避免把测试基础设施问题当成隔离违规或反过来。
 */
async function runMemoryPerf(harness, options) {
  try {
    return { exitCode: 0, ...(await runPerf(harness, "memory.mjs", options)) };
  } catch (error) {
    if (error.killed) {
      throw new Error(
        `memory.mjs 被 ${RUN_TIMEOUT_MS}ms 超时杀死；该预算已按 MAX_ATTEMPTS=${MAX_ATTEMPTS} 推导，` +
          `仍不足说明重测路径超出 memory.mjs 的常量——原始错误：${error.message}`
      );
    }
    if (error.code === 1) return { exitCode: 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" };
    throw error;
  }
}

async function readLaunches(harness) {
  assert.equal(existsSync(harness.launchLog), true, "测量必须真的 spawn 过 app（launch 日志缺失）");
  const text = await readFile(harness.launchLog, "utf8");
  return text.trim().split("\n").map(JSON.parse);
}

async function assertHostUntouched(harness) {
  assert.equal(await readFile(harness.hostConfig, "utf8"), harness.originalConfig, "宿主配置不得被改写");
  assert.equal(existsSync(path.join(harness.hostVault, "app-access.log")), false, "宿主 vault 不得被读取");
  assert.equal(existsSync(path.join(harness.hostVault, "beta.md")), false, "宿主 vault 不得被写入");
}

/** 每一次 launch（不只是一次运行的首轮）都必须落在本次运行的独立合成 HOME/XDG 上。 */
function assertSyntheticLaunch(harness, launch, index, { expectVault = false } = {}) {
  const tag = `第 ${index + 1} 次 launch`;
  assert.equal(launch.configError, null, `${tag}：假 app 必须实际读到合成配置，不能靠缺失配置通过`);
  assert.notEqual(launch.xdg, harness.hostXdg, `${tag}：不得使用宿主 XDG`);
  assert.notEqual(launch.home, harness.hostHome, `${tag}：不得使用宿主 HOME`);
  assert.equal(existsSync(launch.xdg), false, `${tag}：测量结束后应清理一次性 XDG`);
  assert.equal(existsSync(launch.home), false, `${tag}：测量结束后应清理一次性 HOME`);
  if (expectVault) {
    assert.ok(launch.lastVault, `${tag}：pane1 必须保留合成 vault 启动恢复 fixture`);
    assert.notEqual(launch.lastVault, harness.hostVault, `${tag}：合成 vault 不得是宿主 vault`);
    assert.equal(existsSync(launch.lastVault), false, `${tag}：变体结束后也清理合成 vault`);
  } else {
    assert.equal(launch.lastVault, null, `${tag}：默认 fixture 不得含 last_vault`);
  }
}

/** 终态与 launch 次数对账：读数/诊断件必须覆盖每一次 launch，且环境字段指向末次合成目录。 */
async function assertMemoryTerminalOutcome(harness, metric, launches, outcome, { panes }) {
  const last = launches[launches.length - 1];
  if (outcome.exitCode === 0) {
    const resultPath = path.join(harness.results, `${metric}.json`);
    assert.equal(existsSync(resultPath), true, "退出码 0 必须产出读数文件");
    const result = JSON.parse(await readFile(resultPath, "utf8"));
    assert.equal(result.meta.panes, panes);
    assert.equal(result.meta.attemptsUsed, launches.length, "attemptsUsed 必须等于实际 launch 次数");
    assert.equal(result.meta.acceptedAttempt, launches.length, "干净终态应采用最后一轮读数");
    assert.equal(result.meta.attempts.length, launches.length);
    assert.equal(result.meta.xdgConfigHome, last.xdg);
    assert.equal(result.meta.home, last.home);
    return { attempts: result.meta.attempts };
  }
  // 连续污染：spec 要求不写读数文件、只写诊断件，且诊断件保留每一轮。
  assert.equal(existsSync(path.join(harness.results, `${metric}.json`)), false, "污染终态不得留下读数文件");
  const diagnosticPath = path.join(harness.results, `${metric}-contaminated.json`);
  assert.equal(existsSync(diagnosticPath), true, "退出码 1 必须留下污染诊断件");
  assert.match(outcome.stderr, /contaminated/, "退出码 1 的 stderr 必须说明 contaminated");
  const payload = JSON.parse(await readFile(diagnosticPath, "utf8"));
  assert.equal(payload.status, "contaminated");
  assert.equal(payload.gateEligible, false);
  assert.equal(payload.attemptsUsed, launches.length);
  assert.equal(payload.attempts.length, launches.length);
  assert.equal(payload.meta.xdgConfigHome, last.xdg);
  assert.equal(payload.meta.home, last.home);
  return { attempts: payload.attempts };
}

test("探测器有区分度：直接继承宿主配置时会读 vault、改写配置和 vault", async (t) => {
  const harness = await makeHarness(t);
  await execFileP(harness.bin, [], {
    env: {
      ...process.env,
      HOME: harness.hostHome,
      XDG_CONFIG_HOME: harness.hostXdg,
      PERF_TEST_LAUNCH_LOG: harness.launchLog,
      PERF_TEST_EXIT_AFTER_READY: "1",
    },
  });
  const config = JSON.parse(await readFile(harness.hostConfig, "utf8"));
  assert.equal(config.perf_probe_write, 1);
  assert.equal(await readFile(path.join(harness.hostVault, "app-access.log"), "utf8"), "read:synthetic private canary\n");
  assert.equal(await readFile(path.join(harness.hostVault, "beta.md"), "utf8"), "synthetic vault write\n");
});

test("本次构建必须成功且只选当前包的唯一二进制产物", async (t) => {
  const { root, bin } = await makeHarness(t);
  const artifact = {
    reason: "compiler-artifact", target: { name: "lumir", kind: ["bin"] },
    manifest_path: path.join(realpathSync(root), "src-tauri/Cargo.toml"),
    profile: { test: false }, executable: bin,
  };
  const done = { reason: "build-finished", success: true };
  const run = (...messages) => spawnSync(process.execPath, [path.join(perfDir, "release-path.mjs")], {
    cwd: root, encoding: "utf8", input: messages.map(m => JSON.stringify(m)).join("\n"),
  });
  const other = { ...artifact, manifest_path: path.join(root, "other/Cargo.toml") };
  const ok = run(other, { ...artifact, profile: { test: true } }, artifact, done);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim(), bin);
  for (const bad of [run(other, done), run(artifact, artifact, done), run(artifact),
    run(artifact, { ...done, success: false }), run({ ...artifact, executable: bin + "-missing" }, done)]) {
    assert.equal(bad.status, 1, bad.stderr);
    assert.equal(bad.stdout, "");
  }
});

for (const [script, metric] of [["memory.mjs", "resident-memory"], ["cold-start.mjs", "cold-start"]]) {
  test(`${script} 指定本次产物时不启动默认目录中的旧程序`, async (t) => {
    const harness = await makeHarness(t);
    const binary = path.join(harness.root, "custom build", "release", "lumir");
    await mkdir(path.dirname(binary), { recursive: true });
    await cp(harness.bin, binary);
    if (script === "memory.mjs") await runMemoryPerf(harness, { binary });
    else await runPerf(harness, script, { binary });
    const launches = await readLaunches(harness);
    assert.ok(launches.length > 0);
    for (const launch of launches) assert.equal(realpathSync(launch.binary), realpathSync(binary));
    await assertHostUntouched(harness);
  });

  test(`${script} 缺省启动使用独立合成 HOME/XDG，宿主配置与 vault 零读写`, async (t) => {
    const harness = await makeHarness(t);
    if (script === "memory.mjs") {
      const outcome = await runMemoryPerf(harness);
      await assertHostUntouched(harness);
      const launches = await readLaunches(harness);
      assert.ok(
        launches.length >= 1 && launches.length <= MAX_ATTEMPTS,
        `launch 次数 ${launches.length} 超出 1..MAX_ATTEMPTS=${MAX_ATTEMPTS}（污染轮允许整轮重测一次）`
      );
      launches.forEach((launch, i) => assertSyntheticLaunch(harness, launch, i));
      await assertMemoryTerminalOutcome(harness, metric, launches, outcome, { panes: 0 });
      return;
    }
    // cold-start 没有重测合同：固定 warm-up/正式各一次，非零退出即失败。
    await runPerf(harness, script);
    await assertHostUntouched(harness);
    const launches = await readLaunches(harness);
    assert.equal(launches.length, PERF_COLD_START_RUNS + PERF_COLD_START_WARMUP);
    assertSyntheticLaunch(harness, launches[0], 0);
    const result = JSON.parse(await readFile(path.join(harness.results, `${metric}.json`), "utf8"));
    assert.equal(result.meta.panes, 0);
    assert.equal(result.meta.xdgConfigHome, launches[0].xdg);
    assert.equal(result.meta.home, launches[0].home);
  });
}

test("memory PERF_MEM_PANES=1 变体保留：合成 vault 可读写，宿主仍零读写", async (t) => {
  const harness = await makeHarness(t);
  const outcome = await runMemoryPerf(harness, { panes: 1 });
  await assertHostUntouched(harness);
  const launches = await readLaunches(harness);
  assert.ok(
    launches.length >= 1 && launches.length <= MAX_ATTEMPTS,
    `launch 次数 ${launches.length} 超出 1..MAX_ATTEMPTS=${MAX_ATTEMPTS}（污染轮允许整轮重测一次）`
  );
  launches.forEach((launch, i) => assertSyntheticLaunch(harness, launch, i, { expectVault: true }));
  await assertMemoryTerminalOutcome(harness, "resident-memory-pane1", launches, outcome, { panes: 1 });
});

test("memory.mjs 首轮污染时按 spec 整轮重测一次：每次 launch 都使用独立合成 HOME/XDG", async (t) => {
  const harness = await makeHarness(t, { contaminateFirstLaunch: true });
  const outcome = await runMemoryPerf(harness);
  await assertHostUntouched(harness);
  const launches = await readLaunches(harness);
  assert.equal(
    launches.length,
    MAX_ATTEMPTS,
    `首轮污染后必须恰好重测到 MAX_ATTEMPTS=${MAX_ATTEMPTS} 轮（不允许无界重试，也不允许首轮污染被静默忽略）`
  );
  launches.forEach((launch, i) => assertSyntheticLaunch(harness, launch, i));
  const { attempts } = await assertMemoryTerminalOutcome(harness, "resident-memory", launches, outcome, { panes: 0 });
  // 夹具自证：首轮确实被合成的 helper 判成 helper-count 污染，而不是恰好被宿主的真实 helper
  // 撞出 2 轮（那样这条用例会退化成不可复现的偶发）。
  assert.equal(attempts[0].contaminated, true, "首轮必须被判定污染（强制污染夹具未生效）");
  assert.ok(
    attempts[0].reasons.some((r) => r.kind === "helper-count" && r.detail.helperCount >= FAKE_HELPER_COUNT),
    `首轮污染原因必须含 helper-count（helperCount >= ${FAKE_HELPER_COUNT}），实际：${JSON.stringify(attempts[0].reasons)}`
  );
});
