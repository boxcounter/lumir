// scripts/acceptance/stage-test-build.test.mjs —— 测试版固定身份的自测（change add-preflight-human-steps-jan01）。
// 全程在临时目录里造合成 .app 结构；系统操作（读 plist、ditto、lsregister、git）一律注入假实现，
// 不碰真实 LaunchServices、不起任何 app。
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ACCEPTANCE_BUNDLE_ID } from "./lib/app.mjs";
import { writeBuildRecord } from "./build-bundle.mjs";
import { assertStagedFingerprint, assertTestBuildBundleId, buildFingerprint, buildRecordPath, parseArgs, recordPathFor, stage } from "./stage-test-build.mjs";

function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-stage-"));
  const app = path.join(dir, "wt", "src-tauri", "target", "debug", "bundle", "macos", "Lumir.app");
  const c = path.join(app, "Contents");
  mkdirSync(path.join(c, "MacOS"), { recursive: true });
  mkdirSync(path.join(c, "Resources", "sub"), { recursive: true });
  mkdirSync(path.join(c, "Frameworks", "X.framework", "Versions", "A"), { recursive: true });
  mkdirSync(path.join(c, "_CodeSignature"), { recursive: true });
  writeFileSync(path.join(c, "MacOS", "lumir"), "MACHO-synthetic-1");
  writeFileSync(path.join(c, "MacOS", "helper"), "MACHO-helper-1");
  writeFileSync(path.join(c, "Info.plist"), "<plist>acceptance</plist>");
  writeFileSync(path.join(c, "Resources", "icon.icns"), "icon");
  writeFileSync(path.join(c, "Resources", "sub", "a.txt"), "a");
  writeFileSync(path.join(c, "Frameworks", "X.framework", "Versions", "A", "X"), "fw-1");
  symlinkSync("A", path.join(c, "Frameworks", "X.framework", "Versions", "Current"));
  writeFileSync(path.join(c, "_CodeSignature", "CodeResources"), "sig-1");
  const bin = path.join(dir, "wt", "src-tauri", "target", "debug", "lumir");
  writeFileSync(bin, "MACHO-dev-1");
  return { dir, from: path.join(dir, "wt"), app, bin, dest: path.join(dir, "main", ".local", "acceptance", "test-build") };
}

function fakeOps({ bundleId = ACCEPTANCE_BUNDLE_ID, copyApp } = {}) {
  const calls = [];
  return {
    calls,
    ops: {
      readBundleId: () => bundleId,
      productBundleId: () => "com.lumir.app",
      copyApp: copyApp ?? ((src, dst) => { calls.push(["copy", src, dst]); cpSync(src, dst, { recursive: true, verbatimSymlinks: true }); }),
      lsUnregister: (p) => calls.push(["-u", p]),
      lsRegister: (p) => calls.push(["-f", p]),
      commit: () => "c0ffee",
      now: () => "2027-01-01T00:00:00.000Z",
    },
  };
}

const stagedApp = (f) => path.join(f.dest, "Lumir.app");
const stagedDev = (f) => path.join(f.dest, "lumir");

test("包标识闸：产品标识、随机后缀标识都拒绝，只放行验收标识", () => {
  assert.throws(() => assertTestBuildBundleId("com.lumir.app", "com.lumir.app"), /产品标识/);
  assert.throws(() => assertTestBuildBundleId(`${ACCEPTANCE_BUNDLE_ID}.session-x1`, "com.lumir.app"), /不是验收标识/);
  assert.throws(() => assertTestBuildBundleId(ACCEPTANCE_BUNDLE_ID, ACCEPTANCE_BUNDLE_ID), /产品标识/);
  assertTestBuildBundleId(ACCEPTANCE_BUNDLE_ID, "com.lumir.app");
});

