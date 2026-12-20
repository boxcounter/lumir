import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  DEMO_VAULT,
  configApplied,
  externalDelete,
  externalWrite,
  fireFsEvent,
  stubTauri,
  type VaultListRow,
} from "./tauri-stub";
import { standardProviders } from "./provider-config";
// Guards: openspec:ui-design-system/提示条的纵向堆叠、同文本合并与瞬态数量上限
// Guards: openspec:ui-design-system/提示条的读屏语义

// change propose-toast-stack-dec11：同一 pane 的提示条纵向堆叠、同文本合并、瞬态上限、读屏语义。
//
// 判据分层：纯逻辑（时长映射 / 合并键 / 收起次序）在 tests/unit/toast-stack.test.ts；本场景判**真 DOM
// 几何与结构**（chromium，结构 / 计算属性断言，不新增像素基线）：
//   - 三条不同的常驻提示矩形两两不相交、按钮中心点命中自身、间距 8、最新的贴原角落；
//   - 单条提示条的几何与「旧规则克隆」逐值相等：克隆体用改前的 position / bottom / right / max-width
//     内联样式挂在同一个 .editor-pane 里，与真提示条比 getBoundingClientRect——不依赖字体，机器无关；
//   - 合并 ×N 与计时重置（假时钟）、瞬态上限、常驻 / 带动作不被收起、分栏各自堆叠；
//   - 堆叠容器先于任何提示条存在且是 live region；容器空白处不拦截鼠标。
// 真机 WKWebView 的同一链路归 scripts/acceptance/scenarios/（提示条堆叠场景）。

const CODE_A = "示例 代码.ts";
const CODE_B = "第二 代码.ts";
const CODE_LINES = Array.from({ length: 12 }, (_, i) => "const line" + (i + 1) + " = " + (i + 1) + ";");
const CODE_DOC = CODE_LINES.join("\n") + "\n";

const REGISTRY: VaultListRow[] = [
  { id: "vault-gone", path: "/Volumes/ext/gone", name: "gone", available: false, last_opened_at: null, tab_count: 0 },
  { id: "fixture-vault", path: "/Users/alex/demo-vault", name: "demo-vault", available: true, last_opened_at: 1757000002000, tab_count: 2 },
  { id: "fixture-vault-b", path: "/Users/alex/notes-vault", name: "notes-vault", available: true, last_opened_at: 1757000001000, tab_count: 0 },
];

const VAULT = {
  ...DEMO_VAULT,
  files: { ...DEMO_VAULT.files, [CODE_A]: CODE_DOC, [CODE_B]: CODE_DOC },
  entries: [
    ...DEMO_VAULT.entries,
    { path: CODE_A, kind: "file" as const, size: CODE_DOC.length, mtime_ms: 0 },
    { path: CODE_B, kind: "file" as const, size: CODE_DOC.length, mtime_ms: 0 },
  ],
};

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  right: number;
  bottom: number;
}

function toastBoxes(page: Page, scope = ".lumir-toast"): Promise<Array<Box & { text: string }>> {
  return page.evaluate((selector) => {
    return [...document.querySelectorAll<HTMLElement>(selector)].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, text: el.textContent ?? "" };
    });
  }, scope);
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
}

async function bootCode(page: Page, theme: "light" | "eink" = "light", extra: Record<string, unknown> = {}): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { line_numbers: "on" }, ...extra });
  await page.goto("/");
  await page.locator('.ft-row[title="' + CODE_A + '"]').click();
  await expect(page.locator(".modeline-path")).toHaveText(CODE_A);
  await configApplied(page);
  if (theme === "eink") await page.evaluate(() => { document.documentElement.dataset.theme = "eink"; });
}

