// scripts/acceptance/lib/execute.test.mjs —— 验收套件 loader / 静态校验 / 断言判定的自测
//（node:test，零新增依赖；不起真机、不需要 app）。
//
// 为什么需要它（M543）：这一层修的两条都是**静默**缺陷——「步骤表写到 front-matter 的闭合 `---`
// 之外 ⇒ 整表被丢弃、场景零断言判绿」与「一条 file 断言只判优先级最高的那个键 ⇒ 多写的键静默
// 失效」（两份 finding：`.tower/comms/findings/20261016-worker-scenfix-bug-pass-loader-check-0.md`
// 与 `20261016-worker-scenfix-bug-file-readme-sha256-mtime.md`）。两者的症状都是「没有红」，所以
// 只能靠**构造必须红的输入**来证明判据真的成立（REVIEW.md 「断言等价于子串」条）：「同内容重写、mtime 推进」
// 那个现场必须判红，且它落在哪一条记录上一眼可辨。
//
// 跑法（经 scripts/acceptance/check-suite.sh 接入 quick 与 docs CI；改过 loader / 断言实现后也可单跑）：
//   node --test scripts/acceptance/lib/execute.test.mjs
//
// 纪律（REVIEW.md 「测试污染真实环境」条）：全程对临时目录（`os.tmpdir()`）跑——不碰验收 vault、不碰用户的
// `~/.config/lumir`、不写 `.local/`。file 类断言与零断言兜底都不读 app / KimiCU，故 ctx 可桩化。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { adoptRelaunchedPid, channelSpecProblem, checkScenario, classifyWindowDragFailure, clickWithRetry, contentClickGeometry, editorOriginPt, defaultManualTransientSample, diffStatTrees, establishEditorFocus, focusedRoleReading, geomBaselineProblem, isInvalidElementError, isRetryableNotificationClickError, isStaleIndexError, KEY_CHANNELS, MANUAL_CLICK_GRACE_MS, manualClickConfig, manualTransientSampler, pickMenuBarClock, transientAxObserved, waitManualClick, keyChannel, keysTarget, loadScenario, matcher, parsePatternString, modifierSpecProblem, modifierTransitionProblem, notificationBaseline, notificationMatches, pickFreshNotification, planNodeIntoView, planWheelFallback, pointToShotPx, readAxForScreenPoint, readOnlyStatTree, readStableEditor, releaseModifier, releasePointer, resolveKeysTarget, runScenario, runTag, sampleWindowPx, scanEmbeddedJson, scopedAxOrder, screenshotSize, settleEditorless } from "./execute.mjs";
import { copyFixture, fixturesDir, resolveVaultActionPath } from "./app.mjs";
import { menuClickInvocation } from "./native-menu.mjs";
import { coordsSpace, findNode, mainWindowPlan, nodeName, parseNodes, uiNodes, windowBounds, windowDirectory } from "./ax.mjs";
import { injectChordCGEvent, isNamedKeySpec, parseChordSpec, parseKeyWindowState, readAx, SETTLE_SAMPLE_MS, settle, StepError } from "./drive.mjs";
import { InfraError, infraNoticeLines, repoRoot, secondVaultDir } from "./util.mjs";
import { encodePng } from "./png.mjs";
import {
  pickNoticeRequestId,
  simulateTapProblem,
  simulateTapSpec,
  TAP_PROBE_RECEIPT_FILE,
  TAP_PROBE_TRIGGER_FILE,
  UN_DEFAULT_ACTION_IDENTIFIER,
  waitForTapProbeReceipt,
} from "./execute.mjs";

/** 临时根（每个用例一份，跑完不清也无妨——全在 `os.tmpdir()` 下）。 */
function tmpRoot(name) {
  const dir = path.join(os.tmpdir(), `lumir-acc-selfcheck-${name}-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** 把验收 vault 与证据目录指到临时目录：`util.mjs` 在**调用时**读 env，故 import 之后设置有效。 */
function useTmpEnv(root) {
  process.env.LUMIR_ACCEPTANCE_VAULT = path.join(root, "vault");
  process.env.LUMIR_ACCEPTANCE_RESULTS = path.join(root, "results");
  fs.mkdirSync(process.env.LUMIR_ACCEPTANCE_VAULT, { recursive: true });
}

/** runScenario 的最小 ctx：证据面只留「落记录 / 出终态」两件事，AX 与截图写成桩路径。 */
function stubCtx(root, opts = {}) {
  const records = [];
  return {
    cu: opts.cu ?? {},
    injectModifierCGEvent: opts.injectModifierCGEvent,
    injectDrag: opts.injectDrag,
    injectPointer: opts.injectPointer,
    tryForeground: opts.tryForeground,
    readFrontmostPid: opts.readFrontmostPid,
    lane: opts.lane,
    pid: opts.pid ?? 0,
    manualTransientSample: opts.manualTransientSample,
    repoRoot: repoRoot(),
    foregroundNote: undefined,
    evidence: {
      records,
      startScenario: async () => root,
      record: (r) => {
        const rec = { ...r };
        records.push(rec);
        return rec;
      },
      saveAx: async () => path.join(root, "stub.ax"),
      saveShot: async () => path.join(root, "stub.jpeg"),
      logLine: () => {},
      finish: async () => ({ status: records.some((r) => r.kind === "assert" && !r.ok) ? "FAIL" : "PASS" }),
    },
  };
}

async function drive(root, scenario, opts = {}) {
  const ctx = stubCtx(root, opts);
  const { status } = await runScenario(ctx, {
    id: "selfcheck",
    item: 0,
    title: "套件自测",
    file: path.join(root, "selfcheck.md"),
    ...scenario,
  });
  return { status, records: ctx.evidence.records.filter((r) => r.kind === "assert") };
}

/** 158 事故的形态：front-matter 只有 id/item/title，`steps:` 整表写在闭合 `---` 之后。 */
const ZERO_STEPS_SCENARIO = [
  '---\nid: "158-zz-zero-steps"\nitem: 158\ntitle: 零步骤现场\n---\n',
  "steps:",
  "  - name: 整表落在 front-matter 之外",
  "    expect:",
  "      - shot: 证据",
].join("\n");

test("零步骤场景：checkScenario 挡空步骤表，并点出「整表写在闭合 --- 之外」", async () => {
  const root = tmpRoot("zero-steps");
  const file = path.join(root, "158-zz-zero-steps.md");
  fs.writeFileSync(file, ZERO_STEPS_SCENARIO);
  const scenario = await loadScenario(file);
  assert.equal(scenario.steps, undefined, "整表落在 front-matter 之外：loadScenario 拿不到 steps");
  assert.deepEqual(scenario.bodyStepKeys, ["steps"], "loadScenario 应把命中的顶层键名报给静态校验");
  const problems = checkScenario(scenario);
  assert.ok(
    problems.some((p) => p.includes("缺少 steps（步骤表必须写在 front-matter 内）")),
    `应报「缺少 steps」，实际：${JSON.stringify(problems)}`,
  );
  assert.ok(
    problems.some((p) => p.includes("整表写在 front-matter 的闭合 `---` 之外")),
    `应给出「写到 front-matter 外」的定位提示，实际：${JSON.stringify(problems)}`,
  );
});

test("clickMenuItem：静态校验要求 menu/item 非空，调用以独立 argv 传标题（不拼源码）", () => {
  const base = { id: "zz-click-menu", item: 1, title: "菜单点击", file: "zz-click-menu.md" };
  const good = {
    ...base,
    steps: [{ name: "触发", do: "clickMenuItem", menu: "File", item: "Save All" }],
  };
  assert.deepEqual(checkScenario(good), [], "完整的 menu/item 不应报问题");

  const missing = { ...base, steps: [{ name: "触发", do: "clickMenuItem" }] };
  const problems = checkScenario(missing);
  assert.ok(problems.some((p) => p.includes("需要非空 menu")), `应报缺 menu：${JSON.stringify(problems)}`);
  assert.ok(problems.some((p) => p.includes("需要非空 item")), `应报缺 item：${JSON.stringify(problems)}`);

  const invocation = menuClickInvocation(4242, "File", "Save All");
  assert.equal(invocation.command, "/usr/bin/swift");
  assert.equal(invocation.args.length, 4, "pid / menu / item 是三个独立 argv，不拼进脚本");
  assert.ok(invocation.args[0].endsWith("scripts/acceptance/lib/ax-menu.swift"));
  assert.deepEqual(invocation.args.slice(1), ["4242", "File", "Save All"]);

  // 标题里的引号 / 反斜杠原样作为 argv，不会变成 AppleScript / Swift 源码
  const tricky = menuClickInvocation(1, 'Weird "Menu"', "Item \\ Name");
  assert.equal(tricky.args[2], 'Weird "Menu"');
  assert.equal(tricky.args[3], "Item \\ Name");
});

test("步骤表写在 front-matter 内：零问题（正文里的 YAML 示例不误伤，仍被记录但不报）", async () => {
  const root = tmpRoot("steps-inside");
  const file = path.join(root, "ok-steps.md");
  fs.writeFileSync(
    file,
    [
      '---\nid: "ok-steps"\nitem: 0\ntitle: 正常场景\nsteps:',
      "  - name: 一步",
      "    expect:",
      "      - label: 截图证据",
      "        shot: 证据",
      "---",
      "",
      "## 说明",
      "",
      "```markdown",
      "steps:",
      "  - name: 这是正文里的示例",
      "```",
    ].join("\n"),
  );
  const scenario = await loadScenario(file);
  assert.equal(scenario.steps.length, 1, "front-matter 内的步骤表应被解析");
  assert.deepEqual(scenario.bodyStepKeys, ["steps"], "正文里的那一行仍被记录（供定位用）");
  assert.deepEqual(checkScenario(scenario), [], "步骤表非空时不该报任何问题");
});

test("$vault2 步骤级解析：874 的 text/target/ax/record/file 不残留字面 token", async () => {
  const file = path.join(repoRoot(), "scripts/acceptance/scenarios/874-quick-open-external-directory-and-stable-layout.md");
  const scenario = await loadScenario(file);
  const serialized = JSON.stringify(scenario.steps);
  assert.ok(!serialized.includes("$vault2"), `步骤里仍有未解析的 $vault2：${serialized}`);
  const external = `${secondVaultDir()}/`;
  const exact = scenario.steps.find((step) => step.do === "typeInNode" && step.text === `${external}root.md`);
  assert.ok(exact, "874 应先覆盖外部精确路径直接打开");
  assert.ok(JSON.stringify(exact.expect).includes("按 Enter 只读打开"));
  const type = scenario.steps.find((step) => step.do === "typeInNode" && step.text === external);
  assert.ok(type, "874 应继续覆盖外部目录一层扫描");
  assert.ok(type.target.name.includes(secondVaultDir()));
  const rootReady = scenario.steps.find((step) => step.do === "waitFor" && step.waitFor?.has?.includes("直接子项 3 条"));
  assert.ok(rootReady, "874 应等固有 beta.md + root.md + sub/ 三项扫描落定");
  assert.ok(rootReady.waitFor.has.includes(`${external}sub/`));
  const rootState = scenario.steps.find((step) => step.do === "settle" && JSON.stringify(step.expect).includes("直接子项 3 条"));
  assert.ok(rootState, "874 应在扫描落定后断言三项真实候选");
  assert.equal(scenario.steps.filter((step) => step.do === "typeInNode" && step.replace === true).length, 2, "两次目录查询切换都应使用真实替换通道");
  const record = scenario.steps.find((step) => step.do === "record");
  assert.equal(record.file, `${external}sub/child.md`);
});

test("$vault2 从 loadScenario 到执行器同源：typeInNode/ax/record/file 全链路通过，近名 token 不误吃", async () => {
  const root = tmpRoot("vault2-step-tokens");
  useTmpEnv(root);
  const second = secondVaultDir();
  let inputValue = "";
  const axText = () => [
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 123",
    "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
    "- screenshot: none — no image attached",
    "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels)",
    "",
    "```text",
    '- [0] AXApplication "Lumir"',
    '  - [1] AXWindow "Lumir" @0,0 1200×800',
    "    - [2] AXWebArea (Lumir)",
    `      - [9] AXTextArea (Quick Open ${second}) = "${inputValue}" (focused)`,
    `      - [10] AXStaticText = "${second}/sub/"`,
    "```",
  ].join("\n");
  const injected = [];
  const cu = {
    state: async () => ({ text: axText(), image: null }),
    typeText: async (_pid, text) => {
      injected.push(text);
      inputValue += text;
      return { json: { ok: true } };
    },
  };
  const file = path.join(root, "vault2-step-tokens.md");
  fs.writeFileSync(file, [
    '---\nid: "vault2-step-tokens"\nitem: 0\ntitle: 第二 vault 步骤 token\nsteps:',
    "  - name: 造第二 vault 文件",
    "    do: vaultWrite",
    "    vault: second",
    "    file: sub/child.md",
    '    content: "QO-VAULT2-E2E\\n"',
    "  - name: 经同一 token 定位并输入",
    "    do: typeInNode",
    '    target: { role: AXTextArea, name: "^Quick Open $vault2$" }',
    '    text: "$vault2/"',
    "    expect:",
    "      - label: AX 使用同一路径",
    '        ax: { has: "$vault2/sub/" }',
    "  - name: 记录同一路径",
    "    do: record",
    "    as: child-before",
    '    file: "$vault2/sub/child.md"',
    "  - name: 文件断言使用同一路径",
    "    expect:",
    "      - label: 字节未变",
    '        file: { path: "$vault2/sub/child.md", unchangedSince: child-before }',
    "      - label: 近名 token 仍按词边界保留",
    '        ax: { not: "$vault2x" }',
    "---",
    "",
  ].join("\n"));
  const scenario = await loadScenario(file);
  assert.equal(scenario.steps[1].text, `${second}/`);
  assert.equal(scenario.steps[2].file, `${second}/sub/child.md`);
  const { status, records } = await drive(root, scenario, { cu });
  assert.deepEqual(injected, [`${second}/`]);
  assert.equal(status, "PASS", JSON.stringify(records));
});

test("typeInNode replace：焦点后先全选再替换，追加默认不变且非法配置静态报 problem", async () => {
  const root = tmpRoot("type-in-node-replace");
  useTmpEnv(root);
  let inputValue = "";
  let replaceOnType = false;
  const events = [];
  const axText = () => [
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 123",
    "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
    "",
    "```text",
    '- [0] AXApplication "Lumir"',
    '  - [1] AXWindow "Lumir" @0,0 1200×800',
    "    - [2] AXWebArea (Lumir)",
    `      - [9] AXTextArea (Quick Open) = "${inputValue}" (focused)`,
    "```",
  ].join("\n");
  const cu = {
    state: async () => ({ text: axText(), image: null }),
    pressKey: async (_pid, key) => {
      events.push(`key:${key}`);
      if (key === "cmd+a") replaceOnType = true;
      return { json: { ok: true } };
    },
    typeText: async (_pid, text) => {
      events.push(`type:${text}`);
      inputValue = replaceOnType ? text : inputValue + text;
      replaceOnType = false;
      return { json: { ok: true } };
    },
  };
  const scenario = {
    steps: [
      { name: "默认追加", do: "typeInNode", target: { role: "AXTextArea", name: "^Quick Open$" }, text: "root/" },
      { name: "全选替换", do: "typeInNode", target: { role: "AXTextArea", name: "^Quick Open$" }, text: "missing/", replace: true },
      { name: "终值精确", expect: [{ label: "旧查询不残留", ax: { has: 'AXTextArea (Quick Open) = "missing/"' } }] },
    ],
  };
  const { status, records } = await drive(root, scenario, { cu });
  assert.equal(status, "PASS", JSON.stringify(records));
  assert.equal(inputValue, "missing/");
  assert.deepEqual(events, ["type:root/", "key:cmd+a", "type:missing/"]);
  const problems = checkScenario({
    steps: [{ name: "非法 replace", do: "typeInNode", target: { role: "AXTextArea", name: "x" }, text: "x", replace: "yes" }],
  });
  assert.ok(problems.some((problem) => problem.includes("replace 需要布尔值")), JSON.stringify(problems));
});

test("多键 file 断言逐键判：exists + has + not 各落一条记录", async () => {
  const root = tmpRoot("multi-keys-green");
  useTmpEnv(root);
  const { status, records } = await drive(root, {
    steps: [
      { name: "落盘探针", do: "vaultWrite", file: "probe.md", content: "甲项\n" },
      { name: "三键同写", expect: [{ label: "探针在场", file: { path: "probe.md", exists: true, has: "甲项", not: "乙项" } }] },
    ],
  });
  assert.equal(status, "PASS");
  assert.deepEqual(
    records.map((r) => `${r.ok ? "PASS" : "FAIL"} ${r.label}`),
    ["PASS 探针在场［exists］", "PASS 探针在场［has］", "PASS 探针在场［not］"],
    "三个判据键应各判一次、各落一条记录（旧实现只判优先级最高的 exists，后两条静默失效）",
  );
});

test("多键 file 断言逐键判：同内容重写 ⇒ sha256 那条绿、mtime 那条必红", async () => {
  const root = tmpRoot("multi-keys-red");
  useTmpEnv(root);
  const { status, records } = await drive(root, {
    steps: [
      { name: "落盘探针", do: "vaultWrite", file: "probe.md", content: "甲项\n" },
      { name: "记基线", do: "record", as: "基线", file: "probe.md" },
      { name: "歇一拍（保证两次写入的 mtime 可分辨）", do: "sleep", ms: 60 },
      // README 要求「不落盘」判据把两个键成对用；同一份内容重写正是 sha256 相同而 mtime 推进的
      // 现场——旧实现按优先级只判 unchangedSince，整条断言判绿（假绿），mtime 那半从未执行。
      { name: "同内容重写", do: "vaultWrite", file: "probe.md", content: "甲项\n" },
      {
        name: "双键同写",
        expect: [{ label: "没落盘", file: { path: "probe.md", unchangedSince: "基线", mtimeUnchangedSince: "基线" } }],
      },
    ],
  });
  assert.equal(records.length, 2, `双键应落两条记录，实际：${JSON.stringify(records.map((r) => r.label))}`);
  assert.ok(records.some((r) => r.ok && r.label === "没落盘［unchangedSince］"), "sha256 未变那条应 PASS");
  const mtime = records.find((r) => r.label.includes("mtimeUnchangedSince"));
  assert.ok(mtime && !mtime.ok, `mtime 已推进那条应 FAIL，实际：${JSON.stringify(records)}`);
  assert.match(mtime.label, /mtime 已推进/, "FAIL 的理由应点明 mtime 推进");
  assert.equal(status, "FAIL", "一条判据红 ⇒ 场景判红（不再被静默吞掉）");
});

test("file.exact：整篇逐字相等才 PASS；多键时各落一条记录", async () => {
  const root = tmpRoot("exact-green");
  useTmpEnv(root);
  const { status, records } = await drive(root, {
    steps: [
      { name: "落盘探针", do: "vaultWrite", file: "exact.md", content: "甲项\n乙项\n" },
      {
        name: "整篇相等",
        expect: [{ label: "整篇相等", file: { path: "exact.md", exists: true, exact: "甲项\n乙项\n" } }],
      },
    ],
  });
  assert.equal(status, "PASS");
  assert.deepEqual(
    records.map((r) => `${r.ok ? "PASS" : "FAIL"} ${r.label}`),
    ["PASS 整篇相等［exists］", "PASS 整篇相等［exact］"],
    "多键断言逐键判定、各落一条记录",
  );
});

test("file.exact：错内容（含只差一个尾换行）判 FAIL，理由带两端字符数", async () => {
  const root = tmpRoot("exact-red");
  useTmpEnv(root);
  const { status, records } = await drive(root, {
    steps: [
      { name: "落盘探针", do: "vaultWrite", file: "exact.md", content: "甲项\n" },
      { name: "少尾换行", expect: [{ label: "逐字比较", file: { path: "exact.md", exact: "甲项" } }] },
    ],
  });
  assert.equal(status, "FAIL");
  const rec = records.find((r) => r.label.includes("逐字比较") && !r.ok);
  assert.ok(rec, `应有一条 FAIL 记录，实际：${JSON.stringify(records)}`);
  assert.match(rec.label, /内容不一致：期望 2 字符，实际 3 字符/, "FAIL 理由要点明两端字符数");
  assert.match(rec.detail ?? "", /expected="甲项" actual="甲项\\n"/, "detail 带两端原文（JSON 转义）");
});

// change add-default-note-name-nov24（评审 r1 P2-1 的反向验证）：场景 728 用 exact: ""
// 证明「新建文件为空」与「撞名后既有文件未被覆盖」。这里同时钉住正向与反向：真正的空文件
// PASS；同一路径先空后写入非空内容时，exact: "" 必须 FAIL——若实现退回 has: ""（子串），
// 非空内容也会被空串命中，这条会假绿。
test("file.exact：空串只匹配真正的空文件；非空内容必须 FAIL（场景 728 的反向验证）", async () => {
  const root = tmpRoot("exact-empty");
  useTmpEnv(root);
  const empty = await drive(root, {
    steps: [
      { name: "写空文件", do: "vaultWrite", file: "empty.md", content: "" },
      { name: "空串匹配", expect: [{ label: "空文件", file: { path: "empty.md", exact: "" } }] },
    ],
  });
  assert.equal(empty.status, "PASS", "真正的空文件应 PASS");

  const overwritten = await drive(root, {
    steps: [
      { name: "先写空文件", do: "vaultWrite", file: "probe.md", content: "" },
      { name: "再写非空内容（模拟撞名覆盖）", do: "vaultWrite", file: "probe.md", content: "非空正文\n" },
      { name: "空串不匹配", expect: [{ label: "空文件", file: { path: "probe.md", exact: "" } }] },
    ],
  });
  assert.equal(overwritten.status, "FAIL", "非空内容不得被空串命中");
  const rec = overwritten.records.find((r) => !r.ok);
  assert.ok(rec, `应有一条 FAIL 记录，实际：${JSON.stringify(overwritten.records)}`);
  assert.match(rec.label, /内容不一致：期望 0 字符，实际 5 字符/);
});

test("file.exact：文件缺失 / 目标是目录一律 FAIL（不把读不到当成空）", async () => {
  const root = tmpRoot("exact-missing");
  useTmpEnv(root);
  fs.mkdirSync(path.join(process.env.LUMIR_ACCEPTANCE_VAULT, "adir"), { recursive: true });
  const missing = await drive(root, {
    steps: [{ name: "缺失", expect: [{ file: { path: "nope.md", exact: "" } }] }],
  });
  assert.equal(missing.status, "FAIL");
  assert.match(missing.records[0].label, /文件不存在/);

  const dir = await drive(root, {
    steps: [{ name: "目录", expect: [{ file: { path: "adir", exact: "" } }] }],
  });
  assert.equal(dir.status, "FAIL");
  assert.match(dir.records[0].label, /是目录/);
});

test("file.exact 静态校验：非字符串（null / 数值 / 表）在 --check 阶段即报 problem", () => {
  const errs = (spec) =>
    checkScenario({ id: "exact-check", item: 0, steps: [{ name: "校验", expect: [{ file: { path: "a.md", exact: spec } }] }] });
  for (const bad of [null, 42, { text: "x" }]) {
    assert.ok(
      errs(bad).some((p) => p.includes("file.exact 需要字符串")),
      `${JSON.stringify(bad)} 应报 file.exact 类型问题，实际：${JSON.stringify(errs(bad))}`,
    );
  }
  assert.deepEqual(errs("甲"), [], "合法字符串不应报问题");
});

test("file.jsonl：按字段判、与键序无关（serde_json 的字母序现场，M612 场景 170/171 红因）", async () => {
  const root = tmpRoot("jsonl-order-insensitive");
  useTmpEnv(root);
  // 实际落盘形状：serde_json 的 Map 是 BTreeMap ⇒ cron_click 的字段按 action→event→ok→task
  // 排列，而旧断言按 event→task→ok→action 写死顺序，永不命中（场景 171 的「已验证」红因）。
  const line = JSON.stringify({ action: "run", event: "cron_click", ok: "true", task: "acc-cron-click" });
  const { status, records } = await drive(root, {
    steps: [
      { name: "写一行日志", do: "vaultWrite", file: "log.jsonl", content: `${line}\n` },
      {
        name: "字段序无关",
        expect: [
          {
            label: "点击被处理",
            file: {
              path: "log.jsonl",
              jsonl: { event: "cron_click", task: "acc-cron-click", ok: "true", action: "run" },
            },
          },
        ],
      },
    ],
  });
  assert.equal(status, "PASS", `字母序落盘的那一行应命中，实际：${JSON.stringify(records)}`);
});

test("file.jsonl：字段值不符 / 字段缺席一律 FAIL（不是「有 event 就算过」）", async () => {
  const root = tmpRoot("jsonl-miss");
  useTmpEnv(root);
  const line = JSON.stringify({ action: "run", event: "cron_click", ok: "false", task: "acc-cron-click" });
  const { status, records } = await drive(root, {
    steps: [
      { name: "写一行日志", do: "vaultWrite", file: "log.jsonl", content: `${line}\n` },
      {
        name: "值不符与字段缺席",
        expect: [
          { label: "ok 不符", file: { path: "log.jsonl", jsonl: { event: "cron_click", ok: "true" } } },
          { label: "字段缺席", file: { path: "log.jsonl", jsonl: { event: "cron_click", action: "open-session" } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "两条判据都应红");
  assert.deepEqual(
    records.map((r) => r.ok),
    [false, false],
    `期望两条判据都 FAIL，实际：${JSON.stringify(records)}`,
  );
});

test("file.jsonl：布尔 / 数值期望按日志的字符串化口径比较（ok: true 命中 \"true\"）", async () => {
  const root = tmpRoot("jsonl-scalar-coercion");
  useTmpEnv(root);
  const line = JSON.stringify({ event: "cron_notified", kind: "trigger", ok: "true", count: "3", task: "t" });
  const { status } = await drive(root, {
    steps: [
      { name: "写一行日志", do: "vaultWrite", file: "log.jsonl", content: `${line}\n` },
      {
        name: "标量比较",
        expect: [{ label: "字符串日志字段", file: { path: "log.jsonl", jsonl: { ok: true, count: 3, kind: "trigger" } } }],
      },
    ],
  });
  assert.equal(status, "PASS", "日志字段恒为字符串（logging.rs 的 field_text），数值 / 布尔期望应等价比较");
});

test("file.jsonl 静态校验：空表 / 非标量值 / 非 JSONL 解析输入写错即报 problem", () => {
  const errs = (spec) => checkScenario({ id: "jsonl-check", item: 0, steps: [{ name: "校验", expect: [{ file: { path: "log.jsonl", ...spec } }] }] });
  assert.ok(errs({ jsonl: {} }).some((p) => p.includes("jsonl") && p.includes("至少一个字段")), "空 jsonl 应报 problem");
  assert.ok(
    errs({ jsonl: { event: { nested: true } } }).some((p) => p.includes("jsonl.event")),
    "嵌套值应报 problem（日志字段只有标量）",
  );
});

/** 会话留存里工具结果的两层形态：外层是 `llm_request` 行，`messages[]` 里
 *  `function_call_output.output` 是**字符串化 JSON**（M783；`turn.rs` 把工具结果再序列化一次）。 */
function sessionRequestLine(messages) {
  return JSON.stringify({ payload: { kind: "llm_request", request: { messages } }, ts: 1780000000000 });
}

/** 一对 `function_call` + `function_call_output`（工具名只在 call 上，输出项靠 call_id 配对）。
 *  `output` 传对象 = 按真实形态再序列化一次；传字符串 = 原样落盘（构造坏 JSON 现场用）。 */
function toolPair(callId, name, output) {
  return [
    { arguments: "{}", call_id: callId, name, type: "function_call" },
    { call_id: callId, output: typeof output === "string" ? output : JSON.stringify(output), type: "function_call_output" },
  ];
}

test("file.jsonlOutput：解析后按字段判，条目在数组里也能命中（工具名经 call_id 配对）", async () => {
  const root = tmpRoot("jsonl-output-nested");
  useTmpEnv(root);
  const line = sessionRequestLine(
    toolPair("c1", "vault_list", {
      entries: [{ kind: "file", path: "keep.md" }, { kind: "directory", path: "node_modules" }],
      ok: true,
    }),
  );
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "解析后判字段",
        expect: [
          { label: "目录条目", file: { path: "s.jsonl", jsonlOutput: { tool: "vault_list", has: { kind: "directory", path: "node_modules" } } } },
        ],
      },
    ],
  });
  assert.equal(status, "PASS", `嵌套数组里的条目应命中，实际：${JSON.stringify(records)}`);
  assert.match(records[0].detail ?? "", /entries\[1\]/, "证据里应给出命中位置（entries[1]）");
});

test("file.jsonlOutput：字段值逐字比较——行尾换行多一个字节都不成立（完整 stdout 口径）", async () => {
  const root = tmpRoot("jsonl-output-exact");
  useTmpEnv(root);
  const line = sessionRequestLine(toolPair("cat", "cli_run", { command: "cat", ok: true, stdout: "KEEP sibling\n" }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "完整 stdout 与去尾换行两种写法",
        expect: [
          {
            label: "完整 stdout",
            file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { command: "cat", stdout: "KEEP sibling\n" } } },
          },
          {
            label: "少了行尾换行（必须红）",
            file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { stdout: "KEEP sibling" } } },
          },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "第二条少一个字节必须判红，否则「完整 stdout」没有区分度");
  assert.deepEqual(records.map((r) => r.ok), [true, false], `期望 [PASS, FAIL]，实际：${JSON.stringify(records)}`);
});

test("file.jsonlOutput：限定工具名才有区分度——同片段在别的工具结果里不算命中", async () => {
  const root = tmpRoot("jsonl-output-tool-scope");
  useTmpEnv(root);
  const line = sessionRequestLine([
    ...toolPair("l1", "vault_list", { entries: [{ kind: "file", path: "note.md" }] }),
    ...toolPair("r1", "vault_read", { content: "note.md", path: "note.md" }),
  ]);
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "换工具名就不再命中",
        expect: [
          { label: "vault_read 命中", file: { path: "s.jsonl", jsonlOutput: { tool: "vault_read", has: { path: "note.md" } } } },
          { label: "cli_run 无结果（必须红）", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { path: "note.md" } } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "工具名限定不生效时第二条会恒绿——这是「同片段在别的工具结果里」的假绿形态");
  assert.deepEqual(records.map((r) => r.ok), [true, false], `期望 [PASS, FAIL]，实际：${JSON.stringify(records)}`);
  assert.match(records[1].label, /没有 cli_run 的工具结果/, "红因应点明「没有该工具的结果」而不是「字段不符」");
});

test("file.jsonlOutput：同一工具多次调用的结果互不冒充（负向必须真的读到递归那次）", async () => {
  const root = tmpRoot("jsonl-output-two-calls");
  useTmpEnv(root);
  const line = sessionRequestLine([
    ...toolPair("root", "vault_list", { entries: [{ kind: "file", path: "note.md" }] }),
    ...toolPair("rec", "vault_list", { entries: [{ kind: "file", path: "notes/deep.md" }], path: "notes" }),
  ]);
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "默认调用与递归调用互不冒充",
        expect: [
          { label: "递归结果在场", file: { path: "s.jsonl", jsonlOutput: { tool: "vault_list", has: { path: "notes/deep.md" } } } },
          {
            label: "反向要说它含（必须红＝证明真的读到了递归那次）",
            file: { path: "s.jsonl", jsonlOutput: { tool: "vault_list", not: { path: "notes/deep.md" } } },
          },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "负向那条必须红——若它绿，说明只看了一次调用（旧口径的覆盖假象）");
  assert.deepEqual(records.map((r) => r.ok), [true, false], `期望 [PASS, FAIL]，实际：${JSON.stringify(records)}`);
  assert.match(records[0].detail ?? "", /\(rec\)/, "正向命中的证据应指出出自哪次调用");
});

test("file.jsonlOutput：没有工具结果的现场，not 必须 FAIL（不许在空输入上恒绿）", async () => {
  const root = tmpRoot("jsonl-output-empty");
  useTmpEnv(root);
  const line = JSON.stringify({ payload: { kind: "session_open", session_id: "s1" }, ts: 1 });
  const { status, records } = await drive(root, {
    steps: [
      { name: "只有 session_open 的留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "负向断言无输入",
        expect: [{ label: "不该恒绿", file: { path: "s.jsonl", jsonlOutput: { not: { stdout: "/" } } } }],
      },
    ],
  });
  assert.equal(status, "FAIL", "一条工具结果都没有时，负向断言没有可判的输入，必须判红（REVIEW.md「读不到当成空」条）");
  assert.match(records[0].label, /没有任何可解析的工具结果/, "红因应点明「没有工具结果」");
});

test("file.jsonlOutput：坏 JSON / 缺 output / 类型错误一律显式 FAIL（不静默跳过）", async () => {
  const cases = [
    { name: "坏 JSON 行", content: '{"payload":{broken\n', want: /不是合法 JSON/ },
    {
      name: "output 缺失",
      content: `${sessionRequestLine([{ call_id: "c1", type: "function_call_output" }])}\n`,
      want: /缺 output 或不是字符串/,
    },
    {
      name: "output 不是字符串",
      content: `${sessionRequestLine([{ call_id: "c1", output: { stdout: "/" }, type: "function_call_output" }])}\n`,
      want: /缺 output 或不是字符串/,
    },
    {
      name: "内层不是合法 JSON",
      content: `${sessionRequestLine(toolPair("c1", "cli_run", '{"stdout":"/\\n"'))}\n`,
      want: /的 output 不是合法 JSON/,
    },
    {
      name: "内层不是对象",
      content: `${sessionRequestLine(toolPair("c1", "cli_run", '"/"'))}\n`,
      want: /的 output 不是 JSON 对象/,
    },
    {
      name: "输出项缺 call_id",
      content: `${sessionRequestLine([{ output: '{"stdout":"/"}', type: "function_call_output" }])}\n`,
      want: /缺 call_id/,
    },
  ];
  for (const c of cases) {
    const root = tmpRoot(`jsonl-output-bad-${cases.indexOf(c)}`);
    useTmpEnv(root);
    const { status, records } = await drive(root, {
      steps: [
        { name: "写坏现场", do: "vaultWrite", file: "s.jsonl", content: c.content },
        {
          name: c.name,
          expect: [
            { label: c.name, file: { path: "s.jsonl", jsonlOutput: { has: { stdout: "/" } } } },
            { label: `${c.name}（负向同样要红）`, file: { path: "s.jsonl", jsonlOutput: { not: { stdout: "/x" } } } },
          ],
        },
      ],
    });
    assert.equal(status, "FAIL", `${c.name}：坏现场必须判红，实际记录：${JSON.stringify(records)}`);
    for (const r of records) assert.match(r.label, c.want, `${c.name}：红因应可定位，实际：${r.label}`);
  }
});

test("file.jsonlOutput：工具名限定遇到配不上 function_call 的输出时显式 FAIL（不静默排除）", async () => {
  const root = tmpRoot("jsonl-output-orphan");
  useTmpEnv(root);
  // 只有输出项、没有配对的 function_call：无法判定工具归属，按工具名限定断言时不能默默跳过它。
  const line = sessionRequestLine([{ call_id: "orphan", output: '{"stdout":"/"}', type: "function_call_output" }]);
  const { status, records } = await drive(root, {
    steps: [
      { name: "孤立输出", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "按工具名限定",
        expect: [{ label: "配不上 call", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", not: { stdout: "/" } } } }],
      },
    ],
  });
  assert.equal(status, "FAIL", "归属不明时按工具名限定的负向断言必须红（否则一行坏数据就能藏起命中）");
  assert.match(records[0].label, /配不上 function_call/, "红因应点明归属无法判定");
});

test("file.jsonlOutput：顶层 has / not 写成 null（YAML 空值）或非法形状时运行期显式 FAIL，不抛 TypeError", async () => {
  const root = tmpRoot("jsonl-output-null-shape");
  useTmpEnv(root);
  const line = sessionRequestLine(toolPair("c1", "cli_run", { command: "cat", ok: true, stdout: "KEEP\n" }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "空判据与非法形状",
        expect: [
          // r1 P1-1：`has: null` 曾被 `has ?? not` 合并成 undefined，判定期 `Object.keys(null)` 抛
          // TypeError——真机跑批不重跑静态校验，运行期必须自己判形状并显式 FAIL。
          { label: "has: null", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: null } } },
          { label: "not: null", file: { path: "s.jsonl", jsonlOutput: { not: null } } },
          // `Object.keys(42) === []` 会让子集匹配在空键集上退化成「匹配一切」——同一道运行期守卫挡住。
          { label: "has: 42（形状非法，必须红而不是匹配一切）", file: { path: "s.jsonl", jsonlOutput: { has: 42 } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "三条都必须判红（TypeError 会中断整场而不是落一条 FAIL 记录）");
  assert.deepEqual(records.map((r) => r.ok), [false, false, false], `期望三条都 FAIL，实际：${JSON.stringify(records)}`);
  for (const r of records) {
    assert.match(r.label, /jsonlOutput 需要 has 或 not/, `红因应点明判据形态，实际：${r.label}`);
  }
});

test("file.jsonlOutput 静态校验：未知键 / 方向不唯一 / 空期望 / null 值 / tool 非字符串都报 problem", () => {
  const errs = (spec) =>
    checkScenario({ id: "jsonl-output-check", item: 0, steps: [{ name: "校验", expect: [{ file: { path: "s.jsonl", jsonlOutput: spec } }] }] });
  assert.deepEqual(errs({ tool: "cli_run", has: { stdout: "/" } }), [], "合法形态不该报 problem");
  assert.ok(errs({}).some((p) => p.includes("需要 { tool?, has | not }")), "空对象应报 problem");
  assert.ok(
    errs({ has: { a: 1 }, not: { b: 2 } }).some((p) => p.includes("恰取一种判据")),
    "同时写 has / not 应报 problem（方向不唯一）",
  );
  assert.ok(errs({ tool: "cli_run" }).some((p) => p.includes("恰取一种判据")), "只写 tool 应报 problem（没有判据）");
  assert.ok(errs({ has: {} }).some((p) => p.includes("需要非空对象")), "空 has 应报 problem");
  // 顶层 `has:` / `not:` 的空写法在 YAML 里就是 null（r1 P1-1）：它必须与「没写过这个键」区分开，
  // 不许被 `has ?? not` 吞成 undefined 而跳过形状校验。
  assert.ok(
    errs({ has: null }).some((p) => p.includes("file.jsonlOutput.has 需要非空对象")),
    "顶层 has: null 应报 problem（`has ?? not` 会把 null 吞成 undefined 而静默放行）",
  );
  assert.ok(
    errs({ not: null }).some((p) => p.includes("file.jsonlOutput.not 需要非空对象")),
    "顶层 not: null 应报 problem（对照方向：not 的 null 同样不算判据）",
  );
  // 嵌套 null 仍是另一条口径：它落在字段值上，报的是字段路径而不是方向名。
  assert.ok(errs({ has: { stdout: null } }).some((p) => p.includes("file.jsonlOutput 的 stdout")), "嵌套 null 期望值应报 problem");
  assert.ok(errs({ has: { entries: [] } }).some((p) => p.includes("entries")), "空数组期望值应报 problem");
  assert.ok(errs({ tool: 42, has: { a: 1 } }).some((p) => p.includes("tool 需要非空字符串")), "非字符串 tool 应报 problem");
  assert.ok(errs({ hsa: { a: 1 } }).some((p) => p.includes("未知键 hsa")), "拼错键名应报 problem（否则静默不判）");
});

/** 重定向工具结果的真实形态（`permissions.rs` 的 `Redirect::message()`）：结构化载荷是 `message`
 *  字符串里的一段 JSON 文本，字段判据够不到——`message#json` 就是给它开的窄门（M784）。 */
function redirectOutput({ targets = ["harness-note.md", "harness-renamed.md"], suggested = "vault_move" } = {}) {
  const payload = JSON.stringify({ reason: "write_target_in_vault", targets, ...(suggested ? { suggested_tool: suggested } : {}) });
  return {
    ok: false,
    code: "cli_redirected_to_vault_tool",
    message: `写目标在 vault 内（${targets.join("、")}），已被闸门改道。\n<<<LUMIR_REDIRECT_VAULT_TOOL>>>\n${payload}\n<<<END_LUMIR_REDIRECT_VAULT_TOOL>>>`,
  };
}

test("file.jsonlOutput：message#json 只对精确键名二次解析，普通 message 仍逐字比较", async () => {
  const root = tmpRoot("jsonl-output-embedded-key");
  useTmpEnv(root);
  const out = redirectOutput();
  const line = sessionRequestLine(toolPair("mv1", "cli_run", out));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "窄域键名 vs 普通 message",
        expect: [
          {
            label: "载荷字段命中（message#json）",
            file: {
              path: "s.jsonl",
              jsonlOutput: { tool: "cli_run", has: { code: "cli_redirected_to_vault_tool", "message#json": { reason: "write_target_in_vault", suggested_tool: "vault_move" } } },
            },
          },
          // 窄域：写错一个字符就是普通字段名，结果对象上没有这个键 ⇒ 恒不命中（不许被当成通配）。
          {
            label: "键名差一个字符（必须红）",
            file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#jsonx": { suggested_tool: "vault_move" } } } },
          },
          // 普通 `message` 的语义不变：仍按整段字符串逐字相等比（这里是真实文案 ⇒ 绿）。
          { label: "普通 message 逐字相等", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { message: out.message } } } },
          {
            label: "普通 message 差一个字符（必须红）",
            file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { message: out.message.replace("vault_move", "vault_movex") } } },
          },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "两条必须红的判据要真的红（窄域键名 / 普通 message 逐字）");
  assert.deepEqual(records.map((r) => r.ok), [true, false, true, false], `期望 [PASS, FAIL, PASS, FAIL]，实际：${JSON.stringify(records)}`);
});

test("file.jsonlOutput：message 整段就是 JSON 时 message#json 同样成立（纯 JSON 与「人话 + 载荷」同一套判据）", async () => {
  const root = tmpRoot("jsonl-output-embedded-pure");
  useTmpEnv(root);
  const payload = { reason: "write_target_in_vault", targets: ["a.md"], suggested_tool: "vault_create" };
  const line = sessionRequestLine(toolPair("c1", "cli_run", { code: "cli_redirected_to_vault_tool", message: JSON.stringify(payload), ok: false }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "整段即 JSON",
        expect: [
          { label: "整段 JSON 命中", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_create" } } } } },
          { label: "值不同（必须红）", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "第二条必须红（区分度）");
  assert.deepEqual(records.map((r) => r.ok), [true, false], `期望 [PASS, FAIL]，实际：${JSON.stringify(records)}`);
});

test("file.jsonlOutput：message#json 的 targets 判顺序与完整值（换序 / 少一项 / 多一项都红）", async () => {
  const root = tmpRoot("jsonl-output-embedded-targets");
  useTmpEnv(root);
  const line = sessionRequestLine(toolPair("mv1", "cli_run", redirectOutput()));
  const expect = (targets) => ({
    file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { targets } } } },
  });
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "数组按值相等判（顺序 + 元素个数 + 每个元素）",
        expect: [
          { label: "两侧、原序", ...expect(["harness-note.md", "harness-renamed.md"]) },
          { label: "换序（必须红）", ...expect(["harness-renamed.md", "harness-note.md"]) },
          { label: "少一项（必须红）", ...expect(["harness-note.md"]) },
          { label: "多一项（必须红）", ...expect(["harness-note.md", "harness-renamed.md", "extra.md"]) },
          { label: "元素值差一个字符（必须红）", ...expect(["harness-note.md", "harness-renamed.md "]) },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "换序 / 少项 / 多项 / 值不同都必须红——否则 targets 判据没有区分度");
  assert.deepEqual(records.map((r) => r.ok), [true, false, false, false, false], `期望 [PASS, FAIL×4]，实际：${JSON.stringify(records)}`);
});

test("file.jsonlOutput：message#json 的坏现场（取不出 JSON 对象 / message 非字符串）has 与 not 都 FAIL", async () => {
  const cases = [
    { name: "message 里没有花括号块", value: "已被改道：请改用 vault 工具完成这次写操作", want: /没有可解析成 JSON 对象的片段/ },
    { name: "花括号块不是合法 JSON", value: '已被改道：{"reason":} 完成', want: /没有可解析成 JSON 对象的片段/ },
    { name: "message 不是字符串", value: 42, want: /message 不是字符串/ },
  ];
  for (const c of cases) {
    const root = tmpRoot(`jsonl-output-embedded-bad-${cases.indexOf(c)}`);
    useTmpEnv(root);
    const line = sessionRequestLine(toolPair("c1", "cli_run", { code: "cli_redirected_to_vault_tool", message: c.value, ok: false }));
    const { status, records } = await drive(root, {
      steps: [
        { name: "写坏现场", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
        {
          name: c.name,
          expect: [
            { label: c.name, file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } } } },
            { label: `${c.name}（负向同样要红）`, file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", not: { "message#json": { suggested_tool: "vault_move" } } } } },
          ],
        },
      ],
    });
    assert.equal(status, "FAIL", `${c.name}：解析不出来就必须红，实际记录：${JSON.stringify(records)}`);
    assert.deepEqual(records.map((r) => r.ok), [false, false], `${c.name}：has 与 not 都要 FAIL（负向不许在坏现场上恒绿）`);
    for (const r of records) assert.match(r.label, c.want, `${c.name}：红因应点明二次解析失败，实际：${r.label}`);
  }
});

test("file.jsonlOutput：没有结果带 message 时 message#json 的 has 与 not 都 FAIL（不许空过）", async () => {
  const root = tmpRoot("jsonl-output-embedded-absent");
  useTmpEnv(root);
  const line = sessionRequestLine(toolPair("c1", "cli_run", { command: "echo", ok: true, stdout: "HNE-ALLOWED\n" }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "没有 message 载体",
        expect: [
          { label: "正向无载体", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } } } },
          { label: "负向无载体（必须红）", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", not: { "message#json": { suggested_tool: "vault_move" } } } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "一条带 message 的结果都没有时，负向断言没有可判的输入，必须判红（REVIEW.md「读不到当成空」条）");
  assert.deepEqual(records.map((r) => r.ok), [false, false], `期望两条都 FAIL，实际：${JSON.stringify(records)}`);
  for (const r of records) assert.match(r.label, /没有任何对象带 message/, "红因应点明「没有 message 载体」");
});

test("file.jsonlOutput 静态校验：message#json 的期望值必须是非空对象", () => {
  const errs = (spec) =>
    checkScenario({ id: "jsonl-embedded-check", item: 0, steps: [{ name: "校验", expect: [{ file: { path: "s.jsonl", jsonlOutput: spec } }] }] });
  assert.deepEqual(errs({ tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } }), [], "合法形态不该报 problem");
  assert.deepEqual(errs({ has: { wrapper: { "message#json": { a: 1 } } } }), [], "任意层级的 message#json 都合法（匹配器逐层下探）");
  assert.ok(errs({ has: { "message#json": ["vault_move"] } }).some((p) => p.includes("message#json")), "数组期望值应报 problem");
  assert.ok(errs({ has: { "message#json": {} } }).some((p) => p.includes("message#json")), "空对象期望值应报 problem");
  assert.ok(errs({ has: { "message#json": null } }).some((p) => p.includes("message#json")), "null 期望值应报 problem");
  assert.ok(errs({ not: { wrapper: { "message#json": "vault_move" } } }).some((p) => p.includes("wrapper.message#json")), "嵌套层级的坏形状也要报 problem（红因给字段路径）");
});

test("message#json 的扫描是单趟：连续未闭合 { 不做 JSON.parse，嵌套配对块只解析最外层", () => {
  // 评审 P2-1 现场：旧实现从每个 `{` 重扫后缀，20k 个未闭合 `{` 是 O(n²)（约 430ms）。
  const unclosed = scanEmbeddedJson("{".repeat(20000));
  assert.deepEqual(unclosed.objects, [], "未闭合 `{` 不产出候选");
  assert.equal(unclosed.parsed, 0, "连续 20k 个未闭合 `{` 的 parse 次数必须是 0");
  assert.equal(scanEmbeddedJson("{".repeat(200000)).parsed, 0, "parse 次数不随未闭合 `{` 的数量增长（200k 仍是 0）");
  // 嵌套配对块：外层一次 parse，内层对象靠递归收集——若内层各自 parse，总量又回到 O(n²) 量级。
  const nested = scanEmbeddedJson("{".repeat(5000) + "}".repeat(5000));
  assert.equal(nested.parsed, 1, "嵌套配对块只解析最外层一次");
  assert.deepEqual(nested.objects, [], "这段不是合法 JSON，不产出候选");
  // 正常形态（人话 + 一段载荷）：一次解析。
  assert.equal(scanEmbeddedJson('已被闸门改道：{"suggested_tool":"vault_move"} 完成').parsed, 1);
});

test("message#json：嵌套对象与数组里的对象都能命中（外层解析后递归收集，不靠内层再 parse）", async () => {
  const root = tmpRoot("jsonl-output-embedded-nested");
  useTmpEnv(root);
  const message = `改道 ${JSON.stringify({ list: [{ targets: ["a.md"] }], outer: { payload: { suggested_tool: "vault_move" } } })}`;
  const line = sessionRequestLine(toolPair("c1", "cli_run", { code: "cli_redirected_to_vault_tool", message, ok: false }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "嵌套层级",
        expect: [
          { label: "嵌套对象里的字段", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } } } },
          { label: "数组里的对象字段", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { targets: ["a.md"] } } } } },
          { label: "值不同（必须红）", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_movex" } } } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "第三条必须红（区分度）");
  assert.deepEqual(records.map((r) => r.ok), [true, true, false], `期望 [PASS, PASS, FAIL]，实际：${JSON.stringify(records)}`);
});

test("message#json：字符串内的花括号 / 转义引号不算边界，未配对的 } 忽略后继续扫", async () => {
  const root = tmpRoot("jsonl-output-embedded-braces");
  useTmpEnv(root);
  // 载荷的值里含 `}` / `{` 与转义引号；前缀里还有一个未配对的 `}`（栈空，必须忽略）。
  const payload = { note: '} { "q" \\ 尾', suggested_tool: "vault_move" };
  const message = `改道 } 完成 ${JSON.stringify(payload)} 结束`;
  const line = sessionRequestLine(toolPair("c1", "cli_run", { code: "cli_redirected_to_vault_tool", message, ok: false }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "字符串内括号",
        expect: [
          { label: "字符串里的括号不影响切块", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } } } },
          { label: "连字符串值一起判（逐字）", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { note: payload.note } } } } },
          { label: "值差一个字符（必须红）", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { note: `${payload.note}x` } } } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "第三条必须红");
  assert.deepEqual(records.map((r) => r.ok), [true, true, false], `期望 [PASS, PASS, FAIL]，实际：${JSON.stringify(records)}`);
});

test("message#json：坏区块跳过、后面的区块照旧解析（坏 JSON 后继续寻找）", async () => {
  const root = tmpRoot("jsonl-output-embedded-bad-then-good");
  useTmpEnv(root);
  const message = '首个 {"bad": } 载荷 {"suggested_tool":"vault_move"} 结束';
  const line = sessionRequestLine(toolPair("c1", "cli_run", { code: "cli_redirected_to_vault_tool", message, ok: false }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "坏块在前、好块在后",
        expect: [
          { label: "后面的区块仍被解析", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } } } },
        ],
      },
    ],
  });
  assert.equal(status, "PASS", `坏区块不该挡住后面的好区块，实际：${JSON.stringify(records)}`);
});

test("message#json：外层区块畸形时不再向内找（单趟扫描的边界，fail-closed 双向红）", async () => {
  const root = tmpRoot("jsonl-output-embedded-bad-outer");
  useTmpEnv(root);
  // 外层 `{ … }` 不是合法 JSON，内层那个对象旧实现会命中；新实现按「该区域整体畸形」处理——
  // 这是单趟扫描刻意的语义收窄（见 scanEmbeddedJson 的注释），两个方向都必须显式 FAIL 而不是静默。
  const message = '改道 { 说明 {"suggested_tool":"vault_move"}} 结束';
  const line = sessionRequestLine(toolPair("c1", "cli_run", { code: "cli_redirected_to_vault_tool", message, ok: false }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "外层畸形",
        expect: [
          { label: "正向", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", has: { "message#json": { suggested_tool: "vault_move" } } } } },
          { label: "负向同样要红", file: { path: "s.jsonl", jsonlOutput: { tool: "cli_run", not: { "message#json": { suggested_tool: "vault_move" } } } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "外层畸形 ⇒ 取不出对象 ⇒ 两个方向都 FAIL（不静默当成「不含」）");
  assert.deepEqual(records.map((r) => r.ok), [false, false], `期望两条都 FAIL，实际：${JSON.stringify(records)}`);
  for (const r of records) assert.match(r.label, /没有可解析成 JSON 对象的片段/, "红因应点明取不出对象");
});

test("file.has / file.jsonl 与 file.jsonlOutput 的分工：手写未转义片段在字节层不命中", async () => {
  const root = tmpRoot("jsonl-output-vs-has");
  useTmpEnv(root);
  const line = sessionRequestLine(toolPair("rec", "vault_list", { entries: [{ kind: "file", path: "notes/deep.md" }] }));
  const { status, records } = await drive(root, {
    steps: [
      { name: "写会话留存", do: "vaultWrite", file: "s.jsonl", content: `${line}\n` },
      {
        name: "字节层 vs 解析层",
        expect: [
          // M777 现场：按未转义形态写在字节层恒不命中（假红），这一条钉住「为什么需要 jsonlOutput」。
          { label: "字节层手写未转义片段（必须红）", file: { path: "s.jsonl", has: '{"path":"notes/deep.md"}' } },
          { label: "解析层同语义", file: { path: "s.jsonl", jsonlOutput: { tool: "vault_list", has: { path: "notes/deep.md" } } } },
          // 行顶层字段仍归 file.jsonl（不动既有语义；`kind` 在行的 `payload` 里，够不到）。
          { label: "行顶层字段归 file.jsonl", file: { path: "s.jsonl", jsonl: { ts: 1780000000000 } } },
        ],
      },
    ],
  });
  assert.equal(status, "FAIL", "字节层那条必须红——它绿就说明转义层不存在，本判据的前提要重查");
  assert.deepEqual(records.map((r) => r.ok), [false, true, true], `期望 [FAIL, PASS, PASS]，实际：${JSON.stringify(records)}`);
});

// 用原场景的末步骤判据判合成留存。输入取自模拟服务脚本和笔记，不从被测判据反推。
async function exerciseRoundtrip(t, id, afterAbort) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-read-roundtrip-"));
  const saved = ["LUMIR_ACCEPTANCE_VAULT", "LUMIR_ACCEPTANCE_RESULTS"].map(k => [k, process.env[k]]);
  t.after(() => {
    for (const [k, value] of saved) {
      if (value === undefined) delete process.env[k]; else process.env[k] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  useTmpEnv(root);
  const scenario = await loadScenario(path.join(repoRoot(), "scripts/acceptance/scenarios", `${id}.md`));
  const { responses } = JSON.parse(fs.readFileSync(scenario.config.harness.fixture, "utf8"));
  const answered = responses.at(-1).text;
  const model = responses.at(-2);
  const [call] = model.tool_calls;
  const file = JSON.parse(call.arguments).path;
  assert.equal(file, "harness-note.md");
  assert.equal(file, scenario.open);
  const note = fs.readFileSync(path.join(fixturesDir(), file), "utf8").split("\n");
  assert.equal(note.pop(), "");
  assert.equal(note.length, 5);
  const content = note.map((line, i) => `${i + 1}→${line}`).join("\n");
  const full = { ok: true, path: file, from_line: 1, to_line: 5, total_lines: 5, truncated: false, content };
  const pair = toolPair(call.id, call.name, full);
  pair[0].arguments = call.arguments;
  const request = messages => ({ kind: "llm_request", request: { messages } });
  const response = (text, tool_calls) => ({ kind: "llm_response", text, tool_calls });
  const original = [
    { kind: "session_open" },
    ...(afterAbort ? [request([]), response(responses[0].chunks[0], responses[0].tool_calls), { kind: "turn_aborted" }] : []),
    request([]), response(model.text, model.tool_calls), request(pair), response(answered),
  ];
  const dir = path.join(root, "env/lumir/harness/sessions/synthetic");
  fs.mkdirSync(dir, { recursive: true });
  const expect = scenario.steps.at(-1).expect.filter(e => e.file);
  assert.ok(expect.length > 0);
  const missing = await drive(root, { steps: [{ name: "尚无会话文件", expect }] });
  assert.equal(missing.status, "FAIL");
  async function check(label, expected, change = () => {}) {
    const log = structuredClone(original);
    const msgs = log.at(-2).request.messages;
    change(log, msgs, msgs[1]);
    fs.writeFileSync(path.join(dir, "test.jsonl"), log.map(payload => JSON.stringify({ payload, ts: 1 })).join("\n"));
    const result = await drive(root, { steps: [{ name: label, expect }] });
    assert.equal(result.records.length, expect.length);
    assert.equal(result.status, expected, `${label}：${JSON.stringify(result.records)}`);
  }
  await check("正常往返", "PASS");
  await check("错编号", "FAIL", (_r, _m, output) => { output.call_id = "other"; });
  await check("回送缺失", "FAIL", (_r, msgs) => msgs.pop());
  await check("没有配对调用", "FAIL", (_r, msgs) => msgs.shift());
  await check("无读取声明", "FAIL", log => { delete log.at(-3).tool_calls; });
  await check("前一个请求也有相同结果", "FAIL", (log, msgs) => log[1].request.messages.push(...msgs));
  await check("次序倒置", "FAIL", (_r, msgs) => msgs.reverse());
  await check("重复回送", "FAIL", (_r, msgs, output) => msgs.push(output));
  await check("内嵌的正确值不能掩盖失败", "FAIL", (_r, _m, output) => {
    output.output = JSON.stringify({ ok: false, nested: full });
  });
  await check("另一调用的完整结果", "FAIL", (_r, msgs, output) => {
    output.output = JSON.stringify({ ok: false });
    msgs.push(...toolPair("other", call.name, full));
  });
  await check("错误参数", "FAIL", (_r, msgs) => { msgs[0].arguments = JSON.stringify({ path: file, limit: 3 }); });
  await check("响应错绑", "FAIL", log => { log.at(-3).tool_calls[0].id = "other"; });
  await check("提前回送", "FAIL", (log, msgs) => log[1].request.messages.push(...msgs.splice(0)));
  await check("回答后才回送", "FAIL", log => log.push(...log.splice(-2, 1)));
  await check("错误回答", "FAIL", log => { log.at(-1).text = "另一条回答"; });
  if (afterAbort) await check("中断事件丢失", "FAIL", log => log.splice(3, 1));
  for (const bad of [
    { ok: false }, { path: "other.md" }, { content: `1→${scenario.marker}` },
    { truncated: true }, { from_line: 2 }, { to_line: 4 }, { total_lines: 6 },
    { content: content.replace(note[3], "已改变的中间行") },
  ]) {
    await check(`结果不符 ${JSON.stringify(bad)}`, "FAIL", (_r, _m, output) => {
      output.output = JSON.stringify({ ...full, ...bad });
    });
  }
  await check("字段换序不改变含义", "PASS", (log, msgs, output) => {
    msgs[1] = { type: output.type, output: output.output, call_id: output.call_id };
    log[log.length - 1] = { text: answered, kind: "llm_response" };
  });
}

test("读文件往返：单次调用的实际回送与回答", t => exerciseRoundtrip(t, "71-harness-tool-loop-read", false));
test("读文件往返：中断之后的下一问必须另有正确回送", t => exerciseRoundtrip(t, "104-harness-stop-immediacy", true));

// 复用原场景各观察点的判据；每个反例只改一项模拟窗口读数，不模拟系统输入或等待时长。
async function checkReadView(step, lines, expected) {
  const expect = step.expect.filter(e => e.ax);
  assert.ok(expect.length > 0);
  const cu = { state: async () => ({ text: lines.join("\n"), image: null }) };
  const result = await drive(os.tmpdir(), { steps: [{ name: step.name, expect }] }, { cu });
  assert.equal(result.records.length, expect.length);
  assert.equal(result.status, expected, `${step.name}：${JSON.stringify(result.records)}`);
}

test("读文件往返：工具行及其路径只出现一次", async () => {
  const sc = await loadScenario(path.join(repoRoot(), "scripts/acceptance/scenarios/71-harness-tool-loop-read.md"));
  const { responses } = JSON.parse(fs.readFileSync(sc.config.harness.fixture, "utf8"));
  const tool = '- [1] AXStaticText = "vault_read"';
  const button = `- [2] AXButton (${sc.open})`;
  const step = sc.steps.at(-1);
  const answer = responses.at(-1).text;
  await checkReadView(step, [tool, button, answer], "PASS");
  await checkReadView(step, [tool, button, answer, '- [3] AXStaticText = "vault_read"'], "FAIL");
  await checkReadView(step, [tool, "- [2] AXButton (other.md)", answer], "FAIL");
});

test("读文件往返：停止前、收口时和续问后都能识别迟到片段", async () => {
  const sc = await loadScenario(path.join(repoRoot(), "scripts/acceptance/scenarios/104-harness-stop-immediacy.md"));
  const { responses } = JSON.parse(fs.readFileSync(sc.config.harness.fixture, "utf8"));
  const [first, middle, last] = responses[0].chunks;
  const stop = sc.steps.findIndex(s => s.do === "click" && s.target?.name === "^停止$");
  assert.ok(stop > 0);
  const continued = [first, "已停止", '- [1] AXStaticText = "vault_read"', `- [2] AXButton (${sc.open})`, responses.at(-1).text];
  const end = sc.steps.at(-1);
  for (const [step, view] of [
    [sc.steps[stop - 1], [first, "正在生成回复…"]],
    [sc.steps[stop + 1], [first, "已停止"]],
    [end, continued],
  ]) {
    await checkReadView(step, view, "PASS");
    for (const late of [middle, last]) await checkReadView(step, [...view, late], "FAIL");
  }
  await checkReadView(end, continued.slice(1), "FAIL");
  await checkReadView(end, [...continued, "已停止"], "FAIL");
  await checkReadView(end, continued.filter(s => !s.includes("AXButton")), "FAIL");
});

test("读文件往返：单次读取必须明确调用、轮次、应答和受限原件", () => {
  const valid = { callId: "a", afterAbort: false, answer: "done" };
  const spec = { tool: "vault_read", has: { ok: true, path: "harness-note.md", truncated: false }, singleRead: valid };
  const problems = jsonlOutput => checkScenario({ id: "read-shape", item: 0,
    steps: [{ name: "字段校验", expect: [{ file: { path: "log.jsonl", jsonlOutput } }] }],
  });
  assert.deepEqual(problems(spec), []);
  for (const bad of [
    { ...spec, not: spec.has },
    ...[null, {}, { ...valid, callId: "" }, { ...valid, afterAbort: "false" }, { ...valid, answer: "" },
      { ...valid, ordre: 2 }].map(singleRead => ({ ...spec, singleRead })),
    { ...spec, tool: "other" }, { ...spec, has: { ...spec.has, path: "../x.md" } },
    { ...spec, has: { ...spec.has, truncated: true } }, { ...spec, has: { ...spec.has, ok: false } },
  ]) {
    assert.ok(problems(bad).some(p => p.includes("singleRead")), JSON.stringify(bad));
  }
});

test("ax / file 的 has·not 写数组即报 problem（数组只有 waitFor.has 支持）", () => {
  const errs = (expect) => checkScenario({ id: "array-has", item: 0, steps: [{ name: "校验", expect: [expect] }] });
  assert.ok(
    errs({ ax: { has: ["设置", "模型接入"] } }).some((p) => p.includes("ax.has/not 只收单个字符串")),
    "ax.has 数组应报 problem（matcher() 会拼成「设置,模型接入」恒不命中）",
  );
  assert.ok(
    errs({ file: { path: "config.json", not: ["a", "b"] } }).some((p) => p.includes("file.has/not 只收单个字符串")),
    "file.not 数组同样要挡",
  );
  assert.deepEqual(errs({ ax: { has: "设置" } }), [], "单个字符串形态不该报 problem");
  // waitFor.has 的数组是合法形态（逐项判），不能被这条规则误伤。
  assert.deepEqual(
    checkScenario({ id: "waitfor-array", item: 0, steps: [{ name: "校验", do: "waitFor", waitFor: { has: ["a", "b"] } }] }),
    [],
  );
});

test("模态按钮断言按 AX 节点行匹配：行锚 /^取消$/ 对 `AXButton (取消)` 恒不命中（884 r1 现场）", () => {
  // 884 / 239 真机首跑的假红：`ax: { has: "/^取消$/" }` 要求整行恰好是「取消」，而 KimiCU 的
  // AX 文本一行是 `- [27] AXButton (取消) @621,430 …`——按钮明明在场，行锚却永远不命中。
  // 判据写成节点行（裸串 `AXButton (取消)` 或正则 `/AXButton \(取消\)/`）；点击的
  // `target.name` 仍是节点字段 `^取消$`，两者不是同一层，别混。
  const line = "          - [27] AXButton (取消) @621,430 55×31 actions=[AXPress]";
  assert.equal(matcher("/^取消$/").test(line), false, "行首行尾锚不命中带 role / 属性的 AX 行");
  assert.equal(matcher("/AXButton \\(取消\\)/").test(line), true, "按节点行的正则必须命中");
  assert.equal(matcher("AXButton (取消)").test(line), true, "按节点行的裸串（子串）必须命中");
});

test("884 r1 回归：模态 AX 树里按钮按节点行可判，行锚不命中（现场 dump 的裁剪形态）", async () => {
  // 真实 884 dump（`.local/acceptance/2026-11-27-ux-goal/884-quit-save-all-dialog/ax/02`）的裁剪：
  // 模态打开期间 `#app` inert，树里只剩弹框；按钮行带 role / bbox / actions，`/^取消$/` 不命中。
  const AX_QUIT_MODAL = [
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 123",
    "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
    "- screenshot: none — no image attached",
    "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels)",
    "",
    "```text",
    '- [0] AXApplication "Lumir"',
    '  - [16] AXWindow "Lumir" @0,0 1200×800',
    "    - [19] AXScrollArea @0,0 1200×800",
    "      - [20] AXWebArea (Lumir)",
    "        - [21] AXGroup (有未保存的修改)",
    "          - [22] AXHeading (有未保存的修改)",
    '            - [23] AXStaticText = "有未保存的修改"',
    '          - [25] AXStaticText = "退出前需要先保存全部修改。保存失败时不会退出。"',
    "          - [27] AXButton (取消) @621,430 55×31 actions=[AXPress]",
    "          - [28] AXButton (保存全部并退出) @681,430 115×31 actions=[AXPress] (focused)",
    "```",
  ].join("\n");
  const root = tmpRoot("quit-modal-ax");
  useTmpEnv(root);
  const scenario = {
    steps: [
      {
        name: "退出确认弹框（模态打开期间只判弹框自身）",
        expect: [
          { label: "主按钮", ax: { has: "AXButton (保存全部并退出)" } },
          { label: "次按钮", ax: { has: "/AXButton \\(取消\\)/" } },
          { label: "无丢弃", ax: { not: "丢弃修改" } },
        ],
      },
    ],
  };
  const { records } = await drive(root, scenario, {
    cu: { state: async () => ({ text: AX_QUIT_MODAL, image: null }) },
  });
  assert.deepEqual(records.map((r) => r.ok), [true, true, true]);
});

test("do: waitForFile：已落盘的事件立即成立，等不到的事件如实判 FAIL（M616）", async () => {
  const root = tmpRoot("wait-for-file");
  useTmpEnv(root);
  // 现场来历（M616 首跑）：等通知横幅会被**更早一次 run 的同标题通知**满足（条目在 AX 树里
  // 存活数分钟），随后的日志断言在事件落盘之前执行 ⇒ 假红。等待必须与判定同源 = 等这份日志。
  const line = JSON.stringify({ event: "cron_notified", kind: "trigger", task: "acc-cron-register" });
  const hit = await drive(root, {
    steps: [
      { name: "写日志", do: "vaultWrite", file: "log.jsonl", content: `${line}\n` },
      {
        name: "等事件",
        do: "waitForFile",
        waitForFile: { path: "log.jsonl", jsonl: { event: "cron_notified", task: "acc-cron-register" } },
        timeoutMs: 2000,
      },
    ],
  });
  assert.equal(hit.status, "PASS", `已落盘的事件应立即成立，实际：${JSON.stringify(hit.records)}`);

  const miss = await drive(root, {
    steps: [
      { name: "写别的日志", do: "vaultWrite", file: "other.jsonl", content: '{"event":"other"}\n' },
      {
        name: "等不会来的事件",
        do: "waitForFile",
        waitForFile: { path: "other.jsonl", jsonl: { event: "cron_notified" } },
        timeoutMs: 300,
      },
    ],
  });
  assert.equal(miss.status, "FAIL", "超时必须判红（不静默放过——判据没成立与判据为真不是一回事）");
  const actionFail = miss.records.find((r) => !r.ok && r.label.includes("等不会来的事件"));
  assert.ok(actionFail, `应落一条动作 FAIL，实际：${JSON.stringify(miss.records)}`);
  assert.match(actionFail.detail ?? "", /超时/, "失败理由应点明超时");
});

test("do: waitForFile 的 exact / changedSince：保存后的同一个磁盘事实成立才放行，等不到 / 基线缺失如实判红", async () => {
  const root = tmpRoot("wait-for-file-save");
  useTmpEnv(root);
  // 现场口径（2026-12-09 真机 266p）：⌘S 后立刻读盘会读到旧字节；等待与判定必须同源——
  // 等的就是随后要断言的那份内容（exact / changedSince），不是 sleep 猜时长。
  const ok = await drive(root, {
    steps: [
      { name: "写旧内容", do: "vaultWrite", file: "save.md", content: "旧字节\n" },
      { name: "记基线", do: "record", file: "save.md", as: "保存基线" },
      { name: "写新内容", do: "vaultWrite", file: "save.md", content: "新字节\n" },
      {
        name: "等保存后的磁盘事实",
        do: "waitForFile",
        waitForFile: { path: "save.md", exact: "新字节\n", changedSince: "保存基线" },
        timeoutMs: 2000,
      },
    ],
  });
  assert.equal(ok.status, "PASS", `已成立的 exact / changedSince 应立即放行，实际：${JSON.stringify(ok.records)}`);

  const stale = await drive(root, {
    steps: [
      { name: "写旧内容", do: "vaultWrite", file: "stale.md", content: "旧字节\n" },
      { name: "记基线", do: "record", file: "stale.md", as: "stale基线" },
      { name: "只改别的文件", do: "vaultWrite", file: "other.md", content: "x" },
      {
        name: "等不会来的写入",
        do: "waitForFile",
        waitForFile: { path: "stale.md", exact: "新字节\n", changedSince: "stale基线" },
        timeoutMs: 300,
      },
    ],
  });
  assert.equal(stale.status, "FAIL", "没写过的文件不能靠 exact / changedSince 空过");
  const staleFail = stale.records.find((r) => !r.ok && r.label.includes("等不会来的写入"));
  assert.ok(staleFail, `应落一条动作 FAIL，实际：${JSON.stringify(stale.records)}`);
  assert.match(staleFail.detail ?? "", /超时/);

  const noBase = await drive(root, {
    steps: [
      {
        name: "等无基线",
        do: "waitForFile",
        waitForFile: { path: "stale.md", changedSince: "未记录" },
        timeoutMs: 300,
      },
    ],
  });
  assert.equal(noBase.status, "FAIL", "基线缺失是不可判定，必须立即报错而不是等满超时");
  assert.match(noBase.records.find((r) => !r.ok)?.detail ?? "", /未记录（先 do: record）/);
});

test("保存后的正向 file 断言必须先用 waitForFile（反向必红：真实场景 41 的修复前形态）", () => {
  const scenario = (steps) => ({ id: "save-wait", item: 0, steps });
  // 摘自 41-editable-non-md-files.md 的修复前形态（2026-12-09）：⌘S → sleep 600 → file.has，
  // 中间没有 waitForFile；真机上这条就是「编辑可见但没保存」的假 FAIL 来源。
  const before = scenario([
    { name: "键入", do: "type", text: "NONMD241" },
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    {
      name: "等 600ms 后核对落盘",
      do: "sleep",
      ms: 600,
      expect: [{ label: "磁盘字节已含探针", file: { path: "notes.txt", has: "NONMD241" } }],
    },
  ]);
  const problems = checkScenario(before);
  assert.ok(
    problems.some((p) => p.includes("waitForFile")),
    `修复前形态必须判红（反向必红），实际 problems：${JSON.stringify(problems)}`,
  );

  // 修复后：同一个磁盘事实先 waitForFile，再落原断言。
  const after = scenario([
    { name: "键入", do: "type", text: "NONMD241" },
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    {
      name: "等落盘",
      do: "waitForFile",
      waitForFile: { path: "notes.txt", has: "NONMD241" },
      timeoutMs: 15000,
      expect: [{ label: "磁盘字节已含探针", file: { path: "notes.txt", has: "NONMD241" } }],
    },
  ]);
  assert.deepEqual(checkScenario(after), []);

  // 负向判据是「没写」的缺席检查，不要求等待。
  const negative = scenario([
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    { name: "没写盘", expect: [{ label: "未写", file: { path: "notes.txt", not: "X" } }] },
  ]);
  assert.deepEqual(checkScenario(negative), []);

  // changedSince / exact 与 has 同级；changedSince 是「写盘已落地」的强见证。
  const changed = scenario([
    { name: "记基线", do: "record", file: "notes.txt", as: "保存基线" },
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    {
      name: "落盘后核对",
      do: "sleep",
      ms: 600,
      expect: [{ label: "变了", file: { path: "notes.txt", changedSince: "保存基线", exact: "X" } }],
    },
  ]);
  assert.ok(
    checkScenario(changed).some((p) => p.includes("changedSince")),
    "changedSince / exact 也是正向判据，必须被 lint 挡住",
  );
});

test("保存等待要有区分度：条件在保存前字节上已成立即报错；无写配对与 264 跟进期豁免", () => {
  const scenario = (steps, id = "save-wait") => ({ id, item: 0, steps });
  const saveAndWait = (file, waitSpec, extraExpect) =>
    scenario([
      { name: "造保存前字节", do: "vaultWrite", file, content: "OLD\n" },
      { name: "⌘S 保存", do: "key", key: "cmd+s" },
      {
        name: "等落盘",
        do: "waitForFile",
        waitForFile: { path: file, ...waitSpec },
        timeoutMs: 15000,
        expect: [{ label: "落盘", file: { path: file, ...waitSpec } }, ...(extraExpect ?? [])],
      },
    ]);

  // P2-2 反向必红①：等待的 has 在保存前的 vaultWrite 字节上已经成立。
  assert.ok(
    checkScenario(saveAndWait("x.md", { has: "OLD" })).some((p) => p.includes("已经成立")),
    "等待条件在保存前字节上已经成立时必须判红（等价于没等）",
  );
  // 失败方向：保存后才会出现的内容不报问题（反向必红的对照）。
  assert.deepEqual(checkScenario(saveAndWait("x.md", { has: "NEW" })), []);

  // P2-2 反向必红②：record 之后外部又改过盘，changedSince 在保存前已经成立。
  const changedAlready = scenario([
    { name: "造旧内容", do: "vaultWrite", file: "y.md", content: "A\n" },
    { name: "记基线", do: "record", file: "y.md", as: "保存前基线" },
    { name: "外部再写", do: "vaultWrite", file: "y.md", content: "B\n" },
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    {
      name: "等变化",
      do: "waitForFile",
      waitForFile: { path: "y.md", changedSince: "保存前基线" },
      timeoutMs: 15000,
      expect: [{ label: "变化", file: { path: "y.md", changedSince: "保存前基线" } }],
    },
  ]);
  assert.ok(
    checkScenario(changedAlready).some((p) => p.includes("已经成立")),
    "changedSince 在保存前已成立时也必须判红",
  );

  // no-op 保存的缺席检查：显式 sleep 窗口 + unchangedSince + mtimeUnchangedSince 成对出现，豁免。
  const noop = scenario([
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    {
      name: "1500ms 缺席窗口",
      do: "sleep",
      ms: 1500,
      expect: [
        { label: "没写", file: { path: "z.md", unchangedSince: "无写基线", mtimeUnchangedSince: "无写基线" } },
      ],
    },
  ]);
  assert.deepEqual(checkScenario(noop), [], "no-op 保存的缺席窗口不应被当成「保存后直接读盘」");

  // 保存类等待必须写 timeoutMs（默认 120s 会让坏链路逐个耗满两分钟）。
  const noTimeout = scenario([
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    {
      name: "等落盘",
      do: "waitForFile",
      waitForFile: { path: "n.md", has: "NEW" },
      expect: [{ label: "落盘", file: { path: "n.md", has: "NEW" } }],
    },
  ]);
  assert.ok(
    checkScenario(noTimeout).some((p) => p.includes("timeoutMs")),
    "保存等待漏写 timeoutMs 必须判红",
  );

  // P2-3 触发器：设置面「保存」、英文 Save and switch、command/super 别名都要被识别。
  const settingsSave = scenario([
    {
      name: "保存",
      do: "click",
      target: { name: "^保存$" },
      expect: [{ label: "落盘", file: { path: "env:config.json", has: "x" } }],
    },
  ]);
  assert.ok(
    checkScenario(settingsSave).some((p) => p.includes("waitForFile")),
    "设置面板「保存」之后的 config.json 正向断言必须要求等待",
  );
  const englishSave = scenario([
    {
      name: "关闭",
      do: "click",
      target: { any: "Save and switch" },
      expect: [{ label: "落盘", file: { path: "a.md", has: "x" } }],
    },
  ]);
  assert.ok(
    checkScenario(englishSave).some((p) => p.includes("waitForFile")),
    "英文「Save and switch」也要算保存触发器",
  );
  for (const chord of ["command+s", "super+s"]) {
    const alias = scenario([
      { name: "保存", do: "key", key: chord },
      { name: "落盘", expect: [{ label: "落盘", file: { path: "a.md", has: "x" } }] },
    ]);
    assert.ok(
      checkScenario(alias).some((p) => p.includes("waitForFile")),
      `chord 别名 ${chord} 也要算保存触发器`,
    );
  }
  // P3-3 窗口 gap：Escape 这类非变更键盘动作不关闭窗口，⌘S → Escape → 读盘仍要被拦。
  const escapeGap = scenario([
    { name: "⌘S 保存", do: "key", key: "cmd+s" },
    { name: "Escape 取消提示", do: "key", key: "escape" },
    { name: "读盘", expect: [{ label: "落盘", file: { path: "e.md", has: "x" } }] },
  ]);
  assert.ok(
    checkScenario(escapeGap).some((p) => p.includes("waitForFile")),
    "Escape 不应把保存窗口关掉（⌘S → Escape → file.has 仍要报）",
  );
});

test("no-op 保存的缺席窗口 lint：unchangedSince / mtimeUnchangedSince 必须有 ≥1500ms sleep 或正向屏障", () => {
  const scenario = (steps) => ({ id: "no-write-window", item: 0, steps });
  const save = { name: "⌘S 保存", do: "key", key: "cmd+s" };
  const noWrite = (spec = {}) => ({
    name: "读盘",
    expect: [
      { label: "没写", file: { path: "notes.md", unchangedSince: "基线", mtimeUnchangedSince: "基线", ...spec } },
    ],
  });
  // 反向必红：没有窗口、窗口太短、或拿 settle 冒充窗口，都必须报（r1-delta P3-a 的三个现存形态）。
  for (const [label, steps] of [
    ["零窗口", [save, noWrite()]],
    ["settle 不是缺席窗口", [save, { name: "settle", do: "settle" }, noWrite()]],
    ["窗口短于 1500ms", [save, { name: "800ms", do: "sleep", ms: 800 }, noWrite()]],
  ]) {
    const problems = checkScenario(scenario(steps));
    assert.ok(
      problems.some((p) => p.includes("缺席窗口")),
      `${label} 必须判红（否则迟到的写盘会让负向断言空过）：${JSON.stringify(problems)}`,
    );
  }
  // 正向对照：1500ms 缺席窗口 + 成对判据放行。
  assert.deepEqual(
    checkScenario(scenario([save, { name: "1500ms", do: "sleep", ms: 1500 }, noWrite()])),
    [],
    "1500ms 缺席窗口 + unchangedSince/mtimeUnchangedSince 成对应通过",
  );
  // 只写一半：窗口成立，「写了同一份内容」仍会从 mtime 漏掉。
  const half = scenario([
    save,
    { name: "1500ms", do: "sleep", ms: 1500 },
    { name: "读盘", expect: [{ label: "没写", file: { path: "notes.md", unchangedSince: "基线" } }] },
  ]);
  assert.ok(
    checkScenario(half).some((p) => p.includes("成对")),
    "缺席窗口里只写 unchangedSince 必须判红",
  );
  // 等价屏障：正向 waitForFile 证明这次保存的写入已落地，随后同文件的「没写」判据不必再等窗口。
  const barrier = scenario([
    { name: "造旧字节", do: "vaultWrite", file: "notes.md", content: "OLD\n" },
    { name: "记基线", do: "record", file: "notes.md", as: "基线" },
    save,
    {
      name: "等写入落地",
      do: "waitForFile",
      waitForFile: { path: "notes.md", changedSince: "基线" },
      timeoutMs: 15000,
    },
    noWrite(),
  ]);
  assert.deepEqual(checkScenario(barrier), [], "正向 waitForFile 屏障应豁免缺席窗口");
  // 窗口必须落在触发保存之后：保存之前的 sleep 不算。
  const before = scenario([{ name: "先等", do: "sleep", ms: 1500 }, save, noWrite()]);
  assert.ok(
    checkScenario(before).some((p) => p.includes("缺席窗口")),
    "保存之前的 sleep 不能当缺席窗口",
  );
});

test("do: waitForFile 静态校验：缺 path / 无判据 / 非标量 jsonl / 未知键都报 problem", () => {
  const errs = (waitForFile) => checkScenario({ id: "wff", item: 0, steps: [{ name: "校验", do: "waitForFile", waitForFile }] });
  assert.ok(
    errs({ jsonl: { event: "x" } }).some((p) => p.includes("path")),
    "缺 path 应报 problem（写错路径口径 = 永远等不到）",
  );
  assert.ok(
    errs({ path: "x.jsonl" }).some((p) => p.includes("至少一项")),
    "没有任何判据应报 problem（否则等价于「等文件出现」，判据不明确）",
  );
  assert.ok(
    errs({ path: "x.jsonl", jsonl: { event: { nested: true } } }).some((p) => p.includes("jsonl.event")),
    "嵌套 jsonl 值应报 problem（日志字段只有标量）",
  );
  assert.ok(
    errs({ path: "x.jsonl", has: "x", bogus: 1 }).some((p) => p.includes("bogus")),
    "未知键应报 problem（拼错即静默不判）",
  );
  // 2026-12-09 补的 exact / changedSince：保存后的正向磁盘断言要能等这两个判据。
  assert.ok(
    errs({ path: "x.md", exact: 42 }).some((p) => p.includes("exact")),
    "exact 非字符串应报 problem（否则断言形态静默不生效）",
  );
  assert.ok(
    errs({ path: "x.md", changedSince: "" }).some((p) => p.includes("changedSince")),
    "changedSince 空基线名应报 problem",
  );
  assert.deepEqual(errs({ path: "x.md", exact: "" }), [], "exact 允许空串（空文件的逐字判据）");
  assert.deepEqual(
    errs({ path: "x.md", exact: "a", changedSince: "保存基线" }),
    [],
    "exact + changedSince 同时成立是合法形态（多个判据逐项判）",
  );
});

test("do: editorWitness 静态校验：tag 安全字符集 + 场景内唯一 + declaredRoute 闭集合", () => {
  const errs = (steps) => checkScenario({ id: "ew-check", item: 0, steps });
  const witness = (tag, declaredRoute = "press_key") => ({ name: `w ${tag}`, do: "editorWitness", witness: { tag, declaredRoute } });
  assert.deepEqual(errs([witness("w1-delete-r1")]), [], "合法 tag + declaredRoute 不报问题");
  // tag 安全字符集：路径分隔符 / .. / 点开头都要挡（tag 直接拼进报告文件名）。
  for (const tag of ["../escape", "a/b", "a\\b", ".hidden", "带空格"]) {
    assert.ok(errs([witness(tag)]).some((p) => p.includes("字符集")), `tag ${JSON.stringify(tag)} 应报字符集问题`);
  }
  // 场景内 tag 唯一：同 tag 复用会静默拿到陈旧报告。
  const dup = errs([witness("same", "press_key"), witness("same", "cgevent")]);
  assert.ok(dup.some((p) => p.includes("重复")), `同 tag 应报重复：${JSON.stringify(dup)}`);
  // declaredRoute 闭集合。
  assert.ok(errs([witness("x1", "nope")]).some((p) => p.includes("declaredRoute")), "declaredRoute 非闭集合应报问题");
});

test("do: expectAppGone 静态校验：只判 runner 当前 pid，拒绝 pid / shell / 未知键与非正 timeout", () => {
  const scenario = (extra) => ({
    id: "gone",
    item: 0,
    title: "等进程退出",
    steps: [{ name: "等退出", do: "expectAppGone", ...extra }],
  });
  assert.deepEqual(checkScenario(scenario({})), []);
  assert.deepEqual(checkScenario(scenario({ timeoutMs: 5000 })), []);
  for (const extra of [{ pid: 1234 }, { shell: "ps -p 1" }, { command: "kill -0 1" }, { timeout: 1000 }]) {
    const problems = checkScenario(scenario(extra));
    assert.ok(
      problems.some((p) => p.includes("不接受键")),
      `${JSON.stringify(extra)} 应报 problem（场景不能自带 pid / shell）：${JSON.stringify(problems)}`,
    );
  }
  const negative = checkScenario(scenario({ timeoutMs: -1 }));
  assert.ok(
    negative.some((p) => p.includes("timeoutMs")),
    `非正 timeoutMs 应报 problem：${JSON.stringify(negative)}`,
  );
});

test("do: expectAppGone：runner 当前 pid 已退出才 PASS；仍存活则超时 FAIL", async () => {
  const root = tmpRoot("expect-app-gone");
  useTmpEnv(root);
  // 先起一个立刻退出的子进程，拿到一个**真实已死**的 pid（spawnSync 返回时已被回收）。
  const dead = spawnSync(process.execPath, ["-e", ""], { stdio: "ignore" }).pid;
  const ok = await drive(
    root,
    {
      steps: [{ name: "等原进程退出", do: "expectAppGone", timeoutMs: 2000 }],
    },
    { pid: dead },
  );
  assert.equal(ok.status, "PASS", `已退出的 pid 应 PASS，实际：${JSON.stringify(ok.records)}`);

  const alive = await drive(
    root,
    {
      steps: [{ name: "等自己退出", do: "expectAppGone", timeoutMs: 200 }],
    },
    { pid: process.pid },
  );
  assert.equal(alive.status, "FAIL", "仍存活的 pid 必须超时判 FAIL（不能恒真）");
  const actionFail = alive.records.find((r) => !r.ok && r.label.includes("等自己退出"));
  assert.ok(actionFail, `应落一条动作 FAIL，实际：${JSON.stringify(alive.records)}`);
  assert.match(actionFail.detail ?? "", /仍在|未退出/, "失败理由应点明进程仍存活");
});

test("缺文件时内容类判据仍判 FAIL（不把「读不到」当「为空」）", async () => {
  const root = tmpRoot("missing-file");
  useTmpEnv(root);
  const { records } = await drive(root, {
    steps: [{ name: "文件不在场", expect: [{ label: "不该在", file: { path: "nope.md", exists: false, not: "任意串" } }] }],
  });
  assert.deepEqual(
    records.map((r) => `${r.ok ? "PASS" : "FAIL"} ${r.label}`),
    ["PASS 不该在［exists］", "FAIL 不该在［not］（文件不存在：nope.md）"],
    "exists:false 成立，而 not 判据在缺文件时必须红（读不到不当空，REVIEW.md 「读不到当成空」条）",
  );
});

/** 224 的现场（M669）：浮钮的可访问名同时出现在 transcript 正文里（AXStaticText 的 value）。
 *  header 取 mode=ax 的当前形态（窗口矩形键名 `window_bounds` + 独立 `coords:` 行）。 */
const AX_BODY_TEXT_ONLY = [
  "# Lumir App State",
  "",
  "- app: Lumir",
  "- pid: 123",
  "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
  "- screenshot: none — no image attached",
  "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels)",
  "",
  "```text",
  '- [0] AXApplication "Lumir"',
  '  - [1] AXWindow "Lumir" @0,0 1200×800',
  "    - [5] AXWebArea (Lumir)",
  '      - [9] AXStaticText = "SLK-04 第四片：正文继续。 浮钮此时已经浮现。 它不随内容滚动。"',
  "```",
].join("\n");

const AX_WITH_BUTTON = AX_BODY_TEXT_ONLY.replace(
  '      - [9] AXStaticText',
  '      - [20] AXButton (回到底部) @1044,600 84×28 actions=[AXPress]\n      - [9] AXStaticText',
);

test("node 断言走解析结果：正文里有判据串 ≠ 节点在场（M669 的 224 现场）", async () => {
  const root = tmpRoot("node-presence");
  useTmpEnv(root);
  const scenario = {
    steps: [
      {
        name: "正文里写着判据串、但没有浮钮节点",
        expect: [
          { label: "没钮（应绿）", node: { role: "AXButton", name: "回到底部", present: false } },
          { label: "有钮（应红——正文串不构成节点）", node: { role: "AXButton", name: "回到底部", present: true } },
        ],
      },
    ],
  };
  const bodyOnly = await drive(root, scenario, { cu: { state: async () => ({ text: AX_BODY_TEXT_ONLY, image: null }) } });
  assert.deepEqual(
    bodyOnly.records.map((r) => r.ok),
    [true, false],
    `正文里有「回到底部」而节点不在场时，present:true 必须红、present:false 必须绿；实际 ${JSON.stringify(bodyOnly.records)}`,
  );
  // 反向：钮真的在场时两条判据同时翻面——证明判据对「节点在不在」有区分度，而不是恒绿/恒红。
  const withButton = await drive(root, scenario, { cu: { state: async () => ({ text: AX_WITH_BUTTON, image: null }) } });
  assert.deepEqual(
    withButton.records.map((r) => r.ok),
    [false, true],
    `钮在场时 present:false 必须红、present:true 必须绿；实际 ${JSON.stringify(withButton.records)}`,
  );
  // 退化快照（M667 的 229 现场：element_count=1、空树）上负向判据不许恒真——「读不到当成空」
  // （REVIEW.md）在节点在场性上同样是假绿入口。
  const degraded = await drive(root, {
    steps: [{ name: "退化快照", expect: [{ label: "不在场（应红）", node: { role: "AXButton", name: "回到底部", present: false } }] }],
  }, { cu: { state: async () => ({ text: "# App App State\n\n- pid: 1\n- element_count: 1\n", image: null }) } });
  assert.deepEqual(
    degraded.records.map((r) => r.ok),
    [false],
    `退化快照上 present:false 必须红（不在不可观测的窗口里下结论）；实际 ${JSON.stringify(degraded.records)}`,
  );
});

test("node 断言忽略编辑器内部文本（真机 882：composer 里的原文不算 transcript 节点）", async () => {
  // 真机 dump 的形态：composer 是 AXTextArea，CodeMirror 在它下面挂了同文本的 AXStaticText
  // 子节点。撤回后原文只应出现在 composer 里——旧的扁平匹配会命中这个子节点，负向断言恒红。
  const dump = (withTranscriptRow) =>
    [
      "# Lumir App State",
      "",
      "- app: Lumir",
      "- pid: 123",
      "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
      "- screenshot: none — no image attached",
      "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels)",
      "",
      "```text",
      '- [0] AXApplication "Lumir"',
      '  - [16] AXWindow "Lumir" @0,0 1200×800',
      "    - [19] AXScrollArea @0,0 1200×800",
      "      - [20] AXWebArea (Lumir)",
      "        - [217] AXGroup (Harness 面板)",
      '          - [218] AXStaticText = "展开或收起。"',
      ...(withTranscriptRow ? ['          - [221] AXStaticText = "q882-WITHDRAW"'] : []),
      "          - [223] AXGroup (问点什么…（Enter 发送，⇧Enter 换行）)",
      '            - [224] AXTextArea = "q882-WITHDRAW" @748,688 423×24 actions=[AXPress] (focused)',
      '              - [226] AXStaticText = "q882-WITHDRAW"',
      "```",
    ].join("\n");

  const scenario = {
    steps: [
      {
        name: "composer 里有原文、transcript 里没有",
        expect: [
          { label: "transcript 里没有该消息（应绿）", node: { role: "AXStaticText", name: "q882-WITHDRAW", present: false } },
          { label: "不能因 composer 内的文本谎报在场（应红）", node: { role: "AXStaticText", name: "q882-WITHDRAW", present: true } },
        ],
      },
    ],
  };
  const root = tmpRoot("node-editor-text");
  useTmpEnv(root);
  const composerOnly = await drive(root, scenario, { cu: { state: async () => ({ text: dump(false), image: null }) } });
  assert.deepEqual(
    composerOnly.records.map((r) => r.ok),
    [true, false],
    `只有 composer 带原文时 present:false 必须绿、present:true 必须红（编辑器内容不是 UI 节点）；实际 ${JSON.stringify(composerOnly.records)}`,
  );

  // 对照：真的有一条 transcript 消息行（不在 AXTextArea 下）时两条判据同时翻面。
  const withRow = await drive(root, scenario, { cu: { state: async () => ({ text: dump(true), image: null }) } });
  assert.deepEqual(
    withRow.records.map((r) => r.ok),
    [false, true],
    `transcript 真有该消息时 present:false 必须红、present:true 必须绿；实际 ${JSON.stringify(withRow.records)}`,
  );
});

test("node.bbox 走整盒几何：above / below / inside 在同一批 dump 上双向翻面", async () => {
  const dump = (rows) =>
    [
      "# Lumir App State",
      "",
      "- app: Lumir",
      "- pid: 123",
      "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
      "- screenshot: none — no image attached",
      "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels)",
      "",
      "```text",
      '- [0] AXApplication "Lumir"',
      '  - [1] AXWindow "Lumir" @0,0 1200×800',
      "    - [2] AXWebArea (Lumir)",
      "      - [257] AXList (Select a Skill) @1016,488 176×200 actions=[AXPress]",
      ...rows,
      "```",
    ].join("\n");
  // 顶部现场：首项在列表内、末项在列表下方（候选列表尚未揭示到末段）。
  const top = dump([
    '        - [258] AXStaticText (acc-skill-00 合成 Skill 00) @1019,491 170×32 actions=[AXPress]',
    '        - [269] AXStaticText (acc-skill-11 合成 Skill 11) @1019,843 170×32 actions=[AXPress]',
  ]);
  // 末段现场：列表真的滚了——首项被推到列表上沿之上、末项进入列表。
  const bottom = dump([
    '        - [258] AXStaticText (acc-skill-00 合成 Skill 00) @1019,301 170×32 actions=[AXPress]',
    '        - [269] AXStaticText (acc-skill-11 合成 Skill 11) @1019,653 170×32 actions=[AXPress]',
  ]);
  const list = { role: "AXList", name: "Select a Skill" };
  const row = (name, bbox) => ({ role: "AXStaticText", name: `^${name} `, present: true, bbox: { [bbox]: list } });
  const scenario = {
    steps: [
      {
        name: "候选列表几何",
        expect: [
          { label: "顶部现场：首项在列表内（应绿）", node: row("acc-skill-00", "inside") },
          { label: "顶部现场：末项在列表下方（应绿）", node: row("acc-skill-11", "below") },
          { label: "顶部现场：首项在列表上方（应红）", node: row("acc-skill-00", "above") },
          { label: "顶部现场：末项在列表内（应红——反向必红的另一半）", node: row("acc-skill-11", "inside") },
        ],
      },
    ],
  };
  const root = tmpRoot("node-bbox");
  useTmpEnv(root);
  const atTop = await drive(root, scenario, { cu: { state: async () => ({ text: top, image: null }) } });
  assert.deepEqual(
    atTop.records.map((r) => r.ok),
    [true, true, false, false],
    `顶部现场应判绿绿红红；实际 ${JSON.stringify(atTop.records)}`,
  );
  // 末段现场把同四条判据全部翻面——证明 bbox 读的是几何，不是文本在场性（离屏行在本驱动里
  // 也照样在 AX 树里，旧的 present:false 判据在两种现场都恒红）。
  const atBottom = await drive(root, scenario, { cu: { state: async () => ({ text: bottom, image: null }) } });
  assert.deepEqual(
    atBottom.records.map((r) => r.ok),
    [false, false, true, true],
    `末段现场应判红红绿绿；实际 ${JSON.stringify(atBottom.records)}`,
  );
});

test("node.bbox 的退化面：参照节点不在场 / 任一方无 bbox 一律判 FAIL（读不到不当结论）", async () => {
  const noBboxRow =
    '      - [269] AXStaticText (acc-skill-11 合成 Skill 11) actions=[AXPress]';
  const noBboxRef =
    '      - [257] AXGroup (Select a Skill)';
  const makeDump = (refLine, rowLine) =>
    [
      "# Lumir App State",
      "",
      "- app: Lumir",
      "- pid: 123",
      "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
      "- screenshot: none — no image attached",
      "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels)",
      "",
      "```text",
      '  - [1] AXWindow "Lumir" @0,0 1200×800',
      refLine,
      rowLine,
      "```",
    ].join("\n");
  const listLine = "      - [257] AXList (Select a Skill) @1016,488 176×200 actions=[AXPress]";
  const rowWithBox = '      - [269] AXStaticText (acc-skill-11 合成 Skill 11) @1019,843 170×32 actions=[AXPress]';
  const rowNoBox = '      - [269] AXStaticText (acc-skill-11 合成 Skill 11) actions=[AXPress]';
  const root = tmpRoot("node-bbox-missing");
  useTmpEnv(root);
  // ① 参照节点完全不在场。
  const missingRefExpect = {
    label: "参照节点不在场（应红）",
    node: { role: "AXStaticText", name: "^acc-skill-11 ", present: true, bbox: { below: { role: "AXList", name: "No Such List" } } },
  };
  const missingRef = await drive(
    root,
    { steps: [{ name: "退化面", expect: [missingRefExpect] }] },
    { cu: { state: async () => ({ text: makeDump(listLine, rowWithBox), image: null }) } },
  );
  assert.deepEqual(missingRef.records.map((r) => r.ok), [false], `参照不在场必须红；实际 ${JSON.stringify(missingRef.records)}`);
  assert.match(missingRef.records[0].label ?? "", /bbox 参照节点不在场/);
  // ② 被判定节点自己没有 bbox（本驱动对静态文本的离屏行仍给 bbox；去掉即为不可判形态）。
  const rowNoBoxRun = await drive(
    root,
    { steps: [{ name: "行无 bbox", expect: [{ label: "行无 bbox（应红）", node: { role: "AXStaticText", name: "^acc-skill-11 ", present: true, bbox: { below: { role: "AXList", name: "Select a Skill" } } } }] }] },
    { cu: { state: async () => ({ text: makeDump(listLine, rowNoBox), image: null }) } },
  );
  assert.deepEqual(rowNoBoxRun.records.map((r) => r.ok), [false], `行无 bbox 必须红；实际 ${JSON.stringify(rowNoBoxRun.records)}`);
  assert.match(rowNoBoxRun.records[0].label ?? "", /没有 bbox/);
  // ③ 参照节点没有 bbox：AXGroup 是本驱动不给 bbox 的角色之一。
  const refNoBoxRun = await drive(
    root,
    { steps: [{ name: "参照无 bbox", expect: [{ label: "参照无 bbox（应红）", node: { role: "AXStaticText", name: "^acc-skill-11 ", present: true, bbox: { below: { role: "AXGroup", name: "Select a Skill" } } } }] }] },
    { cu: { state: async () => ({ text: makeDump(noBboxRef, rowWithBox), image: null }) } },
  );
  assert.deepEqual(refNoBoxRun.records.map((r) => r.ok), [false], `参照无 bbox 必须红；实际 ${JSON.stringify(refNoBoxRun.records)}`);
  assert.match(refNoBoxRun.records[0].label ?? "", /参照节点 .* 没有 bbox/);
});

test("node 断言静态校验：present 必填、角色名 / 未知键 / 坏正则都报 problem", () => {
  const errs = (expect) => checkScenario({ id: "node-check", item: 0, steps: [{ name: "n", expect: [expect] }] });
  assert.ok(
    errs({ node: { name: "回到底部" } }).some((p) => p.includes("node.present 必填布尔")),
    "缺 present 应报 problem（在场 / 不在场方向相反，缺省会静默变味）",
  );
  assert.ok(
    errs({ node: { name: "x", present: true, role: "Button" } }).some((p) => p.includes("node.role 需要 AX 角色名")),
    "role 不是 AX 形态应报 problem",
  );
  assert.ok(
    errs({ node: { name: "x", present: true, bogus: 1 } }).some((p) => p.includes("未知键 bogus")),
    "未知键应报 problem（拼错即静默不判）",
  );
  assert.ok(
    errs({ node: { name: "(", present: true } }).some((p) => p.includes("node.name 不是合法正则")),
    "name 编译不过应报 problem（findNode 会抛，真机上是整场报错）",
  );
  assert.deepEqual(errs({ node: { role: "AXButton", name: "回到底部", present: false } }), []);
  // `node.name` 是裸正则源（与 target.name 同口径）：`\.` 在它里面是对的，不走「写成 /…/」那条检查。
  assert.deepEqual(errs({ node: { role: "AXButton", name: "^回到底部\\.md$", present: true } }), []);
  // node.bbox：形状 / 关系键 / 参照物 / 与 present 的搭配都在静态层挡。
  assert.ok(
    errs({ node: { name: "x", present: false, bbox: { above: { name: "List" } } } }).some((p) => p.includes("只能与 present: true 同写")),
    "bbox 挂在 present:false 上应报 problem（节点不在场时几何无意义）",
  );
  assert.ok(
    errs({ node: { name: "x", present: true, bbox: { above: { name: "L" }, below: { name: "L" } } } }).some((p) =>
      p.includes("node.bbox 只收一个关系键"),
    ),
    "多个关系键应报 problem",
  );
  assert.ok(
    errs({ node: { name: "x", present: true, bbox: { above: { name: "" } } } }).some((p) => p.includes("node.bbox.above 需要")),
    "参照物缺 name 应报 problem",
  );
  assert.ok(
    errs({ node: { name: "x", present: true, bbox: { above: { name: "L", bogus: 1 } } } }).some((p) => p.includes("未知键 bogus")),
    "参照物未知键应报 problem",
  );
  assert.ok(
    errs({ node: { name: "x", present: true, bbox: { above: { name: "(" } } } }).some((p) => p.includes("不是合法正则")),
    "参照物 name 编译不过应报 problem",
  );
  assert.deepEqual(
    errs({ node: { role: "AXStaticText", name: "^acc-skill-11 ", present: true, bbox: { below: { role: "AXList", name: "Select a Skill" } } } }),
    [],
  );
});

/** 152 的现场（2026-11-23 真机 dump 的裁剪形态）：who 行是两个**相邻**的 AXStaticText——
 *  `你` 与 `· 3秒前` 各占一个节点（Agent 同形）。连续文本正则 `/你 · ?…/` 跨不过节点边界，
 *  读数在场也判红——这正是本场景首跑两条假 FAIL 的成因。 */
const AX_WHO_LINE = [
  "# Lumir App State",
  "",
  "- app: Lumir",
  "- pid: 123",
  "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
  "- screenshot: none — no image attached",
  "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels)",
  "",
  "```text",
  '- [0] AXApplication "Lumir"',
  '  - [1] AXWindow "Lumir" @0,0 1200×800',
  "    - [5] AXWebArea (Lumir)",
  "      - [209] AXGroup (对话面板)",
  '        - [210] AXStaticText = "你"',
  '        - [211] AXStaticText = "· 3秒前"',
  '        - [213] AXStaticText = "lktsmark"',
  '        - [215] AXStaticText = "Agent"',
  '        - [216] AXStaticText = "· 3秒前"',
  '        - [218] AXStaticText = "段落里的裸链接"',
  "```",
].join("\n");

const META_TIME = "/^· [0-9]+ ?(秒|分钟|小时)前(?![\\s\\S])/";

test("metaLine：角色与紧邻时间节点成对才 PASS——连续文本正则跨不过节点边界（152 的假 FAIL 形态）", async () => {
  const root = tmpRoot("meta-line-pass");
  useTmpEnv(root);
  const scenario = {
    steps: [
      {
        name: "恢复的 transcript",
        expect: [
          { label: "用户消息", metaLine: { role: "你", time: META_TIME } },
          { label: "助手回复", metaLine: { role: "Agent", time: META_TIME } },
        ],
      },
    ],
  };
  const { records } = await drive(root, scenario, { cu: { state: async () => ({ text: AX_WHO_LINE, image: null }) } });
  assert.deepEqual(
    records.map((r) => r.ok),
    [true, true],
    `相邻的角色 / 时间节点在场时必须绿；实际 ${JSON.stringify(records)}`,
  );
  assert.match(records[0].detail ?? "", /你 → · 3秒前/, "证据行要写出成对的角色与读数（可复核判到了哪两个节点）");
  // 旧形态在同一份 dump 上恒不命中：这就是假 FAIL 的成因，钉住它防止退回连续文本判据。
  assert.equal(
    matcher("/你 · ?[0-9]+ ?(秒|分钟|小时)前/").test(AX_WHO_LINE),
    false,
    "连续文本正则跨不过节点边界——本场景首跑的两条假 FAIL 即此",
  );
  // `0秒前` 是 restored 档的合法读数（sessionWhen 在 <1 分钟时产它，不是「刚刚」）——必须绿。
  const zero = AX_WHO_LINE.replace('        - [211] AXStaticText = "· 3秒前"', '        - [211] AXStaticText = "· 0秒前"');
  const zeroRun = await drive(root, scenario, { cu: { state: async () => ({ text: zero, image: null }) } });
  assert.deepEqual(zeroRun.records.map((r) => r.ok), [true, true], "0秒前 是 restored 同日合法读数，必须绿");
  assert.match(zeroRun.records[0].detail ?? "", /0秒前/, "证据行应写出 0秒前 的成对读数");
});

test("metaLine 反向：角色缺失 / 时间缺失 / live 档读数（刚刚·昨天）/ 错配 / 不可读 / 退化快照 / 多消息缺一条 全部判 FAIL", async () => {
  const root = tmpRoot("meta-line-reverse");
  useTmpEnv(root);
  const only = (role) => ({
    steps: [{ name: "反向", expect: [{ label: "角色行", metaLine: { role, time: META_TIME } }] }],
  });
  const run = (text, role = "你") =>
    drive(root, only(role), { cu: { state: async () => ({ text, image: null }) } }).then(({ records }) => records);
  const without = (line) => AX_WHO_LINE.replace(`${line}\n`, "");

  // 角色节点缺失：整行摘掉（读不到 ≠ 时间缺失，各自要有各自的错因）。
  const noRole = await run(without('        - [210] AXStaticText = "你"'));
  assert.deepEqual(noRole.map((r) => r.ok), [false], "角色缺失必须红");
  assert.match(noRole[0].label, /角色节点缺失/, "错因要点明角色节点缺失");

  // 时间缺失：角色后面直接是正文节点——相邻但不是读数。
  const noTime = await run(
    AX_WHO_LINE.replace('        - [211] AXStaticText = "· 3秒前"\n', ""),
  );
  assert.deepEqual(noTime.map((r) => r.ok), [false], "时间缺失必须红");
  assert.match(noTime[0].label, /不匹配时间读数/, "错因要点明相邻节点不是时间读数");

  // live 档专属读数是**错形态**：restored 走 sessionWhen（同日窄相对 / 跨天短日期），不产
  // 「刚刚」（live 的 <10s 观感）与「昨天」（live 的 >=24h 兜底）——放进来就是判据弱化。
  for (const wrong of ["· 刚刚", "· 昨天"]) {
    const text = AX_WHO_LINE.replace('        - [211] AXStaticText = "· 3秒前"', `        - [211] AXStaticText = "${wrong}"`);
    const recs = await run(text);
    assert.deepEqual(recs.map((r) => r.ok), [false], `${wrong} 必须红（restored 档不产该读数）`);
    assert.match(recs[0].label, /不匹配时间读数/, `${wrong} 的错因要点明不匹配恢复档读数`);
  }

  // 错配：时间的位置换成另一个角色节点——相邻，但不是读数。
  const mismatched = await run(AX_WHO_LINE.replace('        - [211] AXStaticText = "· 3秒前"', '        - [211] AXStaticText = "Agent"'));
  assert.deepEqual(mismatched.map((r) => r.ok), [false], "错配必须红");

  // 相邻节点不可读：没有 `= "…"` / `Value:` 的静态文本节点，parseNodes 取不到文本。
  const unreadable = await run(AX_WHO_LINE.replace('        - [211] AXStaticText = "· 3秒前"', "        - [211] AXStaticText"));
  assert.deepEqual(unreadable.map((r) => r.ok), [false], "相邻节点不可读必须红（不把读不到当空）");
  assert.match(unreadable[0].label, /不可读/, "错因要点明不可读");

  // 相邻节点不是文本节点（可访问名恰好是读数也不行）。
  const wrongRole = await run(AX_WHO_LINE.replace('        - [211] AXStaticText = "· 3秒前"', '        - [211] AXButton (· 3秒前)'));
  assert.deepEqual(wrongRole.map((r) => r.ok), [false], "相邻节点不是 AXStaticText 必须红");
  assert.match(wrongRole[0].label, /不是时间读数节点/, "错因要点明节点角色不符");

  // 退化快照（0 个节点）：不许在没有可观测树时下结论。
  const degraded = await run("# App App State\n\n- pid: 1\n- element_count: 1\n");
  assert.deepEqual(degraded.map((r) => r.ok), [false], "退化快照必须红");
  assert.match(degraded[0].label, /快照退化/, "错因要点明快照退化");

  // 多消息：第二条 `你` 没有时间读数——「至少有一条带读数」不算过，每条都要成对。
  const twoMessages = AX_WHO_LINE.replace(
    '        - [218] AXStaticText = "段落里的裸链接"',
    '        - [218] AXStaticText = "段落里的裸链接"\n        - [230] AXStaticText = "你"\n        - [231] AXStaticText = "收尾。"',
  );
  const partial = await run(twoMessages);
  assert.deepEqual(partial.map((r) => r.ok), [false], "多消息里只有一条带读数必须红（每一条都要成对）");
});

test("metaLine 静态校验：缺 role/time、非字符串、未知键、裸串正则转义都报 problem", () => {
  const errs = (metaLine) => checkScenario({ id: "meta-line-check", item: 0, steps: [{ name: "m", expect: [{ metaLine }] }] });
  assert.ok(
    errs({ time: META_TIME }).some((p) => p.includes("metaLine.role 需要非空字符串")),
    "缺 role 应报 problem（角色判据缺失 = 对着空文本找节点）",
  );
  assert.ok(
    errs({ role: "你" }).some((p) => p.includes("metaLine.time 需要非空字符串")),
    "缺 time 应报 problem（时间判据缺失 = 相邻节点随便什么都算过）",
  );
  assert.ok(
    errs({ role: "你", time: META_TIME, bogus: 1 }).some((p) => p.includes("未知键 bogus")),
    "未知键应报 problem（拼错即静默不判）",
  );
  assert.ok(
    errs({ role: "你", time: "· \\d+秒前" }).some((p) => p.includes("metaLine.time") && p.includes("正则转义")),
    "time 的裸串正则转义应报 problem（与其余 matcher 判据同口径）",
  );
  assert.deepEqual(errs({ role: "你", time: META_TIME }), []);
});

test("运行期兜底：零断言场景判 FAIL，不记绿", async () => {
  const root = tmpRoot("runtime-guard");
  useTmpEnv(root);
  const { status, records } = await drive(root, { steps: [] });
  assert.ok(
    records.some((r) => !r.ok && r.label.includes("场景零断言")),
    `应落一条「场景零断言」FAIL，实际：${JSON.stringify(records)}`,
  );
  assert.equal(status, "FAIL", "零断言场景的终态必须是 FAIL");
});

test("裸串含正则转义 ⇒ 静态校验判 problem（M556：M553 的假 FAIL 形态）", () => {
  const scenario = (steps) => ({ id: "bare-escape", item: 0, steps });
  // 每个字段都走 matcher()：裸串按子串匹配，`\(` / `\.` / `\d` 永远命中 0 次。M553 的场景
  // 161/162 正是在 `ax.count.pattern` 上踩到（元素都在、断言假红），故逐处覆盖。
  const cases = [
    ["ax.count.pattern", { expect: [{ ax: { count: { pattern: "AXButton \\(path-link-target\\.md\\)", exact: 1 } } }] }],
    ["ax.has", { expect: [{ ax: { has: "AXStaticText \\(LIMIT\\)" } }] }],
    ["ax.not", { expect: [{ ax: { not: "AXButton \\(停止\\)" } }] }],
    ["ax.focused", { expect: [{ ax: { focused: "AXTextArea\\d" } }] }],
    ["editor.has", { expect: [{ editor: { has: "keys\\.md" } }] }],
    ["file.not", { expect: [{ file: { path: "probe.md", not: "\\[\\[wiki" } }] }],
    ["clipboard.has", { expect: [{ clipboard: { has: "loose\\?ly" } }] }],
    ["waitFor.has[0]", { do: "waitFor", waitFor: { has: ["AXButton \\(发送\\)"] } }],
    ["verify.pattern", { do: "key", key: "cmd+v", verify: { pattern: "hello\\.md" } }],
    ["verify.target.any", { do: "key", key: "cmd+v", verify: { pattern: "ok", target: { any: "AXTextArea \\(composer\\)" } } }],
    ["do=drag 的 selection", { do: "drag", target: { x: 10, y: 10 }, dx: 5, dy: 0, selection: "AXButton \\(摘录\\)" }],
    ["geom.target.any", { expect: [{ geom: { target: { any: "AXStaticText \\(ctx\\)" } } }] }],
    ["target.any", { do: "click", target: { role: "AXButton", any: "AXButton \\(notes\\)" } }],
    ["target.help", { do: "click", target: { role: "AXGroup", help: "```mermaid\\.x" } }],
    ["target.anchor.any", { do: "hover", target: { anchor: { any: "AXStaticText \\(ctx\\)" }, offsetX: 10, offsetY: 0 } }],
  ];
  for (const [field, step] of cases) {
    const problems = checkScenario(scenario([{ name: `覆盖 ${field}`, ...step }]));
    assert.ok(
      problems.some((p) => p.includes(field) && p.includes("正则转义") && p.includes("写成 /…/ 形态")),
      `${field} 的裸串转义应判 problem 并提示改 /…/ 形态，实际：${JSON.stringify(problems)}`,
    );
  }
});

test("不误伤：/…/ 形态、裸正则源字段、字面反斜杠都不判（M556 的反向验证）", () => {
  const scenario = (steps, extra = {}) => ({ id: "no-escape-hit", item: 0, steps, ...extra });
  const steps = [
    // `/…/` 形态：转义正是要写的（M553 修好后的形态）。
    { name: "正则形态", expect: [{ ax: { count: { pattern: "/AXButton \\(path-link-target\\.md\\)/", exact: 1 } } }] },
    // `target.name` / `marker` / `glob.pattern` 是裸正则源，不经 matcher —— `\.` 在那里是对的。
    { name: "裸正则源定位", do: "click", target: { role: "AXButton", name: "^path-link-target\\.md$" } },
    { name: "路径 glob", expect: [{ glob: { dir: ".", pattern: "\\.json$" } }] },
    // 字面反斜杠：LaTeX 的 `\int`（场景 02）与 JSONL 里的 `\n` 都不是正则转义。
    { name: "LaTeX 字面量", expect: [{ editor: { not: "\\int_0^1 x^2" } }] },
    { name: "JSONL 转义字面量", expect: [{ file: { path: "probe.md", has: "\\n\\n" } }] },
    // 纯子串：没有转义，照旧。
    { name: "普通子串", expect: [{ ax: { has: "AXButton (发送)" } }] },
  ];
  assert.deepEqual(checkScenario(scenario(steps, { marker: "第 15 章 概览\\s*正文" })), []);
});

test("do=hover 的 anchor 允许 role-only（223 的 AXTable 锚点），空锚点仍判 problem", () => {
  const ok = checkScenario({
    id: "anchor-role",
    item: 0,
    steps: [
      { name: "role-only 锚点", do: "hover", target: { anchor: { role: "AXTable", nth: 0 }, offsetX: -20, offsetY: -88 } },
    ],
  });
  assert.deepEqual(ok, []);
  const bad = checkScenario({
    id: "anchor-empty",
    item: 0,
    steps: [{ name: "空锚点", do: "hover", target: { anchor: {}, offsetX: 0, offsetY: 0 } }],
  });
  assert.ok(bad.some((p) => p.includes("target.anchor 需要")), `空锚点应判 problem，实际：${JSON.stringify(bad)}`);
});

test("通知动作与 requires: bundle：写错键在静态校验期就报（M605）", () => {
  const errs = (steps, extra = {}) => checkScenario({ id: "notif", item: 0, steps, ...extra });
  assert.ok(
    errs([{ name: "缺 title", do: "waitForNotification" }]).some((p) => p.includes("非空字符串 title")),
    "waitForNotification 缺 title 应报 problem",
  );
  assert.ok(
    errs([{ name: "坏 body", do: "clickNotification", title: "t", body: 5 }]).some((p) => p.includes("body 需要字符串")),
    "body 类型错应报 problem",
  );
  assert.ok(
    errs([{ name: "多写键", do: "clickNotification", title: "t", target: { x: 1 } }]).some((p) =>
      p.includes("未知键 target"),
    ),
    "通知动作不吃 target（不是节点点击），多写应报 problem 而不是静默忽略",
  );
  assert.deepEqual(errs([{ name: "ok", do: "clickNotification", title: "t", body: "到点", timeoutMs: 1000 }]), []);
  // M620：`fresh` 只属于 waitForNotification，且必须是布尔（写错值会静默退回默认新鲜度）。
  assert.deepEqual(errs([{ name: "ok", do: "waitForNotification", title: "t", fresh: false }]), []);
  assert.ok(
    errs([{ name: "fresh 只给 wait", do: "clickNotification", title: "t", fresh: false }]).some((p) =>
      p.includes("clickNotification 不接受 fresh"),
    ),
    "clickNotification 写 fresh 应报 problem",
  );
  assert.ok(
    errs([{ name: "fresh 类型", do: "waitForNotification", title: "t", fresh: "no" }]).some((p) =>
      p.includes("fresh 需要布尔值"),
    ),
    "fresh 非布尔应报 problem（字符串 'no' 这种真值输入会让判据静默变味）",
  );
  assert.ok(
    errs([{ name: "一步", expect: [{ shot: "x" }] }], { requires: "dev" }).some((p) =>
      p.includes('requires 只支持 "bundle"'),
    ),
    "requires 写错值应报 problem（否则 runner 静默忽略、场景在 dev 下跑出假 FAIL）",
  );
  assert.deepEqual(errs([{ name: "一步", expect: [{ shot: "x" }] }], { requires: "bundle" }), []);
});

test("通知新鲜度基线（M617）：基线里的旧条目不算新投递，新出现的条目才算", () => {
  // 现场（finding 20261020-worker-m616-bug-waitfornotification-run-ax）：更早一次 run 的同标题
  // 通知在通知列表里存活数分钟，而新旧条目在 AX 里逐字相同——只能按「同签名条目比基线多出来的
  // 那条」判新投递。这里用纯函数把三种形态钉住（真机层由 170/171 复跑兜底）。
  const group = (app, task, body) => ({
    role: "AXGroup",
    raw: `- [10] AXGroup (${app}, ${task}, ${body}) actions=[AXPress, Show Details, Close]`,
  });
  const spec = { title: "acc-cron-click", body: "到点" };
  const stale = group("Lumir", "acc-cron-click", "到点");

  // ① 基线 1 条旧条目，当前树里仍只有它 ⇒ 不满足等待（旧条目不是新投递）。
  const baseline = notificationBaseline([stale], spec);
  assert.equal(baseline.size, 1, "基线应记下 1 个签名");
  assert.equal(pickFreshNotification([stale], spec, baseline), null, "只有旧条目时不得命中（这正是 M616 的 56s 提前现场）");

  // ② 同签名的新条目落进列表（旧条目还在）⇒ 第 2 条同签名条目才是新的。
  const fresh = group("Lumir", "acc-cron-click", "到点");
  const current = [fresh, stale];
  const picked = pickFreshNotification(current, spec, baseline);
  assert.ok(picked, "出现第 2 条同签名条目后应命中");
  assert.equal(picked.raw, fresh.raw, "命中的必须是新投递那条（同文，按列表顶部取）");
  assert.notEqual(pickFreshNotification([stale], spec, baseline), picked, "旧条目自身不得被当成新投递");

  // ③ 新条目的原文与基线不同（如系统在旧条目上补了时间 / stacked 标记）⇒ 直接认新签名。
  const stamped = group("Lumir", "acc-cron-click", "到点, 12:46");
  assert.equal(
    pickFreshNotification([stamped, stale], spec, baseline)?.raw,
    stamped.raw,
    "基线里没有的签名（旧列表条目被系统补了时间）应直接判为新投递",
  );

  // ④ 基线为空（动作开始时列表里没有匹配条目）⇒ 任何匹配条目都算新投递。
  assert.equal(pickFreshNotification([stale], spec, new Map())?.raw, stale.raw, "基线为空时首条匹配即新投递");
  assert.equal(pickFreshNotification([], spec, new Map()), null, "没有匹配条目时不得命中（不把「读不到」当「已投递」）");
});

test("do: waitForNotification（动作级）：旧条目在场不提前返回，新条目出现才返回；只有旧条目时超时判 FAIL", async (t) => {
  // 动作级验证 M617 的接线：基线快照取自**动作开始时**的树，只有它之后多出来的条目才算投递。
  // 树用桩喂（`cu.state`），不读真实通知中心——套件自测不碰用户环境；NotificationCenter 进程
  // 只是 pid 来源，不在场就跳过（CI / 无桌面环境不红）。
  try {
    execFileSync("/usr/bin/pgrep", ["-x", "NotificationCenter"], { encoding: "utf8" });
  } catch {
    t.skip("NotificationCenter 不在场（无桌面环境）：本用例只验动作接线，跳过");
    return;
  }
  const root = tmpRoot("notify-fresh-action");
  useTmpEnv(root);
  const entry = "- [10] AXGroup (Lumir, acc-cron-click, 到点) actions=[AXPress, Show Details, Close]";
  const tree = (entries) =>
    ["# Notification Center App State", "```text", '- [0] AXApplication "Notification Center"', ...entries, "```"].join("\n");

  // ① 前两次读只有更早一次 run 的旧条目；第 3 次读起列表里多出一条同文的新条目。
  let reads = 0;
  const ctx = stubCtx(root);
  ctx.cu = {
    state: async () => {
      reads += 1;
      return { text: tree(reads <= 2 ? [entry] : [entry, entry]), image: null };
    },
  };
  const ok = await runScenario(ctx, {
    id: "notify-fresh",
    item: 0,
    title: "通知新鲜度",
    file: path.join(root, "notify-fresh.md"),
    steps: [{ name: "等新通知", do: "waitForNotification", title: "acc-cron-click", body: "到点", timeoutMs: 5000 }],
  });
  assert.equal(ok.status, "PASS", `新条目出现后应 PASS，实际：${JSON.stringify(ctx.evidence.records)}`);
  assert.ok(reads >= 3, `旧条目在场的前两次读不得命中（基线里已有它），实际只读了 ${reads} 次`);
  const notes = ctx.evidence.records.filter((r) => r.kind === "note").map((r) => r.text).join("\n");
  assert.match(notes, /基线快照.*1 条/, `证据里应记下基线（1 条旧条目），实际：${notes}`);

  // ② 整个等待期间只有那条旧条目 ⇒ 超时判 FAIL，错误里点明「基线之后新出现的」与基线读数。
  const stuck = stubCtx(root);
  stuck.cu = { state: async () => ({ text: tree([entry]), image: null }) };
  const bad = await runScenario(stuck, {
    id: "notify-stale",
    item: 0,
    title: "通知新鲜度（旧条目）",
    file: path.join(root, "notify-stale.md"),
    steps: [{ name: "等不到新通知", do: "waitForNotification", title: "acc-cron-click", body: "到点", timeoutMs: 300 }],
  });
  assert.equal(bad.status, "FAIL", "只有旧条目时必须判 FAIL（不得把上一批的通知当成这次投递）");
  const fail = stuck.evidence.records.find((r) => r.kind === "assert" && !r.ok && r.label.includes("等不到新通知"));
  assert.ok(fail, `应落一条动作 FAIL，实际：${JSON.stringify(stuck.evidence.records)}`);
  assert.match(fail.detail ?? "", /超时/, "失败理由应点明超时");
  assert.match(fail.detail ?? "", /基线之后新出现的|基线 1 个签名/, "失败理由应给出基线口径（旧条目在场、但不在基线之外）");
});

test("do: waitForNotification（动作级，M620）：fresh=false 接受动作开始前已送达的条目，默认判据仍把它当旧条目", async (t) => {
  // 冷启动通知比步骤先到：条目在动作开始时就在场，默认新鲜度判据会（正确地）把它当旧条目挡掉，
  // 冷启动场景因此用 `fresh: false` 显式接受它。这里构造同一棵树分别跑两档，证明两档判据真的不同。
  try {
    execFileSync("/usr/bin/pgrep", ["-x", "NotificationCenter"], { encoding: "utf8" });
  } catch {
    t.skip("NotificationCenter 不在场（无桌面环境）：本用例只验动作接线，跳过");
    return;
  }
  const root = tmpRoot("notify-fresh-off");
  useTmpEnv(root);
  const entry = "- [10] AXGroup (Lumir, acc-cron-startup, 到点) actions=[AXPress, Show Details, Close]";
  const tree = ["# Notification Center App State", "```text", '- [0] AXApplication "Notification Center"', entry, "```"].join(
    "\n",
  );

  // ① 默认档（fresh 缺省 = true）：唯一那条是动作开始前就在场的 ⇒ 超时判 FAIL。
  const strict = stubCtx(root);
  let strictReads = 0;
  strict.cu = {
    state: async () => {
      strictReads += 1;
      return { text: tree, image: null };
    },
  };
  const bad = await runScenario(strict, {
    id: "notify-fresh-on",
    item: 0,
    title: "冷启动通知（默认新鲜度）",
    file: path.join(root, "notify-fresh-on.md"),
    steps: [{ name: "等新通知", do: "waitForNotification", title: "acc-cron-startup", body: "到点", timeoutMs: 300 }],
  });
  assert.equal(bad.status, "FAIL", "默认档不得把动作开始前已在场的条目当新投递");
  assert.ok(strictReads >= 2, `默认档应持续轮询到超时，实际只读了 ${strictReads} 次`);

  // ② fresh=false：同一条目立即满足等待（冷启动投递早于步骤），证据里记明这一档的口径。
  const loose = stubCtx(root);
  let looseReads = 0;
  loose.cu = {
    state: async () => {
      looseReads += 1;
      return { text: tree, image: null };
    },
  };
  const ok = await runScenario(loose, {
    id: "notify-fresh-off",
    item: 0,
    title: "冷启动通知（fresh=false）",
    file: path.join(root, "notify-fresh-off.md"),
    steps: [
      { name: "冷启动通知在场", do: "waitForNotification", title: "acc-cron-startup", body: "到点", fresh: false, timeoutMs: 300 },
    ],
  });
  assert.equal(ok.status, "PASS", `fresh=false 应立即命中已在场的条目，实际：${JSON.stringify(loose.evidence.records)}`);
  assert.equal(looseReads, 1, "fresh=false 不该先空等一轮（首读即容忍已在场的条目）");
  const notes = loose.evidence.records.filter((r) => r.kind === "note").map((r) => r.text).join("\n");
  assert.match(notes, /fresh=false：接受动作开始前已在场的匹配条目/, `证据应记明这一档的口径，实际：${notes}`);
});

test("snapshotNotification / baseline 引用：静态校验挡住未定义、title/body 不一致与 fresh:false 混用", () => {
  const errs = (steps) => checkScenario({ id: "notif-snap", item: 0, steps });
  const snap = { name: "预取", do: "snapshotNotification", title: "t", body: "到点", as: "b1" };
  assert.deepEqual(errs([snap, { name: "等", do: "waitForNotification", title: "t", body: "到点", baseline: "b1" }]), []);
  assert.ok(
    errs([{ name: "等", do: "waitForNotification", title: "t", body: "到点", baseline: "b1" }]).some((p) => p.includes("必须引用此前")),
    "引用未定义（或定义在后面）的基线应报 problem",
  );
  assert.ok(
    errs([snap, { name: "等", do: "waitForNotification", title: "t", body: "已完成", baseline: "b1" }]).some((p) => p.includes("不一致")),
    "基线记的 title/body 与等待不一致应报 problem（否则基线形同空集）",
  );
  assert.ok(
    errs([snap, { name: "等", do: "waitForNotification", title: "t", body: "到点", baseline: "b1", fresh: false }]).some((p) =>
      p.includes("互斥"),
    ),
    "baseline 与 fresh:false 互斥",
  );
  assert.ok(errs([{ ...snap, as: undefined }]).some((p) => p.includes("需要非空字符串 as")), "snapshot 缺 as 应报 problem");
  assert.ok(errs([snap, snap]).some((p) => p.includes("重复")), "as 重复应报 problem");
});

test("do: waitForNotification baseline（2026-12-20 场景 252）：目标通知在基线之后、等待开始之前到达仍命中；预取时已在场的旧条目仍不算", async (t) => {
  try {
    execFileSync("/usr/bin/pgrep", ["-x", "NotificationCenter"], { encoding: "utf8" });
  } catch {
    t.skip("NotificationCenter 不在场（无桌面环境）：本用例只验动作接线，跳过");
    return;
  }
  const root = tmpRoot("notify-preset-baseline");
  useTmpEnv(root);
  const entry = "- [10] AXGroup (Lumir, acc-cron-run, 已完成) actions=[AXPress, Show Details, Close]";
  const other = "- [11] AXGroup (Lumir, acc-cron-relaunch, 到点) actions=[AXPress, Show Details, Close]";
  const tree = (entries) =>
    ["# Notification Center App State", "```text", '- [0] AXApplication "Notification Center"', ...entries, "```"].join("\n");
  const steps = (wait) => [
    { name: "预取", do: "snapshotNotification", title: "acc-cron-run", body: "已完成", as: "runResult" },
    { name: "等别的通知（期间目标已到达）", do: "waitForNotification", title: "acc-cron-relaunch", body: "到点", timeoutMs: 2000 },
    { name: "等目标通知", do: "waitForNotification", title: "acc-cron-run", body: "已完成", timeoutMs: 300, ...wait },
  ];
  // 读数序列：第 1 次（预取）与第 2 次（「到点」等待的基线）只有一条更早 run 的同文旧条目；
  // 第 3 次起「到点」与 later（本次「已完成」，或没有投递时为空）同时到达——目标在第二个等待开始前就已在场。
  const make = (later) => {
    let reads = 0;
    return {
      state: async () => {
        reads += 1;
        return { text: tree(reads <= 2 ? [entry] : [other, ...later, entry]), image: null };
      },
    };
  };
  const run = (ctx, id, wait) => runScenario(ctx, { id, item: 0, title: id, file: path.join(root, id + ".md"), steps: steps(wait) });
  // ① 引用预取基线：本次投递（第 2 条同文条目）在等待开始前已在场，仍判新投递 ⇒ PASS。
  const ctx = stubCtx(root);
  ctx.cu = make([entry]);
  const ok = await run(ctx, "notify-preset", { baseline: "runResult" });
  assert.equal(ok.status, "PASS", "引用预取基线应 PASS，实际：" + JSON.stringify(ctx.evidence.records));
  const notes = ctx.evidence.records.filter((r) => r.kind === "note").map((r) => r.text).join("\n");
  assert.match(notes, /沿用预取基线 "runResult"（1 条旧条目）/, "证据应记明沿用了预取基线，实际：" + notes);
  // ② 不引用（旧行为）：等待开始时才取基线，本次投递被当成旧条目 ⇒ 超时 FAIL（复现 252 现场）。
  const legacy = stubCtx(root);
  legacy.cu = make([entry]);
  assert.equal((await run(legacy, "notify-late", {})).status, "FAIL", "等待开始时才取基线会把已到达的本次投递当旧条目（252 现场）");
  // ③ 判据不放宽：预取后只剩那条旧条目（本次没有投递）⇒ 引用预取基线仍 FAIL。
  const stale = stubCtx(root);
  stale.cu = make([]);
  assert.equal((await run(stale, "notify-stale-preset", { baseline: "runResult" })).status, "FAIL", "预取时已在场的更早 run 条目不得被当成新投递");
});

test("do: clickNotification（动作级）：沿用等待基线，点新条目而不是更早一次 run 的同任务旧条目（M617）", async (t) => {
  // 两个同名条目的**原文不同**时（系统给旧条目补了时间后缀），基线能让点击绕开旧条目；
  // 不沿用基线的话 clickNotification 会命中列表里的第一条（这里是旧条目），点到已退出的实例。
  try {
    execFileSync("/usr/bin/pgrep", ["-x", "NotificationCenter"], { encoding: "utf8" });
  } catch {
    t.skip("NotificationCenter 不在场（无桌面环境）：本用例只验动作接线，跳过");
    return;
  }
  const root = tmpRoot("notify-click-baseline");
  useTmpEnv(root);
  const stale = "- [10] AXGroup (Lumir, acc-cron-click, 到点, 21:12) actions=[AXPress, Show Details, Close]";
  const fresh = "- [12] AXGroup (Lumir, acc-cron-click, 到点) actions=[AXPress, Show Details, Close]";
  const tree = (entries) =>
    ["# Notification Center App State", "```text", '- [0] AXApplication "Notification Center"', ...entries, "```"].join("\n");
  let reads = 0;
  const clicks = [];
  const ctx = stubCtx(root);
  ctx.cu = {
    state: async () => {
      reads += 1;
      return { text: tree(reads <= 2 ? [stale] : [stale, fresh]), image: null };
    },
    click: async (pid, args) => {
      clicks.push({ pid, ...args });
      return { json: { ok: true } };
    },
  };
  const { status } = await runScenario(ctx, {
    id: "notify-click",
    item: 0,
    title: "通知点击沿用基线",
    file: path.join(root, "notify-click.md"),
    steps: [
      { name: "等新通知", do: "waitForNotification", title: "acc-cron-click", body: "到点", timeoutMs: 5000 },
      { name: "点新通知", do: "clickNotification", title: "acc-cron-click", body: "到点", timeoutMs: 5000 },
    ],
  });
  assert.equal(status, "PASS", `等待 + 点击应 PASS，实际：${JSON.stringify(ctx.evidence.records)}`);
  assert.equal(clicks.length, 1, `应只点一次，实际：${JSON.stringify(clicks)}`);
  assert.equal(clicks[0].index, 12, "点击目标应是新条目（index 12），不是旧条目（index 10）——基线没沿用就会点到旧条目");
  const notes = ctx.evidence.records.filter((r) => r.kind === "note").map((r) => r.text).join("\n");
  assert.match(notes, /沿用前置 waitForNotification 的基线/, `证据里应记明沿用了等待基线，实际：${notes}`);
});

test("通知定位判据：title 与 body 必须同时命中，且只认 AXGroup（M617 抽出的单一实现）", () => {
  const group = (text) => ({ role: "AXGroup", raw: `- [10] AXGroup ${text}` });
  const nodes = [
    group("(Lumir, acc-cron-click, 到点) actions=[AXPress]"),
    group("(Lumir, acc-cron-run, 已完成) actions=[AXPress]"),
    { role: "AXStaticText", raw: '- [11] AXStaticText = "acc-cron-click 到点"' },
  ];
  assert.equal(notificationMatches(nodes, { title: "acc-cron-click", body: "到点" }).length, 1, "同文静态文本不算通知条目");
  assert.equal(notificationMatches(nodes, { title: "acc-cron-click", body: "已完成" }).length, 0, "body 不符不得命中");
  assert.equal(
    notificationMatches(nodes, { title: "acc-cron-run" }).length,
    1,
    "不写 body 时按标题匹配（trigger / result 两档同标题）",
  );
  // 多重集合：两条逐字相同的条目应记成「同签名 ×2」。
  const dup = [group("(Lumir, acc-cron-click, 到点)"), group("(Lumir, acc-cron-click, 到点)")];
  assert.equal(
    [...notificationBaseline(dup, { title: "acc-cron-click", body: "到点" }).values()].join(","),
    "2",
    "同文条目按出现次数计入基线（集合语义会把两条压成一条）",
  );
});

/** 合成一份含两个 `AXTextArea` 的 AX dump（M678）：编辑器在前、composer 在后——224 的现场形态
 *  （`[166]` 是编辑器正文、`[250]` 是 composer）。`marks` 里的角色带 `(focused)` 标记。
 *  header 取 mode=full 的当前形态（`captured_bounds` + `coords: …screenshot pixels`，长边 2048）。 */
function focusDump(...marks) {
  const mark = (k) => (marks.includes(k) ? " (focused)" : "");
  return [
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 1",
    "- element_count: 5",
    "- captured_bounds: x=8 y=40 w=1200 h=800 (screen points)",
    "- screenshot: 2048×1365 px",
    "- coords: bbox `@x,y w×h` and click/scroll/drag x,y are screenshot pixels (origin = top-left of the screenshot)",
    "",
    "```text",
    '- [0] AXApplication "Lumir"',
    '  - [1] AXWindow "Lumir" @0,0 2048×1365',
    `    - [5] AXWebArea (Lumir)${mark("webview")}`,
    `    - [166] AXTextArea = "# 文档正文" @0,100 600×500${mark("editor")}`,
    `    - [250] AXTextArea (问点什么…) @700,600 400×40${mark("composer")}`,
    "```",
  ].join("\n");
}

/** 从一份 dump 取焦点读数：编辑器按「第一个 AXTextArea」定位（与 clickEditor / keys 同一口径）。 */
function readDump(marked) {
  const nodes = parseNodes(focusDump(...marked));
  return focusedRoleReading(nodes, { editor: nodes.find((n) => n.role === "AXTextArea") });
}

test("焦点读数（M678）：必须先区分「哪个 AXTextArea 有焦点」——composer 有焦点 ≠ 焦点已建立", () => {
  // 正观测：编辑器拿到焦点。
  const onEditor = readDump(["editor"]);
  assert.deepEqual(
    { count: onEditor.count, role: onEditor.role, isEditor: onEditor.isEditor },
    { count: 1, role: "AXTextArea", isEditor: true },
  );

  // 反向验证 ①：**单击没落地、焦点还留在 composer**。composer 也是 AXTextArea，只看 role 会判通过
  //（224 的现场：焦点原本就在 composer）——必须判「未建立」。
  const onComposer = readDump(["composer"]);
  assert.equal(onComposer.count, 1, "composer 是 AXTextArea，role 面与编辑器不可分辨");
  assert.equal(onComposer.role, "AXTextArea");
  assert.equal(onComposer.isEditor, false, "焦点在 composer 上 = 单击没把焦点搬进编辑器，不得判通过");

  // 反向验证 ②：M670 的坏态——标题栏单击之后 webview 失去焦点，AX 里只剩 AXWebArea（或没有）。
  const onWebview = readDump(["webview"]);
  assert.equal(onWebview.role, "AXWebArea");
  assert.equal(onWebview.isEditor, false, "webview 级焦点不是编辑器焦点（键盘没有落点）");
  assert.equal(readDump([]).count, 0, "无 focused 标记 = 0 个");
  assert.equal(readDump(["editor", "composer"]).count, 2, "两个 focused 节点不是「唯一焦点」");
  assert.equal(readDump(["editor", "composer"]).isEditor, false, "多个 focused 节点一律判「未建立」");
});

test("焦点读数：{ role, name } 能区分同一 role 的节点（空工作区主操作），缺 role 判校验问题", () => {
  // P3-1：只认 role 时，焦点落在任意 AXButton（新建笔记 / 左栏按钮）都能通过；空工作区主操作
  // 的断言必须能看名称。名称取 nodeName（title > label > value）。
  const buttonDump = [
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 1",
    "- element_count: 2",
    "- captured_bounds: x=8 y=40 w=1200 h=800 (screen points)",
    "- screenshot: 2048×1365 px",
    "- coords: bbox `@x,y w×h` and click/scroll/drag x,y are screenshot pixels (origin = top-left of the screenshot)",
    "",
    "```text",
    '- [0] AXApplication "Lumir"',
    '  - [1] AXWindow "Lumir" @0,0 2048×1365',
    "    - [7] AXButton (打开笔记…) @10,20 100×30 actions=[AXPress] (focused)",
    "```",
  ].join("\n");
  const reading = focusedRoleReading(parseNodes(buttonDump));
  assert.equal(reading.count, 1);
  assert.equal(reading.role, "AXButton");
  assert.equal(reading.name, "打开笔记…", "节点名必须可读，才能把主操作与其它 AXButton 区分开");

  const scenario = (focused) => ({
    id: "focused-name",
    item: 0,
    steps: [{ name: "焦点", do: "key", key: "escape", expect: [{ ax: { focused } }] }],
  });
  assert.deepEqual(checkScenario(scenario({ role: "AXButton", name: "打开笔记…" })), []);
  const bad = checkScenario(scenario({ name: "打开笔记…" }));
  assert.ok(bad.some((p) => p.includes("ax.focused")), `缺 role 的形态应判 problem，实际：${JSON.stringify(bad)}`);
});

test("正文单击落点（M678 / M762）：dx/dy 是窗口局部点，换算到屏幕点与证据用的截图像素，以及两条不可算的边界", () => {
  const textarea = { bbox: { x: 100, y: 200, w: 600, h: 500 } };
  const bounds = { x: 8, y: 40, w: 1200, h: 800 };
  const shot = { w: 1152, h: 768 };

  const g = contentClickGeometry({ textarea, bounds, shot });
  // 落点 = 编辑器左缘（点）+ 缺省 (40,6)**点**：100px ÷ 0.96 = 104.1667pt，再加 40。
  assert.ok(Math.abs(g.point.x - (8 + 100 * (1200 / 1152) + 40)) < 1e-9, `x 换算错：${g.point.x}`);
  assert.ok(Math.abs(g.point.y - (40 + 200 * (800 / 768) + 6)) < 1e-9, `y 换算错：${g.point.y}`);
  // 证据行仍按**截图像素**打印（与截图上的落点同一空间）：bbox.x + 40pt×0.96。
  assert.ok(Math.abs(g.shotPoint.x - (100 + 40 * (1152 / 1200))) < 1e-9, `shotPoint.x 换算错：${g.shotPoint.x}`);
  assert.ok(Math.abs(g.shotPoint.y - (200 + 6 * (768 / 800))) < 1e-9, `shotPoint.y 换算错：${g.shotPoint.y}`);

  const custom = contentClickGeometry({ textarea, bounds, shot, dx: 120, dy: 60 });
  assert.ok(Math.abs(custom.point.x - (8 + 100 * (1200 / 1152) + 120)) < 1e-9, "clickEditor 的 dx/dy 按点生效");

  // 没有编辑器 bbox（文档没开 / modal / 快照退化）：普通 Error，且点明「本动作点的是正文」——
  // 不得退化成点标题栏或点 (0,0)，那是 M670 的旧形态。
  assert.throws(
    () => contentClickGeometry({ textarea: null, bounds, shot }),
    (e) => e instanceof Error && !(e instanceof InfraError) && /标题栏/.test(e.message),
  );
  // 快照退化（缺 window_bounds / 截图尺寸）：InfraError（本场读数不算数）。
  assert.throws(() => contentClickGeometry({ textarea, bounds: null, shot }), (e) => e instanceof InfraError);
  assert.throws(() => contentClickGeometry({ textarea, bounds, shot: null }), (e) => e instanceof InfraError);
});

test("编辑器原点（场景 1380 r1 P3-1）：clickEditor 落点与 pixel.origin=editor 共用 editorOriginPt，同一组偏移落在同一个窗口点", () => {
  const textarea = { bbox: { x: 577, y: 72, w: 1297, h: 1251 } }; // mode=full 截图像素（2048 长边）
  const bounds = { x: 151, y: 70, w: 1200, h: 800 };
  const shot = { w: 2048, h: 1365 };
  const origin = editorOriginPt({ textarea, bounds, shot });
  const click = contentClickGeometry({ textarea, bounds, shot, dx: 416, dy: 144 });
  // 像素断言的采样点 = 原点 + 同一组偏移；必须与点击的窗口局部点逐值相等。
  assert.deepEqual({ x: origin.x + 416, y: origin.y + 144 }, click.local);
  // 原点 = bbox 折回窗口点（不是截图像素原样）。
  assert.ok(Math.abs(origin.x - 577 * (1200 / 2048)) < 1e-9 && Math.abs(origin.y - 72 * (800 / 1365)) < 1e-9);
  assert.throws(() => editorOriginPt({ textarea: null, bounds, shot }), (e) => e instanceof Error && !(e instanceof InfraError));
  assert.throws(() => editorOriginPt({ textarea, bounds: null, shot }), (e) => e instanceof InfraError);
});

test("pixel.origin 只接受 editor：写错值判 problem（否则整组采样点静默退回窗口原点）", () => {
  const scenario = (origin) => ({
    id: "pixel-origin",
    item: 0,
    steps: [{ name: "像素", do: "settle", expect: [{ pixel: { origin, contrast: [{ x: 1, y: 2, min: 40 }] } }] }],
  });
  assert.deepEqual(checkScenario(scenario("editor")), []);
  const bad = checkScenario(scenario("editr"));
  assert.ok(bad.some((p) => p.includes("pixel.origin")), `拼错的 origin 应判 problem，实际：${JSON.stringify(bad)}`);
});

test("正文单击落点的密度无关性（M762）：同一份标定 + 同一份物理几何，只换截图密度 ⇒ 屏幕落点逐值相同", () => {
  // M761 现场：KimiCU 0.6.8 把截图长边从 1152 提到 2048（0.96 → 1.707 像素/点），同一组
  // 「截图像素」偏移的物理位移随之缩小 1.78×——53 的 dx=110/dy=60 从 (114.6, 62.5)pt 缩到
  // (64.4, 35.2)pt，落点左移 50.2pt 落到粗体行上方的空行。标定单位必须是**点**才不随上游改
  // 截图密度而漂：本用例把两代密度的同一份标定并排算一遍，屏幕落点必须逐值相同。
  const bounds = { x: 8, y: 40, w: 1200, h: 800 };
  const kx = 2048 / 1152;
  const ky = 1365 / 768;
  const box1152 = { x: 340, y: 160, w: 730, h: 600 };
  const box2048 = { x: 340 * kx, y: 160 * ky, w: 730 * kx, h: 600 * ky };
  const a = contentClickGeometry({ textarea: { bbox: box1152 }, bounds, shot: { w: 1152, h: 768 }, dx: 115, dy: 62 });
  const b = contentClickGeometry({ textarea: { bbox: box2048 }, bounds, shot: { w: 2048, h: 1365 }, dx: 115, dy: 62 });
  assert.ok(Math.abs(a.point.x - b.point.x) < 1e-6, `同一落点在两代密度下必须同值，实际 ${a.point.x} vs ${b.point.x}`);
  assert.ok(Math.abs(a.point.y - b.point.y) < 1e-6, `同一落点在两代密度下必须同值，实际 ${a.point.y} vs ${b.point.y}`);
  // 顺带钉住量级：落点 = 编辑器左缘（点）+ 115pt。旧口径在 2048 密度上只走 115÷1.707 = 67.4pt。
  assert.ok(Math.abs(a.point.x - (8 + 340 * (1200 / 1152) + 115)) < 1e-9, `x 落点错：${a.point.x}`);
  // 证据行是截图像素：同一物理落点在两代密度下给出不同的像素坐标（换算没被跳过）。
  assert.ok(Math.abs(a.shotPoint.x - (340 + 115 * (1152 / 1200))) < 1e-9, `1152 证据行错：${a.shotPoint.x}`);
  assert.ok(Math.abs(b.shotPoint.x - ((2048 / 1152) * 340 + 115 * (2048 / 1200))) < 1e-9, `2048 证据行错：${b.shotPoint.x}`);
  assert.ok(b.shotPoint.x - a.shotPoint.x > 150, "两代密度的像素坐标必须明显不同（证明换算真的按密度算）");
});

test("118 的 DSH 截图换算：captured_bounds(1200×800) × screenshot(2048×1365) ⇒ 窗口点 (762,690) 落到截图 (1300,1177)", () => {
  // 2026-12-09 全量 sweep 的 118 判红是**采样点陈旧**，不是换算错：对同一次 run 的失败截图做
  // sips→BMP 复算，断言读到的 (748,702)→(1277,1198) 落在 l10 与新生空行之间的空隙（旧标定），
  // 换算本身正确（本用例把 header 形态与折算值一起钉住）。重标后的点必须命中 l10 字形带。
  const bounds = { x: 8, y: 40, w: 1200, h: 800 };
  const shot = { w: 2048, h: 1365 };
  assert.deepEqual(pointToShotPx({ pt: { x: 762, y: 690 }, bounds, shot }), { x: 1300, y: 1177 });
  assert.deepEqual(sampleWindowPx({ pt: { x: 762, y: 690 }, patch: 7, bounds, shot }), {
    px: 1300,
    py: 1177,
    patchPx: 12,
  });
});

test("scroll 落点（M762）：`target {x,y}` 是窗口点——同一份标定在两代截图密度下折成同一个物理点", () => {
  // 224 的现场：`{x:900, y:350}` 在 1152 密度（0.96）落到窗口 (938,365)、正好在 harness pane 里；
  // 截图像素口径在 2048 密度（1.707）只剩窗口 (527,205)——那是左侧编辑器，滚的是编辑器。
  const bounds = { x: 8, y: 40, w: 1200, h: 800 };
  const a = pointToShotPx({ pt: { x: 900, y: 350 }, bounds, shot: { w: 1152, h: 768 } });
  const b = pointToShotPx({ pt: { x: 900, y: 350 }, bounds, shot: { w: 2048, h: 1365 } });
  assert.deepEqual(a, { x: 864, y: 336 }, `1152 密度：900×0.96 / 350×0.96，实际 ${JSON.stringify(a)}`);
  assert.deepEqual(b, { x: 1536, y: 597 }, `2048 密度：900×1.70667 / 350×1.70625，实际 ${JSON.stringify(b)}`);
  // 关键判据：折回窗口点后两代密度必须同值（取整误差 ≤ 半个像素）。旧口径直接透传 900/350，
  // 2048 密度下等于窗口 (527,205) —— 差 373pt，整条场景从此换个面滚。
  assert.ok(Math.abs(a.x / (1152 / 1200) - b.x / (2048 / 1200)) <= 0.5, `x 物理点漂了：${a.x} vs ${b.x}`);
  assert.ok(Math.abs(a.y / (768 / 800) - b.y / (1365 / 800)) <= 0.5, `y 物理点漂了：${a.y} vs ${b.y}`);
});

test("clickEditor 的非 real 通道（M762，r1 评审 P2-1）：同一份窗口点标定在两代截图密度下落到同一物理点", async () => {
  // 53 的原始故障就发生在**这条通道**（KimiCU 坐标点击），而它此前自己算一份 `bbox + dx*scale`：
  // 把那份公式退回旧式 `bbox + dx` 时，只测 `contentClickGeometry` 的用例照样全绿——防线没落在
  // 出过事的那条路径上。这里跑**动作本身**（runScenario → case "clickEditor"）：桩 cu 记录真实
  // 下发的 click 坐标，两代密度各点一次，再断两点都等于「bbox + 窗口点×缩放比」且折回窗口点同值。
  const clickOnceAt = async (shot) => {
    const clicks = [];
    const { text, bbox } = clickEditorDump({ shot });
    const cu = {
      state: async () => ({ text, image: null }),
      click: async (_pid, opts) => {
        clicks.push(opts);
        return "ok";
      },
    };
    const { status } = await drive(
      tmpRoot(`clickeditor-${shot.w}`),
      { steps: [{ name: "点编辑器", do: "clickEditor", dx: 115, dy: 62 }] },
      { cu },
    );
    assert.equal(status, "PASS", `clickEditor 步骤应成功，实际 ${status}`);
    assert.equal(clicks.length, 1, `应恰好点一次，实际 ${clicks.length} 次`);
    return { click: clicks[0], bbox };
  };
  const a = await clickOnceAt({ w: 1152, h: 768 });
  const b = await clickOnceAt({ w: 2048, h: 1365 });
  const ax = 1152 / 1200;
  const ay = 768 / 800;
  const bx = 2048 / 1200;
  const by = 1365 / 800;
  // 落点 = 文本框 bbox（该密度的截图像素）+ 窗口点 × 缩放比
  assert.ok(Math.abs(a.click.x - (a.bbox.x + 115 * ax)) < 1e-6, `1152 密度落点 x 错：${a.click.x}`);
  assert.ok(Math.abs(a.click.y - (a.bbox.y + 62 * ay)) < 1e-6, `1152 密度落点 y 错：${a.click.y}`);
  assert.ok(
    Math.abs(b.click.x - (b.bbox.x + 115 * bx)) < 1e-6,
    `2048 密度落点 x 错：${b.click.x}（退回 bbox+dx 会给 ${b.bbox.x + 115}）`,
  );
  assert.ok(
    Math.abs(b.click.y - (b.bbox.y + 62 * by)) < 1e-6,
    `2048 密度落点 y 错：${b.click.y}（退回 bbox+dy 会给 ${b.bbox.y + 62}）`,
  );
  // 折回窗口点：两代密度必须同值 = 同一物理落点（KimiCU 的 click 只吃截图像素，这份换算是唯一出口）。
  // 容差 1pt：两代 dump 的 bbox 各自取整，亚像素差不是判据。
  assert.ok(Math.abs(a.click.x / ax - b.click.x / bx) < 1, `同一落点在两代密度下漂了：${a.click.x} vs ${b.click.x}`);
  assert.ok(Math.abs(a.click.y / ay - b.click.y / by) < 1, `同一落点在两代密度下漂了：${a.click.y} vs ${b.click.y}`);
});

test("click 的 {x,y} 是窗口点（2026-12-16）：runner 自己取 mode=full 快照，2048 宽截图下折成 ×1.7067 的像素", async () => {
  // 唯一的例外此前是：无修饰键的 `do: click {x,y}` 把坐标原样交给驱动，驱动按「上一次
  // mode=full 快照的截图像素」解释——同一份标定在 KimiCU 0.6.8 把截图长边 1152 → 2048 后
  // 落到另一个物理点（场景 1303 按 mode=ax 窗口点写 753,20 就点空）。现在它与 drag /
  // doubleClick / clickEditor 同口径：{x,y} 是窗口局部点；runner 自己取所需 mode=full 快照，
  // 用 pointToShotPx 折成驱动要的截图像素（不再要求前一步先有 shot）。
  const clickOnceAt = async (shot) => {
    const clicks = [];
    const states = [];
    const { text } = clickEditorDump({ shot });
    const cu = {
      state: async (_pid, opts) => {
        states.push(opts);
        return { text, image: null };
      },
      click: async (_pid, opts) => {
        clicks.push(opts);
        return "ok";
      },
    };
    const { status } = await drive(
      tmpRoot(`click-coords-${shot.w}`),
      { steps: [{ name: "点窗口坐标", do: "click", target: { x: 600, y: 300 } }] },
      { cu },
    );
    assert.equal(status, "PASS", `click 步骤应成功，实际 ${status}`);
    assert.equal(clicks.length, 1, `应恰好点一次，实际 ${clicks.length} 次`);
    assert.ok(
      states.some((s) => s.mode === "full"),
      `runner 必须自己取 mode=full 快照（不依赖前一步的 shot），实际 state 调用：${JSON.stringify(states)}`,
    );
    return clicks[0];
  };
  const a = await clickOnceAt({ w: 1152, h: 768 });
  const b = await clickOnceAt({ w: 2048, h: 1365 });
  // 1152×768：600×0.96=576，300×0.96=288。2048×1365：600×1.70667=1024，300×1.70625=511.875→512。
  assert.equal(a.x, 576, `1152 密度的 click x 错：${a.x}`);
  assert.equal(a.y, 288, `1152 密度的 click y 错：${a.y}`);
  assert.equal(b.x, 1024, `2048 密度的 click x 必须是窗口点 ×1.7067：${b.x}（原样透传会是不变的 600）`);
  assert.equal(b.y, 512, `2048 密度的 click y 必须是窗口点 ×1.70625：${b.y}（原样透传会是不变的 300）`);
  // 折回窗口点两代密度同值 = 同一物理落点（取整误差 ≤0.5px）。
  assert.ok(Math.abs(a.x / (1152 / 1200) - b.x / (2048 / 1200)) <= 0.5, `x 物理点漂了：${a.x} vs ${b.x}`);
  assert.ok(Math.abs(a.y / (768 / 800) - b.y / (1365 / 800)) <= 0.5, `y 物理点漂了：${a.y} vs ${b.y}`);
});

test("click 的 {x,y} 读不到窗口几何时显式报错，不回退成未换算的裸坐标点击", async () => {
  const clicks = [];
  const cu = {
    state: async () => ({
      text: "# Lumir App State\n\n- app: Lumir\n- pid: 1\n- element_count: 1\n",
      image: null,
    }),
    click: async (_pid, opts) => {
      clicks.push(opts);
      return "ok";
    },
  };
  await assert.rejects(
    drive(
      tmpRoot("click-coords-degraded"),
      { steps: [{ name: "点窗口坐标", do: "click", target: { x: 600, y: 300 } }] },
      { cu },
    ),
    (e) => /窗口局部点/.test(e.message) && /截图尺寸/.test(e.message),
    "快照缺窗口矩形 / 截图尺寸时必须报出「算不出窗口点→截图像素换算」的明确错因",
  );
  assert.equal(clicks.length, 0, "读不到几何时不得发出未换算的点击");
});

test("像素采样方块（M762）：patch 是窗口点，同一邻域在两代截图密度下覆盖同一物理边长", () => {
  // 与正文单击同一条纪律（M761 的 64 现场）：patch 原先是**截图像素**，7px 的物理边长从
  // 7.3pt（1152 密度）缩到 4.1pt（2048 密度），eink 的字形采样因此落进行间、亮度跨度塌到 10。
  // 采样点与方块边长都属于「物理量」，单位取点；截图像素只在取图那一层出现。
  const bounds = { x: 8, y: 40, w: 1200, h: 800 };
  const a = sampleWindowPx({ pt: { x: 500, y: 222 }, patch: 7, bounds, shot: { w: 1152, h: 768 } });
  const b = sampleWindowPx({ pt: { x: 500, y: 222 }, patch: 7, bounds, shot: { w: 2048, h: 1365 } });
  assert.deepEqual({ px: a.px, py: a.py }, { px: 480, py: 213 }, `1152 密度的采样像素错：${JSON.stringify(a)}`);
  assert.deepEqual({ px: b.px, py: b.py }, { px: 853, py: 379 }, `2048 密度的采样像素错：${JSON.stringify(b)}`);
  assert.equal(a.patchPx, 7, "7pt @0.96 = 6.72px → 7");
  assert.equal(b.patchPx, 12, "7pt @1.707 = 11.95px → 12");
  assert.ok(
    Math.abs(a.patchPx / (1152 / 1200) - b.patchPx / (2048 / 1200)) <= 0.5,
    `两代密度的物理边长必须相同（取整误差 ≤ 半个像素），实际 ${a.patchPx}px@0.96 vs ${b.patchPx}px@1.707`,
  );
});

test("focusWindow click 的重试与判败（M678）：双判据严格为真才通过，坏态与不可读一律判失败", async () => {
  let clicks = 0;
  let current = ["webview"];
  const keyOk = async () => ({ focused: true, raw: "focusedWindow=true title=Lumir" });
  const clickOnce = async () => {
    clicks += 1;
    return { shotPoint: { x: 40, y: 6 }, point: { x: 48, y: 46 } };
  };
  const readFocus = async () => readDump(current);

  // ① 第一次单击被激活吃掉（仍是 M670 的 webview 级焦点），第二次落地 ⇒ 恰好点两次后成功。
  //    成功路径必须显式注入 `focused: true`（r1 评审 P1-1：缺省 reader / null 不得通过）。
  const ok = await establishEditorFocus({
    clickOnce: async (i) => {
      current = i === 1 ? ["webview"] : ["editor"];
      return clickOnce(i);
    },
    readFocus,
    readKeyWindow: keyOk,
    attempts: 3,
    sleepFn: async () => {},
  });
  assert.equal(ok.attempt, 2, `应在第 2 次单击后建立焦点，实际 ${ok.attempt}`);
  assert.equal(clicks, 2, `应恰好点两次，实际 ${clicks}`);
  assert.equal(ok.reading.isEditor, true);
  assert.equal(ok.key.focused, true, "成功路径必须带上 key 读数（true）");

  // ② 单击一直不落地、焦点留在 composer（最像假绿的状态）⇒ 耗尽 attempts 后判失败，不静默放行。
  let stuckClicks = 0;
  await assert.rejects(
    establishEditorFocus({
      clickOnce: async () => {
        stuckClicks += 1;
        return { shotPoint: { x: 40, y: 6 }, point: { x: 48, y: 46 } };
      },
      readFocus: async () => readDump(["composer"]),
      readKeyWindow: keyOk,
      attempts: 3,
      sleepFn: async () => {},
    }),
    (e) => e instanceof InfraError && /仍未建立「key window \+ 编辑器焦点」/.test(e.message),
    "composer 有焦点时必须判「未建立」，且耗尽重试后抛 InfraError",
  );
  assert.equal(stuckClicks, 3, `重试上限应恰好用满 3 次，实际 ${stuckClicks}`);

  // ③ 编辑器有焦点、但 AX 明确读到聚焦窗口是**另一个**窗口（false）⇒ 判失败。
  let notKeyClicks = 0;
  await assert.rejects(
    establishEditorFocus({
      clickOnce: async () => {
        notKeyClicks += 1;
        return { shotPoint: { x: 40, y: 6 }, point: { x: 48, y: 46 } };
      },
      readFocus: async () => readDump(["editor"]),
      readKeyWindow: async () => ({ focused: false, raw: "focusedWindow=false title=Agent" }),
      attempts: 2,
      sleepFn: async () => {},
    }),
    // 原始读数（含 `title=`）必须活到错误文案里（M761 真机实证的归因缺口）：只写 false 时分不清
    // 「焦点真在别处」与「多了一扇窗把 AXWindows[0] 挤走、套件的选窗假设坏了」。
    (e) => e instanceof InfraError && /AXfocusedWindow=false/.test(e.message) && /title=Agent/.test(e.message),
    "编辑器有焦点但 AXFocusedWindow=false 时必须判「未建立」，且把 key 读数的原始行（含聚焦窗口标题）带进错误",
  );
  assert.equal(notKeyClicks, 2, `窗口不是 key 时应把重试用满，实际 ${notKeyClicks}`);

  // ④ 第一次就成立（编辑器焦点 + 窗口是 key=true）⇒ 只点一次（不多点、不多等）。
  let firstClicks = 0;
  const first = await establishEditorFocus({
    clickOnce: async () => {
      firstClicks += 1;
      return { shotPoint: { x: 40, y: 6 }, point: { x: 48, y: 46 } };
    },
    readFocus: async () => readDump(["editor"]),
    readKeyWindow: keyOk,
    attempts: 3,
    sleepFn: async () => {},
  });
  assert.equal(first.attempt, 1);
  assert.equal(firstClicks, 1);
  assert.equal(first.key.focused, true);

  // ⑤ 窗口读数 **unknown**（AX 读取失败）⇒ 必须判失败（r1 评审 P1-1 的核心反向用例）：
  //    旧写法 `!== false` 会在这里静默通过，key-window 通道失效时退化成单判据。
  let unknownClicks = 0;
  await assert.rejects(
    establishEditorFocus({
      clickOnce: async () => {
        unknownClicks += 1;
        return { shotPoint: { x: 40, y: 6 }, point: { x: 48, y: 46 } };
      },
      readFocus: async () => readDump(["editor"]),
      readKeyWindow: async () => ({ focused: null, raw: "focusedWindow=unknown err=-10005 title=Lumir" }),
      attempts: 2,
      sleepFn: async () => {},
    }),
    (e) => e instanceof InfraError && /AXfocusedWindow=unknown/.test(e.message),
    "key 读数 unknown 时必须判「未建立」并在错误里点明读数不可用",
  );
  assert.equal(unknownClicks, 2, `unknown 应把重试用满（不得提前放行），实际 ${unknownClicks}`);

  // ⑥ **根本没给 reader** ⇒ 同样必须判失败：两条判据不能因为通道缺席而退化成单判据。
  let missingClicks = 0;
  await assert.rejects(
    establishEditorFocus({
      clickOnce: async () => {
        missingClicks += 1;
        return { shotPoint: { x: 40, y: 6 }, point: { x: 48, y: 46 } };
      },
      readFocus: async () => readDump(["editor"]),
      attempts: 2,
      sleepFn: async () => {},
    }),
    (e) => e instanceof InfraError && /AXfocusedWindow=未读/.test(e.message),
    "没有 key 读数通道时必须判「未建立」，不得当成通过",
  );
  assert.equal(missingClicks, 2, `缺 reader 应把重试用满，实际 ${missingClicks}`);
});

test("key window 读数解析（M678 r1 / M762）：true / false / unknown 三态分开，unknown 不归一成 false", () => {
  assert.equal(parseKeyWindowState("focusedWindow=true title=Lumir"), true);
  assert.equal(parseKeyWindowState("focusedWindow=false title=Agent"), false, "读到另一个窗口 = 确定不是主窗口");
  assert.equal(
    parseKeyWindowState("focusedWindow=unknown err=-10005 title=Lumir"),
    null,
    "属性读取失败 = unknown，必须与确定状态分开",
  );
  assert.equal(parseKeyWindowState("focusedWindow=unknown err=no-window-value title=Lumir"), null);
  assert.equal(parseKeyWindowState("garbage output"), null, "输出无法解析同样是 unknown");
  // M762 起原始行带窗口事实（主窗 summary / 聚焦窗 summary / 窗口数）：解析口径不变，
  // 事实原样留在 raw 里供错误文案与证据复盘（224 的 r1 就是「只有 false、看不出是谁」）。
  assert.equal(
    parseKeyWindowState(
      'focusedWindow=true title=Lumir main=AXStandardWindow "Lumir" @8,40 1200×800 windows=2',
    ),
    true,
    "带窗口事实的成功行照样解析成 true",
  );
  assert.equal(
    parseKeyWindowState(
      'focusedWindow=false title=Lumir main=AXStandardWindow "Lumir" @8,40 1200×800 focused=AXDialog "Window" @14,46 66×20 windows=2',
    ),
    false,
    "聚焦窗是辅助 AXDialog = 确定不是主窗（多窗口反例），仍是 false 而不是 unknown",
  );
  assert.equal(
    parseKeyWindowState('focusedWindow=unknown reason=没有 AXStandardWindow 主窗 windows=1'),
    null,
    "选不出主窗 = unknown（环境项），不得归一成 false 冒充「确定不是主窗」",
  );
});

// ---- AX 探针的主窗选择（M762）-------------------------------------------------------------------
//
// M761 的 224 两轮 INVALID 都由同一条假设引起：`ax-key-window.swift` 把 `AXWindows[0]` 当主窗。
// 屏幕上多出 112 那族辅助 `AXDialog "Window"` 之后这个索引假设会反过来——焦点本来就在主窗也
// 读成 false（整场 INVALID），而 `ax-window.swift` 的写尺寸通道同族（triage §3.4 的 -25200 族）。
// 判据改按 `AXSubrole == AXStandardWindow` 选主窗；两扇 swift 通道共用**同一段**选窗代码。

const AX_SWIFT_FILES = ["ax-key-window.swift", "ax-window.swift"];

test("主窗选择（M762）：两支 AX 探针共用同一段选窗代码——块逐字相同，防「改一处」漂移", () => {
  const block = (file) => {
    const src = fs.readFileSync(path.join(repoRoot(), "scripts/acceptance/lib", file), "utf8");
    const m = /\/\/ >>> 主窗选择[\s\S]*?\/\/ <<< 主窗选择/.exec(src);
    assert.ok(m, `${file} 里没有主窗选择块（标记 '// >>> 主窗选择' … '// <<< 主窗选择'）`);
    return m[0];
  };
  const [a, b] = AX_SWIFT_FILES.map(block);
  assert.equal(a, b, `${AX_SWIFT_FILES.join(" / ")} 的选窗块必须逐字相同（REVIEW.md「同一语义两处真源」条）`);
  // 反向对照：块里必须真的按 subrole 选窗，而不是又退回索引假设——删掉判据就让这里红。
  assert.match(a, /AXStandardWindow/, "选窗块必须按 AXSubrole == AXStandardWindow 判主窗");
  assert.doesNotMatch(a, /windows\[0\]/, "选窗块里不得再出现 AXWindows[0] 的索引假设");
});

test("主窗选择（M762）：swift 自测覆盖多窗口反例——辅助 AXDialog 排在前 / 抢焦点 / 无标准窗", (t) => {
  const swift = "/usr/bin/swift";
  if (!fs.existsSync(swift)) {
    t.skip("没有 /usr/bin/swift（非 macOS 环境）——真机通道不进 CI，本用例只在开发机跑");
    return;
  }
  // 逐例输出 `SELFTEST PASS|FAIL <名字>：<读数>`；有 FAIL 即非零退出（同时断言退出码与逐例行）。
  const out = execFileSync(swift, [path.join(repoRoot(), "scripts/acceptance/lib/ax-key-window.swift"), "--self-test"], {
    encoding: "utf8",
    timeout: 120_000,
  });
  const lines = out.split("\n").filter((l) => l.startsWith("SELFTEST "));
  const fails = lines.filter((l) => l.startsWith("SELFTEST FAIL"));
  assert.deepEqual(fails, [], `选窗自测有失败用例：\n${out}`);
  // 四个必须出现的反例（名字即判据，缺一就是覆盖被删了）：
  for (const name of ["aux-dialog-first-main-focused", "aux-dialog-focused", "no-standard-window", "two-standards-no-main"]) {
    assert.ok(
      lines.some((l) => l.startsWith(`SELFTEST PASS ${name}`)),
      `缺少反例 ${name}（多窗口选窗的区分度就靠它）：\n${out}`,
    );
  }
});

test("动作失败即停止后续步骤，teardown 仍执行", async () => {
  const root = tmpRoot("action-fail-fast");
  useTmpEnv(root);
  const { status, records } = await drive(root, {
    steps: [
      { name: "坏动作", do: "waitFor", waitFor: { has: [], not: [] } },
      { name: "不应执行", do: "vaultWrite", file: "should-not-exist.md", content: "不可落盘\n" },
    ],
    teardown: [{ label: "收尾仍执行", file: { path: "missing-teardown.md", exists: false } }],
  });
  assert.equal(status, "FAIL");
  assert.equal(fs.existsSync(path.join(process.env.LUMIR_ACCEPTANCE_VAULT, "should-not-exist.md")), false);
  const labels = records.map((r) => `${r.ok ? "PASS" : "FAIL"} ${r.label}`);
  assert.ok(labels.some((label) => label === "FAIL [动作] 坏动作"), JSON.stringify(labels));
  assert.ok(labels.includes("PASS 收尾仍执行"), JSON.stringify(labels));
});

test("全库场景静态校验通过（--check 的真实通道）", () => {
  const out = execFileSync(process.execPath, [path.join(repoRoot(), "scripts/acceptance/run.mjs"), "--check"], {
    encoding: "utf8",
  });
  assert.match(out, /场景静态校验通过（\d+ 个）/, `--check 应全过，实际末尾：${out.slice(-300)}`);
});

// ---- `do: settle` 的无编辑器门版本（settleEditorless，M759）--------------------------------------
//
// `settle()` 的同类正反用例在 drive.test.mjs；这里守的是**另一条实现路径**：没有 AXTextArea 的
// 两类合法终态（未打开空态 / 空工作区表面）走 settleEditorless，它原先同样比整份 AX 原文，
// 会被每次读取都变的 `AX snapshot_id` 拖满 15s。修法是共用 drive.mjs 的 `snapshotBody`（单一
// 真源），用例必须证明两条路径都改了——只改 settle() 时这里必红。
//
// M786 起等待**不吃真实墙钟**（与 settle() 同一口径）：旧用例拿真实 600ms 预算断言 `reads >= 2`，
// 成立条件是「首读耗时 < 600ms」——那是机器速度，不是被测事实；满载时首读被拖过预算就只读 1 次、
// 自测假红（finding
// `20261028-worker-stabilize-acceptance-se-bug-settleeditorless-m785-drive-mjs.md`）。注入假时钟后
// 「预算内读到第几轮」= ceil(预算 / 采样间隔)，与负载无关。

/** 合成快照：两类无编辑器终态（窗口 + 树 / 空态文案，没有 AXTextArea）的形态。
 *
 *  `editor: true` 是同一份界面加上 `AXTextArea`——只给「采样间隔是同一份常量」的对照用例用：
 *  `settle()` 要先过编辑器门才会返回。 */
function settleAx({ snapshotId, nodeLine = '- [5] AXStaticText = "打开一个目录作为 vault"', editor = false }) {
  const lines = [
    `AX snapshot_id=${snapshotId}. Pass this ID with index-based actions; it is separate from the screenshot_id and diff revision.`,
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- element_count: 2",
    "- truncated: false",
    "",
    "```text",
    '- [0] AXApplication "Lumir"',
    '  - [1] AXWindow "Lumir" @0,0 1200×800',
    "    - [2] AXScrollArea @0,0 1200×800",
    nodeLine,
  ];
  if (editor) lines.push('      - [9] AXTextArea = "# doc\\nbody" @0,0 1100×700');
  lines.push("```");
  return lines.join("\n");
}

/** 循环返回文本的假 cu（读到底再从头开始——保证 id 每次读都换，旧口径的整份比较永远不成立）。
 *  `texts` 也可以是 `(第几次读取) => 文本` 的工厂（构造「每读一次都变」的抖动现场）；`maxReads`
 *  是防挂死的上限：等待路径若不再按注入的时钟收口（超时语义失效 / 误用墙钟），用例会拿到一条明确
 *  的失败，而不是把门禁卡死在一条用例上（与 drive.test.mjs 的 `fakeCu` 同一口径）。 */
function fakeStateCu(texts, { maxReads = 20 } = {}) {
  let i = 0;
  const reads = [];
  return {
    reads,
    state: async () => {
      reads.push(i);
      if (reads.length > maxReads) {
        throw new Error(`假 CU 已被读 ${reads.length} 次（上限 ${maxReads}）：settleEditorless 没有按注入的时钟收口`);
      }
      const text = typeof texts === "function" ? texts(i) : texts[i % texts.length];
      i += 1;
      return { text, image: null };
    },
  };
}

/** 假时钟（与 drive.test.mjs 的 `fakeClock` 同形态的**测试替身**）：`now()` 只在 `sleepFn` 被调用时
 *  前进，读取一律零耗时——虚拟耗时只随采样节奏走，「预算内读到第几轮」于是只由采样节奏决定。
 *  `sleeps` 记录每次采样间隔：既证明等待路径用的是注入的 `sleepFn`（不是墙钟旁路），也让用例能断言
 *  两条等待路径取的是**同一份** `SETTLE_SAMPLE_MS`（不是各自硬编码的 700）。共享的是产品常量，
 *  不是这个替身——替身搬进产品模块只会让测试件变成导出面。 */
function fakeClock() {
  let nowMs = 0;
  const sleeps = [];
  return {
    sleeps,
    now: () => nowMs,
    sleepFn: async (ms) => {
      sleeps.push(ms);
      nowMs += ms;
    },
  };
}

test("settleEditorless：正文相同、快照 id 每次变 ⇒ 第二次读取即稳定返回、不落 note（M759 正例）", async () => {
  // id 每次都换（工厂而非两条预置文本）：旧口径比整份原文时永远等不到「连续两次一致」。
  const clock = fakeClock();
  const cu = fakeStateCu((i) => settleAx({ snapshotId: `SNAPSHOT-${i}` }));
  const notes = [];
  const ax = await settleEditorless(cu, 0, { record: (r) => notes.push(r) }, { now: clock.now, sleepFn: clock.sleepFn });
  assert.equal(cu.reads.length, 2, `首读只做基线、不参与比较：第二次读取就该返回，实际读了 ${cu.reads.length} 次`);
  assert.deepEqual(clock.sleeps, [SETTLE_SAMPLE_MS], "提前返回：只付一次采样间隔（共享常量），不等满预算");
  assert.equal(notes.length, 0, `稳定收敛不得落 note，实际：${JSON.stringify(notes)}`);
  assert.match(ax.text, /AX snapshot_id=SNAPSHOT-1/, "返回的是第二次读取那份（证据 dump 与 ax.has 断言看原文）");
  assert.equal(ax.textarea, null, "本用例构造的是无编辑器终态：判据确实走的是 settleEditorless");
});

test("settleEditorless：正文抖动 ⇒ 超时落 note 并返回末次读取（反例，不静默判稳）", async () => {
  const clock = fakeClock();
  const cu = fakeStateCu((i) =>
    settleAx({
      snapshotId: `J-${i}`,
      nodeLine:
        i % 2
          ? '- [5] AXStaticText = "打开一个目录作为 vault"'
          : '- [5] AXStaticText = "使用小贴士"',
    }),
  );
  const notes = [];
  const ax = await settleEditorless(cu, 0, { record: (r) => notes.push(r) }, {
    timeoutMs: 600,
    now: clock.now,
    sleepFn: clock.sleepFn,
  });
  assert.equal(notes.length, 1, `超时只落一条 note，实际：${JSON.stringify(notes)}`);
  assert.match(notes[0].text, /do: settle：界面（本步无编辑器节点）/, "note 应按 settle 动作的既有前缀落证据");
  assert.match(notes[0].text, /没有连续两次一致的 AX 快照正文/, "note 应说清比较的是快照正文");
  assert.match(notes[0].text, /在 600ms 内没有/, "note 的时长应取本次超时（自测放开的 timeoutMs），不写死 15s");
  assert.match(ax.text, /AX snapshot_id=J-1/, "超时兜底返回的是末次读取");
  assert.equal(cu.reads.length, 2, `首读 + 一拍复读（旧用例的 >=2 判的是机器速度，这里判采样节奏），实际读了 ${cu.reads.length} 次`);
  const elapsed = clock.sleeps.reduce((a, b) => a + b, 0);
  assert.ok(elapsed >= 600, `超时要等满预算再收口（虚拟耗时 ${elapsed}ms）`);
  assert.ok(elapsed <= 600 + clock.sleeps[0], `超时不得超出预算一个采样间隔（虚拟耗时 ${elapsed}ms）`);
});

test("settleEditorless：正文抖动 + 预算跨两个采样间隔 ⇒ 读满预算才收口（不与一拍混同）", async () => {
  // 区分度：上一条（600ms 预算 = 不足一拍）判不出「用预算收口」与「抖一次就放弃」。预算给到两拍时，
  // 误实现会在 700ms 就退出（只读 2 次），正确实现读到 1400ms（3 次）。
  const clock = fakeClock();
  const cu = fakeStateCu((i) => settleAx({ snapshotId: `D-${i}`, nodeLine: `- [5] AXStaticText = "第 ${i} 次读取"` }));
  const notes = [];
  await settleEditorless(cu, 0, { record: (r) => notes.push(r) }, {
    timeoutMs: SETTLE_SAMPLE_MS * 2,
    now: clock.now,
    sleepFn: clock.sleepFn,
  });
  assert.deepEqual(clock.sleeps, [SETTLE_SAMPLE_MS, SETTLE_SAMPLE_MS], "两拍都不跳步，间隔取共享常量");
  assert.equal(cu.reads.length, 3, `首读 + 两拍复读，实际读了 ${cu.reads.length} 次`);
  assert.equal(notes.length, 1, "抖动到预算耗尽仍要落 note");
});

test("settleEditorless：不注入 now/sleepFn ⇒ 走真实墙钟，预算已用完就返回首读（生产默认路径）", async () => {
  // 生产调用点不传注入（settleAction 直接调它），所以必须证明默认值真的在。预算 0 是**免费**的证明
  // 形态：`now` 若被误设成常量，循环条件永远成立、假 CU 的读上限会抛错；`sleepFn` 若被调用，读取次数
  // 会变成 2。真实采样一拍是 700ms，不在这里付——端到端付那一拍的是下面动作级用例。
  const cu = fakeStateCu((i) => settleAx({ snapshotId: `W-${i}` }));
  const notes = [];
  const ax = await settleEditorless(cu, 0, { record: (r) => notes.push(r) }, { timeoutMs: 0 });
  assert.equal(cu.reads.length, 1, "预算为 0：首读之后不再采样（默认 sleepFn 没被调用）");
  assert.equal(notes.length, 1, "兜底 note 仍要落（超时语义一字不变）");
  assert.match(notes[0].text, /在 0ms 内没有/, "note 的时长取本次预算（`/0ms/` 会误匹配 15000ms，锚住上下文）");
  assert.match(ax.text, /AX snapshot_id=W-0/, "兜底返回首读那份（= 最后一次读取）");
});

test("settle 与 settleEditorless：采样间隔是同一份常量（不在两处各写一个 700）", async () => {
  // 两条等待路径是同一份判据的两个入口；间隔各写一份时，改一处就漂（REVIEW.md「同一语义两处真源」条）。
  // settle() 的行为用例在 drive.test.mjs（编辑器门 / 正反例），这里只钉「两者取同一个值」。
  const settledClock = fakeClock();
  const settled = await settle(fakeStateCu((i) => settleAx({ snapshotId: `S-${i}`, editor: true })), 0, {
    timeoutMs: 5000,
    now: settledClock.now,
    sleepFn: settledClock.sleepFn,
  });
  assert.deepEqual(settledClock.sleeps, [SETTLE_SAMPLE_MS], "settle() 的采样间隔取共享常量");
  assert.ok(settled.textarea, "编辑器门成立才会返回（本用例构造的是有编辑器现场）");

  const editorlessClock = fakeClock();
  await settleEditorless(fakeStateCu((i) => settleAx({ snapshotId: `N-${i}` })), 0, { record: () => {} }, {
    now: editorlessClock.now,
    sleepFn: editorlessClock.sleepFn,
  });
  assert.deepEqual(editorlessClock.sleeps, [SETTLE_SAMPLE_MS], "settleEditorless() 的采样间隔取共享常量");
});

test("do: settle（动作级）：无编辑器终态 + 快照 id 每次变 ⇒ PASS 且证据里没有 settle 超时 note", async () => {
  // 接线验证：settleAction 先探一次 AX，没有 AXTextArea 就交 settleEditorless。场景侧看不出用的是
  // 哪条实现，因此用「证据里没有 `do: settle：` 开头的那条 note」+ PASS 判它真的复用了新口径。
  // 本用例是**生产默认路径**的唯一端到端覆盖（settleAction 不导出、注入通道到不了它）：真实墙钟 +
  // 一拍真实采样（约 700ms）。它不会因负载假红——预算是 15s，首读之后只等一拍；M786 修掉的是直接
  // 调 settleEditorless 的用例（那边预算只有 600ms，首读被拖过预算就假红）。
  const root = tmpRoot("settle-editorless-action");
  useTmpEnv(root);
  const cu = fakeStateCu((i) => settleAx({ snapshotId: `A-${i}` }));
  const ctx = stubCtx(root, { cu });
  const { status } = await runScenario(ctx, {
    id: "settle-editorless",
    item: 0,
    title: "无编辑器终态的 settle",
    file: path.join(root, "settle-editorless.md"),
    steps: [{ name: "等界面稳定", do: "settle" }],
  });
  assert.equal(status, "PASS", `settle 不应把稳定等待升级成 FAIL，实际：${JSON.stringify(ctx.evidence.records)}`);
  const notes = ctx.evidence.records.filter((r) => r.kind === "note").map((r) => r.text);
  assert.equal(
    notes.filter((t) => t.startsWith("do: settle：")).length,
    0,
    `稳定收敛时不得落 settle 超时 note：${JSON.stringify(notes)}`,
  );
  assert.ok(cu.reads.length >= 3, `probe 一次 + 比较两次，实际读了 ${cu.reads.length} 次`);
});

// ─────────────────────────────────────────────────────────────────────────────
// 编辑器文本的稳定读数（M864）
//
// 现场：148 真机 run2/run3/run5 的 `editor.unchangedSince` 假红——KimiCU 的 AX 长值偶发在
// UTF-8 字节边界截断（尾字/首字变 U+FFFD），下一拍又完整。`recordEditor` 与比较侧都只读一次，
// 一次残读就把「没变」判成「变了」。修法 = 连续两次干净读数一致才下结论；**耗尽即不可判定**
// （r1 P1-1：耗尽路径不得把最后一次残读/抖动值交给断言）。
// ─────────────────────────────────────────────────────────────────────────────

/** 只留一个 AXTextArea 的假快照：value 就是本拍的编辑器读数。 */
function editorDump(value, snapshotId) {
  return settleAx({
    snapshotId,
    nodeLine: `      - [9] AXTextArea = "${value}" @0,0 1100×700`,
  });
}

test("readStableEditor（M864）：一次残读不算结论，连续两次一致才返回稳定值", async () => {
  const seq = ["HNL-ALPHA 第��行", "HNL-ALPHA 第一行", "HNL-ALPHA 第一行"];
  let i = 0;
  const got = await readStableEditor(async () => ({ found: true, text: seq[Math.min(i++, seq.length - 1)] }), {
    gapMs: 0,
  });
  assert.equal(got.text, "HNL-ALPHA 第一行", "残读之后应取到连续两次一致的完整值");
  assert.equal(got.stable, true);
  assert.equal(i, 3, `残读→完整→完整 应读 3 次，实际 ${i} 次`);
});

test("readStableEditor（M864）：连续两拍同一份残读不算稳定，须读到完整值", async () => {
  // run6 真机现场：120ms 间隔的两次读取都返回同一份「第��行」——只比「两次一致」会把它
  // 当稳定值接受。U+FFFD 是残读的判别信号，残读不更新 prev、也不能成为结论。
  const clipped = "HNL-ALPHA 第��行";
  const full = "HNL-ALPHA 第一行";
  const seq = [clipped, clipped, full, full];
  let i = 0;
  const got = await readStableEditor(async () => ({ found: true, text: seq[Math.min(i++, seq.length - 1)] }), {
    gapMs: 0,
  });
  assert.equal(got.text, full, "两拍残读之后必须继续重读到完整值");
  assert.equal(got.stable, true);
  assert.equal(got.unclean, true, "过程里出现过残读，证据要能看出来");
  assert.equal(i, 4, `残读×2 → 完整×2 应读 4 次，实际 ${i} 次`);
});

test("readStableEditor mutant（M864）：attempts:1 遇残读 ⇒ 耗尽，不返回可断言的 text", async () => {
  let i = 0;
  const got = await readStableEditor(async () => {
    i += 1;
    return { found: true, text: "HNL-ALPHA 第��行" };
  }, { attempts: 1, gapMs: 0 });
  assert.equal(got.undecidable, true, "耗尽必须显式标不可判定");
  assert.equal(got.stable, false);
  assert.equal("text" in got, false, "耗尽不得返回 text——调用方只能走不可判定分支");
  assert.equal(got.lastSeen?.hasReplacement, true, "诊断信息要能看出残读");
  assert.equal(i, 1);
});

test("readStableEditor mutant（M864）：两拍同一份残读也不能当稳定值，耗尽即不可判定", async () => {
  let i = 0;
  const got = await readStableEditor(async () => {
    i += 1;
    return { found: true, text: "HNL-ALPHA 第��行" };
  }, { attempts: 2, gapMs: 0 });
  assert.equal(got.undecidable, true, "两拍一致但含 U+FFFD：仍不可判定（run6 现场）");
  assert.equal(got.stable, false);
  assert.equal("text" in got, false);
  assert.equal(got.unclean, true);
  assert.equal(i, 2);
});

test("recordEditor（M864）：读数耗尽 ⇒ InfraError，不写基线、不产生 PASS", async () => {
  const root = tmpRoot("editor-stable-exhausted-baseline");
  useTmpEnv(root);
  const clipped = editorDump("HNL-ALPHA 第��行。", "X");
  const cu = fakeStateCu(() => clipped, { maxReads: 20 });
  const ctx = stubCtx(root, { cu });
  await assert.rejects(
    runScenario(ctx, {
      id: "exhausted-baseline",
      item: 0,
      title: "耗尽",
      file: path.join(root, "exhausted-baseline.md"),
      steps: [{ name: "记基线", do: "recordEditor", as: "base" }],
    }),
    (e) => e instanceof InfraError,
    "读数耗尽必须按环境项（INVALID）报，不得写可信基线",
  );
  assert.equal(
    ctx.evidence.records.filter((r) => r.kind === "assert" && r.ok).length,
    0,
    `不得产生 PASS 记录：${JSON.stringify(ctx.evidence.records)}`,
  );
  assert.ok(
    ctx.evidence.records.some((r) => r.label === "[运行环境无效]"),
    `应落 INVALID 记录：${JSON.stringify(ctx.evidence.records)}`,
  );
});

test("editor.unchangedSince（M864）：比较侧读数耗尽 ⇒ InfraError，不判 PASS/FAIL", async () => {
  const root = tmpRoot("editor-stable-exhausted-compare");
  useTmpEnv(root);
  const full = "HNL-ALPHA 第一行。";
  const clipped = "HNL-ALPHA 第��行。";
  const seq = [
    editorDump(full, "A-1"),
    editorDump(full, "A-2"), // 基线两拍一致 ⇒ 稳定基线
    ...Array.from({ length: 8 }, (_, i) => editorDump(clipped, `C-${i}`)), // 比较侧持续残读
  ];
  const cu = fakeStateCu((i) => seq[Math.min(i, seq.length - 1)]);
  const ctx = stubCtx(root, { cu });
  await assert.rejects(
    runScenario(ctx, {
      id: "exhausted-compare",
      item: 0,
      title: "耗尽",
      file: path.join(root, "exhausted-compare.md"),
      steps: [
        { name: "记基线", do: "recordEditor", as: "base" },
        { name: "守卫", expect: [{ label: "编辑器未变", editor: { unchangedSince: "base" } }] },
      ],
    }),
    (e) => e instanceof InfraError,
    "比较侧读数耗尽必须不可判定，不得落 PASS/FAIL",
  );
  assert.equal(
    ctx.evidence.records.filter((r) => r.kind === "assert" && r.label === "编辑器未变").length,
    0,
    `不得给该断言落 PASS/FAIL：${JSON.stringify(ctx.evidence.records)}`,
  );
});

test("recordEditor + editor.unchangedSince（M864）：基线首读残读、随后完整 ⇒ 守卫 PASS（重读接线）", async () => {
  const root = tmpRoot("editor-stable-read");
  useTmpEnv(root);
  const full = "HNL-ALPHA 第一行。HNL-GAMMA 第三行，不动。";
  const clipped = "HNL-ALPHA 第��行。HNL-GAMMA 第三行，不动。";
  const seq = [
    editorDump(clipped, "B-1"), // 基线第 1 拍：残读
    editorDump(full, "B-2"), // 基线第 2 拍：完整
    editorDump(full, "B-3"), // 基线两拍一致 ⇒ 稳定基线
    editorDump(full, "G-1"), // 守卫第 1 拍
    editorDump(full, "G-2"), // 守卫两拍一致 ⇒ PASS
  ];
  const cu = fakeStateCu((i) => seq[Math.min(i, seq.length - 1)]);
  const { status, records } = await drive(
    root,
    {
      steps: [
        { name: "记基线", do: "recordEditor", as: "base" },
        { name: "守卫", expect: [{ label: "编辑器未变", editor: { unchangedSince: "base" } }] },
      ],
    },
    { cu },
  );
  assert.equal(status, "PASS", `残读基线应被重读纠正，实际：${JSON.stringify(records)}`);
  assert.ok(
    records.some((r) => r.ok && r.label === "编辑器未变" && /字节逐字节一致/.test(r.detail ?? "")),
    `守卫应以「逐字节一致」通过，实际：${JSON.stringify(records)}`,
  );
});


//
// 上游 KimiCU 0.6.8（2026-10-27 08:54 装、16:44 服务重启）改了两处 header：
//   ① mode=full 的窗口矩形从 `window_bounds:` 改名为 `captured_bounds:`（含义不变，仍是屏幕点）；
//   ② mode=ax 的窗口局部说明从 `screenshot:` 行尾（小写）搬到独立的 `coords:` 行，且全大写
//      `… are WINDOW-LOCAL POINTS …`。
// 套件两处解析停在老形态，于是把**正确的快照**判成「退化 / 口径不对」——5 个场景红而套件自身全绿
// （当时本文件的 fixture 也还是老 header，所以一条都没拦住）。112 是另一种形态：KimiCU 把树作用在
// 一扇 66×20 的辅助 `AXDialog` 上，主窗整棵被截掉。
//
// 这一节钉住四类不变量：
//   ① 窗口矩形两种键名都认，且只认 header 段（正文里的同形行不算）；
//   ② 口径按 `coords:` 行的语义判（大小写不敏感、两种口径互斥、缺该行即不可判定）；
//   ③ 几何换算与滚轮兜底的「读不到」必须是**响的**（不许静默返回 null 后跳过）；
//   ④ 多窗口时钉 `AXStandardWindow` 主窗并转发 `window_id`；主窗不可判定 = 环境错误。
// 下面两份 header 逐字取自当天的真机 dump（`2026-10-27/m747-split/...` 与 `2026-10-27-core-tier/...`），
// 只换掉了 pid / snapshot id，窗口尺寸与措辞未动。

const snapshotIdLine = (id) =>
  `AX snapshot_id=${id}. Pass this ID with index-based actions; it is separate from the screenshot_id and diff revision.`;

/** mode=ax 的窗口局部口径说明（当天 dump 的原文，一整行）。 */
const COORDS_WINDOW_LOCAL =
  "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels; they run LARGER than screenshot pixels by ~window_w/screenshot_w). Do NOT feed these to click/scroll/drag x,y — those still resolve as screenshot pixels against the most recent image observation's anchor (error if none). Use index-based actions, or re-observe with a screenshot (mode:\"full\"/\"image\") to get pixel coordinates";

/** `- windows: N` 目录 + 两条条目（112 的逐字形态）。 */
const WINDOW_DIR_DIALOG_PRIMARY = [
  "- windows: 2 (tree scoped to primary; others via window_id)",
  '  - [primary] window_id=11687 AXDialog "Window" @14,46 66×20',
  '  - [main] window_id=11677 AXStandardWindow "Lumir" @8,40 1200×800',
];

/** mode=full 的 header（0.6.8 起）：`captured_bounds:` + `screenshot: 2048×1365 px` + 截图像素口径。 */
function headerFull({ windowTitle = "Lumir" } = {}) {
  return [
    snapshotIdLine("00000000-0000-0000-0000-000000000000"),
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 2806",
    `- window_title: ${windowTitle}`,
    "- element_count: 197",
    "- is_electron: false",
    "- truncated: true [closed_menu]",
    "- captured_bounds: x=8 y=40 w=1200 h=800 (screen points)",
    "- screenshot: 2048×1365 px",
    "- coords: bbox `@x,y w×h` and click/scroll/drag x,y are screenshot pixels (origin = top-left of the screenshot)",
  ].join("\n");
}

/** mode=ax 的 header（0.6.8 起）：窗口矩形键名仍是 `window_bounds:`，口径在独立的 `coords:` 行。 */
function headerAx({ windowTitle = "Lumir", elementCount = 205 } = {}) {
  return [
    snapshotIdLine("11111111-1111-1111-1111-111111111111"),
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 68391",
    `- window_title: ${windowTitle}`,
    `- element_count: ${elementCount}`,
    "- is_electron: false",
    "- truncated: true [closed_menu]",
    "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
    "- screenshot: none — no image attached",
    COORDS_WINDOW_LOCAL,
  ].join("\n");
}

/** 主窗的树（mode=ax：bbox 是窗口局部点）。 */
const TREE_AX_MAIN = [
  "```text",
  '- [0] AXApplication "Lumir"',
  '  - [1] AXWindow "Lumir" @0,0 1200×800 actions=[AXRaise]',
  "    - [4] AXScrollArea @0,0 1200×800",
  '      - [5] AXWebArea (Lumir) URL: http://127.0.0.1:1430/',
  '        - [9] AXButton (notes) @300,600 120×24 actions=[AXPress]',
  '      - [166] AXTextArea = "# 文档正文" @220,300 900×600 actions=[AXPress]',
  "```",
].join("\n");

/** 112 那扇 66×20 的辅助窗口（只有一个窗口共享会话按钮）。 */
const TREE_AX_DIALOG = [
  "```text",
  '- [0] AXApplication "Lumir"',
  '  - [1] AXWindow "Window" @0,0 66×20 actions=[AXRaise]',
  "    - [2] AXButton (WindowSharingSessionButton) @-1,-1 68×22 actions=[AXPress]",
  "```",
].join("\n");

const AX_MAIN_DUMP = `${headerAx()}\n\n${TREE_AX_MAIN}`;
const FULL_DUMP = `${headerFull()}\n\n${TREE_AX_MAIN}`;
const AX_DIALOG_DUMP = `${[headerAx({ windowTitle: "Window", elementCount: 18 }), ...WINDOW_DIR_DIALOG_PRIMARY].join("\n")}\n\n${TREE_AX_DIALOG}`;

/** 同一份**物理现场**、只换截图密度的 mode=full dump（M762）：文本框（基准 `@220,300 900×600`）
 *  与窗口矩形（1200×800pt）不动，截图像素按比例缩放（bbox 取整——真实 dump 就是整数，而解析器
 *  也只认整数几何）。返回 `{ text, bbox }`：`bbox` 是该密度下文本框的截图像素框，供用例算期望落点。
 *  用途见 `clickEditor 的非 real 通道` 那条用例：它跑的是动作路径，不吃 `contentClickGeometry`
 *  的单元输入，因此要一份完整的 dump。 */
function clickEditorDump({ shot }) {
  const kx = shot.w / 2048;
  const ky = shot.h / 1365;
  const bbox = { x: Math.round(220 * kx), y: Math.round(300 * ky), w: Math.round(900 * kx), h: Math.round(600 * ky) };
  return {
    text: FULL_DUMP.replace("- screenshot: 2048×1365 px", `- screenshot: ${shot.w}×${shot.h} px`).replace(
      "@220,300 900×600",
      `@${bbox.x},${bbox.y} ${bbox.w}×${bbox.h}`,
    ),
    bbox,
  };
}

test("窗口矩形（M761）：captured_bounds（mode=full）与 window_bounds（mode=ax）都认，正文里的同形行不算", () => {
  const want = { x: 8, y: 40, w: 1200, h: 800 };
  assert.deepEqual(
    windowBounds(FULL_DUMP),
    want,
    "mode=full 的 captured_bounds 解析不出来——0.6.8 起就是这个名字（64/224/233 的根因）",
  );
  assert.deepEqual(windowBounds(AX_MAIN_DUMP), want, "mode=ax 的 window_bounds 仍要认（drag / doubleClick / hover 都靠它）");
  // 反例：删掉 header 那行、在正文（``` 围栏之内）放一行逐字同形的文本——它不得被当成窗口矩形，
  // 否则换算比例会跟着文档内容漂（这正是「只认 header 段」的那条判据）。
  const moveIntoBody = (dump, key) =>
    dump
      .replace(new RegExp(`^- ${key}:.*$`, "m"), "")
      .replace("```text\n", "```text\n- " + key + ": x=1 y=2 w=30 h=40 (screen points)\n");
  assert.equal(windowBounds(moveIntoBody(AX_MAIN_DUMP, "window_bounds")), null, "正文里的 `- window_bounds:` 不是 header");
  assert.equal(windowBounds(moveIntoBody(FULL_DUMP, "captured_bounds")), null, "正文里的 `- captured_bounds:` 不是 header");
});

test("坐标口径（M761）：按 coords: 行的语义判，大小写不敏感、两种口径互斥、缺行即不可判定", () => {
  assert.equal(
    coordsSpace(AX_MAIN_DUMP),
    "window-local",
    "mode=ax 的 coords: 行写的是全大写 WINDOW-LOCAL POINTS——判不出来就是把合格的 ax 快照拒成「口径不是它」（53/159 的现场）",
  );
  assert.equal(coordsSpace(FULL_DUMP), "screenshot-pixels", "mode=full 的 coords: 行自述截图像素");
  assert.equal(
    coordsSpace(AX_MAIN_DUMP),
    "window-local",
    "ax 那行里同时出现 `NOT screenshot pixels` 与 `those still resolve as screenshot pixels`，仍必须判成 window-local",
  );
  assert.equal(
    coordsSpace(AX_MAIN_DUMP.replace("WINDOW-LOCAL POINTS", "window-local points")),
    "window-local",
    "大小写不敏感：上游改成小写时判据不该翻面",
  );
  // 反向：只有「提到 window-local」而不是「are <口径>」的句子判不出来——判据不是子串匹配。
  assert.equal(
    coordsSpace(AX_MAIN_DUMP.replace(/are WINDOW-LOCAL POINTS/, "are 1:1 pixels; see window-local docs")),
    null,
    "不是 `are <口径>` 的措辞一律判不可判定（别把子串命中当口径）",
  );
  assert.equal(
    coordsSpace(AX_MAIN_DUMP.replace(/^- coords:.*$/m, "")),
    null,
    "没有 coords: 行 = 口径不可判定：返回 null 让调用方如实报错，不默认成任一种口径",
  );
});

test("窗口局部口径的读数（M761）：新 header 直接放行；截图像素口径与退化快照都如实报错", async () => {
  const cuReturning = (text) => ({ state: async () => ({ text, image: null }) });
  const ok = await readAxForScreenPoint(cuReturning(AX_MAIN_DUMP), 1, { retries: 1, label: "drag" });
  assert.equal(ok.text, AX_MAIN_DUMP, "新 header 的 ax 快照必须直接放行（53/159 的现场是把它拒成「口径不是它」）");

  await assert.rejects(
    readAxForScreenPoint(cuReturning(FULL_DUMP), 1, { retries: 1, label: "drag" }),
    (e) => /坐标口径/.test(e.message) && /screenshot-pixels/.test(e.message),
    "截图像素口径必须拒——两个坐标空间混用会让注入落到别处",
  );

  const degraded = "# Lumir App State\n\n- app: Lumir\n- pid: 1\n- element_count: 1\n";
  await assert.rejects(
    readAxForScreenPoint(cuReturning(degraded), 1, { retries: 1, label: "drag" }),
    (e) => /退化/.test(e.message),
    "退化快照（只剩菜单栏、没有窗口矩形）按退化报错，不拿菜单栏坐标去点",
  );
});

test("正文单击落点（M761 新 header / M762 点口径）：captured_bounds + 2048×1365 的换算用手算值钉住", () => {
  const bounds = windowBounds(FULL_DUMP);
  const shot = screenshotSize(FULL_DUMP);
  assert.deepEqual(shot, { w: 2048, h: 1365 }, "0.6.8 起截图长边是 2048（写死 1152 会让换算比例算错）");
  const g = contentClickGeometry({ textarea: { bbox: { x: 220, y: 300, w: 1500, h: 900 } }, bounds, shot });
  // 缺省落点 = 编辑器左缘（点）+ (40,6)pt。手算：220 ÷ 1.70667 = 128.906 → +8+40 = 176.906；
  // 300 ÷ 1.70625 = 175.824 → +40+6 = 221.824。
  assert.equal(g.point.x, 8 + 220 * (1200 / 2048) + 40, `x 换算错：${g.point.x}`);
  assert.equal(g.point.y, 40 + 300 * (800 / 1365) + 6, `y 换算错：${g.point.y}`);
  // 证据行的截图像素：bbox + 40pt×1.70667（往返换算带浮点零头，按 1e-9 比）。
  assert.ok(Math.abs(g.shotPoint.x - (220 + 40 * (2048 / 1200))) < 1e-9, `证据行 x 错：${g.shotPoint.x}`);
  assert.ok(Math.abs(g.shotPoint.y - (300 + 6 * (1365 / 800))) < 1e-9, `证据行 y 错：${g.shotPoint.y}`);
});

test("planNodeIntoView：窗口外的节点给出方向正确的滚轮计划，窗口内返回 null", () => {
  const bounds = { x: 8, y: 40, w: 1200, h: 800 };
  // 2026-11-27 真机 14-tabs 的现场：callout.md 的窗口局部 y=-1186.3（在视口上方）
  const above = planNodeIntoView({ bbox: { x: 16, y: -1186.3, w: 211, h: 25 }, bounds });
  assert.ok(above !== null, "视口上方的节点必须给出滚轮计划");
  assert.ok(above.dy > 0, `上滚（dy 正）才把上方的行带下来：${above.dy}`);
  assert.ok(Math.abs(above.dy) <= 20, `单次滚轮有上限：${above.dy}`);
  assert.ok(above.distance > 1160, `距离按剩余量算：${above.distance}`);
  assert.equal(above.point.x, bounds.x + 16 + 211 / 2, "滚轮点取目标横向中心（窗口点 → 屏幕点）");
  assert.equal(above.point.y, bounds.y + 120, "上方的滚动点落在窗口上部可滚区，不是标题栏");
  assert.ok(above.point.x > bounds.x && above.point.x < bounds.x + bounds.w);

  const below = planNodeIntoView({ bbox: { x: 16, y: 805, w: 211, h: 25 }, bounds });
  assert.ok(below !== null && below.dy < 0, `下方的节点要下滚（dy 负）：${below?.dy}`);
  assert.equal(below.point.y, bounds.y + bounds.h - 120, "下方的滚动点落在窗口下部可滚区");

  // 已完全在窗口内且中心在安全带内：不滚（negative control：判据不能恒真）
  assert.equal(planNodeIntoView({ bbox: { x: 16, y: 100, w: 211, h: 25 }, bounds }), null);
  // 只横向越界（纵向在窗口内）：不归本函数处理，返回 null，由调用方的窗口边界检查报错
  assert.equal(planNodeIntoView({ bbox: { x: -300, y: 100, w: 211, h: 25 }, bounds }), null);
  // 安全带边界（中心 = 44 / 773）本身算通过：点击点不在标题栏 / modeline 上
  assert.equal(planNodeIntoView({ bbox: { x: 16, y: 31.5, w: 211, h: 25 }, bounds }), null);
  assert.equal(planNodeIntoView({ bbox: { x: 16, y: 760.5, w: 211, h: 25 }, bounds }), null);
  // r4 现场（2026-11-27）：bbox 在窗口内但中心落在标题栏 / modeline 上——必须继续滚。
  // callout.md 被滚到 bbox y=-12..13（中心 0.5），点击落在标题栏、标签没开出来。
  const clippedTop = planNodeIntoView({ bbox: { x: 16, y: -12, w: 211, h: 25 }, bounds });
  assert.ok(clippedTop !== null && clippedTop.dy > 0, `被标题栏裁掉的行要继续上滚：${clippedTop?.dy}`);
  assert.ok(clippedTop.point.y >= bounds.y + 44, "滚轮点本身不得落在标题栏里");
  // plain.md 被滚到中心 786（modeline 775..800），点击落在 modeline。
  const clippedBottom = planNodeIntoView({ bbox: { x: 16, y: 774, w: 211, h: 25 }, bounds });
  assert.ok(clippedBottom !== null && clippedBottom.dy < 0, `被 modeline 压住的行要下滚：${clippedBottom?.dy}`);
  assert.ok(clippedBottom.point.y <= bounds.y + bounds.h - 27, "滚轮点本身不得落在 modeline 里");
  // 退化几何：不制造 NaN，交给调用方
  assert.equal(planNodeIntoView({ bbox: { x: 16, y: -10, w: 211, h: 25 }, bounds: { x: 0, y: 0, w: 10, h: 10 } }), null);
  // 远距离有单次上限（多次调用逐次收敛，不一次跳完）
  const far = planNodeIntoView({ bbox: { x: 16, y: -5000, w: 211, h: 25 }, bounds });
  assert.equal(Math.abs(far.dy), 20, `单次滚轮行数封顶：${far.dy}`);
  // 横向中心夹进窗口（目标本身横向越界时也不把滚轮点算到窗外）
  const clamped = planNodeIntoView({ bbox: { x: 5000, y: -10, w: 10, h: 5 }, bounds });
  assert.equal(clamped.point.x, bounds.x + bounds.w - 8, `滚轮点 x 必须夹进窗口：${clamped.point.x}`);
});

test("滚轮兜底（M761）：新 header 算得出落点；读不到几何 / 落点时给原因而不是 null（不静默跳过兜底）", () => {
  const node = { bbox: { x: 400, y: 500, w: 200, h: 100 } };
  const plan = planWheelFallback({ text: FULL_DUMP, node, dy: -5 });
  assert.equal(plan.dy, -5);
  assert.equal(plan.dx, 0);
  // 手算：节点中心 (500,550) 截图像素 → 500 × 1200/2048 + 8 = 300.96875；550 × 800/1365 + 40 ≈ 362.3443。
  assert.equal(plan.point.x, 300.96875, `x 换算错：${plan.point.x}`);
  assert.equal(plan.point.y, 362.34432234432234, `y 换算错：${plan.point.y}`);

  const byTarget = planWheelFallback({ text: FULL_DUMP, target: { x: 10, y: 20 }, dy: 3 });
  assert.equal(byTarget.point.x, 13.859375, "target 的 {x,y} 是截图像素（与 KimiCU 的 scroll 同空间）");
  assert.equal(byTarget.point.y, 51.72161172161172, `y 换算错：${byTarget.point.y}`);

  const noGeom = planWheelFallback({ text: FULL_DUMP.replace(/^- captured_bounds:.*$/m, ""), node, dy: -5 });
  assert.equal(noGeom.point, undefined, "几何读不到时不得给出落点");
  assert.match(
    noGeom.reason,
    /读不到窗口几何/,
    "必须说明「读不到几何」——静默返回 null 会让兜底消失，而证据里看不出它压根没跑",
  );

  assert.match(planWheelFallback({ text: FULL_DUMP, node, page: 1 }).reason, /page/, "page 形态不换算行数");
  assert.match(planWheelFallback({ text: FULL_DUMP, node }).reason, /dy \/ dx/, "没给位移量要说清");
  assert.match(
    planWheelFallback({ text: FULL_DUMP, target: {}, node: null, dy: 1 }).reason,
    /落点不可定位/,
    "既没有 {x,y} 也没有 bbox 时要说清落点不可定位",
  );
});

test("多窗口（M761，112 的现场）：readAx 钉 AXStandardWindow 主窗并转发 window_id，辅助 AXDialog 不得截断主树", async () => {
  assert.deepEqual(mainWindowPlan(AX_MAIN_DUMP), { pin: null }, "没有 windows 目录 = 单窗，不需要钉");
  assert.equal(
    mainWindowPlan(AX_DIALOG_DUMP).pin?.windowId,
    11677,
    "多窗口时选的是 [main] 的 AXStandardWindow（11677），不是 primary 的 AXDialog（11687）",
  );

  const calls = [];
  const cu = {
    state: async (pid, { mode, windowId } = {}) => {
      calls.push({ pid, mode, windowId });
      return { text: windowId === undefined ? AX_DIALOG_DUMP : AX_MAIN_DUMP, image: null };
    },
  };
  const ax = await readAx(cu, 7, { mode: "ax" });
  assert.deepEqual(
    calls,
    [
      { pid: 7, mode: "ax", windowId: undefined },
      { pid: 7, mode: "ax", windowId: 11677 },
    ],
    "第二次读取必须带 [main] 的 window_id（11677），且 mode 一并保留",
  );
  assert.equal(ax.text, AX_MAIN_DUMP, "返回的必须是主窗的树，不是辅助窗口那份");
  assert.ok(
    ax.nodes.some((n) => n.role === "AXButton" && n.label === "notes"),
    "主窗的按钮行必须读得到（112 判红的就是它不在树里）",
  );
  assert.ok(ax.textarea, "主窗的编辑器节点也要在（辅助窗口的树里没有 AXTextArea）");
});

test("多窗口反例（M761）：主窗不可判定 / window_id 没生效 / 标题对不上，一律报环境错误而不是返回辅助窗的树", async () => {
  const infra = (pattern) => (e) => e instanceof InfraError && pattern.test(e.message);

  // ① 多窗口目录里没有 AXStandardWindow（主窗整棵不在 KimiCU 的窗口表里）⇒ 环境错误，不退回 primary。
  const noStandard = [
    headerAx({ windowTitle: "Window", elementCount: 18 }),
    "- windows: 2 (tree scoped to primary; others via window_id)",
    '  - [primary] window_id=11687 AXDialog "Window" @14,46 66×20',
    '  - [main] window_id=11690 AXDialog "HUD" @100,100 200×80',
    "",
    TREE_AX_DIALOG,
  ].join("\n");
  assert.match(mainWindowPlan(noStandard).error, /没有 AXStandardWindow/, "纯辅助窗的窗口表判「主窗不可判定」");
  let reads = 0;
  await assert.rejects(
    readAx(
      {
        state: async () => {
          reads += 1;
          return { text: noStandard, image: null };
        },
      },
      7,
      { mode: "ax" },
    ),
    infra(/无法判定主窗口/),
    "多窗口但没有 AXStandardWindow ⇒ InfraError（不把辅助窗的 18 个节点当成界面）",
  );
  assert.equal(reads, 1, "不可判定时不得再发一次读数（也没有可用的 window_id）");

  // ② KimiCU 忽略了 window_id：重读后 `[primary]` 仍是那扇辅助窗（把标题改成 Lumir，隔离出这一条判据）。
  const ignored = AX_DIALOG_DUMP.replace("- window_title: Window", "- window_title: Lumir");
  await assert.rejects(
    readAx(
      {
        state: async (pid, { windowId } = {}) => ({ text: windowId === undefined ? AX_DIALOG_DUMP : ignored, image: null }),
      },
      7,
      { mode: "ax" },
    ),
    infra(/仍作用在窗口 11687/),
    "重读后树仍作用在别的窗口 ⇒ InfraError（读到的主窗树不可信）",
  );

  // ③ 钉窗生效但读到的不是那扇窗（window_title 与 windows 目录里的标题不符）。
  await assert.rejects(
    readAx(
      {
        state: async (pid, { windowId } = {}) => ({
          text: windowId === undefined ? AX_DIALOG_DUMP : AX_MAIN_DUMP.replace("- window_title: Lumir", "- window_title: Agent"),
          image: null,
        }),
      },
      7,
      { mode: "ax" },
    ),
    infra(/window_title/),
    "钉窗后标题对不上 ⇒ InfraError（钉窗未生效 / 两次读取之间换了窗）",
  );

  // ④ 树已经作用在主窗上（primary 就是那扇标准窗）⇒ 不多读一次。
  const alreadyMain = [
    headerAx({ windowTitle: "Lumir", elementCount: 205 }),
    "- windows: 2 (tree scoped to primary; others via window_id)",
    '  - [primary] window_id=11677 AXStandardWindow "Lumir" @8,40 1200×800',
    '  - [main] window_id=11687 AXDialog "Window" @14,46 66×20',
    "",
    TREE_AX_MAIN,
  ].join("\n");
  let alreadyReads = 0;
  const already = await readAx(
    {
      state: async () => {
        alreadyReads += 1;
        return { text: alreadyMain, image: null };
      },
    },
    7,
    { mode: "ax" },
  );
  assert.equal(alreadyReads, 1, "树已作用在主窗上时不得多读一次（多一次往返就是多一份 flake 面）");
  assert.equal(already.text, alreadyMain);

  // ⑤ 单窗（没有 windows 目录）⇒ 一次读取，不转发 window_id。
  const singleCalls = [];
  await readAx(
    {
      state: async (pid, args = {}) => {
        singleCalls.push(args);
        return { text: AX_MAIN_DUMP, image: null };
      },
    },
    7,
    { mode: "full" },
  );
  assert.deepEqual(singleCalls, [{ mode: "full" }], "单窗不该转发 window_id");
});

// ─────────────────────────────────────────────────────────────────────────────
// AX 多行 UI 文本的转义还原（M763）
//
// 上游 KimiCU 0.6.8 起换了 dump 的渲染口径：**一份 dump 仍是「一行一个元素」**，UI 文本里的
// 换行被写成两个字符 `\` + `n`。规则出自工具自身的说明（`get_app_state` 的 description，
// 逐字：`AX text is one element per line; a line break inside UI text is shown as the two
// characters \n.`），不是我们从样本上猜的。
//
// 现场（M762 的 117，证据 `.local/acceptance/2026-10-28-m762-calibration/`）：composer 的 value
// 从「真实换行、续行展开」变成 `"hnl-brk-aa\nhnl-brk-cd"`——同一份像素证据全绿、产品正常，
// 只有跨行 AX 判据判红（`ax: { has: '/…[\r\n]+…/' }` 在字面 `\n` 上命中 0 次）。
//
// **只解 `\n` 这一条**，理由是三份一手读数：
//   ① tab 没被转义（0.6.8 的 `title\t纯文本基线` 里 `\t` 是真 tab，与 0.6.8 之前的 dump 一致）；
//   ② 反斜杠与引号没被转义（0.6.8 之前的同类文本里它们原样出现，渲染层也没有反斜杠转义层的痕迹）；
//   ③ 上游说明只提换行。
// 于是这里绝不能顺手把 `\t` / `\"` / `\\` 也解掉：`\textbf{}`、`\times`、`\int_0^1` 这些 LaTeX
// 正文会因此被吃掉反斜杠（下面有必红反例）。编码本身**有损**——正文真的写着两个字符 `\n` 时
// 与换行不可区分，这是上游的损失，套件不猜（用测试把当前行为钉住，避免下一个人拿启发式「修」）。

/** 一份 0.6.8 形态的 dump：真实 header（`captured_bounds` + `coords: …screenshot pixels`）+ 节点行。 */
function m763Dump(nodeLines) {
  return [
    headerFull(),
    "",
    "```text",
    '- [0] AXApplication "Lumir"',
    '  - [1] AXWindow "Lumir" @0,0 2048×1365',
    ...nodeLines,
    "```",
  ].join("\n");
}

/** 逐字取自 `2026-10-28-m762-calibration/117-harness-composer-soft-break/ax/02-*.txt:115`。 */
const M763_COMPOSER_LINE =
  '            - [189] AXTextArea = "hnl-brk-aa\\nhnl-brk-cd" @1242,1170 790×82 actions=[AXPress] (focused)';

/** 逐字取自 `2026-10-28-m761-header-geometry/233-semantic-selection-release-snap/ax/02-*.txt:105`。 */
const M763_EDITOR_LINE =
  '- [170] AXTextArea = "语义选中验收\\n\\n**粗体词** 是本行的加粗短语，供双击摘录用。\\n\\n末尾段落：真机判据只走双击通道。" @577,258 1297×1065 actions=[AXPress] (focused)';

/** 逐字取自 `2026-10-27-m755/230c-restart-and-focus-scopes/ax/04-*.txt:111`（mermaid 源码作 help）。 */
const M763_HELP_LINE = '- [176] AXGroup actions=[AXPress] help="```mermaid\\ngraph TD;\\n  Start-->Stop;\\n```"';

test("AX 转义还原（M763）：0.6.8 的单行 + 字面 \\n 还原成真换行，结构字段一字不动", () => {
  const nodes = parseNodes(m763Dump([M763_COMPOSER_LINE]));
  const composer = nodes.find((n) => n.role === "AXTextArea");
  assert.ok(composer, "composer 节点应在树里");
  assert.equal(
    composer.value,
    "hnl-brk-aa\nhnl-brk-cd",
    "composer 的 value 必须是**真换行**——不还原时这里是字面 `\\n`，117 的跨行判据在它上面命中 0 次",
  );
  assert.equal(composer.title, composer.value, "title 与 value 同源（`= \"…\"` 形态），一并还原");
  // 结构字段必须仍从**未还原**的原文里取：还原若发生在抽取之前，bbox / actions 会被换行拆走。
  assert.deepEqual(composer.bbox, { x: 1242, y: 1170, w: 790, h: 82 });
  assert.deepEqual(composer.actions, ["AXPress"]);
  assert.equal(composer.focused, true, "`(focused)` 标记在行尾，不受还原影响");
  assert.match(composer.raw, /hnl-brk-aa\\nhnl-brk-cd/, "raw 保留原文（证据 dump 看的是原文，不做二次改写）");
  // 真实 header 照旧可读（还原不能漏到 header 段去）。
  assert.deepEqual(windowBounds(m763Dump([M763_COMPOSER_LINE])), { x: 8, y: 40, w: 1200, h: 800 });

  // 区分度（REVIEW.md「断言等价于子串」条）：按名字找节点时，跨行形态命中、同行拼接形态不命中。
  assert.ok(
    findNode(nodes, { role: "AXTextArea", name: "hnl-brk-aa\nhnl-brk-cd" }),
    "还原之后 `findNode` 的跨行正则应命中（117 同步后的判据形态就是它）",
  );
  assert.equal(
    findNode(nodes, { role: "AXTextArea", name: "hnl-brk-aahnl-brk-cd" }),
    null,
    "同一份树里「无换行的拼接形态」不得命中——否则跨行判据等价于子串匹配",
  );
});

test("AX 转义还原（M763）：编辑器 value 的空行（\\n\\n）还原成两行，`nodeName` 读到的是真文本", () => {
  const nodes = parseNodes(m763Dump([M763_EDITOR_LINE]));
  const editor = nodes.find((n) => n.role === "AXTextArea");
  const want = "语义选中验收\n\n**粗体词** 是本行的加粗短语，供双击摘录用。\n\n末尾段落：真机判据只走双击通道。";
  assert.equal(editor.value, want, "空行（连续两个 `\\n`）必须还原成两个真换行——`editor.has` 的跨段判据靠它");
  assert.equal(nodeName(editor), want, "nodeName 走 title/value，同样应是还原后的文本");
  // 反向：拿缺陷形态（同行拼接、没有换行痕迹）去匹配必须落空——判据对「有没有换行」有区分度。
  assert.equal(
    findNode(nodes, { role: "AXTextArea", name: "语义选中验收\\*\\*粗体词" }),
    null,
    "同行拼接的形态不得命中（否则跨行断言就是恒真）",
  );
});

test("AX 转义还原（M763）：help / label 里的多行 UI 文本同样还原（mermaid 与快捷键面板的真实 dump）", () => {
  // help：0.6.8 把整段 mermaid 源码压成一行（真实 dump，见 M763_HELP_LINE 的出处）。
  const [helpNode] = parseNodes(m763Dump([M763_HELP_LINE])).filter((n) => n.role === "AXGroup");
  assert.equal(
    helpNode.help,
    "```mermaid\ngraph TD;\n  Start-->Stop;\n```",
    "help 是 UI 文本、走同一套编码；不还原时 `target.help` 里带换行的定位串永远匹配不上",
  );
  // label：形态取自 0.6.6 的快捷键面板（`2026-10-26-runner-efficiency/236-keybindings-capture/ax/02-捕获等待态.txt:30`
  // 里它是真实续行），0.6.8 起同样压成一行 + 字面 `\n`。
  const [labelNode] = parseNodes(m763Dump(['- [31] AXStaticText (块滚动到开头 Home\\n上移一行 ↑ ⌃P)'])).filter(
    (n) => n.role === "AXStaticText",
  );
  assert.equal(labelNode.label, "块滚动到开头 Home\n上移一行 ↑ ⌃P", "label 也要还原（括号内的可访问名同样是 UI 文本）");
});

test("AX 转义还原（M763）反例：只有 `\\n` 是转义——`\\t` / LaTeX / 引号 / 行尾反斜杠一律原样保留", () => {
  const text = (value) => parseNodes(m763Dump([`- [7] AXStaticText = "${value}"`])).find((n) => n.index === 7).value;

  // ① tab 没被上游转义（0.6.8 的 `title\t纯文本基线` 里 `\t` 是真 tab）。把 `\t` 也解掉会吃掉
  //    LaTeX 命令名：`\textbf`、`\times`、`\tan` 全变成「制表符 + 残词」。
  const latex = "公式 \\int_0^1 x^2 与 \\textbf{粗} 与 \\times 与 \\alpha";
  assert.equal(text(latex), latex, "LaTeX 正文里的每一个反斜杠都必须原样留着（`\\t` 不是制表符）");
  assert.ok(!text(latex).includes("\t"), "反例：`\\textbf` 绝不能被解成制表符 + `extbf`");

  // ② 引号没被转义（反斜杠没有转义层，`\"` 就是「反斜杠 + 引号」这两个字符本身）。
  const quoted = '他说 \\"你好\\" 然后离开';
  assert.equal(text(quoted), quoted, "`\\\"` 必须原样保留（上游没有引号转义层）");

  // ③ 行尾 / 词间的孤立反斜杠（真实文本：git diff 的 `\\ No newline at end of file`）。
  const diff = "--- a/harness-note.md +++ b/harness-note.md +HNC-SHOULD-NOT-LAND 不应落盘 \\ No newline at end of file";
  assert.equal(text(diff), diff, "孤立反斜杠（后面是空格）不得被吞");

  // ④ 负向对照：真正的 `\n` 仍然要还原——上面三条反例不得把判据整体关掉。
  assert.equal(text("甲\\n乙"), "甲\n乙", "`\\n` 是唯一的转义：这条绿说明反例没有把功能一起关掉");

  // ⑤ 已知损失（上游编码有损，钉住行为，别拿启发式「修」）：正文真的写着两个字符 `\n` 时
  //    与换行不可区分，套件按上游语义还原（不猜、也不额外吞反斜杠）。
  assert.equal(
    text("文档里写着 换行符\\n就是这么写的"),
    "文档里写着 换行符\n就是这么写的",
    "字面 `\\n` 与换行不可区分：按上游语义还原（这是上游编码的损失，不是套件能补的）",
  );
});

test("AX 转义还原（M763）：0.6.8 之前的多行续行格式仍按原口径解析（真实换行 + 真实 tab）", () => {
  // 逐字取自 `2026-10-26-runner-efficiency/60-vault-switch-restore/ax/05-05-切回A.txt:204-215`：
  // 换行是真的换行、续行展开；同一个 tab 在同一位置仍是真 tab。两类格式必须同时活。
  const old = [
    '          - [291] AXTextArea = "title\t纯文本基线',
    "plain",
    "12 lines",
    "·",
    "Edited October 26",
    "",
    "纯文本基线",
    "",
    "第一行内容。",
    "",
    "第二行内容。",
    "M283 写盘段",
    '第三行内容。" @324,40 730×704 actions=[AXPress]',
  ].join("\n");
  const [node] = parseNodes(m763Dump([old])).filter((n) => n.role === "AXTextArea");
  assert.equal(
    node.value,
    "title\t纯文本基线\nplain\n12 lines\n·\nEdited October 26\n\n纯文本基线\n\n第一行内容。\n\n第二行内容。\nM283 写盘段\n第三行内容。",
    "旧格式（真实换行续行）必须原样解析：还原逻辑不能把续行合并出来的真换行再动一次",
  );
  assert.deepEqual(node.bbox, { x: 324, y: 40, w: 730, h: 704 }, "续行合并后 bbox 仍从末行取到");
});

test("AX 转义还原（M763）：117 的新判据形态（node 走解析值）在两种 dump 形态上各自翻面", async () => {
  // 117 的两条正向断言从 `ax.has`（匹配**原文**，因此绑死上游的换行表示法）改成 `node`
  // （匹配 `parseNodes` 的 value）。这条用例证明改判据之后仍然**有区分度**：
  //   0.6.8 的单行 + 字面 `\n`  ⇒ 还原成真换行 ⇒ present:true 绿、present:false 红；
  //   缺陷形态（同行拼接、根本没有换行）⇒ 两条翻面。
  const schemaAssert = (present) => ({
    steps: [
      {
        name: "composer 两段之间是否有换行",
        expect: [{ label: `跨行断言（present=${present}）`, node: { role: "AXTextArea", name: "hnl-brk-aa\nhnl-brk-cd", present } }],
      },
    ],
  });
  const cuFor = (line) => ({ state: async () => ({ text: m763Dump([line]), image: null }) });

  const root = tmpRoot("m763-node-assert");
  useTmpEnv(root);
  const twoLines = await drive(root, schemaAssert(true), { cu: cuFor(M763_COMPOSER_LINE) });
  assert.deepEqual(twoLines.records.map((r) => r.ok), [true], `转义形态应命中断言，实际 ${JSON.stringify(twoLines.records)}`);

  const twoLinesNegative = await drive(root, schemaAssert(false), { cu: cuFor(M763_COMPOSER_LINE) });
  assert.deepEqual(
    twoLinesNegative.records.map((r) => r.ok),
    [false],
    "同一份树里 present:false 必须红——否则这条判据对「有换行」没有区分度",
  );

  // 缺陷形态：⇧Enter 没落地，两串同行拼接（真机见过的 `hnl-brk-aahnl-brk-cd`）。
  // 搜索串在源码里写 `\\n` = 运行时「反斜杠 + n」两个字符（与 fixture 里的字面转义逐字相同）。
  const joined = M763_COMPOSER_LINE.replace("hnl-brk-aa\\nhnl-brk-cd", "hnl-brk-aahnl-brk-cd");
  assert.ok(joined.includes("hnl-brk-aahnl-brk-cd"), "fixture 自检：拼接形态确实替换成功");
  const defect = await drive(root, schemaAssert(true), { cu: cuFor(joined) });
  assert.deepEqual(
    defect.records.map((r) => r.ok),
    [false],
    "同行拼接的缺陷形态必须判红（这正是 117 要拦的那次 ⇧Enter 没落地）",
  );
  const defectNegative = await drive(root, schemaAssert(false), { cu: cuFor(joined) });
  assert.deepEqual(defectNegative.records.map((r) => r.ok), [true], "缺陷形态下 present:false 应绿");
});

// ─────────────────────────────────────────────────────────────────────────────
// cgevent chord 通道（M767）：⌃A / ⌘A / ⌃B 这类「必须由应用自己处理」的键走真键盘事件
//
// 背景（M766 探针，`.local/reports/ctrl-a-channel-oct28/README.md`）：KimiCU 0.6.8 的 press_key
// 在文本控件上把 ctrl+a / cmd+a 特判成 AX「全选」兼容路径（`used_backend: ax_select_all*`），
// **零键盘事件**——应用键位层命中不到 Ctrl-a，140 的 ⌃A 步因此变成「全选 + 覆写」。修法是换
// 注入通道，不是放宽断言。这一节钉住三件事：
//   ① 事件形态：键名 → keycode、修饰键 → CGEventFlags 的翻译（与 M766 的 tap 读数同口径）；
//   ② 错误路径：无权限 / 无回读行 / 键名不认识一律判红（InfraError），**不静默降级**回 press_key；
//   ③ 回归面：不写 channel 的 step 一个键都不走新通道（既有场景零变化）。
// 全节不 spawn swift、不投任何真实键盘事件（测试机前台可能是用户的窗口）。

test("cgevent chord 事件形态：⌃A / ⌘A / ⌃B 的 keycode+flags 与别名、多修饰键（M766 的 B1/D2 口径）", () => {
  // 真 ⌃A 在 M766 的事件流里是 `kc=0 flags=0x…40000`（0x40000 = maskControl）；keycode 0 = A 键。
  assert.deepEqual(parseChordSpec("ctrl+a"), { keycode: 0, flags: 0x00040000 }, "⌃A = keycode 0 + maskControl");
  assert.deepEqual(parseChordSpec("cmd+a"), { keycode: 0, flags: 0x00100000 }, "⌘A = keycode 0 + maskCommand");
  assert.deepEqual(parseChordSpec("ctrl+b"), { keycode: 11, flags: 0x00040000 }, "⌃B = keycode 11 + maskControl");
  // 别名与多修饰键：control/meta/option 与 ctrl/cmd/alt 等价；大小写不敏感。
  assert.deepEqual(parseChordSpec("control+a"), parseChordSpec("ctrl+a"));
  assert.deepEqual(parseChordSpec("meta+a"), parseChordSpec("cmd+a"));
  assert.deepEqual(parseChordSpec("CTRL+SHIFT+A"), { keycode: 0, flags: 0x00040000 | 0x00020000 });
  // 无修饰键也是合法规格（flags 0）——真键位事件，只是不带 modifier。
  assert.deepEqual(parseChordSpec("escape"), { keycode: 53, flags: 0 });
});

test("cgevent chord 字母键表覆盖 a–z，Alt+N 使用 maskAlternate", () => {
  const keycodes = {
    a: 0, b: 11, c: 8, d: 2, e: 14, f: 3, g: 5, h: 4, i: 34, j: 38, k: 40, l: 37, m: 46,
    n: 45, o: 31, p: 35, q: 12, r: 15, s: 1, t: 17, u: 32, v: 9, w: 13, x: 7, y: 16, z: 6,
  };
  for (const [letter, keycode] of Object.entries(keycodes)) {
    assert.deepEqual(parseChordSpec(`ctrl+${letter}`), { keycode, flags: 0x00040000 }, letter);
  }
  assert.deepEqual(parseChordSpec("alt+n"), { keycode: 45, flags: 0x00080000 });
});

test("cgevent chord 错误路径：未知主键 / 未知修饰键 / 空段都抛 StepError，且在 spawn 之前判掉", () => {
  const bad = [
    ["ctrl+f13", /主键「f13」不在真键盘通道的键表里/],
    ["hyper+a", /未知修饰键「hyper」/],
    ["ctrl+", /缺少主键/],
    ["+a", /空的修饰键段/],
    ["", /非空字符串/],
  ];
  for (const [spec, re] of bad) {
    assert.throws(() => parseChordSpec(spec), (e) => e instanceof StepError && re.test(e.message), `「${spec}」应判 StepError`);
  }
  // 键名不合法时**一次 swift 都不该起**：否则真机上会把「按原样盲发」当成通道失败。
  let spawned = 0;
  const run = () => {
    spawned++;
    return { ok: true, stdout: "key keycode=0 flags=0x40000", error: null, status: 0 };
  };
  assert.throws(() => injectChordCGEvent("ctrl+f13", { run }), StepError);
  assert.equal(spawned, 0, "规格不合法必须在 spawn 之前判红，不能先投再报");
});

test("cgevent chord 错误路径：无权限 / 无回读行 ⇒ InfraError（环境项），不静默降级回 press_key", () => {
  // 正常形态：参数是 keycode 与 flags 两个数值，脚本是同一份 cgevent-key.swift。
  const calls = [];
  const okRun = (args) => {
    calls.push(args);
    return { ok: true, stdout: "key keycode=0 flags=0x40000", error: null, status: 0 };
  };
  assert.equal(injectChordCGEvent("ctrl+a", { run: okRun }), "key keycode=0 flags=0x40000", "回读行原样返回（证据用）");
  assert.match(calls[0][0], /\/swift$/, "通道是 /usr/bin/swift");
  assert.match(calls[0][1], /cgevent-key\.swift$/, "翻译后的数值交给 cgevent-key.swift");
  assert.deepEqual(calls[0].slice(2), ["--key", "0", "262144"], "⌃A 的 argv 形态：--key 0 262144（0x40000）");
  injectChordCGEvent("cmd+a", { run: okRun });
  assert.deepEqual(calls[1].slice(2), ["--key", "0", "1048576"], "⌘A 的 argv 形态：maskCommand = 0x100000");
  injectChordCGEvent("ctrl+b", { run: okRun });
  assert.deepEqual(calls[2].slice(2), ["--key", "11", "262144"], "⌃B 的 argv 形态：keycode 11");

  // swift 退出 3 = 没有「辅助功能」投递权限（cgevent-key.swift 的判据）。整条通道不可用是环境项。
  assert.throws(
    () =>
      injectChordCGEvent("ctrl+a", {
        run: () => ({ ok: false, stdout: "", error: "没有「辅助功能」投递权限：CGPreflightPostEventAccess=false", status: 3 }),
      }),
    (e) =>
      e instanceof InfraError &&
      /swift 退出 3/.test(e.message) &&
      /辅助功能/.test(e.message) &&
      /不会回落到 KimiCU press_key/.test(e.message),
    "无权限必须抛 InfraError 并写明「不回落」——回落会把「通道没投递」洗成产品假红 / 断言假绿",
  );
  // swift 退出 5 = chord 投递后修饰位没有复位（M767 真机：只带 flags 的合成 chord 会把事件源
  // 修饰位留在 flags 上，后续普通按键被当成 ⌃ 组合）。这也是环境 / 通道项，逐条红。
  assert.throws(
    () =>
      injectChordCGEvent("ctrl+a", {
        run: () => ({ ok: false, stdout: "", error: "chord 投递后修饰位没有复位（残留：control）", status: 5 }),
      }),
    (e) => e instanceof InfraError && /swift 退出 5/.test(e.message) && /修饰位没有复位/.test(e.message),
    "修饰位残留必须抛 InfraError，不能当成「已投递」继续跑",
  );
  // 退出 0 但没有回读行 = 通道没真的跑完（脚本换了 / 静默 no-op），不能当成「已投递」。
  assert.throws(
    () => injectChordCGEvent("ctrl+a", { run: () => ({ ok: true, stdout: "", error: null, status: 0 }) }),
    (e) => e instanceof InfraError && /没有回读行/.test(e.message),
    "无回读行必须判红（REVIEW.md「读不到当成空」条的同族形态）",
  );
});

test("cgevent chord 回归面：不写 channel 的 step 全走驱动通道；写了 channel 只路由 chord 键", () => {
  // 既有场景的形态（140/145/154 等）——一个键都不该被新通道接走。
  const legacy = { do: "keys", keys: ["ctrl+a", "y", "ctrl+b", "cmd+a", "shift+return"] };
  for (const k of legacy.keys) assert.equal(keyChannel(legacy, k, "dsh"), "dsh", `未写 channel 时「${k}」必须走驱动通道`);
  // 140 的 ⌃A 步：⌃A 走真键盘事件，同一行紧随的普通字符仍走 KimiCU（探针 A1：普通字符没有全选兼容路径）。
  const chorded = { do: "keys", channel: "cgevent", keys: ["ctrl+a", "y"] };
  assert.equal(keyChannel(chorded, "ctrl+a"), "cgevent");
  assert.equal(keyChannel(chorded, "y", "dsh"), "dsh", "channel 只作用于 chord 键，普通字符不引入 keycode 的布局依赖");
  assert.equal(keyChannel(chorded, "escape", "dsh"), "dsh", "do: keys 列表里的命名键仍走驱动通道（100 的逐键分工不变）");
  assert.equal(keyChannel({ do: "key", channel: "cgevent", key: "escape" }, "escape"), "cgevent", "do: key 单数形态的命名键 opt-in 真键盘通道（M885 的 Esc 丢键实证）");
  // 可打印命名键（space / 标点）MUST NOT 被这条口子接走：它们是普通字符的另一种拼写，
  // 走 CGEvent 会引入物理 keycode 的布局依赖（K3 r3 P2-1）。
  for (const k of ["space", "minus", "comma", "period", "slash"]) {
    assert.equal(keyChannel({ do: "key", channel: "cgevent", key: k }, k, "dsh"), "dsh", `「${k}」是可打印命名键，必须仍走驱动通道`);
  }
  // 未知 channel 值在运行期也抛：真机跑批不重跑 checkScenario，静默退回 KimiCU 就是 M766 的假红/假绿形态。
  assert.throws(
    () => keyChannel({ do: "keys", channel: "kimicu", keys: ["ctrl+a"] }, "ctrl+a"),
    /不静默退回驱动 press_key/,
    "拼错的 channel 值必须在运行期判红",
  );
  // 驱动标签来自调用方（`CuClient.driverLabel`），不是硬编码：换驱动时证据与报错跟着变。
  assert.equal(keyChannel(legacy, "y", "probe-driver"), "probe-driver", "驱动标签必须由参数给，不得硬编码某个 harness 的名字");
  assert.equal(keyChannel(legacy, "y"), "driver", "缺省标签是中性的 driver（不是任何 harness 的专有名词）");
  assert.equal(KEY_CHANNELS.has("cgevent"), true);
});

test("channel: cgevent 的静态校验（M767）：合法形态零问题，四类静默失效形态判红", () => {
  const errs = (steps) => checkScenario({ id: "chord-check", item: 0, steps });
  // 140 的真实形态（含同行普通字符与 gapMs）必须零问题。
  assert.deepEqual(errs([{ name: "140 的 ⌃A 步", do: "keys", channel: "cgevent", keys: ["ctrl+a", "y"], gapMs: 150 }]), []);
  // 不写 channel 的既有形态同样零问题（零变化不是靠「顺手也校验一下」实现的）。
  assert.deepEqual(errs([{ name: "旧形态", do: "keys", keys: ["ctrl+a", "y"], gapMs: 150 }]), []);
  assert.ok(
    errs([{ name: "挂错动作", do: "type", text: "x", channel: "cgevent" }]).some((p) =>
      p.includes("channel 参数只属于 do=keys / do=key"),
    ),
    "channel 挂到别的动作上必须判红（没人读它 = 静默失效）",
  );
  assert.ok(
    errs([{ name: "值拼错", do: "keys", channel: "cgevent!", keys: ["ctrl+a"] }]).some((p) => p.includes('只支持 "cgevent"')),
    "channel 值拼错必须判红",
  );
  assert.ok(
    errs([{ name: "没有 chord", do: "keys", channel: "cgevent", keys: ["y", "z"] }]).some((p) => p.includes("没有 chord")),
    "写了 channel 却没有 chord 键必须判红（通道无事可做）",
  );
  assert.ok(
    errs([{ name: "主键不认识", do: "keys", channel: "cgevent", keys: ["ctrl+f13"] }]).some((p) =>
      p.includes("主键「f13」"),
    ),
    "主键不在键表里必须在 --check 判红（与运行期 parseChordSpec 同一份翻译）",
  );
  assert.ok(
    errs([{ name: "修饰键不认识", do: "keys", channel: "cgevent", keys: ["hyper+a"] }]).some((p) =>
      p.includes("未知修饰键「hyper」"),
    ),
    "修饰键不认识必须在 --check 判红",
  );
});

test("cgevent 命名键白名单：只放非打印控制键；space 与命名标点必须拒绝（K3 r3 P2-1）", () => {
  // 正例：非打印控制键（无字符语义、只有物理键码）放行到 cgevent。
  for (const k of [
    "escape", "esc", "tab", "return", "enter", "backspace", "delete", "forwarddelete",
    "left", "right", "up", "down", "home", "end", "pageup", "pagedown",
  ]) {
    assert.equal(isNamedKeySpec(k), true, `「${k}」是非打印控制键，应在白名单里`);
    assert.equal(keyChannel({ do: "key", channel: "cgevent", key: k }, k), "cgevent");
    assert.equal(channelSpecProblem({ do: "key", channel: "cgevent", key: k }), null);
  }
  // 反例：space 与命名标点是可打印字符的另一种拼写，MUST NOT 走 cgevent；单数 cgevent 形态
  // 必须判 problem（通道无事可做），而不是静默按原样投递物理 keycode。
  for (const k of [
    "space", "minus", "equal", "comma", "period", "slash", "semicolon", "quote",
    "backslash", "leftbracket", "rightbracket", "grave", "a", "Y", "0",
  ]) {
    assert.equal(isNamedKeySpec(k), false, `「${k}」有可打印语义，MUST NOT 进白名单`);
    assert.equal(keyChannel({ do: "key", channel: "cgevent", key: k }, k, "dsh"), "dsh");
    assert.ok(
      channelSpecProblem({ do: "key", channel: "cgevent", key: k })?.includes("不是 chord"),
      `「${k}」的单数 cgevent 形态必须判 problem，实际：${channelSpecProblem({ do: "key", channel: "cgevent", key: k })}`,
    );
  }
});

test("channel: cgevent 的 `do: key` 单数形态（M768）：117 / 150 的 ⌃A 步合法，四类写错判红", () => {
  const errs = (steps) => checkScenario({ id: "single-key-channel", item: 0, steps });
  // 117 / 150 的真实形态：单数 key + channel + 可选的 verify（150 的 ⌘V 步带 verify，本步不带）。
  assert.deepEqual(errs([{ name: "117 的 ⌃A 步", do: "key", key: "ctrl+a", channel: "cgevent" }]), []);
  assert.deepEqual(errs([{ name: "150 的 ⌃A 步", do: "key", key: "ctrl+a", channel: "cgevent" }]), []);
  // 不写 channel 的既有单数步零变化。
  assert.deepEqual(errs([{ name: "旧单数形态", do: "key", key: "ctrl+a" }]), []);
  assert.deepEqual(errs([{ name: "旧单数普通键", do: "key", key: "return" }]), []);
  // ① 值拼错 ② 单数步的键不是 chord（通道无事可做，运行期会静默退回 KimiCU）③ 主键不认识。
  assert.ok(
    errs([{ name: "值拼错", do: "key", key: "ctrl+a", channel: "cgevent!" }]).some((p) => p.includes('只支持 "cgevent"')),
    "单数步的 channel 值拼错必须判红",
  );
  assert.ok(
    errs([{ name: "无 chord / 命名键", do: "key", key: "y", channel: "cgevent" }]).some((p) =>
      p.includes("key「y」不是 chord"),
    ),
    "单数步写了 channel 但键既不是 chord 也不是命名键必须判红（与 keys 的「没有 chord」同一口径）",
  );
  // 命名键（escape / return / tab …）放行：它们是物理键码、没有字符语义；M885 的 Esc 步实证
  // KimiCU 的 press_key("escape") 会零事件，需要 opt-in 这条通道。
  assert.deepEqual(errs([{ name: "Esc 取消", do: "key", key: "escape", channel: "cgevent" }]), []);
  assert.ok(
    errs([{ name: "keys 列表命名键", do: "keys", channel: "cgevent", keys: ["escape", "y"] }]).some((p) =>
      p.includes("没有 chord"),
    ),
    "do: keys 列表里的命名键不放行（只有 chord 能路由；与 100 的既有逐键分工一致）",
  );
  assert.ok(
    errs([{ name: "主键不认识", do: "key", key: "ctrl+f13", channel: "cgevent" }]).some((p) =>
      p.includes("主键「f13」"),
    ),
    "单数步的主键不在键表里必须在 --check 判红",
  );
  // 单一真源：静态校验与运行期共用 `channelSpecProblem`——同一形态两处给出同一句话。
  assert.equal(channelSpecProblem({ do: "key", key: "ctrl+a", channel: "cgevent" }), null);
  assert.equal(channelSpecProblem({ do: "key", key: "escape", channel: "cgevent" }), null);
  assert.equal(channelSpecProblem({ do: "key", key: "return", channel: "cgevent" }), null);
  assert.match(channelSpecProblem({ do: "key", key: "y", channel: "cgevent" }), /不是 chord/);
  assert.match(channelSpecProblem({ do: "key", key: "ctrl+a", channel: "kimicu" }), /只支持 "cgevent"/);
  assert.match(channelSpecProblem({ do: "keys", channel: "cgevent", keys: ["y"] }), /没有 chord/);
});

test("`do: key` + channel 的运行期守卫（M768）：写错的形态在真机跑批里也判红，不静默退回 KimiCU", async () => {
  // 真机跑批不重跑 checkScenario：静态层挡过的形态必须在动作入口同样判红，且**先于任何注入 /
  // 抢前台**（stub ctx 里 cu 是空对象——若守卫晚一步，这里会先炸在 readAx / osascript 上，
  // 断言就测不到本该报的那句话）。
  const root = tmpRoot("single-key-channel-runtime");
  useTmpEnv(root);
  const bad = await drive(root, {
    steps: [
      { name: "单数步写了 channel 但键不是 chord / 命名键", do: "key", key: "y", channel: "cgevent" },
    ],
  });
  assert.equal(bad.status, "FAIL", "无 chord / 命名键的单数步必须判 FAIL（不静默退回 KimiCU）");
  assert.match(bad.records[0].label, /不是 chord/);
  assert.match(bad.records[0].detail ?? "", /不是 chord/);

  const typo = await drive(root, {
    steps: [{ name: "channel 值拼错", do: "key", key: "ctrl+a", channel: "kimicu" }],
  });
  assert.equal(typo.status, "FAIL");
  assert.match(typo.records[0].detail ?? "", /只支持 "cgevent"/);
});

test("modifier：左右 Command 的 down/up 必须同侧成对，末尾不得按住", () => {
  const errs = (steps) => checkScenario({ id: "modifier-check", item: 0, steps });
  const down = (side = "left") => ({ name: "按下", do: "modifier", side, phase: "down" });
  const up = (side = "left") => ({ name: "松开", do: "modifier", side, phase: "up" });
  assert.deepEqual(errs([down("left"), up("left"), down("right"), up("right")]), []);
  assert.match(errs([{ name: "侧错", do: "modifier", side: "middle", phase: "down" }]).join("\n"), /side 只支持/);
  assert.match(errs([{ name: "相错", do: "modifier", side: "left", phase: "hold" }]).join("\n"), /phase 只支持/);
  assert.match(errs([up()]).join("\n"), /没有配对的 down/);
  assert.match(errs([down(), down()]).join("\n"), /不能再次 down/);
  assert.match(errs([down("left"), up("right")]).join("\n"), /不同侧/);
  assert.match(errs([down("right")]).join("\n"), /末尾仍按住 Meta right/);
  assert.equal(modifierSpecProblem(down()), null);
  assert.equal(modifierTransitionProblem(up("left"), "left"), null);
});

test("modifier：释放成功才清状态；失败保留侧别供 finally 重试，空调用零注入", () => {
  const vars = {};
  assert.equal(releaseModifier(vars, () => { throw new Error("不应调用"); }), null);
  vars.__heldMetaSide = "right";
  assert.throws(() => releaseModifier(vars, () => { throw new Error("swift down"); }), /swift down/);
  assert.equal(vars.__heldMetaSide, "right", "失败时不能假装已松开");
  const calls = [];
  const out = releaseModifier(vars, (side, phase) => {
    calls.push([side, phase]);
    return "modifier keycode=54 phase=up";
  });
  assert.equal(out, "modifier keycode=54 phase=up");
  assert.deepEqual(calls, [["right", "up"]]);
  assert.equal(vars.__heldMetaSide, null);
});

test("modifier：down 已尝试但回执失败时，finally 仍必须尝试同侧 up 并保留 INVALID", async () => {
  const root = tmpRoot("modifier-down-lost-receipt");
  useTmpEnv(root);
  const calls = [];
  const injectModifierCGEvent = (side, phase) => {
    calls.push([side, phase]);
    if (phase === "down") throw new InfraError("模拟 down 已投递但回执缺失");
    return "modifier keycode=54 phase=up commandDown=false";
  };
  await assert.rejects(
    drive(root, {
      steps: [{ name: "右侧 down 后丢回执", do: "modifier", side: "right", phase: "down" }],
    }, { injectModifierCGEvent, readFrontmostPid: () => 0 }),
    (error) => error instanceof InfraError && /回执缺失/.test(error.message),
  );
  assert.deepEqual(calls, [["right", "down"], ["right", "up"]], "可能已投递的 down MUST 进入 finally 复位");
});

test("pointer：释放成功才清状态；失败保留落点供 finally 重试，空调用零注入", async () => {
  const vars = {};
  assert.equal(await releasePointer(vars, () => { throw new Error("不应调用"); }), null);
  vars.__heldPointer = { x: 10, y: 20 };
  await assert.rejects(releasePointer(vars, async () => { throw new Error("swift up"); }), /swift up/);
  assert.deepEqual(vars.__heldPointer, { x: 10, y: 20 }, "失败时不能假装已抬起");
  const calls = [];
  await releasePointer(vars, async (phase, point) => { calls.push([phase, point]); return "pointer-up"; });
  assert.deepEqual(calls, [["up", { x: 10, y: 20 }]]);
  assert.equal(vars.__heldPointer, null);
});

/** pointer 场景的合成快照：窗口矩形 + 截图尺寸 + 带 bbox 的编辑器 AXTextArea（contentClickGeometry 需要的三样）。 */
const POINTER_AX = [
  "# Lumir App State",
  "",
  "- app: Lumir",
  "- pid: 1",
  "- element_count: 3",
  "- captured_bounds: x=8 y=40 w=1200 h=800 (screen points)",
  "- screenshot: 1200×800 px",
  "- coords: bbox `@x,y w×h` and click/scroll/drag x,y are screenshot pixels (origin = top-left of the screenshot)",
  "",
  "```text",
  '- [0] AXApplication "Lumir"',
  '  - [1] AXWindow "Lumir" @0,0 1200×800',
  '    - [166] AXTextArea = "# 文档正文" (focused) @300,100 600×500',
  "```",
].join("\n");

/** 跑一个 pointer 场景：injectPointer 替身按 failOn 在指定 phase 抛错，返回调用序列与证据。 */
async function runPointerScenario(root, { steps, failOn = {}, injectModifierCGEvent } = {}) {
  useTmpEnv(root);
  const calls = [];
  const cu = { state: async () => ({ text: POINTER_AX, image: null }) };
  const injectPointer = async (phase, from, to) => {
    calls.push({ phase, from, to });
    if (failOn[phase]) throw failOn[phase];
    return `pointer-${phase}`;
  };
  const tryForeground = async () => ({ frontmost: true, frontPid: 0, method: "already-frontmost", attempts: [] });
  const ctx = stubCtx(root, { cu, injectPointer, tryForeground, injectModifierCGEvent, readFrontmostPid: () => 0 });
  try {
    const { status } = await runScenario(ctx, { id: "pointer-held", item: 0, title: "pointer 兜底", file: path.join(root, "pointer-held.md"), steps });
    return { status, calls, records: ctx.evidence.records };
  } catch (e) {
    return { rejected: e, calls, records: ctx.evidence.records };
  }
}
const pointerStep = (phase, extra = {}) => ({ name: `pointer ${phase}`, do: "pointer", phase, dx: 10, dy: 20, ...extra });

test("pointer：down → move，move 抛 InfraError ⇒ 场景收尾补发 up（落在 down 点），证据有复位行", async () => {
  const res = await runPointerScenario(tmpRoot("pointer-held-move-fail"), {
    steps: [pointerStep("down"), pointerStep("move", { toDx: 90, toDy: 20 }), pointerStep("up")],
    failOn: { move: new InfraError("模拟 move 注入失败") },
  });
  assert.ok(res.rejected instanceof InfraError && /move 注入失败/.test(res.rejected.message), "原 InfraError 照常上抛");
  assert.deepEqual(res.calls.map((c) => c.phase), ["down", "move", "up"], "move 失败后 finally 必须补发 up（场景自己的 up 步已被跳过）");
  assert.deepEqual(res.calls[2].from, res.calls[0].from, "补发的 up 落在 down 的点");
  assert.ok(res.records.some((r) => r.kind === "note" && /场景收尾复位左键/.test(r.text)), "证据要有左键复位行");
});

test("pointer：down 本身抛错（回执丢失）⇒ 仍补发 up；正常 down → up 不重复抬起", async () => {
  const lost = await runPointerScenario(tmpRoot("pointer-held-down-lost"), {
    steps: [pointerStep("down")],
    failOn: { down: new InfraError("模拟 down 已投递但回执缺失") },
  });
  assert.ok(lost.rejected instanceof InfraError && /回执缺失/.test(lost.rejected.message));
  assert.deepEqual(lost.calls.map((c) => c.phase), ["down", "up"], "可能已投递的 down MUST 进入 finally 复位（记账在 inject 之前）");
  const clean = await runPointerScenario(tmpRoot("pointer-held-clean"), {
    steps: [pointerStep("down"), pointerStep("up")],
  });
  assert.equal(clean.status, "PASS");
  assert.deepEqual(clean.calls.map((c) => c.phase), ["down", "up"], "正常 up 后 finally 不再补抬");
});

test("复位链：左键补抬失败不跳过 Command 复位；末尾合并抛一个 InfraError 并以原 InfraError 为 cause", async () => {
  const modCalls = [];
  const res = await runPointerScenario(tmpRoot("reset-chain"), {
    steps: [
      { name: "按住 Command", do: "modifier", side: "left", phase: "down" },
      pointerStep("down"),
      pointerStep("move", { toDx: 90, toDy: 20 }),
    ],
    failOn: { move: new InfraError("模拟 move 注入失败"), up: new Error("swift up 失败") },
    injectModifierCGEvent: (side, phase) => { modCalls.push([side, phase]); return `modifier phase=${phase}`; },
  });
  assert.ok(res.rejected instanceof InfraError);
  assert.match(res.rejected.message, /左键在场景收尾仍未抬起：swift up 失败/);
  assert.deepEqual(modCalls, [["left", "down"], ["left", "up"]], "左键复位失败后 Command 仍被复位");
  assert.ok(res.rejected.cause instanceof InfraError && /move 注入失败/.test(res.rejected.cause.message), "原 InfraError 作为 cause 保留");
});

test("infraNoticeLines：有 cause 时多打一行「原因：…」，无 cause 只有主消息", () => {
  const plain = infraNoticeLines(new InfraError("单独的错"));
  assert.equal(plain.length, 1);
  assert.match(plain[0], /运行环境无效.*单独的错/);
  const merged = infraNoticeLines(new InfraError("左键在场景收尾仍未抬起：swift up 失败", { cause: new InfraError("原始 move 失败") }));
  assert.equal(merged.length, 2);
  assert.match(merged[1], /^\s+原因：原始 move 失败$/);
});

// ── `$runTag`（M752）：跨运行唯一的占位符 ────────────────────────────────────
//
// 现场：场景 170 的 cron 任务 `id` **就是系统通知标题**。id 固定时，**上一次运行**留在通知
// 中心里的同标题通知会满足 `waitForNotification` 的新鲜度基线，被当成这次投递的横幅（随后
// 「等 `cron_notified` 落盘」必然超时）。三条判据：同次恒定、跨次不重复、占位符在 `config:`
// 与 `steps:` 上替换成同一个值。

test("runTag：同一次运行内恒定，且符合 cron 任务 id 的口径（非空、无空白）", () => {
  const first = runTag();
  assert.equal(runTag(), first, "同一进程内必须恒定：config: 与 steps: 靠它拿到同一个值");
  assert.equal(first.trim(), first, "不得带首尾空白");
  assert.match(first, /^[a-z0-9]+$/i, "只含字母数字（无空白 / 无 `/`）：可直接做 cron 任务的 id");
});

test("runTag：跨运行不重复（新进程拿到不同的记号）", () => {
  const moduleUrl = new URL("./execute.mjs", import.meta.url).href;
  const script = `import(${JSON.stringify(moduleUrl)}).then((m) => process.stdout.write(m.runTag()));`;
  const other = execFileSync(process.execPath, ["-e", script], { encoding: "utf8" });
  assert.match(other, /^[a-z0-9]+$/i, `新进程的记号口径应与本次一致，实际：${JSON.stringify(other)}`);
  assert.notEqual(other, runTag(), "跨运行必须不同：否则上一次运行的通知会满足新鲜度基线");
});

test("$runTag 占位符：config 的 cron 任务 id 与 steps 的字段拿到同一个值，且不残留字面量", async () => {
  const root = tmpRoot("runtag-substitute");
  const file = path.join(root, "runtag.md");
  fs.writeFileSync(
    file,
    [
      '---\nid: "runtag"',
      "item: 0",
      "title: 占位符替换",
      "config:",
      "  cron:",
      "    tasks:",
      '      - id: "acc-$runTag"',
      '        vault: "$vault"',
      '        at: "$nextMinute"',
      '        prompt: "占位符替换自测"',
      "steps:",
      "  - name: 一步",
      "    do: waitFor",
      "    waitFor:",
      '      has: ["acc-$runTag"]',
      "    title: acc-$runTag",
      "---",
      "",
    ].join("\n"),
  );
  const scenario = await loadScenario(file);
  const expected = runTag();
  assert.equal(scenario.config.cron.tasks[0].id, `acc-${expected}`, "config: 块必须替换");
  assert.equal(scenario.steps[0].title, `acc-${expected}`, "steps 的字段必须替换成同一个值");
  assert.deepEqual(scenario.steps[0].waitFor.has, [`acc-${expected}`], "嵌套数组里的占位符同样要替换");
  assert.equal(
    JSON.stringify(scenario).includes("$runTag"),
    false,
    "整个 front-matter 不得残留占位符字面量",
  );
});

// ── `clickNotification` 的失效索引重试（M752） ───────────────────────────────
//
// 现场：横幅读到的 AX index 在按下时已失效（堆叠组重排），KimiCU **拒发**并说明「动作未发送」。
// 这类失败重读再点即可；判据必须只认「未发送动作」那一族——**只报索引不匹配**的错误可能已经
// 生效，重试会变成两次点击。

const STALE_INDEX_ERROR =
  "click 失败：error: AX target index 6 no longer matches its observed AX path — " +
  "call get_app_state with AX text again before using this index; no action was sent";

test("isStaleIndexError：只认「索引失效 + 动作未发送」，其余一律不重试", () => {
  assert.equal(isStaleIndexError(new Error(STALE_INDEX_ERROR)), true, "现场原文必须判真（可重试）");
  assert.equal(
    isStaleIndexError(new Error("click 失败：error: AX target index 6 no longer matches its observed AX path")),
    false,
    "缺「动作未发送」证据时不得重试：它可能已经生效，重试就是两次点击",
  );
  assert.equal(
    isStaleIndexError(new Error("click 失败：error: position out of bounds")),
    false,
    "坐标类错误与快照无关，重试无意义",
  );
});

// 2026-12-20 macOS 27.3 场景 171 现场原文：读到 stacked 条目到按下之间元素失效。
const INVALID_ELEMENT_ERROR = "click 失败：error: AXUIElementPerformAction(`AXPress`) returned -25202 (available: )";

test("isInvalidElementError：只认 AXPress 的 -25202（元素失效、动作未执行），其它 AX 码不重试", () => {
  assert.equal(isInvalidElementError(new Error(INVALID_ELEMENT_ERROR)), true);
  assert.equal(isRetryableNotificationClickError(new Error(INVALID_ELEMENT_ERROR)), true);
  assert.equal(isRetryableNotificationClickError(new Error(STALE_INDEX_ERROR)), true);
  assert.equal(
    isRetryableNotificationClickError(new Error("click 失败：error: AXUIElementPerformAction(`AXPress`) returned -25205")),
    false,
    "-25205（不支持该动作）不是「元素失效」，重试无意义",
  );
  assert.equal(isInvalidElementError(new Error("returned -252020")), false, "码要整词匹配");
});

test("pickMenuBarClock：macOS 27.3 MenuBarAgent 的真实 extras 片段里认出 Clock，不误认 Control Center", () => {
  // 2026-12-20 只读探查原文（KimiCU get_app_state，MenuBarAgent pid 1112），截取 Menu Extras 段。
  const text = [
    "- [1] AXMenuBar (Menu Extras) (disabled)",
    "  - [11] AXMenuBarItem (Wi‑Fi, connected, 3 bars) @1270,6 22×22 actions=[AXPress, Remove from Menu Bar]",
    "  - [13] AXMenuBarItem (Battery) @1308,6 26×22 actions=[AXPress, Remove from Menu Bar]",
    "  - [15] AXMenuBarItem (Control Center) @1382,6 26×22 actions=[AXPress]",
    "  - [17] AXMenuBarItem (Clock) @1424,6 68×22 actions=[AXPress]",
  ].join("\n");
  const node = pickMenuBarClock(parseNodes(text));
  assert.equal(node?.index, 17);
  assert.equal(pickMenuBarClock(parseNodes("- [0] AXApplication \"Control Center\"")), null, "27.3 的 ControlCenter 只剩 AXApplication");
});

test("manualClickConfig：未开启为 null；开启后缺省标记带 runner pid、带缺省超时；非法超时报错", () => {
  assert.equal(manualClickConfig({}), null);
  assert.deepEqual(manualClickConfig({ LUMIR_ACCEPTANCE_MANUAL_CLICK: "1" }, { pid: 4242 }), {
    marker: "/tmp/lumir-acceptance-manual-click-4242.done",
    timeoutMs: 180000,
  });
  assert.equal(
    manualClickConfig({ LUMIR_ACCEPTANCE_MANUAL_CLICK: "1" }).marker,
    `/tmp/lumir-acceptance-manual-click-${process.pid}.done`,
    "缺省取本 runner 的 pid：并行 / 残留跑批的标记不会被认成本次",
  );
  assert.equal(
    manualClickConfig({ LUMIR_ACCEPTANCE_MANUAL_CLICK: "1", LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER: "/tmp/m" }).marker,
    "/tmp/m",
  );
  assert.throws(() => manualClickConfig({ LUMIR_ACCEPTANCE_MANUAL_CLICK: "1", LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS: "abc" }));
});

test("waitManualClick：since 每次进入重取（缺省宽限 3s）：前次超时后的迟到标记不认；提示前几秒内的 touch 仍认；用掉即删", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manual-click-"));
  const marker = path.join(dir, "done");
  const evidence = { record: () => {} };
  const printed = [];
  const setAge = (ms) => {
    const t = new Date(Date.now() - ms);
    fs.utimesSync(marker, t, t);
  };
  assert.equal(MANUAL_CLICK_GRACE_MS, 3000);
  // 前一次等待超时之后才迟到的 touch：比本次进入早 10s ⇒ 不认、被删，本次照常超时。
  fs.writeFileSync(marker, "late");
  setAge(10_000);
  await assert.rejects(
    waitManualClick({ title: "acc-x", body: "到点", marker, timeoutMs: 600, evidence, print: (s) => printed.push(s) }),
    (e) => e instanceof InfraError,
    "前次超时后的迟到标记不得被下一次当成确认",
  );
  assert.equal(fs.existsSync(marker), false, "迟到标记被清掉");
  assert.match(printed.join(""), /acc-x[\s\S]*到点[\s\S]*touch /);
  // 提示打印前 1s 就 touch（宽限内）：立即认作本次确认。
  fs.writeFileSync(marker, "");
  setAge(1_000);
  const t0 = Date.now();
  await waitManualClick({ title: "acc-x", body: "到点", marker, timeoutMs: 5000, evidence, print: () => {} });
  assert.ok(Date.now() - t0 < 400, "提示前几秒内的 touch 不得被吞掉");
  assert.equal(fs.existsSync(marker), false, "用掉即删");
  // 提示之后才出现的标记照样认。
  setTimeout(() => fs.writeFileSync(marker, ""), 300);
  await waitManualClick({ title: "acc-x", body: "到点", marker, timeoutMs: 5000, evidence, print: () => {} });
  assert.equal(fs.existsSync(marker), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("transientAxObserved：短暂 UI 命中判据（出现过判真、从未出现判假、正则同口径）", () => {
  const seen = '- [3] AXStaticText = "这条提醒对应的任务已删除"';
  assert.equal(transientAxObserved([seen], "这条提醒对应的任务已删除"), true);
  assert.equal(transientAxObserved([], "这条提醒对应的任务已删除"), false);
  assert.equal(transientAxObserved(undefined, "这条提醒对应的任务已删除"), false);
  assert.equal(transientAxObserved(['- [3] AXStaticText = "别的提示"'], "这条提醒对应的任务已删除"), false);
  assert.equal(transientAxObserved([seen], "/任务已删除/"), true, "正则形态同口径");
  assert.equal(transientAxObserved([seen], "/未出现/"), false);
});

test("manualTransientSampler：只在发现新 pid 时采样缓存，读取失败静默跳过", async () => {
  const dump = (line) =>
    [
      "# Lumir App State",
      "- app: Lumir",
      "- pid: 9",
      "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
      "- screenshot: none",
      "- coords: bbox @x,y w×h are WINDOW-LOCAL POINTS",
      '- [0] AXApplication "Lumir"',
      '  - [1] AXWindow "Lumir" @0,0 1200×800',
      '    - [2] AXWebArea (Lumir)',
      '      - [3] AXStaticText = "' + line + '"',
    ].join("\n");
  const samples = [];
  const readPids = [];
  const cu = { state: async (pid) => { readPids.push(pid); return { text: dump("这条提醒对应的任务已删除"), image: null }; } };
  let currentPid = null;
  const sampler = manualTransientSampler({ cu, samples, findPid: () => currentPid, entry: "/app", previousPid: 111 });
  await sampler();
  assert.equal(samples.length, 0, "尚未拉起新实例：不采样");
  currentPid = 111;
  await sampler();
  assert.equal(samples.length, 0, "仍是旧实例 pid：不采样");
  currentPid = 999;
  await sampler();
  assert.equal(samples.length, 1, "新实例：采样一次并缓存正文");
  assert.match(samples[0], /这条提醒对应的任务已删除/);
  assert.deepEqual(readPids, [999]);
  const boom = manualTransientSampler({ cu: { state: async () => { throw new Error("读不到"); } }, samples, findPid: () => 888, entry: "/app", previousPid: 111 });
  await boom();
  assert.equal(samples.length, 1, "读取失败不得抛、不得增缓存");
});

test("defaultManualTransientSample：无 bundle 返回 null（不采样）", () => {
  assert.equal(defaultManualTransientSample({ cu: {}, samples: [], previousPid: 1 }), null);
});

test("人工点击短暂 UI：提示在确认前出现并消失 ⇒ ax.has 判 PASS；从未出现 ⇒ 仍 FAIL", async () => {
  const dump = (line) =>
    [
      "# Lumir App State",
      "- app: Lumir",
      "- pid: 0",
      "- window_bounds: x=8 y=40 w=1200 h=800 (screen points)",
      "- screenshot: none",
      "- coords: bbox @x,y w×h are WINDOW-LOCAL POINTS",
      '- [0] AXApplication "Lumir"',
      '  - [1] AXWindow "Lumir" @0,0 1200×800',
      '    - [2] AXWebArea (Lumir)',
      '      - [3] AXStaticText = "' + line + '"',
    ].join("\n");
  const TOAST = "这条提醒对应的任务已删除";
  const liveText = dump("普通界面");
  const scenario = {
    steps: [
      {
        name: "人工点击",
        do: "clickNotification",
        title: "acc-transient",
        body: "到点",
        expect: [{ label: "短暂提示曾在等待窗口出现", ax: { has: TOAST } }],
      },
    ],
  };
  const prev = {
    manual: process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK,
    marker: process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER,
    timeout: process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS,
  };
  const restore = () => {
    if (prev.manual === undefined) delete process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK;
    else process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK = prev.manual;
    if (prev.marker === undefined) delete process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER;
    else process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER = prev.marker;
    if (prev.timeout === undefined) delete process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS;
    else process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS = prev.timeout;
  };
  process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK = "1";
  process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS = "3000";
  try {
    const appearedDir = tmpRoot("transient-appeared");
    useTmpEnv(appearedDir);
    process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER = path.join(appearedDir, "done");
    setTimeout(() => fs.writeFileSync(path.join(appearedDir, "done"), ""), 30);
    const appeared = await drive(appearedDir, scenario, {
      cu: { state: async () => ({ text: liveText, image: null }) },
      manualTransientSample: ({ samples }) => async () => { samples.push(dump(TOAST)); },
    });
    assert.equal(appeared.status, "PASS", "出现又消失应当判 PASS");
    assert.ok(appeared.records.some((r) => r.label.includes("短暂提示") && r.ok === true), "采样兜底命中的那条断言应 PASS");

    const neverDir = tmpRoot("transient-never");
    useTmpEnv(neverDir);
    process.env.LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER = path.join(neverDir, "done");
    setTimeout(() => fs.writeFileSync(path.join(neverDir, "done"), ""), 30);
    const never = await drive(neverDir, scenario, {
      cu: { state: async () => ({ text: liveText, image: null }) },
      manualTransientSample: ({ samples }) => async () => { samples.push(dump("别的提示")); },
    });
    assert.equal(never.status, "FAIL", "从未出现仍应判 FAIL");
    assert.ok(never.records.some((r) => r.label.includes("短暂提示") && r.ok === false), "该断言应当 FAIL");
  } finally {
    restore();
  }
});

test("do: clickNotification（动作级）：索引失效被拒发后重读再点一次，证据留痕", async (t) => {
  try {
    execFileSync("/usr/bin/pgrep", ["-x", "NotificationCenter"], { encoding: "utf8" });
  } catch {
    t.skip("NotificationCenter 不在场（无桌面环境）：本用例只验动作接线，跳过");
    return;
  }
  const root = tmpRoot("notify-click-retry");
  useTmpEnv(root);
  const entry = "- [6] AXGroup (Lumir, acc-cron-click-tag, 到点, stacked) actions=[AXPress, Show Details, Clear All]";
  const tree = ["# Notification Center App State", "```text", '- [0] AXApplication "Notification Center"', entry, "```"].join("\n");
  let clicks = 0;
  const ctx = stubCtx(root);
  ctx.cu = {
    state: async () => ({ text: tree, image: null }),
    click: async () => {
      clicks += 1;
      if (clicks === 1) throw new Error(STALE_INDEX_ERROR);
      return { json: { ok: true }, text: "ok" };
    },
  };
  const ok = await runScenario(ctx, {
    id: "notify-click-retry",
    item: 0,
    title: "点击重试",
    file: path.join(root, "notify-click-retry.md"),
    steps: [{ name: "点通知", do: "clickNotification", title: "acc-cron-click-tag", body: "到点" }],
  });
  assert.equal(ok.status, "PASS", `拒发后重读再点应 PASS，实际：${JSON.stringify(ctx.evidence.records)}`);
  assert.equal(clicks, 2, "第一次拒发（未发送动作）后必须重读再点一次");
  const notes = ctx.evidence.records.filter((r) => r.kind === "note").map((r) => r.text).join("\n");
  assert.match(notes, /索引已失效.*重读通知中心后重试/, `证据里要留痕重试原因，实际：${notes}`);
});

test("do: clickNotification（动作级）：非「未发送动作」的错误不重试，直接判 FAIL", async (t) => {
  try {
    execFileSync("/usr/bin/pgrep", ["-x", "NotificationCenter"], { encoding: "utf8" });
  } catch {
    t.skip("NotificationCenter 不在场（无桌面环境）：本用例只验动作接线，跳过");
    return;
  }
  const root = tmpRoot("notify-click-hardfail");
  useTmpEnv(root);
  const entry = "- [6] AXGroup (Lumir, acc-cron-click-tag, 到点, stacked) actions=[AXPress, Show Details, Clear All]";
  const tree = ["# Notification Center App State", "```text", '- [0] AXApplication "Notification Center"', entry, "```"].join("\n");
  let clicks = 0;
  const ctx = stubCtx(root);
  ctx.cu = {
    state: async () => ({ text: tree, image: null }),
    click: async () => {
      clicks += 1;
      throw new Error("click 失败：error: AX target index 6 no longer matches its observed AX path");
    },
  };
  const bad = await runScenario(ctx, {
    id: "notify-click-hardfail",
    item: 0,
    title: "点击不重试",
    file: path.join(root, "notify-click-hardfail.md"),
    steps: [{ name: "点通知", do: "clickNotification", title: "acc-cron-click-tag", body: "到点" }],
  });
  assert.equal(bad.status, "FAIL", "无法证明「动作未发送」时必须判 FAIL，不得重试掩盖");
  assert.equal(clicks, 1, "这类错误只允许点一次（可能已生效）");
});

// ── clickWithRetry：坐标点击只重试「动作未发送」族（M135 盲重试收窄）─────────────────

test("clickWithRetry：no-action-sent 族重读再点（先重读、等满 400ms）", async () => {
  let clicks = 0;
  let stateCalls = 0;
  const slept = [];
  await clickWithRetry(
    {
      state: async () => { stateCalls += 1; return {}; },
      click: async () => {
        clicks += 1;
        if (clicks === 1) throw new Error(STALE_INDEX_ERROR);
        return { json: { ok: true } };
      },
    },
    1, 10, 20,
    { sleepFn: async (ms) => { slept.push(ms); } },
  );
  assert.equal(clicks, 2, "no-action-sent 族应重读再点一次");
  assert.equal(stateCalls, 1, "重试前必须重读一次状态（cu.state）");
  assert.deepEqual(slept, [400], "重试前必须请求 400ms 等待");
});

test("clickWithRetry：默认尝试上限是 3（生产调用点不传 retries）", async () => {
  let clicks = 0;
  await assert.rejects(
    clickWithRetry(
      { state: async () => ({}), click: async () => { clicks += 1; throw new Error(STALE_INDEX_ERROR); } },
      1, 10, 20,
      { sleepFn: async () => {} },
    ),
    (e) => /no action was sent/.test(e.message),
    "重试耗尽后必须抛出最后一次错误",
  );
  assert.equal(clicks, 3, "不传 retries 时按默认 3 次尝试耗尽");
});

test("clickWithRetry：判据委托 isStaleIndexError 全措辞，缺「索引失效」半段就不重试", async () => {
  let clicks = 0;
  const halfErr = new Error("click 失败：error: no action was sent");
  await assert.rejects(
    clickWithRetry(
      { state: async () => ({}), click: async () => { clicks += 1; throw halfErr; } },
      1, 10, 20,
      { sleepFn: async () => {} },
    ),
    (e) => e === halfErr,
    "只含 no action was sent、缺 AX target index 时必须原样重抛",
  );
  assert.equal(clicks, 1, "判据必须委托 isStaleIndexError（两段同时），不得放宽成单段正则");
});

test("clickWithRetry：只报索引不匹配、缺 no action was sent 半段也不重试（可能已生效）", async () => {
  let clicks = 0;
  const indexOnly = new Error("click 失败：error: AX target index 6 no longer matches its observed AX path");
  await assert.rejects(
    clickWithRetry(
      { state: async () => ({}), click: async () => { clicks += 1; throw indexOnly; } },
      1, 10, 20,
      { sleepFn: async () => {} },
    ),
    (e) => e === indexOnly,
    "只说索引不匹配、没说动作未发送时，点击可能已经生效，必须原样重抛",
  );
  assert.equal(clicks, 1, "缺 no action was sent 半段时重试就是潜在双击");
});

test("clickWithRetry：其余错误只点一次并原样重抛同一个错误对象", async () => {
  // ① 瞬时观察错误（截图期间窗口变化，可能已投递）：不重试。
  let wc = 0;
  const wcErr = new Error("click 失败：error: window changed during capture");
  await assert.rejects(
    clickWithRetry(
      { state: async () => ({}), click: async () => { wc += 1; throw wcErr; } },
      1, 10, 20,
      { sleepFn: async () => {} },
    ),
    (e) => e === wcErr,
    "瞬时观察错误必须原样重抛同一个错误对象",
  );
  assert.equal(wc, 1, "瞬时观察错误只允许点一次（可能已投递）");

  // ② 通用错误：不重试、原样重抛同一个错误对象。
  let generic = 0;
  const genericErr = new Error("click 失败：error: position out of bounds");
  await assert.rejects(
    clickWithRetry(
      { state: async () => ({}), click: async () => { generic += 1; throw genericErr; } },
      1, 10, 20,
      { sleepFn: async () => {} },
    ),
    (e) => e === genericErr,
    "通用错误必须原样重抛同一个错误对象",
  );
  assert.equal(generic, 1, "通用错误只允许点一次");
});

// ── 台账会话快照的结构化比对（change add-cron-notification-relaunch r1 P2-2）─────────

test("file.cronNoticeSession：同一条通知与同一个任务逐字相同才 PASS", async () => {
  const root = tmpRoot("cron-notice-session-ok");
  useTmpEnv(root);
  // 真实落盘形状：serde_json pretty（字段字母序），台账条目与 tasks 段同一个会话。
  const state = {
    version: 1,
    tasks: { "acc-cron-run": { last_fired: "2026-10-28", session_id: "s1761000000000-abcd" } },
    notices: {
      "lumir-cron-acc-cron-run-result-1761000000000": {
        task: "acc-cron-run",
        kind: "result",
        date: "2026-10-28",
        session_id: "s1761000000000-abcd",
      },
    },
  };
  const { status, records } = await drive(root, {
    steps: [
      { name: "写 cron-state.json", do: "envWrite", file: "cron-state.json", content: JSON.stringify(state, null, 2) },
      {
        name: "台账与 tasks 逐字一致",
        expect: [
          {
            label: "会话快照一致",
            file: { path: "env:cron-state.json", cronNoticeSession: { task: "acc-cron-run", kind: "result" } },
          },
        ],
      },
    ],
  });
  assert.equal(status, "PASS", `一致时应通过，实际：${JSON.stringify(records)}`);
});

test("file.cronNoticeSession：台账 A、tasks B 必须 FAIL（has 写法在这里会假绿）", async () => {
  const root = tmpRoot("cron-notice-session-mismatch");
  useTmpEnv(root);
  const state = {
    version: 1,
    tasks: { "acc-cron-run": { last_fired: "2026-10-28", session_id: "s1761000000000-bbbb" } },
    notices: {
      "lumir-cron-acc-cron-run-result-1761000000000": {
        task: "acc-cron-run",
        kind: "result",
        date: "2026-10-28",
        session_id: "s1761000000000-aaaa",
      },
    },
  };
  const { status, records } = await drive(root, {
    steps: [
      { name: "写 cron-state.json", do: "envWrite", file: "cron-state.json", content: JSON.stringify(state, null, 2) },
      {
        name: "两处不一致",
        expect: [
          {
            label: "会话快照不一致",
            file: { path: "env:cron-state.json", cronNoticeSession: { task: "acc-cron-run", kind: "result" } },
          },
          // 反向对照：旧的 has 写法在同一个文件上照样「通过」——它不判任何值。
          { label: "has 写法没有区分度", file: { path: "env:cron-state.json", has: '"session_id"' } },
        ],
      },
    ],
  });
  // FAIL 记录的 label 会被判据理由改写成「<label>（<reason>）」，按前缀找。
  const mismatch = records.find((r) => r.label.startsWith("会话快照不一致"));
  const weak = records.find((r) => r.label === "has 写法没有区分度");
  assert.ok(mismatch && !mismatch.ok, `A≠B 必须判红，实际：${JSON.stringify(records)}`);
  assert.match(mismatch.label, /会话快照不一致：.*aaaa.*bbb/, "FAIL 的理由要点明两处不一致");
  assert.equal(weak?.ok, true, "对照：has 判据在这个现场是真绿——正是它测不出问题的原因");
  assert.equal(status, "FAIL", "一条判据红 ⇒ 场景判红");
});

// ── 真实配置目录的只读 stat 比较（r1 P2-1）────────────────────────────────────────────

test("realConfigStat：基线 / 终态一致时零差异，任一项变化（size / inode / mtime）都能判出", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-real-config-"));
  const dir = path.join(root, ".config", "lumir");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), "{}");

  const baseline = await readOnlyStatTree(dir);
  assert.equal(baseline.absent, false);
  assert.deepEqual(diffStatTrees(baseline, await readOnlyStatTree(dir)), [], "没动过就没有差异");

  // size / mtime 变化
  fs.writeFileSync(path.join(dir, "config.json"), '{"ui":{}}');
  const afterWrite = await readOnlyStatTree(dir);
  assert.ok(diffStatTrees(baseline, afterWrite).length > 0, "写文件必须判出差异");

  // 新增条目
  fs.writeFileSync(path.join(dir, "cron-state.json"), "{}");
  assert.ok(
    diffStatTrees(baseline, await readOnlyStatTree(dir)).some((d) => d.includes("cron-state.json")),
    "新出现的文件要判出来（那正是「回落到真实配置」的形态）",
  );

  // 目录缺失 → absent，与「有内容」互相判红
  assert.deepEqual(diffStatTrees({ absent: true, dir: null, entries: {} }, { absent: true, dir: null, entries: {} }), []);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.ok(
    diffStatTrees(baseline, await readOnlyStatTree(dir)).length > 0,
    "目录从有到无同样要判红",
  );
});

// ── matcher：230d 的 ⌘A 值判据必须锚到值末尾（review r1 P2-1）──────────────────────────

test("matcher：230d 的 ⌘A 值判据对 z 判绿，对 zabc / abcz 都判红", async () => {
  const scenario = await loadScenario(
    path.join(repoRoot(), "scripts/acceptance/scenarios/230d-quick-open-select-all-dir-children.md"),
  );
  const step = scenario.steps?.find((s) => s.name === "⌘A 的行为读数");
  assert.ok(step, "场景里必须有「⌘A 的行为读数」步骤");
  const pattern = step.expect?.find((e) => typeof e.ax?.has === "string" && e.ax.has.includes("AXComboBox"))?.ax.has;
  assert.equal(typeof pattern, "string", "该步骤必须有一条 AXComboBox 的值断言");

  // 真机 AX dump 的节点行形态（Value 之后还有 bbox / actions / focused）；`matcher` 对整份
  // AX 文本做匹配，所以判据必须锚在 **value 的终止处**，不能只判「包含 Value: z」。
  const axLine = (value) =>
    `- [275] AXComboBox (按路径快速打开文件) Value: ${value} @27,655 299×22 actions=[AXPress] (focused)`;

  assert.equal(matcher(pattern).test(axLine("z")), true, "全选成功（Value: z）必须判绿");
  assert.equal(matcher(pattern).test(axLine("zabc")), false, "全选失败 + 光标在开头（zabc）必须判红");
  assert.equal(matcher(pattern).test(axLine("abcz")), false, "全选失败 + 光标在末尾（abcz）必须判红");

  // 反向对照（REVIEW「断言等价于子串」）：旧的「只判包含」判据在 zabc 上确实假绿——
  // 这正是本用例要挡住的形态，不是新判据的空转。
  const old = "/AXComboBox \\(按路径快速打开文件\\) Value: z/";
  assert.equal(matcher(old).test(axLine("zabc")), true, "旧判据对 zabc 假绿（证明新判据有区分度）");

  // value 的两种合法终止形态：行尾 / 直接跟 actions，不得被误判红。
  assert.equal(matcher(pattern).test("- [1] AXComboBox (按路径快速打开文件) Value: z"), true);
  assert.equal(
    matcher(pattern).test("- [1] AXComboBox (按路径快速打开文件) Value: z actions=[AXPress]"),
    true,
  );
});

test("typeInNode channel：只允许显式 cgevent，其它值不得静默退回 type_text", () => {
  assert.equal(channelSpecProblem({ do: "typeInNode", channel: "cgevent" }), null);
  assert.match(
    channelSpecProblem({ do: "typeInNode", channel: "kimicu" }) ?? "",
    /channel 参数只属于 do=keys \/ do=key/,
  );
});

test("29 / 877 的 native oracle 反例：节点换行与合法 vault 入口都不得造成误判", () => {
  const chapter = '- [213] AXTextArea = "# 第 1 章 概览\\n第 1 章概览正文。"';
  assert.equal(matcher("第 1 章概览正文。").test(chapter), true, "当前正文节点应命中");
  assert.equal(matcher("第 1 章 概览 第 1 章概览正文。").test(chapter), false, "旧空格拼接在当前 AX 上必须判红");
  assert.equal(matcher("第 3 章概览正文。").test(chapter), false, "不存在的章节正文不得假绿");

  const vaultEntry = '- [29] AXPopUpButton (vault：lumir-m102-acceptance-b（点击查看全部 vault）)';
  assert.equal(matcher("默认键位 · ⌘/ 查看全部").test(vaultEntry), false, "合法 vault 入口不含旧脚注");
  assert.equal(matcher("查看全部").test(vaultEntry), true, "旧的宽泛 not 会把合法入口误判成脚注");
  assert.equal(matcher("默认键位 · ⌘/ 查看全部").test('- [9] AXStaticText = "默认键位 · ⌘/ 查看全部"'), true, "旧脚注本身仍可被负向判据捕捉");
});

// ── keysTarget / resolveKeysTarget：候选行抢走 focused，回读仍钉住注入前的输入框（230d 现场）──
//
// 真机现场（`.local/acceptance/**/230d-...`）：combobox 的值已完整落地成 `qo-dir`，而
// `aria-activedescendant` 候选 AXStaticText 带上了 `(focused)`——旧口径「focused 优先」在注入后
// 重选节点，读成「回读目标变了（期望 input，实际 AXStaticText）」并把成功输入报成动作失败。
// 合成 AX 全部取自真机 dump 的节点行形态（标签 / 值 / help / focused 标记同形）。

const keysAx = (lines) => ({ nodes: parseNodes(lines.join("\n")) });
const KEYS_AX_BEFORE = keysAx([
  "- [275] AXComboBox (按路径快速打开文件) Value: q @27,655 299×22 actions=[AXPress] (focused)",
]);
const KEYS_AX_AFTER = keysAx([
  "- [300] AXComboBox (按路径快速打开文件) Value: qo-dir @27,681 299×22 actions=[AXPress]",
  '  - [303] AXStaticText (qo-dir/ 直接子项.md) actions=[AXPress] help="qo-dir/ 直接子项.md" (focused)',
]);
const KEYS_AX_BUTTON_ONLY = keysAx(["- [40] AXButton (保存) @10,20 80×24 actions=[AXPress] (focused)"]);
const KEYS_AX_BUTTON_THEN_INPUT = keysAx([
  "- [40] AXButton (保存) @10,20 80×24 actions=[AXPress]",
  "- [275] AXComboBox (按路径快速打开文件) Value: abc @27,655 299×22 actions=[AXPress] (focused)",
]);

test("keysTarget：combobox 注入后候选行抢走 focused，回读仍按注入前的输入框身份解析", () => {
  const target = keysTarget(KEYS_AX_BEFORE);
  assert.equal(target.kind, "input");
  assert.equal(target.value, "q");
  assert.deepEqual(target.identity, {
    kind: "input",
    role: "AXComboBox",
    name: "按路径快速打开文件",
    nth: 0,
    roleNth: 0,
    bbox: { x: 27, w: 299 },
  });

  // 对照：注入后的快照里 focused 已经挪到候选行——旧口径选中的正是它（缺陷形态本身），
  // 新口径必须仍回到 combobox 并读到已完整落地的值。
  assert.equal(keysTarget(KEYS_AX_AFTER).kind, "AXStaticText", "对照：focused 优先会盯上候选行");
  const pinned = resolveKeysTarget(KEYS_AX_AFTER, target.identity);
  assert.equal(pinned.kind, "input", "回读目标必须是输入框，不是候选行");
  assert.equal(pinned.value, "qo-dir", "输入框的值已落地，回读要看它");
});

test("resolveKeysTarget：注入前的输入框真的消失时返回 null（调用方判 FAIL，不改盯别的节点）", () => {
  const target = keysTarget(KEYS_AX_BEFORE);
  const gone = keysAx([
    '  - [303] AXStaticText (qo-dir/ 直接子项.md) actions=[AXPress] help="qo-dir/ 直接子项.md" (focused)',
  ]);
  assert.equal(resolveKeysTarget(gone, target.identity), null);
});

test("resolveKeysTarget：编辑器与 composer 同为 AXTextArea 且都没有可读名时，序号分开两者", () => {
  // 两行都是正文形态（`= "…"` 的 title 就是当前值，会被身份排除）——若身份不看序号，
  // composer 上的键入会被回读成编辑器（117/118 的 composer 场景就是这条通道）。
  const both = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    '- [250] AXTextArea = "composer draft" @577,900 790×82 actions=[AXPress] (focused)',
  ]);
  const target = keysTarget(both);
  assert.equal(target.kind, "editor");
  assert.equal(target.value, "composer draft");
  assert.equal(target.identity.name, null, "两行都没有可读名（title 就是当前值）");
  assert.equal(target.identity.nth, 1, "它是同 role 同名的第二个节点（composer）");

  const after = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    '- [250] AXTextArea = "composer draft ✓" @577,900 790×82 actions=[AXPress]',
  ]);
  const pinned = resolveKeysTarget(after, target.identity);
  assert.equal(pinned.value, "composer draft ✓", "回读仍是 composer，不是第一个 AXTextArea");
});

test("resolveKeysTarget：占位名 → 值 的转换（163b/83/85）后仍钉住同一个文本框", () => {
  // 真机形态（2026-12-09 全量 sweep 的 163b）：空 composer 是 `AXTextArea (问点什么…)`，
  // 第一键落地后变成 `AXTextArea = "qqmark"`（值顶掉可访问名）——严格身份落空，旧实现直接
  // 报「回读目标消失」，把已完整落地的键入判成动作失败。
  const before = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    "- [249] AXTextArea (问点什么…（Enter 发送，⇧Enter 换行）) @1277,1106 722×128 actions=[AXPress,AXShowWritingTools] (focused)",
  ]);
  const target = keysTarget(before);
  assert.equal(target.identity.name, "问点什么…（Enter 发送，⇧Enter 换行）");
  assert.equal(target.identity.roleNth, 1, "composer 是第二个 AXTextArea（编辑器在前）");

  const after = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    '- [249] AXTextArea = "qqmark" @1277,1106 722×128 actions=[AXPress,AXShowWritingTools] (focused)',
  ]);
  const pinned = resolveKeysTarget(after, target.identity);
  assert.equal(pinned?.value, "qqmark", "回读必须仍是 composer 的值（不是编辑器）");
  assert.equal(pinned?.kind, "editor");
});

test("resolveKeysTarget：同位的节点名字还在（换了人）时容错分支拒绝回退", () => {
  const before = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    "- [249] AXTextArea (问点什么…（Enter 发送，⇧Enter 换行）) @1277,1106 722×128 actions=[AXPress,AXShowWritingTools] (focused)",
  ]);
  const target = keysTarget(before);
  // 同位换成另一个**有稳定名**的输入面：不是占位名消失的同一次转换，MUST NOT 回退。
  const replaced = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    "- [249] AXTextArea (另一块输入区) @1277,1106 722×128 actions=[AXPress,AXShowWritingTools] (focused)",
  ]);
  assert.equal(resolveKeysTarget(replaced, target.identity), null);
});

test("resolveKeysTarget：容错分支要求同位的控件盒 x / w 一致（P3-3 的位置约束）", () => {
  const before = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    "- [249] AXTextArea (问点什么…（Enter 发送，⇧Enter 换行）) @1277,1106 722×128 actions=[AXPress,AXShowWritingTools] (focused)",
  ]);
  const target = keysTarget(before);
  // 同位换成一个**无名**但盒子明显不同的文本区（x 差 200pt）：不是同一次「占位名消失」的转换。
  const shifted = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    '- [249] AXTextArea = "qqmark" @1477,1106 722×128 actions=[AXPress]',
  ]);
  assert.equal(resolveKeysTarget(shifted, target.identity), null);
  // 对照：盒子一致时（高度可以变）仍回退成功。
  const same = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    '- [249] AXTextArea = "qqmark" @1277,1106 722×180 actions=[AXPress]',
  ]);
  assert.equal(resolveKeysTarget(same, target.identity)?.value, "qqmark");
});

test("resolveKeysTarget：非文本宿主的身份消失时不走容错分支", () => {
  const target = keysTarget(KEYS_AX_BUTTON_ONLY);
  const gone = keysAx([
    '- [166] AXTextArea = "EDITOR-BODY" @577,258 1297×1065 actions=[AXPress]',
    "- [249] AXTextArea (问点什么…) @1277,1106 722×128 actions=[AXPress]",
  ]);
  assert.equal(resolveKeysTarget(gone, target.identity), null);
});

test("resolveKeysTarget：键盘落在按钮上时身份钉住按钮，不因同帧出现输入框而假绿", () => {
  const target = keysTarget(KEYS_AX_BUTTON_ONLY);
  assert.equal(target.kind, "AXButton");
  assert.equal(target.value, "保存");

  // 注入后输入框出现并拿到 focused：按 focused 重选会读到 "abc"，可能把「键盘其实落在按钮上」
  // 判成落地；按身份重解析必须仍读按钮本身（值未变 ⇒ 调用方按「按键未落地」判败）。
  assert.equal(keysTarget(KEYS_AX_BUTTON_THEN_INPUT).kind, "input", "对照：focused 优先会改盯输入框");
  const pinned = resolveKeysTarget(KEYS_AX_BUTTON_THEN_INPUT, target.identity);
  assert.equal(pinned.kind, "AXButton");
  assert.equal(pinned.value, "保存");
});


test("127 wire oracle：精确三段块序包含末段编辑器上下文，反序必红", async () => {
  const scenario = await loadScenario(path.join(repoRoot(), "scripts/acceptance/scenarios/127-harness-composer-image-paste.md"));
  const step = scenario.steps?.find((s) => s.name === "等回合收口（mock 弹一条响应）");
  const pattern = step?.expect?.find((e) => e.label?.includes("wire 锚点块序"))?.file?.has;
  assert.equal(typeof pattern, "string");
  const text = (value) => ({ text: value, type: "input_text" });
  const image = { image_url: "lumir-attachment://pasted-9902da88ef019a8b.webp", lumir_label: "Image 1", type: "input_image" };
  const request = (content) => JSON.stringify({ payload: { kind: "llm_request", request: { messages: [{ role: "user", content }] } } });
  const trailing = text("imgmark-b\n\n[当前编辑器上下文：\n文件：harness-note.md]");
  assert.equal(matcher(pattern).test(request([text("txtprobe-plain"), image, trailing])), true);
  assert.equal(matcher(pattern).test(request([text("txtprobe-plain"), trailing, image])), false);
});

const SCOPED_COMPOSER_DUMP = `
- [1] AXGroup (composer)
  - [2] AXStaticText = "CW-CARD-A"
  - [3] AXTextArea = "CW-TEXT-B"
- [4] AXTextArea = "CW-CARD-A 编辑器原文"
`;

test("scoped AX：只在 composer 子树判序，编辑器原文不参与", () => {
  const nodes = parseNodes(SCOPED_COMPOSER_DUMP);
  const reading = scopedAxOrder(nodes, { role: "AXGroup", name: "composer" }, ["CW-CARD-A", "CW-TEXT-B"]);
  assert.equal(reading.ok, true);
  assert.deepEqual(reading.positions, [1, 2]);
  assert.equal(reading.textAreas.length, 1);
  assert.equal(reading.textAreas[0].value, "CW-TEXT-B");
  assert.deepEqual(checkScenario({ id: "scoped", item: 0, steps: [{ name: "顺序", expect: [{ ax: { scope: { role: "AXGroup", name: "composer" }, order: ["CW-CARD-A", "CW-TEXT-B"] } }] }] }), []);
});

const SCOPED_MULTI_TEXT_DUMP = `
- [1] AXGroup (问点什么)
  - [2] AXStaticText = "QALPHA"
  - [3] AXStaticText = "QALPHA"
  - [4] AXTextArea = "CW-TEXT-B\\nCW-TEXT-C"
  - [5] AXStaticText = "QALPHA"
- [6] AXTextArea = "编辑器原文"
`;

test("scoped AX：同一 AXTextArea 的多段文本可与卡片节点交错", () => {
  const nodes = parseNodes(SCOPED_MULTI_TEXT_DUMP);
  const reading = scopedAxOrder(nodes, { role: "AXGroup", name: "问点什么" }, ["QALPHA", "QALPHA", "CW-TEXT-B", "QALPHA", "CW-TEXT-C"]);
  assert.equal(reading.ok, true);
  const reversed = scopedAxOrder(nodes, { role: "AXGroup", name: "问点什么" }, ["QALPHA", "QALPHA", "CW-TEXT-C", "QALPHA", "CW-TEXT-B"]);
  assert.equal(reversed.ok, false);
});

test("scoped AX 负控：只反转 composer 内顺序即判红", () => {
  const nodes = parseNodes(SCOPED_COMPOSER_DUMP);
  const reading = scopedAxOrder(nodes, { role: "AXGroup", name: "composer" }, ["CW-TEXT-B", "CW-CARD-A"]);
  assert.equal(reading.ok, false);
  assert.match(reading.error, /缺少或乱序/);
});

test("scoped AX：scope 缺失或不唯一、AXTextArea 不可读都 FAIL", () => {
  const nodes = parseNodes(SCOPED_COMPOSER_DUMP);
  assert.equal(scopedAxOrder(nodes, { role: "AXGroup", name: "missing" }, ["CW-CARD-A"]).ok, false);
  assert.equal(scopedAxOrder(nodes, { role: "AXTextArea" }, ["CW-CARD-A"]).ok, false);
  const unread = nodes.map((node) => node.role === "AXTextArea" && node.depth > 0 ? { ...node, value: null } : node);
  assert.equal(scopedAxOrder(unread, { role: "AXGroup", name: "composer" }, ["CW-CARD-A"]).ok, false);
});

test("geom bbox 基线：缺基线/缺 bbox 必须 FAIL，逐值相同才通过，任一值变化都红", () => {
  const baseline = { x: 10, y: 20, w: 300, h: 22 };
  assert.match(geomBaselineProblem(undefined, baseline), /缺已记录/);
  assert.match(geomBaselineProblem(baseline, undefined), /缺 bbox/);
  assert.equal(geomBaselineProblem(baseline, { ...baseline }), null);
  for (const [key, value] of [["x", 11], ["y", 19], ["w", 299], ["h", 23]]) {
    assert.match(geomBaselineProblem(baseline, { ...baseline, [key]: value }), new RegExp(`${key}:`));
  }
});

test("geom bbox 基线的 compare 子集：只比给定维度（超视口编辑器 bbox 的位置随滚动变化）", () => {
  const baseline = { x: 10, y: 20, w: 300, h: 2650 };
  // 位置变化（滚动）在 ["w","h"] 下不判红——编辑器的 y 随滚动走，高度才是文档总高。
  assert.equal(geomBaselineProblem(baseline, { ...baseline, x: 1, y: 400 }, ["w", "h"]), null);
  // 宽/高任一变化都红（严格几何判据）。
  assert.match(geomBaselineProblem(baseline, { ...baseline, h: 2663 }, ["w", "h"]), /h: 2650 → 2663/);
  assert.match(geomBaselineProblem(baseline, { ...baseline, w: 301 }, ["w", "h"]), /w: 300 → 301/);
  // x/y 单独作为 compare 时照旧可判。
  assert.match(geomBaselineProblem(baseline, { ...baseline, y: 21 }, ["y"]), /y: 20 → 21/);
});

test("geom record/unchangedSince 静态校验：合法形态通过，空名/互斥/未知键报 problem", () => {
  const scenario = (geom) => ({ id: "geom-bbox-check", item: 0, steps: [{ name: "g", expect: [{ geom }] }] });
  const target = { role: "AXComboBox", name: "按路径快速打开文件" };
  assert.deepEqual(checkScenario(scenario({ target, record: "qo-input" })), []);
  assert.deepEqual(checkScenario(scenario({ target, unchangedSince: "qo-input" })), []);
  assert.ok(checkScenario(scenario({ target, record: "" })).some((p) => p.includes("geom.record")));
  assert.ok(checkScenario(scenario({ target, record: "a", unchangedSince: "a" })).some((p) => p.includes("互斥")));
  assert.ok(checkScenario(scenario({ target, unchangedSince: "a", bogus: true })).some((p) => p.includes("未知键 bogus")));
  // 超视口元素（编辑器 AXTextArea）的合法形态：allowOutside + compare 子集。
  assert.deepEqual(checkScenario(scenario({ target, record: "editor", allowOutside: true, compare: ["w", "h"] })), []);
  assert.ok(checkScenario(scenario({ target, record: "editor", allowOutside: "yes" })).some((p) => p.includes("allowOutside")));
  assert.ok(
    checkScenario(scenario({ target, record: "editor", allowOutside: true, painted: { min: 10 } })).some((p) => p.includes("painted 互斥")),
  );
  for (const [compare, needle] of [
    [["w", "z"], "只接受 x/y/w/h"],
    [["w", "w"], "重复维度"],
    [[], "非空数组"],
    ["wh", "非空数组"],
  ]) {
    assert.ok(checkScenario(scenario({ target, record: "editor", compare })).some((p) => p.includes(needle)), JSON.stringify(compare));
  }
});

test("vaultWrite 第二合成 vault 只接受 second，其它取值静态报 problem", () => {
  const scenario = (vault) => ({ id: "second-vault-check", item: 0, steps: [{ name: "w", do: "vaultWrite", file: "a.md", content: "a", vault }] });
  assert.deepEqual(checkScenario(scenario("second")), []);
  assert.deepEqual(checkScenario(scenario(undefined)), []);
  assert.ok(checkScenario(scenario("real")).some((p) => p.includes("vaultWrite") && p.includes("second")));
});


test("889 native 长行行尾 oracle：跳转第 3 行、Ctrl+E 后行号读数与截图缺一不可", async () => {
  const scenario = await loadScenario(path.join(repoRoot(), "scripts/acceptance/scenarios/889-markdown-visible-width.md"));
  const steps = scenario.steps ?? [];
  const focusIndex = steps.findIndex((step) => step.do === "clickEditor");
  assert.ok(focusIndex >= 0, "必须先建立编辑器焦点");
  assert.equal(steps[focusIndex].dy, undefined, "不得再用会落到 short anchor 的固定 dy；默认顶部落点后走 goto-line");

  const openGoto = steps[focusIndex + 1];
  assert.equal(openGoto?.do, "key");
  assert.equal(openGoto?.key, "alt+g");
  const initialLine = openGoto?.expect?.find((item) => typeof item.ax?.has === "string" && item.ax.has.includes('AXTextField = "1"'))?.ax.has;
  assert.ok(initialLine, "起点必须读出当前行 1，证明后续跳转有区分度");

  const typeLine = steps[focusIndex + 2];
  assert.equal(typeLine?.do, "keys");
  assert.deepEqual(typeLine?.keys, ["3"]);
  assert.ok(typeLine?.expect?.some((item) => item.ax?.has === '/AXTextField = "3"/'), "输入后必须读回目标行号 3");
  assert.equal(steps[focusIndex + 3]?.do, "key");
  assert.equal(steps[focusIndex + 3]?.key, "return");

  const endIndex = focusIndex + 4;
  assert.equal(steps[endIndex]?.do, "key");
  assert.equal(steps[endIndex]?.key, "ctrl+e");
  assert.ok(steps[endIndex]?.expect?.some((item) => item.shot === "行尾揭示"), "Ctrl+E 后必须立刻留行尾截图");

  const verifyLine = steps[endIndex + 1];
  assert.equal(verifyLine?.do, "key");
  assert.equal(verifyLine?.key, "alt+g", "Ctrl+E 后必须再开 goto-line 读取 caret 所在行");
  const currentLine = verifyLine?.expect?.find((item) => typeof item.ax?.has === "string" && item.ax.has.includes('AXTextField = "3"'))?.ax.has;
  assert.ok(currentLine, "Ctrl+E 后必须有预填值 = 3 的正向断言，不能只判文档不变");
  assert.equal(matcher(currentLine).test('AXTextField = "3" (focused)'), true);
  assert.equal(matcher(currentLine).test('AXTextField = "6" (focused)'), false, "旧现场落在第 6 行 short anchor，必须判红");
  assert.ok(verifyLine?.expect?.some((item) => item.shot === "行尾光标行号"), "行号读数也要留图供主会话对照");
  assert.equal(steps[endIndex + 2]?.do, "key");
  assert.equal(steps[endIndex + 2]?.key, "escape");
});

/** 构造带窗口矩形的 AX 快照文本（`windowBounds` 认 `captured_bounds` / `window_bounds` 行）。 */
function axWithBounds(b) {
  return [
    "app: Lumir",
    "pid: 0",
    "element_count: 0",
    `- captured_bounds: x=${b.x} y=${b.y} w=${b.w} h=${b.h}`,
    "- coords: bbox are WINDOW-LOCAL POINTS",
  ].join("\n");
}

/** 跑一个 `window.moved: true` 判红的场景：目标点拖拽不动，控制拖拽按 controlMoves 决定动/不动。
 *  返回 { status, records, rejected, injects }——INVALID 分支抛 InfraError，落在 rejected。 */
async function runDragClassify(root, { controlMoves, targetMoves = false, control, frontmost = true } = {}) {
  useTmpEnv(root);
  const before = { x: 8, y: 40, w: 1200, h: 800 };
  let current = targetMoves ? { x: 88, y: 40, w: 1200, h: 800 } : { ...before };
  let reads = 0;
  const injects = [];
  const cu = {
    state: async () => {
      reads += 1;
      // 读 #1 是 boundsBefore（动作前）；此后返回 current（targetMoves 时已挪 80，控制拖拽还会再挪）。
      return { text: axWithBounds(reads === 1 ? before : current), image: null };
    },
  };
  const injectDrag = async (from, to) => {
    injects.push({ from, to });
    if (controlMoves) current = { ...current, x: current.x + 80 };
    return "mode=5 target=600,21 cursor_before=680,61 cursor_after=760,61 frontmost=lumir";
  };
  const tryForeground = async () => ({
    frontmost,
    frontPid: frontmost ? 0 : 999,
    method: frontmost ? "already-frontmost" : "AXRaise",
    attempts: frontmost ? [] : [{ method: "AXRaise", ok: false, detail: "测试桩：前台被别的 app 占用" }],
  });
  const ctx = stubCtx(root, { cu, injectDrag, tryForeground });
  const ctrl = control ?? { x: 600, y: 21, dx: 80, dy: 0 };
  const scenario = {
    steps: [
      {
        name: "断言窗口拖拽移动",
        do: "note",
        text: "noop",
        expect: [{ label: "窗口移动", window: { moved: true, control: ctrl } }],
      },
    ],
  };
  try {
    const { status } = await runScenario(ctx, {
      id: "drag-classify",
      item: 0,
      title: "拖拽分类",
      file: path.join(root, "drag-classify.md"),
      ...scenario,
    });
    return { status, records: ctx.evidence.records, injects };
  } catch (e) {
    return { rejected: e, records: ctx.evidence.records, injects };
  }
}

test("window.moved:true 判红 → 控制拖拽动了 → FAIL（产品回归不被环境归类掩盖；反向必红：恒 INVALID 必红）", async () => {
  const res = await runDragClassify(tmpRoot("drag-classify-fail"), { controlMoves: true });
  assert.equal(res.status, "FAIL", "控制点动了、目标点没动必须判 FAIL（不是 INVALID）");
  assert.ok(res.records.some((r) => r.kind === "assert" && !r.ok), "FAIL 分支要落一条断言失败记录");
  assert.ok(res.records.some((r) => r.kind === "assert" && !r.ok && /目标 Δ=\(0,0\)/.test(r.detail ?? "")), "FAIL 记录要带目标 Δ");
  assert.ok(res.records.some((r) => r.kind === "assert" && !r.ok && /控制 Δ=\(80,0\)/.test(r.detail ?? "")), "FAIL 记录要带控制 Δ");
  assert.equal(res.injects.length, 1, "只应发生一次控制拖拽（do: note 不发拖拽）");
  assert.deepEqual(res.injects[0].from, { x: 608, y: 61 }, "控制点 (600,21) 折到屏幕点 = 窗口 (8,40) + 局部点");
});

test("window.moved:true 判红 → 控制拖拽也没动 → INVALID（环境不能做原生窗口拖拽；反向必红：恒 FAIL 必红）", async () => {
  const res = await runDragClassify(tmpRoot("drag-classify-invalid"), { controlMoves: false });
  assert.ok(res.rejected instanceof InfraError, "控制点也没动必须抛 InfraError（整场 INVALID，不是 FAIL）");
  assert.match(res.rejected.message, /环境不能做原生窗口拖拽/);
  assert.match(res.rejected.message, /控制拖拽点 \(600,21\)/, "INVALID 理由必须带控制点");
  assert.match(res.rejected.message, /控制拖拽自报/, "INVALID 理由必须带控制拖拽自报");
  assert.match(res.rejected.message, /目标 Δ=\(0,0\)/, "INVALID 理由必须带目标 Δ");
  assert.match(res.rejected.message, /控制 Δ=\(0,0\)/, "INVALID 理由必须带控制 Δ（专有标签，不与目标 Δ 混）");
});

test("window.moved:true 判绿 → PASS 且零次控制拖拽（P3-2：控制拖拽只在判红时发生）", async () => {
  const res = await runDragClassify(tmpRoot("drag-classify-pass"), { targetMoves: true });
  assert.equal(res.status, "PASS", "目标拖拽动了必须 PASS");
  assert.equal(res.rejected, undefined, "PASS 路径不得抛错");
  assert.equal(res.injects.length, 0, "判绿时不得发生控制拖拽");
});

test("window.moved:true 判红 → 控制点 x 落在窗口外 → FAIL（场景 oracle 失效，不是 INVALID）", async () => {
  const res = await runDragClassify(tmpRoot("drag-classify-oob-x"), { control: { x: 2000, y: 21, dx: 80, dy: 0 } });
  assert.equal(res.status, "FAIL", "控制点越界必须 FAIL（不是 INVALID）");
  assert.equal(res.injects.length, 0, "越界时不得注入控制拖拽");
  assert.ok(res.records.some((r) => r.kind === "assert" && !r.ok && /之外/.test(r.label ?? "")), "FAIL 理由要点名控制点越界");
});

test("window.moved:true 判红 → 控制点 y 落在窗口外 → FAIL（四条边都有判据）", async () => {
  const res = await runDragClassify(tmpRoot("drag-classify-oob-y"), { control: { x: 600, y: 2000, dx: 80, dy: 0 } });
  assert.equal(res.status, "FAIL", "控制点 y 越界必须 FAIL（不是 INVALID）");
  assert.equal(res.injects.length, 0, "y 越界时不得注入控制拖拽");
  assert.ok(res.records.some((r) => r.kind === "assert" && !r.ok && /之外/.test(r.label ?? "")), "y 越界 FAIL 理由要点名越界");
});

test("window.moved:true 判红 → 控制拖拽前前台丢失 → INVALID（前台丢失，不是「环境不能拖拽」）", async () => {
  const res = await runDragClassify(tmpRoot("drag-classify-fg-lost"), { frontmost: false });
  assert.ok(res.rejected instanceof InfraError, "前台丢失必须抛 InfraError");
  assert.match(res.rejected.message, /前台丢失/, "理由要写「前台丢失」");
  assert.match(res.rejected.message, /当前前台 pid=999/, "理由要带当前前台 pid");
  assert.match(res.rejected.message, /激活尝试：/, "理由要带激活尝试（与 hover 同口径）");
  assert.equal(res.injects.length, 0, "前台丢失时不得注入控制拖拽");
});

test("classifyWindowDragFailure 纯函数：控制 Δ 达标 → FAIL，未达标 → INVALID", () => {
  assert.equal(classifyWindowDragFailure({ targetDelta: 0, controlDelta: 80 }), "FAIL");
  assert.equal(classifyWindowDragFailure({ targetDelta: 0, controlDelta: 7 }), "INVALID");
  assert.equal(classifyWindowDragFailure({ targetDelta: 0, controlDelta: 8 }), "FAIL", "阈值 8pt 含界");
});

/** 编辑器内部文本与 UI 节点同名时的快照（866 P3-2 的形态）：候选行在 AXList 下，正文里也有一行
 *  同名文本挂在 AXTextArea 下。位置都写成窗口局部点，`readAxForScreenPoint` 因此一次就收。 */
const AX_SAME_NAME_DUMP = [
  "- app: Lumir",
  "- pid: 0",
  "- element_count: 5",
  "- captured_bounds: x=8 y=40 w=1200 h=800 (screen points)",
  "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points)",
  "- [219] AXTextArea = \"notes/alphabet.md\" @100,100 400×300 actions=[AXPress]",
  "  - [223] AXStaticText = \"notes/alphabet.md\" @110,120 129×18 actions=[AXPress]",
  "- [233] AXList (筛选) @393,184 226×265 actions=[AXPress]",
  "  - [234] AXStaticText (notes/ alphabet.md) @397,60 218×27 actions=[AXPress] help=\"notes/alphabet.md\"",
].join("\n");

test("uiNodes：编辑器内部的 AXStaticText 不算 UI 节点，AXTextArea 本身与列表行保留", () => {
  const nodes = parseNodes(AX_SAME_NAME_DUMP);
  const ui = uiNodes(nodes);
  assert.equal(nodes.length, 4, "快照应解析出 4 个节点（窗口/编辑器/正文/列表/行）");
  assert.ok(
    !ui.some((n) => n.role === "AXStaticText" && n.index === 223),
    "AXTextArea 的后代 AXStaticText 必须被排除（正文里同名的文本不是 UI 节点）",
  );
  assert.ok(ui.some((n) => n.index === 234), "列表行是 UI 节点，必须保留");
  assert.ok(ui.some((n) => n.role === "AXTextArea"), "AXTextArea 本身不是「编辑器内部文本」，必须保留（场景 53 的 drag 目标就是它）");
});

test("drag 的节点形态排除编辑器内部同名文本（866 P3-2）：落点取候选行中心，不取正文里的同串", async () => {
  const root = tmpRoot("drag-node-editor-internal");
  useTmpEnv(root);
  const injects = [];
  const cu = { state: async () => ({ text: AX_SAME_NAME_DUMP, image: null }) };
  const ctx = stubCtx(root, {
    cu,
    injectDrag: async (from, to) => {
      injects.push({ from, to });
      return "mode=5 target=514,113 frontmost=lumir";
    },
    tryForeground: async () => ({ frontmost: true, frontPid: 0, method: "already-frontmost", attempts: [] }),
  });
  const { status } = await runScenario(ctx, {
    id: "drag-node-editor-internal",
    item: 0,
    title: "拖候选行",
    file: path.join(root, "drag-node-editor-internal.md"),
    steps: [{ name: "拖行", do: "drag", target: { role: "AXStaticText", name: "^notes/alphabet\\.md$" }, dx: 0, dy: 0 }],
  });
  assert.equal(status, "PASS", "拖拽步骤本身不该判红");
  assert.equal(injects.length, 1, "只应注入一次拖拽");
  // 反向必红：不过滤时按名字命中的正是编辑器内的同串（落点会变成窗口 (110+64.5, 120+9) = (174.5,129)
  // → 屏幕 (182.5,169)）——把 uiNodes 从 drag 解析里去掉，下面那条 deepEqual 立刻判红。
  assert.equal(
    findNode(parseNodes(AX_SAME_NAME_DUMP), { role: "AXStaticText", name: "^notes/alphabet\\.md$" })?.index,
    223,
    "未过滤时首个命中必须是编辑器内部节点（这条是上面断言的变异体对照）",
  );
  // 候选行 234 的中心：窗口局部 @397,60 218×27 → (506, 73.5) → 加窗口原点 (8,40) = (514, 113.5)
  assert.deepEqual(injects[0].from, { x: 514, y: 113.5 }, "落点必须是候选行中心；编辑器内 index 223 的中心是 (182.5,169)，命中它即为回归");
});

test("window.moved 静态校验：moved:true 必带 control、control 与 target 同点判红、moved:false 带 control 判红", () => {
  const valid = checkScenario({
    id: "drag-static-valid",
    item: 0,
    steps: [{ name: "拖", do: "drag", target: { x: 120, y: 21 }, dx: 120, dy: 40, allowOutOfBounds: true, expect: [{ label: "动", window: { moved: true, control: { x: 600, y: 21, dx: 80, dy: 0 } } }] }],
  });
  assert.equal(valid.length, 0, `合法形态不该报 problem：${JSON.stringify(valid)}`);

  const missing = checkScenario({
    id: "drag-static-missing",
    item: 0,
    steps: [{ name: "拖", do: "drag", target: { x: 120, y: 21 }, dx: 120, dy: 40, expect: [{ label: "动", window: { moved: true } }] }],
  });
  assert.ok(missing.some((p) => p.includes("需要 control")), `moved:true 缺 control 必须判红：${JSON.stringify(missing)}`);

  const samePoint = checkScenario({
    id: "drag-static-same",
    item: 0,
    steps: [{ name: "拖", do: "drag", target: { x: 120, y: 21 }, dx: 120, dy: 40, expect: [{ label: "动", window: { moved: true, control: { x: 120, y: 21, dx: 80, dy: 0 } } }] }],
  });
  assert.ok(samePoint.some((p) => p.includes("同点")), `control 与 target 同点必须判红：${JSON.stringify(samePoint)}`);

  const movedFalse = checkScenario({
    id: "drag-static-false",
    item: 0,
    steps: [{ name: "拖", do: "drag", target: { x: 120, y: 21 }, dx: 120, dy: 40, expect: [{ label: "动", window: { moved: false, control: { x: 600, y: 21, dx: 80, dy: 0 } } }] }],
  });
  assert.ok(movedFalse.some((p) => p.includes("只在 moved=true 时有效")), `moved:false 带 control 必须判红：${JSON.stringify(movedFalse)}`);
});

// finding-727：vault 类动作（vaultWrite / vaultAppend / vaultSparse / vaultRm）此前允许
// 「相对路径 ../../x 写穿合成 vault」与「绝对路径删任意文件」。下面的用例把闸门的两面都钉住：
// 允许面（合法相对 / 绝对路径）必须 PASS，逃逸面（.. / 链外绝对路径 / 符号链接）必须 FAIL
// **且不产生副作用**——只看错误文案不看盘面会漏掉「先写后判」这类假红绿。四个动作各有一条
// 独立逃逸用例：反向必红按**单个动作**回退即可变红（评审 r1 P2-1 的缺口）。
test("vault 路径闸门：相对限本 vault、绝对限套件自有根（两个合成 vault + $outside），.. / 符号链接 / 根目录一律拒绝（finding-727）", () => {
  const root = tmpRoot("vault-path-fence");
  useTmpEnv(root);
  const vault = process.env.LUMIR_ACCEPTANCE_VAULT;
  const second = secondVaultDir();
  const escape = path.join(root, "escape");
  fs.mkdirSync(path.join(vault, "sub"), { recursive: true });
  fs.mkdirSync(second, { recursive: true });
  fs.mkdirSync(escape, { recursive: true });
  const victim = path.join(escape, "victim.md");
  fs.writeFileSync(victim, "escape\n");
  fs.writeFileSync(path.join(vault, "real.md"), "real\n");
  fs.symlinkSync(escape, path.join(vault, "escape-dir"), "dir");
  fs.symlinkSync(path.join(escape, "dangling-target.md"), path.join(vault, "escape-dangling"));
  fs.symlinkSync(path.join(vault, "real.md"), path.join(vault, "link-real.md"));
  fs.symlinkSync(victim, path.join(vault, "link-out.md"));
  // 经链接父目录的相对悬空链接（评审 r1 P3-3）：字面 dirname 解析会把它落回 vault 内，
  // 而操作系统会解析到 vault 外——父目录必须先 realpath。
  fs.symlinkSync("../escaped-via-rel.md", path.join(escape, "reldangling"));

  const realVault = fs.realpathSync(vault);
  const realSecond = fs.realpathSync(second);

  // 允许面：相对路径落在本步 vault（缺省验收 vault / vault: second），返回规范化绝对路径。
  assert.ok(resolveVaultActionPath("sub/a.md").startsWith(realVault + path.sep));
  assert.ok(resolveVaultActionPath("beta.md", { vault: "second" }).startsWith(realSecond + path.sep));
  // 允许面：绝对路径落在两个合成 vault（场景 263 的 `$vault-b/beta.md` 即此形态）。
  assert.ok(resolveVaultActionPath(path.join(second, "beta.md")).startsWith(realSecond + path.sep));
  // 允许面：`$outside`（`<envHome>/../outside`，suiteOwnedRoots 的唯一一项；935 / 937 的沙箱外
  // 合成目录）。写 / 删都允许，根本身与它的父目录兄弟路径仍拒绝。
  const suiteOutside = path.join(root, "outside");
  fs.mkdirSync(suiteOutside, { recursive: true });
  const realOutside = fs.realpathSync(suiteOutside);
  assert.equal(resolveVaultActionPath(path.join(suiteOutside, "tier-out", "x.md")), path.join(realOutside, "tier-out", "x.md"));
  assert.equal(
    resolveVaultActionPath(path.join(suiteOutside, "tier-out"), { followFinal: false }),
    path.join(realOutside, "tier-out"),
  );
  assert.throws(() => resolveVaultActionPath(suiteOutside), /根目录本身/);
  assert.throws(() => resolveVaultActionPath(suiteOutside, { followFinal: false }), /根目录本身/);
  assert.throws(() => resolveVaultActionPath(path.join(root, "outer", "x.md")), /只允许套件自有根/);
  // 允许面：删除时最后一段不跟随链接（P3-4）——链接本身在 vault 内即可删。
  assert.equal(resolveVaultActionPath("link-out.md", { followFinal: false }), path.join(realVault, "link-out.md"));
  assert.equal(resolveVaultActionPath("link-real.md", { followFinal: false }), path.join(realVault, "link-real.md"));
  // 删除类仍校验**链接所在位置**：链接本身在 vault 内可删（悬空也照删），但链父目录指向
  // vault 外时（`escape-dir/x.md` 的父目录是链外目录）删除落点也在 vault 外，必须拒绝。
  assert.equal(resolveVaultActionPath("escape-dangling", { followFinal: false }), path.join(realVault, "escape-dangling"));
  assert.throws(() => resolveVaultActionPath("escape-dir/x.md", { followFinal: false }), /必须落在/);
  // 写盘类跟随最后一段：指向 vault 外的链接目标必须被展开后拒绝。
  assert.throws(() => resolveVaultActionPath("link-out.md"), /必须落在/);
  assert.equal(resolveVaultActionPath("link-real.md"), path.join(realVault, "real.md"));

  // 拒绝面：隔离配置 / 证据目录不是放行面（P3-2）；`$outside` 的父目录兄弟路径也不是。
  assert.throws(() => resolveVaultActionPath(path.join(root, "env", "suite.md")), /只允许套件自有根/);
  assert.throws(() => resolveVaultActionPath(path.join(root, "results", "suite.md")), /只允许套件自有根/);

  // 拒绝面：.. 逃逸 / 链外绝对路径 / 根目录本身 / 符号链接（含悬空链接、经链接父目录的
  // 相对悬空链接）/ 空路径。
  assert.throws(() => resolveVaultActionPath("../escape/escaped.md"), /必须落在/);
  assert.throws(() => resolveVaultActionPath(victim), /只允许套件自有根/);
  assert.throws(() => resolveVaultActionPath("."), /根目录本身/);
  assert.throws(() => resolveVaultActionPath(vault), /根目录本身/);
  assert.throws(() => resolveVaultActionPath(second), /根目录本身/);
  assert.throws(() => resolveVaultActionPath(".", { followFinal: false }), /根目录本身/);
  assert.throws(() => resolveVaultActionPath(vault, { followFinal: false }), /根目录本身/);
  assert.throws(() => resolveVaultActionPath("escape-dir/x.md"), /必须落在/);
  assert.throws(() => resolveVaultActionPath("escape-dangling"), /必须落在/);
  assert.throws(() => resolveVaultActionPath("escape-dir/reldangling"), /必须落在/, "P3-3：相对链接目标要按父目录真实路径解析");
  assert.throws(() => resolveVaultActionPath(""), /非空/);
  assert.throws(() => resolveVaultActionPath(undefined), /非空/);
});

test("vault 动作运行期闸门：四个动作的逃逸各自判红且不产生副作用；递归 / 链接 / 未知键同口径（finding-727）", async () => {
  const root = tmpRoot("vault-path-fence-run");
  useTmpEnv(root);
  const vault = process.env.LUMIR_ACCEPTANCE_VAULT;
  const second = secondVaultDir();
  const escape = path.join(root, "escape");
  fs.mkdirSync(path.join(vault, "sub"), { recursive: true });
  fs.mkdirSync(escape, { recursive: true });
  fs.mkdirSync(second, { recursive: true });
  const victim = path.join(escape, "victim.md");
  fs.writeFileSync(victim, "escape\n");
  fs.symlinkSync(escape, path.join(vault, "escape-dir"), "dir");

  // ① vaultWrite 相对 .. 逃逸写：动作 FAIL，且 vault 外的目标文件**没有被创建**（只判错误文案
  //    会漏「先写后判」）。
  const up = await drive(root, {
    steps: [{ name: ".. 逃逸写", do: "vaultWrite", file: "../escape/escaped.md", content: "x\n" }],
  });
  assert.equal(up.status, "FAIL");
  assert.match(up.records.at(-1)?.detail ?? "", /必须落在/);
  assert.equal(fs.existsSync(path.join(escape, "escaped.md")), false, "逃逸写入不得落地");

  // ② vaultAppend 相对 .. 逃逸：P2-1 的独立反向必红（回退 append 到旧实现必须变红）。
  const appendUp = await drive(root, {
    steps: [{ name: "append .. 逃逸", do: "vaultAppend", file: "../escape/escaped-append.md", content: "x\n" }],
  });
  assert.equal(appendUp.status, "FAIL");
  assert.match(appendUp.records.at(-1)?.detail ?? "", /必须落在/);
  assert.equal(fs.existsSync(path.join(escape, "escaped-append.md")), false, "append 逃逸不得落地");

  // ③ vaultSparse 经符号链接逃逸：P2-1 的独立反向必红（回退 sparse 到旧实现必须变红）。
  const sparseLink = await drive(root, {
    steps: [{ name: "sparse 链接逃逸", do: "vaultSparse", file: "escape-dir/sparse.bin", size: 16 }],
  });
  assert.equal(sparseLink.status, "FAIL");
  assert.match(sparseLink.records.at(-1)?.detail ?? "", /必须落在/);
  assert.equal(fs.existsSync(path.join(escape, "sparse.bin")), false, "sparse 逃逸不得落地");

  // ④ vaultSparse + vault: second 的相对逃逸：运行期必须按第二 vault 解析（P3-1），
  //    逃逸目标是第二 vault 的父目录，不是主 vault 内。
  const sparseSecond = await drive(root, {
    steps: [{ name: "sparse 第二 vault 逃逸", do: "vaultSparse", vault: "second", file: "../sparse-escape.bin", size: 16 }],
  });
  assert.equal(sparseSecond.status, "FAIL");
  assert.equal(fs.existsSync(path.join(root, "sparse-escape.bin")), false);

  // ⑤ 绝对路径删链外文件：动作 FAIL，victim 仍在。
  const rm = await drive(root, { steps: [{ name: "删链外文件", do: "vaultRm", file: victim }] });
  assert.equal(rm.status, "FAIL");
  assert.match(rm.records.at(-1)?.detail ?? "", /只允许套件自有根/);
  assert.ok(fs.existsSync(victim), "链外文件不得被删");

  // ⑥ 符号链接目录写：动作 FAIL，链接指向的目录里没有新文件。
  const viaLink = await drive(root, {
    steps: [{ name: "链接逃逸写", do: "vaultWrite", file: "escape-dir/through-link.md", content: "x\n" }],
  });
  assert.equal(viaLink.status, "FAIL");
  assert.equal(fs.existsSync(path.join(escape, "through-link.md")), false, "链接逃逸写入不得落地");

  // ⑦ 经链接父目录的相对悬空链接（P3-3）：父目录先 realpath 再展开相对目标，落点必须在 vault 内。
  fs.symlinkSync("../escaped-via-rel.md", path.join(escape, "reldangling"));
  const relDangling = await drive(root, {
    steps: [{ name: "链接父目录 + 相对悬空链接", do: "vaultWrite", file: "escape-dir/reldangling", content: "x\n" }],
  });
  assert.equal(relDangling.status, "FAIL");
  assert.equal(fs.existsSync(path.join(root, "escaped-via-rel.md")), false);

  // ⑧ 允许面：相对写 + 绝对删同一文件（同一路径的两种合法写法）都必须真的执行。
  const ok = await drive(root, {
    steps: [
      { name: "写子路径", do: "vaultWrite", file: "sub/a.md", content: "A\n" },
      { name: "绝对路径删同文件", do: "vaultRm", file: path.join(vault, "sub", "a.md") },
    ],
  });
  assert.equal(ok.status, "PASS", JSON.stringify(ok.records));
  assert.equal(fs.existsSync(path.join(vault, "sub", "a.md")), false);

  // ⑨ vaultAppend + vault: second 真的写进第二 vault（P3-1：运行期与 --check 参数一致）。
  const appendSecond = await drive(root, {
    steps: [{ name: "append 第二 vault", do: "vaultAppend", vault: "second", file: "beta.md", content: "B\n" }],
  });
  assert.equal(appendSecond.status, "PASS", JSON.stringify(appendSecond.records));
  assert.equal(fs.readFileSync(path.join(second, "beta.md"), "utf8"), "B\n");
  assert.equal(fs.existsSync(path.join(vault, "beta.md")), false);

  // ⑨b `$outside`（suiteOwnedRoots 的唯一一项）：场景写 / 递归删都允许；`$outside` 之外的
  //     兄弟路径与根目录本身仍拒绝（935 / 937 的收尾删除即此形态）。
  const suiteOutside = path.join(root, "outside");
  const outsideWrite = await drive(root, {
    steps: [{ name: "写 $outside", do: "vaultWrite", file: path.join(suiteOutside, "tier-out", "seed.txt"), content: "seed\n" }],
  });
  assert.equal(outsideWrite.status, "PASS", JSON.stringify(outsideWrite.records));
  assert.equal(fs.readFileSync(path.join(suiteOutside, "tier-out", "seed.txt"), "utf8"), "seed\n");
  const outsideRm = await drive(root, {
    steps: [{ name: "递归删 $outside", do: "vaultRm", file: path.join(suiteOutside, "tier-out"), recursive: true }],
  });
  assert.equal(outsideRm.status, "PASS", JSON.stringify(outsideRm.records));
  assert.equal(fs.existsSync(path.join(suiteOutside, "tier-out")), false);
  const outsideSibling = await drive(root, {
    steps: [{ name: "写 $outside 兄弟路径", do: "vaultWrite", file: path.join(root, "outer", "x.md"), content: "x\n" }],
  });
  assert.equal(outsideSibling.status, "FAIL");
  assert.match(outsideSibling.records.at(-1)?.detail ?? "", /只允许套件自有根/);
  assert.equal(fs.existsSync(path.join(root, "outer", "x.md")), false, "$outside 之外的路径不得落地");
  const outsideRootRm = await drive(root, {
    steps: [{ name: "递归删 $outside 根本身", do: "vaultRm", file: suiteOutside, recursive: true }],
  });
  assert.equal(outsideRootRm.status, "FAIL");
  assert.match(outsideRootRm.records.at(-1)?.detail ?? "", /根目录本身/);

  // ⑨c 绝对路径写盘时**最后一段**是链接指向外部：写盘会跟随最后一段 ⇒ 必须 FAIL，且链接目标
  //     内容不变（评审 r1-delta3 P3-7；变异 O3「绝对路径分支不跟随最后一段」必须变红）。
  fs.writeFileSync(path.join(escape, "victim.md"), "outside\n");
  fs.symlinkSync(path.join(escape, "victim.md"), path.join(suiteOutside, "lnk.md"));
  const outsideLinkWrite = await drive(root, {
    steps: [{ name: "绝对路径写链接", do: "vaultWrite", file: path.join(suiteOutside, "lnk.md"), content: "HACKED\n" }],
  });
  assert.equal(outsideLinkWrite.status, "FAIL");
  assert.match(outsideLinkWrite.records.at(-1)?.detail ?? "", /只允许套件自有根/);
  assert.equal(fs.readFileSync(path.join(escape, "victim.md"), "utf8"), "outside\n", "链接目标不得被改写");

  // ⑩ vaultRm 对符号链接删链接本身、不删目标（P3-4）；指向 vault 外的链接同样只删链接。
  fs.writeFileSync(path.join(vault, "rm-real.md"), "real\n");
  fs.symlinkSync(path.join(vault, "rm-real.md"), path.join(vault, "rm-link-real.md"));
  fs.symlinkSync(victim, path.join(vault, "rm-link-out.md"));
  fs.symlinkSync(path.join(escape, "rm-dangling-target.md"), path.join(vault, "rm-dangling.md"));
  const rmLinks = await drive(root, {
    steps: [
      { name: "删链接（指向 vault 内）", do: "vaultRm", file: "rm-link-real.md" },
      { name: "删链接（指向 vault 外）", do: "vaultRm", file: "rm-link-out.md" },
      { name: "删悬空链接", do: "vaultRm", file: "rm-dangling.md" },
    ],
  });
  assert.equal(rmLinks.status, "PASS", JSON.stringify(rmLinks.records));
  for (const link of ["rm-link-real.md", "rm-link-out.md", "rm-dangling.md"]) {
    assert.equal(fs.existsSync(path.join(vault, link)), false, `链接 ${link} 应被删除`);
  }
  assert.equal(fs.readFileSync(path.join(vault, "rm-real.md"), "utf8"), "real\n", "链接目标不得被删");
  assert.ok(fs.existsSync(victim), "链接指向的 vault 外文件不得被删");
  assert.equal(fs.existsSync(path.join(escape, "rm-dangling-target.md")), false);

  // ⑪ recursive 与非 recursive 共用同一道闸门（r1 用例原样补回，评审 delta1 P2-2）：
  //    vault 内目录允许递归删；链外绝对目录即使 recursive: true 也拒绝，且内容不被碰。
  fs.mkdirSync(path.join(vault, "sub", "deep"), { recursive: true });
  fs.writeFileSync(path.join(vault, "sub", "deep", "x.md"), "x\n");
  const recIn = await drive(root, { steps: [{ name: "递归删 vault 内目录", do: "vaultRm", file: "sub/deep", recursive: true }] });
  assert.equal(recIn.status, "PASS", JSON.stringify(recIn.records));
  assert.equal(fs.existsSync(path.join(vault, "sub", "deep")), false);
  const recOut = await drive(root, { steps: [{ name: "递归删链外目录", do: "vaultRm", file: escape, recursive: true }] });
  assert.equal(recOut.status, "FAIL");
  assert.ok(fs.existsSync(victim), "递归删除同样不得越过闸门");

  // ⑫ 递归删指向外部目录的 vault 内链接：只删链接，外部目录内容仍在（followFinal: false ×
  //    recursive，评审 delta1 P2-2 建议的补充用例）。
  const outsideDir = path.join(escape, "keep-dir");
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.writeFileSync(path.join(outsideDir, "keep.md"), "keep\n");
  fs.symlinkSync(outsideDir, path.join(vault, "rm-rec-link"), "dir");
  const recLink = await drive(root, { steps: [{ name: "递归删外部链接", do: "vaultRm", file: "rm-rec-link", recursive: true }] });
  assert.equal(recLink.status, "PASS", JSON.stringify(recLink.records));
  assert.equal(fs.existsSync(path.join(vault, "rm-rec-link")), false, "链接本身应被删除");
  assert.equal(fs.readFileSync(path.join(outsideDir, "keep.md"), "utf8"), "keep\n", "递归删除不得跟进链接删外部目录");

  // ⑬ 未知键 fail-loud：vaultRm 上写 vault 不得静默落回主 vault（P3-1）。
  const unknownKey = await drive(root, {
    steps: [{ name: "vaultRm 写 vault", do: "vaultRm", file: "sub/a.md", vault: "second" }],
  });
  assert.equal(unknownKey.status, "FAIL");
  assert.match(unknownKey.records.at(-1)?.detail ?? "", /不认识的键 vault/);
});

test("vault 动作静态校验：逃逸 / 越界 / 未知键 / 递归类型 / 空路径各报 problem（finding-727）", () => {
  const root = tmpRoot("vault-path-fence-check");
  useTmpEnv(root);
  const problems = (step) => checkScenario({ id: "fence-check", item: 0, steps: [step] });
  assert.deepEqual(problems({ name: "合法相对", do: "vaultWrite", file: "a.md", content: "a" }), []);
  assert.deepEqual(problems({ name: "合法 second", do: "vaultAppend", file: "a.md", content: "a", vault: "second" }), []);
  assert.ok(problems({ name: ".. 逃逸", do: "vaultWrite", file: "../x.md", content: "a" }).some((p) => p.includes("必须落在")));
  assert.ok(
    problems({ name: "append 逃逸", do: "vaultAppend", file: "../x.md", content: "a" }).some((p) => p.includes("必须落在")),
  );
  assert.ok(
    problems({ name: "sparse 逃逸", do: "vaultSparse", file: "../x.bin", size: 16 }).some((p) => p.includes("必须落在")),
  );
  assert.ok(problems({ name: "绝对越界", do: "vaultRm", file: "/etc/hosts" }).some((p) => p.includes("只允许套件自有根")));
  assert.ok(
    problems({ name: "根目录本身", do: "vaultRm", file: process.env.LUMIR_ACCEPTANCE_VAULT }).some((p) => p.includes("根目录本身")),
  );
  assert.ok(problems({ name: "递归类型", do: "vaultRm", file: "a.md", recursive: "yes" }).some((p) => p.includes("recursive 需要布尔值")));
  assert.ok(problems({ name: "空路径", do: "vaultWrite", content: "a" }).some((p) => p.includes("非空")));
  assert.ok(problems({ name: "未知 vault", do: "vaultSparse", file: "a.md", size: 10, vault: "other" }).some((p) => p.includes("second")));
  // 不认识的键：vaultRm 上的 vault、vaultWrite 上的 recursive，都不得静默接受（P3-1）。
  assert.ok(problems({ name: "rm 上的 vault", do: "vaultRm", file: "a.md", vault: "second" }).some((p) => p.includes("不认识的键 vault")));
  assert.ok(
    problems({ name: "write 上的 recursive", do: "vaultWrite", file: "a.md", content: "a", recursive: true }).some((p) =>
      p.includes("不认识的键 recursive"),
    ),
  );
  assert.ok(problems({ name: "rm files 类型", do: "vaultRm", files: "a.md" }).some((p) => p.includes("非空的 files 数组")));
});

// finding-727 P2-3：front-matter `fixtures:` 此前绕过所有路径闸门（`copyFixture` 直接
// `path.join`），`..` 条目能把 fixture 拷到 vault 外，而 `--check` 零问题。现在静态与运行期
// 共用 `resolveFixtureEntry` → `resolveVaultActionPath`；用例同时钉住「源真实存在时旧实现
// 会写出去」这一区分度。
test("front-matter fixtures 路径闸门：--check 与 copyFixture 共用 vault 闸门（finding-727 P2-3）", async () => {
  const root = tmpRoot("fixtures-fence");
  useTmpEnv(root);
  const vault = process.env.LUMIR_ACCEPTANCE_VAULT;
  const escape = path.join(root, "escape");
  fs.mkdirSync(escape, { recursive: true });
  const scenario = (fixtures) => ({ id: "fixtures-fence", item: 0, fixtures, steps: [{ name: "x", do: "sleep", ms: 1 }] });

  // 允许面：普通 fixture（含子目录形态）照常拷进验收 vault。`fs.promises.cp` 会创建缺失的父
  // 目录，因此这里不预建 notes/（resetVault 只拷 fixtures/ 根下的 .md，并不铺 notes/）。
  await copyFixture("plain.md");
  assert.ok(fs.existsSync(path.join(vault, "plain.md")));
  await copyFixture("notes/Alpha.md");
  assert.ok(fs.existsSync(path.join(vault, "notes", "Alpha.md")));
  assert.deepEqual(checkScenario(scenario(["plain.md"])), []);

  // 拒绝面①：`..` 越界。源用真实存在的仓内文件（`fixtures/../check-suite.sh`），旧实现会把它
  // 拷到 vault 外的 <root>/check-suite.sh——因此断言「vault 外没有落地文件」有真实区分度。
  assert.ok(checkScenario(scenario(["../check-suite.sh"])).some((p) => p.includes("fixtures[0]")));
  await assert.rejects(() => copyFixture("../check-suite.sh"), /拒绝绝对路径与 \.\./);
  assert.equal(fs.existsSync(path.join(root, "check-suite.sh")), false, "fixtures 越界不得落地");

  // 拒绝面②：绝对路径（静态 + 运行期）。
  assert.ok(checkScenario(scenario(["/etc/hosts"])).some((p) => p.includes("fixtures[0]")));
  await assert.rejects(() => copyFixture("/etc/hosts"), /拒绝绝对路径与 \.\./);

  // 拒绝面③：目标经 vault 内符号链接目录指向 vault 外——与 vault 动作共用同一条目标闸门。
  fs.symlinkSync(escape, path.join(vault, "d"), "dir");
  assert.ok(checkScenario(scenario(["d/Alpha.md"])).some((p) => p.includes("fixtures[0]")));
  await assert.rejects(() => copyFixture("d/Alpha.md"), /必须落在/);
  assert.equal(fs.existsSync(path.join(escape, "Alpha.md")), false, "fixtures 链接逃逸不得落地");

  // 拒绝面④：**源端**符号链接（评审 r1-delta2 P3-5）。在 fixtures/ 下临时建链接指向仓外文件与
  // 仓外目录——源端不做真实路径判定时，copyFixture 会把仓外内容 / 链接拷进合成 vault（读泄漏）。
  // fixtures/ 是仓内共享夹具目录，链接用 PID 后缀且 try/finally 保证异常路径也清干净。
  fs.writeFileSync(path.join(escape, "secret.md"), "secret\n");
  fs.writeFileSync(path.join(escape, "plain.md"), "escape plain\n");
  const srcFileLink = path.join(fixturesDir(), `zz-fence-src-${process.pid}.md`);
  const srcDirLink = path.join(fixturesDir(), `zz-fence-srcdir-${process.pid}`);
  try {
    fs.symlinkSync(path.join(escape, "secret.md"), srcFileLink);
    fs.symlinkSync(escape, srcDirLink, "dir");
    for (const entry of [path.basename(srcFileLink), `${path.basename(srcDirLink)}/plain.md`]) {
      const problems = checkScenario(scenario([entry]));
      assert.ok(
        problems.some((p) => p.includes("源不在 fixtures 目录内")),
        `静态检查应报源端越界：${entry} -> ${JSON.stringify(problems)}`,
      );
      await assert.rejects(() => copyFixture(entry), /源不在 fixtures 目录内/, `copyFixture 应拒绝源端越界：${entry}`);
      assert.equal(fs.existsSync(path.join(vault, entry)), false, `源端越界不得拷进 vault：${entry}`);
    }
  } finally {
    fs.rmSync(srcFileLink, { force: true });
    fs.rmSync(srcDirLink, { force: true, recursive: true });
  }
  assert.equal(
    fs.readdirSync(fixturesDir()).some((n) => n.startsWith("zz-fence-src")),
    false,
    "fixtures/ 下不得残留测试链接",
  );
});
// ── 顶层 policy: 与旧权限键的静态校验（change replace-permission-modes-with-review-tiers-dec12）──

const POLICY_BASE = { id: "policy-check", item: 0, steps: [{ name: "空步骤", expect: [{ label: "占位", ax: { has: "x" } }] }] };

test("policy：合法整表通过；档位 / 沙箱 / 命令规则按闭集合挡拼错，未知键与非对象被点名", () => {
  assert.deepEqual(
    checkScenario({ ...POLICY_BASE, policy: { tier: "ask", sandbox: "permissive", deny: ["a/"], commands: [{ pattern: "git push *", decision: "review" }] } }),
    [],
  );
  const text = (policy) => checkScenario({ ...POLICY_BASE, policy }).join("\n");
  assert.match(text({ tier: "yolo" }), /policy\.tier 只能是 review\/ask\/full/);
  assert.match(text({ sandbox: "loose" }), /policy\.sandbox 只能是 strict\/permissive\/off/);
  assert.match(text({ tiers: "ask" }), /policy 未知键 tiers/);
  assert.match(text({ commands: [{ pattern: "x", decision: "maybe" }] }), /policy\.commands\[0\]/);
  assert.match(text({ commands: [{ pattern: "", decision: "allow" }] }), /policy\.commands\[0\]/);
  assert.match(text("ask"), /policy 需要对象/);
});

test("退役的 config.harness.permission_mode / permissions 被点名到新位置（不再静默回落）", () => {
  for (const key of ["permission_mode", "permissions"]) {
    const problems = checkScenario({ ...POLICY_BASE, config: { harness: { provider: "mock", [key]: key === "permissions" ? { allow: [] } : "read_only" } } });
    assert.ok(problems.some((p) => p.includes(`config.harness.${key} 已随旧三档权限模式退役`) && p.includes("policy:")), problems.join("\n"));
  }
});

// finding-727 P3-6：$outside 是跨运行持久目录，且宽松沙箱下被测产品会往里写。它若是符号链接，
// 整个链接目标就会变成可写 / 可删根——入口必须 fail-closed（与两个合成 vault 的白名单同族）。
test("$outside 根入口护栏：根是符号链接时写 / 删都抛 InfraError（整场 INVALID，finding-727 P3-6/P3-8）", async () => {
  const root = tmpRoot("outside-root-guard");
  useTmpEnv(root);
  const suiteOutside = path.join(root, "outside");
  const external = path.join(root, "external");
  fs.mkdirSync(external, { recursive: true });
  fs.writeFileSync(path.join(external, "keep.md"), "keep\n");
  fs.symlinkSync(external, suiteOutside, "dir");

  // 静态层：--check 同样报出（与运行期共用 resolveVaultActionPath → suiteOwnedRoots）。
  const problems = checkScenario({
    id: "outside-root-guard",
    item: 0,
    steps: [{ name: "写", do: "vaultWrite", file: path.join(suiteOutside, "new.md"), content: "x" }],
  });
  assert.ok(problems.some((p) => p.includes("符号链接")), JSON.stringify(problems));

  // 运行期：根异常是**本次运行环境不可用**，按 InfraError 上抛（runner 记 INVALID / 退出码 2），
  // 不是场景 FAIL——runScenario 只把 InfraError 上抛，drive() 因此直接 reject。
  await assert.rejects(
    () =>
      drive(root, {
        steps: [{ name: "写外部根", do: "vaultWrite", file: path.join(suiteOutside, "new.md"), content: "x\n" }],
      }),
    (e) => e instanceof InfraError && /符号链接/.test(e.message),
  );
  assert.equal(fs.existsSync(path.join(external, "new.md")), false, "不得写进符号链接目标");

  await assert.rejects(
    () => drive(root, { steps: [{ name: "删外部根", do: "vaultRm", file: path.join(suiteOutside, "keep.md") }] }),
    (e) => e instanceof InfraError && /符号链接/.test(e.message),
  );
  assert.ok(fs.existsSync(path.join(external, "keep.md")), "不得删符号链接目标里的文件");
});

// ── matcher：`/源码/flags` 的 flags 解析（editor.not "/^> /m" 旧构建假绿）──────────────────────
// 根因：旧 matcher 只认「首尾都是 /」才解正则；`/^> /m` 末尾是 m、不是 /，整串被当**字面子串**——
// 编辑器文本里永远不含 "/^> /m" ⇒ not 恒绿、has 恒红。
const quoteDoc = "正文\n> 引用行\n结尾";
test("matcher flags：/^> /m 命中多行文本的行首（has 判绿、not 判红）", () => {
  assert.equal(matcher("/^> /m").test(quoteDoc), true);
  const strippedDoc = "正文\n引用行\n结尾";
  assert.equal(matcher("/^> /m").test(strippedDoc), false, "反向必红：无引用前缀的文本不得命中");
});
test("matcher flags：不再把 /…/flags 整串当子串（旧口径复现）", () => {
  const legacy = (s) => (s.length > 1 && s.startsWith("/") && s.endsWith("/") ? new RegExp(s.slice(1, -1), "m") : { test: (v) => v.includes(s) });
  assert.equal(legacy("/^> /m").test(quoteDoc), false, "旧口径对带 > 的文本也判不命中（not 恒绿的根因）");
  assert.equal(matcher("/^> /m").test(quoteDoc), true, "新口径命中");
});
test("matcher flags：i / s / u 各自生效且有区分度", () => {
  assert.equal(matcher("/abc/i").test("xABCx"), true);
  assert.equal(matcher("/abc/").test("xABCx"), false, "无 i 时区分大小写");
  assert.equal(matcher("/a.b/s").test("a\nb"), true);
  assert.equal(matcher("/a.b/").test("a\nb"), false, "无 s 时 . 不跨行");
  assert.equal(matcher("/^\\u{1F600}$/u").test("😀"), true);
  assert.equal(matcher("/^.$/u").test("😀"), true);
  assert.equal(matcher("/^.$/").test("😀"), false, "无 u 时代理对是两个码元");
});
test("matcher flags：flag 组合与恒带 m（无 flag / 只写 i 时 ^ 仍按行锚）", () => {
  assert.equal(matcher("/^b/").test("a\nb"), true);
  assert.equal(matcher("/^B/i").test("a\nb"), true);
  assert.equal(matcher("/^B.c/is").test("a\nb\nc"), true);
  assert.equal(matcher("/^B.c/im").test("a\nb\nc"), false, "无 s：. 不跨行");
  assert.deepEqual(parsePatternString("/x/ims"), { kind: "regex", source: "x", flags: "mis" });
});
test("matcher flags：not 形态（用 test 取反）有区分度", () => {
  const m = matcher("/^> /m");
  assert.equal(!m.test("正文\n> 引用"), false, "有前缀时 not 必红");
  assert.equal(!m.test("正文\n引用"), true, "无前缀时 not 绿");
});
test("matcher：末尾不是纯 flag 字母的串仍是子串（路径不受影响）", () => {
  assert.equal(parsePatternString("/usr/local").kind, "substring");
  assert.equal(parsePatternString("/etc/hosts").kind, "substring");
  assert.equal(parsePatternString("/tmp").kind, "substring");
  assert.equal(matcher("/usr/local").test("see /usr/local/bin"), true);
  assert.equal(parsePatternString("/abc/").kind, "regex");
});
test("matcher flags：不支持 / 重复的 flag 与非法源码一律报错，不降级成子串", () => {
  for (const bad of ["/x/g", "/x/y", "/x/d", "/x/v", "/x/mm", "/x/ig", "/(/m", "/(/"]) {
    assert.equal(parsePatternString(bad).kind, "error", bad);
    assert.throws(() => matcher(bad), /无法解析/, bad);
  }
});
test("checkScenario：--check 对无法解析的 /…/flags 报 problem，合法写法不报", () => {
  const mk = (editor) => ({ id: "t", item: 1, steps: [{ do: "settle", expect: [{ editor }] }] });
  const p1 = checkScenario(mk({ not: "/^> /g" }));
  assert.ok(p1.some((p) => /无法解析/.test(p)), JSON.stringify(p1));
  const p2 = checkScenario(mk({ has: "/(/m" }));
  assert.ok(p2.some((p) => /无法解析/.test(p)), JSON.stringify(p2));
  assert.equal(checkScenario(mk({ not: "/^> /m" })).filter((p) => /无法解析/.test(p)).length, 0);
  assert.equal(checkScenario(mk({ has: "/usr/local" })).filter((p) => /无法解析/.test(p)).length, 0);
});

test("matcher：源码含未转义 / 的多段路径按子串（/usr/local/sim 不被当 flags=sim）", () => {
  for (const p of ["/usr/local/sim", "/opt/a/mu", "/tmp/x/is"]) {
    assert.equal(parsePatternString(p).kind, "substring", p);
  }
  assert.equal(matcher("/usr/local/sim").test("cd /usr/local/sim"), true);
  assert.equal(matcher("/usr/local/sim").test("usr local"), false, "反向必红：不得退化成正则 usr/local");
  // 转义的 \/ 与类内的 / 仍是正则
  assert.deepEqual(parsePatternString("/a\\/b/i"), { kind: "regex", source: "a\\/b", flags: "mi" });
  assert.equal(parsePatternString("/[/]x/m").kind, "regex");
  // 已知边界：两段路径末段纯 m/i/s/u 字母（/home/sim）无法与「正则 home + flags sim」区分，按正则；路径请写 /\\/home\\/sim/
  assert.equal(parsePatternString("/home/sim").kind, "regex");
  // 无 flag 后缀的 /a/b/ 仍是正则源码 a/b（866 的 '/notes/Alpha\\.md|…/' 即此形态）
  assert.deepEqual(parsePatternString("/notes/a/"), { kind: "regex", source: "notes/a", flags: "m" });
  assert.equal(matcher("/notes/Alpha\\.md|x/").test("notes/Alpha.md"), true);
});
test("checkScenario：ax.notInValue 的 /…/flags 写错在 --check 报 problem", () => {
  const mk = (ax) => ({ id: "t", item: 1, steps: [{ do: "settle", expect: [{ ax }] }] });
  const p = checkScenario(mk({ scope: {}, order: ["a"], notInValue: "/x/g" }));
  assert.ok(p.some((x) => /notInValue.*无法解析/.test(x)), JSON.stringify(p));
});


test("原独立执行器：跨库收口时同一行重复、跨行重复与正文缺失均不能通过", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vault-reply-check-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(repoRoot(), "scripts/acceptance/scenarios/253-harness-vault-activity.md");
  const scenario = await loadScenario(file);
  const expect = scenario.steps.at(-1).expect.filter(item => item.ax);
  const marker = "VAULT3-A 第一片。";
  const row = `- [1] AXStaticText = "${marker}VAULT3-B 第二片。"`;
  for (const [kind, text, failures] of [
    ["完整", row, []],
    ["同一行", row.replace(marker, `${marker}中间文字${marker}`), [/同一行/]],
    ["不同节点", row + "\n" + row.replace("[1]", "[2]"), [/重复消息/]],
    ["缺开头", row.replace(marker, ""), [/回答完整/, /重复消息/]],
  ]) {
    let reads = 0;
    const cu = { state: async () => { reads++; return { text }; } };
    const result = await drive(root, { file, steps: [{ name: "收口", do: "none", expect }] }, { cu });
    const rejected = result.records.filter(item => !item.ok);
    assert.equal(result.status, failures.length ? "FAIL" : "PASS", kind);
    assert.equal(reads, 1, "同一步不能混用两次界面读数");
    assert.equal(rejected.length, failures.length, kind);
    failures.forEach((pattern, i) => assert.match(rejected[i].label, pattern, kind));
  }
});

// ───── 后台跑道前台守卫（change background-acceptance-lanes-dec20 §4.3）─────
test("前台守卫：后台跑道里前台变成被测实例 ⇒ 整场 INVALID（InfraError），并写明是哪一步", async () => {
  const root = tmpRoot("lane-guard");
  const ctx = stubCtx(root, { pid: 77, lane: "background", readFrontmostPid: () => 77 });
  await assert.rejects(
    runScenario(ctx, {
      id: "guard",
      item: 0,
      title: "守卫",
      file: path.join(root, "g.md"),
      steps: [{ name: "第一步", do: "sleep", ms: 1 }],
    }),
    (e) => e instanceof InfraError && /后台跑道前台守卫触发：步骤「基线」（启动稳定后的基线采样）前台变成了被测实例/.test(e.message),
  );
  assert.ok(ctx.evidence.records.some((r) => r.label === "[运行环境无效]"));
});

test("前台守卫：动作前后各采样一次，分开归因（之前 / 之后），基线落证据", async () => {
  const mkScenario = (root) => ({ id: "guard3", item: 0, title: "守卫", file: path.join(root, "g.md"), steps: [{ name: "步", do: "sleep", ms: 1 }] });
  const seq = (values) => {
    let i = 0;
    return () => values[Math.min(i++, values.length - 1)];
  };
  const root = tmpRoot("lane-guard-seq");
  // 基线 5、动作前 5、动作后 77 ⇒ 「之后」
  const after = stubCtx(root, { pid: 77, lane: "background", readFrontmostPid: seq([5, 5, 77]) });
  await assert.rejects(runScenario(after, mkScenario(root)), /步骤「步」之后前台变成了被测实例/);
  // 基线 5、动作前 77 ⇒ 「之前」（这一步之前前台就被别的原因抢了）
  const before = stubCtx(root, { pid: 77, lane: "background", readFrontmostPid: seq([5, 77]) });
  await assert.rejects(runScenario(before, mkScenario(root)), /步骤「步」之前前台变成了被测实例/);
  // 全程别的 app：通过，且基线读数落了证据
  const ok = stubCtx(root, { pid: 77, lane: "background", readFrontmostPid: () => 5 });
  assert.equal((await runScenario(ok, mkScenario(root))).status, "PASS");
  assert.ok(ok.evidence.records.some((r) => r.kind === "note" && /前台守卫基线：前台 pid 5/.test(r.text)));
});

test("前台守卫：前台是别的 app 放行；读不到前台算触发；前台跑道不设守卫（反向对照）", async () => {
  const root = tmpRoot("lane-guard-ok");
  const scenario = { id: "guard2", item: 0, title: "守卫", file: path.join(root, "g.md"), steps: [{ name: "s", do: "sleep", ms: 1 }] };
  const ok = stubCtx(root, { pid: 77, lane: "background", readFrontmostPid: () => 5 });
  assert.equal((await runScenario(ok, scenario)).status, "PASS");
  const unreadable = stubCtx(root, { pid: 77, lane: "background", readFrontmostPid: () => null });
  await assert.rejects(runScenario(unreadable, scenario), /读不到前台/);
  const fg = stubCtx(root, { pid: 77, lane: "foreground", readFrontmostPid: () => 77 });
  assert.equal((await runScenario(fg, scenario)).status, "PASS", "前台跑道里被测实例本来就该在前台");
});
// ── 通知中心面板开合的只读判定（2026-12-20 场景 170 人工模式 INVALID） ─────────────────
import {
  classifyNotificationCenterPanel,
  parseNotificationCenterPanelFacts,
  toggleNotificationCenter,
  describeProbeFailure,
} from "./execute.mjs";

test("describeProbeFailure：超时与非零退出都留错误原文（swift 探针回退时进证据）", () => {
  assert.match(describeProbeFailure({ signal: "SIGTERM", message: "spawnSync /usr/bin/swift ETIMEDOUT", stderr: "" }), /^超时/);
  const t = describeProbeFailure({ status: 1, message: "Command failed", stderr: "读 AXWindows 失败：-25204" });
  assert.match(t, /退出码 1/);
  assert.match(t, /-25204/);
});

// 2026-12-20 macOS 27.3 面板关闭态的只读探查原样（ax-nc-panel.swift 输出）：常驻全屏窗 + 在屏提醒条目。
const NC_CLOSED_27_3 = '{"subrole":"AXSystemDialog","w":1512,"h":982,"overlayW":0,"overlayH":0,"scrollItems":3}';

test("classifyNotificationCenterPanel：27.3 常驻窗 + 0×0 overlay 判关闭，条目在场也不算打开", () => {
  const v = classifyNotificationCenterPanel(parseNotificationCenterPanelFacts(NC_CLOSED_27_3));
  assert.equal(v.open, false);
  assert.match(v.why, /0×0/);
  assert.equal(
    classifyNotificationCenterPanel(parseNotificationCenterPanelFacts(NC_CLOSED_27_3.replace('"overlayW":0,"overlayH":0', '"overlayW":360,"overlayH":700'))).open,
    true,
  );
  assert.equal(classifyNotificationCenterPanel([]).open, false, "无窗口 = 关闭");
  assert.equal(classifyNotificationCenterPanel([{ w: 400, h: 900, overlayW: -1, overlayH: -1, scrollItems: 0 }]).open, true, "无 overlay 元素沿用旧判据");
  assert.equal(classifyNotificationCenterPanel(parseNotificationCenterPanelFacts("{坏")).open, null);
});

test("classifyNotificationCenterPanel：27.3 真机对照——editorButton 为准，overlay 0×0 不再误判关闭", () => {
  const open = '{"subrole":"AXSystemDialog","w":1512,"h":982,"overlayW":0,"overlayH":0,"scrollItems":3,"editorButton":true}';
  const alertOnly = '{"subrole":"AXSystemDialog","w":1512,"h":982,"overlayW":0,"overlayH":0,"scrollItems":3,"editorButton":false}';
  assert.equal(classifyNotificationCenterPanel(parseNotificationCenterPanelFacts(open)).open, true, "打开态：有编辑按钮");
  assert.equal(classifyNotificationCenterPanel(parseNotificationCenterPanelFacts(alertOnly)).open, false, "常驻提醒窗：无编辑按钮 = 收起");
  assert.equal(classifyNotificationCenterPanel([]).open, false, "无窗口 = 收起");
});

function ncHarness(states) {
  const notes = [];
  const clicks = [];
  let i = 0;
  return {
    notes,
    clicks,
    opts: {
      evidence: { record: (e) => notes.push(e.text ?? "") },
      ncPid: 1,
      pollMs: 1,
      readPanel: async () => ({ open: states[Math.min(i++, states.length - 1)], why: "fake" }),
      findClock: async () => ({ pid: 2, host: "MenuBarAgent", node: { index: 9, raw: "Clock" } }),
    },
    cu: { click: async (pid, o) => clicks.push([pid, o.index]), pressKey: async () => {} },
  };
}

test("closeNotificationCenter：面板本就关闭（人工点完横幅）⇒ 只读判定后跳过，不点时钟", async () => {
  const h = ncHarness([false]);
  const r = await toggleNotificationCenter(h.cu, { want: false, action: "closeNotificationCenter", ...h.opts });
  assert.equal(r, "notification-center-closed");
  assert.deepEqual(h.clicks, [], "面板已关时点时钟会反把它打开");
  assert.ok(h.notes.some((n) => n.includes("无需点击")));
});

test("closeNotificationCenter：面板确实打开 ⇒ 点时钟并核实关闭", async () => {
  const h = ncHarness([true, true, false]);
  const r = await toggleNotificationCenter(h.cu, { want: false, action: "closeNotificationCenter", ...h.opts });
  assert.equal(r, "notification-center-closed");
  assert.deepEqual(h.clicks, [[2, 9]]);
});

test("adoptRelaunchedPid：重新附着后 ctx.pid 切到新实例（AX/截图读新 pid）", () => {
  const ctx = { pid: 24171 };
  const vars = {};
  adoptRelaunchedPid(ctx, vars, 24261);
  assert.equal(ctx.pid, 24261);
  assert.equal(vars.cronRelaunchPid, 24261);
});

test("252：count 判据里含 .* 的模式必须是 /正则/ 形态（子串形态永不命中，exact:0 还会空过）", () => {
  const md = fs.readFileSync(path.join(repoRoot(), "scripts/acceptance/scenarios/252-cron-click-after-exit.md"), "utf8");
  for (const m of md.matchAll(/pattern:\s*'([^']*\.\*[^']*)'/g)) {
    assert.equal(parsePatternString(m[1]).kind, "regex", m[1]);
  }
  const line = '{"action":"run","event":"cron_click","level":"info","ok":"true","source":"relaunch","task":"t"}';
  assert.ok(matcher('/"action":"run","event":"cron_click".*"ok":"true".*"source":"relaunch"/').test(line));
  assert.ok(!matcher('"action":"run","event":"cron_click".*"ok":"true"').test(line));
});

// ── 验收专用「模拟 tap」探针（change add-acceptance-tap-probe-dec23）───────────────────────

test("do: simulateNotificationTap（静态）：形状判据与运行期同一份（缺 task/requestId、未知键、非法 kind/source/timeoutMs 各自必红）", () => {
  const errs = (spec) =>
    checkScenario({
      id: "tap-probe",
      item: 0,
      steps: [{ name: "模拟 tap", do: "simulateNotificationTap", ...spec }],
    });
  assert.deepEqual(errs({ task: "acc-x" }), [], "只给 task 合法");
  assert.deepEqual(errs({ requestId: "lumir-cron-acc-x-trigger-1" }), [], "只给 requestId 合法");
  assert.ok(errs({}).some((p) => p.includes("至少一项")), "两者都不给必须判红");
  assert.ok(errs({ task: "  " }).some((p) => p.includes("至少一项")), "空 task 且无 requestId 归入「至少一项」");
  assert.ok(
    errs({ task: "  ", requestId: "lumir-cron-acc-x-trigger-1" }).some((p) => p.includes("task 需要非空字符串")),
    "给了 requestId 时，空 task 仍必须判红（否则会静默忽略 task 去点显式 id）",
  );
  assert.ok(errs({ task: "acc-x", kind: "weird" }).some((p) => p.includes("kind 只能是")), "非法 kind 必须判红");
  assert.ok(errs({ task: "acc-x", source: "os" }).some((p) => p.includes("source 只能是")), "非法 source 必须判红");
  assert.ok(errs({ task: "acc-x", timeoutMs: 0 }).some((p) => p.includes("timeoutMs")), "非正整数 timeoutMs 必须判红");
  assert.ok(errs({ task: "acc-x", target: { x: 1 } }).some((p) => p.includes("未知键")), "拼错的键必须判红（拼错即静默不生效）");
  // 运行期规格与静态判据同源：同一份 simulateTapProblem。
  assert.equal(simulateTapProblem({ task: "acc-x", kind: "result" }), null);
  assert.deepEqual(simulateTapSpec({ task: "acc-x" }), {
    task: "acc-x",
    kind: "trigger",
    requestId: null,
    source: null,
    timeoutMs: 20_000,
  });
  assert.throws(() => simulateTapSpec({}), /至少一项/);
});

test("台账取 request_id：按 task + kind 过滤；同任务同种类多条时取尾部毫秒最大的一条（反向：别的任务 / 别的种类不得命中）", () => {
  const state = {
    notices: {
      "lumir-cron-acc-a-trigger-1700000000001": { task: "acc-a", kind: "trigger", date: "2026-12-23" },
      "lumir-cron-acc-a-trigger-1700000000009": { task: "acc-a", kind: "trigger", date: "2026-12-23" },
      "lumir-cron-acc-a-result-1700000000005": { task: "acc-a", kind: "result", date: "2026-12-23" },
      "lumir-cron-acc-b-trigger-1700000000999": { task: "acc-b", kind: "trigger", date: "2026-12-23" },
    },
  };
  assert.equal(pickNoticeRequestId(state, { task: "acc-a", kind: "trigger" }).requestId, "lumir-cron-acc-a-trigger-1700000000009");
  assert.equal(pickNoticeRequestId(state, { task: "acc-a", kind: "result" }).requestId, "lumir-cron-acc-a-result-1700000000005");
  assert.equal(pickNoticeRequestId(state, { task: "acc-b", kind: "trigger" }).requestId, "lumir-cron-acc-b-trigger-1700000000999");
  assert.equal(pickNoticeRequestId(state, { task: "acc-c", kind: "trigger" }).requestId, null, "别的任务不得命中");
  assert.equal(pickNoticeRequestId(state, { task: "acc-a", kind: "failure" }).requestId, null, "别的种类不得命中");
  assert.equal(pickNoticeRequestId({}, { task: "acc-a" }).requestId, null, "空台账不得编造 id");
  assert.deepEqual(pickNoticeRequestId(state, { task: "acc-a", kind: "trigger" }).candidates.length, 2);
});

test("探针回执：ok=true 且 id 相符才放行；ok=false / id 不符 / 超时各自判 INVALID（InfraError，不是产品 FAIL）", async () => {
  const root = tmpRoot("tap-probe-receipt");
  const receiptPath = path.join(root, "receipt.json");
  const noSleep = async () => {};
  fs.writeFileSync(receiptPath, JSON.stringify({ id: "p1", ok: true, action: "tap" }));
  const got = await waitForTapProbeReceipt({ receiptPath, id: "p1", timeoutMs: 1000, sleepFn: noSleep });
  assert.equal(got.action, "tap");

  fs.writeFileSync(receiptPath, JSON.stringify({ id: "p2", ok: false, error: "request_id 为空" }));
  await assert.rejects(
    () => waitForTapProbeReceipt({ receiptPath, id: "p2", timeoutMs: 1000, sleepFn: noSleep }),
    (e) => e instanceof InfraError && /request_id 为空/.test(e.message),
    "探针拒绝触发必须判 INVALID 并带出原因",
  );

  fs.writeFileSync(receiptPath, JSON.stringify({ id: "other", ok: true }));
  await assert.rejects(
    () => waitForTapProbeReceipt({ receiptPath, id: "p3", timeoutMs: 1000, sleepFn: noSleep }),
    (e) => e instanceof InfraError && /id 不符/.test(e.message),
    "残留回执不得被当成本次注入的确认",
  );

  await assert.rejects(
    () => waitForTapProbeReceipt({ receiptPath: path.join(root, "none.json"), id: "p4", timeoutMs: 30, sleepFn: noSleep }),
    (e) => e instanceof InfraError && /没有回执/.test(e.message),
    "探针缺席（等不到回执）必须判 INVALID",
  );
});

test("do: simulateNotificationTap（动作级）：从台账取 request_id → 原子写触发文件 → 等回执；探针缺席判 INVALID", async (t) => {
  const root = tmpRoot("tap-probe-action");
  useTmpEnv(root);
  const previousBundle = process.env.LUMIR_ACCEPTANCE_BUNDLE;
  process.env.LUMIR_ACCEPTANCE_BUNDLE = path.join(root, "Lumir.app");
  const envLumir = path.join(root, "env", "lumir");
  fs.mkdirSync(envLumir, { recursive: true });
  fs.writeFileSync(
    path.join(envLumir, "cron-state.json"),
    JSON.stringify({
      notices: {
        "lumir-cron-acc-tap-trigger-1700000000001": { task: "acc-tap", kind: "trigger", date: "2026-12-23" },
        "lumir-cron-acc-tap-trigger-1700000000007": { task: "acc-tap", kind: "trigger", date: "2026-12-23" },
      },
    }),
  );
  // 假探针：读到触发文件就按协议删掉它并写回执（真探针在 Rust 侧，行为同形）。
  const seen = [];
  const timer = setInterval(() => {
    const triggerPath = path.join(envLumir, TAP_PROBE_TRIGGER_FILE);
    if (!fs.existsSync(triggerPath)) return;
    const trigger = JSON.parse(fs.readFileSync(triggerPath, "utf8"));
    seen.push(trigger);
    fs.rmSync(triggerPath);
    fs.writeFileSync(path.join(envLumir, TAP_PROBE_RECEIPT_FILE), JSON.stringify({ id: trigger.id, ok: true, action: "tap" }));
  }, 20);
  try {
    const ctx = stubCtx(root);
    const { status } = await runScenario(ctx, {
      id: "tap-probe-action",
      item: 0,
      title: "模拟 tap 动作级",
      file: path.join(root, "tap-probe.md"),
      steps: [
        { name: "模拟点击", do: "simulateNotificationTap", task: "acc-tap", kind: "trigger", timeoutMs: 5000 },
      ],
    });
    assert.equal(status, "PASS", `注入应成功，实际：${JSON.stringify(ctx.evidence.records)}`);
    assert.equal(seen.length, 1, `触发文件应只被消费一次，实际 ${seen.length} 次`);
    assert.equal(seen[0].request_id, "lumir-cron-acc-tap-trigger-1700000000007", "应取台账里最新那条");
    assert.equal(seen[0].action, UN_DEFAULT_ACTION_IDENTIFIER, "动作标识按系统默认动作原样交给归一化");
    assert.equal(fs.existsSync(path.join(envLumir, TAP_PROBE_TRIGGER_FILE)), false, "触发文件用掉即删");

    // 反向必红：没有探针（构建没带 feature）⇒ 等不到回执 ⇒ INVALID，不是 PASS 也不是产品 FAIL。
    const root2 = tmpRoot("tap-probe-absent");
    useTmpEnv(root2);
    const envLumir2 = path.join(root2, "env", "lumir");
    fs.mkdirSync(envLumir2, { recursive: true });
    fs.writeFileSync(
      path.join(envLumir2, "cron-state.json"),
      JSON.stringify({ notices: { "lumir-cron-acc-tap-trigger-1": { task: "acc-tap", kind: "trigger", date: "2026-12-23" } } }),
    );
    const ctx2 = stubCtx(root2);
    await assert.rejects(
      () =>
        runScenario(ctx2, {
          id: "tap-probe-absent",
          item: 0,
          title: "探针缺席",
          file: path.join(root2, "tap-probe.md"),
          steps: [{ name: "模拟点击", do: "simulateNotificationTap", task: "acc-tap", timeoutMs: 200 }],
        }),
      (e) => e instanceof InfraError && /没有回执/.test(e.message),
      "探针缺席必须判 INVALID",
    );
  } finally {
    clearInterval(timer);
    if (previousBundle === undefined) delete process.env.LUMIR_ACCEPTANCE_BUNDLE;
    else process.env.LUMIR_ACCEPTANCE_BUNDLE = previousBundle;
  }
});

// ---------------------------------------------------------------------------
// 场景 1333–1335（change add-cron-cross-vault-run-dec21 §6.3）新文件断言的反向必红实测（离线）。
// 判定本体与真机同一条：file.jsonl → findJsonlRecord（字段序无关）、file.count → matcher + 出现次数、
// file.has → matcher 子串。逐条：正确合成输入判绿、必须让它 FAIL 的变异输入判红，两次读数进证据。
// 全在 os.tmpdir() 下跑，不碰真机 / 验收 vault。
// ---------------------------------------------------------------------------

/** 一条 JSONL 日志行（logging.rs 的 field_text 把布尔/数值转字符串，字段按字母序落盘）。 */
function cronLogLine(fields) {
  return `${JSON.stringify(fields)}\n`;
}

/** 红/绿对子：同一判据分别喂正确输入（判绿）与变异输入（判红）。 */
async function redGreen(root, label, expectSpec, { green, red }) {
  const runCase = (name, content) =>
    drive(root, {
      steps: [
        { name, do: "vaultWrite", file: "probe.jsonl", content },
        { name: label, expect: [{ label, file: { path: "probe.jsonl", ...expectSpec } }] },
      ],
    });
  const g = await runCase("正确输入", green);
  assert.equal(g.status, "PASS", `${label}：正确输入应判绿，实际 ${JSON.stringify(g.records)}`);
  const r = await runCase("变异输入", red);
  assert.equal(r.status, "FAIL", `${label}：变异输入必须判红，实际 ${JSON.stringify(r.records)}`);
  assert.ok(r.records.some((rec) => !rec.ok), `${label}：应有一条 FAIL 记录`);
}

test("反向必红 1333：cron_run_started / cron_run_finished 的 jsonl 判据（task 错 / ok 不符都判红）", async () => {
  const root = tmpRoot("rr-1333-run");
  useTmpEnv(root);
  await redGreen(root, "cron_run_started", { jsonl: { event: "cron_run_started", task: "acc-cron-cross-silent" } }, {
    green: cronLogLine({ event: "cron_run_started", task: "acc-cron-cross-silent" }),
    red: cronLogLine({ event: "cron_run_started", task: "acc-cron-cross-run" }),
  });
  await redGreen(root, "cron_run_finished ok=true", { jsonl: { event: "cron_run_finished", task: "acc-cron-cross-silent", ok: "true" } }, {
    green: cronLogLine({ event: "cron_run_finished", ok: "true", task: "acc-cron-cross-silent" }),
    red: cronLogLine({ event: "cron_run_finished", ok: "false", task: "acc-cron-cross-silent" }),
  });
});

test("反向必红 1333：silent 零通知 count=0、A 目录不含 prompt count=0、会话留存含 prompt（注入即红）", async () => {
  const root = tmpRoot("rr-1333-count");
  useTmpEnv(root);
  await redGreen(root, "全程零 cron_notified", { count: { pattern: '"event":"cron_notified"', exact: 0 } }, {
    green: cronLogLine({ event: "cron_run_started", task: "t" }) + cronLogLine({ event: "cron_run_finished", ok: "true", task: "t" }),
    red: cronLogLine({ event: "cron_notified", kind: "result", task: "t" }),
  });
  await redGreen(root, "A 目录不含跨 vault prompt", { count: { pattern: "CRON-CROSS-SILENT-PROBE", exact: 0 } }, {
    green: cronLogLine({ event: "cron_run_finished", ok: "true", task: "t" }),
    red: '"CRON-CROSS-SILENT-PROBE" 落进 A 的会话\n',
  });
  await redGreen(root, "会话留存含 prompt（has）", { has: "CRON-CROSS-SILENT-PROBE" }, {
    green: '{"text":"CRON-CROSS-SILENT-PROBE 在 B 里运行"}\n',
    red: '{"text":"别的 prompt"}\n',
  });
});

test("反向必红 1334：cron_notified(kind=result) 命中，kind=trigger 正则与 result 有区分度", async () => {
  const root = tmpRoot("rr-1334-notify");
  useTmpEnv(root);
  await redGreen(root, "结果通知 kind=result", { jsonl: { event: "cron_notified", kind: "result" } }, {
    green: cronLogLine({ event: "cron_notified", kind: "result", task: "acc-cron-cross-run" }),
    red: cronLogLine({ event: "cron_notified", kind: "trigger", task: "acc-cron-cross-run" }),
  });
  // 1334 的「不投到点通知」用正则 count=0：正则必须命中 trigger、放过 result（区分度）。
  const triggerCount = { count: { pattern: '/^.*"event":"cron_notified".*"kind":"trigger".*$/', exact: 0 } };
  await redGreen(root, "无到点通知（正则 count=0）", triggerCount, {
    green: cronLogLine({ event: "cron_notified", kind: "result", task: "acc-cron-cross-run" }),
    red: cronLogLine({ event: "cron_notified", kind: "trigger", task: "acc-cron-cross-run" }),
  });
});

test("反向必红 1335：cron_run_skipped(vault_unregistered)、零 started、零 last_fired", async () => {
  const root = tmpRoot("rr-1335-skip");
  useTmpEnv(root);
  await redGreen(root, "未登记跳过", { jsonl: { event: "cron_run_skipped", task: "acc-cron-cross-fresh", reason: "vault_unregistered" } }, {
    green: cronLogLine({ event: "cron_run_skipped", reason: "vault_unregistered", task: "acc-cron-cross-fresh" }),
    red: cronLogLine({ event: "cron_run_skipped", reason: "busy", task: "acc-cron-cross-fresh" }),
  });
  await redGreen(root, "不发起运行（零 started）", { count: { pattern: '"event":"cron_run_started"', exact: 0 } }, {
    green: cronLogLine({ event: "cron_run_skipped", reason: "vault_unregistered", task: "t" }),
    red: cronLogLine({ event: "cron_run_started", task: "t" }),
  });
  await redGreen(root, "不写 last_fired（零）", { count: { pattern: '"last_fired"', exact: 0 } }, {
    green: '{"tasks":{}}\n',
    red: '{"last_fired":"2026-12-21","tasks":{}}\n',
  });
});

// ---------------------------------------------------------------------------
// `count` 的口径：整篇内容里的**出现次数**（1340 / 1341 / 1343 的被拒记录现场，2026-12-29 r2）。
// 旧实现按行计数（`content.split("\n").filter((line) => m.test(line))`），跨行正则在任何单行上
// 都不成立 ⇒ 恒 0，「等第 N 条被拒记录落记录」永远超时；同一份状态文件上的 `has` 变体（1338）成立。
// 判据跑在**真实记录形态**上（serde pretty 的 cron-state.json），每条都配一个必须判红的反例。
// ---------------------------------------------------------------------------

/** 场景 1340 / 1341 / 1343 的 `waitForFile.count.pattern` 原文（测试逐字对齐场景文件）。 */
const REJECTED_FAILURE_PATTERN =
  '/"failure":\\s*\\{\\s*(?:"step":\\s*"start",\\s*"reason":\\s*"approval_required_for_script"|"reason":\\s*"approval_required_for_script",\\s*"step":\\s*"start")\\s*\\}/';

/** cron-state.json 的真实形态：`runs` 按任务 id 分组，serde pretty（2 空格缩进）。 */
function cronStateJson(runs) {
  return `${JSON.stringify({ version: 2, tasks: { "acc-script": { last_fired: "2026-12-29 21:20" } }, runs: { "acc-script": runs } }, null, 2)}\n`;
}

const REJECTED_RUN = {
  started_at: 1798550505725,
  source: "manual",
  status: "failed",
  failure: { step: "start", reason: "approval_required_for_script" },
};
const COMPLETED_RUN = { started_at: 1798550505726, source: "manual", status: "completed", failure: null };

test("反向必红 1340/1341/1343：被拒记录（跨行 failure 对象）按整篇内容数出现次数，缺记录 / 换原因码必须判红", async () => {
  const root = tmpRoot("rr-1340-count");
  useTmpEnv(root);
  // 判据与场景文件同一份：三个场景的 waitForFile.count.pattern 逐字相等。
  for (const file of ["1340-cron-script-hand-edit-net.md", "1341-cron-script-hand-edit-scope.md", "1343-cron-script-narrow-then-widen.md"]) {
    const scenario = await loadScenario(path.join(repoRoot(), "scripts/acceptance/scenarios", file));
    const waits = scenario.steps.filter((step) => step.do === "waitForFile" && step.waitForFile?.count !== undefined);
    const rejectedWaits = waits.filter((step) => step.waitForFile.count.pattern === REJECTED_FAILURE_PATTERN);
    assert.ok(rejectedWaits.length > 0, `${file} 应有以被拒记录为 count.pattern 的 waitForFile（判据与本测试同一份）`);
    for (const step of rejectedWaits) {
      assert.ok(Number.isInteger(step.waitForFile.count.exact) && step.waitForFile.count.exact >= 1, `${file} 的被拒记录 exact 应为正整数`);
    }
  }
  // file.count：N 条被拒记录 ⇒ N 次；少一条必须判红。
  await redGreen(root, "第 1 条被拒记录", { count: { pattern: REJECTED_FAILURE_PATTERN, exact: 1 } }, {
    green: cronStateJson([REJECTED_RUN]),
    red: cronStateJson([COMPLETED_RUN]),
  });
  await redGreen(root, "第 3 条被拒记录", { count: { pattern: REJECTED_FAILURE_PATTERN, exact: 3 } }, {
    green: cronStateJson([REJECTED_RUN, REJECTED_RUN, REJECTED_RUN]),
    red: cronStateJson([REJECTED_RUN, REJECTED_RUN]),
  });
  // 区分度：原因码换成 fingerprint_mismatch（1338 的被拒原因）必须判红。
  await redGreen(root, "原因码不同", { count: { pattern: REJECTED_FAILURE_PATTERN, exact: 1 } }, {
    green: cronStateJson([REJECTED_RUN]),
    red: cronStateJson([{ ...REJECTED_RUN, failure: { step: "start", reason: "fingerprint_mismatch" } }]),
  });
  // 字段序 reason → step 也命中（模式里两种序都写了）。
  const reversed = await drive(root, {
    steps: [
      { name: "写反序字段", do: "vaultWrite", file: "probe.jsonl", content: cronStateJson([{ ...REJECTED_RUN, failure: { reason: "approval_required_for_script", step: "start" } }]) },
      { name: "反序字段", expect: [{ label: "反序字段", file: { path: "probe.jsonl", count: { pattern: REJECTED_FAILURE_PATTERN, exact: 1 } } }] },
    ],
  });
  assert.equal(reversed.status, "PASS", `reason → step 的字段序也应命中，实际：${JSON.stringify(reversed.records)}`);

  // waitForFile.count：同一条判据走等待路径；等不到的记录如实超时判红。
  const hit = await drive(root, {
    steps: [
      { name: "写状态", do: "vaultWrite", file: "cron-state.json", content: cronStateJson([REJECTED_RUN, REJECTED_RUN]) },
      { name: "等第 2 条被拒记录", do: "waitForFile", waitForFile: { path: "cron-state.json", count: { pattern: REJECTED_FAILURE_PATTERN, exact: 2 } }, timeoutMs: 2000 },
    ],
  });
  assert.equal(hit.status, "PASS", `已落盘的两条被拒记录应立即成立，实际：${JSON.stringify(hit.records)}`);
  const miss = await drive(root, {
    steps: [
      { name: "写只有成功记录的状态", do: "vaultWrite", file: "cron-state.json", content: cronStateJson([COMPLETED_RUN]) },
      { name: "等不会来的被拒记录", do: "waitForFile", waitForFile: { path: "cron-state.json", count: { pattern: REJECTED_FAILURE_PATTERN, exact: 1 } }, timeoutMs: 300 },
    ],
  });
  assert.equal(miss.status, "FAIL", "没有被拒记录时等待必须超时判红（不静默放过）");
  const missFail = miss.records.find((r) => !r.ok && r.label.includes("等不会来的被拒记录"));
  assert.ok(missFail, `应落一条动作 FAIL，实际：${JSON.stringify(miss.records)}`);
  assert.match(missFail.detail ?? "", /超时/);
});

test("count 口径：单行判据与旧的按行计数同值（JSONL 一行一事件、行锚 ^…$ 仍按行），一行多次按出现次数算", async () => {
  const root = tmpRoot("count-single-line");
  useTmpEnv(root);
  // JSONL 一行一事件：两条 started ⇒ 2（与按行计数同值）；换成 finished 必须判红。
  await redGreen(root, "两条 started", { count: { pattern: '"event":"cron_run_started"', exact: 2 } }, {
    green: cronLogLine({ event: "cron_run_started", task: "a" }) + cronLogLine({ event: "cron_run_started", task: "b" }),
    red: cronLogLine({ event: "cron_run_started", task: "a" }) + cronLogLine({ event: "cron_run_finished", task: "a" }),
  });
  // README 的跨行保护写法（行锚）：两条 trigger ⇒ 2，result 行不算。
  await redGreen(root, "两条 trigger（行锚）", { count: { pattern: '/^.*"event":"cron_notified".*"kind":"trigger".*$/', exact: 2 } }, {
    green: cronLogLine({ event: "cron_notified", kind: "trigger", task: "a" }) + cronLogLine({ event: "cron_notified", kind: "result", task: "a" }) + cronLogLine({ event: "cron_notified", kind: "trigger", task: "b" }),
    red: cronLogLine({ event: "cron_notified", kind: "trigger", task: "a" }) + cronLogLine({ event: "cron_notified", kind: "result", task: "a" }),
  });
  // exact: 0 仍是「全文一次都没出现」。
  await redGreen(root, "零 started", { count: { pattern: '"event":"cron_run_started"', exact: 0 } }, {
    green: cronLogLine({ event: "cron_run_finished", task: "a" }),
    red: cronLogLine({ event: "cron_run_started", task: "a" }),
  });
  // 一行里出现两次 ⇒ 2（旧口径按行只算 1）：口径就是「出现次数」，不是「命中行数」。
  const twice = await drive(root, {
    steps: [
      { name: "写一行两次", do: "vaultWrite", file: "twice.jsonl", content: '{"a":"X","b":"X"}\n' },
      { name: "一行两次", expect: [{ label: "一行两次", file: { path: "twice.jsonl", count: { pattern: "X", exact: 2 } } }] },
      { name: "一行两次按行数算就红", expect: [{ label: "一行两次按行数算就红", file: { path: "twice.jsonl", count: { pattern: "X", exact: 1 } } }] },
    ],
  });
  assert.deepEqual(twice.records.map((r) => r.ok), [true, false], `一行两次应判 2 次、exact:1 应判红，实际：${JSON.stringify(twice.records)}`);
});

test("脚本结果通知沿用真投递，模拟点击必须打开任务列表且不能恢复会话", async () => {
  const root = tmpRoot("script-result-tap");
  useTmpEnv(root);
  const scenario = await loadScenario(path.join(repoRoot(), "scripts/acceptance/scenarios/1336-cron-script-run-then-notify.md"));
  const steps = scenario.steps;
  const tap = steps.findIndex((step) => step.do === "simulateNotificationTap");
  assert.ok(tap > 0 && steps.slice(0, tap).some((step) => step.do === "waitForNotification"), "先验证实际投递，再走模拟 tap");
  assert.ok(!steps.some((step) => step.do === "clickNotification"), "本场景不要求人点系统通知");
  assert.equal(steps[tap].kind, "result");
  assert.equal(steps[tap].task, "acc-script-rtn");
  assert.equal(steps[tap].requestId, undefined, "请求编号必须由真实通知台账解析");
  const click = steps.slice(tap + 1).find((s) => s.waitForFile?.jsonl?.event === "cron_click");
  const predicate = click.expect.find((e) => e.file?.jsonl?.event === "cron_click").file.jsonl;
  assert.deepEqual(click.waitForFile.jsonl, predicate);
  const accepted = { event: "cron_click", task: "acc-script-rtn", ok: "true", action: "open-tasks", source: "in-process", simulated: "true" };
  for (const change of [{ action: "open-session" }, { ok: "false" }, { task: "other" }, { simulated: undefined }, { source: "relaunch" }]) {
    await redGreen(root, `模拟结果点击 ${Object.keys(change)[0]}`, { jsonl: predicate }, {
      green: cronLogLine(accepted), red: cronLogLine({ ...accepted, ...change }),
    });
  }
});


// ─────────────────────────────────────────────────────────────────────────────
// pixel.origin=editor 的运行层（场景 1380 增量评审 r2 P3-1）
//
// 函数层单测（editorOriginPt）与 --check 校验证明不了「采样点真的加了原点」——把运行层的
// `pt = raw + origin` 改回 `pt = raw`，那两条照旧全绿。本条在 runScenario 层跑真实像素断言：
// 桩快照给 AXTextArea bbox（原点 = 窗口 (100,100)）和一张已知像素的截图（窗口 (100..130,
// 100..130) 一块黑，其余白）。两个采样点都是偏移：(15,15) 与参照 (70,70)（编辑器内的白底）。
// 带 origin：(115,115) 黑 vs (170,170) 白 ⇒「应异色」PASS；不带 origin：(15,15) 白 vs (70,70) 白
// ⇒ 同一条判据 FAIL。
// 删掉「采样点加原点」那一行，带 origin 的两条即红（反向必红）。
function originFixtureDump() {
  return [
    snapshotIdLine("00000000-0000-0000-0000-0000000000a1"),
    "# Lumir App State",
    "",
    "- app: Lumir",
    "- pid: 2806",
    "- window_title: Lumir",
    "- element_count: 2",
    "- is_electron: false",
    "- captured_bounds: x=8 y=40 w=200 h=200 (screen points)",
    "- screenshot: 200×200 px",
    "- coords: bbox `@x,y w×h` and click/scroll/drag x,y are screenshot pixels (origin = top-left of the screenshot)",
    "",
    "```text",
    "- [0] AXWindow (Lumir) @0,0 200×200 actions=[AXRaise]",
    '  - [1] AXTextArea = "正文" @100,100 90×90 actions=[AXPress] (focused)',
    "```",
  ].join("\n");
}

function originFixtureImage() {
  const w = 200;
  const h = 200;
  const rgb = Buffer.alloc(w * h * 3, 255);
  for (let y = 100; y < 130; y++) for (let x = 100; x < 130; x++) rgb.fill(0, (y * w + x) * 3, (y * w + x) * 3 + 3);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-origin-"));
  const png = path.join(dir, "shot.png");
  const jpg = path.join(dir, "shot.jpg");
  fs.writeFileSync(png, encodePng(w, h, rgb));
  execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "100", png, "--out", jpg], { stdio: "pipe" });
  const b64 = fs.readFileSync(jpg).toString("base64");
  fs.rmSync(dir, { recursive: true, force: true });
  return b64;
}

// 只在 macOS 上跑：造图（PNG→JPEG）和被测的 pixel.mjs 解码都要 macOS 自带的 /usr/bin/sips。
// 远端 CI 是 Linux，没有 sips；这条防线由本地 `scripts/gate.sh quick` / docs-check 在 macOS 上守。
const SIPS_SKIP = process.platform !== "darwin" && "需要 macOS 自带的 /usr/bin/sips（造图与 pixel.mjs 解码都依赖它）";

test("pixel.origin=editor 运行层：同一组偏移带原点落在编辑器内的黑块、不带原点落在窗口左上的白底（删「采样点加原点」即红）", { skip: SIPS_SKIP }, async () => {
  const root = tmpRoot("pixel-origin-runtime");
  const text = originFixtureDump();
  const image = originFixtureImage();
  const cu = { state: async () => ({ text, image }) };
  const pixelStep = (origin) => ({
    name: "像素",
    do: "settle",
    expect: [
      {
        label: "偏移 (15,15) 与白底异色",
        pixel: { ...(origin ? { origin } : {}), differ: [[{ x: 15, y: 15, as: "偏移点" }, { x: 70, y: 70, as: "编辑器内白底" }]] },
      },
    ],
  });
  const withOrigin = await drive(root, { steps: [pixelStep("editor")] }, { cu });
  assert.equal(withOrigin.records.length, 1);
  assert.equal(withOrigin.records[0].ok, true, `带 origin 应落在黑块上：${JSON.stringify(withOrigin.records[0])}`);
  assert.match(JSON.stringify(withOrigin.records[0]), /原点=编辑器左上角 窗口\(100,100\)/, "证据里写出原点");
  assert.match(JSON.stringify(withOrigin.records[0]), /@窗口\(115,115\)/, "读数坐标是加过原点、取过整的窗口点");
  const without = await drive(root, { steps: [pixelStep(undefined)] }, { cu });
  assert.equal(without.records[0].ok, false, "不带 origin 同一组偏移落在窗口 (15,15) 的白底，异色判据必须 FAIL（对照：判据有区分度）");
});
