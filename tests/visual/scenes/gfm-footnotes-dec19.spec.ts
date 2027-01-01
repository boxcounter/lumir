// change add-gfm-footnotes-dec19：GFM 脚注的渲染、激活与引用列表（tasks 1.2 / 1.3a / 1.3）。
//
// 断言按「文档 → 外观 / 跳转落点」写，不断言节点名（design §1：上游换官方扩展时原样作回归网）。fixture 全是合成标签。
// 两个引擎各跑一遍（chromium 与 webkit-realua）：跳转与浮层焦点相关的缺陷只在真机同款 UA 的 WebKit 里暴露
//（REVIEW.md「浮层 / 菜单关闭后交还焦点」条）。负向断言旁都有同文档的正观测（REVIEW.md「读不到当成空」条）。

import { expect, test, type Locator, type Page } from "@playwright/test";
import { configApplied, logEvents, stubTauri, type VaultFixture } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { currentDocPath, expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/GFM 脚注的识别与渲染
// Guards: openspec:keymap-commands/链接跟随的脚注分支
// Guards: openspec:activatable-elements/脚注的激活与外观

const FILLER = Array.from({ length: 60 }, (_, i) => "填充段落 " + (i + 1) + "，让定义落在第一屏之外。").join("\n\n");
const DOC = [
  "# 脚注合成文档",
  "",
  "正文[^src-a]。第二处[^src-a]与第三处[^src-a]。",
  "单引[^src-b]，无定义[^missing]，大小写[^SRC-C]，对照[外链](https://example.invalid/x)。",
  "行内代码 `[^src-a]` 不是脚注。",
  "",
  FILLER,
  "",
  "[^src-a]: 合成出处",
  "",
  "[^src-b]:   合成出处乙",
  "",
  "[^src-c]: 第一条",
  "",
  "[^Src-C]: 第二条",
  "",
  "[^unused]: 无人引用",
  "",
].join("\n");

async function openDoc(page: Page, name: string, doc: string): Promise<void> {
  const vault: VaultFixture = { entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }], files: { [name]: doc }, links: {} };
  await stubTauri(page, vault);
  await page.goto("/");
  await page.locator('.ft-row[title="' + name + '"]').click();
  await configApplied(page);
  await expectCurrentDoc(page, name);
}

const openFootnoteDoc = (page: Page): Promise<void> => openDoc(page, "footnotes.md", DOC);

type Probe = { anchor: number; head: number; headVisible: boolean };

/** 编辑器主选区与「head 在不在视口里」。 */
async function editorState(page: Page): Promise<Probe> {
  return page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    const box = view.coordsAtPos(main.head);
    const scroller = view.scrollDOM.getBoundingClientRect();
    return { anchor: main.anchor, head: main.head, headVisible: box !== null && box.top >= scroller.top && box.bottom <= scroller.bottom };
  });
}

async function caretAt(page: Page, at: number): Promise<void> {
  await page.locator(".cm-content").evaluate((el, at) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
    view.focus();
  }, at);
}

function nthOf(doc: string, needle: string, n = 0): number {
  let at = -1;
  for (let i = 0; i <= n; i++) at = doc.indexOf(needle, at + 1);
  if (at < 0) throw new Error("fixture 里找不到 " + needle);
  return at;
}
const nth = (needle: string, n = 0): number => nthOf(DOC, needle, n);

/** 原文恰为 text 的脚注链接样式元素。 */
function mark(page: Page, text: string): Locator {
  const escaped = text.replace(/[\[\]^]/g, (ch) => "\\" + ch);
  return page.locator(".cm-lp-footnote").filter({ hasText: new RegExp("^" + escaped + "$") });
}

/** 文档、标签与「打开」事件：跳转不得改动的三项。 */
async function sideEffects(page: Page): Promise<{ doc: string; tabs: number; path: string; linkOpen: number }> {
  return {
    doc: await readDocument(page),
    tabs: await page.locator(".tab").count(),
    path: await currentDocPath(page),
    linkOpen: (await logEvents(page, "link_open")).length,
  };
}

