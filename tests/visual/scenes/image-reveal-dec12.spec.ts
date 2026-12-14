import { expect, test, type Page } from "@playwright/test";
import { attachmentReads, openedUrls, stubTauri } from "./tauri-stub";
import { BASE_ENTRIES, BASE_FILES, RESOLVED_EMBED, SVG, base64Of, openDocument } from "./activatable-support";
import { expectScreenshot } from "./expect-screenshot";
// Guards: openspec:editor-live-preview/图片引用的原文与图片并显
// Guards: openspec:attachment-display/编辑器图片的键盘查看（⌘⏎）
// Guards: openspec:activatable-elements/主动作与手势表
// Guards: openspec:editor-live-preview/标准 Markdown 链接的形态分类与 live preview 渲染
// Guards: openspec:editor-live-preview/强调系祖先内的行内构造渲染不变量
// Guards: openspec:keymap-commands/链接跟随——⌘⏎ 与 ⌘-Click 同一命令

// 编辑器图片行「原文与图片并显」与图片的 ⌘⏎ 查看（change add-image-reveal-and-cmd-enter-dec12；Alex 2026-12-12 采纳 C + ⌘⏎ 合并立项，
// 套链接图片外层链接优先、C 覆盖）。两个引擎各判一次（chromium 与 webkit-realua，见 playwright.config.ts）：阅读位置那条只有
// 真机同款 UA 的 WebKit 有区分度（REVIEW.md「浮层 / 菜单关闭后交还焦点」条）。
//
// 「原文可见」的判据取行的**可见文本减去图片 widget 子树**：加载态的状态块里也印着引用原文，直接读行文本会在加载期假绿。
// 每条负向断言（不显露 / 不打开）都配一条同现场的正向对照。

const SRC = "![示例图](assets/sample.svg)";
const EMBED = "![[sample.svg]]";
const LINK_IMG = "![徽章](assets/sample.svg)";
const LINKED = "[" + LINK_IMG + "](https://example.invalid/x)";
const BAD = "![坏图](assets/missing.svg)";
const REMOTE = "![远程](https://example.invalid/r.png)";
const SECOND_SVG = SVG.replace(/<svg /, "<svg data-variant=\"second\" ");
const doc = (body: string): string => "# 图片并显\n\n前言段落文字示例。\n\n" + body + "\n\n后记段落文字示例。\n";
const FILLER = Array.from({ length: 30 }, (_, i) => "第 " + (i + 1) + " 段：把图片推到首屏之下。" + "填充文字。".repeat(6)).join("\n\n");
const TAIL = Array.from({ length: 30 }, (_, i) => "尾部段 " + (i + 1) + "：" + "尾部填充文字。".repeat(6)).join("\n\n");
const LONG_DOC = "# 阅读位置\n\n" + FILLER + "\n\n" + SRC + "\n\n" + TAIL + "\n";
const TABLE_DOC = "# 表格\n\n| 图 | 说明 |\n| --- | --- |\n| " + EMBED + " | 文字 |\n\n后记。\n";

async function openScene(page: Page, text: string, opts: { images?: number; keys?: Record<string, string> } = {}): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 });
  await stubTauri(page, {
    entries: [
      { path: "scene.md", kind: "file", size: text.length, mtime_ms: 0 },
      { path: "assets/second.svg", kind: "file", size: SECOND_SVG.length, mtime_ms: 0 },
      ...BASE_ENTRIES,
    ],
    files: { "scene.md": text, "assets/second.svg": SECOND_SVG, ...BASE_FILES },
    attachments: { "assets/sample.svg": base64Of(SVG), "assets/second.svg": base64Of(SECOND_SVG) },
    links: { [EMBED]: RESOLVED_EMBED },
    config: { keys: opts.keys ?? {} },
  });
  await openDocument(page, "scene.md");
  if ((opts.images ?? 1) > 0) await expect(page.locator(".cm-lp-image img")).toHaveCount(opts.images ?? 1);
  await page.waitForTimeout(120);
}

