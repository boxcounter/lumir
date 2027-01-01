import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:activatable-elements/链接菜单
// Guards: openspec:keymap-commands/链接菜单命令——link.actions
// Guards: docs/specs/selector-contract.md#C8 — 打开与关闭不改变阅读位置

// 链接菜单关闭 / 再点击不得改变阅读位置（change align-link-activation-dec11，Alex 2026-12-12 真机手感验收缺陷：
// 普通点击外链弹出菜单后，再点一下链接或点「复制链接」，视口自动跳到同文件的另一段内容，不稳定复现）。
//
// 判别层是 playwright.config.ts 的 webkit-realua（真机同款 UA、没有 CM 的回写兜底）：聚焦揭示是**引擎**接管的
// 视口动作，chromium 的 preventScroll 把它挡住，所以 chromium 这一支只是结构护栏（M280 同款口径）。
// 输入分布与 M280 一致：编辑器持焦、caret 在视口**上方 ≥ 一屏**（点击前光标在文档前部，视口滚到后部的外链处）；
// 判据：菜单四条关闭路径（复制链接 / Esc / 再点一次链接 / 点别处）前后 scrollDOM.scrollTop 不变（±1px）。

const URL_A = "https://example.invalid/far/below";
const URL_B = "https://example.invalid/far/other";
const INTRO = Array.from({ length: 30 }, (_, i) => "第 " + (i + 1) + " 段：把链接推到首屏之下。" + "填充文字。".repeat(6)).join("\n\n");
const TAIL = Array.from({ length: 24 }, (_, i) => "尾部段 " + (i + 1) + "：" + "尾部填充文字。".repeat(6)).join("\n\n");
const DOC = "# 阅读位置\n\n" + INTRO + "\n\n这里有一条 [远处的链接](" + URL_A + ") 在正文中段，旁边还有 [锚点](#阅读位置) 与 [另一条链接](" + URL_B + ")。\n\n" + TAIL + "\n";

const TOLERANCE_PX = 1;
/** caret 与视口顶的最小距离（px）：「≥ 一屏」（视口高 800）。 */
const MIN_CARET_ABOVE_PX = 800;

type CmView = {
  state: { selection: { main: { head: number } } };
  scrollDOM: HTMLElement;
  coordsAtPos(pos: number, side?: number): { top: number; bottom: number } | null;
  dispatch(spec: unknown): void;
  focus(): void;
};

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 });
  await stubTauri(page, {
    entries: [{ path: "scene.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "scene.md": DOC },
    links: {},
  });
  await page.goto("/");
  await page.locator('.ft-row[title="scene.md"]').click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expectCurrentDoc(page, "scene.md");
  await page.waitForTimeout(150);
}

const scrollTop = (page: Page): Promise<number> =>
  page.evaluate(() => (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view.scrollDOM.scrollTop);

/** 把光标放到文档前部并持焦，再把视口滚到远处链接处；返回滚动后的 scrollTop 与「caret 在视口上方多少 px」。 */
async function scrollToLink(page: Page): Promise<{ top: number; caretAbove: number }> {
  await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: 20 } });
    view.focus();
  });
  // 分段滚动直到链接渲染出来（虚拟化视口）。
  for (let i = 0; i < 40; i += 1) {
    if ((await page.locator(".cm-lp-link", { hasText: "远处的链接" }).count()) > 0) break;
    await page.evaluate(() => {
      const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
      view.scrollDOM.scrollTop += 400;
    });
    await page.waitForTimeout(60);
  }
  const link = page.locator(".cm-lp-link", { hasText: "远处的链接" });
  await expect(link).toBeVisible();
  // 把链接放到视口中部。
  await page.evaluate(() => {
    const el = [...document.querySelectorAll(".cm-lp-link")].find((e) => (e.textContent ?? "").includes("远处的链接"))!;
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
    const r = el.getBoundingClientRect();
    view.scrollDOM.scrollTop += r.top - 360;
  });
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
    const c = view.coordsAtPos(view.state.selection.main.head, 1);
    const host = view.scrollDOM.getBoundingClientRect();
    return { top: view.scrollDOM.scrollTop, caretAbove: c === null ? Number.POSITIVE_INFINITY : host.top - c.bottom };
  });
}

const menu = (page: Page) => page.locator(".lumir-link-menu");
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 250)));

/** 滚动时间线（失败时的现场读数）：[相对 t0 毫秒, scrollTop]。 */
async function watchScroll(page: Page): Promise<void> {
  await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
    const w = window as unknown as { __vpLog: [number, number][]; __vpT0: number };
    w.__vpLog = [];
    w.__vpT0 = performance.now();
    view.scrollDOM.addEventListener("scroll", () => w.__vpLog.push([Math.round(performance.now() - w.__vpT0), Math.round(view.scrollDOM.scrollTop)]), { passive: true });
  });
}
const scrollLog = (page: Page): Promise<string> =>
  page.evaluate(() => JSON.stringify((window as unknown as { __vpLog: [number, number][] }).__vpLog));

