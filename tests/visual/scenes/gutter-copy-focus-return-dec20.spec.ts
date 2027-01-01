// REVIEW.md「浮层 / 菜单关闭后交还焦点」条（#29，WebKit 独有）的专项回归：
// 光标留在篇首、视口被滚轮滚到两屏之外，在行号 gutter 右键弹复制菜单后，分别用
// Enter（执行项）/ Esc / ⌃G / 点击菜单外四种关闭路径收起——每次都必须保证
// scrollTop 不变且焦点回编辑器。
//
// 为什么单开一份 spec：gutter-copy-path-line.spec.ts 是 chromium 场景（大量 navigator.clipboard
// 断言）；Playwright WebKit 不支持 `context.grantPermissions("clipboard-write")`，把整份列进
// webkit-realua 会让那些剪贴板用例起不来。本文件只判「焦点交还 / 阅读位置」，无剪贴板断言，
// 同时登记在 tests/visual/playwright.config.ts 的 webkit-realua testMatch 里，两个引擎都跑。
// 判据的输入分布逐字照 REVIEW #29 的防线：光标在视口上方 ≥ 一屏（这里 > 一屏 = 800px），
// 且视口已滚到两屏以外（scrollTop > 1600px）。
//
// Guards: openspec:keymap-commands/行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）
// Guards: docs/specs/selector-contract.md#C8 — 打开与关闭不改变阅读位置

import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri } from "./tauri-stub";
import type { VaultFixture } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";

/** 220 行合成长文：足够把视口用滚轮滚到两屏（1600px）之外，光标仍留在篇首。 */
const LONG_PATH = "滚动 长文.md";
const LONG_DOC = `${Array.from({ length: 220 }, (_, i) => `第 ${i + 1} 行：` + "长文填充文字。".repeat(4)).join("\n")}\n`;

const VAULT: VaultFixture = {
  root: "/v",
  entries: [{ path: LONG_PATH, kind: "file", size: LONG_DOC.length, mtime_ms: 0 }],
  files: { [LONG_PATH]: LONG_DOC },
  links: {},
};

async function openLongDoc(page: Page): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { line_numbers: "on" } });
  await page.goto("/");
  await page.locator(`.ft-row[title="${LONG_PATH}"]`).click();
  await expectCurrentDoc(page, LONG_PATH);
  await configApplied(page);
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
}

const menu = (page: Page) => page.locator(".lumir-gutter-copy-menu");
const menuItems = (page: Page) => page.locator(".lumir-gutter-copy-menu .lumir-gutter-copy-menu-item");

function editorHasFocus(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.classList.contains("cm-content") ?? false);
}

function scrollTop(page: Page): Promise<number> {
  return page.locator(".cm-scroller").evaluate((el) => el.scrollTop);
}

/** 视口内**完整可见**的第一个行号元素对应的源行号。 */
async function firstVisibleNumber(page: Page): Promise<number> {
  const target = await page.evaluate(() => {
    const gutter = document.querySelector(".cm-lineNumbers") as HTMLElement;
    const viewport = (document.querySelector(".cm-scroller") as HTMLElement).getBoundingClientRect();
    const element = [...gutter.querySelectorAll<HTMLElement>(".cm-gutterElement")].find((el) => {
      const box = el.getBoundingClientRect();
      return (
        getComputedStyle(el).visibility !== "hidden" &&
        box.height > 0 &&
        box.top > viewport.top + 4 &&
        box.bottom < viewport.bottom - 4
      );
    });
    return element === undefined ? null : element.textContent ?? "";
  });
  if (target === null) throw new Error("视口内没有完整可见的行号元素");
  const line = Number(target);
  if (!Number.isInteger(line) || line < 1) throw new Error(`行号元素文本异常：${JSON.stringify(target)}`);
  return line;
}

async function rightClickLine(page: Page, line: number): Promise<void> {
  const number = page
    .locator(".cm-lineNumbers .cm-gutterElement")
    .filter({ hasText: new RegExp(`^${line}$`) });
  await expect(number.first()).toBeVisible();
  await number.first().click({ button: "right" });
}

/** 等滚动轮事件与后续重排落定：连续 4 帧 scrollTop 不变才返回（不靠固定时长猜）。 */
async function settleScroll(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile
      .root.view;
    let last = view.scrollDOM.scrollTop as number;
    let stable = 0;
    for (let i = 0; i < 180; i += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const now = view.scrollDOM.scrollTop as number;
      if (Math.abs(now - last) < 0.5) stable += 1;
      else stable = 0;
      if (stable >= 4) return now;
      last = now;
    }
    return last;
  });
}

