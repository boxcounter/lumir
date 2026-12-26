#!/usr/bin/env node
// Lumir 真机验收套件 —— runner。
//
// 用法：
//   node scripts/acceptance/run.mjs                 # 跑全部场景（= --batch full）
//   node scripts/acceptance/run.mjs --batch core    # 只跑核心批（front-matter 的 tier: core）
//   node scripts/acceptance/run.mjs --batch bundle  # 只跑 requires: bundle 的通知点击链路
//   node scripts/acceptance/run.mjs 01 08           # 只跑筛选词命中的场景（精确 id → item 项号 → id 前缀）
//   node scripts/acceptance/run.mjs --list          # 列出场景（配合 --batch 看该批有哪些）
//   node scripts/acceptance/run.mjs --keep-app      # 跑完保留 app（人工接手看现场）
//   node scripts/acceptance/run.mjs --check         # 静态校验场景（不真机、不建锁）
//   LUMIR_ACCEPTANCE_DISPLAY=secondary node scripts/acceptance/run.mjs …  # 副屏放置（opt-in，见 README）
//
// 真跑批先抢 `/tmp/lumir-acceptance-rmachine.lock`：同机已有跑批时拒绝启动，不再靠人工约定串行
// （显式覆写 `LUMIR_ACCEPTANCE_VAULT` 到别的 vault 则跳过锁，按「各自隔离」并行——见下方 acquireRmachineLock）。
//
// 设计（docs/process/real-machine-acceptance.md）：起真实 app（`pnpm tauri dev`，WKWebView 非
// chromium 近似）→ 驱动（driver，MCP stdio）→ AX/内容断言 + 截图证据 → .local/acceptance/<日期>/（git 外）。
// 每个场景前重置验收 vault、重置隔离配置、重启 app——场景之间零串扰，代价是每次重启几秒。
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { AGENT_MODE_ENV, CuClient, agentModeMessage, resolveDriverBin } from "./lib/cu.mjs";
import { sessionIds, sessionPlan, sessionRequested } from "./lib/session-plan.mjs";
import {
  acceptPort,
  acceptanceBundleId,
  assertAcceptanceBundleIdentity,
  assertBundleExecutable,
  assertSafeTargets,
  bundleBinary,
  copyFixture,
  writeVaultPolicy,
  launchApp,
  listLumirInstances,
  localProviderEndpoints,
  prepareSeed,
  probeTcpPort,
  productBundleId,
  readBundleId,
  reclaimPort,
  resetCronState,
  resetCronScriptApprovals,
  setLoopbackPort,
  resetPositions,
  resetRecovery,
  resetAgentDefinitions,
  resetHarness,
  resetLogs,
  resetRegistry,
  resetSecondVault,
  resetSessions,
  resetVault,
  resetWindowState,
  SCENARIO_CONFIG_KEYS,
  stopApp,
  writeConfig,
} from "./lib/app.mjs";
import {
  foregroundNote,
  frontmostPid,
  pinWindowSize,
  tryForeground,
  waitAppReady,
  waitStartupRestore,
} from "./lib/drive.mjs";
import {
  activateByPid,
  acquirePauseLock,
  assertNoActivePause,
  assertPauseExclusive,
  PauseFailed,
  PAUSE_LOCK,
  pauseFailureExitCode,
  pauseClosingNote,
  quitInstalledByCmdQ,
  readSaveAllLog,
  registerActiveRunner,
  releasePauseLock,
  runInstalledPause,
  verifyInstalledTarget,
  triggerSaveAllMenuItem,
  unregisterActiveRunner,
  waitSaveAllCompletion,
} from "./lib/installed-app.mjs";
import { Evidence, appendRunLog, writeSummary } from "./lib/evidence.mjs";
import { checkScenario, loadScenario, runScenario } from "./lib/execute.mjs";
import {
  describeScreen,
  describeScreens,
  DISPLAY_ENV,
  displayModeFromEnv,
  formatBounds,
  placeWindowOnDisplay,
  prepareSecondaryDisplay,
  screenByKey,
} from "./lib/display.mjs";
import { DEFAULT_BATCH, parseBatchArgs, selectBatch, selectScenarios, summarizeTiers, TIERS } from "./lib/batches.mjs";
import { checkCoverage } from "./coverage.mjs";
import { assertNoForeignLumir, foreignDrift, foreignLines, foreignPolicyFor, snapshotForeign } from "./lib/foreign-lumir.mjs";
import {
  acquireRmachineLock,
  LockBusyError,
  needsRmachineLock,
  releaseRmachineLock,
  RMACHINE_LOCK,
} from "./lib/rmachine-lock.mjs";
import {
  buildPlan,
  compareReadings,
  deriveLane,
  driftProblem,
  foregroundGuardViolation,
  ledgerState,
  readingOf,
  scenarioCapabilities,
  setDeliveryMode,
} from "./lib/delivery.mjs";
import {
  loadLedger,
  priorComparisonNote,
  loadManifest,
  parseLaneArgs,
  readDriverInfo,
  saveLedger,
  scenarioFingerprint,
} from "./lib/lanes.mjs";
import { runPreflight } from "./lib/preflight-order.mjs";
import { assertDesktopUnlocked, pauseActivityGuard } from "./lib/desktop-check.mjs";
import { runIndependent, splitIndependentRuns } from "./lib/independent-runs.mjs";
import { envHome, InfraError, infraNoticeLines, log, mkdirp, repoRoot, resultsRoot, sleep, vaultDir } from "./lib/util.mjs";
import { startStub } from "./stubs/web-stub.mjs";
import { startLoopbackStub } from "./stubs/loopback-stub.mjs";
// 本地桩的身份判据（P3-2）：只认桩自己导出的 id，不在 runner 里另抄一份字面量（REVIEW.md
// 「同一语义两处真源」条）。将来新增本地桩时在这里补一条 import。
import { STUB_ID as ANTHROPIC_STUB_ID } from "./stubs/anthropic-stub.mjs";

// `--lane background|foreground|all`（缺省 all：先后台、再前台）：先于批次参数解析剥掉，
// 免得它的取值被当成场景筛选词（README「输入投递」节）。
const laneArgs = parseLaneArgs(process.argv.slice(2));
if (laneArgs.problems.length) {
  for (const p of laneArgs.problems) log(`✗ ${p}`);
  process.exit(2);
}
const lane = laneArgs.lane;
const args = laneArgs.rest;
const keepApp = args.includes("--keep-app");
// 安装版显式暂停（change add-acceptance-installed-app-pause）：**只有显式给这个开关**才会
// 触达 /Applications/Lumir.app（默认行为一字不变）。`--check` / `--list` 两个早退出口在
// 碰机器资源之前就返回，因此带上它也只是静态查询、不建锁、不登记。
const pauseInstalled = args.includes("--pause-installed");
/** 本次跑批的安装版暂停结局（由 runInstalledPause 就地更新）：收尾 / 信号路径据此如实声明
 *  「安装版现在是什么状态」，且**从不**重开 / 恢复它。 */
const pauseOutcome = { requested: pauseInstalled, touched: false, state: "skipped", target: null };
// `--batch <档>`（M749）：批次的唯一真源是场景 front-matter 的 `tier:`，这里只解析与筛选
// （实现见 lib/batches.mjs，参数解析放在纯函数里才能钉住「批次取值不会被当成 id 前缀」）。
// 缺省 `full` 是**全量**：不带 --batch 的跑批与分层前逐条相同，分层不得静默收窄默认行为。
const batchArgs = parseBatchArgs(args);
const batch = batchArgs.batch;
if (batchArgs.problems.length) {
  for (const p of batchArgs.problems) log(`✗ ${p}`);
  log(`\n批次参数不合法：--batch 取 ${TIERS.join(" / ")} 之一（缺省 ${DEFAULT_BATCH}，= 全量）`);
  process.exit(2);
}
const filters = batchArgs.positional;

/**
 * 副屏放置（opt-in，`LUMIR_ACCEPTANCE_DISPLAY`）的取值校验：闭集合（未设 / 空串 / primary /
 * secondary），在碰任何机器资源之前退出。写错一个字母不能悄悄回到主屏——那会让人以为副屏生效了
 * （README「副屏放置」节是口径的 canonical 居所）。
 */
let displayMode;
try {
  displayMode = displayModeFromEnv();
} catch (e) {
  log(`✗ ${e.message}`);
  process.exit(2);
}
const scenariosDir = path.join(repoRoot(), "scripts/acceptance/scenarios");

/**
 * 套件的**语言面**（M284）：所有场景默认跑在这一档界面语言下，场景可用 front-matter 的
 * `config: { language: … }` 覆盖（场景 60 钉 `en`）。
 *
 * 为什么要由套件自己钉住、而不是跟随产品的出厂默认：`[ui] language` 的出厂值会变（M282 把它
 * 从 `zh` 裁成 `en`），而断言里的 chrome 文案（`关闭 `/`保存并切换`/`vault：…`）只可能是**某一
 * 档**语言的取值——跟随默认值的场景会在默认值改判的那一刻整批静默变红（M284 的 finding：
 * `.tower/comms/findings/20260928-worker-impl-vault-perf-bug-m282-en-27-chrome.md`）。
 * 取值与两侧覆盖边界见套件 README 的「语言面」节（canonical 居所）。
 */
const SUITE_LANGUAGE = "zh";

/**
 * 套件钉尺寸的目标（M491）：从 `src-tauri/tauri.conf.json` 的 `app.windows[0]` 现场读——
 * 与 `launchApp` 的同一份真源（REVIEW.md 「同一语义两处真源」条：窗口配置只有一份真源），不在这里手抄
 * 1200×800；产品侧 apply_startup_size 把该尺寸降级为占位、首启取工作区 90%（lib.rs:242-322，
 * 见 README「窗口几何」），钉尺寸即把窗口恢复成构建配置的占位值。读不到 width/height 抛错，
 * 不回落字面量。
 */
function suiteWindowSize() {
  const conf = JSON.parse(readFileSync(path.join(repoRoot(), "src-tauri", "tauri.conf.json"), "utf8"));
  const w = conf.app?.windows?.[0];
  if (!w?.width || !w?.height) {
    throw new Error("suiteWindowSize：src-tauri/tauri.conf.json 的 app.windows[0] 缺 width/height");
  }
  return { width: w.width, height: w.height };
}

/**
 * 豁免钉尺寸的场景（M491）：126-window-geometry 的判据**本体**就是「首启 = 工作区 90% / 按存档
 * 恢复 / 越界钳制 / 损坏回落」这条产品启动行为（spec: app-window）——钉尺寸会把它每一步的几何
 * 断言全部判红。豁免按场景 id 显式列出：front-matter 级开关要动 execute.mjs 的静态校验面与
 * 场景文件，超出本 mission 的 scope；这份清单是刻意的窄例外（只有这一个场景的 oracle 建立在
 * 「启动尺寸不被套件碰」上），新增豁免必须附同等理由。
 */
