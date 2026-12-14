import { expect, test, type Page } from "@playwright/test";
import { POPUP_REGISTRY, type PopupEntry } from "../../../src/popup-registry";
import { EDITOR_CONTENT, OPENERS, boot, focusEditor, type Opener } from "./popup-nav-openers";
// Guards: openspec:keymap-commands/浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）
// Guards: docs/specs/selector-contract.md#C5 — IME：组合期冻结，结束后按最终文档重算一次
// Guards: docs/specs/selector-contract.md#C7 — 键盘等价与消费口径

// 浮层统一导航合同的视觉矩阵场景（change propose-popup-nav-contract-dec11 的 tasks 6.2）。
//
// 本次探针 .local/probes/menu-nav-dec11/probe.spec.ts 的产品化：**遍历登记表**（src/popup-registry.ts），
// 对每个登记浮层实测合同适用的各项——
//   持焦列表类：↑↓ ≡ ⌃N/⌃P（7 键序列轨迹逐拍一致）、到端钳制、导航不碰编辑器、Enter、Esc 与 ⌃G 关闭并
//     归还焦点、焦点离开即关（不抢焦点）、组合期让路（isComposing 与 keyCode 229 两种形态不移动 /
//     不关闭 / 不消费）、键位提示行覆盖登记的 keys；
//   候选类：同一组导航 / 钳制 / 组合期，加 Esc 与 ⌃G 关闭且焦点不动、无候选时 ⌃N 归还编辑器光标移动；
//   非列表类：Esc 与 ⌃G 关闭并归还焦点、组合期不关闭不消费；
//   pane 层：⌃G 不收面板（既有归属），浮层之上的 ⌃G 只收浮层。
// 登记表与开场函数（popup-nav-openers.ts）双向对账：登记了没有开场函数、有开场函数没登记，都判红。
//
// oracle 只读 aria-selected / aria-activedescendant / 焦点，不读实现类名。组合期读数是合成 keydown
// （isComposing / keyCode 229），不是真实输入法——真机 WKWebView 的真实事件序归真机验收场景；
// 本场景因此在 chromium 与 webkit-realua 两个 project 各跑一遍。

const registryIds = POPUP_REGISTRY.map((entry) => entry.id).sort();
const openerIds = Object.keys(OPENERS).sort();

test("登记表与开场函数双向对账", () => {
  expect(openerIds, "开场函数与登记表一一对应").toEqual(registryIds);
});

// ---------------------------------------------------------------------------
// 读数
// ---------------------------------------------------------------------------

const isOpen = async (page: Page, opener: Opener): Promise<boolean> =>
  page.locator(opener.root).first().isVisible();

/** 游标：aria-selected → aria-activedescendant → 持焦项，三种可访问性表达依次尝试。-1 = 没有游标。 */
async function cursorOf(page: Page, opener: Opener): Promise<{ count: number; active: number }> {
  return page.evaluate(
    ({ items, root }) => {
      const els = Array.from(document.querySelectorAll<HTMLElement>(items));
      const selected = els.findIndex((el) => el.getAttribute("aria-selected") === "true");
      if (selected >= 0) return { count: els.length, active: selected };
      const holders: Element[] = [
        ...(document.activeElement ? [document.activeElement] : []),
        ...Array.from(document.querySelectorAll(root)),
        ...Array.from(document.querySelectorAll(root + " [aria-activedescendant]")),
        ...Array.from(document.querySelectorAll(".cm-content[aria-activedescendant]")),
      ];
      for (const holder of holders) {
        const id = holder.getAttribute("aria-activedescendant");
        if (id !== null && id !== "") {
          const at = els.findIndex((el) => el.id === id);
          if (at >= 0) return { count: els.length, active: at };
        }
      }
      const focused = els.findIndex((el) => el === document.activeElement);
      return { count: els.length, active: focused };
    },
    { items: opener.items ?? "#__none__", root: opener.root.split(",")[0] ?? opener.root },
  );
}

/** 编辑器读数：文档文本与 DOM 选区（导航不得穿透到文档）。 */
const editorReading = (page: Page): Promise<{ text: string; sel: string }> =>
  page.evaluate((selector) => {
    const pane = document.querySelector(selector) ?? document.querySelector(".cm-content");
    const s = window.getSelection();
    return { text: pane?.textContent ?? "", sel: s === null ? "" : `${s.anchorNode?.textContent?.slice(0, 16) ?? ""}@${s.anchorOffset}` };
  }, EDITOR_CONTENT);

