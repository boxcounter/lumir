// 性能端点「正文 IME 大文档 settle 切片预算」：自 tests/visual/scenes/editing-oracle.spec.ts 迁入性能档。
// 判据：解析分片工作（回调墙钟扣掉 publishSettled 单次 dispatch）parse-only 存在 < 15ms 且最大 < 30ms；
// 同时验证 settle 样本在场、dispatch ≤ 1、最终 marker 恢复且无编辑器更新期重入错误。
import { expect, test } from "@playwright/test";
import { stubTauri } from "../scenes/tauri-stub";
import { expectCurrentDoc } from "../scenes/current-doc";

test("正文 IME 大文档：解析分片工作切片预算（Chromium）", async ({ page }, info) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(`pageerror: ${String(error)}`));
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(`console: ${message.text()}`); });
  await page.addInitScript(() => {
    const real = window.setTimeout;
    (window as unknown as { __timerSamples: unknown[] }).__timerSamples = [];
    const state = window as unknown as { __settle: boolean; __dispatchMs: number; __dispatchCount: number };
    state.__settle = false;
    state.__dispatchMs = 0;
    state.__dispatchCount = 0;
    window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => real(() => {
      const source = typeof callback === "function" ? callback.toString() : String(callback);
      const settle = /settleStep|beginSettle/.test(source);
      state.__settle = settle;
      state.__dispatchMs = 0;
      state.__dispatchCount = 0;
      const start = performance.now();
      try { if (typeof callback === "function") callback(...args as []); }
      finally {
        const ms = performance.now() - start;
        state.__settle = false;
        (window as unknown as { __timerSamples: unknown[] }).__timerSamples.push({
          delay: delay ?? 0,
          ms,
          settle,
          dispatchMs: state.__dispatchMs,
          dispatchCount: state.__dispatchCount,
        });
      }
    }, delay)) as typeof window.setTimeout;
  });
  await stubTauri(page, {
    entries: [{ path: "oracle.md", kind: "file", size: 3, mtime_ms: 0 }],
    files: { "oracle.md": "- a" },
    links: {},
  });
  await page.goto("/");
  await page.locator('.ft-row[title="oracle.md"]').click();
  await expectCurrentDoc(page, "oracle.md");
  await expect(page.locator(".cm-lp-list-marker")).toHaveCount(1);
  await page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: 3 } });
  });
  const probe = await page.locator(".cm-content").evaluate((el, length) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const state = window as unknown as { __settle: boolean; __dispatchMs: number; __dispatchCount: number };
    const rawDispatch = view.dispatch.bind(view);
    view.dispatch = (...dispatchArgs: unknown[]) => {
      const t0 = performance.now();
      try { return rawDispatch(...dispatchArgs); }
      finally {
        if (state.__settle) { state.__dispatchMs += performance.now() - t0; state.__dispatchCount += 1; }
      }
    };
    const body = "\n" + "para\n\n".repeat(200000) + "- ";
    view.dispatch({ changes: { from: length, insert: body }, selection: { anchor: length + body.length } });
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const end = view.state.doc.length;
    view.dispatch({ changes: { from: end, insert: "s" }, selection: { anchor: end + 1 } });
    const values = (view.state as { values?: unknown[] }).values ?? [];
    const lang = values.find((value) => value && typeof value === "object" && "context" in value && "tree" in (value as object)) as
      { tree?: { length: number } } | undefined;
    const treeBefore = lang?.tree?.length ?? -1;
    const started = performance.now();
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    const entryMs = performance.now() - started;
    return { docLen: view.state.doc.length, treeBefore, entryMs };
  }, 3);
  expect(probe.docLen).toBeGreaterThan(1_000_000);
  expect(probe.treeBefore, "组合结束时语法树 MUST 尚未覆盖提交行").toBeLessThan(probe.docLen);
  await page.locator(".cm-scroller").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect.poll(async () => page.locator(".cm-line").last().locator(".cm-lp-list-marker").count(), { timeout: 10000 }).toBe(1);
  expect(probe.entryMs).toBeLessThan(50);
  expect(pageErrors.filter((entry) => /plugin crashed|not allowed while an update/.test(entry))).toEqual([]);
  type TimerSample = { delay: number; ms: number; settle: boolean; dispatchMs: number; dispatchCount: number };
  const timerSamples = await page.evaluate(() => (window as unknown as { __timerSamples: TimerSample[] }).__timerSamples);
  const settleSamples = timerSamples.filter((sample) => sample.settle);
  const settleWorkSlices = settleSamples.map((sample) => sample.ms - sample.dispatchMs);
  const settleWorkMaxMs = settleWorkSlices.length ? Math.max(...settleWorkSlices) : -1;
  const settleDispatchCount = settleSamples.reduce((sum, sample) => sum + sample.dispatchCount, 0);
  expect(settleSamples.length, `必须采到 settleStep 回调：${JSON.stringify(timerSamples.slice(0, 20))}`).toBeGreaterThan(0);
  expect(settleDispatchCount, `settle 链内 view.dispatch 次数：${JSON.stringify(settleSamples.slice(0, 20))}`).toBeLessThanOrEqual(1);
  expect(settleWorkSlices.some((ms) => ms < 15), "parse-only 分片应低于 15ms").toBe(true);
  expect(settleWorkMaxMs, JSON.stringify(settleSamples.slice(0, 20))).toBeLessThan(30);
  await info.attach("ime-large-doc-settle-perf", {
    body: JSON.stringify({ docLen: probe.docLen, treeBefore: probe.treeBefore, entryMs: probe.entryMs, settleWorkMaxMs, settleDispatchCount }),
    contentType: "application/json",
  });
});
