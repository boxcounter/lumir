import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../../../src/copy-data";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { standardProviders } from "./provider-config";
// Guards: openspec:ui-language/运行期语言切换与单一施加点

// 真机 2027-01-01：harness 面板的 `@` 路径候选 listbox 读屏名在面板构造时取一次（en 列），套件把
// 界面语言钉成 zh 后它仍读 "Select a path to mention"；Skill 候选同形。ui-language 的不变量是
// 「挂载后无法重写的语言相关文本 MUST NOT 存在」——本场景按不变量判，不只判这两个案例：
//   - 属性测试：en 启动 → 让面板的长驻件在场（两个候选浮层、任务控制区）→ 切到 zh →
//     扫面板与浮层里全部读屏名 / 悬停提示 / 占位 / 叶子文本，任何一处仍等于某条「两列不同、
//     未锁列」文案的 en 列即红；
//   - 案例回归：两个 listbox 的读屏名逐字等于当前语言列（旧场景用 /路径|path/，en 也能过）。
// 反向必红：把 `applyLabels` 里两行 listbox 读屏名挪回构造期，属性扫描与案例断言同时判红。

const VAULT: VaultFixture = {
  entries: [
    { path: "note.md", kind: "file", size: 7, mtime_ms: 0 },
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/plan.md", kind: "file", size: 7, mtime_ms: 0 },
  ],
  files: { "note.md": "# Note\n", "notes/plan.md": "# Plan\n" },
  links: {},
};

const SKILLS = [
  { name: "acc-skill", description: "synthetic", source: "vault", user_invocable: true, model_invocable: true, invocation_valid: true },
];

async function setup(page: Page): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { language: "en" } });
  await page.addInitScript(({ skills, providers }) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    w.__handlers = [] as number[];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_skills_list") return skills;
      if (cmd === "harness_send") {
        w.__sent = true;
        return null;
      }
      if (cmd === "harness_draft_get" || cmd === "harness_draft_put") return null;
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approvals: [],
          in_flight: w.__sent === true,
          live_subruns: [],
          subrun_runs: [],
          plan: w.__plan ?? [],
          warn_ctx_pct: 85,
        });
      }
      if (cmd === "plugin:event|listen" && args.event === "harness:event") w.__handlers.push(args.handler ?? 0);
      const result = await invoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = { provider: "mock", providers, permissions: { allow: [], deny: [] }, loop_max: 8, warn_ctx_pct: 85, auto_compact: true };
      }
      return result;
    };
    w.__fire = (payload: any) => {
      if (payload.type === "plan") w.__plan = payload.items;
      for (const id of w.__handlers) internals.runCallback(id, { event: "harness:event", id, payload });
    };
  }, { skills: SKILLS, providers: standardProviders() });
  await page.goto("/");
  await page.locator('.ft-row[title="note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
}

const composer = (page: Page) => page.locator(".lumir-hp-composer .cm-content");
const pathList = (page: Page) => page.locator(".lumir-hp-path-menu [role=listbox]");
const skillMenu = (page: Page) => page.locator(".lumir-hp-skill-menu");

async function clearComposer(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Backspace");
}

/** 「两列不同、未锁列」文案的 en 列，编成整值匹配的正则（`{param}` 处放宽为任意串）。 */
function staleEnPatterns(): Array<{ key: string; re: RegExp }> {
  const out: Array<{ key: string; re: RegExp }> = [];
  for (const [key, entry] of Object.entries(COPY)) {
    if (entry.lock !== undefined || entry.zh === entry.en) continue;
    // 只收带至少 3 个字母的可读句：纯占位或极短的串（如 "{count}"）会误中数据。
    const letters = entry.en.replace(/\{[^}]+\}/g, "").replace(/[^A-Za-z]/g, "");
    if (letters.length < 3) continue;
    const body = entry.en
      .split(/\{[^}]+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[\\s\\S]*");
    out.push({ key, re: new RegExp(`^${body}$`) });
  }
  return out;
}

