// scripts/acceptance/stage-test-build.test.mjs —— 测试版固定身份的自测（change add-preflight-human-steps-jan01）。
// 全程在临时目录里造合成 .app 结构；系统操作（读 plist、ditto、lsregister、git）一律注入假实现，
// 不碰真实 LaunchServices、不起任何 app。
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ACCEPTANCE_BUNDLE_ID } from "./lib/app.mjs";
import { writeBuildRecord } from "./build-bundle.mjs";
import { assertStagedFingerprint, assertTestBuildBundleId, buildFingerprint, buildRecordPath, parseArgs, stage } from "./stage-test-build.mjs";

function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-stage-"));
  const app = path.join(dir, "wt", "src-tauri", "target", "debug", "bundle", "macos", "Lumir.app");
  mkdirSync(path.join(app, "Contents", "MacOS"), { recursive: true });
  mkdirSync(path.join(app, "Contents", "Resources", "sub"), { recursive: true });
  writeFileSync(path.join(app, "Contents", "MacOS", "lumir"), "MACHO-synthetic-1");
  writeFileSync(path.join(app, "Contents", "Resources", "icon.icns"), "icon");
  writeFileSync(path.join(app, "Contents", "Resources", "sub", "a.txt"), "a");
  const bin = path.join(dir, "wt", "src-tauri", "target", "debug", "lumir");
  writeFileSync(bin, "MACHO-dev-1");
  return { dir, from: path.join(dir, "wt"), app, bin, dest: path.join(dir, "main", ".local", "acceptance", "test-build") };
}

function fakeOps(bundleId = ACCEPTANCE_BUNDLE_ID) {
  const calls = [];
  return {
    calls,
    ops: {
      readBundleId: () => bundleId,
      productBundleId: () => "com.lumir.app",
      copyApp: (src, dst) => { calls.push(["copy", src, dst]); cpSync(src, dst, { recursive: true }); },
      lsUnregister: (p) => calls.push(["-u", p]),
      lsRegister: (p) => calls.push(["-f", p]),
      commit: () => "c0ffee",
      now: () => "2027-01-01T00:00:00.000Z",
    },
  };
}

test("包标识闸：产品标识、随机后缀标识都拒绝，只放行验收标识", () => {
  assert.throws(() => assertTestBuildBundleId("com.lumir.app", "com.lumir.app"), /产品标识/);
  assert.throws(() => assertTestBuildBundleId(`${ACCEPTANCE_BUNDLE_ID}.session-x1`, "com.lumir.app"), /不是验收标识/);
  // 验收标识与产品标识撞上（配置被改坏）也拒绝
  assert.throws(() => assertTestBuildBundleId(ACCEPTANCE_BUNDLE_ID, ACCEPTANCE_BUNDLE_ID), /产品标识/);
  assertTestBuildBundleId(ACCEPTANCE_BUNDLE_ID, "com.lumir.app");
});

test("指纹：主程序或 Resources 任一字节变化都改变指纹；与文件枚举顺序无关", () => {
  const f = fixture();
  const a = buildFingerprint(f.app);
  assert.equal(a.kind, "app");
  writeFileSync(path.join(f.app, "Contents", "Resources", "sub", "a.txt"), "b");
  const b = buildFingerprint(f.app);
  assert.notEqual(a.fingerprint, b.fingerprint);
  assert.equal(a.executable, b.executable);
  writeFileSync(path.join(f.app, "Contents", "MacOS", "lumir"), "MACHO-synthetic-2");
  assert.notEqual(buildFingerprint(f.app).executable, b.executable);
  assert.equal(buildFingerprint(f.bin).kind, "dev");
  rmSync(f.dir, { recursive: true, force: true });
});

