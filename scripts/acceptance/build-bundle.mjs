#!/usr/bin/env node
// scripts/acceptance/build-bundle.mjs —— 构建验收专用打包实例（M622）。
//
// 为什么需要专用构建：通知点击由 usernoted / LaunchServices 按 **bundle id** 解析落点。验收副本
// 若与产品同 id（com.lumir.app），点击会被解析到安装版 /Applications/Lumir.app，本进程的
// on_action 收不到（M619 真机实证，README「实例 flavour」）。因此构建期用 `tauri build --config`
// 把 identifier 覆盖成 ACCEPTANCE_BUNDLE_ID——`src-tauri/tauri.conf.json` 本体一字不动。
//
// 三步：
//   1. `pnpm tauri build --debug --bundles app --features acceptance-bundle,acceptance-tap-probe --config '{"identifier":"com.lumir.app.acceptance"}'`
//      （`acceptance-tap-probe` = 「模拟 tap」探针，change add-acceptance-tap-probe-dec23；生产构建不带它）
//      （beforeBuildCommand 会先跑 `pnpm build`，不必手动构建前端）；
//   2. ad-hoc 签名（M608 / M612：只有 linker-signed 的 debug bundle 会被 UN 通知授权直接拒，
//      启动日志 `通知权限被拒绝`、横幅根本不出现）；
//   3. 回读产物 Info.plist 校验 bundle id（漏了 --config 的构建在这里就红，不留给套件预检）。
//
// 用法：
//   node scripts/acceptance/build-bundle.mjs
//   node scripts/acceptance/build-bundle.mjs --session   （会话内接口专用测试包，见下）
//
// **会话专用包（--session，change add-session-acceptance-dec25，opt-in）**：为当前会话内接口构建
// 专用测试包。要求显式 `CARGO_TARGET_DIR`（新建空目录，不复用共享 warm target）与
// `LUMIR_ACCEPTANCE_BUNDLE_ID`（匹配 `com.lumir.app.acceptance.session-<6..32 位小写字母数字>`）。
// 与默认路径的差异只在三处，其余（独立身份、真实主程序、隔离 feature、整包 ad-hoc 签名与校验）一致：
//   1. `--config` 改为**完整读取原始配置**，仅在 `app.windows[0].focus=false` 上覆盖（首启不抢焦点）；
//   2. 签名前向 Info.plist 注入 `LSEnvironment.LUMIR_ACCEPTANCE_NO_STARTUP_FOCUS=1`（产品侧据此跳过
//      启动 set_focus，与套件后台跑道同一变量名；签名把注入后的 Info.plist 一起钉进签名）；
//   3. **不登记 LaunchServices**（经会话直接拉起，不参与通知点击路由）。
// 不带 --session 时行为一字不变。
//
// **通知身份隔离（M752，opt-in）**：设 `LUMIR_ACCEPTANCE_BUNDLE_ID=<独立 id>` 时用该 id 构建。
// 用途是「手工验证/人肉点击」这类「同机可能同时存在多份同 id 副本」的场合——同 bundle id 的两份
// 副本会让点击被另一份接走（M619/M622 的路由问题）。**默认不设该变量，产物 id 仍是
// com.lumir.app.acceptance，套件行为一字不变。** 该 id 必须是**固定值**：换 id 等于换一个通知
// 授权身份，系统要重新授权一次（由 Alex 人工允许），因此不要每次运行都改。
// 注意 `.app` 产物路径不随 id 变化（同一份 Lumir.app 被覆盖）——用隔离 id 跑完手工验证后，
// 要跑套件（170/171/213）请用默认 id 重建。
//
// 产物：<CARGO_TARGET_DIR | src-tauri/target>/debug/bundle/macos/<productName>.app
// 之后按 README「实例 flavour」用 LUMIR_ACCEPTANCE_BUNDLE 指向它跑 170 / 171 / 213。
//
// **配置隔离（change fix-acceptance-bundle-main-binary-dec20，fail-closed）**：构建带
// `--features acceptance-bundle`，验收二进制的 `main()` 在任何 Lumir 代码运行之前读固定路径 token
// （`/tmp/lumir-acceptance-isolate`，套件每次拉起前写入本次 run 的 `env/`），校验 bundle id 与布局后
// 设 `XDG_CONFIG_HOME` 与 `HOME`；不成立即退出码 78，绝不回落真实配置（判据在
// `src-tauri/src/acceptance_isolation.rs`）。主程序因此就是真二进制——此前的 shell 包装 + `lumir-bin`
// 让「申请通知权限的进程」不是 bundle 主程序，app 退出后点通知 usernoted 报
// `Failed to find appropriate application to launch`，拉不起副本（2026-12-20 真机现场），已整体删除。
// 构建期把本次 bundle id 以 `LUMIR_ACCEPTANCE_BUNDLE_ID` 传给 cargo（`option_env!`），二进制只认这个 id。
//
// **首次授权是人肉 checkpoint**：新 bundle id 在系统里的通知权限是空的，第一次启动请求授权时
// 需要有人（Alex）在系统设置 > 通知里给验收副本打开权限，否则含通知的场景必红。详见 README。
//
// 这是重 cargo 构建：按 tower 纪律先持 /tmp/lumir-cargo-build.lock（`mkdir` 判持有，退出码 0 =
// 持有），跑完释放；跨 worktree 共享主仓 target 见 REVIEW.md「并行 worktree 的 target 纪律」。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  ACCEPTANCE_BUNDLE_ID,
  assertAcceptanceBundleIdentity,
  assertBundleExecutable,
  productBundleId,
  readBundleId,
} from "./lib/app.mjs";
import { NO_STARTUP_FOCUS_ENV } from "./lib/delivery.mjs";
import { log, repoRoot } from "./lib/util.mjs";

