import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:in-file-search/替换入口与键位
// Guards: openspec:in-file-search/替换的执行语义
// Guards: openspec:in-file-search/面板关闭与焦点归还

// 文件内搜索的替换行（change add-in-file-replace-dec19）：两行布局、⌥⌘F 入口、单次与全部替换、
// 禁用态、大小写共享、Tab 循环与就地键。像素基线归 search-panel.spec.ts（基线更新是 Alex 的
// 人肉裁决点）；本 spec 只用结构 / 状态断言，不新增截图基线。

const DOC = "note one note two note\n";
const CASE_DOC = "Note note\n";

async function boot(page: Page, doc = DOC, file = "doc.md"): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: file, kind: "file", size: doc.length, mtime_ms: 0 }],
    files: { [file]: doc },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${file}"]`).click();
  await expectCurrentDoc(page, file);
}

async function editorDoc(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as {
      cmTile: { root: { view: { state: { doc: { toString(): string } } } } };
    };
    return el.cmTile.root.view.state.doc.toString();
  });
}

async function editorSelection(page: Page): Promise<{ anchor: number; head: number }> {
  return page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as {
      cmTile: { root: { view: { state: { selection: { main: { anchor: number; head: number } } } } } };
    };
    const main = el.cmTile.root.view.state.selection.main;
    return { anchor: main.anchor, head: main.head };
  });
}

async function inputSelection(page: Page, selector: string): Promise<{ start: number | null; end: number | null; value: string }> {
  return page.locator(selector).evaluate((el) => {
    const input = el as HTMLInputElement;
    return { start: input.selectionStart, end: input.selectionEnd, value: input.value };
  });
}

async function openReplace(page: Page): Promise<void> {
  await page.keyboard.press("Meta+Alt+KeyF");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();
}

async function fillFields(page: Page, search: string, replace: string): Promise<void> {
  await page.locator(".lumir-search-input").fill(search);
  await page.locator(".lumir-search-replace-input").fill(replace);
}

test("⌥⌘F 打开两行面板并聚焦替换框；⌘F 仍到查找框；重复触发不重建、状态保留", async ({ page }) => {
  await boot(page);
  await openReplace(page);
  await expect(page.locator(".lumir-search-row")).toHaveCount(2);
  await expect(page.locator(".lumir-search-input")).toHaveCount(1);
  await expect(page.locator(".lumir-search-replace-input")).toHaveCount(1);
  await expect(page.locator(".lumir-search-replace-input")).toHaveAttribute("aria-label", "替换为");
  await expect(page.locator(".lumir-search").getByRole("button", { name: "替换", exact: true })).toBeVisible();
  await expect(page.locator(".lumir-search").getByRole("button", { name: "全部替换" })).toBeVisible();
  await expect(page.locator("[main-field]")).toHaveCount(1);
  await expect(page.locator("[main-field]")).toHaveClass(/lumir-search-input/);

  await fillFields(page, "note", "memo");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/3");
  // 把面板标个记号：重复触发 ⌥⌘F / ⌘F 不得重建 panel（DOM 换新会丢标记）。
  await page.locator(".lumir-search").evaluate((el) => el.setAttribute("data-replace-panel", "same"));

  // 焦点在查找框时 ⌥⌘F 把焦点与选区交给替换框，原替换串整段选中。
  await page.locator(".lumir-search-input").focus();
  await page.keyboard.press("Meta+Alt+KeyF");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();
  expect(await inputSelection(page, ".lumir-search-replace-input")).toEqual({ start: 0, end: 4, value: "memo" });
  await expect(page.locator(".lumir-search")).toHaveCount(1);
  await expect(page.locator("[data-replace-panel]")).toHaveCount(1);
  await expect(page.locator(".lumir-search-input")).toHaveValue("note");

  // ⌘F 回到查找框并整段选中查询串；替换串保留。
  await page.keyboard.press("Meta+f");
  await expect(page.locator(".lumir-search-input")).toBeFocused();
  expect(await inputSelection(page, ".lumir-search-input")).toEqual({ start: 0, end: 4, value: "note" });
  await expect(page.locator(".lumir-search-replace-input")).toHaveValue("memo");

  // 焦点在编辑器正文时再按 ⌥⌘F：不重建面板、不重算查询 / 替换串，焦点与选区回替换框。
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+Alt+KeyF");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();
  await expect(page.locator(".lumir-search-input")).toHaveValue("note");
  await expect(page.locator(".lumir-search-replace-input")).toHaveValue("memo");
  expect(await editorDoc(page)).toBe(DOC);
});

test("关闭后重新打开：替换串随编辑视图 state 存活（选区重算查询也不清空 replace）", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Meta+f");
  await fillFields(page, "note", "memo");
  await page.locator(".lumir-search").getByRole("button", { name: "下一个" }).click();
  await expect(page.locator(".lumir-search-count")).toHaveText("1/3");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-search")).toHaveCount(0);
  // 关闭后选区仍停在第一处匹配（"note"）：官方 openSearchPanel 的 defaultQuery 会按选区
  // 重算查询并丢掉 replace；实现须把替换串保留回来。
  await page.keyboard.press("Meta+f");
  await expect(page.locator(".lumir-search-input")).toHaveValue("note");
  await expect(page.locator(".lumir-search-replace-input")).toHaveValue("memo");
  await expect(page.locator(".lumir-search-count")).toHaveText("1/3");
});

