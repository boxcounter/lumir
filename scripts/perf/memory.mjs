// 常驻内存测量（spec §4）：ready 后 idle 10s，每 2s 采样一次，共 5 个样本。
// 门禁样本值（2027-01-01 口径修订）：被归因进程的 phys_footprint 合计（`footprint -f bytes` 一次取多 pid）。
// RSS 合计照常计算，只落 meta（rssSamples、逐进程 rssKB），不参与门禁；任一被归因进程取不到
// footprint 读数 ⇒ 该样本不可测（footprint-unavailable），与 0 读数同路径整轮丢弃，不回退 RSS。
// 本地与 CI 缺省均使用每次运行独立的合成 HOME/XDG（无 last_vault），不得继承宿主配置/vault。
//
// 归因口径：app 的 ppid 子孙进程 + 基线差集归因的 com.apple.WebKit.* XPC 进程
// （WKWebView 的 WebContent/GPU/Networking 由 launchd 托管，ppid=1，不在 ppid 树里，
// 用启动前的 WebKit pid 基线快照取差集归属本 app）。
//
// 外来 helper 判别（2026-11-28，依据 .local/reports/code-pane-perf-nov27/helper-attribution-investigation.md）：
// 差集归因无法证明归属——测量窗口内别的 WKWebView 客户端拉起 helper 会被整段计入（CI 实测 7 个 /
// 335MB，其中本 app 只有 2 个）。两个证据把「外来客户端」与本 app 的 helper 分开：
//   1) **创建时刻**：helper 的 `lstart` 晚于 app 启动 + earlyWindow（max(3s, ready+1s)）⇒ 不可能是
//      本 app 的 webview（webview 在 setup 内创建，ready 之前）。app-ready 慢的 runner 用 ready+1s
//      抬窗口，避免把慢启动的本 app helper 误判为外来。
//   2) **app 退出后存活**：本 app 的 WebKit helper 随主进程退出（实测 <1s）；kill 后 5s 仍存活的
//      helper 属于另一个仍活着的客户端。两个证据同时成立才排除（late && survived）。
// 排除只影响合计（footprint 门禁值与 RSS 诊断值各按各的逐 pid 读数扣减）与 helper 计数，进程明细（pid/ppid/lstart/comm）照常落进 attributed 与
// foreignHelpers 诊断；early helper 存活（无法判别）仍判污染，不洗绿。
//
// 污染护栏（M723，依据 .local/reports/perf-memory-ci-oct24/report.md）：
//   1) 任一样本**排除外来后**的被归因 WebKit helper 数 > MAX_HELPERS（3 = 单窗口 app 的
//      WebContent/GPU/Networking 上限；CI 干净 run 实测 2、本机实测 3）；
//   2) 首个样本的 helper pid 集合必须与之后每个样本逐一相等（窗口内新增/退出都算污染）。
// 重测前另有一条残留检查：上一轮**本 app 的** helper 若仍未退出，该轮记 stale-helper（外来客户端的
// 残留不进这项检查——它们本来就会跨轮存活，重测的基线快照会把它们排除）。污染轮次的读数整轮丢弃
// （不进 max），整轮最多重测 1 次（合计 ≤ MAX_ATTEMPTS 轮）；两轮都污染则以 reason=contaminated
// 非零退出，且**不写**门禁结果文件——check-thresholds 因此报「结果缺失」而不是「超阈」。
//
// 不可测读数护栏（2026-12-10，假绿现场：归因不到进程时 max=0.00MB，0 < 当时阈值 250 直接通过）：
// 样本门禁合计 ≤ 0 / 非有限、被归因进程取不到 footprint（footprint-unavailable），或样本里没有 app 主进程（采样前已退出 / ps 表漏项）都不可当读数——
// 与污染轮同路径整轮丢弃（重测 1 次；连续不可测则非零退出且不写结果文件）。attribute() 也只在
// 主进程真实存在于进程表时才把它计入 appPids，日志不再把缺失进程数报成 1。
//
// 残余风险：① 本 app 的 helper 若在 app 退出后仍存活 >5s（罕见）会被误排除，读数偏低；
// ② 外来 helper 若在 earlyWindow 内出现（早到），计数/集合判据仍会把它当成本 app 的——存活检查
// 判它「无法判别」⇒ 整轮污染（保守，不洗绿）；③ **baseline 差集仍是 pid-only**：启动前已存在的
// 外来 WebKit pid 被复用给窗口内的新进程时，仍可能被当成基线排除（既有残余，本次未改）；
// 分类/扣减/stale 等待已全部按 pid+lstart 身份对匹配，不受 pid 复用影响；④ footprint 读数按 pid 取，
// 不复核 lstart：ps 与 footprint 两次调用之间（<0.1s）若某 pid 退出并被复用，footprint 读到的是新进程
// （概率可忽略；被归因进程在采样窗口内退出本身会由集合稳定性 / app-unattributed 判据兜底）。
//
// 口径：门禁用 phys_footprint（不重复计共享页，同版本跨次差 ≤1MB）；RSS 含 shared pages、合计系统性偏高，
// 只作诊断。门禁取 max 而非 p95。
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { resultsDir, sleep, writeResult } from "./lib/stats.mjs";
import { appBinary, createAppFixture } from "./lib/app-isolation.mjs";

const execFileP = promisify(execFile);
const READY_PREFIX = "LUMIR_READY ";
// 以下时间常量导出给 scripts/perf/isolation.test.mjs 推导「最坏重测路径」的超时预算，
// 避免测试另抄一份数值（改这里必须同步测试预算，导出即唯一真源）。数值本身是测量规则，不因导出而变。
export const READY_TIMEOUT_MS = 15_000;
const SETTLE_MS = Number(process.env.PERF_MEM_SETTLE_MS ?? 10_000);
const SAMPLES = Number(process.env.PERF_MEM_SAMPLES ?? 5);
export const INTERVAL_MS = 2_000;
// kill 后等 app 主进程真正退出的观察窗；不能把「已发 SIGKILL」当成「已退出」。
export const APP_KILL_WAIT_MS = 5_000;

export function waitForAppExit(child, clock = globalThis) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const done = () => {
      clock.clearTimeout(timer);
      child.off("exit", done);
      child.off("error", done);
      resolve();
    };
    const timer = clock.setTimeout(done, APP_KILL_WAIT_MS);
    child.once("exit", done);
    child.once("error", done);
  });
}
// 重测前的固定间隔：给上一轮 helper 退出的余量，也让触发重测的外部动作（诊断注入）收手。
export const RETRY_BACKOFF_MS = 1_000;
// 上一轮本 app 的 helper 必须在新一轮基线快照之前退出；超时仍未退出即判该轮污染（残留在基线里会让读数假低）。
export const HELPER_EXIT_TIMEOUT_MS = 15_000;
/**
 * 外来 helper 的「早到」窗口下界（相对 app 启动）。本 app 的 webview 在 setup 内创建、ready 之前，
 * 所以 helper 的正常 lstart 是 app 启动后 0–2s；3s 留足秒级 lstart 的粒度余量。
 */