/** 面板与挂在 body 上的 @ 候选浮层里全部可读身份（读屏名 / 提示 / 占位 / 叶子文本）。 */
async function readableStrings(page: Page): Promise<Array<{ where: string; value: string }>> {
  return page.evaluate(() => {
    const roots = [document.querySelector(".lumir-harness"), document.querySelector(".lumir-hp-path-menu")].filter(
      (el): el is Element => el !== null,
    );
    const out: Array<{ where: string; value: string }> = [];
    const seen = new Set<Element>();
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll("*")]) {
        if (seen.has(el)) continue;
        seen.add(el);
        // composer 正文是用户输入，不是文案（contentDOM 自身的读屏名照扫）。
        const inEditor = el.closest(".cm-content") !== null && !el.classList.contains("cm-content");
        if (inEditor) continue;
        const where = `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`;
        for (const attr of ["aria-label", "title", "placeholder", "data-placeholder", "aria-description"]) {
          const v = el.getAttribute(attr);
          if (v !== null && v.trim() !== "") out.push({ where: `${where}[${attr}]`, value: v.trim() });
        }
        if (el.children.length === 0 && !el.classList.contains("cm-content")) {
          const v = (el.textContent ?? "").trim();
          if (v !== "") out.push({ where: `${where}#text`, value: v });
        }
      }
    }
    return out;
  });
}

test("en 启动后切到 zh：harness 面板与候选浮层不残留任何 en 列文案（不变量扫描）", async ({ page }) => {
  await setup(page);
  // 让长驻件在场：任务控制区（本轮进行中 + 计划事件才出现）、Skill 候选（/ 触发）。
  await composer(page).fill("synthetic turn");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
  await page.evaluate(() =>
    (window as unknown as { __fire: (p: unknown) => void }).__fire({
      type: "plan",
      items: [
        { content: "step one", active_form: "doing step one", status: "in_progress" },
        { content: "step two", active_form: "doing step two", status: "pending" },
      ],
    }),
  );
  await expect(page.locator(".lumir-tp")).toBeVisible();
  await expect(page.locator(".lumir-tp")).toHaveAttribute("aria-label", COPY["D1325"].en);
  await composer(page).click();
  await page.keyboard.type("/acc");
  await expect(skillMenu(page)).toBeVisible();
  await expect(skillMenu(page)).toHaveAttribute("aria-label", COPY["D978"].en);
  await clearComposer(page);

  // 切到 zh（真实入口 ⌘⇧L）。
  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");

  // 打开 @ 候选（浮层开着时才在 DOM 里），扫描全部可读身份。
  await composer(page).click();
  await page.keyboard.type("@plan");
  await expect(pathList(page)).toBeVisible();
  const strings = await readableStrings(page);
  // 正观测：扫描面确实覆盖到了目标件，且它们已是 zh。
  expect(strings.some((s) => s.value === COPY["D1580"].zh), "扫描面含 @ 候选读屏名").toBe(true);
  expect(strings.some((s) => s.value === COPY["D978"].zh), "扫描面含 Skill 候选读屏名").toBe(true);
  expect(strings.some((s) => s.value === COPY["D1325"].zh), "扫描面含任务控制区读屏名").toBe(true);
  expect(strings.some((s) => s.value === COPY["D328"].zh), "扫描面含 composer 读屏名").toBe(true);
  const patterns = staleEnPatterns();
  const stale = strings.flatMap((s) =>
    patterns.filter((p) => p.re.test(s.value)).map((p) => `${s.where} = ${JSON.stringify(s.value)} (${p.key}.en)`),
  );
  expect(stale, "切到 zh 后仍停在 en 列的文案").toEqual([]);
});

test("@ 路径候选与 Skill 候选的读屏名随语言逐字切换（en → zh → en）", async ({ page }) => {
  await setup(page);
  await composer(page).click();
  await page.keyboard.type("@plan");
  await expect(pathList(page)).toHaveAttribute("aria-label", COPY["D1580"].en);
  await clearComposer(page);

  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  await composer(page).click();
  await page.keyboard.type("@plan");
  await expect(pathList(page)).toHaveAttribute("aria-label", COPY["D1580"].zh);
  await clearComposer(page);
  await page.keyboard.type("/acc");
  await expect(skillMenu(page)).toBeVisible();
  await expect(skillMenu(page)).toHaveAttribute("aria-label", COPY["D978"].zh);
  await clearComposer(page);

  // 往返：再切回 en，同一元素取回 en 列（证明不是「zh 恰好是初值」）。
  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await composer(page).click();
  await page.keyboard.type("@plan");
  await expect(pathList(page)).toHaveAttribute("aria-label", COPY["D1580"].en);
});
