import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { attachmentReads, openedUrls, stubTauri } from "./tauri-stub";
import { BASE_ENTRIES, BASE_FILES, base64Of, openDocument } from "./activatable-support";
import { expectScreenshot } from "./expect-screenshot";
// Guards: openspec:editor-live-preview/标准 Markdown 链接的形态分类与 live preview 渲染
// Guards: openspec:attachment-display/图片显示宽度的时序无关性
// Guards: openspec:activatable-elements/可激活元素的外观如实
// Guards: openspec:activatable-elements/主动作与手势表
// Guards: openspec:editor-live-preview/图片引用的原文与图片并显

// 套在链接里的图片：外层链接的尾标贴在图片右下角外侧、与图片同一行框（change fix-linked-image-arrow-wrap-dec13，Alex 2026-12-13 选 A）。
// 修前尾标是排在图片包装盒（`.cm-lp-image` 占满栏宽）之后的另一个 widget，只能掉到图片下一行（两引擎读数：图片底边 299 / 尾标顶边 319）。
// 两个引擎各判一次（chromium 与 webkit-realua，见 playwright.config.ts）：判据是几何（取整随引擎不同）与点击后的菜单 / 打开去向。
//
// 判据：尾标与图片同一行框（尾标底边 = 图片底边、尾标左缘紧贴图片右缘）、尾标不越出栏宽、行盒不比同一张图不套链接时高（没有多出的一行）；
// 满栏宽 / 固有尺寸不确定的图片让出尾标宽度（图片右缘 ≤ 尾标左缘）。单击 / ⌘-点击尾标与图片都按外层链接，读屏口径不变，显露态与修前相同。

const svg = (w: number, h: number, fill: string): string =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="' + w + '" height="' + h + '" fill="' + fill + '"/></svg>';
const PERCENT = readFileSync(new URL("../fixtures/markdown-combo/percent-width.svg", import.meta.url), "utf8");
const IMAGES: Record<string, string> = {
  "assets/badge.svg": svg(88, 20, "#d9e7d4"),
  "assets/medium.svg": svg(320, 120, "#dfe8f5"),
  "assets/wide.svg": svg(2000, 400, "#f3e3d3"),
  "assets/percent.svg": PERCENT,
};
type Kind = "badge" | "medium" | "wide" | "percent";
const KINDS: readonly Kind[] = ["badge", "medium", "wide", "percent"];
const img = (k: Kind): string => "![" + k + "](assets/" + k + ".svg)";
const url = (k: Kind | "remote"): string => "https://example.invalid/" + k;
const linked = (k: Kind): string => "[" + img(k) + "](" + url(k) + ")";
const REMOTE = "[![远程徽章](https://example.invalid/badge.svg)](" + url("remote") + ")";
const docOf = (refs: readonly string[]): string => "# 套链接的图片\n\n" + refs.map((r, i) => "第 " + (i + 1) + " 张：\n\n" + r).join("\n\n") + "\n\n后记段落文字示例。\n";
const LINKED_DOC = docOf(KINDS.map(linked));
const PLAIN_DOC = docOf(KINDS.map(img));

async function openScene(page: Page, docs: Record<string, string>, first: string, images: number): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 });
  await stubTauri(page, {
    entries: [
      ...Object.entries(docs).map(([p, s]) => ({ path: p, kind: "file" as const, size: s.length, mtime_ms: 0 })),
      ...Object.keys(IMAGES).map((p) => ({ path: p, kind: "file" as const, size: IMAGES[p].length, mtime_ms: 0 })),
      ...BASE_ENTRIES,
    ],
    files: { ...docs, ...IMAGES, ...BASE_FILES },
    attachments: Object.fromEntries(Object.entries(IMAGES).map(([p, s]) => [p, base64Of(s)])),
    config: { keys: {} },
  });
  await openDocument(page, first);
  if (images > 0) await expect(page.locator(".cm-lp-image img")).toHaveCount(images);
  await settle(page);
}
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 250)));
const viewJs = "(document.querySelector('.cm-content')).cmTile.root.view";
const setSel = (page: Page, anchor: number): Promise<void> =>
  page.evaluate(([v, a]) => {
    const view = (0, eval)(v as string);
    view.dispatch({ selection: { anchor: a } });
    view.focus();
  }, [viewJs, anchor] as const);

interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }
interface Reading { alt: string; image: Box; column: Box; line: Box; marks: Box[]; ariaHidden: (string | null)[] }

/** 每张图（按文档序）：图片（终态 <img>，或占位块）、栏宽（图片包装盒）、所在行与该行里全部可见尾标。 */
const readings = (page: Page): Promise<Reading[]> =>
  page.evaluate(() => {
    const box = (el: Element): Box => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    return [...document.querySelectorAll(".cm-content .cm-lp-image")].map((wrap) => {
      const line = wrap.closest(".cm-line")!;
      const shown = wrap.querySelector("img") ?? wrap.querySelector(".cm-lp-image-error")!;
      const marks = [...line.querySelectorAll(".cm-lp-link-mark")].filter((m) => m.getBoundingClientRect().width > 0);
      return {
        alt: wrap.querySelector("img")?.alt ?? (wrap as HTMLElement).dataset.rawRef ?? "",
        image: box(shown), column: box(wrap), line: box(line), marks: marks.map(box), ariaHidden: marks.map((m) => m.getAttribute("aria-hidden")),
      };
    });
  }) as Promise<Reading[]>;

/** 「尾标与图片同一行框、右下对齐、不越出栏宽」——几何判据的单一出处。 */
function expectSameRow(r: Reading, tag: string): void {
  expect(r.marks.length, tag + "：该行恰有一个可见尾标").toBe(1);
  const m = r.marks[0];
  expect(Math.abs(m.bottom - r.image.bottom), tag + "：尾标底边与图片底边对齐（读数 " + m.bottom + " / " + r.image.bottom + "）").toBeLessThanOrEqual(1);
  expect(m.top, tag + "：尾标顶边不低于图片底边以下（同一行框）").toBeLessThan(r.image.bottom);
  expect(m.left - r.image.right, tag + "：尾标左缘紧贴图片右缘（读数 " + m.left + " / " + r.image.right + "）").toBeGreaterThanOrEqual(-0.5);
  expect(m.left - r.image.right, tag + "：尾标左缘紧贴图片右缘").toBeLessThanOrEqual(4);
  expect(m.right, tag + "：尾标不越出栏宽（读数 " + m.right + " / " + r.column.right + "）").toBeLessThanOrEqual(r.column.right + 0.5);
}