export const EARLY_WINDOW_MS = 3_000;
/** 慢 runner 的补偿：窗口再抬到 ready + 1s，避免把晚就绪机器的本 app helper 误判为外来。 */
export const READY_MARGIN_MS = 1_000;
/** kill app 后等 helper 退出的观察窗：本 app 的 helper 实测 <1s 退出，5s 仍存活即判「跨客户端存活」。 */
export const SURVIVAL_GRACE_MS = 5_000;

/** 单窗口 WKWebView app 的 helper 上限：WebContent + GPU + Networking。 */
export const MAX_HELPERS = 3;
/** 污染整轮最多重测 1 次（首测 + 1 次重测），禁止无界重试。 */
export const MAX_ATTEMPTS = 2;
/** 连续污染时的退出原因；与 check-thresholds 的 over-threshold 区分（见 spec §4/§5）。 */
export const CONTAMINATION_REASON = "contaminated";
/** 连续两轮都「不可测」（0 读数 / 主进程未归因 / 空样本）时的退出原因：报告层与污染分开。 */
export const UNMEASURABLE_REASON = "unmeasurable";
/** 判据种类 → 归属：这些是「测量没拿到有效读数」，其余是「拿到读数但被污染」。 */
export const UNMEASURABLE_REASON_KINDS = new Set(["zero-reading", "app-unattributed", "no-samples", "footprint-unavailable"]);
/** 一组轮级理由是否全部属于不可测（空数组不算——clean 轮不是失败原因）。 */
export function isUnmeasurableReasons(reasons) {
  return reasons.length > 0 && reasons.every((r) => UNMEASURABLE_REASON_KINDS.has(r.kind));
}

const RESIDUAL_RISK =
  "外来 helper 的排除依赖两条证据（lstart 晚于 earlyWindow、app 退出后仍存活），用户态无更强归属信号：" +
  "① 本 app 的 helper 若在 app 退出后存活 >5s（罕见）会被误排除，读数偏低；" +
  "② 外来 helper 若在 earlyWindow 内出现，存活检查判它「无法判别」⇒ 整轮污染（保守，不洗绿）；" +
  "③ 排除的每个 pid 都落在 meta.foreignHelpers / foreignHelperPids，可事后复核是否误伤；" +
  "④ 基线差集仍是 pid-only（既有残余，本次未改）：启动前已存在的 WebKit pid 若在窗口内被复用给新进程，" +
  "仍可能被基线快照误排除；pid+lstart 身份匹配只覆盖外来分类、逐样本扣减与 stale 等待。" +
  "meta.attributed / meta.excludedBaselineWebKit 的 pid/ppid/lstart/rssKB/comm 供事后指名 owner。";

/** 门禁样本值的口径（落进 meta，读 artifact 时不必猜）。 */
export const GATE_METRIC = "phys_footprint";
/** ADR 0002 §6 常驻内存合同值（MB，phys_footprint 合计）；2027-01-01 起与门禁阈值同为 150，结果的 contract 字段记它。 */
export const CONTRACT_MB = 150;

const CONTAMINATION_POLICY = {
  maxHelpers: MAX_HELPERS,
  helperSetStability: "first-sample",
  foreignHelperRule: "lstart > appStart + max(3s, ready+1s) AND alive 5s after app exit",
  earlyWindowMs: EARLY_WINDOW_MS,
  readyMarginMs: READY_MARGIN_MS,
  survivalGraceMs: SURVIVAL_GRACE_MS,
  maxAttempts: MAX_ATTEMPTS,
  onContinuousContamination: CONTAMINATION_REASON,
};

// ps 行：pid ppid rss(kB) lstart(24 字符，DSD MON [d]d HH:MM:SS YYYY) comm（可能是含空格的全路径）。
const PROC_LINE_RE =
  /^(\d+)\s+(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+)$/;

/**
 * 解析 `ps -axo pid=,ppid=,rss=,lstart=,comm=` 的输出。纯函数：夹具测试直接喂多行文本。
 * lstart 里的列填充空格归一成单空格，便于比较与落盘。
 */
export function parseProcTable(stdout) {
  const procs = [];
  for (const line of stdout.split("\n")) {
    const m = line.trim().match(PROC_LINE_RE);
    if (!m) continue;
    procs.push({
      pid: +m[1],
      ppid: +m[2],
      rssKB: +m[3],
      lstart: m[4].replace(/\s+/g, " "),
      comm: m[5],
    });
  }
  return procs;
}

export const isWebKit = (p) => p.comm.includes("com.apple.WebKit.");

const FOOTPRINT_UNIT_BYTES = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };
// footprint 每个进程一段，段头形如 `name [pid]: 64-bit    Footprint: 83707296 B (16384 bytes per page)`。
// 进程名可含空格与方括号，故用贪婪前缀 `.*` 取行内**最后一个** `[pid]: <arch> Footprint:` 片段
// （段头的 pid 与读数总在行尾一侧；进程名里即使出现同形片段也不会被误取）。
const FOOTPRINT_LINE_RE = /.*\[(\d+)\]:\s+\S+\s+Footprint:\s+([\d.]+)\s*(B|KB|MB|GB)\b/;

/**
 * 解析 `footprint -f bytes --noCategories -p <pid> ...` 的 stdout（纯函数）→ Map<pid, bytes>。
 * 只认每个进程段头的 `Footprint:` 行；`Summary Footprint` 行没有 `[pid]:`，不会被误读。
 * 同 pid 重复出现取首次；读数非有限或为负的行丢弃（等价于「没取到」，由调用方判不可测）。
 */
export function parseFootprintOutput(stdout) {
  const out = new Map();
  for (const line of String(stdout ?? "").split("\n")) {
    const m = line.match(FOOTPRINT_LINE_RE);
    if (!m) continue;
    const pid = +m[1];
    const bytes = +m[2] * FOOTPRINT_UNIT_BYTES[m[3]];
    if (!Number.isFinite(bytes) || bytes < 0 || out.has(pid)) continue;
    out.set(pid, bytes);
  }
  return out;
}

