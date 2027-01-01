// scripts/acceptance/drivers/dsh/consent.mjs —— 授权预检的 DSH 适配（change add-preflight-human-steps-jan01）。
//
// 只读 DSH 的应用访问授权存储，回答「这个程序在 DSH 里批过没有」。不写、不改、不发起申请。
// 文件、身份公式与匹配规则的出处见 docs/process/harness/dsh.md「授权预检的适配」；DSH 升级后按那里重核。
//
// 口径：
//   - 身份：有包标识（.app 内程序）按 sha256("macos:bundle-id:" + id)；否则按
//     sha256("macos:executable-path:" + 解析软链后的路径)。与 DSH 原生侧同一公式，单测钉住样本哈希。
//   - 存储：<DSH_HOME>/storages/cua_permissions_<hash>.json，恰好一份才读。文件缺失、JSON 坏、
//     单元头不对、版本不是 1、结构不认识 ⇒ 全部「未知」，绝不报「已批」。
//   - 分组：按 attributes["cua.id"] 连成组（与 DSH 的 matchingApplications 同逻辑）；组内 alwaysDeny ⇒ 拒，
//     always ⇒ 总是允许；否则看会话决定。shell 拿不到 DSH 记账用的根会话 id，所以除非显式传入，
//     「某会话允许」一律报 other-session（可能是本会话，也可能换会话即失效）。
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const STORE_VERSION = 1;
const ID_RE = /^[a-f0-9]{64}$/;

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

/** 与 DSH 原生侧同一公式。bundleId 优先；没有时用解析软链后的可执行文件路径。 */
export function consentId({ bundleId, executablePath }, realpath = realpathSync) {
  if (bundleId) return sha256("macos:bundle-id:" + bundleId);
  return sha256("macos:executable-path:" + realpath(executablePath));
}

/** 路径所在的 .app 根（…/X.app/Contents/MacOS/bin 或 …/X.app 本身）；不在 .app 里返回 null。 */
export function appRootOf(p) {
  const m = /^(.*?\.app)(?:\/Contents\/MacOS\/[^/]+)?\/?$/.exec(p);
  return m ? m[1] : null;
}

/** 读 Info.plist 的 CFBundleIdentifier。用 plutil（macOS 自带），测试可注入 readPlistId。 */
export function plutilBundleId(appRoot) {
  const plist = path.join(appRoot, "Contents", "Info.plist");
  if (!existsSync(plist)) return null;
  const r = spawnSync("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", plist], { encoding: "utf8" });
  if (r.status !== 0) return null;
  const id = String(r.stdout).trim();
  return id || null;
}

/**
 * 目标 → 身份键。.app 内程序读包标识（读不到就报错由调用方判未知——.app 按路径算会算错）；
 * 裸二进制按路径，路径必须存在（realpath 解析失败同样判未知）。
 */
export function identityFor(targetPath, { readPlistId = plutilBundleId, realpath = realpathSync } = {}) {
  const appRoot = appRootOf(targetPath);
  if (appRoot) {
    const bundleId = readPlistId(appRoot);
    if (!bundleId) throw new Error(`读不到 ${appRoot} 的包标识`);
    return { keyedBy: "bundle-id", key: bundleId, id: consentId({ bundleId }) };
  }
  const resolved = realpath(targetPath);
  return { keyedBy: "path", key: resolved, id: consentId({ executablePath: resolved }, (p) => p) };
}

/**
 * 结构校验：DSH zod schema 的只读子集，含它的 superRefine 三条（id 与键一致、不可同时 always 与 alwaysDeny、
 * migrated 是布尔）。DSH 自己判不合法的存储，这里一律不读（报「未知」）。返回问题描述或 null。
 */
export function validateState(global) {
  if (typeof global !== "object" || global === null) return "global 不是对象";
  if (typeof global.migrated !== "boolean") return "migrated 不是布尔值";
  const apps = global.applications;
  if (typeof apps !== "object" || apps === null || Array.isArray(apps)) return "缺 global.applications";
  for (const [id, app] of Object.entries(apps)) {
    if (!ID_RE.test(id)) return `应用键 ${id.slice(0, 12)}… 不是 64 位十六进制`;
    if (typeof app !== "object" || app === null) return "应用记录不是对象";
    if (!Number.isInteger(app.revoked) || app.revoked < 0) return "revoked 不是非负整数";
    if (typeof app.sessions !== "object" || app.sessions === null || Array.isArray(app.sessions)) return "sessions 不是对象";
    for (const s of Object.values(app.sessions)) {
      if (!s || !s.identity || !ID_RE.test(s.identity.id ?? "")) return "会话决定缺 identity.id";
      if (s.identity.id !== id) return "会话决定的 identity.id 与所在键不一致";
      if (!["allow", "deny", "ask"].includes(s.decision)) return `未知会话决定 ${String(s.decision)}`;
    }
    for (const k of ["always", "alwaysDeny"]) {
      if (app[k] !== undefined && !ID_RE.test(app[k]?.id ?? "")) return `${k} 缺 id`;
      if (app[k] !== undefined && app[k].id !== id) return `${k}.id 与所在键不一致`;
    }
    if (app.always !== undefined && app.alwaysDeny !== undefined) return "同一记录既总是允许又总是拒绝";
    if (app.attributes !== undefined) {
      if (typeof app.attributes !== "object" || app.attributes === null) return "attributes 不是对象";
      for (const v of Object.values(app.attributes)) if (!Array.isArray(v)) return "attributes 值不是数组";
    }
  }
  return null;
}

