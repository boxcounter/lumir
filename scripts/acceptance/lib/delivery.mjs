// 输入投递框架的纯函数层（change background-acceptance-lanes-dec20）。
//
// 三件事、三层分开（口径与理由见 scripts/acceptance/README.md「输入投递」节）：
//   1. 场景需要什么：动作 → 能力类（本文件 stepCapabilities；与工具无关，工具升级不改它）；
//   2. 工具能做什么：能力清单（capabilities/<驱动>.json，只由探针实测产出，带驱动名与工具版本）；
//   3. 怎么调度：跑道由 1 与 2 推导（deriveLane），没有手标的跑道字段。
// 本文件不读环境、不碰真机；MUST NOT 出现任何 harness 的专有名词（硬规则：harness 无关）。

/** 能力类：小闭集。拆类须在报告里说明理由（proposal Non-goals）。 */
export const CAPABILITY_CLASSES = Object.freeze([
  "keyboard", //     键盘输入到已聚焦控件
  "press", //        按下控件（无障碍默认动作）
  "set-value", //    写控件值
  "text-locate", //  文字定位（光标 / 选区落到指定文本）
  "pointer-click", // 指针点按（单击 / 双击 / 右键 / 修饰键点击 / 悬停落点）
  "pointer-drag", // 指针拖拽
  "scroll", //       滚动
  "ime", //          输入法（原生输入法输入；目前没有任何动作映射到它，探针如实记「驱动无此投递面」）
]);

/** 投递方式闭集。 */
export const DELIVERY_MODES = Object.freeze(["background", "foreground"]);

/** 无任何 GUI 输入的动作（读盘 / 写盘 / 等待 / 页内只读探针 / 复位）：任何跑道都能做。 */
const NO_INPUT_ACTIONS = new Set([
  "settle", "waitFor", "sleep", "note", "invalidate", "record", "recordEditor",
  "vaultWrite", "vaultAppend", "vaultRm", "vaultSparse", "vaultOpenPath",
  "clipboardRead", "clipboardImage", "clipboardText", "envWrite", "envChmod", "mockFill", "waitForFile",
  "expectAppGone", "layoutProbe", "quoteProbe", "styleProbe", "editorWitness", "scrollProbe", "fsScrollOrigin",
  "migrateHarnessSessions", "cronStateEdit", "cronTaskEdit", "realConfigStat",
  // 页内合成序列（Vite 注入端点），不经操作系统输入；真正的原生输入法输入才算 ime 类。
  "imeDrive",
  // 重启 / 改配置：只是再起一次实例，启动方式由跑道决定（launchApp 读跑道策略），不是输入。
  "restart", "configWrite", "open",
]);

/** 无输入需求、但会重启 / 重开实例或换 vault，编辑器焦点随之丢失的动作。 */
const FOCUS_MOVING_NO_INPUT = new Set(["restart", "configWrite", "open", "vaultOpenPath", "imeDrive"]);

/**
 * 套件自带的系统级输入通道（CGEvent / 系统事件 / 原生菜单 helper），以及**会经产品链路把窗口置前**的
 * 动作：与工具无关，一律需要前台。后者目前只有 `simulateNotificationTap`——它不走系统输入，但注入的
 * 模拟响应会走产品自己的点击处置（含 `focus_main_window`），后台跑道「被测实例不得成为前台」的不变量
 * 因此不成立。
 */
const SYSTEM_CHANNEL_ACTIONS = new Map([
  ["modifier", { classes: [], why: "系统键盘事件通道" }],
  ["doubleClick", { classes: ["pointer-click"], why: "系统指针事件通道（CGEvent）" }],
  ["hover", { classes: ["pointer-click"], why: "系统指针事件通道（CGEvent）" }],
  ["pointer", { classes: ["pointer-drag"], why: "系统指针事件通道（CGEvent）" }],
  ["drag", { classes: ["pointer-drag"], why: "系统指针事件通道（CGEvent）" }],
  ["resizeWindow", { classes: [], why: "窗口几何写入走原生 helper，窗口须在前台才可靠" }],
  ["clickMenuItem", { classes: [], why: "原生菜单 helper" }],
  ["focusWindow", { classes: [], why: "本动作的语义就是取得前台" }],
  ["frontmost", { classes: [], why: "本动作读取并断言前台归属，后台跑道里没有意义" }],
  ["openNotificationCenter", { classes: [], why: "系统通知中心" }],
  ["closeNotificationCenter", { classes: [], why: "系统通知中心" }],
  ["snapshotNotification", { classes: [], why: "系统通知中心" }],
  ["waitForNotification", { classes: [], why: "系统通知中心" }],
  ["clickNotification", { classes: [], why: "系统通知中心" }],
  ["simulateNotificationTap", { classes: [], why: "模拟 tap 走产品点击链路（含置前窗口），后台跑道的前台不变量不成立" }],
  ["quitApp", { classes: [], why: "原生退出通道" }],
  ["attachRelaunched", { classes: [], why: "原生重新附着通道" }],
]);