/**
 * 把逐 pid 的 footprint 读数挂到一次归因结果上，得到门禁样本（纯函数）。
 * - `mb`：被归因进程（attribution.pids）的 footprint 合计，门禁比较值；
 * - `rssMb`：同一组进程的 RSS 合计（诊断，不参与门禁）；
 * - `footprintMissingPids`：被归因但取不到 footprint 的 pid——非空即该样本不可测
 *   （sampleInvalidReasons 判 footprint-unavailable），**不**用 RSS 补缺；
 * - processes 明细逐进程带 `footprintBytes`（取不到为 null）。
 */
export function attachFootprint(attribution, footprintByPid) {
  const missing = attribution.pids.filter((pid) => !footprintByPid.has(pid));
  const totalBytes = attribution.pids.reduce((sum, pid) => sum + (footprintByPid.get(pid) ?? 0), 0);
  const helperFootprintBytes = Object.fromEntries(
    attribution.helperPids.map((pid) => [pid, footprintByPid.get(pid) ?? null])
  );
  return {
    mb: totalBytes / 1048576,
    rssMb: attribution.mb,
    helperPids: attribution.helperPids,
    helperRssKB: attribution.helperRssKB,
    helperFootprintBytes,
    footprintMissingPids: missing,
    processes: attribution.processes.map((p) => ({ ...p, footprintBytes: footprintByPid.get(p.pid) ?? null })),
  };
}

const MONTH_INDEX = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

/**
 * `ps lstart`（`Sat Nov 28 11:45:43 2026`，本地时区、1 秒精度）→ epoch ms。
 * 解析失败返回 null：调用方按「无法判别」处理（当作早到、不排除），不猜。
 */
