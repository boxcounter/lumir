import { expect, test, type Page } from "@playwright/test";
import {
  configApplied,
  invokes,
  openedPaths,
  openedUrls,
  noteResolves,
  stubTauri,
  type VaultFixture,
} from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { expectCurrentDocContains } from "./current-doc";
// Guards: openspec:activatable-elements/链接菜单
// Guards: openspec:activatable-elements/主动作与手势表
// Guards: openspec:activatable-elements/可激活元素的外观如实
// Guards: openspec:keymap-commands/链接菜单命令——link.actions
// Guards: adr:0010

// ADR 0010 对齐链第 1 环（change align-link-activation-dec11）：链接激活的手势与外观。
//
// 本场景钉的是 activatable-elements 与 keymap-commands 新增的行为合同：
//   - ↗︎ 类链接（外链 / vault 内资产）普通点击弹链接菜单——不打开、不放光标、不显露源码；
//   - ⌘-点击 / ⌘⏎ 直达；⌥⏎（link.actions）与菜单内的 ↑↓ ⌃N ⌃P Enter Esc；
//   - 外观如实：vault 外只读文档里不可激活的内部链接没有手形，按住 ⌃ 撤手形；
//   - harness 只读面：Tab 可达、Enter 弹菜单、⌘⏎ 直达、⌃-点击让开。
// 桩把 open_external_url / link_open_path / link_resolve_note 记账，所以这里断言「开的是哪个目标」
// 而不真的唤起浏览器。真机才有的现象（按住 ⌘ 的光标、WKWebView 的按压闪烁、tabIndex 可达）
// 不在本场景内：它们是 tasks 0.1 / 0.2 / 5.2 的待真机项（scripts/acceptance/probes/）。

const LONG_URL = "https://example.invalid/guide/very/long/path?ref=demo&token=0123456789abcdef0123456789abcdef";
const DOC = [
  "前言段落，光标先停在这里。",
  "",
  "[参考资料](" + LONG_URL + ") 之后的正文。",
  "",
  "[说明书](docs/manual.pdf) 与 [去标题](#小节) 与 [[笔记甲]] 与 [写邮件](mailto:someone@example.invalid)。",
  "",
  "## 小节",
  "",
].join("\n");

const VAULT: VaultFixture = {
  entries: [{ path: "menu.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "menu.md": DOC },
  links: {},
};

const EXTERNAL_PATH = "/tmp/lumir-link-menu/外部文档.md";
const EXTERNAL_DOC = [
  "[[某笔记]] 与 [本地](note.md) 与 [资产](files/a.pdf) 与 [站点](https://example.invalid/a)。",
  "",
].join("\n");

async function openMenuDoc(page: Page, doc = DOC, extra: Partial<VaultFixture> = {}): Promise<void> {
  await stubTauri(page, { ...VAULT, entries: [{ path: "menu.md", kind: "file", size: doc.length, mtime_ms: 0 }], files: { "menu.md": doc }, ...extra });
  await page.goto("/");
  await page.locator('.ft-row[title="menu.md"]').click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(page.locator(".cm-lp-link").first()).toBeVisible();
}

interface EditorFacts {
  doc: string;
  selection: [number, number];
  focused: boolean;
}

function facts(page: Page): Promise<EditorFacts> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return { doc: view.state.doc.toString(), selection: [main.anchor, main.head] as [number, number], focused: view.hasFocus };
  });
}

async function setCursor(page: Page, pos: number): Promise<void> {
  await page.locator(".cm-content").first().evaluate((el, p) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: p } });
    view.focus();
  }, pos);
}

const menu = (page: Page) => page.locator(".lumir-link-menu");
const items = (page: Page) => menu(page).locator(".lumir-link-menu-item");
const current = (page: Page) => menu(page).locator(".lumir-link-menu-item.is-current > span:first-child");
const clipboard = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

