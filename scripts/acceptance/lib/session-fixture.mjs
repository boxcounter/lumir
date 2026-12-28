// scripts/acceptance/lib/session-fixture.mjs —— 会话内验收的隔离环境生命周期（change add-session-acceptance-dec25）。
//
// 会话驱动（CUA）把已授权的桌面对象直接注入验收模块，不把权限转给终端子进程。本模块只做一件事：
// 在受限会话入口里为一次「隔离验收」搭好环境（env / results / vault / 隔离 token），把已构建的会话
// 专用包按**只读**元数据核验，再把隔离环境交给 body；收尾原子还原隔离 token 与 process.env，
// **不启动、不控制任何应用**。
//
// 硬约束：
//   1. 接管共享标记前检查未完成记录及原件归属；持锁排他建立记录。硬链接保留原文件，
//      另存一份私有标记原值供核对。还原只用经复核的原件，不从原值副本猜测恢复。
//      身份、链接数或内容不符时保留现场；核实还原后才解除记录。详见 takeoverIsolationToken。
//   2. 全部构建元数据核验只用**绝对工具路径**（PTC 无 PATH）；签名须 codesign --verify --strict。
//   3. verify() 只复核轻量标记（token 的 inode+内容、vault 的 lstat dev/ino、bundle id），
//      **不重读巨型 Mach-O 二进制**。
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import {
  link as linkP,
  open as openP,
  lstat as lstatP,
  realpath,
  readdir,
  mkdir,
  readFile as readFileP,
  rename as renameP,
  rmdir,
  unlink as unlinkP,
  writeFile as writeFileP,
} from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { PLIST_BUDDY, assertBuiltBundle, assertSessionBundleId } from "../build-bundle.mjs";
import {
  BUNDLE_ISOLATION_TOKEN,
  assertBundleIsolation,
  assertSafeTargets,
  copyFixture,
  fixturesDir,
  LEGACY_REGISTRY_DIR,
  REGISTRY_DIR,
  readBundleId,
  writeConfig,
} from "./app.mjs";
import { NO_STARTUP_FOCUS_ENV } from "./delivery.mjs";
// prepareSeed 会记住会话起点，独立模块实例避免混入独立入口的重启账。
import { prepareSeed } from "./app.mjs?session";
import { waitUntil } from "./drive.mjs";
import { loadScenario } from "./execute.mjs?session";
import { isReadOnlyScenario, sessionActionPolicy, sessionPlan } from "./session-plan.mjs";
import { scenarioFingerprint } from "./lanes.mjs";
import { acquireRmachineLock, releaseRmachineLock } from "./rmachine-lock.mjs";
import { InfraError, mkdirp, repoRoot } from "./util.mjs";

/** 会话 fixture 临时切换的 process.env 键（工具入口统一读 env / results / vault；结束必须还原）。 */
export const SESSION_ENV_KEYS = [
  "LUMIR_ACCEPTANCE_VAULT",
  "LUMIR_ACCEPTANCE_VAULT2",
  "LUMIR_ACCEPTANCE_RESULTS",
  "XDG_CONFIG_HOME",
];

// 只准备受审的配置和文件；在拿锁或接管全机标记前拒绝新增配置。
async function sessionFixturePlan(scenario) {
  if (isReadOnlyScenario(scenario?.id)) {
    // 重读受审原件、比较全部字段。动作许可和夹具名不取自调用方。
    const policy = await sessionActionPolicy(scenario);
    if (policy.restorePanes) {
      if (scenario.config || scenario.open || !isDeepStrictEqual(scenario.fixtures, ["tabs-a.md", "tabs-b.md"])) {
        throw new InfraError("只恢复受审的两份标签");
      }
      return { config: {}, files: [...scenario.fixtures], readOnly: true, observeOnly: true,
        restore: true, namedVault: true };
    }
    if (policy.emptyPane) {
      const pair = policy.emptyPane === "return";
      const harness = pair ? {} : { provider: "mock", fixture: path.join(fixturesDir(), "harness-mock-basic.json") };
      if (!isDeepStrictEqual(scenario.config, pair ? undefined : { harness })) throw new InfraError("空面板不允许额外配置");
      return { config: { harness: { ...harness, web_access: { enabled: false } } }, files: [policy.open],
        emptyPane: policy.emptyPane, readOnly: true, observeOnly: true, namedVault: true, pair };
    }
    if (policy.effortFixture) {
      const harness = { provider: "mock", fixture: path.join(fixturesDir(), policy.effortFixture) };
      if (scenario.fixtures || !isDeepStrictEqual(scenario.config, { harness }) || scenario.open !== "harness-note.md" ||
          !isDeepStrictEqual(scenario.seed?.sessions?.["acc-a"], {
            panes: [{ tabs: [scenario.open], active: scenario.open }], harnessPane: true,
          })) throw new InfraError("空面板只允许受审的本地模拟配置与单个标签");
      return { config: { harness: { ...harness, web_access: { enabled: false } } }, files: [scenario.open],
        readOnly: true, observeOnly: true, effortOnly: true, restore: true, namedVault: true };
    }
    if (policy.migration) {
      if (scenario.config || scenario.open || !isDeepStrictEqual(scenario.fixtures, policy.files)) {
        throw new InfraError("只允许单一旧注册项和固定文档");
      }
      return { config: {}, files: policy.files, readOnly: true, observeOnly: true, migration: true, namedVault: true };
    }
    if (policy.observeOnly) {
      const config = policy.theme ? { theme: policy.theme } : undefined;
      const files = policy.files;
      if (!isDeepStrictEqual(scenario.config, config) || scenario.seed || !isDeepStrictEqual(scenario.fixtures, files)) {
        throw new InfraError("观察场景不允许额外配置或文档");
      }
      const offline = { harness: { web_access: { enabled: false } } };
      return { config: policy.revealOnly ? offline : config ?? {}, files, readOnly: true, observeOnly: true,
        sibling: policy.sibling, revealOnly: policy.revealOnly, namedVault: Boolean(policy.theme) };
    }
    const harness = { provider: "mock", fixture: path.join(fixturesDir(), policy.readMock) };
    const offline = { ...harness, web_access: { enabled: false } };
    // 只补齐原定义未声明的 Web 关闭项，绝不覆盖已声明的设置以取得准入。
    // 未注册的命名引用不是第二个 provider。配置中始终只存在当前的本地 mock。
    const extra = policy.namingOff ? { sessionNaming: { enabled: false } } :
      policy.namingFallback ? { sessionNaming: { provider: "openai" } } : {};
    const config = { ...extra, harness: offline };
    if ((!isDeepStrictEqual(scenario.config, { ...extra, harness }) && !isDeepStrictEqual(scenario.config, config)) ||
        scenario.open !== "harness-note.md" || scenario.marker !== "HNL-ALPHA" || scenario.seed || scenario.fixtures) {
      throw new InfraError("只读笔记的配置、模拟回复或合成文档未受审");
    }
    return { config, files: [scenario.open], readOnly: true, sends: policy.sends, stopAfter: policy.stopAfter };
  }
  switch (scenario?.id) {
    case "09b-keys-config":
    case "07c-external-reload":
      return { config: { keys: scenario.config?.keys }, files: scenario.fixtures ?? [] };
    case "253-harness-vault-activity":
    case "252-harness-activity-presence": {
      const pair = scenario.id === "253-harness-vault-activity";
      const reply = pair ? "harness-mock-activity-vault.json" : "harness-mock-activity.json";
      const config = { harness: { provider: "mock", fixture: path.join(fixturesDir(), reply) } };
      if (scenario.open !== "harness-note.md" || scenario.marker !== "HNL-ALPHA" ||
          scenario.fixtures !== undefined || !isDeepStrictEqual(scenario.config, config)) {
        throw new InfraError("面板活动场景的模拟回复、合成文档或配置未受审");
      }
      // 受审内容由 sessionPlan 核对；复用原始夹具，不另存第二份笔记。
      return { config, pair, files: [scenario.open] };
    }
    default:
      throw new InfraError("会话 fixture 只支持已审场景");
  }
}

