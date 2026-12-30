import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { CAPABILITY_CLASSES } from "./delivery.mjs";
import {
  loadLedger,
  loadManifest,
  parseLaneArgs,
  readDriverInfo,
  saveLedger,
  scenarioFingerprint,
  writeManifest,
} from "./lanes.mjs";

const cell = (s) => ({ status: s, evidence: "e" });
const good = () => ({
  schema: 1,
  driver: "d",
  toolVersion: "1",
  probedAt: "t",
  classes: Object.fromEntries(CAPABILITY_CLASSES.map((c) => [c, { background: cell("available"), foreground: cell("available") }])),
});

test("--lane 解析：缺省 all，非法值报问题", () => {
  assert.equal(parseLaneArgs(["--batch", "core"]).lane, "all");
  assert.equal(parseLaneArgs(["--lane", "background", "01"]).lane, "background");
  assert.deepEqual(parseLaneArgs(["--lane", "background", "01"]).rest, ["01"]);
  assert.match(parseLaneArgs(["--lane", "bg"]).problems[0], /--lane 取/);
  assert.match(parseLaneArgs(["--lane"]).problems[0], /--lane 取/);
});

test("驱动身份：合法 JSON 读到；不支持 / 垃圾输出 / 缺字段都是 null", () => {
  assert.deepEqual(readDriverInfo("x", { run: () => '{"driver":"d","toolVersion":"1"}\n' }), { driver: "d", toolVersion: "1" });
  assert.equal(readDriverInfo("x", { run: () => { throw new Error("usage"); } }), null);
  assert.deepEqual(
    readDriverInfo("x", { run: () => '{"driver":"d","toolVersion":"1","surfaces":["press",3],"noSurfaceReasons":{"ime":"r"}}' }),
    { driver: "d", toolVersion: "1", surfaces: ["press"], noSurfaceReasons: { ime: "r" } },
  );
  assert.equal(readDriverInfo("x", { run: () => "hello" }), null);
  assert.equal(readDriverInfo("x", { run: () => '{"driver":"d"}' }), null);
  assert.equal(readDriverInfo(undefined), null);
});

test("清单读写：无文件 ⇒ 仅前台；写入后读回；坏清单抛错", () => {
  const root = mkdtempSync(path.join(tmpdir(), "lanes-"));
  assert.equal(loadManifest("d", root).foregroundOnly, true);
  writeManifest(good(), root);
  assert.equal(loadManifest("d", root).toolVersion, "1");
  const bad = good();
  delete bad.classes.scroll;
  assert.throws(() => writeManifest(bad, root), /拒绝写入不合法的清单/);
  writeFileSync(path.join(root, "scripts/acceptance/capabilities/d.json"), "{}");
  assert.throws(() => loadManifest("d", root), /不合法/);
});

test("台账读写与指纹", () => {
  const root = mkdtempSync(path.join(tmpdir(), "lanes-"));
  const l = loadLedger({ driver: "d", toolVersion: "1" }, root);
  assert.deepEqual(l.scenarios, {});
  l.scenarios.s = { fingerprint: "f", verdict: "same" };
  saveLedger(l, root);
  assert.equal(loadLedger({ driver: "d", toolVersion: "1" }, root).scenarios.s.verdict, "same");
  const f = path.join(root, "a.md");
  writeFileSync(f, "a");
  const p1 = scenarioFingerprint(f);
  writeFileSync(f, "b");
  assert.notEqual(p1, scenarioFingerprint(f));
});

test("台账换工具版本 / 换驱动整体作废：旧条目不被带进本次会话、写回时不会改标成新版本", () => {
  const root = mkdtempSync(path.join(tmpdir(), "lanes-"));
  const old = loadLedger({ driver: "d", toolVersion: "1" }, root);
  old.scenarios.a = { fingerprint: "fa", verdict: "same" };
  old.scenarios.b = { fingerprint: "fb", verdict: "same" };
  saveLedger(old, root);
  const next = loadLedger({ driver: "d", toolVersion: "2" }, root);
  assert.equal(next.toolVersion, "2");
  assert.deepEqual(next.scenarios, {}, "新版本起空台账：旧版本的对照结论不算数");
  // run.mjs 的写回路径：对照完一个场景后整份写回。旧条目不得以新版本身份留存。
  next.scenarios.a = { fingerprint: "fa", verdict: "same" };
  saveLedger(next, root);
  const reread = loadLedger({ driver: "d", toolVersion: "2" }, root);
  assert.deepEqual(Object.keys(reread.scenarios), ["a"], "b 是旧版本结论，写回后不得出现");
  assert.deepEqual(loadLedger({ driver: "other", toolVersion: "2" }, root).scenarios, {}, "换驱动同样作废");
});