/** 行号 gutter 右键 → 复制菜单 → Enter 执行首项「复制相对路径」→ 一条瞬态 success 提示（文案含行号，行号不同则文案不同）。 */
async function copyLine(page: Page, line: number, pane = 0): Promise<void> {
  // 提示条归**活跃 doc pane**：分栏时先点该 pane 的正文把它翻成活跃，再右键它的行号。
  if ((await page.locator(".editor-pane").count()) > 1) await page.locator(".editor-pane").nth(pane).locator(".cm-content").click();
  const number = page
    .locator(".editor-pane")
    .nth(pane)
    .locator(".cm-lineNumbers .cm-gutterElement")
    .filter({ hasText: new RegExp("^" + line + "$") });
  await number.first().click({ button: "right" });
  // change gutter-copy-menu-dec20：右键只弹菜单（不再直接写剪贴板）；首项是「复制相对路径」，
  // 打开即持焦首项，Enter 执行后菜单关闭并出现同一条 D947 success toast。
  const menu = page.locator(".lumir-gutter-copy-menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
}

/** 三条不同的常驻提示：外部修改（带动作）→ 保存冲突（带动作）→ 外部删除（无动作）。 */
async function makeThreeSticky(page: Page): Promise<void> {
  await page.locator('.ft-row[title="README.md"]').click();
  await expect(page.locator(".modeline-path")).toContainText("README.md");
  const content = page.locator(".cm-content");
  await content.click();
  await page.keyboard.type("ZZZ");
  await expect(page.locator(".modeline-path")).toContainText("未保存");
  await externalWrite(page, "README.md", "# External version\n");
  await fireFsEvent(page, [{ kind: "modified", path: "README.md", entry_kind: "file" }]);
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
  await page.keyboard.press("Meta+s");
  await expect(page.locator(".lumir-toast")).toHaveCount(2);
  await externalDelete(page, "README.md");
  await fireFsEvent(page, [{ kind: "deleted", path: "README.md", entry_kind: null }]);
  await expect(page.locator(".lumir-toast")).toHaveCount(3);
}

for (const theme of ["light", "eink"] as const) {
  test("三条不同的常驻提示纵向堆叠、互不相交、按钮命中自身 / " + theme, async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await stubTauri(page, DEMO_VAULT);
    await page.goto("/");
    await expect(page.locator(".ft-row").first()).toBeVisible();
    if (theme === "eink") await page.evaluate(() => { document.documentElement.dataset.theme = "eink"; });
    await makeThreeSticky(page);

    const boxes = await toastBoxes(page);
    expect(boxes).toHaveLength(3);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(intersects(boxes[i], boxes[j]), "第 " + (i + 1) + " 与第 " + (j + 1) + " 条提示条矩形相交").toBe(false);
      }
    }
    // 先出现的在上、后出现的在下；相邻间距 8（--sp-4）。
    expect(boxes[0].y).toBeLessThan(boxes[1].y);
    expect(boxes[1].y).toBeLessThan(boxes[2].y);
    expect(boxes[1].y - boxes[0].bottom).toBeCloseTo(8, 1);
    expect(boxes[2].y - boxes[1].bottom).toBeCloseTo(8, 1);
    // 最新的一条贴着原单条提示条所在的角落：距视口底 14 + 25（modeline）= 39、距右 16。
    const viewport = page.viewportSize()!;
    expect(viewport.height - boxes[2].bottom).toBeCloseTo(39, 1);
    expect(viewport.width - boxes[2].right).toBeCloseTo(16, 1);
    // 每条提示条里的第一个按钮（若有）中心点命中的就是它自己的提示条。
    const hits = await page.evaluate(() => {
      const toasts = [...document.querySelectorAll<HTMLElement>(".lumir-toast")];
      return toasts.map((toast, index) => {
        const target = toast.querySelector<HTMLElement>("button") ?? toast;
        const r = target.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { index, hitIndex: toasts.findIndex((other) => other.contains(hit)) };
      });
    });
    for (const hit of hits) expect(hit.hitIndex, "第 " + (hit.index + 1) + " 条的按钮被别的提示条挡住").toBe(hit.index);
  });
}

/** 旧规则克隆：改前提示条自己带的 position / bottom / right / max-width / z-index，挂在同一个 .editor-pane 里。 */
async function cloneGeometryDiff(page: Page): Promise<{ real: Box; clone: Box }> {
  return page.evaluate(() => {
    const real = document.querySelector<HTMLElement>(".lumir-toast-stack > .lumir-toast")!;
    const pane = real.closest(".editor-pane")!;
    const clone = real.cloneNode(true) as HTMLElement;
    clone.style.cssText =
      "position:absolute;bottom:var(--sp-7);right:var(--sp-8);max-width:70%;z-index:10;visibility:hidden;pointer-events:none";
    pane.append(clone);
    const box = (el: HTMLElement): Box => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const out = { real: box(real), clone: box(clone) };
    clone.remove();
    return out;
  });
}