const NO_PIN_WINDOW_SCENARIOS = new Set(["126-window-geometry"]);

/**
 * 本场景的启动会不会恢复标签条（M516）：`seed.sessions` 里任一会话带非空 `tabs`（含 `panes`
 * 形态的每个 pane）即为真。**只有这种启动才有「恢复窗口」**——没有会话（或会话为空）的场景
 * 不付这个等待，也就不会被启动门拖慢。判据只看 seed 声明，不读盘、不猜产品行为。
 *
 * 为什么按「有没有标签要恢复」分流而不是全场景统一等：门本身要等的是一个**正**观测
 * （见 `drive.mjs` 的 `waitStartupRestore`），没有标签要恢复的启动拿不到这个观测、只能靠
 * 超时收场——那会让每个无会话场景白等一次超时。分流点因此只能落在「本场景有没有恢复段」。
 */
function seedHasRestoredTabs(seed) {
  for (const session of Object.values(seed?.sessions ?? {})) {
    if ((session?.panes ?? []).some((pane) => (pane?.tabs?.length ?? 0) > 0)) return true;
    if ((session?.tabs?.length ?? 0) > 0) return true;
  }
  return false;
}

async function listScenarios() {
  const names = (await readdir(scenariosDir)).filter((n) => n.endsWith(".md")).sort();
  const out = [];
  for (const n of names) out.push(await loadScenario(path.join(scenariosDir, n)));
  return out;
}

const all = await listScenarios();
// 批次池（M749）：`--batch` 只决定**从哪里取场景**，不动单个场景的判据。
const pool = selectBatch(all, batch);
// 位置参数（M758）：逐词按「精确 id → item 项号 → id 前缀」取第一个有命中的级（实现见
// batches.mjs 的 selectScenarios）。解析域是**全量**、再与批次池取交集——`--batch` 不得改变
// 一个筛选词的含义（否则 `--batch core 13` 会因 13-toc 不在核心批而退回前缀级、静默拉进
// 130–139）。`--check` / `--list` / 真跑批都走这一次解析，「显示」与「执行」因此同源。
const selection = selectScenarios(all, filters, pool);
const selected = selection.selected;
const MATCH_LABELS = { id: "精确 id", item: "item 项号", prefix: "id 前缀" };
const filterLine = ({ filter, kind, ids }) =>
  `筛选 ${filter === "" ? '""' : filter} → ${kind ? MATCH_LABELS[kind] : "无命中"}：${ids.length} 个${ids.length ? `（${ids.join(", ")}）` : ""}`;
const logFilters = () => {
  for (const entry of selection.byFilter) log(filterLine(entry));
};
if (selection.unmatched.length) {
  // 筛选词写错（或该 id 已改名）时不能静默跑 0 条、更不能退回前缀把范围放大：真跑批与
  // `--check` / `--list` 一律退出码 2，与批次参数写错同档（均在碰任何机器资源之前）。
  for (const entry of selection.byFilter.filter((e) => !e.kind)) log(`✗ ${filterLine(entry)}`);
  log(
    `\n筛选词按「精确 id → item 项号 → id 前缀」逐级匹配，一个词至少命中一级；` +
      `本次筛选域为全量 ${all.length} 个场景，用 --list 查看可用 id。`,
  );
  process.exit(2);
}
if (args.includes("--check")) {
  // 静态校验：不真机、秒级，写场景时先用它挡掉 key 拼错、断言形态写错这类低级错。
  // 带筛选词时先报「真跑会跑哪几条」（与跑批同一个 selectScenarios）；校验面仍是全部场景
  // ——`--check` 判的是制品本身，不因筛选收窄。
  if (filters.length) {
    logFilters();
    log(`筛选后选中 ${selected.length} 个场景：${selected.map((s) => s.id).join(", ") || "（无）"}\n`);
  }
  const problems = all.flatMap(checkScenario);
  // 覆盖表（M690）：`scripts/acceptance/COVERAGE.md` 由场景 front-matter 生成，这里判它与场景
  // 一致、以及 id / item / title 必填、id 唯一、item 在覆盖表内一项一行（场景间共用 item 合法）。
  // 实现只有一份（coverage.mjs），docs-check.sh 调的是同一份——两处各写一遍必然漂移
  // （REVIEW.md「同一语义两处真源」条）。tier 的闭集合 / 缺标 / 与 requires 的一致性（M749）同在
  // 这份实现里判，故这里不另判一遍（同一件事两处判会给出两套报错格式）。
  const coverageProblems = await checkCoverage({ scenarios: all });
  const allProblems = [...problems, ...coverageProblems];
  for (const s of all) log(`CHECK ${allProblems.some((p) => p.startsWith(`${s.id}:`)) ? "FAIL" : "PASS"} ${s.id}`);
  log(`CHECK ${coverageProblems.length ? "FAIL" : "PASS"} COVERAGE.md（生成一致性 + id/item/title + tier）`);
  // 分档条数（M749）：`--check` 是能秒级回答「各批各有多少条」的唯一入口，写进 PASS 输出让
  // 「批次筛选有没有漏」可对账（full 是全量，故它的条数恒等于场景数）。
  const counts = summarizeTiers(all);
  log(`批次条数：${TIERS.map((tier) => `${tier} ${counts[tier]}`).join(" / ")}（full 批跑全部 ${all.length} 个）`);
  if (allProblems.length) {
    log("");
    for (const p of allProblems) log(`  ✗ ${p}`);
    process.exit(1);
  }
  log(`\n场景静态校验通过（${all.length} 个）`);
  process.exit(0);
}
// 终端只能查询会话支持范围，不持有也不尝试发现桌面授权。必须先于暂停安装版及任何预检副作用。
if (sessionRequested()) {
  if (!args.includes("--list")) {
    log(agentModeMessage());
    process.exit(2);
  }
  try {
    const wanted = filters.length ? selected : selected.filter((s) => sessionIds.includes(s.id));
    if (!wanted.length) throw new InfraError("筛选范围中没有支持的会话场景");
    for (const s of wanted) {
      const { fingerprint } = sessionPlan(s.id, s.file);
      log(`${s.id}  ${s.title}  会话候选 ${fingerprint}（未执行）  ${priorComparisonNote(s.id, fingerprint)}`);
    }
    process.exit(0);
  } catch (error) {
    log(error.message);
    process.exit(2);
  }
}
// 只供原有外部驱动 CLI 显式分批。父进程不碰桌面、端口或锁。每个子批回到相同的正式校验入口。
async function dispatchIndependent() {
  const { spawnSync } = await import("node:child_process");
  // 两种模式同时配置时也不允许自动分批，避免跨越宿主权限边界。
  if (lane !== "all" || keepApp || process.env[AGENT_MODE_ENV] === "1") {
    throw Error("独立分批仅限外部驱动、--lane all 且不保留实例；不能用它替代会话授权");
  }
  const info = readDriverInfo(resolveDriverBin().bin);
  if (!info) throw Error("无法核实驱动身份，不能拆批");
  const manifest = loadManifest(info.driver);
  const problem = driftProblem(manifest, info);
  if (problem) throw Error(problem);
  const runs = planFor(selected, "all", manifest, info).runs;
  const result = await runIndependent({ runs, pauseInstalled, execute: ({ lane, ids, pause }) => {
    const flags = ["--lane", lane, ...(lane === "background" ? ["--verified-only"] : []), ...(pause ? ["--pause-installed"] : []), ...ids];
    if (args.includes("--list")) {
      log(`仅预览：${JSON.stringify(flags)}`);
      return 0;
    }
    const child = spawnSync(process.execPath, [process.argv[1], ...flags], { stdio: "inherit" });
    if (child.error || child.signal) throw child.error ?? Error(`子批被信号 ${child.signal} 中止`);
    return child.status;
  }});
  if (!args.includes("--list")) log(`独立分批结果：${JSON.stringify(result)}`);
  return result.exitCode;
}

if (args.includes("--split-independent")) {
  try {
    process.exit(await dispatchIndependent());
  } catch (error) {
    log(`独立分批中止：${error.message}`);
    process.exit(2);
  }
}
if (args.includes("--list")) {
  if (filters.length) logFilters();
  // 每行带推导出的能力类集合与跑道（README「输入投递」节）；跑道需要驱动身份 + 清单，读不到就按仅前台。
  const listInfo = (() => {
    try {
      return readDriverInfo(resolveDriverBin().bin);
    } catch {
      return null;
    }
  })();
  // 列举不是授权。保留筛选结果，但不能把过期或损坏的清单当成本版跑道。
  let listManifest, problem;
  try {
    listManifest = loadManifest(listInfo?.driver ?? null);
    problem = driftProblem(listManifest, listInfo);
  } catch (e) {
    problem = e.message;
  }
  if (problem) log(`仅列举，无法确认本版跑道：${problem}`);
  for (const s of selected) {
    const d = problem ? scenarioCapabilities(s) : deriveLane(s, listManifest);
    const laneText = problem ? "跑道未确认" : `跑道 ${d.lane}`;
    log(`${s.id}\t（验收项 ${s.item}）\t${s.tier}\t${s.title}\t能力类[${d.classes.join(",") || "无输入"}]\t${laneText}`);
  }
  log(
    filters.length
      ? `\n批次 ${batch}：${selected.length} 个（筛选自该批 ${pool.length} 个 / 全部 ${all.length} 个；--batch ${TIERS.join("|")}）`
      : `\n批次 ${batch}：${pool.length} 个（全部 ${all.length} 个；--batch ${TIERS.join("|")}）`,
  );
  // 空交集不是错误（--list 是查询），但要说清「为什么 0 条」：命中但都在批外，与词写错是两回事。
  if (filters.length && selected.length === 0 && selection.outOfBatch.length) {
    log(`\n命中的 ${selection.outOfBatch.length} 个都不在批次 ${batch} 内：${selection.outOfBatch.join(", ")}——换批次或去掉 --batch。`);
  }
  process.exit(0);
}
if (selected.length === 0) {
  logFilters();
  log(
    selection.outOfBatch.length
      ? `✗ 没有可跑的场景：筛选命中的 ${selection.outOfBatch.length} 个都不在批次 ${batch} 内` +
          `（该批 ${pool.length} 个）：${selection.outOfBatch.join(", ")}——换批次或去掉 --batch 再跑`
      : `没有匹配的场景（批次 ${batch} 内 ${pool.length} 个）；用 --list 查看可用 id`,
  );
  process.exit(2);
}
// 开跑前把最终选中清单打出来（M758）：`13` 究竟是 13-toc 还是 13x、有没有多跑，在第一批动作
// （抢锁 / 起 app）之前就可见，不必等首个 `▶` 或事后翻 run.log 才发现。
logFilters();
log(`本次选中 ${selected.length} 个场景：${selected.map((s) => s.id).join(", ")}`);