async function headAt(page: Page, at: number): Promise<void> {
  await expect.poll(async () => (await editorState(page)).head).toBe(at);
}

test("渲染：有定义的引用点带链接样式、原文逐字可见；无定义与代码里的同形文本不带", async ({ page }) => {
  await openFootnoteDoc(page);
  await expect(mark(page, "[^src-a]")).toHaveCount(3);
  await expect(mark(page, "[^src-b]")).toHaveCount(1);
  await expect(mark(page, "[^SRC-C]")).toHaveCount(1);
  await expect(page.locator(".cm-lp-footnote").filter({ hasText: "missing" })).toHaveCount(0);
  await expect(page.locator(".cm-line").nth(2)).toHaveText("正文[^src-a]。第二处[^src-a]与第三处[^src-a]。");
  await expect(page.locator(".cm-line").nth(2).locator(".cm-lp-link-mark")).toHaveCount(0);
  const code = page.locator(".cm-line", { hasText: "行内代码" });
  await expect(code).toContainText("[^src-a]");
  await expect(code.locator(".cm-lp-footnote")).toHaveCount(0);
  // 与标准链接同一份样式（颜色、下划线）。
  const style = (loc: Locator) => loc.evaluate((el) => { const s = getComputedStyle(el); return s.color + "|" + s.textDecorationLine; });
  expect(await style(mark(page, "[^src-b]"))).toBe(await style(page.locator(".cm-lp-link:not(.cm-lp-footnote)").first()));
  expect(await readDocument(page)).toBe(DOC);
});

test("渲染：有引用的定义标签带链接样式，无引用 / 重复的第二条不带，正文是普通文本", async ({ page }) => {
  await openFootnoteDoc(page);
  await caretAt(page, DOC.length);
  await expect(mark(page, "[^src-a]:")).toHaveCount(1);
  await expect(mark(page, "[^src-b]:")).toHaveCount(1);
  await expect(mark(page, "[^src-c]:")).toHaveCount(1);
  await expect(mark(page, "[^Src-C]:")).toHaveCount(0);
  await expect(page.locator(".cm-lp-footnote").filter({ hasText: "unused" })).toHaveCount(0);
  await expect(page.locator(".cm-line", { hasText: "合成出处乙" })).toHaveText("[^src-b]:   合成出处乙");
  await expect(page.locator(".cm-line", { hasText: "合成出处乙" }).locator(".cm-lp-footnote")).toHaveText("[^src-b]:");
  expect(await readDocument(page)).toBe(DOC);
});

test("下划线：可激活脚注只在 eink 下有下划线，light / dark 没有；无定义的引用点在三主题都没有", async ({ page }) => {
  await openFootnoteDoc(page);
  await expect(mark(page, "[^src-b]")).toHaveCount(1);
  const line = (loc: Locator) => loc.evaluate((el) => getComputedStyle(el).textDecorationLine);
  const missingLine = () =>
    page.locator(".cm-content").evaluate((el, from) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      const { node } = view.domAtPos(from + 3);
      const host = (node.nodeType === 3 ? node.parentElement : node) as Element;
      return getComputedStyle(host).textDecorationLine;
    }, nth("[^missing]"));
  for (const theme of ["light", "dark", "eink"] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    expect(await line(mark(page, "[^src-b]")), theme + " 可激活脚注").toBe(theme === "eink" ? "underline" : "none");
    expect(await missingLine(), theme + " 无定义引用点").toBe("none");
  }
});

test("显露：光标进入引用点撤下链接样式，离开后恢复", async ({ page }) => {
  await openFootnoteDoc(page);
  await expect(mark(page, "[^src-b]")).toHaveCount(1);
  await caretAt(page, nth("[^src-b]") + 2);
  await expect(mark(page, "[^src-b]")).toHaveCount(0);
  await caretAt(page, 0);
  await expect(mark(page, "[^src-b]")).toHaveCount(1);
});

