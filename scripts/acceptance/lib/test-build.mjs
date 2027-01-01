// scripts/acceptance/lib/test-build.mjs —— 测试版固定身份：固定位置与构建指纹（change add-preflight-human-steps-jan01）。
// stage-test-build.mjs（拷入）、build-bundle.mjs（构建后写记录）与 app.mjs（启动前比对）共用这一份判据。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { InfraError, repoRoot } from "./util.mjs";

export const STAGE_REL = ".local/acceptance/test-build";
export const FINGERPRINT_FILE = "fingerprint.json";
/** build-bundle.mjs 在 .app 旁边写的指纹记录：<…/Lumir.app>.fingerprint.json。 */
export const buildRecordPath = (appPath) => `${appPath}.fingerprint.json`;

/** 固定位置：主仓的 .local/acceptance/test-build（worktree 里跑也落主仓，worktree 清掉后仍在）。 */
export function stageRoot(root = mainRepoRoot()) {
  return path.join(root, STAGE_REL);
}

/** 主仓根：git common dir 的父目录；不在 git 里时退回本仓根。 */
export function mainRepoRoot(root = repoRoot()) {
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
    return path.dirname(common);
  } catch {
    return root;
  }
}

function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function walk(dir, base = dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, base, out);
    else if (ent.isFile()) out.push(path.relative(base, p));
  }
  return out;
}

/**
 * 构建指纹。.app：主程序 + Resources 清单；裸二进制：只有主程序。
 * @returns {{ kind: "app" | "dev", executable: string, resources: string | null, fingerprint: string }}
 */
export function buildFingerprint(target) {
  const isApp = target.endsWith(".app");
  const exe = isApp ? path.join(target, "Contents", "MacOS", "lumir") : target;
  if (!existsSync(exe)) throw new InfraError(`找不到主程序：${exe}`);
  const executable = sha256File(exe);
  let resources = null;
  if (isApp) {
    const resDir = path.join(target, "Contents", "Resources");
    const lines = existsSync(resDir) ? walk(resDir).map((rel) => `${rel}\t${sha256File(path.join(resDir, rel))}`) : [];
    resources = createHash("sha256").update(lines.join("\n")).digest("hex");
  }
  const fingerprint = createHash("sha256").update(`${executable}\n${resources ?? ""}`).digest("hex");
  return { kind: isApp ? "app" : "dev", executable, resources, fingerprint };
}


/**
 * 启动前比对：目标落在固定位置时，重算指纹与 fingerprint.json 比对，不一致抛 InfraError（套件退出码 2）。
 * 目标不在固定位置返回 null（不是测试版固定身份的启动，不在此闸管辖内）。
 */
export function assertStagedFingerprint(target, { stage: dest = stageRoot() } = {}) {
  const resolved = path.resolve(target);
  const inside = resolved === dest || resolved.startsWith(dest + path.sep);
  if (!inside) return null;
  const recordFile = path.join(dest, FINGERPRINT_FILE);
  if (!existsSync(recordFile)) throw new InfraError(`固定位置缺 ${FINGERPRINT_FILE}：先 node scripts/acceptance/stage-test-build.mjs 拷入`);
  let record;
  try {
    record = JSON.parse(readFileSync(recordFile, "utf8"));
  } catch {
    throw new InfraError(`${recordFile} 读不懂：重新拷入`);
  }
  const actual = buildFingerprint(resolved);
  if (actual.kind !== record.kind || actual.fingerprint !== record.fingerprint) {
    throw new InfraError(`测试版构建指纹与 ${FINGERPRINT_FILE} 不一致（记录 ${String(record.fingerprint).slice(0, 12)}…，现算 ${actual.fingerprint.slice(0, 12)}…）：拒绝启动，重新拷入`);
  }
  return { target: resolved, fingerprint: actual.fingerprint, commit: record.commit ?? null };
}