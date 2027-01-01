import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { stubTauri, type VaultFixture, type VaultListRow } from "./tauri-stub";
import { expectActiveDirty } from "./current-doc";
// Guards: openspec:vault-workspace/切换提交与放弃的适用范围
// Guards: openspec:fs-io/恢复记录与异步读写归属

// 切库交接与恢复归属（change preserve-vault-handoff-dec25）的真实前端场景。
//
// 数据全部合成：两个同名文档的库 A / B（路径相同、正文不同），备份与待恢复记录由页内垫片
// （shim）按**新协议语义**自行记账，因此判据是副作用本身，不是界面看起来如何：
//   - 垫片按 vault 分别保存「工作备份」（recovery_backup 写入、recovery_discard 无 token 清除）与
//     「待恢复记录」（带 token，只能被带该 token 的 recovery_discard / 带 restored_token 的
//     recovery_backup 清除）；
//   - vault_open[_path] 只准备（返回 ticket），vault_commit_open 才把「当前库」从 A 切到 B，
//     discard_paths 只清**源库**的工作备份；cleanupFails 让提交返回 cleanup_failed 且不清；
//   - 每次后端写（open / commit / backup / discard）都进 log，带当时所在库与 generation。
// 垫片叠在 tauri-stub 之上（stub 负责 vault_open* / vault_commit_open 的 current 切换，垫片只在
// 其结果之上观测与记账）。
//
// 修前红的单跑方式（旧 dist + 旧桩）：设 LUMIR_SHIM_LEGACY=1，垫片按旧协议形状应答
// （recovery_list 回路径串、recovery_load 回正文串、保留 recovery_base_revision、无 commit）；
// 旧前端会立即切库并在切后按「当前库」清备份，下列用例按预期红。默认（不设）按新协议形状。

const LEGACY = process.env.LUMIR_SHIM_LEGACY === "1";

const TARGET = "target.md";
const ID_A = "vault-a";
const ID_B = "vault-b";
const ROOT_A = "/tmp/synthetic-A";
const ROOT_B = "/tmp/synthetic-B";
const REGISTRY: VaultListRow[] = [ID_A, ID_B].map((id, i) => ({
  id,
  path: id === ID_A ? ROOT_A : ROOT_B,
  name: id === ID_A ? "synthetic-A" : "synthetic-B",
  available: true,
  last_opened_at: 1735000000000 - i,
  tab_count: 0,
}));
const rev = (text: string): string => "fixture-revision-" + text;

function fixture(id: string, text = "Result from " + (id === ID_A ? "A" : "B")): VaultFixture & { root: string } {
  const root = id === ID_A ? ROOT_A : ROOT_B;
  return {
    root,
    vault_id: id,
    entries: [{ path: TARGET, kind: "file", size: text.length, mtime_ms: 0 }],
    files: { [TARGET]: text },
    links: {},
    vaults: REGISTRY,
  } as VaultFixture & { root: string };
}

interface Seed {
  [vaultId: string]: Record<string, { content: string; base: string }>;
}
interface ShimOptions {
  seed?: Seed;
  secondCopy?: boolean;
  cleanupFails?: boolean;
}

interface LogEntry {
  op: string;
  vault: string;
  path?: string;
  token?: string;
  content?: string;
  restored_token?: string;
  gen?: number;
  args?: Record<string, any>;
  ticket?: boolean;
}
interface Snapshot {
  pending: Array<{ vault: string; path: string; token: string; content: string; base: string }>;
  work: Record<string, { content: string; base: string }>;
  current: string;
  log: LogEntry[];
}