/**
 * 一步所需的能力。返回 { classes, foreground, reasons }：
 *   - classes：该步是哪类输入（闭集合子集）；
 *   - foreground：该步无论工具如何都要前台（套件自带的系统级通道），或动作未知——**未知动作 = 需要前台**；
 *   - reasons：foreground 为真的原因（给 --list 与报告看）。
 */
export function stepCapabilities(step, ctx = { editorFocused: false }) {
  const out = { classes: new Set(), foreground: false, reasons: [] };
  const need = (...classes) => classes.forEach((c) => out.classes.add(c));
  const front = (why) => {
    out.foreground = true;
    out.reasons.push(why);
  };
  const name = step?.do;
  if (name === undefined || name === null) return finish(out); // 纯断言步（只有 expect）
  if (SYSTEM_CHANNEL_ACTIONS.has(name)) {
    const spec = SYSTEM_CHANNEL_ACTIONS.get(name);
    need(...spec.classes);
    // `focusWindow click: true` 取得前台后还会真实单击正文建立焦点（execute.mjs 的 establishEditorFocus），
    // 那是一次真实指针点按：能力类如实带上 pointer-click，覆盖统计不漏。
    if (name === "focusWindow" && step.click === true) need("pointer-click");
    front(`${name}：${spec.why}`);
    return finish(out);
  }
  if (NO_INPUT_ACTIONS.has(name)) {
    if (name === "open") need("press");
    return finish(out);
  }
  switch (name) {
    case "key":
    case "keys":
      need("keyboard");
      if (step.channel !== undefined) front(`${name}：channel ${step.channel}（系统键盘事件通道）`);
      break;
    case "type":
      // 驱动的实际投递路径：套件的 type 动作一律对编辑器节点带 index 调 type_text，驱动在目标已聚焦时不点、
      // 未聚焦时点「元素 × 窗口可见交集」中心建立焦点（指针点击，后台不生效）。所以只有「编辑器已被前面的
      // type 步骤聚焦、且其间没有别的动作挪走焦点」时才是纯键盘；否则是键盘 + 指针点击。
      need("keyboard");
      if (!ctx.editorFocused) need("pointer-click");
      break;
    case "typeInNode": {
      need("press", "keyboard");
      const role = step.target?.role;
      if (step.channel !== undefined || role === "AXTextField" || role === "AXComboBox") {
        front("typeInNode：原生输入框 / 显式通道走系统 Unicode 事件");
      }
      break;
    }
    case "click": {
      const t = step.target ?? {};
      if ((t.modifiers ?? []).length) {
        need("pointer-click");
        front("click：修饰键点击走系统指针事件通道");
      } else if (t.x !== undefined || (t.button !== undefined && t.button !== "left") || (t.count ?? 1) > 1) {
        need("pointer-click");
      } else {
        need("press");
      }
      break;
    }
    case "clickNodeText":
      need("press");
      break;
    case "clickInNode":
      need("pointer-click");
      break;
    case "clickEditor":
      need("pointer-click");
      if (step.real === true) front("clickEditor：real 走系统指针事件通道");
      break;
    case "scroll":
      need("scroll");
      if (step.wheel === true) front("scroll：wheel 走系统滚轮事件通道");
      break;
    default:
      // 未知动作：安全缺省 = 需要前台（单测反向必红钉住）。
      front(`未归类动作 do=${name}`);
  }
  return finish(out);
}