// 只准这一场自己产生的一份会话留存。缺失仍由原 file 断言判失败；
// 多份、链接或替换则不能把 glob 选中的“最新一份”当作本次回送。
async function readSessionLogIdentity(env) {
  const root = path.join(env, "lumir", "harness", "sessions");
  const fail = () => { throw new InfraError("只读会话留存不唯一或身份不符"); };
  const canonicalDirectory = async dir => {
    const stat = await lstatP(dir).catch(e => { if (e.code !== "ENOENT") throw e; });
    if (!stat) return false;
    if (!stat.isDirectory() || await realpath(dir) !== dir) fail();
    return true;
  };
  if (!await canonicalDirectory(path.dirname(root)) || !await canonicalDirectory(root)) return null;
  const dirs = await readdir(root);
  if (!dirs.length) return null;
  const dir = path.join(root, dirs[0]);
  if (dirs.length !== 1 || !await canonicalDirectory(dir)) fail();
  const files = (await readdir(dir)).filter(name => name.endsWith(".jsonl"));
  if (!files.length) return null;
  const file = path.join(dir, files[0]);
  const stat = await lstatP(file);
  if (files.length !== 1 || !stat.isFile() || stat.nlink !== 1 || await realpath(file) !== file) fail();
  return { file, dev: stat.dev, ino: stat.ino };
}

// 首条记录在第一次请求时才写出。这里只核对来源；工具回送仍由原 file 断言判。
function verifyReadOrigin(content, file, vault) {
  let header;
  try {
    header = JSON.parse(content.split("\n", 1)[0]).payload;
  } catch { /* 不把日志中的片段写进错误 */ }
  if (header?.kind !== "session_open" || !header.session_id || header.vault_root !== vault || header.opened_from !== "new" ||
      header.provider !== "mock" || `${header.session_id}.jsonl` !== path.basename(file)) {
    throw new InfraError("只读会话留存与本轮资料库、来源或文件不符");
  }
}

function lastRecordedKind(content) {
  try {
    if (content.endsWith("\n")) return JSON.parse(content.trimEnd().split("\n").at(-1)).payload.kind;
  } catch { /* 不泄露损坏的留存 */ }
  throw new InfraError("收尾时会话留存未写完整");
}

// 只接收原前缀之后紧接的一条完整、无工具的响应；尾部若另有命名，仍走原严格核对。
function acceptLastResponse(before, after, expected) {
  if (after?.startsWith(before)) {
    const end = after.indexOf("\n", before.length);
    try {
      const row = JSON.parse(after.slice(before.length, end));
      if (end >= 0 && row.payload.kind === "llm_response" && typeof expected === "string" && row.payload.text === expected &&
          row.payload.tool_calls === undefined && Number.isSafeInteger(row.ts) && row.ts >= 0) {
        return after.slice(0, end + 1);
      }
    } catch { /* 损坏或截断的尾行不能作为完成信号 */ }
  }
  throw new InfraError("纯界面收尾未取得本轮最终响应，留存可能已改写");
}

// 固定 mock 没有 titles。首轮完成后后台命名可晚于文件断言，只会追加这一条无标题附记。
// 不能泛化成允许追加任意行：第二轮请求、重复附记和半行都必须作废。
function onlyFirstMockTitleAppended(before, after) {
  if (!before?.endsWith("\n") || !after?.startsWith(before)) return false;
  const extra = after.slice(before.length);
  try {
    const row = JSON.parse(extra);
    if (!Number.isSafeInteger(row?.ts) || row.ts < 0 || JSON.stringify(row) + "\n" !== extra) return false;
    const payload = { kind: "session_title", reason: "first-turn", decision: "error", code: "harness_title_invalid" };
    if (!isDeepStrictEqual(row, { ts: row.ts, payload })) return false;
    return !before.slice(0, -1).split("\n").some(line => JSON.parse(line).payload?.kind === "session_title");
  } catch { return false; }
}

