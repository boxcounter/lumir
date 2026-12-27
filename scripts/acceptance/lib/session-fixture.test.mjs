// scripts/acceptance/lib/session-fixture.test.mjs —— 会话内验收隔离环境的自测（change add-session-acceptance-dec25）。
//
// 纪律：全程对临时目录跑——不碰真实隔离 token（/tmp/lumir-acceptance-isolate）、不碰真实跑批锁
// （/tmp/lumir-acceptance-rmachine.lock）、不跑 cargo / codesign / GUI、不启动任何应用。
// 旧标记内容只用合成字符串；断言不打印/不泄露任何真实旧标记内容。
//
// 跑法：node --test scripts/acceptance/lib/session-fixture.test.mjs
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { assertSessionBundleId } from "../build-bundle.mjs";
import { BUNDLE_ISOLATION_TOKEN, fixturesDir, writeBundleIsolation } from "./app.mjs";
import { NO_STARTUP_FOCUS_ENV } from "./delivery.mjs";
import {
  SESSION_ENV_KEYS,
  assertSessionBundle,
  assertSessionIsolationReady,
  assertTokenLayout,
  assertTokenStat,
  isAcceptanceEnvLayout,
  readLSEnvironmentNoStartupFocus,
  restoreEnv,
  switchEnv,
  takeoverIsolationToken,
  verifyStillOwned,
  withSessionFixtureImpl,
} from "./session-fixture.mjs";

const SESSION_ID = "com.lumir.app.acceptance.session-abc12345";
const MACHO64 = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0x00, 0x00, 0x01]);
const goodBinary = () => Buffer.concat([MACHO64, Buffer.from(`\0pad\0${BUNDLE_ISOLATION_TOKEN}\0tail`)]);

// ── bundle id 形态 ───────────────────────────────────────────────────────────────

test("assertSessionBundleId：合法会话 id 通过、其余形态必红", () => {
  assert.equal(assertSessionBundleId(SESSION_ID), SESSION_ID);
  assert.equal(assertSessionBundleId("com.lumir.app.acceptance.session-0a1b2c"), "com.lumir.app.acceptance.session-0a1b2c");
  for (const bad of [
    "com.lumir.app.acceptance",
    "com.lumir.app",
    "com.lumir.app.acceptance.session-UPPER12",
    "com.lumir.app.acceptance.session-a",
    `com.lumir.app.acceptance.session-${'a'.repeat(33)}`,
    "com.lumir.app.acceptance.session-abc!def",
    "",
    null,
  ]) assert.throws(() => assertSessionBundleId(bad), /LUMIR_ACCEPTANCE_BUNDLE_ID/, `应拒绝 ${JSON.stringify(bad)}`);
});

// ── token 布局与 inode 形态 ──────────────────────────────────────────────────────

test("isAcceptanceEnvLayout：只认 acceptance/env 与 acceptance/<run>/env", () => {
  for (const ok of [
    "/x/.local/acceptance/env",
    "/r/acceptance/run-1/env",
    "/a/b/acceptance/session-abc12345/env",
    "/x/acceptance/./env",
  ]) assert.equal(isAcceptanceEnvLayout(ok), true, ok);
  for (const bad of [
    "acceptance/env",
    "/x/acceptance/env/lumir",
    "/x/other/env",
    "/x/acceptance/a/b/env",
    "/x/acceptance",
    "/env",
    "",
  ]) assert.equal(isAcceptanceEnvLayout(bad), false, bad);
});

test("assertTokenLayout：单行绝对路径通过，其余必红", () => {
  assertTokenLayout("/x/acceptance/env\n");
  assertTokenLayout("/x/acceptance/session-1/env");
  for (const [label, content] of [
    ["空", "   \n"],
    ["多行", "/x/acceptance/env\n/other\n"],
    ["相对", "acceptance/env\n"],
    ["非验收布局", "/home/u/.config/lumir\n"],
  ]) assert.throws(() => assertTokenLayout(content), /隔离 token/, label);
});

test("assertTokenStat：普通文件本人所有通过，符号链接/目录/他人所有必红", () => {
  assertTokenStat({ isSymbolicLink: () => false, isFile: () => true, uid: 501 }, { uid: 501 });
  assert.throws(() => assertTokenStat({ isSymbolicLink: () => true, isFile: () => true, uid: 501 }, { uid: 501 }), /符号链接/);
  assert.throws(() => assertTokenStat({ isSymbolicLink: () => false, isFile: () => false, uid: 501 }, { uid: 501 }), /普通文件/);
  assert.throws(() => assertTokenStat({ isSymbolicLink: () => false, isFile: () => true, uid: 502 }, { uid: 501 }), /本人所有/);
});

// ── token 硬链接接管与还原 ───────────────────────────────────────────────────────

// 与机器共享的标记无关：每个用例各有私有父目录。新一次尝试不持有上一次的 JS 对象。
function isolationSample(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "session-guard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "token");
  const env = name => path.join(dir, ".local", "acceptance", name, "env");
  return { dir, file, env, pending: `${file}.session-pending` };
}

test("中断保护：只读检查不建记录，干净的新旧初态可连续运行", async t => {
  for (const prior of [true, false]) {
    const { file, env, pending } = isolationSample(t);
    const old = env("session-ABC123"); // 合法的独立入口也可能使用这个名字。
    if (prior) await writeBundleIsolation({ tokenFile: file, env: old });
    const ino = prior && lstatSync(file).ino;
    for (const batch of ["one", "two"]) {
      await assertSessionIsolationReady(file);
      assert.equal(existsSync(pending), false);
      const cur = await takeoverIsolationToken(file, env(batch));
      await assert.rejects(assertSessionIsolationReady(file), /未完成/);
      await cur.verify();
      await cur.restore();
      assert.equal(existsSync(pending), false);
      assert.equal(existsSync(file), prior);
      if (prior) {
        assert.equal(lstatSync(file).ino, ino);
        assert.equal(readFileSync(file, "utf8"), old + "\n");
      }
    }
    await assertSessionIsolationReady(file);
  }
});

