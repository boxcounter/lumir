// scripts/acceptance/drivers/index.mjs —— 各 harness 适配层的注册表。
// 新接入一个 harness：在它自己的 drivers/<harness>/ 下实现适配，再在这里加一行；主干不改。
import { dshConsentAdapter } from "./dsh/consent.mjs";

/** 授权预检的适配（scripts/acceptance/lib/consent-port.mjs 的 ConsentAdapter），按顺序探测。 */
export const CONSENT_ADAPTERS = [dshConsentAdapter];