// 注册表旧名只存在于新建的私有环境。允许产品原子搬动原目录，不接受复制、替换或逆向搬回。
async function bindMigration(scenario, vault, env, deps) {
  const file = path.join(repoRoot(), "scripts/acceptance/scenarios", `${scenario.id}.md`);
  sessionPlan(scenario.id, file);
  const bound = await loadScenario(file);
  sessionPlan(scenario.id, file);
  const id = "legacy-vault";
  if (bound.id !== scenario.id || !isDeepStrictEqual(bound.seed, { legacyRegistry: [{ id, path: vault }] })) {
    throw new InfraError("旧注册项没有重新绑定本轮资料库");
  }
  const config = path.join(env, "lumir");
  const old = path.join(config, LEGACY_REGISTRY_DIR);
  const current = path.join(config, REGISTRY_DIR);
  const logs = path.join(config, "logs");
  const folder = async p => {
    const stat = await lstatP(p).catch(e => { if (e.code !== "ENOENT") throw e; });
    if (!stat) return null;
    if (!stat.isDirectory() || await realpath(p) !== p) throw new InfraError("迁移目录非独立目录");
    return [stat.dev, stat.ino];
  };
  const root = await folder(config);
  if (!root || await folder(old) || await folder(current) || await folder(logs)) {
    throw new InfraError("注册表迁移起点不是本轮空环境");
  }
  await deps.prepareSeed(bound.seed);
  const original = await folder(old);
  let moved = false;
  async function verifyRegistry(options) {
    if (!isDeepStrictEqual(root, await folder(config))) throw new InfraError("迁移环境已变");
    const prior = await folder(old), next = await folder(current);
    if (!original || !!prior === !!next || !isDeepStrictEqual(original, prior ?? next) ||
        (!next && (moved || options?.requireMigration || options?.completed))) {
      throw new InfraError("注册目录不是本轮原件、尚未完成搬移或发生回退");
    }
    moved ||= !!next;
    const dir = moved ? current : old;
    const entry = path.join(dir, `${id}.json`);
    if (!isDeepStrictEqual((await readdir(dir)).filter(n => n.endsWith(".json")), [`${id}.json`])) {
      throw new InfraError("迁移注册项数量或名称不符");
    }
    const stat = await lstatP(entry);
    if (!stat.isFile() || stat.nlink !== 1 || await realpath(entry) !== entry) throw new InfraError("迁移注册项非独立文件");
    const row = JSON.parse(await readFileP(entry, "utf8"));
    if (row.id !== id || row.path !== vault) throw new InfraError("迁移注册项已偏离本轮资料库");
    if (await folder(logs)) {
      for (const name of (await readdir(logs)).filter(n => n.endsWith(".jsonl"))) {
        const log = await lstatP(path.join(logs, name));
        if (!log.isFile() || log.nlink !== 1) throw new InfraError("迁移记录非独立文件");
      }
    }
  }
  await verifyRegistry();
  return { bound, verifyRegistry };
}

// 空面板的布局只能属于本次注册的两个合成库。首次打开才可生成布局，不能复用遗留文件。
function emptyLayoutGuard(sessions, pair) {
  let identity;
  const seen = new Set();
  return async function verifyLayout() {
    const info = await lookupToken(sessions, lstatP);
    if (!info && !pair && !identity) return;
    if (!info?.isDirectory() || await realpath(sessions) !== sessions ||
        (identity && (identity.dev !== info.dev || identity.ino !== info.ino))) {
      throw new InfraError("空面板布局目录已变");
    }
    identity = info;
    const names = (await readdir(sessions)).filter(n => n.endsWith(".json"));
    if ((pair && !names.includes("acc-a.json")) || [...seen].some(n => !names.includes(n))) {
      throw new InfraError("空面板布局文件丢失");
    }
    for (const name of names) {
      const secondary = pair && name === "acc-b.json";
      if (!secondary && name !== "acc-a.json") throw new InfraError("空面板出现其他资料库布局");
      const file = path.join(sessions, name);
      const st = await lstatP(file);
      if (!st.isFile() || st.nlink !== 1 || await realpath(file) !== file) throw new InfraError("布局不是本轮独立文件");
      const data = JSON.parse(await readFileP(file, "utf8"));
      const panes = data.version === 2 ? data.panes : data.version === 1 ? [data] : null;
      if (!Array.isArray(panes) || panes.length !== 1 || !isDeepStrictEqual(panes[0].pinned ?? [], []) ||
          !isDeepStrictEqual(panes[0].tabs, secondary ? [] : ["tabs-a.md"]) ||
          (panes[0].active ?? null) !== (secondary ? null : "tabs-a.md") || (secondary && data.harness_pane)) {
        throw new InfraError("空面板出现其他文档或副库面板");
      }
      seen.add(name);
    }
  };
}

