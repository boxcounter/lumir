// 对已经选定的独立场景切分。只切现有正式计划：不能单取首次对照的后台一半。
import { foreignPolicyFor } from "./foreign-lumir.mjs";

export function splitIndependentRuns(runs) {
  const shared = [], exclusive = [];
  const controls = new Set();
  const assigned = new Set();
  for (const { lane, scenario, control, compareWithBackground } of runs) {
    const id = scenario.id;
    if (!id || assigned.has(id) || !["foreground", "background"].includes(lane)) throw Error("场景或跑道重复／不可识别");
    if (control) {
      if (lane !== "background" || controls.has(id)) throw Error(`重复或无效对照：${id}`);
      controls.add(id);
      continue;
    }
    if (Boolean(compareWithBackground) !== controls.has(id) || (compareWithBackground && lane !== "foreground")) {
      throw Error(`对照不完整：${id}`);
    }
    controls.delete(id);
    assigned.add(id);
    (foreignPolicyFor([{ lane }]) === "record" ? shared : exclusive).push(id);
  }
  if (controls.size || !assigned.size) throw Error("计划为空或仅有对照，不能开始");
  return { shared, exclusive };
}

// 阶段间不共享 app 或锁。前一段基建无效即停止桌面操作；产品判红保留红色，不吞掉另一段。
// 两次均按精确 id 回到原入口；独占组用 all，使首次对照两半仍在同一轮。
export async function runIndependent({ runs, pauseInstalled, execute }) {
  const { shared, exclusive } = splitIndependentRuns(runs);
  const phases = [];
  let exitCode = 0;
  for (const [lane, ids] of [["background", shared], ["all", exclusive]]) {
    if (!ids.length) continue;
    if (exitCode === 2) { phases.push({ ids, lane, state: "pending" }); continue; }
    const pause = lane === "all" && pauseInstalled === true;
    const code = await execute({ ids, lane, pause });
    const valid = [0, 1, 2].includes(code) ? code : 2;
    phases.push({ ids, lane, pause, exitCode: valid });
    exitCode = Math.max(exitCode, valid);
  }
  return { exitCode, phases };
}