const viewJs = "(document.querySelector('.cm-content')).cmTile.root.view";
const rangeOf = (text: string, needle: string): { from: number; to: number } => {
  const from = text.indexOf(needle);
  if (from < 0) throw new Error("fixture 里找不到 " + needle);
  return { from, to: from + needle.length };
};
const setSel = (page: Page, anchor: number): Promise<void> =>
  page.evaluate(([v, a]) => {
    const view = (0, eval)(v as string);
    view.dispatch({ selection: { anchor: a } });
    view.focus();
  }, [viewJs, anchor] as const);
const state = (page: Page) =>
  page.evaluate((v) => {
    const view = (0, eval)(v);
    const main = view.state.selection.main;
    return {
      doc: view.state.doc.toString() as string,
      anchor: main.anchor as number,
      head: main.head as number,
      focused: document.activeElement !== null && document.activeElement.closest(".cm-content") !== null,
    };
  }, viewJs);
/** 编辑器里所有行的可见文本（去掉图片 widget 子树与 widget 缓冲），按行拼接。 */
const visibleText = (page: Page): Promise<string> =>
  page.evaluate(() =>
    [...document.querySelectorAll(".cm-content .cm-line")]
      .map((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy.querySelectorAll(".cm-lp-image, .cm-widgetBuffer, .cm-lp-embed-unsupported").forEach((el) => el.remove());
        return copy.textContent ?? "";
      })
      .join("\n"),
  );
/** 图片几何与原文末尾的 caret 底边。 */
const geometry = (page: Page, to: number) =>
  page.evaluate(([v, t]) => {
    const view = (0, eval)(v as string);
    const img = document.querySelector(".cm-lp-image img") as HTMLElement | null;
    const r = img?.getBoundingClientRect() ?? null;
    const end = view.coordsAtPos(t as number, -1);
    const line = img?.closest(".cm-line")?.getBoundingClientRect() ?? null;
    return { img: r && { top: r.top, width: r.width, height: r.height }, srcBottom: end?.bottom ?? null, lineHeight: line?.height ?? null };
  }, [viewJs, to] as const);
const lightbox = (page: Page) => page.locator(".lumir-lightbox-overlay:not([hidden])");
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 250)));

// ── 显露 C：原文与图片并显 ─────────────────────────────────────────────────────

test("光标走进引用：原文在上、图片在下，宽度不变；回到起点恢复渲染态；文档不变", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const { from, to } = rangeOf(text, SRC);
  await setSel(page, from);
  await settle(page);
  expect(await visibleText(page), "起点（端点）不显露").not.toContain(SRC);
  const rendered = await geometry(page, to);
  // 进出显露态是同一个 <img> 节点、不重读附件（评审 r1 P3-2）：先给节点打标记，进出后标记仍在、读取计数不变。
  await page.locator(".cm-lp-image img").evaluate((el) => el.setAttribute("data-probe-same", "1"));
  const reads0 = (await attachmentReads(page)).length;
  await page.keyboard.press("ArrowRight");
  await settle(page);
  expect((await state(page)).head).toBe(from + 1);
  await expect(page.locator(".cm-lp-image img[data-probe-same]"), "进入显露态：同一个 <img> 节点").toHaveCount(1);
  expect((await attachmentReads(page)).length, "进入显露态不重读附件").toBe(reads0);
  expect(await visibleText(page), "进入内部后原文可见").toContain(SRC);
  await expect(page.locator(".cm-lp-image img"), "图片仍在场").toHaveCount(1);
  const revealed = await geometry(page, to);
  expect(revealed.img !== null && rendered.img !== null).toBe(true);
  expect(Math.abs(revealed.img!.width - rendered.img!.width), "图片宽度与渲染态相同").toBeLessThanOrEqual(1);
  expect(revealed.img!.top, "图片在原文下方").toBeGreaterThanOrEqual(revealed.srcBottom! - 1);
  await page.keyboard.press("ArrowLeft");
  await settle(page);
  expect(await visibleText(page), "回到起点恢复渲染态").not.toContain(SRC);
  await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  await expect(page.locator(".cm-lp-image img[data-probe-same]"), "离开显露态：同一个 <img> 节点").toHaveCount(1);
  expect((await attachmentReads(page)).length, "离开显露态不重读附件").toBe(reads0);
  expect((await state(page)).doc).toBe(text);
});

