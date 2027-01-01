// scripts/acceptance/lib/consent-port.mjs —— 开工预检的「应用访问授权」能力端口（change add-preflight-human-steps-jan01）。
//
// 主干（preflight-human-steps.mjs）只认这里的形状；某个 harness 怎么记授权，是它的适配层的事
// （scripts/acceptance/drivers/<harness>/consent.mjs），经 drivers/index.mjs 的注册表注入。
// 没有任何适配认领当前环境时用 UNKNOWN_PORT：一律报「未知」，请人开工时确认——不是失败，也绝不报「已批」。

/** @typedef {{ path: string, label?: string }} Target */
/** 闭集。always / session 算已批；other-session / unapproved / unknown 要人；denied 单列（不申请，报给 Alex）。 */
/** @typedef {"always" | "session" | "other-session" | "denied" | "unapproved" | "unknown"} ConsentStatus */
/** @typedef {{ target: Target, status: ConsentStatus, keyedBy?: "bundle-id" | "path", key?: string, reason?: string }} ConsentReading */
/** 适配层实现 read：读不到、读不懂一律返回 unknown + reason，不抛错。 */
/** @typedef {{ name: string, description?: string, read(targets: Target[]): Promise<ConsentReading[]> }} ConsentPort */
/** @typedef {{ name: string, detect(env: Record<string, string | undefined>): ConsentPort | null }} ConsentAdapter */

export const CONSENT_STATUSES = Object.freeze(["always", "session", "other-session", "denied", "unapproved", "unknown"]);

export const UNKNOWN_PORT = Object.freeze({
  name: "unknown",
  description: "没有适配实现",
  async read(targets) {
    return targets.map((target) => ({ target, status: "unknown", reason: "当前 harness 没有适配实现，按需人工确认" }));
  },
});

/**
 * 发现：按注册顺序逐个问适配「你认这个环境吗」，第一个给出 port 的胜出；都不认、或 detect 自己抛错，
 * 都落到 UNKNOWN_PORT（detect 抛错记进 description，不让整条预检崩掉）。
 * @param {ConsentAdapter[]} adapters
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<ConsentPort>}
 */
export async function discoverConsentPort(adapters, env) {
  const errors = [];
  for (const adapter of adapters) {
    try {
      const port = await adapter.detect(env);
      if (port) return port;
    } catch (e) {
      errors.push(`${adapter.name}: ${e?.message ?? e}`);
    }
  }
  if (errors.length === 0) return UNKNOWN_PORT;
  return { ...UNKNOWN_PORT, description: `没有可用的适配实现（探测出错：${errors.join("；")}）` };
}

/** 适配的读数过一道闭集校验：状态不在闭集里、条数对不上，一律改判 unknown（不信任适配，也不报已批）。 */
export function normalizeReadings(targets, readings) {
  return targets.map((target, i) => {
    const r = Array.isArray(readings) ? readings[i] : undefined;
    if (!r || !CONSENT_STATUSES.includes(r.status)) {
      return { target, status: "unknown", reason: "适配返回的读数不合约定，按未知处理" };
    }
    return { ...r, target };
  });
}