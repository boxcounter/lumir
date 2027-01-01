// change align-snapshot-link-activation-dec11（ADR 0010 对齐链第 2 环）：表格全屏快照里的链接与图片可激活。
// 从 m240-table-fullscreen.spec.ts 拆出：本文件同时跑在 chromium 与 webkit-realua 两个项目——放大层 / 菜单 /
// 窗口失活这几条焦点判据在真机 WKWebView 才暴露缺陷（评审 r1 的 P2-1 在 WebKit 下会改写文档，chromium 看不见）。
// m240 里既有的 5.3 / 5.6c 在 WebKit 下另有既有红灯，不归本 change，所以不整份纳入 webkit 项目。
//
// 内容：内部链接先收遮罩再就地跟随、外链 / 资产弹链接菜单（遮罩不收）、图片单击放大、键盘可达、
// 「每个手形元素都有主动作」的普查、子层被动关闭与窗口失活的焦点口径。桩把 open_external_url /
// link_open_path / link_resolve_note 记账，断言「开的是哪个目标」而不唤起浏览器；剪贴板写入用页面内桩，
// 两个引擎同口径（WebKit 不认 clipboard-write 授权）。
//
// 触发走 [keys] 配置绑定（与 m240 同一条路径）。

import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { stubTauri, configApplied, openedPaths, openedUrls, noteResolves, type VaultFixture } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/表格放大全屏查看
// Guards: openspec:activatable-elements/链接菜单
// Guards: openspec:activatable-elements/主动作与手势表
// Guards: openspec:activatable-elements/可激活元素的外观如实
// Guards: adr:0010

const fixtureDir = new URL("../fixtures/table-fullscreen/", import.meta.url);
const SVG = readFileSync(new URL("../fixtures/markdown-combo/sample.svg", import.meta.url), "utf8");

const TRIGGER_KEY = "Cmd-j";
const TRIGGER_PRESS = "Meta+j";

type CmView = {
  state: { doc: { toString(): string; length: number }; selection: { main: { head: number; anchor: number } } };
  dispatch(spec: { selection?: { anchor: number } }): void;
  focus(): void;
};

/** 把 caret 放到文档里第一处 `needle` 上（找不到即抛，防 fixture 改名后静默空跑）。 */
async function caretAt(page: Page, needle: string, offset = 0): Promise<void> {
  await page.evaluate(
    ({ needle, offset }) => {
      const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } };
      const view = el.cmTile.root.view;
      const at = view.state.doc.toString().indexOf(needle);
      if (at < 0) throw new Error("fixture 里找不到 " + needle);
      view.dispatch({ selection: { anchor: at + offset } });
      view.focus();
    },
    { needle, offset },
  );
}

const overlay = (page: Page): Locator => page.locator(".lumir-table-fs-overlay");

const LINKS_SOURCE = readFileSync(new URL("links.md", fixtureDir), "utf8");
const LINKS_DOC = "links.md";
const EXTERNAL_URL = "https://example.com/a";