test("端点不显露、内部显露（区分度对照）：起点与终点原文不可见，起点后一格与终点前一格可见", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const { from, to } = rangeOf(text, SRC);
  for (const [pos, shown] of [[from, false], [to, false], [from + 1, true], [to - 1, true]] as const) {
    await setSel(page, pos);
    await settle(page);
    const visible = await visibleText(page);
    expect(visible.includes(SRC), "位置 " + pos + "（from=" + from + "，to=" + to + "）显露应为 " + shown).toBe(shown);
    await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  }
});

for (const [label, ref] of [["标准", SRC], ["方言嵌入", EMBED]] as const) {
  test("↑ / ↓ 经过图片行（" + label + "）：每一步都不落进引用内部、原文不可见、图片行高度不变", async ({ page }) => {
    const text = doc(ref);
    await openScene(page, text);
    const { from, to } = rangeOf(text, ref);
    const height = async (): Promise<number | null> => (await geometry(page, to)).lineHeight;
    const base = await height();
    const walk = async (start: number, key: "ArrowDown" | "ArrowUp"): Promise<void> => {
      await setSel(page, start);
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press(key);
        await settle(page);
        const head = (await state(page)).head;
        expect(head > from && head < to, key + " 第 " + (i + 1) + " 步 head=" + head + " 落进了引用内部").toBe(false);
        expect(await visibleText(page), key + " 第 " + (i + 1) + " 步不显露").not.toContain(ref);
        expect(Math.abs((await height())! - base!), key + " 第 " + (i + 1) + " 步图片行高度不变").toBeLessThanOrEqual(1);
      }
    };
    await walk(text.indexOf("前言段落") + 3, "ArrowDown");
    await walk(text.indexOf("后记段落") + 3, "ArrowUp");
    // 正向对照：同一现场 → 走进内部即显露（判据不是恒不显露）。
    await setSel(page, from);
    await page.keyboard.press("ArrowRight");
    await settle(page);
    expect(await visibleText(page)).toContain(ref);
  });
}

test("方言嵌入同口径：光标在 ![[sample.svg]] 内部时原文可见、图片在原文下方", async ({ page }) => {
  const text = doc(EMBED);
  await openScene(page, text);
  const { from, to } = rangeOf(text, EMBED);
  await setSel(page, from + 4);
  await settle(page);
  expect(await visibleText(page)).toContain(EMBED);
  await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  const g = await geometry(page, to);
  expect(g.img!.top).toBeGreaterThanOrEqual(g.srcBottom! - 1);
  await setSel(page, 2);
  await settle(page);
  expect(await visibleText(page)).not.toContain(EMBED);
});

test("显露态下改路径：图片换成新路径的图，再改成不存在的路径落下读取失败占位；原文始终可见", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const { from } = rangeOf(text, SRC);
  const pathFrom = text.indexOf("assets/sample.svg");
  await setSel(page, from + 3);
  await settle(page);
  const before = await page.locator(".cm-lp-image img").getAttribute("src");
  const replacePath = (path: string, oldLen: number) =>
    page.evaluate(([v, f, len, p]) => {
      const view = (0, eval)(v as string);
      view.dispatch({ changes: { from: f, to: (f as number) + (len as number), insert: p }, selection: { anchor: (f as number) + 1 }, userEvent: "input.type" });
    }, [viewJs, pathFrom, oldLen, path] as const);
  await replacePath("assets/second.svg", "assets/sample.svg".length);
  await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  await expect.poll(() => page.locator(".cm-lp-image img").getAttribute("src"), { message: "图片换成新路径的图" }).not.toBe(before);
  expect(await visibleText(page)).toContain("![示例图](assets/second.svg)");
  await replacePath("assets/missing.svg", "assets/second.svg".length);
  await expect(page.locator(".cm-lp-image .cm-lp-image-error"), "不存在的路径落下读取失败占位").toHaveCount(1);
  await expect(page.locator(".cm-lp-image img")).toHaveCount(0);
  expect(await visibleText(page)).toContain("![示例图](assets/missing.svg)");
});