async function installShim(page: Page, options: ShimOptions = {}): Promise<void> {
  await page.addInitScript(
    ({ legacy, seed, secondCopy, cleanupFails, initial }) => {
      const w = window as unknown as Record<string, any>;
      const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: any) => Promise<any>;
      let current = initial;
      let gen = 0;
      let seq = 0;
      const pending: any[] = [];
      const work: Record<string, { content: string; base: string }> = {};
      const log: any[] = [];
      for (const [vault, files] of Object.entries(seed as Record<string, Record<string, any>>)) {
        for (const [path, rec] of Object.entries(files)) {
          pending.push({ vault, path, token: "tok-" + vault + "-" + ++seq, content: rec.content, base: rec.base });
          if (secondCopy) pending.push({ vault, path, token: "tok-" + vault + "-" + ++seq, content: "second-copy-A", base: rec.base });
        }
      }
      const gates: Record<string, Array<() => void>> = {};
      const handlers: Record<string, Array<(args: any, run: () => Promise<any>) => Promise<any>>> = {};
      const push = (cmd: string, h: (args: any, run: () => Promise<any>) => Promise<any>) =>
        (handlers[cmd] ??= []).push(h);
      const wait = (cmd: string) => new Promise<void>((resolve) => (gates[cmd] ??= []).push(resolve));
      w.__ctl = {
        /** 下一次 cmd：挂起到 release；after=先执行再延迟交付；fail=放行时抛该错误。 */
        hold(cmd: string, opts: { after?: boolean; fail?: unknown } = {}) {
          push(cmd, async (_args, run) => {
            if (opts.after) {
              const result = await run();
              await wait(cmd);
              return result;
            }
            await wait(cmd);
            if (opts.fail !== undefined) throw opts.fail;
            return run();
          });
        },
        /** 下一次 cmd 直接以 value 应答（hold=true 时先挂起）。 */
        reply(cmd: string, value: unknown, hold = false) {
          push(cmd, async () => {
            if (hold) await wait(cmd);
            return value;
          });
        },
        failNext(cmd: string, error: unknown) {
          push(cmd, async () => {
            throw error;
          });
        },
        held: (cmd: string) => (gates[cmd] ?? []).length,
        release(cmd: string) {
          const g = gates[cmd]?.shift();
          if (!g) throw new Error("没有挂起的调用：" + cmd);
          g();
        },
      };
      w.__gen = () => gen;
      w.__snap = () => ({ pending, work, current, log });
      const note = (entry: any) => log.push({ ...entry, vault: entry.vault ?? current, gen: entry.gen ?? gen });

      const impl = async (cmd: string, args: any): Promise<any> => {
        switch (cmd) {
          case "vault_current": {
            const out = await invoke(cmd, args);
            if (typeof out?.vault?.generation === "number") gen = out.vault.generation;
            return out;
          }
          case "vault_open":
          case "vault_open_path": {
            const out = await invoke(cmd, args);
            note({ op: "open", path: args?.path, ticket: !!out?.ticket });
            if (out && typeof out.vault_id === "string" && !out.ticket && !out.remap_candidates?.length) {
              current = out.vault_id; // 旧协议：打开即切换
            }
            return out;
          }
          case "vault_commit_open": {
            let out = await invoke(cmd, args);
            note({ op: "commit", args });
            const from = current;
            current = out.info.vault_id;
            if (typeof out.info.generation === "number") gen = out.info.generation;
            if (cleanupFails) out = { ...out, cleanup_failed: true };
            else for (const p of (args.discard_paths ?? []) as string[]) delete work[from + "|" + p];
            return out;
          }
          case "vault_cancel_open":
            note({ op: "cancel" });
            return invoke(cmd, args);
          case "recovery_list":
            return pending
              .filter((r) => r.vault === current)
              .map((r) => (legacy ? r.path : { path: r.path, token: r.token }));
          case "recovery_load": {
            const rec = legacy
              ? pending.find((r) => r.vault === current && r.path === args.path)
              : pending.find((r) => r.vault === current && r.path === args.path && r.token === args.token);
            if (!rec) return null;
            return legacy ? rec.content : { content: rec.content, base_revision: rec.base };
          }
          case "recovery_base_revision":
            return pending.find((r) => r.vault === current && r.path === args.path)?.base ?? null;
          case "recovery_backup": {
            note({ op: "backup", path: args.path, content: args.content, restored_token: args.restored_token, gen: args.generation });
            work[current + "|" + args.path] = { content: args.content, base: args.base_revision };
            if (legacy) {
              for (let i = pending.length - 1; i >= 0; i--) {
                if (pending[i].vault === current && pending[i].path === args.path) pending.splice(i, 1);
              }
            } else if (args.restored_token) {
              const i = pending.findIndex((r) => r.vault === current && r.token === args.restored_token);
              if (i >= 0) pending.splice(i, 1);
            }
            return null;
          }
          case "recovery_discard": {
            note({ op: "discard", path: args.path, token: args.token, gen: args.generation });
            if (args.token && !legacy) {
              const i = pending.findIndex((r) => r.vault === current && r.token === args.token);
              if (i >= 0) pending.splice(i, 1);
            } else {
              delete work[current + "|" + args.path];
              if (legacy) {
                for (let i = pending.length - 1; i >= 0; i--) {
                  if (pending[i].vault === current && pending[i].path === args.path) pending.splice(i, 1);
                }
              }
            }
            return null;
          }
          default:
            return invoke(cmd, args);
        }
      };
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        const handler = handlers[cmd]?.shift();
        if (handler) return handler(args, () => impl(cmd, args));
        return impl(cmd, args);
      };
    },
    { legacy: LEGACY, seed: options.seed ?? {}, secondCopy: options.secondCopy ?? false, cleanupFails: options.cleanupFails ?? false, initial: ID_A },
  );
}

