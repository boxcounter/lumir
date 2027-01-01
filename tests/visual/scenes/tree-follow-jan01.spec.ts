import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:vault-workspace/外部文件所属 vault 的解析与切换
// Guards: openspec:file-tree/在树中定位路径
// Guards: openspec:multi-tabs/文件树联动与空态
// Guards: openspec:file-tree/vault 根的新建入口

// 左栏跟随（change tree-follow-jan01）。
//
// 一、「切换到它所属的 vault 并定位」的落点不变量（缺陷 A 的回归）：
//   任意 目标深度 × 目标在首屏内 / 首屏外 × 祖先普通 / 惰性 × 目标 vault 有无会话恢复（激活项
//   装载延迟）的组合，切换收尾后 MUST 同时成立：目标行在场、是**唯一**的当前行、完整落在左栏
//   可视区内、目标文件是前台标签。复现记录（修前这 12 格在 chromium 全绿，缺陷未在桩上复现）
//   见 openspec/changes/tree-follow-jan01/design.md §1。
//
// 二、打开文件时左栏自动跟随（需求 E）：前台文档变化时展开全部祖先、把该行滚进左栏视口、标成唯一
//   当前行；惰性目录下的文件同样跟随（Alex 2027-01-01 裁决「去掉例外，全部跟随」）；同一前台的
//   重复同步 MUST NOT 把用户手动折叠的目录拽回展开。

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


test("切换并定位：不显示档（.git 下）的文件 ⇒ 静默空动作（不半截展开、无当前行、无提示）", async ({ page }) => {
  const b = followVault({ depth: 0, below: false, lazy: false }).fixture;
  // 不显示档的条目不在枚举里（fs-io「全类型递归枚举」），只在磁盘上：files 里有，entries 里没有
  (b.files as Record<string, string>)[".git/notes.md"] = TARGET_TEXT;
  const ext = `${ROOT_B}/.git/notes.md`;
  await stubTauri(page, {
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
    switchTo: b as VaultFixture & { root: string },
  } as VaultFixture);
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
  await page.waitForTimeout(500);
  await expect(page.locator('.ft-item[data-path=".git"]')).toHaveCount(0);
  await expect(page.locator(".ft-row.is-current")).toHaveCount(0);
  await expect(page.locator(".ft-caret.is-open")).toHaveCount(0);
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 二、自动跟随
// ---------------------------------------------------------------------------

const DOC = "# Doc\n\nFOLLOW-DOC\n";

/** 单 vault：60 个根级目录把 `zz/` 挤到首屏外；`zz/sub/deep.md` 两层深；`lz` 是惰性目录。 */
function followSingleVault(): VaultFixture {
  const entries: Entry[] = [];
  for (let i = 0; i < 60; i++) entries.push({ path: `d${String(i).padStart(2, "0")}`, kind: "dir", size: 0, mtime_ms: 0 });
  entries.push(
    { path: "lz", kind: "dir", size: 0, mtime_ms: 0, lazy: true },
    { path: "zz", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "zz/sub", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "zz/sub/deep.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "a.md", kind: "file", size: DOC.length, mtime_ms: 0 },
  );
  // 目标之下再垫 40 行根级文件：左栏滚动不到底，「居中」落点才可达（否则只能贴底，断言无区分度）。
  for (let i = 0; i < 40; i++) entries.push({ path: `r${String(i).padStart(2, "0")}.md`, kind: "file", size: DOC.length, mtime_ms: 0 });
  return {
    root: ROOT_A,
    vault_id: "va",
    entries,
    files: { "zz/sub/deep.md": DOC, "a.md": DOC, "lz/inner/hidden.md": DOC },
    directoryEntries: {
      lz: [{ path: "lz/inner", kind: "dir", size: 0, mtime_ms: 0, lazy: true }],
      "lz/inner": [{ path: "lz/inner/hidden.md", kind: "file", size: DOC.length, mtime_ms: 0, lazy: true }],
    },
    links: {},
  } as VaultFixture;
}

async function quickOpen(page: Page, path: string): Promise<void> {
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await page.locator(".lumir-qo-input").fill(path);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
}

const LANDED = (path: string) => ({ present: true, current: [path], inView: true });

/** 惰性文件的存在探测（`fs_paths_exist`）：通用桩不认这条命令，照 quick-open.spec.ts 的先例在页面里
 *  包一层 invoke，只回答 `present` 里的路径。 */
async function stubPathsExist(page: Page, present: string[]): Promise<void> {
  await page.evaluate((present) => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (...args: any[]) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = async (cmd: string, args?: { paths?: string[] }, ...rest: unknown[]) => {
      if (cmd !== "fs_paths_exist") return inner(cmd, args, ...rest);
      return (args?.paths ?? []).filter((path) => present.includes(path));
    };
  }, present);
}

test("自动跟随：打开折叠目录里、首屏外的文件 ⇒ 祖先展开、行进视口、唯一当前行", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await expect(page.locator('.ft-item[data-path="zz/sub/deep.md"]')).toHaveCount(0);
  await quickOpen(page, "zz/sub/deep.md");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("deep.md");
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
});

test("自动跟随：切换标签 ⇒ 左栏跟到新前台（被滚走 / 被折叠的也拉回来）", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await quickOpen(page, "zz/sub/deep.md");
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
  // 第二个标签：根级 a.md（排在全部目录之后，首屏外）；⌘-点击不可达（行在首屏外），走快速打开
  await quickOpen(page, "a.md");
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect.poll(() => rowLanding(page, "a.md")).toEqual(LANDED("a.md"));
  // 用户把 zz 折起来、把左栏滚回顶部，再切回 deep.md 的标签
  await page.locator('.ft-item[data-path="zz"] > .ft-row').click();
  await expect(page.locator('.ft-item[data-path="zz/sub/deep.md"] > .ft-row')).toBeHidden();
  await page.locator(".tree-pane").evaluate((el) => (el.scrollTop = 0));
  await page.locator(".tab-open", { hasText: "deep.md" }).click();
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
});