/**
 * 验收模式标记（M359）：把 dev 端口的**缺省值显式落进 env**——这是 `vite.config.ts` 判定
 * 「本次 dev server 属于验收实例」的唯一凭据（它据此装上 `server.watch.ignored`，不再因同机别的
 * agent 改写 `.tower/worktrees/**` 里的 `.html` / `tsconfig.json` 而整页重载、把正在跑的场景打断
 * ——现场与判据见该配置文件的注释）。
 *
 * 为什么落点在这里：`launchApp` 起的 `pnpm tauri dev` 原样继承本进程 env，验收实例因此拿到标记；
 * Alex 手头的 `pnpm tauri dev`（1420）不经过 runner、不带该变量，watch 行为因此不受影响。
 * 缺省值仍由 `lib/app.mjs` 的 `acceptPort()` 单点定义（REVIEW.md 「同一语义两处真源」条），这里只把它回写进
 * env，不抄一份字面量；放在 `--check` / `--list` 两个早退出口之后，只有真跑批才会落这一笔。
 */
process.env.LUMIR_ACCEPTANCE_PORT ??= String(acceptPort());

/**
 * 跑批计划（README「输入投递」节）：跑道由能力清单推导，没有手标字段；先后台、再前台。
 * preflight（决定外来实例要不要拒跑）与 main（真排队）共用这一份，且只算一次。
 */
function planFor(scenarios, selectedLane, manifest, info) {
  const ledger = info ? loadLedger(info) : null;
  const ledgerStateOf = (s) =>
    ledger
      ? ledgerState(ledger, {
          driver: info.driver,
          toolVersion: info.toolVersion,
          scenarioId: s.id,
          fingerprint: scenarioFingerprint(s.file),
        })
      : "unverified";
  const { runs, skipped } = buildPlan({ scenarios, lane: selectedLane, manifest, ledgerStateOf });
  return { runs, skipped, ledger };
}

function planRun() {
  return laneContext.plan ??= planFor(selected, lane, laneContext.manifest, laneContext.info);
}

/** 本次跑批的驱动身份与能力清单（preflight 里读、过漂移门禁；main 据此排计划）。 */
const laneContext = { info: null, manifest: null, plan: null, foreignBefore: null };

const root = resultsRoot();
const evidence = new Evidence(root);
let handle = null;
let cu = null;
// 合成 Web 桩（change add-acceptance-web-build-dec09）：只有选中场景含 web: synthetic 时才起；
// 与 app 实例同生命周期，收尾在 finally 里 close。缺省 null ⇒ 普通 dev 跑批一行都不执行。
let webStub = null;
let loopbackStub = null;



/**
 * 暂停前的**独立无副作用检查**（change unify-acceptance-admission-dec26）：
 * 这些检查不读安装版界面、不激活、不点菜单、不 ⌘Q，也不依赖「安装版已退出」这个前提。
 * 在**任何**暂停动作之前跑——先把「没配驱动 / 清单漂移 / 磁盘不足 / 构建身份错」这类机器
 * 状态问题暴露出来，避免为了一个注定跑不起来的批先把用户手头的安装版退掉。
 * 跑完这一段，`laneContext.info` / `laneContext.manifest` 已就位，计划（跑道）可据此推导。
 * 逐项内容与理由照旧见 README「起实例前的环境纪律」。
 */
async function preflightIndependent() {
  // 驱动发现走 `resolveDriverBin`（单一真源，与 `CuClient.start` 同一份）：显式顺序、
  // 不静默降级、报错文案中性且可执行。这里提前跑一次，是为了让「没配驱动」在碰任何机器
  // 资源之前就退出码 2，而不是跑到一半才发现。
  const driverBin = resolveDriverBin().bin;
  // 能力清单漂移门禁（README「输入投递」节）：清单记录的驱动名 / 工具版本必须与本机一致，
  // 否则拒跑——不静默沿用旧清单把场景分到错的跑道。没有清单的驱动全部走前台，不涉及漂移。
  laneContext.info = readDriverInfo(driverBin);
  laneContext.plan = null; // 再检查也要重新推导，不能在能力漂移时仍用缓存计划。
  laneContext.manifest = loadManifest(laneContext.info?.driver ?? null);
  const drift = driftProblem(laneContext.manifest, laneContext.info);
  if (drift) throw new Error(drift);
  assertDesktopUnlocked();
  const { statfsSync } = await import("node:fs");
  const fs = statfsSync(repoRoot());
  const freeGb = (fs.bavail * fs.bsize) / 1e9;
  if (freeGb < 2) {
    // 阈值来自 tower 纪律（<2G 不起真机实例）。唯一可绕过的方式是显式授权：目标 target 是热的、
    // 本次不会触发 Rust 重编时，实际磁盘需求只有几 MB。绕过会留痕（run.log + 报告），不静默。
    if (process.env.LUMIR_ACCEPTANCE_ALLOW_LOW_DISK !== "1") {
      throw new Error(
        `磁盘可用 ${freeGb.toFixed(2)}G < 2G：真机实例会 ENOSPC 硬失败，请先清理或上报（tower 纪律）。` +
          `若 target 已热、本次不重编，可显式设 LUMIR_ACCEPTANCE_ALLOW_LOW_DISK=1 绕过（会留痕）。`,
      );
    }
    log(`⚠ 磁盘可用仅 ${freeGb.toFixed(2)}G，已按显式授权（LUMIR_ACCEPTANCE_ALLOW_LOW_DISK=1）越过 2G 阈值`);
    await appendRunLog(root, `${new Date().toISOString()} OVERRIDE low-disk free=${freeGb.toFixed(2)}G`);
  } else {
    log(`磁盘可用 ${freeGb.toFixed(1)}G`);
  }
  const { execFileSync } = await import("node:child_process");
  // 打包实例的身份门（M622）：bundle id 从产物 Info.plist 现读，必须等于验收 id。放这里而不是
  // 每个场景起 app 时才判——构建漏了 `--config` 时整轮直接退出码 2，不产出一串「点击落到安装版」
  // 的假 FAIL。dev flavour 没有 .app，返回 null。
  const identity = assertAcceptanceBundleIdentity();
  const { runs } = planRun();
  if (pauseInstalled && !laneContext.info) throw new InfraError("无法核实驱动身份，不暂停安装版");
  if (args.includes("--verified-only")) {
    const full = planFor(selected, "all", laneContext.manifest, laneContext.info);
    if (lane !== "background" || runs.length !== selected.length || splitIndependentRuns(full.runs).exclusive.length) {
      throw new InfraError("已对照后台组的资格发生变化，停止并重新规划");
    }
  }
  if (pauseInstalled) {
    const unique = new Set(runs.map(r => r.scenario));
    for (const scenario of unique) {
      const issues = checkScenario(scenario);
      if (issues.length) throw new InfraError(`场景 ${scenario.id} 未通过静态校验：${issues.join("；")}`);
      if (scenario.requires === "bundle" && !identity) throw new InfraError(`${scenario.id} 需要验收包，不能先暂停安装版`);
      for (const ep of localProviderEndpoints(scenario.config)) {
        if (!await probeTcpPort(ep.port, { host: ep.host })) throw new InfraError(`${scenario.id} 所需本地桩未就绪，不暂停安装版`);
      }
    }
    if (identity) assertBundleExecutable({ appPath: identity.appPath });
  }
  if (identity) {
    log(
      `打包实例 bundle id：${identity.bundleId}（产品 id ${identity.productBundleId}——身份已隔离，` +
        "点击通知按验收 id 回到本副本）",
    );
  }
  let on1420 = "";
  try {
    on1420 = execFileSync("/usr/sbin/lsof", ["-nP", "-iTCP:1420", "-sTCP:LISTEN"], { encoding: "utf8" }).trim();
  } catch {
    /* 未被占用 */
  }
  log(
    on1420
      ? `注意：1420 端口被占用（同机有别的 tauri dev 在跑）；套件自身走 ${acceptPort()} 不受影响\n`
      : `1420 端口空闲；套件自身走 ${acceptPort()}\n`,
  );
}

/**
 * 最后完整 preflight（tower 纪律，2026-09-16）：先重跑独立无副作用检查（驱动可用 / 漂移 /
 * 磁盘 / 构建身份 / 1420 端口），再按计划跑道核对外来实例——这是**最终判据**：
 * 含前台跑道 ⇒ 照旧拒跑（assertNoForeignLumir；暂停成功之后同机应零实例）；
 * 只含后台跑道 ⇒ 放行并记录（只记 pid 与路径，不读界面），跑前跑后核对。
 * 不做任何「暂停成功后跳过本段」的捷径：跳过就等于放弃了最终核对。
 */
async function preflight() {
  await preflightIndependent();
  // 外来实例按计划的跑道推导（README「输入投递」节；Alex 2026-12-20）：含前台跑道 ⇒ 照旧拒跑；
  // 只含后台跑道 ⇒ 放行并记录（只记 pid 与路径，不读界面），跑前跑后核对。
  if (foreignPolicyFor(planRun().runs) === "refuse") {
    assertNoForeignLumir();
  } else {
    laneContext.foreignBefore = snapshotForeign();
    for (const line of foreignLines(laneContext.foreignBefore, "跑前")) {
      log(line);
      await appendRunLog(root, `${new Date().toISOString()} ${line}`);
    }
  }
}


/**
 * 安装版暂停阶段（change add-acceptance-installed-app-pause）。只在 `--pause-installed` 时调用；
 * **暂停锁由调用方（`main`）先拿、暂停段结束时释放**——先拿锁再复核排他，避免检查与建锁之间
 * 的竞态窗口。
 *
 * 顺序是合同的一部分：发现 → 身份 → 激活（按 pid）→ File → Save All → **等完成信号** →
 * 身份复核 → ⌘Q → 等原 pid 消失。任何一步失败都抛出（退出码 2），不会走到 ⌘Q；已经 ⌘Q 之后
 * 没有恢复步骤——安装版保持关闭，需要时由用户自己启动（Alex 2026-11-26 决定）。
 */