function finish(out) {
  return { classes: [...out.classes].sort(), foreground: out.foreground, reasons: out.reasons };
}

/**
 * 一组步骤的逐步能力（带编辑器焦点跟踪，只服务 type 的形态推导）：type 步骤之后焦点留在编辑器；
 * key / keys / 纯读写盘类动作不挪焦点；其余任何有输入的动作、重启 / 打开 / 改配置都当作焦点可能被挪走。
 * 起点未聚焦（含 front-matter open：打开文件后焦点留在文件树按钮上，真机读数）。
 */
export function stepsCapabilities(steps) {
  const keeps = (step) =>
    step.do === undefined ||
    step.do === "type" ||
    step.do === "key" ||
    step.do === "keys" ||
    (NO_INPUT_ACTIONS.has(step.do) && !FOCUS_MOVING_NO_INPUT.has(step.do));
  let editorFocused = false;
  return steps.map((step) => {
    const c = stepCapabilities(step, { editorFocused });
    if (step.do === "type") editorFocused = true;
    else if (!keeps(step)) editorFocused = false;
    return c;
  });
}

/** 一个场景（含 teardown 的动作步 / front-matter 的 open）所需能力的并集。 */
export function scenarioCapabilities(scenario) {
  const classes = new Set();
  const reasons = [];
  let foreground = false;
  if (scenario.open) classes.add("press");
  for (const c of stepsCapabilities([...(scenario.steps ?? []), ...(scenario.teardown ?? [])])) {
    c.classes.forEach((x) => classes.add(x));
    if (c.foreground) foreground = true;
    for (const r of c.reasons) if (!reasons.includes(r)) reasons.push(r);
  }
  return { classes: [...classes].sort(), foreground, reasons };
}

// ───────── 能力清单 ─────────

/** 清单里单个（能力类 × 投递方式）的取值：available / unavailable / untested（本次探针没测或前置不成立，不当可用）。 */
export const CELL_STATUSES = Object.freeze(["available", "unavailable", "untested"]);

/** 没有清单的驱动：全部仅前台（与现状一致）。 */
export function foregroundOnlyManifest(driver = null) {
  return { schema: 1, driver, toolVersion: null, probedAt: null, classes: {}, foregroundOnly: true };
}

/** 清单形态校验：返回问题数组（空 = 合法）。 */
export function manifestProblems(m) {
  const p = [];
  if (!m || typeof m !== "object") return ["清单不是对象"];
  if (m.schema !== 1) p.push(`schema 必须是 1，实际 ${JSON.stringify(m.schema)}`);
  if (typeof m.driver !== "string" || m.driver === "") p.push("缺 driver（驱动名）");
  if (typeof m.toolVersion !== "string" || m.toolVersion === "") p.push("缺 toolVersion（工具版本）");
  if (typeof m.probedAt !== "string") p.push("缺 probedAt");
  const classes = m.classes ?? {};
  for (const c of CAPABILITY_CLASSES) {
    if (!classes[c]) {
      p.push(`缺能力类 ${c}`);
      continue;
    }
    for (const mode of DELIVERY_MODES) {
      const cell = classes[c][mode];
      if (!cell || !CELL_STATUSES.includes(cell.status)) p.push(`${c}.${mode}.status 必须是 ${CELL_STATUSES.join("/")}`);
      else if (typeof cell.evidence !== "string" || cell.evidence === "") p.push(`${c}.${mode} 缺 evidence（实测依据）`);
    }
  }
  for (const c of Object.keys(classes)) if (!CAPABILITY_CLASSES.includes(c)) p.push(`未知能力类 ${c}`);
  return p;
}

/**
 * 漂移门禁：清单记录的驱动名 / 工具版本必须与本机一致，否则拒跑。
 * 没有清单（foregroundOnly）不涉及漂移：它本来就只走前台。
 * 返回 null（通过）或给人看的拒跑文案。
 */
