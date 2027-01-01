// scripts/acceptance/drivers/dsh/consent.test.mjs —— DSH 授权预检适配的自测（change add-preflight-human-steps-jan01）。
// 全程用临时目录里的合成存储，不读真实 ~/.dsh。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { appRootOf, classify, consentId, dshConsentAdapter, identityFor, makePort, matchingGroup, readStore } from "./consent.mjs";

const BUNDLE = "com.lumir.app.acceptance";
// 样本哈希由 shasum -a 256 独立算出；改公式即红。
const BUNDLE_HASH = "54fe1b89fceaa694c0adafaafadcfaa922eaabab23db829f6f12ac49dcf50ae4";
const PATH_HASH = "1b098b1ac93a032eadd60b3f28bb4d343d1272cb7c6ca06386a557d99559a1e5";
const ident = (id) => ({ id, name: "x" });

function home(global, { name, version = 1, extra = [] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-consent-"));
  const storages = path.join(dir, "storages");
  mkdirSync(storages);
  const unit = name ?? "cua_permissions_" + "ab".repeat(32);
  if (global !== undefined) {
    const body = typeof global === "string" ? global : JSON.stringify({ unit: { name: unit, version }, global, tables: {} });
    writeFileSync(path.join(storages, unit + ".json"), body);
  }
  for (const n of extra) writeFileSync(path.join(storages, n), "{}");
  return dir;
}

test("身份公式：包标识与路径两个样本哈希钉死", () => {
  assert.equal(consentId({ bundleId: BUNDLE }), BUNDLE_HASH);
  assert.equal(consentId({ executablePath: "/opt/example/lumir" }, (p) => p), PATH_HASH);
  // 有包标识时路径不参与
  assert.equal(consentId({ bundleId: BUNDLE, executablePath: "/anything" }, (p) => p), BUNDLE_HASH);
});

test("identityFor：.app 内程序按包标识，裸二进制按解析软链后的路径", () => {
  const app = identityFor("/w/Lumir.app/Contents/MacOS/lumir", { readPlistId: () => BUNDLE });
  assert.deepEqual(app, { keyedBy: "bundle-id", key: BUNDLE, id: BUNDLE_HASH });
  assert.equal(appRootOf("/w/Lumir.app"), "/w/Lumir.app");
  assert.equal(appRootOf("/w/target/debug/lumir"), null);
  const bin = identityFor("/link/lumir", { realpath: () => "/opt/example/lumir" });
  assert.deepEqual(bin, { keyedBy: "path", key: "/opt/example/lumir", id: PATH_HASH });
  assert.throws(() => identityFor("/w/Lumir.app", { readPlistId: () => null }), /包标识/);
});

const A = "a".repeat(64), B = "b".repeat(64), C = "c".repeat(64);
const app = (id, over = {}) => ({ revoked: 0, sessions: {}, ...over });

test("classify：五种状态各一例", () => {
  const state = { migrated: true, applications: {
    [A]: app(A, { always: ident(A) }),
    [B]: app(B, { sessions: { s1: { identity: ident(B), decision: "allow", revision: 1 } } }),
    [C]: app(C, { alwaysDeny: ident(C) }),
  } };
  assert.equal(classify(state, A), "always");
  assert.equal(classify(state, B), "other-session");
  assert.equal(classify(state, B, "s1"), "session");
  assert.equal(classify(state, C), "denied");
  assert.equal(classify(state, "d".repeat(64)), "unapproved");
  // 只有 ask / deny 的会话记录不算「某会话允许」
  const onlyAsk = { applications: { [A]: app(A, { sessions: { s: { identity: ident(A), decision: "ask", revision: 1 } } }) } };
  assert.equal(classify(onlyAsk, A), "unapproved");
});

test("分组：经 attributes[cua.id] 连成组，组内 alwaysDeny 压过 always", () => {
  const state = { applications: {
    [A]: app(A, { attributes: { "cua.id": [A, B] } }),
    [B]: app(B, { always: ident(B) }),
    [C]: app(C, { attributes: { "cua.id": [C, A] }, alwaysDeny: ident(C) }),
  } };
  assert.equal(matchingGroup(state.applications, A).length, 3);
  assert.equal(classify(state, A), "denied");
  delete state.applications[C];
  assert.equal(classify(state, A), "always");
});

test("分组：传递连接要多轮才连得上时也连成组（存储顺序靠前的成员经后面的成员间接相连）", () => {
  const D = "d".repeat(64), E = "e".repeat(64);
  // 键顺序：E 在前，它只与 D 共享 cua.id；D 在后，与目标 A 相连。第一轮只连上 D，第二轮才连上 E。
  const applications = {
    [E]: app(E, { attributes: { "cua.id": [E, D] }, alwaysDeny: ident(E) }),
    [D]: app(D, { attributes: { "cua.id": [D, A] } }),
  };
  assert.equal(matchingGroup(applications, A).length, 2);
  assert.equal(classify({ applications }, A), "denied");
});

test("readStore：缺文件 / 坏 JSON / 两份文件 / 未知版本 / 单元头不对 / 缺 applications 都不读", () => {
  const cases = [
    [home(undefined), /没有授权存储文件/],
    [home("{not json"), /不是合法 JSON/],
    [home({ migrated: true, applications: {} }, { extra: ["cua_permissions_" + "cd".repeat(32) + ".json"] }), /2 份/],
    [home({ migrated: true, applications: {} }, { version: 2 }), /版本是 2/],
    [(() => { const d = home(undefined); writeFileSync(path.join(d, "storages", "cua_permissions_" + "ef".repeat(32) + ".json"), JSON.stringify({ unit: { name: "other", version: 1 }, global: { applications: {} } })); return d; })(), /单元头/],
    [home({ migrated: true }), /缺 global\.applications/],
    [home({ migrated: true, applications: { [A]: { revoked: 0, sessions: { s: { identity: ident(A), decision: "maybe", revision: 0 } } } } }), /未知会话决定/],
    [home({ migrated: "yes", applications: {} }), /migrated 不是布尔值/],
    [home({ migrated: true, applications: { [A]: { revoked: 0, always: ident(B), sessions: {} } } }), /always\.id 与所在键不一致/],
    [home({ migrated: true, applications: { [A]: { revoked: 0, alwaysDeny: ident(B), sessions: {} } } }), /alwaysDeny\.id 与所在键不一致/],
    [home({ migrated: true, applications: { [A]: { revoked: 0, sessions: { s: { identity: ident(B), decision: "allow", revision: 1 } } } } }), /identity\.id 与所在键不一致/],
    [home({ migrated: true, applications: { [A]: { revoked: 0, always: ident(A), alwaysDeny: ident(A), sessions: {} } } }), /既总是允许又总是拒绝/],
    [home({ migrated: true, applications: {} }, { version: 1, name: undefined }), null],
  ];
  for (const [dir, re] of cases) {
    const r = readStore(dir);
    if (re === null) {
      // 对照组：同一写法的合法存储必须读得懂，否则上面的「不读」可能只是 fixture 本身坏了
      assert.equal(r.ok, true, r.reason);
      rmSync(dir, { recursive: true, force: true });
      continue;
    }
    assert.equal(r.ok, false);
    assert.match(r.reason, re);
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(readStore(path.join(tmpdir(), "lumir-consent-nonexistent-" + process.pid)).ok, false);
});

test("port：读不懂的存储一律未知、绝不报已批；读得懂按公式分类", async () => {
  const bad = home(JSON.stringify({ unit: { name: "cua_permissions_" + "ab".repeat(32), version: 9 }, global: { applications: { [BUNDLE_HASH]: { revoked: 0, always: ident(BUNDLE_HASH), sessions: {} } } } }));
  const deps = { readPlistId: () => BUNDLE, realpath: (p) => p };
  const t = [{ path: "/w/Lumir.app" }];
  const r1 = await makePort({ DSH_HOME: bad }, deps).read(t);
  assert.equal(r1[0].status, "unknown");
  const good = home({ migrated: true, applications: { [BUNDLE_HASH]: { revoked: 0, always: ident(BUNDLE_HASH), sessions: {} } } });
  const r2 = await makePort({ DSH_HOME: good }, deps).read([...t, { path: "/opt/example/lumir" }]);
  assert.deepEqual(r2.map((r) => r.status), ["always", "unapproved"]);
  assert.deepEqual(r2.map((r) => r.keyedBy), ["bundle-id", "path"]);
  // DSH 自己判不合法的存储（always.id 与键不一致）：即使目标 id 命中这条记录，也只报未知
  const mismatch = home({ migrated: true, applications: { [BUNDLE_HASH]: { revoked: 0, always: ident(A), sessions: {} } } });
  assert.equal((await makePort({ DSH_HOME: mismatch }, deps).read(t))[0].status, "unknown");
  const both = home({ migrated: true, applications: { [BUNDLE_HASH]: { revoked: 0, always: ident(BUNDLE_HASH), alwaysDeny: ident(BUNDLE_HASH), sessions: {} } } });
  assert.equal((await makePort({ DSH_HOME: both }, deps).read(t))[0].status, "unknown");
  rmSync(mismatch, { recursive: true, force: true });
  rmSync(both, { recursive: true, force: true });
  // 算不出身份（裸二进制路径不存在）⇒ 未知
  const r3 = await makePort({ DSH_HOME: good }).read([{ path: path.join(good, "missing-bin") }]);
  assert.equal(r3[0].status, "unknown");
  for (const d of [bad, good]) rmSync(d, { recursive: true, force: true });
});

test("detect：有 DSH 环境变量才认领", () => {
  assert.equal(dshConsentAdapter.detect({}), null);
  assert.equal(dshConsentAdapter.detect({ DSH_HOME: "/x" }).name, "dsh");
  assert.equal(dshConsentAdapter.detect({ DSH_SESSION_ID: "s" }).name, "dsh");
});