async function runPausePhase() {
  // 驱动不可用时**零副作用**退出（不激活、不点菜单、不 ⌘Q）：安装版暂停要 AX 通道，
  // 没驱动就什么都不做。
  try {
    resolveDriverBin();
  } catch (e) {
    throw new PauseFailed(
      `${e instanceof Error ? e.message : String(e)}\n` +
        "安装版暂停需要 AX 通道，本次零副作用退出（未触碰安装版）。",
    );
  }
  const ensureCu = async () => {
    if (!cu) {
      cu = await CuClient.start();
      log("驱动 MCP 已连接（安装版暂停阶段）\n");
    }
    return cu;
  };
  const checkActivity = pauseActivityGuard();
  const guard = () => {
    checkActivity();
    assertPauseExclusive();
    verifyInstalledTarget(pauseOutcome.target, { instances: listLumirInstances(), productId: productBundleId(), readBundleId });
  };
  const activate = async (pid) => {
    await ensureCu(); // 驱动未能连接时不能先改变用户前台。
    guard();
    await activateByPid({ pid });
  };
  const readState = async (pid) => {
    guard();
    return (await cu.state(pid, { mode: "ax" })).text;
  };
  await runInstalledPause({
    requested: true,
    state: pauseOutcome,
    listInstances: () => listLumirInstances(),
    productId: productBundleId(),
    readBundleId: (appPath) => readBundleId(appPath),
    activate,
    readLog: (pid) => readSaveAllLog({ pid, readState }),
    // 保存全部走与场景 880/880b 相同的按 pid 原生菜单 helper（File → Save All），不读驱动
    // 的 AX 文本——真实安装版的 `AXMenuBarItem` 在驱动文本里不是可点节点（菜单栏被折叠）。
    triggerSaveAll: (pid) => { guard(); return triggerSaveAllMenuItem({ pid }); },
    waitSaveAll: (pid, baseline) =>
      waitSaveAllCompletion({
        pid,
        readState,
        baselineSeq: baseline.seq,
        baselineGeneration: baseline.generation,
      }),
    quit: async (pid) => {
      const client = await ensureCu();
      return quitInstalledByCmdQ({
        pid,
        activate,
        pressKey: (targetPid, keys) => { guard(); return client.pressKey(targetPid, keys); },
        findInstances: () => listLumirInstances(),
      });
    },
    evidence: (line) => appendRunLog(root, `${new Date().toISOString()} ${line}`),
  });
}

const PHASE_LABELS = {
  reset: "复位",
  stop: "退出",
  launch: "启动",
  ready: "就绪",
  scenario: "场景",
};

function formatPhases(phases) {
  return Object.entries(PHASE_LABELS)
    .map(([key, label]) => `${label} ${((phases[key] ?? 0) / 1000).toFixed(1)}s`)
    .join(" / ");
}

function sumPhases(results) {
  const totals = Object.fromEntries(Object.keys(PHASE_LABELS).map((key) => [key, 0]));
  for (const result of results) {
    for (const key of Object.keys(totals)) totals[key] += result.phases?.[key] ?? 0;
  }
  return totals;
}

/**
 * 副屏放置（opt-in）：每次启动 / restart 的共用入口。`displayState.targetKey` 会在第一次成功
 * 放置后固定下来——后续启动即使焦点已变成验收 app 自己，也不会把窗口搬回用户所在屏。
 * 126 等豁免钉尺寸的场景不移动（判据本体是启动几何，见 NO_PIN_WINDOW_SCENARIOS 的注释）。
 */
async function placeForSecondary(displayState, pid, pinWindow, scenarioId) {
  if (!pinWindow) {
    return `副屏放置：跳过（${scenarioId} 的判据本体是启动几何，套件不移动该场景窗口）`;
  }
  const placed = await placeWindowOnDisplay({
    pid,
    previousTarget: displayState.targetKey,
    focusHintKey: displayState.focusHintKey,
  });
  displayState.targetKey = placed.targetKey;
  await appendRunLog(
    root,
    `${new Date().toISOString()} DISPLAY pid=${pid} target=#${placed.target.index} "${placed.target.name}" ` +
      `before=${formatBounds(placed.before)} after=${formatBounds(placed.after)} already=${placed.already}`,
  );
  log(`  ${placed.note}`);
  return placed.note;
}

/** 对「自报是合成桩」的本机端点发一次状态复位（`POST /__reset`）。
 *
 *  套件**不托管**本地桩（915 的 anthropic 桩），桩进程因此跨场景 / 跨 run 复用；它的进程级状态
 *  （缓存写读数、STUB-OVERLOAD 计数）会把上一次 run 的读数带进本场——2026-12-10 sweep 的 915 现场：
 *  「cache_write_tokens 非零」读到的其实是上一场留下的缓存前缀。场景开始前复位一次，判据才只反映本场。
 *
 *  身份先行（`GET /__stub` 回 `{ stub: <STUB_ID> }` 才 POST），不向一个恰好占着该端口的服务盲目
 *  写状态；身份必须与桩导出的 `STUB_ID` 逐字相等（P3-2，`typeof stub === "string"` 会放行任何
 *  自报 stub 字段的服务）。两次请求**各带一个** 500ms 超时（P3-1：共用一个 signal 实际是合计
 *  500ms）。失败 / 跳过**不判红、不改行为**，但返回一行原因由调用点写进 run.log（P3-2：915 的
 *  缓存写断言判红时能当场看出「复位没跑」）；老桩 / 非桩端点没有这两条路由，行为与加这个洞之前
 *  逐字相同。
 *  桩侧实现与路由常量见 `scripts/acceptance/stubs/anthropic-stub.mjs`（canonical 居所在其文件头）。 */
async function resetLocalStub(baseUrl) {
  // 每个请求各建一个 signal（P3-1）：共用一个 `AbortSignal.timeout(500)` 时实际是「两次请求
  // 合计 500ms」，与 README / 915 正文写的「两次请求都有 500ms 超时」不符。
  let who;
  try {
    who = await fetch(new URL("/__stub", baseUrl), { signal: AbortSignal.timeout(500) });
  } catch (e) {
    return `跳过：身份探测失败（${e?.name ?? e}）`;
  }
  if (!who.ok) return `跳过：/__stub 返回 HTTP ${who.status}`;
  const json = await who.json().catch(() => null);
  if (json?.stub !== ANTHROPIC_STUB_ID) {
    return `跳过：端点自报身份 ${JSON.stringify(json?.stub ?? null)} ≠ ${ANTHROPIC_STUB_ID}`;
  }
  try {
    const reset = await fetch(new URL("/__reset", baseUrl), {
      method: "POST",
      signal: AbortSignal.timeout(500),
    });
    return reset.ok ? `已执行：${baseUrl}（${ANTHROPIC_STUB_ID}）` : `失败：/__reset 返回 HTTP ${reset.status}`;
  } catch (e) {
    return `失败：/__reset 请求异常（${e?.name ?? e}）`;
  }
}

