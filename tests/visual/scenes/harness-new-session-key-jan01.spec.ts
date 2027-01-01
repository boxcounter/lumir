import { expect, test, type Page } from "@playwright/test";
import { glyphForCommand } from "../../../src/key-glyphs";
import { configApplied, stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/新建会话的键盘入口
// Guards: openspec:harness/Harness 空态 tips 与显式新建会话焦点
// Guards: openspec:keymap-commands/行号开关命令（view.toggle-line-numbers）

// change add-harness-new-session-key-jan01：⌘⇧N 新建 harness 会话（global；pane 未开先开；与标题栏
// 「新会话」钮同一个 startNewSession）。行号开关不再有默认键：⌘⇧N MUST NOT 再切行号。
// 桩与 harness-session-picker-key-dec15 同构（复制而非导入：spec 文件之间不共享可变桩）。

const DOC = "# 新会话键位笔记\n\n第一段，给上下文 chip 一个视口口径。\n";
const NOW_S = 1767225600;

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

/** `harness_state` 桩：新建成功前返回一段旧对话，`harness_new_session` 之后返回空会话（与真后端
 *  「新会话 = 空快照」同形）。`harness_new_session` 的调用次数记在 `__newSessionCalls`；
 *  `fail` 为 true 时它拒绝（失败路径 MUST NOT 抢焦点）。 */
async function stubHarness(page: Page, options: { fail?: boolean } = {}): Promise<void> {
  await page.addInitScript(
    ({ fail, now }) => {
      const w = window as unknown as Record<string, any>;
      const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
      w.__newSessionCalls = 0;
      const old = [
        { role: "user", text: "旧会话的提问 OLD-Q", ts: now - 30 },
        { role: "assistant", text: "旧会话的回答 OLD-A", ts: now - 20 },
      ];
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_state") {
          return JSON.stringify({
            messages: w.__newSessionCalls > 0 && !fail ? [] : old,
            usage: { ctx_pct: 0, cache_pct_session: 0 },
            pending_approval: null,
            warn_ctx_pct: 85,
          });
        }
        if (cmd === "harness_list_sessions") return JSON.stringify([]);
        if (cmd === "harness_new_session") {
          w.__newSessionCalls += 1;
          if (fail) throw { code: "io_error", message: "NEWSESS-FAIL" };
          return null;
        }
        return invoke(cmd, args);
      };
    },
    { fail: options.fail ?? false, now: NOW_S },
  );
}

async function open(page: Page, options: { fail?: boolean } = {}): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page, options);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content").first()).toContainText("第一段");
  await configApplied(page);
}

const newSessionCalls = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __newSessionCalls: number }).__newSessionCalls);

test("⌘⇧N：pane 未开先开，新建会话（旧对话清空），焦点进 composer，正文不插字", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").first().click();
  await expect(page.locator(".lumir-harness")).toBeHidden();
  await page.keyboard.press("Meta+Shift+KeyN");
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect.poll(() => newSessionCalls(page)).toBe(1);
  const empty = page.locator(".lumir-hp-empty");
  // change add-harness-new-session-tip-jan01：空态 tips 第 3 条就是本命令，字形由默认绑定派生。
  await expect(empty.locator(".workspace-tips-item")).toHaveCount(3);
  const newSessionTip = empty.locator('.workspace-tips-item[data-tip="harness-new-session"]');
  await expect(newSessionTip.locator(".workspace-tips-index")).toHaveText("03");
  await expect(newSessionTip.locator(".workspace-tips-label")).toHaveText("新建会话");
  await expect(newSessionTip.locator(".workspace-tips-token")).toHaveText(glyphForCommand("harness.new-session", true));
  await expect(page.locator(".lumir-harness")).not.toContainText("OLD-Q");
  await expect(page.locator(".lumir-hp-composer .cm-content")).toBeFocused();
  await expect(page.locator(".cm-content").first()).not.toContainText("N");
});

test("⌘⇧N：composer 持焦时新建，输入区文字保留、不插字，与 ＋ 钮同一路径", async ({ page }) => {
  await open(page);
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toContainText("OLD-Q");
  const composer = page.locator(".lumir-hp-composer .cm-content");
  await composer.click();
  await page.keyboard.type("草稿");
  await page.keyboard.press("Meta+Shift+KeyN");
  await expect.poll(() => newSessionCalls(page)).toBe(1);
  await expect(page.locator(".lumir-harness")).not.toContainText("OLD-Q");
  await expect(composer).toHaveText("草稿");
  await expect(composer).toBeFocused();
  // 同一路径：＋ 钮再新建一次，调用计数同样 +1，效果一致（composer 仍保留、持焦）。
  await page.locator(".lumir-hp-seg-new").click();
  await expect.poll(() => newSessionCalls(page)).toBe(2);
  await expect(composer).toHaveText("草稿");
  await expect(composer).toBeFocused();
});

test("⌘⇧N：新建失败时不抢焦点，错误行上屏，旧对话仍在", async ({ page }) => {
  await open(page, { fail: true });
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toContainText("OLD-Q");
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Meta+Shift+KeyN");
  await expect.poll(() => newSessionCalls(page)).toBe(1);
  await expect(page.locator(".lumir-harness")).toContainText("NEWSESS-FAIL");
  await expect(page.locator(".lumir-harness")).toContainText("OLD-Q");
  await expect(page.locator(".lumir-hp-composer .cm-content")).not.toBeFocused();

  // pane 收起时失败：打开 pane 这一步也 MUST NOT 抢焦点（装配层用 openHarnessPane(false)），焦点留在正文。
  await page.keyboard.press("Meta+Shift+KeyA");
  await expect(page.locator(".lumir-harness")).toBeHidden();
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Meta+Shift+KeyN");
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect.poll(() => newSessionCalls(page)).toBe(2);
  await expect(page.locator(".lumir-hp-composer .cm-content")).not.toBeFocused();
  await expect(page.locator(".cm-content").first()).toBeFocused();
});

test("⌘⇧N 不再切行号；行号钮仍可切；键位面板里行号开关显示未绑定", async ({ page }) => {
  await open(page);
  await expect(page.locator(".modeline-line-numbers")).toHaveText("off");
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Meta+Shift+KeyN");
  await expect.poll(() => newSessionCalls(page)).toBe(1);
  await expect(page.locator(".modeline-line-numbers")).toHaveText("off");
  await expect(page.locator("html")).toHaveAttribute("data-line-numbers", "off");
  await page.locator(".modeline-line-numbers").click();
  await expect(page.locator(".modeline-line-numbers")).toHaveText("on");
  await page.locator(".modeline-line-numbers").click();
  await expect(page.locator(".modeline-line-numbers")).toHaveText("off");
  // 键位面板：新建会话一行显示 ⌘⇧N，行号开关一行标「未绑定」。
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Meta+/");
  const rowOf = (label: string) => page.locator(".lumir-bindings-row", { hasText: label });
  await expect(rowOf("新建 Harness 会话")).toHaveCount(1);
  await expect(rowOf("新建 Harness 会话")).not.toHaveClass(/is-unbound/);
  await expect(rowOf("新建 Harness 会话").locator(".lumir-bindings-key")).toHaveText("⇧⌘N");
  await expect(rowOf("切换行号显示")).not.toContainText("⇧⌘N");
  await expect(rowOf("切换行号显示")).toHaveClass(/is-unbound/);
});