test("套在链接里的图片：光标在图片部分与链接目标部分时整条链接原文可见、图片保留在原文下方；移出后恢复渲染态", async ({ page }) => {
  const text = doc(LINKED);
  await openScene(page, text);
  const link = rangeOf(text, LINKED);
  const img = rangeOf(text, LINK_IMG);
  for (const pos of [img.from + 2, text.indexOf("example.invalid")]) {
    await setSel(page, pos);
    await settle(page);
    expect(await visibleText(page), "位置 " + pos + "：链接原文可见").toContain(LINKED);
    await expect(page.locator(".cm-lp-image img"), "位置 " + pos + "：图片保留").toHaveCount(1);
    const g = await geometry(page, link.to);
    expect(g.img!.top, "图片在链接原文下方").toBeGreaterThanOrEqual(g.srcBottom! - 1);
  }
  await setSel(page, 2);
  await settle(page);
  expect(await visibleText(page)).not.toContain("](https://example.invalid/x)");
  await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
});

test("表格全屏快照不混入引用原文：编辑器 cell 显露原文（对照），快照里只有图片", async ({ page }) => {
  await openScene(page, TABLE_DOC, { keys: { "Cmd-j": "table.toggle-fullscreen" } });
  const { from } = rangeOf(TABLE_DOC, EMBED);
  await setSel(page, from + 4);
  await settle(page);
  expect(await visibleText(page), "对照：编辑器里 cell 显露了原文").toContain(EMBED);
  await page.keyboard.press("Meta+j");
  const snap = page.locator(".lumir-table-fs-snapshot");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  await expect(snap.locator(".cm-lp-image img"), "快照里图片保持渲染形态").toHaveCount(1);
  const snapText = await snap.evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(".cm-lp-image").forEach((x) => x.remove());
    return copy.textContent ?? "";
  });
  expect(snapText, "快照文本不含引用原文").not.toContain(EMBED);
  expect(snapText, "快照确实克隆了这张表（正观测）").toContain("文字");
});

test("图片已在显露态时双击左半：光标仍落在起点后一格（并显态下 widget 挂在末尾）", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const { from } = rangeOf(text, SRC);
  await setSel(page, from + 6);
  await settle(page);
  expect(await visibleText(page)).toContain(SRC);
  const box = (await page.locator(".cm-lp-image img").boundingBox())!;
  await page.locator(".cm-lp-image img").dblclick({ position: { x: 12, y: box.height / 2 } });
  await expect(lightbox(page)).toHaveCount(0);
  const after = await state(page);
  expect(after.head, "左半 → 起点之后一格").toBe(from + 1);
  expect(after.doc).toBe(text);
});

// ── ⌘⏎ 查看图片 ───────────────────────────────────────────────────────────────

async function cmdEnterOpens(page: Page, pos: number): Promise<boolean> {
  await setSel(page, pos);
  await settle(page);
  await page.keyboard.press("Meta+Enter");
  await page.waitForTimeout(250);
  const open = (await lightbox(page).count()) > 0;
  if (open) {
    const big = await lightbox(page).locator(".lumir-lightbox-img").getAttribute("src");
    const inline = await page.locator(".cm-lp-image img").first().getAttribute("src");
    expect(big, "放大图与内联图取同一图像源").toBe(inline);
    await page.keyboard.press("Escape");
    await expect(lightbox(page)).toHaveCount(0);
  }
  return open;
}

