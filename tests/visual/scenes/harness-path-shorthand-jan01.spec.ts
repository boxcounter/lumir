import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/正文路径链接的行号简写与短显示

// change harness-path-shorthand-jan01 的 chromium 层判据（真 DOM + 真 CM view）：
//
//   1. 正文文件链接只显示文件名 + 行号后缀；同名的不同路径逐级加父目录（本 fixture 两个 proposal.md
//      同在第一条消息里，所以两者都带父目录）；目录显示最后一级。
//   2. 行内代码里单独的 `:行号` 绑定到同一条消息里前面最近的文件：可见文本保持 `:35`，
//      title / aria-label 是完整路径 + 后缀，点击落到该行并给瞬态行高亮（与写全的形态同一出口）。
//   3. 简写跨工具调用切开的正文段连续、不跨消息；没有对象时保持纯文本。
//   4. 在正文里划选后 ⌘C：剪贴板里的链接部分是完整路径；复制后可见文本还原为短名。
//   5. 工具卡片路径不受影响：仍显示完整路径。
//
// 无新像素基线：元素形态复用既有 `.lumir-hp-pathlink`，本场景只做结构 / 计算属性断言。

const FILLER = (n: number): string => `第 ${String(n).padStart(2, "0")} 行：简写落点的填充。`;
const TARGET_LINES: string[] = ["# 提案", ""];
while (TARGET_LINES.length < 60) TARGET_LINES.push(FILLER(TARGET_LINES.length + 1));
TARGET_LINES[34] = "SH-L35-TARGET";
const TARGET_DOC = `${TARGET_LINES.join("\n")}\n`;
const NOTE_DOC = "# 简写验收笔记\n\n给 harness 面板一个前台文档。\n";
const OTHER_DOC = "# 另一份提案\n\n同名文件。\n";

const FULL = "specs/feature-x/proposal.md";
const OTHER = "specs/feature-y/proposal.md";

/** 第一条 assistant：完整路径 → 工具调用 → 第二段里的简写；同名文件与目录；没有对象的简写在另一条消息。 */
const FIRST_A = `定义在 \`${FULL}:13\`。`;
const FIRST_B = `第二段：\`:35\` 是一处调用；另一份 ${OTHER}:3 与目录 specs/feature-x/ 都不动。`;
const SECOND = "下一条：`:35` 不跨消息，会议 10:30 也不是行号。";

const VAULT: VaultFixture = {
  entries: [
    { path: "harness-note.md", kind: "file", size: NOTE_DOC.length, mtime_ms: 0 },
    { path: "specs", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "specs/feature-x", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "specs/feature-y", kind: "dir", size: 0, mtime_ms: 0 },
    { path: FULL, kind: "file", size: TARGET_DOC.length, mtime_ms: 0 },
    { path: OTHER, kind: "file", size: OTHER_DOC.length, mtime_ms: 0 },
  ],
  files: { "harness-note.md": NOTE_DOC, [FULL]: TARGET_DOC, [OTHER]: OTHER_DOC },
  links: {},
};

async function openPanel(page: Page): Promise<void> {
  const ts = Math.floor(Date.now() / 1000) - 30;
  const snapshot = {
    messages: [
      { role: "user", text: "函数在哪里被调用？", ts: ts - 10 },
      { role: "assistant", text: FIRST_A, ts },
      { role: "tool", name: "vault_read", summary: JSON.stringify({ path: FULL }), ts },
      { role: "assistant", text: FIRST_B, ts },
      { role: "user", text: "再问一次", ts: ts + 5 },
      { role: "assistant", text: SECOND, ts: ts + 6 },
    ],
    usage: { ctx_pct: 0, cache_pct_session: 0 },
    pending_approval: null,
    warn_ctx_pct: 85,
  };
  await stubTauri(page, VAULT);
  await page.addInitScript((snap) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: unknown) => {
      if (cmd === "harness_state") return JSON.stringify(snap);
      if (cmd === "harness_list_sessions") return [];
      return invoke(cmd, args);
    };
  }, snapshot);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".editor-pane:not(:has(.lumir-harness)) .cm-content")).toContainText("简写验收笔记");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator(".lumir-hp-msg-assistant").nth(1)).toContainText("不跨消息");
}

const firstMsg = (page: Page) => page.locator(".lumir-hp-msg-assistant").first();
const bodyLinks = (page: Page) => firstMsg(page).locator(".lumir-hp-body .lumir-hp-pathlink");

test("短显示：文件名 + 后缀、同名加父目录、目录最后一级；悬停 / 读屏为完整路径；工具卡片不变", async ({ page }) => {
  await openPanel(page);
  const links = bodyLinks(page);
  await expect(links).toHaveText(["feature-x/proposal.md:13", ":35", "feature-y/proposal.md:3", "feature-x/"]);
  await expect(links.nth(0)).toHaveAttribute("title", `${FULL}:13`);
  await expect(links.nth(0)).toHaveAttribute("aria-label", `${FULL}:13`);
  await expect(links.nth(1)).toHaveAttribute("title", `${FULL}:35`);
  await expect(links.nth(2)).toHaveAttribute("title", `${OTHER}:3`);
  await expect(links.nth(3)).toHaveAttribute("title", "specs/feature-x/");
  // 可访问名是完整路径：Playwright 的 role 查询按 aria-label 命中。
  await expect(firstMsg(page).getByRole("button", { name: `${FULL}:35`, exact: true })).toHaveCount(1);
  // 工具卡片路径仍是完整路径（不参与短显示）。
  await expect(firstMsg(page).locator(".lumir-hp-tool-row .lumir-hp-pathlink")).toHaveText(FULL);
});