/** 向持焦元素派发合成 keydown，返回 defaultPrevented（组合期读数用）。 */
function synthetic(
  page: Page,
  init: { key: string; ctrlKey?: boolean; isComposing: boolean; keyCode: number },
): Promise<boolean> {
  return page.evaluate((spec) => {
    const target = (document.activeElement ?? document.body) as HTMLElement;
    const event = new KeyboardEvent("keydown", { ...spec, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }, init);
}

const COMPOSING_CASES: Array<{ name: string; key: string; ctrlKey?: boolean; isComposing: boolean; keyCode: number }> = [
  { name: "ArrowDown", key: "ArrowDown", isComposing: true, keyCode: 229 },
  { name: "⌃N", key: "n", ctrlKey: true, isComposing: true, keyCode: 229 },
  { name: "Enter", key: "Enter", isComposing: true, keyCode: 229 },
  { name: "Escape", key: "Escape", isComposing: true, keyCode: 229 },
  { name: "⌃G", key: "g", ctrlKey: true, isComposing: true, keyCode: 229 },
  // 浮层自有键（链接菜单的 Tab = 主动关闭）也在组合期让路。
  { name: "Tab", key: "Tab", isComposing: true, keyCode: 229 },
  // WebKit end-first 的确认拍形态：keyCode 229 而 isComposing 已复位。
  { name: "ArrowDown(keyCode 229, isComposing=false)", key: "ArrowDown", isComposing: false, keyCode: 229 },
  { name: "Escape(keyCode 229, isComposing=false)", key: "Escape", isComposing: false, keyCode: 229 },
];

async function composingYields(page: Page, opener: Opener, hasCursor: boolean): Promise<void> {
  const before = hasCursor ? await cursorOf(page, opener) : null;
  // 非列表类没有导航键：焦点常在编辑器里，ArrowDown / Enter 归编辑器自己，只判关闭键（Esc / ⌃G）。
  const cases = hasCursor ? COMPOSING_CASES : COMPOSING_CASES.filter((c) => c.key === "Escape" || c.key === "g");
  for (const c of cases) {
    const prevented = await synthetic(page, { key: c.key, ctrlKey: c.ctrlKey, isComposing: c.isComposing, keyCode: c.keyCode });
    expect(prevented, `组合期 ${c.name}：不得 preventDefault`).toBe(false);
  }
  await page.waitForTimeout(60);
  expect(await isOpen(page, opener), "组合期按键不得关闭浮层").toBe(true);
  if (before !== null) expect(await cursorOf(page, opener), "组合期按键不得移动游标").toEqual(before);
}

// ---------------------------------------------------------------------------
// 逐条登记
// ---------------------------------------------------------------------------

const ARROW_SEQ = ["ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown"];
const CTRL_SEQ = ["Control+n", "Control+n", "Control+p", "Control+p", "Control+p", "Control+n", "Control+n"];

async function trace(page: Page, opener: Opener, keys: string[]): Promise<number[]> {
  const out: number[] = [];
  for (const key of keys) {
    await page.keyboard.press(key);
    out.push((await cursorOf(page, opener)).active);
  }
  return out;
}

function listLike(entry: PopupEntry): boolean {
  return entry.kind === "list" || entry.kind === "candidate";
}

for (const entry of POPUP_REGISTRY) {
  const opener = OPENERS[entry.id];
  if (opener === undefined) continue; // 缺开场函数已由对账用例判红
  const hasModalException = entry.exceptions.some((e) => e.id === "bindings-panel-modal" || e.id === "modal-tab-cycle");

  if (listLike(entry)) {
    test(`[${entry.kind}] ${entry.id}：↑↓ ≡ ⌃N/⌃P 轨迹一致、到端钳制、导航不碰编辑器`, async ({ page }) => {
      await opener.prepare(page);
      await opener.open(page);
      const start = await cursorOf(page, opener);
      expect(start.count, "至少两项才有区分度").toBeGreaterThan(1);
      const editorBefore = await editorReading(page);
      const arrows = await trace(page, opener, ARROW_SEQ);
      expect(await isOpen(page, opener)).toBe(true);
      expect(await editorReading(page), "导航键 MUST NOT 穿透到文档 / 光标").toEqual(editorBefore);

      await opener.prepare(page);
      await opener.open(page);
      const ctrl = await trace(page, opener, CTRL_SEQ);
      expect(ctrl, "⌃N/⌃P 轨迹与 ↑↓ 逐拍一致").toEqual(arrows);

      // 到端钳制（两个键族各一遍；越界再按一次仍停在原处，没有回卷）
      for (const [down, up] of [["ArrowDown", "ArrowUp"], ["Control+n", "Control+p"]] as const) {
        const cap = Math.min(start.count, 120);
        for (let i = 0; i < cap + 2; i += 1) await page.keyboard.press(down);
        const atEnd = (await cursorOf(page, opener)).active;
        await page.keyboard.press(down);
        expect((await cursorOf(page, opener)).active, `${down} 越过末项不得回卷`).toBe(atEnd);
        for (let i = 0; i < cap + 2; i += 1) await page.keyboard.press(up);
        const atStart = (await cursorOf(page, opener)).active;
        await page.keyboard.press(up);
        expect((await cursorOf(page, opener)).active, `${up} 越过首项不得回卷`).toBe(atStart);
        expect(atEnd, "末项 > 首项").toBeGreaterThan(atStart);
      }
    });

    test(`[${entry.kind}] ${entry.id}：Enter 执行登记的主动作（${entry.enter ?? ""}）`, async ({ page }) => {
      await opener.prepare(page);
      await opener.open(page);
      if (opener.selectsOnEnter === true) {
        // 打开即持焦于当前项，Enter 当前项是空操作、没有区分度（评审 r1-delta P3-B）：先 ↓ 移到另一项，Enter 之后它必须成为选中项。
        await page.keyboard.press("ArrowDown");
        const focused = await page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          return a === null ? null : { seg: a.dataset.seg ?? "", id: a.dataset.id ?? "", checked: a.getAttribute("aria-checked") };
        });
        expect(focused, "↓ 之后焦点在另一项上").not.toBeNull();
        expect(focused!.checked, "该项原先不是选中项").toBe("false");
        await page.keyboard.press("Enter");
        await expect(
          page.locator(`${opener.items}[data-seg="${focused!.seg}"][data-id="${focused!.id}"]`),
          "Enter 之后被聚焦的那一项成为选中项（写回成功、重建后仍是它）",
        ).toHaveAttribute("aria-checked", "true");
        expect(await isOpen(page, opener), "选定不自动关").toBe(true);
        return;
      }
      await page.keyboard.press("Enter");
      await page.waitForTimeout(250);
      expect(await isOpen(page, opener), opener.staysOpenAfterEnter ? "Enter 之后浮层按登记保持打开" : "Enter 执行后浮层关闭").toBe(
        opener.staysOpenAfterEnter === true,
      );
    });

    test(`[${entry.kind}] ${entry.id}：Esc 与 ⌃G 同样关闭并归还焦点（${entry.focusReturn}）`, async ({ page }) => {
      for (const key of ["Escape", "Control+g"]) {
        await opener.prepare(page);
        await opener.open(page);
        await page.keyboard.press(key);
        await expect.poll(() => isOpen(page, opener), { message: `${key} 关闭` }).toBe(false);
        expect(await opener.returnsFocus(page), `${key} 之后焦点归还：${entry.focusReturn}`).toBe(true);
      }
    });

    test(`[${entry.kind}] ${entry.id}：组合期让路（isComposing 与 keyCode 229 都不移动 / 不关闭 / 不消费）`, async ({ page }) => {
      await opener.prepare(page);
      await opener.open(page);
      await composingYields(page, opener, true);
    });
  }

  if (entry.kind === "list") {
    if (!hasModalException) {
      test(`[list] ${entry.id}：焦点离开即关闭（Tab 走开），且不抢焦点`, async ({ page }) => {
        await opener.prepare(page);
        await opener.open(page);
        // 真实的 Tab（relatedTarget 由引擎给）：有的浮层里还有别的可聚焦件（vault 的「添加」钮、权限规则的删除钮），
        // 最多按 4 次，期间第一次关闭即止。
        for (let i = 0; i < 4 && (await isOpen(page, opener)); i += 1) await page.keyboard.press("Tab");
        expect(await isOpen(page, opener), "Tab 走开后浮层被关闭").toBe(false);
        // 被动关闭不抢焦点：焦点没有被拽回浮层内（落在 Tab 自然到达的位置；无后继可聚焦件时由引擎落在 body）
        expect(
          await page.evaluate((root) => {
            const active = document.activeElement;
            return active !== null && Array.from(document.querySelectorAll(root)).some((el) => el.contains(active));
          }, opener.root),
        ).toBe(false);
      });
    }

    if (entry.id.startsWith("harness-") && entry.kind === "list") {
      // 评审 r1 P2-1：鼠标点 chip 打开（焦点被移进当前项），随后 ⇧Tab 把焦点带回 chip——算焦点离开，必须关闭。
      // 对照 Tab 走开（上一条）只测前进方向；本条钉「触发钮按下标记不得越过打开那次点击」。
      test(`[list] ${entry.id}：鼠标打开后 ⇧Tab 回触发钮即关闭`, async ({ page }) => {
        await opener.prepare(page);
        await opener.open(page);
        await page.keyboard.press("Shift+Tab");
        await expect.poll(() => isOpen(page, opener), { message: "⇧Tab 回到触发钮后被动关闭" }).toBe(false);
        expect(await opener.returnsFocus(page), "焦点在触发钮上（不被拽走）").toBe(true);
      });
    }

    if (entry.id === "bindings-panel") {
      // 评审 r1 P3-5：合同写的是「Esc ≡ ⌃G」，键位面板的 Esc 逐级（清捕获 → 清查询 → 关面板），⌃G 必须同一实现、同样逐级。
      test("[list] bindings-panel：Esc 与 ⌃G 同样逐级——先清查询，再关面板", async ({ page }) => {
        for (const key of ["Escape", "Control+g"]) {
          await opener.prepare(page);
          await opener.open(page);
          await page.keyboard.type("zzq");
          await expect(page.locator(".lumir-bindings-overlay input").first()).toHaveValue("zzq");
          await page.keyboard.press(key);
          await expect(page.locator(".lumir-bindings-overlay input").first(), `${key} 第一下只清查询`).toHaveValue("");
          expect(await isOpen(page, opener), `${key} 第一下面板仍开着`).toBe(true);
          await page.keyboard.press(key);
          await expect.poll(() => isOpen(page, opener), { message: `${key} 第二下关闭面板` }).toBe(false);
        }
      });
    }

    if (entry.hint?.mode === "row") {
      const hint = entry.hint;
      test(`[list] ${entry.id}：键位提示行覆盖登记的 keys`, async ({ page }) => {
        await opener.prepare(page);
        await opener.open(page);
        const text = await page.evaluate((selector) => document.querySelector(selector)?.textContent ?? null, hint.selector);
        expect(text, `提示行 ${hint.selector} 存在`).not.toBeNull();
        for (const glyph of entry.keys ?? []) {
          expect(text, `提示行含 ${glyph}`).toContain(glyph);
        }
      });
    }
  }

  if (entry.kind === "candidate") {
    test(`[candidate] ${entry.id}：Esc 与 ⌃G 关闭候选，焦点不动；关闭后 ⌃N / ⌃P 归还光标移动（登记的例外）`, async ({ page }) => {
      await opener.prepare(page);
      await opener.open(page);
      const focusBefore = await page.evaluate(() => document.activeElement?.className ?? "");
      await page.keyboard.press("Control+g");
      await expect.poll(() => isOpen(page, opener), { message: "⌃G 关闭候选" }).toBe(false);
      expect(await page.evaluate(() => document.activeElement?.className ?? "")).toBe(focusBefore);
      // 登记的例外：无候选时 ⌃P 归还编辑器的光标移动（候选不得继续吞它）。wikilink 候选在编辑器里：光标应上移一行；
      // composer 里只有单行文本，上移没有可见位移，只断言候选没有被重新唤出。
      const selBefore = (await editorReading(page)).sel;
      await page.keyboard.press("Control+p");
      expect(await isOpen(page, opener), "⌃P 不得重新唤出候选").toBe(false);
      if (entry.id === "link-suggest") {
        expect((await editorReading(page)).sel, "无候选时 ⌃P 恢复编辑器的光标上移").not.toBe(selBefore);
      }

      await opener.prepare(page);
      await opener.open(page);
      await page.keyboard.press("Escape");
      await expect.poll(() => isOpen(page, opener), { message: "Esc 关闭候选" }).toBe(false);
    });
  }

  if (entry.kind === "non-list") {
    test(`[non-list] ${entry.id}：Esc 与 ⌃G 同样关闭并归还焦点（${entry.focusReturn}）`, async ({ page }) => {
      for (const key of ["Escape", "Control+g"]) {
        await opener.prepare(page);
        await opener.open(page);
        await page.keyboard.press(key);
        await expect.poll(() => isOpen(page, opener), { message: `${key} 关闭` }).toBe(false);
        expect(await opener.returnsFocus(page), `${key} 之后焦点归还：${entry.focusReturn}`).toBe(true);
      }
    });

    test(`[non-list] ${entry.id}：组合期的 Esc / ⌃G 不关闭、不消费`, async ({ page }) => {
      await opener.prepare(page);
      await opener.open(page);
      await composingYields(page, opener, false);
    });
  }
}

