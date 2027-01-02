import { expect, test } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:ui-design-system/应用骨架布局
// Guards: openspec:keymap-commands/行号开关命令（view.toggle-line-numbers）
// Guards: openspec:content-width/设置与 modeline 调宽入口
// Guards: openspec:toc-outline/当前位置指示与标题提取

const DOC = "# Alpha\n\n正文一段。\n\n## Beta\n\n正文二段。";

test("modeline 条带：大纲指示段、meta 与各指示控件逐字钉住与布局", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();

  // 左段：只有大纲指示段（change slim-modeline-path-jan01 删掉了路径段与段首「›」；光标落在
  // 首个标题上 → 指示段 = 该标题）。当前文件由选中态标签表达。
  await expectCurrentDoc(page, "doc.md");
  await expect(page.locator(".modeline-left")).toHaveText("Alpha");
  await expect(page.locator(".modeline-section")).toHaveText("Alpha");
  // 右段：总行数 + 栏宽入口 + 行号指示钮 + 主题指示钮（语法 / 编码 / 语言钮已删）。
  await expect(page.locator(".modeline-meta")).toHaveText("7 行");
  await expect(page.locator(".modeline-language")).toHaveCount(0);
  await expect(page.locator(".modeline-content-width")).toBeVisible();
  await expect(page.locator(".modeline-content-width")).toHaveText("↔栏宽");
  await expect(page.locator(".modeline-content-width")).toHaveAttribute("aria-label", "栏宽：调整阅读内容区域宽度");
  await expect(page.locator(".modeline-line-numbers")).toHaveText("off");
  await expect(page.locator(".modeline-theme")).toHaveText("light");

  await expect(page.locator(".modeline")).toHaveCSS("height", "25px");
  await expect(page.locator(".modeline")).toHaveCSS("font-size", "11px");
  await expect(page.locator(".modeline")).toHaveCSS("background-color", "rgb(244, 244, 241)");
  await expect(page.locator(".modeline")).toHaveCSS("justify-content", "space-between");
});
