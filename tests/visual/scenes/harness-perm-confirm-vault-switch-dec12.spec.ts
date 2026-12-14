import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture, type VaultListRow } from "./tauri-stub";
// Guards: openspec:harness/审批档位
// Guards: openspec:vault-workspace/vault 切换与整窗上下文替换

// 档位 / 沙箱确认框在切 vault 时的归属（change replace-permission-modes-with-review-tiers-dec12，review-c-ui-r1 UI-P3-2）：
// 用户在 vault A 的浮层上选「完全放开」→ 确认框打开 → 此时切到 vault B。后端按**当前** VaultState 写策略文件，
// 确认框若还留着，确认后 full 会写进 B。合同：切 vault 即收起确认框、不写任何策略文件；B 的控件读 B 自己的档位。
// 全部是结构 / 行为断言（桩的 __harnessPolicyWrites 记账），不建像素基线。

const DOC = "# 档位确认\n\n第一段。\n";
const A_ROOT = "/tmp/lumir-permconfirm-a";
const B_ROOT = "/tmp/lumir-permconfirm-b";
const REGISTRY: VaultListRow[] = [
  { id: "pc-a", path: A_ROOT, name: "permconfirm-a", available: true, last_opened_at: 1757000002000, tab_count: 0 },
  { id: "pc-b", path: B_ROOT, name: "permconfirm-b", available: true, last_opened_at: 1757000001000, tab_count: 0 },
];
const B_BASE: VaultFixture & { root: string } = {
  root: B_ROOT,
  vault_id: "pc-b",
  entries: [{ path: "b-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "b-note.md": DOC },
  vaults: REGISTRY,
};
const A_FIXTURE: VaultFixture & { root: string } = {
  root: A_ROOT,
  vault_id: "pc-a",
  entries: [{ path: "a-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "a-note.md": DOC },
  links: {},
  vaults: REGISTRY,
  switchTo: B_BASE,
};

async function stubHarness(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const orig = internals.invoke as (cmd: string, args: unknown) => Promise<unknown>;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        return JSON.stringify({ messages: [], usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approvals: [], warn_ctx_pct: 85, in_flight: false });
      }
      if (cmd === "harness_list_sessions") return [];
      return orig(cmd, args);
    };
  });
}

const writes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __harnessPolicyWrites: unknown[] }).__harnessPolicyWrites);

test("确认框打开时切 vault：确认框收起、不写任何策略文件", async ({ page }) => {
  await stubTauri(page, A_FIXTURE);
  await stubHarness(page);
  await page.goto("/");
  await page.locator('.ft-row[title="a-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();

  await page.locator(".lumir-hp-perm").click();
  await page.locator('.lumir-hp-permpop-item[data-id="full"]').click();
  const dialog = page.locator(".ft-confirm-overlay:not([hidden]) .ft-confirm");
  await expect(dialog).toBeVisible();

  // 确认框是模态（盖住界面）：用程序化 click 走真实的切换器路径（键盘 / 菜单命令在真机上同样能在模态下触发切换）。
  await page.evaluate(() => (document.querySelector(".ft-vault") as HTMLElement).click());
  await expect(page.locator(".vault-pop")).toBeVisible();
  await page.evaluate(() => (document.querySelector('.vault-row[data-vault="pc-b"]') as HTMLElement).click());
  await expect(page.locator(".ft-vault-name")).toHaveText("lumir-permconfirm-b");

  await expect(dialog, "切 vault 必须收起旧 vault 上弹出的确认框").toBeHidden();
  expect(await writes(page), "没有任何策略写入（full 不得落到新 vault）").toEqual([]);
});