const snap = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => JSON.parse(JSON.stringify((window as any).__snap())) as Snapshot);
const logOf = async (page: Page, op: string): Promise<LogEntry[]> => (await snap(page)).log.filter((e) => e.op === op);
const pendingOf = async (page: Page, vault: string) => (await snap(page)).pending.filter((r) => r.vault === vault);
const workOf = async (page: Page, vault: string, path = TARGET) => (await snap(page)).work[vault + "|" + path];
const ctl = (page: Page, call: string, ...args: unknown[]): Promise<any> =>
  page.evaluate(([c, a]) => ((window as any).__ctl as Record<string, (...x: unknown[]) => unknown>)[c as string](...(a as unknown[])), [call, args] as const);

async function start(page: Page, options: ShimOptions = {}, switchTo?: VaultFixture & { root: string }): Promise<void> {
  await stubTauri(page, { ...fixture(ID_A), switchTo: switchTo ?? fixture(ID_B) });
  await installShim(page, options);
  await page.goto("/");
}
async function openTarget(page: Page, text: string): Promise<void> {
  await page.locator('.ft-row[title="' + TARGET + '"]').click();
  await expect(page.locator(".cm-content")).toContainText(text);
}
async function typeWord(page: Page, word: string): Promise<void> {
  await page.locator(".cm-content").click();
  await page.keyboard.insertText(word);
  await expect(page.locator(".cm-content")).toContainText(word);
}
/** 编辑并等工作备份真的落到后端（正观测，缺到达即红）。 */
async function dirtyWithBackup(page: Page, word: string): Promise<void> {
  await typeWord(page, word);
  await expect.poll(async () => (await workOf(page, ID_A))?.content ?? "", { timeout: 10000 }).toContain(word);
}
async function requestSwitchToB(page: Page): Promise<void> {
  await page.locator(".ft-vault").click();
  await page.locator('.vault-row[data-vault="' + ID_B + '"]').click();
}
const guard = (page: Page) => page.locator(".lumir-toast", { hasText: "切换会丢弃这些修改" });
const vaultName = (page: Page) => page.locator(".ft-vault-name");
const BASE_A = rev("Result from A");

const SEED_BOTH: Seed = {
  [ID_B]: { [TARGET]: { content: "backup-B", base: rev("Result from B") } },
};

// ---------------------------------------------------------------------------
// 切库：正常 / 晚编辑 / 失败 / 旧清理失败
// ---------------------------------------------------------------------------

test("放弃修改并切换（两库同名）：只清 A 的工作备份，B 的同名待恢复记录逐字不变", async ({ page }) => {
  await start(page, { seed: SEED_BOTH });
  await openTarget(page, "Result from A");
  await dirtyWithBackup(page, "OLD");
  const bBefore = await pendingOf(page, ID_B);
  expect(bBefore).toHaveLength(1); // 正观测：B 的记录确实在

  await requestSwitchToB(page);
  await guard(page).getByRole("button", { name: "放弃修改并切换" }).click();
  await expect(vaultName(page)).toHaveText("synthetic-B");

  expect(await pendingOf(page, ID_B)).toEqual(bBefore);
  expect(await workOf(page, ID_B)).toBeUndefined();
  expect(await workOf(page, ID_A)).toBeUndefined(); // 放弃：A 的工作备份被清
  // 清理走切换提交，且只点名源库的路径（旧实现是切后再按「当前库」逐路径删）。
  expect((await logOf(page, "discard")).filter((e) => e.vault === ID_B)).toEqual([]);
  const commits = await logOf(page, "commit");
  expect(commits).toHaveLength(1);
  const args = commits[0]!.args!;
  expect(typeof args.ticket).toBe("string");
  expect(typeof args.generation).toBe("number");
  expect(args.discard_paths).toEqual([TARGET]);
});

