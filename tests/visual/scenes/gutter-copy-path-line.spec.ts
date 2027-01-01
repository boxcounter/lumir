// 行号 gutter 右键复制菜单（change gutter-copy-menu-dec20）的 chromium 场景。
//
// 判据分层：纯项集 / 拼法在 tests/unit/gutter-copy.test.ts；本场景判**真 DOM + 真实右键 + 菜单 + 剪贴板**：
//   - 右键先弹菜单、不直接写剪贴板（两项顺序固定：复制相对路径 / 复制绝对路径；vault 外只读单项）；
//   - md / code 两模式首行 / 末行、路径含空格 / 中文、vault 外绝对路径，逐字输出与成功 toast；
//   - 键盘合同（首项游标、↑↓ ≡ ⌃N/⌃P、Enter 执行、Esc / ⌃G 关闭）与点击项执行、点击菜单外 / Tab 被动关闭；
//   - 剪贴板拒绝时走失败 toast 且不显示成功；打开 / 取消菜单不写剪贴板、无反馈；
//   - 零副作用：文档、选区、dirty（modeline 路径段）、滚动位置逐值不变；右键不产生撤销步；
//   - `contextmenu` 的默认行为被消费（window 冒泡段读到 defaultPrevented = true）；
//   - `off` + `⌥G` 的临时 gutter 也能开菜单：输入条 / gutter 保持在场，关闭后焦点回输入条；
//   - 开关关闭且输入条未打开时没有本手势；无标签 pane 没有 gutter、也没有菜单。
// 真机 WKWebView 的同一链路归 scripts/acceptance/scenarios/707-gutter-copy.md；权限拒绝无法在
// 真机稳定造出，故那一面只在本文以 API 拒绝注入覆盖。

import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri } from "./tauri-stub";
import type { VaultFixture } from "./tauri-stub";
// Guards: openspec:keymap-commands/行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）
// Guards: openspec:keymap-commands/行号开关命令（view.toggle-line-numbers）

/** 路径同时含空格与中文：复制结果必须逐字保留。 */
const MD_PATH = "日本 旅行.md";
const MD_LINES = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 行：gutter 右键复制的填充内容。`);
const MD_DOC = `${MD_LINES.join("\n")}\n`;

const CODE_PATH = "示例 代码.ts";
const CODE_LINES = Array.from({ length: 12 }, (_, i) => `const line${i + 1} = ${i + 1};`);
const CODE_DOC = `${CODE_LINES.join("\n")}\n`;

/** 视觉 fixture 的 vault 根（tauri-stub 的 root=
"/v"
）下的绝对路径。 */
const MD_ABS = `/v/${MD_PATH}`;
const CODE_ABS = `/v/${CODE_PATH}`;

const EXTERNAL_PATH = "/tmp/lumir-gutter-copy/外部 笔记.md";
const EXTERNAL_DOC = "# 外部笔记\n\n第一段。\n第二段。\n";

/** frontmatter replace 块 + 后续正文：前 4 行被块级 widget 覆盖（第 5 行起才是可见行号）。 */
const FM_PATH = "frontmatter 笔记.md";
const FM_DOC = "---\ntitle: 合成标题\ntags: [probe]\n---\n正文第一行\n正文第二行\n";

/** 软换行：第 3 行是一条会折成多个视觉行的长行，gutter 仍只有源逻辑行号 3。 */
const WRAP_PATH = "软换行 长行.md";
const WRAP_DOC = `# 软换行\n\n${"长".repeat(120)}\n\n结尾行。\n`;

const VAULT: VaultFixture = {
  root: "/v",
  entries: [
    { path: MD_PATH, kind: "file", size: MD_DOC.length, mtime_ms: 0 },
    { path: CODE_PATH, kind: "file", size: CODE_DOC.length, mtime_ms: 0 },
    { path: FM_PATH, kind: "file", size: FM_DOC.length, mtime_ms: 0 },
    { path: WRAP_PATH, kind: "file", size: WRAP_DOC.length, mtime_ms: 0 },
  ],
  files: { [MD_PATH]: MD_DOC, [CODE_PATH]: CODE_DOC, [FM_PATH]: FM_DOC, [WRAP_PATH]: WRAP_DOC },
  externalFiles: { [EXTERNAL_PATH]: EXTERNAL_DOC },
  links: {},
};