test("⌘⏎：光标在起点与内部打开大图（同一图像源、不读第二次字节），终点不打开；文档与选区不变，关闭后焦点回编辑器", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const { from, to } = rangeOf(text, SRC);
  for (const [pos, expected] of [[from, true], [from + 5, true], [to, false]] as const) {
    await setSel(page, pos);
    await settle(page);
    const reads = (await attachmentReads(page)).length;
    const before = await state(page);
    expect(await cmdEnterOpens(page, pos), "位置 " + pos + "（from=" + from + "，to=" + to + "）按 ⌘⏎ 打开应为 " + expected).toBe(expected);
    const after = await state(page);
    expect([after.doc, after.anchor, after.head]).toEqual([before.doc, before.anchor, before.head]);
    expect(after.focused, "焦点在编辑器").toBe(true);
    expect((await attachmentReads(page)).length, "⌘⏎ 打开前后附件读取次数不变").toBe(reads);
  }
});

test("⌘⏎：方言嵌入 ![[sample.svg]] 内部同样打开大图", async ({ page }) => {
  const text = doc(EMBED);
  await openScene(page, text);
  const { from } = rangeOf(text, EMBED);
  expect(await cmdEnterOpens(page, from + 4)).toBe(true);
});

test("⌘⏎：读取失败与远程占位的引用无操作（不弹提示），同文档里已渲染的图片能打开（正向对照）", async ({ page }) => {
  const text = doc(BAD + "\n\n" + REMOTE + "\n\n" + SRC);
  await openScene(page, text);
  await expect(page.locator(".cm-lp-image-error")).toHaveCount(2);
  const toasts = async (): Promise<number> => page.locator(".lumir-toast-stack > *").count();
  for (const ref of [BAD, REMOTE]) {
    const { from } = rangeOf(text, ref);
    const before = await state(page);
    const t0 = await toasts();
    expect(await cmdEnterOpens(page, from + 3), ref + " 不打开").toBe(false);
    expect(await toasts(), ref + " 不弹提示").toBe(t0);
    expect((await state(page)).doc).toBe(before.doc);
  }
  expect(await cmdEnterOpens(page, rangeOf(text, SRC).from + 3), "正向对照：已渲染的图片能打开").toBe(true);
});

