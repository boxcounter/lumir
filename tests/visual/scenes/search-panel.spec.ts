import { expect, test } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:in-file-search/搜索入口与键位归属
// Guards: openspec:in-file-search/搜索能力集与匹配口径

const DOC = "# 搜索场景\n\n公式一与公式二。\n\n普通一行。";

test("搜索面板：命中态与零命中态的配色与布局", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await expectCurrentDoc(page, "doc.md");

  await page.keyboard.press("Meta+f");
  const panel = page.locator(".lumir-search");
  await expect(panel).toBeVisible();
  await expect(page.locator(".lumir-search-label")).toHaveText("查找");
  await expect(page.locator(".lumir-search-input")).toBeFocused();
  await expect(panel.getByRole("button", { name: "上一个" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "下一个" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "区分大小写" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "关闭" })).toBeVisible();
  // 第二行：打开即显示替换行（节点 1 裁决 R2）；两个替换钮在无匹配 / 空查询时禁用。
  await expect(page.locator(".lumir-search-row")).toHaveCount(2);
  await expect(page.locator(".lumir-search-input")).toHaveCount(1);
  await expect(page.locator("[main-field]")).toHaveClass(/lumir-search-input/);
  await expect(page.locator(".lumir-search-replace-input")).toBeVisible();
  await expect(page.locator(".lumir-search-replace-input")).toHaveAttribute("aria-label", "替换为");
  await expect(panel.getByRole("button", { name: "替换", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "全部替换" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "替换", exact: true })).toBeDisabled();
  await expect(panel.getByRole("button", { name: "全部替换" })).toBeDisabled();

  // 命中态：两处命中；尚未 stepping 时无当前命中（index < 0 → 计数 0/2，src/search.ts 的 tallyLabel）
  await page.locator(".lumir-search-input").fill("公式");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/2");
  await expect(panel.getByRole("button", { name: "替换", exact: true })).toBeEnabled();
  await expect(panel.getByRole("button", { name: "全部替换" })).toBeEnabled();
  await expect(page.locator(".lumir-search-count")).toHaveCSS("color", "rgb(169, 167, 155)");
  await expect(page.locator(".lumir-search-count")).toHaveCSS("text-align", "right");
  await expect(page.locator(".lumir-search-count")).toHaveCSS("font-size", "11px");

  // 零命中态：计数弱化（is-empty），输入框保留查询文本；两个替换钮回到禁用态
  await page.locator(".lumir-search-input").fill("zzzz");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/0");
  await expect(page.locator(".lumir-search-count")).toHaveClass(/is-empty/);
  await expect(panel.getByRole("button", { name: "替换", exact: true })).toBeDisabled();
  await expect(panel.getByRole("button", { name: "全部替换" })).toBeDisabled();
  await expect(page.locator(".lumir-search-input")).toHaveValue("zzzz");
  await expect(page.locator(".lumir-search-count")).toHaveCSS("color", "rgb(58, 95, 205)");
});
