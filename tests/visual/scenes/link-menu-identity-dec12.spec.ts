import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:activatable-elements/链接菜单
// Guards: openspec:keymap-commands/链接菜单命令——link.actions

// 链接菜单「再点同一个链接 = 关闭」的同一性判据（change fix-link-menu-identity-and-registry-gaps-dec12）。
//
// 缺陷：菜单身份 key 只含链接类别 + 显示文本区间。下面两种情形里「另一个链接」与菜单开着的那个 key 相同，
// 普通点击被误判为「再点同一个」：只关菜单、不弹新菜单（用户看到的是点了没反应）。
//   ① 两个 pane 里的链接落在同一显示文本区间：产品保证一份文件至多在一个 pane 打开（pane-layout「会话所有权——移动标签，非复制」），
//     所以场景用**两份不同的文件**、链接在各自文档的同一偏移上（实际最常见的撞法：结构相似的笔记）；
//   ② 菜单开着期间文档被改动（外部重载 / agent 写入 / 程序化改动）：原位置上换成了另一条链接。
// 判据（反向必红）：这两种情形的第二次点击都 MUST 弹出新菜单；对照组——同 pane 同链接、文档未改动——仍然只关菜单。
// key 里的 EditorView 成分在产品里无法单独造出区别（同文件不会同时出现在两个视图里），它是防御性的第二道，靠本场景的 ① 与文档成分一起判。
//
// 两个引擎各判一次（chromium + webkit-realua）：判据含点击后的焦点 / 选区去向，REVIEW.md「浮层 / 菜单关闭后交还焦点」条
// 点名只跑 chromium 等于没测。

const URL_A = "https://example.invalid/identity/a";
const URL_B = "https://example.invalid/identity/b";
// 两条链接的显示文本等长：换文档后「乙」恰好落在原来「甲」的显示文本区间上。
const DOC = "前言段落。\n\n[甲链接](" + URL_A + ") 之后的正文。\n\n[乙链接](" + URL_B + ") 另一条。\n";
const DOC_SWAPPED = "前言段落。\n\n[乙链接](" + URL_B + ") 之后的正文。\n\n[甲链接](" + URL_A + ") 另一条。\n";

// 另一份文件：两条链接与 DOC 的显示文本区间逐一重合，只有目标不同。
const URL_C = "https://example.invalid/identity/c";
const OTHER = DOC.replace(URL_A, URL_C);
const VAULT: VaultFixture = {
  entries: [
    { path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "other.md", kind: "file", size: OTHER.length, mtime_ms: 0 },
  ],
  files: { "doc.md": DOC, "other.md": OTHER },
  links: {},
  // pane.split 默认不绑键：与 m320-pane-split 同一条配置通道。
  config: { keys: { F2: "pane.split" } },
};

type CmView = { state: { doc: { toString(): string; length: number } }; dispatch(spec: unknown): void };

async function boot(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("doc.md");
  await configApplied(page);
  await expect(page.locator(".cm-lp-link").first()).toBeVisible();
}