// ---------------------------------------------------------------------------
// pane 层：⌃G 不收 harness 面板
// ---------------------------------------------------------------------------

test("[pane] harness-panel：无浮层时 ⌃G 不收面板；浮层之上的 ⌃G 只收浮层，焦点回触发钮", async ({ page }) => {
  const pane = OPENERS["harness-panel"] as Opener;
  await pane.prepare(page);
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.keyboard.press("Control+g");
  await page.waitForTimeout(150);
  await expect(page.locator(".lumir-harness"), "⌃G 在 composer 里不收面板").toBeVisible();

  await page.locator(".lumir-hp-perm").click();
  await expect(page.locator(".lumir-hp-permpop")).toBeVisible();
  await page.keyboard.press("Control+g");
  await expect(page.locator(".lumir-hp-permpop")).toBeHidden();
  await expect(page.locator(".lumir-harness"), "⌃G 只收浮层").toBeVisible();
  await expect(page.locator(".lumir-hp-perm")).toBeFocused();

  // 对照：Esc 仍然收面板（既有语义不变）
  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-harness")).toBeHidden();
});

test("[pane] 查找面板先于 harness 面板打开：焦点在查找输入框里按 ⌃G 关查找、面板保留（评审 r1 P3-2）", async ({ page }) => {
  await boot(page, { harness: true });
  await focusEditor(page);
  await page.keyboard.press("Meta+f");
  const search = OPENERS["search"] as Opener;
  await page.locator(search.root).first().waitFor({ state: "visible" });
  // 层栈现在是 [search, harness-panel]：先开查找、后开面板，栈顶是 pane
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.locator(search.root).first().locator("input").first().focus();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("INPUT");
  await page.keyboard.press("Control+g");
  await expect.poll(() => page.locator(search.root).first().isVisible(), { message: "⌃G 关查找（跳过栈顶的 pane 层）" }).toBe(false);
  await expect(page.locator(".lumir-harness"), "pane 不被 ⌃G 收起").toBeVisible();
});