interface EditorFacts {
  doc: string;
  selection: [number, number];
  scrollTop: number;
  gutterCount: number;
}

function editorFacts(page: Page): Promise<EditorFacts> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile
      .root.view;
    const main = view.state.selection.main;
    return {
      doc: view.state.doc.toString(),
      selection: [main.anchor, main.head],
      scrollTop: Math.round(view.scrollDOM.scrollTop),
      gutterCount: document.querySelectorAll(".cm-lineNumbers").length,
    };
  });
}

async function openVaultDoc(page: Page, path: string, config: VaultFixture["config"] = {}): Promise<void> {
  await stubTauri(page, { ...VAULT, config });
  await page.goto("/");
  await page.locator(`.ft-row[title="${path}"]`).click();
  await expect(page.locator(".modeline-path")).toHaveText(path);
  await configApplied(page);
}

/** 在行号 gutter 的指定数字上右键。行号元素是 `.cm-gutterElement`，文本就是源行号。 */
async function rightClickLine(page: Page, line: number): Promise<void> {
  const number = page
    .locator(".cm-lineNumbers .cm-gutterElement")
    .filter({ hasText: new RegExp(`^${line}$`) });
  await expect(number.first()).toBeVisible();
  await number.first().click({ button: "right" });
}

const menu = (page: Page) => page.locator(".lumir-gutter-copy-menu");
const menuItems = (page: Page) => page.locator(".lumir-gutter-copy-menu .lumir-gutter-copy-menu-item");

/** 右键后菜单在场，且项集文案逐字按给定顺序（vault 内两项相对在前 / vault 外单项）。 */
async function expectMenu(page: Page, labels: string[]): Promise<void> {
  await expect(menu(page)).toBeVisible();
  await expect(menuItems(page)).toHaveText(labels);
  await expect(menuItems(page).first()).toHaveClass(/is-current/);
}

/** 点击菜单项（按文案逐字定位）。 */
async function choose(page: Page, label: string): Promise<void> {
  await menuItems(page).filter({ hasText: new RegExp(`^${label}$`) }).click();
}

function clipboard(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText());
}

/** 把光标放到第 `line` 行行首（零副作用断言要一个非首行的基线）。 */
async function caretAtLine(page: Page, line: number): Promise<void> {
  await page.locator(".cm-content").evaluate((el, n) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: view.state.doc.line(n).from } });
    view.focus();
  }, line);
}

/** 记录 window 冒泡段收到的 `contextmenu.defaultPrevented`（CM 的 gutter 处理器在目标链上先跑）。 */
async function watchContextMenu(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as { __gutterCtxDefaultPrevented: boolean[] };
    state.__gutterCtxDefaultPrevented = [];
    window.addEventListener("contextmenu", (event) => {
      state.__gutterCtxDefaultPrevented.push(event.defaultPrevented);
    });
  });
}

/** 当前焦点是否仍在编辑器正文里（主动关闭后焦点 MUST 归还右键前的归属）。 */
function editorHasFocus(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.classList.contains("cm-content") ?? false);
}

function contextMenuDefaultPrevented(page: Page): Promise<boolean[]> {
  return page.evaluate(
    () => (window as unknown as { __gutterCtxDefaultPrevented: boolean[] }).__gutterCtxDefaultPrevented,
  );
}

/** 文档全文（零副作用断言读 CM state，不读渲染出的可见行）。 */
function docText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile
      .root.view;
    return view.state.doc.toString() as string;
  });
}

function scrollTop(page: Page): Promise<number> {
  return page.locator(".cm-scroller").evaluate((el) => el.scrollTop);
}

/** 视口顶部那一行的文本——滚动位置的语义判据（与 m149-tabs 的 topVisibleLine 同口径）。 */
function topVisibleLine(page: Page): Promise<string> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile
      .root.view;
    const scroller = document.querySelector(".cm-scroller") as HTMLElement;
    const content = document.querySelector(".cm-content") as HTMLElement;
    const scrollerRect = scroller.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const pos = view.posAtCoords({
      x: contentRect.left + 20,
      y: Math.max(scrollerRect.top + 2, contentRect.top + 40),
    });
    return pos === null ? "" : (view.state.doc.lineAt(pos).text as string);
  });
}