test("指纹覆盖 Contents/ 下全部文件（Info.plist、MacOS 其他文件、Frameworks 含软链、Resources），只排除 _CodeSignature", () => {
  const f = fixture();
  const c = path.join(f.app, "Contents");
  const base = buildFingerprint(f.app).fingerprint;
  const changed = (file, body) => {
    const p = path.join(c, file);
    const before = readFileSync(p);
    writeFileSync(p, body);
    const fp = buildFingerprint(f.app).fingerprint;
    writeFileSync(p, before);
    return fp;
  };
  for (const file of ["Info.plist", "MacOS/helper", "Frameworks/X.framework/Versions/A/X", "Resources/sub/a.txt", "MacOS/lumir"]) {
    assert.notEqual(changed(file, "tampered"), base, file);
  }
  assert.equal(changed("_CodeSignature/CodeResources", "sig-2"), base, "签名目录不进指纹");
  // 软链指向变化也算
  rmSync(path.join(c, "Frameworks", "X.framework", "Versions", "Current"));
  symlinkSync("B", path.join(c, "Frameworks", "X.framework", "Versions", "Current"));
  assert.notEqual(buildFingerprint(f.app).fingerprint, base);
  // 多一个文件也算
  rmSync(path.join(c, "Frameworks", "X.framework", "Versions", "Current"));
  symlinkSync("A", path.join(c, "Frameworks", "X.framework", "Versions", "Current"));
  assert.equal(buildFingerprint(f.app).fingerprint, base);
  writeFileSync(path.join(c, "MacOS", "extra"), "x");
  assert.notEqual(buildFingerprint(f.app).fingerprint, base);
  assert.equal(buildFingerprint(f.bin).kind, "dev");
  rmSync(f.dir, { recursive: true, force: true });
});

test("拷入 app：五步走通，校验通过后才撤旧登记、替换、登记新位置，写 Lumir.app.fingerprint.json", () => {
  const f = fixture();
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID, now: () => "t" });
  const { ops, calls } = fakeOps();
  const r = stage({ from: f.from, stage: f.dest, ops });
  assert.equal(r.staged, stagedApp(f));
  assert.equal(r.steps.length, 5);
  assert.deepEqual(calls.map((c) => c[0]), ["copy", "-u", "-f"]);
  assert.equal(calls[2][1], r.staged);
  const rec = JSON.parse(readFileSync(recordPathFor(stagedApp(f)), "utf8"));
  assert.equal(rec.kind, "app");
  assert.equal(rec.commit, "c0ffee");
  assert.equal(rec.fingerprint, buildFingerprint(f.app).fingerprint);
  // 再拷一次：固定位置已有旧副本时先撤它的登记；临时目录不残留
  const again = fakeOps();
  stage({ from: f.from, stage: f.dest, ops: again.ops });
  assert.deepEqual(again.calls.map((c) => c[0]), ["copy", "-u", "-u", "-f"]);
  assert.equal(again.calls[1][1], r.staged);
  assert.deepEqual(readdirSync(f.dest).sort(), ["Lumir.app", "Lumir.app.fingerprint.json"]);
  rmSync(f.dir, { recursive: true, force: true });
});

test("拷入 app：产品标识 / 缺构建记录 / 指纹不符都拒绝，且固定位置没有写入", () => {
  const f = fixture();
  assert.throws(() => stage({ from: f.from, stage: f.dest, ops: fakeOps({ bundleId: "com.lumir.app" }).ops }), /产品标识/);
  assert.throws(() => stage({ from: f.from, stage: f.dest, ops: fakeOps().ops }), /缺构建指纹记录/);
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID });
  writeFileSync(path.join(f.app, "Contents", "MacOS", "lumir"), "MACHO-tampered");
  assert.throws(() => stage({ from: f.from, stage: f.dest, ops: fakeOps().ops }), /构建指纹不一致/);
  assert.equal(existsSync(stagedApp(f)), false);
  assert.equal(existsSync(recordPathFor(stagedApp(f))), false);
  rmSync(f.dir, { recursive: true, force: true });
});

