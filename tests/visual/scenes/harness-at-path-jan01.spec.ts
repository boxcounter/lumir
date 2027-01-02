import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../../../src/copy-data";
import { invokes, stubTauri, type VaultFixture } from "./tauri-stub";
import { standardProviders } from "./provider-config";
// Guards: openspec:harness/composer 的 @ 路径提及

// change add-harness-at-path-jan01：composer 里键入 `@` 弹出 vault 内文件与目录候选，接受只插入
// vault 相对路径文本，不附内容、不触发读取。fixture 全部合成。

const FILES: Record<string, string> = {
  "note.md": "# Note\n",
  "notes/plan.md": "# Plan\n",
  "notes/todo.md": "# Todo\n",
  "my notes/plan a.md": "# Plan A\n",
};
const VAULT: VaultFixture = {
  entries: [
    { path: "note.md", kind: "file", size: 7, mtime_ms: 0 },
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/plan.md", kind: "file", size: 7, mtime_ms: 0 },
    { path: "notes/todo.md", kind: "file", size: 7, mtime_ms: 0 },
    { path: "my notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "my notes/plan a.md", kind: "file", size: 9, mtime_ms: 0 },
  ],
  files: FILES,
  links: {},
};

async function setup(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await page.addInitScript(({ providers }) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_path_denied") (w.__deniedPaths ??= []).push(args?.path);
      if (cmd === "harness_skills_list") return [];
      if (cmd === "harness_draft_get" || cmd === "harness_draft_put") return null;
      if (cmd === "harness_state") return JSON.stringify({ messages: [], usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approval: null, warn_ctx_pct: 85 });
      const result = await invoke(cmd, args);
      if (cmd === "config_get" && result?.config) result.config.harness = { provider: "mock", providers, permissions: { allow: [], deny: [] }, loop_max: 8, warn_ctx_pct: 85, auto_compact: true };
      return result;
    };
  }, { providers: standardProviders() });
  await page.goto("/");
  await page.locator('.ft-row[title="note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await page.locator(".lumir-hp-composer .cm-content").click();
}

const composer = (page: Page) => page.locator(".lumir-hp-composer .cm-content");
const menu = (page: Page) => page.locator(".lumir-hp-path-menu");
const options = (page: Page) => page.locator(".lumir-hp-path-menu [role=option]");