test("手形：有定义的引用点 pointer、按住 ⌃ 不是；无定义的引用点不是", async ({ page }) => {
  await openFootnoteDoc(page);
  const cursor = (loc: Locator) => loc.evaluate((el) => getComputedStyle(el).cursor);
  const ref = mark(page, "[^src-b]");
  await ref.hover();
  expect(await cursor(ref)).toBe("pointer");
  await page.keyboard.down("Control");
  await ref.hover();
  expect(await cursor(ref)).not.toBe("pointer");
  await page.keyboard.up("Control");
  const missing = await page.locator(".cm-content").evaluate((el, from) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const c = view.coordsAtPos(from + 3);
    return getComputedStyle(document.elementFromPoint(c.left + 1, (c.top + c.bottom) / 2) as Element).cursor;
  }, nth("[^missing]"));
  expect(missing).not.toBe("pointer");
});

test("⌘⏎ 从引用跳到定义正文起点：目标行入视口；文档 / 标签 / 访问历史不变，没有 link_open", async ({ page }) => {
  await openFootnoteDoc(page);
  const before = await sideEffects(page);
  await caretAt(page, nth("[^src-b]") + 3);
  await page.keyboard.press("Meta+Enter");
  await headAt(page, nth("合成出处乙"));
  const st = await editorState(page);
  expect(st.anchor).toBe(st.head);
  expect(st.headVisible).toBe(true);
  expect(await sideEffects(page)).toEqual(before);
  // 文档访问历史只记跨文档：后退无处可退，选区与文档都不动。
  await page.keyboard.press("Meta+BracketLeft");
  await page.waitForTimeout(150);
  expect((await editorState(page)).head).toBe(nth("合成出处乙"));
  expect(await sideEffects(page)).toEqual(before);
  // 跳转不进撤销栈：撤销什么也不做（文档不变、选区不被搬回出发处）。
  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(100);
  expect(await readDocument(page)).toBe(DOC);
  expect((await editorState(page)).head).toBe(nth("合成出处乙"));
});

test("⌘⏎ 跳转后焦点仍在编辑器、可直接键入（落在定义正文起点）", async ({ page }) => {
  await openFootnoteDoc(page);
  await caretAt(page, nth("[^src-b]") + 3);
  await page.keyboard.press("Meta+Enter");
  await headAt(page, nth("合成出处乙"));
  expect(await page.evaluate(() => document.activeElement?.closest(".cm-content") !== null)).toBe(true);
  await page.keyboard.type("q");
  await expect.poll(() => readDocument(page)).toContain("[^src-b]:   q合成出处乙");
});

test("普通点击引用跳到定义；普通点击单引用定义标签跳回该引用的 [ 之前，不弹菜单", async ({ page }) => {
  await openFootnoteDoc(page);
  const before = await sideEffects(page);
  await mark(page, "[^src-b]").click();
  await headAt(page, nth("合成出处乙"));
  await mark(page, "[^src-b]:").click();
  await headAt(page, nth("[^src-b]"));
  await expect(page.locator(".lumir-link-menu")).toHaveCount(0);
  expect((await editorState(page)).headVisible).toBe(true);
  expect(await sideEffects(page)).toEqual(before);
});

test("大小写不同的引用匹配第一条定义", async ({ page }) => {
  await openFootnoteDoc(page);
  await mark(page, "[^SRC-C]").click();
  await headAt(page, nth("第一条"));
});