/** 视口内**完整可见**的第一个行号元素对应的源行号与点击前的视口顶行。 */
async function firstVisibleNumber(page: Page): Promise<{ line: number; topBefore: string }> {
  const topBefore = await topVisibleLine(page);
  const target = await page.evaluate(() => {
    const gutter = document.querySelector(".cm-lineNumbers") as HTMLElement;
    const scroller = document.querySelector(".cm-scroller") as HTMLElement;
    const viewport = scroller.getBoundingClientRect();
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
  return { line, topBefore };
}

test("md：右键先出菜单不写剪贴板、两项顺序固定；首末行可复制相对 / 绝对路径，toast 逐字，零副作用", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "on" });
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await caretAtLine(page, 3);
  const before = await editorFacts(page);
  expect(before.gutterCount).toBe(1);
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-MD"));
  await watchContextMenu(page);

  const first = page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^1$/ }).first();
  const firstBox = await first.boundingBox();
  expect(firstBox).not.toBeNull();
  const clickX = firstBox!.x + firstBox!.width / 2;
  const clickY = firstBox!.y + firstBox!.height / 2;
  await first.click({ button: "right" });
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);

  // 指针处弹出：左缘贴指针、菜单在视口内。
  const menuBox = await menu(page).boundingBox();
  expect(menuBox).not.toBeNull();
  expect(Math.abs(menuBox!.x - clickX)).toBeLessThanOrEqual(1.5);
  expect(menuBox!.y).toBeGreaterThanOrEqual(clickY);
  expect(menuBox!.x).toBeGreaterThanOrEqual(0);
  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(1200);
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(800);

  // 只打开菜单：剪贴板原样、无 toast、文档 / 选区 / 滚动不动；原生右键菜单被消费。
  expect(await clipboard(page)).toBe("SENTINEL-MD");
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  const opened = await editorFacts(page);
  expect(opened).toEqual(before);
  expect(await contextMenuDefaultPrevented(page)).toEqual([true]);

  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${MD_PATH}:1`);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${MD_PATH}:1` })).toHaveCount(1);
  await expect(menu(page)).toHaveCount(0);
  await expect.poll(() => editorHasFocus(page)).toBe(true);
  expect(await editorFacts(page)).toEqual(before);

  // 末行：先滚到底，把「右键不改滚动」判干净。
  await page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
  });
  await expect(
    page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: new RegExp(`^${MD_LINES.length}$`) }).first(),
  ).toBeVisible();
  const scrolled = await editorFacts(page);
  await rightClickLine(page, MD_LINES.length);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  expect(await editorFacts(page)).toEqual(scrolled);
  await choose(page, "复制绝对路径");
  await expect.poll(() => clipboard(page)).toBe(`${MD_ABS}:${MD_LINES.length}`);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${MD_ABS}:${MD_LINES.length}` })).toHaveCount(1);
  expect(await editorFacts(page)).toEqual(scrolled);
  await expect(page.locator(".modeline-path")).toHaveText(MD_PATH); // 无 dirty 后缀
  const prevented = await contextMenuDefaultPrevented(page);
  expect(prevented).toEqual([true, true]);
});

test("code：首行 / 末行同一口径（菜单两项、逐字剪贴板与成功提示）", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, CODE_PATH, { line_numbers: "on" });
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await caretAtLine(page, 2);
  const before = await editorFacts(page);

  await rightClickLine(page, 1);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${CODE_PATH}:1`);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${CODE_PATH}:1` })).toHaveCount(1);

  await rightClickLine(page, CODE_LINES.length);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await choose(page, "复制绝对路径");
  await expect.poll(() => clipboard(page)).toBe(`${CODE_ABS}:${CODE_LINES.length}`);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${CODE_ABS}:${CODE_LINES.length}` })).toHaveCount(1);

  const after = await editorFacts(page);
  expect(after.doc).toBe(before.doc);
  expect(after.selection).toEqual(before.selection);
  expect(after.scrollTop).toBe(before.scrollTop);
});