test("简写跨正文段绑定到前一个文件、点击落行并高亮；下一条消息里的简写保持纯文本", async ({ page }) => {
  await openPanel(page);
  const second = page.locator(".lumir-hp-msg-assistant").nth(1);
  await expect(second.locator(".lumir-hp-pathlink")).toHaveCount(0);
  await expect(second).toContainText("`:35`".replace(/`/g, ""));
  await bodyLinks(page).nth(1).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("proposal.md");
  await page.waitForFunction(
    () => [...document.querySelectorAll(".cm-line.cm-line-highlight")].map((el) => el.textContent).join("|") === "SH-L35-TARGET",
    undefined,
    { timeout: 3000, polling: 20 },
  );
});

test("正文划选后复制：剪贴板里的链接是完整路径，可见文本随后还原", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "剪贴板读回只在 chromium 授权");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openPanel(page);
  const body = firstMsg(page).locator(".lumir-hp-body").nth(1);
  await body.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
  const copied = await page.evaluate(() => {
    let text = "";
    const root = document.querySelector(".lumir-hp-transcript") ?? document.body;
    const event = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
    (document.getSelection()!.anchorNode!.parentElement ?? root).dispatchEvent(event);
    text = event.clipboardData!.getData("text/plain");
    return { text, prevented: event.defaultPrevented };
  });
  expect(copied.prevented).toBe(true);
  expect(copied.text).toContain(`${FULL}:35`);
  expect(copied.text).toContain(`${OTHER}:3`);
  expect(copied.text).toContain("specs/feature-x/");
  await expect(bodyLinks(page)).toHaveText(["feature-x/proposal.md:13", ":35", "feature-y/proposal.md:3", "feature-x/"]);
});

// 流式路径（评审 r1 P2-1）：live 事件序 正文 → 工具 → 第二段简写，断言落在收尾**之前**——
// 收尾全量重渲会用新游标覆盖逐帧结果，只测恢复 / 终态测不到 flushChunks 里的 bodyCursorOf。
async function openLive(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__harnessEventHandlerIds = [];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_send" || cmd === "harness_abort") return null;
      if (cmd === "harness_list_sessions") return [];
      if (cmd === "harness_state") {
        return JSON.stringify({ messages: [], usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approvals: [], live_subruns: [], subrun_runs: [], warn_ctx_pct: 85 });
      }
      if (cmd === "plugin:event|listen" && args.event === "harness:event") w.__harnessEventHandlerIds.push(args.handler ?? 0);
      return origInvoke(cmd, args);
    };
    w.__fireHarnessEvent = (payload: unknown) => {
      for (const id of w.__harnessEventHandlerIds) internals.runCallback(id, { event: "harness:event", id, payload });
    };
  });
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".editor-pane:not(:has(.lumir-harness)) .cm-content")).toContainText("简写验收笔记");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

const fireLive = (page: Page, payload: unknown) =>
  page.evaluate((value) => (window as unknown as { __fireHarnessEvent: (x: unknown) => void }).__fireHarnessEvent(value), payload);

test("流式：已定稿块里的文件、工具之后第二段的尾块简写在收尾前就绑定并可点", async ({ page }) => {
  await openLive(page);
  await page.locator(".lumir-hp-composer .cm-content").fill("合成提问");
  await page.locator(".lumir-hp-send").click();
  await fireLive(page, { type: "text_chunk", text: `定义在 \`${FULL}:13\`。\n\n` });
  await fireLive(page, { type: "tool_call", name: "vault_read", status: "started", summary: JSON.stringify({ path: FULL }), call_id: "sh-1" });
  await fireLive(page, { type: "tool_call", name: "vault_read", status: "done", summary: JSON.stringify({ path: FULL }), call_id: "sh-1" });
  // 第二段只有尾块（无空行 → 不定稿），简写的对象在前一段里。
  await fireLive(page, { type: "text_chunk", text: "第二段：`:35` 是一处调用" });
  const live = page.locator(".lumir-hp-msg-assistant").first();
  await expect(live.locator(".lumir-hp-body")).toHaveCount(2);
  const shorthand = live.locator(".lumir-hp-body").nth(1).locator(".lumir-hp-pathlink");
  await expect(shorthand).toHaveText(":35");
  await expect(shorthand).toHaveAttribute("title", `${FULL}:35`);
  await expect(live.locator(".lumir-hp-body").first().locator(".lumir-hp-pathlink")).toHaveText("proposal.md:13");
  await shorthand.click();
  await page.waitForFunction(
    () => [...document.querySelectorAll(".cm-line.cm-line-highlight")].map((el) => el.textContent).join("|") === "SH-L35-TARGET",
    undefined,
    { timeout: 3000, polling: 20 },
  );
  // 收尾全量重渲之后同样成立（重渲换了元素，按位置重新取）。
  await fireLive(page, { type: "done" });
  const after = live.locator(".lumir-hp-body").nth(1).locator(".lumir-hp-pathlink");
  await expect(after).toHaveText(":35");
  await expect(after).toHaveAttribute("title", `${FULL}:35`);
});