for (const width of [1200, 700]) {
  test("单条提示条几何与旧规则逐值相等：瞬态 / 带动作自消 / 常驻带动作 / 常驻无动作 / " + width, async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width, height: 800 });
    const equal = async (label: string): Promise<void> => {
      await expect(page.locator(".lumir-toast")).toHaveCount(1);
      const { real, clone } = await cloneGeometryDiff(page);
      for (const key of ["x", "y", "w", "h", "right", "bottom"] as const) {
        expect(real[key], label + " 的 " + key).toBeCloseTo(clone[key], 2);
      }
    };
    // 1 瞬态（success）
    await bootCode(page);
    await copyLine(page, 1);
    await equal("瞬态");
    // 2 常驻无动作：外部删除
    await externalDelete(page, CODE_A);
    await fireFsEvent(page, [{ kind: "deleted", path: CODE_A, entry_kind: null }]);
    await expect(page.locator(".lumir-toast[data-sticky-text]")).toHaveCount(1);
    await page.waitForFunction(() => document.querySelectorAll(".lumir-toast").length === 1, undefined, { timeout: 6000 });
    await equal("常驻无动作");
    // 3 带动作的自动消失：移除 vault 的「撤销」
    await stubTauri(page, { ...DEMO_VAULT, vaults: REGISTRY.map((row) => ({ ...row })) });
    await page.goto("/");
    await expect(page.locator(".ft-row").first()).toBeVisible();
    await page.locator(".ft-vault").click();
    const rows = page.locator(".vault-row-wrap");
    await expect(rows).toHaveCount(3);
    await rows.nth(2).locator(".vault-row-del").click();
    await rows.nth(2).locator(".vault-row-confirm-yes").click();
    await equal("带动作自消");
    // 4 常驻带动作：保存冲突
    await stubTauri(page, { ...DEMO_VAULT, failures: { document_save: { code: "document_conflict", message: "x" } } });
    await page.goto("/");
    await page.locator('.ft-row[title="README.md"]').click();
    await page.locator(".cm-content").click();
    await page.keyboard.type("ZZZ");
    await page.keyboard.press("Meta+s");
    await equal("常驻带动作");
  });
}

test("同文本瞬态提示合并为 ×N，计时按最近一次重置（假时钟）", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await bootCode(page);
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  await copyLine(page, 3);
  const toast = page.locator(".lumir-toast");
  await expect(toast).toHaveCount(1);
  await expect(toast.locator(".toast-count")).toHaveCount(0);
  await page.clock.runFor(3000); // 距首次出现 3.0s（3.5s 档还没到期）
  await copyLine(page, 3);
  await expect(toast).toHaveCount(1);
  await expect(toast.locator(".toast-count")).toHaveText("×2");
  await page.clock.runFor(600); // 距首次 3.6s：旧计时已过期，仍在场说明计时被重置
  await expect(toast).toHaveCount(1);
  await copyLine(page, 3);
  await expect(toast.locator(".toast-count")).toHaveText("×3");
  await expect(toast).toHaveCount(1);
  await page.clock.runFor(3400); // 距最近一次 3.4s：还在
  await expect(toast).toHaveCount(1);
  await page.clock.runFor(200); // 距最近一次 3.6s：到期
  await expect(toast).toHaveCount(0);
});

test("语气不同或文案不同的提示不合并", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await bootCode(page);
  await copyLine(page, 1);
  await copyLine(page, 2);
  await expect(page.locator(".lumir-toast")).toHaveCount(2);
  await expect(page.locator(".toast-count")).toHaveCount(0);
});