test("普通点击外链弹出链接菜单：完整 URL 换行、三项、不打开、选区不变、链接保持渲染态", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openMenuDoc(page);
  await setCursor(page, 3);
  const before = await facts(page);
  expect(before.selection).toEqual([3, 3]);

  const link = page.locator(".cm-lp-link", { hasText: "参考资料" });
  await link.click();

  await expect(menu(page)).toBeVisible();
  // 首行 = 完整 URL，长 URL 换行（高度超过单行）、没有省略号。
  const target = menu(page).locator(".lumir-link-menu-target");
  await expect(target).toHaveText(LONG_URL);
  const wrapped = await target.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { height: el.getBoundingClientRect().height, line: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4, overflow: cs.textOverflow, wrap: cs.overflowWrap };
  });
  expect(wrapped.height).toBeGreaterThan(wrapped.line * 1.5);
  expect(wrapped.overflow).not.toBe("ellipsis");
  // 其后依次为「在浏览器打开」「复制链接」「编辑链接」。
  await expect(items(page).locator("> span:first-child")).toHaveText(["在浏览器打开", "复制链接", "编辑链接"]);
  // 菜单锚在链接下方（left 对齐，top 在链接底之下）。
  const lb = (await link.boundingBox())!;
  const mb = (await menu(page).boundingBox())!;
  expect(mb.y).toBeGreaterThanOrEqual(lb.y + lb.height - 1);
  expect(Math.abs(mb.x - lb.x)).toBeLessThan(12);
  // 打开即持焦，焦点在第一项。
  await expect(items(page).first()).toBeFocused();

  // 没有任何打开请求；选区与点击前相同；文档不变；链接保持渲染态（源码仍被隐藏）。
  expect(await openedUrls(page)).toEqual([]);
  const after = await facts(page);
  expect(after.selection).toEqual(before.selection);
  expect(after.doc).toBe(DOC);
  await expect(page.locator(".cm-lp-link", { hasText: "参考资料" })).toHaveCount(1);
  await expect(page.locator(".cm-content")).not.toContainText("example.invalid/guide");
  expect(await readDocument(page)).toBe(DOC);
});

test("菜单三项各自的结果：打开 / 复制 / 编辑", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openMenuDoc(page);
  await setCursor(page, 3);
  const link = () => page.locator(".cm-lp-link", { hasText: "参考资料" });

  // ① 打开：一次 open_external_url，菜单关闭，焦点回编辑器。
  await link().click();
  await items(page).nth(0).click();
  await expect.poll(() => openedUrls(page)).toEqual([LONG_URL]);
  await expect(menu(page)).toHaveCount(0);
  expect((await facts(page)).focused).toBe(true);

  // ② 复制：剪贴板逐字等于 URL，成功提示，不产生新的打开请求。
  await link().click();
  await items(page).nth(1).click();
  await expect.poll(() => clipboard(page)).toBe(LONG_URL);
  await expect(page.locator(".lumir-toast").filter({ hasText: "已复制链接" })).toHaveCount(1);
  expect(await openedUrls(page)).toEqual([LONG_URL]);
  await expect(menu(page)).toHaveCount(0);

  // ③ 编辑：菜单关闭、光标落进目标源码区间、链接显露源码。
  await setCursor(page, 3);
  await link().click();
  await items(page).nth(2).click();
  await expect(menu(page)).toHaveCount(0);
  const from = DOC.indexOf(LONG_URL);
  const state = await facts(page);
  expect(state.selection[1]).toBeGreaterThanOrEqual(from);
  expect(state.selection[1]).toBeLessThanOrEqual(from + LONG_URL.length);
  await expect(page.locator(".cm-content")).toContainText("example.invalid/guide");
  expect(state.doc).toBe(DOC);
  expect(await openedUrls(page)).toEqual([LONG_URL]);
});

test("⌘-点击与 ⌘⏎ 直达打开，不经菜单", async ({ page }) => {
  await openMenuDoc(page);
  await page.locator(".cm-lp-link", { hasText: "参考资料" }).click({ modifiers: ["Meta"] });
  await expect.poll(() => openedUrls(page)).toEqual([LONG_URL]);
  await expect(menu(page)).toHaveCount(0);

  await setCursor(page, DOC.indexOf("参考资料") + 1);
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => openedUrls(page)).toEqual([LONG_URL, LONG_URL]);
  await expect(menu(page)).toHaveCount(0);
});

