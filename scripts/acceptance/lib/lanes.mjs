// 跑道调度的 IO 层：驱动身份、能力清单、台账的读写（纯判据在 delivery.mjs）。
// 清单与台账都放在 scripts/acceptance/capabilities/，随仓库提交；这里不写任何 harness 的名字，
// 文件名取自驱动自己报告的名字。

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { emptyLedger, foregroundOnlyManifest, manifestProblems } from "./delivery.mjs";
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

/**
 * 读台账。台账只对「同一驱动 + 工具版本」有效：读到的台账属于别的驱动或旧工具版本时，**整体作废**
 * 返回空台账，不把旧条目带进本次会话。否则本次任意一个场景对照后写回，会把文件头改成新版本、而
 * 其余旧版本的对照结论原样保留——它们从此被当成新版本的已对照结论，直接只跑后台（2026-12-30 实测：
 * DSH 0.4.0 → 0.4.1 后一次对照把 109 条旧结论整体改标成 0.4.1）。
 */
export function loadLedger(info, root = repoRoot()) {
  const file = ledgerPath(info.driver, root);
  if (!existsSync(file)) return emptyLedger(info);
  let ledger;
  try {
    ledger = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return emptyLedger(info);
  }
  if (ledger?.driver !== info.driver || ledger?.toolVersion !== info.toolVersion) return emptyLedger(info);
  return ledger;
}

export function saveLedger(ledger, root = repoRoot()) {
  mkdirSync(capabilitiesDir(root), { recursive: true });
  writeFileSync(ledgerPath(ledger.driver, root), `${JSON.stringify(ledger, null, 2)}\n`);
}

/** 场景文件指纹：文件一变，台账里的对照结论作废。 */
export function scenarioFingerprint(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16);
}