test("瞬态上限 3：第 4 条出现时收起剩余时间最短的那条；常驻与带动作的不被收起也不计入", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await bootCode(page, "light", { vaults: REGISTRY.map((row) => ({ ...row })) });
  // 常驻无动作：外部删除当前文档
  await externalDelete(page, CODE_A);
  await fireFsEvent(page, [{ kind: "deleted", path: CODE_A, entry_kind: null }]);
  await expect(page.locator(".lumir-toast[data-sticky-text]")).toHaveCount(1);
  // 带动作的自动消失：移除 vault 的「撤销」
  await page.locator(".ft-vault").click();
  const rows = page.locator(".vault-row-wrap");
  await expect(rows).toHaveCount(3);
  await rows.nth(2).locator(".vault-row-del").click();
  await rows.nth(2).locator(".vault-row-confirm-yes").click();
  await expect(page.locator(".lumir-toast")).toHaveCount(2);
  await page.keyboard.press("Escape");
  // 4 条互异的瞬态
  for (const line of [1, 2, 3, 4]) {
    await copyLine(page, line);
    await page.waitForTimeout(40);
  }
  const texts = (await toastBoxes(page)).map((box) => box.text);
  expect(texts.filter((text) => text.includes("示例 代码.ts:")).sort()).toEqual([
    "✓已复制 示例 代码.ts:2",
    "✓已复制 示例 代码.ts:3",
    "✓已复制 示例 代码.ts:4",
  ]);
  expect(texts.some((text) => text.includes("外部删除"))).toBe(true); // 常驻在场
  expect(texts.some((text) => text.includes("已从列表移除"))).toBe(true); // 带动作在场
  expect(texts).toHaveLength(5);
});

test("分栏：每个 pane 各自一个堆叠，提示条落在发起它的 pane 内，上限各自计算", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, {
    ...VAULT,
    config: { line_numbers: "on", keys: { F2: "pane.split" } },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="' + CODE_A + '"]').click();
  await configApplied(page);
  await page.keyboard.press("F2");
  await expect(page.locator(".editor-pane")).toHaveCount(2);
  await page.locator('.ft-row[title="' + CODE_B + '"]').click();
  await expect(page.locator(".modeline-path")).toHaveText(CODE_B);
  await expect(page.locator(".editor-pane .lumir-toast-stack")).toHaveCount(2);
  for (const pane of [0, 1]) {
    await expect(page.locator(".editor-pane").nth(pane).locator(".cm-lineNumbers")).toBeVisible();
    for (const line of [1, 2, 3]) {
      await copyLine(page, line, pane);
      await page.waitForTimeout(30);
    }
  }
  const panes = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".editor-pane")].map((pane) => {
      const r = pane.getBoundingClientRect();
      const toasts = [...pane.querySelectorAll<HTMLElement>(".lumir-toast")].map((el) => {
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, right: b.right, bottom: b.bottom };
      });
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, toasts };
    }),
  );
  expect(panes).toHaveLength(2);
  for (const pane of panes) {
    expect(pane.toasts, "每个 pane 里有 3 条（上限各自计算，不被另一个 pane 的提示挤占）").toHaveLength(3);
    for (const toast of pane.toasts) {
      expect(toast.x).toBeGreaterThanOrEqual(pane.x - 0.5);
      expect(toast.right).toBeLessThanOrEqual(pane.right + 0.5);
      expect(toast.bottom).toBeLessThanOrEqual(pane.bottom + 0.5);
      expect(toast.y).toBeGreaterThanOrEqual(pane.y - 0.5);
    }
  }
});

test("堆叠容器先于任何提示条存在且是 live region；容器空白处不拦截鼠标", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, DEMO_VAULT);
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  // 还没有任何提示条时，容器已在场
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  const stack = page.locator(".editor-pane > .lumir-toast-stack");
  await expect(stack).toHaveCount(1);
  await expect(stack).toHaveAttribute("role", "status");
  await expect(stack).toHaveAttribute("aria-atomic", "false");
  // 三条宽度不同的提示：容器宽 = 最宽那条；比窄的那几条更靠左的容器空白处，点击必须穿透到下面
  await makeThreeSticky(page);
  const probe = await page.evaluate(() => {
    const container = document.querySelector<HTMLElement>(".lumir-toast-stack")!;
    const c = container.getBoundingClientRect();
    const toasts = [...container.querySelectorAll<HTMLElement>(".lumir-toast")].map((el) => el.getBoundingClientRect());
    // 找一条比容器窄的提示条，取它左侧、仍在容器盒内的空白点
    const narrow = toasts.find((r) => r.left - c.left > 24);
    if (narrow === undefined) return { found: false as const };
    const x = c.left + 8;
    const y = narrow.top + narrow.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { found: true as const, insideStack: hit !== null && container.contains(hit), tag: hit?.className ?? "" };
  });
  expect(probe.found, "夹具里要有一条比容器窄的提示条").toBe(true);
  if (probe.found) expect(probe.insideStack, "容器空白处命中了容器自身：" + probe.tag).toBe(false);
});

