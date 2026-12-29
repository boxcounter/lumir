// 转接闸口（会话侧）：只把 cua 的应用句柄交给两类目标——执行器声明的验收测试版，以及通知链路
// 要读的系统界面进程（NotificationCenter / MenuBarAgent / ControlCenter）。其余一律拒绝。
//
// 为什么需要：转接程序（relay-bin.mjs）只是传话，执行器发什么它就转什么。执行器出 bug 或场景写错时，
// 指令可能指向日常版 Lumir 或别的应用（密码管理器、聊天工具），而会话手里的 cua 对它们同样有效。
// 闸口在调用 cua 之前核对目标身份。
//
// 判据（每条在 relay-guard.test.mjs 里都有判红的反例）：
//   ① 声明的目标二选一：打包测试版（.app，其 Info.plist bundle id 必须是验收 id
//      com.lumir.app.acceptance[.后缀]，产品 id 与任何别的 id 都拒绝——日常版由此被挡住），
//      或开发版裸二进制（dev flavour，路径不得落在 .app 里）；
//   ② 数字选择子（pid）：cua.listApps() 里该 pid 的 identity 必须就是声明的测试版路径；不在清单里的
//      pid 用 `ps` 读可执行路径（只读身份核对，不发任何输入），只认「声明的测试版的主程序」
//      （Info.plist 的 CFBundleExecutable，bundle 里的其他可执行文件不算）或系统界面进程；
//   ③ 非数字选择子：只认声明的 bundle id / 路径本身，以及系统界面进程的路径；
//   ④ 顶层只放行 getApp 与只读发现（listApps / findApps / getState / getCapabilities），
//      其余 cua 方法（launchApp 等）一律拒绝。
//
// 依赖可注入（cua / 进程路径读取 / Info.plist 读取 / realpath），单测不碰真实系统。

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";

/** 验收测试版的 bundle id 形态：固定 id 或带后缀的专用 id；产品 id（com.lumir.app）不匹配。 */
export const ACCEPTANCE_BUNDLE_ID_RE = /^com\.lumir\.app\.acceptance(?:\.[a-z0-9-]+)*$/;

/** 通知链路要读的系统界面进程（进程名 → 应用路径）。DSH 0.4.0-rc.1 的 cua.getApp 不认它们的 pid，按路径可选。 */
export const SYSTEM_UI_TARGETS = Object.freeze({
  NotificationCenter: "/System/Library/CoreServices/NotificationCenter.app",
  MenuBarAgent: "/System/Library/CoreServices/MenuBarAgent.app",
  ControlCenter: "/System/Library/CoreServices/ControlCenter.app",
});

/** 顶层只读发现：不动任何应用，闸口放行。 */
export const READ_ONLY_CUA_METHODS = Object.freeze(["listApps", "findApps", "getState", "getCapabilities"]);

export class RelayGuardError extends Error {
  constructor(message) {
    super(message);
    this.name = "RelayGuardError";
  }
}

/** `ps` 读进程的可执行路径（只读身份核对）。进程不在了返回 null。 */
export function readProcessPath(pid, run = execFileSync) {
  try {
    const out = String(run("/bin/ps", ["-p", String(pid), "-o", "comm="], { encoding: "utf8" })).trim();
    const first = out.split("\n")[0]?.trim() ?? "";
    return first === "" ? null : first;
  } catch {
    return null;
  }
}

/** 读 .app 的 bundle id 与主程序名（plutil 认二进制 plist）。读不到的键为 null。 */
export function readBundleInfo(appPath, run = execFileSync) {
  const plist = path.join(appPath, "Contents", "Info.plist");
  const read = (key) => {
    try {
      const out = String(run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist], { encoding: "utf8" })).trim();
      return out === "" ? null : out;
    } catch {
      return null;
    }
  };
  return { bundleId: read("CFBundleIdentifier"), executable: read("CFBundleExecutable") };
}

function systemUiAppFor(exe) {
  if (typeof exe !== "string" || exe === "") return null;
  for (const [name, appPath] of Object.entries(SYSTEM_UI_TARGETS)) {
    if (exe === path.join(appPath, "Contents", "MacOS", name)) return appPath;
  }
  return null;
}

