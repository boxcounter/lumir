// scripts/acceptance/lib/cu.test.mjs —— CuClient 发到 MCP stdio 上的请求帧自测（M751）
//（node:test，零新增依赖；只写 os.tmpdir()，不碰 KimiCU、不碰验收 vault / 用户的 ~/.config/lumir / .local/）。
//
// 为什么需要它（M751）：KimiCU 新版把 `get_app_state` 的缺省行为改成「返回与上一次快照的增量
// diff」——套件只给 pid/mode 时，第二次读取拿到的是空 diff，而空 diff 与「这个 app 真的没有
// 节点」在 markdown 文本上无法区分：`settle`（连续两次快照逐字节一致）会在第二次就「一致」、
// `waitFor` 轮询与 `ax.has` / `ax.not` 断言对着空树判红/假绿。`CuClient.state` 因此无条件带
// `disable_diff: true`，本文件钉住三件事：
//   ① 每次 `state` 发出的 `tools/call` arguments 里都有 `disable_diff: true`（含第二次、第三次）；
//   ② 既有参数（pid / mode / window_id / ax_filter）的字段集与条件写入形态逐字未变；
//   ③ `get_app_state` 仍只有 `CuClient.state` 一个发出点——新开调用点会绕过这条口径。扫描认的是
//      **call 参数位**上的字面量，单引号 / 双引号 / 反引号三种写法都算（r1 评审 P2：只数双引号
//      会漏掉 `cu.call('get_app_state', …)` 这类等价写法），并有反向用例证明三种写法都拦得住。
//
// 判据读的是**实际写到 stdio 上的帧**：假 MCP server（本文件在 os.tmpdir() 里现写）把收到的
// `params.name` / `params.arguments` 原样回显成 text，断言对着回显做 `deepEqual`——字段缺失、
// 多写、改名都会红（不是「看着更强、其实等价于子串」的断言，REVIEW.md「断言等价于子串」条）。
//
// 跑法（与 execute / app / evidence 自测同例，经 scripts/acceptance/check-suite.sh 接入 quick 与 docs CI）：
//   node --test scripts/acceptance/lib/cu.test.mjs
import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { CuClient } from "./cu.mjs";
import { InfraError } from "./util.mjs";

/** 假 MCP server：只实现 initialize / notifications/initialized / tools/call。
 *  tools/call 的 `{ name, arguments }` 原样回显成 text，测试据此断言线上帧。 */
const FAKE_SERVER = `#!/usr/bin/env node
import { createInterface } from "node:readline";

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id === undefined) return; // 通知（notifications/initialized）不回应答
  const result =
    msg.method === "initialize"
      ? { protocolVersion: "2024-11-05", capabilities: {} }
      : {
          content: [
            {
              type: "text",
              text: JSON.stringify({ ok: true, tool: msg.params.name, arguments: msg.params.arguments }),
            },
          ],
        };
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\\n");
});
`;

/** 起一个假 server 的 CuClient；用例结束（含断言失败）都会 kill 掉子进程。 */
async function startedClient(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lumir-acceptance-cu-"));
  const bin = path.join(dir, "fake-kimicu-mcp.mjs");
  await writeFile(bin, FAKE_SERVER, "utf8");
  await chmod(bin, 0o755);
  const client = await CuClient.start({ bin });
  t.after(() => client.stop());
  return client;
}

/** 一次 `state` 实际发出的 tools/call arguments。回显对不上时直接报错，不让 `undefined`
 *  参与后续比较（`assert.deepEqual(undefined, undefined)` 会空转成「通过」，REVIEW.md
 *  「读不到当成空」条同族）。 */
function sentArguments(res) {
  assert.equal(res.json?.ok, true, `假 server 应回 ok:true，实际 text：${String(res.text).slice(0, 300)}`);
  assert.equal(res.json.tool, "get_app_state", `应发 get_app_state，实际 ${res.json.tool}`);
  assert.ok(res.json.arguments && typeof res.json.arguments === "object", "帧里没有 arguments 对象");
  return res.json.arguments;
}

test("state：缺省级调用也带 disable_diff:true，且字段集与既有形态一致", async (t) => {
  const cu = await startedClient(t);
  // 逐字段面（不是子串）：多写、少写、改名都会让 deepEqual 红。
  assert.deepEqual(sentArguments(await cu.state(4321)), { pid: 4321, mode: "full", disable_diff: true });
});