test("[pane] G4：先开查找、再开 harness 面板，焦点在 composer 里按 ⌃G 不得关编辑器的查找（⌃G 只作用于焦点所在 pane）", async ({ page }) => {
  await boot(page, { harness: true });
  await focusEditor(page);
  await page.keyboard.press("Meta+f");
  const search = OPENERS["search"] as Opener;
  await page.locator(search.root).first().waitFor({ state: "visible" });
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.press("Control+g");
  await page.waitForTimeout(150);
  expect(await page.locator(search.root).first().isVisible(), "焦点在 harness pane：⌃G 不关编辑器的查找").toBe(true);
  await expect(page.locator(".lumir-harness"), "也不收 harness 面板").toBeVisible();
  // 焦点回到查找输入框：⌃G 关查找（评审 r1 P3-2 仍成立）
  await page.locator(search.root).first().locator("input").first().focus();
  await page.keyboard.press("Control+g");
  await expect.poll(() => page.locator(search.root).first().isVisible()).toBe(false);
  await expect(page.locator(".lumir-harness")).toBeVisible();
});

test("[pane] 焦点在编辑器：⌃G 不关 harness 的浮层（hover 提示 / 菜单属于 harness pane）", async ({ page }) => {
  await boot(page, { harness: true });
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await focusEditor(page);
  await page.locator(".lumir-hp-ctx").hover();
  await page.locator(".lumir-hp-ctxpop").waitFor({ state: "visible" });
  await page.keyboard.press("Control+g");
  await page.waitForTimeout(150);
  expect(await page.locator(".lumir-hp-ctxpop").isVisible(), "别的 pane 的浮层不被关").toBe(true);
  // Esc 仍然只看层栈、关栈顶（既有语义）
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-hp-ctxpop")).toBeHidden();
});