test("⌥⏎ 弹菜单、↓ 移动、Esc 关闭并把焦点与选区还给编辑器", async ({ page }) => {
  await openMenuDoc(page);
  const pos = DOC.indexOf("参考资料") + 2;
  await setCursor(page, pos);
  await page.keyboard.press("Alt+Enter");
  await expect(menu(page)).toBeVisible();
  await expect(current(page)).toHaveText("在浏览器打开");
  await expect(items(page).first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(current(page)).toHaveText("复制链接");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  const after = await facts(page);
  expect(after.focused).toBe(true);
  expect(after.selection).toEqual([pos, pos]);
  expect(await openedUrls(page)).toEqual([]);
});

test("菜单内 ⌃N / ⌃P / ↑ / ↓ 移动、到端钳制，Enter 执行当前项，不穿透到文档", async ({ page }) => {
  await openMenuDoc(page);
  await setCursor(page, 3);
  await page.locator(".cm-lp-link", { hasText: "参考资料" }).click();
  await expect(current(page)).toHaveText("在浏览器打开");
  const seen: string[] = [];
  for (const key of ["Control+n", "Control+n", "Control+p", "ArrowUp", "ArrowDown", "ArrowDown"]) {
    await page.keyboard.press(key);
    seen.push((await current(page).textContent()) ?? "");
  }
  expect(seen).toEqual(["复制链接", "编辑链接", "复制链接", "在浏览器打开", "复制链接", "编辑链接"]);
  // 到端钳制：末项再 ↓ 仍是末项，首项再 ↑ 仍是首项（不环绕）。
  await page.keyboard.press("ArrowDown");
  await expect(current(page)).toHaveText("编辑链接");
  // ⌃N / ⌃P 不移动编辑器光标（选区还是点击前的 [3,3]），文档不变。
  expect((await facts(page)).selection).toEqual([3, 3]);
  await page.keyboard.press("Enter");
  await expect(menu(page)).toHaveCount(0);
  const from = DOC.indexOf(LONG_URL);
  const state = await facts(page);
  expect(state.selection[1]).toBeGreaterThanOrEqual(from);
  expect(state.selection[1]).toBeLessThanOrEqual(from + LONG_URL.length);
  expect(state.doc).toBe(DOC);
  expect(await openedUrls(page)).toEqual([]);
});

test("Ctrl+G 与 Tab 同样主动关闭并归还焦点；点菜单以外被动关闭", async ({ page }) => {
  await openMenuDoc(page);
  const pos = DOC.indexOf("参考资料") + 2;
  for (const key of ["Control+g", "Tab"]) {
    await setCursor(page, pos);
    await page.keyboard.press("Alt+Enter");
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press(key);
    await expect(menu(page)).toHaveCount(0);
    const state = await facts(page);
    expect(state.focused, key).toBe(true);
    expect(state.selection, key).toEqual([pos, pos]);
  }
  // 点击菜单以外：关闭，且不抢焦点（焦点归点击落点所在，这里点前言段落）。
  await page.keyboard.press("Alt+Enter");
  await expect(menu(page)).toBeVisible();
  await page.locator(".cm-line", { hasText: "前言段落" }).click();
  await expect(menu(page)).toHaveCount(0);
});

test("拖拽经过外链不弹菜单、不打开", async ({ page }) => {
  await openMenuDoc(page);
  const box = (await page.locator(".cm-lp-link", { hasText: "参考资料" }).boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 6, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(menu(page)).toHaveCount(0);
  expect(await openedUrls(page)).toEqual([]);
});

test("vault 内资产的菜单：首行是目标原文，「用默认应用打开」产生一次 link_open_path", async ({ page }) => {
  await openMenuDoc(page);
  await page.locator(".cm-lp-link", { hasText: "说明书" }).click();
  await expect(menu(page).locator(".lumir-link-menu-target")).toHaveText("docs/manual.pdf");
  await expect(items(page).locator("> span:first-child")).toHaveText(["用默认应用打开", "复制链接", "编辑链接"]);
  await items(page).first().click();
  await expect.poll(() => openedPaths(page)).toEqual([{ from: "menu.md", target: "docs/manual.pdf" }]);
  expect(await openedUrls(page)).toEqual([]);
});

test("mailto 外链的打开项措辞是「用邮件应用打开」", async ({ page }) => {
  await openMenuDoc(page);
  await page.locator(".cm-lp-link", { hasText: "写邮件" }).click();
  await expect(items(page).first().locator("> span:first-child")).toHaveText("用邮件应用打开");
  await page.keyboard.press("Escape");
});

test("纯锚点普通点击：只给提示，选区不变、链接不显露源码", async ({ page }) => {
  await openMenuDoc(page);
  await setCursor(page, 3);
  await page.locator(".cm-lp-link", { hasText: "去标题" }).click();
  await expect(page.locator(".lumir-toast").filter({ hasText: "暂不支持锚点跳转" })).toHaveCount(1);
  await expect(menu(page)).toHaveCount(0);
  const state = await facts(page);
  expect(state.selection).toEqual([3, 3]);
  expect(state.doc).toBe(DOC);
  await expect(page.locator(".cm-lp-link", { hasText: "去标题" })).toHaveCount(1);
  await expect(page.locator(".cm-content")).not.toContainText("](#小节)");
});

test("⌃-点击外链既不打开也不弹菜单", async ({ page }) => {
  await openMenuDoc(page);
  await page.locator(".cm-lp-link", { hasText: "参考资料" }).click({ modifiers: ["Control"] });
  await expect(menu(page)).toHaveCount(0);
  expect(await openedUrls(page)).toEqual([]);
});

test("⌥⏎ 不在 ↗︎ 类链接上时不消费（普通正文 / wikilink）", async ({ page }) => {
  await openMenuDoc(page);
  const probe = (): Promise<boolean> =>
    page.evaluate(() => {
      const el = document.querySelector(".cm-content")!;
      const event = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", altKey: true, bubbles: true, cancelable: true });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    });
  await setCursor(page, 3);
  expect(await probe()).toBe(false);
  await setCursor(page, DOC.indexOf("笔记甲") + 1);
  expect(await probe()).toBe(false);
  await expect(menu(page)).toHaveCount(0);
  // 对照：同一探针在外链上被消费（区分度：探针本身能判出「消费」）。
  await setCursor(page, DOC.indexOf("参考资料") + 1);
  expect(await probe()).toBe(true);
  await expect(menu(page)).toBeVisible();
});

test("按住 ⌃ 时可激活元素的计算 cursor 不是 pointer，松开后恢复", async ({ page }) => {
  await openMenuDoc(page);
  const cursorOf = (sel: string, text: string): Promise<string> =>
    page.locator(sel, { hasText: text }).first().evaluate((el) => getComputedStyle(el).cursor);
  expect(await cursorOf(".cm-lp-wikilink", "笔记甲")).toBe("pointer");
  expect(await cursorOf(".cm-lp-link", "参考资料")).toBe("pointer");
  await page.keyboard.down("Control");
  expect(await cursorOf(".cm-lp-wikilink", "笔记甲")).not.toBe("pointer");
  expect(await cursorOf(".cm-lp-link", "参考资料")).not.toBe("pointer");
  await page.keyboard.up("Control");
  expect(await cursorOf(".cm-lp-wikilink", "笔记甲")).toBe("pointer");
  expect(await cursorOf(".cm-lp-link", "参考资料")).toBe("pointer");
});

test("eink 下的菜单形态：1.4px 边框、无阴影、当前项取 --sel 底与 --sel-text 字", async ({ page }) => {
  await openMenuDoc(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "eink"));
  await page.locator(".cm-lp-link", { hasText: "参考资料" }).click();
  await expect(menu(page)).toBeVisible();
  const style = await page.evaluate(() => {
    const m = document.querySelector(".lumir-link-menu")!;
    const cur = m.querySelector(".lumir-link-menu-item.is-current")!;
    const probe = document.createElement("div");
    document.body.append(probe);
    const resolve = (name: string, prop: "backgroundColor" | "color"): string => {
      probe.style[prop] = "var(" + name + ")";
      const v = getComputedStyle(probe)[prop];
      return v;
    };
    const out = {
      border: getComputedStyle(m).borderTopWidth,
      shadow: getComputedStyle(m).boxShadow,
      curBg: getComputedStyle(cur).backgroundColor,
      curColor: getComputedStyle(cur).color,
      sel: resolve("--sel", "backgroundColor"),
      selText: resolve("--sel-text", "color"),
    };
    probe.remove();
    return out;
  });
  // 线宽的计算值是设备像素取整后的 used value（1.4px 折成 1px），从样式表规则读声明值（同 m133）。
  const declared = await page.evaluate(() => {
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule instanceof CSSStyleRule && rule.selectorText === ':root[data-theme="eink"] .lumir-link-menu') {
          return rule.style.borderWidth;
        }
      }
    }
    return null;
  });
  expect(declared).toBe("1.4px");
  expect(style.border).toBe("1px");
  expect(style.shadow).toBe("none");
  expect(style.curBg).toBe(style.sel);
  expect(style.curColor).toBe(style.selText);
});