/** 附件字节桩要 base64（与真后端 fs_read_attachment 的应答形状一致）。 */
function base64Of(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const LINKS_VAULT: VaultFixture = {
  entries: [
    { path: LINKS_DOC, kind: "file", size: LINKS_SOURCE.length, mtime_ms: 0 },
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/示例笔记二.md", kind: "file", size: 20, mtime_ms: 0 },
    { path: "note-three.md", kind: "file", size: 20, mtime_ms: 0 },
    { path: "assets/sample.svg", kind: "file", size: SVG.length, mtime_ms: 0 },
  ],
  files: {
    [LINKS_DOC]: LINKS_SOURCE,
    "notes/示例笔记二.md": "# 示例笔记二\n\n笔记二正文。\n",
    "note-three.md": "# 笔记三\n\n笔记三正文。\n",
    "assets/sample.svg": SVG,
  },
  links: {
    "[[示例笔记二]]": {
      status: "resolved",
      path: "notes/示例笔记二.md",
      candidates: [],
      embed_target: null,
      anchor: { status: "none", heading: null, line: null },
    },
    "![[sample.svg]]": {
      status: "resolved",
      path: "assets/sample.svg",
      candidates: [],
      embed_target: "attachment",
      anchor: { status: "none", heading: null, line: null },
    },
  },
  // 方言嵌入 `![[sample.svg]]` 是 cell 里唯一会渲染成图片 widget 的引用形态（`![](…)` 在 cell 里保持源码，见 spec 已知边界）。
  attachments: { "assets/sample.svg": base64Of(SVG) },
  noteLinks: { [LINKS_DOC + "\nnote-three.md"]: "note-three.md" },
  config: { keys: { [TRIGGER_KEY]: "table.toggle-fullscreen" } },
};

async function openLinksDoc(page: Page): Promise<void> {
  // 页面内剪贴板桩：写入记到 window.__clip（两引擎同口径；WebKit 不认 clipboard-write 授权）。
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { __clip: string }).__clip = text;
        },
        readText: async () => (window as unknown as { __clip?: string }).__clip ?? "",
      },
    });
  });
  await stubTauri(page, LINKS_VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="' + LINKS_DOC + '"]').click();
  await expect(page.locator(".cm-lp-table")).toHaveCount(2);
  await configApplied(page);
  await expectCurrentDoc(page, LINKS_DOC);
  // 异步渲染件都到位后再开遮罩（克隆取打开那一刻的 DOM）：wikilink 已解析、图片已载入。
  await expect(page.locator(".cm-lp-wikilink-resolved")).toHaveCount(1);
  await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  await page.waitForTimeout(80);
}

/** 打开第一张表（带链接那张）的全屏遮罩。 */
async function openLinksOverlay(page: Page): Promise<void> {
  await caretAt(page, "| 种类 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
}

const snap = (page: Page): Locator => page.locator(".lumir-table-fs-snapshot");
const linkMenu = (page: Page): Locator => page.locator(".lumir-link-menu");
const lightboxOverlay = (page: Page): Locator => page.locator(".lumir-lightbox-overlay");
const activeTabName = (page: Page): Promise<string> =>
  page.locator(".tab.is-active .tab-name").innerText().then((s) => s.trim());

/** 焦点此刻落在哪：遮罩内的元素给文本 / 标识，其余给 outside。 */
function focusReading(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const ov = document.querySelector(".lumir-table-fs-overlay") as HTMLElement | null;
    return {
      inside: ov !== null && active !== null && ov.contains(active),
      isOverlay: active === ov,
      text: active?.textContent?.trim() ?? "",
      tag: active?.tagName ?? "",
    };
  });
}

test("6.1 快照里的内部链接普通点击：遮罩收起、标签就地换到目标、不开第二个标签、焦点交给目标编辑器", async ({ page }) => {
  await openLinksDoc(page);
  for (const [label, locator, target] of [
    ["wikilink", () => snap(page).locator(".cm-lp-wikilink", { hasText: "示例笔记二" }), "notes/示例笔记二.md"],
    ["相对路径 md", () => snap(page).locator(".cm-lp-link", { hasText: "说明" }), "note-three.md"],
  ] as const) {
    await openLinksOverlay(page);
    await locator().click();
    await expect(overlay(page), label).toBeHidden();
    await expect.poll(() => activeTabName(page), label).toBe(target.split("/").pop()!);
    await expect(page.locator(".tab"), label).toHaveCount(1);
    await expect(page.locator(".cm-content"), label).toContainText(target.includes("示例") ? "笔记二正文" : "笔记三正文");
    // 焦点随跟随交给目标文档的编辑器。
    expect(await page.evaluate(() => document.activeElement?.classList.contains("cm-content") ?? false), label).toBe(true);
    // 不出现第二份打开请求：相对路径 md 只解析一次（wikilink 走 link_graph_resolve，不经 link_resolve_note）。
    expect((await noteResolves(page)).length, label).toBe(label === "wikilink" ? 0 : 1);
    expect(await openedUrls(page), label).toEqual([]);
    // 回到源文档再测下一条（重新装载，不依赖导航历史）。
    await openLinksDoc(page);
  }
});

test("6.2 快照里的内部链接 ⌘-点击：先收遮罩再新开标签", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  await snap(page).locator(".cm-lp-wikilink", { hasText: "示例笔记二" }).click({ modifiers: ["Meta"] });
  await expect(overlay(page)).toBeHidden();
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect.poll(() => activeTabName(page)).toBe("示例笔记二.md");
  expect(await readDocument(page)).toContain("笔记二正文");
});

