import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CAPABILITY_CLASSES,
  assertSystemInputAllowed,
  buildPlan,
  cellAvailable,
  compareReadings,
  deriveLane,
  driftProblem,
  emptyLedger,
  foregroundGuardViolation,
  foregroundOnlyManifest,
  ledgerState,
  launchOptionsFor,
  NO_STARTUP_FOCUS_ENV,
  manifestProblems,
  readingOf,
  scenarioCapabilities,
  stepsCapabilities,
  setDeliveryMode,
  stepCapabilities,
} from "./delivery.mjs";
import { ACTIONS } from "./execute.mjs";
import { assertNoConflictingInstances, foreignDrift, foreignPolicyFor, snapshotForeign } from "./foreign-lumir.mjs";
import { assertTargetAllowed } from "./cu.mjs";
import { InfraError } from "./util.mjs";
import { injectChordCGEvent, injectWheel, tryForeground } from "./drive.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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
  // type：编辑器未聚焦 ⇒ 键盘 + 指针点击（驱动要点击才能聚焦）；已被前面的 type 聚焦 ⇒ 纯键盘
  assert.deepEqual(stepCapabilities({ do: "type", text: "x" }).classes, ["keyboard", "pointer-click"]);
  assert.deepEqual(stepCapabilities({ do: "type", text: "x" }, { editorFocused: true }).classes, ["keyboard"]);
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
  assert.deepEqual(stepCapabilities({ do: "focusWindow" }).classes, [], "只取前台：无指针输入");
  assert.deepEqual(stepCapabilities({ do: "focusWindow", click: true }).classes, ["pointer-click"], "click: true 会真实单击正文");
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

