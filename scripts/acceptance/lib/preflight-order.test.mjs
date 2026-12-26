// scripts/acceptance/lib/preflight-order.test.mjs —— 前置检查编排的自测（node:test，零新增依赖）。
//
// 跑法（经 scripts/acceptance/check-suite.sh 接入 quick 与 docs CI）：
//   node --test scripts/acceptance/lib/preflight-order.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

import { runPreflight } from "./preflight-order.mjs";

const fg = { lane: "foreground" };
const bg = { lane: "background" };

/** 组装一组探针回调，跑一次 runPreflight 并按序记录调用名；order 顺序即执行顺序。 */
async function run({ requested, runs }) {
  const calls = [];
  const independent = async () => calls.push("independent");
  const plan = async () => runs;
  const acquireMachineLock = async () => calls.push("machine");
  const pause = async () => calls.push("pause");
  const guardNormalRun = async () => calls.push("guard");
  const onSkipPause = async (policy) => calls.push(`skip:${policy}`);
  const preflight = async () => calls.push("preflight");
  const result = await runPreflight({ requested, independent, plan, acquireMachineLock, pause, guardNormalRun, onSkipPause, preflight });
  return { calls, result };
}

test("顺序：独立检查 → 计划 → 跑批锁 → （可选）暂停 → 最后完整 preflight，由同一函数按序强制", async () => {
  // 含前台 + 请求暂停：independent → machine → pause → preflight（guard / skip 不跑）。
  let { calls, result } = await run({ requested: true, runs: [bg, fg] });
  assert.deepEqual(calls, ["independent", "machine", "pause", "preflight"]);
  assert.deepEqual(result, { paused: true, policy: "refuse" });

  // 仅后台 + 请求暂停：independent → machine → guard → skip → preflight（不拿暂停锁、不表明退出）。
  ({ calls, result } = await run({ requested: true, runs: [bg] }));
  assert.deepEqual(calls, ["independent", "machine", "guard", "skip:record", "preflight"]);
  assert.deepEqual(result, { paused: false, policy: "record" });

  // 没请求（缺省）：independent → machine → guard → preflight（不触达安装版）。
  ({ calls, result } = await run({ requested: false, runs: [fg] }));
  assert.deepEqual(calls, ["independent", "machine", "guard", "preflight"]);
  assert.deepEqual(result, { paused: false, policy: "refuse" });
});

test("判据复用 foreignPolicyFor：只认含前台跑道，后台 / 未知 lane 都不触发暂停", async () => {
  // 把「后台」误当成「前台」是唯一会翻转判据的变异：它必须让 paused 变 true，
  // 反向证明判据真的在读 lane 而不是「只要有 runs 就暂停」（REVIEW.md「断言等价于子串」条）。
  let { calls, result } = await run({ requested: true, runs: [{ lane: "background" }] });
  assert.equal(result.paused, false);
  assert.equal(calls.includes("pause"), false);

  ({ result } = await run({ requested: true, runs: [{ lane: "foreground" }] }));
  assert.equal(result.paused, true);

  // 未知 lane 值（运行期不会出现）按「不含前台」保守处理：宁可多留安装版，不误暂停。
  ({ result } = await run({ requested: true, runs: [{ lane: "unknown" }] }));
  assert.equal(result.paused, false);
});

test("计划为空（含 null / 缺失）即拒绝：不拿锁、不暂停、不跑 preflight", async () => {
  for (const runs of [[], null, undefined]) {
    const calls = [];
    await assert.rejects(
      () =>
        runPreflight({
          requested: true,
          independent: async () => calls.push("independent"),
          plan: async () => runs,
          acquireMachineLock: async () => calls.push("machine"),
          pause: async () => calls.push("pause"),
          guardNormalRun: async () => calls.push("guard"),
          onSkipPause: async () => calls.push("skip"),
          preflight: async () => calls.push("preflight"),
        }),
      /跑批计划为空/
    );
    assert.deepEqual(calls, ["independent"], `runs=${JSON.stringify(runs)}：独立检查跑了、其余都没跑`);
  }
});