test("vault 外只读文档：内部链接无手形（类别标识仍在），外链仍可点且菜单没有「编辑链接」", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubTauri(page, { ...VAULT, externalFiles: { [EXTERNAL_PATH]: EXTERNAL_DOC } });
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await configApplied(page);
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo-input")).toBeFocused();
  await page.locator(".lumir-qo-input").fill(EXTERNAL_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expectCurrentDocContains(page, "外部文档.md");

  const cursorOf = (sel: string, text: string): Promise<string> =>
    page.locator(sel, { hasText: text }).first().evaluate((el) => getComputedStyle(el).cursor);
  expect(await cursorOf(".cm-lp-wikilink", "某笔记")).not.toBe("pointer");
  expect(await cursorOf(".cm-lp-link", "本地")).not.toBe("pointer");
  expect(await cursorOf(".cm-lp-link", "资产")).not.toBe("pointer");
  expect(await cursorOf(".cm-lp-link", "站点")).toBe("pointer");
  // 类别标识照常：链接色与尾标还在。
  await expect(page.locator(".cm-lp-link-mark")).toHaveCount(3);

  const invokesBefore = (await invokes(page)).length;
  await page.locator(".cm-lp-wikilink", { hasText: "某笔记" }).click();
  await page.locator(".cm-lp-link", { hasText: "本地" }).click();
  await page.locator(".cm-lp-link", { hasText: "资产" }).click();
  await expect(menu(page)).toHaveCount(0);
  expect(await noteResolves(page)).toEqual([]);
  expect(await openedPaths(page)).toEqual([]);
  expect(await openedUrls(page)).toEqual([]);
  expect((await invokes(page)).filter((c) => /link_/.test(c)).length).toBe(
    (await invokes(page)).slice(0, invokesBefore).filter((c) => /link_/.test(c)).length,
  );

  await page.locator(".cm-lp-link", { hasText: "站点" }).click();
  await expect(menu(page)).toBeVisible();
  await expect(items(page).locator("> span:first-child")).toHaveText(["在浏览器打开", "复制链接"]);
});

