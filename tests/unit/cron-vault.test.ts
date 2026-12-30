// src/cron-vault.ts 的单测（场景 170 竞态，2026-12-20）：cron 点击切到另一个 vault 时，
// 晚到的会话 / 布局恢复（存储布局无 harness pane ⇒ 收起面板）MUST NOT 收起点击路径随后打开的
// 面板；同一 vault 且恢复已收尾时不引入额外等待。点击路径按 handleCronRun 的顺序模拟：
// ensure → 打开面板 → prompt 上屏。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createStartupGate, ensureCronVaultWith } from "../../src/cron-vault.ts";
import type { CronVaultDeps } from "../../src/cron-vault.ts";

interface World {
  loaded: string | undefined;
  paneOpen: boolean;
  prompt: string | null;
  restore: Promise<void>;
  finishRestore: () => void;
  switches: number;
}

function world(loaded: string | undefined): World {
  return { loaded, paneOpen: false, prompt: null, restore: Promise.resolve(), finishRestore: () => {}, switches: 0 };
}

function deps(w: World, blocked: string | null = null): CronVaultDeps {
  return {
    loadedRoot: () => w.loaded,
    samePath: (a, b) => a === b,
    blockedText: () => blocked,
    switchToVault: async (root) => {
      w.switches += 1;
      w.loaded = root;
      // applyVault 的形态：发起恢复不等待；恢复收尾时按存储布局（无 harness pane）收起面板。
      w.restore = new Promise<void>((resolve) => {
        w.finishRestore = () => {
          w.paneOpen = false;
          resolve();
        };
      });
    },
    restoreDone: () => w.restore,
    startupSettled: () => Promise.resolve(),
  };
}