function run(cmd, args, env = process.env) {
  log(`$ ${cmd} ${args.map((a) => (a.includes(" ") ? JSON.stringify(a) : a)).join(" ")}`);
  execFileSync(cmd, args, { cwd: repoRoot(), stdio: "inherit", env });
}

function fail(message) {
  log(`构建失败：${message}`);
  process.exit(1);
}

/** LaunchServices 登记工具（系统自带，路径固定）。 */
export const LSREGISTER =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

/**
 * 签名后把产物登记进 LaunchServices（`lsregister -f <app>`）。
 *
 * app 在场时点通知由进程内 delegate 接住，不经 LaunchServices；**app 退出后**点通知，usernoted
 * 要按 bundle id 找能拉起的 app。tauri 构建的 `.app` 不会自动登记——2026-12-20 真机现场：
 * usernoted 收到点击后报 `Failed to find appropriate application to launch for
 * com.lumir.app.acceptance`，`lsregister -dump` 里该 id 记录数为 0，零 `cron_click`、无新进程；
 * 手动 `lsregister -f` 后记录数为 4。`-f` 强制重登记：重建后签名 / 内容变了也按当前产物记账。
 */
export function registerCommand(appPath) {
  return [LSREGISTER, ["-f", appPath]];
}

/**
 * tauri 构建命令（参数数组）。`--features acceptance-bundle` 让二进制带上隔离入口；漏了它产物
 * 被系统拉起时会读写真实配置——装后自检（`assertBuiltBundle`）按「含隔离入口标记」判红。
  * `acceptance-tap-probe`（change add-acceptance-tap-probe-dec23）让二进制带上「模拟 tap」探针：
  * 套件的 `do: simulateNotificationTap` 靠它把模拟响应送进与真实 tap 同一条链路。漏了它本步不判红
  * （产物形状判据只认隔离入口），但用到模拟 tap 的场景会在等回执时判 INVALID——探针缺席是环境项。
 */
export function buildCommand(bundleId, { config } = {}) {
  const confOverride = config ?? { identifier: bundleId };
  return [
    "pnpm",
    [
      "tauri",
      "build",
      "--debug",
      "--bundles",
      "app",
      "--features",
      "acceptance-bundle,acceptance-tap-probe",
      "--config",
      JSON.stringify(confOverride),
    ],
  ];
}

/**
 * 会话专用包（--session）的 `--config` 覆盖：**完整读取原始配置**，只在两处改——identifier 换成会话
 * bundle id、`app.windows[0].focus = false`（首启不抢焦点）。全文覆盖（而不是 `{identifier}` 或局部
 * `app.windows` 覆盖）保证 build / bundle / security / 窗口几何等其余键逐字保留，不因 Tauri 深合并
 * 丢失任何一档。纯函数，不改入参对象。
 */
export function sessionConfig(original, bundleId) {
  const windows = Array.isArray(original?.app?.windows) ? original.app.windows : [];
  const patched = windows.map((w, i) => (i === 0 ? { ...w, focus: false } : w));
  return { ...original, identifier: bundleId, app: { ...(original?.app ?? {}), windows: patched } };
}