test("6.3 快照里的外链：普通点击弹菜单（首行完整 URL、无编辑项、遮罩不收），Esc 只关菜单且焦点回链接，⌘-点击直达", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const original = await readDocument(page);
  const link = snap(page).locator(".cm-lp-link", { hasText: "外链" });

  await link.click();
  await expect(linkMenu(page)).toBeVisible();
  await expect(linkMenu(page).locator(".lumir-link-menu-target")).toHaveText(EXTERNAL_URL);
  await expect(linkMenu(page).locator(".lumir-link-menu-item > span:first-child")).toHaveText(["在浏览器打开", "复制链接"]);
  expect(await openedUrls(page)).toEqual([]);
  // 遮罩仍开、菜单叠在遮罩之上（菜单上沿内一点的最上层元素属于菜单）。
  await expect(overlay(page)).toBeVisible();
  const onTop = await page.evaluate(() => {
    const menu = document.querySelector(".lumir-link-menu") as HTMLElement;
    const r = menu.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + 8);
    return top !== null && menu.contains(top);
  });
  expect(onTop).toBe(true);

  // Esc 只关菜单，遮罩仍开，焦点回到被点的链接。
  await page.keyboard.press("Escape");
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(overlay(page)).toBeVisible();
  expect((await focusReading(page)).inside).toBe(true);
  expect((await focusReading(page)).text).toBe("外链");

  // 菜单里的打开项：一次 open_external_url，遮罩仍开。
  await link.click();
  await linkMenu(page).locator(".lumir-link-menu-item").first().click();
  await expect.poll(() => openedUrls(page)).toEqual([EXTERNAL_URL]);
  await expect(overlay(page)).toBeVisible();
  await expect(linkMenu(page)).toHaveCount(0);

  // 复制项：剪贴板逐字等于 URL，遮罩仍开。
  await link.click();
  await linkMenu(page).locator(".lumir-link-menu-item").nth(1).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __clip?: string }).__clip ?? "")).toBe(EXTERNAL_URL);
  await expect(overlay(page)).toBeVisible();

  // ⌘-点击直达：不经菜单，遮罩仍开。
  await link.click({ modifiers: ["Meta"] });
  await expect.poll(() => openedUrls(page)).toEqual([EXTERNAL_URL, EXTERNAL_URL]);
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(overlay(page)).toBeVisible();

  // 文档没有被改动。
  expect(await readDocument(page)).toBe(original);
});

test("6.3b 快照里的 vault 内资产与纯锚点：资产弹菜单（用默认应用打开）、锚点给既有提示，遮罩都不收", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);

  await snap(page).locator(".cm-lp-link", { hasText: "手册" }).click();
  await expect(linkMenu(page)).toBeVisible();
  await expect(linkMenu(page).locator(".lumir-link-menu-item > span:first-child").first()).toHaveText("用默认应用打开");
  await linkMenu(page).locator(".lumir-link-menu-item").first().click();
  await expect.poll(() => openedPaths(page)).toEqual([{ from: LINKS_DOC, target: "files/manual.pdf" }]);
  await expect(overlay(page)).toBeVisible();

  await snap(page).locator(".cm-lp-link", { hasText: "去小节" }).click();
  await expect(page.locator(".lumir-toast").filter({ hasText: "暂不支持锚点跳转" })).toHaveCount(1);
  await expect(overlay(page)).toBeVisible();
  await expect(linkMenu(page)).toHaveCount(0);
});

