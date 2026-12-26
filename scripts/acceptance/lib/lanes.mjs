// 跑道调度的 IO 层：驱动身份、能力清单、台账的读写（纯判据在 delivery.mjs）。
// 清单与台账都放在 scripts/acceptance/capabilities/，随仓库提交；这里不写任何 harness 的名字，
// 文件名取自驱动自己报告的名字。

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { emptyLedger, foregroundOnlyManifest, ledgerState, manifestProblems } from "./delivery.mjs";
import { repoRoot } from "./util.mjs";

export const LANES = Object.freeze(["background", "foreground", "all"]);
export const DEFAULT_LANE = "all";

export function capabilitiesDir(root = repoRoot()) {
  return path.join(root, "scripts", "acceptance", "capabilities");
}

/** `--lane <值>` 解析：缺省 all；非法值返回 problems（调用方退出码 2）。 */
export function parseLaneArgs(args) {
  const idx = args.indexOf("--lane");
  if (idx < 0) return { lane: DEFAULT_LANE, problems: [], rest: args };
  const value = args[idx + 1];
  const rest = args.filter((_, i) => i !== idx && i !== idx + 1);
  if (!LANES.includes(value)) {
    return { lane: DEFAULT_LANE, problems: [`--lane 取 ${LANES.join(" / ")} 之一，实际 ${JSON.stringify(value ?? null)}`], rest };
  }
  return { lane: value, problems: [], rest };
}

/**
 * 驱动身份：执行 `<命令> info`（一行 JSON：{driver, toolVersion, surfaces?, noSurfaceReasons?}）。
 * 命令不支持 / 超时 / 输出不合法 ⇒ null（视为无清单，全部仅前台）。不抛错。
 */
export function readDriverInfo(bin, { run = execFileSync } = {}) {
  if (!bin) return null;
  try {
    const out = run(bin, ["info"], { encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "ignore"] });
    const info = JSON.parse(String(out).trim().split("\n").pop());
    if (typeof info?.driver === "string" && info.driver && typeof info?.toolVersion === "string" && info.toolVersion) {
      // surfaces / noSurfaceReasons 由驱动上报（探针据此判哪些能力类根本没有投递面）；缺省 = 驱动没报。
      const out = { driver: info.driver, toolVersion: info.toolVersion };
      if (Array.isArray(info.surfaces)) out.surfaces = info.surfaces.filter((s) => typeof s === "string");
      if (info.noSurfaceReasons && typeof info.noSurfaceReasons === "object") out.noSurfaceReasons = info.noSurfaceReasons;
      return out;
    }
  } catch {
    /* 不支持 info 的驱动：无清单 */
  }
  return null;
}

export function manifestPath(driver, root = repoRoot()) {
  return path.join(capabilitiesDir(root), `${driver}.json`);
}

export function ledgerPath(driver, root = repoRoot()) {
  return path.join(capabilitiesDir(root), `${driver}.lane-ledger.json`);
}

/** 读清单：不存在 ⇒ 全部仅前台；存在但形态不合法 ⇒ 抛错（坏清单不能静默当没有）。 */
export function loadManifest(driver, root = repoRoot()) {
  if (!driver) return foregroundOnlyManifest(null);
  const file = manifestPath(driver, root);
  if (!existsSync(file)) return foregroundOnlyManifest(driver);
  const m = JSON.parse(readFileSync(file, "utf8"));
  const problems = manifestProblems(m);
  if (problems.length) throw new Error(`能力清单 ${file} 不合法：${problems.join("；")}`);
  return m;
}

export function writeManifest(manifest, root = repoRoot()) {
  const problems = manifestProblems(manifest);
  if (problems.length) throw new Error(`拒绝写入不合法的清单：${problems.join("；")}`);
  mkdirSync(capabilitiesDir(root), { recursive: true });
  writeFileSync(manifestPath(manifest.driver, root), `${JSON.stringify(manifest, null, 2)}\n`);
}

export function loadLedger(info, root = repoRoot()) {
  const file = ledgerPath(info.driver, root);
  if (!existsSync(file)) return emptyLedger(info);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return emptyLedger(info);
  }
}

export function saveLedger(ledger, root = repoRoot()) {
  mkdirSync(capabilitiesDir(root), { recursive: true });
  writeFileSync(ledgerPath(ledger.driver, root), `${JSON.stringify(ledger, null, 2)}\n`);
}

/** 仅用于列举和接手诊断，绝不传入调度。对照一致不等于两次都通过，也不能证明外来实例在场。 */
export function priorComparisonNote(scenarioId, fingerprint, root = repoRoot()) {
  const notes = [];
  let files;
  try {
    files = readdirSync(capabilitiesDir(root), { withFileTypes: true });
  } catch {
    return "历史对照：无可核对的台账；不授予本次资格";
  }
  for (const file of files) {
    const driver = /^([A-Za-z0-9_-]+)[.]lane-ledger[.]json$/.exec(file.name)?.[1];
    if (!driver || !file.isFile()) continue;
    const history = loadLedger({ driver }, root);
    const version = history?.toolVersion;
    const row = history?.scenarios?.[scenarioId];
    if (history?.schema !== 1 || history.driver !== driver || typeof version !== "string" ||
        !/^[a-zA-Z0-9._+-]{1,80}$/.test(version) || !["same", "differs"].includes(row?.verdict)) continue;
    const state = ledgerState(history, { driver, toolVersion: version, scenarioId, fingerprint });
    if (state === "unverified") continue;
    notes.push(`${driver}@${version} 前后台${state === "verified" ? "一致" : "不一致"}`);
  }
  return `历史对照：${notes.sort().join("、") || "无可核对的同指纹记录"}；不授予本次资格`;
}

/** 场景文件指纹：文件一变，台账里的对照结论作废。 */
export function scenarioFingerprint(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16);
}
