import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { BASE_ENTRIES, BASE_FILES, SVG, base64Of, openDocument } from "./activatable-support";
// Guards: openspec:attachment-display/图片单击放大查看（lightbox）
// Guards: openspec:activatable-elements/主动作与手势表
// Guards: openspec:activatable-elements/可激活元素的外观如实
// Guards: adr:0010
// Guards: openspec:editor-live-preview/图片引用的原文与图片并显

// 编辑器里单击图片打开大图（change fix-editor-image-click-dec12；Alex 2026-12-12 采纳 B：单击放大，进源码改用方向键或双击；
// ADR 0010 第 3 条手势表）。两个引擎各判一次（chromium 与 webkit-realua，见 playwright.config.ts）：
// 阅读位置那一组只有真机同款 UA 的 WebKit 有区分度（REVIEW.md「浮层 / 菜单关闭后交还焦点」条）。
//
// 每条负向断言（不放大 / 不进源码）都紧跟一次正向对照点击（真的放大）——判据没有区分度时（恒不放大）正向对照先红。

const SOURCE = "![示例图](assets/sample.svg)";
const FILLER = Array.from({ length: 30 }, (_, i) => "第 " + (i + 1) + " 段：把图片推到首屏之下。" + "填充文字。".repeat(6)).join("\n\n");
const TAIL = Array.from({ length: 24 }, (_, i) => "尾部段 " + (i + 1) + "：" + "尾部填充文字。".repeat(6)).join("\n\n");
const SHORT_DOC = "# 图片点击\n\n前言段落。\n\n" + SOURCE + "\n\n后记段落。\n";
const LONG_DOC = "# 阅读位置\n\n" + FILLER + "\n\n" + SOURCE + "\n\n" + TAIL + "\n";

type CmView = {
  state: { selection: { main: { anchor: number; head: number } }; doc: { toString(): string; length: number } };
  scrollDOM: HTMLElement;
  compositionStarted: boolean;
  dispatch(spec: unknown): void;
  focus(): void;
  coordsAtPos(pos: number, side?: number): { top: number; bottom: number } | null;
};
/** 页内全局 helper（openScene 里安装）：page.evaluate 的回调在页面里序列化执行，看不到模块作用域的函数。 */
declare const viewOf: () => CmView;

async function openScene(page: Page, doc: string, rendered = true): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 });
  await stubTauri(page, {
    entries: [{ path: "scene.md", kind: "file", size: doc.length, mtime_ms: 0 }, ...BASE_ENTRIES],
    files: { "scene.md": doc, ...BASE_FILES },
    attachments: { "assets/sample.svg": base64Of(SVG) },
    links: {},
    config: { keys: {} },
  });
  await openDocument(page, "scene.md");
  // 长文档里图片在首屏之外（视口虚拟化），渲染态由 scrollToImage 在滚到之后判。
  if (rendered) await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  await page.evaluate(() => {
    (window as unknown as { viewOf: () => CmView }).viewOf = () =>
      (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
  });
  await page.waitForTimeout(120);
}

const image = (page: Page) => page.locator(".cm-lp-image img");
const overlay = (page: Page) => page.locator(".lumir-lightbox-overlay:not([hidden])");
const snapshot = (page: Page) =>
  page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return {
      doc: view.state.doc.toString() as string,
      anchor: main.anchor as number,
      head: main.head as number,
      imgs: document.querySelectorAll(".cm-lp-image img").length,
      focused: document.activeElement !== null && document.activeElement.closest(".cm-content") !== null,
    };
  });
const sourceRange = (page: Page): Promise<{ from: number; to: number }> =>
  page.evaluate((source) => {
    const text = viewOf().state.doc.toString();
    const from = text.indexOf(source);
    return { from, to: from + source.length };
  }, SOURCE);
const setSelection = (page: Page, anchor: number, head: number = anchor): Promise<void> =>
  page.evaluate(
    ({ anchor, head }) => {
      const view = viewOf();
      view.dispatch({ selection: { anchor, head } });
      view.focus();
    },
    { anchor, head },
  );