/** 会话专用包的 bundle id 形态：`com.lumir.app.acceptance.session-<6..32 位小写字母数字>`。 */
export const SESSION_BUNDLE_ID_RE = /^com\.lumir\.app\.acceptance\.session-[a-z0-9]{6,32}$/;

/** `--session` 的 LUMIR_ACCEPTANCE_BUNDLE_ID 校验（fail-closed）：形态不符即抛，不改产品 id 或别的 id。 */
export function assertSessionBundleId(bundleId) {
  if (!SESSION_BUNDLE_ID_RE.test(bundleId)) {
    throw new Error(
      `--session 需要 LUMIR_ACCEPTANCE_BUNDLE_ID 匹配 ${SESSION_BUNDLE_ID_RE}（会话专用独立 id），收到 ${JSON.stringify(bundleId)}`,
    );
  }
  return bundleId;
}

/**
 * `--session` 的输入校验（纯函数，不建目录）：bundle id 显式且匹配会话形态、CARGO_TARGET_DIR 显式。
 * 返回 `{ bundleId, targetDir }`（targetDir 为 resolve 后的绝对路径，不创建）。
 */
export function sessionInputs(env) {
  const bundleId = (env.LUMIR_ACCEPTANCE_BUNDLE_ID ?? "").trim();
  if (bundleId === "") {
    throw new Error("--session 需要显式 LUMIR_ACCEPTANCE_BUNDLE_ID（匹配 session 形态的独立 id）");
  }
  assertSessionBundleId(bundleId);
  if (!env.CARGO_TARGET_DIR) {
    throw new Error("--session 需要显式 CARGO_TARGET_DIR（新建空目录，不复用共享 warm target）");
  }
  return { bundleId, targetDir: path.resolve(env.CARGO_TARGET_DIR) };
}

/**
 * `--session` 的 CARGO_TARGET_DIR 校验：必须是**显式**且**空**的目录（不复用共享 warm target，
 * 会话专用构建独自占一份空 target，避开跨 worktree 的 cargo 锁）。目录不存在则创建；已有条目即抛。
 */
export function assertEmptyTargetDir(dir) {
  mkdirSync(dir, { recursive: true });
  const entries = readdirSync(dir);
  if (entries.length > 0) {
    throw new Error(`--session 的 CARGO_TARGET_DIR 必须是空目录，${dir} 里已有 ${entries.length} 个条目`);
  }
  return dir;
}

/**
 * 验收副本的签名命令（整包 ad-hoc）。主程序就是真二进制，整包签名的 Identifier 即 Info.plist 的
 * bundle id，不必再给内层单独钉身份（旧包装时代给 `lumir-bin` 钉 `--identifier` 那一步已删）。
 * M608 / M612：只有 linker-signed 的 debug bundle 会被 UN 通知授权直接拒，签名不能省。
 */
export function signCommands({ appPath }) {
  return [["--force", "--sign", "-", appPath]];
}

/** PlistBuddy（系统自带，路径固定）。 */
export const PLIST_BUDDY = "/usr/libexec/PlistBuddy";

/**
 * 在 `.app` 的 Info.plist 里注入 LSEnvironment（会话专用包**签名前**执行，`exec` 可注入，自测用）。
 * 幂等：先删后加——删除在键不存在时失败（PlistBuddy 对缺失键报错），容忍之；随后 Add dict + 逐项 Add。
 * LSEnvironment 是 LaunchServices 拉起时注入的环境变量：会话专用包经 `open` 启动时由此拿到
 * LUMIR_ACCEPTANCE_NO_STARTUP_FOCUS=1（与套件后台跑道 env 同一变量名），产品侧据此跳过启动 set_focus。
 */
export function setLsEnvironment({ appPath, vars, exec = execFileSync }) {
  const plist = path.join(appPath, "Contents", "Info.plist");
  try {
    exec(PLIST_BUDDY, ["-c", "Delete :LSEnvironment", plist]);
  } catch {
    // 键不存在：忽略，随后的 Add dict 会新建。
  }
  exec(PLIST_BUDDY, ["-c", "Add :LSEnvironment dict", plist]);
  for (const [key, value] of Object.entries(vars)) {
    exec(PLIST_BUDDY, ["-c", `Add :LSEnvironment:${key} string ${value}`, plist]);
  }
  return plist;
}

/** `codesign -dv` 输出（stderr）里的 Identifier。 */
export function parseCodesignIdentifier(text) {
  return /^Identifier=(.+)$/m.exec(text ?? "")?.[1]?.trim() ?? null;
}