async function clickRun(w: World, d: CronVaultDeps, root: string, prompt: string): Promise<void> {
  await ensureCronVaultWith(d, root);
  w.paneOpen = true;
  w.prompt = prompt;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

test("切换 vault：恢复晚到且存储布局无 harness pane，面板仍开、prompt 仍在", async () => {
  const w = world("/v/a");
  const run = clickRun(w, deps(w), "/v/b", "hello");
  await tick();
  assert.equal(w.switches, 1);
  assert.equal(w.paneOpen, false, "恢复收尾之前不得打开面板（否则会被晚到的布局恢复收起）");
  w.finishRestore();
  await run;
  assert.equal(w.paneOpen, true);
  assert.equal(w.prompt, "hello");
});

test("同一 vault 且恢复已收尾：不切换、不引入额外等待（首个宏任务边界前完成）", async () => {
  const w = world("/v/a");
  let done = false;
  void clickRun(w, deps(w), "/v/a", "p").then(() => { done = true; });
  await tick();
  assert.equal(done, true, "已收尾的恢复 Promise 只多微任务，不得推迟到后续宏任务");
  assert.equal(w.switches, 0);
  assert.equal(w.paneOpen, true);
});

test("同一 vault 但恢复仍在途（冷启动 relaunch）：等恢复收尾再开面板", async () => {
  const w = world("/v/a");
  let finish = () => {};
  w.restore = new Promise<void>((resolve) => { finish = () => { w.paneOpen = false; resolve(); }; });
  const run = clickRun(w, deps(w), "/v/a", "p");
  await tick();
  assert.equal(w.paneOpen, false);
  finish();
  await run;
  assert.equal(w.paneOpen, true);
  assert.equal(w.switches, 0);
});

test("冷启动 relaunch：点击早于启动装载（loadedRoot 未定）时先等启动装载，装上同一 vault 就不切换", async () => {
  // 场景 252（2026-12-30 真机）：点击派发早于启动恢复提交 last_vault；直接切换会与启动装载争装载代次，
  // 复核报「内容已更改或仍在写入」，运行 cron_run_failed。
  const w = world(undefined);
  let settle = () => {};
  const d: CronVaultDeps = {
    ...deps(w),
    startupSettled: () => new Promise<void>((resolve) => { settle = resolve; }),
  };
  const run = clickRun(w, d, "/v/a", "p");
  await tick();
  assert.equal(w.switches, 0, "启动装载未到终态前不得发起切换");
  w.loaded = "/v/a"; // 启动恢复装上了 last_vault
  settle();
  await run;
  assert.equal(w.switches, 0, "启动装载的就是目标 vault：不切换");
  assert.equal(w.paneOpen, true);
});

test("冷启动 relaunch：启动装载落到别的 vault（或无 vault）时，等完再切到目标 vault", async () => {
  for (const loadedAfter of ["/v/other", undefined]) {
    const w = world(undefined);
    let settle = () => {};
    const d: CronVaultDeps = { ...deps(w), startupSettled: () => new Promise<void>((r) => { settle = r; }) };
    const run = clickRun(w, d, "/v/a", "p");
    await tick();
    assert.equal(w.switches, 0);
    w.loaded = loadedAfter;
    settle();
    await tick();
    assert.equal(w.switches, 1, `启动后 loadedRoot=${String(loadedAfter)}：切到目标 vault`);
    w.finishRestore();
    await run;
    assert.equal(w.loaded, "/v/a");
  }
});

test("已装载时不等启动信号（点击路径不引入额外等待）", async () => {
  const w = world("/v/a");
  let asked = 0;
  const d: CronVaultDeps = { ...deps(w), startupSettled: () => { asked += 1; return new Promise<void>(() => {}); } };
  await clickRun(w, d, "/v/a", "p");
  assert.equal(asked, 0);
  assert.equal(w.paneOpen, true);
});

test("有未保存修改：抛拦截文案、不切换、不等恢复", async () => {
  const w = world("/v/a");
  const error = await ensureCronVaultWith(deps(w, "dirty"), "/v/b").then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(error instanceof Error && /dirty/.test(error.message), "必须抛出拦截文案");
  assert.equal(w.switches, 0);
});

// 启动闸门（main.ts 的接线只是 createStartupGate + 三处 settle；时序判据都在这里钉住）。
function fakeTimers() {
  const pending = new Map<number, () => void>();
  let next = 1;
  return {
    setTimer: (fn: () => void) => { const id = next++; pending.set(id, fn); return id as unknown as ReturnType<typeof setTimeout>; },
    clearTimer: (id: ReturnType<typeof setTimeout>) => { pending.delete(id as unknown as number); },
    fire: () => { for (const [id, fn] of [...pending]) { pending.delete(id); fn(); } },
    size: () => pending.size,
  };
}

test("启动闸门：放行即返回，并清掉在途计时器（不触发超时诊断）", async () => {
  const t = fakeTimers();
  let timeouts = 0;
  const gate = createStartupGate({ timeoutMs: 15_000, onTimeout: () => { timeouts += 1; }, ...t });
  let done = false;
  void gate.wait().then(() => { done = true; });
  await tick();
  assert.equal(done, false, "未放行前不返回");
  assert.equal(t.size(), 1);
  gate.settle();
  await tick();
  assert.equal(done, true);
  assert.equal(t.size(), 0, "放行后不留悬挂计时器");
  assert.equal(timeouts, 0);
});

test("启动闸门：超时即返回并记一次诊断；之后放行不重复", async () => {
  const t = fakeTimers();
  let timeouts = 0;
  const gate = createStartupGate({ timeoutMs: 15_000, onTimeout: () => { timeouts += 1; }, ...t });
  let done = false;
  void gate.wait().then(() => { done = true; });
  t.fire();
  await tick();
  assert.equal(done, true, "超时后照常返回（按当下状态判定，与修复前一致）");
  assert.equal(timeouts, 1);
  gate.settle();
  assert.equal(timeouts, 1);
});

test("启动闸门：放行后再等不起计时器、不等待；settle 幂等", async () => {
  const t = fakeTimers();
  const gate = createStartupGate({ timeoutMs: 15_000, ...t });
  gate.settle();
  gate.settle();
  let done = false;
  void gate.wait().then(() => { done = true; });
  await Promise.resolve();
  assert.equal(done, true, "已放行只多一个微任务");
  assert.equal(t.size(), 0);
  assert.equal(gate.settled(), true);
});