test("自动跟随：惰性目录下的文件同样跟随（按需取数后展开）", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await stubPathsExist(page, ["lz/inner/hidden.md"]);
  await quickOpen(page, "lz/inner/hidden.md");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("hidden.md");
  await expect.poll(() => rowLanding(page, "lz/inner/hidden.md")).toEqual(LANDED("lz/inner/hidden.md"));
  const invokes = await page.evaluate(() => (window as unknown as { __invokes: string[] }).__invokes);
  expect(invokes.filter((c) => c === "fs_scan_dir").length, "惰性两层各取一次").toBeGreaterThanOrEqual(2);
});

test("自动跟随：同一前台的重复同步不把手动折叠拽回（只在前台变化时跟随）", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await quickOpen(page, "zz/sub/deep.md");
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
  await page.locator('.ft-item[data-path="zz"] > .ft-row').click();
  const row = page.locator('.ft-item[data-path="zz/sub/deep.md"] > .ft-row');
  await expect(row).toBeHidden();
  // 同一前台再经同步点一次：Pin / Unpin（右键菜单）只改 pin 状态并触发 syncActiveDocument
  for (const label of ["Pin Tab", "Unpin Tab"]) {
    await page.locator(".tab", { hasText: "deep.md" }).click({ button: "right" });
    await page.getByRole("menuitem", { name: label, exact: true }).click();
  }
  await page.waitForTimeout(300);
  await expect(row).toBeHidden();
});


// ---------------------------------------------------------------------------
// 三、定位落点（Alex 2027-01-01 裁决「看不见就滚到正中间吧」）：目标行完整在左栏可视区内 ⇒ 不动；
//   否则 ⇒ 滚到左栏垂直居中。菜单定位、自动跟随、目录定位同一条（src/tree.ts 的 scrollTreeRowIntoView）。
// ---------------------------------------------------------------------------

/** 目标行中心相对左栏可视区中线的偏移（px）与左栏滚动位置。 */
async function centerOffset(page: Page, path: string) {
  return page.evaluate((p) => {
    const row = document.querySelector<HTMLElement>(`.ft-item[data-path="${CSS.escape(p)}"] > .ft-row`)!;
    const pane = document.querySelector<HTMLElement>(".tree-pane")!;
    const r = row.getBoundingClientRect();
    const s = pane.getBoundingClientRect();
    const maxScroll = pane.scrollHeight - pane.clientHeight;
    return {
      offset: Math.round((r.top + r.height / 2) - (s.top + pane.clientHeight / 2)),
      scrollTop: Math.round(pane.scrollTop),
      // 滚动到头时居中不可达：落点以「贴着可达的一端」为准
      atEdge: pane.scrollTop <= 0.5 || pane.scrollTop >= maxScroll - 0.5,
    };
  }, path);
}

test("落点：自动跟随到首屏外的行 ⇒ 行中心落在左栏中线 ±1 行高内", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await quickOpen(page, "zz/sub/deep.md");
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
  const c = await centerOffset(page, "zz/sub/deep.md");
  expect(c.atEdge, "现场须可居中（不贴滚动两端），否则断言无区分度").toBe(false);
  expect(Math.abs(c.offset), `行中心到中线的偏移 ${c.offset}px`).toBeLessThanOrEqual(25);
});