test("state：window_id / ax_filter 的既有条件写入不变（给才写，不给不写）", async (t) => {
  const cu = await startedClient(t);
  assert.deepEqual(sentArguments(await cu.state(7, { mode: "ax" })), { pid: 7, mode: "ax", disable_diff: true });
  assert.deepEqual(sentArguments(await cu.state(7, { mode: "image", windowId: 3 })), {
    pid: 7,
    mode: "image",
    disable_diff: true,
    window_id: 3,
  });
  assert.deepEqual(sentArguments(await cu.state(7, { axFilter: "AXButton" })), {
    pid: 7,
    mode: "full",
    disable_diff: true,
    ax_filter: "AXButton",
  });
  assert.deepEqual(sentArguments(await cu.state(7, { windowId: 3, axFilter: "AXButton" })), {
    pid: 7,
    mode: "full",
    disable_diff: true,
    window_id: 3,
    ax_filter: "AXButton",
  });
});

test("state：连续多次读取（含第二次）每一次都取全树，不落到增量 diff", async (t) => {
  const cu = await startedClient(t);
  const frames = [];
  for (let i = 0; i < 3; i += 1) frames.push(sentArguments(await cu.state(9001)));
  assert.equal(frames.length, 3);
  frames.forEach((args, i) => {
    assert.equal(args.disable_diff, true, `第 ${i + 1} 次 state 丢了 disable_diff：${JSON.stringify(args)}`);
  });
  // 「第一次带、之后省略」是这条口径最可能的退化形态——末次按整字段面钉住。
  assert.deepEqual(frames[2], { pid: 9001, mode: "full", disable_diff: true });
});

/** `get_app_state` 出现在 **call 的参数位**（`x.call("get_app_state", …)`）的判据：单引号 / 双引号 /
 *  反引号三种字面量写法都算。r1 评审 P2：先前只按双引号字面量做子串计数，`cu.call('get_app_state', …)`
 *  与反引号写法会整条漏掉——扫描得看着「有区分度」、实际只拦一种拼法。 */