export function driftProblem(manifest, live) {
  if (!manifest || manifest.foregroundOnly) return null;
  const lines = [];
  if (live?.driver !== manifest.driver) {
    lines.push(`驱动名不符：清单是 ${manifest.driver}，本机驱动是 ${live?.driver ?? "（读不到）"}`);
  }
  if (live?.toolVersion !== manifest.toolVersion) {
    lines.push(`工具版本不符：清单实测于 ${manifest.toolVersion}，本机是 ${live?.toolVersion ?? "（读不到）"}`);
  }
  if (!lines.length) return null;
  return [
    "能力清单过期，先重跑探针（node scripts/acceptance/capability-probe.mjs）并提交新清单，再起跑：",
    ...lines.map((l) => `  · ${l}`),
    "不静默沿用旧清单：工具升级后能力可能增减，旧清单会把场景分到错的跑道。",
  ].join("\n");
}

/** 某能力类在某投递方式下是否可用；清单缺项一律按不可用（保守）。 */
export function cellAvailable(manifest, cls, mode) {
  return manifest?.classes?.[cls]?.[mode]?.status === "available";
}

// ───────── 调度 ─────────

/**
 * 跑道推导：所需能力全部「后台可用」且不含套件自带的系统级通道 ⇒ background，否则 foreground。
 * 返回 { lane, blockers }：blockers 是把它挡在后台之外的原因（给 --list / 报告）。
 */
export function deriveLane(scenario, manifest) {
  const need = scenarioCapabilities(scenario);
  const blockers = [...need.reasons];
  // 没有清单的驱动 = 全部仅前台（含零输入的场景）：后台跑道的前提是清单存在且漂移门禁通过。
  if (manifest?.foregroundOnly) blockers.push("无能力清单：该驱动全部仅前台");
  for (const c of need.classes) {
    if (!cellAvailable(manifest, c, "background")) blockers.push(`${c}：清单里后台不可用`);
  }
  // 有清单时，没有任何输入需求的场景（纯读盘 / 等待）也走后台：它不依赖前台。
  return { lane: blockers.length === 0 ? "background" : "foreground", classes: need.classes, blockers };
}

// ───────── 前台守卫 ─────────

/**
 * 后台跑道的前台判据：当前前台就是被测实例 ⇒ 守卫触发。
 * frontPid 读不到（null）不算通过（读不到当成空是假绿）：判触发并写明原因。
 */
export function foregroundGuardViolation({ frontPid, appPid }) {
  if (frontPid === null || frontPid === undefined) return "读不到前台 app（lsappinfo 失败），无法证明后台不变量";
  if (frontPid === appPid) return `前台变成了被测实例（pid ${appPid}）`;
  return null;
}

// ───────── 双条件对照 ─────────

/** 一次运行的可比读数：终态 + 逐条断言（标签与成败，按出现顺序）。 */
export function readingOf({ status, records }) {
  return {
    status,
    asserts: (records ?? []).filter((r) => r.kind === "assert").map((r) => [r.label, r.ok === true]),
  };
}

/** 两次读数是否一致；不一致时返回差异描述（给报告点名）。 */
export function compareReadings(a, b) {
  if (a.status !== b.status) return { same: false, diff: `终态不同：${a.status} ≠ ${b.status}` };
  if (a.asserts.length !== b.asserts.length) {
    return { same: false, diff: `断言条数不同：${a.asserts.length} ≠ ${b.asserts.length}` };
  }
  for (let i = 0; i < a.asserts.length; i += 1) {
    if (a.asserts[i][0] !== b.asserts[i][0] || a.asserts[i][1] !== b.asserts[i][1]) {
      return { same: false, diff: `第 ${i + 1} 条断言不同：「${a.asserts[i][0]}」${a.asserts[i][1]} ≠ 「${b.asserts[i][0]}」${b.asserts[i][1]}` };
    }
  }
  return { same: true, diff: null };
}

/**
 * 台账（capabilities/<驱动>.lane-ledger.json）：记录各场景的双条件对照结论，只对同一驱动 + 工具版本 +
 * 场景文件指纹有效。返回该场景此刻的待办：
 *   - "verified"：已对照一致，可只跑后台；
 *   - "demoted"：对照不一致，降回前台；
 *   - "unverified"：还没对照，须前台 / 后台各跑一次。
 */
export function ledgerState(ledger, { driver, toolVersion, scenarioId, fingerprint }) {
  if (!ledger || ledger.driver !== driver || ledger.toolVersion !== toolVersion) return "unverified";
  const e = ledger.scenarios?.[scenarioId];
  if (!e || e.fingerprint !== fingerprint) return "unverified";
  return e.verdict === "same" ? "verified" : "demoted";
}