test("引用列表：从第二处跳来后点定义标签，三项按文档序、焦点在第二项；Enter 回到第二处；Esc 关闭选区不变", async ({ page }) => {
  await openFootnoteDoc(page);
  const before = await sideEffects(page);
  await mark(page, "[^src-a]").nth(1).click();
  await headAt(page, nth("合成出处"));
  await mark(page, "[^src-a]:").click();
  const menu = page.locator(".lumir-link-menu.lumir-link-menu-refs");
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute("aria-label", "脚注引用");
  const items = menu.locator(".lumir-link-menu-item");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText("第 3 行");
  await expect(items.nth(0)).toContainText("正文[^src-a]");
  await expect(items.nth(1)).toContainText("第二处[^src-a]");
  await expect(items.nth(2)).toContainText("第三处[^src-a]");
  await expect(items.nth(1)).toHaveClass(/is-current/);
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await headAt(page, nth("[^src-a]", 1));
  // 落点留在视口里：等几帧再读（关闭菜单交还焦点时排了一帧后的阅读位置写回；若晚于跳转，视口会被拽回定义处，
  // 光标在引用而屏幕停在文末——2026-12-20 门禁偶发超时的根因）。
  await page.evaluate(() => new Promise<void>((done) => { let n = 0; const tick = () => (++n >= 4 ? done() : requestAnimationFrame(tick)); requestAnimationFrame(tick); }));
  expect((await editorState(page)).headVisible, "选中引用列表项后，落点所在行应仍在视口内").toBe(true);
  expect(await sideEffects(page)).toEqual(before);
  // Esc：选区与点击前相同。
  await caretAt(page, 0);
  await mark(page, "[^src-a]").nth(1).click();
  await headAt(page, nth("合成出处"));
  const atDef = await editorState(page);
  await mark(page, "[^src-a]:").click();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  expect((await editorState(page)).head).toBe(atDef.head);
  expect(await readDocument(page)).toBe(DOC);
});

test("引用列表：每项片段单行（高度等于单行行高、不折行），超出截断加省略号，当前项与其余项同一形态", async ({ page }) => {
  await openFootnoteDoc(page);
  await mark(page, "[^src-a]").nth(1).click();
  await headAt(page, nth("合成出处"));
  await mark(page, "[^src-a]:").click();
  const snippets = page.locator(".lumir-link-menu-refs .lumir-link-menu-item .lumir-link-menu-snippet");
  await expect(snippets).toHaveCount(3);
  await expect(page.locator(".lumir-link-menu-refs .lumir-link-menu-item").nth(1)).toHaveClass(/is-current/);
  const shapes = await snippets.evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      // 单行行高的参照：同一元素换成一个字符时的高度（line-height 为 normal 时没有数值可读）。
      const probe = el.cloneNode(false) as HTMLElement;
      probe.textContent = "字";
      el.parentElement!.append(probe);
      const line = Math.round(probe.getBoundingClientRect().height);
      probe.remove();
      return { height: Math.round(el.getBoundingClientRect().height), line, nowrap: s.whiteSpace === "nowrap", ellipsis: s.textOverflow === "ellipsis" };
    }),
  );
  for (const [i, sh] of shapes.entries()) {
    expect(sh.height, "第 " + (i + 1) + " 项片段高度应为单行：" + JSON.stringify(shapes)).toBe(sh.line);
    expect(sh.nowrap && sh.ellipsis, "第 " + (i + 1) + " 项片段应单行截断：" + JSON.stringify(shapes)).toBe(true);
  }
});

test("引用列表的键盘合同：↓ / ⌃N / ↑ / ⌃P 移动并在两端钳制；同一标签再点即关", async ({ page }) => {
  await openFootnoteDoc(page);
  await caretAt(page, nth("合成出处") + 2);
  await mark(page, "[^src-a]:").click();
  const items = page.locator(".lumir-link-menu-refs .lumir-link-menu-item");
  await expect(items.nth(0)).toHaveClass(/is-current/);
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toHaveClass(/is-current/);
  await page.keyboard.press("Control+n");
  await page.keyboard.press("Control+n");
  await expect(items.nth(2)).toHaveClass(/is-current/);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control+p");
  await page.keyboard.press("Control+p");
  await expect(items.nth(0)).toHaveClass(/is-current/);
  await mark(page, "[^src-a]:").click();
  await expect(page.locator(".lumir-link-menu")).toHaveCount(0);
});