/**
 * 只读。找 <dshHome>/storages/cua_permissions_*.json，恰好一份才读。
 * @returns {{ ok: true, state: object, file: string } | { ok: false, reason: string }}
 */
export function readStore(dshHome) {
  const dir = path.join(dshHome, "storages");
  let names;
  try {
    names = readdirSync(dir).filter((n) => /^cua_permissions_[a-f0-9]+\.json$/.test(n));
  } catch {
    return { ok: false, reason: "找不到授权存储目录" };
  }
  if (names.length === 0) return { ok: false, reason: "没有授权存储文件" };
  if (names.length > 1) return { ok: false, reason: `授权存储文件有 ${names.length} 份，分不清哪份生效` };
  const file = path.join(dir, names[0]);
  let doc;
  try {
    doc = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { ok: false, reason: "授权存储不是合法 JSON" };
  }
  const unit = doc?.unit;
  if (!unit || unit.name !== names[0].slice(0, -5)) return { ok: false, reason: "授权存储的单元头缺失或不对" };
  if (unit.version !== STORE_VERSION) return { ok: false, reason: `授权存储版本是 ${unit.version}，只认 ${STORE_VERSION}` };
  const problem = validateState(doc.global);
  if (problem) return { ok: false, reason: `授权存储结构不认识：${problem}` };
  return { ok: true, state: doc.global, file };
}

function attributeSets(id, attributes) {
  const sets = new Map();
  for (const [k, vs] of Object.entries(attributes ?? {})) sets.set(k, new Set(vs));
  const ids = sets.get("cua.id") ?? new Set();
  ids.add(id);
  sets.set("cua.id", ids);
  return sets;
}

/** 与 DSH matchingApplications 同逻辑：从 id 出发，按同名属性上的任一相同取值传递连组。 */
export function matchingGroup(applications, id) {
  const matched = new Map();
  let acc = attributeSets(id, undefined);
  let added;
  do {
    added = false;
    for (const [key, app] of Object.entries(applications)) {
      if (matched.has(key)) continue;
      const cand = attributeSets(key, app.attributes);
      const hit = [...cand].some(([name, vs]) => [...vs].some((v) => acc.get(name)?.has(v)));
      if (!hit) continue;
      matched.set(key, app);
      for (const [name, vs] of cand) {
        const s = acc.get(name) ?? new Set();
        for (const v of vs) s.add(v);
        acc.set(name, s);
      }
      added = true;
    }
  } while (added);
  return [...matched.values()];
}

/** 五种状态之一（unknown 由调用方在读不到时给）。sessionId 可缺省：shell 拿不到根会话 id。 */
export function classify(state, id, sessionId) {
  const group = matchingGroup(state.applications, id);
  if (group.some((a) => a.alwaysDeny)) return "denied";
  if (group.some((a) => a.always)) return "always";
  if (sessionId) {
    if (group.some((a) => a.sessions[sessionId]?.decision === "deny")) return "denied";
    if (group.some((a) => a.sessions[sessionId]?.decision === "allow")) return "session";
  }
  if (group.some((a) => Object.values(a.sessions).some((s) => s.decision === "allow"))) return "other-session";
  return "unapproved";
}

export function makePort(env, deps = {}) {
  const dshHome = env.DSH_HOME || path.join(homedir(), ".dsh");
  // shell 拿不到 DSH 记账用的根会话 id（DSH_SESSION_ID 是另一种 id），所以不传：「某会话允许」一律报 other-session。
  const sessionId = undefined;
  return {
    name: "dsh",
    description: "适配层：只读 DSH 授权存储",
    async read(targets) {
      const store = (deps.readStore ?? readStore)(dshHome);
      return targets.map((target) => {
        if (!store.ok) return { target, status: "unknown", reason: store.reason };
        let ident;
        try {
          ident = identityFor(target.path, deps);
        } catch (e) {
          return { target, status: "unknown", reason: `算不出身份：${e.message}` };
        }
        const status = classify(store.state, ident.id, sessionId);
        return { target, status, keyedBy: ident.keyedBy, key: ident.key };
      });
    },
  };
}

export const dshConsentAdapter = {
  name: "dsh",
  detect(env) {
    return env.DSH_HOME || env.DSH_SESSION_ID ? makePort(env) : null;
  },
};