/** 左 pane 开 doc.md，分栏后在右 pane 开 other.md（文件树单击落活跃的右 pane）：两个 pane 各自渲染一条落在同一显示文本区间的「甲链接」。 */
async function openInBothPanes(page: Page): Promise<void> {
  await boot(page);
  await page.keyboard.press("F2");
  await expect(page.locator(".editor-pane")).toHaveCount(2);
  await page.locator('.ft-row[title="other.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("other.md");
  for (const i of [0, 1]) {
    await expect(page.locator(".editor-pane").nth(i).locator(".cm-lp-link", { hasText: "甲链接" }), "pane " + i + " 应各自渲染一条「甲链接」").toBeVisible();
  }
}

const pane = (page: Page, i: number) => page.locator(".editor-pane").nth(i);
const menu = (page: Page) => page.locator(".lumir-link-menu");
const target = (page: Page) => menu(page).locator(".lumir-link-menu-target");

/** 菜单整体落在第 i 个 pane 的水平范围内（锚点来自被点的那个 pane 的视图）。 */
async function menuInsidePane(page: Page, i: number): Promise<boolean> {
  const box = await menu(page).boundingBox();
  const host = await pane(page, i).boundingBox();
  if (box === null || host === null) return false;
  return box.x >= host.x - 1 && box.x + box.width <= host.x + host.width + 1;
}

test("两个 pane 里的链接落在同一显示文本区间：菜单开在左 pane，点右 pane 的链接 → 在右 pane 弹新菜单（不是只关菜单）", async ({ page }) => {
  await openInBothPanes(page);

  await pane(page, 0).locator(".cm-lp-link", { hasText: "甲链接" }).click();
  await expect(menu(page)).toBeVisible();
  await expect(target(page)).toHaveText(URL_A);
  expect(await menuInsidePane(page, 0), "第一次点击的菜单应落在左 pane").toBe(true);

  await pane(page, 1).locator(".cm-lp-link", { hasText: "甲链接" }).click();
  await expect(menu(page), "另一个 pane 里的同区间链接是另一个链接：应弹出新菜单").toBeVisible();
  await expect(target(page)).toHaveText(URL_C);
  expect(await menuInsidePane(page, 1), "新菜单应落在右 pane（锚点取被点 pane 的视图）").toBe(true);
  await expect(menu(page)).toHaveCount(1);
});

test("菜单开着时程序化改文档，原显示文本区间换成另一条链接 → 点它弹新菜单（不是只关菜单）", async ({ page }) => {
  await boot(page);

  await page.locator(".cm-lp-link", { hasText: "甲链接" }).click();
  await expect(menu(page)).toBeVisible();
  await expect(target(page)).toHaveText(URL_A);

  // 菜单开着：整份文档换成「乙」在原区间的版本（外部重载 / agent 写入的等价物）。
  await page.locator(".cm-content").first().evaluate((el, next) => {
    const view = (el as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
  }, DOC_SWAPPED);
  await expect(page.locator(".cm-content").first()).toContainText("之后的正文");
  await expect(menu(page), "改文档本身不关菜单（这是前提，不是被测行为）").toBeVisible();

  // 原区间上现在是「乙」：点它必须弹出以 URL_B 为首行的新菜单。
  await page.locator(".cm-lp-link").first().click();
  await expect(menu(page), "原区间上已是另一条链接：应弹出新菜单").toBeVisible();
  await expect(target(page)).toHaveText(URL_B);
  await expect(menu(page)).toHaveCount(1);
});

test("对照：同一 pane、文档未改动，再点同一条链接 → 关闭菜单且不再弹开（既有切换语义不变）", async ({ page }) => {
  await boot(page);

  await page.locator(".cm-lp-link", { hasText: "甲链接" }).click();
  await expect(menu(page)).toBeVisible();
  await page.locator(".cm-lp-link", { hasText: "甲链接" }).click();
  await expect(menu(page)).toHaveCount(0);
  // 关了不再弹开：等两帧再核一次（没有关了又开的闪动）。
  await page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 250)));
  await expect(menu(page)).toHaveCount(0);
});

test("对照：菜单开着时只改选区 / 只带 effect 的事务（文档对象不变），再点同一条链接仍然关闭——key 取的是 state.doc 不是 state", async ({ page }) => {
  await boot(page);

  await page.locator(".cm-lp-link", { hasText: "甲链接" }).click();
  await expect(menu(page)).toBeVisible();
  // 选区移动、空 effect 事务都会产生新的 EditorState，但不换 state.doc。自动保存 / 装饰刷新 / 光标移动都是这类事务；
  // key 若退成 state 身份，它们会把「再点关闭」打坏（评审 r1 P3-1 的变异：identityOf(view.state.doc) → identityOf(view.state)）。
  await page.locator(".cm-content").first().evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: CmView } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: 1 } });
    view.dispatch({ effects: [] });
  });
  await expect(menu(page), "非文档事务本身不关菜单（这是前提，不是被测行为）").toBeVisible();

  await page.locator(".cm-lp-link", { hasText: "甲链接" }).click();
  await expect(menu(page), "文档没动：再点同一条链接仍是关闭").toHaveCount(0);
  await page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 250)));
  await expect(menu(page)).toHaveCount(0);
});
