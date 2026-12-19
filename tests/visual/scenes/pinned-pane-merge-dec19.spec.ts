import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:pane-layout/会话所有权——移动标签，非复制
// Guards: openspec:multi-tabs/pin 标签的固定位置与生命周期

// 并 pane 时的 pin 顺序（change add-pinned-tabs-dec19，评审 P3-1；Alex 2026-12-19 裁决 P2-1）：
// 左 pane（root）的 pin 在前、并进来的 pin 追加在后，未 pin 标签同向（左在前）——
// **收起左 pane 与收起右 pane 结果相同**，不随「幸存的是哪一个」而变。
// 本场景是 closeActivePane 的 pin 合并分支的唯一机器判定（main.ts 不在单测面）。
// pane.split / pane.other / pane.close 默认不绑键，场景经 [keys] 绑 F2 / F4 / F3（与 m320 同一通道）。

const NAMES = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta"];
const body = (n: string): string => `# ${n} 标题\n\n${n} 的第一段。\n`;
const VAULT: VaultFixture = {
  entries: NAMES.map((n) => ({ path: `${n}.md`, kind: "file" as const, size: body(n).length, mtime_ms: 0 })),
  files: Object.fromEntries(NAMES.map((n) => [`${n}.md`, body(n)])),
  links: {},
  config: { keys: { F2: "pane.split", F3: "pane.close", F4: "pane.other" } },
};

async function openTab(page: Page, name: string): Promise<void> {
  await page.locator(`.ft-row[title="${name}.md"]`).click({ modifiers: ["Meta"] });
}

async function pinIn(page: Page, strip: number, name: string): Promise<void> {
  await page.locator(".tabstrip").nth(strip).locator(".tab", { hasText: `${name}.md` }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin Tab", exact: true }).click();
  // 每个 pane 一个菜单实例：只看可见的那个已收起
  await expect(page.locator(".tab-menu:visible")).toHaveCount(0);
}

/** 搭一个双 pane 现场：左 alpha / beta / gamma（pin 顺序 beta → alpha），右 delta / epsilon / zeta（pin 顺序 epsilon → delta）。 */
async function setup(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await configApplied(page);
  for (const n of ["alpha", "beta", "gamma"]) await openTab(page, n);
  await page.keyboard.press("F2");
  await expect(page.locator(".tabstrip")).toHaveCount(2);
  for (const n of ["delta", "epsilon", "zeta"]) await openTab(page, n);
  await expect(page.locator(".tabstrip").nth(0).locator(".tab-name")).toHaveText(["alpha.md", "beta.md", "gamma.md"]);
  await expect(page.locator(".tabstrip").nth(1).locator(".tab-name")).toHaveText(["delta.md", "epsilon.md", "zeta.md"]);
  await pinIn(page, 0, "beta");
  await pinIn(page, 0, "alpha");
  await pinIn(page, 1, "epsilon");
  await pinIn(page, 1, "delta");
  await expect(page.locator(".tabstrip").nth(0).locator(".tab-name")).toHaveText(["beta.md", "alpha.md", "gamma.md"]);
  await expect(page.locator(".tabstrip").nth(1).locator(".tab-name")).toHaveText(["epsilon.md", "delta.md", "zeta.md"]);
}

const MERGED = ["beta.md", "alpha.md", "epsilon.md", "delta.md", "gamma.md", "zeta.md"];

async function expectMerged(page: Page): Promise<void> {
  await expect(page.locator(".tabstrip")).toHaveCount(1);
  await expect(page.locator(".tab-name")).toHaveText(MERGED);
  // pin 状态全部保留，pin 组在前；未 pin 的两个仍是未 pin
  await expect(page.locator(".tab.is-pinned .tab-name")).toHaveText(["beta.md", "alpha.md", "epsilon.md", "delta.md"]);
  await expect(page.locator(".tab:not(.is-pinned) .tab-name")).toHaveText(["gamma.md", "zeta.md"]);
  // 不弹关标签确认（合并不关标签）
  await expect(page.locator(".tab")).toHaveCount(6);
}

test("并 pane：收起右 pane——左 pane 的 pin 在前、右 pane 的 pin 保持相对顺序追加在后", async ({ page }) => {
  await setup(page);
  // 活跃 pane 此刻是右 pane（刚在右 pane 开过标签）：F3 收起它
  await page.keyboard.press("F3");
  await expectMerged(page);
});

test("并 pane：收起左 pane——结果与收起右 pane 相同（左 pane 的 pin 仍在前）", async ({ page }) => {
  await setup(page);
  await page.keyboard.press("F4"); // pane.other：活跃 pane 切到左
  await page.keyboard.press("F3"); // 收起左 pane
  await expectMerged(page);
});