// 旧的预检对象在进程环境切换前解析，绝不能拿它的 $vault / $vault2 写注册表。
async function bindSeed(scenario, vault, secondVault, env, deps, { effortOnly, emptyPane }) {
  const file = path.join(repoRoot(), "scripts/acceptance/scenarios", `${scenario.id}.md`);
  sessionPlan(scenario.id, file);
  const bound = await loadScenario(file);
  sessionPlan(scenario.id, file);
  const restore = emptyPane ? emptyPane === "return" : secondVault === undefined;
  const rows = bound.seed?.registry;
  const expectedVaults = secondVault === undefined ? [vault] : [vault, secondVault];
  const expectedSeedKeys = restore ? ["registry", "sessions"] : ["registry"];
  if (bound.id !== scenario.id || !isDeepStrictEqual(bound.config, scenario.config) ||
      !isDeepStrictEqual(Object.keys(bound.seed ?? {}).sort(), expectedSeedKeys) ||
      rows?.length !== expectedVaults.length || expectedVaults.some((root, i) =>
        rows[i]?.id !== (i ? "acc-b" : "acc-a") || rows[i]?.path !== root)) {
    throw new InfraError("场景未绑定本次资料库，拒绝写入注册表");
  }
  // 只有重读且经指纹核实的原始会话才可预置。每次确认注册和回写仍在本轮目录内。
  if (restore && (!isDeepStrictEqual(bound.seed.sessions, scenario.seed.sessions) ||
      !isDeepStrictEqual(Object.keys(bound.seed.sessions), ["acc-a"]))) throw new InfraError("未受审的启动会话");
  const sessions = path.join(env, "lumir", "vault-sessions");
  if (emptyPane && await lookupToken(sessions, lstatP)) throw new InfraError("空面板不能接管已有布局");
  await deps.prepareSeed(bound.seed);
  const dir = path.join(env, "lumir", REGISTRY_DIR);
  const checkLayout = emptyPane && emptyLayoutGuard(sessions, Boolean(secondVault));
  const roots = await Promise.all([...expectedVaults, dir, ...(restore ? [sessions] : [])].map(async file => {
    const stat = await lstatP(file);
    if (!stat.isDirectory() || await realpath(file) !== file) throw new InfraError("预置目录不是独立规范目录");
    return { file, dev: stat.dev, ino: stat.ino };
  }));
  async function verifyRegistry() {
    for (const { file, dev, ino } of roots) {
      const stat = await lstatP(file);
      if (!stat.isDirectory() || stat.dev !== dev || stat.ino !== ino || await realpath(file) !== file) {
        throw new InfraError("预置目录已被替换");
      }
    }
    const entries = (await readdir(dir)).filter(name => name.endsWith(".json"));
    if (entries.length !== rows.length) throw new InfraError("资料库注册表出现未知或缺失条目");
    for (const row of rows) {
      const file = path.join(dir, `${row.id}.json`);
      const stat = await lstatP(file);
      if (!stat.isFile() || stat.nlink !== 1) throw new InfraError("注册项非普通文件");
      const current = JSON.parse(await readFileP(file, "utf8"));
      if (current.id !== row.id || current.path !== row.path) throw new InfraError("资料库注册身份或路径不匹配");
    }
    if (checkLayout) {
      if (secondVault && (await readdir(secondVault)).length) throw new InfraError("第二个合成库不再为空");
      await checkLayout();
      return;
    }
    if (restore) {
      const file = path.join(sessions, "acc-a.json");
      const stat = await lstatP(file);
      if (!stat.isFile() || stat.nlink !== 1 || await realpath(file) !== file ||
          !isDeepStrictEqual((await readdir(sessions)).filter(n => n.endsWith(".json")), ["acc-a.json"])) {
        throw new InfraError("恢复会话不属于唯一预置库");
      }
      const data = JSON.parse(await readFileP(file, "utf8"));
      const panes = data.version === 1 ? [data] : data.version === 2 ? data.panes : null;
      if (effortOnly) {
        if (data.version !== 2 || data.harness_pane !== true || panes?.length !== 1 ||
            panes[0]?.active !== bound.open || !isDeepStrictEqual(panes[0]?.tabs, [bound.open]) ||
            !isDeepStrictEqual(panes[0].pinned ?? [], [])) throw new InfraError("空面板恢复的文档或面板已变");
        return;
      }
      const allowed = name => bound.fixtures.includes(name);
      if (data.harness_pane || !Array.isArray(panes) || panes.some(p => !Array.isArray(p.tabs) ||
          !p.tabs.every(allowed) || (p.active != null && !allowed(p.active)) || !(p.pinned ?? []).every(allowed))) {
        throw new InfraError("恢复会话出现未受审的标签或面板");
      }
    }
  }
  await verifyRegistry();
  return { bound, verifyRegistry };
}

/** 词法判「…/acceptance/env 或 …/acceptance/<run>/env」——config_dir（src-tauri/src/acceptance_isolation.rs）只接受这两种布局。 */
export function isAcceptanceEnvLayout(p) {
  if (typeof p !== "string" || !path.isAbsolute(p)) return false;
  const names = path.normalize(p).split(path.sep).filter((s) => s !== "");
  const n = names.length;
  if (n >= 2 && names[n - 1] === "env" && names[n - 2] === "acceptance") return true;
  if (n >= 3 && names[n - 1] === "env" && names[n - 3] === "acceptance" && names[n - 2] !== "") return true;
  return false;
}

/** 校验隔离 token 的 inode 形态（纯判据，自测注入 st / uid）：普通文件、非符号链接、本人所有。 */
export function assertTokenStat(st, { uid = process.getuid(), tokenFile = BUNDLE_ISOLATION_TOKEN } = {}) {
  if (st.isSymbolicLink()) {
    throw new InfraError(`隔离 token 是符号链接，拒绝接管（fail-closed）：${tokenFile}`);
  }
  if (!st.isFile()) {
    throw new InfraError(`隔离 token 不是普通文件，拒绝接管（fail-closed）：${tokenFile}`);
  }
  if (st.uid !== uid) {
    throw new InfraError(`隔离 token 不归本人所有（uid ${st.uid}，本人 ${uid}），拒绝接管：${tokenFile}`);
  }
}

/** 校验隔离 token 内容布局（纯判据）：单行、绝对路径、验收布局。 */
export function assertTokenLayout(content, { tokenFile = BUNDLE_ISOLATION_TOKEN } = {}) {
  if (typeof content !== "string") {
    throw new InfraError(`隔离 token 内容不是文本（${tokenFile}）`);
  }
  const trimmed = content.trim();
  if (trimmed === "" || /[\r\n]/.test(trimmed)) {
    throw new InfraError(`隔离 token 布局非法（要单行绝对路径）：${tokenFile}`);
  }
  if (!isAcceptanceEnvLayout(trimmed)) {
    throw new InfraError(
      `隔离 token 布局非法（要 …/acceptance/env 或 …/acceptance/<run>/env）：${tokenFile}`,
    );
  }
}