/** 正向对照：普通点击图片一次，遮罩打开；随后 Esc 关闭并回到干净现场。 */
async function positiveControl(page: Page, why: string): Promise<void> {
  await image(page).click();
  await expect(overlay(page), "正向对照（" + why + "）：普通点击必须放大，否则上面的「不放大」断言没有区分度").toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overlay(page)).toHaveCount(0);
}

test("单击图片打开大图：遮罩与图片可见，文档 / 选区 / 渲染态都不变", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  await setSelection(page, 2);
  const before = await snapshot(page);
  await image(page).click();
  await expect(overlay(page)).toBeVisible();
  const big = await overlay(page).locator(".lumir-lightbox-img").boundingBox();
  expect(big !== null && big.width > 0 && big.height > 0, "放大图渲染尺寸非零").toBe(true);
  const after = await snapshot(page);
  expect({ doc: after.doc, anchor: after.anchor, head: after.head, imgs: after.imgs }).toEqual({ doc: before.doc, anchor: before.anchor, head: before.head, imgs: 1 });
});

test("单击图片不改变非空选区（选区显露口径不受影响）", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  const { from, to } = await sourceRange(page);
  await setSelection(page, from - 4, to + 4);
  const before = await snapshot(page);
  await image(page).click();
  await expect(overlay(page)).toBeVisible();
  const after = await snapshot(page);
  expect([after.anchor, after.head, after.imgs]).toEqual([before.anchor, before.head, 1]);
});

for (const way of ["Esc", "点击遮罩", "遮罩内双击图片"] as const) {
  test("大图的关闭路径「" + way + "」：遮罩消失、焦点回编辑器、选区与文档不变", async ({ page }) => {
    await openScene(page, SHORT_DOC);
    await setSelection(page, 2);
    const before = await snapshot(page);
    await image(page).click();
    await expect(overlay(page)).toBeVisible();
    if (way === "Esc") await page.keyboard.press("Escape");
    else if (way === "点击遮罩") await page.mouse.click(8, 8);
    else await overlay(page).locator(".lumir-lightbox-img").dblclick();
    await expect(overlay(page)).toHaveCount(0);
    const after = await snapshot(page);
    expect(after.focused, "关闭后焦点回到编辑器").toBe(true);
    expect([after.doc, after.anchor, after.head]).toEqual([before.doc, before.anchor, before.head]);
  });
}

test("⌘-点击与普通点击同结果（放大）", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  await image(page).click({ modifiers: ["Meta"] });
  await expect(overlay(page)).toBeVisible();
});

test("⌃ / ⇧ / ⌥-点击、右键、元素内拖拽都不放大；每一项之后的普通点击仍放大", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  const before = await snapshot(page);
  for (const modifier of ["Control", "Shift", "Alt"] as const) {
    await image(page).click({ modifiers: [modifier] });
    await page.waitForTimeout(120);
    await expect(overlay(page), modifier + "-点击不放大").toHaveCount(0);
    // macOS 上 ⌃-点击由系统转为次级点击（chromium 只发 contextmenu、不发 click）：补发带修饰的合成 click，
    // 让「处理器是否认修饰键」也被判到（同普查场景的口径）。
    await image(page).evaluate((el, key) => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1, [key]: true }));
    }, modifier === "Control" ? "ctrlKey" : modifier === "Shift" ? "shiftKey" : "altKey");
    await page.waitForTimeout(120);
    await expect(overlay(page), modifier + " 合成 click 不放大").toHaveCount(0);
    await positiveControl(page, modifier);
  }
  await image(page).click({ button: "right" });
  await page.waitForTimeout(120);
  await expect(overlay(page), "右键不放大").toHaveCount(0);
  await page.keyboard.press("Escape");
  await positiveControl(page, "右键");
  // 元素内拖拽：起止都在图片内、位移远超点击抖动。
  const box = (await image(page).boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height / 2 + 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  await expect(overlay(page), "拖拽不放大").toHaveCount(0);
  await positiveControl(page, "拖拽");
  const after = await snapshot(page);
  expect([after.doc, after.imgs]).toEqual([before.doc, 1]);
});

