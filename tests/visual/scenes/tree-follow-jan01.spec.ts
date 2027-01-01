import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:vault-workspace/外部文件所属 vault 的解析与切换
// Guards: openspec:file-tree/在树中定位路径

// 左栏跟随（change tree-follow-jan01）。
//
// 一、「切换到它所属的 vault 并定位」的落点不变量（缺陷 A 的回归）：
//   任意 目标深度 × 目标在首屏内 / 首屏外 × 祖先普通 / 惰性 × 目标 vault 有无会话恢复（激活项
//   装载延迟）的组合，切换收尾后 MUST 同时成立：目标行在场、是**唯一**的当前行、完整落在左栏
//   可视区内、目标文件是前台标签。复现记录（修前这 12 格在 chromium 全绿，缺陷未在桩上复现）
//   见 openspec/changes/tree-follow-jan01/design.md §1。

const ROOT_A = "/Users/alex/demo-vault";
const ROOT_B = "/Users/alex/follow-vault-b";
const ALPHA = "# Alpha\n";
const TARGET_TEXT = "# Target\n\nFOLLOW-TARGET\n";

type Entry = { path: string; kind: "file" | "dir"; size: number; mtime_ms: number; lazy?: boolean };

/** 目标 vault 的 fixture 生成器。`below` = 目标排在 60 个根级目录与 40 个根级文件之后（首屏外）；
 *  `depth` = 目标的祖先层数；`lazy` = 最外层祖先是惰性目录（子孙只经 fs_scan_dir 取回）。 */
export function followVault(opts: { depth: number; below: boolean; lazy: boolean; restoreDelayMs?: number; session?: boolean }) {
  const entries: Entry[] = [];
  const files: Record<string, string> = {};
  const directoryEntries: Record<string, Entry[]> = {};
  if (opts.below) {
    for (let i = 0; i < 60; i++) entries.push({ path: `d${String(i).padStart(2, "0")}`, kind: "dir", size: 0, mtime_ms: 0 });
  }
  const filler = opts.below ? 40 : 2;
  for (let i = 0; i < filler; i++) {
    const p = `f${String(i).padStart(2, "0")}.md`;
    entries.push({ path: p, kind: "file", size: 4, mtime_ms: 0 });
    files[p] = "# f\n";
  }
  // 目标放在排序末尾（目录先于文件、按名排）：首屏外时它必然要滚动才能看见。
  const dirs = Array.from({ length: opts.depth }, (_, i) => Array.from({ length: i + 1 }, (_, j) => `zz${j}`).join("/"));
  const target = [...(opts.depth > 0 ? [dirs[dirs.length - 1]] : []), opts.below ? "zz-target.md" : "target.md"].join("/");
  const chain: Entry[] = [...dirs.map((p) => ({ path: p, kind: "dir" as const, size: 0, mtime_ms: 0 })), { path: target, kind: "file", size: TARGET_TEXT.length, mtime_ms: 0 }];
  files[target] = TARGET_TEXT;
  if (opts.lazy && opts.depth > 0) {
    entries.push({ ...chain[0], lazy: true });
    for (let i = 1; i < chain.length; i++) directoryEntries[chain[i - 1].path] = [{ ...chain[i], lazy: true }];
  } else {
    entries.push(...chain);
  }
  const fixture = {
    root: ROOT_B,
    vault_id: "vb",
    entries,
    files,
    links: {},
    ...(Object.keys(directoryEntries).length > 0 ? { directoryEntries } : {}),
    ...(opts.restoreDelayMs ? { snapshotDelayMs: { "f00.md": opts.restoreDelayMs } } : {}),
  };
  return { fixture, target };
}

async function switchAndReveal(page: Page, opts: Parameters<typeof followVault>[0]): Promise<string> {
  const { fixture: b, target } = followVault(opts);
  const ext = `${ROOT_B}/${target}`;
  const a: VaultFixture = {
    root: ROOT_A,
    vault_id: "va",
    entries: [{ path: "alpha.md", kind: "file", size: ALPHA.length, mtime_ms: 0 }],
    files: { "alpha.md": ALPHA },
    links: {},
    externalFiles: { [ext]: "# ext\n" },
    vaults: [
      { id: "va", path: ROOT_A, name: "demo-vault", available: true, last_opened_at: null, tab_count: 0 },
      { id: "vb", path: ROOT_B, name: "follow-vault-b", available: true, last_opened_at: 1, tab_count: 0 },
    ],
    ...(opts.session ? { sessions: { vb: { tabs: ["f00.md"], active: "f00.md" } } } : {}),
    switchTo: b as VaultFixture & { root: string },
  };
  await stubTauri(page, a);
  await page.goto("/");
  await page.locator('.ft-row[title="alpha.md"]').click();
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await page.keyboard.type(ext);
  await page.keyboard.press("Enter");
  await expect(page.locator(".tab.is-active.is-readonly")).toHaveCount(1);
  await page.locator(".tab.is-readonly").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Switch to Its Vault and Reveal…", exact: true }).click();
  await expect(page.locator(".ft-vault-name")).toHaveText("follow-vault-b");
  return target;
}

/** 目标行的落点读数：在场、是否唯一当前行、是否完整落在左栏滚动容器的可视区内。 */
export async function rowLanding(page: Page, path: string) {
  return page.evaluate((p) => {
    const row = document.querySelector<HTMLElement>(`.ft-item[data-path="${CSS.escape(p)}"] > .ft-row`);
    const pane = document.querySelector<HTMLElement>(".tree-pane");
    const r = row?.getBoundingClientRect();
    const s = pane?.getBoundingClientRect();
    return {
      present: row !== null && row.offsetParent !== null,
      current: [...document.querySelectorAll<HTMLElement>(".ft-row.is-current")].map((e) => e.closest<HTMLElement>(".ft-item")?.dataset.path ?? "?"),
      inView: r !== undefined && s !== undefined && r.height > 0 && r.top >= s.top - 0.5 && r.bottom <= s.bottom + 0.5,
    };
  }, path);
}

const A_MATRIX: Array<Parameters<typeof followVault>[0]> = [];
for (const depth of [0, 2]) {
  for (const below of [false, true]) {
    for (const lazy of depth === 0 ? [false] : [false, true]) {
      for (const session of [false, true]) {
        A_MATRIX.push({ depth, below, lazy, session, restoreDelayMs: session ? 300 : undefined });
      }
    }
  }
}

for (const opts of A_MATRIX) {
  const name = `depth=${opts.depth} ${opts.below ? "首屏外" : "首屏内"} ${opts.lazy ? "惰性祖先" : "普通祖先"} ${opts.session ? "有会话恢复" : "无会话"}`;
  test(`切换并定位：目标行唯一当前且在视口内（${name}）`, async ({ page }) => {
    const target = await switchAndReveal(page, opts);
    const base = target.split("/").pop()!;
    // 恢复收尾后目标以普通标签打开并成为前台（change open-file-on-vault-reveal-dec14）
    await expect(page.locator(".tab.is-active .tab-name")).toHaveText(base);
    await expect.poll(() => rowLanding(page, target), { timeout: 3000 }).toEqual({ present: true, current: [target], inView: true });
    // 稳定后再读一次：落点不是一闪而过（会话恢复 / 打开的迟到回调 MUST NOT 把它冲掉）
    await page.waitForTimeout(500);
    expect(await rowLanding(page, target)).toEqual({ present: true, current: [target], inView: true });
  });
}
