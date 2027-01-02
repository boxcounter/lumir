import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { budgets } from "./doc-budget-check.mjs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { summarize, parseGate, comparison, mergedRed, acceptanceRows } from "./infra-health-history.mjs";
import { governance, retention, scenarios, weeklyReports } from "./infra-health.mjs";
import { readLocal } from "./infra-health-log.mjs";
import { recordChannelRetry } from "./infra-health-retry.mjs";

const now = Date.parse("2027-04-10T00:00:00Z");
const opts = { now, days: 90, last: 2 };
const sample = (age, result = "PASS", secs = 3) => ({ item: "cargo-fmt", ts: new Date(now - age * 86400000).toISOString(),
  result, secs, commit: "12345678", reused: false });
const flags = (rows, item = "cargo-fmt") => summarize(item, rows, opts).flags.join(" ");

test("缺历史、仅沿用/跳过、窗口不足或有坏行都不能推断零红", () => {
  const rows = [sample(95), sample(1, "SKIP", 0), { ...sample(0), reused: true }];
  assert.equal(summarize("cargo-fmt", rows.slice(1), opts).failures, null);
  for (const data of [[], rows, [sample(10)]]) assert.doesNotMatch(flags(data), /降频|零拦截/);
  const input = parseGate([JSON.stringify(sample(95)), "{", JSON.stringify(sample(1)), "null"].join("\n"), now);
  assert.equal(input.bad, 2);
  assert.doesNotMatch(summarize("cargo-fmt", input.rows, { ...opts, incomplete: true }).flags.join(), /降频/);
});

test("90 天不截断到近 N 次；保护项和新项不退役", () => {
  const clean = [sample(91), sample(3), sample(1)];
  assert.match(flags(clean), /降频/);
  assert.doesNotMatch(flags([...clean, sample(80, "FAIL")]), /降频/);
  for (const name of ["docs-check", "isolation-runs", "cargo-test", "new-item", "266h-ime"]) assert.doesNotMatch(flags(clean, name), /降频/);
});

test("只认实跑、同因与明确归因；历史耗时缺一侧不计零", () => {
  const rows = [sample(4, "FAIL", 8), sample(3, "FAIL", 6), sample(2, "FAIL", 4)];
  assert.match(flags(rows), /同因未证/);
  const tagged = rows.map(row => ({ ...row, reason: "fixture", cause: "tool" }));
  assert.match(flags(tagged), /修或删候选.*仅工具红/);
  assert.doesNotMatch(flags(tagged, "isolation-runs"), /修或删候选/);
  assert.equal(summarize("cargo-fmt", [...rows, sample(1, "SKIP", 0)], opts).median, 5);
  assert.equal(comparison(rows, now), "缺证");
  assert.equal(comparison(rows, Date.parse(rows[1].ts)), "8s → 5s（差 -3s）");
});

test("仅同提交合并前末次实跑仍红才列待核", () => {
  const merges = [{ parent: "123456789abc", at: now - 1 }];
  assert.equal(mergedRed([sample(2, "FAIL"), sample(0)], merges).length, 1);
  assert.equal(mergedRed([sample(2, "FAIL"), sample(1)], merges).length, 0);
});

test("同日重跑保留、索引不重计、INVALID 与对照不当产品红", () => {
  const log = ["FAIL", "INVALID", "PASS"].map((s, i) => `${sample(3 - i).ts} demo ${s} | 复位 1s / 退出 1s / 启动 1s / 就绪 1s / 场景 1s`).join("\n");
  const rows = acceptanceRows(log, [{ id: "demo", at: sample(1).ts, status: "PASS", seconds: 7 }, { id: "demo@bg" }]);
  assert.equal(rows.length, 3);
  const s = summarize("demo", rows, opts);
  assert.deepEqual([s.failures, s.invalid, s.median], [1, 1, 6]);
  assert.match(s.lastFail, /缺证/);
});