test("组合期（IME）单击图片不放大，组合结束后恢复", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  await setSelection(page, 2);
  await page.evaluate(() => {
    document.querySelector(".cm-content")!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  });
  expect(await page.evaluate(() => viewOf().compositionStarted), "前提：编辑器处于组合期（compositionstart 已被 CM 接住）").toBe(true);
  await image(page).click();
  await page.waitForTimeout(150);
  await expect(overlay(page), "组合期不放大").toHaveCount(0);
  await page.evaluate(() => {
    document.querySelector(".cm-content")!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
  });
  await page.waitForTimeout(150);
  await positiveControl(page, "组合结束");
});

test("双击图片：大图收起，光标进入该引用的源码区间（左半取起点后一格，右半取终点前一格），文档不变、图片仍渲染", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  const { from, to } = await sourceRange(page);
  const before = await snapshot(page);
  await setSelection(page, 2);
  const box = (await image(page).boundingBox())!;
  await image(page).dblclick({ position: { x: 12, y: box.height / 2 } });
  await expect(overlay(page), "双击后大图收起").toHaveCount(0);
  let after = await snapshot(page);
  expect(after.head, "左半 → 起点之后一格").toBe(from + 1);
  expect(after.anchor).toBe(from + 1);
  expect(after.doc).toBe(before.doc);
  expect(after.imgs, "进入源码区间后图片仍在场（并显：原文在上、图片在下，change add-image-reveal-and-cmd-enter-dec12）").toBe(1);
  expect(after.focused, "焦点在编辑器").toBe(true);

  await setSelection(page, 2);
  await image(page).dblclick({ position: { x: box.width - 12, y: box.height / 2 } });
  await expect(overlay(page)).toHaveCount(0);
  after = await snapshot(page);
  expect(after.head, "右半 → 终点之前一格").toBe(to - 1);
  expect(after.doc).toBe(before.doc);
});

test("双击兜底：第一击带 ⇧（不放大）、第二击无修饰，图片自己的 dblclick 监听仍把光标放进源码区间且不出现遮罩", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  const { from, to } = await sourceRange(page);
  const before = await snapshot(page);
  await setSelection(page, 2);
  const box = (await image(page).boundingBox())!;
  for (const [side, x, expected] of [
    ["左半", box.x + 12, from + 1],
    ["右半", box.x + box.width - 12, to - 1],
  ] as const) {
    await setSelection(page, 2);
    const y = box.y + box.height / 2;
    await page.keyboard.down("Shift");
    await page.mouse.click(x, y);
    await page.keyboard.up("Shift");
    await page.waitForTimeout(80);
    await expect(overlay(page), "第一击带 ⇧ 不放大").toHaveCount(0);
    expect((await snapshot(page)).head, "第一击不动选区").toBe(2);
    // 第二击：detail 2、无修饰，落在图片自己身上（没有遮罩盖着）。
    // 注意：page.mouse.click(…, { clickCount: 2 }) 会先发一次 detail 1 的完整点击（那会放大、走升级路径），不是这里要测的形态；
    // 单独发一个 detail 2 的按下 / 抬起，才是「第一击没有放大、第二击直接落在图片上」。
    await page.mouse.move(x, y);
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await page.waitForTimeout(120);
    await expect(overlay(page), "兜底路径不放大").toHaveCount(0);
    const after = await snapshot(page);
    expect(after.head, side + "：光标进入源码区间（取按下一侧）").toBe(expected);
    expect(after.doc).toBe(before.doc);
    expect(after.focused, "焦点在编辑器").toBe(true);
  }
  // 区分度对照：同一张图的普通单击仍放大（上面的「不放大」不是图点不开）。
  await positiveControl(page, "兜底");
});

test("方向键进入源码区间的口径不变：从起点右移一步到起点后一格、从终点左移一步到终点前一格，且不放大", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  const { from, to } = await sourceRange(page);
  await setSelection(page, from);
  await page.keyboard.press("ArrowRight");
  expect((await snapshot(page)).head).toBe(from + 1);
  await setSelection(page, to);
  await page.keyboard.press("ArrowLeft");
  expect((await snapshot(page)).head).toBe(to - 1);
  await expect(overlay(page)).toHaveCount(0);
});