test("6.4 键盘：Tab / ⇧Tab 在可激活元素间循环且不出遮罩，Enter 弹菜单、Esc 回链接；无可激活元素的表 Tab 就地消费", async ({ page }) => {
  await openLinksDoc(page);
  const original = await readDocument(page);
  await openLinksOverlay(page);

  // 可激活元素的文档序：笔记二 / 说明 / 外链 / 手册 / 去小节 / 图片。
  const count = await snap(page).locator("[data-lumir-act]").count();
  expect(count).toBe(6);
  const seen: string[] = [];
  for (let i = 0; i < count + 1; i += 1) {
    await page.keyboard.press("Tab");
    const f = await focusReading(page);
    expect(f.inside, "第 " + (i + 1) + " 次 Tab 仍在遮罩内").toBe(true);
    seen.push(f.isOverlay ? "<overlay>" : f.text || f.tag);
  }
  // 第 1 次落第一个、循环一圈后回到第一个。
  expect(seen.slice(0, 5)).toEqual(["示例笔记二", "说明", "外链", "手册", "去小节"]);
  expect(seen[count]).toBe(seen[0]);
  // ⇧Tab 反向：从第一个退回最后一个（图片）。
  await page.keyboard.press("Shift+Tab");
  expect((await focusReading(page)).tag).toBe("IMG");

  // 焦点落在外链上按 Enter：弹菜单；Esc 关菜单、焦点回到该链接、遮罩不收。
  await snap(page).locator(".cm-lp-link", { hasText: "外链" }).focus();
  await page.keyboard.press("Enter");
  await expect(linkMenu(page)).toBeVisible();
  expect(await openedUrls(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(overlay(page)).toBeVisible();
  expect((await focusReading(page)).text).toBe("外链");
  // ⌘⏎ 直达。
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => openedUrls(page)).toEqual([EXTERNAL_URL]);
  await expect(overlay(page)).toBeVisible();
  // 焦点在内部链接上按 Enter：先收遮罩、再就地跟随。
  await snap(page).locator(".cm-lp-link", { hasText: "说明" }).focus();
  await page.keyboard.press("Enter");
  await expect(overlay(page)).toBeHidden();
  await expect.poll(() => activeTabName(page)).toBe("note-three.md");

  // 回到源文档：没有可激活元素的第二张表 Tab 就地消费（焦点不动、不出遮罩）。
  await openLinksDoc(page);
  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
  expect(await snap(page).locator("[data-lumir-act]").count()).toBe(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  const idle = await focusReading(page);
  expect(idle.isOverlay).toBe(true);
  expect(await readDocument(page)).toBe(original);
});

test("6.5 外观与行为一致：快照里每个 cursor 为 pointer 的元素点击都产生主动作，且四类主动作都被覆盖", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const count = await page.evaluate(() => {
    const root = document.querySelector(".lumir-table-fs-snapshot")!;
    return [...root.querySelectorAll("*")].filter((el) => getComputedStyle(el).cursor === "pointer").length;
  });
  // 笔记 / 相对 / 外链 / 资产 / 锚点 各 1 个链接元素 + 1 张图：下限 6。
  expect(count).toBeGreaterThanOrEqual(6);

  const effects: string[] = [];
  for (let k = 0; k < count; k += 1) {
    if (k > 0) {
      await openLinksDoc(page);
      await openLinksOverlay(page);
    }
    const label = await page.evaluate((idx) => {
      const root = document.querySelector(".lumir-table-fs-snapshot")!;
      const el = [...root.querySelectorAll("*")].filter((e) => getComputedStyle(e).cursor === "pointer")[idx] as HTMLElement;
      el.setAttribute("data-census-probe", "1");
      return el.tagName + "." + el.className + "|" + (el.textContent?.trim() ?? "");
    }, k);
    await page.locator("[data-census-probe]").click();
    // 任一主动作的可观测结果：菜单 / 遮罩收起（跟随）/ 放大层 / 提示。
    let effect = "none";
    for (let i = 0; i < 20 && effect === "none"; i += 1) {
      effect = await page.evaluate(() => {
        if (document.querySelector(".lumir-link-menu") !== null) return "menu";
        const ov = document.querySelector(".lumir-table-fs-overlay") as HTMLElement | null;
        if (ov === null || ov.hidden) return "follow";
        const lb = document.querySelector(".lumir-lightbox-overlay") as HTMLElement | null;
        if (lb !== null && !lb.hidden) return "zoom";
        if (document.querySelector(".lumir-toast") !== null) return "toast";
        return "none";
      });
      if (effect === "none") await page.waitForTimeout(50);
    }
    expect(effect, "手形元素 #" + k + " " + label + " 点击无反应").not.toBe("none");
    effects.push(effect);
  }
  // 四类主动作都被普查到：菜单（外链 / 资产）、跟随（笔记 / 相对）、提示（锚点）、放大（图片）。
  expect(new Set(effects)).toEqual(new Set(["menu", "follow", "toast", "zoom"]));
});

test("6.6 快照里的图片单击打开放大层（叠在遮罩之上），Esc 只关放大层、焦点回遮罩", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const img = snap(page).locator(".cm-lp-image img");
  await expect(img).toHaveCount(1);
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await img.click();
  await expect(lightboxOverlay(page)).toBeVisible();
  await expect(overlay(page)).toBeVisible();
  // 放大层压在全屏遮罩之上（视口中心点的最上层元素属于放大层）。
  const lbOnTop = await page.evaluate(() => {
    const lb = document.querySelector(".lumir-lightbox-overlay") as HTMLElement;
    const top = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    return top !== null && lb.contains(top);
  });
  expect(lbOnTop).toBe(true);
  expect(await page.locator(".lumir-lightbox-img").getAttribute("alt")).toBe("![[sample.svg]]");
  await page.keyboard.press("Escape");
  await expect(lightboxOverlay(page)).toBeHidden();
  await expect(overlay(page)).toBeVisible();
  expect((await focusReading(page)).inside).toBe(true);
  // 遮罩自己的 Esc 随后照常关闭。
  await page.keyboard.press("Escape");
  await expect(overlay(page)).toBeHidden();
});