test("渲染态：小徽章 / 中等 / 满栏宽 / 固有尺寸不确定四种套链接图片，尾标与图片同一行框、右下对齐、不越出栏宽", async ({ page }) => {
  await openScene(page, { "plain.md": PLAIN_DOC, "linked.md": LINKED_DOC }, "plain.md", 4);
  const plain = await readings(page);
  await page.locator('.ft-row[title="linked.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("linked.md");
  await expect(page.locator(".cm-lp-image img")).toHaveCount(4);
  await settle(page);
  const got = await readings(page);
  expect(got.map((r) => r.alt)).toEqual(KINDS.map(img));
  KINDS.forEach((k, i) => {
    const r = got[i];
    expectSameRow(r, k);
    // 没有多出的一行：行盒不比同一张图不套链接时高（修前每处多出约 25px 的尾标行）。
    expect(r.line.height, k + "：行高不超过不套链接时（读数 " + r.line.height + " / " + plain[i].line.height + "）").toBeLessThanOrEqual(plain[i].line.height + 1);
  });
  // 窄图（小徽章、中等）宽度不变；满栏宽与固有尺寸不确定的图让出尾标宽度，图片 + 尾标合起来仍在栏宽内。
  expect(got[0].image.width).toBeCloseTo(88, 0);
  expect(got[1].image.width).toBeCloseTo(320, 0);
  for (const i of [2, 3]) {
    const r = got[i];
    expect(r.image.width, KINDS[i] + "：让出尾标宽度后比栏宽窄").toBeLessThan(r.column.width - 4);
    expect(r.image.width, KINDS[i] + "：只让出尾标那一点宽度").toBeGreaterThan(r.column.width - 24);
    expect(r.image.right, KINDS[i] + "：图片右缘不压住尾标").toBeLessThanOrEqual(r.marks[0].left + 0.5);
  }
});

test("首开与重开收敛到同一宽度；栏宽变化时满栏宽的图跟着变、尾标仍贴右下", async ({ page }) => {
  await openScene(page, { "linked.md": LINKED_DOC, "other.md": "# 另一篇\n\n正文。\n" }, "linked.md", 4);
  const first = await readings(page);
  await page.locator('.ft-row[title="other.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("other.md");
  await page.locator('.ft-row[title="linked.md"]').click();
  await expect(page.locator(".cm-lp-image img")).toHaveCount(4);
  await settle(page);
  const again = await readings(page);
  KINDS.forEach((k, i) => {
    expect(again[i].image.width, k + "：重开宽度与首开相同").toBeCloseTo(first[i].image.width, 0);
    expectSameRow(again[i], k + "（重开）");
  });
  // 栏宽有上限（阅读宽度），窗口变宽不一定变栏宽；先把窗口收窄到栏宽受限，再恢复，满栏宽的图两次都跟着栏宽走（不锁在任何一次的宽度上）。
  for (const [width, label] of [[820, "窗口变窄"], [1200, "窗口恢复"]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await settle(page);
    const now = await readings(page);
    KINDS.forEach((k, i) => expectSameRow(now[i], k + "（" + label + "）"));
    expect(now[0].image.width, label + "：小徽章宽度不随栏宽变").toBeCloseTo(88, 0);
    if (width === 820) for (const i of [2, 3]) expect(now[i].column.width, "前提：栏宽变窄了").toBeLessThan(again[i].column.width - 50);
    for (const i of [2, 3]) {
      expect(now[i].image.width, KINDS[i] + "（" + label + "）：随栏宽变化，不锁在旧宽度").toBeGreaterThan(now[i].column.width - 24);
      expect(now[i].image.right, KINDS[i] + "（" + label + "）：图片右缘不压住尾标").toBeLessThanOrEqual(now[i].marks[0].left + 0.5);
    }
  }
});

test("远程图片的占位块：尾标同样跟在占位块后面的同一行", async ({ page }) => {
  const text = docOf([REMOTE]);
  await openScene(page, { "remote.md": text }, "remote.md", 0);
  await expect(page.locator(".cm-lp-image .cm-lp-image-error")).toHaveCount(1);
  await settle(page);
  const [r] = await readings(page);
  expect(r.marks.length, "该行恰有一个可见尾标").toBe(1);
  expect(r.marks[0].top, "尾标与占位块同一行框").toBeLessThan(r.image.bottom);
  expect(r.marks[0].left, "尾标在占位块之后").toBeGreaterThanOrEqual(r.image.right - 0.5);
});

for (const k of ["badge", "wide"] as const) {
  test("单击 / ⌘-点击尾标与图片都按外层链接（" + k + "）；读屏口径不变", async ({ page }) => {
    await openScene(page, { "linked.md": LINKED_DOC }, "linked.md", 4);
    const i = KINDS.indexOf(k);
    const wrap = page.locator(".cm-content .cm-lp-image").nth(i);
    await wrap.scrollIntoViewIfNeeded();
    await settle(page);
    const r = (await readings(page))[i];
    expect(r.ariaHidden, "尾标是装饰（aria-hidden），不进阅读顺序").toEqual(["true"]);
    expect(r.alt, "图片的可读名仍是引用原文").toBe(img(k));
    const markAt = { x: r.marks[0].left + r.marks[0].width / 2, y: r.marks[0].top + r.marks[0].height / 2 };
    const imageAt = { x: r.image.left + Math.min(20, r.image.width / 2), y: r.image.top + r.image.height / 2 };
    const menu = page.locator(".lumir-link-menu:not([hidden])");
    for (const [what, at] of [["尾标", markAt], ["图片", imageAt]] as const) {
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className ?? "", [at.x, at.y] as const), "前提：命中点落在" + what + "上").toMatch(what === "尾标" ? /cm-lp-link-mark/ : /cm-lp-image|^$/);
      await page.mouse.click(at.x, at.y);
      await expect(menu, "单击" + what + "弹出外层链接的菜单").toHaveCount(1);
      await expect(page.locator(".lumir-lightbox-overlay:not([hidden])"), "单击" + what + "不开大图").toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await page.waitForTimeout(700);
      const before = (await openedUrls(page)).length;
      await page.keyboard.down("Meta");
      await page.mouse.click(at.x, at.y);
      await page.keyboard.up("Meta");
      await expect.poll(async () => (await openedUrls(page)).slice(before), { message: "⌘-点击" + what + "直接打开外层链接" }).toEqual([url(k)]);
      await expect(menu, "⌘-点击" + what + "不弹菜单").toHaveCount(0);
      await page.waitForTimeout(700);
    }
  });
}

test("显露态：光标进入链接后原文整条显露、图片在下、不带尾标，宽度回到不套链接时；移开后恢复同一行框；不重读附件", async ({ page }) => {
  await openScene(page, { "plain.md": PLAIN_DOC, "linked.md": LINKED_DOC }, "plain.md", 4);
  const plain = await readings(page);
  await page.locator('.ft-row[title="linked.md"]').click();
  await expect(page.locator(".cm-lp-image img")).toHaveCount(4);
  await settle(page);
  for (const k of ["badge", "wide"] as const) {
    const i = KINDS.indexOf(k);
    const reads0 = (await attachmentReads(page)).length;
    await page.locator(".cm-content .cm-lp-image img").nth(i).evaluate((el) => el.setAttribute("data-probe-same", "1"));
    await setSel(page, LINKED_DOC.indexOf(url(k)) + 8);
    await settle(page);
    const lineText = await page.locator(".cm-content .cm-lp-image").nth(i).evaluate((w) => {
      const copy = w.closest(".cm-line")!.cloneNode(true) as HTMLElement;
      copy.querySelectorAll(".cm-lp-image, .cm-widgetBuffer").forEach((el) => el.remove());
      return copy.textContent ?? "";
    });
    expect(lineText, k + "：链接原文整条可见").toContain(linked(k));
    const r = (await readings(page))[i];
    expect(r.marks.length, k + "：显露态不带尾标").toBe(0);
    expect(r.image.width, k + "：显露态宽度与不套链接时相同").toBeCloseTo(plain[i].image.width, 0);
    expect(r.image.top, k + "：图片排在原文下一行").toBeGreaterThan(r.line.top + 15);
    await expect(page.locator(".cm-lp-image img[data-probe-same]"), k + "：进入显露态是同一个 <img>").toHaveCount(1);
    expect((await attachmentReads(page)).length, k + "：进入显露态不重读附件").toBe(reads0);
    await setSel(page, 2);
    await settle(page);
    expectSameRow((await readings(page))[i], k + "（离开显露态）");
    await expect(page.locator(".cm-lp-image img[data-probe-same]"), k + "：离开显露态仍是同一个 <img>").toHaveCount(1);
    expect((await attachmentReads(page)).length, k + "：离开显露态不重读附件").toBe(reads0);
    await page.locator(".cm-lp-image img[data-probe-same]").evaluate((el) => el.removeAttribute("data-probe-same"));
  }
});

test("外观如实：套在链接里的图片显示链接的手形（按住 ⌃ 时 default），不是放大光标；不套链接的图片仍是放大光标", async ({ page }) => {
  // ADR 0010 第 1 条：手形只承诺「点了会动作」，而且要和动作一致——套链接的图片单击弹链接菜单、⌘-点击打开链接、从不放大（见上面的点击用例）。
  await openScene(page, { "plain.md": PLAIN_DOC, "linked.md": LINKED_DOC }, "plain.md", 4);
  const cursorOf = (i: number) => page.locator(".cm-content .cm-lp-image img").nth(i).evaluate((el) => getComputedStyle(el).cursor);
  expect(await cursorOf(0), "对照：不套链接的图片是放大光标").toBe("zoom-in");
  await page.locator('.ft-row[title="linked.md"]').click();
  await expect(page.locator(".cm-lp-image img")).toHaveCount(4);
  await settle(page);
  for (const k of ["badge", "wide"] as const) {
    const i = KINDS.indexOf(k);
    await page.locator(".cm-content .cm-lp-image img").nth(i).scrollIntoViewIfNeeded();
    expect(await cursorOf(i), k + "：套链接的图片显示链接手形").toBe("pointer");
    await page.keyboard.down("Control");
    await page.mouse.move(3, 3);
    expect(await cursorOf(i), k + "：按住 ⌃ 时退为 default（⌃-点击让回系统）").toBe("default");
    await page.keyboard.up("Control");
    await page.mouse.move(0, 0);
  }
  // 显露态（光标进链接）：不带尾标，但单击图片仍按外层链接（弹菜单、不开大图）——指针照样是链接手形（评审 r1-delta P2-C）。
  await setSel(page, LINKED_DOC.indexOf(url("badge")) + 8);
  await settle(page);
  expect(await page.locator(".cm-content .cm-lp-image").nth(0).evaluate((w) => w.querySelector(".cm-lp-link-mark") === null), "前提：显露态不带尾标").toBe(true);
  expect(await cursorOf(0), "显露态仍是链接手形").toBe("pointer");
  await page.keyboard.down("Control");
  await page.mouse.move(3, 3);
  expect(await cursorOf(0), "显露态按住 ⌃ 时 default").toBe("default");
  await page.keyboard.up("Control");
  const box = (await page.locator(".cm-content .cm-lp-image img").nth(0).boundingBox())!;
  await page.mouse.click(box.x + 10, box.y + box.height / 2);
  await expect(page.locator(".lumir-link-menu:not([hidden])"), "显露态单击图片弹外层链接菜单（指针与结果一致）").toHaveCount(1);
  await expect(page.locator(".lumir-lightbox-overlay:not([hidden])"), "显露态单击图片不开大图").toHaveCount(0);
});

// 评审 r1 P2-1：外层链接可激活的**任何**图片都按外层链接（单击弹菜单、从不放大），指针一律取链接手形——不只「图片是链接全部内容」那一种。
const MIXED = [
  "[前缀 ![混合甲](assets/badge.svg)](" + url("badge") + ")",
  "[![混合乙](assets/badge.svg) 后缀](" + url("medium") + ")",
  "[![两张甲](assets/badge.svg)![两张乙](assets/medium.svg)](" + url("wide") + ")",
];
test("外观如实：链接里还有文字 / 多张图时，每张图同样取链接手形、单击弹外层链接菜单，尾标仍挂在链接末尾", async ({ page }) => {
  await openScene(page, { "mixed.md": docOf(MIXED) }, "mixed.md", 4);
  const imgs = page.locator(".cm-content .cm-lp-image img");
  const menu = page.locator(".lumir-link-menu:not([hidden])");
  for (let i = 0; i < 4; i++) {
    const im = imgs.nth(i);
    await im.scrollIntoViewIfNeeded();
    const alt = await im.getAttribute("alt");
    expect(await im.evaluate((el) => getComputedStyle(el).cursor), alt + "：链接手形").toBe("pointer");
    await page.keyboard.down("Control");
    await page.mouse.move(3, 3);
    expect(await im.evaluate((el) => getComputedStyle(el).cursor), alt + "：按住 ⌃ 时 default").toBe("default");
    await page.keyboard.up("Control");
    const box = (await im.boundingBox())!;
    await page.mouse.click(box.x + Math.min(10, box.width / 2), box.y + box.height / 2);
    await expect(menu, alt + "：单击弹外层链接的菜单").toHaveCount(1);
    await expect(page.locator(".lumir-lightbox-overlay:not([hidden])"), alt + "：不开大图").toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await page.waitForTimeout(700);
  }
  // 尾标位置不变：不画进图片，仍是链接末尾的那一个（每行一个）。
  const perLine = await page.evaluate(() => [...document.querySelectorAll(".cm-content .cm-line")].filter((l) => l.querySelector(".cm-lp-image")).map((l) => ({
    marks: l.querySelectorAll(".cm-lp-link-mark").length,
    inImage: l.querySelectorAll(".cm-lp-image .cm-lp-link-mark").length,
  })));
  expect(perLine).toEqual([{ marks: 1, inImage: 0 }, { marks: 1, inImage: 0 }, { marks: 1, inImage: 0 }]);
  // 显露态（光标进第一条混合链接）：同样是链接手形。
  const mixedDoc = docOf(MIXED);
  await setSel(page, mixedDoc.indexOf(url("badge")) + 8);
  await settle(page);
  expect(await imgs.nth(0).evaluate((el) => getComputedStyle(el).cursor), "混合链接显露态：链接手形").toBe("pointer");
});

// 评审 r1 P2-2：外层链接不可激活（vault 外文档里的应用内笔记 / 资产链接没有解析基准）时，链接不拦截点击，单击照旧放大——图片保留放大光标；
// 尾标是类别标识，照旧画在图片右下角外侧。同一份文档里的外链徽章作对照（可激活：手形、弹菜单）。
const EXT_PATH = "/tmp/lumir-linked-image-arrow/外部文档.md";
const EXT_DOC = "外部文档。\n\n[![外部笔记徽章](assets/badge.svg)](note.md)\n\n[![外部资产徽章](assets/badge.svg)](files/a.pdf)\n\n[![外部外链徽章](assets/badge.svg)](https://example.invalid/ext)\n\n结尾。\n";
test("不可激活的外层链接（vault 外文档）：图片保留放大光标、单击打开大图、不弹菜单，尾标仍在图片右下角；外链徽章对照", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await stubTauri(page, {
    entries: [...Object.keys(IMAGES).map((p) => ({ path: p, kind: "file" as const, size: IMAGES[p].length, mtime_ms: 0 })), ...BASE_ENTRIES],
    files: { ...IMAGES, ...BASE_FILES },
    attachments: Object.fromEntries(Object.entries(IMAGES).map(([p, s]) => [p, base64Of(s)])),
    externalFiles: { [EXT_PATH]: EXT_DOC },
    config: { keys: {} },
  });
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo-input")).toBeFocused();
  await page.locator(".lumir-qo-input").fill(EXT_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".modeline-path")).toContainText("外部文档.md");
  await expect(page.locator(".cm-lp-image img")).toHaveCount(3);
  await settle(page);
  const got = await readings(page);
  const wraps = page.locator(".cm-content .cm-lp-image");
  const imgs = page.locator(".cm-content .cm-lp-image img");
  const menu = page.locator(".lumir-link-menu:not([hidden])");
  const lightbox = page.locator(".lumir-lightbox-overlay:not([hidden])");
  for (const [i, mark, active] of [[0, "\u2192", false], [1, "\u2197\uFE0E", false], [2, "\u2197\uFE0E", true]] as const) {
    const alt = (await imgs.nth(i).getAttribute("alt")) ?? "";
    expectSameRow(got[i], alt);
    expect(await wraps.nth(i).evaluate((w) => w.querySelector(".cm-lp-image-link-mark")?.textContent ?? null), alt + "：尾标类别").toBe(mark);
    expect(await wraps.nth(i).evaluate((w) => w.classList.contains("cm-lp-image-linked-active")), alt + "：可激活类").toBe(active);
    expect(await imgs.nth(i).evaluate((el) => getComputedStyle(el).cursor), alt + "：指针").toBe(active ? "pointer" : "zoom-in");
    const box = (await imgs.nth(i).boundingBox())!;
    await page.mouse.click(box.x + 10, box.y + box.height / 2);
    if (active) {
      await expect(menu, alt + "：单击弹菜单").toHaveCount(1);
      await expect(lightbox, alt + "：不开大图").toHaveCount(0);
    } else {
      await expect(lightbox, alt + "：单击打开大图").toHaveCount(1);
      await expect(menu, alt + "：不弹菜单").toHaveCount(0);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(lightbox).toHaveCount(0);
    await page.waitForTimeout(700);
  }
});