// ── harness 只读面 ─────────────────────────────────────────────────────────────

const HARNESS_URL = "https://example.invalid/same";
const HARNESS_DOC = "# h\n\n正文[参考](" + HARNESS_URL + ")里。\n";

async function openHarness(page: Page, url: string = HARNESS_URL): Promise<void> {
  await stubTauri(page, {
    entries: [
      { path: "h.md", kind: "file", size: HARNESS_DOC.length, mtime_ms: 0 },
      { path: "other.md", kind: "file", size: 8, mtime_ms: 0 },
    ],
    files: { "h.md": HARNESS_DOC, "other.md": "# other\n" },
    links: {},
  });
  await page.addInitScript((url) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages: [{ role: "assistant", text: "回复里有链接 [示例](" + url + ") 与裸链接 " + url + "/bare 与路径 `other.md` 收尾。", ts: Math.floor(Date.now() / 1000) - 30 }],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approval: null,
          warn_ctx_pct: 85,
        });
      }
      return invoke(cmd, args);
    };
  }, url);
  await page.goto("/");
  await page.locator('.ft-row[title="h.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("正文");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator("a.lumir-hp-link")).toHaveCount(2);
}

const tabCount = (page: Page): Promise<number> => page.locator(".tab").count();

test("同一外链在编辑器与 harness 上同义：普通点击弹菜单不打开，⌘-点击各打开一次", async ({ page }) => {
  await openHarness(page);
  const harnessLink = page.locator("a.lumir-hp-link", { hasText: "示例" });
  await harnessLink.click();
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).locator(".lumir-link-menu-target")).toHaveText(HARNESS_URL);
  // 只读面：没有「编辑链接」。
  await expect(items(page).locator("> span:first-child")).toHaveText(["在浏览器打开", "复制链接"]);
  expect(await openedUrls(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);

  await harnessLink.click({ modifiers: ["Meta"] });
  await expect.poll(() => openedUrls(page)).toEqual([HARNESS_URL]);
  await expect(menu(page)).toHaveCount(0);
});