test("6.7 起止都在链接文字内的拖拽（位移超过点击抖动）不激活链接", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const link = snap(page).locator(".cm-lp-link", { hasText: "外链" });
  const box = (await link.boundingBox())!;
  // 起止都落在链接文字内（mouseup 与 mousedown 同一元素 ⇒ 浏览器照常派发 click），位移明显超过点击抖动：
  // 区分「拖拽」与「点击」的只有位移 / 选区判据，而不是「click 落在了别的元素上」。
  expect(box.width).toBeGreaterThan(14);
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(linkMenu(page)).toHaveCount(0);
  expect(await openedUrls(page)).toEqual([]);
  await expect(overlay(page)).toBeVisible();
  // 正观测：同一个链接原地点击（无位移）确实会弹菜单——上面的「没弹」不是链接本身点不动。
  await link.click();
  await expect(linkMenu(page)).toBeVisible();
});

test("6.6b 放大层被动关闭（焦点被抢走）后遮罩按 blur 一并关闭：不留下「开着却不持焦」的遮罩", async ({ page }) => {
  await openLinksDoc(page);
  const original = await readDocument(page);
  await openLinksOverlay(page);
  await snap(page).locator(".cm-lp-image img").click();
  await expect(lightboxOverlay(page)).toBeVisible();
  // 被动关闭：放大层失焦（窗口内另开面板 / 焦点被抢走的同族现场）——它自己的 blur 兜底关闭、且不归还焦点。
  await page.evaluate(() => (document.querySelector(".lumir-lightbox-overlay") as HTMLElement).blur());
  await expect(lightboxOverlay(page)).toBeHidden();
  await expect(overlay(page)).toBeHidden();
  // 遮罩已收起，之后的键入是对文档的正常编辑（WebKit 下焦点在 body 时按键本就路由到编辑器）；
  // 修前的缺陷是遮罩仍可见、键入却改写它遮住的文档——上面的 toBeHidden 就是那条判据。
  expect(await readDocument(page)).toBe(original);
});

