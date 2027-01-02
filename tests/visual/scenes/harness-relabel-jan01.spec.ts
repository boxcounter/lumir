import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../../../src/copy-data";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { standardProviders } from "./provider-config";
// Guards: openspec:ui-language/运行期语言切换与单一施加点

// 真机 2027-01-01：harness 面板的 `@` 路径候选 listbox 读屏名在面板构造时取一次（en 列），套件把
// 界面语言钉成 zh 后它仍读 "Select a path to mention"；Skill 候选同形。ui-language 的不变量是
// 「挂载后无法重写的语言相关文本 MUST NOT 存在」——本场景按不变量判，不只判这两个案例：
//   - 属性测试：en 启动 → 布置扫描覆盖的状态 → 切到 zh → 扫面板与浮层里全部读屏名 / 悬停
//     提示 / 占位与每个文本节点（含混排元素里的文本节点），按两档匹配「两列不同、未锁列」文案的
//     en 列即红：长句（≥2 词且 ≥8 字母）按子串匹配，拼接串如「名字 · 状态」也能扫到；短串（如
//     Reject / Stop / Background）按整值匹配，不会误中数据里恰好含这个词的句子。
//     覆盖的状态（只声明这些；扫描绿不等于其他状态也无残留）：两个候选浮层、一轮进行中 + 计划
//     （任务控制区）、后台子任务行 + 子任务批准卡（写类带 diff、删除类带判定依据与后果说明）、
//     对话流里的在跑子任务指针行、composer 草稿里的引用卡与图片卡、消息复制钮；
//     另一条用例专门布置对话记录里已上屏的状态标注：已按你的消息转向、已停止、未完成、压缩标记
//     （标记行与摘要钮）、写冲突块（标题 / 副句 / 两个键名）、错误行前缀；同一条用例里任务区
//     从未出现（隐藏态），它的读屏名与段标题也要跟着换；
//   - 案例回归：两个 listbox 的读屏名逐字等于当前语言列（旧场景用 /路径|path/，en 也能过）。
// 状态标注随语言重取是 Alex 2027-01-02 的裁决（「标注跟着语言换」）；消息正文（用户与模型说的话）
// 与压缩摘要正文、冲突 hash 读数是数据，不改写，扫描也不把它们当文案。
// 反向必红：把 `applyLabels` 里的重取挪走（listbox 读屏名回构造期、composer 卡 / 子任务批准卡 /
// 后台标记 / 指针行 / 任一类状态标注不重取），属性扫描与案例断言判红。REVIEW.md「构造期写一次」条。

const VAULT: VaultFixture = {
  entries: [
    { path: "note.md", kind: "file", size: 7, mtime_ms: 0 },
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/plan.md", kind: "file", size: 7, mtime_ms: 0 },
  ],
  files: { "note.md": "# Note\n", "notes/plan.md": "# Plan\n" },
  links: {},
};

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==";

const SKILLS = [
  { name: "acc-skill", description: "synthetic", source: "vault", user_invocable: true, model_invocable: true, invocation_valid: true },
];

async function setup(page: Page, messages: unknown[] = []): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { language: "en" } });
  await page.addInitScript(({ skills, providers, png, messages }) => {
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
      if (cmd === "harness_read_image") return png;
      if (cmd === "harness_write_image") return { name: "pasted-0123456789abcdef.png", width: 2, height: 2 };
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages,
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
  }, { skills: SKILLS, providers: standardProviders(), png: PNG, messages });
  await page.goto("/");
  await page.locator('.ft-row[title="note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
}

const composer = (page: Page) => page.locator(".lumir-hp-composer .cm-content");
const pathList = (page: Page) => page.locator(".lumir-hp-path-menu [role=listbox]");
const skillMenu = (page: Page) => page.locator(".lumir-hp-skill-menu");

const cards = (page: Page) => page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget .lumir-hp-qcard");