test("套在链接里的图片：⌘⏎ 在图片部分与目标部分都跟随外层链接、不开大图；单击弹链接菜单、⌘-点击打开链接（鼠标现状）", async ({ page }) => {
  const text = doc(LINKED);
  await openScene(page, text);
  const img = rangeOf(text, LINK_IMG);
  for (const pos of [img.from, img.from + 3, text.indexOf("example.invalid")]) {
    const n = (await openedUrls(page)).length;
    await setSel(page, pos);
    await settle(page);
    await page.keyboard.press("Meta+Enter");
    await page.waitForTimeout(250);
    await expect(lightbox(page), "位置 " + pos + " 不开大图").toHaveCount(0);
    expect((await openedUrls(page)).slice(n), "位置 " + pos + " 跟随外层链接").toEqual(["https://example.invalid/x"]);
  }
  // ⌥⏎ 在图片部分：外层链接是外链 → 弹链接菜单。
  await setSel(page, img.from + 3);
  await settle(page);
  await page.keyboard.press("Alt+Enter");
  await expect(page.locator(".lumir-link-menu:not([hidden])"), "⌥⏎ 在图片部分弹外层链接的菜单").toHaveCount(1);
  await page.keyboard.press("Escape");
  // 鼠标现状：光标移出链接后（渲染态）单击图片弹菜单、⌘-点击打开链接，都不开大图。
  await setSel(page, 2);
  await settle(page);
  await page.locator(".cm-lp-image img").click();
  await page.waitForTimeout(250);
  await expect(page.locator(".lumir-link-menu:not([hidden])")).toHaveCount(1);
  await expect(lightbox(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  const n = (await openedUrls(page)).length;
  await page.locator(".cm-lp-image img").click({ modifiers: ["Meta"] });
  await page.waitForTimeout(250);
  expect((await openedUrls(page)).slice(n)).toEqual(["https://example.invalid/x"]);
  await expect(lightbox(page)).toHaveCount(0);
});

test("⌘⏎：组合期（IME）不打开，组合结束后打开", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const { from } = rangeOf(text, SRC);
  await setSel(page, from + 3);
  await settle(page);
  await page.evaluate(() => {
    document.querySelector(".cm-content")!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  });
  expect(await page.evaluate((v) => (0, eval)(v).compositionStarted, viewJs), "前提：编辑器处于组合期").toBe(true);
  await page.keyboard.press("Meta+Enter");
  await page.waitForTimeout(250);
  await expect(lightbox(page), "组合期不打开").toHaveCount(0);
  await page.evaluate(() => {
    document.querySelector(".cm-content")!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
  });
  await page.waitForTimeout(150);
  expect(await cmdEnterOpens(page, from + 3), "组合结束后打开").toBe(true);
});

test("⌘⏎ 打开与 Esc 关闭不改变阅读位置：光标所在引用在视口上方一屏以外、图片仍在渲染视口内", async ({ page }) => {
  await openScene(page, LONG_DOC, { images: 0 });
  const { from } = rangeOf(LONG_DOC, SRC);
  await setSel(page, from + 3);
  await page.evaluate((v) => (0, eval)(v).dispatch({ scrollIntoView: true }), viewJs);
  await settle(page);
  await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  // 把视口按 50px 一步往下滚，直到光标在视口上方 ≥ 620px：引用行离开视口一屏以上，但仍留在 CM 的渲染视口内（图片 DOM 在场）。
  // 实测（两引擎）光标在视口上方约 600–720px 时图片仍在渲染视口里，再远 CM 就把那一行换成占位——取第一个越过 620 的位置。
  for (let i = 0; i < 80; i += 1) {
    const above = await page.evaluate((v) => {
      const view = (0, eval)(v);
      const c = view.coordsAtPos(view.state.selection.main.head, 1);
      return c === null ? -1 : view.scrollDOM.getBoundingClientRect().top - c.bottom;
    }, viewJs);
    if (above >= 620) break;
    // 先 200px 一步、近阈值改 50px 一步，每步等渲染视口更新落地（步长与等待按实测读数取，两引擎同口径）。
    const step = above < 250 ? 200 : 50;
    await page.evaluate(([v, s]) => void ((0, eval)(v as string).scrollDOM.scrollTop += s as number), [viewJs, step] as const);
    await page.waitForTimeout(300);
  }
  // CM 换渲染视口的时机随引擎与滚动节奏不同：越过阈值时那一行已被换成占位的话，10px 一步往回滚，直到图片 DOM 回到渲染视口
  //（光标仍须在视口上方 ≥ 600px，见下面的前提断言）。
  for (let i = 0; i < 12 && (await page.locator(".cm-lp-image img").count()) === 0; i += 1) {
    await page.evaluate((v) => void ((0, eval)(v).scrollDOM.scrollTop -= 10), viewJs);
    await page.waitForTimeout(150);
  }
  await settle(page);
  const reading = () =>
    page.evaluate((v) => {
      const view = (0, eval)(v);
      const img = document.querySelector(".cm-lp-image img");
      const c = view.coordsAtPos(view.state.selection.main.head, 1);
      return { top: view.scrollDOM.scrollTop as number, imgInDom: img !== null && img.isConnected, caretAbove: c === null ? -1 : view.scrollDOM.getBoundingClientRect().top - c.bottom };
    }, viewJs);
  const before = await reading();
  expect(before.imgInDom, "前提：图片 DOM 仍在渲染视口内（读数 " + JSON.stringify(before) + "）").toBe(true);
  expect(before.caretAbove, "前提：光标在视口上方 ≥ 600px（约一屏）").toBeGreaterThanOrEqual(600);
  await page.keyboard.press("Meta+Enter");
  await expect(lightbox(page)).toBeVisible();
  await settle(page);
  expect(Math.abs((await reading()).top - before.top), "打开大图不滚动").toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await expect(lightbox(page)).toHaveCount(0);
  await settle(page);
  const after = await reading();
  expect(Math.abs(after.top - before.top), "scrollTop " + before.top + " → " + after.top).toBeLessThanOrEqual(1);
  expect((await state(page)).focused, "关闭后焦点回编辑器").toBe(true);
});

test("命令名：键位查看面板里 ⌘⏎ 的标签是「打开链接 / 查看图片」", async ({ page }) => {
  await openScene(page, doc(SRC));
  await page.keyboard.press("Meta+/");
  await expect(page.locator(".lumir-bindings-panel")).toBeVisible();
  await page.locator("#lumir-bindings-input").fill("查看图片");
  await expect(page.locator("#lumir-bindings-list")).toContainText("打开链接 / 查看图片");
});

// ── 评审 r1 返修 ───────────────────────────────────────────────────────────────

for (const [label, body, needle, caretOf] of [
  ["粗体里的图片", "**" + SRC + "**", SRC, (t: string) => t.indexOf(SRC) + 3],
  ["粗体里套链接的图片", "**" + LINKED + "**", LINKED, (t: string) => t.indexOf("example.invalid")],
] as const) {
  test("强调里的图片（" + label + "）：强调显露时原文可见、图片保留在原文下方、不重读附件（评审 r1 P2-1）", async ({ page }) => {
    const text = doc(body);
    await openScene(page, text);
    expect(await visibleText(page), "前提：渲染态原文不可见").not.toContain(needle);
    await page.locator(".cm-lp-image img").evaluate((el) => el.setAttribute("data-probe-same", "1"));
    const reads0 = (await attachmentReads(page)).length;
    await setSel(page, caretOf(text));
    await settle(page);
    expect(await visibleText(page), "强调显露：原文可见").toContain(needle);
    await expect(page.locator(".cm-lp-image img"), "图片保留").toHaveCount(1);
    await expect(page.locator(".cm-lp-image img[data-probe-same]"), "同一个 <img> 节点").toHaveCount(1);
    expect((await attachmentReads(page)).length, "不重读附件").toBe(reads0);
    const g = await geometry(page, rangeOf(text, needle).to);
    expect(g.img!.top, "图片在原文下方").toBeGreaterThanOrEqual(g.srcBottom! - 1);
    // 移出后恢复渲染态（正向对照：判据不是恒显露）。
    await setSel(page, 2);
    await settle(page);
    expect(await visibleText(page)).not.toContain(needle);
    await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  });
}

test("首尾紧贴的两张相同图片：光标在第一张里 ⌘⏎ 打开、双击第一张左半落在第一张起点后一格（评审 r1 P3-1）", async ({ page }) => {
  const text = doc(SRC + SRC);
  await openScene(page, text, { images: 2 });
  const first = text.indexOf(SRC);
  const second = first + SRC.length;
  expect(await cmdEnterOpens(page, first + 3), "第一张内部 ⌘⏎ 打开").toBe(true);
  expect(await cmdEnterOpens(page, second + 3), "对照：第二张内部 ⌘⏎ 打开").toBe(true);
  // 第一张处于显露态（光标在其内部）时双击它的左半：光标落在第一张起点后一格，不是第二张。
  await setSel(page, first + 6);
  await settle(page);
  const img = page.locator(".cm-lp-image img").first();
  const box = (await img.boundingBox())!;
  await img.dblclick({ position: { x: 12, y: box.height / 2 } });
  await expect(lightbox(page)).toHaveCount(0);
  expect((await state(page)).head, "落在第一张起点后一格").toBe(first + 1);
});

test("显露态下在替代文字里组合输入（合成 composition）：组合期图片不重建、不重读，提交后文档正确（评审 r1 P3-3）", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const altEnd = text.indexOf("](assets/sample.svg)");
  await setSel(page, altEnd);
  await settle(page);
  expect(await visibleText(page), "前提：显露态").toContain(SRC);
  await page.locator(".cm-lp-image img").evaluate((el) => el.setAttribute("data-probe-same", "1"));
  const reads0 = (await attachmentReads(page)).length;
  await page.evaluate(() => {
    document.querySelector(".cm-content")!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  });
  expect(await page.evaluate((v) => (0, eval)(v).compositionStarted, viewJs), "前提：组合期").toBe(true);
  await page.keyboard.insertText("中文");
  await settle(page);
  await expect(page.locator(".cm-lp-image img[data-probe-same]"), "组合期图片不重建（同一 <img> 节点）").toHaveCount(1);
  expect((await attachmentReads(page)).length, "组合期不重读附件").toBe(reads0);
  await page.evaluate(() => {
    document.querySelector(".cm-content")!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "中文" }));
  });
  await settle(page);
  const after = await state(page);
  expect(after.doc, "提交后文档正确").toBe(text.replace("![示例图]", "![示例图中文]"));
  await expect(page.locator(".cm-lp-image img"), "图片仍在场").toHaveCount(1);
  expect(await page.locator(".cm-lp-image img").getAttribute("alt"), "alt 随原文更新").toBe("![示例图中文](assets/sample.svg)");
});