test("中断保护：并发接管只成功一次；记录移位后不把多链接标记认作原件", async t => {
  const { file, env, pending } = isolationSample(t);
  const attempts = await Promise.allSettled(["one", "two"].map(n => takeoverIsolationToken(file, env(n))));
  const winners = attempts.filter(r => r.status === "fulfilled");
  assert.equal(winners.length, 1);
  const cur = winners[0].value;
  await cur.verify();
  renameSync(pending, pending + "-aside");
  await assert.rejects(cur.verify());
  await assert.rejects(cur.restore());
  await assert.rejects(assertSessionIsolationReady(file), /链接/);
  await assert.rejects(takeoverIsolationToken(file, env("three")), /链接/);
  assert.equal(readFileSync(file, "utf8"), cur.round.value);
});

test("中断保护：额外写入可改变原件和硬链接，但不能覆盖私有原值或授权恢复", async t => {
  const { link } = await import("node:fs/promises");
  const { file, env, pending } = isolationSample(t);
  await writeBundleIsolation({ tokenFile: file, env: env("original") });
  const original = readFileSync(file, "utf8");
  const backup = path.join(pending, "token");
  await assert.rejects(takeoverIsolationToken(file, env("one"), { link: async (src, dst) => {
    await link(src, dst);
    if (dst === backup) await writeBundleIsolation({ tokenFile: file, env: env("external") });
  } }), /改写/);
  for (const p of [file, backup]) assert.equal(readFileSync(p, "utf8"), env("external") + "\n");
  const prior = path.join(pending, "prior");
  assert.equal(readFileSync(prior, "utf8"), original);
  assert.notEqual(lstatSync(prior).ino, lstatSync(backup).ino);
  assert.equal(lstatSync(prior).mode & 0o077, 0);
  await assert.rejects(takeoverIsolationToken(file, env("two")), /未完成/);
  assert.equal(readFileSync(file, "utf8"), env("external") + "\n");
});

test("中断保护：独立留证被替换后不还原、不删除、不外泄内容", async t => {
  const { dir, file, env, pending } = isolationSample(t);
  writeFileSync(file, env("original"));
  const held = await takeoverIsolationToken(file, env("one"));
  const prior = path.join(pending, "prior");
  assert.equal(readFileSync(prior, "utf8"), env("original"));
  const external = path.join(dir, "external");
  writeFileSync(external, "untrusted-value");
  renameSync(external, prior);
  await assert.rejects(held.restore(), e => /替换/.test(e.message) && !e.message.includes("untrusted-value"));
  assert.equal(readFileSync(prior, "utf8"), "untrusted-value");
  assert.equal(readFileSync(held.backupPath, "utf8"), env("original"));
  assert.equal(readFileSync(file, "utf8"), held.round.value);
});

test("中断保护：原标记刚还原又被改写时不得解除记录", async t => {
  const { unlink } = await import("node:fs/promises");
  for (const prior of [true, false]) {
    const { file, env, pending } = isolationSample(t);
    if (prior) writeFileSync(file, env("prior"));
    const held = await takeoverIsolationToken(file, env("one"), { unlink: async p => {
      await unlink(p);
      if (p === path.join(pending, "next")) writeFileSync(file, env("other"));
    } });
    await assert.rejects(held.restore());
    assert.equal(readFileSync(file, "utf8"), env("other"));
    await assert.rejects(takeoverIsolationToken(file, env("two")), /未完成/);
  }
});

test("中断保护：进程退出后即使换了会话，锁内仍拒绝再次接管", async t => {
  const { spawnSync } = await import("node:child_process");
  const module = new URL("./session-fixture.mjs", import.meta.url).href;
  for (const prior of [true, false]) {
    const { dir, file, env } = isolationSample(t);
    if (prior) writeFileSync(file, env("session-ABC123") + "\n");
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", [
      `import { takeoverIsolationToken } from ${JSON.stringify(module)};`,
      "await takeoverIsolationToken(process.argv[1], process.argv[2]);",
      "process.exit(86);", // 只结束此用例自身，模拟来不及执行 finally。
    ].join("\n"), file, env("interrupted")], { encoding: "utf8", timeout: 15000 });
    assert.equal(child.status, 86, child.stderr);
    const held = lstatSync(file);
    assert.equal(readFileSync(file, "utf8"), env("interrupted") + "\n");
    const { deps, events } = stubDeps(dir, { overrides: { tokenFile: file, takeoverToken: takeoverIsolationToken } });
    const args = { sessionRoot: path.dirname(env("next")), appPath: "/mock/Test.app", bundleId: SESSION_ID,
      scenario: { id: "07c-external-reload" } };
    await assert.rejects(withSessionFixtureImpl(args, () => assert.fail("不得进入应用阶段"), deps), /未完成|待核实/);
    assert.deepEqual(events, ["lock", "unlock"]);
    assert.equal(lstatSync(file).ino, held.ino);
    assert.equal(readFileSync(file, "utf8"), env("interrupted") + "\n");
  }
});

test("中断保护：不可用的记录、未知文件和旧版备份都原样保留", async t => {
  for (const kind of ["file", "link", "dir", "old"]) {
    const { dir, file, env, pending } = isolationSample(t);
    const target = kind === "old" ? path.join(dir, ".lumir-isolation-backup-Ab0cd9") : pending;
    writeFileSync(file, env("prior"));
    if (kind === "link") symlinkSync(file, target);
    else if (kind === "file") writeFileSync(target, "untrusted");
    else mkdirSync(target);
    const original = lstatSync(target);
    await assert.rejects(takeoverIsolationToken(file, env("next")), /未完成|待核实/);
    assert.equal(lstatSync(target).ino, original.ino);
    assert.equal(readFileSync(file, "utf8"), env("prior"));
  }
});

test("中断保护：原件、记录或本轮标记被换后不覆盖，不删除现场", async t => {
  for (const kind of ["backup", "content", "directory", "extra", "token", "missing"]) {
    const { dir, file, env, pending } = isolationSample(t);
    if (kind !== "missing") writeFileSync(file, env("prior"));
    const cur = await takeoverIsolationToken(file, env("one"));
    const foreign = path.join(dir, "external");
    writeFileSync(foreign, env("other"));
    if (kind === "backup") renameSync(foreign, cur.backupPath);
    if (kind === "content") writeFileSync(cur.backupPath, env("other"));
    if (kind === "directory") { renameSync(pending, pending + "-aside"); mkdirSync(pending); }
    if (kind === "extra") writeFileSync(path.join(pending, "unknown"), "untrusted");
    if (kind === "token" || kind === "missing") renameSync(foreign, file);
    const held = lstatSync(file);
    await assert.rejects(cur.restore());
    assert.equal(lstatSync(file).ino, held.ino);
    assert.equal(readFileSync(file, "utf8"), kind === "token" || kind === "missing" ? env("other") : env("one") + "\n");
    assert.ok(existsSync(pending));
    if (kind === "extra") assert.equal(readFileSync(path.join(pending, "unknown"), "utf8"), "untrusted");
    if (kind === "backup" || kind === "content") assert.equal(readFileSync(cur.backupPath, "utf8"), env("other"));
    await assert.rejects(takeoverIsolationToken(file, env("two")), /未完成|待核实/);
  }
});