test("两周失联优先，未送审不报零驳回", () => {
  const absent = governance([], now, 90);
  assert.match(absent[0], /^红灯/);
  assert.doesNotMatch(absent.join(), /零驳回/);
  assert.match(governance([{ at: now, weekly: "done", review: "demo" }], now, 90).join(), /零驳回/);
});

function repo(t) {
  const cwd = mkdtempSync(join(tmpdir(), "infra-health-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd });
  git("init", "-q", "-b", "master");
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
    "-c", "core.hooksPath=/dev/null", "commit", "--allow-empty", "-qm", "demo", "-m", "Infra-Weekly: verified");
  return { cwd, git };
}

const gate = (cwd, commit) => spawnSync(process.execPath, [join(import.meta.dirname, "infra-health-log.mjs"),
  "quick", "cargo-fmt", "FAIL", "3", commit, "false"], { cwd, encoding: "utf8" });

test("非法 commit 不回显、不伪造合并；合法 gate 追加与读取可用", t => {
  const { cwd } = repo(t);
  const bad = "SYNTHETIC_PAYLOAD";
  assert.equal(gate(cwd, bad).status, 1);
  assert.equal(gate(cwd, "deadbeef").status, 0);
  const text = readLocal(join(cwd, ".local"), ["gate"], "history.jsonl");
  assert.equal(JSON.parse(text).commit, "deadbeef");
  const row = { ...sample(2, "FAIL"), commit: bad };
  const gateData = parseGate(JSON.stringify(row), now);
  assert.equal(gateData.bad, 1);
  const data = acceptanceRows("", [{ id: "demo", status: "FAIL", commit: bad, at: row.ts }]);
  for (const rows of [gateData.rows, data, [row]]) {
    assert.match(summarize("demo", rows, opts).lastFail, /@缺证$/);
    assert.deepEqual(mergedRed(rows, [{ parent: bad, at: now }]), []);
  }
});

test("日志及父目录链接都拒绝读写，视觉记录失败不传播", t => {
  for (const n of [0, 1, 2]) {
    const { cwd } = repo(t);
    const parts = [".local", "gate", "history.jsonl"];
    const target = join(cwd, "other", ...parts.slice(n + 1));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, "marker");
    const link = join(cwd, ...parts.slice(0, n + 1));
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(join(cwd, "other"), link);
    assert.equal(readLocal(join(cwd, ".local"), ["gate"], "history.jsonl"), null);
    assert.equal(gate(cwd, "deadbeef").status, 1);
    recordChannelRetry(2, {}, cwd);
    assert.equal(readFileSync(target, "utf8"), "marker");
  }
});

test("仅默认日期目录；无提交周报可续期，空、非法、未来、链接不续期", t => {
  const { cwd } = repo(t);
  const local = join(cwd, ".local"), reports = join(local, "infra-health");
  mkdirSync(reports, { recursive: true });
  for (const date of ["custom", "2027-02-30", "2027-04-08"]) {
    const dir = join(local, "acceptance", date);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "results.json"), JSON.stringify([{ id: "demo", at: sample(2).ts, status: "FAIL" }]));
  }
  symlinkSync(join(local, "acceptance/custom"), join(local, "acceptance/2027-04-09"));
  assert.equal(scenarios(local).length, 1);
  const report = date => join(reports, `${date}.md`);
  for (const date of ["2027-04-31", "2027-04-20", "2027-04-06"]) writeFileSync(report(date), date === "2027-04-06" ? "  " : "ok");
  symlinkSync(report("2027-04-20"), report("2027-04-07"));
  assert.deepEqual(weeklyReports(local, now), []);
  writeFileSync(report("2027-04-08"), "非空周报");
  const records = [{ at: now - 21 * 86400000, weekly: "old" }, ...weeklyReports(local, now)];
  assert.match(governance(records, now, 90)[0], /^上次结论：.*2027-04-08/);
  assert.match(governance(records, now + 15 * 86400000, 90)[0], /^红灯/);
});