export function parseLstartEpochMs(lstart) {
  const m = String(lstart ?? "").trim().match(/^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTH_INDEX[m[1]];
  if (month === undefined) return null;
  return new Date(+m[6], month, +m[2], +m[3], +m[4], +m[5]).getTime();
}

/** 进程身份：pid 会被复用（同一 pid 在不同 lstart 是两个进程），所有匹配/扣减/等待都必须带 lstart。 */
export const identityKey = (p) => `${p.pid}\u0000${p.lstart}`;

/** 从进程表里挑出身份（pid+lstart）仍存活的那些；pid 相同但 lstart 不同不算同一个进程。 */
export function filterAliveIdentities(table, identities) {
  const alive = new Set(table.map(identityKey));
  return identities.filter((p) => alive.has(identityKey(p)));
}

/**
 * 外来 helper 判别（纯函数）。
 * 输入：
 *   - helpers：本轮并集里的 WebKit helper 明细（含 pid/lstart/comm/rssKB）；
 *   - appStartMs：app 进程的启动时刻（由 app 的 lstart 解析，失败时退化到 spawn 时刻）；
 *   - earlyWindowMs：早到晚界（max(EARLY_WINDOW_MS, ready + READY_MARGIN_MS)）；
 *   - survivors：kill 后 SURVIVAL_GRACE_MS 仍存活的进程明细（按 pid+lstart 匹配）。
 * 规则：late（lstart − appStart > earlyWindow）且 survived ⇒ 外来；
 *       early 且 survived ⇒ 无法判别（unexplainedSurvivors，调用方判污染，不排除）；
 *       late 且已退出 ⇒ 本 app 的晚建 helper（保留计数，不排除）；
 *       lstart 无法解析 ⇒ unparsableHelpers（时间证据不可用，调用方**无条件**判污染，不排除）。
 */
export function classifyForeignHelpers({ helpers, appStartMs, earlyWindowMs, survivors = [] }) {
  const survivedKeys = new Set(survivors.map(identityKey));
  const foreign = [];
  const lateHelpers = [];
  const unexplainedSurvivors = [];
  const unparsableHelpers = [];
  for (const h of [...helpers].sort((a, b) => a.pid - b.pid)) {
    const startedAtMs = parseLstartEpochMs(h.lstart);
    const survivedAfterAppExit = survivedKeys.has(identityKey(h));
    if (startedAtMs === null) {
      unparsableHelpers.push({ pid: h.pid, lstart: h.lstart, comm: h.comm, rssKB: h.rssKB, startedAfterAppMs: null, survivedAfterAppExit });
      continue;
    }
    const startedAfterAppMs = startedAtMs - appStartMs;
    const late = startedAfterAppMs > earlyWindowMs;
    const detail = {
      pid: h.pid, lstart: h.lstart, comm: h.comm, rssKB: h.rssKB,
      ...(h.footprintBytes === undefined ? {} : { footprintBytes: h.footprintBytes }),
      startedAfterAppMs, survivedAfterAppExit,
    };
    if (late) lateHelpers.push(detail);
    if (late && survivedAfterAppExit) foreign.push(detail);
    else if (!late && survivedAfterAppExit) unexplainedSurvivors.push(detail);
  }
  return { foreign, lateHelpers, unexplainedSurvivors, unparsableHelpers };
}

/**
 * 从单个样本里剔除外来 helper 的读数与 pid（纯函数）。
 * **按身份（pid+lstart）匹配**：样本里同 pid 但 lstart 不同的进程是另一个进程，不得误扣。
 * `mb` 按与它同口径的逐 pid 表扣减：样本带 `helperFootprintBytes`（生产样本恒带，mb 即 footprint 合计）
 * 就按 footprint 扣；只带 `helperRssKB` 的 RSS 形状样本（夹具）按 RSS 扣。`rssMb`（诊断值）若在，
 * 另按 helperRssKB 扣。样本里没有匹配身份时扣 0（幂等）。
 * processes 明细不删：attributed 仍要保留外来进程供事后复核。
 */
export function excludeForeignHelpers(sample, foreignHelpers = []) {
  if (!foreignHelpers.length) return sample;
  const dropKeys = new Set(foreignHelpers.map(identityKey));
  const lstartByPid = new Map((sample.processes ?? []).map((p) => [p.pid, p.lstart]));
  const removed = sample.helperPids.filter((pid) =>
    dropKeys.has(`${pid}\u0000${lstartByPid.get(pid)}`)
  );
  if (removed.length === 0) return sample;
  const removedRssKB = removed.reduce((sum, pid) => sum + (sample.helperRssKB?.[pid] ?? 0), 0);
  const removedGateMB = sample.helperFootprintBytes
    ? removed.reduce((sum, pid) => sum + (sample.helperFootprintBytes[pid] ?? 0), 0) / 1048576
    : removedRssKB / 1024;
  return {
    ...sample,
    mb: sample.mb - removedGateMB,
    ...(sample.rssMb === undefined ? {} : { rssMb: sample.rssMb - removedRssKB / 1024 }),
    helperPids: sample.helperPids.filter((pid) => !removed.includes(pid)),
  };
}

/** 进程诊断字段（meta 用）：pid/ppid/lstart/rssKB/comm，按 pid 升序；保留 RSS 供独立重算扣减。 */
export function toProcessDetails(procs) {
  return [...procs]
    .sort((a, b) => a.pid - b.pid)
    .map(({ pid, ppid, lstart, rssKB, comm }) => ({ pid, ppid, lstart, rssKB, comm }));
}

/**
 * 一轮内所有样本的被归因进程明细，按 pid+lstart 去重后的并集（纯函数）。
 * 为什么不是末样本：窗口中途出现、末样本前已退出的 helper 只存在于中间样本里，取末样本会把它的
 * pid/ppid/lstart/comm 整条丢掉——而「新增后退出」正是集合稳定性判据要抓的现场。
 * 同 pid 不同 lstart（pid 复用）是两个进程，不去重。
 */
export function mergeProcessDetails(samples) {
  const byKey = new Map();
  for (const sample of samples) {
    for (const p of sample.processes ?? []) {
      const key = identityKey(p);
      if (!byKey.has(key)) byKey.set(key, p);
    }
  }
  return [...byKey.values()].sort(
    (a, b) => a.pid - b.pid || String(a.lstart).localeCompare(String(b.lstart))
  );
}

/**
 * app 的 ppid 子孙 ∪（当前 WebKit 进程 − 启动前基线）→ RSS 合计与 helper 集合。纯函数。
 * `webkitBaseline` 是基线快照里的 WebKit pid 集合（Set）：这些进程是别人家的 WebKit 客户端，排除。
 */
export function attribute(table, rootPid, webkitBaseline) {
  const byId = new Map(table.map((p) => [p.pid, p]));
  const children = new Map();
  for (const p of table) {
    if (!children.has(p.ppid)) children.set(p.ppid, []);
    children.get(p.ppid).push(p.pid);
  }
  // 主进程必须真实存在于进程表才算被归因：spawn 后进程已退出 / ps 漏项时，仅凭 rootPid 起 BFS
  // 会得到「1 个进程、RSS 0」的假归因（2026-12-10 假绿现场），日志与读数都会跟着撒谎。
  const appPids = new Set();
  const stack = rootPid === undefined || !byId.has(rootPid) ? [] : [rootPid];
  while (stack.length) {
    const pid = stack.pop();
    if (appPids.has(pid)) continue;
    appPids.add(pid);
    for (const c of children.get(pid) ?? []) stack.push(c);
  }
  const helperRows = table.filter((p) => isWebKit(p) && !webkitBaseline.has(p.pid));
  const helperPids = helperRows.map((p) => p.pid).sort((a, b) => a - b);
  const helperRssKB = Object.fromEntries(helperRows.map((p) => [p.pid, p.rssKB]));
  const pids = [...new Set([...appPids, ...helperPids])].sort((a, b) => a - b);
  let totalKB = 0;
  for (const pid of pids) totalKB += byId.get(pid)?.rssKB ?? 0;
  return {
    mb: totalKB / 1024,
    pids,
    appPids: [...appPids].sort((a, b) => a - b),
    helperPids,
    helperRssKB,
    processes: toProcessDetails(pids.map((pid) => byId.get(pid)).filter(Boolean)),
  };
}

/**
 * 单样本可测性判据（纯函数）：不可测的读数不得进入阈值比较。
 * - zero-reading：mb 非有限或 ≤ 0——活着的 app 与 helper 的 RSS 合计不可能为 0，而 0 在
 *   `value < threshold` 的绝对门禁里恒过（2026-12-10 的假绿形态：归因不到进程 → 0.00MB → PASS）；
 * - app-unattributed：样本 processes 里没有 app 主进程（采样前已退出 / ps 表漏项）。attribute()
 *   只在主进程真实存在时才把它计入 pids，这种样本的读数同样不可信。
 * - footprint-unavailable：被归因进程里有 pid 取不到 phys_footprint（`footprint` 不存在 / 失败 /
 *   漏报某 pid）。门禁值是 footprint 合计，缺一个进程就是假低，MUST NOT 拿 RSS 补缺。
 * 返回违规列表（空 = 可测）。生产接线必须传 appPid；夹具测试不传时只查 zero-reading 与 footprint 缺失。
 */
export function sampleInvalidReasons(sample, appPid) {
  const reasons = [];
  const mb = sample?.mb;
  if (!Number.isFinite(mb) || mb <= 0) {
    reasons.push({ kind: "zero-reading", detail: { mb: Number.isFinite(mb) ? mb : null } });
  }
  const missing = sample?.footprintMissingPids ?? [];
  if (missing.length > 0) {
    reasons.push({ kind: "footprint-unavailable", detail: { pids: [...missing].sort((a, b) => a - b) } });
  }
  if (appPid !== undefined && !(sample?.processes ?? []).some((p) => p.pid === appPid)) {
    reasons.push({ kind: "app-unattributed", detail: { appPid } });
  }
  return reasons;
}

/**
 * 污染判定（纯函数）。samples = [{ mb, helperPids }]，按采样顺序。
 * - `maxHelpers`：任一样本 helper 数超过即污染（helper-count）；调用方传入的是**已剔除外来**的样本；
 * - `checkSetStability`：第 2 个样本起，helper pid 集合与首样本不等即污染（helper-set-changed）；
 * - `staleHelperPids`：重测前上一轮**本 app 的** helper 仍未退出（会进新基线、让读数假低）⇒ stale-helper；
 * - `extraReasons`：轮级判定（如 early helper 在 app 退出后存活、无法判别归属）由调用方注入。
 * 开关分开暴露，夹具测试可单独关掉某条来证明信号来自哪条判据（反向验证）。
 */
export function evaluateRound(
  samples,
  { maxHelpers = MAX_HELPERS, checkSetStability = true, staleHelperPids = [], extraReasons = [] } = {}
) {
  if (samples.length === 0) throw new Error("evaluateRound: no samples");
  const firstHelperPids = [...samples[0].helperPids].sort((a, b) => a - b);
  const firstSet = new Set(firstHelperPids);
  const reasons = [...extraReasons];
  if (staleHelperPids.length > 0) {
    reasons.push({
      sample: null,
      kind: "stale-helper",
      detail: { helperPids: [...staleHelperPids].sort((a, b) => a - b) },
    });
  }
  samples.forEach((sample, i) => {
    const helperPids = [...sample.helperPids].sort((a, b) => a - b);
    if (helperPids.length > maxHelpers) {
      reasons.push({
        sample: i + 1,
        kind: "helper-count",
        detail: { helperCount: helperPids.length, maxHelpers, helperPids },
      });
    }
    if (checkSetStability && i > 0) {
      const current = new Set(helperPids);
      const added = helperPids.filter((pid) => !firstSet.has(pid));
      const removed = firstHelperPids.filter((pid) => !current.has(pid));
      if (added.length > 0 || removed.length > 0) {
        reasons.push({
          sample: i + 1,
          kind: "helper-set-changed",
          detail: { added, removed, firstHelperPids, helperPids },
        });
      }
    }
  });
  return { contaminated: reasons.length > 0, reasons, firstHelperPids, maxHelpers, samplesChecked: samples.length };
}

/**
 * 有界重测状态机（纯函数）：先测 → 干净即收 → 污染则重测一次 → 仍污染即 failed(contaminated)。
 * `attempts` 是已完成的轮次（每项至少含 contaminated 字段）。
 */
export function nextStep(attempts, { maxAttempts = MAX_ATTEMPTS } = {}) {
  if (attempts.length === 0) return { action: "measure", attempt: 1 };
  const last = attempts[attempts.length - 1];
  if (!last.contaminated) return { action: "accept", attempt: attempts.length };
  if (attempts.length < maxAttempts) return { action: "measure", attempt: attempts.length + 1 };
  return { action: "fail", reason: CONTAMINATION_REASON, attempts: attempts.length };
}

/**
 * 最终读数裁决（纯函数）：只有被接受那一轮的样本能进统计。
 * 污染轮的样本在这里被彻底丢弃——这正是「污染读数不进 max」的唯一实现点。
 */
export function resolveRun(attempts, opts) {
  const step = nextStep(attempts, opts);
  if (step.action === "accept") {
    const accepted = attempts[step.attempt - 1];
    return {
      status: "ok",
      acceptedAttempt: step.attempt,
      samples: accepted.samples.map((s) => s.mb),
    };
  }
  if (step.action === "fail") {
    // 两轮都只有不可测理由 ⇒ 报告「不可测」；只要有一轮含污染理由，仍按污染报告。
    const unmeasurable = attempts.every((a) => isUnmeasurableReasons(a.reasons ?? []));
    return {
      status: unmeasurable ? UNMEASURABLE_REASON : CONTAMINATION_REASON,
      acceptedAttempt: null,
      reason: unmeasurable ? UNMEASURABLE_REASON : step.reason,
      samples: [],
    };
  }
  return { status: "pending", acceptedAttempt: null, samples: [] };
}

function formatReasons(reasons) {
  return reasons
    .map((r) => `${r.kind}${r.sample ? `@sample ${r.sample}` : ""}`)
    .join(", ");
}

async function procTable() {
  // LC_ALL=C 固定 lstart 的月份/星期为英文，解析不随宿主 locale 漂移。
  const { stdout } = await execFileP("ps", ["-axo", "pid=,ppid=,rss=,lstart=,comm="], {
    env: { ...process.env, LC_ALL: "C" },
  });
  return parseProcTable(stdout);
}

/**
 * 一次调用取一组 pid 的 phys_footprint（bytes）。`footprint` 对找不到的 pid 只在 stderr 提示、
 * 其余照常输出（全部找不到时退出码 66），所以逐 pid 核对由 attachFootprint 完成；命令不存在或失败
 * 返回空 Map ⇒ 全部缺失 ⇒ 样本不可测（fail-closed）。与 ps 同一时刻先后调用，间隔 <0.1s，
 * 不再按 lstart 复核身份（pid 在这段间隔内被复用的概率可忽略）。
 */
export async function readFootprints(pids, runFn = execFileP) {
  if (pids.length === 0) return { byPid: new Map(), error: null };
  const args = ["-f", "bytes", "--noCategories", ...pids.flatMap((pid) => ["-p", String(pid)])];
  try {
    const { stdout } = await runFn("footprint", args, { maxBuffer: 1 << 24, env: { ...process.env, LC_ALL: "C" } });
    return { byPid: parseFootprintOutput(stdout), error: null };
  } catch (err) {
    // 退出码非零时 stdout 可能仍含部分进程的读数；只采信解析到的，缺的由调用方判不可测。
    return { byPid: parseFootprintOutput(err?.stdout ?? ""), error: String(err?.message ?? err).split("\n")[0] };
  }
}

/**
 * 等一组进程身份（pid+lstart）全部退出；返回超时后仍存活的 pid（空数组 = 已清干净）。
 * 按身份匹配：pid 被别的进程复用时不算「还活着」，避免假 stale 等待 15 秒。
 * `tableFn` 可注入（夹具测试用假进程表驱动，不碰真实 ps）。
 */
export async function waitForPidsGone(identities, timeoutMs, tableFn = procTable) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const alive = filterAliveIdentities(await tableFn(), identities).map((p) => p.pid);
    if (alive.length === 0 || Date.now() >= deadline) return alive;
    await sleep(250);
  }
}

