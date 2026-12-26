// scripts/acceptance/lib/preflight-order.mjs —— 前置检查的编排（change unify-acceptance-admission-dec26）。
//
// 把「独立无副作用检查 → 计划推导 → 跑批独占锁 → （可选）暂停安装版 → 最后完整 preflight」的顺序
// 与暂停判定**收进同一个函数**，由它亲自按序调用——不把顺序交给调用方手排（顺序是合同，漏一步 /
// 换一步在单测里就是红的）。真正读驱动 / 磁盘 / 构建身份 / 外来实例的动作由调用方以回调注入。
import { foreignPolicyFor } from "./foreign-lumir.mjs";

/**
 * 前置阶段编排。参数全部可注入（真机与单测共用同一条顺序）：
 *   - requested：是否显式给了 --pause-installed；
 *   - independent：独立无副作用检查（驱动可用 / 漂移 / 磁盘 / 构建身份 / 跑道 / 机器状态）。
 *     跑完它，驱动身份 / 清单已加载，计划才能据此推导跑道；
 *   - plan：返回跑批计划（每项带 lane）。在 independent 之后才调用——没有驱动信息时 deriveLane
 *     按 foregroundOnly 走（全部前台），属「已知前台」而非「未知跑道」，因此暂停判据永远建立在
 *     已加载的驱动信息上，不出现「未知跑道时暂停」；
 *   - acquireMachineLock：跑批独占锁。在计划非空之后、暂停之前拿（原顺序：锁早于任何动共享资源
 *     的动作与暂停段）；
 *   - pause：暂停安装版（只在 requested 且计划含前台跑道时被调用；拿暂停锁 / 排他 / 跑暂停段都由调用方包进这个回调）；
 *   - guardNormalRun：不暂停时的并发闸（普通跑批 / 仅后台任务照旧拒「另有暂停进行中」）；
 *   - onSkipPause：requested 但跳过暂停（仅后台 / 探针）时的留痕回调；
 *   - preflight：最后完整 preflight（含外来实例核对；永远最后跑，除非前面某步抛错）。
 *
 * 暂停判据复用 foreignPolicyFor（单一真源，不另写 .some）：
 *   "refuse"（含前台跑道）⇒ 暂停；"record"（仅后台 / 探针）⇒ 与安装版可共存，跳过暂停。
 * 计划为空（含 null / 缺失）即拒绝：没有可跑的场景，不暂停、不跑 preflight。
 *
 * 返回 { paused, policy }：paused = 是否真的调用了 pause（仅后台任务即便给了 --pause-installed 也是 false）。
 */
export async function runPreflight({
  requested,
  independent,
  plan,
  acquireMachineLock,
  pause,
  guardNormalRun,
  onSkipPause,
  preflight,
} = {}) {
  await independent();
  const runs = await plan();
  if (!Array.isArray(runs) || runs.length === 0) {
    throw new Error(
      "跑批计划为空：没有可跑的场景（--lane 过滤或清单推导后为空），拒绝继续——不暂停安装版、不跑 preflight",
    );
  }
  const policy = foreignPolicyFor(runs);
  const paused = requested && policy === "refuse";
  await acquireMachineLock?.();
  if (paused) {
    await pause();
  } else {
    await guardNormalRun?.();
    if (requested) await onSkipPause?.(policy);
  }
  await preflight();
  return { paused, policy };
}