/** `codesign -dv` 输出里 Info.plist 是否已绑定（`Info.plist entries=N`，未绑定时是 `Info.plist=not bound`）。 */
export function codesignBindsInfoPlist(text) {
  return /^Info\.plist entries=\d+/m.test(text ?? "");
}

/**
 * 构建产物形状（K4）：主程序是带隔离入口的 Mach-O、无 `lumir-bin`（`assertBundleExecutable`，与拉起
 * 前置门共用一份判据），`codesign -dv` 读到 `Identifier=<本次 bundle id>` 且 Info.plist 已绑定。
 * `exec` / `codesign` 可注入（自测用）。
 */
export function assertBuiltBundle({ appPath, bundleId, exec, codesign = codesignDisplay }) {
  const shape = assertBundleExecutable(exec ? { appPath, exec } : { appPath });
  const info = codesign(appPath);
  const identifier = parseCodesignIdentifier(info);
  if (identifier !== bundleId) {
    throw new Error(`codesign Identifier 是 ${identifier ?? "(读不到)"}，期望 ${bundleId}（${appPath}）`);
  }
  if (!codesignBindsInfoPlist(info)) throw new Error(`签名没有绑定 Info.plist（${appPath}）`);
  return { ...shape, identifier };
}

function codesignDisplay(appPath) {
  const r = spawnSync("codesign", ["-dv", appPath], { encoding: "utf8" });
  return `${r.stdout ?? ""}${r.stderr ?? ""}`;
}

/**
 * 主流程（构建 → [会话注入 LSEnvironment] → 签名 → 登记[仅默认路径] → 身份与产物形状自检）。
 *
 * 只在文件被 node 直接执行时跑（见文件末尾的守卫）：自测 import 本模块只取命令与判据，
 * 不能顺带触发一次 cargo 构建。
 */
