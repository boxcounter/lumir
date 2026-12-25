// 每一行是经动作与副作用审查的完整场景。改了文件后必须重审，不能继承上次的能力结论。
import { scenarioFingerprint } from "./lanes.mjs";
import { AGENT_MODE_ENV, DRIVER_ENV } from "./cu.mjs";
import { InfraError } from "./util.mjs";

const reviewed = new Map([
  ["09b-keys-config", { fingerprint: "e6c67283784b1743", focusOnly: true }],
  ["07c-external-reload", { fingerprint: "ea88ff8c08edc77d", focusOnly: false }],
]);

export const sessionIds = [...reviewed.keys()];

export function sessionRequested(env = process.env) {
  return env[AGENT_MODE_ENV] === "1" && !env[DRIVER_ENV];
}

export function sessionPlan(id, file) {
  const plan = reviewed.get(id);
  if (!plan) throw new InfraError(`会话模式未支持场景 ${id}，不得回落到外部驱动`);
  if (scenarioFingerprint(file) !== plan.fingerprint) {
    throw new InfraError(`场景 ${id} 内容已变；请重新审查动作、判据和输入通道`);
  }
  return { ...plan };
}
