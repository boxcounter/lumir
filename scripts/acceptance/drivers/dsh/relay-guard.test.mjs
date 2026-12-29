// 转接闸口的对账自测（node:test，零新增依赖）。全部用假 cua / 假进程路径 / 假 bundle id，不碰真实系统。
// 每条放行判据都配判红的反例（REVIEW.md「断言等价于子串」条同族：判据必须能判红）。

import assert from "node:assert/strict";
import test from "node:test";

import { ACCEPTANCE_BUNDLE_ID_RE, RelayGuardError, createGuardedCua, createTargetGuard } from "./relay-guard.mjs";

const BUNDLE = "/private/tmp/lumir-acceptance/Lumir.app";
const DAILY = "/Applications/Lumir.app";
const NC = "/System/Library/CoreServices/NotificationCenter.app";

function fakes({ apps = [], paths = {}, infos = {} } = {}) {
  const calls = [];
  return {
    calls,
    cua: {
      listApps: async () => apps,
      getApp: async (selector) => {
        calls.push(selector);
        return { appHandle: "handle:" + selector };
      },
      findApps: async () => apps,
      getState: async () => ({ apps }),
      getCapabilities: async () => ({ platform: "macos" }),
      launchApp: async () => {
        throw new Error("launchApp 不该被调用");
      },
    },
    readProcessPath: (pid) => paths[pid] ?? null,
    readBundleInfo: (appPath) => infos[appPath] ?? null,
    realpath: (p) => p,
  };
}

const daily = { id: "com.lumir.app", identity: DAILY, pid: 14051, isRunning: true, displayName: "Lumir" };
const testBuild = { id: "com.lumir.app.acceptance", identity: BUNDLE, pid: 4242, isRunning: true, displayName: "Lumir" };
const infos = {
  [BUNDLE]: { bundleId: "com.lumir.app.acceptance", executable: "lumir" },
  [DAILY]: { bundleId: "com.lumir.app", executable: "lumir" },
};

function guardWith(extra = {}, opts = {}) {
  const f = fakes({ apps: [daily, testBuild], infos, ...extra });
  return { ...f, guard: createTargetGuard({ cua: f.cua, declaredBundlePath: BUNDLE, realpath: f.realpath, readProcessPath: f.readProcessPath, readBundleInfo: f.readBundleInfo, ...opts }) };
}

test("验收 id 形态：固定 id 与带后缀的专用 id 放行，产品 id 与近似串判红", () => {
  assert.equal(ACCEPTANCE_BUNDLE_ID_RE.test("com.lumir.app.acceptance"), true);
  assert.equal(ACCEPTANCE_BUNDLE_ID_RE.test("com.lumir.app.acceptance.session-4epb5fne"), true);
  assert.equal(ACCEPTANCE_BUNDLE_ID_RE.test("com.lumir.app"), false);
  assert.equal(ACCEPTANCE_BUNDLE_ID_RE.test("com.lumir.app.acceptanceX"), false);
  assert.equal(ACCEPTANCE_BUNDLE_ID_RE.test("com.lumir.app.acceptance."), false);
  assert.equal(ACCEPTANCE_BUNDLE_ID_RE.test("com.lumir.app.Acceptance"), false);
  assert.equal(ACCEPTANCE_BUNDLE_ID_RE.test("com.lumir.app.acceptance/../com.lumir.app"), false);
});

test("声明的测试版：清单里的 pid（identity 就是声明路径）放行，原样传给 cua.getApp", async () => {
  const { guard, cua, calls } = guardWith();
  const app = await createGuardedCua({ cua, guard }).getApp("4242");
  assert.equal(app.appHandle, "handle:4242");
  assert.deepEqual(calls, ["4242"]);
  assert.equal(guard.stats.acceptance, 1);
  assert.equal(guard.stats.denied, 0);
});

test("反例：日常版 pid 判红，且 cua.getApp 没被调用", async () => {
  const { guard, cua, calls } = guardWith();
  await assert.rejects(() => guard.resolve("14051"), RelayGuardError);
  await assert.rejects(() => createGuardedCua({ cua, guard }).getApp("14051"), /不是声明的验收目标/);
  assert.deepEqual(calls, []);
  assert.equal(guard.stats.denied, 2);
  assert.match(guard.stats.denials[0].reason, /com\.lumir\.app/);
});