test("无动作的常驻提示重复出现合并为 ×2；带动作的常驻提示仍按文案去重、不显示计数", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="' + CODE_A + '"]').click();
  await expect(page.locator(".modeline-path")).toHaveText(CODE_A);
  await externalDelete(page, CODE_A);
  await fireFsEvent(page, [{ kind: "deleted", path: CODE_A, entry_kind: null }]);
  await expect(page.locator(".lumir-toast[data-sticky-text]")).toHaveCount(1);
  await fireFsEvent(page, [{ kind: "deleted", path: CODE_A, entry_kind: null }]);
  await expect(page.locator(".lumir-toast[data-sticky-text]")).toHaveCount(1);
  await expect(page.locator(".lumir-toast .toast-count")).toHaveText("×2");
});

test("带动作的常驻提示（保存冲突）连按两次保存只有一条、没有计数", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, { ...DEMO_VAULT, failures: { document_save: { code: "document_conflict", message: "x" } } });
  await page.goto("/");
  await page.locator('.ft-row[title="README.md"]').click();
  await page.locator(".cm-content").click();
  await page.keyboard.type("ZZZ");
  await page.keyboard.press("Meta+s");
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
  await page.keyboard.press("Meta+s");
  await page.waitForTimeout(150);
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
  await expect(page.locator(".toast-count")).toHaveCount(0);
});

test("既有交互不变：点击常驻提示本体即关闭", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="' + CODE_A + '"]').click();
  await externalDelete(page, CODE_A);
  await fireFsEvent(page, [{ kind: "deleted", path: CODE_A, entry_kind: null }]);
  const sticky = page.locator(".lumir-toast[data-sticky-text]");
  await expect(sticky).toHaveCount(1);
  await sticky.click();
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
});

const DUP_REGISTRY: VaultListRow[] = [
  { id: "vault-gone", path: "/Volumes/ext/gone", name: "gone", available: false, last_opened_at: null, tab_count: 0 },
  { id: "fixture-vault", path: "/Users/alex/demo-vault", name: "demo-vault", available: true, last_opened_at: 1757000003000, tab_count: 2 },
  { id: "notes-a", path: "/Users/alex/a/notes-vault", name: "notes-vault", available: true, last_opened_at: 1757000002000, tab_count: 0 },
  { id: "notes-b", path: "/Users/alex/b/notes-vault", name: "notes-vault", available: true, last_opened_at: 1757000001000, tab_count: 0 },
];

async function removeVaultRow(page: Page, name: string): Promise<void> {
  const rows = page.locator(".vault-row-wrap").filter({ hasText: name });
  await rows.first().locator(".vault-row-del").click();
  await rows.first().locator(".vault-row-confirm-yes").click();
}

test("带动作的自动消失提示：同文案再次出现另成一条，不合并、不显示计数", async ({ page }) => {
  await stubTauri(page, { ...DEMO_VAULT, vaults: DUP_REGISTRY.map((row) => ({ ...row })) });
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await page.locator(".ft-vault").click();
  await expect(page.locator(".vault-row-wrap")).toHaveCount(4);
  await removeVaultRow(page, "notes-vault");
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
  await removeVaultRow(page, "notes-vault");
  await expect(page.locator(".lumir-toast")).toHaveCount(2);
  const texts = (await toastBoxes(page)).map((box) => box.text);
  expect(texts[0]).toBe(texts[1]); // 两条文案完全相同（同名两个 vault）
  await expect(page.locator(".toast-count")).toHaveCount(0);
});

test("动作钮点击：提示条移除并执行回调（撤销移除 vault）", async ({ page }) => {
  await stubTauri(page, { ...DEMO_VAULT, vaults: DUP_REGISTRY.map((row) => ({ ...row })) });
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await page.locator(".ft-vault").click();
  await expect(page.locator(".vault-row-wrap")).toHaveCount(4);
  await removeVaultRow(page, "gone");
  await expect(page.locator(".vault-row-wrap")).toHaveCount(3);
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
  await page.locator(".lumir-toast .toast-action").click();
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  // 回调真的执行了：被移除的 vault 回到注册表（关掉浮层再打开，重新拉取后 4 行）
  await page.keyboard.press("Escape");
  await page.locator(".ft-vault").click();
  await expect(page.locator(".vault-row-wrap")).toHaveCount(4);
});