test("跨图片的非空选区：引用原文显露、图片在场、选中底色覆盖引用行，复制内容等于选区原文（评审 r1 P3-3）", async ({ page }) => {
  const text = doc(SRC);
  await openScene(page, text);
  const a = text.indexOf("前言段落") + 2;
  const b = text.indexOf("后记段落") + 2;
  await page.evaluate(([v, a, b]) => {
    const view = (0, eval)(v as string);
    view.dispatch({ selection: { anchor: a, head: b } });
    view.focus();
  }, [viewJs, a, b] as const);
  await settle(page);
  expect(await visibleText(page), "选区盖住引用：原文显露").toContain(SRC);
  await expect(page.locator(".cm-lp-image img"), "图片在场").toHaveCount(1);
  const covered = await page.evaluate(([v, f]) => {
    const view = (0, eval)(v as string);
    const c = view.coordsAtPos(f as number, 1);
    const mid = c === null ? -1 : (c.top + c.bottom) / 2;
    return [...document.querySelectorAll(".cm-selectionBackground")].some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.top <= mid && r.bottom >= mid;
    });
  }, [viewJs, rangeOf(text, SRC).from + 3] as const);
  expect(covered, "引用原文所在行有选中底色").toBe(true);
  await page.evaluate(() => {
    window.addEventListener("copy", (e) => {
      (window as unknown as { __copied: string }).__copied = (e as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
    });
  });
  await page.keyboard.press("Meta+c");
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => (window as unknown as { __copied?: string }).__copied), "复制内容等于选区原文").toBe(text.slice(a, b));
});

// ── 像素断言：并显态（候选图 lead 2026-12-12 依 Alex 授权代过目放行）────────────────────────────────
// 元素级（图片所在的那一行），只在 chromium：基线是 1200×800 CSS 像素的 chromium 口径（tests/visual/README.md），webkit 不另立基线。

for (const [label, ref, caret] of [
  ["普通图片", SRC, (text: string) => rangeOf(text, SRC).from + 3],
  ["套链接图片", LINKED, (text: string) => text.indexOf("example.invalid")],
] as const) {
  test("像素：并显态（" + label + "）——原文一行在上、图片在下、宽度不变", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "像素基线只在 chromium 口径（元素级）");
    const text = doc(ref);
    await openScene(page, text);
    await setSel(page, caret(text));
    await settle(page);
    expect(await visibleText(page), "前提：处于并显态").toContain(ref);
    await expectScreenshot(page.locator(".cm-line:has(.cm-lp-image)"), "image-reveal-" + (label === "普通图片" ? "standard" : "linked") + ".png");
  });
}