async function main() {
  const targets = assertSafeTargets();
  // 副屏放置（opt-in）：在任何拉起 / 抢锁之前先读一次显示器清单——单屏直接退出（不浪费一次
  // 启动，也不静默落回主屏）；同时把「启动时用户焦点在哪块屏」记成 hint，之后哪怕验收 app 被
  // 激活也能回到用户原来的屏（判据见 lib/display.mjs 的 placeWindowOnDisplay）。
  let displayState = null;
  if (displayMode === "secondary") {
    const prepared = prepareSecondaryDisplay();
    const hint = screenByKey(prepared.snapshot.screens, prepared.focusHintKey);
    displayState = { targetKey: null, focusHintKey: prepared.focusHintKey };
    log(`副屏放置：已启用（${DISPLAY_ENV}=secondary）；检测到 ${prepared.snapshot.screens.length} 块显示器`);
    log(`  ${describeScreens(prepared.snapshot.screens)}`);
    log(
      `  启动焦点屏：${hint ? describeScreen(hint) : "不可判定"}` +
        (prepared.snapshot.focus
          ? `（${prepared.snapshot.focus.app} pid=${prepared.snapshot.focus.pid}，窗口 x=${prepared.snapshot.focus.bounds.x} y=${prepared.snapshot.focus.bounds.y} ${prepared.snapshot.focus.bounds.w}×${prepared.snapshot.focus.bounds.h}）`
          : prepared.snapshot.focusError
            ? `（${prepared.snapshot.focusError}）`
            : ""),
    );
    await appendRunLog(
      root,
      `${new Date().toISOString()} DISPLAY secondary screens=${prepared.snapshot.screens.length} ` +
        `focus=${hint ? `#${hint.index} "${hint.name}"` : "unknown"} target=pending`,
    );
  }
  // 活动 runner 登记（change add-acceptance-installed-app-pause）：真跑批都登记一份，供暂停
  // 判「同机有没有别人在跑」。普通跑批另判「暂停进行中」——暂停必须全机独占（自定义 vault 的
  // 普通并行照旧：两条普通跑批互不阻塞，只在暂停窗口内被挡）。记在最前面、清在 finally，
  // 崩溃残留由下一次判据按「pid 已死」忽略（不删别人的文件）。
  registerActiveRunner({ mode: pauseInstalled ? "run-with-pause" : "run", vault: targets.vault });
  let pauseLockHeld = false;
  // 证据目录先建：独立检查的低磁盘越权留痕、安装版暂停的每一步都要落 run.log（失败时尤其
  // 需要——那是「停在哪一步」的唯一证据）。此后原有的 mkdirp 只剩幂等的一行。
  await mkdirp(root);
  // 前置阶段编排（change unify-acceptance-admission-dec26）：独立无副作用检查 → 计划推导 → 跑批锁 →
  // （可选）暂停安装版 → 最后完整 preflight，顺序由 lib/preflight-order.mjs 的 runPreflight **按序强制**，不在这里手排。
  // 暂停锁只在真正要暂停时才拿（拿锁 + 排他 + 跑暂停段都收进 pause 回调）；仅后台 / 探针任务
  // 即便给了 --pause-installed 也走 guardNormalRun + onSkipPause——不拿暂停锁、不表明退出。
  // 锁释放仍在下面的 finally 与信号路径（releasePauseLock 幂等，只删自己的锁）。
  try {
    await runPreflight({
      requested: pauseInstalled,
      independent: preflightIndependent,
      plan: () => planRun().runs,
      acquireMachineLock: async () => {
        // 锁要在任何动共享资源的动作之前拿（reclaimPort 会杀进程、resetVault 会删文件）；
        // 且按原顺序早于暂停段（runPausePhase）。
        if (needsRmachineLock()) {
          await acquireRmachineLock();
          log(`跑批锁：${RMACHINE_LOCK}（持有者 pid ${process.pid}，同一时刻只允许一个真跑）`);
        } else {
          log(`跳过跑批锁：LUMIR_ACCEPTANCE_VAULT 显式指向独立 vault（${targets.vault}），按隔离并行放行`);
          log("  注意：端口仍可能与别的跑批相撞，真并行请同时覆写 LUMIR_ACCEPTANCE_PORT\n");
        }
      },
      pause: async () => {
        // 先 `mkdir` 原子拿暂停锁、**再**复核排他：反过来的顺序（先复核、后拿锁）在两步之间
        // 留了一个窗口——另一条普通跑批恰在这几毫秒里检查「没有暂停锁」并通过，就会与暂停并发。
        // 拿锁之后复核，普通跑批要么看到锁（拒绝），要么它的登记被我们看见（我们拒绝），
        // 两者至少命中一方。
        await acquirePauseLock();
        pauseLockHeld = true;
        try {
          assertPauseExclusive();
        } catch (e) {
          releasePauseLock();
          pauseLockHeld = false;
          throw e;
        }
        await runPausePhase();
      },
      guardNormalRun: () => {
        const pauseCheck = assertNoActivePause();
        if (pauseCheck.reclaimed) log("回收上次暂停残留的锁（持有人进程已退出）");
      },
      onSkipPause: async (policy) => {
        pauseOutcome.state = "background-only";
        log(`⚠ 未暂停安装版：仅后台 / 探针跑道（${policy}），与安装版可共存，不触碰安装版`);
        await appendRunLog(root, `${new Date().toISOString()} INSTALLED-PAUSE skip（${policy}）`);
      },
      preflight,
    });
  } finally {
    if (pauseLockHeld && releasePauseLock()) log(`安装版暂停锁已释放：${PAUSE_LOCK}`);
  }
  log(
    bundleBinary()
      ? `实例 flavour：bundle（${bundleBinary()}；bundle id ${acceptanceBundleId()}，通知点击回调回到本进程）`
      : "实例 flavour：dev（pnpm tauri dev；通知点击回调按插件 dev 行为归属 com.apple.Terminal，点击链路验不到）",
  );
  log(`验收 vault：${targets.vault}`);
  log(`隔离配置：${targets.envHome}（用户的 ~/.config/lumir 全程不读写）`);
  log(`证据目录：${root}（git 外）`);
  const reclaimed = await reclaimPort(acceptPort());
  if (reclaimed.length) log(`回收上次残留进程：${reclaimed.join(", ")}`);
  // 索引与日志都是**跨 run 增量**的（M379：同一天多次跑、多 mission 共用同一日期目录是常态）：
  // `run.log` / `app.log` 都是追加写，补一条 run 头把两次 run 的段落分开（summary.md /
  // results.json 的合并口径见 evidence.mjs 的 writeSummary）。
  const appLogFile = path.join(root, "app.log");
  const runHeader =
    `===== run ${new Date().toISOString()} pid=${process.pid} 批次 ${batch} 场景 ${selected.length} 个：` +
    `${selected.map((s) => s.id).join(" ")} =====`;
  await appendRunLog(root, runHeader);
  appendFileSync(appLogFile, `${runHeader}\n`);
  // 本轮实例身份也进 run.log（M622）：bundle flavour 的 bundle id 从产物 Info.plist 现读，
  // 复盘时要能回答「这批点击链路是在哪个 id 上跑的」——终端日志不进证据目录。
  await appendRunLog(
    root,
    `${new Date().toISOString()} FLAVOUR ${
      bundleBinary() ? `bundle id=${acceptanceBundleId()} binary=${bundleBinary()}` : "dev（pnpm tauri dev）"
    }`,
  );

  if (!cu) {
    cu = await CuClient.start();
    log("驱动 MCP 已连接\n");
  }

  // 合成 Web 桩（change add-acceptance-web-build-dec09）：只有本批选中场景含 web: synthetic 才起。
  // 桩是「整批一份」，web 场景之间共享端口；日志按场景重置（reset），场景断言只看到自己那次 run
  // 的请求。普通跑批（无 web: synthetic）不走这一行，行为与之前逐字节相同。
  if (selected.some((scenario) => scenario.web === "synthetic")) {
    const stubLog = path.join(envHome(), "lumir", "web-stub.log.jsonl");
    webStub = await startStub({ log: stubLog });
    log(`合成 Web 桩：http://127.0.0.1:${webStub.port}（web: synthetic 场景专用；日志 ${stubLog}）\n`);
  }

  // 本机回环桩（change add-cron-script-executor-dec22 §7.1）：只有选中场景含 `loopback: true` 才起；
  // 只绑 127.0.0.1、无公网依赖。端口在任何 fixture 展开前登记（$loopbackPort）。
  if (selected.some((scenario) => scenario.loopback === true)) {
    loopbackStub = await startLoopbackStub({ log: path.join(envHome(), "lumir", "loopback-stub.log.jsonl") });
    setLoopbackPort(loopbackStub.port);
    log(`本机回环桩：127.0.0.1:${loopbackStub.port}（loopback: true 场景专用）\n`);
  }

  const { runs: plan, skipped, ledger } = planRun();
  log(`跑道 --lane ${lane}：后台 ${plan.filter((r) => r.lane === "background").length} 次 / 前台 ${plan.filter((r) => r.lane === "foreground").length} 次`);
  for (const r of plan) log(`  ${r.scenario.id} → ${r.lane}${r.control ? "（对照）" : ""}：${r.note}`);
  if (skipped.length) log(`  本次 --lane ${lane} 不跑：${skipped.map((r) => r.scenario.id).join(", ")}`);
  if (plan.length === 0) {
    throw new Error(`--lane ${lane} 下没有可跑的场景（用 --list 看每个场景的跑道）`);
  }
  let foreignProblems = []; // 外来实例核对不一致的问题（非空 ⇒ 整批 INVALID）
  const readings = new Map(); // 后台对照读数：id → { reading, invalid }
  let ledgerChanged = false;
  const results = [];
  let invalidCount = 0;
  for (const planned of plan) {
    const scenario = planned.control ? { ...planned.scenario, id: `${planned.scenario.id}@bg`, baseId: planned.scenario.id } : planned.scenario;
    // 投递方式：策略（进程内闸口）与驱动参数两处同步设置；后台跑道里套件自己的系统级输入一律抛错。
    setDeliveryMode(planned.lane);
    if (cu) cu.delivery = planned.lane;
    const bgLane = planned.lane === "background";
    let startupStole = null;
    const t0 = Date.now();
    const phases = Object.fromEntries(Object.keys(PHASE_LABELS).map((key) => [key, 0]));
    let phaseName = "reset";
    let phaseAt = t0;
    const markPhase = () => {
      const now = Date.now();
      phases[phaseName] += now - phaseAt;
      phaseAt = now;
    };
    log(`▶ ${scenario.id}（验收项 ${scenario.item}）${scenario.title}`);
    let fgNote = "";
    let out;
    // 本场景启动是否有会话恢复段（M516）：决定两次启动（首启 / `restart`）要不要先等恢复跑完
    // 再钉窗。判据是**静态 seed**，因此 `restart` 那一段只覆盖 seed 带标签的场景——边界与理由
    // 写在 restartApp 内的注释里。见 seedHasRestoredTabs 与 drive.mjs 的 waitStartupRestore。
    const restoreTabsAtStartup = seedHasRestoredTabs(scenario.seed);
    // 基建阶段标记：这一段里任何异常都说明「实例没起来 / 环境不可用」——整场判 INVALID（退出码
    // 2），不按产品判红记（退出码 1）。越过 `runScenario` 之后，异常才是场景自己的事。
    let setupPhase = true;
    try {
      // IME 合成序列驱动（change fix-ime-list-composition-nov20 收尾）：只有含 imeDrive 的
      // 场景才让 Vite 注入驱动 / 开 `/__lumir-ime` 端点；其它场景完全无感。变量必须在
      // launchApp 之前落进 env（`pnpm tauri dev` 原样继承）。
      const needsIme = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some((step) => step.do === "imeDrive");
      if (needsIme) process.env.LUMIR_ACCEPTANCE_IME = "1";
      else delete process.env.LUMIR_ACCEPTANCE_IME;
      // 首启验收的 vault-open 桥（change add-first-run-onboarding-nov25）：只有含
      // `vaultOpenPath` 的场景才让 Vite 注入桥 / 端点；其它场景完全无感。
      const needsVaultOpen = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some(
        (step) => step.do === "vaultOpenPath",
      );
      if (needsVaultOpen) process.env.LUMIR_ACCEPTANCE_VAULT_OPEN = "1";
      else delete process.env.LUMIR_ACCEPTANCE_VAULT_OPEN;
      // 只读布局探针（change fix-logical-line-selection-nov30）：只有含 `layoutProbe` 的场景
      // 才让 Vite 注入驱动 / 开 `/__lumir-acceptance-layout`；其它场景完全无感。
      const needsLayout = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some(
        (step) => step.do === "layoutProbe",
      );
      if (needsLayout) process.env.LUMIR_ACCEPTANCE_LAYOUT = "1";
      else delete process.env.LUMIR_ACCEPTANCE_LAYOUT;
      // 消息摘录片段跳回的只读几何探针（change fix-message-quote-fragment-dec02）：只有含
      // `quoteProbe` 的场景才让 Vite 注入驱动 / 开 `/__lumir-acceptance-quote`；其它场景无感。
      const needsQuoteProbe = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some(
        (step) => step.do === "quoteProbe",
      );
      if (needsQuoteProbe) process.env.LUMIR_ACCEPTANCE_QUOTE_PROBE = "1";
      else delete process.env.LUMIR_ACCEPTANCE_QUOTE_PROBE;
      // 只读样式探针（change unify-selection-focus-style-dec16）：只有含 `styleProbe` 的场景
      // 才让 Vite 注入驱动 / 开 `/__lumir-style-probe`；其它场景无感。
      const needsStyleProbe = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some(
        (step) => step.do === "styleProbe",
      );
      if (needsStyleProbe) process.env.LUMIR_ACCEPTANCE_STYLE_PROBE = "1";
      else delete process.env.LUMIR_ACCEPTANCE_STYLE_PROBE;
      // 只读壳层滚动探针（change align-link-activation-dec11 的 12v）：只有含 `scrollProbe` 动作的
      // 场景才让 Vite 注入驱动 / 开 `/__lumir-scroll-probe`；其它场景无感。
      const needsScrollProbe = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some(
        (step) => step.do === "scrollProbe",
      );
      // 全屏滚动原点断言（change fix-fullscreen-scroll-origin-dec11）：只有含 fsScrollOrigin 的
      // 场景才让 Vite 注入滚动探针驱动 / 开 /__lumir-scroll-probe；其它场景无感。
      const needsFsScrollOrigin = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some(
        (step) => step.do === "fsScrollOrigin",
      );
      // 两种动作共用同一个探针端点：任一在场即注入，都不在场才清除（合并两条注入门时 MUST 合成一个判据，
      // 分开写会让后一条的 else 把前一条刚设上的变量删掉）。
      if (needsScrollProbe || needsFsScrollOrigin) process.env.LUMIR_ACCEPTANCE_SCROLL_PROBE = "1";
      else delete process.env.LUMIR_ACCEPTANCE_SCROLL_PROBE;
      // 部分语法树 / 块公式探针（change fix-block-math-partial-tree-dec05）：只有场景显式声明
      // `probe: partial-tree` 时才注入 driver / 端点；其它场景完全无感。
      if (scenario.probe === "partial-tree") process.env.LUMIR_ACCEPTANCE_PARTIAL_TREE = "1";
      else delete process.env.LUMIR_ACCEPTANCE_PARTIAL_TREE;
      // 编辑器文档见证探针（只读 CM doc 全文 + 选区 + 输入 route）：只有含 `editorWitness` 动作的
      // 场景才让 Vite 注入驱动 / 开 `/__lumir-acceptance-editor-witness`；其它场景完全无感。
      const needsEditorWitness = [...(scenario.steps ?? []), ...(scenario.teardown ?? [])].some(
        (step) => step.do === "editorWitness",
      );
      if (needsEditorWitness) process.env.LUMIR_ACCEPTANCE_EDITOR_WITNESS = "1";
      else delete process.env.LUMIR_ACCEPTANCE_EDITOR_WITNESS;
      // 合成 Web 验收 opt-in（change add-acceptance-web-build-dec09）：`web: synthetic` 的场景用
      // --features acceptance-web 起实例，并注入 LUMIR_ACCEPTANCE_WEB_ENDPOINTS 指向合成桩。
      // deepseek / tavily / targets 都指向同一桩端口（桩按路径分派）；后端选择仍只由 config 决定。
      // 桩日志在场景开始前重置一次，场景内部的 configWrite 重启不重置——「切 DeepSeek 后零新增
      // Tavily」靠同一份累计日志计数。非 web 场景删除该变量（普通 dev 构建没有读取代码）。
      const webSynthetic = scenario.web === "synthetic";
      if (webSynthetic) {
        if (!webStub) {
          throw new InfraError("场景声明 web: synthetic，但合成 Web 桩未启动（本批无该桩？）");
        }
        webStub.reset();
        process.env.LUMIR_ACCEPTANCE_WEB_ENDPOINTS = JSON.stringify({
          deepseek: `http://127.0.0.1:${webStub.port}`,
          tavily: `http://127.0.0.1:${webStub.port}`,
          targets: { "target.test": webStub.port },
        });
        // 运行期正观测（lead 复盘「feature 是否真生效」的唯一落点）：feature 与合成端点写进 run.log。
        await appendRunLog(
          root,
          `${new Date().toISOString()} WEB-ACCEPTANCE features=acceptance-web endpoint=http://127.0.0.1:${webStub.port}`,
        );
      } else {
        delete process.env.LUMIR_ACCEPTANCE_WEB_ENDPOINTS;
      }
      // 场景声明的实例 flavour（M605）：`requires: bundle` 的通知点击类场景在 dev flavour 下
      // 物理上验不到（点击响应按 `com.apple.Terminal` 路由，本进程收不到）——直接判 INVALID，
      // 不让它跑成一串「cron_click 零条」的产品 FAIL。复跑条件写进证据与提示。
      if (scenario.requires === "bundle" && !bundleBinary()) {
        throw new InfraError(
          `场景 ${scenario.id} 声明 requires: bundle（通知点击链路），但本次是 dev flavour——` +
            "按 README「实例 flavour」一节用 LUMIR_ACCEPTANCE_BUNDLE 指向打包实例后复跑；" +
            "本次读数不用于判产品缺陷",
        );
      }
      // 场景声明的**本机** rawProvider 端点（如 915 的 anthropic 桩）必须已在监听：套件不托管
      // 这些桩，缺了只会在场景的 waitFor 上超时，读起来像产品缺陷。起跑前如实报前置不成立
      // （整场 INVALID），提示只给端点、指向 README「本地桩端点」节（2026-12-09 sweep 的 915）。
      for (const ep of localProviderEndpoints(scenario.config)) {
        if (await probeTcpPort(ep.port, { host: ep.host })) {
          // 本地桩的跨场景状态复位（2026-12-10）：套件不托管这些桩，桩进程跨场景 / 跨 run 复用，
          // 进程级状态（缓存写读数 / STUB-OVERLOAD 计数）会把上一次 run 带进本场——915 的
          // cache_write_tokens 断言读到的就是上一场的前缀。身份先行；失败 / 跳过不判红，但把原因
          // 写进 run.log（P3-2）——915 的缓存断言判红时能当场区分「复位没跑」与产品回归。
          const resetNote = `STUB-RESET ${await resetLocalStub(ep.url)}`;
          log(`  ${resetNote}`);
          await appendRunLog(root, `${new Date().toISOString()} ${scenario.id} ${resetNote}`);
          continue;
        }
        // 提示只给**场景声明的端点**，不写死任何桩的启动命令：换一个 loopback provider 时，
        // 写死的那条命令就是错的（评审 r1 P3-4）。各桩的启动方式在 README「本地桩端点」节。
        throw new InfraError(
          `场景 ${scenario.id} 依赖本地端点 ${ep.url}（config.harness.rawProviders.${ep.id}），` +
            `但 ${ep.host}:${ep.port} 没有在监听。套件不托管本地桩：先起该端点对应的桩再复跑` +
            "（启动方式见 scripts/acceptance/README.md 的「本地桩端点」一节）。" +
            "本次读数不用于判产品缺陷",
        );
      }
      await resetVault();
      // 场景 front-matter 声明的 vault fixture 必须在**起 app 之前**落进 vault（M516）。
      // `fixtures:` 是场景的**初始状态**声明：`.md` 由 `resetVault` 铺，非 `.md`
      // （`x.jsonc` / `var-highlight.js` / `.gitignore` / `notes.txt` …）只由这一句铺。产品在
      // **打开 vault 时**做首次枚举与会话恢复，晚于它的拷贝会让「以初始状态为判据」的场景拿到
      // 缺文件的 vault——M516 实测：场景 49 的会话种子里 3 个非 md 标签（x.jsonc /
      // var-highlight.js / var-highlight.lua）在装载时文件还不存在，恢复段的「在不在 vault 内」
      // 探测如实判它们不在场并丢弃，runner 启动恒出 43/46。
      //
      // 此前这句在 `execute.mjs` 的 `runScenario` 开头（= 起 app **之后**），与 `app.mjs` 的
      // `resetVault` 注释里写着的「copyFixture 在本函数之后重拷」漂了位置（REVIEW.md 「同一语义两处真源」条
      // 同族：同一件事两处实现、口径不一致）；挪回声明的位置后，场景的首帧就是它声明的起点
      // ——与 `config:` 折叠进 `launchApp`（M284）同一取向。
      if (scenario.fixtures) for (const f of scenario.fixtures) await copyFixture(f);
      // 顶层 `policy:`（change replace-permission-modes-with-review-tiers-dec12）：审批档位 / 沙箱级别 / deny / 命令规则
      // 是 vault 里的策略文件，起 app 之前与 fixtures 同一时点写好（见 writeVaultPolicy）。
      if (scenario.policy !== undefined) await writeVaultPolicy(scenario.policy);
      await resetSecondVault(); // 第二个合成 vault：多 vault 场景的切换目标
      await resetRecovery(); // 备份目录在隔离配置下，不清会让上一场景的备份串场
      await resetHarness(); // 对话面板 JSONL 同因：在隔离配置下，不清会跨场景串记录（M304 实证）
      await resetAgentDefinitions(); // 用户级子代理定义同因（M590）：残留会改下一场景的装载清单 / 覆盖规则
      // 诊断日志：cron 场景用「日志里有 / 没有某事件」作判据，上一场景的事件会让负向断言假绿。
      await resetLogs();
      // 注册表与会话也在隔离配置下：前者决定列表浮层有几行、后被哪些 id 命中，后者决定装载后
      // 恢复哪些标签——两者残留都会让本场景看到上一场景的状态（与 recovery 同因）。
      await resetRegistry();
      await resetSessions();
      await resetPositions(); // 阅读位置（M194）：同上，残留会让下一场景一打开文件就换位置
      // 窗口尺寸存档（M437）：与 recovery / vault-sessions 同因——它在隔离配置目录根下，
      // 残留会让本场景的「首启」读到上一场景的窗口尺寸（M434 起首启 = 工作区 90%、
      // 其后按存档恢复，窗口几何断言正对着这个量判）。
      await resetWindowState();
      // cron 去重状态（change add-cron-runtime-daemon §8）：与 window-state 同因——`last_fired`
      // 残留会让本场景的「首启即到点」读到上一场景的日期而静默不触发。
      await resetCronState();
      // 脚本任务授权记录：残留 = 下一场景同 id 任务继承旧批准（绕过批准卡），必须每场景清空。
      await resetCronScriptApprovals();
      if (loopbackStub) loopbackStub.reset(); // 连接计数按场景重置，只看本场景脚本的那次连接
      // 场景自己的注册表 / 会话预置：**必须在 launchApp 之前**（见 prepareSeed 的说明）。
      await prepareSeed(scenario.seed);
      const scenarioConfig = Object.fromEntries(
        SCENARIO_CONFIG_KEYS.filter((k) => scenario.config?.[k] !== undefined).map((k) => [k, scenario.config[k]]),
      );
      // 场景 front-matter 的 `config:`：**在起 app 之前**写进隔离 config.json（M284）。
      // 早先这里是裸 `writeConfig({mode:"md"})`，场景配置靠 runScenario 里的第二次写 + 一次重启
      // 生效。折叠到这里之后 app 的**首帧**就是场景声明的起点（与「窗口配置只有一份
      // 真源」同一取向，见 REVIEW.md 「同一语义两处真源」条），也省掉每次约 6–8s 的重启。
      // 键的白名单是 `SCENARIO_CONFIG_KEYS`（单点真源，`--check` 用同一份挡拼错）；缺省值在场
      // 时不传（传 `undefined` 会被 writeConfig 忽略，故先滤掉）。
      await writeConfig({
        mode: "md",
        language: SUITE_LANGUAGE,
        ...scenarioConfig,
      });
      markPhase();
      phaseName = "stop";
      if (handle) await stopApp(handle);
      markPhase();
      phaseName = "launch";
      handle = await launchApp({ logFile: appLogFile, features: webSynthetic ? ["acceptance-web"] : [] });
      // 后台跑道只允许对本次起的实例投递 / 读取（外来实例在场时的结构性保证）；前台跑道不限定（既有行为）。
      cu.restrictTo(bgLane ? [handle.pid] : null);
      markPhase();
      phaseName = "ready";
      await waitAppReady(cu, handle.pid); // 前端就绪门：左栏文件树 + 编辑器节点就位再开跑
      // M516：钉窗口之前先等**启动会话恢复**跑完（只有会恢复标签的场景才有这一段，见
      // seedHasRestoredTabs）。就绪门判的是「树 + 编辑器就位」，而产品在树渲染**之后**才起
      // 恢复段——就绪门一过立刻钉窗，AXSize 写就落在恢复段里。这是排序隐患不是本次丢标签的
      // 成因（成因见上面 fixtures 那一句；10s 零 AX 的对照实验同样丢成 43），详见 drive.mjs
      // 的 waitStartupRestore。
      let restoreNote = "";
      if (restoreTabsAtStartup) {
        const restore = await waitStartupRestore(cu, handle.pid);
        restoreNote = restore.settled
          ? `启动恢复：标签条已建壳 ${restore.tabs} 个标签（等 ${restore.ms}ms）`
          : `⚠ 启动恢复：${restore.ms}ms 内标签条一直没出现标签（最后读数 ${restore.tabs}）——` +
            "本次钉窗仍落在恢复窗口内，恢复为空或恢复段异常时都会是这个形态，交由场景断言判";
        log(`  ${restoreNote}`);
      }
      // M491：就绪后把窗口钉到构建配置的占位尺寸（产品侧 apply_startup_size 的首启 90% /
      // 存档恢复会盖过它，坐标/像素敏感场景需要确定几何）。豁免场景（目前是 126，其判据本体
      // 就是启动行为）走原始几何。钉尺寸的结果（回读生效宽高）经 fgNote 一并落进证据行。
      const pinWindow = !NO_PIN_WINDOW_SCENARIOS.has(scenario.baseId ?? scenario.id);
      let pinNote = "";
      if (pinWindow) {
        pinNote = await pinWindowSize(cu, handle.pid, suiteWindowSize());
        log(`  ${pinNote}`);
      }
      // 副屏放置（opt-in）：钉尺寸之后、抢前台之前挪窗——保留刚钉好的生效尺寸，只换屏。
      // 豁免钉尺寸的场景（126）同样跳过移动：它的判据本体是「启动几何 + 主屏工作区比例」，
      // 把窗口挪到别的工作区会让 oracle 失效（理由与 NO_PIN_WINDOW_SCENARIOS 同一份）。
      const displayNote = displayState ? await placeForSecondary(displayState, handle.pid, pinWindow, scenario.id) : "";
      // tower 纪律：键盘场景先尽力拿前台并如实记录（拿不到不中止——行为断言才是注入是否落地的证据）。
      // 手段与失败原因由 `drive.mjs` 的 foregroundNote 统一成一行（M478）：用了 AXRaise 还是
      // System Events、失败时的 osascript stderr 全落进证据——此前只有「已取得 / 未取得」两个词，
      // 复盘时分不出「激活没投出去」与「投出去了没生效」。
      let laneNote;
      if (bgLane) {
        // 后台跑道：不抢前台，起点读数如实记「启动抢焦点」，不判 INVALID（守卫从这个稳定点之后算）。
        startupStole = frontmostPid() === handle.pid;
        laneNote = `跑道：background｜启动抢焦点：${startupStole ? "是" : "否"}（前台 pid ${frontmostPid() ?? "未知"}，实例 pid ${handle.pid}）`;
      } else {
        laneNote = foregroundNote(await tryForeground(cu, handle.pid));
      }
      fgNote = [restoreNote, pinNote, displayNote, laneNote].filter(Boolean).join("\n");
      log(`  ${laneNote}`);
      const ctx = {
        cu,
        foregroundNote: fgNote,
        lane: planned.lane,
        pid: handle.pid,
        evidence,
        repoRoot: repoRoot(),
        restartApp: async ({ requireVault = true, beforeLaunch } = {}) => {
          await stopApp(handle);
          // 停止之后、启动之前这个空窗（M437）：写 `window-state.json` 这类「只该在一次启动
          // 开始时在场的」现场必须落在这里——app 退出时会 flush 窗口尺寸存档，在它还活着时
          // 预置会被那次 flush 覆盖（`do: restart` 的 `windowState:` 参数走这条钩子）。
          if (beforeLaunch) await beforeLaunch();
          handle = await launchApp({ logFile: appLogFile, features: webSynthetic ? ["acceptance-web"] : [] });
          cu.restrictTo(bgLane ? [handle.pid] : null);
          // requireVault: false = 本步期待「未打开空态」（如 last_vault 失效）或首启模式，
          // 就绪门放宽为「树 pane 任一形态 / 首启唯一按钮 + 编辑器在位（首启以按钮为正观测）」。
          // 默认仍是严格门（树里有 .md 行；首启终态不认——落到那里说明 last_vault 意外丢失）。
          await waitAppReady(cu, handle.pid, { requireVault });
          // M516：这一段的路由判据是 `restoreTabsAtStartup`（见上，**静态 seed**），所以门只覆盖
          // **seed 带会话标签**的场景。首启那一段语义完整；重启这一段有已知边界：前半程自己写
          // 出会话、再 `do: restart` 的场景（10 个带 `restart` 的场景里 9 个属此类，如
          // `28-remember-reading-position`）seed 里没有 tabs，门不触发 ⇒ 这些场景重启后**仍可能
          // 把钉窗落进恢复窗口**。按「不做动态分流」收口：这是排序纪律不是任何已知失败的成因
          // （见 drive.mjs 的 waitStartupRestore），观测无影响；要覆盖它得在重启前回读当前会话
          // （动态判据），属后续候选，不在本 mission。
          let restoreNote2 = "";
          if (restoreTabsAtStartup) {
            const restore2 = await waitStartupRestore(cu, handle.pid);
            restoreNote2 = restore2.settled
              ? `重启恢复：标签条已建壳 ${restore2.tabs} 个标签（等 ${restore2.ms}ms）`
              : `⚠ 重启恢复：${restore2.ms}ms 内标签条一直没出现标签（最后读数 ${restore2.tabs}）——` +
                "重启后本就没有恢复标签时是这个形态，交由场景断言判";
          }
          let pinNote2 = "";
          if (pinWindow) {
            pinNote2 = await pinWindowSize(cu, handle.pid, suiteWindowSize(), { prefix: "重启" });
          }
          // 重启同样落到本次跑批已选定的副屏（目标屏在第一次放置后固定，见 placeForSecondary）。
          const displayNote2 = displayState ? await placeForSecondary(displayState, handle.pid, pinWindow, scenario.id) : "";
          const laneNote2 = bgLane
            ? `重启后启动抢焦点：${frontmostPid() === handle.pid ? "是" : "否"}（前台 pid ${frontmostPid() ?? "未知"}）`
            : foregroundNote(await tryForeground(cu, handle.pid), { prefix: "重启前台焦点" });
          ctx.foregroundNote = [restoreNote2, pinNote2, displayNote2, laneNote2].filter(Boolean).join("\n");
          ctx.pid = handle.pid;
        },
      };
      markPhase();
      phaseName = "scenario";
      setupPhase = false; // 越过这一行，异常才是场景自己的事（产品面）
      out = await runScenario(ctx, scenario);
      markPhase();
    } catch (e) {
      markPhase();
      // 基建错误（app 起不来 / 前端未就绪 / 驱动侧 AX 服务退化 / 动作内部的重启起不来）与产品
      // 判红分开表达：前者整场标 INVALID、整轮退出码升到 2（本次读数不可用于判产品缺陷，请复跑），
      // 后者照旧 FAIL（退出码 1）。混在一起时复盘只能靠人读步骤形态区分——M281 实证（finding
      // `.tower/comms/findings/20260928-worker-impl-goto-line-c-improve-0-1-pass-1.md`，退出码
      // 三档的现行口径见 README 开头「退出码」一节；M282 的残留尾巴在 backlog `#hygiene` 机械收尾组）。
      if (setupPhase || e instanceof InfraError) {
        invalidCount += 1;
        for (const line of infraNoticeLines(e)) log(line);
        out = await recordInvalid(scenario, e);
      } else {
        log(`  ✗ 场景异常：${e.message}`);
        out = { status: "FAIL", records: [{ kind: "assert", ok: false, label: "[场景异常]", detail: e.message }] };
      }
    }
    setupPhase = false;
    const seconds = (Date.now() - t0) / 1000;
    results.push({
      id: scenario.id,
      item: scenario.item,
      title: planned.control ? `${scenario.title}（对照：后台）` : scenario.title,
      status: out.status,
      lane: planned.lane,
      control: planned.control === true,
      startupStole,
      asserts: out.records.filter((r) => r.kind === "assert").length,
      failed: out.records.filter((r) => r.kind === "assert" && !r.ok).length,
      seconds,
      phases,
      at: new Date().toISOString(),
    });
    log(`  ${out.status}  ${seconds.toFixed(1)}s  ${path.join(root, scenario.id)}`);
    log(`  分段 ${formatPhases(phases)}`);
    for (const f of out.records.filter((r) => r.kind === "assert" && !r.ok)) log(`    ✗ ${f.label}${f.detail ? ` — ${f.detail}` : ""}`);
    await appendRunLog(root, `${new Date().toISOString()} ${scenario.id} ${out.status} | ${formatPhases(phases)}`);
    // 双条件对照（README「输入投递」节）：后台那次留读数，前台那次到手后比较；一致才记台账，不一致降回前台并点名。
    if (planned.control) readings.set(planned.scenario.id, { reading: readingOf(out), invalid: out.status === "INVALID" });
    if (planned.compareWithBackground && ledger) {
      const bgRead = readings.get(planned.scenario.id);
      const key = { driver: laneContext.info.driver, toolVersion: laneContext.info.toolVersion };
      if (!bgRead || bgRead.invalid || out.status === "INVALID") {
        const why = `双条件对照作废：${!bgRead ? "后台那次没有读数" : bgRead.invalid ? "后台那次 INVALID（环境项）" : "前台那次 INVALID（环境项）"}——不写台账，复跑`;
        log(`  ${why}`);
        await appendRunLog(root, `${new Date().toISOString()} ${scenario.id} LANE-CONTROL ${why}`);
      } else {
        const cmp = compareReadings(bgRead.reading, readingOf(out));
        ledger.driver = key.driver;
        ledger.toolVersion = key.toolVersion;
        ledger.scenarios[scenario.id] = {
          fingerprint: scenarioFingerprint(scenario.file),
          verdict: cmp.same ? "same" : "differs",
          at: new Date().toISOString(),
          ...(cmp.same ? {} : { diff: cmp.diff }),
        };
        ledgerChanged = true;
        const line = cmp.same
          ? `双条件对照一致：${scenario.id} 此后只跑后台`
          : `⚠ 双条件对照不一致：${scenario.id} 降回前台跑道——${cmp.diff}（清单对该场景用到的能力判断过宽，补探针实验，不在场景里打例外）`;
        log(`  ${line}`);
        await appendRunLog(root, `${new Date().toISOString()} ${scenario.id} LANE-CONTROL ${line}`);
      }
    }
  }
  if (laneContext.foreignBefore) {
    const after = snapshotForeign();
    for (const line of foreignLines(after, "跑后")) await appendRunLog(root, `${new Date().toISOString()} ${line}`);
    const drift = foreignDrift(laneContext.foreignBefore, after);
    const line = drift.length ? `⚠ 外来实例核对：${drift.join("；")}` : `外来实例核对：跑前 ${laneContext.foreignBefore.length} 个，跑后仍存活且 pid / 路径不变`;
    log(line);
    await appendRunLog(root, `${new Date().toISOString()} ${line}`);
    foreignProblems = drift;
  }
  // 外来实例在跑批期间消失 / 变了：读数的环境前提不成立，整批 INVALID，也不写台账（对照读数不可信）。
  if (ledgerChanged && foreignProblems.length === 0) {
    saveLedger(ledger);
    log("台账已更新：scripts/acceptance/capabilities/（记得提交）");
  }

  const phaseTotals = sumPhases(results);
  const totalSeconds = results.reduce((sum, result) => sum + result.seconds, 0);
  const timing = `本轮分段合计：${formatPhases(phaseTotals)}；场景总计 ${totalSeconds.toFixed(1)}s`;
  log(`\n${timing}`);
  await appendRunLog(root, `${new Date().toISOString()} ${timing}`);
  const summary = await writeSummary(root, results);
  // 通过率与退出码只看正式读数：双条件对照里的后台那次（id 带 @bg）进索引，但不计入。
  const real = results.filter((r) => !r.control);
  summary.pass = real.filter((r) => r.status === "PASS").length;
  summary.total = real.length;
  log(`\n结论：${summary.pass}/${summary.total} PASS。报告：${summary.summaryPath}`);
  if (foreignProblems.length) {
    const note = `⚠ 本批 INVALID：外来实例核对不一致（${foreignProblems.join("；")}）——后台跑道的环境前提不成立，本批读数不算数，请复跑`;
    log(note);
    appendFileSync(summary.summaryPath, `\n${note}\n`);
    await appendRunLog(root, `${new Date().toISOString()} ${note}`);
  }
  if (invalidCount) {
    log(
      `⚠ 本次运行有 ${invalidCount} 个场景属「运行环境无效」（status.txt = INVALID）：这些读数**不能**\n` +
        "  用于判产品缺陷，也不计入产品失败；请复跑这几个场景后再下结论。",
    );
  }
  return {
    ...summary,
    invalidCount: results.filter((r) => !r.control && r.status === "INVALID").length + (foreignProblems.length ? 1 : 0),
  };
}