test("vault 外只读：菜单只有「复制绝对路径」一项（无置灰相对项），输出绝对路径 + 1 基行号", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, { ...VAULT, config: { line_numbers: "on" } });
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await configApplied(page);
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo-input")).toBeFocused();
  await page.locator(".lumir-qo-input").fill(EXTERNAL_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".modeline-path")).toContainText("外部 笔记.md");
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  const before = await editorFacts(page);

  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-EXTERNAL"));
  await rightClickLine(page, 1);
  await expect(menu(page)).toBeVisible();
  await expect(menuItems(page)).toHaveText(["复制绝对路径"]);
  await expect(menu(page)).not.toContainText("复制相对路径");
  expect(await clipboard(page)).toBe("SENTINEL-EXTERNAL");
  await choose(page, "复制绝对路径");
  await expect.poll(() => clipboard(page)).toBe(`${EXTERNAL_PATH}:1`);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${EXTERNAL_PATH}:1` })).toHaveCount(1);
  await expect(menu(page)).toHaveCount(0);

  const after = await editorFacts(page);
  expect(after.doc).toBe(EXTERNAL_DOC);
  expect(after.selection).toEqual(before.selection);
  expect(after.scrollTop).toBe(before.scrollTop);
});

test("剪贴板被拒：选择项后失败 toast、不显示成功、剪贴板 / 文档不变，并留 console 诊断线索", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "on" });
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await caretAtLine(page, 2);
  const before = await editorFacts(page);
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-BEFORE"));
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: () => Promise.reject(new DOMException("Write permission denied", "NotAllowedError")),
    });
  });
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning" && message.text().includes("复制")) warnings.push(message.text());
  });

  await rightClickLine(page, 2);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  expect(await clipboard(page)).toBe("SENTINEL-BEFORE");
  await choose(page, "复制相对路径");
  await expect(page.locator(".lumir-toast").filter({ hasText: "复制失败" })).toHaveCount(1);
  await expect(page.locator(".lumir-toast").filter({ hasText: "已复制" })).toHaveCount(0);
  expect(warnings.some((text) => text.includes("复制") && text.includes("Write permission denied"))).toBe(true);
  expect(await clipboard(page)).toBe("SENTINEL-BEFORE");

  const after = await editorFacts(page);
  expect(after.doc).toBe(before.doc);
  expect(after.selection).toEqual(before.selection);
  expect(after.scrollTop).toBe(before.scrollTop);
});

test("键盘合同：首项游标、↑↓ ≡ ⌃N/⌃P 到端钳制、Enter 执行、Esc / ⌃G 关闭且不动剪贴板", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "on" });
  await caretAtLine(page, 2);
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-KBD"));
  await watchContextMenu(page);
  const before = await editorFacts(page);

  await rightClickLine(page, 1);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await expect(menuItems(page).nth(0)).toHaveClass(/is-current/);
  await expect(menuItems(page).nth(1)).not.toHaveClass(/is-current/);

  // ↓ 与 ⌃N 等价；到端钳制、不环绕。
  await page.keyboard.press("ArrowDown");
  await expect(menuItems(page).nth(1)).toHaveClass(/is-current/);
  await page.keyboard.press("ArrowDown");
  await expect(menuItems(page).nth(1)).toHaveClass(/is-current/);
  await page.keyboard.press("Control+p");
  await expect(menuItems(page).nth(0)).toHaveClass(/is-current/);
  await page.keyboard.press("Control+p");
  await expect(menuItems(page).nth(0)).toHaveClass(/is-current/);
  await page.keyboard.press("Control+n");
  await expect(menuItems(page).nth(1)).toHaveClass(/is-current/);
  await page.keyboard.press("ArrowUp");
  await expect(menuItems(page).nth(0)).toHaveClass(/is-current/);

  // 键盘导航不碰编辑器（选区 / 文档 / 滚动逐值不变），也不写剪贴板。
  expect(await editorFacts(page)).toEqual(before);
  expect(await clipboard(page)).toBe("SENTINEL-KBD");

  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  expect(await clipboard(page)).toBe("SENTINEL-KBD");
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  await expect.poll(() => editorHasFocus(page)).toBe(true);

  // ⌃G 与 Esc 同样关闭并归还焦点。
  await rightClickLine(page, 1);
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Control+g");
  await expect(menu(page)).toHaveCount(0);
  expect(await clipboard(page)).toBe("SENTINEL-KBD");
  await expect.poll(() => editorHasFocus(page)).toBe(true);

  // ↓ 选中绝对项、Enter 执行：剪贴板 + 成功 toast + 菜单消失 + 焦点归还。
  await rightClickLine(page, 1);
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(menuItems(page).nth(1)).toHaveClass(/is-current/);
  await page.keyboard.press("Enter");
  await expect.poll(() => clipboard(page)).toBe(`${MD_ABS}:1`);
  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${MD_ABS}:1` })).toHaveCount(1);
  await expect.poll(() => editorHasFocus(page)).toBe(true);
});