test("接管时获取新文件身份失败：不能把共享标记留在无人负责的新值", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-session-lstat-"));
  const tokenFile = path.join(dir, "token");
  try {
    const previous = "/x/.local/acceptance/old/env";
    writeFileSync(tokenFile, previous);
    const original = lstatSync(tokenFile);
    const lstat = async (file) => {
      const st = lstatSync(file);
      if (st.ino !== original.ino) throw new Error("新文件身份不可读");
      return st;
    };
    await assert.rejects(takeoverIsolationToken(tokenFile, "/x/.local/acceptance/new/env", { lstat }), /身份不可读/);
    assert.equal(lstatSync(tokenFile).ino, original.ino);
    assert.equal(readFileSync(tokenFile, "utf8"), previous);
    assert.equal(lstatSync(tokenFile).nlink, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("takeoverIsolationToken：硬链接保留原 inode、restore 原子改回同一文件", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-session-token-"));
  const tokenFile = path.join(dir, "token");
  const legacy = "/x/.local/acceptance/old-run/env\n";
  try {
    writeFileSync(tokenFile, legacy);
    const beforeIno = lstatSync(tokenFile).ino;
    const value = "/x/.local/acceptance/session-abc12345/env";
    const taken = await takeoverIsolationToken(tokenFile, value);
    assert.equal(taken.hadLegacy, true);
    assert.equal(readFileSync(tokenFile, "utf8"), `${value}\n`);
    assert.equal(lstatSync(taken.backupPath).ino, beforeIno, "备份是原 inode 的硬链接");
    assert.equal(readFileSync(taken.backupPath, "utf8"), legacy);
    const res = await taken.restore();
    assert.deepEqual(res, { restored: true });
    assert.equal(readFileSync(tokenFile, "utf8"), legacy);
    assert.equal(lstatSync(tokenFile).ino, beforeIno, "restore 后 inode 还原为原 inode");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("takeoverIsolationToken：旧标记不存在时接管，restore 删除我们写的这份", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-session-token-"));
  const tokenFile = path.join(dir, "missing-token");
  try {
    const taken = await takeoverIsolationToken(tokenFile, "/x/acceptance/session-1/env");
    assert.equal(taken.hadLegacy, false);
    assert.ok(existsSync(tokenFile));
    assert.deepEqual(await taken.restore(), { restored: true });
    assert.equal(existsSync(tokenFile), false, "原本不存在 → restore 应回到不存在");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("takeoverIsolationToken：退出前被第三方替换 → 不触碰、保留备份并报位置", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-session-token-"));
  const tokenFile = path.join(dir, "token");
  const legacy = "/x/.local/acceptance/old-run/env\n";
  try {
    writeFileSync(tokenFile, legacy);
    const taken = await takeoverIsolationToken(tokenFile, "/x/.local/acceptance/session-abc12345/env");
    // 第三方原子改名换入自己的文件（新 inode）
    const hijack = path.join(dir, "hijack");
    writeFileSync(hijack, "/x/.local/acceptance/hijack/env\n");
    renameSync(hijack, tokenFile);
    await assert.rejects(() => taken.restore(), /被外部替换/);
    assert.equal(readFileSync(tokenFile, "utf8"), "/x/.local/acceptance/hijack/env\n", "不触碰第三方文件");
    assert.ok(existsSync(taken.backupPath), "旧标记备份保留");
    assert.equal(readFileSync(taken.backupPath, "utf8"), legacy, "备份内容就是旧标记原文");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("takeoverIsolationToken：符号链接/坏布局必红，且不覆盖目标", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-session-token-"));
  try {
    const link = path.join(dir, "link");
    const target = path.join(dir, "real");
    writeFileSync(target, "/x/acceptance/env\n");
    symlinkSync(target, link);
    await assert.rejects(() => takeoverIsolationToken(link, "/x/acceptance/session-1/env"), /符号链接/);
    assert.equal(readFileSync(target, "utf8"), "/x/acceptance/env\n", "接管失败不得改写目标");

    const bad = path.join(dir, "bad");
    writeFileSync(bad, "/home/u/.config/lumir\n");
    await assert.rejects(() => takeoverIsolationToken(bad, "/x/acceptance/session-1/env"), /布局非法/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── LSEnvironment 读取 ───────────────────────────────────────────────────────────

test("readLSEnvironmentNoStartupFocus：读到 1、读不到返回 null", () => {
  const plist = "/x/Lumir.app/Contents/Info.plist";
  const exec = (cmd, args) => {
    assert.equal(cmd, "/usr/libexec/PlistBuddy");
    assert.equal(args[1], `Print :LSEnvironment:${NO_STARTUP_FOCUS_ENV}`);
    assert.equal(args[2], plist);
    return " 1 \n";
  };
  assert.equal(readLSEnvironmentNoStartupFocus("/x/Lumir.app", exec), "1");
  assert.equal(readLSEnvironmentNoStartupFocus("/x/Lumir.app", () => { throw new Error("missing"); }), null);
});

// ── 会话专用包只读核验 ───────────────────────────────────────────────────────────

function fakeSessionApp({ bundleId = SESSION_ID, lsEnvironment = "1", executable = goodBinary() } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "lumir-session-app-"));
  const appPath = path.join(root, "Lumir.app");
  const macos = path.join(appPath, "Contents", "MacOS");
  mkdirSync(macos, { recursive: true });
  writeFileSync(path.join(appPath, "Contents", "Info.plist"), "<plist/>");
  writeFileSync(path.join(macos, "lumir"), executable);
  const plist = path.join(appPath, "Contents", "Info.plist");
  const exec = (cmd, args) => {
    if (cmd === "/usr/bin/plutil") return `${bundleId}\n`;
    if (cmd === "/usr/libexec/PlistBuddy") {
      const c = String(args[1] ?? "");
      if (c.includes("CFBundleExecutable")) return "lumir\n";
      if (c.includes("NO_STARTUP_FOCUS")) {
        if (lsEnvironment === null) throw new Error("key missing");
        return `${lsEnvironment}\n`;
      }
    }
    throw new Error(`unexpected exec ${cmd} ${JSON.stringify(args)}`);
  };
  const codesign = () =>
    `Executable=/x/Lumir.app/Contents/MacOS/lumir\nIdentifier=${bundleId}\nFormat=app bundle\n` +
    "CodeDirectory v=1 size=1\nSignature=adhoc\nInfo.plist entries=1";
  return { root, appPath, exec, codesign, plist };
}

test("assertSessionBundle：合法会话专用包通过（id + 隔离入口 + 签名 + token + 防抢焦 + strict 校验）", async () => {
  const env = "/x/.local/acceptance/session-abc12345/env";
  const { root, appPath, exec, codesign } = fakeSessionApp();
  const tokenDir = mkdtempSync(path.join(tmpdir(), "lumir-session-token-"));
  const tokenFile = path.join(tokenDir, "token");
  writeFileSync(tokenFile, `${env}\n`);
  try {
    const verifyCalls = [];
    const out = await assertSessionBundle({ appPath, bundleId: SESSION_ID, env, tokenFile, exec, codesign, verifySignature: (p) => verifyCalls.push(p) });
    assert.equal(out.bundleId, SESSION_ID);
    assert.equal(out.actualId, SESSION_ID);
    assert.equal(out.noStartupFocus, "1");
    assert.deepEqual(verifyCalls, [appPath], "codesign --verify --strict 必须执行");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(tokenDir, { recursive: true, force: true });
  }
});

test("assertSessionBundle：坏产物各自必红", async () => {
  const env = "/x/.local/acceptance/session-abc12345/env";
  const tokenDir = mkdtempSync(path.join(tmpdir(), "lumir-session-token-"));
  const tokenFile = path.join(tokenDir, "token");
  try {
    writeFileSync(tokenFile, `${env}\n`);
    const okSig = () => {};
    const cases = [
      ["CFBundleIdentifier 是别的 id", () => fakeSessionApp({ bundleId: "com.lumir.app.acceptance.session-zzz99999" }), SESSION_ID, okSig, /CFBundleIdentifier/],
      ["缺防抢焦标记", () => fakeSessionApp({ lsEnvironment: null }), SESSION_ID, okSig, /缺防抢焦标记/],
      ["防抢焦标记不是 1", () => fakeSessionApp({ lsEnvironment: "0" }), SESSION_ID, okSig, /缺防抢焦标记/],
      ["主程序非 Mach-O", () => fakeSessionApp({ executable: Buffer.from(`#!/bin/sh\ncat ${BUNDLE_ISOLATION_TOKEN}`) }), SESSION_ID, okSig, /不是 Mach-O/],
      ["签名校验失败", () => fakeSessionApp(), SESSION_ID, () => { throw new Error("signature rejected"); }, /signature rejected/],
    ];
    for (const [label, make, expectId, verifySignature, pattern] of cases) {
      const { root, appPath, exec, codesign } = make();
      try {
        await assert.rejects(
          () => assertSessionBundle({ appPath, bundleId: expectId, env, tokenFile, exec, codesign, verifySignature }),
          pattern,
          label,
        );
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
    const { root, appPath, exec, codesign } = fakeSessionApp();
    try {
      await assert.rejects(
        () => assertSessionBundle({ appPath, bundleId: SESSION_ID, env: "/x/.local/acceptance/other/env", tokenFile, exec, codesign, verifySignature: okSig }),
        /不一致/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  } finally {
    rmSync(tokenDir, { recursive: true, force: true });
  }
});

// ── env 切换 ─────────────────────────────────────────────────────────────────────

test("switchEnv/restoreEnv：切换并逐键还原（缺失键删除）", () => {
  const fake = { LUMIR_ACCEPTANCE_VAULT: "/old/vault", LUMIR_ACCEPTANCE_RESULTS: "/old/results" };
  const saved = switchEnv({ LUMIR_ACCEPTANCE_VAULT: "/new/vault", XDG_CONFIG_HOME: "/new/env" }, fake);
  assert.equal(fake.LUMIR_ACCEPTANCE_VAULT, "/new/vault");
  assert.equal(fake.XDG_CONFIG_HOME, "/new/env");
  assert.equal(fake.LUMIR_ACCEPTANCE_VAULT2, undefined);
  assert.equal(fake.LUMIR_ACCEPTANCE_RESULTS, undefined);
  restoreEnv(saved, fake);
  assert.deepEqual(fake, { LUMIR_ACCEPTANCE_VAULT: "/old/vault", LUMIR_ACCEPTANCE_RESULTS: "/old/results" });
  assert.deepEqual(Object.keys(fake).sort(), ["LUMIR_ACCEPTANCE_RESULTS", "LUMIR_ACCEPTANCE_VAULT"]);
});

// ── verify 轻量复核 ──────────────────────────────────────────────────────────────

test("verifyStillOwned：标记仍属本轮通过；token/vault/id 任一被换即抛", async () => {
  const round = { dev: 1, ino: 2, value: "/x/acceptance/session-1/env\n" };
  const vault = "/x/acceptance/session-vault-abc";
  const vaultInode = { dev: 3, ino: 4 };
  const base = { tokenFile: "/f/token", round, vault, vaultInode, appPath: "/x/Lumir.app", bundleId: SESSION_ID };
  const lstat = async (p) => (p === vault ? { dev: 3, ino: 4, isDirectory: () => true } : { dev: 1, ino: 2, isDirectory: () => false });
  const ok = await verifyStillOwned({ ...base, lstat, readFile: async () => round.value, readBundleId: () => SESSION_ID });
  assert.equal(ok, true);
  await assert.rejects(
    () => verifyStillOwned({ ...base, lstat, readFile: async () => "/x/acceptance/hijack/env\n", readBundleId: () => SESSION_ID }),
    /token 已被外部替换/,
  );
  const lstat2 = async (p) => (p === vault ? { dev: 9, ino: 9, isDirectory: () => true } : { dev: 1, ino: 2, isDirectory: () => false });
  await assert.rejects(
    () => verifyStillOwned({ ...base, lstat: lstat2, readFile: async () => round.value, readBundleId: () => SESSION_ID }),
    /vault 已丢失/,
  );
  await assert.rejects(
    () => verifyStillOwned({ ...base, lstat, readFile: async () => round.value, readBundleId: () => "com.lumir.app.acceptance.session-zzz99999" }),
    /bundle id 已变/,
  );
});

// ── withSessionFixture 编排（全部替身，不碰真实锁/token/根） ───────────────────────

function stubDeps(tmp, { overrides = {} } = {}) {
  const events = [];
  const vault = path.join(tmp, "acceptance", "session-vault-xyz123");
  const env = path.join(tmp, "acceptance", "session-abc12345", "env");
  const inode = { dev: 1, ino: 2, isDirectory: () => true };
  return {
    events,
    deps: {
      acquireLock: async () => events.push("lock"),
      releaseLock: () => {
        events.push("unlock");
        return true;
      },
      takeoverToken: async (tf, v) => {
        events.push(`token:${path.basename(v)}`);
        return {
          verify: async () => {},
          restore: async () => events.push("token-restore"),
          round: { dev: 1, ino: 2, value: `${v}\n` },
        };
      },
      tokenFile: "/fake/token",
      assertSessionBundle: async (a) => events.push(`bundle:${path.basename(a.env)}`),
      assertSafeTargets: () => events.push("safe"),
      writeConfig: async (cfg) =>
        events.push(
          `config:${cfg.language}:${cfg.keys ? JSON.stringify(cfg.keys) : "none"}` +
            (cfg.harness ? `:harness=${JSON.stringify(cfg.harness)}` : ""),
        ),
      copyFixture: async (n) => events.push(`fixture:${n}`),
      mkdirp: async (d) => events.push(`mkdir:${path.basename(d)}`),
      mkdtempVault: () => {
        events.push("mkvault");
        return vault;
      },
      switchEnv: (o) => {
        events.push("env-switch");
        return { __saved: true };
      },
      restoreEnv: (s) => events.push("env-restore"),
      lstat: async p => p.endsWith("/harness-note.md")
        ? { isFile: () => true, nlink: 1n, dev: 1n, ino: 3n, size: 12n, ctimeNs: 1n, mtimeNs: 1n } : inode,
      readFile: async p => p.endsWith("/harness-note.md") ? "HNL-ALPHA 合成内容" : `${env}\n`,
      readBundleId: () => SESSION_ID,
      verifyStillOwned,
      ...overrides,
    },
    vault,
    env,
  };
}

test("withSessionFixtureImpl：搭环境、body 参数正确、copyFixture 读 scenario.fixtures、finally 顺序还原", async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-e2e-"));
  try {
    const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
    mkdirSync(sessionRoot, { recursive: true });
    const { events, deps, vault, env } = stubDeps(tmp);
    const scenario = { id: "07c-external-reload", fixtures: ["plain.md"], config: { keys: { editor: { font_size: 18 } } } };
    let bodyArgs = null;
    let verifyResult = null;
    const result = await withSessionFixtureImpl(
      { appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario, sessionRoot },
      async (args) => {
        bodyArgs = args;
        verifyResult = await args.verify();
        return "body-done";
      },
      deps,
    );
    assert.equal(result, "body-done");
    assert.equal(verifyResult, true);
    assert.equal(bodyArgs.bundleId, SESSION_ID);
    assert.equal(bodyArgs.appPath, "/x/Lumir.app");
    assert.equal(bodyArgs.vault, vault);
    assert.equal(bodyArgs.env, env);
    assert.equal(bodyArgs.results, path.join(sessionRoot, "results"));
    assert.ok(!bodyArgs.env.includes("07c-external-reload"), "env 不插 scenario.id");
    assert.ok(!bodyArgs.results.includes("07c-external-reload"), "results 不插 scenario.id");
    assert.equal(events[0], "lock", "先拿锁");
    assert.ok(events.includes("bundle:env"), "核验 bundle 用的就是 sessionRoot/env");
    assert.ok(events.includes("config:zh:{\"editor\":{\"font_size\":18}}"), "language zh、keys 按原样");
    assert.ok(events.includes("fixture:plain.md"), "copyFixture 读 scenario.fixtures");
    const envRestore = events.indexOf("env-restore");
    const tokenRestore = events.indexOf("token-restore");
    const unlock = events.indexOf("unlock");
    assert.ok(envRestore > -1 && tokenRestore > envRestore && unlock > tokenRestore, "finally 顺序 env→token→lock");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("withSessionFixtureImpl：body 抛错时 finally 仍还原 token 与锁", async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-e2e-"));
  try {
    const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
    mkdirSync(sessionRoot, { recursive: true });
    const { events, deps } = stubDeps(tmp);
    await assert.rejects(
      () => withSessionFixtureImpl({ appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario: { id: "07c-external-reload" }, sessionRoot }, async () => { throw new Error("boom"); }, deps),
      /boom/,
    );
    assert.ok(events.includes("env-restore"), "失败也还原 env");
    assert.ok(events.includes("token-restore"), "失败也还原旧 token");
    assert.ok(events.includes("unlock"), "失败也释放锁");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("withSessionFixtureImpl：releaseLock 返回 false（锁被接管）即保守失败", async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-e2e-"));
  try {
    const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
    mkdirSync(sessionRoot, { recursive: true });
    const { events, deps } = stubDeps(tmp, { overrides: { releaseLock: () => { events.push("unlock"); return false; } } });
    await assert.rejects(
      () => withSessionFixtureImpl({ appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario: { id: "07c-external-reload" }, sessionRoot }, async () => {}, deps),
      /锁已被外部接管/,
    );
    assert.ok(events.includes("unlock"), "仍执行了释放锁");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("withSessionFixtureImpl：restore 抛错仍释放锁（嵌套 finally）", async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-e2e-"));
  try {
    const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
    mkdirSync(sessionRoot, { recursive: true });
    const { events, deps } = stubDeps(tmp, {
      overrides: { takeoverToken: async (tf, v) => ({ restore: async () => { events.push("token-restore-fail"); throw new Error("restore-failed"); }, round: { dev: 1, ino: 2, value: `${v}\n` } }) },
    });
    await assert.rejects(
      () => withSessionFixtureImpl({ appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario: { id: "07c-external-reload" }, sessionRoot }, async () => {}, deps),
      /restore-failed/,
    );
    assert.ok(events.includes("unlock"), "token restore 抛错仍释放锁");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("withSessionFixtureImpl：sessionRoot 不在验收布局即抛，且不拿锁不接管", async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-e2e-"));
  try {
    const { events, deps } = stubDeps(tmp);
    await assert.rejects(
      () => withSessionFixtureImpl({ appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario: { id: "07c-external-reload" }, sessionRoot: "/tmp/not-acceptance" }, async () => {}, deps),
      /acceptance/,
    );
    assert.deepEqual(events, [], "布局检查在拿锁/接管之前");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// 受审的单库活动只拷贝原合成笔记，配置必须使用原模拟回复。

const HARNESS_ACTIVITY_ID = "252-harness-activity-presence";
const harnessActivityFixturePath = () => path.join(fixturesDir(), "harness-mock-activity.json");

function harnessActivityScenario(overrides = {}) {
  const base = {
    id: HARNESS_ACTIVITY_ID,
    open: "harness-note.md",
    marker: "HNL-ALPHA",
    config: { harness: { provider: "mock", fixture: harnessActivityFixturePath() } },
  };
  return { ...base, ...overrides, config: "config" in overrides ? overrides.config : base.config };
}

test("withSessionFixtureImpl：252 经 writeConfig 的 mock 路径写原 reply fixture，vault 只拷贝原始 harness-note.md", async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-252-"));
  try {
    const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
    mkdirSync(sessionRoot, { recursive: true });
    const { events, deps, vault, env } = stubDeps(tmp);
    const scenario = harnessActivityScenario();
    const snapshot = JSON.stringify(scenario);
    let bodyArgs = null;
    let verifyResult = null;
    const result = await withSessionFixtureImpl(
      { appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario, sessionRoot },
      async (args) => {
        bodyArgs = args;
        verifyResult = await args.verify();
        await args.verifyUnchangedNote("HNL-ALPHA 合成内容");
        await assert.rejects(() => args.verifyUnchangedNote("HNL-ALPHA 已修改"), /不是初始/);
        events.push("body");
        return "252-done";
      },
      deps,
    );
    assert.equal(result, "252-done");
    assert.equal(verifyResult, true);
    assert.equal(bodyArgs.bundleId, SESSION_ID);
    assert.equal(bodyArgs.vault, vault);
    assert.equal(bodyArgs.env, env);
    assert.equal(bodyArgs.results, path.join(sessionRoot, "results"));
    assert.equal(JSON.stringify(scenario), snapshot, "不改传入的 scenario / fixture 参数");
    const expectedConfig =
      "config:zh:none:harness=" +
      JSON.stringify({ provider: "mock", fixture: harnessActivityFixturePath() });
    assert.ok(events.includes(expectedConfig), "用现有 writeConfig 的 harness.mock 路径、原 reply fixture");
    assert.deepEqual(events.filter(e => e.startsWith("fixture:")), ["fixture:harness-note.md"]);
    const configIdx = events.findIndex((e) => e.startsWith("config:"));
    const noteIdx = events.indexOf("fixture:harness-note.md");
    const bodyIdx = events.indexOf("body");
    assert.ok(configIdx > -1 && noteIdx > configIdx && bodyIdx > noteIdx, "config → 合成笔记 → body");
    assert.equal(events[0], "lock", "先拿锁");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("withSessionFixtureImpl：前两场保持原样（只写 keys / 拷声明 fixtures，不写 harness、不合成笔记）", async () => {
  const cases = [
    ["07c-external-reload", undefined, "config:zh:none"],
    ["09b-keys-config", { keys: { "Cmd-s": null, "Ctrl-s": "document.save" } },
      "config:zh:{\"Cmd-s\":null,\"Ctrl-s\":\"document.save\"}"],
  ];
  for (const [id, config, expectedConfig] of cases) {
    const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-legacy-"));
    try {
      const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
      mkdirSync(sessionRoot, { recursive: true });
      const { events, deps, vault } = stubDeps(tmp);
      const scenario = { id, fixtures: ["plain.md"], ...(config ? { config } : {}) };
      let bodyVault = null;
      await withSessionFixtureImpl(
        { appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario, sessionRoot },
        async (args) => { bodyVault = args.vault; },
        deps,
      );
      assert.equal(bodyVault, vault);
      assert.ok(events.includes(expectedConfig), `${id} 的 config 原样`);
      assert.ok(events.includes("fixture:plain.md"), `${id} 拷贝声明的 fixtures`);
      assert.deepEqual(events.filter(e => e.startsWith("fixture:")), ["fixture:plain.md"]);
      assert.ok(!events.some((e) => e.includes("harness")), `${id} 不写 harness 配置`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test("withSessionFixtureImpl：252 的非受审配置与路径漂移在副作用前一律拒绝", async () => {
  const expected = harnessActivityFixturePath();
  const cases = [
    ["别的 mock fixture", harnessActivityScenario({ config: { harness: { provider: "mock", fixture: path.join(fixturesDir(), "harness-mock-activity-unread.json") } } })],
    ["未展开的 $fixtures 记号", harnessActivityScenario({ config: { harness: { provider: "mock", fixture: "$fixtures/harness-mock-activity.json" } } })],
    ["相对路径", harnessActivityScenario({ config: { harness: { provider: "mock", fixture: "scripts/acceptance/fixtures/harness-mock-activity.json" } } })],
    ["未规范化的等价路径", harnessActivityScenario({ config: { harness: { provider: "mock", fixture: `${path.dirname(expected)}/../fixtures/harness-mock-activity.json` } } })],
    ["harness 多出键", harnessActivityScenario({ config: { harness: { provider: "mock", fixture: expected, loopMax: 2 } } })],
    ["provider 不是 mock", harnessActivityScenario({ config: { harness: { provider: "kimi", fixture: expected } } })],
    ["缺 fixture", harnessActivityScenario({ config: { harness: { provider: "mock" } } })],
    ["config 多出 keys", harnessActivityScenario({ config: { harness: { provider: "mock", fixture: expected }, keys: { "Cmd-s": null } } })],
    ["config 缺 harness", harnessActivityScenario({ config: {} })],
    ["config 缺失", harnessActivityScenario({ config: undefined })],
    ["open 漂移", harnessActivityScenario({ open: "plain.md" })],
    ["marker 漂移", harnessActivityScenario({ marker: "HNL-BETA" })],
    ["附加 fixtures", harnessActivityScenario({ fixtures: ["harness-note.md"] })],
  ];
  for (const [label, scenario] of cases) {
    const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-252-bad-"));
    try {
      const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
      mkdirSync(sessionRoot, { recursive: true });
      const { events, deps } = stubDeps(tmp);
      await assert.rejects(
        () => withSessionFixtureImpl(
          { appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario, sessionRoot },
          async () => { throw new Error("拒绝时 body 不应执行"); },
          deps,
        ),
        /未受审|只支持已审场景/,
        label,
      );
      assert.deepEqual(events, [], `${label}：拒绝不得拿锁 / 接管 token / 写配置 / 碰 env`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test("withSessionFixtureImpl：未受审 scenario.id 不回落旧分支，且拒绝时无副作用", async () => {
  for (const scenario of [
    { id: "994-harness-multisession-dec16" },
    { id: "08e-crash-pending-old-keeps-new" },
    {},
  ]) {
    const tmp = mkdtempSync(path.join(tmpdir(), "lumir-session-unknown-"));
    try {
      const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
      mkdirSync(sessionRoot, { recursive: true });
      const { events, deps } = stubDeps(tmp);
      await assert.rejects(
        () => withSessionFixtureImpl(
          { appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario, sessionRoot },
          async () => {},
          deps,
        ),
        /只支持已审场景/,
        JSON.stringify(scenario.id),
      );
      assert.deepEqual(events, [], `未受审 id ${JSON.stringify(scenario.id)}：不拿锁不接管`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test("双库：在隔离目录生效后绑定原始种子，切换目标与注册路径每次复核", async (t) => {
  const { sessionScenario } = await import("../session.mjs");
  const { sessionGuards } = await import("./session-plan.mjs");
  const { assertSafeTargets, prepareSeed, copyFixture, writeConfig } = await import("./app.mjs");
  const { lstat, readFile, mkdir, realpath } = await import("node:fs/promises");
  const tmp = await realpath(mkdtempSync(path.join(tmpdir(), "session-pair-")));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, ".local/acceptance/run");
  const parent = path.join(tmp, "private");
  await mkdir(root, { recursive: true });
  await mkdir(parent);
  const id = "253-harness-vault-activity";
  const { scenario } = await sessionScenario(id);
  const before = SESSION_ENV_KEYS.map(k => process.env[k]);
  const { deps, events } = stubDeps(tmp, { overrides: {
    lstat, readFile, switchEnv, restoreEnv, assertSafeTargets, writeConfig, copyFixture, prepareSeed,
    verifyStillOwned: async () => true, mkdtempVault: () => parent,
    mkdirp: d => mkdir(d, { recursive: true }),
  } });
  const args = { appPath: "/mock/Test.app", bundleId: SESSION_ID, sessionRoot: root, scenario };
  await withSessionFixtureImpl(args, async fixture => {
    const { vault, secondVault, env, boundScenario } = fixture;
    assert.deepEqual([vault, secondVault], ["lumir-m102-acceptance", "lumir-m102-acceptance-b"].map(f => path.join(parent, f)));
    const paths = s => s.seed.registry.map(r => r.path);
    assert.deepEqual(paths(boundScenario), [vault, secondVault]);
    assert.notDeepEqual(paths(scenario), paths(boundScenario));
    assert.equal(boundScenario.steps.length, 44);
    assert.equal(boundScenario.steps.flatMap(s => s.expect ?? []).length, 32);
    const note = path.join(vault, "harness-note.md");
    assert.match(readFileSync(note, "utf8"), /HNL-ALPHA/);
    assert.equal(existsSync(path.join(secondVault, "harness-note.md")), false);
    const registry = path.join(env, "lumir/vault-registry");
    const file = path.join(registry, "acc-b.json");
    const original = readFileSync(file, "utf8");
    const entry = JSON.parse(original);
    assert.equal(entry.path, secondVault);
    const { verifySession } = sessionGuards(fixture, boundScenario);
    const extra = path.join(registry, "other.json");
    writeFileSync(extra, JSON.stringify({ id: "other", path: vault }));
    await assert.rejects(verifySession, /注册/);
    rmSync(extra);
    await verifySession();
    for (const change of [{ path: vault }, { id: "other" }, { path: path.join(tmp, "elsewhere") }]) {
      writeFileSync(file, JSON.stringify({ ...entry, ...change }));
      await assert.rejects(verifySession, /注册/);
    }
    writeFileSync(file, original);
    process.env.LUMIR_ACCEPTANCE_VAULT2 = vault;
    await assert.rejects(verifySession, /偏离/);
    process.env.LUMIR_ACCEPTANCE_VAULT2 = secondVault;
    await verifySession();
    const baseline = readFileSync(note, "utf8");
    await fixture.verifyUnchangedNote(baseline);
    await assert.rejects(() => fixture.verifyUnchangedNote(baseline + " "), /不是初始/);
    renameSync(note, `${note}.old`);
    writeFileSync(note, readFileSync(`${note}.old`));
    await assert.rejects(() => fixture.verifyUnchangedNote(baseline), /合成笔记已变/);
    renameSync(secondVault, `${secondVault}-original`);
    mkdirSync(secondVault);
    await assert.rejects(verifySession, /第二|替换/);
  }, deps);
  assert.deepEqual(SESSION_ENV_KEYS.map(k => process.env[k]), before);
  assert.deepEqual(events.slice(-2), ["token-restore", "unlock"]);
});

test("只读笔记：实际配置和副本、会话留存各自绑定本次合成库", async (t) => {
  const { sessionScenario } = await import("../session.mjs");
  const { sessionGuards } = await import("./session-plan.mjs");
  const { assertSafeTargets, copyFixture, writeConfig } = await import("./app.mjs");
  const { lstat, readFile, readdir, mkdir, realpath } = await import("node:fs/promises");
  const tmp = await realpath(mkdtempSync(path.join(tmpdir(), "session-read-")));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, ".local/acceptance/run");
  const parent = path.join(tmp, "private");
  await mkdir(root, { recursive: true });
  await mkdir(parent);
  const { scenario } = await sessionScenario("71-harness-tool-loop-read");
  const before = SESSION_ENV_KEYS.map(k => process.env[k]);
  const { deps, events } = stubDeps(tmp, { overrides: {
    lstat, readFile, switchEnv, restoreEnv, assertSafeTargets, writeConfig, copyFixture,
    verifyStillOwned: async () => true, mkdtempVault: () => parent, mkdirp: d => mkdir(d, { recursive: true }),
  } });
  await withSessionFixtureImpl({ appPath: "/mock/Test.app", bundleId: SESSION_ID, sessionRoot: root, scenario }, async fixture => {
    const { vault, env } = fixture;
    const note = path.join(vault, "harness-note.md");
    const cfg = path.join(env, "lumir", "config.json");
    const baseline = readFileSync(note, "utf8");
    assert.equal(baseline, await readFile(path.join(fixturesDir(), scenario.open), "utf8"));
    assert.deepEqual(await readdir(vault), [scenario.open]);
    const config = JSON.parse(readFileSync(cfg, "utf8"));
    assert.equal(config.harness.provider, "mock");
    assert.equal(config.harness.providers.mock.preset, "mock");
    assert.equal(config.harness.providers.mock.fixture, scenario.config.harness.fixture);
    assert.equal(config.harness.web_access.enabled, false);
    await fixture.verify();
    const raw = readFileSync(cfg, "utf8");
    for (const extra of [{ extra: true }, { harness: { ...config.harness, web_access: { enabled: true } } },
      { harness: { ...config.harness, provider: "other" } }]) {
      writeFileSync(cfg, JSON.stringify({ ...config, ...extra }));
      await assert.rejects(() => fixture.verify(), /配置/);
    }
    writeFileSync(cfg, raw);
    await fixture.verify();
    const sessions = path.join(env, "lumir", "harness", "sessions", "one");
    mkdirSync(sessions, { recursive: true });
    const log = path.join(sessions, "a.jsonl");
    const other = path.join(sessions, "b.jsonl");
    const header = { kind: "session_open", session_id: "a", provider: "mock", opened_from: "new", vault_root: vault };
    const good = JSON.stringify({ payload: header }) + "\n";
    writeFileSync(log, good);
    writeFileSync(other, good);
    await assert.rejects(() => fixture.verify(), /会话留存/);
    rmSync(other);
    rmSync(log);
    symlinkSync(note, log);
    await assert.rejects(() => fixture.verify(), /会话留存/);
    rmSync(log);
    writeFileSync(log, good);
    await assert.rejects(() => fixture.verifyUnchangedNote(baseline), /提问前/);
    const { verifySession } = sessionGuards(fixture, scenario);
    for (const extra of [{ vault_root: tmp }, { session_id: "b" }, { opened_from: "restore" }, { provider: "other" }]) {
      writeFileSync(log, JSON.stringify({ payload: { ...header, ...extra } }));
      await assert.rejects(() => fixture.verify({ beforeFile: true }), /来源/);
    }
    writeFileSync(log, good);
    await verifySession({ beforeFile: true });
    await fixture.verifyUnchangedNote(baseline, { sent: true });
    const title = { kind: "session_title", reason: "first-turn", decision: "error", code: "harness_title_invalid" };
    const row = payload => JSON.stringify({ payload, ts: 1 }) + "\n";
    const tail = row(title);
    // 只允许首轮的固定模拟命名附记。其他追加、内容覆盖和重复附记一律拒绝。
    for (const bad of [tail + tail, tail.slice(0, -1), row({ ...title, reason: "retry" }),
      row({ ...title, tool_calls: [] }), row({ kind: "llm_response" }), tail + row({ kind: "llm_request" })]) {
      writeFileSync(log, good + bad);
      await assert.rejects(() => fixture.verify(), /判定后/);
    }
    const complete = good + tail;
    writeFileSync(log, complete);
    await verifySession();
    await fixture.verifyUnchangedNote(baseline, { sent: true });
    writeFileSync(log, complete + tail);
    await assert.rejects(() => fixture.verify(), /判定后/);
    writeFileSync(log, good);
    await assert.rejects(() => fixture.verify(), /判定后/);
    writeFileSync(log, complete + " ");
    await assert.rejects(verifySession, /判定后/);
    writeFileSync(log, complete);
    await fixture.verify();
    await assert.rejects(verifySession, /判定后/, "恢复文件也不能清掉同一会话的失败");
    renameSync(log, path.join(tmp, "first"));
    writeFileSync(log, good);
    await assert.rejects(() => fixture.verify(), /替换/);
    renameSync(path.join(tmp, "first"), log);
    await fixture.verify();
    writeFileSync(note, `${baseline} `);
    await assert.rejects(() => fixture.verify(), /笔记/);
    const swap = `${note}.swap`;
    writeFileSync(swap, baseline);
    renameSync(swap, note);
    await assert.rejects(() => fixture.verify(), /笔记/);
    rmSync(note);
    symlinkSync(cfg, note);
    await assert.rejects(() => fixture.verify(), /笔记/);
  }, deps);
  assert.deepEqual(SESSION_ENV_KEYS.map(k => process.env[k]), before);
  assert.deepEqual(events.slice(-2), ["token-restore", "unlock"]);
});

test("只读笔记：篡改文本/步骤/seed/open/harness/配置在拿锁前拒绝", async () => {
  const { sessionScenario } = await import("../session.mjs");
  const { scenario } = await sessionScenario("71-harness-tool-loop-read");
  const cases = [
    ["原场景文本被篡改", s => { s.marker = "HNL-BETA"; }],
    ["额外步骤", s => { s.steps.push({ name: "多余", do: "keys", keys: ["cmd+q"] }); }],
    ["带 seed", s => { s.seed = { registry: [] }; }],
    ["open 漂移", s => { s.open = "plain.md"; }],
    ["harness 漂移", s => { s.config.harness.fixture += "x"; }],
    ["配置被换成联网", s => { s.config.harness.web_access.enabled = true; }],
    ["多一个未受审的顶层配置", s => { s.config.keys = { "Cmd-s": null }; }],
  ];
  for (const [label, mutate] of cases) {
    const tmp = mkdtempSync(path.join(tmpdir(), "session-read-bad-"));
    try {
      const sessionRoot = path.join(tmp, "acceptance", "session-abc12345");
      mkdirSync(sessionRoot, { recursive: true });
      const { events, deps } = stubDeps(tmp);
      const bad = structuredClone(scenario);
      mutate(bad);
      await assert.rejects(
        () => withSessionFixtureImpl({ appPath: "/x/Lumir.app", bundleId: SESSION_ID, scenario: bad, sessionRoot }, async () => {}, deps),
        /未受审|只读|不符|非法/,
        label,
      );
      assert.deepEqual(events, [], `${label}：拒绝不得拿锁/接管/写配置`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
});