/**
 * 场景级基建错误的收尾（M379）：保证该场景仍有证据目录，且 `status.txt` 写成 `INVALID`
 * ——与产品判红的 `FAIL` 在目录里就能分开 grep（README 的「退出码」三档要求两者可区分）。
 *
 * 两种到达路径：① 基建阶段就抛（这时场景目录还没建，由这里补建）；② 场景跑了一半抛
 * InfraError（runScenario 已建目录、已记过一条 `[运行环境无效]`，这里只补终态，**不重开目录**
 * ——重开会把已经落盘的现场清掉）。
 */
async function recordInvalid(scenario, e) {
  if (evidence.scenarioId !== scenario.id) {
    await evidence.startScenario(scenario.id, {
      id: scenario.id,
      item: scenario.item,
      title: scenario.title,
      file: path.relative(repoRoot(), scenario.file),
      startedAt: new Date().toISOString(),
    });
    evidence.record({ kind: "assert", ok: false, label: "[运行环境无效]", detail: e.message });
  }
  evidence.statusOverride = "INVALID";
  const { status } = await evidence.finish();
  return { status, records: evidence.records };
}

/** 安装版结局的收尾声明：仅后台 / 探针任务跳过暂停用专用文案（installed-app.mjs 的
 *  pauseClosingNote 不知道「background-only」这个状态），其余走原有口径。 */