test("@ 弹出文件与目录候选，Enter 只插入纯路径 + 空格，不触发任何读取", async ({ page }) => {
  await setup(page);
  await page.keyboard.type("别读 @plan");
  await expect(menu(page)).toBeVisible();
  await expect(options(page)).toHaveText(["my notes/plan a.md", "notes/plan.md"]);
  // 桩的界面语言是 zh：读屏名逐字等于 zh 列（/路径|path/ 两种语言都能过，REVIEW.md「构造期写一次」条）。
  await expect(menu(page).locator("[role=listbox]")).toHaveAttribute("aria-label", COPY["D1580"].zh);
  await expect(composer(page)).toHaveAttribute("aria-activedescendant", "lumir-hp-path-option-0");
  const before = (await invokes(page)).length;
  await page.keyboard.press("ArrowDown");
  await expect(options(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(composer(page)).toHaveText("别读 notes/plan.md ");
  await expect(menu(page)).toBeHidden();
  await page.keyboard.type("x");
  await expect(composer(page)).toHaveText("别读 notes/plan.md x");
  // 白名单（评审 r1 P3-1）：黑名单正则拦不住 fs_scan_dir / fs_paths_exist 这类命令。只允许两条既有的 composer 副作用：
  //   - harness_draft_put：草稿防抖落盘；
  //   - harness_path_denied：上下文 chip 对**当前前台文档**的策略判定。它不随文档变化触发，由 composer 获焦与
  //     400ms 会话看守定时触发（接受后的等待窗口里会碰上一次）；只查策略、不读文件，参数是前台文档 note.md，
  //     不是被 @ 的路径——下面单独钉住。
  const ALLOWED_AFTER_ACCEPT = new Set(["harness_draft_put", "harness_path_denied"]);
  await page.waitForTimeout(400);
  const after = (await invokes(page)).slice(before);
  expect(after.filter((cmd) => !ALLOWED_AFTER_ACCEPT.has(cmd)), "接受路径只允许草稿落盘与 chip 策略判定，不读文件、不列目录、不发送").toEqual([]);
  const denied = await page.evaluate(() => (window as unknown as { __deniedPaths?: string[] }).__deniedPaths ?? []);
  expect(denied.filter((p) => p !== "note.md"), "策略判定只针对前台文档，不针对被 @ 的路径").toEqual([]);
  await expect(composer(page)).toBeFocused();
});

test("目录带单个尾斜杠插入；含空白的路径整段包进反引号", async ({ page }) => {
  await setup(page);
  await page.keyboard.type("@notes/");
  await expect(options(page)).toHaveText(["my notes/", "my notes/plan a.md", "notes/", "notes/plan.md", "notes/todo.md"]);
  await page.keyboard.press("Control+n");
  await page.keyboard.press("Control+n");
  await expect(options(page).nth(2)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Tab");
  await expect(composer(page)).toHaveText("notes/ ");
  await page.keyboard.type("与 @plan a");
  await expect(menu(page), "空白结束查询").toBeHidden();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(options(page).first()).toHaveText("my notes/plan a.md");
  await options(page).first().click();
  await expect(composer(page)).toHaveText("notes/ 与 `my notes/plan a.md` ");
  await expect(composer(page)).toBeFocused();
});

test("邮箱与 URL 里的 @ 不弹候选；零命中不弹；Esc 只收候选、不收面板、不改原文", async ({ page }) => {
  await setup(page);
  for (const text of ["me@notes", " https://medium.com/@no", " x.com/@no", " @@no"]) {
    await page.keyboard.type(text);
    await page.waitForTimeout(120);
    await expect(menu(page), text).toBeHidden();
  }
  await page.keyboard.type(" @zzz");
  await page.waitForTimeout(120);
  await expect(menu(page)).toBeHidden();
  await page.keyboard.press("Control+a").catch(() => {});
  await page.keyboard.type(" @no");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(page.locator(".lumir-harness"), "Esc 先收候选，不收面板").toBeVisible();
  await expect(composer(page)).toContainText("@no");
});

test("点击非游标行：游标先挪到被点的那一行，再按它接受（评审 v05 缺口）", async ({ page }) => {
  await setup(page);
  await page.keyboard.type("@plan");
  await expect(options(page)).toHaveText(["my notes/plan a.md", "notes/plan.md"]);
  await expect(options(page).nth(0), "游标初态在首行").toHaveAttribute("aria-selected", "true");
  await expect(options(page).nth(1), "被点的那一行原先不是游标").toHaveAttribute("aria-selected", "false");
  await options(page).nth(1).click();
  await expect(composer(page), "按被点的那一行接受，不是按原游标").toHaveText("notes/plan.md ");
  await expect(menu(page)).toBeHidden();
  await expect(composer(page)).toBeFocused();
});

test("候选盒在面板内、不压住控制行", async ({ page }) => {
  await setup(page);
  await page.keyboard.type("@");
  await expect(menu(page)).toBeVisible();
  const geom = await page.evaluate(() => {
    const m = document.querySelector(".lumir-hp-path-menu")!.getBoundingClientRect();
    const p = document.querySelector(".lumir-harness")!.getBoundingClientRect();
    const ctl = document.querySelector(".lumir-hp-composer-area")!.getBoundingClientRect();
    return { m: { top: m.top, bottom: m.bottom, left: m.left, right: m.right }, p: { top: p.top, bottom: p.bottom, left: p.left, right: p.right }, area: { top: ctl.top } };
  });
  expect(geom.m.top).toBeGreaterThanOrEqual(geom.p.top);
  expect(geom.m.bottom).toBeLessThanOrEqual(geom.p.bottom);
  expect(geom.m.left).toBeGreaterThanOrEqual(geom.p.left - 0.5);
  expect(geom.m.right).toBeLessThanOrEqual(geom.p.right + 0.5);
  expect(await options(page).count()).toBe(6);
});