async function openMenuAtLink(page: Page): Promise<void> {
  await page.locator(".cm-lp-link", { hasText: "远处的链接" }).click();
  await expect(menu(page)).toBeVisible();
  await settle(page);
}

async function precondition(page: Page): Promise<number> {
  await open(page);
  const { top, caretAbove } = await scrollToLink(page);
  // 输入分布是断言不是前提（M280）：caret 在视口上方 ≥ 一屏，且编辑器此刻持焦。
  expect(caretAbove, "caret 必须在视口上方 ≥ 一屏，否则引擎的聚焦揭示不会发生").toBeGreaterThanOrEqual(MIN_CARET_ABOVE_PX - 200);
  expect(top, "视口已滚到后部").toBeGreaterThan(1000);
  return top;
}

for (const path of ["复制链接", "Esc", "再点一次链接", "点别处", "纯锚点点击", "点另一条链接"] as const) {
  test("链接菜单关闭路径不改阅读位置：" + path, async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    const before = await precondition(page);
    await watchScroll(page);
    if (path === "纯锚点点击") {
      // 纯锚点的普通点击不弹菜单：只给提示并把选区恢复为按下前（可能在视口之外），编辑器保持持焦。
      await page.locator(".cm-lp-link", { hasText: "锚点" }).click();
      await expect(page.locator(".lumir-toast").first()).toBeVisible();
      await settle(page);
      const afterAnchor = await scrollTop(page);
      expect(Math.abs(afterAnchor - before), "scrollTop " + before + " → " + afterAnchor + "（纯锚点点击）；滚动时间线 " + (await scrollLog(page))).toBeLessThanOrEqual(TOLERANCE_PX);
      return;
    }
    await openMenuAtLink(page);
    if (path === "点另一条链接") {
      // 点另一个 ↗︎ 链接：旧菜单关闭、在新链接处弹菜单（首行是新目标），视口不动。
      await page.locator(".cm-lp-link", { hasText: "另一条链接" }).click();
      await expect(menu(page).locator(".lumir-link-menu-target")).toHaveText(URL_B);
      await settle(page);
      const afterOther = await scrollTop(page);
      expect(Math.abs(afterOther - before), "scrollTop " + before + " → " + afterOther + "（点另一条链接）；滚动时间线 " + (await scrollLog(page))).toBeLessThanOrEqual(TOLERANCE_PX);
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);
      await settle(page);
      const closed = await scrollTop(page);
      expect(Math.abs(closed - before), "收起后 scrollTop " + before + " → " + closed).toBeLessThanOrEqual(TOLERANCE_PX);
      return;
    }
    const opened = await scrollTop(page);
    expect(Math.abs(opened - before), "弹出菜单本身不滚动").toBeLessThanOrEqual(TOLERANCE_PX);

    if (path === "复制链接") {
      await menu(page).locator(".lumir-link-menu-item", { hasText: "复制链接" }).click();
      await expect(menu(page)).toHaveCount(0);
    } else if (path === "Esc") {
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);
    } else if (path === "再点一次链接") {
      // 切换语义（lead 裁定 2026-12-12）：菜单开着时再普通点击**同一个**链接 = 关闭菜单，不再弹开。
      await page.locator(".cm-lp-link", { hasText: "远处的链接" }).click();
      await expect(menu(page)).toHaveCount(0);
      await settle(page);
      await expect(menu(page), "关了不再弹开（没有关了又开的闪动）").toHaveCount(0);
    } else {
      // 点视口内另一段正文（取视口里第一条不含链接的行的中心）：被动关闭菜单，光标随点击落到那里。
      const point = await page.evaluate(() => {
        const host = document.querySelector(".cm-scroller")!.getBoundingClientRect();
        for (const line of document.querySelectorAll(".cm-line")) {
          const r = line.getBoundingClientRect();
          if (r.top > host.top + 40 && r.bottom < host.bottom - 40 && !line.querySelector(".cm-lp-link")) {
            return { x: r.left + 60, y: r.top + r.height / 2 };
          }
        }
        throw new Error("视口内没有可点的正文行");
      });
      await page.mouse.click(point.x, point.y);
      await expect(menu(page)).toHaveCount(0);
    }
    await settle(page);
    const after = await scrollTop(page);
    expect(Math.abs(after - before), "scrollTop " + before + " → " + after + "（关闭路径：" + path + "）；滚动时间线 " + (await scrollLog(page))).toBeLessThanOrEqual(
      TOLERANCE_PX,
    );
  });
}