test("被上限收起的提示不留悬空计时：之后对已移除元素不再有 remove 调用（假时钟）", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    const w = window as unknown as { __toastRemoves: number };
    w.__toastRemoves = 0;
    const original = Element.prototype.remove;
    Element.prototype.remove = function (this: Element): void {
      if (this.classList?.contains("lumir-toast")) w.__toastRemoves += 1;
      original.call(this);
    };
  });
  await bootCode(page);
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  for (const line of [1, 2, 3, 4]) {
    await copyLine(page, line);
    // 剪贴板写入是真实异步：提示条在写入 resolve 之后才出现，逐条等它上屏再推进假时钟
    await expect(page.locator(".lumir-toast").filter({ hasText: "示例 代码.ts:" + line })).toHaveCount(1);
    await page.clock.runFor(50);
  }
  await expect(page.locator(".lumir-toast")).toHaveCount(3);
  expect(await page.evaluate(() => (window as unknown as { __toastRemoves: number }).__toastRemoves)).toBe(1); // 被收起的那一条
  await page.clock.runFor(10_000); // 剩下 3 条各自到期
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  // 4 条各被移除一次；被收起那条的计时若没取消，会再对它调一次 remove（共 5）
  expect(await page.evaluate(() => (window as unknown as { __toastRemoves: number }).__toastRemoves)).toBe(4);
});

test("harness pane 与 doc pane 各自一个堆叠，提示条落在发起它的 pane 内", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, { ...VAULT, config: { line_numbers: "on" } });
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, standardProviders());
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const original = internals.invoke;
    internals.invoke = async (cmd: string, args: unknown) => {
      if (cmd === "harness_write_image") {
        throw { code: "harness_attachment_dir_failed", message: "stub", params: { reason: "合成失败" } };
      }
      if (cmd === "harness_state") {
        return JSON.stringify({ messages: [], usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approval: null, warn_ctx_pct: 85 });
      }
      const result = await original(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: w.__VISUAL_PROVIDERS,
          permissions: { allow: [], deny: [] },
          loop_max: 8,
          warn_ctx_pct: 85,
          auto_compact: true,
        };
      }
      return result;
    };
  });
  await page.goto("/");
  await page.locator('.ft-row[title="' + CODE_A + '"]').click();
  await expect(page.locator(".modeline-path")).toHaveText(CODE_A);
  await configApplied(page);
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator(".editor-pane")).toHaveCount(2);
  // 两个 pane 的堆叠容器都在装配时就位，此刻还没有任何提示条
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  await expect(page.locator(".editor-pane > .lumir-toast-stack")).toHaveCount(2);
  // harness pane 里：贴图落盘失败 → 面板发起的提示（归 harness pane）
  await page.locator(".lumir-hp-composer").evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "paste.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  });
  // doc pane 里：行号右键复制 → 文档发起的提示（归活跃 doc pane）
  await page.locator(".editor-pane").nth(0).locator(".cm-content").click();
  await copyLine(page, 1);
  await expect(page.locator(".lumir-toast")).toHaveCount(2);
  const panes = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".editor-pane")].map((pane) => {
      const r = pane.getBoundingClientRect();
      return {
        harness: pane.querySelector(".lumir-harness") !== null,
        x: r.x,
        right: r.right,
        bottom: r.bottom,
        toasts: [...pane.querySelectorAll<HTMLElement>(".lumir-toast")].map((el) => {
          const b = el.getBoundingClientRect();
          return { x: b.x, right: b.right, bottom: b.bottom, text: el.textContent ?? "" };
        }),
      };
    }),
  );
  expect(panes.filter((pane) => pane.harness)).toHaveLength(1);
  for (const pane of panes) {
    expect(pane.toasts, "每个 pane 里恰有 1 条提示").toHaveLength(1);
    const toast = pane.toasts[0];
    expect(toast.x).toBeGreaterThanOrEqual(pane.x - 0.5);
    expect(toast.right).toBeLessThanOrEqual(pane.right + 0.5);
    expect(toast.bottom).toBeLessThanOrEqual(pane.bottom + 0.5);
  }
  expect(panes.find((pane) => pane.harness)!.toasts[0].text).toContain("附件目录");
});
