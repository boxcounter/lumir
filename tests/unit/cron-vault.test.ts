// src/cron-vault.ts 的单测（场景 170 竞态，2026-12-20）：cron 点击切到另一个 vault 时，
// 晚到的会话 / 布局恢复（存储布局无 harness pane ⇒ 收起面板）MUST NOT 收起点击路径随后打开的
// 面板；同一 vault 且恢复已收尾时不引入额外等待。点击路径按 handleCronRun 的顺序模拟：
// ensure → 打开面板 → prompt 上屏。

import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureCronVaultWith } from "../../src/cron-vault.ts";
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

test("有未保存修改：抛拦截文案、不切换、不等恢复", async () => {
  const w = world("/v/a");
  const error = await ensureCronVaultWith(deps(w, "dirty"), "/v/b").then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(error instanceof Error && /dirty/.test(error.message), "必须抛出拦截文案");
  assert.equal(w.switches, 0);
});