/** 执行器声明的两种合法写法（套件 `LUMIR_ACCEPTANCE_BUNDLE`：`.app` 根 / `.app/Contents/MacOS/lumir`）→ `.app` 根。 */
function appRootOf(p) {
  const m = /^(.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(p);
  return m ? m[1] : p;
}

/**
 * 目标闸口。一个连接一个实例：声明的测试版路径在构造时核对一次，之后每次取应用句柄都核对目标。
 *
 * @param {object} deps
 * @param {object} deps.cua 会话里的 cua 对象
 * @param {string} [deps.declaredBundlePath] 执行器声明的验收测试版 .app 绝对路径（打包 flavour）
 * @param {string} [deps.declaredDevBinary] 执行器声明的开发版二进制绝对路径（dev flavour）；与上一项二选一
 * @param {boolean} [deps.allowSystemUi] 是否放行系统界面进程（通知中心 / 菜单栏宿主）
 */
export function createTargetGuard({
  cua,
  declaredBundlePath = null,
  declaredDevBinary = null,
  allowSystemUi = true,
  readProcessPath: readPath = readProcessPath,
  readBundleInfo: readInfo = readBundleInfo,
  realpath = realpathSync,
}) {
  const canonical = (p) => {
    try {
      return realpath(p);
    } catch {
      return path.resolve(p);
    }
  };
  const hasBundle = typeof declaredBundlePath === "string" && declaredBundlePath !== "";
  const hasDev = typeof declaredDevBinary === "string" && declaredDevBinary !== "";
  if (hasBundle === hasDev) {
    throw new RelayGuardError("转接闸口：必须且只能声明一种目标（验收测试版 .app 或开发版二进制），拒绝一切应用操作");
  }
  let declared;
  let declaredBundleId = null;
  let mainExecutable;
  if (hasBundle) {
    if (!path.isAbsolute(declaredBundlePath)) {
      throw new RelayGuardError("转接闸口：声明的验收测试版路径不是绝对路径，拒绝一切应用操作");
    }
    declared = canonical(appRootOf(declaredBundlePath));
    const info = readInfo(declared) ?? {};
    declaredBundleId = info.bundleId ?? null;
    if (declaredBundleId === null || !ACCEPTANCE_BUNDLE_ID_RE.test(declaredBundleId)) {
      throw new RelayGuardError(
        `转接闸口：${declared} 的 bundle id 是 ${declaredBundleId ?? "(读不到)"}，不是验收测试版 id（${ACCEPTANCE_BUNDLE_ID_RE}），拒绝`,
      );
    }
    // 主程序读不到就不放行任何「清单外 pid」（fail-closed）：宁可把测试版自己挡掉，也不放宽到 bundle 里的别的可执行文件。
    mainExecutable = typeof info.executable === "string" ? path.join(declared, "Contents", "MacOS", info.executable) : null;
  } else {
    if (!path.isAbsolute(declaredDevBinary)) {
      throw new RelayGuardError("转接闸口：声明的开发版二进制路径不是绝对路径，拒绝一切应用操作");
    }
    declared = canonical(declaredDevBinary);
    if (path.basename(declared) !== "lumir" || /\.app\/Contents\/MacOS\/[^/]+$/.test(declared)) {
      throw new RelayGuardError(`转接闸口：开发版声明 ${declared} 不是裸二进制（不得指向 .app 内的可执行文件），拒绝`);
    }
    mainExecutable = declared;
  }

  const stats = { acceptance: 0, systemUi: 0, denied: 0, denials: [] };
  const deny = (selector, reason) => {
    stats.denied += 1;
    if (stats.denials.length < 50) stats.denials.push({ selector: String(selector), reason });
    throw new RelayGuardError(`转接闸口拒绝：${reason}`);
  };

  /** 选择子 → { selector: 交给 cua.getApp 的选择子（已核对身份）, systemUi: 是否系统界面目标 }。 */
  async function classify(selector) {
    if (typeof selector !== "string" || selector === "") deny(selector, "选择子不是非空字符串");
    if (/^\d+$/.test(selector)) {
      const pid = Number(selector);
      const apps = await cua.listApps();
      const hit = apps.find((a) => a.pid === pid);
      if (hit) {
        if (hit.identity === null || hit.identity === undefined) {
          // 清单里没有身份（如裸二进制）：落到下面的可执行路径核对。
        } else if (canonical(hit.identity) === declared) {
          stats.acceptance += 1;
          return { selector, systemUi: false };
        } else if (allowSystemUi && Object.values(SYSTEM_UI_TARGETS).includes(canonical(hit.identity))) {
          stats.systemUi += 1;
          return { selector: canonical(hit.identity), systemUi: true };
        } else {
          deny(selector, `pid ${pid} 是 ${hit.id}（${hit.identity}），不是声明的验收目标 ${declared}`);
        }
      }
      const exe = readPath(pid);
      if (exe === null) deny(selector, `pid ${pid} 不在场，读不到可执行路径`);
      if (mainExecutable !== null && exe === mainExecutable) {
        stats.acceptance += 1;
        return { selector, systemUi: false };
      }
      const systemUi = allowSystemUi ? systemUiAppFor(exe) : null;
      if (systemUi !== null) {
        stats.systemUi += 1;
        return { selector: systemUi, systemUi: true };
      }
      deny(selector, `pid ${pid} 的可执行文件是 ${exe}，既不是声明的验收测试版也不是放行的系统界面进程`);
    }
    if (selector === declaredBundleId || canonical(selector) === declared) {
      stats.acceptance += 1;
      return { selector, systemUi: false };
    }
    if (allowSystemUi && Object.values(SYSTEM_UI_TARGETS).includes(canonical(selector))) {
      stats.systemUi += 1;
      return { selector: canonical(selector), systemUi: true };
    }
    deny(selector, `选择子 ${selector} 既不是声明的验收测试版（${declaredBundleId}）也不是放行的系统界面进程`);
  }

  const resolve = async (selector) => (await classify(selector)).selector;
  return { resolve, classify, stats, declared, declaredBundleId };
}

/**
 * 交给程序执行的 cua 门面：getApp 先过闸口，其余顶层方法只有只读发现放行。
 * 未放行的属性在**读取时**就抛（不是返回 undefined），fail-closed。
 */
export function createGuardedCua({ cua, guard }) {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "getApp") return async (selector) => cua.getApp(await guard.resolve(selector));
        if (READ_ONLY_CUA_METHODS.includes(prop)) return (...args) => cua[prop](...args);
        throw new RelayGuardError(`转接闸口拒绝：程序调用了未放行的 cua.${String(prop)}`);
      },
      has() {
        return false;
      },
      ownKeys() {
        return [];
      },
    },
  );
}