test("type 的形态推导按场景内焦点跟踪：首个 type / 焦点被挪走后的 type 要点击，连续 type 不要（反向必红）", () => {
  const needsClick = (steps) => stepsCapabilities(steps).map((c) => c.classes.includes("pointer-click"));
  const T = { do: "type", text: "x" };
  assert.deepEqual(needsClick([T]), [true], "场景起点未聚焦");
  // 前一个 type 已聚焦；key / waitFor / 写盘不挪焦点 ⇒ 后续 type 纯键盘
  assert.deepEqual(needsClick([T, { do: "key", key: "a" }, { do: "waitFor" }, { do: "vaultWrite" }, T]), [true, false, false, false, false]);
  // 反向必红：press / 指针 / 重启 / 打开 / 改配置 / 通知 之后焦点可能被挪走 ⇒ 再 type 又要点击
  for (const mover of [
    { do: "click", target: { role: "AXButton", name: "x" } },
    { do: "click", target: { x: 1, y: 2 } },
    { do: "restart" },
    { do: "open", file: "a.md" },
    { do: "configWrite" },
    { do: "scroll", dy: 1 },
    { do: "typeInNode", target: { role: "AXTextArea" } },
  ]) {
    const flags = needsClick([T, mover, T]);
    assert.equal(flags[2], true, `${mover.do} 之后的 type 必须重新要点击`);
  }
  // 只有 key 在前：焦点没保证，type 照样要点击
  assert.deepEqual(needsClick([{ do: "key", key: "a" }, T]), [false, true]);
  // 场景并集：含 type 的场景在无指针点击清单里只能走前台
  const m = manifest({ keyboard: true, press: true });
  assert.equal(deriveLane({ steps: [T] }, m).lane, "foreground");
  assert.match(deriveLane({ steps: [T] }, m).blockers.join("|"), /pointer-click/);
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
  // 无清单 ⇒ 一律前台，零输入场景也不例外（后台跑道的前提是清单存在）
  const zero = deriveLane({ steps: [{ do: "waitFor" }] }, foregroundOnlyManifest("d"));
  assert.equal(zero.lane, "foreground");
  assert.match(zero.blockers.join("|"), /无能力清单/);
  // 反向：有清单时零输入场景走后台；frontmost 需要前台
  assert.equal(deriveLane({ steps: [{ do: "waitFor" }] }, m).lane, "background");
  assert.equal(deriveLane({ steps: [{ do: "frontmost" }] }, m).lane, "foreground");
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

test("启动参数：后台跑道带标记 / 不要焦点 / open -g；前台跑道全空（行为与原先逐字相同）", () => {
  assert.deepEqual(launchOptionsFor("foreground"), { env: {}, windowFocus: true, openArgs: [] });
  assert.deepEqual(launchOptionsFor("background"), { env: { [NO_STARTUP_FOCUS_ENV]: "1" }, windowFocus: false, openArgs: ["-g"] });
  assert.equal(NO_STARTUP_FOCUS_ENV, "LUMIR_ACCEPTANCE_NO_STARTUP_FOCUS");
});

test("启动标记变量名与产品侧 lib.rs 读的那个是同一个（两处各写一遍会静默失效）", () => {
  const rs = readFileSync(fileURLToPath(new URL("../../../src-tauri/src/lib.rs", import.meta.url)), "utf8");
  assert.ok(rs.includes(`"${NO_STARTUP_FOCUS_ENV}"`), "src-tauri/src/lib.rs 里没有这个变量名");
});

test("跑批计划：台账状态决定后台 / 对照 / 前台；--lane 过滤；无清单全部前台", () => {
  const m = manifest({ keyboard: true, press: true });
  const mk = (id, steps) => ({ id, steps });
  const kb = (id) => mk(id, [{ do: "key", key: "a" }]);
  const ptr = mk("ptr", [{ do: "doubleClick" }]);
  const states = { verified: "verified", demoted: "demoted" };
  const stateOf = (s) => states[s.id] ?? "unverified";
  const sc = [kb("verified"), kb("demoted"), kb("fresh"), ptr];
  const all = buildPlan({ scenarios: sc, lane: "all", manifest: m, ledgerStateOf: stateOf }).runs;
  assert.deepEqual(
    all.map((r) => `${r.scenario.id}:${r.lane}${r.control ? ":control" : ""}${r.compareWithBackground ? ":compare" : ""}`),
    ["verified:background", "fresh:background:control", "demoted:foreground", "fresh:foreground:compare", "ptr:foreground"],
  );
  const bgOnly = buildPlan({ scenarios: sc, lane: "background", manifest: m, ledgerStateOf: stateOf });
  assert.deepEqual(bgOnly.runs.map((r) => r.scenario.id), ["verified", "fresh"]);
  assert.ok(!bgOnly.runs.some((r) => r.control), "--lane background 不做对照");
  assert.equal(bgOnly.skipped.length, 2);
  const fgOnly = buildPlan({ scenarios: sc, lane: "foreground", manifest: m, ledgerStateOf: stateOf }).runs;
  assert.deepEqual(fgOnly.map((r) => r.scenario.id), ["demoted", "ptr"]);
  const none = buildPlan({ scenarios: [kb("x")], lane: "all", manifest: foregroundOnlyManifest("d"), ledgerStateOf: stateOf }).runs;
  assert.deepEqual(none.map((r) => r.lane), ["foreground"]);
});

test("后台策略的闸口真的接在套件的注入函数与 tryForeground 上（不抢前台、不碰系统输入）", async () => {
  setDeliveryMode("background");
  try {
    assert.throws(() => injectChordCGEvent("cmd+a"), /后台跑道禁止系统级输入/);
    await assert.rejects(injectWheel({ x: 1, y: 1 }, { dy: 1 }), /后台跑道禁止系统级输入/);
    // tryForeground 在后台跑道里不碰驱动（传一个一碰就炸的 cu），只如实报告现状。
    const boom = new Proxy({}, { get() { throw new Error("后台跑道不应调用驱动去 AXRaise"); } });
    const fg = await tryForeground(boom, 1);
    assert.equal(fg.method, "skipped-background-lane");
    assert.deepEqual(fg.attempts, []);
  } finally {
    setDeliveryMode("foreground");
  }
});

test("含 clickNotification 的计划 ⇒ 前台跑道 ⇒ 起跑自检拒跑（游离实例清退依赖「场上零外来实例」）", () => {
  const m = manifest({ keyboard: true, press: true });
  const sc = { id: "notif", steps: [{ do: "clickNotification" }] };
  const { runs } = buildPlan({ scenarios: [sc], lane: "all", manifest: m, ledgerStateOf: () => "verified" });
  assert.equal(runs[0].lane, "foreground");
  assert.equal(foreignPolicyFor(runs), "refuse");
});

test("外来实例处置按跑道推导：含前台 ⇒ 拒跑；只含后台（含探针）⇒ 放行并记录", () => {
  assert.equal(foreignPolicyFor([{ lane: "background" }, { lane: "foreground" }]), "refuse");
  assert.equal(foreignPolicyFor([{ lane: "foreground" }]), "refuse");
  assert.equal(foreignPolicyFor([{ lane: "background" }, { lane: "background" }]), "record");
  assert.equal(foreignPolicyFor([]), "record");
});

test("独占受阻：按实际实例提示，不把普通故障转交给用户或降低退出保护", () => {
  const dev = { pid: 77, cmd: "/mock/target/debug/lumir", kind: "dev" };
  const app = { pid: 88, cmd: "/mock/Test.app/Contents/MacOS/lumir", kind: "bundle" };
  assert.doesNotThrow(() => assertNoConflictingInstances([]));
  for (const found of [[dev], [app], [app, dev]]) {
    assert.throws(() => assertNoConflictingInstances(found), error => {
      const message = error.message;
      assert.match(message, /拒绝启动/);
      assert.match(message, /只读核查/);
      assert.match(message, /保留现场.*不得选择丢弃/);
      assert.match(message, /无关工作/);
      assert.doesNotMatch(message, /停手问 Alex|请自己在下次跑批前先退出/);
      assert.equal(message.includes("开发实例：pid 77"), found.includes(dev));
      assert.equal(message.includes("非本任务实例禁止强退"), found.includes(dev));
      assert.equal(message.includes("安装版实例：pid 88"), found.includes(app));
      assert.equal(message.includes("--pause-installed"), found.includes(app));
      assert.equal(message.includes("启动时间和归属判据"), found.includes(dev));
      if (found.includes(app)) assert.match(message, /保存全部成功.*不得要求 Alex 手动退出/);
      return true;
    });
  }
});

test("外来实例快照只留 pid / 路径 / 类别；跑后消失或路径变了都报问题", () => {
  const snap = snapshotForeign([{ pid: 9, cmd: "/Applications/X.app/Contents/MacOS/lumir", kind: "bundle", startedAt: 1, etc: "不进快照" }]);
  assert.deepEqual(snap, [{ pid: 9, cmd: "/Applications/X.app/Contents/MacOS/lumir", kind: "bundle" }]);
  assert.deepEqual(foreignDrift(snap, snap), []);
  assert.match(foreignDrift(snap, [])[0], /跑后已不在/);
  assert.match(foreignDrift(snap, [{ ...snap[0], cmd: "/other" }])[0], /二进制路径变了/);
});

test("目标 pid 校验：集合外的 pid 拒发并按环境项（InfraError）报；集合内 / 不限定 / 无 pid 放行（反向必红）", () => {
  const allowed = new Set([100]);
  assert.doesNotThrow(() => assertTargetAllowed("click", 100, allowed));
  assert.doesNotThrow(() => assertTargetAllowed("click", 999, null));
  assert.doesNotThrow(() => assertTargetAllowed("list_apps", undefined, allowed));
  assert.doesNotThrow(() => assertTargetAllowed("click", undefined, null), "不限定时缺 pid 照旧放行");
  for (const tool of ["get_app_state", "click", "press_key", "type_text", "set_value", "scroll", "perform_secondary_action"]) {
    assert.throws(() => assertTargetAllowed(tool, undefined, allowed), (e) => e instanceof InfraError && /没有给目标 pid/.test(e.message), tool + " 缺 pid");
  }
  for (const tool of ["get_app_state", "click", "press_key", "type_text", "set_value", "scroll", "perform_secondary_action"]) {
    assert.throws(() => assertTargetAllowed(tool, 3633, allowed), (e) => e instanceof InfraError && /不是本次套件起的实例/.test(e.message), tool);
  }
});
