import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CAPABILITY_CLASSES,
  assertSystemInputAllowed,
  cellAvailable,
  compareReadings,
  deriveLane,
  driftProblem,
  emptyLedger,
  foregroundGuardViolation,
  foregroundOnlyManifest,
  ledgerState,
  manifestProblems,
  readingOf,
  scenarioCapabilities,
  setDeliveryMode,
  stepCapabilities,
} from "./delivery.mjs";
import { ACTIONS } from "./execute.mjs";

const cell = (status) => ({ status, evidence: "x" });
function manifest(bg = {}) {
  const classes = {};
  for (const c of CAPABILITY_CLASSES) {
    classes[c] = { background: cell(bg[c] ? "available" : "unavailable"), foreground: cell("available") };
  }
  return { schema: 1, driver: "d", toolVersion: "1.0", probedAt: "2026-12-20T00:00:00Z", classes };
}

test("动作 → 能力类：典型动作", () => {
  assert.deepEqual(stepCapabilities({ do: "key", key: "a" }).classes, ["keyboard"]);
  assert.equal(stepCapabilities({ do: "key", key: "ctrl+a", channel: "cgevent" }).foreground, true);
  assert.deepEqual(stepCapabilities({ do: "click", target: { role: "AXButton", name: "x" } }).classes, ["press"]);
  assert.deepEqual(stepCapabilities({ do: "click", target: { x: 1, y: 2 } }).classes, ["pointer-click"]);
  assert.deepEqual(stepCapabilities({ do: "click", target: { role: "AXRow", button: "right" } }).classes, ["pointer-click"]);
  assert.equal(stepCapabilities({ do: "click", target: { role: "AXRow", modifiers: ["cmd"] } }).foreground, true);
  assert.deepEqual(stepCapabilities({ do: "typeInNode", target: { role: "AXTextArea" } }).classes, ["keyboard", "press"]);
  assert.equal(stepCapabilities({ do: "typeInNode", target: { role: "AXTextField" } }).foreground, true);
  assert.deepEqual(stepCapabilities({ do: "scroll", dy: 3 }).classes, ["scroll"]);
  assert.equal(stepCapabilities({ do: "scroll", dy: 3, wheel: true }).foreground, true);
  for (const d of ["doubleClick", "hover", "drag", "pointer", "focusWindow", "modifier"]) {
    assert.equal(stepCapabilities({ do: d }).foreground, true, d);
  }
  assert.deepEqual(stepCapabilities({ do: "waitFor" }), { classes: [], foreground: false, reasons: [] });
  assert.deepEqual(stepCapabilities({ expect: [] }), { classes: [], foreground: false, reasons: [] });
});

test("未知动作 = 需要前台（反向：造一个没归类的动作必须判前台）", () => {
  const c = stepCapabilities({ do: "someBrandNewAction" });
  assert.equal(c.foreground, true);
  assert.match(c.reasons[0], /未归类动作/);
});

test("套件的每个已登记动作都已归类（新增动作没进映射表时在这里判红）", () => {
  for (const name of ACTIONS) {
    const c = stepCapabilities({ do: name, target: {}, key: "a" });
    assert.ok(!c.reasons.some((r) => r.includes("未归类动作")), `do=${name} 没有归类：请在 lib/delivery.mjs 的映射里加上它`);
  }
});

test("scenarioCapabilities：并集含 teardown 与 front-matter open", () => {
  const caps = scenarioCapabilities({
    open: "a.md",
    steps: [{ do: "key", key: "a" }],
    teardown: [{ do: "scroll", dy: 1 }],
  });
  assert.deepEqual(caps.classes, ["keyboard", "press", "scroll"]);
  assert.equal(caps.foreground, false);
});

test("清单校验：合法 / 缺项 / 缺 evidence / 未知类", () => {
  assert.deepEqual(manifestProblems(manifest()), []);
  const m = manifest();
  delete m.classes.scroll;
  assert.match(manifestProblems(m).join("|"), /缺能力类 scroll/);
  const m2 = manifest();
  m2.classes.keyboard.background.evidence = "";
  assert.match(manifestProblems(m2).join("|"), /缺 evidence/);
  const m3 = manifest();
  m3.classes.bogus = m3.classes.keyboard;
  assert.match(manifestProblems(m3).join("|"), /未知能力类 bogus/);
  assert.match(manifestProblems({ ...manifest(), toolVersion: "" }).join("|"), /toolVersion/);
});