function pauseNote() {
  if (pauseOutcome.state === "background-only") {
    return "安装版未暂停：本次计划仅后台 / 探针跑道（与安装版可共存），未触碰安装版（本通道不会自动重开或恢复）";
  }
  return pauseClosingNote(pauseOutcome);
}

/** 信号路径的收尾声明（同步 append：`process.exit` 不会再等 await）。只写状态，不写任何
 *  真实 vault 名 / 标签标题 / 正文。 */
function notePauseOnSignal() {
  // SIGINT 可能落在「⌘Q 已发出、正在等原 pid 消失」的窗口里：同步复查一次原 pid，别把
  // 「其实刚退出了」写成「未由本通道关闭」。只读列表，不发任何信号、不做恢复。
  if (pauseOutcome.touched && pauseOutcome.state !== "closed" && pauseOutcome.target) {
    const alive = listLumirInstances().some((instance) => instance.pid === pauseOutcome.target.pid);
    pauseOutcome.state = alive ? "stopped" : "closed";
  }
  const note = pauseNote() ?? "安装版暂停未执行（本通道不会自动启动安装版）";
  log(note);
  try {
    appendFileSync(path.join(root, "run.log"), `${new Date().toISOString()} INSTALLED-PAUSE ${note}\n`);
  } catch {
    /* 证据目录可能还没建：信号路径尽力而为 */
  }
}

