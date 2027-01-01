#!/usr/bin/env node
// scripts/acceptance/stage-test-build.mjs —— 把 worktree 里构建的测试版拷到固定位置（change add-preflight-human-steps-jan01）。
//
// 为什么：应用访问授权按程序身份记，身份怎么算由当前 harness 决定（见 docs/process/harness/ 下各 harness 的附录）。
// 按路径算身份的 harness 下，worktree 里的新构建每次都是新身份、要重新批；拷到固定位置
// `.local/acceptance/test-build/` 后路径不变，批一次即可。按包标识算的，这里的价值是「证据上知道跑的是哪份构建」
// 和「只放行验收标识」这道闸。
//
// 用法：
//   node scripts/acceptance/stage-test-build.mjs --from <worktree 根> [--kind app|dev]
//   （缺省 app：读 <from>/src-tauri/target/debug/bundle/macos/Lumir.app；dev：读 <from>/src-tauri/target/debug/lumir。
//    构建在别的 CARGO_TARGET_DIR 时用 --app <…/Lumir.app> 或 --bin <…/lumir> 直接指定产物。）
// 退出码：0 拷入成功；2 产物不合格或参数错误（不拷）。
//
// app 档五步：
//   1 读产物 Info.plist：包标识必须是 com.lumir.app.acceptance；2 且不是产品标识；
//   3 算构建指纹，与 build-bundle.mjs 写下的记录比对，不一致拒绝；
//   4 先拷进固定位置下的临时目录并校验指纹，通过后才撤销旧登记（lsregister -u）、替换（先校验、后替换，失败回滚）、登记新位置（lsregister -f）；
//   5 写 Lumir.app.fingerprint.json（来源、提交、指纹、拷入时间）。任一步不合格，固定位置原样不动。
// dev 档：同样先临时目录校验，再替换 <固定位置>/lumir 并写 lumir.fingerprint.json。两份记录互不覆盖。注意 dev 档的二进制不带 acceptance-bundle
// feature 才能在 .app 外启动（带了会以退出码 78 拒绝，见 README「实例 flavour」）。
//
// 指纹：sha256(主程序)；.app 另加 sha256(Contents/ 下逐项清单：Info.plist、MacOS 全部文件、Frameworks、Resources；
// 只排除 _CodeSignature)。
// 不用签名：ad-hoc 签名每次都变。指纹只防「拷错了 / 之后被替换了」，不防恶意构建。
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ACCEPTANCE_BUNDLE_ID, productBundleId, readBundleId } from "./lib/app.mjs";
import { buildFingerprint, buildRecordPath, recordPathFor, STAGED_APP, STAGED_DEV, stageRoot } from "./lib/test-build.mjs";
import { InfraError } from "./lib/util.mjs";

export { assertStagedFingerprint, buildFingerprint, buildRecordPath, recordPathFor, STAGE_REL, STAGED_APP, STAGED_DEV, stageRoot } from "./lib/test-build.mjs";

const LSREGISTER =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

/** 包标识闸：必须是验收标识，且不是产品标识（产品标识与验收标识撞上也拒绝）。 */
export function assertTestBuildBundleId(bundleId, productId) {
  if (bundleId === productId) throw new InfraError(`产物包标识是产品标识 ${productId}，不得作为测试版拷入`);
  if (bundleId !== ACCEPTANCE_BUNDLE_ID) {
    throw new InfraError(`产物包标识是 ${bundleId}，不是验收标识 ${ACCEPTANCE_BUNDLE_ID}：测试版只用固定标识（不用随机后缀）`);
  }
}