/** composer 里放一张引用卡（正文选区 → 浮动摘录钮）和一张图片卡（粘贴图片）：都走真实入口。 */
async function addComposerCards(page: Page): Promise<void> {
  const scope = ".editor-pane:not(:has(.lumir-harness))";
  await page.evaluate((selector) => {
    const view = (document.querySelector(selector) as any).cmTile.root.view;
    const doc = view.state.doc.toString();
    const start = doc.indexOf("Note");
    view.focus();
    view.dispatch({ selection: { anchor: start, head: start + 4 } });
  }, `${scope} .cm-content`);
  await page.locator(`${scope} .quote-gesture-btn`).click();
  await expect(cards(page)).toHaveCount(1);
  await composer(page).evaluate((el, png) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "shot.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, PNG);
  await expect(cards(page)).toHaveCount(2);
}

async function clearComposer(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Backspace");
}

/** 「两列不同、未锁列」文案的 en 列，编成两档正则（`{param}` 处放宽为任意串）：
 *  - 长句（≥2 词且 ≥8 字母）按子串匹配：拼接串（如「名字 · 状态」）与混排文本里的 en 列同样能扫到；
 *  - 短串按整值 `^…$` 匹配：单词级文案（Reject / Stop）做子串会误中数据与其他文案，整值不会。
 *  排除口径：锁列条目、两列同形条目（两种语言下本来就逐字相同）。 */
function staleEnPatterns(): Array<{ key: string; re: RegExp }> {
  const out: Array<{ key: string; re: RegExp }> = [];
  for (const [key, entry] of Object.entries(COPY)) {
    if (entry.lock !== undefined || entry.zh === entry.en) continue;
    const fixed = entry.en.replace(/\{[^}]+\}/g, " ").trim();
    const letters = fixed.replace(/[^A-Za-z]/g, "");
    // 纯占位 / 纯符号的条目（如 "{count}"、"·"）没有可辨认的英文，两档都不收。
    if (letters.length === 0) continue;
    const long = letters.length >= 8 && /[A-Za-z]\s+[A-Za-z]/.test(fixed);
    const body = entry.en
      .split(/\{[^}]+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[\\s\\S]*");
    out.push({ key, re: new RegExp(long ? body : `^${body}$`) });
  }
  return out;
}

/** 面板与挂在 body 上的 @ 候选浮层里全部可读身份：读屏名 / 提示 / 占位，加上每个文本节点
 *  （TreeWalker，混排元素里的文本节点也在内）。composer 正文（用户输入）不扫，卡片部件照扫。 */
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
        // composer 正文是用户输入，不是文案；contentDOM 自身与卡片部件（.lumir-hp-cwidget）照扫。
        const inEditor = el.closest(".cm-content") !== null && !el.classList.contains("cm-content");
        if (inEditor && el.closest(".lumir-hp-cwidget") === null) continue;
        const where = `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`;
        for (const attr of ["aria-label", "title", "placeholder", "data-placeholder", "aria-description"]) {
          const v = el.getAttribute(attr);
          if (v !== null && v.trim() !== "") out.push({ where: `${where}[${attr}]`, value: v.trim() });
        }
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (parent === null) continue;
        if (parent.closest(".cm-content") !== null && parent.closest(".lumir-hp-cwidget") === null) continue;
        const v = (node.textContent ?? "").trim();
        if (v !== "") out.push({ where: `${parent.tagName.toLowerCase()}.${[...parent.classList].join(".")}#text`, value: v });
      }
    }
    return out;
  });
}