test("harness：Tab 到外链 → Enter 弹菜单 → Esc 焦点回到该外链；composer 草稿不变", async ({ page }) => {
  await openHarness(page);
  const composer = page.locator(".lumir-hp-composer .cm-content").first();
  await composer.click();
  await page.keyboard.type("草稿");
  const draftBefore = await composer.innerText();
  const link = page.locator("a.lumir-hp-link", { hasText: "示例" });
  // 显式可聚焦，不依赖 WebKit 的「Tab 到链接」设置。
  await expect(link).toHaveAttribute("tabindex", "0");
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeVisible();
  await expect(items(page).first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(link).toBeFocused();
  expect(await composer.innerText()).toBe(draftBefore);
  expect(await openedUrls(page)).toEqual([]);
  // ⌘⏎ 直达；⌥⏎ 与 Enter 同弹菜单。
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => openedUrls(page)).toEqual([HARNESS_URL]);
  await page.keyboard.press("Alt+Enter");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
});

test("harness 外链的 ⌃-点击不激活：不弹菜单、不产生打开请求", async ({ page }) => {
  await openHarness(page);
  const link = page.locator("a.lumir-hp-link", { hasText: "示例" });
  await link.click({ modifiers: ["Control"] });
  // 真实 ⌃-点击在 WebKit / Chromium 里未必派发 click（系统次级点击），所以守卫不能只靠浏览器不发：
  // 再直接派发一次带 ctrlKey 的 click——显式让开才会判绿（去掉 ctrlKey 守卫这条必红）。
  const prevented = await link.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const event = new MouseEvent("click", {
      ctrlKey: true,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented, "浏览器默认导航仍被拦下").toBe(true);
  await expect(menu(page)).toHaveCount(0);
  expect(await openedUrls(page)).toEqual([]);
});

// ── 评审 r1 的修复断言 ─────────────────────────────────────────────────────────

test("harness 外链按住 ⌃：计算 cursor 等于显式的 default（auto 会被引擎按「链接上」给手形），松开恢复 pointer", async ({ page }) => {
  await openHarness(page);
  const link = page.locator("a.lumir-hp-link", { hasText: "示例" });
  const cursor = (): Promise<string> => link.evaluate((el) => getComputedStyle(el).cursor);
  expect(await cursor()).toBe("pointer");
  await page.keyboard.down("Control");
  // 断言钉显式值而不是「不是 pointer」：auto 的计算值同样「不是 pointer」，真实形状却由引擎决定。
  expect(await cursor()).toBe("default");
  await page.keyboard.up("Control");
  expect(await cursor()).toBe("pointer");
});

test("harness 路径链接：⌃-点击让开、⌥⏎ / ⌃⏎ 不打开文件、无修饰 Enter 打开；焦点在 harness 时 ⌥⏎ 不读编辑器选区", async ({ page }) => {
  await openHarness(page);
  // 编辑器光标放在正文的外链上：若 ⌥⏎ 读编辑器选区，会在焦点之外弹出编辑器的链接菜单。
  await setCursor(page, HARNESS_DOC.indexOf("参考") + 1);
  const path = page.locator("button.lumir-hp-pathlink", { hasText: "other.md" });
  await expect(path).toHaveCount(1);
  await expect(path).toHaveAttribute("tabindex", "0");
  const before = await tabCount(page);

  await path.evaluate((el) => {
    const box = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("click", { ctrlKey: true, clientX: box.left + 2, clientY: box.top + 2, bubbles: true, cancelable: true }));
  });
  expect(await tabCount(page), "⌃-点击让回系统，不打开").toBe(before);

  // 焦点在 harness 里的非链接、非输入元素上（路径链接自己的 keydown 已 preventDefault，测不到命中闸）：
  // ⌥⏎ 同样不读编辑器选区。去掉 main.ts 的 .lumir-harness 排除，这一步会在编辑器里弹出菜单。
  await setCursor(page, HARNESS_DOC.indexOf("参考") + 1);
  await page.evaluate(() => {
    const msg = document.querySelector(".lumir-hp-msg-assistant") as HTMLElement;
    msg.tabIndex = -1;
    msg.focus();
  });
  await page.keyboard.press("Alt+Enter");
  await expect(menu(page), "焦点在 harness 消息上：⌥⏎ 不弹编辑器的菜单").toHaveCount(0);

  await path.focus();
  await page.keyboard.press("Alt+Enter");
  await page.keyboard.press("Control+Enter");
  expect(await tabCount(page), "⌥⏎ / ⌃⏎ 不打开文件").toBe(before);
  await expect(menu(page), "焦点在 harness：⌥⏎ 不在编辑器里弹菜单").toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect.poll(() => tabCount(page), "无修饰 Enter 照常打开").toBe(before + 1);
});