// 真机 222i（2026-12-13）：⌘-点击宽图本体中部不再打开外链。这里按图片本体中心点 ⌘-点击三种宽度，断言打开外层链接一次、不开大图、不弹菜单；
// 另按真机的步骤序列（先 ⌘-点击徽章、再在首行正文单击、再 ⌘-点击宽图中部）再判一次。读数（posAtCoords 落点与链接区间）写进附注。
for (const k of ["badge", "medium", "wide"] as const) {
  test("⌘-点击套链接图片本体中心打开外层链接（" + k + "）", async ({ page }, info) => {
    await openScene(page, { "linked.md": LINKED_DOC }, "linked.md", 4);
    const i = KINDS.indexOf(k);
    const im = page.locator(".cm-content .cm-lp-image img").nth(i);
    await im.scrollIntoViewIfNeeded();
    await settle(page);
    const box = (await im.boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const link = { from: LINKED_DOC.indexOf(linked(k)), to: LINKED_DOC.indexOf(linked(k)) + linked(k).length };
    const pos = await page.evaluate(([v, x, y]) => (0, eval)(v as string).posAtCoords({ x, y }), [viewJs, at.x, at.y] as const);
    info.annotations.push({ type: "posAtCoords", description: k + "：中心 (" + Math.round(at.x) + "," + Math.round(at.y) + ") → " + pos + "，链接区间 [" + link.from + "," + link.to + ")" });
    const before = (await openedUrls(page)).length;
    await page.keyboard.down("Meta");
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up("Meta");
    await expect.poll(async () => (await openedUrls(page)).slice(before), { message: k + "：⌘-点击图片中心打开外层链接一次" }).toEqual([url(k)]);
    await expect(page.locator(".lumir-lightbox-overlay:not([hidden])"), k + "：不开大图").toHaveCount(0);
    await expect(page.locator(".lumir-link-menu:not([hidden])"), k + "：不弹菜单").toHaveCount(0);
  });
}

test("⌘-点击套链接图片中心：按真机 222i 的步骤序列（⌘-点击徽章 → 首行正文单击 → ⌘-点击宽图中心）", async ({ page }) => {
  await openScene(page, { "linked.md": LINKED_DOC }, "linked.md", 4);
  const center = async (i: number) => {
    const im = page.locator(".cm-content .cm-lp-image img").nth(i);
    await im.scrollIntoViewIfNeeded();
    const b = (await im.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  let at = await center(0);
  let before = (await openedUrls(page)).length;
  await page.keyboard.down("Meta");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up("Meta");
  await expect.poll(async () => (await openedUrls(page)).slice(before)).toEqual([url("badge")]);
  await page.waitForTimeout(700);
  const first = (await page.locator(".cm-content .cm-line").first().boundingBox())!;
  await page.mouse.click(first.x + 40, first.y + first.height / 2);
  await page.waitForTimeout(700);
  at = await center(2);
  before = (await openedUrls(page)).length;
  await page.keyboard.down("Meta");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up("Meta");
  await expect.poll(async () => (await openedUrls(page)).slice(before), { message: "序列末步：⌘-点击宽图中心打开外层链接" }).toEqual([url("wide")]);
  await expect(page.locator(".lumir-lightbox-overlay:not([hidden])")).toHaveCount(0);
});

// ── 像素断言：渲染态（候选图待 lead / Alex 过目）────────────────────────────────
test("像素：四种套链接图片的渲染态（尾标贴右下角外侧）", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "像素基线只在 chromium 口径（元素级）");
  await openScene(page, { "linked.md": LINKED_DOC }, "linked.md", 4);
  // 页面截图按区域裁：内容从标题到第 3 张（满栏宽）所在行的底边，不含状态栏；第 4 张与第 3 张同形态（让出尾标宽度），留给结构断言。
  const content = (await page.locator(".cm-content").boundingBox())!;
  const third = (await page.locator(".cm-content .cm-line:has(.cm-lp-image)").nth(2).boundingBox())!;
  const clip = { x: content.x - 16, y: content.y, width: content.width + 32, height: third.y + third.height - content.y + 8 };
  await expectScreenshot(page, "linked-image-arrow-rendered.png", { clip });
});
