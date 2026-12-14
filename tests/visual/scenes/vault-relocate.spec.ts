import { expect, test, type Page } from "@playwright/test";
import { DEMO_VAULT, openPathCalls, remapCalls, stubTauri, type VaultFixture, type VaultListRow } from "./tauri-stub";
// Guards: openspec:vault-workspace/失效 vault 的处置与清理

// 失效 vault 的「重新定位…」三条出路（src/main.ts 的 requestRelocate）：成功重映射后打开、选中的目录
// 已被另一个注册项占用时拒绝（D105）、选中的目录没有可映射的失效项时拒绝（D106）。
//
// 为什么要有这个场景：2026-12-14 视觉用例审计的变异实测（.local/reviews/visual-suite-audit-dec14/report.md
// 的 M11b）把「没有候选」那一支改成直接走重映射，整库没有任何用例变红——切换器场景只钉了失效行的
// 文案与可达性，unit 层把 requestRelocate 整个桩掉了，这三条出路此前在任何一层都没有判据。
//
// 判据都是用户可见结果 + 后端调用记录：拒绝时提示文案在场、vault 名不变、零 vault_remap 调用；
// 成功时 vault_remap 带着失效项的稳定 id 与新路径各调用一次，随后树换成新 vault。

const NEW_ROOT = "/Volumes/ext2/gone";
const NOTES_ROOT = "/Users/alex/notes-vault";

const REGISTRY: VaultListRow[] = [
  { id: "vault-gone", path: "/Volumes/ext/gone", name: "gone", available: false, last_opened_at: null, tab_count: 0 },
  { id: "fixture-vault", path: "/Users/alex/demo-vault", name: "demo-vault", available: true, last_opened_at: 1757000002000, tab_count: 1 },
  { id: "fixture-vault-b", path: NOTES_ROOT, name: "notes-vault", available: true, last_opened_at: 1757000001000, tab_count: 0 },
];

const MOVED: VaultFixture & { root: string } = {
  root: NEW_ROOT,
  vault_id: "vault-gone",
  entries: [{ path: "moved.md", kind: "file", size: 16, mtime_ms: 1757000000000 }],
  files: { "moved.md": "# Moved\n\n挪过位置的 vault。\n" },
  // 命中 remap 门：未注册路径 + 存在失效注册（commands.rs open_vault 的契约）。
  remapCandidates: [{ id: "vault-gone", path: "/Volumes/ext/gone" }],
};

async function relocateGone(page: Page, switchTo: VaultFixture & { root: string }): Promise<void> {
  await stubTauri(page, { ...DEMO_VAULT, vaults: REGISTRY, switchTo });
  await page.goto("/");
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
  await page.locator(".ft-vault").click();
  // 失效行带 aria-disabled（「不能切换过去」），Playwright 不会点它；走与鼠标共用同一落点的键盘路径：
  // 游标默认在当前项，↑ 落到失效行，Enter = 重新定位（src/vault-switcher.ts 的 accept）。
  await expect(page.locator(".vault-row.is-active .vault-row-name")).toHaveText("demo-vault");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".vault-row.is-active .vault-row-name")).toHaveText("gone");
  await page.keyboard.press("Enter");
}

test("重新定位成功：vault_remap 绑定失效项的稳定 id 到新路径，随后打开该 vault", async ({ page }) => {
  await relocateGone(page, MOVED);
  await expect.poll(() => remapCalls(page)).toEqual([{ id: "vault-gone", path: NEW_ROOT }]);
  // 成功路径只打开新位置，不做恢复。
  await expect.poll(() => openPathCalls(page)).toEqual([NEW_ROOT]);
  await expect(page.locator(".ft-vault-name")).toHaveText("gone");
  await expect(page.locator('.ft-row[title="moved.md"]')).toBeVisible();
});

test("重新定位到已被另一个注册项占用的目录：拒绝并点名占用者，不重映射、不切换", async ({ page }) => {
  // 选中的是 notes-vault 的目录：后端按已注册路径直接打开（没有 remap 候选），前端判出占用。
  await relocateGone(page, { ...MOVED, root: NOTES_ROOT, vault_id: "fixture-vault-b", remapCandidates: [] });
  await expect(page.locator(".lumir-toast", { hasText: "这个目录已经是「notes-vault」的路径，不能用来重新定位" })).toBeVisible();
  expect(await remapCalls(page)).toEqual([]);
  // 后端在选择器那一步已经把被拒的目录打开了，前端必须把它恢复到原 vault（否则相对路径的保存会落到错误的 vault）。
  expect(await openPathCalls(page)).toEqual(["/Users/alex/demo-vault"]);
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
});

test("重新定位到没有可映射失效项的目录：拒绝并提示选该 vault 现在所在的目录，不重映射、不切换", async ({ page }) => {
  // 未注册、也不命中 remap 门的普通目录：后端会把它当新 vault 提交，前端必须拒绝而不是把它绑给失效项。
  await relocateGone(page, { ...MOVED, root: "/Users/alex/elsewhere", vault_id: "vault-new", remapCandidates: [] });
  await expect(page.locator(".lumir-toast", { hasText: "这个目录没法用来重新定位「gone」" })).toBeVisible();
  expect(await remapCalls(page)).toEqual([]);
  expect(await openPathCalls(page)).toEqual(["/Users/alex/demo-vault"]);
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
});