function gitCommit(from) {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: from, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

/** 默认的系统操作（测试注入假的）。 */
export const systemOps = {
  readBundleId: (appPath) => readBundleId(appPath),
  productBundleId: () => productBundleId(),
  copyApp: (src, dst) => execFileSync("/usr/bin/ditto", [src, dst]),
  lsUnregister: (appPath) => { try { execFileSync(LSREGISTER, ["-u", appPath], { stdio: "ignore" }); } catch {} },
  lsRegister: (appPath) => execFileSync(LSREGISTER, ["-f", appPath], { stdio: "ignore" }),
  commit: gitCommit,
  now: () => new Date().toISOString(),
};

/** 把 tmp 换到 dst（先校验、后替换，失败回滚）：旧的先改名挪开，新的 rename 进位置，成功后删旧的；rename 失败就把旧的放回去。 */
function swapIn(tmp, dst) {
  const old = `${dst}.old-${process.pid}-${Date.now()}`;
  const had = existsSync(dst);
  if (had) renameSync(dst, old);
  try {
    renameSync(tmp, dst);
  } catch (e) {
    if (had) renameSync(old, dst);
    throw e;
  }
  if (had) rmSync(old, { recursive: true, force: true });
}

/**
 * 执行拷入：先在固定位置下的临时目录里拷好、校验指纹，全部通过后才替换目标与它的记录（先校验、后替换，失败回滚）。
 * 任何一步不合格抛 InfraError，此时固定位置里原有的目标与记录原样不动（临时目录随之删除）。
 * app 与 dev 各写各的记录（`Lumir.app.fingerprint.json` / `lumir.fingerprint.json`），互不覆盖。
 * @param {{ from: string, kind?: "app" | "dev", app?: string, bin?: string, stage?: string, ops?: typeof systemOps }} o
 */
export function stage({ from, kind = "app", app, bin, stage: dest = stageRoot(), ops = systemOps }) {
  if (kind !== "app" && kind !== "dev") throw new InfraError(`--kind 只能是 app 或 dev：${kind}`);
  const steps = [];
  let src;
  let bundleId;
  let fp;
  if (kind === "app") {
    src = app ?? path.join(from, "src-tauri", "target", "debug", "bundle", "macos", STAGED_APP);
    if (!existsSync(src)) throw new InfraError(`找不到打包产物：${src}（先 node scripts/acceptance/build-bundle.mjs）`);
    bundleId = ops.readBundleId(src);
    const productId = ops.productBundleId();
    assertTestBuildBundleId(bundleId, productId);
    steps.push(`1 读产物 Info.plist：包标识 = ${bundleId}  符合`);
    steps.push(`2 不是产品标识 ${productId}  符合`);
    fp = buildFingerprint(src);
    const recordFile = buildRecordPath(src);
    if (!existsSync(recordFile)) throw new InfraError(`缺构建指纹记录 ${recordFile}：这份产物不是 build-bundle.mjs 构建的，或构建没跑完`);
    let built;
    try {
      built = JSON.parse(readFileSync(recordFile, "utf8"));
    } catch {
      throw new InfraError(`构建指纹记录读不懂：${recordFile}`);
    }
    if (built.fingerprint !== fp.fingerprint) {
      throw new InfraError(`构建指纹不一致：记录 ${String(built.fingerprint).slice(0, 12)}…，现算 ${fp.fingerprint.slice(0, 12)}…（产物在构建后被改过或拷错了）`);
    }
    steps.push("3 算构建指纹，与 build-bundle 写下的记录比对  一致");
  } else {
    src = bin ?? path.join(from, "src-tauri", "target", "debug", STAGED_DEV);
    if (!existsSync(src) || !statSync(src).isFile()) throw new InfraError(`找不到开发版二进制：${src}`);
    fp = buildFingerprint(src);
    steps.push("1 算开发版二进制指纹");
  }

  mkdirSync(dest, { recursive: true });
  const name = kind === "app" ? STAGED_APP : STAGED_DEV;
  const dst = path.join(dest, name);
  const tmpDir = mkdtempSync(path.join(dest, `.staging-${name}-`));
  const tmp = path.join(tmpDir, name);
  try {
    if (kind === "app") ops.copyApp(src, tmp);
    else {
      copyFileSync(src, tmp);
      chmodSync(tmp, 0o755);
    }
    if (buildFingerprint(tmp).fingerprint !== fp.fingerprint) throw new InfraError("拷入后指纹与源不一致，拷贝不完整；固定位置未改动");
    const record = { kind, from, commit: ops.commit(from), ...(bundleId ? { bundleId } : {}), ...fp, stagedAt: ops.now() };
    const tmpRecord = path.join(tmpDir, "record.json");
    writeFileSync(tmpRecord, JSON.stringify(record, null, 2) + "\n");
    // 校验全部通过，才动固定位置。
    if (kind === "app") {
      if (existsSync(dst)) ops.lsUnregister(dst);
      ops.lsUnregister(src);
    }
    swapIn(tmp, dst);
    renameSync(tmpRecord, recordPathFor(dst));
    if (kind === "app") {
      ops.lsRegister(dst);
      steps.push("4 校验通过后撤销旧位置的系统登记，替换 test-build/Lumir.app，登记新位置");
      steps.push(`5 写 ${path.basename(recordPathFor(dst))}（来源、提交、指纹）`);
    } else {
      steps.push("2 校验通过后替换 test-build/lumir（固定路径，按路径批一次）");
      steps.push(`3 写 ${path.basename(recordPathFor(dst))}（来源、提交、指纹）`);
    }
    return { staged: dst, record, steps };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function parseArgs(argv) {
  const o = { kind: "app" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (["--from", "--kind", "--app", "--bin"].includes(a)) {
      if (!v || v.startsWith("--")) return { error: `${a} 后面要跟值` };
      o[a.slice(2)] = v;
      i++;
    } else return { error: `不认识的参数：${a}` };
  }
  if (!o.from) return { error: "缺 --from <worktree 根>" };
  if (!["app", "dev"].includes(o.kind)) return { error: `--kind 只能是 app 或 dev：${o.kind}` };
  return { ...o, from: path.resolve(o.from), app: o.app && path.resolve(o.app), bin: o.bin && path.resolve(o.bin) };
}

function main(argv) {
  const o = parseArgs(argv);
  if (o.error) {
    console.error(`stage-test-build: 参数错误：${o.error}`);
    return 2;
  }
  try {
    const r = stage(o);
    for (const s of r.steps) console.log(`  ${s}`);
    const env = o.kind === "app" ? "LUMIR_ACCEPTANCE_BUNDLE" : "（dev 档按固定路径起）";
    console.log(`STAGE PASS  → 之后 ${env}=${r.staged}`);
    return 0;
  } catch (e) {
    console.log(`STAGE FAIL  ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));