test("声明写成 .app 内的二进制（套件的另一种合法写法）等价于 .app 根", async () => {
  const f = fakes({ apps: [daily, testBuild], infos });
  const guard = createTargetGuard({
    cua: f.cua,
    declaredBundlePath: BUNDLE + "/Contents/MacOS/lumir",
    realpath: f.realpath,
    readProcessPath: f.readProcessPath,
    readBundleInfo: f.readBundleInfo,
  });
  assert.equal(await guard.resolve("4242"), "4242");
  await assert.rejects(() => guard.resolve("14051"), RelayGuardError);
});
test("声明路径本身不是验收测试版：产品 id / 读不到 id / 非绝对路径，构造即判红", () => {
  for (const [declared, id] of [[DAILY, "com.lumir.app"], [BUNDLE, null], [BUNDLE, "com.example.lumir"]]) {
    const f = fakes({ apps: [daily], infos: { [declared]: id === null ? null : { bundleId: id, executable: "lumir" } } });
    assert.throws(
      () => createTargetGuard({ cua: f.cua, declaredBundlePath: declared, realpath: f.realpath, readProcessPath: f.readProcessPath, readBundleInfo: f.readBundleInfo }),
      RelayGuardError,
      `应拒绝 ${declared}（id=${id}）`,
    );
  }
  const f = fakes({ infos });
  assert.throws(() => createTargetGuard({ cua: f.cua, declaredBundlePath: "Lumir.app", realpath: f.realpath, readProcessPath: f.readProcessPath, readBundleInfo: f.readBundleInfo }), /绝对路径/);
  assert.throws(() => createTargetGuard({ cua: f.cua, realpath: f.realpath, readProcessPath: f.readProcessPath, readBundleInfo: f.readBundleInfo }), /必须且只能声明一种目标/);
});

test("清单外的 pid：只认声明测试版的主程序与放行的系统界面进程", async () => {
  const { guard } = guardWith({
    apps: [daily],
    paths: {
      777: BUNDLE + "/Contents/MacOS/lumir",
      778: NC + "/Contents/MacOS/NotificationCenter",
      779: "/System/Library/CoreServices/MenuBarAgent.app/Contents/MacOS/MenuBarAgent",
      780: "/tmp/NotificationCenter",
      781: DAILY + "/Contents/MacOS/lumir",
      782: BUNDLE + "/Contents/MacOS/other",
    },
  });
  assert.equal(await guard.resolve("777"), "777");
  assert.equal(await guard.resolve("778"), NC);
  assert.equal(await guard.resolve("779"), "/System/Library/CoreServices/MenuBarAgent.app");
  await assert.rejects(() => guard.resolve("780"), /既不是声明的验收测试版也不是放行的系统界面进程/);
  await assert.rejects(() => guard.resolve("781"), /既不是声明的验收测试版也不是放行的系统界面进程/);
  await assert.rejects(() => guard.resolve("782"), /既不是声明的验收测试版也不是放行的系统界面进程/);
  await assert.rejects(() => guard.resolve("783"), /不在场/);
  assert.deepEqual([guard.stats.acceptance, guard.stats.systemUi, guard.stats.denied], [1, 2, 4]);
});

test("主程序名读不到：清单外的测试版 pid 一律判红（不放宽到 bundle 里的别的可执行文件）", async () => {
  const f = fakes({ apps: [daily], paths: { 777: BUNDLE + "/Contents/MacOS/lumir" }, infos: { [BUNDLE]: { bundleId: "com.lumir.app.acceptance", executable: null } } });
  const guard = createTargetGuard({ cua: f.cua, declaredBundlePath: BUNDLE, realpath: f.realpath, readProcessPath: f.readProcessPath, readBundleInfo: f.readBundleInfo });
  await assert.rejects(() => guard.resolve("777"), /既不是声明的验收测试版也不是放行的系统界面进程/);
});
test("allowSystemUi=false：系统界面进程一律判红（pid 与路径两种选择子）", async () => {
  const { guard } = guardWith({ apps: [daily], paths: { 778: NC + "/Contents/MacOS/NotificationCenter" } }, { allowSystemUi: false });
  await assert.rejects(() => guard.resolve("778"), RelayGuardError);
  await assert.rejects(() => guard.resolve(NC), RelayGuardError);
  assert.equal(guard.stats.systemUi, 0);
});