test("指针外观：悬停 zoom-in，按住 ⌘ 仍是 zoom-in，按住 ⌃ 是 default，松开恢复", async ({ page }) => {
  await openScene(page, SHORT_DOC);
  const cursor = (): Promise<string> => image(page).evaluate((el) => getComputedStyle(el).cursor);
  await image(page).hover();
  expect(await cursor()).toBe("zoom-in");
  await page.keyboard.down("Meta");
  expect(await cursor()).toBe("zoom-in");
  await page.keyboard.up("Meta");
  await page.keyboard.down("Control");
  await image(page).hover();
  expect(await cursor(), "按住 ⌃ 时不显示放大镜（⌃-点击让回系统）").toBe("default");
  await page.keyboard.up("Control");
  await image(page).hover();
  expect(await cursor()).toBe("zoom-in");
});

// ── 阅读位置：关闭大图交还焦点不得改变视口（REVIEW.md「浮层 / 菜单关闭后交还焦点」条；WebKit 必测）────────

const TOLERANCE_PX = 1;
const MIN_CARET_ABOVE_PX = 600;
const scrollTop = (page: Page): Promise<number> => page.evaluate(() => viewOf().scrollDOM.scrollTop);
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 250)));

/** 光标在文档前部并持焦，视口滚到图片处；返回滚动后的 scrollTop（输入分布是断言不是前提：光标在视口上方 ≥ 一屏）。 */
async function scrollToImage(page: Page): Promise<number> {
  await setSelection(page, 20);
  for (let i = 0; i < 40; i += 1) {
    if ((await image(page).count()) > 0) break;
    await page.evaluate(() => void (viewOf().scrollDOM.scrollTop += 400));
    await page.waitForTimeout(60);
  }
  await expect(image(page)).toBeVisible();
  await page.evaluate(() => {
    const el = document.querySelector(".cm-lp-image img")!;
    viewOf().scrollDOM.scrollTop += el.getBoundingClientRect().top - 300;
  });
  await page.waitForTimeout(200);
  const { top, caretAbove } = await page.evaluate(() => {
    const view = viewOf();
    const c = view.coordsAtPos(view.state.selection.main.head, 1);
    return { top: view.scrollDOM.scrollTop, caretAbove: c === null ? Number.POSITIVE_INFINITY : view.scrollDOM.getBoundingClientRect().top - c.bottom };
  });
  expect(caretAbove, "光标必须在视口上方 ≥ 一屏，否则引擎的聚焦揭示不会发生").toBeGreaterThanOrEqual(MIN_CARET_ABOVE_PX);
  expect(top).toBeGreaterThan(800);
  return top;
}

for (const way of ["Esc", "点击遮罩", "遮罩内双击图片", "双击图片进入源码"] as const) {
  test("阅读位置：光标在视口外，单击放大后经「" + way + "」关闭不改变 scrollTop", async ({ page }) => {
    await openScene(page, LONG_DOC, false);
    const before = await scrollToImage(page);
    if (way === "双击图片进入源码") {
      await image(page).dblclick();
      await expect(overlay(page)).toHaveCount(0);
    } else {
      await image(page).click();
      await expect(overlay(page)).toBeVisible();
      await settle(page);
      expect(Math.abs((await scrollTop(page)) - before), "打开大图本身不滚动").toBeLessThanOrEqual(TOLERANCE_PX);
      if (way === "Esc") await page.keyboard.press("Escape");
      else if (way === "点击遮罩") await page.mouse.click(8, 8);
      else await overlay(page).locator(".lumir-lightbox-img").dblclick();
      await expect(overlay(page)).toHaveCount(0);
    }
    await settle(page);
    const after = await scrollTop(page);
    expect(Math.abs(after - before), "scrollTop " + before + " → " + after + "（关闭路径：" + way + "）").toBeLessThanOrEqual(TOLERANCE_PX);
    // 随后的键盘落在编辑器上（焦点确实回来了）。
    expect((await snapshot(page)).focused).toBe(true);
  });
}