const GET_APP_STATE_CALL = /\bcall\(\s*(["'`])get_app_state\1/g;

/** 扫一组「相对路径 → 源码」，返回 `[路径, 次数]` 列表（次数 = call 参数位命中数）。
 *  不剥注释：注释里万一写出 `call("get_app_state", …)` 会多报一条、需要人看一眼——失败方向安全
 *  （多报 = 有人复核，漏报才是放行）。 */
function getAppStateCallSites(sources) {
  const hits = [];
  for (const [file, src] of sources) {
    const count = [...src.matchAll(GET_APP_STATE_CALL)].length;
    if (count > 0) hits.push([file, count]);
  }
  return hits;
}

/** 套件自身的源码（`lib/*.mjs` 与 `scripts/acceptance/*.mjs`，排除 `*.test.mjs`），
 *  key 用相对 `lib/` 的路径。 */
async function repoSources() {
  const libDir = path.dirname(fileURLToPath(import.meta.url));
  const scriptsDir = path.dirname(libDir);
  const files = [
    ...(await readdir(libDir)).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")).map((f) => path.join(libDir, f)),
    ...(await readdir(scriptsDir)).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")).map((f) => path.join(scriptsDir, f)),
  ];
  const sources = new Map();
  for (const file of files) sources.set(path.relative(libDir, file), await readFile(file, "utf8"));
  return sources;
}

test("get_app_state 只有 CuClient.state 一个发出点（新开调用点会绕过 disable_diff 口径）", async () => {
  assert.deepEqual(getAppStateCallSites(await repoSources()), [["cu.mjs", 1]]);
});

test("发出点扫描有区分度：单引号 / 双引号 / 反引号写成的新调用都会拦住", async () => {
  const sources = await repoSources();
  const baseline = getAppStateCallSites(sources);
  for (const quote of ["'", '"', "`"]) {
    const withRogue = new Map(sources);
    withRogue.set(
      "probe-rogue.mjs",
      `export async function rogue(cu, pid) {\n  return cu.call(${quote}get_app_state${quote}, { pid });\n}\n`,
    );
    // 只认探针文件自己的命中：真出现 rogue 时，仓库扫描那条用例才该单独报红，
    // 这条不能跟着一起红（否则一个缺陷报两处，读者分不清是哪条判据在起作用）。
    assert.deepEqual(
      getAppStateCallSites(withRogue).filter(([file]) => file === "probe-rogue.mjs"),
      [["probe-rogue.mjs", 1]],
      `用 ${quote} 包裹 get_app_state 的新调用点必须被扫到（漏掉就等于放行绕过 disable_diff 的调用）`,
    );
  }
  // 反向的另一面：注释 / 字符串里单纯提及工具名不是发出点——否则这条扫描恒红、变成噪音。
  const withMention = new Map(sources);
  withMention.set("note.mjs", '// 这里提一句 get_app_state 不算发出点\nconst doc = "调用 get_app_state 的地方在 cu.mjs";\n');
  assert.deepEqual(getAppStateCallSites(withMention), baseline);
});

// ---------------------------------------------------------------------------
// 驱动发现与缺驱动报错的中性化（change harness-agnostic-driver-dec06 §1）
//
// 三条纪律各有机器判据：
//   ① 缺驱动的报错**不含任何 harness 专有名词**（含大小写变体）且给出可执行下一步；
//   ② 发现顺序显式（显式参数 > LUMIR_CU_BIN > 已知外部驱动 > 显式 agent 模式），任何一步失败都
//      **不静默降级**到下一步；
//   ③ 驱动层源码里不再有旧环境变量名 / 旧安装路径字面量。
// 每条都配**反向必红**：把违禁内容放回去，判据必须判红（否则判据没有区分度，REVIEW.md
// 「断言等价于子串」条同族）。
import {
  AGENT_MODE_ENV,
  CuError,
  DRIVER_ENV,
  KNOWN_EXTERNAL_DRIVERS,
  agentModeMessage,
  missingDriverMessage,
  resolveDriverBin,
} from "./cu.mjs";

/** 「这条文案是中性且可执行的」判据——真断言与反向必红共用同一份，避免各写一遍。 */
function assertNeutralAndActionable(message, label) {
  assert.equal(typeof message, "string", `${label}：文案得是字符串`);
  assert.ok(!/kimi/i.test(message), `${label}：缺驱动文案 MUST NOT 含 harness 专有名词（实测文案：${message}）`);
  assert.ok(!/curl\s|-fsSL|setup_macos\.sh|https?:\/\//i.test(message), `${label}：缺驱动文案 MUST NOT 教人跑安装脚本`);
  assert.ok(message.includes(DRIVER_ENV), `${label}：必须给出「怎么配驱动」的下一步（${DRIVER_ENV}）`);
  assert.ok(message.includes(AGENT_MODE_ENV), `${label}：必须给出「怎么显式选 agent 模式」的下一步（${AGENT_MODE_ENV}）`);
}

test("缺驱动报错：中性且可执行（不含 harness 专有名词、不教安装脚本、给下一步）", () => {
  assertNeutralAndActionable(missingDriverMessage("未配 LUMIR_CU_BIN"), "missingDriverMessage");
  assertNeutralAndActionable(agentModeMessage(), "agentModeMessage");
  // 两条文案都不得默认成某个 harness 的路径。
  assert.ok(!/\/Applications\//.test(missingDriverMessage("x")), "缺驱动文案不得内置任何 harness 的安装路径");
});

test("反向必红：把 harness 专有名词 / 安装脚本放回缺驱动文案，判据必须判红", () => {
  const good = missingDriverMessage("未配 LUMIR_CU_BIN");
  const tainted = [
    `${good} KimiCU 未安装`,
    `${good} 安装：curl -fsSL https://example.invalid/setup_macos.sh | bash`,
    good.replace(DRIVER_ENV, "KIMICU_BIN"),
  ];
  for (const bad of tainted) {
    assert.throws(
      () => assertNeutralAndActionable(bad, "反向"),
      (e) => e instanceof assert.AssertionError,
      `反向用例必须被拦下（判据没有区分度就等于放行）：${bad.slice(0, 80)}`,
    );
  }
  // 同时确认判据对**合规**文案不误报（否则上面那条恒红、变成噪音）。
  assertNeutralAndActionable(good, "合规基线");
});

test("驱动发现顺序：显式参数 > LUMIR_CU_BIN > 已知外部驱动（空）> 显式 agent 模式", () => {
  const env = { [DRIVER_ENV]: "/opt/driver-a" };
  const exists = (p) => p === "/opt/driver-a" || p === "/opt/known";
  assert.deepEqual(resolveDriverBin({ explicit: "/opt/explicit", env, exists }), {
    bin: "/opt/explicit",
    source: "explicit",
  });
  assert.deepEqual(resolveDriverBin({ env, exists }), { bin: "/opt/driver-a", source: DRIVER_ENV });
  // 已知外部驱动注册表为空 ⇒ 缺省就是「无默认外部驱动」。
  assert.deepEqual(KNOWN_EXTERNAL_DRIVERS, []);
  // 什么都没配：不得静默降级成任何默认路径，必须抛错。
  assert.throws(
    () => resolveDriverBin({ env: {}, exists: () => true }),
    (e) => e instanceof CuError && /没有可用的 GUI 驱动/.test(e.message),
    "未配驱动时必须抛错，不得回落到任何默认 bin",
  );
});

test("驱动发现不静默降级：LUMIR_CU_BIN 配错路径就报错，不落到 agent 模式", () => {
  const env = { [DRIVER_ENV]: "/opt/missing-driver", [AGENT_MODE_ENV]: "1" };
  assert.throws(
    () => resolveDriverBin({ env, exists: () => false }),
    (e) => e instanceof CuError && e.message.includes("/opt/missing-driver"),
    "环境变量配错路径时必须指名报错，不得静默改走 agent 模式",
  );
  // 命令行不能继承授权，不为选了 agent 的调用方伪造一个可启动的 bin。
  assert.throws(
    () => resolveDriverBin({ env: { [AGENT_MODE_ENV]: "1" }, exists: () => false }),
    (e) => e instanceof CuError && /agent 模式/.test(e.message) && /runSessionAcceptance/.test(e.message),
    "指向真实会话入口，不静默回落",
  );
});

test("驱动层源码不含旧环境变量名与旧安装路径（含反向必红）", async () => {
  const libDir = path.dirname(fileURLToPath(import.meta.url));
  const sources = new Map([
    ["cu.mjs", await readFile(path.join(libDir, "cu.mjs"), "utf8")],
    ["run.mjs", await readFile(path.join(libDir, "..", "run.mjs"), "utf8")],
  ]);
  const banned = /KIMICU_BIN|kimi-cu|KimiCU\.app|kimi/i;
  const hits = [...sources.entries()].filter(([, src]) => banned.test(src)).map(([name]) => name);
  assert.deepEqual(hits, [], `驱动层源码里还留着 harness 专有字面量：${hits.join(", ")}`);
  // 反向必红：往副本里塞回一处，扫描必须把它扫出来。
  const tainted = new Map(sources);
  tainted.set("cu.mjs", `${sources.get("cu.mjs")}\nconst DEFAULT_BIN = "/Applications/KimiCU.app/Contents/MacOS/kimi-cu";\n`);
  const taintedHits = [...tainted.entries()].filter(([, src]) => banned.test(src)).map(([name]) => name);
  assert.deepEqual(taintedHits, ["cu.mjs"], "把旧安装路径放回去必须被扫到（扫不到就等于放行）");
});

test("restrictTo：限定目标集合后，对外来 pid 的 state / click / type_text 都在发出前被拒（InfraError），本次实例照常", async (t) => {
  const cu = await startedClient(t);
  cu.restrictTo([4321]);
  assert.equal((await cu.state(4321)).json.ok, true);
  const foreign = (e) => e instanceof InfraError && /不是本次套件起的实例/.test(e.message);
  await assert.rejects(cu.state(3633), foreign);
  await assert.rejects(cu.click(3633, { index: 1 }), foreign);
  await assert.rejects(cu.typeText(3633, "x"), foreign);
  await assert.rejects(cu.pressKey(3633, "a"), foreign);
  // 反向：解除限定后同一 pid 放行（前台跑道的既有行为）
  cu.restrictTo(null);
  assert.equal((await cu.state(3633)).json.ok, true);
});

test("delivery：后台跑道的动作工具带 delivery:background，读类工具与前台缺省不带", async (t) => {
  const cu = await startedClient(t);
  assert.equal((await cu.pressKey(1, "a")).json.arguments.delivery, undefined);
  cu.delivery = "background";
  assert.equal((await cu.pressKey(1, "a")).json.arguments.delivery, "background");
  assert.equal((await cu.state(1)).json.arguments.delivery, undefined);
});