for (const closePath of ["Enter 执行", "Esc", "⌃G", "点击菜单外"] as const) {
  test(`REVIEW #29：光标在视口外两屏，菜单关闭路径（${closePath}）不改 scrollTop 且焦点回编辑器`, async ({ page }) => {
    await openLongDoc(page);

    // 真实输入分布：编辑器持焦、光标在篇首、视口被滚轮滚到两屏之外。
    await page.locator(".cm-content").evaluate((el) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      view.dispatch({ selection: { anchor: 0 } });
      view.focus();
    });
    await expect.poll(() => editorHasFocus(page)).toBe(true);
    const scroller = await page.locator(".cm-scroller").boundingBox();
    expect(scroller).not.toBeNull();
    await page.mouse.move(scroller!.x + scroller!.width / 2, scroller!.y + scroller!.height / 2);
    await page.mouse.wheel(0, 1800);
    await expect.poll(() => scrollTop(page), { message: "滚轮把视口滚到两屏以外" }).toBeGreaterThan(1600);
    const before = await settleScroll(page);
    expect(before, "滚轮把视口滚到两屏以外（>1600px）").toBeGreaterThan(1600);
    // 把选区事务落在已经滚到远处的编辑器上：CM 会把视口外的光标写进原生 DOM 选区（REVIEW #29 根因②
    // 的现场）；此时编辑器仍持焦，随后右键菜单接管焦点。失焦后陈旧的远处 DOM 选区就留在那里。
    await page.locator(".cm-content").evaluate((el) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      view.dispatch({ selection: { anchor: 1 } });
    });
    expect(await scrollTop(page), "重放选区事务本身不滚视口").toBeLessThanOrEqual(before + 1);
    const caretAbove = await page.evaluate(() => {
      const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile
        .root.view;
      const c = view.coordsAtPos(view.state.selection.main.head, 1);
      const host = view.scrollDOM.getBoundingClientRect();
      return c === null ? Number.POSITIVE_INFINITY : host.top - c.bottom;
    });
    expect(caretAbove, "光标在视口上方 ≥ 一屏（REVIEW #29 的输入分布）").toBeGreaterThan(800);

    const line = await firstVisibleNumber(page);
    await rightClickLine(page, line);
    await expect(menu(page)).toBeVisible();
    await expect(menuItems(page)).toHaveText(["复制相对路径", "复制绝对路径"]);
    expect(Math.abs((await scrollTop(page)) - before), "打开菜单本身不滚视口").toBeLessThanOrEqual(1);

    if (closePath === "Enter 执行") {
      await page.keyboard.press("Enter");
    } else if (closePath === "Esc") {
      await page.keyboard.press("Escape");
    } else if (closePath === "⌃G") {
      await page.keyboard.press("Control+g");
    } else {
      // 点菜单外的可见正文行：被动关闭菜单，同时把焦点交给被点的编辑器正文（REVIEW #29 的「点别处」）。
      const point = await page.evaluate(() => {
        const mr = (document.querySelector(".lumir-gutter-copy-menu") as HTMLElement).getBoundingClientRect();
        const sr = (document.querySelector(".cm-scroller") as HTMLElement).getBoundingClientRect();
        const inMenu = (x: number, y: number): boolean => x >= mr.left && x <= mr.right && y >= mr.top && y <= mr.bottom;
        for (const line of document.querySelectorAll<HTMLElement>(".cm-line")) {
          const r = line.getBoundingClientRect();
          const y = r.top + r.height / 2;
          if (!(y > sr.top + 40 && y < sr.bottom - 40)) continue;
          for (const f of [0.9, 0.75, 0.6, 0.45, 0.3, 0.15]) {
            const x = r.left + r.width * f;
            if (inMenu(x, y)) continue;
            const hit = document.elementFromPoint(x, y);
            if (hit !== null && hit.closest(".cm-line") === line) return { x, y };
          }
        }
        throw new Error("视口内没有可点的菜单外正文行");
      });
      await page.mouse.click(point.x, point.y);
    }

    await expect(menu(page)).toHaveCount(0);
    const after = await settleScroll(page);
    expect(Math.abs(after - before), `scrollTop ${before} → ${after}（关闭路径：${closePath}）`).toBeLessThanOrEqual(1);
    await expect.poll(() => editorHasFocus(page), { message: `关闭路径 ${closePath} 后焦点回编辑器` }).toBe(true);
  });
}