test("漂移门禁：版本 / 驱动名不符拒跑，一致放行，无清单不涉及", () => {
  const m = manifest();
  assert.equal(driftProblem(m, { driver: "d", toolVersion: "1.0" }), null);
  assert.match(driftProblem(m, { driver: "d", toolVersion: "1.1" }), /能力清单过期，先重跑探针/);
  assert.match(driftProblem(m, { driver: "e", toolVersion: "1.0" }), /驱动名不符/);
  assert.match(driftProblem(m, { driver: "d", toolVersion: null }), /读不到/);
  assert.equal(driftProblem(foregroundOnlyManifest("d"), { driver: "d", toolVersion: "9" }), null);
});

test("跑道推导：全部后台可用 ⇒ 后台；任一不可用 / 系统通道 / 无清单 ⇒ 前台", () => {
  const m = manifest({ keyboard: true, press: true });
  const kb = { steps: [{ do: "key", key: "a" }, { do: "click", target: { role: "AXButton" } }] };
  assert.equal(deriveLane(kb, m).lane, "background");
  const ptr = { steps: [{ do: "click", target: { x: 1, y: 1 } }] };
  const r = deriveLane(ptr, m);
  assert.equal(r.lane, "foreground");
  assert.match(r.blockers.join("|"), /pointer-click/);
  assert.equal(deriveLane({ steps: [{ do: "doubleClick" }] }, m).lane, "foreground");
  assert.equal(deriveLane(kb, foregroundOnlyManifest("d")).lane, "foreground");
  assert.equal(deriveLane({ steps: [{ do: "waitFor" }] }, foregroundOnlyManifest("d")).lane, "background");
  assert.equal(cellAvailable(m, "keyboard", "background"), true);
  assert.equal(cellAvailable(m, "scroll", "background"), false);
  assert.equal(cellAvailable(m, "nope", "background"), false);
});

test("前台守卫：前台变成被测实例或读不到都判触发", () => {
  assert.equal(foregroundGuardViolation({ frontPid: 5, appPid: 9 }), null);
  assert.match(foregroundGuardViolation({ frontPid: 9, appPid: 9 }), /前台变成了被测实例/);
  assert.match(foregroundGuardViolation({ frontPid: null, appPid: 9 }), /读不到前台/);
});

test("双条件对照：一致 / 终态不同 / 断言不同 / 条数不同", () => {
  const a = readingOf({ status: "PASS", records: [{ kind: "step" }, { kind: "assert", label: "x", ok: true }] });
  assert.deepEqual(compareReadings(a, a), { same: true, diff: null });
  const b = readingOf({ status: "FAIL", records: [{ kind: "assert", label: "x", ok: false }] });
  assert.match(compareReadings(a, b).diff, /终态不同/);
  const c = readingOf({ status: "PASS", records: [{ kind: "assert", label: "x", ok: false }] });
  assert.match(compareReadings(a, c).diff, /第 1 条断言不同/);
  const d = readingOf({ status: "PASS", records: [] });
  assert.match(compareReadings(a, d).diff, /断言条数不同/);
});

test("台账：工具版本 / 场景指纹变了即回到 unverified", () => {
  const l = emptyLedger({ driver: "d", toolVersion: "1.0" });
  const key = { driver: "d", toolVersion: "1.0", scenarioId: "s", fingerprint: "f1" };
  assert.equal(ledgerState(l, key), "unverified");
  l.scenarios.s = { fingerprint: "f1", verdict: "same" };
  assert.equal(ledgerState(l, key), "verified");
  assert.equal(ledgerState(l, { ...key, fingerprint: "f2" }), "unverified");
  assert.equal(ledgerState(l, { ...key, toolVersion: "1.1" }), "unverified");
  l.scenarios.s.verdict = "differs";
  assert.equal(ledgerState(l, key), "demoted");
});

test("系统输入闸口：后台策略下抛错，前台策略放行", () => {
  setDeliveryMode("foreground");
  assert.doesNotThrow(() => assertSystemInputAllowed("x"));
  setDeliveryMode("background");
  try {
    assert.throws(() => assertSystemInputAllowed("injectWheel"), /后台跑道禁止系统级输入/);
  } finally {
    setDeliveryMode("foreground");
  }
  assert.throws(() => setDeliveryMode("sideways"), /投递方式只能是/);
});