test("点击菜单外 / Tab 焦点移出：被动关闭、不写剪贴板、不出反馈", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "on" });
  await caretAtLine(page, 2);
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-PASSIVE"));

  await rightClickLine(page, 2);
  await expect(menu(page)).toBeVisible();
  await page.mouse.click(900, 650);
  await expect(menu(page)).toHaveCount(0);
  expect(await clipboard(page)).toBe("SENTINEL-PASSIVE");
  await expect(page.locator(".lumir-toast")).toHaveCount(0);

  await rightClickLine(page, 2);
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(menu(page)).toHaveCount(0);
  expect(await clipboard(page)).toBe("SENTINEL-PASSIVE");
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
});

test("行号在右键那一刻锁定：菜单打开期间指针移动不改它；文档一变化菜单即关闭、不复制", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "on" });
  await caretAtLine(page, 1);
  await rightClickLine(page, 3);
  await expect(menu(page)).toBeVisible();

  // 指针移动（不在菜单项上）：不改锁定行、不关菜单。
  await page.mouse.move(1000, 700);
  await expect(menu(page)).toBeVisible();
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${MD_PATH}:3`);

  // 文档变化（change mark-gutter-menu-line-jan01，评审 r1 P3-1 的编排方裁定）：菜单开着时在最前面插一行，
  // 原第 3 行成了第 4 行——锁定的 `:3` 与屏幕上的内容对不上，因此菜单直接关闭，不再给复制机会。
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-DOC-CHANGE"));
  await rightClickLine(page, 3);
  await expect(menu(page)).toBeVisible();
  await page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ changes: { from: 0, insert: "PREFIX\n" } });
  });
  await expect(menu(page)).toHaveCount(0);
  expect(await clipboard(page), "关菜单不写剪贴板").toBe("SENTINEL-DOC-CHANGE");
  expect(await docText(page)).toBe(`PREFIX\n${MD_DOC}`);
});

test("frontmatter replace 块与后续正文：块首行复制 1，正文复制实际源行号", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, FM_PATH, { line_numbers: "on" });
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  const before = await editorFacts(page);

  // frontmatter 是块级 replace，覆盖的源行没有数字；右键 gutter 的空白处按块首源行处理。
  const gutter = await page.locator(".cm-lineNumbers").boundingBox();
  expect(gutter).not.toBeNull();
  await page.mouse.click(gutter!.x + gutter!.width / 2, gutter!.y + 4, { button: "right" });
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${FM_PATH}:1`);

  // 后续正文行有可见数字：复制的是真实源行号（frontmatter 占 1–4 行，正文从 5 起）。
  await rightClickLine(page, 5);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${FM_PATH}:5`);

  const after = await editorFacts(page);
  expect(after.doc).toBe(before.doc);
  expect(after.selection).toEqual(before.selection);
  expect(after.scrollTop).toBe(before.scrollTop);
});

test("软换行：复制的仍是源逻辑行号，不是视觉行序号", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, WRAP_PATH, { line_numbers: "on" });
  const number = page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^3$/ }).first();
  await expect(number).toBeVisible();
  const box = await number.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThan(50); // 长行折成多个视觉行：元素高度明显大于单行
  expect(await page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^3$/ }).count()).toBe(1);

  // 点在高度中段（视觉行之一）也仍归源逻辑行 3。
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2, { button: "right" });
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${WRAP_PATH}:3`);
});

