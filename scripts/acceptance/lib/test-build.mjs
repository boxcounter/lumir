// scripts/acceptance/lib/test-build.mjs —— 测试版固定身份：固定位置与构建指纹（change add-preflight-human-steps-jan01）。
// stage-test-build.mjs（拷入）、build-bundle.mjs（构建后写记录）与 app.mjs（启动前比对）共用这一份判据。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import path from "node:path";
import { InfraError, repoRoot } from "./util.mjs";

export const STAGE_REL = ".local/acceptance/test-build";
/** 固定位置里两种目标的入口名：打包测试版 `Lumir.app`，裸二进制开发版 `lumir`。 */
export const STAGED_APP = "Lumir.app";
export const STAGED_DEV = "lumir";
/**
 * 指纹记录按目标分文件：`<目标>.fingerprint.json`。构建产物旁（build-bundle 写）与固定位置里（stage 写）同一命名，
 * 所以 `Lumir.app.fingerprint.json` 与 `lumir.fingerprint.json` 互不覆盖——先拷 app 再拷 dev，app 仍能起。
 */
export const recordPathFor = (target) => `${target}.fingerprint.json`;
export const buildRecordPath = recordPathFor;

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

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

/** 逐项清单：普通文件记内容哈希，软链记指向（Frameworks 里的 Versions/Current 这类）。按路径排序，与枚举顺序无关。 */
function manifest(dir, base = dir, out = [], skip = () => false) {
  for (const ent of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, ent.name);
    const rel = path.relative(base, p);
    if (skip(rel)) continue;
    const st = lstatSync(p);
    if (st.isSymbolicLink()) out.push(`${rel}\tlink\t${readlinkSync(p)}`);
    else if (st.isDirectory()) manifest(p, base, out, skip);
    else if (st.isFile()) out.push(`${rel}\tfile\t${sha256(readFileSync(p))}`);
  }
  return out;
}

/**
 * 构建指纹。
 *   - .app：`Contents/` 下逐项清单（含 Info.plist、MacOS 下全部文件、Frameworks、Resources），
 *     只排除 `Contents/_CodeSignature`（ad-hoc 签名每次都变）。前端 dist 编译期嵌进主程序，主程序哈希已覆盖。
 *   - 裸二进制：只有它本身。
 * @returns {{ kind: "app" | "dev", executable: string, contents: string | null, fingerprint: string }}
 */
export function buildFingerprint(target) {
  const isApp = target.endsWith(".app");
  const exe = isApp ? path.join(target, "Contents", "MacOS", "lumir") : target;
  if (!existsSync(exe)) throw new InfraError(`找不到主程序：${exe}`);
  const executable = sha256(readFileSync(exe));
  let contents = null;
  if (isApp) {
    const lines = manifest(path.join(target, "Contents"), undefined, [], (rel) => rel === "_CodeSignature");
    contents = sha256(lines.join("\n"));
  }
  const fingerprint = sha256(`${executable}\n${contents ?? ""}`);
  return { kind: isApp ? "app" : "dev", executable, contents, fingerprint };
}

/**
 * 启动前比对：目标落在固定位置时，重算指纹与该目标自己的记录（`<目标>.fingerprint.json`）比对，
 * 不一致抛 InfraError（套件退出码 2）。目标不在固定位置返回 null（不在此闸管辖内）。
 * 传入 `.app` 内的路径（…/Lumir.app/Contents/MacOS/lumir）时按它所在的固定位置入口比对。
 */
export function assertStagedFingerprint(target, { stage: dest = stageRoot() } = {}) {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(dest + path.sep)) return null;
  const entry = path.join(dest, path.relative(dest, resolved).split(path.sep)[0]);
  const recordFile = recordPathFor(entry);
  const name = path.basename(recordFile);
  if (!existsSync(recordFile)) throw new InfraError(`固定位置缺 ${name}：先 node scripts/acceptance/stage-test-build.mjs 拷入`);
  let record;
  try {
    record = JSON.parse(readFileSync(recordFile, "utf8"));
  } catch {
    throw new InfraError(`${name} 读不懂：重新拷入`);
  }
  const actual = buildFingerprint(entry);
  if (actual.kind !== record.kind || actual.fingerprint !== record.fingerprint) {
    throw new InfraError(`测试版构建指纹与 ${name} 不一致（记录 ${String(record.fingerprint).slice(0, 12)}…，现算 ${actual.fingerprint.slice(0, 12)}…）：拒绝启动，重新拷入`);
  }
  return { target: entry, fingerprint: actual.fingerprint, commit: record.commit ?? null };
}
