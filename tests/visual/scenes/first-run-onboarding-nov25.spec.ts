import { expect, test } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:first-run-onboarding/首启判定与作用域
// Guards: openspec:first-run-onboarding/首启工作区初始构成
// Guards: openspec:app-startup/启动态的内容与视觉口径

const THEMES = ["light", "dark", "eink"] as const;

/** 首启空工作区：有文件但没有会话历史——按首启规则出 tips + 默认 harness。 */
const FIRST_RUN_VAULT: VaultFixture = {
  root: "/Users/alex/first-run-vault",
  vault_id: "first-run-vault",
  entries: [{ path: "note.md", kind: "file", size: 20, mtime_ms: 1 }],
  files: { "note.md": "# Note\n" },
  lastVault: null,
};

/** 老用户空 vault：`last_vault` 非 null（非首启），条目为空 → 同一组共享 tips。 */
const EMPTY_VAULT: VaultFixture = {
  root: "/Users/alex/empty-vault",
  vault_id: "empty-vault",
  entries: [],
  files: {},
};

for (const theme of THEMES) {
  test(`首启模式（${theme}）：唯一「添加 vault」，整窗居中`, async ({ page }) => {
    await stubTauri(page, null, { theme });
    await page.goto("/");
    await expect(page.locator("#startup.startup-first-run")).toBeVisible();
    await expect(page.getByRole("button", { name: "添加 vault" })).toBeVisible();
    await expect(page.locator(".startup-sidebar")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const button = page.locator("#startup button");
    await expect(button).toHaveCount(1);
    await expect(button).toHaveCSS("color",
      { light: "rgb(33, 32, 26)", dark: "rgb(227, 226, 219)", eink: "rgb(0, 0, 0)" }[theme]);
    await expect(button).toHaveCSS("border-radius", "8px");
    const box = (await button.boundingBox())!;
    expect(box.x + box.width / 2).toBeCloseTo(600, 0);
    expect(box.y + box.height / 2).toBeCloseTo(400, 0);
  });

  test(`首启 tips（${theme}）：tips + 默认 harness`, async ({ page }) => {
    await stubTauri(page, { ...FIRST_RUN_VAULT, config: { language: "en", theme } });
    await page.goto("/");
    await expect(page.locator(".workspace-tips:not(.pane-empty-workspace):not(.workspace-tips-embedded)")).toBeVisible();
    await expect(page.locator(".lumir-harness")).toBeVisible();
    await expect(page.locator("#startup")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const tips = page.locator(".workspace-tips:not(.pane-empty-workspace):not(.workspace-tips-embedded)");
    await expect(tips.locator(".workspace-tips-item")).toHaveCount(4);
    await expect(tips.locator(".workspace-tips-item").first()).toHaveCSS("display", "grid");
    await expect(tips.locator(".workspace-tips-title")).toHaveCSS("font-size", "18px");
    await expect(tips.locator(".workspace-tips-title")).toHaveCSS("color",
      { light: "rgb(33, 32, 26)", dark: "rgb(227, 226, 219)", eink: "rgb(0, 0, 0)" }[theme]);
  });

  test(`老用户空 vault（${theme}）：同一组共享 tips，无按钮`, async ({ page }) => {
    await stubTauri(page, { ...EMPTY_VAULT, config: { language: "en", theme } });
    await page.goto("/");
    await expect(page.locator(".pane-empty-workspace .workspace-tips-title")).toHaveText("Tips");
    await expect(page.locator(".pane-empty-workspace .workspace-tips-item")).toHaveCount(4);
    await expect(page.locator(".pane-empty-workspace button")).toHaveCount(0);
    await expect(page.locator("#startup")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const tips = page.locator(".pane-empty-workspace");
    await expect(tips.locator(".workspace-tips-item")).toHaveCount(4);
    await expect(tips.locator(".workspace-tips-item").first()).toHaveCSS("display", "grid");
    await expect(tips.locator(".workspace-tips-title")).toHaveCSS("font-size", "18px");
    await expect(tips.locator(".workspace-tips-title")).toHaveCSS("color",
      { light: "rgb(33, 32, 26)", dark: "rgb(227, 226, 219)", eink: "rgb(0, 0, 0)" }[theme]);
  });
}