/** 跑一轮：基线快照 → spawn → ready → settle → N 次采样 → kill，并给出污染判定。 */
async function measureRound({ attempt, bin, spawnEnv, previousAppHelperIdentities = [] }) {
  // 上一轮**本 app 的** helper（身份对 pid+lstart）若还活着，会被新一轮基线当成「预先存在」排除，读数假低——先等它们退出。
  // 外来客户端的残留不进这项检查：它们本来就会跨轮存活，新一轮的基线快照会把它们排除。
  const leftoverHelperPids = previousAppHelperIdentities.length
    ? await waitForPidsGone(previousAppHelperIdentities, HELPER_EXIT_TIMEOUT_MS)
    : [];
  const baselineWebKit = (await procTable()).filter(isWebKit);
  const baselinePids = new Set(baselineWebKit.map((p) => p.pid));
  console.log(
    `[perf] memory attempt ${attempt} baseline: ${baselineWebKit.length} webkit pids before spawn` +
      (leftoverHelperPids.length ? `（上一轮 helper 未退出：${leftoverHelperPids.join(",")}）` : "")
  );
  const spawnedAtMs = Date.now();
  const child = spawn(bin, [], { stdio: ["ignore", "pipe", "inherit"], env: spawnEnv });
  const appPid = child.pid;
  let buf = "";
  let readyElapsedMs = null;
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no LUMIR_READY within ${READY_TIMEOUT_MS}ms`)), READY_TIMEOUT_MS);
    child.on("error", (err) => { clearTimeout(timer); reject(err); });
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      if (readyElapsedMs === null && buf.includes(READY_PREFIX)) {
        readyElapsedMs = Date.now() - spawnedAtMs;
        clearTimeout(timer);
        resolve();
      }
    });
  });
  const samples = [];
  let lastAttribution = null;
  let appStartMs = spawnedAtMs;
  try {
    await ready;
    await sleep(SETTLE_MS);
    for (let i = 0; i < SAMPLES; i++) {
      const rssAttribution = attribute(await procTable(), appPid, baselinePids);
      const footprint = await readFootprints(rssAttribution.pids);
      const attribution = attachFootprint(rssAttribution, footprint.byPid);
      lastAttribution = attribution;
      if (attribution.footprintMissingPids.length > 0) {
        console.log(
          `::warning::[perf] memory footprint 缺读数 ${i + 1}/${SAMPLES} (attempt ${attempt}): ` +
            `[${attribution.footprintMissingPids.join(",")}]（样本判不可测，不回退 RSS）` +
            (footprint.error ? `；footprint: ${footprint.error}` : "")
        );
      }
      if (i === 0) {
        const appRow = attribution.processes.find((p) => p.pid === appPid);
        appStartMs = parseLstartEpochMs(appRow?.lstart) ?? spawnedAtMs;
      }
      // processes 是逐样本明细：整轮并集（mergeProcessDetails）靠它保留中途出现后又退出的 helper。
      samples.push({
        mb: attribution.mb,
        rssMb: attribution.rssMb,
        helperPids: attribution.helperPids,
        helperRssKB: attribution.helperRssKB,
        helperFootprintBytes: attribution.helperFootprintBytes,
        footprintMissingPids: attribution.footprintMissingPids,
        processes: attribution.processes,
      });
      // 前半段是 CI 日志解析的历史口径（report §2 的 dataset 抓取：RSS MB + 进程数），逐字节不变；
      // footprint 门禁值追加在行尾，旧抓取正则照旧只取到 RSS。
      console.log(
        `[perf] memory sample ${i + 1}/${SAMPLES}: ${rssAttribution.mb.toFixed(1)}MB ` +
          `(${rssAttribution.pids.length} processes attributed) footprint ${attribution.mb.toFixed(1)}MB (gate)`
      );
      console.log(
        `[perf] memory helpers ${i + 1}/${SAMPLES} (attempt ${attempt}): ` +
          `${attribution.helperPids.length} webkit [${attribution.helperPids.join(",")}]`
      );
      if (i < SAMPLES - 1) await sleep(INTERVAL_MS);
    }
  } finally {
    // 杀 app 主进程即可：已验证 WebKit 子进程随主进程退出
    try { child.kill("SIGKILL"); } catch { /* 已退出 */ }
    await waitForAppExit(child);
  }
  // 全轮并集：末样本之前退出的 helper 只存在于中间样本，必须从并集里保留其 pid/ppid/lstart/comm。
  const attributed = mergeProcessDetails(samples);
  const unionHelpers = attributed.filter(isWebKit);
  // app 退出后仍存活的 helper：本 app 的 helper 随主进程退出，活下来的属于别的客户端。
  const survivors = await waitForHelperSurvivors(unionHelpers, SURVIVAL_GRACE_MS);
  const round = assessRound({
    attempt,
    samples,
    unionHelpers,
    appStartMs,
    readyElapsedMs,
    survivors,
    staleHelperPids: leftoverHelperPids,
    appPid,
  });
  for (let i = 0; i < round.samples.length; i++) {
    if (round.samples[i] === samples[i]) continue;
    const dropped = samples[i].helperPids.filter((pid) => !round.samples[i].helperPids.includes(pid));
    console.log(
      `[perf] memory foreign ${i + 1}/${SAMPLES} (attempt ${attempt}): ` +
        `${dropped.length} webkit [${dropped.join(",")}] 已剔除（late+survived）`
    );
  }
  if (round.foreignHelperPids.length > 0) {
    console.log(
      `[perf] memory foreign helpers (attempt ${attempt}): ${round.foreignHelperPids.length} [${round.foreignHelperPids.join(",")}] ` +
        `（earlyWindow=${round.earlyWindowMs}ms；app 退出后仍存活 ${survivors.length} 个）`
    );
  }
  if (round.unparsableHelpers.length > 0) {
    console.log(
      `::warning::[perf] memory unparsable helper lstart (attempt ${attempt}): ` +
        `[${round.unparsableHelpers.map((p) => p.pid).join(",")}]（时间证据不可用，整轮判污染）`
    );
  }
  return {
    ...round,
    attempt,
    helperPidsAtExit: lastAttribution ? lastAttribution.helperPids : [],
    leftoverHelperPids,
    attributedPids: [...new Set(attributed.map((p) => p.pid))].sort((a, b) => a - b),
    attributed,
    excludedBaselineWebKit: toProcessDetails(baselineWebKit),
  };
}

/**
 * 一轮的纯函数收尾（生产 measureRound 与夹具测试共用同一接线）：
 * 分类外来 → 按身份逐样本剔除 → 轮级不可判别理由 → evaluateRound。
 * `samples` 保持原样本（含 processes/rss），返回的 `samples` 是剔除后的；`rawSamples` 留存调整前 MB。
 */
export function assessRound({
  attempt,
  samples,
  unionHelpers,
  appStartMs,
  readyElapsedMs = 0,
  survivors = [],
  staleHelperPids = [],
  appPid,
}) {
  const earlyWindowMs = Math.max(EARLY_WINDOW_MS, readyElapsedMs + READY_MARGIN_MS);
  const classified = classifyForeignHelpers({ helpers: unionHelpers, appStartMs, earlyWindowMs, survivors });
  const adjusted = samples.map((sample) => excludeForeignHelpers(sample, classified.foreign));
  const roundReasons = [];
  // 采样一个都没拿到 / 单个样本不可测 —— 都是测量问题，与污染轮同路径整轮丢弃（不写结果文件）。
  if (samples.length === 0) {
    roundReasons.push({ sample: null, kind: "no-samples", detail: {} });
  }
  samples.forEach((sample, i) => {
    for (const reason of sampleInvalidReasons(sample, appPid)) {
      roundReasons.push({ sample: i + 1, ...reason });
    }
  });
  if (classified.unexplainedSurvivors.length > 0) {
    roundReasons.push({
      sample: null,
      kind: "helper-survived-app",
      detail: { helperPids: classified.unexplainedSurvivors.map((p) => p.pid).sort((a, b) => a - b) },
    });
  }
  if (classified.unparsableHelpers.length > 0) {
    roundReasons.push({
      sample: null,
      kind: "helper-lstart-unparsable",
      detail: { helperPids: classified.unparsableHelpers.map((p) => p.pid).sort((a, b) => a - b) },
    });
  }
  // evaluateRound 对空样本会抛错；不可测本身已经是拒绝理由，这里直接构造同等形状的判定。
  const evaluation =
    adjusted.length === 0
      ? { contaminated: true, reasons: roundReasons }
      : evaluateRound(adjusted, { staleHelperPids, extraReasons: roundReasons });
  const last = samples.at(-1);
  const lastLstartByPid = new Map((last?.processes ?? []).map((p) => [p.pid, p.lstart]));
  const foreignKeys = new Set(classified.foreign.map(identityKey));
  const appHelperIdentitiesAtExit = (last?.helperPids ?? [])
    .filter((pid) => !foreignKeys.has(`${pid}\u0000${lastLstartByPid.get(pid)}`))
    .map((pid) => ({ pid, lstart: lastLstartByPid.get(pid) }));
  const helperRssBySample = samples.map((sample) =>
    (sample.processes ?? [])
      .filter((p) => sample.helperPids.includes(p.pid))
      .map((p) => ({
        pid: p.pid,
        lstart: p.lstart,
        rssKB: p.rssKB,
        ...(p.footprintBytes === undefined ? {} : { footprintBytes: p.footprintBytes }),
      }))
  );
  return {
    attempt,
    contaminated: evaluation.contaminated,
    reasons: evaluation.reasons,
    helperCounts: adjusted.map((s) => s.helperPids.length),
    sampleHelperPids: adjusted.map((s) => s.helperPids),
    rawSamples: samples.map((s) => s.mb),
    rawRssSamples: samples.map((s) => s.rssMb ?? null),
    rssSamples: adjusted.map((s) => s.rssMb ?? null),
    samples: adjusted,
    helperRssBySample,
    foreignHelperPids: classified.foreign.map((p) => p.pid),
    foreignHelpers: classified.foreign,
    unparsableHelpers: classified.unparsableHelpers,
    survivedAfterAppExit: survivors.map(({ pid, lstart, comm, rssKB }) => ({ pid, lstart, comm, rssKB })),
    earlyWindowMs,
    // stale 检查只看本 app 的 helper：按身份对（pid+lstart）落盘，避免 pid 复用误等/误放。
    appHelperIdentitiesAtExit,
    appHelperPidsAtExit: appHelperIdentitiesAtExit.map((p) => p.pid),
  };
}

/** kill 后等 helper 消失；返回观察窗结束时仍存活的并集成员（pid+lstart 匹配，防 pid 复用）。 */
export async function waitForHelperSurvivors(helpers, timeoutMs, tableFn = procTable) {
  if (helpers.length === 0) return [];
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const alive = filterAliveIdentities((await tableFn()).filter(isWebKit), helpers);
    if (alive.length === 0 || Date.now() >= deadline) return alive;
    await sleep(250);
  }
}

/**
 * 单轮完整诊断摘要（纯函数）。meta.attempts[] 与连续污染诊断件共用这一份：
 * 被丢弃的轮次也必须带齐 attributed（全轮并集）与该轮的 excludedBaselineWebKit。
 */
export function summarizeAttempt(a) {
  return {
    attempt: a.attempt,
    contaminated: a.contaminated,
    reasons: a.reasons,
    // samples 是剔除后的（门禁口径）；rawSamples 是剔除前，配合 helperRssBySample 可独立重算扣减。
    samples: a.samples.map((s) => s.mb),
    rawSamples: (a.rawSamples ?? a.samples.map((s) => s.mb)),
    rssSamples: a.rssSamples ?? [],
    rawRssSamples: a.rawRssSamples ?? [],
    helperRssBySample: a.helperRssBySample ?? [],
    helperCounts: a.helperCounts,
    sampleHelperPids: a.sampleHelperPids,
    helperPidsAtExit: a.helperPidsAtExit,
    appHelperPidsAtExit: a.appHelperPidsAtExit ?? [],
    appHelperIdentitiesAtExit: a.appHelperIdentitiesAtExit ?? [],
    foreignHelperPids: a.foreignHelperPids ?? [],
    foreignHelpers: a.foreignHelpers ?? [],
    unparsableHelpers: a.unparsableHelpers ?? [],
    survivedAfterAppExit: a.survivedAfterAppExit ?? [],
    earlyWindowMs: a.earlyWindowMs ?? null,
    leftoverHelperPids: a.leftoverHelperPids,
    attributedPids: a.attributedPids,
    attributed: a.attributed,
    excludedBaselineWebKit: a.excludedBaselineWebKit,
  };
}

/** 成功结果的 meta（纯函数，便于夹具测试与连续污染诊断共用的摘要形状）。 */
export function buildMeta({ attempts, acceptedAttempt, panes, xdgConfigHome, home }) {
  const accepted = attempts[acceptedAttempt - 1];
  return {
    samplesRequested: SAMPLES,
    settleMs: SETTLE_MS,
    intervalMs: INTERVAL_MS,
    attributedPids: accepted.attributedPids,
    attributed: accepted.attributed,
    excludedBaselineWebKit: accepted.excludedBaselineWebKit,
    gateMetric: GATE_METRIC,
    rawSamples: accepted.rawSamples ?? [],
    rssSamples: accepted.rssSamples ?? [],
    rawRssSamples: accepted.rawRssSamples ?? [],
    helperRssBySample: accepted.helperRssBySample ?? [],
    foreignHelperPids: accepted.foreignHelperPids ?? [],
    foreignHelpers: accepted.foreignHelpers ?? [],
    unparsableHelpers: accepted.unparsableHelpers ?? [],
    survivedAfterAppExit: accepted.survivedAfterAppExit ?? [],
    earlyWindowMs: accepted.earlyWindowMs ?? null,
    contaminationPolicy: CONTAMINATION_POLICY,
    attemptsUsed: attempts.length,
    acceptedAttempt,
    attempts: attempts.map(summarizeAttempt),
    residualRisk: RESIDUAL_RISK,
    panes,
    xdgConfigHome,
    home,
    note:
      "门禁样本值 = 被归因进程（app 子孙 + 基线差集归因的 WebKit XPC）的 phys_footprint 合计（footprint -f bytes），" +
      "门禁比较值为 max；RSS 合计只作诊断（rssSamples，含 shared pages、系统性偏高），逐进程 rssKB / footprintBytes 见 attributed" +
      "；任一被归因进程取不到 footprint ⇒ 该样本不可测、不回退 RSS" +
      "；late+survived 的外来 helper 已从两种合计与 helper 计数中剔除（明细见 foreignHelpers），" +
      "早到但存活、无法判别归属的 helper 仍判污染；污染轮读数整轮丢弃、不进统计（诊断见 meta.attempts）" +
      `；合成隔离 fixture：独立 HOME/XDG，panes=${panes}（0=无 vault，1/2=合成 vault 启动恢复）`,
  };
}

/**
 * 连续污染诊断件的内容（纯函数，便于夹具测试形状）。与成功结果的 meta 共用 summarizeAttempt，
 * 因此被丢弃的每一轮都带齐 attributed（全轮并集）与该轮 excludedBaselineWebKit。
 */
export function buildContaminatedPayload({ metric, attempts, panes, xdgConfigHome, home, reason, now = new Date() }) {
  return {
    metric,
    // 诊断件与 ::error:: 标题同口径：不可测不进「污染」命名，读 CI 日志第一眼即可分流。
    status: reason === UNMEASURABLE_REASON ? UNMEASURABLE_REASON : "contaminated",
    reason,
    gateEligible: false,
    attemptsUsed: attempts.length,
    attempts: attempts.map(summarizeAttempt),
    meta: {
      ts: now.toISOString(),
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      ci: !!process.env.CI,
      settleMs: SETTLE_MS,
      intervalMs: INTERVAL_MS,
      contaminationPolicy: CONTAMINATION_POLICY,
      residualRisk: RESIDUAL_RISK,
      panes,
      xdgConfigHome,
      home,
    },
  };
}

async function writeFailureDiagnostic(args) {
  const outDir = resultsDir();
  await mkdir(outDir, { recursive: true });
  const kind = args.reason === UNMEASURABLE_REASON ? UNMEASURABLE_REASON : "contaminated";
  const file = path.join(outDir, `${args.metric}-${kind}.json`);
  await writeFile(file, JSON.stringify(buildContaminatedPayload(args), null, 2) + "\n");
  return file;
}

async function main() {
  // 缺省与 CI 同口径：独立 HOME/XDG + 无 last_vault 的合成空配置，不继承宿主 vault。
  // 显式 PERF_MEM_PANES=0|1|2 保留原变体及独立结果文件；1/2 使用合成 vault 与启动恢复会话。
  const explicitPanes = process.env.PERF_MEM_PANES;
  const panes = explicitPanes === undefined ? 0 : Number(explicitPanes);
  if (![0, 1, 2].includes(panes)) {
    console.error(`[perf] PERF_MEM_PANES 只接受 0/1/2（缺省=0，无 vault），收到 ${JSON.stringify(explicitPanes)}`);
    process.exit(2);
  }
  if (!Number.isInteger(SAMPLES) || SAMPLES < 1) {
    console.error(`[perf] PERF_MEM_SAMPLES 只接受正整数，收到 ${JSON.stringify(process.env.PERF_MEM_SAMPLES)}`);
    process.exit(2);
  }
  if (!Number.isFinite(SETTLE_MS) || SETTLE_MS < 0) {
    console.error(`[perf] PERF_MEM_SETTLE_MS 只接受非负数，收到 ${JSON.stringify(process.env.PERF_MEM_SETTLE_MS)}`);
    process.exit(2);
  }
  const bin = appBinary();
  const fixture = await createAppFixture({ panes });
  const spawnEnv = fixture.env;
  const metric = explicitPanes === undefined ? "resident-memory" : `resident-memory-pane${panes}`;
  try {
    // 先删上一轮遗留的门禁结果：本轮若两轮都污染（不写结果），陈旧读数不得让 check-thresholds 假绿。
    await rm(path.join(resultsDir(), `${metric}.json`), { force: true });

    const attempts = [];
    let step = nextStep(attempts);
    while (step.action === "measure") {
      const previous = attempts[attempts.length - 1];
      const round = await measureRound({
        attempt: step.attempt,
        bin,
        spawnEnv,
        previousAppHelperIdentities: previous ? previous.appHelperIdentitiesAtExit ?? [] : [],
      });
      attempts.push(round);
      const foreignNote = (round.foreignHelperPids?.length ?? 0) > 0
        ? `（剔除外来 helper ${round.foreignHelperPids.length} 个）`
        : "";
      console.log(
        `[perf] memory attempt ${round.attempt}: ` +
          (round.contaminated
            ? `${isUnmeasurableReasons(round.reasons) ? UNMEASURABLE_REASON : CONTAMINATION_REASON}（${formatReasons(round.reasons)}）`
            : `clean${foreignNote}`)
      );
      step = nextStep(attempts);
      if (step.action === "measure") await sleep(RETRY_BACKOFF_MS);
    }

    const resolved = resolveRun(attempts);
    if (resolved.status === "ok") {
      await writeResult({
        metric,
        unit: "MB",
        contract: CONTRACT_MB,
        samples: resolved.samples,
        meta: buildMeta({
          attempts,
          acceptedAttempt: resolved.acceptedAttempt,
          panes,
          xdgConfigHome: spawnEnv.XDG_CONFIG_HOME,
          home: spawnEnv.HOME,
        }),
      });
      if (attempts.length > 1) {
        console.log(
          `::warning::[perf] ${metric}: 首轮污染已整轮丢弃（${formatReasons(attempts[0].reasons)}），` +
            `采用第 ${resolved.acceptedAttempt} 轮读数`
        );
      }
      return;
    }

    const diagnostic = await writeFailureDiagnostic({
      metric,
      attempts,
      panes,
      xdgConfigHome: spawnEnv.XDG_CONFIG_HOME,
      home: spawnEnv.HOME,
      reason: resolved.reason,
    });
    console.error(
      `::error::[perf] ${metric}: ${resolved.reason}——连续 ${attempts.length} 轮` +
        `${resolved.reason === UNMEASURABLE_REASON ? "不可测（没拿到有效读数）" : "污染"}，已达 ${MAX_ATTEMPTS} 轮上限，不再重试；` +
        `本轮读数全部丢弃，不写 ${metric}.json（check-thresholds 将报「结果缺失」而非「超阈」）。诊断：${diagnostic}`
    );
    for (const a of attempts) {
      console.error(`[perf] ${metric} attempt ${a.attempt} reasons: ${JSON.stringify(a.reasons)}`);
    }
    process.exitCode = 1;
  } finally {
    await fixture.cleanup();
  }
}

function isDirectRun() {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// 只有直接执行才跑测量；被夹具测试 import 时只暴露上面的纯函数（无副作用）。
if (isDirectRun()) await main();