test("落点：菜单定位到首屏外的行 ⇒ 同样居中", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await quickOpen(page, "zz/sub/deep.md");
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
  // 把现场还回去：折起祖先、滚回顶部；再开一个根级标签让前台离开目标
  await page.locator('.ft-item[data-path="zz"] > .ft-row').click();
  await page.locator(".tree-pane").evaluate((el) => (el.scrollTop = 0));
  await page.locator(".tab", { hasText: "deep.md" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reveal in File Tree", exact: true }).click();
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
  const c = await centerOffset(page, "zz/sub/deep.md");
  expect(c.atEdge).toBe(false);
  expect(Math.abs(c.offset), `行中心到中线的偏移 ${c.offset}px`).toBeLessThanOrEqual(25);
});

test("落点：目标行已完整在可视区内 ⇒ 左栏一个像素都不动", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await quickOpen(page, "zz/sub/deep.md");
  await expect.poll(() => rowLanding(page, "zz/sub/deep.md")).toEqual(LANDED("zz/sub/deep.md"));
  // 把左栏往下多滚一点，让目标行仍完整可见但不在中线上
  await page.locator(".tree-pane").evaluate((el) => (el.scrollTop += 120));
  const before = await centerOffset(page, "zz/sub/deep.md");
  expect(Math.abs(before.offset), "现场：目标行已偏离中线").toBeGreaterThan(60);
  expect((await rowLanding(page, "zz/sub/deep.md")).inView, "现场：目标行仍完整可见").toBe(true);
  await page.locator(".tab", { hasText: "deep.md" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reveal in File Tree", exact: true }).click();
  await page.waitForTimeout(300);
  expect((await centerOffset(page, "zz/sub/deep.md")).scrollTop).toBe(before.scrollTop);
});


// ---------------------------------------------------------------------------
// 四、长列表尾部空白（Alex 2027-01-01 裁决「一起做，底部留3行空白」）：列表长到需要滚动时，滚到底后
//   末行下缘到滚动容器底 ≥ 3 行高；这段空白右键弹根级菜单（与树头部同一判据）。列表比 pane 短时不变。
// ---------------------------------------------------------------------------

/** 滚到底后的读数：末行下缘到左栏可视区底的距离、行高 token 的计算值、左栏是否可滚。 */
async function tailGap(page: Page) {
  return page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>(".tree-pane")!;
    pane.scrollTop = pane.scrollHeight;
    const rows = [...document.querySelectorAll<HTMLElement>(".filetree .ft-row")].filter((r) => r.offsetParent !== null);
    const last = rows[rows.length - 1].getBoundingClientRect();
    const box = pane.getBoundingClientRect();
    const view = { left: box.left, bottom: box.top + pane.clientTop + pane.clientHeight };
    const rowH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--layout-tree-row-h"));
    return { gap: view.bottom - last.bottom, rowH, scrolls: pane.scrollHeight > pane.clientHeight + 1, lastBottom: last.bottom, viewBottom: view.bottom, viewLeft: view.left };
  });
}

test("长列表：滚到底后末行下缘到左栏底 ≥ 3 行高（行高按 token 计）", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  const t = await tailGap(page);
  expect(t.scrolls, "现场：列表长于左栏").toBe(true);
  expect(t.rowH, "行高 token 可读").toBeGreaterThan(0);
  expect(t.gap, `末行下缘到左栏底 ${t.gap}px，行高 ${t.rowH}px`).toBeGreaterThanOrEqual(3 * t.rowH - 0.5);
});

test("长列表尾部空白右键 ⇒ 根级菜单（新建文件 / 新建子目录）", async ({ page }) => {
  await stubTauri(page, followSingleVault());
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  const t = await tailGap(page);
  // 点在末行下缘之下 2 个行高处：新尾部空白（3 行高）里有这一点；旧 12px 底距时这一点已在左栏可视区
  // 之外（落到 modeline 上），不会弹根级菜单——断言因此对「改回旧底距」必红。
  const y = Math.round(t.lastBottom + 2 * t.rowH);
  expect(y, "点击点须在左栏可视区内").toBeLessThan(t.viewBottom - 1);
  await page.mouse.click(t.viewLeft + 60, y, { button: "right" });
  const items = page.locator(".ft-menu .ft-menu-item");
  await expect(items).toHaveText(["新建文件…", "新建子目录…"]);
});