test("非数字选择子：声明的 bundle id / 路径与系统界面路径放行，其余判红", async () => {
  const { guard } = guardWith();
  assert.equal(await guard.resolve("com.lumir.app.acceptance"), "com.lumir.app.acceptance");
  assert.equal(await guard.resolve(BUNDLE), BUNDLE);
  assert.equal(await guard.resolve(NC), NC);
  for (const bad of ["com.lumir.app", DAILY, "Lumir", "com.apple.finder", "/System/Library/CoreServices/Finder.app", ""]) {
    await assert.rejects(() => guard.resolve(bad), RelayGuardError, `应拒绝 ${JSON.stringify(bad)}`);
  }
});

test("顶层只放行 getApp 与只读发现：launchApp 等在读取属性时就判红", async () => {
  const { guard, cua } = guardWith();
  const guarded = createGuardedCua({ cua, guard });
  assert.deepEqual(await guarded.listApps(), [daily, testBuild]);
  assert.deepEqual(await guarded.findApps(), [daily, testBuild]);
  assert.deepEqual(await guarded.getState(), { apps: [daily, testBuild] });
  assert.deepEqual(await guarded.getCapabilities(), { platform: "macos" });
  for (const prop of ["launchApp", "activate", "screenshot", "listWindows", "getApp "]) {
    assert.throws(() => guarded[prop], RelayGuardError, `应拒绝 cua.${prop}`);
  }
  assert.equal("launchApp" in guarded, false);
});

test("开发版声明：只放行本仓库的裸二进制 pid，日常版与别的路径判红", async () => {
  const DEV = "/repo/src-tauri/target/debug/lumir";
  const f = fakes({
    apps: [daily, { id: "4242", identity: null, pid: 4242, isRunning: true, displayName: "lumir" }],
    paths: { 4242: DEV, 777: DEV, 778: "/elsewhere/target/debug/lumir", 779: DAILY + "/Contents/MacOS/lumir" },
  });
  const guard = createTargetGuard({ cua: f["cua"], declaredDevBinary: DEV, realpath: f.realpath, readProcessPath: f.readProcessPath, readBundleInfo: f.readBundleInfo });
  assert.equal(await guard.resolve("4242"), "4242");
  assert.equal(await guard.resolve("777"), "777");
  assert.equal(await guard.resolve(DEV), DEV);
  await assert.rejects(() => guard.resolve("14051"), /不是声明的验收目标/);
  await assert.rejects(() => guard.resolve("778"), /既不是声明的验收测试版也不是放行的系统界面进程/);
  await assert.rejects(() => guard.resolve("779"), /既不是声明的验收测试版也不是放行的系统界面进程/);
  await assert.rejects(() => guard.resolve("com.lumir.app"), RelayGuardError);
});

test("声明形态：两种都声明、两种都不声明、指向 .app 内的「开发版」、非绝对路径，一律构造即判红", () => {
  const f = fakes({ infos });
  const make = (opts) => createTargetGuard({ cua: f["cua"], realpath: f.realpath, readProcessPath: f.readProcessPath, readBundleInfo: f.readBundleInfo, ...opts });
  assert.throws(() => make({}), /必须且只能声明一种目标/);
  assert.throws(() => make({ declaredBundlePath: BUNDLE, declaredDevBinary: "/repo/src-tauri/target/debug/lumir" }), /必须且只能声明一种目标/);
  assert.throws(() => make({ declaredDevBinary: DAILY + "/Contents/MacOS/lumir" }), /不是裸二进制/);
  assert.throws(() => make({ declaredDevBinary: "/repo/src-tauri/target/debug/other" }), /不是裸二进制/);
  assert.throws(() => make({ declaredDevBinary: "target/debug/lumir" }), /不是绝对路径/);
  assert.throws(() => make({ declaredBundlePath: "Lumir.app" }), /不是绝对路径/);
});