test("拷贝不完整：先在临时目录校验，失败时固定位置里原有的副本与记录原样不动、系统登记不动", () => {
  const f = fixture();
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID });
  stage({ from: f.from, stage: f.dest, ops: fakeOps().ops });
  const oldRecord = readFileSync(recordPathFor(stagedApp(f)), "utf8");
  const oldFp = buildFingerprint(stagedApp(f)).fingerprint;
  // 拷贝漏掉一个文件
  const broken = fakeOps({ copyApp: (src, dst) => { cpSync(src, dst, { recursive: true, verbatimSymlinks: true }); rmSync(path.join(dst, "Contents", "Resources", "icon.icns")); } });
  assert.throws(() => stage({ from: f.from, stage: f.dest, ops: broken.ops }), /拷贝不完整/);
  assert.deepEqual(broken.calls, [], "校验没过就不该碰系统登记");
  assert.equal(readFileSync(recordPathFor(stagedApp(f)), "utf8"), oldRecord);
  assert.equal(buildFingerprint(stagedApp(f)).fingerprint, oldFp);
  assert.ok(assertStagedFingerprint(stagedApp(f), { stage: f.dest }));
  assert.deepEqual(readdirSync(f.dest).sort(), ["Lumir.app", "Lumir.app.fingerprint.json"], "临时目录不残留");
  rmSync(f.dir, { recursive: true, force: true });
});

test("拷入 dev：拷到固定路径 lumir 并写 lumir.fingerprint.json", () => {
  const f = fixture();
  const r = stage({ from: f.from, kind: "dev", stage: f.dest, ops: fakeOps().ops });
  assert.equal(r.staged, stagedDev(f));
  assert.equal(readFileSync(r.staged, "utf8"), "MACHO-dev-1");
  assert.equal(JSON.parse(readFileSync(recordPathFor(stagedDev(f)), "utf8")).kind, "dev");
  assert.ok(assertStagedFingerprint(stagedDev(f), { stage: f.dest }));
  rmSync(f.dir, { recursive: true, force: true });
});

test("先拷 app 再拷 dev：两份记录互不覆盖，app 仍能起（反之亦然）", () => {
  const f = fixture();
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID });
  stage({ from: f.from, stage: f.dest, ops: fakeOps().ops });
  stage({ from: f.from, kind: "dev", stage: f.dest, ops: fakeOps().ops });
  assert.ok(assertStagedFingerprint(stagedApp(f), { stage: f.dest }), "拷过 dev 之后 app 仍能起");
  assert.ok(assertStagedFingerprint(path.join(stagedApp(f), "Contents", "MacOS", "lumir"), { stage: f.dest }), "按 .app 内程序路径也能起");
  assert.ok(assertStagedFingerprint(stagedDev(f), { stage: f.dest }));
  stage({ from: f.from, stage: f.dest, ops: fakeOps().ops });
  assert.ok(assertStagedFingerprint(stagedDev(f), { stage: f.dest }), "再拷 app 之后 dev 仍能起");
  rmSync(f.dir, { recursive: true, force: true });
});

test("启动前比对：一致放行、被替换拒绝、缺记录拒绝；固定位置外不管", () => {
  const f = fixture();
  writeBuildRecord(f.app, { bundleId: ACCEPTANCE_BUNDLE_ID });
  const { staged } = stage({ from: f.from, stage: f.dest, ops: fakeOps().ops });
  assert.equal(assertStagedFingerprint(staged, { stage: f.dest }).commit, "c0ffee");
  assert.equal(assertStagedFingerprint(f.app, { stage: f.dest }), null);
  writeFileSync(path.join(staged, "Contents", "Info.plist"), "<plist>swapped</plist>");
  assert.throws(() => assertStagedFingerprint(staged, { stage: f.dest }), /拒绝启动/);
  rmSync(recordPathFor(staged));
  assert.throws(() => assertStagedFingerprint(staged, { stage: f.dest }), /缺 Lumir\.app\.fingerprint\.json/);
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
