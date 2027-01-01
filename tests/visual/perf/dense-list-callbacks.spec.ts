// 性能端点「100k 密集有序列表后台回调预算」（口径：docs/specs/perf-measurement.md §6；living spec
// openspec/specs/perf-measurement「100k 密集有序列表后台回调预算测量」）。由 scripts/perf/dense-list.mjs 调起，
// 不属于视觉档：2027-01-01 Alex 裁决「挪到性能档」（原为 tests/visual/scenes/lists.spec.ts 的同名用例）。
// 判据与视觉档时期逐字相同：100k 项、3 轮、16ms 回调的 p95 < 60ms（2026-09-16 Alex 裁决的预算），
// 外加末端显示编号 100000.[x] 与文档逐字一致两条正确性判定。所守列表合同：docs/specs/lists.md 的 N1。
import { expect, test } from '@playwright/test';
import { stubTauri } from '../scenes/tauri-stub';
import { readDocument } from '../scenes/parity-checks';
import { summarize, writeResult } from '../../../scripts/perf/lib/stats.mjs';

/** 端点常量：改任何一个都是改测量口径，须走 OpenSpec（perf-measurement）。 */
const LINES = 100000;
const ROUNDS = 3;
/** 只统计 delay === 16 的 setTimeout 回调：src/preview/lists.ts 的后台组扫描按 16ms 切片调度。 */
const CALLBACK_DELAY_MS = 16;
/** 每轮至少要采到的回调数：少于它说明后台扫描没按切片跑完，读数不可用。 */
const MIN_SAMPLES_PER_ROUND = 190;
/** 预算（2026-09-16 Alex 裁决放宽自 40ms：master 间歇 p95 51.7ms，四方互证与代码改动无关）。 */
const BUDGET_P95_MS = 60;

test('100k密集项完整回调预算与最终标记', async ({ page }) => {
  // fixture：10 万行紧凑有序列表，末项源码字面 999999999. [x]（显示编号按 N1 由组首项起算，应为 100000.）。
  const text = Array.from({ length: LINES }, (_, i) => `${i === LINES - 1 ? '999999999. [x]' : `${i + 1}.`} z`).join('\n');
  await page.addInitScript((delayMs) => {
    const original = window.setTimeout;
    (window as any).listCallbacks = [];
    window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: any[]) => original(() => {
      const start = performance.now();
      try { if (typeof callback === 'function') callback(...args); }
      finally { if (delay === delayMs) (window as any).listCallbacks.push(performance.now() - start); }
    }, delay)) as typeof window.setTimeout;
  }, CALLBACK_DELAY_MS);
  await stubTauri(page, { entries: [{ path: 'dense.md', kind: 'file', size: text.length, mtime_ms: 0 }], files: { 'dense.md': text } });
  // 采样口径（M128）：单次 max 是负载敏感 flake，多轮加载采样后取 nearest-rank p95（统一统计库 summarize）。
  const durations: number[] = [];
  const perRound: number[] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    await page.goto('/');
    await page.locator('.ft-row[title="dense.md"]').click();
    await expect(page.locator('.cm-lp-list-marker').first()).toBeVisible({ timeout: 20000 });
    const sample: number[] = await page.evaluate(() => (window as any).listCallbacks);
    expect(sample.length, `第 ${round + 1} 轮 ${CALLBACK_DELAY_MS}ms 回调样本数`).toBeGreaterThan(MIN_SAMPLES_PER_ROUND);
    perRound.push(sample.length);
    durations.push(...sample);
  }
  const { p95 } = summarize(durations);
  // 先落盘读数再判预算：超预算的那次读数也要留下来（反向必红与复盘都靠它）。
  let load: unknown = null;
  try { load = JSON.parse(process.env.PERF_DENSE_LIST_LOAD ?? 'null'); } catch { load = null; }
  await writeResult({
    metric: 'dense-list-100k-callbacks',
    unit: 'ms',
    contract: BUDGET_P95_MS,
    samples: durations,
    meta: { lines: LINES, rounds: ROUNDS, callbackDelayMs: CALLBACK_DELAY_MS, samplesPerRound: perRound, gate: 'p95', load },
  });
  expect(p95, `p95 ${p95.toFixed(2)}ms 超出预算 ${BUDGET_P95_MS}ms`).toBeLessThan(BUDGET_P95_MS);
  await page.locator('.cm-scroller').evaluate(el => { el.scrollTop = el.scrollHeight; });
  // 末端项显示编号 = "100000."（组首项 1 起 + 组内第 100000 项；源码字面 999999999 不参与）
  await expect(page.locator('.cm-lp-list-marker').filter({ hasText: '100000.' })).toHaveText('100000.[x]');
  expect(await readDocument(page)).toBe(text);
});