test("对照：取消切换时两库备份都原样保留，没有提交", async ({ page }) => {
  await start(page, { seed: SEED_BOTH });
  await openTarget(page, "Result from A");
  await dirtyWithBackup(page, "OLD");
  const before = await snap(page);

  await requestSwitchToB(page);
  await guard(page).getByRole("button", { name: "取消" }).click();
  await expect(vaultName(page)).toHaveText("synthetic-A");
  const after = await snap(page);
  expect(after.pending).toEqual(before.pending);
  expect(after.work).toEqual(before.work);
  expect(await logOf(page, "commit")).toEqual([]);
  expect((await logOf(page, "discard")).length).toBe(0);
});

test("选放弃后切换在途时继续编辑：原决定失效，留在 A，新内容与两库备份都在", async ({ page }) => {
  await start(page, { seed: SEED_BOTH });
  await openTarget(page, "Result from A");
  await dirtyWithBackup(page, "OLD");
  const bBefore = await pendingOf(page, ID_B);

  await ctl(page, "hold", "vault_open_path");
  await requestSwitchToB(page);
  await guard(page).getByRole("button", { name: "放弃修改并切换" }).click();
  await expect.poll(() => ctl(page, "held", "vault_open_path")).toBe(1); // 正观测：切换确实在途

  await typeWord(page, "LATE");
  await expect.poll(async () => (await workOf(page, ID_A))?.content ?? "", { timeout: 10000 }).toContain("LATE");
  await ctl(page, "release", "vault_open_path");

  // 留在源库，新输入还在，工作备份含 LATE，B 的记录逐字不变。
  await expect(page.locator(".cm-content")).toContainText("LATE");
  await expect(vaultName(page)).toHaveText("synthetic-A");
  expect((await workOf(page, ID_A))?.content).toContain("LATE");
  expect(await pendingOf(page, ID_B)).toEqual(bBefore);
  expect((await logOf(page, "commit")).filter((e) => (e.args?.discard_paths ?? []).length > 0)).toEqual([]);
  // 要求重新确认：脏守卫再次出现。
  await expect(guard(page)).toBeVisible();
});

test("选放弃后目标库打开失败：留在 A，A 的编辑与两库备份都在", async ({ page }) => {
  await start(page, { seed: SEED_BOTH });
  await openTarget(page, "Result from A");
  await dirtyWithBackup(page, "OLD");
  const before = await snap(page);

  await ctl(page, "hold", "vault_open_path", { fail: { code: "fs_not_found", message: "目录不存在" } });
  await requestSwitchToB(page);
  await guard(page).getByRole("button", { name: "放弃修改并切换" }).click();
  await expect.poll(() => ctl(page, "held", "vault_open_path")).toBe(1);
  await ctl(page, "release", "vault_open_path");

  await expect(vaultName(page)).toHaveText("synthetic-A");
  await expect(page.locator(".cm-content")).toContainText("OLD");
  const after = await snap(page);
  expect(after.pending).toEqual(before.pending);
  expect(after.work).toEqual(before.work); // 提前删除会破坏这条对照
  expect(await logOf(page, "commit")).toEqual([]);
});

test("旧库清理失败：目标库保持接管不回切，提示旧备份可能残留，B 的记录不动", async ({ page }) => {
  await start(page, { seed: SEED_BOTH, cleanupFails: true });
  await openTarget(page, "Result from A");
  await dirtyWithBackup(page, "OLD");
  const bBefore = await pendingOf(page, ID_B);

  await requestSwitchToB(page);
  await guard(page).getByRole("button", { name: "放弃修改并切换" }).click();
  await expect(vaultName(page)).toHaveText("synthetic-B");
  await expect(page.locator(".lumir-toast", { hasText: "已切换资料库，但原资料库可能仍有未清理的备份。" })).toBeVisible();
  expect(await pendingOf(page, ID_B)).toEqual(bBefore);
  expect(await workOf(page, ID_A)).toBeDefined(); // 清理失败：旧备份确实还在，提示没有说谎
  expect(await logOf(page, "open")).toHaveLength(1); // 没有回切（没有第二次打开）
  await expect(vaultName(page)).toHaveText("synthetic-B");
});

// ---------------------------------------------------------------------------
// 恢复：期间输入 / 切库、旧提示、新记录保留
// ---------------------------------------------------------------------------

const SEED_A: Seed = { [ID_A]: { [TARGET]: { content: "recovered-A", base: BASE_A } } };
const restorePrompt = (page: Page) => page.locator(".lumir-toast", { hasText: "发现未保存的崩溃备份" });