export function emptyLedger({ driver, toolVersion }) {
  return { schema: 1, driver, toolVersion, scenarios: {} };
}

// ───────── 跑道策略（系统级输入的单一闸口）─────────

/**
 * 进程内的投递策略：后台跑道把 mode 设成 "background"，此后任何系统级输入（CGEvent / 抢前台）
 * 一律在调用点抛错——「后台跑道不抢前台、不碰系统输入」是机器可判定的不变量，不靠场景自觉。
 */
export const deliveryPolicy = { mode: "foreground" };

export function setDeliveryMode(mode) {
  if (!DELIVERY_MODES.includes(mode)) throw new Error(`投递方式只能是 ${DELIVERY_MODES.join(" / ")}，实际 ${JSON.stringify(mode)}`);
  deliveryPolicy.mode = mode;
}

/** 系统级输入的闸口：后台跑道里直接抛错（调用方是套件自己的注入函数）。 */
export function assertSystemInputAllowed(what) {
  if (deliveryPolicy.mode === "background") {
    throw new Error(`后台跑道禁止系统级输入 / 抢前台：${what}（场景被推导成后台，却走到了系统通道——清单或映射有缺口）`);
  }
}

// ───────── 后台启动 ─────────

/** 验收后台启动标记（产品侧 apply_startup_size 读它：存在时跳过启动 set_focus；Alex 2026-12-20 裁决）。 */
export const NO_STARTUP_FOCUS_ENV = "LUMIR_ACCEPTANCE_NO_STARTUP_FOCUS";

/**
 * 起实例时随跑道追加的启动参数（纯函数）：后台跑道 ⇒ 标记变量 + 窗口配置不要焦点 + bundle 用 `open -g`；
 * 前台跑道 ⇒ 全空，启动行为与引入本机制前逐字相同。
 */
export function launchOptionsFor(mode) {
  if (mode !== "background") return { env: {}, windowFocus: true, openArgs: [] };
  return { env: { [NO_STARTUP_FOCUS_ENV]: "1" }, windowFocus: false, openArgs: ["-g"] };
}

// ───────── 跑批计划 ─────────

/**
 * 把选中的场景排成跑批计划（先后台、再前台）。每项 { scenario, lane, control?, compareWithBackground?, note }。
 *   - 前台跑道场景（含台账里被降级的）⇒ 前台；
 *   - 后台跑道且台账 verified ⇒ 只跑后台；
 *   - 后台跑道且 unverified：`--lane all` ⇒ 后台跑一次作「对照」（证据 id 带 @bg，不计入通过率）+ 前台跑一次作正式读数，
 *     两次读数一致才记入台账；`--lane background` ⇒ 只跑后台（记 unverified，不写台账）。
 * lane 过滤：background 只留后台项，foreground 只留前台项，all 两者先后台再前台。
 */
export function buildPlan({ scenarios, lane, manifest, ledgerStateOf }) {
  const bg = [];
  const fg = [];
  const skipped = [];
  for (const scenario of scenarios) {
    const d = deriveLane(scenario, manifest);
    if (d.lane === "foreground") {
      fg.push({ scenario, lane: "foreground", note: `前台跑道：${d.blockers.join("；")}` });
      continue;
    }
    const state = ledgerStateOf(scenario);
    if (state === "demoted") {
      fg.push({ scenario, lane: "foreground", note: "前台跑道：双条件对照读数不一致，已降回前台（台账）" });
    } else if (state === "verified") {
      bg.push({ scenario, lane: "background", note: "后台跑道（台账已对照一致）" });
    } else if (lane === "all") {
      bg.push({ scenario, lane: "background", control: true, note: "后台跑道（首次：双条件对照的后台一次）" });
      fg.push({ scenario, lane: "foreground", compareWithBackground: true, note: "前台一次（双条件对照）" });
    } else {
      bg.push({ scenario, lane: "background", note: "后台跑道（尚未对照，不写台账）" });
    }
  }
  const runs = lane === "background" ? bg : lane === "foreground" ? fg : [...bg, ...fg];
  for (const run of [...bg, ...fg]) if (!runs.includes(run)) skipped.push(run);
  return { runs, skipped };
}