test("滚动编辑器：菜单被动关闭，焦点仍在菜单里时归还编辑器、选区不变", async ({ page }) => {
  const filler = Array.from({ length: 120 }, (_, i) => "填充行 " + i).join("\n\n");
  const doc = DOC + "\n" + filler + "\n";
  await openMenuDoc(page, doc);
  await setCursor(page, 3);
  await page.locator(".cm-lp-link", { hasText: "参考资料" }).click();
  await expect(menu(page)).toBeVisible();
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, 500);
  await expect(menu(page), "滚动后菜单与锚点脱开，应关闭").toHaveCount(0);
  const state = await facts(page);
  expect(state.focused, "焦点原在菜单内 → 归还编辑器，不悬空在 body").toBe(true);
  expect(state.selection).toEqual([3, 3]);
  expect(await openedUrls(page)).toEqual([]);
});

test("过期的滚动事件（锚点没动）不关菜单：滚动先完成、事件后到的情形", async ({ page }) => {
  await openMenuDoc(page);
  await setCursor(page, 3);
  await page.locator(".cm-lp-link", { hasText: "参考资料" }).click();
  await expect(menu(page)).toBeVisible();
  // 菜单打开后才到的滚动事件，但链接位置没变（程序化 / scrollIntoView 的滚动已在打开前完成）。
  await page.evaluate(() => document.querySelector(".cm-scroller")!.dispatchEvent(new Event("scroll")));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(menu(page), "锚点没动，菜单仍贴着链接").toBeVisible();
});

