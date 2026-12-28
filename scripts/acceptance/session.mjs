// 会话入口。仅由已获授权的宿主在进程内调用；命令行不能凭一个环境变量取得桌面权限。
import { mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { Evidence, writeSummary } from "./lib/evidence.mjs";
import { checkScenario, expectedAssertionCount, loadScenario, runScenario } from "./lib/execute.mjs?session";
import { waitAppReady, waitUntil } from "./lib/drive.mjs";
import { InfraError, repoRoot } from "./lib/util.mjs";
import { sessionGuards, sessionIds, sessionPlan, sessionRequested } from "./lib/session-plan.mjs";
import { priorComparisonNote } from "./lib/lanes.mjs";
import { assertSessionArtifact, assertSessionIsolationReady, withSessionFixture } from "./lib/session-fixture.mjs";
import { admitSession, checkSessionDisk, withSessionRegistration } from "./lib/session-admission.mjs";

export async function sessionScenario(id) {
  if (!sessionIds.includes(id)) throw new InfraError(`会话模式未支持场景 ${id}`);
  const file = path.join(repoRoot(), "scripts/acceptance/scenarios", `${id}.md`);
  const plan = sessionPlan(id, file);
  const scenario = await loadScenario(file);
  sessionPlan(id, file);
  const problems = checkScenario(scenario);
  if (scenario.id !== id || problems.length) throw new InfraError(`场景自检失败：${problems.join("；")}`);
  return { scenario, plan };
}

// runScenario 的 finally 在退出应用之前发生。推迟落盘终态，收尾失败不能留下先前的 PASS。
class SessionEvidence extends Evidence {
  constructor(root, identity) {
    super(root);
    this.identity = identity;
  }
  startScenario(id, meta) {
    return super.startScenario(id, { ...meta, ...this.identity });
  }
  async finish() {
    return { status: this.statusOverride ?? (this.failures.length ? "FAIL" : "PASS") };
  }
  publish() { return super.finish(); }
}

// 在会话里增加磁盘交叉观测，不替代或删除原场景的任何断言。
async function observeSave(fixture, scenario, evidence) {
  const file = path.join(fixture.vault, scenario.open);
  const original = await readFile(file, "utf8");
  const marker = scenario.steps.find((s) => s.do === "type").text;
  const dir = path.join(fixture.env, "lumir", "recovery");
  const entries = async () => {
    try {
      return (await readdir(dir, { recursive: true, withFileTypes: true }))
        .filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  };
  let draft;
  return {
    async before(chord) {
      if (chord === "cmd+s") {
        draft = await waitUntil(async () => {
          const files = await entries();
          if (files.length !== 1 || path.basename(files[0]).startsWith("%00")) return false;
          const data = JSON.parse(await readFile(files[0], "utf8"));
          const text = data.records?.[0]?.content;
          return data.records?.length === 1 && text?.split(marker).length === 2 && text.replace(marker, "") === original && text;
        }, { label: "自动备份包含一次新输入且其余内容与原件一致" });
        await writeFile(path.join(fixture.results, "draft.md"), draft);
      }
      if (!draft || (await readFile(file, "utf8")) !== original || !(await entries()).length) {
        throw new Error("显式保存前源文件已变化或工作备份已消失");
      }
      evidence.record({ kind: "note", text: `${chord} 之前：源文件不变，工作备份在场` });
    },
    async saved() {
      await waitUntil(async () => draft && (await readFile(file, "utf8")) === draft && !(await entries()).length,
        { label: "保存内容与工作备份一致且备份已清除" });
      evidence.record({ kind: "note", text: "最终磁盘正文与工作备份一致，备份已清除" });
    },
  };
}

async function validateOptions({ driver, evidenceRoot, pauseInstalled, plan }) {
  if (typeof pauseInstalled !== "boolean") throw new InfraError("pauseInstalled 必须显式传布尔值");
  if (plan.readOnly && pauseInstalled) throw new InfraError("只读笔记场景不得暂停安装版");
  if (!driver?.driver?.endsWith("-session") || !driver.toolVersion?.trim() ||
      typeof driver.ready !== "function" || typeof driver.connect !== "function") {
    throw new InfraError("需要由会话注入独立的驱动身份、实测版本及操作接口");
  }
  if (!path.isAbsolute(evidenceRoot) || path.basename(evidenceRoot) !== "acceptance" ||
      path.basename(path.dirname(evidenceRoot)) !== ".local" || await realpath(evidenceRoot) !== evidenceRoot) {
    throw new InfraError("会话证据根必须是已存在的 .local/acceptance 规范绝对路径");
  }
}

async function checkDesktop(driver, pauseInstalled) {
  if (pauseInstalled && driver.installed) await driver.checkCapabilities();
  else await driver.ready();
}

// 接手时即可调用。只核桌面可用性、实例清单、磁盘和本次构建；绝不为测试权限而打开应用。
// 这里的就绪不包含应用级授权，更不代表场景已经运行。正式执行在锁内重新验证。
export async function inspectSessionAcceptance({ driver, id, appPath, bundleId, evidenceRoot, pauseInstalled = false }) {
  const { plan } = await sessionScenario(id);
  await validateOptions({ driver, evidenceRoot, pauseInstalled, plan });
  const checks = [];
  const check = async (stage, probe) => {
    try { await probe(); checks.push({ stage, ok: true }); }
    catch (error) { checks.push({ stage, ok: false, message: error.message }); }
  };
  // 分开宿主权限与实例互斥。没有前者就不再查询其他应用；存储和构建仍各自检查。
  if (typeof driver.checkCapabilities === "function" && !(pauseInstalled && driver.installed)) {
    await check("desktop", () => driver.checkCapabilities());
    if (checks.at(-1).ok) await check("instances", () => driver.ready());
  } else {
    await check("desktop", () => checkDesktop(driver, pauseInstalled));
  }
  await check("storage", () => checkSessionDisk(evidenceRoot));
  await check("bundle", async () => {
    await checkAppPath(appPath);
    assertSessionArtifact({ appPath, bundleId });
  });
  if (checks.at(-1).ok) await check("isolation", () => assertSessionIsolationReady());
  return { id, fingerprint: plan.fingerprint, checks, appAccess: "unconfirmed",
    historicalNote: priorComparisonNote(id, plan.fingerprint),
    status: checks.every(c => c.ok) ? "NEEDS_LIVE_CHECK" : "BLOCKED" };
}

async function checkAppPath(appPath) {
  if (!appPath || !path.isAbsolute(appPath) || !appPath.endsWith(".app") || await realpath(appPath) !== appPath) {
    throw new InfraError("只接受专用验收包的规范绝对路径");
  }
}

// 每次只执行一项，环境变量和隔离标记跟场景一起释放。不同驱动不能共享台账或复用旧 PASS。
export async function runSessionAcceptance({ driver, id, appPath, bundleId, evidenceRoot, pauseInstalled = false }) {
  if (!sessionRequested()) throw new InfraError("需要显式选择 LUMIR_CU_AGENT=1，且不能同时指定外部驱动");
  const { scenario, plan } = await sessionScenario(id);
  await validateOptions({ driver, evidenceRoot, pauseInstalled, plan });
  const sessionRoot = await mkdtemp(path.join(evidenceRoot, "session-"));
  const results = path.join(sessionRoot, "results");
  await mkdir(results);
  const identity = { driver: driver.driver, toolVersion: driver.toolVersion, fingerprint: plan.fingerprint,
    lane: "session", bundleId, appPath, focusOnly: plan.focusOnly, inputs: plan.inputs };
  const events = [];
  const record = (event) => events.push({ ...event, at: new Date().toISOString() });
  const evidence = new SessionEvidence(results, identity);
  const started = Date.now();
  try {
    // 无暂停请求仍按原入口拒绝其他实例。能暂停的宿主先只查执行条件，不动安装版。
    await checkDesktop(driver, pauseInstalled);
    await checkSessionDisk(evidenceRoot);
    await checkAppPath(appPath);
    await withSessionRegistration(pauseInstalled, () => withSessionFixture({ appPath, bundleId, scenario, sessionRoot }, async (fixture) => {
      const boundScenario = fixture.boundScenario ?? scenario;
      const guards = sessionGuards(fixture, boundScenario);
      await admitSession({ driver, pauseInstalled, verify: guards.verifySession, record });
      const cu = await driver.connect({ ...fixture, verify: guards.verifySession }, boundScenario, record);
      try {
        await waitAppReady(cu, cu.pid);
        const save = plan.focusOnly ? await observeSave(fixture, boundScenario, evidence) : null;
        await runScenario({ ...guards, cu, pid: cu.pid, repoRoot: repoRoot(), evidence,
          sessionInput: { ...plan, beforeKey: save?.before } }, boundScenario);
        if (save && !evidence.failures.length) {
          try { await save.saved(); } catch (e) {
            evidence.record({ kind: "assert", label: e.message, ok: false });
          }
        }
        const expected = expectedAssertionCount(boundScenario);
        const actual = evidence.records.filter((r) => r.kind === "assert").length;
        if (!evidence.failures.length && (!expected || actual !== expected)) throw new InfraError("断言执行数不符");
        await guards.verifySession({ completed: plan.readOnly && evidence.failures.length === 0 });
      } finally {
        await cu.close();
      }
      if (plan.readOnly) await guards.verifySession();
    }));
  } catch (e) {
    if (!evidence.scenarioDir) await evidence.startScenario(id, { id, title: scenario.title });
    evidence.statusOverride = "INVALID";
    evidence.record({ kind: "note", text: `会话执行无效：${e.message}` });
    record({ operation: "invalid", message: e.message });
  }
  await writeFile(path.join(results, "session.json"), JSON.stringify({ ...identity, events }, null, 2) + "\n");
  const { status, fails } = await evidence.publish();
  const row = { ...identity, id, title: scenario.title, status, at: new Date().toISOString(),
    asserts: evidence.records.filter((r) => r.kind === "assert").length, failed: fails.length,
    seconds: (Date.now() - started) / 1000 };
  await writeSummary(results, [row]);
  return { ...row, exitCode: { PASS: 0, FAIL: 1, INVALID: 2 }[status], results, events, fails };
}