test("短列表：列表加上尾部空白仍短于 pane 时不出现滚动", async ({ page }) => {
  await stubTauri(page, {
    root: ROOT_A,
    vault_id: "va",
    entries: [{ path: "a.md", kind: "file", size: DOC.length, mtime_ms: 0 }, { path: "b.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "a.md": DOC, "b.md": DOC },
    links: {},
  } as VaultFixture);
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  const s = await page.locator(".tree-pane").evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
  expect(s.sh, "短列表不出现滚动").toBeLessThanOrEqual(s.ch + 1);
});

/** n 个根级文件的 vault（尾部空白边界用）。 */
function rootFiles(n: number): VaultFixture {
  const entries: Entry[] = [];
  const files: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    const p = `f${String(i).padStart(3, "0")}.md`;
    entries.push({ path: p, kind: "file", size: DOC.length, mtime_ms: 0 });
    files[p] = DOC;
  }
  return { root: ROOT_A, vault_id: "va", entries, files, links: {} } as VaultFixture;
}

test("边界（评审 r1 P2-2）：行比 pane 短、但差不到 3 行 ⇒ 出现滚动，滚到底尾部空白 ≥ 3 行高", async ({ page }) => {
  // 第一遍量几何：2 个文件时末行下缘相对左栏可视区上缘的位置、行高与可视高
  await stubTauri(page, rootFiles(2));
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  const g = await page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>(".tree-pane")!;
    const rows = [...document.querySelectorAll<HTMLElement>(".filetree .ft-row")];
    const top = pane.getBoundingClientRect().top + pane.clientTop;
    const rowH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--layout-tree-row-h"));
    return { last: rows[rows.length - 1].getBoundingClientRect().bottom - top, rowH, ch: pane.clientHeight };
  });
  // 让行的总高落在 pane 高 − 2 行处：列表本身比 pane 短 2 行，加上 3 行空白就超出
  const n = 2 + Math.floor((g.ch - 2 * g.rowH - g.last) / g.rowH);
  await stubTauri(page, rootFiles(n));
  await page.goto("/");
  await expect(page.locator(".ft-row")).toHaveCount(n);
  const before = await page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>(".tree-pane")!;
    const rows = [...document.querySelectorAll<HTMLElement>(".filetree .ft-row")];
    const top = pane.getBoundingClientRect().top + pane.clientTop;
    return { last: rows[rows.length - 1].getBoundingClientRect().bottom - top, ch: pane.clientHeight };
  });
  expect(before.last, "现场：行本身比左栏短").toBeLessThan(before.ch);
  expect(before.ch - before.last, "现场：差距不到 3 行").toBeLessThan(3 * g.rowH);
  const t = await tailGap(page);
  expect(t.scrolls, "加上尾部空白后可滚").toBe(true);
  expect(t.gap).toBeGreaterThanOrEqual(3 * t.rowH - 0.5);
});


// ---------------------------------------------------------------------------
// 五、树点击发起的打开（评审 r2 N-1）：左栏底部被裁掉一截的行，单击打开后只把被裁的那一截补进来
//   （nearest），不整行滚走；150ms 内点两下（双击节奏），打开的仍是同一个文件。
// ---------------------------------------------------------------------------

/** 把第一个被左栏底边裁掉一截的根级文件行找出来（左栏不滚动的初始现场）。 */
async function clippedRow(page: Page) {
  return page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>(".tree-pane")!;
    const bottom = pane.getBoundingClientRect().top + pane.clientTop + pane.clientHeight;
    for (const row of document.querySelectorAll<HTMLElement>(".filetree .ft-row")) {
      const r = row.getBoundingClientRect();
      if (r.top < bottom - 4 && r.bottom > bottom + 1) {
        return { path: row.closest<HTMLElement>(".ft-item")!.dataset.path!, x: r.left + 30, y: Math.round((r.top + bottom) / 2), clipped: r.bottom - bottom, scrollTop: pane.scrollTop };
      }
    }
    return null;
  });
}

test("树点击半露的行 ⇒ scrollTop 的变化不超过被裁掉的高度；双击打开的仍是同一个文件", async ({ page }) => {
  await stubTauri(page, rootFiles(80));
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  const c = await clippedRow(page);
  expect(c, "现场：左栏底部有一行被裁掉一截").not.toBeNull();
  await page.mouse.click(c!.x, c!.y);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText(c!.path);
  await expect(page.locator(`.ft-item[data-path="${c!.path}"] > .ft-row`)).toHaveClass(/is-current/);
  await page.waitForTimeout(300);
  const after = await page.locator(".tree-pane").evaluate((el) => el.scrollTop);
  expect(after - c!.scrollTop, `scrollTop 变化 ${after - c!.scrollTop}px，被裁 ${c!.clipped.toFixed(1)}px`).toBeLessThanOrEqual(c!.clipped + 1);
  expect(after - c!.scrollTop).toBeGreaterThanOrEqual(0);

  // 双击节奏：重新进场，两下间隔 150ms
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  const d = await clippedRow(page);
  await page.mouse.click(d!.x, d!.y);
  await page.waitForTimeout(150);
  await page.mouse.click(d!.x, d!.y);
  await page.waitForTimeout(300);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText(d!.path);
  await expect(page.locator(".tab")).toHaveCount(1);
});