test("code dirty：右键菜单打开与选择不改文档与 dirty；随后一次撤销只撤销此前的编辑", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, CODE_PATH, { line_numbers: "on" });
  await caretAtLine(page, 1);
  await page.keyboard.type("DIRTY");
  await expect(page.locator(".modeline-path")).toContainText("未保存");
  const dirtyDoc = await docText(page);
  expect(dirtyDoc).not.toBe(CODE_DOC);

  await rightClickLine(page, 1);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  expect(await docText(page)).toBe(dirtyDoc);
  await expect(page.locator(".modeline-path")).toContainText("未保存");
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${CODE_PATH}:1`);
  expect(await docText(page)).toBe(dirtyDoc);
  await expect(page.locator(".modeline-path")).toContainText("未保存");

  // 右键不制造历史步：一次撤销回到键入前（若菜单操作派发过事务，这里会先撤掉它）。
  await page.keyboard.press("Meta+z");
  await expect.poll(() => docText(page)).toBe(CODE_DOC);
  await expect(page.locator(".modeline-path")).not.toContainText("未保存");
});

test("非首屏滚动快照：右键 / 取消不改视口；切走再切回恢复同一顶行", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "on" });
  await page.locator(".cm-content").click();
  await expect.poll(() => editorHasFocus(page)).toBe(true);
  await page.keyboard.press("Control+v");
  await page.keyboard.press("Control+v");
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
  expect(await topVisibleLine(page)).not.toBe(MD_LINES[0]);

  const clicked = await firstVisibleNumber(page);
  await rightClickLine(page, clicked.line);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  expect(await topVisibleLine(page)).toBe(clicked.topBefore); // 打开菜单没有推视口
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${MD_PATH}:${clicked.line}`);
  expect(await topVisibleLine(page)).toBe(clicked.topBefore); // 选择也没有推视口
  const beforeSwitchScroll = await scrollTop(page);

  // Esc 取消也不改视口。
  await rightClickLine(page, clicked.line);
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  expect(await topVisibleLine(page)).toBe(clicked.topBefore);
  expect(await scrollTop(page)).toBe(beforeSwitchScroll);

  // 切走再切回：⌘-点击新开标签，普通点击会就地替换当前标签。
  await page.locator(`.ft-row[title="${CODE_PATH}"]`).click({ modifiers: ["Meta"] });
  await expect(page.locator(".modeline-path")).toHaveText(CODE_PATH);
  await page.locator(".tab-open").filter({ hasText: MD_PATH }).click();
  await expect(page.locator(".modeline-path")).toHaveText(MD_PATH);

  const beforeIndex = MD_LINES.indexOf(clicked.topBefore);
  await expect
    .poll(async () => {
      const text = await topVisibleLine(page);
      const index = MD_LINES.indexOf(text);
      return index >= 0 && Math.abs(index - beforeIndex) <= 5;
    })
    .toBe(true);
  const afterScroll = await scrollTop(page);
  expect(afterScroll).toBeGreaterThan(0);
  expect(Math.abs(afterScroll - beforeSwitchScroll)).toBeLessThanOrEqual(200);
});