test("重启后同一文件留有两份记录：按较早和较新分别处理，丢弃前一份后仍能恢复后一份", async ({ page }) => {
  await start(page, { seed: SEED_A, secondCopy: true });
  const earlier = restorePrompt(page).filter({ hasText: "较早" });
  const later = restorePrompt(page).filter({ hasText: "较新" });
  await expect(earlier).toHaveCount(1);
  await expect(later).toHaveCount(1);
  const records = await pendingOf(page, ID_A);
  expect(records).toHaveLength(2);
  await earlier.getByRole("button", { name: "丢弃备份" }).click();
  await expect.poll(() => pendingOf(page, ID_A)).toEqual([records[1]]);
  await later.getByRole("button", { name: "恢复内容" }).click();
  await expect(page.locator(".cm-content")).toContainText("second-copy-A");
  await expect(page.locator(".cm-content")).not.toContainText("recovered-A");
});

test("对照：恢复期间无输入，备份正文进缓冲且仍 dirty，待恢复记录在可靠接手前保留", async ({ page }) => {
  await start(page, { seed: SEED_A });
  await restorePrompt(page).getByRole("button", { name: "恢复内容" }).click();
  await expect(page.locator(".cm-content")).toContainText("recovered-A");
  await expectActiveDirty(page, true);
  const record = (await pendingOf(page, ID_A))[0];
  expect(record).toBeDefined();
  if (LEGACY) return;
  // 新工作备份接手时才带原 token，后端据此清掉那条精确记录。
  await expect
    .poll(async () => (await logOf(page, "backup")).map((e) => e.restored_token), { timeout: 10000 })
    .toContain(record!.token);
  expect(await pendingOf(page, ID_A)).toEqual([]);
  expect((await workOf(page, ID_A))?.content).toBe("recovered-A");
});

test("恢复读取在途时继续键入：新缓冲不被备份正文取代，待恢复记录保留", async ({ page }) => {
  await start(page, { seed: SEED_A });
  await openTarget(page, "Result from A");
  await ctl(page, "hold", "recovery_load", { after: true });
  await restorePrompt(page).getByRole("button", { name: "恢复内容" }).click();
  await expect.poll(() => ctl(page, "held", "recovery_load")).toBe(1);
  await typeWord(page, "NEW");
  await ctl(page, "release", "recovery_load");

  await expect(page.locator(".lumir-toast", { hasText: "已停止恢复" })).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("NEW");
  await expect(page.locator(".cm-content")).not.toContainText("recovered-A");
  expect(await pendingOf(page, ID_A)).toHaveLength(1);
  // 旧正文与新基准不得拼起来保存：没有以备份基准写出的 NEW 内容之外的组合——此处只验没有丢弃。
  expect((await logOf(page, "discard")).filter((e) => e.path === TARGET && e.token)).toEqual([]);
});

test("恢复读取在途时切库：旧正文不进 B 的缓冲，A 的记录与 B 的备份都不动", async ({ page }) => {
  await start(page, { seed: { ...SEED_A, ...SEED_BOTH } });
  const bBefore = await pendingOf(page, ID_B);
  const aBefore = await pendingOf(page, ID_A);
  await ctl(page, "hold", "recovery_load", { after: true });
  await restorePrompt(page).getByRole("button", { name: "恢复内容" }).click();
  await expect.poll(() => ctl(page, "held", "recovery_load")).toBe(1);

  await requestSwitchToB(page);
  await expect(vaultName(page)).toHaveText("synthetic-B");
  await ctl(page, "release", "recovery_load");
  await page.waitForTimeout(300);

  expect((await page.locator(".cm-content").allInnerTexts()).join("\n")).not.toContain("recovered-A");
  expect(await pendingOf(page, ID_A)).toEqual(aBefore);
  expect(await pendingOf(page, ID_B)).toEqual(bBefore);
  expect((await logOf(page, "backup")).filter((e) => e.content === "recovered-A")).toEqual([]);
});

test("旧提示：继续编辑后点旧「丢弃备份」，新工作备份仍在，只处置那条精确记录", async ({ page }) => {
  await start(page, { seed: SEED_A });
  const prompt = restorePrompt(page);
  await expect(prompt).toBeVisible();
  await openTarget(page, "Result from A");
  await typeWord(page, "LATE");
  await expect.poll(async () => (await workOf(page, ID_A))?.content ?? "", { timeout: 10000 }).toContain("LATE");

  await prompt.getByRole("button", { name: "丢弃备份" }).click();
  await expect.poll(async () => (await logOf(page, "discard")).length).toBeGreaterThan(0);
  const discard = (await logOf(page, "discard")).at(-1)!;
  expect(discard.path).toBe(TARGET);
  if (!LEGACY) expect(typeof discard.token).toBe("string"); // 精确记录，不是「该路径全部」
  expect((await workOf(page, ID_A))?.content ?? "").toContain("LATE");
  expect(await pendingOf(page, ID_A)).toEqual([]); // 被点的那条旧记录确实被处置
  await expect(page.locator(".cm-content")).toContainText("LATE");
});

