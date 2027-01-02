import { expect, test } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri } from "./tauri-stub";
import { stubHarnessState } from "./harness-panel.fixture";
// Guards: openspec:ui-design-system/三主题与主题选择
// Guards: openspec:editor-live-preview/live preview 装饰层
// Guards: openspec:pane-layout/harness pane

// 结构合同仍在各自的 spec。这里仅验收真实绘制，含 SVG、数学字体和分栏后的对话。
const samples = {
  mermaid: ["# 流程图", "", "```mermaid", "graph TD", "  A[开始] --> B{判断}", "  B -->|是| C[结束]", "```", "", "```mermaid", "graph TD", "  A[未闭合", "```"],
  katex: ["# 数学", "", "行内公式 $E=mc^2$。", "", "$$", "\\int_0^1 x^2 \\, dx = \\frac{1}{3}", "$$", "", "失败公式 $\\frac{1$ 回落源码。", "", "| 公式 | 值 |", "| --- | --- |", "| $$y$$ | z |"],
  split: ["# 分栏笔记", "", "> 引用段落", "", "- 第一项", "- 第二项", "", "```js", "const count = 2;", "```", "", "[参考资料](https://example.invalid/doc)"],
};

for (const theme of ["light", "dark", "eink"] as const) {
  for (const kind of ["mermaid", "katex", "split"] as const) {
    test(`整页绘制：${kind} / ${theme}`, async ({ page }) => {
      const path = `${kind}.md`;
      const doc = samples[kind].join("\n");
      await stubTauri(page, {
        entries: [{ path, kind: "file", size: doc.length, mtime_ms: 0 }],
        files: { [path]: doc },
        config: { theme },
      });
      if (kind === "split") {
        await stubHarnessState(page, [], [
          { role: "user", text: "请概括这份笔记。", ts: 1700000000 },
          { role: "assistant", text: "共两项。\n\n| 项目 | 数量 |\n| --- | --- |\n| 笔记 | 2 |", ts: 1700000001 },
        ]);
      }
      await page.goto("/");
      await page.locator(`.ft-row[title="${path}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      if (kind === "mermaid") {
        await expect(page.locator(".cm-lp-mermaid svg .node")).toHaveCount(3);
        await expect(page.locator(".cm-lp-mermaid-fallback")).toContainText("图表解析失败");
      } else if (kind === "katex") {
        await expect(page.locator(".cm-lp-math-block .katex-display")).toBeVisible();
        await expect(page.locator(".cm-lp-math-inline .katex")).toHaveCount(2);
        await expect(page.locator(".cm-lp-math-fallback")).toBeVisible();
      } else {
        await page.locator(".lumir-hp-toggle").click();
        await expect(page.locator(".lumir-hp-msg-assistant table")).toBeVisible();
        await expect(page.locator(".lumir-hp-msg-actions > .lumir-hp-when")).toHaveCount(2);
        await expect(page.locator(".lumir-hp-msg-actions").first()).toHaveCSS("opacity", "1");
        await expect(page.locator(".cm-lp-tok-keyword").first()).toHaveText("const");
      }
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished));
      });
      await expectScreenshot(page, `${kind}-${theme}.png`);
    });
  }
}