test("6.8 窗口失活（document.hasFocus() 为假）时焦点离开不关遮罩：⌘-点击外链后回到应用，遮罩仍开且持焦；窗口内的焦点离开仍关闭", async ({ page }) => {
  await openLinksDoc(page);
  const original = await readDocument(page);
  await openLinksOverlay(page);
  const link = snap(page).locator(".cm-lp-link", { hasText: "外链" });
  // ⌘-点击直达：遮罩仍开（delta 要求「执行打开项 / ⌘-点击后遮罩仍开」）。
  await link.click({ modifiers: ["Meta"] });
  await expect.poll(() => openedUrls(page)).toEqual([EXTERNAL_URL]);
  await expect(overlay(page)).toBeVisible();
  // 模拟系统浏览器夺走焦点：窗口失活 = hasFocus 为假、持焦元素失焦且无 relatedTarget。
  await page.evaluate(() => {
    (document as unknown as { hasFocus: () => boolean }).hasFocus = () => false;
    (document.activeElement as HTMLElement).blur();
  });
  await expect(overlay(page)).toBeVisible();
  // 回到应用：窗口重新激活，焦点回到失活前的元素（失活不改 activeElement；这里显式聚焦回去）。
  await page.evaluate(() => {
    delete (document as unknown as { hasFocus?: unknown }).hasFocus;
  });
  await link.focus();
  expect((await focusReading(page)).inside).toBe(true);
  // 遮罩仍可操作：键入不穿透，Esc 照常关闭并把焦点交还编辑器。
  await page.keyboard.press("x");
  expect(await readDocument(page)).toBe(original);
  await page.keyboard.press("Escape");
  await expect(overlay(page)).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.classList.contains("cm-content") ?? false)).toBe(true);

  // 对照（窗口内的焦点离开仍按原口径关闭，且不抢焦点）：hasFocus 为真时同样的失焦关闭遮罩。
  // 条件等待：焦点交还到编辑器、遮罩已隐藏，再过两帧（rAF ×2）再重开。依据（readings.md 第七节）：在遮罩里点过
  // 链接之后 Esc 关闭，紧随其后的 ⌘J 命令门（tableFullscreenTarget）要等约一帧才命中——时间线探针读数 2ms 时
  // 门为假、7ms 时为真，只出现在「遮罩内点击过」之后；人按键隔不到这个窗口，是测试里 0ms 重开才撞上。
  await expect.poll(() => page.evaluate(() => document.activeElement?.classList.contains("cm-content") ?? false)).toBe(true);
  await expect(overlay(page)).toBeHidden();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await openLinksOverlay(page);
  await page.evaluate(() => (document.querySelector(".cm-content") as HTMLElement).focus());
  await expect(overlay(page)).toBeHidden();
});

test("6.10 折行钮不进 Tab 序：宽表（有折行钮）里 Tab 只在可激活元素间循环，点钮不关遮罩也不丢链接焦点", async ({ page }) => {
  // 自然宽超过遮罩可用宽、并含一个外链的表：折行钮出现；Tab 循环只含链接、绝不落到钮上。
  const wideCell = "需要持续注意力与深度思考才能推进的整块工作内容说明";
  const doc = [
    "# 折行钮与 Tab",
    "",
    "| 值 | 定义说明 | 判断标准 | 典型场景举例 | 恢复成本估计 | 建议时间段 | 链接 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    "| 行一 | " + wideCell + " | " + wideCell + " | " + wideCell + " | " + wideCell + " | " + wideCell + " | [外链](https://example.com/w) |",
    "",
  ].join("\n");
  await stubTauri(page, {
    entries: [{ path: "wide.md", kind: "file", size: doc.length, mtime_ms: 0 }],
    files: { "wide.md": doc },
    config: { keys: { [TRIGGER_KEY]: "table.toggle-fullscreen" } },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="wide.md"]').click();
  await expect(page.locator(".cm-lp-table")).toHaveCount(1);
  await configApplied(page);
  await page.waitForTimeout(80);
  await caretAt(page, "| 值 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
  const wrapButton = page.locator(".lumir-table-fs-wrap-trigger");
  await expect(wrapButton).toBeVisible();
  const count = await snap(page).locator("[data-lumir-act]").count();
  expect(count).toBe(1);
  for (let i = 0; i < count + 2; i += 1) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.classList.contains("lumir-table-fs-wrap-trigger") ?? false), "Tab #" + i).toBe(false);
    expect((await focusReading(page)).inside).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.classList.contains("lumir-table-fs-wrap-trigger") ?? false)).toBe(false);
  // 焦点在链接上点钮：钮 mousedown 不抢焦点、遮罩不关、链接仍持焦。
  await snap(page).locator(".cm-lp-link", { hasText: "外链" }).focus();
  await wrapButton.click();
  await expect(overlay(page)).toBeVisible();
  await expect(wrapButton).toHaveAttribute("aria-pressed", "true");
  await expect(snap(page).locator(".cm-lp-link", { hasText: "外链" })).toBeFocused();
});