test("菜单开着时再普通点击同一个链接 = 关闭（切换），点另一个 ↗︎ 链接 = 在新链接处弹菜单", async ({ page }) => {
  const doc = DOC + "\n再来一条 [第二条](https://example.invalid/second) 外链。\n";
  await openMenuDoc(page, doc);
  await setCursor(page, 3);
  const first = page.locator(".cm-lp-link", { hasText: "参考资料" });
  await first.click();
  await expect(menu(page)).toBeVisible();
  const firstBox = (await menu(page).boundingBox())!;

  // 同一个链接再点一下：关闭，不再弹开；选区仍是点击前的；焦点回编辑器。
  await first.click();
  await expect(menu(page)).toHaveCount(0);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(menu(page), "关了不再弹开").toHaveCount(0);
  const closed = await facts(page);
  expect(closed.selection).toEqual([3, 3]);
  expect(closed.focused).toBe(true);
  expect(await openedUrls(page)).toEqual([]);

  // 再点一次又能弹出（切换的另一半）。
  await first.click();
  await expect(menu(page)).toBeVisible();

  // 点另一个 ↗︎ 链接：旧菜单换成新链接的菜单（首行是新目标，锚点随之移动）。
  await page.locator(".cm-lp-link", { hasText: "第二条" }).click();
  await expect(menu(page).locator(".lumir-link-menu-target")).toHaveText("https://example.invalid/second");
  const secondBox = (await menu(page).boundingBox())!;
  expect(secondBox.y, "菜单换了锚点").not.toBe(firstBox.y);
  expect(await openedUrls(page)).toEqual([]);
});

test("被动关闭不抢焦点：焦点被程序移到菜单外的输入框时菜单关闭，焦点留在那个输入框", async ({ page }) => {
  await openMenuDoc(page);
  await setCursor(page, DOC.indexOf("参考资料") + 2);
  await page.keyboard.press("Alt+Enter");
  await expect(menu(page)).toBeVisible();
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "lumir-focus-probe";
    document.body.append(input);
    input.focus();
  });
  await expect(menu(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.id), "被动关闭 MUST NOT 抢焦点").toBe("lumir-focus-probe");
});

async function expectMenuStyle(page: Page, theme: string): Promise<void> {
  const panel = menu(page);
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(panel).toHaveCSS("background-color", theme === "dark" ? "rgb(38, 39, 43)" : "rgb(255, 255, 255)");
  await expect(panel).toHaveCSS("border-radius", "8px");
  const target = panel.locator(".lumir-link-menu-target");
  await expect(target).toHaveText(SHOT_URL);
  await expect(target).toHaveCSS("overflow-wrap", "anywhere");
  await expect(target).toHaveCSS("color", theme === "dark" ? "rgb(227, 226, 219)" : theme === "eink" ? "rgb(0, 0, 0)" : "rgb(33, 32, 26)");
}

const SHOT_URL = "https://example.com/guide/getting-started/very/long/path?ref=demo";
const SHOT_DOC = [
  "# 示例笔记",
  "",
  "先读 [[示例笔记二]]，再看 [参考资料](" + SHOT_URL + ") 里的第二节。",
  "",
].join("\n");

async function settleTheme(page: Page, theme: string): Promise<void> {
  // 菜单打开后再切主题：启动装配会按配置重写 data-theme，先切会被覆盖。
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

for (const theme of ["light", "dark", "eink"]) {
  test("配色与折行：编辑器链接菜单 " + theme, async ({ page }) => {
    await openMenuDoc(page, SHOT_DOC);
    await page.locator(".cm-lp-link", { hasText: "参考资料" }).click();
    await expect(menu(page)).toBeVisible();
    await settleTheme(page, theme);
    await expect(items(page)).toHaveCount(3);
    await expectMenuStyle(page, theme);
  });
}

for (const theme of ["light", "eink"]) {
  test("配色与折行：harness 链接菜单（无编辑项） " + theme, async ({ page }) => {
    await openHarness(page, SHOT_URL);
    await page.locator("a.lumir-hp-link", { hasText: "示例" }).click();
    await expect(menu(page)).toBeVisible();
    await expect(items(page)).toHaveCount(2);
    await settleTheme(page, theme);
    await expectMenuStyle(page, theme);
  });
}