/** 绝对工具路径的同步执行（PTC 无 PATH）：cmd 必须是绝对路径。 */
function execText(cmd, args) {
  return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** `codesign -dv`（绝对路径 /usr/bin/codesign）的输出（stdout+stderr）；默认 codesign 走 PATH，这里显式钉绝对路径。 */
function codesignDisplayAbs(appPath) {
  const r = spawnSync("/usr/bin/codesign", ["-dv", appPath], { encoding: "utf8" });
  return `${r.stdout ?? ""}${r.stderr ?? ""}`;
}

/** `codesign --verify --strict`（绝对路径）：签名无效即抛（会话专用包必须真实签名）。 */
function codesignVerifyStrict(appPath) {
  const r = spawnSync("/usr/bin/codesign", ["--verify", "--strict", appPath], { encoding: "utf8" });
  if (r.status !== 0) {
    throw new InfraError(`codesign --verify --strict 失败（${appPath}）：${(r.stderr ?? "").trim() || "签名无效"}`);
  }
}

/** 从 Info.plist 读 LSEnvironment.LUMIR_ACCEPTANCE_NO_STARTUP_FOCUS（绝对工具路径 PlistBuddy）；缺失返回 null。 */
export function readLSEnvironmentNoStartupFocus(appPath, exec = execText) {
  const plist = path.join(appPath, "Contents", "Info.plist");
  try {
    return String(exec(PLIST_BUDDY, ["-c", `Print :LSEnvironment:${NO_STARTUP_FOCUS_ENV}`, plist])).trim();
  } catch {
    return null;
  }
}

/**
 * 会话专用包的只读核验（复用 build-bundle 的 assertBuiltBundle / app 的 assertBundleIsolation）：
 *   1. bundle id 匹配会话形态（build-bundle 的 assertSessionBundleId，单点真源）；
 *   2. 产物 CFBundleIdentifier === bundleId（plutil，轻量）；
 *   3. 主程序是带隔离入口的 Mach-O、签名 Identifier=本次 id 且绑定 Info.plist（assertBuiltBundle）；
 *   4. 隔离 token === 本次 env（assertBundleIsolation）；
 *   5. LSEnvironment 防抢焦标记 === "1"；
 *   6. codesign --verify --strict 通过（签名有效）。
 * `exec` / `codesign` / `verifySignature` 可注入（自测用），默认用绝对工具路径。
 */
export function assertSessionArtifact({
  appPath,
  bundleId,
  exec = execText,
  codesign = codesignDisplayAbs,
  verifySignature = codesignVerifyStrict,
} = {}) {
  assertSessionBundleId(bundleId);
  const actualId = readBundleId(appPath, exec);
  if (actualId !== bundleId) {
    throw new InfraError(`打包实例的 CFBundleIdentifier 是 ${actualId}，与期望的会话 id ${bundleId} 不一致：不是本会话的验收副本`);
  }
  const built = assertBuiltBundle({ appPath, bundleId, exec, codesign });
  const noStartupFocus = readLSEnvironmentNoStartupFocus(appPath, exec);
  if (noStartupFocus !== "1") {
    throw new InfraError(
      `打包实例缺防抢焦标记：LSEnvironment.${NO_STARTUP_FOCUS_ENV} 应为 "1"，实际 ${JSON.stringify(noStartupFocus)}——` +
        "会话专用包必须带防抢焦标记（构建期签名前注入），否则启动会抢走会话前台。",
    );
  }
  verifySignature(appPath);
  return { appPath, bundleId, ...built, actualId, noStartupFocus };
}

export async function assertSessionBundle({ env, tokenFile = BUNDLE_ISOLATION_TOKEN, ...inputs } = {}) {
  const artifact = assertSessionArtifact(inputs);
  const isolation = await assertBundleIsolation({ appPath: artifact.appPath, env, tokenFile, exec: inputs.exec ?? execText });
  return { ...artifact, ...isolation, env, tokenFile };
}

/** 临时切换 process.env（可注入 envObject 供自测）；返回旧值，交给 restoreEnv 还原。 */
export function switchEnv(overrides, envObject = process.env) {
  const saved = {};
  for (const key of SESSION_ENV_KEYS) {
    saved[key] = envObject[key];
    if (overrides[key] === undefined) delete envObject[key];
    else envObject[key] = overrides[key];
  }
  return saved;
}

/** 还原 switchEnv 保存的 env（缺失键删除，不残留 "undefined" 字符串）。 */
export function restoreEnv(saved, envObject = process.env) {
  for (const key of SESSION_ENV_KEYS) {
    if (saved[key] === undefined) delete envObject[key];
    else envObject[key] = saved[key];
  }
}

const pendingDirectory = tokenFile => `${tokenFile}.session-pending`;

async function lookupToken(file, lstat) {
  try { return await lstat(file); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
}

// 只读预检不是授权：正式接管仍须持全机锁复查，且 mkdir 排他建本次记录。
// 上版中断可能只留下随机备份目录。只辨认保留名称，不遍历其内容、不猜测旧值。
export async function assertSessionIsolationReady(tokenFile = BUNDLE_ISOLATION_TOKEN, lstat = lstatP) {
  let entries;
  try {
    entries = await readdir(path.dirname(tokenFile));
  } catch (cause) {
    throw new InfraError("无法确认隔离记录，拒绝接管", { cause });
  }
  if (await lookupToken(pendingDirectory(tokenFile), lstat) || entries.some(name => /^\.lumir-isolation-backup-[A-Za-z0-9]{6}$/.test(name))) {
    throw new InfraError("存在未完成或待核实的会话隔离记录，拒绝接管；保留原标记与备份，不自动清理");
  }
  const original = await lookupToken(tokenFile, lstat);
  if (original) {
    assertTokenStat(original, { tokenFile });
    // 接管中的标记还有一份私有链接。即使记录目录被移走，也不能把它当作独立的旧值。
    if (original.nlink !== 1) throw new InfraError("隔离标记另有硬链接，归属待核实，拒绝接管");
  }
  return original;
}

// 原子接管。私有目录本身表示未完成（空目录也算）；next 硬链接绑定本轮标记，
// token 保留旧原件，prior 仅留存旧值。核实还原后才解除记录，绝不递归删未知文件。
export async function takeoverIsolationToken(tokenFile, value, {
  lstat = lstatP, readFile = readFileP, writeFile = writeFileP,
  rename = renameP, unlink = unlinkP, link = linkP,
} = {}) {
  const pending = pendingDirectory(tokenFile);
  const next = path.join(pending, "next");
  const prior = path.join(pending, "prior");
  const staged = path.join(pending, "staged");
  const content = `${value}\n`;
  assertTokenLayout(content, { tokenFile });
  const original = await assertSessionIsolationReady(tokenFile, lstat);
  const lookup = file => lookupToken(file, lstat);
  const hadLegacy = Boolean(original);
  const backupPath = hadLegacy ? path.join(pending, "token") : null;
  let originalText;
  if (original) {
    originalText = await readFile(tokenFile, "utf8");
    assertTokenLayout(originalText, { tokenFile });
  }

  try {
    await mkdir(pending, { mode: 0o700 });
  } catch (cause) {
    throw new InfraError("无法排他建立会话隔离记录，已有记录或目录待核实", { cause });
  }
  const owner = await lstat(pending);
  const same = (a, b) => a && a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.mode === b.mode;
  const checkDirectory = async names => {
    if (!owner.isDirectory() || owner.uid !== process.getuid() || (owner.mode & 0o077) !== 0 ||
        !same(await lookup(pending), owner) || !isDeepStrictEqual((await readdir(pending)).sort(), names)) {
      throw new InfraError("会话隔离记录被替换或含未知条目，保留现场");
    }
  };
  const checkFile = async (file, expected, text, links) => {
    const actual = await lookup(file);
    if (!same(actual, expected) || !actual.isFile() || actual.nlink !== links ||
        actual.mtimeMs !== expected.mtimeMs || await readFile(file, "utf8") !== text) {
      throw new InfraError(`隔离 token 或备份已被外部替换或改写；保留现场 ${pending}`);
    }
  };

  const writePrivate = async (file, text) => {
    await writeFile(file, text, { encoding: "utf8", flag: "wx", mode: 0o600 });
    const stat = await lstat(file);
    assertTokenStat(stat, { tokenFile: file });
    if (stat.mode & 0o077) throw new InfraError("隔离记录权限异常，保留现场");
    await checkFile(file, stat, text, 1);
    return stat;
  };

  // 从此处至还原完成，任何异常都留下记录；后来者无权替本轮猜测清理进度。
  await checkDirectory([]);
  // 其他写入者原地写标记时，硬链接也会变。单独保存已核验的那一行，不复制其指向的配置。
  const snapshot = original && await writePrivate(prior, originalText);
  const current = await writePrivate(next, content);
  if (original) {
    await link(next, staged);
    await link(tokenFile, backupPath);
    await checkDirectory(["next", "prior", "staged", "token"]);
    await checkFile(prior, snapshot, originalText, 1);
    await checkFile(staged, current, content, 2);
    await checkFile(backupPath, original, originalText, original.nlink + 1);
    await checkFile(tokenFile, original, originalText, original.nlink + 1);
    await rename(staged, tokenFile);
  } else {
    await link(next, tokenFile); // 原先没有：排他创建，绝不覆盖后来出现的文件。
  }

  const verify = async () => {
    await checkDirectory(hadLegacy ? ["next", "prior", "token"] : ["next"]);
    if (original) {
      await checkFile(prior, snapshot, originalText, 1);
      await checkFile(backupPath, original, originalText, original.nlink);
    }
    await checkFile(next, current, content, 2);
    await checkFile(tokenFile, current, content, 2);
  };
  const checkRestored = async () => {
    if (original) await checkFile(tokenFile, original, originalText, original.nlink);
    else if (await lookup(tokenFile)) throw new InfraError("隔离标记重新出现，保留现场");
  };
  const restore = async () => {
    await verify();
    if (original) await rename(backupPath, tokenFile);
    else await unlink(tokenFile);
    await checkDirectory(hadLegacy ? ["next", "prior"] : ["next"]);
    await checkFile(next, current, content, 1);
    await checkRestored();
    await unlink(next);
    if (original) {
      await checkDirectory(["prior"]);
      await checkRestored();
      await checkFile(prior, snapshot, originalText, 1);
      await unlink(prior);
    }
    await checkDirectory([]);
    await checkRestored();
    await rmdir(pending);
    return { restored: true };
  };
  await verify();
  const round = { dev: current.dev, ino: current.ino, value: content };
  return { hadLegacy, backupPath, round, verify, restore };
}

/**
 * verify() 的判据本体：复核标记仍属本轮（轻量，**不重读巨型二进制**）。任一不符即抛 InfraError：
 *   token 的 lstat dev/ino + 内容 === 接管时本轮值；vault 的 lstat dev/ino 仍是指定的目录；
 *   产物 bundle id 仍是本轮 id（plutil，轻量）。
 */
export async function verifyStillOwned({
  tokenFile,
  round,
  vault,
  vaultInode,
  appPath,
  bundleId,
  lstat = lstatP,
  readFile = readFileP,
  readBundleId: rbid = readBundleId,
} = {}) {
  const cur = await lstat(tokenFile);
  if (cur.dev !== round.dev || cur.ino !== round.ino || (await readFile(tokenFile, "utf8")) !== round.value) {
    throw new InfraError("隔离 token 已被外部替换（inode 或内容与接管时不同）：本轮读数作废");
  }
  const vst = await lstat(vault);
  if (!vst.isDirectory() || vst.dev !== vaultInode.dev || vst.ino !== vaultInode.ino) {
    throw new InfraError(`本轮 vault 已丢失或被替换（${vault}）：本轮读数作废`);
  }
  const id = rbid(appPath);
  if (id !== bundleId) {
    throw new InfraError(`打包实例 bundle id 已变（${id ?? "(读不到)"}，期望 ${bundleId}）：本轮读数作废`);
  }
  return true;
}

/**
 * 会话 fixture 主入口：搭环境 → 只读核验 → body({ appPath, bundleId, vault, env, results, verify }) →
 * finally 按 env → token → 锁顺序还原。sessionRoot 由父层新建（<repo>/.local/acceptance/session-XXXXXX），
 * env=sessionRoot/env、results=sessionRoot/results（不插 scenario.id——config_dir 只接受单层 run）。
 */
export async function withSessionFixture(args, body) {
  return withSessionFixtureImpl(args, body, {
    acquireLock: acquireRmachineLock,
    releaseLock: releaseRmachineLock,
    takeoverToken: takeoverIsolationToken,
    tokenFile: BUNDLE_ISOLATION_TOKEN,
    assertSessionBundle,
    assertSafeTargets,
    prepareSeed,
    writeConfig,
    copyFixture,
    mkdirp,
    mkdtempVault: () => {
      const acceptanceRoot = path.join(repoRoot(), ".local", "acceptance");
      mkdirSync(acceptanceRoot, { recursive: true });
      return mkdtempSync(path.join(acceptanceRoot, "session-vault-"));
    },
    switchEnv,
    restoreEnv,
    lstat: lstatP,
    readFile: readFileP,
    readBundleId,
    verifyStillOwned,
  });
}

/** withSessionFixture 的可注入实现（自测用替身接管锁 / token / fs / 核验，不碰真实锁与标记）。 */
export async function withSessionFixtureImpl({ appPath, bundleId, scenario, sessionRoot }, body, deps) {
  if (typeof body !== "function") throw new Error("withSessionFixture 需要 body 函数");
  assertSessionBundleId(bundleId);
  // 非受审输入在拿锁、接管标记或更改环境前拒绝。
  const fixturePlan = await sessionFixturePlan(scenario);
  const original = fixturePlan.readOnly ? structuredClone(scenario) : null;

  const env = path.join(sessionRoot, "env");
  const results = path.join(sessionRoot, "results");
  if (!isAcceptanceEnvLayout(env)) {
    throw new InfraError(
      `sessionRoot 必须形如 <repo>/.local/acceptance/<run>，使 env 落在 …/acceptance/<run>/env（config_dir 只接受该布局）：${env}`,
    );
  }

  await deps.acquireLock();
  let savedEnv = null;
  let tokenTakeover = null;
  try {
    tokenTakeover = await deps.takeoverToken(deps.tokenFile, env);
    const parent = deps.mkdtempVault();
    // 主题原断言读取库名；只在本轮私有父目录下建同名子库，不接管公共路径。
    const named = fixturePlan.pair || fixturePlan.namedVault;
    const vault = named ? path.join(parent, "lumir-m102-acceptance") : parent;
    const secondVault = `${vault}-b`;
    if (named) mkdirSync(vault, { mode: 0o700 });
    if (fixturePlan.pair) mkdirSync(secondVault, { mode: 0o700 });
    const vaultInode = await deps.lstat(vault);
    savedEnv = deps.switchEnv({
      LUMIR_ACCEPTANCE_VAULT: vault,
      LUMIR_ACCEPTANCE_VAULT2: secondVault,
      LUMIR_ACCEPTANCE_RESULTS: results,
      XDG_CONFIG_HOME: env,
    });
    deps.assertSafeTargets();
    await deps.assertSessionBundle({ appPath, bundleId, env, tokenFile: deps.tokenFile });
    await deps.mkdirp(env);
    await deps.mkdirp(path.join(env, "home"));
    await deps.mkdirp(results);
    await deps.writeConfig({ mode: "md", language: "zh", ...fixturePlan.config });
    for (const f of fixturePlan.files) await deps.copyFixture(f);
    const registry = fixturePlan.migration ? await bindMigration(scenario, vault, env, deps) :
      fixturePlan.pair || fixturePlan.restore || fixturePlan.emptyPane
        ? await bindSeed(scenario, vault, fixturePlan.pair ? secondVault : undefined, env, deps, fixturePlan) : null;
    const active = registry?.bound ?? scenario;
    const reviewedRead = original && structuredClone(active);
    // 不会编辑笔记的面板场景保留文件身份。纳秒级变更时间也须相同，
    // 不能只看文件内容相同；用 lstat，不跟随新出现的链接读取其内容。
    const stamp = stat => {
      if (!stat.isFile() || stat.nlink !== 1n) throw new InfraError("合成笔记身份不符");
      return [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs];
    };
    const noteStamp = async (name = scenario.open) => stamp(await deps.lstat(path.join(vault, name), { bigint: true }));
    // 原场景运行到创建步骤才允许产生样本；不允许用现场已有的同名文件代替。
    const sample = fixturePlan.sibling && original.steps.find(s => s.do === "vaultWrite" && s.file === fixturePlan.sibling);
    let sampleStamp;
    const createSample = fixturePlan.sibling && (async (step, file) => {
      if (sampleStamp || !sample || step !== active.steps.find(s => s.do === "vaultWrite") ||
          !isDeepStrictEqual(step, sample) || file !== path.join(vault, fixturePlan.sibling)) {
        throw new InfraError("不是本轮唯一受审的创建步骤");
      }
      const handle = await openP(file, "wx", 0o600);
      try {
        await handle.writeFile(sample.content, "utf8");
        sampleStamp = stamp(await handle.stat({ bigint: true }));
      } finally {
        await handle.close();
      }
      await verify({ requireSample: true });
      return file;
    });
    const initialNotes = fixturePlan.config.harness || reviewedRead
      ? await Promise.all(fixturePlan.files.map(name => noteStamp(name))) : null;
    let logIdentity = null;
    // 没有文件判据的界面场景，最后一帧可先于响应写盘。只认已读到请求的这一轮，
    // 不以宽泛的“仍在追加”豁免已冻结的文本或任何文件判据。
    const visualOnly = reviewedRead && !reviewedRead.steps.some(step => step.expect?.some(expect => expect.file));
    let awaitingResponse = false;
    let verifiedPrefix;
    let completedTurns = 0;
    let checkedLog;
    let visit = "initial";
    async function verifyReadOnly({ requireSample = false, beforeFile = false, beforeTurn = 0,
      completed = beforeTurn > 0, closing = false, enteredSecondary = false } = {}) {
      const { id, file } = reviewedRead;
      if (!isDeepStrictEqual(scenario, original) || !isDeepStrictEqual(active, reviewedRead)) {
        throw new InfraError("只读场景在运行时已变");
      }
      const { inputs } = sessionPlan(id, file);
      const files = sampleStamp ? [...fixturePlan.files, fixturePlan.sibling] : fixturePlan.files;
      if (await realpath(vault) !== vault || !isDeepStrictEqual((await readdir(vault)).sort(), [...files].sort())) {
        throw new InfraError("合成笔记已变或含额外文件，保留现场");
      }
      if ((requireSample || (completed && fixturePlan.sibling)) && !sampleStamp) throw new InfraError("尚未创建受审样本");
      if (sampleStamp && (!isDeepStrictEqual(sampleStamp, await noteStamp(fixturePlan.sibling)) ||
          await deps.readFile(path.join(vault, fixturePlan.sibling), "utf8") !== sample.content)) {
        throw new InfraError("围栏样本身份或内容已变，保留现场");
      }
      for (const [i, name] of fixturePlan.files.entries()) {
        if (!isDeepStrictEqual(initialNotes[i], await noteStamp(name)) ||
            scenarioFingerprint(path.join(vault, name)) !== inputs[name]) throw new InfraError("合成笔记已变，保留现场");
      }
      const cfg = path.join(env, "lumir", "config.json");
      const stat = await deps.lstat(cfg);
      if (!stat.isFile() || stat.nlink !== 1 || await realpath(cfg) !== cfg) throw new InfraError("隔离配置身份不符");
      const text = await deps.readFile(cfg, "utf8");
      let actual;
      try { actual = JSON.parse(text); } catch { throw new InfraError("只读场景的隔离配置不可读"); }
      const expected = { version: 1, last_vault: vault, editor: { mode: "md" }, ui: { language: "zh" } };
      // 只有在按下已复核的 B 行之后才允许写回 B；退出复核后一直锁定 A，防止迟到回写。
      if (fixturePlan.emptyPane === "return") {
        if (enteredSecondary) {
          if (visit !== "initial") throw new InfraError("不重复进入第二个合成库");
          visit = "visiting";
        }
        if (closing || completed) visit = "returned";
        if (visit === "visiting" && actual?.last_vault === secondVault) expected.last_vault = secondVault;
      }
      if (fixturePlan.config.theme) expected.ui.theme = fixturePlan.config.theme;
      if (fixturePlan.revealOnly || fixturePlan.emptyPane === "return") expected.harness = { web_access: { enabled: false } };
      if (!fixturePlan.observeOnly || fixturePlan.effortOnly || fixturePlan.emptyPane === "toggle") {
        const mock = { preset: "mock", fixture: fixturePlan.config.harness.fixture };
        expected.harness = { provider: "mock", providers: { mock }, web_access: { enabled: false } };
        if (fixturePlan.config.sessionNaming) expected.harness.session_naming = fixturePlan.config.sessionNaming;
      }
      if (!isDeepStrictEqual(actual, expected)) throw new InfraError("只读场景的资料库或离线配置已变");
      if ((fixturePlan.effortOnly || fixturePlan.emptyPane) && await readSessionLogIdentity(env)) {
        throw new InfraError("空面板出现未授权的对话留存");
      }
      if (fixturePlan.observeOnly) return;
      const current = await readSessionLogIdentity(env);
      if (logIdentity && !isDeepStrictEqual(current, logIdentity)) throw new InfraError("只读会话留存已被替换");
      logIdentity = current;
      // 有文件判据时首次核对即冻结。续问只在核准的下一次发送前开放追加，前缀仍不可变。
      if (beforeFile || completed || closing || verifiedPrefix || checkedLog !== undefined) {
        const content = current && await deps.readFile(current.file, "utf8");
        if (verifiedPrefix && !content?.startsWith(verifiedPrefix)) throw new InfraError("续问时前序留存已变");
        if (awaitingResponse && content !== checkedLog) {
          const mock = JSON.parse(await deps.readFile(fixturePlan.config.harness.fixture, "utf8"));
          checkedLog = acceptLastResponse(checkedLog, content, mock.responses.at(-1)?.text);
          awaitingResponse = false;
        }
        if (closing && awaitingResponse) throw new InfraError("空闲收尾时缺少已发请求的最终响应");
        if (checkedLog !== undefined && checkedLog !== content &&
            (fixturePlan.config.sessionNaming || !onlyFirstMockTitleAppended(checkedLog, content))) {
          throw new InfraError("判定后的会话留存已变");
        }
        if (beforeFile || completed) {
          if (current) verifyReadOrigin(content, current.file, vault);
          else if (completed && checkedLog === undefined) throw new InfraError("未确认本轮会话留存");
        }
        if (visualOnly && completed && checkedLog === undefined && content) {
          const round = beforeTurn || fixturePlan.sends;
          awaitingResponse = fixturePlan.stopAfter !== round && lastRecordedKind(content) === "llm_request";
        }
        if (beforeFile || completed || checkedLog !== undefined) checkedLog = content;
      }
    }
    const verifyUnchangedNote = async (editor, { sent = false, next = 0, sending = false, closing = false } = {}) => {
      // 没有逐轮文件断言的场景，在续问前同样冻结并验证前一轮。
      await verify({ completed: next > 0, closing });
      if (!sent && logIdentity) throw new InfraError("提问前已有会话留存，保留现场");
      if (next) {
        if (!sent || next !== completedTurns + 1 || next >= fixturePlan.sends || !checkedLog?.endsWith("\n")) {
          throw new InfraError("续问未确认前一轮留存");
        }
        const expected = ["session_open"];
        for (let turn = 1; turn <= next; turn++) {
          expected.push("llm_request", "llm_response");
          if (turn === fixturePlan.stopAfter) expected.push("turn_aborted");
        }
        let kinds;
        try {
          kinds = checkedLog.trimEnd().split("\n").map(line => JSON.parse(line).payload?.kind)
            .filter(kind => ["session_open", "llm_request", "llm_response", "turn_aborted"].includes(kind));
        } catch { throw new InfraError("续问前的留存不可读"); }
        if (!isDeepStrictEqual(kinds, expected)) throw new InfraError("续问前序完成或中断状态不符");
        if (sending) {
          verifiedPrefix = checkedLog;
          checkedLog = undefined;
          completedTurns++;
        }
      }
      // 仅比对仓内已审的原始合成正文，不从可能被替换的现场读取笔记内容。
      if (editor !== await deps.readFile(path.join(fixturesDir(), scenario.open), "utf8")) {
        throw new InfraError("正文不是初始合成笔记，保留现场");
      }
      if (!isDeepStrictEqual(initialNotes[0], await noteStamp())) throw new InfraError("合成笔记已变，保留现场");
    };
    const verify = async options => {
      await tokenTakeover.verify();
      if (registry) await registry.verifyRegistry(options);
      const owned = await deps.verifyStillOwned({
        tokenFile: deps.tokenFile,
        round: tokenTakeover.round,
        vault,
        vaultInode,
        appPath,
        bundleId,
        lstat: deps.lstat,
        readFile: deps.readFile,
        readBundleId: deps.readBundleId,
      });
      if (reviewedRead) {
        if (owned !== true) throw new InfraError("只读场景未证实本轮归属");
        await verifyReadOnly(options);
        // 只等不可变前缀后的这一条正常响应；任何其他变化立即抛错。不重试桌面操作。
        if (options?.beforeTurn && awaitingResponse) {
          await waitUntil(async () => {
            await verify();
            return !awaitingResponse;
          }, { timeoutMs: 400, everyMs: 25, label: "续问前的最终响应写入" });
        }
      }
      return owned;
    };
    if (reviewedRead) await verify();
    return await body({ appPath, bundleId, vault, env, results, verify,
      ...(createSample && { createSample }),
      ...(initialNotes && !fixturePlan.observeOnly && { verifyUnchangedNote }),
      ...(registry && { boundScenario: registry.bound }), ...(fixturePlan.pair && { secondVault }) });
  } finally {
    // 嵌套 try/finally：每一步失败都不阻断后续——env 还原失败仍还 token，token 还原失败仍释放锁。
    try {
      if (savedEnv) deps.restoreEnv(savedEnv);
    } finally {
      try {
        if (tokenTakeover) await tokenTakeover.restore();
      } finally {
        const released = deps.releaseLock();
        if (released === false) {
          throw new InfraError("跑批锁释放失败（release 返回 false，锁已被外部接管）：本轮读数作废");
        }
      }
    }
  }
}
