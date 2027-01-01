#!/usr/bin/env node
// scripts/acceptance/stage-test-build.mjs —— 把 worktree 里构建的测试版拷到固定位置（change add-preflight-human-steps-jan01）。
//
// 为什么：应用访问授权按身份记——打包 .app 按包标识，裸二进制按完整路径。worktree 路径每次都是新的，
// 裸二进制从 worktree 直接起就是一个新身份，要重新批。拷到固定位置 `.local/acceptance/test-build/`
// 后身份不变，批一次即可。对 .app，授权本来就按包标识、与路径无关，这里的价值是「证据上知道跑的是哪份构建」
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
//   4 撤销旧位置的系统登记（lsregister -u）→ 拷入（ditto）→ 登记新位置（lsregister -f）；
//   5 写 fingerprint.json（来源、提交、指纹、拷入时间）。
// dev 档：拷 target/debug/lumir 到 <固定位置>/lumir 并写指纹。注意 dev 档的二进制不带 acceptance-bundle
// feature 才能在 .app 外启动（带了会以退出码 78 拒绝，见 README「实例 flavour」）。
//
// 指纹：sha256(主程序 Mach-O)；.app 另加 sha256(Contents/Resources 下文件的「相对路径 + 内容哈希」清单)。
// 不用签名：ad-hoc 签名每次都变。指纹只防「拷错了 / 之后被替换了」，不防恶意构建。
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ACCEPTANCE_BUNDLE_ID, productBundleId, readBundleId } from "./lib/app.mjs";
import { buildFingerprint, buildRecordPath, FINGERPRINT_FILE, stageRoot } from "./lib/test-build.mjs";
import { InfraError } from "./lib/util.mjs";

export { assertStagedFingerprint, buildFingerprint, buildRecordPath, FINGERPRINT_FILE, STAGE_REL, stageRoot } from "./lib/test-build.mjs";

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

/**
 * 执行拷入。成功返回 { staged, record, steps }；任何一步不合格抛 InfraError（此时没有写入固定位置）。
 * @param {{ from: string, kind?: "app" | "dev", app?: string, bin?: string, stage?: string, ops?: typeof systemOps }} o
 */
export function stage({ from, kind = "app", app, bin, stage: dest = stageRoot(), ops = systemOps }) {
  const steps = [];
  mkdirSync(dest, { recursive: true });
  if (kind === "app") {
    const src = app ?? path.join(from, "src-tauri", "target", "debug", "bundle", "macos", "Lumir.app");
    if (!existsSync(src)) throw new InfraError(`找不到打包产物：${src}（先 node scripts/acceptance/build-bundle.mjs）`);
    const bundleId = ops.readBundleId(src);
    const productId = ops.productBundleId();
    assertTestBuildBundleId(bundleId, productId);
    steps.push(`1 读产物 Info.plist：包标识 = ${bundleId}  符合`);
    steps.push(`2 不是产品标识 ${productId}  符合`);
    const fp = buildFingerprint(src);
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
    const dst = path.join(dest, "Lumir.app");
    if (existsSync(dst)) {
      ops.lsUnregister(dst);
      rmSync(dst, { recursive: true, force: true });
    }
    ops.lsUnregister(src);
    ops.copyApp(src, dst);
    const copied = buildFingerprint(dst);
    if (copied.fingerprint !== fp.fingerprint) throw new InfraError("拷入后指纹与源不一致，拷贝不完整");
    ops.lsRegister(dst);
    steps.push("4 撤销旧位置的系统登记，拷入 test-build/，登记新位置");
    const record = { kind: "app", from, commit: ops.commit(from), bundleId, ...fp, stagedAt: ops.now() };
    writeFileSync(path.join(dest, FINGERPRINT_FILE), JSON.stringify(record, null, 2) + "\n");
    steps.push("5 写 fingerprint.json（来源、提交、指纹）");
    return { staged: dst, record, steps };
  }
  if (kind === "dev") {
    const src = bin ?? path.join(from, "src-tauri", "target", "debug", "lumir");
    if (!existsSync(src) || !statSync(src).isFile()) throw new InfraError(`找不到开发版二进制：${src}`);
    const fp = buildFingerprint(src);
    steps.push("1 算开发版二进制指纹");
    const dst = path.join(dest, "lumir");
    copyFileSync(src, dst);
    chmodSync(dst, 0o755);
    if (buildFingerprint(dst).fingerprint !== fp.fingerprint) throw new InfraError("拷入后指纹与源不一致，拷贝不完整");
    steps.push("2 拷入 test-build/lumir（固定路径，按路径批一次）");
    const record = { kind: "dev", from, commit: ops.commit(from), ...fp, stagedAt: ops.now() };
    writeFileSync(path.join(dest, FINGERPRINT_FILE), JSON.stringify(record, null, 2) + "\n");
    steps.push("3 写 fingerprint.json（来源、提交、指纹）");
    return { staged: dst, record, steps };
  }
  throw new InfraError(`--kind 只能是 app 或 dev：${kind}`);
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