test("隔离仓库重跑只记事件，无正文；回收排除待审桶，CLI 只读汇总", t => {
  const { cwd, git } = repo(t);
  recordChannelRetry(2, { title: "通道守卫：注入" }, cwd);
  recordChannelRetry(3, { title: "不可落盘" }, cwd);
  const local = join(cwd, ".local");
  const history = join(local, "gate/history.jsonl");
  const text = readFileSync(history, "utf8");
  assert.doesNotMatch(text, /不可落盘/);
  const data = parseGate(text, Date.now());
  assert.equal(data.rows.length, 0);
  assert.deepEqual(data.retries.map(r => r.synthetic), [true, false]);
  writeFileSync(join(local, "README.md"), "| `probes/` | - | 30 天 |\n| `reviews/` | - | 看完后 30 天 |");
  for (const bucket of ["probes", "reviews"]) mkdirSync(join(local, bucket, "demo"), { recursive: true });
  assert.equal(retention(local, Date.now() + 31 * 86400000).length, 1);
  mkdirSync(join(cwd, "scripts/acceptance/scenarios"), { recursive: true });
  writeFileSync(join(cwd, "scripts/gate.sh"), "run_gate cargo-fmt true");
  mkdirSync(join(cwd, ".github/workflows"), { recursive: true });
  writeFileSync(join(cwd, ".github/workflows/visual.yml"), "node-version: 22");
  for (const file of ["package.json", "pnpm-lock.yaml"]) writeFileSync(join(cwd, file), "");
  git("add", "package.json", "pnpm-lock.yaml");
  const output = execFileSync(process.execPath, [join(import.meta.dirname, "infra-health.mjs")], { cwd, encoding: "utf8" });
  assert.match(output, /CI Node 22/);
  assert.match(output, /依赖缺证：src-tauri/);
  assert.match(output, /package.json：近七天与工作区变化/);
  assert.match(output, /上次结论：verified/);
  assert.match(output, /缺证（无记录）： cargo-fmt/);
  assert.equal(readFileSync(history, "utf8"), text);
  const invalid = { ...sample(1, "FAIL"), ts: new Date().toISOString(), commit: "SYNTHETIC_PAYLOAD" };
  writeFileSync(history, JSON.stringify(invalid) + "\n");
  const result = execFileSync(process.execPath, [join(import.meta.dirname, "infra-health.mjs")], { cwd, encoding: "utf8" });
  assert.doesNotMatch(result, /SYNTHETIC_PAYLOAD/);
  assert.match(result, /FAIL=1 最近红=.*@缺证/);

  const check = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, "doc-budget-check.mjs"), ...args], { cwd, encoding: "utf8" });
  const exit = "// EXIT: 2099-01-01 | 等根因：待定位；删除判据：解决后删";
  for (const file of [...Object.keys(budgets), "scripts/infra-health.mjs", "scripts/doc-budget-check.mjs", "scripts/gate.sh", "tests/visual/scenes/tauri-stub.ts"]) {
    mkdirSync(join(cwd, dirname(file)), { recursive: true });
    writeFileSync(join(cwd, file), file.endsWith(".md") ? "ok" : exit);
    git("add", file);
  }
  assert.equal(check("--strict").status, 0);
  writeFileSync(join(cwd, "AGENTS.md"), "容差内通过不证明画面相同");
  assert.equal(check().status, 0);
  assert.equal(check("--strict").status, 1);
  writeFileSync(join(cwd, "AGENTS.md"), "ok");
  writeFileSync(join(cwd, "tests/visual/scenes/tauri-stub.ts"), "");
  assert.equal(check("--strict").status, 1);
  assert.equal(check().status, 0);
  writeFileSync(join(cwd, "AGENTS.md"), "x\n".repeat(4097));
  assert.equal(check().status, 1);
});