/** 扫描面里仍停在 en 列的文案（两档匹配，见 `staleEnPatterns`）。 */
function staleOf(strings: Array<{ where: string; value: string }>): string[] {
  const patterns = staleEnPatterns();
  return strings.flatMap((s) =>
    patterns.filter((p) => p.re.test(s.value)).map((p) => `${s.where} = ${JSON.stringify(s.value)} (${p.key}.en)`),
  );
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
  // 后台子任务（任务区行 + Background 标记 + 对话流指针行）与它的批准请求（任务区批准卡）。
  const fire = (p: unknown) => page.evaluate((b) => (window as unknown as { __fire: (p: unknown) => void }).__fire(b), p);
  await fire({ type: "tool_call", name: "task", status: "started", summary: JSON.stringify({ agent: "research", description: "sub write" }) });
  await fire({ type: "subagent_started", run_id: "r1", agent: "research", description: "sub write", model: "mock-fast", background: true });
  await expect(page.locator(".lumir-hp-task-sub")).toHaveText(COPY["D1324"].en.replace("{agent}", "research"));
  await fire({ type: "approval_request", id: "call_sub_1", tool: "vault_patch", diff: "--- a/x.md\n+++ b/x.md\n@@ -1 +1 @@\n-a\n+b", source: { kind: "subrun", run_id: "r1", agent: "research", description: "sub write" } });
  await expect(page.locator(".lumir-tp-ask")).toBeVisible();
  // 同一子任务的删除类请求：带判定依据（reason）与后果说明（D435）。
  await fire({ type: "approval_request", id: "call_sub_2", tool: "vault_delete", reason: { kind: "web_access_policy", approval: "ask" }, source: { kind: "subrun", run_id: "r1", agent: "research", description: "sub write" } });
  await expect(page.locator(".lumir-tp-ask")).toHaveCount(2);
  await expect(page.locator(".lumir-tp-ask .lumir-hp-approval-note")).toHaveText(COPY["D435"].en);
  await expect(page.locator(".lumir-tp-ask .lumir-hp-approval-basis")).toHaveText(COPY["D1013"].en);
  await expect(page.locator(".lumir-tp-flag").first()).toHaveText(COPY["D489"].en);
  await page.locator(".lumir-tp-ask .lumir-hp-reason").first().fill("keep this reason");
  await composer(page).click();
  await page.keyboard.type("/acc");
  await expect(skillMenu(page)).toBeVisible();
  await expect(skillMenu(page)).toHaveAttribute("aria-label", COPY["D978"].en);
  await clearComposer(page);
  // composer 里的两张卡（引用卡 + 图片卡；图片卡带 @ 钮与编号徽标），放在 Skill 步骤之后：
  // 清空 composer 会连卡一起删。
  await addComposerCards(page);
  await expect(page.locator(".lumir-hp-composer .lumir-hp-qc-at")).toHaveAttribute("aria-label", COPY["D457"].en);
  await expect(page.locator(".lumir-hp-composer .lumir-hp-imgcard .lumir-hp-qc-x")).toHaveAttribute("aria-label", COPY["D1169"].en);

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
  expect(strings.some((s) => s.value === COPY["D489"].zh), "扫描面含后台标记").toBe(true);
  expect(strings.some((s) => s.value === COPY["D336"].zh), "扫描面含子任务批准卡按钮").toBe(true);
  expect(strings.some((s) => s.value === COPY["D457"].zh), "扫描面含图片卡 @ 钮").toBe(true);
  expect(strings.some((s) => s.value === COPY["D371"].zh), "扫描面含引用卡 × 钮").toBe(true);
  expect(strings.some((s) => s.value === COPY["D1169"].zh), "扫描面含图片卡 × 钮").toBe(true);
  expect(strings.some((s) => s.value === COPY["D1324"].zh.replace("{agent}", "research")), "扫描面含对话流指针行").toBe(true);
  expect(strings.some((s) => s.value === COPY["D517"].zh.replace("{agent}", "research").replace("{description}", "sub write")), "扫描面含批准卡发起者").toBe(true);
  // 批准卡不重建：原因框里的输入保留。
  expect(strings.some((s) => s.value === COPY["D337"].zh), "扫描面含子任务批准卡拒绝钮").toBe(true);
  expect(strings.some((s) => s.value === COPY["D435"].zh), "扫描面含删除类后果说明").toBe(true);
  expect(strings.some((s) => s.value === COPY["D1013"].zh), "扫描面含判定依据行").toBe(true);
  await expect(page.locator(".lumir-tp-ask .lumir-hp-reason").first()).toHaveValue("keep this reason");
  expect(staleOf(strings), "切到 zh 后仍停在 en 列的文案").toEqual([]);
});