test("对照：无编辑时点「丢弃备份」清掉那条记录且不改动编辑器", async ({ page }) => {
  await start(page, { seed: SEED_A });
  await openTarget(page, "Result from A");
  await restorePrompt(page).getByRole("button", { name: "丢弃备份" }).click();
  await expect.poll(async () => (await pendingOf(page, ID_A)).length).toBe(0);
  await expect(page.locator(".cm-content")).toContainText("Result from A");
  await expectActiveDirty(page, false);
});

// ---------------------------------------------------------------------------
// watch：逆序 / 切库后返回
// ---------------------------------------------------------------------------

async function fireChange(page: Page): Promise<void> {
  await page.evaluate(
    ({ path }) => {
      const w = window as any;
      // generation 缺省由桩按当前代次补齐。
      w.__fireEvent("fs:entry_changed", {
        changes: [{ path, kind: "modified", entry_kind: "file", entry: { path, kind: "file", size: 5, mtime_ms: 1 } }],
      });
    },
    { path: TARGET },
  );
}
// 读**文档**而不是 contentDOM 的 textContent：外部重载后的改动标记把删除行以原文 widget 画进 contentDOM
// （change add-external-change-marks-jan01），textContent 因此含旧内容；判据要的是编辑器里的文档字节。
const bodyText = (page: Page) =>
  page.locator(".cm-content").evaluate((el) => (el as unknown as { cmTile: { root: { view: { state: { doc: { toString(): string } } } } } }).cmTile.root.view.state.doc.toString());

test("外部读取依次返回：最终是较新的内容", async ({ page }) => {
  await start(page);
  await openTarget(page, "Result from A");
  await ctl(page, "reply", "fs_read_snapshot", { content: "old-A", revision: "r1" }, true);
  await fireChange(page);
  await expect.poll(() => ctl(page, "held", "fs_read_snapshot")).toBe(1);
  await ctl(page, "release", "fs_read_snapshot");
  await expect.poll(() => bodyText(page)).toBe("old-A");
  await ctl(page, "reply", "fs_read_snapshot", { content: "new-A", revision: "r2" });
  await fireChange(page);
  await expect.poll(() => bodyText(page)).toBe("new-A");
});

test("外部读取倒序返回：后发的新结果不被先发的旧结果覆盖", async ({ page }) => {
  await start(page);
  await openTarget(page, "Result from A");
  await ctl(page, "reply", "fs_read_snapshot", { content: "old-A", revision: "r1" }, true);
  await fireChange(page);
  await expect.poll(() => ctl(page, "held", "fs_read_snapshot")).toBe(1);
  await ctl(page, "reply", "fs_read_snapshot", { content: "new-A", revision: "r2" });
  await fireChange(page);
  await expect.poll(() => bodyText(page)).toBe("new-A");
  await ctl(page, "release", "fs_read_snapshot");
  await page.waitForTimeout(300);
  expect(await bodyText(page)).toBe("new-A");
});

test("A→B→A 后旧读取才返回：同路径新装载的内容不被替换", async ({ page }) => {
  const again = fixture(ID_A, "Result from A reopened");
  await start(page, {}, { ...fixture(ID_B), switchTo: again } as VaultFixture & { root: string });
  await openTarget(page, "Result from A");
  await ctl(page, "reply", "fs_read_snapshot", { content: "old-A", revision: "r1" }, true);
  await fireChange(page);
  await expect.poll(() => ctl(page, "held", "fs_read_snapshot")).toBe(1);

  await requestSwitchToB(page);
  await expect(vaultName(page)).toHaveText("synthetic-B");
  await page.locator(".ft-vault").click();
  await page.locator('.vault-row[data-vault="' + ID_A + '"]').click();
  await expect(vaultName(page)).toHaveText("synthetic-A");
  await openTarget(page, "Result from A reopened");

  await ctl(page, "release", "fs_read_snapshot");
  await page.waitForTimeout(300);
  expect(await bodyText(page)).toBe("Result from A reopened");
});