test("off 档（默认）+ ⌥G 临时 gutter：菜单打开 / 键盘选择 / Esc 取消全程输入条与 gutter 在场，关闭后焦点回输入条", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH); // 默认 off：打开时没有 gutter
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
  await page.locator(".cm-content").click();
  await expect.poll(() => editorHasFocus(page)).toBe(true);

  await page.keyboard.press("Alt+g");
  await expect(page.locator(".lumir-goto")).toBeVisible();
  await expect(page.locator(".lumir-goto-input")).toBeFocused();
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  const gotoValue = await page.locator(".lumir-goto-input").inputValue();

  await rightClickLine(page, 1);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  // mousedown 默认行为被消费 + goto-line 放行协作浮层焦点：输入条与临时 gutter 仍开着。
  await expect(page.locator(".lumir-goto")).toBeVisible();
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await expect(page.locator(".lumir-goto-input")).toHaveValue(gotoValue);

  await page.keyboard.press("ArrowDown");
  await expect(menuItems(page).nth(1)).toHaveClass(/is-current/);
  await expect(page.locator(".lumir-goto")).toBeVisible();
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => clipboard(page)).toBe(`${MD_ABS}:1`);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${MD_ABS}:1` })).toHaveCount(1);
  await expect(menu(page)).toHaveCount(0);
  // 菜单关闭后焦点回到输入条；临时 gutter 仍在场。
  await expect(page.locator(".lumir-goto-input")).toBeFocused();
  await expect(page.locator(".lumir-goto")).toBeVisible();
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();

  // 取消菜单：不写剪贴板、无新 toast；Esc 只关菜单，不收起输入条。
  await expect(page.locator(".lumir-toast").filter({ hasText: "已复制" })).toHaveCount(0, { timeout: 8000 });
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-GOTO"));
  await rightClickLine(page, 1);
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  expect(await clipboard(page)).toBe("SENTINEL-GOTO");
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  await expect(page.locator(".lumir-goto-input")).toBeFocused();
  await expect(page.locator(".lumir-goto")).toBeVisible();
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();

  // 再按一次 Escape：输入条收起、临时 gutter 随之卸除。
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-goto")).toBeHidden();
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);

  // 只读 code 文件重复同一动作（off 档：临时 gutter 也随 ↵ 输入条带出）。
  await page.locator(`.ft-row[title="${CODE_PATH}"]`).click();
  await expect(page.locator(".modeline-path")).toHaveText(CODE_PATH);
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
  await page.locator(".cm-content").click();
  await expect.poll(() => editorHasFocus(page)).toBe(true);
  await page.keyboard.press("Alt+g");
  await expect(page.locator(".lumir-goto")).toBeVisible();
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await rightClickLine(page, 1);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => clipboard(page)).toBe(`${CODE_ABS}:1`);
  await expect(page.locator(".lumir-toast").filter({ hasText: `已复制 ${CODE_ABS}:1` })).toHaveCount(1);
  await expect(page.locator(".lumir-goto-input")).toBeFocused();
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-goto")).toBeHidden();
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
});

test("关闭最后标签：无标签 pane 不显示 gutter，原位置右键不弹菜单不写剪贴板不反馈；重开文档恢复", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "on" });
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  const gutter = await page.locator(".cm-lineNumbers").boundingBox();
  expect(gutter).not.toBeNull();
  await page.locator(".tab-close").click();
  await expect(page.locator(".tab-open")).toHaveCount(0);
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
  await expect(page.locator(".modeline-path")).toHaveText("无当前文件");
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-NO-PATH"));

  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning" && message.text().includes("复制")) warnings.push(message.text());
  });

  // 原 gutter 位置现在是正文区左缘：没有 gutter 就没有本手势（不弹菜单、不复制、不反馈、不诊断）。
  await page.mouse.click(gutter!.x + 2, gutter!.y + 4, { button: "right" });
  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator(".lumir-toast").filter({ hasText: "复制失败" })).toHaveCount(0);
  await expect(page.locator(".lumir-toast").filter({ hasText: "已复制" })).toHaveCount(0);
  expect(await clipboard(page)).toBe("SENTINEL-NO-PATH");
  expect(warnings).toHaveLength(0);

  // 有带路径标签进入后，同一开关按配置恢复（同帧同步点在 renderAllTabStrips）。
  await page.locator(`.ft-row[title="${MD_PATH}"]`).click();
  await expect(page.locator(".modeline-path")).toHaveText(MD_PATH);
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await rightClickLine(page, 1);
  await expectMenu(page, ["复制相对路径", "复制绝对路径"]);
  await choose(page, "复制相对路径");
  await expect.poll(() => clipboard(page)).toBe(`${MD_PATH}:1`);
});

test("开关关闭且输入条未打开：没有 gutter、原位置右键不弹菜单不复制不反馈", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openVaultDoc(page, MD_PATH, { line_numbers: "off" });
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
  await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-OFF"));

  const content = await page.locator(".cm-content").boundingBox();
  expect(content).not.toBeNull();
  await page.mouse.click(content!.x - 12, content!.y + 8, { button: "right" });

  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator(".lumir-toast").filter({ hasText: "已复制" })).toHaveCount(0);
  await expect(page.locator(".lumir-toast").filter({ hasText: "复制失败" })).toHaveCount(0);
  expect(await clipboard(page)).toBe("SENTINEL-OFF");
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
});