/**
 * 退出路径全覆盖：正常结束 / 断言失败 / 异常走 `finally`，SIGINT / SIGTERM 走 signal 钩子，
 * 另有 `exit` 兜底（`process.exit` 那条路径也不漏）。删锁本身幂等，重复调用无副作用。
 * 信号路径只释放锁、不回收已起的 app 实例——残留实例由下次跑批的 `reclaimPort` 处理（本 worktree 的
 * 被回收，别的 worktree 的按「非本 worktree 进程」报错，不静默）。
 */
for (const [sig, code] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
]) {
  process.on(sig, () => {
    log(`\n收到 ${sig}：释放锁后退出（已起的 app 实例按残留处理）`);
    // 安装版不做任何恢复：已关就保持关闭，没关就原样留着；结果里必须能读到这句话。
    if (pauseInstalled) notePauseOnSignal();
    releasePauseLock();
    unregisterActiveRunner();
    releaseRmachineLock();
    process.exit(code);
  });
}
process.on("exit", () => {
  releasePauseLock();
  unregisterActiveRunner();
  releaseRmachineLock();
});

/**
 * 跑批结束后的游离实例扫描（M619）：这条是**收尾证据**——M619 当时点击通知会按 bundle id 拉起
 * 安装版的注册 URL（2026-10-21 真机实测：170 pid 7786、171 pid 9890，均由点击后的清退清掉）；
 * M622 起验收副本带独立 id，点击应回到本副本，清退与这条扫描保留作纵深防御。收尾要把这一次跑批
 * 结束时的 `.app` 实例清单（不含 `--keep-app` 保留的本次实例）写进 run.log，给「跑完无游离实例
 * 残留」一个机器可查的落点（判据与起跑自检、点击后清退共用 `listLumirInstances()`）。
 *
 * 这里**只报告、不 kill**：能归因到点击窗口的已由 execute.mjs 的 clickNotification 清退；
 * 收尾时仍在场的实例可能是用户在跑批期间打开了自己的 Lumir，按硬约束不得动它，交给 M478
 * 起跑自检在下一批挡住并由人决定。
 */
async function reportStrayBundleInstances({ keepPid = null } = {}) {
  const strays = listLumirInstances().filter((i) => i.kind === "bundle" && i.pid !== keepPid);
  const line =
    strays.length === 0
      ? `STRAY-SCAN ${new Date().toISOString()} none（无 .app/Contents/MacOS/lumir 实例）`
      : `STRAY-SCAN ${new Date().toISOString()} found ${strays.length}：` +
        strays
          .map((i) => `pid ${i.pid} ${i.cmd}（起于 ${i.startedAt === null ? "未知" : new Date(i.startedAt).toISOString()}）`)
          .join("; ");
  await appendRunLog(root, line);
  log(line);
  if (strays.length) {
    log(
      "⚠ 跑批结束后仍有 .app 实例在场：本次跑批不自动清退它们（只清点击窗口内新起的）。" +
        "核对实例归属；可共存批次不动安装版，确需独占由 agent 选用受保护的暂停流程。",
    );
  }
  return strays;
}

let exitCode = 0;
try {
  const summary = await main();
  // 退出码分档（M379）：0 = 全 PASS、1 = 有场景判红（产品面）、2 = 基建错误（app 起不来 /
  // 前端未就绪 / 被跑批锁挡住 / 环境无效运行）。分档的用途是让调用方一眼分开「产品有问题」
  // 与「这次运行本身不算数」——M281 的三次无效运行与真判红都报 0/1 PASS + 退出码 1，
  // 只能靠人读步骤形态区分。
  exitCode = summary.invalidCount ? 2 : summary.pass === summary.total ? 0 : 1;
} catch (e) {
  // 锁被占：持有人信息是给人看的，原样走 stderr；退出码并入「运行失败」（2）。
  if (e instanceof LockBusyError) process.stderr.write(`${e.message}\n`);
  else log(`运行失败：${e.message}`);
  // 暂停控制错误与其余运行失败同档（2 = 本次读数不算数）；映射本身由 installed-app.test.mjs 钉住。
  exitCode = pauseFailureExitCode(e) ?? 2;
} finally {
  if (!keepApp && handle) await stopApp(handle);
  if (keepApp && handle) log(`app 保留运行中：pid ${handle.pid}（vault ${vaultDir()}，配置 ${envHome()}）`);
  if (handle) await reportStrayBundleInstances({ keepPid: keepApp ? handle.pid : null });
  // 合成 Web 桩与 app 实例同生命周期：跑批结束（含异常）即关，不残留监听端口。
  if (webStub) await webStub.close();
  if (loopbackStub) await loopbackStub.close();
  await cu?.stop();
  // 安装版结局（成功 / FAIL / INVALID / 异常都走这里）：只声明状态，**不恢复、不重开**。
  // 结果里必须能读到「安装版按请求保持关闭，需时由用户自行启动」这一句。
  if (pauseInstalled) {
    const note = pauseNote() ?? "安装版暂停未执行（本通道不会自动启动安装版）";
    log(note);
    try {
      await appendRunLog(root, `${new Date().toISOString()} INSTALLED-PAUSE ${note}`);
    } catch {
      /* 证据目录可能还没建（早期失败）：终端输出已给出 */
    }
  }
  unregisterActiveRunner();
  releasePauseLock();
  if (releaseRmachineLock()) log(`跑批锁已释放：${RMACHINE_LOCK}`);
}
process.exit(exitCode);