test("拷入 app：五步走通，先撤旧登记再拷再登记新位置，写 fingerprint.json", () => {
  const f = fixture();
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID, now: () => "t" });
  const { ops, calls } = fakeOps();
  const r = stage({ from: f.from, stage: f.dest, ops });
  assert.equal(r.staged, path.join(f.dest, "Lumir.app"));
  assert.equal(r.steps.length, 5);
  assert.deepEqual(calls.map((c) => c[0]), ["-u", "copy", "-f"]);
  assert.equal(calls[2][1], r.staged);
  const rec = JSON.parse(readFileSync(path.join(f.dest, "fingerprint.json"), "utf8"));
  assert.equal(rec.commit, "c0ffee");
  assert.equal(rec.from, f.from);
  assert.equal(rec.fingerprint, buildFingerprint(f.app).fingerprint);
  // 再拷一次：固定位置已有旧副本时先撤它的登记
  const again = fakeOps();
  stage({ from: f.from, stage: f.dest, ops: again.ops });
  assert.deepEqual(again.calls.map((c) => c[0]), ["-u", "-u", "copy", "-f"]);
  assert.equal(again.calls[0][1], r.staged);
  rmSync(f.dir, { recursive: true, force: true });
});

test("拷入 app：产品标识 / 缺构建记录 / 指纹不符都拒绝，且固定位置没有写入", () => {
  const f = fixture();
  assert.throws(() => stage({ from: f.from, stage: f.dest, ops: fakeOps("com.lumir.app").ops }), /产品标识/);
  assert.throws(() => stage({ from: f.from, stage: f.dest, ops: fakeOps().ops }), /缺构建指纹记录/);
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID });
  writeFileSync(path.join(f.app, "Contents", "MacOS", "lumir"), "MACHO-tampered");
  assert.throws(() => stage({ from: f.from, stage: f.dest, ops: fakeOps().ops }), /构建指纹不一致/);
  assert.equal(existsSync(path.join(f.dest, "Lumir.app")), false);
  assert.equal(existsSync(path.join(f.dest, "fingerprint.json")), false);
  rmSync(f.dir, { recursive: true, force: true });
});

test("拷入 dev：拷到固定路径 lumir 并写指纹", () => {
  const f = fixture();
  const r = stage({ from: f.from, kind: "dev", stage: f.dest, ops: fakeOps().ops });
  assert.equal(r.staged, path.join(f.dest, "lumir"));
  assert.equal(readFileSync(r.staged, "utf8"), "MACHO-dev-1");
  assert.equal(JSON.parse(readFileSync(path.join(f.dest, "fingerprint.json"), "utf8")).kind, "dev");
  rmSync(f.dir, { recursive: true, force: true });
});

test("启动前比对：固定位置指纹一致放行、不一致拒绝、缺记录拒绝；固定位置外不管", () => {
  const f = fixture();
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID });
  const { staged } = stage({ from: f.from, stage: f.dest, ops: fakeOps().ops });
  assert.equal(assertStagedFingerprint(staged, { stage: f.dest }).commit, "c0ffee");
  assert.equal(assertStagedFingerprint(f.app, { stage: f.dest }), null);
  writeFileSync(path.join(staged, "Contents", "Resources", "icon.icns"), "swapped");
  assert.throws(() => assertStagedFingerprint(staged, { stage: f.dest }), /拒绝启动/);
  rmSync(path.join(f.dest, "fingerprint.json"));
  assert.throws(() => assertStagedFingerprint(staged, { stage: f.dest }), /缺 fingerprint\.json/);
  rmSync(f.dir, { recursive: true, force: true });
});

test("build-bundle 的构建记录与 stage 的比对用同一份指纹", () => {
  const f = fixture();
  const rec = writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID, now: () => "t" });
  assert.deepEqual(JSON.parse(readFileSync(buildRecordPath(f.app), "utf8")), rec);
  assert.equal(rec.fingerprint, buildFingerprint(f.app).fingerprint);
  rmSync(f.dir, { recursive: true, force: true });
});

test("参数：缺 --from、--kind 越界、未知参数都报错", () => {
  assert.ok(parseArgs([]).error);
  assert.ok(parseArgs(["--from", "/x", "--kind", "zip"]).error);
  assert.ok(parseArgs(["--from", "/x", "--nope"]).error);
  assert.equal(parseArgs(["--from", "/x"]).kind, "app");
});
