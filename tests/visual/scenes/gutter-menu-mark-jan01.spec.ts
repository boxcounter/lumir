// 行号 gutter 复制菜单的作用行标记（change mark-gutter-menu-line-jan01）：菜单开着时被右键的那一格
// 行号换底色（--sel-band），任一路径关闭即恢复。
//
// 判据分层：状态字段（至多一行、随改动映射、零副作用事务）在 tests/unit/gutter-menu-mark.test.ts；
// 本场景判真 DOM：计算底色、五条关闭路径、换行右键、当前行、滚动复用、三主题 × 两模式可辨、
// 盒几何不变、零副作用（文档 / 选区 / 撤销深度 / scrollTop）。像素基线不新增：标记只在菜单开着时
// 出现，既有基线都不含开着的菜单；给 Alex 过目的截图由 LUMIR_GUTTER_MARK_SHOTS 指定目录时另存。
//
// Guards: openspec:keymap-commands/行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）

import { expect, test, type Page } from "@playwright/test";
import { configApplied, externalWrite, fireFsEvent, stubTauri } from "./tauri-stub";
import type { VaultFixture } from "./tauri-stub";
import { expectCurrentDoc, readCurrentTab } from "./current-doc";

const MD_PATH = "标记 示例.md";
const MD_DOC = `${Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 行：行号标记的合成填充。`).join("\n")}\n`;
const CODE_PATH = "标记 示例.ts";
const CODE_DOC = `${Array.from({ length: 12 }, (_, i) => `const mark${i + 1} = ${i + 1};`).join("\n")}\n`;

const VAULT: VaultFixture = {
  root: "/v",
  entries: [
    { path: MD_PATH, kind: "file", size: MD_DOC.length, mtime_ms: 0 },
    { path: CODE_PATH, kind: "file", size: CODE_DOC.length, mtime_ms: 0 },
  ],
  files: { [MD_PATH]: MD_DOC, [CODE_PATH]: CODE_DOC },
  links: {},
};

const MARK = "lumir-gutter-menu-target";
const SHOTS = process.env.LUMIR_GUTTER_MARK_SHOTS;

type Theme = "light" | "dark" | "eink";

async function open(page: Page, path: string, theme: Theme = "light"): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { line_numbers: "on", theme } });
  await page.goto("/");
  await page.locator(`.ft-row[title="${path}"]`).click();
  await expectCurrentDoc(page, path);
  await configApplied(page);
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  // 光标放在第 1 行并持焦：第 1 行行号带当前行底色（判「与当前行可辨」的参照）。
  await page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: 0 } });
    view.focus();
  });
}

const cell = (page: Page, line: number) =>
  page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: new RegExp(`^${line}$`) }).first();
const menu = (page: Page) => page.locator(".lumir-gutter-copy-menu");

async function rightClick(page: Page, line: number): Promise<void> {
  await expect(cell(page, line)).toBeVisible();
  await cell(page, line).click({ button: "right" });
  await expect(menu(page)).toBeVisible();
}

/** 三种参照底色的计算值 + 当前带标记的行号清单。 */
async function facts(page: Page, marked: number, plain: number, current = 1) {
  return page.evaluate(
    ({ marked, plain, current, MARK }) => {
      const cells = [...document.querySelectorAll<HTMLElement>(".cm-lineNumbers .cm-gutterElement")];
      const byLine = (n: number) => cells.find((el) => el.textContent === String(n));
      const bg = (el: Element | undefined) => (el === undefined ? "missing" : getComputedStyle(el).backgroundColor);
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--sel-band)";
      document.body.append(probe);
      const band = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        marked: bg(byLine(marked)),
        plain: bg(byLine(plain)),
        current: bg(byLine(current)),
        band,
        markedLines: cells.filter((el) => el.classList.contains(MARK)).map((el) => el.textContent),
      };
    },
    { marked, plain, current, MARK },
  );
}

async function editorFacts(page: Page) {
  const facts = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return {
      doc: view.state.doc.toString(),
      sel: [main.anchor, main.head],
      scrollTop: Math.round(view.scrollDOM.scrollTop),
    };
  });
  // dirty 读当前标签的 dirty 点与 is-dirty（modeline 路径段已删，见 ./current-doc.ts）；
  // 读不到即抛错，不能当成空串参与前后比较（REVIEW.md「读不到当成空」条）。
  const tab = await readCurrentTab(page);
  if (!tab.ok) throw new Error(`读不到当前标签：${tab.why}`);
  return { ...facts, dirty: { dot: tab.dirtyDot, cls: tab.dirtyClass } };
}

async function box(page: Page, line: number) {
  return cell(page, line).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 100) / 100);
  });
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

const CLOSE_PATHS = ["点菜单项", "Esc", "⌃G", "点菜单外正文", "Tab 焦点移出"] as const;

for (const closePath of CLOSE_PATHS) {
  test(`菜单开着时第 3 行行号换成 --sel-band 底，${closePath} 关闭后恢复；零副作用、盒几何不变`, async ({ page, context, browserName }) => {
    // 「点菜单项」会写剪贴板：chromium 要授权才不拒写；Playwright WebKit 不认这两个权限名（会直接抛），
    // 而本文件不判剪贴板内容，拒写只走失败 toast，不影响标记判据。
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, MD_PATH);
    const before = await facts(page, 3, 5);
    expect(before.markedLines, "右键前没有任何格带标记").toEqual([]);
    const editorBefore = await editorFacts(page);
    const boxBefore = await box(page, 3);

    await rightClick(page, 3);
    const during = await facts(page, 3, 5);
    expect(during.markedLines, "只有被右键的第 3 行带标记").toEqual(["3"]);
    expect(during.marked, "作用行底色 = --sel-band 现值").toBe(during.band);
    expect(during.marked, "作用行与普通行号格可辨").not.toBe(during.plain);
    expect(during.marked, "作用行与当前行行号格可辨").not.toBe(during.current);
    expect(during.plain, "其余行号格底色不变").toBe(before.plain);
    expect(during.current, "当前行行号格底色不变").toBe(before.current);
    expect(await box(page, 3), "标记只改颜色，行号格盒几何不变").toEqual(boxBefore);
    if (closePath === "Esc") await shot(page, "light-md-菜单开着");

    if (closePath === "点菜单项") {
      await page.locator(".lumir-gutter-copy-menu-item").first().click();
    } else if (closePath === "Esc") {
      await page.keyboard.press("Escape");
    } else if (closePath === "⌃G") {
      await page.keyboard.press("Control+g");
    } else if (closePath === "点菜单外正文") {
      const line = page.locator(".cm-line").filter({ hasText: "第 8 行" }).first();
      const r = await line.boundingBox();
      await page.mouse.click(r!.x + r!.width - 8, r!.y + r!.height / 2);
    } else {
      await page.keyboard.press("Tab");
    }
    await expect(menu(page)).toHaveCount(0);

    const after = await facts(page, 3, 5);
    expect(after.markedLines, `${closePath} 后没有残留标记`).toEqual([]);
    expect(after.marked, `${closePath} 后第 3 行恢复普通行号格底色`).toBe(before.marked);
    if (closePath === "Esc") await shot(page, "light-md-菜单关闭后");
    const editorAfter = await editorFacts(page);
    if (closePath === "点菜单外正文") {
      // 点正文本身会移动光标（那是点击的既有行为，不是标记造成的）：只核文档、dirty 与滚动。
      expect(editorAfter.doc).toBe(editorBefore.doc);
      // dirty 是 { dot, cls } 两面读数（对象），按值比较。
      expect(editorAfter.dirty).toEqual(editorBefore.dirty);
      expect(editorAfter.scrollTop).toBe(editorBefore.scrollTop);
    } else {
      expect(editorAfter, "文档、选区、dirty、滚动位置全程不变").toEqual(editorBefore);
    }
  });
}

test("右键当前行：显示作用行底色而不是当前行底色，关闭后回到当前行底色；标记不进撤销栈", async ({ page }) => {
  await open(page, MD_PATH);
  // 先键入一处修改：随后一次撤销必须只撤掉这次键入（标记事务若进了撤销栈，一次撤销会先撤它）。
  await page.keyboard.type("Q");
  const typed = (await editorFacts(page)).doc;
  expect(typed.startsWith("Q第 1 行")).toBe(true);
  const before = await facts(page, 1, 5);
  await rightClick(page, 1);
  const during = await facts(page, 1, 5);
  expect(during.marked, "当前行被右键时显示作用行底色").toBe(during.band);
  expect(during.marked).not.toBe(before.current);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  const after = await facts(page, 1, 5);
  expect(after.marked, "关闭后回到当前行底色").toBe(before.current);
  expect((await editorFacts(page)).doc, "开 / 关菜单不改文档").toBe(typed);
  await page.keyboard.press("Meta+z");
  expect((await editorFacts(page)).doc, "一次撤销只撤掉键入，回到原文").toBe(MD_DOC);
});

test("菜单开着时换一行右键：旧行恢复、只有新行带标记", async ({ page }) => {
  await open(page, MD_PATH);
  await rightClick(page, 3);
  expect((await facts(page, 3, 5)).markedLines).toEqual(["3"]);
  await cell(page, 6).click({ button: "right" });
  await expect(menu(page)).toHaveCount(1);
  const f = await facts(page, 6, 5);
  expect(f.markedLines, "同一时刻至多一格").toEqual(["6"]);
  expect(f.marked).toBe(f.band);
  await page.keyboard.press("Escape");
  expect((await facts(page, 6, 5)).markedLines).toEqual([]);
});

test("菜单开着时滚动（gutter 元素被复用 / 重写）：标记仍在同一源行上", async ({ page }) => {
  await open(page, MD_PATH);
  await rightClick(page, 4);
  // 滚一小段再滚回：CM 同步 gutter 时整串重写 className，直接改 DOM 的做法在这里会丢标记。
  await page.locator(".cm-scroller").evaluate(async (el) => {
    el.scrollTop = 60;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    el.scrollTop = 0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await expect.poll(async () => (await facts(page, 4, 5)).markedLines).toEqual(["4"]);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await facts(page, 4, 5)).markedLines).toEqual([]);
});

// 评审 r1 P3-1 的编排方裁定：菜单开着时文档一变化（编辑、外部改盘重载、harness 写入），菜单直接关闭、标记清除，
// 不让「标的是一行、复制的是另一行」出现。两种可在桩里造出的来源各一轮：键入编辑走前台 updateListener，
// 外部改盘走装配层的自动重载（harness 写入与之同一条 reloadSession / applySessionChanges 路径）。
for (const source of ["键入编辑", "外部改盘重载"] as const) {
  test(`菜单开着时文档变化（${source}）：菜单立即关闭，标记清除、不跟内容挪`, async ({ page, context, browserName }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, MD_PATH);
    if (browserName === "chromium") await page.evaluate(() => navigator.clipboard.writeText("SENTINEL-MARK-DOC"));
    await rightClick(page, 3);
    expect((await facts(page, 3, 5)).markedLines).toEqual(["3"]);
    if (source === "键入编辑") {
      await page.locator(".cm-content").evaluate((el) => {
        const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        view.dispatch({ changes: { from: 0, insert: "新插入的一行\n" }, userEvent: "input.type" });
      });
    } else {
      await externalWrite(page, MD_PATH, `外部插入的一行\n${MD_DOC}`);
      await fireFsEvent(page, [{ kind: "modified", path: MD_PATH, entry_kind: "file" }]);
      await expect(page.locator(".cm-content")).toContainText("外部插入的一行");
    }
    await expect(menu(page), "文档变化后菜单关闭").toHaveCount(0);
    await expect
      .poll(async () => (await facts(page, 4, 5)).markedLines, { message: "标记既不留在第 3 行也不挪到第 4 行" })
      .toEqual([]);
    await expect(page.locator(".lumir-toast", { hasText: /已复制|复制失败/ })).toHaveCount(0);
    if (browserName === "chromium") {
      expect(await page.evaluate(() => navigator.clipboard.readText()), "关菜单不写剪贴板").toBe("SENTINEL-MARK-DOC");
    }
  });
}

test("菜单开着时 ⌃Tab 切到另一标签，再 Esc 关菜单：两份文档都不残留标记", async ({ page }) => {
  await open(page, MD_PATH);
  // 第二份文档以新标签打开（⌘-点击），再切回第一份，让两份都在标签条上。
  await page.locator(`.ft-row[title="${CODE_PATH}"]`).click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);
  await page.locator(".tab-open", { hasText: MD_PATH }).click();
  await expect(page.locator(".cm-content")).toContainText("第 1 行");
  await rightClick(page, 3);
  expect((await facts(page, 3, 5)).markedLines).toEqual(["3"]);

  await page.keyboard.press("Control+Tab");
  await expect(page.locator(".cm-content")).toContainText("const mark1");
  // 钉死路径（评审 r2 P3-6）：切标签后菜单仍开着，随后的 Esc 关闭时菜单所属会话已在后台，
  // 走的是 markGutterMenuTarget 的「后台会话只换代 state」分支。若以后 ⌃Tab 改成先关菜单，
  // 这一句会红——那时要另写用例覆盖后台分支，而不是放宽这里。
  await expect(menu(page), "切标签后菜单仍开着（本用例要测的是后台会话关闭路径）").toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  expect((await facts(page, 3, 5)).markedLines, "切到的那份文档不带标记").toEqual([]);

  await page.locator(".tab-open", { hasText: MD_PATH }).click();
  await expect(page.locator(".cm-content")).toContainText("第 1 行");
  await expect.poll(async () => (await facts(page, 3, 5)).markedLines, { message: "切回原文档后无残留" }).toEqual([]);
});

for (const theme of ["light", "dark", "eink"] as const) {
  for (const [mode, path] of [["md", MD_PATH], ["code", CODE_PATH]] as const) {
    test(`${theme} / ${mode}：作用行底色 = 该主题 --sel-band，与普通行和当前行可辨`, async ({ page }) => {
      await open(page, path, theme);
      await rightClick(page, 3);
      const f = await facts(page, 3, 5);
      expect(f.markedLines).toEqual(["3"]);
      expect(f.marked).toBe(f.band);
      expect(f.marked, `${theme}/${mode}：与普通行号格可辨`).not.toBe(f.plain);
      expect(f.marked, `${theme}/${mode}：与当前行行号格可辨`).not.toBe(f.current);
      await shot(page, `${theme}-${mode}-菜单开着`);
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);
      expect((await facts(page, 3, 5)).markedLines).toEqual([]);
      await shot(page, `${theme}-${mode}-菜单关闭后`);
    });
  }
}