function main() {
  const root = repoRoot();
  const session = process.argv.includes("--session");
  // 通知身份隔离（M752，opt-in）：默认用验收 id；设了 LUMIR_ACCEPTANCE_BUNDLE_ID 就用它。
  const overrideBundleId = (process.env.LUMIR_ACCEPTANCE_BUNDLE_ID ?? "").trim();
  const bundleId = overrideBundleId === "" ? ACCEPTANCE_BUNDLE_ID : overrideBundleId;
  const confPath = path.join(root, "src-tauri", "tauri.conf.json");
  const conf = JSON.parse(readFileSync(confPath, "utf8"));
  const productName = conf.productName;
  if (!productName) fail(`${confPath} 缺 productName，无法定位 .app 产物`);
  if (session) {
    // 会话专用包（--session）：输入先校验——bundle id 显式且匹配会话形态、CARGO_TARGET_DIR 显式。
    try {
      sessionInputs(process.env);
    } catch (e) {
      fail(e.message);
    }
  } else if (overrideBundleId !== "") {
    if (overrideBundleId === conf.identifier) {
      fail(
        `LUMIR_ACCEPTANCE_BUNDLE_ID 不得等于产品 id（${conf.identifier}）：` +
          "点击会按该 id 被 LaunchServices 解析到安装版（M619 的根因）",
      );
    }
    if (/\s/.test(overrideBundleId) || !/^[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z0-9.-]+$/.test(overrideBundleId)) {
      fail(`LUMIR_ACCEPTANCE_BUNDLE_ID 形状非法：${JSON.stringify(overrideBundleId)}（要 reverse-DNS 形态、不含空白）`);
    }
  }

  if (!existsSync(path.join(root, "node_modules", ".bin", "tauri"))) {
    fail(`worktree 缺 node_modules（${path.join(root, "node_modules")}）：先 pnpm install --frozen-lockfile`);
  }

  // 产物路径与 tauri CLI 同一口径：CARGO_TARGET_DIR 在场时落在它下面（worktree 常把它指向主仓
  // 的 warm target 以省掉一次全量构建），否则是 `src-tauri/target`。
  const targetDir = process.env.CARGO_TARGET_DIR
    ? path.resolve(process.env.CARGO_TARGET_DIR)
    : path.join(root, "src-tauri", "target");
  if (session) {
    // 会话专用包：目标目录必须是**空**目录（新建或已空），不复用共享 warm target。
    try {
      assertEmptyTargetDir(targetDir);
    } catch (e) {
      fail(e.message);
    }
  }
  const appPath = path.join(targetDir, "debug", "bundle", "macos", `${productName}.app`);
  // .app 内的可执行文件名是 Cargo 包名（src-tauri/Cargo.toml 的 `name = "lumir"`），不是
  // productName 的小写——LUMIR_ACCEPTANCE_BUNDLE 的既有用法（README / 历史场景）都按它写。
  const binaryPath = path.join(appPath, "Contents", "MacOS", "lumir");

  try {
    const [buildBin, buildArgs] = session
      ? buildCommand(bundleId, { config: sessionConfig(conf, bundleId) })
      : buildCommand(bundleId);
    // 二进制只认构建期写定的 id（src-tauri/src/acceptance_isolation.rs 的 option_env!）。
    // 会话专用包额外把 CARGO_TARGET_DIR 钉成校验过的绝对路径（默认路径逐字继承 process.env）。
    const buildEnv = session
      ? { ...process.env, LUMIR_ACCEPTANCE_BUNDLE_ID: bundleId, CARGO_TARGET_DIR: targetDir }
      : { ...process.env, LUMIR_ACCEPTANCE_BUNDLE_ID: bundleId };
    run(buildBin, buildArgs, buildEnv);
    if (session) {
      // 签名前注入 LSEnvironment：签名才会把注入后的 Info.plist 一起钉进签名（见 setLsEnvironment）。
      setLsEnvironment({ appPath, vars: { [NO_STARTUP_FOCUS_ENV]: "1" } });
    }
    for (const args of signCommands({ appPath })) run("codesign", args);
    if (!session) {
      // 签名后登记 LaunchServices：否则「app 退出后点通知」系统找不到能拉起的副本（见 registerCommand）。
      // 会话专用包不登记：它经会话直接拉起，不参与通知点击路由。
      const [lsBin, lsArgs] = registerCommand(appPath);
      run(lsBin, lsArgs);
    }
  } catch (e) {
    fail(e.message);
  }

  let identity;
  try {
    if (overrideBundleId === "") {
      // 默认路径：与套件预检同一份断言（单一实现）。
      identity = assertAcceptanceBundleIdentity({ appPath });
    } else {
      // 隔离 id：`assertAcceptanceBundleIdentity` 只认标准验收 id，这里就地核两件事——
      // 产物 id 等于本次期望、且不等于产品 id。其余口径（授权按 id 记账）由 README 说明。
      const actual = readBundleId(appPath);
      const productId = productBundleId();
      if (actual === productId) fail(`产物 id 仍是产品 id（${productId}）：--config 覆盖没生效`);
      if (actual !== bundleId) fail(`产物 id 是 ${actual}，与本次构建期望的 ${bundleId} 不一致`);
      identity = { appPath, bundleId: actual, productBundleId: productId };
    }
  } catch (e) {
    fail(e.message);
  }

  // 产物形状（K4）：带隔离入口的 Mach-O、签名 Identifier 是本次 id 且绑定 Info.plist。
  try {
    assertBuiltBundle({ appPath, bundleId });
  } catch (e) {
    fail(e.message);
  }

  log("");
  log(`产物：${appPath}`);
  log(`bundle id：${identity.bundleId}（产品 id ${identity.productBundleId}——身份已隔离）`);
  if (session) {
    log("");
    log("注意：本次是**会话专用包**（--session）：首启不抢焦点。");
    log(`· 窗口配置 app.windows[0].focus=false + Info.plist 注入 LSEnvironment.${NO_STARTUP_FOCUS_ENV}=1；`);
    log("· 未登记 LaunchServices（经会话直接拉起，不参与通知点击路由）；");
    log(`· 独立空 target：${targetDir}。`);
    return;
  }
  if (overrideBundleId !== "") {
    log("");
    log(`注意：本次用的是**隔离 id**（LUMIR_ACCEPTANCE_BUNDLE_ID=${overrideBundleId}）。`);
    log("· 该 id 的通知授权是空的：首次启动时会弹系统授权，需要 Alex 人工允许（见 README「实例 flavour」）；");
    log("· 同一份 .app 产物被覆盖了：要跑套件（170/171/213）请用默认 id 重建（不设该变量）。");
  }
  log("下一步（首次以新 id 发通知前需要系统授权，见 README「实例 flavour」）：");
  log(`  LUMIR_ACCEPTANCE_BUNDLE="${binaryPath}" node scripts/acceptance/run.mjs 170 171 213`);
}

// 被 import（build-bundle.test.mjs）时只取上面导出的命令与判据，不跑构建。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