test("对话记录里已上屏的状态标注随语言重取，消息正文不改写（不变量扫描）", async ({ page }) => {
  // 恢复快照：一条被转向的回答 + 一条被停止的回答 + 一个压缩标记（走恢复路径上屏）。
  await setup(page, [
    { role: "user", text: "MARK-Q1", ts: 1765900000 },
    { role: "assistant", text: "MARK-STEERED-BODY", ts: 1765900001, status: "steer_interrupted" },
    { role: "user", text: "MARK-Q2", ts: 1765900002 },
    { role: "assistant", text: "MARK-STOPPED-BODY", ts: 1765900003, status: "stopped" },
    { role: "compact", summary: "MARK-COMPACT-SUMMARY" },
  ]);
  const transcript = page.locator(".lumir-hp-transcript");
  await expect(transcript.locator(".lumir-hp-steer-interrupted")).toHaveText(COPY["D1131"].en);
  await expect(transcript.locator(".lumir-hp-stopped:not(.lumir-hp-steer-interrupted)")).toHaveText(COPY["D383"].en);
  await expect(transcript.locator(".lumir-hp-compact-line")).toHaveText(COPY["D341"].en);
  await expect(transcript.locator(".lumir-hp-compact summary")).toHaveText(COPY["D342"].en);
  // live：一次写冲突（工具块后挂冲突块），然后半截正文 + 错误（标「未完成」）。
  const fire = (p: unknown) => page.evaluate((b) => (window as unknown as { __fire: (p: unknown) => void }).__fire(b), p);
  await composer(page).fill("synthetic turn");
  await page.locator(".lumir-hp-send").click();
  await fire({ type: "tool_call", name: "vault_patch", status: "started", summary: "", call_id: "c1" });
  await fire({ type: "tool_call", name: "vault_patch", status: "done", summary: "error·document_conflict", call_id: "c1", conflict: { read_hash: "3f2a…91c", current_hash: "7bd4…20e" } });
  await expect(transcript.locator(".lumir-hp-conflict-head")).toContainText(COPY["D1339"].en);
  await fire({ type: "text_chunk", text: "MARK-PARTIAL-BODY" });
  await expect(transcript).toContainText("MARK-PARTIAL-BODY");
  await fire({ type: "error", code: "harness_stream_error", message: "x", retry: { turn: 1 } });
  await expect(transcript.locator(".lumir-hp-incomplete")).toHaveText(COPY["D964"].en);
  // 错误行：前缀「Error: 」是界面词；message 没有文案表条目（code 未登记），按原文保留。
  const errorLine = transcript.locator(".lumir-hp-error-text");
  await expect(errorLine).toHaveText(COPY["D348"].en.replace("{message}", "x"));
  // 任务区本用例从未出现：隐藏，但读屏名与段标题同样要随语言换（隐藏态 renderTaskArea 提前返回）。
  await expect(page.locator(".lumir-tp")).toBeHidden();
  await expect(page.locator(".lumir-tp")).toHaveAttribute("aria-label", COPY["D1325"].en);

  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");

  const strings = await readableStrings(page);
  // 正观测：每类标注都在扫描面里，且已是 zh。
  const has = (value: string) => strings.some((s) => s.value === value);
  expect(has(COPY["D1131"].zh), "扫描面含转向标注").toBe(true);
  expect(has(COPY["D383"].zh), "扫描面含已停止标注").toBe(true);
  expect(has(COPY["D964"].zh), "扫描面含未完成标注").toBe(true);
  expect(has(COPY["D341"].zh), "扫描面含压缩标记行").toBe(true);
  expect(has(COPY["D342"].zh), "扫描面含压缩摘要钮").toBe(true);
  expect(has(COPY["D1339"].zh), "扫描面含冲突块标题").toBe(true);
  expect(has(COPY["D1340"].zh), "扫描面含冲突块副句").toBe(true);
  expect(has(COPY["D1341"].zh), "扫描面含冲突块「读取时」").toBe(true);
  expect(has(COPY["D1342"].zh), "扫描面含冲突块「当前」").toBe(true);
  expect(has(COPY["D348"].zh.replace("{message}", "x")), "扫描面含错误行").toBe(true);
  expect(has(COPY["D1325"].zh), "扫描面含隐藏任务区读屏名").toBe(true);
  expect(has(COPY["D1322"].zh), "扫描面含隐藏任务区计划段标题").toBe(true);
  expect(has(COPY["D1323"].zh), "扫描面含隐藏任务区子任务段标题").toBe(true);
  // 数据不改写：消息正文、压缩摘要正文、错误码与 hash 读数逐字保留。
  for (const data of ["MARK-STEERED-BODY", "MARK-STOPPED-BODY", "MARK-PARTIAL-BODY", "MARK-COMPACT-SUMMARY", "document_conflict", "3f2a…91c", "7bd4…20e"]) {
    expect(has(data), `数据保留：${data}`).toBe(true);
  }
  expect(staleOf(strings), "切到 zh 后仍停在 en 列的文案").toEqual([]);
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