test("出发项失效：跳到定义后文档改动，再点定义标签焦点回到第一项", async ({ page }) => {
  await openFootnoteDoc(page);
  await mark(page, "[^src-a]").nth(2).click();
  await headAt(page, nth("合成出处"));
  await page.keyboard.type("X");
  await page.keyboard.press("Backspace");
  await mark(page, "[^src-a]:").click();
  const items = page.locator(".lumir-link-menu-refs .lumir-link-menu-item");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveClass(/is-current/);
});

test("⌘-点击 / ⌘⏎ 在多引用定义上直达第一处，不弹列表", async ({ page }) => {
  await openFootnoteDoc(page);
  await caretAt(page, nth("合成出处") + 1);
  await mark(page, "[^src-a]:").click({ modifiers: ["Meta"] });
  await headAt(page, nth("[^src-a]"));
  await expect(page.locator(".lumir-link-menu")).toHaveCount(0);
  await caretAt(page, nth("[^src-a]:") + 2);
  await page.keyboard.press("Meta+Enter");
  await headAt(page, nth("[^src-a]"));
  await expect(page.locator(".lumir-link-menu")).toHaveCount(0);
});

test("菜单开着期间文档被改动：执行项不跳到过期位置", async ({ page }) => {
  await openFootnoteDoc(page);
  await caretAt(page, nth("合成出处") + 1);
  await mark(page, "[^src-a]:").click();
  await expect(page.locator(".lumir-link-menu-refs")).toBeVisible();
  const before = await editorState(page);
  await page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ changes: { from: view.state.doc.length, insert: "尾部改动" } });
  });
  const item = page.locator(".lumir-link-menu-refs .lumir-link-menu-item").nth(2);
  if ((await item.count()) > 0) await item.click();
  await page.waitForTimeout(150);
  expect((await editorState(page)).head).toBe(before.head);
});

test("⌥⏎ 不消费、拖拽经过引用点不跳转、无定义引用点击不跳", async ({ page }) => {
  await openFootnoteDoc(page);
  await caretAt(page, nth("[^src-b]") + 3);
  await page.keyboard.press("Alt+Enter");
  await page.waitForTimeout(150);
  await expect(page.locator(".lumir-link-menu")).toHaveCount(0);
  expect((await editorState(page)).head).not.toBe(nth("合成出处乙"));
  await caretAt(page, 0);
  const box = (await mark(page, "[^SRC-C]").boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2 + 1, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const dragged = await editorState(page);
  expect(dragged.anchor).not.toBe(dragged.head);
  expect(dragged.head).toBeLessThan(nth("[^SRC-C]") + 9);
  const at = await page.locator(".cm-content").evaluate((el, from) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const c = view.coordsAtPos(from + 4);
    return { x: c.left + 1, y: (c.top + c.bottom) / 2 };
  }, nth("[^missing]"));
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(150);
  const st = await editorState(page);
  expect(st.head).toBeGreaterThanOrEqual(nth("[^missing]"));
  expect(st.head).toBeLessThanOrEqual(nth("[^missing]") + 10);
});

test("约 1MB 长文档、定义在文末：引用点最终出现链接样式，点击跳到正确定义", async ({ page }) => {
  test.setTimeout(120_000);
  const block = "长文档填充段落，用于撑开文档体积，不含任何脚注语法。".repeat(4);
  const parts = ["# 长文档", "", "开头引用[^src-long]。", ""];
  let bytes = 0;
  for (let i = 0; bytes < 1_000_000; i++) {
    const para = block + " #" + i;
    parts.push(para, "");
    bytes += new TextEncoder().encode(para).length + 2;
  }
  parts.push("[^src-long]: 文末定义", "");
  const doc = parts.join("\n");
  await openDoc(page, "long.md", doc);
  await expect(mark(page, "[^src-long]")).toHaveCount(1, { timeout: 60_000 });
  await mark(page, "[^src-long]").click();
  await expect.poll(async () => (await editorState(page)).head, { timeout: 30_000 }).toBe(doc.indexOf("文末定义"));
});
