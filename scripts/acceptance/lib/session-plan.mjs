// 每一行是经动作与副作用审查的完整场景。改了文件后必须重审，不能继承上次的能力结论。
import path from "node:path";
import { realpathSync, statSync } from "node:fs";
import { scenarioFingerprint } from "./lanes.mjs";
import { AGENT_MODE_ENV, DRIVER_ENV } from "./cu.mjs";
import { InfraError, envHome, resultsRoot, secondVaultDir, vaultDir } from "./util.mjs";

const reviewed = new Map([
  ["09b-keys-config", { fingerprint: "e6c67283784b1743", focusOnly: true }],
  ["07c-external-reload", { fingerprint: "ea88ff8c08edc77d", focusOnly: false }],
  ["252-harness-activity-presence", { fingerprint: "0f6b21821bca596d", focusOnly: false, activity: true,
    inputs: Object.freeze({ "harness-note.md": "4b350f1e40e46bbc", "harness-mock-activity.json": "94a056e9a811da34" }) }],
  ["253-harness-vault-activity", { fingerprint: "95cd707cc0752a81", focusOnly: false, activity: true, checkOccurrences: true,
    inputs: Object.freeze({ "harness-note.md": "4b350f1e40e46bbc", "harness-mock-activity-vault.json": "99bdaaa19d98a380" }) }],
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
  if (plan.activity) {
    // 两个资源不在场景文件本身，必须与场景一起锁定，不能因 YAML 未变沿用新内容。
    const fixtures = path.resolve(path.dirname(file), "../fixtures");
    for (const [name, pinned] of Object.entries(plan.inputs)) {
      const input = path.join(fixtures, name);
      try {
        if (realpathSync(input) === input && statSync(input).isFile() && scenarioFingerprint(input) === pinned) continue;
      } catch { /* 缺失或不可读同样拒绝 */ }
      throw new InfraError(`会话夹具 ${name} 已变、不可读或非规范文件`);
    }
  }
  return { ...plan };
}

export function sessionGuards(fixture, scenario) {
  function denied() { throw new InfraError("会话不使用外部前台和系统输入通道"); }
  async function verifySession() {
    if ((fixture.secondVault && secondVaultDir() !== fixture.secondVault) ||
        vaultDir() !== fixture.vault || envHome() !== fixture.env || resultsRoot() !== fixture.results) {
      throw new InfraError("场景输入或证据目录已偏离本次会话隔离路径");
    }
    await fixture.verify();
    if (scenario) sessionPlan(scenario.id, scenario.file);
  }
  return { verifySession, readFrontmostPid: denied, tryForeground: denied, injectPointer: denied,
    injectDrag: denied, injectModifierCGEvent: denied };
}