test("替换框 Enter / ⇧Enter 与按钮：单次替换推进、计数重算、焦点留在输入框", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Meta+f");
  await expect(page.locator(".lumir-search-input")).toBeFocused();
  await fillFields(page, "note", "memo");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/3");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();

  // 选区不在匹配上时 Enter 直接替换下一处（不是「只选中不改文档」的一拍）。
  await page.keyboard.press("Enter");
  await expect.poll(() => editorDoc(page)).toBe("memo one note two note\n");
  await expect(page.locator(".lumir-search-count")).toHaveText("1/2");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();
  await expect(page.locator(".lumir-search-input")).toHaveValue("note");
  await expect(page.locator(".lumir-search-replace-input")).toHaveValue("memo");

  // 替换框 ⇧Enter = 上一个匹配（环绕到末处），焦点仍在替换框。
  await page.keyboard.press("Shift+Enter");
  await expect(page.locator(".lumir-search-count")).toHaveText("2/2");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();

  // 再 Enter = 替换当前（末处），替换后的下一处环绕到文档头第一处。
  await page.keyboard.press("Enter");
  await expect.poll(() => editorDoc(page)).toBe("memo one note two memo\n");
  await expect(page.locator(".lumir-search-count")).toHaveText("1/1");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();

  // 按钮路径：全部替换把剩下的一处也换掉，面板不关、焦点不丢。
  await page.locator(".lumir-search").getByRole("button", { name: "全部替换" }).click();
  await expect.poll(() => editorDoc(page)).toBe("memo one memo two memo\n");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/0");
  await expect(page.locator(".lumir-search-replace-input")).toBeFocused();
  await expect(page.locator(".lumir-search").getByRole("button", { name: "替换", exact: true })).toBeDisabled();
  await expect(page.locator(".lumir-search").getByRole("button", { name: "全部替换" })).toBeDisabled();
});

test("无匹配 / 空查询时两个替换钮禁用；大小写开关与替换共用同一匹配集合", async ({ page }) => {
  await boot(page, CASE_DOC);
  await page.keyboard.press("Meta+f");
  await expect(page.locator(".lumir-search").getByRole("button", { name: "替换", exact: true })).toBeDisabled();
  await expect(page.locator(".lumir-search").getByRole("button", { name: "全部替换" })).toBeDisabled();
  await page.locator(".lumir-search-input").fill("zzz");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/0");
  await expect(page.locator(".lumir-search").getByRole("button", { name: "替换", exact: true })).toBeDisabled();
  await expect(page.locator(".lumir-search").getByRole("button", { name: "全部替换" })).toBeDisabled();

  await page.locator(".lumir-search-input").fill("note");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/2");
  await page.locator(".lumir-search-replace-input").fill("X");
  await expect(page.locator(".lumir-search").getByRole("button", { name: "替换", exact: true })).toBeEnabled();
  await page.locator(".lumir-search").getByRole("button", { name: "区分大小写" }).click();
  await expect(page.locator(".lumir-search-count")).toHaveText("0/1");
  await page.locator(".lumir-search").getByRole("button", { name: "全部替换" }).click();
  await expect.poll(() => editorDoc(page)).toBe("Note X\n");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/0");
});

test("Tab 在面板内按原生顺序循环，⇧Tab 反向；不落到正文", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Meta+f");
  await fillFields(page, "note", "memo");
  await page.locator(".lumir-search-input").focus();
  const active = (): Promise<string> =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el === null) return "none";
      if (el.classList.contains("lumir-search-input")) return "find";
      if (el.classList.contains("lumir-search-replace-input")) return "replace-input";
      return el.getAttribute("aria-label") ?? el.textContent ?? "";
    });
  const forward: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press("Tab");
    forward.push(await active());
  }
  expect(forward).toEqual(["上一个", "下一个", "区分大小写", "关闭", "replace-input", "替换", "全部替换", "find"]);
  const backward: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press("Shift+Tab");
    backward.push(await active());
  }
  expect(backward).toEqual(["全部替换", "替换", "replace-input"]);
  await expect(page.locator(".cm-content")).not.toBeFocused();
});

test("全部替换是单次事务：⌘Z 整体还原、不连带撤销先前编辑；⌘⇧Z 整体重做", async ({ page }) => {
  await boot(page);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("PRE ");
  await expect.poll(() => editorDoc(page)).toBe("PRE note one note two note\n");
  await page.keyboard.press("Meta+f");
  await fillFields(page, "note", "memo");
  await page.locator(".lumir-search").getByRole("button", { name: "全部替换" }).click();
  await expect.poll(() => editorDoc(page)).toBe("PRE memo one memo two memo\n");
  await page.keyboard.press("Escape");
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.press("Meta+z");
  await expect.poll(() => editorDoc(page)).toBe("PRE note one note two note\n");
  await page.keyboard.press("Meta+Shift+z");
  await expect.poll(() => editorDoc(page)).toBe("PRE memo one memo two memo\n");
});

test("替换串按字面插入（$1$& 不展开），空替换串等价于删除", async ({ page }) => {
  await boot(page, "a\n");
  await page.keyboard.press("Meta+f");
  await fillFields(page, "a", "$1$&");
  await page.locator(".lumir-search").getByRole("button", { name: "全部替换" }).click();
  await expect.poll(() => editorDoc(page)).toBe("$1$&\n");
  await page.keyboard.press("Escape");
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.press("Meta+z");
  await expect.poll(() => editorDoc(page)).toBe("a\n");
  await page.keyboard.press("Meta+f");
  await fillFields(page, "a", "");
  await page.locator(".lumir-search").getByRole("button", { name: "全部替换" }).click();
  await expect.poll(() => editorDoc(page)).toBe("\n");
});